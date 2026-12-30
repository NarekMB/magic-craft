// How full each world is: stored accounts by kind, and what the world has left to pay for more.
import { REGIONS, PROGRAM, Link } from '../web/src/chain.js';
import { Keypair } from '@solana/web3.js';
const KIND = { 168: 'players', 4112: 'chunks', 176: 'herds', 136: 'piles', 5136: 'chat', 128: 'old piles' };
for (const r of REGIONS) {
  const l = new Link(r, Keypair.generate()), w = await l.conn.getAccountInfo(l.world), n = {}; let bytes = 0;
  const t = Date.now(); for (const { account: a } of await l.conn.getProgramAccounts(PROGRAM)) { const k = KIND[a.data.length] ?? a.data.length; n[k] = (n[k] ?? 0) + 1; bytes += a.data.length; }
  console.log(r.name, n, (bytes / 1e6).toFixed(2) + ' MB', 'world balance', w.lamports / 1e9, `read in ${Date.now() - t} ms`);
}
