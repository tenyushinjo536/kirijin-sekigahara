// 紙面：陣立て・友人の部屋・操作・設定・戦績・史実
import { store } from '../core/math';
import { esc, records, type Row } from './hud';
import { ARM_NAME, type Arm } from '../combat/rules';
import { SIDE_NAME, type Side } from '../game/route';
import { HOSTS, STARTS } from '../game/field';
import type { Tier } from '../core/quality';

export interface Settings {
  quality: 'auto' | Tier;
  sens: number;
  shake: number;
  vol: number;
  /** 視界の拡大 */ zoom: number;
  /** 文字とボタンの大きさ */ ui: number;
  /** 攻撃の補助：0なし 1弱い 2強い */ aid: 0 | 1 | 2;
  /** 間合いの印を出すか */ maai: boolean;
  /** 右の空白でも斬る・構える・避けるか */ pad: boolean;
}
export const loadSettings = (): Settings => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    quality: store.get<Settings['quality']>('quality', 'auto'),
    sens: store.get('sens', 1),
    shake: store.get('shake', calm ? 0.3 : 1),
    vol: store.get('vol', 0.85),
    zoom: store.get('zoom', 1),
    ui: store.get('ui', 1),
    aid: store.get<Settings['aid']>('aid', 1),
    maai: store.get('maai', true),
    pad: store.get('pad', false)
  };
};
const box = () => document.getElementById('sheet-in')!,
  wrap = () => document.getElementById('sheet')!,
  $ = (id: string) => document.getElementById(id)!;
let onClose: () => void = () => {};
export function closeSheet(): void {
  wrap().hidden = true;
  const f = onClose;
  onClose = () => {};
  f();
}
/** 閉じた時の処理を呼ばずに片付ける */
export function dropSheet(): void {
  onClose = () => {};
  wrap().hidden = true;
}
export const sheetOpen = (): boolean => !wrap().hidden;
function open(html: string, close: () => void): void {
  box().innerHTML = html;
  onClose = close;
  wrap().hidden = false;
  box().scrollTop = 0;
  box()
    .querySelectorAll<HTMLElement>('[data-close]')
    .forEach(b => {
      b.onclick = closeSheet;
    });
}

// ---- 陣立て ----
export interface Muster {
  side: Side;
  second: Arm | null;
  /** 軍ごとの出発地点（0北 1中央 2南 3南西） */ start: [number, number];
}
export const loadMuster = (): Muster => {
  const p = store.get<number[]>('start', [2, 2]),
    n = (v: unknown) => (typeof v === 'number' && v >= 0 && v < 4 ? Math.floor(v) : 2);
  return { side: store.get<Side>('side', 0) === 1 ? 1 : 0, second: store.get<Arm | null>('second', 'yari'), start: [n(p?.[0]), n(p?.[1])] };
};
const SIDES = `<div class="pick" data-p="side"><button class="e" data-v="0"><b>家康軍（東軍）</b><span>石田三成を討てば勝ち、徳川家康が討たれたら負け</span></button><button class="w" data-v="1"><b>三成軍（西軍）</b><span>徳川家康を討てば勝ち、石田三成が討たれたら負け</span></button></div>`;
const ARM_NOTE: Record<Arm, string> = {
  katana: '',
  yari: '遠くから突く。柄は折れる',
  naginata: '広く薙ぎ払う。振りは遅い',
  teppo: '一発が重い。弾込めに約14秒'
};
const ARMS_UI = `<div class="pick arms" data-p="second">${(['yari', 'naginata', 'teppo'] as const).map(a => `<button data-v="${a}"><b>${ARM_NAME[a]}</b><span>${ARM_NOTE[a]}</span></button>`).join('')}<button data-v="none"><b>打刀だけ</b><span>得物は敵から奪う</span></button></div>`;
/** 出発地点。始まった後はどこへ行ってもよい */
const FROM: readonly (readonly string[])[] = [
  ['北。三成の本陣の正面', '中央。いちばんに仕掛ける', '南。宇喜多隊とぶつかる', '南西。大谷隊と向き合う'],
  ['北。三成の本陣を守る', '中央。井伊隊を迎え撃つ', '南。福島隊とぶつかる', '南西。松尾山の麓']
];
const startUi = (s: Side): string =>
  STARTS[s]!.map((h, i) => `<button data-v="${i}"><b>${HOSTS[h]!.short}隊</b><span>${FROM[s]![i]}</span></button>`).join('');
const START_UI = '<div class="pick arms" data-p="start"></div>';
function wirePick(m: Muster, changed: () => void): void {
  const from = box().querySelector<HTMLElement>('[data-p=start]'),
    show = () =>
      box()
        .querySelectorAll<HTMLButtonElement>('.pick button')
        .forEach(b => {
          const k = (b.parentElement as HTMLElement).dataset.p,
            v = b.dataset.v!;
          b.setAttribute(
            'aria-pressed',
            String(k === 'side' ? Number(v) === m.side : k === 'start' ? Number(v) === m.start[m.side] : (m.second ?? 'none') === v)
          );
        });
  const wire = () => {
    box()
      .querySelectorAll<HTMLButtonElement>('.pick button')
      .forEach(b => {
        b.onclick = () => {
          const k = (b.parentElement as HTMLElement).dataset.p,
            v = b.dataset.v!;
          if (k === 'side') {
            m.side = Number(v) as Side;
            store.set('side', m.side);
            if (from) {
              from.innerHTML = startUi(m.side);
              wire();
            }
          } else if (k === 'start') {
            m.start[m.side] = Number(v);
            store.set('start', m.start);
          } else {
            m.second = v === 'none' ? null : (v as Arm);
            store.set('second', m.second);
          }
          show();
          changed();
        };
      });
  };
  if (from) from.innerHTML = startUi(m.side);
  wire();
  show();
}
/** 名乗る名は友人との戦いと共通 */
export function muster(m: Muster, name: { get(): string; set(n: string): void }, go: () => void, close: () => void): void {
  open(
    `<h2>陣立て</h2><div class="two m"><div><h3>どちらの軍で戦うか</h3>${SIDES}<h3>出発地点<small>後はどこへでも行ける</small></h3>${START_UI}</div><div><h3>二つ目の得物<small>打刀は必ず差している</small></h3>${ARMS_UI}<div class="join name"><label for="m-name">名乗る名</label><input id="m-name" maxlength="10" autocomplete="off" placeholder="一介の武者" value="${esc(name.get())}"></div><div class="act"><button id="m-go">出陣する</button><button class="sub" data-close>戻る</button></div></div></div>`,
    close
  );
  wirePick(m, () => {});
  const nm = $('m-name') as HTMLInputElement;
  nm.oninput = nm.onchange = () => name.set(nm.value.trim());
  $('m-go').onclick = () => {
    dropSheet();
    go();
  };
}

// ---- 友人と ----
export interface Member {
  id: string;
  name: string;
  side: Side;
  second: Arm | null;
  host: boolean;
  me: boolean;
}
export interface LobbyHost {
  name: string;
  muster: Muster;
  /** 使える接続の説明 */ note: string;
  create(): void;
  join(code: string): void;
  leave(): void;
  start(): void;
  changed(): void;
  rename(n: string): void;
}
/** Claude のページで開いている時だけ現れる、招待のボタン（ほかの環境では何も出ない） */
const SHARE = '<claude-share></claude-share>';
let lobbyOn = false;
export function lobbyEntry(h: LobbyHost, code: string, err: string, close: () => void): void {
  lobbyOn = false;
  open(
    `<h2>友人と戦う</h2><p>同じ軍を選べば共闘、別の軍を選べば対戦になります（4人まで）。</p><div class="join"><label>名前<input id="l-name" maxlength="10" autocomplete="off" value="${esc(h.name)}"></label></div><div class="two"><div><h3>部屋を作る</h3><p>合言葉が出るので、友人に伝えてください。</p><div class="join"><button id="l-new">部屋を作る</button></div></div><div><h3>部屋に入る</h3><div class="join"><label>合言葉<input id="l-code" class="code" maxlength="6" inputmode="numeric" autocomplete="off" value="${esc(code)}"></label><button id="l-join">入る</button></div></div></div><p id="l-err" class="err" role="status">${esc(err)}</p><p style="font-size:14px">${h.note}</p>${SHARE}<div class="act"><button class="sub" data-close>戻る</button></div>`,
    close
  );
  const nm = $('l-name') as HTMLInputElement,
    cd = $('l-code') as HTMLInputElement;
  nm.onchange = nm.oninput = () => h.rename(nm.value.trim());
  $('l-new').onclick = () => {
    ($('l-new') as HTMLButtonElement).disabled = true;
    $('l-err').textContent = '部屋を用意しています…';
    h.create();
  };
  const go = () => {
    const c = cd.value.replace(/\D/g, '');
    if (c.length < 4) {
      $('l-err').textContent = '合言葉の数字を入れてください。';
      return;
    }
    $('l-err').textContent = '部屋を探しています…';
    h.join(c);
  };
  $('l-join').onclick = go;
  cd.onkeydown = e => {
    if (e.key === 'Enter') go();
  };
}
export function lobbyRoom(h: LobbyHost, code: string, list: readonly Member[], isHost: boolean, invite: string | null): void {
  const who = list
      .map(
        m =>
          `<li><b>${esc(m.name || '名無し')}${m.me ? '（自分）' : ''}</b><span>${SIDE_NAME[m.side]}</span><span>${m.second ? ARM_NAME[m.second] : '打刀だけ'}</span>${m.host ? '<span>大将</span>' : ''}</li>`
      )
      .join(''),
    both = new Set(list.map(m => m.side)).size > 1,
    note =
      list.length < 2
        ? '友人が入るのを待っています。'
        : both
          ? '両軍に分かれているので、対戦になります。'
          : '同じ軍なので、共闘になります。';
  if (lobbyOn && !wrap().hidden) {
    $('l-who').innerHTML = who;
    $('l-note').textContent = note;
    const b = document.getElementById('l-start') as HTMLButtonElement | null;
    if (b) b.disabled = list.length < 2;
    return;
  }
  lobbyOn = true;
  open(
    `<h2>陣立て</h2><p>合言葉</p><p class="code-now">${esc(code)}</p>${invite ? '<div class="join"><button class="mini sub" id="l-copy">招待の文を写す</button>' + SHARE + '</div>' : ''}<ul class="who" id="l-who">${who}</ul><p id="l-note" role="status">${note}</p><h3>どちらの軍で戦うか</h3>${SIDES}<h3>二つ目の得物</h3>${ARMS_UI}${isHost ? `<h3>出発地点（共闘の時）</h3>${START_UI}` : ''}<div class="act">${isHost ? '<button id="l-start">出陣する</button>' : '<p>大将が出陣を告げるのを待っています。</p>'}<button class="sub" id="l-out">部屋を出る</button></div>`,
    () => {
      lobbyOn = false;
      h.leave();
    }
  );
  wirePick(h.muster, () => h.changed());
  $('l-out').onclick = closeSheet;
  if (isHost) {
    const b = $('l-start') as HTMLButtonElement;
    b.disabled = list.length < 2;
    b.onclick = () => h.start();
  }
  const c = document.getElementById('l-copy');
  if (c && invite)
    c.onclick = () => {
      navigator.clipboard?.writeText(invite).then(
        () => {
          c.textContent = '写しました';
        },
        () => {
          c.textContent = '写せませんでした。合言葉を伝えてください';
        }
      );
    };
}
export function lobbyDone(): void {
  lobbyOn = false;
  dropSheet();
}

// ---- 操作 ----
export function howTo(touch: boolean, close: () => void): void {
  const T = `<table><tr><td>左半分</td><td>仮想スティックで移動。前へ倒しきると走る</td></tr><tr><td>右の何もない所</td><td>滑らせて見回す（エイム）。刃は、向いている方へ振る</td></tr><tr><td>斬撃の印</td><td>斬撃。続けて三連撃。横へ動きながらは横薙ぎ、下がりながらは引き斬り。押したまま滑らせても見回せる</td></tr><tr><td>ガードの印</td><td>押している間、構える。押し始めの0.15秒（9フレーム）に刃が届けば弾き</td></tr><tr><td>ステップの印</td><td>左のスティックの向きへ回避（出だし10フレームは無敵）</td></tr><tr><td>左上の地図</td><td>押すと陣図が開く。すき間を押すと戦いに戻る</td></tr><tr><td>ほかの右下の印</td><td>跳躍・持ち替え・敵を追う。相手がいる時は、名乗る／応じる・奪う／拾うの印が出る</td></tr><tr><td>右上の印</td><td>やめる（戦いへ戻る・題字へ戻る・ゲームをやめる、から選ぶ）、一時停止</td></tr></table><p>設定の「右の空白」で「斬る・構えるも」を選ぶと、何もない所のタップで斬撃、長押しでガード、素早い払いでステップもできる。</p>`;
  const K = `<table><tr><td>WASD</td><td>移動。Shiftを押し続けると走る</td></tr><tr><td>左クリック / J</td><td>斬撃。続けて三連撃。A・Dで横へ動きながらは横薙ぎ、Sで下がりながらは引き斬り</td></tr><tr><td>右クリック / K</td><td>ガード。押し始めの0.15秒（9フレーム）に刃が届けば弾き</td></tr><tr><td>Shift / L</td><td>押している向きへステップ回避</td></tr><tr><td>Space</td><td>跳躍</td></tr><tr><td>M</td><td>陣図を開く・閉じる</td></tr><tr><td>E</td><td>名乗る、名乗りに応じる。得物を奪う、拾う</td></tr><tr><td>1・2 / Q / ホイール</td><td>得物を持ち替える</td></tr><tr><td>R</td><td>火縄銃の弾込め</td></tr><tr><td>Tab / 中クリック</td><td>武将を目で追う・やめる</td></tr><tr><td>マウス / 矢印</td><td>見回す</td></tr><tr><td>Esc</td><td>一時停止、戦績、やめる</td></tr></table>`;
  open(
    `<h2>遊び方</h2>${touch ? T : K}<h3>勝ち負け</h3><ul><li>敵の総大将（徳川家康か石田三成）を討てば勝ち。味方の総大将が討たれたら負け。誰が討っても決着する。</li><li>自分が倒れても負けにはならない。次の武者として、味方のどの隊からでも出直せる。</li></ul>
<h3>合戦の進み方</h3><ul><li>午前7時50分に始まり、戦が進むほど時刻も進む。昼ごろ、小早川秀秋が寝返る。</li><li>選んだ隊と共に始まるが、後は盆地のどこへ行ってもよい。隊に付いて歩いても、一人で敵の本陣を目指してもよい。</li><li>陣図の凸は、藍が味方、朱が敵。大きいほど人数が多く、残りの人数が書いてある。金の縁は総大将の隊。押した所は目印になる。</li><li>開いている間も戦は続く。敵に狙われると、陣図は自然に閉じる。</li><li>画面の上は両軍の残り、地図の下は目の前の隊の残り。</li></ul>
<h3>戦い方</h3><ul><li>誰もが人間並みの体。足軽は一太刀、武将も数太刀で倒れ、自分も二、三度斬られれば倒れる。</li><li>斬撃は、向いている方へ決まった歩幅だけ踏み込んで振る。敵へひとりでに向き直ることはない。向きと間合いは自分で合わせる。</li><li>画面の真ん中の印が輪になれば、踏み込んで届く。青い輪は、刃筋に味方がいる。</li><li>刃も弾も、味方に当たる。横に味方がいる時は、突きか、下がりながらのまっすぐな一太刀が安全。</li><li>見えない所から刃が来る時は、画面のその側の端が赤くなり、掛け声が聞こえる。</li><li>空を切ると大きな隙ができる。構えた足軽は柄で受け、同じ太刀筋を続けると読まれる。三連撃の締めや走り込みの重い一太刀は、受けられても相手をよろめかせる。</li><li>弾くと相手の体幹が大きく崩れる。直後の斬撃は、速く重い「返し太刀」になる。</li><li>体幹が満ちた武将には赤い印が出る。斬撃で踏み込み、討ち取る。</li><li>連撃をすべて弾き切ると大きな隙ができる。</li><li>ガードを連打すると弾きの受付が9→5→2フレームに縮む。</li><li>「危」の突きにはステップで見切り。「危」の下段には跳ぶか後ろへ。</li><li>後ろから近づけば気づかれにくく、後ろからの太刀は武将も受けられない。</li><li>弾かれてよろけた足軽からは、槍や鉄砲を奪える。</li></ul>
<h3>一騎討ち</h3><ul><li>敵の武将の近くで「名乗る」を押し、相手が応じれば一騎討ちになる。相手から名乗ってきた時は、「応じる」か刃で受ければ始まる。応じなければ乱戦のまま。</li><li>その間、両軍の兵も武将も下がって見守る。その場にいるので、刃は互いに当たる。</li><li>総大将に名乗ると、まず護衛（本多忠勝、島左近）が代わりに立つ。深手の武将は応じずに退く。</li><li>作法は破れる。名乗らずに斬りかかる、名乗りの最中に斬る、鉄砲で撃つ、背を向けて逃げる、他人の一騎討ちに横槍を入れる。名乗りの後に破ると、敵の兵がしばらく自分を狙い、作法破りの数が戦績に残る。</li></ul>
<h3>敵と味方</h3><ul><li>足軽は六人ほどの組で肩を並べ、間合いの外でにらみ合い、機を見てそろって踏み込み、打っては下がる。人数の減った組は、控えの組と入れ替わる。</li><li>端の組は横へ回り込み、孤立した者は囲まれる。小頭の声（「囲め」「回り込め」「下がれ」など）で、組の動きが分かる。武将も総大将も、囲まれれば足軽に討たれる。</li><li>兵も武将も、味方に当たらない所へ動いてから得物を振る。味方が前にいる間は槍を立てる。振り始めた後に味方が入れば、手を止める。間に合わなければ当たる。</li><li>武将は、囲まれると味方の側へ下がり、空振りの隙を逃さない。よく弾く相手には拍子を変え、構えたままの相手には「危」の技を増やす。</li><li>武将は遠くの敵将にも挑み、押している時は総大将を狙う。深手を負うと退き、手当てをして戻る。</li><li>兵の多い側が戦線を押す。押し込まれると、本陣に敵がなだれ込む。</li></ul>
<h3>体と息</h3><ul><li>走る・斬る・跳ぶと息が上がる。切れると足が鈍り、体幹の戻りが遅れ、刀と銃口が揺れる。足を止めるか歩けば戻る。敵の武将も同じ。</li><li>深手を負うほど、足も体幹の戻りも鈍る。</li></ul>
<h3>火縄銃</h3><ul><li>${touch ? '右側を滑らせて視点を動かし、「狙う」で構えを入り切り、「撃つ」で撃つ。' : '右クリックの間ねらい、左クリックで撃つ。'}腰だめでも撃てるが、弾が散る。</li><li>構えると火蓋が切れ、銃の照門と照星で狙える。腰だめでは撃つ直前に火蓋を切るので、少し遅れる。</li><li>${touch ? '「弾込め」' : 'R'}で弾を込める。九つの手順で約14秒。各手順の終わり際にもう一度押すと少し速い。</li><li>斬られたり走ったりすると、その手順はやり直し。</li><li>ごくまれに不発になる。雨の中で火蓋を開けたまま待つと、口薬が湿って少し起きやすい。</li></ul>
<h3>${touch ? 'PCで遊ぶ場合' : 'スマホで遊ぶ場合'}</h3>${touch ? K : T}<div class="act"><button data-close>閉じる</button></div>`,
    close
  );
}

// ---- やめる ----
/** やめる前に一度だけ確かめる。押し間違いで戦を失わないように、戻る方を先に置く */
export function quitSheet(who: 'solo' | 'guest' | 'host', back: () => void, title: () => void, end: () => void): void {
  const T = {
    solo: 'この戦の途中経過は残りません。',
    guest: '友人との戦いは止まりません。やめると、あなただけが部屋を出ます。',
    host: '友人との戦いは止まりません。あなたが作った部屋なので、やめると友人の戦いも終わります。'
  };
  open(
    `<h2>やめる</h2><p>${T[who]}</p><div class="act"><button data-close>戦いへ戻る</button><button class="sub" id="p-title">題字へ戻る</button><button class="sub" id="p-end">ゲームをやめる</button></div>`,
    back
  );
  $('p-title').onclick = () => {
    dropSheet();
    title();
  };
  $('p-end').onclick = () => {
    dropSheet();
    end();
  };
}

// ---- 設定 ----
/** 全画面の切り替え。使えない環境（iPhoneのブラウザなど）では null */
const fsOn = (): boolean => !!document.fullscreenElement;
const fsCan = (): boolean => !!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false;
export function settings(
  s: Settings,
  apply: (s: Settings) => void,
  close: () => void,
  paused: null | { quit: () => void; rows: () => Row[]; armies: readonly [string, string]; online: boolean }
): void {
  const seg = (k: string, v: string, o: [string, string][]) =>
      `<div class="seg" data-k="${k}">${o.map(([a, b]) => `<button data-v="${a}" aria-pressed="${a === v}">${b}</button>`).join('')}</div>`,
    rg = (k: string, v: number, a: number, b: number) =>
      `<input id="set-${k}" type="range" min="${a}" max="${b}" step=".05" value="${v}" aria-label="${k}">`;
  open(
    `<h2>${paused ? '一時停止' : '設定'}</h2>${paused ? `${paused.online ? '<p>友人との戦いは止まりません。</p>' : ''}<div class="act" style="margin-top:4px"><button data-close>戦いへ戻る</button><button class="sub" id="p-rec">戦績</button><button class="sub" id="p-how">遊び方</button><button class="sub" id="p-quit">やめる</button></div><h3>設定</h3>` : ''}
<div class="set"><span>全画面</span><div class="seg"><button id="set-fs" aria-pressed="${fsOn()}">${fsOn() ? '元に戻す' : '全画面にする'}</button></div></div>
<div class="set" id="set-pad"><span>右の空白</span>${seg('pad', s.pad ? '1' : '0', [
      ['0', '見回すだけ'],
      ['1', '斬る・構えるも']
    ])}</div><p id="v-pad" class="tip"></p>
<div class="set"><span>攻撃の補助</span>${seg('aid', String(s.aid), [
      ['0', 'なし'],
      ['1', '弱い'],
      ['2', '強い']
    ])}</div><p id="v-aid" class="tip"></p>
<div class="set"><span>間合いと気配</span>${seg('maai', s.maai ? '1' : '0', [
      ['1', '出す'],
      ['0', '出さない']
    ])}</div>
<div class="set"><span>視界の拡大</span>${rg('zoom', s.zoom, 1, 2)}<b id="v-zoom" style="min-width:3.4em"></b></div>
<div class="set"><span>文字とボタン</span>${rg('ui', s.ui, 0.8, 1.4)}<b id="v-ui" style="min-width:3.4em"></b></div>
<div class="set"><span></span><div class="seg"><button id="set-1x">大きさを元に戻す</button></div></div>
<div class="set"><span>画質</span>${seg('quality', s.quality, [
      ['auto', '自動'],
      ['low', '軽い'],
      ['mid', '標準'],
      ['high', '高い']
    ])}</div><div class="set"><span>見回す速さ</span>${rg('sens', s.sens, 0.4, 2)}</div><div class="set"><span>画面の揺れ</span>${rg('shake', s.shake, 0, 1.2)}</div><div class="set"><span>音量</span>${rg('vol', s.vol, 0, 1)}</div><p id="set-msg" style="min-height:1.7em"></p>${paused ? '' : '<div class="act"><button data-close>閉じる</button></div>'}`,
    close
  );
  const save = () => {
      for (const [k, v] of Object.entries(s)) store.set(k, v);
      apply(s);
    },
    nums = () => {
      for (const k of ['zoom', 'ui'] as const) {
        $('v-' + k).textContent = `${Math.round(s[k] * 100)}%`;
        ($('set-' + k) as HTMLInputElement).value = String(s[k]);
      }
    };
  nums();
  for (const k of ['sens', 'shake', 'vol', 'zoom', 'ui'] as const)
    ($('set-' + k) as HTMLInputElement).oninput = e => {
      s[k] = Number((e.target as HTMLInputElement).value);
      nums();
      save();
    };
  const AID = [
      '斬撃も構えも、向きと間合いは自分で合わせる。',
      '一騎討ちの間だけ、視線がゆるく相手を追う（見回せば外れる）。斬撃の向きと間合いは自分で合わせる。',
      '押すと近くの敵へ向き直り、踏み込みの長さも相手に合わせる。'
    ],
    tip = () => {
      $('v-aid').textContent = AID[s.aid]!;
      $('v-pad').textContent = s.pad
        ? '何もない所のタップで斬撃、長押しでガード、素早い払いでステップ。ゆっくり滑らすと見回す。'
        : '何もない所は、滑らせて見回すだけ。斬撃・ガード・ステップは右下の印で出す。';
    };
  tip();
  const pickSeg = (k: string, f: (v: number) => void) => {
    const L = box().querySelectorAll<HTMLButtonElement>(`[data-k=${k}] button`);
    L.forEach(b => {
      b.onclick = () => {
        f(Number(b.dataset.v));
        L.forEach(q => q.setAttribute('aria-pressed', String(q === b)));
        save();
      };
    });
  };
  pickSeg('aid', v => {
    s.aid = v as Settings['aid'];
    tip();
  });
  pickSeg('maai', v => {
    s.maai = v === 1;
  });
  pickSeg('pad', v => {
    s.pad = v === 1;
    tip();
  });
  for (const k of ['set-pad', 'v-pad']) $(k).hidden = !document.body.classList.contains('touch');
  $('set-1x').onclick = () => {
    s.zoom = s.ui = 1;
    nums();
    save();
  };
  const fs = $('set-fs'),
    fsText = () => {
      fs.textContent = fsOn() ? '元に戻す' : '全画面にする';
      fs.setAttribute('aria-pressed', String(fsOn()));
    };
  fs.onclick = async () => {
    if (!fsCan() && !fsOn()) {
      $('set-msg').textContent = 'このブラウザでは全画面にできません。ホーム画面に追加して開くと、広く表示できる場合があります。';
      return;
    }
    try {
      if (fsOn()) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      $('set-msg').textContent = 'この環境では全画面にできませんでした。';
    }
    fsText();
  };
  box()
    .querySelectorAll<HTMLButtonElement>('[data-k=quality] button')
    .forEach(b => {
      b.onclick = () => {
        s.quality = b.dataset.v as Settings['quality'];
        box()
          .querySelectorAll('[data-k=quality] button')
          .forEach(q => q.setAttribute('aria-pressed', String(q === b)));
        save();
        $('set-msg').innerHTML =
          '画質は読み込み直すと切り替わります。<button id="set-re" style="min-height:44px;border-bottom:1.5px solid">今すぐ読み込み直す</button>';
        $('set-re').onclick = () => location.reload();
      };
    });
  if (paused) {
    const back = onClose,
      again = () => settings(s, apply, back, paused);
    $('p-quit').onclick = paused.quit;
    $('p-how').onclick = () => {
      onClose = () => {};
      howTo(document.body.classList.contains('touch'), again);
    };
    $('p-rec').onclick = () => {
      onClose = () => {};
      recordSheet(paused.rows(), paused.armies, again);
    };
  }
}
export function recordSheet(rows: readonly Row[], armies: readonly [string, string], close: () => void): void {
  open(`<h2>戦績</h2>${records(rows, armies)}<div class="act"><button data-close>閉じる</button></div>`, close);
}

// ---- 史実 ----
export function notes(close: () => void): void {
  const a = (u: string, t: string) => `<br><a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  open(
    `<h2>史実と出典</h2>
<h3>合戦の流れ</h3><ul>
<li>霧と開戦：霧が薄くなったのを機に井伊・松平隊が動き、午前8時頃に宇喜多隊へ発砲したとされる。${a('https://www.kankou-gifu.jp/spot/detail_6729.html', '岐阜県観光連盟「関ケ原古戦場 開戦地」')}${a('https://www.kankou-gifu.jp/spot/detail_6725.html', '同「松平忠吉・井伊直政陣跡」')}</li>
<li>狼煙：黒田・細川隊は丸山から開戦の狼煙を上げた。${a('https://www.kankou-gifu.jp/spot/detail_6723.html', '同（丸山の狼煙場）')}</li>
<li>陣場野：家康は合戦の最中、午前11時頃に、笹尾山の東南1kmの陣場野へ本陣を進めた。${a('https://www.kankou-gifu.jp/spot/detail_6728.html', '同（家康最後の陣）')}${a('https://tabi-mag.jp/gi0021/', 'ニッポン旅マガジン「徳川家康最後の陣跡」')}</li>
<li>寝返り：藤堂・京極隊と戦っていた大谷吉継の隊を、正午頃、松尾山の小早川秀秋が攻めた。${a('https://serai.jp/hobby/1151306/2', 'サライ.jp（大谷吉継と小早川秀秋）')}</li>
<li>笹尾山：三成は馬防柵と竹矢来を二重に築き、島左近を前に置いた。${a('https://tabi-mag.jp/ishidamitsunari-course/', 'ニッポン旅マガジン「石田三成コース」')}</li>
<li>兵数：通説の数。本によって違い、松平・京極・徳川本隊の数は目安。目の前の兵一人は、そのおよそ20〜250人分にあたる。${a('https://visualthinking.jp/project/infographic/battle-of-sekigahara', '図解「関ヶ原の戦い」（兵数）')}</li></ul>
<h3>地形</h3><ul>
<li>国土地理院の標高タイル（DEM10B）を加工。笹尾山・天満山・松尾山・伊吹山の並びは実際のまま、水平0.4倍、高さは1.3倍に強調。${a('https://maps.gsi.go.jp/development/ichiran.html', '国土地理院 地理院タイル一覧')}</li>
<li>陣跡の位置：一部は © OpenStreetMap contributors のデータによる。${a('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}</li></ul>
<h3>一騎討ち</h3><ul>
<li>名乗りを上げている間は斬りつけないのが作法とされた。平安時代の末から盛んで、鉄砲と集団の戦いが広まるにつれて廃れたという。関ヶ原の頃には、もう当たり前のものではなかった。${a('https://japanese-wiki-corpus.github.io/history/Nanori.html', 'Japanese Wiki Corpus「Nanori」')}</li>
<li>一騎討ちは、乱戦の中でたまたま向き合うか、示し合わせて起きた。${a('https://ja.wikid.org/%E4%B8%80%E9%A8%8E%E8%A8%8E%E3%81%A1', 'ja.wikid.org「一騎討ち」')}</li>
<li>関ヶ原では、大谷吉継の家臣の湯浅五助が藤堂仁右衛門に討たれる時、主の首を埋めた所を明かさないよう頼み、仁右衛門がそれを守ったと伝わる。${a('https://www.asahi-net.or.jp/~jt7t-imfk/taiandir/x060.htm', '湯浅五助の墓の話')}</li></ul>
<h3>足軽の戦い方と、NPCの考え方</h3><ul>
<li>槍：大勢で戦う時は、皆で拍子を合わせ、穂先をそろえて上から叩く。突いてよいのは、一人か二人で出会った時。敵を崩しても一町より遠くへは追わず、旗のある陣で固まる。江戸時代初めの『雑兵物語』に出てくる、槍足軽の小頭の心得。${a('https://serai.jp/hobby/1265994', 'サライ.jp（『雑兵物語』の槍の話）')}</li>
<li>槍衾：槍先を前へ向け、隙間なく並ぶ。大勢の接近戦の中心は、刀ではなく槍だった。${a('https://www.touken-world.jp/tips/45927/', '刀剣ワールド「合戦の武具」')}</li>
<li>戦列の押し引き：列どうしは間合いの外でにらみ合い、数歩踏み込んで短く打ち合っては離れる。古代ローマの戦いの研究で論じられている見方で、関ヶ原にも当てはめたのはこのゲームの推測。${a('https://acoup.blog/2025/12/18/intermission-battle-pulses/', 'Bret Devereaux「Battle Pulses」')}${a('https://gwern.net/doc/history/2000-sabin.pdf', 'Philip Sabin「The Face of Roman Battle」')}</li>
<li>囲む時の割り振り：一人の相手に近づける人数と、同時に斬りかかれる人数に枠を設ける。${a('https://www.taylorfrancis.com/books/9780429054969/chapters/10.1201/9780429054969-3', 'Michael Dawe「Beyond the Kung-Fu Circle」')}</li>
<li>味方の射線に入らず、さえぎられた時は撃たない：銃の戦いを描くゲームの考え方を、槍と刀にも使った。${a('https://web.eecs.umich.edu/~sugih/courses/eecs494/fall06/lectures/lecture18-halo2.pdf', 'ミシガン大学の講義資料（Halo 2 のAI）')}</li></ul>
<h3>武将と武具</h3><ul>
<li>井伊直政：赤備えを率い、当主の兜は金の天衝。${a('https://www.mlit.go.jp/tagengo-db/common/001554572.pdf', '国土交通省 多言語解説文「井伊家の甲冑」')}</li>
<li>徳川家康：関ヶ原で着たと伝わる歯朶具足と、位置を示した金扇の馬標。${a('https://www.mlit.go.jp/tagengo-db/common/001558304.pdf', '同「歯朶具足」')}${a('https://www.mlit.go.jp/tagengo-db/common/001558308.pdf', '同「金扇馬標」')}</li>
<li>本多忠勝：黒糸威の胴丸具足。鹿角の脇立、獅噛の前立、肩から掛ける大数珠。槍は笹の葉形の穂の蜻蛉切。${a('https://online.bunka.go.jp/heritages/detail/210439', '文化遺産オンライン「黒糸威胴丸具足（本多忠勝所用）」')}</li>
<li>福島正則：黒田長政と兜を取り替え、大水牛の脇立の兜を手にした。${a('https://www.city.fukuoka.lg.jp/keizai/museum-gakugei/charm/fcm3d.html', '福岡市「黒漆塗桃形大水牛脇立兜」')}</li>
<li>宇喜多秀家：所用と伝わる、黒漆塗に桐紋の蒔絵の五枚胴具足。関ヶ原では福島正則の隊とぶつかった。${a('https://www.okayama-kanko.jp/okatabi/detail_1879.html', '岡山観光WEB「宇喜多氏の歴史」')}${a('https://tabi-mag.jp/gi0546/', 'ニッポン旅マガジン「宇喜多秀家陣跡」')}</li>
<li>島津義弘：所用と伝わる、紺糸威の胴丸。${a('https://www.ii-museum.jp/2018-x', '井伊美術館「井伊×島津」')}</li>
<li>島左近：『常山紀談』の話では、朱の天衝の立物、溜塗の革胴、浅葱木綿の羽織。${a('https://nihonsizatugaku.net/onisakon/', '「関ヶ原の戦い」での島左近')}</li>
<li>石田三成：所用と伝わる具足は、乱髪の兜に金の天衝、溜塗の胴を革紐で斜めに綴じ、草摺は銀塗。${a('https://www.ii-museum.jp/ishidamitsunari', '井伊美術館「石田三成」')}</li>
<li>火縄銃：玉薬と弾を込めて突き、火皿に口薬を入れて蓋をし、火縄を挟み、蓋を開けて頬に当てて撃つ。早合で手早く込めた。具足では弾を止められなかった。${a('https://www.mlit.go.jp/tagengo-db/common/001653353.pdf', '国土交通省 多言語解説文「火縄銃の発射」')}${a('https://www.mlit.go.jp/tagengo-db/common/001653354.pdf', '同「鉄砲隊の装備」')}</li></ul>
<h3>体と動き</h3><ul>
<li>背丈：当時の男性の平均とされる157cmに合わせた。家康は、位牌の高さから推定された159cm。${a('https://www.excite.co.jp/news/article/Book_stand_18912/', '『日本史有名人の身体測定』の紹介記事')}${a('https://www.news-postseven.com/archives/20161022_457512.html', 'NEWSポストセブン「徳川家康」ほか')}</li>
<li>関節：武将と兵のすべての構えと技で、股・膝・肩・肘の曲がりが、20〜44歳の男性の測定値に収まる。${a('https://archive.cdc.gov/www_cdc_gov/ncbddd/jointrom/index.html', '米疾病対策センター「Joint Range of Motion Study」')}</li>
<li>走り：片足が地面についている時間は、時速9kmで一周の約38%、13kmで約33%という測定に合わせた。${a('https://pmc.ncbi.nlm.nih.gov/articles/PMC9760857', 'Patoz ほか 2022')}</li>
<li>太刀筋：腰、胸、手、切先の順に速くなる。体の幹から末端へ速さを伝える考え方は、投げる・打つ動きの研究による。${a('https://pmc.ncbi.nlm.nih.gov/articles/PMC9727238/', '投球の運動連鎖の研究')}</li>
<li>反応：見てから体が動くまで、単純なものでも0.2秒前後かかる。兵も武将も、それより早くは避けない。${a('https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455', '単純反応時間の研究（Frontiers in Human Neuroscience, 2015）')}</li>
<li>息：安静時の呼吸は1分に12〜20回。西洋の板金鎧を着けて走ると、着けない時の1.9倍のエネルギーを使ったという測定がある。${a('https://www.ncbi.nlm.nih.gov/books/NBK537306/', 'StatPearls（米国立医学図書館）')}${a('https://pmc.ncbi.nlm.nih.gov/articles/PMC3248716', 'Askew ほか 2011')}</li></ul>
<h3>このゲームで決めたこと（演出）</h3><ul><li>武将同士や自分との一騎討ちとその勝敗、名乗りの文句、護衛が総大将の脇を離れないこと、総大将が太刀を取って戦うこと。実際には、石田三成も徳川家康もこの戦場では討たれていない。</li><li>隊が前線を移る順番と時刻、家康の総攻め、戦の進み具合で時刻が早まること、小早川がためらう長さ。</li><li>東軍を白地に三つ葉、西軍を黒地に大一大万大吉の旗で統一したこと、小雨と松明、福島正則の具足の色、面頬や手足の拵え。</li><li>家康のほかの武将の背丈、振りの速さと力が伝わる間、息が切れる速さと戻る速さ、首と胴のひねりの限り。日本の具足を着けて走った測定は見つけられなかった。</li><li>弾込めの所要時間と不発の割合は、手順をもとに決めた値。</li><li>足軽の組の人数、肩を並べる間、にらみ合う隔たり、小頭の掛け声の言葉。関ヶ原での並び方を数で示した史料は見つけられなかった。</li><li>隊の細かな立ち位置と街道の位置は、陣跡と現在の地形からの推定。</li></ul>
<h3>諸説あるもの</h3><ul><li>布陣や開戦の経緯、小早川が動いた時刻は江戸時代の軍記に基づく通説で、近年は見直しも進んでいる。${a('https://gendai.media/articles/-/160532', '現代ビジネス（関ヶ原の見直し）')}</li><li>宇喜多秀家・島津義弘・石田三成の具足は「所用と伝わる」もので、この日に着ていたかは分からない。島津義弘には緋糸威の具足で臨んだという伝えもある。${a('http://www.rekimin-sekigahara.jp/main/exhibition/armor/3333.html', '関ケ原町歴史民俗資料館「阿古陀形兜緋糸威中札二枚胴具足」')}</li><li>大一大万大吉の印は石田三成が用いたと伝わるが、江戸時代前期の史料には見えないという。${a('https://www.pref.shiga.lg.jp/ab00/9922.html', '滋賀県「石田三成、その人物像とは」')}</li></ul><div class="act"><button data-close>閉じる</button></div>`,
    close
  );
}
