// Things standing in the road: cars (modelled in car.js), striped barriers and traffic cones. Where they are is decided by the
// world (chunk.obs); this draws the ones still standing, and the ones that have just been sent flying.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_STYLES, buildCar, buildParts } from './car.js';
import * as W from './world.js';

const CAP = 64;
export const CAR_TINTS = [[0.30, 0.62, 0.86], [0.92, 0.36, 0.30], [0.96, 0.92, 0.80], [0.36, 0.72, 0.56], [0.98, 0.80, 0.30], [0.90, 0.90, 0.94], [0.52, 0.46, 0.80], [0.98, 0.62, 0.72]];
const paint = (g, col) => {
  g = g.toNonIndexed(); const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = Math.pow(col[0], 2.2); c[i * 3 + 1] = Math.pow(col[1], 2.2); c[i * 3 + 2] = Math.pow(col[2], 2.2); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g;
};
const bx = (sx, sy, sz, x, y, z, col) => paint(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), col);

export function makeObst(scene) {
  const TRIM = [0.16, 0.16, 0.18];
  // a road-works barrier: a striped board on two A-frames, an amber lamp on top
  const stripes = []; for (let i = 0; i < 8; i++) stripes.push(bx(0.29, 0.24, 0.05, -1.015 + i * 0.29, 0.74, 0, i % 2 ? [0.96, 0.96, 0.94] : [0.95, 0.30, 0.10]));
  const barBody = mergeGeometries([...stripes, bx(2.3, 0.10, 0.04, 0, 0.42, 0, [0.9, 0.9, 0.88]),
    ...[-0.95, 0.95].flatMap(x => [paint(new THREE.BoxGeometry(0.07, 0.98, 0.07).rotateX(0.32).translate(x, 0.46, 0.16), TRIM), paint(new THREE.BoxGeometry(0.07, 0.98, 0.07).rotateX(-0.32).translate(x, 0.46, -0.16), TRIM)])]);
  const barLights = mergeGeometries([paint(new THREE.SphereGeometry(0.075, 8, 6).translate(-0.95, 0.95, 0), [2.8, 1.5, 0.3]), paint(new THREE.SphereGeometry(0.075, 8, 6).translate(0.95, 0.95, 0), [2.8, 1.5, 0.3])]);
  // a traffic cone
  const coneBody = mergeGeometries([paint(new THREE.CylinderGeometry(0.035, 0.15, 0.56, 12).translate(0, 0.30, 0), [0.98, 0.36, 0.08]), paint(new THREE.CylinderGeometry(0.085, 0.118, 0.14, 12).translate(0, 0.36, 0).scale(1.03, 1, 1.03), [0.97, 0.97, 0.95]), bx(0.36, 0.04, 0.36, 0, 0.02, 0, [0.9, 0.3, 0.08])]);
  // car paint: a clear coat over colour, so the sky shows in it; glass and chrome; matte rubber and plastic; lamps
  const body = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12, clearcoat: 0.9, clearcoatRoughness: 0.14 }), shine = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.92, envMapIntensity: 1.8 }),
    matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 }), unlit = new THREE.MeshBasicMaterial({ vertexColors: true });
  const mk = (geo, mat, tint) => { const m = new THREE.InstancedMesh(geo, mat, CAP); if (tint) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3); m.count = 0; m.frustumCulled = false; m.castShadow = mat !== unlit; m.receiveShadow = mat !== unlit; scene.add(m); return m; };
  // What can be drawn, by name: each a list of instanced meshes that share one transform, and how many are in use this frame.
  const set = { bar: [mk(barBody, matte), mk(barLights, unlit)], cone: [mk(coneBody, matte)] }, n = { bar: 0, cone: 0 };
  CAR_STYLES.forEach((st, i) => { const g = buildCar(st); set['car' + i] = [mk(g.paint, body, true), mk(g.gloss, shine), mk(g.trim, matte), mk(g.lamps, unlit)]; n['car' + i] = 0; });
  { const g = buildParts(); set.wheel = [mk(g.wheel, matte)]; set.panel = [mk(g.panel, body, true)]; n.wheel = 0; n.panel = 0; }
  const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), QS = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(1, 1, 1), E = new THREE.Euler(), AX = new THREE.Vector3(), COL = new THREE.Color();
  const flying = [];
  const carName = o => 'car' + ((o.style || 0) % CAR_STYLES.length);
  const put = (name, tint) => {
    const i = n[name]; if (i === undefined || i >= CAP) return; M4.compose(P3, QT, S3); for (const m of set[name]) m.setMatrixAt(i, M4);
    if (set[name][0].instanceColor) { const c = CAR_TINTS[tint % CAR_TINTS.length]; set[name][0].setColorAt(i, COL.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace)); }
    n[name] = i + 1;
  };
  // Knocked away: thrown along (vx, vy, vz), tumbling, sliding to a stop, then gone. A car sheds wheels and panels.
  function fling(o, vx, vy, vz) {
    const x = W.laneX(o.off, o.z), y = W.ground(x, o.z), car = o.type === 'car';
    flying.push({ name: car ? carName(o) : o.type, life: car ? 2.2 : 1.4, tint: o.tint, x, y, z: o.z, vx, vy, vz, t: 0, yaw: Math.atan(W.roadDX(o.z)) + o.turn, spin: (Math.random() - 0.5) * (car ? 7 : 16), roll: 0, vr: car ? (Math.random() - 0.5) * 5 : (Math.random() - 0.5) * 22 });
    if (car) for (let i = 0; i < 5; i++) { const a = Math.random() * 6.283, sp = 3 + Math.random() * 5;
      flying.push({ name: i < 2 ? 'wheel' : 'panel', life: 1.6 + Math.random() * 0.8, tint: o.tint, x: x + Math.cos(a) * 0.5, y: y + 0.5 + Math.random() * 0.5, z: o.z + Math.sin(a) * 0.5, vx: vx * 0.7 + Math.cos(a) * sp, vy: 4 + Math.random() * 5, vz: vz * 0.7 + Math.sin(a) * sp, t: 0, yaw: a, spin: (Math.random() - 0.5) * 20, roll: 0, vr: (Math.random() - 0.5) * 24 }); }
  }
  function update(dt, time, pl) {
    for (const k in n) n[k] = 0; S3.set(1, 1, 1); W.stepTraffic(dt, pl.z);
    W.eachObst(pl.z, 1, 5, o => {
      if (!o.alive) return; const x = W.laneX(o.off, o.z), sl = W.roadY(o.z + 0.5) - W.roadY(o.z - 0.5);
      P3.set(x, W.ground(x, o.z), o.z); QT.setFromEuler(E.set(-Math.atan(sl), Math.atan(W.roadDX(o.z)) + o.turn + (o.sway || 0), 0, 'YXZ')); put(o.type === 'car' ? carName(o) : o.type, o.tint);
    });
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i], life = f.life; f.t += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.vy -= 14 * dt; f.yaw += f.spin * dt; f.roll += f.vr * dt;
      const gy = W.h(f.x, f.z); if (f.y < gy) { f.y = gy; f.vy = f.vy < -3 ? -f.vy * 0.3 : 0; const k = Math.exp(-dt * 3); f.vx *= k; f.vz *= k; f.spin *= k; f.vr *= Math.exp(-dt * 5); }
      if (f.t > life) { flying.splice(i, 1); continue; }
      const s = f.t > life - 0.3 ? Math.max(0.01, (life - f.t) / 0.3) : 1;
      P3.set(f.x, f.y + 0.05, f.z); QT.setFromEuler(E.set(0, f.yaw, 0)); QS.setFromAxisAngle(AX.set(0, 0, 1), f.roll); QT.multiply(QS); S3.set(s, s, s); put(f.name, f.tint); S3.set(1, 1, 1);
    }
    for (const t in set) for (const m of set[t]) { m.count = n[t]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  return { update, fling };
}
