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
export function beep() { try { if (ac().state === 'suspended') ac().resume(); tone(880, 0, 0.12); tone(1320, 0.1, 0.18); } catch {} }
let ringTimer = null;
export function startRing(outgoing = false) {
  stopRing();
  const once = () => { try { if (ac().state === 'suspended') ac().resume();
    if (outgoing) { tone(440, 0, 0.9, 0.06); tone(480, 0, 0.9, 0.06); }
    else { [0, 0.18, 0.36].forEach((t, i) => tone([784, 988, 1175][i], t, 0.22, 0.12, 'triangle')); [0.9, 1.08, 1.26].forEach((t, i) => tone([784, 988, 1175][i], t, 0.22, 0.12, 'triangle')); } } catch {} };
  once(); ringTimer = setInterval(once, outgoing ? 3000 : 2600);
}
export function stopRing() { clearInterval(ringTimer); ringTimer = null; }
export function endTone() { try { tone(480, 0, 0.25, 0.08); tone(380, 0.28, 0.35, 0.08); } catch {} }
