// 見下ろした時に見える自分の身体（具足の胴から足、腰の鞘）
import * as THREE from 'three';
import { VARIANTS } from '../actors/model';
import { AO } from '../actors/ao-data';
import { Rig, newPose } from '../actors/rig';
import { S, gait, pose } from '../actors/anim';
import { heroMaterial, type ActorTextures } from '../actors/materials';
import { BODY } from '../actors/human';
import { decodeAO } from '../render/trail';
import { damp, smooth, PI } from '../core/math';
import type { Player } from './player';

const BASE = pose(S.chudan, {
  hip: [0, -0.03, 0, 0, 0.02, 0],
  ch: [0, 0.02, 0],
  rf: [-0.12, 0, 0.16, -0.12, 0],
  lf: [0.12, 0, -0.14, 0.3, 0.05]
});
export class Body {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rig: Rig;
  private p = newPose();
  private w = 0;
  private dx = 0;
  private dz = 1;
  constructor(scene: THREE.Scene, tex: ActorTextures) {
    const g = VARIANTS.body(),
      ao = decodeAO(AO.body);
    this.mesh = new THREE.Mesh(g.build(ao.length === g.count ? ao : null), heroMaterial(tex, 'player'));
    this.mesh.frustumCulled = false;
    this.mesh.scale.setScalar(BODY);
    this.mesh.name = 'body';
    scene.add(this.mesh);
    this.rig = new Rig(this.mesh.material.uniforms.uB!.value as Float32Array);
  }
  dress(tex: ActorTextures, side: 0 | 1): void {
    const m = heroMaterial(tex, side ? 'playerW' : 'player');
    this.mesh.material.uniforms.uRow!.value = m.uniforms.uRow!.value;
    this.mesh.material.uniforms.uClan!.value = m.uniforms.uClan!.value;
    m.dispose();
  }
  update(p: Player, x: number, y: number, z: number, dt: number): void {
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw),
      sp = p.spd;
    if (sp > 0.3) {
      const f = (-p.vx * s - p.vz * c) / sp,
        r = (p.vx * c - p.vz * s) / sp;
      this.dz = damp(this.dz, f, 8, dt);
      this.dx = damp(this.dx, -r, 8, dt);
    }
    this.w = damp(this.w, p.airborne ? 0 : smooth(0.2, 0.9, sp), 9, dt);
    this.p.set(BASE);
    if (this.w > 0.01) gait(this.p, ((p.gait % 1) + 1) % 1, sp / BODY, this.dx, this.dz, this.w);
    if (p.airborne) {
      this.p[25]! += 0.22;
      this.p[30]! += 0.3;
      this.p[28] = 0.5;
      this.p[33] = 0.6;
    }
    this.rig.solve(this.p).pack();
    this.mesh.position.set(x + s * 0.1, y + p.air, z + c * 0.1);
    this.mesh.rotation.y = p.yaw + PI;
    this.mesh.visible = p.pitch < -0.12;
  }
}
