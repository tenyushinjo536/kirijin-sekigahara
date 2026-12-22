// 筆：穂の一本一本の擦れまで線で描き、筆文字と墨の帯をその場で作る（書体ファイルは使わない）
import { clamp, lerp, rng, smooth, TAU } from '../core/math';

type Pt = readonly [number, number, number]; // x, y（0〜100）, 太さの倍率
type Stroke = readonly Pt[];
// 画ごとの運筆
const KANJI: Record<string, { w: number; s: readonly Stroke[] }> = {
  危: {
    w: 11,
    s: [
      [
        [45, 3, 1.1],
        [36, 17, 0.9],
        [21, 31, 0.15]
      ],
      [
        [37, 15, 0.9],
        [52, 14, 0.75],
        [67, 13, 1.15],
        [61, 24, 0.8],
        [50, 37, 0.2]
      ],
      [
        [9, 40, 1.1],
        [40, 37.5, 0.75],
        [93, 36, 1.25]
      ],
      [
        [26, 39, 1.05],
        [23, 62, 0.95],
        [15, 82, 0.6],
        [3, 97, 0.1]
      ],
      [
        [42, 54, 0.85],
        [58, 52.5, 0.7],
        [75, 51, 1.15],
        [74, 63, 0.9],
        [71, 73, 0.75],
        [61, 71, 0.15]
      ],
      [
        [41, 54, 0.95],
        [40, 74, 0.9],
        [41, 87, 1.05],
        [52, 92, 0.95],
        [74, 92, 0.9],
        [86, 90, 1.1],
        [90, 75, 0.12]
      ]
    ]
  },
  討: {
    w: 9.5,
    s: [
      [
        [21, 4, 0.5],
        [32, 14, 1.25]
      ],
      [
        [4, 25, 1],
        [26, 23, 0.7],
        [49, 21.5, 1.1]
      ],
      [
        [14, 37, 0.9],
        [28, 35.8, 0.65],
        [41, 35, 1]
      ],
      [
        [14, 49, 0.9],
        [28, 48, 0.65],
        [41, 47, 1]
      ],
      [
        [15, 61, 0.9],
        [17, 76, 0.75],
        [18, 91, 0.85]
      ],
      [
        [15, 62, 0.8],
        [30, 60.5, 0.65],
        [43, 60, 1.05],
        [40, 88, 0.75]
      ],
      [
        [18, 86, 0.75],
        [40, 84.5, 0.8]
      ],
      [
        [51, 34, 1.1],
        [72, 32, 0.75],
        [98, 30, 1.2]
      ],
      [
        [78, 5, 1.15],
        [79, 40, 0.95],
        [80, 78, 1],
        [77, 92, 1],
        [64, 83, 0.12]
      ],
      [
        [57, 48, 0.5],
        [66, 62, 1.25]
      ]
    ]
  },
  死: {
    w: 10.5,
    s: [
      [
        [6, 13, 1.1],
        [45, 11, 0.75],
        [95, 9.5, 1.25]
      ],
      [
        [37, 13, 0.95],
        [30, 33, 0.8],
        [9, 57, 0.15]
      ],
      [
        [30, 35, 0.85],
        [42, 33.5, 0.7],
        [52, 33, 1.05],
        [44, 60, 0.9],
        [28, 82, 0.6],
        [7, 97, 0.1]
      ],
      [
        [27, 51, 0.5],
        [38, 62, 1.15]
      ],
      [
        [86, 31, 1],
        [74, 42, 0.75],
        [61, 50, 0.3]
      ],
      [
        [60, 25, 1.1],
        [60, 62, 0.95],
        [61, 80, 1.05],
        [70, 87, 0.95],
        [86, 86, 1.05],
        [92, 68, 0.12]
      ]
    ]
  },
  取: {
    w: 9,
    s: [
      [
        [5, 14, 1],
        [30, 12, 0.7],
        [56, 10.5, 1.1]
      ],
      [
        [17, 14, 0.95],
        [18, 45, 0.8],
        [18, 77, 0.85]
      ],
      [
        [43, 13, 1],
        [43.5, 55, 0.9],
        [43, 97, 0.55]
      ],
      [
        [18, 34, 0.75],
        [42, 33, 0.7]
      ],
      [
        [18, 54, 0.75],
        [42, 53, 0.7]
      ],
      [
        [3, 82, 1.05],
        [27, 76, 0.8],
        [55, 66, 0.4]
      ],
      [
        [54, 27, 0.95],
        [72, 25, 0.7],
        [89, 24, 1.15],
        [80, 52, 0.9],
        [66, 76, 0.6],
        [47, 95, 0.1]
      ],
      [
        [57, 37, 0.5],
        [71, 63, 0.95],
        [97, 93, 1.4]
      ]
    ]
  },
  関: {
    w: 7.6,
    s: [
      [
        [12, 6, 1.1],
        [12.5, 50, 0.9],
        [12, 97, 0.8]
      ],
      [
        [13, 8, 0.8],
        [28, 7, 0.65],
        [42, 6.5, 1],
        [41, 36, 0.75]
      ],
      [
        [14, 21, 0.7],
        [40, 20, 0.7]
      ],
      [
        [14, 35, 0.7],
        [40, 34, 0.75]
      ],
      [
        [58, 7, 0.95],
        [58, 38, 0.75]
      ],
      [
        [58, 8, 0.8],
        [74, 7, 0.65],
        [89, 6, 1.15],
        [89, 50, 0.95],
        [88, 88, 1.05],
        [86, 96, 0.95],
        [75, 88, 0.12]
      ],
      [
        [59, 21, 0.7],
        [87, 20, 0.7]
      ],
      [
        [59, 35, 0.7],
        [87, 34, 0.75]
      ],
      [
        [36, 45, 0.5],
        [43, 54, 1.15]
      ],
      [
        [64, 43, 0.85],
        [56, 54, 0.2]
      ],
      [
        [29, 60, 0.95],
        [50, 58.6, 0.7],
        [71, 58, 1.05]
      ],
      [
        [23, 73, 1],
        [50, 71.3, 0.7],
        [77, 70.5, 1.15]
      ],
      [
        [50, 58, 0.95],
        [47, 75, 0.8],
        [38, 87, 0.5],
        [24, 95, 0.1]
      ],
      [
        [51, 73, 0.5],
        [62, 84, 0.95],
        [78, 94, 1.25]
      ]
    ]
  },
  ヶ: {
    w: 9.5,
    s: [
      [
        [36, 20, 1.05],
        [28, 38, 0.8],
        [13, 57, 0.12]
      ],
      [
        [29, 41, 0.9],
        [55, 39, 0.7],
        [86, 37, 1.2]
      ],
      [
        [62, 41, 1],
        [58, 65, 0.8],
        [34, 95, 0.1]
      ]
    ]
  },
  原: {
    w: 8.6,
    s: [
      [
        [10, 9, 1],
        [50, 7.4, 0.75],
        [94, 6, 1.2]
      ],
      [
        [17, 9, 1.05],
        [16.5, 45, 0.85],
        [12, 74, 0.6],
        [1, 97, 0.1]
      ],
      [
        [58, 11, 0.9],
        [53, 18, 0.7],
        [46, 25, 0.2]
      ],
      [
        [34, 27, 0.95],
        [35, 45, 0.75],
        [36, 61, 0.75]
      ],
      [
        [35, 28, 0.8],
        [56, 26.5, 0.65],
        [79, 25.5, 1.1],
        [78, 45, 0.8],
        [77, 60, 0.8]
      ],
      [
        [37, 43, 0.7],
        [76, 42, 0.7]
      ],
      [
        [37, 58.5, 0.75],
        [76, 57.5, 0.75]
      ],
      [
        [57, 60, 1.05],
        [57.5, 80, 0.95],
        [57, 92, 1],
        [45, 85, 0.12]
      ],
      [
        [39, 67, 0.95],
        [33, 78, 0.7],
        [24, 88, 0.2]
      ],
      [
        [70, 66, 0.5],
        [79, 75, 0.9],
        [89, 86, 1.2]
      ]
    ]
  }
};

/** 一筆を描く。乾くほど穂の筋が割れる */
export function stroke(
  g: CanvasRenderingContext2D,
  pts: readonly Pt[],
  width: number,
  scale: number,
  color: string,
  seed: number,
  dry = 0.5
): void {
  const r = rng(seed),
    P: [number, number, number][] = [],
    n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[Math.max(i - 1, 0)]!,
      b = pts[i]!,
      c = pts[i + 1]!,
      d = pts[Math.min(i + 2, n - 1)]!,
      m = 14;
    for (let k = 0; k < m; k++) {
      const t = k / m,
        h = (q: 0 | 1 | 2) =>
          0.5 *
          (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3);
      P.push([h(0) * scale, h(1) * scale, lerp(b[2], c[2], t)]);
    }
  }
  const L = pts[n - 1]!;
  P.push([L[0] * scale, L[1] * scale, L[2]]);
  const N = P.length,
    B = Math.max(18, Math.round(width * scale * 0.85)),
    W = width * scale * 0.5;
  g.strokeStyle = g.fillStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const nx: number[] = [],
    ny: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = P[Math.max(i - 1, 0)]!,
      b = P[Math.min(i + 1, N - 1)]!,
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    nx.push(-(b[1] - a[1]) / l);
    ny.push((b[0] - a[0]) / l);
  }
  const len = P.reduce((q, p, i) => (i ? q + Math.hypot(p[0] - P[i - 1]![0], p[1] - P[i - 1]![1]) : 0), 0),
    slant = Math.min(0.12, (W * 0.55) / len);
  // 芯
  g.globalAlpha = 0.9;
  g.beginPath();
  for (let i = 0; i < N; i++) {
    const p = P[i]!,
      w = W * p[2] * 0.8 * smooth(-0.04, 0.06, i / N);
    g.lineTo(p[0] + nx[i]! * w, p[1] + ny[i]! * w);
  }
  for (let i = N - 1; i >= 0; i--) {
    const p = P[i]!,
      w = W * p[2] * 0.8 * smooth(-0.04, 0.06, i / N);
    g.lineTo(p[0] - nx[i]! * w, p[1] - ny[i]! * w);
  }
  g.closePath();
  if (dry < 0.8) g.fill();
  for (let b = 0; b < B; b++) {
    const u = ((b + 0.5) / B) * 2 - 1,
      ink = r.r(0.55, 1.25) - Math.abs(u) * 0.25,
      ph = r() * 9,
      st = r.r(0, 0.02) + (u * 0.5 + 0.5) * slant,
      en = 1 - r.r(0, 0.05) * (1 + dry);
    let open = false;
    g.lineWidth = Math.max(0.7, ((W * 2) / B) * r.r(1, 1.9));
    g.globalAlpha = r.r(0.55, 1);
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1),
        p = P[i]!,
        wet = ink - t * dry * 1.25 + Math.sin(t * 23 + ph) * 0.12 * dry,
        on = t >= st && t <= en && wet > 0.12,
        x = p[0] + nx[i]! * u * W * p[2] * (1 + Math.sin(t * 9 + ph) * 0.03),
        y = p[1] + ny[i]! * u * W * p[2];
      if (on) {
        if (!open) {
          g.beginPath();
          g.moveTo(x, y);
          open = true;
        } else g.lineTo(x, y);
      } else if (open) {
        g.stroke();
        open = false;
      }
    }
    if (open) g.stroke();
  }
  g.globalAlpha = 0.85;
  for (let i = 0; i < 7; i++) {
    const p = P[Math.floor(r() * N)]!,
      a = r() * TAU,
      d = W * r.r(1.05, 2.3),
      q = W * r.r(0.03, 0.12);
    g.beginPath();
    g.arc(p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d, q, 0, TAU);
    g.fill();
  }
  g.globalAlpha = 1;
}
/** 筆文字を並べて描く */
export function brushText(text: string, size: number, color: string, vertical = false, dry = 0.5, small = 0.62): HTMLCanvasElement {
  const chars = [...text],
    pad = size * 0.12,
    cv = document.createElement('canvas'),
    adv = chars.map(c => (c === 'ヶ' ? small : 1)),
    len = adv.reduce((a, b) => a + b, 0) * size;
  cv.width = Math.ceil((vertical ? size : len) + pad * 2);
  cv.height = Math.ceil((vertical ? len : size) + pad * 2);
  const g = cv.getContext('2d')!;
  let o = pad;
  chars.forEach((c, i) => {
    const k = KANJI[c];
    if (!k) return;
    const q = adv[i]!,
      s = ((size * q) / 100) * 0.97;
    g.save();
    g.translate(vertical ? pad + (1 - q) * size * 0.5 : o, vertical ? o : pad + (1 - q) * size * 0.62);
    k.s.forEach((st, j) => stroke(g, st, k.w, s, color, c.codePointAt(0)! * 7 + j * 131, dry * (st.length > 2 ? 1 : 0.6)));
    g.restore();
    o += q * size;
  });
  return cv;
}
/** 横長の墨の帯（ゲージや見出しの抜き型） */
export function brushBand(w: number, h: number, seed: number, dry = 0.75): string {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!,
    m = h * 0.5;
  stroke(
    g,
    [
      [m * 0.7, m * 1.02, 1.1],
      [w * 0.3, m * 0.97, 1],
      [w * 0.7, m * 1.03, 0.97],
      [w - m * 0.5, m, 0.82]
    ],
    h * 0.84,
    1,
    '#fff',
    seed,
    dry
  );
  return cv.toDataURL('image/png');
}
/** 円相（ボタンや印の輪） */
export function brushRing(size: number, color: string, seed: number, width = 0.06, dry = 0.8): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!,
    R = size * (0.5 - width * 0.75),
    p: Pt[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = -2.0 + (i / 14) * 5.95,
      q = i / 14;
    p.push([
      size / 2 + Math.cos(a) * R * (1 + Math.sin(q * 5) * 0.012),
      size / 2 + Math.sin(a) * R,
      clamp(0.75 + Math.sin(q * 3.1) * 0.55, 0.25, 1.4) * (1 - smooth(0.9, 1, q) * 0.6)
    ]);
  }
  stroke(g, p, size * width, 1, color, seed, dry);
  return cv;
}
export const brushChars = Object.keys(KANJI);
