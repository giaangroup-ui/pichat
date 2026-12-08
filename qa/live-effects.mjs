/** v0.8.0 trên trang thật: hiệu ứng yêu thương (gợi ý, chọn, gửi, người nhận thấy nền hồng + hạt, phát 1 lần, tắt được, phát lại bằng 💗, server chặn giá trị sai)
 *  + khung chat vừa khít điện thoại (nhiều máy, ngang/dọc, bàn phím giả lập visualViewport, trình xem ảnh zoom). Dọn sạch sau khi chạy.
 *  PICHAT_ENV=... node qa/live-effects.mjs [URL] */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
import { checkPhones, seedPhoneData } from './lib-phones.mjs';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0, wideObj = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 90000, args: ['--no-sandbox'] });
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
async function open(k, { mobile = false, init } = {}) {
  const p = await (await b.createBrowserContext()).newPage();
  if (mobile) { await p.setUserAgent(MOBILE_UA); await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); } else await p.setViewport({ width: 1280, height: 800 });
  if (init) await p.evaluateOnNewDocument(init);
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 30000 }); return p;
}
const openChat = async (p, name) => { await p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes(n)).click(), name); await p.waitForSelector('.composer-input'); await sleep(500); };
const noLayer = (p) => p.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 4000 });
const tapSkip = async (p) => { await sleep(450); await p.mouse.click(640, 400); await noLayer(p); };
const clickItem = async (p, label) => { await p.waitForFunction((l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((x) => x.textContent.includes(l)), {}, label); await p.evaluate((l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes(l)).click(), label); };
let A, B, BM;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-fx-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Người Thương An' : 'Người Thương Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  await clients.b.rpc('mark_conversation', { conv: dm, seen: true });
  const lastMsg = async () => (await admin.from('messages').select('*').eq('conversation_id', dm).order('created_at', { ascending: false }).limit(1)).data[0];

  await step('server: effect chỉ nhận love/petals/fireworks trên tin chữ; giá trị lạ và tin không phải chữ bị chặn', async () => {
    const ins = (type, effect) => clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type, body: 'thử', effect });
    assert((await ins('text', 'confetti')).error, 'effect lạ không bị chặn'); assert((await ins('note', 'love')).error, 'effect trên tin ghi chú không bị chặn');
    const ok = await ins('text', null); assert(!ok.error, 'tin thường bị lỗi');
  });
  A = await open('a'); B = await open('b'); BM = await open('b', { mobile: true });
  await openChat(A, 'Người Thương Bình'); await openChat(B, 'Người Thương An'); await openChat(BM, 'Người Thương An');
  await step('trang chạy 0.8.x; gợi ý hiệu ứng chỉ hiện với câu yêu thương ("anh yêu em", "nhớ em", "I love you", 😘…), có thể bỏ, không tự gửi', async () => {
    if (SITE.includes('github.io')) { const v = await (await fetch(SITE + 'version.json?' + Date.now())).json(); assert(/^0\.(8|9)\./.test(v.v) || /^0\.[1-9]\d\./.test(v.v), 'version ' + v.v); }
    const setText = async (t) => { await A.$eval('.composer-input', (e, t) => { e.value = t; e.dispatchEvent(new Event('input', { bubbles: true })); }, t); };
    for (const t of ['họp lúc 3 giờ chiều', 'em yêu cầu gửi báo giá']) { await setText(t); assert(await A.$eval('#fx-suggest', (e) => e.hidden), 'gợi ý nhầm cho: ' + t); }
    for (const t of ['anh yêu em', 'Em yêu anh nhiều', 'nhớ em quá', 'thương anh', 'I love you', 'mãi bên nhau 😘', '❤️']) { await setText(t); assert(!(await A.$eval('#fx-suggest', (e) => e.hidden)), 'không gợi ý cho: ' + t); }
    await setText('anh yêu em'); await A.screenshot({ path: SHOTS + 'live-fx-suggest.png' });
    await A.click('#fx-suggest-no'); assert(await A.$eval('#fx-suggest', (e) => e.hidden), 'không ẩn khi bấm ✕');
    const before = (await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', dm)).count; await sleep(500);
    assert((await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', dm)).count === before, 'tự gửi tin');
  });
  await step('chọn "Yêu thương 💗" từ nút hiệu ứng → thanh hiệu ứng; gửi → lưu effect=love; A thấy ngay; B (máy tính + điện thoại) thấy nền hồng + hạt (≤30), huy hiệu 💗', async () => {
    await A.click('#fx-btn'); await A.waitForSelector('.ctx-menu'); await A.screenshot({ path: SHOTS + 'live-fx-picker.png' }); await clickItem(A, 'Yêu thương');
    assert((await A.$eval('#fx-bar', (e) => e.textContent)).includes('Yêu thương'), 'thanh hiệu ứng');
    await A.click('.send-btn');
    await A.waitForSelector('.fx-layer.fx-love', { timeout: 10000 });
    await B.waitForSelector('.fx-layer.fx-love', { timeout: 15000 }); await BM.waitForSelector('.fx-layer.fx-love', { timeout: 15000 });
    await sleep(1700);
    for (const [n, p] of [['máy tính', B], ['điện thoại', BM]]) {
      const st = await p.evaluate(() => ({ parts: document.querySelectorAll('.fx-p').length, bg: +getComputedStyle(document.querySelector('.fx-bg')).opacity, badge: !!document.querySelector('.fx-badge'), w: [document.documentElement.scrollWidth, document.documentElement.clientWidth] }));
      assert(st.parts >= 8 && st.parts <= 30, n + ': số hạt ' + st.parts); assert(st.bg > 0.5, n + ': nền hồng chưa hiện ' + st.bg); assert(st.badge, n + ': thiếu 💗'); assert(st.w[0] === st.w[1], n + ': hiệu ứng làm tràn ngang');
    }
    await B.screenshot({ path: SHOTS + 'live-fx-love-desktop.png' }); await BM.screenshot({ path: SHOTS + 'live-fx-love-mobile.png' });
    const m = await lastMsg(); assert(m.effect === 'love' && m.body === 'anh yêu em', 'DB: ' + JSON.stringify([m.effect, m.body]));
    await tapSkip(B); await tapSkip(BM); await tapSkip(A);
  });
  await step('mỗi tin chỉ phát 1 lần: tải lại + mở lại chat không phát nữa; chạm 💗 phát lại; tin thường không có 💗 và không phát', async () => {
    await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.conv-item'); await openChat(B, 'Người Thương An'); await sleep(1500);
    assert(!(await B.$('.fx-layer')), 'phát lại sau khi tải lại'); await B.click('.fx-badge'); await B.waitForSelector('.fx-layer.fx-love'); await tapSkip(B);
    await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'tin thường không hiệu ứng' });
    await B.waitForFunction(() => document.body.innerText.includes('tin thường không hiệu ứng')); await sleep(1200);
    assert(!(await B.$('.fx-layer')), 'tin thường mà có hiệu ứng'); assert((await B.$$('.fx-badge')).length === 1, 'tin thường có 💗');
  });
  await step('Cài đặt "Hiện hiệu ứng tin nhắn": tắt → tin có hiệu ứng không phát (vẫn có 💗), bật lại → phát; Hoa rơi + Pháo hoa chạy', async () => {
    await B.click('#rail-gear'); await clickItem(B, 'Cài đặt'); await B.waitForSelector('#fx-toggle'); assert(await B.$eval('#fx-toggle', (e) => e.checked), 'mặc định phải bật');
    await B.evaluate(() => document.querySelector('#fx-toggle').click()); await B.evaluate(() => document.querySelector('.modal-bg')?.remove());
    await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'nhớ em nhiều', effect: 'love' });
    await B.waitForFunction(() => document.body.innerText.includes('nhớ em nhiều')); await sleep(1300); assert(!(await B.$('.fx-layer')), 'đã tắt mà vẫn phát'); assert((await B.$$('.fx-badge')).length === 2, 'thiếu 💗');
    await B.click('#rail-gear'); await clickItem(B, 'Cài đặt'); await B.waitForSelector('#fx-toggle'); await B.evaluate(() => document.querySelector('#fx-toggle').click()); await B.evaluate(() => document.querySelector('.modal-bg')?.remove());
    for (const [k, cls, txt] of [['petals', 'fx-petals', 'mưa hoa rơi'], ['fireworks', 'fx-fireworks', 'pháo hoa mừng']]) {
      await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: txt, effect: k }); await B.waitForSelector('.fx-layer.' + cls, { timeout: 15000 }); await tapSkip(B);
    }
  });
  await step('tin có hiệu ứng đến khi B đang ở danh sách (chưa mở chat) → mở chat thì phát 1 lần', async () => {
    await B.evaluate(() => { location.hash = ''; }); await B.waitForSelector('.conv-item', { visible: true });
    await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'anh yêu em nhiều lắm', effect: 'love' });
    await B.waitForFunction(() => document.querySelector('.conv-prev')?.textContent.includes('anh yêu em nhiều lắm')); await sleep(600); assert(!(await B.$('.fx-layer')), 'phát khi chưa mở chat');
    await openChat(B, 'Người Thương An'); await B.waitForSelector('.fx-layer.fx-love', { timeout: 8000 }); await tapSkip(B);
  });
  await step('"Giảm chuyển động": chỉ đổi màu nhẹ, không hạt', async () => {
    await B.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await clients.a.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'thương em', effect: 'love' }); await B.waitForSelector('.fx-layer.fx-reduced', { timeout: 15000 });
    assert((await B.evaluate(() => [...document.querySelectorAll('.fx-p')].filter((e) => getComputedStyle(e).display !== 'none').length)) === 0, 'vẫn có hạt'); await tapSkip(B);
    await B.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  });

  // ───── điện thoại ─────
  const grp = (await clients.a.rpc('create_group', { p_title: 'Nhóm điện thoại ' + tag, member_ids: [users.b] })).data; convs.push(grp);
  wideObj = `conv/${grp}/${users.b}/wide.png`; await admin.storage.from('chat').upload(wideObj, fs.readFileSync('/tmp/pichat-wide.png'), { contentType: 'image/png' });
  await seedPhoneData(admin, { conv: grp, a: users.a, b: users.b, wideImagePath: wideObj });
  await step('điện thoại (iPhone SE/14/15/Pro Max, Android 360, Galaxy, ngang): danh sách + chat + Cài đặt không tràn ngang (scrollWidth = clientWidth), không kéo ngang được trang, tiêu đề/ô soạn ghim đúng khi bàn phím mở, có ảnh chụp', async () => {
    const res = await checkPhones({ b, SITE, ref, session: sessions.b, conv: grp, convName: 'Nhóm điện thoại', shots: SHOTS, log: (l) => console.log('   ', l) });
    const bad = res.filter((x) => !x.ok); assert(!bad.length, bad.map((x) => x.device + ': ' + x.problems.slice(0, 2).join('; ')).join(' || '));
  });
  await step('bàn phím kiểu iPhone (visualViewport thu nhỏ, bố cục không đổi): khung chat co theo vùng nhìn thấy, tiêu đề ở đỉnh, ô soạn sát đáy, vẫn ở cuối cuộc trò chuyện', async () => {
    const fake = () => { const t = new EventTarget(); let H = null, TOP = 0; const vv = Object.assign(t, { offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 }); Object.defineProperties(vv, { width: { get: () => innerWidth }, height: { get: () => H ?? innerHeight }, offsetTop: { get: () => TOP } }); Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true }); window.__setVV = (h, top = 0) => { H = h; TOP = top; vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll')); }; };
    const P = await open('b', { mobile: true, init: fake }); await openChat(P, 'Nhóm điện thoại'); await P.waitForFunction(() => document.querySelectorAll('.msg').length > 20);
    const geo = () => P.evaluate(() => { const c = document.querySelector('.composer').getBoundingClientRect(), h = document.querySelector('.thread-head').getBoundingClientRect(), l = document.querySelector('#msg-list'); return { comp: Math.round(c.bottom), head: Math.round(h.top), atBottom: l.scrollHeight - l.scrollTop - l.clientHeight < 6, w: [document.documentElement.scrollWidth, document.documentElement.clientWidth] }; });
    let g = await geo(); const H0 = g.comp; assert(g.head === 0 && g.atBottom && Math.abs(H0 - 844) < 3, 'ban đầu ' + JSON.stringify(g));
    await P.evaluate(() => window.__setVV(500, 0)); await sleep(500); g = await geo(); assert(g.comp === 500 && g.head === 0 && g.atBottom && g.w[0] === g.w[1], 'bàn phím mở ' + JSON.stringify(g));
    await P.screenshot({ path: SHOTS + 'phone-ban-phim-ios-gia-lap.jpg', type: 'jpeg', quality: 70 });
    await P.evaluate(() => window.__setVV(500, 60)); await sleep(400); g = await geo(); assert(g.head === 60 && g.comp === 560, 'iOS cuộn khung nhìn ' + JSON.stringify(g));
    await P.evaluate(() => window.__setVV(844, 0)); await sleep(400); g = await geo(); assert(g.comp === 844 && g.head === 0, 'bàn phím đóng ' + JSON.stringify(g));
    await P.close();
  });
  await step('trình xem ảnh: chạm đúp phóng 2,5x rồi thu lại, lăn chuột phóng; trang không phóng to khi chụm ngón (chặn ở ngoài trình xem)', async () => {
    const P = await open('b', { mobile: true }); await openChat(P, 'Nhóm điện thoại'); await P.waitForSelector('.msg .img', { timeout: 20000 });
    await P.evaluate(() => document.querySelector('.msg .img').click()); await P.waitForSelector('.lightbox img');
    const sc = () => P.$eval('.lightbox img', (i) => (/scale\(([\d.]+)\)/.exec(i.style.transform) || [0, 1])[1] * 1);
    const box = await P.$eval('.lightbox img', (i) => { const r = i.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await P.touchscreen.tap(box[0], box[1]); await sleep(120); await P.touchscreen.tap(box[0], box[1]); await sleep(300); assert(Math.abs((await sc()) - 2.5) < 0.01, 'chạm đúp không phóng: ' + (await sc()));
    await P.screenshot({ path: SHOTS + 'phone-xem-anh-phong-to.jpg', type: 'jpeg', quality: 70 });
    await P.touchscreen.tap(box[0], box[1]); await sleep(120); await P.touchscreen.tap(box[0], box[1]); await sleep(300); assert((await sc()) === 1, 'chạm đúp không thu lại');
    await sleep(500); assert(!!(await P.$('.lightbox')), 'chạm đúp làm đóng trình xem');
    await P.evaluate(() => document.querySelector('.lightbox').dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }))); await sleep(200); assert((await sc()) > 1.1, 'lăn chuột không phóng');
    await P.$eval('.lb-x', (x) => x.click()); assert(!(await P.$('.lightbox')), 'nút X không đóng');
    const guard = await P.evaluate(() => { const ev = new TouchEvent('touchmove', { touches: [new Touch({ identifier: 1, target: document.body, clientX: 10, clientY: 10 }), new Touch({ identifier: 2, target: document.body, clientX: 50, clientY: 50 })], cancelable: true, bubbles: true }); document.body.dispatchEvent(ev); return ev.defaultPrevented; });
    assert(guard, 'chụm 2 ngón ngoài trình xem phải bị chặn'); await P.close();
  });
} catch (e) { fail++; console.log('✖ lỗi chuẩn bị —', e.message); }
finally {
  await b.close().catch(() => {});
  if (wideObj) await admin.storage.from('chat').remove([wideObj]);
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  console.log(`\n${pass} đạt, ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm`);
  process.exit(fail ? 1 : 0);
}
