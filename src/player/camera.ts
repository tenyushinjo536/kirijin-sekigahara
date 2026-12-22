// 一人称カメラ：歩みの揺れ、呼吸、衝撃の揺れ、傾き、視野角の伸び縮み
import * as THREE from 'three';
import { Spring, clamp, damp, lerp, smooth, TAU } from '../core/math';
import { EYE } from '../actors/human';
import type { Player } from './player';

const noise = (t: number, s: number) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.3 + s * 1.7) * 0.3 + Math.sin(t * 4.1 + s * 2.9) * 0.2;
export class CameraRig {
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.06, 9000);
  trauma = 0;
  /** 視界の拡大（設定） */ magnify = 1;
  readonly roll = new Spring(0, 95, 13);
  readonly pitchK = new Spring(0, 130, 14);
  readonly yawK = new Spring(0, 130, 14);
  readonly fovK = new Spring(0, 80, 13);
  readonly dipK = new Spring(0, 120, 13);
  readonly push = new Spring(0, 70, 14);
  private dip = 0;
  private sprint = 0;
  private time = 0;
  shakeScale = 1;
  ex = 0;
  ey = 0;
  ez = 0;
  private lastYaw = 0;
  turn = 0;
  turnP = 0;
  private lastPitch = 0;
  /** 画面の縦横比に合わせた基準の視野角（縦持ちでも横が狭くなりすぎないように） */
  baseFov(): number {
    const a = this.cam.aspect;
    return a >= 1 ? clamp(66 - (a - 1.3) * 6, 56, 68) : clamp((2 * Math.atan(Math.tan(0.46) / a) * 180) / Math.PI, 66, 84);
  }
  shake(v: number): void {
    this.trauma = Math.min(1.2, this.trauma + v);
  }
  /** 視点の中心（脚本で動かす時は補正を渡す） */
  update(p: Player, alpha: number, dt: number, o: { eye?: number; dead?: number; zoom?: number } = {}): void {
    this.time += dt;
    const c = this.cam,
      run = smooth(3.2, 5, p.spd),
      w = smooth(0.25, 2.4, p.spd) * (p.airborne ? 0 : 1),
      g = p.gait * TAU,
      x = lerp(p.px, p.x, alpha),
      z = lerp(p.pz, p.z, alpha),
      y = lerp(p.py, p.y, alpha);
    this.sprint = damp(this.sprint, p.sprint * smooth(3.4, 5, p.spd), 5, dt);
    this.dip = damp(this.dip, p.act === 'stagger' ? 0.34 : p.guardVisible ? 0.045 : p.act === 'step' ? 0.1 : 0, 9, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const bobY = -Math.abs(Math.cos(g)) * lerp(0.034, 0.062, run) * w + lerp(0.017, 0.031, run) * w,
      bobX = Math.sin(g) * lerp(0.017, 0.03, run) * w,
      W = p.wind,
      br = W.swell * 0.0048 * W.heave,
      s = this.trauma ** 2 * this.shakeScale,
      t = this.time * 31;
    for (const q of [this.roll, this.pitchK, this.yawK, this.fovK, this.dipK, this.push]) q.step(dt);
    const cy = Math.cos(p.yaw),
      sy = Math.sin(p.yaw),
      f = this.push.v;
    this.ex = x + cy * bobX - sy * f;
    this.ez = z - sy * bobX - cy * f;
    this.ey = y + (o.eye ?? EYE) + bobY + br + p.air - this.dip - this.dipK.v;
    if (o.dead) this.ey = lerp(this.ey, y + 0.32, o.dead);
    c.position.set(this.ex + noise(t, 3) * s * 0.05, this.ey + noise(t, 11) * s * 0.05, this.ez + noise(t, 23) * s * 0.05);
    const strafe = clamp((p.vx * cy - p.vz * sy) * -0.006, -0.03, 0.03);
    c.rotation.order = 'YXZ';
    c.rotation.set(
      p.pitch - W.swell * 0.0011 * W.heave + this.pitchK.v + noise(t, 5) * s * 0.045 + Math.cos(g * 2) * 0.0026 * w,
      p.yaw + Math.sin(W.ph * TAU * 0.5) * 0.0009 * W.heave + this.yawK.v + noise(t, 17) * s * 0.045,
      this.roll.v + strafe * w + Math.sin(g) * lerp(0.0035, 0.009, run) * w + noise(t, 31) * s * 0.07 + (o.dead ?? 0) * 0.9
    );
    const wide = this.baseFov() + this.sprint * 7 + this.fovK.v + (o.zoom ?? 0),
      fov = this.magnify === 1 ? wide : (Math.atan(Math.tan((wide * Math.PI) / 360) / this.magnify) * 360) / Math.PI;
    if (Math.abs(c.fov - fov) > 0.01) {
      c.fov = fov;
    }
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    let dy = p.yaw - this.lastYaw;
    if (dy > 3) dy -= TAU;
    if (dy < -3) dy += TAU;
    this.turn = damp(this.turn, dt > 0 ? clamp(dy / dt, -6, 6) : 0, 16, dt);
    this.turnP = damp(this.turnP, dt > 0 ? clamp((p.pitch - this.lastPitch) / dt, -4, 4) : 0, 16, dt);
    this.lastYaw = p.yaw;
    this.lastPitch = p.pitch;
  }
}
