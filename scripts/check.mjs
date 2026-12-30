// Is every rollup running the build in target/deploy?
import { readFileSync } from 'fs'; import { createHash } from 'crypto';
import { Connection, PublicKey } from '@solana/web3.js';
import { REGIONS, PROGRAM } from '../web/src/chain.js';
const so = readFileSync('target/deploy/magiccraft.so'), h = b => createHash('sha256').update(b).digest('hex').slice(0, 8), [data] = PublicKey.findProgramAddressSync([PROGRAM.toBuffer()], new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111'));
for (const r of [{ name: 'Devnet', url: 'https://api.devnet.solana.com' }, ...REGIONS]) { const a = await new Connection(r.url).getAccountInfo(data); console.log(r.name, a ? h(a.data.subarray(45, 45 + so.length)) === h(so) ? 'current' : 'OLD' : 'no copy'); }
