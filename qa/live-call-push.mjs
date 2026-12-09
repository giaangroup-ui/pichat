/** v0.9.1 thông báo cuộc gọi trên trang thật (2 tài khoản test, Chrome thật + service worker + push thật qua FCM):
 *  tự đăng ký đẩy khi mở app · cuộc gọi đến khi đóng app → thông báo "📞 X đang gọi thoại" (requireInteraction, rung) · cuộc gọi nhỡ thay thông báo cũ ·
 *  mở app từ thông báo → màn hình nhận cuộc gọi / báo nhỡ · app mở ở màn hình khác → popup + chuông · thiết bị chưa bật → banner nhắc.
 *  Chạy: PICHAT_ENV=/home/box/pichat-secrets/env node qa/live-call-push.mjs [--new]  (--new: yêu cầu Edge Function đã triển khai bản có 'missed') */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV || '/home/box/pichat-secrets/env', 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const NEW = process.argv.includes('--new');
const SITE = 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const FN = env.VITE_SUPABASE_URL + '/functions/v1/pichat-push';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const hook = async (body) => { const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pichat-secret': env.PICHAT_PUSH_WEBHOOK_SECRET }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, userDataDir: fs.mkdtempSync('/tmp/pichat-cp-'), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = b.defaultBrowserContext();
await ctx.overridePermissions(new URL(SITE).origin, ['notifications']);
const notifs = (p) => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return (await r.getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, requireInteraction: n.requireInteraction, vibrate: n.vibrate, silent: n.silent, data: n.data })); });
const clearNotifs = (p) => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; (await r.getNotifications()).forEach((n) => n.close()); });
const waitNotif = async (p, fn, secs = 25) => { let l = []; for (let i = 0; i < secs; i++) { l = await notifs(p); const f = l.find(fn); if (f) return f; await sleep(1000); } return null; };
const open = async (url = SITE, c = ctx) => { const p = await c.newPage(); await p.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true }); await p.goto(url, { waitUntil: 'networkidle0' }); return p; };
let A, B2, conv, call1;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-callpush-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Gọi Thử An' : 'Gọi Thử Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  conv = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data;
  await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Chào Bình' });

  await step('trang thật chạy ≥ 0.9.2', async () => { const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.(9\.[2-9]|\d\d)/.test(v.v) || /^[1-9]/.test(v.v), 'version ' + v.v); });

  // Bình mở app (đã cho phép thông báo nhưng CHƯA có đăng ký) → app phải tự đăng ký đẩy, không cần bấm gì
  B2 = await open();
  await B2.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
  await B2.reload({ waitUntil: 'networkidle0' }); await B2.waitForSelector('.conv-item', { timeout: 20000 });
  await step('mở app → tự đăng ký đẩy (push_subscriptions có dòng, không cần bấm nút)', async () => {
    let row; for (let i = 0; i < 30 && !row; i++) { await sleep(1000); row = (await admin.from('push_subscriptions').select('endpoint').eq('user_id', users.b)).data?.[0]; }
    assert(row && /^https:\/\//.test(row.endpoint), 'không tự đăng ký'); await sleep(8000);
  });

  await step('service worker: push "call" (định dạng mới) → thông báo "📞 … đang gọi", tag riêng, requireInteraction, rung; "missed" thay đúng thông báo đó', async () => {
    await B2.close(); B2 = await open(SITE + 'version.json'); // trang không phải app → không có client "focused" của app
    const cdp = await B2.createCDPSession(); await cdp.send('ServiceWorker.enable');
    const regs = []; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations));
    await B2.goto(SITE, { waitUntil: 'networkidle0' }); await sleep(1500);
    const reg = regs.find((x) => x.scopeURL.startsWith(SITE)); assert(reg, 'không thấy registration');
    const send = (d) => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(SITE).origin, registrationId: reg.registrationId, data: JSON.stringify(d) });
    await B2.evaluate(() => document.body.innerHTML = ''); await B2.goto('about:blank'); await sleep(500);
    const P = await open(SITE + 'icons/icon-192.png'); await clearNotifs(P);
    await send({ kind: 'call', conv, callId: 'fake1', tag: 'call-fake1', url: `./?call=fake1#/c/${conv}`, sound: true, level: 'red', title: '📞 Gọi Thử An đang gọi thoại', body: 'Chạm để mở PiChat và trả lời cuộc gọi' });
    const n = await waitNotif(P, (x) => x.tag === 'call-fake1', 10); assert(n, 'SW không hiện thông báo gọi');
    assert(n.title === '📞 Gọi Thử An đang gọi thoại', n.title); assert(n.requireInteraction === true, 'thiếu requireInteraction'); assert(n.vibrate?.length >= 5, 'thiếu rung'); assert(n.data.callId === 'fake1', 'thiếu callId');
    await send({ kind: 'missed', conv, callId: 'fake1', tag: 'call-fake1', url: `./?call=fake1#/c/${conv}`, sound: true, level: 'red', title: 'Cuộc gọi nhỡ từ Gọi Thử An', body: 'Cuộc gọi thoại lúc 17:45 (giờ Việt Nam)' });
    const m = await waitNotif(P, (x) => x.title.startsWith('Cuộc gọi nhỡ'), 10); assert(m, 'SW không hiện thông báo nhỡ');
    const all = (await notifs(P)).filter((x) => x.tag === 'call-fake1'); assert(all.length === 1, 'thông báo nhỡ phải thay thông báo đang gọi, có ' + all.length);
    await P.close();
  });

  await step('cuộc gọi thật khi đóng app → Edge Function gửi đẩy tới thiết bị, SW hiện thông báo gọi', async () => {
    const P = await open(SITE + 'icons/icon-192.png'); await clearNotifs(P);
    const c = await clients.a.from('calls').insert({ conversation_id: conv, caller_id: users.a, callee_id: users.b, kind: 'voice' }).select().single(); if (c.error) throw c.error; call1 = c.data;
    const n = await waitNotif(P, (x) => /đang gọi|Cuộc gọi đến/.test(x.title), 25);
    if (!n) { const h = await hook({ type: 'call', id: call1.id }); throw new Error('không có thông báo; gọi trực tiếp: ' + JSON.stringify(h)); }
    console.log('   thông báo:', n.title, '| tag', n.tag, '| requireInteraction', n.requireInteraction);
    if (NEW) { assert(n.title === '📞 Gọi Thử An đang gọi thoại', n.title); assert(n.tag === 'call-' + call1.id, n.tag); assert(n.data.callId === call1.id, 'callId'); }
    const h = await hook({ type: 'call', id: call1.id }); console.log('   Edge Function →', JSON.stringify(h));
    assert(h.status === 200 && h.sent >= 1, 'sent=' + h.sent);
    if (NEW) assert(h.statuses?.includes(201), 'push service không trả 201: ' + JSON.stringify(h.statuses));
    await P.close();
  });

  await step('mở app từ thông báo (cuộc gọi còn đổ chuông) → hiện màn hình nhận cuộc gọi + chuông', async () => {
    B2 = await open(SITE + `?call=${call1.id}#/c/${conv}`);
    await B2.waitForSelector('#call-overlay[data-state="ringing"]', { timeout: 15000 });
    assert(await B2.evaluate(() => !location.search.includes('call=')), 'chưa gỡ ?call=');
    await B2.screenshot({ path: SHOTS + 'live-callpush-incoming-mobile.jpg', type: 'jpeg', quality: 80 });
  });

  await step('người gọi huỷ → cuộc gọi nhỡ: thông báo "Cuộc gọi nhỡ từ …" (khi đóng app)', async () => {
    await B2.close(); const P = await open(SITE + 'icons/icon-192.png'); await clearNotifs(P);
    await clients.a.from('calls').update({ status: 'cancelled', ended_at: new Date().toISOString() }).eq('id', call1.id);
    const n = await waitNotif(P, (x) => x.title.startsWith('Cuộc gọi nhỡ'), NEW ? 25 : 6);
    if (NEW) { assert(n, 'không có thông báo nhỡ'); assert(n.body.includes('giờ Việt Nam'), n.body); assert(n.tag === 'call-' + call1.id, 'tag'); console.log('   thông báo:', n.title, '|', n.body); }
    else console.log('   (bỏ qua: Edge Function chưa có bản "missed")');
    await P.close();
  });

  await step('mở app từ thông báo của cuộc gọi đã hết → báo "Cuộc gọi nhỡ từ …" và mở đúng trò chuyện', async () => {
    B2 = await open(SITE + `?call=${call1.id}#/c/${conv}`);
    await B2.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Cuộc gọi nhỡ từ Gọi Thử An')), { timeout: 15000 });
    assert(await B2.evaluate(() => location.hash.includes('/c/')), 'không mở trò chuyện');
    assert(!(await B2.$('#call-overlay')), 'không được hiện màn hình gọi');
    await B2.screenshot({ path: SHOTS + 'live-callpush-missed-mobile.jpg', type: 'jpeg', quality: 80 });
  });

  await step('app đang mở ở màn hình khác (danh sách) → cuộc gọi đến hiện popup nhận + chuông', async () => {
    await B2.evaluate(() => { location.hash = ''; }); await sleep(800);
    const c = await clients.a.from('calls').insert({ conversation_id: conv, caller_id: users.a, callee_id: users.b, kind: 'video' }).select().single(); if (c.error) throw c.error;
    await B2.waitForSelector('#call-overlay[data-state="ringing"]', { timeout: 15000 });
    assert(await B2.evaluate(() => window.__pichatCall.state === 'ringing'), 'state');
    await clients.a.from('calls').update({ status: 'cancelled' }).eq('id', c.data.id); await sleep(2500);
  });

  await step('thiết bị chưa cấp quyền thông báo → hiện banner nhắc "Bật ngay" khi mở app', async () => {
    const c2 = await b.createBrowserContext(); const P = await c2.newPage(); await P.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true });
    await P.goto(SITE, { waitUntil: 'networkidle0' });
    await P.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.a));
    await P.reload({ waitUntil: 'networkidle0' }); await P.waitForSelector('.conv-item', { timeout: 20000 });
    await P.waitForSelector('#push-hint', { timeout: 15000 });
    assert((await P.$eval('#push-hint', (e) => e.textContent)).includes('Bật thông báo'), 'nội dung banner');
    assert(await P.$('#push-hint-on'), 'thiếu nút Bật ngay');
    await P.screenshot({ path: SHOTS + 'live-callpush-hint-mobile.jpg', type: 'jpeg', quality: 80 });
    await c2.close();
  });
} catch (e) { fail++; console.log('✖ lỗi thiết lập —', e.message); }
finally {
  for (const k of Object.keys(users)) { await admin.from('push_subscriptions').delete().eq('user_id', users[k]); await admin.auth.admin.deleteUser(users[k]); }
  await b.close();
  console.log(`\n${pass} đạt / ${fail} lỗi (đã dọn ${Object.keys(users).length} user tạm)`);
  process.exit(fail ? 1 : 0);
}
