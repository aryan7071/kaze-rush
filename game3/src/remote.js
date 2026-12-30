// Riders driven from somewhere else. A player sends a short list of numbers about their rider a few times a second;
// this checks what arrives and plays it back smoothly. Nothing else crosses between players: no code, no markup.
import { clamp } from './util.js';

export const STATE_LEN = 34;
const r3 = v => Math.round(v * 1000) / 1000;
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export function packState(pl, tr, input) {
  const onS = pl.ground || !!pl.grind;
  const flags = (pl.ground ? 1 : 0) | (pl.grind ? 2 : 0) | (input.jump ? 4 : 0) | (input.crouch ? 8 : 0) | (input.up ? 16 : 0) | (input.down ? 32 : 0) | (pl.grabbing ? 64 : 0) | (tr.flipping ? 128 : 0) | (pl.boosting ? 256 : 0) | (tr.shoving ? 512 : 0);
  return [r3(pl.x), r3(pl.y), r3(pl.z), r3(pl.yaw), r3(pl.v), r3(pl.vy), flags, r3(pl.steer), r3(pl.crouch), r3(pl.tuck),
    r3(pl.slide), pl.slideDir || 1, r3(pl.pushPhase), r3(pl.land), r3(Math.min(pl.popT === undefined ? 9 : pl.popT, 9)), r3(pl.popV0 || 5), r3(pl.popPower || 0), r3(pl.slapT >= 0 && pl.kickT < 0 ? -2 - pl.slapT : pl.kickT), pl.slapT >= 0 && pl.kickT < 0 ? pl.slapSide : pl.kickSide, r3(pl.sup),
    r3((pl.ground ? tr.spinVis : tr.spin) + (pl.spinA || 0)), r3(onS ? tr.pitchVis : tr.pitch), r3(onS ? 0 : tr.pitchT), r3(tr.flip), r3(pl.slope), r3(pl.bonk), Math.round(tr.score), tr.stage.n, pl.gdir || 1, r3(pl.charge), pl.grabKind || 0, r3(tr.shove || 0), r3(tr.cork || 0), r3(tr.runT || 0)];
}
// Anything that is not exactly a list of sane numbers is thrown away.
export function validState(a) {
  if (!Array.isArray(a) || a.length !== STATE_LEN) return false;
  for (const v of a) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  return Math.abs(a[0]) < 1e5 && a[1] > -100 && a[1] < 500 && Math.abs(a[2]) < 1e7 && Math.abs(a[4]) < 80;
}
// A stand-in for a player's physics state, filled from the network instead of from a simulation.
export function makeRemote() {
  const pl = { x: 0, y: 0, z: 0, yaw: 0, v: 0, vy: 0, ground: true, grind: null, steer: 0, crouch: 0, tuck: 0, slide: 0, slideDir: 1, pushPhase: -1, land: 0, popT: 9, popV0: 5, popPower: 0,
    kickT: -1, kickSide: -1, slapT: -1, slapSide: -1, spinA: 0, sup: 0, slope: 0, bonk: 0, gdir: 1, charge: 0, grabbing: false, grabKind: 0, boosting: false, onRoad: true, flow: 1, ev: {} };
  const tr = { spin: 0, spinVis: 0, pitch: 0, pitchT: 0, pitchVis: 0, flip: 0, flipping: false, shove: 0, shoving: false, cork: 0, runT: 0, score: 0, stage: { n: 1 }, list: [] };
  const input = { jump: false, crouch: false, up: false, down: false };
  const buf = [], RAIL = {};
  let lastT = -1e9;
  function push(a, now) { buf.push({ t: now, a }); if (buf.length > 5) buf.shift(); lastT = now; }
  // Shows the rider as it was a moment ago (110 ms), between the two reports either side of that moment.
  function sync(now) {
    if (!buf.length) return false;
    const t = now - 110; let A = buf[buf.length - 1], B = A;
    if (t <= buf[0].t) A = B = buf[0];
    else for (let i = 0; i < buf.length - 1; i++) if (buf[i].t <= t && buf[i + 1].t >= t) { A = buf[i]; B = buf[i + 1]; break; }
    const a = A.a, b = B.a, far = Math.hypot(b[0] - a[0], b[2] - a[2]) > 25, k = far ? 1 : B.t > A.t ? clamp((t - A.t) / (B.t - A.t), 0, 1) : 1;
    const L = i => a[i] + (b[i] - a[i]) * k, ang = i => a[i] + wrap(b[i] - a[i]) * k, f = b[6];
    pl.x = L(0); pl.y = L(1); pl.z = L(2); pl.yaw = ang(3); pl.v = b[4]; pl.vy = L(5);
    pl.ground = !!(f & 1); pl.grind = f & 2 ? RAIL : null; input.jump = !!(f & 4); input.crouch = !!(f & 8); input.up = !!(f & 16); input.down = !!(f & 32); pl.grabbing = !!(f & 64); tr.flipping = !!(f & 128); pl.boosting = !!(f & 256); tr.shoving = !!(f & 512);
    pl.steer = L(7); pl.crouch = L(8); pl.tuck = L(9); pl.slide = L(10); pl.slideDir = b[11] < 0 ? -1 : 1; pl.pushPhase = b[12]; pl.land = L(13); pl.popT = b[14]; pl.popV0 = clamp(b[15], 1, 20); pl.popPower = clamp(b[16], 0, 1);
    // (a slap in progress travels in the kick's slot, as -2 minus its time)
    if (b[17] <= -2) { pl.slapT = clamp(-2 - b[17], 0, 1); pl.slapSide = b[18] < 0 ? -1 : 1; pl.kickT = -1; } else { pl.slapT = -1; pl.kickT = clamp(b[17], -1, 1); pl.kickSide = b[18] < 0 ? -1 : 1; } pl.sup = clamp(b[19], 0, 2);
    const sp = L(20), pt = L(21); if (pl.ground) { tr.spinVis = sp; tr.spin = 0; } else { tr.spin = sp; tr.spinVis = 0; }
    if (pl.ground || pl.grind) { tr.pitchVis = pt; tr.pitch = tr.pitchT = 0; } else { tr.pitch = pt; tr.pitchT = b[22]; tr.pitchVis = 0; }
    tr.flip = b[23]; pl.slope = clamp(L(24), -1.2, 1.2); pl.bonk = clamp(b[25], 0, 1); tr.score = Math.max(0, Math.min(1e9, b[26])); tr.stage.n = clamp(Math.round(b[27]), 1, 9999); pl.gdir = b[28] < 0 ? -1 : 1; pl.charge = clamp(b[29], 0, 1);
    pl.grabKind = pl.grabbing ? clamp(Math.round(b[30]), 0, 4) : 0; tr.shove = clamp(b[31], 0, 7); tr.cork = clamp(L(32), -1, 1); tr.runT = clamp(b[33], 0, 1e6);
    return true;
  }
  return { pl, tr, input, push, sync, stale: now => now - lastT > 6000 };
}
