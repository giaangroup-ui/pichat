/** v0.5 kiểu Zalo trên trang thật với 3 user tạm (Admin API): cảm xúc, ghim, thu hồi, xoá phía tôi, chuyển tiếp, @nhắc tên, sticker, ẩn bằng PIN. Dọn sạch sau khi chạy. */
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
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); for (const p of PAGES) { try { console.log('   ', await p.evaluate(() => JSON.stringify({ t: document.querySelector('.thread-title')?.textContent, toasts: [...document.querySelectorAll('.toast')].map((x) => x.textContent) }))); } catch {} } } }
const PAGES = [];
const wf = (p, fn, ...a) => p.waitForFunction(fn, { polling: 200, timeout: 20000 }, ...a);
const waitText = (p, sel, n) => wf(p, (s, n) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(n)), sel, n);
const openMenu = (p, sel, needle) => p.evaluate((s, n) => { const el = [...document.querySelectorAll(s)].reverse().find((m) => m.textContent.includes(n)); const t = el.querySelector('.bubble') || el; const r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 })); }, sel, needle);
const clickItem = async (p, label) => { await wf(p, (l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((b) => b.textContent.includes(l)), label); await p.evaluate((l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((b) => b.textContent.includes(l)).click(), label); };
const clickConv = (p, name) => p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name')?.textContent === n).click(), name);
const convMenu = (p, name) => p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name')?.textContent === n).querySelector('.conv-more').click(), name);
async function send(p, t) { await p.click('.composer-input'); await p.type('.composer-input', t); await p.click('.send-btn'); }
async function openApp(k, vp) {
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage(); await p.setViewport(vp);
  p.on('dialog', (d) => d.accept());
  p.on('console', (m) => m.type() === 'error' && errs.push(`[${k}] ${m.text()}`)); p.on('pageerror', (e) => errs.push(`[${k}] ${e.message}`));
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, val) => localStorage.setItem(key, val), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForSelector('.conv-item', { timeout: 20000 });
  PAGES.push(p);
  return p;
}
const NAMES = { a: 'Kiểm Thử An', b: 'Kiểm Thử Bình', c: 'Kiểm Thử Chi' };
try {
  for (const k of ['a', 'b', 'c']) {
    const email = `pichat-zl-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: NAMES[k] } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  // kết bạn + nhóm + chat 1-1 bằng API người dùng (đúng RLS)
  for (const k of ['b', 'c']) {
    const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users[k] }).select('id').single(); if (r.error) throw r.error;
    const u = await clients[k].from('contacts').update({ status: 'accepted' }).eq('id', r.data.id); if (u.error) throw u.error;
  }
  const g = await clients.a.rpc('create_group', { p_title: 'Nhóm Zalo test ' + tag, member_ids: [users.b, users.c] }); if (g.error) throw g.error;
  const d = await clients.a.rpc('get_or_create_direct', { other: users.b }); if (d.error) throw d.error;
  const r1 = await clients.c.from('messages').insert({ conversation_id: g.data, sender_id: users.c, type: 'text', body: 'Chào cả nhóm, Chi đây' }); if (r1.error) throw r1.error;
  const GROUP = 'Nhóm Zalo test ' + tag;
  const DESK = { width: 1280, height: 800 };
  const A = await openApp('a', DESK), B = await openApp('b', DESK);
  await step('giao diện tối mặc định, bố cục rail + danh sách + hội thoại', async () => {
    if (!(await A.evaluate(() => document.documentElement.dataset.theme === 'dark' && !!document.querySelector('.rail #rail-cloud') && !!document.querySelector('.list-top .list-tabs, .list-tabs')))) throw new Error('thiếu dark/rail/tabs');
  });
  await step('@nhắc tên trong nhóm → người được nhắc thấy tô xanh', async () => {
    await clickConv(A, GROUP); await clickConv(B, GROUP);
    await waitText(A, '.thread-title', '3 thành viên');
    await A.click('.composer-input'); await A.type('.composer-input', '@Kiểm Thử B');
    await A.waitForSelector('.mention-pop:not([hidden]) .mention-item', { timeout: 10000 });
    await A.evaluate(() => [...document.querySelectorAll('.mention-item')].find((x) => x.textContent.includes('Bình')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })));
    await A.type('.composer-input', 'duyệt bản vẽ giúp anh'); await A.click('.send-btn');
    await B.waitForSelector('.msg.theirs .mention.me', { timeout: 20000 });
  });
  await step('sticker gửi và hiển thị bên kia', async () => {
    await A.click('.tool-sticker'); await A.waitForSelector('.sticker-panel:not([hidden]) .sp-sticker');
    await A.click('.sticker-panel .sp-sticker');
    await wf(B, () => { const i = document.querySelector('.msg[data-type="sticker"] .sticker-img'); return i && i.complete && i.naturalWidth > 0; });
    await A.evaluate(() => { const p = document.querySelector('.sticker-panel'); if (p) p.hidden = true; });
  });
  await step('thả cảm xúc realtime: 👍 rồi đổi ❤️ (chip đếm)', async () => {
    await B.evaluate(() => [...document.querySelectorAll('.msg.theirs')].find((m) => m.textContent.includes('duyệt bản vẽ')).querySelector('.like-btn').click());
    await wf(A, () => [...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('👍')));
    await openMenu(B, '.msg.theirs', 'duyệt bản vẽ'); await B.waitForSelector('.ctx-menu .menu-reacts');
    await B.click('.ctx-menu .menu-reacts .react-opt[data-emoji="❤️"]');
    await wf(A, () => [...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('❤️')) && ![...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('👍')));
    const { data } = await clients.c.from('message_reactions').select('emoji').not('emoji', 'is', null);
    if (!data?.some((x) => x.emoji === '❤️')) throw new Error('thành viên khác (C) không đọc được cảm xúc');
  });
  await step('ghim tin nhắn → thanh ghim ở đầu cho thành viên khác', async () => {
    await openMenu(A, '.msg.mine', 'duyệt bản vẽ'); await clickItem(A, 'Ghim tin nhắn');
    await wf(B, () => { const b = document.querySelector('.pin-banner'); return b && !b.hidden && b.offsetHeight > 0 && b.textContent.includes('duyệt bản vẽ'); });
  });
  await step('thu hồi → mọi người thấy "đã được thu hồi"', async () => {
    await send(A, 'Tin này anh sẽ thu hồi');
    await waitText(B, '.msg.theirs .text', 'Tin này anh sẽ thu hồi');
    await openMenu(A, '.msg.mine', 'sẽ thu hồi'); await clickItem(A, 'Thu hồi');
    await waitText(B, '.msg.theirs', 'đã được thu hồi');
  });
  await step('xoá chỉ ở phía tôi → người khác vẫn thấy, tải lại vẫn mất (máy chủ lọc)', async () => {
    await send(B, 'Bình nháp, xoá phía Bình');
    await waitText(A, '.msg.theirs .text', 'Bình nháp');
    await openMenu(B, '.msg.mine', 'Bình nháp'); await clickItem(B, 'Xoá chỉ ở phía tôi');
    await wf(B, () => ![...document.querySelectorAll('.msg')].some((m) => m.textContent.includes('Bình nháp')));
    await sleep(1500);
    await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.msg', { timeout: 20000 }); await waitText(B, '.msg', 'duyệt bản vẽ');
    if (await B.evaluate(() => [...document.querySelectorAll('.msg')].some((m) => m.textContent.includes('Bình nháp')))) throw new Error('tải lại hiện lại');
    const { data } = await clients.c.from('messages').select('id').eq('body', 'Bình nháp, xoá phía Bình');
    if (data?.length !== 1) throw new Error('C không còn thấy tin (xoá lan sang người khác)');
  });
  await step('chuyển tiếp sang chat 1-1', async () => {
    await openMenu(A, '.msg.mine', 'duyệt bản vẽ'); await clickItem(A, 'Chuyển tiếp');
    await A.waitForSelector('.fwd-picker label');
    await A.evaluate(() => [...document.querySelectorAll('.fwd-picker label')].find((l) => l.textContent.includes('Kiểm Thử Bình')).querySelector('input').click());
    await A.click('#fwd-send');
    await waitText(B, '.conv-prev', 'duyệt bản vẽ');
    await clickConv(B, 'Kiểm Thử An');
    await waitText(B, '.msg.theirs', 'duyệt bản vẽ');
    await clickConv(B, GROUP);
  });
  await step('ghim hội thoại + đánh dấu chưa đọc', async () => {
    await convMenu(A, 'Kiểm Thử Chi').catch(() => {});
    await A.evaluate(() => document.querySelector('.ctx-menu')?.remove());
    await convMenu(A, 'Kiểm Thử Bình'); await clickItem(A, 'Ghim hội thoại');
    await wf(A, () => document.querySelector('.conv-item .conv-name')?.textContent === 'Kiểm Thử Bình');
    await convMenu(A, 'Kiểm Thử Bình'); await clickItem(A, 'Đánh dấu chưa đọc');
    await wf(A, () => [...document.querySelectorAll('.conv-item')].some((x) => x.querySelector('.conv-name').textContent === 'Kiểm Thử Bình' && x.querySelector('.badge')));
    const { data } = await clients.b.from('conversation_prefs').select('*');
    if (data?.length) throw new Error('B đọc được cài đặt hội thoại của A');
    await clickConv(A, GROUP); await sleep(800);
    await A.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await A.screenshot({ path: SHOTS + 'live-zalo-desktop-dark.png' });
  });
  await step('bình chọn: B bầu → A thấy realtime; C (API) không bầu được 2 phương án; khoá bình chọn', async () => {
    await clickConv(A, GROUP); await clickConv(B, GROUP); await A.waitForSelector('.composer-input'); await sleep(500);
    const more = async (label) => { await A.click('.tool-more'); await clickItem(A, label); };
    await more('Tạo bình chọn');
    await A.waitForSelector('#poll-q'); await A.type('#poll-q', 'Chốt lịch họp?');
    const ins = await A.$$('.poll-opt'); await ins[0].type('Sáng thứ 3'); await ins[1].type('Chiều thứ 5');
    await A.click('#poll-create');
    await B.waitForSelector('.poll-card .poll-opt-btn[data-opt="1"]', { timeout: 20000 });
    await B.click('.poll-card .poll-opt-btn[data-opt="1"]');
    await wf(A, () => document.querySelector('.poll-card .poll-opt-btn[data-opt="1"] .po-n')?.textContent === '1');
    const { data: pm } = await clients.c.from('messages').select('id').eq('type', 'poll').eq('conversation_id', g.data).single();
    const bad = await clients.c.rpc('vote_poll', { msg: pm.id, opts: [0, 1] }); if (!bad.error) throw new Error('bầu 2 phương án ở bình chọn 1 lựa chọn');
    const okv = await clients.c.rpc('vote_poll', { msg: pm.id, opts: [0] }); if (okv.error) throw okv.error;
    await wf(A, () => document.querySelector('.poll-card .poll-opt-btn[data-opt="0"] .po-n')?.textContent === '1');
    await openMenu(A, '.msg.mine', 'Chốt lịch họp'); await clickItem(A, 'Khoá bình chọn');
    await wf(B, () => document.querySelector('.poll-card.closed .poll-opt-btn:disabled'));
  });
  await step('nhắc hẹn + ghi chú tự ghim (thành viên khác thấy)', async () => {
    const more = async (label) => { await A.click('.tool-more'); await clickItem(A, label); };
    await more('Tạo nhắc hẹn'); await A.waitForSelector('#rem-title'); await A.type('#rem-title', 'Nộp hồ sơ xin phép');
    await A.click('#rem-create'); await B.waitForSelector('.rem-card .rem-ics', { timeout: 20000 });
    await more('Tạo ghi chú'); await A.waitForSelector('#note-body'); await A.type('#note-body', 'Địa chỉ công trình: 12 Nguyễn Văn Linh, Q7');
    await A.click('#note-create'); await B.waitForSelector('.note-card', { timeout: 20000 });
    await wf(B, () => { const b = document.querySelector('.pin-banner'); return b && !b.hidden && b.textContent.includes('Ghi chú'); });
    await sleep(600); await A.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await A.screenshot({ path: SHOTS + 'live-zalo-tools.png' });
  });
  await step('Danh bạ desktop ở khung chính', async () => {
    await A.click('.rail .tab[data-tab="contacts"]');
    await waitText(A, '.contacts-main .section h2', 'Bạn bè (2)');
    await A.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await A.screenshot({ path: SHOTS + 'live-zalo-contacts.png' });
    await A.click('.rail .tab[data-tab="chats"]'); await wf(A, () => !document.querySelector('.contacts-main'));
  });
  await step('ẩn trò chuyện bằng mã PIN → tìm đúng tên → nhập PIN mới mở; sai PIN bị từ chối', async () => {
    await convMenu(A, 'Kiểm Thử Bình'); await clickItem(A, 'Ẩn trò chuyện');
    await A.waitForSelector('.pin-bg .pin-box'); await sleep(150); await A.keyboard.type('4826');
    await wf(A, () => document.querySelector('.pin-bg h3')?.textContent.includes('Nhập lại')); await sleep(150); await A.keyboard.type('4826');
    await wf(A, () => !document.querySelector('.pin-bg') && ![...document.querySelectorAll('.conv-item .conv-name')].some((n) => n.textContent === 'Kiểm Thử Bình'));
    const { data: pins, error: pe } = await clients.a.from('user_pins').select('*');
    if (!pe && pins?.length) throw new Error('user_pins đọc được từ client');
    await A.type('#conv-search', 'Kiểm Thử B'); await sleep(1200);
    if (await A.evaluate(() => [...document.querySelectorAll('.conv-item[data-conv]')].some((x) => x.textContent.includes('Trò chuyện ẩn')))) throw new Error('tìm 1 phần tên đã lộ');
    await A.type('#conv-search', 'ình');
    await wf(A, () => [...document.querySelectorAll('.conv-item[data-conv]')].some((x) => x.textContent.includes('Kiểm Thử Bình')));
    await A.evaluate(() => [...document.querySelectorAll('.conv-item[data-conv]')].find((x) => x.textContent.includes('Kiểm Thử Bình')).click());
    await waitText(A, '.pin-bg h3', 'Nhập mã PIN để mở trò chuyện');
    await A.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await sleep(300); await A.screenshot({ path: SHOTS + 'live-zalo-pin.png' });
    await A.keyboard.type('1111'); await waitText(A, '.pin-err', 'Mã PIN không đúng');
    await A.keyboard.type('4826');
    await wf(A, () => document.querySelector('.thread-title b')?.textContent.includes('Kiểm Thử Bình'));
  });
  await step('Cloud của tôi (tự nhắn cho mình)', async () => {
    await A.click('#rail-cloud');
    await waitText(A, '.thread-title b', 'Cloud của tôi');
    await send(A, 'Ghi chú riêng của An');
    await waitText(A, '.msg.mine .text', 'Ghi chú riêng');
  });
  await step('mobile: danh sách + hội thoại vẫn dùng tốt', async () => {
    const M = await openApp('b', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await clickConv(M, GROUP); await M.waitForSelector('.composer-input');
    await waitText(M, '.msg', 'duyệt bản vẽ'); await sleep(800);
    await M.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await M.screenshot({ path: SHOTS + 'live-zalo-mobile.png' });
  });
} catch (e) { fail++; console.log('✖ LỖI', e.message); }
finally {
  const real = errs.filter((x) => !/Failed to load resource.*(406|404)/.test(x));
  real.length ? (fail++, console.log('✖ lỗi console/page:\n' + real.slice(0, 6).join('\n'))) : (pass++, console.log('✔ 0 lỗi console/page'));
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
