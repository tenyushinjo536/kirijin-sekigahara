// 背景の軍勢の動きを、骨の行列として1枚の浮動小数テクスチャに焼き込む
import * as THREE from 'three';
import { NB } from '../actors/model';
import { Rig, mixPose, type Pose, PN } from '../actors/rig';
import { S, CLIPS, evalClip, gait, pose, type Clip } from '../actors/anim';
import { clamp, smooth, PI, TAU } from '../core/math';

export const FPS = 30;
export type CrowdClip =
  | 'march'
  | 'advance'
  | 'charge'
  | 'flee'
  | 'stand'
  | 'ready'
  | 'thrust'
  | 'beat'
  | 'parry'
  | 'die'
  | 'dieBack'
  | 'cheer'
  | 'reel'
  | 'kWalk'
  | 'kRun'
  | 'kReady'
  | 'kCut'
  | 'kParry'
  | 'gStand'
  | 'gWalk'
  | 'gRun'
  | 'gAim'
  | 'gFire'
  | 'gLoad'
  | 'nStand'
  | 'nRun';
export interface Baked {
  tex: THREE.DataTexture;
  row: Record<CrowdClip, { start: number; n: number; loop: boolean }>;
}

const upHigh = pose(S.yariUp, { g: [-0.25, 1.5, 0.12], ch: [0, -0.12, 0], hd: [0, 0.16, 0], lh: [0.25, 1.52, 0.2] });
const fleeP = pose(S.runKat, { g: [-0.24, 1.05, 0.2], dir: [0.12, 0.62, -0.78], edge: [0, 0.78, 0.62], lh: [0.27, 1.08, 0.2] });
const reelP = pose(S.yari, {
  hip: [0, -0.12, -0.2, -0.5, -0.26, 0.08],
  ch: [-0.1, -0.24, 0.1],
  hd: [0.4, 0.3, 0],
  g: [-0.3, 1.2, -0.05],
  dir: [-0.3, 0.5, 0.8]
});
// 刀の兵・鉄砲の兵・素手の兵
const kRunP = pose(S.runKat, { g: [-0.28, 1.12, 0.12], dir: [-0.2, 0.8, -0.55] });
const gRunP = pose(S.runKat, { g: [-0.2, 1.0, 0.14], dir: [0.42, 0.74, 0.52], edge: [0, -0.5, 0.7], lh: [0.05, 1.22, 0.3] });
const gFireP = pose(S.teppo, {
  hip: [0, -0.05, -0.05, -0.75, -0.04, 0],
  ch: [0, -0.06, 0],
  g: [-0.12, 1.4, 0.06],
  dir: [0.03, 0.16, 0.98]
});
const nRunP = pose(S.runKat, { g: [-0.3, 1.05, 0.12], dir: [0, 1, 0], lh: [0.3, 1.08, 0.18] });
const breathe = (p: Pose, t: number) => {
  p[1] += Math.sin(t * TAU) * 0.008;
  p[13] += Math.sin(t * TAU + 0.6) * 0.01;
  p[7] += Math.sin(t * TAU) * 0.012;
};

export function bakeClips(): Baked {
  const rig = new Rig(),
    tmp = new Float32Array(PN),
    tmp2 = new Float32Array(PN),
    rows: Float32Array[] = [],
    row = {} as Baked['row'];
  const add = (name: CrowdClip, n: number, loop: boolean, f: (t: number, p: Pose) => void) => {
    row[name] = { start: rows.length, n, loop };
    for (let i = 0; i < n; i++) {
      f(loop ? i / n : i / (n - 1), tmp);
      rig.solve(tmp);
      rows.push(rig.pack(new Float32Array(NB * 12)));
    }
  };
  const seq = (c: Clip, len: number, p: Pose, t: number) => {
    evalClip(c, t * len, p);
  };
  add('march', 27, true, (t, p) => {
    p.set(S.yariUp);
    gait(p, t, 1.4, 0, 1);
    p[14] += Math.sin(t * TAU * 2) * 0.012;
  });
  add('advance', 25, true, (t, p) => {
    p.set(S.yari);
    gait(p, t, 1.5, 0, 1, 0.92);
  });
  add('charge', 16, true, (t, p) => {
    p.set(S.yari);
    p[3] = -0.35;
    p[9] = 0.35;
    gait(p, t, 4.4, 0, 1);
  });
  add('flee', 15, true, (t, p) => {
    p.set(fleeP);
    gait(p, t, 4.6, 0, 1);
  });
  add('stand', 60, true, (t, p) => {
    p.set(S.yariUp);
    breathe(p, t);
  });
  add('ready', 40, true, (t, p) => {
    p.set(S.yari);
    breathe(p, t);
    p[14] += Math.sin(t * TAU) * 0.03;
  });
  add('thrust', 44, true, (t, p) => {
    const u = t * 1.45;
    if (u < 1.15) seq(CLIPS.yTsuki, 1, p, u);
    else {
      p.set(S.yari);
      breathe(p, ((u - 1.15) / 0.3) * 0.5);
    }
  });
  add('beat', 54, true, (t, p) => {
    const u = t * 1.8;
    if (u < 1.5) seq(CLIPS.yTataki, 1, p, u);
    else p.set(S.yari);
  });
  add('parry', 34, true, (t, p) => {
    p.set(S.yari);
    const k = Math.exp(-((t - 0.35) ** 2) * 90),
      h = Math.exp(-((t - 0.5) ** 2) * 40);
    p[3] -= k * 0.3;
    p[4] -= k * 0.16;
    p[14] -= k * 0.1;
    p[13] += k * 0.16;
    p[2] -= h * 0.08;
    p[1] -= h * 0.04;
    breathe(p, t);
  });
  add('die', 36, false, (t, p) => {
    evalClip(CLIPS.die, t * 1.3, p);
  });
  add('dieBack', 30, false, (t, p) => {
    evalClip(CLIPS.dieBack, t * 1.0, p);
  });
  add('cheer', 34, true, (t, p) => {
    const k = clamp(Math.sin(t * PI));
    p.set(S.yariUp);
    for (let i = 0; i < PN; i++) p[i] += (upHigh[i]! - p[i]!) * k;
    p[1] += Math.abs(Math.sin(t * PI)) * 0.03;
  });
  add('reel', 16, false, (t, p) => {
    mixPose(S.yari, reelP, t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7, p);
  });
  add('kWalk', 25, true, (t, p) => {
    p.set(S.chudan);
    gait(p, t, 1.5, 0, 1, 0.92);
  });
  add('kRun', 15, true, (t, p) => {
    p.set(kRunP);
    gait(p, t, 4.6, 0, 1);
  });
  add('kReady', 40, true, (t, p) => {
    p.set(S.hasso);
    breathe(p, t);
  });
  add('kCut', 42, true, (t, p) => {
    const u = t * 1.4;
    if (u < 1.1) seq(CLIPS.kesa, 1.1, p, u / 1.1);
    else {
      const q: Pose = tmp2;
      evalClip(CLIPS.kesa, 1.1, q);
      mixPose(q, S.hasso, smooth(1.1, 1.4, u), p);
    }
  });
  add('kParry', 26, true, (t, p) => {
    const k = Math.exp(-((t - 0.3) ** 2) * 60);
    mixPose(S.hasso, S.guard, k, p);
    p[3]! -= k * 0.12;
    breathe(p, t);
  });
  add('gStand', 40, true, (t, p) => {
    p.set(S.teppoRest);
    breathe(p, t);
  });
  add('gWalk', 27, true, (t, p) => {
    p.set(S.teppoRest);
    gait(p, t, 1.4, 0, 1);
  });
  add('gRun', 15, true, (t, p) => {
    p.set(gRunP);
    gait(p, t, 4.6, 0, 1);
  });
  add('gAim', 40, true, (t, p) => {
    p.set(S.teppo);
    breathe(p, t);
  });
  add('gFire', 16, false, (t, p) => {
    mixPose(S.teppo, gFireP, t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85, p);
  });
  add('gLoad', 54, true, (t, p) => {
    p.set(S.teppoRest);
    const k = 0.5 - 0.5 * Math.cos(t * TAU * 3);
    p[19] = 0;
    p[21] = 0.02;
    p[22] = 1.2 + k * 0.22;
    p[23] = 0.3;
    p[10]! -= 0.22;
    breathe(p, t);
  });
  add('nStand', 40, true, (t, p) => {
    p.set(S.chudan);
    p[19] = 0;
    p[12] = -0.27;
    p[13] = 1.0;
    p[14] = 0.2;
    p[21] = 0.27;
    p[22] = 1.02;
    p[23] = 0.22;
    breathe(p, t);
  });
  add('nRun', 15, true, (t, p) => {
    p.set(nRunP);
    gait(p, t, 4.8, 0, 1);
  });
  const W = NB * 3,
    d = new Float32Array(W * rows.length * 4);
  rows.forEach((r, i) => d.set(r, i * W * 4));
  const tex = new THREE.DataTexture(d, W, rows.length, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return { tex, row };
}
