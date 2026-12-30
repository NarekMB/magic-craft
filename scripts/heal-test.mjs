// Gets hurt, picks berries, eats one, and checks the health it gives back.
import { Keypair } from '@solana/web3.js'; import { REGIONS, Link, readPlayer } from '../web/src/chain.js'; import { live } from './live.mjs'; import { FOOD } from '../web/src/items.js';
const nap = ms => new Promise(r => setTimeout(r, ms));
for (const r of REGIONS.filter(r => !process.argv[2] || r.name === process.argv[2])) {
  const l = new Link(r, Keypair.generate()), run = async (...i) => l.confirm(await l.send(...i)), st = async () => readPlayer((await l.conn.getAccountInfo(l.player, 'processed')).data);
  await run(l.join('Healer')); const now = await live(l, 7341 + r.id * 1009); let cur = (await st()).pos; const [sx, sy, sz] = cur.map(v => Math.floor(v / 100)); let bush = null;
  for (let d = 0; d < 60 && !bush; d++) for (let a = -d; a <= d && !bush; a++) for (let b = -d; b <= d && !bush; b++) if (Math.max(Math.abs(a), Math.abs(b)) === d) for (let y = sy - 18; y < sy + 18; y++) if (now(sx + a, y, sz + b) === 22) { bush = [sx + a, y, sz + b]; break; }
  const goal = [bush[0] * 100 + 50, bush[1] * 100, bush[2] * 100 + 150]; while (cur.some((v, i) => v !== goal[i])) { cur = cur.map((v, i) => v + Math.max(-110, Math.min(110, goal[i] - v))); await run(l.step(cur, 0, 0, 0)); }
  await nap(1500); await run(l.openChunk(...bush.map(v => v >> 4)), l.mine(...bush)); await run(l.act('hurt', Uint8Array.of(50))); for (let i = 0; (await st()).food >= 100 && i < 15; i++) { await nap(1500); await run(l.step(cur, 0, 0, 0)); }
  const a = await st(); await run(l.act('eat')); const b = await st(), want = FOOD[a.inv[0][0]] >> 1; console.log(b.hp - a.hp === want ? 'PASS' : 'FAIL', r.name, `health ${a.hp} -> ${b.hp}, food ${a.food} -> ${b.food}`);
}
process.exit();
