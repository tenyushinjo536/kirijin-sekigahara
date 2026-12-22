// 武者の体：鍵となる姿勢・足の踏みしめ・袖や草摺の遅れ・太刀の軌跡。武将と友人の武者が共に使う
import * as THREE from 'three';
import { VARIANTS, lowVariant, type BodyName } from './model';
import { AO } from './ao-data';
import { P, Rig, mixPose, newPose, type Pose } from './rig';
import { evalClip, gait, strideOf, CLIPS, type Clip, type ClipName } from './anim';
import { Wind } from './human';
import { heroMaterial, type ActorTextures, type LookName } from './materials';
import { decodeAO, trailMaterial } from '../render/trail';
import { Spring, clamp, damp, lerp, smooth, wrap, PI, TAU } from '../core/math';
import type { World } from '../world/terrain';

interface Foot {
  x: number;
  z: number;
  w: number;
  t: number;
  dur: number;
  fx: number;
  fz: number;
  fw: number;
}
const TR = 46,
  FAR = 13;
const geoCache = new Map<string, THREE.BufferGeometry>();
const geo = (v: BodyName, low: boolean): THREE.BufferGeometry => {
  const k = v + low;
  let g = geoCache.get(k);
  if (!g) {
    if (low) g = lowVariant(v).build(null);
    else {
      const q = VARIANTS[v](),
        ao = decodeAO(AO[v]);
      g = q.build(ao.length === q.count ? ao : null);
    }
    geoCache.set(k, g);
  }
  return g;
};
export abstract class Warrior {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  y = 0;
  yaw = 0;
  pyaw = 0;
  vx = 0;
  vz = 0;
  ct = 0;
  pct = 0;
  clip: Clip | null = null;
  lift = 0;
  walk = 0;
  sp = 1;
  dissolve = 0;
  stare = 1;
  readonly wind = new Wind();
  protected rig: Rig;
  protected pose: Pose = newPose();
  protected from: Pose = newPose();
  protected tgt: Pose = newPose();
  protected blend = 1;
  protected blendDur = 0.15;
  protected ph = 0;
  protected gw = 0;
  protected feet: [Foot, Foot];
  protected plant = 1;
  protected kick = new Spring(0, 160, 15);
  protected kickY = new Spring(0, 150, 14);
  private sway = { r: new Spring(0, 95, 9), p: new Spring(0, 80, 8), f: new Spring(0, 60, 6) };
  protected lastYaw = 0;
  private hist: { b: THREE.Vector3; t: THREE.Vector3; a: number }[] = [];
  private hp: Float32Array;
  private ha: Float32Array;
  protected lastT = 0;
  private lookW = 1;
  private ang = 0;
  private near = true;
  constructor(
    private scene: THREE.Scene,
    tex: ActorTextures,
    readonly body: BodyName,
    look: LookName,
    readonly scale: number,
    tip: number,
    protected world: World
  ) {
    this.mesh = new THREE.Mesh(geo(body, false), heroMaterial(tex, look));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'warrior';
    this.mesh.scale.setScalar(scale);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.rig = new Rig(this.mesh.material.uniforms.uB!.value as Float32Array);
    this.rig.tipLen = tip;
    const ft = (): Foot => ({ x: 0, z: 0, w: 0, t: 1, dur: 0.2, fx: 0, fz: 0, fw: 0 });
    this.feet = [ft(), ft()];
    const tg = new THREE.BufferGeometry(),
      ix: number[] = [];
    this.hp = new Float32Array(TR * 6);
    this.ha = new Float32Array(TR * 4);
    tg.setAttribute('position', new THREE.BufferAttribute(this.hp, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aA', new THREE.BufferAttribute(this.ha, 2).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < TR - 1; i++) {
      const a = i * 2;
      ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    tg.setIndex(ix);
    this.trail = new THREE.Mesh(tg, trailMaterial(false, new THREE.Vector3(1.1, 0.95, 0.8)));
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 72;
    this.trail.name = 'warrior-trail';
    this.trail.visible = false;
    scene.add(this.trail);
  }
  dispose(): void {
    this.scene.remove(this.mesh, this.trail);
    this.mesh.material.dispose();
    this.trail.geometry.dispose();
    this.trail.material.dispose();
  }
  /** 立ち姿 */ protected abstract stand(): Pose;
  /** 足を運んでいる */ protected abstract striding(): boolean;
  /** 力が抜けている */ protected abstract limp(): boolean;
  /** 太刀を振っている */ protected abstract striking(): boolean;
  protected onFoot(_x: number, _z: number): void {}
  place(x: number, z: number, yaw: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.yaw = this.pyaw = this.lastYaw = yaw;
    this.y = this.world.h(x, z);
    this.vx = this.vz = 0;
    this.mesh.visible = true;
    this.pose.set(this.stand());
    this.snapFeet();
  }
  protected start(c: ClipName, from = 0, sp = 1, blend = 0.12): void {
    this.clip = CLIPS[c];
    this.ct = this.pct = from;
    this.sp = sp;
    this.from.set(this.pose);
    this.blend = 0;
    this.blendDur = blend;
    this.lastT = from;
  }
  protected stop(blend = 0.2): void {
    if (!this.clip && this.blend >= 1) return;
    this.clip = null;
    this.from.set(this.pose);
    this.blend = 0;
    this.blendDur = blend;
  }
  /** 遠い時は軽い形に替える */
  protected lod(eye: THREE.Vector3): void {
    const d = Math.hypot(this.x - eye.x, this.z - eye.z),
      n = this.near ? d < FAR + 1.5 : d < FAR;
    if (n !== this.near) {
      this.near = n;
      this.mesh.geometry = geo(this.body, !n);
    }
  }

  // ---- 見た目 ----
  protected toW(lx: number, lz: number, o: { x: number; z: number }, X: number, Z: number, yaw: number): void {
    const k = this.scale,
      s = Math.sin(yaw),
      c = Math.cos(yaw);
    o.x = X + (c * lx + s * lz) * k;
    o.z = Z + (-s * lx + c * lz) * k;
  }
  protected snapFeet(): void {
    const p = this.pose;
    this.feet.forEach((f, i) => {
      const o = i ? 29 : 24;
      this.toW(p[o]!, p[o + 2]!, f, this.x, this.z, this.yaw);
      f.w = this.yaw + p[o + 3]!;
      f.t = 1;
    });
  }
  /** 揺れを含めた描画用の姿勢（表示フレームごと） */
  view(dt: number, alpha: number, freeze: boolean, eye: THREE.Vector3): void {
    this.lod(eye);
    const h = freeze ? 0 : dt,
      X = lerp(this.px, this.x, alpha),
      Z = lerp(this.pz, this.z, alpha),
      yaw = this.pyaw + wrap(this.yaw - this.pyaw) * alpha,
      p = this.pose,
      k = this.scale;
    this.blend = Math.min(1, this.blend + h / this.blendDur);
    const T = this.clip ? lerp(this.pct, this.ct, alpha) : 0;
    if (this.clip) evalClip(this.clip, T, this.tgt);
    else {
      this.tgt.set(this.stand());
      const b = this.wind,
        k = b.heave;
      this.tgt[P.hy]! += b.swell * 0.006 * k;
      this.tgt[P.gy]! += Math.sin(b.ph * TAU - 0.4) * 0.011 * k;
      this.tgt[P.tp]! -= b.swell * 0.013 * k;
    }
    mixPose(this.from, this.tgt, smooth(0, 1, this.blend), p);
    // 歩み
    const sp = this.walk / k,
      move = this.striding() ? smooth(0.35, 0.8, sp) : 0;
    this.gw = damp(this.gw, move, 10, h);
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    if (sp > 0.2) {
      this.ph += (sp * h) / strideOf(sp);
      if (Math.floor(this.ph * 2) !== Math.floor((this.ph - (sp * h) / strideOf(sp)) * 2) && this.gw > 0.5) this.onFoot(X, Z);
    }
    const pl =
      this.limp() || (this.clip && (this.clip.name === 'broken' || this.clip.name === 'die' || this.clip.name === 'dieBack')) ? 0 : 1;
    this.plant = damp(this.plant, pl, 9, h);
    this.plantFeet(h, X, Z, yaw, this.striking() ? 0.125 : 0.2);
    const loc = (f: Foot): [number, number, number, number] => {
      const e = f.t < 1 ? smooth(0, 1, f.t) : 1,
        x = lerp(f.fx, f.x, e),
        z = lerp(f.fz, f.z, e),
        dx = (x - X) / k,
        dz = (z - Z) / k;
      return [c * dx - s * dz, f.t < 1 ? Math.sin(f.t * PI) * 0.075 : 0, s * dx + c * dz, wrap(f.fw + wrap(f.w - f.fw) * e - yaw)];
    };
    for (let i = 0; i < 2; i++) {
      const o = i ? 29 : 24,
        q = loc(this.feet[i]!),
        w = this.plant;
      p[o] = lerp(p[o]!, q[0], w);
      p[o + 1] = lerp(p[o + 1]!, q[1], w);
      p[o + 2] = lerp(p[o + 2]!, q[2], w);
      p[o + 3] = lerp(p[o + 3]!, q[3], w);
      if (this.feet[i]!.t < 1) p[o + 4] = lerp(p[o + 4]!, 0.3, w);
    }
    if (this.gw > 0.01) {
      const l = Math.max(this.walk, 0.01),
        f = (this.vx * s + this.vz * c) / l,
        r = (this.vx * c - this.vz * s) / l;
      gait(p, ((this.ph % 1) + 1) % 1, sp, r, f, this.gw);
    }
    // 弾かれた反動・視線
    const a = this.kick.step(h),
      b = this.kickY.step(h);
    p[P.hz]! += a * 0.32;
    p[P.tp]! += a * 0.85;
    p[P.gz]! += a * 0.55;
    p[P.gy]! += Math.abs(a) * 0.5 + b * 0.22;
    p[P.tw]! += b * 0.32;
    p[P.np]! -= a * 0.4;
    this.lookW = damp(this.lookW, this.limp() ? 0 : this.stare, 6, h);
    if (this.lookW > 0.01) {
      const w = wrap(Math.atan2(eye.x - X, eye.z - Z) - yaw) - p[P.hw]! - p[P.tw]!;
      p[P.nw] = lerp(p[P.nw]!, clamp(w, -1.25, 1.25), this.lookW * 0.8);
      p[P.np] = lerp(p[P.np]!, clamp(-p[P.hp]! - p[P.tp]! - 0.02, -0.6, 0.4), this.lookW * 0.75);
    }
    // 袖・草摺・旗の遅れ
    const dy = h > 0 ? clamp(wrap(yaw - this.lastYaw) / h, -8, 8) : 0;
    if (h > 0) this.lastYaw = yaw;
    this.ang = damp(this.ang, dy, 12, h);
    const W = this.sway,
      sec = this.rig.sec;
    W.r.t = -this.ang * 0.045;
    W.p.t = clamp((this.vx * s + this.vz * c) * 0.045, -0.3, 0.3) + Math.sin(this.ph * TAU * 2) * 0.05 * this.gw;
    W.f.t = W.p.t * 0.5;
    for (const q of [W.r, W.p, W.f]) q.step(h);
    sec.sR = Math.abs(W.r.v) * 0.8 + Math.max(0, a) * 0.4;
    sec.sL = sec.sR;
    sec.sRx = W.p.v * 0.8;
    sec.sLx = W.p.v * 0.8;
    sec.kF = -W.p.v * 0.5;
    sec.kB = W.p.v * 0.8 + 0.05;
    sec.kS = W.r.v * 0.8;
    this.rig.solve(p).pack();
    this.mesh.position.set(X, this.y + this.lift, Z);
    this.mesh.rotation.y = yaw;
    this.mesh.material.uniforms.uDis!.value = this.dissolve;
    this.updateTrail(h, T, X, Z, yaw);
  }
  protected plantFeet(h: number, X: number, Z: number, yaw: number, dur: number): void {
    const p = this.tgt,
      o2 = { x: 0, z: 0 },
      busy = this.feet.some(f => f.t < 1);
    if (this.gw > 0.6 || this.plant < 0.3) {
      const q = this.pose;
      this.feet.forEach((f, i) => {
        const o = i ? 29 : 24;
        this.toW(q[o]!, q[o + 2]!, f, X, Z, yaw);
        f.w = yaw + q[o + 3]!;
        f.fx = f.x;
        f.fz = f.z;
        f.fw = f.w;
        f.t = 1;
      });
      return;
    }
    const err = this.feet.map((f, i) => {
      const o = i ? 29 : 24;
      this.toW(p[o]!, p[o + 2]!, o2, X, Z, yaw);
      return { e: Math.hypot(o2.x - f.x, o2.z - f.z) + Math.abs(wrap(yaw + p[o + 3]! - f.w)) * 0.22, x: o2.x, z: o2.z, w: yaw + p[o + 3]! };
    });
    this.feet.forEach((f, i) => {
      const q = err[i]!;
      if (f.t < 1) {
        f.t = Math.min(1, f.t + h / f.dur);
        f.x = lerp(f.x, q.x, 0.3);
        f.z = lerp(f.z, q.z, 0.3);
        if (f.t >= 1) this.onFoot(f.x, f.z);
      } else if (q.e > (busy ? 0.52 : 0.19) && (q.e >= err[1 - i]!.e || busy)) {
        f.fx = f.x;
        f.fz = f.z;
        f.fw = f.w;
        f.x = q.x;
        f.z = q.z;
        f.w = q.w;
        f.t = h > 0 ? 0 : 1;
        f.dur = dur;
      }
    });
  }
  protected updateTrail(h: number, T: number, X: number, Z: number, yaw: number): void {
    const cl = this.clip,
      on = this.striking() && cl?.hit && T > cl.hit - 0.2 * this.sp && T < cl.hit + 0.11 * this.sp;
    for (const q of this.hist) q.a += h;
    this.hist = this.hist.filter(q => q.a < 0.17);
    if (on && cl && h > 0) {
      const n = 4,
        k = this.scale,
        s = Math.sin(yaw),
        c = Math.cos(yaw),
        tw = (o: readonly number[]) =>
          new THREE.Vector3(X + (c * o[0]! + s * o[2]!) * k, this.y + o[1]! * k, Z + (-s * o[0]! + c * o[2]!) * k),
        save = (this.tmp ??= newPose()),
        t0 = Math.max(this.lastT, cl.hit! - 0.21 * this.sp);
      save.set(this.pose);
      for (let i = 1; i <= n; i++) {
        evalClip(cl, lerp(t0, T, i / n), save);
        for (const o of [24, 25, 26, 27, 28, 29, 30, 31, 32, 33]) save[o] = this.pose[o]!;
        const rg = (this.ghost ??= new Rig());
        rg.tipLen = this.rig.tipLen;
        rg.solve(save);
        const g = rg.grip,
          t = rg.tip,
          m = this.rig.tipLen > 1 ? 0.6 : 0.25;
        this.hist.unshift({ b: tw([lerp(g[0], t[0], m), lerp(g[1], t[1], m), lerp(g[2], t[2], m)]), t: tw(t), a: 0 });
      }
      while (this.hist.length > TR) this.hist.pop();
      const col = this.trail.material.uniforms.uCol!.value as THREE.Vector3;
      if (cl.red) col.set(1.9, 0.32, 0.12);
      else col.set(1.1, 0.98, 0.84);
    }
    this.lastT = T;
    const n = this.hist.length;
    this.trail.visible = n > 2;
    if (n < 3) return;
    for (let i = 0; i < n; i++) {
      const q = this.hist[i]!,
        o = i * 6,
        a = 1 - q.a / 0.17;
      this.hp.set([q.b.x, q.b.y, q.b.z, q.t.x, q.t.y, q.t.z], o);
      this.ha.set([a, 0, a, 1], i * 4);
    }
    const g = this.trail.geometry;
    g.setDrawRange(0, (n - 1) * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aA as THREE.BufferAttribute).needsUpdate = true;
  }
  private tmp?: Float32Array;
  private ghost?: Rig;
  /** 刀身の中ほどの世界座標（火花の位置） */
  blade(k = 0.6): THREE.Vector3 {
    const g = this.rig.grip,
      t = this.rig.tip,
      s = Math.sin(this.yaw),
      c = Math.cos(this.yaw),
      q = this.scale,
      x = lerp(g[0], t[0], k),
      y = lerp(g[1], t[1], k),
      z = lerp(g[2], t[2], k);
    return new THREE.Vector3(this.x + (c * x + s * z) * q, this.y + y * q, this.z + (-s * x + c * z) * q);
  }
  chest(): THREE.Vector3 {
    const o = [0, 0, 0] as [number, number, number];
    this.rig.pt(2, 0, 0.1, 0.1, o);
    const s = Math.sin(this.yaw),
      c = Math.cos(this.yaw),
      q = this.scale;
    return new THREE.Vector3(this.x + (c * o[0] + s * o[2]) * q, this.y + o[1] * q, this.z + (-s * o[0] + c * o[2]) * q);
  }
  glow(v: number, r = 1, g = 0.95, b = 0.85): void {
    (this.mesh.material.uniforms.uGlint!.value as THREE.Vector4).set(r, g, b, v);
  }
}
