// Creates, funds and delegates the three regional worlds. Safe to run again.
import { readFileSync } from 'fs'; import { homedir } from 'os';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import { REGIONS, PROGRAM, worldKey, ix, key } from '../web/src/chain.js';
const DLP = new PublicKey('DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh');
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(homedir() + '/.config/solana/id.json'))));
const c = new Connection('https://api.devnet.solana.com', 'confirmed');
const FUND = Number(process.env.FUND ?? 0.4) * 1e9;
const at = (p, s, k) => PublicKey.findProgramAddressSync([Buffer.from(s), k.toBuffer()], p)[0];
for (const r of REGIONS) {
  const w = worldKey(r.id), info = await c.getAccountInfo(w), region = Uint8Array.of(r.id);
  if (info?.owner.equals(DLP)) { console.log(r.name, 'already delegated', w.toBase58()); continue; }
  const tx = new Transaction();
  if (!info) {
    const seed = new Uint8Array(4); new DataView(seed.buffer).setUint32(0, 7341 + r.id * 1009, true);
    tx.add(ix('init_world', [key(me.publicKey, true, true), key(w, true), key(SystemProgram.programId)], region, seed));
    tx.add(SystemProgram.transfer({ fromPubkey: me.publicKey, toPubkey: w, lamports: FUND }));
  }
  tx.add(ix('delegate_world', [key(me.publicKey, true, true), key(at(PROGRAM, 'buffer', w), true), key(at(DLP, 'delegation', w), true),
    key(at(DLP, 'delegation-metadata', w), true), key(w, true), key(new PublicKey(r.validator)), key(PROGRAM), key(DLP), key(SystemProgram.programId)], region));
  console.log(r.name, w.toBase58(), await sendAndConfirmTransaction(c, tx, [me]));
}
console.log('balance', (await c.getBalance(me.publicKey)) / 1e9);
