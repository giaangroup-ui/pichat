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
// ── Web Push (tin nhắn / cuộc gọi đến) ──
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // app đang mở và đang xem → app tự hiện banner trong app, không bật popup hệ thống
    if (cs.some((c) => c.focused && c.visibilityState === 'visible')) { cs.forEach((c) => c.postMessage({ type: 'push', data: d })); return; }
    const call = d.kind === 'call';
    const level = d.level === 'red' || call ? 'red' : 'yellow';
    const base = d.title || 'PiChat';
    await self.registration.showNotification(level === 'red' && !call && !base.startsWith('🔴') ? '🔴 Gấp: ' + base : base, {
      body: d.body || 'Bạn có tin nhắn mới', tag: d.tag || 'pichat', renotify: true,
      icon: 'icons/icon-192-' + level + '.png', badge: 'icons/badge-mono.png', data: { url: d.url || './', conv: d.conv || null, level },
      silent: d.sound === false, requireInteraction: call || (level === 'red' && d.kind !== 'test'), vibrate: d.sound === false ? undefined : call ? [400, 150, 400, 150, 400] : [120],
    });
    try { if (self.navigator.setAppBadge) await self.navigator.setAppBadge(); } catch {}
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = cs.find((x) => x.url.startsWith(self.registration.scope)) || cs[0];
    if (c) { c.postMessage({ type: 'open', url }); try { await c.focus(); } catch {} return; }
    await self.clients.openWindow(url);
  })());
});
