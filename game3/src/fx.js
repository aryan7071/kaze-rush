// Particles: falling leaves and petals, wheel dust, grind sparks, puddle spray. Simulated on the CPU, drawn as one instanced mesh.
import * as THREE from 'three';
import { rng } from './util.js';

const NP = 1800, LEAF = 0, DUST = 1, SPARK = 2, DROP = 3, MIST = 4;
export const KIND = { LEAF, DUST, SPARK, DROP, MIST };
const VSH = /* glsl */`
attribute vec4 aPos;attribute vec4 aVel;attribute vec4 aCol;attribute float aRot;uniform vec3 uCamVel;
varying vec2 vQ;varying vec4 vCol;varying float vKind;varying float vRot;
void main(){vRot=aRot;
  vec4 mv=viewMatrix*vec4(aPos.xyz,1.);vec3 vv=mat3(viewMatrix)*(aVel.xyz-uCamVel);vec2 q=position.xy;float kind=aVel.w;vec2 off;
  if(kind>1.5&&kind<3.5){vec2 d=normalize(vv.xy+1e-5);float len=aPos.w+(kind<2.5?min(length(vv.xy)*.030,.14):min(length(vv.xy)*.006,.035));   // sparks and drops stretch along their motion
    off=d*q.y*len+vec2(-d.y,d.x)*q.x*aPos.w;}
  else{float c=cos(aRot),s=sin(aRot);vec2 qq=q;if(kind<.5)qq.x*=.25+.75*abs(sin(aRot*2.3));off=mat2(c,-s,s,c)*qq*aPos.w;}
  mv.xy+=off;gl_Position=projectionMatrix*mv;vQ=q*2.;vCol=aCol;vKind=kind;}`;
const FSH = /* glsl */`
varying vec2 vQ;varying vec4 vCol;varying float vKind;varying float vRot;
void main(){float r=length(vQ);float a;vec3 c=vCol.rgb;float add=0.;
  if(vKind<.5){a=smoothstep(1.,.8,length(vQ*vec2(1.6,1.)));c*=.75+.25*vQ.y;}
  else if(vKind<1.5||vKind>3.5){a=pow(max(1.-r,0.),1.6);}
  else if(vKind<2.5){a=(1.-abs(vQ.x))*(1.-vQ.y*vQ.y);add=1.;a*=a;}
  else{a=smoothstep(1.,.45,r);c*=.65+2.6*smoothstep(.72,1.,sin(vRot*5.));}                   // water beads: round, and they glint as they tumble
  a*=vCol.a;if(a<.004)discard;
  gl_FragColor=vec4(c*a,a*(1.-add));}`;

export function makeFx(scene) {
  const base = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.setAttribute('position', base.attributes.position);
  const aPos = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), aVel = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4);
  const aCol = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), aRot = new THREE.InstancedBufferAttribute(new Float32Array(NP), 1);
  for (const a of [aPos, aVel, aCol, aRot]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPos', aPos); geo.setAttribute('aVel', aVel); geo.setAttribute('aCol', aCol); geo.setAttribute('aRot', aRot);
  const camVel = new THREE.Vector3();
  const mat = new THREE.ShaderMaterial({ uniforms: { uCamVel: { value: camVel } }, vertexShader: VSH, fragmentShader: FSH, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10; scene.add(mesh);
  const parts = [], rnd = rng(99); let next = 0;
  for (let i = 0; i < NP; i++) parts.push({ life: 0 });
  // o: kind, p [x,y,z], v [x,y,z], size, life, col [r,g,b] (linear, may exceed 1), alpha, grav, drag, grow, floor (bounce height)
  function emit(o) {
    let p = null;
    for (let k = 0; k < NP; k++) { const c = parts[(next + k) % NP]; if (c.life <= 0) { p = c; next = (next + k + 1) % NP; break; } }
    if (!p) { p = parts[next]; next = (next + 1) % NP; }
    p.kind = o.kind; p.x = o.p[0]; p.y = o.p[1]; p.z = o.p[2]; p.vx = o.v[0]; p.vy = o.v[1]; p.vz = o.v[2]; p.size = o.size; p.life = p.max = o.life;
    p.col = o.col; p.alpha = o.alpha === undefined ? 1 : o.alpha; p.grav = o.grav === undefined ? 9.8 : o.grav; p.drag = o.drag || 0; p.grow = o.grow || 0;
    p.rot = rnd() * 6.283; p.spin = (rnd() - 0.5) * 6; p.amb = !!o.amb;
    return p;
  }
  function update(dt, time, groundAt) {
    let n = 0; const P = aPos.array, Vl = aVel.array, C = aCol.array, R = aRot.array;
    for (const p of parts) {
      if (p.life <= 0) continue;
      p.life -= dt; if (p.life <= 0) continue;
      p.vy -= p.grav * dt; const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d;
      if (p.kind === LEAF) { p.vx += Math.sin(time * 1.7 + p.rot) * 1.2 * dt; p.vz += Math.cos(time * 1.3 + p.rot * 2) * 1.2 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt; p.size += p.grow * dt;
      if ((p.kind === DROP || p.kind === SPARK || p.kind === LEAF) && p.vy < 0) {
        const g = groundAt(p.x, p.z);
        if (p.y < g + 0.02) { if (p.kind === SPARK) { p.y = g + 0.02; p.vy *= -0.4; } else if (p.kind === LEAF) { p.y = g + 0.02; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; p.spin = 0; } else { p.life = 0; continue; } }
      }
      const t = p.life / p.max, fade = p.kind === LEAF ? Math.min(1, t * 6) * Math.min(1, (1 - t) * 8) : p.kind === DUST || p.kind === MIST ? t * Math.min(1, (1 - t) * 10) : Math.min(1, t * 3);
      P[n * 4] = p.x; P[n * 4 + 1] = p.y; P[n * 4 + 2] = p.z; P[n * 4 + 3] = p.size;
      Vl[n * 4] = p.vx; Vl[n * 4 + 1] = p.vy; Vl[n * 4 + 2] = p.vz; Vl[n * 4 + 3] = p.kind;
      C[n * 4] = p.col[0]; C[n * 4 + 1] = p.col[1]; C[n * 4 + 2] = p.col[2]; C[n * 4 + 3] = p.alpha * fade; R[n] = p.rot; n++;
    }
    geo.instanceCount = n; aPos.needsUpdate = aVel.needsUpdate = aCol.needsUpdate = aRot.needsUpdate = true;
  }
  const count = amb => parts.reduce((s, p) => s + (p.life > 0 && p.amb === amb ? 1 : 0), 0);
  return { emit, update, mesh, rnd, count, camVel };
}
