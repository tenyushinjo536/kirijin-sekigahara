// 剣戟の決まりごと。時間はすべて60fpsのフレーム数、体力は人間並みの100で数える
import type { ClipName } from '../actors/anim';

export const FPS = 60;
export const F = 1 / FPS;
/** 弾きの受付。ガードを連打すると 9F→5F→2F に縮む */
export const DEFLECT_WINDOWS = [9, 5, 2] as const;
export const SPAM_FRAMES = 32; // この間隔より短い押し直しを連打とみなす
export const STEP = { total: 24, iframes: 10, cancel: 14, dist: 2.7 } as const;
export const JUMP = { vy: 5.4, g: 18, from: 3 } as const;
export const HITSTOP = { deflect: 5, block: 2, hit: 4, hurt: 4, mikiri: 9, execute: 9 } as const; // 5F≒0.08秒、9F=0.15秒
export const RECOIL_F = 20,
  HURT_F = 24,
  STAGGER_F = 62;
/** 弾いた後、返し太刀を出せる間 */
export const RIPOSTE_F = 40;

export type Arm = 'katana' | 'yari' | 'naginata' | 'teppo';
export const ARM_NAME: Record<Arm, string> = { katana: '打刀', yari: '槍', naginata: '薙刀', teppo: '火縄銃' };
/** 柄が折れるまでに受け止められる重さ */
export const ARM_LIFE: Record<Arm, number> = { katana: Infinity, yari: 15, naginata: 19, teppo: Infinity };

export type SlashClip =
  | 'slash1'
  | 'slash2'
  | 'slash3'
  | 'jumpCut'
  | 'kaeshi'
  | 'kaeshiL'
  | 'dashCut'
  | 'yThrust1'
  | 'yThrust2'
  | 'ySlam'
  | 'yDash'
  | 'nSweep1'
  | 'nSweep2'
  | 'nDown';
export interface SlashDef {
  clip: SlashClip;
  /** 他人の目に映る動き */ body: ClipName;
  /** 当たる・次へつなぐ・終わるフレーム */ active: number;
  chain: number;
  end: number;
  hp: number;
  post: number;
  /** 踏み込み（m）。負なら引きながら斬る。相手に合わせて伸び縮みしない */ lunge: number;
  roll: number;
  /** 切先が届く所まで（相手の体の中心から m） */ reach: number;
  /** 薙ぐ角度の半分（ラジアン）。0 はまっすぐ */ half: number;
  /** 一振りで斬れる人数 */ cleave: number;
  /** 刃の走る向き。1 は右から左、-1 は左から右 */ dir: -1 | 0 | 1;
  /** 重い一太刀。柄で受けられても相手をよろめかせる */ heavy?: boolean;
  thrust?: boolean;
  riposte?: boolean;
}
/** side は横へ動きながらの薙ぎ（右から左、左から右）、back は下がりながらの一太刀。横に味方がいる乱戦では、まっすぐの back や突きが安全 */
export interface ArmSet {
  combo: readonly [SlashDef, SlashDef, SlashDef];
  side: readonly [SlashDef, SlashDef];
  back: SlashDef;
  riposte: readonly [SlashDef, SlashDef];
  dash: SlashDef;
  jump: SlashDef;
}
const KATANA: ArmSet = {
  combo: [
    {
      clip: 'slash1',
      body: 'kesa',
      active: 8,
      chain: 17,
      end: 31,
      hp: 42,
      post: 17,
      lunge: 0.55,
      roll: -0.056,
      reach: 2.1,
      half: 0.95,
      cleave: 1,
      dir: 1
    },
    {
      clip: 'slash2',
      body: 'hidari',
      active: 8,
      chain: 17,
      end: 32,
      hp: 42,
      post: 17,
      lunge: 0.5,
      roll: 0.056,
      reach: 2.1,
      half: 0.95,
      cleave: 1,
      dir: -1
    },
    {
      clip: 'slash3',
      body: 'men',
      active: 13,
      chain: 31,
      end: 44,
      hp: 60,
      post: 28,
      lunge: 0.85,
      roll: -0.02,
      reach: 2.2,
      half: 0,
      cleave: 1,
      dir: 0,
      heavy: true
    }
  ],
  side: [
    {
      clip: 'kaeshi',
      body: 'yoko',
      active: 10,
      chain: 21,
      end: 36,
      hp: 46,
      post: 20,
      lunge: 0.25,
      roll: -0.07,
      reach: 2.15,
      half: 1.3,
      cleave: 2,
      dir: 1
    },
    {
      clip: 'kaeshiL',
      body: 'hidari',
      active: 10,
      chain: 21,
      end: 36,
      hp: 46,
      post: 20,
      lunge: 0.25,
      roll: 0.07,
      reach: 2.15,
      half: 1.3,
      cleave: 2,
      dir: -1
    }
  ],
  back: {
    clip: 'jumpCut',
    body: 'men',
    active: 10,
    chain: 24,
    end: 37,
    hp: 44,
    post: 18,
    lunge: -0.75,
    roll: 0,
    reach: 2.15,
    half: 0,
    cleave: 1,
    dir: 0
  },
  riposte: [
    {
      clip: 'kaeshi',
      body: 'yoko',
      active: 6,
      chain: 18,
      end: 32,
      hp: 70,
      post: 40,
      lunge: 0.85,
      roll: -0.085,
      reach: 2.25,
      half: 1.15,
      cleave: 2,
      dir: 1,
      heavy: true,
      riposte: true
    },
    {
      clip: 'kaeshiL',
      body: 'age',
      active: 6,
      chain: 18,
      end: 32,
      hp: 70,
      post: 40,
      lunge: 0.85,
      roll: 0.085,
      reach: 2.25,
      half: 1.15,
      cleave: 2,
      dir: -1,
      heavy: true,
      riposte: true
    }
  ],
  dash: {
    clip: 'dashCut',
    body: 'yoko',
    active: 9,
    chain: 26,
    end: 42,
    hp: 58,
    post: 26,
    lunge: 1.5,
    roll: -0.07,
    reach: 2.2,
    half: 1.15,
    cleave: 2,
    dir: 1,
    heavy: true
  },
  jump: {
    clip: 'jumpCut',
    body: 'men',
    active: 8,
    chain: 27,
    end: 38,
    hp: 64,
    post: 32,
    lunge: 0.7,
    roll: 0,
    reach: 2.2,
    half: 0,
    cleave: 1,
    dir: 0,
    heavy: true
  }
};
const YARI: ArmSet = {
  combo: [
    {
      clip: 'yThrust1',
      body: 'yTsuki',
      active: 11,
      chain: 21,
      end: 36,
      hp: 52,
      post: 15,
      lunge: 0.6,
      roll: -0.02,
      reach: 3.15,
      half: 0,
      cleave: 1,
      dir: 0,
      thrust: true
    },
    {
      clip: 'yThrust2',
      body: 'yTsuki',
      active: 9,
      chain: 20,
      end: 35,
      hp: 52,
      post: 15,
      lunge: 0.5,
      roll: 0.02,
      reach: 3.15,
      half: 0,
      cleave: 1,
      dir: 0,
      thrust: true
    },
    {
      clip: 'ySlam',
      body: 'yTataki',
      active: 16,
      chain: 36,
      end: 49,
      hp: 46,
      post: 36,
      lunge: 0.4,
      roll: 0,
      reach: 3,
      half: 0,
      cleave: 1,
      dir: 0,
      heavy: true
    }
  ],
  side: [
    {
      clip: 'nSweep1',
      body: 'nYoko',
      active: 12,
      chain: 24,
      end: 39,
      hp: 26,
      post: 26,
      lunge: 0.1,
      roll: -0.06,
      reach: 2.55,
      half: 1.2,
      cleave: 2,
      dir: 1,
      heavy: true
    },
    {
      clip: 'nSweep2',
      body: 'nGyaku',
      active: 12,
      chain: 24,
      end: 39,
      hp: 26,
      post: 26,
      lunge: 0.1,
      roll: 0.06,
      reach: 2.55,
      half: 1.2,
      cleave: 2,
      dir: -1,
      heavy: true
    }
  ],
  back: {
    clip: 'yThrust2',
    body: 'yTsuki',
    active: 10,
    chain: 22,
    end: 36,
    hp: 46,
    post: 13,
    lunge: -0.8,
    roll: 0,
    reach: 3.15,
    half: 0,
    cleave: 1,
    dir: 0,
    thrust: true
  },
  riposte: [
    {
      clip: 'yThrust2',
      body: 'yTsuki',
      active: 8,
      chain: 21,
      end: 35,
      hp: 78,
      post: 36,
      lunge: 0.9,
      roll: -0.04,
      reach: 3.25,
      half: 0,
      cleave: 1,
      dir: 0,
      heavy: true,
      thrust: true,
      riposte: true
    },
    {
      clip: 'yThrust1',
      body: 'yTsuki',
      active: 8,
      chain: 21,
      end: 35,
      hp: 78,
      post: 36,
      lunge: 0.9,
      roll: 0.04,
      reach: 3.25,
      half: 0,
      cleave: 1,
      dir: 0,
      heavy: true,
      thrust: true,
      riposte: true
    }
  ],
  dash: {
    clip: 'yDash',
    body: 'yTsuki',
    active: 11,
    chain: 30,
    end: 46,
    hp: 72,
    post: 26,
    lunge: 1.8,
    roll: 0,
    reach: 3.1,
    half: 0,
    cleave: 1,
    dir: 0,
    heavy: true,
    thrust: true
  },
  jump: {
    clip: 'ySlam',
    body: 'yTataki',
    active: 14,
    chain: 35,
    end: 48,
    hp: 52,
    post: 38,
    lunge: 0.5,
    roll: 0,
    reach: 3,
    half: 0,
    cleave: 1,
    dir: 0,
    heavy: true
  }
};
const NAGINATA: ArmSet = {
  combo: [
    {
      clip: 'nSweep1',
      body: 'nYoko',
      active: 12,
      chain: 24,
      end: 40,
      hp: 48,
      post: 22,
      lunge: 0.4,
      roll: -0.06,
      reach: 2.6,
      half: 1.2,
      cleave: 2,
      dir: 1,
      heavy: true
    },
    {
      clip: 'nSweep2',
      body: 'nGyaku',
      active: 11,
      chain: 24,
      end: 40,
      hp: 48,
      post: 22,
      lunge: 0.4,
      roll: 0.06,
      reach: 2.6,
      half: 1.2,
      cleave: 2,
      dir: -1,
      heavy: true
    },
    {
      clip: 'nDown',
      body: 'nOroshi',
      active: 17,
      chain: 39,
      end: 54,
      hp: 72,
      post: 36,
      lunge: 0.75,
      roll: -0.02,
      reach: 2.7,
      half: 0,
      cleave: 1,
      dir: 0,
      heavy: true
    }
  ],
  side: [
    {
      clip: 'nSweep1',
      body: 'nYoko',
      active: 13,
      chain: 26,
      end: 42,
      hp: 50,
      post: 24,
      lunge: 0.15,
      roll: -0.07,
      reach: 2.65,
      half: 1.45,
      cleave: 3,
      dir: 1,
      heavy: true
    },
    {
      clip: 'nSweep2',
      body: 'nGyaku',
      active: 13,
      chain: 26,
      end: 42,
      hp: 50,
      post: 24,
      lunge: 0.15,
      roll: 0.07,
      reach: 2.65,
      half: 1.45,
      cleave: 3,
      dir: -1,
      heavy: true
    }
  ],
  back: {
    clip: 'nDown',
    body: 'nOroshi',
    active: 17,
    chain: 38,
    end: 52,
    hp: 62,
    post: 30,
    lunge: -0.8,
    roll: 0,
    reach: 2.7,
    half: 0,
    cleave: 1,
    dir: 0,
    heavy: true
  },
  riposte: [
    {
      clip: 'nSweep1',
      body: 'nYoko',
      active: 9,
      chain: 23,
      end: 39,
      hp: 74,
      post: 42,
      lunge: 0.8,
      roll: -0.09,
      reach: 2.75,
      half: 1.3,
      cleave: 3,
      dir: 1,
      heavy: true,
      riposte: true
    },
    {
      clip: 'nSweep2',
      body: 'nGyaku',
      active: 9,
      chain: 23,
      end: 39,
      hp: 74,
      post: 42,
      lunge: 0.8,
      roll: 0.09,
      reach: 2.75,
      half: 1.3,
      cleave: 3,
      dir: -1,
      heavy: true,
      riposte: true
    }
  ],
  dash: {
    clip: 'nSweep1',
    body: 'nYoko',
    active: 12,
    chain: 30,
    end: 46,
    hp: 62,
    post: 30,
    lunge: 1.4,
    roll: -0.08,
    reach: 2.7,
    half: 1.3,
    cleave: 3,
    dir: 1,
    heavy: true
  },
  jump: {
    clip: 'nDown',
    body: 'nOroshi',
    active: 14,
    chain: 37,
    end: 52,
    hp: 74,
    post: 40,
    lunge: 0.7,
    roll: 0,
    reach: 2.7,
    half: 0,
    cleave: 1,
    dir: 0,
    heavy: true
  }
};
/** 空を切った時と、柄で受け止められた時に、体勢を戻すのに余計にかかるフレーム */
export const WHIFF_F = 9,
  CLASH_F = 7;
/** 鉄砲を持っている時の近接は刀に持ち替えて行う */
export const ARMS: Record<Arm, ArmSet> = { katana: KATANA, yari: YARI, naginata: NAGINATA, teppo: KATANA };

/** HPと体幹。HPが減るほど体幹の戻りが遅く、ガード中は2倍の速さで戻る */
export class Vitals {
  hp: number;
  post = 0;
  private wait = 0;
  constructor(
    public maxHp: number,
    public maxPost: number,
    private base: number
  ) {
    this.hp = maxHp;
  }
  get hpR(): number {
    return this.hp / this.maxHp;
  }
  get postR(): number {
    return Math.min(1, this.post / this.maxPost);
  }
  recoverRate(guarding: boolean): number {
    return this.base * (0.25 + 0.75 * this.hpR) * (guarding ? 2 : 1);
  }
  /** 1フレーム進める。calm は息の落ち着き（切れるほど戻りが遅い） */
  tick(guarding: boolean, calm = 1): void {
    if (this.wait > 0) {
      this.wait--;
      return;
    }
    if (this.post > 0) this.post = Math.max(0, this.post - this.recoverRate(guarding) * calm * F);
  }
  /** 体幹を削る。上限に達したら true */
  addPost(v: number, hold = 45, cap = this.maxPost): boolean {
    this.post = Math.min(cap, this.post + v);
    this.wait = Math.max(this.wait, hold);
    return this.post >= this.maxPost;
  }
  hurt(v: number): boolean {
    this.hp = Math.max(0, this.hp - v);
    return this.hp <= 0;
  }
  reset(): void {
    this.hp = this.maxHp;
    this.post = 0;
    this.wait = 0;
  }
}
export type StrikeKind = 'slash' | 'thrust' | 'sweep' | 'shot';
export interface Strike {
  kind: StrikeKind;
  hp: number;
  post: number;
  reach: number;
  cos: number;
  dir: number;
  heavy: boolean;
}
export type StrikeResult = 'deflect' | 'block' | 'break' | 'hit' | 'dead' | 'evade' | 'mikiri' | 'leap' | 'miss' | 'wait';
export type SlashResult = 'none' | 'hit' | 'guard' | 'deflected' | 'broken';
/** 足軽の槍と刀、弾丸 */
export const SPEAR: Strike = { kind: 'slash', hp: 38, post: 20, reach: 3.15, cos: 0.8, dir: 0, heavy: false };
export const SWORD: Strike = { kind: 'slash', hp: 34, post: 17, reach: 1.75, cos: 0.55, dir: 1, heavy: false };
export const SHOT_HP = 80;

/** 戦績。武将も人が操る武者も同じ形で残す */
export type Fate = '待機' | '奮戦' | '手負い' | '討死';
export interface Rec {
  kills: number;
  wins: number;
  losses: number;
  deflects: number;
  shots: number;
  deaths: number;
  /** 作法破りの回数 */ fouls: number;
  /** 味方に刃や弾を当てた回数 */ slips: number;
  fate: Fate;
  by: string;
}
export const newRec = (): Rec => ({
  kills: 0,
  wins: 0,
  losses: 0,
  deflects: 0,
  shots: 0,
  deaths: 0,
  fouls: 0,
  slips: 0,
  fate: '待機',
  by: ''
});

/** 名のある戦い手（武将・自分・友人）。一騎討ちの単位になる */
export interface Fighter {
  readonly id: number;
  readonly side: 0 | 1;
  readonly name: string;
  readonly human: boolean;
  x: number;
  z: number;
  y: number;
  yaw: number;
  readonly alive: boolean;
  /** いま刃を交えている相手 */
  duel: Fighter | null;
  readonly rec: Rec;
  /** 相手の一太刀を受ける。離れた端末で判定する時は 'wait' を返す */
  take(s: Strike, by: Fighter): StrikeResult;
}
