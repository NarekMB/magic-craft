// How many people are on each server, read straight from its rollup while the start screen is open.
import { PROGRAM, PLAYER_LEN } from './chain.js';
const ask = async (url, method, params) => (await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6000) })).json()).result;
/** Players whose last move or check-in was under 20 seconds ago, at about 100 slots a second. */
export async function online(url) {
  const [slot, all] = await Promise.all([ask(url, 'getSlot', [{ commitment: 'processed' }]), ask(url, 'getProgramAccounts', [PROGRAM.toBase58(), { commitment: 'processed', encoding: 'base64', filters: [{ dataSize: PLAYER_LEN }], dataSlice: { offset: 32, length: 8 } }])]);
  return all.filter(a => { const b = Uint8Array.from(atob(a.account.data[0]), c => c.charCodeAt(0)); return slot - Number(new DataView(b.buffer).getBigUint64(0, true)) < 2000; }).length;
}
/** servers: [{ url, count(n) }]. Asks again every 8 seconds. A server that does not answer keeps its last number. */
export function watchOnline(servers, open) {
  for (const s of servers) { const go = async () => { if (open() && !document.hidden) await online(s.url).then(s.count, () => {}); setTimeout(go, 8000); }; go(); }
}
