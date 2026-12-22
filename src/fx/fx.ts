// 剣戟と戦場の演出：火花、墨の飛沫、煙、霧を裂く一閃、灯り
import * as THREE from 'three';
import { Sprites, Sp } from './sprites';
import { U, setFlash, N_FLASH } from '../render/glsl';
import { clamp, rand, smooth, TAU } from '../core/math';
import type { World } from '../world/terrain';
import type { Quality } from '../core/quality';
import type { TorchAt } from '../army/army';

interface Light {
  x: number;
  y: number;
  z: number;
  w: number;
  k: number;
}
interface Cut {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  t: number;
  dur: number;
  len: number;
  wid: number;
}
export class Fx {
  readonly add: Sprites;
  readonly mix: Sprites;
  private lights: Light[] = [];
  private cuts: Cut[] = [];
  private smokeT = 0;
  torchAt: TorchAt[] = [];
  constructor(
    scene: THREE.Scene,
    private world: World,
    private q: Quality
  ) {
    const h = (x: number, z: number) => world.h(x, z);
    this.add = new Sprites(scene, q.tier === 'low' ? 260 : 460, true, h);
    this.mix = new Sprites(scene, q.tier === 'low' ? 120 : 220, false, h);
  }

  /** 刀がぶつかった火花。dir は飛ぶ向き、power 0.3(遠景)〜1.6(弾き) */
  sparks(x: number, y: number, z: number, dx: number, dy: number, dz: number, power: number, gold = 1): void {
    const n = Math.round((this.q.tier === 'low' ? 20 : 34) * power);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU),
        e = rand(-0.5, 1),
        s = rand(1.4, 7.5) * (0.5 + power * 0.5),
        c = Math.sqrt(Math.max(0, 1 - e * e * 0.7));
      this.add.add({
        type: Sp.Spark,
        x,
        y,
        z,
        vx: (Math.cos(a) * c * 0.75 + dx) * s,
        vy: (e * 0.8 + dy) * s,
        vz: (Math.sin(a) * c * 0.75 + dz) * s,
        grav: 9.8,
        drag: 1.7,
        size: rand(0.006, 0.0135) * (power > 0.8 ? 1.15 : 1),
        life: rand(0.16, 0.62) * (0.7 + power * 0.3),
        r: 2,
        g: 0.95 + 0.35 * gold * rand(0.4, 1),
        b: 0.28 + (1 - gold) * 0.9,
        a: 1,
        ground: true
      });
    }
    this.add.add({ type: Sp.Glow, x, y, z, size: 0.3 * power, grow: 1.2, life: 0.11, r: 1.4, g: 0.75, b: 0.28, a: 0.55 });
    if (power > 0.8)
      this.add.add({
        type: Sp.Star,
        x,
        y,
        z,
        size: 0.27 * power,
        grow: 1.1,
        life: 0.1,
        r: 1.7,
        g: 1.25,
        b: 0.7,
        a: 0.8,
        rot: rand(-0.5, 0.5)
      });
    this.light(x, y, z, 0.026 * power, 13);
  }
  /** 弾き成功：視界いっぱいの火花と衝撃の輪 */
  deflect(x: number, y: number, z: number, cam: THREE.Vector3, dirX: number, power = 1): void {
    const vx = cam.x - x,
      vy = cam.y - y,
      vz = cam.z - z,
      l = Math.hypot(vx, vy, vz) || 1;
    this.sparks(x, y, z, (vx / l) * 0.55 + dirX * 0.2, 0.35, (vz / l) * 0.55, 1.7 * power);
    const n = Math.round((this.q.tier === 'low' ? 26 : 58) * power);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU),
        s = rand(3, 9.5),
        sx = -vz / l,
        sz = vx / l;
      this.add.add({
        type: Sp.Spark,
        x,
        y,
        z,
        vx: sx * Math.cos(a) * s + (vx / l) * rand(0.2, 2.2),
        vy: Math.sin(a) * s,
        vz: sz * Math.cos(a) * s + (vz / l) * rand(0.2, 2.2),
        grav: 7,
        drag: 2.4,
        size: rand(0.004, 0.0095),
        life: rand(0.2, 0.62),
        r: 2,
        g: rand(1, 1.6),
        b: rand(0.3, 0.8),
        a: 1,
        ground: true
      });
    }
    this.add.add({ type: Sp.Ring, x, y, z, size: 0.1, grow: 6.5, life: 0.16, r: 1, g: 0.7, b: 0.38, a: 0.3 * power });
    // ゆっくり舞い落ちる火の粉
    for (let i = 0; i < (this.q.tier === 'low' ? 8 : 18) * power; i++)
      this.add.add({
        type: Sp.Spark,
        x: x + rand(-0.1, 0.1),
        y: y + rand(-0.05, 0.15),
        z: z + rand(-0.1, 0.1),
        vx: rand(-1.6, 1.6) + (vx / l) * 0.6,
        vy: rand(0.2, 2.4),
        vz: rand(-1.6, 1.6) + (vz / l) * 0.6,
        grav: 2.6,
        drag: 1.9,
        size: rand(0.004, 0.008),
        life: rand(0.7, 1.6),
        r: 2,
        g: rand(0.6, 1),
        b: 0.2,
        a: 0.9,
        ground: true
      });
  }
  /** 斬られた時の墨と朱の飛沫 */
  ink(x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const s = rand(1.2, 5.6),
        d = R1();
      this.mix.add({
        type: Sp.Ink,
        x: x + rand(-0.05, 0.05),
        y: y + rand(-0.05, 0.05),
        z: z + rand(-0.05, 0.05),
        vx: (dx + rand(-0.42, 0.42)) * s,
        vy: (dy + rand(-0.2, 0.55)) * s,
        vz: (dz + rand(-0.42, 0.42)) * s,
        grav: 9.8,
        drag: 0.8,
        size: rand(0.0045, 0.017) * (d < 0.12 ? 1.8 : 1),
        life: rand(0.5, 1.3),
        r: d < 0.3 ? 0.01 : 0.1,
        g: 0.004,
        b: 0.004,
        a: 0.95,
        ground: true
      });
    }
  }
  dust(x: number, z: number, n: number, dark = 0.35): void {
    const y = this.world.h(x, z);
    for (let i = 0; i < n; i++)
      this.mix.add({
        type: Sp.Smoke,
        x: x + rand(-0.3, 0.3),
        y: y + 0.15,
        z: z + rand(-0.3, 0.3),
        vx: rand(-0.7, 0.7),
        vy: rand(0.2, 0.7),
        vz: rand(-0.7, 0.7),
        drag: 1.6,
        size: rand(0.2, 0.4),
        grow: rand(0.5, 1.1),
        life: rand(0.7, 1.5),
        r: R1(),
        g: R1(),
        b: dark,
        a: 0.3,
        fadeIn: 0.08
      });
  }
  splash(x: number, z: number, n: number): void {
    const y = this.world.h(x, z) + 0.03;
    for (let i = 0; i < n; i++)
      this.mix.add({
        type: Sp.Ink,
        x: x + rand(-0.1, 0.1),
        y,
        z: z + rand(-0.1, 0.1),
        vx: rand(-1, 1),
        vy: rand(0.8, 2.1),
        vz: rand(-1, 1),
        grav: 9.8,
        size: rand(0.006, 0.014),
        life: rand(0.25, 0.5),
        r: 0.05,
        g: 0.04,
        b: 0.03,
        a: 0.8
      });
  }
  puff(x: number, y: number, z: number, vx: number, vz: number, size: number, dark: number, a: number, life: number): void {
    this.mix.add({
      type: Sp.Smoke,
      x,
      y,
      z,
      vx,
      vy: rand(0.02, 0.18),
      vz,
      drag: 0.25,
      size,
      grow: rand(0.15, 0.5),
      life,
      r: R1(),
      g: R1(),
      b: dark,
      a,
      fadeIn: life * 0.28,
      spin: rand(-0.06, 0.06)
    });
  }
  light(x: number, y: number, z: number, w: number, k: number): void {
    if (this.lights.length > 8) this.lights.shift();
    this.lights.push({ x, y, z, w, k });
  }
  /** 霧を裂く：前方へ細長い晴れ間を作り、ゆっくり閉じる */
  cutFog(x: number, y: number, z: number, dx: number, dz: number, len = 34, wid = 7, dur = 7, puffs = 10): void {
    if (this.cuts.length > 1) this.cuts.shift();
    this.cuts.push({ x: x + dx * len * 0.45, y, z: z + dz * len * 0.45, dx, dz, t: 0, dur, len, wid });
    for (let i = 0; i < puffs; i++) {
      const u = rand(0.1, 1) * len,
        s = i & 1 ? 1 : -1;
      this.puff(
        x + dx * u - dz * s * 1.6,
        y - 0.6 + rand(0, 1.4),
        z + dz * u + dx * s * 1.6,
        -dz * s * 3.4,
        dx * s * 3.4,
        rand(1.2, 2.4),
        0.05,
        0.42,
        2.4
      );
    }
  }

  update(dt: number, cam: THREE.Vector3, fx: number, fz: number): void {
    // 漂う霧と戦の煙
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 6.5 / this.q.smoke;
      const a = Math.atan2(fx, fz) + rand(-1.25, 1.25),
        d = rand(7, 30),
        sm = R1() < 0.42,
        x = cam.x + Math.sin(a) * d,
        z = cam.z + Math.cos(a) * d;
      this.puff(
        x,
        this.world.h(x, z) + rand(0.3, 2.2),
        z,
        rand(0.25, 0.9),
        rand(-0.1, 0.35),
        rand(2.2, 5.2),
        sm ? rand(0.45, 0.95) : 0,
        sm ? 0.3 : 0.34,
        rand(6, 10)
      );
    }
    // 松明：炎、霧に滲む光の輪、地面と兵を照らす光
    const near = this.torchAt
        .map(t => ({ t, d: Math.hypot(t.x - cam.x, t.z - cam.z) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, this.q.tier === 'low' ? 12 : 26),
      T = U.uTime.value;
    for (const { t, d } of near) {
      const nr = smooth(0.5, 2.4, d),
        f = nr * 0.82 + nr * 0.18 * Math.sin(T * 11 + t.seed * 50) * Math.sin(T * 7.3 + t.seed * 20);
      this.add.put(t.x, t.y, t.z, 0.2 * (1 + t.seed * 0.3), 2, 1, t.seed, 0.25 + 0.75 * nr, Sp.Flame);
      this.add.put(t.x, t.y + 0.12, t.z, 1.9 * f + d * 0.012, 1.25, 0.47, 0.12, 0.5 * f, Sp.Glow);
    }
    // 光源は強い順に差し込む
    for (const l of this.lights) l.w *= Math.exp(-l.k * dt);
    this.lights = this.lights.filter(l => l.w > 0.004);
    const list = this.lights.map(l => ({ x: l.x, y: l.y, z: l.z, w: l.w }));
    for (const { t, d } of near.slice(0, 3))
      if (d < 34) list.push({ x: t.x, y: t.y + 0.15, z: t.z, w: 0.062 * (0.85 + 0.15 * Math.sin(T * 9 + t.seed * 40)) });
    list.sort((a, b) => b.w / (4 + (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2) - a.w / (4 + (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2));
    for (let i = 0; i < N_FLASH; i++) {
      const l = list[i];
      if (l) setFlash(i, l.x, l.y, l.z, l.w);
      else setFlash(i, 0, 0, 0, 0);
    }
    this.cuts = this.cuts.filter(c => (c.t += dt) < c.dur);
    for (let i = 0; i < 2; i++) {
      const c = this.cuts[i],
        a = U.uCut.value[i]!,
        b = U.uCutD.value[i]!;
      if (!c) {
        a.w = 0;
        continue;
      }
      const o = smooth(0, 0.22, c.t),
        e = 1 - smooth(c.dur * 0.45, c.dur, c.t),
        l = c.len * (0.35 + 0.65 * o) * 0.62;
      a.set(c.x, c.y, c.z, clamp(o * e));
      b.set(c.dx, c.dz, 1 / l, 1 / (c.wid * (0.4 + 0.6 * o)));
    }
    this.add.update(dt);
    this.mix.update(dt);
  }
}
const R1 = (): number => rand(0, 1);
