// Minimap, north up: land from above, red monsters, blue players, small pale dots for animals.
import { SMALL } from './items.js';
import { tile, tileOf } from './art.js';
import { HEIGHT } from './terrain.js';
const SPAN = 72, PX = 2, N = SPAN * PX, HALF = N / 2, view = document.getElementById('map'), g = view.getContext('2d'); view.width = view.height = N;
const mean = {}, color = b => mean[b] ??= (() => { const d = tile(tileOf(b, 2)).getContext('2d').getImageData(0, 0, 16, 16).data, s = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { n++; for (let k = 0; k < 3; k++) s[k] += d[i + k]; } return s.map(v => v / (n || 1)); })();
/** One pixel per block, shaded by slope. Kept until the chunk column changes. */
function paint(world, c) {
  const img = c.map ?? document.createElement('canvas'); img.width = img.height = 16; const x2 = img.getContext('2d'), out = x2.createImageData(16, 16), X = c.cx * 16, Z = c.cz * 16;
  const top = (x, z) => { let y = HEIGHT - 1; const inside = z >= 0; for (; y > 0; y--) { const b = inside ? c.b[(y << 8) | (z << 4) | x] : world.get(X + x, y, Z + z); if (b && !SMALL.has(b)) break; } return y; };
  const north = world.cols.has(c.cx + ',' + (c.cz - 1));
  for (let x = 0; x < 16; x++) { let above = north ? top(x, -1) : null;
    for (let z = 0; z < 16; z++) { const y = top(x, z), b = c.b[(y << 8) | (z << 4) | x], i = (z * 16 + x) * 4; let k = 1; if (b === 9) { let d = 0; while (d < 9 && c.b[((y - d) << 8) | (z << 4) | x] === 9) d++; k = 1.1 - d * .05; } else if (above !== null) k = y > above ? 1.16 : y < above ? .8 : 1; above = y; color(b).forEach((v, n) => out.data[i + n] = v * k); out.data[i + 3] = 255; } }
  x2.putImageData(out, 0, 0); c.map = img; c.stale = false;
}
const dot = (x, y, r, fill) => { g.fillStyle = '#1d160b'; g.fillRect(Math.round(x) - r - 1, Math.round(y) - r - 1, r * 2 + 2, r * 2 + 2); g.fillStyle = fill; g.fillRect(Math.round(x) - r, Math.round(y) - r, r * 2, r * 2); };
let next = 0;
export function drawMap(now, world, pos, yaw, herds, others) {
  if (now < next) return; next = now + 66; g.imageSmoothingEnabled = false; g.fillStyle = '#2b2117'; g.fillRect(0, 0, N, N);
  const at = (x, z) => [HALF + (x - pos.x) * PX, HALF + (z - pos.z) * PX], r = SPAN / 2, in16 = v => Math.floor(v / 16); let work = 3;
  for (let cx = in16(pos.x - r); cx <= in16(pos.x + r); cx++) for (let cz = in16(pos.z - r); cz <= in16(pos.z + r); cz++) { const c = world.cols.get(cx + ',' + cz); if (!c) continue; if ((!c.map || c.stale) && work-- > 0) paint(world, c); if (c.map) { const [x, y] = at(cx * 16, cz * 16); g.drawImage(c.map, Math.round(x), Math.round(y), 16 * PX, 16 * PX); } }
  const beasts = []; for (const h of herds.values()) for (const q of h.mobs) if (q.mesh?.visible && q.m.hp) { const [x, y] = at(q.mesh.position.x, q.mesh.position.z); if (x > 3 && y > 3 && x < N - 3 && y < N - 3) q.m.kind === 3 ? beasts.push([x, y]) : dot(x, y, 1, '#f4ead0'); }
  for (const [x, y] of beasts) dot(x, y, 3, '#ff3b30');
  g.save(); g.translate(HALF, HALF); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#1d160b'; g.lineWidth = 2; g.stroke(); g.fill(); g.restore();
  // Players outside the map sit on its edge, so you can walk towards them.
  for (const o of others.values()) if (o.mesh.visible) { const [x, y] = at(o.mesh.position.x, o.mesh.position.z), k = Math.min(1, (HALF - 6) / Math.max(Math.abs(x - HALF), Math.abs(y - HALF), 1)); dot(HALF + (x - HALF) * k, HALF + (y - HALF) * k, k < 1 ? 2 : 3, '#4db4ff'); }
}
