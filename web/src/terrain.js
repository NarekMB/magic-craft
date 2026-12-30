// Browser twin of program/src/terrain.rs. Must stay identical, integer for integer.
export const HEIGHT = 128, SEA = 42;
const M = Math.imul;
export function hash(seed, x, y, z) {
  let h = seed ^ M(x, 0x9E3779B1);
  h = M(h ^ (h >>> 15), 0x85EBCA77) ^ M(y, 0xC2B2AE3D);
  h = M(h ^ (h >>> 13), 0x27D4EB2F) ^ M(z, 0x165667B1);
  h = M(h ^ (h >>> 16), 0x9E3779B1);
  return (h ^ (h >>> 15)) >>> 0;
}
const mod = (a, n) => ((a % n) + n) % n;
const ease = (r, s) => { const t = Math.trunc(r * 256 / s); return (t * t * (768 - 2 * t)) >> 16; };
const mix = (a, b, t) => a + (((b - a) * t) >> 8);
export function noise2(seed, x, z, s) {
  const cx = Math.floor(x / s), cz = Math.floor(z / s), tx = ease(mod(x, s), s), tz = ease(mod(z, s), s);
  const v = (a, b) => hash(seed, cx + a, 0, cz + b) >>> 24;
  return mix(mix(v(0, 0), v(1, 0), tx), mix(v(0, 1), v(1, 1), tx), tz);
}
export function noise3(seed, x, y, z, s) {
  const cx = Math.floor(x / s), cy = Math.floor(y / s), cz = Math.floor(z / s);
  const tx = ease(mod(x, s), s), ty = ease(mod(y, s), s), tz = ease(mod(z, s), s);
  const v = (a, b, c) => hash(seed, cx + a, cy + b, cz + c) >>> 24;
  const lo = mix(mix(v(0, 0, 0), v(1, 0, 0), tx), mix(v(0, 0, 1), v(1, 0, 1), tx), tz);
  const hi = mix(mix(v(0, 1, 0), v(1, 1, 0), tx), mix(v(0, 1, 1), v(1, 1, 1), tx), tz);
  return mix(lo, hi, ty);
}
export const surface = (s, x, z) => { const m = noise2(s ^ 10, x, z, 128) - 140; return 24 + ((noise2(s ^ 1, x, z, 96) * 34) >> 8) + ((noise2(s ^ 2, x, z, 32) * 14) >> 8) + ((noise2(s ^ 3, x, z, 11) * 4) >> 8) + (m > 0 ? (m * (60 + (noise2(s ^ 12, x, z, 24) >> 2))) >> 8 : 0); };
export const biome = (s, x, z) => { const n = noise2(s ^ 4, x, z, 160); return n < 92 ? 0 : n > 164 ? 2 : 1; };
// Each 7x7 cell holds at most one tree; remember the last few thousand for speed.
const memo = new Map();
function cell(s, cx, cz) {
  const k = s + ',' + cx + ',' + cz; let t = memo.get(k); if (t !== undefined) return t;
  t = null; const r = hash(s ^ 5, cx, 1, cz);
  if (r & 3) {
    const tx = cx * 7 + 2 + (r >>> 4) % 3, tz = cz * 7 + 2 + (r >>> 8) % 3, b = biome(s, tx, tz);
    if (b !== 2 && !(b === 0 && !(r & 4)) && !(b === 1 && r & 0x700 && noise2(s ^ 11, tx, tz, 64) < 118)) {
      const base = surface(s, tx, tz), pine = b === 0;
      if (base > SEA + 1 && base <= 82) t = { tx, tz, base, pine, birch: !pine && ((r >>> 16) & 3) === 0, top: base + (pine ? 6 : 4) + (r >>> 12) % 3 };
    }
  }
  if (memo.size > 20000) memo.clear(); memo.set(k, t); return t;
}
function tree(s, x, y, z) {
  const t = cell(s, Math.floor(x / 7), Math.floor(z / 7)); if (!t) return 0;
  if (x === t.tx && z === t.tz && y > t.base && y <= t.top) return t.pine ? 31 : t.birch ? 33 : 6;
  const dx = Math.abs(x - t.tx), dz = Math.abs(z - t.tz), dy = y - t.top, sum = dx + dz, wide = Math.max(dx, dz);
  const leaf = t.pine ? (dy === 2 ? sum === 0 : dy === 1 || dy === 0 || dy === -1 || dy === -3 ? sum <= 1 : dy === -2 || dy === -4 ? wide <= 2 && sum <= 3 : false)
    : dy === 1 ? sum <= 1 : dy === 0 ? wide <= 1 : dy === -1 || dy === -2 ? wide <= 2 && sum <= 3 : false;
  return leaf ? (t.pine ? 32 : t.birch ? 34 : 7) : 0;
}
const cave = (s, x, y, z) => Math.abs(noise3(s ^ 7, x, y, z, 18) - 128) < 13 && Math.abs(noise3(s ^ 8, x, y, z, 18) - 128) < 13;
export function blockAt(s, x, y, z, h = surface(s, x, z), b = biome(s, x, z)) {
  if (y < 0 || y >= HEIGHT) return 0;
  if (y === 0) return 10;
  if (y > h) {
    if (y <= SEA) return 9;
    if (y < h + 24) { const t = tree(s, x, y, z); if (t) return t; }
    if (h > SEA + 1 && y <= h + 3) {
      const r = hash(s ^ 6, x, 2, z) & 1023;
      if (b === 2) return r < 5 && y <= h + 2 + (r & 1) ? 37 : 0;
      if (y > h + 1 || h > 78) return 0;
      if (b === 1) return r < 12 ? 22 : r < 200 ? 28 : r < 215 ? 29 : r < 230 ? 30 : r > 1018 ? 15 : 0;
      return r < 30 ? 28 : r > 1012 ? 15 : 0;
    }
    return 0;
  }
  if (y > 3 && (h > SEA + 2 || y < h - 5) && cave(s, x, y, z)) {
    if (y <= 9) return 40;
    return y < h - 6 && (hash(s ^ 13, x, y, z) & 31) === 0 && !cave(s, x, y - 1, z) ? 15 : 0;
  }
  if (y === h) {
    if (h <= SEA + 1) { if (h < SEA) { const c = noise2(s ^ 14, x, z, 9); if (c > 175) return 41; if (c < 70) return 38; } return 4; }
    return b === 2 ? 4 : h > 92 ? 50 : h > 80 ? 3 : b === 0 ? 5 : 1;
  }
  if (b === 2) { if (y > h - 4) return 4; if (y > h - 9) return 23; } else if (y > h - 4 && h <= 80) return 2;
  const r = hash(s ^ 9, x >> 1, y >> 1, z >> 1) & 1023;
  if (r < 14) return 11; if (r < 26 && y < 60) return 12; if (r < 46 && y < 54) return 13; if (r < 51 && y < 18) return 14; if (r > 1015) return 38;
  return y < 20 ? 39 : 3;
}
