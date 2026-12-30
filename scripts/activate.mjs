// Final deploy step, for bytecode v3 programs the local Solana CLI is too old to read.
import { readFileSync } from 'fs'; import { homedir } from 'os';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, sendAndConfirmTransaction } from '@solana/web3.js';
const load = p => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p))));
const me = load(homedir() + '/.config/solana/id.json'), buf = load('keys/buffer.json').publicKey, prog = load('keys/program.json');
const size = readFileSync('target/deploy/magiccraft.so').length;
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const c = new Connection('https://api.devnet.solana.com', 'confirmed');
const [data] = PublicKey.findProgramAddressSync([prog.publicKey.toBuffer()], LOADER);
const k = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const live = await c.getAccountInfo(prog.publicKey);
if (live?.executable) {
  // A program account keeps the size it was first given, so grow it when the build outgrows it.
  const room = (await c.getAccountInfo(data)).data.length - 45;
  if (room < size) {
    const d = Buffer.alloc(8), keys = [k(data, true), k(prog.publicKey, true)];
    d.writeUInt32LE(+(process.env.EXTEND ?? 6)); d.writeUInt32LE(size - room + 40000, 4); if (d[0] === 9) keys.push(k(me.publicKey, false, true)); keys.push(k(SystemProgram.programId), k(me.publicKey, true, true));
    console.log('grown', await sendAndConfirmTransaction(c, new Transaction().add(new TransactionInstruction({ programId: LOADER, data: d, keys })), [me])); await new Promise(r => setTimeout(r, 3000));
  }
}
const tx = new Transaction();
if (live?.executable) {
  const d = Buffer.alloc(4); d.writeUInt32LE(3);
  tx.add(new TransactionInstruction({ programId: LOADER, data: d, keys: [k(data, true), k(prog.publicKey, true), k(buf, true), k(me.publicKey, true), k(SYSVAR_RENT_PUBKEY), k(SYSVAR_CLOCK_PUBKEY), k(me.publicKey, false, true)] }));
} else {
  const d = Buffer.alloc(12); d.writeUInt32LE(2); d.writeBigUInt64LE(BigInt(size), 4);
  tx.add(SystemProgram.createAccount({ fromPubkey: me.publicKey, newAccountPubkey: prog.publicKey, space: 36, lamports: await c.getMinimumBalanceForRentExemption(36), programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: d, keys: [k(me.publicKey, true, true), k(data, true), k(prog.publicKey, true), k(buf, true), k(SYSVAR_RENT_PUBKEY), k(SYSVAR_CLOCK_PUBKEY), k(SystemProgram.programId), k(me.publicKey, false, true)] }));
}
const signers = live?.executable ? [me] : [me, prog];
const sim = await c.simulateTransaction(tx, signers);
if (sim.value.err) { console.log('simulation failed', JSON.stringify(sim.value.err), sim.value.logs?.slice(-6)); process.exit(1); }
console.log(live?.executable ? 'upgraded' : 'deployed', prog.publicKey.toBase58(), await sendAndConfirmTransaction(c, tx, signers));
