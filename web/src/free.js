// Mouse look without capturing the mouse, for frames on other sites that refuse it, such as a post on X.
// Moving the mouse turns the view, and resting it at the edge of the frame keeps turning.
import { framed, touch } from './touch.js';
export const free = { refused: false, get on() { return this.refused && !touch.on; } };
/** Called when a capture attempt fails. A frame that allowed it once is only refusing for a moment. */
let allowed = false; document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) { allowed = true; free.refused = false; } });
free.refuse = () => { if (framed && !allowed) free.refused = true; }; document.addEventListener('pointerlockerror', free.refuse);
const EDGE = .09, SPEED = 2.6; let at = null;
/** turn(dx, dy) takes pixels, spin(yaw, pitch) takes radians. Returns the per-frame step. */
export function freeLook(canvas, { live, turn, spin, keys }) {
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return; const was = at; at = { x: e.clientX, y: e.clientY, over: e.target === canvas };
    if (was && free.on && live() && document.hasFocus()) turn(at.x - was.x, at.y - was.y);
  });
  document.documentElement.addEventListener('pointerleave', () => at = null);
  // A held button keeps following the mouse past the edge of the frame.
  canvas.addEventListener('pointerdown', e => { if (free.on && live() && e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId); });
  const push = (v, size) => { const d = v / size; return d < 0 || d > 1 ? 0 : d < EDGE ? d / EDGE - 1 : d > 1 - EDGE ? 1 - (1 - d) / EDGE : 0; };
  return (dt, busy) => {
    const ready = free.on && live() && document.hasFocus(); document.body.classList.toggle('free', free.on && live()); if (!ready) return;
    let x = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0), y = (keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0);
    // Not while mining, so the view stays on the block.
    if (at?.over && !busy) { x += push(at.x, innerWidth); y += push(at.y, innerHeight) * .6; }
    if (x || y) spin(-x * SPEED * dt, -y * SPEED * dt);
  };
}
