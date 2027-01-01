// Kaze Rush: entry point. Wires the world, rider, camera, effects and HUD together and runs the frame loop.
import * as THREE from 'three';
import { clamp, ss, lerp, showSteer, spr, Q, V } from './util.js';
import * as W from './world.js';
import * as Veg from './veg.js';
import { LOOK, patchFog, bakeSky, makeSky, makeEnv, makeSea, makeLights } from './sky.js';
import { makePost } from './post.js';
import { createPlayer, PUSH_MAX, BOOST_MAX } from './player.js';
import { makeBoard, loadRider, setAvatarUrl, DECK, AURA, CHARS, BOARDS } from './rider.js';
import { makeObst } from './obst.js';
import { makeFx, KIND } from './fx.js';
import { makeAudio } from './audio.js';
import { makeFoes, foeColor } from './foes.js';
import { mountHud } from './hud.js';
import { isTouch, makeTouch } from './touch.js';
import { makeLite } from './lite.js';
import { packState, validState, makeRemote } from './remote.js';

// How the other riders look: hair colour, a tint for the clothes, and the colour of the name over their head.
const LOOKS = [
  { hair: [0.96, 0.45, 0.66], cloth: [1.0, 0.72, 0.80], tag: '#ff6fa8' }, { hair: [0.97, 0.86, 0.45], cloth: [0.78, 0.92, 1.0], tag: '#ffd84d' },
  { hair: [0.86, 0.90, 0.97], cloth: [1.0, 0.74, 0.55], tag: '#dfe8ff' }, { hair: [0.32, 0.82, 0.76], cloth: [0.80, 1.0, 0.82], tag: '#5fe3d2' },
  { hair: [0.93, 0.42, 0.24], cloth: [1.0, 0.90, 0.60], tag: '#ff8a52' }, { hair: [0.62, 0.46, 0.96], cloth: [0.86, 0.80, 1.0], tag: '#a98bff' },
  { hair: [0.45, 0.80, 0.36], cloth: [0.90, 1.0, 0.70], tag: '#8be06a' },
];
const CAM_TURN = 4.5;                            // how fast the camera swings round behind you in a turn, per second: higher is tighter
const RIVALS = [['Aki', 0.85, 14.8], ['Mika', 0.6, 14.2], ['Ren', 0.4, 13.6], ['Yuzu', 0.7, 14.5], ['Sora', 0.5, 13.9]];
const cleanName = s => String(s === undefined ? '' : s).replace(/[^\p{L}\p{N} _\-]/gu, '').slice(0, 14) || 'Rider';

// opts: mount (element, default the page body), rivals (how many computer riders), name (yours), char / board (which rider
// and deck you start with), charsUrl (the folder the rider files are in), menu (start behind a home screen: no keys, no
// read-outs, the camera on your rider), onEnd(result) (called when the race is over),
// send(kind, data, to) (called with what to tell the other players; to: one player's id, or nothing for everyone).
// Returns hooks for a network layer: peerJoin(id, name), peerLeave(id), peerState(id, data), peerEvent(id, data), restart(slot, seconds).
export function start(opts = {}) {
mountHud(opts.mount || document.body);
if (opts.charsUrl) setAvatarUrl(opts.charsUrl);
const canvas = document.getElementById('c'), errBox = document.getElementById('err');
function fail(e) { errBox.textContent = String((e && e.stack) || e); errBox.style.display = 'block'; console.error(e); }
window.addEventListener('error', e => fail(e.error || e.message));
window.addEventListener('unhandledrejection', e => fail(e.reason));
let api = null;

try {
  const q = new URLSearchParams(location.search), TS = Number(q.get('slow') || 1), onTouch = isTouch(q);
  document.body.classList.toggle('touch', onTouch);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.debug.onShaderError = (gl, prog, vs, fs) => fail('shader: ' + (gl.getShaderInfoLog(vs) || '') + (gl.getShaderInfoLog(fs) || '') + (gl.getProgramInfoLog(prog) || ''));
  patchFog();
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0xffffff, 0.001);       // switches fog on; the look comes from patchFog
  const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 1500);
  const post = makePost(renderer, onTouch);
  // Uniforms shared by several materials.
  const U = { wx: { value: new THREE.Vector4(0.5, 0.6, 0.7, 0) }, time: { value: 0 }, refl: { value: post.reflRT.texture }, reflM: { value: post.reflM }, wet: { value: 1 },
    rip: { value: Array.from({ length: 32 }, () => new THREE.Vector4(0, 0, -99, 0)) }, ripD: { value: Array.from({ length: 32 }, () => new THREE.Vector4()) }, grassC: { value: new THREE.Vector2() }, pl: { value: new THREE.Vector3() } };

  const pano = bakeSky(renderer, Number(q.get('pano') || 4096));
  const sky = makeSky(pano), sea = makeSea(U, pano), lights = makeLights(scene, onTouch);
  const lite = onTouch ? makeLite({ scene, camera, sun: lights.sun }) : null;               // touch devices: what each pass draws (lite.js)
  scene.add(sky, sea);
  scene.environment = makeEnv(renderer, pano); scene.environmentIntensity = 0.55;
  W.init(scene, U, onTouch);
  const veg = Veg.init(scene, U, lite);
  const fx = makeFx(scene), sfx = makeAudio(), foes = makeFoes(scene), obst = makeObst(scene);
  if (lite) for (const m of scene.children.filter(o => o.isInstancedMesh && o.layers.isEnabled(0))) lite.adopt(m);      // cars, barriers, cones and spirits
  const pickN = (v, n) => { v = Math.round(Number(v)); return v >= 0 && v < n ? v : 0; };
  // Dresses a rider: which avatar, which deck. Safe to call again at any time; the old ones are thrown away.
  function wear(a, char, deck) {
    char = pickN(char, CHARS.length); deck = pickN(deck, BOARDS.length);
    if (a.deckIx !== deck) { const vis = a.board ? a.board.group.visible : a === me; if (a.board) scene.remove(a.board.group); a.board = makeBoard(deck); a.board.group.visible = vis; scene.add(a.board.group); a.deckIx = deck; }
    if (a.charIx !== char && !q.get('norider')) {
      a.charIx = char; const tok = a.wearTok = (a.wearTok || 0) + 1;
      loadRider({ char }).then(r => {
        if (a.gone || a.wearTok !== tok) { r.dispose(); return; }
        if (a.rider) { scene.remove(a.rider.root); a.rider.dispose(); }
        a.rider = r; r.root.visible = a === me; scene.add(r.root); if (a === me) { rider = r; if (api) api.rider = r; }
      }).catch(fail);
    }
  }
  const everyone = [];                                                                    // every rider a kick or a slap can land on, you included
  const game = createPlayer(q, { riders: () => everyone }), { pl, input, tr } = game;
  let rider = null;
  const myName = cleanName(opts.name === undefined ? 'You' : opts.name);
  const me = { pl, tr, input, rider: null, board: null, pitchS: {}, rv: [pl.x, pl.y, pl.z], wheelA: 0, name: myName, shown: true, hit: (s, dx, dz, slap) => game.hit(s, dx, dz, slap) };
  everyone.push(me); wear(me, opts.char, opts.board);
  /* ---------- the other riders: computer rivals and friends over the network ---------- */
  const others = [], peers = new Map(), finished = {}; let frozen = 0, goT = 0;
  function nameTag(name, colour) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.font = 'italic 900 34px "Trebuchet MS", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = '#1b1446'; g.strokeText(name, 128, 34); g.fillStyle = colour; g.fillText(name, 128, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })); sp.scale.set(1.5, 0.375, 1); sp.renderOrder = 20; return sp;
  }
  function addActor(a, look) {
    a.board = null; a.pitchS = {}; a.rv = [a.pl.x, a.pl.y, a.pl.z]; a.wheelA = 0; a.rider = null; a.look = look; a.gone = false;
    a.tag = nameTag(a.name, look.tag); a.tag.visible = false; scene.add(a.tag); wear(a, a.char, a.deck); a.board.group.visible = false;
    // What a boot or a slap does to this rider. A computer rider takes it here; a friend is told, and their own game decides.
    a.hit = a.game ? (s, dx, dz, slap) => a.game.hit(s, dx, dz, slap)
      : (s, dx, dz, slap) => { const now = performance.now(); if (now - (a.hitAt || 0) < 2000) return false; a.hitAt = now; send('e', ['h', s, slap ? 1 : 0], a.id); return true; };
    others.push(a); everyone.push(a); return a;
  }
  function dropActor(a) { a.gone = true; const i = others.indexOf(a); if (i >= 0) others.splice(i, 1); const j = everyone.indexOf(a); if (j >= 0) everyone.splice(j, 1); scene.remove(a.board.group, a.tag); if (a.rider) { scene.remove(a.rider.root); a.rider.dispose(); } }
  const START_LANES = [-1.3, 1.3, -3.2, 3.2, 0, -2.2, 2.2, 0.6];
  // The computer riders: n of them, each a different character from yours.
  function setRivals(n) {
    n = Math.max(0, Math.min(5, Math.round(Number(n)) || 0));
    for (const a of others.filter(a => a.kind === 'bot')) dropActor(a);
    for (let i = 0; i < n; i++) {
      const [name, skill, speed] = RIVALS[i], g2 = createPlayer(q, { z: pl.z + 1.5 + i * 0.8, lane: START_LANES[i + 1], riders: () => everyone, bot: { skill, speed, seed: i + 1, lead: () => pl } });
      addActor({ kind: 'bot', name, game: g2, pl: g2.pl, tr: g2.tr, input: g2.input, char: ((me.charIx || 0) + 1 + i) % CHARS.length, deck: (i * 3 + 1) % BOARDS.length }, LOOKS[i]);
    }
  }
  setRivals(q.get('rivals') !== null ? q.get('rivals') : opts.rivals || 0);
  /* ---------- the race: what the host set, and how it ends ---------- */
  // mode: 'race' (first over the last line), 'tricks' (most points when you cross it), 'free' (no end, just skate).
  const race = { mode: 'race', stages: 4, over: false };
  let menu = !!opts.menu; document.body.classList.toggle('menu', menu);
  function setup(o) {
    o = o || {}; race.mode = o.mode === 'tricks' || o.mode === 'free' ? o.mode : 'race'; race.stages = Math.max(1, Math.min(8, Math.round(Number(o.stages)) || 4));
    const biome = Math.round(Number(o.biome)), fixed = biome >= 0 && biome < W.BIOMES.length;
    if (W.configure({ biome: fixed ? biome : 0, lock: fixed, obstacles: o.obstacles !== false })) { W.update(pl.z); Veg.refresh(W.chunks); }
    moodInit = false;
  }

  /* ---------- input ---------- */
  const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', KeyC: 'crouch', ShiftLeft: 'boost', ShiftRight: 'boost',
    KeyE: 'kick', KeyJ: 'kick', KeyQ: 'slap', KeyR: 'slap', KeyF: 'kf', KeyG: 'grab' };
  const HITS = { up: 'upHit', down: 'downHit', kick: 'kickHit', boost: 'boostHit', slap: 'slapHit' };
  // the start card: four lines of keys, gone at the first key press
  const setHelp = on => document.body.classList.toggle('help', on);
  window.addEventListener('keydown', e => { if (!menu && e.code === 'KeyM' && !e.repeat) { sfx.start(); document.getElementById('mus').textContent = '♪ M: MUSIC ' + (sfx.music() ? 'ON' : 'OFF'); } });
  // Sound starts at the first click, tap or key anywhere, home screen included. Browsers count a tap when the finger lifts, so both ends are listened for.
  for (const n of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(n, () => sfx.start(), { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => sfx.pause(document.hidden));
  // Tab, held like a scoreboard: the full list of tricks and achievements, for whoever wants it
  const setFull = on => document.body.classList.toggle('full', on);
  window.addEventListener('keydown', e => { if (!menu && e.code === 'Tab') { e.preventDefault(); setFull(true); } });
  window.addEventListener('keyup', e => { if (!menu && e.code === 'Tab') { e.preventDefault(); setFull(false); } });
  let started = !!q.get('auto');
  // The keyboard and the thumb controls both come through here.
  let upHeld = false, away = false, paused = false;                                                         // up as the player holds it (on touch, pushing is added to it); away: a menu is open over the game
  function press(k) {
    sfx.start(); if (race.over || paused) return;
    const was = onTouch && k === 'up' ? upHeld : input[k]; if (k === 'up') upHeld = true;
    if (frozen > 0) { input[k] = true; return; }                                           // held through the countdown: it counts from GO
    if (!started) setHelp(false); started = true; document.body.classList.add('playing');
    if (k === 'jump' && !was) input.jumpHit = true;
    if (HITS[k] && !was) input[HITS[k]] = true;
    input[k] = true;
  }
  function release(k) { if (k === 'jump' && input.jump) input.jumpRel = true; cancel(k); }
  function cancel(k) { input[k] = false; if (k === 'up') upHeld = false; }                  // let go, without a held jump going off
  function letGo() { for (const k in input) input[k] = false; upHeld = false; if (touch) touch.cancel(); }
  // Settings open in a solo race: time and sound stand still, and every key and finger is let go.
  function setPaused(v) { v = !!v; if (v === paused) return; paused = v; letGo(); if (v && touch) touch.show(false); sfx.hold(v); }
  if (started) { document.body.classList.add('playing'); setHelp(false); }
  window.addEventListener('keydown', e => {
    const k = KEYS[e.code]; if (!k || menu) return;                                       // behind the home screen the keys belong to the page
    e.preventDefault(); press(k);
  });
  window.addEventListener('keyup', e => { const k = KEYS[e.code]; if (!k || menu) return; e.preventDefault(); release(k); });
  window.addEventListener('blur', () => { letGo(); setFull(false); if (started) setHelp(false); });

  // Is another rider close enough beside you for a slap to land? (the same reach as in player.js)
  function riderBeside() {
    const fwx = Math.sin(pl.yaw), fwz = Math.cos(pl.yaw);
    return everyone.some(r => { if (r === me || r.shown === false) return false; const dx = r.pl.x - pl.x, dz = r.pl.z - pl.z;
      return Math.abs(dx * fwx + dz * fwz) < 1.25 && Math.abs(dx * fwz - dz * fwx) < 1.5 && Math.abs(r.pl.y - pl.y) < 1.3; });
  }
  const touch = onTouch ? makeTouch(document.getElementById('kz'), { press, release, cancel, hit: () => (riderBeside() ? 'slap' : 'kick'), airborne: () => !pl.ground && !pl.grind, playing: () => !menu, wake: () => sfx.start() }) : null;
  // On touch the rider pushes by themselves, but only with wheels on the road: in the air "up" is a front flip.
  function autoPush() {
    touch.show(!menu && !race.over && !away);
    input.up = upHeld || (started && !race.over && !away && pl.ground && !pl.grind && !input.down && pl.v < PUSH_MAX);
  }

  /* ---------- camera: low and close behind, like a filmer skating after the rider ---------- */
  const cam = { pos: [pl.x, pl.y + 2, pl.z - 5], look: [pl.x, pl.y + 1, pl.z + 2], yaw: pl.yaw, fov: 58, s: {} };
  const free = q.get('free') ? q.get('free').split(',').map(Number) : null;              // debug: fixed camera, lane coordinates: d,height,z, then target d,height,z, fov
  const camo = q.get('camo') ? q.get('camo').split(',').map(Number) : null;               // debug: fixed offset from the skater
  function updateCam(dt) {
    if (menu) {                                                                             // the home screen: a slow look at your rider from the front, set to one side of the picture
      const a = pl.yaw + 0.55 + 0.22 * Math.sin(time * 0.35), fx2 = Math.sin(a), fz2 = Math.cos(a), dist = 3.1;
      cam.pos = [pl.x + fx2 * dist, pl.y + 1.05 + 0.08 * Math.sin(time * 0.5), pl.z + fz2 * dist]; cam.look = [pl.x - fz2 * 0.95, pl.y + 0.92, pl.z + fx2 * 0.95]; cam.fov = 38; cam.yaw = pl.yaw; return;
    }
    if (camo) { cam.pos = [pl.x + camo[0], pl.y + camo[1], pl.z + camo[2]]; cam.look = [pl.x, pl.y + 0.9, pl.z]; cam.fov = camo[3] || 40; return; }
    if (free) { const x = W.laneX(free[0], free[2]), tx = W.laneX(free[3], free[5]); cam.pos = [x, W.h(x, free[2]) + free[1], free[2]]; cam.look = [tx, W.h(tx, free[5]) + free[4], free[5]]; cam.fov = free[6] || 55; return; }
    let d = pl.yaw - cam.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    cam.yaw += d * (1 - Math.exp(-dt * CAM_TURN));
    const sp = Math.abs(pl.v), low = Math.max(pl.tuck, pl.crouch * 0.5);
    const gy = W.h(pl.x, pl.z), airH = Math.max(0, pl.y - gy), lift = Math.min(airH, 2.5);
    const dist = 2.55 + sp * 0.045 - low * 0.35 + lift * 0.12 - 0.7 * (cam.punch || 0), hgt = 1.22 + sp * 0.008 - low * 0.38 + lift * 0.18;
    const side = -0.45;                                                                    // a step to the toe side, so the rider's face shows
    const tx = pl.x - Math.sin(cam.yaw) * dist + Math.cos(cam.yaw) * side, tz = pl.z - Math.cos(cam.yaw) * dist - Math.sin(cam.yaw) * side;
    const dip = spr(cam.s, 'dip', pl.land * 0.25, dt, 16, 0.5);
    const ty = Math.max(gy + airH * 0.86 + hgt - dip, W.h(tx, tz) + 0.5);
    const kp = Math.min(1, dt * 7.5);
    cam.pos[0] += (tx - cam.pos[0]) * kp; cam.pos[2] += (tz - cam.pos[2]) * kp; cam.pos[1] += (ty - cam.pos[1]) * Math.min(1, dt * (airH > 0.05 ? 10 : 5));
    const lx = pl.x + Math.sin(pl.yaw) * 1.6, lz = pl.z + Math.cos(pl.yaw) * 1.6, ly = pl.y + 0.95 - low * 0.25, kl = Math.min(1, dt * 11);
    cam.look[0] += (lx - cam.look[0]) * kl; cam.look[1] += (ly - cam.look[1]) * kl; cam.look[2] += (lz - cam.look[2]) * kl;
    cam.punch = (cam.punch || 0) * Math.exp(-dt * 4.5);                                    // a landed hit pulls the camera in
    const fovT = 56 + Math.min(sp, BOOST_MAX) * 0.78 + (pl.boosting ? 7 : 0) - 15 * cam.punch;
    cam.fov += (fovT - cam.fov) * Math.min(1, dt * (cam.punch > 0.3 ? 30 : 3.5));
  }

  /* ---------- effects driven by what the board is doing ---------- */
  let ripI = 0, wakeT = 0, dustT = 0, beadA = 0, mistA = 0, auraI = 0, supA = 0, supTick = 0, shake = 0, slowT = 0, slowK = 1, freezeT = 0, finT = 0;
  // A hit that lands: the picture stops dead for a few frames, then runs slow while the camera pushes in. big: on a rider (a spirit gets a lighter one).
  const hudPow = document.getElementById('pow'), hudHurt = document.getElementById('hurt'), pow = { t: 0, p: [0, 0, 0] };
  function impact(x, y, z, word, big, col) {
    freezeT = big ? 0.085 : 0.045; slowT = big ? 0.62 : 0.2; slowK = big ? 0.22 : 0.4; cam.punch = big ? 1 : 0.45; shake = Math.max(shake, big ? 0.22 : 0.09);
    burst(big ? 70 : 26, x, y, z, big ? 9 : 5, col, false); burst(big ? 40 : 14, x, y, z, big ? 7 : 4, [3.2, 3.2, 3.2], true);
    flash(x, y, z, big ? 0.9 : 0.45, [3.2, 3, 2.6]); flash(x, y, z, big ? 0.45 : 0.25, [4, 4, 4]);
    for (let i = 0; i < (big ? 14 : 0); i++) { const a = i / 14 * 6.283, c = Math.cos(a), s2 = Math.sin(a);                 // speed lines, straight out from the blow
      fx.emit({ kind: KIND.SPARK, p: [x + c * 0.2, y + s2 * 0.2, z], v: [c * 16, s2 * 16 + 1, (fx.rnd() - 0.5) * 6], size: 0.03, life: 0.22, col: [3.4, 3.2, 2.4], grav: 0, drag: 4 }); }
    if (word) { pow.t = 0.75; pow.p = [x, y + 0.25, z]; hudPow.textContent = word; hudPow.className = 'hud'; void hudPow.offsetWidth; hudPow.classList.add('show'); }
    sfx.pow(big ? 1 : 0.5);
  }
  const GOLD = [3.4, 2.3, 0.6], HOT = [3.6, 0.9, 1.6], ICE = [1.6, 2.8, 3.4], CONF = [[2.2, 0.5, 0.9], [2.2, 1.7, 0.4], [0.5, 1.9, 2.2], [1.9, 1.9, 1.9], [0.8, 2.0, 0.7]];
  // sparks thrown out from a point; ring: flat and outward, like a shock wave
  function burst(n, x, y, z, speed, col, ring, vx, vz) {
    for (let i = 0; i < n; i++) { const a = fx.rnd() * 6.283, e = ring ? 0.12 * (fx.rnd() - 0.3) : (fx.rnd() - 0.35) * 2.2, c = Math.cos(e), r = speed * (0.45 + fx.rnd() * 0.8), b = 0.6 + fx.rnd() * 0.7;
      fx.emit({ kind: KIND.SPARK, p: [x, y, z], v: [Math.cos(a) * c * r + (vx || 0), Math.sin(e) * r + (ring ? 0.4 : 1.2), Math.sin(a) * c * r + (vz || 0)], size: 0.012 + fx.rnd() * 0.012, life: 0.25 + fx.rnd() * 0.4, col: [col[0] * b, col[1] * b, col[2] * b], grav: ring ? 2 : 8, drag: ring ? 3 : 1 }); }
  }
  const flash = (x, y, z, size, col) => fx.emit({ kind: KIND.MIST, p: [x, y, z], v: [0, 0, 0], size, grow: 5, life: 0.13, col, alpha: 0.5, grav: 0, drag: 0 });
  // k: strength. With a heading (dx, dz) it is a stretch of wake `span` long; without, a ring.
  const ripple = (x, z, k, dx, dz, span) => { U.rip.value[ripI].set(x, z, U.time.value, k); U.ripD.value[ripI].set(dx || 0, dz || 0, span || 0, Math.min(2.6, 0.5 + pl.v * 0.2)); ripI = (ripI + 1) % 32; };
  const WATER = [1.5, 1.75, 1.9], DUSTC = [0.62, 0.58, 0.50];
  // drifting leaves per biome: colour, and how many in the air at once
  const LEAFC = [[0.50, 0.62, 0.20], [0.3, 0.5, 0.3], [1.0, 0.55, 0.68], [1, 1, 1], [0.36, 0.52, 0.24], [0.2, 0.3, 0.3], [0.95, 0.50, 0.12], [1.0, 0.62, 0.20]], LEAFN = [10, 0, 46, 0, 8, 0, 34, 22];
  // A landing in standing water: a crown of beads thrown outward, a taller burst in the middle, and a puff of fine spray.
  function splash(n, power, x, y, z, fxd, fzd) {
    const cx = fxd * pl.v * 0.5, cz = fzd * pl.v * 0.5;
    for (let i = 0; i < n; i++) {
      const a = fx.rnd() * 6.283, crown = fx.rnd() < 0.6, r = (crown ? 1.5 + fx.rnd() * 0.5 : fx.rnd() * 1.2) * power, up = (crown ? 1.9 + fx.rnd() * 0.7 : 1.5 + fx.rnd() * 3.0) * power, b = 0.7 + fx.rnd() * 0.9;
      fx.emit({ kind: KIND.DROP, p: [x + Math.cos(a) * 0.12, y + 0.04, z + Math.sin(a) * 0.12], v: [Math.cos(a) * r + cx, up, Math.sin(a) * r + cz],
        size: 0.006 + fx.rnd() * 0.012, life: 0.45 + fx.rnd() * 0.45, col: [WATER[0] * b, WATER[1] * b, WATER[2] * b], alpha: 0.9 });
    }
    for (let i = 0; i < n / 4; i++) { const a = fx.rnd() * 6.283, r = 0.6 + fx.rnd() * 1.2;
      fx.emit({ kind: KIND.MIST, p: [x, y + 0.08, z], v: [Math.cos(a) * r * power + cx, 0.5 + fx.rnd() * 1.2 * power, Math.sin(a) * r * power + cz], size: 0.10 + fx.rnd() * 0.08, grow: 1.0, life: 0.45 + fx.rnd() * 0.25, col: [1.25, 1.35, 1.45], alpha: 0.13, grav: 2.5, drag: 2.2 }); }
  }
  function dust(n, x, y, z, spread, up, alpha) {
    for (let i = 0; i < n; i++) { const a = fx.rnd() * 6.283; fx.emit({ kind: KIND.DUST, p: [x, y + 0.05, z], v: [Math.cos(a) * spread, up * (0.4 + fx.rnd()), Math.sin(a) * spread], size: 0.18 + fx.rnd() * 0.15, grow: 0.9, life: 0.5 + fx.rnd() * 0.5, col: DUSTC, alpha: alpha || 0.22, grav: -0.3, drag: 2.5 }); }
  }
  function effects(dt, time) {
    const sp = Math.abs(pl.v), fxd = Math.sin(pl.yaw), fzd = Math.cos(pl.yaw), ev = pl.ev, wet = pl.wet;
    if (ev.land) { if (W.puddle(pl.x, pl.z)) { splash(90, 0.7 + ev.land * 0.6, pl.x, pl.y, pl.z, fxd, fzd); ripple(pl.x, pl.z, 1.5); ripple(pl.x + fxd * 0.3, pl.z + fzd * 0.3, 0.8); } else if (!ev.rail) dust(10, pl.x, pl.y, pl.z, 1.4, 0.5, 0.2 * ev.land + 0.08); }
    if (ev.pop && wet) { splash(30, 0.6, pl.x, pl.y, pl.z, fxd, fzd); ripple(pl.x, pl.z, 0.9); }
    if (ev.splash) for (let i = 0; i < 60; i++) fx.emit({ kind: KIND.DROP, p: [ev.splash[0], W.SEA + 0.1, ev.splash[1]], v: [(fx.rnd() - 0.5) * 5, 3 + fx.rnd() * 5, (fx.rnd() - 0.5) * 5], size: 0.03, life: 1.1, col: WATER, alpha: 0.8 });
    if (ev.reset && rider) rider.reset();
    // super jump: a shock wave off the road; double jump: a ring in thin air
    if (ev.superJump) { burst(70, pl.x, pl.y + 0.05, pl.z, 7, GOLD, true, fxd * sp * 0.5, fzd * sp * 0.5); dust(26, pl.x, pl.y, pl.z, 3.2, 0.9, 0.3); flash(pl.x, pl.y + 0.3, pl.z, 0.5, [2.6, 2.2, 1.4]); shake = 0.16; sfx.boom(); }
    if (ev.megaJump) { burst(90, pl.x, pl.y + 0.05, pl.z, 11, HOT, true, fxd * sp * 0.5, fzd * sp * 0.5); burst(50, pl.x, pl.y + 0.2, pl.z, 6, ICE, false, fxd * sp * 0.5, fzd * sp * 0.5); flash(pl.x, pl.y + 0.3, pl.z, 0.9, [3, 1.6, 2.2]); shake = 0.3; slowT = 0.12; slowK = 0.3; }
    if (ev.dash) { burst(34, pl.x, pl.y + 0.5, pl.z, 5, ICE, true, -fxd * 4, -fzd * 4); flash(pl.x, pl.y + 0.6, pl.z, 0.4, [1.6, 2.4, 3]); sfx.dash(); shake = Math.max(shake, 0.05); }
    // a boot or a slap landing on another rider; and being on the wrong end of one
    if (ev.kickRider) { const k = ev.kickRider; impact(k.x, k.y, k.z, ['BAM!', 'POW!', 'WHAM!'][Math.floor(fx.rnd() * 3)], true, HOT); sfx.hit(tr.list.length); }
    if (ev.slapHit) { const k = ev.slapHit; impact(k.x, k.y, k.z, ['SLAP!', 'SMACK!'][Math.floor(fx.rnd() * 2)], true, [3.4, 3.2, 2.0]); sfx.slap(); }
    if (ev.slap) sfx.whoosh(2);
    if (ev.kicked) { impact(pl.x, pl.y + 0.9, pl.z, '', true, [3.4, 1.2, 1.6]); shake = 0.3; hudHurt.classList.add('on'); setTimeout(() => hudHurt.classList.remove('on'), 120); if (ev.slapped) sfx.slap(); }
    // the swing itself leaves a streak in the air, hit or miss: an arc from the foot, or from the open hand
    if (pl.kickT > 0.05 && pl.kickT < 0.36) { const u = (pl.kickT - 0.05) / 0.31, r = 0.35 + 0.75 * Math.sin(u * Math.PI), sx = fzd * pl.kickSide, sz = -fxd * pl.kickSide;
      for (let i = 0; i < 4; i++) fx.emit({ kind: KIND.SPARK, p: [pl.x + sx * r + (fx.rnd() - 0.5) * 0.12, pl.y + 0.55 + 0.35 * Math.sin(u * Math.PI) + (fx.rnd() - 0.5) * 0.12, pl.z + sz * r + fzd * (u - 0.5) * 0.5], v: [sx * 2.5 + fxd * sp, 0.4, sz * 2.5 + fzd * sp], size: 0.02 + fx.rnd() * 0.012, life: 0.16, col: [2.2, 3.0, 3.4], grav: 0, drag: 2 }); }
    if (pl.slapT > 0.05 && pl.slapT < 0.30) { const u = (pl.slapT - 0.05) / 0.25, a = (1.9 - 2.5 * u) * pl.slapSide, c = Math.cos(a), s2 = Math.sin(a), ox = fxd * c + fzd * s2, oz = fzd * c - fxd * s2;
      for (let i = 0; i < 4; i++) fx.emit({ kind: KIND.SPARK, p: [pl.x + ox * 0.75 + (fx.rnd() - 0.5) * 0.1, pl.y + 1.25 + (fx.rnd() - 0.5) * 0.12, pl.z + oz * 0.75], v: [ox * 2 + fxd * sp, 0.3, oz * 2 + fzd * sp], size: 0.02 + fx.rnd() * 0.012, life: 0.16, col: [3.4, 3.2, 2.2], grav: 0, drag: 2 }); }
    // through a car, a barrier or a line of cones
    if (ev.smash) { const k = ev.smash, o = k.o, car = o.type === 'car', push = o.type === 'cone' ? 4 : car ? 6 : 5;
      obst.fling(o, fzd * k.side * push + fxd * sp * (car ? 0.75 : 1.05), car ? 3.2 : 4.5 + fx.rnd() * 2, -fxd * k.side * push + fzd * sp * (car ? 0.75 : 1.05));
      if (o.type === 'cone') { burst(8, k.x, k.y - 0.3, k.z, 3, [3, 1.4, 0.4]); sfx.land(0.5, false); }
      else { impact(k.x, k.y, k.z, k.kicked ? (car ? 'BOOT!' : 'WHAM!') : k.plough ? 'SMASH!' : car ? 'SHOVE!' : 'CRASH!', k.plough, car ? [3.2, 3.0, 2.4] : [3.4, 1.6, 0.5]); dust(12, k.x, k.y - 0.4, k.z, 2.5, 1, 0.3); } }
    if (ev.sling) { sfx.whoosh(0.7); burst(18, pl.x, pl.y + 0.9, pl.z, 3.5, [3, 2.6, 1.6], true, fxd * sp * 0.7, fzd * sp * 0.7); flash(pl.x, pl.y + 1, pl.z, 0.25, [2.2, 2.0, 1.2]); }
    if (ev.djump) { burst(38, pl.x, pl.y - 0.02, pl.z, 4.5, ICE, true, fxd * sp * 0.7, fzd * sp * 0.7); flash(pl.x, pl.y, pl.z, 0.3, [1.4, 2.0, 2.4]); sfx.djump(); }
    if (ev.whoosh || ev.kick) sfx.whoosh(ev.kick ? 1.5 : 1);
    if (ev.kickHit) { const k = ev.kickHit, lx = fzd * k.side, lz = -fxd * k.side;                // the foe goes flying off to the side it was kicked
      const fc = foeColor(k.fo), hc = [fc[0] * 3, fc[1] * 3, fc[2] * 3];
      foes.kick(k.x, k.y, k.z, lx * 10 + fxd * sp * 0.9, 4.5, lz * 10 + fzd * sp * 0.9, fc);
      impact(k.x, k.y, k.z, k.slap ? 'SWAT!' : '', false, hc); sfx.hit(tr.list.length); }
    if (ev.foeBonk) { const k = ev.foeBonk, fc = foeColor(k.fo); burst(30, k.x, k.y, k.z, 4, [fc[0] * 3, fc[1] * 3, fc[2] * 3]); dust(8, k.x, k.y - 0.4, k.z, 1.5, 0.8, 0.3); shake = 0.14; }
    if (ev.finish) { slowT = 0.8; slowK = 0.4; finT = 2.2; sfx.fanfare(); if (rider) rider.play('sweep', 0.9);
      const f = tr.fin; f.of = others.length + 1; f.place = (finished[f.n] || 0) + 1; finished[f.n] = f.place;        // where you came in, and what that pays
      f.placeBonus = f.of > 1 ? [3000, 1500, 500][f.place - 1] || 0 : 0; tr.score += f.placeBonus; send('e', ['f', f.n]);
      if (race.mode !== 'free' && f.n >= race.stages) endRace(); }
    if (ev.kickHit) send('e', ['k', ev.kickHit.fo.k, ev.kickHit.fo.i, ev.kickHit.side]);
    if (ev.foeBonk) send('e', ['k', ev.foeBonk.fo.k, ev.foeBonk.fo.i, 0]);
    for (const b of foes.bursts) { const c = b[3];                                             // a puff of its own colour, a few stars, a wisp
      burst(30, b[0], b[1], b[2], 5.5, [c[0] * 3.2, c[1] * 3.2, c[2] * 3.2]); burst(12, b[0], b[1], b[2], 3, [3, 3, 3]); flash(b[0], b[1], b[2], 0.6, [c[0] * 2.4, c[1] * 2.4, c[2] * 2.4]);
      for (let i = 0; i < 6; i++) { const a = fx.rnd() * 6.283; fx.emit({ kind: KIND.MIST, p: [b[0], b[1], b[2]], v: [Math.cos(a) * 1.2, 0.6 + fx.rnd(), Math.sin(a) * 1.2], size: 0.22, grow: 1.2, life: 0.5 + fx.rnd() * 0.3, col: [1.5, 1.5, 1.6], alpha: 0.22, grav: -0.5, drag: 2 }); }
      sfx.burst(); }
    foes.bursts.length = 0;
    // winding up a super jump: sparks drawn in around the board, a rising tick
    if (pl.sup > 0.02) {
      supA += dt * (20 + 110 * pl.sup);
      while (supA >= 1) { supA--; const a = fx.rnd() * 6.283, r = 0.5 + fx.rnd() * 0.5, c = pl.sup >= 1 ? ICE : GOLD;
        fx.emit({ kind: KIND.SPARK, p: [pl.x + Math.cos(a) * r, pl.y + 0.03 + fx.rnd() * 0.1, pl.z + Math.sin(a) * r], v: [-Math.cos(a) * r * 3 + fxd * sp, 1.2 + fx.rnd() * 2.5 * pl.sup, -Math.sin(a) * r * 3 + fzd * sp], size: 0.011, life: 0.3, col: c, grav: -2 }); }
      supTick -= dt; if (supTick <= 0) { supTick = 0.085; sfx.tick(pl.sup); }
      if (pl.sup >= 1) shake = Math.max(shake, 0.025);
    }
    // through the gate: streamers for a couple of seconds
    if (finT > 0) { finT -= dt;
      for (let i = 0; i < 3; i++) { const c = CONF[Math.floor(fx.rnd() * CONF.length)], zz = pl.z + 2 + fx.rnd() * 16, xx = W.laneX((fx.rnd() - 0.5) * 12, zz);
        fx.emit({ kind: KIND.LEAF, p: [xx, W.roadY(zz) + 4 + fx.rnd() * 3, zz], v: [(fx.rnd() - 0.5) * 3, -0.5 - fx.rnd(), (fx.rnd() - 0.5) * 3 + sp * 0.4], size: 0.07 + fx.rnd() * 0.05, life: 3 + fx.rnd() * 2, col: c, grav: 1.6, drag: 1.2 }); } }
    if (ev.pop !== undefined) sfx.pop(ev.pop); if (ev.land) sfx.land(ev.land, W.puddle(pl.x, pl.z)); if (ev.push) sfx.push(); if (ev.rail) sfx.rail(); if (ev.bonk) sfx.bonk(); if (ev.splash) sfx.splash(1.5);
    const fresh = tr.toastNew === true;                                                    // a message sounds once, however many steps pass before it is drawn
    if (fresh && rider && (tr.toastCls === 'good' || tr.toastCls === 'gold')) rider.play(AURA[auraI++ % AURA.length], 0.3);      // landed it: show off a little
    if (fresh && tr.toastCls === 'good') sfx.chime(3); if (fresh && tr.toastCls === 'gold') sfx.chime(4); if (fresh) tr.toastNew = 'heard';
    sfx.update({ menu, speed: started ? sp : 0, boost: pl.boosting, dark: mood.exp < 0.86, rolling: pl.ground, grind: !!pl.grind, slide: pl.slide, wet, offroad: !pl.onRoad, rain: mood.rain, snow: mood.snow, night: mood.exp < 0.7 });
    achievements(dt, ev);
    pl.ev = {};
    if (pl.ground && wet && sp > 1) {                                                      // rolling through standing water
      // on the surface: a V of ripples and broken foam spreading from the board's track
      wakeT -= dt; if (wakeT <= 0) { wakeT = 0.047; ripple(pl.x - fxd * 0.2, pl.z - fzd * 0.2, Math.min(1.2, 0.35 + sp * 0.07), fxd, fzd, Math.max(0.06, sp * 0.047 * 0.85)); }
      // in the air: two low fans of beads thrown out and back from the wheels, with fine spray underneath
      const pw = Math.min(1.4, Math.max(0.25, sp / 9)) * (1 + pl.slide * 1.2);
      beadA += pw * 420 * dt; mistA += pw * 80 * dt;
      while (beadA >= 1) { beadA--; const s = fx.rnd() < 0.5 ? -1 : 1, along = fx.rnd() < 0.5 ? 0.2 : -0.2, o = s * 0.11, out = (0.5 + fx.rnd() * fx.rnd() * 3.0) * pw, keep = sp * (0.50 + fx.rnd() * 0.35), b = 0.6 + fx.rnd();
        fx.emit({ kind: KIND.DROP, p: [pl.x + fxd * along + fzd * o, pl.y + 0.02, pl.z + fzd * along - fxd * o], v: [fxd * keep + fzd * s * out, (0.4 + fx.rnd() * 2.4) * pw * (0.5 + out * 0.3), fzd * keep - fxd * s * out],
          size: 0.006 + fx.rnd() * fx.rnd() * 0.022, life: 0.3 + fx.rnd() * 0.5, col: [WATER[0] * b, WATER[1] * b, WATER[2] * b], alpha: 0.9 }); }
      while (mistA >= 1) { mistA--; const s = fx.rnd() < 0.5 ? -1 : 1, out = (0.5 + fx.rnd() * 1.2) * pw, keep = sp * 0.6;
        fx.emit({ kind: KIND.MIST, p: [pl.x - fxd * 0.2 + fzd * s * 0.12, pl.y + 0.05, pl.z - fzd * 0.2 - fxd * s * 0.12], v: [fxd * keep + fzd * s * out, 0.4 + fx.rnd() * 0.7, fzd * keep - fxd * s * out],
          size: 0.07 + fx.rnd() * 0.06, grow: 1.0, life: 0.3 + fx.rnd() * 0.25, col: [1.25, 1.35, 1.45], alpha: 0.14, grav: 3, drag: 2.5 }); }
    }
    if (pl.ground && pl.slide > 0.4 && sp > 2 && !wet) { dustT -= dt; if (dustT <= 0) { dustT = 0.03; dust(1, pl.x, pl.y, pl.z, 0.5, 0.4, pl.onRoad ? 0.14 : 0.28); } }
    if (pl.ground && !pl.onRoad && sp > 4 && fx.rnd() < dt * sp) dust(1, pl.x - fxd * 0.3, pl.y, pl.z - fzd * 0.3, 0.4, 0.5, 0.18);
    if (pl.grind) for (let i = 0; i < 2; i++) fx.emit({ kind: KIND.SPARK, p: [pl.x, pl.y - 0.03, pl.z - fzd * 0.2 * pl.gdir], v: [(fx.rnd() - 0.5) * 3, 0.5 + fx.rnd() * 2.2, fzd * pl.gdir * pl.v * (0.2 + fx.rnd() * 0.5)], size: 0.012, life: 0.25 + fx.rnd() * 0.3, col: [3.2, 1.7, 0.5], grav: 9 });
    // leaves and petals drifting down across the road
    const want = LEAFN[W.biomeAt(pl.z + 30).i];
    if (fx.count(true) < want && fx.rnd() < dt * 30) {
      const b = W.biomeAt(pl.z + 30).i, c = LEAFC[b], v = 0.8 + fx.rnd() * 0.4, zz = pl.z + 4 + fx.rnd() * 55, xx = W.laneX((fx.rnd() - 0.5) * 30, zz);
      fx.emit({ kind: KIND.LEAF, p: [xx, W.h(xx, zz) + 3 + fx.rnd() * 6, zz], v: [-0.6 + fx.rnd(), -0.5, (fx.rnd() - 0.5)], size: 0.07 + fx.rnd() * 0.05, life: 7 + fx.rnd() * 5, col: [c[0] * v, c[1] * v, c[2] * v], grav: 0.9, drag: 1.4, amb: true });
    }
  }

  // Over the last line. The table says who stands where; the page is told, so it can offer another race.
  function standings() { return everyone.filter(a => a.shown !== false).sort(race.mode === 'tricks' ? (a, b) => (b.tr.score || 0) - (a.tr.score || 0) : (a, b) => b.pl.z - a.pl.z); }
  function endRace() {
    race.over = true; letGo();
    const all = standings(), place = all.indexOf(me) + 1, total = tr.runT;
    setTimeout(() => {
      if (!race.over) return;
      hudFin.textContent = ''; const h2 = document.createElement('h2'), em = document.createElement('em'), list = document.createElement('ol');
      h2.textContent = race.mode === 'tricks' ? 'TRICK BATTLE OVER' : 'RACE OVER'; em.textContent = all.length > 1 ? ORD[place - 1] : 'DONE';
      for (const a of all) { const li = document.createElement('li'), b = document.createElement('b'); li.textContent = a.name + '  '; b.textContent = Math.round(a.tr.score || 0).toLocaleString('en-US'); li.appendChild(b); if (a === me) li.className = 'me'; list.appendChild(li); }
      const p = document.createElement('p'); p.textContent = 'time ' + clock(total) + '   ·   score ' + tr.score.toLocaleString('en-US');
      hudFin.append(h2, em, list, p); hudFin.classList.add('show', 'final'); finShow = 1e9;
      if (opts.onEnd) opts.onEnd({ place, of: all.length, score: tr.score, time: Math.round(total * 10) / 10, mode: race.mode });
    }, 2600);
  }
  /* ---------- achievements: remembered in this browser only (localStorage), nothing leaves the machine ---------- */
  const ACH = [
    ['air', 'Lift Off', 'pop your first ollie'], ['flip', 'Head Over Heels', 'land a front flip or a backflip'], ['dflip', 'Twice Round', 'land a double flip'],
    ['super', 'Spring Loaded', 'launch a super jump'], ['djump', 'Thin Air', 'jump again in mid-air'], ['spin', 'Full Spin', 'land a 360'],
    ['kick', 'Boot!', 'kick a spirit off the road'], ['airkick', 'Flying Kick', 'kick a spirit while airborne'], ['kick10', 'Spirit Sweeper', 'kick 10 spirits in one run'],
    ['grind', 'Rail Rider', 'grind 25 m in one go'], ['combo5', 'On a Roll', 'chain 5 stunts in one combo'], ['combo10', 'Unstoppable', 'chain 10 stunts in one combo'],
    ['big', 'Ten Grand', 'bank 10,000 points from one combo'], ['speed', 'Tailwind', 'reach 100 km/h'], ['stage', 'Finish Line', 'clear a stage'],
    ['rankA', 'Show-off', 'clear a stage with rank A'], ['rankS', 'Legend', 'clear a stage with rank S'], ['first', 'Front Runner', 'cross a finish line ahead of every rival'],
    ['storm', 'Storm Chaser', 'ride into the storm'], ['snow', 'First Snow', 'reach the snow pass'], ['night', 'Night Rider', 'reach the thunder night'], ['all', 'Round Trip', 'clear all four stages'],
    ['cork', 'Off Axis', 'land a cork or a rodeo'], ['varial', 'Board Wizard', 'land a varial flip'], ['grabs', 'Grab Bag', 'land 3 different grabs in one run'], ['walk', 'Moonwalker', 'land an airwalk'],
    ['mega', 'Moon Shot', 'launch a mega jump'], ['dash', 'Jet Stream', 'air dash'], ['rkick', 'No Hard Feelings', 'boot another rider'], ['slap', 'Spin Cycle', 'slap a rider into a spin'],
  ];
  const grabsDone = new Set();
  const hudAch = document.getElementById('ach'), hudAchN = document.getElementById('achn'), hudIntro = document.getElementById('intro');
  let got = new Set(); try { got = new Set(JSON.parse(localStorage.getItem('kz_ach') || '[]')); } catch (e) { /* storage blocked: achievements last for this visit */ }
  const achQ = []; let achT = 0, introT = 0, introN = 0, introWait = 0;
  // The whole list, in the big panel: what you have, and what is still to get.
  const achList = document.getElementById('achlist'), achHead = document.getElementById('achhead'), achLi = {};
  for (const a of ACH) { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = a[1]; li.append(b, ' · ' + a[2]); li.title = a[2]; achList.appendChild(li); achLi[a[0]] = li; }
  const achCount = () => { const n = ACH.filter(a => got.has(a[0])).length; hudAchN.textContent = '★ ' + n + ' / ' + ACH.length; achHead.textContent = 'ACHIEVEMENTS  ' + n + ' / ' + ACH.length; for (const a of ACH) achLi[a[0]].classList.toggle('on', got.has(a[0])); };
  function unlock(id) {
    if (got.has(id)) return; got.add(id); achQ.push(ACH.find(a => a[0] === id)); achCount();
    try { localStorage.setItem('kz_ach', JSON.stringify([...got])); } catch (e) { /* see above */ }
  }
  achCount();
  const PLACES = ['GREEN MEADOW', 'STORM COAST', 'SAKURA AVENUE', 'SNOW PASS', 'CEDAR MIST', 'THUNDER NIGHT', 'AUTUMN ROAD', 'SUNSET RUN'];       // one name per biome, two biomes to a stage
  // ev: this step's events, read before they are cleared
  function achievements(dt, ev) {
    if (ev.pop !== undefined) unlock('air'); if (ev.superJump) unlock('super'); if (ev.djump) unlock('djump'); if (ev.megaJump) unlock('mega'); if (ev.dash) unlock('dash'); if (ev.kickRider) unlock('rkick'); if (ev.slapHit) unlock('slap');
    for (const t of tr.feed) {
      if (t.kind === 'front flip' || t.kind === 'backflip') { unlock('flip'); if (!/^(front|back)/.test(t.name)) unlock('dflip'); }
      if (t.kind === 'spin' && parseInt(t.name, 10) >= 360) unlock('spin');
      if (t.kind === 'kick' && !/ider/.test(t.name)) { unlock('kick'); if (t.name !== 'Kick') unlock('airkick'); }
      if (t.kind === 'cork' || t.kind === 'rodeo') unlock('cork'); if (t.kind === 'varial') unlock('varial'); if (t.kind === 'grab4') unlock('walk');
      if (/^grab/.test(t.kind)) { grabsDone.add(t.kind); if (grabsDone.size >= 3) unlock('grabs'); }
    }
    tr.feed.length = 0;
    if (tr.kicks >= 10) unlock('kick10'); if (pl.grind && tr.grindM >= 25) unlock('grind');
    if (tr.list.length >= 5) unlock('combo5'); if (tr.list.length >= 10) unlock('combo10'); if (tr.banked >= 10000) unlock('big');
    if (Math.abs(pl.v) * 3.6 >= 100) unlock('speed');
    const bi = W.biomeAt(pl.z).i; if (started && bi === 1) unlock('storm'); if (started && bi === 3) unlock('snow'); if (started && bi === 5) unlock('night');
    if (ev.finish && tr.fin) { unlock('stage'); if (tr.fin.rank === 'A' || tr.fin.rank === 'S') unlock('rankA'); if (tr.fin.rank === 'S') unlock('rankS'); if (tr.fin.n >= 4) unlock('all'); if (tr.fin.place === 1 && tr.fin.of > 1) unlock('first'); }
    // one card at a time
    if (achT > 0) { achT -= dt; if (achT <= 0) hudAch.classList.remove('show'); }
    else if (achQ.length) { const a = achQ.shift(); hudAch.querySelector('b').textContent = a[1]; hudAch.querySelector('i').textContent = a[2]; hudAch.classList.add('show'); achT = 3.2; sfx.chime(4); }
    // the name of the stage, as you enter it
    const leg = Math.max(0, Math.floor((pl.z - W.FIN_Z) / W.BLEN)) + 1;
    if (started && introN !== leg) { introN = leg; introWait = ev.finish ? 4.6 : 0.4; }
    if (introWait > 0) { introWait -= dt; if (introWait <= 0 && !race.over) { hudIntro.innerHTML = '<small>STAGE ' + Math.ceil(introN / 2) + ' · PART ' + (2 - introN % 2) + '</small>' + PLACES[W.biomeAt((introN - 0.5) * W.BLEN + W.FIN_Z).i]; hudIntro.classList.add('show'); introT = 2.8; } }
    if (introT > 0) { introT -= dt; if (introT <= 0) hudIntro.classList.remove('show'); }
  }

  /* ---------- weather: every stage has its own light, haze and sky ---------- */
  // tint / sat / exp grade the picture; fog + den + sky lay a haze over distance and cloud the sky over; sun / hemi scale the lights
  // (bolt: how often lightning strikes.) In the order of world.js BIOMES.
  const MOOD = [
    { tint: [1, 1, 1], sat: 1, exp: 1, fog: [0.70, 0.82, 0.94], den: 0, sky: 0, sun: 1, hemi: 1, shaft: 1, rain: 0, snow: 0, bolt: 0 },                                   // meadow: clear summer day
    { tint: [0.80, 0.90, 1.02], sat: 0.70, exp: 0.80, fog: [0.36, 0.42, 0.50], den: 0.010, sky: 0.93, sun: 0.22, hemi: 0.85, shaft: 0, rain: 1, snow: 0, bolt: 0.8 },   // storm: grey, pouring
    { tint: [1.04, 0.98, 1.03], sat: 1.05, exp: 1.02, fog: [1.0, 0.80, 0.90], den: 0.0012, sky: 0.16, sun: 1, hemi: 1.05, shaft: 1.1, rain: 0, snow: 0, bolt: 0 },     // sakura: soft pink air
    { tint: [0.94, 1.0, 1.08], sat: 0.80, exp: 1.04, fog: [0.84, 0.89, 0.96], den: 0.0075, sky: 0.86, sun: 0.50, hemi: 1.2, shaft: 0.15, rain: 0, snow: 1, bolt: 0 },   // snow: white sky, flakes
    { tint: [0.90, 1.0, 0.95], sat: 0.95, exp: 0.95, fog: [0.52, 0.68, 0.64], den: 0.0045, sky: 0.45, sun: 0.80, hemi: 0.95, shaft: 1.3, rain: 0, snow: 0, bolt: 0 },   // cedar: forest mist
    { tint: [0.60, 0.72, 1.10], sat: 0.80, exp: 0.58, fog: [0.09, 0.12, 0.24], den: 0.0085, sky: 0.97, sun: 0.10, hemi: 0.60, shaft: 0, rain: 0.6, snow: 0, bolt: 2.6 }, // night: black sky, thunder all round
    { tint: [1.14, 0.95, 0.80], sat: 1.08, exp: 0.98, fog: [1.0, 0.62, 0.36], den: 0.0024, sky: 0.42, sun: 1.05, hemi: 0.9, shaft: 1.6, rain: 0, snow: 0, bolt: 0 },    // autumn: low golden sun
    { tint: [1.20, 0.86, 0.88], sat: 1.15, exp: 0.94, fog: [1.0, 0.48, 0.46], den: 0.0034, sky: 0.55, sun: 0.85, hemi: 0.85, shaft: 2.0, rain: 0, snow: 0, bolt: 0 },   // dusk: the sky on fire
  ];
  const mood = Object.assign({}, MOOD[0], { tint: MOOD[0].tint.slice(), fog: MOOD[0].fog.slice() });
  let snowA = 0, rainA = 0, boltT = 6, flashV = 0, moodInit = false;
  function weather(dt) {
    const b = W.biomeAt(pl.z + 12), A = MOOD[b.i], B = MOOD[b.next], k = moodInit ? Math.min(1, dt * 1.2) : 1; moodInit = true;
    for (const key in A) {
      if (Array.isArray(A[key])) for (let i = 0; i < 3; i++) mood[key][i] += (lerp(A[key][i], B[key][i], b.t) - mood[key][i]) * k;
      else mood[key] += (lerp(A[key], B[key], b.t) - mood[key]) * k;
    }
    W.setGlow(0.42 + 0.5 * ss(1.0, 0.62, mood.exp));                                          // windows and lamps: dim by day, bright after dark
    lights.sun.intensity = LOOK.sunPower * mood.sun; lights.hemi.intensity = LOOK.hemiPower * mood.hemi; scene.environmentIntensity = 0.55 * (0.4 + 0.6 * mood.sun);
    const fxd = Math.sin(cam.yaw), fzd = Math.cos(cam.yaw), sp = Math.abs(pl.v);
    if (mood.snow > 0.05) {                                                                 // flakes drifting down through the air ahead
      snowA += dt * 260 * mood.snow;
      while (snowA >= 1) { snowA--; const f = 2 + fx.rnd() * 34, s = (fx.rnd() - 0.5) * (14 + f * 0.9), x = pl.x + fxd * f + fzd * s, z = pl.z + fzd * f - fxd * s;
        fx.emit({ kind: KIND.DROP, p: [x, pl.y + 0.5 + fx.rnd() * 7.5, z], v: [-0.9 + fx.rnd() * 0.6, -1.1 - fx.rnd() * 0.6, (fx.rnd() - 0.5) * 0.8], size: 0.012 + fx.rnd() * 0.016, life: 2.6 + fx.rnd() * 2, col: [1.5, 1.55, 1.6], alpha: 0.85, grav: 0.25, drag: 0.3 }); }
    }
    if (mood.rain > 0.05) {                                                                 // drops bursting on the road around the rider; lightning now and then
      rainA += dt * 150 * mood.rain;
      while (rainA >= 1) { rainA--; const f = -2 + fx.rnd() * 22, s = (fx.rnd() - 0.5) * 12, x = pl.x + fxd * f + fzd * s, z = pl.z + fzd * f - fxd * s, y = W.ground(x, z);
        for (let i = 0; i < 2; i++) fx.emit({ kind: KIND.DROP, p: [x, y + 0.02, z], v: [(fx.rnd() - 0.5) * 1.4, 0.7 + fx.rnd() * 1.1, (fx.rnd() - 0.5) * 1.4], size: 0.006 + fx.rnd() * 0.006, life: 0.22 + fx.rnd() * 0.15, col: [1.2, 1.35, 1.5], alpha: 0.8 }); }
    }
    if (mood.bolt > 0.05) { boltT -= dt * mood.bolt; if (boltT <= 0) { boltT = 5 + fx.rnd() * 9; flashV = 1.5 + mood.bolt * 0.4; sfx.thunder(); } }
    flashV *= Math.exp(-dt * 7);
    const u = post.uniforms; u.uWxFog.value.set(Math.pow(mood.fog[0], 2.2), Math.pow(mood.fog[1], 2.2), Math.pow(mood.fog[2], 2.2)); u.uWxTint.value.set(mood.tint[0] * mood.exp, mood.tint[1] * mood.exp, mood.tint[2] * mood.exp);
    U.wx.value.set(u.uWxFog.value.x, u.uWxFog.value.y, u.uWxFog.value.z, mood.sky); u.uWxDen.value = mood.den; u.uWxSky.value = mood.sky; u.uWxSat.value = mood.sat; u.uRain.value = mood.rain; u.uFlash.value = flashV * (0.6 + 0.4 * Math.sin(time * 70));
  }

  /* ---------- frame ---------- */
  const hudCombo = document.getElementById('combo'), hudScore = document.getElementById('score'), hudToast = document.getElementById('toast');
  const kb = (k, t) => '<span><kbd>' + k.split(' ').join('</kbd><kbd>') + '</kbd> ' + t + '</span>';
  // One short line, the same everywhere: the game explains itself as you play.
  const SIMPLE = kb('W A S D', 'move') + kb('Space', 'hold, release to jump') + kb('Q E', 'hit') + kb('F', 'trick');
  const KEYBAR = { ground: SIMPLE, air: SIMPLE, grind: SIMPLE };
  const hudKeys = document.getElementById('keys'); let keyMode = '';
  const hudFin = document.getElementById('fin'), hudStage = document.getElementById('stagetxt'), hudStageBar = document.getElementById('stagefill'); let finShow = 0;
  const hudSpeed = document.getElementById('speed'), hudFlow = document.getElementById('flowfill'), hudBiome = q.get('fps') ? document.getElementById('biome') : null;
  const hudTimer = document.getElementById('timer'), hudBoard = document.getElementById('board'), hudRows = document.getElementById('boardrows'), hudDots = document.getElementById('dots');
  const hudJump = document.getElementById('jump'), hudJumpTxt = document.getElementById('jumptxt'), hudJumpFill = document.getElementById('jumpfill'), hudSpeedFill = document.getElementById('speedfill');
  const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') + '.' + Math.floor(t * 10 % 10);
  let best = {}; try { best = JSON.parse(localStorage.getItem('kz_best') || '{}') || {}; } catch (e) { /* storage blocked: best times last for this visit */ }
  let boardT = 0, jumpMode = '';
  // Who is where: everyone in the race, the leader on top. Names are written as text, never as markup.
  function drawBoard() {
    const all = standings();
    hudBoard.classList.toggle('on', all.length > 1);
    while (hudRows.children.length > all.length) hudRows.lastChild.remove();
    while (hudDots.children.length > all.length) hudDots.lastChild.remove();
    all.forEach((a, i) => {
      let row = hudRows.children[i]; if (!row) { row = document.createElement('div'); row.append(document.createElement('u'), document.createElement('em'), document.createElement('s')); hudRows.appendChild(row); }
      row.className = a === me ? 'me' : ''; row.children[0].textContent = i + 1; row.children[1].textContent = a.name; row.children[2].textContent = Math.round(a.tr.score || 0).toLocaleString('en-US');
      row.children[1].style.color = a === me ? '' : a.look.tag;
      let dot = hudDots.children[i]; if (!dot) { dot = document.createElement('i'); hudDots.appendChild(dot); }
      const z0 = (tr.stage.n - 1) * W.FIN + W.FIN_Z; dot.style.left = (clamp((a.pl.z - z0) / W.FIN, 0, 1) * 100).toFixed(1) + '%'; dot.style.background = a === me ? '#fff' : a.look.tag; dot.style.zIndex = a === me ? 3 : 2;
    });
  }
  const send = (kind, data, to) => { if (opts.send) opts.send(kind, data, to); };
  const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
  const TMPQ = new THREE.Quaternion(), TMPV = new THREE.Vector3(), SUNV = new THREE.Vector3(...LOOK.sun), mN = new THREE.Vector3(), mP = new THREE.Vector3();
  let last = 0, time = 0, fps = 60, frameT = 1 / 60, hudT = 0, frameN = 0;
  // Touch devices: when the frame rate stays low, draw less, a step at a time: fewer pixels first, then trees, grass, shadows
  // and the mirror. A step that does not help is undone, and the next kind is tried. A steady 30 is left alone: that is a
  // phone held there by its battery saver, and giving up more would gain nothing.
  const RES = [1, 0.85, 0.7, 0.55], ad = { i: 0, n: 0, t: 0, even: 0, wait: 3, before: 0, k: 0, undo: null, log: [], done: !onTouch };
  // The Graphics setting, touch devices only. high: everything, and adaptRes off. low: see setGraphics. auto: adaptRes, and Low when that is not enough.
  const gfx = { mode: 'auto', low: false }, fast = { on: false, wait: 1, n: 0, t: 0, long: 0 };
  const px = { kind: 'pixels', gain: 1.08, go() { ad.i++; }, undo() { ad.i--; } };
  const STEPS = [px, px, px,
    { kind: 'trees', gain: 1.03, go() { lite.q.tree = 0.6; }, undo() { lite.q.tree = 1; } },
    { kind: 'grass', gain: 1.03, go() { veg.grass.userData.size(Math.round(veg.grass.userData.full * 0.7)); }, undo() { veg.grass.userData.size(veg.grass.userData.full); } },
    { kind: 'shadows', gain: 1.03, go() { lite.q.shadow = 24; }, undo() { lite.q.shadow = 1e9; } },
    { kind: 'mirror', gain: 1.03, go() { lite.q.mirror = 0.5; post.mirrorScale(0.25); }, undo() { lite.q.mirror = 1; post.mirrorScale(0.36); } }];
  const reduced = () => ad.log.reduce((n, s) => n + (s[0] === '+' ? 1 : -1), 0) > 0;
  const gfxName = () => (gfx.mode === 'auto' ? 'Auto (' + (gfx.low ? 'Low' : reduced() ? 'Reduced' : 'High') + ')' : gfx.low ? 'Low' : 'High');
  // Works while playing. wasLow: Auto already found out, on an earlier visit, that this phone needs Low.
  function setGraphics(mode, wasLow) {
    if (!onTouch) return;
    gfx.mode = mode === 'high' || mode === 'low' ? mode : 'auto'; const low = gfx.low = gfx.mode === 'low' || (gfx.mode === 'auto' && !!wasLow), g = veg.grass.userData;
    Object.assign(ad, { i: 0, n: 0, t: 0, even: 0, wait: 3, before: 0, k: 0, undo: null, log: [], last: false, done: low || gfx.mode !== 'auto' });
    Object.assign(lite.q, low ? { tree: 0.35, shadow: 1e9, mirror: 0, reach: 140, cast: false } : { tree: 1, shadow: 1e9, mirror: 1, reach: 1e9, cast: true });
    g.size(low ? Math.min(g.full, 20) : g.full); post.mirrorScale(0.36); post.setLow(low, U); armFast();
  }
  function autoLow() { setGraphics('auto', true); if (opts.onLow) opts.onLow(); }
  // A weak phone should not have to wait for adaptRes: the first second of play is ignored, the next three are averaged, and
  // below 18 frames a second means Low at once. The single longest frame is left out, so that one stutter cannot decide it.
  function armFast() { Object.assign(fast, { on: gfx.mode === 'auto' && !gfx.low, wait: 1, n: 0, t: 0, long: 0 }); }
  function fastCheck(sec) {
    if (!fast.on) return;
    if (!started || menu || away || race.over || frozen > 0 || sec > 2) { armFast(); return; }
    if (fast.wait > 0) { fast.wait -= sec; return; }
    fast.n++; fast.t += sec; fast.long = Math.max(fast.long, sec); if (fast.t < 3) return;
    fast.on = false; if ((fast.n - 1) / (fast.t - fast.long) < 18) autoLow();
  }
  function adaptRes(sec) {
    fastCheck(sec);
    if (ad.done) return;
    if (!started || menu || away || race.over || frozen > 0 || sec > 0.5) { ad.n = ad.t = ad.even = 0; ad.wait = Math.max(ad.wait, 2); return; }
    if (ad.wait > 0) { ad.wait -= sec; return; }
    ad.n++; ad.t += sec; if (sec > 0.029 && sec < 0.038) ad.even++; if (ad.t < 3) return;
    const rate = ad.n / ad.t, capped = rate > 29 && rate < 31.5 && ad.even > ad.n * 0.9; ad.n = ad.t = ad.even = 0;
    if (ad.last) { ad.done = true; if (rate < 25) autoLow(); return; }                     // everything has been tried: was it enough?
    if (ad.undo) {                                                                         // did the last step help?
      const s = ad.undo; ad.undo = null;
      if (rate < ad.before * s.gain) { s.undo(); ad.log.push('-' + s.kind); while (STEPS[ad.k] && STEPS[ad.k].kind === s.kind) ad.k++; ad.wait = 1; if (ad.k >= STEPS.length) ad.last = true; return; }
    }
    if (rate >= 45 || capped) return;
    const s = STEPS[ad.k++]; if (!s) { ad.last = true; return; }
    s.go(); ad.log.push('+' + s.kind); ad.undo = s; ad.before = rate; ad.wait = 1.5;
  }
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, Number(q.get('dpr') || 1.5), gfx.low ? 0.6 : 99) * RES[ad.i], w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { renderer.setSize(w, h, false); post.resize(w, h); camera.aspect = w / h; }
  }
  // Puts one rider and their board where their state says, and poses them. Used for you, the rivals and the friends alike.
  function place(a, dt) {
    const pl = a.pl, tr = a.tr, gy = W.ground(pl.x, pl.z), onSurf = pl.ground || pl.grind;
    const pitch = spr(a.pitchS, 'p', onSurf ? Math.atan(pl.slope) : 0, dt, 14, 0.9);
    const slideYaw = pl.slide * (pl.slideDir || 1) * 1.30;
    const yaw = pl.yaw + (pl.ground ? tr.spinVis : tr.spin) + slideYaw + (pl.spinA || 0);
    // flips turn the whole rider about the middle of the tucked body, across the direction of travel
    // (a cork or a rodeo tips the axis of the flip over to one side)
    const fl = onSurf ? tr.pitchVis : tr.pitch, qFlat = Q.chain(Q.y(yaw), Q.x(-pitch)), ck = tr.cork || 0;
    const qRoot = fl ? Q.chain(Q.y(pl.yaw), Q.z(ck), Q.x(fl), Q.z(-ck), Q.y(yaw - pl.yaw), Q.x(-pitch)) : qFlat;
    const PIV = [0, 0.62, 0], po = fl ? V.sub(Q.rot(qFlat, PIV), Q.rot(qRoot, PIV)) : [0, 0, 0];
    let deck = { q: [0, 0, 0, 1], p: [0, 0, 0] };
    if (a.rider) {
      const rv = a.rv; deck = a.rider.update(dt, time, pl, tr, a.input, gy);
      a.rider.root.position.set(pl.x + po[0], pl.y + po[1], pl.z + po[2]); a.rider.root.quaternion.fromArray(qRoot);
      if (dt > 0) { const v = [(pl.x - rv[0]) / dt, (pl.y - rv[1]) / dt, (pl.z - rv[2]) / dt]; a.rider.post(dt, Math.hypot(v[0], v[1], v[2]) < 60 ? v : [0, 0, 0]); } else a.rider.post(0, [0, 0, 0]);
      rv[0] = pl.x; rv[1] = pl.y; rv[2] = pl.z;
    }
    const bp = V.add(po, Q.rot(qRoot, deck.p));
    a.board.group.position.set(pl.x + bp[0], pl.y + bp[1], pl.z + bp[2]); a.board.group.quaternion.fromArray(Q.mul(qRoot, deck.q));
    a.wheelA += pl.v * dt / 0.027; for (const w of a.board.wheels) w.rotation.x = onSurf && !pl.grind && pl.slide < 0.5 ? a.wheelA : w.rotation.x;
  }
  // What the other riders did this step that everyone should see: spirits kicked away, a finish line crossed.
  function otherEvents(a) {
    const ev = a.pl.ev, sp = Math.abs(a.pl.v), fxd = Math.sin(a.pl.yaw), fzd = Math.cos(a.pl.yaw);
    if (ev.kickHit) { const k = ev.kickHit, lx = fzd * k.side, lz = -fxd * k.side, fc = foeColor(k.fo); foes.kick(k.x, k.y, k.z, lx * 10 + fxd * sp * 0.9, 4.5, lz * 10 + fzd * sp * 0.9, fc); burst(16, k.x, k.y, k.z, 5, [fc[0] * 3, fc[1] * 3, fc[2] * 3]); }
    if (ev.foeBonk) { const k = ev.foeBonk, fc = foeColor(k.fo); burst(20, k.x, k.y, k.z, 4, [fc[0] * 3, fc[1] * 3, fc[2] * 3]); }
    if (ev.kickRider) { const k = ev.kickRider; burst(24, k.x, k.y, k.z, 5, HOT); }
    if (ev.slapHit) { const k = ev.slapHit; burst(16, k.x, k.y, k.z, 4, [3, 3, 2.2], true); }
    if (ev.smash) { const k = ev.smash, push = 5; obst.fling(k.o, fzd * k.side * push + fxd * sp * 0.9, 3.5, -fxd * k.side * push + fzd * sp * 0.9); burst(14, k.x, k.y, k.z, 4, [3, 2.6, 2]); }
    if (ev.finish && a.tr.fin) finished[a.tr.fin.n] = (finished[a.tr.fin.n] || 0) + 1;
    if (ev.reset && a.rider) a.rider.reset();
    a.pl.ev = {};
  }
  let netT = 0;
  function simulate(dt) {
    time += dt; U.time.value = time;
    if (frozen > 0) {                                                                      // lined up, counting down to the start
      frozen -= dt; const n = Math.ceil(frozen);
      if (n !== goT) { goT = n; tr.toast = n > 0 ? String(n) : 'GO!'; tr.toastCls = n > 0 ? 'big' : 'gold'; tr.toastT = 0.9; tr.toastNew = true; sfx.tick(n > 0 ? 0.3 : 1); }
      if (frozen <= 0) { started = true; document.body.classList.add('playing'); setHelp(false); }
    }
    if (touch) autoPush();
    if (started) game.step(dt, time);
    if (race.over) pl.v *= Math.exp(-dt * 1.1);                                            // over the last line: roll to a stop
    const now = performance.now();
    for (let i = others.length - 1; i >= 0; i--) {
      const a = others[i];
      if (a.game) { if (started) a.game.step(dt, time); otherEvents(a); a.shown = true; }
      else { a.shown = a.remote.sync(now) && !a.remote.stale(now); }
    }
    if (W.update(pl.z)) Veg.refresh(W.chunks);
    effects(dt, time); weather(dt);
    foes.update(dt, time, pl); obst.update(dt, time, pl);
    place(me, dt);
    for (const a of others) {
      const near = a.shown && Math.abs(a.pl.z - pl.z) < 260;
      a.board.group.visible = a.tag.visible = near; if (a.rider) a.rider.root.visible = near;
      if (!near) continue;
      place(a, dt); a.tag.position.set(a.pl.x, a.pl.y + 1.82, a.pl.z);
    }
    netT -= dt;
    const c0 = cam.pos.slice(); updateCam(dt); if (dt > 0) fx.camVel.set((cam.pos[0] - c0[0]) / dt, (cam.pos[1] - c0[1]) / dt, (cam.pos[2] - c0[2]) / dt); fx.update(dt, time, W.h);
  }
  function report() { if (opts.send && netT <= 0) { netT = 1 / 15; opts.send('s', packState(pl, tr, input)); } }          // tell the others where you are, 15 times a second, at most once a frame
  function draw(dt) {
    resize();
    camera.position.fromArray(cam.pos); camera.fov = onTouch && !menu && camera.aspect < 1 ? 2 * THREE.MathUtils.RAD2DEG * Math.atan(Math.tan(cam.fov / 2 * THREE.MathUtils.DEG2RAD) * (1.5 - 0.5 * camera.aspect)) : cam.fov; camera.up.set(0, 1, 0); camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
    cam.steer = showSteer(cam.steer || 0, pl.steer, dt);
    if (!camo) camera.rotateZ(-cam.steer * 0.05 * Math.min(1, Math.abs(pl.v) / 8));
    if (shake > 0.002 && !paused) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.exp(-dt * 9); }
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    lights.follow(pl.x + Math.sin(pl.yaw) * 14, pl.y, pl.z + Math.cos(pl.yaw) * 14);
    const ga = veg.grass.userData.ahead(); U.grassC.value.set(cam.pos[0] + Math.sin(cam.yaw) * ga, cam.pos[2] + Math.cos(cam.yaw) * ga); U.pl.value.set(pl.x, pl.y, pl.z);
    renderer.shadowMap.needsUpdate = true;
    // mirror for the wet road: the road's own plane a few metres ahead of the rider
    const mz = pl.z + 3, sl = (W.roadY(mz + 0.5) - W.roadY(mz - 0.5));
    mN.set(0, 1, -sl).normalize(); mP.set(W.roadX(mz), W.roadY(mz) + 0.004, mz);
    if (lite) lite.update(everyone, me, W.chunks, mN, mP, pl);
    if (!gfx.low) post.mirror(scene, camera, mP, mN, [veg.grass, fx.mesh, sea], U);
    // post-process inputs
    const u = post.uniforms, sp = Math.abs(pl.v);
    TMPV.set(pl.x, pl.y + 0.9, pl.z).project(camera); u.uCenter.value.set(TMPV.x * 0.5 + 0.5, TMPV.y * 0.5 + 0.5);
    u.uFocus.value = Math.hypot(cam.pos[0] - pl.x, cam.pos[1] - pl.y, cam.pos[2] - pl.z);
    u.uBlur.value = clamp((sp - 10) / 20, 0, 1) * 0.9 + (pl.boosting ? 0.3 : 0); u.uTime.value = time;
    u.uDof.value = q.get('dof') !== null ? Number(q.get('dof')) : menu ? 0.9 : 0.28;
    TMPV.copy(camera.position).addScaledVector(SUNV, 1000).project(camera);
    const facing = TMPV.z < 1 ? 1 : 0; u.uSunPos.value.set(TMPV.x * 0.5 + 0.5, TMPV.y * 0.5 + 0.5);
    u.uSunVis.value = facing * ss(1.6, 0.9, Math.max(Math.abs(TMPV.x), Math.abs(TMPV.y))) * mood.shaft;
    post.render(scene, camera);
    // HUD
    if (tr.toastNew) { tr.toastNew = false; hudToast.textContent = tr.toast; hudToast.className = 'hud ' + tr.toastCls; void hudToast.offsetWidth; hudToast.classList.add('show'); }
    if (tr.toastT > 0) { tr.toastT -= dt; if (tr.toastT <= 0) hudToast.classList.remove('show'); }
    if (tr.finNew) { tr.finNew = false; const f = tr.fin, nf = v => v.toLocaleString('en-US'), key = 's' + ((f.n - 1) % 4 + 1), isBest = !(best[key] > 0) || f.time < best[key];
      if (isBest) { best[key] = Math.round(f.time * 10) / 10; try { localStorage.setItem('kz_best', JSON.stringify(best)); } catch (e) { /* see above */ } }
      hudFin.innerHTML = '<h2>STAGE ' + f.n + ' CLEAR</h2><em>' + f.rank + '</em><p>stunts <b>' + f.stunts + '</b> &nbsp; style <b>×' + f.style.toFixed(1) + '</b> &nbsp; time <b>' + clock(f.time) + '</b>' + (isBest ? '<u>NEW BEST</u>' : '') + '</p><p>stunt points <b>' + nf(f.pts) + '</b>' + (f.of > 1 ? ' &nbsp; place <b>' + ORD[f.place - 1] + ' of ' + f.of + '</b>' : '') + '</p><h3>BONUS +' + nf(f.bonus + (f.placeBonus || 0)) + '</h3>';
      hudFin.classList.add('show'); finShow = 4.5; }
    if (finShow > 0) { finShow -= dt; if (finShow <= 0) hudFin.classList.remove('show'); }
    hudT -= dt;
    if (tr.dirty || hudT <= 0) {
      if (tr.list.length) {
        const names = tr.list.slice(-4).map(t => t.name).join('  +  ');
        hudCombo.innerHTML = (tr.list.length > 4 ? '…  +  ' : '') + names + '<b>' + game.comboPts().toLocaleString('en-US') + (tr.list.length > 1 ? ' <i>×' + tr.list.length + '</i>' : '') + '</b>';
        hudCombo.classList.add('on');
      } else hudCombo.classList.remove('on');
      hudScore.textContent = tr.score.toLocaleString('en-US'); tr.dirty = false;
    }
    if (hudT <= 0) {
      const mode = pl.grind ? 'grind' : pl.ground ? 'ground' : 'air';
      if (mode !== keyMode) { keyMode = mode; hudKeys.innerHTML = KEYBAR[mode]; }
      hudT = 0.1; hudSpeed.textContent = Math.round(sp * 3.6); hudFlow.style.width = (pl.flow * 100).toFixed(0) + '%'; hudSpeedFill.style.width = (clamp(sp / BOOST_MAX, 0, 1) * 100).toFixed(0) + '%';
      // the jump meter: three thirds, ollie, super, mega
      const jm = pl.charge < 0.08 ? '' : pl.sup >= 1.8 ? 'mega' : pl.sup >= 0.8 ? 'super' : 'on';
      if (jm !== jumpMode) { jumpMode = jm; hudJump.className = 'hud' + (jm ? ' on ' + jm : ''); hudJumpTxt.textContent = jm === 'mega' ? 'MEGA JUMP!' : jm === 'super' ? 'SUPER JUMP · keep holding' : 'JUMP · hold for more'; }
      if (jm) hudJumpFill.style.width = ((pl.charge + pl.sup) / 3 * 100).toFixed(0) + '%';
      const bk = 's' + ((tr.stage.n - 1) % 4 + 1); hudTimer.firstChild.nodeValue = clock(tr.stage.t); hudTimer.lastChild.textContent = best[bk] > 0 ? 'BEST ' + clock(best[bk]) : '';
      boardT -= 0.1; if (boardT <= 0) { boardT = 0.3; drawBoard(); }
      if (hudBiome) hudBiome.textContent = Math.round(fps) + ' fps' + (onTouch ? ', ' + gfxName() : '');
      const left = tr.stage.n * W.FIN + W.FIN_Z - pl.z; const ahead = others.filter(a => a.shown && a.pl.z > pl.z).length, nAll = others.filter(a => a.shown).length + 1;
      hudStage.textContent = 'STAGE ' + tr.stage.n + (race.mode === 'free' ? '' : ' / ' + race.stages) + '  ·  ' + PLACES[W.biomeAt(pl.z).i] + '  ·  ' + Math.max(0, Math.round(left)) + ' m' + (nAll > 1 ? '  ·  ' + ORD[ahead] + ' / ' + nAll : '');
      hudStageBar.style.width = (clamp(1 - left / W.FIN, 0, 1) * 100).toFixed(1) + '%';
    }
  }
  function frame(now) {
    requestAnimationFrame(frame); const real = last ? Math.max(0, now - last) / 1000 || 0.016 : 0.05; last = now; adaptRes(real);
    frameT += (Math.min(real, 1) - frameT) * 0.05; fps = 1 / Math.max(frameT, 1e-3); frameN++;
    if (paused) { try { draw(0); } catch (e) { fail(e); } return; }                        // still drawn, so a new size or graphics setting shows; last keeps moving, so no time is made up afterwards
    // Keep up with the clock: a slow frame is played as several short steps, then drawn once. After a long stall (a hidden tab) only 0.25 s is made up.
    const all = Math.min(0.25, real), n = Math.max(1, Math.ceil(all / 0.05 - 1e-3)); let sum = 0;
    try { for (let i = 0; i < n; i++) sum += advance(all / n); report(); draw(sum); } catch (e) { fail(e); }
  }
  // One step of raw seconds. Returns how much game time that was.
  function advance(raw) {
    // time: stopped for a few frames on a hit, then slow, easing back to full speed
    const tk = freezeT > 0 ? 0.02 : slowT > 0 ? lerp(1, slowK, clamp(slowT / 0.2, 0, 1)) : 1, dt = raw * TS * tk; if (freezeT > 0) freezeT -= raw; else if (slowT > 0) slowT -= raw;
    if (pow.t > 0) { pow.t -= raw; TMPV.set(pow.p[0], pow.p[1], pow.p[2]).project(camera); hudPow.style.left = ((TMPV.x * 0.5 + 0.5) * 100).toFixed(1) + '%'; hudPow.style.top = ((0.5 - TMPV.y * 0.5) * 100).toFixed(1) + '%'; if (pow.t <= 0.45 && !hudPow.classList.contains('fade')) hudPow.classList.add('fade'); }
    simulate(dt); return dt;
  }
  W.update(pl.z); Veg.refresh(W.chunks);
  if (q.get('warp')) { started = true; for (let i = 0; i < Number(q.get('warp')) * 60; i++) { game.step(1 / 60, i / 60); W.update(pl.z); } Veg.refresh(W.chunks); cam.pos = [pl.x, pl.y + 2, pl.z - 4]; cam.yaw = pl.yaw; started = !!q.get('auto'); }
  // Test hooks: sim(seconds) advances the game without waiting for real time.
  /* ---------- hooks for a network layer. Everything that comes in is checked and treated as numbers and plain text, never as code or markup. ---------- */
  // char / deck: what they chose to ride. Numbers, checked against the lists here.
  function peerLook(id, char, deck) { const a = peers.get(id); if (a) wear(a, char, deck); }
  function peerJoin(id, name, char, deck) {
    if (peers.has(id)) { peerLook(id, char, deck); return; }
    if (peers.size >= 7) return;
    let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const r = makeRemote(), a = addActor({ kind: 'peer', id, name: cleanName(name), char, deck, remote: r, pl: r.pl, tr: r.tr, input: r.input, shown: false }, LOOKS[h % LOOKS.length]);
    peers.set(id, a);
  }
  function peerLeave(id) { const a = peers.get(id); if (a) { dropActor(a); peers.delete(id); } }
  function peerState(id, data) { const a = peers.get(id); if (a && validState(data)) a.remote.push(data, performance.now()); }
  function peerEvent(id, d) {
    const a = peers.get(id); if (!a || !Array.isArray(d) || d.length > 6 || !d.slice(1).every(v => typeof v === 'number' && Number.isFinite(v))) return;
    if (d[0] === 'k') {                                                                    // they kicked (or hit) a spirit: it goes for you too
      const fo = W.foeById(d[1], d[2]); if (!fo || !fo.alive) return; fo.alive = false;
      const x = W.laneX(fo.off, fo.z), y = W.ground(x, fo.z) + fo.hov, fc = foeColor(fo), fxd = Math.sin(a.pl.yaw), fzd = Math.cos(a.pl.yaw), side = d[3] > 0 ? 1 : d[3] < 0 ? -1 : 0;
      if (side) foes.kick(x, y, fo.z, fzd * side * 10 + fxd * 6, 4.5, -fxd * side * 10 + fzd * 6, fc); else burst(20, x, y, fo.z, 4, [fc[0] * 3, fc[1] * 3, fc[2] * 3]);
    } else if (d[0] === 'f') { const n = Math.round(d[1]); if (n > 0 && n < 9999) finished[n] = (finished[n] || 0) + 1; }
    else if (d[0] === 'h') {                                                               // they say they booted or slapped you: only believed if they really are right beside you
      if (!a.shown || Math.hypot(a.pl.x - pl.x, a.pl.z - pl.z) > 6 || Math.abs(a.pl.y - pl.y) > 3) return;
      if (game.hit(d[1] < 0 ? -1 : 1, Math.sin(a.pl.yaw), Math.cos(a.pl.yaw), d[2] === 1)) { tr.toast = (d[2] === 1 ? 'SLAPPED BY ' : 'KICKED BY ') + a.name.toUpperCase(); tr.toastNew = true; }
    }
  }
  // Everyone back on the start line, then a countdown. slot: which starting place is yours. o: the host's choices
  // { mode, stages, biome (-1 = all of them in turn), obstacles, rivals }, all optional.
  function restart(slot, seconds, o) {
    race.over = false; hudFin.classList.remove('show', 'final'); finShow = 0; setMenu(false);
    if (o && o.rivals !== undefined) setRivals(o.rivals);
    game.respawn(0, START_LANES[Math.abs(slot | 0) % START_LANES.length]); letGo(); if (onTouch) sfx.start();
    others.forEach((a, i) => { if (a.game) a.game.respawn(1.5 + i * 0.8, START_LANES[(i + 1 + peers.size) % START_LANES.length]); });
    for (const k in finished) delete finished[k]; grabsDone.clear();
    if (o) setup(o); else W.configure({ biome: W.CFG.bio0, lock: W.CFG.lock, obstacles: !!W.CFG.obst });                 // same road: stand everything back up
    cam.pos = [pl.x, pl.y + 2, pl.z - 5]; cam.yaw = pl.yaw; started = false; frozen = Math.max(0.01, Math.min(10, seconds || 3)); goT = 0; setHelp(false); document.body.classList.add('playing'); armFast();
  }
  // Where you stand on the start line while the home screen is up (in a room, everyone gets a place of their own).
  let parkSlot = 0;
  function park(slot) { parkSlot = Math.abs(slot | 0) % START_LANES.length; if (menu) { game.respawn(0, START_LANES[parkSlot]); if (rider) rider.reset(); } }
  // Behind the home screen (on) or playing (off). Going back to the menu parks everyone on the start line.
  function setMenu(on) {
    on = !!on; if (on === menu) return; menu = on; document.body.classList.toggle('menu', on);
    if (on) { race.over = false; hudFin.classList.remove('show', 'final'); finShow = 0; started = false; frozen = 0; game.respawn(0, START_LANES[parkSlot]); letGo(); others.forEach((a, i) => { if (a.game) a.game.respawn(1.5 + i * 0.8, START_LANES[i + 1]); }); if (rider) rider.reset(); }
    else { cam.pos = [pl.x, pl.y + 2, pl.z - 5]; cam.yaw = pl.yaw; }
  }
  api = window.__kz = { peerJoin, peerLeave, peerState, peerEvent, peerLook, restart, setup, setRivals, race, obst, menu: setMenu, park, away: v => { v = !!v; if (v !== away) { away = v; if (onTouch) letGo(); } }, pause: setPaused, res: () => RES[ad.i], tier: () => ad.log.slice(), steps: STEPS, graphics: setGraphics, gfx: () => ({ ...gfx, name: gfxName() }), dbg: () => ({ started, frozen, menu, time }), setName: n => { me.name = cleanName(n); }, setLook: (c, d) => wear(me, c, d), volume: v => sfx.volume(v), chars: CHARS.map(c => c[1]), boards: BOARDS.map(b => b.name), biomes: PLACES, others, everyone, game, me, sfx, pl, cam, tr, input, rider, renderer, scene, W, foes, state: () => ({ x: pl.x, y: pl.y, z: pl.z, v: pl.v, ground: pl.ground, grind: !!pl.grind, score: tr.score, fps, frameN }),
    sim: s => { started = true; for (let i = 0; i < s * 60; i++) simulate(1 / 60); return window.__kz.state(); }, info: () => renderer.info.render };
  setGraphics(opts.graphics, opts.low);
  requestAnimationFrame(frame);
} catch (e) { fail(e); }
return api;
}
if (typeof window !== 'undefined') window.KazeRush = { start };
