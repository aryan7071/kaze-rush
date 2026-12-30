// The game's own page furniture: canvas, HUD and their styles, added to whatever element the game is mounted in.
const CSS = `
  :root { --ink: #1b1446; --sun: #ffd23f; --pink: #ff4f8b; --cyan: #7af7ff; --panel: rgba(20, 15, 58, .78); }
  html, body { margin: 0; height: 100%; background: #0b0a2a; overflow: hidden; font-family: "Trebuchet MS", "Segoe UI", sans-serif; color: #fff; }
  #c { display: block; position: fixed; inset: 0; width: 100%; height: 100%; }
  #err { display: none; position: fixed; inset: 12px auto auto 12px; max-width: 70ch; background: #c81e3a; color: #fff; padding: 12px 16px; font: 14px/1.4 Consolas, monospace; white-space: pre-wrap; z-index: 9; }
  .hud { position: fixed; pointer-events: none; text-shadow: 0 2px 0 var(--ink), 2px 0 0 var(--ink), -2px 0 0 var(--ink), 0 -2px 0 var(--ink); font-weight: 900; }
  kbd { background: var(--ink); border: 2px solid rgba(255, 255, 255, .35); border-radius: 6px; padding: 1px 7px; text-shadow: none; font: inherit; margin-right: 3px; }

  /* bottom: flow, speed, jump meter, combo, keys */
  #speedbox { right: 28px; bottom: 64px; text-align: right; font-style: italic; }
  #speed { font-size: 76px; line-height: 1; }
  #speedbox small { font-size: 18px; color: var(--sun); margin-left: 6px; }
  #speedbar { width: 200px; height: 8px; margin: 4px 0 0 auto; border: 3px solid var(--ink); background: rgba(27, 20, 70, .6); transform: skewX(-14deg); }
  #speedfill { height: 100%; width: 0; background: linear-gradient(90deg, #22c7e8, #7af7ff 45%, #ffd23f 70%, #ff4f8b); }
  #jump { right: 28px; bottom: 178px; text-align: right; font-style: italic; opacity: 0; transition: opacity .2s; }
  #jump.on { opacity: 1; }
  #jump b { display: block; font-size: 17px; letter-spacing: .1em; color: var(--cyan); }
  #jump.super b { color: var(--sun); } #jump.mega b { color: var(--pink); }
  #jumpbar { position: relative; width: 200px; height: 14px; margin-left: auto; border: 3px solid var(--ink); background: rgba(27, 20, 70, .6); transform: skewX(-14deg); }
  #jumpbar::before, #jumpbar::after { content: ""; position: absolute; top: 0; bottom: 0; width: 3px; background: var(--ink); z-index: 1; }
  #jumpbar::before { left: 33.3%; } #jumpbar::after { left: 66.6%; }
  #jumpfill { height: 100%; width: 0; background: linear-gradient(90deg, #7af7ff 0 33%, #ffd23f 33% 66%, #ff4f8b 66%); background-size: 200px 100%; }
  #flow { left: 28px; bottom: 64px; }
  #flow b { display: block; font-size: 18px; color: var(--sun); font-style: italic; margin-bottom: 4px; }
  #flow b small { font-size: 12px; color: #fff; letter-spacing: .08em; margin-left: 8px; font-style: normal; }
  #flowbar { width: 240px; height: 18px; border: 4px solid var(--ink); background: rgba(27, 20, 70, .6); transform: skewX(-14deg); }
  #flowfill { height: 100%; width: 100%; background: linear-gradient(90deg, #22c7e8, #ff4f8b, #ffd23f); }
  #keys { left: 50%; bottom: 14px; transform: translateX(-50%); width: 96vw; font-size: 14px; text-align: center; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 18px; }
  #keys span { white-space: nowrap; }
  #combo { left: 50%; bottom: 110px; transform: translateX(-50%) scale(.9); font-size: 20px; font-style: italic; white-space: nowrap; text-align: center; opacity: 0; transition: opacity .25s, transform .25s; }
  #combo.on { opacity: 1; transform: translateX(-50%) scale(1); }
  #combo b { display: block; font-size: 38px; color: var(--sun); line-height: 1.1; }
  #combo i { color: var(--pink); }

  /* top: achievements count, leaderboard, stage, timer, score */
  #achn { left: 28px; top: 18px; font-size: 16px; letter-spacing: .1em; color: var(--sun); }
  #biome { left: 150px; top: 20px; font-size: 12px; letter-spacing: .1em; }
  #ach { left: 0; top: 48px; z-index: 3; padding: 10px 26px 10px 28px; background: linear-gradient(90deg, rgba(27, 20, 70, .94), rgba(27, 20, 70, .6) 80%, transparent); border-left: 8px solid var(--sun);
    transform: translateX(-105%); transition: transform .45s cubic-bezier(.3, 1.4, .5, 1); text-shadow: none; }
  #ach.show { transform: translateX(0); }
  #ach small { display: block; font-size: 12px; letter-spacing: .22em; color: var(--sun); } #ach b { display: block; font-size: 26px; font-style: italic; } #ach i { font-size: 14px; font-weight: 400; color: var(--cyan); }
  #board { left: 22px; top: 132px; min-width: 190px; padding: 8px 12px 9px; border-radius: 10px; background: var(--panel); border: 3px solid var(--ink); text-shadow: none; font-size: 14px; opacity: 0; transition: opacity .5s; }
  body.playing #board.on { opacity: 1; }
  #board h5 { margin: 0 0 4px; font-size: 11px; letter-spacing: .22em; color: var(--sun); }
  #boardrows > div { display: flex; gap: 8px; align-items: baseline; padding: 2px 0; white-space: nowrap; font-weight: 700; }
  #boardrows u { text-decoration: none; width: 16px; color: var(--cyan); font-style: italic; font-weight: 900; }
  #boardrows em { flex: 1; font-style: normal; overflow: hidden; text-overflow: ellipsis; max-width: 110px; }
  #boardrows s { text-decoration: none; color: var(--sun); font-size: 12px; font-variant-numeric: tabular-nums; }
  #boardrows > div.me { color: var(--sun); } #boardrows > div.me em::after { content: " ◂"; color: var(--pink); }
  #stage { left: 50%; top: 14px; transform: translateX(-50%); font-size: 14px; letter-spacing: .16em; text-align: center; white-space: nowrap; opacity: 0; transition: opacity .6s; }
  body.playing #stage { opacity: 1; }
  #stagebar { position: relative; width: 340px; height: 8px; margin: 6px auto 0; border: 3px solid var(--ink); background: rgba(27, 20, 70, .6); transform: skewX(-14deg); }
  #stagebar::after { content: ""; position: absolute; left: 50%; top: -3px; bottom: -3px; width: 3px; background: var(--ink); }
  #stagefill { height: 100%; width: 0; background: linear-gradient(90deg, var(--pink), var(--sun)); }
  #dots i { position: absolute; top: 50%; width: 10px; height: 10px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2px solid var(--ink); z-index: 2; }
  #timer { margin-top: 5px; font-size: 26px; font-style: italic; letter-spacing: .02em; font-variant-numeric: tabular-nums; }
  #timer small { font-size: 12px; letter-spacing: .16em; color: var(--sun); margin-left: 8px; font-style: normal; }
  #score { right: 28px; top: 14px; font-size: 36px; font-style: italic; color: var(--sun); text-align: right; }
  #score::before { content: "SCORE"; display: block; font-size: 13px; letter-spacing: .2em; color: #fff; text-align: right; }
  #mus { right: 28px; top: 70px; font-size: 11px; letter-spacing: .14em; opacity: 0; transition: opacity .6s; color: #cfc9ff; }
  body.playing #mus { opacity: .8; }

  /* centre: title, toasts, stage banner, finish card */
  #title { left: 50%; top: 13%; transform: translate(-50%, -50%) skewX(-8deg); font-size: clamp(40px, 7vw, 96px); font-style: italic; letter-spacing: -.02em; color: var(--sun); white-space: nowrap; transition: opacity .6s;
    text-shadow: 0 4px 0 var(--ink), 4px 0 0 var(--ink), -4px 0 0 var(--ink), 0 -4px 0 var(--ink), 7px 8px 0 var(--ink); }
  #title span { color: var(--pink); }
  body.playing #title { opacity: 0; }
  #toast { left: 50%; top: 30%; transform: translate(-50%, -50%) skewX(-8deg) scale(.6); font-size: clamp(40px, 6vw, 76px); font-style: italic; white-space: nowrap; opacity: 0; color: var(--cyan);
    text-shadow: 0 3px 0 var(--ink), 3px 0 0 var(--ink), -3px 0 0 var(--ink), 0 -3px 0 var(--ink), 5px 6px 0 var(--ink); transition: opacity .35s, transform .35s; }
  #toast.show { opacity: 1; transform: translate(-50%, -50%) skewX(-8deg) scale(1); transition: opacity .08s, transform .18s cubic-bezier(.2, 1.8, .4, 1); }
  #toast.gold { color: var(--sun); } #toast.bad { color: var(--pink); }
  #intro { left: 50%; top: 22%; transform: translate(-50%, -50%) scale(.8); text-align: center; white-space: nowrap; font-size: clamp(34px, 5.5vw, 76px); font-style: italic; color: #fff; opacity: 0; transition: opacity .5s, transform .5s;
    text-shadow: 0 3px 0 var(--ink), 3px 0 0 var(--ink), -3px 0 0 var(--ink), 0 -3px 0 var(--ink), 5px 6px 0 var(--ink); }
  #intro.show { opacity: 1; transform: translate(-50%, -50%) scale(1); } #intro small { display: block; font-size: .34em; letter-spacing: .4em; color: var(--sun); }
  #fin { left: 50%; top: 44%; transform: translate(-50%, -50%) scale(.7); text-align: center; white-space: nowrap; opacity: 0; font-style: italic; transition: opacity .4s, transform .4s; }
  #fin.show { opacity: 1; transform: translate(-50%, -50%) scale(1); transition: opacity .12s, transform .3s cubic-bezier(.2, 1.8, .4, 1); }
  #fin h2 { margin: 0; font-size: clamp(34px, 5vw, 64px); color: var(--sun); }
  #fin em { display: block; font-size: clamp(90px, 13vw, 170px); line-height: .95; color: var(--pink); font-style: italic; }
  #fin p { margin: 2px 0; font-size: 20px; } #fin p b { color: var(--cyan); } #fin p u { text-decoration: none; color: var(--pink); margin-left: 6px; }
  #fin h3 { margin: 6px 0 0; font-size: clamp(28px, 4vw, 48px); color: var(--sun); }
  #fin.final em { font-size: clamp(70px, 9vw, 120px); } #fin ol { display: inline-block; margin: 4px auto 6px; padding: 0 0 0 30px; text-align: left; font-size: 22px; }
  #fin li.me { color: var(--sun); } #fin li b { color: var(--cyan); margin-left: 12px; }

  /* behind the home screen: the game runs, but none of its own read-outs show */
  body.menu .hud, body.menu #help, body.menu #full, body.menu #hurt { display: none !important; }
  /* a hit landing: a comic-book shout where it landed, and a red edge when it is you who got hit */
  #pow { left: 0; top: 0; font-size: clamp(44px, 7vw, 96px); font-style: italic; color: var(--sun); white-space: nowrap; opacity: 0; transform: translate(-50%, -50%) scale(.3) rotate(-8deg); z-index: 4;
    text-shadow: 0 4px 0 var(--ink), 4px 0 0 var(--ink), -4px 0 0 var(--ink), 0 -4px 0 var(--ink), 7px 8px 0 var(--pink); }
  #pow.show { opacity: 1; transform: translate(-50%, -50%) scale(1.15) rotate(-8deg); transition: transform .14s cubic-bezier(.2, 2.2, .4, 1), opacity .05s; }
  #pow.fade { opacity: 0; transform: translate(-50%, -90%) scale(1.5) rotate(-8deg); transition: transform .45s ease-out, opacity .45s; }
  #hurt { position: fixed; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 45%, rgba(255, 40, 90, .55) 100%); transition: opacity .6s; z-index: 2; }
  #hurt.on { opacity: 1; transition: opacity .05s; }
  /* the start card: the few keys that matter */
  #help { left: 50%; top: 58%; transform: translate(-50%, -50%); display: none; background: rgba(20, 15, 58, .86); border: 4px solid var(--ink); border-radius: 16px; padding: 18px 34px 16px; text-shadow: none; font-weight: 700; }
  body.help #help { display: block; } body.help #keys { visibility: hidden; }
  #help table { border-collapse: collapse; font-size: 20px; } #help td { padding: 6px 16px 6px 0; white-space: nowrap; } #help td:first-child { text-align: right; }
  #help kbd { font-size: 18px; padding: 2px 9px; }
  #help p { margin: 12px 0 0; text-align: center; font-size: 14px; color: var(--cyan); }
  /* the big panel: every key, every trick, every achievement. Only while Tab is held. */
  #full { left: 50%; top: 57%; transform: translate(-50%, -50%); display: none; width: min(96vw, 1180px); box-sizing: border-box; background: rgba(20, 15, 58, .88); border: 4px solid var(--ink); border-radius: 16px; padding: 12px 22px 12px; text-shadow: none; font-weight: 700; }
  body.full #full { display: block; } body.full #keys, body.full #combo, body.full #board, body.full #intro, body.full #help { visibility: hidden; }
  #full .cols { display: grid; grid-template-columns: .82fr 1.02fr 2.1fr; gap: 0 22px; }
  #full h4 { margin: 8px 0 4px; font-size: 12px; letter-spacing: .2em; color: var(--sun); }
  #full table { border-collapse: collapse; font-size: 14px; } #full td { padding: 2px 10px 2px 0; white-space: nowrap; } #full td:first-child { text-align: right; } #full td i { color: var(--sun); font-style: normal; font-size: 12px; margin-left: 6px; }
  #full kbd { font-size: 13px; padding: 0 6px; }
  #achlist { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 1px 12px; font-size: 12px; }
  #achlist li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #8f88c9; font-weight: 400; }
  #achlist li b { font-weight: 900; color: #b9b3e6; } #achlist li::before { content: "☆ "; }
  #achlist li.on { color: var(--cyan); } #achlist li.on b { color: #fff; } #achlist li.on::before { content: "★ "; color: var(--sun); }
  #full p { margin: 10px 0 0; text-align: center; font-size: 13px; color: var(--cyan); }
  @media (max-width: 1000px) { #full .cols { grid-template-columns: 1fr 1fr; } #full .cols > div:last-child { display: none; } }
`;
const HTML = `<canvas id="c"></canvas>
<div id="err"></div>
<div class="hud" id="title">KAZE <span>RUSH</span></div>
<div class="hud" id="biome"></div>
<div class="hud" id="score">0</div>
<div class="hud" id="mus">♪ M: MUSIC ON</div>
<div class="hud" id="combo"></div>
<div class="hud" id="toast"></div>
<div class="hud" id="pow"></div>
<div id="hurt"></div>
<div class="hud" id="achn"></div>
<div class="hud" id="ach"><small>★ ACHIEVEMENT</small><b></b><i></i></div>
<div class="hud" id="board"><h5>RACE</h5><div id="boardrows"></div></div>
<div class="hud" id="intro"></div>
<div class="hud" id="stage"><span id="stagetxt"></span><div id="stagebar"><div id="stagefill"></div><div id="dots"></div></div><div id="timer">0:00.0<small></small></div></div>
<div class="hud" id="fin"></div>
<div class="hud" id="flow"><b>FLOW<small>SHIFT = BOOST</small></b><div id="flowbar"><div id="flowfill"></div></div></div>
<div class="hud" id="jump"><b id="jumptxt">JUMP</b><div id="jumpbar"><div id="jumpfill"></div></div></div>
<div class="hud" id="speedbox"><span id="speed">0</span><small>KM/H</small><div id="speedbar"><div id="speedfill"></div></div></div>
<div class="hud" id="keys"></div>
<div class="hud" id="full">
  <div class="cols">
    <div>
      <h4>ON THE ROAD</h4>
      <table>
        <tr><td><kbd>W</kbd></td><td>push (hold)</td></tr>
        <tr><td><kbd>A</kbd><kbd>D</kbd></td><td>steer</td></tr>
        <tr><td><kbd>S</kbd></td><td>brake / powerslide</td></tr>
        <tr><td><kbd>Shift</kbd></td><td>boost (uses FLOW)</td></tr>
        <tr><td><kbd>Space</kbd></td><td>tap: ollie</td></tr>
        <tr><td></td><td>hold: SUPER JUMP</td></tr>
        <tr><td></td><td>keep holding: MEGA JUMP</td></tr>
        <tr><td><kbd>E</kbd></td><td>kick spirits and riders</td></tr>
        <tr><td><kbd>C</kbd></td><td>crouch / speed tuck</td></tr>
        <tr><td><kbd>M</kbd></td><td>music on / off</td></tr>
      </table>
      <h4>GOOD TO KNOW</h4>
      <table>
        <tr><td>rails</td><td>land on a yellow rail to grind</td></tr>
        <tr><td>finish</td><td>more kinds of tricks = bigger bonus</td></tr>
        <tr><td>music</td><td>speeds up as you do</td></tr>
      </table>
    </div>
    <div>
      <h4>TRICKS · IN THE AIR</h4>
      <table>
        <tr><td><kbd>W</kbd></td><td>front flip<i>500</i></td></tr>
        <tr><td><kbd>S</kbd></td><td>backflip<i>500</i></td></tr>
        <tr><td><kbd>A</kbd> or <kbd>D</kbd></td><td>spin 180 / 360 / 540…<i>100+</i></td></tr>
        <tr><td><kbd>W</kbd>+<kbd>A</kbd>/<kbd>D</kbd></td><td>rodeo (off-axis front flip)<i>900+</i></td></tr>
        <tr><td><kbd>S</kbd>+<kbd>A</kbd>/<kbd>D</kbd></td><td>cork (off-axis backflip)<i>900+</i></td></tr>
        <tr><td><kbd>A</kbd>+<kbd>D</kbd></td><td>airwalk (hold)<i>200+</i></td></tr>
        <tr><td>tap <kbd>F</kbd></td><td>kickflip<i>200</i></td></tr>
        <tr><td>tap <kbd>G</kbd></td><td>shove-it<i>180</i></td></tr>
        <tr><td>tap <kbd>F</kbd>+<kbd>G</kbd></td><td>varial flip<i>420</i></td></tr>
        <tr><td>hold <kbd>F</kbd></td><td>indy grab<i>80+</i></td></tr>
        <tr><td>hold <kbd>G</kbd></td><td>method<i>120+</i></td></tr>
        <tr><td>hold <kbd>F</kbd>+<kbd>G</kbd></td><td>rocket air<i>160+</i></td></tr>
        <tr><td><kbd>E</kbd></td><td>air kick · judo air<i>120+</i></td></tr>
        <tr><td><kbd>Shift</kbd></td><td>air dash<i>150</i></td></tr>
        <tr><td><kbd>Space</kbd></td><td>double jump</td></tr>
        <tr><td>jump over</td><td>car hop · hurdle<i>250 · 150</i></td></tr>
        <tr><td>boost through</td><td>car smash<i>300</i></td></tr>
        <tr><td><kbd>E</kbd> beside a car</td><td>car kick<i>350</i></td></tr>
        <tr><td><kbd>Shift</kbd> beside a car</td><td>car sling<i>200</i></td></tr>
        <tr><td><kbd>Q</kbd> at a spirit</td><td>swat<i>150+</i></td></tr>
      </table>
    </div>
    <div>
      <h4 id="achhead">ACHIEVEMENTS</h4>
      <ul id="achlist"></ul>
    </div>
  </div>
  <p>let go of <kbd>Tab</kbd> to get back to it</p>
</div>
<div class="hud" id="help">
  <table>
    <tr><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></td><td>move</td></tr>
    <tr><td><kbd>Space</kbd></td><td>jump · hold = super jump</td></tr>
    <tr><td><kbd>Q</kbd><kbd>E</kbd></td><td>hit</td></tr>
    <tr><td><kbd>F</kbd></td><td>trick</td></tr>
  </table>
  <p>press <kbd>W</kbd> to start</p>
</div>

`;
export function mountHud(el) {
  if (document.getElementById('c')) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'kz'; box.innerHTML = HTML; el.appendChild(box);
  document.body.classList.add('help');
}
