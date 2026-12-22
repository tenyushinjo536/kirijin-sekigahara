// 友人との部屋と、合戦の同期。
//  - 足軽と武将は「大将」（部屋を作った人）の端末が動かし、毎秒15回その様子を配る
//  - 自分に届いた太刀を弾けたかどうかは、いつも受けた本人の端末が決める。通信の遅れで弾きの受付が狂わないようにするため
//  - 斬った・奪った・討ち取ったなどの出来事は番号を付けて、全員に届くまで送り直す
import { openTransport, type Packet, type Transport } from './transport';
import { RemoteHuman } from './remote';
import type { Attacker, Game, Wire } from '../game/game';
import type { Phase, WarKind } from '../game/war';
import { STARTS, type News } from '../game/field';
import type { General, GeneralSnap } from '../actors/general';
import { GENERALS } from '../combat/generals';
import { MUZZLE, type CutHit, type Soldier } from '../army/army';
import type { Pose3 } from '../actors/avatar';
import { ARMS, SHOT_HP, type Arm, type Fate, type Fighter, type Rec, type SlashDef, type Strike, type StrikeResult } from '../combat/rules';
import { TRUNK, arc, lane, meets } from '../combat/reach';
import type { Member, Muster } from '../ui/sheets';
import type { Side } from '../game/route';

type Ev = [number, string, ...unknown[]];
const ENC = new TextEncoder(),
  LIMIT = 3900,
  NG = GENERALS.length,
  RATE = 1 / 15,
  ARMS_L: readonly Arm[] = ['katana', 'yari', 'naginata', 'teppo'],
  POSES: readonly Pose3[] = ['idle', 'guard', 'aim', 'load', 'broken', 'dead', 'step'],
  RES: readonly StrikeResult[] = ['deflect', 'block', 'break', 'hit', 'dead', 'evade', 'mikiri', 'leap', 'miss'],
  FATES: readonly Fate[] = ['待機', '奮戦', '手負い', '討死'],
  PHASES: readonly Phase[] = ['march', 'clash', 'rout', 'over'];
const DEFS: SlashDef[] = [
    ...new Set(ARMS_L.flatMap(a => [...ARMS[a].combo, ...ARMS[a].side, ARMS[a].back, ...ARMS[a].riposte, ARMS[a].dash, ARMS[a].jump]))
  ],
  HOW: readonly CutHit['how'][] = ['parry', 'cut', 'reel'];
const b64 = (u: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < u.length; i += 4096) s += String.fromCharCode(...u.subarray(i, i + 4096));
    return btoa(s);
  },
  unb64 = (s: string): Uint8Array => {
    const b = atob(s),
      o = new Uint8Array(b.length);
    for (let i = 0; i < o.length; i++) o[i] = b.charCodeAt(i);
    return o;
  };
const n2 = (v: number): number => Math.round(v * 100) / 100,
  num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
interface Mate {
  id: string;
  name: string;
  side: Side;
  second: Arm | null;
  host: boolean;
  /** こちらの出来事をどこまで受け取ったか */ ack: number;
  /** 相手の出来事をどこまで処理したか */ got: number;
  last: number;
  r: RemoteHuman | null;
  ready: boolean;
}
export interface SessionView {
  lobby(list: Member[], code: string, host: boolean): void;
  start(): void;
  closed(why: string): void;
}
export class Session implements Wire {
  private mates = new Map<string, Mate>();
  private seq = 0;
  private out: { e: Ev; t: number }[] = [];
  private acc = 0;
  private started = false;
  private clock = 0;
  private recT = 0;
  private slots: Record<string, number> = {};
  private lagging = false;
  kind: WarKind = 'open';
  private left = false;
  private constructor(
    private T: Transport,
    readonly code: string,
    private g: Game,
    private name: () => string,
    private mu: Muster,
    private view: SessionView
  ) {
    T.onPacket = (f, p) => this.recv(f, p);
    T.onPeers = ids => this.peers(ids);
    T.onClose = why => {
      if (!this.left) {
        this.left = true;
        T.close();
        this.view.closed(why);
      }
    };
  }
  static async open(code: string, host: boolean, g: Game, name: () => string, mu: Muster, view: SessionView): Promise<Session> {
    const T = await openTransport(code, host),
      s = new Session(T, code, g, name, mu, view);
    s.changed();
    s.timer = window.setInterval(() => {
      if (!s.started) s.push(0.2);
    }, 200);
    return s;
  }
  private timer = 0;
  get guest(): boolean {
    return !this.T.host;
  }
  get playing(): boolean {
    return this.started;
  }
  members(): Member[] {
    const me: Member = { id: this.T.me, name: this.name(), side: this.mu.side, second: this.mu.second, host: this.T.host, me: true };
    return [
      me,
      ...[...this.mates.values()]
        .filter(m => m.ready)
        .map(m => ({ id: m.id, name: m.name, side: m.side, second: m.second, host: m.host, me: false }))
    ].sort((a, b) => Number(b.host) - Number(a.host) || (a.id < b.id ? -1 : 1));
  }
  changed(): void {
    if (!this.started) this.view.lobby(this.members(), this.code, this.T.host);
  }
  leave(): void {
    if (this.left) return;
    this.left = true;
    clearInterval(this.timer);
    this.T.close();
  }
  private mate(id: string): Mate {
    let m = this.mates.get(id);
    if (!m)
      this.mates.set(
        id,
        (m = { id, name: '', side: 0, second: null, host: false, ack: this.seq, got: -1, last: 0, r: null, ready: false })
      );
    return m;
  }
  private peers(ids: string[]): void {
    for (const [id, m] of [...this.mates])
      if (!ids.includes(id)) {
        this.mates.delete(id);
        if (m.r) {
          this.g.hud.feed(`${m.name}が戦場を去った`, '');
          m.r.dispose();
          this.g.remotes = this.g.remotes.filter(r => r !== m.r);
          this.g.war.people = this.g.war.people.filter(p => p !== m.r);
        }
        if (this.started && this.guest && m.host) {
          this.T.onClose('大将との接続が切れました。');
          return;
        }
      }
    for (const id of ids) this.mate(id);
    this.changed();
  }

  // ---- 送る ----
  private ev(k: string, ...a: unknown[]): void {
    this.out.push({ e: [++this.seq, k, ...a], t: this.clock });
    if (this.out.length > 60) this.out.shift();
  }
  private push(dt: number): void {
    this.clock += dt;
    const acks: Record<string, number> = {};
    for (const m of this.mates.values()) acks[m.id] = m.got;
    const low = Math.min(this.seq, ...[...this.mates.values()].map(m => m.ack));
    this.out = this.out.filter(o => o.e[0] > low && this.clock - o.t < 5);
    const p: Packet = { m: [this.name().slice(0, 10), this.mu.side, this.mu.second ?? '', this.T.host ? 1 : 0], s0: this.seq, a: acks };
    let e = this.out.map(o => o.e);
    while (e.length > 1 && JSON.stringify(e).length > 1500) e = e.slice(0, -1);
    if (e.length) p.e = e;
    if (this.started) {
      const q = this.g.player,
        G = this.g.gun;
      p.p = [
        n2(q.x),
        n2(q.z),
        n2(q.yaw),
        n2(q.air),
        ARMS_L.indexOf(q.arm),
        POSES.indexOf(
          !q.alive
            ? 'dead'
            : q.act === 'stagger'
              ? 'broken'
              : q.guardVisible
                ? 'guard'
                : q.arm === 'teppo' && G.aiming
                  ? 'aim'
                  : q.arm === 'teppo' && G.loading
                    ? 'load'
                    : 'idle'
        ),
        Math.round(q.v.hp),
        Math.round(q.v.post),
        q.met < 0.3 ? 2 : q.hot < 2 ? 1 : 0,
        q.call
      ];
      if (this.T.host) this.world(p);
    }
    // 一度に送れるのは4KiBまで。あふれる時は戦績、次に古くない出来事の順に次の回へ回す
    const size = () => ENC.encode(JSON.stringify(p)).length;
    if (size() > LIMIT) {
      delete p.r;
      while (Array.isArray(p.e) && p.e.length > 1 && size() > LIMIT) p.e = (p.e as Ev[]).slice(0, -1);
    }
    this.T.publish(p);
  }
  private rec(r: Rec): unknown[] {
    return [r.kills, r.wins, r.losses, r.deflects, r.shots, r.deaths, FATES.indexOf(r.fate), r.by, r.fouls, r.slips];
  }
  private world(p: Packet): void {
    const w = this.g.war,
      A = this.g.army;
    p.w = {
      z: [w.zf, w.zh, n2(w.center.x), n2(w.center.z), n2(w.ax), n2(w.az)],
      f: w.kind === 'open' ? w.field.pack() : 0,
      ph: PHASES.indexOf(w.phase),
      o: w.winner ?? -1,
      y: w.why,
      td: n2(w.tide),
      br: (w.breach[0] ? 1 : 0) | (w.breach[1] ? 2 : 0) | (w.sally ? 4 : 0),
      d: w.duels.map(d => [d.a.id, d.b.id, n2(d.t)]),
      l: [A.left(0), A.left(1)],
      a: b64(A.pack(w.center.x, w.center.z)),
      g: w.gens.map(g => {
        if (!g.onField) return 0;
        const s = g.snap();
        return [n2(s.x), n2(s.z), n2(s.yaw), s.s, s.c, n2(s.ct), n2(s.sp), Math.round(s.hp), Math.round(s.post), s.foe, s.w];
      })
    };
    if ((this.recT -= RATE) <= 0) {
      this.recT = 1;
      p.r = [w.gens.map(g => this.rec(g.rec)), Object.fromEntries(w.people.map(h => [h.id, this.rec(h.rec)]))];
    }
  }

  // ---- 受け取る ----
  private recv(from: string, p: Packet): void {
    const m = this.mate(from),
      f = Array.isArray(p.m) ? p.m : null;
    if (f) {
      const nm = String(f[0] ?? '').slice(0, 10),
        sd: Side = f[1] === 1 ? 1 : 0,
        sc = ARMS_L.includes(f[2] as Arm) ? (f[2] as Arm) : null,
        h = f[3] === 1,
        diff = !m.ready || nm !== m.name || sd !== m.side || sc !== m.second;
      m.name = nm || '名無し';
      if (!m.r) m.side = sd;
      m.second = sc;
      m.host = h;
      if (!m.ready) {
        m.ready = true;
        if (m.got < 0) m.got = this.started ? m.got : num(p.s0) - (Array.isArray(p.e) ? p.e.length : 0);
      }
      if (diff) this.changed();
    }
    m.last = this.clock;
    const a = p.a as Record<string, number> | undefined;
    if (a && typeof a[this.T.me] === 'number') m.ack = Math.max(m.ack, a[this.T.me]!);
    if (this.started && Array.isArray(p.p) && m.r) {
      const q = p.p as number[];
      m.r.put(
        num(q[0]),
        num(q[1]),
        num(q[2]),
        num(q[3]),
        ARMS_L[num(q[4])] ?? 'katana',
        POSES[num(q[5])] ?? 'idle',
        num(q[6], 100),
        num(q[7])
      );
      if (q[8]) m.r.hot = 0;
      if (q[8] === 2) m.r.met = 0;
      m.r.call = num(q[9], -1);
    }
    if (Array.isArray(p.e))
      for (const e of p.e as Ev[])
        if (Array.isArray(e) && num(e[0]) > m.got) {
          m.got = num(e[0]);
          try {
            this.handle(m, e);
          } catch (x) {
            console.warn('通信の内容を読めませんでした', x);
          }
        }
    if (this.started && this.guest && m.host && p.w)
      this.apply(p.w as Record<string, unknown>, p.r as [unknown[][], Record<string, unknown[]>] | undefined);
  }
  private apply(w: Record<string, unknown>, r?: [unknown[][], Record<string, unknown[]>]): void {
    const W = this.g.war,
      A = this.g.army;
    W.sync({
      z:
        Array.isArray(w.z) && w.z.length === 6
          ? ((w.z as unknown[]).map(v => num(v)) as unknown as [number, number, number, number, number, number])
          : null,
      f: w.f,
      ph: PHASES[num(w.ph)] ?? 'march',
      d: Array.isArray(w.d) ? (w.d as unknown[][]).map(q => [num(q[0], -1), num(q[1], -1), num(q[2])] as const) : [],
      w: num(w.o, -1) as Side | -1,
      why: String(w.y ?? ''),
      td: num(w.td),
      br: num(w.br)
    });
    A.leftNet = [num((w.l as number[])[0]), num((w.l as number[])[1])];
    A.unpack(unb64(String(w.a)), W.center.x, W.center.z);
    (w.g as (0 | number[])[]).forEach((s, i) => {
      const g = W.gens[i]!;
      if (!s) {
        if (g.onField && g.state !== 'dead') g.leave();
        return;
      }
      const n: GeneralSnap = {
        x: s[0]!,
        z: s[1]!,
        yaw: s[2]!,
        s: s[3]!,
        c: s[4]!,
        ct: s[5]!,
        sp: s[6]!,
        hp: s[7]!,
        post: s[8]!,
        foe: s[9]!,
        w: s[10]!
      };
      if (!g.onField) {
        g.enter(n.x, n.z, n.yaw, n.hp);
        if (W.phase === 'clash' && W.kind === 'versus') this.g.arrive(g);
      }
      g.apply(n, W.byId(n.foe));
    });
    if (r) {
      const put = (o: Rec, q: unknown[] | undefined) => {
        if (!q) return;
        o.kills = num(q[0]);
        o.wins = num(q[1]);
        o.losses = num(q[2]);
        o.deflects = num(q[3]);
        o.shots = num(q[4]);
        o.deaths = num(q[5]);
        o.fate = FATES[num(q[6])] ?? '待機';
        o.by = String(q[7] ?? '');
        o.fouls = num(q[8]);
        o.slips = num(q[9]);
      };
      W.gens.forEach((g, i) => put(g.rec, r[0][i]));
      for (const h of W.people) if (h !== this.g.player) put(h.rec, r[1][h.id]);
    }
  }
  private handle(m: Mate, e: Ev): void {
    const [, k, ...a] = e,
      g = this.g,
      W = g.war,
      A = g.army,
      r = m.r;
    if (k === 'start') {
      if (this.guest && m.host)
        this.launch(
          a[0] === 'versus' ? 'versus' : 'open',
          a[1] as Record<string, number>,
          a[2] as Record<string, [string, Side, string]>,
          num(a[3])
        );
      return;
    }
    if (!this.started || !r) return;
    switch (k) {
      case 'sw': {
        const d = DEFS[num(a[0])];
        if (d) {
          r.extra = num(a[1]);
          r.body.cut(d, r.extra);
          g.audio.at(d.heavy ? 'swing3' : 'swing1', r.x, r.z, 0.9);
          r.hot = r.met = 0;
        }
        break;
      }
      case 'fx': {
        const f = a[0];
        if (f === 'parry') r.body.play('block', 0, 1.1, 0.04);
        else if (f === 'recoil') r.body.play('repelled', 0, 1, 0.05);
        else if (f === 'hurt') r.body.play('hurt', 0, 1, 0.05);
        else if (f === 'step') g.audio.at('step', r.x, r.z, 0.5);
        break;
      }
      case 'an': {
        const by = num(a[0]),
          s = num(a[1]),
          res = RES[num(a[2])] ?? 'miss';
        if (by === g.player.id) this.answered(r, res);
        else if (!this.guest) {
          if (by >= 0 && by < NG) {
            const q = W.gens[by]!;
            if (q.foe === r) q.answered(res);
          } else if (s >= 0) {
            const q = A.byId(s);
            if (q && (res === 'deflect' || res === 'mikiri')) {
              const x = q.x - r.x,
                z = q.z - r.z,
                l = Math.hypot(x, z) || 1;
              A.stagger(q, x / l, z / l, 2.6, 1.05);
            }
          }
        }
        break;
      }
      case 'cut':
        if (!this.guest)
          A.cut(
            (a[0] as [number, number][]).flatMap(([id, h]) => {
              const m = A.byId(id);
              return m ? [{ m, how: HOW[num(h)] ?? 'parry' }] : [];
            }),
            num(a[1]),
            num(a[2]),
            r,
            num(a[3])
          );
        break;
      case 'sl':
        if (!this.guest) {
          const q = W.gens[num(a[0])],
            d = DEFS[num(a[1])];
          if (q && d && Math.hypot(q.x - r.x, q.z - r.z) < d.reach + 2) {
            const s = q.slashed(d, num(a[2]), r);
            this.ev('sr', r.id, q.id, s);
          }
        }
        break;
      case 'sr':
        if (num(a[0]) === g.player.id && a[2] === 'deflected') {
          const q = W.gens[num(a[1])];
          if (q) g.slashFx(q, g.player.cur, 'deflected');
        }
        break;
      case 'st': {
        const q = A.byId(num(a[0]));
        if (this.guest && q && num(a[1]) === g.player.id) A.beginStab(q, g.player);
        break;
      }
      case 'fi': {
        const q = A.byId(num(a[0]));
        if (this.guest && q) {
          A.onFire(q, num(a[1]), num(a[2]), num(a[3], -1) === g.player.id ? g.player : null);
        }
        break;
      }
      case 'sh': {
        const [x, y, z, dx, , dz] = a as number[];
        g.army.onFire(
          {
            ...A.men[0]!,
            x: x! - dx! * 1.1,
            y: y! - MUZZLE,
            z: z! - dz! * 1.1,
            yaw: Math.atan2(dx!, dz!),
            side: r.side,
            unit: null
          } as unknown as Soldier,
          x! + dx! * 20,
          z! + dz! * 20,
          null
        );
        r.body.play('shoot', 0, 1, 0.05);
        if (!this.guest) {
          const s = num(a[6], -1),
            f = num(a[7], -1);
          r.rec.shots++;
          if (s >= 0) {
            const q = A.byId(s);
            if (q) A.kill(q, dx!, dz!, r, 2.4);
          } else if (f >= 0 && f < NG) W.gens[f]!.shot(SHOT_HP, r);
        }
        if (num(a[7], -1) === g.player.id) {
          const q = g.struck({ kind: 'shot', hp: SHOT_HP, post: 30, reach: 99, cos: -1, dir: 0, heavy: true }, this.att(r));
          if (q !== 'miss') this.ev('an', r.id, -1, RES.indexOf(q));
        }
        break;
      }
      case 'lo': {
        const q = A.byId(num(a[0]));
        if (q) {
          const x = q.x - r.x,
            z = q.z - r.z,
            l = Math.hypot(x, z) || 1;
          if (!this.guest) A.disarm(q, x / l, z / l);
        }
        break;
      }
      case 'ex': {
        const id = num(a[0]),
          done = a[1] === true;
        if (id === g.player.id) {
          if (done) g.executed(this.att(r));
        } else if (!this.guest && id < NG) {
          const q = W.gens[id]!;
          if (q.downed) {
            if (done) q.fall(r);
            else {
              q.claim = r;
              q.f = -80;
            }
          }
        }
        if (!done) r.body.play('tsuki', 0.45, 0.9, 0.1);
        break;
      }
      case 'di': {
        r.rec.deaths++;
        W.mourn(r.side);
        const by = num(a[0], -9),
          q = W.byId(by);
        g.hud.feed(`${m.name}、${String(a[1] ?? '敵')}に討たれる`, r.side === g.player.side ? 'bad' : 'good');
        if (q && !this.guest && by < NG) {
          q.rec.kills++;
          q.rec.wins++;
        } else if (q === g.player) {
          g.player.rec.kills++;
          g.player.rec.wins++;
        }
        break;
      }
      case 'fe': {
        const q = W.gens[num(a[0])];
        if (this.guest && q) {
          const by = W.byId(num(a[1], -1));
          g.news(q, by);
          if (by === g.player) {
            g.player.rec.kills++;
            g.player.rec.wins++;
          }
        }
        break;
      }
      case 'ca': {
        const q = W.gens[num(a[0], -1)];
        if (this.guest && q && num(a[1]) === g.player.id) W.hear(q, g.player);
        break;
      }
      case 'rf': {
        const q = W.gens[num(a[0], -1)];
        if (this.guest && q && num(a[1]) === g.player.id) {
          g.player.call = -1;
          g.refused(q, g.player);
        }
        break;
      }
      case 'fo':
        if (!this.guest) W.foul(r, W.byId(num(a[0], -1)), a[1] === true);
        break;
      case 'nw':
        if (this.guest && a[0] && typeof a[0] === 'object') g.tidings(a[0] as News);
        break;
      case 'wd': {
        const q = W.gens[num(a[0])];
        if (this.guest && q) g.hud.feed(`${q.name}、手負いで退く`, q.side === g.player.side ? 'bad' : 'good');
        break;
      }
    }
  }
  private att(r: RemoteHuman): Attacker {
    return { id: r.id, x: r.x, z: r.z, yaw: r.yaw, name: r.name, human: true };
  }
  /** 自分の太刀を友人がどう受けたか */
  private answered(r: RemoteHuman, res: StrikeResult): void {
    const g = this.g,
      d = g.player.cur;
    if (res === 'deflect') g.slashFx(r, d, 'deflected');
    else if (res === 'block' || res === 'break') g.slashFx(r, d, 'guard');
    else if (res === 'hit' || res === 'dead') g.slashFx(r, d, 'hit');
    if (r.side === g.player.side && res !== 'miss') {
      g.player.rec.slips++;
      g.slip(res === 'hit' || res === 'dead' ? '味方を斬った' : '味方に当たった');
    }
  }
  /** 友人の太刀がこちらに届く瞬間（振り始めから手元で数えている） */
  private hit(r: RemoteHuman, d: SlashDef): void {
    const g = this.g,
      p = g.player;
    if (!p.alive) return;
    const own = r.side === p.side;
    if (own && meets(d.half ? arc(d.reach - TRUNK, d.dir || 1, d.half) : lane(d.reach - TRUNK), r.x, r.z, r.yaw, p.x, p.z) < 0) return;
    const s: Strike = {
        kind: 'slash',
        hp: d.hp,
        post: d.post,
        reach: d.reach + 0.25,
        cos: Math.cos(Math.max(d.half, 0.22) + 0.14),
        dir: d.dir,
        heavy: !!d.heavy
      },
      q = g.struck(s, this.att(r));
    if (q !== 'miss') this.ev('an', r.id, -1, RES.indexOf(q));
  }

  // ---- 出陣 ----
  /** 大将が全員を合戦に出す */
  start(): void {
    if (this.started || !this.T.host) return;
    const L = this.members(),
      sides = new Set(L.map(m => m.side)),
      kind: WarKind = sides.size > 1 ? 'versus' : 'open',
      from = STARTS[this.mu.side]![this.mu.start[this.mu.side]!] ?? 0,
      slots: Record<string, number> = {},
      who: Record<string, [string, Side, string]> = {};
    L.forEach((m, i) => {
      slots[m.id] = i;
      who[m.id] = [m.name, m.side, m.second ?? ''];
    });
    this.ev('start', kind, slots, who, from);
    this.push(0);
    this.launch(kind, slots, who, from);
  }
  private launch(kind: WarKind, slots: Record<string, number>, who: Record<string, [string, Side, string]>, start: number): void {
    if (this.started) return;
    this.kind = kind;
    this.slots = slots;
    this.started = true;
    const g = this.g;
    g.wire = this;
    g.remotes = [];
    for (const [id, i] of Object.entries(slots)) {
      if (id === this.T.me) continue;
      const m = this.mate(id),
        w = who[id]!;
      m.name = String(w[0]).slice(0, 10) || '名無し';
      m.side = w[1] === 1 ? 1 : 0;
      m.r = new RemoteHuman(g.scene, g.tex, g.world, 10 + i, m.side, m.name, (r, d) => this.hit(r, d));
      m.r.rec.fate = '奮戦';
      g.remotes.push(m.r);
    }
    this.view.start();
    g.begin({ kind, side: this.mu.side, second: this.mu.second, start, slot: this.slots[this.T.me] ?? 0, name: this.name() });
    if (!this.guest) {
      const A = g.army,
        st = A.onStabStart,
        fire = A.onFire;
      A.onStabStart = (m, f) => {
        st(m, f);
        if (f?.human && f !== g.player) this.ev('st', m.id, f.id);
      };
      A.onFire = (m, x, z, h) => {
        fire(m, x, z, h);
        if (m.unit) this.ev('fi', m.id, n2(x), n2(z), h?.id ?? -1);
      };
      this.undo = () => {
        A.onStabStart = st;
        A.onFire = fire;
      };
    }
  }
  private undo: () => void = () => {};
  /** 合戦を終えて部屋を閉じる */
  finish(): void {
    this.undo();
    this.leave();
  }
  /** 大将の端末で起きた出来事を配る */
  fell(g: General, by: Fighter | null): void {
    if (!this.guest && this.started) this.ev('fe', g.id, by?.id ?? -1);
  }
  /** 名乗りのやりとりと作法破り */
  called(by: Fighter, to: Fighter): void {
    if (!this.guest && this.started && to.human) this.ev('ca', by.id, to.id);
  }
  refused(g: General, to: Fighter): void {
    if (!this.guest && this.started && to !== this.g.player) this.ev('rf', g.id, to.id);
  }
  foul(victim: Fighter | null, gun: boolean): void {
    this.ev('fo', victim?.id ?? -1, gun);
  }
  /** 戦の大きな動き */
  news(n: News): void {
    if (!this.guest && this.started) this.ev('nw', n);
  }
  withdrew(g: General): void {
    if (!this.guest && this.started) this.ev('wd', g.id);
  }

  // ---- Wire ----
  frame(dt: number): void {
    if (!this.started) return;
    this.acc += dt;
    if (this.acc >= RATE) {
      this.push(this.acc);
      this.acc = 0;
    }
    const late = [...this.mates.values()].some(m => (this.guest ? m.host : true) && this.clock - m.last > 1.6);
    if (late !== this.lagging) {
      this.lagging = late;
      this.g.hud.net(late ? '通信を待っています…' : null);
    }
  }
  step(): void {
    /* 出来事はその場で記録し、frame でまとめて送る */
  }
  cut(L: readonly CutHit[], dx: number, dz: number, power: number): void {
    this.ev(
      'cut',
      L.map(h => [h.m.id, HOW.indexOf(h.how)]),
      n2(dx),
      n2(dz),
      power
    );
  }
  slash(g: General, d: SlashDef, dir: number): void {
    this.ev('sl', g.id, DEFS.indexOf(d), dir);
  }
  answer(by: number, soldier: number, r: StrikeResult): void {
    this.ev('an', by, soldier, RES.indexOf(r));
  }
  swing(d: SlashDef): void {
    this.ev('sw', DEFS.indexOf(d), this.g.player.tempo);
  }
  act(k: 'step' | 'jump' | 'parry' | 'recoil' | 'hurt'): void {
    this.ev('fx', k);
  }
  shot(x: number, y: number, z: number, dx: number, dy: number, dz: number, hit: { soldier?: number; fighter?: number } | null): void {
    this.ev('sh', n2(x), n2(y), n2(z), n2(dx), n2(dy), n2(dz), hit?.soldier ?? -1, hit?.fighter ?? -1);
  }
  loot(m: Soldier): void {
    this.ev('lo', m.id);
  }
  exec(f: Fighter, done: boolean): void {
    this.ev('ex', f.id, done);
  }
  died(by: Attacker | null): void {
    this.ev('di', by?.id ?? -9, by?.name ?? '敵');
  }
}
