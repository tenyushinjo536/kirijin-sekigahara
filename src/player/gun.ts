// 火縄銃の機関と弾込め。早合で玉薬と弾を込め、かるかで突き、火皿に口薬を盛り、火縄を付け、火蓋を切って引き金を引く
import { F } from '../combat/rules';
import { clamp, damp } from '../core/math';

export interface LoadStep {
  k: 'stand' | 'bite' | 'pour' | 'draw' | 'ram' | 'back' | 'prime' | 'shut' | 'match';
  t: number;
  label: string;
}
/** 弾込めの手順（合計 約14秒） */
export const LOAD: readonly LoadStep[] = [
  { k: 'stand', t: 0.8, label: '銃を立てる' },
  { k: 'bite', t: 1.6, label: '早合の口を切る' },
  { k: 'pour', t: 1.9, label: '玉薬と弾を流し込む' },
  { k: 'draw', t: 1.2, label: 'かるかを抜く' },
  { k: 'ram', t: 2.5, label: '突き固める' },
  { k: 'back', t: 1.1, label: 'かるかを戻す' },
  { k: 'prime', t: 2.3, label: '火皿に口薬を盛る' },
  { k: 'shut', t: 0.9, label: '火蓋を閉じ、余りを払う' },
  { k: 'match', t: 1.7, label: '火縄を吹き、火挟みに付ける' }
];
export const READY = LOAD.length;
export type GunEvent = 'step' | 'done' | 'open' | 'shut' | 'click' | 'pan' | 'bang' | 'dud' | 'flash' | 'empty';
export class Gun {
  /** 次に行う手順。READY なら撃てる */
  step = READY;
  /** その手順の進み 0..1 */ p = 0;
  loading = false;
  rounds = 8;
  aiming = false;
  /** 構えの深さ 0..1 */ aim = 0;
  /** 火蓋の開き */ lid = 0;
  /** 火挟みの落ち（0=起きている） */ hammer = 0;
  /** 引き金 */ trigger = 0;
  ember = 1;
  kick = 0;
  private fire = -1;
  private dud: 'none' | 'dud' | 'flash' = 'none';
  /** 口薬の湿り。不発はごくまれ（およそ60発に1発、濡らしても30発に1発ほど） */ private wet = 0;
  private want = 0;
  private wasOpen = false;
  private hurry = false;
  onEvent: (e: GunEvent) => void = () => {};
  get ready(): boolean {
    return this.step >= READY;
  }
  get label(): string {
    return this.ready ? '' : LOAD[this.step]!.label;
  }
  reset(rounds: number, loaded = true): void {
    this.step = loaded ? READY : 0;
    this.p = 0;
    this.loading = false;
    this.rounds = rounds;
    this.aiming = false;
    this.aim = this.lid = this.hammer = 0;
    if (!loaded) this.hammer = 1;
    this.fire = -1;
    this.wet = 0;
  }
  /** 狙う（頬付け）。撃てる時は、付けた所で火蓋を切る */
  hold(on: boolean): void {
    if (on && !this.ready) return;
    this.aiming = on;
    if (!on) this.cue = false;
  }
  /** 腰だめで撃とうとしていて、火蓋が開くのを待っている */ private cue = false;
  /** 引き金。火蓋が閉じていれば、切ってから落とす。空なら弾込めを始める */
  pull(): void {
    if (this.fire >= 0) return;
    if (!this.ready) {
      this.reload();
      return;
    }
    if (this.lid > 0.92) this.drop();
    else this.cue = true;
  }
  private drop(): void {
    this.cue = false;
    this.fire = 0;
    const r = Math.random(),
      bad = 0.012 + this.wet;
    this.dud = r < bad * 0.55 ? 'dud' : r < bad ? 'flash' : 'none';
  }
  /** 弾込めを始める。続けて押すと拍子よく進む */
  reload(): void {
    if (this.fire >= 0 || this.ready) return;
    if (this.rounds <= 0 && this.step <= 1) {
      this.onEvent('empty');
      return;
    }
    if (!this.loading) {
      this.loading = true;
      this.aiming = false;
    } else if (this.p > 0.6 && !this.hurry) {
      this.p = Math.min(1, this.p + 0.3);
      this.hurry = true;
    } // 拍子よく押すと手早く進む
  }
  /** 斬られたり動いたりすると、その手順はやり直し */
  interrupt(): void {
    this.loading = false;
    this.p = 0;
    this.hurry = false;
    this.cue = false;
  }
  sim(rain: number): void {
    this.want = this.aiming && this.ready ? 1 : 0;
    this.aim = damp(this.aim, this.aiming ? 1 : 0, this.aiming ? 11 : 8, F);
    this.trigger = damp(this.trigger, this.fire >= 0 ? 1 : 0, 40, F);
    this.kick = Math.max(0, this.kick - F * 2.4);
    this.ember = damp(this.ember, this.step < 8 && !this.ready ? 0.35 : 1, 3, F);
    // 火蓋：頬付けしてから切る。雨の中で開けたままだと口薬が湿る
    if (this.cue && this.lid > 0.92) this.drop();
    const open =
      (this.want && this.aim > 0.8) || this.cue
        ? 1
        : this.fire >= 0
          ? 1
          : this.ready
            ? 0
            : this.step === 6 || (this.step === 7 && this.p < 0.5) || (this.step === 0 && this.hammer > 0.5)
              ? 1
              : this.step > 7
                ? 0
                : this.lid;
    this.lid = damp(this.lid, open, 16, F);
    const o = this.lid > 0.5;
    if (o !== this.wasOpen) {
      this.wasOpen = o;
      if (this.ready || this.step > 6) this.onEvent(o ? 'open' : 'shut');
    }
    if (this.ready) this.wet = this.lid > 0.5 ? Math.min(0.02, this.wet + rain * F * 0.002) : Math.max(rain * 0.004, this.wet - F * 0.002);
    if (this.fire >= 0) {
      const f = this.fire++;
      this.hammer = clamp(f / 2);
      if (f === 2) this.onEvent('click');
      if (f === 3 && this.dud !== 'dud') this.onEvent('pan');
      if (f === 6) {
        if (this.dud === 'none') {
          this.kick = 1;
          this.step = 0;
          this.p = 0;
          this.wet = 0;
          this.onEvent('bang');
        } else {
          this.onEvent(this.dud);
          this.step = this.dud === 'dud' ? 8 : 6;
          this.p = 0;
        }
      }
      if (f > 26) {
        this.fire = -1;
        this.aiming = false;
      }
      return;
    }
    if (this.ready) {
      this.hammer = damp(this.hammer, 0, 10, F);
      return;
    }
    if (this.loading) {
      this.p += F / LOAD[this.step]!.t;
      if (LOAD[this.step]!.k === 'match') this.hammer = damp(this.hammer, 0, 8, F);
      if (this.p >= 1) {
        if (this.step === 1) this.rounds--;
        this.step++;
        this.p = 0;
        this.hurry = false;
        if (this.ready) {
          this.loading = false;
          this.wet = rain * 0.004;
          this.onEvent('done');
        } else this.onEvent('step');
      }
    }
  }
}
