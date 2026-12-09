/** v0.9.1 trên trang thật: Phím tắt iOS "Pi AI" — token cá nhân.
 *  Gọi thẳng Edge Function pichat-ai-shortcut bằng fetch (như Phím tắt): 401 token thiếu/sai/thu hồi, 403 ngoài allowlist, viết lại OK, nhãn tiếng Việt, "Yêu cầu riêng", 429 dùng chung giới hạn 30/giờ.
 *  UI (điện thoại 390px): chỉ chủ thấy mục "Phím tắt Pi AI cho iPhone" trong Cá nhân; tạo/chép/thu hồi token; hướng dẫn không tràn ngang; token không lộ ngoài #sc-token.
 *  Tài khoản test tạm được thêm vào allowlist rồi gỡ + xoá khi xong. PICHAT_ENV=... node qa/live-shortcut.mjs [URL] */
import fs from 'node:fs';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = process.env.SHOTS || '/workspace/pichat/qa-shots/';
const FN = env.VITE_SUPABASE_URL + '/functions/v1/pichat-ai-shortcut';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const call = async (headers, body) => { const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const bearer = (t) => ({ Authorization: 'Bearer ' + t });
let b;
try {
  for (const k of ['o', 'n']) {
    const email = `pichat-sc-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'o' ? 'Chủ Phím Tắt' : 'Khách Phím Tắt' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  const al = await admin.from('pichat_ai_allow').insert({ user_id: users.o }); if (al.error) throw new Error('allow: ' + JSON.stringify(al.error));
  let TOK, TOKID, NTOK;
  await step('RPC: chủ tạo token (pcs_…, DB chỉ lưu hash); khách (ngoài allowlist) KHÔNG tạo được; client không đọc được token_hash', async () => {
    const r = await clients.o.rpc('pichat_ai_token_create', { p_label: 'iPhone test' }); assert(!r.error, JSON.stringify(r.error));
    TOK = r.data.token; TOKID = r.data.id; assert(/^pcs_[0-9a-f]{64}$/.test(TOK), 'định dạng token');
    const row = await admin.from('pichat_ai_tokens').select('token_hash').eq('id', TOKID).single(); assert(row.data.token_hash === sha(TOK) && row.data.token_hash !== TOK, 'hash không khớp');
    const bad = await clients.n.rpc('pichat_ai_token_create', { p_label: 'x' }); assert(!!bad.error, 'khách tạo được token');
    const rd = await clients.o.from('pichat_ai_tokens').select('token_hash'); assert(!!rd.error, 'đọc được token_hash');
    const list = await clients.o.from('pichat_ai_tokens').select('id,label,last_used_at'); assert(list.data.length === 1, 'danh sách');
    const other = await clients.n.from('pichat_ai_tokens').select('id'); assert((other.data || []).length === 0, 'khách thấy token của chủ');
  });
  await step('API: không token / sai token / chỉ khoá anon / JWT người dùng → 401', async () => {
    const cases = [{}, bearer('pcs_' + 'a'.repeat(64)), bearer('abc'), bearer(env.VITE_SUPABASE_ANON_KEY), bearer(sessions.o.access_token), { 'x-pichat-token': 'pcs_' + 'b'.repeat(64) }];
    for (const h of cases) { const r = await call(h, { mode: 'better', text: 'xin chào' }); assert(r.status === 401, 'status ' + r.status + ' ' + JSON.stringify(h).slice(0, 30)); assert(r.j.text === 'xin chào' && /Token/i.test(r.j.notice), 'thiếu text/notice: ' + JSON.stringify(r.j)); }
  });
  await step('API: token hợp lệ + "Viết hay hơn" (nhãn tiếng Việt) → 200, text + notice, last_used_at được ghi, tốn 1 lượt', async () => {
    const before = (await admin.from('pichat_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', users.o)).count;
    const r = await call(bearer(TOK), { mode: 'Viết hay hơn', text: 'anh nho em nhieu lam, toi nay anh ve som nhe' }); console.log('   →', JSON.stringify(r.j.text), '· model', r.j.model, '· còn', r.j.remaining);
    assert(r.status === 200 && r.j.ok && r.j.text.length > 12, JSON.stringify(r.j)); assert(/anh/i.test(r.j.text) && /em/i.test(r.j.text), 'mất ngôi xưng'); assert(/dán/i.test(r.j.notice), 'notice');
    const after = (await admin.from('pichat_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', users.o)).count; assert(after === before + 1, `lượt ${before}→${after}`);
    const lu = await admin.from('pichat_ai_tokens').select('last_used_at').eq('id', TOKID).single(); assert(!!lu.data.last_used_at, 'last_used_at');
  });
  await step('API: "Thơ lục bát" ra thơ nhiều dòng; "Yêu cầu riêng" dùng prompt (+ văn bản bôi đen); x-pichat-token cũng được', async () => {
    const p = await call(bearer(TOK), { mode: 'Thơ lục bát', text: 'tặng vợ ngày sinh nhật' }); const lines = (p.j.text || '').split('\n').filter((l) => l.trim()); console.log('   thơ:\n   ' + lines.join('\n   '));
    assert(p.status === 200 && lines.length >= 4, 'thơ ' + lines.length);
    const q = await call({ 'x-pichat-token': TOK }, { mode: 'Yêu cầu riêng', prompt: 'viết lời chúc ngắn gọn 1 câu', text: 'chúc mừng sinh nhật mẹ' }); console.log('   yêu cầu riêng →', JSON.stringify(q.j.text)); assert(q.status === 200 && q.j.text.length > 5, JSON.stringify(q.j));
    const e = await call(bearer(TOK), { mode: 'Viết hay hơn', text: '' }); assert(e.status === 400 && /bôi đen/.test(e.j.notice), JSON.stringify(e.j));
  });
  await step('API: khách ngoài allowlist có token (do admin chèn) → 403; chủ bị gỡ allowlist → 403', async () => {
    NTOK = 'pcs_' + crypto.randomBytes(32).toString('hex'); const ins = await admin.from('pichat_ai_tokens').insert({ user_id: users.n, token_hash: sha(NTOK), label: 'khách' }); assert(!ins.error, JSON.stringify(ins.error));
    const r = await call(bearer(NTOK), { mode: 'better', text: 'xin chào' }); assert(r.status === 403 && r.j.error === 'forbidden', r.status + JSON.stringify(r.j)); assert(r.j.text === 'xin chào', 'echo');
    await admin.from('pichat_ai_allow').delete().eq('user_id', users.o); const r2 = await call(bearer(TOK), { mode: 'better', text: 'xin chào' }); assert(r2.status === 403, 'gỡ allowlist: ' + r2.status);
    await admin.from('pichat_ai_allow').insert({ user_id: users.o });
  });
  await step('giới hạn: dùng chung 30 lượt/giờ với app → 429; pichat-ai (JWT) cũng bị 429 vì cùng bộ đếm', async () => {
    const used = (await admin.from('pichat_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', users.o).gte('created_at', new Date(Date.now() - 3600e3).toISOString())).count;
    const fill = Array.from({ length: Math.max(0, 30 - used) }, () => ({ user_id: users.o, kind: 'test' })); if (fill.length) { const e = await admin.from('pichat_ai_usage').insert(fill); assert(!e.error, JSON.stringify(e.error)); }
    const r = await call(bearer(TOK), { mode: 'better', text: 'xin chào' }); console.log('   ', r.status, JSON.stringify(r.j)); assert(r.status === 429 && /30 lượt/.test(r.j.notice) && r.j.text === 'xin chào', 'không 429');
    const app = await fetch(env.VITE_SUPABASE_URL + '/functions/v1/pichat-ai', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.VITE_SUPABASE_ANON_KEY, ...bearer(sessions.o.access_token) }, body: JSON.stringify({ mode: 'better', text: 'xin chào' }) }); assert(app.status === 429, 'app status ' + app.status);
    await admin.from('pichat_ai_usage').delete().eq('user_id', users.o);
  });
  await step('thu hồi token (RPC) → 401 ngay; không thu hồi được token của người khác', async () => {
    const x = await clients.n.rpc('pichat_ai_token_revoke', { p_id: TOKID }); assert(x.data === false, 'khách thu hồi được token của chủ');
    const r = await clients.o.rpc('pichat_ai_token_revoke', { p_id: TOKID }); assert(r.data === true, 'thu hồi'); const c = await call(bearer(TOK), { mode: 'better', text: 'xin chào' }); assert(c.status === 401, 'sau thu hồi: ' + c.status);
  });
  await step('bundle web không chứa khoá AI / service_role / token', async () => {
    const html = await (await fetch(SITE)).text(); const js = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => new URL(m[1], SITE).href);
    const all = new Set(js); for (const u of js) { const t = await (await fetch(u)).text(); for (const m of t.matchAll(/["'`]\.?\/?(assets\/[\w.-]+\.js)["'`]/g)) all.add(new URL(m[1], SITE).href); }
    for (const u of all) { const t = await (await fetch(u)).text(); assert(!/AIza[0-9A-Za-z_-]{20,}/.test(t) && !/GEMINI_API_KEY/.test(t) && !t.includes(env.SUPABASE_SERVICE_ROLE_KEY) && !t.includes(TOK), 'lộ bí mật trong ' + u); }
  });
  if (!process.env.SKIP_UI) {
    b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 240000, args: ['--no-sandbox'] });
    const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const open = async (k) => { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(MOBILE); await p.goto(SITE, { waitUntil: 'networkidle0', timeout: 90000 });
      await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k])); await p.reload({ waitUntil: 'networkidle0', timeout: 90000 }); await p.waitForSelector('.conv-item, .empty', { timeout: 30000 }); return p; };
    const tab = async (p) => { await p.evaluate(() => document.querySelector('.tab[data-tab="me"]').click()); await p.waitForSelector('#me-settings'); await sleep(500); };
    await step('UI (điện thoại): khách KHÔNG thấy mục "Phím tắt Pi AI cho iPhone"', async () => {
      const N = await open('n'); await tab(N); await sleep(1200); assert(!(await N.$('#me-ai-shortcut')), 'khách thấy mục phím tắt'); await N.close();
    });
    let O;
    await step('UI (điện thoại): chủ thấy mục trong Cá nhân; tạo token → hiện 1 lần, nút Chép bật; hướng dẫn không tràn ngang', async () => {
      O = await open('o'); await tab(O); await O.waitForSelector('#me-ai-shortcut', { timeout: 15000 });
      await O.screenshot({ path: SHOTS + 'live-shortcut-canhan-mobile.jpg', type: 'jpeg', quality: 80 });
      await O.click('#me-ai-shortcut'); await O.waitForSelector('#sc-panel'); await O.waitForFunction(() => document.querySelectorAll('.sc-tok').length >= 0 && !/Đang tải/.test(document.querySelector('#sc-panel').textContent), { timeout: 15000 });
      await O.click('#sc-create'); await O.waitForSelector('#sc-token', { timeout: 15000 }); const shown = await O.$eval('#sc-token', (e) => e.textContent); assert(/^pcs_[0-9a-f]{64}$/.test(shown), 'token hiển thị'); 
      assert(!(await O.$eval('#sc-copy-token', (e) => e.disabled)), 'nút chép tắt'); assert(await O.evaluate(() => document.querySelectorAll('.sc-tok').length) === 2, 'danh sách token');
      await O.evaluate(() => { const t = document.querySelector('#sc-token'); t.dataset.real = t.textContent; t.textContent = 'pcs_' + '•'.repeat(40) + ' (che trong ảnh chụp)'; }); // ảnh chụp không chứa token thật
      await O.screenshot({ path: SHOTS + 'live-shortcut-token-mobile.jpg', type: 'jpeg', quality: 80 });
      await O.evaluate(() => { const t = document.querySelector('#sc-token'); t.textContent = t.dataset.real; delete t.dataset.real; });
      const ov = await O.evaluate(() => { const m = document.querySelector('.sc-modal .modal'); return { page: document.documentElement.scrollWidth - innerWidth, modal: m.scrollWidth - m.clientWidth, right: m.getBoundingClientRect().right - innerWidth }; }); console.log('   tràn:', JSON.stringify(ov)); assert(ov.page <= 0 && ov.modal <= 0 && ov.right <= 1, 'tràn ngang');
      await O.evaluate(() => document.querySelector('#sc-guide').scrollIntoView()); await sleep(300); await O.screenshot({ path: SHOTS + 'live-shortcut-huongdan-mobile.jpg', type: 'jpeg', quality: 80 });
      await O.evaluate(() => { const s = document.querySelectorAll('.sc-step'); s[5]?.scrollIntoView(); }); await sleep(300); await O.screenshot({ path: SHOTS + 'live-shortcut-buoc6-mobile.jpg', type: 'jpeg', quality: 80 });
      const leak = await O.evaluate((t) => [...document.body.querySelectorAll('*')].filter((e) => !e.children.length && e.textContent.includes(t) && e.id !== 'sc-token').length, shown); assert(leak === 0, 'token lộ ở chỗ khác trong giao diện');
      globalThis.__shown = shown;
    });
    await step('UI: token vừa tạo từ app dùng được qua API; bấm Thu hồi → 401', async () => {
      const r = await call(bearer(globalThis.__shown), { mode: 'Ngắn gọn', text: 'Tối nay anh sẽ về muộn một chút vì còn họp, em ăn cơm trước nhé.' }); console.log('   →', JSON.stringify(r.j.text)); assert(r.status === 200, JSON.stringify(r.j));
      O.on('dialog', (d) => d.accept()); await O.evaluate((id) => document.querySelector('[data-revoke]').click(), 0); await O.waitForFunction(() => document.querySelectorAll('.sc-tok.off').length >= 2, { timeout: 15000 });
      const r2 = await call(bearer(globalThis.__shown), { mode: 'better', text: 'xin chào' }); assert(r2.status === 401, 'sau thu hồi: ' + r2.status);
    });
    await O.close(); await b.close();
  }
} catch (e) { fail++; console.log('✖ LỖI chung —', e.stack || JSON.stringify(e)); }
finally {
  await b?.close().catch(() => {});
  await admin.from('pichat_ai_usage').delete().eq('user_id', users.o || '00000000-0000-0000-0000-000000000000');
  if (users.o) await admin.from('pichat_ai_allow').delete().eq('user_id', users.o);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  const left = await admin.from('pichat_ai_allow').select('user_id', { count: 'exact', head: true });
  console.log(`\n${pass} đạt / ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm và gỡ khỏi allowlist (allowlist còn ${left.count} dòng)`);
  process.exit(fail ? 1 : 0);
}
