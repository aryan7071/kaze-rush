// Small maths helpers. Vectors are [x, y, z]; quaternions are [x, y, z, w]. Rotations are right-handed.
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
// Mulberry32, by Tommy Ettinger (public domain, see CREDITS.md).
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  sc: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

export const Q = {
  id: () => [0, 0, 0, 1],
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  conj: q => [-q[0], -q[1], -q[2], q[3]],
  rot: (q, v) => {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
  },
  axis: (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; },
  x: a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)],
  y: a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)],
  z: a => [0, 0, Math.sin(a / 2), Math.cos(a / 2)],
  norm: q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; },
  // Shortest rotation taking unit vector a onto unit vector b.
  fromTo: (a, b) => {
    const d = V.dot(a, b);
    if (d < -0.9999) { let ax = V.cross([1, 0, 0], a); if (V.len(ax) < 1e-3) ax = V.cross([0, 1, 0], a); ax = V.norm(ax); return [ax[0], ax[1], ax[2], 0]; }
    const c = V.cross(a, b); return Q.norm([c[0], c[1], c[2], 1 + d]);
  },
  slerp: (a, b, t) => {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1; d = Math.abs(d);
    if (d > 0.9995) return Q.norm([a[0] + (s * b[0] - a[0]) * t, a[1] + (s * b[1] - a[1]) * t, a[2] + (s * b[2] - a[2]) * t, a[3] + (s * b[3] - a[3]) * t]);
    const th = Math.acos(d), sa = Math.sin((1 - t) * th) / Math.sin(th), sb = Math.sin(t * th) / Math.sin(th) * s;
    return [a[0] * sa + b[0] * sb, a[1] * sa + b[1] * sb, a[2] * sa + b[2] * sb, a[3] * sa + b[3] * sb];
  },
  // Rotation whose columns are the unit axes x, y, z.
  fromBasis: (x, y, z) => {
    const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2], tr = m00 + m11 + m22;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  },
  // chain(a, b, c) = a * b * c: c is applied first.
  chain: (...qs) => qs.reduce((a, b) => Q.mul(a, b)),
};

// Steering as it is shown (head turn, screen tilt): follows the real value, but never so fast that the picture snaps.
// 12 a second is the quickest a computer rival's steering ever changes, so theirs is shown untouched.
export const showSteer = (shown, steer, dt) => shown + clamp(steer - shown, -12 * dt, 12 * dt);
// Damped spring toward a target, state kept on object o under key. w = stiffness (rad/s), z = damping ratio.
export function spr(o, key, target, dt, w, z) {
  if (o[key] === undefined) { o[key] = target; o[key + 'V'] = 0; }
  let left = Math.min(dt, 0.1), v = o[key + 'V'];
  while (left > 1e-6) { const h = Math.min(left, 1 / 120); v += (w * w * (target - o[key]) - 2 * z * w * v) * h; o[key] += v * h; left -= h; }
  o[key + 'V'] = v; return o[key];
}

// GLSL value noise shared by several materials.
export const NOISE = /* glsl */`
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);i=mod(i,256.);vec2 j=mod(i+1.,256.);
  return mix(mix(hash21(i),hash21(vec2(j.x,i.y)),f.x),mix(hash21(vec2(i.x,j.y)),hash21(j),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int k=0;k<5;k++){s+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return s;}
vec3 S(vec3 c){return pow(c,vec3(2.2));}
`;
