// 端末に合わせた描画の重さ。画素比は最大2.0、実際の描画画素数にも上限を置く
export type Tier = 'low' | 'mid' | 'high';
export interface Quality {
  tier: Tier;
  lod: number;
  msaa: number;
  bloom: boolean;
  maxPx: number;
  grass: number;
  grassR: number;
  army: number;
  near: number;
  rain: number;
  smoke: number;
  hero: number;
}
export const MAX_DPR = 2.0;
/** 自分たちの周りで戦う兵の数（片方の軍）。友人の端末とそろえるため画質に関わらず同じ */
export const LINE = 42;
export const TIERS: Record<Tier, Quality> = {
  low: {
    tier: 'low',
    lod: 28,
    msaa: 0,
    bloom: false,
    maxPx: 4.2e5,
    grass: 800,
    grassR: 12,
    army: 280,
    near: 12,
    rain: 260,
    smoke: 14,
    hero: 0
  },
  mid: {
    tier: 'mid',
    lod: 34,
    msaa: 2,
    bloom: true,
    maxPx: 7.2e5,
    grass: 1700,
    grassR: 17,
    army: 460,
    near: 24,
    rain: 420,
    smoke: 22,
    hero: 1
  },
  high: {
    tier: 'high',
    lod: 42,
    msaa: 4,
    bloom: true,
    maxPx: 1.5e6,
    grass: 4000,
    grassR: 24,
    army: 740,
    near: 40,
    rain: 700,
    smoke: 34,
    hero: 1
  }
};
export const isTouch = (): boolean => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
/** iPhone・iPad。中核の数を少なめに答えるので、数では性能を見分けられない */
export const isApple = (): boolean =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function detectTier(): Tier {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 6,
    cores = navigator.hardwareConcurrency || 4;
  if (!isTouch()) return cores >= 6 ? 'high' : 'mid';
  if (isApple()) return 'mid';
  return mem <= 3 || cores <= 4 ? 'low' : 'mid';
}
