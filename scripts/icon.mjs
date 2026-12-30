// Draws the site icon: the logo's crystal M on a grass block, on a 32x32 pixel grid.
import { writeFileSync, mkdirSync } from 'node:fs'; import { deflateSync, crc32 } from 'node:zlib';
import { hash } from '../web/src/terrain.js';
const OUT = new URL('../web/public/', import.meta.url), N = 32, rnd = (a, b, c) => hash(77, a, b, c) / 4294967296; mkdirSync(OUT, { recursive: true });
const M = '##....##|###..###|########|########|##.##.##|##....##|##....##|##....##'.split('|'), on = (x, y) => M[y]?.[x] === '#', X = 4, Y = 3, S = 3, DEEP = 3;
const CRYSTAL = ['#f7e6ff', '#dcb0ff', '#c07dff', '#a558f5', '#8a3fe0'], EARTH = ['#a87346', '#97643b', '#a06b40', '#8a5a34'], TURF = ['#8fdc57', '#7ccb48', '#84d44f', '#6dba3d'];
const g = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => { const a = x >> 1, b = y >> 1, edge = 4 + Math.floor(rnd(9, a, 3) * 3); return y < 2 ? '#a5ea6c' : b < edge ? TURF[Math.floor(rnd(9, a, b) * 4)] : y > 29 ? '#6f4526' : EARTH[Math.floor(rnd(8, a, b) * 4)]; }));
const cells = []; for (let y = 0; y < 8 * S; y++) for (let x = 0; x < 8 * S; x++) if (on(Math.floor(x / S), Math.floor(y / S))) cells.push([x, y]);
const put = (x, y, c) => { if (g[y + Y]?.[x + X]) g[y + Y][x + X] = c; };
for (const [x, y] of cells) for (let d = 0; d <= DEEP; d++) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) put(x + a, y + b + d, '#1a1028');
for (let d = DEEP; d > 0; d--) for (const [x, y] of cells) put(x, y + d, d > 1 ? '#3a1277' : '#5a21a8');
for (const [x, y] of cells) {
  const u = Math.floor(x / S), v = Math.floor(y / S), i = x % S, j = y % S, band = y / 24 * 3.6 + ((x + y * 2) % 13 < 3 ? -1 : 0) + rnd(0, x >> 1, y >> 1) * .9; let c = CRYSTAL[Math.max(0, Math.min(4, Math.floor(band)))];
  if (!on(u - 1, v) && !i || !on(u, v - 1) && !j) c = '#ffffff'; if (!on(u, v + 1) && j === S - 1 || !on(u + 1, v) && i === S - 1) c = '#6d2bc0'; put(x, y, c);
}
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), cut = (x, y) => (x < 2 || x > 29) && (y < 2 || y > 29);
function png(size, corners) {
  const raw = Buffer.alloc((size * 4 + 1) * size), k = N / size, n = Math.max(1, Math.ceil(k));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const s = [0, 0, 0, 0]; for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const u = Math.floor((x + a / n) * k), v = Math.floor((y + b / n) * k); if (corners && cut(u, v)) continue; rgb(g[v][u]).forEach((c, i) => s[i] += c); s[3]++; } const at = y * (size * 4 + 1) + 1 + x * 4; if (s[3]) for (let i = 0; i < 3; i++) raw[at + i] = Math.round(s[i] / s[3]); raw[at + 3] = Math.round(s[3] / (n * n) * 255); }
  const chunk = (t, d) => { const body = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(8 + body.length); o.writeUInt32BE(d.length); body.copy(o, 4); o.writeUInt32BE(crc32(body), 4 + body.length); return o; }, h = Buffer.alloc(13); h.writeUInt32BE(size); h.writeUInt32BE(size, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const ims = [16, 32, 64].map(n => [n, png(n, true)]), head = Buffer.alloc(6 + 16 * ims.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(ims.length, 4); let at = head.length;
ims.forEach(([n, d], i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = n; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(d.length, o + 8); head.writeUInt32LE(at, o + 12); at += d.length; });
writeFileSync(new URL('favicon.ico', OUT), Buffer.concat([head, ...ims.map(i => i[1])])); writeFileSync(new URL('icon.png', OUT), png(192, true)); writeFileSync(new URL('apple-touch-icon.png', OUT), png(192, false));
if (process.argv[2]) for (const [n, d] of ims) writeFileSync(`${process.argv[2]}/ic-${n}.png`, d);
