// 本陣の目印：徳川家康の金の扇、石田三成の幟と、両脇の篝火。戦場が移るたびに立て直す
import * as THREE from 'three';
import { NB, standard } from '../actors/model';
import { heroMaterial, type ActorTextures } from '../actors/materials';
import type { TorchAt } from '../army/army';
import type { Side, Spot } from '../game/route';
import type { World } from './terrain';

export class Camp {
  private readonly m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  readonly fires: TorchAt[] = [];
  private at: (Spot | null)[] = [null, null];
  private dir = [0, 0];
  constructor(
    scene: THREE.Scene,
    tex: ActorTextures,
    private world: World
  ) {
    this.m = ([0, 1] as const).map(s => {
      const m = new THREE.Mesh(standard(s).build(null), heroMaterial(tex, s ? 'sodaisho' : 'gosho')),
        b = m.material.uniforms.uB!.value as Float32Array;
      for (let i = 0; i < NB; i++) b[i * 12] = b[i * 12 + 5] = b[i * 12 + 10] = 1;
      m.name = 'standard';
      m.visible = false;
      scene.add(m);
      return m;
    });
  }
  set(side: Side, at: Spot | null, dir = 0): void {
    this.at[side] = at;
    this.dir[side] = dir;
    const m = this.m[side]!;
    m.visible = !!at;
    if (at) {
      m.position.set(at.x, this.world.h(at.x, at.z), at.z);
      m.rotation.y = dir;
    }
    this.fires.length = 0;
    this.at.forEach((p, s) => {
      if (!p) return;
      const c = Math.cos(this.dir[s]!),
        n = Math.sin(this.dir[s]!);
      for (const k of [-1, 1]) {
        const x = p.x + c * 2.3 * k + n * 0.5,
          z = p.z - n * 2.3 * k + c * 0.5;
        this.fires.push({ x, y: this.m[s]!.position.y + 1.3, z, seed: 1.3 + s * 0.13 + k * 0.21 });
      }
    });
  }
}
