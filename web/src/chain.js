import { Buffer } from 'buffer'; globalThis.Buffer ??= Buffer;
import { Connection, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { sha256 } from '@noble/hashes/sha2.js';

export const PROGRAM = new PublicKey('16xzBz2uuGWxMLfTRWqSPkEw9u4D7LSfBnUTy6rLRhU');
const MAGIC = new PublicKey('Magic11111111111111111111111111111111111111');
const VAULT = new PublicKey('MagicVau1t999999999999999999999999999999999');
export const REGIONS = [
  { id: 0, name: 'Asia', url: 'https://devnet-as.magicblock.app', validator: 'MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57' },
  { id: 1, name: 'Europe', url: 'https://devnet-eu.magicblock.app', validator: 'MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e' },
  { id: 2, name: 'US', url: 'https://devnet-us.magicblock.app', validator: 'MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd' },
];
const enc = new TextEncoder(), ABC = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const bs58 = b => { let n = 0n, s = ''; for (const v of b) n = n * 256n + BigInt(v); while (n) { s = ABC[Number(n % 58n)] + s; n /= 58n; } for (const v of b) { if (v) break; s = '1' + s; } return s; };
const pda = (...s) => PublicKey.findProgramAddressSync(s.map(v => typeof v === 'string' ? enc.encode(v) : v), PROGRAM)[0];
export const i32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((n, i) => d.setInt32(i * 4, n, true)); return b; };
export const i16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((n, i) => d.setInt16(i * 2, n, true)); return b; };
export const worldKey = r => pda('land', Uint8Array.of(r));
export const playerKey = (w, o) => pda('player', w.toBytes(), o.toBytes());
export const herdKey = (w, x, z) => pda('herd', w.toBytes(), i32(x), i32(z));
export const chunkKey = (w, x, y, z) => pda('chunk', w.toBytes(), i32(x), i32(y), i32(z));

const cache = {};
export function ix(name, keys, ...data) {
  const head = cache[name] ??= sha256(enc.encode('global:' + name)).slice(0, 8);
  const all = [head, ...data], out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0; for (const a of all) { out.set(a, o); o += a.length; }
  return Object.assign(new TransactionInstruction({ programId: PROGRAM, data: out, keys }), { label: name });
}
export const key = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

/** One player's link to a regional rollup. Every action is a signed transaction. */
export class Link {
  constructor(region, signer) {
    this.region = region; this.me = signer; this.world = worldKey(region.id);
    this.player = playerKey(this.world, signer.publicKey);
    this.conn = new Connection(region.url, { commitment: 'processed', wsEndpoint: region.url.replace('https', 'wss') });
  }
  async blockhash() {
    if (!this.bh || Date.now() - this.bhAt > 8000) {
      this.bhWait ??= this.conn.getLatestBlockhash().then(r => { this.bh = r.blockhash; this.bhAt = Date.now(); }).finally(() => { this.bhWait = null; });
      if (!this.bh || Date.now() - this.bhAt > 25000) await this.bhWait;
    }
    return this.bh;
  }
  async send(...ixs) {
    // Identical actions would share a signature and be dropped as duplicates, so number each one.
    const labels = ixs.map(i => i.label), tail = ixs[ixs.length - 1], n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, this.count = ((this.count ?? Math.random() * 2 ** 31) + 1) >>> 0, true);
    const data = new Uint8Array(tail.data.length + 4); data.set(tail.data); data.set(n, tail.data.length);
    ixs[ixs.length - 1] = new TransactionInstruction({ programId: tail.programId, keys: tail.keys, data });
    const tx = new Transaction({ feePayer: this.me.publicKey, recentBlockhash: await this.blockhash() }).add(...ixs);
    tx.sign(this.me);
    const sig = bs58(tx.signature); this.onTx?.({ sig, labels, at: performance.now() });
    try { return await this.conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 }); } catch (e) { this.onDone?.(sig, 'not sent'); throw e; }
  }
  async confirm(sig, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const s = (await this.conn.getSignatureStatuses([sig])).value[0];
      if (s) { this.onDone?.(sig, s.err); if (s.err) throw new Error(JSON.stringify(s.err)); return s; }
      await new Promise(r => setTimeout(r, 25));
    }
    throw new Error('timed out');
  }
  join(name) {
    const n = new Uint8Array(16); n.set(enc.encode(name).slice(0, 12));
    return ix('join', [key(this.me.publicKey, false, true), key(this.world, true), key(this.player, true), key(VAULT, true), key(MAGIC)], n);
  }
  openChunk(x, y, z) {
    return ix('open_chunk', [key(this.me.publicKey, false, true), key(this.world, true), key(this.player, true), key(chunkKey(this.world, x, y, z), true), key(VAULT, true), key(MAGIC)], i32(x, y, z));
  }
  edit(name, x, y, z, ...pre) {
    return ix(name, [key(this.me.publicKey, false, true), key(this.world), key(this.player, true), key(chunkKey(this.world, x >> 4, y >> 4, z >> 4), true)], ...pre, i32(x, y, z));
  }
  mine(x, y, z) { return this.edit('mine', x, y, z); }
  place(x, y, z) { return this.edit('place', x, y, z); }
  /** Without a table there is no chunk to check, so the player's own account fills that place: it always exists. */
  craft(recipe, times, grid, at) { const [x, y, z] = at ?? [0, 0, 0], i = this.edit('craft', x, y, z, Uint8Array.of(recipe, times, ...grid)); if (!at) i.keys[3] = key(this.player, true); return i; }
  smelt(item, fuel, times, [x, y, z]) { return this.edit('smelt', x, y, z, Uint8Array.of(item, fuel, times)); }
  arrange(inv, armor) { return this.act('arrange', Uint8Array.from([...inv.flat(), ...armor])); }
  pile(name, at, ...data) { const k = this.openChunk(0, 0, 0).keys; k[3] = key(at, true); return ix(name, k, ...data); }
  spill(deaths) { return this.pile('spill', pda('pile', this.world.toBytes(), this.me.publicKey.toBytes(), i32(deaths))); }
  leap(pos) { return this.act('leap', i32(...pos)); }
  openHerd(x, z) { const k = this.openChunk(0, 0, 0).keys; k[3] = key(herdKey(this.world, x, z), true); return ix('open_herd', k, i32(x, z)); }
  herd(name, x, z, ...data) { return ix(name, [key(this.me.publicKey, false, true), key(this.world), key(this.player, true), key(herdKey(this.world, x, z), true)], ...data); }
  act(name, ...data) { return ix(name, [key(this.me.publicKey, false, true), key(this.player, true)], ...data); }
  step(pos, yaw, pitch, held) { return this.act('step', i32(...pos), i16(yaw, pitch), Uint8Array.of(held)); }
  strike(target) { return ix('strike', [key(this.me.publicKey, false, true), key(this.player, true), key(target, true)]); }
  respawn() { return ix('respawn', [key(this.me.publicKey, false, true), key(this.world), key(this.player, true)]); }
}

export const PLAYER_LEN = 168, CHUNK_LEN = 4112, HERD_LEN = 176, PILE_LEN = 136, AREA = 48;
export function readHerd(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { cx: d.getInt32(0, true), cz: d.getInt32(4, true), mobs: Array.from({ length: 6 }, (_, i) => { const o = 32 + i * 24; return { pos: [0, 4, 8].map(k => d.getInt32(o + k, true) / 100), yaw: d.getInt16(o + 12, true) / 1000, kind: b[o + 14], hp: b[o + 15], hurt: d.getUint32(o + 16, true), bite: d.getUint32(o + 20, true) }; }) };
}
export function readPlayer(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    owner: new PublicKey(b.slice(0, 32)), pos: [56, 60, 64].map(o => d.getInt32(o, true)),
    yaw: d.getInt16(68, true), pitch: d.getInt16(70, true), hp: b[72], food: b[73], held: b[74],
    deaths: d.getUint32(76, true), name: new TextDecoder().decode(b.slice(80, 92)).replace(/\0+$/, ''),
    armor: b[75] === 2 ? [...b.slice(92, 96)] : [0, 0, 0, 0],
    inv: Array.from({ length: 36 }, (_, i) => [b[96 + i * 2], b[97 + i * 2]]),
  };
}
