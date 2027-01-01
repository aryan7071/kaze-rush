'use client';
// The front door. The game engine (public/game, built from ../game3) starts at once and runs behind the home screen,
// so the rider you pick is the real one, standing on the real road. From here: skate alone, open a room, or join one.
// What this page keeps, it keeps in this browser only (localStorage): your name, your rider and deck, your volumes, your graphics setting.
import { useEffect, useRef, useState } from 'react';
import { newRoomCode, cleanCode, validCode, showCode, connect } from '../lib/net';

const loadScript = src => new Promise((resolve, reject) => {
  const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('could not load ' + src)); document.head.appendChild(s);
});
// Names are letters, digits, spaces, _ and - only: the same rule every other player's game applies to it.
const tidy = s => String(s).replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 14) || 'Rider';
// Buttons shown during play must never keep keyboard focus, or Space (jump) would press them.
const noKeys = { tabIndex: -1, onKeyDown: e => e.preventDefault(), onKeyUp: e => e.preventDefault(), onMouseUp: e => e.currentTarget.blur() };

// These lists mirror the engine's (game3/src/rider.js CHARS and BOARDS, world.js BIOMES): same order, same length.
const CHARS = [['shibu', 'Shibu'], ['shino', 'Shino'], ['fumi', 'Fumi'], ['vivi', 'Vivi'], ['vita', 'Vita'], ['ruby', 'Ruby'], ['dark', 'Yami'], ['kai', 'Kai']];
const BOARDS = [['Sunset', '#fa4d80', '#ffbd2e'], ['Ocean', '#1abff2', '#1f38b3'], ['Mint', '#8cf2c7', '#f5faeb'], ['Blaze', '#f2241a', '#ff8c0d'], ['Midnight', '#6b33d9', '#0f0d29'], ['Blossom', '#fff5f7', '#ff94c2'], ['Volt', '#b8fa1f', '#faeb1a'], ['Gold', '#facc40', '#996b14']];
const BIOMES = ['World tour', 'Green Meadow', 'Storm Coast', 'Sakura Avenue', 'Snow Pass', 'Cedar Mist', 'Thunder Night', 'Autumn Road', 'Sunset Run'];
const MODES = [['race', 'Race', 'First over the last finish line wins.'], ['tricks', 'Trick battle', 'Most points when you cross the last line wins.'], ['free', 'Free skate', 'No finish, no clock. Just skate.']];
const GRAPHICS = [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']];
// When Auto finds a phone too slow and goes to Low, that is remembered with this number. Raise it after making the game
// faster: a Low remembered under any other number is forgotten, and those phones are tested again.
const LOW_TEST = 1;
const DEFAULTS = { mode: 'race', biome: -1, stages: 2, obstacles: true, rivals: 3 };
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

const load = (key, fallback) => { try { const v = JSON.parse(window.localStorage.getItem(key)); return v && typeof v === 'object' ? { ...fallback, ...v } : fallback; } catch (e) { return fallback; } };
const save = (key, v) => { try { window.localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage blocked: the choice lasts for this visit */ } };
const num = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);

function Segment({ value, options, onChange, disabled }) {
  return <div className="seg">{options.map(([v, label]) => <button key={String(v)} className={v === value ? 'on' : ''} disabled={disabled} onClick={() => onChange(v)}>{label}</button>)}</div>;
}
// The race settings. Whoever is not the host sees them, and cannot change them.
function RaceOptions({ o, set, locked, solo }) {
  const mode = MODES.find(m => m[0] === o.mode) || MODES[0];
  return (
    <div className="opts">
      <h3>Mode</h3>
      <Segment value={o.mode} disabled={locked} onChange={v => set({ ...o, mode: v })} options={MODES.map(m => [m[0], m[1]])} />
      <p className="hint">{mode[2]}</p>
      <h3>Where</h3>
      <select value={o.biome} disabled={locked} onChange={e => set({ ...o, biome: Number(e.target.value) })}>
        {BIOMES.map((b, i) => <option key={b} value={i - 1}>{b}</option>)}
      </select>
      {o.mode !== 'free' && <><h3>Stages <b>{o.stages}</b> <i>about {Math.round(o.stages * 1.1)} min</i></h3>
        <input type="range" min="1" max="8" step="1" value={o.stages} disabled={locked} onChange={e => set({ ...o, stages: Number(e.target.value) })} /></>}
      <h3>Obstacles</h3>
      <Segment value={o.obstacles} disabled={locked} onChange={v => set({ ...o, obstacles: v })} options={[[true, 'On'], [false, 'Off']]} />
      <p className="hint">{o.obstacles ? 'Cars, barriers and cones in the road: hop them, or smash through on a boost.' : 'A clear road. Parked cars stay at the kerb.'}</p>
      {solo && o.mode !== 'free' && <><h3>Rivals <b>{o.rivals}</b></h3>
        <input type="range" min="0" max="5" step="1" value={o.rivals} onChange={e => set({ ...o, rivals: Number(e.target.value) })} /></>}
    </div>
  );
}

export default function Page() {
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState('home');             // home, solo, lobby, play
  const [panel, setPanel] = useState(null);                 // look, settings, credits: a sheet over whatever screen is up
  const [name, setName] = useState('');
  const [look, setLook] = useState({ char: 0, board: 0 });
  const [vol, setVol] = useState({ music: 30, sfx: 20 });
  const [gfx, setGfx] = useState('auto');
  const [opts, setOpts] = useState(DEFAULTS);
  const [joinCode, setJoinCode] = useState('');
  const [invited, setInvited] = useState(false);
  const [room, setRoom] = useState(null);
  const [info, setInfo] = useState({ players: [], waiting: 0, error: null, host: false, options: null, racing: false });
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const api = useRef(null), net = useRef(null), mount = useRef(null), booted = useRef(false);

  // Start the engine behind the menu, with whatever this browser remembers.
  useEffect(() => {
    if (booted.current) return; booted.current = true;
    // An invite link carries the room code after the #, which browsers never send to a server.
    const m = /room=([A-Za-z0-9-]+)/.exec(window.location.hash), code = m ? cleanCode(m[1]) : '';
    if (validCode(code)) { setJoinCode(code); setInvited(true); }
    const me = load('kz_me', { name: '', char: 0, board: 0 }), v = load('kz_vol2', { music: 30, sfx: 20 }), o = load('kz_race', DEFAULTS), g = load('kz_gfx', { mode: 'auto', low: 0 });
    const myLook = { char: num(me.char, 0, CHARS.length - 1, 0), board: num(me.board, 0, BOARDS.length - 1, 0) }, myVol = { music: num(v.music, 0, 100, 80), sfx: num(v.sfx, 0, 100, 80) };
    const myGfx = GRAPHICS.some(x => x[0] === g.mode) ? g.mode : 'auto'; setGfx(myGfx);
    setName(typeof me.name === 'string' ? me.name.slice(0, 14) : ''); setLook(myLook); setVol(myVol);
    setOpts({ mode: MODES.some(x => x[0] === o.mode) ? o.mode : 'race', biome: num(o.biome, -1, 7, -1), stages: num(o.stages, 1, 8, 2), obstacles: o.obstacles !== false, rivals: num(o.rivals, 0, 5, 3) });
    (async () => {
      try {
        if (!window.KazeRush) await loadScript('game/game.js?v=4');
        api.current = window.KazeRush.start({ mount: mount.current, charsUrl: 'game/chars/', menu: true, rivals: 0, name: tidy(me.name || ''), char: myLook.char, board: myLook.board,
          graphics: myGfx, low: g.low === LOW_TEST, onLow: () => save('kz_gfx', { mode: 'auto', low: LOW_TEST }),
          send: (kind, data, to) => { if (net.current) net.current.send(kind, data, to); }, onEnd: r => setResult(r) });
        if (!api.current) throw new Error('the game could not start on this device');
        api.current.volume({ music: myVol.music / 100, sfx: myVol.sfx / 100 });
        setReady(true);
      } catch (e) { setProblem(String((e && e.message) || e)); }
    })();
    return () => { if (net.current) net.current.leave(); };
  }, []);

  // A sheet open over the game: the thumb controls let go until it closes. Alone, Settings also pauses the race; in a room it never does.
  useEffect(() => {
    if (!api.current) return;
    api.current.away(screen === 'play' && !!panel); api.current.pause(screen === 'play' && !room && panel === 'settings');
  }, [panel, screen, room]);

  // Esc during play: the settings sheet, with the way out.
  useEffect(() => {
    const onKey = e => { if (e.code === 'Escape') setPanel(p => (p ? null : screen === 'play' ? 'settings' : null)); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [screen]);

  const rename = v => { setName(v); save('kz_me', { name: v, ...look }); if (api.current) api.current.setName(tidy(v)); };
  const wear = l => { setLook(l); save('kz_me', { name, ...l }); if (api.current) api.current.setLook(l.char, l.board); if (net.current) net.current.setLook(l.char, l.board); };
  const loud = v => { setVol(v); save('kz_vol2', v); if (api.current) api.current.volume({ music: v.music / 100, sfx: v.sfx / 100 }); };
  const draw = mode => { setGfx(mode); save('kz_gfx', { mode, low: 0 }); if (api.current) api.current.graphics(mode); };      // choosing Auto, even again, tests the phone again
  const choose = o => { setOpts(o); save('kz_race', o); if (net.current) net.current.setOptions(o); };

  function startSolo() { setResult(null); setPanel(null); api.current.restart(0, 3, { ...opts, rivals: opts.mode === 'free' ? 0 : opts.rivals }); setScreen('play'); }
  function openRoom(code, host) {
    setProblem('');
    try {
      api.current.setRivals(0);
      net.current = connect({ code, name: tidy(name), look, host, api: api.current, onChange: setInfo, onGo: () => { setResult(null); setPanel(null); setScreen('play'); } });
      if (host) net.current.setOptions(opts);
      setRoom(code); window.history.replaceState(null, '', '#room=' + code); setScreen('lobby');
    } catch (e) { setProblem(String((e && e.message) || e)); }
  }
  function leaveRoom() {
    if (net.current) net.current.leave(); net.current = null; setRoom(null); setInvited(false); setJoinCode('');
    setInfo({ players: [], waiting: 0, error: null, host: false, options: null, racing: false });
    window.history.replaceState(null, '', window.location.pathname); toMenu('home');
  }
  // Back behind the menu: the road is parked, the rider stands for the camera again.
  function toMenu(where) { setResult(null); setPanel(null); api.current.menu(true); if (net.current) net.current.endRace(); setScreen(where); }
  function again() { setResult(null); if (room) net.current.startRace(info.options || opts); else startSolo(); }
  const link = () => window.location.origin + window.location.pathname + '#room=' + room;
  async function copy() {
    try { await navigator.clipboard.writeText(link()); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch (e) { window.prompt('Copy this link and send it to your friends:', link()); }
  }

  const typed = cleanCode(joinCode), canJoin = validCode(typed), playing = screen === 'play';
  const shown = room && !info.host && info.options ? { ...opts, ...info.options } : opts;       // in someone else's room: their settings
  return (
    <main className={playing ? 'playing' : 'front'}>
      <div ref={mount} />
      {!ready && (
        <div className="boot">
          <h1>KAZE <span>RUSH</span></h1>
          {problem ? <p className="bad">{problem}</p> : <p className="note">Loading the road…</p>}
        </div>
      )}

      {ready && !playing && (
        <div className="side">
          <h1>KAZE <span>RUSH</span></h1>
          {screen === 'home' && (
            <div className="card">
              <p className="tag">skate the coast road · throw flips · slap your friends</p>
              <label>Your name
                <input value={name} maxLength={14} placeholder="Rider" onChange={e => rename(e.target.value)} />
              </label>
              {invited
                ? <button className="big" onClick={() => openRoom(typed, false)}>Join room {showCode(typed)}</button>
                : <button className="big" onClick={() => setScreen('solo')}>Play</button>}
              <button onClick={() => openRoom(newRoomCode(), true)}>Create a room <i>play with friends</i></button>
              {!invited && (
                <div className="row">
                  <input value={joinCode} placeholder="room code" maxLength={9} onChange={e => setJoinCode(e.target.value)} />
                  <button disabled={!canJoin} onClick={() => openRoom(typed, false)}>Join</button>
                </div>
              )}
              {invited && <button onClick={() => setScreen('solo')}>Play solo</button>}
              <div className="row">
                <button onClick={() => setPanel('look')}>Rider &amp; board</button>
                <button onClick={() => setPanel('settings')}>Settings</button>
              </div>
              {problem && <p className="bad">{problem}</p>}
              <p className="fine">Rooms are peer-to-peer: your browser connects straight to your friends&apos; browsers. No account, nothing stored on a server. Players in a room can see each other&apos;s IP address, as with any direct connection, so share room links only with people you trust. <a onClick={() => setPanel('credits')}>Credits &amp; licences</a></p>
            </div>
          )}
          {screen === 'solo' && (
            <div className="card">
              <RaceOptions o={opts} set={choose} solo />
              <button className="big" onClick={startSolo}>Start</button>
              <div className="row">
                <button onClick={() => setPanel('look')}>Rider &amp; board</button>
                <button onClick={() => setScreen('home')}>Back</button>
              </div>
            </div>
          )}
          {screen === 'lobby' && (
            <div className="card">
              <div className="code">ROOM <b>{showCode(room)}</b><button onClick={copy}>{copied ? 'Link copied ✓' : 'Copy invite link'}</button></div>
              <ul className="who">
                <li><img src={'game/chars/' + CHARS[look.char][0] + '.webp'} alt="" />{tidy(name)} <i>you{info.host ? ' · host' : ''}</i></li>
                {info.players.map(p => <li key={p.id}><img src={'game/chars/' + CHARS[p.char][0] + '.webp'} alt="" />{p.name}{p.host && <i>host</i>}</li>)}
              </ul>
              {info.players.length === 0 && <p className="hint">{info.waiting ? 'Someone is connecting…' : 'Waiting for friends. Send them the link.'}</p>}
              {info.error && <p className="bad">{info.error === 'room-full' ? 'This room is full.' : 'Connection problem: ' + info.error}</p>}
              <RaceOptions o={shown} set={choose} locked={!info.host} />
              {info.host
                ? <button className="big" onClick={() => net.current.startRace(opts)}>Start race</button>
                : <p className="note">{info.racing ? 'Race running: you join at the next start.' : 'The host picks the settings and starts the race.'}</p>}
              <div className="row">
                <button onClick={() => setPanel('look')}>Rider &amp; board</button>
                <button onClick={leaveRoom}>Leave room</button>
              </div>
            </div>
          )}
        </div>
      )}

      {ready && playing && (
        <>
          <button {...noKeys} className="gear" onClick={() => setPanel(panel ? null : 'settings')} aria-label="Settings">☰</button>
          {result && !panel && (
            <div className="after">
              {(!room || info.host) ? <button {...noKeys} className="big" onClick={again}>Race again</button> : <span>Waiting for the host to start the next race…</span>}
              <button {...noKeys} onClick={() => toMenu(room ? 'lobby' : 'solo')}>{room ? 'Back to the room' : 'Change settings'}</button>
            </div>
          )}
        </>
      )}

      {panel && (
        <div className="sheet" onClick={e => { if (e.target === e.currentTarget) setPanel(null); }}>
          <div className={'card ' + panel}>
            {panel === 'look' && (<>
              <h2>Rider</h2>
              <div className="grid">{CHARS.map(([id, label], i) => (
                <button key={id} className={look.char === i ? 'on' : ''} onClick={() => wear({ ...look, char: i })}><img src={'game/chars/' + id + '.webp'} alt="" /><span>{label}</span></button>))}</div>
              <h2>Board</h2>
              <div className="grid decks">{BOARDS.map(([label, a, b], i) => (
                <button key={label} className={look.board === i ? 'on' : ''} onClick={() => wear({ ...look, board: i })}><u style={{ background: 'linear-gradient(90deg,' + a + ',' + b + ')' }} /><span>{label}</span></button>))}</div>
            </>)}
            {panel === 'settings' && (<>
              <h2>Settings</h2>
              <h3>Music <b>{vol.music}</b></h3>
              <input type="range" min="0" max="100" value={vol.music} onChange={e => loud({ ...vol, music: Number(e.target.value) })} />
              <h3>Sound effects <b>{vol.sfx}</b></h3>
              <input type="range" min="0" max="100" value={vol.sfx} onChange={e => loud({ ...vol, sfx: Number(e.target.value) })} />
              <div className="fingers"><div className="opts">
                <h3>Graphics</h3>
                <Segment value={gfx} onChange={draw} options={GRAPHICS} />
                <p className="hint">{gfx === 'auto' ? 'Picks what this phone can keep up with. Tap Auto to test again.' : gfx === 'high' ? 'Everything on. Best on a fast phone.' : 'Simpler picture, much less work for the phone.'}</p>
              </div></div>
              <h3 className="keyed">Keys</h3>
              <p className="keys keyed"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move &nbsp; <kbd>Space</kbd> hold, release to jump (hold longer for a super jump) &nbsp; <kbd>Q</kbd><kbd>E</kbd> hit &nbsp; <kbd>F</kbd> tap in the air, flips on release &nbsp; <kbd>Shift</kbd> boost &nbsp; <kbd>Tab</kbd> all tricks</p>
              <h3 className="fingers">Controls</h3>
              <p className="keys fingers"><kbd>Stick</kbd> steer, pull down to brake, flick up or down in the air to flip &nbsp; <kbd>Jump</kbd> hold, release to jump (hold longer for a super jump), tap again in the air &nbsp; <kbd>Flip</kbd><kbd>Grab</kbd> tap for board tricks (they start on release), hold for grabs &nbsp; <kbd>Hit</kbd> kick, or slap a rider right beside you &nbsp; <kbd>Boost</kbd> uses flow</p>
              {playing && <div className="row">
                <button onClick={() => toMenu(room ? 'lobby' : 'home')}>{room ? 'Back to the room' : 'Quit to menu'}</button>
                {room && <button onClick={leaveRoom}>Leave room</button>}
              </div>}
            </>)}
            {panel === 'credits' && (<>
              <h2>Credits &amp; licences</h2>
              <p className="hint">Everything in this game is either written for it or under a licence that allows free and commercial use.</p>
              <ul className="credits">
                <li><b>Riders</b> VRoid Project sample avatars, released under CC0 (public domain). Textures resized for the web.</li>
                <li><b>World, boards, cars, buildings, effects</b> made in code for this game. No downloaded models or textures.</li>
                <li><b>Music and sound</b> synthesised live in your browser by the game. No samples or recordings.</li>
                <li><b>three.js</b> MIT · <b>@pixiv/three-vrm</b> MIT · <b>Trystero</b> MIT · <b>React</b> MIT · <b>Next.js</b> MIT</li>
                <li><b>Inspiration</b> inspired by Sora Drift by Somnath Mahanta. A separate project: no code or assets from it are used here.</li>
                <li><a href="THIRD-PARTY-LICENSES.txt" target="_blank" rel="noopener noreferrer">Full third-party licences</a></li>
              </ul>
            </>)}
            <button className="big" onClick={() => setPanel(null)}>Done</button>
          </div>
        </div>
      )}
    </main>
  );
}
