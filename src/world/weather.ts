// 小雨：カメラの周りに敷き詰めた雨粒を頂点シェーダーだけで降らせる
import * as THREE from 'three';
import { uni, COMMON, COMMON_V, sm } from '../render/glsl';
import { rng } from '../core/math';

export function buildRain(scene: THREE.Scene, count: number): THREE.InstancedMesh {
  const g = new THREE.PlaneGeometry(1, 1),
    r = rng(22),
    s = new Float32Array(count * 4);
  for (let i = 0; i < s.length; i++) s[i] = r();
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  const m = sm({
    uniforms: uni(),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader:
      COMMON_V +
      `
attribute vec4 aS; varying vec2 vU; varying float vA;
void main(){
  vec3 L=vec3(22.,13.,22.); float sp=9.5+aS.w*3.; vec3 w=vec3(1.6,-sp,.7); vec3 p=aS.xyz*L+w*uTime; p=mod(p-cameraPosition,L)-L*.5+cameraPosition;
  vec3 v=normalize(w),t=normalize(p-cameraPosition),s=normalize(cross(v,t)); float d=distance(p,cameraPosition);
  p+=v*position.y*(.34+aS.w*.22)+s*position.x*.0055*(1.+d*.09); vU=uv; vA=uRain*smoothstep(11.,5.,d)*smoothstep(.6,2.,d)*.3; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
    fragmentShader:
      COMMON +
      'varying vec2 vU; varying float vA; void main(){float a=vA*smoothstep(0.,.3,vU.y)*smoothstep(1.,.7,vU.y); gl_FragColor=vec4(enc(uHor*.9+uSkyCol*.35),a);}'
  });
  const me = new THREE.InstancedMesh(g, m, count);
  me.frustumCulled = false;
  me.renderOrder = 80;
  me.name = 'rain';
  scene.add(me);
  return me;
}
