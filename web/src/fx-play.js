// Phát hiệu ứng: lớp nền hồng mờ dần + hạt emoji (💋🌹🌸💗). Chỉ dùng transform/opacity (GPU), tối đa MAX hạt, chạm bất kỳ đâu để bỏ qua.
import { reducedMotion } from './effects.js';
const DURATION = { love: 5600, petals: 5200, fireworks: 4800 };
const SETS = { love: ['💋', '🌹', '🌸', '💗', '❤️', '💕', '🌷'], petals: ['🌸', '🌺', '🌼', '🌸', '🌷'], fireworks: ['✨', '🎆', '🎇', '⭐', '✨'] };
let cur = null;
export function stopEffect(immediate = true) {
  if (!cur) return; const c = cur; cur = null; clearTimeout(c.t);
  c.off?.(); if (immediate) c.root.remove(); else { c.root.classList.add('fx-out'); setTimeout(() => c.root.remove(), 300); }
}
export function playEffect(kind, host, { onEnd } = {}) {
  if (!SETS[kind] || !host) return null;
  stopEffect();
  const reduced = reducedMotion();
  const small = innerWidth < 700 || (navigator.hardwareConcurrency || 4) <= 4;
  const MAX = reduced ? 0 : small ? 16 : 26;
  const dur = reduced ? 2600 : DURATION[kind];
  const rect = host.getBoundingClientRect(); const W = rect.width, H = rect.height;
  const root = document.createElement('div'); root.className = `fx-layer fx-${kind}` + (reduced ? ' fx-reduced' : ''); root.style.setProperty('--fx-dur', dur + 'ms');
  const bg = document.createElement('div'); bg.className = 'fx-bg'; root.append(bg);
  const parts = document.createElement('div'); parts.className = 'fx-parts'; root.append(parts);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const mk = (txt, cls, vars) => { const s = document.createElement('span'); s.className = 'fx-p ' + cls; s.textContent = txt; for (const [k, v] of Object.entries(vars)) s.style.setProperty(k, v); parts.append(s); return s; };
  if (MAX) {
    const set = SETS[kind];
    if (kind === 'love') {
      mk('💋', 'fx-kiss', { '--cx': W / 2 + 'px', '--cy': H * 0.42 + 'px' });
      for (let i = 0; i < MAX; i++) mk(set[i % set.length], 'fx-rise', { '--x': rnd(2, 96) + '%', '--dx': rnd(-60, 60) + 'px', '--h': H + 80 + 'px', '--s': rnd(0.8, 1.7).toFixed(2), '--r': rnd(-40, 40) + 'deg', '--d': rnd(2600, 4000) + 'ms', '--delay': rnd(0, 1900) + 'ms' });
    } else if (kind === 'petals') {
      for (let i = 0; i < MAX; i++) mk(set[i % set.length], 'fx-fall', { '--x': rnd(2, 96) + '%', '--dx': rnd(-90, 90) + 'px', '--h': H + 80 + 'px', '--s': rnd(0.8, 1.5).toFixed(2), '--r': rnd(-220, 220) + 'deg', '--d': rnd(3200, 4400) + 'ms', '--delay': rnd(0, 1600) + 'ms' });
    } else {
      const bursts = 3, per = Math.floor(MAX / bursts);
      for (let b = 0; b < bursts; b++) {
        const cx = rnd(0.2, 0.8) * W, cy = rnd(0.2, 0.55) * H, delay = b * 900 + rnd(0, 250);
        for (let i = 0; i < per; i++) { const a = (i / per) * Math.PI * 2, r = rnd(60, 130); mk(set[i % set.length], 'fx-burst', { '--cx': cx + 'px', '--cy': cy + 'px', '--dx': Math.cos(a) * r + 'px', '--dy': Math.sin(a) * r + 'px', '--s': rnd(0.9, 1.5).toFixed(2), '--d': rnd(1300, 1800) + 'ms', '--delay': delay + 'ms' }); }
      }
    }
  }
  host.append(root);
  const end = () => { if (cur?.root !== root) return; stopEffect(); onEnd?.(); };
  const skip = (e) => { e.preventDefault(); e.stopPropagation(); stopEffect(false); onEnd?.(); };
  const key = (e) => { if (e.key === 'Escape') skip(e); };
  const off = () => { removeEventListener('pointerdown', skip, true); removeEventListener('keydown', key, true); };
  setTimeout(() => { if (cur?.root === root) { addEventListener('pointerdown', skip, true); addEventListener('keydown', key, true); } }, 250);
  cur = { root, off, t: setTimeout(end, dur + 150) };
  return { stop: () => stopEffect(false) };
}
