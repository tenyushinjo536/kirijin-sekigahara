// 刃と弾の通り道。敵か味方かは問わず、通り道にある体に、触れる順で当たる
//  - まっすぐ（lane）：突き、真っ向、弾
//  - 薙ぎ（arc）：袈裟、横薙ぎ、下段払い。振り始めの側から順に当たる
import { clamp } from '../core/math';
import type { Strike } from './rules';

/** 体の半径（m） */
export const TRUNK = 0.24;
/** r は体の中心から切先まで、w は刃筋のぶれ（m）。角度は正面が 0、左が正（ラジアン）。a0 から a1 へ振る */
export interface Path {
  r: number;
  w: number;
  near: number;
  a0: number;
  a1: number;
}
export const lane = (r: number, w = 0.1, near = 0.3): Path => ({ r, w, near, a0: 0, a1: 0 });
export const arc = (r: number, dir: number, half: number): Path => ({ r, w: 0, near: 0, a0: -dir * half, a1: dir * half });
/** 触れる順番（0..1）。届かなければ -1。face は体の向き（前が sin,cos） */
export function meets(p: Path, x: number, z: number, face: number, bx: number, bz: number, pad = 0): number {
  const dx = bx - x,
    dz = bz - z,
    s = Math.sin(face),
    c = Math.cos(face),
    f = dx * s + dz * c,
    l = dx * c - dz * s,
    R = TRUNK + pad;
  if (p.a0 === p.a1) return f < p.near || f - R > p.r || Math.abs(l) > p.w + R ? -1 : clamp(f / (p.r + R));
  const d = Math.hypot(f, l);
  if (d - R > p.r) return -1;
  if (d < R) return 0.5;
  const a = Math.atan2(l, f),
    m = Math.asin(R / d);
  return a < Math.min(p.a0, p.a1) - m || a > Math.max(p.a0, p.a1) + m ? -1 : clamp((a - p.a0) / (p.a1 - p.a0));
}
/** 薙ぎの一部（k0 から k1 まで振った間） */
export const part = (p: Path, k0: number, k1: number): Path =>
  p.a0 === p.a1 ? p : { ...p, a0: p.a0 + (p.a1 - p.a0) * k0, a1: p.a0 + (p.a1 - p.a0) * k1 };
/** 武将と足軽の太刀の通り道 */
export const pathOf = (s: Pick<Strike, 'kind' | 'reach' | 'dir'>): Path => {
  const r = s.reach - TRUNK;
  return s.kind === 'thrust' || s.kind === 'shot'
    ? lane(r)
    : s.kind === 'sweep'
      ? arc(r, s.dir || 1, 1.3)
      : s.dir
        ? arc(r, s.dir, 1.05)
        : lane(r, 0.16);
};
