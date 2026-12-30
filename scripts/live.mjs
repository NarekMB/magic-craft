// The world as it is now: terrain from the seed plus every change stored on the rollup.
import { PROGRAM, CHUNK_LEN } from '../web/src/chain.js';
import { blockAt } from '../web/src/terrain.js';
export async function live(l, seed) {
  const chunks = new Map(), w = l.world.toBytes();
  for (const { account: { data: d } } of await l.conn.getProgramAccounts(PROGRAM, { filters: [{ dataSize: CHUNK_LEN }] })) {
    if ([0, 1, 2, 3].every(i => d[12 + i] === w[i])) chunks.set([d.readInt32LE(0), d.readInt32LE(4), d.readInt32LE(8)].join(), d);
  }
  return (x, y, z) => { const v = chunks.get([x >> 4, y >> 4, z >> 4].join())?.[16 + ((y & 15) << 8 | (z & 15) << 4 | x & 15)]; return v ? v - 1 : blockAt(seed, x, y, z); };
}
