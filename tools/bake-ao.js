// 武者モデルの頂点ごとの陰り（環境遮蔽）を事前計算して src/actors/ao-data.ts に書き出す。形を変えたら npm run bake
import fs from 'fs';
import { Worker, isMainThread, workerData, parentPort } from 'worker_threads';
import { VARIANTS } from '../src/actors/model';
import { Rig } from '../src/actors/rig';
import { S, pose } from '../src/actors/anim';
const VIEW = [
  pose(S.chudan, { g: [-0.15, 1.29, 0.48], dir: [0.12, 0.66, 0.74] }),
  pose(S.guard, { g: [-0.2, 1.42, 0.44], dir: [0.95, 0.25, 0.15], edge: [0, -0.2, 0.98] })
];
const SW = [S.chudan, S.hasso],
  LONG = [S.nagi, S.yariUp];
const POSES = {
  fukushima: SW,
  akazonae: LONG,
  honda: LONG,
  gosho: SW,
  ukita: SW,
  shimazu: SW,
  sakon: LONG,
  sodaisho: SW,
  musha: [S.chudan, S.hasso],
  body: [S.chudan, S.sheath],
  view: VIEW
};
const OUT = 'src/actors/ao-data.ts';
function bvh(P, I) {
  const n = I.length / 3,
    idx = new Uint32Array(n),
    c = new Float32Array(n * 3),
    mn = new Float32Array(n * 3),
    mx = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    idx[i] = i;
    for (let k = 0; k < 3; k++) {
      const a = P[I[i * 3] * 3 + k],
        b = P[I[i * 3 + 1] * 3 + k],
        d = P[I[i * 3 + 2] * 3 + k];
      mn[i * 3 + k] = Math.min(a, b, d);
      mx[i * 3 + k] = Math.max(a, b, d);
      c[i * 3 + k] = (mn[i * 3 + k] + mx[i * 3 + k]) / 2;
    }
  }
  const N = []; // [minx..maxz, left/start, count]
  const build = (s, e) => {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = s; i < e; i++)
      for (let k = 0; k < 3; k++) {
        b[k] = Math.min(b[k], mn[idx[i] * 3 + k]);
        b[k + 3] = Math.max(b[k + 3], mx[idx[i] * 3 + k]);
      }
    const id = N.length;
    N.push(null);
    if (e - s <= 4) {
      N[id] = [...b, s, e - s, 0];
      return id;
    }
    let ax = 0;
    for (let k = 1; k < 3; k++) if (b[k + 3] - b[k] > b[ax + 3] - b[ax]) ax = k;
    const sub = Array.from(idx.subarray(s, e)).sort((p, q) => c[p * 3 + ax] - c[q * 3 + ax]);
    idx.set(sub, s);
    const m = (s + e) >> 1;
    const l = build(s, m),
      r = build(m, e);
    N[id] = [...b, l, 0, r];
    return id;
  };
  build(0, n);
  const F = new Float32Array(N.length * 9);
  N.forEach((q, i) => F.set(q, i * 9));
  return { F, idx };
}
const stack = new Int32Array(128);
function occ(b, P, I, ox, oy, oz, dx, dy, dz, tm) {
  const { F, idx } = b,
    ix = 1 / dx,
    iy = 1 / dy,
    iz = 1 / dz;
  let sp = 0;
  stack[sp++] = 0;
  while (sp) {
    const o = stack[--sp] * 9;
    let a = (F[o] - ox) * ix,
      c = (F[o + 3] - ox) * ix,
      t0 = Math.min(a, c),
      t1 = Math.max(a, c);
    a = (F[o + 1] - oy) * iy;
    c = (F[o + 4] - oy) * iy;
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
    a = (F[o + 2] - oz) * iz;
    c = (F[o + 5] - oz) * iz;
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
    if (t1 < Math.max(t0, 0) || t0 > tm) continue;
    if (F[o + 7] > 0) {
      for (let i = F[o + 6], e = i + F[o + 7]; i < e; i++) {
        const q = idx[i] * 3,
          A = I[q] * 3,
          B = I[q + 1] * 3,
          C = I[q + 2] * 3,
          e1x = P[B] - P[A],
          e1y = P[B + 1] - P[A + 1],
          e1z = P[B + 2] - P[A + 2],
          e2x = P[C] - P[A],
          e2y = P[C + 1] - P[A + 1],
          e2z = P[C + 2] - P[A + 2],
          px = dy * e2z - dz * e2y,
          py = dz * e2x - dx * e2z,
          pz = dx * e2y - dy * e2x,
          det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const inv = 1 / det,
          tx = ox - P[A],
          ty = oy - P[A + 1],
          tz = oz - P[A + 2],
          u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y,
          qy = tz * e1x - tx * e1z,
          qz = tx * e1y - ty * e1x,
          v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-4 && t < tm) return t;
      }
    } else {
      stack[sp++] = F[o + 6];
      stack[sp++] = F[o + 8];
    }
  }
  return 0;
}
function bake(name) {
  const g = VARIANTS[name](),
    n = g.count,
    poses = POSES[name],
    out = new Float32Array(n),
    RAYS = 44;
  for (const ps of poses) {
    const M = new Rig().solve(ps).pack(),
      P = new Float32Array(n * 3),
      Nn = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const b = [g.b[i * 3], g.b[i * 3 + 1]],
        wt = [g.b[i * 3 + 2], 1 - g.b[i * 3 + 2]];
      for (let q = 0; q < 2; q++)
        if (wt[q] > 0)
          for (let r = 0; r < 3; r++) {
            const o = b[q] * 12 + r * 4;
            P[i * 3 + r] += wt[q] * (M[o] * g.p[i * 3] + M[o + 1] * g.p[i * 3 + 1] + M[o + 2] * g.p[i * 3 + 2] + M[o + 3]);
            Nn[i * 3 + r] += wt[q] * (M[o] * g.n[i * 3] + M[o + 1] * g.n[i * 3 + 1] + M[o + 2] * g.n[i * 3 + 2]);
          }
    }
    const T = bvh(P, g.i);
    for (let i = 0; i < n; i++) {
      let nx = Nn[i * 3],
        ny = Nn[i * 3 + 1],
        nz = Nn[i * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const ax = Math.abs(nx) > 0.8 ? 0 : 1,
        tx0 = ax ? 0 : -nz * 1,
        up = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let tx = up[1] * nz - up[2] * ny,
        ty = up[2] * nx - up[0] * nz,
        tz = up[0] * ny - up[1] * nx;
      const m = Math.hypot(tx, ty, tz);
      tx /= m;
      ty /= m;
      tz /= m;
      const bx = ny * tz - nz * ty,
        by = nz * tx - nx * tz,
        bz = nx * ty - ny * tx;
      let s = 0;
      for (let r = 0; r < RAYS; r++) {
        const u = (r + 0.5) / RAYS,
          a = r * 2.399963 + i * 0.7,
          rr = Math.sqrt(u),
          cz = Math.sqrt(1 - u),
          x = Math.cos(a) * rr,
          y = Math.sin(a) * rr,
          dx = tx * x + bx * y + nx * cz,
          dy = ty * x + by * y + ny * cz,
          dz = tz * x + bz * y + nz * cz,
          e = 0.004;
        const t = occ(T, P, g.i, P[i * 3] + nx * e, P[i * 3 + 1] + ny * e, P[i * 3 + 2] + nz * e, dx + 1e-7, dy + 1e-7, dz + 1e-7, 0.55);
        if (t) s += 1 - (t / 0.55) ** 1.2 * 0.55;
        if (dy < 0 && !t) s += 0.18;
      }
      out[i] += Math.pow(Math.max(1 - s / RAYS, 0), 1.15) / poses.length;
    }
  }
  const u = Buffer.alloc(n);
  for (let i = 0; i < n; i++) u[i] = Math.min(255, Math.max(14, out[i] * 268));
  return u.toString('base64');
}
if (isMainThread) {
  const names = Object.keys(VARIANTS),
    res = {};
  let done = 0;
  const t = Date.now();
  await Promise.all(
    [0, 1].map(
      k =>
        new Promise((ok, ng) => {
          const w = new Worker(new URL(import.meta.url), { workerData: names.filter((_, i) => i % 2 === k) });
          w.on('message', m => {
            Object.assign(res, m);
          });
          w.on('error', ng);
          w.on('exit', ok);
        })
    )
  );
  fs.writeFileSync(
    OUT,
    "// 武者モデルの頂点ごとの陰り（model.ts の VARIANTS と対）。tools/bake-ao.ts で生成\nimport type { VariantName } from './model';\nexport const AO: Record<VariantName, string> = {\n" +
      names.map(n => `  ${n}: '${res[n]}'`).join(',\n') +
      '\n};\n'
  );
  console.log('baked', names.length, (Date.now() - t) / 1000 + 's', fs.statSync(OUT).size);
} else {
  for (const n of workerData) parentPort.postMessage({ [n]: bake(n) });
}
