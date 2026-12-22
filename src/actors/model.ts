// 甲冑武者・足軽・得物の形状生成。骨は2本までの重み、色は「素材番号」で持ち、配色は隊ごとの表から引く
import * as THREE from 'three';
import { clamp, lerp, smooth, rng, TAU, PI, type Rng } from '../core/math';

// 骨番号
export const B = {
  hip: 0,
  spine: 1,
  chest: 2,
  head: 3,
  uaR: 4,
  faR: 5,
  haR: 6,
  uaL: 7,
  faL: 8,
  haL: 9,
  thR: 10,
  shR: 11,
  ftR: 12,
  thL: 13,
  shL: 14,
  ftL: 15,
  wp: 16,
  sdR: 17,
  sdL: 18,
  kFR: 19,
  kFL: 20,
  kBR: 21,
  kBL: 22,
  flag: 23,
  saya: 24
};
export const NB = 25;
// 基本姿勢の関節（正面 +Z、本人の右手側が -X）
export const J: number[][] = [];
J[B.hip] = [0, 0.93, 0];
J[B.spine] = [0, 1.03, 0];
J[B.chest] = [0, 1.18, 0];
J[B.head] = [0, 1.455, 0.014];
J[B.uaR] = [-0.2, 1.4, -0.005];
J[B.faR] = [-0.2, 1.125, -0.005];
J[B.haR] = [-0.2, 0.88, -0.005];
J[B.uaL] = [0.2, 1.4, -0.005];
J[B.faL] = [0.2, 1.125, -0.005];
J[B.haL] = [0.2, 0.88, -0.005];
J[B.thR] = [-0.098, 0.9, 0];
J[B.shR] = [-0.098, 0.485, 0];
J[B.ftR] = [-0.098, 0.08, 0];
J[B.thL] = [0.098, 0.9, 0];
J[B.shL] = [0.098, 0.485, 0];
J[B.ftL] = [0.098, 0.08, 0];
J[B.wp] = [0, 0, 0]; // 得物は握りを原点に +Y が切先、+Z が刃
J[B.sdR] = [-0.175, 1.43, -0.005];
J[B.sdL] = [0.175, 1.43, -0.005];
J[B.kFR] = [-0.08, 0.985, 0.1];
J[B.kFL] = [0.08, 0.985, 0.1];
J[B.kBR] = [-0.08, 0.985, -0.1];
J[B.kBL] = [0.08, 0.985, -0.1];
J[B.flag] = [0, 1.33, -0.17];
J[B.saya] = [0.17, 0.98, 0.02];
export const LEN = { ua: 0.275, fa: 0.245, th: 0.415, sh: 0.405, foot: 0.08 };

// 素材番号
export const M = {
  plate: 0,
  hakama: 1,
  sleeve: 2,
  mail: 3,
  gold: 4,
  steel: 5,
  leather: 6,
  skin: 7,
  cord: 8,
  mask: 9,
  straw: 10,
  wood: 11,
  flag: 12,
  helm: 13,
  crest: 14,
  wrap: 15,
  mon: 16,
  oke: 17,
  hair: 18,
  stock: 19,
  haori: 20
};

export interface P3 {
  x: number;
  y: number;
  z: number;
}
type Bind = readonly [number, number, number];
type Weight = (x: number, y: number, z: number) => Bind;
interface SurfOpt {
  mat?: number;
  bone?: number;
  closed?: boolean;
  flip?: boolean;
  us?: number;
  vs?: number;
  double?: boolean;
  wf?: Weight | null;
  u0?: number;
}
interface PartOpt {
  mat: number;
  bone: number;
  wf?: Weight;
  us?: number;
  vs?: number;
}
type V3 = [number, number, number];

export class Geo {
  p: number[] = [];
  n: number[] = [];
  t: number[] = [];
  m: number[] = [];
  b: number[] = [];
  i: number[] = [];
  xf: THREE.Matrix4 | null = null;
  get count(): number {
    return this.p.length / 3;
  }
  // パラメトリック曲面。f(u,v,o) が o.x/y/z を書く。w は骨の割り当て
  surf(
    nu: number,
    nv: number,
    f: (u: number, v: number, o: P3) => void,
    { mat = 0, bone = 0, closed = false, flip = false, us = 1, vs = 1, double = false, wf = null, u0 = 0 }: SurfOpt = {}
  ): number {
    const base = this.count,
      o = { x: 0, y: 0, z: 0 },
      W = nu + 1,
      P = new Float32Array(W * (nv + 1) * 3);
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        f(i / nu, j / nv, o);
        const k = (j * W + i) * 3;
        P[k] = o.x;
        P[k + 1] = o.y;
        P[k + 2] = o.z;
      }
    const Nn = new Float32Array(P.length),
      idx: number[] = [];
    const tri = (a: number, b: number, c: number) => {
      const ax = P[a * 3]!,
        ay = P[a * 3 + 1]!,
        az = P[a * 3 + 2]!,
        bx = P[b * 3]! - ax,
        by = P[b * 3 + 1]! - ay,
        bz = P[b * 3 + 2]! - az,
        cx = P[c * 3]! - ax,
        cy = P[c * 3 + 1]! - ay,
        cz = P[c * 3 + 2]! - az;
      const x = by * cz - bz * cy,
        y = bz * cx - bx * cz,
        z = bx * cy - by * cx;
      if (x * x + y * y + z * z < 1e-16) return;
      for (const q of [a, b, c]) {
        Nn[q * 3]! += x;
        Nn[q * 3 + 1]! += y;
        Nn[q * 3 + 2]! += z;
      }
      idx.push(a, b, c);
    };
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * W + i,
          b = a + 1,
          c = a + W,
          d = c + 1;
        if (flip) {
          tri(a, c, b);
          tri(b, c, d);
        } else {
          tri(a, b, c);
          tri(b, d, c);
        }
      }
    if (closed)
      for (let j = 0; j <= nv; j++) {
        const a = j * W * 3,
          b = (j * W + nu) * 3;
        for (let k = 0; k < 3; k++) {
          const s = Nn[a + k]! + Nn[b + k]!;
          Nn[a + k] = Nn[b + k] = s;
        }
      }
    const put = (sg: number) => {
      const bs = this.count;
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const k = (j * W + i) * 3;
          const l = sg / (Math.hypot(Nn[k]!, Nn[k + 1]!, Nn[k + 2]!) || 1);
          this.vert(
            P[k]!,
            P[k + 1]!,
            P[k + 2]!,
            Nn[k]! * l,
            Nn[k + 1]! * l,
            Nn[k + 2]! * l,
            u0 + (i / nu) * us,
            (j / nv) * vs,
            mat,
            bone,
            wf
          );
        }
      for (let q = 0; q < idx.length; q += 3)
        if (sg > 0) this.i.push(bs + idx[q]!, bs + idx[q + 1]!, bs + idx[q + 2]!);
        else this.i.push(bs + idx[q]!, bs + idx[q + 2]!, bs + idx[q + 1]!);
    };
    put(1);
    if (double) put(-1);
    return base;
  }
  private vert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    mat: number,
    bone: number,
    wf: Weight | null
  ): void {
    let b0 = bone,
      b1 = bone,
      w = 1;
    if (wf) {
      const r = wf(x, y, z);
      b0 = r[0];
      b1 = r[1];
      w = r[2];
    }
    if (this.xf) {
      const q = new THREE.Vector3(x, y, z).applyMatrix4(this.xf),
        w3 = new THREE.Vector3(nx, ny, nz).transformDirection(this.xf);
      x = q.x;
      y = q.y;
      z = q.z;
      nx = w3.x;
      ny = w3.y;
      nz = w3.z;
    }
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.t.push(u, v);
    this.m.push(mat);
    this.b.push(b0, b1, w);
  }
  // 楕円断面を縦に連ねた筒。r=[y,rx,rz,cx,cz]
  tube(
    rings: number[][],
    nu: number,
    {
      mat,
      bone,
      wf,
      us = 1,
      vs = 1,
      mod = null,
      a0 = 0,
      a1 = TAU,
      flip = true,
      sub = 1,
      double = false
    }: PartOpt & {
      mod?: ((a: number, v: number) => number) | null;
      a0?: number;
      a1?: number;
      flip?: boolean;
      sub?: number;
      double?: boolean;
    }
  ): number {
    const closed = Math.abs(a1 - a0 - TAU) < 1e-4,
      n = rings.length - 1;
    return this.surf(
      nu,
      n * sub,
      (u, v, o) => {
        const q = v * n,
          k = Math.min(n - 1, q | 0),
          f = q - k,
          A = rings[Math.max(k - 1, 0)]!,
          C = rings[k]!,
          D = rings[k + 1]!,
          E = rings[Math.min(k + 2, n)]!;
        const cr = (i: number) => {
          const p0 = A[i] ?? 0,
            p1 = C[i] ?? 0,
            p2 = D[i] ?? 0,
            p3 = E[i] ?? 0;
          return sub === 1
            ? lerp(p1, p2, f)
            : 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
        };
        const a = a0 + (a1 - a0) * u,
          r = mod ? mod(a, v) : 1;
        o.x = cr(3) + Math.sin(a) * cr(1) * r;
        o.y = cr(0);
        o.z = cr(4) + Math.cos(a) * cr(2) * r;
      },
      { mat, bone, wf, closed, us, vs, flip, double }
    );
  }
  // 一段の小札板：下端ほど外へ開き、縁を丸める。角度は正面0、+が本人の左
  lame(
    y0: number,
    y1: number,
    r0: readonly [number, number],
    r1: readonly [number, number],
    a0: number,
    a1: number,
    nu: number,
    {
      mat = M.plate,
      bone,
      wf,
      us = 8,
      cx = 0,
      cz = 0,
      lip = 0.006,
      double = false
    }: { mat?: number; bone: number; wf?: Weight; us?: number; cx?: number; cz?: number; lip?: number; double?: boolean }
  ): number {
    const H = [
      [0, 0],
      [0.86, 1],
      [1, 0.55]
    ] as const;
    return this.surf(
      nu,
      2,
      (u, v, o) => {
        const [h, e] = H[Math.round(v * 2)]!,
          a = lerp(a0, a1, u);
        const rx = lerp(r0[0], r1[0], h) + (e > 0.9 ? lip : 0),
          rz = lerp(r0[1], r1[1], h) + (e > 0.9 ? lip : 0);
        o.x = cx + Math.sin(a) * rx;
        o.z = cz + Math.cos(a) * rz;
        o.y = lerp(y0, y1, h);
      },
      { mat, bone, wf, us, flip: true, double }
    );
  }
  // 折れ線に沿う管
  pipe(
    pts: readonly (readonly [number, number, number] | V3 | number[])[],
    rad: number | ((t: number) => number),
    nu: number,
    { mat, bone, wf, us = 1, vs = 1, cap = true }: PartOpt & { cap?: boolean }
  ): void {
    const n = pts.length - 1,
      Nn: THREE.Vector3[] = [],
      Bb: THREE.Vector3[] = [],
      P = pts.map(a => new THREE.Vector3(a[0], a[1], a[2]));
    let up = new THREE.Vector3(0.3, 0.1, 1).normalize();
    for (let i = 0; i <= n; i++) {
      const t = P[Math.min(i + 1, n)]!.clone()
          .sub(P[Math.max(i - 1, 0)]!)
          .normalize(),
        b = t.clone().cross(up).normalize();
      up = b.clone().cross(t).normalize();
      Nn.push(up.clone());
      Bb.push(b);
    }
    const R = typeof rad === 'function' ? rad : () => rad;
    this.surf(
      nu,
      n + (cap ? 2 : 0),
      (u, v, o) => {
        const q = Math.round(v * (n + (cap ? 2 : 0))) - (cap ? 1 : 0),
          k = clamp(q, 0, n),
          r = q < 0 || q > n ? 0 : R(k / n);
        const a = u * TAU,
          c = Math.cos(a) * r,
          s = Math.sin(a) * r;
        const p = P[k]!,
          m = Nn[k]!,
          b = Bb[k]!;
        o.x = p.x + m.x * c + b.x * s;
        o.y = p.y + m.y * c + b.y * s;
        o.z = p.z + m.z * c + b.z * s;
      },
      { mat, bone, wf, closed: true, us, vs, flip: true }
    );
  }
  ball(c: readonly number[], r: readonly number[], nu: number, nv: number, { mat, bone, wf, us = 1, vs = 1 }: PartOpt): void {
    this.surf(
      nu,
      nv,
      (u, v, o) => {
        const a = u * TAU,
          b = (v - 0.5) * PI;
        o.x = c[0]! + Math.sin(a) * Math.cos(b) * r[0]!;
        o.y = c[1]! + Math.sin(b) * r[1]!;
        o.z = c[2]! + Math.cos(a) * Math.cos(b) * r[2]!;
      },
      { mat, bone, wf, closed: true, us, vs }
    );
  }
  // 平面図形を厚みつきで立てる（前立など）。pts は中心線、w(t) は半幅。平面は XY、厚み Z
  blade2d(
    pts: readonly (readonly [number, number])[],
    w: (t: number) => number,
    th: number,
    { mat, bone, z = 0 }: { mat: number; bone: number; z?: number }
  ): void {
    const n = pts.length - 1,
      L: [number, number][] = [],
      R: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = pts[Math.max(i - 1, 0)]!,
        b = pts[Math.min(i + 1, n)]!,
        c = pts[i]!,
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy) || 1,
        h = w(i / n);
      L.push([c[0] - (dy / l) * h, c[1] + (dx / l) * h]);
      R.push([c[0] + (dy / l) * h, c[1] - (dx / l) * h]);
    }
    for (const s of [1, -1])
      this.surf(
        2,
        n,
        (u, v, o) => {
          const k = Math.round(v * n),
            e = Math.round(u * 2);
          const q = (e === 0 ? L[k] : e === 2 ? R[k] : pts[k])!;
          o.x = q[0];
          o.y = q[1];
          o.z = z + s * (e === 1 ? th : th * 0.15);
        },
        { mat, bone, flip: s > 0 }
      );
  }
  box(c: V3, s: V3, { mat, bone, wf }: PartOpt): void {
    const f = (ax: number, bx: number, cx: number, sg: number) =>
      this.surf(
        1,
        1,
        (u, v, o) => {
          const q = [0, 0, 0];
          q[ax] = (u - 0.5) * s[ax]!;
          q[bx] = (v - 0.5) * s[bx]!;
          q[cx] = (sg * s[cx]!) / 2;
          o.x = c[0] + q[0]!;
          o.y = c[1] + q[1]!;
          o.z = c[2] + q[2]!;
        },
        { mat, bone, wf, flip: sg < 0 }
      );
    f(0, 1, 2, 1);
    f(0, 1, 2, -1);
    f(1, 2, 0, 1);
    f(1, 2, 0, -1);
    f(2, 0, 1, 1);
    f(2, 0, 1, -1);
  }
  build(ao: Uint8Array | null = null): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(),
      n = this.count;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    const d = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      d[i * 4] = this.b[i * 3]!;
      d[i * 4 + 1] = this.b[i * 3 + 1]!;
      d[i * 4 + 2] = this.b[i * 3 + 2]!;
      d[i * 4 + 3] = this.m[i]!;
    }
    g.setAttribute('aBone', new THREE.BufferAttribute(d, 4));
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = ao ? ao[i]! : 255;
    g.setAttribute('aAO', new THREE.BufferAttribute(a, 1, true));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    return g;
  }
}

const blend =
  (a: number, b: number, y0: number, y1: number): Weight =>
  (_x, y) => {
    const w = smooth(y1, y0, y);
    return [a, b, 1 - w];
  }; // y0(下)側が b

// ---- 得物（握り原点、+Y 切先、+Z 刃）----
interface WeaponOpt {
  bone?: number;
  hi?: boolean;
}
export function katana(g: Geo, { bone = B.wp, hi = false, len = 0.72 }: WeaponOpt & { len?: number } = {}): void {
  const n = hi ? 18 : 7,
    y0 = 0.075,
    sori = 0.017;
  // 断面：棟・鎬・刃。反りは棟側(-Z)へ
  const prof: [number, number][] = [
    [0, -1],
    [0.62, -0.72],
    [1, -0.1],
    [0, 1],
    [-1, -0.1],
    [-0.62, -0.72],
    [0, -1]
  ];
  g.surf(
    6,
    n,
    (u, v, o) => {
      const q = prof[Math.round(u * 6)]!,
        tip = smooth(0.945, 1, v),
        w = lerp(0.0158, 0.0112, v) * (1 - tip * 0.92),
        th = lerp(0.0038, 0.0026, v) * (1 - tip * 0.8);
      const c = -sori * 4 * (v * 0.62) * (v * 0.62) - 0.002 * v;
      o.x = q[0] * th;
      o.y = y0 + v * len;
      o.z = c + q[1] * w - tip * 0.0105;
    },
    { mat: M.steel, bone, us: 1, vs: 1, flip: false }
  );
  g.box([0, 0.068, 0], [0.0085, 0.02, 0.033], { mat: M.gold, bone }); // はばき
  const s = hi ? 28 : 8; // 鍔（木瓜形）
  const tsb = (yy: number, sg: number) =>
    g.surf(
      s,
      1,
      (u, v, o) => {
        const a = u * TAU,
          r = v * (0.0375 + 0.0022 * Math.cos(a * 4));
        o.x = Math.sin(a) * r * 0.95;
        o.z = Math.cos(a) * r;
        o.y = yy;
      },
      { mat: M.mail, bone, closed: true, flip: sg > 0 }
    );
  tsb(0.0585, 1);
  tsb(0.0535, -1);
  g.surf(
    s,
    1,
    (u, v, o) => {
      const a = u * TAU,
        r = 0.0375 + 0.0022 * Math.cos(a * 4) + 0.0008;
      o.x = Math.sin(a) * r * 0.95;
      o.z = Math.cos(a) * r;
      o.y = lerp(0.0535, 0.0585, v);
    },
    { mat: M.gold, bone, closed: true }
  );
  g.tube(
    [
      [0.0525, 0.0135, 0.0188],
      [0.04, 0.0135, 0.0188]
    ],
    hi ? 14 : 6,
    { mat: M.gold, bone }
  ); // 縁
  g.tube(
    [
      [0.04, 0.0128, 0.0178],
      [-0.03, 0.0118, 0.0162],
      [-0.11, 0.0116, 0.016],
      [-0.19, 0.0126, 0.0172]
    ],
    hi ? 14 : 6,
    { mat: M.wrap, bone, us: 2, vs: 7, sub: hi ? 4 : 1 }
  );
  g.tube(
    [
      [-0.19, 0.0135, 0.0182],
      [-0.202, 0.013, 0.0176],
      [-0.207, 0.001, 0.001]
    ],
    hi ? 14 : 6,
    { mat: M.gold, bone }
  );
}
export function yari(
  g: Geo,
  { bone = B.wp, len = 2.7, back = 1.05, hi = false, cross = false }: WeaponOpt & { len?: number; back?: number; cross?: boolean } = {}
): void {
  const top = len - back,
    n = hi ? 8 : 5;
  g.tube(
    [
      [top, 0.0125, 0.0125],
      [top * 0.5, 0.0135, 0.0135],
      [0, 0.0145, 0.0145],
      [-back, 0.015, 0.015]
    ],
    n,
    { mat: M.wood, bone, vs: 6 }
  );
  g.tube(
    [
      [top + 0.02, 0.0165, 0.0165],
      [top - 0.1, 0.0165, 0.0165]
    ],
    n,
    { mat: M.gold, bone }
  );
  g.tube(
    [
      [-back + 0.03, 0.018, 0.018],
      [-back - 0.05, 0.006, 0.006]
    ],
    n,
    { mat: M.mail, bone }
  );
  const bl = (dx: number, dy: number, L: number, w: number) => {
    const px = dy,
      py = -dx;
    g.surf(
      4,
      4,
      (u, v, o) => {
        const k = Math.round(u * 4),
          t = v,
          ww = w * (t < 0.15 ? lerp(0.55, 1, t / 0.15) : 1 - ((t - 0.15) / 0.85) ** 1.7),
          a = [0, 1, 0, -1, 0][k]!,
          b = [1, 0, -1, 0, 1][k]!,
          s = L * t;
        o.x = a * ww * 0.32;
        o.z = dx * s + b * ww * px;
        o.y = top + 0.015 + dy * s + b * ww * py;
        if (dx) {
          o.z = dx * s;
          o.y = top + 0.05 + b * ww;
        }
      },
      { mat: M.steel, bone, us: 1, vs: 1 }
    );
  };
  bl(0, 1, 0.27, 0.0165);
  if (cross) {
    bl(1, 0, 0.13, 0.013);
    bl(-1, 0, 0.13, 0.013);
  }
}
/** 笹の葉の形をした大身の槍（蜻蛉切の形。刃長およそ44cm） */
export function sasaho(g: Geo, { bone = B.wp, hi = false }: WeaponOpt = {}): void {
  const top = 1.2,
    back = 0.95,
    n = hi ? 10 : 5;
  g.tube(
    [
      [top, 0.0145, 0.0145],
      [0, 0.0155, 0.0155],
      [-back, 0.0155, 0.0155]
    ],
    n,
    { mat: M.wood, bone, vs: 6 }
  );
  g.tube(
    [
      [top + 0.03, 0.0185, 0.0185],
      [top - 0.14, 0.0185, 0.0185]
    ],
    n,
    { mat: M.gold, bone }
  );
  g.tube(
    [
      [-back + 0.05, 0.019, 0.019],
      [-back - 0.06, 0.008, 0.008]
    ],
    n,
    { mat: M.mail, bone }
  );
  g.surf(
    4,
    hi ? 14 : 5,
    (u, v, o) => {
      const k = Math.round(u * 4),
        a = [0, 1, 0, -1, 0][k]!,
        b = [1, 0, -1, 0, 1][k]!,
        w = v < 0.12 ? lerp(0.008, 0.0105, v / 0.12) : lerp(0.0105, 0.031, smooth(0.12, 0.52, v)) * (1 - smooth(0.5, 1, v) ** 1.35 * 0.985);
      o.x = a * w * 0.26;
      o.z = b * w;
      o.y = top + 0.02 + v * 0.44;
    },
    { mat: M.steel, bone }
  );
}
export function naginata(g: Geo, { bone = B.wp, hi = false }: WeaponOpt = {}): void {
  const top = 1.05,
    back = 0.85,
    n = hi ? 10 : 5;
  g.tube(
    [
      [top, 0.014, 0.017],
      [0, 0.0155, 0.019],
      [-back, 0.0155, 0.019]
    ],
    n,
    { mat: M.wood, bone, vs: 5 }
  );
  g.tube(
    [
      [top + 0.03, 0.018, 0.021],
      [top - 0.16, 0.018, 0.021]
    ],
    n,
    { mat: M.gold, bone }
  );
  g.tube(
    [
      [-back + 0.05, 0.019, 0.022],
      [-back - 0.06, 0.008, 0.01]
    ],
    n,
    { mat: M.mail, bone }
  );
  const prof: [number, number][] = [
    [0, -1],
    [0.7, -0.6],
    [1, 0],
    [0, 1],
    [-1, 0],
    [-0.7, -0.6],
    [0, -1]
  ];
  g.surf(
    6,
    hi ? 12 : 5,
    (u, v, o) => {
      const q = prof[Math.round(u * 6)]!,
        w = lerp(0.018, 0.031, smooth(0.1, 0.75, v)) * (1 - smooth(0.82, 1, v) * 0.95),
        c = -0.12 * v * v;
      o.x = q[0] * 0.0045 * (1 - v * 0.5);
      o.y = top + 0.03 + v * 0.56;
      o.z = c + q[1] * w;
    },
    { mat: M.steel, bone }
  );
}
export function teppo(g: Geo, { bone = B.wp, hi = false }: WeaponOpt = {}): void {
  const n = hi ? 8 : 5;
  g.tube(
    [
      [1.0, 0.0135, 0.0135, 0, 0.012],
      [0.98, 0.016, 0.016, 0, 0.012],
      [0.95, 0.0125, 0.0125, 0, 0.012],
      [0.05, 0.0165, 0.0165, 0, 0.012]
    ],
    n,
    { mat: M.mail, bone }
  );
  g.tube(
    [
      [0.9, 0.015, 0.013, 0, -0.006],
      [0.1, 0.02, 0.018, 0, -0.012],
      [-0.02, 0.021, 0.024, 0, -0.018],
      [-0.16, 0.017, 0.026, 0, -0.05],
      [-0.27, 0.018, 0.034, 0, -0.075],
      [-0.285, 0.004, 0.01, 0, -0.075]
    ],
    n,
    { mat: M.wood, bone, vs: 3 }
  );
  g.box([0.022, 0.0, 0.0], [0.006, 0.13, 0.024], { mat: M.gold, bone });
  g.pipe(
    [
      [0.026, -0.05, 0.004],
      [0.027, -0.05, 0.045],
      [0.026, -0.025, 0.075]
    ],
    0.0035,
    4,
    { mat: M.gold, bone }
  );
}
/** 手元で見る火縄銃。動く部品は別の骨に載せ、機関の動きをそのまま見せる */
export const GUN = { body: 16, hammer: 0, lid: 1, rod: 2, trigger: 3, tube: 4, flask: 5 } as const;
/** 部品の回転軸（銃の座標。+Y 銃口、+Z 上、+X 射手の右） */
export const GUN_PIVOT = {
  hammer: [0.0275, -0.052, 0.002],
  lid: [0.0305, 0.0345, 0.012],
  trigger: [0, -0.075, -0.03],
  pan: [0.0265, 0.019, 0.0165],
  muzzle: [0, 0.985, 0.012],
  rod: [0, 0.512, -0.0215],
  bore: [0, 0.985, 0.012],
  seat: [0, 0.06, 0.012]
} as const;
/** かるかの長さ */
export const ROD_LEN = 0.93;
/** 手の中での銃の高さ。指が照準の線にかからないよう、握りの軸より上に載せる */
export const GUN_LIFT = 0.03;
export function teppoView(g: Geo): void {
  const b = GUN.body,
    oct = 8;
  // 銃身：八角、銃口に柑子（ふくらみ）
  g.tube(
    [
      [0.985, 0.0066, 0.0066, 0, 0.012],
      [0.985, 0.0185, 0.0185, 0, 0.012],
      [0.965, 0.0195, 0.0195, 0, 0.012],
      [0.945, 0.0165, 0.0165, 0, 0.012],
      [0.93, 0.0145, 0.0145, 0, 0.012],
      [0.5, 0.0158, 0.0158, 0, 0.012],
      [0.03, 0.0188, 0.0188, 0, 0.012],
      [-0.022, 0.0192, 0.0192, 0, 0.012],
      [-0.03, 0.012, 0.012, 0, 0.012]
    ],
    oct,
    { mat: M.mail, bone: b, us: 0.6, vs: 2 }
  );
  g.tube(
    [
      [0.984, 0.0064, 0.0064, 0, 0.012],
      [0.9, 0.0062, 0.0062, 0, 0.012]
    ],
    10,
    { mat: M.leather, bone: b, flip: true }
  ); // 銃腔
  g.box([0, 0.925, 0.0315], [0.004, 0.022, 0.009], { mat: M.gold, bone: b });
  g.box([-0.0075, 0.215, 0.0345], [0.006, 0.016, 0.009], { mat: M.gold, bone: b });
  g.box([0.0075, 0.215, 0.0345], [0.006, 0.016, 0.009], { mat: M.gold, bone: b }); // 先目当・前目当
  // 台木：銃身を抱く前床から、頬に当てる台株まで
  g.tube(
    [
      [0.945, 0.0165, 0.0105, 0, -0.004],
      [0.9, 0.0205, 0.0165, 0, -0.0065],
      [0.5, 0.0215, 0.0185, 0, -0.008],
      [0.15, 0.0235, 0.0215, 0, -0.01],
      [0.0, 0.0245, 0.0255, 0, -0.0135],
      [-0.05, 0.0235, 0.027, 0, -0.019],
      [-0.1, 0.0205, 0.0265, 0, -0.03],
      [-0.16, 0.0195, 0.0265, 0, -0.046],
      [-0.215, 0.0205, 0.031, 0, -0.062],
      [-0.255, 0.0215, 0.0365, 0, -0.073],
      [-0.283, 0.0215, 0.0375, 0, -0.078],
      [-0.288, 0.003, 0.006, 0, -0.078]
    ],
    18,
    { mat: M.stock, bone: b, us: 1, vs: 1.4, sub: 3 }
  );
  for (const y of [0.86, 0.52, 0.2])
    g.tube(
      [
        [y + 0.009, 0.0232, 0.0232, 0, 0.0045],
        [y - 0.009, 0.0236, 0.0236, 0, 0.0045]
      ],
      14,
      { mat: M.gold, bone: b }
    ); // 胴金
  // 機関部：地板・弾金・火皿・用心金
  g.box([0.0245, -0.018, -0.004], [0.0045, 0.162, 0.026], { mat: M.gold, bone: b });
  g.pipe(
    [
      [0.0282, 0.06, -0.0125],
      [0.0295, 0.02, -0.0085],
      [0.0302, -0.02, -0.0065],
      [0.0292, -0.05, -0.004]
    ],
    0.0028,
    6,
    { mat: M.gold, bone: b }
  );
  for (const y of [0.052, -0.088]) g.ball([0.0272, y, -0.004], [0.0018, 0.0052, 0.0052], 10, 5, { mat: M.gold, bone: b });
  g.box([0.0265, 0.019, 0.0115], [0.0125, 0.021, 0.0065], { mat: M.gold, bone: b });
  g.tube(
    [
      [0.0245, 0.0052, 0.0052, 0.0265, 0.0152],
      [0.0135, 0.0052, 0.0052, 0.0265, 0.0152]
    ],
    8,
    { mat: M.leather, bone: b }
  );
  g.box([0.0205, 0.0085, 0.021], [0.0045, 0.003, 0.02], { mat: M.gold, bone: b }); // 雨覆い
  g.pipe(
    [
      [0, -0.03, -0.035],
      [0, -0.045, -0.052],
      [0, -0.085, -0.056],
      [0, -0.118, -0.05],
      [0, -0.128, -0.04]
    ],
    0.0022,
    6,
    { mat: M.gold, bone: b }
  );
  // 火挟みと火縄の先
  const [hx, hy, hz] = GUN_PIVOT.hammer,
    H = GUN.hammer;
  g.ball([hx, hy, hz], [0.0035, 0.0075, 0.0075], 12, 6, { mat: M.gold, bone: H });
  g.pipe(
    [
      [hx, hy, hz],
      [hx, hy - 0.006, hz + 0.024],
      [hx - 0.0005, hy + 0.001, hz + 0.048],
      [hx - 0.001, hy + 0.012, hz + 0.0665]
    ],
    0.0034,
    7,
    { mat: M.gold, bone: H }
  );
  for (const s of [-1, 1]) g.box([hx - 0.001 + s * 0.0042, hy + 0.0165, hz + 0.0725], [0.0016, 0.0125, 0.016], { mat: M.gold, bone: H });
  g.pipe(
    [
      [hx - 0.001, hy + 0.032, hz + 0.0695],
      [hx - 0.001, hy + 0.012, hz + 0.0735],
      [hx + 0.003, hy - 0.008, hz + 0.068],
      [hx + 0.007, hy - 0.022, hz + 0.036],
      [hx + 0.006, hy - 0.03, hz + 0.004],
      [hx + 0.003, hy - 0.04, hz - 0.022]
    ],
    0.0025,
    8,
    { mat: M.straw, bone: H }
  );
  g.ball([hx - 0.001, hy + 0.0345, hz + 0.069], [0.0044, 0.005, 0.0044], 10, 6, { mat: M.steel, bone: H });
  // 火蓋・引き金・かるか・早合・口薬入れ
  const [lx, ly, lz] = GUN_PIVOT.lid;
  g.box([0.0265, 0.0195, lz + 0.0062], [0.0135, 0.0235, 0.0024], { mat: M.gold, bone: GUN.lid });
  g.ball([lx, ly, lz + 0.0062], [0.0038, 0.0038, 0.0036], 8, 5, { mat: M.gold, bone: GUN.lid });
  g.ball([0.0345, 0.013, lz + 0.0072], [0.0026, 0.0026, 0.003], 7, 4, { mat: M.gold, bone: GUN.lid });
  g.pipe(
    [
      [0, -0.075, -0.026],
      [0, -0.078, -0.036],
      [0, -0.0735, -0.046],
      [0, -0.071, -0.0475]
    ],
    0.0024,
    6,
    { mat: M.gold, bone: GUN.trigger }
  );
  g.tube(
    [
      [0.465, 0.0034, 0.0034],
      [0.458, 0.0056, 0.0056],
      [-0.458, 0.0046, 0.0046],
      [-0.465, 0.002, 0.002]
    ],
    8,
    { mat: M.wood, bone: GUN.rod, vs: 5 }
  );
  g.tube(
    [
      [0.046, 0.0088, 0.0088],
      [0.044, 0.0104, 0.0104],
      [-0.044, 0.0104, 0.0104],
      [-0.046, 0.001, 0.001]
    ],
    12,
    { mat: M.straw, bone: GUN.tube, vs: 1 }
  );
  g.tube(
    [
      [0.0465, 0.0112, 0.0112],
      [0.034, 0.0112, 0.0112]
    ],
    12,
    { mat: M.cord, bone: GUN.tube }
  );
  g.tube(
    [
      [0.05, 0.0022, 0.0022],
      [0.034, 0.0036, 0.0036],
      [0.026, 0.0062, 0.0062],
      [0.012, 0.0135, 0.0135],
      [-0.004, 0.0178, 0.0178],
      [-0.022, 0.0168, 0.0168],
      [-0.036, 0.0095, 0.0095],
      [-0.04, 0.001, 0.001]
    ],
    14,
    { mat: M.helm, bone: GUN.flask, us: 2, sub: 2 }
  );
}

// ---- 身体 ----
export type Kind = 'samurai' | 'ashigaru';
export type Crest = 'kuwagata' | 'mitsu' | 'tensho' | 'suigyu' | 'katabami' | 'kazuno' | 'shida' | 'none';
/** 兜の鉢：筋・桃形・大黒頭巾形・阿古陀形 */
export type Bowl = 'suji' | 'momo' | 'zukin' | 'akoda';
export type Weapon = 'katana' | 'yari' | 'suyari' | 'sasaho' | 'jumonji' | 'naginata' | 'teppo' | 'none';
export interface WarriorOpt {
  hi?: boolean;
  crest?: Crest;
  weapon?: Weapon;
  flag?: boolean;
  sode?: boolean;
  saya?: boolean;
  shaft?: number;
  hair?: boolean;
  head?: boolean;
  arms?: boolean;
  bowl?: Bowl;
  /** 胴：小札を重ねた胴か、板をはいだ滑らかな胴か */ dou?: 'kozane' | 'oke';
  /** 胴の斜めの綴じ */ stitch?: boolean;
  /** 胴と袖に散らす紋の数 */ mons?: 0 | 1 | 2;
  /** 肩から掛ける大数珠 */ juzu?: boolean;
  /** 陣羽織 */ haori?: boolean;
}
type Full = Required<Omit<WarriorOpt, 'shaft'>> & { shaft?: number };
export function warrior(kind: Kind = 'samurai', opt: WarriorOpt = {}): Geo {
  const o: Full = {
      hi: true,
      crest: 'kuwagata',
      weapon: 'katana',
      flag: kind !== 'samurai',
      sode: true,
      saya: true,
      hair: false,
      head: true,
      arms: true,
      bowl: 'suji',
      dou: 'kozane',
      stitch: false,
      mons: 0,
      juzu: false,
      haori: false,
      ...opt
    },
    hi = o.hi,
    g = new Geo(),
    sam = kind === 'samurai',
    r = rng(12);
  // 草摺まわりの骨割り
  const kus = (a: number) => {
    const f = Math.cos(a) > -0.05,
      l = Math.sin(a) > 0;
    return f ? (l ? B.kFL : B.kFR) : l ? B.kBL : B.kBR;
  };
  // 胴
  const doN = hi ? 22 : 9,
    trunk: Weight = (_x, y) => [B.chest, B.spine, smooth(1.0, 1.24, y)];
  if (sam) {
    const T = [
      [1.392, 0.158, 0.116],
      [1.34, 0.184, 0.143],
      [1.288, 0.193, 0.155],
      [1.232, 0.192, 0.158],
      [1.176, 0.184, 0.151],
      [1.12, 0.173, 0.141],
      [1.065, 0.161, 0.13],
      [1.01, 0.153, 0.122],
      [0.965, 0.156, 0.124]
    ];
    const step = hi ? 1 : 4;
    const R = (y: number): [number, number] => {
        let k = 0;
        while (k < T.length - 2 && y < T[k + 1]![0]!) k++;
        const A = T[k]!,
          C = T[k + 1]!,
          t = clamp((A[0]! - y) / (A[0]! - C[0]!));
        return [lerp(A[1]!, C[1]!, t), lerp(A[2]!, C[2]!, t)];
      },
      on = (a: number, y: number, off: number): V3 => {
        const [x, z] = R(y);
        return [Math.sin(a) * (x + off), y, Math.cos(a) * (z + off)];
      };
    if (o.dou === 'oke') {
      g.tube(
        T.map(a => [a[0]!, a[1]! + 0.003, a[2]! + 0.003]),
        hi ? 26 : 9,
        { mat: M.oke, bone: B.chest, us: 6, vs: 1, sub: hi ? 2 : 1, wf: trunk }
      );
      if (hi) {
        for (const y of [1.386, 0.972])
          g.pipe(
            Array.from({ length: 27 }, (_, i) => on((i / 26) * TAU, y, 0.005)),
            0.0042,
            5,
            { mat: M.gold, bone: B.chest, wf: trunk, cap: false }
          );
        if (!o.stitch)
          for (const a of [-1.02, 1.02, -2.4, 2.4])
            g.pipe(
              Array.from({ length: 7 }, (_, i) => on(a, lerp(1.37, 0.985, i / 6), 0.0035)),
              0.0032,
              4,
              { mat: M.helm, bone: B.chest, wf: trunk }
            );
      }
      if (hi && o.stitch)
        for (let k = 0; k < 9; k++) {
          const a0 = (k / 9) * TAU + 0.2;
          g.pipe(
            Array.from({ length: 9 }, (_, i) => on(a0 + (i / 8) * 0.62, lerp(1.0, 1.36, i / 8), 0.0045)),
            0.0034,
            4,
            { mat: M.cord, bone: B.chest, wf: trunk }
          );
        }
    } else
      for (let k = 0; k < T.length - 1; k += step) {
        const A = T[k]!,
          C = T[Math.min(k + step, T.length - 1)]!;
        g.lame(A[0]! + 0.004, C[0]!, [A[1]!, A[2]!], [C[1]! + (hi ? 0.004 : 0), C[2]! + (hi ? 0.004 : 0)], -PI, PI, doN, {
          bone: B.chest,
          us: 26,
          wf: trunk
        });
      }
    if (hi && o.mons) {
      const mon = (a: number, y: number, s: number) =>
        g.surf(
          5,
          5,
          (u, v, p) => {
            const yy = y + (v - 0.5) * s,
              [rx] = R(yy),
              q = on(a + ((u - 0.5) * s) / rx, yy, 0.0095);
            p.x = q[0];
            p.y = q[1];
            p.z = q[2];
          },
          { mat: M.mon, bone: B.chest, wf: trunk, flip: false }
        );
      mon(0, 1.27, 0.15);
      if (o.mons > 1)
        for (const [a, y, s] of [
          [0.62, 1.2, 0.085],
          [-0.62, 1.2, 0.085],
          [0.34, 1.08, 0.075],
          [-0.34, 1.08, 0.075],
          [1.25, 1.1, 0.08],
          [-1.25, 1.1, 0.08],
          [PI, 1.26, 0.14],
          [2.5, 1.12, 0.08],
          [-2.5, 1.12, 0.08]
        ] as const)
          mon(a, y, s);
    }
    if (o.juzu) {
      const n = hi ? 40 : 14;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU,
          big = k === Math.round(n * 0.8),
          x0 = Math.sin(a),
          y = 1.232 + 0.25 * x0,
          yy = clamp(y, 0.985, 1.39),
          [rx, rz] = R(yy),
          up = smooth(1.36, 1.48, y),
          r = big ? 0.024 : 0.0172,
          off = r + 0.012 - up * 0.02;
        g.ball([x0 * (rx + off), y + up * 0.012, Math.cos(a) * (rz + off) * (1 - up * 0.1)], [r, r * 0.82, r], hi ? 8 : 4, hi ? 5 : 3, {
          mat: M.gold,
          bone: B.chest,
          wf: trunk
        });
      }
    }
    if (o.haori) {
      // 袖なしの陣羽織。前は開けて着る
      const H = [
          [1.435, 0.15, 0.112],
          [1.38, 0.188, 0.15],
          [1.29, 0.206, 0.176],
          [1.17, 0.203, 0.176],
          [1.04, 0.19, 0.168],
          [0.93, 0.218, 0.2],
          [0.8, 0.262, 0.248],
          [0.68, 0.3, 0.292]
        ],
        n = H.length - 1,
        A0 = 0.5;
      g.surf(
        hi ? 24 : 9,
        hi ? 14 : 5,
        (u, v, p) => {
          const q = v * n,
            k = Math.min(n - 1, q | 0),
            f = q - k,
            A = H[k]!,
            C = H[k + 1]!,
            a = lerp(A0 + v * 0.12, TAU - A0 - v * 0.12, u),
            fold = 1 + 0.035 * Math.sin(a * 9 + v * 2) * smooth(0.35, 1, v);
          p.x = Math.sin(a) * lerp(A[1]!, C[1]!, f) * fold;
          p.y = lerp(A[0]!, C[0]!, f);
          p.z = Math.cos(a) * lerp(A[2]!, C[2]!, f) * fold;
        },
        {
          mat: M.haori,
          bone: B.chest,
          us: 5,
          vs: 4,
          double: true,
          flip: true,
          wf: (x, y, z) =>
            y > 1.02
              ? [B.chest, B.spine, smooth(1.0, 1.24, y)]
              : [B.hip, z > 0.03 ? (x > 0 ? B.kFL : B.kFR) : x > 0 ? B.kBL : B.kBR, smooth(0.72, 1.0, y)]
        }
      );
      for (const s of [-1, 1])
        g.surf(
          hi ? 6 : 2,
          hi ? 6 : 2,
          (u, v, p) => {
            const q = (v - 0.5) * 2,
              t = u;
            p.x = s * lerp(0.07, 0.285, t);
            p.y = 1.475 - t * 0.018 - t * t * 0.03 - q * q * (0.045 + t * 0.02);
            p.z = -0.005 + q * lerp(0.115, 0.128, t);
          },
          { mat: M.haori, bone: s < 0 ? B.sdR : B.sdL, us: 1.4, vs: 1.4, double: true, flip: s > 0 }
        );
      if (hi)
        for (const s of [-1, 1])
          g.pipe(
            Array.from({ length: 9 }, (_, i): V3 => {
              const v = i / 8,
                q = v * n,
                k = Math.min(n - 1, q | 0),
                f = q - k,
                a = s * (A0 + v * 0.12);
              return [
                Math.sin(a) * lerp(H[k]![1]!, H[k + 1]![1]!, f),
                lerp(H[k]![0]!, H[k + 1]![0]!, f),
                Math.cos(a) * lerp(H[k]![2]!, H[k + 1]![2]!, f)
              ];
            }),
            0.0075,
            5,
            {
              mat: M.cord,
              bone: B.chest,
              wf: (x, y) => (y > 1.02 ? [B.chest, B.spine, smooth(1.0, 1.24, y)] : [B.hip, x > 0 ? B.kFL : B.kFR, smooth(0.72, 1.0, y)])
            }
          );
    }
    g.surf(
      doN,
      1,
      (u, v, p) => {
        const a = -PI + u * TAU,
          q = 1 - v * 0.42;
        p.x = Math.sin(a) * 0.158 * q;
        p.z = Math.cos(a) * 0.116 * q;
        p.y = 1.394 + v * 0.04;
      },
      { mat: M.leather, bone: B.chest, closed: true, flip: false }
    );
    if (hi)
      for (const s of [-1, 1]) {
        // 肩上と高紐
        g.surf(
          3,
          7,
          (u, v, p) => {
            const a = lerp(-0.62, 0.62, v) * PI,
              x = s * (0.098 + (u - 0.5) * 0.05);
            p.x = x;
            p.y = 1.352 + Math.cos(a) * 0.078;
            p.z = Math.sin(a) * 0.137 * -1 - 0.004;
          },
          { mat: M.plate, bone: B.chest, us: 2, vs: 6, double: true }
        );
        g.pipe(
          [
            [s * 0.1, 1.372, 0.125],
            [s * 0.102, 1.335, 0.152],
            [s * 0.1, 1.29, 0.164]
          ],
          0.0055,
          5,
          { mat: M.cord, bone: B.chest }
        );
      }
  } else {
    const T = [
        [1.385, 0.156, 0.114],
        [1.315, 0.185, 0.148],
        [1.23, 0.189, 0.155],
        [1.15, 0.178, 0.145],
        [1.07, 0.161, 0.129],
        [0.975, 0.157, 0.125]
      ],
      step = hi ? 1 : 5;
    for (let k = 0; k < T.length - 1; k += step) {
      const A = T[k]!,
        C = T[Math.min(k + step, T.length - 1)]!;
      g.lame(A[0]! + 0.003, C[0]!, [A[1]!, A[2]!], [C[1]! + 0.002, C[2]! + 0.002], -PI, PI, doN, {
        mat: M.oke,
        bone: B.chest,
        us: 6,
        wf: trunk
      });
    }
    g.surf(
      doN,
      1,
      (u, v, p) => {
        const a = -PI + u * TAU,
          q = 1 - v * 0.42;
        p.x = Math.sin(a) * 0.148 * q;
        p.z = Math.cos(a) * 0.108 * q;
        p.y = 1.378 + v * 0.05;
      },
      { mat: M.sleeve, bone: B.chest, closed: true }
    );
    if (hi)
      g.surf(
        6,
        6,
        (u, v, p) => {
          const a = (u - 0.5) * 0.66,
            y = 1.262 + (v - 0.5) * 0.125;
          p.x = Math.sin(a) * 0.1965;
          p.z = Math.cos(a) * 0.1615 - 0.004 * v;
          p.y = y;
        },
        { mat: M.mon, bone: B.chest, flip: false }
      );
  }
  // 帯と結び
  g.tube(
    [
      [1.0, 0.16, 0.128],
      [0.985, 0.167, 0.135],
      [0.965, 0.167, 0.135],
      [0.952, 0.158, 0.126]
    ],
    doN,
    { mat: M.cord, bone: B.hip, us: 8, vs: 1 }
  );
  if (hi) {
    g.ball([0.03, 0.978, 0.138], [0.026, 0.02, 0.016], 8, 5, { mat: M.cord, bone: B.hip });
    g.pipe(
      [
        [0.03, 0.972, 0.143],
        [0.045, 0.92, 0.158],
        [0.04, 0.86, 0.168],
        [0.05, 0.8, 0.165]
      ],
      t => 0.008 * (1 - t * 0.3),
      5,
      { mat: M.cord, bone: B.kFL }
    );
    g.pipe(
      [
        [0.02, 0.972, 0.143],
        [0.005, 0.93, 0.16],
        [0.012, 0.88, 0.17]
      ],
      t => 0.008 * (1 - t * 0.3),
      5,
      { mat: M.cord, bone: B.kFL }
    );
  }
  // 腰まわりの布
  g.tube(
    [
      [0.985, 0.148, 0.116],
      [0.9, 0.165, 0.135],
      [0.82, 0.15, 0.13],
      [0.77, 0.09, 0.09]
    ],
    hi ? 14 : 7,
    { mat: M.hakama, bone: B.hip, us: 4, vs: 1 }
  );
  // 草摺：7間5段（雑兵は4段）
  const panels = sam ? 7 : 6,
    rows = hi ? (sam ? 5 : 4) : 1,
    kl = sam ? 0.315 : 0.25;
  for (let k = 0; k < panels; k++) {
    const c = ((k + (panels & 1 ? 0 : 0.5)) / panels) * TAU,
      w = (TAU / panels) * 0.47,
      bn = kus(c);
    for (let j = 0; j < rows; j++) {
      const a = j / rows,
        b = (j + 1) / rows,
        R0 = 0.16 + a * 0.075,
        R1 = 0.16 + b * 0.075 + 0.004;
      g.lame(0.972 - a * kl, 0.972 - b * kl - 0.004, [R0, R0 * 0.82 + 0.008], [R1, R1 * 0.82 + 0.008], c - w, c + w, hi ? 3 : 2, {
        mat: M.plate,
        bone: bn,
        us: 4,
        double: true
      });
    }
  }
  // 袖（肩の大袖ではなく動きやすい中袖）
  if (o.sode && o.arms && sam)
    for (const s of [-1, 1]) {
      const bn = s < 0 ? B.sdR : B.sdL,
        n = hi ? 6 : 1,
        x0 = s * 0.222;
      for (let j = 0; j < n; j++) {
        const a = j / n,
          b = (j + 1) / n,
          H = 0.27;
        g.surf(
          hi ? 5 : 2,
          2,
          (u, v, p) => {
            const kk = Math.round(v * 2),
              h = [0, 0.86, 1][kk]!,
              e = [0, 1, 0.5][kk]!,
              t = lerp(a, b + 0.02, h),
              q = (u - 0.5) * 2,
              wd = lerp(0.105, 0.125, t);
            p.z = q * wd - 0.002;
            p.x = x0 + s * (0.02 + t * 0.046 + e * 0.006 - q * q * 0.045);
            p.y = 1.455 - t * H - q * q * 0.012;
          },
          { mat: M.plate, bone: bn, us: 7, double: true, flip: s < 0 }
        );
      }
      if (hi && o.mons)
        g.surf(
          3,
          4,
          (u, v, p) => {
            const q = (u - 0.5) * 2,
              t = lerp(0.74, 0.26, v);
            p.z = q * 0.054 - 0.002;
            p.x = x0 + s * (0.0325 + t * 0.046 - q * q * 0.013);
            p.y = 1.455 - t * 0.27;
          },
          { mat: M.mon, bone: bn, flip: s < 0, double: true }
        );
      if (hi)
        g.surf(
          5,
          2,
          (u, v, p) => {
            const q = (u - 0.5) * 2;
            p.z = q * lerp(0.07, 0.104, v);
            p.x = s * lerp(0.19, 0.236, v) - s * q * q * 0.03 * v;
            p.y = lerp(1.468, 1.454, v) - q * q * 0.012;
          },
          { mat: M.leather, bone: bn, flip: s > 0, double: true }
        );
    }
  if (o.arms) for (const s of [-1, 1]) buildArm(g, s, sam, hi ? 1 : 0, r);
  // 脚
  for (const s of [-1, 1]) {
    const T = s < 0 ? B.thR : B.thL,
      K = s < 0 ? B.shR : B.shL,
      Ft = s < 0 ? B.ftR : B.ftL,
      x = s * 0.098,
      wf = blend(T, K, 0.44, 0.535),
      ph = r() * 6;
    g.tube(
      [
        [0.95, 0.085, 0.1, x * 0.8, 0],
        [0.86, 0.108, 0.124, x, 0],
        [0.74, 0.116, 0.128, x * 1.08, 0],
        [0.62, 0.112, 0.122, x * 1.08, 0.004],
        [0.535, 0.098, 0.108, x * 1.02, 0.008],
        [0.48, 0.078, 0.084, x, 0.006],
        [0.435, 0.06, 0.066, x, -0.002],
        [0.4, 0.055, 0.062, x, -0.006]
      ],
      hi ? 14 : 7,
      {
        mat: M.hakama,
        bone: T,
        wf,
        us: 4,
        vs: 3,
        sub: hi ? 2 : 1,
        mod: hi
          ? (a, v) =>
              1 +
              0.055 * Math.sin(a * 5 + ph) * smooth(0, 0.3, v) +
              0.035 * Math.sin(a * 9 + v * 12) * smooth(0.2, 0.6, v) * smooth(1, 0.75, v)
          : null
      }
    );
    if (hi)
      for (let j = 0; j < 4; j++) {
        const a = j / 4,
          b = (j + 1) / 4,
          y0 = lerp(0.78, 0.52, a),
          y1 = lerp(0.78, 0.52, b);
        g.lame(y0, y1 - 0.004, [0.122, 0.134], [0.126 - b * 0.012, 0.138 - b * 0.012], s * 0.32 - 1.05, s * 0.32 + 1.05, 5, {
          mat: sam ? M.plate : M.mail,
          bone: T,
          us: 5,
          cx: x * 1.06,
          cz: 0.003
        });
      } // 佩楯
    g.tube(
      [
        [0.455, 0.058, 0.062, x, 0],
        [0.4, 0.057, 0.064, x, -0.008],
        [0.33, 0.056, 0.066, x, -0.012],
        [0.24, 0.049, 0.056, x, -0.008],
        [0.14, 0.04, 0.043, x, -0.002],
        [0.085, 0.04, 0.046, x, 0]
      ],
      hi ? 11 : 5,
      { mat: M.leather, bone: K, us: 3, vs: 3, sub: hi ? 2 : 1 }
    );
    if (hi) {
      const nn = sam ? 6 : 4;
      for (let k = 0; k < nn; k++) {
        const c = (k - (nn - 1) / 2) * 0.46;
        g.surf(
          2,
          5,
          (u, v, p) => {
            const q = (u - 0.5) * 2,
              y = lerp(0.435, 0.135, v),
              R = lerp(0.066, 0.047, smooth(0.2, 1, v)) + 0.005 - q * q * 0.003,
              aa = c + q * 0.2;
            p.x = x + Math.sin(aa) * R;
            p.z = lerp(-0.006, 0, v) + Math.cos(aa) * (R + 0.004);
            p.y = y;
          },
          { mat: M.helm, bone: K, us: 0.4, vs: 2, flip: true }
        );
      }
      g.lame(0.53, 0.43, [0.05, 0.078], [0.066, 0.078], -1.1, 1.1, 6, { mat: M.helm, bone: K, cx: x, cz: -0.002, us: 2 });
      for (const y of [0.37, 0.19])
        g.tube(
          [
            [y + 0.008, 0.066 - (0.37 - y) * 0.08, 0.074 - (0.37 - y) * 0.09, x, -0.004],
            [y - 0.008, 0.066 - (0.37 - y) * 0.08, 0.074 - (0.37 - y) * 0.09, x, -0.004]
          ],
          10,
          { mat: M.cord, bone: K }
        );
    }
    // 足（足袋と草鞋）
    g.surf(
      hi ? 10 : 5,
      hi ? 6 : 3,
      (u, v, p) => {
        const a = u * TAU,
          t = v,
          z = lerp(-0.072, 0.168, t),
          h = lerp(0.095, 0.028, smooth(0.25, 1, t)) * (1 - smooth(0.93, 1, t) * 0.55),
          w = lerp(0.036, 0.047, smooth(0, 0.7, t)) * (1 - smooth(0.9, 1, t) * 0.45) * (1 - smooth(0.08, 0, t) * 0.4);
        p.x = x + s * 0.006 * t + Math.sin(a) * w;
        p.y = 0.012 + Math.max(Math.cos(a) * 0.5 + 0.5, 0.0) * h;
        p.z = z;
      },
      { mat: M.leather, bone: Ft, closed: true, us: 2, vs: 2, flip: false }
    );
    g.box([x + s * 0.004, 0.008, 0.05], [0.092, 0.016, 0.255], { mat: M.straw, bone: Ft });
    if (hi) {
      g.pipe(
        [
          [x - 0.046, 0.018, 0.05],
          [x - 0.03, 0.062, 0.062],
          [x, 0.078, 0.056],
          [x + 0.03, 0.062, 0.062],
          [x + 0.046, 0.018, 0.05]
        ],
        0.006,
        5,
        { mat: M.straw, bone: Ft }
      );
      g.pipe(
        [
          [x - 0.04, 0.02, -0.03],
          [x - 0.04, 0.07, 0.01],
          [x, 0.1, 0.035],
          [x + 0.04, 0.07, 0.01],
          [x + 0.04, 0.02, -0.03]
        ],
        0.006,
        5,
        { mat: M.straw, bone: Ft }
      );
    }
  }
  // 首・頭
  if (o.head) {
    g.tube(
      [
        [1.53, 0.056, 0.06, 0, 0.01],
        [1.47, 0.062, 0.066, 0, 0.004],
        [1.425, 0.09, 0.082, 0, 0],
        [1.4, 0.12, 0.095, 0, 0]
      ],
      hi ? 12 : 5,
      { mat: sam ? M.sleeve : M.leather, bone: B.head, us: 3, wf: blend(B.head, B.chest, 1.42, 1.5) }
    );
    g.xf = new THREE.Matrix4().makeTranslation(0, -0.042, 0);
    if (sam) kabuto(g, o);
    else jingasa(g, hi);
    g.xf = null;
  }
  // 鞘と脇差
  if (o.saya) {
    const sc = (dy: number, dz: number, L: number, rr: number) =>
      g.pipe(
        [
          [0.17, 1.0 + dy, 0.12 + dz],
          [0.182, 0.955 + dy, -0.05 + dz],
          [0.19, 0.895 + dy, -0.05 + dz - L * 0.52],
          [0.192, 0.815 + dy, -0.05 + dz - L]
        ],
        t => rr * (1 - t * 0.16),
        hi ? 8 : 4,
        { mat: M.helm, bone: B.saya }
      );
    sc(0, 0, 0.52, 0.0165);
    if (hi) {
      sc(0.02, 0.05, 0.22, 0.014);
      g.pipe(
        [
          [0.168, 1.024, 0.16],
          [0.162, 1.05, 0.3]
        ],
        0.0135,
        8,
        { mat: M.wrap, bone: B.saya, us: 2, vs: 4 }
      );
      g.ball([0.168, 1.022, 0.168], [0.028, 0.028, 0.006], 10, 4, { mat: M.mail, bone: B.saya });
    }
  }
  // 背旗
  if (o.flag) {
    g.pipe(
      [
        [0, 1.02, -0.165],
        [0, 1.45, -0.18],
        [0, 2.62, -0.235]
      ],
      hi ? 0.0085 : 0.011,
      hi ? 6 : 3,
      { mat: M.wood, bone: B.flag, vs: 5 }
    );
    g.pipe(
      [
        [-0.005, 2.6, -0.234],
        [0.38, 2.6, -0.234]
      ],
      0.006,
      hi ? 5 : 3,
      { mat: M.wood, bone: B.flag }
    );
    g.surf(
      hi ? 6 : 2,
      hi ? 10 : 4,
      (u, v, p) => {
        p.x = 0.008 + u * 0.36;
        p.y = 2.595 - v * 0.98;
        p.z = -0.234;
      },
      { mat: M.flag, bone: B.flag, flip: true, double: true }
    );
  }
  if (o.weapon === 'katana') katana(g, { hi });
  else if (o.weapon === 'yari') yari(g, { hi, len: o.shaft ?? 2.7 });
  else if (o.weapon === 'suyari') yari(g, { hi, len: 2.4, back: 0.92 });
  else if (o.weapon === 'sasaho') sasaho(g, { hi });
  else if (o.weapon === 'jumonji') yari(g, { hi, len: 2.5, cross: true });
  else if (o.weapon === 'naginata') naginata(g, { hi });
  else if (o.weapon === 'teppo') teppo(g, { hi });
  return g;
}

// 腕：袖・籠手・肩・拳。q=0 遠景, 1 武者, 2 自分の腕
export function buildArm(g: Geo, s: number, sam: boolean, q: number, r: Rng): void {
  const hi = q > 0,
    nA = q > 1 ? 22 : hi ? 12 : 6;
  const U = s < 0 ? B.uaR : B.uaL,
    F = s < 0 ? B.faR : B.faL,
    H = s < 0 ? B.haR : B.haL,
    x = s * 0.2,
    z = -0.005,
    ph = r() * 6;
  const wf = blend(U, F, 1.09, 1.16);
  g.tube(
    [
      [1.446, 0.03, 0.04, x * 0.9, z],
      [1.415, 0.055, 0.064, x * 0.96, z],
      [1.36, 0.063, 0.068, x, z],
      [1.27, 0.061, 0.064, x, z],
      [1.18, 0.055, 0.058, x, z],
      [1.12, 0.052, 0.056, x, z - 0.004],
      [1.07, 0.056, 0.058, x, z],
      [1.0, 0.05, 0.052, x, z],
      [0.93, 0.04, 0.042, x, z],
      [0.885, 0.033, 0.035, x, z]
    ],
    nA,
    {
      mat: M.sleeve,
      bone: U,
      wf,
      us: 5,
      vs: 4,
      sub: hi ? 2 : 1,
      mod: hi
        ? (a, v) =>
            1 +
            (0.06 * Math.sin(a * 3 + ph + v * 11) + 0.035 * Math.sin(a * 5 - v * 21 + ph)) * smooth(0.05, 0.2, v) * smooth(1, 0.8, v) +
            0.045 * Math.sin(v * 52 + a) * smooth(0.28, 0.42, v) * smooth(0.66, 0.52, v)
        : null
    }
  );
  if (hi) {
    const nn = sam ? 5 : 3,
      vv = q > 1 ? 12 : 4; // 籠手の座盤
    for (let k = 0; k < nn; k++) {
      const a = s * (PI * 0.5 + (k - (nn - 1) / 2) * 0.42);
      g.surf(
        q > 1 ? 4 : 2,
        vv,
        (u, v, p) => {
          const q = (u - 0.5) * 2,
            y = lerp(1.055, 0.905, v),
            R = lerp(0.062, 0.044, v) + 0.006 - q * q * 0.004,
            aa = a + q * 0.17;
          p.x = x + Math.sin(aa) * R;
          p.z = z + Math.cos(aa) * R;
          p.y = y;
        },
        { mat: M.helm, bone: F, us: 0.4, vs: 1.2, flip: true }
      );
    }
    g.ball([x + s * 0.054, 1.122, z - 0.006], [0.016, 0.031, 0.031], q > 1 ? 16 : 8, q > 1 ? 10 : 5, { mat: M.helm, bone: F });
    if (sam)
      for (let k = 0; k < 3; k++) {
        const a = s * (PI * 0.5 + (k - 1) * 0.5);
        g.surf(
          2,
          3,
          (u, v, p) => {
            const q = (u - 0.5) * 2,
              y = lerp(1.31, 1.18, v),
              R = 0.074 - q * q * 0.004,
              aa = a + q * 0.18;
            p.x = x + Math.sin(aa) * R;
            p.z = z + Math.cos(aa) * R;
            p.y = y;
          },
          { mat: M.helm, bone: U, us: 0.4, vs: 1, flip: true }
        );
      }
    for (const y of [1.075, 0.99, 0.9])
      g.tube(
        [
          [y + 0.006, 0.06 - (1.075 - y) * 0.1, 0.062 - (1.075 - y) * 0.1, x, z],
          [y - 0.006, 0.06 - (1.075 - y) * 0.1, 0.062 - (1.075 - y) * 0.1, x, z]
        ],
        q > 1 ? 20 : 10,
        { mat: M.cord, bone: F }
      );
  }
  // 肩：首の付け根から上腕まで布と小鰭でつなぐ
  g.surf(
    hi ? 7 : 3,
    hi ? 9 : 4,
    (u, v, p) => {
      const a = (v - 0.5) * PI * 1.22,
        R = lerp(0.074, 0.07, u),
        yc = lerp(1.398, 1.392, u) - 0.012 * Math.sin(u * PI);
      p.x = s * lerp(0.05, 0.222, u);
      p.y = yc + Math.cos(a) * lerp(0.062, 0.066, u) - smooth(0.75, 1, u) * 0.022 * Math.cos(a);
      p.z = z + Math.sin(a) * R;
    },
    {
      mat: sam ? M.leather : M.sleeve,
      bone: B.chest,
      us: 2,
      vs: 3,
      flip: s > 0,
      double: hi,
      wf: X => [B.chest, U, 1 - 0.62 * smooth(0.1, 0.21, Math.abs(X))]
    }
  );
  if (sam && hi)
    for (let k = 0; k < 3; k++)
      g.surf(
        2,
        7,
        (u, v, p) => {
          const a = (v - 0.5) * PI * 0.92,
            t = (k + u * 1.12) / 3;
          p.x = s * lerp(0.112, 0.222, t);
          p.y = 1.394 + Math.cos(a) * (0.071 + u * 0.004) - smooth(0.7, 1, t) * 0.02 * Math.cos(a);
          p.z = z + Math.sin(a) * (0.079 + u * 0.004);
        },
        {
          mat: M.plate,
          bone: B.chest,
          us: 1,
          vs: 7,
          flip: s > 0,
          double: true,
          wf: X => [B.chest, U, 1 - 0.62 * smooth(0.1, 0.21, Math.abs(X))]
        }
      );
  fist(g, H, hi, q);
}

// 握り拳：+Y が柄の軸、+Z の先に手首
function fist(g: Geo, H: number, hi: boolean, q = 1): void {
  const j = J[H]!,
    s = H === B.haR ? -1 : 1,
    X = (x: number, y: number, z: number): V3 => [j[0]! + x, j[1]! + y, j[2]! + z],
    fine = q > 1;
  g.ball(X(0, 0, 0.036), [0.034, 0.043, 0.04], fine ? 18 : hi ? 9 : 5, fine ? 12 : hi ? 6 : 3, { mat: M.leather, bone: H, us: 2, vs: 2 });
  if (!hi) return;
  const path = (c: V3[]): number[][] =>
      fine ? new THREE.CatmullRomCurve3(c.map(p => new THREE.Vector3(...p))).getPoints(16).map(p => [p.x, p.y, p.z]) : c,
    rn = fine ? 12 : 6;
  for (let k = 0; k < 4; k++) {
    const y = 0.0318 - k * 0.0207,
      rr = 0.0099 - (k === 3 ? 0.0013 : 0) + (k === 1 ? 0.0004 : 0),
      kn = (t: number) =>
        rr *
        (1 - t * 0.2) *
        (fine
          ? 0.9 +
            0.16 * Math.exp(-((t - 0.14) ** 2) * 130) +
            0.15 * Math.exp(-((t - 0.46) ** 2) * 130) +
            0.1 * Math.exp(-((t - 0.74) ** 2) * 130)
          : 1);
    g.pipe(
      path([
        X(s * 0.029, y * 0.96, 0.034),
        X(s * 0.035, y, 0.006),
        X(s * 0.021, y, -0.0225),
        X(s * -0.01, y, -0.0265),
        X(s * -0.0265, y, -0.006),
        X(s * -0.02, y - 0.002, 0.013)
      ]),
      kn,
      rn,
      { mat: M.leather, bone: H, us: 1, vs: 3 }
    );
  }
  g.pipe(
    path([X(s * -0.024, 0.026, 0.045), X(s * -0.036, 0.034, 0.016), X(s * -0.023, 0.041, -0.013), X(s * 0.004, 0.0385, -0.0245)]),
    t => 0.0126 * (1 - t * 0.25) * (fine ? 1 + 0.08 * Math.exp(-((t - 0.55) ** 2) * 120) : 1),
    rn,
    { mat: M.leather, bone: H, us: 1, vs: 2 }
  );
  // 手甲
  const plate = (e: number, t: number, off: number): V3 => {
    const w = lerp(0.0345, 0.0275, t) * Math.sqrt(Math.max(1 - Math.abs(t * 1.9 - 0.95) ** 7, 0.02));
    return [
      j[0]! + s * (0.0455 + off - e * e * 0.0125 - t * 0.003 - (1 - t) ** 5 * 0.013 + Math.sin(t * PI) * 0.003),
      j[1]! + e * w,
      j[2]! + lerp(-0.006, 0.078, t)
    ];
  };
  g.surf(
    fine ? 12 : 5,
    fine ? 12 : 4,
    (u, v, p) => {
      const q = plate((u - 0.5) * 2, v, 0);
      p.x = q[0];
      p.y = q[1];
      p.z = q[2];
    },
    { mat: M.helm, bone: H, us: 1.4, vs: 1, flip: s < 0, double: true }
  );
  if (fine) {
    const rim: V3[] = [];
    for (let i = 0; i <= 28; i++) {
      const q = (i / 28) * 4;
      rim.push(
        q < 1
          ? plate(q * 2 - 1, 0.02, 0.0012)
          : q < 2
            ? plate(1, 0.02 + (q - 1) * 0.96, 0.0012)
            : q < 3
              ? plate(1 - (q - 2) * 2, 0.98, 0.0012)
              : plate(-1, 0.98 - (q - 3) * 0.96, 0.0012)
      );
    }
    g.pipe(rim, 0.0016, 6, { mat: M.gold, bone: H, cap: false });
    g.ball(plate(0, 0.46, 0.0018), [0.0022, 0.0072, 0.0072], 12, 6, { mat: M.gold, bone: H });
    g.tube(
      [
        [j[1]! + 0.037, 0.0365, 0.012, j[0]!, j[2]! + 0.078],
        [j[1]! - 0.037, 0.0365, 0.012, j[0]!, j[2]! + 0.078]
      ],
      14,
      { mat: M.cord, bone: H, us: 3 }
    );
  }
}

function kabuto(g: Geo, o: Full): void {
  const hi = o.hi,
    bn = B.head,
    cy = 1.655,
    nu = hi ? 28 : 9;
  // 鉢
  g.surf(
    nu,
    hi ? (o.bowl === 'suji' ? 8 : 12) : 3,
    (u, v, p) => {
      const a = u * TAU,
        b = (v * PI) / 2,
        s = Math.sin(b),
        c = Math.cos(b) ** 0.8;
      let k = c,
        y = s * 0.134,
        dz = 0;
      if (o.bowl === 'momo') {
        const keel = 1 + 0.05 * Math.exp(-(Math.sin(a) ** 2) * 14) * (1 - s * 0.4);
        k = Math.cos(b) ** 1.02 * (1 + 0.05 * Math.sin(b * 2)) * keel;
        y = s * 0.15 + 0.05 * s ** 7;
        dz = -0.012 * s;
      } // 桃形：頂がとがり、前後に鎬が通る
      else if (o.bowl === 'zukin') {
        k = c * (1 + 0.24 * Math.sin(b * 2) ** 1.2) * (1 + 0.035 * Math.sin(a * 6 + 1) * Math.sin(b * 2));
        y = s * 0.128 + 0.012 * Math.sin(b * 2);
        dz = -0.028 * s;
      } // 大黒頭巾形：上がふくらみ、後ろへ垂れる
      else if (o.bowl === 'akoda') {
        k = c * (1 + 0.1 * Math.sin(b * 2));
        y = s * 0.128 - 0.016 * smooth(0.8, 1, v);
      } // 阿古陀形：胴が張り、頂がくぼむ
      p.x = Math.sin(a) * 0.122 * k;
      p.z = Math.cos(a) * 0.143 * k - 0.004 + dz;
      p.y = cy + y;
    },
    { mat: M.helm, bone: bn, closed: true, us: o.bowl === 'momo' || o.bowl === 'zukin' ? 0 : 16, vs: 1 }
  );
  if (hi && (o.bowl === 'momo' || o.bowl === 'zukin'))
    g.tube(
      [
        [cy + 0.012, 0.1265, 0.1475, 0, -0.004],
        [cy - 0.004, 0.1275, 0.1485, 0, -0.004]
      ],
      nu,
      { mat: M.gold, bone: bn, us: 10 }
    );
  else if (hi) {
    g.tube(
      [
        [cy + 0.148, 0.007, 0.007, 0, -0.004],
        [cy + 0.14, 0.02, 0.02, 0, -0.004],
        [cy + 0.13, 0.026, 0.026, 0, -0.004]
      ],
      12,
      { mat: M.gold, bone: bn }
    );
    g.tube(
      [
        [cy + 0.012, 0.1265, 0.1475, 0, -0.004],
        [cy - 0.004, 0.1275, 0.1485, 0, -0.004]
      ],
      nu,
      { mat: M.gold, bone: bn, us: 10 }
    );
  }
  // 眉庇
  g.surf(
    hi ? 14 : 5,
    hi ? 3 : 1,
    (u, v, p) => {
      const a = (u - 0.5) * 2.5,
        c = Math.cos(a),
        t = v;
      p.x = Math.sin(a) * (0.123 + t * 0.012);
      p.z = Math.cos(a) * 0.143 + t * 0.05 * Math.max(c, 0) ** 0.7 - 0.004;
      p.y = cy + 0.008 - t * 0.022 - t * t * 0.006;
    },
    { mat: M.helm, bone: bn, us: 3, vs: 1, double: true, flip: false }
  );
  if (hi)
    g.pipe(
      Array.from({ length: 15 }, (_, i): V3 => {
        const a = (i / 14 - 0.5) * 2.5,
          c = Math.cos(a);
        return [Math.sin(a) * 0.1352, cy - 0.021, Math.cos(a) * 0.143 + 0.05 * Math.max(c, 0) ** 0.7 - 0.004];
      }),
      0.003,
      5,
      { mat: M.gold, bone: bn }
    );
  // 𩊱（しころ）
  const n = hi ? 5 : 2;
  for (let k = 0; k < n; k++) {
    const a = k / n,
      b = (k + 1) / n,
      sw = lerp(1.16, 1.42, a);
    g.lame(
      cy + 0.004 - a * 0.15,
      cy + 0.004 - b * 0.15 - 0.006,
      [0.128 + a * 0.072, 0.147 + a * 0.058],
      [0.128 + b * 0.072, 0.147 + b * 0.058],
      sw,
      TAU - sw,
      hi ? 18 : 7,
      { mat: M.plate, bone: bn, us: 22, cz: -0.004, double: true }
    );
  }
  // 吹返
  if (hi)
    for (const s of [-1, 1]) {
      const fk = (off: number, k0: number, k1: number) => (u: number, v: number, p: P3) => {
        const t = lerp(k0, k1, u),
          y = lerp(k0 * 0.3, 1 - k0 * 0.3, v);
        p.x = s * (0.122 + y * 0.012 + t * 0.044 + off);
        p.z = 0.052 + Math.sin(t * PI * 0.8) * 0.026 - t * 0.016 + off;
        p.y = cy + 0.004 - y * 0.052 - t * 0.006;
      };
      g.surf(5, 4, fk(0, 0, 1), { mat: M.helm, bone: bn, us: 0.3, vs: 0.4, double: true, flip: s > 0 });
      g.surf(3, 3, fk(0.0022, 0.3, 0.8), { mat: M.gold, bone: bn, flip: s > 0, double: true });
    }
  // 前立
  const z = 0.196,
    y0 = cy + 0.012;
  if (o.crest === 'mitsu')
    g.blade2d(
      Array.from({ length: hi ? 7 : 3 }, (_, i): [number, number] => [0, y0 + 0.004 + (i / (hi ? 6 : 2)) * 0.2]),
      t => 0.012 * (1 - smooth(0.55, 1, t) * 0.94),
      0.004,
      { mat: M.crest, bone: bn, z: z - 0.017 }
    );
  if (o.crest === 'kuwagata' || o.crest === 'mitsu')
    for (const s of [-1, 1])
      g.blade2d(
        Array.from({ length: hi ? 11 : 5 }, (_, i): [number, number] => {
          const t = i / (hi ? 10 : 4);
          return [s * (0.014 + 0.125 * Math.sin(t * 1.75)), y0 + 0.005 + t * 0.235 - Math.sin(t * PI) * 0.012];
        }),
        t => 0.008 + 0.015 * Math.sin(Math.min(t * 1.5, 1) * PI * 0.62) * (1 - smooth(0.86, 1, t) * 0.92),
        0.0035,
        { mat: M.crest, bone: bn, z: z - 0.02 }
      );
  if (o.crest === 'tensho')
    for (const s of [-1, 1])
      g.blade2d(
        Array.from({ length: hi ? 13 : 5 }, (_, i): [number, number] => {
          const t = i / (hi ? 12 : 4);
          return [s * (0.022 + 0.118 * Math.sin((Math.min(t * 1.45, 1) * PI) / 2) + t * t * 0.02), y0 + 0.02 + t * t * 0.1 + t * 0.3];
        }),
        t => 0.017 + 0.014 * t - smooth(0.8, 1, t) * 0.026,
        0.004,
        { mat: M.crest, bone: bn, z: z - 0.035 }
      );
  if (o.crest === 'suigyu')
    for (const s of [-1, 1]) {
      // 大水牛の脇立
      const pt = (t: number): V3 => [s * (0.098 + 0.25 * Math.sin(t * 1.75)), cy + 0.02 + t * 0.06 + t * t * 0.36, 0.012 - t * 0.03],
        n = hi ? 16 : 6;
      g.surf(
        hi ? 10 : 5,
        n,
        (u, v, p) => {
          const a = u * TAU,
            q = pt(v),
            e = pt(Math.min(1, v + 0.02)),
            b = pt(Math.max(0, v - 0.02)),
            dx = e[0] - b[0],
            dy = e[1] - b[1],
            l = Math.hypot(dx, dy) || 1,
            r = (0.034 - 0.008 * v) * (1 - smooth(0.55, 1, v) * 0.97) * (1 + (hi ? 0.05 * Math.sin(v * 60) * smooth(0.5, 0.1, v) : 0));
          p.x = q[0] - (dy / l) * Math.cos(a) * r;
          p.y = q[1] + (dx / l) * Math.cos(a) * r;
          p.z = q[2] + Math.sin(a) * r * 0.72;
        },
        { mat: M.crest, bone: bn, closed: true, us: 1, vs: 2, flip: s < 0 }
      );
    }
  if (o.crest === 'katabami') {
    // 剣片喰の前立
    const C: [number, number] = [0, y0 + 0.088],
      arm = (a: number, L: number, w: (t: number) => number, d: number) =>
        g.blade2d(
          Array.from({ length: hi ? 9 : 4 }, (_, i): [number, number] => {
            const t = (i / (hi ? 8 : 3)) * L;
            return [C[0] + Math.cos(a) * t, C[1] + Math.sin(a) * t];
          }),
          w,
          0.003,
          { mat: M.crest, bone: bn, z: z - 0.02 + d }
        );
    for (let k = 0; k < 3; k++) {
      const a = PI / 2 + (k * TAU) / 3;
      for (const q of [-0.3, 0.3]) arm(a + q, 0.068, t => 0.0215 * Math.sin(Math.min(1, t * 1.02) * PI * 0.86) ** 0.75 + 0.001, 0);
      arm(a + PI / 3, 0.084, t => 0.0072 * (1 - smooth(0.72, 1, t) * 0.95) + 0.0035 * (t > 0.1 && t < 0.2 ? 1 : 0), 0.002);
    }
    if (hi) g.ball([C[0], C[1], z - 0.016], [0.009, 0.009, 0.005], 8, 4, { mat: M.gold, bone: bn });
    g.blade2d(
      [
        [0, y0 - 0.002],
        [0, y0 + 0.05]
      ],
      () => 0.008,
      0.003,
      { mat: M.crest, bone: bn, z: z - 0.024 }
    );
  }
  if (o.crest === 'kazuno') {
    // 黒漆の鹿角と、獅噛の前立
    for (const s of [-1, 1]) {
      const tine = (P: V3[], r: number) => {
          const c = new THREE.CatmullRomCurve3(P.map(q => new THREE.Vector3(...q))),
            L = c.getPoints(hi ? 12 : 4).map(q => [q.x, q.y, q.z]);
          g.pipe(L, t => r * (1 - t * 0.72) + 0.0012, hi ? 8 : 4, { mat: M.helm, bone: bn, us: 1, vs: 2 });
        },
        X = (x: number, y: number, zz: number): V3 => [s * x, cy + y, zz];
      tine(
        [
          X(0.102, 0.03, 0.03),
          X(0.165, 0.085, 0.035),
          X(0.235, 0.165, 0.05),
          X(0.268, 0.27, 0.06),
          X(0.25, 0.375, 0.05),
          X(0.215, 0.45, 0.03)
        ],
        0.0165
      );
      tine([X(0.16, 0.08, 0.035), X(0.185, 0.13, 0.085), X(0.19, 0.2, 0.12)], 0.0115);
      tine([X(0.243, 0.185, 0.052), X(0.305, 0.235, 0.085), X(0.33, 0.31, 0.1)], 0.0115);
      tine([X(0.267, 0.28, 0.06), X(0.315, 0.34, 0.03), X(0.335, 0.41, 0.01)], 0.0098);
    }
    g.ball([0, y0 + 0.022, z - 0.035], [0.04, 0.034, 0.026], hi ? 12 : 5, hi ? 8 : 3, { mat: M.helm, bone: bn });
    if (hi)
      for (const s of [-1, 1]) {
        g.ball([s * 0.017, y0 + 0.03, z - 0.012], [0.0085, 0.007, 0.006], 8, 5, { mat: M.gold, bone: bn });
        g.pipe(
          [
            [s * 0.02, y0 + 0.05, z - 0.03],
            [s * 0.036, y0 + 0.075, z - 0.032],
            [s * 0.034, y0 + 0.102, z - 0.04]
          ],
          t => 0.006 * (1 - t * 0.8),
          5,
          { mat: M.helm, bone: bn }
        );
        for (let k = 0; k < 3; k++)
          g.ball([s * (0.005 + k * 0.0085), y0 + 0.004 + k * 0.0015, z - 0.0125 - k * 0.003], [0.0034, 0.006, 0.003], 5, 4, {
            mat: M.gold,
            bone: bn
          });
      }
  }
  if (o.crest === 'shida')
    for (const s of [-1, 1]) {
      // 歯朶：左右へ開く葉
      const rib = (t: number): [number, number] => [s * (0.01 + 0.15 * Math.sin(t * 1.45)), y0 + 0.004 + t * 0.15 - t * t * 0.012],
        n = hi ? 9 : 4;
      g.blade2d(
        Array.from({ length: hi ? 9 : 4 }, (_, i) => rib(i / (hi ? 8 : 3))),
        t => 0.0052 * (1 - t * 0.6),
        0.003,
        { mat: M.crest, bone: bn, z: z - 0.022 }
      );
      for (let k = 1; k <= n; k++) {
        const t = k / (n + 0.4),
          a = rib(t),
          b = rib(Math.min(1, t + 0.02)),
          l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
          tx = (b[0] - a[0]) / l,
          ty = (b[1] - a[1]) / l,
          L = 0.05 * Math.sin((0.18 + t * 0.74) * PI) + 0.012;
        for (const q of [-1, 1])
          g.blade2d(
            [
              [a[0], a[1]],
              [a[0] + (tx * 0.55 - ty * q * 0.85) * L * 0.55, a[1] + (ty * 0.55 + tx * q * 0.85) * L * 0.55],
              [a[0] + (tx * 0.8 - ty * q * 0.7) * L, a[1] + (ty * 0.8 + tx * q * 0.7) * L]
            ],
            u => 0.0085 * Math.sin(Math.min(1, 0.25 + u) * PI * 0.82) + 0.0008,
            0.002,
            { mat: M.crest, bone: bn, z: z - 0.021 }
          );
      }
    }
  face(g, hi, cy);
  if (o.hair) hair(g, hi, cy);
}

// 目の下から顎までの面頬、目元、喉輪
function face(g: Geo, hi: boolean, cy: number): void {
  const bn = B.head;
  g.surf(
    hi ? 12 : 5,
    hi ? 5 : 2,
    (u, v, p) => {
      const a = (u - 0.5) * 2.5,
        c = Math.cos(a);
      p.x = Math.sin(a) * 0.083;
      p.z =
        c * 0.101 +
        0.012 +
        0.006 * Math.exp(-((u - 0.5) ** 2) * 90) * smooth(0.2, 0.9, v) -
        0.008 * Math.exp(-((Math.abs(u - 0.5) - 0.13) ** 2) * 300) * Math.sin(v * PI);
      p.y = cy + 0.012 - v * 0.07;
    },
    { mat: M.skin, bone: bn, us: 1, vs: 0.3, flip: true }
  );
  if (!hi) {
    g.surf(
      4,
      2,
      (u, v, p) => {
        const a = (u - 0.5) * 2.4;
        p.x = Math.sin(a) * 0.088 * (1 - v * 0.3);
        p.z = Math.cos(a) * (0.112 - v * 0.012) + 0.01;
        p.y = cy - 0.036 - v * 0.09;
      },
      { mat: M.mask, bone: bn, flip: true }
    );
    return;
  }
  for (const s of [-1, 1]) {
    // 目と眉
    g.ball([s * 0.031, cy - 0.0335, 0.0985], [0.0132, 0.0056, 0.008], 8, 5, { mat: M.straw, bone: bn });
    g.ball([s * 0.0295, cy - 0.0337, 0.1035], [0.0054, 0.0054, 0.0045], 8, 5, { mat: M.leather, bone: bn });
    g.pipe(
      [
        [s * 0.011, cy - 0.0225, 0.113],
        [s * 0.03, cy - 0.0165, 0.1105],
        [s * 0.05, cy - 0.018, 0.0985]
      ],
      0.0033,
      4,
      { mat: M.leather, bone: bn }
    );
    g.pipe(
      [
        [s * 0.014, cy - 0.0285, 0.1085],
        [s * 0.031, cy - 0.0262, 0.1075],
        [s * 0.048, cy - 0.0305, 0.0965]
      ],
      0.0028,
      4,
      { mat: M.skin, bone: bn }
    );
  }
  // 面頬：頬・鼻・口・皺
  g.surf(
    20,
    14,
    (u, v, p) => {
      const a = (u - 0.5) * 2.75,
        e = Math.abs(u - 0.5) * 2,
        c = Math.cos(a),
        y = lerp(cy - 0.047, cy - 0.158, v);
      let R = 0.094 - 0.02 * smooth(0.45, 1, v),
        z = 0.118 - 0.01 * smooth(0.6, 1, v),
        d = 0;
      d += 0.036 * Math.exp(-e * e * 60) * smooth(-0.12, 0.28, v) * smooth(0.43, 0.32, v); // 鼻
      d += 0.009 * Math.exp(-((e - 0.3) ** 2) * 40) * Math.exp(-((v - 0.22) ** 2) * 30); // 頬骨
      d -= 0.011 * Math.exp(-((v - 0.56) ** 2) * 420) * smooth(0.42, 0.3, e); // 口
      d +=
        0.006 * Math.exp(-((v - 0.47) ** 2) * 500) * smooth(0.45, 0.3, e) +
        0.006 * Math.exp(-((v - 0.65) ** 2) * 500) * smooth(0.4, 0.25, e);
      d += 0.01 * Math.exp(-((v - 0.84) ** 2) * 60) * Math.exp(-e * e * 14); // 顎
      d -=
        0.004 *
        Math.sin((e * 1.3 + v * 0.8) * 20) *
        smooth(0.24, 0.36, e) *
        smooth(0.75, 0.6, e) *
        smooth(0.15, 0.3, v) *
        smooth(0.8, 0.6, v);
      p.x = Math.sin(a) * R;
      p.z = c * z + 0.006 + d;
      p.y = y - 0.008 * (1 - v) * smooth(0.0, 0.5, e) + 0.012 * smooth(0.5, 1, e) * (1 - v) + smooth(0.55, 1, e) * v * 0.03;
    },
    { mat: M.mask, bone: bn, us: 1, vs: 1, flip: true, double: false }
  );
  g.surf(
    8,
    1,
    (u, v, p) => {
      const a = (u - 0.5) * 0.56;
      p.x = Math.sin(a) * 0.1;
      p.z = Math.cos(a) * 0.118 - 0.002;
      p.y = cy - 0.101 - v * 0.0055;
    },
    { mat: M.straw, bone: bn, flip: true }
  ); // 歯
  for (const s of [-1, 1])
    for (let k = 0; k < 6; k++)
      g.pipe(
        [
          [s * (0.006 + k * 0.005), cy - 0.087, 0.128 - k * 0.002],
          [s * (0.02 + k * 0.008), cy - 0.094 - k * 0.0015, 0.131 - k * 0.004],
          [s * (0.034 + k * 0.009), cy - 0.108 - k * 0.004, 0.121 - k * 0.006]
        ],
        t => 0.0021 * (1 - t * 0.8),
        3,
        { mat: M.straw, bone: bn }
      ); // 髭
  for (let k = 0; k < 3; k++) {
    const a = k / 3,
      b = (k + 1) / 3;
    g.lame(
      1.512 - a * 0.075,
      1.512 - b * 0.075 - 0.004,
      [0.084 + a * 0.034, 0.104 + a * 0.04],
      [0.084 + b * 0.034, 0.104 + b * 0.04],
      -1.25,
      1.25,
      9,
      { mat: M.plate, bone: B.head, us: 9, cz: 0.006, double: true }
    );
  }
}

function jingasa(g: Geo, hi: boolean): void {
  const bn = B.head,
    cy = 1.638,
    nu = hi ? 26 : 9,
    x0 = g.xf!;
  g.xf = x0
    .clone()
    .multiply(new THREE.Matrix4().makeTranslation(0, 1.64, 0))
    .multiply(new THREE.Matrix4().makeRotationX(-0.13))
    .multiply(new THREE.Matrix4().makeTranslation(0, -1.64, 0));
  const pr: [number, number][] = [
    [0.0, 0.155],
    [0.045, 0.143],
    [0.11, 0.1],
    [0.175, 0.047],
    [0.222, 0.006],
    [0.226, -0.004]
  ];
  const f = (u: number, v: number, p: P3, off = 0) => {
    const q = v * 5,
      k = Math.min(4, q | 0),
      t = q - k,
      a = u * TAU,
      A = pr[k]!,
      D = pr[k + 1]!,
      R = lerp(A[0], D[0], t),
      h = lerp(A[1], D[1], t);
    p.x = Math.sin(a) * R;
    p.z = Math.cos(a) * R + 0.004;
    p.y = cy + h - off;
  };
  g.surf(nu, hi ? 10 : 4, (u, v, p) => f(u, v, p), { mat: M.oke, bone: bn, closed: true, us: 4, flip: true });
  g.surf(nu, hi ? 5 : 2, (u, v, p) => f(u, v, p, 0.006), { mat: M.leather, bone: bn, closed: true, flip: false });
  if (hi) {
    g.pipe(
      Array.from({ length: nu + 1 }, (_, i): V3 => {
        const a = (i / nu) * TAU;
        return [Math.sin(a) * 0.225, cy - 0.001, Math.cos(a) * 0.225 + 0.004];
      }),
      0.0035,
      4,
      { mat: M.gold, bone: bn }
    );
    g.surf(
      5,
      4,
      (u, v, p) => {
        const a = (u - 0.5) * 0.62,
          t = lerp(0.42, 0.86, v);
        f(a / TAU + 1, t, p);
        const l = 1.018;
        p.x *= l;
        p.z = p.z * l;
        p.y += 0.003;
      },
      { mat: M.mon, bone: bn, flip: true }
    );
  }
  g.xf = x0;
  // 頭・鉢巻・口元の布
  g.ball([0, 1.622, 0.004], [0.079, 0.098, 0.092], hi ? 14 : 6, hi ? 9 : 4, { mat: M.skin, bone: bn });
  g.tube(
    [
      [1.668, 0.082, 0.096, 0, 0.004],
      [1.638, 0.084, 0.098, 0, 0.004]
    ],
    hi ? 16 : 6,
    { mat: M.straw, bone: bn, us: 6 }
  );
  g.surf(
    hi ? 14 : 5,
    hi ? 5 : 2,
    (u, v, p) => {
      const a = (u - 0.5) * 4.4,
        e = Math.abs(u - 0.5) * 2;
      p.x = Math.sin(a) * (0.086 - v * v * 0.03) * (1 + 0.03 * Math.sin(v * 17 + e * 5));
      p.z = Math.cos(a) * (0.104 - v * v * 0.034) + 0.004 + 0.017 * Math.exp(-e * e * 70) * smooth(0.5, 0.05, v);
      p.y = 1.606 - v * 0.092 - 0.012 * e;
    },
    { mat: M.sleeve, bone: bn, us: 5, vs: 1.4, flip: true, double: true }
  );
  if (hi)
    for (const s of [-1, 1]) {
      g.ball([s * 0.031, 1.629, 0.0895], [0.0125, 0.0048, 0.007], 8, 5, { mat: M.straw, bone: bn });
      g.ball([s * 0.03, 1.629, 0.0945], [0.005, 0.0048, 0.004], 8, 5, { mat: M.leather, bone: bn });
      g.pipe(
        [
          [s * 0.014, 1.6365, 0.0985],
          [s * 0.032, 1.638, 0.0955],
          [s * 0.05, 1.632, 0.083]
        ],
        0.0032,
        4,
        { mat: M.skin, bone: bn }
      );
    }
}

// 乱髪：兜の鉢から肩へ流れる毛
function hair(g: Geo, hi: boolean, cy: number): void {
  const n = hi ? 46 : 12,
    r = rng(77);
  for (let k = 0; k < n; k++) {
    const a = lerp(-2.62, 2.62, (k + 0.5) / n) + PI,
      w = r.r(0.012, 0.024),
      L = r.r(0.3, 0.46),
      y0 = cy + r.r(0.06, 0.125),
      sx = Math.sin(a),
      cz = Math.cos(a),
      R0 = 0.085 + (cy + 0.134 - y0) * 0.35,
      bend = r.r(0.06, 0.13),
      tw = r.r(-0.05, 0.05);
    g.surf(
      2,
      hi ? 7 : 3,
      (u, v, p) => {
        const q = (u - 0.5) * 2,
          ww = w * (1 - v * v * 0.92) * (1 + v * 0.7),
          R = R0 + 0.055 * smooth(0, 0.3, v) + bend * v,
          aa = a + tw * v * 3;
        p.x = Math.sin(aa) * R + cz * q * ww + sx * (1 - q * q) * 0.006;
        p.z = Math.cos(aa) * (R + 0.018) - sx * q * ww + cz * (1 - q * q) * 0.006 - 0.004;
        p.y = y0 - L * v * (0.35 + 0.65 * v) - smooth(0, 0.25, v) * 0.03;
      },
      { mat: M.hair, bone: B.head, us: 1, vs: 3, double: true }
    );
  }
}

/** 遠景の足軽。1体あたり約250三角形で、槍・刀・松明・背旗を持ち替え用の部位番号つきで含む */
export const PART = { body: 0, spear: 1, sword: 2, torch: 3, flag: 4, gun: 5 } as const;
export function soldierLow(): { g: Geo; part: Float32Array } {
  const g = new Geo(),
    part: number[] = [],
    mark = (p: number) => {
      while (part.length < g.count) part.push(p);
    };
  // 胴・草摺
  g.tube(
    [
      [1.43, 0.1, 0.075],
      [1.35, 0.178, 0.137],
      [0.985, 0.155, 0.125]
    ],
    7,
    { mat: M.oke, bone: B.chest, us: 5, wf: (_x, y) => [B.chest, B.spine, smooth(1.0, 1.24, y)] }
  );
  g.tube(
    [
      [0.99, 0.16, 0.13],
      [0.72, 0.235, 0.2]
    ],
    8,
    {
      mat: M.plate,
      bone: B.hip,
      us: 20,
      vs: 3,
      wf: (x, y, z) => [B.hip, z > 0 ? (x > 0 ? B.kFL : B.kFR) : x > 0 ? B.kBL : B.kBR, 1 - smooth(0.97, 0.9, y)]
    }
  );
  for (const s of [-1, 1]) {
    const U = s < 0 ? B.uaR : B.uaL,
      F = s < 0 ? B.faR : B.faL,
      T = s < 0 ? B.thR : B.thL,
      K = s < 0 ? B.shR : B.shL,
      Ft = s < 0 ? B.ftR : B.ftL,
      x = s * 0.2,
      l = s * 0.098;
    g.tube(
      [
        [1.455, 0.045, 0.06, x * 0.6, 0],
        [1.375, 0.07, 0.074, x * 0.98, 0],
        [1.12, 0.054, 0.058, x, 0],
        [0.83, 0.032, 0.036, x, 0.008]
      ],
      5,
      { mat: M.sleeve, bone: U, us: 4, vs: 4, wf: blend(U, F, 1.09, 1.16) }
    );
    g.tube(
      [
        [0.93, 0.09, 0.1, l * 0.8, 0],
        [0.7, 0.114, 0.124, l * 1.06, 0],
        [0.455, 0.064, 0.07, l, 0],
        [0.07, 0.04, 0.046, l, 0]
      ],
      5,
      { mat: M.hakama, bone: T, us: 3, vs: 3, wf: blend(T, K, 0.44, 0.535) }
    );
    g.surf(
      3,
      1,
      (u, v, p) => {
        p.x = l + (u - 0.5) * 0.095;
        p.y = 0.012 + (u > 0.2 && u < 0.8 ? 0.055 * (1 - v * 0.7) : 0);
        p.z = -0.07 + v * 0.24;
      },
      { mat: M.leather, bone: Ft, flip: true }
    );
  }
  // 頭・陣笠
  g.xf = new THREE.Matrix4().makeTranslation(0, -0.042, 0);
  g.tube(
    [
      [1.72, 0.06, 0.07, 0, 0.004],
      [1.62, 0.084, 0.096, 0, 0.004],
      [1.54, 0.07, 0.08, 0, 0.008],
      [1.45, 0.075, 0.07]
    ],
    6,
    { mat: M.skin, bone: B.head, vs: 0.5 }
  );
  g.tube(
    [
      [1.79, 0.004, 0.004],
      [1.632, 0.23, 0.23]
    ],
    9,
    { mat: M.oke, bone: B.head, us: 3 }
  );
  g.xf = null;
  mark(PART.body);
  g.tube(
    [
      [1.66, 0.012, 0.012],
      [-1.05, 0.014, 0.014]
    ],
    3,
    { mat: M.wood, bone: B.wp, vs: 5 }
  );
  g.tube(
    [
      [1.92, 0.001, 0.001],
      [1.7, 0.017, 0.017]
    ],
    4,
    { mat: M.steel, bone: B.wp }
  );
  mark(PART.spear);
  g.tube(
    [
      [0.78, 0.001, 0.004],
      [0.06, 0.004, 0.015]
    ],
    4,
    { mat: M.steel, bone: B.wp }
  );
  g.tube(
    [
      [0.06, 0.012, 0.017],
      [-0.2, 0.012, 0.017]
    ],
    3,
    { mat: M.wrap, bone: B.wp }
  );
  mark(PART.sword);
  g.tube(
    [
      [0.42, 0.036, 0.036],
      [0.24, 0.032, 0.032],
      [-0.2, 0.016, 0.016]
    ],
    4,
    { mat: M.wood, bone: B.wp }
  );
  mark(PART.torch);
  g.pipe(
    [
      [0, 1.05, -0.165],
      [0, 2.62, -0.235]
    ],
    0.011,
    3,
    { mat: M.wood, bone: B.flag, cap: false }
  );
  g.surf(
    2,
    4,
    (u, v, p) => {
      p.x = 0.008 + u * 0.38;
      p.y = 2.6 - v * 1.02;
      p.z = -0.234;
    },
    { mat: M.flag, bone: B.flag, flip: true }
  );
  mark(PART.flag);
  g.tube(
    [
      [1.0, 0.013, 0.013, 0, 0.012],
      [-0.02, 0.019, 0.019, 0, 0.006]
    ],
    4,
    { mat: M.mail, bone: B.wp }
  );
  g.tube(
    [
      [0.9, 0.014, 0.012, 0, -0.006],
      [-0.05, 0.021, 0.024, 0, -0.018],
      [-0.29, 0.018, 0.034, 0, -0.075]
    ],
    4,
    { mat: M.wood, bone: B.wp }
  );
  mark(PART.gun);
  return { g, part: new Float32Array(part) };
}

/** すぐ近くの足軽（約1300三角形）。遠景と同じ動き・同じ部位番号で差し替える */
export function soldierNear(): { g: Geo; part: Float32Array } {
  const g = warrior('ashigaru', { hi: false, weapon: 'none', flag: false }),
    part: number[] = [],
    mark = (p: number) => {
      while (part.length < g.count) part.push(p);
    };
  mark(PART.body);
  g.tube(
    [
      [1.66, 0.0115, 0.0115],
      [0.4, 0.0125, 0.0125],
      [-1.05, 0.0135, 0.0135]
    ],
    6,
    { mat: M.wood, bone: B.wp, vs: 5 }
  );
  g.tube(
    [
      [1.93, 0.001, 0.001],
      [1.74, 0.0155, 0.009],
      [1.68, 0.009, 0.009]
    ],
    6,
    { mat: M.steel, bone: B.wp }
  );
  g.tube(
    [
      [1.7, 0.015, 0.015],
      [1.58, 0.015, 0.015]
    ],
    6,
    { mat: M.gold, bone: B.wp }
  );
  mark(PART.spear);
  katana(g, { bone: B.wp });
  mark(PART.sword);
  g.tube(
    [
      [0.42, 0.034, 0.034],
      [0.36, 0.04, 0.04],
      [0.24, 0.034, 0.034],
      [-0.2, 0.017, 0.017]
    ],
    7,
    { mat: M.wood, bone: B.wp }
  );
  mark(PART.torch);
  g.pipe(
    [
      [0, 1.02, -0.165],
      [0, 1.45, -0.18],
      [0, 2.62, -0.235]
    ],
    0.01,
    5,
    { mat: M.wood, bone: B.flag, vs: 5 }
  );
  g.pipe(
    [
      [-0.005, 2.6, -0.234],
      [0.39, 2.6, -0.234]
    ],
    0.0065,
    4,
    { mat: M.wood, bone: B.flag }
  );
  g.surf(
    5,
    8,
    (u, v, p) => {
      p.x = 0.008 + u * 0.38;
      p.y = 2.6 - v * 1.02;
      p.z = -0.234;
    },
    { mat: M.flag, bone: B.flag, flip: true }
  );
  mark(PART.flag);
  teppo(g);
  mark(PART.gun);
  return { g, part: new Float32Array(part) };
}

/** 一人称の腕 */
export function viewArms(): Geo {
  const g = new Geo(),
    r = rng(31);
  for (const s of [-1, 1]) buildArm(g, s, true, 2, r);
  return g;
}
/** 手元で見る得物 */
export type Arm = 'katana' | 'yari' | 'naginata' | 'teppo';
export function viewWeapon(w: Arm): Geo {
  const g = new Geo();
  if (w === 'katana') katana(g, { hi: true });
  else if (w === 'yari') yari(g, { hi: true });
  else if (w === 'naginata') naginata(g, { hi: true });
  else teppoView(g);
  return g;
}
/** 他人の手に持たせる得物 */
export function heldWeapon(w: Arm): Geo {
  const g = new Geo();
  if (w === 'katana') katana(g, { hi: true });
  else if (w === 'yari') yari(g, { hi: true });
  else if (w === 'naginata') naginata(g, { hi: true });
  else teppo(g, { hi: true });
  return g;
}

/** 使い回す武者の型（陰りの焼き込みと対）。名のある武将は、伝わる具足の形を写す */
const MAKE = {
  fukushima: { bowl: 'momo', crest: 'suigyu' },
  akazonae: { crest: 'tensho', weapon: 'naginata' },
  honda: { crest: 'kazuno', juzu: true, weapon: 'sasaho' },
  gosho: { bowl: 'zukin', crest: 'shida' },
  ukita: { crest: 'katabami', dou: 'oke', mons: 2 },
  shimazu: { bowl: 'akoda', crest: 'mitsu', mons: 1 },
  sakon: { crest: 'tensho', dou: 'oke', haori: true, sode: false, weapon: 'suyari' },
  sodaisho: { crest: 'tensho', hair: true, dou: 'oke', stitch: true },
  musha: { crest: 'kuwagata', weapon: 'none' }
} as const satisfies Record<string, WarriorOpt>;
export type BodyName = keyof typeof MAKE;
export type VariantName = BodyName | 'body' | 'view';
/** 離れて見る時の軽い形（同じ骨） */
export const lowVariant = (v: BodyName): Geo => warrior('samurai', { ...MAKE[v], hi: false });
export const VARIANTS: Record<VariantName, () => Geo> = {
  ...(Object.fromEntries((Object.keys(MAKE) as BodyName[]).map(k => [k, () => warrior('samurai', MAKE[k])])) as Record<
    BodyName,
    () => Geo
  >),
  body: () => warrior('samurai', { head: false, arms: false, weapon: 'none' }),
  view: () => viewArms()
};

/** 本陣の馬印と篝火。0=金の扇（家康） 1=大一大万大吉の幟（三成） */
export function standard(side: 0 | 1): Geo {
  const g = new Geo(),
    b = 0;
  g.pipe(
    [
      [0, -0.3, 0],
      [0, 2.6, 0],
      [0, side ? 4.9 : 4.3, 0]
    ],
    0.024,
    8,
    { mat: M.wood, bone: b, vs: 9 }
  );
  if (side) {
    g.pipe(
      [
        [-0.02, 4.86, 0],
        [0.78, 4.86, 0]
      ],
      0.013,
      6,
      { mat: M.wood, bone: b }
    );
    g.surf(
      8,
      20,
      (u, v, p) => {
        p.x = 0.02 + u * 0.74;
        p.y = 4.84 - v * 2.55;
        p.z = 0;
      },
      { mat: M.flag, bone: b, flip: true, double: true }
    );
  } else {
    const n = 28;
    g.surf(
      n,
      5,
      (u, v, p) => {
        const a = lerp(-1.28, 1.28, u),
          R = lerp(0.12, 1.1, v),
          f = (Math.round(u * n) & 1) * 0.05 * v;
        p.x = Math.sin(a) * R;
        p.y = 4.2 + Math.cos(a) * R;
        p.z = f;
      },
      { mat: M.gold, bone: b, flip: false, double: true }
    );
    for (let k = 0; k < 10; k++) {
      const a = lerp(-1.28, 1.28, k / 9);
      g.pipe(
        [
          [Math.sin(a) * 0.02, 4.18 + Math.cos(a) * 0.02, 0.03],
          [Math.sin(a) * 1.08, 4.2 + Math.cos(a) * 1.08, 0.056]
        ],
        0.0085,
        4,
        { mat: M.helm, bone: b }
      );
    }
    g.ball([0, 4.2, 0.03], [0.05, 0.05, 0.04], 8, 5, { mat: M.gold, bone: b });
  }
  for (const s of [-1, 1]) {
    const x = s * 2.3;
    for (let k = 0; k < 3; k++) {
      const a = (k * TAU) / 3;
      g.pipe(
        [
          [x + Math.sin(a) * 0.34, -0.1, 0.5 + Math.cos(a) * 0.34],
          [x - Math.sin(a) * 0.07, 1.12, 0.5 - Math.cos(a) * 0.07]
        ],
        0.016,
        5,
        { mat: M.wood, bone: b, vs: 4 }
      );
    }
    for (const [y, r] of [
      [1.0, 0.1],
      [1.1, 0.17],
      [1.22, 0.21]
    ] as const)
      g.pipe(
        Array.from({ length: 13 }, (_, i): V3 => [x + Math.sin((i / 12) * TAU) * r, y, 0.5 + Math.cos((i / 12) * TAU) * r]),
        0.009,
        4,
        { mat: M.mail, bone: b, cap: false }
      );
  }
  return g;
}
