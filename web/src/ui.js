// Inventory, crafting table and furnace. Items move freely on screen; the program settles every result.
import * as THREE from 'three';
import { NAMES, RECIPES, SMELT, FUEL, FOOD, GROUPS, KINDS, DEFENCE, match, needsTable, fits, maxStack, isTool, isArmor, piece } from './items.js';
import { icon, sprite, pip } from './art.js';
import { person, holdItem, dress, stride } from './fx.js';
import { play } from './sound.js';
const $ = id => document.getElementById(id), el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
export function paint(d, id, n) { // redraws only when something changed, so clicks are never lost
  const k = n ? id + ':' + n : ''; if (d.dataset.k === k) return; d.dataset.k = k; d.replaceChildren(); if (!n) return;
  const c = document.createElement('canvas'); c.width = c.height = 48; c.getContext('2d').drawImage(icon(id), 0, 0); d.append(c); if (n > 1) d.append(Object.assign(document.createElement('b'), { textContent: n }));
}
export function hearts(node, kind, v) { const h = Math.ceil(v / 5); if (kind === 'def' && !h) { node.dataset.h = 0; node.replaceChildren(); return; } if (node.dataset.h === String(h)) return; node.dataset.h = h; node.replaceChildren(...Array.from({ length: 10 }, (_, i) => { const c = document.createElement('canvas'); c.width = c.height = 7; c.getContext('2d').drawImage(pip(kind, Math.max(0, Math.min(2, h - i * 2))), 0, 0); return c; })); node.classList.toggle('low', kind === 'hp' && v <= 20); }

export class Screen {
  /** api: craft(recipe, times, grid), smelt(item, fuel, times), arrange(inv), closed(), who() */
  constructor(api) {
    Object.assign(this, { api, open: false, inv: [], armor: [0, 0, 0, 0], grid: [], cur: [0, 0], book: false, burn: 0, heat: 0, batch: 0 });
    const track = e => { this.touch = e.pointerType !== 'mouse'; $('cursor').style.transform = `translate(${e.clientX}px,${e.clientY}px)`; this.mx = e.clientX; this.my = e.clientY; const t = $('tip'); t.style.left = Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 16) + 'px'; t.style.top = Math.max(4, e.clientY - (this.touch ? 84 : 34)) + 'px';
      if (this.drag) { const s = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-at]'); if (s && this.can(s.dataset.at) && !this.drag.at.includes(s.dataset.at) && this.drag.at.length < this.cur[1]) this.drag.at.push(s.dataset.at); } }; addEventListener('pointermove', track); addEventListener('pointerdown', track, true);
    // On touch, a still finger works like the right button, and letting go over another slot puts the item there.
    addEventListener('pointerup', e => { clearTimeout(this.still); const from = this.lifted; this.lifted = null; if (from && this.open && this.cur[1]) { const s = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-at]')?.dataset.at; if (s && s !== from && s !== 'out') this.drag = { right: false, at: [s] }; } this.drop(); });
    addEventListener('pointercancel', () => { clearTimeout(this.still); this.lifted = null; this.drag = null; });
  }
  show(kind, inv, armor) {
    this.armor = [...armor];
    this.kind = kind; this.open = true; this.inv = inv.map(s => s[1] ? [...s] : [0, 0]); this.snap = JSON.stringify([this.inv, this.armor]); this.grid = Array.from({ length: kind === 'table' ? 9 : kind === 'furnace' ? 3 : 4 }, () => [0, 0]); this.cur = [0, 0]; this.burn = this.heat = this.batch = 0;
    const slot = (at, cls = '') => { const d = el('div', 'slot ' + cls); d.dataset.at = at; d.onpointerdown = e => { e.preventDefault(); if (e.pointerType === 'mouse') return this.press(at, e); if (!e.isPrimary) return; if (d.hasPointerCapture(e.pointerId)) d.releasePointerCapture(e.pointerId); this.finger(at, e); }; d.onpointerenter = () => { this.over = at; this.tip(); }; d.onpointerleave = () => { this.over = null; this.tip(); }; return d; };
    const grid = (n, from, count, pre = 'i') => { const g = el('div', 'grid'); g.style.setProperty('--n', n); for (let i = 0; i < count; i++) g.append(slot(pre + (from + i))); return g; };
    const top = el('div', 'top'), mid = el('div', 'mid'), arrow = el('div', 'arrow', el('i'));
    if (kind === 'furnace') mid.append(el('div', '', slot('g0'), el('div', 'flame', el('i')), slot('g1')), arrow, slot('g2', 'big'));
    else mid.append(grid(kind === 'table' ? 3 : 2, 0, this.grid.length, 'g'), arrow, slot('out', 'big'));
    const tab = el('button', 'tab'); { const c = document.createElement('canvas'); c.width = c.height = 16; c.getContext('2d').drawImage(sprite(17), 0, 0); tab.append(c); } tab.title = 'Recipes'; tab.onclick = () => { this.book = !this.book; play('click'); this.draw(); };
    if (kind === 'bag') { const d = document.createElement('canvas'); d.id = 'doll'; d.width = 224; d.height = 300; const w = el('div', 'wear'); for (let i = 0; i < 4; i++) w.append(slot('a' + i)); top.append(w, d); this.doll(d); } top.append(mid); if (kind !== 'furnace') top.append(tab);
    const belt = grid(9, 0, 9); belt.classList.add('belt');
    const shut = el('button', 'tab shut'); shut.ariaLabel = 'Close'; shut.onclick = () => this.api.close(); $('window').replaceChildren(shut, el('h3', '', { bag: 'Crafting', table: 'Crafting Table', furnace: 'Furnace' }[kind]), top, el('h3', '', 'Inventory'), grid(9, 9, 27), belt); $('screen').hidden = false; this.draw();
  }
  cell(at) { if (at[0] === 'a') { const id = this.armor[+at[1]]; return [id, id ? 1 : 0]; } return at[0] === 'i' ? this.inv[+at.slice(1)] : this.grid[+at.slice(1)]; }
  setCell(at, v) { v = v[1] > 0 ? v : [0, 0]; if (at[0] === 'a') this.armor[+at[1]] = v[0]; else if (at[0] === 'i') this.inv[+at.slice(1)] = v; else this.grid[+at.slice(1)] = v; }
  /** May this item go in that slot at all? */
  suits(at, id) { return at[0] !== 'a' || !id || (isArmor(id) && piece(id) === +at[1]); }
  can(at) { if (!this.suits(at, this.cur[0])) return false; if (at === 'out' || (this.kind === 'furnace' && at === 'g2')) return false; const s = this.cell(at); return !s[1] || (s[0] === this.cur[0] && s[1] < maxStack(s[0])); }
  full() { const m = this.kind === 'table' ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0, 1, 3, 4], g = Array(9).fill(0); if (this.kind !== 'furnace') this.grid.forEach((s, i) => g[m[i]] = s[1] ? s[0] : 0); return g; }
  finger(at, e) {
    clearTimeout(this.still); const was = this.cur[1], x = e.clientX, y = e.clientY;
    if (was && this.last === at && performance.now() - this.lastAt < 320 && !this.cell(at)[1]) { this.setCell(at, this.cur); this.cur = [0, 0]; this.last = null; this.send(at); play('slot'); return this.draw(); }
    this.press(at, e); if (!was && this.cur[1]) this.lifted = at;
    this.still = setTimeout(() => { if (!this.open || Math.hypot(this.mx - x, this.my - y) > 14) return;
      if (this.drag) { this.drag.right = true; this.drop(); } else if (this.lifted === at && at !== 'out' && at[0] !== 'a' && this.cur[1] > 1 && !this.cell(at)[1]) { const [id, n] = this.cur, keep = Math.floor(n / 2); this.cur = [id, n - keep]; this.setCell(at, [id, keep]); this.last = null; play('slot'); this.draw(); } }, 380);
  }
  press(at, e) {
    if (at === 'out') return this.take(e.shiftKey);
    const s = this.cell(at), right = e.button === 2;
    if (this.kind === 'furnace' && at === 'g2') { if (s[1] && (e.shiftKey ? this.stow(s) : this.pull(s))) play('pop'); return this.draw(); }
    if (e.shiftKey && s[1]) { this.send(at); play('slot'); return this.draw(); }
    if (this.cur[1]) { if (!right && this.last === at && performance.now() - this.lastAt < 300) { this.gather(); return this.draw(); } this.drag = { right, at: [at] }; return; }
    if (!s[1]) return; const n = right ? Math.ceil(s[1] / 2) : s[1]; this.cur = [s[0], n]; this.setCell(at, [s[0], s[1] - n]); this.last = at; this.lastAt = performance.now(); play('slot'); this.draw();
  }
  drop() {
    const d = this.drag; this.drag = null; if (!d || !this.open || !this.cur[1]) return; const at = d.at.filter(a => this.can(a)), [id] = this.cur; play('slot');
    if (d.at.length > 1 && at.length) { const each = d.right ? 1 : Math.max(1, Math.floor(this.cur[1] / at.length)); for (const a of at) { const s = this.cell(a), n = Math.min(each, this.cur[1], maxStack(id) - s[1]); this.setCell(a, [id, s[1] + n]); this.cur[1] -= n; } }
    else { const a = d.at[0], s = this.cell(a); if (this.can(a)) { const n = Math.min(d.right ? 1 : this.cur[1], maxStack(id) - s[1]); this.setCell(a, [id, s[1] + n]); this.cur[1] -= n; } else if (this.suits(a, this.cur[0])) { this.setCell(a, this.cur); this.cur = s; } }
    if (!this.cur[1]) this.cur = [0, 0]; this.draw();
  }
  gather() { const [id] = this.cur; for (const l of [this.grid, this.inv]) l.forEach((s, i) => { if (l === this.grid && this.kind === 'furnace') return; if (s[0] === id && s[1]) { const n = Math.min(s[1], maxStack(id) - this.cur[1]); this.cur[1] += n; l[i] = s[1] - n ? [id, s[1] - n] : [0, 0]; } }); this.last = null; play('slot'); }
  pull(s) { if (this.cur[1] && (this.cur[0] !== s[0] || this.cur[1] + s[1] > maxStack(s[0]))) return false; this.cur = [s[0], this.cur[1] + s[1]]; s[0] = s[1] = 0; return true; }
  /** Adds a stack to a range of inventory slots, merging first. Whatever does not fit stays in s. */
  stow(s, from = 0, to = 36) { const start = s[1]; for (const merge of [true, false]) for (let i = from; i < to && s[1]; i++) { const d = this.inv[i]; if (merge ? d[1] && d[0] === s[0] && d[1] < maxStack(s[0]) : !d[1]) { const n = Math.min(s[1], maxStack(s[0]) - d[1]); this.inv[i] = [s[0], d[1] + n]; s[1] -= n; } } return s[1] < start; }
  send(at) {
    const s = [...this.cell(at)];
    if (at[0] === 'g' || at[0] === 'a') this.stow(s); else if (this.kind === 'bag' && isArmor(s[0]) && !this.armor[piece(s[0])]) { this.armor[piece(s[0])] = s[0]; s[0] = s[1] = 0; } else if (this.kind === 'furnace' && (SMELT[s[0]] || FUEL[s[0]])) { const g = SMELT[s[0]] && !(FUEL[s[0]] && this.grid[0][1] && this.grid[0][0] !== s[0]) ? 0 : 1, d = this.grid[g]; if (!d[1] || d[0] === s[0]) { const n = Math.min(s[1], 64 - d[1]); this.grid[g] = [s[0], d[1] + n]; s[1] -= n; } }
    else { const i = +at.slice(1); this.stow(s, i < 9 ? 9 : 0, i < 9 ? 36 : 9); }
    this.setCell(at, s);
  }
  take(all) {
    const g = this.full(), r = match(g); if (r < 0) return; const { out, n } = RECIPES[r], used = this.grid.filter(s => s[1]); let times = 1;
    if (all) { times = Math.min(...used.map(s => s[1])); const room = this.inv.reduce((t, s) => t + (!s[1] ? maxStack(out) : s[0] === out ? maxStack(out) - s[1] : 0), 0); times = Math.min(times, Math.floor(room / n)); if (!times) return; this.stow([out, n * times]); }
    else { if (this.cur[1] && (this.cur[0] !== out || this.cur[1] + n > maxStack(out))) return; this.cur = [out, this.cur[1] + n]; }
    this.grid = this.grid.map(s => s[1] > times ? [s[0], s[1] - times] : [0, 0]); this.api.craft(r, times, g); play('craft'); this.draw();
  }
  /** Lays a recipe out in the grid from what the player is carrying. */
  fill(r) {
    this.grid.forEach((s, i) => { if (s[1]) { const c = [...s]; this.stow(c); this.grid[i] = c[1] ? c : [0, 0]; } });
    const w = this.kind === 'table' ? 3 : 2; r.cells.forEach((want, i) => { if (!want) return; const at = r.w ? Math.floor(i / r.w) * w + i % r.w : i, k = this.inv.findIndex(s => s[1] && fits(want, s[0])); if (k < 0) return; const s = this.inv[k]; this.grid[at] = [s[0], 1]; this.inv[k] = s[1] > 1 ? [s[0], s[1] - 1] : [0, 0]; }); play('slot'); this.draw();
  }
  has(r) { const pool = {}; for (const s of [...this.inv, ...this.grid]) if (s[1]) pool[s[0]] = (pool[s[0]] ?? 0) + s[1]; return r.cells.every(c => { if (!c) return true; const id = [c, ...(GROUPS[c] ?? [])].find(i => pool[i] > 0); if (id) pool[id]--; return !!id; }); }
  swapKey(n) { if (!this.over || this.over === 'out' || (this.kind === 'furnace' && this.over === 'g2')) return; const a = this.cell(this.over), b = this.inv[n]; if (!this.suits(this.over, b[0])) return; this.setCell(this.over, [...b]); this.inv[n] = [...a]; play('slot'); this.draw(); }
  tip() { const at = this.over, t = $('tip'); let s = null; if (at === 'out') { const r = match(this.full()); if (r >= 0) s = [RECIPES[r].out, 1]; } else if (at) s = this.cell(at); if (!s?.[1] || this.cur[1]) { t.hidden = true; return; } this.say(s[0]); }
  say(id, more) { const t = $('tip'), note = more ?? (isTool(id) ? (id - 80) % 4 === 2 ? `${18 + ((id - 80) >> 2) * 5} damage` : `Tier ${((id - 80) >> 2) + 1} ${KINDS[(id - 80) % 4].toLowerCase()}` : isArmor(id) ? `Stops ${DEFENCE[id - 100] * 4}% of damage` : FOOD[id] ? `Restores ${FOOD[id]} food and ${FOOD[id] >> 1} health` : FUEL[id] ? `Fuel for ${FUEL[id]}` : ''); t.replaceChildren(NAMES[id], ...(note ? [el('small', '', note)] : [])); t.hidden = false; }
  draw() {
    if (!this.open) return; for (const d of $('window').querySelectorAll('[data-at]')) { if (d.dataset.at === 'out') { const r = match(this.full()); paint(d, r < 0 ? 0 : RECIPES[r].out, r < 0 ? 0 : RECIPES[r].n); } else { const at = d.dataset.at, c = this.cell(at); paint(d, ...c); if (at[0] === 'a') { const h = d.querySelector('.hint'); d.classList.toggle('empty', !c[1]); if (!c[1] && !h) { const q = document.createElement('canvas'); q.className = 'hint'; q.width = q.height = 16; q.getContext('2d').filter = 'grayscale(1)'; q.getContext('2d').drawImage(sprite(104 + +at[1]), 0, 0); d.append(q); } } } }
    paint($('cursor'), ...this.cur); this.tip(); $('book').hidden = !this.book || this.kind === 'furnace'; if (!$('book').hidden) this.pages();
  }
  pages() {
    const b = $('book'); if (!b.firstChild) b.append(el('h3', '', 'Recipes'), el('div', 'list')); const list = b.lastChild, all = RECIPES.filter(r => this.kind === 'table' || !needsTable(r)); if (list.dataset.kind !== this.kind) { list.dataset.kind = this.kind; list.replaceChildren(...all.map(r => { const d = el('div', 'slot'); d.r = r; paint(d, r.out, r.n); d.onclick = () => { this.fill(r); if (this.touch) { d.onpointerenter(); clearTimeout(this.tipT); this.tipT = setTimeout(() => $('tip').hidden = true, 1800); } }; d.onpointerleave = () => $('tip').hidden = true; d.onpointerenter = () => { const c = {}; r.cells.forEach(i => { if (i) c[i] = (c[i] ?? 0) + 1; }); this.say(r.out, Object.entries(c).map(([i, n]) => `${n} ${{ 200: 'Planks', 201: 'Cobblestone' }[i] ?? NAMES[i]}`).join(', ')); }; return d; })); }
    for (const d of list.children) d.classList.toggle('no', !this.has(d.r));
  }
  /** Furnace clock: one item a second while there is fuel. */
  tick(dt) {
    if (!this.open) return; if (this.dollRun) this.dollRun(dt); if (this.kind !== 'furnace') return; const [i, f, o] = this.grid, out = i[1] ? SMELT[i[0]] : 0, ok = out && (!o[1] || (o[0] === out && o[1] < 64));
    if (this.batch && i[0] !== this.item) this.flush();
    if (ok && !this.burn && FUEL[f[0]] && f[1]) { this.fuel = f[0]; this.item = i[0]; this.burn = this.max = FUEL[f[0]]; this.setCell('g1', [f[0], f[1] - 1]); play('fuel'); this.draw(); }
    if (ok && this.burn) { this.heat += dt; if (this.heat >= 1) { this.heat = 0; this.burn--; this.batch++; this.setCell('g0', [i[0], i[1] - 1]); this.grid[2] = [out, o[1] + 1]; if (!this.burn || !this.grid[0][1]) this.flush(); this.draw(); } } else { this.heat = 0; if (this.batch) this.flush(); }
    $('window').querySelector('.arrow i').style.setProperty('--p', this.heat * 100 + '%'); $('window').querySelector('.flame i').style.setProperty('--p', this.burn ? (this.burn - this.heat) / this.max * 100 + '%' : '0%');
  }
  flush() { if (this.batch) this.api.smelt(this.item, this.fuel, this.batch); else if (this.burn) { const s = [this.fuel, 1]; this.stow(s); } this.batch = this.burn = 0; }
  hide() {
    if (!this.open) return; if (this.kind === 'furnace') this.flush(); for (const s of [this.cur, ...this.grid]) if (s[1]) this.stow(s);
    const outInv = this.inv.map(s => s[1] ? [...s] : [0, 0]), outArmor = [...this.armor];
    this.open = false; this.drag = null; this.over = null; this.cur = [0, 0]; $('screen').hidden = true; $('tip').hidden = true; paint($('cursor'), 0, 0); this.dollRun = null; this.api.arrange(outInv, outArmor, JSON.stringify([outInv, outArmor]) !== this.snap);
  }
  doll(c) {
    this.dg ??= (() => { const canvas = document.createElement('canvas'), gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); gl.setSize(224, 300, false); const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 224 / 300, .1, 20); cam.position.set(0, 1.15, -4.9); cam.lookAt(0, 1.02, 0); return { gl, scene, cam }; })();
    const g = this.dg; if (!g.body) { g.body = person(this.api.who().hue); g.scene.add(g.body); } const x = c.getContext('2d');
    this.dollRun = dt => { const r = c.getBoundingClientRect(), a = Math.atan(((this.mx ?? 0) - r.x - r.width / 2) / 130), b = Math.atan(((this.my ?? 0) - r.y - 40) / 130); g.body.rotation.y = -a * .6; g.body.userData.head.rotation.set(-b * .3, -a * .35, 0); holdItem(g.body, this.api.who().held); dress(g.body, this.armor); stride(g.body, 0, dt); g.gl.render(g.scene, g.cam); x.clearRect(0, 0, 224, 300); x.drawImage(g.gl.domElement, 0, 0); };
  }
}
