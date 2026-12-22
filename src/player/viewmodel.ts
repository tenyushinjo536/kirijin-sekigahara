// 自分の腕と得物。姿勢は武者と同じ骨格で解き、カメラに固定して描く
import * as THREE from 'three';
import { B, GUN, NB, VARIANTS, viewWeapon } from '../actors/model';
import { AO } from '../actors/ao-data';
import { Rig, mixPose, newPose, type Pose, type V3 } from '../actors/rig';
import { S, K, clip, pose, evalClip, type Clip } from '../actors/anim';
import { heroMaterial, type ActorTextures } from '../actors/materials';
import { decodeAO, trailMaterial } from '../render/trail';
import { Spring, clamp, damp, lerp, smooth, PI, TAU } from '../core/math';
import type { Arm, SlashClip } from '../combat/rules';
import type { Gun } from './gun';
import { loadView, mixRest, restOf, writeParts, writeRest, type GunView } from './viewgun';

const EYE: V3 = [0, 1.6, -0.06]; // 骨格座標での目の位置
interface VO {
  lh?: V3;
  eb?: number;
  lo?: number;
}
const vp = (g: V3, dir: V3, edge: V3, o: VO = {}): Pose =>
  pose(S.chudan, {
    hip: [0, -0.06, 0, 0, 0, 0],
    ch: [0, 0, 0],
    hd: [0, 0, 0],
    g,
    dir,
    edge,
    lm: 1,
    lo: o.lo ?? -0.15,
    ...(o.lh ? { lh: o.lh } : {}),
    eb: o.eb ?? 0.12
  });
/** 長柄：左手を前へ滑らせて持つ */
const pp = (g: V3, dir: V3, edge: V3, lo = 0.36, eb = 0.16): Pose => vp(g, dir, edge, { lo, eb });

export const VP = {
  idle: vp([-0.17, 1.405, 0.43], [0.1, 0.62, 0.78], [0.62, -0.62, 0.42]),
  low: vp([-0.22, 1.36, 0.37], [0.26, 0.4, 0.88], [0.6, -0.6, 0.3]),
  run: vp([-0.25, 1.34, 0.32], [0.42, 0.5, 0.75], [0.5, -0.6, 0.3]),
  guard: vp([-0.29, 1.5, 0.43], [0.96, 0.25, 0.1], [-0.2, 0.9, 0.36], { eb: 0.3 }),
  parryL: vp([-0.13, 1.5, 0.47], [0.72, 0.66, 0.2], [-0.62, 0.7, 0.35], { eb: 0.3 }),
  parryR: vp([0.03, 1.5, 0.47], [-0.7, 0.68, 0.2], [0.64, 0.7, 0.3], { eb: 0.3 }),
  parryT: vp([-0.31, 1.63, 0.43], [0.98, 0.1, 0.1], [-0.1, 0.94, 0.3], { eb: 0.35 }),
  recoil: vp([-0.24, 1.6, 0.3], [-0.3, 0.92, -0.2], [0.1, 0.25, 0.96]),
  broken: vp([-0.3, 1.2, 0.3], [0.35, -0.35, 0.86], [0, -0.9, -0.35]),
  press: vp([-0.02, 1.2, 0.5], [0.42, -0.42, 0.8], [0, -0.86, -0.48]),
  sheath: vp([-0.3, 1.02, 0.25], [0.2, -0.4, 0.88], [0, -0.88, -0.4])
} as const;
export type ViewPose = keyof typeof VP;
type Stances = Partial<Record<ViewPose, Pose>>;
const poleGuard: Stances = {
  guard: pp([-0.3, 1.43, 0.34], [0.93, 0.32, 0.17], [0, 0.3, 0.95], 0.5, 0.3),
  parryL: pp([-0.27, 1.47, 0.4], [0.74, 0.64, 0.2], [-0.4, 0.5, 0.76], 0.46, 0.3),
  parryR: pp([-0.05, 1.32, 0.42], [-0.4, 0.88, 0.24], [0.4, 0.4, 0.8], 0.4, 0.3),
  parryT: pp([-0.3, 1.62, 0.4], [0.98, 0.12, 0.12], [0, 0.3, 0.95], 0.5, 0.3),
  sheath: pp([-0.32, 1.0, 0.1], [0.2, 0.92, 0.3], [0, -0.3, 0.95], 0.3)
};
const YARI: Stances = {
  ...poleGuard,
  idle: pp([-0.2, 1.31, 0.13], [0.11, 0.09, 0.99], [0, 1, 0]),
  low: pp([-0.23, 1.26, 0.08], [0.2, 0.22, 0.95], [0, 1, -0.2]),
  run: pp([-0.26, 1.24, 0.05], [0.36, 0.5, 0.8], [0, 0.8, -0.5]),
  recoil: pp([-0.26, 1.5, 0.1], [-0.1, 0.7, 0.7], [0, 0.7, -0.7]),
  broken: pp([-0.3, 1.14, 0.16], [0.3, -0.32, 0.9], [0, 0.9, 0.3]),
  press: pp([-0.06, 1.2, 0.36], [0.3, -0.4, 0.87], [0, 0.9, 0.4])
};
const NAGI: Stances = {
  ...poleGuard,
  idle: pp([-0.19, 1.28, 0.17], [0.2, 0.36, 0.91], [0.2, -0.92, 0.36]),
  low: pp([-0.23, 1.24, 0.1], [0.28, 0.42, 0.86], [0.2, -0.9, 0.4]),
  run: pp([-0.26, 1.24, 0.06], [0.4, 0.56, 0.72], [0.2, -0.8, 0.5]),
  recoil: pp([-0.26, 1.5, 0.1], [-0.2, 0.86, 0.46], [0.1, -0.4, 0.9]),
  broken: pp([-0.3, 1.14, 0.16], [0.35, -0.35, 0.86], [0, -0.9, -0.35]),
  press: pp([-0.05, 1.2, 0.36], [0.36, -0.42, 0.83], [0, -0.88, -0.45])
};
const TEPPO: Stances = {
  idle: vp([-0.17, 1.24, 0.2], [0.1, 0.24, 0.96], [0, 0.97, -0.24], { lo: 0.32, eb: 0.2 }),
  low: vp([-0.2, 1.2, 0.17], [0.3, 0.42, 0.85], [-0.1, 0.88, -0.45], { lo: 0.3, eb: 0.2 }),
  run: vp([-0.21, 1.18, 0.14], [0.5, 0.62, 0.6], [-0.3, 0.75, -0.55], { lo: 0.28, eb: 0.2 }),
  guard: vp([-0.3, 1.4, 0.34], [0.9, 0.4, 0.16], [0, 0.3, 0.95], { lo: 0.3, eb: 0.3 }),
  sheath: vp([-0.3, 1.0, 0.16], [0.3, 0.6, 0.74], [0, 0.8, -0.6], { lo: 0.3 })
};
const G_AIM = vp([0, 1.5305, 0.33], [0, 0, 1], [0, 1, 0], { lo: 0.19, eb: 0.3 }),
  G_KICK = vp([0, 1.568, 0.27], [0, 0.17, 0.98], [0, 0.98, -0.17], { lo: 0.19, eb: 0.3 });
const SETS: Record<Arm, Stances> = { katana: VP, yari: YARI, naginata: NAGI, teppo: TEPPO };
const stance = (a: Arm, p: ViewPose): Pose => SETS[a][p] ?? VP[p];

const F = 1 / 60;
// 斬撃と討ち取り（時刻は60fpsのフレーム）
const s1w = vp([-0.27, 1.62, 0.25], [-0.44, 0.83, -0.36], [0.25, 0.45, 0.85]),
  s1m = vp([-0.06, 1.5, 0.5], [0, 0.3, 0.95], [0.66, -0.72, 0.22]),
  s1e = vp([0.21, 1.22, 0.42], [0.8, -0.42, 0.43], [0.2, -0.72, -0.66]),
  s1f = vp([0.27, 1.17, 0.3], [0.94, -0.34, 0.02], [-0.3, -0.6, -0.74]);
const s2w = vp([0.23, 1.45, 0.28], [0.74, 0.4, -0.54], [-0.5, 0.1, 0.86]),
  s2m = vp([0.03, 1.46, 0.52], [0.04, 0.17, 0.98], [-0.96, -0.2, 0.08]),
  s2e = vp([-0.26, 1.35, 0.42], [-0.87, -0.12, 0.47], [-0.45, -0.3, -0.85]),
  s2f = vp([-0.31, 1.31, 0.29], [-0.98, -0.14, 0.05], [0, -0.3, -0.95]);
const s3w = vp([-0.03, 1.8, 0.2], [0.03, 0.6, -0.8], [0, 0.8, 0.6], { eb: 0.35 }),
  s3m = vp([-0.03, 1.62, 0.5], [0, 0.52, 0.85], [0, -0.85, 0.52]),
  s3e = vp([-0.03, 1.2, 0.46], [0.02, -0.46, 0.89], [0, -0.89, -0.46]);
// 返し太刀：受けた刀をそのまま大きく払う
const rw = vp([-0.29, 1.52, 0.26], [-0.8, 0.46, -0.26], [0.3, 0.3, 0.9]),
  rm = vp([-0.07, 1.43, 0.55], [0.1, 0.07, 1], [0.97, -0.2, -0.08]),
  re = vp([0.23, 1.33, 0.4], [0.92, -0.14, 0.36], [0.35, -0.2, -0.92]),
  rf = vp([0.28, 1.3, 0.24], [0.96, -0.12, -0.26], [-0.3, -0.2, -0.93]);
const lw = vp([0.24, 1.2, 0.28], [0.78, -0.4, -0.42], [-0.5, 0.1, 0.85]),
  lm = vp([0.02, 1.4, 0.56], [0.02, 0.12, 0.99], [-0.96, 0.24, 0]),
  le = vp([-0.26, 1.58, 0.4], [-0.84, 0.42, 0.34], [-0.4, 0.3, -0.86]),
  lf = vp([-0.3, 1.62, 0.24], [-0.86, 0.46, -0.24], [0.3, 0.3, -0.9]);
const thB = vp([-0.27, 1.47, 0.1], [0.12, 0.02, 0.99], [0.7, -0.7, 0]),
  th = vp([-0.03, 1.44, 0.62], [0.02, -0.03, 1], [0.7, -0.7, 0]);
const Y0 = YARI.idle!,
  yw = pp([-0.25, 1.3, -0.06], [0.12, 0.06, 0.99], [0, 1, 0], 0.4),
  ye = pp([-0.1, 1.37, 0.4], [0.035, 0.015, 1], [0, 1, 0], 0.16),
  yw2 = pp([-0.24, 1.4, -0.05], [0.1, -0.02, 0.99], [0, 1, 0], 0.4),
  ye2 = pp([-0.08, 1.4, 0.41], [0.03, -0.03, 1], [0, 1, 0], 0.16),
  ysw = pp([-0.14, 1.56, 0.16], [0.04, 0.86, 0.5], [0, 0.5, -0.86], 0.4),
  yse = pp([-0.12, 1.28, 0.3], [0.03, -0.07, 1], [0, 1, 0.07], 0.34);
const N0 = NAGI.idle!,
  n1w = pp([-0.32, 1.38, 0.1], [-0.74, 0.3, 0.6], [0.6, -0.2, 0.77], 0.36),
  n1m = pp([-0.13, 1.36, 0.32], [0.02, 0.05, 1], [0.98, -0.18, 0], 0.32),
  n1e = pp([0.05, 1.28, 0.28], [0.86, -0.1, 0.5], [0.5, -0.12, -0.86], 0.3),
  n1f = pp([0.09, 1.25, 0.18], [0.97, -0.12, 0.2], [0.2, -0.1, -0.97], 0.28),
  n2w = pp([0.06, 1.36, 0.14], [0.86, 0.28, 0.42], [-0.44, -0.1, 0.89], 0.3),
  n2m = pp([-0.1, 1.36, 0.32], [0.0, 0.06, 1], [-0.98, -0.18, 0], 0.32),
  n2e = pp([-0.28, 1.3, 0.26], [-0.82, -0.06, 0.57], [-0.56, -0.14, -0.81], 0.36),
  n2f = pp([-0.33, 1.28, 0.14], [-0.94, -0.06, 0.3], [-0.3, -0.1, -0.95], 0.36);
const ndw = pp([-0.08, 1.62, 0.14], [0.05, 0.82, -0.56], [0, 0.56, 0.82], 0.34, 0.3),
  ndm = pp([-0.08, 1.5, 0.34], [0.02, 0.42, 0.9], [0, -0.9, 0.42], 0.32),
  nde = pp([-0.07, 1.22, 0.34], [0.03, -0.34, 0.94], [0, -0.94, -0.34], 0.32);
const cut = (n: string, k: Parameters<typeof K>[], hit: number): Clip => clip(n, { k: k.map(([t, p, e]) => K(t * F, p, e)), hit: hit * F });
const VC = {
  slash1: cut(
    'slash1',
    [
      [0, VP.idle],
      [6, s1w, 'out'],
      [8.5, s1m, 'in'],
      [11, s1e, 'lin'],
      [17, s1f, 'out'],
      [30, VP.idle]
    ],
    8
  ),
  slash2: cut(
    'slash2',
    [
      [0, s1f],
      [6, s2w, 'out'],
      [8.5, s2m, 'in'],
      [11, s2e, 'lin'],
      [17, s2f, 'out'],
      [31, VP.idle]
    ],
    8
  ),
  slash3: cut(
    'slash3',
    [
      [0, s2f],
      [10, s3w, 'out'],
      [12.5, s3m, 'in'],
      [15, s3e, 'lin'],
      [25, s3e],
      [42, VP.idle]
    ],
    13
  ),
  jumpCut: cut(
    'jumpCut',
    [
      [0, s3w],
      [5, s3w],
      [7.5, s3m, 'in'],
      [10, s3e, 'lin'],
      [20, s3e],
      [36, VP.idle]
    ],
    8
  ),
  kaeshi: cut(
    'kaeshi',
    [
      [0, VP.parryR],
      [3.5, rw, 'out'],
      [6.2, rm, 'in'],
      [8.6, re, 'lin'],
      [15, rf, 'out'],
      [31, VP.idle]
    ],
    6
  ),
  kaeshiL: cut(
    'kaeshiL',
    [
      [0, VP.parryL],
      [3.5, lw, 'out'],
      [6.2, lm, 'in'],
      [8.6, le, 'lin'],
      [15, lf, 'out'],
      [31, VP.idle]
    ],
    6
  ),
  dashCut: cut(
    'dashCut',
    [
      [0, VP.run],
      [6.5, rw, 'out'],
      [9.2, rm, 'in'],
      [11.8, re, 'lin'],
      [20, rf, 'out'],
      [38, VP.idle]
    ],
    9
  ),
  yThrust1: cut(
    'yThrust1',
    [
      [0, Y0],
      [7.5, yw, 'out'],
      [11.5, ye, 'in'],
      [16, ye],
      [34, Y0]
    ],
    11
  ),
  yThrust2: cut(
    'yThrust2',
    [
      [0, Y0],
      [6, yw2, 'out'],
      [9.5, ye2, 'in'],
      [14, ye2],
      [33, Y0]
    ],
    9
  ),
  yDash: cut(
    'yDash',
    [
      [0, YARI.run!],
      [7, yw, 'out'],
      [11.5, ye, 'in'],
      [21, ye],
      [42, Y0]
    ],
    11
  ),
  ySlam: cut(
    'ySlam',
    [
      [0, Y0],
      [12, ysw, 'out'],
      [16.5, yse, 'in'],
      [27, yse],
      [48, Y0]
    ],
    16
  ),
  nSweep1: cut(
    'nSweep1',
    [
      [0, N0],
      [8.5, n1w, 'out'],
      [12.2, n1m, 'in'],
      [15.4, n1e, 'lin'],
      [22, n1f, 'out'],
      [38, N0]
    ],
    12
  ),
  nSweep2: cut(
    'nSweep2',
    [
      [0, N0],
      [7.5, n2w, 'out'],
      [11.2, n2m, 'in'],
      [14.4, n2e, 'lin'],
      [21, n2f, 'out'],
      [38, N0]
    ],
    11
  ),
  nDown: cut(
    'nDown',
    [
      [0, N0],
      [13, ndw, 'out'],
      [16.4, ndm, 'in'],
      [19.4, nde, 'lin'],
      [31, nde],
      [52, N0]
    ],
    17
  ),
  // 討ち取り：引き付け→突き込み→払い抜け→血振り
  execute: cut(
    'execute',
    [
      [0, VP.guard],
      [12, thB, 'out'],
      [17, th, 'in'],
      [44, vp([-0.03, 1.42, 0.6], [0.02, -0.02, 1], [0.7, -0.7, 0])],
      [52, s1w, 'out'],
      [58, s1m, 'in'],
      [62, s1e, 'lin'],
      [82, s1f, 'out'],
      [104, vp([-0.33, 1.24, 0.34], [-0.62, -0.36, 0.7], [-0.2, -0.9, -0.3]), 'io'],
      [132, VP.idle]
    ],
    17
  ),
  // 奪う：左手で柄をつかみ、引き込む
  grab: cut(
    'grab',
    [
      [0, VP.idle],
      [7, vp([-0.3, 1.42, 0.3], [0.2, 0.8, 0.4], [0.6, -0.6, 0.3], { lh: [0.05, 1.4, 0.6] }), 'out'],
      [11, vp([-0.3, 1.42, 0.3], [0.2, 0.8, 0.4], [0.6, -0.6, 0.3], { lh: [0.04, 1.38, 0.62] })],
      [20, vp([-0.28, 1.3, 0.3], [0.3, 0.8, 0.3], [0.6, -0.6, 0.3], { lh: [0.24, 1.14, 0.22] }), 'in'],
      [30, VP.idle]
    ],
    12
  )
} as const satisfies Record<SlashClip | 'execute' | 'grab', Clip>;
export type ViewClip = keyof typeof VC;

const TRAIL = 44,
  TIP: Record<Arm, number> = { katana: 0.79, yari: 1.9, naginata: 1.62, teppo: 0.95 };
export class ViewModel {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private arms: Record<Arm, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
  private rig: Rig;
  private cur = newPose();
  private from = newPose();
  private tgt = newPose();
  private blend = 1;
  private blendDur = 0.12;
  private pose0: ViewPose = 'idle';
  private clipV: Clip | null = null;
  private t = 0;
  private rate = 1;
  private shown = true;
  private hist: { b: THREE.Vector3; t: THREE.Vector3; age: number }[] = [];
  private hp: Float32Array;
  private ha: Float32Array;
  private gv: GunView | null = null;
  readonly kx = new Spring(0, 170, 15);
  readonly ky = new Spring(0, 170, 15);
  readonly kz = new Spring(0, 190, 16);
  readonly rx = new Spring(0, 160, 13);
  readonly ry = new Spring(0, 160, 13);
  readonly rz = new Spring(0, 150, 13);
  private sx = 0;
  private sy = 0;
  private off = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private base = new THREE.Matrix4();
  private one = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();
  readonly proj = new THREE.PerspectiveCamera(54, 1, 0.02, 12);
  arm: Arm = 'katana';
  private next: Arm | null = null;
  private swapT = 1;
  gun: Gun | null = null;

  constructor(
    scene: THREE.Scene,
    private tex: ActorTextures
  ) {
    const g = VARIANTS.view(),
      ao = decodeAO(AO.view);
    this.mesh = new THREE.Mesh(g.build(ao.length === g.count ? ao : null), heroMaterial(tex, 'player', { VIEW: 1 }));
    this.mesh.name = 'arms';
    this.rig = new Rig(this.mesh.material.uniforms.uB!.value as Float32Array);
    this.rig.tipLen = 0.79;
    this.cur.set(VP.idle);
    this.base.makeRotationY(PI).multiply(new THREE.Matrix4().makeTranslation(-EYE[0], -EYE[1], -EYE[2]));
    const mk = (a: Arm) => {
      const m = new THREE.Mesh(viewWeapon(a).build(null), heroMaterial(tex, 'player', { VIEW: 1 }));
      m.name = 'held-' + a;
      m.visible = a === 'katana';
      return m;
    };
    this.arms = { katana: mk('katana'), yari: mk('yari'), naginata: mk('naginata'), teppo: mk('teppo') };
    for (const m of [this.mesh, ...Object.values(this.arms)]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.renderOrder = -10;
      m.material.uniforms.uProj!.value = this.proj.projectionMatrix;
      scene.add(m);
    }
    (this.arms.teppo.material.uniforms.uGlint!.value as THREE.Vector4).set(2.6, 0.62, 0.1, 0.9);
    const tg = new THREE.BufferGeometry(),
      ix: number[] = [];
    this.hp = new Float32Array(TRAIL * 6);
    this.ha = new Float32Array(TRAIL * 4);
    tg.setAttribute('position', new THREE.BufferAttribute(this.hp, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aA', new THREE.BufferAttribute(this.ha, 2).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < TRAIL - 1; i++) {
      const a = i * 2;
      ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    tg.setIndex(ix);
    this.trail = new THREE.Mesh(tg, trailMaterial(true));
    this.trail.frustumCulled = false;
    this.trail.matrixAutoUpdate = false;
    this.trail.renderOrder = 90;
    this.trail.name = 'trail';
    scene.add(this.trail);
    this.trail.material.uniforms.uProj!.value = this.proj.projectionMatrix;
  }
  /** 軍に合わせた籠手の色 */
  dress(side: 0 | 1): void {
    const m = heroMaterial(this.tex, side ? 'playerW' : 'player');
    for (const q of [this.mesh, ...Object.values(this.arms)]) {
      q.material.uniforms.uRow!.value = m.uniforms.uRow!.value;
      q.material.uniforms.uClan!.value = m.uniforms.uClan!.value;
    }
    m.dispose();
  }
  /** 構えへ移る */
  to(p: ViewPose, dur = 0.14): void {
    if (!this.clipV && this.pose0 === p) return;
    this.pose0 = p;
    this.clipV = null;
    this.from.set(this.cur);
    this.blend = 0;
    this.blendDur = dur;
  }
  /** その動きで刃が正面を通るフレーム */
  hitAt(c: ViewClip): number {
    return (VC[c].hit ?? 0.13) * 60;
  }
  play(c: ViewClip, dur = 0.05, rate = 1, start = 0): void {
    this.clipV = VC[c];
    this.t = start;
    this.rate = rate;
    this.from.set(this.cur);
    this.blend = 0;
    this.blendDur = dur;
  }
  /** 軌跡の色と強さ */
  tint(r: number, g: number, b: number, a: number): void {
    (this.trail.material.uniforms.uCol!.value as THREE.Vector3).set(r, g, b);
    this.trail.material.uniforms.uAmp!.value = a;
  }
  /** 持ち替える。いったん下げて、次の得物を上げる */
  swap(a: Arm, now = false): void {
    if (now) {
      this.next = null;
      this.swapT = 1;
      this.setArm(a);
      return;
    }
    this.next = a;
    this.swapT = Math.min(this.swapT, 0.999) >= 0.999 ? 0 : this.swapT;
    if (this.swapT >= 1) this.swapT = 0;
  }
  private setArm(a: Arm): void {
    this.arm = a;
    this.rig.tipLen = TIP[a];
    for (const [k, m] of Object.entries(this.arms)) m.visible = this.shown && k === a;
    this.clipV = null;
    this.cur.set(stance(a, this.pose0));
    this.from.set(this.cur);
    this.blend = 1;
    this.hist.length = 0;
  }
  get playing(): string | null {
    return this.clipV?.name ?? null;
  }
  get swapping(): boolean {
    return this.swapT < 1;
  }
  aspect(a: number, vfov: number): void {
    this.proj.aspect = a;
    this.proj.fov = vfov;
    this.proj.updateProjectionMatrix();
  }

  /** freeze 中（ヒットストップ）は動きだけ止める */
  update(
    dt: number,
    freeze: boolean,
    cam: THREE.PerspectiveCamera,
    m: { bob: number; spd: number; turnX: number; turnY: number; air: number; wind: { readonly swell: number; readonly heave: number } }
  ): void {
    const h = freeze ? 0 : dt,
      g = this.arm === 'teppo' ? this.gun : null;
    if (this.swapT < 1) {
      const a = this.swapT;
      this.swapT = Math.min(1, this.swapT + dt / 0.4);
      if (a < 0.5 && this.swapT >= 0.5 && this.next) {
        this.setArm(this.next);
        this.next = null;
      }
    }
    this.sx = damp(this.sx, clamp(m.turnX * 0.055, -0.09, 0.09), 10, dt);
    this.sy = damp(this.sy, clamp(m.turnY * 0.05, -0.06, 0.06), 10, dt);
    const still = g ? 1 - g.aim * 0.85 : 1;
    this.gv = null;
    this.rig.la = null;
    if (g && !this.clipV) {
      // 鉄砲：構えと弾込めは機関の様子から姿勢を決める
      if (!g.ready && (g.loading || g.step > 0 || g.p > 0) && !g.aiming) {
        this.gv = loadView(g);
        this.tgt.set(this.gv.pose);
        this.rig.la = [this.gv.la[0], this.gv.la[1], this.gv.la[2]];
      } else {
        mixPose(stance('teppo', this.pose0), G_AIM, smooth(0, 1, g.aim), this.tgt);
        if (g.kick > 0.01) mixPose(this.tgt, G_KICK, g.kick ** 1.5 * 0.85, this.tgt);
      }
      const k = 1 - Math.exp(-(g.aim > 0.5 ? 22 : 13) * h);
      mixPose(this.cur, this.tgt, k, this.cur);
    } else {
      const steps = this.clipV ? 6 : 1;
      for (let i = 1; i <= steps && h > 0; i++) {
        const d = h / steps;
        this.blend = Math.min(1, this.blend + d / this.blendDur);
        if (this.clipV) {
          this.t += d * this.rate;
          evalClip(this.clipV, this.t, this.tgt);
        } else this.tgt.set(stance(this.arm, this.pose0));
        mixPose(this.from, this.tgt, smooth(0, 1, this.blend), this.cur);
        if (this.clipV) {
          this.rig.solve(this.cur);
          this.sample();
        }
        if (this.clipV && this.t >= this.clipV.len) {
          this.clipV = null;
          this.pose0 = 'idle';
          this.from.set(this.cur);
          this.blend = 1;
        }
      }
    }
    const br = m.wind.swell * m.wind.heave,
      w = smooth(0.2, 2.2, m.spd) * still,
      run = smooth(3, 5, m.spd),
      b = m.bob * TAU;
    this.rig.solve(this.cur).pack();
    this.placeArm(g);
    for (const s of [this.kx, this.ky, this.kz, this.rx, this.ry, this.rz]) s.step(dt);
    const drop = this.swapT < 1 ? Math.sin(this.swapT * PI) * 0.5 : 0;
    this.p.set(
      (this.sx + Math.sin(b) * lerp(0.0085, 0.019, run) * w + this.kx.v) * (still * 0.7 + 0.3),
      (this.sy + br * 0.0035 * still - Math.abs(Math.cos(b)) * lerp(0.011, 0.024, run) * w) * (still * 0.7 + 0.3) +
        this.ky.v -
        m.air * 0.05 -
        drop,
      this.kz.v
    );
    this.e.set(
      this.rx.v + br * 0.005 * still + this.sy * 0.6 * still - drop * 0.9,
      this.ry.v - this.sx * 0.7 * still,
      this.rz.v + Math.sin(b) * 0.012 * w - this.sx * 0.9 * still
    );
    this.off.compose(this.p, this.q.setFromEuler(this.e), this.one);
    this.mesh.matrix.multiplyMatrices(cam.matrixWorld, this.off).multiply(this.base);
    this.mesh.matrixWorldNeedsUpdate = true;
    const A = this.arms[this.arm];
    A.matrix.copy(this.mesh.matrix);
    A.matrixWorldNeedsUpdate = true;
    this.trail.matrix.copy(cam.matrixWorld).multiply(this.off);
    this.trail.matrixWorldNeedsUpdate = true;
    this.updateTrail(dt, freeze);
  }
  /** 得物を手に合わせる。弾込め中の銃だけは手から離して据える */
  private hand = new Float32Array(12);
  private placeArm(g: Gun | null): void {
    const out = this.rig.out,
      o = this.arms[this.arm].material.uniforms.uB!.value as Float32Array,
      at = B.wp * 12;
    this.hand.set(out.subarray(at, at + 12));
    if (!g) {
      o.set(this.hand, at);
      return;
    }
    const v = this.gv,
      h = restOf(this.hand, 0);
    writeRest(v?.rest ? (v.blend >= 1 ? v.rest : mixRest(h, v.rest, v.blend)) : h, o, at);
    writeParts(o, g, v, this.hand);
    (this.arms.teppo.material.uniforms.uGlint!.value as THREE.Vector4).w = 0.25 + 0.75 * g.ember;
    void GUN;
    void NB;
  }
  private toCam(o: readonly number[]): THREE.Vector3 {
    return new THREE.Vector3(-(o[0]! - EYE[0]), o[1]! - EYE[1], -(o[2]! - EYE[2]));
  }
  private sample(): void {
    const c = this.clipV;
    if (!c) return;
    const f = this.t * 60,
      h = (c.hit ?? 0) * 60,
      on = c === VC.grab ? false : c === VC.execute ? f > 53 && f < 65 : f > h - 3 && f < h + 5.5;
    if (!on) return;
    const g = this.rig.grip,
      t = this.rig.tip,
      k = this.arm === 'katana' ? 0.42 : 0.74;
    this.hist.unshift({
      b: this.toCam([lerp(g[0], t[0], k), lerp(g[1], t[1], k), lerp(g[2], t[2], k)]),
      t: this.toCam([lerp(g[0], t[0], 1.02), lerp(g[1], t[1], 1.02), lerp(g[2], t[2], 1.02)]),
      age: 0
    });
    if (this.hist.length > TRAIL) this.hist.pop();
  }
  private updateTrail(dt: number, freeze: boolean): void {
    for (const h of this.hist) h.age += dt * (freeze ? 0.3 : 1);
    this.hist = this.hist.filter(h => h.age < 0.2);
    const n = this.hist.length;
    this.trail.visible = this.shown && n > 2;
    if (n < 3) return;
    for (let i = 0; i < n; i++) {
      const h = this.hist[i]!,
        o = i * 6,
        a = i * 4,
        k = 1 - h.age / 0.2;
      this.hp.set([h.b.x, h.b.y, h.b.z, h.t.x, h.t.y, h.t.z], o);
      this.ha.set([k, 0, k, 1], a);
    }
    const g = this.trail.geometry;
    g.setDrawRange(0, (n - 1) * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aA as THREE.BufferAttribute).needsUpdate = true;
  }
  /** 弾いた時の反動 */
  jolt(x: number, y: number, z: number, r: number): void {
    this.kx.kick(x);
    this.ky.kick(y);
    this.kz.kick(z);
    this.rz.kick(r);
    this.rx.kick(z * 1.4);
  }
  set visible(v: boolean) {
    this.shown = v;
    this.mesh.visible = v;
    for (const [k, m] of Object.entries(this.arms)) m.visible = v && k === this.arm;
    if (!v) this.trail.visible = false;
  }
}
