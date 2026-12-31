// Thumb controls for phones and tablets: a stick on the left, five buttons on the right. They press the same named
// inputs as the keyboard, so the rest of the game does not know the difference.
const BUTTONS = [['jump', 'JUMP'], ['boost', 'BOOST'], ['hit', 'HIT'], ['kf', 'FLIP'], ['grab', 'GRAB']];
const R = 50;                                     // how far the stick travels, in pixels
// How far to push before a direction counts, and how far back before it lets go (so it never flickers on the edge).
const ON = { x: 0.30, y: 0.52 }, OFF = { x: 0.20, y: 0.36 };

// True when a finger is the main way of pointing. A laptop that also has a touch screen still gets the desktop game.
export const isTouch = q => q.get('touch') === '1' || (q.get('touch') !== '0' && !!window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);

// on: press(name), release(name), cancel(name) (let go without it counting as a release), hit() (which input the Hit
// button means right now), airborne(), playing(), wake() (a finger came up: the moment a phone lets sound start).
export function makeTouch(mount, on) {
  const root = document.createElement('div'); root.id = 'touch'; root.hidden = true;
  root.innerHTML = '<div id="tzone"><div id="tbase"><div id="tknob"></div></div></div><div id="tbtns">' + BUTTONS.map(b => '<div class="tb" id="tb-' + b[0] + '">' + b[1] + '</div>').join('') + '</div>';
  mount.appendChild(root);
  const zone = root.querySelector('#tzone'), base = root.querySelector('#tbase'), knob = root.querySelector('#tknob');
  const grab = (el, id) => { try { el.setPointerCapture(id); } catch (e) { /* that finger is already gone */ } };

  /* ---------- the stick: it centres itself wherever the thumb lands ---------- */
  const dir = { left: false, right: false, up: false, down: false }, sent = {};
  let finger = null, cx = 0, cy = 0;
  function steer(x, y, end) {
    const want = {
      left: x < -(dir.left ? OFF : ON).x, right: x > (dir.right ? OFF : ON).x,
      up: y < -(dir.up ? OFF : ON).y, down: y > (dir.down ? OFF : ON).y,
    };
    for (const k in dir) {
      if (want[k] === dir[k]) continue; dir[k] = want[k];
      if (want[k]) { if (k !== 'up' || on.airborne()) { sent[k] = true; on.press(k); } }        // up is only for flips: on the ground pushing is automatic
      else if (sent[k]) { sent[k] = false; on[end || 'release'](k); }
    }
  }
  function drop(end) { finger = null; steer(0, 0, end); base.style.transform = knob.style.transform = ''; root.classList.remove('steering'); }
  zone.addEventListener('pointerdown', e => {
    if (finger !== null) return; finger = e.pointerId; grab(zone, finger); root.classList.add('steering');
    const b = base.getBoundingClientRect(), z = zone.getBoundingClientRect(), half = b.width / 2;
    cx = Math.max(z.left + half, Math.min(z.right - half, e.clientX)); cy = Math.max(z.top + half, Math.min(z.bottom - half, e.clientY));
    base.style.transform = 'translate(' + (cx - b.left - half) + 'px,' + (cy - b.top - half) + 'px)';
    move(e);
  });
  function move(e) {
    if (e.pointerId !== finger) return; if (!e.buttons) { drop('cancel'); return; }             // no longer pressed: its release went missing
    const dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R, l = Math.max(1, Math.hypot(dx, dy)), x = dx / l, y = dy / l;
    knob.style.transform = 'translate(' + x * R + 'px,' + y * R + 'px)'; steer(x, y);
  }
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', e => { if (e.pointerId === finger) drop(); });
  for (const t of ['pointercancel', 'lostpointercapture']) zone.addEventListener(t, e => { if (e.pointerId === finger) drop('cancel'); });

  /* ---------- the buttons: each remembers its own finger and what it pressed ---------- */
  const held = [];
  for (const [name] of BUTTONS) {
    const el = root.querySelector('#tb-' + name), b = { el, id: null, key: null }; held.push(b);
    b.let = end => { if (b.id === null) return; b.id = null; el.classList.remove('on'); on[end](b.key); };
    el.addEventListener('pointerdown', e => { if (b.id !== null) return; b.id = e.pointerId; grab(el, b.id); el.classList.add('on'); b.key = name === 'hit' ? on.hit() : name; on.press(b.key); });
    el.addEventListener('pointerup', e => { if (e.pointerId === b.id) b.let('release'); });
    for (const t of ['pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (e.pointerId === b.id) b.let('cancel'); });
  }
  function cancel() { if (finger !== null) drop('cancel'); for (const b of held) b.let('cancel'); }

  /* ---------- while playing, a finger only plays: no zoom, no pull-to-refresh, no selection, no long-press menu ----------
     Real buttons, form fields and the sheets over the game (.sheet) are left alone, so menus still tap and scroll. */
  const ours = e => on.playing() && !(e.target.closest && e.target.closest('.sheet, button, input, select, a'));
  const block = e => { if (e.cancelable && ours(e)) e.preventDefault(); };
  for (const t of ['touchstart', 'touchmove', 'touchend']) document.addEventListener(t, block, { passive: false });
  for (const t of ['selectstart', 'dblclick']) document.addEventListener(t, block);
  document.addEventListener('contextmenu', e => { if (on.playing()) e.preventDefault(); });
  document.addEventListener('gesturestart', e => { if (on.playing()) e.preventDefault(); });      // Safari's own pinch
  document.addEventListener('pointerup', () => { if (on.playing()) on.wake(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });

  return { cancel, show(v) { if (root.hidden === !v) return; if (!v) cancel(); root.hidden = !v; } };
}
