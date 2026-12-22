// 陣図。地形を墨と色で描き、隊を合戦図と同じ「凸」の印で示す。
//  - 色：味方は藍、敵は朱（寝返れば色が変わる）
//  - 大きさ：いまの兵の数。はじめの大きさは薄く残るので、減り具合が分かる
//  - 向き：凸の出っ張りが前。金の輪は総大将のいる隊
import { J, MATSUO, PLACES, ROADS, SASAO, type Side, type Spot } from '../game/route';
import { HOSTS, LORD, TOKUGAWA, hour, koku, type Host } from '../game/field';
import type { War } from '../game/war';
import { CHIEF, GUARD } from '../combat/generals';
import { clamp } from '../core/math';
import type { World } from '../world/terrain';
import { px, py, view } from './view';

/** 描く範囲（m） */
const X0 = -830,
  X1 = 960,
  Z0 = -620,
  Z1 = 700,
  Q = 0.36,
  ALLY = '#2b5b98',
  FOE = '#c23119',
  INK = '#17130d',
  PAPER = '#efe6d0',
  GOLD = '#e0a92e',
  FONT = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Noto Serif CJK JP",serif';
/** 図に出す一つの印 */
interface Mark {
  x: number;
  z: number;
  dir: number;
  side: Side;
  men: number;
  full: number;
  name: string;
  lord: boolean;
  mine: boolean;
  host: number;
  fight: boolean;
  moving: boolean;
}
export interface Aim {
  x: number;
  z: number;
  name: string;
  /** 隊を目印にした時は、その隊に付いて動く */ host: number;
}
export interface MapView {
  me: { x: number; z: number; yaw: number; alive: boolean };
  side: Side;
  mates: readonly Spot[];
  aim: Aim | null;
  war: War;
  time: number;
}
/** 残りの兵を「5,870」と書く（10人刻み） */
export const about = (n: number): string => Math.max(10, Math.round(n / 10) * 10).toLocaleString('ja-JP');
/** 凸の幅（px）。面積がおよそ兵数に比例する */
const width = (men: number): number => 5 + Math.sqrt(Math.max(men, 60)) * 0.235;

export class BattleMap {
  private base: HTMLCanvasElement;
  private open = false;
  private pick: ((a: Aim | null) => void) | null = null;
  private last: MapView | null = null;
  private spots: { x: number; y: number; r: number; m: Mark }[] = [];
  private fit = { s: 1, x: 0, y: 0 };
  private sel = -1;
  private readonly mini: HTMLCanvasElement;
  private readonly big: HTMLCanvasElement;
  private readonly side: HTMLElement;
  private readonly sec: HTMLElement;
  private sig = '';
  constructor(world: World) {
    const $ = (id: string) => document.getElementById(id)!;
    this.mini = $('mini-c') as HTMLCanvasElement;
    this.big = $('map-c') as HTMLCanvasElement;
    this.side = $('map-in');
    this.sec = $('map');
    this.base = this.relief(world);
    this.big.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.tap(px(e) - this.big.offsetLeft, py(e) - this.big.offsetTop);
    });
  }
  /** 地形：北西からの光で山ひだを付け、等高線と森を重ねる */
  private relief(w: World): HTMLCanvasElement {
    const W = Math.round((X1 - X0) * Q),
      H = Math.round((Z1 - Z0) * Q),
      c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!,
      im = g.createImageData(W, H),
      d = im.data,
      A = new Float32Array((W + 1) * (H + 1));
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) A[j * (W + 1) + i] = w.h(X0 + i / Q, Z0 + j / Q);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * (W + 1) + i,
          a = A[k]!,
          gx = (A[k + 1]! - a) * Q,
          gz = (A[k + W + 1]! - a) * Q,
          l = clamp(0.86 + (gx + gz) * 1.15, 0.42, 1.12),
          f = Math.abs(X0 + i / Q) < 815 ? w.sp(X0 + i / Q, Z0 + j / Q, 2) : 0.5,
          lo = Math.min(a, A[k + 1]!, A[k + W + 1]!),
          hi = Math.max(a, A[k + 1]!, A[k + W + 1]!),
          line = Math.floor(lo / 10) !== Math.floor(hi / 10) ? 0.82 : 1,
          q = (j * W + i) * 4,
          m = l * line,
          t = f * 0.62;
        d[q] = (226 * (1 - t) + 158 * t) * m;
        d[q + 1] = (213 * (1 - t) + 168 * t) * m;
        d[q + 2] = (184 * (1 - t) + 128 * t) * m;
        d[q + 3] = 255;
      }
    g.putImageData(im, 0, 0);
    g.lineCap = g.lineJoin = 'round';
    for (const pass of [0, 1])
      for (const r of ROADS) {
        g.beginPath();
        r.p.forEach(([x, z], i) => {
          const a = (x - X0) * Q,
            b = (z - Z0) * Q;
          if (i) g.lineTo(a, b);
          else g.moveTo(a, b);
        });
        g.strokeStyle = pass ? '#e9d9ae' : '#7c5f38';
        g.lineWidth = (r.name ? 3.1 : 2) + (pass ? 0 : 1.7);
        g.stroke();
      }
    return c;
  }

  /** 大きな陣図の紙。縁を手でちぎったように揺らす */
  private paper(g: CanvasRenderingContext2D, W: number, H: number): void {
    const j = (k: number) => 2.5 + 2.2 * Math.sin(k * 12.9898) * Math.cos(k * 4.1414),
      P: [number, number][] = [],
      n = 26;
    for (let i = 0; i < n; i++) P.push([(W * i) / n, j(i)]);
    for (let i = 0; i < n; i++) P.push([W - j(i + 40), (H * i) / n]);
    for (let i = 0; i < n; i++) P.push([W * (1 - i / n), H - j(i + 80)]);
    for (let i = 0; i < n; i++) P.push([j(i + 120), H * (1 - i / n)]);
    g.beginPath();
    P.forEach(([x, y], i) => {
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
  }

  // ---- 印 ----
  private marks(v: MapView): Mark[] {
    const w = v.war,
      F0 = w.field;
    if (w.kind === 'versus')
      return ([0, 1] as const).map(s => {
        const [fx, fz] = w.front(s),
          n = w.army.left(s),
          l = w.line,
          march = w.phase === 'march',
          m = march ? w.army.middle(s) : null;
        return {
          x: m?.x ?? l.x - fx * 3,
          z: m?.z ?? l.z - fz * 3,
          dir: Math.atan2(fx, fz),
          side: s,
          men: n * 110,
          full: w.army.size * 330,
          name: s ? '三成軍' : '家康軍',
          lord: false,
          mine: s === v.side,
          host: -1,
          fight: w.phase === 'clash',
          moving: march
        };
      });
    return F0.hosts
      .filter(h => h.state !== 'gone')
      .map(h => ({
        x: h.x,
        z: h.z,
        dir: h.dir,
        side: h.side,
        men: F0.men(h),
        full: h.def.men,
        name: h.def.short,
        lord: h.i === LORD[h.side],
        mine: h.i === w.mine && h.side === v.side,
        host: h.i,
        fight: h.state === 'fight',
        moving: h.state === 'march' || (h.at >= 0 && F0.fronts[h.at]!.phase === 'march' && F0.fronts[h.at]!.go[h.side])
      }));
  }
  private shape(g: CanvasRenderingContext2D, a: number): void {
    const b = a / 2,
      k = a * 0.2,
      f = -a * 0.5,
      m = -a * 0.12,
      r = a * 0.36;
    g.beginPath();
    g.moveTo(-k, f);
    g.lineTo(k, f);
    g.lineTo(k, m);
    g.lineTo(b, m);
    g.lineTo(b, r);
    g.lineTo(-b, r);
    g.lineTo(-b, m);
    g.lineTo(-k, m);
    g.closePath();
  }
  /** 図を描く。k は印と文字の大きさ、detail は名前と人数を添えるか */
  private draw(
    c: HTMLCanvasElement,
    v: MapView,
    o: { s: number; x: number; y: number },
    W: number,
    H: number,
    k: number,
    detail: boolean
  ): void {
    const D = Math.min(devicePixelRatio || 1, 2),
      g = c.getContext('2d')!;
    if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) {
      c.width = Math.round(W * D);
      c.height = Math.round(H * D);
    }
    g.setTransform(D, 0, 0, D, 0, 0);
    g.imageSmoothingQuality = 'high';
    g.save();
    if (detail) {
      g.clearRect(0, 0, W, H);
      this.paper(g, W, H);
      g.clip();
      g.globalAlpha = 0.8;
    }
    g.fillStyle = '#cfc09c';
    g.fillRect(0, 0, W, H);
    g.globalAlpha = detail ? 0.86 : 1;
    g.drawImage(this.base, o.x + X0 * o.s, o.y + Z0 * o.s, (X1 - X0) * o.s, (Z1 - Z0) * o.s);
    g.restore();
    const at = (x: number, z: number): [number, number] => [o.x + x * o.s, o.y + z * o.s],
      w = v.war,
      open = w.kind === 'open';
    if (detail) {
      this.paper(g, W, H);
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(23,19,13,.7)';
      g.stroke();
    }
    const text = (t: string, x: number, y: number, size: number, col = INK, bold = 700, halo = PAPER) => {
      g.font = `${bold} ${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = size * 0.28;
      g.strokeStyle = halo;
      g.strokeText(t, x, y);
      g.fillStyle = col;
      g.fillText(t, x, y);
    };
    if (detail && open)
      for (const [t, x, z] of [
        ['笹尾山', SASAO.x + 78, SASAO.z - 72],
        ['天満山', -262, -104],
        ['松尾山', MATSUO.x - 78, MATSUO.z - 4],
        ['陣場野', 262, -214],
        ['中山道', 398, -122],
        ['北国街道', -262, -520],
        ['伊勢街道', 330, 420]
      ] as const) {
        const [a, b] = at(x, z);
        text(t, a, b, 11.5, '#5d4a2c', 600, 'rgba(232,220,190,.75)');
      }
    const L = this.marks(v),
      T: { m: Mark; x: number; y: number; a: number }[] = [];
    // 刃を交えている隊は、戦線の両側に向かい合わせて置く
    for (const m of L) {
      const a = width(m.men) * k;
      let [x, y] = at(m.x, m.z);
      if (open && m.fight) {
        const h = w.field.hosts[m.host]!,
          f = w.field.fronts[h.at];
        if (f) {
          const c0 = w.field.line(f),
            M = w.field.here(f.i, m.side),
            n = M.length,
            i = M.indexOf(h),
            q = m.side ? 1 : -1,
            [p, r] = at(c0.x, c0.z),
            u = q * (a * 0.52 + 1.5 * k),
            all = M.reduce((s, e) => s + width(w.field.men(e)) * k * 1.06, 0);
          let l = -all / 2;
          for (let e = 0; e < i; e++) l += width(w.field.men(M[e]!)) * k * 1.06;
          l += a * 0.53;
          if (n < 2) l = 0;
          x = p + f.p.ax * u - f.p.az * l;
          y = r + f.p.az * u + f.p.ax * l;
        }
      }
      x = clamp(x, a * 0.55 + 1, W - a * 0.55 - 1);
      y = clamp(y, a * 0.55 + 1, H - a * 0.55 - 1);
      T.push({ m, x, y, a });
    }
    if (open)
      for (const f of w.field.fronts)
        if (f.phase === 'clash') {
          const c0 = w.field.line(f),
            [x, y] = at(c0.x, c0.z),
            r = (detail ? 7 : 4.5) * (1 + 0.16 * Math.sin(v.time * 7 + f.i));
          g.strokeStyle = '#fff3c4';
          g.lineWidth = detail ? 5 : 3.4;
          g.lineCap = 'round';
          for (const col of ['#fff3c4', '#d98a18']) {
            g.strokeStyle = col;
            g.beginPath();
            g.moveTo(x - r, y - r);
            g.lineTo(x + r, y + r);
            g.moveTo(x + r, y - r);
            g.lineTo(x - r, y + r);
            g.stroke();
            g.lineWidth = detail ? 2.4 : 1.6;
          }
        }
    // 自分の向いている先、目印と、そこまでの筋
    const me = at(v.me.x, v.me.z);
    if (detail && v.me.alive) {
      g.save();
      g.translate(me[0], me[1]);
      g.rotate(-v.me.yaw);
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 46, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
      g.closePath();
      g.fillStyle = 'rgba(255,214,92,.38)';
      g.fill();
      g.restore();
    }
    const inn = (p: [number, number], e: number): [number, number] => [clamp(p[0], e, W - e), clamp(p[1], e, H - e)];
    if (v.aim) {
      const [x, y] = inn(at(v.aim.x, v.aim.z), 6);
      g.setLineDash([4, 4]);
      g.lineWidth = 1.6;
      g.strokeStyle = 'rgba(23,19,13,.7)';
      g.beginPath();
      g.moveTo(me[0], me[1]);
      g.lineTo(x, y);
      g.stroke();
      g.setLineDash([]);
    }
    for (const { m, x, y, a } of T.sort((p, q) => q.a - p.a)) {
      const col = m.side === v.side ? ALLY : FOE;
      g.save();
      g.translate(x, y);
      g.rotate(Math.PI - m.dir);
      g.lineJoin = 'round';
      const full = width(m.full) * k;
      if (detail && full > a + 1) {
        g.save();
        g.translate(0, (full - a) * 0.5);
        this.shape(g, full);
        g.globalAlpha = 0.26;
        g.fillStyle = col;
        g.fill();
        g.globalAlpha = 0.6;
        g.lineWidth = 1;
        g.strokeStyle = col;
        g.stroke();
        g.restore();
      }
      this.shape(g, a);
      g.lineWidth = m.lord ? (detail ? 6 : 4.4) : detail ? 4 : 2.6;
      g.strokeStyle = m.lord ? GOLD : m.mine ? '#fff' : PAPER;
      g.stroke();
      g.lineWidth = 1;
      if (m.lord) {
        g.lineWidth = 1.6;
        g.strokeStyle = PAPER;
        g.stroke();
      }
      g.fillStyle = col;
      g.fill();
      g.restore();
    }
    // 総大将の本陣（隊と離れている時）
    if (open)
      for (const s of [0, 1] as const) {
        const h = w.field.hosts[LORD[s]]!;
        if (h.at < 0 || !w.chief(s).def) continue;
        const p = w.field.seat(s),
          [x, y] = inn(at(p.x, p.z), 8),
          r = detail ? 9 : 5.2;
        if (Math.hypot(p.x - h.x, p.z - h.z) * o.s < r * 0.8 && !detail) continue;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fillStyle = s === v.side ? ALLY : FOE;
        g.fill();
        g.lineWidth = detail ? 3 : 2;
        g.strokeStyle = GOLD;
        g.stroke();
        if (detail) {
          g.font = `700 11px ${FONT}`;
          g.fillStyle = '#fff';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(s ? '三' : '家', x, y + 0.5);
        }
      }
    if (!open)
      for (const s of [0, 1] as const) {
        const p = w.lordAt(s),
          [x, y] = inn(at(p.x, p.z), 6);
        g.beginPath();
        g.arc(x, y, detail ? 8 : 4.6, 0, 7);
        g.fillStyle = s === v.side ? ALLY : FOE;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = GOLD;
        g.stroke();
      }
    if (detail) {
      this.spots = [];
      const box: [number, number, number, number][] = T.map(t => [t.x - t.a * 0.5, t.y - t.a * 0.5, t.a, t.a]),
        free = (x: number, y: number, W2: number, H2: number) => {
          let n = 0;
          for (const [a, b, c1, d] of box)
            n += Math.max(0, Math.min(x + W2, a + c1) - Math.max(x, a)) * Math.max(0, Math.min(y + H2, b + d) - Math.max(y, b));
          if (x < 1 || y < 1 || x + W2 > W - 1 || y + H2 > H - 1) n += 900;
          return n;
        };
      for (const { m, x, y, a } of [...T].sort((p, q) => p.a - q.a)) {
        this.spots.push({ x, y, r: Math.max(20, a * 0.62), m });
        const n = open ? about(m.men) : `${w.army.left(m.side)}人`,
          tw = Math.max(m.name.length * 13, n.length * 6.6) + 4,
          th = 26,
          c2 = [
            [x - tw / 2, y + a * 0.5 + 2],
            [x - tw / 2, y - a * 0.5 - th - 2],
            [x + a * 0.5 + 3, y - th / 2],
            [x - a * 0.5 - tw - 3, y - th / 2],
            [x + a * 0.4, y + a * 0.4],
            [x - a * 0.4 - tw, y + a * 0.4],
            [x + a * 0.4, y - a * 0.4 - th],
            [x - a * 0.4 - tw, y - a * 0.4 - th],
            [x + a * 0.5 + 9, y + 9],
            [x - a * 0.5 - tw - 9, y - th - 3]
          ] as [number, number][],
          b = c2.map(p => [free(p[0], p[1], tw, th), p] as const).sort((p, q) => p[0] - q[0])[0]![1];
        box.push([b[0], b[1], tw, th]);
        if (m.host >= 0 && m.host === this.sel) {
          g.beginPath();
          g.arc(x, y, a * 0.72 + 4, 0, 7);
          g.lineWidth = 2;
          g.strokeStyle = INK;
          g.stroke();
        }
        text(m.name, b[0] + tw / 2, b[1] + 7, 13);
        text(n, b[0] + tw / 2, b[1] + 20, 11, m.side === v.side ? '#1d4478' : '#8f1f0c');
      }
    }
    if (v.aim) {
      const [x, y] = inn(at(v.aim.x, v.aim.z), 8),
        h = detail ? 19 : 11;
      g.lineWidth = detail ? 2.4 : 1.8;
      g.strokeStyle = INK;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y - h);
      g.stroke();
      g.beginPath();
      g.moveTo(x, y - h);
      g.lineTo(x + h * 0.72, y - h * 0.74);
      g.lineTo(x, y - h * 0.46);
      g.closePath();
      g.fillStyle = GOLD;
      g.fill();
      g.lineWidth = 1;
      g.stroke();
    }
    for (const q of v.mates) {
      const [x, y] = inn(at(q.x, q.z), 4);
      g.beginPath();
      g.arc(x, y, detail ? 4.4 : 3, 0, 7);
      g.fillStyle = '#ffdc6a';
      g.fill();
      g.lineWidth = 1.3;
      g.strokeStyle = INK;
      g.stroke();
    }
    if (v.me.alive) {
      const [x, y] = inn(me, 5),
        r = detail ? 10 : 6.6;
      g.save();
      g.translate(x, y);
      g.rotate(-v.me.yaw);
      g.beginPath();
      g.moveTo(0, -r);
      g.lineTo(r * 0.72, r * 0.78);
      g.lineTo(0, r * 0.36);
      g.lineTo(-r * 0.72, r * 0.78);
      g.closePath();
      g.lineJoin = 'round';
      g.lineWidth = detail ? 3.4 : 2.6;
      g.strokeStyle = INK;
      g.stroke();
      g.fillStyle = '#ffd34f';
      g.fill();
      g.restore();
    }
  }

  // ---- 画面の隅の小さな図 ----
  small(v: MapView): void {
    const c = this.mini,
      W = c.clientWidth || 116,
      H = c.clientHeight || 122;
    if (v.war.kind === 'versus') {
      const s = 0.74,
        p = v.war.center;
      this.draw(c, v, { s, x: W / 2 - p.x * s, y: H / 2 - p.z * s }, W, H, 0.62, false);
      return;
    }
    const s = Math.min(W / 1010, H / 1190);
    this.draw(c, v, { s, x: W / 2 + 20 * s, y: H / 2 - 40 * s }, W, H, 0.46, false);
  }

  // ---- 大きな陣図 ----
  get shown(): boolean {
    return this.open;
  }
  show(v: MapView, pick: (a: Aim | null) => void): void {
    this.open = true;
    this.pick = pick;
    this.sel = v.aim?.host ?? -1;
    this.sig = '';
    this.sec.hidden = false;
    document.body.classList.add('mapping');
    this.refresh(v);
    this.side.scrollTop = 0;
  }
  hide(): void {
    this.open = false;
    this.pick = null;
    this.sec.hidden = true;
    document.body.classList.remove('mapping');
  }
  refresh(v: MapView): void {
    if (!this.open) return;
    this.last = v;
    const H = this.big.clientHeight || view.h,
      W = this.big.clientWidth || view.w * 0.5,
      w = v.war;
    if (w.kind === 'versus') {
      const s = Math.min(W, H) / 120,
        p = w.center;
      this.fit = { s, x: W / 2 - p.x * s, y: H / 2 - p.z * s };
    } else {
      const s = Math.min(W / 1240, H / 1235);
      this.fit = { s, x: W / 2 - 60 * s, y: H / 2 - 50 * s };
    }
    this.draw(this.big, v, this.fit, W, H, clamp(H / 420, 0.82, 1.25), true);
    this.panel(v);
  }
  private tap(x: number, y: number): void {
    const v = this.last;
    if (!v || !this.pick || v.war.kind === 'versus') return;
    let b: Mark | null = null,
      q = 1e9;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - x, s.y - y) - s.r;
      if (d < 6 && d < q) {
        q = d;
        b = s.m;
      }
    }
    const g = { x: (x - this.fit.x) / this.fit.s, z: (y - this.fit.y) / this.fit.s };
    this.sel = b?.host ?? -1;
    const aim: Aim = b
      ? { x: b.x, z: b.z, name: HOSTS[b.host]!.name, host: b.host }
      : { x: clamp(g.x, -690, 690), z: clamp(g.z, -690, 690), name: '目印', host: -1 };
    this.pick(aim);
    this.sig = '';
    this.refresh({ ...v, aim });
  }
  /** 横に添える戦況 */
  private panel(v: MapView): void {
    const w = v.war,
      F0 = w.field,
      foe = (1 - v.side) as Side,
      own = v.side,
      NAME = ['家康軍', '三成軍'] as const,
      open = w.kind === 'open',
      tot = open ? ([F0.total(own), F0.total(foe)] as const) : ([w.army.left(own), w.army.left(foe)] as const),
      bar = (a: number, b: number) => `<i class="vs" style="--a:${(a / Math.max(a + b, 1)).toFixed(3)}"></i>`,
      fmt = (n: number) => (open ? about(n) : `${n}人`);
    let h = `<h2>${open ? `${koku(F0.clock)}<small>${hour(F0.clock)}</small>` : '決戦<small>会戦の場</small>'}</h2><p class="sum"><b class="al">${NAME[own]} ${fmt(tot[0])}</b><b class="fo">${NAME[foe]} ${fmt(tot[1])}</b></p>${bar(tot[0], tot[1])}`;
    if (open) {
      const s = this.sel >= 0 ? F0.hosts[this.sel]! : null;
      if (s && s.state !== 'gone')
        h += `<p class="pk"><b>${s.def.name}</b>（${s.side === own ? '味方' : '敵'}）　${about(F0.men(s))}人<small>（はじめ ${about(s.def.men)}）</small><br>${this.doing(s, w)}<br>${s.def.who}</p>`;
      const word = (a: number, b: number, tide: number) => {
        const r = (a - b) / Math.max(a + b, 1),
          t = own ? -tide : tide,
          q = r * 0.7 + t / 60;
        return q > 0.26 ? '優勢' : q > 0.08 ? 'やや優勢' : q > -0.08 ? '互角' : q > -0.26 ? 'やや劣勢' : '劣勢';
      };
      h +=
        '<ul class="fr">' +
        F0.fronts
          .map(f => {
            const a = F0.here(f.i, own).reduce((n, e) => n + F0.men(e), 0),
              b = F0.here(f.i, foe).reduce((n, e) => n + F0.men(e), 0),
              A = F0.sum(f.i, own),
              B = F0.sum(f.i, foe);
            if (!a && !b && f.i === J) return '';
            const nums = a || b ? `<small class="al">${a ? about(a) : ''}</small><small class="fo">${b ? about(b) : ''}</small>` : '',
              st = f.breach[own]
                ? '本陣が危うい'
                : f.breach[foe]
                  ? '敵の本陣へ迫る'
                  : f.phase === 'clash'
                    ? word(A, B, f.tide)
                    : f.phase === 'march' || f.phase === 'wait'
                      ? 'にらみ合い'
                      : a && !b
                        ? '味方が押さえた'
                        : b && !a
                          ? '敵が押さえた'
                          : '人影なし';
            return `<li><b>${f.p.way}</b><span>${f.p.name}</span><em class="${/優勢|迫る|味方/.test(st) ? 'al' : /劣勢|危うい|敵が/.test(st) ? 'fo' : ''}">${st}</em>${a || b ? bar(A, B) + nums : ''}</li>`;
          })
          .join('') +
        '</ul>';
    }
    const gen = w.gens.map(g => {
      const r = g.rec.fate,
        hp = Math.max(0, g.v.hp),
        wh =
          r === '討死'
            ? '討死'
            : r === '手負い'
              ? '手負いで退く'
              : g.def.rank === CHIEF
                ? '本陣'
                : g.def.rank === GUARD
                  ? '総大将のそば'
                  : open
                    ? F0.hosts[w.home[g.id]!]!.def.short + '隊'
                    : '前線';
      return `<li class="${g.side === own ? 'al' : 'fo'}${r === '討死' ? ' x' : ''}" style="--h:${(hp / 100).toFixed(2)}"><b>${g.name}</b><span>${r === '待機' ? '後詰め' : wh}</span><small>討取${g.rec.kills}</small></li>`;
    });
    const n = gen.length / 2;
    h += `<div class="gn"><ul>${gen.slice(own * n, own * n + n).join('')}</ul><ul>${gen.slice(foe * n, foe * n + n).join('')}</ul></div>`;
    if (h === this.sig) return;
    this.sig = h;
    const t = this.side.scrollTop;
    (this.side.firstElementChild as HTMLElement).innerHTML = h;
    this.side.scrollTop = t;
    const e = document.getElementById('map-x') as HTMLButtonElement | null;
    if (e) e.hidden = !v.aim || !open;
  }
  private doing(h: Host, w: War): string {
    const f = h.at >= 0 ? w.field.fronts[h.at]! : null;
    if (h.i === TOKUGAWA && !f) return h.state === 'march' ? '陣場野へ進んでいる' : '桃配山に本陣を置く';
    if (!f) return h.to >= 0 ? `${PLACES[h.to]!.name}へ向かっている` : h.i === 10 && !w.field.turned ? '松尾山で動かない' : '待っている';
    return f.phase === 'clash' ? `${f.p.name}で交戦中` : f.phase === 'march' ? `${f.p.name}へ進んでいる` : `${f.p.name}に構える`;
  }
}
