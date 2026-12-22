// 武将：攻守が入れ替わるAI。相手は敵の武将・自分・友人、いなければ足軽。体力は人間並みで、命は一つ
import type * as THREE from 'three';
import { Warrior } from './warrior';
import { S, CLIPS, type ClipName } from './anim';
import type { Pose } from './rig';
import type { ActorTextures } from './materials';
import { F, Vitals, newRec, type Fighter, type Rec, type SlashResult, type Strike, type StrikeResult } from '../combat/rules';
import { CHIEF, PER, type Blow, type Combo, type GeneralDef } from '../combat/generals';
import { SIGHT } from './human';
import { clamp, dampAng, lerp, rng, smooth, wrap } from '../core/math';
import type { World } from '../world/terrain';

export const G_STATES = [
  'idle',
  'approach',
  'attack',
  'recover',
  'guard',
  'hurt',
  'open',
  'broken',
  'mikiri',
  'taunt',
  'retreat',
  'dead'
] as const;
export type GState = (typeof G_STATES)[number];
export const CLIP_NAMES = Object.keys(CLIPS) as ClipName[];
export interface GeneralHost {
  strike(g: General, s: Strike, last: boolean): StrikeResult;
  danger(g: General, kind: 'thrust' | 'sweep'): void;
  glint(g: General): void;
  swing(g: General, heavy: boolean): void;
  foot(g: General, x: number, z: number): void;
  /** 太刀の通り道に入る味方の数、すぐ周りの敵の数、自軍のいる向き */ mates(
    g: General,
    s: Pick<Strike, 'kind' | 'reach' | 'dir'>,
    lead: number
  ): number;
  crowd(g: General): number;
  /** 味方の列より前へ出過ぎた分（m） */ beyond(g: General): number;
  own(g: General): { x: number; z: number };
  opened(g: General): void;
  broke(g: General): void;
  fell(g: General, by: Fighter | null): void;
  left(g: General): void;
}
/** 人の刃の通り方。体力は同じでも、具足と身のこなしで傷の深さが変わる（先鋒・猛将・護衛・総大将） */
const MAIL = [0.92, 0.8, 0.56, 0.62] as const;
/** 人の刃が体幹に響く度合い。格が上がるほど崩れにくい */
const WILL = [0.9, 0.8, 0.6, 0.64] as const;
/** 人の戦い方の癖（0..1）：構えたままか、よく弾くか、下がってばかりか、振り回しているか、息が切れているか */
export interface Habit {
  guard: number;
  parry: number;
  back: number;
  mash: number;
  tired: number;
}
/** 斬りつける側の強さ */
export interface Cut {
  hp: number;
  post: number;
  riposte?: boolean;
  heavy?: boolean;
}
export interface GeneralSnap {
  x: number;
  z: number;
  yaw: number;
  s: number;
  c: number;
  ct: number;
  sp: number;
  hp: number;
  post: number;
  foe: number;
  w: number;
}

export class General extends Warrior implements Fighter {
  readonly id: number;
  readonly side: 0 | 1;
  readonly name: string;
  readonly human = false;
  readonly v: Vitals;
  rec: Rec = newRec();
  duel: Fighter | null = null;
  state: GState = 'idle';
  f = 0;
  /** 狙う戦い手 */ foe: Fighter | null = null;
  /** 狙う足軽 */ prey: { x: number; z: number } | null = null;
  /** 持ち場 */ goal: { x: number; z: number; dir: number } | null = null;
  /** 退く先 */ rear: { x: number; z: number } = { x: 0, z: 0 };
  onField = false;
  dying = false;
  /** 名乗りを上げていて、構えていない */ naming = false;
  /** 通信先では動きをなぞるだけ */ puppet = false;
  seq: Blow[] = [];
  si = 0;
  hitDone = false;
  warned = false;
  turns = 0;
  /** 斬りつけてきた相手への怒り */ readonly anger = new Map<number, number>();
  last: Fighter | null = null;
  /** 討ち取りに踏み込んだ者（横取りを防ぐ） */ claim: Fighter | null = null;
  private combo: Combo | null = null;
  private glinted = false;
  private swung = false;
  private clean = true;
  private finishing = false;
  private think = 60;
  private strafe = 1;
  private guardN = 0;
  private guardMax = 3;
  private lastCombo = '';
  private r = rng(77);
  private flip = 1;
  private openF = 0;
  private net: GeneralSnap | null = null;
  /** すぐ周りの敵の数と、味方の列より前へ出た分 */ private around = 0;
  private out = 0;
  /** 味方に当たりそうで、振るのをやめた回数 */ held = 0;
  constructor(
    scene: THREE.Scene,
    tex: ActorTextures,
    readonly def: GeneralDef,
    world: World,
    private host: GeneralHost
  ) {
    super(scene, tex, def.variant, def.look, def.scale, def.tip, world);
    this.id = def.side * PER + def.rank;
    this.side = def.side;
    this.name = def.name;
    this.v = new Vitals(100, def.post, def.regen);
    this.r = rng(77 + this.id * 13);
    this.pose.set(S[def.stance]);
  }
  get alive(): boolean {
    return this.onField && this.state !== 'dead';
  }
  get late(): boolean {
    return this.v.hp < 52;
  }
  /** 斬撃が意味を持つ状態か */
  get vulnerable(): boolean {
    return this.onField && this.state !== 'dead' && this.state !== 'broken';
  }
  /** 膝をつき、討ち取れる */
  get downed(): boolean {
    return this.onField && this.state === 'broken';
  }
  protected stand(): Pose {
    return this.state === 'idle' && this.guardN > 0 ? S[this.def.stance === 'nagi' ? 'nguard' : 'guard'] : S[this.def.stance];
  }
  protected striding(): boolean {
    return this.state === 'idle' || this.state === 'approach' || this.state === 'retreat';
  }
  protected limp(): boolean {
    return this.state === 'broken' || this.state === 'dead';
  }
  protected striking(): boolean {
    return this.state === 'attack';
  }
  protected override onFoot(x: number, z: number): void {
    this.host.foot(this, x, z);
  }
  private set(s: GState): void {
    this.state = s;
    this.f = 0;
    this.naming = false;
  }
  dist(x: number, z: number): number {
    return Math.hypot(x - this.x, z - this.z);
  }
  /** 戦場に立つ */
  enter(x: number, z: number, yaw: number, hp = 100): void {
    this.onField = true;
    this.dying = false;
    this.wind.reset();
    this.set('idle');
    this.clip = null;
    this.v.reset();
    this.v.hp = hp;
    this.place(x, z, yaw);
    this.foe = null;
    this.prey = null;
    this.duel = null;
    this.turns = 0;
    this.guardN = 0;
    this.think = 50;
    this.claim = null;
    this.anger.clear();
    this.rec.fate = '奮戦';
  }
  leave(): void {
    this.onField = false;
    this.mesh.visible = false;
    this.trail.visible = false;
    this.foe = this.duel = null;
    this.prey = null;
  }

  // ---- 判断 ----
  private get habit(): Habit | null {
    const f = this.foe;
    return f?.human ? ((f as Fighter & { habit?: Habit }).habit ?? null) : null;
  }
  /** その一太刀の通り道に味方がいるか */
  private mates(b: Blow, lead = 0.45): number {
    const c = CLIPS[b.c];
    return this.host.mates(this, { kind: c.type!, reach: b.reach, dir: c.dir ?? 0 }, lead);
  }
  /** 次の手を選ぶ。味方を巻き込む手は外し、囲まれていれば薙ぎを、相手が人ならその癖を突く手を選びやすくする。振れる手がなければ null */
  private pick(d: number): Combo | null {
    const H = this.habit,
      seen = new Map<string, boolean>(),
      clear = (b: Blow): boolean => {
        let v = seen.get(b.c);
        if (v === undefined) seen.set(b.c, (v = this.mates(b) === 0));
        return v;
      },
      L = this.def.combos.filter(
        c => (!c.late || this.late) && (c.after ?? 0) <= this.turns && c.id !== this.lastCombo && clear(c.seq[0]!)
      );
    const w = L.map(c => {
      const red = c.seq.find(b => CLIPS[b.c].red),
        wide = c.seq.some(b => CLIPS[b.c].dir && !CLIPS[b.c].red);
      let v = c.w * (c.range < d - 1.5 ? 0.4 : 1) * (c.seq[1] && !clear(c.seq[1]) ? 0.3 : 1);
      if (this.around >= 3 && wide) v *= 2;
      if (H) {
        if (red) v *= 1 + H.guard * 1.6 + H.parry * 0.9 + (CLIPS[red.c].type === 'thrust' ? H.back * 0.9 : 0);
        if (c.seq.length > 2) v *= 1 + H.tired * 0.8 - H.parry * 0.4;
      }
      return v;
    });
    let k = this.r() * w.reduce((a, q) => a + q, 0);
    for (let i = 0; i < L.length; i++) {
      k -= w[i]!;
      if (k <= 0) return L[i]!;
    }
    return L[0] ?? null;
  }
  private attack(seq: Blow[], blend = 0.16): void {
    this.seq = seq;
    this.si = 0;
    this.clean = true;
    this.set('attack');
    this.blow(blend);
    this.turns++;
  }
  private blow(blend: number): void {
    const b = this.seq[this.si]!,
      q = this.habit?.parry ?? 0;
    this.start(
      b.c,
      q > 0.4 && this.r() < 0.3 ? Math.max(0, b.from - 0.12) : b.from,
      b.sp * (this.late ? 1.05 : 1) * (1 + (this.r() - 0.5) * 0.26 * q),
      blend
    ); // よく弾く相手には、拍子を変えて振る
    this.hitDone = this.warned = this.glinted = this.swung = false;
    this.wind.spend(this.clip!.heavy || this.clip!.red ? 0.055 : 0.038);
  }
  /** 次の手までの間。息が上がっていれば、間合いを取って整える */
  private ponder(): void {
    const [a, b] = this.def.think,
      k = (!this.foe ? 0.7 : this.late ? 0.75 : 1) * lerp(1.9, 1, smooth(0.08, 0.55, this.wind.v));
    this.think = Math.round(lerp(a, b, this.r()) * k);
    this.strafe = this.r() < 0.5 ? -1 : 1;
  }
  private yieldTurn(): void {
    this.set('idle');
    this.stop(0.24);
    this.ponder();
    this.finishing = false;
  }
  private choose(d: number): void {
    const c = this.pick(d);
    if (!c) {
      this.think = 14;
      this.strafe *= -1;
      return;
    }
    this.combo = c;
    this.lastCombo = this.foe ? c.id : '';
    this.set('approach');
  }
  /** 名乗りを上げて相手に向かう */
  challenge(f: Fighter): void {
    this.foe = f;
    if ((this.state === 'idle' || this.state === 'approach') && this.dist(f.x, f.z) > 4.2) {
      this.set('taunt');
      this.start('taunt', 0.1, 1.25, 0.25);
    }
  }

  /** 名乗りを上げる構え */
  salute(): void {
    if (this.state === 'dead' || this.state === 'broken' || this.state === 'retreat') return;
    this.set('taunt');
    this.naming = true;
    this.start('taunt', 0.1, 1.15, 0.25);
  }
  /** 1フレーム */
  sim(active: boolean): void {
    this.f++;
    this.px = this.x;
    this.pz = this.z;
    this.pyaw = this.yaw;
    this.pct = this.ct;
    if (this.puppet) {
      this.follow();
      return;
    }
    const T = this.foe ?? this.prey,
      tx = T ? T.x : this.x + Math.sin(this.yaw),
      tz = T ? T.z : this.z + Math.cos(this.yaw),
      dx = tx - this.x,
      dz = tz - this.z,
      d = T ? Math.hypot(dx, dz) : 99,
      want = Math.atan2(dx, dz);
    let mx = 0,
      mz = 0,
      turn = 7,
      face = want;
    const s = Math.sin(this.yaw),
      c = Math.cos(this.yaw),
      go = (f: number, r: number) => {
        mx = s * f + c * r;
        mz = c * f - s * r;
      };
    if (this.clip) this.ct += F * this.sp;
    const easy =
      this.state === 'idle' || this.state === 'guard' || this.state === 'recover' || this.state === 'open' || this.state === 'taunt';
    this.wind.tick(this.walk > 3 ? 0.035 : 0, !easy || this.walk > 2.8 ? 0 : this.walk > 0.6 ? 0.7 : 1, this.v.hpR);
    this.v.tick(this.state === 'idle' || this.state === 'guard', this.wind.calm);
    const end = !this.clip || this.ct >= this.clip.len;
    switch (this.state) {
      case 'taunt':
        if (end || (d < 2.6 && !this.duel)) {
          this.yieldTurn();
          this.think = 26;
        }
        turn = 5;
        break;
      case 'idle': {
        if (!T) {
          const g = this.goal;
          if (g) {
            const gx = g.x - this.x,
              gz = g.z - this.z,
              l = Math.hypot(gx, gz);
            if (l > 0.7) {
              face = Math.atan2(gx, gz);
              turn = 5;
              go(clamp(l * 0.9, 0.6, l > 7 ? 4.4 : 1.9) * clamp(Math.cos(wrap(face - this.yaw)), 0.1, 1), 0);
            } else {
              face = g.dir;
              turn = 3;
            }
          }
          break;
        }
        const fallen = this.foe && !this.foe.human && (this.foe as General).downed;
        if (fallen && active) {
          this.finishing = true;
          this.set('approach');
          break;
        }
        if (!this.foe) {
          if (active && --this.think <= 0) this.choose(d);
          else go(clamp((d - 3) * 1.2, -1, 2.6), this.strafe * 0.3);
          break;
        }
        const k = this.def.keep + (this.wind.v < 0.2 ? 0.9 : 0),
          e = d - k;
        go(clamp(e * 1.1, -1.35, d > 9 ? 4.2 : 2.3) * (Math.abs(e) > 0.25 ? 1 : 0), this.strafe * (d < 6 ? 0.62 : 0));
        if (this.f % 45 === 0 && this.r() < (this.duel ? 0.4 : 0.8)) {
          const o = this.host.own(this),
            a = wrap(Math.atan2(o.x, o.z) - Math.atan2(-dx, -dz));
          this.strafe = Math.abs(a) < 0.5 ? (this.r() < 0.5 ? -1 : 1) : a > 0 ? -1 : 1;
        } // 敵を正面に置き、味方を背にする側へ回る
        if (active && d < 4.2 && (this.foe as Fighter & { slack?: boolean }).slack) this.think = Math.min(this.think, 3);
        if (active && --this.think <= 0 && d < 9) this.choose(d);
        break; // 空振りの隙は逃さない
      }
      case 'approach': {
        if (!T) {
          this.yieldTurn();
          break;
        }
        if (this.finishing) {
          if (d < 2.5)
            this.attack([{ c: this.def.stance === 'nagi' ? 'nTsuki' : 'tsuki', from: 0.34, sp: 1.15, hp: 200, post: 0, reach: 4 }], 0.14);
          else if (this.f > 200) this.yieldTurn();
          else go(3.6, 0);
          break;
        }
        const r = this.combo!.range - (this.foe ? 0 : 0.9);
        if (d <= r || this.f > 130) this.attack(this.combo!.seq);
        else go(clamp((d - r) * 4 + 1.2, 1.2, d > 6 ? 4.7 : 3.4), 0);
        break;
      }
      case 'attack': {
        const b = this.seq[this.si]!,
          cl = this.clip!,
          hit = cl.hit!,
          sp = this.sp,
          red = !!cl.red && !this.finishing,
          left = (hit - this.ct) / sp;
        if (!this.hitDone && !this.finishing && left < 0.38 && left > 0.1 && this.f % 3 === 0 && this.mates(b, left) > 0) {
          this.held++;
          this.yieldTurn();
          this.think = 16;
          this.strafe *= -1;
          break;
        } // 味方が入ってきたら、刃を止める
        if (red && !this.warned && this.ct > Math.min(b.from + 0.06, hit - 0.62 * sp)) {
          this.warned = true;
          this.host.danger(this, cl.type as 'thrust' | 'sweep');
        }
        if (!red && !this.glinted && left < 0.3) {
          this.glinted = true;
          this.host.glint(this);
        }
        if (!this.swung && left < 0.085) {
          this.swung = true;
          this.host.swing(this, !!cl.heavy);
        }
        if (left > 0.12) turn = left > 0.45 ? 8 : 6;
        else {
          turn = 0;
        }
        const reach = cl.type === 'thrust' ? 0.62 : 0.44;
        if (left > 0 && left < reach) {
          const vm = cl.type === 'thrust' ? 6 : cl.heavy ? 5.2 : 4.8,
            need = d - this.def.want;
          go(clamp(need / Math.max(left, 0.05), -0.5, T ? vm : 1), 0);
        } else if (left > reach && T && d > this.def.want + 1.5) go(1.5, 0);
        if (!this.hitDone && this.ct >= hit) {
          this.hitDone = true;
          const kind = cl.type!;
          if (this.finishing) {
            const v = this.foe;
            if (v && !v.human && (v as General).downed && d < 4) (v as General).fall(this);
            this.finishing = false;
            this.clean = false;
          } else {
            const res = this.host.strike(
              this,
              {
                kind,
                hp: b.hp,
                post: b.post,
                reach: b.reach,
                cos: kind === 'thrust' ? 0.93 : kind === 'sweep' ? 0.3 : 0.55,
                dir: cl.dir ?? 0,
                heavy: !!cl.heavy
              },
              this.si >= this.seq.length - 1
            );
            if (this.answered(res)) break;
          }
        }
        if (this.hitDone) {
          if (this.si < this.seq.length - 1) {
            if (this.ct >= hit + 0.13 * sp) {
              this.si++;
              this.blow(0.13);
            }
          } else if (this.clean && this.seq.length > 1 && this.ct >= hit + 0.1) {
            this.set('open');
            this.openF = 84;
            this.start('open', 0, 1, 0.07);
            this.v.addPost(8, 80);
            this.host.opened(this);
          } // すべて弾き切られた
          else if (this.ct >= hit + 0.16) this.set('recover');
        }
        break;
      }
      case 'recover':
        if (end || this.f > 34) this.yieldTurn();
        turn = 3;
        break;
      case 'guard':
        if (this.f > 20) {
          this.set('idle');
          this.stop(0.2);
          this.think = Math.max(this.think, 16);
        }
        break;
      case 'hurt':
        if (this.f > 24) this.yieldTurn();
        turn = 3;
        break;
      case 'open':
        if (this.f > this.openF) this.yieldTurn();
        turn = 1.5;
        break;
      case 'mikiri':
        if (this.f > 62) this.yieldTurn();
        turn = 0;
        break;
      case 'broken':
        turn = 0.6;
        if (this.f > 210) {
          if (this.dying) this.fall(this.last);
          else {
            this.v.post = this.v.maxPost * 0.5;
            this.yieldTurn();
            this.think = 26;
          }
        }
        break;
      case 'retreat': {
        const gx = this.rear.x - this.x,
          gz = this.rear.z - this.z;
        face = Math.atan2(gx, gz);
        turn = 5;
        go(lerp(3.7, 4.3, smooth(0.1, 0.5, this.v.hpR)) * clamp(Math.cos(wrap(face - this.yaw)), 0.1, 1), 0);
        if (this.f > 380 || Math.hypot(gx, gz) < 2) {
          this.leave();
          this.host.left(this);
          return;
        }
        break;
      }
      case 'dead':
        turn = 0;
        face = this.yaw;
        break;
    }
    if (this.f % 15 === 0) {
      this.around = this.host.crowd(this);
      this.out = this.host.beyond(this);
    }
    if (this.state === 'idle' && T && !this.duel && (this.around >= 4 || this.out > 3.5)) {
      const o = this.host.own(this),
        k = Math.min(1, Math.max((this.around - 3) * 0.5, (this.out - 3.5) * 0.4)) * 1.6;
      mx += o.x * k;
      mz += o.z * k;
    } // 囲まれかけるか、一人で出過ぎたら、味方の側へ間合いを切る
    const a = 1 - Math.exp(-(this.state === 'attack' ? 26 : 9) * F);
    this.vx = lerp(this.vx, mx, a);
    this.vz = lerp(this.vz, mz, a);
    this.x += this.vx * F;
    this.z += this.vz * F;
    if (turn > 0) this.yaw = dampAng(this.yaw, face, turn, F);
    if (this.foe && this.state !== 'dead') {
      const q = this.foe,
        nd = Math.hypot(q.x - this.x, q.z - this.z),
        m = 1.12;
      if (nd < m && nd > 0.01) {
        this.x = q.x - ((q.x - this.x) / nd) * m;
        this.z = q.z - ((q.z - this.z) / nd) * m;
      }
    }
    this.y = lerp(this.y, this.world.h(this.x, this.z), 0.3);
    this.walk = Math.hypot(this.vx, this.vz);
  }
  /** 自分の一太刀への相手の応じ方。体勢が崩れたら true（通信先からの返事もここへ来る） */
  answered(res: StrikeResult): boolean {
    const b = this.seq[this.si];
    if (res === 'wait' || !b) return false;
    if (res === 'deflect') {
      this.kick.kick(-5);
      this.kickY.kick(3);
      if (this.v.addPost(b.post * 0.82 * this.will(this.foe), 55)) {
        this.collapse(false);
        return true;
      }
    } else if (res === 'mikiri') {
      this.set('mikiri');
      this.start('open', 0.3, 0.8, 0.1);
      if (this.v.addPost(44 * this.will(this.foe), 90)) this.collapse(false);
      return true;
    } else if (res === 'leap') {
      this.clean = false;
      if (this.v.addPost(20 * this.will(this.foe), 70)) {
        this.collapse(false);
        return true;
      }
    } else this.clean = false;
    return false;
  }
  private will(by: Fighter | null): number {
    return by?.human ? WILL[this.def.rank] : 1;
  }
  private collapse(dying: boolean): void {
    this.v.post = this.v.maxPost;
    this.dying = dying || this.v.hp <= 0;
    this.claim = null;
    this.set('broken');
    this.start('broken', 0, 1, 0.08);
    this.host.broke(this);
  }

  // ---- 受け ----
  /** 自分に届いた斬撃への反応。後ろから来る刃は目に入らず、構えられない */
  slashed(d: Cut, dirX: number, by: Fighter): SlashResult {
    if (!this.vulnerable) return 'none';
    const st = this.state,
      mate = by.side === this.side;
    this.last = by;
    if (!mate) this.anger.set(by.id, (this.anger.get(by.id) ?? 0) + (by.human ? 2 : 1));
    const fx = by.x - this.x,
      fz = by.z - this.z,
      blind = fx * Math.sin(this.yaw) + fz * Math.cos(this.yaw) < SIGHT * Math.hypot(fx, fz),
      caught = this.naming || blind,
      up =
        !blind &&
        (st === 'idle' ||
          st === 'approach' ||
          st === 'guard' ||
          (st === 'taunt' && !caught) ||
          (st === 'attack' && d.riposte && this.r() < 0.3 + this.def.rank * 0.13) ||
          ((st === 'recover' || st === 'hurt') && this.r() < (d.riposte ? (this.def.rank - 1) * 0.16 : 0.36 + this.def.rank * 0.12)));
    if (up && mate) {
      this.set('guard');
      this.flip *= -1;
      this.start(this.def.stance === 'nagi' ? 'nBlock' : this.flip > 0 ? 'block' : 'blockL', 0, 1, 0.06);
      return 'guard';
    } // 味方の刃は受けるだけで、斬り返さない
    if (up) {
      this.guardN++;
      if (this.v.addPost(d.post * (d.riposte ? 0.85 : 0.5) * this.will(by), 50)) {
        this.collapse(false);
        return 'broken';
      }
      if (this.guardN >= this.guardMax - Math.round((this.habit?.mash ?? 0) * 2) && st !== 'attack' && this.foe) {
        this.guardN = 0;
        const [a, b] = this.def.guard;
        this.guardMax = a + Math.floor(this.r() * (b - a + 1));
        this.foe = by;
        const C = this.def.counter.filter(q => this.mates(q[0]!, 0.3) === 0),
          seq = C[Math.floor(this.r() * C.length)];
        if (seq) this.attack(seq, 0.1);
        else {
          this.set('guard');
          this.start(this.def.stance === 'nagi' ? 'nBlock' : 'block', 0, 1, 0.06);
        }
        this.kick.kick(3);
        this.rec.deflects++;
        return 'deflected';
      } // 弾いて即反撃
      this.set('guard');
      this.flip *= -1;
      this.start(this.def.stance === 'nagi' ? 'nBlock' : this.flip > 0 ? 'block' : 'blockL', 0, 1, 0.06);
      this.push(d.heavy ? 2.4 : 1.5);
      this.think = Math.max(this.think, 22);
      return 'guard';
    }
    const free = st === 'open' || st === 'mikiri' || caught,
      dead = this.v.hurt(d.hp * (free ? 1.15 : 0.8) * (mate ? 0.7 : 1) * (by.human ? MAIL[this.def.rank] : 1));
    if (dead || this.v.addPost(d.post * (free ? 1.25 : 0.7) * this.will(by), 60)) {
      this.collapse(dead);
      return 'broken';
    }
    this.kick.kick(-3.6);
    this.kickY.kick(dirX * 3);
    if (st === 'retreat') return 'hit';
    if (st === 'recover' || st === 'hurt' || (st === 'attack' && (d.riposte || (this.ct < 0.4 && !this.clip?.red)))) {
      if (st !== 'hurt') this.set('hurt');
      else this.f = Math.min(this.f, 8);
      this.start(dirX > 0 ? 'hurt' : 'hurtR', 0, 1, 0.05);
      this.push(1.4);
    }
    return 'hit';
  }
  /** 武将同士の太刀：技量で受け、時に弾き返す */
  take(s: Strike, by: Fighter): StrikeResult {
    if (!this.vulnerable || this.state === 'retreat') return 'miss';
    const dx = this.x - by.x,
      dz = this.z - by.z,
      d = Math.hypot(dx, dz),
      cos = (dx * Math.sin(by.yaw) + dz * Math.cos(by.yaw)) / Math.max(d, 0.01);
    if (d > s.reach + 0.2 || cos < s.cos - 0.1) return 'miss';
    const ready = this.state === 'idle' || this.state === 'approach' || this.state === 'guard';
    if (ready && (s.kind !== 'slash' ? this.r() < 0.62 : this.r() < 0.16)) {
      this.push(4.6);
      return 'evade';
    }
    const k = this.def.rank === CHIEF ? 0.75 : 1,
      r = this.slashed({ hp: s.hp * 0.22 * k, post: s.post * 0.34 * k }, s.dir, by);
    return r === 'guard' ? 'block' : r === 'deflected' ? 'deflect' : r === 'none' ? 'miss' : 'hit';
  }
  /** 足軽の槍。正面からの一本は払えるが、囲まれるほど、背を向けているほど受け損なう。n は囲んでいる兵の数 */
  pricked(from: { x: number; z: number }, n: number): boolean {
    if (this.state === 'broken') {
      if (!this.claim && !this.duel && this.f > 46 && this.r() < 0.5) {
        this.fall(null);
        return true;
      }
      return false;
    }
    if (!this.vulnerable) return false;
    const x = from.x - this.x,
      z = from.z - this.z,
      l = Math.hypot(x, z) || 1,
      face = (x * Math.sin(this.yaw) + z * Math.cos(this.yaw)) / l,
      st = this.state,
      ready = st === 'idle' || st === 'approach' || st === 'guard' || st === 'taunt',
      lord = this.def.rank === CHIEF;
    const p =
      (face > 0.25 ? 0.93 : face > -0.35 ? 0.78 : 0.54) -
      (ready ? 0 : st === 'attack' ? 0.12 : st === 'retreat' ? 0.14 : 0.3) -
      Math.max(0, n - 2) * 0.055 +
      this.def.rank * 0.015;
    if (this.r() < p) {
      if (st === 'idle') {
        this.set('guard');
        this.flip *= -1;
        this.start(this.def.stance === 'nagi' ? 'nBlock' : this.flip > 0 ? 'block' : 'blockL', 0.04, 1.2, 0.07);
      }
      return false;
    }
    this.v.hp -= lord ? 9 : 12;
    this.kick.kick(-2.4);
    this.kickY.kick(face < 0 ? 2 : -1.4);
    if (this.v.hp <= 0) {
      this.v.hp = 0;
      this.last = null;
      this.collapse(true);
    }
    return true;
  }
  /** 弾丸。具足では止まらない */
  shot(hp: number, by: Fighter | null): void {
    if (!this.vulnerable) return;
    this.last = by;
    const dead = this.v.hurt(hp);
    this.kick.kick(-6);
    if (dead) this.collapse(true);
    else if (this.state !== 'retreat') {
      this.set('hurt');
      this.f = -14;
      this.start('hurt', 0, 0.8, 0.05);
      this.push(2.4);
    }
  }
  private push(v: number): void {
    this.vx -= Math.sin(this.yaw) * v;
    this.vz -= Math.cos(this.yaw) * v;
  }
  /** とどめの一突きを受けた瞬間 */
  impale(): void {
    this.kick.kick(-7);
    this.kickY.kick(-3);
  }
  /** 討死 */
  fall(by: Fighter | null, clip = true): void {
    if (this.state === 'dead' || !this.onField || (this.claim && by !== this.claim)) return;
    this.set('dead');
    if (clip) this.start('die', 0.3, 1, 0.12);
    this.duel = this.foe = null;
    this.rec.fate = '討死';
    this.rec.losses++;
    this.rec.by = by?.name ?? '名もなき足軽';
    if (by && by.side === this.side) by.rec.slips++;
    else if (by) {
      by.rec.kills++;
      by.rec.wins++;
    }
    this.host.fell(this, by);
  }
  /** 手負いで退く */
  withdraw(by: Fighter | null): void {
    if (!this.alive) return;
    this.stop(0.3);
    this.set('retreat');
    this.rec.fate = '手負い';
    this.rec.losses++;
    this.rec.by = by?.name ?? '';
    if (by) by.rec.wins++;
    this.duel = this.foe = null;
    this.prey = null;
  }

  // ---- 通信 ----
  snap(): GeneralSnap {
    return {
      x: this.x,
      z: this.z,
      yaw: this.yaw,
      s: G_STATES.indexOf(this.state),
      c: this.clip ? CLIP_NAMES.indexOf(this.clip.name as ClipName) : -1,
      ct: this.ct,
      sp: this.sp,
      hp: this.v.hp,
      post: this.v.post,
      foe: this.foe?.id ?? -1,
      w: this.warned && this.state === 'attack' ? 1 : 0
    };
  }
  /** 届いた様子に合わせる。刃が届く瞬間は手元の時計で判定するので、太刀の時刻は大きくずれた時だけ直す */
  apply(n: GeneralSnap, foe: Fighter | null): void {
    this.net = n;
    this.v.hp = n.hp;
    this.v.post = n.post;
    this.foe = foe;
    const st = G_STATES[n.s]!,
      cn = n.c >= 0 ? CLIP_NAMES[n.c]! : null;
    if (st !== this.state) {
      this.set(st);
      if (st === 'broken') this.host.broke(this);
      else if (st === 'open') this.host.opened(this);
    }
    if (!cn) this.stop(0.18);
    else if (!this.clip || this.clip.name !== cn || Math.abs(this.ct - n.ct) > 0.34) {
      this.start(cn, n.ct, n.sp, 0.1);
      this.hitDone = n.ct > (this.clip!.hit ?? 0);
      this.warned = this.glinted = this.swung = false;
    } else if (Math.abs(this.ct - n.ct) > 0.06) this.ct += (n.ct - this.ct) * 0.2;
    if (n.w && !this.warned && this.clip?.red) {
      this.warned = true;
      this.host.danger(this, this.clip.type as 'thrust' | 'sweep');
    }
  }
  private follow(): void {
    const n = this.net;
    if (!n) return;
    if (this.clip) this.ct = Math.min(this.clip.len, this.ct + F * this.sp);
    const ex = n.x - this.x,
      ez = n.z - this.z,
      l = Math.hypot(ex, ez);
    if (l > 5) {
      this.place(n.x, n.z, n.yaw);
      return;
    }
    const k = 1 - Math.exp(-11 * F);
    this.x += ex * k;
    this.z += ez * k;
    this.yaw = dampAng(this.yaw, n.yaw, 13, F);
    this.vx = lerp(this.vx, (this.x - this.px) / F, 0.2);
    this.vz = lerp(this.vz, (this.z - this.pz) / F, 0.2);
    this.walk = Math.hypot(this.vx, this.vz);
    this.y = lerp(this.y, this.world.h(this.x, this.z), 0.3);
    const cl = this.clip;
    if (this.state === 'attack' && cl?.hit) {
      const left = (cl.hit - this.ct) / this.sp;
      if (!cl.red && !this.glinted && left < 0.3) {
        this.glinted = true;
        this.host.glint(this);
      }
      if (!this.swung && left < 0.085) {
        this.swung = true;
        this.host.swing(this, !!cl.heavy);
      }
      if (!this.hitDone && this.ct >= cl.hit) {
        this.hitDone = true;
        const q = this.def.combos
          .flatMap(c => c.seq)
          .concat(this.def.counter.flat())
          .find(b => b.c === cl.name);
        this.host.strike(
          this,
          {
            kind: cl.type!,
            hp: q?.hp ?? 30,
            post: q?.post ?? 18,
            reach: q?.reach ?? 2.6,
            cos: cl.type === 'thrust' ? 0.93 : cl.type === 'sweep' ? 0.3 : 0.55,
            dir: cl.dir ?? 0,
            heavy: !!cl.heavy
          },
          false
        );
      }
    }
  }
}
