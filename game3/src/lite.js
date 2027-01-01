// Touch devices only: decides, every frame, what each of the three passes draws. The picture, the mirror in the wet road and
// the shadow map each get their own list, held apart with layers, so something can be in one and not in another:
//   picture: what the camera can see, simpler with distance
//   mirror:  what the mirror can see, near things only, always simple; your own rider always
//   shadows: whatever is inside the sun's box, simple, whether or not the camera can see it (it may stand behind you and
//            still throw its shadow into view)
// Desktop never loads any of this: there everything stays on layer 0, in all three passes, as it was.
import * as THREE from 'three';

export const MAIN = 1, MIRROR = 2, SHADOW = 3;
const ALL = 1e9, PLAIN = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

// The same surface with fewer triangles: corners closer together than `cell` metres become one. Shares the original's
// attributes, so it bends with the same skeleton. Corners with different texture coordinates are kept apart, and so are corners that
// face different ways: the light on a face halfway between two opposite directions cannot be worked out, and shows as a black spot.
export function simplify(geo, cell) {
  const p = geo.attributes.position, nr = geo.attributes.normal, uv = geo.attributes.uv, n = geo.index ? geo.index.count : p.count, at = i => (geo.index ? geo.index.getX(i) : i);
  const out = new THREE.BufferGeometry(), idx = []; for (const k in geo.attributes) out.setAttribute(k, geo.attributes[k]);
  out.morphAttributes = geo.morphAttributes; out.morphTargetsRelative = geo.morphTargetsRelative;
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: n, materialIndex: 0 }];
  for (const g of groups) {
    const rep = new Map(), from = idx.length, seen = new Set();
    const side = i => { const x = nr.getX(i), y = nr.getY(i), z = nr.getZ(i), ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z); return ax > ay && ax > az ? (x > 0 ? 0 : 1) : ay > az ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5; };
    const pick = i => { const key = Math.round(p.getX(i) / cell) + ',' + Math.round(p.getY(i) / cell) + ',' + Math.round(p.getZ(i) / cell) + (nr ? ',' + side(i) : '') + (uv ? ',' + Math.round(uv.getX(i) * 5) + ',' + Math.round(uv.getY(i) * 5) : '');
      if (!rep.has(key)) rep.set(key, i); return rep.get(key); };
    for (let i = g.start; i < Math.min(n, g.start + g.count); i += 3) {
      const a = pick(at(i)), b = pick(at(i + 1)), c = pick(at(i + 2)); if (a === b || b === c || a === c) continue;
      const key = [a, b, c].sort((x, y) => x - y).join(); if (seen.has(key)) continue; seen.add(key); idx.push(a, b, c);
    }
    if (geo.groups.length) out.addGroup(from, idx.length - from, g.materialIndex);
  }
  out.setIndex(idx); return out;
}

// One kind of thing at one level of detail in one pass: instanced meshes that are filled again every frame.
function pool(scene, parts, cap, layer) {
  const ms = parts.map(([geo, mat, tinted]) => {
    const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.visible = m.frustumCulled = false; m.layers.set(layer); m.castShadow = layer === SHADOW; m.receiveShadow = layer !== SHADOW && !mat.isMeshBasicMaterial;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tinted) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    scene.add(m); return m;
  });
  let n = 0;
  return {
    start() { n = 0; },
    add(mat, o, col, c) { if (n >= cap) return; for (const m of ms) { const a = m.instanceMatrix.array; for (let i = 0; i < 16; i++) a[n * 16 + i] = mat[o + i]; if (m.instanceColor && col) { const t = m.instanceColor.array; t[n * 3] = col[c]; t[n * 3 + 1] = col[c + 1]; t[n * 3 + 2] = col[c + 2]; } } n++; },
    end() { for (const m of ms) { m.count = n; m.visible = n > 0; if (!n) continue;
      for (const [at, k] of [[m.instanceMatrix, 16], [m.instanceColor, 3]]) if (at) { at.clearUpdateRanges(); at.addUpdateRange(0, n * k); at.needsUpdate = true; } } },
  };
}

export function makeLite({ scene, camera, sun }) {
  camera.layers.enable(MAIN); sun.shadow.camera.layers.set(SHADOW);
  // What adaptRes and the Low graphics setting may turn down. reach: no plants beyond this many metres. cast: off means only riders throw a shadow.
  const q = { tree: 1, shadow: ALL, mirror: 1, reach: ALL, cast: true };
  const kinds = [], view = new THREE.Frustum(), vp = new THREE.Matrix4(), sph = new THREE.Sphere(), pt = new THREE.Vector3(), flip = new THREE.Box3(), cv = new THREE.Vector3();
  let sunBox = null, N = null, P = null, cx = 0, cz = 0, rx = 0, rz = 0;
  const mirrored = c => pt.copy(c).addScaledVector(N, -2 * ((c.x - P.x) * N.x + (c.y - P.y) * N.y + (c.z - P.z) * N.z));
  const seen = (x, y, z, r) => { sph.center.set(x, y, z); sph.radius = r; return view.intersectsSphere(sph); };
  const reflected = (x, y, z, r) => { sph.center.copy(mirrored(cv.set(x, y, z))); sph.radius = r; return view.intersectsSphere(sph); };
  const shades = (x, y, z, r) => { sph.center.set(x, y, z); sph.radius = r; return sunBox.intersectsSphere(sph); };

  // src: () => { n, mat, col }, flat arrays of matrices and colours. mid / r: the middle's height and the radius at size 1.
  // main: [[upTo, band, parts], ...] nearest first: each level is drawn up to upTo metres and fades into the next over `band`.
  function add({ src, cap, mid, r, main, mirror, shadow, plants }) {
    const mk = (l, layer) => l.map(([upTo, band, parts]) => ({ upTo, band, pool: pool(scene, parts, cap, layer), lods: parts.map(p => p[1].userData.lod).filter(Boolean) }));
    kinds.push({ src, mid, r, plants, main: mk(main, MAIN), mirror: mk(mirror, MIRROR), shadow: pool(scene, shadow, cap, SHADOW) });
  }
  // An instanced mesh that fills itself (cars, cones, spirits): it stays out of the scene, and its instances are dealt out from here.
  function adopt(m) {
    m.removeFromParent(); const g = m.geometry; g.computeBoundingSphere(); const far = simplify(g, 0.09 * Math.min(1, g.boundingSphere.radius)), tint = !!m.instanceColor, c = g.boundingSphere.center;
    add({ src: () => ({ n: m.count, mat: m.instanceMatrix.array, col: tint ? m.instanceColor.array : null }), cap: m.instanceMatrix.count, mid: c.y, r: g.boundingSphere.radius + Math.hypot(c.x, c.z),
      main: [[28, 0, [[g, m.material, tint]]], [ALL, 0, [[far, m.material, tint]]]], mirror: [[70, 0, [[far, m.material, tint]]]], shadow: m.castShadow ? [[far, m.material, false]] : [] });
  }
  function level(list, d, mat, o, col, c, k) {
    let from = 0;
    for (const l of list) { const to = l.upTo * k; if (d < to && d >= from) l.pool.add(mat, o, col, c); from = to - l.band; }
  }
  function deal(k) {
    const { n, mat, col } = k.src(), kt = k.plants ? q.tree : 1, end = k.plants ? q.reach : ALL;
    for (const list of [k.main, k.mirror]) { let inA = -2, inB = -1; for (const l of list) { l.pool.start(); const m = list === k.mirror ? q.mirror : kt, to = Math.min(l.upTo * m, end), out = to < ALL / 2 ? Math.max(l.band, to === end ? 20 : 0) : 0; for (const u of l.lods) u.set(inA, inB, to - out, to); inA = to - l.band; inB = to; } }
    k.shadow.start();
    for (let i = 0; i < n; i++) {
      const o = i * 16, s = Math.hypot(mat[o], mat[o + 1], mat[o + 2]), x = mat[o + 12], y = mat[o + 13] + k.mid * mat[o + 5], z = mat[o + 14], r = k.r * s, d = Math.hypot(x - cx, z - cz);
      if (d < end && seen(x, y, z, r)) level(k.main, d, mat, o, col, i * 3, kt);
      if (d < k.mirror[k.mirror.length - 1].upTo * q.mirror && reflected(x, y, z, r)) level(k.mirror, d, mat, o, col, i * 3, q.mirror);
      if (q.cast && (!k.plants || Math.hypot(x - rx, z - rz) < q.shadow) && shades(x, y, z, r)) k.shadow.add(mat, o, null, 0);
    }
    for (const l of k.main) l.pool.end(); for (const l of k.mirror) l.pool.end(); k.shadow.end();
  }
  const put = (o, main, mirror, shadow) => { o.layers.mask = (main ? 1 << MAIN : 0) | (mirror ? 1 << MIRROR : 0) | (shadow ? 1 << SHADOW : 0); };

  /* ---------- the road, and what stands beside it: one piece per 80 m ---------- */
  function chunk(c) {
    const ahead = Math.max(0, c.z0 - cz, cz - c.z0 - 80);
    const box = m => { const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; };
    const inMirror = b => { flip.makeEmpty(); for (let i = 0; i < 8; i++) flip.expandByPoint(mirrored(cv.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))); return view.intersectsBox(flip); };
    const t = box(c.terrain), v = view.intersectsBox(t), far = ahead > 150;
    put(c.terrain, v && !far, false, false); put(c.terrainFar, v && far, inMirror(t), false);
    for (const m of [c.props, c.scen, c.glow]) { const b = box(m); if (b.isEmpty()) { put(m, 0, 0, 0); continue; } put(m, view.intersectsBox(b), ahead < 160 * q.mirror && inMirror(b), q.cast && m.castShadow && sunBox.intersectsBox(b)); }
  }
  /* ---------- the riders ---------- */
  // Low graphics: an avatar is some 65 meshes on one skeleton. For its shadow they become a single mesh, so a single draw.
  // null when the meshes do not share a skeleton: then each goes on throwing its own shadow.
  function onePiece(ms) {
    ms = ms.filter(m => m.isSkinnedMesh && m.visible); if (!ms.length || ms.some(m => m.skeleton !== ms[0].skeleton || !m.bindMatrix.equals(ms[0].bindMatrix))) return null;
    const pos = [], si = [], sw = [], idx = [];
    for (const m of ms) {
      const g = m.geometry, p = g.attributes.position, b = g.attributes.skinIndex, w = g.attributes.skinWeight, ix = g.index, at = new Map(), seen = new Set();
      const v = i => { if (!at.has(i)) { at.set(i, pos.length / 3); pos.push(p.getX(i), p.getY(i), p.getZ(i)); si.push(b.getX(i), b.getY(i), b.getZ(i), b.getW(i)); sw.push(w.getX(i), w.getY(i), w.getZ(i), w.getW(i)); } return at.get(i); };
      for (let i = 0; i < ix.count; i += 3) { const x = ix.getX(i), y = ix.getX(i + 1), z = ix.getX(i + 2), key = x + ',' + y + ',' + z; if (!seen.has(key)) { seen.add(key); idx.push(v(x), v(y), v(z)); } }   // an outline repeats the triangles of what it outlines
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(idx);
    const s = new THREE.SkinnedMesh(g, PLAIN), m = ms[0]; s.position.copy(m.position); s.quaternion.copy(m.quaternion); s.scale.copy(m.scale); s.frustumCulled = false; s.castShadow = true;
    s.bindMode = m.bindMode; s.bind(m.skeleton, m.bindMatrix); m.parent.add(s); s.updateMatrixWorld(true); return s;
  }
  function rider(a, mine) {
    if (!a.board || !a.board.group.visible) return;
    const p = a.pl, y = p.y + 0.9, d = Math.hypot(p.x - cx, p.z - cz), main = mine || seen(p.x, y, p.z, 1.9), mir = mine || (d < 45 * q.mirror && reflected(p.x, y, p.z, 1.9)), sh = mine || shades(p.x, y, p.z, 1.9);
    a.board.group.traverse(o => { if (o.isMesh) put(o, main, mir, sh); });
    if (!a.rider) return;
    if (!a.rider.pairs) {                                                                   // a simpler twin for each of the avatar's meshes, on the same skeleton
      a.rider.pairs = []; const ms = []; a.rider.root.traverse(o => { if (o.isMesh) ms.push(o); });
      for (const m of ms) {
        const g = simplify(m.geometry, 0.028), t = m.isSkinnedMesh ? new THREE.SkinnedMesh(g, m.material) : new THREE.Mesh(g, m.material);
        t.position.copy(m.position); t.quaternion.copy(m.quaternion); t.scale.copy(m.scale); t.frustumCulled = false; t.castShadow = m.castShadow; t.receiveShadow = m.receiveShadow; t.renderOrder = m.renderOrder;
        if (m.isSkinnedMesh) { t.bindMode = m.bindMode; t.bind(m.skeleton, m.bindMatrix); } if (m.morphTargetInfluences) t.morphTargetInfluences = m.morphTargetInfluences;
        m.parent.add(t); t.updateMatrixWorld(true); a.rider.pairs.push([m, t]);
      }
    }
    if (!q.cast && a.rider.plain === undefined) a.rider.plain = onePiece(a.rider.pairs.map(p => p[1]));
    const plain = q.cast ? null : a.rider.plain; if (a.rider.plain) put(a.rider.plain, false, false, sh && !!plain);
    a.far = d > (a.far ? 13 : 15) && !mine;
    for (const [m, t] of a.rider.pairs) { put(m, main && !a.far, false, false); put(t, main && a.far, mir, sh && !(plain && t.isSkinnedMesh)); }
  }

  // Called once a frame, when the camera and the sun are in place. n, p: the mirror's plane. pl: the rider.
  function update(everyone, me, chunks, n, p, pl) {
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    sun.shadow.updateMatrices(sun, camera); sunBox = sun.shadow.getFrustum(); N = n; P = p; cx = camera.position.x; cz = camera.position.z; rx = pl.x; rz = pl.z;
    for (const u of eyes) u.set(cx, cz);
    for (const c of chunks.values()) chunk(c);
    for (const a of everyone) rider(a, a === me);
    for (const k of kinds) deal(k);
  }
  const eyes = [];
  return { add, adopt, update, q, eye: v => { eyes.push(v); return v; } };
}
