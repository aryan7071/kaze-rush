// Skater physics, tricks and scoring. No rendering in here.
// Feel, borrowed from how skate games play: speed comes from push strokes and from gravity on hills; holding Space
// crouches (a speed tuck when moving fast: less air drag) and releasing it pops an ollie, higher the longer you held;
// S throws the board sideways into a powerslide to brake.
import { clamp, rng, ss } from './util.js';
import * as W from './world.js';

const G_ = 9.81, G_AIR = 20;                      // heavier in the air than on the ground: jumps snap up and come down, no floating
export const PUSH_MAX = 15, BOOST_MAX = 36;     // m/s: what pushing gets you to, and what boosting does
// How fast your steering follows the keys or stick, per second: higher is snappier. STEER_IN: starting a turn. STEER_OUT: letting
// go or changing direction. Only for the human player; computer rivals use STEER_BOT.
const STEER_IN = 14, STEER_OUT = 18, STEER_BOT = 6;
const TAU = Math.PI * 2, KICK_T = 0.50, SLAP_T = 0.42, SPIN_OUT = 0.95, TAP = 0.17, NTH = ['', 'Double ', 'Triple ', 'Quad '];
// Poses held in the air: [name, points, points per second held]. 1: F held, 2: G held, 3: F and G, 4: A and D.
export const GRABS = [null, ['Indy grab', 80, 300], ['Method', 120, 340], ['Rocket air', 160, 380], ['Airwalk', 200, 420]];
const NOBODY = [];
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// opt.bot: { skill 0..1, speed m/s, seed, lead: () => the rider to keep pace with } makes it a computer rival. opt.lane / opt.z: where it starts.
// opt.riders: () => the other riders, each { pl, hit(side, dx, dz), name }: the ones a kick can land on.
export function createPlayer(q, opt = {}) {
  const riders = opt.riders || (() => NOBODY);
  const bot = opt.bot || null, z0 = opt.z !== undefined ? opt.z : Number(q.get('z') || 0), lane0 = opt.lane !== undefined ? opt.lane : Number(q.get('x') || -1.3);
  const pl = {
    x: W.laneX(lane0, z0), y: 0, z: z0, yaw: !bot && q.get('yaw') !== null ? Number(q.get('yaw')) : Math.atan(W.roadDX(z0)), v: bot ? 0 : Number(q.get('v') || 0), vy: 0, ground: true,
    steer: 0, crouch: 0, charge: 0, tuck: 0, slide: 0, pushPhase: -1, land: 0, flow: 1, airT: 0, bonk: 0, dist: 0, onRoad: true, slope: 0, cross: 0,
    grind: null, gdir: 1, popBuf: 0, coyote: 0, boosting: false, wet: false, ev: {},
    sup: 0, dj: false, kickT: -1, kickSide: -1, pitchBuf: 0, pitchDir: 0, trickT: 0, trick2T: 0, flipBuf: 0, shoveBuf: 0, bothT: 0, grabbing: false, grabKind: 0,
    safe: 0, shx: 0, shz: 0, dashed: false, judo: false, kickLanded: false, kickAny: false, slapT: -1, slapSide: -1, slapLanded: false, slingK: 0, slingSide: 1, spinT: 0, spinDir: 1, spinA: 0,
  };
  pl.y = W.h(pl.x, pl.z);
  const input = { up: false, down: false, left: false, right: false, jump: false, crouch: false, boost: false, jumpHit: false, jumpRel: false, upHit: false, downHit: false,
    kickL: false, kickR: false, kick: false, kickLHit: false, kickRHit: false, kickHit: false, kf: false, grab: false, boostHit: false, slap: false, slapHit: false };
  const tr = { spin: 0, spinVis: 0, flip: 0, flipping: false, grabT: 0, list: [], timer: 0, score: 0, grindM: 0, dirty: true, toast: '', toastCls: '', toastT: 0, toastNew: false, feed: [], kicks: 0, banked: 0,
    pitch: 0, pitchT: 0, pitchVis: 0, held: 0, fin: null, finNew: false, shove: 0, shoving: false, varial: false, cork: 0, corkDir: 0, runT: 0, pw: 0,
    stage: { n: Math.max(0, Math.floor((z0 - W.FIN_Z) / W.FIN)) + 1, t: 0, pts: 0, stunts: 0, kinds: new Set() } };
  const auto = !bot && !!q.get('auto');
  let stuckT = 0, stuckX = pl.x, stuckZ = pl.z;                             // how long pushing has got the rider nowhere, and from where
  // Back to a start line: lane and z given, everything else as new.
  function respawn(z, lane) {
    Object.assign(pl, { x: W.laneX(lane, z), z, yaw: Math.atan(W.roadDX(z)), v: 0, vy: 0, ground: true, grind: null, steer: 0, crouch: 0, charge: 0, tuck: 0, slide: 0, pushPhase: -1, land: 0, flow: 1, airT: 0, bonk: 0, sup: 0, dj: false, kickT: -1, popBuf: 0, safe: 0, shx: 0, shz: 0, grabKind: 0, dashed: false, judo: false, flipBuf: 0, shoveBuf: 0, slapT: -1, spinT: 0, spinA: 0, ev: { reset: true } });
    pl.y = W.h(pl.x, pl.z);
    Object.assign(tr, { spin: 0, spinVis: 0, flip: 0, flipping: false, grabT: 0, timer: 0, score: 0, pitch: 0, pitchT: 0, pitchVis: 0, held: 0, pw: 0, kicks: 0, banked: 0, dirty: true, shove: 0, shoving: false, varial: false, cork: 0, corkDir: 0, runT: 0 });
    tr.list.length = 0; tr.stage = { n: Math.max(0, Math.floor((z - W.FIN_Z) / W.FIN)) + 1, t: 0, pts: 0, stunts: 0, kinds: new Set() };
  }
  /* computer rival: holds a lane, steps around spirits or boots them, pops off ramps, throws a trick when there is air for it */
  const brain = bot ? { lane: lane0, t: 0, hold: 0, olT: 2 + (bot.seed % 5), kc: 6, air: false, spinT: 0, spinDir: 1, kfT: 0, wantRamp: true, r: rng(bot.seed * 977 + 5) } : null;
  function botDrive(dt) {
    const b = brain, R = b.r, sp = Math.abs(pl.v), d = W.roadD(pl.x, pl.z), lead = bot.lead ? bot.lead() : null, onS = pl.ground || !!pl.grind;
    b.t -= dt; if (b.t <= 0) { b.t = 2.5 + R() * 5; b.lane = [-4, -2, 0, 2, 4][Math.floor(R() * 5)]; b.wantRamp = R() < 0.3 + bot.skill * 0.6; }
    let lane = b.lane; const rp = W.rampAhead(pl.z, 32);
    if (rp) {
      if (b.wantRamp || (Math.abs(d - rp.off) < rp.w * 0.75 && rp.z - pl.z < 9)) lane = rp.off;
      else if (Math.abs(lane - rp.off) < rp.w + 0.8) lane = rp.off + (lane >= rp.off ? 1 : -1) * (rp.w + 1.1);
    }
    W.eachFoe(pl.z, 0, 1, f => {
      const dz = f.z - pl.z; if (f.hov > 1.6 && pl.ground) return;
      if (dz > 1 && dz < 15 && Math.abs(f.off - lane) < 1.0) lane = f.off + (f.off > lane ? -1.5 : 1.5);
      if (dz > -0.5 && dz < 1.2 + sp * 0.12 && Math.abs(f.off - d) < 2.3 && (f.ph * 13 + bot.seed * 0.37) % 1 < bot.skill) input.kickHit = true;
    });
    W.eachObst(pl.z, 0, 1, o => {                                                              // round a parked car or a barrier (cones are fair game)
      if (!o.alive || o.type === 'cone') return; const dz = o.z - pl.z;
      if (dz > -1 && dz < 9 + sp * 0.9 && Math.abs(o.off - lane) < o.hw + 0.75) lane = o.off + (o.off > 1.5 || (o.off > -1.5 && lane < o.off) ? -1 : 1) * (o.hw + 1.25);
    });
    lane = clamp(lane, -4.8, 4.8);
    // a rider alongside: now and then, a boot
    b.kc -= dt;
    if (b.kc <= 0 && sp > 5) for (const r of riders()) {
      const o = r.pl; if (o === pl || r.shown === false) continue;
      const dx = o.x - pl.x, dz = o.z - pl.z, fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw), along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
      if (Math.abs(along) < 1.1 && Math.abs(lat) > 0.4 && Math.abs(lat) < 2.2 && Math.abs(o.y - pl.y) < 1) { b.kc = 1.2; if (R() < bot.skill * 0.3) { input[Math.abs(lat) < 1.3 ? 'slapHit' : 'kickHit'] = true; b.kc = 7 + R() * 6; } break; }
    }
    const e = wrap(Math.atan(W.roadDX(pl.z + 6 + sp * 0.3)) - (d - lane) * 0.10 - pl.yaw);
    input.left = onS && e > 0.02; input.right = onS && e < -0.02;
    let target = bot.speed; input.boost = false;
    if (lead) { const dz = lead.z - pl.z; target += clamp(dz * 0.08, -5, 9); input.boost = dz > 30 && pl.flow > 0.3; }   // never far ahead, never far behind
    input.up = pl.v < target; input.down = false;
    if (onS) {
      b.air = false; const on = W.rampAt(pl.x, pl.z);
      if (on) { if (pl.z < on.z + on.len - sp * 0.13) b.hold = Math.max(b.hold, 0.05); }            // crouch up the ramp, pop at the lip
      else { b.olT -= dt; if (b.olT <= 0 && sp > 5 && !rp) { b.olT = 2 + R() * 5; b.hold = 0.25 + R() * 0.45 + (R() < bot.skill * 0.3 ? 1.0 : 0); } }
    } else if (!b.air && pl.airT > 0.07) {                                                            // once per flight
      b.air = true; const hgt = Math.max(0, pl.y - W.ground(pl.x, pl.z)), tL = (pl.vy + Math.sqrt(Math.max(0, pl.vy * pl.vy + 2 * G_AIR * hgt))) / G_AIR, r = R();
      if (tL > 0.62 && r < bot.skill * 0.75) { input[R() < 0.5 ? 'upHit' : 'downHit'] = true; if (tL > 0.9 && R() < 0.4) { b.spinT = Math.PI / 7.6; b.spinDir = R() < 0.5 ? 1 : -1; } }
      else if (tL > 0.45 && r < 0.75) { b.spinT = Math.PI / 7.6 * (tL > 0.95 ? 2 : 1); b.spinDir = R() < 0.5 ? 1 : -1; }
      else if (r < 0.9) { b.kfT = 0.09; b.kfKey = R() < 0.65 ? 'kf' : 'grab'; }
    }
    if (b.spinT > 0) { b.spinT -= dt; input.left = b.spinDir > 0; input.right = b.spinDir < 0; }
    if (b.kfT > 0) { b.kfT -= dt; input[b.kfKey || 'kf'] = b.kfT > 0; }
    if (b.hold > 0) { b.hold -= dt; input.jump = true; if (b.hold <= 0) { input.jump = false; input.jumpRel = true; } }
  }

  function addTrick(name, pts, kind) { const t = { name, pts }; tr.list.push(t); tr.feed.push({ name, kind: kind || name }); tr.timer = 0; tr.dirty = true; tr.stage.stunts++; tr.stage.kinds.add(kind || name); return t; }
  function comboPts() { let s = 0; for (const t of tr.list) s += t.pts; return Math.round(s) * tr.list.length; }
  function toast(msg, cls) { tr.toast = msg; tr.toastCls = cls || ''; tr.toastT = 1.3; tr.toastNew = true; }
  function bank() {
    if (!tr.list.length) return;
    const p = comboPts(); tr.score += p; tr.stage.pts += p; tr.banked = p; pl.flow = Math.min(1, pl.flow + p / 2500);
    toast('+' + p.toLocaleString('en-US'), 'good'); tr.list.length = 0; tr.dirty = true;
  }
  function dropCombo() { if (tr.list.length) { tr.list.length = 0; tr.dirty = true; } }
  // Resolve whatever was thrown in the air. Returns false on a sketchy landing.
  // A held pose ends (let go, swapped for another, or landed): it pays for how long it was held.
  function grabEnd() { const g = GRABS[pl.grabKind]; if (g && tr.grabT > 0.15) addTrick(g[0], g[1] + tr.grabT * g[2], 'grab' + pl.grabKind); tr.grabT = 0; }
  function landed(onRail) {
    const n = Math.round(tr.spin / Math.PI), err = Math.abs(tr.spin - n * Math.PI), an = Math.abs(n);
    // flips: whole turns count; coming down part way round is a bail
    const nf = Math.round(tr.pitch / TAU), ferr = Math.abs(tr.pitch - nf * TAU), bail = ferr > 1.1;
    const spun = Math.abs(tr.spin) > 0.6, spinOk = spun && n !== 0 && err < 0.75;
    let clean = !bail && !(spun && !spinOk), perfect = false;
    if (tr.flipping && tr.flip < Math.PI * 1.55) clean = false;
    if (tr.shoving && tr.shove < Math.PI * 1.55) clean = false;
    if (clean && nf !== 0 && spinOk && tr.corkDir) {                          // a flip thrown off its axis with a spin in it: one trick, worth more than its halves
      const c = Math.min(4, Math.abs(nf));
      addTrick(NTH[c - 1] + (nf > 0 ? 'Rodeo ' : 'Cork ') + an * 180, (500 * Math.pow(c, 1.4) + 100 * Math.pow(an, 1.4)) * 1.5, nf > 0 ? 'rodeo' : 'cork'); perfect = err < 0.22 && ferr < 0.2;
    } else if (clean) {
      if (spinOk) { addTrick((an * 180) + (onRail ? ' to rail' : ' spin'), 100 * Math.pow(an, 1.4), 'spin'); perfect = err < 0.22; }
      if (nf !== 0) { const c = Math.min(4, Math.abs(nf)); addTrick(NTH[c - 1] + (nf > 0 ? 'front flip' : 'backflip'), 500 * Math.pow(c, 1.4), nf > 0 ? 'front flip' : 'backflip'); perfect = perfect || ferr < 0.2; }
    }
    tr.pitchVis = wrap(tr.pitch - nf * TAU); tr.pitch = tr.pitchT = 0; tr.held = 0; tr.pw = 0; tr.corkDir = 0;
    if (clean && !onRail && pl.airT > 1.15) addTrick('Big air', 140 * pl.airT, 'air');
    if (clean && tr.flipping) addTrick(tr.varial ? 'Varial flip' : 'Kickflip', tr.varial ? 420 : 200, tr.varial ? 'varial' : 'Kickflip');
    if (clean && tr.shoving && !tr.varial) addTrick('Shove-it', 180);
    tr.flipping = tr.shoving = tr.varial = false; tr.flip = tr.shove = 0;
    if (clean) grabEnd(); else tr.grabT = 0;
    pl.grabKind = 0;
    tr.spinVis = tr.spin - Math.PI * 2 * Math.round(tr.spin / (Math.PI * 2)); tr.spin = 0;
    if (!clean) { dropCombo(); pl.v *= bail ? 0.45 : 0.7; pl.land = 1; if (bail) { pl.bonk = 1; pl.ev.bonk = true; } toast(bail ? 'BAIL' : 'SKETCHY', 'bad'); return false; }
    if (perfect && tr.list.length) { pl.v += 0.8; toast('PERFECT', 'gold'); tr.list[tr.list.length - 1].pts *= 1.25; }
    return true;
  }
  // Booted by another rider: knocked sideways, slowed, combo gone. A couple of seconds' grace before it can happen again.
  // Slapped: spun round on the spot a couple of times, hardly moved.
  function hit(side, dx, dz, slap) {
    if (pl.safe > 0) return false;
    const s = side < 0 ? -1 : 1, l = Math.hypot(dx, dz) || 1, push = slap ? 1.8 : 5.5;
    pl.safe = 2; pl.v *= slap ? 0.72 : 0.6; pl.shx = dz / l * s * push; pl.shz = -dx / l * s * push; pl.bonk = 1; pl.ev.bonk = true; pl.ev.kicked = true;
    if (slap) { pl.spinT = SPIN_OUT; pl.spinDir = s; pl.ev.slapped = true; }
    if (pl.grind) { pl.grind = null; pl.vy = 1.5; pl.airT = 0; pl.popT = 9; }
    dropCombo(); toast(slap ? 'SLAPPED!' : 'KICKED!', 'bad'); return true;
  }
  function enterGrind(r) {
    landed(true);
    pl.grind = r; pl.ground = false; pl.x = W.laneX(r.off, pl.z); pl.vy = 0; pl.gdir = Math.cos(pl.yaw) >= 0 ? 1 : -1; pl.v = Math.max(pl.v, 7);
    pl.land = Math.max(pl.land, 0.4); pl.ev.land = 0.3; pl.ev.rail = true; tr.grindM = 0; addTrick('Grind', 50).grind = true;
  }
  function pop(vy0, power) {
    if (pl.sup > 1.8) { pl.ev.superJump = pl.ev.megaJump = true; toast('MEGA JUMP', 'gold'); }
    else if (pl.sup > 0.8) { pl.ev.superJump = true; toast('SUPER JUMP', 'big'); }
    pl.sup = 0; pl.dj = false; pl.dashed = false; pl.judo = false;
    pl.ground = false; pl.grind = null; pl.vy = vy0; pl.airT = 0; pl.coyote = 0; pl.popBuf = 0; pl.charge = 0; pl.ev.pop = power; pl.popT = 0; pl.popPower = power; pl.popV0 = vy0;
  }

  // Fast riders move in several small steps a frame, so nothing thin (a ramp lip, a spirit) is stepped straight through.
  function step(dt, time) {
    const n = Math.min(6, Math.max(1, Math.ceil(Math.abs(pl.v) * dt / 0.3)));
    for (let i = 0; i < n; i++) step1(dt / n, time);
  }
  function step1(dt, time) {
    if (bot) botDrive(dt);
    if (auto) {                                                               // demo rider: follow the road in the right-hand lane
      const e = wrap(Math.atan(W.roadDX(pl.z + 6)) - (W.roadD(pl.x, pl.z) + 1.3) * 0.10 - pl.yaw);
      input.up = true; input.left = e > 0.02; input.right = e < -0.02;
    }
    // spinning out from a slap: two turns on the spot, slowing to a stop, and no steering or pushing until it is over
    if (pl.spinT > 0) { pl.spinT -= dt; const u = 1 - Math.max(0, pl.spinT) / SPIN_OUT; pl.spinA = pl.spinT > 0 ? pl.spinDir * 2 * TAU * (1 - (1 - u) * (1 - u)) : 0; }
    const dizzy = pl.spinT > 0, steerIn = dizzy ? 0 : (input.left ? 1 : 0) - (input.right ? 1 : 0);
    if (bot || auto) pl.steer += (steerIn - pl.steer) * Math.min(1, dt * STEER_BOT);
    else pl.steer += (steerIn - pl.steer) * (1 - Math.exp(-dt * (steerIn && pl.steer * steerIn >= 0 ? STEER_IN : STEER_OUT)));   // exp: the same feel at any frame rate
    const sp = Math.abs(pl.v), ax = Math.abs(W.roadD(pl.x, pl.z));
    pl.onRoad = ax < W.RW + 0.6; pl.wet = pl.ground && W.puddle(pl.x, pl.z);
    pl.land = Math.max(0, pl.land - dt * 3.2); pl.bonk = Math.max(0, pl.bonk - dt * 2);
    tr.spinVis *= Math.exp(-dt * 13); tr.pitchVis *= Math.exp(-dt * 12);
    tr.stage.t += dt; tr.runT += dt; pl.safe = Math.max(0, pl.safe - dt);
    // F and G: a tap throws a board trick (F kickflip, G shove-it, both at once a varial flip); held, each is a grab, and so are both together.
    if (input.kf) pl.trickT += dt; else { if (pl.trickT > 0 && pl.trickT <= TAP) pl.flipBuf = 0.2; else if (pl.flipBuf > 0) pl.flipBuf -= dt; pl.trickT = 0; }
    if (input.grab) pl.trick2T += dt; else { if (pl.trick2T > 0 && pl.trick2T <= TAP) pl.shoveBuf = 0.2; else if (pl.shoveBuf > 0) pl.shoveBuf -= dt; pl.trick2T = 0; }
    {
      const inAir = !pl.ground && !pl.grind, hF = pl.trickT > TAP, hG = pl.trick2T > TAP;
      pl.bothT = inAir && input.left && input.right ? pl.bothT + dt : 0;                              // A and D together: feet off the board
      const gk = !inAir ? 0 : hF && hG ? 3 : hF ? 1 : hG ? 2 : pl.bothT > 0.12 ? 4 : 0;
      if (gk !== pl.grabKind) { if (inAir) grabEnd(); pl.grabKind = gk; }
      pl.grabbing = gk > 0;
    }
    if (pl.ground || pl.grind) tr.cork *= Math.exp(-dt * 12);
    if (input.upHit || input.downHit) { pl.pitchBuf = 0.18; pl.pitchDir = input.upHit ? 1 : -1; } else if (pl.pitchBuf > 0) pl.pitchBuf -= dt;
    // Space: hold to crouch and wind up, release to pop. A release just before touching down still counts.
    const onSurface = pl.ground || pl.grind;
    const low = input.jump || input.crouch;                                   // Space (crouch, then ollie on release) or C (just crouch)
    if (low && onSurface) pl.charge = Math.min(1, pl.charge + dt / 0.45);
    if (input.jumpRel) pl.popBuf = 0.14; else if (pl.popBuf > 0) pl.popBuf -= dt;
    if (!low && pl.popBuf <= 0) pl.charge = Math.max(0, pl.charge - dt * 6);
    // keep holding Space past a full wind-up and the jump grows into a super jump
    // (and past that, into a mega jump: sup runs 0..1 for super, 1..2 for mega)
    if (input.jump && onSurface && pl.charge >= 1) pl.sup = Math.min(2, pl.sup + dt / (pl.sup < 1 ? 0.75 : 1.1)); else if (!input.jump && pl.popBuf <= 0) pl.sup = 0;
    if (onSurface) { pl.dj = false; pl.dashed = false; pl.judo = false; }
    const wantPop = pl.popBuf > 0;
    const popV = 4.8 + 2.5 * clamp(pl.charge + 0.08, 0, 1) + 4.0 * Math.min(1, pl.sup) + 4.5 * Math.max(0, pl.sup - 1);
    // tuck: asked for by holding Space at speed, or taken by itself when rolling fast downhill with nothing else to do
    const fastDown = sp > 16 && pl.slope < -0.012 && !input.up && !input.down && Math.abs(pl.steer) < 0.35;
    const tuckT = pl.ground ? Math.max(low && sp > 6 ? 1 : 0, fastDown ? 0.75 : 0) : 0;
    pl.tuck += (tuckT - pl.tuck) * Math.min(1, dt * (tuckT > pl.tuck ? 4 : 6));
    const crouchT = Math.max(low && onSurface ? 0.55 + 0.45 * pl.charge : 0, pl.land * 0.9, pl.grind ? 0.35 : 0);
    pl.crouch += (crouchT - pl.crouch) * Math.min(1, dt * 12);
    const slideT = pl.ground && input.down && sp > 2.5 ? 1 : 0;
    pl.slide += (slideT - pl.slide) * Math.min(1, dt * (slideT ? 9 : 5));
    if (slideT && !pl.sliding) { pl.slideDir = steerIn < 0 ? -1 : 1; pl.ev.slide = true; }
    pl.sliding = !!slideT;

    if (pl.grind) {
      const r = pl.grind, d = pl.gdir, ry = Math.atan(W.roadDX(pl.z)), rx = z => W.laneX(r.off, z);
      pl.yaw += wrap((d > 0 ? ry : ry + Math.PI) - pl.yaw) * Math.min(1, dt * 12);
      const sl = (W.h(rx(pl.z + 0.5), pl.z + 0.5) - W.h(rx(pl.z - 0.5), pl.z - 0.5)) * d;
      pl.v = clamp(pl.v + (-G_ * sl * 0.9 + 1.2) * dt, 6, BOOST_MAX + 2);      // rails are slick and pull you along
      const yPrev = pl.y;
      pl.z += d * pl.v * dt * Math.cos(ry); pl.x = rx(pl.z); pl.y = W.h(pl.x, pl.z) + r.top; pl.vy = (pl.y - yPrev) / dt;
      pl.slope = sl; pl.cross = 0; pl.boosting = false;
      tr.grindM += pl.v * dt; tr.timer = 0;
      const t = tr.list[tr.list.length - 1];
      if (t && t.grind) { t.pts = 50 + tr.grindM * 14; t.name = 'Grind ' + Math.round(tr.grindM) + 'm'; tr.dirty = true; }
      pl.flow = Math.min(1, pl.flow + dt * 0.07);
      if (wantPop) { pop(Math.max(pl.vy, 0) * 0.5 + popV, pl.charge); pl.yaw += steerIn * 0.3; pl.y += 0.03; }   // hop off, steer picks the side
      else if (pl.z > r.zb + 0.15 || pl.z < r.za - 0.15) { pl.grind = null; pl.vy = Math.max(pl.vy, 0) + 1.7; pl.airT = 0; pl.popT = 9; }
    } else {
      // Carving: the harder you lean the tighter the arc, and arcs open up with speed.
      const turn = (2.0 / (1 + sp * 0.058)) * Math.min(1, sp / 2.5 + 0.25);
      pl.yaw += pl.steer * turn * dt * (pl.ground ? 1 : 0.1);
      const fx = Math.sin(pl.yaw), fz = Math.cos(pl.yaw), e = 0.3;
      // Slope along and across the heading. A sudden step (the side or lip of a ramp) is not a slope: ignore that sample.
      const hc = W.ground(pl.x, pl.z), grade = (dx, dz) => {
        let a = (W.ground(pl.x + dx * e, pl.z + dz * e) - hc) / e, b = (hc - W.ground(pl.x - dx * e, pl.z - dz * e)) / e;
        const ca = Math.abs(a) > 0.8, cb = Math.abs(b) > 0.8; if (ca && cb) return 0; if (ca) a = b; if (cb) b = a; return (a + b) / 2;
      };
      const slope = clamp(grade(fx, fz), -1.2, 1.2), cross = clamp(grade(fz, -fx), -1.2, 1.2);
      pl.slope = slope; pl.cross = cross;
      if (pl.ground) {
        let a = -G_ * slope / Math.sqrt(1 + slope * slope);
        const low = Math.max(pl.tuck, pl.crouch * 0.6);
        const roll = pl.onRoad ? 0.09 : 0.75, drag = (pl.onRoad ? 0.0019 : 0.0034) * (1 - 0.55 * low);
        if (sp > 0.01) a -= Math.sign(pl.v) * (roll + drag * pl.v * pl.v + Math.abs(pl.steer) * 0.012 * pl.v);
        // push strokes: each one is a shove, weaker the faster you already roll
        // (the crouch of a landing fades away without ever quite reaching nothing, so a trace of it does not count)
        const crouched = low > 0.08;
        const canPush = input.up && !input.down && !crouched && !dizzy && pl.v < PUSH_MAX;
        if (pl.pushPhase < 0 && canPush) { pl.pushPhase = 0; pl.ev.push = true; }
        if (pl.pushPhase >= 0) {
          const ph = pl.pushPhase;
          if (ph > 0.18 && ph < 0.56) a += (pl.onRoad ? 21 : 10) * Math.sin((ph - 0.18) / 0.38 * Math.PI) * Math.max(0, 1.15 - pl.v / PUSH_MAX);
          pl.pushPhase += dt / 0.64; if (pl.pushPhase >= 1) pl.pushPhase = canPush ? pl.pushPhase - 1 : -1;
          if (crouched || input.down) pl.pushPhase = -1;
        }
        if (pl.sliding) a -= Math.sign(pl.v) * (5.5 + 0.25 * sp); else if (input.down && sp > 0.2) a -= Math.sign(pl.v) * 3.5;   // slide, or drag a foot
        if (input.boost && pl.flow > 0.02) { a += 15 * Math.max(0, 1 - pl.v / BOOST_MAX); pl.flow = Math.max(0, pl.flow - dt * 0.20); pl.boosting = true; } else pl.boosting = false;
        pl.v += a * dt;
        if (pl.v < 0) pl.v = 0;
        pl.yaw -= cross * 0.5 * dt * Math.min(1, sp / 4);                       // the fall line pulls you downhill
        const yPrev = pl.y, vyPrev = pl.vy;
        pl.x += fx * pl.v * dt; pl.z += fz * pl.v * dt;
        // guard rails are a wall from the ground; street rails you can roll straight onto
        const r = sp > 3 ? W.railNear(pl.x, pl.z, 0.32) : null;
        if (r && r.guard) pl.x = W.laneX(r.off + (W.roadD(pl.x, pl.z) >= r.off ? 0.32 : -0.32), pl.z);
        let hNew = W.ground(pl.x, pl.z); const yBal = yPrev + vyPrev * dt - 0.5 * G_ * dt * dt;
        if (hNew - yPrev > 0.3) {                                               // rode into the side of a ramp: it is a wall
          pl.x -= fx * pl.v * dt; pl.z -= fz * pl.v * dt; pl.x += Math.sign(W.roadD(pl.x, pl.z) - W.roadD(pl.x + fx, pl.z + fz)) * Math.cos(Math.atan(W.roadDX(pl.z))) * 0.03;
          pl.v *= 0.5; pl.bonk = 1; hNew = W.ground(pl.x, pl.z); if (hNew - yPrev > 0.3) hNew = yPrev;
        }
        if (wantPop) { pop(Math.max(vyPrev, 0) * 0.7 + popV, pl.charge); pl.y = hNew + 0.02; }
        else if (yBal > hNew + 0.015 && pl.v > 3) { pl.ground = false; pl.y = yBal; pl.vy = vyPrev - G_AIR * dt; pl.airT = 0; pl.coyote = 0.12; pl.popT = 9; }
        else { const dy = hNew - yPrev; pl.y = hNew; pl.vy = Math.abs(dy) > 0.25 ? 0 : dy / dt; }
        if (pl.ground && r && !r.guard && pl.z >= r.za && pl.z <= r.zb) { pl.y = W.h(W.laneX(r.off, pl.z), pl.z) + r.top; enterGrind(r); }
        if (pl.ground && tr.list.length) { tr.timer += dt; if (tr.timer > 1.3) bank(); }
      } else {
        pl.airT += dt; pl.popT = (pl.popT || 0) + dt; pl.boosting = false;
        tr.spin += steerIn * 7.6 * dt;
        // flips: a press in the air commits to one whole turn, forward (W) or back (S); keep holding to go round again
        // The turn speeds up when the ground is coming, so a flip you started gets finished; another turn is only added if there is air for it.
        const left = Math.abs(tr.pitchT - tr.pitch), tLand = (pl.vy + Math.sqrt(Math.max(0, pl.vy * pl.vy + 2 * G_AIR * Math.max(0, pl.y - hc)))) / G_AIR;
        if (pl.pitchBuf > 0 && left < 0.5 && pl.airT > 0.05) { tr.pitchT += pl.pitchDir * TAU; tr.held = pl.pitchDir; pl.pitchBuf = 0; pl.ev.whoosh = true; }
        else if (tr.held && !(tr.held > 0 ? input.up : input.down)) tr.held = 0;
        else if (tr.held && left < 0.9 && left > 0.01 && tLand > 0.55) { tr.pitchT += tr.held * TAU; pl.ev.whoosh = true; }
        // The turn has weight: it winds up, whips round while tucked, and slows as the body opens out for the landing.
        { const d = tr.pitchT - tr.pitch, ad = Math.abs(d), need = ad / Math.max(tLand - 0.06, 0.03), hurry = need > 12.5;
          const want = ad > 1e-4 ? Math.sign(d) * Math.max(2.6, Math.min(12.5, ad * 6.5), Math.min(18, need)) : 0, pw = tr.pw || 0;
          const acc = hurry ? 260 : Math.abs(want) > Math.abs(pw) ? 58 : 150;
          tr.pw = pw + clamp(want - pw, -acc * dt, acc * dt);
          if (Math.abs(tr.pw * dt) >= ad) { tr.pitch = tr.pitchT; tr.pw = 0; } else tr.pitch += tr.pw * dt; }
        // steer while the flip is young and it goes off its axis: a cork (back) or a rodeo (front)
        if (!tr.corkDir && steerIn && left > 3.5) tr.corkDir = steerIn;
        tr.cork += ((left > 0.35 ? tr.corkDir * 0.6 : 0) - tr.cork) * Math.min(1, dt * 7);
        // Shift in the air: one burst forward per flight, paid for in flow
        if (input.boostHit && !pl.dashed && pl.airT > 0.08 && pl.flow >= 0.15) { pl.dashed = true; pl.flow -= 0.15; pl.v = Math.min(BOOST_MAX + 3, pl.v + 5.5); pl.vy = Math.max(pl.vy, 1.2); pl.ev.dash = true; addTrick('Air dash', 150, 'dash'); }
        // a second jump off thin air, once per flight
        if (input.jumpHit && !pl.dj && pl.airT > 0.1 && pl.coyote <= 0) { pl.dj = true; pl.vy = Math.max(pl.vy, 0) * 0.3 + 7.0; pl.popT = 0; pl.popPower = 0.7; pl.popV0 = pl.vy; pl.ev.djump = true; }
        // board tricks: wait a moment for the other key, in case this is half of a varial
        { const fPend = input.kf && pl.trickT <= TAP, gPend = input.grab && pl.trick2T <= TAP, idle = !tr.flipping && !tr.shoving;
          if (idle && pl.flipBuf > 0 && pl.shoveBuf > 0) { tr.flipping = tr.shoving = tr.varial = true; tr.flip = tr.shove = 0; pl.flipBuf = pl.shoveBuf = 0; pl.ev.whoosh = true; }
          else if (idle && pl.flipBuf > 0 && !gPend) { tr.flipping = true; tr.flip = 0; pl.flipBuf = 0; }
          else if (idle && pl.shoveBuf > 0 && !fPend) { tr.shoving = true; tr.shove = 0; pl.shoveBuf = 0; } }
        if (tr.flipping) { tr.flip += dt * TAU / 0.42; if (tr.flip >= TAU) { tr.flipping = false; tr.flip = 0; if (tr.varial) addTrick('Varial flip', 420, 'varial'); else addTrick('Kickflip', 200); } }
        if (tr.shoving) { tr.shove += dt * TAU / 0.42; if (tr.shove >= TAU) { tr.shoving = false; tr.shove = 0; if (!tr.varial) addTrick('Shove-it', 180); } }
        if (!tr.flipping && !tr.shoving) tr.varial = false;
        if (pl.grabbing) tr.grabT += dt;
        // In the air the road keeps turning underneath you. The flight bends with it, and a high one is eased back
        // over the tarmac, so a big jump on a curve comes down on the road and not in the trees.
        { const ra = Math.atan(W.roadDX(pl.z)); pl.x += fx * pl.v * dt; pl.z += fz * pl.v * dt; pl.yaw += Math.atan(W.roadDX(pl.z)) - ra;
          const dA = W.roadD(pl.x, pl.z), over = dA - clamp(dA, -(W.RW - 1.2), W.RW - 1.2), high = ss(1.2, 3.0, pl.y - hc);
          if (over && high > 0) pl.x -= over * high * Math.min(1, dt * 2.2) * Math.sqrt(1 + W.roadDX(pl.z) * W.roadDX(pl.z)); }
        if (pl.coyote > 0) { pl.coyote -= dt; if (wantPop) pop(Math.max(pl.vy, 0) + popV, pl.charge); }
        pl.y += pl.vy * dt; pl.vy -= G_AIR * dt;
        const r = W.railNear(pl.x, pl.z, 1.0);
        if (r && pl.z >= r.za && pl.z <= r.zb) {
          const rx = W.laneX(r.off, pl.z), top = W.h(rx, pl.z) + r.top, dx = rx - pl.x;
          if (pl.vy < 1.5 && pl.y < top + 1.3 && pl.y > top - 0.2) pl.x += dx * Math.min(1, dt * 6);   // a little magnetism
          if (pl.vy <= 0.5 && Math.abs(rx - pl.x) < 0.5 && pl.y <= top + 0.06 && pl.y >= top - 0.45) { pl.y = top; enterGrind(r); }
        }
        if (!pl.grind) {
          const h = W.ground(pl.x, pl.z);
          if (pl.y <= h) {
            const vn = (pl.vy - pl.v * slope) / Math.sqrt(1 + slope * slope);
            pl.v = Math.max(0, (pl.v + pl.vy * slope) / (1 + slope * slope));
            pl.land = Math.min(1, Math.max(0.3, -vn / 6)); pl.ev.land = pl.land;
            pl.y = h; pl.vy = 0; pl.ground = true;
            landed(false);
          }
        }
      }
    }
    /* kicks: Q to the left, E to the right. A foe beside you goes flying; ride into one and it costs you. */
    const crowd = riders();
    if ((input.kickLHit || input.kickRHit || input.kickHit) && (pl.kickT < 0 || pl.kickT > 0.22)) {
      let side = input.kickLHit ? 1 : input.kickRHit ? -1 : 0;
      if (!side) {                                                            // E: the kick goes to whichever side the nearest foe is on
        const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw); let best = 1e9;
        W.eachFoe(pl.z, 1, 1, fo => {
          const x = W.laneX(fo.off, fo.z), dx = x - pl.x, dz = fo.z - pl.z, along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
          if (along > -1.5 && along < 1.6 + sp * 0.5 && Math.abs(lat) < 2.6 && Math.abs(W.ground(x, fo.z) + fo.hov - pl.y - 0.8) < 1.6 && Math.abs(along) < best) { best = Math.abs(along); side = lat >= 0 ? 1 : -1; }
        });
        for (const r of crowd) {                                              // ... or the nearest rider
          const o = r.pl; if (o === pl || r.shown === false) continue;
          const dx = o.x - pl.x, dz = o.z - pl.z, along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
          if (along > -1.5 && along < 1.8 && Math.abs(lat) < 2.6 && Math.abs(o.y - pl.y) < 1.6 && Math.abs(along) < best) { best = Math.abs(along); side = lat >= 0 ? 1 : -1; }
        }
        W.eachObst(pl.z, 1, 1, o => {                                         // ... or the nearest car, barrier or cone
          if (!o.alive) return; const x = W.laneX(o.off, o.z), dx = x - pl.x, dz = o.z - pl.z, along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
          if (Math.abs(along) < o.hl + 1.2 && Math.abs(lat) < o.hw + 2.2 && Math.abs(along) < best) { best = Math.abs(along); side = lat >= 0 ? 1 : -1; }
        });
        if (!side) side = pl.kickSide;
      }
      pl.kickT = 0; pl.kickSide = side; pl.kickLanded = pl.kickAny = false; pl.ev.kick = side;
    }
    if (pl.kickT >= 0) {
      pl.kickT += dt;
      if (pl.kickT > KICK_T) { pl.kickT = -1; if (!pl.ground && !pl.grind && !pl.kickAny && !pl.judo) { pl.judo = true; addTrick('Judo air', 120, 'judo'); } }   // a kick at nothing, in the air, still has style
    }
    {
      const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw), kicking = pl.kickT > 0.04 && pl.kickT < 0.38, air = !pl.ground && !pl.grind;
      W.eachFoe(pl.z, 1, 1, fo => {
        const x = W.laneX(fo.off, fo.z), y = W.ground(x, fo.z) + fo.hov, dx = x - pl.x, dz = fo.z - pl.z;
        if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || Math.abs(y - pl.y - 0.8) > 1.3) return;
        const along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
        if (kicking && lat * pl.kickSide > 0.05 && lat * pl.kickSide < 2.5 && Math.abs(along) < 1.5 + sp * 0.04) {
          fo.alive = false; pl.ev.kickHit = { x, y, z: fo.z, side: pl.kickSide, fo }; tr.kicks = (tr.kicks || 0) + 1; pl.kickAny = true;
          const mid = Math.abs(tr.pitchT - tr.pitch) > 0.5;
          if (mid) addTrick('Flip kick', 450, 'kick'); else if (air && Math.abs(tr.spin) > 1.5) addTrick('Tornado kick', 350, 'kick'); else if (air) addTrick('Air kick', 250, 'kick'); else addTrick('Kick', 150, 'kick');
          pl.v += 0.5; pl.flow = Math.min(1, pl.flow + 0.06);
        } else if (Math.hypot(dx, dz) < 0.62 && Math.abs(y - pl.y - 0.8) < 1.1) {
          fo.alive = false; pl.ev.foeBonk = { x, y, z: fo.z, fo }; pl.v *= 0.55; pl.bonk = 1; pl.ev.bonk = true; dropCombo(); toast('OUCH', 'bad');
        }
      });
      // the same boot sends a car, a barrier or a cone flying
      if (kicking) W.eachObst(pl.z, 1, 1, o => {
        if (!o.alive) return; const x = W.laneX(o.off, o.z), dx = x - pl.x, dz = o.z - pl.z; if (Math.abs(dz) > 6 || pl.y - W.h(pl.x, pl.z) > o.top + 0.6) return;
        const along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
        if (lat * pl.kickSide < 0.05 || lat * pl.kickSide > o.hw + 1.9 || Math.abs(along) > o.hl + 0.9 + sp * 0.03) return;
        o.alive = false; pl.kickAny = true; pl.ev.smash = { o, x: pl.x + (x - pl.x) * 0.6, y: pl.y + 0.7, z: pl.z + dz * 0.6, side: pl.kickSide, plough: true, kicked: true };
        if (o.type === 'cone') { addTrick('Cone punt', 60, 'kick'); return; }
        addTrick(o.type === 'car' ? (air ? 'Flying car kick' : 'Car kick') : 'Barrier kick', o.type === 'car' ? (air ? 500 : 350) : 150, 'kick'); pl.flow = Math.min(1, pl.flow + 0.08);
      });
      // the same boot lands on a rider alongside: one rider per kick
      if (kicking && !pl.kickLanded) for (const r of crowd) {
        const o = r.pl; if (o === pl || r.shown === false) continue;
        const dx = o.x - pl.x, dz = o.z - pl.z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || Math.abs(o.y - pl.y) > 1.4) continue;
        const along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
        if (lat * pl.kickSide > 0.05 && lat * pl.kickSide < 2.4 && Math.abs(along) < 1.5) {
          pl.kickLanded = pl.kickAny = true;
          if (r.hit(pl.kickSide, fwx, fwz) !== false) {
            pl.ev.kickRider = { x: o.x, y: o.y + 0.8, z: o.z, side: pl.kickSide, name: r.name }; tr.riderKicks = (tr.riderKicks || 0) + 1;
            addTrick(air ? 'Flying rider kick' : 'Rider kick', air ? 400 : 300, 'kick'); pl.v += 0.5; pl.flow = Math.min(1, pl.flow + 0.06);
          }
          break;
        }
      }
    }
    /* slaps: Q. For a rider right beside you: they spin out. */
    if (input.slapHit && pl.slapT < 0 && !dizzy) {
      const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw); let side = 0, best = 1e9;
      for (const r of crowd) {
        const o = r.pl; if (o === pl || r.shown === false) continue;
        const dx = o.x - pl.x, dz = o.z - pl.z, along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
        if (Math.abs(along) < 1.6 && Math.abs(lat) < 1.9 && Math.abs(o.y - pl.y) < 1.4 && Math.abs(along) < best) { best = Math.abs(along); side = lat >= 0 ? 1 : -1; }
      }
      W.eachFoe(pl.z, 1, 1, fo => {
        const x = W.laneX(fo.off, fo.z), dx = x - pl.x, dz = fo.z - pl.z, along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
        if (along > -1.4 && along < 1.6 + sp * 0.4 && Math.abs(lat) < 2.2 && Math.abs(W.ground(x, fo.z) + fo.hov - pl.y - 0.8) < 1.6 && Math.abs(along) < best) { best = Math.abs(along); side = lat >= 0 ? 1 : -1; }
      });
      pl.slapT = 0; pl.slapSide = side || pl.slapSide; pl.slapLanded = false; pl.ev.slap = pl.slapSide;
    }
    if (pl.slapT >= 0) {
      pl.slapT += dt;
      if (!pl.slapLanded && pl.slapT > 0.08 && pl.slapT < 0.28) {
        const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw);
        for (const r of crowd) {
          const o = r.pl; if (o === pl || r.shown === false) continue;
          const dx = o.x - pl.x, dz = o.z - pl.z; if (Math.abs(dx) > 3 || Math.abs(dz) > 3 || Math.abs(o.y - pl.y) > 1.3) continue;
          const along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
          if (lat * pl.slapSide > 0.05 && lat * pl.slapSide < 1.5 && Math.abs(along) < 1.25) {
            pl.slapLanded = true;
            if (r.hit(pl.slapSide, fwx, fwz, 1) !== false) { pl.ev.slapHit = { x: o.x, y: o.y + 1.2, z: o.z, side: pl.slapSide, name: r.name }; tr.slaps = (tr.slaps || 0) + 1; addTrick('Slap', 250, 'slap'); pl.flow = Math.min(1, pl.flow + 0.05); }
            break;
          }
        }
      }
      if (pl.slapT > 0.06 && pl.slapT < 0.30) {                                                       // the open hand swats a spirit out of the air as well
        const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw);
        W.eachFoe(pl.z, 1, 1, fo => {
          const x = W.laneX(fo.off, fo.z), y = W.ground(x, fo.z) + fo.hov, dx = x - pl.x, dz = fo.z - pl.z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || Math.abs(y - pl.y - 0.8) > 1.4) return;
          const along = dx * fwx + dz * fwz, lat = dx * fwz - dz * fwx;
          if (lat * pl.slapSide < 0.05 || lat * pl.slapSide > 2.1 || Math.abs(along) > 1.5 + sp * 0.04) return;
          fo.alive = false; pl.ev.kickHit = { x, y, z: fo.z, side: pl.slapSide, fo, slap: true }; tr.kicks = (tr.kicks || 0) + 1;
          addTrick(pl.ground ? 'Swat' : 'Air swat', pl.ground ? 150 : 250, 'kick'); pl.v += 0.5; pl.flow = Math.min(1, pl.flow + 0.06);
        });
      }
      if (pl.slapT > SLAP_T) pl.slapT = -1;
    }
    if (pl.shx || pl.shz) {                                                    // sliding sideways from a boot
      pl.x += pl.shx * dt; pl.z += pl.shz * dt; const k = Math.exp(-dt * 6); pl.shx *= k; pl.shz *= k; if (Math.hypot(pl.shx, pl.shz) < 0.05) pl.shx = pl.shz = 0;
    }
    /* the finish gate: the stage's stunts pay out, more for more kinds of them */
    if (Math.floor((pl.z - W.FIN_Z) / W.FIN) + 1 > tr.stage.n) {
      const st = tr.stage, style = Math.min(3, 1 + 0.2 * st.kinds.size), timeB = Math.round(Math.max(0, 85 - st.t) * 50);
      const bonus = Math.round((st.pts * (style - 1) + st.stunts * 100 + timeB) / 10) * 10, total = st.pts + bonus;
      tr.fin = { n: st.n, stunts: st.stunts, style, time: st.t, pts: st.pts, bonus, rank: total >= 30000 ? 'S' : total >= 15000 ? 'A' : total >= 6000 ? 'B' : 'C' };
      tr.finNew = true; tr.score += bonus; tr.dirty = true; pl.flow = 1; pl.ev.finish = true;
      tr.stage = { n: st.n + 1, t: 0, pts: 0, stunts: 0, kinds: new Set() };
    }
    input.jumpHit = false; input.jumpRel = false; input.upHit = false; input.downHit = false; input.kickLHit = false; input.kickRHit = false; input.kickHit = false; input.boostHit = false; input.slapHit = false;
    if (!pl.ground) pl.pushPhase = -1;
    pl.flow = Math.min(1, pl.flow + dt * (pl.boosting ? 0 : 0.035 + (sp > 12 ? 0.03 : 0)));
    // cars, barriers and cones: clear one in the air for points, or go through it and pay in speed (a boost ploughs through)
    let sling = null;
    if (!pl.grind) W.eachObst(pl.z, 1, 1, o => {
      if (!o.alive) return; const dz = pl.z - o.z, dd = W.roadD(pl.x, pl.z) - o.off, inside = Math.abs(dz) <= o.hl + 0.3 && Math.abs(dd) <= o.hw + 0.28;
      // beside a car, or tucked in behind it, with Shift held: grab on and be slung forward
      if (!inside && o.type === 'car' && input.boost && pl.ground && dz > -(o.hl + 6) && dz < o.hl + 1.2 && Math.abs(dd) < o.hw + 2.0 && pl.v < BOOST_MAX + 8) sling = sling || { o, side: dd >= 0 ? -1 : 1 };
      if (!inside) return;
      const up = pl.y - W.h(pl.x, pl.z);
      if (up > o.top - 0.12) { if (!pl.ground && o.type !== 'cone' && !(o.hopBy && o.hopBy.has(pl))) { (o.hopBy = o.hopBy || new Set()).add(pl); addTrick(o.type === 'car' ? 'Car hop' : 'Hurdle', o.type === 'car' ? 250 : 150, 'hop'); } return; }
      o.alive = false; const plough = pl.boosting || sp > PUSH_MAX + 6;
      pl.ev.smash = { o, x: pl.x, y: pl.y + 0.5, z: pl.z, side: dd >= 0 ? -1 : 1, plough };
      if (o.type === 'cone') { pl.v *= 0.97; return; }
      if (plough) { pl.v *= o.type === 'car' ? 0.82 : 0.92; addTrick(o.type === 'car' ? 'Car smash' : 'Barrier smash', o.type === 'car' ? 300 : 120, 'smash'); }
      else if (o.type === 'car') { pl.v *= 0.74; addTrick('Car shove', 80, 'smash'); }                 // no boost: you still shoulder it out of the way
      else { pl.v *= 0.6; pl.bonk = 1; pl.ev.bonk = true; dropCombo(); toast('CRASH', 'bad'); }
    });
    if (sling && !bot) {
      const o = sling.o; pl.v = Math.min(BOOST_MAX + 8, pl.v + 24 * dt); pl.flow = Math.min(1, pl.flow + dt * 0.45); pl.boosting = true; pl.slingSide = sling.side;
      if (pl.slingK < 0.05) pl.ev.sling = sling.side;
      pl.slingK = Math.min(1, pl.slingK + dt * 7);
      if (!(o.slung && o.slung.has(pl))) { (o.slung = o.slung || new Set()).add(pl); addTrick('Car sling', 200, 'sling'); toast('SLINGSHOT!', 'good'); }
    } else pl.slingK = Math.max(0, pl.slingK - dt * 5);
    if (!pl.grind) {
      const hit = W.collide(pl.x, pl.z, 0.3);
      if (hit) { pl.x += hit.nx * hit.pen; pl.z += hit.nz * hit.pen; if (pl.v > 2) { pl.v *= 0.35; pl.bonk = 1; pl.ev.bonk = true; dropCombo(); } }
    }
    if (W.roadD(pl.x, pl.z) > 140) pl.x = W.laneX(140, pl.z);
    if (pl.y < W.SEA + 0.25 && !pl.grind) {                                    // rode into the sea: back to the road
      pl.ev.splash = [pl.x, pl.z];
      pl.x = W.laneX(-1.3, pl.z); pl.y = W.h(pl.x, pl.z); pl.v = 0; pl.vy = 0; pl.ground = true; pl.yaw = Math.atan(W.roadDX(pl.z)); dropCombo(); toast('SPLASH', 'bad'); pl.ev.reset = true;
    }
    // pushing away on the ground but less than 1.5 m further on after 3 seconds: wedged against something, so back to the road
    if (!(input.up && !input.down && !low && !dizzy && pl.ground) || Math.hypot(pl.x - stuckX, pl.z - stuckZ) >= 1.5) { stuckT = 0; stuckX = pl.x; stuckZ = pl.z; }
    else if ((stuckT += dt) >= 3) {
      const lane = [-1.3, 1.3, -4.4, 4.4].find(d => !W.rampAt(W.laneX(d, pl.z), pl.z));
      pl.x = W.laneX(lane === undefined ? -1.3 : lane, pl.z); pl.y = W.ground(pl.x, pl.z); pl.yaw = Math.atan(W.roadDX(pl.z)); pl.v = pl.vy = pl.steer = pl.shx = pl.shz = 0; pl.pushPhase = -1;
      stuckT = 0; stuckX = pl.x; stuckZ = pl.z; dropCombo(); toast('BACK ON THE ROAD', 'bad'); pl.ev.reset = true;
    }
    pl.dist += pl.v * dt;
  }
  return { pl, input, tr, step, comboPts, respawn, hit };
}
