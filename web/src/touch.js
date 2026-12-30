// Touch controls: arrows to walk, drag to look, tap to use or place, hold to mine.
const $ = id => document.getElementById(id);
/** Inside another site, such as a post on X, the page usually may not capture the mouse. There the mouse works like a finger. */
export const framed = window.self !== window.top;
export const touch = { on: framed || matchMedia('(hover: none) and (pointer: coarse)').matches, point: null, mouse: framed };
const mode = v => { touch.on = v; document.body.classList.toggle('touch', v); }; mode(touch.on); touch.set = mode;
// If the outer site does allow capture, the first click finds out and normal mouse controls take over.
let last = '', refused = false; document.addEventListener('pointerlockerror', () => refused = true); touch.probe = () => touch.mouse && last === 'mouse' && !refused;
/** api: keys, live(), turn(dx, dy), tap(), hold(), release(), dash(on), bag(), pause(), feed(), chat() */
export function controls(api, canvas) {
  let finger = null, timer = 0, stick = null, lastUp = 0; const { keys } = api, pad = $('pad'), jump = $('jump');
  addEventListener('pointerdown', e => { last = e.pointerType; const v = touch.mouse || last !== 'mouse'; if (v !== touch.on) { mode(v); dispatchEvent(new Event('resize')); } }, true);
  const lift = () => { clearTimeout(timer); finger = null; touch.point = null; api.release(); };
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && !touch.mouse || finger || !api.live()) return; canvas.setPointerCapture(e.pointerId);
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, dig: false }; touch.point = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => { if (finger && !finger.moved && api.live()) { finger.dig = true; api.hold(); } }, 230);
  });
  canvas.addEventListener('pointermove', e => {
    if (!finger && touch.mouse && e.pointerType === 'mouse' && api.live()) touch.point = { x: e.clientX, y: e.clientY };
    if (finger?.id !== e.pointerId) return; if (!finger.moved && !finger.dig) { if (Math.hypot(e.clientX - finger.sx, e.clientY - finger.sy) < 9) return; finger.moved = true; touch.point = null; }
    api.turn(e.clientX - finger.x, e.clientY - finger.y); finger.x = e.clientX; finger.y = e.clientY; if (finger.dig) touch.point = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', e => { if (finger?.id !== e.pointerId) return; if (!finger.moved && !finger.dig && api.live()) api.tap(); lift(); });
  canvas.addEventListener('pointercancel', e => { if (finger?.id === e.pointerId) lift(); });
  // One finger can slide between arrows, including the diagonals beside forward.
  const steer = (col, row) => {
    const want = { KeyW: row === 0, KeyS: row === 2, KeyA: col === 0, KeyD: col === 2 }; if (want.KeyW && !keys.KeyW && performance.now() - lastUp < 280) api.dash(true); if (!want.KeyW && keys.KeyW) { lastUp = performance.now(); api.dash(false); }
    Object.assign(keys, want); [...pad.children].forEach((b, i) => { if (i !== 4) b.classList.toggle('on', i === row * 3 + col); }); pad.classList.toggle('fore', want.KeyW);
  };
  const cell = e => { const r = pad.getBoundingClientRect(), at = (v, a, s) => Math.max(0, Math.min(2, Math.floor((v - a) / s * 3))); return [at(e.clientX, r.x, r.width), at(e.clientY, r.y, r.height)]; };
  pad.addEventListener('pointerdown', e => { if (stick !== null) return; e.preventDefault(); stick = e.pointerId; pad.setPointerCapture(stick); const [c, r] = cell(e); if (c === 1 && r === 1) { keys.ShiftLeft = !keys.ShiftLeft; pad.children[4].classList.toggle('on', keys.ShiftLeft); } steer(c, r); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === stick) steer(...cell(e)); });
  const loose = e => { if (e.pointerId === stick) { stick = null; steer(1, 1); } }; pad.addEventListener('pointerup', loose); pad.addEventListener('pointercancel', loose);
  jump.addEventListener('pointerdown', e => { e.preventDefault(); jump.setPointerCapture(e.pointerId); keys.Space = true; jump.classList.add('on'); });
  for (const t of ['pointerup', 'pointercancel']) jump.addEventListener(t, () => { keys.Space = false; jump.classList.remove('on'); });
  $('t-pause').onclick = api.pause; $('t-feed').onclick = api.feed; $('t-chat').onclick = api.chat;
  // Stops the browser's own zoom, selection and scrolling from stealing a touch.
  for (const n of [canvas, $('touch')]) n.addEventListener('touchstart', e => { if (e.cancelable && !e.target.closest('.tbtn')) e.preventDefault(); }, { passive: false });
  addEventListener('gesturestart', e => e.preventDefault());
  /** Lets go of everything, for when a menu opens over the controls. */
  touch.reset = () => { lift(); stick = null; steer(1, 1); lastUp = 0; keys.Space = keys.ShiftLeft = false; jump.classList.remove('on'); pad.children[4].classList.remove('on'); };
  document.addEventListener('visibilitychange', () => { if (touch.on) touch.reset(); });
}
