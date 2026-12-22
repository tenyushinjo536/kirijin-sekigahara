// 画面の向き。スマホでは縦に持っていても画面ごと90度回し、いつも横向きで描く。
// 向きを固定できない端末（iPhoneのブラウザなど）でも、同じ配置で遊べるようにするため
export const view = {
  /** 描く広さ（回した後の幅と高さ） */ w: innerWidth,
  h: innerHeight,
  /** 縦に持たれていて、画面を回している */ turned: false
};
let typing = false,
  upright = false;
/** 遊び終えた後は画面を回さず、端末を持っている向きのまま見せる */
export function stayUpright(on: boolean): void {
  upright = on;
}
/** 広さと向きを決め直す。touch は指で遊ぶ端末かどうか */
export function fitView(touch: boolean): void {
  const W = innerWidth,
    H = innerHeight,
    r = document.documentElement;
  view.turned = touch && H > W && !typing && !upright;
  view.w = view.turned ? H : W;
  view.h = view.turned ? W : H;
  r.classList.toggle('turned', view.turned);
  r.classList.toggle('short', view.h <= 460);
  r.classList.toggle('tiny', view.h <= 350);
  const cs = getComputedStyle(r),
    gap = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
  r.classList.toggle('slim', view.w - gap('--sl') - gap('--sr') < 760);
  r.style.setProperty('--vw', `${view.w / 100}px`);
  r.style.setProperty('--vh', `${view.h / 100}px`);
  const s = document.getElementById('stage')!.style;
  s.width = `${view.w}px`;
  s.height = `${view.h}px`;
}
/** 文字を打つ間は、端末のキーボードと同じ向きに戻す */
export function watchTyping(refit: () => void): void {
  const set = (on: boolean) => {
      if (typing !== on) {
        typing = on;
        refit();
      }
    },
    field = (e: Event) => e.target instanceof HTMLInputElement && e.target.type !== 'range';
  addEventListener('focusin', e => {
    if (field(e)) set(true);
  });
  addEventListener('focusout', e => {
    if (field(e)) setTimeout(() => set(document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range'), 60);
  });
}
/** 指の位置を、回した後の座標に直す */
export const px = (e: { clientX: number; clientY: number }): number => (view.turned ? e.clientY : e.clientX);
export const py = (e: { clientX: number; clientY: number }): number => (view.turned ? innerWidth - e.clientX : e.clientY);
