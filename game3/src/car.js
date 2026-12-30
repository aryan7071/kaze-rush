// Cars, modelled in code: a body lofted through smooth cross-sections from tail to nose, a glasshouse with raked
// screens, pillars and a roof panel, wheel arches, spoked wheels, lamps, bumpers, mirrors, door lines.
// Each car comes as four meshes that share one transform: paint (tinted per car), gloss (glass and chrome),
// trim (tyres, rubber, dark plastic) and lamps (unlit, so they glow after dark).
import * as THREE from 'three';

const lin = v => Math.pow(v, 2.2), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A triangle soup with normals and colours, turned into a geometry at the end.
function buf() {
  const p = [], n = [], c = [];
  const v = (P, N, col) => { p.push(P[0], P[1], P[2]); n.push(N[0], N[1], N[2]); c.push(lin(col[0]), lin(col[1]), lin(col[2])); };
  const b = {
    tri(A, B, C, NA, NB, NC, col) { v(A, NA, col); v(B, NB, col); v(C, NC, col); },
    quad(A, B, C, D, NA, NB, NC, ND, col) { b.tri(A, B, C, NA, NB, NC, col); b.tri(A, C, D, NA, NC, ND, col); },
    flat(A, B, C, D, col) { const N = norm(cross(sub(B, A), sub(D, A))); b.quad(A, B, C, D, N, N, N, N, col); },
    // any three.js geometry, moved into place
    add(g, col, m) { if (m) g.applyMatrix4(m); g = g.index ? g.toNonIndexed() : g; const P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) v([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)], col); },
    box(cx, cy, cz, sx, sy, sz, col, ry) { const g = new THREE.BoxGeometry(sx, sy, sz); if (ry) g.rotateY(ry); g.translate(cx, cy, cz); b.add(g, col); },
    geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g; },
  };
  return b;
}
// Smooth normals for a grid of points P[i][j] that closes on itself in j.
function gridNormals(P) {
  const ni = P.length, nj = P[0].length, N = [];
  for (let i = 0; i < ni; i++) { N.push([]); for (let j = 0; j < nj; j++) {
    const du = sub(P[Math.min(ni - 1, i + 1)][j], P[Math.max(0, i - 1)][j]), dv = sub(P[i][(j + 1) % nj], P[i][(j + nj - 1) % nj]);
    N[i].push(norm(cross(dv, du))); } }
  return N;
}
// One rounded cross-section: a superellipse w wide (half) between y0 and y1, leaning in towards the top by `tumble`.
function ring(z, w, y0, y1, R, pow, tumble) {
  const out = [], yc = (y0 + y1) / 2, hh = (y1 - y0) / 2, e = 2 / pow;
  for (let j = 0; j < R; j++) {
    const a = j / R * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), y = yc + hh * Math.sign(sn) * Math.pow(Math.abs(sn), e);
    const up = clamp((y - yc) / Math.max(hh, 1e-4), 0, 1);
    out.push([w * Math.sign(cs) * Math.pow(Math.abs(cs), e) * (1 - tumble * up * up), y, z]);
  }
  return out;
}

const GLASS = [0.36, 0.47, 0.60], RUBBER = [0.06, 0.06, 0.07], DARK = [0.13, 0.13, 0.15], CHROME = [0.80, 0.82, 0.86], WHITE = [1, 1, 1];
export const CAR_STYLES = [
  // a small tall hatchback
  { L: 3.45, W: 1.52, belt: 0.93, nose: 0.76, tail: 0.90, roof: 1.50, cabR: -1.56, cabF: 0.78, rakeF: 0.74, rakeR: 0.30, wheel: 0.30, wb: 2.25 },
  // a saloon: long bonnet, a boot
  { L: 4.25, W: 1.70, belt: 0.90, nose: 0.70, tail: 0.86, roof: 1.38, cabR: -1.28, cabF: 0.72, rakeF: 0.86, rakeR: 0.80, wheel: 0.32, wb: 2.60 },
  // a one-box van
  { L: 3.70, W: 1.56, belt: 0.98, nose: 0.86, tail: 0.98, roof: 1.84, cabR: -1.80, cabF: 1.36, rakeF: 0.56, rakeR: 0.10, wheel: 0.30, wb: 2.40 },
];

// Returns { paint, gloss, trim, lamps } geometries for one style. The nose points along +z, the wheels stand on y = 0.
export function buildCar(s) {
  const paint = buf(), gloss = buf(), trim = buf(), lamps = buf(), R = 32, HL = s.L / 2, HW = s.W / 2;
  const ease = t => t * t * (3 - 2 * t);
  // the body's own outline: how wide it is in plan, where its top and bottom run in side view
  const plan = z => { const e = clamp((Math.abs(z) / HL - 0.80) / 0.20, 0, 1); return HW * (1 - 0.17 * e * e); };
  const topY = z => z > s.cabF ? s.belt - (s.belt - s.nose) * Math.pow((z - s.cabF) / (HL - s.cabF), 1.7) : z < s.cabR ? s.belt - (s.belt - s.tail) * Math.pow((s.cabR - z) / (HL + s.cabR), 1.7) : s.belt;
  const botY = z => 0.24 + 0.11 * ease(clamp((Math.abs(z) / HL - 0.72) / 0.28, 0, 1));
  // body: sections from tail to nose, drawn in tight at both ends so the corners are round
  { const P = [], NS = 40;
    const zs = [-HL - 0.045, -HL - 0.025]; for (let i = 0; i <= NS; i++) zs.push(-HL + s.L * i / NS); zs.push(HL + 0.025, HL + 0.045);
    zs.forEach((z, i) => { const end = i < 2 ? i : i > zs.length - 3 ? zs.length - 1 - i : 2, k = end === 0 ? 0.80 : end === 1 ? 0.93 : 1, zz = clamp(z, -HL, HL), y0 = botY(zz), y1 = topY(zz), m = (y0 + y1) / 2;
      P.push(ring(z, plan(zz) * k, m - (m - y0) * k, m + (y1 - m) * k, R, 4.4, 0.06)); });
    const N = gridNormals(P);
    for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < R; j++) { const k = (j + 1) % R; paint.quad(P[i][j], P[i][k], P[i + 1][k], P[i + 1][j], N[i][j], N[i][k], N[i + 1][k], N[i + 1][j], WHITE); }
    for (const [row, dir] of [[P[0], -1], [P[P.length - 1], 1]]) { const c = [0, (row[R / 4][1] + row[3 * R / 4][1]) / 2, row[0][2]], Nn = [0, 0, dir];
      for (let j = 0; j < R; j++) { const k = (j + 1) % R; if (dir > 0) paint.tri(c, row[j], row[k], Nn, Nn, Nn, WHITE); else paint.tri(c, row[k], row[j], Nn, Nn, Nn, WHITE); } }
  }
  // the glasshouse: rises from the belt line behind a raked screen, runs flat, falls to the tail
  { const P = [], rise = [], NC = 30, zB = mix(s.cabR, s.cabF, 0.52), top = s.roof - s.belt;
    for (let i = 0; i <= NC; i++) { const z = mix(s.cabR, s.cabF, i / NC), e = Math.min(clamp((s.cabF - z) / s.rakeF, 0, 1), clamp((z - s.cabR) / s.rakeR, 0, 1)), r = e * (2 - e);
      rise.push(r); P.push(ring(z, plan(z) * 0.965, topY(z) - 0.30, s.belt + Math.max(0.012, top * r), R, 5, 0.20)); }
    const N = gridNormals(P);
    for (let i = 0; i < NC; i++) for (let j = 0; j < R; j++) {
      const k = (j + 1) % R, sn = Math.sin((j + 0.5) / R * Math.PI * 2), zm = (P[i][0][2] + P[i + 1][0][2]) / 2; if (sn < -0.9) continue;                 // the underside is inside the body
      const roofPanel = sn > 0.86 && rise[i] > 0.985 && rise[i + 1] > 0.985, corner = sn > 0.60 && sn <= 0.86, pillar = sn <= 0.60 && (Math.abs(zm - zB) < 0.05 || i === 0 || i === NC - 1);
      const sill = P[i][j][1] < topY(zm) + 0.03 && P[i][k][1] < topY(zm) + 0.03;
      const b = roofPanel || corner || pillar || sill ? paint : gloss;
      b.quad(P[i][j], P[i][k], P[i + 1][k], P[i + 1][j], N[i][j], N[i][k], N[i + 1][k], N[i + 1][j], b === paint ? WHITE : GLASS);
    }
    // doors: seams, handles; mirrors on the screen pillars; a dark sill between the wheels and a bright strip under the glass
    for (const sx of [-1, 1]) {
      trim.box(sx * (HW - 0.045), 0.30, 0, 0.06, 0.13, s.wb - s.wheel * 2 - 0.22, DARK);
      gloss.box(sx * plan(0) * 0.955, s.belt + 0.022, (s.cabR + s.cabF) / 2, 0.012, 0.016, s.cabF - s.cabR - 0.5, CHROME);
      for (const z of [zB, s.cabF - 0.12, Math.max(s.cabR + 0.25, zB - 1.0)]) trim.box(sx * (HW + 0.002), mix(botY(z), s.belt, 0.52), z, 0.012, (s.belt - botY(z)) * 0.80, 0.014, DARK);
      for (const z of [zB + 0.16, zB - 0.84]) gloss.box(sx * (HW - 0.004), s.belt - 0.23, z, 0.03, 0.03, 0.15, CHROME);
      trim.box(sx * (HW + 0.02), s.belt + 0.05, s.cabF - 0.10, 0.12, 0.03, 0.04, DARK); paint.box(sx * (HW + 0.10), s.belt + 0.09, s.cabF - 0.10, 0.07, 0.11, 0.16, WHITE); gloss.box(sx * (HW + 0.10), s.belt + 0.09, s.cabF - 0.185, 0.05, 0.085, 0.01, GLASS);
    }
  }
  // wheels: tyre, rim, five spokes, a cap. An arch of shadow and a painted lip over each.
  { const r = s.wheel, tyre = new THREE.LatheGeometry([[r * 0.62, -0.105], [r * 0.90, -0.105], [r, -0.065], [r, 0.065], [r * 0.90, 0.105], [r * 0.62, 0.105]].map(q => new THREE.Vector2(q[0], q[1])), 24);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (HW - 0.085), z = sz * s.wb / 2, M = new THREE.Matrix4().makeRotationZ(-sx * Math.PI / 2).setPosition(x, r, z), at = g => g.applyMatrix4(M);
      trim.add(at(tyre.clone()), RUBBER);
      trim.add(at(new THREE.CylinderGeometry(r * 0.64, r * 0.64, 0.17, 20)), [0.20, 0.21, 0.23]);
      gloss.add(at(new THREE.CylinderGeometry(r * 0.66, r * 0.60, 0.03, 20).translate(0, 0.085, 0)), CHROME);
      for (let i = 0; i < 5; i++) gloss.add(at(new THREE.BoxGeometry(r * 0.17, 0.03, r * 0.56).translate(0, 0.098, r * 0.30).rotateY(i / 5 * Math.PI * 2)), CHROME);
      gloss.add(at(new THREE.CylinderGeometry(r * 0.17, r * 0.20, 0.05, 12).translate(0, 0.105, 0)), [0.9, 0.9, 0.93]);
      const side = new THREE.Matrix4().makeRotationY(sx * Math.PI / 2).setPosition(sx * (HW + 0.003), r, z);
      trim.add(new THREE.CircleGeometry(r + 0.075, 22, 0, Math.PI), [0.03, 0.03, 0.04], side);
      paint.add(new THREE.TorusGeometry(r + 0.085, 0.032, 8, 20, Math.PI), WHITE, new THREE.Matrix4().makeRotationY(sx * Math.PI / 2).setPosition(sx * (HW - 0.004), r, z));
    }
  }
  // nose and tail: lamps, grille, bumpers, plates
  { const nw = plan(HL) * 0.80, zf = HL + 0.047, zr = -HL - 0.047, yl = s.nose - 0.17, yt = s.tail - 0.17, S = (sx, sy, sz, x, y, z) => new THREE.SphereGeometry(1, 14, 10).scale(sx, sy, sz).translate(x, y, z);
    for (const sx of [-1, 1]) {
      gloss.add(S(0.185, 0.115, 0.03, sx * nw * 0.62, yl, zf - 0.012), CHROME); lamps.add(S(0.155, 0.09, 0.035, sx * nw * 0.62, yl, zf), [1.6, 1.55, 1.3]);
      lamps.add(S(0.05, 0.05, 0.03, sx * nw * 0.92, yl - 0.02, zf - 0.03), [1.5, 0.85, 0.2]);
      lamps.add(S(0.15, 0.075, 0.03, sx * nw * 0.66, yt, zr), [1.5, 0.20, 0.16]); lamps.add(S(0.05, 0.05, 0.03, sx * nw * 0.30, yt, zr + 0.004), [1.3, 1.3, 1.3]);
    }
    trim.box(0, yl, zf - 0.005, nw * 0.62, 0.11, 0.03, DARK); for (let i = 0; i < 3; i++) gloss.box(0, yl - 0.035 + i * 0.035, zf + 0.012, nw * 0.58, 0.012, 0.01, CHROME);
    for (const [z, d] of [[zf, 1], [zr, -1]]) { trim.add(new THREE.CapsuleGeometry(0.075, plan(HL) * 1.72, 4, 12).rotateZ(Math.PI / 2).scale(1, 1, 0.8).translate(0, 0.40, z - d * 0.035), DARK);
      trim.box(0, 0.42, z + d * 0.03, 0.34, 0.12, 0.012, [0.96, 0.96, 0.94]); }
    trim.box(0, 0.30, zr + 0.05, 0.9, 0.05, 0.05, DARK); gloss.add(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10).rotateX(Math.PI / 2).translate(-nw * 0.55, 0.27, zr + 0.02), CHROME);
  }
  return { paint: paint.geo(), gloss: gloss.geo(), trim: trim.geo(), lamps: lamps.geo() };
}
// Loose parts for a car that has been hit: a wheel, and a body panel.
export function buildParts() {
  const w = buf(), p = buf(), r = 0.30;
  w.add(new THREE.LatheGeometry([[r * 0.62, -0.105], [r * 0.90, -0.105], [r, -0.065], [r, 0.065], [r * 0.90, 0.105], [r * 0.62, 0.105]].map(q => new THREE.Vector2(q[0], q[1])), 20).rotateZ(Math.PI / 2).translate(0, r, 0), RUBBER);
  w.add(new THREE.CylinderGeometry(r * 0.64, r * 0.64, 0.18, 16).rotateZ(Math.PI / 2).translate(0, r, 0), CHROME);
  const P = []; for (let i = 0; i <= 6; i++) { P.push([]); for (let j = 0; j <= 6; j++) P[i].push([0.06 * Math.sin(j / 6 * Math.PI), 0.1 + j / 6 * 0.7, -0.45 + i / 6 * 0.9]); }
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { p.flat(P[i][j], P[i][j + 1], P[i + 1][j + 1], P[i + 1][j], WHITE); p.flat(P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1], [0.2, 0.2, 0.22]); }
  return { wheel: w.geo(), panel: p.geo() };
}
