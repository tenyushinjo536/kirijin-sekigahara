// 戦場の道具立て：松・杉、農家、幟、竹矢来、篝火、折れた槍と矢、楯、陣幕。すべて形状をその場で生成する。
// 盆地の全体に置いてあり、カメラの近くで視界に入る物だけを毎回選んで描く
import * as THREE from 'three';
import { Geo, M, B, yari } from '../actors/model';
import type { ActorTextures } from '../actors/materials';
import { uni, COMMON, COMMON_V, sm } from '../render/glsl';
import { lerp, lin, rng, PI, TAU, type Rng } from '../core/math';
import { FIELDS, JINBANO, MATSUO, N, PLACES, ROADS, S, SASAO, TITLE, distRoad, type Spot } from '../game/route';
import type { World } from './terrain';
import type { Quality } from '../core/quality';
import type { TorchAt } from '../army/army';

const enum C {
  Bark = 0,
  Needle = 1,
  Cedar = 2,
  Bamboo = 3,
  Wood = 4,
  Iron = 5,
  Cloth = 6,
  Rope = 7,
  Steel = 8,
  Straw = 9,
  Earth = 10,
  Dark = 11,
  Thatch = 12
}
const COL: Record<number, number> = {
  [C.Bark]: 0x4a3327,
  [C.Needle]: 0x2c3a24,
  [C.Cedar]: 0x25301f,
  [C.Bamboo]: 0x8a7a4c,
  [C.Wood]: 0x4a3a2a,
  [C.Iron]: 0x26262a,
  [C.Cloth]: 0xffffff,
  [C.Rope]: 0x7a6a48,
  [C.Steel]: 0x8a9096,
  [C.Straw]: 0x8a7850,
  [C.Earth]: 0x7a6a52,
  [C.Dark]: 0x0c0a08,
  [C.Thatch]: 0x5e5340
};

function colored(g: Geo, map?: Record<number, number>): THREE.BufferGeometry {
  const o = g.build(),
    n = g.count,
    c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const id = map ? (map[g.m[i]!] ?? C.Wood) : g.m[i]!,
      v = lin(COL[id] ?? 0x555555);
    c.set([v.x, v.y, v.z, id === C.Needle || id === C.Cedar ? 1 : id === C.Cloth ? 2 : id === C.Steel ? 3 : 0], i * 4);
  }
  o.setAttribute('aCol', new THREE.BufferAttribute(c, 4));
  o.deleteAttribute('aBone');
  o.deleteAttribute('aAO');
  return o;
}
function propMaterial(tex: ActorTextures): THREE.ShaderMaterial {
  return sm({
    uniforms: uni({ uFlagT: { value: tex.flag } }),
    side: THREE.DoubleSide,
    vertexShader:
      COMMON_V +
      `
attribute vec4 aCol; attribute float aInf; varying vec3 vP,vN; varying vec4 vC; varying vec3 vU; varying float vH;
void main(){
  vec3 q=position,n=normal; vH=position.y; vec4 o=instanceMatrix*vec4(0.,0.,0.,1.); float sd=fract(o.x*.137+o.z*.713);
  if(aCol.a>1.5&&aCol.a<2.5){ float s=uv.x,t=uTime*4.6+sd*40.; q.z+=(sin(t-s*4.2+uv.y*2.6)*.13+sin(t*1.9-s*8.-uv.y*4.)*.04)*s; n.x+=cos(t-s*4.2+uv.y*2.6)*.6*s; }
  else if(aCol.a>.5&&aCol.a<1.5){ float t=uTime*1.1+sd*20.; q.xz+=vec2(sin(t+q.y),cos(t*.8+q.x))*.035*q.y*.25; }
  vec4 w=instanceMatrix*vec4(q,1.); vP=w.xyz; vN=mat3(instanceMatrix)*n; vC=aCol; vU=vec3(uv,aInf); gl_Position=projectionMatrix*viewMatrix*w;
}`,
    fragmentShader:
      COMMON +
      `
uniform highp sampler2DArray uFlagT; varying vec3 vP,vN; varying vec4 vC; varying vec3 vU; varying float vH;
void main(){
  vec3 V=normalize(cameraPosition-vP),N=normalize(vN); if(!gl_FrontFacing)N=-N; vec3 b=vC.rgb; float ao=1.,nv=abs(dot(N,V));
  if(vC.a>.5&&vC.a<1.5){ float d=distance(vP,cameraPosition),n=texture2D(uNoise,vP.xz*.9+vP.y*.71).g*.5+texture2D(uNoise,vP.zy*2.1+vP.x*.6).g*.5; if(n>mix(.4,1.02,smoothstep(.02,.5,nv))-vU.y*0.) discard; b*=.4+n*1.35; ao=.5+.5*N.y; }
  else if(vC.a>1.5&&vC.a<2.5){ b=pow(texture(uFlagT,vec3(vU.xy,vU.z)).rgb,vec3(2.2))*.8; }
  else { float n=texture2D(uNoise,vU.xy*vec2(.9,.23)+vP.xz*.02).g; b*=.6+n*.85; ao=mix(.6,1.,smoothstep(0.,.8,vH)); }
  float nl=dot(N,uSunDir); vec3 c=b*(uSunCol*max(nl*.8+.2,0.)+hemi(N)*ao+flashLit(vP,N)); if(vC.a>1.5&&vC.a<2.5)c+=b*uSunCol*max(-nl,0.)*.5; if(vC.a>2.5)c=mix(c,envCol(reflect(-V,N),.3),.55);
  gl_FragColor=vec4(enc(applyFog(c,vP)),1.);
}`
  });
}

const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
function lump(g: Geo, r: Rng, c: [number, number, number], rx: number, ry: number, mat: number, nu = 9, nv = 5): void {
  const p = r() * 9;
  g.surf(
    nu,
    nv,
    (u, v, o) => {
      const a = u * TAU,
        b = (v - 0.5) * PI,
        k = 1 + 0.2 * Math.sin(a * 3 + p) * Math.cos(b) + 0.14 * Math.sin(a * 5 - p * 2 + b * 3);
      o.x = c[0] + Math.sin(a) * Math.cos(b) * rx * k;
      o.z = c[2] + Math.cos(a) * Math.cos(b) * rx * k;
      o.y = c[1] + Math.sin(b) * ry * (b < 0 ? 0.5 : 1) * k;
    },
    { mat, closed: true }
  );
}
function pine(seed: number): Geo {
  const g = new Geo(),
    r = rng(seed),
    H = r.r(7, 9.5),
    b1 = r.r(-0.9, 0.9),
    b2 = r.r(-0.9, 0.9),
    at = (t: number) => V(Math.sin(t * 2.6 + b1) * 0.8 * t + b1 * t * 0.7, H * t, Math.sin(t * 3.1 + b2) * 0.7 * t);
  g.pipe(
    Array.from({ length: 6 }, (_, i) => at(i / 5)),
    t => lerp(0.26, 0.06, t),
    5,
    { mat: C.Bark, bone: 0, vs: 8 }
  );
  for (let k = 0; k < 7; k++) {
    const t = lerp(0.4, 1, k / 6),
      a = k * 2.4 + r() * 0.8,
      L = lerp(2.3, 0.25, t) * r.r(0.8, 1.2),
      p = at(t),
      e = V(p[0] + Math.sin(a) * L, p[1] + r.r(0.1, 0.6), p[2] + Math.cos(a) * L);
    g.pipe([at(t - 0.05), V((p[0] + e[0]) / 2, p[1] + 0.1, (p[2] + e[2]) / 2), e], q => lerp(0.075, 0.03, q), 3, {
      mat: C.Bark,
      bone: 0,
      cap: false
    });
    lump(g, r, e, lerp(1.45, 0.95, t) * r.r(0.85, 1.15), r.r(0.46, 0.66), C.Needle, 8, 4);
    if (t < 0.8 && k & 1)
      lump(
        g,
        r,
        V(lerp(p[0], e[0], 0.55) + r.r(-0.3, 0.3), lerp(p[1], e[1], 0.55) + 0.22, lerp(p[2], e[2], 0.55) + r.r(-0.3, 0.3)),
        1.0,
        0.46,
        C.Needle,
        6,
        4
      );
  }
  return g;
}
function cedar(seed: number): Geo {
  // 杉：垂れた枝の段を重ねる
  const g = new Geo(),
    r = rng(seed),
    H = r.r(10, 13.5);
  g.pipe([V(0, 0, 0), V(0.08, H * 0.5, 0), V(0, H * 0.96, 0.05)], t => lerp(0.22, 0.03, t), 6, { mat: C.Bark, bone: 0, vs: 9 });
  const n = 8;
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1),
      y = lerp(H * 0.2, H * 0.93, t),
      R = lerp(1.75, 0.22, t ** 0.85) * r.r(0.86, 1.12),
      L = lerp(1.95, 1.0, t),
      p = r() * 9,
      tx = r.r(-0.1, 0.1),
      tz = r.r(-0.1, 0.1);
    g.surf(
      15,
      2,
      (u, v, o) => {
        const a = u * TAU,
          j = 1 + 0.16 * Math.sin(a * 5 + p) + 0.12 * Math.sin(a * 8 - p),
          q = v ** 0.85 * R * (v > 0.6 ? j : 1);
        o.x = tx + Math.sin(a) * q;
        o.z = tz + Math.cos(a) * q;
        o.y = y + L * 0.62 - v * L * (1 + (v > 0.6 ? 0.22 * Math.sin(a * 5 + p * 2) : 0));
      },
      { mat: C.Cedar, closed: true, flip: true }
    );
  }
  return g;
}
function nobori(): Geo {
  const g = new Geo();
  g.pipe([V(0, 0, 0), V(0, 3, 0), V(0.02, 5.6, 0)], 0.024, 5, { mat: C.Bamboo, bone: 0, vs: 9 });
  g.pipe([V(-0.03, 5.42, 0), V(0.74, 5.42, 0)], 0.012, 4, { mat: C.Bamboo, bone: 0 });
  g.surf(
    6,
    12,
    (u, v, p) => {
      p.x = 0.03 + u * 0.7;
      p.y = 5.4 - v * 3.5;
      p.z = 0;
    },
    { mat: C.Cloth }
  );
  return g;
}
function palisade(): Geo {
  const g = new Geo(),
    r = rng(9),
    st = (x0: number, y0: number, x1: number, y1: number, z: number, w = 0.026) =>
      g.pipe([V(x0, y0, z + r.r(-0.015, 0.015)), V((x0 + x1) / 2, (y0 + y1) / 2, z), V(x1, y1, z + r.r(-0.015, 0.015))], w, 5, {
        mat: C.Bamboo,
        bone: 0,
        vs: 6
      });
  for (let i = 0; i < 6; i++) {
    const x = -1.25 + i * 0.5;
    st(x - 0.55, -0.1, x + 0.62, 2.05 + r.r(-0.12, 0.12), 0.03);
    st(x + 0.55, -0.1, x - 0.62, 2.05 + r.r(-0.12, 0.12), -0.03);
  }
  st(-1.5, 0.55, 1.5, 0.55, 0.07, 0.03);
  st(-1.5, 1.4, 1.5, 1.4, 0.07, 0.03);
  for (const x of [-1.45, 1.45]) g.pipe([V(x, -0.2, 0), V(x, 2.2, 0)], 0.05, 6, { mat: C.Wood, bone: 0, vs: 4 });
  return g;
}
function kagari(): Geo {
  const g = new Geo();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU,
      s = Math.sin(a),
      c = Math.cos(a);
    g.pipe([V(s * 0.46, 0, c * 0.46), V(s * 0.04, 0.92, c * 0.04), V(-s * 0.17, 1.22, -c * 0.17)], 0.019, 5, { mat: C.Iron, bone: 0 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    g.pipe(
      [
        V(Math.sin(a) * 0.13, 1.12, Math.cos(a) * 0.13),
        V(Math.sin(a) * 0.21, 1.27, Math.cos(a) * 0.21),
        V(Math.sin(a) * 0.25, 1.46, Math.cos(a) * 0.25)
      ],
      0.009,
      4,
      { mat: C.Iron, bone: 0 }
    );
  }
  for (const y of [1.14, 1.3, 1.45]) {
    const R = lerp(0.14, 0.25, (y - 1.12) / 0.34);
    g.pipe(
      Array.from({ length: 13 }, (_, i) => {
        const a = (i / 12) * TAU;
        return V(Math.sin(a) * R, y, Math.cos(a) * R);
      }),
      0.008,
      4,
      { mat: C.Iron, bone: 0, cap: false }
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05;
    g.pipe([V(Math.sin(a) * 0.15, 1.22, Math.cos(a) * 0.15), V(-Math.sin(a) * 0.1, 1.5, -Math.cos(a) * 0.1)], 0.032, 5, {
      mat: C.Bark,
      bone: 0
    });
  }
  return g;
}
function maku(): Geo {
  // 陣幕
  const g = new Geo();
  for (const x of [-2.2, 2.2]) g.pipe([V(x, -0.2, 0), V(x, 2.25, 0)], 0.035, 5, { mat: C.Wood, bone: 0 });
  g.pipe([V(-2.2, 2.1, 0), V(0, 2.02, 0), V(2.2, 2.1, 0)], 0.014, 4, { mat: C.Rope, bone: 0 });
  g.surf(
    22,
    6,
    (u, v, p) => {
      const x = (u - 0.5) * 4.4;
      p.x = x;
      p.y = 2.06 - v * 1.75 - 0.06 * Math.cos((u - 0.5) * PI) * (1 - v);
      p.z = Math.sin(u * 34) * 0.055 * (0.3 + v);
    },
    { mat: C.Cloth }
  );
  return g;
}
function shield(): Geo {
  const g = new Geo();
  for (let i = 0; i < 4; i++)
    g.box(V(-0.24 + i * 0.16, 0.62, (i & 1) * 0.008), V(0.152, 1.3 - (i % 3) * 0.04, 0.024), { mat: C.Wood, bone: 0 });
  g.box(V(0, 0.95, 0.026), V(0.6, 0.07, 0.03), { mat: C.Wood, bone: 0 });
  g.box(V(0, 0.3, 0.026), V(0.6, 0.07, 0.03), { mat: C.Wood, bone: 0 });
  g.pipe([V(0, 1, 0.03), V(0, 0.35, 0.62)], 0.022, 4, { mat: C.Wood, bone: 0 });
  return g;
}
function arrow(): Geo {
  const g = new Geo();
  g.pipe([V(0, -0.12, 0), V(0, 0.74, 0)], 0.0055, 4, { mat: C.Bamboo, bone: 0 });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU;
    g.surf(
      1,
      2,
      (u, v, p) => {
        const R = u * 0.034 * (1 - v * 0.2);
        p.x = Math.sin(a) * R;
        p.z = Math.cos(a) * R;
        p.y = 0.58 + v * 0.15 + u * 0.02;
      },
      { mat: C.Straw }
    );
  }
  return g;
}

/** 茅葺きの農家 */
function house(): Geo {
  const g = new Geo(),
    wood = { mat: C.Wood, bone: 0 },
    q = (a: number[], b: number[], c: number[], d: number[], mat: number, nu = 6, nv = 4, sag = 0) =>
      g.surf(
        nu,
        nv,
        (u, v, p) => {
          const k = (i: number) => lerp(lerp(a[i]!, b[i]!, u), lerp(d[i]!, c[i]!, u), v);
          p.x = k(0);
          p.y = k(1) - sag * Math.sin(v * PI) + 0.05 * Math.sin(u * 23 + v * 9);
          p.z = k(2);
        },
        { mat, double: true, us: 5, vs: 3 }
      );
  for (const [x, z, w, d] of [
    [0, -2.1, 6.4, 0.12],
    [-1.9, 2.1, 2.6, 0.12],
    [2.3, 2.1, 1.8, 0.12],
    [-3.2, 0, 0.12, 4.2],
    [3.2, 0, 0.12, 4.2]
  ] as const)
    g.box(V(x, 1.05, z), V(w, 2.3, d), { mat: C.Earth, bone: 0 });
  g.box(V(0.4, 1, 2.0), V(2, 2, 0.06), { mat: C.Dark, bone: 0 });
  for (const x of [-3.2, -0.62, 1.42, 3.2]) for (const z of [-2.12, 2.12]) g.box(V(x, 1.15, z), V(0.17, 2.5, 0.17), wood);
  g.box(V(0, 2.2, 2.14), V(6.6, 0.16, 0.16), wood);
  g.box(V(0, 0.16, 2.7), V(6.2, 0.1, 1), wood);
  const E = 1.95,
    T = 5.1,
    a = [-4.3, E, 3.2],
    b = [4.3, E, 3.2],
    c = [4.3, E, -3.2],
    d = [-4.3, E, -3.2],
    e = [-1.9, T, 0],
    f = [1.9, T, 0];
  q(a, b, f, e, C.Thatch, 9, 5, 0.16);
  q(c, d, e, f, C.Thatch, 9, 5, 0.16);
  q(b, c, f, f, C.Thatch, 6, 5, 0.16);
  q(d, a, e, e, C.Thatch, 6, 5, 0.16);
  g.pipe([V(-2.15, T + 0.02, 0), V(0, T - 0.02, 0), V(2.15, T + 0.02, 0)], 0.26, 7, { mat: C.Thatch, bone: 0, vs: 3 });
  for (let i = -2; i <= 2; i++)
    for (const k of [-1, 1]) g.pipe([V(i * 0.8, T + 0.36, 0), V(i * 0.8 + 0.04, T - 0.5, k * 0.62)], 0.05, 4, { mat: C.Bark, bone: 0 });
  return g;
}

type Place = { x: number; z: number; y?: number; yaw: number; s: number; tilt?: number; inf?: number };
/** 一つの物。r は幹の太さ（ぶつかる半径）、box は家や柵の広がり */
interface Item {
  t: number;
  x: number;
  z: number;
  m: Float32Array;
  inf: number;
  r: number;
  box: readonly [number, number] | null;
  yaw: number;
}
interface Kind {
  mesh: THREE.InstancedMesh;
  inf: THREE.InstancedBufferAttribute;
  cap: number;
  far: number;
  n: number;
}
const CELL = 32,
  RAD = 27;
/** 盆地に置いた道具立て */
export class Scenery {
  /** 篝火の炎 */ readonly fires: TorchAt[] = [];
  private kinds: Kind[] = [];
  private cells = new Map<number, Item[]>();
  private last = { x: 1e9, z: 0, a: 0, r: 0 };
  private readonly reach: number;
  private readonly mat: THREE.ShaderMaterial;
  private readonly obj = new THREE.Object3D();
  constructor(
    private scene: THREE.Scene,
    private world: World,
    tex: ActorTextures,
    private q: Quality
  ) {
    this.mat = propMaterial(tex);
    this.reach = q.tier === 'low' ? 88 : q.tier === 'mid' ? 118 : 160;
    this.trees();
    this.houses();
    this.camps();
    this.litter();
  }
  private key(x: number, z: number): number {
    return Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
  }
  /** 形を一種類登録する。cap は一度に描く数の上限、far は描く距離の割合 */
  private kind(geo: THREE.BufferGeometry, name: string, cap: number, far = 1): number {
    const m = new THREE.InstancedMesh(geo, this.mat, cap),
      a = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    a.setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aInf', a);
    m.name = name;
    m.frustumCulled = false;
    m.count = 0;
    this.scene.add(m);
    return this.kinds.push({ mesh: m, inf: a, cap, far, n: 0 }) - 1;
  }
  private add(t: number, p: Place, r = 0, box: readonly [number, number] | null = null): void {
    const o = this.obj;
    o.position.set(p.x, (p.y ?? this.world.h(p.x, p.z)) - 0.04, p.z);
    o.rotation.set(p.tilt ?? 0, p.yaw, 0, 'YXZ');
    o.scale.setScalar(p.s);
    o.updateMatrix();
    const k = this.key(p.x, p.z),
      L = this.cells.get(k),
      it: Item = { t, x: p.x, z: p.z, m: new Float32Array(o.matrix.elements), inf: p.inf ?? 0, r, box, yaw: p.yaw };
    if (L) L.push(it);
    else this.cells.set(k, [it]);
  }
  /** 木立：森の斜面を埋め、野には稀に一本立つ */
  private trees(): void {
    const w = this.world,
      r = rng(915),
      low = this.q.tier === 'low',
      G = low ? 15 : 12.5,
      K = [pine(3), pine(8), cedar(4), cedar(11)].map((g, k) =>
        this.kind(colored(g), `tree${k}`, low ? 40 : this.q.tier === 'mid' ? 72 : 130)
      ),
      clear = [...FIELDS.map(f => [f, 33] as const), [SASAO, 13], [JINBANO, 24], [MATSUO, 18], [TITLE.eye, 9]] as const;
    for (let z = -770; z < 770; z += G)
      for (let x = -770; x < 770; x += G) {
        const a = x + r() * G,
          b = z + r() * G,
          u = r(),
          v = r(),
          s = r.r(0.74, 1.2),
          yaw = r() * TAU,
          pick = r();
        if (Math.max(Math.abs(a), Math.abs(b)) > 765) continue;
        const f = w.sp(a, b, 2);
        if (u > f * 0.95 + 0.012 || clear.some(([c, d]) => Math.hypot(a - c.x, b - c.z) < d)) continue;
        if (distRoad(a, b) < (f > 0.5 ? 5.5 : 9)) continue;
        this.add(K[v < 0.5 ? (pick < 0.5 ? 0 : 1) : pick < 0.5 ? 2 : 3]!, { x: a, z: b, yaw, s }, 0.36 * s);
      }
  }
  /** 街道沿いの村 */
  private houses(): void {
    const r = rng(77),
      H = this.kind(colored(house()), 'house', 14),
      put = (x: number, z: number, yaw: number) => {
        if (FIELDS.some(f => Math.hypot(x - f.x, z - f.z) < 44) || Math.hypot(x - TITLE.eye.x, z - TITLE.eye.z) < 34) return;
        let lo = 1e9,
          hi = -1e9;
        for (const [a, b] of [
          [-3, -2],
          [3, -2],
          [-3, 2],
          [3, 2]
        ] as const) {
          const h = this.world.h(x + a, z + b);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        if (hi - lo > 1.3) return;
        this.add(H, { x, z, y: (lo + hi) / 2 - 0.05, yaw, s: r.r(0.92, 1.12) }, 0, [3.5, 2.6]);
      };
    const along = (road: number, from: number, to: number, gap: number) => {
      const P = ROADS[road]!.p;
      let d = 0;
      for (let i = 0; i < P.length - 1; i++) {
        const [ax, az] = P[i]!,
          [bx, bz] = P[i + 1]!,
          L = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < L; t += gap) {
          const q = d + t;
          if (q < from || q > to) continue;
          for (const s of [-1, 1]) {
            if (r() < 0.3) continue;
            const nx = (-(bz - az) / L) * s,
              nz = ((bx - ax) / L) * s,
              o = r.r(10, 15),
              k = (t + r.r(-4, 4)) / L;
            put(ax + (bx - ax) * k + nx * o, az + (bz - az) * k + nz * o, Math.atan2(-nx, -nz) + r.r(-0.18, 0.18));
          }
        }
        d += L;
      }
    };
    along(0, 560, 890, 21);
    along(0, 1210, 1300, 24);
    along(1, 235, 330, 26);
    along(3, 110, 200, 27);
    for (const [x, z] of [
      [-62, -262],
      [-78, -280],
      [-46, -286],
      [118, -196],
      [136, -180],
      [-318, 232],
      [-300, 252]
    ] as const)
      put(x, z, r() * TAU);
  }
  /** 陣：幟・竹矢来・陣幕・篝火 */
  private camps(): void {
    const w = this.world,
      r = rng(41),
      flag = this.kind(colored(nobori()), 'nobori', 60),
      pal = this.kind(colored(palisade()), 'palisade', 34),
      mk = this.kind(colored(maku()), 'maku', 16),
      kg = this.kind(colored(kagari()), 'kagari', 16);
    const row = (c: Spot, ux: number, uz: number, off: number, n: number, gap: number, side: number, lat = 0) => {
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * gap + lat;
        this.add(flag, {
          x: c.x + ux * off - uz * t + r.r(-0.5, 0.5),
          z: c.z + uz * off + ux * t + r.r(-0.5, 0.5),
          yaw: r.r(-0.5, 0.5),
          s: r.r(0.94, 1.08),
          tilt: r.r(-0.04, 0.04),
          inf: side
        });
      }
    };
    const fire = (x: number, z: number) => {
      this.add(kg, { x, z, yaw: r() * 6, s: 1 }, 0.55);
      this.fires.push({ x, y: w.h(x, z) + 1.42, z, seed: r() });
    };
    PLACES.forEach((p, i) => {
      const at = (u: number, l: number) => [p.at.x + p.ax * u - p.az * l, p.at.z + p.az * u + p.ax * l] as const;
      if (i < 4) {
        row(p.at, p.ax, p.az, i === N ? 33 : i === S ? 62 : 34, 9, 4.6, 1);
        row(p.at, p.ax, p.az, -70, 9, 4.4, 0);
      }
      for (const [u, l] of [
        [12, 15],
        [-13, -16],
        [2, 24]
      ] as const)
        fire(...at(u, l));
      if (i < 4) {
        fire(...at(-66, 7));
        fire(...at(i === S ? 58 : 27, -8));
      }
    });
    // 笹尾山：二重の竹矢来。ところどころに虎口（出入り口）を開ける
    const n = PLACES[N]!;
    for (const [u, m] of [
      [17, 11],
      [31, 7]
    ] as const)
      for (let i = -m; i <= m; i++) {
        if ((i + 40) % 5 === 0) continue;
        const t = i * 2.95,
          k = u - Math.abs(i) * 0.22,
          yaw = Math.atan2(n.ax, n.az) + r.r(-0.05, 0.05) + i * 0.025;
        this.add(
          pal,
          { x: n.at.x + n.ax * k - n.az * t, z: n.at.z + n.az * k + n.ax * t, yaw, s: 1, tilt: r.r(-0.05, 0.05) },
          0,
          [1.5, 0.1]
        );
      }
    // 三つの本陣
    const j = PLACES[4]!;
    for (const [c, ax, az, side, R] of [
      [SASAO, -n.ax, -n.az, 1, 5.6],
      [JINBANO, j.ax, j.az, 0, 6.6],
      [MATSUO, 0, -1, 1, 7]
    ] as const) {
      const yaw = Math.atan2(ax, az);
      for (let i = -2; i <= 2; i++)
        this.add(
          mk,
          {
            x: c.x - ax * (R - Math.abs(i) * 0.7) - az * i * 4.15,
            z: c.z - az * (R - Math.abs(i) * 0.7) + ax * i * 4.15,
            yaw: yaw + i * 0.16,
            s: 1,
            inf: side
          },
          0,
          [2.2, 0.12]
        );
      row(c, -ax, -az, R + 1.8, 9, 2.5, side);
      fire(c.x + ax * 3 - az * 7, c.z + az * 3 + ax * 7);
      fire(c.x + ax * 3 + az * 7, c.z + az * 3 - ax * 7);
    }
  }
  /** 折れた槍・矢・楯 */
  private litter(): void {
    const w = this.world,
      r = rng(63),
      low = this.q.tier === 'low',
      ar = this.kind(colored(arrow()), 'arrows', low ? 60 : 130, 0.4),
      yg = new Geo();
    yari(yg, { bone: B.hip, len: 2.4, back: 0.5 });
    const sp = this.kind(colored(yg, { [M.wood]: C.Wood, [M.gold]: C.Iron, [M.mail]: C.Iron, [M.steel]: C.Steel }), 'spears', 30, 0.5),
      sh = this.kind(colored(shield()), 'shields', 20, 0.7);
    PLACES.forEach(p => {
      for (let i = 0; i < (low ? 30 : 64); i++) {
        const a = r() * TAU,
          d = 3 + r() * 30,
          at = (g: number, l: number) => ({ x: p.at.x + Math.sin(g) * l, z: p.at.z + Math.cos(g) * l });
        this.add(ar, { ...at(a, d), yaw: r() * TAU, tilt: r.r(0.15, 0.8), s: 1 });
        if (i % 6 === 0) {
          const q = at(a + 1, d + 5),
            t = r() < 0.5 ? r.r(0.2, 0.7) : 1.52;
          this.add(sp, { ...q, y: w.h(q.x, q.z) + (t > 1 ? 0.04 : 0.3), yaw: r() * TAU, tilt: t, s: 1 });
        }
        if (i % 11 === 0) this.add(sh, { ...at(a + 2, d * 0.5 + 11), yaw: r() * TAU, tilt: r() < 0.6 ? -0.12 : -1.45, s: 1 });
      }
    });
  }
  /** 近くて視界に入る物だけを並べ直す。vis は霧の中で見通せる距離 */
  update(cam: THREE.PerspectiveCamera, vis: number): void {
    const e = cam.matrixWorld.elements,
      x = e[12]!,
      z = e[14]!;
    let fx = -e[8]!,
      fz = -e[10]!;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    const a = Math.atan2(fx, fz),
      R = Math.min(this.reach, vis * 1.25 + 8),
      t = this.last;
    if (Math.hypot(x - t.x, z - t.z) < 1.6 && Math.abs(Math.atan2(Math.sin(a - t.a), Math.cos(a - t.a))) < 0.05 && Math.abs(R - t.r) < 4)
      return;
    t.x = x;
    t.z = z;
    t.a = a;
    t.r = R;
    const tan = Math.tan((cam.fov * PI) / 360) * cam.aspect * 1.16,
      K = this.kinds;
    for (const k of K) k.n = 0;
    const c0 = Math.floor((x - R) / CELL),
      c1 = Math.floor((x + R) / CELL),
      d0 = Math.floor((z - R) / CELL),
      d1 = Math.floor((z + R) / CELL),
      near: Item[][][] = [[], [], []];
    for (let i = c0; i <= c1; i++)
      for (let j = d0; j <= d1; j++) {
        const L = this.cells.get(i * 4096 + j);
        if (!L) continue;
        const X = (i + 0.5) * CELL - x,
          Z = (j + 0.5) * CELL - z,
          f = X * fx + Z * fz,
          s = Math.abs(X * fz - Z * fx),
          d = Math.hypot(X, Z);
        if (d > R + RAD || (d > RAD * 1.5 && (f < -RAD || s > Math.max(f, 0) * tan + RAD * 1.3))) continue;
        near[d < 48 ? 0 : d < 96 ? 1 : 2]!.push(L);
      }
    for (const g of near)
      for (const L of g)
        for (const it of L) {
          const k = K[it.t]!;
          if (k.n >= k.cap || Math.hypot(it.x - x, it.z - z) > R * k.far) continue;
          (k.mesh.instanceMatrix.array as Float32Array).set(it.m, k.n * 16);
          k.inf.array[k.n] = it.inf;
          k.n++;
        }
    for (const k of K) {
      k.mesh.count = k.n;
      if (!k.n) continue;
      const m = k.mesh.instanceMatrix;
      m.clearUpdateRanges();
      m.addUpdateRange(0, k.n * 16);
      m.needsUpdate = true;
      k.inf.clearUpdateRanges();
      k.inf.addUpdateRange(0, k.n);
      k.inf.needsUpdate = true;
    }
  }
  /** 幹・家・柵・篝火から押し出す */
  push(p: { x: number; z: number }, r = 0.34): void {
    const i = Math.floor(p.x / CELL),
      j = Math.floor(p.z / CELL);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const L = this.cells.get(a * 4096 + b);
        if (!L) continue;
        for (const it of L) {
          if (!it.r && !it.box) continue;
          const x = p.x - it.x,
            z = p.z - it.z;
          if (it.r) {
            const d = Math.hypot(x, z),
              m = it.r + r;
            if (d < m && d > 0.001) {
              p.x = it.x + (x / d) * m;
              p.z = it.z + (z / d) * m;
            }
            continue;
          }
          if (Math.abs(x) > 6 || Math.abs(z) > 6) continue;
          const c = Math.cos(it.yaw),
            s = Math.sin(it.yaw),
            u = x * c - z * s,
            v = x * s + z * c,
            U = it.box![0] + r,
            V0 = it.box![1] + r;
          if (Math.abs(u) >= U || Math.abs(v) >= V0) continue;
          const du = U - Math.abs(u),
            dv = V0 - Math.abs(v),
            nu = du < dv ? Math.sign(u || 1) * U : u,
            nv = du < dv ? v : Math.sign(v || 1) * V0;
          p.x = it.x + nu * c + nv * s;
          p.z = it.z - nu * s + nv * c;
        }
      }
  }
}
