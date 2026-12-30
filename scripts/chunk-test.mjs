// Proves the core loop on a live rollup: join, open chunks, mine, and time each one.
import { Keypair } from '@solana/web3.js';
import { REGIONS, Link, readPlayer, chunkKey } from '../web/src/chain.js';
const only = process.argv[2];
for (const r of REGIONS.filter(r => !only || r.name === only)) {
  console.log('\n' + r.name);
  try {
    const l = new Link(r, Keypair.generate());
    const run = async (label, ...ixs) => {
      const t = performance.now(); const sig = await l.send(...ixs);
      try { await l.confirm(sig); console.log(`  ${label}: ${Math.round(performance.now() - t)} ms`); }
      catch (e) { const tx = await l.conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
        console.log(`  ${label} FAILED: ${e.message}`, tx?.meta?.logMessages?.slice(-6) ?? ''); throw e; }
    };
    const t = performance.now(); await l.conn.getSlot(); console.log(`  round trip: ${Math.round(performance.now() - t)} ms`);
    await run('join', l.join('tester'));
    const p = readPlayer((await l.conn.getAccountInfo(l.player)).data);
    const [x, y, z] = p.pos.map(v => Math.floor(v / 100)); console.log('  spawned at', x, y, z);
    for (const dx of [0, 1, -1]) await run('open chunk', l.openChunk((x >> 4) + dx, y >> 4, z >> 4));
    const a = await l.conn.getAccountInfo(chunkKey(l.world, x >> 4, y >> 4, z >> 4)); console.log('  chunk bytes', a?.data.length);
    await run('step', l.step([p.pos[0] + 50, p.pos[1], p.pos[2]], 0, 0, 0));
  } catch (e) { console.log('  stopped:', e.message.slice(0, 200)); }
}
process.exit(0);
