// 全マテリアル共通の光・霧・高さの関数と、共有ユニフォーム
import * as THREE from 'three';
import { lin } from '../core/math';

const v4 = (a = 0, b = 0, c = 0, d = 0) => new THREE.Vector4(a, b, c, d);
const u = <T>(value: T): THREE.IUniform<T> => ({ value });

export const U = {
  uTime: u(0),
  uSunDir: u(new THREE.Vector3(0.84, 0.3, 0.42).normalize()),
  uSunCol: u(lin(0xffd9a0)),
  uSkyCol: u(lin(0x9fb4c8)),
  uGndCol: u(lin(0x5a5040)),
  uHor: u(lin(0xd8c8a8)),
  // scene.fog（THREE.FogExp2）の色と濃さを毎フレーム写す
  uFogC: u(lin(0x9aa3a8)),
  uFogD: u(0.03),
  uFogHi: u(lin(0xc9cdcb)),
  uFogSun: u(lin(0xffc27a)),
  uFogA: u(v4(0, 1 / 16, 10, 0.8)), // -, 1/高さ, 基準の高さ, むら
  uWind: u(v4()),
  uCut: u([v4(), v4()]),
  uCutD: u([v4(1, 0, 0.1, 0.1), v4(1, 0, 0.1, 0.1)]),
  uCutH: u(1 / 9),
  uFlash: u([v4(), v4(), v4(), v4()]), // 発砲・火花・松明の光（xyz, 強さ）
  uNoise: u<THREE.Texture | null>(null),
  uHN: u<THREE.Texture | null>(null),
  uHF: u<THREE.Texture | null>(null),
  uPlayer: u(v4()),
  uRain: u(1)
};
export type Uniforms = Record<string, THREE.IUniform>;
export const uni = (extra: Uniforms = {}): Uniforms => Object.assign({}, U as unknown as Uniforms, extra);
export const N_FLASH = 4;

export const COMMON = /* glsl */ `
uniform float uTime,uFogD,uRain; uniform vec3 uSunDir,uSunCol,uSkyCol,uGndCol,uHor,uFogC,uFogHi,uFogSun;
uniform vec4 uFogA,uWind,uCut[2],uCutD[2],uFlash[${N_FLASH}]; uniform float uCutH; uniform sampler2D uNoise;
#define sat(x) clamp(x,0.,1.)
float hash12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 hash22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
// 視線方向の霧の色（太陽の側ほど金色）
vec3 fogCol(vec3 rd){
  float s=max(dot(rd,uSunDir),0.),u=sat(rd.y*1.5+.3);
  return mix(uFogC,uFogHi,u)+uFogSun*(s*s*s*.34+pow(s,18.)*.4);
}
// 霧の中を進む実効距離：高さで薄まり、風で流れ、刀で裂ける
float fogDist(vec3 ro,vec3 rd,float d){
  d=min(d,2600.);
  float h0=(ro.y-uFogA.z)*uFogA.y,dh=clamp(rd.y*d*uFogA.y,-18.,60.);
  float f=abs(dh)<1e-3?1.-dh*.5:(1.-exp(-dh))/dh;
  float k=exp(-max(h0,-1.))*f;
  float a=min(d,15.),b=min(d,75.)-a,c=d-a-b;
#ifdef FOG_LITE
  float n=texture2D(uNoise,(ro.xz+rd.xz*(a+b)*.6)*.0085+uWind.xy).r; n=mix(1.,smoothstep(.22,.78,n)*2.,uFogA.w);
  float t=k*d*n;
#else
  vec3 p1=ro+rd*a*.62,p2=ro+rd*(a+b*.5);
  float n1=texture2D(uNoise,p1.xz*.031+vec2(p1.y*.05,-p1.y*.03)+uWind.xy*3.).r;
  float n2=texture2D(uNoise,p2.xz*.0083+vec2(p2.y*.012)+uWind.xy).r;
  float n3=texture2D(uNoise,(ro.xz+rd.xz*(a+b+min(c,240.)*.5))*.0021+vec2(rd.y*.23,-rd.y*.17)+uWind.zw).r;
  vec3 n=mix(vec3(1.),vec3(.0,.3,.62)+smoothstep(vec3(.22),vec3(.78),vec3(n1,n2,n3))*vec3(2.,1.4,.76),uFogA.w);
  float t=k*(a*n.x+b*n.y+c*n.z);
#endif
  float cut=0.;
  for(int i=0;i<2;i++) if(uCut[i].w>.001){
    vec3 o=ro-uCut[i].xyz; vec4 q=uCutD[i];
    vec3 lo=vec3(dot(o.xz,q.xy)*q.z,o.y*uCutH,(o.x*q.y-o.z*q.x)*q.w),ld=vec3(dot(rd.xz,q.xy)*q.z,rd.y*uCutH,(rd.x*q.y-rd.z*q.x)*q.w);
    float A=dot(ld,ld),B=dot(lo,ld),D=B*B-A*(dot(lo,lo)-1.);
    if(D>0.){D=sqrt(D);cut+=(clamp((-B+D)/A,0.,d)-clamp((-B-D)/A,0.,d))*uCut[i].w;}
  }
  return t*(1.-sat(cut/max(d,.01)));
}
// FogExp2 の減衰：exp(-(濃さ×距離)^2)
float fogT(vec3 ro,vec3 rd,float d){float e=uFogD*fogDist(ro,rd,d);return exp(-e*e);}
// 灯りが霧に滲む
vec3 flashGlow(vec3 ro,vec3 rd,float d){
  float g=0.;
  for(int i=0;i<${N_FLASH};i++) if(uFlash[i].w>.0005){
    vec3 v=uFlash[i].xyz-ro; float t0=dot(v,rd),h=sqrt(max(dot(v,v)-t0*t0,.06));
    g+=uFlash[i].w*(atan((d-t0)/h)+atan(t0/h))/h*sat(uFogD*26.);
  }
  return vec3(1.,.5,.17)*g;
}
vec3 flashLit(vec3 p,vec3 n){
  vec3 c=vec3(0.);
  for(int i=0;i<${N_FLASH};i++) if(uFlash[i].w>.0005){vec3 v=uFlash[i].xyz-p;float d2=dot(v,v);c+=vec3(1.,.52,.22)*uFlash[i].w*9.*(.25+max(dot(n,v)/sqrt(d2),0.))/(1.+d2*.35);}
  return c;
}
vec3 applyFog(vec3 c,vec3 wp){
  vec3 v=wp-cameraPosition; float d=length(v); vec3 rd=v/max(d,1e-4);
  return mix(fogCol(rd),c,fogT(cameraPosition,rd,d))+flashGlow(cameraPosition,rd,d);
}
// 簡易環境光
vec3 envCol(vec3 d,float r){
  vec3 c=mix(uHor,uSkyCol,smoothstep(0.,.75,d.y));
  c=mix(c,uGndCol*.55,smoothstep(.05+r*.35,-.2-r*.4,d.y));
  float s=max(dot(d,uSunDir),0.);
  return c+uSunCol*(pow(s,mix(260.,6.,r))*mix(5.,.35,r));
}
vec3 hemi(vec3 n){return mix(uGndCol,uSkyCol,n.y*.5+.5);}
//F
// 画面は8bitに平方根で詰める（範囲0..2）。縞はディザで消す
vec3 enc(vec3 c){return sqrt(sat(c*.5))+(hash12(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.;}
`;
/** 頂点シェーダー用（gl_FragCoord を使う関数を除く） */
export const COMMON_V = COMMON.slice(0, COMMON.indexOf('//F'));

/** 地面の高さ（CPU 側 World.h と同じ式） */
export const HEIGHT = /* glsl */ `
uniform highp sampler2D uHN,uHF;
float hTex(highp sampler2D t,vec2 p,float n){
  p=clamp(p*n-.5,vec2(0.),vec2(n-1.001)); ivec2 i=ivec2(p); vec2 f=fract(p);
  float a=texelFetch(t,i,0).r,b=texelFetch(t,i+ivec2(1,0),0).r,c=texelFetch(t,i+ivec2(0,1),0).r,d=texelFetch(t,i+ivec2(1,1),0).r;
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float hAt(vec2 p){
  vec2 q=abs(p); float e=max(q.x,q.y);
  if(e<740.) return hTex(uHN,p/1638.4+.5,1024.);
  float f=hTex(uHF,p/8000.+.5,512.);
  if(e>815.) return f;
  return mix(hTex(uHN,p/1638.4+.5,1024.),f,smoothstep(740.,815.,e));
}
`;
export const sm = (o: THREE.ShaderMaterialParameters): THREE.ShaderMaterial => new THREE.ShaderMaterial(o);

/** scene.fog を共有ユニフォームへ写す */
export function syncFog(fog: THREE.FogExp2): void {
  U.uFogD.value = fog.density;
  U.uFogC.value.set(fog.color.r, fog.color.g, fog.color.b);
}
/** 灯りの差し込み口。強いものから順に使う */
export function setFlash(i: number, x: number, y: number, z: number, w: number): void {
  U.uFlash.value[i]!.set(x, y, z, w);
}
