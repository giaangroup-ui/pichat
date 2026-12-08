// Hiệu ứng tin nhắn (v0.8.0): phần nhỏ nằm trong bundle chính; phần phát hoạt ảnh (fx-play.js) chỉ tải khi cần.
export const EFFECTS = {
  love: { name: 'Yêu thương', icon: '💗', label: 'Yêu thương 💗' },
  petals: { name: 'Hoa rơi', icon: '🌸', label: 'Hoa rơi 🌸' },
  fireworks: { name: 'Pháo hoa', icon: '🎆', label: 'Pháo hoa 🎆' },
};
const ON = 'pichat-fx-on', PLAYED = 'pichat-fx-played', MAX_PLAYED = 300;
export const fxEnabled = () => { try { return localStorage.getItem(ON) !== '0'; } catch { return true; } };
export const setFxEnabled = (v) => { try { localStorage.setItem(ON, v ? '1' : '0'); } catch { /* bỏ qua */ } };
const playedList = () => { try { return JSON.parse(localStorage.getItem(PLAYED) || '[]'); } catch { return []; } };
export const wasPlayed = (id) => playedList().includes(id);
export function markPlayed(id) {
  const l = playedList(); if (l.includes(id)) return; l.push(id);
  try { localStorage.setItem(PLAYED, JSON.stringify(l.slice(-MAX_PLAYED))); } catch { /* bỏ qua */ }
}
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
const LOVE_RE = /(\b(anh|em|minh|vo|chong|bé|be)\s+yeu\s+(em|anh|vo|chong|minh|be)\b|\byeu\s+(em|anh|vo|chong)\b|\bnho\s+(em|anh)\b|\bthuong\s+(em|anh)\b|\bi\s*love\s*(you|u)\b|\blove\s+you\b|\bluv\s*u\b|[❤♥💕💖💗💘💝😘😍🥰💋])/u;
/** Văn bản có "mùi" yêu thương? → gợi ý (không bao giờ tự gửi hiệu ứng). */
export const looksLoving = (text) => { const t = String(text || ''); return t.length <= 400 && (LOVE_RE.test(fold(t).replace(/\s+/g, ' ')) || LOVE_RE.test(t)); };
