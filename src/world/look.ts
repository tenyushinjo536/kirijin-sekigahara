// 刻々と変わる霧と光の配色
import * as THREE from 'three';
import { U, syncFog } from '../render/glsl';
import { lerp, lin } from '../core/math';

export interface Look {
  fog: number;
  h: number;
  fogC: number;
  fogHi: number;
  fogSun: number;
  sun: number;
  sunI: number;
  sky: number;
  skyI: number;
  gnd: number;
  hor: number;
  patch: number;
  rain: number;
  cloud: number;
  expo: number;
  sat: number;
  sunY: number;
}
export const LOOK = {
  /** 題字：明るむ霧に行軍の影 */
  title: {
    fog: 0.043,
    h: 13,
    fogC: 0x8b918f,
    fogHi: 0xb9bbb4,
    fogSun: 0xb98a52,
    sun: 0xffcf98,
    sunI: 0.8,
    sky: 0xa2a9ac,
    skyI: 0.85,
    gnd: 0x4a463c,
    hor: 0xb9b8ae,
    patch: 0.9,
    rain: 0.55,
    cloud: 1,
    expo: 1.4,
    sat: 0.62,
    sunY: 0.24
  },
  /** 夜明け前：青く深い霧と松明 */
  dawn: {
    fog: 0.046,
    h: 15,
    fogC: 0x56626d,
    fogHi: 0x8d979d,
    fogSun: 0x8a5a34,
    sun: 0xffb27a,
    sunI: 0.55,
    sky: 0x8492a0,
    skyI: 0.72,
    gnd: 0x35322c,
    hor: 0x8e979c,
    patch: 0.85,
    rain: 1,
    cloud: 1,
    expo: 1.32,
    sat: 0.84,
    sunY: 0.2
  },
  /** 開戦の刻：霧が薄れ始める */
  morning: {
    fog: 0.038,
    h: 15,
    fogC: 0x747873,
    fogHi: 0xaaaaa2,
    fogSun: 0xb5773c,
    sun: 0xffc489,
    sunI: 0.9,
    sky: 0x98a2a8,
    skyI: 0.8,
    gnd: 0x423c32,
    hor: 0xb2ada0,
    patch: 0.95,
    rain: 0.8,
    cloud: 0.95,
    expo: 1.2,
    sat: 0.88,
    sunY: 0.28
  },
  /** 巳の刻：霧が薄れ、野が見え始める */
  day: {
    fog: 0.0195,
    h: 18,
    fogC: 0x84887f,
    fogHi: 0xb4b4aa,
    fogSun: 0xbf8b50,
    sun: 0xffd2a0,
    sunI: 1.2,
    sky: 0x9aa7b0,
    skyI: 0.84,
    gnd: 0x494134,
    hor: 0xbcb6a6,
    patch: 0.95,
    rain: 0.3,
    cloud: 0.82,
    expo: 1.15,
    sat: 0.93,
    sunY: 0.42
  },
  /** 正午：盆地が見渡せる */
  noon: {
    fog: 0.0125,
    h: 22,
    fogC: 0x8f9188,
    fogHi: 0xbebdb2,
    fogSun: 0xcc9f68,
    sun: 0xffe2b8,
    sunI: 1.6,
    sky: 0x9cafbd,
    skyI: 0.9,
    gnd: 0x52483a,
    hor: 0xc8c2b0,
    patch: 1,
    rain: 0,
    cloud: 0.62,
    expo: 1.06,
    sat: 0.97,
    sunY: 0.55
  },
  /** 未の刻：傾き始めた日と煙 */
  late: {
    fog: 0.0145,
    h: 19,
    fogC: 0x8c7e69,
    fogHi: 0xc3b395,
    fogSun: 0xdf943f,
    sun: 0xffc27e,
    sunI: 1.5,
    sky: 0x9ba4a7,
    skyI: 0.82,
    gnd: 0x4c3f2d,
    hor: 0xccb890,
    patch: 1,
    rain: 0,
    cloud: 0.6,
    expo: 1.1,
    sat: 0.97,
    sunY: 0.36
  },
  /** 決戦（友人との会戦）：煙と金色の霧 */
  battle: {
    fog: 0.034,
    h: 13,
    fogC: 0x857a67,
    fogHi: 0xbcae93,
    fogSun: 0xd98a3a,
    sun: 0xffbe78,
    sunI: 1.15,
    sky: 0x9b9f9f,
    skyI: 0.78,
    gnd: 0x483c2c,
    hor: 0xc6b490,
    patch: 1,
    rain: 0.45,
    cloud: 0.8,
    expo: 1.14,
    sat: 0.92,
    sunY: 0.34
  },
  /** 決着：霧が晴れ、盆地が開ける */
  clear: {
    fog: 0.0032,
    h: 30,
    fogC: 0xa4a89f,
    fogHi: 0xc8ccc6,
    fogSun: 0xffb765,
    sun: 0xffe0b0,
    sunI: 2.1,
    sky: 0x9db2c6,
    skyI: 0.95,
    gnd: 0x5a4c36,
    hor: 0xd8cdb2,
    patch: 0.8,
    rain: 0,
    cloud: 0.45,
    expo: 1.02,
    sat: 1,
    sunY: 0.5
  }
} as const satisfies Record<string, Look>;
export type LookKey = keyof typeof LOOK;

export class Atmosphere {
  /** three.js の FogExp2。濃さと色はここを通して全マテリアルに届く */
  readonly fog = new THREE.FogExp2(0x56626d, 0.046);
  private cur: Look = { ...LOOK.dawn };
  private a: Look = { ...LOOK.dawn };
  private b: Look = { ...LOOK.dawn };
  private t = 1;
  private dur = 1;
  private v = new THREE.Vector3();
  cloud = 1;
  rain = 1;
  expo = 1.3;
  sat = 0.85;
  constructor(scene: THREE.Scene) {
    scene.fog = this.fog;
    this.apply();
  }
  to(k: LookKey, dur: number): void {
    this.a = { ...this.cur };
    this.b = { ...LOOK[k] };
    this.t = 0;
    this.dur = Math.max(dur, 0.001);
  }
  private col(a: number, b: number, t: number, o: THREE.Vector3, k: number): void {
    o.copy(lin(a))
      .lerp(this.v.copy(lin(b)), t)
      .multiplyScalar(k);
  }
  update(dt: number, groundY: number): void {
    this.t = Math.min(1, this.t + dt / this.dur);
    const t = this.t * this.t * (3 - 2 * this.t),
      a = this.a,
      b = this.b,
      m = (k: 'fog' | 'h' | 'sunI' | 'skyI' | 'patch' | 'rain' | 'cloud' | 'expo' | 'sat' | 'sunY') => (this.cur[k] = lerp(a[k], b[k], t));
    const c = new THREE.Vector3();
    this.col(a.fogC, b.fogC, t, c, 1);
    this.fog.color.setRGB(c.x, c.y, c.z);
    this.fog.density = m('fog');
    const si = m('sunI'),
      sk = m('skyI');
    this.col(a.fogHi, b.fogHi, t, U.uFogHi.value, 1);
    this.col(a.fogSun, b.fogSun, t, U.uFogSun.value, 1);
    this.col(a.sun, b.sun, t, U.uSunCol.value, si * 1.7);
    this.col(a.sky, b.sky, t, U.uSkyCol.value, sk);
    this.col(a.gnd, b.gnd, t, U.uGndCol.value, sk);
    this.col(a.hor, b.hor, t, U.uHor.value, 0.5 + sk * 0.5);
    U.uFogA.value.set(0, 1 / m('h'), groundY + 1.5, m('patch'));
    const y = m('sunY'),
      n = Math.sqrt(1 - y * y);
    U.uSunDir.value.set(0.894 * n, y, 0.447 * n);
    this.rain = U.uRain.value = m('rain');
    this.cloud = m('cloud');
    this.expo = m('expo');
    this.sat = m('sat');
    if (this.t >= 1) {
      for (const k of ['fogC', 'fogHi', 'fogSun', 'sun', 'sky', 'gnd', 'hor'] as const) this.cur[k] = b[k];
    }
    this.apply();
  }
  private apply(): void {
    syncFog(this.fog);
  }
}
