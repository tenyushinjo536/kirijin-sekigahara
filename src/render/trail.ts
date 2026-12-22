// 斬撃の光の帯と、焼き込んだ陰りの復元（武者と自分の腕で共用）
import * as THREE from 'three';
import { uni, COMMON, sm } from './glsl';

export const decodeAO = (s: string): Uint8Array => {
  const b = atob(s),
    o = new Uint8Array(b.length);
  for (let i = 0; i < o.length; i++) o[i] = b.charCodeAt(i);
  return o;
};
/** 斬撃の光の帯 */
export function trailMaterial(view: boolean, col = new THREE.Vector3(1.05, 1.15, 1.3)): THREE.ShaderMaterial {
  return sm({
    uniforms: uni({ uProj: { value: new THREE.Matrix4() }, uCol: { value: col }, uAmp: { value: 1 } }),
    transparent: true,
    depthWrite: false,
    depthTest: !view,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    defines: view ? { VIEW: 1 } : {},
    vertexShader: `attribute vec2 aA; uniform mat4 uProj; varying vec2 vA; varying vec3 vP; void main(){vA=aA; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz;
#ifdef VIEW
  gl_Position=uProj*viewMatrix*w; gl_Position.z=-gl_Position.w*.93;
#else
  gl_Position=projectionMatrix*viewMatrix*w;
#endif
}`,
    fragmentShader:
      COMMON +
      `uniform vec3 uCol; uniform float uAmp; varying vec2 vA; varying vec3 vP;
void main(){ float n=texture2D(uNoise,vec2(vA.y*.55,vA.x*.045)).g,n2=texture2D(uNoise,vec2(vA.y*1.7,vA.x*.09+.4)).g; float e=vA.y*vA.y*smoothstep(1.,.965,vA.y),k=smoothstep(0.,.95,vA.x); float a=k*k*(e*(.05+smoothstep(.42,.78,n*.6+n2*.4)*.42)+smoothstep(.86,.975,vA.y)*smoothstep(1.,.978,vA.y)*.62); vec3 rd=normalize(vP-cameraPosition);
#ifndef VIEW
  a*=sqrt(fogT(cameraPosition,rd,distance(vP,cameraPosition)));
#endif
  gl_FragColor=vec4(uCol*a*uAmp*.85,1.); }`
  });
}
