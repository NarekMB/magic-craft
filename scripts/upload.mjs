// Paced program upload for the rate-limited public devnet RPC. Resumes where it stopped.
import { readFileSync } from 'fs'; import { homedir } from 'os';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from '@solana/web3.js';
const load = p => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p))));
const me = load(homedir() + '/.config/solana/id.json'), buf = load('keys/buffer.json'), so = readFileSync('target/deploy/magiccraft.so');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const c = new Connection(process.env.RPC ?? 'https://api.devnet.solana.com', { commitment: 'confirmed', disableRetryOnRateLimit: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const retry = async f => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i > 12) throw e; await nap(/429/.test(e.message) ? 11000 : 2000); } };
const SIZE = 1000, HEAD = 37;
if (!await retry(() => c.getAccountInfo(buf.publicKey))) {
  const space = HEAD + so.length, lamports = await retry(() => c.getMinimumBalanceForRentExemption(space));
  const tx = new Transaction().add(
    SystemProgram.createAccount({ fromPubkey: me.publicKey, newAccountPubkey: buf.publicKey, lamports, space, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: Buffer.alloc(4), keys: [{ pubkey: buf.publicKey, isWritable: true, isSigner: false }, { pubkey: me.publicKey, isWritable: false, isSigner: false }] }));
  await sendAndConfirmTransaction(c, tx, [me, buf]); console.log('buffer created');
}
for (let round = 1; round <= 12; round++) {
  const d = (await retry(() => c.getAccountInfo(buf.publicKey))).data.subarray(HEAD), todo = [];
  for (let o = 0; o < so.length; o += SIZE) { const p = so.subarray(o, o + SIZE); if (!d.subarray(o, o + p.length).equals(p)) todo.push([o, p]); }
  console.log(`round ${round}: ${todo.length} pieces left`);
  if (!todo.length) { console.log('complete'); process.exit(0); }
  let bh, at = 0;
  for (const [o, p] of todo) {
    if (Date.now() - at > 20000) { bh = (await retry(() => c.getLatestBlockhash())).blockhash; at = Date.now(); }
    const data = Buffer.alloc(16 + p.length); data.writeUInt32LE(1, 0); data.writeUInt32LE(o, 4); data.writeBigUInt64LE(BigInt(p.length), 8); p.copy(data, 16);
    const tx = new Transaction({ feePayer: me.publicKey, recentBlockhash: bh }).add(new TransactionInstruction({ programId: LOADER, data, keys: [{ pubkey: buf.publicKey, isWritable: true, isSigner: false }, { pubkey: me.publicKey, isWritable: false, isSigner: true }] }));
    tx.sign(me);
    await retry(() => c.sendRawTransaction(tx.serialize(), { skipPreflight: true }));
    await nap(300);
  }
  await nap(9000);
}
process.exit(1);
