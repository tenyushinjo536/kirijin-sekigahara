// 火花・血しぶき（墨）・煙・灯り・衝撃の輪をまとめて描く板ポリゴンの集まり
import * as THREE from 'three';
import { uni, COMMON, COMMON_V, HEIGHT, sm } from '../render/glsl';
import { TAU } from '../core/math';

export const enum Sp {
  Spark = 0,
  Glow = 1,
  Smoke = 2,
  Ink = 3,
  Flame = 4,
  Ring = 5,
  Leaf = 6,
  Star = 7
}
export interface SpriteSpec {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  grav?: number;
  drag?: number;
  size: number;
  grow?: number;
  life: number;
  r: number;
  g: number;
  b: number;
  a?: number;
  type: Sp;
  rot?: number;
  spin?: number;
  fadeIn?: number;
  ground?: boolean;
}
interface P extends Required<SpriteSpec> {
  t: number;
  on: boolean;
}

export class Sprites {
  readonly mesh: THREE.InstancedMesh;
  private ps: P[];
  private a0: THREE.InstancedBufferAttribute;
  private a1: THREE.InstancedBufferAttribute;
  private a2: THREE.InstancedBufferAttribute;
  private head = 0;
  live = 0;
  constructor(
    scene: THREE.Scene,
    max: number,
    additive: boolean,
    private groundH: (x: number, z: number) => number
  ) {
    const g = new THREE.PlaneGeometry(1, 1),
      mk = () => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
        a.setUsage(THREE.DynamicDrawUsage);
        return a;
      };
    this.a0 = mk();
    this.a1 = mk();
    this.a2 = mk();
    g.setAttribute('a0', this.a0);
    g.setAttribute('a1', this.a1);
    g.setAttribute('a2', this.a2);
    const m = sm({
      uniforms: uni(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      defines: additive ? { ADD: 1 } : {},
      vertexShader:
        COMMON_V +
        HEIGHT +
        `
attribute vec4 a0,a1,a2; varying vec2 vU; varying vec4 vC; varying float vT; flat varying float vTy; varying float vSoft; varying vec3 vF;
void main(){
  float vSoft0=1.; float ty=floor(a2.w),k=fract(a2.w); vTy=ty; vU=uv*2.-1.; vC=a1; vec3 c=a0.xyz; vec4 mv=viewMatrix*vec4(c,1.); vec2 q=position.xy*2.; float s=a0.w;
  if(ty<.5||(ty>2.5&&ty<3.5)){ vec3 v=mat3(viewMatrix)*a2.xyz; float l=length(v.xy)+1e-4; vec2 d=v.xy/l; float len=s*(ty<.5?(1.2+min(l*1.5,24.)):(1.+min(l*.5,5.))),w=s*(ty<.5?.42:1.); if(ty>2.5) vSoft0=smoothstep(.45,1.1,-mv.z); mv.xy+=d*q.y*len+vec2(-d.y,d.x)*q.x*w; }
  else if(ty>4.5&&ty<5.5) mv.xy+=q*s;
  else { float a=a2.x,ca=cos(a),sa=sin(a); mv.xy+=mat2(ca,sa,-sa,ca)*q*s*(ty>3.5&&ty<4.5?vec2(.62,1.):vec2(1.)); if(ty>3.5&&ty<4.5) mv.y+=s*.55; }
  vec3 d3=c-cameraPosition; float d=length(d3); vec3 rd=d3/max(d,.001); vT=fogT(cameraPosition,rd,d); vF=fogCol(rd); vSoft=vSoft0;
  if(ty>1.5&&ty<2.5){ vSoft=smoothstep(.7,2.8,d); vec3 wp=(inverse(viewMatrix)*mv).xyz; vSoft*=smoothstep(-.1,1.1,wp.y-hAt(wp.xz)); }
  if(k>.01) vT=mix(vT,1.,k);
  gl_Position=projectionMatrix*mv;
}`,
      fragmentShader:
        COMMON +
        `
varying vec2 vU; varying vec4 vC; varying float vT; flat varying float vTy; varying float vSoft; varying vec3 vF;
void main(){
  float r=length(vU),a=0.; vec3 c=vC.rgb;
  if(vTy<.5){ a=smoothstep(1.,.0,abs(vU.x))*smoothstep(1.,.2,abs(vU.y)); a*=a; c=mix(c,vec3(2.),a*a*.7); }
  else if(vTy<1.5){ a=max(1.-r,0.); a=a*a*(a*.7+.3); }
  else if(vTy<2.5){ vec2 q=vU*.23+vC.rg*7.; float n=texture2D(uNoise,q+uTime*vec2(.004,-.007)).r*.65+texture2D(uNoise,q*2.7).g*.35; a=smoothstep(1.,.15,r+(.5-n)*1.35)*vSoft*.9; }
  else if(vTy<3.5){ float n=texture2D(uNoise,vU*.11+vC.a*3.).g; a=smoothstep(1.,.62,r+(n-.5)*.9)*vSoft; }
  else if(vTy<4.5){ vec2 u=vU*vec2(1.,.5)+vec2(0.,.5); float n=texture2D(uNoise,vec2(vU.x*.12+vC.b*9.,u.y*.16-uTime*.85+vC.b*5.)).r-.5; float w=(1.-u.y)*(.35+.65*smoothstep(0.,.18,u.y)); a=smoothstep(w,w*.25,abs(vU.x+n*u.y*1.3))*smoothstep(1.02,.55,u.y+n*.5); c=mix(vec3(2.1,.62,.12),vec3(2.4,1.7,.7),smoothstep(.55,.0,u.y)*a); }
  else if(vTy<5.5){ a=smoothstep(.09,.0,abs(r-.86))*.9+smoothstep(.5,.0,abs(r-.7))*.16; a*=step(r,1.); }
  else if(vTy<6.5){ a=step(abs(vU.x)*1.7+vU.y*vU.y,.92); }
  else { float l=max(1.-abs(vU.x)*18.,0.)*max(1.-abs(vU.y),0.)+max(1.-abs(vU.y)*18.,0.)*max(1.-abs(vU.x),0.); a=l+pow(max(1.-r,0.),3.)*.8; }
  a*=vC.a; if(a<.004) discard;
#ifdef ADD
  float t=vTy>.5&&vTy<1.5?pow(vT,.34):sqrt(vT); gl_FragColor=vec4(sqrt(c*.5)*a*t,1.);
#else
  if(vTy>1.5&&vTy<2.5) c=mix(vF*.96,vF*.42+hemi(vec3(0.,1.,0.))*.06,vC.b); 
  gl_FragColor=vec4(enc(mix(vF,c,vT)),a*(vTy>1.5&&vTy<2.5?mix(.25,1.,vT):1.));
#endif
}`
    });
    this.mesh = new THREE.InstancedMesh(g, m, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 70 : 60;
    this.mesh.name = additive ? 'fx-add' : 'fx-alpha';
    scene.add(this.mesh);
    this.ps = Array.from({ length: max }, (): P => ({
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      grav: 0,
      drag: 0,
      size: 0,
      grow: 0,
      life: 1,
      r: 0,
      g: 0,
      b: 0,
      a: 0,
      type: 0,
      rot: 0,
      spin: 0,
      fadeIn: 0,
      ground: false,
      t: 0,
      on: false
    }));
  }
  add(s: SpriteSpec): void {
    const n = this.ps.length;
    let p = this.ps[this.head]!;
    for (let i = 0; i < 24 && p.on; i++) {
      this.head = (this.head + 1) % n;
      p = this.ps[this.head]!;
    }
    this.head = (this.head + 1) % n;
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.vx = s.vx ?? 0;
    p.vy = s.vy ?? 0;
    p.vz = s.vz ?? 0;
    p.grav = s.grav ?? 0;
    p.drag = s.drag ?? 0;
    p.size = s.size;
    p.grow = s.grow ?? 0;
    p.life = s.life;
    p.r = s.r;
    p.g = s.g;
    p.b = s.b;
    p.a = s.a ?? 1;
    p.type = s.type;
    p.rot = s.rot ?? Math.random() * TAU;
    p.spin = s.spin ?? 0;
    p.fadeIn = s.fadeIn ?? 0;
    p.ground = s.ground ?? false;
    p.t = 0;
    p.on = true;
  }
  /** glow は1（霧を貫く度合い 0〜0.99）。fixed は毎フレーム置き直す灯り */
  private fixed: { x: number; y: number; z: number; size: number; r: number; g: number; b: number; a: number; type: Sp; rot: number }[] =
    [];
  put(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, type: Sp, rot = 0): void {
    this.fixed.push({ x, y, z, size, r, g, b, a, type, rot });
  }
  update(dt: number): void {
    const A = this.a0.array as Float32Array,
      C = this.a1.array as Float32Array,
      D = this.a2.array as Float32Array,
      max = this.ps.length;
    let n = 0;
    const w = (
      x: number,
      y: number,
      z: number,
      s: number,
      r: number,
      g: number,
      b: number,
      a: number,
      p: number,
      q: number,
      u: number,
      ty: number
    ) => {
      if (n >= max) return;
      const i = n++ * 4;
      A[i] = x;
      A[i + 1] = y;
      A[i + 2] = z;
      A[i + 3] = s;
      C[i] = r;
      C[i + 1] = g;
      C[i + 2] = b;
      C[i + 3] = a;
      D[i] = p;
      D[i + 1] = q;
      D[i + 2] = u;
      D[i + 3] = ty;
    };
    for (const p of this.ps) {
      if (!p.on) continue;
      p.t += dt;
      if (p.t >= p.life) {
        p.on = false;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k - p.grav * dt;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.rot += p.spin * dt;
      if (p.ground) {
        const h = this.groundH(p.x, p.z) + 0.015;
        if (p.y < h) {
          p.y = h;
          if (p.type === Sp.Spark) {
            p.vy = Math.abs(p.vy) * 0.34;
            p.vx *= 0.6;
            p.vz *= 0.6;
          } else {
            p.vx = p.vy = p.vz = 0;
            p.grav = 0;
          }
        }
      }
      const q = p.t / p.life,
        a =
          p.a *
          (p.fadeIn > 0 ? Math.min(1, p.t / p.fadeIn) : 1) *
          (p.type === Sp.Smoke ? (1 - q) ** 1.2 : p.type === Sp.Ink ? Math.min(1, (1 - q) * 3) : 1 - q * q),
        st = p.type === Sp.Spark || p.type === Sp.Ink;
      w(p.x, p.y, p.z, p.size, p.r, p.g, p.b, a, st ? p.vx : p.rot, p.vy, p.vz, p.type);
    }
    for (const f of this.fixed) w(f.x, f.y, f.z, f.size, f.r, f.g, f.b, f.a, f.rot, 0, 0, f.type);
    this.fixed.length = 0;
    this.live = n;
    this.mesh.count = n;
    if (n)
      for (const a of [this.a0, this.a1, this.a2]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      }
  }
}
