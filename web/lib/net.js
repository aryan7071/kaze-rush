// Peer-to-peer rooms. Players' browsers connect straight to each other (WebRTC); this site has no server of its own.
// Trystero introduces the browsers through public relays, with the introduction encrypted by the room code, and
// after that nothing passes through a relay. What this file lets in from another player:
//   - a hello: a name (plain text, stripped to letters and digits), which rider and which deck they picked (two small
//     numbers), and whether they opened the room,
//   - a list of numbers describing their rider, a few times a second,
//   - short number lists for events (a spirit kicked, a finish line crossed, a boot or a slap aimed at you),
//   - from the host only: the race settings (five small numbers) and the signal to start.
// Everything else is dropped. Nothing received is ever run as code or put on the page as markup.
import { joinRoom } from 'trystero';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';        // no I, L, O, 0, 1: easy to read out loud
export function newRoomCode() {
  const r = new Uint32Array(8); crypto.getRandomValues(r);
  return Array.from(r, v => ALPHABET[v % ALPHABET.length]).join('');
}
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const validCode = s => new RegExp('^[' + ALPHABET + ']{8}$').test(s);
export const showCode = s => s.slice(0, 4) + '-' + s.slice(4);

const MAX_PLAYERS = 8;
export const MODES = ['race', 'tricks', 'free'];
export const N_CHARS = 8, N_BOARDS = 8, N_BIOMES = 8;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// Race settings travel as five numbers: mode, biome (-1 = every biome in turn), stages, obstacles, race running.
const pack = (o, racing) => [Math.max(0, MODES.indexOf(o.mode)), o.biome, o.stages, o.obstacles ? 1 : 0, racing ? 1 : 0];
const unpack = d => Array.isArray(d) && d.length === 5 && int(d[0], 0, MODES.length - 1) && int(d[1], -1, N_BIOMES - 1) && int(d[2], 1, 8) && int(d[3], 0, 1) && int(d[4], 0, 1)
  ? { mode: MODES[d[0]], biome: d[1], stages: d[2], obstacles: d[3] === 1, racing: d[4] === 1 } : null;

// api: the hooks the game engine returns. look: { char, board }. host: true for whoever opened the room.
// onChange({ players, waiting, error, host, options, racing }) is called whenever the room changes; onGo(options) when a race starts.
export function connect({ code, name, look, host, api, onChange, onGo }) {
  // identity 'none': a throwaway id for this visit only, nothing kept in the browser
  const room = joinRoom({ appId: 'kaze-rush.p2p.v3', password: code, maxUsers: MAX_PLAYERS, identity: 'none' }, code);
  const state = room.makeAction('s'), event = room.makeAction('e'), hello = room.makeAction('n'), go = room.makeAction('go'), opt = room.makeAction('o');
  const peers = new Map();                                  // peerId -> { name, char, board, host, n: messages this second, t: when that second began, goT }
  const me = { char: look.char, board: look.board };
  let selfId = '', error = null, left = false, options = null, racing = false;
  // Start line places are worked out the same way by everyone: ids in alphabetical order.
  const ids = () => [selfId, ...peers.keys()].sort(), slot = () => ids().indexOf(selfId);
  // The host is whoever opened the room. If they have gone, the first id in the list takes over, so a room is never stuck.
  const hostId = () => { const hs = [...peers].filter(([, p]) => p.name && p.host).map(([id]) => id); if (host) hs.push(selfId); hs.sort(); return hs.length ? hs[0] : ids()[0]; };
  const emit = () => { if (left) return; api.park(slot());
    onChange({ players: [...peers].filter(([, p]) => p.name).map(([id, p]) => ({ id, name: p.name, char: p.char, board: p.board, host: id === hostId() })), waiting: [...peers.values()].filter(p => !p.name).length, error, host: hostId() === selfId, options, racing }); };
  room.getSelf().then(s => { selfId = s.peerId; emit(); }).catch(() => {});
  // A cap on how much any one player can send: more than this is ignored.
  const allow = (p, max) => { const now = performance.now(); if (now - p.t > 1000) { p.t = now; p.n = 0; } return ++p.n <= max; };
  const helloMsg = () => [name, me.char, me.board, host ? 1 : 0];
  function begin(o) { racing = true; options = o; api.restart(slot(), 3, { mode: o.mode, biome: o.biome, stages: o.stages, obstacles: o.obstacles, rivals: 0 }); onGo(o); emit(); }   // a room race has no computer riders: every game would move them differently

  room.onPeerJoin(({ peerId }) => {
    if (peers.size >= MAX_PLAYERS - 1) return;
    peers.set(peerId, { name: null, char: 0, board: 0, host: false, n: 0, t: 0, goT: 0 });
    hello.send(helloMsg(), { target: peerId }).catch(() => {});
    if (hostId() === selfId && options) opt.send(pack(options, racing), { target: peerId }).catch(() => {});
    emit();
  });
  room.onPeerLeave(({ peerId }) => { if (peers.delete(peerId)) { api.peerLeave(peerId); emit(); } });
  hello.onMessage((data, { peerId }) => {
    const p = peers.get(peerId);
    if (!p || !allow(p, 40) || !Array.isArray(data) || data.length !== 4 || typeof data[0] !== 'string' || data[0].length > 64 || !int(data[1], 0, N_CHARS - 1) || !int(data[2], 0, N_BOARDS - 1) || !int(data[3], 0, 1)) return;
    const first = !p.name;
    if (first) { p.name = data[0].replace(/[^\p{L}\p{N} _\-]/gu, '').slice(0, 14) || 'Rider'; p.host = data[3] === 1; }      // a name and the host flag are taken once
    p.char = data[1]; p.board = data[2];
    if (first) api.peerJoin(peerId, p.name, p.char, p.board); else api.peerLook(peerId, p.char, p.board);
    emit();
  });
  state.onMessage((data, { peerId }) => { const p = peers.get(peerId); if (p && p.name && allow(p, 40)) api.peerState(peerId, data); });
  event.onMessage((data, { peerId }) => { const p = peers.get(peerId); if (p && p.name && allow(p, 40)) api.peerEvent(peerId, data); });
  opt.onMessage((data, { peerId }) => {
    const p = peers.get(peerId), o = unpack(data); if (!p || !p.name || !allow(p, 40) || !o || peerId !== hostId()) return;
    const was = racing; options = o; racing = o.racing;
    if (o.racing && !was) begin(o); else emit();                                         // walked into a race already running: join it
  });
  go.onMessage((data, { peerId }) => {
    const p = peers.get(peerId), o = unpack(data), now = performance.now(); if (!p || !p.name || !o || peerId !== hostId() || now - p.goT < 4000) return;
    p.goT = now; begin(o);
  });
  room.onError(err => { error = err && err.code ? String(err.code) : 'connection problem'; emit(); });

  return {
    // to: one player's id (a boot or a slap is only told to the rider it landed on), or nothing for everyone
    send(kind, data, to) { if (left || !peers.size || (to && !peers.has(to))) return; (kind === 's' ? state : event).send(data, to ? { target: to } : undefined).catch(() => {}); },
    setLook(char, board) { me.char = char; me.board = board; if (peers.size) hello.send(helloMsg()).catch(() => {}); },
    // host only: show everyone the settings; start the race; say it is over
    setOptions(o) { if (hostId() !== selfId) return; options = o; if (peers.size) opt.send(pack(o, racing)).catch(() => {}); emit(); },
    startRace(o) { if (hostId() !== selfId) return; if (peers.size) go.send(pack(o, true)).catch(() => {}); begin(o); },
    endRace() { racing = false; if (hostId() === selfId && options && peers.size) opt.send(pack(options, false)).catch(() => {}); emit(); },
    leave() { left = true; for (const id of peers.keys()) api.peerLeave(id); peers.clear(); room.leave().catch(() => {}); },
  };
}
