// Foes: mischievous little wind spirits hovering beside your lane: a soft round body with a wavy hem, cat ears,
// big eyes and cross brows. Where they are is decided by the world (chunk.foes); this draws the ones still up,
// and the ones that have just been kicked away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';

const CAP = 72;
export const FOE_COLORS = [[0.50, 0.95, 0.78], [0.78, 0.66, 1.0], [1.0, 0.70, 0.58], [0.52, 0.80, 1.0], [1.0, 0.90, 0.50]];   // mint, lilac, peach, sky, lemon
export const foeColor = f => FOE_COLORS[Math.floor(f.ph * 7.3) % FOE_COLORS.length];
const paint = (g, col) => {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = Math.pow(col[0], 2.2); c[i * 3 + 1] = Math.pow(col[1], 2.2); c[i * 3 + 2] = Math.pow(col[2], 2.2); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
};
const flat = g => g.toNonIndexed();

export function makeFoes(scene) {
  // body: a lathe profile (radius, height), round on top, flaring into a hem that is then waved
  const prof = [[0, 0.37], [0.10, 0.36], [0.20, 0.32], [0.275, 0.24], [0.31, 0.12], [0.315, 0.0], [0.30, -0.12], [0.30, -0.22], [0.335, -0.30], [0.27, -0.27], [0.12, -0.20], [0, -0.18]];
  const lathe = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 28);
  { const p = lathe.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = Math.max(0, Math.min(1, (-0.10 - y) / 0.2)), s = 1 + 0.13 * k * Math.sin(a * 6); p.setXYZ(i, x * s, y + 0.035 * k * Math.sin(a * 6 + 1.6), z * s); }
    lathe.computeVertexNormals(); }
  const white = [1, 1, 1];
  const ear = sx => new THREE.ConeGeometry(0.085, 0.17, 10).rotateZ(-sx * 0.42).translate(sx * 0.17, 0.36, 0.0);
  const body = mergeGeometries([paint(flat(lathe), white), paint(flat(ear(1)), white), paint(flat(ear(-1)), white)]);
  // face, unlit so it stays crisp: eyes with a glint, cross brows, blush, a small mouth
  const ink = [0.10, 0.08, 0.22], pink = [1.0, 0.45, 0.60];
  const onFace = (g, x, y, tilt) => { g.rotateZ(tilt || 0); const z = Math.sqrt(Math.max(0.02, 0.315 * 0.315 - x * x)) * 0.985; return g.rotateY(Math.atan2(x, z)).translate(x, y, z); };
  const face = mergeGeometries([
    paint(flat(onFace(new THREE.SphereGeometry(0.058, 14, 10).scale(1, 1.35, 0.28), 0.115, 0.10)), ink),
    paint(flat(onFace(new THREE.SphereGeometry(0.058, 14, 10).scale(1, 1.35, 0.28), -0.115, 0.10)), ink),
    paint(flat(onFace(new THREE.SphereGeometry(0.02, 8, 6).scale(1, 1, 0.3).translate(0.012, 0.03, 0.016), 0.115, 0.10)), [1.6, 1.6, 1.6]),
    paint(flat(onFace(new THREE.SphereGeometry(0.02, 8, 6).scale(1, 1, 0.3).translate(0.012, 0.03, 0.016), -0.115, 0.10)), [1.6, 1.6, 1.6]),
    paint(flat(onFace(new THREE.BoxGeometry(0.12, 0.026, 0.012), 0.12, 0.215, -0.42)), ink),
    paint(flat(onFace(new THREE.BoxGeometry(0.12, 0.026, 0.012), -0.12, 0.215, 0.42)), ink),
    paint(flat(onFace(new THREE.SphereGeometry(0.036, 10, 6).scale(1.25, 0.7, 0.2), 0.215, 0.005)), pink),
    paint(flat(onFace(new THREE.SphereGeometry(0.036, 10, 6).scale(1.25, 0.7, 0.2), -0.215, 0.005)), pink),
    paint(flat(new THREE.TorusGeometry(0.03, 0.009, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, 0.005, 0.312)), ink),
  ]);
  const bodyM = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x39344a });
  const faceM = new THREE.MeshBasicMaterial({ vertexColors: true });
  const mB = new THREE.InstancedMesh(body, bodyM, CAP), mF = new THREE.InstancedMesh(face, faceM, CAP);
  mB.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
  for (const m of [mB, mF]) { m.count = 0; m.frustumCulled = false; scene.add(m); }
  mB.castShadow = true;
  const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), E = new THREE.Euler(), AX = new THREE.Vector3(), COL = new THREE.Color();
  const flying = [], bursts = [];

  // A kicked foe: thrown away from the rider, tumbling, then gone in a puff. col: its body colour.
  function kick(x, y, z, vx, vy, vz, col) { flying.push({ x, y, z, vx, vy, vz, t: 0, col: col || FOE_COLORS[0], ax: [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5] }); }
  function update(dt, time, pl) {
    let n = 0;
    const set = c => { M4.compose(P3, QT, S3); mB.setMatrixAt(n, M4); mF.setMatrixAt(n, M4); mB.setColorAt(n, COL.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace)); n++; };
    W.eachFoe(pl.z, 1, 4, f => {
      if (n >= CAP) return;
      const x = W.laneX(f.off, f.z), near = Math.max(0, 1 - Math.hypot(pl.x - x, pl.z - f.z) / 12), br = Math.sin(time * 3.1 + f.ph);
      P3.set(x, W.ground(x, f.z) + f.hov + 0.09 * Math.sin(time * 2.1 + f.ph), f.z);
      QT.setFromEuler(E.set(0.12 * Math.sin(time * 1.7 + f.ph) - 0.12 * near, Math.atan2(pl.x - x, pl.z - f.z), 0.14 * Math.sin(time * 2.6 + f.ph * 2), 'YXZ'));   // always looking at you
      const sq = 0.05 * br + 0.10 * near * Math.sin(time * 15 + f.ph);                           // breathing; shivering when you get close
      S3.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5); set(foeColor(f));
    });
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]; f.t += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.vy -= 9 * dt;
      if (f.t > 0.5 || f.y < W.h(f.x, f.z) + 0.2) { bursts.push([f.x, f.y, f.z, f.col]); flying.splice(i, 1); continue; }
      if (n >= CAP) continue;
      P3.set(f.x, f.y, f.z); QT.setFromAxisAngle(AX.set(f.ax[0], f.ax[1], f.ax[2]).normalize(), f.t * 24); const s = 1 - f.t * 0.5; S3.set(s * 1.25, s * 0.7, s * 1.25); set(f.col);
    }
    mB.count = mF.count = n; mB.instanceMatrix.needsUpdate = mF.instanceMatrix.needsUpdate = true; mB.instanceColor.needsUpdate = true;
  }
  return { update, kick, bursts };
}
