// Touches the program account so every rollup copies the current code again. Use it if a rollup kept an old version.
import { readFileSync } from 'fs'; import { homedir } from 'os';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from '@solana/web3.js';
import { PROGRAM } from '../web/src/chain.js';
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(homedir() + '/.config/solana/id.json')))), L = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const [data] = PublicKey.findProgramAddressSync([PROGRAM.toBuffer()], L), d = Buffer.alloc(8); d.writeUInt32LE(6); d.writeUInt32LE(+(process.argv[2] ?? 10240), 4);
const k = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
console.log(await sendAndConfirmTransaction(new Connection('https://api.devnet.solana.com', 'confirmed'), new Transaction().add(new TransactionInstruction({ programId: L, data: d, keys: [k(data, true), k(PROGRAM, true), k(SystemProgram.programId), k(me.publicKey, true, true)] })), [me]));
