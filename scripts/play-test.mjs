// Plays the opening of Magic Craft on a live rollup and checks that the program enforces its rules.
import { Keypair } from '@solana/web3.js';
import { REGIONS, Link, readPlayer, readHerd, AREA } from '../web/src/chain.js';
import { surface } from '../web/src/terrain.js';
import { live } from './live.mjs';
import { NAMES, RECIPES, match } from '../web/src/items.js';
const region = REGIONS.find(r => r.name === (process.argv[2] ?? 'Europe'));
const l = new Link(region, Keypair.generate()), nap = ms => new Promise(r => setTimeout(r, ms));
const SEED = 7341 + region.id * 1009; let pass = 0, fail = 0;
const state = async () => readPlayer((await l.conn.getAccountInfo(l.player, 'processed')).data);
const bag = p => p.inv.filter(s => s[1]).map(s => `${s[1]} ${NAMES[s[0]]}`).join(', ') || 'empty';
const go = async (label, ixs, expectFail = false) => {
  let err; try { await l.confirm(await l.send(...[ixs].flat())); } catch (e) { err = e.message; }
  const good = !!err === expectFail; good ? pass++ : fail++;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${label}${err ? '  -> ' + err : ''}`); return !err;
};
await go('join', l.join('Tester')); let p = await state();
let why = ''; await l.send(l.act('eat')).then(x => l.confirm(x)).catch(e => why = e.message); /6007/.test(why) ? pass++ : fail++; console.log(/6007/.test(why) ? 'PASS' : 'FAIL', ' reject eating when full', why);
const [sx, sy, sz] = p.pos.map(v => Math.floor(v / 100));
const now = await live(l, SEED);
let trunk; for (let r = 0; r < 40 && !trunk; r++) for (let a = -r; a <= r && !trunk; a++) for (let b = -r; b <= r && !trunk; b++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const h = surface(SEED, sx + a, sz + b); if ([1, 2, 3, 4].every(k => now(sx + a, h + k, sz + b) === 6) && surface(SEED, sx + a + 1, sz + b) <= h + 1) trunk = [sx + a, h + 1, sz + b]; }
console.log('spawn', sx, sy, sz, 'nearest oak', trunk);
const [tx, ty, tz] = trunk, goal = [tx * 100 + 150, ty * 100, tz * 100 + 50]; let cur = [...p.pos];
while (cur.some((v, i) => v !== goal[i])) { cur = cur.map((v, i) => v + Math.max(-150, Math.min(150, goal[i] - v))); await l.confirm(await l.send(l.step(cur, 0, 0, 0))); }
console.log('walked to the tree');
const open = (x, y, z) => l.openChunk(x >> 4, y >> 4, z >> 4);
await go('reject teleporting 500 m', l.step([cur[0] + 50000, cur[1], cur[2]], 0, 0, 0), true);
await go('reject mining out of reach', [l.openChunk(tx >> 4, ty >> 4, tz >> 4), l.mine(tx, ty, (tz >> 4 << 4) + ((tz & 15) > 7 ? 0 : 15))], true);
await go('reject placing without a block', l.place(tx + 1, ty + 2, tz), true);
let logs = 0; for (let y = ty; y < ty + 4; y++) { await nap(2100); if (await go(`chop oak ${y - ty + 1}`, [open(tx, y, tz), l.mine(tx, y, tz)])) logs++; }
await go('reject instant mining', [open(tx, ty - 1, tz), l.mine(tx, ty - 1, tz), open(tx, ty - 2, tz), l.mine(tx, ty - 2, tz)], true);
await go('reject mining air', l.mine(tx, ty, tz), true);
const craft = (grid, times = 1) => { const g = grid.flat(); return l.craft(match(g), times, g, g[2] || g[5] || g[6] || g[7] || g[8] ? [tx, ty, tz] : undefined); };
await go('craft planks from logs', craft([6, 0, 0, 0, 0, 0, 0, 0, 0], logs));
await go('reject a wrong shape', (() => { const g = [8, 8, 0, 0, 0, 0, 0, 0, 0]; return l.craft(match([8, 0, 0, 8, 0, 0, 0, 0, 0]), 1, g); })(), true);
await go('reject crafting without the items', craft([68, 68, 0, 68, 68, 0, 0, 0, 0].map((v, i) => i === 0 ? 65 : i === 3 ? 64 : 0)), true);
await go('craft sticks', craft([8, 0, 0, 8, 0, 0, 0, 0, 0])); await go('craft crafting table', craft([8, 8, 0, 8, 8, 0, 0, 0, 0]));
const pick = [8, 8, 8, 0, 64, 0, 0, 64, 0]; await go('reject pickaxe without a table', craft(pick), true);
p = await state(); console.log('bag:', bag(p));
const inv = p.inv.map(s => [...s]), at = inv.findIndex(s => s[0] === 17); [inv[0], inv[at]] = [inv[at], inv[0]];
await go('rearrange the inventory', l.arrange(inv, [0, 0, 0, 0])); await go('reject inventing items', l.arrange(inv.map((s, i) => i === 1 ? [68, 64] : s), [0, 0, 0, 0]), true);
await go('place crafting table', l.place(tx, ty, tz)); await go('craft wooden pickaxe', craft(pick));
p = await state(); console.log('bag:', bag(p), '| hp', p.hp, 'food', p.food);
const cx = Math.floor(p.pos[0] / 100 / AREA), cz = Math.floor(p.pos[2] / 100 / AREA); await go('open creatures', l.openHerd(cx, cz));
const herd = async () => readHerd((await l.conn.getAccountInfo(l.herd('roam', cx, cz).keys[3].pubkey, 'processed')).data); const h0 = await herd();
for (let i = 0; i < 40; i++) { await l.send(l.herd('roam', cx, cz)); await nap(250); } await nap(500); const h1 = await herd();
const moved = h1.mobs.filter((m, i) => m.hp && Math.hypot(m.pos[0] - h0.mobs[i].pos[0], m.pos[2] - h0.mobs[i].pos[2]) > .3).length; console.log('creatures alive', h1.mobs.filter(m => m.hp).length, 'moved', moved); moved ? pass++ : fail++;
await go('reject hitting a creature from afar', l.herd('hunt', cx, cz, Uint8Array.of(h1.mobs.findIndex(m => m.hp && Math.hypot(m.pos[0] - p.pos[0] / 100, m.pos[2] - p.pos[2] / 100) > 7))), true);
const prey = h1.mobs.findIndex(m => m.hp && m.kind < 3); if (prey >= 0) { // walk over and hunt it
  cur = [...(await state()).pos]; let done = false; for (let i = 0; i < 160 && !done; i++) { const m = (await herd()).mobs[prey]; if (!m.hp) { done = true; break; } const to = m.pos.map(v => Math.round(v * 100)); cur = cur.map((v, k) => v + Math.max(-110, Math.min(110, to[k] - v))); const ixs = [l.step(cur, 0, 0, 1)]; if (Math.hypot(...cur.map((v, k) => v - to[k])) < 350) ixs.push(l.herd('hunt', cx, cz, Uint8Array.of(prey))); await l.confirm(await l.send(...ixs)).catch(() => {}); await nap(120); }
  p = await state(); const got = p.inv.some(s => s[0] === 73 && s[1]); console.log('hunt', done, 'bag:', bag(p)); got ? pass++ : fail++; }
const before = JSON.stringify((await state()).inv.filter(s => s[1]).sort()); await go('reject teleporting without a pearl', l.leap([cur[0] + 500, cur[1], cur[2]]), true);
const { inv: worn } = await state(); await go('take fatal damage', l.act('hurt', Uint8Array.of(100))); p = await state();
await go('reject rising with items still held', l.respawn(), true); const pile = l.spill(p.deaths), spot = [...p.pos]; await go('drop items on death', pile); await go('respawn', l.respawn());
p = await state(); console.log('bag after death:', bag(p)); p.inv.some(s => s[1]) ? fail++ : pass++; await go('reject collecting from afar', l.pile('gather', pile.keys[3].pubkey), Math.hypot(...p.pos.map((v, k) => v - spot[k])) > 300);
cur = [...p.pos]; while (cur.some((v, k) => v !== spot[k])) { cur = cur.map((v, k) => v + Math.max(-150, Math.min(150, spot[k] - v))); await l.confirm(await l.send(l.step(cur, 0, 0, 0))); }
await go('collect the dropped items', l.pile('gather', pile.keys[3].pubkey)); p = await state(); const same = JSON.stringify(p.inv.filter(s => s[1]).sort()) === before; console.log(same ? 'PASS' : 'FAIL', ' every item came back:', bag(p)); same ? pass++ : fail++;
const gone = await l.conn.getAccountInfo(pile.keys[3].pubkey); console.log(!gone || !gone.data.length ? 'PASS' : 'FAIL', ' pile deleted'); !gone || !gone.data.length ? pass++ : fail++;
await go("reject acting as another player", (() => { const o = new Link(region, Keypair.generate()), ix = l.act('eat'); ix.keys[0].pubkey = o.me.publicKey; const s = l.me; l.me = o.me; setTimeout(() => { l.me = s; }, 1200); return ix; })(), true);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(0);
