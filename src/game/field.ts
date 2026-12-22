// 布陣と戦況。両軍の隊がどこにいて、どれだけ残っているかを持ち、時刻を進める。
//  - 目の前にない戦は、ここで人数だけを進める。目の前の戦は war.ts が兵を動かし、残りの人数を書き戻す
//  - 時刻は戦の進み具合に合わせて進む。朝は速く、小早川が動く昼からは遅い。戦が早く進めば時刻も早く進む
import { C, J, JINBANO, MATSUO, MOMOKUBARI, N, PLACES, S, SASAO, W, type Place, type Side, type Spot } from './route';
import { clamp, rng, type Rng } from '../core/math';

/** 隊。men は史料の兵数、heads はこの戦場で動く人数（目の前で戦う時の頭数） */
export interface HostDef {
  readonly name: string;
  readonly short: string;
  readonly who: string;
  readonly side: Side;
  readonly men: number;
  readonly heads: number;
  /** はじめの持ち場 */ readonly at: number;
  /** 率いる武将（GENERALS の添字） */ readonly gens: readonly number[];
  /** 手強さ */ readonly q: number;
}
export const HOSTS: readonly HostDef[] = [
  { name: '黒田・細川隊', short: '黒田', who: '黒田長政、細川忠興', side: 0, men: 10500, heads: 135, at: N, gens: [], q: 1 },
  { name: '井伊・松平隊', short: '井伊', who: '井伊直政、松平忠吉', side: 0, men: 6600, heads: 102, at: C, gens: [1], q: 1.05 },
  { name: '福島隊', short: '福島', who: '福島正則', side: 0, men: 6000, heads: 115, at: S, gens: [0], q: 1.05 },
  { name: '藤堂・京極隊', short: '藤堂', who: '藤堂高虎、京極高知', side: 0, men: 5490, heads: 80, at: W, gens: [], q: 1 },
  { name: '徳川本隊', short: '徳川', who: '徳川家康、本多忠勝', side: 0, men: 30000, heads: 120, at: -1, gens: [3, 2], q: 1.1 },
  { name: '石田隊', short: '石田', who: '石田三成、島左近', side: 1, men: 5820, heads: 130, at: N, gens: [7, 6], q: 1.15 },
  { name: '小西隊', short: '小西', who: '小西行長', side: 1, men: 6000, heads: 60, at: C, gens: [], q: 0.95 },
  { name: '島津隊', short: '島津', who: '島津義弘', side: 1, men: 1588, heads: 45, at: C, gens: [5], q: 1.25 },
  { name: '宇喜多隊', short: '宇喜多', who: '宇喜多秀家', side: 1, men: 17220, heads: 125, at: S, gens: [4], q: 1 },
  { name: '大谷隊', short: '大谷', who: '大谷吉継', side: 1, men: 1500, heads: 75, at: W, gens: [], q: 1.25 },
  { name: '小早川隊', short: '小早川', who: '小早川秀秋', side: 1, men: 15000, heads: 140, at: -1, gens: [], q: 1 }
];
export const TOKUGAWA = 4,
  ISHIDA = 5,
  SHIMAZU = 7,
  KOBAYAKAWA = 10;
/** 総大将のいる隊 */
export const LORD: readonly [number, number] = [TOKUGAWA, ISHIDA];
/** 出発地点に選べる隊。軍ごとに、北・中央・南・南西の順 */
export const STARTS: readonly (readonly number[])[] = [
  [0, 1, 2, 3],
  [ISHIDA, SHIMAZU, 8, 9]
];

export type HostState = 'hold' | 'march' | 'fight' | 'gone';
export interface Host {
  readonly i: number;
  readonly def: HostDef;
  side: Side;
  heads: number;
  x: number;
  z: number;
  dir: number;
  state: HostState;
  /** いる前線（なければ -1） */ at: number;
  /** 向かう前線 */ to: number;
  way: Spot[];
  /** 前線に着いてからの秒数 */ fresh: number;
  spd: number;
}
export type FrontPhase = 'wait' | 'march' | 'clash' | 'rest' | 'calm';
export interface Front {
  readonly i: number;
  readonly p: Place;
  phase: FrontPhase;
  t: number;
  /** 両軍の先頭から中心まで（m） */ gap: [number, number];
  /** 前へ出る側か */ go: [boolean, boolean];
  /** 戦線の押し引き（m）。正なら東軍が押している */ tide: number;
  /** 正なら東軍に分がある */ bias: number;
  /** 本陣に敵が届いている */ breach: [boolean, boolean];
  /** 崩れた側 */ lost: Side | -1;
}
/** 戦場の出来事。地図の色と凸で分かるので、知らせるのは大きなことだけにする */
export type News =
  | { k: 'open' | 'signal' | 'lordMoves' | 'lordHere' | 'waver' | 'turn' | 'charge' | 'sortie' }
  | { k: 'broke'; f: number; side: Side }
  | { k: 'peril'; f: number; side: Side; on: boolean }
  | { k: 'fall'; side: Side }
  | { k: 'to'; h: number; f: number };

/** 始まってからの秒数 → その日の分 */
const TIME: readonly (readonly [number, number])[] = [
  [0, 470],
  [16, 480],
  [130, 570],
  [240, 660],
  [370, 720],
  [520, 780],
  [690, 840],
  [880, 900],
  [1200, 990]
];
const NOON = 370,
  K = 0.0016,
  MARCH = 1.75,
  RUN = 4.6,
  WITH = 3.9,
  MEET = 17,
  /** 目の届かない本陣が、敵に届かれてから落ちるまで（駆けつける間を残す） */ SIEGE = 90;
/** 前線ごとの、動き出す秒・はじめの隔たり・前へ出る側・朝の分 */
const OPEN: readonly { t: number; gap: [number, number]; go: [boolean, boolean]; bias: number }[] = [
  { t: 13, gap: [58, 8], go: [true, false], bias: -0.02 },
  { t: 1.5, gap: [64, 13], go: [true, false], bias: 0 },
  { t: 9, gap: [57, 48], go: [true, true], bias: -0.08 },
  { t: 12, gap: [56, 13], go: [true, false], bias: -0.12 },
  { t: 1e9, gap: [13, 60], go: [false, true], bias: 0 }
];
export class Field {
  readonly hosts: Host[];
  readonly fronts: Front[];
  /** 時刻を決める秒数 */ T = 0;
  /** 小早川が寝返った */ turned = false;
  over = false;
  /** 目の前の戦で、兵の一突きが命を奪ってよい人数 */ readonly debt: [number, number] = [0, 0];
  onNews: (n: News) => void = () => {};
  private r: Rng = rng(1);
  private said = new Set<string>();
  private waverT = 0;
  private idle = 0;
  constructor() {
    this.hosts = HOSTS.map((def, i) => ({
      i,
      def,
      side: def.side,
      heads: def.heads,
      x: 0,
      z: 0,
      dir: 0,
      state: 'hold',
      at: def.at,
      to: -1,
      way: [],
      fresh: 99,
      spd: 0
    }));
    this.fronts = PLACES.map((p, i) => ({
      i,
      p,
      phase: 'wait',
      t: 0,
      gap: [0, 0],
      go: [false, false],
      tide: 0,
      bias: 0,
      breach: [false, false],
      lost: -1
    }));
    this.reset(1);
  }
  reset(seed: number): void {
    this.r = rng(seed);
    this.T = 0;
    this.turned = this.over = false;
    this.said.clear();
    this.waverT = this.idle = 0;
    this.debt[0] = this.debt[1] = this.siege[0] = this.siege[1] = 0;
    const g = () => (this.r() + this.r() + this.r() - 1.5) * 0.26;
    this.fronts.forEach((f, i) => {
      const o = OPEN[i]!;
      f.phase = i === J ? 'calm' : 'wait';
      f.t = 0;
      f.gap = [...o.gap];
      f.go = [...o.go];
      f.tide = 0;
      f.bias = o.bias + g();
      f.breach = [false, false];
      f.lost = -1;
    });
    for (const h of this.hosts) {
      h.side = h.def.side;
      h.heads = h.def.heads;
      h.at = h.def.at;
      h.to = -1;
      h.way = [];
      h.state = 'hold';
      h.fresh = 99;
      h.spd = 0;
    }
    const k = this.hosts[KOBAYAKAWA]!,
      t = this.hosts[TOKUGAWA]!;
    k.x = MATSUO.x;
    k.z = MATSUO.z - 74;
    k.dir = Math.PI;
    t.x = MOMOKUBARI.x;
    t.z = MOMOKUBARI.z;
    t.dir = -Math.PI / 2;
    for (const h of this.hosts)
      if (h.at >= 0) {
        const s = this.slot(h);
        h.x = s.x;
        h.z = s.z;
        h.dir = s.dir;
      }
  }
  /** その日の分（0時から） */
  get clock(): number {
    let a = TIME[0]!;
    for (const b of TIME) {
      if (this.T < b[0]) return a[1] + ((b[1] - a[1]) * (this.T - a[0])) / (b[0] - a[0]);
      a = b;
    }
    return a[1];
  }
  men(h: Host): number {
    return Math.round((h.def.men * h.heads) / h.def.heads / 10) * 10;
  }
  /** その軍の残り（いまの味方の隊の合計） */
  total(s: Side): number {
    let n = 0;
    for (const h of this.hosts) if (h.side === s && h.state !== 'gone') n += this.men(h);
    return n;
  }
  here(f: number, s: Side): Host[] {
    return this.hosts.filter(h => h.at === f && h.side === s && h.state !== 'gone');
  }
  /** その前線に総大将の隊がいるか */
  private lordAt(f: number, s: Side): boolean {
    const h = this.hosts[LORD[s]]!;
    return h.at === f && h.state !== 'gone';
  }
  sum(f: number, s: Side): number {
    let n = 0;
    for (const h of this.hosts) if (h.at === f && h.side === s && h.state !== 'gone') n += h.heads;
    return n;
  }
  /** 目の前の戦の結果を書き戻す */
  setHeads(f: number, s: Side, n: number): void {
    const L = this.here(f, s),
      a = this.sum(f, s);
    if (!L.length || a <= 0) return;
    for (const h of L) h.heads = Math.max(0, (h.heads * n) / a);
  }
  /** 戦線の中心 */
  line(f: Front): Spot {
    return { x: f.p.at.x + f.p.ax * f.tide, z: f.p.at.z + f.p.az * f.tide };
  }
  /** 前線での隊の置き場所。戦線の後ろに横へ並ぶ */
  slot(h: Host): { x: number; z: number; dir: number } {
    const f = this.fronts[h.at]!,
      p = f.p,
      L = this.here(h.at, h.side),
      n = L.length,
      k = Math.max(0, L.indexOf(h)),
      s = h.side ? 1 : -1,
      back = f.phase === 'clash' || f.phase === 'rest' ? 11 : f.gap[h.side] + 5,
      u = (f.phase === 'clash' || f.phase === 'rest' ? f.tide : 0) + s * back,
      l = (k - (n - 1) / 2) * 34;
    return { x: p.at.x + p.ax * u - p.az * l, z: p.at.z + p.az * u + p.ax * l, dir: Math.atan2(-p.ax * s, -p.az * s) };
  }
  private once(k: string, f: () => void): void {
    if (!this.said.has(k)) {
      this.said.add(k);
      f();
    }
  }

  /** live：目の前で本当に戦っている前線。その人数は減らさず、討たれるべき人数だけを debt に積む。slow：武者が共に歩いている隊 */
  step(dt: number, live: number, slow: number): void {
    if (this.over) return;
    let a = 0,
      b = 0;
    for (const h of this.hosts)
      if (h.i !== TOKUGAWA && h.i !== KOBAYAKAWA) {
        a += h.state === 'gone' ? 0 : h.heads;
        b += h.def.heads;
      }
    const done = 1 - a / b,
      plan = 0.4 * clamp((this.T - 20) / (NOON - 20));
    this.T += dt * (this.T < NOON ? clamp(1 + (done - plan) * 4, 1, 2.2) : clamp(1 + (done - 0.55) * 2, 1, 1.7));
    const T = this.T;
    if (T > 15) this.once('open', () => this.onNews({ k: 'open' }));
    if (T > 13) this.once('signal', () => this.onNews({ k: 'signal' }));
    if (T > 130)
      this.once('lord', () => {
        const h = this.hosts[TOKUGAWA]!;
        h.x = 712;
        h.z = -68;
        h.to = J;
        h.state = 'march';
        h.way = [
          { x: 560, z: -80 },
          { x: 354, z: -92 },
          { x: 268, z: -196 }
        ];
        this.onNews({ k: 'lordMoves' });
      });
    if (T > NOON && !this.turned) this.waver(dt);
    this.sortie(dt);
    for (const h of this.hosts) this.walk(h, dt, h.i === slow);
    for (const f of this.fronts) this.stepFront(f, dt, f.i === live);
  }
  /** 日が傾いても決着がつかず、戦う隊がいなくなったら、家康が本隊を率いて笹尾山へ攻めかかる */
  private sortie(dt: number): void {
    const h = this.hosts[TOKUGAWA]!;
    if (h.at !== J || this.here(J, 1).length) {
      this.idle = 0;
      return;
    }
    this.idle = this.fronts.some(f => f.phase === 'clash') ? 0 : this.idle + dt;
    if (this.T > 1100 || (this.T > 700 && this.idle > 14)) {
      h.at = -1;
      h.to = N;
      h.state = 'march';
      h.way = [];
      this.idle = 0;
      this.onNews({ k: 'sortie' });
    }
  }
  /** 小早川の迷い。西軍が大きく勝っていれば、寝返りをためらう */
  private waver(dt: number): void {
    const e = this.hosts.reduce((n, h) => n + (h.side === 0 && h.state !== 'gone' && h.i !== TOKUGAWA ? h.heads : 0), 0),
      w = this.hosts.reduce((n, h) => n + (h.side === 1 && h.state !== 'gone' && h.i !== KOBAYAKAWA ? h.heads : 0), 0);
    if (w > e * 2.4 && (this.waverT += dt) < 110) {
      this.once('waver', () => this.onNews({ k: 'waver' }));
      return;
    }
    this.turn();
  }
  private turn(): void {
    this.turned = true;
    const h = this.hosts[KOBAYAKAWA]!;
    h.side = 0;
    h.to = W;
    h.state = 'march';
    h.way = [
      { x: -262, z: 420 },
      { x: -236, z: 330 },
      { x: -272, z: 232 }
    ];
    if (!this.here(W, 1).length) {
      h.to = this.pick(h);
      h.way = [
        { x: -262, z: 420 },
        { x: -236, z: 330 }
      ];
    }
    this.onNews({ k: 'turn' });
  }

  // ---- 隊の動き ----
  private walk(h: Host, dt: number, slow: boolean): void {
    h.fresh += dt;
    if (h.state === 'gone') return;
    if (h.at >= 0) {
      const s = this.slot(h);
      this.toward(h, s, (this.fronts[h.at]!.phase === 'clash' ? 3.4 : RUN) * dt);
      if (Math.hypot(s.x - h.x, s.z - h.z) < 2) h.dir = s.dir;
      h.state = this.fronts[h.at]!.phase === 'clash' ? 'fight' : 'hold';
      return;
    }
    if (h.to < 0) {
      h.spd = 0;
      if (h.state !== 'hold') h.state = 'hold';
      return;
    }
    h.state = 'march';
    const v = slow ? WITH : h.i === KOBAYAKAWA ? 6.2 : RUN,
      g = h.way[0] ?? this.entry(h);
    if (this.toward(h, g, v * dt) && h.way.length) h.way.shift();
    h.spd = v;
    const p = this.fronts[h.to]!.p,
      d = Math.hypot(p.at.x - h.x, p.at.z - h.z);
    if (!h.way.length && (d < 64 || Math.hypot(g.x - h.x, g.z - h.z) < 5)) this.arrive(h);
  }
  /** 目当てへ進む。着いたら true */
  private toward(h: Host, g: Spot, m: number): boolean {
    const x = g.x - h.x,
      z = g.z - h.z,
      l = Math.hypot(x, z);
    if (l < Math.max(m, 0.4)) {
      h.x = g.x;
      h.z = g.z;
      return true;
    }
    h.x += (x / l) * m;
    h.z += (z / l) * m;
    if (l > 2) h.dir = Math.atan2(x, z);
    return false;
  }
  /** 前線へ入る所：自軍の側の後ろ */
  private entry(h: Host): Spot {
    const p = this.fronts[h.to]!.p,
      s = h.side ? 1 : -1,
      k = h.i === TOKUGAWA && h.to === J ? 30 : 54;
    return { x: p.at.x + p.ax * s * k, z: p.at.z + p.az * s * k };
  }
  private arrive(h: Host): void {
    const f = this.fronts[h.to]!,
      s = h.side,
      o = (1 - s) as Side,
      foes = this.here(f.i, o).length,
      own = this.here(f.i, s).length;
    h.at = f.i;
    h.to = -1;
    h.fresh = 0;
    h.spd = 0;
    const seat = h.i === TOKUGAWA && f.i === J;
    if (seat) {
      f.gap[0] = 13;
      this.onNews({ k: 'lordHere' });
    }
    if (f.phase === 'calm' || f.phase === 'rest') {
      f.tide = f.p.deep[o] && foes ? f.tide * 0.3 : 0;
      if (!own && !seat) f.gap[s] = 52;
      if (foes) {
        f.phase = 'march';
        f.t = 0;
        f.lost = -1;
        f.go = [s === 0, s === 1];
        f.gap[o] = 9;
        f.bias = (this.r() - 0.5) * 0.16;
      } else {
        f.phase = 'calm';
        f.t = 0;
      }
    }
  }
  /** 次に向かう前線。味方が押されている所、総大将のいる所ほど急ぐ */
  private pick(h: Host): number {
    const s = h.side,
      o = (1 - s) as Side;
    let b = -1,
      q = 1e9;
    for (const f of this.fronts) {
      const foe = this.sum(f.i, o);
      if (!this.here(f.i, o).length) continue;
      const own = this.sum(f.i, s),
        p = f.p.at;
      let k = Math.hypot(p.x - h.x, p.z - h.z);
      if (own > 0) k -= 70 + 170 * clamp(1 - own / Math.max(foe, 1));
      if (f.i === J) k -= s ? 90 : 420;
      if (f.i === N && s === 0) k += this.T < NOON + 90 ? 150 : -170;
      if (k < q) {
        q = k;
        b = f.i;
      }
    }
    return b;
  }
  /** 手の空いた隊を、次の前線へ送り出す */
  private send(h: Host): void {
    if (h.i === TOKUGAWA || h.i === ISHIDA || h.state === 'gone') return;
    const to = this.pick(h);
    if (to < 0 || to === h.at) return;
    h.at = -1;
    h.to = to;
    h.state = 'march';
    h.way = [];
    this.onNews({ k: 'to', h: h.i, f: to });
  }

  // ---- 前線 ----
  private stepFront(f: Front, dt: number, live: boolean): void {
    f.t += dt;
    const a = this.sum(f.i, 0),
      b = this.sum(f.i, 1);
    switch (f.phase) {
      case 'wait':
        if (this.T > OPEN[f.i]!.t) {
          f.phase = 'march';
          f.t = 0;
        }
        break;
      case 'march': {
        for (const s of [0, 1] as const) if (f.go[s] && f.gap[s] > 4) f.gap[s] -= MARCH * dt;
        if (!this.here(f.i, 0).length || !this.here(f.i, 1).length) {
          f.phase = 'calm';
          f.t = 0;
        } else if (f.gap[0] + f.gap[1] < MEET) {
          f.phase = 'clash';
          f.t = 0;
          f.tide = clamp((f.gap[1] - f.gap[0]) / 2, -8, 8);
        }
        break;
      }
      case 'clash': {
        if ((!a && !this.lordAt(f.i, 0)) || (!b && !this.lordAt(f.i, 1))) {
          f.phase = 'rest';
          f.t = 0;
          f.lost = a ? 1 : 0;
          break;
        }
        const late = this.T > 640 ? 3.2 : this.T > NOON + 100 ? 2.2 : this.T > NOON ? 1.6 : 1,
          tired = 1 + Math.max(0, this.T - 760) / 170,
          pow = (s: Side) =>
            this.here(f.i, s).reduce(
              (n, h) =>
                n + h.heads * h.def.q * (h.fresh < 50 && (h.i === KOBAYAKAWA || (this.turned && s === 0)) ? 2.7 : h.fresh < 40 ? 1.5 : 1),
              0
            ),
          k = f.bias * (this.turned ? 0.4 : 1),
          A = Math.max(pow(0), 6),
          B = Math.max(pow(1), 6),
          g = K * Math.sqrt(A * B) * late * tired,
          loss = [g * (B / A) ** 0.3 * (1 - k), g * (A / B) ** 0.3 * (1 + k)] as const;
        if (live) {
          this.debt[0] = Math.min(3, this.debt[0] + loss[0] * dt);
          this.debt[1] = Math.min(3, this.debt[1] + loss[1] * dt);
        } else {
          this.setHeads(f.i, 0, Math.max(0, a - loss[0] * dt));
          this.setHeads(f.i, 1, Math.max(0, b - loss[1] * dt));
        }
        const lim = [f.p.deep[1] ? f.p.deep[1] - 4 : 24, f.p.deep[0] ? f.p.deep[0] - 4 : 24] as const,
          r = clamp(((a - b) / Math.max(a + b, 1)) * 1.5, -1, 1),
          want = r * (r > 0 ? lim[0] : lim[1]),
          v = clamp(Math.abs(want - f.tide) * 0.035, 0.06, 0.85);
        f.tide += clamp(want - f.tide, -v * dt, v * dt);
        for (const s of [0, 1] as const) {
          const d = f.p.deep[s];
          if (!this.lordAt(f.i, s)) continue;
          const q = s ? f.tide : -f.tide,
            on = d ? (f.breach[s] ? q > d - 20 : q > d - 10) : (s ? b : a) < 9;
          if (on !== f.breach[s]) {
            f.breach[s] = on;
            this.onNews({ k: 'peril', f: f.i, side: s, on });
          }
          if (on && !live) this.press(s, dt);
        }
        for (const s of [0, 1] as const) {
          const n = s ? b : a,
            L = this.here(f.i, s),
            full = L.reduce((q, h) => q + h.def.heads, 0);
          if (n < Math.max(11, full * 0.19) && !this.lordAt(f.i, s)) {
            this.crush(f, s);
            break;
          }
        }
        break;
      }
      case 'rest':
        if (f.t > 5.5) {
          const s = (1 - f.lost) as Side;
          f.phase = 'calm';
          f.t = 0;
          f.breach = [false, false];
          f.gap[s] = 11;
          for (const h of this.here(f.i, s)) this.send(h);
        }
        break;
      case 'calm':
        if (this.here(f.i, 0).length && this.here(f.i, 1).length && f.t > 1) {
          f.phase = 'march';
          f.t = 0;
        } else if (f.t > 9) {
          f.t = 0;
          for (const s of [0, 1] as const) if (!this.here(f.i, (1 - s) as Side).length) for (const h of this.here(f.i, s)) this.send(h);
        }
        break;
    }
    // 小西隊が崩れた後の島津隊は、家康の本陣めがけて突き進む
    if (f.i === C && this.turned && f.phase === 'clash' && !live) {
      const h = this.hosts[SHIMAZU]!;
      if (h.at === C && h.heads > 12 && this.hosts[TOKUGAWA]!.at === J && this.sum(C, 1) < 48)
        this.once('charge', () => {
          h.at = -1;
          h.to = J;
          h.state = 'march';
          h.way = [];
          this.onNews({ k: 'charge' });
        });
    }
  }
  /** 片方が崩れる */
  crush(f: Front, s: Side): void {
    if (f.phase !== 'clash') return;
    f.phase = 'rest';
    f.t = 0;
    f.lost = s;
    for (const h of this.here(f.i, s)) {
      h.state = 'gone';
      h.at = -1;
      h.heads = 0;
    }
    this.onNews({ k: 'broke', f: f.i, side: s });
  }
  private siege: [number, number] = [0, 0];
  /** 目の届かない本陣が攻め落とされるまで */
  private press(s: Side, dt: number): void {
    this.siege[s] += dt;
    if (this.siege[s]! > SIEGE) {
      this.siege[s] = 0;
      this.onNews({ k: 'fall', side: s });
    }
  }
  /** 総大将の居場所 */
  seat(s: Side): Spot {
    const h = this.hosts[LORD[s]]!;
    return s ? SASAO : h.at === J ? JINBANO : { x: h.x, z: h.z };
  }

  // ---- 通信 ----  隊ごとに [軍, 位置, 向き, 人数, 様子, 前線]、前線ごとに [段, 押し引き, 隔たり×2, 破られた本陣]
  pack(): unknown {
    return [
      Math.round(this.T * 10) / 10,
      this.turned ? 1 : 0,
      this.hosts.map(h => [
        h.side,
        Math.round(h.x),
        Math.round(h.z),
        Math.round(h.dir * 10) / 10,
        Math.round(h.heads),
        STATES.indexOf(h.state),
        h.at,
        h.to
      ]),
      this.fronts.map(f => [
        PH.indexOf(f.phase),
        Math.round(f.tide * 10) / 10,
        Math.round(f.gap[0]),
        Math.round(f.gap[1]),
        (f.breach[0] ? 1 : 0) | (f.breach[1] ? 2 : 0),
        f.lost
      ])
    ];
  }
  unpack(o: unknown): void {
    if (!Array.isArray(o)) return;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    this.T = n(o[0]);
    this.turned = o[1] === 1;
    (o[2] as number[][] | undefined)?.forEach((q, i) => {
      const h = this.hosts[i];
      if (!h) return;
      h.side = q[0] === 1 ? 1 : 0;
      h.x = n(q[1]);
      h.z = n(q[2]);
      h.dir = n(q[3]);
      h.heads = n(q[4]);
      h.state = STATES[n(q[5])] ?? 'hold';
      h.at = n(q[6]);
      h.to = n(q[7]);
    });
    (o[3] as number[][] | undefined)?.forEach((q, i) => {
      const f = this.fronts[i];
      if (!f) return;
      f.phase = PH[n(q[0])] ?? 'calm';
      f.tide = n(q[1]);
      f.gap = [n(q[2]), n(q[3])];
      f.breach = [(n(q[4]) & 1) > 0, (n(q[4]) & 2) > 0];
      f.lost = q[5] === 0 ? 0 : q[5] === 1 ? 1 : -1;
    });
  }
}
const STATES: readonly HostState[] = ['hold', 'march', 'fight', 'gone'],
  PH: readonly FrontPhase[] = ['wait', 'march', 'clash', 'rest', 'calm'];

const KAN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
/** 分 →「巳の刻」 */
export const koku = (m: number): string => `${KAN[Math.floor((m + 60) / 120) % 12]!}の刻`;
/** 分 →「午前10時20分ごろ」（10分刻み） */
export const hour = (m: number, short = false): string => {
  const q = Math.floor(m / 10) * 10,
    h = Math.floor(q / 60),
    a = q % 60,
    pm = h >= 12;
  return `${pm ? '午後' : '午前'}${pm ? h - 12 : h}時${a ? (a === 30 ? '半' : `${a}分`) : ''}${short ? '' : 'ごろ'}`;
};
