/** v0.6 thông báo đẩy trên trang thật: Chrome headless bật thông báo → đăng ký push_subscriptions → Edge Function gửi tới endpoint thật (FCM) → service worker hiện thông báo khi đóng app. Kiểm tra tắt thông báo, ẩn nội dung, cuộc gọi đến. Dọn sạch user tạm. */
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2] || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const FN = env.VITE_SUPABASE_URL + '/functions/v1/pichat-push';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const hook = async (body) => { const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pichat-secret': env.PICHAT_PUSH_WEBHOOK_SECRET }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, userDataDir: fs.mkdtempSync('/tmp/pichat-push-'), args: ['--no-sandbox'] });
const ctx = b.defaultBrowserContext(); // Push API không chạy trong ngữ cảnh ẩn danh
await ctx.overridePermissions(new URL(SITE).origin, ['notifications']);
const notifs = (p) => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return (await r.getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, data: n.data })); });
const clearNotifs = (p) => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; (await r.getNotifications()).forEach((n) => n.close()); });
let B, conv;
const reopen = async () => { const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 800 }); await p.goto(SITE, { waitUntil: 'networkidle0' }); return p; };
b.on('targetcreated', async (t) => { if (t.type() === 'service_worker') { try { const w = await t.worker(); w.on('console', (m) => console.log('   [sw]', m.text())); } catch {} } });
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-push-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Đẩy Thử An' : 'Đẩy Thử Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  conv = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data;
  await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Chào Bình' });

  B = await ctx.newPage(); await B.setViewport({ width: 1280, height: 800 });
  B = await reopen();
  await B.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
  await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.conv-item', { timeout: 20000 });

  await step('trang thật chạy 0.6.x, mở Cài đặt → mục Thông báo đủ công tắc', async () => {
    const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.([6-9]|\d\d)\./.test(v.v), 'version ' + v.v);
    await B.waitForSelector('#rail-gear', { visible: true }); await B.click('#rail-gear');
    await B.waitForFunction(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((x) => x.textContent.includes('Cài đặt')), { timeout: 10000 });
    await B.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')).click());
    await B.waitForSelector('#notify-sec #push-on', { timeout: 15000 });
    for (const k of ['enabled', 'preview', 'groups', 'sound', 'calls']) assert(await B.$('#ns-' + k), 'thiếu ' + k);
  });
  await step('bấm "Bật thông báo trên thiết bị này" → đăng ký đẩy thật (push_subscriptions có 1 dòng)', async () => {
    await B.click('#push-on');
    let row; for (let i = 0; i < 30 && !row; i++) { await sleep(1000); row = (await admin.from('push_subscriptions').select('endpoint,user_id').eq('user_id', users.b)).data?.[0]; }
    assert(row, 'không có subscription: ' + (await B.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '))));
    assert(/^https:\/\//.test(row.endpoint), 'endpoint lạ');
    await B.waitForSelector('#push-test', { timeout: 10000 });
    await sleep(8000); // cho FCM đồng bộ đăng ký mới
    await sleep(300); await B.screenshot({ path: SHOTS + 'live-push-settings.png' });
  });
  await step('người dùng chỉ thấy subscription của chính mình (RLS)', async () => {
    const a = await clients.a.from('push_subscriptions').select('id'); assert(!a.error && a.data.length === 0, 'A thấy được ' + a.data?.length);
    const bb = await clients.b.from('push_subscriptions').select('id'); assert(bb.data.length === 1, 'B thấy ' + bb.data?.length);
  });
  await step('nút "Gửi thông báo thử" → Edge Function gửi thành công', async () => {
    const t = await clients.b.functions.invoke('pichat-push', { body: { type: 'test' } });
    assert(!t.error && t.data.sent >= 1, JSON.stringify(t.data || t.error?.message));
  });
  await step('đóng app → A nhắn → trigger pg_net → Edge Function → thông báo hiện "Đẩy Thử An: …" và mở đúng hội thoại', async () => {
    await clearNotifs(B); await B.close(); // đóng app hẳn
    const m = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Tối nay họp lúc 8 giờ nhé' }).select('id').single(); if (m.error) throw m.error;
    await sleep(20000); // lần đẩy đầu qua FCM có thể chậm; app phải đóng khi tới nơi
    B = await reopen();
    let list = []; for (let i = 0; i < 20 && !list.some((n) => n.body.includes('họp lúc 8')); i++) { list = await notifs(B); if (!list.some((n) => n.body.includes('họp lúc 8'))) await sleep(1000); }
    const n = list.find((x) => x.body.includes('họp lúc 8'));
    if (!n) { const h = await hook({ type: 'message', id: m.data.id }); throw new Error('SW chưa hiện thông báo ' + JSON.stringify(list) + '; gọi trực tiếp: ' + JSON.stringify(h)); }
    assert(n.title.includes('Đẩy Thử An'), 'tiêu đề ' + n.title); assert(n.tag === 'c-' + conv, 'tag ' + n.tag); assert((n.data?.url || '').includes(conv), 'url');
  });
  await step('tắt "Hiện nội dung" → thông báo chỉ ghi "Bạn có tin nhắn mới"', async () => {
    await clients.b.from('notification_settings').upsert({ user_id: users.b, preview: false }, { onConflict: 'user_id' });
    await clearNotifs(B); await B.close(); // đóng app hẳn
    await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Mật khẩu wifi là bí mật' });
    await sleep(6000); B = await reopen();
    let list = []; for (let i = 0; i < 10 && !list.length; i++) { list = await notifs(B); if (!list.length) await sleep(1000); }
    assert(list.length, 'không có thông báo');
    assert(list.every((n) => !n.body.includes('bí mật') && !n.title.includes('bí mật')), 'lộ nội dung');
    assert(list.some((n) => n.body.includes('Bạn có tin nhắn mới')), JSON.stringify(list));
  });
  await step('tắt thông báo tin nhắn → Edge Function không gửi (sent = 0)', async () => {
    await clients.b.from('notification_settings').upsert({ user_id: users.b, enabled: false, preview: true }, { onConflict: 'user_id' });
    const m = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Không được báo' }).select('id').single();
    const h = await hook({ type: 'message', id: m.data.id }); assert(h.status === 200 && !h.sent, JSON.stringify(h));
    await clients.b.from('notification_settings').upsert({ user_id: users.b, enabled: true }, { onConflict: 'user_id' });
  });
  await step('tắt thông báo hội thoại (mute) → không gửi', async () => {
    const until = new Date(Date.now() + 3600e3).toISOString();
    const u = await clients.b.from('conversation_prefs').upsert({ conversation_id: conv, user_id: users.b, muted_until: until }, { onConflict: 'conversation_id,user_id' });
    if (u.error) { const x = await clients.b.from('conversation_members').update({ muted_until: until }).eq('conversation_id', conv).eq('user_id', users.b); if (x.error) throw new Error(u.error.message); }
    const m = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Đang mute' }).select('id').single();
    const h = await hook({ type: 'message', id: m.data.id }); assert(h.status === 200 && !h.sent, JSON.stringify(h));
    await clients.b.from('conversation_prefs').update({ muted_until: null }).eq('conversation_id', conv).eq('user_id', users.b);
  });
  await step('tin đã thu hồi không bao giờ được đẩy', async () => {
    const m = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'Sẽ thu hồi' }).select('id').single();
    await admin.from('messages').update({ recalled_at: new Date().toISOString() }).eq('id', m.data.id);
    const h = await hook({ type: 'message', id: m.data.id }); assert(h.status === 200 && !h.sent, JSON.stringify(h));
  });
  await step('cuộc gọi đến khi đóng app → thông báo "Cuộc gọi đến từ Đẩy Thử An"', async () => {
    await clearNotifs(B); await B.close(); // đóng app hẳn
    const c = await clients.a.from('calls').insert({ conversation_id: conv, caller_id: users.a, callee_id: users.b, kind: 'voice' }).select('id').single(); if (c.error) throw c.error;
    await sleep(6000); await clients.a.from('calls').update({ status: 'cancelled' }).eq('id', c.data.id);
    B = await reopen();
    let list = []; for (let i = 0; i < 10 && !list.some((n) => n.title.includes('Cuộc gọi')); i++) { list = await notifs(B); if (!list.some((n) => n.title.includes('Cuộc gọi'))) await sleep(1000); }
    assert(list.some((n) => n.title.includes('Cuộc gọi đến từ Đẩy Thử An')), JSON.stringify(list));
  });
  await step('endpoint hỏng không làm hỏng lần gửi; 410 → tự xoá subscription', async () => {
    const bad = await admin.from('push_subscriptions').insert({ user_id: users.b, endpoint: 'https://fcm.googleapis.com/fcm/send/invalid-' + tag, p256dh: (() => { const e = nodeCrypto.createECDH('prime256v1'); e.generateKeys(); return e.getPublicKey().toString('base64url'); })(), auth: nodeCrypto.randomBytes(16).toString('base64url') }).select('id').single();
    if (bad.error) throw bad.error;
    const t = await clients.b.functions.invoke('pichat-push', { body: { type: 'test' } });
    const left = (await admin.from('push_subscriptions').select('id').eq('id', bad.data.id)).data;
    assert(t.data?.sent >= 1, 'thiết bị thật không nhận: ' + JSON.stringify(t.data));
    assert(left.length === 0 || t.data.failed >= 1, 'không xử lý endpoint hỏng: ' + JSON.stringify(t.data));
    if (left.length) await admin.from('push_subscriptions').delete().eq('id', bad.data.id);
  });
} catch (e) { fail++; console.log('✖ lỗi thiết lập —', e.message); }
finally {
  for (const k of Object.keys(users)) { await admin.from('push_subscriptions').delete().eq('user_id', users[k]); await admin.auth.admin.deleteUser(users[k]); }
  await b.close();
  console.log(`\n${pass} đạt / ${fail} lỗi (đã dọn ${Object.keys(users).length} user tạm)`);
  process.exit(fail ? 1 : 0);
}
