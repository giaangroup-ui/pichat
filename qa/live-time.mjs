/** v0.8.5 trên trang thật: trạng thái truy cập + mốc thời gian: video phát ngay trong khung chat: gửi tin lạc quan (hiện ngay), ảnh/tệp NGUYÊN BẢN (băm SHA-256 khớp), ảnh thu nhỏ cho bong bóng, chạm mở bản gốc,
 *  tệp lớn qua TUS chia khúc, chặn >50 MB, mở app nhanh từ danh sách lưu. Dọn sạch sau khi chạy.
 *  PICHAT_ENV=... node qa/live-media.mjs [URL] */
import fs from 'node:fs';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 240000, args: ['--no-sandbox'] });
async function open(k, vp) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp);
  const cdp = await p.createCDPSession(); p.__cdp = cdp;
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 30000 }); return p;
}
const openChat = async (p, name) => { await p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes(n)).click(), name); await p.waitForSelector('.composer-input'); await sleep(600); };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };


const DESK = { width: 1280, height: 800 };
async function openTz(k, tz) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(DESK);
  if (tz) await p.emulateTimezone(tz);
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 30000 }); return p;
}
const headSub = (p) => p.evaluate(() => document.querySelector('.thread-title span')?.textContent || '');
const dbSeen = async (id) => (await admin.from('profiles').select('last_seen').eq('id', id).single()).data.last_seen;
let A, B;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-time-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Giờ An' : 'Giờ Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  // tin nhắn: hôm qua 23:58 và hôm nay 00:03 (giờ VN) + 1 tin có giờ client giả trong tương lai (phải bị máy chủ ghi đè)
  const now = new Date();
  const vn = new Date(now.getTime() + 7 * 3600e3); const y = vn.getUTCFullYear(), mo = vn.getUTCMonth(), d = vn.getUTCDate();
  const at = (dayOffset, hh, mm) => new Date(Date.UTC(y, mo, d + dayOffset, hh - 7, mm)).toISOString();
  const ins = async (sender, body, created) => { const e = await admin.from('messages').insert({ conversation_id: dm, sender_id: sender, type: 'text', body, ...(created ? { created_at: created } : {}) }).select('id,created_at').single(); if (e.error) throw e.error; return e.data; };
  const m1 = await ins(users.b, 'tin đêm qua', at(-1, 23, 58));
  const m2 = await ins(users.a, 'tin sau nửa đêm', at(0, 0, 3));
  const m3r = await clients.b.from('messages').insert({ conversation_id: dm, sender_id: users.b, type: 'text', body: 'tin kiểm tra giờ máy chủ', created_at: new Date(Date.now() + 3 * 86400e3).toISOString() }).select('id,created_at').single(); if (m3r.error) throw m3r.error; const m3 = m3r.data;
  A = await openTz('a', 'Asia/Ho_Chi_Minh'); B = await openTz('b', 'Asia/Ho_Chi_Minh');
  await openChat(A, 'Giờ Bình'); await openChat(B, 'Giờ An');

  await step('giờ gửi luôn là giờ máy chủ: tin chèn với created_at tương lai +3 ngày bị ghi đè', async () => {
    const diff = Math.abs(Date.now() - new Date(m3.created_at)) / 1000;
    console.log('   lệch so với hiện tại:', Math.round(diff), 's'); assert(diff < 120, 'created_at không phải giờ máy chủ');
  });

  await step('presence: B đang mở app → A thấy "Đang hoạt động"; đóng B → A thấy "Vừa truy cập"', async () => {
    await A.waitForFunction(() => /Đang hoạt động/.test(document.querySelector('.thread-title span')?.textContent || ''), { timeout: 20000 });
    await A.screenshot({ path: SHOTS + 'live-time-dang-hoat-dong.jpg', type: 'jpeg', quality: 72 });
    await B.browserContext().close();
    await A.waitForFunction(() => /Vừa truy cập/.test(document.querySelector('.thread-title span')?.textContent || ''), { timeout: 45000 });
    console.log('   sau khi B đóng:', await headSub(A));
  });

  await step('last_seen trong DB cập nhật khi gửi tin (trigger) và không cũ hơn tin cuối', async () => {
    const before = await dbSeen(users.b);
    await admin.from('profiles').update({ last_seen: new Date(Date.now() - 4 * 86400e3).toISOString() }).eq('id', users.b);
    const sent = await clients.b.from('messages').insert({ conversation_id: dm, sender_id: users.b, type: 'text', body: 'tin để cập nhật trạng thái' }).select('created_at').single(); if (sent.error) throw sent.error;
    const after = await dbSeen(users.b);
    console.log('   last_seen trước khi đặt lùi:', before, '| sau khi gửi:', after, '| tin:', sent.data.created_at);
    assert(Math.abs(new Date(after) - new Date(sent.data.created_at)) < 5000, 'trigger không cập nhật last_seen');
  });

  await step('dự phòng: last_seen bị cũ 4 ngày nhưng người kia vừa nhắn → hiện "Vừa truy cập", không phải "4 ngày"', async () => {
    await admin.from('profiles').update({ last_seen: new Date(Date.now() - 4 * 86400e3 - 3600e3).toISOString() }).eq('id', users.b);
    await A.reload({ waitUntil: 'networkidle0' }); await A.waitForSelector('.conv-item'); await openChat(A, 'Giờ Bình');
    await sleep(1500);
    const t = await headSub(A); console.log('   tiêu đề:', t);
    assert(/Vừa truy cập/.test(t) && !/ngày/.test(t), 'vẫn hiện cũ: ' + t);
    await A.screenshot({ path: SHOTS + 'live-time-du-phong.jpg', type: 'jpeg', quality: 72 });
  });

  await step('múi giờ: trình duyệt Asia/Ho_Chi_Minh và UTC hiện đúng giờ địa phương của tin', async () => {
    const read = (p) => p.evaluate(() => [...document.querySelectorAll('.msg')].filter((x) => /tin đêm qua|tin sau nửa đêm/.test(x.textContent)).map((x) => x.querySelector('.meta')?.textContent.trim().match(/\d\d:\d\d/)?.[0]));
    const vnT = await read(A);
    const U = await openTz('a', 'UTC'); await openChat(U, 'Giờ Bình'); await U.waitForFunction(() => document.querySelectorAll('.msg').length >= 3, { timeout: 20000 }).catch(() => {}); const utcT = await read(U);
    console.log('   VN:', JSON.stringify(vnT), '| UTC:', JSON.stringify(utcT));
    assert(vnT[0] === '23:58' && vnT[1] === '00:03', 'giờ VN sai'); assert(utcT[0] === '16:58' && utcT[1] === '17:03', 'giờ UTC sai');
    const seps = await A.evaluate(() => [...document.querySelectorAll('.day-sep')].map((x) => x.textContent.trim()));
    const sepsU = await U.evaluate(() => [...document.querySelectorAll('.day-sep')].map((x) => x.textContent.trim()));
    console.log('   dấu ngày VN:', JSON.stringify(seps), '| UTC:', JSON.stringify(sepsU));
    assert(seps.includes('Hôm qua') && seps.includes('Hôm nay'), 'thiếu dấu ngày');
    await A.screenshot({ path: SHOTS + 'live-time-dau-ngay.jpg', type: 'jpeg', quality: 72 });
    await U.browserContext().close();
  });

  await step('chi tiết tin nhắn: mốc đầy đủ "HH:mm:ss, dd/mm/yyyy" qua menu tin nhắn', async () => {
    await A.evaluate(() => { const m = [...document.querySelectorAll('.msg')].find((x) => /tin sau nửa đêm/.test(x.textContent)); m.querySelector('.msg-act').click(); });
    await A.waitForFunction(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((x) => x.textContent.includes('Xem chi tiết tin nhắn')), { timeout: 8000 });
    await A.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Xem chi tiết tin nhắn')).click());
    await A.waitForSelector('#msg-details');
    const t = await A.evaluate(() => document.querySelector('#msg-details').textContent);
    console.log('   ', t.slice(0, 200));
    assert(/Đã gửi\s*\d\d:\d\d:\d\d, \d\d\/\d\d\/\d{4}/.test(t), 'không có mốc đầy đủ');
    assert(/00:03:\d\d/.test(t), 'giờ chi tiết không khớp 00:03 giờ VN');
    await A.screenshot({ path: SHOTS + 'live-time-chi-tiet.jpg', type: 'jpeg', quality: 72 });
  });

  await step('quyền riêng tư: B tắt "Hiện trạng thái truy cập" → A không thấy trạng thái; số điện thoại vẫn ẩn với người lạ', async () => {
    const u = await clients.b.from('profiles').update({ show_activity: false }).eq('id', users.b); if (u.error) throw u.error;
    await A.reload({ waitUntil: 'networkidle0' }); await A.waitForSelector('.conv-item'); await openChat(A, 'Giờ Bình'); await sleep(1500);
    const t = await headSub(A); console.log('   tiêu đề khi B ẩn:', JSON.stringify(t));
    assert(!/hoạt động|truy cập/i.test(t), 'vẫn hiện trạng thái: ' + t);
    const pr = await clients.a.rpc('get_presence', { ids: [users.b] }); assert(!pr.error && pr.data[0].last_seen === null, 'RPC vẫn trả last_seen');
    const ph = await clients.a.from('profiles').select('phone').eq('id', users.b); assert(!!ph.error, 'đọc được cột phone');
  });
} catch (e) { fail++; console.log('✖ LỖI chung —', e.stack); }
finally {
  await b.close().catch(() => {});
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  console.log(`\n${pass} đạt / ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm`);
  process.exit(fail ? 1 : 0);
}
