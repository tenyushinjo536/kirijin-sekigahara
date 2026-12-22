// 弾込めの手つき：左手で銃を支え、右手が早合・かるか・口薬入れ・火縄を順に扱う。銃と部品の位置を時刻から決める
import * as THREE from 'three';
import { GUN, GUN_LIFT, GUN_PIVOT, ROD_LEN } from '../actors/model';
import { aim as aimQ, newPose, type Pose, type V3 } from '../actors/rig';
import { S, pose } from '../actors/anim';
import { LOAD, type Gun } from './gun';
import { clamp, lerp, smooth, PI } from '../core/math';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** 銃の据え方（原点＝右手の握り、+Y 銃口、+Z 上面） */
export interface Rest {
  p: THREE.Vector3;
  d: V3;
  u: V3;
}
const UP: Rest = { p: v(0.07, 0.6, 0.54), d: [0.0, 0.99, -0.12], u: [0, -0.12, -0.99] },
  FLAT: Rest = { p: v(-0.05, 1.455, 0.4), d: [0.66, 0.06, 0.75], u: [-0.06, 0.99, -0.12] };
const HIP: Rest = { p: v(-0.17, 1.24, 0.2), d: [0.1, 0.24, 0.96], u: [0, 0.97, -0.24] };
const at = (r: Rest, o: V3): THREE.Vector3 => {
  const Y = v(...r.d).normalize(),
    Z = v(...r.u);
  Z.addScaledVector(Y, -Z.dot(Y)).normalize();
  const X = v(0, 0, 0).crossVectors(Y, Z);
  return v(r.p.x, r.p.y, r.p.z)
    .addScaledVector(X, o[0])
    .addScaledVector(Y, o[1])
    .addScaledVector(Z, o[2] + GUN_LIFT);
};
export const mixRest = (a: Rest, b: Rest, t: number): Rest => {
  const q = (x: V3, y: V3): V3 => [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)];
  return { p: v(0, 0, 0).lerpVectors(a.p, b.p, t), d: q(a.d, b.d), u: q(a.u, b.u) };
};
type Key = readonly [number, V3, V3]; // 時刻, 右手の位置, 握りの軸
const track = (k: readonly Key[], t: number): [V3, V3] => {
  for (let i = 1; i < k.length; i++)
    if (t <= k[i]![0]) {
      const a = k[i - 1]!,
        b = k[i]!,
        q = smooth(0, 1, (t - a[0]) / (b[0] - a[0]));
      return [
        [lerp(a[1][0], b[1][0], q), lerp(a[1][1], b[1][1], q), lerp(a[1][2], b[1][2], q)],
        [lerp(a[2][0], b[2][0], q), lerp(a[2][1], b[2][1], q), lerp(a[2][2], b[2][2], q)]
      ];
    }
  const l = k[k.length - 1]!;
  return [l[1], l[2]];
};
const arr = (p: THREE.Vector3, y = 0): V3 => [p.x, p.y + y, p.z];

const MUZ = at(UP, GUN_PIVOT.muzzle),
  PAN = at(FLAT, GUN_PIVOT.pan),
  LID = at(FLAT, GUN_PIVOT.lid),
  HAM = at(FLAT, [0.0275, -0.03, 0.06]),
  GRIP = arr(FLAT.p);
const DOWN: V3 = [0.12, -0.98, 0.06],
  BELT: V3 = [-0.24, 1.02, 0.16],
  MOUTH: V3 = [-0.05, 1.47, 0.2];
const HAND: Record<string, readonly Key[]> = {
  stand: [
    [0, arr(HIP.p), HIP.d],
    [1, [0.0, 1.36, 0.42], [0.1, 0.95, 0.1]]
  ],
  bite: [
    [0, [0.0, 1.36, 0.42], [0.1, 0.95, 0.1]],
    [0.3, BELT, [0, 1, 0.1]],
    [0.62, MOUTH, [0.3, 0.9, 0.1]],
    [0.78, MOUTH, [0.45, 0.8, 0.1]],
    [1, arr(MUZ, 0.13), [0.3, -0.9, 0.06]]
  ],
  pour: [
    [0, arr(MUZ, 0.13), [0.3, -0.9, 0.06]],
    [0.14, arr(MUZ, 0.062), DOWN],
    [0.4, arr(MUZ, 0.058), DOWN],
    [0.5, arr(MUZ, 0.068), [0.2, -0.97, 0.05]],
    [0.6, arr(MUZ, 0.056), DOWN],
    [0.74, arr(MUZ, 0.066), [0.05, -0.98, 0.1]],
    [0.84, arr(MUZ, 0.06), DOWN],
    [1, [-0.2, 1.2, 0.25], [0, 1, 0.1]]
  ],
  prime: [
    [0, [-0.2, 1.2, 0.25], [0, 1, 0.1]],
    [0.22, BELT, [0, 1, 0.1]],
    [0.44, arr(PAN, 0.1), [0.1, 0.7, 0.6]],
    [0.55, arr(PAN, 0.072), [0.28, -0.93, 0.1]],
    [0.86, arr(PAN, 0.068), [0.22, -0.96, 0.12]],
    [1, arr(LID, 0.075), [0.3, -0.4, 0.8]]
  ],
  shut: [
    [0, arr(LID, 0.075), [0.3, -0.4, 0.8]],
    [0.4, arr(LID, 0.035), [0.75, 0.1, 0.62]],
    [0.55, arr(LID, 0.035), [0.6, 0.1, 0.75]],
    [0.8, arr(LID, 0.07), [0.6, 0.3, 0.7]],
    [1, arr(HAM, 0.08), [0.5, 0.3, 0.75]]
  ],
  match: [
    [0, arr(HAM, 0.08), [0.5, 0.3, 0.75]],
    [0.3, arr(HAM, 0.045), [0.55, 0.1, 0.8]],
    [0.62, arr(HAM, 0.045), [0.45, 0.2, 0.85]],
    [0.8, arr(HAM, 0.06), [0.5, 0.2, 0.8]],
    [1, GRIP, FLAT.d]
  ]
};
/** かるかの扱い：突き込みは手を滑らせながら三度に分ける。s=棒の下端の高さ（銃身の座標） */
function rod(k: string, t: number): { hand: number; s: number; stow: number } {
  const [, my] = GUN_PIVOT.muzzle,
    seat = GUN_PIVOT.seat[1];
  if (k === 'draw') {
    const u = smooth(0, 0.62, t);
    return { hand: lerp(0.02, 0.3, u), s: lerp(GUN_PIVOT.rod[1] - ROD_LEN / 2, my + 0.02, u), stow: 1 - smooth(0.55, 1, t) };
  }
  if (k === 'back') {
    const u = smooth(0, 0.5, t);
    return {
      hand: lerp(0.05, 0.3, u) - smooth(0.55, 1, t) * 0.28,
      s: lerp(seat, my + 0.02, u) - smooth(0.55, 1, t) * (my + 0.02 - (GUN_PIVOT.rod[1] - ROD_LEN / 2)),
      stow: smooth(0.45, 0.62, t)
    };
  }
  // 三度で底まで、そのあと二度突いて固める
  const n = 5,
    q = Math.min(n - 1e-3, t * n),
    i = Math.floor(q),
    f = q - i,
    push = smooth(0.42, 0.92, f),
    up = 1 - smooth(0, 0.4, f);
  const d = i < 3 ? (i + push) / 3 : 1 - Math.sin(clamp((f - 0.1) / 0.8) * PI) * 0.16;
  return {
    hand: i < 3 ? lerp(0.3, 0.06, i === 0 ? push : f < 0.42 ? up : push) : lerp(0.06, 0.18, Math.sin(clamp((f - 0.1) / 0.8) * PI)),
    s: lerp(my, seat, d),
    stow: 0
  };
}

export interface GunView {
  pose: Pose;
  la: V3;
  /** 右手から離れた銃の置き方（null なら右手に付く） */ rest: Rest | null;
  blend: number;
  rodS: number;
  rodStow: number;
  tube: boolean;
  flask: boolean;
}
const P0 = newPose();
/** 弾込め中の腕と銃 */
export function loadView(g: Gun): GunView {
  const k = LOAD[Math.min(g.step, LOAD.length - 1)]!.k,
    t = clamp(g.p),
    R =
      k === 'stand'
        ? mixRest(HIP, UP, smooth(0, 1, t))
        : k === 'prime'
          ? mixRest(UP, FLAT, smooth(0, 0.3, t))
          : k === 'shut' || k === 'match'
            ? FLAT
            : UP;
  let hand: V3,
    dir: V3,
    s = GUN_PIVOT.rod[1] - ROD_LEN / 2,
    stow = 1;
  if (k === 'draw' || k === 'ram' || k === 'back') {
    const r = rod(k, t);
    s = r.s;
    stow = r.stow;
    const o = stow * -0.0335 + 0.012,
      h = at(UP, [0, GUN_PIVOT.muzzle[1] + r.hand, o]);
    hand = arr(h);
    dir = [-0.02, -0.99, 0.12];
  } else [hand, dir] = track(HAND[k]!, t);
  const flat = R === FLAT || k === 'prime' ? smooth(0, 0.3, k === 'prime' ? t : 1) : 0,
    lh = v(0, 0, 0).lerpVectors(k === 'stand' ? at(R, [0, lerp(0.34, 0.74, t), 0]) : at(UP, [0, 0.74, 0]), at(FLAT, [0, 0.2, -0.02]), flat);
  P0.set(BASE);
  P0[12] = hand[0];
  P0[13] = hand[1];
  P0[14] = hand[2];
  aimQ(dir, [0, 0.1, 1], P0, 15);
  P0[19] = 0;
  P0[21] = lh.x;
  P0[22] = lh.y;
  P0[23] = lh.z;
  P0[34] = 0.1;
  return {
    pose: P0,
    la: R.d,
    rest: R,
    blend: k === 'stand' ? smooth(0, 0.25, t) : k === 'match' ? 1 - smooth(0.86, 1, t) : 1,
    rodS: s,
    rodStow: stow,
    tube: (k === 'bite' && t > 0.3) || (k === 'pour' && t < 0.88),
    flask: k === 'prime' && t > 0.24 && t < 0.93
  };
}
const BASE = pose(S.chudan, { hip: [0, -0.06, 0, 0, 0, 0], ch: [0, 0, 0], hd: [0, 0, 0] });

const mPos = v(0, 0, 0),
  X = v(0, 0, 0),
  Y = v(0, 0, 0),
  Z = v(0, 0, 0);
/** 据え方から 3行×4列 を書き込む */
export function writeRest(r: Rest, o: Float32Array, i: number): void {
  Y.set(...r.d).normalize();
  Z.set(...r.u);
  Z.addScaledVector(Y, -Z.dot(Y)).normalize();
  X.crossVectors(Y, Z);
  mPos.copy(r.p).addScaledVector(Z, GUN_LIFT);
  o.set([X.x, Y.x, Z.x, mPos.x, X.y, Y.y, Z.y, mPos.y, X.z, Y.z, Z.z, mPos.z], i);
}
/** 手に付いた物の行列から据え方を読む */
export const restOf = (o: Float32Array, i: number): Rest => ({
  p: v(o[i + 3]!, o[i + 7]!, o[i + 11]!),
  d: [o[i + 1]!, o[i + 5]!, o[i + 9]!],
  u: [o[i + 2]!, o[i + 6]!, o[i + 10]!]
});
const R1 = new THREE.Matrix4(),
  R2 = new THREE.Matrix4(),
  T1 = new THREE.Matrix4();
/** 銃の座標の中で動く部品の行列を書く */
export function writeParts(o: Float32Array, g: Gun, w: GunView | null, hand: Float32Array): void {
  const body = new THREE.Matrix4().set(...mat4(o, GUN.body * 12)),
    put = (b: number, m: THREE.Matrix4) => {
      const e = m.elements;
      o.set([e[0]!, e[4]!, e[8]!, e[12]!, e[1]!, e[5]!, e[9]!, e[13]!, e[2]!, e[6]!, e[10]!, e[14]!], b * 12);
    };
  const pivot = (b: number, c: V3, r: THREE.Matrix4) =>
    put(
      b,
      R1.copy(body)
        .multiply(T1.makeTranslation(...c))
        .multiply(r)
        .multiply(R2.makeTranslation(-c[0], -c[1], -c[2]))
    );
  pivot(GUN.hammer, GUN_PIVOT.hammer as unknown as V3, new THREE.Matrix4().makeRotationX(lerp(0.18, -1.02, g.hammer)));
  pivot(GUN.lid, GUN_PIVOT.lid as unknown as V3, new THREE.Matrix4().makeRotationZ(-1.9 * g.lid));
  pivot(GUN.trigger, GUN_PIVOT.trigger as unknown as V3, new THREE.Matrix4().makeRotationX(0.3 * g.trigger));
  const s = w ? w.rodS : GUN_PIVOT.rod[1] - ROD_LEN / 2,
    st = w ? w.rodStow : 1;
  put(GUN.rod, R1.copy(body).multiply(T1.makeTranslation(0, s + ROD_LEN / 2, lerp(GUN_PIVOT.bore[2], GUN_PIVOT.rod[2], st))));
  const H = new THREE.Matrix4().set(...mat4(hand, 0)),
    none = new THREE.Matrix4().makeScale(0, 0, 0);
  put(GUN.tube, w?.tube ? R1.copy(H).multiply(T1.makeTranslation(0, 0.03, 0)) : none);
  put(GUN.flask, w?.flask ? R1.copy(H).multiply(T1.makeTranslation(0, 0.022, 0)) : none);
}
const mat4 = (
  o: Float32Array,
  i: number
): [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number] => [
  o[i]!,
  o[i + 1]!,
  o[i + 2]!,
  o[i + 3]!,
  o[i + 4]!,
  o[i + 5]!,
  o[i + 6]!,
  o[i + 7]!,
  o[i + 8]!,
  o[i + 9]!,
  o[i + 10]!,
  o[i + 11]!,
  0,
  0,
  0,
  1
];
