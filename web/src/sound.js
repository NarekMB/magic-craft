// Every sound is synthesised here. No recordings.
let ac, master, music, noise; const vol = { sound: .8, music: .35 };
export const setVolume = (k, v) => { vol[k] = v; if (!ac) return; master.gain.value = vol.sound; music.gain.value = vol.music * .5; };
export function wake() {
  if (ac) { ac.resume(); return; }
  ac = new AudioContext(); master = ac.createGain(); music = ac.createGain(); const lim = ac.createDynamicsCompressor(); master.connect(lim); lim.connect(ac.destination);
  const echo = ac.createDelay(1); echo.delayTime.value = .42; const fb = ac.createGain(); fb.gain.value = .42; music.connect(ac.destination); music.connect(echo); echo.connect(fb); fb.connect(echo); fb.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  setVolume('sound', vol.sound); wind(); setTimeout(tune, 6000);
}
const vary = (v, a = .12) => v * (1 + (Math.random() * 2 - 1) * a);
/** Filtered noise burst: the grain of footsteps, digging and breaking. */
function puff(f, q, len, gain, type = 'bandpass', at = 0, out = master) {
  const t = ac.currentTime + at, s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; b.type = type; b.frequency.value = vary(f); b.Q.value = q;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .004); g.gain.exponentialRampToValueAtTime(.0008, t + len); s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 1.5); s.stop(t + len + .02);
}
function tone(f0, f1, len, gain, type = 'sine', at = 0, out = master) {
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len + .02);
}
const MAT = b => [7, 32, 34, 28, 29, 30, 22, 1, 27, 15].includes(b) ? 'grass' : [6, 8, 17, 31, 33, 35, 36, 52, 53, 16].includes(b) ? 'wood' : [4, 38, 2, 41].includes(b) ? 'sand' : [5, 50].includes(b) ? 'snow' : [44, 45, 46, 47, 37].includes(b) ? 'cloth' : [20, 49].includes(b) ? 'glass' : [24, 25, 26].includes(b) ? 'metal' : 'stone';
const HIT = {
  grass: (g, l) => { puff(2600, .7, .09 * l, .3 * g); puff(900, .8, .07 * l, .25 * g); }, wood: (g, l) => { tone(vary(190), 110, .08 * l, .35 * g, 'triangle'); puff(700, 2, .06 * l, .35 * g); },
  sand: (g, l) => { puff(1500, .5, .12 * l, .33 * g); puff(420, .7, .08 * l, .28 * g); }, snow: (g, l) => { puff(3300, 1.4, .1 * l, .22 * g); puff(1100, 2, .12 * l, .25 * g, 'bandpass', .02); },
  cloth: (g, l) => puff(480, .6, .11 * l, .45 * g, 'lowpass'), glass: (g, l) => { tone(vary(2100), 1500, .1 * l, .1 * g); puff(5200, 2, .07 * l, .2 * g); },
  metal: (g, l) => { tone(vary(880), 840, .22 * l, .12 * g, 'triangle'); puff(2600, 3, .05 * l, .2 * g); }, stone: (g, l) => { puff(1050, 1.3, .06 * l, .5 * g); tone(vary(240), 130, .05 * l, .2 * g, 'square'); },
};
const calls = {
  step: b => HIT[MAT(b)](.32, .9), dig: b => HIT[MAT(b)](.5, 1), place: b => { HIT[MAT(b)](.9, 1.1); tone(150, 90, .07, .25); },
  smash: b => { const m = MAT(b); for (let i = 0; i < 4; i++) setTimeout(() => HIT[m](.8 - i * .16, 1.3), i * 32); if (m === 'glass') for (let i = 0; i < 7; i++) tone(vary(3000, .5), 1800, .16, .07, 'sine', i * .03); },
  pop: () => tone(vary(520), 1100, .07, .16), click: () => { puff(2200, 3, .025, .3); tone(700, 500, .03, .1, 'square'); }, slot: () => puff(1500, 2, .03, .12), craft: () => { HIT.wood(.8, 1); tone(520, 780, .1, .12, 'triangle', .06); },
  fuel: () => { puff(500, .5, .5, .3, 'lowpass'); puff(2500, 1, .2, .12, 'bandpass', .05); }, eat: () => { for (let i = 0; i < 4; i++) puff(1300, 1.5, .07, .35, 'bandpass', i * .13); tone(180, 120, .12, .2, 'sine', .55); },
  hurt: () => { tone(330, 150, .18, .35, 'sawtooth'); puff(600, 1, .1, .4); }, land: () => { puff(260, .6, .16, .7, 'lowpass'); tone(110, 55, .12, .5); }, splash: () => { puff(900, .4, .5, .35); puff(2600, .6, .35, .15, 'bandpass', .05); },
  swing: () => puff(700, .8, .13, .1), swim: () => puff(620, .6, .3, .12), whack: () => { puff(420, .8, .1, .7); tone(150, 70, .1, .4); }, die: () => { tone(300, 60, .7, .35, 'sawtooth'); puff(400, .5, .5, .3); }, rise: () => [392, 523, 659].forEach((f, i) => tone(f, f, .5, .14, 'triangle', i * .1)),
  throw: () => { puff(1100, .7, .16, .16); tone(500, 900, .12, .06); }, warp: () => { tone(900, 180, .35, .22, 'triangle'); tone(1350, 240, .3, .1, 'sine', .04); puff(1800, 1, .25, .15); },
  mob1: () => { for (let i = 0; i < 3; i++) tone(vary(300), 240, .16, .13, 'triangle', i * .12); }, mob2: () => { tone(vary(150), 95, .16, .22, 'sawtooth'); tone(vary(180), 100, .12, .16, 'sawtooth', .2); }, mob3: () => { tone(vary(85), 55, 1.1, .3, 'sawtooth'); tone(vary(89), 50, 1.1, .2, 'square'); puff(300, 4, 1, .25); },
};
/** Plays a named sound, fading with distance in blocks. */
export function play(name, arg, dist = 0) {
  if (!ac || ac.state !== 'running') return; const keep = master;
  if (dist > 2) { const f = Math.max(0, 1 - dist / 22); if (!f) return; const g = ac.createGain(); g.gain.value = f * f; g.connect(keep); master = g; }
  try { calls[name](arg); } finally { master = keep; }
}
let air, airGain;
function wind() { air = ac.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 320; airGain = ac.createGain(); airGain.gain.value = .02; const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(air).connect(airGain).connect(master); s.start(); }
let nextCall = 0;
/** Birds by day, only wind by night, a low hum underground. */
export function ambience({ sky, night, wet, high }) {
  if (!ac || ac.state !== 'running') return; const t = ac.currentTime;
  airGain.gain.setTargetAtTime(wet ? .1 : sky ? .02 + high * .05 : .03, t, .8); air.frequency.setTargetAtTime(wet ? 180 : sky ? 380 + Math.sin(t / 5) * 160 : 110, t, .8);
  if (t < nextCall || wet) return; nextCall = t + 1.5 + Math.random() * (night ? 2 : 7);
  if (!sky) { if (Math.random() < .3) { tone(vary(1300), 700, .09, .07); tone(vary(900), 500, .12, .03, 'sine', .22); } return; }
  if (!night) { const f = 2200 + Math.random() * 1500; for (let i = 0; i < 2 + Math.random() * 4; i++) tone(vary(f, .1), vary(f * 1.25, .1), .08, .03, 'sine', i * .13); }
}
// A slow original melody that wanders a pentatonic scale over soft fifths.
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16]; let at = 3;
function note(m, len, gain, when) { const f = 220 * 2 ** (m / 12); tone(f, f, len, gain, 'sine', when, music); tone(f * 2, f * 2, len * .5, gain * .28, 'sine', when, music); tone(f * 3, f * 3, len * .2, gain * .1, 'triangle', when, music); }
function tune() {
  let t = 0; if (ac.state === 'running' && vol.music > 0) for (let bar = 0; bar < 8; bar++) { const root = [0, -3, -7, -5][bar % 4]; note(root - 12, 5, .3, t); note(root - 5, 4.5, .16, t + .05);
    for (let k = 0; k < 4; k++) { if (Math.random() < .62) { at = Math.max(0, Math.min(7, at + Math.round(Math.random() * 4 - 2))); note(SCALE[at], 2.6, .2, t + k * .95 + Math.random() * .04); } } t += 3.8; }
  setTimeout(tune, (t + 35 + Math.random() * 50) * 1000);
}
