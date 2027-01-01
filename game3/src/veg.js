// Vegetation: trees with real trunks, limbs, twigs and leaf sprays; pines; bushes; rocks; a carpet of grass near the camera.
// Everything is instanced. Leaves are alpha-cut cards that sway, pass sunlight through, and darken toward the inside of the crown.
import * as THREE from 'three';
import { rng, V, NOISE, lerp, ss } from './util.js';
import * as G from './geo.js';
import { TERRAIN, VEG, UBIO } from './world.js';

/* ---------- textures, painted once on a canvas ---------- */
function canvasTex(size, draw, mean) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); draw(x, size);
  const img = x.getImageData(0, 0, size, size), d = img.data;
  if (mean) for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = mean[0]; d[i + 1] = mean[1]; d[i + 2] = mean[2]; }   // no dark fringes in the mipmaps
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
function leafShape(x, px, py, ang, len, wid, col, rib) {
  x.save(); x.translate(px, py); x.rotate(ang);
  const g = x.createLinearGradient(0, 0, len, 0); g.addColorStop(0, col[0]); g.addColorStop(1, col[1]);
  x.fillStyle = g; x.beginPath(); x.moveTo(0, 0);
  x.bezierCurveTo(len * 0.25, -wid, len * 0.7, -wid * 0.85, len, 0); x.bezierCurveTo(len * 0.7, wid * 0.85, len * 0.25, wid, 0, 0); x.fill();
  x.strokeStyle = rib; x.lineWidth = Math.max(1, len * 0.03); x.beginPath(); x.moveTo(len * 0.05, 0); x.lineTo(len * 0.92, 0); x.stroke();
  x.restore();
}
// Four different leafy twigs in a 2 x 2 atlas. Colours are near white: the instance tint gives the hue.
function leafAtlas() {
  return canvasTex(1024, (x, S) => {
    const rnd = rng(4242), C = S / 2;
    for (let cell = 0; cell < 4; cell++) {
      const ox = (cell % 2) * C, oy = Math.floor(cell / 2) * C;
      x.save(); x.beginPath(); x.rect(ox + 2, oy + 2, C - 4, C - 4); x.clip(); x.translate(ox, oy);
      const twigs = [], main = []; let px = C * 0.5, py = C * 0.03, a = Math.PI / 2 + (rnd() - 0.5) * 0.3;
      for (let i = 0; i < 16; i++) { main.push([px, py, a]); a += (rnd() - 0.5) * 0.22; px += Math.cos(a) * C * 0.052; py += Math.sin(a) * C * 0.052; }
      twigs.push(main);
      for (let s = 0; s < 6; s++) {
        const b = main[2 + s * 2], side = s % 2 ? 1 : -1, tw = []; let qx = b[0], qy = b[1], qa = b[2] + side * (0.75 + rnd() * 0.3);
        const n = 6 + Math.floor(rnd() * 4) - Math.floor(s / 2);
        for (let i = 0; i < n; i++) { tw.push([qx, qy, qa]); qa += (rnd() - 0.5) * 0.25 - side * 0.04; qx += Math.cos(qa) * C * 0.05; qy += Math.sin(qa) * C * 0.05; }
        twigs.push(tw);
      }
      x.strokeStyle = 'rgb(120,100,84)'; x.lineCap = 'round';
      for (const tw of twigs) { x.lineWidth = tw === main ? 5 : 3; x.beginPath(); tw.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); }
      const leaves = [];
      for (const tw of twigs) for (let i = 1; i < tw.length; i++) for (const side of [-1, 1]) {
        if (rnd() < 0.12) continue;
        const p = tw[i]; leaves.push([p[0], p[1], p[2] + side * (0.6 + rnd() * 0.5), C * (0.105 + rnd() * 0.05), rnd()]);
        if (i === tw.length - 1) leaves.push([p[0], p[1], p[2] + (rnd() - 0.5) * 0.3, C * (0.12 + rnd() * 0.04), rnd()]);
      }
      leaves.sort((p, q) => p[4] - q[4]);                                   // darker leaves first, so they sit behind
      for (const l of leaves) {
        const v = Math.round(150 + l[4] * 105), w = Math.round(v * (0.90 + rnd() * 0.10)), bl = Math.round(v * (0.86 + rnd() * 0.12));
        const base = `rgb(${Math.round(w * 0.82)},${Math.round(v * 0.84)},${Math.round(bl * 0.8)})`, tip = `rgb(${w},${v},${bl})`;
        leafShape(x, l[0], l[1], l[2], l[3], l[3] * (0.24 + rnd() * 0.07), [base, tip], `rgba(255,255,235,${0.25 + l[4] * 0.3})`);
      }
      x.restore();
    }
  }, [205, 214, 195]);
}
// A pine bough: a twig with side shoots, each a dense feather of needles.
function pineTex() {
  return canvasTex(512, (x, S) => {
    const rnd = rng(77);
    const shoot = (px, py, a, len) => {
      x.save(); x.translate(px, py); x.rotate(a);
      x.fillStyle = 'rgb(150,172,150)'; x.beginPath(); x.moveTo(0, -len * 0.10); x.quadraticCurveTo(len * 0.6, -len * 0.20, len, 0); x.quadraticCurveTo(len * 0.6, len * 0.20, 0, len * 0.10); x.fill();
      for (let t = 0; t < len; t += 3.2) for (const s of [-1, 1]) {
        const v = Math.round(170 + rnd() * 85), nl = len * (0.16 + 0.12 * rnd()) * (1 - 0.5 * t / len);
        x.strokeStyle = `rgb(${Math.round(v * 0.84)},${v},${Math.round(v * 0.82)})`; x.lineWidth = 2.2;
        x.beginPath(); x.moveTo(t, 0); x.lineTo(t + nl * 0.75, s * nl); x.stroke();
      }
      x.strokeStyle = 'rgb(112,92,76)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(0, 0); x.lineTo(len * 0.9, 0); x.stroke();
      x.restore();
    };
    for (let i = 0; i < 11; i++) {
      const t = i / 11, py = S * (0.04 + t * 0.80), len = S * (0.42 - 0.26 * t);
      for (const s of [-1, 1]) shoot(S * 0.5, py + rnd() * 8, Math.PI / 2 - s * (0.95 + rnd() * 0.2), len * (0.85 + rnd() * 0.3));
    }
    shoot(S * 0.5, S * 0.02, Math.PI / 2, S * 0.96);
  }, [150, 175, 150]);
}
function barkTex() {
  const t = canvasTex(256, (x, S) => {
    const rnd = rng(9);
    x.fillStyle = 'rgb(150,140,132)'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) { const v = Math.round(110 + rnd() * 90); x.fillStyle = `rgba(${v},${v - 6},${v - 12},0.35)`; x.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 5 + rnd() * 14); }
    for (let i = 0; i < 90; i++) {                                         // fissures: dark wavy vertical strokes, wrapped so the texture tiles
      const px = rnd() * S, py = rnd() * S, len = 30 + rnd() * 110, w = 1.5 + rnd() * 4, dark = rnd() < 0.7;
      x.strokeStyle = dark ? `rgba(40,32,28,${0.5 + rnd() * 0.4})` : `rgba(205,196,184,${0.3 + rnd() * 0.3})`; x.lineWidth = w; x.lineCap = 'round';
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.beginPath(); let qx = px + ox, qy = py + oy; x.moveTo(qx, qy);
        for (let s = 0; s < len; s += 8) { qx += Math.sin(s * 0.11 + i) * 2.2; qy += 8; x.lineTo(qx, qy); }
        x.stroke();
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* ---------- geometry ---------- */
const rndDir = rnd => { const z = rnd() * 2 - 1, a = rnd() * 6.283, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), z, r * Math.sin(a)]; };
const perp = (d, rnd) => V.norm(V.cross(d, rndDir(rnd)));
function addCard(cards, p, u, size, rnd, cell) { cards.push({ p, u: V.norm(u), size, r: rndDir(rnd), cell: cell === undefined ? Math.floor(rnd() * 4) : cell }); }
function thin(cards, keep) {
  const mid = k => V.add(k.p, V.sc(k.u, k.size * 0.44)), at = cards.map(mid), best = at.map(() => 1e9), out = [], grow = Math.pow(cards.length / keep, 0.5) * 0.74;
  let i = at.reduce((b, p, j) => (p[1] > at[b][1] ? j : b), 0);
  while (out.length < keep) {                                                // always the card furthest from those already kept
    const k = cards[i], size = k.size * grow; out.push(Object.assign({}, k, { size, p: V.sub(at[i], V.sc(k.u, size * 0.44)) }));
    let far = -1; for (let j = 0; j < at.length; j++) { best[j] = Math.min(best[j], V.len(V.sub(at[j], at[i]))); if (best[j] > far) far = best[j]; } i = best.indexOf(far);
  }
  return out;
}
// Turns the list of cards into a mesh. Shading normals lean outward from the crown centre; colour holds the occlusion.
// keep: how many cards to draw (touch devices, for trees further off). The ones kept are spread evenly over the crown and grow to fill it.
function cardsGeo(cards, atlas, keep) {
  const g = G.make(); let c = [0, 0, 0], R = 0;
  for (const k of cards) c = V.add(c, V.sc(k.p, 1 / cards.length));
  for (const k of cards) R = Math.max(R, V.len(V.sub(k.p, c)) + k.size * 0.5);
  if (keep) cards = thin(cards, keep);
  for (const k of cards) {
    const out = V.norm(V.sub(V.add(k.p, V.sc(k.u, k.size * 0.4)), c));
    let n = V.cross(k.u, k.r); if (V.len(n) < 0.1) n = V.cross(k.u, [0.3, 0.9, 0.2]); n = V.norm(n);
    if (V.dot(n, V.add(out, [0, 0.6, 0])) < 0) n = V.sc(n, -1);
    const v = V.cross(n, k.u), cu = atlas ? (k.cell % 2) * 0.5 : 0, cv = atlas ? Math.floor(k.cell / 2) * 0.5 : 0, cs = atlas ? 0.5 : 1, base = g.p.length / 3;
    for (const [a, b] of [[-0.5, -0.06], [0.5, -0.06], [0.5, 0.94], [-0.5, 0.94]]) {
      const P = V.add(k.p, V.add(V.sc(v, a * k.size), V.sc(k.u, b * k.size))), o = V.sub(P, c), dist = V.len(o) / R;
      const nn = V.norm(V.add(V.sc(n, 0.45), V.add(V.sc(V.norm(o), 0.75), [0, 0.25, 0])));
      const ao = lerp(0.50, 1.0, ss(0.25, 0.9, dist)) * lerp(0.80, 1, ss(-0.6, 0.5, o[1] / R));
      G.vtx(g, P, nn, [ao, ao, ao], cu + (a + 0.5) * cs, cv + (b + 0.06) * cs);
      g.c.splice(-3, 3, ao, ao, ao);                                         // occlusion is already linear
    }
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return G.finish(g);
}
// lite: also build two simpler versions of the tree, for touch devices: mid (fewer twigs and cards) and far (a trunk and a few big cards).
const ends = pts => [pts[0], pts[pts.length >> 1], pts[pts.length - 1]];
function broadleaf(seed, o, lite) {
  const rnd = rng(seed), wood = G.make(), wood1 = G.make(), wood2 = G.make(), cards = [], bark = [0.42, 0.36, 0.31];
  const grow = (start, dir, len, rad, depth) => {
    const segs = [7, 5, 4, 3][depth], sides = [9, 6, 5, 4][depth], pts = [start]; let d = dir.slice(), p = start;
    const bend = V.sc(perp(d, rnd), (0.10 + rnd() * 0.12) * (depth ? 1 : 0.3));
    for (let i = 1; i <= segs; i++) {
      d = V.norm(V.add(d, V.add(V.sc(bend, 1), [0, depth ? 0.10 : 0.0, 0])));
      p = V.add(p, V.sc(d, len / segs)); pts.push(p);
    }
    const tip = depth >= 3 ? 0.012 : rad * 0.55;
    G.tube(wood, pts, t => { const r = lerp(rad, tip, t) * (depth === 0 ? 1 + 0.9 * Math.pow(1 - Math.min(1, t * 5), 2) : 1); return [r, r]; }, sides, bark, 0.5);
    if (lite && depth < 3) G.tube(wood1, depth < 2 ? ends(pts) : [pts[0], pts[pts.length - 1]], t => { const r = lerp(rad, tip, t) * (depth === 0 && t === 0 ? 1.5 : 1); return [r, r]; }, [6, 4, 3][depth], bark, 0.5);
    if (lite && depth === 0) G.tube(wood2, [pts[0], pts[pts.length - 1]], t => { const r = lerp(rad, tip, t) * 1.15; return [r, r]; }, 4, bark, 0.5);
    const at = t => { const f = t * segs, i = Math.min(segs - 1, Math.floor(f)); return [V.lerp(pts[i], pts[i + 1], f - i), V.norm(V.sub(pts[i + 1], pts[i]))]; };
    if (depth >= 2) {
      const n = depth === 2 ? 4 : 7;
      for (let i = 0; i < n; i++) { const [q, dd] = at(0.35 + 0.65 * (i + rnd()) / n); addCard(cards, q, V.add(V.sc(dd, 0.6), V.add(V.sc(rndDir(rnd), 0.8), [0, -0.15, 0])), o.leaf * (0.85 + rnd() * 0.5), rnd); }
      const [q, dd] = at(1); addCard(cards, q, V.add(dd, V.sc(rndDir(rnd), 0.3)), o.leaf * 1.2, rnd);
    }
    if (depth < 3) {
      const n = depth === 0 ? o.limbs : 2 + (rnd() < 0.6 ? 1 : 0), a0 = rnd() * 6.283;
      for (let i = 0; i < n; i++) {
        const last = i === n - 1 && depth > 0, t = last ? 1 : depth === 0 ? 0.55 + 0.45 * (i + 0.5) / n : 0.4 + 0.55 * rnd(), [q, dd] = at(t);
        const az = a0 + i * 2.4 + rnd() * 0.5, side = V.norm(V.cross(dd, [Math.cos(az), 0.3, Math.sin(az)])), spread = last ? 0.25 : o.spread * (0.75 + rnd() * 0.5);
        const cd = V.norm(V.add(V.sc(dd, Math.cos(spread)), V.sc(side, Math.sin(spread))));
        grow(q, cd, len * (depth === 0 ? o.limbLen : 0.62 + rnd() * 0.16), lerp(rad, tip, t) * (last ? 0.9 : 0.68), depth + 1);
      }
    }
  };
  grow([0, -0.4, 0], V.norm([(rnd() - 0.5) * 0.16, 1, (rnd() - 0.5) * 0.16]), o.trunk, o.rad, 0);
  return Object.assign({ wood: G.finish(wood), leaves: cardsGeo(cards, true) }, lite && { mid: [G.finish(wood1), cardsGeo(cards, true, 96)], far: [G.finish(wood2), cardsGeo(cards, true, 24)] });
}
function pine(seed, lite) {
  const rnd = rng(seed), wood = G.make(), cards = [], bark = [0.36, 0.28, 0.24], H = 11;
  G.tube(wood, [[0, -0.4, 0], [0.05, H * 0.35, 0.03], [-0.03, H * 0.7, 0.02], [0, H, 0]], t => { const r = lerp(0.26, 0.03, t) * (1 + 0.8 * Math.pow(1 - Math.min(1, t * 6), 2)); return [r, r]; }, 8, bark, 0.5);
  let y = H * 0.20, tier = 0;
  while (y < H * 0.97) {
    const t = y / H, L = (1 - t) * 3.4 + 0.5, n = t > 0.8 ? 4 : 6, a0 = tier * 1.1;
    for (let i = 0; i < n; i++) {
      const az = a0 + i * 6.283 / n + rnd() * 0.4, droop = -0.22 - 0.25 * (1 - t) + rnd() * 0.1, d = V.norm([Math.cos(az), droop, Math.sin(az)]), len = L * (0.8 + rnd() * 0.4);
      const s = [0, y, 0], e = V.add(s, V.sc(d, len * 0.8));
      G.tube(wood, [s, V.add(V.lerp(s, e, 0.5), [0, 0.1, 0]), e], tt => [lerp(0.05, 0.01, tt), lerp(0.05, 0.01, tt)], 4, bark, 0.5);
      cards.push({ p: s, u: d, size: len * 1.15, r: [0, 1, 0], cell: 0 });                       // flat spray
      cards.push({ p: s, u: V.norm(V.add(d, [0, -0.25, 0])), size: len, r: [-d[2], 0, d[0]], cell: 0 });   // hanging spray
    }
    y += lerp(1.0, 0.5, t); tier++;
  }
  for (let i = 0; i < 4; i++) cards.push({ p: [0, H - 1.3, 0], u: V.norm([Math.cos(i * 1.57) * 0.25, 1, Math.sin(i * 1.57) * 0.25]), size: 1.9, r: [Math.sin(i * 1.57), 0, -Math.cos(i * 1.57)], cell: 0 });
  const stem = n => { const g = G.make(); G.tube(g, [[0, -0.4, 0], [0, H * 0.35, 0], [0, H, 0]], t => { const r = lerp(0.30, 0.03, t); return [r, r]; }, n, bark, 0.5); return G.finish(g); };
  return Object.assign({ wood: G.finish(wood), leaves: cardsGeo(cards, false) }, lite && { mid: [stem(6), cardsGeo(cards, false, 70)], far: [stem(3), cardsGeo(cards, false, 22)] });
}
function bush(seed, keep) {
  const rnd = rng(seed), cards = [];
  for (let i = 0; i < 26; i++) {
    const d = rndDir(rnd); d[1] = Math.abs(d[1]) * 0.8 + 0.1; const n = V.norm(d);
    addCard(cards, [n[0] * 0.35, 0.05 + n[1] * 0.3, n[2] * 0.35], V.add(n, [0, 0.35, 0]), 0.75 + rnd() * 0.4, rnd);
  }
  return cardsGeo(cards, true, keep);
}
function rock(seed, detail = 3) {
  const rnd = rng(seed), geo = new THREE.IcosahedronGeometry(1, detail), p = geo.attributes.position, col = [];
  const k = [1, 2, 3, 4, 5, 6].map(() => rnd() * 6.283), sq = [0.75 + rnd() * 0.5, 0.55 + rnd() * 0.3, 0.75 + rnd() * 0.5];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let d = 1 + 0.22 * Math.sin(x * 2.3 + k[0]) * Math.sin(y * 2.9 + k[1]) + 0.16 * Math.sin(z * 3.7 + k[2]) * Math.sin(x * 4.3 + k[3]) + 0.07 * Math.sin(y * 9 + k[4]) * Math.sin(z * 8 + k[5]);
    d = Math.round(d * 7) / 7 * 0.6 + d * 0.4;                              // faint facets
    p.setXYZ(i, x * d * sq[0], Math.max(y * d * sq[1], -0.25), z * d * sq[2]);
  }
  geo.computeVertexNormals();
  const nr = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const v = 0.42 + 0.14 * Math.sin(p.getX(i) * 5 + p.getZ(i) * 7) + 0.06 * rnd(), moss = ss(0.55, 0.85, nr.getY(i)) * ss(0.2, 0.6, p.getY(i)) * 0.7;
    const c = V.lerp([v, v * 0.98, v * 0.94], [0.30, 0.42, 0.18], moss); col.push(Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2));
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/* ---------- materials ---------- */
const WIND = /* glsl */`
#ifdef USE_INSTANCING
vec2 wIp=instanceMatrix[3].xz;
#else
vec2 wIp=vec2(0.);
#endif
float wSw=sin(uTime*1.1+wIp.x*.13+wIp.y*.11)+.45*sin(uTime*2.7+wIp.x*.31+1.);float wH=max(position.y,0.);
transformed.xz+=vec2(.9,.45)*wSw*.0016*wH*wH;
`;
// Touch devices: where one version of a tree takes over from another, both are drawn for a few metres, each in a pattern of dots that
// the other one fills in. uLod: fades in over x..y metres from the camera, out over z..w.
const FADE_V = /* glsl */`
#ifdef LODFADE
{float d=distance(instanceMatrix[3].xz,uEye);vFade=vec2(clamp((d-uLod.x)/max(uLod.y-uLod.x,.001),0.,1.),clamp((uLod.w-d)/max(uLod.w-uLod.z,.001),0.,1.));}
#endif
`, FADE_F = /* glsl */`
#ifdef LODFADE
{float n=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));if(n>=vFade.x||n<1.-vFade.y)discard;}
#endif
`;
// eye: a THREE.Vector2 kept at the camera's x, z.
function fading(m, eye) {
  const own = m.onBeforeCompile, lod = m.userData.lod = new THREE.Vector4(-2, -1, 1e9, 1e9); m.defines = Object.assign(m.defines || {}, { LODFADE: 1 });
  m.onBeforeCompile = (sh, r) => {
    own.call(m, sh, r); sh.uniforms.uLod = { value: lod }; sh.uniforms.uEye = { value: eye };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uLod;uniform vec2 uEye;varying vec2 vFade;').replace('#include <begin_vertex>', FADE_V + '#include <begin_vertex>');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFade;').replace('#include <clipping_planes_fragment>', FADE_F + '#include <clipping_planes_fragment>');
  };
  m.customProgramCacheKey = () => 'fade' + own.toString(); return m;
}
function woodMaterial(U, bark) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: bark, bumpMap: bark, bumpScale: 2.5, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND);
  };
  return m;
}
function leafMaterial(U, map) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  m.alphaToCoverage = true;
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND + 'transformed+=normal*sin(uTime*3.4+dot(position,vec3(3.1,2.3,1.7))+wIp.x)*.05*uv.y*(.5+.5*wSw);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;\nif(length(vViewPosition)<2.2+3.2*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;')      // same soft crown normal on both faces
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ vec3 lD=directionalLights[0].direction;vec3 vD=normalize(vViewPosition);                                // sunlight passing through the leaves
  float thru=pow(saturate(dot(-vD,lD)),3.)*.9+saturate(dot(-normal,lD))*.30;
  reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*vec3(1.1,1.05,.45)*thru*.55; }
#endif`);
  };
  return m;
}

/* ---------- instances ---------- */
const CAP = { treeA: 260, treeB: 260, treeC: 260, pine: 420, bush: 340, rock: 100 };
const sets = {};
let grass = null, flat = null;
// lite: the touch devices' own way of drawing (lite.js), or null on desktop.
export function init(scene, U, lite) {
  const atlas = leafAtlas(), pines = pineTex(), bark = barkTex();
  const woodM = woodMaterial(U, bark), leafM = leafMaterial(U, atlas), pineM = leafMaterial(U, pines);
  const rockM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const A = broadleaf(11, { trunk: 3.6, rad: 0.30, limbs: 4, limbLen: 0.95, spread: 0.75, leaf: 1.75 }, !!lite);
  const B = broadleaf(23, { trunk: 4.6, rad: 0.26, limbs: 3, limbLen: 0.85, spread: 0.60, leaf: 1.65 }, !!lite);
  const C = broadleaf(37, { trunk: 2.8, rad: 0.34, limbs: 5, limbLen: 1.05, spread: 0.95, leaf: 1.85 }, !!lite);
  const Pn = pine(5, !!lite);
  if (lite) { initLite(lite, { A, B, C, Pn }, U, { atlas, pines, bark }); grass = makeGrass(U, true); scene.add(grass); return { grass }; }
  const parts = { treeA: [[A.wood, woodM], [A.leaves, leafM, 1]], treeB: [[B.wood, woodM], [B.leaves, leafM, 1]], treeC: [[C.wood, woodM], [C.leaves, leafM, 1]],
    pine: [[Pn.wood, woodM], [Pn.leaves, pineM, 1]], bush: [[bush(3), leafM, 1]], rock: [[rock(8), rockM]] };
  for (const t of VEG) {
    sets[t] = parts[t].map(([geo, mat, tinted]) => {
      const m = new THREE.InstancedMesh(geo, mat, CAP[t]); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.tinted = !!tinted;
      if (tinted) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[t] * 3).fill(1), 3);
      scene.add(m); return m;
    });
  }
  grass = makeGrass(U); scene.add(grass);
  return { grass };
}
const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), COL = new THREE.Color();
// Re-fill the instance buffers from the loaded chunks.
export function refresh(chunks) {
  if (flat) { fill(chunks); return; }
  for (const t of VEG) {
    let n = 0; const ms = sets[t];
    for (const c of chunks.values()) for (const it of c.inst[t]) {
      if (n >= CAP[t]) break;
      M4.compose(P3.set(it.x, it.y, it.z), QT.setFromAxisAngle(UP, it.rot), S3.set(it.s, it.s * (t === 'rock' ? 0.8 : 1), it.s));
      for (const m of ms) { m.setMatrixAt(n, M4); if (m.userData.tinted) m.setColorAt(n, COL.setRGB(it.tint[0], it.tint[1], it.tint[2], THREE.SRGBColorSpace)); }
      n++;
    }
    for (const m of ms) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}

/* ---------- touch devices: the same plants, in the same places, but handed to lite.js to deal out to the three passes ---------- */
const NEAR = 62, MID = 150, BAND = 12;                                       // the full tree up to NEAR metres, the middle one up to MID, the far one beyond
function initLite(lite, trees, U, tex) {
  const eye = lite.eye(new THREE.Vector2()); flat = {};
  const wood = bark => fading(woodMaterial(U, bark), eye), leaf = map => fading(leafMaterial(U, map), eye), stone = () => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }); m.onBeforeCompile = () => {}; return fading(m, eye); };
  const simpleWood = () => { const m = woodMaterial(U, null); return fading(m, eye); };
  const radius = geos => { const s = new THREE.Box3(); for (const g of geos) { g.computeBoundingBox(); s.union(g.boundingBox); } const c = s.getCenter(new THREE.Vector3()); return { mid: c.y, r: s.getSize(new THREE.Vector3()).length() / 2 + Math.hypot(c.x, c.z) }; };
  for (const t of VEG) {
    const f = flat[t] = { n: 0, mat: new Float32Array(CAP[t] * 16), col: new Float32Array(CAP[t] * 3) }, src = () => f;
    const T = { treeA: trees.A, treeB: trees.B, treeC: trees.C, pine: trees.Pn }[t];
    if (T) {
      const map = t === 'pine' ? tex.pines : tex.atlas, mid = () => [[T.mid[0], simpleWood()], [T.mid[1], leaf(map), 1]], far = () => [[T.far[0], simpleWood()], [T.far[1], leaf(map), 1]];
      lite.add({ src, cap: CAP[t], ...radius([T.wood, T.leaves]), plants: true, main: [[NEAR, BAND, [[T.wood, wood(tex.bark)], [T.leaves, leaf(map), 1]]], [MID, 20, mid()], [1e9, 0, far()]],
        mirror: [[45, 9, mid()], [170, 30, far()]], shadow: [[T.mid[0], new THREE.MeshStandardMaterial()], [T.mid[1], leafMaterial(U, map)]] });
    } else {
      const bush_ = t === 'bush', g = bush_ ? [bush(3), bush(3, 9)] : [rock(8), rock(8, 1)], mt = () => (bush_ ? leaf(tex.atlas) : stone()), p = (i) => [[g[i], mt(), bush_ ? 1 : 0]];
      lite.add({ src, cap: CAP[t], ...radius([g[0]]), plants: true, main: [[NEAR, BAND, p(0)], [1e9, 0, p(1)]], mirror: [[110, 25, p(1)]], shadow: [[g[bush_ ? 0 : 1], bush_ ? leafMaterial(U, tex.atlas) : new THREE.MeshStandardMaterial()]] });
    }
  }
}
function fill(chunks) {
  for (const t of VEG) {
    const f = flat[t]; f.n = 0;
    for (const c of chunks.values()) for (const it of c.inst[t]) {
      if (f.n >= CAP[t]) break;
      M4.compose(P3.set(it.x, it.y, it.z), QT.setFromAxisAngle(UP, it.rot), S3.set(it.s, it.s * (t === 'rock' ? 0.8 : 1), it.s)).toArray(f.mat, f.n * 16);
      COL.setRGB(it.tint[0], it.tint[1], it.tint[2], THREE.SRGBColorSpace).toArray(f.col, f.n * 3); f.n++;
    }
  }
}

/* ---------- grass: tufts on a grid that follows the camera, placed and bent in the vertex shader ---------- */
// lite: a smaller patch, nearly as dense and full right up to its edge, whose size can still be turned down while playing (mesh.userData.size).
function makeGrass(U, lite) {
  const q = new URLSearchParams(location.search), GN = Number(q.get('grass') || (lite ? 66 : 120)), size = { value: GN }, GS = lite ? 0.45 : 0.40, rnd = rng(31), g = G.make();
  for (let b = 0; b < 7; b++) {
    const a = b / 7 * 6.283 + rnd(), r = b === 0 ? 0 : 0.05 + rnd() * 0.10, hgt = 0.22 + rnd() * 0.22, w = 0.022 + rnd() * 0.012, lean = 0.10 + rnd() * 0.16;
    const cx = Math.cos(a), sx = Math.sin(a), bx = cx * r, bz = sx * r, tx = -sx, tz = cx, i0 = g.p.length / 3;
    const pt = (t, side) => [bx + cx * lean * t * t + tx * side * w * (1 - t * 0.85), hgt * t, bz + sx * lean * t * t + tz * side * w * (1 - t * 0.85)];
    for (const t of [0, 0.4, 0.75]) { G.vtx(g, pt(t, -1), [0, 1, 0], [1, 1, 1]); G.vtx(g, pt(t, 1), [0, 1, 0], [1, 1, 1]); }
    G.vtx(g, pt(1, 0), [0, 1, 0], [1, 1, 1]);
    g.i.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2, i0 + 2, i0 + 3, i0 + 4, i0 + 3, i0 + 5, i0 + 4, i0 + 4, i0 + 5, i0 + 6);
  }
  const base = G.finish(g), geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('normal', base.attributes.normal);
  geo.instanceCount = GN * GN;
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uBio: UBIO, uTime: U.time, uGrassC: U.grassC, uPl: U.pl }); if (lite) sh.uniforms.GN = size;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;uniform vec2 uGrassC;uniform vec3 uPl;varying vec3 vGCol;varying float vGT;
${lite ? 'uniform float GN;' : `const float GN=${GN.toFixed(1)};`}const float GS=${GS.toFixed(3)};
${NOISE}${TERRAIN}`)
      .replace('#include <beginnormal_vertex>', `
float gid=float(gl_InstanceID);vec2 gc=vec2(mod(gid,GN),floor(gid/GN))-GN*.5;
vec2 cell=floor(uGrassC/GS)+gc;vec2 gp=(cell+vec2(hash21(cell),hash21(cell+7.3)))*GS;
float gd=roadD(gp);float gh=terrainH(gp);float ge=.5;
vec3 gn=normalize(vec3(terrainH(gp-vec2(ge,0.))-terrainH(gp+vec2(ge,0.)),2.*ge,terrainH(gp-vec2(0.,ge))-terrainH(gp+vec2(0.,ge))));
float gdist=length(gp-uGrassC);float gr=hash21(cell+3.1);
float gsc=smoothstep(GN*.5*GS,GN*.5*GS*${lite ? '.8' : '.55'},gdist)*smoothstep(RW+.75,RW+1.5,abs(gd)+(gr-.5)*.5)*smoothstep(SEA+1.7,SEA+2.9,gh)*smoothstep(.70,.80,gn.y);
gsc*=(.5+.6*gr*gr+.35*smoothstep(.45,.7,vnoise(gp*.23)))*(.45+.55*smoothstep(RW+1.,RW+5.,abs(gd)));
float ga_=hash21(cell+1.7)*6.283;mat2 grot=mat2(cos(ga_),-sin(ga_),sin(ga_),cos(ga_));
vec3 lp=position;lp.xz=grot*lp.xz;lp*=gsc;
float gw=sin(uTime*1.7+gp.x*.33+gp.y*.27)+.5*sin(uTime*3.9+gp.x*1.1+gp.y*.6);
lp.xz+=vec2(.9,.45)*gw*.55*position.y*position.y*gsc;
vec2 pd=gp-uPl.xz;float pk=smoothstep(1.1,.15,length(pd))*step(abs(uPl.y-gh),.8);                // the board flattens what it rides over
lp.xz+=normalize(pd+1e-4)*pk*position.y*1.2;lp.y*=1.-.6*pk;
vec3 gTrans=vec3(gp.x,gh-.02,gp.y)+lp;
vec3 gca,gcb;biome(gp.y,gca,gcb);float gn1=fbm(gp*.045);
vGCol=S(mix(gca,gcb,smoothstep(.42,.56,gn1))*(.9+.3*gr));vGT=position.y/.5;
vec3 objectNormal=gn;`)
      .replace('#include <begin_vertex>', 'vec3 transformed=gTrans;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGCol;varying float vGT;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb=vGCol*mix(vec3(.30,.34,.28),vec3(.74,.78,.52),vGT);')
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
  };
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.noReflect = true;
  // how far ahead of the camera the patch is centred: on touch, far enough that hardly any of it is wasted behind you
  mesh.userData.ahead = () => (lite ? size.value * GS * 0.42 : 16); mesh.userData.size = n => { size.value = n; geo.instanceCount = n * n; }; mesh.userData.full = GN;
  return mesh;
}
