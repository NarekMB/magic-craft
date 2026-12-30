// Tab: a live list of every transaction, yours and everyone else's in this region.
import { PROGRAM } from './chain.js';
const $ = id => document.getElementById(id), NAME = { step: 'Move', say: 'Chat', mine: 'Mine', place: 'Place', craft: 'Craft', smelt: 'Smelt', arrange: 'Sort inventory', eat: 'Eat', hurt: 'Take damage', hunt: 'Hit creature', strike: 'Hit player', roam: 'Creatures move', open_herd: 'Load creatures', open_chunk: 'Open chunk', join: 'Join', respawn: 'Respawn', spill: 'Drop items', gather: 'Pick up items', leap: 'Teleport' };
const rows = new Map(), times = []; let link, total = 0, sub = null, poll = 0, open = false;
const label = l => { const main = l.filter(n => l.length === 1 || !['step', 'open_chunk'].includes(n)); return [...new Set(main)].map(n => NAME[n] ?? n).join(', '); };
function prune(now) { while (times.length && now - times[0] > 5000) times.shift(); }
function statusText(r) { return !r.done ? (r.other ? '' : 'sent') : r.err ? 'rejected' : r.ms != null ? r.ms + ' ms' : 'ok'; }
function makeRow(sig, r) {
  const a = document.createElement('a');
  a.href = `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(link.region.url)}`;
  a.target = '_blank'; a.rel = 'noreferrer';
  if (r.other) a.className = 'other';
  if (r.done) a.classList.add(r.err ? 'bad' : 'ok');
  a.append(...[r.text, sig.slice(0, 4) + '…' + sig.slice(-4), statusText(r)].map(t => Object.assign(document.createElement('span'), { textContent: t })));
  r.a = a; return a;
}
function add(sig, text, at, other = false) {
  if (rows.has(sig)) return rows.get(sig);
  const now = performance.now(), r = { text, at, other, done: false, err: null, ms: null, a: null };
  rows.set(sig, r); times.push(now); prune(now); total++;
  if (open) $('feed-list').prepend(makeRow(sig, r));
  if (rows.size > 60) { const [k, o] = rows.entries().next().value; o.a?.remove(); rows.delete(k); }
  return r;
}
function done(sig, err) {
  const r = rows.get(sig); if (!r || r.done) return;
  r.done = true; r.err = err; r.ms = r.at ? Math.round(performance.now() - r.at) : null;
  if (r.a) { r.a.classList.add(err ? 'bad' : 'ok'); r.a.lastChild.textContent = statusText(r); }
}
export function watch(l) { link = l; l.onTx = t => add(t.sig, label(t.labels), t.at); l.onDone = done; }
export function toggleFeed() {
  open = $('feed').hidden; $('feed').hidden = !open;
  if (open) {
    const frag = document.createDocumentFragment();
    for (const [sig, r] of [...rows.entries()].reverse()) frag.append(makeRow(sig, r));
    $('feed-list').replaceChildren(frag);
    const updateSum = () => { const now = performance.now(); prune(now); $('feed-sum').textContent = `${total} total, ${(times.length / 5).toFixed(1)} a second`; return now; };
    updateSum();
    sub = link.conn.onLogs(PROGRAM, e => {
      if (rows.has(e.signature)) { done(e.signature, e.err); return; }
      setTimeout(() => { add(e.signature, 'Another player', 0, true); done(e.signature, e.err); }, 60);
    }, 'processed');
    poll = setInterval(async () => {
      const now = updateSum();
      const stuck = [];
      for (const [s, r] of rows) {
        if (r.done) continue;
        if (r.at && now - r.at > 15000) done(s, 'lost');
        else if (r.at && now - r.at > 1500) stuck.push(s);
      }
      if (!stuck.length) return;
      const res = await link.conn.getSignatureStatuses(stuck).catch(() => null);
      res?.value.forEach((v, i) => { if (v) done(stuck[i], v.err); });
    }, 1000);
  } else {
    if (sub !== null) { link.conn.removeOnLogsListener(sub); sub = null; }
    clearInterval(poll); poll = 0;
    for (const r of rows.values()) r.a = null;
    $('feed-list').replaceChildren();
  }
}
