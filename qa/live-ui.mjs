/** UI thật trên https://giaangroup-ui.github.io/pichat/ với 2 user tạm (Admin API), không gửi email; xoá sạch sau khi chạy. */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = 'https://giaangroup-ui.github.io/pichat/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(c ? '✔' : '✖', n, c ? '' : x); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errs = []; let pagesG = {};
try {
  const pages = {}; pagesG = pages;
  for (const [k, name] of [['a', 'Kiểm Thử A'], ['b', 'Kiểm Thử B']]) {
    const email = `pichat-ui-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    const ctx = await b.createBrowserContext();
    const p = await ctx.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    p.on('console', (m) => m.type() === 'error' && errs.push(`[${k}] ${m.text()}`)); p.on('pageerror', (e) => errs.push(`[${k}] ${e.message}`));
    await p.goto(SITE, { waitUntil: 'networkidle0' });
    await p.evaluate((key, val) => localStorage.setItem(key, val), `sb-${ref}-auth-token`, JSON.stringify(s.data.session));
    await p.reload({ waitUntil: 'networkidle0' });
    await p.waitForSelector('.list-top', { timeout: 15000 });
    pages[k] = p;
  }
  ok('2 người dùng vào app thật (danh sách hội thoại hiện)', true);
  // kết bạn qua UI: A tìm B theo username
  const { data: pb } = await admin.from('profiles').select('username').eq('id', users.b).single();
  const A = pages.a, B = pages.b;
  await A.click('.bottom-tabs .tab[data-tab="contacts"]');
  await A.type('#find-input', '@' + pb.username); await A.click('.find-btn');
  await A.waitForFunction(() => [...document.querySelectorAll('.find-results .btn')].some((x) => x.textContent === 'Kết bạn'), { polling: 200, timeout: 10000 });
  await A.evaluate(() => [...document.querySelectorAll('.find-results .btn')].find((x) => x.textContent === 'Kết bạn').click());
  await B.click('.bottom-tabs .tab[data-tab="contacts"]');
  await B.waitForSelector('.cnav[data-cview="requests"]'); await new Promise((r) => setTimeout(r, 1500));
  await B.click('.cnav[data-cview="requests"]');
  await B.waitForFunction(() => [...document.querySelectorAll('.section .btn')].some((x) => x.textContent === 'Đồng ý'), { polling: 200, timeout: 15000 });
  ok('B nhận lời mời kết bạn realtime', true);
  await B.evaluate(() => [...document.querySelectorAll('.section .btn')].find((x) => x.textContent === 'Đồng ý').click());
  await A.waitForFunction(() => document.body.textContent.includes('Bạn bè (1)'), { polling: 200, timeout: 15000 });
  ok('A thấy đã thành bạn bè', true);
  await A.evaluate(() => document.querySelector('.person.clickable').click());
  await A.waitForSelector('.composer-input', { timeout: 10000 });
  await A.type('.composer-input', 'Chào B, thử PiChat trên mạng thật 🎉'); await A.click('.send-btn');
  await B.click('.bottom-tabs .tab[data-tab="chats"]');
  await B.waitForFunction(() => document.querySelector('.conv-prev')?.textContent.includes('mạng thật'), { polling: 200, timeout: 15000 });
  ok('B nhận tin nhắn realtime ở danh sách', true);
  await B.evaluate(() => document.querySelector('.conv-item').click());
  await B.waitForFunction(() => [...document.querySelectorAll('.msg.theirs .text')].some((x) => x.textContent.includes('mạng thật')), { polling: 200, timeout: 10000 });
  await A.waitForFunction(() => document.querySelector('.msg-status')?.textContent === 'Đã xem', { polling: 200, timeout: 15000 });
  ok('A thấy "Đã xem"', true);
  await B.type('.composer-input', 'Dạ');
  await A.waitForFunction(() => document.querySelector('.typing-line')?.textContent.includes('đang soạn'), { polling: 200, timeout: 10000 });
  ok('A thấy B "đang soạn tin" (kênh private)', true);
  await B.click('.send-btn');
  await A.waitForFunction(() => [...document.querySelectorAll('.msg.theirs .text')].some((x) => x.textContent === 'Dạ'), { polling: 200, timeout: 10000 });
  // ảnh
  ok('A nhận trả lời "Dạ"', true);
  await (await A.$('#pick-image')).uploadFile('/tmp/pichat-live.png');
  await B.waitForFunction(() => { const i = document.querySelector('.msg[data-type="image"] img'); return i && i.complete && i.naturalWidth > 0; }, { polling: 200, timeout: 20000 });
  ok('B xem được ảnh A gửi (kho riêng tư, link ký tạm)', true);
  await A.screenshot({ path: '/workspace/pichat/qa-shots/live-thread-mobile.png' });
  // cuộc gọi: chỉ kiểm tra báo chuông + nhận + nhật ký (máy QA chặn UDP nên không kỳ vọng media 'connected' khi chưa có TURN)
  await A.click('.call-video');
  await B.waitForSelector('#call-overlay[data-state="ringing"]', { timeout: 15000 });
  ok('B nhận màn hình cuộc gọi video đến (báo chuông qua Realtime)', true);
  await B.click('.incoming .call-btn.end');
  await A.waitForFunction(() => [...document.querySelectorAll('.msg[data-type="call_log"]')].some((x) => x.textContent.includes('Người nhận bận')), { polling: 200, timeout: 15000 });
  ok('Từ chối cuộc gọi → nhật ký "Người nhận bận"', true);
} catch (e) { fail++; console.log('✖ LỖI', e.message); try { for (const k of Object.keys(pagesG)) console.log(k, await pagesG[k].evaluate(() => JSON.stringify({ st: document.querySelector('.msg-status')?.textContent, vis: document.visibilityState, hash: location.hash }))); } catch {} }
finally {
  ok('0 lỗi console/page', errs.length === 0, errs.slice(0, 5).join('\n'));
  await b.close();
  const { data: convs } = await admin.from('conversation_members').select('conversation_id').in('user_id', Object.values(users));
  for (const id of [...new Set((convs || []).map((c) => c.conversation_id))]) {
    for (const u of Object.values(users)) { const { data: o } = await admin.storage.from('chat').list(`conv/${id}/${u}`); if (o?.length) await admin.storage.from('chat').remove(o.map((x) => `conv/${id}/${u}/${x.name}`)); }
    await admin.from('conversations').delete().eq('id', id);
  }
  for (const u of Object.values(users)) await admin.auth.admin.deleteUser(u);
  console.log(`đã dọn dẹp ${Object.keys(users).length} user tạm\n${pass} đạt / ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
