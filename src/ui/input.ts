// 操作。左半分＝仮想スティック、右の空白＝見回す（エイム）だけ、右下のボタン＝斬撃・ガード・ステップなど。PCのキー・マウスも同じ命令に変換する。
// 設定で「斬る・構えるも」を選ぶと、右の空白のタップで斬撃、長押しでガード、素早い払いでステップもできる
import { px, py } from './view';
import { clamp } from '../core/math';
import type { Command } from '../player/player';

const TAP_MS = 190,
  SWIPE_PX = 30,
  SWIPE_MS = 300,
  STICK_R = 54;
interface Gesture {
  id: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t0: number;
  mode: 'press' | 'swiped' | 'look';
  /** 構えを始めている */ hot: boolean;
}
export type Btn = 'attack' | 'guard' | 'step' | 'jump' | 'swap' | 'act' | 'lock' | 'load';
export class Input {
  /** 移動（右+ / 前+） */
  x = 0;
  y = 0;
  dash = false;
  readonly queue: Command[] = [];
  lookX = 0;
  lookY = 0;
  touch = false;
  enabled = false;
  sens = 1;
  /** 武将を目で追っている */ locked = false;
  /** 銃を手にしている。右側は視点だけを動かす */ gun = false;
  /** 右の空白でも斬る・構える・避ける（設定） */ gesture = false;
  /** 銃で狙っている */ aiming = false;
  pointer = false;
  onFirst: () => void = () => {};
  onPause: () => void = () => {};
  onMap: () => void = () => {};
  onAny: () => void = () => {};
  /** Escなどでマウスの固定が外れた */ onUnlock: () => void = () => {};
  private keys = new Set<string>();
  private stick: { id: number; x0: number; y0: number; full: number } | null = null;
  private g: Gesture | null = null;
  private btn = new Map<number, { k: Btn; x: number; y: number; far: number }>();
  private knob: HTMLElement;
  private pad: HTMLElement;

  constructor(
    private root: HTMLElement,
    pad: HTMLElement,
    private buttons: Record<Btn, HTMLElement>
  ) {
    this.pad = pad;
    this.knob = pad.firstElementChild as HTMLElement;
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, k: K, f: (e: HTMLElementEventMap[K]) => void) =>
      el.addEventListener(k, f as EventListener, { passive: false });
    for (const k of Object.keys(this.buttons) as Btn[])
      on(this.buttons[k], 'pointerdown', e => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.seen(e);
        this.btn.set(e.pointerId, { k, x: px(e), y: py(e), far: 0 });
        this.buttons[k].classList.add('on');
        try {
          this.buttons[k].setPointerCapture(e.pointerId);
        } catch {
          /* 捕捉できなくても操作は続く */
        }
        if (k === 'guard') this.push({ type: 'guardDown', soft: false, btn: true });
        else if (k === 'step') this.step(this.x, this.y);
        else this.push({ type: k });
      });
    // 押したまま構える操作で、iPhoneの拡大鏡や文字の選択が出ないようにする（印は click で受けるので除く）
    on(root, 'touchstart', e => {
      const b = (e.target as Element).closest('button');
      if ((!b || b.closest('#btns')) && e.cancelable) e.preventDefault();
    });
    on(root, 'pointerdown', e => this.down(e));
    on(window, 'pointermove', e => this.move(e));
    on(window, 'pointerup', e => this.up(e));
    on(window, 'pointercancel', e => this.up(e));
    on(root, 'contextmenu', e => e.preventDefault());
    on(root, 'wheel', e => {
      if (this.enabled && Math.abs(e.deltaY) > 4 && performance.now() - this.wheelT > 350) {
        this.wheelT = performance.now();
        this.push({ type: 'swap' });
      }
      e.preventDefault();
    });
    on(window, 'keydown', e => this.key(e, true));
    on(window, 'keyup', e => this.key(e, false));
    addEventListener('blur', () => this.release());
    document.addEventListener('pointerlockchange', () => {
      const was = this.pointer;
      this.pointer = document.pointerLockElement === root;
      if (was && !this.pointer) this.onUnlock();
    });
  }
  private wheelT = 0;
  /** 右の空白に指を置いて、見回している */
  get looking(): boolean {
    return this.g?.mode === 'look';
  }
  private push(c: Command): void {
    if (this.enabled && this.queue.length < 12) this.queue.push(c);
  }
  private step(x: number, y: number): void {
    this.push({ type: 'step', x, y });
  }
  private seen(e: PointerEvent): void {
    this.touch = e.pointerType !== 'mouse';
    document.body.classList.toggle('touch', this.touch);
    this.onAny();
  }
  /** 押しっぱなしを全部離す（一時停止や場面転換の時） */
  release(): void {
    if (this.g?.hot && this.g.mode !== 'swiped') this.push({ type: 'guardUp', tap: false });
    this.g = null;
    this.stick = null;
    this.keys.clear();
    this.x = this.y = 0;
    this.dash = false;
    this.pad.classList.remove('on');
    for (const b of Object.values(this.buttons)) b.classList.remove('on');
    this.btn.clear();
  }
  lockPointer(): void {
    if (!this.touch && !this.pointer)
      try {
        const r = this.root.requestPointerLock?.() as unknown as Promise<void> | undefined;
        r?.catch?.(() => {});
      } catch {
        /* 許可されない環境ではロックオンと矢印キーで遊べる */
      }
  }

  private down(e: PointerEvent): void {
    this.onFirst();
    if (!this.enabled) return;
    e.preventDefault();
    this.seen(e);
    if (e.pointerType === 'mouse') {
      this.lockPointer();
      if (e.button === 0) this.push({ type: 'attack' });
      else if (e.button === 2) this.push({ type: 'guardDown', soft: false });
      else if (e.button === 1) this.push({ type: 'lock' });
      return;
    }
    const w = this.root.clientWidth;
    if (px(e) < w * 0.46) {
      if (this.stick) return;
      this.stick = { id: e.pointerId, x0: px(e), y0: py(e), full: 0 };
      this.pad.style.transform = `translate(${px(e)}px,${py(e)}px)`;
      this.pad.classList.add('on');
      this.knob.style.transform = '';
      return;
    }
    if (this.g) return;
    const act = this.gesture && !this.gun;
    this.g = { id: e.pointerId, x0: px(e), y0: py(e), x: px(e), y: py(e), t0: performance.now(), mode: act ? 'press' : 'look', hot: act };
    if (act) this.push({ type: 'guardDown', soft: true });
  }
  private move(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (this.enabled && (this.pointer || !this.locked)) {
        this.lookX += e.movementX * 0.0022 * this.sens;
        this.lookY += e.movementY * 0.0019 * this.sens;
      }
      return;
    }
    const s = this.stick;
    if (s && s.id === e.pointerId) {
      e.preventDefault();
      let dx = px(e) - s.x0,
        dy = py(e) - s.y0;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R * 1.6) {
        const k = 1 - (STICK_R * 1.6) / d;
        s.x0 += dx * k;
        s.y0 += dy * k;
        dx = px(e) - s.x0;
        dy = py(e) - s.y0;
        this.pad.style.transform = `translate(${s.x0}px,${s.y0}px)`;
      }
      const m = Math.min(1, Math.hypot(dx, dy) / STICK_R),
        a = Math.atan2(dy, dx),
        v = m < 0.14 ? 0 : (m - 0.14) / 0.86;
      this.x = Math.cos(a) * v;
      this.y = -Math.sin(a) * v;
      this.dash = m >= 1 && Math.hypot(dx, dy) > STICK_R * 1.15 && this.y > 0.6;
      this.knob.style.transform = `translate(${Math.cos(a) * m * STICK_R}px,${Math.sin(a) * m * STICK_R}px)`;
      this.pad.classList.toggle('dash', this.dash);
      return;
    }
    // ボタンを押したまま滑らせても見回せる（銃の狙いにも使う）
    const q = this.btn.get(e.pointerId);
    if (q) {
      const dx = px(e) - q.x,
        dy = py(e) - q.y;
      q.far += Math.hypot(dx, dy);
      if (q.far > 9 && (!this.locked || this.gun)) {
        this.lookX += dx * 0.0048 * this.sens;
        this.lookY += dy * 0.0038 * this.sens;
      }
      q.x = px(e);
      q.y = py(e);
      return;
    }
    const g = this.g;
    if (!g || g.id !== e.pointerId) return;
    e.preventDefault();
    const dx = px(e) - g.x0,
      dy = py(e) - g.y0,
      d = Math.hypot(dx, dy),
      age = performance.now() - g.t0;
    if (g.mode === 'press') {
      if (d > SWIPE_PX && age < SWIPE_MS && (this.locked || age < 170)) {
        g.mode = 'swiped';
        if (g.hot) this.push({ type: 'guardUp', tap: false });
        this.step(dx / d, -dy / d);
      } else if (!this.locked && d > 9 && age >= 110) {
        g.mode = 'look';
        if (age < 230) {
          g.hot = false;
          this.push({ type: 'guardUp', tap: false });
        }
      }
    }
    if (g.mode === 'look') {
      this.lookX += (px(e) - g.x) * 0.0052 * this.sens;
      this.lookY += (py(e) - g.y) * 0.0042 * this.sens;
    }
    g.x = px(e);
    g.y = py(e);
  }
  private up(e: PointerEvent): void {
    this.onFirst();
    const k = this.btn.get(e.pointerId)?.k;
    if (k) {
      this.btn.delete(e.pointerId);
      this.buttons[k].classList.remove('on');
      if (k === 'guard') this.push({ type: 'guardUp', tap: false, btn: true });
      return;
    }
    if (e.pointerType === 'mouse') {
      if (e.button === 2) this.push({ type: 'guardUp', tap: false });
      return;
    }
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.x = this.y = 0;
      this.dash = false;
      this.pad.classList.remove('on', 'dash');
      return;
    }
    const g = this.g;
    if (!g || g.id !== e.pointerId) return;
    this.g = null;
    if (g.mode === 'swiped' || !g.hot) return;
    const tap = g.mode === 'press' && performance.now() - g.t0 < TAP_MS && e.type === 'pointerup';
    this.push({ type: 'guardUp', tap });
  }
  private key(e: KeyboardEvent, d: boolean): void {
    if (e.code === 'Escape' && d) {
      this.onPause();
      return;
    }
    if (e.code === 'KeyM' && d && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.onMap();
      return;
    }
    if (!this.enabled) {
      if (d && (e.code === 'Enter' || e.code === 'Space')) this.onFirst();
      return;
    }
    const c = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(c)) e.preventDefault();
    if (e.repeat) return;
    if (d) {
      this.touch = false;
      document.body.classList.remove('touch');
      this.onAny();
    }
    if (d) this.keys.add(c);
    else this.keys.delete(c);
    const h = (...k: string[]) => (k.some(q => this.keys.has(q)) ? 1 : 0);
    this.x = h('KeyD') - h('KeyA');
    this.y = h('KeyW') - h('KeyS');
    if (c === 'ShiftLeft' || c === 'ShiftRight' || c === 'KeyL') {
      if (d) {
        this.step(this.x, this.y);
      }
      this.dash = d;
    }
    if (d && c === 'KeyJ') this.push({ type: 'attack' });
    if (c === 'KeyK') this.push(d ? { type: 'guardDown', soft: false } : { type: 'guardUp', tap: false });
    if (d && c === 'Space') this.push({ type: 'jump' });
    if (d && c === 'KeyQ') this.push({ type: 'swap' });
    if (d && c === 'KeyE') this.push({ type: 'act' });
    if (d && c === 'Tab') this.push({ type: 'lock' });
    if (d && c === 'KeyR') this.push({ type: 'load' });
    if (d && c === 'Digit1') this.push({ type: 'arm', n: 1 });
    if (d && c === 'Digit2') this.push({ type: 'arm', n: 2 });
  }
  /** 矢印キーでの見回し（毎フレーム） */
  poll(dt: number): void {
    const h = (k: string) => (this.keys.has(k) ? 1 : 0);
    this.lookX += (h('ArrowRight') - h('ArrowLeft')) * dt * 1.9;
    this.lookY += (h('ArrowDown') - h('ArrowUp')) * dt * 1.2;
    this.lookX = clamp(this.lookX, -3, 3);
  }
  takeLook(): [number, number] {
    const r: [number, number] = [this.lookX, this.lookY];
    this.lookX = this.lookY = 0;
    return r;
  }
}
export const buzz = (p: number | number[]): void => {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* 振動のない端末 */
  }
};
