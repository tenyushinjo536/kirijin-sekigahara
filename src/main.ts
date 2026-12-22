import './style.css';
import { Game } from './game/game';
import { Input } from './ui/input';
import { freePointer, Hud } from './ui/hud';
import { Audio } from './audio/audio';
import { TIERS, detectTier, isTouch } from './core/quality';
import {
  closeSheet,
  dropSheet,
  howTo,
  lobbyDone,
  lobbyEntry,
  lobbyRoom,
  loadMuster,
  loadSettings,
  muster,
  notes,
  quitSheet,
  settings,
  sheetOpen,
  type LobbyHost,
  type Settings
} from './ui/sheets';
import { inClaude, newCode, NetError, warmUp } from './net/transport';
import type { Session } from './net/session';
import { SIDE_NAME } from './game/route';
import { STARTS } from './game/field';
import { store } from './core/math';
import { fitView, stayUpright, view, watchTyping } from './ui/view';

const $ = (id: string) => document.getElementById(id)!;
const breathe = () => new Promise<void>(r => setTimeout(r, 0));

async function boot(): Promise<void> {
  const S = loadSettings(),
    tier = S.quality === 'auto' ? store.get('autoTier', detectTier()) : S.quality,
    q = TIERS[tier],
    bar = $('load').querySelector('i')!;
  document.body.classList.toggle('touch', isTouch());
  fitView(isTouch());
  document.documentElement.style.setProperty('--k', String(S.ui));
  warmUp();
  await breathe();
  const hud = new Hud(),
    audio = new Audio(),
    input = new Input($('ui'), $('stick'), {
      attack: $('b-attack'),
      guard: $('b-guard'),
      step: $('b-step'),
      jump: $('b-jump'),
      swap: $('b-swap'),
      act: $('b-act'),
      lock: $('b-lock'),
      load: $('b-load')
    });
  input.touch = isTouch();
  let g: Game;
  try {
    g = new Game($('gl') as HTMLCanvasElement, q, input, hud, audio);
  } catch (e) {
    $('load').querySelector('small')!.textContent = 'この端末のブラウザでは3D表示（WebGL2）を使えません';
    throw e;
  }
  const fit = () => {
    fitView(isTouch());
    g.resize(view.w, view.h);
  };
  g.cam.cam.aspect = view.w / view.h;
  g.post.size(view.w, view.h);
  await g.load(async p => {
    bar.style.transform = `scaleX(${p})`;
    await breathe();
  });
  fit();
  const M = loadMuster();
  g.titleSide(M.side);
  const apply = (s: Settings) => {
    input.sens = s.sens;
    g.shakeOn = s.shake;
    g.aid = s.aid;
    g.maai = s.maai;
    input.gesture = s.pad;
    audio.volume(s.vol);
    g.cam.magnify = s.zoom;
    document.documentElement.style.setProperty('--k', String(s.ui));
  };
  apply(S);
  addEventListener('resize', fit);
  addEventListener('orientationchange', () => setTimeout(fit, 250));

  // 縦に持たれている時は画面を回して横向きで描き、持ち替えを一度だけ促す
  watchTyping(fit);
  const back = () => {};
  if (view.turned) {
    $('rot').hidden = false;
    setTimeout(() => {
      $('rot').hidden = true;
    }, 5000);
  }

  let last = performance.now(),
    /** 描画を止めている */ halt = false;
  const manual = import.meta.env.DEV && location.search.includes('manual');
  // 画面の更新の速さを、描かずに測る。低電力モードなどで毎秒30回に抑えられている端末では、描画を軽くしても速くならないので、それを基準にする。
  // iPhoneは触れるまで更新を遅くすることがあるので、触れた後に測り、それまでは画質を変えない
  let pace = 0,
    gaps: number[] | null = null,
    gauged = () => {};
  const gauge = () =>
    manual
      ? Promise.resolve()
      : new Promise<void>(r => {
          const f = gauged;
          gauged = () => {
            f();
            r();
          };
          gaps ??= [];
        });
  addEventListener(
    'pointerup',
    () => {
      setTimeout(() => void gauge(), 120);
    },
    { once: true }
  );
  input.onFirst = () => audio.wake();

  // 一時停止。友人と戦っている間は時間を止めず、操作だけ止める
  const pause = (on: boolean) => {
    if (g.wire) {
      input.enabled = !on && g.mode === 'play';
      if (on) input.release();
      return;
    }
    g.paused = on;
    audio.suspend(on);
    if (on) input.release();
  };
  const openPause = () => {
    if (g.map.shown) shutMap();
    if (g.paused || sheetOpen() || !input.enabled) return;
    pause(true);
    freePointer();
    settings(S, apply, resume, { quit: askQuit, rows: () => g.rows(), armies: SIDE_NAME, online: !!g.wire });
  };
  const resume = () => {
      pause(false);
      if (g.mode === 'play') input.lockPointer();
    },
    askQuit = () =>
      quitSheet(
        !g.wire ? 'solo' : g.wire.guest ? 'guest' : 'host',
        resume,
        () => {
          pause(false);
          quit();
        },
        () => {
          pause(false);
          endGame();
        }
      );
  $('b-quit').onclick = () => {
    if (g.map.shown) shutMap();
    if (g.paused || sheetOpen() || !input.enabled) return;
    pause(true);
    freePointer();
    askQuit();
  };
  for (const id of ['b-pause', 'b-quit']) $(id).addEventListener('pointerdown', e => e.stopPropagation());
  input.onUnlock = () => {
    if (g.mode === 'play') openPause();
  };
  $('b-pause').onclick = openPause;
  input.onPause = () => {
    if (g.map.shown) shutMap();
    else if (sheetOpen()) closeSheet();
    else openPause();
  };

  // 陣図。開いている間も戦は続き、敵に狙われたら閉じる
  const shutMap = () => {
      if (!g.map.shown) return;
      g.map.hide();
      input.enabled = g.mode === 'play';
      if (!input.touch) input.lockPointer();
    },
    openMap = () => {
      if (g.map.shown) {
        shutMap();
        return;
      }
      if (sheetOpen() || g.paused || !g.openMap()) return;
      input.release();
      input.enabled = false;
      freePointer();
    };
  g.onThreat = () => {
    if (g.map.shown) {
      shutMap();
      if (g.mode === 'play') hud.toast('敵が来る', '#ffb49a');
    }
  };
  input.onMap = openMap;
  $('mini').addEventListener('pointerdown', e => {
    e.stopPropagation();
    e.preventDefault();
    openMap();
  });
  $('map').addEventListener('pointerdown', e => {
    if (e.target === $('map')) {
      e.preventDefault();
      shutMap();
    }
  });
  $('map-ok').onclick = shutMap;
  $('map-x').onclick = () => g.clearAim();
  document.addEventListener('visibilitychange', () => {
    if (off) return;
    if (document.hidden) {
      if (g.mode === 'title') audio.suspend(true);
      else if (!g.wire) openPause();
    } else if (!g.paused) audio.suspend(false);
  });

  // 出陣
  let myName = String(store.get<unknown>('name', '')).slice(0, 10);
  const rename = (n: string) => {
    myName = n.slice(0, 10);
    store.set('name', myName);
  };
  /** 全画面にして、スマホでは横向きに固定する */
  const widen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      if (input.touch) await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
    } catch {
      /* 全画面や向きの固定が許されない環境ではそのまま遊ぶ */
    }
  };
  const enter = async () => {
    await audio.start();
    if (input.touch) await widen();
    else input.lockPointer();
    await gauge();
  };
  const quit = () => {
    hud.fadeTo(1, 0.35);
    setTimeout(() => {
      net = null;
      g.toTitle(M.side);
    }, 400);
  };
  g.onQuit = quit;
  // ゲームをやめる：部屋を出て、音と描画を止める。自分で閉じられる環境（ホーム画面から開いた時など）ではそのまま閉じる
  let off = false,
    /** やめた時に全画面だった（戻る時は全画面に戻す） */ wide = false;
  const endGame = () => {
    if (off) return;
    off = true;
    hud.fadeTo(1, 0.35);
    setTimeout(() => {
      net?.leave();
      net = null;
      if (g.mode !== 'title') g.toTitle(M.side);
      audio.suspend(true);
      freePointer();
      wide = !!document.fullscreenElement;
      if (wide) void document.exitFullscreen().catch(() => {});
      try {
        screen.orientation.unlock();
      } catch {
        /* 向きを固定していない環境 */
      }
      stayUpright(true);
      $('rot').hidden = true;
      fit();
      $('bye').hidden = false;
      halt = true;
      window.close();
    }, 450);
  };
  $('t-end').onclick = endGame;
  $('bye-go').onclick = () => {
    $('bye').hidden = true;
    off = halt = false;
    stayUpright(false);
    fit();
    void audio.start();
    if (wide) void widen();
    hud.fadeTo(1, 0);
    hud.fadeTo(0, 0.9);
    last = performance.now();
    if (!manual) requestAnimationFrame(loop);
  };
  const solo = async () => {
    if (g.mode !== 'title') return;
    await enter();
    hud.fadeTo(1, 0.45);
    setTimeout(() => g.begin({ kind: 'open', side: M.side, second: M.second, start: STARTS[M.side]![M.start[M.side]], name: myName }), 480);
  };
  const openMuster = () => {
    void audio.start();
    muster(
      M,
      { get: () => myName, set: rename },
      () => {
        g.titleSide(M.side);
        void solo();
      },
      () => g.titleSide(M.side)
    );
  };
  $('go').onclick = openMuster;

  // 友人と
  let net: Session | null = null;
  const invite = (code: string) =>
    inClaude()
      ? `「霧刃 関ヶ原」で一緒に戦おう。同じページを開いて「友人と」→ 合言葉 ${code}`
      : `「霧刃 関ヶ原」で一緒に戦おう。 ${location.href.split('#')[0]}#${code} （合言葉 ${code}）`;
  const note = inClaude()
    ? 'このページに招待され、Claudeにサインインして開いた人同士で遊べます。'
    : '端末同士を直接つなぎます。最初の橋渡しに PeerJS の公開サーバーを使い、名前と戦いの様子のほかは送りません。';
  const entry = (code = '', err = '') => {
    void audio.start();
    lobbyEntry(host, code, err, back);
  };
  const join = async (code: string, isHost: boolean) => {
    try {
      const { Session: Ses } = await import('./net/session');
      net?.leave();
      let me: Session | null = null;
      me = net = await Ses.open(code, isHost, g, () => myName || (isHost ? '大将' : '武者'), M, {
        lobby: (list, c, h) => {
          if (net === me || !me) lobbyRoom(host, c, list, h, h ? invite(c) : null);
        },
        start: () => {
          lobbyDone();
          void enter();
        },
        closed: why => {
          if (g.wire) {
            hud.hint(null);
            g.toTitle(M.side);
          }
          net = null;
          lobbyDone();
          entry(isHost ? '' : code, why);
        }
      });
      me.changed();
    } catch (e) {
      net = null;
      entry(isHost ? '' : code, e instanceof NetError ? e.message : '接続できませんでした。もう一度お試しください。');
      if (!(e instanceof NetError)) console.error(e);
    }
  };
  const host: LobbyHost = {
    get name() {
      return myName;
    },
    muster: M,
    note,
    create: () => void join(newCode(), true),
    join: c => void join(c, false),
    leave: () => {
      net?.leave();
      net = null;
    },
    start: () => net?.start(),
    changed: () => {
      g.titleSide(M.side);
      net?.changed();
    },
    rename
  };
  $('go2').onclick = () => entry();
  if (/^#\d{4,6}$/.test(location.hash)) entry(location.hash.slice(1));

  $('t-how').onclick = () => {
    void audio.start();
    howTo(input.touch, back);
  };
  $('t-set').onclick = () => {
    void audio.start();
    settings(S, apply, back, null);
  };
  $('t-note').onclick = () => notes(back);
  addEventListener('keydown', e => {
    if (e.code === 'Enter' && g.mode === 'title' && !sheetOpen() && !off) {
      e.preventDefault();
      openMuster();
    }
  });
  $('load').classList.add('off');
  setTimeout(() => $('load').remove(), 700);
  void dropSheet;

  // 描画：間に合わない端末では解像度→兵の数→効果の順に軽くする
  let ema = 0,
    hold = 1.5,
    slow = 0;
  const loop = (t: number) => {
    if (halt) return;
    const dt = Math.max(0, (t - last) / 1000);
    last = t;
    requestAnimationFrame(loop);
    if (gaps) {
      gaps.push(dt * 1000);
      if (gaps.length > 12) {
        const m = gaps.slice(2).sort((a, b) => a - b)[5]!;
        pace = m > 26 && m < 42 ? 2 : 1;
        ema = 16.7 * pace;
        hold = 1.5;
        gaps = null;
        const f = gauged;
        gauged = () => {};
        f();
      }
      return;
    }
    g.frame(dt);
    if (!pace || g.paused || dt > 0.2 || document.hidden) return;
    ema += (dt * 1000 - ema) * 0.06;
    hold -= dt;
    if (hold > 0) return;
    const P = g.post,
      ms = ema / pace;
    if (ms > 18.6 && P.scale > 0.56) {
      P.scale = Math.max(0.55, P.scale - 0.07);
      hold = 0.6;
    } else if (ms > 21 && g.army.limit > 0.5) {
      g.army.limit -= 0.17;
      hold = 1.2;
    } else if (ms > 22 && q.bloom) {
      q.bloom = false;
      hold = 1.5;
    } else if (ms > 24) {
      slow += 1;
      hold = 2;
      if (slow === 3) {
        g.world.setGrass(false);
        if (S.quality === 'auto' && tier !== 'low') store.set('autoTier', tier === 'high' ? 'mid' : 'low');
      }
    } else if (ms < 17.2 && P.scale < 1) {
      P.scale = Math.min(1, P.scale + 0.03);
      hold = 1.6;
    }
  };
  if (import.meta.env.DEV) {
    Object.assign(window, { G: g, M, ready: true, NET: () => net });
    if (manual) return;
  }
  requestAnimationFrame(loop);
}
void boot();
