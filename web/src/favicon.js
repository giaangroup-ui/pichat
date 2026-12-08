// Favicon động: logo PiChat + chấm màu (có số) ở góc dưới phải
import { DOT_COLORS } from './status.js';
const logo = new Image(); let loaded = false;
const wait = new Promise((res) => { logo.onload = () => { loaded = true; res(); }; logo.onerror = () => res(); logo.src = 'icons/icon-192.png'; });
let last = '';
export async function setFavicon(level, count = 0, enabled = true) {
  const key = `${enabled ? level : 'off'}:${count}`; if (key === last) return; last = key;
  await wait; if (!loaded) return;
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  x.drawImage(logo, 0, 0, S, S);
  if (enabled) {
    const r = 19, cx = S - r - 1, cy = S - r - 1;
    x.beginPath(); x.arc(cx, cy, r + 3, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = DOT_COLORS[level]; x.fill();
    if (level !== 'green' && count > 0) {
      const t = count > 99 ? '99+' : String(count);
      x.fillStyle = level === 'yellow' ? '#3e2f00' : '#fff'; x.font = `bold ${t.length > 2 ? 17 : 24}px system-ui, sans-serif`;
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, cx, cy + 1);
    }
  }
  const url = cv.toDataURL('image/png');
  document.querySelectorAll('link[rel~="icon"]').forEach((l) => l.remove());
  const l = document.createElement('link'); l.rel = 'icon'; l.type = 'image/png'; l.href = url; document.head.append(l);
  document.documentElement.dataset.dot = enabled ? level : 'off';
}
