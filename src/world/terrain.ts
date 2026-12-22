// 関ケ原の地形・空・草。高さは実測の標高に細かな起伏を足して生成する
import * as THREE from 'three';
import { NEAR, FAR, type HeightData } from './terrain-data';
import { clamp, lerp, smooth, rng, tileFbm, makeNoiseTexture, tileable, TAU, type NoiseData } from '../core/math';
import { U, uni, COMMON, COMMON_V, HEIGHT, sm } from '../render/glsl';
import { ROADS, FIELDS, JINBANO, SASAO, MATSUO, type Spot } from '../game/route';

/** 兵がぶつかる場所の広さ */
const FIELD_R = 14;
import type { Quality } from '../core/quality';

export const SIZE = 1638.4,
  FSIZE = 8000;
const HN = 1024,
  HF = 512;

const unpack = (o: HeightData): Float32Array => {
  const b = atob(o.b64),
    u = new Uint8Array(b.length);
  for (let i = 0; i < u.length; i++) u[i] = b.charCodeAt(i);
  const q = new Uint16Array(u.buffer),
    f = new Float32Array(q.length);
  for (let i = 0; i < f.length; i++) f[i] = o.min + q[i]! * o.step;
  return f;
};
/** 3次補間で n→m に拡大（縦横分離） */
function upsample(src: Float32Array, n: number, m: number): Float32Array {
  const w = new Float32Array(m * 4),
    ix = new Int32Array(m * 4);
  for (let i = 0; i < m; i++) {
    const p = ((i + 0.5) / m) * n - 0.5,
      i0 = Math.floor(p),
      f = p - i0;
    const c = [((-0.5 * f + 1) * f - 0.5) * f, (1.5 * f - 2.5) * f * f + 1, ((-1.5 * f + 2) * f + 0.5) * f, (0.5 * f - 0.5) * f * f];
    for (let k = 0; k < 4; k++) {
      w[i * 4 + k] = c[k]!;
      ix[i * 4 + k] = clamp(i0 - 1 + k, 0, n - 1);
    }
  }
  const t = new Float32Array(m * n),
    o = new Float32Array(m * m);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < m; x++) {
      const j = x * 4,
        r = y * n;
      t[y * m + x] =
        src[r + ix[j]!]! * w[j]! + src[r + ix[j + 1]!]! * w[j + 1]! + src[r + ix[j + 2]!]! * w[j + 2]! + src[r + ix[j + 3]!]! * w[j + 3]!;
    }
  for (let y = 0; y < m; y++) {
    const j = y * 4,
      a = ix[j]! * m,
      b = ix[j + 1]! * m,
      c = ix[j + 2]! * m,
      d = ix[j + 3]! * m;
    for (let x = 0; x < m; x++) o[y * m + x] = t[a + x]! * w[j]! + t[b + x]! * w[j + 1]! + t[c + x]! * w[j + 2]! + t[d + x]! * w[j + 3]!;
  }
  return o;
}
const floatTex = (d: Float32Array, n: number): THREE.DataTexture => {
  const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};

export class World {
  H!: Float32Array;
  F!: Float32Array;
  splat!: Uint8Array;
  splatT!: THREE.DataTexture;
  patches = 0;
  private noise: NoiseData;
  private nrmN!: THREE.DataTexture;
  private nrmF!: THREE.DataTexture;
  private terrain!: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private pData!: Float32Array;
  private pAttr!: THREE.InstancedBufferAttribute;
  private skyMat!: THREE.ShaderMaterial;
  private grass!: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private mm = new Map<number, readonly [number, number]>();
  private box = new THREE.Box3();
  private fr = new THREE.Frustum();
  private pm = new THREE.Matrix4();

  constructor(
    private scene: THREE.Scene,
    private q: Quality
  ) {
    const n = makeNoiseTexture();
    U.uNoise.value = n.tex;
    this.noise = n.data;
  }

  /** CPU側のノイズ参照（0..1） */
  n(x: number, z: number, ch = 0): number {
    const { d, S } = this.noise;
    x = ((x % S) + S) % S;
    z = ((z % S) + S) % S;
    const i = x | 0,
      j = z | 0,
      f = x - i,
      g = z - j,
      a = (i + 1) % S,
      b = (j + 1) % S;
    return (
      lerp(lerp(d[(j * S + i) * 4 + ch]!, d[(j * S + a) * 4 + ch]!, f), lerp(d[(b * S + i) * 4 + ch]!, d[(b * S + a) * 4 + ch]!, f), g) /
      255
    );
  }

  bakeHeights(): void {
    const H = (this.H = upsample(unpack(NEAR), NEAR.n, HN)),
      F = (this.F = upsample(unpack(FAR), FAR.n, HF)),
      splat = (this.splat = new Uint8Array(HN * HN * 4)),
      c = SIZE / HN;
    const road = new Float32Array(HN * HN),
      px = (i: number) => (i + 0.5) * c - SIZE / 2,
      ix = (x: number) => clamp(((x / SIZE + 0.5) * HN) | 0, 0, HN - 1);
    for (const r of ROADS)
      for (let s = 0; s < r.p.length - 1; s++) {
        // 道：折れ線の近くだけ塗る
        const [ax, az] = r.p[s]!,
          [bx, bz] = r.p[s + 1]!,
          L2 = (bx - ax) ** 2 + (bz - az) ** 2,
          m = 14;
        for (let y = ix(Math.min(az, bz) - m), y1 = ix(Math.max(az, bz) + m); y <= y1; y++)
          for (let x = ix(Math.min(ax, bx) - m), x1 = ix(Math.max(ax, bx) + m); x <= x1; x++) {
            const X = px(x),
              Z = px(y),
              t = clamp(((X - ax) * (bx - ax) + (Z - az) * (bz - az)) / L2),
              wob = (this.n(X * 0.5, Z * 0.5, 1) - 0.5) * 5,
              d = Math.hypot(X - ax - (bx - ax) * t, Z - az - (bz - az) * t) + wob;
            const v = 1 - smooth(r.w * 0.55, r.w * 1.35, d),
              i = y * HN + x;
            if (v > road[i]!) road[i] = v;
          }
      }
    const add = new Float32Array(HN * HN);
    for (let y = 0; y < HN; y++)
      for (let x = 0; x < HN; x++) {
        const i = y * HN + x,
          xl = Math.max(x - 2, 0),
          xr = Math.min(x + 2, HN - 1),
          yu = Math.max(y - 2, 0),
          yd = Math.min(y + 2, HN - 1),
          X = px(x),
          Z = px(y),
          rd = road[i]!;
        const sl = Math.hypot(H[y * HN + xr]! - H[y * HN + xl]!, H[yd * HN + x]! - H[yu * HN + x]!) / (4 * c),
          big = this.n(X * 0.16, Z * 0.16, 0),
          mid = this.n(X * 0.55 + 40, Z * 0.55, 1);
        const forest = clamp(smooth(0.13, 0.27, sl + (big - 0.5) * 0.1) + smooth(0.7, 0.78, big) * smooth(0.45, 0.6, mid) * (1 - rd)),
          flat = 1 - smooth(0.05, 0.12, sl);
        const paddy = flat * smooth(0.52, 0.58, this.n(X * 0.1 + 90, Z * 0.1 + 17, 0)) * (1 - rd) * (1 - forest);
        let ar = 0;
        for (const a of FIELDS)
          ar = Math.max(ar, 1 - smooth(FIELD_R * 0.55, FIELD_R * 1.5, Math.hypot(X - a.x, Z - a.z) + (mid - 0.5) * 9));
        splat[i * 4] = Math.max(rd, ar * 0.55) * 255;
        splat[i * 4 + 1] = paddy * (1 - ar) * 255;
        splat[i * 4 + 2] = forest * 255;
        splat[i * 4 + 3] = clamp((mid - 0.4) * 2.4 + rd * 0.5 + ar * 0.5) * 255;
        add[i] =
          ((mid - 0.5) * 0.6 + (this.n(X * 1.7, Z * 1.7, 1) - 0.5) * 0.26) * (1 - rd * 0.75) * (1 - paddy * 0.7) * (1 - ar * 0.6) +
          (big - 0.5) * 2.4 * smooth(0.1, 0.3, sl) -
          rd * 0.14;
      }
    for (let i = 0; i < H.length; i++) H[i]! += add[i]!;
    this.flatten(SASAO, 11, 9);
    this.flatten(MATSUO, 16, 14);
    this.flatten(JINBANO, 10, 9, 0.8);
    for (const a of FIELDS) this.flatten(a, FIELD_R * 1.5, FIELD_R * 0.8, 0.72);
    U.uHN.value = floatTex(H, HN);
    U.uHF.value = floatTex(F, HF);
    this.nrmN = this.normals(H, HN, c, 3.2);
    this.nrmF = this.normals(F, HF, FSIZE / HF, 3.5);
    this.splatT = new THREE.DataTexture(splat, HN, HN, THREE.RGBAFormat);
    tileable(this.splatT, THREE.ClampToEdgeWrapping);
  }
  private normals(A: Float32Array, n: number, cell: number, extra: number): THREE.DataTexture {
    const d = new Uint8Array(n * n * 4),
      k = 5;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const xl = Math.max(x - 1, 0),
          xr = Math.min(x + 1, n - 1),
          yu = Math.max(y - 1, 0),
          yd = Math.min(y + 1, n - 1),
          i = y * n + x;
        const gx = (A[y * n + xl]! - A[y * n + xr]!) / ((xr - xl) * cell),
          gz = (A[yu * n + x]! - A[yd * n + x]!) / ((yd - yu) * cell),
          l = 1 / Math.hypot(gx, 1, gz);
        const a = Math.max(x - k, 0),
          b = Math.min(x + k, n - 1),
          e = Math.max(y - k, 0),
          f = Math.min(y + k, n - 1),
          cv = (A[y * n + a]! + A[y * n + b]! + A[e * n + x]! + A[f * n + x]!) / 4 - A[i]!; // 谷ほど暗く
        d[i * 4] = (gx * l * 0.5 + 0.5) * 255;
        d[i * 4 + 1] = (gz * l * 0.5 + 0.5) * 255;
        d[i * 4 + 2] = clamp(0.72 - cv / (cell * extra)) * 255;
        d[i * 4 + 3] = 255;
      }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
    tileable(t, THREE.ClampToEdgeWrapping);
    return t;
  }
  private flatten(s: Spot, r: number, inner: number, amt = 1): void {
    const c = SIZE / HN,
      y0 = this.raw(s.x, s.z),
      H = this.H;
    for (let z = s.z - r; z <= s.z + r; z += c)
      for (let x = s.x - r; x <= s.x + r; x += c) {
        const i = Math.round((x / SIZE + 0.5) * HN - 0.5),
          j = Math.round((z / SIZE + 0.5) * HN - 0.5),
          k = (1 - smooth(inner * 0.6, r, Math.hypot(x - s.x, z - s.z))) * amt;
        if (k > 0) H[j * HN + i] = lerp(H[j * HN + i]!, y0, k);
      }
  }
  private bil(A: Float32Array, n: number, u: number, v: number): number {
    u = clamp(u * n - 0.5, 0, n - 1.001);
    v = clamp(v * n - 0.5, 0, n - 1.001);
    const i = u | 0,
      j = v | 0,
      f = u - i,
      g = v - j,
      k = j * n + i;
    return lerp(lerp(A[k]!, A[k + 1]!, f), lerp(A[k + n]!, A[k + n + 1]!, f), g);
  }
  private raw(x: number, z: number): number {
    return this.bil(this.H, HN, x / SIZE + 0.5, z / SIZE + 0.5);
  }
  /** 地面の高さ */
  h(x: number, z: number): number {
    const e = Math.max(Math.abs(x), Math.abs(z));
    if (e < 740) return this.raw(x, z);
    const f = this.bil(this.F, HF, x / FSIZE + 0.5, z / FSIZE + 0.5);
    return e > 815 ? f : lerp(this.raw(x, z), f, smooth(740, 815, e));
  }
  /** 地面の種類（0道 1刈田 2森 3ぬかるみ） */
  sp(x: number, z: number, ch: number): number {
    const i = clamp(((x / SIZE + 0.5) * HN) | 0, 0, HN - 1),
      j = clamp(((z / SIZE + 0.5) * HN) | 0, 0, HN - 1);
    return this.splat[(j * HN + i) * 4 + ch]! / 255;
  }

  /** 地面の細部（藁・草・小石・泥）を描いて法線に直す */
  private detailTexture(): THREE.DataTexture {
    const S = 512,
      cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d', { willReadFrequently: true })!,
      r = rng(44);
    const f = tileFbm(S / 2, 6, 5, 12),
      base = g.createImageData(S, S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const v = 104 + f[((y >> 1) * S) / 2 + (x >> 1)]! * 90,
          i = (y * S + x) * 4;
        base.data[i] = base.data[i + 1] = base.data[i + 2] = v;
        base.data[i + 3] = 255;
      }
    g.putImageData(base, 0, 0);
    const wrapDraw = (x: number, y: number, m: number, fn: () => void) => {
      for (const dx of [0, -S, S])
        for (const dy of [0, -S, S])
          if (x + dx > -m && x + dx < S + m && y + dy > -m && y + dy < S + m) {
            g.save();
            g.translate(x + dx, y + dy);
            fn();
            g.restore();
          }
    };
    for (let i = 0; i < 260; i++) {
      const x = r() * S,
        y = r() * S,
        s = r.r(1.5, 5),
        v = r.r(70, 170) | 0;
      wrapDraw(x, y, 12, () => {
        g.fillStyle = 'rgba(20,20,20,.5)';
        g.beginPath();
        g.ellipse(1, 1.5, s, s * 0.7, 0, 0, TAU);
        g.fill();
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath();
        g.ellipse(0, 0, s, s * 0.7, 0, 0, TAU);
        g.fill();
      });
    }
    g.lineCap = 'round';
    for (let i = 0; i < 5200; i++) {
      const x = r() * S,
        y = r() * S,
        a = r() * TAU,
        l = r.r(8, 34),
        b = r.r(-6, 6),
        v = (r() < 0.5 ? r.r(40, 95) : r.r(130, 215)) | 0,
        w = r.r(0.7, 2);
      wrapDraw(x, y, 40, () => {
        g.rotate(a);
        g.lineWidth = w;
        g.strokeStyle = `rgba(${v},${v},${v},.75)`;
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(l * 0.5, b, l, 0);
        g.stroke();
      });
    }
    const im = g.getImageData(0, 0, S, S).data,
      o = new Uint8Array(S * S * 4),
      at = (x: number, y: number) => im[(((y + S) % S) * S + ((x + S) % S)) * 4]!;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4,
          nx = ((at(x - 1, y) - at(x + 1, y)) / 255) * 1.6,
          ny = ((at(x, y - 1) - at(x, y + 1)) / 255) * 1.6,
          l = 1 / Math.hypot(nx, ny, 1);
        o[i] = (nx * l * 0.5 + 0.5) * 255;
        o[i + 1] = (ny * l * 0.5 + 0.5) * 255;
        o[i + 2] = at(x, y);
        o[i + 3] = clamp(f[((y >> 1) * S) / 2 + (x >> 1)]! * 0.9 + 0.5) * 255;
      }
    const t = new THREE.DataTexture(o, S, S, THREE.RGBAFormat);
    tileable(t, THREE.RepeatWrapping, 4);
    return t;
  }

  buildTerrain(): void {
    const N = 8,
      pos: number[] = [],
      idx: number[] = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(i, 0, j);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i,
          b = a + 1,
          c = a + N + 1,
          d = c + 1;
        if ((i + j) & 1) idx.push(a, c, b, b, c, d);
        else idx.push(a, c, d, a, d, b);
      }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.pData = new Float32Array(900 * 4);
    this.pAttr = new THREE.InstancedBufferAttribute(this.pData, 4);
    this.pAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aI', this.pAttr);
    const m = sm({
      uniforms: uni({
        uNN: { value: this.nrmN },
        uNF: { value: this.nrmF },
        uSp: { value: this.splatT },
        uDet: { value: this.detailTexture() }
      }),
      vertexShader:
        HEIGHT +
        `
attribute vec4 aI; varying vec3 vP;
void main(){
  vec2 p=aI.xy+position.xz*aI.z; float h=hAt(p);
  float d=distance(vec3(p.x,h,p.y),cameraPosition),k=clamp((d-aI.w*.68)/(aI.w*.26),0.,1.);
  p-=fract(position.xz*.5)*2.*aI.z*k; vP=vec3(p.x,hAt(p),p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
}`,
      fragmentShader:
        COMMON +
        `
uniform sampler2D uNN,uNF,uSp,uDet; varying vec3 vP;
// 雨粒の波紋
vec2 ripple(vec2 p){vec2 r=vec2(0.);for(int i=0;i<2;i++){vec2 q=p*(3.1+float(i)*1.7)+float(i)*7.3,c=floor(q),h=hash22(c);float t=fract(uTime*(.8+h.x*.5)+h.y);vec2 d=q-c-.3-h*.4;float l=length(d);r+=d/max(l,.01)*sin((l-t*.42)*34.)*exp(-abs(l-t*.42)*16.)*(1.-t);}return r;}
void main(){
  vec2 q=abs(vP.xz); float e=max(q.x,q.y),far=smoothstep(740.,815.,e),dist=distance(vP,cameraPosition);
  vec4 nn=texture2D(uNN,vP.xz/1638.4+.5),nf=texture2D(uNF,vP.xz/8000.+.5),t=mix(nn,nf,far);
  vec3 N=vec3(t.x*2.-1.,0.,t.y*2.-1.); N.y=sqrt(max(1.-dot(N.xz,N.xz),.02)); float ao=t.z;
  vec4 s=far>.99?vec4(0.):texture2D(uSp,vP.xz/1638.4+.5)*(1.-far);
  float forest=max(s.b,smoothstep(.985,.94,N.y)*far);
  vec4 n1=texture2D(uNoise,vP.xz*.0061),n2=texture2D(uNoise,vP.xz*.047);
  float nearK=1.-smoothstep(26.,120.,dist);
  vec4 d1=texture2D(uDet,vP.xz*.29),d2=texture2D(uDet,vP.zx*.083+.37),d0=dist<9.?texture2D(uDet,vP.xz*1.07+.21):vec4(.5); float k0=1.-smoothstep(3.,9.,dist);
  float lum=mix(d2.b,d1.b,.62*nearK+.1)*2.*mix(1.,.45+d0.b*1.15,k0);
  // 枯れ草〜青草〜泥〜刈田
  vec3 dry=vec3(.225,.172,.078),green=vec3(.082,.1,.036),mud=vec3(.066,.047,.031),leaf=vec3(.078,.054,.03);
  vec3 c=mix(dry,green,smoothstep(.34,.66,n1.r*.6+n2.g*.4));
  float wet=smoothstep(.26,.72,s.a*.75+(n2.r-.5)*.8+s.r*.3+uRain*.06);
  c=mix(c,mud,sat(wet*.85+s.r*.8));
  vec2 r=mat2(.93,-.37,.37,.93)*vP.xz,ce=r/vec2(17.,11.); vec2 id=floor(ce),fc=abs(fract(ce)-.5)*vec2(17.,11.);
  float bund=smoothstep(.75,.35,min(8.5-fc.x,5.5-fc.y)),hf=hash12(id+3.);
  vec3 pc=mix(vec3(.15,.117,.062),vec3(.083,.066,.042),hf); vec2 sg=r*vec2(3.4,1.9),sh=hash22(floor(sg)); vec2 sf=(fract(sg)-.5+(sh-.5)*.36)*vec2(1.,1.75); float sl=length(sf),stub=smoothstep(.2,.06,sl+(d1.b-.5)*.22)*step(.2,sh.x),sk=1.-smoothstep(7.,24.,dist);
  pc*=mix(1.,mix(.92,1.3+sh.y*.35,stub),sk); pc*=1.-(1.-smoothstep(.0,.5,abs(fract(r.y*1.9)-.5)))*.22*(1.-smoothstep(20.,70.,dist)); pc=mix(pc,mix(dry,green,.55),bund); c=mix(c,pc,s.g);
  c=mix(c,leaf,forest*.55*(1.-far));
  c*=.42+lum*.6;
  // 森の山肌：樹冠の凹凸
  vec2 fb=(texture2D(uNoise,vP.xz*mix(.11,.026,far)).rg-.5)+(texture2D(uNoise,vP.xz*mix(.31,.08,far)).gr-.5)*.8;
  vec3 fc3=mix(vec3(.024,.034,.02),vec3(.052,.043,.019),smoothstep(.5,.8,n1.g*.6+n2.r*.4)); fc3*=.6+1.3*sat(.5+fb.x*1.1+fb.y*.7);
  float fk=forest*mix(smoothstep(40.,130.,dist),1.,far); c=mix(c,fc3,fk*.94);
  N.xz+=(d0.rg*2.-1.)*.5*k0*(1.-wet*.35)+(d1.rg*2.-1.)*.6*nearK*(1.-wet*.55)+(d2.rg*2.-1.)*.3*(1.-fk)+fb*1.3*fk; N=normalize(N);
  float nl=max(dot(N,uSunDir),0.);
  vec3 col=c*(uSunCol*nl*mix(1.,.8,fk)+hemi(N)*ao*1.15+flashLit(vP,N));
  // 水たまり
  float pud=wet*smoothstep(.56,.38,d1.a*.45+n2.g*.55)*(1.-fk)*(1.-smoothstep(50.,190.,dist)); vec3 vd=normalize(vP-cameraPosition);
  if(pud>.003){
    vec2 rp=dist<18.?ripple(vP.xz)*uRain*.16*(1.-dist/18.):vec2(0.);
    vec3 wn=normalize(vec3((d2.rg*2.-1.)*.04+rp,1.).xzy); float fr=.03+.97*pow(1.-max(dot(-vd,wn),0.),5.);
    col=mix(col,col*.32+envCol(reflect(vd,wn),.05)*fr*1.05+flashLit(vP,wn)*.1,pud);
  }
  col+=envCol(reflect(vd,N),.55)*wet*.055*(1.-pud);
  gl_FragColor=vec4(enc(applyFog(col,vP)),1.);
}`
    });
    const me = (this.terrain = new THREE.Mesh(g, m));
    me.frustumCulled = false;
    me.matrixAutoUpdate = false;
    me.name = 'terrain';
    this.scene.add(me);
  }
  private range(x: number, z: number, s: number): readonly [number, number] {
    const k = x * 7919 + z * 104729 + s * 13,
      c = this.mm.get(k);
    if (c) return c;
    let a = 1e9,
      b = -1e9;
    const n = s > 600 ? 8 : 4;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const h = this.h(x + (s * i) / n, z + (s * j) / n);
        if (h < a) a = h;
        if (h > b) b = h;
      }
    const m = Math.min(s * 0.12, 30) + 1,
      r = [a - m, b + m] as const;
    if (this.mm.size > 6000) this.mm.clear();
    this.mm.set(k, r);
    return r;
  }
  /** カメラに近いほど細かい格子を選ぶ（四分木） */
  private updateTerrain(cam: THREE.PerspectiveCamera): void {
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.fr.setFromProjectionMatrix(this.pm);
    let n = 0;
    const D = this.pData,
      c = cam.position,
      bx = this.box,
      F = this.fr,
      R0 = this.q.lod;
    const visit = (x: number, z: number, s: number, l: number): void => {
      const [y0, y1] = this.range(x, z, s);
      bx.min.set(x, y0, z);
      bx.max.set(x + s, y1, z + s);
      if (!F.intersectsBox(bx)) return;
      const dx = Math.max(x - c.x, 0, c.x - x - s),
        dz = Math.max(z - c.z, 0, c.z - z - s),
        dy = Math.max(y0 - c.y, 0, c.y - y1),
        d = Math.hypot(dx, dy, dz),
        h = s / 2;
      if (l > 0 && d < R0 * 2 ** (l - 1)) {
        visit(x, z, h, l - 1);
        visit(x + h, z, h, l - 1);
        visit(x, z + h, h, l - 1);
        visit(x + h, z + h, h, l - 1);
        return;
      }
      for (let q = 0; q < 4 && n < 900; q++) {
        const o = n++ * 4;
        D[o] = x + (q & 1) * h;
        D[o + 1] = z + (q >> 1) * h;
        D[o + 2] = s / 16;
        D[o + 3] = R0 * 2 ** l;
      }
    };
    visit(-4096, -4096, 8192, 9);
    this.terrain.geometry.instanceCount = n;
    this.pAttr.clearUpdateRanges();
    this.pAttr.addUpdateRange(0, n * 4);
    this.pAttr.needsUpdate = true;
    this.patches = n;
  }

  buildSky(): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 1, 3, -1, 1, -1, 3, 1], 3));
    const m = (this.skyMat = sm({
      uniforms: uni({ uInv: { value: new THREE.Matrix4() }, uCloud: { value: 0.8 } }),
      depthWrite: false,
      vertexShader:
        'uniform mat4 uInv; varying vec3 vD; void main(){vec4 p=uInv*vec4(position.xy,1.,1.); vD=p.xyz/p.w-cameraPosition; gl_Position=vec4(position.xy,.99999,1.);}',
      fragmentShader:
        COMMON +
        `
uniform float uCloud; varying vec3 vD;
void main(){
  vec3 d=normalize(vD); float s=max(dot(d,uSunDir),0.);
  vec3 c=mix(uHor*1.05,uSkyCol*.92,smoothstep(-.02,.6,d.y));
  vec2 p=d.xz/(max(d.y,.0)+.16);
  float n=texture2D(uNoise,p*.055+uWind.zw*.6).r*.62+texture2D(uNoise,p*.16-uWind.zw*.8).g*.38;
  float cl=smoothstep(.62-uCloud*.35,.86-uCloud*.12,n)*smoothstep(.0,.2,d.y);
  vec3 cc=mix(uSkyCol*.62+uHor*.12,uHor*1.25+uSunCol*(.2+pow(s,5.)*.7),smoothstep(.86,.5,n));
  c=mix(c,cc,cl*.82);
  c+=uSunCol*(pow(s,900.)*7.*(1.-cl*.8)+pow(s,60.)*.28+pow(s,8.)*.12);
  c=mix(fogCol(d),c,fogT(cameraPosition,d,2600.));
  gl_FragColor=vec4(enc(c+flashGlow(cameraPosition,d,400.)),1.);
}`
    }));
    const me = new THREE.Mesh(g, m);
    me.frustumCulled = false;
    me.renderOrder = 50;
    me.name = 'sky';
    this.scene.add(me);
  }
  setCloud(v: number): void {
    this.skyMat.uniforms.uCloud!.value = v;
  }

  /** 草：カメラの周りに敷き詰め、位置は地面に固定したまま回り込ませる */
  buildGrass(): void {
    const q = this.q,
      r = rng(5),
      pos: number[] = [],
      inf: number[] = [],
      idx: number[] = [];
    const NB = 8;
    for (let b = 0; b < NB; b++) {
      const a = (b / NB) * TAU + r() * 0.8,
        rad = r.r(0.02, 0.24),
        h = r.r(0.5, 1),
        le = r.r(0.16, 0.5),
        w = r.r(0.014, 0.027),
        cx = Math.cos(a) * rad,
        cz = Math.sin(a) * rad,
        sx = -Math.sin(a),
        sz = Math.cos(a),
        o = pos.length / 3;
      for (let k = 0; k < 3; k++) {
        const t = k / 2.4,
          bend = le * t * t,
          ww = w * (1 - t * 0.75);
        for (const e of [-1, 1]) {
          pos.push(cx + Math.cos(a) * bend + sx * ww * e, h * t * (1 - 0.18 * t), cz + Math.sin(a) * bend + sz * ww * e);
          inf.push(t, b / NB);
        }
      }
      pos.push(cx + Math.cos(a) * le * 1.05, h * 0.84, cz + Math.sin(a) * le * 1.05);
      inf.push(1, b / NB);
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4, o + 4, o + 5, o + 6);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(inf, 2));
    g.setIndex(idx);
    const side = Math.floor(Math.sqrt(q.grass)),
      cell = (q.grassR * 2) / side,
      inst = new Float32Array(side * side * 2);
    for (let i = 0; i < side * side; i++) {
      inst[i * 2] = i % side;
      inst[i * 2 + 1] = (i / side) | 0;
    }
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(inst, 2));
    g.instanceCount = side * side;
    const m = sm({
      uniforms: uni({ uSp: { value: this.splatT }, uG: { value: new THREE.Vector3(cell, side, q.grassR) } }),
      side: THREE.DoubleSide,
      vertexShader:
        COMMON_V +
        HEIGHT +
        `
attribute vec2 aT,aC; uniform sampler2D uSp; uniform vec3 uG; uniform vec4 uPlayer; varying vec3 vP,vN; varying vec4 vT;
void main(){
  vec2 c=aC*uG.x; float L=uG.x*uG.y; vec2 fw=-vec2(viewMatrix[0][2],viewMatrix[2][2]); vec2 ctr=cameraPosition.xz+normalize(fw+1e-4)*uG.z*.5; c+=floor((ctr-c)/L+.5)*L;
  vec2 id=floor(c/uG.x+.5),h=hash22(id),h2=hash22(id+71.3); vec2 p=c+(h-.5)*uG.x*1.3;
  float d=distance(p,ctr); vec4 s=texture2D(uSp,p/1638.4+.5); float n=texture2D(uNoise,p*.021).g,n1=texture2D(uNoise,p*.0061).r;
  float cl=smoothstep(.36,.6,texture2D(uNoise,p*.034+.31).r),pad=step(.5,s.g); float keep=step(h2.x,(1.-s.r*1.2)*(1.-s.a*.25)*mix(.16+cl*1.05,.62,pad));
  float su=step(.72,h2.y)*step(.44,n)*(1.-s.r)*(1.-pad);                                 // 芒
  float sc=keep*(1.-smoothstep(uG.z*.66,uG.z*.99,d))*mix(mix(.34+h.x*.42+cl*.22,.2+h.x*.1,pad),1.05+h.x*.65,su);
  float a=h.y*6.283; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)); vec3 q=position; q.xz=R*q.xz; q.xz*=mix(mix(1.55,.75,pad),.8,su);
  float w=texture2D(uNoise,p*.013+uTime*vec2(.05,.017)).r-.42, t=aT.x;
  q.xz+=(vec2(.85,.5)*w*1.5+vec2(sin(uTime*2.3+h.x*20.),cos(uTime*1.9+h.y*20.))*.05)*t*t;
  vec2 pd=p-uPlayer.xz; float pl=length(pd); q.xz+=pd/max(pl,.1)*smoothstep(.9,.25,pl)*t*.6; q.y*=1.-smoothstep(.8,.2,pl)*.6;
  vec3 wp=vec3(p.x,hAt(p)-.03,p.y)+q*sc; vP=wp; vN=normalize(vec3(R*vec2(position.x,position.z)*1.2,1.).xzy+vec3(0.,.4,0.));
  vT=vec4(t,su,mix(mix(n1*.6+n*.4,h.x,.35),.2,pad),h2.x);
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.); if(sc<.02)gl_Position=vec4(2.,2.,2.,1.);
}`,
      fragmentShader:
        COMMON +
        `
varying vec3 vP,vN; varying vec4 vT;
void main(){
  vec3 c=mix(vec3(.26,.2,.09),vec3(.09,.112,.04),smoothstep(.4,.68,vT.z)); c=mix(c,vec3(.44,.35,.22),vT.y*smoothstep(.35,.9,vT.x)); c*=.8+vT.w*.5;
  vec3 v=normalize(vP-cameraPosition); float bk=pow(max(dot(v,uSunDir),0.),3.);
  float o=.2+.8*vT.x; vec3 col=c*(uSunCol*(max(dot(normalize(vN),uSunDir),0.)*.55+.22+bk*1.5*vT.x)*o+hemi(vec3(0.,1.,0.))*o*1.1+flashLit(vP,vec3(0.,1.,0.))*o);
  gl_FragColor=vec4(enc(applyFog(col,vP)),1.);
}`
    });
    const me = (this.grass = new THREE.Mesh(g, m));
    me.frustumCulled = false;
    me.name = 'grass';
    this.scene.add(me);
  }
  setGrass(on: boolean): void {
    this.grass.visible = on;
  }

  update(cam: THREE.PerspectiveCamera, dt: number): void {
    const w = U.uWind.value;
    w.x += dt * 0.0062;
    w.y += dt * 0.0024;
    w.z += dt * 0.0011;
    w.w -= dt * 0.0006;
    this.updateTerrain(cam);
    (this.skyMat.uniforms.uInv!.value as THREE.Matrix4).multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
  }
}
