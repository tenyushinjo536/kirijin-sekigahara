// 自分（どちらかの軍の武者）。1フレーム=1/60秒の固定刻みで進む
import {
  ARMS,
  ARM_LIFE,
  CLASH_F,
  DEFLECT_WINDOWS,
  F,
  HURT_F,
  JUMP,
  RECOIL_F,
  RIPOSTE_F,
  SPAM_FRAMES,
  STAGGER_F,
  STEP,
  Vitals,
  WHIFF_F,
  newRec,
  type Arm,
  type Fighter,
  type Rec,
  type SlashDef,
  type Strike,
  type StrikeResult
} from '../combat/rules';
import { Wind, BODY } from '../actors/human';
import { strideOf } from '../actors/anim';
import { clamp, dampAng, lerp, smooth, wrap } from '../core/math';
import type { Side } from '../game/route';
import type { World } from '../world/terrain';

export type Act = 'idle' | 'slash' | 'step' | 'recoil' | 'hurt' | 'stagger' | 'execute' | 'mikiri' | 'grab' | 'swap' | 'dead' | 'scene';
export type Command =
  | { type: 'attack' }
  | { type: 'guardDown'; soft: boolean; /** 画面のボタンから（銃では狙いの入り切り） */ btn?: boolean }
  | { type: 'guardUp'; tap: boolean; btn?: boolean }
  | { type: 'load' }
  | { type: 'arm'; n: 1 | 2 }
  | { type: 'step'; x: number; y: number }
  | { type: 'jump' }
  | { type: 'swap' }
  | { type: 'act' }
  | { type: 'lock' };
export interface PlayerEvents {
  slash(d: SlashDef): void;
  /** 刃が k0 から k1（0..1）まで走った */ strike(d: SlashDef, k0: number, k1: number): void;
  guard(on: boolean): void;
  step(x: number, y: number): void;
  jump(): void;
  land(): void;
  foot(run: boolean): void;
  grab(): void;
  swap(a: Arm): void;
  snapped(a: Arm): void;
  take(s: Strike, by: Fighter): StrikeResult;
}
export class Player implements Fighter {
  id = 10;
  side: Side = 0;
  name = '自分';
  readonly human = true;
  hot = 99;
  met = 99;
  /** 名乗りをかけた相手 */ call = -1;
  duel: Fighter | null = null;
  rec: Rec = newRec();
  x = 0;
  z = 0;
  y = 0;
  px = 0;
  pz = 0;
  py = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  air = 0;
  private vy = 0;
  readonly v = new Vitals(100, 100, 17);
  /** 息 */ readonly wind = new Wind();
  act: Act = 'idle';
  f = 0;
  combo = 0;
  cur: SlashDef = ARMS.katana.combo[0];
  private next = false;
  /** 手にしている得物と、もう一つの得物 */
  arm: Arm = 'katana';
  other: Arm | null = null;
  /** 柄の残り */ life = Infinity;
  private lifeO = Infinity;
  guardOn = false;
  guardAge = 999;
  window: number = DEFLECT_WINDOWS[0];
  private spam = 0;
  private lastGuard = -999;
  private soft = false;
  private used = false;
  private heldAfter = false;
  /** 返し太刀を出せる残りフレーム */ ripo = 0;
  private side2 = 0;
  frame = 0;
  stepX = 0;
  stepY = 0;
  gait = 0;
  spd = 0;
  sprint = 0;
  /** 人との一騎討ちでは、見て弾けるよう振り出しを遅くする */ tempo = 0;
  /** 鉄砲を扱っていて足が鈍る */ heavy = 0;
  /** 敵から離れて野を駆けている */ roam = false;
  stats = { deflects: 0, blocks: 0, hurts: 0, mikiri: 0, slashes: 0 };
  /** 空を切った・受け止められた後の、余計な隙（フレーム） */ lag = 0;
  /** 斬撃の補助：0なし 1弱い 2強い */ aid: 0 | 1 | 2 = 0;
  /** 目の前の体までの隔たり（m）。詰まっていれば踏み込めない */ near = 99;
  /** 足の向き */ private sx = 0;
  private sy = 0;
  /** 立て続けに振っている度合いと、同じ太刀筋を続けた回数 */ heat = 0;
  same = 0;
  private lastCut = '';
  private lastAt = -999;
  private h = { guard: 0, parry: 0, back: 0 };
  /** 目の前にいる相手 */
  target: { x: number; z: number; r: number } | null = null;
  bound: { x: number; z: number; r: number } | null = null;
  constructor(
    private world: World,
    private ev: PlayerEvents
  ) {}

  get alive(): boolean {
    return this.act !== 'dead' && this.act !== 'scene';
  }
  get hpR(): number {
    return this.v.hpR;
  }
  /** 目に見える隙。足軽もここを狙ってくる */
  get slack(): boolean {
    return (
      this.act === 'recoil' ||
      this.act === 'stagger' ||
      this.act === 'swap' ||
      this.act === 'grab' ||
      (this.act === 'slash' && this.f > this.cur.active + this.tempo + 6) ||
      this.heavy > 0.75
    );
  }
  /** 戦い方の癖（0..1）。武将はこれを見て手を変える */
  get habit(): { guard: number; parry: number; back: number; mash: number; tired: number } {
    return { ...this.h, mash: clamp((this.heat - 1.6) / 2.4), tired: 1 - this.wind.v };
  }
  /** 鉄砲で狙いを付けている（兵はこれを見て身をかわす） */ aiming = false;
  /** 体の向き */
  get face(): number {
    return this.yaw + Math.PI;
  }
  take(s: Strike, by: Fighter): StrikeResult {
    return this.ev.take(s, by);
  }
  place(x: number, z: number, yaw: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.y = this.py = this.world.h(x, z);
    this.yaw = yaw;
    this.pitch = 0;
    this.vx = this.vz = this.vy = this.air = 0;
  }
  get airborne(): boolean {
    return this.air > 0.02 || this.vy > 0;
  }
  get canAct(): boolean {
    return (
      this.act === 'idle' ||
      (this.act === 'slash' && this.f >= this.cur.active + this.tempo + 3 + this.lag) ||
      (this.act === 'step' && this.f >= STEP.cancel) ||
      (this.act === 'recoil' && this.f >= 9) ||
      (this.act === 'hurt' && this.f >= 14) ||
      (this.act === 'mikiri' && this.f >= 16) ||
      (this.act === 'grab' && this.f >= 24)
    );
  }
  private set(a: Act): void {
    this.act = a;
    this.f = 0;
  }
  /** 構えて見せるか（タップと見分けがつくまでは刀を動かさない） */
  get guardVisible(): boolean {
    return this.guardOn && this.arm !== 'teppo' && (!this.soft || this.guardAge >= 6) && (this.act === 'idle' || this.canAct);
  }

  /** 武具をそろえて戦列に立つ */
  arrive(second: Arm | null): void {
    this.v.reset();
    this.wind.reset();
    this.act = 'idle';
    this.f = 0;
    this.arm = 'katana';
    this.life = Infinity;
    this.other = second === 'katana' ? null : second;
    this.lifeO = second ? ARM_LIFE[second] : Infinity;
    this.guardOn = false;
    this.ripo = 0;
    this.duel = null;
    this.call = -1;
    this.next = false;
  }
  /** 得物を入れ替える */
  swapTo(a: Arm, life: number): void {
    if (a === this.arm) return;
    this.other = this.arm;
    this.lifeO = this.life;
    this.arm = a;
    this.life = life;
    this.guardOn = false;
    this.set('swap');
    this.ev.swap(a);
  }
  /** 奪った物を手にする。刀は腰に残る */
  gain(a: Arm): void {
    this.other = 'katana';
    this.lifeO = Infinity;
    this.arm = a;
    this.life = ARM_LIFE[a];
    this.ev.swap(a);
  }
  private wear(v: number): void {
    if (this.life === Infinity) return;
    this.life -= v;
    if (this.life <= 0) {
      const a = this.arm;
      this.arm = 'katana';
      this.life = Infinity;
      this.other = null;
      this.ev.snapped(a);
      this.ev.swap('katana');
    }
  }

  command(c: Command): void {
    if (!this.alive || this.act === 'execute') return;
    switch (c.type) {
      case 'attack':
        this.attack();
        break;
      case 'guardDown': {
        const gap = this.frame - this.lastGuard;
        this.spam = gap < SPAM_FRAMES ? Math.min(this.spam + 1, 2) : 0;
        this.lastGuard = this.frame;
        this.window = DEFLECT_WINDOWS[this.spam]!;
        this.guardOn = true;
        this.guardAge = 0;
        this.soft = c.soft;
        this.used = false;
        this.heldAfter = true;
        if (!c.soft) this.cancelIntoGuard();
        break;
      }
      case 'guardUp': {
        this.heldAfter = false;
        if (c.tap) {
          if (!this.used) {
            this.guardOn = false;
            this.spam = Math.max(0, this.spam - 1);
            this.lastGuard = -999;
            this.attack();
          } else this.guardOn = false;
        } else if (this.guardAge >= this.window) this.guardOn = false;
        break; // 短く離しても受付の間は構えを保つ
      }
      case 'step':
        this.doStep(c.x, c.y);
        break;
      case 'jump':
        if (this.canAct && !this.airborne) {
          this.vy = JUMP.vy;
          this.air = 0.021;
          this.guardOn = false;
          this.set('idle');
          this.wind.spend(0.045);
          this.ev.jump();
        }
        break;
      case 'swap':
        if (this.canAct && this.other && !this.airborne) this.swapTo(this.other, this.lifeO);
        break;
      case 'act':
        if (this.canAct && !this.airborne) {
          this.guardOn = false;
          this.set('grab');
          this.ev.grab();
        }
        break;
    }
  }
  private cancelIntoGuard(): void {
    if ((this.act === 'slash' && (this.f < 4 || this.canAct)) || (this.act !== 'slash' && this.canAct)) {
      this.set('idle');
      this.next = false;
      this.ev.guard(true);
    }
  }
  private attack(): void {
    if (this.arm === 'teppo') return;
    const A = ARMS[this.arm];
    if (this.airborne) {
      if (this.act !== 'slash') this.start(A.jump, 9);
      return;
    }
    if (this.act === 'slash') {
      if (this.f >= this.cur.active + this.tempo - 3) this.next = true;
      return;
    }
    if (this.ripo > 0 && (this.canAct || this.act === 'idle')) {
      this.ripo = 0;
      this.side2 ^= 1;
      this.start(A.riposte[this.side2 as 0 | 1], 1);
      return;
    } // 返し太刀
    if (this.canAct) {
      if (this.sprint > 0.5 && this.act === 'idle') this.start(A.dash, 1);
      else if (this.act === 'step' && this.stepY > 0.5) this.start(A.dash, 1);
      else this.start(this.cutFor(0), 0);
    }
  }
  /** 足の向きで太刀筋が変わる。横へ動きながらは横薙ぎ、下がりながらは引き斬り、それ以外は三連撃 */
  private cutFor(n: 0 | 1 | 2): SlashDef {
    const A = ARMS[this.arm],
      x = this.sx,
      y = this.sy;
    return Math.abs(x) > 0.5 && Math.abs(x) > Math.abs(y) * 1.15 ? A.side[x > 0 ? 1 : 0] : y < -0.5 ? A.back : A.combo[n];
  }
  /** いま押したら出る一太刀 */
  get coming(): SlashDef {
    const A = ARMS[this.arm];
    return this.airborne
      ? A.jump
      : this.ripo > 0
        ? A.riposte[0]
        : this.sprint > 0.5 && this.act === 'idle'
          ? A.dash
          : this.cutFor(this.act === 'slash' ? ((this.combo >= 2 ? 0 : this.combo + 1) as 0 | 1 | 2) : 0);
  }
  private start(d: SlashDef, n: number): void {
    this.set('slash');
    this.cur = d;
    this.combo = n;
    this.next = false;
    this.guardOn = false;
    this.lag = 0;
    this.stats.slashes++;
    this.wind.spend(d.heavy ? 0.042 : 0.028);
    const k = `${d.clip}${d.dir}`;
    this.same = k === this.lastCut && this.frame - this.lastAt < 170 ? this.same + 1 : 0;
    this.lastCut = k;
    this.lastAt = this.frame;
    this.heat = Math.min(6, this.heat + 1);
    this.ev.slash(d);
  }
  /** 空を切った。体が流れ、すぐには構え直せない */
  whiff(): void {
    this.lag = WHIFF_F;
    this.wind.spend(0.014);
  }
  /** 柄や刀で受け止められた */
  clash(): void {
    this.lag = Math.max(this.lag, CLASH_F);
    this.next = false;
  }
  private doStep(x: number, y: number): void {
    if (this.airborne || !(this.canAct || (this.act === 'slash' && this.f < 5))) return;
    const l = Math.hypot(x, y);
    if (l < 0.15) {
      x = 0;
      y = -1;
    } else {
      x /= l;
      y /= l;
    }
    this.stepX = x;
    this.stepY = y;
    this.guardOn = false;
    this.set('step');
    this.wind.spend(0.035);
    this.ev.step(x, y);
  }
  /** 敵の一太刀を受ける */
  receive(s: Strike, ex: number, ez: number, eyaw: number): StrikeResult {
    const dx = this.x - ex,
      dz = this.z - ez,
      d = Math.hypot(dx, dz),
      st = this.act === 'step';
    if (!this.alive || this.act === 'execute' || this.act === 'mikiri') return 'miss';
    if (s.kind === 'shot') {
      if (st && this.f < STEP.iframes) return 'evade';
      return this.wound(s, ex, ez, 3.4);
    }
    const cos = (dx * Math.sin(eyaw) + dz * Math.cos(eyaw)) / Math.max(d, 0.01),
      front = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / Math.max(d, 0.01) > -0.25;
    if (s.kind === 'thrust' && st && this.f < STEP.iframes && d < s.reach + 1.2) {
      this.stats.mikiri++;
      this.set('mikiri');
      this.ripo = RIPOSTE_F + 20;
      return 'mikiri';
    }
    if (s.kind === 'sweep' && this.airborne && d < s.reach + 0.6) return 'leap';
    if (s.kind === 'sweep' && st && this.stepY < -0.5 && this.f < STEP.iframes + 6) return 'evade';
    if (d > s.reach || cos < s.cos) return 'miss';
    if (st && this.f < STEP.iframes && s.kind !== 'sweep') return 'evade';
    const held = this.guardOn && this.arm !== 'teppo' && front && this.act !== 'stagger';
    if (s.kind === 'slash' && held && this.guardAge < this.window) {
      this.used = true;
      this.spam = 0;
      this.lastGuard = -999;
      this.stats.deflects++;
      this.rec.deflects++;
      this.h.parry = Math.min(1, this.h.parry + 0.28);
      this.v.post = Math.max(0, this.v.post - 6);
      this.ripo = RIPOSTE_F;
      this.set('idle');
      return 'deflect';
    }
    if (s.kind === 'slash' && held && (this.act === 'idle' || this.canAct)) {
      this.used = true;
      this.stats.blocks++;
      this.wear(s.heavy ? 3 : 1.5);
      if (this.v.addPost(s.post, 50)) {
        this.v.post = this.v.maxPost * 0.4;
        this.guardOn = false;
        this.set('stagger');
        return 'break';
      }
      this.push(ex, ez, 0.9);
      return 'block';
    }
    return this.wound(s, ex, ez, 2.2);
  }
  private wound(s: Strike, ex: number, ez: number, v: number): StrikeResult {
    this.stats.hurts++;
    this.guardOn = false;
    this.ripo = 0;
    const dead = this.v.hurt(s.hp);
    this.v.addPost(s.post * 0.5, 50, this.v.maxPost - 1);
    this.push(ex, ez, v);
    if (dead) {
      this.set('dead');
      return 'dead';
    }
    if (this.act !== 'stagger') this.set('hurt');
    return 'hit';
  }
  push(ex: number, ez: number, v: number): void {
    const dx = this.x - ex,
      dz = this.z - ez,
      d = Math.hypot(dx, dz) || 1;
    this.vx += (dx / d) * v;
    this.vz += (dz / d) * v;
  }
  /** 自分の斬撃を敵に弾かれた */
  repelled(): void {
    this.set('recoil');
    this.next = false;
  }
  /** 斬った手応えで柄がすり減る */
  bite(heavy: boolean): void {
    this.wear(heavy ? 1 : 0.5);
  }

  /** 1フレーム */
  sim(mx: number, my: number, dash: boolean): void {
    this.frame++;
    this.f++;
    this.px = this.x;
    this.pz = this.z;
    this.py = this.y;
    this.guardAge++;
    if (this.ripo > 0) this.ripo--;
    this.sx = mx;
    this.sy = my;
    this.heat = Math.max(0, this.heat - F * 0.5);
    this.h.guard += ((this.guardOn ? 1 : 0) - this.h.guard) * F * 0.35;
    this.h.back += ((my < -0.3 ? 1 : 0) - this.h.back) * F * 0.35;
    this.h.parry = Math.max(0, this.h.parry - F * 0.035);
    if (this.guardOn && !this.heldAfter && this.guardAge >= this.window) this.guardOn = false;
    if (this.guardOn && this.guardAge === 6 && this.soft) this.cancelIntoGuard();
    this.wind.tick(
      this.sprint > 0.5 && this.spd > 3.4 ? (this.roam ? 0.05 : 0.04) : 0,
      this.sprint > 0.3 || this.act === 'slash' || this.act === 'step' || this.airborne ? 0 : lerp(1, 0.55, smooth(0.4, 2.6, this.spd)),
      this.v.hpR
    );
    this.v.tick(this.guardOn && this.act === 'idle', this.wind.calm);
    const s = Math.sin(this.yaw),
      c = Math.cos(this.yaw);
    let wx = 0,
      wz = 0,
      k = 14;
    // カメラ正面は (-sin, -cos)、右は (cos, -sin)
    const dir = (x: number, y: number, v: number) => {
      wx = (c * x - s * y) * v;
      wz = (-s * x - c * y) * v;
    };
    if (!this.alive || this.act === 'execute' || this.act === 'stagger') {
      k = 9;
    } else if (this.act === 'step') {
      const q = clamp(this.f / 17),
        v = (STEP.dist / (17 * F)) * 2 * (1 - q);
      dir(this.stepX, this.stepY, v);
      k = 60;
      if (this.f >= STEP.total) this.set('idle');
    } else {
      const l = Math.min(1, Math.hypot(mx, my)),
        n = l > 0.01 ? 1 / Math.max(Math.hypot(mx, my), 0.01) : 0;
      let sp = (this.target ? 2.55 : 3.1) * l;
      const run = dash && my > 0.35 && (this.act === 'idle' || this.act === 'swap') && !this.guardOn && this.heavy < 0.3;
      this.sprint = lerp(this.sprint, run ? 1 : 0, 0.09);
      if (run) sp = lerp(sp, (this.roam ? 6.7 : 5.4) * this.wind.legs, this.sprint);
      if (this.guardOn) sp *= 0.55;
      if (this.act === 'slash' || this.act === 'grab') sp *= 0.22;
      if (this.act === 'recoil' || this.act === 'hurt') sp *= 0.3;
      if (my < 0) sp *= 0.8;
      sp *= lerp(1, 0.38, this.heavy) * lerp(0.72, 1, smooth(0.12, 0.5, this.v.hpR));
      dir(mx * n, my * n, sp);
      if (this.act === 'slash') {
        const d = this.cur,
          at = d.active + this.tempo;
        if (this.f <= at + 1 && this.f > 2 + this.tempo) {
          let L = d.lunge / (d.active * F);
          if (L > 0 && this.near < 1.05) L = 0;
          if (this.aid === 2 && this.target && L > 0) {
            const want = d.reach > 3 ? 2.2 : 1.55,
              gap = Math.hypot(this.target.x - this.x, this.target.z - this.z) - want;
            L = clamp(gap / (d.active * F), 0, L * 1.9);
          }
          wx += -s * L;
          wz += -c * L;
          k = 30;
        }
        const n = d.half ? 4 : 2,
          i = this.f - at + (d.half ? 1 : 0);
        if (i >= 0 && i < n) this.ev.strike(d, i / n, (i + 1) / n); // 薙ぎは4コマ、突きと真っ向は2コマで振り抜く
        if (this.act === 'slash') {
          if (this.next && this.f >= d.chain + this.tempo + this.lag * 0.7 && !this.airborne) {
            const n1 = (this.combo >= 2 ? 0 : this.combo + 1) as 0 | 1 | 2;
            this.start(this.cutFor(n1), n1);
          } else if (this.f >= d.end + this.tempo + this.lag) this.set('idle');
        }
      } else if (
        (this.act === 'recoil' && this.f >= RECOIL_F) ||
        (this.act === 'hurt' && this.f >= HURT_F) ||
        (this.act === 'mikiri' && this.f >= 34) ||
        (this.act === 'grab' && this.f >= 30) ||
        (this.act === 'swap' && this.f >= 24)
      )
        this.set('idle');
    }
    if (this.act === 'stagger' && this.f >= STAGGER_F) this.set('idle');
    const a = 1 - Math.exp(-k * F);
    this.vx = lerp(this.vx, wx, a);
    this.vz = lerp(this.vz, wz, a);
    this.x += this.vx * F;
    this.z += this.vz * F;
    // 敵との間合い、戦場の縁
    const t = this.target;
    if (t && t.r > 0) {
      const dx = this.x - t.x,
        dz = this.z - t.z,
        d = Math.hypot(dx, dz);
      if (d < t.r && d > 0.001) {
        this.x = t.x + (dx / d) * t.r;
        this.z = t.z + (dz / d) * t.r;
      }
    }
    const b = this.bound;
    if (b) {
      const dx = this.x - b.x,
        dz = this.z - b.z,
        d = Math.hypot(dx, dz);
      if (d > b.r) {
        const q = lerp(d, b.r, 0.12);
        this.x = b.x + (dx / d) * q;
        this.z = b.z + (dz / d) * q;
      }
    }
    if (this.airborne) {
      this.vy -= JUMP.g * F;
      this.air += this.vy * F;
      if (this.air <= 0.02 && this.vy < 0) {
        this.air = 0;
        this.vy = 0;
        this.ev.land();
      }
    }
    this.y = lerp(this.y, this.world.h(this.x, this.z), 0.35);
    this.spd = Math.hypot(this.vx, this.vz);
    if (this.act === 'step') this.spd = Math.min(this.spd, 2);
    if (this.spd > 0.35 && !this.airborne) {
      const run = smooth(3.2, 5, this.spd),
        p = this.gait;
      this.gait += (this.spd * F) / (strideOf(this.spd / BODY) * BODY);
      if (Math.floor(p * 2) !== Math.floor(this.gait * 2)) this.ev.foot(run > 0.5);
    }
  }
  /** ロックオン：相手を視界の中央へ滑らかに追う（表示フレームごと） */
  lockLook(dt: number, eyeY: number, tx: number, ty: number, tz: number, k: number): void {
    const dx = tx - this.x,
      dz = tz - this.z,
      want = Math.atan2(-dx, -dz),
      d = Math.hypot(dx, dz),
      pit = clamp(Math.atan2(ty - eyeY, Math.max(d, 0.8)), -0.5, 0.4);
    this.yaw = dampAng(this.yaw, want, k, dt);
    this.pitch += (pit - this.pitch) * (1 - Math.exp(-k * 0.8 * dt));
  }
  look(dx: number, dy: number): void {
    this.yaw = wrap(this.yaw - dx);
    this.pitch = clamp(this.pitch - dy, -1.25, 1.1);
  }
}
