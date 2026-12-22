// 基礎：数学・乱数・ノイズ・ばね
import * as THREE from 'three';

export const PI = Math.PI,
  TAU = PI * 2;
export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** フレームレートに依存しない追従 */
export const damp = (a: number, b: number, k: number, dt: number): number => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrap = (a: number): number => {
  a = (a + PI) % TAU;
  return a < 0 ? a + PI : a - PI;
};
export const dampAng = (a: number, b: number, k: number, dt: number): number => a + wrap(b - a) * (1 - Math.exp(-k * dt));

export type EaseName = 'lin' | 'in' | 'out' | 'io' | 'back' | 'swing' | 'slack';
export const ease: Record<EaseName, (t: number) => number> = {
  lin: t => t,
  in: t => t * t * t,
  out: t => 1 - (1 - t) ** 3,
  io: t => t * t * (3 - 2 * t),
  /** 振り下ろし：当たる所で最も速く、振り抜きながら緩む */
  swing: t => t * t,
  slack: t => t * (2 - t),
  back: t => {
    const c = 1.5;
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
  }
};

export interface Rng {
  (): number;
  r(a: number, b: number): number;
  pick<T>(arr: readonly T[]): T;
}
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const f = (() => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  f.r = (x, y) => x + (y - x) * f();
  f.pick = arr => arr[Math.floor(f() * arr.length)]!;
  return f;
}
/** 演出用の乱数（1600年9月15日） */
export const R = rng(16000915);
export const rand = (a: number, b: number): number => a + (b - a) * R();

/** 減衰ばね（追従と揺り戻し） */
export class Spring {
  s = 0;
  t: number;
  constructor(
    public v = 0,
    public k = 120,
    public d = 14
  ) {
    this.t = v;
  }
  step(dt: number): number {
    let h = Math.min(dt, 0.05);
    while (h > 0) {
      const q = Math.min(h, 0.008);
      this.s += ((this.t - this.v) * this.k - this.s * this.d) * q;
      this.v += this.s * q;
      h -= q;
    }
    return this.v;
  }
  kick(s: number): void {
    this.s += s;
  }
  set(v: number): void {
    this.v = this.t = v;
    this.s = 0;
  }
}

/** sRGB 16進 → 線形RGB */
export function lin(hex: number): THREE.Vector3 {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return new THREE.Vector3(f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255));
}

/** 周期タイルの勾配ノイズ（-1..1 付近） */
export function tileNoise(size: number, freq: number, seed: number): Float32Array {
  const r = rng(seed),
    g = new Float32Array(freq * freq * 2);
  for (let i = 0; i < freq * freq; i++) {
    const a = r() * TAU;
    g[i * 2] = Math.cos(a);
    g[i * 2 + 1] = Math.sin(a);
  }
  const out = new Float32Array(size * size),
    k = freq / size;
  const d = (ix: number, iy: number, dx: number, dy: number) => {
    const i = (iy * freq + ix) * 2;
    return g[i]! * dx + g[i + 1]! * dy;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x * k,
        v = y * k,
        x0 = u | 0,
        y0 = v | 0,
        fx = u - x0,
        fy = v - y0,
        x1 = (x0 + 1) % freq,
        y1 = (y0 + 1) % freq;
      const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
        sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      out[y * size + x] =
        lerp(lerp(d(x0, y0, fx, fy), d(x1, y0, fx - 1, fy), sx), lerp(d(x0, y1, fx, fy - 1), d(x1, y1, fx - 1, fy - 1), sx), sy) * 1.5;
    }
  return out;
}
export function tileFbm(size: number, freq: number, oct: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let a = 0.5;
  for (let o = 0; o < oct; o++, a *= 0.52) {
    const n = tileNoise(size, freq << o, seed + o * 17);
    for (let i = 0; i < out.length; i++) out[i]! += n[i]! * a;
  }
  return out;
}

export interface NoiseData {
  d: Uint8Array;
  S: number;
}
/** 共通ノイズ画像 R:大きな雲形 G:細かい別種 B:筋 A:白色 */
export function makeNoiseTexture(): { tex: THREE.DataTexture; data: NoiseData } {
  const S = 256,
    a = tileFbm(S, 4, 5, 3),
    b = tileFbm(S, 8, 4, 91),
    c = tileFbm(S, 16, 3, 55),
    r = rng(7),
    d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = clamp(a[i]! * 0.95 + 0.5) * 255;
    d[i * 4 + 1] = clamp(b[i]! * 0.95 + 0.5) * 255;
    d[i * 4 + 2] = clamp(1 - Math.abs(c[i]!) * 2.6) * 255;
    d[i * 4 + 3] = r() * 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  tileable(t);
  return { tex: t, data: { d, S } };
}
export function tileable(t: THREE.Texture, wrapMode: THREE.Wrapping = THREE.RepeatWrapping, aniso = 1): void {
  t.wrapS = t.wrapT = wrapMode;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
}

/** 端末の軽い記憶（使えなくても動く） */
export const store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem('sekigahara:' + k);
      return v == null ? d : (JSON.parse(v) as T);
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown): void {
    try {
      localStorage.setItem('sekigahara:' + k, JSON.stringify(v));
    } catch {
      /* 保存できない環境では何もしない */
    }
  }
};
