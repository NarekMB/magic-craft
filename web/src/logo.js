// The MagicCraft logo, painted in code: crystal letters, then grassy earth letters, with a passing glint and sparks.
import { hash } from './terrain.js';
const FONT = {
  M: '##....##|###..###|########|########|##.##.##|##....##|##....##|##....##', A: '.####.|######|##..##|##..##|######|######|##..##|##..##', G: '.#####|######|##....|##.###|##.###|##..##|######|.#####',
  I: '####|####|.##.|.##.|.##.|.##.|####|####', C: '.#####|######|##....|##....|##....|##....|######|.#####', R: '#####.|######|##..##|##..##|#####.|#####.|##.###|##..##', F: '######|######|##....|#####.|#####.|##....|##....|##....', T: '######|######|..##..|..##..|..##..|..##..|..##..|..##..',
};
const S = 8, DEEP = 14, PAD = 6, rnd = (a, b, c) => hash(77, a, b, c) / 4294967296, sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const CRYSTAL = ['#f7e6ff', '#dcb0ff', '#c07dff', '#a558f5', '#8a3fe0'], EARTH = ['#b98352', '#a87346', '#97643b', '#c4905e'], TURF = ['#8fdc57', '#7ccb48', '#a5ea6c', '#6dba3d'];
function letter(ch, n) {
  const rows = FONT[ch].split('|'), w = rows[0].length, on = (x, y) => rows[y]?.[x] === '#', magic = n < 5, face = sheet(w * S, 8 * S), f = face.getContext('2d'), P = S / 4;
  for (let y = 0; y < 8; y++) for (let x = 0; x < w; x++) if (on(x, y)) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const px = x * 4 + i, py = y * 4 + j; let c;
    if (magic) { const band = py / 32 * 3.6 + ((px + py * 2 + n * 5) % 13 < 3 ? -1 : 0) + rnd(n, px >> 1, py >> 1) * .9; c = CRYSTAL[Math.max(0, Math.min(4, Math.floor(band)))]; }
    else c = !on(x, y - 1) && j < 2 + (rnd(n, px, 3) > .5) + (rnd(n, px, 4) > .8) ? TURF[Math.floor(rnd(n, px, py) * 4)] : EARTH[Math.floor(rnd(n, px >> 1, py) * 4)];
    if (!on(x - 1, y) && !i || !on(x, y - 1) && !j) c = magic ? '#ffffff' : j || on(x, y - 1) ? '#d9a973' : '#c9f79a'; if (!on(x, y + 1) && j === 3 || !on(x + 1, y) && i === 3) c = magic ? '#6d2bc0' : '#6f4526';
    f.fillStyle = c; f.fillRect(x * S + i * P, y * S + j * P, P, P);
  }
  const tone = col => { const c = sheet(face.width, face.height), g = c.getContext('2d'); g.drawImage(face, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, c.width, c.height); return c; };
  const out = sheet(face.width + PAD * 2, face.height + DEEP + PAD * 2), g = out.getContext('2d'), ink = tone('#1a1028'), side = tone(magic ? '#5a21a8' : '#6b4527'), low = tone(magic ? '#3a1277' : '#472c18');
  for (let d = 0; d <= DEEP; d += 2) for (const [a, b] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, -3], [-3, 3], [3, 3]]) g.drawImage(ink, PAD + a, PAD + d + b);
  for (let d = DEEP; d > 0; d--) g.drawImage(d > DEEP / 2 ? low : side, PAD, PAD + d); g.drawImage(face, PAD, PAD);
  return { pic: out, mask: tone('#fff'), w: w * S };
}
/** Draws the logo into a canvas and keeps it alive while showing() is true. */
export function logo(canvas, showing) {
  const all = [...'MAGICCRAFT'].map(letter), gap = S, wide = all.reduce((a, l) => a + l.w + gap, -gap), W = canvas.width = wide + 72, H = canvas.height = 160, g = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
  const shine = sheet(100, 80), k = shine.getContext('2d'); let x = 36; for (const l of all) { l.x = x + l.w / 2; l.off = (l.x - W / 2) / (W / 2); x += l.w + gap; }
  const sparks = Array.from({ length: 16 }, (_, i) => ({ x: 10 + rnd(i, 1, 1) * (W - 20), y: 10 + rnd(i, 2, 1) * (H - 40), at: rnd(i, 3, 1) * 3.2, magic: rnd(i, 1, 1) < .5 }));
  const draw = now => {
    const t = still ? 9 : (now - t0) / 1000, sweep = still ? -999 : (t % 4.5) * 520 - 200; g.clearRect(0, 0, W, H);
    all.forEach((l, i) => {
      const p = Math.min(1, Math.max(0, (t - i * .055) / .5)), drop = p < 1 ? (1 - p) ** 2 * -150 + Math.sin(p * Math.PI) * 9 : 0, bob = still ? 0 : Math.sin(t * 1.7 - i * .55) * 2.2;
      g.save(); g.globalAlpha = Math.min(1, p * 3); g.translate(l.x, 66 + l.off ** 2 * 22 + drop + bob); g.rotate(l.off * .075); g.drawImage(l.pic, -l.w / 2 - PAD, -32 - PAD);
      const s = sweep - (l.x - l.w / 2); if (s > -40 && s < l.w + 90) { k.globalCompositeOperation = 'source-over'; k.clearRect(0, 0, 100, 80); k.drawImage(l.mask, 0, 0); k.globalCompositeOperation = 'source-in'; const v = k.createLinearGradient(s - 34, 0, s + 6, 22); v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(.5, 'rgba(255,255,255,.85)'); v.addColorStop(1, 'rgba(255,255,255,0)'); k.fillStyle = v; k.fillRect(0, 0, 100, 80); g.drawImage(shine, -l.w / 2, -32); }
      g.restore();
    });
    for (const s of sparks) { const a = still ? .5 : ((t + s.at) % 3.2) / .9; if (a > 1 || t < .9) continue; const r = Math.round(Math.sin(a * Math.PI) * 3) * 2; g.fillStyle = s.magic ? '#f3dcff' : '#fff3b8'; g.fillRect(s.x - r, s.y - 1, r * 2 + 2, 2); g.fillRect(s.x - 1 + 1, s.y - r, 2, r * 2); if (r > 3) g.fillRect(s.x - 1, s.y - 2, 4, 4); }
  };
  const loop = now => { if (showing()) draw(now); if (!still) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
