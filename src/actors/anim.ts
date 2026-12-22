// 構え・斬撃・崩れ・討死・歩行の動き。鍵となる姿勢だけを書き、間は補間と逆運動で埋める
import { P, newPose, aim, mixPose, type Pose, type V3 } from './rig';
import { clamp, lerp, ease, smooth, PI, TAU, type EaseName } from '../core/math';

interface PoseSpec {
  hip?: number[];
  ch?: V3;
  hd?: V3;
  g?: V3;
  dir?: V3;
  edge?: V3;
  lo?: number;
  lm?: number;
  lh?: V3;
  rf?: number[];
  lf?: number[];
  eb?: number;
}
const FEET = { rf: 24, lf: 29 } as const;
/** 基準の姿勢に、変えたい所だけを上書きする */
export function pose(base: Pose | null, o: PoseSpec = {}): Pose {
  const p = base ? new Float32Array(base) : newPose();
  if (o.hip)
    o.hip.forEach((v, i) => {
      p[P.hx + i] = v;
    });
  if (o.ch)
    o.ch.forEach((v, i) => {
      p[P.tw + i] = v;
    });
  if (o.hd)
    o.hd.forEach((v, i) => {
      p[P.nw + i] = v;
    });
  if (o.g)
    o.g.forEach((v, i) => {
      p[P.gx + i] = v;
    });
  if (o.dir) aim(o.dir, o.edge || [0, -o.dir[2], o.dir[1]], p, P.qx);
  if (o.lo != null) p[P.lo] = o.lo;
  if (o.lm != null) p[P.lm] = o.lm;
  if (o.lh) {
    p[P.lm] = 0;
    o.lh.forEach((v, i) => {
      p[P.lx + i] = v;
    });
  }
  for (const k of ['rf', 'lf'] as const)
    o[k]?.forEach((v, i) => {
      p[FEET[k] + i] = v;
    });
  if (o.eb != null) p[P.eb] = o.eb;
  return p;
}

// ---- 構え ----
const S_chudan = pose(null, {
  hip: [0, -0.085, 0, -0.12, 0.04, 0],
  ch: [0.1, 0.1, 0],
  hd: [0, -0.1, 0],
  g: [-0.03, 1.0, 0.4],
  dir: [0.03, 0.56, 0.83],
  rf: [-0.12, 0, 0.25, -0.05, 0],
  lf: [0.13, 0, -0.24, 0.55, 0.22],
  lo: -0.16
});
const S_hasso = pose(S_chudan, {
  hip: [0, -0.09, -0.02, -0.42, 0.02, 0],
  ch: [-0.12, 0.06, 0.02],
  hd: [0.46, -0.04, 0],
  g: [-0.23, 1.33, 0.13],
  dir: [-0.1, 0.95, -0.28],
  edge: [0.1, 0.28, 0.95],
  rf: [-0.17, 0, -0.25, -0.75, 0.1],
  lf: [0.12, 0, 0.27, 0.05, 0]
});
const S_gedan = pose(S_chudan, {
  hip: [0, -0.13, 0, -0.1, 0.08, 0],
  g: [-0.04, 0.84, 0.34],
  dir: [-0.05, -0.34, 0.94],
  edge: [0, -0.94, -0.34],
  ch: [0.08, 0.16, 0],
  hd: [0, -0.18, 0]
});
const S_waki = pose(S_hasso, {
  hip: [0, -0.16, -0.02, -0.65, 0.05, 0],
  ch: [-0.15, 0.12, 0],
  hd: [0.75, -0.1, 0],
  g: [-0.27, 0.88, 0.02],
  dir: [-0.3, -0.3, -0.9],
  edge: [-0.2, -0.9, 0.3]
});
const S_guard = pose(S_chudan, {
  hip: [0, -0.13, -0.03, -0.05, 0.02, 0],
  ch: [0.0, 0.04, 0],
  hd: [0, -0.05, 0],
  g: [-0.17, 1.13, 0.36],
  dir: [0.62, 0.74, 0.26],
  edge: [-0.1, -0.25, 0.96],
  eb: 0.15
});
const S_guard2 = pose(S_guard, { g: [0.14, 1.16, 0.36], dir: [-0.62, 0.74, 0.26], edge: [0.1, -0.25, 0.96] });
// 槍
const S_yari = pose(S_chudan, {
  hip: [0, -0.11, 0, -0.75, 0.04, 0],
  ch: [-0.05, 0.08, 0],
  hd: [0.78, -0.08, 0],
  g: [-0.24, 0.98, -0.02],
  dir: [0.1, 0.07, 0.99],
  edge: [0, 1, 0],
  lo: 0.62,
  rf: [-0.16, 0, -0.3, -0.9, 0.05],
  lf: [0.12, 0, 0.3, 0, 0],
  eb: 0.1
});
const S_yariUp = pose(S_yari, {
  hip: [0, -0.02, 0, -0.1, 0, 0],
  ch: [0, 0.02, 0],
  hd: [0, 0, 0],
  g: [-0.27, 1.12, 0.12],
  dir: [0.02, 0.995, 0.06],
  edge: [0, 0, 1],
  lh: [0.23, 0.82, 0.1],
  lo: 0.2,
  rf: [-0.1, 0, 0.02, -0.15, 0],
  lf: [0.1, 0, 0, 0.15, 0]
});
const S_nagi = pose(S_yari, {
  hip: [0, -0.12, 0, -0.7, 0.03, 0],
  g: [-0.26, 1.05, 0],
  dir: [0.18, 0.3, 0.93],
  edge: [0, -0.93, 0.3],
  lo: 0.55
});
const S_nguard = pose(S_nagi, {
  hip: [0, -0.16, -0.04, -0.45, 0.02, 0],
  ch: [0, 0.04, 0],
  hd: [0.45, -0.05, 0],
  g: [-0.27, 1.04, 0.3],
  dir: [0.62, 0.72, 0.3],
  edge: [0.1, -0.5, 0.86],
  lo: 0.52
});
// 鉄砲
const S_teppo = pose(S_chudan, {
  hip: [0, -0.05, 0, -0.75, 0.02, 0],
  ch: [0, 0.03, 0],
  hd: [0.72, 0.06, 0.1],
  g: [-0.1, 1.33, 0.13],
  dir: [0.03, 0.02, 1],
  edge: [0, 1, 0],
  lo: 0.36,
  rf: [-0.17, 0, -0.25, -0.9, 0],
  lf: [0.1, 0, 0.22, 0, 0],
  eb: 0.25
});
const S_teppoKneel = pose(S_teppo, {
  hip: [0, -0.42, 0, -0.7, 0.04, 0],
  g: [-0.1, 0.95, 0.15],
  rf: [-0.16, 0, -0.34, -0.4, 1.15],
  lf: [0.12, 0, 0.3, 0, 0]
});
const S_teppoRest = pose(S_teppo, {
  hip: [0, -0.03, 0, -0.1, 0, 0],
  hd: [0, 0, 0],
  g: [-0.2, 0.95, 0.16],
  dir: [0.28, 0.93, 0.1],
  edge: [0, -0.1, 0.99],
  lo: 0.3,
  rf: [-0.12, 0, 0, -0.2, 0],
  lf: [0.11, 0, 0.03, 0.15, 0]
});
// 片手（走る時）
const S_runKat = pose(S_chudan, {
  hip: [0, -0.08, 0, 0, 0.22, 0],
  ch: [0, 0.1, 0],
  hd: [0, -0.26, 0],
  g: [-0.3, 0.98, 0.06],
  dir: [-0.25, 0.5, -0.82],
  edge: [-0.5, -0.6, 0.3],
  lh: [0.28, 1.02, 0.22]
});
const S_sheath = pose(S_chudan, {
  hip: [0, -0.02, 0, 0, 0, 0],
  ch: [0, 0.02, 0],
  hd: [0, 0, 0],
  g: [-0.24, 0.86, 0.1],
  dir: [-0.1, -0.35, 0.93],
  edge: [0, -0.9, -0.3],
  lh: [0.22, 0.96, 0.12],
  rf: [-0.1, 0, 0.02, -0.15, 0],
  lf: [0.1, 0, 0, 0.15, 0]
});

// ---- 技 ---- k:[時刻, 姿勢, 緩急] hit:当たる時刻
export type AttackKind = 'slash' | 'thrust' | 'sweep';
interface Key {
  t: number;
  p: Pose;
  e: EaseName;
}
interface ClipSpec {
  k: Key[];
  hit?: number;
  dir?: number;
  type?: AttackKind;
  red?: number;
  heavy?: number;
}
export interface Clip extends ClipSpec {
  name: string;
  len: number;
}
export const K = (t: number, p: Pose, e: EaseName = 'io'): Key => ({ t, p, e });
export const clip = (name: string, c: ClipSpec): Clip => ({ ...c, name, len: c.k[c.k.length - 1].t });
const kesaW = pose(S_hasso, {
  hip: [-0.02, -0.12, -0.09, -0.72, -0.04, 0.03],
  ch: [-0.42, -0.06, 0.05],
  hd: [1.0, 0.0, 0],
  g: [-0.27, 1.47, -0.02],
  dir: [-0.42, 0.68, -0.6],
  edge: [0.1, 0.6, 0.75],
  eb: 0.2
});
const kesaM = pose(S_chudan, {
  hip: [0, -0.17, 0.1, 0.0, 0.16, 0],
  ch: [0.12, 0.16, 0],
  hd: [-0.08, -0.2, 0],
  g: [-0.03, 1.26, 0.54],
  dir: [-0.08, 0.3, 0.95],
  edge: [0.62, -0.78, 0.2]
});
const kesaE = pose(S_chudan, {
  hip: [0.02, -0.21, 0.13, 0.4, 0.22, -0.04],
  ch: [0.35, 0.26, -0.05],
  hd: [-0.6, -0.3, 0],
  g: [0.17, 0.88, 0.4],
  dir: [0.7, -0.45, 0.55],
  edge: [0.3, -0.75, -0.6]
});
const kesaF = pose(kesaE, {
  hip: [0.03, -0.2, 0.12, 0.5, 0.24, -0.05],
  g: [0.24, 0.84, 0.24],
  dir: [0.86, -0.5, 0.06],
  edge: [-0.3, -0.6, -0.74]
});
const T_kesa = clip('kesa', {
  k: [
    K(0, S_hasso),
    K(0.4, kesaW, 'out'),
    K(0.5, pose(kesaW, { hip: [-0.02, -0.13, -0.11, -0.78, -0.05, 0.03] })),
    K(0.695, kesaM, 'swing'),
    K(0.81, kesaE, 'slack'),
    K(1, kesaF, 'out'),
    K(1.4, S_chudan)
  ],
  hit: 0.7,
  dir: 1,
  type: 'slash'
});
const hidW = pose(S_hasso, {
  hip: [0.02, -0.12, -0.08, 0.55, -0.02, -0.03],
  ch: [0.4, -0.04, -0.04],
  hd: [-0.8, 0, 0],
  g: [0.13, 1.44, 0.06],
  dir: [0.5, 0.7, -0.5],
  edge: [-0.1, 0.6, 0.75],
  rf: [-0.12, 0, 0.25, -0.05, 0],
  lf: [0.13, 0, -0.24, 0.55, 0.22]
});
const hidM = pose(S_chudan, {
  hip: [0, -0.17, 0.1, -0.05, 0.16, 0],
  ch: [-0.1, 0.16, 0],
  hd: [0.08, -0.2, 0],
  g: [0.0, 1.26, 0.53],
  dir: [0.08, 0.3, 0.95],
  edge: [-0.62, -0.78, 0.2]
});
const hidE = pose(S_chudan, {
  hip: [-0.02, -0.21, 0.12, -0.5, 0.22, 0.04],
  ch: [-0.32, 0.26, 0.05],
  hd: [0.62, -0.3, 0],
  g: [-0.24, 0.9, 0.34],
  dir: [-0.72, -0.45, 0.52],
  edge: [-0.3, -0.75, -0.6]
});
const hidF = pose(hidE, { g: [-0.31, 0.87, 0.16], dir: [-0.9, -0.42, 0.02], edge: [0.3, -0.6, -0.74] });
const T_hidari = clip('hidari', {
  k: [
    K(0, S_chudan),
    K(0.36, hidW, 'out'),
    K(0.45, pose(hidW, { hip: [0.02, -0.13, -0.1, 0.6, -0.03, -0.03] })),
    K(0.645, hidM, 'swing'),
    K(0.76, hidE, 'slack'),
    K(0.95, hidF, 'out'),
    K(1.33, S_chudan)
  ],
  hit: 0.65,
  dir: -1,
  type: 'slash'
});
const menW = pose(S_chudan, {
  hip: [0, -0.05, -0.09, -0.05, -0.12, 0],
  ch: [0, -0.12, 0],
  hd: [0, 0.12, 0],
  g: [-0.02, 1.66, 0.06],
  dir: [0.02, 0.4, -0.92],
  edge: [0, 0.92, 0.4],
  eb: 0.35
});
const menM = pose(S_chudan, {
  hip: [0, -0.15, 0.12, 0, 0.14, 0],
  ch: [0, 0.14, 0],
  hd: [0, -0.16, 0],
  g: [-0.02, 1.43, 0.53],
  dir: [0, 0.42, 0.91],
  edge: [0, -0.91, 0.42],
  eb: 0.1
});
const menE = pose(S_chudan, {
  hip: [0, -0.27, 0.15, 0, 0.3, 0],
  ch: [0, 0.3, 0],
  hd: [0, -0.36, 0],
  g: [-0.02, 0.86, 0.5],
  dir: [0, -0.42, 0.91],
  edge: [0, -0.91, -0.42]
});
const T_men = clip('men', {
  k: [
    K(0, S_chudan),
    K(0.52, menW, 'out'),
    K(0.64, pose(menW, { hip: [0, -0.04, -0.12, -0.05, -0.16, 0], g: [-0.02, 1.68, 0.02] })),
    K(0.855, menM, 'swing'),
    K(0.98, menE, 'slack'),
    K(1.2, menE),
    K(1.65, S_chudan)
  ],
  hit: 0.86,
  dir: 0,
  type: 'slash',
  heavy: 1
});
const tsuW = pose(S_yari, {
  hip: [-0.03, -0.2, -0.16, -0.85, 0.02, 0],
  ch: [-0.2, 0.04, 0],
  hd: [1.0, -0.05, 0],
  g: [-0.3, 1.16, -0.1],
  dir: [0.12, 0.02, 0.99],
  edge: [0.6, -0.8, 0],
  lo: -0.16
});
const tsuE = pose(S_chudan, {
  hip: [0, -0.24, 0.28, -0.2, 0.22, 0],
  ch: [0.25, 0.12, 0],
  hd: [0, -0.25, 0],
  g: [-0.03, 1.2, 0.62],
  dir: [0.01, 0.03, 1],
  edge: [0.6, -0.8, 0]
});
const T_tsuki = clip('tsuki', {
  k: [
    K(0, S_chudan),
    K(0.55, tsuW, 'out'),
    K(0.68, pose(tsuW, { hip: [-0.03, -0.22, -0.2, -0.92, 0.02, 0], g: [-0.3, 1.16, -0.15] })),
    K(0.92, tsuE, 'swing'),
    K(1.2, tsuE),
    K(1.67, S_chudan)
  ],
  hit: 0.9,
  dir: 0,
  type: 'thrust',
  red: 1
});
const yokW = pose(S_waki, {
  hip: [-0.02, -0.15, -0.08, -0.85, 0.0, 0],
  ch: [-0.5, 0.02, 0],
  hd: [1.2, 0, 0],
  g: [-0.3, 1.18, -0.03],
  dir: [-0.72, 0.15, -0.68],
  edge: [-0.66, 0, 0.72]
});
const yokM = pose(S_chudan, {
  hip: [0, -0.19, 0.08, 0, 0.1, 0],
  ch: [0.1, 0.08, 0],
  hd: [-0.1, -0.12, 0],
  g: [-0.04, 1.18, 0.53],
  dir: [-0.2, 0.02, 0.98],
  edge: [0.98, 0, 0.2]
});
const yokE = pose(S_chudan, {
  hip: [0.02, -0.2, 0.1, 0.55, 0.08, 0],
  ch: [0.5, 0.08, 0],
  hd: [-0.95, -0.12, 0],
  g: [0.24, 1.13, 0.34],
  dir: [0.95, -0.08, 0.25],
  edge: [0.25, 0, -0.96]
});
const T_yoko = clip('yoko', {
  k: [
    K(0, S_hasso),
    K(0.38, yokW, 'out'),
    K(0.47, pose(yokW, { ch: [-0.58, 0.02, 0] })),
    K(0.675, yokM, 'swing'),
    K(0.79, yokE, 'slack'),
    K(1, pose(yokE, { g: [0.27, 1.1, 0.2], dir: [0.88, -0.1, -0.45] }), 'out'),
    K(1.4, S_chudan)
  ],
  hit: 0.68,
  dir: 1,
  type: 'slash'
});
// 薙ぎ払い（弾けない・避ける）
const lowW = pose(yokW, {
  hip: [-0.02, -0.38, -0.08, -1.0, 0.1, 0],
  ch: [-0.5, 0.2, 0],
  hd: [1.35, -0.2, 0],
  g: [-0.32, 0.78, -0.05],
  dir: [-0.75, -0.05, -0.66]
});
const lowM = pose(yokM, {
  hip: [0, -0.46, 0.08, 0, 0.28, 0],
  ch: [0.1, 0.3, 0],
  hd: [-0.1, -0.5, 0],
  g: [-0.05, 0.66, 0.5],
  dir: [-0.25, -0.12, 0.96]
});
const lowE = pose(yokE, {
  hip: [0.02, -0.44, 0.1, 0.65, 0.24, 0],
  ch: [0.55, 0.24, 0],
  hd: [-1.1, -0.4, 0],
  g: [0.26, 0.7, 0.32],
  dir: [0.95, -0.08, 0.22]
});
const T_nagi = clip('nagi', {
  k: [
    K(0, S_hasso),
    K(0.55, lowW, 'out'),
    K(0.67, pose(lowW, { ch: [-0.6, 0.2, 0] })),
    K(0.885, lowM, 'swing'),
    K(1.01, lowE, 'slack'),
    K(1.24, lowE, 'out'),
    K(1.7, S_chudan)
  ],
  hit: 0.89,
  dir: 1,
  type: 'sweep',
  red: 1
});
// 斬り上げ
const ageW = pose(S_gedan, {
  hip: [0, -0.27, -0.04, 0.5, 0.16, 0],
  ch: [0.45, 0.2, 0],
  hd: [-0.85, -0.3, 0],
  g: [0.2, 0.82, 0.18],
  dir: [0.6, -0.5, -0.62],
  edge: [0.5, -0.55, 0.66]
});
const ageM = pose(S_chudan, {
  hip: [0, -0.18, 0.08, 0, 0.08, 0],
  ch: [0, 0.06, 0],
  hd: [0, -0.1, 0],
  g: [0.02, 1.05, 0.54],
  dir: [0.12, -0.1, 0.98],
  edge: [-0.55, 0.83, 0.1]
});
const ageE = pose(S_hasso, {
  hip: [0, -0.07, 0.06, -0.5, -0.06, 0],
  ch: [-0.35, -0.1, 0],
  hd: [0.8, 0.05, 0],
  g: [-0.22, 1.48, 0.3],
  dir: [-0.6, 0.75, 0.28],
  edge: [-0.5, 0.2, -0.85]
});
const T_age = clip('age', {
  k: [
    K(0, S_gedan),
    K(0.33, ageW, 'out'),
    K(0.4, ageW),
    K(0.595, ageM, 'swing'),
    K(0.72, ageE, 'slack'),
    K(0.92, pose(ageE, { g: [-0.27, 1.52, 0.15], dir: [-0.6, 0.72, -0.35] }), 'out'),
    K(1.27, S_hasso)
  ],
  hit: 0.6,
  dir: -1,
  type: 'slash'
});
// 槍の突き・叩き
const yW = pose(S_yari, {
  hip: [-0.02, -0.16, -0.14, -0.92, 0, 0],
  g: [-0.3, 0.92, -0.26],
  ch: [-0.15, 0.06, 0],
  hd: [1.0, -0.06, 0],
  lo: 0.8
});
const yE = pose(S_yari, { hip: [0, -0.2, 0.2, -0.35, 0.16, 0], g: [-0.14, 1.0, 0.42], ch: [0.1, 0.12, 0], hd: [0.25, -0.2, 0], lo: 0.24 });
const T_yTsuki = clip('yTsuki', {
  k: [K(0, S_yari), K(0.36, yW, 'out'), K(0.45, pose(yW, { g: [-0.3, 0.92, -0.31] })), K(0.665, yE, 'swing'), K(0.8, yE), K(1.15, S_yari)],
  hit: 0.65,
  dir: 0,
  type: 'thrust'
});
const yU = pose(S_yari, {
  hip: [0, -0.04, -0.08, -0.6, -0.1, 0],
  g: [-0.2, 1.35, 0.05],
  dir: [0.05, 0.86, 0.5],
  edge: [0, -0.5, 0.86],
  lo: 0.5,
  ch: [0, -0.08, 0],
  hd: [0.6, 0.05, 0]
});
const yD = pose(S_yari, {
  hip: [0, -0.24, 0.1, -0.4, 0.24, 0],
  g: [-0.18, 0.86, 0.2],
  dir: [0.04, -0.1, 0.99],
  edge: [0, -0.99, -0.1],
  lo: 0.52,
  ch: [0, 0.22, 0],
  hd: [0.35, -0.36, 0]
});
const T_yTataki = clip('yTataki', {
  k: [K(0, S_yari), K(0.52, yU, 'out'), K(0.64, yU), K(0.87, yD, 'swing'), K(1.1, yD), K(1.5, S_yari)],
  hit: 0.86,
  dir: 0,
  type: 'slash',
  heavy: 1
});
// 薙刀
const nW = pose(S_nagi, {
  hip: [-0.02, -0.16, -0.08, -1.15, 0, 0],
  g: [-0.3, 1.2, -0.14],
  dir: [-0.72, 0.3, -0.62],
  edge: [-0.6, -0.1, 0.78],
  lo: 0.5,
  ch: [-0.35, 0, 0],
  hd: [1.4, 0, 0]
});
const nM = pose(S_nagi, {
  hip: [0, -0.2, 0.08, -0.3, 0.12, 0],
  g: [-0.16, 1.12, 0.3],
  dir: [-0.1, 0.05, 0.99],
  edge: [0.98, -0.15, 0.1],
  lo: 0.5,
  ch: [0.05, 0.1, 0],
  hd: [0.2, -0.15, 0]
});
const nE = pose(S_nagi, {
  hip: [0, -0.2, 0.1, 0.35, 0.12, 0],
  g: [0.05, 1.06, 0.32],
  dir: [0.94, -0.12, 0.3],
  edge: [0.3, -0.1, -0.94],
  lo: 0.45,
  ch: [0.4, 0.1, 0],
  hd: [-0.7, -0.15, 0]
});
const T_nYoko = clip('nYoko', {
  k: [K(0, S_nagi), K(0.44, nW, 'out'), K(0.53, nW), K(0.765, nM, 'swing'), K(0.9, nE, 'slack'), K(1.1, nE, 'out'), K(1.5, S_nagi)],
  hit: 0.77,
  dir: 1,
  type: 'slash',
  heavy: 1
});
const nGW = pose(S_nagi, {
  hip: [0, -0.18, -0.06, 0.75, 0, 0],
  g: [0.1, 1.16, 0.02],
  dir: [0.86, 0.22, -0.46],
  edge: [0.45, -0.1, 0.88],
  lo: 0.46,
  ch: [0.45, 0, 0],
  hd: [-1.1, 0, 0]
});
const T_nGyaku = clip('nGyaku', {
  k: [
    K(0, nE),
    K(0.26, nGW, 'out'),
    K(0.32, nGW),
    K(0.545, pose(nM, { edge: [-0.98, -0.15, 0.1] }), 'swing'),
    K(0.68, nW, 'slack'),
    K(0.9, nW, 'out'),
    K(1.3, S_nagi)
  ],
  hit: 0.55,
  dir: -1,
  type: 'slash'
});
const T_nOroshi = clip('nOroshi', {
  k: [
    K(0, S_nagi),
    K(0.58, pose(yU, { g: [-0.18, 1.48, 0.0], dir: [0.0, 0.72, -0.69], edge: [0, 0.69, 0.72] }), 'out'),
    K(0.73, pose(yU, { hip: [0, 0, -0.1, -0.5, -0.16, 0], g: [-0.18, 1.53, -0.04], dir: [0.0, 0.68, -0.73], edge: [0, 0.73, 0.68] })),
    K(0.98, pose(yD, { hip: [0, -0.3, 0.14, -0.3, 0.32, 0] }), 'swing'),
    K(1.35, pose(yD, { hip: [0, -0.3, 0.14, -0.3, 0.32, 0] })),
    K(1.8, S_nagi)
  ],
  hit: 0.97,
  dir: 0,
  type: 'slash',
  heavy: 1
});
const T_nHarai = clip('nHarai', {
  k: [
    K(0, S_nagi),
    K(0.6, pose(nW, { hip: [-0.02, -0.4, -0.08, -1.2, 0.1, 0], g: [-0.32, 0.75, -0.1], dir: [-0.75, -0.05, -0.66] }), 'out'),
    K(0.72, pose(nW, { hip: [-0.02, -0.42, -0.1, -1.3, 0.1, 0], g: [-0.32, 0.74, -0.12], dir: [-0.78, -0.05, -0.62] })),
    K(0.955, pose(nM, { hip: [0, -0.45, 0.08, -0.3, 0.28, 0], g: [-0.16, 0.62, 0.32], dir: [-0.1, -0.1, 0.99] }), 'swing'),
    K(1.09, pose(nE, { hip: [0, -0.42, 0.1, 0.35, 0.24, 0], g: [0.05, 0.64, 0.32] }), 'slack'),
    K(1.33, pose(nE, { hip: [0, -0.42, 0.1, 0.35, 0.24, 0], g: [0.05, 0.64, 0.32] }), 'out'),
    K(1.8, S_nagi)
  ],
  hit: 0.96,
  dir: 1,
  type: 'sweep',
  red: 1
});

const ntW = pose(S_nagi, {
  hip: [-0.03, -0.22, -0.18, -1.05, 0.02, 0],
  ch: [-0.2, 0.05, 0],
  hd: [1.2, -0.06, 0],
  g: [-0.31, 0.84, -0.3],
  dir: [0.14, 0.12, 0.98],
  edge: [0.6, -0.8, 0],
  lo: 0.8
});
const ntE = pose(S_nagi, {
  hip: [0, -0.26, 0.28, -0.3, 0.22, 0],
  ch: [0.15, 0.14, 0],
  hd: [0.15, -0.26, 0],
  g: [-0.13, 0.98, 0.5],
  dir: [0.02, 0.1, 1],
  edge: [0.6, -0.8, 0],
  lo: 0.26
});
const T_nTsuki = clip('nTsuki', {
  k: [
    K(0, S_nagi),
    K(0.55, ntW, 'out'),
    K(0.7, pose(ntW, { g: [-0.31, 0.84, -0.36], hip: [-0.03, -0.24, -0.21, -1.12, 0.02, 0] })),
    K(0.95, ntE, 'swing'),
    K(1.23, ntE),
    K(1.72, S_nagi)
  ],
  hit: 0.93,
  dir: 0,
  type: 'thrust',
  red: 1
});
// ---- 受け身・崩れ・討死 ----
const T_nBlock = clip('nBlock', {
  k: [
    K(0, S_nguard),
    K(0.06, pose(S_nguard, { hip: [0, -0.2, -0.14, -0.45, -0.08, 0], g: [-0.27, 1.08, 0.18], ch: [0, -0.06, 0] }), 'out'),
    K(0.34, S_nguard)
  ]
});
const T_block = clip('block', {
  k: [
    K(0, S_guard),
    K(0.06, pose(S_guard, { hip: [0, -0.17, -0.12, -0.05, -0.08, 0], g: [-0.17, 1.17, 0.24], ch: [0, -0.08, 0] }), 'out'),
    K(0.32, S_guard)
  ]
});
const T_blockL = clip('blockL', {
  k: [
    K(0, S_guard2),
    K(0.06, pose(S_guard2, { hip: [0, -0.17, -0.12, 0.05, -0.08, 0], g: [0.12, 1.2, 0.24], ch: [0, -0.08, 0] }), 'out'),
    K(0.32, S_guard2)
  ]
});
/** 連撃をすべて弾かれた後の大きな隙 */
const T_open = clip('open', {
  k: [
    K(0, S_chudan),
    K(
      0.08,
      pose(S_hasso, {
        hip: [0, -0.08, -0.2, -0.35, -0.26, 0.08],
        ch: [-0.2, -0.26, 0.1],
        hd: [0.3, 0.16, 0],
        g: [-0.34, 1.46, 0.02],
        dir: [-0.72, 0.62, -0.3],
        lh: [0.34, 1.3, 0.08]
      }),
      'out'
    ),
    K(
      0.4,
      pose(S_hasso, {
        hip: [-0.02, -0.2, -0.16, -0.3, 0.1, 0.06],
        ch: [-0.12, 0.16, 0.05],
        hd: [0.35, 0.1, 0],
        g: [-0.36, 0.98, 0.14],
        dir: [-0.55, -0.2, 0.8],
        edge: [0, -0.9, -0.3],
        lh: [0.3, 0.98, 0.2]
      }),
      'io'
    ),
    K(
      1.1,
      pose(S_hasso, {
        hip: [-0.02, -0.22, -0.12, -0.25, 0.16, 0.04],
        ch: [-0.1, 0.22, 0.05],
        hd: [0.3, 0.02, 0],
        g: [-0.35, 0.95, 0.18],
        dir: [-0.45, -0.25, 0.85],
        edge: [0, -0.9, -0.3],
        lh: [0.28, 0.95, 0.24]
      })
    ),
    K(1.4, S_chudan)
  ]
});
const T_repelled = clip('repelled', {
  k: [
    K(0, S_chudan),
    K(
      0.07,
      pose(S_hasso, {
        hip: [0, -0.06, -0.14, -0.35, -0.2, 0.06],
        ch: [-0.2, -0.22, 0.08],
        hd: [0.3, 0.12, 0],
        g: [-0.24, 1.5, 0.12],
        dir: [-0.45, 0.82, -0.35]
      }),
      'out'
    ),
    K(0.24, pose(S_hasso, { hip: [0, -0.1, -0.12, -0.3, -0.1, 0.04], g: [-0.26, 1.4, 0.1], dir: [-0.45, 0.85, -0.28] })),
    K(0.55, S_chudan)
  ]
});
const T_hurt = clip('hurt', {
  k: [
    K(0, S_chudan),
    K(
      0.06,
      pose(S_chudan, {
        hip: [0.02, -0.16, -0.14, 0.3, -0.14, -0.08],
        ch: [0.35, -0.12, -0.12],
        hd: [0.2, 0.25, -0.15],
        g: [-0.12, 0.95, 0.3],
        dir: [-0.3, 0.2, 0.93]
      }),
      'out'
    ),
    K(0.42, S_chudan)
  ]
});
const T_hurtR = clip('hurtR', {
  k: [
    K(0, S_chudan),
    K(
      0.06,
      pose(S_chudan, {
        hip: [-0.02, -0.16, -0.14, -0.35, -0.14, 0.08],
        ch: [-0.35, -0.12, 0.12],
        hd: [-0.2, 0.25, 0.15],
        g: [0.02, 0.95, 0.3],
        dir: [0.35, 0.2, 0.92]
      }),
      'out'
    ),
    K(0.42, S_chudan)
  ]
});
const kn = pose(S_chudan, {
  hip: [0, -0.47, -0.04, -0.1, 0.02, 0],
  ch: [0.06, 0.06, 0.05],
  hd: [0.0, -0.12, 0.06],
  g: [-0.4, 0.74, 0.16],
  dir: [-0.42, -0.66, 0.62],
  edge: [0, -0.69, -0.72],
  lh: [0.33, 0.74, 0.12],
  rf: [-0.15, 0, 0.26, -0.1, 0],
  lf: [0.13, 0, -0.38, 0.1, 1.2]
});
const T_broken = clip('broken', {
  k: [
    K(0, S_chudan),
    K(
      0.12,
      pose(S_hasso, {
        hip: [0, -0.12, -0.18, -0.2, -0.24, 0.05],
        ch: [0, -0.26, 0],
        hd: [0, 0.2, 0],
        g: [-0.36, 1.28, 0.1],
        dir: [-0.7, 0.7, 0.1],
        lh: [0.36, 1.22, 0.12]
      }),
      'out'
    ),
    K(0.5, kn, 'io'),
    K(0.62, pose(kn, { hip: [0, -0.5, -0.04, -0.1, 0.08, 0], ch: [0.06, 0.16, 0.06], hd: [0, 0.1, 0.08] })),
    K(1.6, kn),
    K(2.4, pose(kn, { ch: [0.02, 0.1, 0.02], hd: [0, -0.02, 0] })),
    K(3.2, pose(kn, { ch: [0.04, 0.05, 0.04], hd: [0, -0.1, 0.04] })),
    K(3.7, S_chudan)
  ]
});
const T_kneel = clip('kneel', { k: [K(0, kn), K(9, kn)] });
const fal = pose(kn, {
  hip: [0.02, -0.76, 0.16, 0.1, 1.43, 0.08],
  ch: [0.1, 0.14, 0.05],
  hd: [0.4, -0.1, 0.2],
  g: [-0.42, 0.1, 0.62],
  dir: [-0.5, 0.02, 0.86],
  edge: [0.86, 0, 0.5],
  lh: [0.34, 0.1, 0.75],
  rf: [-0.16, 0.02, -0.55, -0.3, 1.4],
  lf: [0.15, 0.02, -0.62, 0.3, 1.4]
});
const T_die = clip('die', {
  k: [
    K(0, S_chudan),
    K(
      0.1,
      pose(S_chudan, {
        hip: [0, -0.12, -0.12, 0.2, -0.16, -0.06],
        ch: [0.25, -0.2, -0.1],
        hd: [0.1, 0.35, 0],
        g: [-0.25, 1.0, 0.25],
        dir: [-0.4, 0.1, 0.9],
        lh: [0.3, 1.0, 0.2]
      }),
      'out'
    ),
    K(
      0.42,
      pose(kn, {
        hip: [0, -0.48, -0.02, 0.05, 0.1, -0.04],
        ch: [0.1, 0.05, 0],
        hd: [0, 0.5, 0],
        g: [-0.34, 0.7, 0.22],
        lh: [0.3, 0.72, 0.15],
        rf: [-0.14, 0, -0.12, -0.1, 1.0]
      }),
      'io'
    ),
    K(
      0.62,
      pose(kn, { hip: [0, -0.485, 0.02, 0.05, 0.3, -0.04], g: [-0.34, 0.5, 0.3], lh: [0.32, 0.6, 0.3], rf: [-0.14, 0, -0.2, -0.1, 1.2] })
    ),
    K(0.98, fal, 'in'),
    K(1.1, pose(fal, { hip: [0.02, -0.73, 0.16, 0.1, 1.43, 0.08] }), 'out'),
    K(1.25, fal),
    K(9, fal)
  ]
});
const falB = pose(fal, {
  hip: [0.0, -0.77, -0.42, -0.1, -1.42, -0.06],
  ch: [-0.1, -0.08, 0],
  hd: [0.3, 0.1, 0],
  g: [-0.5, 0.1, -0.75],
  dir: [-0.75, 0.02, -0.65],
  lh: [0.6, 0.08, -0.5],
  rf: [-0.18, 0.02, 0.42, -0.4, -0.5],
  lf: [0.2, 0.1, 0.3, 0.5, -0.2]
});
const T_dieBack = clip('dieBack', {
  k: [
    K(0, S_chudan),
    K(
      0.12,
      pose(S_chudan, {
        hip: [0, -0.1, -0.22, 0.1, -0.3, 0],
        ch: [0.1, -0.3, 0],
        hd: [0, 0.3, 0],
        g: [-0.4, 1.25, 0.1],
        dir: [-0.6, 0.7, 0.2],
        lh: [0.42, 1.2, 0.1]
      }),
      'out'
    ),
    K(0.55, pose(falB, { hip: [0, -0.55, -0.35, -0.05, -0.95, -0.03], g: [-0.5, 0.7, -0.45], lh: [0.56, 0.6, -0.22] }), 'in'),
    K(0.72, falB, 'lin'),
    K(0.82, pose(falB, { hip: [0, -0.74, -0.42, -0.1, -1.4, -0.06] })),
    K(0.95, falB),
    K(9, falB)
  ]
});
const T_shoot = clip('shoot', {
  k: [
    K(0, S_teppo),
    K(
      0.05,
      pose(S_teppo, { hip: [0, -0.05, -0.05, -0.8, -0.05, 0], ch: [0, -0.08, 0], g: [-0.1, 1.36, 0.05], dir: [0.03, 0.14, 0.99] }),
      'out'
    ),
    K(0.45, S_teppo)
  ]
});
const T_taunt = clip('taunt', {
  k: [
    K(0, S_hasso),
    K(
      0.5,
      pose(S_chudan, {
        hip: [0, -0.05, 0, 0, 0, 0],
        g: [-0.12, 1.22, 0.48],
        dir: [0.05, 0.1, 0.99],
        lh: [0.3, 1.0, 0.1],
        ch: [0.3, 0.02, 0],
        hd: [-0.2, -0.02, 0],
        lf: [0.14, 0, -0.12, 0.4, 0]
      }),
      'io'
    ),
    K(
      1.3,
      pose(S_chudan, {
        hip: [0, -0.05, 0, 0, 0, 0],
        g: [-0.12, 1.22, 0.48],
        dir: [0.05, 0.1, 0.99],
        lh: [0.3, 1.0, 0.1],
        ch: [0.3, 0.02, 0],
        hd: [-0.2, -0.02, 0],
        lf: [0.14, 0, -0.12, 0.4, 0]
      })
    ),
    K(1.8, S_hasso)
  ]
});
const T_cheer = clip('cheer', {
  k: [
    K(0, S_sheath),
    K(0.35, pose(S_sheath, { g: [-0.2, 1.75, 0.1], dir: [0, 1, 0.08], edge: [0, 0, 1], ch: [0, -0.12, 0], hd: [0, 0.2, 0] }), 'back'),
    K(0.9, pose(S_sheath, { g: [-0.22, 1.5, 0.15], dir: [0, 1, 0.1], edge: [0, 0, 1] })),
    K(1.2, S_sheath)
  ]
});
export const S = {
  chudan: S_chudan,
  hasso: S_hasso,
  gedan: S_gedan,
  waki: S_waki,
  guard: S_guard,
  guard2: S_guard2,
  yari: S_yari,
  yariUp: S_yariUp,
  nagi: S_nagi,
  nguard: S_nguard,
  teppo: S_teppo,
  teppoKneel: S_teppoKneel,
  teppoRest: S_teppoRest,
  runKat: S_runKat,
  sheath: S_sheath
};
export const CLIPS = {
  kesa: T_kesa,
  hidari: T_hidari,
  men: T_men,
  tsuki: T_tsuki,
  yoko: T_yoko,
  nagi: T_nagi,
  age: T_age,
  yTsuki: T_yTsuki,
  yTataki: T_yTataki,
  nYoko: T_nYoko,
  nGyaku: T_nGyaku,
  nOroshi: T_nOroshi,
  nHarai: T_nHarai,
  nTsuki: T_nTsuki,
  nBlock: T_nBlock,
  block: T_block,
  blockL: T_blockL,
  open: T_open,
  repelled: T_repelled,
  hurt: T_hurt,
  hurtR: T_hurtR,
  broken: T_broken,
  kneel: T_kneel,
  die: T_die,
  dieBack: T_dieBack,
  shoot: T_shoot,
  taunt: T_taunt,
  cheer: T_cheer
};
export type ClipName = keyof typeof CLIPS;

function sample(c: Clip, t: number, o: Pose): Pose {
  const k = c.k;
  if (t <= 0) {
    o.set(k[0].p);
    return o;
  }
  for (let i = 1; i < k.length; i++)
    if (t < k[i].t) {
      const a = k[i - 1],
        b = k[i];
      return mixPose(a.p, b.p, ease[b.e]((t - a.t) / (b.t - a.t)), o);
    }
  o.set(k[k.length - 1].p);
  return o;
}
// 力は足と腰に始まり、胸、手、切先の順に伝わる。体の幹に近い所ほど、切先より先に動く（秒）
const LEAD: readonly (readonly [number, readonly number[]])[] = [
    [0.062, [0, 1, 2, 3, 4, 5, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33]],
    [0.048, [9, 10, 11]],
    [0.034, [6, 7, 8]],
    [0.014, [12, 13, 14, 19, 20, 21, 22, 23, 34]]
  ],
  part = newPose();
export function evalClip(c: Clip, t: number, o: Pose): Pose {
  sample(c, t, o);
  if (c.hit)
    for (const [d, L] of LEAD) {
      sample(c, t + d * Math.min(1, c.hit * 2), part);
      for (const i of L) o[i] = part[i]!;
    }
  return o;
}

// 歩容：進む向き(dx,dz)と速さから足・腰を決める。ph は 0..1
export function gait(p: Pose, ph: number, spd: number, dx: number, dz: number, w = 1): void {
  const run = smooth(2.2, 3, spd),
    stride = strideOf(spd),
    duty = dutyOf(spd),
    a = Math.min(stride * duty * 0.5, 0.47),
    lift = lerp(0.075, 0.2, run) * clamp(spd / 1.2, 0.4, 1);
  for (let i = 0; i < 2; i++) {
    const o = i ? 29 : 24,
      sx = i ? 0.105 : -0.105;
    const q = (ph + i * 0.5) % 1;
    let along: number,
      y = 0,
      pit: number;
    if (q < duty) {
      const s = q / duty;
      along = lerp(a, -a, s);
      pit = lerp(-0.12, lerp(0.35, 0.7, run), smooth(0.45, 1, s));
      y = 0;
    } else {
      const s = (q - duty) / (1 - duty);
      along = lerp(-a, a, s * s * (3 - 2 * s));
      y = Math.sin(s * PI) * lift + run * Math.sin(s * PI * 0.9) * 0.1;
      pit = lerp(lerp(0.55, 1.1, run), -0.22, smooth(0, 0.85, s));
    }
    p[o] = lerp(p[o], sx + dx * along, w);
    p[o + 1] = lerp(p[o + 1], y, w);
    p[o + 2] = lerp(p[o + 2], dz * along, w);
    p[o + 3] = lerp(p[o + 3], i ? 0.1 : -0.1, w);
    p[o + 4] = lerp(p[o + 4], pit * (dz < -0.3 ? 0.5 : 1), w);
  }
  const c2 = Math.cos((ph * 2 - lerp(0.1, 0.35, run)) * TAU),
    sw = Math.sin(ph * TAU);
  p[1] += (lerp(-0.028, -0.07, run) + c2 * lerp(0.016, 0.034, run)) * w;
  p[3] += -sw * lerp(0.07, 0.16, run) * w * dz;
  p[6] += sw * lerp(0.12, 0.26, run) * w * dz;
  p[4] += lerp(0.02, 0.14, run) * w * dz;
  p[5] += Math.cos(ph * TAU) * 0.035 * w;
  p[9] -= sw * 0.06 * w;
  p[13] += c2 * lerp(0.01, 0.03, run) * w;
  p[12] += sw * lerp(0.006, 0.03, run) * w;
}
/** 一歩ずつ左右で一周する長さ（m）。歩きは速さの平方根、走りは脚の長さで決まる歩数から出す */
export const strideOf = (v: number): number =>
  lerp(1.2 * Math.sqrt(Math.max(v, 0.2)), (2 * v) / (3.3 * (0.8 + 0.036 * (v - 2.5))), smooth(2.2, 3, v));
/** 片足が地面についている割合。歩きは六割、走りは速いほど短い */
export const dutyOf = (v: number): number => lerp(0.6, clamp(0.377 - 0.046 * (v - 2.5), 0.24, 0.4), smooth(2.2, 3, v));
