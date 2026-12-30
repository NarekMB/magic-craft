// Chat: every message is a transaction, and the last 32 live in an account on the rollup.
import { readChat } from './chain.js';
const $ = id => document.getElementById(id), SHOW = 10000, bytes = t => new TextEncoder().encode(t).length;
/** api: say(text) -> promise, ready(), on(), opened(), closed(), heard(), toast(text), me() */
export function chat(api) {
  let count = -1, open = false, sending = false; const log = $('chat-log'), form = $('chat-form'), input = $('chat-text');
  const row = (l, fresh) => { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = l.name || 'Player'; b.style.color = `hsl(${l.hue * 360},75%,74%)`; d.append(b, ' ' + l.text); if (fresh) { d.className = 'new'; setTimeout(() => d.classList.remove('new'), SHOW); } return d; };
  const close = () => { if (!open) return; open = false; form.hidden = true; $('chat').classList.remove('open'); input.blur(); api.closed(); };
  // Not a real form submit: the frame of a post on X blocks those.
  const send = async () => {
    const text = input.value.trim(); if (sending) return; if (!text) return close();
    sending = true; input.value = ''; close();
    try { await api.say(text); } catch (e) { api.toast(/6003/.test(e.message) ? 'Wait a moment before sending again' : 'Message not sent'); input.value ||= text; } finally { sending = false; }
  };
  // The program counts bytes, so accents and emoji use up more than one.
  input.oninput = () => { while (bytes(input.value) > 96) input.value = [...input.value].slice(0, -1).join(''); };
  form.onsubmit = e => { e.preventDefault(); send(); };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!e.repeat) send(); } if (e.code === 'Escape') { e.preventDefault(); close(); } };
  input.onblur = close;
  return {
    get open() { return open; }, close,
    show() { if (open || !api.ready()) return; if (!api.on()) return api.toast('Chat is off'); open = true; form.hidden = false; $('chat').classList.add('open'); api.opened(); input.focus(); log.scrollTop = log.scrollHeight; },
    reset() { count = -1; log.replaceChildren(); },
    account(data) {
      const c = readChat(data); if (c.count <= count) return; const first = count < 0, news = c.lines.slice(-(first ? 32 : Math.min(32, c.count - count))); count = c.count;
      for (const l of news) log.append(row(l, !first)); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight;
      if (!first && api.on() && news.some(l => l.owner !== api.me())) api.heard();
    },
  };
}
