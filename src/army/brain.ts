// 足軽の組。六人ほどが肩を並べて戦列を作り、組ごとに次の動きを決める
//  - 戦列：受け持つ所に横へ並び、敵の間合いの外でにらみ合う。機を見てそろって踏み込み、打っては下がる。減った組は控えに回り、控えの組が前へ出る
//  - 囲む：名のある敵を半円に囲む。踏み込むのは一人ずつで、ほかは切先を向けて逃げ道をふさぐ
//  - 守る：囲まれた味方の武将の、太刀の届かない横と後ろに付く。手負いの将が退く時や、本陣に敵が迫った時も駆けつける
//  - 回る：敵の列の端が空いていれば、大きく外を回って横から突く
//  - 下がる：押し負けた組は、敵に槍を向けたまま下がって数を合わせる
// もとにした考え方：戦列の押し引き（間合いの外で息を整え、短く打ち合う）、集団での受け持ちの割り振り、味方の射線に入らない位置取り。出典は「史実と出典」に載せた
import type { Fighter } from '../combat/rules';
import type { Side, Spot } from '../game/route';
import { clamp, dampAng, wrap, type Rng } from '../core/math';
import { Kind, able, ranked, type Soldier } from './soldier';

export type Order = 'line' | 'hunt' | 'guard' | 'flank' | 'back';
export interface Squad {
  readonly id: number;
  readonly side: Side;
  readonly men: Soldier[];
  o: Order;
  /** 囲む・守る相手 */ t: Fighter | null;
  /** 前列の真ん中と向き。囲む・守る時は、相手の位置と、組が受け持つ方角 */ x: number;
  z: number;
  dir: number;
  /** 次に考え直すまで */ T: number;
  /** 様子を見直すまで */ look: number;
  /** 並び直すまで */ sort: number;
  /** 踏み込んでいる残りと、次に踏み込むまで（秒） */ press: number;
  rest: number;
  /** 受け持つ横の位置（m）。back なら控え */ u: number;
  back: boolean;
  /** 回り込む道筋と、横から攻めている残り（秒） */ way: Spot[];
  free: number;
  /** 並んで戦える人数、そのうち前列 */ n: number;
  nf: number;
  /** 目の前の敵までの隔たり、敵のいる向き */ gap: number;
  ex: number;
  ez: number;
  /** 組の者がいま集まっている所と、その周りの味方と敵の数 */ cx: number;
  cz: number;
  na: number;
  ne: number;
  /** 名のある敵に気づいている残り（秒）。誰か一人が見つけるか、斬られるまでは、背後の敵に気づかない */ alert: number;
  /** 囲みの広がり。相手のそばに敵の兵が多いほど、囲まずに正面から当たる（0..1） */ wide: number;
}
export const newSquad = (id: number, side: Side, r: Rng): Squad => ({
  id,
  side,
  men: [],
  o: 'line',
  t: null,
  x: 0,
  z: 0,
  dir: 0,
  T: r() * 1.5,
  look: r() * 0.2,
  sort: 0,
  press: 0,
  rest: r.r(0.5, 3),
  u: 0,
  back: false,
  way: [],
  free: 0,
  n: 0,
  nf: 0,
  gap: 99,
  ex: 0,
  ez: 0,
  cx: 0,
  cz: 0,
  na: 0,
  ne: 0,
  alert: 0,
  wide: 1
});
/** 名のある者の様子の読み取り方 */
export interface Reading {
  /** 残り体力（0..1） */ hp(f: Fighter): number;
  /** 総大将か */ lord(f: Fighter): boolean;
  /** 隙ができているか */ open(f: Fighter): boolean;
  /** いま斬りつけてくるところか */ swing(f: Fighter): boolean;
  /** 体の向き */ face(f: Fighter): number;
  /** 作法を破って、兵の怒りを買っているか */ shamed(f: Fighter): boolean;
  /** 手負いで退いているところか */ flee(f: Fighter): boolean;
  /** 得物の届く所（m） */ reach(f: Fighter): number;
  /** 鉄砲で狙いを付けているか */ aims(f: Fighter): boolean;
  /** 立て続けに兵を倒した者への恐れ（0..） */ dread(f: Fighter): number;
}
export interface Ground {
  x: number;
  z: number;
  ax: number;
  az: number;
}
export interface Scene {
  B: Ground;
  men: readonly [readonly Soldier[], readonly Soldier[]];
  F: readonly Fighter[];
  squads: readonly Squad[];
  eye: Reading;
  r: Rng;
}
export interface Seat {
  x: number;
  z: number;
  face: number;
}

/** 肩を並べる間（m）、前列と後列の間、一組が受け持つ幅 */
export const ABREAST = 1.06,
  DEPTH = 1.2,
  SECTOR = 5.2;
/** にらみ合う時と、踏み込んだ時の、前列から敵までの隔たり（m） */
const HOLD = 3.45,
  PRESS = 2.4;
/** 囲む時に隣と空ける角度と、守る時に付く方角（敵の来る向きを 0 とする） */
const RINGA = 0.74,
  NARROW = 0.42,
  FLANKS = [1.3, -1.3, 1.95, -1.95, 2.65, -2.65];
/** 戦場の横の位置と、その軍から見た前への進み */
const lateral = (B: Ground, p: Spot): number => (p.z - B.z) * B.ax - (p.x - B.x) * B.az;
const ahead = (B: Ground, side: Side, p: Spot): number => ((p.x - B.x) * B.ax + (p.z - B.z) * B.az) * (side ? -1 : 1);
export const tally = (L: readonly Soldier[], x: number, z: number, r: number): number => {
  let n = 0;
  for (const m of L) if (able(m) && Math.abs(m.x - x) < r && Math.abs(m.z - z) < r && Math.hypot(m.x - x, m.z - z) < r) n++;
  return n;
};
/** 二点の間に立ちはだかる兵の数 */
export const between = (L: readonly Soldier[], a: Spot, b: Spot): number => {
  const x = b.x - a.x,
    z = b.z - a.z,
    d = Math.hypot(x, z);
  if (d < 4) return 0;
  let n = 0;
  for (const m of L) {
    if (!able(m)) continue;
    const p = m.x - a.x,
      q = m.z - a.z,
      f = (p * x + q * z) / d;
    if (f > 1 && f < d - 1.8 && Math.abs(p * z - q * x) / d < 1.3) n++;
  }
  return n;
};

/** 戦が始まる時、いま立っている所から組をまとめる */
export function rally(q: Squad, c: Scene): void {
  const L = q.men.filter(ranked),
    s = q.side ? -1 : 1;
  q.o = 'line';
  q.t = null;
  q.back = false;
  q.press = 0;
  q.free = 0;
  q.way = [];
  q.dir = Math.atan2(c.B.ax * s, c.B.az * s);
  q.n = L.length;
  q.sort = 0;
  if (!L.length) return;
  let x = 0,
    z = 0,
    f = -1e9;
  for (const m of L) {
    x += m.x / L.length;
    z += m.z / L.length;
    f = Math.max(f, ahead(c.B, q.side, m));
  }
  const d = f - ahead(c.B, q.side, { x, z }),
    n = Math.sin(q.dir),
    k = Math.cos(q.dir);
  q.x = x + n * Math.min(d, 2.5);
  q.z = z + k * Math.min(d, 2.5);
  q.u = lateral(c.B, q);
}
/** 並び順を決める。前にいる者から前列に入れ、左右は今の並びのままにして、味方どうしが交差しないようにする */
export function arrange(q: Squad): void {
  const L = q.men.filter(ranked),
    s = Math.sin(q.dir),
    c = Math.cos(q.dir),
    f = (m: Soldier) => (m.x - q.x) * s + (m.z - q.z) * c,
    l = (m: Soldier) => (m.x - q.x) * c - (m.z - q.z) * s;
  q.n = L.length;
  if (q.o === 'hunt' || q.o === 'guard') {
    const a = (m: Soldier) => wrap(Math.atan2(m.x - q.x, m.z - q.z) - q.dir);
    L.sort((p, r) => a(p) - a(r)).forEach((m, i) => {
      m.k = i;
      m.front = true;
    });
    q.nf = L.length;
    return;
  }
  const w = (m: Soldier) => f(m) + (m.front ? 0.7 : 0) - (m.kind === Kind.Sword ? 1.3 : m.kind === Kind.Torch ? 0.7 : 0);
  L.sort((a, b) => w(b) - w(a));
  q.nf = L.length < 4 ? L.length : L.length < 6 ? 3 : 4;
  L.slice(0, q.nf)
    .sort((a, b) => l(a) - l(b))
    .forEach((m, i) => {
      m.k = i;
      m.front = true;
    });
  L.slice(q.nf)
    .sort((a, b) => l(a) - l(b))
    .forEach((m, i) => {
      m.k = i;
      m.front = false;
    });
}
const span = (q: Squad): number => NARROW + (RINGA - NARROW) * q.wide;
/** 組の中での自分の立ち位置 */
export function seatOf(q: Squad, m: Soldier, eye: Reading, o: Seat): Seat {
  const at = (l: number, f: number) => {
    const s = Math.sin(q.dir),
      c = Math.cos(q.dir);
    o.x = q.x + s * f + c * l;
    o.z = q.z + c * f - s * l;
    o.face = q.dir;
  };
  if (q.o === 'hunt' && q.t) {
    const T = q.t,
      F = eye.face(T);
    let a = q.dir + (m.k - (q.n - 1) / 2) * span(q);
    if (T.human) {
      const d = wrap(a - F),
        M = 2.1;
      if (Math.abs(d) > M) a = F + Math.sign(d) * (M - (Math.abs(d) - M) * 0.25);
    }
    // 太刀の届く前では遠く、横と後ろでは近くに立つ
    const front = Math.cos(wrap(a - F)),
      R =
        Math.max(3.2, eye.reach(T) + 0.55) -
        (front < 0.2 ? 0.35 : 0) +
        Math.min(eye.dread(T) * 0.11, 0.7) * (front > 0 ? 1 : 0.4) +
        (m.seed - 0.5) * 0.3;
    o.x = T.x + Math.sin(a) * R;
    o.z = T.z + Math.cos(a) * R;
    o.face = a + Math.PI;
    return o;
  }
  if (q.o === 'guard' && q.t) {
    const T = q.t,
      a = q.dir + FLANKS[m.k % 6]! + (m.seed - 0.5) * 0.2,
      R = Math.max(2.7, eye.reach(T) + 0.3);
    o.x = T.x + Math.sin(a) * R;
    o.z = T.z + Math.cos(a) * R;
    o.face = Math.abs(wrap(a - q.dir)) > 2.2 ? a : q.dir + wrap(a - q.dir) * 0.45;
    return o;
  }
  if (q.o === 'flank') {
    at(((m.k % 2) - 0.5) * 1.15, -(m.k >> 1) * 1.35 - (m.front ? 0 : 2.6));
    return o;
  }
  const N = m.front ? q.nf : q.n - q.nf,
    shift = m.front ? 0 : (q.nf - N) % 2 ? 0 : N ? ABREAST / 2 : 0;
  at((m.k - (N - 1) / 2) * ABREAST + shift + m.ox * 0.7, (m.front ? 0 : -DEPTH) + m.oz * 0.9);
  return o;
}
/** 周りの様子を見る */
export function survey(q: Squad, c: Scene): void {
  const foes = c.men[1 - q.side]!,
    s = Math.sin(q.dir),
    k = Math.cos(q.dir);
  q.gap = 99;
  q.ex = q.ez = 0;
  const see = (x: number, z: number, w: number, r: number) => {
    const a = x - q.x,
      b = z - q.z,
      d = Math.hypot(a, b);
    if (d < 9) {
      const v = w / (d + 1) / Math.max(d, 0.1);
      q.ex += a * v;
      q.ez += b * v;
    }
    const f = a * s + b * k;
    if (f > -1.4 && f - r < q.gap && Math.abs(a * k - b * s) < 3) q.gap = f - r;
  };
  for (const m of foes) if (able(m) && m.mode !== 'watch') see(m.x, m.z, 1, 0);
  for (const f of c.F) if (f.side !== q.side && f.alive && !f.duel) see(f.x, f.z, 2, 0);
  let n = 0,
    x = 0,
    z = 0;
  for (const m of q.men)
    if (ranked(m) && Math.hypot(m.x - q.x, m.z - q.z) < 14) {
      x += m.x;
      z += m.z;
      n++;
    }
  q.cx = n ? x / n : q.x;
  q.cz = n ? z / n : q.z;
  q.na = tally(c.men[q.side]!, q.cx, q.cz, 9);
  q.ne = tally(foes, q.cx, q.cz, 10);
  if (q.o === 'hunt' && q.t) {
    const e = tally(foes, q.t.x, q.t.z, 4.5);
    q.wide = e >= 4 ? 0 : 1 - e * 0.22;
  }
}
/** 戦列を整える。人数の多い組を前へ、減った組を控えへ回し、左右は今の並びのまま等間隔に受け持たせる */
export function dress(side: Side, c: Scene): void {
  const L = c.squads.filter(q => q.side === side && q.o === 'line' && q.free <= 0 && q.n > 0),
    E = c.squads.filter(q => q.side !== side && q.n > 0 && q.o !== 'flank');
  if (!L.length) return;
  let mid = 0,
    w = 0;
  for (const e of E) {
    mid += lateral(c.B, e) * e.n;
    w += e.n;
  }
  mid = clamp(w ? (mid / w) * 0.5 : 0, -5, 5);
  const nf = Math.min(L.length, clamp(E.filter(e => !e.back).length + 1, 4, 6)),
    rank = [...L].sort((a, b) => b.n + (b.back ? 0 : 1.6) - a.n - (a.back ? 0 : 1.6)),
    U = (a: Squad, b: Squad) => lateral(c.B, a) - lateral(c.B, b);
  rank
    .slice(0, nf)
    .sort(U)
    .forEach((q, i) => {
      q.back = false;
      q.u = mid + (i - (nf - 1) / 2) * SECTOR;
    });
  const R = rank.slice(nf).sort(U);
  R.forEach((q, i) => {
    q.back = true;
    q.press = 0;
    q.u = mid + (i - (R.length - 1) / 2) * SECTOR * 1.6;
  });
}
/** 次の動きを決める。それぞれの動きの見込みを点にして、いちばん高いものを選ぶ */
export function decide(q: Squad, c: Scene): void {
  const { B, F, squads: all, eye, r } = c,
    foes = c.men[1 - q.side]!,
    s = q.side ? 1 : -1,
    { cx: x, cz: z, na, ne } = q,
    was = q.o,
    me = { x, z };
  q.T = r.r(0.9, 1.5);
  if (!q.n) {
    q.o = 'line';
    q.t = null;
    return;
  }
  const same = (o: Order, t: Fighter | null) =>
      all.reduce((n, k) => n + (k !== q && k.side === q.side && k.o === o && k.n > 0 && (!t || k.t === t) ? 1 : 0), 0),
    kept = all.reduce((n, k) => n + (k !== q && k.side === q.side && k.o === 'line' && k.n > 1 ? 1 : 0), 0),
    thin = kept < 3 ? 0.34 : 0; // 戦列を空けてまでは動かない
  let best: Order = 'line',
    k = 0.62 + r() * 0.08,
    t: Fighter | null = null,
    way: Spot[] = [];
  for (const f of F) {
    if (!f.alive || f.duel) continue;
    const d = Math.hypot(f.x - x, f.z - z),
      lord = eye.lord(f),
      weak = eye.hp(f) < 0.5 ? 0.22 : 0,
      flee = eye.flee(f);
    if (f.side !== q.side) {
      if (d > 25) continue;
      const n = same('hunt', f),
        mad = eye.shamed(f),
        aid = tally(foes, f.x, f.z, 4.5);
      if (n >= (f.human ? (mad ? 3 : 1) : lord ? 4 : flee || aid > 2 ? 1 : 2)) continue; // 兵に守られた将へは、列を崩してまで向かわない
      const v =
        (mad ? 0.6 : 0) -
        (flee ? 0.2 : 0) +
        1.04 -
        d / 22 +
        (lord ? 0.6 : 0) +
        weak +
        (na > ne ? 0.12 : ne > na * 1.6 ? -0.25 : 0) -
        n * 0.2 +
        (was === 'hunt' && q.t === f ? 0.18 : 0) -
        (lord || mad || d < 7 ? 0 : thin) -
        Math.min(aid, 6) * 0.065 -
        Math.min(between(foes, me, f), 5) * 0.1 +
        (q.back ? 0.12 : 0) +
        r() * 0.1;
      if (v > k) {
        k = v;
        best = 'hunt';
        t = f;
      }
      continue;
    }
    const R = lord ? 14 : 5.2;
    if (d > (lord ? 72 : 24)) continue;
    let e = tally(foes, f.x, f.z, R);
    for (const g of F) if (g.side !== q.side && g.alive && Math.hypot(g.x - f.x, g.z - f.z) < R + 1) e += 2;
    if (e < (lord || flee ? 1 : 3) || (!lord && !flee && e <= tally(c.men[q.side]!, f.x, f.z, R) * 0.8)) continue;
    const n = same('guard', f);
    if (n >= (lord ? 3 : flee ? 2 : 1)) continue;
    const v =
      0.78 +
      (flee ? 0.34 : 0) +
      Math.min(e, 6) * 0.08 +
      (lord ? 0.62 : 0) +
      weak -
      d / (lord ? 120 : 36) -
      n * 0.16 -
      (lord ? 0 : thin * 0.5) +
      (q.back ? 0.1 : 0) +
      (was === 'guard' && q.t === f ? 0.1 : 0);
    if (v > k) {
      k = v;
      best = 'guard';
      t = f;
    }
  }
  // 敵の列の端が空いているか
  if (was === 'line' && q.free <= 0 && q.n >= 3 && kept >= 2 && same('flank', null) < 1) {
    let a = 1e9,
      b = -1e9,
      v = 0,
      n = 0;
    for (const m of foes)
      if (able(m) && m.kind !== Kind.Gun) {
        const u = lateral(B, m),
          p = ahead(B, q.side, m);
        if (Math.abs(p) > 9) continue;
        a = Math.min(a, u);
        b = Math.max(b, u);
        v += p;
        n++;
      }
    const u = lateral(B, q);
    if (n > 5) {
      const e = u > (a + b) / 2 ? 1 : -1,
        end = e > 0 ? b : a,
        out = (u - end) * e;
      if (out > -4.5 && (q.ne < 5 || q.back)) {
        const w = 0.74 + (na >= ne ? 0.08 : 0) + (q.back ? 0.12 : 0) + r() * 0.14;
        if (w > k) {
          k = w;
          best = 'flank';
          t = null;
          v /= n;
          const at = (l: number, f: number): Spot => ({ x: B.x - B.az * l - B.ax * s * f, z: B.z + B.ax * l - B.az * s * f });
          way = [at(end + e * 7.5, Math.min(ahead(B, q.side, q), v - 4)), at(end + e * 8, v + 0.5), at(end + e * 4.2, v + 1.2)];
          q.T = 6.5;
        }
      }
    }
  }
  if (ne >= 5 && na < ne * 0.5 && was !== 'back') {
    const v = 0.96 + (ne - na) * 0.03;
    if (v > k) {
      best = 'back';
      t = null;
      way = [{ x: x + B.ax * s * 7.5, z: z + B.az * s * 7.5 }];
      q.T = 3;
    }
  }
  if (was === 'flank' && best !== 'hunt' && q.way.length) {
    q.T = 1;
    return;
  } // 回り込みは途中でやめない
  if (best !== was || t !== q.t) {
    q.sort = 0;
    q.press = 0;
    if ((best === 'hunt' || best === 'guard') && t)
      q.dir = best === 'hunt' ? Math.atan2(x - t.x, z - t.z) : Math.atan2(q.ex || B.ax * -s, q.ez || B.az * -s);
    else if (was === 'hunt' || was === 'guard') {
      regroup(q, c);
    }
  }
  q.o = best;
  q.t = t;
  q.way = way;
}
/** 囲みや守りを解いて、いま立っている所から並び直す */
function regroup(q: Squad, c: Scene): void {
  let x = 0,
    z = 0,
    n = 0;
  for (const m of q.men)
    if (ranked(m)) {
      x += m.x;
      z += m.z;
      n++;
    }
  if (n) {
    q.x = x / n;
    q.z = z / n;
  }
  const s = q.side ? -1 : 1;
  q.dir = Math.atan2(c.B.ax * s, c.B.az * s);
}
/** 組を1コマ動かす。mean は同じ軍の前列の、平均の進み */
export function advance(q: Squad, dt: number, c: Scene, mean: number): void {
  const { B, r } = c,
    s = q.side ? -1 : 1,
    base = Math.atan2(B.ax * s, B.az * s);
  q.T -= dt;
  q.sort -= dt;
  q.free -= dt;
  q.rest -= dt;
  q.press -= dt;
  if ((q.o === 'hunt' || q.o === 'guard') && q.t) {
    const T = q.t;
    q.x = T.x;
    q.z = T.z;
    if (q.o === 'guard') {
      if (q.ex || q.ez) q.dir = dampAng(q.dir, Math.atan2(q.ex, q.ez), 1.6, dt);
      return;
    }
    // 同じ相手を囲む組とは、受け持つ方角を分ける
    let x = 0,
      z = 0;
    for (const m of q.men)
      if (ranked(m)) {
        x += m.x - T.x;
        z += m.z - T.z;
      }
    if (x || z) q.dir = dampAng(q.dir, q.wide < 0.3 ? base + Math.PI : Math.atan2(x, z), 0.8, dt);
    for (const o of c.squads)
      if (o !== q && o.side === q.side && o.o === 'hunt' && o.t === T && o.n) {
        const d = wrap(q.dir - o.dir),
          w = ((q.n + o.n) / 2) * span(q);
        if (Math.abs(d) < w) q.dir += (d < 0 || (d === 0 && q.id < o.id) ? -1 : 1) * dt * 0.9;
      }
    return;
  }
  const n = Math.sin(q.dir),
    k = Math.cos(q.dir);
  if (q.o === 'flank') {
    const g = q.way[0];
    if (!g) {
      q.o = 'line';
      q.free = 11;
      q.rest = 0.2;
      q.sort = 0;
      return;
    }
    const x = g.x - q.x,
      z = g.z - q.z,
      d = Math.hypot(x, z);
    if (d < 1) {
      q.way.shift();
      return;
    }
    q.dir = dampAng(q.dir, Math.atan2(x, z), 5, dt);
    const v = Math.min(3.9 * dt, d);
    q.x += (x / d) * v;
    q.z += (z / d) * v;
    return;
  }
  if (q.o === 'back') {
    const g = q.way[0];
    q.dir = dampAng(q.dir, q.ex || q.ez ? Math.atan2(q.ex, q.ez) : base, 2, dt);
    if (!g) {
      q.o = 'line';
      q.sort = 0;
      q.rest = r.r(1.5, 3);
      return;
    }
    const x = g.x - q.x,
      z = g.z - q.z,
      d = Math.hypot(x, z);
    if (d < 0.5) {
      q.way.shift();
      return;
    }
    const v = Math.min(1.75 * dt, d);
    q.x += (x / d) * v;
    q.z += (z / d) * v;
    return;
  }
  // 戦列
  const P = ahead(B, q.side, q),
    near = q.gap < 8,
    hasE = q.ex !== 0 || q.ez !== 0;
  let to = base;
  if (hasE) {
    const e = Math.atan2(q.ex, q.ez),
      d = wrap(e - base);
    to = q.free > 0 ? e : base + clamp(d * 0.75, -0.95, 0.95);
  }
  if (!q.back) q.dir = dampAng(q.dir, to, near ? 1.5 : 2.4, dt);
  let v: number,
    w = 0;
  if (q.back) {
    v = clamp((mean - 5.4 - P) * 0.9, -1.7, 2.8);
    q.dir = dampAng(q.dir, base, 2, dt);
  } else if (q.gap < 40) {
    const e = q.gap - (q.press > 0 ? PRESS : HOLD);
    v = Math.abs(e) < 0.14 ? 0 : e > 0 ? Math.min(e * 1.3 + 0.1, e > 5 ? 3.5 : q.press > 0 ? 1.9 : 1.4) : Math.max(e * 1.15, -1.5);
    if (q.free <= 0 && P > mean + 2.8 && v > 0) v = 0;
    q.gap -= v * dt;
  } else v = q.free > 0 && hasE ? 2 : clamp((1.6 - P) * 0.7, -1.2, 2.2);
  if (q.free <= 0) w = clamp((q.u - lateral(B, q)) * 0.8, -1.5, 1.5) * (q.press > 0 ? 0.15 : 1);
  q.x += n * v * dt - B.az * w * dt;
  q.z += k * v * dt + B.ax * w * dt;
  // 打ち込みの機。人数で劣らず、間合いの外に敵がいる時に、そろって踏み込む。隣の組が踏み込めば続く
  if (!q.back && q.press <= 0 && q.rest <= 0 && q.gap < 5 && q.n > 1) {
    if (q.na + 1.5 >= q.ne * 0.7) {
      q.press = r.r(2.4, 4.2);
      for (const o of c.squads)
        if (o !== q && o.side === q.side && o.o === 'line' && !o.back && o.press <= 0 && Math.abs(o.u - q.u) < SECTOR * 1.3 && r() < 0.45)
          o.rest = Math.min(o.rest, r.r(0.1, 0.5));
    }
    q.rest = (q.press > 0 ? q.press : 0) + r.r(1.3, 3.6) * (P < -1 ? 0.7 : P > 2 ? 1.5 : 1);
  }
}
