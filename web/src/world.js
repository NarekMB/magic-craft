import * as THREE from 'three';
import { HEIGHT, blockAt, surface, biome } from './terrain.js';
import { CLEAR, SMALL, PASS, GLOW, LEAVES } from './items.js';
import { atlas, tileOf, CELL, ATLAS, GRID } from './art.js';
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FACES = [[[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]];
const UV = [[0, 1], [1, 1], [1, 0], [0, 0]], SHADE = [.82, .82, 1, .55, .9, .74];
const THIN = new Set([0, 20, 57, ...SMALL]);
const ck = (x, z) => x + ',' + z;
export class World {
  constructor(scene, seed, radius = 6) {
    Object.assign(this, { scene, seed, radius, cols: new Map(), edits: new Map(), opened: new Set(), dirty: new Set() });
    const t = new THREE.CanvasTexture(atlas()); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; t.anisotropy = 1; t.flipY = false;
    this.day = { value: 1 }; this.time = { value: 0 }; this.held = { value: 0 };
    const lit = (m, wave) => { m.onBeforeCompile = s => { s.uniforms.day = this.day; s.uniforms.time = this.time; s.uniforms.held = this.held;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 light; uniform float time; varying vec2 vLight; varying float vFar; varying vec3 vAt;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 at = (modelMatrix * vec4(position, 1.)).xyz; vAt = at; vLight = light.xy; vFar = distance(at, cameraPosition);
        ${wave ? 'transformed.y += (sin(time * 1.6 + at.x * .9) + sin(time * 1.1 + at.z * 1.2)) * .025 * light.z;' : 'float sway = light.z * .06; transformed.x += sin(time * 1.7 + at.x * .8 + at.z * .5) * sway; transformed.z += cos(time * 1.3 + at.z * .7 + at.y) * sway;'}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float day; uniform float time; uniform float held; varying vec2 vLight; varying float vFar; varying vec3 vAt;').replace('#include <color_fragment>', '#include <color_fragment>\nvec3 sky = mix(vec3(.12,.15,.3), vec3(1.04,1.01,.95), day) * vLight.x; float flick = .95 + .05 * sin(time * 9. + vAt.x) * sin(time * 7.3 + vAt.z); float hand = held * max(0., 1. - vFar / 9.); vec3 lamp = vec3(1.2,.9,.58) * max(pow(vLight.y, 1.25) * flick, hand); diffuseColor.rgb *= max(sky, lamp) + min(sky, lamp) * .3 + .03;' + (wave ? '\ndiffuseColor.rgb *= 1. + .14 * sin(vAt.x * 2.1 + time * 1.4) * sin(vAt.z * 1.7 - time);' : '')); }; return m; };
    this.solid = lit(new THREE.MeshBasicMaterial({ map: t, vertexColors: true, alphaTest: .4, side: THREE.DoubleSide }));
    this.water = lit(new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, opacity: .74, depthWrite: false, side: THREE.DoubleSide }), true);
  }
  gen(cx, cz) {
    const b = new Uint8Array(256 * HEIGHT);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { const X = cx * 16 + x, Z = cz * 16 + z, h = surface(this.seed, X, Z), bi = biome(this.seed, X, Z);
      for (let y = 0; y < Math.min(HEIGHT, Math.max(h + 24, 43)); y++) b[(y << 8) | (z << 4) | x] = blockAt(this.seed, X, y, Z, h, bi); }
    const c = { cx, cz, b, meshes: [] }; this.cols.set(ck(cx, cz), c);
    for (const e of this.edits.values()) if (e.cx === cx && e.cz === cz) this.lay(c, e);
    return c;
  }
  lay(c, e) { for (let i = 0; i < 4096; i++) if (e.d[i]) c.b[(e.cy << 12) | i] = e.d[i] - 1; }
  /** Applies a chunk account exactly as the rollup stores it. */
  applyChunk(cx, cy, cz, d) {
    const k = cx + ',' + cy + ',' + cz, c = this.cols.get(ck(cx, cz)); this.edits.set(k, { cx, cy, cz, d });
    if (!c) return; let changed = false;
    for (let i = 0; i < 4096; i++) if (d[i]) { const j = (cy << 12) | i; if (c.b[j] !== d[i] - 1) { c.b[j] = d[i] - 1; changed = true; } }
    if (changed) c.stale = true;
    if (changed) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.dirty.add(ck(cx + a, cz + b));
  }
  markChunk(x, y, z) { this.opened.add((x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)); }
  hasChunk(x, y, z) { const k = (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4); return this.edits.has(k) || this.opened.has(k); }
  get(x, y, z) { if (y < 0) return 10; if (y >= HEIGHT) return 0; const c = this.cols.get(ck(x >> 4, z >> 4)); return c ? c.b[(y << 8) | ((z & 15) << 4) | (x & 15)] : 3; }
  set(x, y, z, v) { const c = this.cols.get(ck(x >> 4, z >> 4)); if (!c) return; c.b[(y << 8) | ((z & 15) << 4) | (x & 15)] = v; c.stale = true;
    this.build(x >> 4, z >> 4); for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if ((x + a) >> 4 !== x >> 4 || (z + b) >> 4 !== z >> 4) this.build((x + a) >> 4, (z + b) >> 4); }
  solidAt(x, y, z) { return !PASS.has(this.get(x, y, z)); }
  build(cx, cz) {
    const c = this.cols.get(ck(cx, cz)); if (!c) return;
    for (const [a, b] of DIRS.map(d => [d[0], d[2]])) if (!this.cols.has(ck(cx + a, cz + b))) return;
    this.dirty.delete(ck(cx, cz));
    const X0 = cx * 16, Z0 = cz * 16, top = new Int16Array(400), lamps = [];
    for (let z = -2; z < 18; z++) for (let x = -2; x < 18; x++) { let y = HEIGHT - 1; while (y > 0 && THIN.has(this.get(X0 + x, y, Z0 + z))) y--; top[(z + 2) * 20 + x + 2] = y; }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = this.cols.get(ck(cx + a, cz + b)); if (n) for (let i = 0; i < n.b.length; i++) { const g = GLOW[n.b[i]]; if (g && !(n.b[i] === 40 && (n.b[i + 256] === 40 || (i + (i >> 4)) % 3))) lamps.push([(a << 4) + (i & 15) + .5, (i >> 8) + .5, (b << 4) + ((i >> 4) & 15) + .5, g]); } }
    const out = [0, 1].map(() => ({ p: [], u: [], c: [], l: [], i: [] }));
    const quad = (o, pts, t, shades, x, y, z, nx, ny, nz) => {
      const n = o.p.length / 3, tx = (t % GRID) * CELL + 8.02, ty = Math.floor(t / GRID) * CELL + 8.02, flat = !nx && !ny && !nz;
      pts.forEach((q, i) => {
        // Light is sampled per corner so it fades smoothly across faces.
        const vx = x + (nx ? (nx > 0 ? 1 : -1) : Math.round(q[0]) - 1), vz = z + (nz ? (nz > 0 ? 1 : -1) : Math.round(q[2]) - 1), sy = y + ny; let open = 0;
        for (let a = 0; a <= (nx ? 0 : 1); a++) for (let b = 0; b <= (nz ? 0 : 1); b++) { const cx = flat ? x : vx + a, cz = flat ? z : vz + b, gap = top[(Math.min(17, Math.max(-2, cz)) + 2) * 20 + Math.min(17, Math.max(-2, cx)) + 2] - sy; open += gap < 0 ? 1 : Math.max(0, .5 - gap * .045); }
        let lamp = 0; for (const L of lamps) { const d = Math.hypot(L[0] - x - q[0] - nx * .3, L[1] - y - q[1] - ny * .3, L[2] - z - q[2] - nz * .3); if (d < L[3]) lamp = Math.max(lamp, 1 - d / L[3]); }
        o.p.push(x + q[0], y + q[1], z + q[2]); o.u.push((tx + UV[i][0] * 15.96) / ATLAS, (ty + UV[i][1] * 15.96) / ATLAS); o.c.push(shades[i], shades[i], shades[i]);
        o.l.push(Math.max(.04, open / ((nx ? 1 : 2) * (nz ? 1 : 2))), t === 40 ? 1 : lamp, flat ? (q[1] > .5 && t !== 16 ? 1 : 0) : t === 9 ? (q[1] > .5 ? 1 : 0) : LEAVES.has(t) ? .35 : 0);
      });
      if (shades[0] + shades[2] > shades[1] + shades[3]) o.i.push(n, n + 1, n + 2, n, n + 2, n + 3); else o.i.push(n + 1, n + 2, n + 3, n + 1, n + 3, n);
    };
    const at = (x, y, z) => (x | z) & ~15 ? this.get(X0 + x, y, Z0 + z) : y < 0 ? 10 : y >= HEIGHT ? 0 : c.b[(y << 8) | (z << 4) | x];
    const occ = (x, y, z) => CLEAR.has(at(x, y, z)) ? 0 : 1;
    for (let y = 0; y < HEIGHT; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const b = c.b[(y << 8) | (z << 4) | x]; if (!b) continue;
      if (SMALL.has(b)) { const s = [1, 1, 1, 1]; quad(out[0], [[.1, 0, .1], [.9, 0, .9], [.9, 1, .9], [.1, 1, .1]], b, s, x, y, z, 0, 0, 0); quad(out[0], [[.9, 0, .1], [.1, 0, .9], [.1, 1, .9], [.9, 1, .1]], b, s, x, y, z, 0, 0, 0); continue; }
      const o = out[b === 9 ? 1 : 0];
      for (let f = 0; f < 6; f++) {
        const [dx, dy, dz] = DIRS[f], n = at(x + dx, y + dy, z + dz);
        if (!CLEAR.has(n) || (n === b && b !== 7) || ((b === 9 || b === 40) && n !== 0 && f !== 2)) continue;
        const pts = (b === 9 || b === 40) && at(x, y + 1, z) !== b ? FACES[f].map(q => [q[0], q[1] * .86, q[2]]) : FACES[f];
        const shades = FACES[f].map(q => { if (b === 9) return SHADE[f]; const s = q.map(v => v * 2 - 1), ax = [0, 1, 2].filter(i => !DIRS[f][i]), p = [x + dx, y + dy, z + dz], e1 = [...p], e2 = [...p], e3 = [...p]; e1[ax[0]] += s[ax[0]]; e2[ax[1]] += s[ax[1]]; e3[ax[0]] += s[ax[0]]; e3[ax[1]] += s[ax[1]]; const a = occ(...e1), d = occ(...e2); return SHADE[f] * (1 - .2 * (a && d ? 3 : a + d + occ(...e3))); });
        quad(o, pts, tileOf(b, f), shades, x, y, z, dx, dy, dz);
      }
    }
    c.meshes.forEach(m => { this.scene.remove(m); m.geometry.dispose(); }); c.meshes = [];
    out.forEach((o, i) => { if (!o.i.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); g.setAttribute('light', new THREE.Float32BufferAttribute(o.l, 3)); g.setIndex(o.i); const m = new THREE.Mesh(g, i ? this.water : this.solid); m.position.set(X0, 0, Z0); m.renderOrder = i; this.scene.add(m); c.meshes.push(m); });
    c.built = true;
  }
  /** Streams land around the player, nearest first, inside a small time budget. */
  update(px, pz, budget = 9) {
    const cx = Math.floor(px / 16), cz = Math.floor(pz / 16), R = this.radius, end = performance.now() + budget;
    for (const k of [...this.dirty]) { const [x, z] = k.split(',').map(Number); this.build(x, z); this.dirty.delete(k); if (performance.now() > end) return; }
    this.ring ??= Array.from({ length: (2 * R + 3) ** 2 }, (_, i) => [i % (2 * R + 3) - R - 1, Math.floor(i / (2 * R + 3)) - R - 1]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    for (const [a, b] of this.ring) { if (Math.hypot(a, b) > R + 1.5) break; if (!this.cols.has(ck(cx + a, cz + b))) { this.gen(cx + a, cz + b); if (performance.now() > end) return; }
      { const c = this.cols.get(ck(cx + a, cz + b)); if (!c.built && Math.hypot(a, b) <= R) { for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!this.cols.has(ck(c.cx + i, c.cz + j))) this.gen(c.cx + i, c.cz + j); this.build(c.cx, c.cz); if (performance.now() > end) return; } } }
    for (const [k, c] of this.cols) if (Math.hypot(c.cx - cx, c.cz - cz) > R + 4) { c.meshes.forEach(m => { this.scene.remove(m); m.geometry.dispose(); }); this.cols.delete(k); }
  }
  /** Rough light level at a point, for creatures and the hand. */
  lightAt(x, y, z) { [x, y, z] = [x, y, z].map(Math.floor); let sky = 1; for (let k = 1; k < 24; k++) if (!CLEAR.has(this.get(x, y + k, z))) { sky = Math.max(.1, .6 - k * .02); if (k < 12) break; }
    let lamp = 0; for (let a = -4; a <= 4; a += 1) for (let b = -2; b <= 3; b++) for (let c = -4; c <= 4; c++) { const g = GLOW[this.get(x + a, y + b, z + c)]; if (g) lamp = Math.max(lamp, 1 - Math.hypot(a, b, c) / g); } return Math.min(1, Math.max(sky * (.2 + this.day.value * .8), lamp) + .06); }
  setRadius(r) { this.radius = r; this.ring = null; }
  ready(x, z) { return this.cols.get(ck(x >> 4, z >> 4))?.built; }
  dispose() { for (const c of this.cols.values()) c.meshes.forEach(m => { this.scene.remove(m); m.geometry.dispose(); }); this.cols.clear(); }
}
