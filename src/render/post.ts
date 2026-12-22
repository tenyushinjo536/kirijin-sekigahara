// 描画先・ブルーム・色調整・衝撃のにじみ。内部解像度は描画負荷に合わせて毎フレーム変えられる
import * as THREE from 'three';
import { sm, U } from './glsl';
import { MAX_DPR, type Quality } from '../core/quality';

const FSV = 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}';
const u = <T>(value: T): THREE.IUniform<T> => ({ value });
export class Post {
  /** 描画解像度の倍率（0.5〜1） */
  scale = 1;
  W = 2;
  H = 2;
  readonly u = {
    t: u<THREE.Texture | null>(null),
    b: u<THREE.Texture | null>(null),
    s: u(new THREE.Vector2(1, 1)),
    p: u(new THREE.Vector2()),
    bloom: u(0.9),
    imp: u(0),
    ctr: u(new THREE.Vector2(0.5, 0.5)),
    expo: u(1.25),
    sat: u(0.9),
    tintLo: u(new THREE.Vector3(0.95, 1, 1.06)),
    tintHi: u(new THREE.Vector3(1.04, 1, 0.95)),
    fade: u(0),
    hurt: u(0),
    blood: u(0),
    nz: u<THREE.Texture | null>(null),
    ink: u(0),
    asp: u(1),
    time: u(0),
    white: u(0)
  };
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private cam = new THREE.Camera();
  private scene = new THREE.Scene();
  private rt: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[];
  private up: THREE.WebGLRenderTarget[];
  private mBright: THREE.ShaderMaterial;
  private mBlur: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mOut: THREE.ShaderMaterial;

  constructor(
    private r: THREE.WebGLRenderer,
    private q: Quality
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const opt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false } as const;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: true, samples: q.msaa });
    this.down = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, opt));
    this.up = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(4, 4, opt));
    const mk = (un: Record<string, THREE.IUniform>, f: string) =>
      sm({ uniforms: un, vertexShader: FSV, fragmentShader: 'varying vec2 vUv;' + f, depthTest: false, depthWrite: false });
    this.mBright = mk(
      { t: u(null), s: u(new THREE.Vector2(1, 1)), p: u(new THREE.Vector2()) },
      `
uniform sampler2D t; uniform vec2 s,p;
vec3 g(vec2 v){vec3 c=texture2D(t,min(v*s,s-p)).rgb; c=2.*c*c; float l=max(c.r,max(c.g,c.b)); return c*smoothstep(.78,1.5,l);}
void main(){vec3 c=(g(vUv+p*vec2(-1.,-1.)*1.5)+g(vUv+p*vec2(1.,-1.)*1.5)+g(vUv+p*vec2(-1.,1.)*1.5)+g(vUv+p*vec2(1.,1.)*1.5))*.25; gl_FragColor=vec4(sqrt(min(c*.5,1.)),1.);}`
    );
    this.mBlur = mk(
      { t: u(null), p: u(new THREE.Vector2()) },
      `
uniform sampler2D t; uniform vec2 p; vec3 g(vec2 v){vec3 c=texture2D(t,v).rgb;return c*c;}
void main(){vec3 c=g(vUv)*4.; c+=g(vUv+p)*2.+g(vUv+p*vec2(-1.,1.))*2.+g(vUv+p*vec2(1.,-1.))*2.+g(vUv-p)*2.+g(vUv+p*vec2(2.,0.))+g(vUv-p*vec2(2.,0.))+g(vUv+p*vec2(0.,2.))+g(vUv-p*vec2(0.,2.)); gl_FragColor=vec4(sqrt(c/16.),1.);}`
    );
    this.mUp = mk(
      { t: u(null), a: u(null), p: u(new THREE.Vector2()) },
      `
uniform sampler2D t,a; uniform vec2 p; vec3 g(sampler2D s,vec2 v){vec3 c=texture2D(s,v).rgb;return c*c;}
void main(){vec3 c=(g(t,vUv+p)+g(t,vUv-p)+g(t,vUv+vec2(p.x,-p.y))+g(t,vUv+vec2(-p.x,p.y)))*.25; gl_FragColor=vec4(sqrt(min(c*.75+g(a,vUv)*.6,1.)),1.);}`
    );
    this.mOut = mk(
      this.u as unknown as Record<string, THREE.IUniform>,
      `
uniform sampler2D t,b; uniform vec2 s,p,ctr; uniform sampler2D nz; uniform float bloom,imp,expo,sat,fade,hurt,blood,ink,asp,time,white; uniform vec3 tintLo,tintHi;
float h(vec2 v){vec3 q=fract(vec3(v.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 S(vec2 v){vec3 c=texture2D(t,clamp(v*s,p,s-p)).rgb;return 2.*c*c;}
void main(){
  vec2 v=vUv; vec3 c;
  if(imp>.004){                                            // 衝撃：中心から放射状に流す
    vec2 d=(ctr-v)*imp; c=vec3(0.); float j=h(gl_FragCoord.xy)*.6;
    for(int i=0;i<7;i++){float k=(float(i)+j)/7.; vec2 w=v+d*k; c+=vec3(S(w+d*.12).r,S(w).g,S(w-d*.12).b);} c/=7.;
  } else c=S(v);
  vec3 bl=texture2D(b,v).rgb; c+=bl*bl*2.*bloom;
  c*=expo; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  float l=dot(c,vec3(.25,.65,.1)); c=mix(vec3(l),c,sat*(1.-ink)); c*=mix(tintLo,tintHi,smoothstep(.05,.7,l));
  vec2 q=(v-.5)*vec2(min(asp,1.25),min(1./asp,1.)*1.15); float vg=dot(q,q); c*=1.-smoothstep(.12,.95,vg)*.62;
  c=mix(c,vec3(.2,.004,.0)*(.4+l),hurt*smoothstep(.05,.55,vg)*.95);
  if(blood>.004){                                          // 斬られた時、画面の縁に飛ぶ血
    vec2 w=(v-.5)*vec2(asp,1.); float e=max(abs(v.x-.5),abs(v.y-.5)*.94)*2.; float n=texture2D(nz,w*.37+.21).r*.55+texture2D(nz,w*1.35+.4).g*.3+texture2D(nz,w*4.1).g*.15,k=e*.86+n*.6,th=1.2-.24*blood;
    float m=smoothstep(th,th+.035,k),rim=smoothstep(th-.02,th+.03,k)-smoothstep(th+.03,th+.16,k); c=mix(c,vec3(.05,.0016,.0012)*(.5+n)+vec3(.03,.0,.0)*rim,m*.9*smoothstep(0.,.2,blood));
  }
  c=mix(c,smoothstep(.12,.62,vec3(l))*vec3(.92,.9,.86),ink*.72);
  c=mix(c,vec3(1.),white); c*=1.-fade;
  c=pow(clamp(c,0.,1.),vec3(1./2.2)); c+=(h(gl_FragCoord.xy+fract(time)*91.)-.5)*.022*(1.-l*.6)*(1.-fade);
  gl_FragColor=vec4(c,1.);
}`
    );
    this.quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(g, this.mOut);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  /** 表示寸法から実画素数を決める。画素比は最大 MAX_DPR、総画素数は品質ごとの上限まで */
  size(w: number, h: number): void {
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    dpr *= Math.min(1, Math.sqrt(this.q.maxPx / (w * h * dpr * dpr)));
    const W = (this.W = Math.max(2, Math.round(w * dpr))),
      H = (this.H = Math.max(2, Math.round(h * dpr)));
    this.r.setPixelRatio(1);
    this.r.setSize(W, H, false);
    this.rt.setSize(W, H);
    this.down.forEach((b, i) => b.setSize(Math.max(2, W >> (i + 2)), Math.max(2, H >> (i + 2))));
    this.up.forEach((b, i) => b.setSize(Math.max(2, W >> (i + 2)), Math.max(2, H >> (i + 2))));
    this.u.asp.value = w / h;
  }
  begin(): void {
    this.u.nz.value ??= U.uNoise.value;
    const vw = Math.max(2, Math.round(this.W * this.scale)),
      vh = Math.max(2, Math.round(this.H * this.scale));
    this.rt.viewport.set(0, 0, vw, vh);
    this.rt.scissor.set(0, 0, vw, vh);
    this.rt.scissorTest = true;
    this.u.s.value.set(vw / this.W, vh / this.H);
    this.u.p.value.set(0.5 / this.W, 0.5 / this.H);
    this.r.setRenderTarget(this.rt);
    this.r.clear();
  }
  private pass(m: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }
  end(): void {
    const D = this.down,
      T = this.rt.texture,
      set = (m: THREE.ShaderMaterial, k: string, v: unknown) => {
        m.uniforms[k]!.value = v;
      },
      px = (m: THREE.ShaderMaterial, x: number, y: number) => {
        (m.uniforms.p!.value as THREE.Vector2).set(x, y);
      };
    if (this.q.bloom) {
      set(this.mBright, 't', T);
      (this.mBright.uniforms.s!.value as THREE.Vector2).copy(this.u.s.value);
      px(this.mBright, 1 / this.W, 1 / this.H);
      this.pass(this.mBright, D[0]!);
      for (let i = 1; i < 4; i++) {
        const a = D[i - 1]!;
        set(this.mBlur, 't', a.texture);
        px(this.mBlur, 1 / a.width, 1 / a.height);
        this.pass(this.mBlur, D[i]!);
      }
      let last = D[3]!;
      for (let i = 2; i >= 0; i--) {
        const o = this.up[i]!;
        set(this.mUp, 't', last.texture);
        set(this.mUp, 'a', D[i]!.texture);
        px(this.mUp, 0.75 / last.width, 0.75 / last.height);
        this.pass(this.mUp, o);
        last = o;
      }
      this.u.b.value = last.texture;
      this.u.bloom.value = 0.9;
    } else {
      this.u.b.value = D[3]!.texture;
      this.u.bloom.value = 0;
    }
    this.u.t.value = T;
    this.pass(this.mOut, null);
  }
}
