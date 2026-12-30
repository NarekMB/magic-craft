// Everything that moves but is not terrain: hand, particles, creatures, players, clouds, stars.
import * as THREE from 'three';
import { sprite, tile, tileOf, tint, flat, crack } from './art.js';
import { hash } from './terrain.js';
const SIDE = [.8, .8, 1, .5, .9, .7], tex = c => { const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t; };
const shapes = {};
/** A block as a textured cube, anything else as its picture extruded one pixel thick. */
function shape(id) {
  if (shapes[id]) return shapes[id];
  if (!flat(id)) { const g = new THREE.BoxGeometry(1, 1, 1); return shapes[id] = { g, m: [0, 1, 2, 3, 4, 5].map(f => ({ map: tex(tile(tileOf(id, f))), shade: SIDE[f] })) }; }
  const d = sprite(id).getContext('2d').getImageData(0, 0, 16, 16).data, p = [], c = [], on = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && d[(y * 16 + x) * 4 + 3] > 90, u = 1 / 16;
  const quad = (a, b, e, f, k, col) => { p.push(...a, ...b, ...e, ...a, ...e, ...f); for (let i = 0; i < 6; i++) c.push(col.r * k, col.g * k, col.b * k); };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if (!on(x, y)) continue; const i = (y * 16 + x) * 4, col = new THREE.Color().setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace), X = x * u - .5, Y = .5 - y * u - u, Z = u / 2, A = X + u, B = Y + u;
    quad([X, Y, Z], [A, Y, Z], [A, B, Z], [X, B, Z], 1, col); quad([A, Y, -Z], [X, Y, -Z], [X, B, -Z], [A, B, -Z], .8, col);
    if (!on(x, y - 1)) quad([X, B, Z], [A, B, Z], [A, B, -Z], [X, B, -Z], .95, col); if (!on(x, y + 1)) quad([X, Y, -Z], [A, Y, -Z], [A, Y, Z], [X, Y, Z], .5, col);
    if (!on(x - 1, y)) quad([X, Y, -Z], [X, Y, Z], [X, B, Z], [X, B, -Z], .65, col); if (!on(x + 1, y)) quad([A, Y, Z], [A, Y, -Z], [A, B, -Z], [A, B, Z], .75, col); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return shapes[id] = { g, m: null };
}
export function itemMesh(id) { const s = shape(id), m = s.m ? s.m.map(q => { const k = new THREE.MeshBasicMaterial({ map: q.map }); k.userData.k = q.shade; k.color.setScalar(q.shade); return k; }) : new THREE.MeshBasicMaterial({ vertexColors: true }); const o = new THREE.Mesh(s.g, m); o.userData.id = id; return o; }
export const shine = (o, v) => o.traverse(m => m.material && [m.material].flat().forEach(k => { if (k.userData.base) k.color.copy(k.userData.base).multiplyScalar(v * (k.userData.k ?? 1)); else if (!k.userData.glow) k.color.setScalar(v * (k.userData.k ?? 1)); }));
const free = o => o.traverse(m => m.material && [m.material].flat().forEach(k => k.dispose()));
/** A box with grainy pixel texture and per-side shading. */
const grain = {};
function box(w, h, d, col, x = 0, y = 0, z = 0, glow = false) {
  const key = 'g'; if (!grain[key]) { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); for (let i = 0; i < 64; i++) { const v = 215 + (hash(4, i, 2, 9) % 40); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i % 8, i >> 3, 1, 1); } grain[key] = tex(c); }
  const base = new THREE.Color(col), m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), SIDE.map(k => { const q = new THREE.MeshBasicMaterial({ map: glow ? null : grain.g, color: base.clone().multiplyScalar(glow ? 1 : k) }); q.userData = glow ? { glow } : { base, k }; return q; })); m.position.set(x, y, z); return m;
}
const limb = (w, h, d, col, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.add(box(w, h, d, col, 0, -h / 2, 0)); return g; };

export class Hand {
  constructor() { this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(60, 1, .01, 10); this.rig = new THREE.Group(); this.scene.add(this.rig); this.swing = 1; this.dip = 0; this.id = -1; this.arm = new THREE.Group(); this.arm.add(box(.16, .28, .16, '#d9a87c', 0, .27, 0), box(.185, .9, .185, '#3f7f8c', 0, -.32, 0)); }
  hit() { if (this.swing > .55) this.swing = 0; }
  update(dt, id, walk, amount, light, tilt) {
    if (id !== this.id) { this.dip += dt * 7; if (this.dip >= 1 || this.id === -1) { this.dip = 1; if (this.item && this.item !== this.arm) free(this.item); this.rig.clear(); this.item = id ? itemMesh(id) : this.arm; this.rig.add(this.item); this.id = id; } } else this.dip = Math.max(0, this.dip - dt * 7);
    this.swing = Math.min(1, this.swing + dt * 3.6); const s = this.swing, a = Math.sin(Math.sqrt(s) * Math.PI), b = Math.sin(s * Math.PI), r = this.rig, it = this.item;
    r.position.set(.62 * Math.min(1.25, this.cam.aspect * .72 + .1) - a * .34 + Math.sin(walk) * .045 * amount + tilt.x, -.56 + Math.sin(Math.sqrt(s) * Math.PI * 2) * .12 - Math.abs(Math.cos(walk)) * .06 * amount - this.dip * .7 + tilt.y, -1.05 - b * .22);
    if (!id) { r.rotation.set(-1.15 - b * .5, .1 + a * .6, .3); it.position.set(0, -.02, .16); } else if (flat(id)) { const tool = id >= 80; r.rotation.set(-a * 1.15, a * .35, -a * .2); it.scale.setScalar(tool ? .66 : .42); it.rotation.set(.05, -1.25, tool ? .5 : .2); it.position.set(0, tool ? .16 : .1, 0); } else { r.rotation.set(-a * .9, a * .5, 0); it.scale.setScalar(.42); it.rotation.set(.08, .78, 0); it.position.set(0, 0, 0); }
    shine(r, light);
  }
  render(gl) { gl.autoClear = false; gl.clearDepth(); gl.render(this.scene, this.cam); gl.autoClear = true; }
}

export class Particles {
  constructor(scene, max = 700) { this.max = max; this.list = []; this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), max); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.setColorAt(0, new THREE.Color()); scene.add(this.mesh); this.m = new THREE.Matrix4(); this.c = new THREE.Color(); }
  add(x, y, z, vx, vy, vz, col, size, life, grav = 16) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ x, y, z, vx, vy, vz, col, size, life, age: 0, grav }); }
  burst(x, y, z, b, n = 34, spread = 1) { const t = tileOf(b, 0), r = Math.random; for (let i = 0; i < n; i++) this.add(x + .5 + (r() - .5) * spread, y + .5 + (r() - .5) * spread, z + .5 + (r() - .5) * spread, (r() - .5) * 3.4, r() * 3.6, (r() - .5) * 3.4, tint(t), .05 + r() * .07, .5 + r() * .7); }
  chip(at, next, b) { const r = Math.random, n = next.map((v, i) => v - at[i]); for (let i = 0; i < 2; i++) { const p = at.map((v, k) => v + .5 + (n[k] ? n[k] * .54 : (r() - .5) * .8)); this.add(...p, n[0] * 1.4 + (r() - .5), 1 + r() * 1.2, n[2] * 1.4 + (r() - .5), tint(tileOf(b, 0)), .05 + r() * .04, .35 + r() * .3); } }
  dust(x, y, z, b, n = 2) { const r = Math.random; for (let i = 0; i < n; i++) this.add(x + (r() - .5) * .5, y + .05, z + (r() - .5) * .5, (r() - .5) * 1.4, .8 + r() * 1.4, (r() - .5) * 1.4, tint(tileOf(b, 2)), .04 + r() * .04, .3 + r() * .3); }
  update(dt, world) {
    this.list = this.list.filter(p => (p.age += dt) < p.life); const day = .25 + world.day.value * .75;
    this.list.forEach((p, i) => { p.vy -= p.grav * dt; const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt; if (p.grav > 0 && world.solidAt(Math.floor(p.x), Math.floor(ny), Math.floor(p.z))) { p.vy = 0; p.vx *= .7; p.vz *= .7; } else p.y = ny; if (p.grav <= 0 || !world.solidAt(Math.floor(nx), Math.floor(p.y), Math.floor(nz))) { p.x = nx; p.z = nz; }
      const s = p.size * (p.age > p.life * .7 ? (1 - p.age / p.life) / .3 : 1); this.m.makeScale(s, s, s).setPosition(p.x, p.y, p.z); this.mesh.setMatrixAt(i, this.m); this.c.setRGB(...p.col, THREE.SRGBColorSpace); if (p.grav > 0) this.c.multiplyScalar(day); this.mesh.setColorAt(i, this.c); });
    this.mesh.count = this.list.length; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
/** Mined blocks shrink, spin and fly into the player. */
export class Drops {
  constructor(scene) { this.scene = scene; this.list = []; }
  add(id, x, y, z) { if (!id) return; const m = itemMesh(id); m.scale.setScalar(.26); m.position.set(x + .5, y + .4, z + .5); this.scene.add(m); this.list.push({ m, t: 0, vy: 2.2 }); }
  update(dt, to, world, done) { this.list = this.list.filter(d => { d.t += dt; d.m.rotation.y += dt * 3; if (d.t < .5) { d.vy -= 13 * dt; const y = d.m.position.y + d.vy * dt; if (world.solidAt(Math.floor(d.m.position.x), Math.floor(y - .15), Math.floor(d.m.position.z))) d.vy = 0; else d.m.position.y = y; return true; } d.m.position.lerp(to, Math.min(1, dt * 13)); if (d.m.position.distanceTo(to) > .45 && d.t < 1.4) return true; this.scene.remove(d.m); free(d.m); done(); return false; }); }
}
export class Cracks {
  constructor(scene) { this.t = Array.from({ length: 8 }, (_, i) => tex(crack(i))); this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006), new THREE.MeshBasicMaterial({ transparent: true, map: this.t[0], depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })); this.mesh.visible = false; scene.add(this.mesh); }
  show(at, p) { this.mesh.visible = !!at && p > .02; if (this.mesh.visible) { this.mesh.position.set(...at.map(v => v + .5)); this.mesh.material.map = this.t[Math.min(7, Math.floor(p * 8))]; } }
}
function shadow() { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 2, 16, 16, 16); r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }); mat.userData.glow = true; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), mat); m.rotation.x = -Math.PI / 2; m.position.y = .02; return m; }
/** Original creatures. Kind 1 woolback, 2 snuffler, 3 gloom. All face -z. */
export function creature(kind) {
  const g = new THREE.Group(), legs = []; g.add(shadow());
  if (kind === 1) { g.add(box(.86, .7, 1.05, '#ece8dc', 0, .82, .05), box(.66, .2, .8, '#f7f4ea', 0, 1.24, .08), box(.4, .4, .36, '#54473f', 0, 1.04, -.66), box(.44, .16, .2, '#f7f4ea', 0, 1.29, -.6)); for (const s of [-1, 1]) g.add(box(.16, .16, .16, '#c9b083', s * .28, 1.14, -.6), box(.1, .22, .1, '#c9b083', s * .36, 1.04, -.66), box(.07, .09, .03, '#fff', s * .11, 1.08, -.85), box(.04, .06, .03, '#111', s * .1, 1.07, -.865)); for (const [x, z] of [[-.26, -.3], [.26, -.3], [-.26, .4], [.26, .4]]) legs.push(limb(.2, .5, .2, '#54473f', x, .5, z)); }
  if (kind === 2) { g.add(box(.7, .56, 1.2, '#c4715a', 0, .62, .05), box(.72, .1, .22, '#8f4b3e', 0, .87, -.2), box(.72, .1, .22, '#8f4b3e', 0, .87, .25), box(.5, .46, .4, '#d08670', 0, .72, -.7), box(.2, .2, .34, '#eab09c', 0, .6, -1), box(.12, .12, .14, '#eab09c', 0, .52, -1.17), box(.08, .08, .3, '#8f4b3e', 0, .8, .78)); for (const s of [-1, 1]) g.add(box(.2, .28, .06, '#8f4b3e', s * .3, .92, -.6), box(.06, .08, .03, '#111', s * .17, .8, -.905)); for (const [x, z] of [[-.22, -.35], [.22, -.35], [-.22, .45], [.22, .45]]) legs.push(limb(.2, .36, .2, '#8f4b3e', x, .36, z)); }
  if (kind === 3) { g.add(box(.5, .9, .36, '#2a2342', 0, 1.15, 0), box(.7, .2, .44, '#3b3160', 0, 1.62, 0), box(.46, .42, .42, '#1c1730', 0, 1.92, 0), box(.54, .14, .5, '#3b3160', 0, 2.16, .02)); for (const s of [-1, 1]) { g.add(box(.1, .06, .03, '#c79bff', s * .11, 1.94, -.215, true)); const a = limb(.14, .95, .14, '#2a2342', s * .36, 1.6, -.05); a.rotation.x = -.7; g.add(a); } for (const x of [-.16, 0, .16]) g.add(box(.13, .5 + Math.abs(x), .22, '#3b3160', x, .5, 0)); }
  legs.forEach(l => g.add(l)); g.userData.legs = legs; g.userData.kind = kind; return g;
}
export function person(hue, name) {
  const g = new THREE.Group(), main = new THREE.Color().setHSL(hue, .5, .42), dark = new THREE.Color().setHSL(hue, .45, .24); g.add(shadow(), box(.5, .72, .28, main, 0, 1.08, 0), box(.54, .1, .32, '#7a5a34', 0, .76, 0), box(.4, .1, .34, dark, 0, 1.42, 0));
  const head = new THREE.Group(); head.position.y = 1.46; head.add(box(.44, .42, .44, '#d9a87c', 0, .22, 0), box(.5, .16, .5, dark, 0, .42, .01), box(.5, .34, .1, dark, 0, .24, .22)); for (const s of [-1, 1]) head.add(box(.08, .08, .02, '#2a1c14', s * .1, .22, -.226), box(.06, .34, .4, dark, s * .235, .24, .04)); g.add(head);
  const legs = [limb(.22, .74, .24, '#3a3f52', -.13, .74, 0), limb(.22, .74, .24, '#3a3f52', .13, .74, 0)], arms = [limb(.18, .7, .22, main, -.35, 1.4, 0), limb(.18, .7, .22, main, .35, 1.4, 0)]; arms.forEach(a => a.add(box(.17, .2, .2, '#d9a87c', 0, -.72, 0))); legs.concat(arms).forEach(l => g.add(l)); g.userData = { legs, arms, head, held: 0 };
  if (name) { const c = document.createElement('canvas'); c.width = 256; c.height = 40; const x = c.getContext('2d'); x.font = '28px "Pixelify Sans", monospace'; x.textAlign = 'center'; const w = x.measureText(name).width + 16; x.fillStyle = 'rgba(0,0,0,.4)'; x.fillRect(128 - w / 2, 0, w, 40); x.fillStyle = '#fff'; x.fillText(name, 128, 30); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) })); s.material.userData.glow = true; s.scale.set(1.9, .3, 1); s.position.y = 2.25; g.add(s); }
  return g;
}
export function holdItem(g, id) { const u = g.userData; if (u.held === id) return; u.held = id; if (u.item) { u.arms[1].remove(u.item); free(u.item); u.item = null; } if (id) { u.item = itemMesh(id); u.item.scale.setScalar(flat(id) ? .6 : .28); u.item.position.set(0, -.76, flat(id) ? -.24 : -.2); u.item.rotation.y = Math.PI / 2; u.arms[1].add(u.item); } }
/** Puts armor plates over the body. */
const PLATE = ['#d9794a', '#d8d8d8', '#a35cf0'];
export function dress(g, armor) {
  const u = g.userData, k = armor.join(); if (u.wear === k) return; u.wear = k; (u.plates ?? []).forEach(m => { m.parent.remove(m); free(m); }); u.plates = []; const put = (to, m) => { to.add(m); u.plates.push(m); }, col = i => armor[i] ? PLATE[(armor[i] - 100) >> 2] : null;
  if (col(0)) { put(u.head, box(.54, .2, .54, col(0), 0, .45, 0)); put(u.head, box(.54, .26, .1, col(0), 0, .27, .24)); for (const s of [-1, 1]) put(u.head, box(.06, .3, .4, col(0), s * .255, .25, .05)); }
  if (col(1)) { put(g, box(.57, .66, .35, col(1), 0, 1.13, 0)); u.arms.forEach(a => put(a, box(.24, .3, .28, col(1), 0, -.12, 0))); } if (col(2)) { put(g, box(.56, .14, .345, col(2), 0, .76, 0)); u.legs.slice(0, 2).forEach(l => put(l, box(.25, .44, .28, col(2), 0, -.22, 0))); } if (col(3)) u.legs.slice(0, 2).forEach(l => put(l, box(.26, .26, .31, col(3), 0, -.61, -.01)));
}
/** Swings legs and arms by distance walked. */
export function stride(g, moved, dt) { const u = g.userData, sp = moved / Math.max(dt, .001); u.pace = (u.pace ?? 0) + moved * 3.4; u.amp = (u.amp ?? 0) + (Math.min(1, sp / 3) - (u.amp ?? 0)) * Math.min(1, dt * 8); const a = Math.sin(u.pace) * .75 * u.amp; u.legs?.forEach((l, i) => l.rotation.x = (i === 1 || i === 2 ? -a : a)); if (u.arms) { u.arms[0].rotation.x = -a; u.arms[1].rotation.x = a + (u.held ? .35 : 0); } }

export class Sky {
  constructor(scene) {
    const disc = (fn, n = 32) => { const c = document.createElement('canvas'); c.width = c.height = n; fn(c.getContext('2d')); const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), fog: false, transparent: true, depthWrite: false })); m.renderOrder = -2; scene.add(m); return m; };
    this.sun = disc(g => { for (const [r, c] of [[15, 'rgba(255,220,130,.16)'], [12, 'rgba(255,226,140,.3)'], [9, '#ffe69a'], [6, '#fffbe6']]) { g.fillStyle = c; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (Math.abs(x) + Math.abs(y) < r * 1.45 && Math.max(Math.abs(x), Math.abs(y)) <= r) { g.clearRect(16 + x, 16 + y, 1, 1); g.fillRect(16 + x, 16 + y, 1, 1); } } }); this.sun.scale.setScalar(52);
    this.moon = disc(g => { for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y < 66 && (x - 4) ** 2 + (y + 2) ** 2 > 42) { g.fillStyle = (x + y) % 3 ? '#e8ecff' : '#c6cdf2'; g.fillRect(16 + x, 16 + y, 1, 1); } }); this.moon.scale.setScalar(44);
    const p = []; for (let i = 0; i < 900; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(330); p.push(v.x, v.y, v.z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff', size: 1.7, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false })); this.stars.renderOrder = -3; scene.add(this.stars);
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(12, 3, 12), new THREE.MeshBasicMaterial({ fog: false }), 900); this.clouds.frustumCulled = false; this.clouds.renderOrder = 3; scene.add(this.clouds); this.key = '';
  }
  update(at, T, up, day, now) {
    this.sun.position.set(at.x + Math.cos(T) * 260, at.y + up * 260, at.z - 70); this.moon.position.set(at.x - Math.cos(T) * 260, at.y - up * 260, at.z + 70); this.stars.position.copy(at); this.stars.rotation.x = T; this.stars.material.opacity = Math.max(0, 1 - day * 1.6); this.stars.visible = day < .62;
    const drift = now / 1000 * 1.1, cx = Math.floor((at.x - drift) / 12), cz = Math.floor(at.z / 12), k = cx + ',' + cz; this.clouds.position.x = drift; this.clouds.material.color.setRGB(.16 + day * .84, .18 + day * .82, .3 + day * .7);
    if (k !== this.key) { this.key = k; const m = new THREE.Matrix4(); let n = 0; for (let a = -20; a <= 20; a++) for (let b = -20; b <= 20; b++) { const x = cx + a, z = cz + b; if (Math.hypot(a, b) < 20 && hash(88, x >> 2, 0, z >> 1) % 100 < 34 && hash(89, x, 0, z) % 100 < 86 && n < 900) this.clouds.setMatrixAt(n++, m.makeTranslation(x * 12, 136, z * 12)); } this.clouds.count = n; this.clouds.instanceMatrix.needsUpdate = true; }
  }
}
