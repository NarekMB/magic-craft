import * as THREE from 'three';
import { Keypair } from '@solana/web3.js';
import { REGIONS, PROGRAM, Link, readPlayer, readHerd, PLAYER_LEN, CHUNK_LEN, HERD_LEN, PILE_LEN, CHAT_LEN, AREA } from './chain.js';
import { World } from './world.js';
import { NAMES, FOOD, DROPS, SMALL, PASS, GLOW, guard, isArmor, piece, isBlock, hardness } from './items.js';
import { Screen, paint, hearts } from './ui.js';
import { Hand, Particles, Drops, Cracks, Sky, itemMesh, creature, person, holdItem, dress, stride, shine } from './fx.js';
import { pingAll } from './ping.js';
import { watchOnline } from './online.js';
import { logo } from './logo.js';
import { drawMap } from './map.js';
import { watch, toggleFeed } from './feed.js';
import { chat } from './chat.js';
import { touch, controls, framed } from './touch.js';
import { store } from './store.js';
import { free, freeLook, fill, canFill } from './free.js';
import { wake, play, ambience, setVolume } from './sound.js';
const $ = id => document.getElementById(id), V3 = THREE.Vector3;
const canvas = $('view'), gl = new THREE.WebGLRenderer({ canvas, antialias: !touch.on }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(72, 1, .06, 700), hand = new Hand();
gl.setPixelRatio(Math.min(devicePixelRatio, touch.on ? 1.5 : 2)); scene.fog = new THREE.Fog(0, 45, 100); scene.background = new THREE.Color(); cam.rotation.order = 'YXZ';
const fit = () => { gl.setSize(innerWidth, innerHeight, false); hand.cam.fov = innerHeight > innerWidth ? 82 : 60; for (const c of [cam, hand.cam]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); } }; addEventListener('resize', fit); fit();
const zoom = () => { const w = innerWidth, h = innerHeight, tall = h > w || touch.on && w < 560 && h > w * .8; document.body.classList.toggle('tall', tall); document.body.classList.toggle('small', framed && !touch.on && (w < 700 || h < 480)); document.body.classList.toggle('box', touch.on && tall && h < 560); $('screen').style.zoom = !touch.on ? Math.min(1, w / 800, h / 560) : tall ? Math.min(1.4, w / 478, h / 760) : Math.min(1.4, w / 770, h / 498); $('hud').style.zoom = !touch.on ? framed ? Math.min(1, (w - 12) / 480, h / 420) : 1 : Math.max(.6, Math.min(1.2, (tall ? w - 12 : w - 2 * (170 + (parseFloat(getComputedStyle($('touch')).paddingLeft) || 0))) / 480)); document.body.style.setProperty('--hud', $('hud').style.zoom); }; addEventListener('resize', zoom); zoom();
const optKey = touch.on ? 'magiccraft-options-touch' : 'magiccraft-options', saved = JSON.parse(store.getItem(optKey) ?? '{}'), opt = { sound: 80, music: 35, mouse: 100, far: touch.on ? 5 : 7, chat: true, full: true, ...saved };
const sky = new Sky(scene), bits = new Particles(scene), drops = new Drops(scene), cracks = new Cracks(scene);
const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.003, 1.003, 1.003)), new THREE.LineBasicMaterial({ color: '#000', transparent: true, opacity: .5 })); box.visible = false; scene.add(box);

let world = new World(scene, 7341, 5), link, me, playing = false, paused = false, loading = 0;
const pos = new V3(8, 74, 8), vel = new V3(), keys = {}, others = new Map(), herds = new Map(), piles = new Map(), pearls = [], asked = new Map(), openingChunks = new Map(), stats = { ok: 0, fail: 0, last: '' };
let yaw = 0, pitch = -.15, held = 0, ground = false, peak = 0, aim = null, mining = null, down = false, using = 0, lastStep = 0, lastSent = '', lastPosSent = '', landing = true, sprint = false, dash = false, lastW = 0, walk = 0, bob = 0, stride0 = 0, wasWet = false, burnAt = 0, light = 1, lightAt = 0, roamAt = 0, digTick = 0, spin = 0, eye = 1.62, busy = 0, line = Promise.resolve(), kick = 0, spilled = -1, gatherAt = 0, warping = 0, stepsInFlight = 0, roamInFlight = false, worldHerdsFull = false, serverMe = null, serverAt = 0, lastActAt = 0, syncTimer = 0;

const toast = t => { $('toast').textContent = t; $('toast').style.opacity = 1; clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').style.opacity = 0, 1600); };
const refresh = async () => { const a = await link.conn.getAccountInfo(link.player).catch(() => null); if (a) onAccount(link.player, a.data); };
function reconcile(failed = false) {
  if (busy || ui.open) return;
  if (failed) {
    if (serverMe) { me.inv = serverMe.inv.map(s => [...s]); me.armor = [...serverMe.armor]; draw(); }
    refresh();
    return;
  }
  if (serverMe && serverAt >= lastActAt) {
    me.inv = serverMe.inv.map(s => [...s]); me.armor = [...serverMe.armor]; draw();
  } else {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { if (!busy && !ui.open) refresh(); }, 600);
  }
}
/** One action, one transaction. If the rollup rejects it, undo runs. */
async function act(ix, undo) {
  let ok = false; busy++; lastActAt = performance.now();
  try { await link.sendAndConfirm([ix].flat()); stats.ok++; ok = true; return true; }
  catch (e) { stats.fail++; stats.last = e.message; if (/6009/.test(e.message)) toast('This world is full, build where others have'); undo?.(); return false; }
  finally { if (!--busy) reconcile(!ok); }
}
/** Inventory work runs in order, coalescing rapid identical crafts and batching compatible ops into one tx. */
const pendingOps = []; let flushTimer = 0;
function flushQueue() {
  clearTimeout(flushTimer); flushTimer = 0;
  if (!pendingOps.length) return;
  const batch = [], seen = { smelt: false };
  while (pendingOps.length && batch.length < 6) {
    const next = pendingOps[0];
    if (batch.length && (next.solo || batch[0].solo || (next.kind === 'smelt' && seen.smelt))) break;
    if (next.kind === 'smelt') seen.smelt = true;
    batch.push(pendingOps.shift());
  }
  const label = batch.find(o => o.label)?.label;
  line = line.then(async () => {
    let ok = false;
    try {
      const ixs = batch.flatMap(o => [o.make()].flat());
      ok = await act(ixs);
      if (!ok && label) toast(label);
    } finally {
      busy -= batch.length;
      if (!busy) reconcile(!ok);
    }
  });
  if (pendingOps.length) flushQueue();
}
function queueOp(op, delay = 0) {
  busy++;
  const prev = pendingOps[pendingOps.length - 1];
  if (op.kind === 'craft' && prev?.kind === 'craft' && prev.key === op.key && prev.times + op.times <= 64) {
    prev.times += op.times; busy--;
  } else if (op.kind === 'arrange' && prev?.kind === 'arrange') {
    prev.make = op.make; busy--;
  } else pendingOps.push(op);
  if (delay) { clearTimeout(flushTimer); flushTimer = setTimeout(flushQueue, delay); } else flushQueue();
}
const queue = (make, label, solo = true) => queueOp({ kind: 'other', make, label, solo });
const table = () => ui.at ?? [Math.floor(pos.x), Math.max(0, Math.floor(pos.y)), Math.floor(pos.z)];
const ui = new Screen({
  craft: (r, n, grid) => { const at = ui.at, op = { kind: 'craft', key: `${r}:${grid.join()}:${at?.join() ?? ''}`, times: n, label: 'Crafting was rejected', make: () => link.craft(r, op.times, grid, at) }; queueOp(op, 80); },
  smelt: (i, f, n) => { const at = table(); queueOp({ kind: 'smelt', label: 'Smelting was rejected', make: () => link.smelt(i, f, n, at) }); },
  arrange: wear, close: () => closeUi(), who: () => ({ hue: hue(link.me.publicKey), held: me.inv[held][0] }),
});
function wear(inv, armor, changed = true) {
  const ref = serverMe ? [serverMe.inv, serverMe.armor] : [me.inv, me.armor];
  if (changed && JSON.stringify([inv, armor]) !== JSON.stringify(ref)) queueOp({ kind: 'arrange', label: 'Could not sort items', make: () => link.arrange(inv, armor) });
  else if (pendingOps.length) flushQueue();
  me.inv = inv; me.armor = armor; draw();
}
const hue = k => k.toBytes()[3] / 255;
function draw() {
  if (!me) return; hearts($('hp'), 'hp', me.hp); hearts($('food'), 'food', me.food); hearts($('guard'), 'def', guard(me.armor) * 5);
  if (!$('belt').firstChild) for (let i = 0; i < 9; i++) $('belt').append(Object.assign(document.createElement('div'), { className: 'slot', onpointerdown: () => { if (live()) hold(i); } })); if (!$('t-bag')) $('belt').append(Object.assign(document.createElement('button'), { id: 't-bag', className: 'slot', ariaLabel: 'Inventory', onclick: () => { if (live()) openUi('bag'); } }));
  [...$('belt').children].slice(0, 9).forEach((d, i) => { paint(d, ...me.inv[i]); d.classList.toggle('on', i === held); });
  if (me.hp > 0) spilled = -1; else if (spilled !== me.deaths && (me.inv.some(s => s[1]) || me.armor.some(Boolean))) { spilled = me.deaths; if (ui.open) ui.hide(); const n = me.deaths; queue(() => link.spill(n), 'Could not drop items'); }
  if ($('fallen').hidden !== me.hp > 0) { $('fallen').hidden = me.hp > 0; if (!me.hp) { play('die'); touch.reset?.(); if (ui.open) ui.hide(); paused = false; $('pause').hidden = true; closeHelp(false); $('moved').hidden = $('who').hidden = true; talk.close(); document.exitPointerLock?.(); } }
}
function hold(i) { held = i; draw(); const id = me.inv[i][0]; $('label').textContent = id ? NAMES[id] : ''; $('label').style.opacity = 1; clearTimeout(hold.t); hold.t = setTimeout(() => $('label').style.opacity = 0, 1400); }
const grab = () => { if (touch.on) return; const full = () => { free.refuse(); if (free.on && opt.full) fill(); }; if (free.refused) return full(); try { canvas.requestPointerLock()?.catch?.(full); } catch { full(); } };
const aimed = () => document.pointerLockElement === canvas || free.on;
function openUi(kind, at) { ui.at = at ?? null; touch.reset?.(); document.exitPointerLock?.(); down = false; ui.show(kind, me.inv, me.armor); play('click'); }
function closeUi() { ui.hide(); play('click'); grab(); }
let helpFrom = null, helpReturn = null;
const setHelpTab = mode => {
  document.querySelectorAll('#help .htab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === mode)));
  document.querySelectorAll('#help [data-pane]').forEach(p => p.hidden = p.dataset.pane !== mode);
};
function openHelp(from) { wake(); play('click'); helpFrom = from; helpReturn = document.activeElement; setHelpTab(touch.on ? 'touch' : 'keys'); if (from === 'pause') $('pause').hidden = true; $('feed').inert = true; $('help').hidden = false; if (from === 'game') { touch.reset?.(); down = false; document.exitPointerLock?.(); } $('help-close').focus(); }
// The ? icon shows until the guide has been read once. After that it lives in the pause menu.
const helpKey = 'magiccraft-help', askHelp = () => { if (live() && !$('ask').hidden) openHelp('game'); };
function closeMoved() { $('moved').hidden = true; play('click'); grab(); }
function closeHelp(restore = true) { if ($('help').hidden) return; if (restore) play('click'); $('help').hidden = true; $('feed').inert = false; const from = helpFrom, el = helpReturn; helpFrom = helpReturn = null; if (!restore) return; $('ask').hidden = true; store.setItem(helpKey, '1'); if (from === 'pause') { if (paused) $('pause').hidden = false; el?.focus?.(); } else { $('moved-text').textContent = touch.on ? 'How to play is now in the pause menu.' : 'How to play is now in the Esc menu.'; $('moved').hidden = false; $('moved-ok').focus(); } }
function pause(v) { paused = v; touch.reset?.(); if (!v) { closeHelp(false); $('who').hidden = true; } else count(); $('pause').hidden = !v; if (!v) grab(); }

// Everyone who moved or checked in within the last 20 seconds. Idle players check in every 12.
const present = () => { const now = performance.now(); return [...others.values()].filter(o => now - o.seen < 20000).map(o => ({ name: o.p.name, hue: hue(o.p.owner) })).sort((a, b) => a.name.localeCompare(b.name)); };
function count() {
  if (!playing) return; const all = [{ name: me.name, hue: hue(link.me.publicKey), me: true }, ...present()]; $('online').textContent = all.length; $('players').textContent = `Players: ${all.length}`; if ($('who').hidden) return; $('who-head').textContent = `Players: ${all.length}`;
  $('who-list').replaceChildren(...all.map(p => { const d = document.createElement('div'), i = document.createElement('i'); i.style.background = `hsl(${p.hue * 360},50%,42%)`; d.append(i, (p.name || 'Player') + (p.me ? ' (you)' : '')); return d; }));
}
setInterval(() => count(), 1000);
function who(v) { play('click'); $('who').hidden = !v; $('pause').hidden = v; count(); (v ? $('who-close') : $('players')).focus(); }
const talk = chat({
  say: text => link.sendAndConfirm(link.say(text)), ready: () => live(), on: () => opt.chat, toast, heard: () => play('pop'), me: () => link.me.publicKey.toBase58(),
  opened: () => { touch.reset?.(); down = false; using = 0; for (const k in keys) keys[k] = false; }, closed: () => {},
});

function onAccount(key, data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length === PLAYER_LEN) {
    const p = readPlayer(data), id = key.toBase58();
    if (key.equals(link.player)) {
      serverMe = { inv: p.inv.map(s => [...s]), armor: [...p.armor] }; serverAt = performance.now();
      clearTimeout(syncTimer); syncTimer = 0;
      if (me && p.hp < me.hp) { $('hurt').style.opacity = 1; kick = 1; setTimeout(() => $('hurt').style.opacity = 0, 160); play('hurt'); if (p.hp > 0) shove(); }
      const risen = me?.hp === 0 && p.hp > 0; if (me && (busy || ui.open)) { p.inv = me.inv; p.armor = me.armor; } me = p; if (risen) { place(p); play('rise'); } draw(); return;
    }
    let o = others.get(id); if (!o) { others.set(id, o = { mesh: person(hue(p.owner), p.name), key, to: new V3() }); o.mesh.visible = false; scene.add(o.mesh); }
    if (o.p && p.hp < o.p.hp) play('whack', 0, o.to.distanceTo(pos)); o.p = p; o.seen = o.fresh ? performance.now() : -1e6; o.fresh = true; o.to.set(...p.pos.map(q => q / 100)); if (o.mesh.position.distanceTo(o.to) > 12) o.mesh.position.copy(o.to); holdItem(o.mesh, p.inv[p.held]?.[0] ?? 0); dress(o.mesh, p.armor);
  } else if (data.length === CHAT_LEN) { const w = link.worldBytes; if (![0, 1, 2, 3, 4, 5, 6, 7].some(i => data[i] !== w[i])) talk.account(data); }
  else if (data.length === CHUNK_LEN) { const w = link.worldBytes; if ([0, 1, 2, 3].some(i => data[12 + i] !== w[i])) return; world.applyChunk(v.getInt32(0, true), v.getInt32(4, true), v.getInt32(8, true), data.slice(16)); }
  else if (data.length === PILE_LEN || data.length === 128) {
    const w = link.worldBytes, id = key.toBase58(); if ([0, 1, 2, 3, 4, 5, 6, 7].some(i => data[i] !== w[i])) return; const old = piles.get(id); if (old) { scene.remove(old.g); piles.delete(id); }
    const inv = Array.from({ length: (data.length - 56) / 2 }, (_, i) => [data[56 + i * 2], data[57 + i * 2]]).filter(s => s[1]); if (!inv.length) return; const g = new THREE.Group(), at = [8, 12, 16].map(o => v.getInt32(o, true) / 100);
    inv.slice(0, 16).forEach(([id], i) => { const m = itemMesh(id), a = i * 2.4, r = .25 + .17 * Math.sqrt(i); m.scale.setScalar(.27); m.position.set(Math.cos(a) * r, .25, Math.sin(a) * r); m.userData.off = i; g.add(m); }); g.position.set(...at); scene.add(g); piles.set(id, { g, key, at });
  } else if (data.length === HERD_LEN) {
    const w = link.worldBytes; if ([0, 1, 2, 3, 4, 5, 6, 7].some(i => data[8 + i] !== w[i])) return;
    const h = readHerd(data), k = h.cx + ',' + h.cz; let o = herds.get(k); if (!o) herds.set(k, o = { ...h, key, mobs: h.mobs.map(m => ({ m, mesh: null, hp: m.hp, flash: 0 })) }); o.seen = performance.now();
    h.mobs.forEach((m, i) => { const q = o.mobs[i], far = Math.hypot(m.pos[0] - pos.x, m.pos[2] - pos.z); if (m.hp < q.hp) { q.flash = 1; if (!q.mine) play('whack', 0, far); q.mine = false; if (!m.hp && q.mesh?.visible) poof(q); } if (m.bite !== q.m.bite && q.m.bite !== undefined && far < 3) q.lunge = 1; q.hp = m.hp; q.m = m; });
  }
}
const poof = q => { play('pop'); for (let i = 0; i < 18; i++) bits.add(q.mesh.position.x + (Math.random() - .5) * .8, q.mesh.position.y + Math.random() * 1.2, q.mesh.position.z + (Math.random() - .5) * .8, (Math.random() - .5), Math.random() * 1.2, (Math.random() - .5), q.m.kind === 3 ? [.5, .4, .8] : [.9, .9, .9], .1, .7, -1); };
const place = p => { pos.set(...p.pos.map(v => v / 100)); vel.set(0, 0, 0); peak = -999; landing = true; };

async function enter(region, btn) {
  wake(); play('click'); closeHelp(false); if (framed) grab(); else if (touch.on) document.documentElement.requestFullscreen?.()?.catch?.(() => {}); document.querySelectorAll('#regions button').forEach(b => b.disabled = true); const label = btn.firstChild; label.textContent = '…';
  const name = $('name').value.trim(); store.setItem('magiccraft-name', name);
  const old = store.getItem('magiccraft-key') ?? store.getItem('runeholt-key'), kp = old ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(old))) : Keypair.generate(); store.setItem('magiccraft-key', JSON.stringify([...kp.secretKey]));
  try {
    openingChunks.clear(); worldHerdsFull = false; serverMe = null; serverAt = 0; lastStep = 0; lastSent = ''; lastPosSent = '';
    link = new Link(region, kp); watch(link); const [w] = await Promise.all([link.conn.getAccountInfo(link.world), link.blockhash().catch(() => null)]); if (!w) throw new Error('This world is offline');
    const seed = new DataView(w.data.buffer, w.data.byteOffset).getUint32(40, true); world.dispose(); world = new World(scene, seed, opt.far);
    talk.reset(); for (const size of [PLAYER_LEN, CHUNK_LEN, HERD_LEN, PILE_LEN, CHAT_LEN, 128]) link.conn.onProgramAccountChange(PROGRAM, a => onAccount(a.accountId, a.accountInfo.data), { commitment: 'processed', filters: [{ dataSize: size }] });
    await link.sendAndConfirm(link.join(name));
    const slot = await link.conn.getSlot().catch(() => 0);
    await Promise.all([PLAYER_LEN, CHUNK_LEN, HERD_LEN, PILE_LEN, CHAT_LEN, 128].map(async size => (await link.conn.getProgramAccounts(PROGRAM, { filters: [{ dataSize: size }] }).catch(() => [])).forEach(a => { if (!a.pubkey.equals(link.player)) onAccount(a.pubkey, a.account.data); })));
    // Players already here count at once, without waiting for their next move. About 100 slots a second.
    if (slot) for (const o of others.values()) if (o.seen < 0) o.seen = performance.now() - Math.max(0, slot - o.p.slot) * 10;
    onAccount(link.player, (await link.conn.getAccountInfo(link.player)).data); place(me); cam.position.set(pos.x, pos.y, pos.z); loading = 1;
    $('title').hidden = true; $('load').hidden = false; grab();
  } catch (e) { console.error(e); document.exitPointerLock?.(); toast(e.message); label.textContent = region.name; document.querySelectorAll('#regions button').forEach(b => b.disabled = false); }
}
logo($('logo'), () => !$('title').hidden);
const doors = REGIONS.map(r => {
  const b = document.createElement('button'), n = document.createElement('span'), p = document.createElement('small'), c = document.createElement('i'); c.className = 'folk'; c.hidden = true; n.textContent = r.name; p.textContent = 'ping …'; b.append(n, p, c); b.onclick = () => enter(r, b); $('regions').append(b);
  return { url: r.url, count: v => { c.hidden = false; c.textContent = v; c.ariaLabel = v + ' online'; c.classList.toggle('none', !v); }, show: v => { p.textContent = v === null ? 'offline' : v + ' ms'; b.dataset.ping = v === null ? 'none' : v < 150 ? 'good' : v < 300 ? 'fair' : 'slow'; }, best: on => b.classList.toggle('best', on) };
});
pingAll(doors, () => !$('title').hidden); watchOnline(doors, () => !$('title').hidden);
$('name').value = store.getItem('magiccraft-name') ?? store.getItem('runeholt-name') ?? ''; $('rise').onclick = () => { grab(); flushQueue(); line.then(() => { const ixs = []; if (me.inv.some(s => s[1]) || me.armor.some(Boolean)) ixs.push(link.spill(me.deaths)); ixs.push(link.respawn()); queue(() => ixs, 'Could not respawn, try again'); }); }; $('resume').onclick = () => pause(false); $('leave').onclick = () => location.reload(); $('players').onclick = () => who(true); $('who-close').onclick = () => who(false); $('who').onclick = e => { if (e.target === $('who')) who(false); };
$('ask').onclick = askHelp; $('moved-ok').onclick = closeMoved; $('help-pause').onclick = () => openHelp('pause'); $('help-close').onclick = () => closeHelp(); $('help').onclick = e => { if (e.target === $('help')) closeHelp(); };
document.querySelectorAll('#help .htab').forEach(b => b.onclick = () => { play('click'); setHelpTab(b.dataset.tab); });
const apply = () => { $('o-full').textContent = 'Full screen: ' + (opt.full ? 'On' : 'Off'); $('o-chat').textContent = 'Chat: ' + (opt.chat ? 'On' : 'Off'); document.body.classList.toggle('mute', !opt.chat); setVolume('sound', opt.sound / 100); setVolume('music', opt.music / 100); if (world.radius !== opt.far && playing) world.setRadius(opt.far); store.setItem(optKey, JSON.stringify(opt)); };
for (const k of ['sound', 'music', 'mouse', 'far']) { const i = $('o-' + k); i.value = opt[k]; i.oninput = () => { opt[k] = +i.value; apply(); }; } apply(); $('o-full').hidden = !canFill; document.body.classList.toggle('fills', canFill);
$('o-full').onclick = () => { opt.full = !opt.full; play('click'); apply(); if (!opt.full && document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
$('o-chat').onclick = () => { opt.chat = !opt.chat; play('click'); apply(); };

const live = () => playing && !ui.open && !paused && !talk.open && $('help').hidden && $('moved').hidden && me.hp > 0;
canvas.addEventListener('mousedown', () => { if (live() && document.pointerLockElement !== canvas) grab(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { down = false; using = 0; for (const k in keys) keys[k] = false; if (talk.open) return talk.close(); if (live() && !document.hidden) pause(true); } });
// Escape leaves full screen before the game hears it, so that also opens the menu.
let shrunk = -1e9; document.addEventListener('fullscreenchange', () => { if (!free.on || document.fullscreenElement) return; shrunk = performance.now(); down = false; using = 0; if (opt.full && live()) pause(true); });
addEventListener('mousemove', e => { if (document.pointerLockElement !== canvas || talk.open) return; const s = .0022 * opt.mouse / 100; yaw -= e.movementX * s; pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * s)); });
addEventListener('keydown', e => {
  if (!$('help').hidden) { if (e.code === 'Escape' && !e.repeat) closeHelp(); return; }
  if (!$('who').hidden) { if (e.code === 'Escape' && !e.repeat) who(false); return; }
  if (!$('moved').hidden) { if (e.code === 'Escape' && !e.repeat) closeMoved(); return; }
  if (!playing || e.target.tagName === 'INPUT') return; if (['Space', 'Tab'].includes(e.code) || (e.ctrlKey && !e.metaKey)) e.preventDefault(); const n = /^Digit[1-9]$/.test(e.code) ? +e.code[5] - 1 : -1;
  if (e.code === 'Tab') { if (!e.repeat) { toggleFeed(); play('click'); } return; }
  if (ui.open) { if (['KeyE', 'Escape'].includes(e.code) && !e.repeat) closeUi(); else if (n >= 0) ui.swapKey(n); return; }
  if (e.code === 'Escape' && (touch.on || free.on) && performance.now() - shrunk > 400 && !e.repeat && me.hp > 0) { if (paused) pause(false); else if (live()) pause(true); return; }
  if (!live()) return; if (e.code === 'KeyE' && !e.repeat) return openUi('bag'); if (e.code === 'KeyH' && !e.repeat) return askHelp(); if (['KeyT', 'Enter'].includes(e.code) && !e.repeat && !e.metaKey && !e.ctrlKey) { e.preventDefault(); return talk.show(); } if (n >= 0) hold(n);
  if (free.on && e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'KeyW' && !e.repeat) { if (performance.now() - lastW < 280) dash = true; lastW = performance.now(); } keys[e.code] = true;
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyW') dash = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; down = false; using = 0; });
addEventListener('wheel', e => { if (live() && (!framed || document.hasFocus()) && Math.abs(e.deltaY) > 2 && performance.now() - (hold.w ?? 0) > 45) { hold.w = performance.now(); hold((held + Math.sign(e.deltaY) + 9) % 9); } if (framed && live() && document.hasFocus()) e.preventDefault(); }, { passive: !framed }); addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mouseup', e => { if (e.button === 0) down = false; if (e.button === 2) using = 0; });
addEventListener('mousedown', e => { if (!aimed() || !live() || free.on && e.target !== canvas) return; if (e.button === 0) { down = true; punch(); } if (e.button === 2) { using = performance.now() + 260; use(); } });

const look = () => { const p = touch.on && touch.point; if (!p) return new V3(0, 0, -1).applyEuler(cam.rotation); cam.updateMatrixWorld(); return new V3(p.x / innerWidth * 2 - 1, 1 - p.y / innerHeight * 2, .5).unproject(cam).sub(cam.position).normalize(); };
controls({ keys, live, dash: v => dash = v, release: () => { down = false; using = 0; }, turn: (x, y) => { const s = .0055 * opt.mouse / 100; yaw -= x * s; pitch = Math.max(-1.55, Math.min(1.55, pitch - y * s)); },
  tap: () => { aim = ray(); if (target()) punch(); else { hand.swing = 0; use(); } }, hold: () => { aim = ray(); down = true; punch(); }, pause: () => { if (live()) { play('click'); pause(true); } }, feed: () => { toggleFeed(); play('click'); }, chat: () => talk.show() }, canvas);
addEventListener('pointerup', () => { if (playing && touch.on) wake(); });
function target() {
  const d = look(), e = cam.position, wall = aim ? new V3(...aim.at.map(v => v + .5)).distanceTo(e) + .3 : 9; let best = null, near = Math.min(4.5, wall);
  const test = (at, h, r, hit) => { for (const y of [h * .3, h * .75]) { const v = new V3(at.x, at.y + y, at.z).sub(e), t = v.dot(d); if (t > 0 && t < near && v.addScaledVector(d, -t).length() < r) { near = t; best = hit; } } };
  for (const o of others.values()) if (o.mesh.visible) test(o.mesh.position, 1.8, .55, { player: o });
  for (const h of herds.values()) h.mobs.forEach((q, i) => { if (q.mesh?.visible && q.m.hp) test(q.mesh.position, q.m.kind === 3 ? 2.2 : 1.3, .7, { h, q, i }); }); return best;
}
function punch() {
  hand.swing = 0; const t = target(); if (!t) { if (!aim) play('swing'); return; } down = false; play('whack');
  if (t.player) act([...maybeStepIx(), link.strike(t.player.key)]); else { t.q.flash = 1; t.q.mine = true; act([...maybeStepIx(), link.herd('hunt', t.h.cx, t.h.cz, Uint8Array.of(t.i))]); }
}
const curSig = () => { const posHeld = [pos.x.toFixed(1), pos.y.toFixed(1), pos.z.toFixed(1), held].join(); return { posHeld, full: posHeld + ',' + yaw.toFixed(1) }; };
const recordStep = (now = performance.now()) => { const s = curSig(); lastStep = now; lastSent = s.full; lastPosSent = s.posHeld; };
const stepIx = () => link.step([pos.x, pos.y, pos.z].map(v => Math.round(v * 100)), Math.round(yaw * 1000) % 6283, Math.round(pitch * 1000), held);
function maybeStepIx(force = false) {
  const cx = Math.round(pos.x * 100), cy = Math.round(pos.y * 100), cz = Math.round(pos.z * 100);
  if (!force && me && me.held === held && Math.abs(me.pos[0] - cx) <= 10 && Math.abs(me.pos[1] - cy) <= 10 && Math.abs(me.pos[2] - cz) <= 10) return [];
  recordStep(); return [stepIx()];
}
async function actEdit(kind, x, y, z, undo) {
  const ck = (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4), wait = openingChunks.get(ck);
  if (wait) { busy++; try { await wait; } finally { busy--; } }
  const needOpen = !world.hasChunk(x, y, z);
  const ixs = [...maybeStepIx(), ...(needOpen ? [link.openChunk(x >> 4, y >> 4, z >> 4)] : []), link[kind](x, y, z)];
  const p = act(ixs, undo).then(ok => { if (ok && needOpen) world.markChunk(x, y, z); return ok; });
  if (needOpen) {
    const done = p.finally(() => { if (openingChunks.get(ck) === done) openingChunks.delete(ck); });
    openingChunks.set(ck, done);
  }
  return p;
}
function use() {
  const s = me.inv[held], sneak = keys.ShiftLeft; if (aim && !sneak) { if (aim.b === 17) return openUi('table', aim.at); if (aim.b === 18) return openUi('furnace', aim.at); }
  if (FOOD[s[0]] && s[1]) { if (me.food >= 100) return toast('You are full'); hand.swing = 0; play('eat'); const col = [.75, .5, .3], d = look(); for (let i = 0; i < 8; i++) bits.add(cam.position.x + d.x * .5, cam.position.y - .2, cam.position.z + d.z * .5, d.x + Math.random() - .5, 1, d.z + Math.random() - .5, col, .05, .5); me.food = Math.min(100, me.food + FOOD[s[0]]); if (!--s[1]) s[0] = 0; draw(); act([...maybeStepIx(), link.act('eat')]); return; }
  if (isArmor(s[0])) { const inv = me.inv.map(q => [...q]), armor = [...me.armor], i = piece(s[0]), old = armor[i]; armor[i] = s[0]; inv[held] = old ? [old, 1] : [0, 0]; hand.swing = 0; play('click'); wear(inv, armor); return; }
  if (s[0] === 78 && s[1]) { if (warping) return; warping = 1; hand.swing = 0; play('throw'); const d = look(), m = itemMesh(78); m.scale.setScalar(.25); m.position.copy(cam.position).addScaledVector(d, .4); scene.add(m); pearls.push({ m, v: d.multiplyScalar(24).add(new V3(0, 2, 0)), t: 0 }); using = 0; return; }
  if (!aim || !isBlock(s[0]) || !s[1]) return; const id = s[0], [x, y, z] = aim.b === 28 ? aim.at : aim.next, old = world.get(x, y, z);
  if ((old && ![9, 28, 40].includes(old)) || y < 1 || y > 126 || (!SMALL.has(id) && x + 1 > pos.x - .3 && x < pos.x + .3 && z + 1 > pos.z - .3 && z < pos.z + .3 && y + 1 > pos.y && y < pos.y + 1.8) || (SMALL.has(id) && !world.solidAt(x, y - 1, z))) return;
  hand.swing = 0; play('place', id); world.set(x, y, z, id); if (--s[1] === 0) s[0] = 0; draw(); actEdit('place', x, y, z, () => world.set(x, y, z, old));
}
function ray() {
  const d = look(), o = cam.position, p = [o.x, o.y, o.z].map(Math.floor), D = [d.x, d.y, d.z], O = [o.x, o.y, o.z], s = D.map(Math.sign), dt = D.map(v => Math.abs(1 / v)), t = D.map((v, i) => v ? ((v > 0 ? p[i] + 1 - O[i] : O[i] - p[i]) * dt[i]) : Infinity); let last = [...p];
  for (let n = 0; n < 24; n++) { const b = world.get(...p); if (b && b !== 9 && b !== 40) return { at: [...p], next: last, b }; last = [...p]; const i = t[0] < t[1] ? (t[0] < t[2] ? 0 : 2) : t[1] < t[2] ? 1 : 2; if (t[i] > 5) return null; p[i] += s[i]; t[i] += dt[i]; } return null;
}
const hits = (x, y, z) => { for (let a = Math.floor(x - .3); a <= Math.floor(x + .3); a++) for (let c = Math.floor(z - .3); c <= Math.floor(z + .3); c++) for (let b = Math.floor(y); b <= Math.floor(y + 1.78); b++) if (world.solidAt(a, b, c)) return true; return false; };
const below = () => world.get(Math.floor(pos.x), Math.floor(pos.y - .1), Math.floor(pos.z)) || world.get(Math.round(pos.x - .5 + Math.sign(vel.x) * .3), Math.floor(pos.y - .1), Math.floor(pos.z));
const harm = n => { harm.at = performance.now(); act(link.act('hurt', n)); };
/** Punched: a small shove away from whoever is close and facing you. Falls and lava do not count. */
function shove() {
  if (performance.now() - (harm.at ?? -1e9) < 1500) return; let from = null, near = 5;
  for (const o of others.values()) { const x = pos.x - o.to.x, z = pos.z - o.to.z, d = Math.hypot(x, z), a = o.p.yaw / 1000; if (o.mesh.visible && d < near && Math.abs(o.to.y - pos.y) < 3.5 && (d < .6 || (-Math.sin(a) * x - Math.cos(a) * z) / d > .5)) { near = d; from = d < .05 ? [-Math.sin(a), -Math.cos(a)] : [x / d, z / d]; } }
  if (from) { vel.x = from[0] * 5; vel.z = from[1] * 5; if (ground) vel.y = 3.6; ground = false; }
}
function move(dt) {
  if (!world.ready(Math.floor(pos.x), Math.floor(pos.z))) return;
  const live0 = live(), mid = world.get(Math.floor(pos.x), Math.floor(pos.y + .5), Math.floor(pos.z)), wet = mid === 9 || mid === 40, sneak = live0 && keys.ShiftLeft && !wet, f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), n = live0 ? Math.hypot(f, r) : 0; if (f <= 0) dash = false; sprint = (dash || keys.ControlLeft || keys.ControlRight) && f > 0 && me.food > 10 && !sneak;
  const sp = (sneak ? 1.5 : sprint ? 6 : 4.4) * (mid === 40 ? .35 : wet ? .55 : 1), k = Math.min(1, dt * (ground ? 13 : 4));
  const tx = n ? (-Math.sin(yaw) * f + Math.cos(yaw) * r) / n * sp : 0, tz = n ? (-Math.cos(yaw) * f - Math.sin(yaw) * r) / n * sp : 0; vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k;
  if (wet && !wasWet && vel.y < -4) { play('splash'); for (let i = 0; i < 30; i++) bits.add(pos.x + (Math.random() - .5), pos.y + .8, pos.z + (Math.random() - .5), (Math.random() - .5) * 3, 2 + Math.random() * 3, (Math.random() - .5) * 3, [.55, .75, .95], .07, .7); } wasWet = wet;
  vel.y -= (wet ? 8 : 28) * dt; if (wet) { vel.y = Math.max(vel.y, -3); if (live0 && keys.Space) vel.y = 3.6; peak = pos.y; } else if (live0 && keys.Space && ground) vel.y = 8.5; vel.y = Math.max(vel.y, -38);
  const ox = pos.x, oz = pos.z; for (const a of ['x', 'z']) { const q = pos.clone(); q[a] += vel[a] * dt; if (hits(q.x, q.y, q.z) || (sneak && ground && !hits(q.x, q.y - .6, q.z))) { if (touch.on && n && ground && !wet && !sneak && !hits(q.x, pos.y + 1.02, q.z) && !hits(pos.x, pos.y + 1.02, pos.z)) vel.y = 8.5; vel[a] = 0; if (a === 'z' || !vel.x) if (Math.hypot(vel.x, vel.z) < 1) dash = false; } else pos[a] = q[a]; }
  // Climbing out: holding Space against a bank gives just enough push to clear it.
  if (wet && live0 && keys.Space && n) { const ax = pos.x + Math.sign(Math.abs(tx) > .5 ? tx : 0) * .15, az = pos.z + Math.sign(Math.abs(tz) > .5 ? tz : 0) * .15, over = world.get(Math.floor(pos.x), Math.floor(pos.y + 1.5), Math.floor(pos.z)); if (over !== 9 && over !== 40 && hits(ax, pos.y, az)) for (let top = Math.floor(pos.y) + 1; top <= pos.y + 1.7; top++) if (!hits(ax, top + .01, az) && !hits(pos.x, top + .01, pos.z)) { vel.y = Math.max(vel.y, Math.sqrt(56 * (top - pos.y + .25))); break; } }
  const y = pos.y + vel.y * dt, was = ground; ground = false; if (hits(pos.x, y, pos.z)) { if (vel.y < 0) { pos.y = Math.floor(y) + 1.0001; ground = true; const fall = landing ? 0 : peak - pos.y; landing = false; if (!was && fall > .8) { play(fall > 3 ? 'land' : 'step', below()); bits.dust(pos.x, pos.y, pos.z, below() || 2, Math.min(24, Math.round(fall * 4))); bob = Math.min(1, fall / 4) + 1; } if (fall > 3.5) harm(Uint8Array.of(Math.min(100, Math.round((fall - 3) * 6)))); peak = pos.y; } vel.y = 0; } else { pos.y = y; peak = Math.max(peak, pos.y); }
  const went = Math.hypot(pos.x - ox, pos.z - oz); if (ground) { walk += went * 2.05; if (Math.floor(walk / Math.PI) !== stride0) { stride0 = Math.floor(walk / Math.PI); const b = below(); if (b && !sneak) play('step', b); if (sprint && b) bits.dust(pos.x, pos.y, pos.z, b, 5); } } else if (wet && went > .01 && Math.random() < dt * 1.6) play('swim');
  spin += ((ground ? Math.min(1, went / Math.max(dt, .001) / 4.4) : 0) - spin) * Math.min(1, dt * 9); eye += ((sneak ? 1.36 : 1.62) - eye) * Math.min(1, dt * 14);
  if (mid === 40 && performance.now() > burnAt) { burnAt = performance.now() + 500; harm(Uint8Array.of(14)); }
}
function dig(dt) {
  if (!down || !aim || aim.b === 10 || !live()) { mining = null; cracks.show(null, 0); return; }
  const k = aim.at.join(); if (mining?.k !== k) { mining = { k, t: 0 }; digTick = 0; } const [h, kind, need0] = hardness(aim.b), tool = me.inv[held][0], tier = tool >= 80 && (tool - 80) % 4 === kind ? ((tool - 80) >> 2) + 1 : 0, need = h / 100 / (1 + 2 * tier);
  mining.t += dt; hand.hit(); cracks.show(aim.at, mining.t / need); if ((digTick -= dt) <= 0) { digTick = .23; play('dig', aim.b); bits.chip(aim.at, aim.next, aim.b); }
  if (mining.t < need) return; mining = null; cracks.show(null, 0); const [x, y, z] = aim.at, old = aim.b, got = tier >= need0 ? DROPS[old] ?? old : 0; world.set(x, y, z, 0); play('smash', old); bits.burst(x, y, z, old, SMALL.has(old) ? 12 : 34); if (got) drops.add(got, x, y, z);
  actEdit('mine', x, y, z, () => world.set(x, y, z, old));
}
/** Pearls fly here and land here; the program checks the distance and spends the pearl. */
function fly(dt) {
  for (const p of [...pearls]) {
    p.t += dt; p.v.y -= 22 * dt; const at = p.m.position; let hit = false; for (let i = 0; i < 4 && !hit; i++) { const q = at.clone().addScaledVector(p.v, dt / 4); if (world.solidAt(...q.toArray().map(Math.floor))) hit = true; else at.copy(q); }
    p.m.rotation.y += dt * 9; bits.add(at.x, at.y, at.z, 0, .2, 0, [.55, .35, 1], .06, .5, 0); if (!hit && p.t < 5 && at.y > 1) continue;
    scene.remove(p.m); pearls.splice(pearls.indexOf(p), 1); let y = Math.floor(at.y); while (y < 126 && hits(at.x, y, at.z)) y++; const to = new V3(at.x, y + .01, at.z), from = pos.clone();
    if (!hit || to.distanceTo(pos) > 46 || y - at.y > 4 || me.hp <= 0) { warping = 0; toast('The pearl was too far'); continue; }
    const back = [...maybeStepIx(), link.leap(to.toArray().map(v => Math.round(v * 100)))]; pos.copy(to); vel.set(0, 0, 0); peak = pos.y; play('warp'); for (let i = 0; i < 40; i++) bits.add(pos.x + (Math.random() - .5), pos.y + Math.random() * 1.8, pos.z + (Math.random() - .5), (Math.random() - .5) * 2, Math.random(), (Math.random() - .5) * 2, [.55, .35, 1], .08, .8, 0);
    warping = 2; act(back, () => { pos.copy(from); vel.set(0, 0, 0); peak = pos.y; toast('The pearl fizzled'); }).then(() => warping = 0);
  }
}
/** Spins items on the ground and collects a pile when you walk over it. */
function loot(dt, now) {
  for (const p of piles.values()) { const d = Math.hypot(p.at[0] - pos.x, p.at[2] - pos.z); p.g.visible = d < 60; if (!p.g.visible) continue; if (now > (p.lit ?? 0)) { p.lit = now + 500; shine(p.g, world.lightAt(p.at[0], p.at[1] + 1, p.at[2])); } let y = Math.floor(p.at[1] + .5); while (y > p.at[1] - 40 && y > 1 && !world.solidAt(Math.floor(p.at[0]), y - 1, Math.floor(p.at[2]))) y--; p.g.position.y = d < 2.5 ? Math.max(y, p.at[1] - 2) : y; for (const m of p.g.children) { m.rotation.y = now / 700 + m.userData.off; m.position.y = .24 + Math.sin(now / 420 + m.userData.off) * .05; }
    if (d < 1.7 && Math.abs(p.at[1] - pos.y) < 2.4 && live() && now > gatherAt) { gatherAt = now + 1200; play('pop'); const id = p.key.toBase58(); queue(() => [...maybeStepIx(), link.pile('gather', p.key)]); line.then(async () => { const a = await link.conn.getAccountInfo(p.key).catch(() => 0); if (a === null || a?.data?.length === 0) { scene.remove(p.g); piles.delete(id); } }); } }
}
/** Coordinates movement heartbeats, creature roaming, and batched herd creation without overlapping sends. */
function syncTick(now) {
  if (me.hp <= 0 || warping === 2 || document.hidden) return;
  const go = [];
  if (live() && now >= roamAt && !roamInFlight) {
    const cx = Math.floor(pos.x / AREA), cz = Math.floor(pos.z / AREA), sx = pos.x / AREA - cx > .5 ? 1 : -1, sz = pos.z / AREA - cz > .5 ? 1 : -1;
    const nearCoords = [[cx, cz], [cx + sx, cz], [cx, cz + sz], [cx + sx, cz + sz]], opens = [];
    let active = false;
    for (const [x, z] of nearCoords) {
      const h = herds.get(x + ',' + z);
      if (h?.mobs.some(q => q.m.hp && (q.flash > 0 || (q.m.kind === 3 && Math.hypot(q.m.pos[0] - pos.x, q.m.pos[2] - pos.z) < 22)))) { active = true; break; }
    }
    const interval = active ? 300 : 500, stale = active ? 240 : 420;
    roamAt = now + interval;
    for (const [x, z] of nearCoords) {
      const k = x + ',' + z, h = herds.get(k);
      if (h) { if (now - h.seen > stale) go.push(link.herd('roam', x, z)); }
      else if (!worldHerdsFull && now - (asked.get(k) ?? -1e9) > 6000) { asked.set(k, now); opens.push([x, z]); }
    }
    if (opens.length) {
      const openIxs = [...maybeStepIx(), ...opens.map(([x, z]) => link.openHerd(x, z))];
      link.sendAndConfirm(openIxs).catch(e => { if (/6009/.test(e.message)) worldHerdsFull = true; });
    }
  }
  const { full, posHeld } = curSig();
  let nearOther = false; for (const o of others.values()) if (o.mesh.visible) { nearOther = true; break; }
  const period = full === lastSent ? 12000 : (posHeld === lastPosSent && !nearOther ? 500 : 100);
  const stepDue = now - lastStep > period;
  if (go.length) {
    const withStep = stepDue || full !== lastSent;
    const ixs = withStep ? [stepIx(), ...go] : go;
    if (withStep) { lastStep = now; lastSent = full; lastPosSent = posHeld; }
    roamInFlight = true;
    link.send(...ixs).catch(() => {}).finally(() => { roamInFlight = false; });
  } else if (stepDue && stepsInFlight < 6) { // a few may overlap, or movement slows to one update per round trip
    lastStep = now; lastSent = full; lastPosSent = posHeld;
    stepsInFlight++;
    link.send(stepIx()).catch(() => {}).finally(() => { stepsInFlight--; });
  }
}
function animals(dt, now, day) {
  for (const h of herds.values()) for (const q of h.mobs) {
    const [x, y, z] = q.m.pos, dist = Math.hypot(x - pos.x, z - pos.z), near = q.m.hp && y > 0 && dist < Math.min(70, world.radius * 16 - 8) && world.ready(Math.floor(x), Math.floor(z)); if (!near) { if (q.mesh) q.mesh.visible = false; continue; }
    if (!q.mesh || q.mesh.userData.kind !== q.m.kind) { q.mesh = creature(q.m.kind); q.mesh.position.set(x, y, z); scene.add(q.mesh); } const o = q.mesh, p = o.position; if (!o.visible) { p.set(x, y, z); o.visible = true; } if (Math.hypot(p.x - x, p.z - z) > 8) p.set(x, y, z);
    const ax = p.x, az = p.z, k = Math.min(1, dt * 5); p.x += (x - p.x) * k; p.z += (z - p.z) * k; let g = Math.floor(y) + 2; const gx = Math.floor(p.x), gz = Math.floor(p.z); while (g > y - 12 && !world.solidAt(gx, g - 1, gz)) g--; p.y += (g - p.y) * Math.min(1, dt * 11);
    let turn = q.m.yaw; if (q.m.kind === 3 && dist < 16) turn = Math.atan2(p.x - pos.x, p.z - pos.z); turn -= o.rotation.y; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); o.rotation.y += turn * Math.min(1, dt * 7); stride(o, Math.hypot(p.x - ax, p.z - az), dt);
    q.flash = Math.max(0, q.flash - dt * 4); q.lunge = Math.max(0, (q.lunge ?? 0) - dt * 3); o.rotation.x = -Math.sin(q.lunge * Math.PI) * .5; if (q.m.kind === 3) p.y += Math.sin(now / 400 + x) * .012;
    if (now > (q.lit ?? 0)) { q.lit = now + 400 + Math.random() * 200; q.light = world.lightAt(p.x, p.y + 1, p.z); } shine(o, q.light + q.flash * 1.6); if (Math.random() < dt * .06) play('mob' + q.m.kind, 0, dist);
  }
}
const top = [new THREE.Color('#070a1c'), new THREE.Color('#7fb2ea'), new THREE.Color('#ee9a62')], murk = new THREE.Color('#1b4a9a');
let last = performance.now(), torch = 0;
const turnBy = (y, p) => { yaw += y; pitch = Math.max(-1.55, Math.min(1.55, pitch + p)); };
// A small frame leaves little room to move, so the same distance turns further.
const edge = freeLook(canvas, { live, keys, spin: turnBy, turn: (x, y) => { const s = (innerWidth < 700 ? .0044 : .003) * opt.mouse / 100; turnBy(-x * s, -y * s); } });
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now;
  const T = (Date.now() / 1000 % 1200) / 1200 * Math.PI * 2, up = playing || loading ? Math.sin(T) : .55, day = Math.max(0, Math.min(1, up * 2.6 + .45)); world.day.value = .2 + day * .8; world.time.value = now / 1000 % 6283; world.held.value = playing && GLOW[me.inv[held][0]] ? .85 : 0;
  scene.background.copy(top[0]).lerp(top[1], day).lerp(top[2], Math.max(0, .55 - Math.abs(up) * 2.2)); scene.fog.color.copy(scene.background); const R = world.radius * 16; scene.fog.near = R * .55; scene.fog.far = R * .98;
  if (loading) { const cx = Math.floor(pos.x / 16), cz = Math.floor(pos.z / 16); let n = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (world.ready((cx + a) * 16, (cz + b) * 16)) n++; document.querySelector('.bar i').style.setProperty('--p', n * 4 + '%'); if (n === 25) { loading = 0; playing = true; $('load').hidden = true; $('hud').hidden = false; count(); $('ask').hidden = !!store.getItem(helpKey); draw(); } }
  if (playing) {
    edge(dt, down); if (me.hp > 0) { move(dt); dig(dt); if (using && now > using && live()) { using = now + 220; use(); } }
    bob = Math.max(0, bob - dt * 5); kick = Math.max(0, kick - dt * 4); const sway = Math.sin(walk) * spin, hop = Math.abs(Math.cos(walk)) * spin;
    cam.position.set(pos.x + Math.cos(yaw) * sway * .045, pos.y + eye - hop * .055 - Math.sin(Math.min(1, bob) * Math.PI) * .12, pos.z - Math.sin(yaw) * sway * .045); cam.rotation.set(pitch - hop * .007, yaw, -sway * .006 + Math.sin(kick * Math.PI) * .09);
    const fov = (innerHeight > innerWidth ? 88 : 72) * (sprint ? 1.11 : 1); if (Math.abs(cam.fov - fov) > .05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 9); cam.updateProjectionMatrix(); }
    aim = live() && (!touch.on || touch.point) ? ray() : null; ui.tick(dt); syncTick(now);
    if (now > lightAt) { lightAt = now + 200; light = Math.max(world.lightAt(pos.x, pos.y + 1.5, pos.z), world.held.value); const deep = world.get(Math.floor(cam.position.x), Math.floor(cam.position.y), Math.floor(cam.position.z)); $('wet').style.opacity = deep === 9 || deep === 40 ? 1 : 0; $('wet').className = deep === 40 ? 'lava' : ''; frame.deep = deep; let open = true; for (let y = Math.floor(pos.y + 2); y < 128; y++) { const b = world.get(Math.floor(pos.x), y, Math.floor(pos.z)); if (b && !PASS.has(b) && ![7, 32, 34].includes(b)) { open = false; break; } } ambience({ sky: open, night: day < .3, wet: deep === 9, high: Math.max(0, (pos.y - 60) / 60) }); }
    if (frame.deep === 9) { scene.fog.near = 2; scene.fog.far = 26; scene.fog.color.copy(murk).multiplyScalar(.3 + day * .7); scene.background.copy(scene.fog.color); }
    if ((torch -= dt) <= 0) { torch = .12; for (let i = 0; i < 26; i++) { const x = Math.floor(pos.x + (Math.random() - .5) * 18), y = Math.floor(pos.y + (Math.random() - .5) * 10), z = Math.floor(pos.z + (Math.random() - .5) * 18), b = world.get(x, y, z); if (b === 16) bits.add(x + .5, y + .78, z + .5, 0, .5, 0, Math.random() < .5 ? [1, .7, .2] : [.4, .4, .4], .05, .7, -.4); else if (b === 40 && !world.get(x, y + 1, z)) bits.add(x + Math.random(), y + .95, z + Math.random(), 0, 2.4, 0, [1, .5, .1], .07, 1, 6); else if (b === 15 && Math.random() < .3) bits.add(x + Math.random(), y + .6, z + Math.random(), 0, .25, 0, [.4, 1, .9], .04, 1.6, 0); } }
  } else if (!loading) { yaw += dt * .03; cam.position.set(pos.x, 88, pos.z); cam.rotation.set(-.22, yaw, 0); }
  box.visible = !!aim; if (aim) { const s = SMALL.has(aim.b) ? .8 : 1; box.scale.setScalar(s); box.position.set(aim.at[0] + .5, aim.at[1] + s / 2, aim.at[2] + .5); }
  sky.update(cam.position, T, up, day, now);
  for (const o of others.values()) { o.mesh.visible = now - o.seen < 20000 && o.p.hp > 0; if (!o.mesh.visible) continue; const a = o.mesh.position.clone(); o.mesh.position.lerp(o.to, Math.min(1, dt * 10)); stride(o.mesh, Math.hypot(a.x - o.mesh.position.x, a.z - o.mesh.position.z), dt); o.mesh.rotation.y = o.p.yaw / 1000; o.mesh.userData.head.rotation.x = o.p.pitch / 1000; if (now > (o.lit ?? 0)) { o.lit = now + 500; shine(o.mesh, world.lightAt(o.to.x, o.to.y + 1, o.to.z)); } }
  if (playing) { drawMap(now, world, pos, yaw, herds, others); animals(dt, now, day); fly(dt); loot(dt, now); } bits.update(dt, world); drops.update(dt, new V3(pos.x, pos.y + .9, pos.z), world, () => play('pop'));
  world.update(cam.position.x, cam.position.z, loading ? 40 : 6); gl.render(scene, cam);
  if (playing && me.hp > 0) { hand.update(dt, me.inv[held][1] ? me.inv[held][0] : 0, walk, spin, light, { x: 0, y: -Math.sin(Math.min(1, bob) * Math.PI) * .08 }); hand.render(gl); }
}
requestAnimationFrame(frame);
if (import.meta.env.DEV) window.rh = { bits, play, get s() { return { pos: pos.toArray(), me, aim, stats, busy, others: others.size, herds: [...herds.values()].map(h => h.mobs.map(q => [q.m.kind, q.m.hp, ...q.m.pos.map(Math.round)].join(' '))), playing, open: ui.open, calls: gl.info.render }; }, ui, hold, openUi, closeUi, punch, use, act, get link() { return link; }, get world() { return world; }, frame: () => frame(performance.now()), set(o) { if (o.yaw !== undefined) yaw = o.yaw; if (o.pitch !== undefined) pitch = o.pitch; if (o.down !== undefined) down = o.down; Object.assign(keys, o.keys ?? {}); } };
