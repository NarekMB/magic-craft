// Tab: a live list of every transaction, yours and everyone else's in this region.
import { PROGRAM } from './chain.js';
const $ = id => document.getElementById(id), NAME = { step: 'Move', mine: 'Mine', place: 'Place', craft: 'Craft', smelt: 'Smelt', arrange: 'Sort inventory', eat: 'Eat', hurt: 'Take damage', hunt: 'Hit creature', strike: 'Hit player', roam: 'Creatures move', open_herd: 'Load creatures', open_chunk: 'Open chunk', join: 'Join', respawn: 'Respawn', spill: 'Drop items', gather: 'Pick up items', leap: 'Teleport' };
const rows = new Map(), times = []; let link, total = 0, sub = null, poll = 0;
const label = l => { const main = l.filter(n => l.length === 1 || !['step', 'open_chunk'].includes(n)); return [...new Set(main)].map(n => NAME[n] ?? n).join(', '); };
function add(sig, text, at, other) {
  if (rows.has(sig)) return rows.get(sig); const a = document.createElement('a'); a.href = `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(link.region.url)}`; a.target = '_blank'; a.rel = 'noreferrer'; if (other) a.className = 'other';
  a.append(...[text, sig.slice(0, 4) + '…' + sig.slice(-4), other ? '' : 'sent'].map(t => Object.assign(document.createElement('span'), { textContent: t }))); const r = { a, at, done: false }; rows.set(sig, r); times.push(performance.now()); total++; $('feed-list').prepend(a);
  if (rows.size > 60) { const [k, o] = rows.entries().next().value; o.a.remove(); rows.delete(k); } return r;
}
function done(sig, err) { const r = rows.get(sig); if (!r || r.done) return; r.done = true; r.a.classList.add(err ? 'bad' : 'ok'); r.a.lastChild.textContent = err ? 'rejected' : r.at ? Math.round(performance.now() - r.at) + ' ms' : 'ok'; }
export function watch(l) { link = l; l.onTx = t => add(t.sig, label(t.labels), t.at); l.onDone = done; }
export function toggleFeed() {
  const on = $('feed').hidden; $('feed').hidden = !on;
  if (on) { sub = link.conn.onLogs(PROGRAM, e => { setTimeout(() => { add(e.signature, 'Another player', 0, true); done(e.signature, e.err); }, 60); }, 'processed');
    poll = setInterval(async () => { const open = [...rows].filter(([, r]) => !r.done).map(([s]) => s), now = performance.now(); while (times.length && now - times[0] > 5000) times.shift(); $('feed-sum').textContent = `${total} total, ${(times.length / 5).toFixed(1)} a second`; if (!open.length) return; const s = await link.conn.getSignatureStatuses(open).catch(() => null); s?.value.forEach((v, i) => { if (v) done(open[i], v.err); else if (now - rows.get(open[i])?.at > 15000) done(open[i], 'lost'); }); }, 400);
  } else { link.conn.removeOnLogsListener(sub); clearInterval(poll); }
}
