// Sound, all synthesised, no audio files: urethane wheels on asphalt (a low rumble, a whirr on top, clicks over cracks),
// wind at speed, the wooden clack of an ollie and of the landing, foot scuffs, grinding, sliding, water, birds and the sea.
// Music too: a small synthesised band whose tempo and line-up follow your speed (see the music section below).
// A browser only lets sound start after a key press, so everything is built in start().
export function makeAudio() {
  let ctx = null, held = false, out, meter, white, brown, V = null, last = 0, seam = 3, birdT = 1.5, bugT = 0, gullT = 8, owlT = 5;
  // Two volume knobs, 0..1 each: music, and everything else. Kept here so they can be set before sound has started.
  const vol = { music: 0.3, sfx: 0.2 }, SFX_GAIN = 1.9, MUS_GAIN = 2.3;
  function applyVol() { if (!ctx) return; out.gain.setTargetAtTime(SFX_GAIN * vol.sfx, ctx.currentTime, 0.05); mus.gain.setTargetAtTime(MUS_GAIN * vol.music, ctx.currentTime, 0.05); }
  const rnd = Math.random;
  /* ---------- music ----------
     Four chords round and round (C G Am F; in dark weather the same four starting on the minor). What plays depends on
     how fast you are going: standing still it is a pad, a slow bass and a few bell notes; pushing adds drums, an arpeggio
     and the tune; boosting doubles the arpeggio, lifts everything a tone and pushes the tempo right up. */
  let mus = null, musOn = true, mInt = 0, mLift = 0, mDark = false, mStep = 0, mNext = 0, mKey = 0, mSeq = [0, 1, 2, 3], mBpm = 88;
  const CHORD = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];
  const TUNE = [
    [16, -1, 19, -1, 16, 14, 12, -1], [14, -1, 19, -1, 14, 11, 14, -1], [12, -1, 16, -1, 21, -1, 19, 16], [17, -1, 21, 19, 17, -1, 14, -1],
    [19, -1, 16, 19, 24, -1, 19, -1], [23, -1, 19, 23, 26, -1, 23, -1], [21, -1, 24, -1, 21, 19, 16, -1], [17, 19, 21, -1, 24, -1, -1, -1],
  ];
  const hz = semi => 261.63 * Math.pow(2, (semi + mKey) / 12);
  function mTone(t, f0, f1, vol, dur, type, att) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(vol, t + (att || 0.005)); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(mus); o.start(t); o.stop(t + dur + 0.03);
  }
  function mNoise(t, type, freq, vol, dur) {
    const src = ctx.createBufferSource(); src.buffer = white; src.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(mus); src.start(t, rnd() * 2); src.stop(t + dur + 0.03);
  }
  function mPlay(t, d) {                                                       // one sixteenth note, d seconds long, starting at t
    const s = mStep % 16, bar = Math.floor(mStep / 16) % 8, I = mInt, hot = mLift > 0.5;
    if (s === 0 && bar % 4 === 0) mSeq = mDark ? [2, 3, 0, 1] : [0, 1, 2, 3];
    if (s === 0) mKey = hot ? 2 : 0;
    const ci = mSeq[bar % 4], ch = CHORD[ci], tune = TUNE[(bar < 4 ? 0 : 4) + ci];
    if (s === 0) for (const n of ch) mTone(t, hz(n), hz(n), 0.030 * (1 - 0.55 * I), d * 16, 'triangle', 0.09);                    // pad
    // bass: one long note when calm, a bouncing line when fast
    if (I < 0.25) { if (s === 0) mTone(t, hz(ch[0] - 24), hz(ch[0] - 24), 0.20, d * 10, 'sine', 0.02); }
    else if (I < 0.6 ? (s === 0 || s === 6 || s === 8 || s === 14) : s % 2 === 0) mTone(t, hz(ch[0] - 24 + (I >= 0.6 && s % 4 === 2 ? 12 : 0)), hz(ch[0] - 24 + (I >= 0.6 && s % 4 === 2 ? 12 : 0)), 0.19, d * 1.8, 'triangle');
    // arpeggio up and down the chord: eighths, then sixteenths
    if (I > 0.3 && (hot || I > 0.72 || s % 2 === 0)) { const n = ch[[0, 1, 2, 1][(hot || I > 0.72 ? s : s / 2) % 4]] + (hot ? 24 : 12); mTone(t, hz(n), hz(n), 0.020 + 0.012 * I, d * 1.5, 'square'); }
    // the tune: a few bell notes when calm, all of it when moving
    if (s % 2 === 0) { const n = tune[s / 2];
      if (n >= 0 && (I > 0.42 || s % 8 === 0)) { const v = I > 0.42 ? 0.060 : 0.042; mTone(t, hz(n), hz(n), v, d * (I > 0.42 ? 2.6 : 7), I > 0.42 ? 'triangle' : 'sine'); if (I > 0.42) mTone(t, hz(n + 12), hz(n + 12), v * 0.22, d * 1.6, 'square'); } }
    // drums
    if (I > 0.2 && (I > 0.65 ? s % 4 === 0 : (s === 0 || s === 8 || (I > 0.45 && s === 10)))) mTone(t, 150, 45, 0.55, 0.13, 'sine');
    if (I > 0.4 && (s === 4 || s === 12)) { mNoise(t, 'bandpass', 1900, 0.20, 0.11); mTone(t, 210, 150, 0.12, 0.08, 'triangle'); }
    if (I > 0.3 && s % 4 === 2) mNoise(t, 'highpass', 7000, 0.055, 0.04);
    if (I > 0.75 && s % 2 === 1) mNoise(t, 'highpass', 8000, 0.028, 0.025);
    if (hot && s % 4 === 0) mNoise(t, 'highpass', 6000, 0.04, 0.09);
  }
  // Called about 30 times a second: lines up the notes for the next fifth of a second.
  function mTick(s, dt) {
    const want = s.menu ? 0.45 : Math.min(1, s.speed / 20), k = want > mInt ? 0.9 : 0.4;
    mInt += (want - mInt) * Math.min(1, dt * k); mLift += ((s.boost ? 1 : 0) - mLift) * Math.min(1, dt * 3); mDark = !!s.dark;
    mBpm = 88 + 70 * mInt + 22 * mLift;
    const now = ctx.currentTime; if (mNext < now) mNext = now + 0.05;
    while (mNext < now + 0.2) { const d = 60 / mBpm / 4; if (musOn) mPlay(mNext, d); mNext += d; mStep++; }
  }
  function noiseBuf(kind) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = b.getChannelData(0); let acc = 0;
    for (let i = 0; i < d.length; i++) { const w = rnd() * 2 - 1; if (kind) { acc = (acc + 0.02 * w) / 1.02; d[i] = acc * 3.5; } else d[i] = w; }
    return b;
  }
  // a continuous filtered-noise voice, silent until its gain is raised
  function voice(buf, type, freq, q, dest) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0; src.connect(f).connect(g).connect(dest || out); src.start(0, rnd() * 2);
    return { g, f };
  }
  function start() {
    if (document.hidden || held) return;                                               // a race can start while the tab is hidden: stay quiet until it is back
    if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    // out: every sound effect. mus: the music. Both meet at a limiter so that loud moments squash instead of crackling.
    ctx = new AC(); out = ctx.createGain(); out.gain.value = SFX_GAIN * vol.sfx;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.knee.value = 10; comp.attack.value = 0.003; comp.release.value = 0.18;
    meter = ctx.createAnalyser(); meter.fftSize = 2048;
    out.connect(comp); comp.connect(ctx.destination); comp.connect(meter);
    mus = ctx.createGain(); mus.gain.value = MUS_GAIN * vol.music; mus.connect(comp);
    white = noiseBuf(0); brown = noiseBuf(1);
    V = {
      rumble: voice(brown, 'lowpass', 200, 0.7), whirr: voice(white, 'bandpass', 800, 1.3), rattle: voice(white, 'bandpass', 2600, 2.2),
      wind: voice(brown, 'bandpass', 420, 0.5), grind: voice(white, 'bandpass', 3000, 6), grind2: voice(white, 'bandpass', 5200, 9),
      slide: voice(white, 'bandpass', 1300, 1.4), hiss: voice(white, 'highpass', 3800, 0.5), sea: voice(brown, 'lowpass', 520, 0.4),
      rain: voice(white, 'bandpass', 2400, 0.35), rain2: voice(brown, 'lowpass', 900, 0.5),
    };
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.11; lg.gain.value = 0.02; lfo.connect(lg).connect(V.sea.g.gain); lfo.start();   // waves breathing in and out
    V.sea.g.gain.value = 0.035;
  }
  // a short burst of filtered noise. att: seconds to fade in (0 = a click)
  function burst(type, freq, q, vol, dur, delay, att) {
    if (!ctx) return; const t = ctx.currentTime + (delay || 0), src = ctx.createBufferSource(); src.buffer = white; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    if (att) { g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(vol, t + att); } else g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + (att || 0) + dur);
    src.connect(f).connect(g).connect(out); src.start(t, rnd() * 2); src.stop(t + (att || 0) + dur + 0.03);
  }
  function tone(f0, f1, vol, dur, type, delay, pan) {
    if (!ctx) return; const t = ctx.currentTime + (delay || 0), o = ctx.createOscillator(), g = ctx.createGain(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    let dst = out; if (pan !== undefined && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(out); dst = p; }
    o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.03);
  }
  const clack = (vol, delay) => { burst('bandpass', 2300, 1.3, vol, 0.03, delay); burst('bandpass', 950, 2.2, vol * 0.7, 0.055, delay); };   // wood and wheels hitting the ground
  const aim = (p, v, tc) => p.setTargetAtTime(v, ctx.currentTime, tc || 0.07);
  return {
    start,
    // tab hidden: everything stops where it is, and carries on from there when the tab is back
    pause(on) { if (!ctx) return; if (on || held) ctx.suspend(); else ctx.resume(); },
    // the game is paused: silent until it is let go, whatever is clicked and even if the tab is hidden and comes back
    hold(on) { held = !!on; this.pause(document.hidden); },
    // every frame: s = { menu, speed, rolling, grind, slide, wet, offroad }. Acts about 30 times a second, however fast the game draws.
    update(s) {
      if (!ctx) return;
      const now = ctx.currentTime, dt = now - last; if (dt < 0.03) return; last = now;
      mTick(s, Math.min(dt, 0.2));
      const sp = s.speed, on = s.rolling ? 1 : 0, grain = 0.85 + 0.3 * rnd(), rough = s.offroad ? 1.6 : 1;
      aim(V.rumble.g.gain, on * Math.min(0.55, sp * 0.04) * rough * grain); aim(V.rumble.f.frequency, (s.offroad ? 110 : 140) + sp * 20, 0.12);
      aim(V.whirr.g.gain, on * Math.min(0.11, sp * 0.008) * grain * (s.offroad ? 0.5 : 1)); aim(V.whirr.f.frequency, 560 + sp * 75, 0.12);
      aim(V.rattle.g.gain, on * Math.min(0.035, sp * 0.0026) * rough * (0.6 + 0.8 * rnd()), 0.04);
      aim(V.wind.g.gain, Math.min(0.26, Math.max(0, sp - 6) * 0.02), 0.25); aim(V.wind.f.frequency, 300 + sp * 32, 0.25);
      aim(V.grind.g.gain, s.grind ? 0.16 * (0.8 + 0.4 * rnd()) : 0, 0.03); aim(V.grind2.g.gain, s.grind ? 0.07 * (0.6 + 0.8 * rnd()) : 0, 0.03); aim(V.grind.f.frequency, 2500 + sp * 70, 0.1);
      aim(V.slide.g.gain, s.slide > 0.3 && on ? 0.24 * Math.min(1, sp / 6) * grain : 0, 0.04);
      aim(V.hiss.g.gain, s.wet && on ? Math.min(0.13, sp * 0.012) : 0, 0.08);
      aim(V.rain.g.gain, 0.085 * (s.rain || 0), 0.6); aim(V.rain2.g.gain, 0.12 * (s.rain || 0), 0.6);
      // cracks in the road: front wheels, then back wheels a wheelbase later
      if (on && !s.offroad && sp > 1.5) { seam -= sp * dt; if (seam <= 0) { seam = 2.5 + rnd() * 6; const v = Math.min(0.22, 0.06 + sp * 0.012); clack(v, 0); clack(v * 0.9, 0.43 / sp); } }
      // birds all through the trees: several kinds, calling over each other. None in rain, snow or at night.
      const fair = (s.rain || 0) + (s.snow || 0) < 0.4 && !s.night;
      birdT -= dt;
      if (birdT <= 0 && !fair) birdT = 3;
      if (birdT <= 0) {
        birdT = 0.5 + rnd() * 2.2; const kind = rnd(), pan = rnd() * 1.8 - 0.9, v = 0.045 + rnd() * 0.05;
        if (kind < 0.4) { const n = 2 + Math.floor(rnd() * 4), f = 2600 + rnd() * 1800;                                       // quick rising chirps
          for (let i = 0; i < n; i++) tone(f * (0.9 + rnd() * 0.3), f * (1.15 + rnd() * 0.35), v, 0.05 + rnd() * 0.05, 'sine', i * (0.09 + rnd() * 0.05), pan); }
        else if (kind < 0.62) { const n = 7 + Math.floor(rnd() * 8), f = 3400 + rnd() * 1400;                                 // a trill
          for (let i = 0; i < n; i++) tone(f * (i % 2 ? 1.08 : 1), f * (i % 2 ? 1 : 1.08), v * 0.7, 0.035, 'sine', i * 0.045, pan); }
        else if (kind < 0.8) { const f = 1900 + rnd() * 500;                                                                  // two falling notes, like a tit
          for (let r = 0; r < 2 + Math.floor(rnd() * 2); r++) { tone(f * 1.26, f * 1.22, v, 0.13, 'sine', r * 0.42, pan); tone(f, f * 0.97, v, 0.16, 'sine', r * 0.42 + 0.17, pan); } }
        else if (kind < 0.92) { const f = 2200 + rnd() * 900;                                                                 // a warble up and down
          for (let i = 0; i < 6; i++) tone(f * (1 + 0.25 * Math.sin(i * 1.7)), f * (1 + 0.25 * Math.sin(i * 1.7 + 1.2)), v * 0.8, 0.09, 'sine', i * 0.10, pan); }
        else { tone(880, 860, v * 0.9, 0.22, 'sine', 0, pan); tone(700, 690, v * 0.9, 0.32, 'sine', 0.30, pan); }             // a cuckoo, far off
      }
      // insects in the grass: a steady shimmer by day, crickets at night
      bugT -= dt;
      if (bugT <= 0 && (s.rain || 0) + (s.snow || 0) < 0.4) {
        if (s.night) { bugT = 0.55 + rnd() * 0.5; const pan = rnd() * 1.6 - 0.8; for (let i = 0; i < 3; i++) tone(4300, 4350, 0.03, 0.035, 'sine', i * 0.055, pan); }
        else { bugT = 2.5 + rnd() * 4; const pan = rnd() * 1.6 - 0.8, f = 5200 + rnd() * 900; for (let i = 0; i < 14; i++) tone(f, f * 1.01, 0.012, 0.03, 'triangle', i * 0.05, pan); }
      }
      // gulls over the sea now and then; an owl at night
      gullT -= dt; if (gullT <= 0) { gullT = 9 + rnd() * 16; if (fair) { const pan = -0.3 - rnd() * 0.6; for (let i = 0; i < 2 + Math.floor(rnd() * 3); i++) tone(1500 + rnd() * 200, 950, 0.035, 0.28, 'sawtooth', i * 0.36, pan); } }
      owlT -= dt; if (owlT <= 0) { owlT = 7 + rnd() * 9; if (s.night) { const pan = rnd() * 1.6 - 0.8; tone(410, 395, 0.06, 0.3, 'sine', 0, pan); tone(400, 370, 0.07, 0.55, 'sine', 0.45, pan); } }
    },
    pop(k) { clack(0.5 + 0.2 * (k || 0), 0); tone(240, 95, 0.32, 0.07); },                                                          // the tail smacks the road
    land(k, wet) { clack(0.3 + 0.3 * k, 0); clack(0.26 + 0.26 * k, 0.028); tone(105, 44, 0.16 + 0.4 * k, 0.16); if (wet) this.splash(k); },      // four wheels, then the weight
    push() { burst('bandpass', 620, 0.8, 0.13, 0.15, 0.10, 0.04); },                                                                // a shoe scuffing the road
    splash(k) { burst('bandpass', 1300, 0.6, 0.26 * (k || 1), 0.4, 0, 0.012); burst('highpass', 4200, 0.4, 0.12, 0.55, 0.03, 0.02); },
    rail() { clack(0.35, 0); tone(1250, 880, 0.08, 0.22, 'triangle'); },
    thunder() { burst('lowpass', 140, 0.5, 0.9, 2.2, 0.25, 0.05); burst('lowpass', 420, 0.4, 0.35, 0.9, 0.2, 0.02); tone(70, 32, 0.5, 1.4, 'sine', 0.25); },
    whoosh(k) { burst('bandpass', 620 * (k || 1), 0.9, 0.15, 0.15, 0, 0.05); },                                                     // a leg or a whole body cutting the air
    hit(n) { const f = 330 * Math.pow(2, Math.min(n || 1, 12) / 12); tone(f * 2, f, 0.22, 0.09, 'square'); tone(170, 60, 0.5, 0.12); burst('bandpass', 1800, 0.8, 0.4, 0.07); },   // a kick landing, higher up the scale as the chain grows
    burst() { burst('lowpass', 900, 0.6, 0.3, 0.25); tone(240, 70, 0.2, 0.2, 'sawtooth'); },
    boom() { tone(120, 36, 0.7, 0.4); burst('lowpass', 320, 0.7, 0.55, 0.35); burst('bandpass', 1500, 0.6, 0.2, 0.3, 0, 0.02); },
    djump() { tone(420, 900, 0.14, 0.14, 'triangle'); burst('bandpass', 1100, 0.8, 0.14, 0.16, 0, 0.03); },
    tick(k) { const f = 260 + 700 * k; tone(f, f * 1.04, 0.045 + 0.03 * k, 0.05, 'triangle'); },
    fanfare() { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => { const f = 523 * Math.pow(2, s / 12); tone(f, f, 0.08, 0.5, 'triangle', i * 0.09); }); [0, 4, 7, 12].forEach(s => { const f = 523 * Math.pow(2, s / 12); tone(f, f, 0.06, 1.1, 'sine', 0.72); }); },
    slap() { burst('bandpass', 2600, 0.7, 0.55, 0.06); burst('highpass', 5000, 0.5, 0.25, 0.05); tone(700, 260, 0.2, 0.07, 'triangle'); },                        // an open hand
    dash() { burst('bandpass', 900, 0.7, 0.3, 0.3, 0, 0.03); tone(300, 1200, 0.12, 0.22, 'sawtooth'); },
    // Volumes, 0..1 each. Missing values are left as they are. Returns what is set now.
    volume(v) { if (v) { if (typeof v.music === 'number' && isFinite(v.music)) vol.music = Math.max(0, Math.min(1, v.music)); if (typeof v.sfx === 'number' && isFinite(v.sfx)) vol.sfx = Math.max(0, Math.min(1, v.sfx)); applyVol(); } return { music: vol.music, sfx: vol.sfx }; },
    pow(k) { tone(190, 38, 0.9, 0.22); tone(95, 30, 0.7, 0.3, 'sine', 0.02); burst('lowpass', 700, 0.6, 0.7, 0.16); burst('bandpass', 2400, 0.7, 0.5 * (k || 1), 0.09); burst('highpass', 5200, 0.5, 0.3, 0.12, 0.01); },   // a hit you feel
    // music on or off; returns the new state
    music(on) { musOn = on === undefined ? !musOn : !!on; return musOn; },
    musicInfo: () => ({ on: musOn, bpm: Math.round(mBpm), step: mStep, intensity: +mInt.toFixed(2), key: mKey }),
    bonk() { tone(150, 55, 0.5, 0.16); burst('lowpass', 480, 0.7, 0.4, 0.12); },
    chime(n) { [0, 4, 7, 12].slice(0, n || 3).forEach((s, i) => { const f = 587 * Math.pow(2, s / 12); tone(f, f, 0.07, 0.4, 'sine', i * 0.075); tone(f * 2, f * 2, 0.02, 0.25, 'sine', i * 0.075); }); },
    // debug: how loud the output is right now ({ rms, peak }, 0..1)
    level() { if (!meter) return null; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let s = 0, p = 0; for (const x of d) { s += x * x; p = Math.max(p, Math.abs(x)); } return { rms: Math.sqrt(s / d.length), peak: p, state: ctx.state }; },
  };
}
