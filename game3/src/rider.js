// The skateboard and the rider.
// The rider is a VRM avatar posed every frame from the physics state: no canned clips. Feet are pinned to the deck and the
// legs and arms are solved backwards from where the feet and hands must be (two-bone IK), so the body always fits the board.
// Everything is worked out in the rider frame: origin on the ground under the board, +Z to the nose, +X to the heel side
// (the rider's back; regular stance, left foot forward, chest facing -X), +Y up.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, VRMSpringBoneCollider, VRMSpringBoneColliderShapeCapsule, VRMSpringBoneColliderShapeSphere } from '@pixiv/three-vrm';
import { V, Q, clamp, ss, lerp, showSteer, spr, rng } from './util.js';
import * as G from './geo.js';

export const DECK = 0.094;                       // height of the deck's top face above the ground
const dirY = a => [Math.sin(a), 0, Math.cos(a)];
const add3 = (...v) => v.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
const bump = (u, a, b) => ss(a, (a + b) / 2, u) * (1 - ss((a + b) / 2, b, u));      // 0 -> 1 -> 0 between a and b

// Deck designs: the two colours the underside fades between, the grip tape, the wheels, the trucks.
export const BOARDS = [
  { name: 'Sunset', a: [0.98, 0.30, 0.50], b: [1.0, 0.74, 0.18], grip: [0.075, 0.075, 0.085], wheel: 0xf1ead8, truck: 0xb9bec6 },
  { name: 'Ocean', a: [0.10, 0.75, 0.95], b: [0.12, 0.22, 0.70], grip: [0.07, 0.08, 0.10], wheel: 0xe8f6ff, truck: 0xb9bec6 },
  { name: 'Mint', a: [0.55, 0.95, 0.78], b: [0.96, 0.98, 0.92], grip: [0.10, 0.11, 0.11], wheel: 0x66e0b8, truck: 0xd8dde2 },
  { name: 'Blaze', a: [0.95, 0.14, 0.10], b: [1.0, 0.55, 0.05], grip: [0.05, 0.05, 0.05], wheel: 0xff4a2a, truck: 0x2a2c30 },
  { name: 'Midnight', a: [0.42, 0.20, 0.85], b: [0.06, 0.05, 0.16], grip: [0.04, 0.04, 0.06], wheel: 0x7dfcff, truck: 0x6f6a8a },
  { name: 'Blossom', a: [1.0, 0.96, 0.97], b: [1.0, 0.58, 0.76], grip: [0.16, 0.12, 0.14], wheel: 0xff9cc4, truck: 0xe6d6dc },
  { name: 'Volt', a: [0.72, 0.98, 0.12], b: [0.98, 0.92, 0.10], grip: [0.06, 0.07, 0.05], wheel: 0x1c1d20, truck: 0x9aa0a6 },
  { name: 'Gold', a: [0.98, 0.80, 0.25], b: [0.60, 0.42, 0.08], grip: [0.05, 0.05, 0.05], wheel: 0x1c1d20, truck: 0xd9b24a },
];
export function makeBoard(design) {
  const BD = BOARDS[(design | 0) % BOARDS.length] || BOARDS[0];
  const grp = new THREE.Group(), g = G.make(), NZ = 30, NX = 6, LH = 0.405, WH = 0.103, TH = 0.011;
  const half = z => { const a = Math.abs(z); return a < 0.30 ? WH : WH * Math.sqrt(Math.max(0, 1 - Math.pow((a - 0.30) / 0.105, 2))); };
  const kick = z => { const a = Math.abs(z) - 0.25; return a > 0 ? a * a * 1.8 : 0; };
  const pt = (i, j, top) => { const z = -LH + 2 * LH * i / NZ, w = Math.max(half(z), 0.003), u = j / NX * 2 - 1; return [u * w, DECK - (top ? 0 : TH) + kick(z) + 0.006 * u * u, z]; };
  const grip = BD.grip, wood = [0.80, 0.63, 0.42];
  for (let i = 0; i < NZ; i++) {
    const t = i / NZ, under = V.lerp(BD.a, BD.b, t);
    for (let j = 0; j < NX; j++) {
      G.quad(g, pt(i, j, 1), pt(i + 1, j, 1), pt(i + 1, j + 1, 1), pt(i, j + 1, 1), grip);
      G.quad(g, pt(i, j, 0), pt(i, j + 1, 0), pt(i + 1, j + 1, 0), pt(i + 1, j, 0), under);
    }
    G.quad(g, pt(i, NX, 1), pt(i + 1, NX, 1), pt(i + 1, NX, 0), pt(i, NX, 0), wood);
    G.quad(g, pt(i + 1, 0, 1), pt(i, 0, 1), pt(i, 0, 0), pt(i + 1, 0, 0), wood);
  }
  const deck = new THREE.Mesh(G.finish(g), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }));
  const metal = new THREE.MeshStandardMaterial({ color: BD.truck, roughness: 0.32, metalness: 0.9 });
  const ure = new THREE.MeshStandardMaterial({ color: BD.wheel, roughness: 0.4, metalness: 0 });
  const wheels = [], wgeo = new THREE.CylinderGeometry(0.029, 0.029, 0.036, 18); wgeo.rotateZ(Math.PI / 2);
  grp.add(deck);
  for (const z of [-0.215, 0.215]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.075), metal); base.position.set(0, DECK - TH - 0.008, z); grp.add(base);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.19, 8), metal); axle.rotation.z = Math.PI / 2; axle.position.set(0, 0.03, z); grp.add(axle);
    const hang = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.036, 0.03), metal); hang.position.set(0, 0.050, z); grp.add(hang);
    for (const x of [-0.105, 0.105]) { const w = new THREE.Mesh(wgeo, ure); w.position.set(x, 0.029, z); grp.add(w); wheels.push(w); }
  }
  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: grp, wheels };
}

/* ---------- poses: only the numbers that differ from the cruise stance ---------- */
// k: leg straightness (hip height). Yaw 0 faces the nose, negative turns toward the toe side. Pitch tips forward.
// f?x/f?z/f?yaw: ankle spot on the deck and foot heading. p?: where the knee points. h??: hand offset from its shoulder (out, up, forward).
const CRUISE = { k: 0.88, hipYaw: -1.08, hipPitch: 0.10, chestYaw: -0.80, chestPitch: 0.20, headYaw: -0.14, headPitch: 0.03, hipX: -0.03, hipZ: -0.02,
  fLx: 0.05, fLz: 0.20, fLyaw: -1.00, fRx: 0.05, fRz: -0.25, fRyaw: -1.48, pL: -0.55, pR: -2.0,
  hLs: 0.17, hLu: -0.39, hLf: 0.13, hRs: 0.17, hRu: -0.39, hRf: 0.05, back: 0 };
const EASY = { k: 0.93, chestPitch: 0.08, hipPitch: 0.04, hLs: 0.12, hLu: -0.42, hLf: 0.06, hRs: 0.12, hRu: -0.42, hRf: 0.02, fLz: 0.17, fRz: -0.20 };   // rolling slowly: tall and loose
const FAST = { k: 0.78, chestPitch: 0.34, hipPitch: 0.20, hLs: 0.22, hLu: -0.33, hLf: 0.18, hRs: 0.22, hRu: -0.34, hRf: 0.02, fRz: -0.27 };                // at speed: low and ready
const CROUCH = { k: 0.50, hipPitch: 0.40, chestPitch: 0.86, hipX: 0.07, headPitch: 0.10, fLz: 0.15, fRz: -0.33, hLs: 0.14, hLu: -0.38, hLf: 0.26, hRs: 0.14, hRu: -0.38, hRf: 0.22 };
const TUCK = { k: 0.43, hipYaw: -0.66, hipPitch: 0.62, chestYaw: -0.40, chestPitch: 1.16, headYaw: -0.04, headPitch: -0.10, hipX: 0.03, hipZ: -0.07,
  fLyaw: -0.60, fRyaw: -1.00, fLz: 0.21, fRz: -0.22, pL: -0.35, pR: -0.75, back: 1 };
const GRIND = { k: 0.62, chestPitch: 0.50, hipPitch: 0.25, hLs: 0.36, hLu: -0.24, hLf: 0.10, hRs: 0.36, hRu: -0.24, hRf: 0.04 };
const PUSH = { hipYaw: -0.24, hipPitch: 0.14, chestYaw: -0.10, chestPitch: 0.30, headYaw: 0, hipX: -0.05, hipZ: 0.10, fLx: 0.0, fLz: 0.15, fLyaw: -0.16, pL: -0.10,
  hLs: 0.11, hLu: -0.41, hRs: 0.11, hRu: -0.41 };
const AIR = { hipPitch: 0.30, headPitch: 0.10, hipX: 0.0 };
const SLIDE = { k: 0.66, chestPitch: 0.12, hipPitch: 0.0, hLs: 0.34, hLu: -0.20, hLf: 0.14, hRs: 0.34, hRu: -0.22, hRf: 0.0 };
const mixP = (a, b, w) => { if (w <= 0) return; for (const key in b) a[key] += (b[key] - a[key]) * w; };

/* ---------- gestures: idle actions while cruising, and show-off moves after a trick ---------- */
// body(u, t): numbers added to the pose (u = 0..1 through the gesture). hands(u, t, c): hand targets; c holds body landmarks:
// sL/sR shoulders, head, hips, f/o chest forward and left, hf/ho the same for the hips, hdF/hdO for the head, nose = down the board.
// curl: finger curl per hand [left, right], a number or a function of the finger name. smile: 0..1.
const elbowsDown = c => ({ pL: add3(V.sc(c.o, 0.7), [0, -0.8, 0], V.sc(c.f, 0.1)), pR: add3(V.sc(c.o, -0.7), [0, -0.8, 0], V.sc(c.f, 0.1)) });
const onHip = (c, side) => add3(c.hips, V.sc(c.ho, 0.15 * side), V.sc(c.hf, 0.07), [0, 0.01, 0]);
const GEST = {
  pockets: { dur: 6, idle: true, body: () => ({ k: 0.03, chestPitch: -0.10 }), hands: (u, t, c) => ({ hL: onHip(c, 1), hR: onHip(c, -1) }), curl: [0.9, 0.9] },
  crossed: { dur: 6, idle: true, body: () => ({ k: 0.03, chestPitch: -0.13, headPitch: -0.04 }), curl: [0.6, 0.6],
    hands: (u, t, c) => { const m = add3(V.lerp(c.sL, c.sR, 0.5), [0, -0.17, 0], V.sc(c.f, 0.15)); return Object.assign({ hL: add3(m, V.sc(c.o, -0.07)), hR: add3(m, V.sc(c.o, 0.09), [0, -0.035, 0]) }, elbowsDown(c)); } },
  behindHead: { dur: 5, idle: true, body: () => ({ k: 0.04, chestPitch: -0.22, headPitch: -0.12 }), curl: [0.5, 0.5],
    hands: (u, t, c) => { const h = add3(c.head, V.sc(c.hdF, -0.10), [0, 0.02, 0]);
      return { hL: add3(h, V.sc(c.hdO, 0.06)), hR: add3(h, V.sc(c.hdO, -0.06)), pL: add3(V.sc(c.o, 1), [0, 0.1, 0], V.sc(c.f, -0.15)), pR: add3(V.sc(c.o, -1), [0, 0.1, 0], V.sc(c.f, -0.15)) }; } },
  backStretch: { dur: 3.4, idle: true, body: u => ({ k: 0.05, chestPitch: -0.26 * bump(u, 0.1, 0.9), headPitch: -0.28 * bump(u, 0.15, 0.85) }), curl: [0.9, 0.9],
    hands: (u, t, c) => { const b = add3(c.hips, V.sc(c.hf, -0.17), [0, 0.10, 0]); return { hL: add3(b, V.sc(c.ho, 0.04)), hR: add3(b, V.sc(c.ho, -0.04)), pL: add3(V.sc(c.o, 1), V.sc(c.f, -0.6)), pR: add3(V.sc(c.o, -1), V.sc(c.f, -0.6)) }; } },
  look: { dur: 3.6, idle: true, body: u => ({ headYaw: 0.95 * Math.sin(u * 6.283) * bump(u, 0, 1), headPitch: -0.06, chestYaw: 0.2 * Math.sin(u * 6.283) }) },
  hair: { dur: 1.9, idle: true, body: u => ({ headRoll: -0.14 * bump(u, 0.1, 0.9), headYaw: -0.12 * bump(u, 0.1, 0.9) }), curl: [0.42, 0.25],
    hands: (u, t, c) => ({ hR: add3(c.head, V.sc(c.hdO, -0.105), V.sc(c.hdF, 0.04 - 0.09 * ss(0.35, 0.75, u)), [0, 0.03 - 0.05 * ss(0.35, 0.75, u), 0]), pR: add3(V.sc(c.o, -0.8), [0, -0.6, 0], V.sc(c.f, 0.3)) }) },
  // after tricks
  flip: { dur: 1.5, smile: 0.7, body: u => ({ headRoll: 0.20 * bump(u, 0.25, 0.8), headYaw: 0.45 * bump(u, 0.3, 0.9), headPitch: -0.14 * bump(u, 0.3, 0.9), chestPitch: -0.12 }), curl: [0.42, 0.15],
    hands: (u, t, c) => { const p = ss(0.32, 0.62, u); return { hR: add3(c.head, V.sc(c.hdO, -0.10 - 0.20 * p), V.sc(c.hdF, 0.03 - 0.14 * p), [0, 0.03 - 0.07 * p, 0]), pR: add3(V.sc(c.o, -0.8), [0, -0.6, 0], V.sc(c.f, 0.2)) }; } },
  point: { dur: 1.5, smile: 0.6, body: u => ({ chestYaw: 0.30 * bump(u, 0, 1), headYaw: 0.12, chestPitch: -0.06 }), curl: [n => n === 'Index' ? 0.03 : 1.0, 0.9],
    hands: (u, t, c) => ({ hL: add3(c.sL, V.sc(c.nose, 0.62), [0, -0.03 + 0.04 * bump(u, 0.25, 0.5), 0], V.sc(c.o, -0.05)), hR: onHip(c, -1), pL: add3(V.sc(c.o, 0.4), [0, -0.9, 0]) }) },
  salute: { dur: 1.3, smile: 0.6, body: u => ({ headYaw: 0.15, headRoll: 0.08 * bump(u, 0, 1) }), curl: [n => n === 'Index' || n === 'Middle' ? 0.03 : 1.0, 0.9],
    hands: (u, t, c) => { const p = ss(0.45, 0.72, u); return { hL: add3(c.head, V.sc(c.hdF, 0.10 + 0.22 * p), V.sc(c.hdO, 0.09 + 0.08 * p), [0, 0.06 + 0.03 * p, 0]), hR: onHip(c, -1), pL: add3(V.sc(c.o, 1), [0, -0.5, 0]) }; } },
  brush: { dur: 1.6, smile: 0.4, body: u => ({ headYaw: 0.35 * bump(u, 0.05, 0.95), headPitch: 0.16 * bump(u, 0.05, 0.95), chestPitch: -0.08 }), curl: [0.42, 0.2],
    hands: (u, t, c) => ({ hR: add3(c.sL, V.sc(c.f, 0.09), [0, 0.03, 0], V.sc(c.o, -0.05 + 0.09 * Math.max(0, Math.sin(u * 15)))), pR: add3(V.sc(c.o, -0.5), [0, -0.9, 0], V.sc(c.f, 0.3)) }) },
  sweep: { dur: 2.2, smile: 0.8, body: u => ({ k: 0.04, chestPitch: -0.20, headPitch: -0.12, headYaw: 0.10, chestYaw: 0.12 }), curl: [0.08, 0.9],
    hands: (u, t, c) => { const a = lerp(0.20, -0.85, ss(0.12, 0.88, u)); return { hL: add3(c.sL, V.sc(dirY(a), 0.62), [0, -0.13 + 0.03 * Math.sin(u * 6), 0]), hR: onHip(c, -1), pL: add3(V.sc(c.o, 0.3), [0, -1, 0]) }; } },
};
const IDLES = Object.keys(GEST).filter(n => GEST[n].idle);
export const AURA = Object.keys(GEST).filter(n => !GEST[n].idle);

const CHAIN = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'];
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];

// Skaters wear shorts under a skirt. The sample avatar has none, so paint a pair into its skin textures: every skin
// triangle around the hips is filled with cloth colour. The avatar has a lit and a shaded copy of the skin; both get it.
function addShorts(vrm, hipY) {
  const tris = [], skins = new Set();
  vrm.scene.traverse(m => {
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (!mats.some(x => /Body_00_SKIN/.test(x.name))) return;
    for (const x of mats) if (/Body_00_SKIN/.test(x.name)) skins.add(x);
    const g = m.geometry, p = g.attributes.position, uv = g.attributes.uv, idx = g.index, grp = g.groups.length ? g.groups : [{ start: 0, count: idx.count, materialIndex: 0 }];
    const inside = i => { const y = p.getY(i); return y > hipY - 0.21 && y < hipY + 0.11 && Math.abs(p.getX(i)) < 0.25; };
    for (const gr of grp) {
      if (!/Body_00_SKIN/.test((mats[gr.materialIndex] || mats[0]).name)) continue;
      for (let i = gr.start; i < gr.start + gr.count; i += 3) {
        const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
        if (inside(a) && inside(b) && inside(c)) tris.push([uv.getX(a), uv.getY(a), uv.getX(b), uv.getY(b), uv.getX(c), uv.getY(c)]);
      }
    }
  });
  const done = new Map();
  const paint = tex => {
    if (!tex || !tex.image) return tex;
    if (done.has(tex)) return done.get(tex);
    const img = tex.image, c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); x.fillStyle = x.strokeStyle = '#1d2036'; x.lineWidth = 4; x.lineJoin = 'round';
    for (const t of tris) { x.beginPath(); x.moveTo(t[0] * c.width, t[1] * c.height); x.lineTo(t[2] * c.width, t[3] * c.height); x.lineTo(t[4] * c.width, t[5] * c.height); x.closePath(); x.fill(); x.stroke(); }
    const n = new THREE.CanvasTexture(c); n.flipY = tex.flipY; n.colorSpace = tex.colorSpace; n.wrapS = tex.wrapS; n.wrapT = tex.wrapT; n.anisotropy = 4; n.needsUpdate = true;
    done.set(tex, n); return n;
  };
  for (const m of skins) { m.map = paint(m.map); if (m.shadeMultiplyTexture) m.shadeMultiplyTexture = paint(m.shadeMultiplyTexture); m.needsUpdate = true; }
  return { tris: tris.length, skins: skins.size, textures: done.size };
}

// The avatar file, decoded once and shared by every rider.
// The riders to choose from: VRoid Project sample avatars released under CC0 (see CREDITS.md). id = file name in the chars folder.
export const CHARS = [['shibu', 'Shibu'], ['shino', 'Shino'], ['fumi', 'Fumi'], ['vivi', 'Vivi'], ['vita', 'Vita'], ['ruby', 'Ruby'], ['dark', 'Yami'], ['kai', 'Kai']];
const avatarBufs = {}; let avatarUrl = null;
// On a web server the avatar is fetched as a file; opened straight from disk it comes from assets/avatar.js instead.
export function setAvatarUrl(url) { avatarUrl = url; }
// url (set by setAvatarUrl) is the folder the .vrm files sit in. Without one (a page opened from disk) there is only
// the one avatar packed into assets/avatar.js, and everybody wears it.
function avatarData(ix) {
  const id = avatarUrl ? CHARS[ix][0] : '_packed';
  if (!avatarBufs[id]) {
    const b64 = !avatarUrl && window.KZ_ASSETS && Object.values(window.KZ_ASSETS)[0];
    if (!b64 && !avatarUrl) return Promise.reject(new Error('avatar data missing (assets/avatar.js)'));
    avatarBufs[id] = fetch(b64 ? 'data:application/octet-stream;base64,' + b64 : avatarUrl + id + '.vrm').then(r => { if (!r.ok) throw new Error('avatar file: ' + r.status); return r.arrayBuffer(); });
  }
  return avatarBufs[id];
}
// opt.hair / opt.cloth: [r, g, b] to recolour the hair and tint the clothes, so riders can be told apart.
export async function loadRider(opt = {}) {
  const buf = (await avatarData(Math.max(0, Math.min(CHARS.length - 1, opt.char | 0)))).slice(0);
  const loader = new GLTFLoader(); loader.register(p => new VRMLoaderPlugin(p));
  const gltf = await loader.parseAsync(buf, ''), vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene); VRMUtils.combineSkeletons(gltf.scene); VRMUtils.rotateVRM0(vrm);
  const v0 = vrm.meta && vrm.meta.metaVersion === '0';
  if (vrm.materials) for (const m of vrm.materials) {
    const c = /HAIR/.test(m.name) ? opt.hair : /CLOTH/.test(m.name) ? opt.cloth : null;
    if (c && m.color) { m.color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); if (m.shadeColorFactor) m.shadeColorFactor.setRGB(c[0] * 0.62, c[1] * 0.58, c[2] * 0.72, THREE.SRGBColorSpace); }
  }
  const root = new THREE.Group(); root.add(vrm.scene);
  vrm.scene.traverse(o => { o.frustumCulled = false; if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  root.updateMatrixWorld(true);
  const H = vrm.humanoid, node = {}, rest = {}, tmp = new THREE.Vector3();
  { const hb = H.getNormalizedBoneNode('hips'); hb.getWorldPosition(tmp); var shorts = addShorts(vrm, tmp.y); }
  const names = [...CHAIN];
  for (const s of ['left', 'right']) { names.push(s + 'Shoulder', s + 'UpperArm', s + 'LowerArm', s + 'Hand', s + 'UpperLeg', s + 'LowerLeg', s + 'Foot', s + 'Toes'); }
  for (const n of names) { const b = H.getNormalizedBoneNode(n); if (b) { node[n] = b; b.getWorldPosition(tmp); rest[n] = [tmp.x, tmp.y, tmp.z]; } }
  const fingers = [];
  for (const s of ['left', 'right']) for (const f of FINGERS) for (const seg of f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']) {
    const b = H.getNormalizedBoneNode(s + f + seg); if (b) fingers.push({ b, left: s === 'left', name: f });
  }
  const cq = q => v0 ? [-q[0], q[1], -q[2], q[3]] : q, cv = p => v0 ? [-p[0], p[1], -p[2]] : p;     // rider frame -> the avatar's own frame
  const spineTop = node.upperChest ? 'upperChest' : 'chest';
  const parent = { spine: 'hips', chest: 'spine', upperChest: 'chest', neck: spineTop, head: 'neck' };
  for (const s of ['left', 'right']) Object.assign(parent, { [s + 'Shoulder']: spineTop, [s + 'UpperArm']: s + 'Shoulder', [s + 'LowerArm']: s + 'UpperArm', [s + 'Hand']: s + 'LowerArm',
    [s + 'UpperLeg']: 'hips', [s + 'LowerLeg']: s + 'UpperLeg', [s + 'Foot']: s + 'LowerLeg', [s + 'Toes']: s + 'Foot' });
  const len = (a, b) => V.len(V.sub(rest[a], rest[b]));
  const L1 = len('leftLowerLeg', 'leftUpperLeg'), L2 = len('leftFoot', 'leftLowerLeg'), LEG = L1 + L2, ANK = rest.leftFoot[1];
  const A1 = len('leftLowerArm', 'leftUpperArm'), A2 = len('leftHand', 'leftLowerArm');
  const st = {}, Wq = {}, Wp = {}, rnd = rng(2024);
  const rider = { root, vrm, st, shorts, hips: [0, 1, 0], height: rest.head[1] + 0.12 };

  /* ---------- hair and skirt ---------- */
  // The avatar's spring bones are simulated relative to the rider (so plain speed does not drag them), at a fixed 60 steps a second
  // (so they behave the same at any frame rate), and pushed by a wind made from the rider's real motion plus gusts.
  // The skirt gets extra colliders along the legs and around the hips so it lies over the thighs instead of sinking into them.
  const sm = vrm.springBoneManager, joints = [];
  if (sm) {
    const cap = (bone, y0, y1, r) => { const c = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeCapsule({ offset: new THREE.Vector3(0, y0, 0), tail: new THREE.Vector3(0, y1, 0), radius: r })); H.getRawBoneNode(bone).add(c); return c; };
    const ball = (bone, x, y, z, r) => { const c = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeSphere({ offset: new THREE.Vector3(x, y, z), radius: r })); H.getRawBoneNode(bone).add(c); return c; };
    const group = { colliders: [cap('leftUpperLeg', -0.02, -L1, 0.088), cap('rightUpperLeg', -0.02, -L1, 0.088), cap('leftLowerLeg', 0, -L2 * 0.55, 0.066), cap('rightLowerLeg', 0, -L2 * 0.55, 0.066),
      ball('hips', 0, 0.0, 0, 0.118), ball('hips', 0, -0.09, 0, 0.092)] };
    let i = 0;
    for (const j of sm.joints) {
      const skirt = /Skirt/.test(j.bone.name), bust = /Bust/.test(j.bone.name);
      if (skirt) { j.colliderGroups.push(group); j.settings.hitRadius = 0.034; j.settings.stiffness = 0.75; j.settings.dragForce = 0.22; }
      else if (!bust) { j.settings.stiffness = 0.55; j.settings.dragForce = 0.32; }
      j.center = root; joints.push({ j, skirt, bust, ph: (i++) * 2.399 });
    }
    root.updateMatrixWorld(true); sm.reset();
  }
  const Fv = new THREE.Vector3(), wind = { acc: 0, t: 0, vyPrev: 0, ge: 1 };
  function springs(dt, vel) {
    if (!sm) return;
    wind.acc = Math.min(wind.acc + dt, 0.1);
    while (wind.acc >= 1 / 60) {
      wind.acc -= 1 / 60; wind.t += 1 / 60; const t = wind.t;
      const ay = (vel[1] - wind.vyPrev) * 60; wind.vyPrev = vel[1];
      wind.ge += (clamp(1 + ay / 9.8, 0, 2.6) - wind.ge) * 0.5;                                      // weightless while falling, heavy on landing
      const ax = -vel[0] + 0.9, az = -vel[2] - 0.5, hl = Math.hypot(ax, az), sp = Math.min(hl, 16), dx = ax / hl, dz = az / hl, up = clamp(-vel[1], -4, 6);
      for (const o of joints) {
        const gust = 0.65 + 0.45 * Math.sin(t * 4.3 + o.ph) + 0.25 * Math.sin(t * 9.7 + o.ph * 2.1), flut = Math.sin(t * 13 + o.ph * 3.3) * 0.010 * sp;
        if (o.skirt) Fv.set(dx * sp * 0.013 * gust - dz * flut, -0.60 * Math.max(wind.ge, 0.75), dz * sp * 0.013 * gust + dx * flut);          // the skirt never floats up
        else if (o.bust) Fv.set(0, -0.05 * wind.ge, 0);
        else Fv.set(dx * sp * 0.034 * gust - dz * flut * 1.6, -0.22 * wind.ge + up * 0.03, dz * sp * 0.034 * gust + dx * flut * 1.6);
        const m = Fv.length(); o.j.settings.gravityPower = m; if (m > 1e-5) o.j.settings.gravityDir.copy(Fv).multiplyScalar(1 / m);
      }
      sm.update(1 / 60);
    }
  }

  function ik(A, T, l1, l2, pole) {
    let d = V.sub(T, A), dist = V.len(d); const maxR = (l1 + l2) * 0.998, minR = Math.abs(l1 - l2) + 0.02;
    dist = clamp(dist, minR, maxR); const dir = V.norm(d); T = V.add(A, V.sc(dir, dist));
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    let pp = V.sub(pole, V.sc(dir, V.dot(pole, dir))); if (V.len(pp) < 1e-4) pp = [0, 0, 1]; pp = V.norm(pp);
    return { K: V.add(A, V.add(V.sc(dir, a), V.sc(pp, h))), T, pp, dir };
  }
  const knee = { left: [0, 0, 0], right: [0, 0, 0] };
  function leg(side, ankle, qFoot, pole) {
    const A = V.add(Wp.hips, Q.rot(Wq.hips, V.sub(rest[side + 'UpperLeg'], rest.hips))), s = ik(A, ankle, L1, L2, pole);
    const X = V.norm(V.cross(s.pp, s.dir)), Yu = V.sc(V.norm(V.sub(s.K, A)), -1), Yl = V.sc(V.norm(V.sub(s.T, s.K)), -1);
    Wq[side + 'UpperLeg'] = Q.fromBasis(X, Yu, V.cross(X, Yu)); Wq[side + 'LowerLeg'] = Q.fromBasis(X, Yl, V.cross(X, Yl));
    Wq[side + 'Foot'] = qFoot; Wq[side + 'Toes'] = qFoot; knee[side] = s.K;
  }
  function arm(side, hand, pole) {
    const sg = side === 'left' ? 1 : -1, A = Wp[side + 'UpperArm'], s = ik(A, hand, A1, A2, pole);
    const Y = V.norm(sg > 0 ? V.cross(s.dir, s.pp) : V.cross(s.pp, s.dir)), Xu = V.sc(V.norm(V.sub(s.K, A)), sg), Xl = V.sc(V.norm(V.sub(s.T, s.K)), sg);
    Wq[side + 'UpperArm'] = Q.fromBasis(Xu, Y, V.cross(Xu, Y)); Wq[side + 'LowerArm'] = Q.fromBasis(Xl, Y, V.cross(Xl, Y));
    Wq[side + 'Hand'] = Q.mul(Wq[side + 'LowerArm'], Q.x(sg * -0.25));
  }

  // Start a gesture by name. delay: seconds to wait first (e.g. until a landing has settled).
  rider.play = (name, delay) => { if (!GEST[name]) return; st.gest = { name, t: -(delay || 0), def: GEST[name] }; st.idleT = 0; };

  // pl: physics state, tr: trick state. Returns the deck's transform in the rider frame for the board mesh.
  rider.update = function (dt, time, pl, tr, input, groundY) {
    const sp = Math.abs(pl.v), onSurf = pl.ground || !!pl.grind;
    /* drivers, eased with springs so nothing snaps */
    const leanMax = Math.min(0.40, 0.10 + sp * 0.03);
    const slideLean = pl.slide * (pl.slideDir || 1) * 0.36;
    const lean = spr(st, 'lean', onSurf ? pl.steer * leanMax + slideLean : 0, dt, 9, 0.85);
    const air = spr(st, 'air', onSurf ? 0 : 1, dt, 30, 1), pushK = spr(st, 'pushK', pl.pushPhase >= 0 ? 1 : 0, dt, 11, 1);
    const grindK = spr(st, 'grindK', pl.grind ? 1 : 0, dt, 16, 1), gkind = pl.grabKind || (pl.grabbing ? 1 : 0);
    // held poses: indy (front hand on the board), method (board pulled up behind), rocket (both hands on the nose), airwalk (feet off, walking on air)
    const grabK = spr(st, 'grabK', gkind === 1 ? 1 : 0, dt, 16, 1), methK = spr(st, 'methK', gkind === 2 ? 1 : 0, dt, 16, 1), rockK = spr(st, 'rockK', gkind === 3 ? 1 : 0, dt, 16, 1), walkK = spr(st, 'walkK', gkind === 4 ? 1 : 0, dt, 16, 1);
    const anyG = Math.min(1, Math.max(0, grabK) + Math.max(0, methK) + Math.max(0, rockK) + Math.max(0, walkK));
    // flips: knees to the chest while the body goes round, opening out for the landing
    const flipLeft = Math.abs((tr.pitchT || 0) - (tr.pitch || 0)), tuckK = spr(st, 'tuckK', !onSurf && flipLeft > 1.5 ? 1 : 0, dt, 13, 0.9);
    const flipDir = Math.sign((tr.pitchT || 0) - (tr.pitch || 0)), lead = spr(st, 'lead', !onSurf && flipLeft > 0.3 ? flipDir : 0, dt, 11, 0.9);   // the head and arms lead the turn
    // kicks: the back foot leaves the board and snaps out to the side, the body leaning away to balance it
    const ku = pl.kickT >= 0 ? pl.kickT / 0.50 : 1, kE = pl.kickT >= 0 ? ss(0, 0.16, ku) * (1 - ss(0.72, 1, ku)) : 0;
    // slaps: the whole upper body winds up and swings through, the arm whipping round last
    const hold = pl.slapT < 0 && pl.slingK > 0.02, su = pl.slapT >= 0 ? clamp(pl.slapT / 0.42, 0, 1) : 1, sW = hold ? pl.slingK : pl.slapT >= 0 ? ss(0, 0.14, su) * (1 - ss(0.72, 1, su)) : 0, sSw = hold ? 0.55 : ss(0.14, 0.52, su), sSd = (hold ? pl.slingSide : pl.slapSide) > 0 ? 1 : -1;
    const kOff = (pl.ground ? tr.spinVis : tr.spin) + pl.slide * (pl.slideDir || 1) * 1.30, kd = [pl.kickSide * Math.cos(kOff), 0, pl.kickSide * Math.sin(kOff)];
    const qKick = Q.axis([-kd[2], 0, kd[0]], 0.52 * kE);
    const sup = spr(st, 'sup', Math.min(1.5, pl.sup || 0), dt, 14, 1);
    const flipK = spr(st, 'flipK', tr.flipping || tr.shoving ? 1 : 0, dt, 30, 1);
    const vyS = st.vyPrev === undefined ? 0 : (pl.vy - st.vyPrev) / Math.max(dt, 1e-3); st.vyPrev = pl.vy;
    const soak = spr(st, 'soak', pl.ground ? clamp(vyS * 0.012, -0.12, 0.2) : 0, dt, 14, 0.6);       // knees give over bumps
    const tPop = onSurf ? 0 : (pl.popT === undefined ? 9 : pl.popT), popped = tPop < 5;
    const hAbove = pl.y - groundY, prep = !onSurf && pl.vy < 0 ? ss(0.9, 0.12, hAbove) : 0;
    if (!onSurf) st.vyAir = pl.vy; else if (st.wasAir) st.landK = clamp(-(st.vyAir || 0) / 6.5, 0.3, 1);     // knees soak up the landing
    st.wasAir = !onSurf; st.landK = (st.landK || 0) * Math.exp(-dt * 5);

    /* gestures: idle actions when nothing is happening, show-off moves when asked for */
    const busy = !pl.ground || pl.crouch > 0.3 || pl.tuck > 0.3 || pl.slide > 0.3 || pl.bonk > 0.1 || input.jump || input.crouch;
    const calmNow = !busy && pl.pushPhase < 0 && !input.up && !input.down;
    st.idleT = calmNow && sp > 0.6 && Math.abs(pl.steer) < 0.5 ? (st.idleT || 0) + dt : 0;
    if (!st.gest && st.idleT > (st.idleNext || 3.2)) {                                                // nothing to do: get comfortable
      if (!st.bag || !st.bag.length) st.bag = IDLES.slice().sort(() => rnd() - 0.5);
      rider.play(st.bag.pop()); st.idleNext = 2.2 + rnd() * 3;
    }
    let gw = 0, gb = {}, gdef = null, gu = 0, gt = 0;
    if (st.gest) {
      const g = st.gest; g.t += dt; gdef = g.def; gt = g.t;
      if (g.t > 0.15 && (gdef.idle ? !calmNow : busy)) g.out = true;
      if (g.t > 0) { gu = clamp(g.t / gdef.dur, 0, 1); gw = g.out ? 0 : ss(0, 0.28, g.t) * (1 - ss(gdef.dur - 0.4, gdef.dur, g.t)); if (gdef.body) gb = gdef.body(gu, g.t); }
      if (g.t > gdef.dur || (g.out && (st.gw || 0) < 0.03)) st.gest = null;
    }
    const gws = spr(st, 'gw', gw, dt, 18, 1);

    /* the pose, blended from stances */
    const P = Object.assign({}, CRUISE), al = Math.abs(lean) / 0.40;
    P.k -= 0.06 * al; P.chestPitch += -lean * 0.45; P.hLs += 0.12 * al; P.hLu += 0.10 * al; P.hRs += 0.12 * al; P.hRu += 0.10 * al;   // carving: sit into heel turns, fold over toe turns
    mixP(P, EASY, ss(5.5, 1.5, sp)); mixP(P, FAST, ss(11, 19, sp));
    st.steer = showSteer(st.steer || 0, pl.steer, dt); P.chestYaw += st.steer * 0.16; P.headYaw += st.steer * 0.22;
    for (const key of ['k', 'chestPitch', 'chestYaw', 'headYaw', 'headPitch']) if (gb[key]) P[key] += gb[key] * gws;
    mixP(P, SLIDE, pl.slide);
    mixP(P, CROUCH, clamp(pl.crouch + Math.max(soak, 0) + st.landK * 0.9, 0, 1) * (1 - pl.tuck));
    mixP(P, TUCK, pl.tuck);
    mixP(P, GRIND, grindK);
    const ph = pl.pushPhase >= 0 ? pl.pushPhase : (st.lastPh || 0); if (pl.pushPhase >= 0) st.lastPh = pl.pushPhase;
    if (pushK > 0.001) {
      const pp = Object.assign({}, PUSH);
      pp.k = 0.80 + 0.07 * ss(0.30, 0.60, ph) - 0.03 * ss(0.05, 0.20, ph) * (1 - ss(0.2, 0.4, ph));   // sink as the foot plants, rise through the shove
      pp.chestPitch = 0.34 - 0.10 * Math.sin(ph * 6.283 - 1.0);
      const sw = Math.cos((ph - 0.14) * 6.283);                                                       // +1 foot forward, -1 foot back
      pp.hRf = -0.02 - 0.17 * sw; pp.hLf = -0.02 + 0.17 * sw;
      mixP(P, pp, pushK);
    }
    let nose = 0;
    if (air > 0.001) {
      // The whole jump follows the arc: a = +1 leaving the ground, 0 at the top, -1 coming back down.
      let ap = st.ap;
      if (!onSurf || !ap) {
        const a = popped ? clamp(pl.vy / (pl.popV0 || 5), -1.3, 1) : clamp(pl.vy / 5, -1.3, 1), off = ss(0, 0.06, tPop);
        // knees: straight off the tail, up to the chest at the top, reaching back down for the ground
        const tuck = popped ? off * (a > 0 ? 1 - a * a * a : 1 - a * a * 0.45) : lerp(0.40, 0.85, 1 - Math.min(1, a * a));
        const lift = ss(1.0, 0.5, a), spread = Math.max(prep, ss(-0.25, -0.9, a));      // arms: thrown up with the jump, then opened out to balance the landing
        ap = st.ap = Object.assign({}, AIR);
        ap.k = lerp(lerp(0.91, 0.46, tuck), 0.84, prep);
        ap.pL = lerp(-0.55, -1.05, tuck); ap.pR = lerp(-2.0, -1.50, tuck);              // knees fold together toward the toes, not out to the sides
        ap.hipX = 0.05 * tuck; ap.hipZ = -0.02 - 0.05 * ss(0.5, 1, a); ap.hipPitch = 0.26 + 0.28 * tuck;
        ap.fLz = popped ? lerp(0.10, 0.24, ss(0.9, 0.2, a)) : 0.20; ap.fRz = popped ? lerp(-0.33, -0.24, ss(0.6, -0.2, a)) : -0.25;   // front foot slides up the board as it levels
        ap.chestPitch = lerp(0.34, 0.80, tuck) - 0.15 * prep; ap.chestYaw = CRUISE.chestYaw - 0.14 * tuck; ap.headPitch = 0.08 + 0.16 * tuck;
        ap.hLs = lerp(lerp(0.14, 0.20, lift), 0.26, spread); ap.hLu = lerp(lerp(-0.38, -0.23, lift), -0.25, spread); ap.hLf = lerp(lerp(0.10, 0.20, lift), 0.20, spread);
        ap.hRs = lerp(lerp(0.14, 0.26, lift), 0.34, spread); ap.hRu = lerp(lerp(-0.38, -0.26, lift), -0.30, spread); ap.hRf = lerp(lerp(0.0, -0.10, lift), -0.10, spread);
        const pop = popped ? 0.44 * (0.75 + 0.25 * (pl.popPower || 0)) * ss(1.02, 0.86, a) * ss(0.35, 0.82, a) : 0;      // tail snaps down, nose rises, board levels at the top
        ap.nose = pop - 0.13 * ss(-0.1, -0.7, a) * (1 - prep);
      }
      const nz = ap.nose; mixP(P, ap, air); delete P.nose; nose = onSurf ? 0 : nz * air;
      mixP(P, { k: 0.40, chestPitch: 1.05, hipPitch: 0.5 }, grabK);
      mixP(P, { k: 0.45, chestPitch: 0.22, hipPitch: 0.12, chestYaw: P.chestYaw - 0.55, headPitch: -0.18 }, methK);
      mixP(P, { k: 0.62, chestPitch: 1.32, hipPitch: 0.78, headPitch: 0.12 }, rockK);
      mixP(P, { k: 0.82, chestPitch: 0.72, hipPitch: 0.30, hipX: 0.10 }, walkK);
      nose += 0.42 * rockK - 0.38 * methK;
      mixP(P, { k: 0.36, chestPitch: 1.12, hipPitch: 0.58, headPitch: 0.26, pL: -0.9, pR: -1.7 }, tuckK * (1 - anyG));
      P.headPitch += 0.42 * lead * (1 - tuckK * 0.5); P.chestPitch += 0.16 * lead * (1 - tuckK);
      P.hLu += 0.16 * Math.abs(lead) * (1 - tuckK); P.hRu += 0.16 * Math.abs(lead) * (1 - tuckK); P.hLf += 0.18 * lead * (1 - tuckK); P.hRf += 0.18 * lead * (1 - tuckK);
      P.chestYaw += clamp(tr.spin - (st.spinPrev || 0), -0.2, 0.2) * 3; P.headYaw += clamp((tr.spin - (st.spinPrev || 0)) * 6, -0.5, 0.5);
    } else st.ap = null;
    st.spinPrev = tr.spin;
    P.chestPitch += pl.bonk * 0.35; P.k += 0.004 * Math.sin(time * 2.1);
    P.k -= 0.07 * kE + 0.05 * sup; P.chestPitch += 0.12 * sup; P.headYaw += clamp(Math.atan2(kd[0], kd[2]) - P.headYaw, -0.6, 0.6) * kE;
    P.hLs += 0.30 * kE; P.hRs += 0.30 * kE; P.hLu += 0.22 * kE; P.hRu += 0.22 * kE;
    P.chestYaw += sSd * lerp(0.75, -0.85, sSw) * sW; P.headYaw += sSd * 0.5 * sW; P.chestPitch += 0.12 * sW; P.k -= 0.05 * sW;
    if (sup > 0.01) { const sh = 0.012 * sup * Math.sin(time * 61); P.hipX += sh; P.k += sh * 0.6; }                 // shaking with the wound-up spring
    const k = spr(st, 'k', P.k, dt, 26, 0.80), chestPitch = spr(st, 'cp', P.chestPitch, dt, 15, 0.72), chestYaw = spr(st, 'cy', P.chestYaw, dt, 12, 0.85);
    const hipYaw = spr(st, 'hy', P.hipYaw, dt, 12, 0.9), headYaw = spr(st, 'hdy', P.headYaw, dt, 9, 0.9), headPitch = spr(st, 'hdp', P.headPitch, dt, 9, 0.9);
    const headRoll = spr(st, 'hdr', (gb.headRoll || 0) * gws, dt, 10, 0.9);

    /* the deck inside the rider frame: carve tilt, ollie pop, kickflip */
    const dRoll = -lean * 0.42 + 0.45 * methK, flip = tr.flipping ? tr.flip : 0, shv = tr.shoving ? tr.shove : 0;
    const qDeckFeet = Q.chain(Q.x(-nose), Q.z(dRoll)), qDeck = Q.chain(qDeckFeet, Q.y(shv), Q.z(flip));
    const pDeck = [0, Math.max(0, Math.sin(nose)) * 0.215 - (pl.grind ? 0.045 : 0), 0];
    const footLift = flipK * 0.12;

    /* body */
    const hipJ = DECK + pDeck[1] + ANK + LEG * k;
    Wq.hips = Q.chain(qKick, Q.z(-lean * 0.85), Q.y(hipYaw), Q.x(P.hipPitch));
    const qC = Q.chain(qKick, qKick, Q.z(-lean), Q.y(chestYaw), Q.x(chestPitch)), qHd = Q.chain(qKick, Q.z(-lean * 0.4), Q.y(headYaw), Q.x(headPitch), Q.z(headRoll));
    Wp.hips = [P.hipX + lean * hipJ * 0.85 - kd[0] * 0.07 * kE, hipJ - (rest.leftUpperLeg[1] - rest.hips[1]), P.hipZ - kd[2] * 0.07 * kE];
    Wq.spine = Q.slerp(Wq.hips, qC, 0.35); Wq.chest = Q.slerp(Wq.hips, qC, 0.75); Wq.upperChest = qC; Wq.neck = Q.slerp(qC, qHd, 0.5); Wq.head = qHd;
    for (let i = 1; i < CHAIN.length; i++) { const n = CHAIN[i]; if (!node[n]) continue; const p = parent[n]; Wp[n] = V.add(Wp[p], Q.rot(Wq[p], V.sub(rest[n], rest[p]))); }
    for (const s of ['left', 'right']) {
      Wq[s + 'Shoulder'] = Wq[spineTop];
      Wp[s + 'Shoulder'] = V.add(Wp[spineTop], Q.rot(Wq[spineTop], V.sub(rest[s + 'Shoulder'], rest[spineTop])));
      Wp[s + 'UpperArm'] = V.add(Wp[s + 'Shoulder'], Q.rot(Wq[s + 'Shoulder'], V.sub(rest[s + 'UpperArm'], rest[s + 'Shoulder'])));
    }
    /* legs: feet on the deck, except the pushing foot, which walks the ground beside the board */
    const deckPt = (x, y, z) => V.add(pDeck, Q.rot(qDeckFeet, [x, y, z]));
    const tailUp = z => { const a = Math.abs(z) - 0.25; return a > 0 ? a * a * 1.8 : 0; };
    const qFL = Q.chain(qDeckFeet, Q.y(P.fLyaw)); let soleL = deckPt(P.fLx, DECK + 0.004 + tailUp(P.fLz) + footLift, P.fLz);
    let qFR = Q.chain(qDeckFeet, Q.y(P.fRyaw), Q.x(-0.10 * pl.tuck)), soleR = deckPt(P.fRx, DECK + 0.004 + tailUp(P.fRz) + footLift, P.fRz), poleR = dirY(P.pR);
    if (pushK > 0.001) {
      let fz, fy, toe;                                                                                // reach, plant, drive back, lift, swing through
      if (ph < 0.18) { const t = ph / 0.18; fz = lerp(0.05, 0.24, t); fy = lerp(0.13, 0, t * t); toe = -0.15 * (1 - t); }
      else if (ph < 0.56) { const t = (ph - 0.18) / 0.38; fz = lerp(0.24, -0.50, t); fy = 0; toe = 0.35 * ss(0.6, 1, t); }
      else if (ph < 0.72) { const t = (ph - 0.56) / 0.16; fz = lerp(-0.50, -0.60, t); fy = 0.20 * ss(0, 1, t); toe = 0.35 + 0.45 * t; }
      else { const t = (ph - 0.72) / 0.28; fz = lerp(-0.60, 0.05, ss(0, 1, t)); fy = lerp(0.20, 0.13, t); toe = 0.80 * (1 - t) - 0.15 * t; }
      const sPush = [-0.20, fy, fz], qPush = Q.chain(Q.y(-0.12), Q.x(toe));
      soleR = V.lerp(soleR, sPush, pushK); qFR = Q.slerp(qFR, qPush, pushK); poleR = V.norm(V.lerp(poleR, dirY(-0.15), pushK));
    }
    if (walkK > 0.001) {                                                                              // airwalk: both feet step off to one side and stride
      const sw = Math.sin(time * 11) * 0.30, y = pDeck[1] + DECK - 0.04;
      soleL = V.lerp(soleL, [0.34, y + 0.05 * Math.cos(time * 11), 0.06 + sw], walkK); soleR = V.lerp(soleR, [0.30, y - 0.05 * Math.cos(time * 11), -0.06 - sw], walkK);
    }
    leg('left', V.add(soleL, Q.rot(qFL, [0, ANK, 0])), qFL, dirY(P.pL));
    let ankR = V.add(soleR, Q.rot(qFR, [0, ANK, 0]));
    if (kE > 0.001) {
      // chamber (knee up) first, then the leg shoots straight out, sole first
      const snap = pl.kickT >= 0 ? ss(0.08, 0.20, ku) * (1 - ss(0.62, 0.92, ku)) : 0, reach = lerp(0.30, 1.05, snap);
      const tgt = [Wp.hips[0] + kd[0] * reach, Wp.hips[1] + lerp(-0.20, 0.20, snap), Wp.hips[2] + kd[2] * reach];
      ankR = V.lerp(ankR, tgt, kE); qFR = Q.slerp(qFR, Q.mul(Q.fromTo([0, -1, 0], V.norm([kd[0], -0.25, kd[2]])), qFR), kE); poleR = V.norm(V.lerp(poleR, [kd[0] * 0.3, 1, kd[2] * 0.3], kE));
    }
    leg('right', ankR, qFR, poleR);
    /* arms: loose, a little behind the body's motion */
    const fwd = dirY(chestYaw), out = dirY(chestYaw + Math.PI / 2), hipsF = dirY(hipYaw);
    const sway = 0.012 * Math.sin(time * 1.7);
    let hL = V.add(Wp.leftUpperArm, V.add(V.sc(out, P.hLs), V.add([0, P.hLu + sway, 0], V.sc(fwd, P.hLf + chestPitch * 0.10))));
    let hR = V.add(Wp.rightUpperArm, V.add(V.sc(out, -P.hRs), V.add([0, P.hRu - sway, 0], V.sc(fwd, P.hRf + chestPitch * 0.10))));
    if (P.back > 0.001) {                                                                             // speed tuck: hands clasped behind the back
      const b = V.add(Wp.hips, V.add(V.sc(hipsF, -0.17), [0, 0.13, 0]));
      hL = V.lerp(hL, V.add(b, V.sc(out, 0.05)), P.back); hR = V.lerp(hR, V.add(b, V.sc(out, -0.05)), P.back);
    }
    if (pl.slapT >= 0 || hold) {                                                                      // a slap (or a hand on a car): the arm on that side whips round from behind, open-handed
      const w = sW, sw = sSw, sd = sSd;
      const sh = sd > 0 ? Wp.leftUpperArm : Wp.rightUpperArm, tgt = V.add(sh, V.add(V.sc(out, sd * lerp(0.72, 0.36, sw)), V.add([0, 0.10 + 0.08 * Math.sin(sw * 3.14), 0], V.sc(fwd, lerp(-0.34, 0.62, sw)))));
      if (sd > 0) { hL = V.lerp(hL, tgt, w); hR = V.lerp(hR, V.add(Wp.rightUpperArm, V.add(V.sc(out, -0.40), [0, -0.05, 0])), w * 0.7); }
      else { hR = V.lerp(hR, tgt, w); hL = V.lerp(hL, V.add(Wp.leftUpperArm, V.add(V.sc(out, 0.40), [0, -0.05, 0])), w * 0.7); }
    }
    if (grabK > 0.001) hL = V.lerp(hL, deckPt(-0.12, DECK + 0.03, 0.02), grabK);
    if (methK > 0.001) { hR = V.lerp(hR, deckPt(0.12, DECK + 0.03, -0.12), methK); hL = V.lerp(hL, V.add(Wp.leftUpperArm, V.add(V.sc(out, 0.42), [0, 0.38, 0])), methK); }
    if (rockK > 0.001) { hL = V.lerp(hL, deckPt(-0.05, DECK + 0.05, 0.36), rockK); hR = V.lerp(hR, deckPt(0.05, DECK + 0.05, 0.36), rockK); }
    if (walkK > 0.001) { hR = V.lerp(hR, deckPt(-0.02, DECK + 0.04, -0.05), walkK); hL = V.lerp(hL, V.add(Wp.leftUpperArm, V.add(V.sc(out, 0.50), [0, 0.20, 0])), walkK); }
    { const hug = tuckK * (1 - anyG); if (hug > 0.001) { hL = V.lerp(hL, V.add(knee.left, [-0.05, -0.05, 0.03]), hug); hR = V.lerp(hR, V.add(knee.right, [-0.05, -0.05, -0.03]), hug); } }   // tucked: hands hold the shins
    const backPole = V.add(V.sc(fwd, -1), [0, -0.35, 0]);
    let pL = V.add(backPole, V.sc(out, 0.55 + 0.5 * P.back)), pR = V.add(backPole, V.sc(out, -0.55 - 0.5 * P.back));
    if (gdef && gws > 0.001) {
      if (gdef.hands) {
        const c = { sL: Wp.leftUpperArm, sR: Wp.rightUpperArm, head: Wp.head, hips: Wp.hips, f: fwd, o: out, hf: hipsF, ho: dirY(hipYaw + Math.PI / 2), nose: [0, 0, 1], hdF: dirY(headYaw), hdO: dirY(headYaw + Math.PI / 2) };
        const h = gdef.hands(gu, gt, c);
        if (h.hL) hL = V.lerp(hL, h.hL, gws); if (h.hR) hR = V.lerp(hR, h.hR, gws);
        if (h.pL) pL = V.lerp(pL, h.pL, gws); if (h.pR) pR = V.lerp(pR, h.pR, gws);
      }
      if (gdef.curl) st.curl = gdef.curl;
    }
    for (const [key, h] of [['hl', hL], ['hr', hR]]) for (let a = 0; a < 3; a++) h[a] = spr(st, key + a, h[a], dt, 13, 0.62);
    arm('left', hL, pL); arm('right', hR, pR);

    /* write the solved rotations into the avatar */
    node.hips.position.fromArray(cv(Wp.hips)); node.hips.quaternion.fromArray(cq(Wq.hips));
    for (const n in parent) { if (!node[n]) continue; let p = parent[n]; node[n].quaternion.fromArray(cq(Q.mul(Q.conj(Wq[p]), Wq[n]))); }
    for (const f of fingers) {
      const spec = st.curl ? st.curl[f.left ? 0 : 1] : 0.42, want = typeof spec === 'function' ? spec(f.name) : spec, c = lerp(0.42, want, gws), sg = f.left ? -1 : 1;
      f.b.quaternion.fromArray(cq(f.name === 'Thumb' ? Q.y(sg * (0.05 + 0.62 * c)) : Q.z(sg * c)));
    }
    /* face: blink, and a smile while showing off */
    const em = vrm.expressionManager;
    if (em) {
      st.blinkT = (st.blinkT === undefined ? 2 : st.blinkT) - dt; if (st.blinkT < -0.13) st.blinkT = 2 + rnd() * 3.5;
      em.setValue('blink', st.blinkT < 0 ? 1 : 0);
      em.setValue('happy', spr(st, 'smile', (gdef && gdef.smile ? gdef.smile : 0) * gws + (air > 0.5 ? 0.25 : 0), dt, 8, 1));
      em.update();
    }
    rider.hips = Wp.hips;
    return { q: qDeck, p: pDeck };
  };
  // Call once the root has been placed in the world: moves the real skeleton, then hair and skirt. vel: the rider's velocity in the world.
  rider.post = function (dt, vel) {
    root.updateMatrixWorld(true); vrm.humanoid.update(); springs(dt, vel);
    if (vrm.materials) for (const m of vrm.materials) if (m.update) m.update(dt);
  };
  rider.dispose = () => VRMUtils.deepDispose(root);
  rider.reset = () => { for (const key in st) delete st[key]; if (sm) sm.reset(); };
  return rider;
}
