// 体の点検：すべての構えと動きについて、関節が人の動く範囲に収まっているか、構えの重心が足の上にあるか、
// 斬る力が腰→胸→手→切先の順に伝わっているかを調べる。 npm run body
//  - 関節の範囲は CDC の測定値（男性20〜44歳の平均）。測定のない首・胴のひねりと、体重をかけた足首は目安の値を使う
//  - 体の各部の重さの割合と重心の位置は、生体力学で広く使われる値（Winter）による
import { B } from '../src/actors/model';
import { P, Rig, newPose } from '../src/actors/rig';
import { CLIPS, S, evalClip, gait, strideOf, type ClipName } from '../src/actors/anim';
import { JOINT } from '../src/actors/human';

const D = 180 / Math.PI,
  rig = new Rig(),
  all = process.argv.includes('--all');
type V = [number, number, number];
const ax = (b: number, k: 0 | 1 | 2): V => {
    const R = rig.R[b]!,
      i = k * 3;
    return [R[i]!, R[i + 1]!, R[i + 2]!];
  },
  at = (b: number): V => [rig.T[b * 3]!, rig.T[b * 3 + 1]!, rig.T[b * 3 + 2]!],
  neg = (a: V): V => [-a[0], -a[1], -a[2]],
  dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  ang = (a: V, b: V) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * D;
/** いまの姿勢の関節の角度（度） */
function joints(): Record<string, number> {
  const o: Record<string, number> = {},
    H = B.hip;
  for (const [n, th, sh, ft, ua, fa, ha] of [
    ['右', B.thR, B.shR, B.ftR, B.uaR, B.faR, B.haR],
    ['左', B.thL, B.shL, B.ftL, B.uaL, B.faL, B.haL]
  ] as const) {
    const t = neg(ax(th, 1));
    o[n + '股・曲げ'] = Math.atan2(dot(t, ax(H, 2)), -dot(t, ax(H, 1))) * D;
    o[n + '膝・曲げ'] = ang(t, neg(ax(sh, 1)));
    o[n + '足首・起こす'] = 90 - ang(ax(sh, 1), ax(ft, 2));
    const a = neg(ax(ua, 1)),
      f = neg(ax(fa, 1));
    o[n + '肩・上げ'] = ang(a, neg(ax(B.chest, 1)));
    o[n + '肘・曲げ'] = ang(a, f);
    o[n + '手首・曲げ'] = ang(f, neg(ax(ha, 2)));
  }
  const turn = (a: number, b: number) => {
    const z = ax(b, 2);
    return Math.abs(Math.atan2(dot(z, ax(a, 0)), dot(z, ax(a, 2)))) * D;
  };
  o['胴・ひねり'] = turn(B.hip, B.chest);
  o['首・ひねり'] = turn(B.chest, B.head);
  return o;
}
/** 範囲からはみ出した量（度） */
const over = (k: string, v: number): number => {
  const n = k.replace(/^[右左]/, ''),
    r = JOINT[n as keyof typeof JOINT];
  return r ? Math.max(r[0] - v, v - r[1], 0) : 0;
};
/** 全身の重心（武器は持ち手の少し先に置いた重さとして足す） */
function mass(gear: number, len: number): V {
  const S0: V = [0, 0, 0];
  let w = 0;
  const add = (m: number, p: V) => {
      w += m;
      for (let i = 0; i < 3; i++) S0[i]! += p[i]! * m;
    },
    mid = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k],
    pt = (b: number, x: number, y: number, z: number): V => {
      const o: V = [0, 0, 0];
      rig.pt(b, x, y, z, o);
      return o;
    };
  add(0.081, pt(B.head, 0, 0.12, 0.02));
  add(0.497, mid(at(B.hip), pt(B.chest, 0, 0.22, 0), 0.5));
  for (const [th, sh, ft, ua, fa, ha] of [
    [B.thR, B.shR, B.ftR, B.uaR, B.faR, B.haR],
    [B.thL, B.shL, B.ftL, B.uaL, B.faL, B.haL]
  ] as const) {
    add(0.1, mid(at(th), at(sh), 0.433));
    add(0.0465, mid(at(sh), at(ft), 0.433));
    add(0.0145, pt(ft, 0, -0.05, 0.05));
    add(0.028, mid(at(ua), at(fa), 0.436));
    add(0.016, mid(at(fa), at(ha), 0.43));
    add(0.006, at(ha));
  }
  if (gear) {
    const d = ax(B.wp, 1),
      g = rig.grip;
    add(gear, [g[0] + d[0] * len, g[1] + d[1] * len, g[2] + d[2] * len]);
  }
  return [S0[0] / w, S0[1] / w, S0[2] / w];
}
/** 重心が両足の囲む範囲の内側にどれだけ入っているか（m。負なら外） */
function margin(c: V): number {
  const q: [number, number][] = [];
  for (const ft of [B.ftR, B.ftL])
    for (const [x, z] of [
      [-0.045, -0.06],
      [0.045, -0.06],
      [0.05, 0.17],
      [-0.05, 0.17]
    ] as const) {
      const o: V = [0, 0, 0];
      rig.pt(ft, x, -0.08, z, o);
      if (o[1] < 0.06) q.push([o[0], o[2]]);
    }
  q.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!),
    half = (L: [number, number][]) => {
      const h: [number, number][] = [];
      for (const p of L) {
        while (h.length > 1 && cr(h[h.length - 2]!, h[h.length - 1]!, p) <= 0) h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    },
    hull = [...half(q), ...half([...q].reverse())];
  let m = 1e9;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length]!,
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    m = Math.min(m, cr(a, b, [c[0], c[2]]) / l);
  });
  return m;
}
let bad = 0;
const line = (name: string, o: Map<string, [number, number]>) => {
  const w = [...o]
    .map(([k, [v, t]]) => [k, v, over(k, v), t] as const)
    .filter(q => q[2] > 0.5)
    .sort((a, b) => b[2] - a[2]);
  if (w.length) bad++;
  if (w.length || all)
    console.log(
      name.padEnd(12),
      w.map(([k, v, d, t]) => `${k}${v.toFixed(0)}°(+${d.toFixed(0)}${t >= 0 ? ` @${t.toFixed(2)}` : ''})`).join('  ') || '範囲内'
    );
};
const peak = (m: Map<string, [number, number]>, t: number) => {
  for (const [k, v] of Object.entries(joints())) {
    const c = m.get(k);
    if (!c || over(k, v) > over(k, c[0])) m.set(k, [v, t]);
  }
};
console.log('― 構え：関節の範囲と、重心の余裕（cm、正なら足の上）');
const GEAR: Record<string, [number, number]> = {
  yari: [0.045, 0.55],
  yariUp: [0.045, 0.7],
  nagi: [0.04, 0.5],
  nguard: [0.04, 0.5],
  teppo: [0.06, 0.35],
  teppoKneel: [0.06, 0.35],
  teppoRest: [0.06, 0.35]
};
for (const [k, p] of Object.entries(S)) {
  rig.solve(p);
  const m = new Map<string, [number, number]>();
  peak(m, -1);
  const g = GEAR[k] ?? [0.02, 0.25],
    c = margin(mass(g[0], g[1])) * 100;
  if (c < 0) bad++;
  console.log((c < 0 ? '× ' : '○ ') + k.padEnd(11), `重心 ${c.toFixed(1)}`);
  line('', m);
}
console.log('― 技と崩れ');
const p = newPose();
for (const [n, c] of Object.entries(CLIPS)) {
  const m = new Map<string, [number, number]>();
  for (let t = 0; t <= Math.min(c.len, 4); t += 1 / 60) {
    evalClip(c, t, p);
    rig.solve(p);
    peak(m, t);
  }
  line(n, m);
}
console.log('― 歩みと走り（速さ m/秒：1分あたりの歩数）');
for (const v of [1, 1.4, 2, 3, 4.4, 5.4]) {
  const m = new Map<string, [number, number]>();
  for (let i = 0; i < 40; i++) {
    p.set(v > 3 ? S.runKat : S.chudan);
    gait(p, i / 40, v, 0, 1);
    rig.solve(p);
    peak(m, i / 40);
  }
  console.log(`${v}`.padEnd(5), `${((v / strideOf(v)) * 120).toFixed(0)}歩`);
  line('', m);
}
console.log('― 力の伝わり：腰→胸→手→切先が、いちばん速くなる時刻（当たる時刻からの差、ミリ秒）');
for (const n of ['kesa', 'hidari', 'men', 'yoko', 'age', 'tsuki', 'yTsuki', 'nYoko', 'nGyaku', 'nOroshi'] as ClipName[]) {
  const c = CLIPS[n],
    h = c.hit!,
    dt = 1 / 240,
    T = { 腰: [0, 0], 胸: [0, 0], 手: [0, 0], 切先: [0, 0] } as Record<string, number[]>;
  let q: { hw: number; cw: number; g: V; t: V } | null = null;
  for (let t = h - 0.3; t < h + 0.12; t += dt) {
    evalClip(c, t, p);
    rig.solve(p);
    const hz = ax(B.hip, 2),
      cz = ax(B.chest, 2),
      g: V = [...rig.grip],
      e: V = [...rig.tip],
      hw = Math.atan2(hz[0], hz[2]),
      cw = Math.atan2(cz[0], cz[2]),
      hp = at(B.hip),
      cp = at(B.chest);
    const now = { hw: hw + hp[2] * 2 + p[P.hp]! * 0.7, cw: cw - hw + (cp[2] - hp[2]) * 2 + p[P.tp]! * 0.7, g, t: e };
    if (q) {
      const d = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / dt,
        s: Record<string, number> = { 腰: Math.abs(now.hw - q.hw) / dt, 胸: Math.abs(now.cw - q.cw) / dt, 手: d(g, q.g), 切先: d(e, q.t) };
      for (const k in s) if (s[k]! > T[k]![0]!) T[k] = [s[k]!, t];
    }
    q = now;
  }
  console.log(
    n.padEnd(9),
    Object.entries(T)
      .map(
        ([k, [v, t]]) => `${k} ${((t! - h) * 1000).toFixed(0).padStart(4)}${k === '手' || k === '切先' ? `（${v!.toFixed(1)}m/秒）` : ''}`
      )
      .join('  ')
  );
}
console.log(bad ? `範囲を外れたもの ${bad} 件` : 'すべて範囲内');
process.exitCode = bad ? 1 : 0;
