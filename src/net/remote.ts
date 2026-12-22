// 友人の武者。届いた様子を姿に写し、こちらに届く太刀は手元の時計で判定する
import * as THREE from 'three';
import { Avatar, type Pose3 } from '../actors/avatar';
import type { ActorTextures } from '../actors/materials';
import { newRec, type Arm, type Fighter, type Rec, type SlashDef, type Strike, type StrikeResult } from '../combat/rules';
import type { Remote } from '../game/game';
import type { Side } from '../game/route';
import type { World } from '../world/terrain';

export class RemoteHuman implements Remote {
  readonly human = true;
  duel: Fighter | null = null;
  rec: Rec = newRec();
  hot = 99;
  met = 99;
  call = -1;
  hp = 100;
  post = 0;
  extra = 0;
  readonly body: Avatar;
  seen = false;
  mode: Pose3 = 'idle';
  constructor(
    scene: THREE.Scene,
    tex: ActorTextures,
    world: World,
    readonly id: number,
    readonly side: Side,
    readonly name: string,
    hit: (r: RemoteHuman, d: SlashDef) => void
  ) {
    this.body = new Avatar(scene, tex, world, side, d => hit(this, d));
  }
  get x(): number {
    return this.body.x;
  }
  set x(v: number) {
    this.body.x = v;
  }
  get z(): number {
    return this.body.z;
  }
  set z(v: number) {
    this.body.z = v;
  }
  get y(): number {
    return this.body.y;
  }
  get yaw(): number {
    return this.body.yaw;
  }
  get arm(): Arm {
    return this.body.arm;
  }
  get alive(): boolean {
    return this.seen && this.mode !== 'dead';
  }
  get downed(): boolean {
    return this.alive && this.mode === 'broken';
  }
  get slack(): boolean {
    return this.mode === 'load';
  }
  get aiming(): boolean {
    return this.mode === 'aim';
  }
  get spd(): number {
    return this.body.walk;
  }
  get hpR(): number {
    return this.hp / 100;
  }
  get postR(): number {
    return this.post / 100;
  }
  /** 受けの判定は、相手の端末がする */
  take(_s: Strike, _by: Fighter): StrikeResult {
    return 'wait';
  }
  chest(): THREE.Vector3 {
    return new THREE.Vector3(this.body.x, this.body.y + this.body.lift + (this.mode === 'broken' ? 0.95 : 1.25), this.body.z);
  }
  sim(): void {
    if (this.seen) this.body.sim(this.extra);
  }
  view(dt: number, alpha: number, freeze: boolean, eye: THREE.Vector3): void {
    if (this.seen) this.body.view(dt, alpha, freeze, eye);
  }
  impale(): void {
    this.body.play('hurt', 0, 1, 0.05);
  }
  /** 届いた様子。yaw は人の視線の向きなので、体の向きに直す */
  put(x: number, z: number, yaw: number, lift: number, arm: Arm, mode: Pose3, hp: number, post: number): void {
    const w = yaw + Math.PI;
    if (!this.seen) {
      this.seen = true;
      this.body.place(x, z, w);
    }
    this.body.net(x, z, w, lift);
    this.body.arm = arm;
    if (mode === 'idle' && this.mode === 'dead') this.body.place(x, z, w);
    this.mode = mode;
    this.body.setMode(mode);
    this.hp = hp;
    this.post = post;
  }
  dispose(): void {
    this.body.dispose();
  }
}
