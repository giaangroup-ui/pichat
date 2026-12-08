/** v0.6.3 chấm màu trạng thái trên trang thật: A gửi tin thường → B vàng; A gửi tin khẩn cấp / @nhắc → đỏ; B đọc hết → xanh. Kiểm tra favicon (data-dot + link icon), tiêu đề tab, chấm trong app. Dọn sạch sau khi chạy. */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2] || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, args: ['--no-sandbox'] });
const favs = {};
const saveFav = async (p, name) => { const url = await p.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].find((l) => l.href.startsWith('data:image/png'))?.href); if (url) fs.writeFileSync(SHOTS + name, Buffer.from(url.split(',')[1], 'base64')); favs[name] = url?.length || 0; };
const waitDot = (p, lv) => p.waitForFunction((l) => document.documentElement.dataset.dot === l, { timeout: 20000 }, lv);
let B;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-dot-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Chấm Màu An' : 'Chấm Màu Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  const g = (await clients.a.rpc('create_group', { p_title: 'Nhóm chấm ' + tag, member_ids: [users.b] })).data; convs.push(g);
  for (const c of convs) await clients.b.rpc('mark_conversation', { conv: c, seen: true });

  B = await (await b.createBrowserContext()).newPage(); await B.setViewport({ width: 1280, height: 800 });
  await B.goto(SITE, { waitUntil: 'networkidle0' });
  await B.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
  await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.rail', { timeout: 20000 });

  await step('trang thật 0.6.3; chưa có gì chưa đọc → XANH (favicon + chấm xanh trên ảnh đại diện)', async () => {
    const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.([6-9]|\d\d)\./.test(v.v), 'version ' + v.v);
    await waitDot(B, 'green'); await B.waitForSelector('#rail-ava .sdot.green');
    await saveFav(B, 'live-favicon-green.png');
  });
  const send = (conv, body, meta = null) => clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body, meta });
  await step('A gửi tin thường → B VÀNG (favicon có số, tiêu đề tab "(1)", huy hiệu vàng ở danh sách và thanh trái)', async () => {
    const m = await send(dm, 'Tin thường'); if (m.error) throw m.error;
    await waitDot(B, 'yellow');
    await B.waitForFunction(() => document.title.startsWith('(1)'), { timeout: 10000 });
    await B.waitForSelector('.conv-item .badge.lv-yellow');
    assert(await B.$('.rail .tab[data-tab="chats"] .tab-badge.sdot-badge[data-level="yellow"]'), 'thanh trái không vàng');
    await saveFav(B, 'live-favicon-yellow.png'); await B.screenshot({ path: SHOTS + 'live-dot-yellow.png' });
  });
  await step('A gửi tin KHẨN CẤP → B ĐỎ (chấm đỏ cạnh tên hội thoại)', async () => {
    const m = await send(dm, 'Gấp: duyệt bản vẽ ngay', { priority: 'urgent' }); if (m.error) throw m.error;
    await waitDot(B, 'red'); await B.waitForSelector('.conv-item .sdot.conv-dot.red');
    await saveFav(B, 'live-favicon-red.png'); await B.screenshot({ path: SHOTS + 'live-dot-red.png' });
  });
  await step('B đọc hết → XANH lại', async () => {
    for (const c of convs) await clients.b.rpc('mark_conversation', { conv: c, seen: true });
    await B.evaluate((id) => { location.hash = '#/c/' + id; }, dm); await sleep(1500);
    await B.evaluate(() => { location.hash = ''; });
    await waitDot(B, 'green');
  });
  await step('A @nhắc B trong nhóm → B ĐỎ', async () => {
    const m = await send(g, '@Chấm Màu Bình xem giúp', { mentions: [{ id: users.b, name: 'Chấm Màu Bình' }] }); if (m.error) throw m.error;
    await waitDot(B, 'red');
  });
  await step('cuộc gọi nhỡ (call_log missed) cũng làm đỏ; Cài đặt có chú thích 3 màu + công tắc', async () => {
    await clients.b.rpc('mark_conversation', { conv: g, seen: true });
    await B.evaluate(() => { location.hash = ''; }); await waitDot(B, 'green');
    const m = await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'call_log', meta: { kind: 'voice', status: 'missed' } }); if (m.error) throw m.error;
    try { await waitDot(B, 'red'); } catch (e) { console.log('DBG', JSON.stringify(await B.evaluate(() => ({ dot: document.documentElement.dataset.dot, hash: location.hash, convs: [...document.querySelectorAll('.conv-item')].map((x) => x.textContent.slice(0, 60)) })))); throw e; }
    await B.click('#rail-gear'); await B.waitForFunction(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((x) => x.textContent.includes('Cài đặt')));
    await B.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')).click());
    await B.waitForSelector('#dot-legend #dot-toggle, #dot-legend'); await B.waitForSelector('#dot-toggle');
    await B.evaluate(() => document.querySelector('#dot-legend').scrollIntoView({ block: 'center' })); await sleep(300);
    await B.screenshot({ path: SHOTS + 'live-dot-legend.png' });
    await B.click('#dot-toggle'); await waitDot(B, 'off'); await B.click('#dot-toggle'); await waitDot(B, 'red');
  });
} catch (e) { fail++; console.log('✖ lỗi thiết lập —', e.message); }
finally {
  if (convs.length) await admin.from('conversations').delete().in('id', convs);
  for (const k of Object.keys(users)) await admin.auth.admin.deleteUser(users[k]);
  await b.close();
  console.log(`\n${pass} đạt / ${fail} lỗi (đã dọn ${Object.keys(users).length} user tạm)`);
  process.exit(fail ? 1 : 0);
}
