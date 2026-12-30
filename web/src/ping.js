// Real round trip to each server, measured while the start screen is open: one tiny message there and back.
const middle = a => [...a].sort((x, y) => x - y)[a.length >> 1];
/** servers: [{ url, show(ms | null), best(on) }]. Runs until open() is false. */
export function pingAll(servers, open) {
  const now = servers.map(() => null), rank = () => { const ok = now.filter(v => v !== null); servers.forEach((s, i) => s.best(ok.length > 1 && now.every((v, k) => v !== null || k !== i) && now[i] === Math.min(...ok))); };
  servers.forEach((s, i) => {
    let times = [], fails = 0; const set = v => { now[i] = v; s.show(v); rank(); };
    const dial = () => {
      if (!open()) return; const w = new WebSocket(s.url.replace('https', 'wss')); let at = 0, id = 0, next = 0, late = 0;
      const send = () => { if (!open()) return w.close(); if (document.hidden) { next = setTimeout(send, 1000); return; } at = performance.now(); late = setTimeout(() => w.close(), 5000); w.send(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'slotUnsubscribe', params: [0] })); };
      w.onopen = send; w.onmessage = () => { clearTimeout(late); fails = 0; times = [...times, performance.now() - at].slice(-5); set(Math.max(1, Math.round(middle(times)))); next = setTimeout(send, times.length < 3 ? 150 : 1500); };
      w.onclose = () => { clearTimeout(next); clearTimeout(late); if (!open()) return; times = []; if (++fails > 1) set(null); setTimeout(dial, 2000); };
    }; dial();
  });
}
