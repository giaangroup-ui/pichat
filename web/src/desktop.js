// Cầu nối với app PiChat cho Windows (Electron). preload.js của app gắn window.pichatDesktop.
// Web gửi trạng thái chấm màu {level, count} và tin mới {urgent}; app lo biểu tượng khay, nháy, nháy nút taskbar, thông báo Windows.
export const DOWNLOAD_URL = 'https://github.com/giaangroup-ui/pichat/releases/latest/download/PiChat-Setup.exe';
export const RELEASES_URL = 'https://github.com/giaangroup-ui/pichat/releases/latest';
export const desktop = () => (typeof window !== 'undefined' && window.pichatDesktop && typeof window.pichatDesktop.update === 'function' ? window.pichatDesktop : null);
export const isDesktop = () => !!desktop();
const isWindows = () => /Windows/i.test(navigator.userAgent);
export const showDownload = () => !isDesktop() && !/Android|iPhone|iPad/i.test(navigator.userAgent);
export const onWindows = isWindows;
let lastKey = '';
export function sendStatus(level, count) {
  const d = desktop(); if (!d) return;
  const key = level + ':' + count; if (key === lastKey) return; lastKey = key;
  try { d.update({ level, count }); } catch { /* bỏ qua */ }
}
export function sendNewMessage(info) { const d = desktop(); if (!d) return false; try { d.newMessage(info); return true; } catch { return false; } }
export function initDesktop({ openConv, setMute }) {
  const d = desktop(); if (!d) return;
  document.documentElement.classList.add('in-desktop');
  d.onOpenConv?.((id) => { if (id) openConv(id); });
  d.onMute?.((until) => { setMute(until); document.documentElement.dataset.mute = String(until || 0); });
  try { d.ready?.({ version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev' }); } catch { /* bỏ qua */ }
}
