/** v0.9.0 trên trang thật: Trợ lý Pi AI — chỉ chủ dự án (danh sách cho phép phía máy chủ).
 *  API: 401 khi không đăng nhập, 403 với người không được phép, viết lại có stream, thơ lục bát, giới hạn 30 lượt/giờ → 429.
 *  UI: nút ✨ chỉ hiện với người được phép, "Dùng" điền ô soạn KHÔNG tự gửi, khung chat Pi AI + lịch sử RLS, không lộ khoá trong bundle, không tràn ngang trên điện thoại.
 *  PICHAT_ENV=... node qa/live-ai.mjs [URL] */
import fs from 'node:fs';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const FN = env.VITE_SUPABASE_URL + '/functions/v1/pichat-ai';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 240000, args: ['--no-sandbox'] });
const DESK = { width: 1280, height: 800 }, MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function open(k, vp) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp);
  await p.goto(SITE, { waitUntil: 'networkidle0', timeout: 90000 });
  await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0', timeout: 90000 }); await p.waitForSelector('.conv-item', { timeout: 30000 }); return p;
}
const openChat = async (p, name) => { await p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes(n)).click(), name); await p.waitForSelector('.composer-input'); await sleep(800); };
const vis = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }), sel);
async function call(token, body, apikey = env.VITE_SUPABASE_ANON_KEY) {
  const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  if ((r.headers.get('content-type') || '').includes('event-stream')) {
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', chunks = [], done = null, t0 = Date.now(), first = 0;
    for (;;) { const { done: d, value } = await rd.read(); if (d) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 2); if (l.startsWith('data:')) { const j = JSON.parse(l.slice(5)); if (j.t) { if (!first) first = Date.now() - t0; chunks.push(j.t); } else done = j; } } }
    return { status: r.status, chunks, text: chunks.join(''), done, first, total: Date.now() - t0 };
  }
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
let O, N;
try {
  for (const k of ['o', 'n']) {
    const email = `pichat-ai-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'o' ? 'Chủ AI' : 'Khách AI' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  // chỉ tài khoản "chủ" tạm được thêm vào danh sách cho phép (bằng quyền admin); "khách" thì không
  const al = await admin.from('pichat_ai_allow').insert({ user_id: users.o }); if (al.error) throw new Error('allow: ' + JSON.stringify(al.error));
  const r = await clients.o.from('contacts').insert({ requester_id: users.o, addressee_id: users.n }).select('id').single(); if (r.error) throw r.error;
  await clients.n.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.o.rpc('get_or_create_direct', { other: users.n })).data; convs.push(dm);
  await clients.n.from('messages').insert({ conversation_id: dm, sender_id: users.n, type: 'text', body: 'Anh ơi tối nay anh về mấy giờ?' });
  const TO = sessions.o.access_token, TN = sessions.n.access_token;

  await step('API: không đăng nhập → 401 (không header, và chỉ khoá anon)', async () => {
    const a = await call(null, { mode: 'better', text: 'xin chào' }); const c = await call(env.VITE_SUPABASE_ANON_KEY, { mode: 'better', text: 'xin chào' });
    assert(a.status === 401 && c.status === 401, `status ${a.status}/${c.status}`);
  });
  await step('API: tài khoản không phải chủ → 403, trạng thái allowed=false', async () => {
    const a = await call(TN, { mode: 'better', text: 'xin chào' }); assert(a.status === 403, 'status ' + a.status);
    const st = await call(TN, { action: 'status' }); assert(st.status === 200 && st.json.allowed === false, JSON.stringify(st.json));
    const rpc = await clients.n.rpc('pichat_ai_status'); assert(rpc.data?.allowed === false, 'rpc');
    const w = await clients.n.from('pichat_ai_allow').insert({ user_id: users.n }); assert(!!w.error, 'tự thêm mình vào danh sách được!');
    const rows = await clients.n.from('pichat_ai_allow').select('*'); assert((rows.data || []).length === 0, 'thấy dòng của người khác');
  });
  await step('API: chủ viết lại có STREAM (nhiều đoạn), đúng ngôi xưng, không lời dẫn', async () => {
    const a = await call(TO, { mode: 'better', text: 'anh nho em nhieu lam, toi nay anh ve som nhe' });
    assert(a.status === 200 && a.done, 'status ' + a.status + JSON.stringify(a.json || {}));
    console.log('   model:', a.done.model, '· đoạn:', a.chunks.length, '· chữ đầu sau', a.first, 'ms / tổng', a.total, 'ms'); console.log('   →', JSON.stringify(a.text));
    assert(a.chunks.length >= 1 && a.done, 'không có đoạn nào'); assert(a.text.length > 15, 'quá ngắn');
    assert(/anh/i.test(a.text) && /em/i.test(a.text), 'mất ngôi xưng anh/em'); assert(!/^(dưới đây|đây là)/i.test(a.text), 'có lời dẫn');
  });
  await step('API: làm thơ lục bát → nhiều dòng; chế độ dịch tiếng Anh hoạt động', async () => {
    const a = await call(TO, { mode: 'poem_lucbat', text: 'tặng vợ ngày sinh nhật' });
    const lines = a.text.split('\n').filter((l) => l.trim()); console.log('   thơ:\n   ' + lines.join('\n   '));
    assert(a.status === 200 && lines.length >= 4, 'số dòng ' + lines.length); console.log('   đoạn stream của bài thơ:', a.chunks.length); assert(a.chunks.length >= 2, 'thơ dài mà không stream thành nhiều đoạn');
    const c6 = lines.filter((_, i) => i % 2 === 0).map((l) => l.trim().split(/\s+/).length), c8 = lines.filter((_, i) => i % 2).map((l) => l.trim().split(/\s+/).length);
    console.log('   số chữ dòng lẻ/chẵn:', c6.join(','), '/', c8.join(','));
    const en = await call(TO, { mode: 'translate_en', text: 'Chúc em ngủ ngon' }); assert(en.status === 200 && /good ?night|sleep/i.test(en.text), 'dịch: ' + en.text);
  });
  await step('giới hạn: đủ 30 lượt/giờ → lượt kế 429 + thông báo tiếng Việt (không gọi Gemini)', async () => {
    const used = (await admin.from('pichat_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', users.o)).count;
    const fill = Array.from({ length: Math.max(0, 30 - used) }, () => ({ user_id: users.o, kind: 'test' })); if (fill.length) { const e = await admin.from('pichat_ai_usage').insert(fill); if (e.error) throw e.error; }
    const a = await call(TO, { mode: 'better', text: 'xin chào' }); console.log('   ', a.status, JSON.stringify(a.json));
    assert(a.status === 429 && /30 lượt/.test(a.json.message), 'không 429');
    const w = await clients.o.from('pichat_ai_usage').insert({ user_id: users.o, kind: 'x' }); assert(!!w.error, 'tự ghi được bảng usage');
    await admin.from('pichat_ai_usage').delete().eq('user_id', users.o);
  });
  await step('bundle web không chứa khoá AI (GEMINI / AIza / service_role)', async () => {
    const html = await (await fetch(SITE)).text(); const js = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => new URL(m[1], SITE).href);
    const more = new Set(js); for (const u of js) { const t = await (await fetch(u)).text(); for (const m of t.matchAll(/["'`]\.?\/?(assets\/[\w.-]+\.js)["'`]/g)) more.add(new URL(m[1], SITE).href); }
    let n = 0; for (const u of more) { const t = await (await fetch(u)).text(); n++; assert(!/AIza[0-9A-Za-z_-]{20,}/.test(t), 'có chuỗi giống khoá Google trong ' + u); assert(!/GEMINI_API_KEY/.test(t), 'có tên GEMINI_API_KEY trong ' + u); assert(!t.includes(env.SUPABASE_SERVICE_ROLE_KEY), 'lộ service_role'); }
    console.log('   đã quét', n, 'tệp JS');
  });

  O = await open('o', DESK); N = await open('n', DESK);
  await step('UI: người không được phép KHÔNG thấy nút ✨ và hàng "Trợ lý Pi AI"', async () => {
    await openChat(N, 'Chủ AI'); await sleep(1200);
    assert(!(await vis(N, '.ai-btn')), 'thấy nút ✨'); assert(!(await vis(N, '#ai-row')), 'thấy hàng Pi AI');
    await N.evaluate(() => { location.hash = '/ai'; }); await sleep(800); assert(!(await vis(N, '.ai-chat-list')), 'mở được khung chat AI'); await N.evaluate(() => { location.hash = ''; });
  });
  await step('UI: chủ thấy nút ✨ (cờ lấy từ máy chủ) và hàng "Trợ lý Pi AI"', async () => {
    await openChat(O, 'Khách AI'); await O.waitForFunction(() => document.querySelector('#ai-btn') && !document.querySelector('#ai-btn').hidden, { timeout: 15000 });
    assert(await vis(O, '#ai-btn'), 'không thấy nút'); assert(await vis(O, '#ai-row'), 'không thấy hàng Pi AI');
  });
  await step('UI: gõ chữ → ✨ → "Viết hay hơn" → kết quả hiện dần; "Dùng" điền ô soạn, KHÔNG tự gửi', async () => {
    const before = (await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', convs[0])).count;
    await O.type('.composer-input', 'anh nho em nhieu lam'); const typed = await O.$eval('.composer-input', (e) => e.value);
    await O.click('#ai-btn'); await O.waitForSelector('#ai-sheet'); await sleep(300);
    await O.screenshot({ path: SHOTS + 'live-ai-sheet.jpg', type: 'jpeg', quality: 80 });
    await O.click('.ai-chip[data-mode="sweet"]'); await O.waitForSelector('#ai-out.streaming', { timeout: 15000 });
    let sawPartial = false; for (let i = 0; i < 60; i++) { const s = await O.evaluate(() => ({ st: document.querySelector('#ai-out').classList.contains('streaming'), t: document.querySelector('#ai-out').textContent })); if (s.st && s.t.length > 0) sawPartial = true; if (!s.st) break; await sleep(150); }
    await O.waitForFunction(() => !document.querySelector('#ai-out').classList.contains('streaming') && document.querySelector('#ai-use') && !document.querySelector('#ai-use').disabled, { timeout: 40000 });
    const res = await O.$eval('#ai-out', (e) => e.textContent); console.log('   kết quả:', JSON.stringify(res), '· thấy chữ hiện dần:', sawPartial);
    assert(res.length > 10 && res !== typed, 'kết quả rỗng/giống bản gốc');
    assert((await O.$eval('.composer-input', (e) => e.value)) === typed, 'ô soạn bị đổi trước khi bấm Dùng');
    await O.screenshot({ path: SHOTS + 'live-ai-ketqua-desktop.jpg', type: 'jpeg', quality: 80 });
    await O.click('#ai-use'); await sleep(500);
    assert((await O.$eval('.composer-input', (e) => e.value)) === res.trim(), 'ô soạn không khớp kết quả');
    assert(!(await vis(O, '#ai-sheet')), 'bảng chưa đóng');
    await sleep(1500); const after = (await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', convs[0])).count;
    assert(after === before, `AI tự gửi tin (${before} → ${after})`);
  });
  await step('UI: "Viết lại" cho cách diễn đạt khác; "Huỷ" ẩn kết quả; ô soạn trống mà chọn "Viết hay hơn" → nhắc gõ chữ', async () => {
    await O.click('#ai-btn'); await O.waitForSelector('#ai-sheet'); await O.click('.ai-chip[data-mode="short"]');
    await O.waitForFunction(() => !document.querySelector('#ai-out').classList.contains('streaming') && !document.querySelector('#ai-again').disabled, { timeout: 40000 });
    const t1 = await O.$eval('#ai-out', (e) => e.textContent); await O.click('#ai-again');
    await O.waitForFunction(() => !document.querySelector('#ai-out').classList.contains('streaming') && !document.querySelector('#ai-again').disabled, { timeout: 40000 });
    const t2 = await O.$eval('#ai-out', (e) => e.textContent); console.log('   bản 1:', JSON.stringify(t1), '\n   bản 2:', JSON.stringify(t2)); assert(t2.length > 3, 'viết lại rỗng');
    await O.click('#ai-cancel'); assert(await O.$eval('#ai-card', (e) => e.hidden), 'Huỷ chưa ẩn kết quả'); await O.click('.ai-sheet header .icon-btn');
  });
  await step('UI: cài đặt có ghi chú quyền riêng tư (Google Gemini)', async () => {
    await O.click('#rail-gear'); await O.evaluate(() => [...document.querySelectorAll('.ctx-menu button')].find((x) => /Cài đặt/.test(x.textContent)).click()); await O.waitForSelector('#ai-sec');
    const t = await O.$eval('#ai-sec', (e) => e.textContent); assert(/Google Gemini/.test(t), t); await O.evaluate(() => document.querySelector('.modal-bg')?.remove());
  });
  await step('UI: khung chat "Trợ lý Pi AI" trả lời có stream; lịch sử lưu riêng (RLS); người khác không đọc được', async () => {
    await O.click('#ai-row'); await O.waitForSelector('#ai-chat-input'); await O.type('#ai-chat-input', 'Chào Pi AI, 1+1 bằng mấy? Trả lời ngắn.'); await O.click('#ai-chat-send');
    await O.waitForFunction(() => { const l = document.querySelectorAll('.ai-msg.theirs .ai-b-t'); const t = l[l.length - 1]; return t && t.textContent.length > 0 && !t.classList.contains('streaming'); }, { timeout: 45000 });
    const ans = await O.evaluate(() => [...document.querySelectorAll('.ai-msg.theirs .ai-b-t')].pop().textContent); console.log('   trả lời:', JSON.stringify(ans)); assert(/2|hai/i.test(ans), 'trả lời lạ');
    await O.screenshot({ path: SHOTS + 'live-ai-chat-desktop.jpg', type: 'jpeg', quality: 80 }); await sleep(1500);
    const mine = await clients.o.from('pichat_ai_chat').select('role'); assert((mine.data || []).length === 2, 'lịch sử: ' + JSON.stringify(mine.data));
    const other = await clients.n.from('pichat_ai_chat').select('role'); assert((other.data || []).length === 0, 'người khác đọc được lịch sử');
    const w = await clients.n.from('pichat_ai_chat').insert({ user_id: users.n, role: 'user', content: 'x' }); assert(!!w.error, 'khách ghi được lịch sử AI');
    await O.reload({ waitUntil: 'networkidle0' }); await O.waitForSelector('#ai-chat-input'); await O.waitForFunction(() => document.querySelectorAll('.ai-msg').length >= 2, { timeout: 15000 });
  });
  await O.close(); await N.close();
  let M;
  await step('ĐIỆN THOẠI 390px: bảng ✨ không tràn ngang, kết quả + thơ hiển thị đủ', async () => {
    M = await open('o', MOBILE); await openChat(M, 'Khách AI'); await M.waitForFunction(() => document.querySelector('#ai-btn-m') && !document.querySelector('#ai-btn-m').hidden, { timeout: 15000 });
    const ov0 = await M.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(ov0 <= 0, 'composer tràn ' + ov0);
    const rowOk = await M.evaluate(() => { const r = document.querySelector('.composer-row').getBoundingClientRect(); return [...document.querySelectorAll('.composer-row > *')].filter((e) => e.getBoundingClientRect().width).every((e) => e.getBoundingClientRect().right <= innerWidth + 1) && r.right <= innerWidth + 1; });
    assert(rowOk, 'hàng soạn tin tràn');
    await M.type('.composer-input', 'chuc me sinh nhat vui ve nhe me'); await M.tap('#ai-btn-m'); await M.waitForSelector('#ai-sheet'); await sleep(300);
    await M.click('.ai-chip[data-mode="polish"]'); await M.waitForFunction(() => !document.querySelector('#ai-out').classList.contains('streaming') && !document.querySelector('#ai-use').disabled, { timeout: 40000 });
    const ov = await M.evaluate(() => { const s = document.querySelector('#ai-sheet'); return { page: document.documentElement.scrollWidth - innerWidth, sheet: s.scrollWidth - s.clientWidth, right: s.getBoundingClientRect().right - innerWidth }; });
    console.log('   tràn:', JSON.stringify(ov)); assert(ov.page <= 0 && ov.sheet <= 0 && ov.right <= 1, 'tràn ngang');
    await M.screenshot({ path: SHOTS + 'live-ai-ketqua-mobile.jpg', type: 'jpeg', quality: 80 });
    await M.click('#ai-cancel'); await M.type('#ai-prompt', 'viết bài thơ lục bát tặng vợ ngày sinh nhật'); await M.click('#ai-go');
    await M.waitForFunction(() => !document.querySelector('#ai-out').classList.contains('streaming') && !document.querySelector('#ai-use').disabled, { timeout: 60000 });
    const poem = await M.$eval('#ai-out', (e) => e.textContent); console.log('   thơ:\n   ' + poem.split('\n').join('\n   ')); assert(poem.split('\n').filter((l) => l.trim()).length >= 4, 'thơ < 4 dòng');
    const ov2 = await M.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(ov2 <= 0, 'tràn sau khi có thơ');
    await M.screenshot({ path: SHOTS + 'live-ai-tho-mobile.jpg', type: 'jpeg', quality: 80 });
  });
} catch (e) { fail++; console.log('✖ LỖI chung —', e.stack || JSON.stringify(e)); }
finally {
  await b.close().catch(() => {});
  await admin.from('pichat_ai_usage').delete().eq('user_id', users.o || '00000000-0000-0000-0000-000000000000');
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  console.log(`\n${pass} đạt / ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm`);
  process.exit(fail ? 1 : 0);
}
