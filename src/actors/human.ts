// 人の体の数値。骨格の寸法、関節の動く範囲、息の上がり方、気づいてから動くまでの間
//  - 関節の範囲（度）：CDC「Normal Joint Range of Motion Study」男性20〜44歳の平均。肘と膝は 0 が伸ばした状態
//  - 測定のない胴と首のひねり、体重をかけて膝を曲げた時の足首は、一般的な目安。手首は、柄を手のひらに斜めに収める分を含む
//  - この骨格は身長1.70mで組んであるので、当時の男性の平均とされる157cmに合わせて縮める
//  - 息の使い方と戻り方の速さは、このゲームのために決めた値。具足を着けて走ると、着けない時の約2倍の力を使うという測定を踏まえた
/** 骨格を組んだ時の身長と、当時の男性の平均（m） */
export const BUILT = 1.7,
  STATURE = 1.57;
/** 身長（m）から、骨格の倍率へ */
export const tall = (m: number): number => m / BUILT;
export const BODY = tall(STATURE);
/** 目の高さ（m） */
export const EYE = 1.6 * BODY;
export const JOINT = {
  '股・曲げ': [-17.4, 130.4],
  '膝・曲げ': [0, 137.7],
  '足首・起こす': [-54.6, 40],
  '肩・上げ': [0, 168.8],
  '肘・曲げ': [0, 144.6],
  '手首・曲げ': [0, 90],
  '胴・ひねり': [0, 50],
  '首・ひねり': [0, 75]
} as const satisfies Record<string, readonly [number, number]>;

/** 気づいてから体が動き出すまで（秒）。見て反応する速さの測定値は、単純なもので0.2秒前後 */
export const REACT = 0.2;
/** 見えている範囲。正面からこの角度（余弦）より後ろは目に入らない */
export const SIGHT = Math.cos((100 * Math.PI) / 180);
const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t)),
  F = 1 / 60;
/** 息。走る・斬る・跳ぶと使い、足を止めれば戻る。切れると足が鈍り、体幹の戻りが遅れ、刀と銃口が揺れる */
export class Wind {
  /** 残り（0..1） */ v = 1;
  /** 息の荒さ（0..1）。使ってから遅れて上がり、ゆっくり静まる */ pant = 0;
  /** 呼吸の位相 */ ph = 0;
  reset(): void {
    this.v = 1;
    this.pant = 0;
  }
  spend(x: number): void {
    this.v = Math.max(0, this.v - x);
  }
  /** load は1秒あたりに使う量、rest は休めている度合い（立ち止まって1、歩きで約半分）。立ち止まれば約14秒で戻る（傷が深いほど遅い） */
  tick(load: number, rest: number, hp: number): void {
    this.v = Math.min(1, Math.max(0, this.v + (rest * 0.072 * (0.55 + 0.45 * hp) - load) * F));
    const w = 1 - this.v;
    this.pant += (w - this.pant) * (w > this.pant ? 0.55 : 0.17) * F;
    this.ph += (this.rate / 60) * F;
  }
  /** 1分あたりの呼吸の数。安静で15回、限りまで動くと46回ほど */
  get rate(): number {
    return mix(15, 46, this.pant * 1.15);
  }
  /** 胸の膨らみ（-1..1） */
  get swell(): number {
    return Math.sin(this.ph * Math.PI * 2);
  }
  /** 揺れの大きさ（安静を1とする） */
  get heave(): number {
    return 1 + this.pant * 2.8;
  }
  /** 走れる速さと、体幹の戻りにかける割合 */
  get legs(): number {
    return mix(0.62, 1, this.v / 0.3);
  }
  get calm(): number {
    return mix(0.6, 1, this.v / 0.45);
  }
}
