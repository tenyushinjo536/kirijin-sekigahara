// 全体の組み立てと時間の進行。描画は可変、判定は60fpsの固定刻み
import * as THREE from 'three';
import { Post } from '../render/post';
import { U } from '../render/glsl';
import { World } from '../world/terrain';
import { Scenery } from '../world/props';
import { buildRain } from '../world/weather';
import { Atmosphere, type LookKey } from '../world/look';
import { Camp } from '../world/camp';
import { REACH } from '../army/soldier';
import { Army, Kind, MUZZLE, type CutHit, type Loot, type Soldier } from '../army/army';
import { Fx } from '../fx/fx';
import { actorTextures, type ActorTextures } from '../actors/materials';
import { General } from '../actors/general';
import { Player, type Command } from '../player/player';
import { CameraRig } from '../player/camera';
import { ViewModel } from '../player/viewmodel';
import { Body } from '../player/body';
import { Gun, LOAD } from '../player/gun';
import { Audio } from '../audio/audio';
import { Input, buzz } from '../ui/input';
import { Hud, type Row } from '../ui/hud';
import { view } from '../ui/view';
import { BattleMap, type Aim, type MapView } from '../ui/map';
import { HAIL, War, stage, type Duel, type Human, type Phase, type WarKind } from './war';
import { HOSTS, KOBAYAKAWA, hour, koku, type News } from './field';
import { CHIEF, GUARD } from '../combat/generals';
import { TRUNK, arc, lane, meets, part, pathOf, type Path } from '../combat/reach';
import {
  ARM_NAME,
  F,
  HITSTOP,
  SHOT_HP,
  SPEAR,
  SWORD,
  newRec,
  type Arm,
  type Fighter,
  type SlashDef,
  type Strike,
  type StrikeResult
} from '../combat/rules';
import { EDGE, PLACES, SIDE_NAME, TITLE, VERSUS_START, type Side, type Spot } from './route';
import { LINE, type Quality } from '../core/quality';
import { BODY, EYE } from '../actors/human';
import { clamp, damp, dampAng, lerp, rand, smooth, wrap } from '../core/math';

type Mode = 'title' | 'intro' | 'play' | 'execute' | 'dead' | 'ending';
/** 太刀を浴びせてきた側（武将・友人・足軽） */
export type Attacker = Pick<Fighter, 'id' | 'x' | 'z' | 'yaw' | 'name' | 'human'>;
/** 友人の端末との受け渡し口。一人の時は使わない */
export interface Wire {
  readonly guest: boolean;
  cut(L: readonly CutHit[], dx: number, dz: number, power: number): void;
  slash(g: General, d: SlashDef, dir: number): void;
  answer(by: number, soldier: number, r: StrikeResult): void;
  swing(d: SlashDef): void;
  act(k: 'step' | 'jump' | 'parry' | 'recoil' | 'hurt'): void;
  shot(x: number, y: number, z: number, dx: number, dy: number, dz: number, hit: { soldier?: number; fighter?: number } | null): void;
  loot(m: Soldier): void;
  exec(f: Fighter, done: boolean): void;
  died(by: Attacker | null): void;
  fell(g: General, by: Fighter | null): void;
  news(n: News): void;
  withdrew(g: General): void;
  frame(dt: number): void;
  step(): void;
  finish(): void;
  called(by: Fighter, to: Fighter): void;
  refused(g: General, to: Fighter): void;
  foul(victim: Fighter | null, gun: boolean): void;
}
export interface Remote extends Human {
  x: number;
  z: number;
  y: number;
  arm: Arm;
  readonly downed: boolean;
  chest(): THREE.Vector3;
  view(dt: number, alpha: number, freeze: boolean, eye: THREE.Vector3): void;
  sim(): void;
  impale(): void;
  hpR: number;
  postR: number;
}
const V3 = THREE.Vector3;
/** 自分の一太刀の通り道 */
const pathOfCut = (d: SlashDef, more = 0): Path => {
  const r = d.reach - TRUNK + more;
  return d.half ? arc(r, d.dir || 1, d.half) : lane(r, d.thrust ? 0.04 : 0.1);
};
/** 味方に当たる太刀。とっさに手を緩めるので、浅くなる */
const soften = (s: Strike): Strike => ({ ...s, hp: s.hp * 0.5, post: s.post * 0.5 });
export class Game {
  readonly scene = new THREE.Scene();
  readonly r: THREE.WebGLRenderer;
  readonly post: Post;
  world!: World;
  army!: Army;
  war!: War;
  fx!: Fx;
  atm!: Atmosphere;
  tex!: ActorTextures;
  player!: Player;
  readonly cam = new CameraRig();
  vm!: ViewModel;
  body!: Body;
  readonly gun = new Gun();
  camp!: Camp;
  scenery!: Scenery;
  map!: BattleMap;
  mode: Mode = 'title';
  t = 0;
  paused = false;
  hitstop = 0;
  time = 0;
  slow = 1;
  remotes: Remote[] = [];
  wire: Wire | null = null;
  /** 倒れた時に戻る得物 */ second: Arm | null = null;
  /** 陣図で決めた目印 */ aim: Aim | null = null;
  /** 陣図を見ている間に狙われた */ onThreat: () => void = () => {};
  shakeOn = 1;
  onEnd: () => void = () => {};
  /** 友人との戦いで部屋へ戻る */ onQuit: () => void = () => {};
  private acc = 0;
  private ex = 0;
  private prey: General | Remote | null = null;
  private chain = 0;
  private seen = new Set<string>();
  private hurt = 0;
  private blood = 0;
  private ink = 0;
  private imp = 0;
  private white = 0;
  private quiet = 0;
  private lastT = 0;
  private startedAt = 0;
  private lowHp = 0;
  private crouch = 0;
  private v = new V3();
  /** 名札に出す相手（一騎討ちの相手、追っている相手、刃を交えている武将） */ private focus: Fighter | null = null;
  /** 「敵を追う」で視線を付けている */ private pinned = false;
  /** 刃を交えている武将と、その残り秒数 */ private rival: Fighter | null = null;
  private rivalT = 0;
  private canPin = false;
  /** 自分で見回してからの残り秒数 */ private lookT = 0;
  /** 敵がそばにいる（視線をひとりでに動かさない） */ private foes = false;
  /** 攻撃の補助：0なし 1弱い 2強い */ aid: 0 | 1 | 2 = 1;
  /** 間合いの印を出すか */ maai = true;
  /** 振っている刃：触れた相手、あと何人斬れるか */ private blade = { seen: new Set<object>(), left: 0, touch: false };
  private assist: { x: number; z: number; t: number } | null = null;
  private loot: Loot | null = null;
  /** いま名乗りをかけられる相手。answer は名乗りに応じる時 */ private hail: { f: Fighter; answer: boolean } | null = null;
  private lootT = 0;
  private lastHurt: Attacker | null = null;
  private hitT = 0;
  private foeShown: Fighter | null = null;
  private ended = false;
  private wounded = false;
  private sky: LookKey = 'dawn';
  private rumT = 2;
  private miniT = 0;
  private roam = 0;
  private pend: { t: number; f: () => void }[] = [];
  /** 名乗りをかけてきた相手（同じ口上を繰り返さない） */ private heard: { f: Fighter; t: number } | null = null;
  constructor(
    canvas: HTMLCanvasElement,
    readonly q: Quality,
    readonly input: Input,
    readonly hud: Hud,
    readonly audio: Audio
  ) {
    THREE.ColorManagement.enabled = false;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.autoClear = false;
    this.r.info.autoReset = false;
    this.post = new Post(this.r, q);
  }
  async load(step: (p: number) => Promise<void>): Promise<void> {
    this.world = new World(this.scene, this.q);
    this.world.bakeHeights();
    await step(0.18);
    this.world.buildTerrain();
    this.world.buildSky();
    this.world.buildGrass();
    await step(0.28);
    this.tex = actorTextures('"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Noto Serif CJK JP",serif');
    await step(0.38);
    this.atm = new Atmosphere(this.scene);
    this.scenery = new Scenery(this.scene, this.world, this.tex, this.q);
    this.map = new BattleMap(this.world);
    await step(0.46);
    this.camp = new Camp(this.scene, this.tex, this.world);
    this.army = new Army(this.scene, this.world, this.tex, this.q.army, this.q.near, LINE);
    buildRain(this.scene, this.q.rain);
    this.fx = new Fx(this.scene, this.world, this.q);
    await step(0.54);
    const A = this.audio,
      P = (this.player = new Player(this.world, {
        slash: d => this.swingStart(d),
        strike: (d, a, b) => this.playerStrike(d, a, b),
        guard: () => {
          if (this.player.arm !== 'teppo') this.vm.to('guard', 0.07);
        },
        step: (x, y) => {
          A.play('step', 0.5);
          A.play('foot', 0.5);
          this.cam.roll.kick(-x * 0.85);
          this.cam.dipK.kick(0.75);
          this.cam.fovK.kick(y > 0.5 ? 34 : y < -0.5 ? -22 : 0);
          this.vm.jolt(-x * 0.5, -0.35, y * 0.3, x * 1.2);
          this.fx.splash(P.x, P.z, 5);
          this.gun.interrupt();
          this.wire?.act('step');
        },
        jump: () => {
          A.play('step', 0.45, 0.9);
          this.cam.dipK.kick(-0.5);
          this.gun.interrupt();
          this.wire?.act('jump');
        },
        land: () => {
          A.play('land', 0.7);
          this.cam.dipK.kick(1.5);
          this.fx.splash(P.x, P.z, 9);
        },
        foot: run => {
          A.play(this.world.sp(P.x, P.z, 3) > 0.5 ? 'splash' : 'foot', run ? 0.3 : 0.2, 1, 0.06);
          if (run) this.fx.splash(P.x, P.z, 3);
        },
        grab: () => {
          this.vm.play('grab', 0.05);
          A.play('step', 0.5, 1.1);
        },
        swap: a => {
          this.vm.swap(a);
          this.gun.hold(false);
          this.gun.interrupt();
          A.play('draw', 0.4, a === 'katana' ? 1.15 : 0.85, 0.3);
        },
        snapped: a => {
          this.hud.toast(`${ARM_NAME[a]}の柄が折れた`, '#ffb49a');
          A.play('snap', 0.9);
        },
        take: (s, by) => this.struck(s, by)
      }));
    this.vm = new ViewModel(this.scene, this.tex);
    this.vm.gun = this.gun;
    this.body = new Body(this.scene, this.tex);
    this.wireGun();
    this.wireArmy();
    await step(0.6);
    this.war = new War(this.scene, this.tex, this.world, this.army, this.warView());
    await step(0.68);
    await A.prepare(this.q.tier === 'low');
    await step(0.9);
    this.toTitle(0);
    this.frame(0.016);
    await step(0.97);
    this.warm();
    await step(1);
  }
  /** 武将たちのシェーダーを先に組み立てて、登場時の引っかかりを防ぐ */
  private warm(): void {
    const p = this.player;
    for (const g of this.war.gens) {
      g.place(p.x + rand(-2, 2), p.z - 4, 0);
      g.view(0.016, 1, false, this.cam.cam.position);
      g.trail.visible = true;
    }
    this.vm.trail.visible = true;
    this.fx.sparks(p.x, p.y + 1, p.z - 3, 0, 0, 0, 1);
    this.fx.ink(p.x, p.y + 1, p.z - 3, 0, 0, 0, 3);
    this.fx.update(0.001, this.cam.cam.position, 0, -1);
    this.r.compile(this.scene, this.cam.cam);
    this.draw();
    for (const g of this.war.gens) g.leave();
    this.vm.trail.visible = false;
  }
  resize(w: number, h: number): void {
    this.post.size(w, h);
    this.cam.cam.aspect = w / h;
    this.vm.aspect(w / h, w >= h ? 50 : 64);
  }

  // ---- 場面 ----
  toTitle(side: Side): void {
    this.setMode('title');
    this.army.reset();
    this.army.puppet = false;
    for (const g of this.war.gens) g.leave();
    this.war.duels = [];
    this.camp.set(0, null);
    this.camp.set(1, null);
    this.focus = null;
    this.aim = null;
    this.dropRemotes();
    this.wire?.finish();
    this.wire = null;
    const T = TITLE,
      l = Math.hypot(T.to.x - T.from.x, T.to.z - T.from.z),
      ax = (T.to.x - T.from.x) / l,
      az = (T.to.z - T.from.z) / l;
    this.army.aim(ax, az);
    this.army.setSlots(stage(T.to, ax, az), { ...T.eye, yaw: 0 }, 45, true);
    this.army.hide(0);
    this.army.hide(1);
    this.titleSide(side);
    this.player.place(T.eye.x, T.eye.z, Math.atan2(0.72, 0.69));
    this.player.act = 'scene';
    this.player.pitch = 0.085;
    this.player.duel = null;
    this.vm.visible = false;
    this.atm.to('title', 0.01);
    const H = this.hud;
    H.live(false);
    H.show('foe', false);
    H.show('war', false);
    H.goal(null);
    H.hint(null);
    H.show('title', true);
    H.hideFin();
    H.mark(false);
    H.act(null, true);
    H.lock(false, false);
    H.point('p-foe', null);
    H.point('p-own', null);
    H.point('p-way', null);
    H.show('mini', false);
    H.tally([]);
    this.map.hide();
    H.clearFeed();
    H.net(null);
    H.bars(false);
    this.input.enabled = false;
    this.input.release();
    this.audio.music('calm');
    this.audio.setAmb(0.6, 0.8, 0.25);
    H.fadeTo(0, 1.2);
  }
  titleSide(side: Side): void {
    this.army.parade = { x: TITLE.eye.x - 10.5, z: TITLE.eye.z - 4.5, dx: -0.42, dz: -0.907, t: this.army.parade?.t ?? 0, side };
  }
  /** 合戦を始める */
  begin(o: {
    kind: WarKind;
    side: Side;
    second: Arm | null;
    /** 出発地点の隊（合戦） */ start?: number;
    slot?: number;
    name?: string;
  }): void {
    void this.audio.start();
    const p = this.player,
      H = this.hud;
    H.show('title', false);
    H.hideFin();
    H.clearFeed();
    this.army.parade = null;
    p.side = o.side;
    p.id = 10 + (o.slot ?? 0);
    p.name = o.name || '自分';
    p.rec = newRec();
    p.rec.fate = '奮戦';
    p.stats = { deflects: 0, blocks: 0, hurts: 0, mikiri: 0, slashes: 0 };
    this.second = o.second;
    this.startedAt = this.time;
    this.seen.clear();
    this.ended = this.wounded = false;
    this.lastHurt = null;
    this.hurt = this.blood = this.ink = 0;
    this.aim = null;
    this.foeShown = null;
    this.focus = null;
    H.show('foe', false);
    H.say(null);
    this.heard = null;
    this.roam = 0;
    this.sky = o.kind === 'open' ? 'dawn' : 'battle';
    this.pend = [];
    this.vm.dress(o.side);
    this.body.dress(this.tex, o.side);
    this.atm.to(this.sky, 0.01);
    this.atm.update(0.02, 0);
    this.war.vis = this.sight;
    this.war.begin(o.kind, o.side, o.start ?? 0, [p, ...this.remotes], !!this.wire?.guest);
    this.stand(o.slot ?? 0);
    H.fadeTo(1, 0);
    H.fadeTo(0, 2.2);
    H.bars(true);
    this.vm.visible = true;
    this.vm.swap('katana', true);
    this.vm.to('sheath', 0.001);
    this.setMode('intro');
    this.audio.setAmb(1, 0.8, 0.55);
    this.audio.play('conch', 0.75, 1, 0.8, 0, 0.7);
  }
  /** 戦列に立つ（はじめと、次の武者） */
  private stand(slot: number): void {
    const p = this.player,
      s = this.war.spawn(p.side, slot);
    this.scenery.push(s);
    p.place(s.x, s.z, s.yaw);
    p.arrive(this.second);
    this.army.ease(p.id);
    this.war.settle();
    p.hot = p.met = 99;
    this.gun.reset(this.second === 'teppo' ? 9 : 0, true);
    this.vm.swap('katana', true);
    this.focus = this.rival = null;
    this.pinned = false;
    this.prey = null;
    this.crouch = 0;
  }
  private setMode(m: Mode): void {
    this.mode = m;
    this.t = 0;
    this.lastT = 0;
  }
  private once(k: string, touch: string, pc: string, dur = 7): void {
    if (this.seen.has(k)) return;
    this.seen.add(k);
    this.hud.hint(this.input.touch ? touch : pc, dur);
  }
  private dropRemotes(): void {
    for (const r of this.remotes) (r as unknown as { dispose?: () => void }).dispose?.();
    this.remotes = [];
  }
  private play(): void {
    this.setMode('play');
    this.player.act = 'idle';
    this.input.enabled = true;
    const H = this.hud,
      w = this.war;
    H.live(true);
    H.bars(false);
    H.show('war', true);
    H.show('mini', true);
    this.miniT = 0;
    this.vm.to('idle', 0.4);
    this.goals();
    this.audio.music(w.phase === 'clash' ? 'battle' : 'march');
    if (!this.seen.has('move'))
      this.later(2.6, () => {
        if (this.mode !== 'play') return;
        this.once('move', '左側で*進む*。前へ倒しきると*走る*', '*WASD*で進む、*Shift*で走る', 6);
        if (w.kind === 'open')
          this.later(6.4, () => {
            if (this.mode === 'play')
              this.once(
                'map',
                '隅の*地図*を押すと陣図が開く。行きたい所を押すと*目印*になる',
                '*M*で陣図が開く。行きたい所を押すと*目印*になる',
                7
              );
          });
      });
  }
  /** 上に出す、いまの行き先 */
  private goals(): void {
    const w = this.war;
    if (this.mode !== 'play' && this.mode !== 'intro') return;
    if (w.kind === 'versus') {
      this.hud.goal(w.phase === 'march' ? '霧の向こうの敵陣へ' : null);
      return;
    }
    if (w.phase !== 'march' || this.mode === 'intro') {
      if (this.mode === 'play') this.hud.goal(null);
      return;
    }
    const h = w.field.hosts[w.mine]!,
      f = h.at >= 0 ? w.field.fronts[h.at]! : null,
      near = w.zf >= 0 ? h.at === w.zf : w.zh === h.i;
    this.hud.goal(
      this.aim || h.state === 'gone' || !near
        ? null
        : f
          ? f.phase === 'wait'
            ? `${h.def.name}、合図を待つ`
            : f.phase === 'march'
              ? `${h.def.name}、${f.p.name}へ`
              : null
          : h.to >= 0
            ? `${h.def.name}、${PLACES[h.to]!.name}へ向かう`
            : null
    );
  }
  private warView(): ConstructorParameters<typeof War>[4] {
    const A = this.audio;
    return {
      strike: (g, s) => this.generalStrike(g, s),
      danger: (g, k) => {
        if (g.foe === this.player) {
          this.onThreat();
          const h = this.head(g);
          this.hud.danger(h.x, h.y);
          A.play('danger', 0.95, 1, 0.5);
          buzz([18, 40, 18]);
          this.once(
            'kiken',
            '*危*は受けられない。突きには*ステップ*で見切り、下段には*跳ぶ*か*後ろへ*',
            '*危*は受けられない。突きには*Shift*で見切り、下段には*Space*で跳ぶか*後ろへ*',
            6
          );
        }
        void k;
      },
      glint: g => {
        if (g.foe !== this.player) return;
        this.onThreat();
        const b = g.blade(0.86);
        this.fx.add.add({
          type: 7,
          x: b.x,
          y: b.y,
          z: b.z,
          size: 0.24,
          grow: 0.7,
          life: 0.16,
          r: 1.6,
          g: 1.6,
          b: 1.8,
          a: 0.8,
          rot: rand(0, 1)
        });
        A.play('glint', 0.1, 1, 0.2);
      },
      swing: (g, h) => A.at('foeSwing', g.x, g.z, h ? 1 : 0.8, h ? 0.82 : 1),
      foot: (x, z) => A.at('foot', x, z, 0.55, 0.85, 60),
      opened: g => {
        if (g === this.focus) this.hud.toast('隙あり', '#ffe0a0');
      },
      broke: g => {
        A.at('break', g.x, g.z, 1.1);
        if (g === this.focus) {
          A.play('break', 0.5, 1, 0.5);
          this.hud.toast('体勢崩れ', '#ffb49a');
          buzz([30, 30, 60]);
          this.slow = 0.35;
          this.once('broken', '赤い印が出た。*斬撃*で踏み込み、*討ち取る*', '赤い印が出た。*左クリック*で踏み込み、*討ち取る*', 4);
        }
      },
      fell: (g, by, near) => {
        this.news(g, by);
        if (near) A.at('execute', g.x, g.z, 0.9, 0.9);
        this.wire?.fell(g, by);
      },
      withdrew: (g, near) => {
        if (near) this.wire?.withdrew(g);
        if (near) this.hud.feed(`${g.name}、手負いで退く`, g.side === this.player.side ? 'bad' : 'good');
      },
      arrived: g => this.arrive(g),
      news: n => {
        this.wire?.news(n);
        this.tidings(n);
      },
      noticed: s => {
        if (s !== this.player.side) {
          A.at('charge', this.player.x, this.player.z, 0.8, 1.05);
          this.hud.toast('気づかれた', '#ffb49a');
        }
      },
      phase: p => this.phase(p),
      camp: (s, at, dir) => this.camp.set(s, at, dir),
      peril: (s, on) => this.peril(s, on),
      sallied: () => {
        if (this.mode === 'title') return;
        A.play('conch', 0.6, 1.05, 0.9);
        A.play('drumBig', 0.8, 0.9, 0.8);
        this.hud.toast('総大将、前へ', '#ffe0a0');
        this.hud.feed('兵が尽き、両軍の総大将が自ら前へ出る');
      },
      duel: (d, on, by) => this.duelNews(d, on, by),
      called: (by, to) => this.called(by, to),
      refused: (g, to) => {
        this.wire?.refused(g, to);
        this.refused(g, to);
      },
      over: (win, why) => this.over(win, why)
    };
  }
  /** 討ち取りの知らせ */
  news(g: { side: Side; name: string }, by: { name: string } | null): void {
    const mine = g.side === this.player.side;
    this.hud.feed(by ? `${by === this.player ? '自分' : by.name}、${g.name}を討ち取る` : `${g.name}、討死`, mine ? 'bad' : 'good');
    this.audio.play('cheer', 0.5, mine ? 0.9 : 1, 0.8);
  }
  arrive(g: General): void {
    if (this.mode === 'title') return;
    const mine = g.side === this.player.side,
      lord = g.def.rank === CHIEF;
    this.audio.play('conch', 0.34, 0.92, 0.9);
    this.audio.play('drumBig', 0.6, 0.9, 0.8);
    this.hud.feed(mine ? `${g.name}、味方の列に加わる` : lord ? `霧の奥に、${g.name}の本陣` : `${g.name}、現る`, mine ? 'good' : 'bad');
    if (!mine) this.hud.hint(g.def.intro, 5);
    if (lord) this.audio.music('final');
  }
  /** 本陣に敵が届いた・押し返した */
  private peril(s: Side, on: boolean): void {
    if (this.mode === 'title') return;
    const w = this.war,
      H = this.hud,
      lord = w.chief(s);
    if (lord.rec.fate === '討死') return;
    if (s === this.player.side) {
      if (on) {
        H.toast('本陣が危うい', '#ffb49a');
        this.audio.play('danger', 0.7, 0.8, 0.5);
        this.audio.play('conch', 0.5, 0.85, 0.9);
        H.hint(`敵が本陣へなだれ込む。*${lord.name}*が討たれたら負け`, 7);
        buzz([40, 60, 40]);
      } else {
        H.toast('押し返した', '#ffe0a0');
        this.audio.play('cheer', 0.6, 1, 0.8);
      }
    } else if (on) {
      H.toast('敵の本陣へ届いた', '#ffe0a0');
      this.audio.play('cheer', 0.7, 1, 0.8);
      H.hint(`*${lord.name}*を討てば勝ち`, 6);
    }
  }
  /** 武者の名乗り */
  private oath(p: Fighter): string {
    const w = this.war,
      h = w.kind === 'open' ? w.field.hosts[w.mine]!.def.short : null;
    return `${h ? `${h}が手の者` : p.side ? '治部少輔が手の者' : '内府が手の者'}、${p.name === '自分' ? '一介の武者' : p.name}。いざ、勝負`;
  }
  /** 名乗りが上がった。自分に向けたものなら、応じるかを尋ねる */
  called(by: Fighter, to: Fighter): void {
    if (this.mode === 'title') return;
    const A = this.audio;
    if (to !== this.player) {
      this.wire?.called(by, to);
      return;
    }
    this.onThreat();
    this.heard = { f: by, t: this.time };
    this.hud.say(by.name, by instanceof General ? by.def.hail : this.oath(by), false, 5);
    A.play('biwa', 0.5, 1, 0.7, 0, 0, 'fx', 0);
    A.at('drumBig', by.x, by.z, 1.4, 1.1);
    buzz(20);
    this.once(
      'hail',
      '名乗られた。*応じる*か刃で受ければ一騎討ちになり、周りの兵は手を出さない。応じなくてもよい',
      '名乗られた。*E*で応じるか刃で受ければ一騎討ちになり、周りの兵は手を出さない。応じなくてもよい',
      8
    );
  }
  refused(g: General, to: Fighter): void {
    if (to === this.player) this.hud.toast(`${g.name}、応じず退く`, '#d9cfbb');
  }
  /** 名乗りをかける・応じる */
  private callOut(f: Fighter, answer: boolean): void {
    const p = this.player;
    p.call = f.id;
    this.hud.say(p.name, this.oath(p), true, 2.4);
    this.audio.play('biwa', 0.5, 0.92, 0.7, 0, 0, 'fx', 0);
    this.assist = { x: f.x, z: f.z, t: 0.4 };
    if (!answer && f.human) this.hud.hint(`${f.name}が応じれば、一騎討ちになる`, 4);
    this.hail = null;
  }
  /** 名乗りをかけられる、目の前の相手 */
  private findHail(): { f: Fighter; answer: boolean } | null {
    const p = this.player,
      w = this.war;
    if (p.duel || p.call >= 0 || !p.alive || w.shamed(p)) return null;
    const g = w.caller(p);
    if (g) return { f: g, answer: true };
    for (const r of this.remotes) if (r.side !== p.side && r.alive && r.call === p.id) return { f: r, answer: true };
    const s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw);
    let b: Fighter | null = null,
      d = 11;
    for (const f of w.fighters) {
      if (f.side === p.side || f.duel || (f instanceof General && (f.state === 'broken' || f.state === 'retreat'))) continue;
      const x = f.x - p.x,
        z = f.z - p.z,
        l = Math.hypot(x, z);
      if (l < d && (x * s + z * c) / Math.max(l, 0.1) > 0.6) {
        d = l;
        b = f;
      }
    }
    return b ? { f: b, answer: false } : null;
  }
  /** 作法を破った。止めはしないが、敵の兵の怒りを買う */
  private offend(victim: Fighter | null, gun = false): void {
    const p = this.player,
      how = this.war.foul(p, victim, gun);
    if (!how) return;
    if (this.wire?.guest) this.wire.foul(victim, gun);
    this.hud.toast(how, '#ffb49a');
    this.audio.play('charge', 0.6, 1.1, 0.6);
    this.hud.say(null);
    this.once('foul', '作法を破った。敵の兵がしばらく*自分を狙ってくる*', '作法を破った。敵の兵がしばらく*自分を狙ってくる*', 6);
  }
  private duelNews(d: Duel, on: boolean, by: Fighter | null): void {
    if (this.mode === 'title') return;
    const p = this.player,
      H = this.hud,
      mine = d.a === p || d.b === p,
      near = Math.hypot((d.a.x + d.b.x) / 2 - p.x, (d.a.z + d.b.z) / 2 - p.z) < 45;
    if (!on) {
      if (!mine || !d.a.alive || !d.b.alive) return;
      H.say(null);
      if (by === p && !this.war.shamed(p)) return;
      if (by === p && p.hot > 1.2) H.toast('一騎討ちを捨てた', '#ffb49a');
      else if (!by) H.toast('乱戦に戻る', '#d9cfbb');
      return;
    }
    if (!mine) {
      if (near) H.feed(`${d.a.name}と${d.b.name}、名乗りを交わして一騎討ち`);
      return;
    }
    this.onThreat();
    const o = d.a === p ? d.b : d.a,
      again = this.heard?.f === o && this.time - this.heard.t < 7,
      line = again ? 'いざ' : o instanceof General ? o.def.hail : 'いざ、勝負',
      sub = o instanceof General && o.def.rank === GUARD && p.call >= 0 && p.call !== o.id;
    this.hail = null;
    H.hint(null);
    this.audio.play('biwa', 0.5, 1, 0.7, 0, 0, 'fx', 0);
    if (p.call < 0 || sub)
      H.say(o.name, o instanceof General ? (sub ? `${this.war.chief(o.side).name}に代わり、相手をいたす` : line) : line, false, 2.4);
    else
      this.later(1.1, () => {
        if (p.duel === o) H.say(o.name, line, false, 1.7);
      });
    this.later(HAIL, () => {
      if (p.duel !== o || this.mode !== 'play') return;
      H.say(null);
      H.toast('一騎討ち', '#ece6d8');
      this.audio.play('drumBig', 0.8, 1.05, 0.8);
      this.once(
        'deflect',
        '刃が届く瞬間に*ガード*の印で*弾き*。直後の斬撃は*返し太刀*',
        '刃が届く瞬間に*右クリック*で*弾き*。直後の左クリックは*返し太刀*',
        7
      );
    });
  }
  /** 離れた所も含めた、戦の大きな動き。細かな戦況は陣図で見る */
  tidings(n: News): void {
    if (this.mode === 'title' || this.war.phase === 'over') return;
    const H = this.hud,
      A = this.audio,
      w = this.war,
      me = this.player.side,
      at = (f: number) => PLACES[f]!,
      say = (t: string, kind: 'good' | 'bad' | '' = '') => {
        H.feed(t, kind);
        H.ping();
      };
    switch (n.k) {
      case 'open':
        say('井伊隊が宇喜多隊へ発砲。戦が始まる');
        for (let i = 0; i < 9; i++)
          this.later(i * rand(0.08, 0.3), () => {
            const p = at(1).at,
              x = p.x + rand(-22, 22),
              z = p.z + rand(-12, 12);
            if (Math.hypot(x - this.player.x, z - this.player.z) < 90) A.at('gun', x, z, 2.4, rand(0.85, 1.1));
            else A.far('gun', x, z, 0.8);
            this.glow(p);
          });
        break;
      case 'signal':
        say('丸山に狼煙。黒田・細川隊が笹尾山へ進む');
        A.far('conch', 316, -386, 1, 0.9);
        break;
      case 'lordMoves':
        say('徳川家康、桃配山を発ち陣場野へ本陣を進める', me ? 'good' : '');
        A.play('conch', 0.35, 0.9, 0.95);
        break;
      case 'lordHere':
        say('家康の本陣、陣場野に着く');
        if (me && w.phase !== 'clash') H.hint('*徳川家康*が陣場野に出てきた。討てば勝ち', 6);
        break;
      case 'waver':
        say('小早川秀秋、松尾山で動かず');
        break;
      case 'turn':
        H.feed('小早川秀秋、寝返る。大谷隊へ攻めかかる', me ? 'bad' : 'good');
        H.ping(true);
        H.toast('小早川、寝返り', me ? '#ffb49a' : '#ffe0a0');
        A.play('conch', 0.7, 0.84, 0.95);
        A.play('drumBig', 0.9, 0.8, 0.9);
        A.far('charge', -250, 360, 1.4);
        buzz([40, 60, 40]);
        break;
      case 'sortie':
        say('家康、本隊を率いて笹尾山へ攻めかかる', me ? 'bad' : 'good');
        A.play('conch', 0.5, 0.9, 0.95);
        A.play('drumBig', 0.8, 0.85, 0.9);
        break;
      case 'charge':
        say('島津隊、家康の本陣めがけて突き進む', me ? 'good' : 'bad');
        break;
      case 'broke':
        if (n.f !== w.zf) {
          say(`${at(n.f).name}で${n.side === me ? '味方' : '敵'}が崩れる`, n.side === me ? 'bad' : 'good');
          A.far('cheer', at(n.f).at.x, at(n.f).at.z, 1.2);
        }
        break;
      case 'peril':
        if (n.f !== w.zf && n.on) {
          const l = w.chief(n.side).name;
          H.feed(n.side === me ? `敵が${l}の本陣へ迫る` : `味方が${l}の本陣へ迫る`, n.side === me ? 'bad' : 'good');
          H.ping(true);
          if (n.side === me) {
            H.toast('本陣が危うい', '#ffb49a');
            A.play('conch', 0.5, 0.85, 0.9);
            H.hint(`*${l}*が討たれたら負け。地図で本陣の場所が分かる`, 7);
            buzz([40, 60, 40]);
          }
        }
        break;
      case 'to': {
        const h = HOSTS[n.h]!;
        if (n.h === w.mine && w.field.hosts[n.h]!.side === me) say(`${h.name}、${at(n.f).name}へ向かう`);
        this.goals();
        break;
      }
      default:
        break;
    }
  }
  /** 遠くの火ぶたが、その方角の霧を照らす */
  private glow(at: Spot): void {
    const p = this.player,
      dx = at.x - p.x,
      dz = at.z - p.z,
      l = Math.hypot(dx, dz) || 1,
      d = Math.min(l, 40 + this.sight * 0.35),
      x = p.x + (dx / l) * d + rand(-9, 9),
      z = p.z + (dz / l) * d + rand(-9, 9),
      y = this.world.h(x, z) + rand(1.5, 5);
    this.fx.light(x, y, z, 0.16 + (26 / Math.max(l, 60)) * 0.4, 11);
  }
  /** 離れた前線の銃声と鬨の声 */
  private rumble(dt: number): void {
    const w = this.war;
    if (w.kind !== 'open' || (this.rumT -= dt) > 0) return;
    const L = w.field.fronts.filter(f => f.phase === 'clash' && f.i !== w.zf);
    if (!L.length) {
      this.rumT = 1;
      return;
    }
    this.rumT = rand(0.25, 1.7) / Math.sqrt(L.length);
    const f = L[Math.floor(Math.random() * L.length)]!,
      p = f.p.at,
      k = Math.random();
    if (k < 0.72) {
      const n = k < 0.12 ? 5 : 1;
      for (let i = 0; i < n; i++)
        this.later(i * rand(0.06, 0.2), () => {
          this.audio.far('gun', p.x + rand(-20, 20), p.z + rand(-20, 20), 0.55);
          this.glow(p);
        });
    } else if (k < 0.9) this.audio.far('charge', p.x, p.z, 0.5, 0.8);
    else this.audio.far('drumBig', p.x, p.z, 0.6, 0.9);
  }
  /** 霧の中で見通せる距離 */
  get sight(): number {
    return Math.min(150, 1.95 / Math.max(this.atm.fog.density, 0.001));
  }
  /** 時刻に合わせて、霧と光を変える */
  private skies(): void {
    const w = this.war;
    if (w.kind !== 'open' || w.phase === 'over' || this.mode === 'title') return;
    const m = w.field.clock,
      k: LookKey = m < 492 ? 'dawn' : m < 575 ? 'morning' : m < 700 ? 'day' : m < 830 ? 'noon' : 'late';
    if (k === this.sky) return;
    this.sky = k;
    this.atm.to(k, k === 'morning' ? 34 : 55);
  }
  phase(ph: Phase): void {
    if (this.mode === 'title') return;
    const w = this.war,
      A = this.audio,
      H = this.hud,
      open = w.kind === 'open';
    this.goals();
    if (ph === 'clash') {
      if (this.mode === 'play') A.music('battle');
      if (w.fresh) {
        A.play('conch', 0.6, 1.02, 0.8);
        H.toast('かかれ', '#ece6d8');
      }
      A.setAmb(this.atm.rain, 1, 1);
      this.once(
        'foot',
        '足軽の槍も*弾ける*。よろけた足軽からは*得物を奪える*',
        '足軽の槍も*右クリック*で*弾ける*。よろけた足軽からは*E*で*得物を奪える*',
        8
      );
    } else if (ph === 'rout') {
      const win = w.beaten !== this.player.side;
      H.toast(win ? '敵を破った' : '味方が崩れた', win ? '#ffe0a0' : '#ffb49a');
      A.play('cheer', win ? 0.9 : 0.5, win ? 1 : 0.85, 0.8);
      A.music('march');
      if (win && this.player.alive) {
        const p = this.player;
        p.v.hp = Math.min(100, p.v.hp + 60);
        p.v.post = 0;
      }
    } else if (ph === 'march' && open) {
      if (this.mode === 'play') A.music('march');
      A.setAmb(this.atm.rain, 1, 0.55);
    }
  }
  private later(t: number, f: () => void): void {
    this.pend.push({ t, f });
  }
  over(win: Side, why: string): void {
    const p = this.player,
      ok = win === p.side;
    this.hud.feed(why, ok ? 'good' : 'bad');
    this.hud.hint(null);
    this.hud.point('p-foe', null);
    this.hud.point('p-own', null);
    this.hud.point('p-way', null);
    this.hud.goal(null);
    this.hud.mark(false);
    this.onThreat();
    this.atm.to('clear', 13);
    this.audio.music('calm');
    this.audio.setAmb(0, 0.8, 0.5);
    if (this.mode === 'dead') this.hud.hideFin();
    if (this.mode !== 'execute') this.finale();
    this.hud.toast(ok ? '勝鬨' : '総大将、討死', ok ? '#ffe0a0' : '#d9cfbb');
  }
  private finale(): void {
    this.setMode('ending');
    this.hud.live(false);
    this.hud.show('foe', false);
    this.hud.show('mini', false);
    this.input.enabled = this.player.alive;
  }
  rows(): Row[] {
    const p = this.player;
    return [
      ...this.war.gens.map(g => ({ side: g.side, name: g.name, role: g.def.role, rec: g.rec })),
      ...[p, ...this.remotes].map(h => ({ side: h.side, name: h.name, role: '武者', rec: h.rec, you: h === p, human: true }))
    ];
  }

  // ---- 太刀の応酬 ----
  private stop(f: number): void {
    this.hitstop = Math.max(this.hitstop, f);
  }
  private chestOf(f: Fighter): THREE.Vector3 {
    return (f as General | Remote).chest();
  }
  private head(f: Fighter): { x: number; y: number } {
    const v = this.v.copy(this.chestOf(f));
    v.y += 0.95 * BODY;
    v.project(this.cam.cam);
    const w = view.w,
      h = view.h;
    return { x: clamp((v.x * 0.5 + 0.5) * w, w * 0.28, w * 0.72), y: clamp((-v.y * 0.5 + 0.5) * h, h * 0.43, h * 0.5) };
  }
  /** 刀と刀が触れる所：目の前の少し先 */
  private contact(dir: number, b: THREE.Vector3): THREE.Vector3 {
    const c = this.cam.cam,
      e = c.position,
      d = new V3(b.x - e.x, b.y - e.y, b.z - e.z),
      l = d.length(),
      want = clamp(l, 0.75, 1.15);
    d.multiplyScalar(want / Math.max(l, 0.01));
    const f = this.v.set(0, 0, -1).applyQuaternion(c.quaternion).clone(),
      r = new V3(1, 0, 0).applyQuaternion(c.quaternion);
    return new V3()
      .copy(e)
      .addScaledVector(f, 0.9)
      .addScaledVector(r, -dir * 0.16)
      .lerp(d.add(e), 0.4);
  }
  private edgeOf(by: Attacker): THREE.Vector3 {
    return by instanceof General
      ? by.blade(0.62)
      : new V3(by.x + Math.sin(by.yaw) * 1.5, this.world.h(by.x, by.z) + 1.35, by.z + Math.cos(by.yaw) * 1.5);
  }
  /** 武将の一太刀。狙った相手のほか、届く所にいる者と兵をみな巻き込む */
  /** 迫る刃の掛け声。視界の外からなら、画面のその側の端でも知らせる */
  private sense(x: number, z: number): void {
    const p = this.player,
      C = this.cam.cam,
      a = wrap(Math.atan2(x - p.x, z - p.z) - p.face),
      out = Math.abs(a) > Math.atan(Math.tan((C.fov * Math.PI) / 360) * C.aspect) - 0.06;
    this.audio.at('charge', x, z, out ? 0.6 : 0.32, rand(1.55, 1.85), 60);
    if (out && this.maai) this.hud.sense(Math.abs(a) > 2.5 ? 0 : a > 0 ? -1 : 1);
  }
  private generalStrike(g: General, s: Strike): StrikeResult {
    const p = this.player,
      P = pathOf(s),
      on = (f: Fighter): boolean => meets(P, g.x, g.z, g.yaw, f.x, f.z, 0.08) >= 0;
    if (this.wire?.guest) {
      if (p.alive && (p.side !== g.side ? Math.hypot(p.x - g.x, p.z - g.z) < s.reach + 1.3 : on(p))) {
        const r = this.struck(p.side === g.side ? soften(s) : s, g);
        if (r !== 'miss') this.wire.answer(g.id, -1, r);
      }
      return 'miss';
    }
    let res: StrikeResult = 'miss';
    for (const f of this.war.fighters) {
      if (f === g || !f.alive || (f !== g.foe && !on(f))) continue;
      const hp0 = f instanceof General ? f.v.hp : 0,
        r = f.take(f.side === g.side ? soften(s) : s, g);
      if (f === g.foe) res = r;
      if (f instanceof General) this.clashed(g, f, s, r, hp0);
    }
    const x = Math.sin(g.yaw),
      z = Math.cos(g.yaw),
      L: CutHit[] = [];
    let n = s.kind === 'thrust' || !s.dir ? 1 : s.heavy ? 3 : 2;
    for (const m of this.army.along(P, g.x, g.z, g.yaw)) {
      if (n <= 0) break;
      const how = m.side === g.side ? this.army.graze(false) : this.army.answer(m, g, s.heavy, !g.foe && Math.random() < 0.3);
      L.push({ m, how });
      n -= how === 'parry' ? 9 : 1;
    }
    this.army.cut(L, x, z, g, 2.2);
    for (const h of L) this.cutFx(h, x, z, g.side);
    return res;
  }
  /** 武将同士の刃が合った時の音と火花。手負いになれば退くこともある */
  private clashed(g: General, f: General, s: Strike, r: StrikeResult, hp0: number): void {
    const b = g.blade(0.6);
    if (r === 'block' || r === 'deflect') {
      this.fx.sparks(b.x, b.y, b.z, 0, 0.2, 0, r === 'deflect' ? 1.1 : 0.6);
      this.audio.at(r === 'deflect' ? 'deflect' : 'guard', b.x, b.z, 1.2);
    } else if (r === 'hit') {
      const q = f.chest();
      this.fx.ink(q.x, q.y, q.z, Math.sin(g.yaw) * 0.5, 0.3, Math.cos(g.yaw) * 0.5, 14);
      this.audio.at('hit', q.x, q.z, 1.1);
      if (f.def.rank < GUARD && f.state !== 'broken' && f.v.hp < 34 && hp0 >= 34 && Math.random() < 0.45) {
        f.withdraw(g);
        this.war.retreated(f);
      }
    }
    void s;
  }
  /** 兵の一突き */
  private wireArmy(): void {
    const M = this.army,
      A = this.audio;
    M.onClash = (x, y, z) => {
      this.fx.sparks(x, y, z, 0, 0.25, 0, 0.34);
      A.at('clang', x, z, 0.5, rand(0.8, 1.1), 70);
    };
    M.onCall = (side, x, z, what) => {
      const p = this.player;
      if (this.mode !== 'play' || Math.hypot(x - p.x, z - p.z) > 24) return;
      const v = this.v.set(x, this.world.h(x, z) + 1.95, z).applyMatrix4(this.cam.cam.matrixWorldInverse);
      if (v.z > -1) {
        A.at('charge', x, z, 0.35, rand(1.25, 1.5), 500);
        return;
      }
      v.applyMatrix4(this.cam.cam.projectionMatrix);
      this.hud.shout(what, side === p.side, (v.x * 0.5 + 0.5) * view.w, (-v.y * 0.5 + 0.5) * view.h);
      A.at('charge', x, z, 0.4, rand(1.25, 1.5), 500);
    };
    M.onShout = (x, z, k) => A.at(k, x, z, 1.1, rand(0.9, 1.05), 900);
    M.onStab = (m, f, n) => {
      if (f === this.player) {
        const sw = m.kind === Kind.Sword,
          by: Attacker = { id: -2, x: m.x, z: m.z, yaw: m.yaw, name: `${SIDE_NAME[m.side]}の足軽`, human: false },
          S = sw ? SWORD : SPEAR,
          r = this.struck(m.side === this.player.side ? soften(S) : S, by),
          dx = m.x - f.x,
          dz = m.z - f.z,
          l = Math.hypot(dx, dz) || 1;
        if (r === 'deflect' || r === 'mikiri') M.stagger(m, dx / l, dz / l, 2.6, 0.5 + 0.55);
        if (this.wire?.guest && r !== 'miss') this.wire.answer(-1, m.id, r);
      } else if (f instanceof General) {
        if (f.pricked(m, n)) A.at('hit', f.x, f.z, 0.7);
        else {
          this.fx.sparks((m.x + f.x) / 2, m.y + 1.3, (m.z + f.z) / 2, 0, 0.2, 0, 0.4);
          A.at('clang', f.x, f.z, 0.7, 1, 60);
        }
      }
    };
    M.onFell = (m, by) => {
      this.fx.ink(m.x, m.y + 1.15, m.z, m.vx * 0.2, 0.3, m.vz * 0.2, by === this.player ? 16 : 7);
      A.at('fall', m.x, m.z, 0.8, rand(0.9, 1.1), 40);
    };
    M.onStabStart = (m, f) => {
      const p = this.player;
      if (m.side === p.side || !p.alive || (f !== p && (f || meets(lane(REACH[m.kind]! + 0.25), m.x, m.z, m.yaw, p.x, p.z) < 0))) return;
      this.onThreat();
      this.sense(m.x, m.z);
    };
    M.onAim = (m, f) => {
      if (f !== this.player) return;
      this.onThreat();
      const x = m.x + Math.sin(m.yaw) * 0.9,
        z = m.z + Math.cos(m.yaw) * 0.9;
      this.fx.add.add({ type: 7, x, y: m.y + MUZZLE + 0.03, z, size: 0.3, life: 0.5, r: 2, g: 0.8, b: 0.3, a: 0.8 });
      A.at('lid', x, z, 2.6, 0.9);
      this.once('gun', '鉄砲に*狙われている*。横へ動くか、*ステップ*で避ける', '鉄砲に*狙われている*。横へ動くか、*Shift*で避ける', 5);
    };
    M.onFire = (m, tx, tz, hit) => {
      this.muzzle(m.x + Math.sin(m.yaw) * 1.15, m.y + MUZZLE, m.z + Math.cos(m.yaw) * 1.15, Math.sin(m.yaw), Math.cos(m.yaw));
      this.bullet(m, tx, tz, hit);
    };
  }
  /** 撃たれた弾の行方 */
  bullet(m: { x: number; z: number; side: Side }, tx: number, tz: number, hit: Fighter | null): void {
    const p = this.player;
    if (hit === p) {
      const fast = p.spd > 3.4 && Math.random() < 0.55;
      if (!fast) {
        const by: Attacker = {
          id: -3,
          x: m.x,
          z: m.z,
          yaw: Math.atan2(tx - m.x, tz - m.z),
          name: `${SIDE_NAME[m.side]}の鉄砲足軽`,
          human: false
        };
        this.struck({ kind: 'shot', hp: SHOT_HP, post: 30, reach: 99, cos: -1, dir: 0, heavy: true }, by);
        return;
      }
    } else if (hit instanceof General) {
      hit.shot(SHOT_HP * 0.55, null);
      this.fx.ink(hit.x, hit.y + 1.2, hit.z, 0, 0.3, 0, 10);
      return;
    }
    const dx = tx - m.x,
      dz = tz - m.z,
      l = Math.hypot(dx, dz) || 1,
      ax = p.x - m.x,
      az = p.z - m.z,
      k = (ax * dx) / l + (az * dz) / l,
      off = Math.abs((ax * dz) / l - (az * dx) / l);
    if (m.side !== p.side && k > 0 && off < 2.2 && this.mode === 'play')
      this.audio.play('zip', 0.5, rand(0.85, 1.2), 0.3, rand(-0.7, 0.7), k / 380);
  }
  private muzzle(x: number, y: number, z: number, dx: number, dz: number): void {
    this.fx.light(x, y, z, 0.16, 13);
    this.fx.add.add({ type: 1, x, y, z, size: 0.75, life: 0.09, r: 2, g: 1.2, b: 0.5, a: 1 });
    for (let i = 0; i < 4; i++)
      this.fx.puff(
        x + dx * i * 0.35,
        y + rand(-0.05, 0.12),
        z + dz * i * 0.35,
        dx * rand(0.5, 2.2) + 0.35,
        dz * rand(0.5, 2.2) + 0.1,
        rand(0.35, 0.7),
        0.12,
        0.62,
        rand(3, 5.5)
      );
    this.audio.at('gun', x, z, 1.7, rand(0.88, 1.1));
  }
  /** 自分に刃や弾が届いた */
  struck(s: Strike, by: Attacker): StrikeResult {
    if (this.mode !== 'play' && this.mode !== 'execute') return 'miss';
    const p = this.player,
      A = this.audio,
      c = this.cam,
      P = this.vm,
      res = p.receive(s, by.x, by.z, by.yaw);
    if (res !== 'miss') p.hot = 0;
    if (res === 'deflect' || res === 'block' || res === 'mikiri') p.met = 0;
    switch (res) {
      case 'deflect': {
        this.chain++;
        const q = this.contact(s.dir, this.edgeOf(by)),
          big = (s.heavy ? 1.35 : 1) * (by.id < 0 ? 0.85 : 1.1);
        this.fx.deflect(q.x, q.y, q.z, c.cam.position, -s.dir, big);
        A.play('deflect', 1, 1 + Math.min(this.chain, 6) * 0.018, 0.4, -s.dir * 0.25);
        A.play('ring', 0.28 * big, 1 + Math.min(this.chain, 6) * 0.03, 0.6);
        this.stop(HITSTOP.deflect);
        c.shake(0.55 * big);
        c.fovK.kick(-68 * big);
        c.roll.kick(s.dir * 1.05 * big);
        c.pitchK.kick(0.42 * big);
        this.imp = 0.18 * big;
        this.white = 0.12;
        P.to(s.dir > 0 ? 'parryL' : s.dir < 0 ? 'parryR' : 'parryT', 0.025);
        P.jolt(s.dir * 1.6, 0.9, 2.5 * big, s.dir * 3.4);
        this.quiet = 0.2;
        buzz(24);
        this.hud.chain(this.chain);
        this.fx.cutFog(c.ex, c.ey - 0.3, c.ez, -Math.sin(p.yaw), -Math.cos(p.yaw), 9, 2.6, 1.6, 2);
        this.wire?.act('parry');
        break;
      }
      case 'block': {
        this.chain = 0;
        const q = this.contact(s.dir, this.edgeOf(by));
        this.fx.sparks(q.x, q.y, q.z, 0, 0.1, 0, 0.55, 0.7);
        A.play(p.arm === 'katana' ? 'guard' : 'wood', 0.9, 1, 0.2);
        this.stop(HITSTOP.block);
        c.shake(0.3);
        c.pitchK.kick(0.5);
        P.jolt(s.dir * 0.7, -0.5, 1.9, s.dir * 1.2);
        buzz(12);
        break;
      }
      case 'break': {
        this.chain = 0;
        const q = this.contact(s.dir, this.edgeOf(by));
        this.fx.sparks(q.x, q.y, q.z, 0, 0.1, 0, 1);
        A.play('break', 0.8, 1.15, 0.4);
        this.stop(HITSTOP.hurt);
        c.shake(0.9);
        c.roll.kick(-1.5);
        P.to('broken', 0.1);
        this.hud.toast('構えを崩された', '#ffb49a');
        buzz(80);
        break;
      }
      case 'hit':
      case 'dead': {
        this.chain = 0;
        this.hurt = 1;
        this.blood = Math.min(1, this.blood + s.hp / 70);
        this.lastHurt = by;
        this.gun.interrupt();
        this.gun.hold(false);
        const q = this.contact(s.dir, this.edgeOf(by));
        this.fx.ink(q.x, q.y - 0.1, q.z, 0, 0.1, 0, 12);
        A.play('hurt', 1, 1, 0.2);
        A.play('hit', 0.6);
        this.stop(HITSTOP.hurt);
        c.shake(1);
        c.roll.kick(s.dir * 2.5 + (s.kind === 'shot' ? 1.6 : 0));
        c.yawK.kick(-s.dir * 1.2);
        c.pitchK.kick(-0.9);
        this.imp = 0.14;
        P.jolt(-s.dir, -1.6, 1.2, -2);
        buzz(90);
        this.wire?.act('hurt');
        if (res === 'dead') this.die(by);
        break;
      }
      case 'mikiri': {
        this.chain++;
        this.hud.toast('見切り', '#ffe7b0');
        A.play('mikiri', 1, 1, 0.45);
        this.stop(HITSTOP.mikiri);
        c.fovK.kick(-105);
        c.shake(0.4);
        c.dipK.kick(2.2);
        this.imp = 0.2;
        P.to('press', 0.06);
        const b = this.edgeOf(by);
        this.fx.sparks(b.x, b.y, b.z, 0, 0.4, 0, 0.9);
        this.fx.dust(b.x, b.z, 5, 0.2);
        buzz([30, 20, 50]);
        const l = Math.hypot(by.x - p.x, by.z - p.z);
        if (l > 1.7) {
          p.vx += ((by.x - p.x) / l) * 6;
          p.vz += ((by.z - p.z) / l) * 6;
        }
        break;
      }
      case 'leap':
        this.hud.toast('跳び越し', '#ffe7b0');
        this.stop(2);
        A.play('swing3', 0.4, 0.8);
        break;
      case 'evade':
        A.play(s.kind === 'shot' ? 'zip' : 'swing3', 0.4, 1.1);
        this.chain = 0;
        break;
      default:
        break;
    }
    return res;
  }
  private swingStart(d: SlashDef): void {
    const A = this.audio,
      n = d.clip,
      rip = !!d.riposte,
      big = !!d.heavy,
      p = this.player;
    p.hot = p.met = 0;
    this.blade = { seen: new Set(), left: d.cleave, touch: false };
    this.vm.play(d.clip, rip ? 0.03 : 0.05, this.vm.hitAt(d.clip) / (d.active + p.tempo));
    if (rip) this.vm.tint(1.9, 1.35, 0.62, 1.6);
    else if (big) this.vm.tint(1.15, 1.2, 1.3, 1.25);
    else this.vm.tint(1.05, 1.15, 1.3, 1);
    A.play(
      big ? 'swing3' : n === 'slash2' ? 'swing2' : 'swing1',
      rip ? 0.75 : 0.52,
      rip ? 1.12 : d.thrust ? 1.25 : 1,
      0.14,
      -d.dir * 0.2,
      Math.max(0, d.active + p.tempo - 5) * F
    );
    this.cam.roll.kick(d.roll * 26);
    this.cam.yawK.kick(d.roll * 9);
    if (!d.dir) this.cam.pitchK.kick(d.thrust ? -0.12 : -0.55);
    if (rip) {
      this.cam.fovK.kick(40);
    }
    if (this.aid === 2) this.aimAt(d.reach + 1.7, this.input.touch ? 0.15 : 0.82);
    this.wire?.swing(d);
  }
  /** 近くの敵へ体を向ける手助け */
  private aimAt(r: number, cos: number): void {
    if (this.focus) return;
    const p = this.player,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw),
      m = this.army.nearest(p.x, p.z, s, c, r, cos, p.side);
    let b: { x: number; z: number } | null = m,
      d = m ? Math.hypot(m.x - p.x, m.z - p.z) : 1e9;
    for (const f of this.war.fighters) {
      if (f.side === p.side) continue;
      const x = f.x - p.x,
        z = f.z - p.z,
        l = Math.hypot(x, z);
      if (l < r + 0.6 && l < d + 0.8 && (x * s + z * c) / Math.max(l, 0.1) > cos) {
        b = f;
        d = l;
      }
    }
    if (b) this.assist = { x: b.x, z: b.z, t: 0.26 };
  }
  /** 刃が k0 から k1 まで走った間に触れた体を、触れる順に斬る。敵か味方かは刃には分からない。受け止められたら、そこで止まる */
  private playerStrike(d: SlashDef, k0: number, k1: number): void {
    const p = this.player,
      B = this.blade,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw),
      H = this.cam,
      guest = !!this.wire?.guest;
    let hits = 0,
      clang = false;
    if (B.left > 0) {
      const P = part(pathOfCut(d), k0, k1),
        L: { k: number; m?: Soldier; g?: General }[] = this.army
          .along(P, p.x, p.z, p.face)
          .map(m => ({ k: meets(P, p.x, p.z, p.face, m.x, m.z), m }));
      for (const g of this.war.gens) {
        const k = g.vulnerable ? meets(P, p.x, p.z, p.face, g.x, g.z, 0.06) : -1;
        if (k >= 0) L.push({ k, g });
      }
      for (const r of this.remotes) if (r.alive && meets(P, p.x, p.z, p.face, r.x, r.z, 0.1) >= 0) B.touch = true;
      const side = d.dir * 0.7,
        ax = s * 0.7 + c * side,
        az = c * 0.7 - s * side,
        l = Math.hypot(ax, az) || 1,
        dx = ax / l,
        dz = az / l,
        pw = d.heavy ? 2.6 : 1.7;
      for (const { m, g } of L.sort((a, b) => a.k - b.k)) {
        const o = m ?? g!;
        if (B.left <= 0) break;
        if (B.seen.has(o)) continue;
        B.seen.add(o);
        if (m) {
          const own = m.side === p.side,
            h: CutHit = {
              m,
              how: own
                ? this.army.graze(!!d.heavy)
                : this.army.answer(m, p, !!d.heavy, !!d.riposte, Math.max(p.same, Math.floor(p.heat) - 3))
            };
          B.touch = true;
          if (guest) this.wire!.cut([h], dx, dz, pw);
          this.army.cut([h], dx, dz, p, pw);
          this.cutFx(h, s, c, p.side);
          if (own) this.slip(h.how === 'cut' ? '味方を斬った' : '味方に当たった');
          if (h.how === 'parry') {
            B.left = 0;
            p.clash();
            clang = true;
            this.vm.jolt(d.dir * 0.4, 0.3, 0.9, -d.dir * 0.8);
          } else {
            B.left--;
            hits++;
          }
          continue;
        }
        const q = g!,
          own = q.side === p.side,
          r = guest ? this.guess(q, d) : q.slashed(d, d.dir, p);
        if (r === 'none') continue;
        B.touch = true;
        if (own) this.slip('味方に当たった');
        else {
          this.offend(q);
          this.rival = q;
          this.rivalT = 5;
        }
        this.slashFx(q, d, r);
        if (r === 'guard' || r === 'deflected') {
          B.left = 0;
          clang = true;
          if (r === 'guard') p.clash();
        } else {
          B.left--;
          hits++;
        }
      }
    }
    if (hits || clang) {
      p.bite(!!d.heavy);
      this.stop(d.riposte ? 6 : clang ? HITSTOP.block : HITSTOP.hit);
      H.shake(d.riposte ? 0.42 : 0.22);
      this.imp = Math.max(this.imp, d.riposte ? 0.16 : 0.06);
      if (d.riposte) {
        H.fovK.kick(-34);
        this.fx.cutFog(H.ex, H.ey - 0.35, H.ez, s, c, 16, 3.4, 2.6, 4);
      }
      buzz(clang ? 10 : 18);
    }
    if (k1 > 0.999 && !B.touch) p.whiff();
  }
  /** 味方に刃や弾を当てた */
  slip(t: string): void {
    this.hud.toast(t, '#a9cbf0');
    buzz([14, 30, 14]);
    this.once(
      'slip',
      '刃は味方にも当たる。横に味方がいる時は、*突き*か、*下がりながら*のまっすぐな一太刀で',
      '刃は味方にも当たる。横に味方がいる時は、*突き*か、*S*で下がりながらのまっすぐな一太刀で',
      7
    );
  }
  /** 大将の返事を待つ間、見た目だけ先に決める */
  private guess(g: General, d: SlashDef): 'guard' | 'hit' {
    this.wire!.slash(g, d, d.dir);
    return ['idle', 'approach', 'guard', 'taunt'].includes(g.state) ? 'guard' : 'hit';
  }
  private cutFx(h: CutHit, s: number, c: number, side: Side): void {
    const m = h.m,
      y = m.y + 1.2;
    if (h.how === 'reel' && m.side === side) {
      this.fx.ink(m.x - s * 0.1, y, m.z - c * 0.1, s * 0.3, 0.2, c * 0.3, 5);
      this.audio.at('hit', m.x, m.z, 0.7, rand(1, 1.1), 20);
    } else if (h.how === 'cut') {
      this.fx.ink(m.x - s * 0.1, y, m.z - c * 0.1, s * 0.5, 0.3, c * 0.5, 12);
      this.audio.at('hit', m.x, m.z, 1, rand(0.92, 1.08), 20);
    } else {
      this.fx.sparks(m.x - s * 0.55, y + 0.1, m.z - c * 0.55, -s * 0.3, 0.2, -c * 0.3, 0.5, 0.8);
      this.audio.at('wood', m.x, m.z, 1.1, rand(0.9, 1.1), 20);
    }
  }
  slashFx(f: Fighter, d: SlashDef, res: 'none' | 'hit' | 'guard' | 'deflected' | 'broken'): void {
    const p = this.player,
      A = this.audio,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw),
      q = this.chestOf(f),
      H = this.cam,
      blade = (k: number) => (f instanceof General ? f.blade(k) : q.clone()),
      rx = Math.cos(p.yaw),
      rz = -Math.sin(p.yaw);
    if (res === 'guard') {
      const b = blade(0.45).lerp(q, 0.25);
      this.fx.sparks(b.x, b.y, b.z, -s * 0.3, 0.2, -c * 0.3, d.riposte ? 1.3 : 0.65, 0.8);
      A.play('guard', 0.8, d.riposte ? 0.92 : 1.08, 0.2);
      A.play('clang', 0.3);
      this.vm.jolt(d.dir * 0.5, 0.2, 0.7, -d.dir * 0.7);
    } else if (res === 'deflected') {
      const b = blade(0.5).lerp(q, 0.2);
      this.fx.deflect(b.x, b.y, b.z, H.cam.position, d.dir);
      A.play('deflect', 0.9, 0.86, 0.4);
      this.stop(HITSTOP.deflect);
      H.shake(0.42);
      H.roll.kick(d.dir * 1.3);
      H.fovK.kick(-30);
      this.vm.to('recoil', 0.04);
      this.vm.jolt(-d.dir * 1.2, 1.4, 2.2, d.dir * 3);
      p.repelled();
      this.hud.toast('弾かれた', '#cfe0f2');
      buzz(30);
      this.wire?.act('recoil');
    } else if (res === 'hit' || res === 'broken') {
      const o = -d.dir * 0.5;
      this.fx.ink(q.x - s * 0.12, q.y, q.z - c * 0.12, rx * o - s * 0.25, 0.25, rz * o - c * 0.25, d.heavy ? 30 : 20);
      A.play('hit', 1, d.riposte ? 0.88 : 1, 0.18);
      if (d.riposte) this.fx.sparks(q.x - s * 0.3, q.y + 0.1, q.z - c * 0.3, -s * 0.3, 0.2, -c * 0.3, 0.9);
    }
  }
  private die(by: Attacker): void {
    const p = this.player;
    this.onThreat();
    this.setMode('dead');
    p.rec.deaths++;
    p.rec.losses++;
    this.war.mourn(p.side);
    this.input.enabled = false;
    this.input.release();
    this.hud.live(false);
    this.hud.show('foe', false);
    this.hud.mark(false);
    this.audio.play('execute', 0.6, 0.7, 0.7);
    this.slow = 0.3;
    this.hud.hint(null);
    this.hud.feed(`自分、${by.name}に討たれる`, 'bad');
    const g = by instanceof General ? by : null;
    if (g) {
      g.rec.kills++;
      g.rec.wins++;
    }
    this.wire?.died(by);
  }
  /** 次の武者として戦列に戻る */
  rejoin(host = -1): void {
    this.hud.hideFin();
    this.hurt = this.blood = 0;
    if (host >= 0) this.war.mine = host;
    this.stand(this.player.id - 10);
    this.roam = 0;
    this.hud.fadeTo(1, 0);
    this.hud.fadeTo(0, 1.1);
    this.play();
    this.input.lockPointer();
  }
  /** 出直せる所：いまの隊を先頭に、近い順 */
  private places(): { host: number; name: string; note: string }[] {
    const w = this.war,
      p = this.player;
    if (w.kind !== 'open') return [];
    const L = w
      .allies(p.side)
      .sort(
        (a, b) => Number(b.i === w.mine) - Number(a.i === w.mine) || Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)
      );
    return L.slice(0, 5).map(h => ({
      host: h.i,
      name: h.def.name,
      note:
        h.at >= 0
          ? `${PLACES[h.at]!.name}${h.state === 'fight' ? '・交戦中' : ''}`
          : h.to >= 0
            ? `${PLACES[h.to]!.name}へ進軍中`
            : h.i === KOBAYAKAWA
              ? '松尾山'
              : ''
    }));
  }
  /** 友人の刀で止めを刺された */
  executed(by: Attacker): void {
    const p = this.player;
    if (!p.alive) return;
    p.v.hp = 0;
    p.act = 'dead';
    this.hurt = this.blood = 1;
    this.die(by);
  }

  // ---- 討ち取り ----
  /** 印の出ている相手 */
  private downed(): General | Remote | null {
    const p = this.player,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw);
    let b: General | Remote | null = null,
      d = 4.8;
    for (const f of [...this.war.gens, ...this.remotes]) {
      if (f.side === p.side || !f.downed || (f instanceof General && f.f < 14)) continue;
      const x = f.x - p.x,
        z = f.z - p.z,
        l = Math.hypot(x, z);
      if (l < d && (x * s + z * c) / Math.max(l, 0.1) > 0.35) {
        d = l;
        b = f;
      }
    }
    return b;
  }
  private startExecute(f: General | Remote): void {
    const p = this.player;
    this.prey = f;
    if (f instanceof General) f.claim = p;
    this.setMode('execute');
    this.ex = 0;
    p.act = 'execute';
    p.f = 0;
    this.input.release();
    const H = this.hud;
    H.hush();
    H.mark(false);
    H.hint(null);
    H.live(false);
    H.bars(true);
    H.show('foe', false);
    H.show('war', false);
    if (this.vm.arm !== 'katana') this.vm.swap('katana', true);
    this.vm.tint(1.15, 1.2, 1.3, 1.4);
    this.vm.play('execute', 0.06);
    this.audio.play('step', 0.8, 0.9);
    this.audio.play('draw', 0.4, 1.3);
    this.cam.fovK.t = -15;
    this.audio.music('none');
    this.wire?.exec(f, false);
  }
  /** 討ち取り：懐へ踏み込み、突き、抜きざまの一閃 */
  private stepExecute(): void {
    const f = this.prey!,
      p = this.player,
      n = ++this.ex,
      dx = f.x - p.x,
      dz = f.z - p.z,
      l = Math.max(Math.hypot(dx, dz), 0.01),
      A = this.audio,
      C = this.cam,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw);
    if (n <= 17) {
      const w = 1.22,
        k = smooth(0, 17, n) * 0.34;
      p.x += (dx / l) * (l - w) * k;
      p.z += (dz / l) * (l - w) * k;
    }
    if (f instanceof General && n < 59 && f.state === 'broken') f.f = Math.min(f.f, 100);
    const q = f.chest();
    if (n === 17) {
      f.impale();
      this.stop(HITSTOP.execute);
      A.play('execute', 1, 1, 0.5);
      A.play('hit', 0.8);
      this.ink = 1;
      this.white = 0.55;
      this.imp = 0.3;
      C.shake(0.8);
      this.fx.ink(q.x, q.y, q.z, -s * 0.3, 0.3, -c * 0.3, 30);
      buzz([60, 40, 90]);
    }
    if (n === 40) A.play('draw', 0.3, 1.1);
    if (n === 57) A.play('swing3', 0.9, 1.05, 0.4);
    if (n === 59) {
      this.stop(HITSTOP.execute);
      if (f instanceof General && !this.wire?.guest) f.fall(p);
      this.wire?.exec(f, true);
      this.hud.say(p.name, `${f.name}、討ち取ったり`, true, 2.6);
      A.play('execute', 0.9, 1.2, 0.6);
      A.play('hit', 0.9);
      C.shake(1);
      C.roll.kick(-2.4);
      this.imp = 0.24;
      this.ink = Math.max(this.ink, 0.8);
      this.fx.ink(q.x, q.y + 0.1, q.z, Math.cos(p.yaw) * -0.8, 0.45, Math.sin(p.yaw) * 0.8, 44);
      this.fx.cutFog(C.ex, C.ey - 0.4, C.ez, s, c, 48, 8, 9);
      this.slow = 0.25;
    }
    if (n === 74) C.fovK.t = 0;
    if (n >= 104) {
      this.hud.bars(false);
      this.prey = null;
      p.act = 'idle';
      p.duel = null;
      this.focus = null;
      if (this.war.phase === 'over') this.finale();
      else this.play();
      this.hud.say(null);
    }
  }

  // ---- 火縄銃 ----
  private wireGun(): void {
    const A = this.audio,
      G = this.gun;
    G.onEvent = e => {
      const p = this.player;
      switch (e) {
        case 'open':
          A.play('lid', 0.5);
          break;
        case 'shut':
          A.play('lid', 0.4, 0.85);
          break;
        case 'click':
          A.play('lock', 0.7);
          break;
        case 'pan': {
          const m = this.muzzleAt(0.35);
          this.fx.add.add({ type: 1, x: m.x, y: m.y, z: m.z, size: 0.16, life: 0.09, r: 2, g: 1.3, b: 0.6, a: 0.9 });
          this.fx.puff(m.x, m.y + 0.05, m.z, 0.2, 0.1, 0.12, 0.1, 0.5, 1.6);
          this.white = 0.06;
          A.play('fizz', 0.5);
          break;
        }
        case 'bang':
          this.shoot();
          break;
        case 'dud':
          A.play('fizz', 0.3, 0.7);
          this.hud.toast('不発', '#cfe0f2');
          this.hud.hint('火縄が口薬に移らなかった。火縄を付け直す', 4);
          break;
        case 'flash':
          A.play('fizz', 0.7, 1.1);
          this.hud.toast('不発', '#cfe0f2');
          this.hud.hint('口薬だけが燃えた。火皿に盛り直す', 4);
          break;
        case 'empty':
          this.hud.toast('早合が尽きた', '#ffb49a');
          break;
        case 'done':
          A.play('lid', 0.5, 1.1);
          this.hud.toast('込め終わり', '#ffe7b0');
          break;
        case 'step': {
          const k = LOAD[G.step]!.k;
          if (k === 'pour') A.play('pour', 0.5, 1, 0.1, 0.1, 0.2);
          else if (k === 'ram') for (let i = 0; i < 5; i++) A.play('ram', 0.5, 0.9 + i * 0.04, 0.15, 0.1, 0.22 + i * 0.5);
          else if (k === 'draw' || k === 'back') A.play('ram', 0.3, 1.4, 0.1, 0.1, 0.15);
          else if (k === 'prime') {
            A.play('lid', 0.4, 1.05, 0.1, 0, 0.2);
            A.play('pour', 0.25, 1.4, 0.1, 0.1, 1.1);
          } else if (k === 'match') A.play('blow', 0.5, 1, 0.1, 0, 0.5);
          else A.play('cloth', 0.3);
          break;
        }
      }
      void p;
    };
  }
  private muzzleAt(k: number): THREE.Vector3 {
    const c = this.cam.cam;
    return new V3(0.02, -0.06, -k).applyQuaternion(c.quaternion).add(c.position);
  }
  /** 弾の散り。腰だめと歩きながら、息が上がっている時は大きい */
  private spread(): number {
    const p = this.player;
    return 0.0045 + p.spd * 0.007 + (1 - this.gun.aim) * 0.055 + p.wind.pant * 0.012;
  }
  private shoot(): void {
    const p = this.player,
      C = this.cam,
      c = C.cam,
      A = this.audio,
      m = this.muzzleAt(1.25),
      d = new V3(0, 0, -1).applyQuaternion(c.quaternion),
      w = this.spread(),
      R = () => (Math.random() + Math.random() - 1) * w;
    d.x += R();
    d.y += R();
    d.z += R();
    d.normalize();
    p.rec.shots++;
    p.hot = 0;
    if (p.duel) this.offend(p.duel, true);
    A.play('gun', 1, 1, 0.7);
    A.play('gun', 0.5, 0.6, 0.8, 0, 0.05);
    this.fx.light(m.x, m.y, m.z, 0.2, 15);
    this.fx.add.add({ type: 1, x: m.x, y: m.y, z: m.z, size: 0.5, life: 0.07, r: 2, g: 1.3, b: 0.6, a: 1 });
    this.fx.add.add({ type: 7, x: m.x + d.x * 0.3, y: m.y, z: m.z + d.z * 0.3, size: 0.5, life: 0.06, r: 2, g: 1.4, b: 0.7, a: 1 });
    for (let i = 0; i < 16; i++)
      this.fx.add.add({
        type: 0,
        x: m.x,
        y: m.y,
        z: m.z,
        vx: d.x * rand(4, 13) + rand(-1.4, 1.4),
        vy: d.y * 8 + rand(-1.2, 1.4),
        vz: d.z * rand(4, 13) + rand(-1.4, 1.4),
        grav: 5,
        drag: 3,
        size: rand(0.004, 0.009),
        life: rand(0.12, 0.34),
        r: 2,
        g: 1.2,
        b: 0.4,
        a: 1
      });
    for (let i = 0; i < 14; i++)
      this.fx.puff(
        m.x + d.x * (0.5 + i * 0.3) + rand(-0.2, 0.2),
        m.y - 0.05 + rand(-0.12, 0.2),
        m.z + d.z * (0.5 + i * 0.3) + rand(-0.2, 0.2),
        d.x * rand(0.2, 1.6) + 0.3,
        d.z * rand(0.2, 1.6) + 0.1,
        rand(0.4, 0.85),
        0.05,
        0.8,
        rand(2.6, 5.2)
      );
    this.white = 0.12;
    C.shake(0.75);
    C.pitchK.kick(1.15);
    C.fovK.kick(26);
    this.vm.jolt(0.1, 0.5, 2.6, 0.6);
    buzz(70);
    // 弾道：霧の中を見通せる距離ならほぼ直線
    let best = 160,
      hs: Soldier | null = null,
      hf: Fighter | null = null;
    const e = c.position,
      test = (x: number, y: number, z: number, r: number, h: number): number => {
        const a = x - e.x,
          b = z - e.z,
          l = Math.hypot(d.x, d.z) || 1,
          t = (a * d.x + b * d.z) / l;
        if (t < 0.5 || Math.abs(a * d.z - b * d.x) / l > r) return 1e9;
        const yy = e.y + (d.y / l) * t;
        return yy > y + 0.05 && yy < y + h ? t : 1e9;
      };
    for (const u of this.army.line)
      for (const s of u.men) {
        if (s.mode === 'dead' || s.mode === 'hidden') continue;
        const t = test(s.x, s.y, s.z, 0.27, 1.72 * BODY);
        if (t < best) {
          best = t;
          hs = s;
          hf = null;
        }
      }
    for (const f of this.war.fighters) {
      if (f === p) continue;
      const t = test(f.x, f.y, f.z, 0.32, 1.85 * BODY);
      if (t < best) {
        best = t;
        hf = f;
        hs = null;
      }
    }
    if (!hs && !hf)
      for (let t = 2; t < best; t += 2)
        if (e.y + d.y * t < this.world.h(e.x + d.x * t, e.z + d.z * t)) {
          best = t;
          break;
        }
    this.wire?.shot(m.x, m.y, m.z, d.x, d.y, d.z, hs ? { soldier: hs.id } : hf ? { fighter: hf.id } : null);
    this.later(best / 380, () => {
      const x = e.x + d.x * best,
        z = e.z + d.z * best;
      const own = (hs?.side ?? hf?.side) === p.side;
      if (own) this.slip('味方を撃った');
      else if (hs || hf) {
        this.hitT = 0.28;
        this.audio.play('cloth', 0.6, 1.6);
      }
      if (hs) {
        if (!this.wire?.guest) this.army.kill(hs, d.x, d.z, p, 2.4);
        else this.army.kill(hs, d.x, d.z, p, 2.4);
        this.audio.at('hit', x, z, 1);
      } else if (hf instanceof General) {
        this.fx.ink(x, hf.y + 1.2, z, d.x * 0.4, 0.3, d.z * 0.4, 18);
        this.audio.at('hit', x, z, 1.2);
        if (!own) this.offend(hf);
        if (!this.wire?.guest) hf.shot(SHOT_HP, p);
      } else if (!hf && best < 150) this.fx.dust(x, z, 4, 0.3);
    });
  }

  // ---- 入力 ----
  private command(c: Command): void {
    const p = this.player,
      G = this.gun,
      gun = p.arm === 'teppo';
    if (c.type === 'lock') {
      this.toggleLock();
      return;
    }
    if (c.type === 'attack' || (c.type === 'guardUp' && c.tap)) {
      const q = this.downed();
      if (q && p.act !== 'stagger' && p.act !== 'hurt') {
        this.input.queue.length = 0;
        this.startExecute(q);
        return;
      }
    }
    if (c.type === 'act') {
      const h = this.hail;
      if (h && p.canAct) {
        this.callOut(h.f, h.answer);
        return;
      }
      const L = this.loot;
      if (!L || !p.canAct) return;
      this.assist = { x: L.m.x, z: L.m.z, t: 0.3 };
      p.command(c);
      this.later(0.2, () => this.takeArm(L));
      return;
    }
    if (c.type === 'arm') {
      if (c.n === 1 ? p.arm !== 'katana' : p.arm === 'katana') p.command({ type: 'swap' });
      return;
    }
    if (c.type === 'load') {
      if (gun && p.canAct) G.reload();
      return;
    }
    if (gun && p.alive) {
      // FPS と同じ：狙う（右クリックは押している間、画面のボタンは入り切り）、撃つ、弾込め
      if (c.type === 'attack') {
        if (p.canAct) G.pull();
        return;
      }
      if (c.type === 'guardDown') {
        if (!G.ready) {
          if (p.canAct) G.reload();
        } else G.hold(c.btn ? !G.aiming : true);
        return;
      }
      if (c.type === 'guardUp') {
        if (!c.btn) G.hold(false);
        return;
      }
    }
    if (c.type === 'guardDown' && this.aid === 2) this.faceThreat();
    p.command(c);
  }
  /** 突いてくる相手へ体を向ける */
  private faceThreat(): void {
    if (this.focus) return;
    const p = this.player;
    let b: { x: number; z: number } | null = null,
      d = 4.4;
    for (const m of this.army.line[1 - p.side]!.men)
      if (m.mode === 'stab' && m.ft === p) {
        const l = Math.hypot(m.x - p.x, m.z - p.z);
        if (l < d) {
          d = l;
          b = m;
        }
      }
    if (b) this.assist = { x: b.x, z: b.z, t: 0.2 };
  }
  private toggleLock(): void {
    if (this.pinned) {
      this.pinned = false;
      return;
    }
    this.focus = this.player.duel ?? this.nearFoe(16);
    this.pinned = !!this.focus;
  }
  private nearFoe(r: number): Fighter | null {
    const p = this.player,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw);
    let b: Fighter | null = null,
      k = 1e9;
    for (const f of this.war.fighters) {
      if (f.side === p.side) continue;
      const x = f.x - p.x,
        z = f.z - p.z,
        l = Math.hypot(x, z);
      if (l > r) continue;
      const q = l * (1.7 - (x * s + z * c) / Math.max(l, 0.1));
      if (q < k) {
        k = q;
        b = f;
      }
    }
    return b;
  }
  /** 奪う・拾う */
  private takeArm(L: Loot): void {
    const p = this.player,
      m = L.m;
    if (!p.alive || m.kind === Kind.None || Math.hypot(m.x - p.x, m.z - p.z) > 3) return;
    const dx = m.x - p.x,
      dz = m.z - p.z,
      l = Math.hypot(dx, dz) || 1,
      gun = L.arm === 'teppo';
    this.wire?.loot(m);
    this.army.disarm(m, dx / l, dz / l);
    if (gun) {
      if (p.arm === 'teppo' || p.other === 'teppo') {
        this.gun.rounds = Math.min(12, this.gun.rounds + 4);
        this.hud.toast('早合を得た', '#ffe7b0');
        this.audio.play('cloth', 0.5);
        return;
      }
      this.gun.reset(4 + Math.floor(Math.random() * 3), L.how === '奪う' && m.load <= 0);
    }
    p.gain(L.arm);
    this.hud.toast(`${ARM_NAME[L.arm]}を${L.how === '奪う' ? '奪った' : '拾った'}`, '#ffe7b0');
    this.audio.play('guard', 0.5, 0.8);
    this.stop(2);
    if (gun && !this.gun.ready) this.once('load', '*弾込め*の印を押すと、九つの手順で弾を込める', '*R*で*弾込め*を始める', 6);
  }

  // ---- 1/60秒 ----
  private step(): void {
    const p = this.player,
      I = this.input;
    this.t += F;
    for (const q of this.pend) q.t -= F;
    const due = this.pend.filter(q => q.t <= 0);
    if (due.length) {
      this.pend = this.pend.filter(q => q.t > 0);
      for (const q of due) q.f();
    }
    const q = I.queue;
    while (q.length) this.command(q.shift()!);
    if (this.mode === 'execute') this.stepExecute();
    this.wire?.step();
    if (this.mode !== 'title') this.war.step();
    for (const r of this.remotes) r.sim();
    // ねらう相手
    const far = (f: Fighter, r: number) => !f.alive || Math.hypot(f.x - p.x, f.z - p.z) > r;
    if (this.pinned && (!this.focus || far(this.focus, 17) || (p.duel && p.duel !== this.focus))) this.pinned = false;
    this.rivalT -= F;
    if (this.rival && (this.rivalT <= 0 || far(this.rival, 9))) this.rival = null;
    if (!this.pinned) this.focus = this.mode === 'play' ? (p.duel ?? this.rival) : null;
    const f = this.focus;
    if (f && !far(f, 6)) p.target = { x: f.x, z: f.z, r: 1.1 };
    else {
      const m = this.mode === 'play' ? this.army.nearest(p.x, p.z, -Math.sin(p.yaw), -Math.cos(p.yaw), 4.4, 0.5, p.side) : null;
      p.target = m ? { x: m.x, z: m.z, r: 0 } : null;
    }
    p.tempo = f?.human ? 7 : 0;
    p.aid = this.aid;
    this.shoulder();
    p.aiming = p.arm === 'teppo' && this.gun.aiming && this.gun.ready;
    p.heavy = p.arm === 'teppo' ? (this.gun.loading ? 0.8 : this.gun.aiming ? 0.7 : 0) : 0;
    if (this.mode !== 'title') this.bounds();
    p.sim(I.enabled ? I.x : 0, I.enabled ? I.y : 0, I.dash);
    if (this.mode !== 'title') this.war.apart();
    if (p.arm === 'teppo') {
      if (p.sprint > 0.4 && this.gun.loading) this.gun.interrupt();
      this.gun.sim(this.atm.rain);
    }
    if (this.mode === 'play') {
      this.lootT -= F;
      if (this.lootT <= 0) {
        this.lootT = 0.12;
        this.canPin = !!this.nearFoe(14);
        this.foes = !!this.army.nearest(p.x, p.z, 0, 1, 10, -1, p.side) || !!this.nearFoe(14);
        if (!p.duel)
          for (const g of this.war.gens)
            if (g.side !== p.side && g.alive && g.foe === p && g.dist(p.x, p.z) < 7) {
              this.rival = g;
              this.rivalT = Math.max(this.rivalT, 1.2);
            }
        this.loot = p.canAct && !p.airborne ? this.army.loot(p.x, p.z, -Math.sin(p.yaw), -Math.cos(p.yaw), p.side) : null;
        if (this.loot && this.loot.arm === p.arm && p.arm !== 'teppo') this.loot = null;
        this.hail = this.findHail();
        if (this.hail?.answer && this.hail.f.human && (this.heard?.f !== this.hail.f || this.time - this.heard.t > 6))
          this.called(this.hail.f, p);
        if (this.hail && !this.hail.answer)
          this.once(
            'call',
            '敵の武将が近い。*名乗る*と一騎討ちを挑める。名乗らずに斬りかかってもよい',
            '敵の武将が近い。*E*で名乗ると一騎討ちを挑める。名乗らずに斬りかかってもよい',
            7
          );
      }
    }
    const at = (k: number) => this.t > k && this.lastT <= k;
    if (this.mode === 'intro') {
      if (at(1.5)) {
        this.vm.to('idle', 0.9);
        this.audio.play('draw', 0.55, 1, 0.4);
      }
      if (at(0.8)) {
        const h = this.war.field.hosts[this.war.mine]!;
        this.hud.goal(this.war.kind === 'open' ? `慶長五年九月十五日　${h.def.name}の陣` : '慶長五年九月十五日　関ヶ原の決戦');
      }
      if (at(1.8))
        this.hud.hint(`*${this.war.chief((1 - p.side) as Side).name}*を討てば勝ち。${this.war.chief(p.side).name}が討たれたら負け`, 5.4);
      if (this.t > 4) this.play();
    } else if (this.mode === 'dead') {
      if (at(1.5) && this.war.phase !== 'over')
        this.hud.dead(
          this.lastHurt?.name ?? '敵',
          this.war.chief(p.side).name,
          this.places(),
          i => this.rejoin(i),
          () => this.onQuit()
        );
    } else if (this.mode === 'ending') {
      for (const k of [1.2, 2.7, 4.2])
        if (at(k) && this.war.winner === p.side) this.audio.play('cheer', k > 4 ? 1.1 : 0.8, k > 4 ? 0.92 : 1, 0.8);
      if (at(7.5) && !this.ended) {
        this.ended = true;
        this.input.enabled = false;
        this.input.release();
        this.hud.show('war', false);
        this.hud.result(
          {
            win: this.war.winner === p.side,
            why: this.war.why,
            time: this.time - this.startedAt,
            rows: this.rows(),
            armies: SIDE_NAME,
            mine: p.side
          },
          () => this.onQuit()
        );
        this.onEnd();
      }
    }
    this.lastT = this.t;
    this.stride(F);
    this.breathe();
    // 自分の構えの見た目
    const v = this.vm;
    if (p.act === 'idle' || (p.act === 'step' && p.f > 10)) {
      if (this.quiet > 0) this.quiet -= F;
      else if (p.guardVisible) v.to('guard', 0.08);
      else if (p.sprint > 0.5 && p.spd > 3.6) v.to('run', 0.3);
      else if (this.mode !== 'intro' && !v.playing) v.to(this.war.phase === 'march' && p.spd > 0.6 ? 'low' : 'idle', 0.2);
    }
  }
  /** 歩ける所。合戦では盆地のどこへでも行ける（友人との共闘では、大将から離れすぎない）。会戦では一つの戦場の中 */
  private bounds(): void {
    const w = this.war,
      p = this.player;
    for (const f of this.camp.fires) {
      const x = p.x - f.x,
        z = p.z - f.z,
        d = Math.hypot(x, z);
      if (d < 0.8 && d > 0.01) {
        p.x = f.x + (x / d) * 0.8;
        p.z = f.z + (z / d) * 0.8;
      }
    }
    this.scenery.push(p);
    if (w.kind === 'open') {
      const e = Math.max(Math.abs(p.x), Math.abs(p.z));
      if (e > EDGE) {
        p.x = clamp(p.x, -EDGE, EDGE);
        p.z = clamp(p.z, -EDGE, EDGE);
        this.once('edge', 'ここから先は戦場の外', 'ここから先は戦場の外', 4);
      }
      const h = this.wire?.guest ? this.remotes.find(r => r.id === 10) : null;
      p.bound = h ? { x: h.x, z: h.z, r: 85 } : null;
      p.roam = this.mode === 'play' && this.roam > 1.5;
      return;
    }
    p.roam = false;
    p.bound = { x: w.center.x, z: w.center.z, r: w.phase === 'march' ? 70 : 40 };
    if (w.phase === 'march') {
      const a = VERSUS_START[p.side],
        [fx, fz] = w.front(p.side),
        s = (p.x - a.x) * fx + (p.z - a.z) * fz - w.reach;
      if (s > 0) {
        p.x -= fx * s * 0.3;
        p.z -= fz * s * 0.3;
      }
    }
  }
  private inh = false;
  /** 息づかい。上がるほど大きく速く聞こえ、冷えた朝は白く見える。限りまで動くと心の臓の音も聞こえる */
  private breathe(): void {
    const p = this.player,
      w = p.wind,
      A = this.audio;
    if (!p.alive || this.mode === 'intro' || this.mode === 'title') return;
    const k = w.ph % 1,
      inh = k < 0.42;
    if (inh !== this.inh) {
      this.inh = inh;
      const v = Math.max(w.pant - 0.2, 0);
      if (v > 0) {
        A.play(inh ? 'inhale' : 'exhale', 0.07 + v * 0.5, 0.92 + w.pant * 0.16 + rand(-0.03, 0.03));
        if (!inh && this.sky !== 'noon' && this.sky !== 'late' && this.sky !== 'clear') {
          const s = -Math.sin(p.yaw),
            c = -Math.cos(p.yaw),
            C = this.cam;
          for (let i = 0; i < 2; i++)
            this.fx.puff(
              C.ex + s * 0.34,
              C.ey - 0.17,
              C.ez + c * 0.34,
              s * rand(0.5, 0.9) + p.vx * 0.8,
              c * rand(0.5, 0.9) + p.vz * 0.8,
              rand(0.05, 0.09),
              0.86,
              0.05 + v * 0.09,
              rand(0.7, 1.1)
            );
        }
      }
    }
    const beat = w.pant > 0.7 || p.v.hpR < 0.3;
    if (beat && (this.beatT -= F) <= 0) {
      this.beatT = 60 / lerp(118, 176, Math.max(w.pant, 1 - p.v.hpR * 2));
      A.play('heart', 0.34);
      this.later(this.beatT * 0.36, () => A.play('heart', 0.2, 0.86));
    }
    if (this.mode === 'play' && w.v < 0.22)
      this.once(
        'wind',
        '息が上がった。*足を止めるか歩く*と戻る。切れると足が鈍り、体幹の戻りも遅い',
        '息が上がった。*足を止めるか歩く*と戻る。切れると足が鈍り、体幹の戻りも遅い',
        6
      );
  }
  private beatT = 0;
  /** 体のぶつかり合い。構えた敵の列は押し通れない。目の前が詰まっていれば踏み込めない */
  private shoulder(): void {
    const p = this.player,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw);
    p.near = 99;
    const see = (x: number, z: number): number => {
      const a = x - p.x,
        b = z - p.z,
        f = a * s + b * c,
        d = Math.hypot(a, b);
      if (f > 0 && Math.abs(a * c - b * s) < 0.45) p.near = Math.min(p.near, d);
      return d;
    };
    if (this.mode !== 'play' || !p.alive) return;
    for (const u of this.army.line)
      for (const m of u.men) {
        if (m.mode === 'dead' || m.mode === 'hidden' || Math.abs(m.x - p.x) > 3 || Math.abs(m.z - p.z) > 3) continue;
        const d = see(m.x, m.z);
        if (m.side !== p.side && d < 1 && d > 0.01 && m.mode !== 'stun' && m.mode !== 'flee') {
          const k = ((1 - d) * 0.45) / d;
          p.x += (p.x - m.x) * k;
          p.z += (p.z - m.z) * k;
        }
      }
    for (const f of this.war.fighters) if (f !== p) see(f.x, f.z);
  }
  /** 間合いの印。今の足さばきで出る一太刀が、踏み込めば敵に届くか（1）、刃筋に味方がいるか（2）。出さない時は -1 */
  private measure(): -1 | 0 | 1 | 2 {
    const p = this.player;
    if (!this.maai || this.mode !== 'play' || !p.alive || p.arm === 'teppo') return -1;
    const d = p.coming,
      P = pathOfCut(d),
      Q = pathOfCut(d, Math.max(0, d.lunge) * 0.9),
      hit = (q: Path, x: number, z: number) => meets(q, p.x, p.z, p.face, x, z) >= 0;
    let foe = false;
    for (const u of this.army.line)
      for (const m of u.men) {
        if (m.mode === 'dead' || m.mode === 'hidden' || Math.abs(m.x - p.x) > 5 || Math.abs(m.z - p.z) > 5) continue;
        if (m.side === p.side) {
          if (hit(P, m.x, m.z)) return 2;
        } else foe ||= hit(Q, m.x, m.z);
      }
    for (const f of this.war.fighters) {
      if (f === p) continue;
      if (f.side === p.side) {
        if (hit(P, f.x, f.z)) return 2;
      } else foe ||= hit(Q, f.x, f.z);
    }
    return foe ? 1 : 0;
  }
  /** 敵から離れて駆け続けているか（足が速くなる） */
  private stride(dt: number): void {
    const p = this.player,
      foe =
        this.army.closest((1 - p.side) as Side, p.x, p.z) < 26 ||
        this.war.fighters.some(f => f.side !== p.side && Math.hypot(f.x - p.x, f.z - p.z) < 22);
    this.roam = p.sprint > 0.8 && !foe ? this.roam + dt : 0;
  }

  // ---- 陣図 ----
  private mapView(): MapView {
    const p = this.player;
    return {
      me: { x: p.x, z: p.z, yaw: p.yaw, alive: p.alive },
      side: p.side,
      mates: this.remotes.filter(r => r.side === p.side && r.alive),
      aim: this.aim,
      war: this.war,
      time: this.time
    };
  }
  /** 陣図を開く。押した所が目印になる */
  openMap(): boolean {
    if (this.mode !== 'play') return false;
    this.map.show(this.mapView(), a => {
      this.aim = a;
      this.goals();
    });
    return true;
  }
  clearAim(): void {
    this.aim = null;
    this.goals();
    this.map.refresh(this.mapView());
  }
  /** 目印：隊に付けた時は、その隊を追う。着いたら消す */
  private track(): void {
    const a = this.aim,
      w = this.war,
      p = this.player;
    if (!a) return;
    if (a.host >= 0) {
      const h = w.field.hosts[a.host]!;
      if (h.state === 'gone') {
        this.aim = null;
        return;
      }
      a.x = h.x;
      a.z = h.z;
    }
    if (Math.hypot(a.x - p.x, a.z - p.z) < (a.host >= 0 ? 16 : 9)) {
      this.aim = null;
      this.goals();
    }
  }

  // ---- 表示1枚 ----
  frame(real: number): void {
    real = Math.min(real, 0.1);
    const A = this.audio,
      H = this.hud;
    this.wire?.frame(real);
    if (this.paused) {
      this.draw();
      return;
    }
    const net = this.remotes.length > 0;
    this.slow = damp(this.slow, 1, this.slow < 0.4 ? 2.2 : 5, real);
    if (this.slow > 0.97 || net) this.slow = 1;
    const dt = real * this.slow;
    this.time += dt;
    U.uTime.value = this.time;
    const p = this.player,
      f = this.focus ?? (this.mode === 'execute' ? this.prey : null),
      locked = !!f && (this.mode === 'play' || this.mode === 'execute');
    this.input.locked = this.pinned;
    this.input.gun = p.arm === 'teppo';
    this.input.aiming = this.input.gun && this.gun.aiming;
    this.input.poll(real);
    const [lx, ly] = this.input.takeLook();
    this.acc += dt;
    let n = 0;
    while (this.acc >= F && n++ < 6) {
      this.acc -= F;
      if (this.hitstop > 0) {
        this.hitstop--;
        if (net) {
          this.war.step();
          for (const r of this.remotes) r.sim();
        }
      } else this.step();
    }
    if (n >= 6) this.acc = 0;
    const freeze = this.hitstop > 0,
      alpha = freeze ? 1 : clamp(this.acc / F),
      c = this.cam;
    // ロックオン／見回し／斬る相手へ向き直る
    const aiming = this.gun.aiming && p.arm === 'teppo',
      ex = this.mode === 'execute',
      low = !!f && (f as General).downed === true,
      swing = p.act === 'slash' && p.f <= p.cur.active + p.tempo + 2,
      hold = ex || (this.aid === 2 && !!this.focus && !this.input.looking); // 振っている間は、狙いを付け直せない
    // 自分で見回している間と、相手から大きく目をそらした時は、視線を引き戻さない（背を向けて逃げることもできる）
    const eyes = this.input.looking;
    this.lookT = eyes || Math.abs(lx) + Math.abs(ly) > 1.5e-3 ? 0.5 : this.lookT - real;
    const away = f ? Math.abs(wrap(Math.atan2(f.x - p.x, f.z - p.z) - p.face)) : 0;
    const grip =
      !locked || aiming
        ? 0
        : ex
          ? this.ex > 62
            ? 4.5
            : 15
          : hold
            ? low
              ? 11
              : 8.5
            : swing
              ? 0
              : this.pinned
                ? eyes
                  ? 0
                  : 7
                : p.duel && this.aid && this.lookT <= 0 && away < 1
                  ? 2.2
                  : 0;
    if (f && grip) {
      const e = this.chestOf(f);
      p.lockLook(real, c.ey, e.x, ex || low ? e.y + 0.16 : lerp(e.y, f.y + 1.36, 0.6) + 0.07, e.z, grip);
    }
    if (hold && locked) {
      /* 視線は相手に付いたまま */
    } else if (p.alive && this.mode !== 'title') {
      const z = 1 / c.magnify;
      p.look(lx * z * (aiming ? 0.6 : 1), ly * z * (aiming ? 0.6 : 1));
      const a = this.assist;
      if (a && !aiming) {
        a.t -= dt;
        const w = Math.atan2(-(a.x - p.x), -(a.z - p.z));
        p.yaw = dampAng(p.yaw, w, this.input.touch ? 13 : 7, dt);
        p.pitch = damp(p.pitch, -0.06, 4, dt);
        if (a.t <= 0) this.assist = null;
      } else if (aiming && this.input.touch && this.aid) this.magnet(dt * (this.aid === 2 ? 1 : 0.4));
      else if (this.input.touch && this.lookT <= 0 && p.spd > 1.2 && !this.foes && !p.duel) {
        const I = this.input;
        if (this.war.near && this.war.phase === 'march' && I.y > 0.4 && !this.aim && this.beside()) {
          const [fx, fz] = this.war.front(p.side),
            d = wrap(Math.atan2(-fx, -fz) - p.yaw);
          if (Math.abs(d) < 1) p.yaw += d * (1 - Math.exp(-0.55 * dt));
        } else if (Math.abs(I.x) > 0.3) p.yaw -= I.x * dt * 1.05;
        p.pitch = damp(p.pitch, 0, 0.8, dt);
      }
    }
    if (p.arm === 'teppo' && this.gun.loading && this.mode === 'play' && Math.abs(ly) < 1e-4 && !eyes)
      p.pitch = damp(p.pitch, -0.1, 1.6, dt);
    this.crouch = damp(this.crouch, this.mode === 'execute' && this.ex < 74 ? 0.5 : 0, this.mode === 'execute' ? 9 : 5, real);
    if (this.mode === 'title') p.yaw += Math.sin(this.time * 0.13) * 0.00028;
    const dead = this.mode === 'dead' || (this.mode === 'ending' && !p.alive) ? smooth(0.1, 1.5, this.mode === 'dead' ? this.t : 9) : 0;
    if (this.mode === 'dead') p.pitch = damp(p.pitch, 0.5, 1.4, dt);
    c.shakeScale = this.shakeOn;
    c.update(p, alpha, real, {
      eye: this.mode === 'title' ? 1.62 : EYE - this.crouch,
      dead,
      zoom: this.mode === 'title' ? -9 : aiming ? -13 * this.gun.aim : 0
    });
    U.uPlayer.value.set(p.x, p.y, p.z, 1);
    const eye = c.cam.position;
    for (const g of this.war.gens) if (g.onField) g.view(dt, alpha, freeze && g === f, eye);
    for (const r of this.remotes) r.view(dt, alpha, freeze && (r as Fighter) === f, eye);
    this.atm.update(dt, p.y);
    this.world.setCloud(this.atm.cloud);
    this.army.update(freeze ? dt * 0.25 : dt, eye);
    this.war.vis = this.sight;
    this.scenery.update(c.cam, this.sight);
    this.fx.torchAt = [
      ...this.army.torches,
      ...this.camp.fires,
      ...this.scenery.fires.filter(f => Math.abs(f.x - eye.x) < 130 && Math.abs(f.z - eye.z) < 130)
    ];
    this.fx.update(freeze ? dt * 0.35 : dt, eye, -Math.sin(p.yaw), -Math.cos(p.yaw));
    this.vm.update(dt, freeze, c.cam, {
      bob: p.gait,
      spd: p.spd,
      turnX: grip ? c.turn * 0.4 : c.turn,
      turnY: c.turnP,
      air: p.air,
      wind: p.wind
    });
    this.body.update(p, c.ex, p.y, c.ez, dt);
    if (this.mode === 'title' || this.crouch > 0.03 || dead) this.body.mesh.visible = false;
    this.world.update(c.cam, dt);
    // 画面効果
    this.hurt = Math.max(0, this.hurt - real * 0.85);
    this.blood = Math.max(p.v.hpR < 0.3 && p.alive ? 0.28 : 0, this.blood - real * 0.16);
    this.ink = Math.max(0, this.ink - real * (this.mode === 'execute' ? 0.55 : 1.6));
    this.imp = Math.max(0, this.imp - real * 1.5);
    this.white = Math.max(0, this.white - real * 5.5);
    this.lowHp = damp(this.lowHp, this.mode === 'play' && p.v.hpR < 0.32 ? 0.34 + Math.sin(this.time * 5) * 0.1 : 0, 4, real);
    const u = this.post.u;
    u.hurt.value = clamp(Math.max(this.hurt ** 1.4, this.lowHp, dead * 0.85));
    u.blood.value = this.mode === 'title' ? 0 : this.blood;
    u.ink.value = smooth(0, 0.85, this.ink);
    u.imp.value = this.imp * this.shakeOn;
    u.white.value = this.white * 0.75;
    u.expo.value = this.atm.expo;
    u.sat.value = this.atm.sat;
    u.time.value = this.time;
    u.fade.value = 0;
    this.skies();
    if (this.mode === 'play' || this.mode === 'dead') this.rumble(real);
    this.track();
    this.gauges(real);
    if ((this.markT -= real) <= 0) {
      this.markT = 0.05;
      const v = this.measure();
      H.reach(v);
      if (v === 1 && !H.hinting)
        this.once(
          'ring',
          '真ん中の印が*輪*になれば、踏み込んで届く。*向きと間合い*は自分で合わせる',
          '真ん中の印が*輪*になれば、踏み込んで届く。*向きと間合い*は自分で合わせる',
          7
        );
    }
    this.pointers();
    this.cross(real);
    H.tick(real);
    A.listener(c.ex, c.ez, p.yaw);
    A.tick();
    this.draw();
  }
  /** 味方の列と共に歩いているか */
  private beside(): boolean {
    const p = this.player,
      m = this.army.middle(p.side);
    return !!m && Math.hypot(m.x - p.x, m.z - p.z) < 13;
  }
  /** 指でねらう時の吸い付き */
  private magnet(dt: number): void {
    const p = this.player,
      s = -Math.sin(p.yaw),
      c = -Math.cos(p.yaw),
      e = this.cam;
    let b: { x: number; z: number; y: number } | null = null,
      k = 0.985;
    const see = (o: { x: number; z: number; y: number }) => {
      const x = o.x - p.x,
        z = o.z - p.z,
        l = Math.hypot(x, z);
      if (l < 1 || l > 60) return;
      const q = (x * s + z * c) / l;
      if (q > k) {
        k = q;
        b = o;
      }
    };
    for (const m of this.army.line[1 - p.side]!.men) if (m.mode !== 'dead' && m.mode !== 'hidden') see(m);
    for (const f of this.war.fighters) if (f.side !== p.side) see(f);
    if (b) {
      const o = b as { x: number; z: number; y: number },
        l = Math.hypot(o.x - p.x, o.z - p.z);
      p.yaw = dampAng(p.yaw, Math.atan2(-(o.x - p.x), -(o.z - p.z)), 2.4, dt);
      p.pitch = damp(p.pitch, Math.atan2(o.y + 1.15 - e.ey, l), 2.4, dt);
    }
  }
  /** 方角の印。敵の総大将は近い時に、味方の総大将は危うい時に、目印か加わっている隊の行き先はいつも出す */
  private pointers(): void {
    const w = this.war,
      p = this.player,
      open = w.kind === 'open',
      on = this.mode === 'play' && (open || w.phase === 'clash'),
      foe = w.chief((1 - p.side) as Side),
      own = w.chief(p.side),
      out = (id: 'p-foe' | 'p-own' | 'p-way', g: { x: number; z: number; y?: number } | null, name: string, hp: number) => {
        if (!g) {
          this.hud.point(id, null);
          return;
        }
        const c = this.cam.cam,
          v = this.v.set(g.x, (g.y ?? this.world.h(g.x, g.z)) + 2.3, g.z).applyMatrix4(c.matrixWorldInverse),
          W = view.w,
          H = view.h,
          f = (H * 0.5) / Math.tan((c.fov * Math.PI) / 360),
          k = f / Math.max(-v.z, 0.1),
          mx = W * 0.1;
        let x = v.x * k + W / 2,
          y = H / 2 - v.y * k,
          edge: -1 | 0 | 1 = 0;
        if (v.z > -0.6 || x < mx || x > W - mx) {
          edge = v.x < 0 ? -1 : 1;
          x = edge < 0 ? mx : W - mx;
          y = H * (id === 'p-way' ? 0.46 : 0.4);
        } else y = clamp(y, H * 0.24, H * 0.55);
        this.hud.point(id, { x, y, edge, name, m: Math.round(Math.hypot(g.x - p.x, g.z - p.z)), hp });
      };
    const E = foe.onField ? foe : null,
      far = E ? Math.hypot(E.x - p.x, E.z - p.z) : 1e9;
    out('p-foe', on && E && foe.alive && this.focus !== foe && (!open || far < 90) ? E : null, foe.name, foe.v.hpR);
    const risk = open ? w.field.fronts.some(f => f.breach[p.side]) || own.v.hpR < 0.5 : w.breach[p.side] || w.sally || own.v.hpR < 0.5,
      seat = own.onField ? own : w.lordAt(p.side);
    out('p-own', on && own.rec.fate !== '討死' && risk && Math.abs(seat.x) < 760 ? seat : null, own.name, own.v.hpR);
    if (!open || !on || this.focus) {
      out('p-way', null, '', 1);
      return;
    }
    const a = this.aim,
      h = w.field.hosts[w.mine]!;
    if (a) {
      out('p-way', a, a.name, 1);
      return;
    }
    if (h.state === 'gone' || h.side !== p.side || (w.phase === 'clash' && w.near && h.at === w.zf)) {
      out('p-way', null, '', 1);
      return;
    }
    const f = h.at >= 0 ? w.field.fronts[h.at]! : null,
      to = f ? (f.phase === 'march' ? f.p.at : null) : h;
    out('p-way', to && Math.hypot(to.x - p.x, to.z - p.z) > 12 ? to : null, f ? f.p.name : h.def.name, 1);
  }
  /** 目の前で戦っている隊の残り。先頭は加わっている隊 */
  private counts(): { name: string; n: number; foe: boolean }[] {
    const w = this.war,
      p = this.player,
      F0 = w.field;
    if (w.kind === 'versus')
      return [0, 1].map(k => (k ? 1 - p.side : p.side) as Side).map(s => ({ name: SIDE_NAME[s], n: this.army.left(s), foe: s !== p.side }));
    const L = F0.hosts.filter(h => h.state !== 'gone' && (h.i === w.mine ? h.side === p.side : w.zf >= 0 && h.at === w.zf));
    return L.sort(
      (a, b) =>
        Number(b.i === w.mine) - Number(a.i === w.mine) || Number(a.side !== p.side) - Number(b.side !== p.side) || b.heads - a.heads
    )
      .slice(0, 6)
      .map(h => ({ name: `${h.def.short}隊`, n: F0.men(h), foe: h.side !== p.side }));
  }
  private hudT = 0;
  private markT = 0;
  /** 腰だめの照準。弾の散りに合わせて開く */
  private cross(real: number): void {
    const p = this.player,
      on = this.mode === 'play' && p.arm === 'teppo' && p.alive && !this.gun.loading;
    this.hitT = Math.max(0, this.hitT - real);
    this.hud.cross(
      on ? 1 - this.gun.aim : 0,
      (this.spread() / Math.tan((this.cam.cam.fov * Math.PI) / 360)) * view.h * 0.5,
      this.gun.ready,
      this.hitT
    );
  }
  private gauges(real: number): void {
    const H = this.hud,
      p = this.player,
      f = this.focus,
      w = this.war,
      on = this.mode === 'play';
    const hp = f instanceof General ? f.v.hpR : f ? (f as Remote).hpR : 1,
      po = f instanceof General ? f.v.postR : f ? (f as Remote).postR : 0;
    H.gauges(hp, po, p.v.hpR, p.v.postR, real);
    if (on) {
      if (f !== this.foeShown) {
        this.foeShown = f;
        if (f) H.foe(f instanceof General ? f.def.role : SIDE_NAME[f.side], f.name);
        H.show('foe', !!f);
        H.show('war', !f);
      } else if (f) H.show('foe', true);
      const q = this.downed();
      if (q) {
        const v = this.v.copy(q.chest()).project(this.cam.cam);
        H.chain(0);
        H.mark(true, clamp(v.x * 0.5 + 0.5, 0.2, 0.8) * view.w, clamp(-v.y * 0.5 + 0.5, 0.25, 0.7) * view.h);
      } else H.mark(false);
      if (f) {
        const h = this.head(f);
        H.moveDanger(h.x, h.y);
      }
    } else if (this.mode !== 'execute') {
      this.foeShown = null;
      H.mark(false);
    }
    this.hudT -= real;
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    if (this.mode === 'title') return;
    const open = w.kind === 'open';
    H.war(
      open ? [w.field.total(0), w.field.total(1)] : [this.army.left(0), this.army.left(1)],
      w.gens.map(g => ({
        tag: g.def.tag,
        name: g.name,
        fate: g.rec.fate,
        hp: g.rec.fate === '奮戦' ? g.v.hpR : 1,
        lord: g.def.rank === CHIEF
      })),
      p.side,
      open ? koku(w.field.clock) : null
    );
    H.when(open ? hour(w.field.clock, true) : '');
    H.tally(on || this.mode === 'execute' ? this.counts() : []);
    if (--this.miniT <= 0) {
      this.miniT = 3;
      if (on) this.goals();
      if (on) this.map.small(this.mapView());
      if (this.map.shown) this.map.refresh(this.mapView());
    }
    const lord = w.chief(p.side);
    if (!this.wounded && lord.onField && lord.alive && lord.v.hpR < 0.5) {
      this.wounded = true;
      H.feed(`${lord.name}、手傷を負う`, 'bad');
      this.audio.play('biwa', 0.5, 0.9, 0.7, 0, 0, 'fx', 0);
    }
    const G = this.gun,
      gun = p.arm === 'teppo';
    H.held(
      ARM_NAME[p.arm],
      gun ? `${G.ready ? '込めてある' : '空'}・早合 ${G.rounds}` : p.life < Infinity ? `柄 ${Math.ceil(p.life)}` : '',
      p.other ? ARM_NAME[p.other] : null
    );
    if (on && gun && G.loading) H.drill(LOAD[G.step]!.label, G.step + 1, LOAD.length, G.p);
    else if (on && gun && !G.ready && !G.aiming)
      H.drill('弾を込める', 0, 0, G.step / LOAD.length, this.input.touch ? '弾込めの印を押す' : 'Rキー');
    else H.drill(null);
    H.gun(gun, G.aiming, !G.ready);
    H.act(on && this.hail ? (this.hail.answer ? '応じる' : '名乗る') : on && this.loot ? this.loot.how : null, this.input.touch);
    H.lock(on && (this.pinned || this.canPin), this.pinned);
  }
  draw(): void {
    this.r.info.reset();
    this.post.begin();
    this.r.render(this.scene, this.cam.cam);
    this.post.end();
  }
}
