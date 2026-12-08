/** v0.7.0 trên trang thật: (1) nút "Tải PiChat cho Windows" ở màn đăng nhập + Cài đặt; (2) chọn âm báo/âm lượng/Nghe thử lưu được sau khi tải lại;
 *  (3) cầu nối app Windows: giả lập window.pichatDesktop → web gửi update {level,count} vàng/đỏ, newMessage {urgent}, nhận "tắt tiếng 1 giờ" và "mở chat". Dọn sạch sau khi chạy. */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2] || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const DL = 'https://github.com/giaangroup-ui/pichat/releases/latest/download/PiChat-Setup.exe';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'] });
const instrument = () => {
  window.__pichatSoundLog = []; window.__plays = [];
  const orig = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__plays.push({ src: this.src, volume: this.volume }); return orig.call(this).catch(() => {}); };
};
const fakeDesktop = () => {
  window.__pd = { updates: [], news: [], ready: null, open: null, mute: null };
  window.pichatDesktop = { platform: 'win32', version: 'test',
    update: (s) => window.__pd.updates.push(s), newMessage: (m) => window.__pd.news.push(m), ready: (i) => { window.__pd.ready = i; },
    onOpenConv: (cb) => { window.__pd.open = cb; }, onMute: (cb) => { window.__pd.mute = cb; } };
};
async function login(page, k) {
  await page.goto(SITE, { waitUntil: 'networkidle0' });
  await page.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.rail', { timeout: 20000 });
}
async function openSettings(p) {
  await p.click('#rail-gear'); await p.waitForSelector('.ctx-menu');
  await p.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')).click());
  await p.waitForSelector('#snd-sec', { timeout: 10000 });
}
let P, D;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-snd-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Âm Báo An' : 'Âm Báo Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  await clients.b.rpc('mark_conversation', { conv: dm, seen: true });

  await step('trang thật 0.7.0; màn đăng nhập có nút "Tải PiChat cho Windows" trỏ tới bản cài mới nhất', async () => {
    const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.([7-9]|\d\d)\./.test(v.v), 'version ' + v.v);
    const L = await (await b.createBrowserContext()).newPage(); await L.setViewport({ width: 1100, height: 760 });
    await L.goto(SITE, { waitUntil: 'networkidle0' }); await L.waitForSelector('#login-download', { timeout: 15000 });
    const href = await L.$eval('#login-download', (a) => a.href); assert(href === DL, 'href ' + href);
    await L.screenshot({ path: SHOTS + 'live-login-download.png' }); await L.close();
  });

  P = await (await b.createBrowserContext()).newPage(); await P.setViewport({ width: 1280, height: 860 });
  await P.evaluateOnNewDocument(instrument); await login(P, 'b');
  await step('Cài đặt → Thông báo: có 3 ô chọn âm (gấp/thường/cuộc gọi), âm lượng, Nghe thử; nút tải bản Windows', async () => {
    await openSettings(P);
    for (const id of ['#snd-urgent', '#snd-normal', '#snd-call', '#snd-volume', '#snd-test-urgent', '#snd-test-normal', '#snd-test-call']) assert(await P.$(id), 'thiếu ' + id);
    const opts = await P.$$eval('#snd-urgent option', (o) => o.map((x) => x.textContent));
    assert(opts[0] === 'Tắt' && opts.length >= 13 && opts.some((t) => t.includes('Chọn tệp của tôi')), 'tuỳ chọn: ' + opts.join(','));
    const href = await P.$eval('#download-win', (a) => a.href); assert(href === DL, 'href ' + href);
    await P.$eval('#snd-sec', (e) => e.scrollIntoView({ block: 'center' })); await sleep(400);
    await P.screenshot({ path: SHOTS + 'live-sound-settings.png' });
    await P.$eval('#desktop-sec', (e) => e.scrollIntoView({ block: 'center' })); await sleep(400);
    await P.screenshot({ path: SHOTS + 'live-download-button.png' });
  });
  await step('đổi âm tin thường = Giọt nước, âm lượng 40%, Nghe thử tin gấp → phát đúng tệp, đúng âm lượng', async () => {
    await P.$eval('#snd-sec', (e) => e.scrollIntoView({ block: 'center' }));
    await P.select('#snd-normal', 'giot-nuoc'); await sleep(800);
    await P.$eval('#snd-volume', (e) => { e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert((await P.$eval('#snd-volume-val', (e) => e.textContent)) === '40%', 'nhãn âm lượng');
    await P.select('#snd-urgent', 'chuong-gap'); await sleep(800);
    await P.click('#snd-test-urgent'); await sleep(500);
    const log = await P.evaluate(() => window.__pichatSoundLog); const plays = await P.evaluate(() => window.__plays);
    assert(log.some((e) => e.slot === 'normal' && e.id === 'giot-nuoc'), 'không phát giọt nước');
    assert(log.at(-1).slot === 'urgent' && log.at(-1).id === 'chuong-gap' && Math.abs(log.at(-1).volume - 0.4) < 0.01, 'nghe thử ' + JSON.stringify(log.at(-1)));
    assert(plays.some((x) => x.src.endsWith('sounds/chuong-gap.wav') && Math.abs(x.volume - 0.4) < 0.01), 'Audio.play ' + JSON.stringify(plays.at(-1)));
    const ok = await P.evaluate(async () => (await fetch('sounds/chuong-gap.wav')).headers.get('content-type'));
    assert(/audio/.test(ok || ''), 'tệp âm thanh ' + ok);
  });
  await step('chọn "Tắt" cho cuộc gọi; tải lại trang → các lựa chọn vẫn giữ nguyên', async () => {
    await P.select('#snd-call', 'off');
    await P.reload({ waitUntil: 'networkidle0' }); await P.waitForSelector('.rail'); await openSettings(P);
    const v = await P.evaluate(() => ({ u: document.querySelector('#snd-urgent').value, n: document.querySelector('#snd-normal').value, c: document.querySelector('#snd-call').value, vol: document.querySelector('#snd-volume').value }));
    assert(v.u === 'chuong-gap' && v.n === 'giot-nuoc' && v.c === 'off' && v.vol === '40', JSON.stringify(v));
  });

  D = await (await b.createBrowserContext()).newPage(); await D.setViewport({ width: 1280, height: 800 });
  await D.evaluateOnNewDocument(instrument); await D.evaluateOnNewDocument(fakeDesktop); await login(D, 'b');
  await step('trong app Windows (giả lập cầu nối): web gọi ready + update XANH, Cài đặt không hiện nút tải', async () => {
    await D.waitForFunction(() => window.__pd.ready && window.__pd.updates.length, { timeout: 15000 });
    const pd = await D.evaluate(() => ({ r: window.__pd.ready, u: window.__pd.updates.at(-1), cls: document.documentElement.classList.contains('in-desktop') }));
    assert(/^0\.([7-9]|\d\d)\./.test(pd.r.version) && pd.u.level === 'green' && pd.u.count === 0 && pd.cls, JSON.stringify(pd));
    await openSettings(D); assert(!(await D.$('#download-win')), 'vẫn hiện nút tải trong app');
    await D.keyboard.press('Escape'); await D.evaluate(() => document.querySelector('.modal-bg, .modal-backdrop')?.remove());
  });
  const send = (body, meta = null) => clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body, meta });
  await step('A gửi tin thường → cầu nối nhận newMessage {urgent:false} + update VÀNG 1; phát âm "tin thường"', async () => {
    const m = await send('Tin thường cho app'); if (m.error) throw m.error;
    await D.waitForFunction(() => window.__pd.updates.some((u) => u.level === 'yellow' && u.count === 1), { timeout: 20000 });
    const pd = await D.evaluate(() => ({ n: window.__pd.news, s: window.__pichatSoundLog }));
    assert(pd.n.length === 1 && pd.n[0].urgent === false && pd.n[0].conv === dm, JSON.stringify(pd.n));
    assert(pd.s.some((e) => e.slot === 'normal'), 'không phát âm');
  });
  await step('A gửi tin KHẨN CẤP → newMessage {urgent:true, tiêu đề "Gấp: …"} + update ĐỎ 2; phát âm "tin gấp"', async () => {
    await sleep(800); const m = await send('Gấp: duyệt bản vẽ', { priority: 'urgent' }); if (m.error) throw m.error;
    await D.waitForFunction(() => window.__pd.updates.some((u) => u.level === 'red' && u.count === 2), { timeout: 20000 });
    const pd = await D.evaluate(() => ({ n: window.__pd.news.at(-1), s: window.__pichatSoundLog.at(-1) }));
    assert(pd.n.urgent === true && /^Gấp/.test(pd.n.title), JSON.stringify(pd.n)); assert(pd.s.slot === 'urgent', JSON.stringify(pd.s));
  });
  await step('khay "Tắt tiếng 1 giờ" → tin mới vẫn báo cho app nhưng web không phát âm', async () => {
    await D.evaluate(() => window.__pd.mute(Date.now() + 3600e3)); const before = await D.evaluate(() => window.__pichatSoundLog.length);
    await sleep(800); const m = await send('Tin lúc tắt tiếng'); if (m.error) throw m.error;
    await D.waitForFunction(() => window.__pd.news.length === 3, { timeout: 20000 }); await sleep(300);
    assert((await D.evaluate(() => window.__pichatSoundLog.length)) === before, 'vẫn phát âm khi tắt tiếng');
    await D.evaluate(() => window.__pd.mute(0));
  });
  await step('bấm thông báo Windows (onOpenConv) → mở đúng cuộc trò chuyện, đọc xong → update XANH', async () => {
    await D.evaluate((id) => window.__pd.open(id), dm);
    await D.waitForFunction((id) => location.hash === '#/c/' + id, { timeout: 10000 }, dm);
    await D.waitForFunction(() => { const u = window.__pd.updates.at(-1); return u.level === 'green' && u.count === 0; }, { timeout: 15000 });
  });
} catch (e) { fail++; console.log('✖ lỗi chuẩn bị —', e.message); }
finally {
  await b.close().catch(() => {});
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  console.log(`\n${pass} đạt, ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm`);
  process.exit(fail ? 1 : 0);
}
