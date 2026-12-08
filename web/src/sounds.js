// Âm báo tuỳ chỉnh (kiểu Zalo): âm riêng cho tin gấp / tin thường / cuộc gọi, âm lượng, nghe thử, tệp của tôi.
// Lưu trên thiết bị (localStorage). Trong app Windows, chỉ trang web phát âm (app Windows không phát thêm) → không bị kêu 2 lần.
import { beep } from './sound.js';

export const SOUNDS = [
  { id: 'pichat', name: 'PiChat (mặc định)' },
  { id: 'ting', name: 'Ting' }, { id: 'pop', name: 'Bóp' }, { id: 'giot-nuoc', name: 'Giọt nước' }, { id: 'chuong-gio', name: 'Chuông gió' }, { id: 'hai-not', name: 'Hai nốt' },
  { id: 'bao-dong', name: 'Báo động' }, { id: 'don-dap', name: 'Dồn dập' }, { id: 'coi', name: 'Còi' }, { id: 'chuong-gap', name: 'Chuông gấp' },
  { id: 'reo-co-dien', name: 'Reo cổ điển' }, { id: 'marimba', name: 'Marimba' },
];
export const SLOTS = { urgent: 'Tin gấp (khẩn cấp, @nhắc, gọi nhỡ)', normal: 'Tin thường', call: 'Cuộc gọi đến' };
const DEF = { urgent: 'bao-dong', normal: 'ting', call: 'pichat', volume: 0.8 };
const KEY = 'pichat-sound-prefs', CKEY = (slot) => 'pichat-sound-custom-' + slot;
export const MAX_CUSTOM = 1.5 * 1024 * 1024;

export function getSoundPrefs() {
  try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) || '{}') || {}) }; } catch { return { ...DEF }; }
}
export function setSoundPrefs(patch) { const p = { ...getSoundPrefs(), ...patch }; localStorage.setItem(KEY, JSON.stringify(p)); return p; }
export const customName = (slot) => { try { return JSON.parse(localStorage.getItem(CKEY(slot)) || 'null')?.name || null; } catch { return null; } };
const customUrl = (slot) => { try { return JSON.parse(localStorage.getItem(CKEY(slot)) || 'null')?.data || null; } catch { return null; } };

/** lưu tệp âm thanh của người dùng (mp3/wav/ogg ≤ 1,5 MB) cho một loại */
export function setCustomSound(slot, file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Chưa chọn tệp'));
    if (!/^audio\//.test(file.type) && !/\.(mp3|wav|ogg|m4a)$/i.test(file.name)) return reject(new Error('Chỉ nhận tệp âm thanh .mp3, .wav, .ogg, .m4a'));
    if (file.size > MAX_CUSTOM) return reject(new Error('Tệp quá lớn (tối đa 1,5 MB)'));
    const r = new FileReader();
    r.onload = () => { try { localStorage.setItem(CKEY(slot), JSON.stringify({ name: file.name, data: r.result })); setSoundPrefs({ [slot]: 'custom' }); resolve(file.name); } catch { reject(new Error('Không đủ chỗ lưu tệp trên thiết bị')); } };
    r.onerror = () => reject(new Error('Không đọc được tệp')); r.readAsDataURL(file);
  });
}

let muteUntil = 0; // app Windows: "Tắt tiếng 1 giờ" ở khay hệ thống
export const setMuteUntil = (t) => { muteUntil = Number(t) || 0; };
export const isMuted = () => Date.now() < muteUntil;

const srcOf = (slot, id) => (id === 'custom' ? customUrl(slot) : SOUNDS.some((s) => s.id === id) && id !== 'pichat' ? `sounds/${id}.wav` : null);
let lastPlay = 0, current = null;

/** phát âm cho loại slot ('urgent'|'normal'|'call'). force = nghe thử (bỏ qua tắt tiếng). Trả về true nếu đã phát. */
export async function playSound(slot, { force = false, id = null, loop = false } = {}) {
  const p = getSoundPrefs(); const sid = id || p[slot];
  if (!force && (isMuted() || sid === 'off')) return false;
  if (sid === 'off') return false;
  const now = Date.now(); if (!force && !loop && now - lastPlay < 700) return false; // chống kêu dồn khi nhiều tin cùng lúc
  lastPlay = now;
  window.__pichatSoundLog?.push({ slot, id: sid, volume: p.volume, t: now });
  const src = srcOf(slot, sid);
  if (!src) { beep(p.volume); return true; }
  try {
    stopSound();
    const a = new Audio(src); a.volume = Math.max(0, Math.min(1, Number(p.volume))); a.loop = loop; current = a;
    await a.play(); return true;
  } catch { beep(p.volume); return true; }
}
export function stopSound() { try { current?.pause(); } catch { /* bỏ qua */ } current = null; }
