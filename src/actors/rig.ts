// 骨格：姿勢の数値（腰・胸・足・握り・刀の向き）から、腕と脚を逆算して各骨の行列を出す
import { B, NB, J } from './model';
import { clamp, lerp } from '../core/math';
import { JOINT } from './human';

// 姿勢ベクトルの並び
export const P = {
  hx: 0,
  hy: 1,
  hz: 2,
  hw: 3,
  hp: 4,
  hr: 5,
  tw: 6,
  tp: 7,
  tr: 8,
  nw: 9,
  np: 10,
  nr: 11,
  gx: 12,
  gy: 13,
  gz: 14,
  qx: 15,
  qy: 16,
  qz: 17,
  qw: 18,
  lm: 19,
  lo: 20,
  lx: 21,
  ly: 22,
  lz: 23,
  rx: 24,
  ry: 25,
  rz: 26,
  rw: 27,
  rp: 28,
  fx: 29,
  fy: 30,
  fz: 31,
  fw: 32,
  fp: 33,
  eb: 34
} as const;
export const PN = 35;
export type Pose = Float32Array;
export const newPose = (): Pose => {
  const p = new Float32Array(PN);
  p[P.qw] = 1;
  p[P.lm] = 1;
  p[P.lo] = -0.16;
  return p;
};

// 刀の向き：dir=切先の向き、edge=刃の向き → 四元数
export type V3 = readonly [number, number, number];
export function aim(dir: V3, edge: V3, o: Pose, at: number): Pose {
  let [yx, yy, yz] = dir,
    l = 1 / Math.hypot(yx, yy, yz);
  yx *= l;
  yy *= l;
  yz *= l;
  let [zx, zy, zz] = edge,
    d = zx * yx + zy * yy + zz * yz;
  zx -= yx * d;
  zy -= yy * d;
  zz -= yz * d;
  l = Math.hypot(zx, zy, zz);
  if (l < 1e-4) {
    zx = 0;
    zy = -yz;
    zz = yy;
    l = Math.hypot(zx, zy, zz) || 1;
  }
  zx /= l;
  zy /= l;
  zz /= l;
  const xx = yy * zz - yz * zy,
    xy = yz * zx - yx * zz,
    xz = yx * zy - yy * zx,
    t = xx + yy + zz;
  let x: number, y: number, z: number, w: number;
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1);
    w = 0.25 / s;
    x = (yz - zy) * s;
    y = (zx - xz) * s;
    z = (xy - yx) * s;
  } else if (xx > yy && xx > zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz);
    w = (yz - zy) / s;
    x = 0.25 * s;
    y = (yx + xy) / s;
    z = (zx + xz) / s;
  } else if (yy > zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz);
    w = (zx - xz) / s;
    x = (yx + xy) / s;
    y = 0.25 * s;
    z = (zy + yz) / s;
  } else {
    const s = 2 * Math.sqrt(1 + zz - xx - yy);
    w = (xy - yx) / s;
    x = (zx + xz) / s;
    y = (zy + yz) / s;
    z = 0.25 * s;
  }
  o[at] = x;
  o[at + 1] = y;
  o[at + 2] = z;
  o[at + 3] = w;
  return o;
}
export function mixPose(a: Pose, b: Pose, t: number, o: Pose): Pose {
  const a0 = a[15]!,
    a1 = a[16]!,
    a2 = a[17]!,
    a3 = a[18]!,
    b0 = b[15]!,
    b1 = b[16]!,
    b2 = b[17]!,
    b3 = b[18]!;
  for (let i = 0; i < PN; i++) o[i] = a[i]! + (b[i]! - a[i]!) * t;
  const d = a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3,
    s = d < 0 ? -1 : 1;
  let om = Math.min(Math.abs(d), 1),
    u = 1 - t,
    v = t;
  if (om < 0.9995) {
    om = Math.acos(om);
    const k = 1 / Math.sin(om);
    u = Math.sin((1 - t) * om) * k;
    v = Math.sin(t * om) * k;
  }
  const x = a0 * u + b0 * v * s,
    y = a1 * u + b1 * v * s,
    z = a2 * u + b2 * v * s,
    w = a3 * u + b3 * v * s,
    l = 1 / Math.hypot(x, y, z, w);
  o[15] = x * l;
  o[16] = y * l;
  o[17] = z * l;
  o[18] = w * l;
  return o;
}

const RAD = Math.PI / 180,
  NECK = JOINT['首・ひねり'][1] * RAD,
  HEEL = Math.sin((JOINT['足首・起こす'][1] - 2) * RAD);
/** 肘を曲げきった時の、肩から手首まで（m） */
const FOLD = Math.sqrt(0.275 ** 2 + 0.245 ** 2 + 2 * 0.275 * 0.245 * Math.cos((JOINT['肘・曲げ'][1] - 3) * RAD));
type M3 = Float64Array;
const m3 = (): M3 => new Float64Array(9),
  FEET = [
    [24, -1],
    [29, 1]
  ] as const;
// 軸を列に持つ 3x3。yaw→pitch→roll
function euler(o: M3, w: number, p: number, r: number): M3 {
  const a = Math.cos(w),
    b = Math.sin(w),
    c = Math.cos(p),
    d = Math.sin(p),
    e = Math.cos(r),
    f = Math.sin(r);
  o[0] = a * e + b * d * f;
  o[1] = c * f;
  o[2] = -b * e + a * d * f;
  o[3] = -a * f + b * d * e;
  o[4] = c * e;
  o[5] = b * f + a * d * e;
  o[6] = b * c;
  o[7] = -d;
  o[8] = a * c;
  return o;
}
function mul(o: M3, A: M3, C: M3): M3 {
  for (let i = 0; i < 3; i++) {
    const x = C[i * 3]!,
      y = C[i * 3 + 1]!,
      z = C[i * 3 + 2]!;
    o[i * 3] = A[0]! * x + A[3]! * y + A[6]! * z;
    o[i * 3 + 1] = A[1]! * x + A[4]! * y + A[7]! * z;
    o[i * 3 + 2] = A[2]! * x + A[5]! * y + A[8]! * z;
  }
  return o;
}

export interface Sway {
  sR: number;
  sL: number;
  sRx: number;
  sLx: number;
  kF: number;
  kB: number;
  kS: number;
  fp: number;
  fr: number;
}
type P3 = [number, number, number];
export class Rig {
  readonly R: M3[] = Array.from({ length: NB }, m3);
  readonly T = new Float64Array(NB * 3);
  readonly out: Float32Array;
  /** 袖・草摺・背旗の揺れ */
  readonly sec: Sway = { sR: 0, sL: 0, sRx: 0, sLx: 0, kF: 0, kB: 0, kS: 0, fp: 0, fr: 0 };
  readonly tip: P3 = [0, 0, 0];
  readonly grip: P3 = [0, 0, 0];
  tipLen = 0.8;
  /** 左手だけで別の物を握る時の、握りの軸 */ la: P3 | null = null;
  private t0 = m3();
  private s0: P3 = [0, 0, 0];
  private s1: P3 = [0, 0, 0];
  private w0: P3 = [0, 0, 0];
  private w1: P3 = [0, 0, 0];
  private ab = 0;
  private fx = 0;
  constructor(out?: Float32Array) {
    this.out = out ?? new Float32Array(NB * 12);
  }
  /** 骨 b に固定された点の位置（武者の座標系） */
  pt(b: number, x: number, y: number, z: number, o: number[] | P3): number[] | P3 {
    const R = this.R[b],
      T = this.T,
      k = b * 3;
    o[0] = R[0] * x + R[3] * y + R[6] * z + T[k];
    o[1] = R[1] * x + R[4] * y + R[7] * z + T[k + 1];
    o[2] = R[2] * x + R[5] * y + R[8] * z + T[k + 2];
    return o;
  }
  private child(b: number, pa: number, dx: number, dy: number, dz: number): void {
    const R = this.R[pa],
      T = this.T,
      k = pa * 3,
      i = b * 3;
    T[i] = T[k] + R[0] * dx + R[3] * dy + R[6] * dz;
    T[i + 1] = T[k + 1] + R[1] * dx + R[4] * dy + R[7] * dz;
    T[i + 2] = T[k + 2] + R[2] * dx + R[5] * dy + R[8] * dz;
  }
  // 2本の骨の逆算。S→目標W、pole の側へ曲げる。sgn=+1 膝, -1 肘
  private limb(
    b0: number,
    b1: number,
    S: P3,
    W: P3,
    a: number,
    c: number,
    px: number,
    py: number,
    pz: number,
    sgn: number,
    near = Math.abs(a - c) + 0.02
  ): void {
    let dx = W[0] - S[0],
      dy = W[1] - S[1],
      dz = W[2] - S[2],
      d = Math.hypot(dx, dy, dz) || 1e-4;
    const mx = (a + c) * 0.998;
    if (d > mx) {
      const k = mx / d;
      dx *= k;
      dy *= k;
      dz *= k;
      d = mx;
    }
    if (d < near) {
      const k = near / d;
      dx *= k;
      dy *= k;
      dz *= k;
      d = near;
    }
    const nx = dx / d,
      ny = dy / d,
      nz = dz / d;
    const t = px * nx + py * ny + pz * nz;
    px -= nx * t;
    py -= ny * t;
    pz -= nz * t;
    let l = Math.hypot(px, py, pz);
    if (l < 1e-4) {
      px = 0;
      py = 0;
      pz = 1;
      l = 1;
    }
    px /= l;
    py /= l;
    pz /= l;
    const co = clamp((a * a + d * d - c * c) / (2 * a * d), -1, 1),
      si = Math.sqrt(1 - co * co),
      ex = S[0] + (nx * co + px * si) * a,
      ey = S[1] + (ny * co + py * si) * a,
      ez = S[2] + (nz * co + pz * si) * a;
    const ux = (ex - S[0]) / a,
      uy = (ey - S[1]) / a,
      uz = (ez - S[2]) / a;
    let fx = S[0] + dx - ex,
      fy = S[1] + dy - ey,
      fz = S[2] + dz - ez;
    l = Math.hypot(fx, fy, fz) || 1;
    fx /= l;
    fy /= l;
    fz /= l;
    // 蝶番の軸
    const hx = (ny * pz - nz * py) * -sgn,
      hy = (nz * px - nx * pz) * -sgn,
      hz = (nx * py - ny * px) * -sgn;
    const set = (R: M3, vx: number, vy: number, vz: number) => {
      R[0] = hx;
      R[1] = hy;
      R[2] = hz;
      R[3] = -vx;
      R[4] = -vy;
      R[5] = -vz;
      R[6] = hy * -vz - hz * -vy;
      R[7] = hz * -vx - hx * -vz;
      R[8] = hx * -vy - hy * -vx;
    };
    set(this.R[b0], ux, uy, uz);
    set(this.R[b1], fx, fy, fz);
    const T = this.T;
    T[b0 * 3] = S[0];
    T[b0 * 3 + 1] = S[1];
    T[b0 * 3 + 2] = S[2];
    T[b1 * 3] = ex;
    T[b1 * 3 + 1] = ey;
    T[b1 * 3 + 2] = ez;
  }
  solve(p: Pose): this {
    const { R, T, t0, sec, s0, s1, w0, w1 } = this;
    euler(R[B.hip], p[3], p[4], p[5]);
    T[0] = p[0];
    T[1] = 0.93 + p[1];
    T[2] = p[2];
    for (const [i, sg] of FEET) {
      // 足が届く高さまで腰を落とす
      const H = R[B.hip],
        dx = p[i] - (T[0] + H[0] * sg * 0.098),
        dz = p[i + 2] - (T[2] + H[2] * sg * 0.098),
        m = Math.sqrt(Math.max(0.808 * 0.808 - dx * dx - dz * dz, 0.09)) + p[i + 1] + 0.1;
      if (T[1] > m) T[1] = m;
    }
    mul(R[B.spine], R[B.hip], euler(t0, p[6] * 0.45, p[7] * 0.45, p[8] * 0.45));
    this.child(B.spine, B.hip, 0, 0.1, 0);
    mul(R[B.chest], R[B.hip], euler(t0, p[6], p[7], p[8]));
    this.child(B.chest, B.spine, 0, 0.15, 0);
    mul(R[B.head], R[B.chest], euler(t0, clamp(p[9], -NECK, NECK), p[10], p[11]));
    this.child(B.head, B.chest, 0, 0.275, 0.014);
    const C = R[B.chest];
    // 得物
    let gx = p[12],
      gy = p[13],
      gz = p[14];
    const x = p[15],
      y = p[16],
      z = p[17],
      w = p[18],
      W = R[B.wp];
    W[0] = 1 - 2 * (y * y + z * z);
    W[1] = 2 * (x * y + z * w);
    W[2] = 2 * (x * z - y * w);
    W[3] = 2 * (x * y - z * w);
    W[4] = 1 - 2 * (x * x + z * z);
    W[5] = 2 * (y * z + x * w);
    W[6] = 2 * (x * z + y * w);
    W[7] = 2 * (y * z - x * w);
    W[8] = 1 - 2 * (x * x + y * y);
    const sh = (sg: number, o: P3) => {
      const X = sg * 0.2;
      o[0] = T[6] + C[0] * X + C[3] * 0.22 - C[6] * 0.005;
      o[1] = T[7] + C[1] * X + C[4] * 0.22 - C[7] * 0.005;
      o[2] = T[8] + C[2] * X + C[5] * 0.22 - C[8] * 0.005;
    };
    sh(-1, s0);
    sh(1, s1);
    const lm = p[19],
      lo = p[20];
    for (let k = 0; k < 5; k++) {
      // 届かない握りは体へ寄せ、肘を畳みきれない近さなら離す
      let dx = s0[0] - gx,
        dy = s0[1] - gy,
        dz = s0[2] - gz,
        d = Math.hypot(dx, dy, dz),
        m = d < 0.21 ? d - 0.21 : d - 0.565;
      if (m > 0 || d < 0.21) {
        gx += (dx / d) * m;
        gy += (dy / d) * m;
        gz += (dz / d) * m;
      }
      if (lm > 0.5) {
        const lx = gx + W[3] * lo,
          ly = gy + W[4] * lo,
          lz = gz + W[5] * lo;
        dx = s1[0] - lx;
        dy = s1[1] - ly;
        dz = s1[2] - lz;
        d = Math.hypot(dx, dy, dz);
        m = d - 0.575;
        if (m > 0) {
          gx += (dx / d) * m;
          gy += (dy / d) * m;
          gz += (dz / d) * m;
        }
      }
    }
    T[B.wp * 3] = gx;
    T[B.wp * 3 + 1] = gy;
    T[B.wp * 3 + 2] = gz;
    this.grip[0] = gx;
    this.grip[1] = gy;
    this.grip[2] = gz;
    const L = this.tipLen;
    this.tip[0] = gx + W[3] * L;
    this.tip[1] = gy + W[4] * L;
    this.tip[2] = gz + W[5] * L;
    const arm = (
      sg: number,
      S: P3,
      bu: number,
      bf: number,
      bh: number,
      hx: number,
      hy: number,
      hz: number,
      ax: number,
      ay: number,
      az: number,
      wr: P3,
      free: number
    ) => {
      const eb = p[34],
        out = sg * (0.62 + eb),
        pX = C[0] * out - C[3] * 0.75 - C[6] * 0.3,
        pY = C[1] * out - C[4] * 0.75 - C[7] * 0.3,
        pZ = C[2] * out - C[5] * 0.75 - C[8] * 0.3;
      // 手首は肘の方向へ
      let qx = S[0] * 0.5 + hx * 0.5 + pX * 0.17 - hx,
        qy = S[1] * 0.5 + hy * 0.5 + pY * 0.17 - hy,
        qz = S[2] * 0.5 + hz * 0.5 + pZ * 0.17 - hz,
        t = qx * ax + qy * ay + qz * az;
      qx -= ax * t * 0.8;
      qy -= ay * t * 0.8;
      qz -= az * t * 0.8;
      const l = 1 / (Math.hypot(qx, qy, qz) || 1);
      qx *= l;
      qy *= l;
      qz *= l;
      wr[0] = hx + qx * 0.082;
      wr[1] = hy + qy * 0.082;
      wr[2] = hz + qz * 0.082;
      const rx = wr[0] - S[0],
        ry = wr[1] - S[1],
        rz = wr[2] - S[2],
        rl = Math.hypot(rx, ry, rz) || 1,
        up = Math.max(ry / rl, 0) * 0.035;
      S[0] += (rx / rl) * 0.022;
      S[1] += (ry / rl) * 0.015 + up;
      S[2] += (rz / rl) * 0.022;
      this.limb(bu, bf, S, wr, 0.275, 0.245, pX, pY, pZ, -1, FOLD);
      for (let n = 0; n < 2; n++) {
        // 手首を、決まった肘の向きへそろえ直す
        const e = bf * 3;
        qx = T[e]! - hx;
        qy = T[e + 1]! - hy;
        qz = T[e + 2]! - hz;
        if (free > 0) {
          const v = 1 / (Math.hypot(qx, qy, qz) || 1),
            u = (ax * qx + ay * qy + az * qz) * v * v * free;
          ax -= qx * u;
          ay -= qy * u;
          az -= qz * u;
          const w = 1 / (Math.hypot(ax, ay, az) || 1);
          ax *= w;
          ay *= w;
          az *= w;
        }
        t = qx * ax + qy * ay + qz * az;
        qx -= ax * t * 0.7;
        qy -= ay * t * 0.7;
        qz -= az * t * 0.7;
        const m = 1 / (Math.hypot(qx, qy, qz) || 1);
        qx *= m;
        qy *= m;
        qz *= m;
        wr[0] = hx + qx * 0.082;
        wr[1] = hy + qy * 0.082;
        wr[2] = hz + qz * 0.082;
        this.limb(bu, bf, S, wr, 0.275, 0.245, pX, pY, pZ, -1, FOLD);
      }
      const H = R[bh];
      t = qx * ax + qy * ay + qz * az;
      let zx = qx - ax * t,
        zy = qy - ay * t,
        zz = qz - az * t;
      const m = 1 / (Math.hypot(zx, zy, zz) || 1);
      zx *= m;
      zy *= m;
      zz *= m;
      H[3] = ax;
      H[4] = ay;
      H[5] = az;
      H[6] = zx;
      H[7] = zy;
      H[8] = zz;
      H[0] = ay * zz - az * zy;
      H[1] = az * zx - ax * zz;
      H[2] = ax * zy - ay * zx;
      T[bh * 3] = hx;
      T[bh * 3 + 1] = hy;
      T[bh * 3 + 2] = hz;
    };
    arm(-1, s0, B.uaR, B.faR, B.haR, gx, gy, gz, W[3], W[4], W[5], w0, 0);
    let lx = lerp(p[21], gx + W[3] * lo, lm),
      ly = lerp(p[22], gy + W[4] * lo, lm),
      lz = lerp(p[23], gz + W[5] * lo, lm);
    {
      const dx = s1[0] - lx,
        dy = s1[1] - ly,
        dz = s1[2] - lz,
        d = Math.hypot(dx, dy, dz),
        m = d - 0.575;
      if (m > 0) {
        lx += (dx / d) * m;
        ly += (dy / d) * m;
        lz += (dz / d) * m;
      }
    }
    const ax = lerp(this.la ? this.la[0] : C[3], W[3], lm),
      ay = lerp(this.la ? this.la[1] : C[4], W[4], lm),
      az = lerp(this.la ? this.la[2] : C[5], W[5], lm);
    const al = 1 / (Math.hypot(ax, ay, az) || 1);
    arm(1, s1, B.uaL, B.faL, B.haL, lx, ly, lz, ax * al, ay * al, az * al, w1, 1 - lm);
    // 脚
    const leg = (sg: number, i: number, bt: number, bs: number, bf: number, o: P3): number => {
      const fw = p[i + 3],
        F = R[bf],
        sx = p[i],
        sy = p[i + 1],
        sz = p[i + 2],
        cw = Math.cos(fw),
        sw = Math.sin(fw),
        k = 0.1,
        a = s0;
      let fp = p[i + 4];
      const H = R[B.hip];
      o[0] = T[0] + H[0] * sg * 0.098 - H[3] * 0.03;
      o[1] = T[1] + H[1] * sg * 0.098 - H[4] * 0.03;
      o[2] = T[2] + H[2] * sg * 0.098 - H[5] * 0.03;
      for (let n = 0; n < 4; n++) {
        euler(F, fw, fp, 0);
        const ax = F[3] * 0.08 - F[6] * k + sw * k,
          ay = F[4] * 0.08 - F[7] * k,
          az = F[5] * 0.08 - F[8] * k + cw * k;
        a[0] = sx + ax;
        a[1] = Math.max(sy + ay, 0.06);
        a[2] = sz + az;
        this.limb(
          bt,
          bs,
          o,
          a,
          0.415,
          0.405,
          sw * 0.75 + H[6] * 0.5 + H[0] * sg * 0.22,
          0.12,
          cw * 0.75 + H[8] * 0.5 + H[2] * sg * 0.22,
          1
        );
        const U = R[bs],
          up = U[3] * F[6] + U[4] * F[7] + U[5] * F[8];
        if (up <= HEEL + 0.01) break;
        fp += (Math.asin(Math.min(up, 1)) - Math.asin(HEEL)) * 1.15; // 足首が曲がりきったら、かかとが上がる
      }
      T[bf * 3] = a[0];
      T[bf * 3 + 1] = a[1];
      T[bf * 3 + 2] = a[2];
      const Q = R[bt],
        fx = -(Q[3] * H[6] + Q[4] * H[7] + Q[5] * H[8]),
        fy = Q[3] * H[3] + Q[4] * H[4] + Q[5] * H[5];
      return Math.atan2(fx, fy);
    };
    const fr = leg(-1, 24, B.thR, B.shR, B.ftR, s1),
      fl = leg(1, 29, B.thL, B.shL, B.ftL, s1);
    // 袖・草摺・旗・鞘
    const ab = (sg: number, bu: number) => {
      const U = R[bu],
        dx = -(U[3] * C[0] + U[4] * C[1] + U[5] * C[2]) * sg,
        dy = U[3] * C[3] + U[4] * C[4] + U[5] * C[5],
        dz = -(U[3] * C[6] + U[4] * C[7] + U[5] * C[8]);
      this.ab = clamp(Math.atan2(Math.max(dx, 0), Math.max(dy, 0.12)), 0, 1.5);
      this.fx = clamp(Math.atan2(dz, Math.max(dy, 0.3)), -0.7, 1.3);
    };
    ab(-1, B.uaR);
    mul(R[B.sdR], C, euler(t0, 0, -this.fx * 0.5 + sec.sRx, -(this.ab * 0.82 + 0.06 + sec.sR)));
    this.child(B.sdR, B.chest, -0.175, 0.25, -0.005);
    ab(1, B.uaL);
    mul(R[B.sdL], C, euler(t0, 0, -this.fx * 0.5 + sec.sLx, this.ab * 0.82 + 0.06 + sec.sL));
    this.child(B.sdL, B.chest, 0.175, 0.25, -0.005);
    const H = R[B.hip],
      ks = (b: number, x: number, z: number, pit: number, rol: number) => {
        mul(R[b], H, euler(t0, 0, pit, rol));
        this.child(b, B.hip, x, 0.055, z);
      };
    ks(B.kFR, -0.08, 0.1, -clamp(fr * 0.82, -0.05, 1.35) - sec.kF, -0.05 - sec.kS);
    ks(B.kFL, 0.08, 0.1, -clamp(fl * 0.82, -0.05, 1.35) - sec.kF, 0.05 - sec.kS);
    ks(B.kBR, -0.08, -0.1, clamp(-fr * 0.75, 0, 0.9) + sec.kB, -0.05 - sec.kS);
    ks(B.kBL, 0.08, -0.1, clamp(-fl * 0.75, 0, 0.9) + sec.kB, 0.05 - sec.kS);
    mul(R[B.flag], C, euler(t0, 0, -p[7] * 0.55 + sec.fp, -p[8] * 0.5 + sec.fr));
    this.child(B.flag, B.chest, 0, 0.15, -0.17);
    for (let i = 0; i < 9; i++) R[B.saya][i] = H[i];
    this.child(B.saya, B.hip, 0.17, 0.05, 0.02);
    return this;
  }
  // GPU へ渡す 3行×骨数（基本姿勢の関節を引いたもの）
  pack(out: Float32Array = this.out, off = 0): Float32Array {
    const { R, T } = this;
    for (let b = 0; b < NB; b++) {
      const m = R[b],
        j = J[b],
        k = b * 3,
        o = off + b * 12;
      for (let r = 0; r < 3; r++) {
        out[o + r * 4] = m[r];
        out[o + r * 4 + 1] = m[3 + r];
        out[o + r * 4 + 2] = m[6 + r];
        out[o + r * 4 + 3] = T[k + r] - (m[r] * j[0] + m[3 + r] * j[1] + m[6 + r] * j[2]);
      }
    }
    return out;
  }
}
