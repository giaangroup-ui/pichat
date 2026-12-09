/* PiChat service worker: vỏ app cache-first theo phiên bản, dữ liệu luôn đi mạng. */
const V = new URL(self.location).searchParams.get('v') || 'dev';
const CACHE = 'pichat-' + V;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './favicon.ico', './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/icon-192-red.png', './icons/icon-192-yellow.png', './icons/badge-mono.png']).catch(() => {}))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pichat-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.endsWith('version.json')) return;
  // mở app: ưu tiên bản mới từ mạng, nhưng mạng chậm (>1,5 giây) thì mở ngay từ bộ nhớ đệm — bản mới sẽ tự nạp sau (pwa.js)
  if (e.request.mode === 'navigate') { e.respondWith((async () => {
    const cached = await caches.match('./index.html');
    const net = fetch(e.request).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); } return r; });
    if (!cached) return net;
    return Promise.race([net.catch(() => cached), new Promise((res) => setTimeout(() => res(cached), 1500))]);
  })()); return; }
  if (/\/assets\/|\/icons\/|\/sounds\/|\/stickers\//.test(u.pathname)) e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); } return r; })));
});
// ── Web Push (tin nhắn / cuộc gọi đến / cuộc gọi nhỡ) ──
const IOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent);
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const focused = cs.some((c) => c.focused && c.visibilityState === 'visible');
    // app đang mở và đang xem → app tự hiện banner/màn hình gọi trong app. Riêng iOS bắt buộc mỗi lần đẩy phải hiện 1 thông báo
    // (không thì Safari huỷ đăng ký đẩy sau vài lần) → hiện thông báo im lặng rồi tự đóng.
    if (focused) { cs.forEach((c) => c.postMessage({ type: 'push', data: d })); if (!IOS) return; }
    const call = d.kind === 'call', missed = d.kind === 'missed';
    const level = d.level === 'red' || call || missed ? 'red' : 'yellow';
    const base = d.title || 'PiChat';
    const quiet = focused || d.sound === false;
    await self.registration.showNotification(level === 'red' && !call && !missed && !base.startsWith('🔴') ? '🔴 Gấp: ' + base : base, {
      body: d.body || 'Bạn có tin nhắn mới', tag: d.tag || 'pichat', renotify: true, timestamp: Date.now(),
      icon: 'icons/icon-192-' + level + '.png', badge: 'icons/badge-mono.png', data: { url: d.url || './', conv: d.conv || null, level, kind: d.kind || 'message', callId: d.callId || null },
      silent: quiet, requireInteraction: !focused && (call || missed || (level === 'red' && d.kind !== 'test')),
      vibrate: quiet ? undefined : call ? [500, 200, 500, 200, 500, 200, 500, 200, 500] : missed ? [250, 100, 250] : [120],
    });
    if (focused) { await new Promise((r) => setTimeout(r, call ? 8000 : 3000)); const l = await self.registration.getNotifications({ tag: d.tag || 'pichat' }); l.forEach((n) => n.close()); return; }
    try { if (self.navigator.setAppBadge) await self.navigator.setAppBadge(); } catch {}
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  const url = new URL(data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = cs.find((x) => x.url.startsWith(self.registration.scope)) || cs[0];
    if (c) { c.postMessage({ type: 'open', url, callId: data.callId || null, kind: data.kind || null }); try { await c.focus(); } catch {} return; }
    await self.clients.openWindow(url);
  })());
});
