// 両軍の武将八人（実在の武将）の能力と連撃。体力は全員100（人間並み）で、技量の差は体幹・守り・手数で出す
import type { ClipName } from '../actors/anim';
import type { BodyName } from '../actors/model';
import type { LookName } from '../actors/materials';
import { tall } from '../actors/human';

export interface Blow {
  c: ClipName;
  from: number;
  sp: number;
  hp: number;
  post: number;
  reach: number;
}
export interface Combo {
  id: string;
  seq: Blow[];
  w: number;
  range: number;
  /** 体力が半分を切ってから */ late?: boolean;
  after?: number;
}
/** 一軍の武将の数。並びは 先鋒・猛将・護衛・総大将 */
export const PER = 4,
  GUARD = 2,
  CHIEF = 3;
export type Rank = 0 | 1 | 2 | 3;
export interface GeneralDef {
  id: string;
  side: 0 | 1;
  rank: Rank;
  role: string;
  name: string;
  /** 戦況に出す一字 */ tag: string;
  variant: BodyName;
  look: LookName;
  stance: 'hasso' | 'nagi';
  post: number;
  regen: number;
  scale: number;
  tip: number;
  keep: number;
  want: number;
  think: [number, number];
  guard: [number, number];
  combos: Combo[];
  counter: Blow[][];
  intro: string;
  /** 名乗り */ hail: string;
  /** 自分から敵将へ向かう気の強さ */ drive: number;
}
const b = (c: ClipName, from: number, sp: number, hp: number, post: number, reach = 2.05): Blow => ({ c, from, sp, hp, post, reach });
// 先鋒：素直な太刀筋
const CAPTAIN = {
  stance: 'hasso',
  post: 100,
  regen: 7,
  tip: 0.79,
  keep: 3.3,
  want: 1.62,
  think: [46, 80],
  guard: [2, 4],
  drive: 1,
  combos: [
    { id: '袈裟', seq: [b('kesa', 0, 1, 34, 18)], w: 3, range: 3.4 },
    { id: '二連', seq: [b('kesa', 0, 1, 30, 17), b('hidari', 0.16, 1, 30, 17)], w: 4, range: 3.4 },
    { id: '三連', seq: [b('hidari', 0, 1, 28, 16), b('kesa', 0.2, 1.02, 28, 16), b('men', 0.28, 1, 42, 24)], w: 3, range: 3.4, after: 1 },
    { id: '突き', seq: [b('tsuki', 0, 1, 78, 40, 2.4)], w: 4, range: 4.4, after: 2 },
    { id: '下段', seq: [b('nagi', 0, 0.98, 62, 36, 2.15)], w: 2, range: 3.3, after: 4 }
  ],
  counter: [
    [b('hidari', 0.24, 1.1, 26, 16), b('kesa', 0.24, 1.1, 26, 16)],
    [b('kesa', 0.26, 1.1, 26, 16), b('hidari', 0.22, 1.08, 26, 16), b('yoko', 0.22, 1.05, 30, 17)]
  ]
} satisfies Partial<GeneralDef>;
// 猛将：長柄の大振り
const BRAVE = {
  stance: 'nagi',
  post: 122,
  regen: 8,
  tip: 1.62,
  keep: 4,
  want: 2.1,
  think: [40, 72],
  guard: [2, 3],
  drive: 1.4,
  combos: [
    { id: '横薙ぎ', seq: [b('nYoko', 0, 1, 40, 23, 2.55)], w: 2, range: 4.2 },
    { id: '往復', seq: [b('nYoko', 0, 1, 34, 21, 2.55), b('nGyaku', 0.04, 0.98, 34, 21, 2.55)], w: 4, range: 4.2 },
    {
      id: '三段',
      seq: [b('nYoko', 0, 1.04, 31, 20, 2.55), b('nGyaku', 0.05, 1, 31, 20, 2.55), b('nOroshi', 0.4, 1.02, 52, 30, 2.65)],
      w: 4,
      range: 4.2,
      after: 1
    },
    { id: '下段払い', seq: [b('nHarai', 0, 1, 66, 38, 2.6)], w: 4, range: 4, after: 1 },
    { id: '突き', seq: [b('nTsuki', 0, 1, 82, 42, 3.05)], w: 3, range: 5.2, after: 2 },
    {
      id: '払い崩し',
      seq: [b('nYoko', 0, 1.1, 31, 20, 2.55), b('nGyaku', 0.06, 1.08, 31, 20, 2.55), b('nHarai', 0.3, 1.08, 66, 38, 2.6)],
      w: 4,
      range: 4.2,
      after: 3
    },
    {
      id: '乱れ薙ぎ',
      seq: [
        b('nYoko', 0, 1.14, 29, 19, 2.55),
        b('nGyaku', 0.08, 1.12, 29, 19, 2.55),
        b('nYoko', 0.22, 1.14, 29, 19, 2.55),
        b('nGyaku', 0.08, 1.12, 29, 19, 2.55),
        b('nOroshi', 0.42, 1.05, 54, 32, 2.65)
      ],
      w: 4,
      range: 4.2,
      late: true
    }
  ],
  counter: [
    [b('nGyaku', 0.1, 1.12, 30, 19, 2.55), b('nYoko', 0.26, 1.1, 30, 19, 2.55)],
    [b('nYoko', 0.28, 1.1, 30, 19, 2.55), b('nGyaku', 0.08, 1.1, 30, 19, 2.55), b('nOroshi', 0.44, 1.05, 48, 28, 2.65)]
  ]
} satisfies Partial<GeneralDef>;
// 鬼島津：一の太刀に懸ける、重く大きな打ち込み
const DEMON = {
  stance: 'hasso',
  post: 126,
  regen: 8,
  tip: 0.79,
  keep: 3.5,
  want: 1.62,
  think: [44, 78],
  guard: [2, 4],
  drive: 1.4,
  combos: [
    { id: '一の太刀', seq: [b('men', 0, 1.02, 54, 32)], w: 4, range: 3.7 },
    { id: '袈裟から面', seq: [b('kesa', 0.04, 1.04, 32, 19), b('men', 0.2, 1.02, 50, 30)], w: 4, range: 3.6 },
    { id: '二の太刀', seq: [b('men', 0.06, 1.1, 46, 28), b('hidari', 0.1, 1.08, 32, 19)], w: 3, range: 3.6, after: 1 },
    { id: '突き', seq: [b('tsuki', 0, 1.02, 80, 42, 2.4)], w: 3, range: 4.6, after: 2 },
    { id: '下段', seq: [b('nagi', 0, 1, 64, 38, 2.15)], w: 3, range: 3.4, after: 1 },
    {
      id: '打ち崩し',
      seq: [b('kesa', 0.06, 1.1, 32, 19), b('hidari', 0.22, 1.1, 32, 19), b('men', 0.2, 1.06, 54, 32)],
      w: 4,
      range: 3.6,
      after: 2
    },
    {
      id: '立て続け',
      seq: [b('men', 0.1, 1.16, 44, 27), b('men', 0.2, 1.16, 44, 27), b('men', 0.2, 1.12, 56, 33)],
      w: 4,
      range: 3.6,
      late: true
    }
  ],
  counter: [[b('men', 0.22, 1.12, 40, 24)], [b('hidari', 0.24, 1.12, 28, 17), b('men', 0.26, 1.06, 46, 27)]]
} satisfies Partial<GeneralDef>;
// 護衛：長槍で寄せつけない。総大将のそばを離れない
const WARD = {
  ...BRAVE,
  post: 138,
  regen: 9,
  tip: 1.66,
  think: [36, 66],
  guard: [2, 3],
  drive: 1.1,
  combos: [
    { id: '払い', seq: [b('nYoko', 0, 1.04, 38, 22, 2.6), b('nGyaku', 0.05, 1.02, 34, 21, 2.6)], w: 4, range: 4.3 },
    { id: '突き', seq: [b('nTsuki', 0, 1.04, 84, 44, 3.15)], w: 4, range: 5.4, after: 1 },
    {
      id: '三段',
      seq: [b('nYoko', 0, 1.08, 31, 20, 2.6), b('nGyaku', 0.06, 1.05, 31, 20, 2.6), b('nOroshi', 0.4, 1.04, 54, 31, 2.7)],
      w: 4,
      range: 4.3,
      after: 1
    },
    { id: '下段払い', seq: [b('nHarai', 0, 1.02, 66, 38, 2.6)], w: 3, range: 4, after: 1 },
    { id: '払って突く', seq: [b('nYoko', 0, 1.12, 31, 20, 2.6), b('nTsuki', 0.16, 1.08, 82, 43, 3.15)], w: 5, range: 4.4, after: 2 },
    {
      id: '払い崩し',
      seq: [b('nGyaku', 0.05, 1.12, 31, 20, 2.6), b('nYoko', 0.24, 1.1, 31, 20, 2.6), b('nHarai', 0.3, 1.1, 66, 38, 2.6)],
      w: 4,
      range: 4.3,
      after: 3
    },
    {
      id: '乱れ槍',
      seq: [
        b('nYoko', 0, 1.18, 28, 18, 2.6),
        b('nGyaku', 0.08, 1.16, 28, 18, 2.6),
        b('nYoko', 0.22, 1.16, 28, 18, 2.6),
        b('nOroshi', 0.42, 1.08, 54, 32, 2.7)
      ],
      w: 4,
      range: 4.3,
      late: true
    }
  ]
} satisfies Partial<GeneralDef>;
// 総大将：速い連撃と崩し
const LORD = {
  stance: 'hasso',
  post: 136,
  regen: 9,
  tip: 0.79,
  keep: 3.2,
  want: 1.62,
  think: [32, 62],
  guard: [1, 3],
  drive: 0.5,
  combos: [
    { id: '三連', seq: [b('kesa', 0.06, 1.12, 30, 18), b('hidari', 0.22, 1.12, 30, 18), b('yoko', 0.24, 1.1, 34, 19)], w: 4, range: 3.6 },
    { id: '跳ね上げ', seq: [b('age', 0, 1.06, 30, 18), b('men', 0.3, 0.92, 48, 28)], w: 3, range: 3.6 },
    {
      id: '五連',
      seq: [
        b('kesa', 0.06, 1.14, 27, 17),
        b('hidari', 0.24, 1.16, 27, 17),
        b('kesa', 0.26, 1.16, 27, 17),
        b('hidari', 0.24, 1.16, 27, 17),
        b('men', 0.26, 1, 48, 28)
      ],
      w: 4,
      range: 3.6,
      after: 1
    },
    { id: '溜め面', seq: [b('kesa', 0.06, 1.1, 30, 18), b('men', 0.1, 0.82, 52, 30)], w: 3, range: 3.6, after: 1 },
    { id: '突き', seq: [b('tsuki', 0, 1.1, 82, 44, 2.4)], w: 3, range: 4.8, after: 1 },
    { id: '下段', seq: [b('nagi', 0, 1.08, 66, 40, 2.15)], w: 3, range: 3.5, after: 1 },
    {
      id: '突き崩し',
      seq: [b('hidari', 0.08, 1.18, 27, 17), b('kesa', 0.26, 1.18, 27, 17), b('tsuki', 0.26, 1.14, 82, 44, 2.4)],
      w: 5,
      range: 3.6,
      after: 3
    },
    {
      id: '払い崩し',
      seq: [b('kesa', 0.08, 1.18, 27, 17), b('yoko', 0.24, 1.16, 30, 18), b('nagi', 0.28, 1.12, 66, 40, 2.15)],
      w: 4,
      range: 3.6,
      after: 3
    },
    {
      id: '霧雨',
      seq: [
        b('kesa', 0.1, 1.22, 25, 15),
        b('hidari', 0.26, 1.24, 25, 15),
        b('kesa', 0.28, 1.24, 25, 15),
        b('hidari', 0.26, 1.24, 25, 15),
        b('yoko', 0.28, 1.22, 25, 15),
        b('age', 0.22, 1.2, 25, 15),
        b('men', 0.26, 1, 50, 30)
      ],
      w: 4,
      range: 3.6,
      late: true
    }
  ],
  counter: [
    [b('hidari', 0.27, 1.18, 26, 16), b('kesa', 0.27, 1.18, 26, 16), b('yoko', 0.26, 1.15, 30, 17)],
    [b('kesa', 0.27, 1.18, 26, 16), b('hidari', 0.25, 1.18, 26, 16), b('men', 0.3, 1.02, 46, 26)]
  ]
} satisfies Partial<GeneralDef>;

/** 東軍四人・西軍四人。添字は side*PER+rank。背丈は、家康だけが位牌の高さからの推定（159cm）で、ほかは当時の平均157cmをもとにこのゲームで決めた */
export const GENERALS: readonly GeneralDef[] = [
  {
    ...CAPTAIN,
    id: 'fukushima',
    scale: tall(1.62),
    side: 0,
    rank: 0,
    role: '東軍・先鋒',
    name: '福島正則',
    tag: '福',
    variant: 'fukushima',
    look: 'fukushima',
    intro: '金の水牛の角が、霧の中に浮かぶ。福島正則。',
    hail: '福島左衛門大夫正則である。いざ、参れ'
  } as GeneralDef,
  {
    ...BRAVE,
    id: 'ii',
    scale: tall(1.61),
    side: 0,
    rank: 1,
    role: '赤備えの猛将',
    name: '井伊直政',
    tag: '井',
    variant: 'akazonae',
    look: 'akazonae',
    intro: '朱の具足が、篝火を割って現れる。井伊直政。',
    hail: '井伊兵部少輔直政。相手をいたそう'
  } as GeneralDef,
  {
    ...WARD,
    id: 'honda',
    scale: tall(1.66),
    side: 0,
    rank: 2,
    role: '家康の護衛',
    name: '本多忠勝',
    tag: '本',
    variant: 'honda',
    look: 'honda',
    intro: '鹿角の兜に大数珠。本多忠勝が、家康の前に立ちはだかる。',
    hail: '本多中務大輔忠勝。殿には触れさせぬ'
  } as GeneralDef,
  {
    ...LORD,
    id: 'ieyasu',
    scale: tall(1.59),
    side: 0,
    rank: 3,
    role: '東軍・総大将',
    name: '徳川家康',
    tag: '徳',
    variant: 'gosho',
    look: 'gosho',
    intro: '金の扇の下、歯朶の前立が光る。徳川家康。',
    hail: 'よかろう。この家康が相手をする'
  } as GeneralDef,
  {
    ...CAPTAIN,
    think: [42, 74],
    id: 'ukita',
    scale: tall(1.64),
    side: 1,
    rank: 0,
    role: '西軍・副大将',
    name: '宇喜多秀家',
    tag: '宇',
    variant: 'ukita',
    look: 'ukita',
    intro: '黒漆に金の桐紋。宇喜多秀家が、霧の奥から進み出る。',
    hail: '備前中納言、宇喜多秀家である'
  } as GeneralDef,
  {
    ...DEMON,
    id: 'shimazu',
    scale: tall(1.61),
    side: 1,
    rank: 1,
    role: '鬼島津',
    name: '島津義弘',
    tag: '義',
    variant: 'shimazu',
    look: 'shimazu',
    intro: '紺糸の具足に、丸に十字の紋。島津義弘。',
    hail: '島津兵庫頭義弘。逃げも隠れもせぬ'
  } as GeneralDef,
  {
    ...WARD,
    think: [30, 58],
    tip: 1.75,
    id: 'sakon',
    scale: tall(1.66),
    side: 1,
    rank: 2,
    role: '三成の護衛',
    name: '島左近',
    tag: '左',
    variant: 'sakon',
    look: 'sakon',
    intro: '朱の天衝に浅葱の羽織。島左近が、三成の前に立ちはだかる。',
    hail: '島左近、見参。ここは通さぬ'
  } as GeneralDef,
  {
    ...LORD,
    id: 'mitsunari',
    scale: tall(1.57),
    side: 1,
    rank: 3,
    role: '西軍・総大将格',
    name: '石田三成',
    tag: '石',
    variant: 'sodaisho',
    look: 'sodaisho',
    intro: '大一大万大吉の旗の下、乱髪の兜が振り向く。石田三成。',
    hail: '石田治部少輔三成である。退かぬぞ'
  } as GeneralDef
];
export const generalOf = (side: number, rank: number): GeneralDef => GENERALS[side * PER + rank]!;
