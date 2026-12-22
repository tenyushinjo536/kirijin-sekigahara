// 足軽ひとりの記録と、得物ごとの間合い
import type { CrowdClip } from './clips';
import type { Fighter } from '../combat/rules';
import type { Side } from '../game/route';

export const MODES = ['form', 'fight', 'stab', 'stun', 'watch', 'aim', 'load', 'pair', 'dead', 'flee', 'cheer', 'hidden'] as const;
export type Mode = (typeof MODES)[number];
/** 得物：0槍 1刀 2松明 3鉄砲 9素手 */
export const enum Kind {
  Yari = 0,
  Sword = 1,
  Torch = 2,
  Gun = 3,
  None = 9
}
/** 突いた時に切先が届く所（体の中心から m）と、打ち込みたい間合い。構えと技の形から測った値 */
export const REACH: Record<number, number> = { [Kind.Yari]: 2.86, [Kind.Sword]: 1.42, [Kind.Torch]: 2.4, [Kind.Gun]: 1, [Kind.None]: 0.6 };
export const MEASURE: Record<number, number> = {
  [Kind.Yari]: 2.45,
  [Kind.Sword]: 1.38,
  [Kind.Torch]: 2.05,
  [Kind.Gun]: 1.2,
  [Kind.None]: 1
};
export interface Soldier {
  id: number;
  side: Side;
  unit: Unit;
  col: number;
  row: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
  spd: number;
  mode: Mode;
  t: number;
  clip: CrowdClip;
  ph: number;
  r0: number;
  mix: number;
  foe: Soldier | null;
  ft: Fighter | null;
  ox: number;
  oz: number;
  scale: number;
  seed: number;
  kind: Kind;
  kind0: Kind;
  rate: number;
  struck: boolean;
  hp: number;
  vx: number;
  vz: number;
  cool: number;
  eng: number;
  busy: number;
  load: number;
  /** 組と、その中での並び順、前列か */ sq: number;
  k: number;
  front: boolean;
  /** 太刀筋から身を引いている間 */ dodge: number;
  /** 味方が前にいるので、槍を立てている */ up: boolean;
  /** 列から踏み込んでいる残りの秒数 */ step: number;
  /** 味方をよけて横へずれている量（m、左が正）と残りの秒数 */ sh: number;
  shT: number;
  /** 歩いている速度（m/s）。味方がどこへ動くかを読むのに使う */ ux: number;
  uz: number;
  lx: number;
  lz: number;
  /** 受けたばかりで、返しを狙っている */ keen: number;
  /** 鉄砲足軽が、寄られて下がる相手と、下がり続けた秒数 */ shy: { x: number; z: number } | null;
  shyT: number;
  /** 鉄砲足軽が、射線の開けた所として選んだ立ち位置 */ px: number;
  pz: number;
  pT: number;
  nx: number;
  nz: number;
  nyaw: number;
}
export interface Unit {
  /** 遠景のどの組か（戦列は -1） */ idx: number;
  side: Side;
  men: Soldier[];
  cols: number;
  x: number;
  z: number;
  dir: number;
  clip: CrowdClip;
  spd: number;
  local: boolean;
  gap: number;
  split: number;
  /** 本陣を守る馬廻り。列の終わりの WATCHMEN 人が、総大将のそばを離れない */ keep: { x: number; z: number; dir: number } | null;
}
export const standing = (m: Soldier): boolean => m.mode !== 'dead' && m.mode !== 'hidden';
/** 立って戦える兵か */
export const able = (m: Soldier): boolean => m.mode !== 'dead' && m.mode !== 'hidden' && m.mode !== 'flee';
/** 組で並んで戦う兵か（鉄砲と素手は別に動く） */
export const ranked = (m: Soldier): boolean => able(m) && m.kind !== Kind.Gun && m.kind !== Kind.None;
