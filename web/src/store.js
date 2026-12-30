// localStorage, or plain memory where the browser blocks it (some browsers do inside a frame on another site).
const memory = new Map(); let real = null;
try { localStorage.setItem('magiccraft-test', '1'); localStorage.removeItem('magiccraft-test'); real = localStorage; } catch {}
export const store = { getItem: k => real ? real.getItem(k) : memory.get(k) ?? null, setItem: (k, v) => { try { real ? real.setItem(k, v) : memory.set(k, String(v)); } catch { memory.set(k, String(v)); } } };
