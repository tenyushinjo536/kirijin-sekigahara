// 合戦の軍勢。背景の全兵を1つの THREE.InstancedMesh（1ドローコール）で描き、位置と向きは行列、体の動きは頂点シェーダーで更新する。
//  - 遠景の部隊：離れた前線の戦いや、待機・進軍する隊の姿を、近い所から順に数組で受け持つ（演出）
//  - 戦列：自分たちの周りで本当に戦う両軍の兵。槍・刀・鉄砲を持ち、隙を突かれれば一太刀で倒れる
import * as THREE from 'three';
import { NB, soldierLow, soldierNear } from '../actors/model';
import { LOOK_ID, SURF_CROWD, type ActorTextures } from '../actors/materials';
import { bakeClips, FPS, type Baked, type CrowdClip } from './clips';
import { uni, COMMON, COMMON_V, sm } from '../render/glsl';
import { clamp, dampAng, lerp, rng, smooth, wrap } from '../core/math';
import type { Arm, Fighter } from '../combat/rules';
import {
  DEPTH,
  advance,
  arrange,
  between,
  decide,
  dress,
  newSquad,
  rally,
  seatOf,
  survey,
  tally,
  type Reading,
  type Scene,
  type Seat,
  type Squad
} from './brain';
import { Kind, MEASURE, MODES, REACH, able, ranked, standing, type Mode, type Soldier, type Unit } from './soldier';
import { TRUNK, arc, lane, meets, type Path } from '../combat/reach';
import { BODY, SIGHT } from '../actors/human';
import { strideOf } from '../actors/anim';
import type { Side, Spot } from '../game/route';
import type { World } from '../world/terrain';

export { Kind, type Mode, type Soldier } from './soldier';
type Phase = 'march' | 'charge' | 'melee' | 'break' | 'reform';
/** 遠景の部隊を置く所。fight は両軍のぶつかり合い（ax,az は東軍から西軍へ）、host は一つの隊の列（ax,az は隊の向き） */
export interface Slot {
  key: string;
  x: number;
  z: number;
  ax: number;
  az: number;
  how: 'fight' | 'host';
  side: Side;
  spd: number;
  /** 小さいほど先に埋める（m） */ pri: number;
}
interface Front {
  slot: Slot | null;
  cx: number;
  cz: number;
  ax: number;
  az: number;
  phase: Phase;
  t: number;
  E: Unit;
  W: Unit;
  lose: Side;
  dur: number;
  /** 列の乱れ方の違いと、並びを数え直すまで */ seed: number;
  sort: number;
}
interface Battle {
  x: number;
  z: number;
  ax: number;
  az: number;
}
export interface TorchAt {
  x: number;
  y: number;
  z: number;
  seed: number;
}
/** 一太刀の結果 */
export interface CutHit {
  m: Soldier;
  /** 斬った、柄で受けられた、よろめかせた */ how: 'cut' | 'parry' | 'reel';
}
export interface Ring {
  x: number;
  z: number;
  r: number;
}
export interface Loot {
  m: Soldier;
  how: '奪う' | '拾う';
  arm: Arm;
}

/** 焼き込んだ歩みと走りの、一周の長さ（m） */
const PACE = strideOf(1.4) * BODY,
  RUN = strideOf(4.4) * BODY;
/** 構えた鉄砲の筒先の高さ（m） */
export const MUZZLE = 1.42 * BODY;
/** 受け損なった一突きが命取りになる割合（戦況の計算に合わせない会戦の時）、一騎討ちの輪から下がる幅、馬廻りの人数、一軍の組の数、銃の狙いのぶれ（ラジアン） */
const MUSTER = 27,
  LETHAL = 0.24,
  WATCH = 1.9,
  WATCHMEN = 9,
  SQUADS = 7,
  WOBBLE = 0.025;
const CLIPS_N = [
  'march',
  'advance',
  'charge',
  'flee',
  'stand',
  'ready',
  'thrust',
  'beat',
  'parry',
  'die',
  'dieBack',
  'cheer',
  'reel',
  'kWalk',
  'kRun',
  'kReady',
  'kCut',
  'kParry',
  'gStand',
  'gWalk',
  'gRun',
  'gAim',
  'gFire',
  'gLoad',
  'nStand',
  'nRun'
] as const satisfies readonly CrowdClip[];
type Move = 'stand' | 'walk' | 'run' | 'ready' | 'hit' | 'parry' | 'flee';
const SET: Record<number, Record<Move, CrowdClip>> = {
  [Kind.Yari]: { stand: 'stand', walk: 'advance', run: 'charge', ready: 'ready', hit: 'thrust', parry: 'parry', flee: 'flee' },
  [Kind.Torch]: { stand: 'stand', walk: 'march', run: 'charge', ready: 'ready', hit: 'beat', parry: 'parry', flee: 'flee' },
  [Kind.Sword]: { stand: 'kReady', walk: 'kWalk', run: 'kRun', ready: 'kReady', hit: 'kCut', parry: 'kParry', flee: 'kRun' },
  [Kind.Gun]: { stand: 'gStand', walk: 'gWalk', run: 'gRun', ready: 'gAim', hit: 'gFire', parry: 'gStand', flee: 'gRun' },
  [Kind.None]: { stand: 'nStand', walk: 'nRun', run: 'nRun', ready: 'nStand', hit: 'nStand', parry: 'nStand', flee: 'nRun' }
};
/** 小頭の掛け声 */
export type Call = '踏み込め' | 'そろえて打て' | '囲め' | '回り込め' | '下がれ' | '殿を守れ' | '助けに入れ';
export class Army {
  /** 背景の全軍（1ドローコール） */
  readonly mesh: THREE.InstancedMesh;
  /** 目の前の兵だけの詳しい形 */ readonly near: THREE.InstancedMesh;
  readonly men: Soldier[] = [];
  readonly line: [Unit, Unit];
  readonly torches: TorchAt[] = [];
  onClash: (x: number, y: number, z: number) => void = () => {};
  onShout: (x: number, z: number, kind: 'charge' | 'cheer') => void = () => {};
  /** 兵の一突きが、名のある者に届く瞬間。n はその者を囲んでいる兵の数 */
  onStab: (m: Soldier, f: Fighter, n: number) => void = () => {};
  onFell: (m: Soldier, by: Fighter | null) => void = () => {};
  /** 鉄砲。狙った先と、当たった名のある者 */
  onFire: (m: Soldier, tx: number, tz: number, hit: Fighter | null) => void = () => {};
  /** 打ちかかり始めた時。f は狙った名のある者（兵どうしの打ち合いなら null） */
  onStabStart: (m: Soldier, f: Fighter | null) => void = () => {};
  /** 鉄砲が名のある者に狙いを定めた */
  onAim: (m: Soldier, f: Fighter) => void = () => {};
  /** 名のある者の様子の読み取り方 */
  eye: Reading = {
    hp: () => 1,
    lord: () => false,
    open: () => false,
    swing: () => false,
    face: f => f.yaw,
    shamed: () => false,
    flee: () => false,
    reach: () => 1.7,
    aims: () => false,
    dread: () => 0
  };
  /** 立て続けに兵を倒した者 */ private feats = new Map<number, number>();
  private squads: Squad[] = [];
  private dressT: [number, number] = [0, 0];
  private mean: [number, number] = [-2, -2];
  private electT = 0;
  private st: Seat = { x: 0, z: 0, face: 0 };
  /** 味方に当たった数と、当たりそうで手を止めた数 */ slips = 0;
  held = 0;
  /** 小頭の掛け声 */ onCall: (side: Side, x: number, z: number, what: Call) => void = () => {};
  private callT = 2;
  fighters: Fighter[] = [];
  rings: Ring[] = [];
  /** 鉄砲の的にしない者（本陣が破られるまでの総大将） */ readonly spare = new Set<number>();
  readonly pool: [number, number] = [0, 0];
  puppet = false;
  /** 討たれるべき兵の数（戦況の計算に合わせる時）。null なら一突きごとの運で決まる */ debt: [number, number] | null = null;
  /** 題字の背景：選んだ軍が霧の中を途切れなく行軍する */
  parade: { x: number; z: number; dx: number; dz: number; t: number; side: Side } | null = null;
  /** 兵を減らして軽くする（描画が追いつかない端末） */
  limit = 1;
  private fronts: Front[] = [];
  private bake: Baked;
  private aAnim: THREE.InstancedBufferAttribute;
  private aKind: THREE.InstancedBufferAttribute;
  private nAnim: THREE.InstancedBufferAttribute;
  private nKind: THREE.InstancedBufferAttribute;
  private r = rng(1600);
  private fx = 0;
  private fz = -1;
  private nearR = 12;
  private battle: Battle | null = null;
  /** 忍び寄る者に気づいた隊 */ private alert: [(Battle & { t: number; r: number }) | null, (Battle & { t: number; r: number }) | null] = [
    null,
    null
  ];
  private routed: Side | null = null;
  private tok = new Map<number, number>();
  private engT = 0;
  private volleyT: [number, number] = [0, 0];
  /** 名のある者が次に撃たれるまでの間 */ private shotT = new Map<number, number>();
  private clock = 0;

  constructor(
    scene: THREE.Scene,
    private world: World,
    tex: ActorTextures,
    count: number,
    nearMax: number,
    lineN: number
  ) {
    const { g, part } = soldierLow(),
      geo = g.build();
    geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    this.bake = bakeClips();
    const mat = sm({
      uniforms: uni({ uPal: { value: tex.pal }, uPat: { value: tex.pat }, uFlagT: { value: tex.flag }, uAnim: { value: this.bake.tex } }),
      side: THREE.DoubleSide,
      vertexShader: COMMON_V + SURF_CROWD.vert(NB),
      fragmentShader: COMMON + SURF_CROWD.frag
    });
    const inst = (
      gg: THREE.BufferGeometry,
      n: number,
      name: string
    ): [THREE.InstancedMesh, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute] => {
      const m = new THREE.InstancedMesh(gg, mat, n),
        a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
        k = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      m.name = name;
      m.frustumCulled = false;
      for (const q of [m.instanceMatrix, a, k]) q.setUsage(THREE.DynamicDrawUsage);
      gg.setAttribute('aAnim', a);
      gg.setAttribute('aKind', k);
      scene.add(m);
      return [m, a, k];
    };
    [this.mesh, this.aAnim, this.aKind] = inst(geo, count, 'army');
    const sn = soldierNear(),
      ng = sn.g.build();
    ng.setAttribute('aPart', new THREE.BufferAttribute(sn.part, 1));
    [this.near, this.nAnim, this.nKind] = inst(ng, nearMax, 'army-near');
    // 戦列が両軍に一つずつ、残りは遠景の合戦
    this.line = [this.unit(0, lineN, true, Math.ceil(lineN / 3)), this.unit(1, lineN, true, Math.ceil(lineN / 3))];
    for (const u of this.line) this.squads.push(...Array.from({ length: SQUADS }, (_, i) => newSquad(u.side * SQUADS + i, u.side, this.r)));
    this.enlist(null);
    const rest = count - lineN * 2,
      nf = rest >= 260 ? 4 : 3,
      per = Math.floor(rest / (nf * 2));
    for (let i = 0; i < nf; i++) {
      const E = this.unit(0, per, false),
        W = this.unit(1, per, false);
      this.fronts.push({ slot: null, cx: 0, cz: 0, ax: 0, az: -1, phase: 'march', t: 0, E, W, lose: 1, dur: 16, seed: i * 7.3, sort: 0 });
      E.idx = W.idx = i;
    }
  }
  private unit(side: Side, n: number, local: boolean, cols = Math.max(6, Math.round(Math.sqrt(n * 2.1)))): Unit {
    const u: Unit = {
        idx: -1,
        side,
        men: [],
        cols,
        x: 0,
        z: 0,
        dir: 0,
        clip: 'march',
        spd: 1.35,
        local,
        gap: local ? 1.2 : 1.12,
        split: 0,
        keep: null
      },
      r = this.r;
    for (let i = 0; i < n; i++) {
      const row = (i / cols) | 0,
        k = r(),
        kind = local
          ? row === 2 && k < 0.42
            ? Kind.Gun
            : k > 0.955
              ? Kind.Torch
              : row > 0 && k > 0.72
                ? Kind.Sword
                : Kind.Yari
          : i % 19 === 7
            ? Kind.Torch
            : k < 0.08
              ? Kind.Gun
              : k < 0.17
                ? Kind.Sword
                : Kind.Yari;
      const s: Soldier = {
        id: this.men.length,
        side,
        unit: u,
        col: i % cols,
        row,
        x: 0,
        z: 0,
        yaw: 0,
        spd: 0,
        mode: 'form',
        t: 0,
        clip: 'stand',
        ph: r(),
        r0: 0,
        mix: 1,
        foe: null,
        ft: null,
        ox: r.r(-0.16, 0.16),
        oz: r.r(-0.2, 0.2),
        scale: r.r(0.95, 1.04) * BODY,
        seed: r(),
        kind,
        kind0: kind,
        rate: r.r(0.93, 1.07),
        struck: false,
        y: 0,
        hp: 1,
        vx: 0,
        vz: 0,
        cool: 0,
        eng: 0,
        busy: 0,
        load: r.r(0, 3),
        sq: -1,
        k: 0,
        front: false,
        dodge: 0,
        up: false,
        step: 0,
        sh: 0,
        shT: 0,
        ux: 0,
        uz: 0,
        lx: 0,
        lz: 0,
        keen: 0,
        shy: null,
        shyT: 0,
        px: 0,
        pz: 0,
        pT: 0,
        nx: 0,
        nz: 0,
        nyaw: 0
      };
      this.men.push(s);
      u.men.push(s);
    }
    return u;
  }

  // ---- 遠景の部隊 ----
  /** 遠景の部隊の持ち場を決め直す。vis は霧の中で見通せる距離で、入れ替えは霧で薄い所か、視界の外でだけ行う */
  setSlots(L: readonly Slot[], cam: Spot & { yaw: number }, vis: number, snap = false): void {
    const d = (s: Spot) => Math.hypot(s.x - cam.x, s.z - cam.z),
      fx = -Math.sin(cam.yaw),
      fz = -Math.cos(cam.yaw),
      unseen = (s: Spot) => {
        const l = d(s);
        return l > vis * 0.62 || (l > 44 && ((s.x - cam.x) * fx + (s.z - cam.z) * fz) / l < 0.45);
      },
      mid = (f: Front): Spot => ({ x: f.cx, z: f.cz }),
      want = [...L].sort((a, b) => d(a) + a.pri - d(b) - b.pri).slice(0, this.fronts.length);
    if (snap) for (const f of this.fronts) this.stow(f);
    for (const f of this.fronts)
      if (f.slot) {
        const k = L.find(s => s.key === f.slot!.key);
        f.slot = k && k.how === f.slot.how && k.side === f.slot.side ? k : null;
      }
    for (const s of want) {
      if (this.fronts.some(f => f.slot?.key === s.key) || (!snap && !unseen(s))) continue;
      const g = this.fronts
        .filter(f => (!f.slot || !want.some(w => w.key === f.slot!.key)) && (snap || !this.shown(f) || unseen(mid(f))))
        .sort((a, b) => Number(!!a.slot) - Number(!!b.slot))[0];
      if (g) this.put(g, s);
    }
    if (!snap) for (const f of this.fronts) if (!f.slot && d(mid(f)) > vis * 0.8) this.stow(f);
  }
  private shown(f: Front): boolean {
    return f.E.men.some(m => m.mode !== 'hidden') || f.W.men.some(m => m.mode !== 'hidden');
  }
  private stow(f: Front): void {
    f.slot = null;
    for (const m of [...f.E.men, ...f.W.men]) m.mode = 'hidden';
  }
  /** 列を組んでいた遠景の部隊を、向かい合う相手と組ませて戦いに入れる。相手の姿がなければ、霧の中から突っ込んでくる */
  collide(hosts: ReadonlySet<number>, slots: readonly Slot[]): void {
    const G = this.fronts.filter(f => f.slot?.how === 'host' && hosts.has(parseInt(f.slot.key.slice(1), 10))),
      L = [0, 1].map(s => G.filter(f => f.slot!.side === s));
    for (const s of slots) {
      const take = (A: Front[]): Front | undefined => {
          A.sort((a, b) => Math.hypot(a.cx - s.x, a.cz - s.z) - Math.hypot(b.cx - s.x, b.cz - s.z));
          return A[0] && Math.hypot(A[0].cx - s.x, A[0].cz - s.z) < 40 ? A.shift() : undefined;
        },
        e = take(L[0]!),
        w = take(L[1]!),
        f = e ?? w;
      if (!f) continue;
      if (e && w) {
        const u = e.W;
        e.W = w.W;
        w.W = u;
        w.slot = null;
        e.W.idx = this.fronts.indexOf(e);
        w.W.idx = this.fronts.indexOf(w);
      }
      f.slot = s;
      f.ax = s.ax;
      f.az = s.az;
      f.t = 0;
      f.phase = 'charge';
      const u = e ? f.E : f.W,
        k = u.side ? 1 : -1,
        d = Math.max(4, ((u.x - s.x) * s.ax + (u.z - s.z) * s.az) * k);
      f.cx = u.x - s.ax * d * k;
      f.cz = u.z - s.az * d * k;
      if (!(e && w)) {
        const o = e ? f.W : f.E;
        o.x = f.cx - s.ax * (d + 22) * k;
        o.z = f.cz - s.az * (d + 22) * k;
        o.dir = Math.atan2(s.ax * k, s.az * k);
        for (const m of o.men) this.sit(m);
      }
      for (const o of [f.E, f.W]) {
        const q = o.side ? 1 : -1;
        o.clip = 'charge';
        o.spd = 4.3;
        o.dir = Math.atan2(-s.ax * q, -s.az * q);
      }
    }
  }
  /** 隊が寝返る。同じ場所に立ったまま、旗の色だけが変わる */
  turncoat(from: Side): void {
    const a = this.line[from].men,
      b = this.line[1 - from]!.men;
    this.pool[1 - from] = this.pool[from]!;
    this.pool[from] = 0;
    const u = this.line[from],
      v = this.line[1 - from]!;
    v.x = u.x;
    v.z = u.z;
    v.dir = u.dir;
    v.spd = u.spd;
    v.clip = u.clip;
    v.split = u.split;
    a.forEach((m, i) => {
      const o = b[i]!;
      o.x = m.x;
      o.z = m.z;
      o.y = m.y;
      o.yaw = m.yaw;
      o.mode = standing(m) ? 'form' : 'hidden';
      o.clip = SET[o.kind]!.stand;
      o.mix = 1;
      o.t = 0;
      m.mode = 'hidden';
      m.t = 0;
    });
    this.alert = [null, null];
  }
  private put(f: Front, s: Slot): void {
    f.slot = s;
    f.cx = s.x;
    f.cz = s.z;
    const a = s.how === 'fight' ? (this.r() - 0.5) * 0.5 : 0,
      c = Math.cos(a),
      n = Math.sin(a);
    f.ax = s.ax * c - s.az * n;
    f.az = s.ax * n + s.az * c;
    f.t = 0;
    if (s.how === 'fight') {
      const k = this.r();
      f.phase = 'march';
      this.seat(f, lerp(MUSTER, 6, k));
      if (k > 0.4) {
        f.phase = 'melee';
        f.dur = this.r.r(15, 24);
        f.lose = this.r() < 0.5 ? 1 : 0;
        this.pair(f);
        this.files(f);
        for (const m of [...f.E.men, ...f.W.men])
          if (m.mode === 'pair') {
            this.stand(f, m);
            m.x = this.st.x;
            m.z = this.st.z;
            m.yaw = this.st.face;
          }
      }
      return;
    }
    const u = s.side ? f.W : f.E;
    for (const m of (s.side ? f.E : f.W).men) m.mode = 'hidden';
    u.x = s.x;
    u.z = s.z;
    u.dir = Math.atan2(s.ax, s.az);
    u.spd = s.spd;
    u.clip = s.spd ? 'march' : 'stand';
    for (const m of u.men) this.sit(m);
  }
  private seat(f: Front, d: number): void {
    for (const u of [f.E, f.W]) {
      const s = u.side ? 1 : -1;
      u.x = f.cx + f.ax * d * s;
      u.z = f.cz + f.az * d * s;
      u.dir = Math.atan2(-f.ax * s, -f.az * s);
      u.clip = 'march';
      u.spd = 1.35;
      for (const m of u.men) this.sit(m);
    }
  }
  private sit(m: Soldier): void {
    m.mode = 'form';
    m.foe = null;
    m.ft = null;
    m.kind = m.kind0;
    m.hp = 1;
    const [x, z] = this.slot(m);
    m.x = x;
    m.z = z;
    m.yaw = m.unit.dir;
    m.mix = 1;
    m.t = 0;
  }
  private guard(m: Soldier): boolean {
    const u = m.unit;
    return !!u.keep && u.men.length - 1 - (m.id - u.men[0]!.id) < WATCHMEN;
  }
  private slot(m: Soldier): [number, number] {
    const u = m.unit;
    if (u.keep && this.guard(m)) {
      const k = u.keep,
        i = u.men.length - 1 - (m.id - u.men[0]!.id),
        l = i < 5 ? (i - 2) * 2.5 : i % 2 ? 4.6 : -4.6,
        f = i < 5 ? 6.6 - Math.abs(i - 2) * 0.6 : i < 7 ? 2.2 : -1.6,
        sx = Math.sin(k.dir),
        cz = Math.cos(k.dir);
      return [k.x + sx * f + cz * l + m.ox, k.z + cz * f - sx * l + m.oz];
    }
    const c = m.col - (u.cols - 1) / 2,
      a = c * u.gap + m.ox + (u.split ? Math.sign(c || 1) * u.split : 0),
      b = -m.row * 1.35 + m.oz,
      sx = Math.sin(u.dir),
      cz = Math.cos(u.dir);
    return [u.x + cz * a + sx * b, u.z - sx * a + cz * b];
  }
  private stepFront(f: Front, dt: number): void {
    const { E, W, slot } = f;
    f.t += dt;
    if (!slot && f.t >= 0) {
      E.spd = W.spd = 0;
      return;
    }
    if (slot?.how === 'host' && f.t > 0) {
      const u = slot.side ? W : E,
        x = slot.x - u.x,
        z = slot.z - u.z,
        l = Math.hypot(x, z),
        v = Math.min(l, (slot.spd + 0.8) * dt);
      if (l > 0.05) {
        u.x += (x / l) * v;
        u.z += (z / l) * v;
      }
      u.dir = dampAng(u.dir, Math.atan2(slot.ax, slot.az), 2, dt);
      u.spd = slot.spd;
      u.clip = slot.spd > 3.2 ? 'charge' : slot.spd > 0.1 ? 'march' : 'stand';
      f.cx = u.x;
      f.cz = u.z;
      return;
    }
    const d = Math.hypot(E.x - f.cx, E.z - f.cz);
    if (f.phase === 'march') {
      const lead = d < 13;
      for (const u of [E, W]) {
        u.spd = 1.4;
        u.clip = lead ? 'advance' : 'march';
      }
      if (d < 7.5) {
        f.phase = 'charge';
        f.t = 0;
        for (const u of [E, W]) {
          u.clip = 'charge';
          u.spd = 4.3;
        }
        this.onShout(f.cx, f.cz, 'charge');
      }
    } else if (f.phase === 'charge') {
      if (d < 1.6) {
        f.phase = 'melee';
        f.t = 0;
        f.dur = this.r.r(15, 24);
        f.lose = this.r() < 0.5 ? 1 : 0;
        this.pair(f);
      }
    } else if (f.phase === 'melee') {
      for (const u of [E, W]) u.spd = 0;
      if ((f.sort -= dt) <= 0) {
        f.sort = 0.4;
        this.files(f);
      }
      const live = (u: Unit) => u.men.reduce((n, m) => n + (m.mode === 'pair' ? 1 : 0), 0);
      if (f.t > f.dur || live(E) < E.men.length * 0.3 || live(W) < W.men.length * 0.3) {
        f.phase = 'break';
        f.t = 0;
        const L = f.lose ? W : E,
          V = f.lose ? E : W;
        for (const m of L.men)
          if (m.mode === 'pair') {
            m.mode = 'flee';
            m.t = -this.r() * 0.9;
            m.foe = null;
          }
        for (const m of V.men)
          if (m.mode === 'pair') {
            m.mode = 'cheer';
            m.t = -this.r() * 0.8;
            m.foe = null;
          }
        this.onShout(f.cx, f.cz, 'cheer');
      }
    } else if (f.phase === 'break') {
      if (f.t > 6) {
        f.phase = 'reform';
        f.t = 0;
        for (const u of [E, W]) {
          const s = u.side ? 1 : -1;
          u.x = f.cx + f.ax * MUSTER * s;
          u.z = f.cz + f.az * MUSTER * s;
          u.clip = 'stand';
          for (const m of u.men)
            if (m.mode !== 'dead') {
              m.mode = 'form';
              m.foe = null;
            }
        }
      }
    } else if (f.t > 9) {
      f.phase = 'march';
      f.t = 0;
      if (slot && Math.hypot(slot.x - f.cx, slot.z - f.cz) < 14) {
        f.cx = slot.x;
        f.cz = slot.z;
      }
    }
    if (f.phase === 'march' || f.phase === 'charge')
      for (const u of [E, W]) {
        const s = u.side ? -1 : 1;
        u.x += f.ax * u.spd * dt * s;
        u.z += f.az * u.spd * dt * s;
        u.dir = Math.atan2(f.ax * s, f.az * s);
      }
  }
  /** 両軍の列がぶつかる。前列どうしが槍の間合いで向き合い、後ろの列は槍を立てて控える。前の者が倒れたら、すぐ後ろの者が出る */
  private pair(f: Front): void {
    f.sort = 0;
    for (const u of [f.E, f.W])
      for (const m of u.men)
        if (m.mode !== 'dead' && m.mode !== 'hidden') {
          m.mode = 'pair';
          m.t = 0;
          m.foe = null;
        }
  }
  /** 縦の列ごとに、前から何番目かを数え、向かい合う相手を決める */
  private files(f: Front): void {
    const head: (Soldier | null)[][] = [[], []];
    for (const u of [f.E, f.W]) {
      const n: number[] = [];
      for (const gun of [false, true])
        for (const m of u.men)
          if (m.mode === 'pair' && (m.kind === Kind.Gun) === gun) {
            m.k = n[m.col] = (n[m.col] ?? -1) + 1;
            if (!m.k) head[u.side]![m.col] = m;
          }
    }
    for (const u of [f.E, f.W])
      for (const m of u.men)
        if (m.mode === 'pair') {
          const H = head[1 - u.side]!;
          m.foe = m.k ? null : (H[m.col] ?? H[m.col - 1] ?? H[m.col + 1] ?? null);
        }
  }
  /** 列の中での立ち位置。戦線はゆっくり曲がり、縦の列ごとに踏み込んでは下がる */
  private stand(f: Front, m: Soldier): number {
    const t = this.clock,
      c = m.col,
      s = m.side ? 1 : -1,
      wave = (a: number, b: number) => Math.sin(a * 0.55 + f.seed + t * 0.11) * b + Math.sin(a * 1.3 - f.seed * 2 + t * 0.19) * b * 0.4,
      step = (k: number) => clamp(Math.sin(t * 0.62 + c * 1.9 + f.seed + k * 2.4) * 1.6 - 0.5),
      mine = step(m.side),
      gap = 3.35 - (mine + step(1 - m.side)) * 0.5,
      u = (c - (m.unit.cols - 1) / 2) * 1.3 + clamp(m.ox, -0.16, 0.16),
      v = wave(c, 1.3) + s * (1.68 - mine * 0.5 + m.k * DEPTH) + clamp(m.oz, -0.2, 0.2);
    this.st.x = f.cx + f.ax * v - f.az * u;
    this.st.z = f.cz + f.az * v + f.ax * u;
    this.st.face = Math.atan2(-f.ax * s, -f.az * s);
    return gap;
  }

  // ---- 戦列 ----
  /** 隊形の置き場所を決める。snap で即座に並べる */
  /** 押し引きの向き（東軍から西軍へ） */
  aim(ax: number, az: number): void {
    this.fx = ax;
    this.fz = az;
  }
  form(side: Side, x: number, z: number, dir: number, spd: number, how: 'march' | 'hold' | 'charge', split: number, snap = false): void {
    const u = this.line[side];
    u.x = x;
    u.z = z;
    u.dir = dir;
    u.spd = spd;
    u.split = split;
    u.clip = how === 'hold' ? 'stand' : how === 'charge' ? 'charge' : 'march';
    if (snap) for (const m of u.men) this.sit(m);
  }
  /** 隊の頭数をそろえる。見える兵は列の数まで、残りは後詰めになる。snap なら持ち場に並べ直す */
  muster(side: Side, heads: number, snap: boolean): void {
    const u = this.line[side],
      h = Math.round(heads),
      L = u.keep ? [...u.men].reverse() : u.men;
    let c = 0;
    for (const m of L) {
      if (snap) {
        if (c < h) {
          this.sit(m);
          c++;
        } else {
          m.mode = 'hidden';
          m.t = 0;
        }
      } else if (standing(m) && m.mode !== 'flee') {
        if (c < h) c++;
        else {
          m.mode = 'hidden';
          m.t = 0;
        }
      }
    }
    this.pool[side] = Math.max(0, h - c);
    this.routed = null;
  }
  /** もう始まっている戦の中へ、両軍の兵を散らす。遠景の組が同じ所で戦っていれば、その立ち位置を引き継ぐ */
  spread(side: Side, x: number, z: number, ax: number, az: number, key: string): void {
    const u = this.line[side],
      s = side ? 1 : -1,
      g = this.fronts.find(f => f.slot?.key === key),
      G = g ? (side ? g.W : g.E).men : null;
    u.men.forEach((m, i) => {
      if (!standing(m) || this.guard(m)) return;
      const o = G?.[i],
        gun = m.kind0 === Kind.Gun,
        f = gun ? this.r.r(6, 9) : 1.75 + m.row * DEPTH,
        l = (m.col - (u.cols - 1) / 2) * 1.7 + this.r.r(-0.2, 0.2);
      if (o && standing(o) && !gun) {
        m.x = o.x;
        m.z = o.z;
        m.yaw = o.yaw;
      } else {
        m.x = x + ax * s * f - az * l;
        m.z = z + az * s * f + ax * l;
        m.yaw = Math.atan2(-ax * s, -az * s);
      }
      m.clip = SET[m.kind]!.ready;
      m.mix = 1;
    });
  }
  /** 同じ所の遠景の組をしまう */
  clear(key: string): void {
    const f = this.fronts.find(q => q.slot?.key === key);
    if (f) this.stow(f);
  }
  /** 戦列をしまう（戦場から離れた時） */
  release(): void {
    this.battle = null;
    this.alert = [null, null];
    this.routed = null;
    this.pool[0] = this.pool[1] = 0;
    for (const u of this.line) {
      u.keep = null;
      for (const m of u.men) {
        m.mode = 'hidden';
        m.t = 0;
        m.foe = null;
        m.ft = null;
      }
    }
  }
  keep(side: Side, at: { x: number; z: number; dir: number } | null): void {
    this.line[side].keep = at;
  }
  /** 忍び寄る者に気づく。r の内にいる兵だけが向かっていく */
  alarm(side: Side, x: number, z: number, r = 24, t = 9): void {
    this.alert[side] = { x, z, ax: this.fx, az: this.fz, t, r };
  }
  alarmed(side: Side): boolean {
    return (this.alert[side]?.t ?? 0) > 0;
  }
  /** いちばん近い、立っている兵までの隔たり */
  closest(side: Side, x: number, z: number): number {
    let b = 1e9;
    for (const m of this.line[side].men) if (standing(m) && m.mode !== 'flee') b = Math.min(b, Math.hypot(m.x - x, m.z - z));
    return b;
  }
  /** いちばん近い兵から、その人が見えるか */
  sees(side: Side, x: number, z: number): boolean {
    let b: Soldier | null = null,
      s = 1e9;
    for (const m of this.line[side].men) {
      if (!standing(m) || m.mode === 'flee') continue;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < s) {
        s = d;
        b = m;
      }
    }
    return !b || (x - b.x) * Math.sin(b.yaw) + (z - b.z) * Math.cos(b.yaw) > s * SIGHT;
  }
  /** 列の真ん中 */
  middle(side: Side): Spot | null {
    let x = 0,
      z = 0,
      n = 0;
    for (const m of this.line[side].men)
      if (standing(m) && m.mode !== 'flee') {
        x += m.x;
        z += m.z;
        n++;
      }
    return n > 4 ? { x: x / n, z: z / n } : null;
  }
  private fieldOf(m: Soldier): Battle | null {
    if (this.battle) return this.battle;
    const a = this.alert[m.side];
    return a && a.t > 0 && (m.kind === Kind.Gun ? Math.hypot(a.x - m.x, a.z - m.z) < a.r : this.squads[m.sq]?.o === 'hunt') ? a : null;
  }
  /** 馬廻りが動くのは、敵がそばへ来た時だけ */
  private threatened(m: Soldier): boolean {
    const k = m.unit.keep!;
    for (const q of this.fighters) if (q.side !== m.side && q.alive && Math.hypot(q.x - k.x, q.z - k.z) < 15) return true;
    for (const o of this.line[1 - m.side]!.men) if (standing(o) && o.mode !== 'flee' && Math.hypot(o.x - k.x, o.z - k.z) < 11) return true;
    return false;
  }
  /** 両軍がぶつかる。reserve は後詰めの人数（null なら今のまま） */
  engage(x: number, z: number, ax: number, az: number, reserve: [number, number] | null): void {
    this.battle = { x, z, ax, az };
    this.aim(ax, az);
    this.routed = null;
    if (reserve) {
      this.pool[0] = reserve[0];
      this.pool[1] = reserve[1];
    }
    this.enlist(this.battle);
    for (const f of this.fighters) if (f.human) this.ease(f.id, 3.6);
    for (const f of this.fighters) this.shotT.set(f.id, this.r.r(7, 14));
    for (const u of this.line) {
      for (const m of u.men)
        if (m.mode === 'form' && !this.guard(m)) {
          m.mode = 'fight';
          m.t = 0;
          m.busy = this.r() * 0.3;
          m.cool = this.r.r(0.3, 1.8);
          m.step = 0;
          if (m.kind === Kind.Gun) {
            m.load = this.r.r(0.1, 1.6);
            m.mode = 'aim';
          }
        }
    }
    this.onShout(x, z, 'charge');
  }
  get engaged(): boolean {
    return !!this.battle;
  }
  /** 戦線が押し引きした時の、ぶつかり合いの中心 */
  shift(x: number, z: number): void {
    if (this.battle) {
      this.battle.x = x;
      this.battle.z = z;
    }
  }
  /** 片方が総崩れになり、もう片方が勝鬨を上げる */
  rout(side: Side): void {
    this.battle = null;
    this.alert = [null, null];
    this.routed = side;
    this.pool[side] = 0;
    if (!this.debt) this.pool[1 - side] = 0;
    for (const u of this.line)
      for (const m of u.men) {
        if (!standing(m)) continue;
        m.foe = null;
        m.ft = null;
        if (u.side === side) {
          m.mode = 'flee';
          m.t = -this.r() * 1.2;
        } else {
          m.mode = 'cheer';
          m.t = -this.r() * 1.2;
        }
      }
    this.onShout(this.line[1 - side]!.men[0]!.x, this.line[1 - side]!.men[0]!.z, 'cheer');
  }
  /** 遠景まで含めて勝敗が決まる */
  finale(loser: Side): void {
    this.rout(loser);
    for (const f of this.fronts) {
      f.phase = 'break';
      f.t = -40;
      for (const m of [...f.E.men, ...f.W.men]) {
        m.foe = null;
        if (!standing(m)) continue;
        m.mode = m.side === loser ? 'flee' : 'cheer';
        m.t = -this.r() * 1.8;
      }
    }
  }
  reset(): void {
    this.battle = null;
    this.alert = [null, null];
    this.debt = null;
    this.line[0].keep = this.line[1].keep = null;
    this.routed = null;
    this.rings = [];
    this.fighters = [];
    this.leftNet = null;
    this.pool[0] = this.pool[1] = 0;
    this.tok.clear();
    for (const m of this.men) {
      m.mode = 'form';
      m.foe = null;
      m.ft = null;
      m.t = 0;
      m.hp = 1;
      m.kind = m.kind0;
      m.load = m.seed * 3;
      m.up = false;
      m.step = m.cool = 0;
    }
    this.slips = this.held = 0;
    this.feats.clear();
    this.enlist(null);
  }
  hide(side: Side): void {
    for (const m of this.line[side].men) m.mode = 'hidden';
  }
  /** 残りの兵（後詰めを含む） */
  leftNet: [number, number] | null = null;
  left(side: Side): number {
    if (this.leftNet) return this.leftNet[side]!;
    let n = this.pool[side]!;
    for (const m of this.line[side].men) if (standing(m) && m.mode !== 'flee') n++;
    return n;
  }
  get size(): number {
    return this.line[0].men.length;
  }

  private play(m: Soldier, c: CrowdClip, ph = this.r()): void {
    if (m.clip === c) return;
    m.r0 = this.rowOf(m);
    m.clip = c;
    m.ph = this.bake.row[c].loop ? ph : 0;
    m.mix = 0;
    m.struck = false;
  }
  private rowOf(m: Soldier): number {
    const b = this.bake.row[m.clip];
    return b.start + (b.loop ? Math.floor(m.ph * b.n) % b.n : Math.min(b.n - 1, Math.floor(m.ph * (b.n - 1))));
  }
  private squadOf(m: Soldier): Squad | null {
    return m.sq < 0 ? null : (this.squads[m.sq] ?? null);
  }
  /** 兵を組に分ける。戦が始まる時は、いま立っている左右の順に分けるので、組へ集まる時に味方どうしが交差しない */
  private enlist(B: Battle | null): void {
    for (const u of this.line) {
      const Q = this.squads.filter(q => q.side === u.side),
        at = (m: Soldier) => (!B ? m.col + m.row * 0.01 : standing(m) ? (m.z - B.z) * B.ax - (m.x - B.x) * B.az : 1e3 + m.id),
        L = u.men.filter(m => !this.guard(m)).sort((a, b) => at(a) - at(b));
      for (const q of Q) q.men.length = 0;
      for (const m of u.men) {
        m.sq = -1;
        m.front = false;
      }
      const put = (P: Soldier[]) =>
        P.forEach((m, i) => {
          const q = Q[Math.min(SQUADS - 1, Math.floor((i / P.length) * SQUADS))]!;
          m.sq = q.id;
          q.men.push(m);
        });
      put(L.filter(m => m.kind0 !== Kind.Gun && standing(m)));
      put(L.filter(m => m.kind0 === Kind.Gun));
      let k = 0;
      for (const m of L)
        if (m.sq < 0) {
          const q = Q[k++ % SQUADS]!;
          m.sq = q.id;
          q.men.push(m);
        }
    }
    if (B) {
      const c = this.scene(B);
      for (const q of this.squads) {
        rally(q, c);
        arrange(q);
      }
      for (const s of [0, 1] as const) dress(s, c);
    }
  }
  private scene(B: Battle): Scene {
    return { B, men: [this.line[0].men, this.line[1].men], F: this.fighters, squads: this.squads, eye: this.eye, r: this.r };
  }
  /** 小頭の声。近くの者に組の動きが分かるように、間を空けて上げる */
  private call(q: Squad, what: Call): void {
    if (this.callT > 0) return;
    this.callT = this.r.r(0.9, 1.8);
    const m = q.men.find(k => ranked(k) && k.front) ?? q.men.find(ranked);
    if (m) this.onCall(q.side, m.x, m.z, what);
  }
  /** 立て続けに兵を倒した勢い。敵はこれを見て間合いを広く取る */
  dread(f: Fighter): number {
    return this.feats.get(f.id) ?? 0;
  }
  /** 自軍の前列より、どれだけ前へ出ているか（m） */
  beyond(side: Side, p: Spot): number {
    const B = this.battle;
    return B ? ((p.x - B.x) * B.ax + (p.z - B.z) * B.az) * (side ? -1 : 1) - this.mean[side]! : 0;
  }
  /** 二点の間に立ちはだかる、その軍の兵の数 */
  wall(side: Side, a: Spot, b: Spot): number {
    return between(this.line[side].men, a, b);
  }
  /** 組ごとに次の動きを決め、陣形を1コマ進める */
  private command(dt: number): void {
    this.callT -= dt;
    const B = this.battle;
    if (!B) {
      this.ambush(dt);
      return;
    }
    const c = this.scene(B);
    for (const s of [0, 1] as const) {
      if ((this.dressT[s]! -= dt) <= 0) {
        this.dressT[s] = 1;
        dress(s, c);
      }
      let v = 0,
        n = 0;
      for (const q of this.squads)
        if (q.side === s && q.o === 'line' && !q.back && q.free <= 0 && q.n) {
          v += ((q.x - B.x) * B.ax + (q.z - B.z) * B.az) * (s ? -1 : 1) * q.n;
          n += q.n;
        }
      this.mean[s] = n ? v / n : -2;
    }
    for (const [k, v] of this.feats) {
      if (v < dt * 0.16) this.feats.delete(k);
      else this.feats.set(k, v - dt * 0.16);
    }
    for (const q of this.squads) {
      q.alert -= dt;
      // 一騎討ちを見守る間は、いま立っている所を組の位置にしておく
      if (this.rings.length) {
        let x = 0,
          z = 0,
          n = 0,
          w = 0;
        for (const m of q.men)
          if (ranked(m)) {
            n++;
            if (m.mode === 'watch') {
              w++;
              x += m.x;
              z += m.z;
            }
          }
        if (w * 2 > n) {
          q.x = x / w;
          q.z = z / w;
          q.o = 'line';
          q.t = null;
          q.press = 0;
          q.sort = 0;
          q.way.length = 0;
          q.free = 0;
          q.rest = Math.max(q.rest, 0.6);
          q.gap = 99;
          continue;
        }
      }
      if ((q.look -= dt) <= 0) {
        q.look = 0.2;
        survey(q, c);
      }
      if (q.sort <= 0) {
        q.sort = this.r.r(0.8, 1.3);
        arrange(q);
      }
      const was = q.o,
        pr = q.press > 0;
      if (q.T <= 0 || (q.t && (!q.t.alive || q.t.duel))) {
        decide(q, c);
        if (q.o !== was)
          this.call(
            q,
            q.o === 'hunt'
              ? '囲め'
              : q.o === 'guard'
                ? q.t && this.eye.lord(q.t)
                  ? '殿を守れ'
                  : '助けに入れ'
                : q.o === 'flank'
                  ? '回り込め'
                  : q.o === 'back'
                    ? '下がれ'
                    : '踏み込め'
          );
      }
      advance(q, dt, c, this.mean[q.side]!);
      if (!pr && q.press > 0 && this.r() < 0.5) this.call(q, '踏み込め');
      this.beat(q, dt);
    }
    if ((this.electT -= dt) <= 0) {
      this.electT = 0.12;
      this.elect();
    }
  }
  /** 三人以上が敵に届く時は、穂先をそろえ、拍子を合わせて上から打つ */
  private beat(q: Squad, dt: number): void {
    if (q.o !== 'line' || q.press <= 0 || q.gap > 3.2) return;
    const L = q.men.filter(
      m =>
        m.front &&
        m.kind === Kind.Yari &&
        m.mode === 'fight' &&
        m.foe &&
        !m.up &&
        m.cool < 0.3 &&
        m.t > 0.3 &&
        Math.hypot(m.foe.x - m.x, m.foe.z - m.z) < REACH[Kind.Yari]! + 0.1
    );
    if (L.length < 3 || this.r() > dt * 5) return;
    for (const m of L) if (!this.barred(m, m.foe!.x, m.foe!.z)) this.lunge(m, 'beat');
    this.call(q, 'そろえて打て');
  }
  /** 名のある者へ踏み込む一人を選ぶ。背や横を取り、間に味方のいない者から。ほかの者は囲みを保つ */
  private elect(): void {
    for (const f of this.fighters) {
      if (!f.alive || f.duel) continue;
      const T = this.tok.get(f.id) ?? 0,
        open = this.eye.open(f);
      if (T > (open ? 0.55 : 0)) continue;
      const F = this.eye.face(f);
      let b: Soldier | null = null,
        s = -1e9,
        n = 0;
      for (const m of this.line[1 - f.side]!.men) {
        if (m.ft !== f || m.mode !== 'fight' || m.kind === Kind.Gun) continue;
        const x = m.x - f.x,
          z = m.z - f.z,
          d = Math.hypot(x, z);
        if (d < 4.6) n++;
        if (m.cool > (open ? 0.7 : 0) || m.dodge > 0 || d > REACH[m.kind]! + 1.5 || this.barred(m, f.x, f.z)) continue;
        const side = -(x * Math.sin(F) + z * Math.cos(F)) / Math.max(d, 0.1);
        if (f.human && side > 0.55) continue;
        const v = side * 1.3 - d * 0.8 + m.seed * 0.5;
        if (v > s) {
          s = v;
          b = m;
        }
      }
      if (!b) continue;
      b.step = 1.25;
      const k = n >= 5 ? 0.5 : n >= 4 ? 0.62 : n >= 3 ? 0.8 : 1;
      this.tok.set(f.id, f.human ? this.r.r(2.5, 4.3) * Math.max(k, 0.6) * (this.backing(f) >= 3 ? 1.35 : 1) : this.r.r(0.9, 1.7) * k);
    }
  }
  /** 戦いに加わったばかりの者には、出方を見てから打ちかかる */
  ease(id: number, t = 3): void {
    this.tok.set(id, Math.max(t, this.tok.get(id) ?? 0));
  }
  /** そばで一緒に戦っている味方の兵の数。多いほど、敵は一人に気を取られない */
  private backing(f: Fighter): number {
    let n = 0;
    for (const m of this.line[f.side]!.men) if (standing(m) && m.mode !== 'flee' && Math.hypot(m.x - f.x, m.z - f.z) < 5) n++;
    return n;
  }
  /** 戦が始まる前に、忍び寄る者を見つけた時。近くの組だけが列を離れて囲む */
  private ambush(dt: number): void {
    for (const s of [0, 1] as const) {
      const a = this.alert[s],
        on = !!a && a.t > 0,
        c = on ? this.scene(a!) : null;
      let hunting = 0;
      for (const q of this.squads) if (q.side === s && q.o === 'hunt') hunting++;
      for (const q of this.squads) {
        if (q.side !== s) continue;
        if (!on) {
          q.o = 'line';
          q.t = null;
          continue;
        }
        if (q.o === 'hunt' && q.t?.alive && !q.t.duel) {
          if ((q.look -= dt) <= 0) {
            q.look = 0.2;
            survey(q, c!);
          }
          if (q.sort <= 0) {
            q.sort = 1;
            arrange(q);
          }
          advance(q, dt, c!, 0);
          continue;
        }
        if (q.o === 'hunt') {
          q.o = 'line';
          q.t = null;
        }
        if ((q.T -= dt) > 0 || hunting >= 3) continue;
        q.T = this.r.r(0.3, 0.8);
        const L = q.men.filter(ranked);
        if (!L.length) continue;
        let x = 0,
          z = 0;
        for (const m of L) {
          x += m.x / L.length;
          z += m.z / L.length;
        }
        if (Math.hypot(x - a!.x, z - a!.z) > a!.r) continue;
        let t: Fighter | null = null,
          d = 26;
        for (const f of this.fighters) {
          const l = Math.hypot(f.x - x, f.z - z);
          if (f.side !== s && f.alive && !f.duel && l < d) {
            d = l;
            t = f;
          }
        }
        if (!t) continue;
        hunting++;
        q.o = 'hunt';
        q.t = t;
        q.x = t.x;
        q.z = t.z;
        q.dir = Math.atan2(x - t.x, z - t.z);
        q.press = 0;
        arrange(q);
        this.call(q, '囲め');
      }
    }
    if ((this.electT -= dt) <= 0) {
      this.electT = 0.12;
      this.elect();
    }
  }
  /** 将を失った隊：近くの組がひるんで下がる */
  waver(side: Side, x: number, z: number): void {
    const B = this.battle;
    if (!B) return;
    const s = side ? 1 : -1;
    for (const q of this.squads) {
      if (q.side !== side || !q.n || q.o === 'guard') continue;
      const m = q.men.find(ranked);
      if (!m || Math.hypot(m.x - x, m.z - z) > 26) continue;
      if (q.o === 'hunt') {
        q.x = m.x;
        q.z = m.z;
      }
      q.o = 'back';
      q.t = null;
      q.press = 0;
      q.sort = 0;
      q.way = [{ x: q.x + B.ax * s * 7, z: q.z + B.az * s * 7 }];
      q.T = this.r.r(2, 3.4);
    }
  }
  /** その場にいる、立って戦える兵の数 */
  count(side: Side, x: number, z: number, r: number): number {
    return tally(this.line[side].men, x, z, r);
  }
  /** 名のある者に槍を向けている兵の数 */
  private hunters(f: Fighter, r: number): number {
    let n = 0;
    for (const m of this.line[1 - f.side]!.men) if (m.ft === f && able(m) && Math.hypot(m.x - f.x, m.z - f.z) < r) n++;
    return n;
  }
  /** 寄ってきた敵。鉄砲足軽はこれを避けて下がる */
  private closing(m: Soldier, r: number): { x: number; z: number } | null {
    let b: { x: number; z: number } | null = null,
      s = r;
    for (const o of this.line[1 - m.side]!.men) {
      if (!able(o) || o.kind === Kind.Gun) continue;
      const d = Math.hypot(o.x - m.x, o.z - m.z);
      if (d < s) {
        s = d;
        b = o;
      }
    }
    for (const f of this.fighters) {
      if (f.side === m.side || !f.alive || f.duel) continue;
      const d = Math.hypot(f.x - m.x, f.z - m.z);
      if (d < s + 0.8) {
        s = d;
        b = f;
      }
    }
    return b;
  }
  /** 味方が、相手までの間に立っているか。いれば、よける側（左が 1、右が -1）を返す。動いている味方は、刃が届く頃の位置で見る */
  private barred(m: Soldier, x: number, z: number, lead = 0.4): number {
    const dx = x - m.x,
      dz = z - m.z,
      d = Math.hypot(dx, dz) || 1,
      s = dx / d,
      c = dz / d,
      sword = m.kind === Kind.Sword,
      R = Math.min(d + 0.3, REACH[m.kind]! + 0.15);
    let near = 1e9,
      side = 0;
    const see = (a: number, b: number, w: number) => {
      const p = a - m.x,
        q = b - m.z,
        f = p * s + q * c,
        l = p * c - q * s;
      if (sword ? Math.hypot(f, l) > REACH[m.kind]! + TRUNK + 0.08 || f < Math.abs(l) * 0.55 : f < 0.2 || f > R || Math.abs(l) > w) return;
      if (f < near) {
        near = f;
        side = l > 0 ? -1 : 1;
      }
    };
    for (const k of m.unit.men) if (k !== m && standing(k)) see(k.x + k.ux * lead, k.z + k.uz * lead, 0.41);
    for (const f of this.fighters) if (f.side === m.side && f.alive) see(f.x, f.z, 0.52);
    return side;
  }
  /** 相手の隙。よろけた者、ほかに気を取られた者、背や横を見せた者ほど大きい */
  private soft(o: Soldier, m: Soldier): number {
    const x = m.x - o.x,
      z = m.z - o.z,
      d = Math.hypot(x, z) || 1,
      k = (x * Math.sin(o.yaw) + z * Math.cos(o.yaw)) / d;
    return (
      (o.mode === 'stun' ? 1.2 : o.mode === 'stab' && o.foe !== m ? 0.8 : o.mode === 'load' || o.mode === 'aim' ? 0.9 : 0) +
      (k < 0 ? 0.9 : k < 0.5 ? 0.4 : 0) +
      (o.ft ? 0.45 : o.foe && o.foe !== m ? 0.2 : 0)
    );
  }
  /** 誰を相手にするか。持ち場から届く敵のうち、隙があり、味方が間にいない者を選ぶ。背後の敵は、すぐそばへ来るまで気づかない */
  private think(m: Soldier, q: Squad | null, home: Spot): void {
    m.busy = this.r.r(0.2, 0.32);
    if (m.dodge <= 0)
      for (const f of this.fighters)
        if (
          f.side !== m.side &&
          f.alive &&
          !f.duel &&
          this.eye.swing(f) &&
          Math.hypot(f.x - m.x, f.z - m.z) < this.eye.reach(f) + 0.75 &&
          this.r() < 0.6
        ) {
          m.dodge = 0.42;
          break;
        }
    // 鉄砲で狙われていると気づけば、横へ身をかわす
    if (m.shT <= 0)
      for (const f of this.fighters) {
        if (f.side === m.side || !f.alive || !this.eye.aims(f)) continue;
        const F = this.eye.face(f),
          a = m.x - f.x,
          b = m.z - f.z,
          p = a * Math.sin(F) + b * Math.cos(F),
          l = a * Math.cos(F) - b * Math.sin(F);
        if (p > 2 && p < 32 && Math.abs(l) < 0.7 && a * Math.sin(m.yaw) + b * Math.cos(m.yaw) < 0 && this.r() < 0.3) {
          m.sh = (m.seed < 0.5 ? 1 : -1) * 1.1;
          m.shT = 0.9;
        }
      }
    const T = q && q.o === 'hunt' ? q.t : null,
      R = REACH[m.kind]!,
      vs = Math.sin(m.yaw),
      vc = Math.cos(m.yaw);
    let b: Soldier | null = null,
      bf: Fighter | null = null,
      k = 1e9;
    if (m.kind === Kind.Gun) {
      this.mark(m);
      return;
    }
    if (m.kind === Kind.None) {
      m.foe = null;
      m.ft = null;
      return;
    }
    for (const o of this.line[1 - m.side]!.men) {
      if (!standing(o) || o.mode === 'watch') continue;
      const dx = o.x - m.x,
        dz = o.z - m.z,
        d = Math.hypot(dx, dz);
      if (d > 7.5 || (T && d > 2.5)) continue;
      const far = Math.hypot(o.x - home.x, o.z - home.z);
      if (far > R + 2.4 && d > 2.2) continue;
      if (d > 2.4 && dx * vs + dz * vc < d * SIGHT) continue;
      const v =
        d +
        o.eng * 0.5 -
        this.soft(o, m) * 1.2 -
        (o === m.foe ? 0.6 : 0) +
        Math.max(0, far - R - 0.5) +
        (o.mode === 'flee' ? 1.6 : 0) +
        (d > 0.9 && this.barred(m, o.x, o.z) ? 2.2 : 0);
      if (v < k) {
        k = v;
        b = o;
      }
    }
    for (const f of this.fighters) {
      if (f.side === m.side || !f.alive || f.duel) continue;
      const d = Math.hypot(f.x - m.x, f.z - m.z);
      if (q && (f.x - m.x) * vs + (f.z - m.z) * vc > d * SIGHT) {
        if (d < 11) q.alert = Math.max(q.alert, 2.5);
      } else if (q && q.alert <= 0 && d > 1.9) continue;
      if (d > (f === T ? 40 : this.guard(m) ? 11 : 5.6)) continue;
      let n = 0;
      if (f !== T) for (const o of m.unit.men) if (o.ft === f && o !== m) n++;
      if (n > 5) continue;
      const v = d * 0.8 + n * (f.human ? 1.3 : 0.9) - (this.eye.open(f) ? 1.2 : 0) - (f === T ? 9 : 0) - (f === m.ft ? 0.9 : 0);
      if (v < k) {
        k = v;
        bf = f;
        b = null;
      }
    }
    m.foe = b;
    m.ft = bf;
    const e = bf ?? b;
    if (e && Math.hypot(e.x - m.x, e.z - m.z) < R + 1.7) {
      const s = this.barred(m, e.x, e.z);
      if (s) {
        m.sh = s * 0.8;
        m.shT = 0.9;
      }
    }
    // 前に味方がいる間は槍を立て、開けたら寝かせる
    let up = false;
    const w = m.up ? 0.5 : 0.36,
      L = REACH[Kind.Yari]! + 0.15;
    for (const o of m.unit.men) {
      if (o === m || !standing(o)) continue;
      const x = o.x + o.ux * 0.25 - m.x,
        z = o.z + o.uz * 0.25 - m.z,
        f = x * vs + z * vc;
      if (f > 0.2 && f < L && Math.abs(x * vc - z * vs) < w) {
        up = true;
        break;
      }
    }
    if (!up)
      for (const f of this.fighters) {
        if (f.side !== m.side || !f.alive) continue;
        const x = f.x - m.x,
          z = f.z - m.z,
          p = x * vs + z * vc;
        if (p > 0.2 && p < L && Math.abs(x * vc - z * vs) < w + 0.12) {
          up = true;
          break;
        }
      }
    m.up = up && m.kind !== Kind.Sword;
  }
  /** 鉄砲の的を選ぶ。弾の広がりの中に味方がいる相手は撃たない */
  private mark(m: Soldier): void {
    let b: Soldier | null = null,
      bf: Fighter | null = null,
      k = 1e9;
    for (const o of this.line[1 - m.side]!.men) {
      if (!able(o) || o.mode === 'watch') continue;
      const d = Math.hypot(o.x - m.x, o.z - m.z);
      if (d > 50 || d < 1) continue;
      const v = d + (o === m.foe ? -3 : 0) + ((m.id * 7 + o.id * 13) % 9);
      if (v < k && !this.masked(m, o)) {
        k = v;
        b = o;
      }
    }
    for (const f of this.fighters) {
      if (f.side === m.side || !f.alive || f.duel || (this.shotT.get(f.id) ?? 0) > 0 || this.spare.has(f.id)) continue;
      const d = Math.hypot(f.x - m.x, f.z - m.z);
      if (d > 40) continue;
      const v = d * 0.9 - 5;
      if (v < k && !this.masked(m, f)) {
        k = v;
        bf = f;
        b = null;
      }
    }
    m.foe = b;
    m.ft = bf;
  }
  /** 兵を倒す。dx,dz は押される向き */
  kill(m: Soldier, dx: number, dz: number, by: Fighter | null, push = 1.6): void {
    if (!standing(m)) return;
    const face = Math.sin(m.yaw) * dx + Math.cos(m.yaw) * dz;
    m.mode = 'dead';
    m.t = 0;
    m.vx = dx * push;
    m.vz = dz * push;
    this.play(m, face < 0.1 ? 'dieBack' : 'die', 0);
    const o = m.foe,
      Q = this.squadOf(m);
    m.foe = null;
    m.ft = null;
    if (o && o.foe === m) o.foe = null;
    if (by && Q) {
      Q.alert = 4;
      this.feats.set(by.id, Math.min(8, (this.feats.get(by.id) ?? 0) + 1));
    }
    if (by) {
      if (by.side === m.side) by.rec.slips++;
      else by.rec.kills++;
    }
    if (m.unit.local) {
      if (this.debt && !by?.human) this.debt[m.side] = Math.max(-6, this.debt[m.side]! - 1);
      this.onFell(m, by);
    }
  }
  stagger(m: Soldier, dx: number, dz: number, v: number, dur = 0.5): void {
    if (!standing(m) || m.mode === 'flee') return;
    m.mode = 'stun';
    m.t = 0.5 - dur;
    m.vx = dx * v;
    m.vz = dz * v;
    m.clip = 'stand';
    this.play(m, 'reel', 0);
  }
  /** 刃の通り道にいる兵を、触れる順に返す。敵も味方も含む */
  along(p: Path, x: number, z: number, face: number): Soldier[] {
    const L: { m: Soldier; k: number }[] = [];
    for (const u of this.line)
      for (const m of u.men) {
        if (!standing(m)) continue;
        const k = meets(p, x, z, face, m.x, m.z);
        if (k >= 0) L.push({ m, k });
      }
    return L.sort((a, b) => a.k - b.k).map(q => q.m);
  }
  /** 斬りつけられた敵の兵の応じ方。見えていて構えがあれば柄で受ける。突きに入った者、よそ見の者、背を向けた者は受けられない。read は同じ太刀筋を続けた回数で、続けるほど読まれる */
  answer(m: Soldier, by: Fighter, heavy: boolean, sure: boolean, read = 0): CutHit['how'] {
    if (
      sure ||
      m.kind === Kind.Gun ||
      m.kind === Kind.None ||
      !(m.mode === 'fight' || m.mode === 'form' || m.mode === 'watch' || (m.mode === 'stab' && m.ph < 0.12))
    )
      return 'cut';
    const a = by.x - m.x,
      b = by.z - m.z,
      d = Math.hypot(a, b) || 1;
    if ((a * Math.sin(m.yaw) + b * Math.cos(m.yaw)) / d < 0.3) return 'cut';
    return this.r() < 0.56 + m.seed * 0.14 + Math.min(read, 3) * 0.1 - (m.up ? 0.2 : 0) - (m.ft === by ? 0 : 0.2) - (heavy ? 0.12 : 0)
      ? heavy
        ? 'reel'
        : 'parry'
      : 'cut';
  }
  /** 味方の刃が当たった兵。とっさに手を緩めるので、浅手で済むことが多い */
  graze(heavy: boolean): CutHit['how'] {
    return this.r() < (heavy ? 0.6 : 0.32) ? 'cut' : 'reel';
  }
  cut(L: readonly CutHit[], dx: number, dz: number, by: Fighter | null, power: number): void {
    for (const { m, how } of L) {
      if (by && m.side === by.side && how !== 'cut') by.rec.slips++;
      if (how === 'cut') {
        this.kill(m, dx, dz, by, power);
        continue;
      }
      if (how === 'reel') {
        this.stagger(m, dx, dz, 2.2, 0.6);
        if (!by || m.side !== by.side) this.play(m, SET[m.kind]!.parry, 0.2);
        continue;
      }
      m.x += dx * 0.12;
      m.z += dz * 0.12;
      this.play(m, SET[m.kind]!.parry, 0.22);
      m.keen = 0.8;
      m.cool = Math.min(m.cool, this.r.r(0.12, 0.4));
      if (by) {
        m.ft = by;
        m.foe = null;
      }
    }
  }
  /** 弾や突きが最初に触れる体。敵も味方も区別しない */
  private first(m: Soldier, p: Path, face: number): { s: Soldier | null; f: Fighter | null } | null {
    let b = 2,
      s: Soldier | null = null,
      f: Fighter | null = null;
    for (const u of this.line)
      for (const o of u.men) {
        if (o === m || !standing(o)) continue;
        const k = meets(p, m.x, m.z, face, o.x, o.z);
        if (k >= 0 && k < b) {
          b = k;
          s = o;
        }
      }
    for (const g of this.fighters) {
      if (!g.alive) continue;
      const k = meets(p, m.x, m.z, face, g.x, g.z, 0.05);
      if (k >= 0 && k < b) {
        b = k;
        f = g;
        s = null;
      }
    }
    return b < 2 ? { s, f } : null;
  }
  /** 通り道にいる、by の味方の数。lead 秒後の位置で見る（武将が、振る前に確かめる） */
  mates(p: Path, by: Fighter, face: number, lead = 0.2): number {
    let n = 0;
    for (const m of this.line[by.side]!.men)
      if (standing(m) && meets(p, by.x, by.z, face, m.x + m.ux * lead, m.z + m.uz * lead, 0.06) >= 0) n++;
    for (const f of this.fighters) if (f !== by && f.side === by.side && f.alive && meets(p, by.x, by.z, face, f.x, f.z, 0.1) >= 0) n++;
    return n;
  }
  /** 狙いの補正：正面に近い敵の兵 */
  nearest(x: number, z: number, dx: number, dz: number, r: number, cos: number, side: Side): Soldier | null {
    let b: Soldier | null = null,
      s = 1e9;
    for (const m of this.line[1 - side]!.men) {
      if (!standing(m)) continue;
      const a = m.x - x,
        c = m.z - z,
        d = Math.hypot(a, c);
      if (d > r) continue;
      const k = (a * dx + c * dz) / Math.max(d, 0.1);
      if (k < cos) continue;
      const q = d * (1.8 - k) * (m.mode === 'stab' ? 0.7 : m.mode === 'watch' || m.mode === 'flee' ? 1.9 : 1);
      if (q < s) {
        s = q;
        b = m;
      }
    }
    return b;
  }
  /** 奪える・拾える得物 */
  loot(x: number, z: number, dx: number, dz: number, side: Side): Loot | null {
    const arm = (m: Soldier): Arm | null => (m.kind === Kind.Yari ? 'yari' : m.kind === Kind.Gun ? 'teppo' : null);
    let b: Loot | null = null,
      s = 1e9;
    for (const u of this.line)
      for (const m of u.men) {
        const w = arm(m);
        if (!w || m.mode === 'hidden') continue;
        const a = m.x - x,
          c = m.z - z,
          d = Math.hypot(a, c);
        if (d > 2.5) continue;
        const k = (a * dx + c * dz) / Math.max(d, 0.1);
        if (m.mode === 'dead') {
          if (d < 1.9 && d + 2 < s) {
            s = d + 2;
            b = { m, how: '拾う', arm: w };
          }
        } else if (u.side !== side && (m.mode === 'stun' || m.kind === Kind.Gun) && k > 0.3 && d < s) {
          s = d;
          b = { m, how: '奪う', arm: w };
        }
      }
    return b;
  }
  /** 得物を取り上げる。生きていれば逃げ出す */
  disarm(m: Soldier, dx: number, dz: number): void {
    m.kind = Kind.None;
    if (m.mode !== 'dead') {
      this.stagger(m, dx, dz, 3.4, 0.7);
      m.hp = 0;
    }
  }

  private inRing(m: Soldier): Ring | null {
    for (const r of this.rings) if (Math.hypot(m.x - r.x, m.z - r.z) < r.r + WATCH) return r;
    return null;
  }
  /** 鉄砲足軽：寄ってきた敵から、味方の列の後ろへ下がる。逃げ切れなければ鉄砲を背負い、刀を抜く */
  private retreat(m: Soldier, c: { x: number; z: number }, o: Want, B: Battle): boolean {
    const x = m.x - c.x,
      z = m.z - c.z,
      d = Math.hypot(x, z) || 1;
    if (d > 5.6) {
      m.shyT = 0;
      return false;
    }
    const s = m.side ? 1 : -1,
      back = ((m.x - B.x) * B.ax + (m.z - B.z) * B.az) * s;
    if ((m.shyT += d < 4.2 ? 0.017 : 0.008) > 1.9 || back > 26) {
      m.kind = Kind.Sword;
      m.mode = 'fight';
      m.t = 0;
      m.cool = 0.3;
      m.busy = 0;
      m.shyT = 0;
      return true;
    }
    o.still = false;
    o.keep = true;
    o.x = m.x + (x / d + B.ax * s * 0.9) * 2;
    o.z = m.z + (z / d + B.az * s * 0.9) * 2;
    o.max = d < 2.6 ? 3.6 : 2.5;
    o.face = Math.atan2(-x, -z);
    o.turn = 7;
    o.idle = 'gStand';
    return true;
  }
  /** 射線の上に味方がいるか。弾の広がりと、的を外れた先まで見る */
  private masked(m: Soldier, e: Spot, x = m.x, z = m.z): boolean {
    const dx = e.x - x,
      dz = e.z - z,
      l = Math.hypot(dx, dz) || 1,
      bad = (o: Spot, w: number) => {
        const a = o.x - x,
          b = o.z - z,
          u = (a * dx + b * dz) / l;
        return u > 0.5 && u < l + 3 && Math.abs(a * dz - b * dx) / l < w + Math.min(u, l) * 0.026;
      };
    for (const k of m.unit.men) if (k !== m && standing(k) && bad(k, 0.34)) return true;
    for (const f of this.fighters) if (f.side === m.side && f.alive && bad(f, 0.42)) return true;
    return false;
  }
  /** 鉄砲足軽の立ち位置。組と組の間、列の端、列の後ろの候補に点を付け、射線が開けて敵から離れた所を選ぶ */
  private nest(m: Soldier, B: Battle): void {
    m.pT = this.r.r(2.4, 4.2);
    const s = m.side ? -1 : 1,
      u0 = (m.z - B.z) * B.ax - (m.x - B.x) * B.az,
      P = this.mean[m.side]!,
      foes = this.line[1 - m.side]!.men.filter(able),
      T: Spot[] = foes.filter((_, i) => (i + m.id) % 5 === 0);
    for (const f of this.fighters) if (f.side !== m.side && f.alive && !f.duel) T.push(f);
    let best = -1e9;
    m.px = m.x;
    m.pz = m.z;
    for (const l of [0, 1.3, -1.3, 2.6, -2.6, 4.2, -4.2, 6.5, -6.5, 9.5, -9.5, 13, -13])
      for (const d of [0.6, 2.6, 5.4]) {
        const u = u0 + l,
          p = P - d,
          x = B.x - B.az * u + B.ax * s * p,
          z = B.z + B.ax * u + B.az * s * p;
        let near = 20;
        for (const o of foes) if (o.kind !== Kind.Gun) near = Math.min(near, Math.hypot(o.x - x, o.z - z));
        if (near < 5.7) continue;
        let v = Math.min(near, 9) * 0.12 - Math.abs(l) * 0.13 - d * 0.05,
          open = 0;
        for (const t of T) if (Math.hypot(t.x - x, t.z - z) < 45 && !this.masked(m, t, x, z) && ++open > 2) break;
        v += open * 1.1;
        for (const k of m.unit.men)
          if (k !== m && able(k) && (k.kind === Kind.Gun ? Math.hypot(k.px - x, k.pz - z) : Math.hypot(k.x - x, k.z - z)) < 1.1) v -= 1.3;
        if (v > best) {
          best = v;
          m.px = x;
          m.pz = z;
        }
      }
  }
  /** 自分の周りの兵を1人分進める。戻り値は目標の位置と速さ */
  private stepLocal(m: Soldier, dt: number, o: Want): void {
    const u = m.unit,
      g = this.guard(m),
      B = !g ? this.fieldOf(m) : this.threatened(m) ? { x: u.keep!.x, z: u.keep!.z, ax: this.fx, az: this.fz } : null,
      w = SET[m.kind]!;
    m.cool -= dt;
    m.busy -= dt;
    m.step -= dt;
    m.keen -= dt;
    m.shT -= dt;
    m.dodge -= dt;
    const ring = m.mode === 'fight' || m.mode === 'form' || m.mode === 'watch' || m.mode === 'aim' ? this.inRing(m) : null;
    if (ring && B) {
      if (m.mode !== 'watch') {
        m.mode = 'watch';
        m.t = 0;
        m.foe = null;
        m.ft = null;
      }
    } else if (m.mode === 'watch') {
      m.mode = B ? 'fight' : 'form';
      m.t = 0;
    }
    switch (m.mode) {
      case 'form': {
        m.up = false;
        const s = this.slot(m);
        o.x = s[0];
        o.z = s[1];
        o.face = g ? u.keep!.dir : u.dir;
        const d = Math.hypot(s[0] - m.x, s[1] - m.z);
        o.max = u.spd > 0 && !g ? u.spd + clamp(d * 1.6, 0, 3) : clamp(d * 1.4, 0, d > 8 ? 4.4 : 2.2);
        if (B) {
          m.mode = 'fight';
          m.t = 0;
        }
        break;
      }
      case 'watch': {
        const r = ring!,
          a = m.x - r.x,
          b = m.z - r.z,
          d = Math.max(Math.hypot(a, b), 0.1),
          R = r.r + 0.3 + m.seed * 1.7;
        o.x = r.x + (a / d) * R;
        o.z = r.z + (b / d) * R;
        o.face = Math.atan2(-a, -b);
        o.max = d < R - 0.2 ? 3.6 : d > R + 1.6 ? 1.2 : 0;
        if (o.max === 0) {
          o.x = m.x;
          o.z = m.z;
        }
        o.keep = true;
        m.up = true;
        o.idle =
          m.seed < 0.22 && Math.floor(m.t * 0.22 + m.seed * 9) % 3 === 0 && m.kind !== Kind.Sword && m.kind !== Kind.Gun
            ? 'cheer'
            : w.stand;
        if (m.kind === Kind.Yari || m.kind === Kind.Torch) o.moving = 'march';
        this.room(m, o);
        break;
      }
      case 'fight':
        this.fight(m, o, B, g);
        break;
      case 'stab': {
        o.still = true;
        o.turn = 0;
        const e = m.ft ?? m.foe,
          at = m.clip === 'kCut' ? 0.5 : m.clip === 'beat' ? 0.48 : 0.45,
          R = REACH[m.kind]!;
        if (e && m.ph < 0.26) {
          o.face = Math.atan2(e.x - m.x, e.z - m.z);
          o.turn = 8;
          const d = Math.hypot(e.x - m.x, e.z - m.z),
            want = MEASURE[m.kind]!;
          if (d > want) {
            o.still = false;
            o.keep = true;
            o.x = e.x - ((e.x - m.x) / d) * want;
            o.z = e.z - ((e.z - m.z) / d) * want;
            o.max = 2.6;
          }
        }
        // 振り始めてからも、味方が入ってきたら手を止める
        if (!m.struck && m.ph > 0.14 && m.ph < at - 0.05) {
          const a = e && m.ph < 0.26 ? Math.atan2(e.x - m.x, e.z - m.z) : m.yaw,
            l = e ? Math.min(R, Math.hypot(e.x - m.x, e.z - m.z)) : R;
          if (this.barred(m, m.x + Math.sin(a) * l, m.z + Math.cos(a) * l, (at - m.ph) * 1.4)) {
            this.held++;
            m.mode = 'fight';
            m.t = 0;
            m.cool = 0.35;
            m.step = 0;
            m.busy = 0;
            this.play(m, m.up ? w.stand : w.ready);
            break;
          }
        }
        if (!m.struck && m.ph >= at) {
          m.struck = true;
          this.land(m);
        }
        if (m.mode === 'stab' && m.ph > 0.82) {
          m.mode = 'fight';
          m.t = 0;
          m.step = 0;
          m.cool = Math.max(m.cool, 0) + (m.ft ? this.r.r(1.4, 3.2) : this.r.r(1.2, 3));
        }
        break;
      }
      case 'stun': {
        o.still = true;
        o.turn = 0;
        const k = Math.exp(-6 * dt);
        m.vx *= k;
        m.vz *= k;
        m.x += m.vx * dt;
        m.z += m.vz * dt;
        if (m.t > 0.52) {
          if (m.kind === Kind.None) {
            m.mode = 'flee';
            m.t = 0;
          } else {
            m.mode = B ? 'fight' : 'form';
            m.cool = 0.6;
            m.t = 0;
          }
        }
        break;
      }
      case 'aim': {
        o.still = true;
        if (m.busy <= 0) {
          this.think(m, null, m);
          m.shy = this.closing(m, 5.2);
          if (this.battle && B && (m.pT -= 0.3) <= 0) this.nest(m, B);
        }
        if (B && m.shy && this.retreat(m, m.shy, o, B)) {
          if (m.t > 0.5 && this.volleyT[m.side]! <= 0 && !this.masked(m, m.shy)) {
            const c = m.shy,
              f = 'alive' in c ? (c as Fighter) : null;
            m.struck = false;
            this.fire(m, c, f && !f.duel && !this.spare.has(f.id) ? f : null);
          }
          break;
        }
        if (!B) {
          m.mode = 'form';
          o.act = 'gStand';
          break;
        }
        const e = m.ft ?? m.foe;
        if (this.post(m, o, e ? 2.4 : 0.7)) {
          m.t = 0;
          break;
        }
        if (!e) {
          o.act = 'gStand';
          o.face = this.battle ? Math.atan2(B.ax * (m.side ? -1 : 1), B.az * (m.side ? -1 : 1)) : m.yaw;
          m.pT -= dt * 1.5;
          m.t = 0;
          break;
        }
        o.face = Math.atan2(e.x - m.x, e.z - m.z);
        o.turn = 6;
        o.act = 'gAim';
        const T = 1.5 + m.seed * 0.9;
        if (m.ft && m.ft.human && !m.struck && m.t > T - 0.75) {
          m.struck = true;
          this.onAim(m, m.ft);
        }
        if (m.t > T && this.volleyT[m.side]! <= 0) {
          if (this.masked(m, e)) {
            m.t = 0.4;
            m.busy = 0;
            m.pT -= 0.8;
            break;
          }
          m.struck = false;
          this.fire(m, e, m.ft);
        }
        break;
      }
      case 'load': {
        o.still = true;
        if (m.busy <= 0) {
          m.busy = 0.3;
          m.shy = this.closing(m, 5.2);
          if (this.battle && B && (m.pT -= 0.3) <= 0) this.nest(m, B);
        }
        if (B && m.shy && m.t > 0.5 && this.retreat(m, m.shy, o, B)) break;
        if (!B) {
          m.mode = 'form';
          break;
        }
        if (m.t > 0.7 && this.post(m, o, 1)) break;
        o.act = m.t < 0.5 ? 'gFire' : 'gLoad';
        m.load -= dt;
        if (m.load <= 0) {
          m.mode = 'aim';
          m.t = 0;
        }
        break;
      }
      case 'flee':
        if (m.t > 0) {
          const s = this.routed === null ? (m.side ? 1 : -1) : m.side ? 1 : -1,
            k = (m.seed - 0.5) * 1.5;
          o.x = m.x + (this.fx * s - this.fz * k) * 9;
          o.z = m.z + (this.fz * s + this.fx * k) * 9;
          o.max = 4.7;
          o.moving = w.flee;
          if (m.t > 7) {
            m.mode = 'hidden';
            if (B) {
              m.kind = m.kind0;
            }
          }
        }
        break;
      case 'cheer':
        o.still = true;
        if (m.t > 0) o.act = m.kind === Kind.Yari || m.kind === Kind.Torch ? 'cheer' : w.stand;
        if (m.t > 4.2 && this.routed !== m.side && !this.done) {
          m.mode = 'form';
          m.t = 0;
        }
        break;
      case 'dead': {
        o.still = true;
        o.turn = 0;
        const k = Math.exp(-5 * dt);
        m.vx *= k;
        m.vz *= k;
        m.x += m.vx * dt;
        m.z += m.vz * dt;
        if (m.t > 17 + m.seed * 11) this.refill(m);
        break;
      }
    }
  }
  /** 鉄砲足軽が、選んだ立ち位置へ動く。着いていれば false */
  private post(m: Soldier, o: Want, tol: number): boolean {
    if (!this.battle || (!m.px && !m.pz)) return false;
    const d = Math.hypot(m.px - m.x, m.pz - m.z);
    if (d < tol) return false;
    o.still = false;
    o.x = m.px;
    o.z = m.pz;
    o.max = d > 6 ? 3.7 : 2;
    o.act = null;
    o.idle = 'gStand';
    this.room(m, o);
    return true;
  }
  /** 槍と刀の兵。列の持ち場に立ち、機を見て踏み込み、打っては戻る */
  private fight(m: Soldier, o: Want, B: Battle | null, g: boolean): void {
    if (!B) {
      m.mode = 'form';
      m.step = 0;
      return;
    }
    const w = SET[m.kind]!,
      q = g ? null : this.squadOf(m),
      st = this.st;
    if (q && (this.battle || q.o === 'hunt')) seatOf(q, m, this.eye, st);
    else {
      const s = this.slot(m);
      st.x = s[0];
      st.z = s[1];
      st.face = g ? m.unit.keep!.dir : m.unit.dir;
    }
    if (m.busy <= 0) {
      this.think(m, q, st);
      if (m.kind0 === Kind.Gun && m.kind === Kind.Sword) {
        m.shyT = this.closing(m, 8) ? 0 : m.shyT + 0.33;
        if (m.shyT > 2.5) {
          m.kind = Kind.Gun;
          m.shyT = 0;
        }
      }
    }
    if (m.kind === Kind.Gun) {
      m.mode = m.load > 0 ? 'load' : 'aim';
      m.t = 0;
      return;
    }
    // 一騎討ちの輪には入らず、輪の外で戦い続ける
    for (const r of this.rings) {
      const a = st.x - r.x,
        b = st.z - r.z,
        d = Math.max(Math.hypot(a, b), 0.1),
        R = r.r + WATCH + 0.5;
      if (d < R) {
        st.x = r.x + (a / d) * R;
        st.z = r.z + (b / d) * R;
      }
    }
    // 持ち場へ
    if (m.shT > 0) {
      st.x += Math.cos(st.face) * m.sh;
      st.z -= Math.sin(st.face) * m.sh;
    }
    const hd = Math.hypot(st.x - m.x, st.z - m.z),
      R = REACH[m.kind]!,
      want = MEASURE[m.kind]!,
      f = m.ft,
      e: Spot | null = f ?? m.foe,
      pole = m.kind === Kind.Yari || m.kind === Kind.Torch;
    o.x = st.x;
    o.z = st.z;
    o.max = hd > 7 ? 4.5 : hd > 2.6 ? 3.3 : clamp(hd * 2.4, 0.3, 1.8);
    o.face = st.face;
    o.keep = hd < 3.4 || q?.o === 'back';
    o.idle = m.up && pole ? w.stand : w.ready;
    if (m.up && pole) o.moving = hd > 5 ? 'flee' : 'march';
    if (hd < 0.1) o.still = true;
    if (e) {
      const a = m.x - e.x,
        b = m.z - e.z,
        d = Math.max(Math.hypot(a, b), 0.1),
        sx = a / d,
        sz = b / d;
      if (d < 6.5 && (hd < 3.4 || d < 3)) {
        o.face = Math.atan2(-a, -b);
        o.keep = true;
        o.turn = 8;
      }
      if (m.dodge > 0 && d < 4.8) {
        o.still = false;
        o.x = m.x + sx * 2;
        o.z = m.z + sz * 2;
        o.max = 3.7;
        o.keep = true;
        return;
      }
      const soft = f ? 0 : this.soft(m.foe!, m),
        press = !q || q.press > 0 || q.o === 'guard' || q.free > 0;
      if (
        !f &&
        m.cool <= 0 &&
        m.step <= 0 &&
        d < R + 1.4 &&
        (press ? m.front || d < R : soft >= 0.8 || m.keen > 0 || d < want) &&
        !this.barred(m, e.x, e.z)
      )
        m.step = 0.95;
      if (m.step > 0 && d < R + 2.6) {
        const x = e.x + sx * want,
          z = e.z + sz * want,
          k = Math.hypot(x - st.x, z - st.z),
          L = g ? 3.4 : q?.o === 'hunt' ? 4 : 1.9,
          c = k > L ? L / k : 1;
        o.still = false;
        o.x = st.x + (x - st.x) * c;
        o.z = st.z + (z - st.z) * c;
        o.max = f ? 3.2 : 2.7;
        o.keep = true;
        o.face = Math.atan2(-a, -b);
        o.turn = 9;
        o.moving = null;
      } else if (d < want - 0.85 && !this.crowded(m, m.x + sx * 0.8, m.z + sz * 0.8)) {
        o.still = false;
        o.x = m.x + sx;
        o.z = m.z + sz;
        o.max = 1.8;
        o.keep = true;
      }
      if (
        m.t > 0.3 &&
        m.cool <= 0 &&
        d < R + TRUNK - 0.16 &&
        (f ? m.step > 0 : m.step > 0 || d < want + 0.1) &&
        Math.abs(wrap(Math.atan2(-a, -b) - m.yaw)) < 0.34
      ) {
        if (this.barred(m, e.x, e.z)) m.step = Math.min(m.step, 0.3);
        else {
          this.lunge(m);
          return;
        }
      }
    }
    this.room(m, o);
  }
  /** 打ちかかる */
  private lunge(m: Soldier, c: CrowdClip = SET[m.kind]!.hit): void {
    this.onStabStart(m, m.ft);
    m.mode = 'stab';
    m.t = 0;
    m.struck = false;
    m.up = false;
    this.play(m, c, 0);
    m.ph = c === 'beat' ? this.r() * 0.04 : 0;
  }
  private crowded(m: Soldier, x: number, z: number): boolean {
    for (const k of m.unit.men) if (k !== m && standing(k) && Math.hypot(k.x - x, k.z - z) < 0.7) return true;
    return false;
  }
  /** 味方との間を空ける。味方の武将や武者の前には立たず、太刀の届く所を開けておく。敵とも体は重ならない */
  private room(m: Soldier, o: Want): void {
    let x = 0,
      z = 0;
    for (const k of m.unit.men) {
      if (k === m || !standing(k)) continue;
      const a = m.x - k.x,
        b = m.z - k.z,
        d = a * a + b * b;
      if (d < 0.86 && d > 1e-4) {
        const l = Math.sqrt(d),
          v = (0.93 - l) * 1.9;
        x += (a / l) * v;
        z += (b / l) * v;
      }
    }
    for (const k of this.line[1 - m.side]!.men) {
      if (!standing(k)) continue;
      const a = m.x - k.x,
        b = m.z - k.z,
        d = a * a + b * b;
      if (d < 0.8 && d > 1e-4) {
        const l = Math.sqrt(d),
          v = (0.9 - l) * 2;
        x += (a / l) * v;
        z += (b / l) * v;
      }
    }
    for (const f of this.fighters) {
      if (f.side !== m.side || !f.alive) continue;
      const a = m.x - f.x,
        b = m.z - f.z,
        d = Math.hypot(a, b);
      if (d > 3.6) continue;
      const F = this.eye.face(f),
        s = Math.sin(F),
        c = Math.cos(F),
        p = a * s + b * c,
        l = a * c - b * s;
      if (p > -0.3 && p < this.eye.reach(f) + 0.5 && Math.abs(l) < 1.35) {
        const v = (1.35 - Math.abs(l)) * 1.5 * (l >= 0 ? 1 : -1);
        x += c * v;
        z -= s * v;
      } else if (d < 1.4) {
        x += (a / d) * (1.4 - d);
        z += (b / d) * (1.4 - d);
      }
    }
    if (Math.abs(x) + Math.abs(z) > 0.02) {
      if (o.still) {
        o.x = m.x;
        o.z = m.z;
        o.still = false;
        o.max = 0;
      }
      o.x += x;
      o.z += z;
      o.max = Math.max(o.max, Math.min(2.4, Math.hypot(x, z) * 2.4));
    }
  }
  /** 勝敗が決まった後は列に戻らない */
  done = false;
  /** 倒れた兵の代わりに、後詰めが霧の中から加わる */
  private refill(m: Soldier): void {
    const B = this.battle,
      s = m.side ? 1 : -1;
    m.kind = m.kind0;
    m.hp = 1;
    m.foe = m.ft = null;
    if (this.done || this.routed === m.side || this.pool[m.side]! <= 0) {
      m.mode = 'hidden';
      m.t = 0;
      return;
    }
    this.pool[m.side]!--;
    m.t = 0;
    m.mix = 1;
    if (B && !this.guard(m)) {
      const l = this.r.r(-13, 13),
        d = this.r.r(25, 33);
      m.x = B.x + B.ax * s * d - B.az * l;
      m.z = B.z + B.az * s * d + B.ax * l;
      m.yaw = Math.atan2(-B.ax * s, -B.az * s);
      m.mode = 'fight';
      m.clip = SET[m.kind]!.run;
      m.load = 0;
    } else {
      const a = this.slot(m),
        k = this.guard(m) ? m.unit.keep! : m.unit;
      m.x = a[0] - Math.sin(k.dir) * 14;
      m.z = a[1] - Math.cos(k.dir) * 14;
      m.yaw = k.dir;
      m.mode = 'form';
      m.clip = SET[m.kind]!.walk;
    }
  }
  /** 兵の一太刀。切先の通り道で最初に触れた体に当たる。相手が動いていれば空を切り、味方が入っていれば味方に当たる */
  private land(m: Soldier): void {
    const h = this.first(m, m.kind === Kind.Sword ? arc(REACH[m.kind]! + 0.06, 1, 0.9) : lane(REACH[m.kind]! + 0.06, 0.06), m.yaw);
    if (!h) return;
    if (h.f) {
      if (!h.f.duel) this.onStab(m, h.f, this.hunters(h.f, 4));
      return;
    }
    const o = h.s!,
      x = o.x - m.x,
      z = o.z - m.z,
      l = Math.hypot(x, z) || 1,
      dx = x / l,
      dz = z / l,
      beat = m.clip === 'beat';
    if (o.side === m.side) {
      this.slips++;
      if (this.r() < 0.25) this.kill(o, dx, dz, null, 1);
      else this.stagger(o, dx, dz, 1.6, 0.5);
      return;
    }
    const face = -(Math.sin(o.yaw) * dx + Math.cos(o.yaw) * dz),
      D = this.debt,
      ready = (o.mode === 'fight' || o.mode === 'form' || o.mode === 'watch') && face > 0.25 && o.kind !== Kind.Gun && o.kind !== Kind.None,
      p = ready ? (o.foe === m ? 0.76 : 0.52) - (o.up ? 0.2 : 0) + (o.seed - 0.5) * 0.16 : 0;
    if (this.r() < p && !(D && D[o.side]! >= 3)) {
      this.play(o, SET[o.kind]!.parry, 0.15);
      this.onClash((m.x + o.x) / 2, m.y + 1.25 + this.r() * 0.3, (m.z + o.z) / 2);
      if (beat && this.r() < 0.28) this.stagger(o, dx, dz, 1.2, 0.3);
      else {
        o.keen = 0.9;
        if (o.cool > 0.3) o.cool = this.r.r(0.1, 0.7);
      }
      return;
    }
    if (D && face < 0) D[o.side]! += 0.4;
    if (D ? D[o.side]! >= 1 : this.r() < (beat ? LETHAL * 0.6 : LETHAL)) this.kill(o, dx, dz, null, 1.2);
    else this.stagger(o, dx, dz, beat ? 1.2 : 1.7, beat ? 0.6 : 0.5);
  }
  /** 撃つ。弾は狙いからわずかにぶれて飛び、最初に触れた体に当たる */
  private fire(m: Soldier, e: Spot, f: Fighter | null): void {
    m.mode = 'load';
    m.t = 0;
    m.load = this.r.r(15, 21);
    m.pT = Math.min(m.pT, 1);
    this.volleyT[m.side] = this.r.r(0.07, 0.32);
    this.play(m, 'gFire', 0);
    if (f) this.shotT.set(f.id, this.r.r(f.human ? 13 : 9, 24));
    const a = Math.atan2(e.x - m.x, e.z - m.z) + (this.r() + this.r() + this.r() - 1.5) * 2 * WOBBLE,
      h = this.first(m, lane(60, 0.02, 0.6), a),
      dx = Math.sin(a),
      dz = Math.cos(a),
      o = h?.s ?? h?.f,
      d = o ? Math.hypot(o.x - m.x, o.z - m.z) : 40,
      hit = h?.f && !h.f.duel && !this.spare.has(h.f.id) && this.r() < 0.72 ? h.f : null;
    this.onFire(m, m.x + dx * d, m.z + dz * d, hit);
    const s = h?.s;
    if (!s) return;
    if (s.side === m.side) {
      this.slips++;
      if (this.r() < 0.4) this.kill(s, dx, dz, null, 1.2);
      else this.stagger(s, dx, dz, 1.4, 0.6);
    } else if (!this.debt || this.debt[s.side]! > 0.4) this.kill(s, dx, dz, null, 1.4);
    else this.stagger(s, dx, dz, 1, 0.5);
  }

  // ---- 通信 ----  1人7バイト：x,z（1cm刻み）, 向き, 動き＋得物, 様子＋位相
  pack(cx: number, cz: number): Uint8Array {
    const n = this.size * 2,
      b = new Uint8Array(n * 7),
      v = new DataView(b.buffer);
    let o = 0;
    for (const u of this.line)
      for (const m of u.men) {
        v.setInt16(o, m.mode === 'hidden' ? -32768 : clamp(Math.round((m.x - cx) * 100), -32767, 32767));
        v.setInt16(o + 2, clamp(Math.round((m.z - cz) * 100), -32767, 32767));
        b[o + 4] = Math.round((m.yaw / Math.PI) * 128) & 255;
        b[o + 5] = CLIPS_N.indexOf(m.clip as (typeof CLIPS_N)[number]) | ((m.kind === Kind.None ? 4 : m.kind) << 5);
        b[o + 6] = MODES.indexOf(m.mode) | (Math.min(15, Math.floor(m.ph * 16)) << 4);
        o += 7;
      }
    return b;
  }
  unpack(b: Uint8Array, cx: number, cz: number): void {
    if (b.length !== this.size * 14) return;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let o = 0;
    for (const u of this.line)
      for (const m of u.men) {
        const x = v.getInt16(o),
          md = MODES[b[o + 6]! & 15]!;
        if (x === -32768) {
          m.mode = 'hidden';
          o += 7;
          continue;
        }
        const X = cx + x / 100,
          Z = cz + v.getInt16(o + 2) / 100,
          kd = b[o + 5]! >> 5,
          c = CLIPS_N[b[o + 5]! & 31] ?? 'stand';
        m.nx = X;
        m.nz = Z;
        m.nyaw = (((b[o + 4]! << 24) >> 24) / 128) * Math.PI;
        m.kind = kd === 4 ? Kind.None : (kd as Kind);
        if (m.mode === 'hidden' || Math.hypot(X - m.x, Z - m.z) > 6) {
          m.x = X;
          m.z = Z;
          m.yaw = m.nyaw;
        }
        if (md !== m.mode && !(m.mode === 'stab' && m.ft && !m.struck) && !(m.mode === 'dead' && m.t < 0.8)) {
          const fell = md === 'dead' && m.mode !== 'hidden';
          m.mode = md;
          m.t = 0;
          if (fell) {
            m.vx = m.vz = 0;
            this.onFell(m, null);
          }
        }
        if (c !== m.clip && !(m.mode === 'stab' && m.ft)) this.play(m, c, (b[o + 6]! >> 4) / 16);
        o += 7;
      }
  }
  byId(id: number): Soldier | undefined {
    return this.men[id];
  }
  /** 通信先：届いた一突きを手元で始める */
  beginStab(m: Soldier, f: Fighter): void {
    this.onStabStart(m, f);
    m.mode = 'stab';
    m.ft = f;
    m.t = 0;
    m.struck = false;
    m.clip = 'stand';
    this.play(m, SET[m.kind]!.hit, 0);
    m.ph = 0;
  }
  private stepPuppet(m: Soldier, dt: number, o: Want): void {
    o.still = true;
    o.turn = 0;
    const k = 1 - Math.exp(-9 * dt),
      x = m.x,
      z = m.z;
    m.x += (m.nx - m.x) * k;
    m.z += (m.nz - m.z) * k;
    m.yaw = dampAng(m.yaw, m.nyaw, 12, dt);
    m.spd = lerp(m.spd, Math.hypot(m.x - x, m.z - z) / Math.max(dt, 0.001), 0.2);
    if (m.mode === 'stab' && m.ft && !m.struck && m.ph >= (m.clip === 'kCut' ? 0.5 : 0.45)) {
      m.struck = true;
      const f = m.ft;
      if (f.alive && Math.hypot(f.x - m.x, f.z - m.z) < 3) this.onStab(m, f, 1);
      m.ft = null;
    }
  }

  private stepParade(dt: number): void {
    const p = this.parade!;
    p.t += dt * 1.38;
    const E = this.men.filter(m => m.side === p.side),
      rows = Math.ceil(E.length / 3),
      L = rows * 1.45;
    E.forEach((m, i) => {
      const a = ((((((i / 3) | 0) * 1.45 + p.t) % L) + L) % L) - L / 2,
        b = ((i % 3) - 1) * 1.25 + clamp(m.ox, -0.2, 0.2);
      m.mode = 'form';
      m.x = p.x + p.dx * (a + clamp(m.oz, -0.25, 0.25)) - p.dz * b;
      m.z = p.z + p.dz * (a + clamp(m.oz, -0.25, 0.25)) + p.dx * b;
      m.yaw = Math.atan2(p.dx, p.dz);
      m.spd = 1.38;
      const c = m.kind0 === Kind.Gun ? 'gWalk' : m.kind0 === Kind.Sword ? 'kWalk' : 'march';
      if (m.clip !== c) {
        m.clip = c;
        m.mix = 1;
      }
    });
  }

  update(dt: number, cam: THREE.Vector3): void {
    this.clock += dt;
    if (this.parade) this.stepParade(dt);
    for (const f of this.fronts) this.stepFront(f, dt);
    for (const a of this.alert) if (a) a.t -= dt;
    for (const M of [this.tok, this.shotT]) for (const [k, v] of M) M.set(k, v - dt);
    this.volleyT[0] -= dt;
    this.volleyT[1] -= dt;
    if (!this.puppet) this.command(dt);
    this.engT -= dt;
    if (this.engT <= 0) {
      this.engT = 0.2;
      for (const u of this.line) for (const m of u.men) m.eng = 0;
      for (const u of this.line) for (const m of u.men) if (m.foe && (m.mode === 'fight' || m.mode === 'stab')) m.foe.eng++;
    }
    const M0 = this.mesh.instanceMatrix.array as Float32Array,
      A0 = this.aAnim.array as Float32Array,
      K0 = this.aKind.array as Float32Array,
      M1 = this.near.instanceMatrix.array as Float32Array,
      A1 = this.nAnim.array as Float32Array,
      K1 = this.nKind.array as Float32Array,
      cap = this.nAnim.count;
    this.torches.length = 0;
    let n0 = 0,
      n1 = 0,
      over = false;
    const o = this.want;
    for (const m of this.men) {
      if (m.mode === 'hidden') {
        if (m.unit.local && !this.puppet && this.pool[m.side]! > 0 && (m.t += dt) > 1.5) {
          m.t = 0;
          this.refill(m);
        }
        if (m.mode === 'hidden') continue;
      }
      const u = m.unit,
        par = this.parade && m.side === this.parade.side;
      m.t += dt;
      o.x = m.x;
      o.z = m.z;
      o.face = m.yaw;
      o.max = 0;
      o.turn = 6;
      o.still = false;
      o.keep = false;
      o.moving = o.idle = o.act = null;
      const w = SET[m.kind]!;
      if (par) {
        /* 行軍の列は stepParade が動かす */
      } else if (u.local) {
        if (this.puppet) this.stepPuppet(m, dt, o);
        else this.stepLocal(m, dt, o);
        if ((m.mode as Mode) === 'hidden') continue;
      } else if (m.mode === 'form') {
        const s = this.slot(m);
        o.x = s[0];
        o.z = s[1];
        o.face = u.dir;
        const d = Math.hypot(o.x - m.x, o.z - m.z);
        o.max = u.spd > 0 ? u.spd + clamp(d * 1.6, 0, 3) : clamp(d * 1.4, 0, d > 8 ? 4.4 : 2.2);
      } else if (m.mode === 'pair') {
        const gap = this.stand(this.fronts[u.idx]!, m),
          st = this.st,
          d = Math.hypot(st.x - m.x, st.z - m.z),
          pole = m.kind === Kind.Yari || m.kind === Kind.Torch;
        o.x = st.x;
        o.z = st.z;
        o.max = d > 3 ? 3.6 : 1.5;
        o.turn = 7;
        o.keep = d < 3;
        o.face = m.foe ? Math.atan2(m.foe.x - m.x, m.foe.z - m.z) : st.face;
        if (m.k && pole) {
          o.idle = 'stand';
          o.moving = d > 3 ? 'flee' : 'march';
        } else if (m.k || !m.foe) {
          o.idle = w.ready;
          if (!m.k && m.t > 6 && this.r() < dt * 0.4) {
            m.mode = 'cheer';
            m.t = 0;
          }
        } else if (d < 0.7 && gap < 3.08) {
          o.still = m.spd < 0.2 && d < 0.2;
          if (m.clip !== w.hit && m.clip !== w.parry && m.clip !== 'beat') this.play(m, this.r() < 0.5 ? w.hit : w.parry, 0);
          o.act = m.clip;
        } else o.idle = w.ready;
      } else if (m.mode === 'flee') {
        if (m.t > 0) {
          const s = u.side ? 1 : -1,
            fr = this.fronts[u.idx]!;
          o.x = fr.cx + fr.ax * MUSTER * s + (m.seed - 0.5) * 16;
          o.z = fr.cz + fr.az * MUSTER * s + (((m.seed * 7) % 1) - 0.5) * 16;
          o.max = 4.7 * m.rate;
          o.moving = w.flee;
        }
      } else if (m.mode === 'cheer') {
        if (m.t > 0) this.play(m, m.kind === Kind.Yari || m.kind === Kind.Torch ? 'cheer' : w.stand);
      } else if (m.mode === 'dead' && m.t > 8 + m.seed * 4) {
        const s = this.slot(m);
        m.x = s[0] - Math.sin(u.dir) * 9;
        m.z = s[1] - Math.cos(u.dir) * 9;
        m.mode = 'form';
        m.t = 0;
        m.yaw = u.dir;
        m.clip = 'stand';
        m.mix = 1;
      }
      let back = false;
      if (m.mode !== 'dead' && !par && !(this.puppet && u.local)) {
        const dx = o.x - m.x,
          dz = o.z - m.z,
          d = Math.hypot(dx, dz);
        back = dx * Math.sin(m.yaw) + dz * Math.cos(m.yaw) < -0.3 * d;
        const v = !o.still && d > 0.05 ? Math.min(o.max * m.rate, d / Math.max(dt, 0.001)) : 0;
        m.spd = lerp(m.spd, v, 1 - Math.exp(-7 * dt));
        if (!o.still && d > 0.01 && m.spd > 0.02) {
          const st = Math.min(m.spd * dt, d);
          m.x += (dx / d) * st;
          m.z += (dz / d) * st;
        }
        if (u.local)
          for (const h of this.fighters) {
            if (!h.alive) continue;
            const hx = m.x - h.x,
              hz = m.z - h.z,
              hd = Math.hypot(hx, hz),
              hr = m.side === h.side ? 1.0 : 1.2;
            if (hd < hr && hd > 0.01) {
              m.x = h.x + (hx / hd) * hr;
              m.z = h.z + (hz / hd) * hr;
            }
          } // 名のある者とは重ならない
        const run = m.spd > 2.6;
        if (o.act) this.play(m, o.act);
        else if (m.mode !== 'stab' && m.mode !== 'stun') {
          if (m.spd > 0.45) {
            this.play(
              m,
              o.moving ??
                (run
                  ? w.run
                  : u.local
                    ? m.mode === 'form' && m.kind === Kind.Yari
                      ? 'march'
                      : w.walk
                    : u.clip === 'advance' || m.mode === 'pair'
                      ? w.walk
                      : m.kind === Kind.Yari || m.kind === Kind.Torch
                        ? 'march'
                        : w.walk)
            );
            if (d > 0.35 && !o.keep) o.face = m.mode === 'pair' && m.foe && !run ? o.face : Math.atan2(dx, dz);
          } else if (o.idle) this.play(m, o.idle);
          else if (m.mode === 'form') this.play(m, u.clip === 'march' || u.clip === 'stand' ? w.stand : w.ready);
        }
        if (o.turn > 0) m.yaw = dampAng(m.yaw, o.face, o.turn, dt);
      }
      if (u.local && dt > 0) {
        const vx = (m.x - m.lx) / dt,
          vz = (m.z - m.lz) / dt;
        if (Math.abs(vx) + Math.abs(vz) > 14) m.ux = m.uz = 0;
        else {
          m.ux += (vx - m.ux) * 0.2;
          m.uz += (vz - m.uz) * 0.2;
        }
        m.lx = m.x;
        m.lz = m.z;
      }
      // 進む速さに足運びを合わせる
      const b = this.bake.row[m.clip];
      let rate = FPS / b.n;
      const c = m.clip;
      if (c === 'march' || c === 'advance' || c === 'kWalk' || c === 'gWalk') rate = clamp(m.spd, 0.5, 2.4) / PACE;
      else if (c === 'charge' || c === 'flee' || c === 'kRun' || c === 'gRun' || c === 'nRun') rate = clamp(m.spd, 2.4, 5) / RUN;
      else if (b.loop) rate *= m.rate;
      if (m.mode === 'stab') rate = c === 'kCut' ? 0.74 : 0.69;
      if (back && m.spd > 0.3 && m.mode !== 'stab') rate = -rate;
      const p0 = m.ph;
      m.ph += dt * rate;
      if (m.ph < 0) m.ph = b.loop ? m.ph + 1 : 0;
      if (b.loop) {
        if (m.ph >= 1) {
          m.ph -= 1;
          if (m.mode !== 'stab') m.struck = false;
          if (m.mode === 'pair' && m.foe && !m.k) {
            const p = m.kind === Kind.Yari ? 'beat' : w.hit,
              z = this.r();
            this.play(m, z < 0.32 ? p : z < 0.64 ? w.hit : z < 0.84 ? w.parry : w.ready, 0);
            if (m.t > 2.5 && this.r() < 0.07) this.kill(m, 0, 0, null, 0);
          }
        }
      } else m.ph = Math.min(m.ph, 1);
      if (m.mode === 'pair' && m.foe && !m.struck && (c === w.hit || c === 'beat') && p0 < 0.46 && m.ph >= 0.46) {
        m.struck = true;
        if (this.r() < 0.55) this.onClash((m.x + m.foe.x) / 2, m.y + 1.25 + this.r() * 0.3, (m.z + m.foe.z) / 2);
      }
      m.mix = Math.min(1, m.mix + dt * (m.mode === 'stab' || m.mode === 'stun' || m.mode === 'dead' ? 11 : 6));
      if (this.limit < 1 && !u.local && (m.id * 0.618) % 1 > this.limit) continue;
      // 近い兵ほど詳しい形へ
      const y = (m.y = this.world.h(m.x, m.z)),
        cd = Math.hypot(m.x - cam.x, m.z - cam.z),
        want = cd < this.nearR,
        close = want && n1 < cap;
      if (want && !close) over = true;
      const M = close ? M1 : M0,
        A = close ? A1 : A0,
        K = close ? K1 : K0,
        id = close ? n1++ : n0++,
        i = id * 16,
        j = id * 4,
        s = m.scale,
        co = Math.cos(m.yaw) * s,
        n = Math.sin(m.yaw) * s,
        dl = u.local ? 16 + m.seed * 11 : 6.5 + m.seed * 4,
        sink = m.mode === 'dead' ? smooth(dl, dl + 1, m.t) * 0.5 : 0;
      M[i] = co;
      M[i + 1] = 0;
      M[i + 2] = -n;
      M[i + 3] = 0;
      M[i + 4] = 0;
      M[i + 5] = s;
      M[i + 6] = 0;
      M[i + 7] = 0;
      M[i + 8] = n;
      M[i + 9] = 0;
      M[i + 10] = co;
      M[i + 11] = 0;
      M[i + 12] = m.x;
      M[i + 13] = y - sink;
      M[i + 14] = m.z;
      M[i + 15] = 1;
      const q = b.loop ? m.ph * b.n : m.ph * (b.n - 1),
        q0 = Math.floor(q),
        r1 = b.start + (b.loop ? q0 % b.n : Math.min(q0, b.n - 1)),
        r2 = b.start + (b.loop ? (q0 + 1) % b.n : Math.min(q0 + 1, b.n - 1));
      if (m.mix < 1) {
        A[j] = m.r0;
        A[j + 1] = r1;
        A[j + 2] = m.mix * m.mix * (3 - 2 * m.mix);
      } else {
        A[j] = r1;
        A[j + 1] = r2;
        A[j + 2] = q - q0;
      }
      A[j + 3] = m.side ? LOOK_ID.west : LOOK_ID.east;
      K[j] = m.kind;
      K[j + 1] = m.seed;
      K[j + 2] = m.side;
      K[j + 3] = m.spd;
      if (m.kind === Kind.Torch && m.mode !== 'dead')
        this.torches.push({
          x: m.x - Math.cos(m.yaw) * 0.25 + Math.sin(m.yaw) * 0.22,
          y: y + 1.72 * s,
          z: m.z + Math.sin(m.yaw) * 0.25 + Math.cos(m.yaw) * 0.22,
          seed: m.seed
        });
    }
    this.collideMen();
    this.nearR = clamp(this.nearR * (over ? 0.95 : 1.01), 3.2, 13);
    this.mesh.count = n0;
    this.near.count = n1;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aAnim.needsUpdate = true;
    this.aKind.needsUpdate = true;
    if (n1) {
      this.near.instanceMatrix.needsUpdate = true;
      this.nAnim.needsUpdate = true;
      this.nKind.needsUpdate = true;
    }
  }
  /** 兵同士の当たり判定。移動中（行軍・寝返りで隊が交差する時）も通り抜けない */
  private collideMen(): void {
    const cell = 1.6, grid = new Map<string, Soldier[]>();
    for (const m of this.men) {
      if (!standing(m)) continue;
      const k = `${Math.floor(m.x / cell)},${Math.floor(m.z / cell)}`;
      const L = grid.get(k); if (L) L.push(m); else grid.set(k, [m]);
    }
    for (const m of this.men) {
      if (!standing(m)) continue;
      const cx = Math.floor(m.x / cell), cz = Math.floor(m.z / cell);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const L = grid.get(`${cx + i},${cz + j}`); if (!L) continue;
        for (const o of L) {
          if (o.id <= m.id || !standing(o)) continue;
          let x = m.x - o.x, z = m.z - o.z, d = Math.hypot(x, z);
          const r = m.side === o.side ? 0.65 : 0.8;
          if (d >= r) continue;
          if (d < 0.01) { x = 1; z = 0; d = 1; }
          const k = ((r - d) * 0.5) / d;
          m.x += x * k; m.z += z * k; o.x -= x * k; o.z -= z * k;
        }
      }
    }
  }
  private want: Want = { x: 0, z: 0, face: 0, max: 0, turn: 6, still: false, keep: false, moving: null, idle: null, act: null };
}
interface Want {
  x: number;
  z: number;
  face: number;
  max: number;
  turn: number;
  still: boolean;
  /** 進む向きに体を向けない */ keep: boolean;
  moving: CrowdClip | null;
  idle: CrowdClip | null;
  act: CrowdClip | null;
}
