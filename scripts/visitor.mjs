// A second player that joins Europe and walks in a circle, for multiplayer checks.
import { Keypair } from '@solana/web3.js';
import { REGIONS, Link, readPlayer } from '../web/src/chain.js';
const l = new Link(REGIONS[1], Keypair.generate());
await l.confirm(await l.send(l.join('Visitor')));
const p = readPlayer((await l.conn.getAccountInfo(l.player)).data); let ok = 0, bad = 0; const lat = [];
for (let i = 0; i < 300; i++) {
  const a = i / 12, t = performance.now();
  l.send(l.step([p.pos[0] + Math.round(Math.sin(a) * 200), p.pos[1], p.pos[2] + Math.round(Math.cos(a) * 200 - 200)], Math.round(a * 1000) % 6283, 0, 0))
    .then(s => i % 10 ? null : l.confirm(s).then(() => { ok++; lat.push(performance.now() - t); })).catch(() => bad++);
  await new Promise(r => setTimeout(r, 150));
}
await new Promise(r => setTimeout(r, 2000)); lat.sort((a, b) => a - b);
console.log('sampled steps ok', ok, 'failed', bad, 'median ms', Math.round(lat[lat.length >> 1])); process.exit(0);
