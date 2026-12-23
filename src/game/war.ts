// 合戦の進み方。勝ち負けは総大将だけで決まる：敵の総大将を討てば勝ち、味方の総大将が討たれれば負け。
//  - 合戦（open）：盆地の全体が戦場。隊の動きと時刻は field.ts が持ち、武者のいる所だけを本当に戦わせる
//  - 会戦（versus）：友人との対戦。決戦の一場面として、一つの戦場で両軍が互いの本陣を目指す
import type * as THREE from 'three';
import { General, type GeneralHost } from '../actors/general';
import type { ActorTextures } from '../actors/materials';
import type { Army, Slot } from '../army/army';
import { SECTOR } from '../army/brain';
import { ARMS, F, newRec, type Arm, type Fighter, type Strike, type StrikeResult } from '../combat/rules';
import { TRUNK, pathOf } from '../combat/reach';
import { CHIEF, GENERALS, GUARD, PER } from '../combat/generals';
import { EDGE, J, JINBANO, PLACES, SASAO, VERSUS, VERSUS_START, type Side, type Spot } from './route';
import { Field, HOSTS, KOBAYAKAWA, LORD, TOKUGAWA, type Front, type Host, type News } from './field';
import { REACT } from '../actors/human';
import { clamp, rng } from '../core/math';
import type { World } from '../world/terrain';

export type WarKind = 'open' | 'versus';
/** 目の前の場の様子。march は刃を交えていない間 */
export type Phase = 'march' | 'clash' | 'rout' | 'over';
export interface Human extends Fighter {
  /** 斬る・受けるなど、戦いに加わってからの秒数 */ hot: number;
  /** 自分から刃を合わせて（斬る・受ける・見切る）からの秒数 */ met: number;
  /** 名乗りをかけた相手（なければ -1） */ call: number;
  readonly hpR: number;
  /** 目に見える隙 */ readonly slack: boolean;
  readonly face?: number;
  readonly spd?: number;
  readonly arm?: Arm;
  /** 鉄砲で狙っている */ readonly aiming?: boolean;
}
interface Call {
  by: Fighter;
  to: Human;
  t: number;
  /** 名乗った時の、相手への怒り */ k: number;
}
export interface Duel {
  a: Fighter;
  b: Fighter;
  far: number;
  t: number;
}
export interface WarView {
  strike(g: General, s: Strike): StrikeResult;
  danger(g: General, kind: 'thrust' | 'sweep'): void;
  glint(g: General): void;
  swing(g: General, heavy: boolean): void;
  foot(x: number, z: number): void;
  opened(g: General): void;
  broke(g: General): void;
  /** near：目の前で起きたか */ fell(g: General, by: Fighter | null, near: boolean): void;
  withdrew(g: General, near: boolean): void;
  arrived(g: General): void;
  phase(p: Phase): void;
  /** by：背を見せた・作法を破った者 */ duel(d: Duel, on: boolean, by: Fighter | null): void;
  /** 名乗りを上げた */ called(by: Fighter, to: Fighter): void;
  /** 名乗りに応じず退いた */ refused(g: General, to: Fighter): void;
  over(win: Side, why: string): void;
  /** その軍の本陣に敵が届いた・押し返した */ peril(side: Side, on: boolean): void;
  /** 兵が尽き、総大将が自ら前へ出る */ sallied(): void;
  /** 本陣の馬印を立てる・下ろす */ camp(side: Side, at: Spot | null, dir: number): void;
  news(n: News): void;
  /** 敵の隊に気づかれた */ noticed(side: Side): void;
}
/** 会戦では、総大将の本陣はぶつかる所からこれだけ後ろ（m） */
export const CAMP = 23;
/** 名乗りを交わす間（秒） */
export const HAIL = 2.6;
const RING = 5.6,
  PUSH = CAMP - 3,
  BOTH = [0, 1] as const,
  NEAR = 96,
  FAR = 122;
const unit = (a: Spot, b: Spot): [number, number, number] => {
    const x = b.x - a.x,
      z = b.z - a.z,
      l = Math.hypot(x, z) || 1;
    return [x / l, z / l, l];
  },
  dist = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z),
  pair = (a: Fighter, b: Fighter): number => Math.min(a.id, b.id) * 100 + Math.max(a.id, b.id);
export class War {
  kind: WarKind = 'open';
  phase: Phase = 'march';
  t = 0;
  readonly gens: General[];
  people: Human[] = [];
  duels: Duel[] = [];
  winner: Side | null = null;
  why = '';
  readonly field = new Field();
  /** 目の前の場所：前線の番号か、共に歩く隊の番号。なければ -1 */ zf = -1;
  zh = -1;
  /** 武者が加わっている隊 */ mine = 0;
  /** 霧の中で見通せる距離（m） */ vis = 54;
  /** 目の前でぶつかり始めたところか（途中から加わった時は false） */ fresh = true;
  /** 目の前で崩れた側 */ beaten: Side = 1;
  /** 武将が今いる隊 */ readonly home: number[] = [];
  /** 戦場の中心と、東軍から西軍へ向かう向き */ center: Spot = { x: 0, z: 0 };
  ax = 0;
  az = -1;
  /** 戦線の押し引き（m）。正なら東軍が押している */ tide = 0;
  /** その軍の本陣に敵が届いている */ readonly breach: [boolean, boolean] = [false, false];
  /** 兵が尽き、総大将が自ら前へ出た */ sally = false;
  /** 友人の端末では動きをなぞるだけ */ puppet = false;
  private advance: [number, number] = [0, 0];
  private due: [number, number] = [0, 0];
  private pickT = 0;
  private zoneT = 0;
  private r = rng(915);
  /** 手負いで退いた武将と、戻れる時刻 */ private back = new Map<number, number>();
  private last: [number, number] = [0, 0];
  private farT: number[] = PLACES.map(() => 40);
  private flag: Spot | null = null;
  private calls: Call[] = [];
  private hailed = new Map<number, number>();
  private shame = new Map<number, number>();
  private now = 0;
  /** 武将同士が、最後に一騎討ちをした時刻 */ private met = new Map<number, number>();
  constructor(
    scene: THREE.Scene,
    tex: ActorTextures,
    world: World,
    readonly army: Army,
    private view: WarView
  ) {
    const h: GeneralHost = {
      strike: (g, s) => view.strike(g, s),
      danger: (g, k) => view.danger(g, k),
      glint: g => view.glint(g),
      swing: (g, v) => view.swing(g, v),
      foot: (_g, x, z) => view.foot(x, z),
      mates: (g, s, lead) => army.mates(pathOf(s), g, g.yaw, lead),
      crowd: g => army.count((1 - g.side) as Side, g.x, g.z, 3.4),
      beyond: g => (g.def.rank < GUARD ? army.beyond(g.side, g) : 0),
      own: g => {
        const [x, z] = this.front(g.side);
        return { x: -x, z: -z };
      },
      opened: g => view.opened(g),
      broke: g => view.broke(g),
      fell: (g, by) => {
        view.fell(g, by, true);
        this.shake(g.side, g);
        this.lost(g, by);
      },
      left: g => {
        this.back.set(g.id, this.clock + 55);
      }
    };
    this.gens = GENERALS.map(d => new General(scene, tex, d, world, h));
    this.field.onNews = n => this.heard(n);
    army.eye = {
      hp: f => (f instanceof General ? f.v.hpR : (f as Human).hpR),
      lord: f => f instanceof General && f.def.rank === CHIEF,
      face: f => (f as Human).face ?? f.yaw,
      open: f =>
        f instanceof General
          ? f.state === 'recover' || f.state === 'open' || f.state === 'mikiri' || f.state === 'hurt'
          : (f as Human).slack,
      swing: f =>
        f instanceof General && f.state === 'attack' && !!f.clip?.hit && f.clip.hit - f.ct > REACT * f.sp && f.clip.hit - f.ct < 0.5 * f.sp,
      shamed: f => this.shamed(f),
      flee: f => f instanceof General && f.state === 'retreat',
      reach: f =>
        (f instanceof General ? (f.def.stance === 'nagi' ? 2.6 : 2.05) : ARMS[(f as Human).arm ?? 'katana'].combo[0].reach) - TRUNK,
      aims: f => f.human && !!(f as Human).aiming,
      dread: f => army.dread(f)
    };
  }
  private get clock(): number {
    return this.kind === 'open' ? this.field.T : this.t;
  }
  get fighters(): Fighter[] {
    return [...this.gens.filter(g => g.alive), ...this.people.filter(p => p.alive)];
  }
  byId(id: number): Fighter | null {
    return this.gens[id] ?? this.people.find(p => p.id === id) ?? null;
  }
  gen(side: Side, rank: number): General {
    return this.gens[side * PER + rank]!;
  }
  chief(side: Side): General {
    return this.gen(side, CHIEF);
  }
  /** 目の前に戦場か隊があるか */
  get near(): boolean {
    return this.kind === 'versus' || this.zf >= 0 || this.zh >= 0;
  }
  /** その軍が戦場で向く向き */
  front(side: Side): [number, number] {
    return side ? [-this.ax, -this.az] : [this.ax, this.az];
  }
  private at(b: Spot, side: Side, k: number, l = 0): Spot {
    const [fx, fz] = this.front(side);
    return { x: b.x + fx * k - fz * l, z: b.z + fz * k + fx * l };
  }
  /** 本陣までの奥行き（m）。その軍の本陣がここになければ 0 */
  deep(side: Side): number {
    return this.kind === 'versus' ? CAMP : this.zf >= 0 && this.field.hosts[LORD[side]]!.at === this.zf ? PLACES[this.zf]!.deep[side] : 0;
  }
  /** 列の先頭 */
  private head(side: Side): Spot {
    if (this.kind === 'versus') return this.at(VERSUS_START[side], side, this.advance[side]!);
    if (this.zf < 0) return this.center;
    const f = this.field.fronts[this.zf]!;
    return f.phase === 'rest' || f.phase === 'clash' ? this.at(this.line, side, -3.5) : this.at(this.center, side, -f.gap[side]);
  }
  /** 戦線の中心 */
  get line(): Spot {
    return { x: this.center.x + this.ax * this.tide, z: this.center.z + this.az * this.tide };
  }
  /** 会戦：列の先頭から戦場の中心まで */
  private ahead(side: Side): number {
    return dist(VERSUS, VERSUS_START[side]) - this.advance[side]!;
  }
  /** 総大将のいる所（姿が目の前になくても分かる） */
  lordAt(side: Side): Spot {
    const g = this.chief(side);
    return g.onField ? g : this.kind === 'versus' ? this.at(this.center, side, -CAMP) : this.field.seat(side);
  }

  // ---- 始まり ----
  /** start は出発地点の隊（合戦だけ） */
  begin(kind: WarKind, side: Side, start: number, people: Human[], puppet: boolean): void {
    this.kind = kind;
    this.people = people;
    this.puppet = puppet;
    this.winner = null;
    this.why = '';
    this.duels = [];
    this.back.clear();
    this.due = [6, 6];
    this.advance = [0, 0];
    this.zf = this.zh = -1;
    this.flag = null;
    this.zoneT = 0;
    this.farT = PLACES.map(() => 40 + Math.random() * 40);
    this.last = [0, 0];
    this.calls = [];
    this.hailed.clear();
    this.shame.clear();
    this.met.clear();
    this.calm();
    for (const h of people) h.call = -1;
    for (const g of this.gens) {
      g.leave();
      g.rec = newRec();
      g.v.reset();
      g.puppet = puppet;
    }
    this.army.reset();
    this.army.done = false;
    this.army.puppet = puppet;
    for (const s of BOTH) this.view.camp(s, null, 0);
    HOSTS.forEach((h, i) => {
      for (const g of h.gens) this.home[g] = i;
    });
    this.field.reset(1 + Math.floor(Math.random() * 1e6));
    this.mine = HOSTS[start]?.side === side ? start : side ? LORD[1] : 0;
    if (kind === 'open') {
      this.army.debt = this.field.debt;
      for (const g of this.gens) g.rec.fate = '奮戦';
      this.army.release();
      this.setPhase('march');
    } else {
      this.center = VERSUS;
      const [x, z] = unit(VERSUS_START[0], VERSUS_START[1]);
      this.ax = x;
      this.az = z;
      this.army.aim(x, z);
      this.army.setSlots(stage(VERSUS, x, z), { ...VERSUS, yaw: 0 }, this.vis, true);
      for (const s of BOTH) {
        this.seatVersus(s, true);
        this.deploy(this.gen(s, 0), 'near');
        this.deploy(this.gen(s, GUARD), 'rear');
        this.deploy(this.chief(s), 'rear');
      }
      this.setPhase('march');
    }
  }
  /** 武者が立った後、その周りの場を整える */
  settle(): void {
    if (this.kind === 'open') {
      if (!this.puppet) this.pick(true);
      this.slots(true);
      this.camps();
    }
  }
  private calm(): void {
    this.tide = 0;
    this.sally = false;
    this.breach[0] = this.breach[1] = false;
  }
  private setPhase(p: Phase): void {
    this.phase = p;
    this.t = 0;
    this.camps();
    this.view.phase(p);
  }
  /** 馬印。会戦では戦が始まってから、合戦では総大将の陣にいつも立つ */
  private camps(): void {
    if (this.kind === 'versus') {
      for (const s of BOTH) {
        const [fx, fz] = this.front(s);
        this.view.camp(s, this.phase === 'clash' ? this.at(this.center, s, -CAMP - 1.6) : null, Math.atan2(fx, fz));
      }
      return;
    }
    const on = this.field.hosts[TOKUGAWA]!.at === J ? JINBANO : null;
    if (on === this.flag && this.t > 0) return;
    this.flag = on;
    const n = PLACES[0]!,
      e = PLACES[J]!;
    this.view.camp(1, { x: SASAO.x + n.ax * 1.8, z: SASAO.z + n.az * 1.8 }, Math.atan2(-n.ax, -n.az));
    this.view.camp(0, on ? { x: on.x - e.ax * 1.8, z: on.z - e.az * 1.8 } : null, Math.atan2(e.ax, e.az));
  }
  /** 会戦の進軍中、武者が前へ出てよい所まで（自軍の出発点から） */
  get reach(): number {
    const L = dist(VERSUS, VERSUS_START[0]);
    return clamp((this.t - 5) * 1.75, 0, L - 10) + 7;
  }
  private seatVersus(s: Side, snap: boolean): void {
    const p = this.head(s),
      [fx, fz] = this.front(s);
    this.army.form(s, p.x, p.z, Math.atan2(fx, fz), snap ? 0 : 1.7, snap ? 'hold' : 'march', 2.4, snap);
  }
  /** 出直せる味方の隊 */
  allies(side: Side): Host[] {
    return this.field.hosts.filter(h => h.side === side && h.state !== 'gone' && Math.abs(h.x) < EDGE && Math.abs(h.z) < EDGE);
  }
  /** 武者が立つ場所。会戦では味方の本陣、合戦では加わっている隊から出る */
  spawn(side: Side, slot: number): { x: number; z: number; yaw: number } {
    const off = [0, 1.5, -1.5, 3][slot % 4]!;
    if (this.kind === 'versus') {
      const [fx, fz] = this.front(side),
        p =
          this.phase === 'march'
            ? this.at(this.head(side), side, this.advance[side]! > 1 ? -1.5 : 0, off)
            : this.at(this.center, side, -CAMP + 1, off + 4.6);
      return { ...p, yaw: Math.atan2(-fx, -fz) };
    }
    const L = this.allies(side),
      p = this.people[0]!;
    let h = this.field.hosts[this.mine]!;
    if (!L.includes(h)) {
      h = L.sort((a, b) => dist(a, p) - dist(b, p))[0] ?? this.field.hosts[LORD[side]]!;
      this.mine = h.i;
    }
    const f = h.at >= 0 ? this.field.fronts[h.at]! : null,
      s = Math.sin(h.dir),
      c = Math.cos(h.dir),
      b = f?.phase === 'clash' ? 13 : f ? -0.6 : 4.4;
    return { x: h.x - s * b + c * off, z: h.z - c * b - s * off, yaw: Math.atan2(-s, -c) };
  }
  /** 会戦の武将が戦場に加わる。near=列の前 rear=列の後ろ fog=霧の奥から */
  private deploy(g: General, how: 'near' | 'rear' | 'fog', hp = 100): void {
    const r = g.def.rank,
      [fx, fz] = this.front(g.side),
      l = r === GUARD ? 1.9 : r === CHIEF ? 0 : r ? 3.6 : -3.4,
      p =
        how === 'fog'
          ? this.at(this.kind === 'versus' ? this.center : this.line, g.side, -27, l)
          : this.at(this.head(g.side), g.side, how === 'near' ? 3 : r === GUARD ? -7.5 : -9.5, l);
    g.enter(p.x, p.z, Math.atan2(fx, fz), hp);
    g.rear = this.at(this.center, g.side, -46);
    this.back.delete(g.id);
    if (how === 'fog') this.view.arrived(g);
  }

  // ---- 1/60秒（大将の端末だけ） ----
  step(): void {
    this.t += F;
    for (const p of this.people) {
      p.hot += F;
      p.met += F;
    }
    this.army.fighters = this.fighters;
    if (this.puppet) {
      this.watchDuels();
      for (const g of this.gens) if (g.onField) g.sim(true);
      if (this.kind === 'open' && (this.zoneT -= F) <= 0) {
        this.zoneT = 0.25;
        this.slots(false);
        this.camps();
      }
      return;
    }
    if (this.kind === 'open') {
      if (this.phase !== 'over') this.stepOpen();
    } else if (this.phase === 'march') this.march();
    else if (this.phase === 'clash') this.clash();
    this.army.spare.clear();
    for (const s of BOTH) if (!this.breach[s] && !this.sally && !this.army.alarmed(s)) this.army.spare.add(this.chief(s).id);
    this.pickT -= F;
    if (this.pickT <= 0) {
      this.pickT = 0.3;
      this.assign();
    }
    this.watchDuels();
    const act = this.phase !== 'over';
    for (const g of this.gens) if (g.onField) g.sim(act && !this.prelude(g));
    this.apart();
    this.posts();
  }

  // ---- 合戦：武者のいる所だけを、本当に戦わせる ----
  private stepOpen(): void {
    const w = this.field;
    w.step(F, this.zf, this.zh);
    if (this.phase === 'over') return;
    if (this.zf >= 0) this.stepFront(w.fronts[this.zf]!);
    else if (this.zh >= 0) this.stepHost(w.hosts[this.zh]!);
    if ((this.zoneT -= F) <= 0) {
      this.zoneT = 0.25;
      this.pick(false);
      this.slots(false);
      this.camps();
      this.watch();
      this.rested();
      this.joiners();
      this.afar(0.25);
      this.follow();
      this.strays();
    }
  }
  /** 前線までの隔たり。戦線・そこにいる隊・本陣のうち、いちばん近い所で測る */
  private gapTo(f: Front, p: Spot): number {
    const L = this.field.hosts.filter(h => h.at === f.i && h.state !== 'gone');
    if (!L.length) return 1e9;
    return Math.min(
      dist(this.field.line(f), p),
      ...L.map(h => dist(h, p)),
      ...BOTH.map(s => (f.p.deep[s] && L.some(h => h.i === LORD[s]) ? dist(this.field.seat(s), p) : 1e9))
    );
  }
  private pick(snap: boolean): void {
    const p = this.people[0];
    if (!p || (!p.alive && !snap)) return;
    const w = this.field;
    let f = -1,
      h = -1,
      d = 1e9;
    for (const q of w.fronts) {
      const l = this.gapTo(q, p);
      if (l < d) {
        d = l;
        f = q.i;
        h = -1;
      }
    }
    for (const q of w.hosts)
      if (q.at < 0 && q.state !== 'gone') {
        const l = dist(q, p);
        if (l < d) {
          d = l;
          h = q.i;
          f = -1;
        }
      }
    if (f === this.zf && h === this.zh) {
      if (d > FAR && this.near) this.leave();
      return;
    }
    const cur = this.zf >= 0 ? this.gapTo(w.fronts[this.zf]!, p) : this.zh >= 0 ? dist(w.hosts[this.zh]!, p) : 1e9;
    if (this.phase === 'rout' && this.t < 5 && cur < FAR) return;
    if (cur < FAR && !(d < 62 && cur > d + 34)) return;
    if (d < NEAR) this.enter(f, h);
    else if (this.near) this.leave();
  }
  private leave(): void {
    this.zf = this.zh = -1;
    this.army.release();
    for (const g of this.gens) if (g.onField) g.leave();
    this.duels = [];
    this.calm();
    if (this.phase !== 'march') this.setPhase('march');
  }
  /** 目の前の場所を移す。隊に付いて歩いてきた兵は、そのまま引き継ぐ */
  private enter(f: number, h: number): void {
    const A = this.army,
      w = this.field,
      mid = BOTH.map(s => A.middle(s));
    this.zf = f;
    this.zh = h;
    this.duels = [];
    this.sally = false;
    this.last = [0, 0];
    A.keep(0, null);
    A.keep(1, null);
    if (f >= 0) {
      const q = w.fronts[f]!,
        on = q.phase === 'clash',
        key = `f${f}`;
      this.center = q.p.at;
      this.ax = q.p.ax;
      this.az = q.p.az;
      this.tide = on || q.phase === 'rest' ? q.tide : 0;
      this.breach[0] = q.breach[0];
      this.breach[1] = q.breach[1];
      A.aim(this.ax, this.az);
      const L = this.line;
      for (const s of BOTH) {
        const n = w.sum(f, s),
          c = this.head(s),
          [fx, fz] = this.front(s),
          dir = Math.atan2(fx, fz),
          m = mid[s],
          go = !!m && dist(m, c) < 70;
        if (this.deep(s)) {
          const e = w.seat(s);
          A.keep(s, { x: e.x, z: e.z, dir });
        }
        A.form(s, c.x, c.z, dir, 0, 'hold', 2.4);
        A.muster(s, n, !go);
        if (on && !go) A.spread(s, L.x, L.z, this.ax, this.az, key);
        this.last[s] = n;
      }
      A.clear(key);
      if (on) A.engage(L.x, L.z, this.ax, this.az, null);
    } else {
      const q = w.hosts[h]!,
        s = q.side,
        m = mid[s];
      this.heading(q);
      this.calm();
      A.form(s, q.x, q.z, q.dir, 0, 'hold', 2.4);
      A.muster(s, q.heads, !(m && dist(m, q) < 50));
      A.muster((1 - s) as Side, 0, true);
      A.clear(`h${h}.c`);
      this.last[s] = q.heads;
    }
    for (const g of this.gens) {
      const q = w.hosts[this.home[g.id]!]!,
        here = q.state !== 'gone' && (f >= 0 ? q.at === f : q.i === h);
      if (!here || !this.fit(g)) {
        if (g.onField && g.state !== 'dead' && g.state !== 'retreat') g.leave();
        continue;
      }
      if (g.onField) continue;
      const o = this.post(g);
      g.enter(o.x, o.z, o.dir, g.v.hp);
      g.rear = this.at(this.center, g.side, -46);
    }
    const p: Phase = f >= 0 && w.fronts[f]!.phase === 'clash' ? 'clash' : 'march';
    this.fresh = false;
    if (p !== this.phase) this.setPhase(p);
    if (p === 'clash') this.t = 60;
  }
  /** 戦える武将か（討死や手当て中でない） */
  private fit(g: General): boolean {
    return g.rec.fate !== '討死' && !this.back.has(g.id);
  }
  private heading(h: Host): void {
    const k = h.side ? -1 : 1;
    this.center = { x: h.x, z: h.z };
    this.ax = Math.sin(h.dir) * k;
    this.az = Math.cos(h.dir) * k;
    this.army.aim(this.ax, this.az);
  }
  /** 目の前の人数を戦況へ書き戻し、着いた隊の人数を後詰めに足す */
  private tally(s: Side, now: number, put: (n: number) => void): void {
    const A = this.army,
      d = now - this.last[s]!;
    if (Math.abs(d) > 0.5) A.pool[s] = Math.max(0, A.pool[s]! + Math.round(d));
    const n = A.left(s);
    put(n);
    this.last[s] = n;
  }
  private stepFront(q: Front): void {
    const A = this.army,
      w = this.field;
    this.tide = q.phase === 'clash' || q.phase === 'rest' ? q.tide : 0;
    for (const s of BOTH) if (w.here(q.i, s).length) this.tally(s, w.sum(q.i, s), n => w.setHeads(q.i, s, n));
    const L = this.line;
    if (this.phase === 'march') {
      if (q.phase === 'clash') {
        A.engage(L.x, L.z, this.ax, this.az, null);
        A.collide(new Set(w.hosts.filter(h => h.at === q.i).map(h => h.i)), this.flanks(q));
        this.fresh = true;
        this.setPhase('clash');
        return;
      }
      for (const s of BOTH) {
        const p = this.head(s),
          [fx, fz] = this.front(s),
          go = q.phase === 'march' && q.go[s] && q.gap[s]! > 4.2;
        A.form(s, p.x, p.z, Math.atan2(fx, fz), go ? 1.75 : 0, go ? 'march' : 'hold', 2.4);
      }
    } else if (this.phase === 'clash') {
      A.shift(L.x, L.z);
      for (const s of BOTH) this.breach[s] = q.breach[s];
      if (q.phase === 'rest' || q.phase === 'calm') {
        if (q.lost >= 0) {
          A.rout(q.lost as Side);
          this.beaten = q.lost as Side;
        }
        this.duels = [];
        this.breach[0] = this.breach[1] = false;
        this.setPhase('rout');
      }
    } else if (this.phase === 'rout') {
      const s = (q.lost === 0 ? 1 : 0) as Side,
        p = this.at(L, s, 2),
        [fx, fz] = this.front(s);
      A.form(s, p.x, p.z, Math.atan2(fx, fz), 0, 'hold', 2.4);
      if (this.t > 5.2) this.setPhase('march');
    }
  }
  private stepHost(h: Host): void {
    if (h.state === 'gone') {
      this.leave();
      return;
    }
    if (h.at >= 0) {
      this.enter(h.at, -1);
      return;
    }
    this.heading(h);
    this.army.form(h.side, h.x, h.z, h.dir, h.spd, h.spd > 3.2 ? 'charge' : h.spd > 0.1 ? 'march' : 'hold', 2.4);
    this.tally(h.side, h.heads, n => {
      h.heads = Math.max(8, n);
    });
  }
  /** 武者が加わっている隊は、目の前のいちばん近い味方の隊 */
  private follow(): void {
    const p = this.people[0];
    if (!p?.alive || !this.near) return;
    const L = this.field.hosts.filter(h => h.side === p.side && h.state !== 'gone' && (this.zf >= 0 ? h.at === this.zf : h.i === this.zh));
    if (L.length && !L.some(h => h.i === this.mine)) this.mine = L.sort((a, b) => dist(a, p) - dist(b, p))[0]!.i;
  }
  /** 刃を交えていない敵の隊が、近づく武者に気づく。走るほど遠くから気づかれ、背中の側からは気づかれにくい */
  private watch(): void {
    if (!this.near) return;
    for (const p of this.people) {
      if (!p.alive) continue;
      const s = (1 - p.side) as Side,
        A = this.army;
      if (A.engaged) continue;
      const d = A.closest(s, p.x, p.z),
        v = p.spd ?? 3,
        on = A.alarmed(s),
        R = on ? 34 : p.hot < 0.6 ? 30 : (v > 4 ? 21 : v > 0.8 ? 13 : 9) * (A.sees(s, p.x, p.z) ? 1 : 0.55);
      if (d > R) continue;
      A.alarm(s, p.x, p.z, on ? 30 : 22);
      if (!on) this.view.noticed(s);
    }
  }
  /** 手当てを終えた武将が戻る */
  private rested(): void {
    for (const [id, T] of [...this.back]) {
      if (this.field.T < T) continue;
      const g = this.gens[id]!;
      if (g.rec.fate === '討死') {
        this.back.delete(id);
        continue;
      }
      if (this.field.hosts[this.home[id]!]!.state === 'gone' || this.field.hosts[this.home[id]!]!.side !== g.side)
        this.home[id] = LORD[g.side];
      this.back.delete(id);
      g.v.hp = 70;
      g.rec.fate = '奮戦';
      const h = this.field.hosts[this.home[id]!]!;
      if (this.near && !g.onField && (this.zf >= 0 ? h.at === this.zf : h.i === this.zh)) this.deploy(g, 'fog', 70);
    }
  }
  /** 隊と共に着いた武将が、目の前の戦に加わる */
  private joiners(): void {
    if (!this.near) return;
    for (const g of this.gens) {
      if (g.onField || !this.fit(g)) continue;
      const h = this.field.hosts[this.home[g.id]!]!;
      if (h.state !== 'gone' && (this.zf >= 0 ? h.at === this.zf : h.i === this.zh)) this.deploy(g, 'fog', g.v.hp);
    }
  }
  /** 隊を失った武将は、本陣へ退く */
  private strays(): void {
    if (this.phase === 'clash') return;
    for (const g of this.gens) {
      if (!g.onField || !g.alive || g.state === 'retreat' || g.state === 'broken' || g.def.rank >= GUARD) continue;
      const h = this.field.hosts[this.home[g.id]!]!;
      if (h.state === 'gone' || !(this.zf >= 0 ? h.at === this.zf : h.i === this.zh)) g.withdraw(null);
    }
  }
  /** 目の届かない前線での、武将たちの働き */
  private afar(dt: number): void {
    const w = this.field;
    for (const g of this.gens) if (!g.onField && this.fit(g) && g.v.hp < 80) g.v.hp = Math.min(80, g.v.hp + 0.5 * dt); // 目の届かない間に、手傷の手当てをする
    for (const f of w.fronts) {
      if (f.i === this.zf || f.phase !== 'clash') continue;
      const G = this.gens.filter(g => this.fit(g) && !g.onField && w.hosts[this.home[g.id]!]!.at === f.i && g.def.rank < GUARD);
      if (!G.length) continue;
      for (const g of G) if (this.r() < 0.035 * dt) g.rec.kills++;
      if ((this.farT[f.i]! -= dt) > 0) continue;
      this.farT[f.i] = this.r.r(34, 62);
      const a = this.r.pick(G),
        b = G.filter(g => g.side !== a.side)[0] ?? null,
        lose = b && this.r() < 0.5 ? b : a,
        win = lose === a ? b : a;
      lose.v.hp -= this.r.r(14, 40);
      if (win) {
        win.rec.wins++;
        win.rec.deflects += Math.floor(this.r.r(1, 5));
      }
      lose.rec.losses++;
      lose.rec.deflects += Math.floor(this.r.r(0, 4));
      if (lose.v.hp <= 0) this.slay(lose, win);
      else if (lose.v.hp < 34 && this.r() < 0.65) {
        lose.rec.fate = '手負い';
        lose.rec.by = win?.name ?? '';
        this.back.set(lose.id, w.T + 70);
        this.view.withdrew(lose, false);
      }
    }
  }
  /** 目の届かない所での討死 */
  private slay(g: General, by: General | null): void {
    g.v.hp = 0;
    g.rec.fate = '討死';
    g.rec.by = by?.name ?? '乱戦の中';
    if (by) by.rec.kills++;
    this.view.fell(g, by, false);
  }
  /** 戦況の知らせを受ける */
  private heard(n: News): void {
    const w = this.field;
    if (n.k === 'fall') {
      const g = this.chief(n.side),
        f = w.fronts.find(q => q.breach[n.side]),
        by = this.gens.find(q => q.side !== n.side && this.fit(q) && f && w.hosts[this.home[q.id]!]!.at === f.i) ?? null;
      this.slay(g, by);
      this.finish((1 - n.side) as Side, by ? `${by.name}の隊が本陣へなだれ込み、${g.name}を討ち取った` : `本陣が落ち、${g.name}が討たれた`);
      return;
    }
    if (n.k === 'broke')
      for (const g of this.gens) {
        const h = w.hosts[this.home[g.id]!]!;
        if (h.state !== 'gone' || g.side !== n.side || g.rec.fate === '討死') continue;
        this.home[g.id] = LORD[g.side];
        if (g.onField) {
          if (g.alive && g.state !== 'broken' && g.state !== 'retreat') g.withdraw(null);
        } else if (!this.back.has(g.id)) {
          g.rec.fate = '手負い';
          this.back.set(g.id, w.T + 60);
        }
      }
    if (n.k === 'turn' && this.zh === KOBAYAKAWA) {
      this.army.turncoat(1);
      this.last = [w.hosts[KOBAYAKAWA]!.heads, 0];
      for (const p of this.people) p.hot = 0;
    }
    if (n.k === 'peril' && n.f === this.zf) this.view.peril(n.side, n.on);
    this.view.news(n);
  }
  /** 遠景の部隊の持ち場：離れた前線の戦いと、待つ隊・進む隊の列 */
  private flanks(f: Front): Slot[] {
    const c = this.field.line(f),
      { ax, az } = f.p,
      m = (k: string, u: number, l: number, pri: number): Slot => ({
        key: `f${f.i}${k}`,
        x: c.x + ax * u - az * l,
        z: c.z + az * u + ax * l,
        ax,
        az,
        how: 'fight',
        side: 0,
        spd: 0,
        pri
      });
    return [m('l', -3, -36, 0), m('r', 3, 37, 4), m('ll', 5, -72, 12), m('rr', -5, 74, 16)];
  }
  private slots(snap: boolean): void {
    const w = this.field,
      L: Slot[] = [],
      me = this.people[this.puppet ? 0 : 0]!;
    if (!me) return;
    const live = (h: Host) => this.zh === h.i || (this.zf >= 0 && h.at === this.zf);
    for (const f of w.fronts)
      if (f.phase === 'clash') {
        const a = w.sum(f.i, 0),
          b = w.sum(f.i, 1);
        if (a < 3 || b < 3) continue;
        const c = w.line(f);
        if (f.i !== this.zf) L.push({ key: `f${f.i}`, x: c.x, z: c.z, ax: f.p.ax, az: f.p.az, how: 'fight', side: 0, spd: 0, pri: -18 });
        const q = this.flanks(f);
        if (Math.min(a, b) > 16) L.push(q[0]!, q[1]!);
        if (Math.min(a, b) > 40) L.push(q[2]!, q[3]!);
      }
    for (const h of w.hosts) {
      if (h.state === 'gone' || h.state === 'fight' || Math.abs(h.x) > 760) continue;
      const s = Math.sin(h.dir),
        c = Math.cos(h.dir),
        f = h.at >= 0 ? w.fronts[h.at]! : null,
        spd = f ? (f.phase === 'march' && f.go[h.side] && f.gap[h.side]! > 4.2 ? 1.75 : 0) : h.spd,
        m = (k: string, l: number, b: number, pri: number): Slot => ({
          key: `h${h.i}.${k}`,
          x: h.x + c * l - s * b,
          z: h.z - s * l - c * b,
          ax: s,
          az: c,
          how: 'host',
          side: h.side,
          spd,
          pri
        });
      const on = live(h),
        o = on ? this.head(h.side) : null;
      for (const q of [
        m('c', 0, 0, -10),
        ...(h.heads > 50 || (f && w.here(f.i, h.side).length > 1) ? [m('l', -23, 1, 4), m('r', 23, 0, 6)] : []),
        ...(h.heads > 90 ? [m('b', 6, 19, 14)] : [])
      ])
        if (!o || dist(q, o) > 17) L.push(q);
    }
    this.army.setSlots(L, me, this.vis, snap);
  }

  // ---- 会戦 ----
  private march(): void {
    let far = true;
    for (const s of BOTH) {
      const L = this.ahead(s);
      if (this.t > 5 && L > 10) this.advance[s]! += 1.75 * F;
      this.seatVersus(s, false);
      if (L > 10.5) far = false;
    }
    if (far) {
      const n = this.army.size;
      this.army.engage(this.center.x, this.center.z, this.ax, this.az, [n * 2, n * 2]);
      this.fresh = true;
      this.setPhase('clash');
    }
  }
  /** 兵の多寡で戦線が動く。総大将の所まで押し込まれると、本陣に敵がなだれ込む */
  private clash(): void {
    const a = this.army.left(0),
      b = this.army.left(1);
    this.tide = clamp(this.tide + clamp(((a - b) / Math.max(a + b, 1)) * 1.7, -1, 1) * 0.36 * F, -PUSH, PUSH);
    this.army.shift(this.line.x, this.line.z);
    for (const s of BOTH) {
      const k = s ? this.tide : -this.tide,
        on = this.breach[s] ? k > PUSH - 9 : k > PUSH - 4;
      if (on !== this.breach[s]) {
        this.breach[s] = on;
        this.view.peril(s, on);
      }
    }
    if (!this.sally && ((this.t > 30 && a + b < 14) || this.t > 210)) {
      this.sally = true;
      this.view.sallied();
    }
    for (const s of BOTH) {
      const g = this.gen(s, 1);
      if (g.rec.fate === '待機' && (this.t > 50 || !this.gen(s, 0).onField) && (this.due[s]! -= F) <= 0) this.deploy(g, 'fog');
    }
    if (this.t > 40) for (const id of [...this.back.keys()]) if (this.r() < 0.001) this.deploy(this.gens[id]!, 'fog', 70);
  }

  // ---- 決着 ----
  /** 総大将が討たれたら決着 */
  private lost(g: General, by: Fighter | null): void {
    if (this.puppet || this.phase === 'over' || g.def.rank !== CHIEF) return;
    this.finish(
      (1 - g.side) as Side,
      by ? (by.side === g.side ? `${g.name}、味方の刃に倒れる` : `${by.name}が${g.name}を討ち取った`) : `${g.name}、乱戦の中で討死`
    );
  }
  finish(win: Side, why: string): void {
    if (this.phase === 'over') return;
    this.winner = win;
    this.why = why;
    this.duels = [];
    this.field.over = true;
    for (const q of this.gens) if (q.side !== win && q.alive) q.withdraw(null);
    this.army.finale((1 - win) as Side);
    this.setPhase('over');
    this.view.over(win, why);
  }
  retreated(g: General): void {
    this.view.withdrew(g, true);
  }
  /** 将を討たれた隊はひるみ、いったん下がる */
  private shake(side: Side, at: Spot): void {
    if (this.puppet) return;
    this.army.pool[side] = Math.max(0, this.army.pool[side]! - 6);
    this.army.waver(side, at.x, at.z);
  }
  /** 名のある武者が倒れると、軍の勢いも削がれる */
  mourn(side: Side): void {
    if (!this.puppet) this.army.pool[side] = Math.max(0, this.army.pool[side]! - 5);
  }

  // ---- 誰と戦うか ----
  /** 武将の判断。遠くの敵将にも挑み、押している時は敵の総大将を狙い、危なければ退く */
  private assign(): void {
    const A = this.army,
      fight = this.phase === 'clash' || A.alarmed(0) || A.alarmed(1),
      P = this.people.filter(p => p.alive),
      all: Fighter[] = [...this.gens, ...P],
      fit = (q: Fighter): boolean => q.alive && (q.human || (q as General).state !== 'retreat'),
      hp = (q: Fighter) => A.eye.hp(q);
    for (const g of this.gens) {
      if (!g.alive || g.state === 'retreat' || g.state === 'broken') {
        if (g.state !== 'broken') g.foe = null;
        g.prey = null;
        continue;
      }
      if (!fight && !g.duel) {
        g.foe = null;
        g.prey = null;
        g.anger.clear();
        continue;
      }
      const r = g.def.rank,
        foes = all.filter(q => q.side !== g.side && fit(q) && (!q.duel || q.duel === g)),
        lord = this.chief(g.side),
        ward = this.gen(g.side, GUARD),
        crowd = A.count((1 - g.side) as Side, g.x, g.z, 5),
        mates = A.count(g.side, g.x, g.z, 9);
      let c = g.foe;
      if (g.duel) {
        g.foe = g.duel;
        g.prey = null;
        continue;
      }
      if (c && (!c.alive || g.dist(c.x, c.z) > 38 || c.duel)) c = null;
      if (
        c &&
        r < GUARD &&
        !this.sally &&
        A.beyond(g.side, g) > 5.5 &&
        g.state !== 'attack' &&
        A.wall((1 - g.side) as Side, this.at(g, g.side, -5), g) > 1
      )
        c = null; // 敵の列の奥まで追わず、味方の列へ戻る if (r < GUARD && g.v.hpR < .3 && this.phase === 'clash' && this.r() < .3) { g.withdraw(null); this.view.withdrew(g, true); continue; }                   // 深手なら、無理をせず退く
      for (const h of P)
        if ((g.anger.get(h.id) ?? 0) >= 2 && g.dist(h.x, h.z) < 8 && c !== h && !c?.human && foes.includes(h)) {
          c = h;
          g.anger.clear();
        } // 斬りつけてきた者へ向き直る
      if (r === GUARD && lord.alive) {
        let s = 14,
          t: Fighter | null = null;
        for (const q of foes) {
          const d = lord.dist(q.x, q.z);
          if (d < s) {
            s = d;
            t = q;
          }
        }
        if (t && t !== c) {
          c = t;
          g.challenge(t);
        }
      } // 護衛は、総大将に近づく者の前に立つ
      if (r >= GUARD) {
        if (!c) {
          const guarded = r === CHIEF && ward.alive && !ward.duel && ward.state !== 'broken',
            R = this.sally ? 34 : guarded ? 5.2 : r === CHIEF ? 12 : 11;
          let s = 1e9;
          for (const q of foes) {
            const d = g.dist(q.x, q.z),
              k = d * (q.human ? 0.8 : 1);
            if (d < R && k < s) {
              s = k;
              c = q;
            }
          }
          if (c && c !== g.foe) g.challenge(c);
        }
      } else if (!c || this.r() < 0.1) {
        const way = this.opening((1 - g.side) as Side);
        let s = c ? 0.7 : 0.56,
          t: Fighter | null = c;
        for (const q of foes) {
          const d = g.dist(q.x, q.z),
            head = !q.human && (q as General).def.rank === CHIEF;
          if (d > (head ? way : this.kind === 'versus' ? 26 : 36)) continue;
          const v =
            1.08 -
            d / 50 +
            (head ? 0.5 : 0) +
            (q.human ? 0.1 : 0) +
            (hp(q) < 0.5 ? 0.2 : 0) +
            (g.v.hpR - hp(q)) * 0.3 +
            Math.min(0, mates + 2 - crowd) * 0.05 +
            (g.def.drive - 1) * 0.3 +
            (q === c ? 0.1 : 0) -
            Math.min(4, A.wall((1 - g.side) as Side, g, q)) * 0.09;
          if (v > s) {
            s = v;
            t = q;
          }
        }
        if (t && t !== g.foe) g.challenge(t);
        c = t;
      }
      if (c !== g.foe) g.foe = c;
      if (c || (this.phase !== 'clash' && !A.alarmed((1 - g.side) as Side))) {
        g.prey = null;
        continue;
      }
      // 名のある敵がいなければ足軽を相手にする。囲まれた味方のそばの敵を優先する
      let o: Spot = r >= GUARD && lord.alive ? lord : g;
      if (r < GUARD)
        for (const q of all)
          if (
            q.side === g.side &&
            q !== g &&
            q.alive &&
            !q.duel &&
            g.dist(q.x, q.z) < 18 &&
            (hp(q) < 0.55 || A.count((1 - g.side) as Side, q.x, q.z, 4.5) >= 3)
          ) {
            o = q;
            break;
          }
      g.prey = A.nearest(o.x, o.z, Math.sin(g.yaw), Math.cos(g.yaw), r === CHIEF ? 7 : r === GUARD ? 10 : 16, -1, g.side);
    }
  }
  /** 敵の総大将まで踏み込んでよい隔たり（m）。押し込んでいる時だけ開く */
  private opening(side: Side): number {
    if (this.breach[side] || this.sally) return 40;
    const d = this.deep(side);
    if (!d) return this.kind === 'open' && this.zf >= 0 && this.field.hosts[LORD[side]]!.at === this.zf ? 36 : 0;
    const k = (side ? this.tide : -this.tide) / d,
      a = this.army.left((1 - side) as Side),
      b = this.army.left(side);
    return k > 0.45 || a > b * 2 ? d + 14 : 0;
  }

  // ---- 一騎討ち ----  名のある者が名乗りを上げ、相手が応じて初めて成り立つ
  /** 名乗りの間は、互いに斬りつけない */
  prelude(f: Fighter): boolean {
    return this.duels.some(d => (d.a === f || d.b === f) && d.t < HAIL);
  }
  /** 名乗りをかけている最中の武将（応じるかどうかを人に尋ねる） */
  caller(h: Fighter): General | null {
    const c = this.calls.find(q => q.to === h && q.by.alive && !q.by.duel);
    return c ? (c.by as General) : null;
  }
  /** 端末の間で伝わった名乗り */
  hear(g: General, h: Human): void {
    this.calls = this.calls.filter(c => c.by !== g);
    this.calls.push({ by: g, to: h, t: 0, k: 0 });
    this.view.called(g, h);
  }
  /** 作法を破ったか。破っても止めはしない。一騎討ちは壊れ、敵の兵がしばらくその者を狙う。
   *  victim は斬った・撃った相手（自分の一騎討ちで鉄砲を使った時は null） */
  foul(h: Human, victim: Fighter | null, gun: boolean): '不意打ち' | '横槍' | '鉄砲' | null {
    const own = this.duels.find(q => q.a === h || q.b === h),
      hers = victim ? this.duels.find(q => q !== own && (q.a === victim || q.b === victim)) : null,
      call = victim ? this.calls.find(c => c.by === victim && c.t < HAIL) : null;
    const how = own && (gun || own.t < HAIL) ? (own.t < HAIL ? '不意打ち' : '鉄砲') : hers ? '横槍' : call ? '不意打ち' : null;
    if (!how) return null;
    if (this.puppet) return how;
    h.rec.fouls++;
    this.shame.set(h.id, this.now + 10);
    const d = own && how !== '横槍' ? own : hers;
    if (d) this.end(d, h);
    if (call) {
      this.calls = this.calls.filter(c => c !== call);
      this.hailed.set(call.by.id * 100 + h.id, this.now + 30);
    }
    if (victim && !victim.human) {
      const g = victim as General;
      g.anger.set(h.id, 9);
      if (g.alive && !g.duel) g.foe = h;
    }
    return how;
  }
  shamed(f: Fighter): boolean {
    return (this.shame.get(f.id) ?? -1) > this.now;
  }
  private end(d: Duel, by: Fighter | null): void {
    this.met.set(pair(d.a, d.b), this.now);
    this.duels = this.duels.filter(q => q !== d);
    d.a.duel = d.b.duel = null;
    if (d.a.human) (d.a as Human).call = -1;
    if (d.b.human) (d.b as Human).call = -1;
    this.view.duel(d, false, by);
  }
  private join(a: Fighter, b: Fighter): void {
    if (a.duel || b.duel || this.duels.some(d => d.a === a || d.b === a || d.a === b || d.b === b)) return;
    const d: Duel = { a, b, far: 0, t: 0 };
    for (const [f, o] of [
      [a, b],
      [b, a]
    ] as const) {
      f.duel = o;
      if (!f.human) {
        (f as General).foe = o;
        (f as General).salute();
      }
    }
    this.duels.push(d);
    this.calls = this.calls.filter(c => c.by !== a && c.by !== b && c.to !== a && c.to !== b);
    this.view.duel(d, true, null);
  }
  /** 武将が名乗りに応じるか。総大将には護衛が代わりに立ち、深手の者は退く */
  private answer(g: General, h: Human): void {
    if (g.state === 'broken' || g.state === 'retreat' || g.state === 'attack') return;
    const w = this.gen(g.side, GUARD);
    if (g.def.rank === CHIEF && w.alive && !w.duel && w.state !== 'broken' && w.state !== 'retreat' && w.dist(g.x, g.z) < 28) {
      this.join(w, h);
      return;
    }
    if (g.def.rank < GUARD && g.v.hpR < 0.28) {
      h.call = -1;
      this.view.refused(g, h);
      g.withdraw(null);
      return;
    }
    this.join(g, h);
  }
  private watchDuels(): void {
    const near = (a: Fighter, b: Fighter) => Math.hypot(a.x - b.x, a.z - b.z),
      P = this.people.filter(p => p.alive);
    this.now += F;
    for (const c of this.calls) c.t += F;
    this.calls = this.calls.filter(c => c.t < 5.5 && c.by.alive && c.to.alive && !c.by.duel && !c.to.duel && near(c.by, c.to) < 14);
    if (!this.puppet && this.phase !== 'over') {
      for (const g of this.gens) {
        const f = g.alive && !g.duel && g.state !== 'retreat' && g.state !== 'broken' ? g.foe : null;
        if (!f || !f.alive || f.duel) continue;
        const d = near(g, f);
        if (!f.human) {
          if (
            d < 8 &&
            (f as General).foe === g &&
            (f as General).state !== 'broken' &&
            (f as General).state !== 'retreat' &&
            (this.met.get(pair(g, f)) ?? -99) < this.now - 80
          )
            this.join(g, f);
        } // 武将同士は、初めて行き合った時に名乗りを交わす。その後は乱戦の中で斬り合う
        else if (
          d > 3 &&
          d < 9 &&
          g.state !== 'attack' &&
          g.v.hpR > 0.3 &&
          !this.shamed(f) &&
          (this.hailed.get(g.id * 100 + f.id) ?? -99) < this.now - 20
        ) {
          this.hailed.set(g.id * 100 + f.id, this.now);
          this.calls.push({ by: g, to: f as Human, t: 0, k: g.anger.get(f.id) ?? 0 });
          g.salute();
          this.view.called(g, f);
        }
      }
      for (const c of [...this.calls]) {
        const h = c.to,
          g = c.by as General;
        if (h.call === g.id || (c.t > 0.6 && near(g, h) < 4.6 && ((g.anger.get(h.id) ?? 0) > c.k || h.met < 0.06))) this.join(g, h);
      } // 押して応じるか、刃で応じる
      for (const h of P) {
        if (h.call < 0 || h.duel) continue;
        const q = this.byId(h.call);
        if (!q || !q.alive || q.side === h.side || near(h, q) > 14) {
          h.call = -1;
          continue;
        }
        if (q.duel) continue;
        if (q.human) {
          if ((q as Human).call === h.id) this.join(h, q);
        } else this.answer(q as General, h);
      }
      for (const d of [...this.duels]) {
        d.t += F;
        if (!d.a.alive || !d.b.alive) {
          this.end(d, null);
          continue;
        }
        const l = near(d.a, d.b);
        d.far = l > (d.t < 6 ? 17 : 11) ? d.far + F : 0;
        if (d.far > 1.6) {
          const run = d.a.human ? d.a : d.b.human ? d.b : null;
          if (run) {
            const o = run === d.a ? d.b : d.a;
            run.rec.losses++;
            o.rec.wins++;
            this.shame.set(run.id, this.now + 5);
          }
          this.end(d, run);
        } else if (d.t > (d.a.human || d.b.human ? 95 : 40)) this.end(d, null); // 長引けば乱戦に呑まれる
      }
    } else for (const d of this.duels) d.t += F;
    for (const f of [...this.gens, ...this.people]) f.duel = null;
    for (const d of this.duels) {
      d.a.duel = d.b;
      d.b.duel = d.a;
    }
    this.army.rings = this.duels.map(d => ({ x: (d.a.x + d.b.x) / 2, z: (d.a.z + d.b.z) / 2, r: RING }));
  }
  /** 武将同士が重ならないように */
  apart(): void {
    const L = this.fighters;
    for (let n = 0; n < 3; n++)
      for (let i = 0; i < L.length; i++)
        for (let j = i + 1; j < L.length; j++) {
          const a = L[i]!,
            b = L[j]!;
          let x = a.x - b.x,
            z = a.z - b.z,
            d = Math.hypot(x, z);
          const m = a.side === b.side ? 1.7 : 1.1;
          if (d >= m) continue;
          if (d < 0.01) { x = 1; z = 0; d = 1; }
          const k = ((m - d) * 0.5) / d;
          a.x += x * k; a.z += z * k;
          b.x -= x * k; b.z -= z * k;
        }
  }
  /** 持ち場。先鋒と猛将は前線、総大将と護衛は本陣（進む間は列の中） */
  private post(g: General): { x: number; z: number; dir: number } {
    const s = g.side,
      r = g.def.rank,
      [fx, fz] = this.front(s),
      l = r === GUARD ? 1.9 : r === CHIEF ? 0 : r ? SECTOR / 2 : -SECTOR / 2,
      step = r === GUARD ? 2.4 : 0,
      dir = Math.atan2(fx, fz);
    let p: Spot;
    if (this.kind === 'versus') {
      const go = this.phase === 'march';
      p =
        r >= GUARD
          ? go
            ? this.at(this.head(s), s, Math.min(-9.5, this.ahead(s) - CAMP) + step, l)
            : this.at(this.center, s, (this.sally ? -6 : -CAMP) + step, l)
          : go
            ? this.at(this.head(s), s, 4.2, l)
            : this.at(this.line, s, this.phase === 'clash' ? -1.5 : -3, l);
    } else if (r >= GUARD) {
      const d = this.deep(s);
      p = d ? this.at(this.center, s, -d + step, l) : this.at(this.head(s), s, -6.5 + step, l);
    } else p = this.phase === 'march' ? this.at(this.head(s), s, 3.6, l) : this.at(this.line, s, this.phase === 'clash' ? -1.5 : -3, l);
    return { ...p, dir };
  }
  private posts(): void {
    for (const g of this.gens) if (g.alive) g.goal = this.post(g);
  }

  // ---- 通信 ----
  /** 大将の端末から届いた段取りに合わせる */
  sync(o: {
    ph: Phase;
    w: Side | -1;
    why: string;
    td: number;
    br: number;
    d: readonly (readonly [number, number, number])[];
    z: readonly [number, number, number, number, number, number] | null;
    f: unknown;
  }): void {
    for (const d of [...this.duels]) if (!o.d.some(([a, b]) => d.a.id === a && d.b.id === b)) this.end(d, null);
    for (const [a, b, t] of o.d) {
      const x = this.byId(a),
        y = this.byId(b),
        q = this.duels.find(e => e.a === x && e.b === y);
      if (q) {
        if (Math.abs(q.t - t) > 0.5) q.t = t;
      } else if (x && y) {
        const e: Duel = { a: x, b: y, far: 0, t };
        this.duels.push(e);
        x.duel = y;
        y.duel = x;
        this.view.duel(e, true, null);
      }
    }
    if (this.kind === 'open' && o.z) {
      const [f, h, x, z, ax, az] = o.z;
      this.zf = f;
      this.zh = h;
      this.center = { x, z };
      this.ax = ax;
      this.az = az;
      this.army.aim(ax, az);
      this.field.unpack(o.f);
      this.follow();
    }
    this.tide = o.td;
    if (o.ph !== this.phase) {
      if (o.ph === 'over') {
        this.winner = o.w === -1 ? null : o.w;
        this.why = o.why;
        this.phase = 'over';
        this.t = 0;
        this.duels = [];
        this.field.over = true;
        if (this.winner !== null) this.view.over(this.winner, o.why);
      } else this.setPhase(o.ph);
    }
    if (!!(o.br & 4) !== this.sally) {
      this.sally = !!(o.br & 4);
      if (this.sally && o.ph === 'clash') this.view.sallied();
    }
    for (const s of BOTH) {
      const on = !!((o.br >> s) & 1);
      if (on !== this.breach[s]) {
        this.breach[s] = on;
        if (o.ph === 'clash') this.view.peril(s, on);
      }
    }
  }
}
/** 一つの戦場の周りに置く、遠景の合戦 */
export const stage = (c: Spot, ax: number, az: number): Slot[] =>
  (
    [
      [-4, -34],
      [3, 35],
      [34, -26],
      [36, 25]
    ] as const
  ).map(([u, l], i) => ({
    key: `s${i}`,
    x: c.x + ax * u - az * l,
    z: c.z + az * u + ax * l,
    ax,
    az,
    how: 'fight',
    side: 0,
    spd: 0,
    pri: i
  }));
