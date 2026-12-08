// Âm báo tổng hợp bằng WebAudio (không cần file âm thanh)
let ctx;
const ac = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
function tone(freq, start, dur, gain = 0.12, type = 'sine') {
  const c = ac(); const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, c.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, c.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05);
}
export function beep(vol = 0.8) { try { if (ac().state === 'suspended') ac().resume(); const g = 0.15 * Math.max(0.05, Math.min(1, vol)); tone(880, 0, 0.12, g); tone(1320, 0.1, 0.18, g); } catch {} }
let ringTimer = null;
let customRing = null; // cuộc gọi đến dùng âm người dùng chọn (Cài đặt → Thông báo → Âm thanh)
export const setIncomingRing = (fn) => { customRing = fn; };
export function startRing(outgoing = false) {
  stopRing();
  if (!outgoing && customRing) { const r = customRing(); if (r === 'off') return; if (r && r.stop) { ringStop = r.stop; return; } }
  const once = () => { try { if (ac().state === 'suspended') ac().resume();
    if (outgoing) { tone(440, 0, 0.9, 0.06); tone(480, 0, 0.9, 0.06); }
    else { [0, 0.18, 0.36].forEach((t, i) => tone([784, 988, 1175][i], t, 0.22, 0.12, 'triangle')); [0.9, 1.08, 1.26].forEach((t, i) => tone([784, 988, 1175][i], t, 0.22, 0.12, 'triangle')); } } catch {} };
  once(); ringTimer = setInterval(once, outgoing ? 3000 : 2600);
}
let ringStop = null;
export function stopRing() { clearInterval(ringTimer); ringTimer = null; try { ringStop?.(); } catch {} ringStop = null; }
export function endTone() { try { tone(480, 0, 0.25, 0.08); tone(380, 0.28, 0.35, 0.08); } catch {} }
