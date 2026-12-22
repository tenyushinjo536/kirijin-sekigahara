// 音はすべて Web Audio API で合成する（音声ファイルなし）
import { clamp, rng, TAU } from '../core/math';

type Gen = (t: number, i: number) => number;
export type Sfx =
  | 'swing1'
  | 'swing2'
  | 'swing3'
  | 'foeSwing'
  | 'deflect'
  | 'guard'
  | 'clang'
  | 'hit'
  | 'hurt'
  | 'danger'
  | 'mikiri'
  | 'break'
  | 'execute'
  | 'step'
  | 'foot'
  | 'splash'
  | 'land'
  | 'drum'
  | 'drumBig'
  | 'conch'
  | 'charge'
  | 'cheer'
  | 'gun'
  | 'biwa'
  | 'heart'
  | 'inhale'
  | 'exhale'
  | 'draw'
  | 'glint'
  | 'ring'
  | 'wood'
  | 'snap'
  | 'fall'
  | 'zip'
  | 'lid'
  | 'lock'
  | 'fizz'
  | 'pour'
  | 'ram'
  | 'blow'
  | 'cloth';
export class Audio {
  private c: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private bgm!: GainNode;
  private amb!: GainNode;
  private buf = {} as Record<Sfx, AudioBuffer[]>;
  private vol = 0.85;
  private r = rng(3);
  private next = 0;
  private beat = 0;
  private mode: 'none' | 'march' | 'battle' | 'duel' | 'final' | 'calm' = 'none';
  private lx = 0;
  private lz = 0;
  private ly = 0;
  private rainG!: GainNode;
  private windG!: GainNode;
  private roarG!: GainNode;
  ready = false;
  private last = new Map<string, number>();

  private loops: AudioBuffer[] = [];
  private irLen = 2.4;
  private sr = 32000;
  /** 読み込み中に全部の波形を合成しておく（発音はまだしない） */
  async prepare(light: boolean): Promise<void> {
    let t = performance.now();
    const y = async () => {
      if (performance.now() - t > 14) {
        await new Promise<void>(r => setTimeout(r, 0));
        t = performance.now();
      }
    };
    this.irLen = light ? 1.2 : 2.4;
    await this.synth(y);
    await this.bakeLoops(y);
  }
  /** 最初の操作で呼ぶ（ブラウザは操作なしの発音を許さない） */
  async start(): Promise<void> {
    if (this.c) {
      this.held = false;
      if (this.c.state !== 'running') await this.c.resume().catch(() => {});
      return;
    }
    try {
      this.c = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const c = this.c;
    void c.resume().catch(() => {});
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.16;
    this.master = c.createGain();
    this.master.gain.value = this.vol;
    this.master.connect(comp);
    comp.connect(c.destination);
    const rv = c.createConvolver();
    rv.buffer = this.ir(this.irLen, c.sampleRate);
    this.wet = c.createGain();
    this.wet.gain.value = 0.5;
    this.wet.connect(rv);
    rv.connect(this.master);
    this.bgm = c.createGain();
    this.bgm.gain.value = 0.75;
    this.bgm.connect(this.master);
    this.bgm.connect(this.wet);
    this.amb = c.createGain();
    this.amb.gain.value = 0;
    this.amb.connect(this.master);
    this.ambience();
    this.amb.gain.linearRampToValueAtTime(1, c.currentTime + 2.5);
    this.ready = true;
  }
  volume(v: number): void {
    this.vol = v;
    if (this.c) this.master.gain.setTargetAtTime(v, this.c.currentTime, 0.04);
  }
  private held = false;
  /** 電話やほかのアプリで音が止められていたら、次に触れた時に戻す（iPhoneでは触れない限り戻らない） */
  wake(): void {
    if (this.c && !this.held && this.c.state !== 'running') void this.c.resume().catch(() => {});
  }
  suspend(on: boolean): void {
    this.held = on;
    if (this.c) void (on ? this.c.suspend() : this.c.resume()).catch(() => {});
  }
  private make(dur: number, f: Gen, gain = 0.9): AudioBuffer {
    const sr = this.sr,
      n = Math.floor(dur * sr),
      b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr }),
      d = b.getChannelData(0);
    let m = 1e-4;
    for (let i = 0; i < n; i++) {
      const v = f(i / sr, i);
      d[i] = v;
      const a = Math.abs(v);
      if (a > m) m = a;
    }
    for (let i = 0; i < n; i++) d[i] = (d[i]! / m) * gain * Math.min(1, (n - i) / 200);
    return b;
  }
  /** 谷に響く残響 */
  private ir(dur: number, sr: number): AudioBuffer {
    const n = Math.floor(dur * sr),
      b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n,
          k = 0.35 * (1 - t) + 0.04;
        lp += (Math.random() * 2 - 1 - lp) * k;
        d[i] = lp * (1 - t) ** 3.2 * (i < 900 ? i / 900 : 1) * 1.6;
      }
      for (const [ms, a] of [
        [190, 0.5],
        [420, 0.3],
        [730, 0.18]
      ] as const) {
        const k = Math.floor((ms / 1000) * sr) + ch * 260;
        for (let i = 0; i < 700; i++) if (k + i < n) d[k + i]! += (Math.random() * 2 - 1) * a * (1 - i / 700);
      }
    }
    return b;
  }

  private async synth(y: () => Promise<void>): Promise<void> {
    const sr = this.sr,
      N = () => Math.random() * 2 - 1,
      r = this.r;
    const bp = (f: (t: number) => number, q: number) => {
      let a = 0,
        b = 0;
      return (x: number, t: number) => {
        const w = 2 * Math.sin((Math.PI * Math.min(f(t), sr * 0.22)) / sr);
        a += w * b;
        const h = x - a - q * b;
        b += w * h;
        return b;
      };
    };
    // 鋼の響き：非整数倍音の束
    const steel = (base: number, dec: number, bright: number, dur: number, noise: number) => {
      const P = Array.from({ length: 13 }, (_, i) => ({
          f: base * [1, 1.51, 2.12, 2.76, 3.43, 4.21, 5.4, 6.33, 7.1, 8.6, 9.9, 11.3, 12.8][i]! * r.r(0.985, 1.015),
          a: Math.pow(0.8, i) * r.r(0.6, 1.2) * (i > 3 ? bright : 1),
          d: dec * (1 + i * 0.42) * r.r(0.8, 1.25),
          p: r() * TAU
        })),
        n = bp(() => 5200, 0.5);
      return this.make(dur, t => {
        let s = 0;
        for (const p of P) s += Math.sin(TAU * p.f * t * (1 + 0.004 * Math.exp(-t * 60)) + p.p) * p.a * Math.exp(-t * p.d);
        return s * (1 - Math.exp(-t * 4000)) + n(N(), t) * Math.exp(-t * 210) * noise;
      });
    };
    const whoosh = (dur: number, lo: number, hi: number, q: number, peak: number) => {
      const f = bp(t => lo + (hi - lo) * Math.exp(-((t / dur - peak) ** 2) * 16), q),
        g = bp(t => (lo + (hi - lo) * Math.exp(-((t / dur - peak) ** 2) * 16)) * 2.3, q);
      return this.make(dur, t => {
        const e = Math.exp(-((t / dur - peak) ** 2) * 19),
          x = N();
        return (f(x, t) + g(x, t) * 0.5) * e;
      });
    };
    const drum = (f0: number, f1: number, dec: number, dur: number, click: number) => {
      let ph = 0;
      const lp = bp(() => 900, 0.9);
      return this.make(dur, t => {
        const f = f1 + (f0 - f1) * Math.exp(-t * 24);
        ph += (TAU * f) / sr;
        return (
          (Math.sin(ph) + Math.sin(ph * 1.59) * 0.32 * Math.exp(-t * 14) + Math.sin(ph * 2.3) * 0.16 * Math.exp(-t * 26)) *
            Math.exp(-t * dec) +
          lp(N(), t) * Math.exp(-t * 60) * click
        );
      });
    };
    const voices = (n: number, dur: number, f0: number, form: [number, number][], env: Gen, vib: number) => {
      const V = Array.from({ length: n }, () => ({ f: f0 * r.r(0.72, 1.45), p: r() * TAU, d: r.r(0, 0.16), v: r.r(3, 7), g: r.r(0.5, 1) })),
        F = form.map(([f, q]) => bp(() => f, q));
      return this.make(dur, t => {
        let s = 0;
        for (const v of V) {
          const u = t - v.d;
          if (u < 0) continue;
          const f = v.f * (1 + 0.12 * env(u, 0) + vib * Math.sin(TAU * v.v * u + v.p));
          v.p += (TAU * f) / sr;
          const x = (v.p / TAU) % 1;
          s += (x * 2 - 1) * v.g * env(u, 0);
        }
        s = (s / n) * 3 + N() * 0.22 * env(t, 0);
        let o = 0;
        for (const q of F) o += q(s, t);
        return o;
      });
    };
    const B = this.buf;
    B.swing1 = [whoosh(0.26, 500, 2300, 0.42, 0.4), whoosh(0.27, 460, 2050, 0.42, 0.42)];
    B.swing2 = [whoosh(0.27, 560, 2600, 0.4, 0.4), whoosh(0.26, 520, 2400, 0.42, 0.38)];
    B.swing3 = [whoosh(0.38, 320, 1900, 0.4, 0.5)];
    B.foeSwing = [whoosh(0.34, 280, 1500, 0.45, 0.5), whoosh(0.33, 310, 1700, 0.45, 0.48)];
    await y();
    B.deflect = [steel(1480, 5.2, 1.25, 1.5, 1.6), steel(1620, 5.6, 1.3, 1.45, 1.6), steel(1390, 4.9, 1.2, 1.55, 1.7)]; // 高く澄んだ弾き
    await y();
    {
      const body = (b: number) => {
        const a = steel(b, 17, 0.5, 0.5, 1.3),
          d = a.getChannelData(0);
        let ph = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          ph += (TAU * (170 * Math.exp(-t * 20) + 70)) / sr;
          d[i] = d[i]! * 0.62 + Math.sin(ph) * Math.exp(-t * 26) * 0.6;
        }
        return a;
      };
      B.guard = [body(610), body(560), body(660)];
    } // 鈍い受け
    await y();
    B.clang = [steel(1150, 9, 0.8, 0.7, 1.1), steel(980, 10, 0.8, 0.7, 1.1), steel(1290, 9, 0.9, 0.7, 1)];
    await y();
    {
      const cr = (a: number) => {
        const lo = bp(() => 210, 0.7),
          hi = bp(t => 2600 - t * 6000, 0.6);
        let ph = 0;
        return this.make(0.34, t => {
          ph += (TAU * (120 * Math.exp(-t * 18) + 48)) / sr;
          return Math.sin(ph) * Math.exp(-t * 15) * 1.1 + lo(N(), t) * Math.exp(-t * 20) * 1.7 + hi(N(), t) * Math.exp(-t * 38) * a;
        });
      };
      B.hit = [cr(1.4), cr(1.1)];
      B.hurt = [cr(0.5)];
    }
    await y();
    {
      let p1 = 0,
        p2 = 0;
      B.danger = [
        this.make(1.15, t => {
          const f = 1046 * (1 + 0.012 * Math.sin(TAU * 6 * t));
          p1 += (TAU * f) / sr;
          p2 += (TAU * f * 1.498) / sr;
          const e = (1 - Math.exp(-t * 90)) * Math.exp(-t * 3.4),
            g = Math.exp(-t * 11);
          return (
            (Math.sin(p1) + Math.sin(p2) * 0.75 + Math.sin(p1 * 2.76) * 0.45 * g + Math.sin(p2 * 3.1) * 0.3 * g) * e +
            Math.sin(TAU * 62 * t) * Math.exp(-t * 6) * 1.1 +
            N() * Math.exp(-t * 80) * 0.5
          );
        })
      ];
    } // 危
    await y();
    B.mikiri = [
      (() => {
        const a = steel(860, 7, 0.8, 0.9, 1.4),
          d = a.getChannelData(0);
        let ph = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          ph += (TAU * (95 * Math.exp(-t * 12) + 38)) / sr;
          d[i] = d[i]! * 0.55 + Math.sin(ph) * Math.exp(-t * 9) * 0.8;
        }
        return a;
      })()
    ];
    await y();
    B.break = [
      (() => {
        const a = steel(760, 3.6, 1.1, 1.7, 1.8),
          d = a.getChannelData(0);
        let ph = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          ph += (TAU * (130 * Math.exp(-t * 9) + 34)) / sr;
          d[i] = d[i]! * 0.6 + Math.sin(ph) * Math.exp(-t * 4.5) * 0.75;
        }
        return a;
      })()
    ];
    await y();
    {
      let ph = 0;
      const lo = bp(() => 420, 0.8),
        hi = bp(t => 5200 * Math.exp(-t * 5) + 500, 0.5);
      B.execute = [
        this.make(1.7, t => {
          ph += (TAU * (78 * Math.exp(-t * 6) + 30)) / sr;
          const c = Math.max(0, t - 0.05);
          return (
            Math.sin(ph) * Math.exp(-t * 2.6) * 1.2 +
            lo(N(), t) * Math.exp(-t * 13) * 1.6 +
            hi(N(), t) * Math.exp(-c * 9) * 0.8 * (t > 0.05 ? 1 : 0)
          );
        })
      ];
    }
    await y();
    B.step = [whoosh(0.22, 160, 620, 0.7, 0.3)];
    {
      const ft = (f: number, w: number) => {
        const a = bp(() => f, 0.9),
          b = bp(t => 1500 - t * 5200, 0.8);
        return this.make(0.17, t => a(N(), t) * Math.exp(-t * 34) * 1.6 + b(N(), t) * w * Math.exp(-((t - 0.035) ** 2) * 1500));
      };
      B.foot = [ft(170, 0.7), ft(150, 1), ft(190, 0.8), ft(160, 1.2)];
      B.splash = [ft(260, 2.2), ft(230, 2.6)];
      B.land = [ft(110, 1.6)];
    }
    await y();
    B.drum = [drum(112, 62, 5.2, 0.95, 1.1), drum(108, 60, 5.4, 0.95, 1.2)];
    B.drumBig = [drum(88, 41, 2.7, 1.9, 1.4)]; // 陣太鼓
    await y();
    {
      let ph = 0,
        p2 = 0;
      const f1 = bp(() => 520, 0.25),
        f2 = bp(() => 1080, 0.3),
        br = bp(() => 900, 0.8);
      B.conch = [
        this.make(3.7, t => {
          const g = t < 0.5 ? 187 + t * 24 : t < 2.3 ? 199 + 88 * clamp((t - 0.5) / 0.32) : 287 - 64 * clamp((t - 2.6) / 0.8),
            v = 1 + 0.007 * Math.sin(TAU * 5.1 * t) * clamp((t - 0.8) / 0.8);
          ph += (TAU * g * v) / sr;
          p2 += (TAU * g * 1.004 * v) / sr;
          const e = clamp(t / 0.16) * clamp((3.6 - t) / 0.55),
            s = Math.tanh(Math.sin(ph) * 2.2 + Math.sin(p2 * 2) * 0.7) + Math.sin(ph * 3) * 0.22;
          return (s * 0.5 + f1(s, t) * 0.7 + f2(s, t) * 0.35 + br(N(), t) * 0.14) * e;
        })
      ];
    } // 法螺貝
    await y();
    B.charge = [
      voices(
        15,
        2.3,
        175,
        [
          [640, 0.22],
          [1080, 0.25],
          [2500, 0.4]
        ],
        t => clamp(t / 0.22) * Math.exp(-Math.max(0, t - 0.9) * 1.7),
        0.02
      )
    ];
    B.cheer = [
      voices(
        17,
        1.5,
        165,
        [
          [430, 0.2],
          [820, 0.25],
          [2300, 0.5]
        ],
        t => clamp(t / 0.07) * Math.exp(-Math.max(0, t - 0.5) * 3.6),
        0.012
      )
    ];
    await y();
    {
      let ph = 0;
      const lo = bp(t => 1400 * Math.exp(-t * 9) + 130, 0.7);
      B.gun = [
        this.make(1.5, t => {
          ph += (TAU * (90 * Math.exp(-t * 14) + 36)) / sr;
          return N() * Math.exp(-t * 95) * 1.2 + lo(N(), t) * Math.exp(-t * 5.5) * 2.2 + Math.sin(ph) * Math.exp(-t * 7);
        })
      ];
    }
    await y();
    // 琵琶：弦をはじく（カープラス・ストロング）
    B.biwa = [146.8, 155.6, 196, 220, 233.1, 293.7].map(f => {
      const n = Math.round(sr / f),
        l = new Float32Array(n).map(() => N());
      let k = 0,
        pv = 0;
      return this.make(
        2.1,
        t => {
          const v = l[k]!,
            w = (v + pv) * 0.5 * 0.9935;
          pv = v;
          l[k] = w;
          k = (k + 1) % n;
          return Math.tanh(v * 1.6) * (1 + 0.5 * Math.exp(-t * 30)) + N() * Math.exp(-t * 160) * 0.5;
        },
        0.75
      );
    });
    await y();
    {
      const breath = (dur: number, f0: number, f1: number, up: number, q: number) => {
        const a = bp(t => f0 + (f1 - f0) * (t / dur), q),
          b = bp(t => (f0 + (f1 - f0) * (t / dur)) * 2.3, q * 0.8);
        return this.make(
          dur,
          t => {
            const n = N(),
              e = Math.sin(Math.PI * Math.min(1, (t / dur) ** up));
            return (a(n, t) + b(n, t) * 0.35) * e;
          },
          0.8
        );
      };
      B.inhale = [breath(0.46, 900, 1500, 0.8, 0.5), breath(0.42, 1000, 1620, 0.85, 0.5)];
      B.exhale = [breath(0.62, 1150, 560, 0.5, 0.42), breath(0.56, 1060, 520, 0.55, 0.42)];
    } // 吸う息は高く細く、吐く息は低く抜ける
    B.heart = [drum(62, 40, 13, 0.34, 0.1)];
    B.draw = [
      (() => {
        const h = bp(t => 2600 + t * 5200, 0.16);
        return this.make(0.62, t => h(N(), t) * clamp(t / 0.05) * Math.exp(-Math.max(0, t - 0.34) * 12));
      })()
    ];
    B.glint = [steel(2900, 8, 1.2, 0.5, 0.1)];
    await y();
    // 弾いた後に残る澄んだ響き、柄の受け、折れる音、倒れる音
    B.ring = [steel(2240, 1.9, 0.9, 2.2, 0.1)];
    await y();
    {
      const wd = (f: number) => {
        const n = bp(() => 1700, 0.5);
        return this.make(
          0.24,
          t =>
            Math.sin(TAU * f * t) * Math.exp(-t * 32) +
            Math.sin(TAU * f * 1.83 * t) * 0.6 * Math.exp(-t * 46) +
            n(N(), t) * Math.exp(-t * 130) * 1.6
        );
      };
      B.wood = [wd(310), wd(275), wd(345)];
      const cr = bp(() => 2300, 0.4),
        lo = bp(() => 260, 0.6);
      B.snap = [
        this.make(0.42, t => {
          const k = [0, 0.021, 0.038, 0.07, 0.09].reduce((a, q) => a + (t > q ? Math.exp(-(t - q) * 190) : 0), 0);
          return cr(N(), t) * k * 1.8 + lo(N(), t) * Math.exp(-t * 26) * 1.6;
        })
      ];
    }
    {
      const th = (f: number) => {
        const lo = bp(() => f, 0.8),
          pl = bp(() => 2900, 0.3);
        let ph = 0;
        return this.make(0.6, t => {
          ph += (TAU * (84 * Math.exp(-t * 16) + 38)) / sr;
          const r = [0.05, 0.13, 0.19, 0.27].reduce((a, q) => a + (t > q ? Math.exp(-(t - q) * 70) : 0), 0);
          return Math.sin(ph) * Math.exp(-t * 14) * 1.1 + lo(N(), t) * Math.exp(-t * 17) * 1.5 + pl(N(), t) * r * 0.35;
        });
      };
      B.fall = [th(150), th(130)];
      const z = bp(t => 4200 * Math.exp(-t * 6.5) + 600, 0.12);
      B.zip = [this.make(0.32, t => z(N(), t) * Math.exp(-(((t - 0.07) / 0.06) ** 2)))];
    }
    await y();
    // 火縄銃：火蓋、火挟み、口薬の燃える音、玉薬を注ぐ音、かるか、火を吹く息
    {
      const tick = steel(3150, 58, 0.7, 0.12, 0.9),
        clack = steel(1650, 42, 0.8, 0.16, 2.2);
      B.lid = [tick];
      B.lock = [clack];
      const hs = bp(() => 5200, 0.7);
      B.fizz = [this.make(0.3, t => hs(N(), t) * clamp(t / 0.008) * Math.exp(-t * 15))];
      const gr = bp(() => 3400, 0.5);
      B.pour = [this.make(1.0, t => gr(Math.random() < 0.09 ? N() * 3 : 0, t) * clamp(t / 0.12) * clamp((0.95 - t) / 0.3))];
      const sc = bp(t => 900 + t * 1500, 0.5);
      B.ram = [
        this.make(
          0.3,
          t =>
            sc(N(), t) * (0.6 + 0.4 * Math.sin(t * 190)) * clamp(t / 0.04) * clamp((0.26 - t) / 0.08) +
            Math.sin(TAU * 190 * t) * (t > 0.2 ? Math.exp(-(t - 0.2) * 60) * 0.7 : 0)
        )
      ];
      const bl = bp(t => 700 - t * 260, 0.6);
      B.blow = [this.make(0.75, t => bl(N(), t) * Math.sin(clamp(t / 0.72) * Math.PI) ** 1.4)];
      const cl = bp(() => 1500, 0.9);
      B.cloth = [this.make(0.3, t => cl(N(), t) * Math.exp(-(((t - 0.1) / 0.07) ** 2)))];
    }
    await y();
  }
  /** 雨と風、遠い戦場のざわめき */
  private async bakeLoops(y: () => Promise<void>): Promise<void> {
    const loop = async (dur: number, sr: number, ch: number, f: Gen) => {
      const n = Math.floor(dur * sr),
        b = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr });
      for (let c = 0; c < ch; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < n; i++) {
          d[i] = f(i / sr, i);
          if ((i & 16383) === 0) await y();
        }
        const x = Math.floor(0.4 * sr);
        for (let i = 0; i < x; i++) {
          const k = i / x;
          d[i] = d[i]! * k + d[n - x + i]! * (1 - k);
        }
      }
      this.loops.push(b);
    };
    let a = 0,
      b2 = 0;
    await loop(4.4, 24000, 2, () => {
      const x = Math.random() * 2 - 1;
      a += (x - a) * 0.5;
      const drop = Math.random() < 0.0016 ? (Math.random() - 0.5) * 5 : 0;
      b2 = b2 * 0.84 + drop;
      return (x - a) * 0.16 + b2 * 0.32;
    });
    let w = 0;
    await loop(8, 8000, 2, () => {
      w += (Math.random() * 2 - 1 - w) * 0.09;
      return w * 1.7;
    });
    const V = Array.from({ length: 15 }, () => ({ f: this.r.r(105, 260), p: this.r() * TAU, m: this.r.r(0.12, 0.7), q: this.r() * TAU }));
    let q1 = 0,
      q2 = 0;
    await loop(6.4, 11025, 2, t => {
      let s = 0;
      for (const v of V) {
        v.p += (v.f * (1 + 0.04 * Math.sin(TAU * v.m * 2 * t + v.q))) / 11025;
        s += ((v.p % 1) * 2 - 1) * Math.max(0, Math.sin(TAU * v.m * t + v.q)) ** 2;
      }
      s = s / 4 + (Math.random() * 2 - 1) * 0.5;
      q1 += (s - q1) * 0.34;
      q2 += (q1 - q2) * 0.09;
      return (q1 - q2) * 0.9;
    });
  }
  private ambience(): void {
    const c = this.c!,
      run = (i: number) => {
        const s = c.createBufferSource(),
          b = this.loops[i]!;
        s.buffer = b;
        s.loop = true;
        s.loopEnd = b.duration - 0.4;
        s.start();
        return s;
      };
    const rf = c.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 900;
    this.rainG = c.createGain();
    this.rainG.gain.value = 0.2;
    run(0).connect(rf);
    rf.connect(this.rainG);
    this.rainG.connect(this.amb);
    const wf = c.createBiquadFilter(),
      lfo = c.createOscillator(),
      lg = c.createGain();
    wf.type = 'bandpass';
    wf.frequency.value = 340;
    wf.Q.value = 0.8;
    this.windG = c.createGain();
    this.windG.gain.value = 0.3;
    lfo.frequency.value = 0.11;
    lg.gain.value = 150;
    lfo.connect(lg);
    lg.connect(wf.frequency);
    lfo.start();
    run(1).connect(wf);
    wf.connect(this.windG);
    this.windG.connect(this.amb);
    const of = c.createBiquadFilter();
    of.type = 'lowpass';
    of.frequency.value = 950;
    this.roarG = c.createGain();
    this.roarG.gain.value = 0;
    run(2).connect(of);
    of.connect(this.roarG);
    this.roarG.connect(this.amb);
    this.roarG.connect(this.wet);
  }
  setAmb(rain: number, wind: number, roar: number): void {
    if (!this.ready) return;
    const t = this.c!.currentTime;
    this.rainG.gain.setTargetAtTime(rain * 0.24, t, 1.2);
    this.windG.gain.setTargetAtTime(wind * 0.42, t, 1.2);
    this.roarG.gain.setTargetAtTime(roar * 0.34, t, 1.2);
  }
  listener(x: number, z: number, yaw: number): void {
    this.lx = x;
    this.lz = z;
    this.ly = yaw;
  }

  play(n: Sfx, vol = 1, rate = 1, wet = 0.25, pan = 0, when = 0, bus: 'fx' | 'bgm' = 'fx', idx = -1): void {
    if (!this.ready) return;
    const c = this.c!,
      L = this.buf[n],
      b = L[idx >= 0 ? idx % L.length : Math.floor(Math.random() * L.length)]!,
      s = c.createBufferSource(),
      g = c.createGain(),
      t = c.currentTime + when;
    s.buffer = b;
    s.playbackRate.value = rate * (bus === 'fx' ? 0.97 + Math.random() * 0.06 : 1);
    g.gain.value = vol;
    s.connect(g);
    let o: AudioNode = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p);
      o = p;
    }
    o.connect(bus === 'bgm' ? this.bgm : this.master);
    if (wet > 0) {
      const w = c.createGain();
      w.gain.value = wet;
      o.connect(w);
      w.connect(this.wet);
    }
    s.start(t);
  }
  /** 離れた前線の音。霧の向こうから、低くくぐもって届く */
  far(n: Sfx, x: number, z: number, vol = 1, rate = 0.7): void {
    if (!this.ready) return;
    const dx = x - this.lx,
      dz = z - this.lz,
      d = Math.hypot(dx, dz),
      c = Math.cos(this.ly),
      s = Math.sin(this.ly),
      v = vol * Math.exp(-d / 260);
    if (v > 0.015)
      this.play(n, v, rate * (0.94 + Math.random() * 0.12), 0.92, ((dx * c - dz * s) / Math.max(d, 1)) * 0.7, Math.min(0.9, d / 340));
  }
  /** 位置のある音。遠いほど小さく、こもって響く */
  at(n: Sfx, x: number, z: number, vol = 1, rate = 1, gap = 0): void {
    if (!this.ready) return;
    const now = performance.now();
    if (gap && now - (this.last.get(n) ?? 0) < gap) return;
    this.last.set(n, now);
    const dx = x - this.lx,
      dz = z - this.lz,
      d = Math.hypot(dx, dz),
      c = Math.cos(this.ly),
      s = Math.sin(this.ly),
      side = (dx * c - dz * s) / Math.max(d, 0.5),
      v = vol / (1 + d * d * 0.012);
    if (v > 0.012) this.play(n, v, rate, 0.2 + Math.min(0.7, d * 0.02), side * 0.8);
  }

  music(m: Audio['mode']): void {
    if (this.mode === m) return;
    this.mode = m;
    this.beat = 0;
    if (this.c) this.next = this.c.currentTime + 0.25;
  }
  /** 太鼓と琵琶を先読みで並べる */
  tick(): void {
    if (!this.ready || this.mode === 'none') return;
    const c = this.c!;
    if (c.state !== 'running') return;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.3) {
      const w = this.next - c.currentTime,
        b = this.beat,
        r = Math.random();
      let step = 0.25;
      if (this.mode === 'march') {
        step = 0.36;
        const k = b % 16;
        if (k % 4 === 0) this.play('drum', k === 0 ? 0.62 : 0.42, k === 0 ? 0.92 : 1, 0.5, -0.25, w, 'bgm');
        if (k === 6 || k === 14 || k === 15) this.play('drum', 0.22, 1.16, 0.5, 0.3, w, 'bgm');
        if (b % 64 === 40) this.play('conch', 0.2, 0.96, 0.9, -0.5, w, 'bgm');
      } else if (this.mode === 'battle') {
        step = 0.186;
        const k = b % 32;
        if ([0, 6, 16, 22].includes(k)) this.play('drumBig', k === 0 ? 0.56 : 0.38, k === 0 ? 1 : 1.07, 0.4, 0, w, 'bgm');
        if ([3, 4, 8, 10, 12, 14, 19, 20, 24, 26, 28, 29, 30, 31].includes(k))
          this.play('drum', 0.17 + r * 0.15 + (k > 27 ? 0.07 : 0), 0.95 + (k % 3) * 0.07, 0.35, k & 1 ? 0.4 : -0.4, w, 'bgm');
        if ([0, 12, 16, 27].includes(k) && r < 0.8)
          this.play('biwa', 0.2, k === 27 ? 1.06 : 1, 0.5, 0.15, w, 'bgm', [0, 1, 0, 2][k >> 3] ?? 0);
        if (b % 128 === 96) this.play('conch', 0.16, 0.92, 0.9, 0.5, w, 'bgm');
      } else if (this.mode === 'duel') {
        step = 0.2;
        const k = b % 32;
        if (k === 0 || k === 18) this.play('drumBig', 0.52, 1, 0.45, 0, w, 'bgm');
        if ([6, 8, 14, 22, 24, 27, 30].includes(k))
          this.play('drum', 0.2 + r * 0.14, 0.9 + (k & 3) * 0.06, 0.4, k & 4 ? 0.35 : -0.35, w, 'bgm');
        if ([4, 11, 20, 25].includes(k) && r < 0.7) this.play('biwa', 0.24, 1, 0.55, 0.2, w, 'bgm', Math.floor(r * 40) % 6);
      } else if (this.mode === 'final') {
        step = 0.165;
        const k = b % 32;
        if (k % 8 === 0) this.play('drumBig', k === 0 ? 0.62 : 0.42, 1.06, 0.4, 0, w, 'bgm');
        if ([3, 6, 7, 11, 14, 15, 19, 22, 23, 26, 28, 29, 30, 31].includes(k))
          this.play('drum', 0.2 + r * 0.16, 0.95 + (k % 3) * 0.08, 0.35, k & 1 ? 0.4 : -0.4, w, 'bgm');
        if ([0, 5, 10, 16, 21, 26].includes(k))
          this.play('biwa', 0.27, k === 26 ? 1.06 : 1, 0.5, -0.15, w, 'bgm', [0, 1, 3, 4, 5, 1][(k / 5) | 0] ?? 0);
      } else {
        step = 1.1;
        if (r < 0.5) this.play('biwa', 0.2, 0.75, 0.8, r - 0.25, w, 'bgm', Math.floor(r * 12));
      }
      this.next += step;
      this.beat++;
    }
  }
}
