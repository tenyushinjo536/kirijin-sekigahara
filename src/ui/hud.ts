// 画面表示：戦況と武将の名札、総大将の方角、敵将の名と体幹、自分のHPと体幹、得物、危の筆文字、討ち取りの印、案内
import { brushBand, brushRing, brushText } from './brush';
import { view } from './view';
import { clamp } from '../core/math';
import type { Fate, Rec } from '../combat/rules';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const KAN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
export const kanji = (n: number): string =>
  n <= 10 ? KAN[n]! : n < 20 ? '十' + KAN[n - 10]! : n < 100 ? KAN[Math.floor(n / 10)]! + '十' + KAN[n % 10]! : String(n);
export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
class Bar {
  private v = -1;
  private l = -1;
  private i: HTMLElement;
  private b: HTMLElement | null;
  private lag = 1;
  private wait = 0;
  constructor(private el: HTMLElement) {
    this.i = el.querySelector('i')!;
    this.b = el.querySelector('b');
  }
  set(v: number, dt: number): void {
    v = clamp(v);
    if (Math.abs(v - this.v) > 0.002 || (v === 0) !== (this.v === 0)) {
      if (v < this.v) this.wait = 0.45;
      this.v = v;
      this.i.style.setProperty('--v', v.toFixed(3));
      if (!this.b) this.el.classList.toggle('hot', v > 0.76);
    }
    if (this.b) {
      this.wait -= dt;
      if (v > this.lag) this.lag = v;
      else if (this.wait <= 0) this.lag = Math.max(v, this.lag - dt * 0.55);
      if (Math.abs(this.lag - this.l) > 0.003) {
        this.l = this.lag;
        this.b.style.setProperty('--lag', this.lag.toFixed(3));
      }
    }
  }
}
/** 戦績の一行 */
export interface Row {
  side: 0 | 1;
  name: string;
  role: string;
  rec: Rec;
  you?: boolean;
  human?: boolean;
}
export interface Outcome {
  win: boolean;
  why: string;
  time: number;
  rows: Row[];
  armies: readonly [string, string];
  mine: 0 | 1;
}
const FATE: Record<Fate, string> = { 待機: 'wait', 奮戦: 'on', 手負い: 'hurt', 討死: 'dead' };
/** 画面の印を押せるように、マウスの固定を外す */
export const freePointer = (): void => {
  if (document.pointerLockElement) document.exitPointerLock();
};
export class Hud {
  private foeHp = new Bar(document.querySelector('#foe .hp')!);
  private foePost = new Bar(document.querySelector('#foe .post')!);
  private meHp = new Bar(document.querySelector('#me .hp')!);
  private mePost = new Bar(document.querySelector('#me .post')!);
  private hintT = 0;
  private wait = 0;
  private chainT = 0;
  private kikT = 0;
  private veil = $('veil');
  private fade = { from: 0, to: 0, t: 1, dur: 1 };
  private last: Record<string, string> = {};
  private feedN: { e: HTMLElement; t: number }[] = [];
  constructor() {
    const s = document.documentElement.style,
      ring = brushRing(220, '#ece6d8', 4, 0.05, 0.7);
    s.setProperty('--band', `url(${brushBand(900, 34, 3, 0.5)})`);
    s.setProperty('--band2', `url(${brushBand(760, 96, 8, 0.34)})`);
    s.setProperty('--ring', `url(${ring.toDataURL()})`);
    $('kiken').append(brushText('危', 300, '#c4160a', false, 0.42));
    const r = brushRing(300, '#d3230f', 9, 0.075, 0.75),
      c = brushText('討', 200, '#e02a12', false, 0.35);
    r.className = 'ring';
    c.className = 'ch';
    $('mark').prepend(r, c);
    $('logo').append(brushText('関ヶ原', 330, '#14110d', true, 0.55, 0.56));
    $('seal').append(this.sealArt());
  }
  private sealArt(): HTMLCanvasElement {
    const cv = document.createElement('canvas'),
      S = 200;
    cv.width = S;
    cv.height = S * 1.72;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#a81c0d';
    g.beginPath();
    g.moveTo(9, 12);
    g.lineTo(S - 11, 7);
    g.lineTo(S - 7, cv.height - 13);
    g.lineTo(13, cv.height - 8);
    g.closePath();
    g.fill();
    g.fillStyle = '#efe8d8';
    g.font = `700 ${S * 0.74}px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Noto Serif CJK JP",serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('霧', S / 2, S * 0.47);
    g.fillText('刃', S / 2, S * 1.25);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = Math.random() * 0.6;
      g.beginPath();
      g.arc(Math.random() * S, Math.random() * cv.height, Math.random() * 2.2, 0, 7);
      g.fill();
    }
    return cv;
  }
  /** 変わった時だけ書き換える */
  private put(id: string, t: string): void {
    if (this.last[id] !== t) {
      this.last[id] = t;
      $(id).textContent = t;
    }
  }
  private flag(id: string, c: string, on: boolean): void {
    const k = id + '.' + c,
      v = on ? '1' : '';
    if (this.last[k] !== v) {
      this.last[k] = v;
      $(id).classList.toggle(c, on);
    }
  }
  show(
    id:
      | 'foe'
      | 'me'
      | 'title'
      | 'fin'
      | 'goal'
      | 'hint'
      | 'sheet'
      | 'b-pause'
      | 'b-quit'
      | 'war'
      | 'held'
      | 'drill'
      | 'b-swap'
      | 'b-act'
      | 'b-lock'
      | 'act-key'
      | 'net'
      | 'b-load'
      | 'cross'
      | 'maai'
      | 'p-foe'
      | 'p-own'
      | 'p-way'
      | 'mini',
    on: boolean
  ): void {
    const k = id + '?',
      v = on ? '1' : '0';
    if (this.last[k] === v) return;
    this.last[k] = v;
    $(id).hidden = !on;
  }
  live(on: boolean): void {
    $('btns').classList.toggle('live', on);
    this.show('b-pause', on);
    this.show('b-quit', on);
    this.show('me', on);
    this.show('held', on);
    if (!on) {
      this.show('drill', false);
      this.show('act-key', false);
      this.show('cross', false);
      this.show('maai', false);
    }
  }
  bars(on: boolean): void {
    $('bars').classList.toggle('on', on);
  }
  // ---- 戦況 ----
  /** 両軍の残りと、武将八人の安否。総大将は枠で囲む */
  war(
    left: [number, number],
    gens: readonly { tag: string; name: string; fate: Fate; hp: number; lord: boolean }[],
    mine: 0 | 1,
    clock: string | null
  ): void {
    const s = left[0] + left[1] || 1;
    $('tide').style.setProperty('--e', (left[0] / s).toFixed(3));
    this.flag('war', 'open', true);
    this.put('w-c', clock ?? '');
    this.put('w-e', this.roll('E', left[0], !!clock));
    this.put('w-w', this.roll('W', left[1], !!clock));
    const k = gens.map(g => g.fate + Math.ceil(g.hp * 10)).join();
    if (this.last.gens === k + mine) return;
    this.last.gens = k + mine;
    const n = gens.length / 2;
    for (const side of [0, 1] as const) {
      const L = gens.slice(side * n, side * n + n).map(g => {
        const e = document.createElement('i');
        e.className = FATE[g.fate] + (g.lord ? ' lord' : '');
        e.textContent = g.tag;
        e.title = `${g.name}　${g.fate}`;
        e.style.setProperty('--h', g.hp.toFixed(2));
        return e;
      });
      $(side ? 'g-w' : 'g-e').replaceChildren(...(side ? L : L.reverse()));
    }
    $('war').dataset.mine = String(mine);
  }
  private sayT = 0;
  /** 名乗りの言葉。mine は自分の声（右寄せ）、相手の声は左寄せ */
  say(who: string | null, line = '', mine = false, dur = 2.4): void {
    const e = $('say');
    if (!who) {
      this.sayT = 0;
      e.hidden = true;
      return;
    }
    e.hidden = false;
    e.className = mine ? 'mine' : 'theirs';
    e.firstElementChild!.textContent = who;
    e.lastElementChild!.textContent = line;
    e.style.animation = 'none';
    void e.offsetWidth;
    e.style.animation = '';
    this.sayT = dur;
  }
  private shown = new Map<string, number>();
  /** 人数を、いまの数へ滑らかに近づけて見せる */
  private roll(k: string, n: number, big: boolean): string {
    const v = this.shown.get(k) ?? n,
      d = n - v,
      q = !big || Math.abs(d) < 12 || Math.abs(d) > 6000 ? n : v + d * 0.28;
    this.shown.set(k, q);
    return big ? (Math.round(q / 10) * 10).toLocaleString('ja-JP') : String(Math.round(q));
  }
  /** 目の前の隊ごとの残り */
  tally(L: readonly { name: string; n: number; foe: boolean }[]): void {
    const k = L.map(r => r.name + r.foe).join(),
      e = $('tally');
    if (this.last.tally !== k) {
      this.last.tally = k;
      e.replaceChildren(
        ...L.map(r => {
          const p = document.createElement('p');
          p.className = r.foe ? 'fo' : 'al';
          p.append(document.createElement('span'), document.createElement('b'));
          p.firstElementChild!.textContent = r.name;
          return p;
        })
      );
      e.hidden = !L.length;
    }
    L.forEach((r, i) => {
      const b = e.children[i]?.lastElementChild;
      if (b) {
        const t = this.roll(r.name, r.n, r.n > 200);
        if (b.textContent !== t) b.textContent = t;
      }
    });
  }
  /** 小さな地図の下の時刻 */
  when(t: string): void {
    this.put('mini-t', t);
  }
  /** 戦が大きく動いた時、地図の縁を光らせる */
  ping(big = false): void {
    const e = $('mini');
    e.classList.remove('ping', 'big');
    void e.offsetWidth;
    e.classList.add('ping');
    e.classList.toggle('big', big);
  }
  /** 討ち取りなどの知らせ */
  feed(t: string, kind: 'good' | 'bad' | '' = ''): void {
    const e = document.createElement('p');
    e.className = kind;
    e.textContent = t;
    $('feed').append(e);
    this.feedN.push({ e, t: 6.5 });
    while (this.feedN.length > 4) this.feedN.shift()!.e.remove();
  }
  clearFeed(): void {
    for (const f of this.feedN) f.e.remove();
    this.feedN.length = 0;
  }
  foe(role: string, name: string): void {
    $('foe-role').textContent = role;
    $('foe-name').textContent = name;
    this.show('foe', true);
  }
  // ---- 得物 ----
  held(name: string, note: string, other: string | null): void {
    this.put('h-name', name);
    this.put('h-note', note);
    this.show('b-swap', !!other);
    this.put('swap-t', other ?? '');
  }
  drill(label: string | null, step = 0, of = 0, p = 0, note = ''): void {
    this.show('drill', !!label);
    if (!label) return;
    this.put('d-t', label);
    this.put('d-n', of ? `${step}／${of}` : note);
    $('drill').style.setProperty('--p', p.toFixed(3));
  }
  /** 銃を持つと、右下の印が「撃つ・狙う・弾込め」に変わる */
  gun(on: boolean, aiming: boolean, empty: boolean): void {
    this.flag('btns', 'gun', on);
    this.show('b-load', on && empty);
    this.flag('b-guard', 'sel', on && aiming);
  }
  cross(v: number, gap: number, ready: boolean, hit: number): void {
    this.show('cross', v > 0.05 || hit > 0);
    const e = $('cross'),
      k = `${v.toFixed(2)}|${gap.toFixed(0)}|${ready}|${hit > 0}`;
    if (this.last.cross === k) return;
    this.last.cross = k;
    e.style.setProperty('--g', `${Math.min(140, Math.max(7, gap)).toFixed(0)}px`);
    e.style.setProperty('--o', (v * (ready ? 0.9 : 0.4)).toFixed(2));
    e.classList.toggle('hit', hit > 0);
  }
  /** 間合いの印。1 は踏み込めば届く、2 は刃筋に味方がいる */
  /** 見えない所からの攻め。-1は左、1は右、0は後ろ（両側） */
  sense(s: -1 | 0 | 1): void {
    for (const [id, k] of [
      ['sn-l', -1],
      ['sn-r', 1]
    ] as const)
      if (!s || s === k) {
        const e = $(id);
        e.classList.remove('on');
        void e.offsetWidth;
        e.classList.add('on');
      }
  }
  reach(v: -1 | 0 | 1 | 2): void {
    this.show('maai', v >= 0);
    this.flag('maai', 'in', v === 1);
    this.flag('maai', 'own', v === 2);
  }
  private cries: { e: HTMLElement; t: number }[] = [];
  /** 小頭の掛け声を、声を上げた者の頭の上に短く出す */
  shout(t: string, mine: boolean, x: number, y: number): void {
    const e = document.createElement('p');
    e.className = mine ? 'cry al' : 'cry fo';
    e.textContent = t;
    e.style.left = `${clamp(x, 60, view.w - 60).toFixed(0)}px`;
    e.style.top = `${clamp(y, view.h * 0.3, view.h * 0.6).toFixed(0)}px`;
    $('cries').append(e);
    this.cries.push({ e, t: 1.5 });
    while (this.cries.length > 3) this.cries.shift()!.e.remove();
  }
  /** 奪う・拾う・名乗る・応じる */
  act(t: string | null, touch: boolean): void {
    this.show('b-act', !!t);
    this.show('act-key', !!t && !touch);
    if (t) {
      const call = t === '名乗る' || t === '応じる';
      this.flag('b-act', 'call', call);
      if (call) this.put('act-i', t[0]!);
      this.put('act-t', t);
      this.put('act-k', `E　${t}`);
    }
  }
  lock(can: boolean, on: boolean): void {
    this.show('b-lock', can);
    this.flag('b-lock', 'sel', on);
  }
  /** 総大将の方角と隔たり。画面の外にいる時は端に出す */
  point(id: 'p-foe' | 'p-own' | 'p-way', o: { x: number; y: number; edge: -1 | 0 | 1; name: string; m: number; hp: number } | null): void {
    this.show(id, !!o);
    if (!o) return;
    const e = $(id);
    e.style.transform = `translate(${o.x.toFixed(0)}px,${o.y.toFixed(0)}px)`;
    const k = `${o.name}|${o.m}|${o.edge}|${o.hp.toFixed(2)}`;
    if (this.last[id] === k) return;
    this.last[id] = k;
    e.dataset.e = String(o.edge);
    e.querySelector('b')!.textContent = o.name;
    e.querySelector('small')!.textContent = `${o.m}m`;
    e.style.setProperty('--h', o.hp.toFixed(2));
  }
  goal(t: string | null): void {
    this.show('goal', !!t);
    if (t) $('goal').firstElementChild!.textContent = t;
  }
  /** *強調* を朱で示す */
  get hinting(): boolean {
    return !$('hint').hidden;
  }
  hint(t: string | null, dur = 6): void {
    if (!t) {
      this.hintT = 0;
      this.show('hint', false);
      return;
    }
    const h = $('hint');
    h.replaceChildren(
      ...t.split('*').map((s, i) => {
        if (i & 1) {
          const e = document.createElement('em');
          e.textContent = s;
          return e;
        }
        return document.createTextNode(s);
      })
    );
    this.show('hint', true);
    this.hintT = dur;
  }
  /** 大きな一言。出ている間、案内の文は待たせる */
  toast(t: string, col = '#ece6d8'): void {
    this.wait = 1.05;
    if (this.hintT > 0) this.hintT += 1.05;
    this.flag('hint', 'wait', true);
    this.flag('drill', 'wait', true);
    const e = $('toast');
    e.textContent = t;
    e.style.color = col;
    e.classList.remove('on');
    void e.offsetWidth;
    e.classList.add('on');
  }
  hush(): void {
    $('toast').classList.remove('on');
  }
  chain(n: number): void {
    const e = $('chain');
    if (n < 2) {
      if (n === 0 && this.chainT > 0) {
        this.chainT = 0;
        e.classList.remove('on');
      }
      return;
    }
    e.textContent = `弾き ${kanji(n)}連`;
    e.classList.add('on');
    this.chainT = 0.8;
  }
  danger(x: number, y: number): void {
    const e = $('kiken');
    e.classList.remove('on');
    void e.offsetWidth;
    e.style.transform = `translate(${x}px,${y}px)`;
    e.classList.add('on');
    this.kikT = 0.8;
  }
  moveDanger(x: number, y: number): void {
    if (this.kikT > 0) $('kiken').style.transform = `translate(${x}px,${y}px)`;
  }
  mark(on: boolean, x = 0, y = 0): void {
    this.flag('mark', 'on', on);
    if (on) $('mark').style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }
  fadeTo(v: number, dur: number, col = '#050505'): void {
    this.fade = { from: Number(this.veil.style.opacity || 0), to: v, t: 0, dur: Math.max(dur, 0.001) };
    this.veil.style.background = col;
  }
  gauges(foeHp: number, foePost: number, hp: number, post: number, dt: number): void {
    this.foeHp.set(foeHp, dt);
    this.foePost.set(foePost, dt);
    this.meHp.set(hp, dt);
    this.mePost.set(post, dt);
  }
  net(t: string | null): void {
    this.show('net', !!t);
    if (t) this.put('net', t);
  }
  tick(dt: number): void {
    if (this.wait > 0 && (this.wait -= dt) <= 0) {
      this.flag('hint', 'wait', false);
      this.flag('drill', 'wait', false);
    }
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.show('hint', false);
    if (this.sayT > 0 && (this.sayT -= dt) <= 0) this.say(null);
    if (this.chainT > 0 && (this.chainT -= dt) <= 0) $('chain').classList.remove('on');
    if (this.kikT > 0) {
      this.kikT -= dt;
      if (this.kikT <= 0) $('kiken').classList.remove('on');
    }
    for (const f of this.feedN) if ((f.t -= dt) < 0.5) f.e.classList.add('off');
    while (this.feedN[0] && this.feedN[0].t <= 0) this.feedN.shift()!.e.remove();
    for (const c of this.cries) c.t -= dt;
    while (this.cries[0] && this.cries[0].t <= 0) this.cries.shift()!.e.remove();
    const f = this.fade;
    if (f.t < f.dur) {
      f.t += dt;
      this.veil.style.opacity = String(f.from + (f.to - f.from) * Math.min(1, f.t / f.dur));
    }
  }
  /** 自分が倒れた時。総大将が生きている限り、次の武者として戻れる */
  dead(
    by: string,
    lord: string,
    places: readonly { host: number; name: string; note: string }[],
    next: (host: number) => void,
    quit: () => void
  ): void {
    const e = $('fin');
    e.className = 'dead';
    freePointer();
    $('fin-art').replaceChildren(brushText('討死', 300, '#d9cfbb', false, 0.6));
    $('fin-in').innerHTML =
      `<p>${esc(by)}に討たれた。${esc(lord)}が生きている限り、戦は続く。</p><div class="act"><button id="f-a">次の武者として戦う</button><button id="f-b" class="sub">題字へ戻る</button></div>${places.length > 1 ? `<p class="where">出直す所を選ぶ</p><div class="act places">${places.map((p, i) => `<button class="sub" data-h="${p.host}"${i ? '' : ' aria-current="true"'}><b>${esc(p.name)}</b><small>${esc(p.note)}</small></button>`).join('')}</div>` : ''}`;
    this.show('fin', true);
    $('fin').scrollTop = 0;
    $('f-a').onclick = () => next(-1);
    $('f-b').onclick = quit;
    e.querySelectorAll<HTMLButtonElement>('[data-h]').forEach(b => {
      b.onclick = () => next(Number(b.dataset.h));
    });
  }
  hideFin(): void {
    this.show('fin', false);
  }
  /** 合戦の結果 */
  result(o: Outcome, again: () => void): void {
    this.hush();
    const e = $('fin'),
      m = Math.floor(o.time / 60),
      c = Math.floor(o.time % 60);
    e.className = o.win ? 'win' : 'dead';
    freePointer();
    $('fin-art').replaceChildren(brushText(o.win ? '討取' : '討死', 300, o.win ? '#ece6d8' : '#d9cfbb', false, 0.5));
    $('fin-in').innerHTML =
      `<h2>${o.win ? `${o.armies[o.mine]}の勝ち` : `${o.armies[1 - o.mine]!}の勝ち`}</h2><p>${esc(o.why)}（${m}分${String(c).padStart(2, '0')}秒）</p>${records(o.rows, o.armies)}<div class="act"><button id="f-a">題字へ戻る</button></div>`;
    this.show('fin', true);
    $('fin').scrollTop = 0;
    $('f-a').onclick = again;
  }
}
/** 武将と武者の戦績表 */
export function records(rows: readonly Row[], armies: readonly [string, string]): string {
  const t = (s: 0 | 1) =>
    `<table class="rec"><caption>${armies[s]}</caption><tr><th>名</th><th>討取</th><th>一騎討ち</th><th>弾き</th><th>安否</th></tr>${rows
      .filter(r => r.side === s)
      .map(
        r =>
          `<tr class="${r.you ? 'you' : ''}"><td>${esc(r.name)}${r.you && r.name !== '自分' ? '（自分）' : ''}<small>${esc(r.role)}</small></td><td>${r.rec.kills}</td><td>${r.rec.wins}勝${r.rec.losses}敗</td><td>${r.rec.deflects}</td><td>${r.human ? (r.rec.deaths ? `討死${kanji(r.rec.deaths)}度` : '健在') + (r.rec.fouls ? `<small>作法破り${kanji(r.rec.fouls)}度</small>` : '') + (r.rec.slips ? `<small>同士討ち${kanji(r.rec.slips)}度</small>` : '') : r.rec.fate === '討死' ? `討死<small>${esc(r.rec.by)}</small>` : r.rec.fate === '奮戦' ? '健在' : r.rec.fate}</td></tr>`
      )
      .join('')}</table>`;
  return `<div class="recs">${t(0)}${t(1)}</div>`;
}
