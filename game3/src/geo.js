// Mesh building helpers: accumulate positions / normals / colours / uvs / indices, then turn them into a BufferGeometry.
import * as THREE from 'three';
import { V } from './util.js';

export const make = () => ({ p: [], n: [], c: [], uv: [], i: [] });
const lin = v => Math.pow(v, 2.2);                 // colours are written as sRGB; vertex colours must be linear

export function vtx(g, p, n, col, u, v) {
  g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); g.c.push(lin(col[0]), lin(col[1]), lin(col[2])); g.uv.push(u || 0, v || 0);
  return g.p.length / 3 - 1;
}
export function quad(g, a, b, c, d, col) {
  const n = V.norm(V.cross(V.sub(b, a), V.sub(d, a)));
  const i = vtx(g, a, n, col, 0, 0); vtx(g, b, n, col, 1, 0); vtx(g, c, n, col, 1, 1); vtx(g, d, n, col, 0, 1);
  g.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
}
// Axis-aligned box centred at (cx, cy, cz) with full sizes (sx, sy, sz).
export function box(g, cx, cy, cz, sx, sy, sz, col) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
  quad(g, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col); quad(g, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
  quad(g, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col); quad(g, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
  quad(g, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col); quad(g, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
}
// Tube along a polyline. rad(t) gives [across, up] half-widths at t in 0..1. uv: u around, v along (metres * vScale).
export function tube(g, pts, rad, seg, col, vScale) {
  const n = pts.length, base = g.p.length / 3; let side = null, dist = 0;
  for (let k = 0; k < n; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)], tan = V.norm(V.sub(b, a));
    let s = side ? V.sub(side, V.sc(tan, V.dot(side, tan))) : V.cross(Math.abs(tan[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], tan);
    side = s = V.norm(s); const up = V.cross(tan, s), r = rad(k / (n - 1));
    if (k > 0) dist += V.len(V.sub(pts[k], pts[k - 1]));
    for (let j = 0; j <= seg; j++) {
      const an = j / seg * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an);
      const nr = V.norm(V.add(V.sc(s, cs / Math.max(r[0], 1e-4)), V.sc(up, sn / Math.max(r[1], 1e-4))));
      vtx(g, V.add(pts[k], V.add(V.sc(s, cs * r[0]), V.sc(up, sn * r[1]))), nr, col, j / seg * 2, dist * (vScale || 1));
    }
  }
  for (let k = 0; k < n - 1; k++) for (let j = 0; j < seg; j++) {
    const a = base + k * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1;
    g.i.push(a, b, c, b, d, c);
  }
}
// Catmull-Rom through control points, n samples per span.
export function spline(ctrl, n) {
  const out = [], P = i => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  for (let s = 0; s < ctrl.length - 1; s++) for (let k = 0; k < n; k++) {
    const t = k / n, t2 = t * t, t3 = t2 * t, p0 = P(s - 1), p1 = P(s), p2 = P(s + 1), p3 = P(s + 2), o = [];
    for (let a = 0; a < 3; a++) o.push(0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3));
    out.push(o);
  }
  out.push(ctrl[ctrl.length - 1].slice()); return out;
}
export function finish(g, extra) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
  if (extra) for (const k in extra) geo.setAttribute(k, new THREE.Float32BufferAttribute(extra[k].data, extra[k].size));
  geo.setIndex(g.i);
  return geo;
}
