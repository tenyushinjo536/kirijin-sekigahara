// 友人の武者。届いた動きを、武将と同じ骨格と太刀筋で再現する
import * as THREE from 'three';
import { Warrior } from './warrior';
import { heldWeapon, B } from './model';
import { S, type ClipName } from './anim';
import type { Pose } from './rig';
import { heroMaterial, type ActorTextures } from './materials';
import { ARMS, F, type Arm, type SlashDef } from '../combat/rules';
import { BODY } from './human';
import { dampAng, lerp } from '../core/math';
import type { World } from '../world/terrain';

const TIP: Record<Arm, number> = { katana: 0.79, yari: 1.92, naginata: 1.62, teppo: 0.9 };
const GEO = new Map<Arm, THREE.BufferGeometry>();
export type Pose3 = 'idle' | 'guard' | 'aim' | 'load' | 'broken' | 'dead' | 'step';
export class Avatar extends Warrior {
  arm: Arm = 'katana';
  mode: Pose3 = 'idle';
  private held = {} as Record<Arm, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
  private tx = 0;
  private tz = 0;
  private ty = 0;
  private tw = 0;
  /** 振り始めから当たるまでを追う（受け手の端末で判定するため） */
  swing: { d: SlashDef; f: number; done: boolean } | null = null;
  private onHit: (d: SlashDef) => void = () => {};
  constructor(
    scene: THREE.Scene,
    private tex: ActorTextures,
    world: World,
    side: 0 | 1,
    hit: (d: SlashDef) => void
  ) {
    super(scene, tex, 'musha', side ? 'playerW' : 'player', BODY, 0.79, world);
    this.onHit = hit;
  }
  protected stand(): Pose {
    const a = this.arm;
    if (this.mode === 'guard') return a === 'katana' ? S.guard : a === 'teppo' ? S.teppo : S.nguard;
    if (this.mode === 'aim') return S.teppo;
    if (this.mode === 'load') return S.teppoRest;
    return a === 'katana' ? S.chudan : a === 'yari' ? S.yari : a === 'naginata' ? S.nagi : S.teppoRest;
  }
  protected striding(): boolean {
    return !this.clip && this.mode !== 'dead' && this.mode !== 'broken';
  }
  protected limp(): boolean {
    return this.mode === 'dead' || this.mode === 'broken';
  }
  protected striking(): boolean {
    return !!this.swing;
  }
  /** 他人の姿の大元（位置と向き） */
  net(x: number, z: number, yaw: number, lift: number): void {
    if (Math.hypot(x - this.x, z - this.z) > 6) this.place(x, z, yaw);
    this.tx = x;
    this.tz = z;
    this.tw = yaw;
    this.ty = lift;
  }
  play(c: ClipName, from = 0, sp = 1, blend = 0.08): void {
    this.start(c, from, sp, blend);
  }
  /** 斬撃：当たる瞬間が決まりのフレームに来るよう、長い動きの途中から始める */
  cut(d: SlashDef, extra: number): void {
    const c = d.body;
    this.swing = { d, f: 0, done: false };
    this.start(c, 0, 1, 0.07);
    const hit = this.clip!.hit!,
      T = (d.active + extra) * F,
      sp = hit > 0.8 ? 1.35 : 1.1;
    this.sp = sp;
    this.ct = this.pct = Math.max(0, hit - T * sp);
    this.lastT = this.ct;
  }
  setMode(m: Pose3): void {
    if (m === this.mode) return;
    this.mode = m;
    this.swing = null;
    if (m === 'broken') this.start('broken', 0, 1, 0.08);
    else if (m === 'dead') this.start('die', 0, 1, 0.1);
    else if (this.clip && !this.striking()) this.stop(0.14);
    else {
      this.from.set(this.pose);
      this.blend = 0;
      this.blendDur = m === 'guard' ? 0.07 : 0.18;
    }
  }
  sim(extra: number): void {
    this.px = this.x;
    this.pz = this.z;
    this.pyaw = this.yaw;
    this.pct = this.ct;
    const k = 1 - Math.exp(-14 * F);
    this.x += (this.tx - this.x) * k;
    this.z += (this.tz - this.z) * k;
    this.lift = lerp(this.lift, this.ty, 0.4);
    this.yaw = dampAng(this.yaw, this.tw, 16, F);
    this.vx = lerp(this.vx, (this.x - this.px) / F, 0.25);
    this.vz = lerp(this.vz, (this.z - this.pz) / F, 0.25);
    this.walk = Math.hypot(this.vx, this.vz);
    this.wind.tick(this.walk > 3.4 ? 0.045 : this.swing ? 0.05 : 0, this.walk < 3.3 ? 0.7 : 0, 1);
    this.y = lerp(this.y, this.world.h(this.x, this.z), 0.35);
    if (this.clip) {
      this.ct = Math.min(this.clip.len, this.ct + F * this.sp);
      if (this.ct >= this.clip.len && !this.limp()) this.stop(0.2);
    }
    const s = this.swing;
    if (s) {
      s.f++;
      if (!s.done && s.f >= s.d.active + extra) {
        s.done = true;
        this.onHit(s.d);
      }
      if (s.f > s.d.end + extra) {
        this.swing = null;
        this.stop(0.2);
      }
    }
  }
  override view(dt: number, alpha: number, freeze: boolean, eye: THREE.Vector3): void {
    this.rig.tipLen = TIP[this.arm];
    super.view(dt, alpha, freeze, eye);
    for (const a of ['katana', 'yari', 'naginata', 'teppo'] as const) {
      let m = this.held[a];
      if (a !== this.arm) {
        if (m) m.visible = false;
        continue;
      }
      if (!m) {
        let g = GEO.get(a);
        if (!g) GEO.set(a, (g = heldWeapon(a).build(null)));
        m = this.held[a] = new THREE.Mesh(g, heroMaterial(this.tex, 'player'));
        m.frustumCulled = false;
        this.mesh.add(m);
      }
      m.visible = this.mesh.visible;
      (m.material.uniforms.uB!.value as Float32Array).set(this.rig.out.subarray(B.wp * 12, B.wp * 12 + 12), B.wp * 12);
    }
  }
  get defs(): SlashDef[] {
    return Object.values(ARMS).flatMap(a => [...a.combo, ...a.riposte, a.dash, a.jump]);
  }
  override dispose(): void {
    for (const m of Object.values(this.held)) m.material.dispose();
    super.dispose();
  }
}
