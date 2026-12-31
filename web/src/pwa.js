/** PWA: service worker theo phiên bản, nút cài app, tự cập nhật âm thầm khi có bản mới. */
import { isNativeAndroid } from './native.js';
export function initPwa() {
  if (isNativeAndroid()) return;
  const CUR = __APP_VERSION__;
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; window.__pichatInstall = async () => { deferred.prompt(); try { await deferred.userChoice; } catch {} deferred = null; window.__pichatInstall = null; document.getElementById('install-btn')?.setAttribute('hidden', ''); }; document.getElementById('install-btn')?.removeAttribute('hidden'); });
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isIos && !standalone) window.__pichatInstall = () => alert('Cài PiChat trên iPhone: mở bằng Safari → nút Chia sẻ → «Thêm vào MH chính».');
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  addEventListener('load', () => navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(CUR), { scope: './' }).catch(() => {}));
  async function check() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
      const j = await r.json(); if (!j.v || j.v === CUR) return;
      if (document.getElementById('call-overlay')) return; // không tự tải lại khi đang gọi
      if (sessionStorage.getItem('pichat-upd') === j.v) return;
      sessionStorage.setItem('pichat-upd', j.v);
      const go = () => { if (!window.__pichatReloaded) { window.__pichatReloaded = true; location.reload(); } };
      navigator.serviceWorker.addEventListener('controllerchange', go);
      try { const reg = await navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(j.v), { scope: './' }); await reg.update(); } catch {}
      setTimeout(go, 8000);
    } catch {}
  }
  setTimeout(check, 5000); setInterval(check, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
}
