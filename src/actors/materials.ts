// 甲冑の模様（威・鎖・布・柄巻・刃文…）、隊ごとの配色、旗印、武者の質感
import * as THREE from 'three';
import { clamp, lerp, smooth, rng, tileNoise, tileable, lin, TAU } from '../core/math';
import { M, NB } from './model';
import { uni, COMMON, COMMON_V, sm } from '../render/glsl';

// ---- 模様 ----  R,G=法線 B=副色の割合 A=くぼみ
export function patternTexture(): THREE.DataArrayTexture {
  const S = 256,
    L = 12,
    d = new Uint8Array(S * S * 4 * L),
    n1 = tileNoise(S, 8, 5),
    n2 = tileNoise(S, 32, 6),
    n3 = tileNoise(S, 64, 8),
    h = new Float32Array(S * S),
    m = new Float32Array(S * S),
    c = new Float32Array(S * S);
  const fr = (x: number) => x - Math.floor(x),
    N = (i: number) => n1[i]! * 0.5 + n2[i]! * 0.3 + n3[i]! * 0.2;
  const F: ((u: number, v: number, i: number) => void)[] = [
    (_u, _v, i) => {
      h[i] = n2[i]! * 0.12 + (n3[i]! > 0.5 ? -0.25 : 0);
      m[i] = 0;
      c[i] = 0.92 + n1[i]! * 0.16;
    }, // 0 漆
    (u, v, i) => {
      // 1 威糸と小札
      const k = fr(u * 4),
        cord = smooth(0.1, 0.2, k) * smooth(0.9, 0.8, k),
        up = smooth(0.6, 0.54, v),
        tw = Math.sin((u * 4 + v * 5) * TAU) * 0.1,
        sc = 1 - Math.abs(fr(u * 8) - 0.5) * 2;
      m[i] = cord * up;
      h[i] = m[i]! * (0.75 + tw + (1 - Math.abs(k - 0.5) * 2) * 0.35) + (1 - up) * (0.35 + sc * 0.3) * smooth(1, 0.93, v);
      c[i] = lerp(0.5, 1, Math.max(cord * up, 1 - up)) * lerp(0.72, 1, smooth(0, 0.12, v));
    },
    (u, v, i) => {
      const a = fr(u * 12),
        b = fr(v * 12 + (Math.floor(u * 12) & 1) * 0.5),
        r = Math.hypot(a - 0.5, b - 0.5),
        q = Math.exp(-((r - 0.33) ** 2) * 130);
      h[i] = q * 0.9;
      m[i] = 0;
      c[i] = 0.32 + q * 0.75;
    }, // 2 鎖
    (u, v, i) => {
      const a = Math.sin(u * 48 * TAU),
        b = Math.sin(v * 48 * TAU),
        w = (Math.floor(u * 48) + Math.floor(v * 48)) & 1;
      h[i] = (w ? Math.abs(a) : Math.abs(b)) * 0.35 + N(i) * 1.1;
      m[i] = smooth(0.1, 0.5, n1[i]!) * 0.35;
      c[i] = 0.86 + N(i) * 0.5;
    }, // 3 布
    (u, v, i) => {
      // 4 麻の葉の織り
      const y = v * 4,
        x = u * 4 + (Math.floor(y) & 1) * 0.5,
        a = fr(x) - 0.5,
        b = fr(y) - 0.5,
        r = Math.hypot(a, b),
        t = Math.atan2(b, a),
        s = Math.abs(Math.cos(t * 3)),
        q = smooth(0.05, 0.0, Math.abs(r - 0.43 * s)) + smooth(0.035, 0, Math.abs(Math.sin(t * 3)) * r) * smooth(0.46, 0.3, r);
      m[i] = clamp(q) * 0.8;
      h[i] = Math.sin(u * 64 * TAU) * Math.sin(v * 64 * TAU) * 0.16 + N(i) * 0.7 + m[i]! * 0.15;
      c[i] = 0.9 + N(i) * 0.3;
    },
    (_u, _v, i) => {
      h[i] = Math.abs(n2[i]!) * 0.9 + n3[i]! * 0.35;
      m[i] = 0;
      c[i] = 0.8 + Math.abs(n2[i]!) * 0.35;
    }, // 5 革
    (u, v, i) => {
      const a = fr(u + v) - 0.5,
        b = fr(u - v) - 0.5,
        q = Math.max(Math.abs(a), Math.abs(b)),
        o = smooth(0.3, 0.24, Math.abs(a) + Math.abs(b) - 0.02);
      m[i] = o;
      h[i] = (1 - o) * (0.8 + Math.sin((u * 2 + v * 14) * TAU) * 0.12 - q * 0.3) + o * (Math.abs(n3[i]!) * 0.5);
      c[i] = lerp(1, 0.66, o) * (0.92 + n2[i]! * 0.2);
    }, // 6 柄巻
    (u, v, i) => {
      const k = fr(u),
        e = Math.exp(-((k - 0.5) ** 2) * 260),
        rv = Math.exp(-((k - 0.5) ** 2 * 900 + (fr(v * 8) - 0.5) ** 2 * 24));
      h[i] = e * 1.1 + rv * 0.5 + n2[i]! * 0.06;
      m[i] = clamp(e * 0.7);
      c[i] = 0.84 + e * 0.3;
    }, // 7 筋兜
    (u, _v, i) => {
      const g = Math.sin((u * 7 + n1[i]! * 1.6 + n2[i]! * 0.3) * TAU);
      h[i] = g * 0.16 + n3[i]! * 0.12;
      m[i] = smooth(0.1, 0.9, g * 0.5 + 0.5) * 0.5;
      c[i] = 0.84 + g * 0.1;
    }, // 8 木
    (u, v, i) => {
      const a = Math.sin((u * 14 + v * 14) * TAU),
        b = Math.sin((u * 14 - v * 14) * TAU);
      h[i] = Math.max(a, b) * 0.6 + n3[i]! * 0.4;
      m[i] = 0;
      c[i] = 0.7 + Math.max(a, b) * 0.3;
    }, // 9 藁
    (u, v, i) => {
      const e = Math.abs(u - 0.5),
        hm = 0.105 + 0.035 * Math.sin(v * 9 * TAU + Math.sin(v * 5 * TAU) * 2.2) + n2[i]! * 0.03,
        t = smooth(hm + 0.012, hm - 0.012, e),
        line = Math.exp(-((e - hm) ** 2) * 6000);
      m[i] = clamp(t * 0.8 + line * 0.6);
      h[i] = n3[i]! * 0.02;
      c[i] = 0.88 + t * 0.2 + n2[i]! * 0.06;
    }, // 10 刃文
    (_u, _v, i) => {
      h[i] = N(i) * 0.5;
      m[i] = smooth(0.05, 0.5, n1[i]!) * 0.3;
      c[i] = 0.95 + N(i) * 0.1;
    } // 11 肌
  ];
  for (let l = 0; l < L; l++) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) F[l]!(x / S, y / S, y * S + x);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = y * S + x,
          o = (l * S * S + i) * 4,
          gx = h[y * S + ((x + S - 1) % S)]! - h[y * S + ((x + 1) % S)]!,
          gy = h[((y + S - 1) % S) * S + x]! - h[((y + 1) % S) * S + x]!,
          q = 1 / Math.hypot(gx, gy, 0.55);
        d[o] = (gx * q * 0.5 + 0.5) * 255;
        d[o + 1] = (gy * q * 0.5 + 0.5) * 255;
        d[o + 2] = clamp(m[i]!) * 255;
        d[o + 3] = clamp(c[i]!) * 255;
      }
  }
  const t = new THREE.DataArrayTexture(d, S, S, L);
  t.format = THREE.RGBAFormat;
  tileable(t, THREE.RepeatWrapping, 4);
  return t;
}

// ---- 装い ----  旗印と具足の色。東軍は白地に三つ葉、西軍は黒地に大一大万大吉
export interface Look {
  lac: number;
  lace: number;
  cloth: number;
  slv: number;
  cord: number;
  helm: number;
  crest: number;
  oke?: number;
  mask?: number;
  wood?: number;
  wrap?: number;
  hair?: number;
  haori?: number;
  /** 札と前立の金属らしさ（銀塗、朱塗など） */ lacMetal?: number;
  crestMetal?: number;
  flag: 0 | 1 | 2 | 3;
}
export const LOOKS = {
  east: {
    lac: 0x23201c,
    lace: 0x8c8570,
    cloth: 0x4f5a62,
    slv: 0x7c8a92,
    cord: 0xe6e0d0,
    helm: 0x26231f,
    crest: 0xc9a24a,
    oke: 0x2b2824,
    flag: 0
  },
  west: {
    lac: 0x17161a,
    lace: 0x5c2a1c,
    cloth: 0x2b2724,
    slv: 0x4a3f36,
    cord: 0x9a8560,
    helm: 0x111114,
    crest: 0xc9a24a,
    oke: 0x18171a,
    flag: 1
  },
  // ---- 東軍 ----
  /** 福島正則：黒漆の桃形兜に金の大水牛の脇立（黒田長政と取り替えた兜の形）。具足の色は演出 */
  fukushima: {
    lac: 0x17191d,
    lace: 0x2f5876,
    cloth: 0x333a42,
    slv: 0x4b5b66,
    cord: 0xe4dcc8,
    helm: 0x0f1013,
    crest: 0xe0ac3e,
    mask: 0x2a1a14,
    flag: 0
  },
  /** 井伊直政：朱の具足に金の天衝 */
  akazonae: {
    lac: 0x6b0f07,
    lace: 0x93200f,
    cloth: 0x34110d,
    slv: 0x561810,
    cord: 0xd6b05a,
    helm: 0x6d0e06,
    crest: 0xe0ac38,
    mask: 0x420c07,
    wood: 0x2a0f0a,
    flag: 0
  },
  /** 本多忠勝：黒糸威の胴丸具足、黒漆の鹿角と獅噛、金箔押の大数珠 */
  honda: {
    lac: 0x0f0f11,
    lace: 0x191a1e,
    cloth: 0x23211f,
    slv: 0x35322e,
    cord: 0x6e5a3a,
    helm: 0x0b0b0d,
    crest: 0xd9a93a,
    mask: 0x0f0d0c,
    wood: 0x140d0a,
    flag: 0
  },
  /** 徳川家康：黒漆の大黒頭巾形兜に歯朶の前立 */
  gosho: {
    lac: 0x14110e,
    lace: 0x1d1a17,
    cloth: 0x28241e,
    slv: 0x3d372c,
    cord: 0xb8964c,
    helm: 0x100e0c,
    crest: 0xe3b04a,
    mask: 0x15110e,
    flag: 0
  },
  // ---- 西軍 ----
  /** 宇喜多秀家：黒漆塗に桐紋を散らした五枚胴、剣片喰の前立 */
  ukita: {
    lac: 0x141318,
    lace: 0x3c2c52,
    cloth: 0x2a2433,
    slv: 0x57456b,
    cord: 0xe0c07a,
    helm: 0x0e0d11,
    crest: 0xe2b44c,
    oke: 0x0f0e12,
    mask: 0x17120f,
    flag: 2
  },
  /** 島津義弘：紺糸威の胴丸に丸に十字の紋、阿古陀形の兜 */
  shimazu: {
    lac: 0x14161b,
    lace: 0x22365f,
    cloth: 0x5f5846,
    slv: 0x8d8468,
    cord: 0xe8dcc0,
    helm: 0x111216,
    crest: 0xe0b04a,
    mask: 0x241310,
    flag: 3
  },
  /** 島左近：朱の天衝、溜塗の胴、浅葱木綿の羽織（『常山紀談』の話による） */
  sakon: {
    lac: 0x32110a,
    lace: 0x4a2c1c,
    cloth: 0x2c2a28,
    slv: 0x4c4238,
    cord: 0xc9b27a,
    helm: 0x230c08,
    crest: 0x8c1d0e,
    crestMetal: 0,
    oke: 0x3a130a,
    haori: 0x3a7aa0,
    mask: 0x1d0d0a,
    wood: 0x120a08,
    flag: 1
  },
  /** 石田三成：乱髪に金の天衝、溜塗の韋で包み斜めに綴じた胴、銀の草摺 */
  sodaisho: {
    lac: 0x8f959a,
    lacMetal: 0.55,
    lace: 0x5a6068,
    cloth: 0x1e2230,
    slv: 0x323a4e,
    cord: 0x7a5534,
    helm: 0x0f1014,
    crest: 0xd9a93a,
    oke: 0x35110a,
    mask: 0x111114,
    hair: 0x2a211b,
    flag: 1
  },
  /** 自分と友人の武者 */
  playerW: {
    lac: 0x141316,
    lace: 0x5a2018,
    cloth: 0x26221f,
    slv: 0x3f3229,
    cord: 0xb79a5e,
    helm: 0x101013,
    crest: 0xc7bfae,
    wrap: 0x241512,
    flag: 1
  },
  player: {
    lac: 0x1d1e21,
    lace: 0x7d8488,
    cloth: 0x39434c,
    slv: 0x4c5b66,
    cord: 0xdad4c4,
    helm: 0x1a1b1e,
    crest: 0xc9a24a,
    wrap: 0x14202e,
    flag: 0
  }
} as const satisfies Record<string, Look>;
export type LookName = keyof typeof LOOKS;
export const LOOK_ID = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, i])) as Record<LookName, number>;

/** 旗印。0=東軍（白・三つ葉） 1=西軍（黒・大一大万大吉） 2=桐（宇喜多秀家の具足） 3=丸に十字（島津）。紋の抜き型は透明度に入れる */
export function flagTexture(font: string): THREE.DataArrayTexture {
  const W = 128,
    H = 256,
    NL = 4,
    d = new Uint8Array(W * H * 4 * NL),
    cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  const aoi = (x: number, y: number, r: number) => {
    // 三つ葉の紋（円に葉三枚の簡略形）
    g.lineWidth = r * 0.11;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.stroke();
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(x, y);
      g.rotate((i * TAU) / 3);
      g.beginPath();
      g.moveTo(0, -r * 0.06);
      g.bezierCurveTo(-r * 0.62, -r * 0.16, -r * 0.56, -r * 0.86, 0, -r * 0.74);
      g.bezierCurveTo(r * 0.56, -r * 0.86, r * 0.62, -r * 0.16, 0, -r * 0.06);
      g.fill();
      g.restore();
    }
  };
  const dai = (cols: 1 | 2, x: number, y: number, s: number, st: number) => {
    g.font = `900 ${s}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [...'大一大万大吉'].forEach((t, i) =>
      cols === 1 ? g.fillText(t, x, y + i * st) : g.fillText(t, x + (i & 1 ? 0.5 : -0.5) * s * 1.08, y + (i >> 1) * st)
    );
  };
  const kiri = (x: number, y: number, r: number) => {
    // 五三桐
    const leaf = (cx: number, cy: number, a: number, s: number) => {
      g.save();
      g.translate(cx, cy);
      g.rotate(a);
      g.beginPath();
      g.moveTo(0, -s * 0.34);
      g.bezierCurveTo(-s * 0.3, -s * 0.44, -s * 0.56, -s * 0.2, -s * 0.42, s * 0.02);
      g.bezierCurveTo(-s * 0.6, s * 0.16, -s * 0.4, s * 0.42, -s * 0.16, s * 0.36);
      g.lineTo(0, s * 0.66);
      g.lineTo(s * 0.16, s * 0.36);
      g.bezierCurveTo(s * 0.4, s * 0.42, s * 0.6, s * 0.16, s * 0.42, s * 0.02);
      g.bezierCurveTo(s * 0.56, -s * 0.2, s * 0.3, -s * 0.44, 0, -s * 0.34);
      g.fill();
      g.restore();
    };
    leaf(x, y + r * 0.3, 0, r * 0.92);
    leaf(x - r * 0.62, y + r * 0.22, 0.75, r * 0.78);
    leaf(x + r * 0.62, y + r * 0.22, -0.75, r * 0.78);
    const spike = (sx: number, n: number, h: number) => {
      g.lineWidth = r * 0.05;
      g.beginPath();
      g.moveTo(x + sx * 0.35, y + r * 0.02);
      g.lineTo(x + sx, y - h);
      g.stroke();
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0;
        g.beginPath();
        g.arc(x + lerp(sx * 0.55, sx, t) + (i === n - 1 ? 0 : (i & 1 ? 1 : -1) * r * 0.1), y - lerp(h * 0.25, h, t), r * 0.115, 0, TAU);
        g.fill();
      }
    };
    spike(0, 5, r * 0.9);
    spike(-r * 0.52, 3, r * 0.58);
    spike(r * 0.52, 3, r * 0.58);
  };
  const juji = (x: number, y: number, r: number) => {
    g.lineWidth = r * 0.2;
    g.beginPath();
    g.arc(x, y, r * 0.9, 0, TAU);
    g.stroke();
    g.lineWidth = r * 0.3;
    g.beginPath();
    g.moveTo(x - r * 0.86, y);
    g.lineTo(x + r * 0.86, y);
    g.moveTo(x, y - r * 0.86);
    g.lineTo(x, y + r * 0.86);
    g.stroke();
  }; // 丸に十字
  for (let l = 0; l < NL; l++) {
    const r = rng(l + 5),
      bg = l === 1 ? '#121215' : '#e9e5d9',
      fg = l === 1 ? '#ece7d8' : '#15130f',
      mark = l === 2 ? kiri : l === 3 ? juji : aoi;
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = g.strokeStyle = fg;
    if (l === 1) dai(1, 64, 30, 42, 40);
    else {
      mark(64, 62, 46);
      mark(64, 176, 46);
    }
    const im = g.getImageData(0, 0, W, H).data;
    g.clearRect(0, 0, W, H);
    g.fillStyle = g.strokeStyle = '#fff';
    if (l === 1) dai(2, 64, 24, 44, 41);
    else mark(64, 64, l === 2 ? 58 : 54);
    const mk = g.getImageData(0, 0, W, H).data,
      o = l * W * H * 4;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4,
          st = 1 - 0.22 * clamp((y / H - 0.55) * 1.6 + (r() - 0.5) * 0.3) - r() * 0.05;
        for (let q = 0; q < 3; q++) d[o + i + q] = im[i + q]! * st;
        d[o + i + 3] = mk[i + 3]!;
      }
  }
  const t = new THREE.DataArrayTexture(d, W, H, NL);
  t.format = THREE.RGBAFormat;
  tileable(t, THREE.ClampToEdgeWrapping, 4);
  return t;
}

// ---- 配色表：素材ごとに [色,金属] [副色,つや] [模様,横倍率,縦倍率,凹凸] ----
const PW = 21;
export function paletteTexture(): THREE.DataTexture {
  const list: Look[] = Object.values(LOOKS),
    d = new Float32Array(PW * 3 * list.length * 4);
  list.forEach((c, li) => {
    const put = (m: number, a: number, metal: number, b: number, gloss: number, layer: number, us = 1, vs = 1, bump = 1) => {
      const A = lin(a),
        Bb = lin(b),
        o = (li * 3 * PW + m) * 4;
      d.set([A.x, A.y, A.z, metal], o);
      d.set([Bb.x, Bb.y, Bb.z, gloss], o + PW * 4);
      d.set([layer, us, vs, bump], o + PW * 8);
    };
    put(M.plate, c.lac, c.lacMetal ?? 0, c.lace, 0.72, 1, 0.25, 1, 1);
    put(M.hakama, c.cloth, 0, c.lace, 0.12, 3, 1, 1, 0.9);
    put(M.sleeve, c.slv, 0, c.cord, 0.14, 4, 1, 1, 0.7);
    put(M.mail, 0x4a4b4e, 0.9, 0x4a4b4e, 0.5, 2, 1.4, 1.4, 1.2);
    put(M.gold, 0xc79a42, 1, 0xc79a42, 0.66, 0, 1, 1, 0.4);
    put(M.steel, 0xb9c0c6, 1, 0xf4f6f6, 0.86, 10, 1, 1, 0.2);
    put(M.leather, 0x1f1a17, 0, 0x1f1a17, 0.34, 5, 1, 1, 0.8);
    put(M.skin, 0x9a6a4a, 0, 0x7a4630, 0.3, 11, 1, 1, 0.3);
    put(M.cord, c.cord, 0, c.lace, 0.2, 3, 1, 1, 0.8);
    put(M.mask, c.mask ?? 0x241614, 0.15, 0x5a1a12, 0.62, 0, 1, 1, 0.5);
    put(M.straw, 0xc9b88a, 0, 0xc9b88a, 0.1, 9, 1, 1, 0.7);
    put(M.wood, c.wood ?? 0x3b2416, 0, 0x5a3a22, 0.48, 8, 1, 1, 0.5);
    put(M.flag, 0xffffff, 0, 0xffffff, 0.05, 3, 3, 6, 0.4);
    put(M.helm, c.helm, 0.25, c.crest, 0.78, 7, 1, 1, 0.8);
    put(M.crest, c.crest, c.crestMetal ?? 1, c.crest, 0.74, 0, 1, 1, 0.3);
    put(M.haori, c.haori ?? c.cloth, 0, c.haori ?? c.lace, 0.08, 3, 1, 1, 0.7);
    put(M.wrap, c.wrap ?? 0x14161b, 0, 0xcfc6b0, 0.28, 6, 1, 1, 1.1);
    put(M.mon, c.crest, 0.6, c.crest, 0.5, 0, 1, 1, 0.3);
    put(M.oke, c.oke ?? c.helm, 0.1, c.crest, 0.74, 0, 1, 1, 0.6);
    put(M.hair, c.hair ?? 0x1a1512, 0, 0x4a3c30, 0.36, 8, 3, 0.5, 1.2);
    put(M.stock, 0x3a1f0f, 0, 0x241207, 0.22, 8, 1, 0.35, 0.35);
  });
  const t = new THREE.DataTexture(d, PW, 3 * list.length, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

const PAL_V = `uniform highp sampler2D uPal; flat varying vec4 vA,vB,vC; flat varying float vMat;
void pal(float m,float row){int y=int(row+.5)*3,x=int(m+.5); vA=texelFetch(uPal,ivec2(x,y),0); vB=texelFetch(uPal,ivec2(x,y+1),0); vC=texelFetch(uPal,ivec2(x,y+2),0); vMat=m;}`;
// 甲冑の質感（主役・自分の腕・兵の近景で共通）
export const SURF_F = `
uniform highp sampler2DArray uPat,uFlagT; flat varying vec4 vA,vB,vC; flat varying float vMat; varying vec3 vP,vN; varying vec2 vUv; varying float vAO;
vec3 armor(float clan,float sh){
  vec3 V=normalize(cameraPosition-vP),N=normalize(vN); if(dot(N,V)<-.15&&!gl_FrontFacing)N=-N;
  vec2 uv=vUv*vC.yz; vec4 pt=texture(uPat,vec3(uv,vC.x)); vec3 base=mix(vA.rgb,vB.rgb,pt.b); float metal=vA.a,gl=vB.a,ao=vAO;
  if(vMat>11.5&&vMat<12.5) base=pow(texture(uFlagT,vec3(vUv,clan)).rgb,vec3(2.2))*.82;
#ifdef BUMP
  vec3 dx=dFdx(vP),dy=dFdy(vP); vec2 du=dFdx(uv),dv=dFdy(uv); vec3 a=cross(dy,N),b=cross(N,dx),T=a*du.x+b*dv.x,Bt=a*du.y+b*dv.y; float im=inversesqrt(max(max(dot(T,T),dot(Bt,Bt)),1e-14));
  vec2 nn=(pt.rg*2.-1.)*vC.w; N=normalize(T*im*nn.x+Bt*im*nn.y+N);
#endif
  float cav=mix(1.,pt.a,.9); ao*=cav; float nl=dot(N,uSunDir),df=max(nl*.86+.14,0.)*sh,rough=1.-gl,nv=max(dot(N,V),0.);
  vec3 R=reflect(-V,N),H=normalize(V+uSunDir); vec3 F0=mix(vec3(.045),base,metal),F=F0+(1.-F0)*pow(1.-nv,5.)*gl;
  float e=exp2(gl*9.+1.),sp=min(pow(max(dot(N,H),0.),e)*(e+2.)*.11,4.5)*max(nl,0.)*sh;
  vec3 c=base*(1.-metal*.9)*(uSunCol*df+hemi(N)*ao*1.05)+F*envCol(R,rough)*ao*mix(.55,1.,gl)+F0*uSunCol*sp;
  c+=uHor*pow(1.-nv,3.5)*.16*ao+(base+.04)*flashLit(vP,N);
  if(vMat>11.5&&vMat<12.5) c+=base*uSunCol*max(-nl,0.)*.55;
  return c;
}`;

// 主役級の武者（骨はユニフォームで渡す）
export interface ActorTextures {
  pal: THREE.DataTexture;
  pat: THREE.DataArrayTexture;
  flag: THREE.DataArrayTexture;
}
export const actorTextures = (font: string): ActorTextures => ({ pal: paletteTexture(), pat: patternTexture(), flag: flagTexture(font) });
export function heroMaterial(tex: ActorTextures, look: LookName, defs: Record<string, number> = {}): THREE.ShaderMaterial {
  return sm({
    uniforms: uni({
      uB: { value: new Float32Array(NB * 12) },
      uPal: { value: tex.pal },
      uPat: { value: tex.pat },
      uFlagT: { value: tex.flag },
      uRow: { value: LOOK_ID[look] },
      uClan: { value: LOOKS[look].flag },
      uWave: { value: new THREE.Vector4(1, 0, 0, 0) },
      uDis: { value: 0 },
      uGlint: { value: new THREE.Vector4() },
      uDark: { value: 0 },
      uProj: { value: new THREE.Matrix4() }
    }),
    defines: Object.assign({ BUMP: 1 }, defs),
    side: THREE.DoubleSide,
    vertexShader:
      COMMON_V +
      PAL_V +
      `
attribute vec4 aBone; attribute float aAO; uniform vec4 uB[${NB * 3}]; uniform float uRow; uniform vec4 uWave; uniform mat4 uProj; varying vec3 vP,vN; varying vec2 vUv; varying float vAO; varying vec3 vL;
vec3 bp(int b,vec4 p){return vec3(dot(uB[b*3],p),dot(uB[b*3+1],p),dot(uB[b*3+2],p));}
void main(){
  int a=int(aBone.x+.5),b=int(aBone.y+.5); vec4 p=vec4(position,1.),n=vec4(normal,0.); vec3 q=bp(a,p),m=bp(a,n);
  if(aBone.z<.999){q=mix(bp(b,p),q,aBone.z);m=mix(bp(b,n),m,aBone.z);}
  if(aBone.w>11.5&&aBone.w<12.5){float s=uv.x,t=uTime*(5.+uWave.x*5.)+uWave.y; vec3 w=vec3(uB[a*3].x,uB[a*3+1].x,uB[a*3+2].x),z=vec3(uB[a*3].z,uB[a*3+1].z,uB[a*3+2].z); q+=z*(sin(t-s*5.+uv.y*3.)*.05+sin(t*1.7-s*9.-uv.y*5.)*.02)*s*(1.+uWave.x); q-=w*s*s*.05*uWave.x; m+=w*cos(t-s*5.+uv.y*3.)*.45*s;}
  // 遠くの刃が1画素より細くなって途切れないよう、距離に応じて太らせる
  if(aBone.w>4.5&&aBone.w<5.5) q+=normalize(m)*distance((modelMatrix*vec4(q,1.)).xyz,cameraPosition)*.00075;
  vL=q; vec4 wp=modelMatrix*vec4(q,1.); vP=wp.xyz; vN=mat3(modelMatrix)*m; vUv=uv; vAO=aAO; pal(aBone.w,uRow);
#ifdef VIEW
  gl_Position=uProj*viewMatrix*wp; gl_Position.z=gl_Position.z*.08-gl_Position.w*.92;   // 自分の腕は常に手前
#else
  gl_Position=projectionMatrix*viewMatrix*wp;
#endif
}`,
    fragmentShader:
      COMMON +
      SURF_F +
      `
uniform float uClan,uDis,uDark; uniform vec4 uGlint; varying vec3 vL;
void main(){
  if(uDis>.0){float n=texture2D(uNoise,vL.xy*.9+vL.z).g; if(n<uDis) discard;}
  if(vMat>15.5&&vMat<16.5&&texture(uFlagT,vec3(vUv*vec2(1.,-.5)+vec2(0.,.5),uClan)).a<.5) discard;
  vec3 c=armor(uClan,1.); c*=1.-uDark;
  if(vMat>4.5&&vMat<5.5&&uGlint.w>0.) c+=uGlint.rgb*uGlint.w*(.35+2.4*exp(-pow((vUv.y-fract(uGlint.w*1.4)*1.2)*7.,2.)));
  gl_FragColor=vec4(enc(applyFog(c,vP)),1.);
}`
  });
}

/** 背景の兵：骨の行列をテクスチャから読み、持ち物は部位番号で出し分ける */
export const SURF_CROWD = {
  vert: (nb: number) =>
    PAL_V +
    `
attribute vec4 aBone,aAnim,aKind; attribute float aPart; uniform highp sampler2D uAnim; varying vec3 vP,vN; varying vec2 vUv; varying float vAO; flat varying float vClan;
vec3 bp(int b,int r,vec4 p){return vec3(dot(texelFetch(uAnim,ivec2(b*3,r),0),p),dot(texelFetch(uAnim,ivec2(b*3+1,r),0),p),dot(texelFetch(uAnim,ivec2(b*3+2,r),0),p));}
void main(){
  float k=aKind.x; vP=vec3(0.);vN=vec3(0.,1.,0.);vUv=uv;vAO=1.;vClan=aKind.z; pal(aBone.w,aAnim.w);
  // 得物の種類（0槍 1刀 2松明 3鉄砲 9素手）に合う部位だけを出す
  if(aPart>.5&&(aPart>3.5&&aPart<4.5?(k>2.5&&k<3.5):abs((aPart>4.5?3.:aPart-1.)-k)>.5)){gl_Position=vec4(2.,2.,2.,1.);return;}
  int a=int(aBone.x+.5),b=int(aBone.y+.5),r0=int(aAnim.x+.5),r1=int(aAnim.y+.5); vec4 p=vec4(position,1.),n=vec4(normal,0.); // 骨数 ${nb}
  vec3 q=mix(bp(a,r0,p),bp(a,r1,p),aAnim.z),m=mix(bp(a,r0,n),bp(a,r1,n),aAnim.z);
  if(aBone.z<.99){q=mix(mix(bp(b,r0,p),bp(b,r1,p),aAnim.z),q,aBone.z);}
  if(aPart>3.5&&aPart<4.5){float s=uv.x,t=uTime*(5.5+aKind.w)+aKind.y*40.; q.z+=(sin(t-s*5.+uv.y*3.)*.06+sin(t*1.7-s*9.)*.02)*s*step(11.5,aBone.w)*step(aBone.w,12.5); m.x+=cos(t-s*5.)*.5*s;}
  vAO=mix(.5,1.,smoothstep(.0,1.15,q.y)); vec4 wp=instanceMatrix*vec4(q,1.); vP=wp.xyz; vN=mat3(instanceMatrix)*m; gl_Position=projectionMatrix*viewMatrix*wp;
}`,
  frag: `
uniform highp sampler2DArray uPat,uFlagT; flat varying vec4 vA,vB,vC; flat varying float vMat,vClan; varying vec3 vP,vN; varying vec2 vUv; varying float vAO;
void main(){
  vec3 V=normalize(cameraPosition-vP),N=normalize(vN); if(!gl_FrontFacing)N=-N;
  vec4 pt=texture(uPat,vec3(vUv*vC.yz,vC.x)); vec3 base=mix(vA.rgb,vB.rgb,pt.b); float ao=vAO*mix(1.,pt.a,.7); bool fl=vMat>11.5&&vMat<12.5;
  if(fl){base=pow(texture(uFlagT,vec3(vUv,vClan)).rgb,vec3(2.2))*.8;ao=1.;}
  float nl=dot(N,uSunDir); vec3 c=base*(1.-vA.a*.7)*(uSunCol*max(nl*.8+.2,0.)+hemi(N)*ao); 
  c+=mix(vec3(.05),base,vA.a)*envCol(reflect(-V,N),1.-vB.a)*ao*vB.a+uHor*pow(1.-max(dot(N,V),0.),3.)*.14*ao+(base+.03)*flashLit(vP,N); if(fl)c+=base*uSunCol*max(-nl,0.)*.5;
  gl_FragColor=vec4(enc(applyFog(c,vP)),1.);
}`
};
