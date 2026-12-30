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
const memoPda = (m, k, fn) => { let v = m.get(k); if (!v) { if (m.size > 4096) m.clear(); m.set(k, v = fn()); } return v; };
const pkStr = new WeakMap(), idOf = w => { let s = pkStr.get(w); if (!s) pkStr.set(w, s = w.toBase58()); return s; };
const worldCache = new Map(), herdCache = new Map(), chunkCache = new Map();
export const i32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((n, i) => d.setInt32(i * 4, n, true)); return b; };
export const i16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((n, i) => d.setInt16(i * 2, n, true)); return b; };
export const worldKey = r => memoPda(worldCache, r, () => pda('land', Uint8Array.of(r)));
export const playerKey = (w, o) => pda('player', w.toBytes(), o.toBytes());
export const herdKey = (w, x, z) => memoPda(herdCache, `${idOf(w)}:${x}:${z}`, () => pda('herd', w.toBytes(), i32(x), i32(z)));
export const chunkKey = (w, x, y, z) => memoPda(chunkCache, `${idOf(w)}:${x}:${y}:${z}`, () => pda('chunk', w.toBytes(), i32(x), i32(y), i32(z)));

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
    this.worldBytes = this.world.toBytes(); this.meBytes = signer.publicKey.toBytes();
    this.player = playerKey(this.world, signer.publicKey);
    this.conn = new Connection(region.url, { commitment: 'processed', wsEndpoint: region.url.replace('https', 'wss') });
    this._pending = new Map(); this._poll = null;
  }
  async blockhash(force = false) {
    const age = this.bh ? Date.now() - this.bhAt : Infinity;
    if (force || age > 8000) {
      this.bhWait ??= this.conn.getLatestBlockhash()
        .then(r => { this.bh = r.blockhash; this.bhAt = Date.now(); return this.bh; })
        .finally(() => { this.bhWait = null; });
      if (force || !this.bh || age > 25000) return await this.bhWait;
      this.bhWait.catch(() => {});
    }
    return this.bh;
  }
  invalidateBlockhash() { this.bh = null; this.bhAt = 0; }
  async _build(ixs) {
    // Identical actions would share a signature and be dropped as duplicates, so number each one.
    const list = [...ixs], labels = list.map(i => i.label), tail = list[list.length - 1], n = new Uint8Array(4);
    new DataView(n.buffer).setUint32(0, this.count = ((this.count ?? Math.random() * 2 ** 31) + 1) >>> 0, true);
    const data = new Uint8Array(tail.data.length + 4); data.set(tail.data); data.set(n, tail.data.length);
    list[list.length - 1] = new TransactionInstruction({ programId: tail.programId, keys: tail.keys, data });
    const tx = new Transaction({ feePayer: this.me.publicKey, recentBlockhash: await this.blockhash() }).add(...list);
    tx.sign(this.me);
    return { sig: bs58(tx.signature), raw: tx.serialize(), labels };
  }
  async send(...ixs) {
    const { sig, raw, labels } = await this._build(ixs);
    this.onTx?.({ sig, labels, at: performance.now() });
    try { return await this.conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }); }
    catch (e) { this.invalidateBlockhash(); this.onDone?.(sig, 'not sent'); throw e; }
  }
  /** Arms signatureSubscribe before sending so confirmation resolves over WebSocket with zero polling on the happy path. */
  async sendAndConfirm(ixs, ms = 8000) {
    const list = Array.isArray(ixs) ? ixs : [ixs];
    const { sig, raw, labels } = await this._build(list);
    this.onTx?.({ sig, labels, at: performance.now() });
    const wait = this._watchSig(sig, ms);
    wait.promise.catch(() => {});
    const sent = this.conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })
      .catch(e => { wait.cancel(); this.invalidateBlockhash(); this.onDone?.(sig, 'not sent'); throw e; });
    sent.catch(() => {});
    return await Promise.race([wait.promise, sent.then(() => wait.promise)]);
  }
  confirm(sig, ms = 8000) { return this._watchSig(sig, ms).promise; }
  _watchSig(sig, ms) {
    let settled = false, sub = null, timer = null;
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      this._pending.delete(sig);
      if (!this._pending.size && this._poll) { clearInterval(this._poll); this._poll = null; }
      if (sub !== null) { const id = sub; sub = null; this.conn.removeSignatureListener(id).catch?.(() => {}); }
    };
    const finish = (err, status) => {
      if (settled) return; settled = true; cleanup();
      this.onDone?.(sig, err);
      if (err) {
        const msg = typeof err === 'string' ? err : JSON.stringify(err);
        if (/BlockhashNotFound/i.test(msg)) this.invalidateBlockhash();
        reject(new Error(msg));
      } else resolve(status);
    };
    const entry = { finish, at: Date.now() };
    this._pending.set(sig, entry);
    try {
      sub = this.conn.onSignature(sig, (res, ctx) => { sub = null; finish(res.err, { err: res.err, slot: ctx?.slot }); }, 'processed');
    } catch {}
    // Batched low-frequency fallback only if WebSocket does not deliver within 350ms.
    this._poll ??= setInterval(() => {
      const now = Date.now(), sigs = [...this._pending.entries()].filter(([, e]) => now - e.at >= 350).map(([s]) => s);
      if (!sigs.length) return;
      this.conn.getSignatureStatuses(sigs).then(r => r.value.forEach((v, i) => { if (v) this._pending.get(sigs[i])?.finish(v.err, v); })).catch(() => {});
    }, 400);
    timer = setTimeout(() => finish('timed out'), ms);
    return { promise, cancel: () => { if (settled) return; settled = true; cleanup(); } };
  }
  openKeys(target) {
    return [key(this.me.publicKey, false, true), key(this.world, true), key(this.player, true), key(target, true), key(VAULT, true), key(MAGIC)];
  }
  join(name) {
    const n = new Uint8Array(16); n.set(enc.encode(name).slice(0, 12));
    return ix('join', [key(this.me.publicKey, false, true), key(this.world, true), key(this.player, true), key(VAULT, true), key(MAGIC)], n);
  }
  openChunk(x, y, z) {
    return ix('open_chunk', this.openKeys(chunkKey(this.world, x, y, z)), i32(x, y, z));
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
  pile(name, at, ...data) { return ix(name, this.openKeys(at), ...data); }
  spill(deaths) { return this.pile('spill', pda('pile', this.worldBytes, this.meBytes, i32(deaths))); }
  leap(pos) { return this.act('leap', i32(...pos)); }
  say(text) { const t = enc.encode(text); return this.pile('say', pda('chat', this.worldBytes), i32(t.length), t); }
  openHerd(x, z) { return ix('open_herd', this.openKeys(herdKey(this.world, x, z)), i32(x, z)); }
  herd(name, x, z, ...data) { return ix(name, [key(this.me.publicKey, false, true), key(this.world), key(this.player, true), key(herdKey(this.world, x, z), true)], ...data); }
  act(name, ...data) { return ix(name, [key(this.me.publicKey, false, true), key(this.player, true)], ...data); }
  step(pos, yaw, pitch, held) { return this.act('step', i32(...pos), i16(yaw, pitch), Uint8Array.of(held)); }
  strike(target) { return ix('strike', [key(this.me.publicKey, false, true), key(this.player, true), key(target, true)]); }
  respawn() { return ix('respawn', [key(this.me.publicKey, false, true), key(this.world), key(this.player, true)]); }
}

export const PLAYER_LEN = 168, CHUNK_LEN = 4112, HERD_LEN = 176, PILE_LEN = 136, CHAT_LEN = 5136, AREA = 48;
/** The chat account, oldest message first. */
export function readChat(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), count = Number(d.getBigUint64(8, true)), n = Math.min(count, 32), text = (o, l) => new TextDecoder().decode(b.slice(o, o + l)).replace(/\0+$/, '');
  return { count, lines: Array.from({ length: n }, (_, i) => { const o = 16 + (count - n + i) % 32 * 160; return { owner: bs58(b.slice(o, o + 32)), hue: b[o + 3] / 255, name: text(o + 48, 12), text: text(o + 64, b[o + 60]) }; }) };
}
export function readHerd(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { cx: d.getInt32(0, true), cz: d.getInt32(4, true), mobs: Array.from({ length: 6 }, (_, i) => { const o = 32 + i * 24; return { pos: [0, 4, 8].map(k => d.getInt32(o + k, true) / 100), yaw: d.getInt16(o + 12, true) / 1000, kind: b[o + 14], hp: b[o + 15], hurt: d.getUint32(o + 16, true), bite: d.getUint32(o + 20, true) }; }) };
}
export function readPlayer(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    owner: new PublicKey(b.slice(0, 32)), pos: [56, 60, 64].map(o => d.getInt32(o, true)),
    yaw: d.getInt16(68, true), pitch: d.getInt16(70, true), hp: b[72], food: b[73], held: b[74],
    slot: Number(d.getBigUint64(32, true)), deaths: d.getUint32(76, true), name: new TextDecoder().decode(b.slice(80, 92)).replace(/\0+$/, ''),
    armor: b[75] === 2 ? [...b.slice(92, 96)] : [0, 0, 0, 0],
    inv: Array.from({ length: 36 }, (_, i) => [b[96 + i * 2], b[97 + i * 2]]),
  };
}
