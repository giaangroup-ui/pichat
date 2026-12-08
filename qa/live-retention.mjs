/** v0.6.2 tự xoá tệp > 90 ngày trên trang thật: user tạm có tệp cũ (lùi ngày bằng quyền admin, chỉ cho test), chạy Edge Function, kiểm tra: tệp cũ mất khỏi Storage,
 *  tin nhắn còn + hiện "đã hết hạn", tệp mới / Cloud của tôi / avatar còn nguyên, chạy lại không lặp. Dọn sạch sau khi chạy. */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2] || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const FN = env.VITE_SUPABASE_URL + '/functions/v1/pichat-retention';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const run = async (body) => { const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pichat-secret': env.PICHAT_PUSH_WEBHOOK_SECRET }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const exists = async (bucket, path) => { const i = path.lastIndexOf('/'); const { data } = await admin.storage.from(bucket).list(path.slice(0, i), { search: path.slice(i + 1) }); return !!data?.some((o) => o.name === path.slice(i + 1)); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, args: ['--no-sandbox'] });
const paths = {}, ids = {}, convs = [];
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-ret-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Lưu Trữ An' : 'Lưu Trữ Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data;
  const self = (await clients.a.rpc('get_or_create_self')).data; convs.push(dm, self);
  const up = async (conv, name, type, mime = 'image/png') => {
    const path = `conv/${conv}/${users.a}/${tag}-${name}`;
    const u = await clients.a.storage.from('chat').upload(path, PNG, { contentType: mime }); if (u.error) throw new Error('upload ' + name + ': ' + u.error.message);
    const m = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type, body: null, attachment: { path, name, size: PNG.length, mime } }).select('id').single(); if (m.error) throw m.error;
    paths[name] = path; ids[name] = m.data.id;
  };
  await up(dm, 'cu.png', 'image'); await up(dm, 'cu-tai-lieu.pdf', 'file', 'application/pdf'); await up(dm, 'moi.png', 'image'); await up(self, 'cloud-cu.png', 'image');
  const t = await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'Tin chữ cũ vẫn phải còn' }).select('id').single(); ids.text = t.data.id;
  const av = `${users.a}/${tag}-avatar.png`; const au = await clients.a.storage.from('avatars').upload(av, PNG, { contentType: 'image/png' }); if (au.error) throw au.error;
  const old = new Date(Date.now() - 100 * 86400e3).toISOString(); // chỉ test: lùi ngày bằng quyền admin
  for (const n of ['cu.png', 'cu-tai-lieu.pdf', 'cloud-cu.png']) await admin.from('messages').update({ created_at: old }).eq('id', ids[n]);
  await admin.from('messages').update({ created_at: old }).eq('id', ids.text);

  await step('không xác thực → 401; chạy thử (dry_run) đếm đúng ≥ 2 tệp mà KHÔNG xoá gì', async () => {
    const r = await fetch(FN, { method: 'POST', body: '{}' }); assert(r.status === 401, 'status ' + r.status);
    const d = await run({ type: 'dry_run' }); assert(d.status === 200 && d.days === 90 && d.files >= 2, JSON.stringify(d));
    assert(await exists('chat', paths['cu.png']) && await exists('chat', paths['cu-tai-lieu.pdf']), 'dry run đã xoá tệp!');
  });
  await step('chạy thật: xoá tệp cũ qua Storage API', async () => {
    const d = await run({ type: 'run' }); assert(d.status === 200 && d.deleted >= 2 && d.marked >= 2 && d.failed === 0, JSON.stringify(d));
    assert(!(await exists('chat', paths['cu.png'])), 'ảnh cũ vẫn còn'); assert(!(await exists('chat', paths['cu-tai-lieu.pdf'])), 'file cũ vẫn còn');
  });
  await step('tệp mới, Cloud của tôi (dù cũ), avatar đều còn nguyên', async () => {
    assert(await exists('chat', paths['moi.png']), 'tệp mới bị xoá'); assert(await exists('chat', paths['cloud-cu.png']), 'tệp Cloud bị xoá'); assert(await exists('avatars', av), 'avatar bị xoá');
  });
  await step('tin nhắn còn đủ; tệp cũ đánh dấu hết hạn (không còn path); tin chữ/Cloud/mới không bị đổi', async () => {
    const rows = (await admin.from('messages').select('id,type,body,attachment,attachment_expired_at').in('id', Object.values(ids))).data;
    assert(rows.length === 5, 'mất dòng tin: ' + rows.length);
    const by = (n) => rows.find((x) => x.id === ids[n]);
    for (const n of ['cu.png', 'cu-tai-lieu.pdf']) { const m = by(n); assert(m.attachment_expired_at && !m.attachment.path && m.attachment.name === n, n + ' chưa đánh dấu: ' + JSON.stringify(m)); }
    assert(!by('moi.png').attachment_expired_at && by('moi.png').attachment.path, 'tin mới bị đổi'); assert(!by('cloud-cu.png').attachment_expired_at && by('cloud-cu.png').attachment.path, 'tin Cloud bị đổi');
    assert(by('text').body === 'Tin chữ cũ vẫn phải còn' && !by('text').attachment_expired_at, 'tin chữ bị đổi');
  });
  await step('chạy lại không lặp (idempotent): deleted = 0', async () => {
    const d = await run({ type: 'run' }); assert(d.status === 200 && d.deleted === 0 && d.failed === 0, JSON.stringify(d));
  });
  await step('app thật: tệp cũ hiện "đã hết hạn", ảnh mới vẫn xem được, Cloud giữ nguyên, ghi chú trong Cài đặt', async () => {
    const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.([6-9]|\d\d)\./.test(v.v), 'version ' + v.v);
    const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 800 });
    await p.goto(SITE, { waitUntil: 'networkidle0' });
    await p.evaluate((k, val) => localStorage.setItem(k, val), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
    await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 20000 });
    await p.evaluate(() => [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name')?.textContent === 'Lưu Trữ An').click());
    await p.waitForFunction(() => document.querySelectorAll('.expired-card').length >= 2, { timeout: 20000 });
    const k = await p.$$eval('.expired-card', (c) => c.map((x) => x.dataset.kind + ':' + x.textContent));
    assert(k.some((x) => x.startsWith('image:Ảnh đã hết hạn')) && k.some((x) => x.startsWith('file:File đã hết hạn')), k.join('|'));
    await p.waitForFunction(() => { const i = document.querySelector('.msg[data-type="image"] img.img'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 20000 });
    assert(await p.evaluate(() => document.body.textContent.includes('Tin chữ cũ vẫn phải còn')), 'mất tin chữ');
    await sleep(300); await p.screenshot({ path: SHOTS + 'live-file-expired.png' });
    await p.click('#rail-gear'); await p.waitForFunction(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((x) => x.textContent.includes('Cài đặt')));
    await p.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')).click());
    await p.waitForSelector('#retention-note'); const note = await p.$eval('#retention-note', (e) => e.textContent);
    assert(/90 ngày/.test(note) && /Cloud của tôi lưu vĩnh viễn/.test(note), note);
    await ctx.close();
  });
} catch (e) { fail++; console.log('✖ lỗi thiết lập —', e.message); }
finally {
  for (const [n, p] of Object.entries(paths)) await admin.storage.from('chat').remove([p]).catch(() => {});
  await admin.storage.from('avatars').remove(users.a ? [`${users.a}/${tag}-avatar.png`] : []).catch(() => {});
  if (convs.length) await admin.from('conversations').delete().in('id', convs); // dọn hội thoại tạm của chính bài test này
  for (const k of Object.keys(users)) await admin.auth.admin.deleteUser(users[k]);
  await b.close();
  console.log(`\n${pass} đạt / ${fail} lỗi (đã dọn ${Object.keys(users).length} user tạm)`);
  process.exit(fail ? 1 : 0);
}
