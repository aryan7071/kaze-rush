// Scenery: what stands beside the road. A Japanese countryside and its small towns, built from boxes and roof
// prisms into one mesh per chunk, plus a second, unlit mesh for everything that glows (windows, lamps, signs, lanterns).
// Nothing here is loaded from a file: every shape is made in code.
import * as G from './geo.js';
import * as W from './world.js';

// A frame standing at (x, y, z), turned by yaw about the vertical: local (across, up, along) -> world.
const frame = (x, y, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c]; };
function box(g, T, cx, cy, cz, sx, sy, sz, col) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
  const q = (a, b, c, d) => G.quad(g, T(a[0], a[1], a[2]), T(b[0], b[1], b[2]), T(c[0], c[1], c[2]), T(d[0], d[1], d[2]), col);
  q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
}
// A roof or a tapering block: a rectangle (sx0, sz0) at height y0 narrowing to (sx1, sz1) at y1. With sz1 near 0 it is a gable.
function frust(g, T, cx, cz, y0, y1, sx0, sz0, sx1, sz1, col) {
  const P = (sx, sz, y, i) => T(cx + (i === 1 || i === 2 ? sx : -sx) / 2, y, cz + (i < 2 ? sz : -sz) / 2);
  const a = [0, 1, 2, 3].map(i => P(sx0, sz0, y0, i)), b = [0, 1, 2, 3].map(i => P(sx1, sz1, y1, i));
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; G.quad(g, a[i], a[j], b[j], b[i], col); }
  G.quad(g, b[0], b[1], b[2], b[3], col);
}
// A round post, ball or drum standing in a frame: radius at each height.
const lathe = (g, T, cx, cz, prof, seg, col) => G.tube(g, prof.map(p => T(cx, p[1], cz)), t => { const f = t * (prof.length - 1), i = Math.min(prof.length - 2, Math.floor(f)), r = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * (f - i); return [r, r]; }, seg, col);
const ball = (g, T, cx, cy, cz, r, col) => lathe(g, T, cx, cz, [0, 0.2, 0.4, 0.6, 0.8, 1].map(t => { const a = -Math.PI / 2 + t * Math.PI; return [Math.max(0.01, r * Math.cos(a)), cy + r * Math.sin(a)]; }), 10, col);

const WALLS = [[0.93, 0.90, 0.82], [0.88, 0.84, 0.74], [0.78, 0.70, 0.58], [0.95, 0.93, 0.90], [0.70, 0.76, 0.78]];
const ROOFS = [[0.20, 0.22, 0.28], [0.26, 0.27, 0.32], [0.30, 0.20, 0.18], [0.16, 0.26, 0.30], [0.42, 0.30, 0.20]];
const WOOD = [0.36, 0.25, 0.18], DARKWOOD = [0.20, 0.14, 0.11], STONE = [0.56, 0.56, 0.54], RED = [0.84, 0.17, 0.10], INK = [0.08, 0.08, 0.10], SNOW = [0.96, 0.98, 1.0], METAL = [0.55, 0.58, 0.62];
const WARM = [2.2, 1.55, 0.75], COOL = [1.5, 1.9, 2.2], PAPER = [2.3, 1.9, 1.3];
const SIGNS = [[0.2, 1.6, 1.0], [2.2, 0.5, 0.8], [0.4, 1.0, 2.4], [2.3, 1.5, 0.3], [1.5, 0.6, 2.2]];
const BANNERS = [[0.90, 0.22, 0.20], [0.20, 0.45, 0.85], [0.95, 0.75, 0.15], [0.20, 0.65, 0.40], [0.95, 0.95, 0.95], [0.85, 0.35, 0.65]];
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];

// A lit window: a pane that glows, a frame round it and a lattice across it.
function win(g, gl, T, x, y, z, w, hgt, light, bars) {
  box(g, T, x, y, z - 0.02, w + 0.16, hgt + 0.16, 0.06, DARKWOOD); box(gl, T, x, y, z + 0.02, w, hgt, 0.04, light);
  for (let i = 1; i < (bars || 0); i++) box(g, T, x - w / 2 + w * i / bars, y, z + 0.05, 0.045, hgt, 0.03, DARKWOOD);
  if (bars) box(g, T, x, y, z + 0.05, w, 0.045, 0.03, DARKWOOD);
}
// A house: plaster walls on a stone footing, timber posts, a heavy tiled roof with deep eaves, lit paper windows, a veranda.
function house(g, gl, T, rnd, o) {
  const w = o.w, d = o.d, hgt = o.two ? 5.3 : 2.9, wall = o.wall, roof = o.snow ? SNOW : o.roof, rh = 1.5 + w * 0.09;
  box(g, T, 0, -1.6, 0, w + 0.4, 3.6, d + 0.4, STONE);
  box(g, T, 0, hgt / 2 + 0.2, 0, w, hgt, d, wall);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, T, sx * w / 2, hgt / 2 + 0.2, sz * d / 2, 0.22, hgt, 0.22, DARKWOOD);
  box(g, T, 0, hgt + 0.1, 0, w + 0.1, 0.24, d + 0.1, DARKWOOD); box(g, T, 0, 0.32, 0, w + 0.1, 0.24, d + 0.1, DARKWOOD);
  if (o.two) { box(g, T, 0, 2.95, 0, w + 1.5, 0.1, d + 1.5, DARKWOOD); frust(g, T, 0, 0, 3.0, 3.55, w + 1.5, d + 1.5, w + 0.1, d + 0.1, roof); }   // a skirt of roof between the floors
  box(g, T, 0, hgt + 0.26, 0, w + 1.7, 0.1, d + 1.9, DARKWOOD);
  frust(g, T, 0, 0, hgt + 0.31, hgt + 0.31 + rh, w + 1.7, d + 1.9, o.hip ? w * 0.5 : w + 1.7, 0.08, roof);
  box(g, T, 0, hgt + 0.36 + rh, 0, (o.hip ? w * 0.5 : w + 1.7) + 0.3, 0.2, 0.34, o.snow ? SNOW : INK);
  // front: a sliding door, windows either side, a veranda with its own little roof
  const zf = d / 2 + 0.03, light = rnd() < 0.8 ? WARM : PAPER;
  box(g, T, 0, 0.26, d / 2 + 0.75, w * 0.86, 0.16, 1.4, WOOD);
  box(g, T, 0, 1.3, zf, 1.5, 2.0, 0.07, DARKWOOD); box(gl, T, -0.36, 1.35, zf + 0.04, 0.6, 1.7, 0.03, PAPER); box(gl, T, 0.36, 1.35, zf + 0.04, 0.6, 1.7, 0.03, PAPER);
  const nw = w > 8 ? 2 : 1;
  for (const s of [-1, 1]) for (let i = 0; i < nw; i++) win(g, gl, T, s * (1.75 + i * 1.9 + (w - 6) * 0.12), 1.55, zf, 1.3, 1.1, light, 3);
  if (o.two) for (let i = 0; i < 3; i++) win(g, gl, T, (i - 1) * w * 0.3, 4.3, zf, 1.2, 0.95, rnd() < 0.6 ? light : [0.5, 0.55, 0.65], 2);
  for (const s of [-1, 1]) win(g, gl, T, s * 1.6, 1.6, -zf, 1.2, 1.0, rnd() < 0.5 ? light : [0.5, 0.55, 0.65], 2);
  for (const s of [-1, 1]) box(g, T, s * w * 0.4, 1.25, d / 2 + 1.35, 0.14, 2.1, 0.14, DARKWOOD);
  box(g, T, 0, 2.38, d / 2 + 0.85, w * 0.92, 0.08, 1.5, DARKWOOD); frust(g, T, 0, d / 2 + 0.85, 2.42, 2.72, w * 0.92, 1.5, w * 0.92, 0.3, roof);
  if (o.chimney) box(g, T, w * 0.28, hgt + rh * 0.8, -d * 0.15, 0.5, 1.4, 0.5, STONE);
}
// A corner shop: a flat roof, a wall of bright glass, a glowing sign band, an awning, crates out front.
function shop(g, gl, T, rnd, o) {
  const w = o.w, d = o.d, hgt = 3.3, sign = pick(rnd, SIGNS), wall = pick(rnd, [[0.92, 0.92, 0.90], [0.80, 0.82, 0.84], [0.90, 0.86, 0.78]]);
  box(g, T, 0, -1.6, 0, w + 0.3, 3.6, d + 0.3, STONE); box(g, T, 0, hgt / 2 + 0.2, 0, w, hgt, d, wall);
  box(g, T, 0, hgt + 0.38, 0, w + 0.2, 0.36, d + 0.2, [0.3, 0.32, 0.36]);
  const zf = d / 2 + 0.03;
  box(gl, T, 0, 1.45, zf, w - 1.0, 2.1, 0.05, [1.25, 1.4, 1.42]);                                               // the shop floor, lit bright
  for (let i = 0; i <= 4; i++) box(g, T, -(w - 1) / 2 + (w - 1) * i / 4, 1.45, zf + 0.04, 0.09, 2.2, 0.05, METAL);
  box(g, T, 0, 0.36, zf + 0.04, w - 1, 0.1, 0.05, METAL); box(g, T, 0, 2.54, zf + 0.04, w - 1, 0.1, 0.05, METAL);
  box(gl, T, 0, 3.0, zf + 0.08, w - 0.4, 0.62, 0.1, sign);                                                    // the sign band, with a row of pale blocks for lettering
  for (let i = 0; i < 5; i++) box(gl, T, (i - 2) * 0.62, 3.0, zf + 0.15, 0.4, 0.34, 0.03, [2.4, 2.4, 2.4]);
  const aw = pick(rnd, BANNERS);
  for (let i = 0; i < 8; i++) { const x = -w / 2 + 0.5 + (w - 1) * (i + 0.5) / 8; G.quad(g, T(x - (w - 1) / 16, 2.62, zf), T(x + (w - 1) / 16, 2.62, zf), T(x + (w - 1) / 16, 2.25, zf + 1.1), T(x - (w - 1) / 16, 2.25, zf + 1.1), i % 2 ? aw : [0.96, 0.96, 0.94]); G.quad(g, T(x + (w - 1) / 16, 2.61, zf), T(x - (w - 1) / 16, 2.61, zf), T(x - (w - 1) / 16, 2.24, zf + 1.1), T(x + (w - 1) / 16, 2.24, zf + 1.1), i % 2 ? aw : [0.9, 0.9, 0.88]); }
  for (let i = 0; i < 3; i++) box(g, T, -w / 2 + 0.6 + i * 0.62, 0.52, zf + 0.6, 0.55, 0.42 + 0.3 * (i % 2), 0.5, pick(rnd, [[0.75, 0.55, 0.30], [0.30, 0.50, 0.75], [0.80, 0.30, 0.25]]));
  box(g, T, w * 0.3, hgt + 0.9, -d * 0.2, 1.3, 0.7, 1.0, METAL);                                              // the air conditioning on the roof
  if (rnd() < 0.7) { box(g, T, w / 2 + 0.25, 3.4, zf - 0.4, 0.12, 2.6, 0.12, METAL); box(gl, T, w / 2 + 0.25, 4.1, zf - 0.4, 0.2, 1.5, 0.72, pick(rnd, SIGNS)); }   // a standing sign on the corner
  vending(g, gl, T, w / 2 - 0.7, zf + 0.45, rnd); if (rnd() < 0.6) vending(g, gl, T, w / 2 - 1.85, zf + 0.45, rnd);
}
function vending(g, gl, T, x, z, rnd) {
  const c = pick(rnd, [[0.86, 0.16, 0.14], [0.16, 0.36, 0.78], [0.94, 0.94, 0.92], [0.12, 0.55, 0.42]]);
  box(g, T, x, 1.1, z, 1.0, 1.85, 0.72, c); box(gl, T, x, 1.42, z + 0.365, 0.82, 0.9, 0.02, [1.9, 2.0, 2.1]);
  for (let i = 0; i < 4; i++) box(gl, T, x - 0.3 + i * 0.2, 0.82, z + 0.37, 0.1, 0.07, 0.02, pick(rnd, SIGNS));
  box(g, T, x, 0.42, z + 0.37, 0.6, 0.16, 0.02, INK);
}
// A gate: two round posts, a tie beam, and a long lintel with a dark cap that stands proud at both ends.
function torii(g, T, half, hgt, r, col) {
  for (const s of [-1, 1]) { lathe(g, T, s * half, 0, [[r * 1.15, -1.2], [r * 1.15, 0.5], [r, 0.6], [r * 0.9, hgt]], 10, col); lathe(g, T, s * half, 0, [[r * 1.5, -0.1], [r * 1.5, 0.45]], 10, INK); }
  box(g, T, 0, hgt * 0.80, 0, half * 2 + r * 5, r * 1.3, r * 1.1, col);
  box(g, T, 0, hgt + r * 0.7, 0, half * 2 + r * 9, r * 1.5, r * 1.7, col); box(g, T, 0, hgt + r * 1.75, 0, half * 2 + r * 10.5, r * 0.6, r * 2.1, INK);
  box(g, T, 0, hgt * 0.9 + r * 0.35, 0, r * 2.6, hgt * 0.2 - r * 0.6, r * 0.5, INK);
}
function stoneLantern(g, gl, T, x, z, s) {
  box(g, T, x, 0.1 * s, z, 0.7 * s, 0.3 * s, 0.7 * s, STONE); box(g, T, x, 0.75 * s, z, 0.26 * s, 1.1 * s, 0.26 * s, STONE); box(g, T, x, 1.35 * s, z, 0.62 * s, 0.14 * s, 0.62 * s, STONE);
  box(gl, T, x, 1.63 * s, z, 0.36 * s, 0.4 * s, 0.36 * s, WARM); for (const a of [-1, 1]) for (const b of [-1, 1]) box(g, T, x + a * 0.19 * s, 1.63 * s, z + b * 0.19 * s, 0.08 * s, 0.42 * s, 0.08 * s, STONE);
  frust(g, T, x, z, 1.84 * s, 2.14 * s, 0.9 * s, 0.9 * s, 0.16 * s, 0.16 * s, STONE); box(g, T, x, 2.2 * s, z, 0.14 * s, 0.16 * s, 0.14 * s, STONE);
}
// A small shrine: a gate, two lanterns, steps, and a hall under a roof far too big for it.
function shrine(g, gl, T, rnd, o) {
  const wall = [0.50, 0.30, 0.20], roof = o.snow ? SNOW : [0.20, 0.30, 0.28];
  box(g, T, 0, -1.6, -1, 6.6, 3.6, 6.0, STONE); box(g, T, 0, 0.35, 1.6, 2.4, 0.3, 1.0, STONE); box(g, T, 0, 0.2, 2.3, 2.8, 0.2, 0.8, STONE);
  box(g, T, 0, 1.75, -1.2, 4.0, 2.7, 3.2, wall); for (const s of [-1, 1]) for (const z of [-2.8, 0.4]) lathe(g, T, s * 2.0, z, [[0.16, 0.2], [0.16, 3.1]], 8, RED);
  win(g, gl, T, 0, 1.6, 0.43, 1.7, 1.9, PAPER, 4);
  box(g, T, 0, 3.2, -1.2, 6.6, 0.12, 5.6, DARKWOOD); frust(g, T, 0, -1.2, 3.26, 4.3, 6.6, 5.6, 3.4, 0.6, roof); frust(g, T, 0, -1.2, 4.3, 5.3, 3.4, 2.4, 3.6, 0.1, roof);
  box(g, T, 0, 5.36, -1.2, 4.2, 0.2, 0.36, o.snow ? SNOW : [0.75, 0.62, 0.25]);
  const Tg = (x, y, z) => T(x, y, z + 6.2); torii(g, Tg, 1.7, 3.6, 0.17, RED);
  stoneLantern(g, gl, T, -2.3, 3.6, 1); stoneLantern(g, gl, T, 2.3, 3.6, 1);
  for (let i = 0; i < 5; i++) box(g, T, 0, 0.06, 3.1 + i * 0.75, 1.5, 0.1, 0.6, STONE);                         // stepping stones to the road
}
// A pagoda: storeys that shrink as they climb, each under a wide roof, and a spire.
function pagoda(g, gl, T, n, s, snow) {
  box(g, T, 0, -1.5, 0, 7.4 * s, 3.6, 7.4 * s, STONE); let y = 0.3;
  for (let i = 0; i < n; i++) {
    const b = (5.2 - i * 0.62) * s, hh = 2.5 * s;
    box(g, T, 0, y + hh / 2, 0, b, hh, b, i % 2 ? [0.93, 0.90, 0.84] : RED); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, T, sx * b / 2, y + hh / 2, sz * b / 2, 0.22 * s, hh, 0.22 * s, DARKWOOD);
    for (const q of [0, 1, 2, 3]) { const Tq = (x, yy, z) => q === 0 ? T(x, yy, z) : q === 1 ? T(z, yy, -x) : q === 2 ? T(-x, yy, -z) : T(-z, yy, x); box(gl, Tq, 0, y + hh * 0.5, b / 2 + 0.03, b * 0.3, hh * 0.42, 0.04, WARM); }
    y += hh; box(g, T, 0, y + 0.05, 0, b + 3.2 * s, 0.1, b + 3.2 * s, DARKWOOD); frust(g, T, 0, 0, y + 0.1, y + 1.0 * s, b + 3.2 * s, b + 3.2 * s, b - 0.5 * s, b - 0.5 * s, snow ? SNOW : [0.18, 0.22, 0.26]); y += 1.0 * s;
  }
  lathe(g, T, 0, 0, [[0.22 * s, y], [0.16 * s, y + 2.2 * s], [0.34 * s, y + 2.4 * s], [0.04, y + 4.4 * s]], 8, [0.80, 0.66, 0.24]);
}
// A castle keep on a great stone base: white walls, tier on tier of dark roofs, gables over the top.
function castle(g, gl, T, s, snow) {
  const roof = snow ? SNOW : [0.20, 0.24, 0.30];
  frust(g, T, 0, 0, -4, 8 * s, 22 * s, 19 * s, 17 * s, 14.5 * s, [0.50, 0.50, 0.49]); let y = 8 * s;
  const tiers = [[15, 12.5], [11.5, 9.5], [8, 6.5]];
  tiers.forEach(([w, d], i) => {
    const hh = 4.2 * s; box(g, T, 0, y + hh / 2, 0, w * s, hh, d * s, [0.95, 0.95, 0.93]); box(g, T, 0, y + 0.3 * s, 0, w * s + 0.1, 0.6 * s, d * s + 0.1, [0.25, 0.25, 0.27]);
    for (const q of [0, 2]) { const Tq = (x, yy, z) => q ? T(-x, yy, -z) : T(x, yy, z); for (let j = -1; j <= 1; j++) box(gl, Tq, j * w * s * 0.27, y + hh * 0.6, d * s / 2 + 0.04, 0.9 * s, 1.2 * s, 0.05, WARM); }
    y += hh; box(g, T, 0, y + 0.06, 0, (w + 3.4) * s, 0.12, (d + 3.4) * s, [0.14, 0.15, 0.18]);
    const top = i === tiers.length - 1;
    frust(g, T, 0, 0, y + 0.12, y + (top ? 3.0 : 1.6) * s, (w + 3.4) * s, (d + 3.4) * s, top ? (w + 1) * s : (w - 1.6) * s, top ? 0.1 : (d - 1.6) * s, roof); y += (top ? 3.0 : 1.6) * s;
  });
  for (const sx of [-1, 1]) box(g, T, sx * 4.2 * s, y + 0.4 * s, 0, 0.5 * s, 1.0 * s, 0.4 * s, [0.85, 0.70, 0.22]);
}
// A row of paper lanterns on a line between short posts.
function lanternRow(g, gl, T, len, rnd) {
  for (const z of [0, len]) lathe(g, T, 0, z, [[0.07, -0.3], [0.06, 2.9]], 6, DARKWOOD);
  const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(T(0, 2.85 - Math.sin(t * Math.PI) * 0.4, t * len)); }
  G.tube(g, pts, () => [0.015, 0.015], 4, INK);
  for (let i = 1; i < 8; i++) { const t = i / 8, y = 2.85 - Math.sin(t * Math.PI) * 0.4 - 0.3; ball(gl, T, 0, y, t * len, 0.2, i % 2 ? [2.4, 0.7, 0.5] : PAPER); box(g, T, 0, y + 0.22, t * len, 0.14, 0.05, 0.14, INK); box(g, T, 0, y - 0.22, t * len, 0.14, 0.05, 0.14, INK); }
}
// A tall cloth banner on a pole, the kind that stands outside shops and along festival roads.
function banner(g, T, x, z, rnd) {
  const c = pick(rnd, BANNERS); lathe(g, T, x, z, [[0.03, -0.3], [0.025, 3.3]], 5, [0.85, 0.85, 0.85]); box(g, T, x + 0.28, 3.22, z, 0.6, 0.03, 0.03, [0.85, 0.85, 0.85]);
  box(g, T, x + 0.3, 2.25, z, 0.5, 1.9, 0.02, c); for (let i = 0; i < 3; i++) box(g, T, x + 0.3, 2.85 - i * 0.55, z + 0.012, 0.26, 0.3, 0.012, c[0] > 0.9 && c[1] > 0.9 ? RED : [0.98, 0.98, 0.96]);
}
function busStop(g, gl, T, rnd) {
  box(g, T, 0, 0.08, 0, 3.4, 0.16, 1.7, STONE); for (const s of [-1, 1]) for (const z of [-0.7, 0.7]) box(g, T, s * 1.55, 1.2, z, 0.1, 2.3, 0.1, METAL);
  box(g, T, 0, 2.4, 0, 3.6, 0.1, 2.0, [0.25, 0.42, 0.60]); box(g, T, 0, 1.2, -0.72, 3.1, 2.0, 0.05, [0.78, 0.86, 0.90]);
  box(g, T, 0, 0.55, -0.35, 2.4, 0.08, 0.45, WOOD); for (const s of [-1, 1]) box(g, T, s * 1.0, 0.33, -0.35, 0.08, 0.4, 0.4, METAL);
  lathe(g, T, 2.3, 0.5, [[0.04, 0], [0.04, 2.5]], 6, METAL); lathe(g, T, 2.3, 0.5, [[0.01, 2.5], [0.32, 2.56], [0.32, 2.62], [0.01, 2.68]], 12, [0.2, 0.45, 0.8]); box(gl, T, 2.3, 1.9, 0.5, 0.4, 0.6, 0.05, [1.8, 1.8, 1.7]);
}
function snowman(g, T, x, z, s) {
  ball(g, T, x, 0.42 * s, z, 0.5 * s, SNOW); ball(g, T, x, 1.12 * s, z, 0.36 * s, SNOW); ball(g, T, x, 1.62 * s, z, 0.25 * s, SNOW);
  box(g, T, x, 1.64 * s, z + 0.27 * s, 0.06 * s, 0.06 * s, 0.2 * s, [0.95, 0.5, 0.1]); for (const e of [-1, 1]) box(g, T, x + e * 0.09 * s, 1.72 * s, z + 0.22 * s, 0.05 * s, 0.05 * s, 0.05 * s, INK);
  lathe(g, T, x, z, [[0.3 * s, 1.84 * s], [0.3 * s, 1.87 * s], [0.18 * s, 1.88 * s], [0.18 * s, 2.12 * s], [0.01, 2.13 * s]], 10, INK); box(g, T, x, 1.36 * s, z, 0.62 * s, 0.1 * s, 0.62 * s, RED);
}
const hayBale = (g, T, x, z) => { G.tube(g, [T(x - 0.75, 0.62, z), T(x - 0.74, 0.62, z), T(x + 0.74, 0.62, z), T(x + 0.75, 0.62, z)], t => (t < 0.01 || t > 0.99 ? [0.02, 0.02] : [0.65, 0.65]), 12, [0.86, 0.72, 0.36]); };

// What each biome puts by the road. lots: how often a plot is built on; kinds: what gets built there.
const PLAN = [
  { lots: 0.30, kinds: ['farm', 'farm', 'house'], fence: 0.6, hay: 4, gate: 0, town: 0 },                              // meadow: farms, fences, hay
  { lots: 0.40, kinds: ['house', 'shop', 'house'], fence: 0, hay: 0, gate: 0, town: 0.4 },                             // storm: a fishing village
  { lots: 0.50, kinds: ['shrine', 'house', 'tea', 'house'], fence: 0, hay: 0, gate: 0.6, town: 0.2, rows: 0.8, flags: 0.5, far: 'pagoda' },   // sakura: a festival road
  { lots: 0.45, kinds: ['house', 'house', 'shrine'], fence: 0, hay: 0, gate: 0.15, town: 0.2, snow: true, snowmen: 3 }, // snow
  { lots: 0.35, kinds: ['shrine', 'house', 'tea'], fence: 0, hay: 0, gate: 0.45, town: 0, lanterns: 0.8, far: 'pagoda' },                    // cedar: shrines in the woods
  { lots: 0.90, kinds: ['shop', 'two', 'house', 'shop', 'two'], fence: 0, hay: 0, gate: 0, town: 1, rows: 0.5, flags: 0.8 },                 // night: a town with its lights on
  { lots: 0.50, kinds: ['house', 'shrine', 'tea', 'farm'], fence: 0.3, hay: 2, gate: 0.4, town: 0.2, rows: 0.3, far: 'pagoda' },             // autumn
  { lots: 0.75, kinds: ['shop', 'two', 'house', 'two'], fence: 0, hay: 0, gate: 0.1, town: 0.8, flags: 0.5 },                                // dusk: the edge of the city
];

// Builds the scenery for chunk k. bi: its biome. Returns { geo, glow, col: [x, z, r] to bump into, keep: [x, z, r] where nothing should grow }.
export function build(k, z0, bi, rnd) {
  const g = G.make(), gl = G.make(), col = [], keep = [], plan = PLAN[bi], RW = W.RW, yawAt = z => Math.atan(W.roadDX(z));
  const at = (d, z, turn) => { const x = W.laneX(d, z); return frame(x, W.h(x, z), z, yawAt(z) + (turn || 0)); };
  // Tries to clear a plot w wide and d deep, facing the road from side sgn at z. Returns its frame, or null if the ground will not take it.
  function plot(sgn, z, w, d, back) {
    const dc = sgn * (RW + 4.2 + (back || 0) + d / 2), x = W.laneX(dc, z), yaw = yawAt(z) - sgn * Math.PI / 2, T0 = frame(x, 0, z, yaw);
    let lo = 1e9, hi = -1e9;
    for (const a of [-1, 0, 1]) for (const b of [-1, 1]) { const p = T0(a * w / 2, 0, b * (d / 2 + (b > 0 ? 1.6 : 0))), y = W.h(p[0], p[2]); lo = Math.min(lo, y); hi = Math.max(hi, y); if (W.roadDist(p[0], p[2]) < RW + 1.9) return null; }
    if (hi - lo > 2.4 || lo < W.SEA + 3.2) return null;
    if (keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2] + Math.hypot(w, d) / 2)) return null;
    keep.push([x, z, Math.hypot(w, d) / 2 + 1.5]);
    const n = Math.max(1, Math.round(w / d)); for (let i = 0; i < n; i++) { const p = T0((i - (n - 1) / 2) * (w / n), 0, 0); col.push([p[0], p[2], Math.min(w, d) / 2 + 0.25]); }
    return frame(x, hi + 0.05, z, yaw);
  }
  const edge = s => RW + (s > 0 ? 1.7 : 2.6);          // the sea side keeps clear of the crash barrier
  if (k >= 0) {
    // plots down both sides of the road
    for (const sgn of [1, -1]) for (let z = z0 + 9 + rnd() * 6; z < z0 + W.CHUNK - 8; z += 15 + rnd() * 9) {
      if (rnd() > plan.lots) continue;
      const kind = pick(rnd, plan.kinds), snow = !!plan.snow;
      if (kind === 'shop') { const w = 8 + rnd() * 3, T = plot(sgn, z, w, 6, 0.5); if (T) shop(g, gl, T, rnd, { w, d: 6 }); }
      else if (kind === 'shrine') { const T = plot(sgn, z, 7.5, 13, 0); if (T) shrine(g, gl, (x, y, zz) => T(x, y, zz - 1.5), rnd, { snow }); }
      else { const two = kind === 'two', w = (kind === 'tea' ? 5.5 : 7) + rnd() * 3.5, d = 5 + rnd() * 1.6, T = plot(sgn, z, w, d, 1 + rnd() * 5);
        if (T) house(g, gl, T, rnd, { w, d, two, hip: kind === 'farm' || rnd() < 0.3, snow, chimney: kind === 'farm', wall: kind === 'farm' ? pick(rnd, [WALLS[2], WALLS[1]]) : pick(rnd, WALLS), roof: kind === 'farm' ? pick(rnd, [ROOFS[4], ROOFS[2]]) : pick(rnd, ROOFS) }); }
    }
    // a gate over the road
    if (k > 0 && k % (W.FIN / W.CHUNK) > 1 && rnd() < plan.gate) { const z = z0 + 30 + rnd() * 30, T = at(0, z, 0); torii(g, T, RW + 1.1, 6.6, 0.3, RED); for (const s of [-1, 1]) { const p = T(s * (RW + 1.1), 0, 0); col.push([p[0], p[2], 0.42]); } }
    // a lamp on every utility pole, leaning out over the road
    for (let z = z0; z < z0 + W.CHUNK; z += 40) { const T = at(RW + 3.4, z, 0); box(g, T, -0.85, 6.3, 0, 1.8, 0.07, 0.07, METAL); box(g, T, -1.7, 6.24, 0, 0.62, 0.12, 0.26, METAL); box(gl, T, -1.7, 6.16, 0, 0.5, 0.05, 0.2, [2.3, 2.1, 1.6]); }
    // marker posts down both edges, a reflector on each
    for (let z = z0 + 5; z < z0 + W.CHUNK; z += 20) for (const s of [-1, 1]) { const T = at(s * (RW + 0.75), z, 0); box(g, T, 0, 0.42, 0, 0.09, 0.95, 0.09, [0.95, 0.95, 0.95]); box(gl, T, 0, 0.74, -0.05, 0.07, 0.12, 0.02, s > 0 ? [2.6, 1.3, 0.3] : [2.2, 2.2, 2.2]); }
    if (rnd() < (plan.rows || 0)) for (const s of [-1, 1]) { const z = z0 + 6 + rnd() * 20; for (let i = 0; i < 3; i++) lanternRow(g, gl, at(s * edge(s), z + i * 9, 0), 9, rnd); }
    if (rnd() < (plan.flags || 0)) { const s = rnd() < 0.5 ? 1 : -1, z = z0 + 10 + rnd() * 40; for (let i = 0; i < 5; i++) banner(g, at(s * edge(s), z + i * 2.6, s > 0 ? 0 : Math.PI), 0, 0, rnd); }
    if (rnd() < (plan.lanterns || 0)) for (let i = 0; i < 4; i++) { const s = i % 2 ? 1 : -1, z = z0 + 8 + i * 17 + rnd() * 6; stoneLantern(g, gl, at(s * edge(s), z, 0), 0, 0, 1.15); }
    if (rnd() < plan.town * 0.6) { const z = z0 + 12 + rnd() * 50, T = at(RW + 2.3, z, -Math.PI / 2); busStop(g, gl, T, rnd); const p = T(0, 0, 0); col.push([p[0], p[2], 1.2]); keep.push([p[0], p[2], 3]); }
    if (rnd() < plan.town * 0.7) { const s = rnd() < 0.5 ? 1 : -1, z = z0 + 10 + rnd() * 60, T = at(s * (edge(s) + 0.2), z, -s * Math.PI / 2); vending(g, gl, T, 0, 0, rnd); if (rnd() < 0.5) vending(g, gl, T, 1.15, 0, rnd); const p = T(0.5, 0, 0); col.push([p[0], p[2], 0.8]); }
    // a wooden fence along the pasture
    if (rnd() < plan.fence) { const s = rnd() < 0.5 ? 1 : -1, za = z0 + rnd() * 20, zb = za + 30 + rnd() * 25, d = s * (RW + 2.4), rails = [[], []];
      for (let z = za; z <= zb; z += 2.5) { const T = at(d, z, 0); box(g, T, 0, 0.5, 0, 0.13, 1.2, 0.13, WOOD); rails[0].push(T(0, 0.55, 0)); rails[1].push(T(0, 0.95, 0)); }
      for (const r of rails) G.tube(g, r, () => [0.035, 0.06], 4, WOOD); }
    for (let i = 0; i < (plan.hay || 0); i++) { const s = rnd() < 0.5 ? 1 : -1, z = z0 + rnd() * W.CHUNK, d = s * (RW + 5 + rnd() * 22), x = W.laneX(d, z); if (W.h(x, z) > W.SEA + 3 && !keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2])) { hayBale(g, frame(x, W.h(x, z), z, rnd() * 6.28), 0, 0); col.push([x, z, 0.8]); keep.push([x, z, 1.6]); } }
    for (let i = 0; i < (plan.snowmen || 0); i++) { const s = rnd() < 0.5 ? 1 : -1, z = z0 + rnd() * W.CHUNK, d = s * (RW + 2.2 + rnd() * 5), x = W.laneX(d, z); if (W.h(x, z) > W.SEA + 3 && !keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2])) { snowman(g, frame(x, W.h(x, z), z, yawAt(z) - s * 1.2), 0, 0, 0.8 + rnd() * 0.5); col.push([x, z, 0.45]); keep.push([x, z, 1.2]); } }
    // far off, on the high ground: a pagoda among the trees, or a castle on its hill
    if (k % 5 === 2) {
      const z = z0 + 40, snow = !!plan.snow;
      if (plan.far === 'pagoda') { const x = W.laneX(46 + rnd() * 30, z), y = W.h(x, z); if (y > W.SEA + 4) { pagoda(g, gl, frame(x, y, z, yawAt(z) - Math.PI / 2), 5, 1.25, snow); keep.push([x, z, 9]); col.push([x, z, 4]); } }
      else if (k % 10 === 2) { const x = W.laneX(120 + rnd() * 40, z), y = W.h(x, z); if (y > W.SEA + 4) { castle(g, gl, frame(x, y, z, yawAt(z) - Math.PI / 2), 1.5, snow); keep.push([x, z, 24]); } }
    }
  }
  return { geo: G.finish(g), glow: G.finish(gl), col, keep };
}
