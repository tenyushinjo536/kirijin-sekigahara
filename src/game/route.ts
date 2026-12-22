// 戦場の地理。座標は実地形の縮尺（0.4倍、x=東 z=南）。陣や街道の位置は、陣跡と現在の地形から決めた
export interface Spot {
  x: number;
  z: number;
}
export type Side = 0 | 1; // 0=東軍（家康軍） 1=西軍（三成軍）
export const SIDE_NAME = ['家康軍', '三成軍'] as const;
export const ARMY_NAME = ['東軍', '西軍'] as const;

/** 笹尾山の頂（石田三成の本陣） */
export const SASAO: Spot = { x: -79, z: -474 };
/** 陣場野（徳川家康の最後の陣。笹尾山の東南約1km） */
export const JINBANO: Spot = { x: 224, z: -252 };
/** 松尾山の頂 */
export const MATSUO: Spot = { x: -243, z: 610 };
/** 桃配山（家康のはじめの陣）。歩ける範囲の外、東の街道筋にある */
export const MOMOKUBARI: Spot = { x: 1089, z: -31 };
/** 歩ける範囲の端（中心から） */
export const EDGE = 690;

/** 両軍がぶつかる所。ax,az は東軍から西軍へ向かう向き、deep は本陣までの奥行き（本陣がなければ0） */
export interface Place {
  readonly name: string;
  readonly way: string;
  readonly at: Spot;
  readonly ax: number;
  readonly az: number;
  readonly deep: readonly [number, number];
}
const unit = (x: number, z: number): [number, number] => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};
const place = (name: string, way: string, at: Spot, west: Spot, deep: readonly [number, number] = [0, 0]): Place => {
  const [ax, az] = unit(west.x - at.x, west.z - at.z);
  return { name, way, at, ax, az, deep };
};
/** 前線の番号 */
export const N = 0,
  C = 1,
  S = 2,
  W = 3,
  J = 4;
export const PLACES: readonly Place[] = [
  place('笹尾山の麓', '北', { x: -24, z: -446 }, SASAO, [0, 62]),
  place('開戦地', '中央', { x: -30, z: -165 }, { x: -150, z: -150 }),
  place('天満山の南', '南', { x: -70, z: 83 }, { x: -200, z: 15 }),
  place('藤川', '南西', { x: -312, z: 143 }, { x: -450, z: 110 }),
  place('陣場野', '東', { x: 190, z: -268 }, { x: 156, z: -284 }, [37.6, 0])
];
/** 会戦（友人との対戦）の場。決戦の一場面として、両軍の本陣を一つの戦場に置く */
export const VERSUS: Spot = PLACES[C]!.at;
export const VERSUS_START: readonly [Spot, Spot] = [0, 1].map(s => ({
  x: VERSUS.x - PLACES[C]!.ax * 49 * (s ? -1 : 1),
  z: VERSUS.z - PLACES[C]!.az * 49 * (s ? -1 : 1)
})) as [Spot, Spot];
/** 題字の場面：霧の街道 */
export const TITLE = { eye: { x: 88, z: -30 }, from: { x: 92, z: -22 }, to: { x: 60, z: -92 } } as const;
/** 兵がぶつかる開けた場所（木を植えない） */
export const FIELDS: readonly Spot[] = [...PLACES.map(p => p.at), TITLE.to];

// 街道。位置は現在の地形と陣跡からの推定
export interface Road {
  name: string;
  w: number;
  p: readonly (readonly [number, number])[];
}
export const ROADS: readonly Road[] = [
  {
    name: '中山道',
    w: 3.4,
    p: [
      [819, -60],
      [560, -80],
      [354, -92],
      [224, -24],
      [120, 36],
      [16, 104],
      [-112, 140],
      [-248, 144],
      [-384, 160],
      [-560, 152],
      [-819, 120]
    ]
  },
  {
    name: '北国街道',
    w: 3.0,
    p: [
      [120, 36],
      [92, -22],
      [60, -92],
      [34, -160],
      [14, -214],
      [-14, -300],
      [-44, -372],
      [-92, -404],
      [-224, -460],
      [-480, -600],
      [-680, -760]
    ]
  },
  {
    name: '',
    w: 2.4,
    p: [
      [-44, -372],
      [24, -344],
      [112, -304],
      [196, -266],
      [300, -196],
      [354, -92]
    ]
  },
  {
    name: '伊勢街道',
    w: 2.6,
    p: [
      [120, 36],
      [168, 120],
      [214, 230],
      [276, 350],
      [332, 470],
      [420, 610],
      [520, 760]
    ]
  },
  {
    name: '',
    w: 2.0,
    p: [
      [-248, 144],
      [-262, 240],
      [-232, 330],
      [-262, 420],
      [-236, 510],
      [-243, 604]
    ]
  }
];
/** 道までの隔たり（m） */
export const distRoad = (x: number, z: number): number => {
  let d = 1e9;
  for (const r of ROADS)
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, az] = r.p[i]!,
        [bx, bz] = r.p[i + 1]!,
        t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
    }
  return d;
};
