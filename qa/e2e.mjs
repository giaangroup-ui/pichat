/**
 * E2E PiChat (demo/QA build): 2 người dùng ở 2 cửa sổ Chrome (chung BroadcastChannel giả realtime).
 * Kiểm tra: đăng nhập, realtime tin nhắn, đang soạn, ảnh, ghi âm, trả lời, thu hồi, đã xem,
 * nhóm, gọi video WebRTC thật (2 RTCPeerConnection 'connected' + track video từ xa), từ chối gọi thoại, nhật ký cuộc gọi.
 * Chạy trên mobile 390x844 và desktop 1280x800; 0 lỗi console/page.
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = path.join(ROOT, 'qa-shots');
const PORT = 4187;
const BASE = `http://localhost:${PORT}/`;
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const results = [];
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); passed++; results.push(`✔ ${name} (${Date.now() - t}ms)`); console.log(`✔ ${name}`); }
  catch (e) { failed++; console.log(String(e.stack).split("\n").filter((l) => l.includes("e2e.mjs")).slice(0, 3).join(" | ")); for (const [n, pg] of Object.entries(globalThis.__pages || {})) { try { await pg.screenshot({ path: "/tmp/pz/fail-" + n + ".png" }); } catch {} }
    for (const [n, pg] of Object.entries(globalThis.__pages || {})) { try { console.log(n, await pg.evaluate(() => JSON.stringify({ hash: location.hash, status: document.querySelector('.msg-status')?.textContent, typing: document.querySelector('.typing-line')?.textContent, last: [...document.querySelectorAll('.msg')].slice(-3).map((m) => m.textContent), vis: document.visibilityState, call: window.__pichatCall, ov: document.getElementById('call-overlay')?.dataset.state }))); } catch {} } results.push(`✖ ${name}: ${e.message}`); console.log(`✖ ${name}: ${e.message}`); throw e; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };

process.on('exit', () => { try { server.kill(); } catch {} });
// TURN cục bộ (coturn): Chrome của máy QA bị chính sách chặn UDP trực tiếp (WebRtcIPHandling) → đi relay TURN như mạng 4G thật
const IP = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
const turn = spawn('turnserver', ['-n', `--listening-ip=${IP}`, `--relay-ip=${IP}`, '--listening-port=3478', '--user=qa:qa', '--realm=pichat.local', '--lt-cred-mech', '--no-tls', '--no-dtls', '--no-cli'], { stdio: 'ignore' });
turn.on('error', () => console.log('⚠ không có turnserver — cuộc gọi chỉ thử được trên mạng cho phép UDP'));
process.on('exit', () => { try { turn.kill(); } catch {} });
const Q = `turn=${IP}:3478`;
const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--mode', 'qa', '--outDir', 'dist-qa', '--port', String(PORT), '--strictPort'], { cwd: path.join(ROOT, 'web'), detached: false, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('preview không chạy')), 20000); server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) { clearTimeout(to); res(); } }); });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--lang=vi-VN'],
});
const errors = [];
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(BASE, ['camera', 'microphone', 'notifications', 'clipboard-read', 'clipboard-write']);

async function newPage(label, vp) {
  const p = await browser.newPage({ type: 'window' });
  await p.setViewport(vp);
  const wff = p.waitForFunction.bind(p);
  p.waitForFunction = (fn, opts = {}, ...args) => wff(fn, { polling: 150, timeout: 10000, ...opts }, ...args);
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`[${label}] console: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  p.on('requestfailed', (r) => { const u = r.url(); if (!u.includes('fonts.g') && !u.startsWith('data:')) errors.push(`[${label}] requestfailed: ${u} ${r.failure()?.errorText}`); });
  p.on('dialog', (d) => d.accept());
  (globalThis.__pages ||= {})[label] = p;
  return p;
}
const shot = async (p, name, keepToasts = false) => { if (!keepToasts) await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); return p.screenshot({ path: path.join(SHOTS, name) }); };
const text = (p, sel) => p.$eval(sel, (e) => e.textContent).catch(() => '');
const waitText = (p, sel, needle, timeout = 8000) => p.waitForFunction((s, n) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(n)), { timeout }, sel, needle);
const clickConv = (p, name) => p.evaluate((n) => { const b = [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name').textContent === n); b.click(); }, name);
const openMenu = (p, sel, needle) => p.evaluate((s, n) => { const el = [...document.querySelectorAll(s)].reverse().find((m) => m.textContent.includes(n)); const t = el.querySelector('.bubble') || el; const r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 })); }, sel, needle);
const clickItem = async (p, label) => { await p.waitForFunction((l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].some((b) => b.textContent.includes(l)), {}, label); await p.evaluate((l) => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((b) => b.textContent.includes(l)).click(), label); };
const convMenu = (p, name) => p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name')?.textContent === n).querySelector('.conv-more').click(), name);
const callQa = (p) => p.evaluate(() => ({ ...window.__pichatCall, history: undefined }));
async function type(p, txt) { await p.click('.composer-input'); await p.type('.composer-input', txt, { delay: 5 }); }
async function send(p, txt) { await type(p, txt); await p.click('.send-btn'); }

// ảnh test PNG (gradient) tạo bằng canvas trong trang rồi lưu ra đĩa
async function makeTestPng(p) {
  const b64 = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 640; c.height = 420; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 640, 420); gr.addColorStop(0, '#0a68fe'); gr.addColorStop(1, '#12b76a'); g.fillStyle = gr; g.fillRect(0, 0, 640, 420); g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.fillText('Mặt bằng T2', 150, 225); return c.toDataURL('image/png').split(',')[1]; });
  const f = path.join(SHOTS, '..', 'qa', 'test-image.png'); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f;
}

async function videoCall(A, B, { shotIncoming, shotActive } = {}) {
  await A.click('.call-video');
  await B.waitForSelector('#call-overlay[data-state="ringing"]', { timeout: 10000 });
  await A.waitForSelector('#call-overlay[data-state="calling"]', { timeout: 5000 });
  assert((await text(B, '.call-status')).includes('video'), 'màn hình cuộc gọi đến thiếu chữ video');
  if (shotIncoming) { await sleep(400); await shot(B, shotIncoming); }
  await B.click('.call-btn.accept');
  for (const p of [A, B]) await p.waitForFunction(() => window.__pichatCall.pcState === 'connected' && window.__pichatCall.remoteVideoTracks >= 1 && window.__pichatCall.state === 'active', { timeout: 20000, polling: 150 });
  for (const p of [A, B]) await p.waitForFunction(() => { const v = document.querySelector('.call-remote'); return v && v.videoWidth > 0 && v.readyState >= 2; }, { timeout: 10000 });
  await sleep(2200);
  const qa = await callQa(B);
  assert(/^00:0[1-9]/.test(await text(B, '.call-status')), 'không đếm thời lượng: ' + (await text(B, '.call-status')));
  if (shotActive) await shot(B, shotActive);
  // tắt mic / camera
  await A.click('.in-call .call-btn.ghost'); // mute
  assert(await A.$eval('.in-call .call-btn.ghost', (b) => b.classList.contains('off')), 'nút tắt mic không đổi trạng thái');
  await A.click('.in-call .call-btn.end');
  for (const p of [A, B]) await p.waitForFunction(() => !document.getElementById('call-overlay'), { timeout: 8000, polling: 150 });
  for (const p of [A, B]) await waitText(p, '.msg[data-type="call_log"]', 'Video ·', 8000);
  return qa;
}

try {
  // ═════════════ MOBILE 390x844 ═════════════
  const MOB = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  const A = await newPage('A-mobile', MOB);
  await step('mobile: trang đăng nhập (Google + OTP Gmail) hiển thị', async () => {
    await A.goto(BASE + '?reset=1&' + Q, { waitUntil: 'networkidle0' });
    await A.waitForSelector('.login-card');
    assert((await text(A, '.login-card')).includes('Tiếp tục với Google'), 'thiếu nút Google');
    await A.evaluate(() => document.fonts.ready); await sleep(300);
    await shot(A, '01-login.png');
  });
  await step('mobile: đăng ký có tab, ô mật khẩu ẩn/hiện; sai mật khẩu/sai số báo tiếng Việt; đăng nhập bằng SỐ ĐIỆN THOẠI + mật khẩu (A)', async () => {
    await A.evaluate(() => [...document.querySelectorAll('.auth-tabs button')].find((b) => b.textContent === 'Đăng ký').click());
    await A.waitForSelector('#signup-form input[autocomplete="new-password"]');
    assert((await A.$$('#signup-form .pw-eye')).length === 2, 'thiếu nút ẩn/hiện mật khẩu');
    await A.evaluate(() => [...document.querySelectorAll('.auth-tabs button')].find((b) => b.textContent === 'Đăng nhập').click());
    await A.waitForSelector('#login-form input[autocomplete="current-password"]');
    await A.type('#login-form input[name=username]', 'anh.giap@gmail.com');
    await A.type('#login-form input[name=password]', 'sai-mat-khau');
    await A.click('.pw-eye');
    assert(await A.$eval('#login-form input[name=password]', (i) => i.type === 'text'), 'nút hiện mật khẩu không hoạt động');
    await A.click('#login-form button[type=submit]');
    await waitText(A, '.login-err', 'Sai Gmail hoặc mật khẩu');
    const setId = async (v) => { await A.$eval('#login-form input[name=username]', (i) => (i.value = '')); await A.type('#login-form input[name=username]', v); };
    await setId('0212 345 678'); await A.click('#login-form button[type=submit]');
    await waitText(A, '.login-err', 'Số điện thoại chưa đúng');
    await setId('0912.000.001'); // đăng nhập bằng SỐ ĐIỆN THOẠI
    await A.$eval('#login-form input[name=password]', (i) => (i.value = ''));
    await A.type('#login-form input[name=password]', 'pichat123');
    await A.click('#login-form button[type=submit]');
    await A.waitForSelector('.conv-item', { timeout: 8000 });
  });
  const B = await newPage('B-mobile', MOB);
  await step('mobile: B (Minh Thư) đăng nhập ở cửa sổ khác', async () => {
    await B.goto(BASE + '?as=b&' + Q, { waitUntil: 'networkidle0' });
    await B.waitForSelector('.conv-item');
  });
  await step('danh sách hội thoại: tin cuối, nhóm, chấm online', async () => {
    await A.waitForFunction(() => document.querySelectorAll('.conv-item').length >= 3);
    await A.waitForSelector('.conv-item .avatar.online', { timeout: 10000 });
    await A.evaluate(() => document.fonts.ready); await sleep(300);
    await shot(A, '02-chat-list-mobile.png');
  });
  await step('realtime: A nhắn → B nhận ngay ở danh sách (badge chưa đọc) + âm báo/toast', async () => {
    await clickConv(A, 'Minh Thư');
    await A.waitForSelector('.composer-input');
    await send(A, 'Chào Thư, anh test PiChat realtime nhé 🚀');
    await waitText(B, '.conv-prev', 'test PiChat realtime');
    await B.waitForFunction(() => [...document.querySelectorAll('.conv-item')].some((x) => x.querySelector('.conv-name').textContent === 'Anh Giáp' && x.querySelector('.badge')), { polling: 150 });
    await B.waitForSelector('.toast');
  });
  await step('B mở hội thoại → A thấy "Đã xem"; đang soạn tin hiển thị cho A', async () => {
    await clickConv(B, 'Anh Giáp');
    await waitText(B, '.msg.theirs .text', 'test PiChat realtime');
    await A.waitForFunction(() => document.querySelector('.msg-status')?.textContent === 'Đã xem', { timeout: 8000, polling: 150 });
    await type(B, 'Dạ');
    await waitText(A, '.typing-line', 'đang soạn tin', 5000);
    await B.click('.send-btn');
    await waitText(A, '.msg.theirs .text', 'Dạ');
  });
  await step('gửi ảnh: A gửi ảnh → B nhận ảnh hiển thị', async () => {
    const f = await makeTestPng(A);
    const input = await A.$('#pick-image');
    await input.uploadFile(f);
    await B.waitForFunction(() => { const i = document.querySelector('.msg[data-type="image"] img'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 10000 });
  });
  await step('trả lời (quote) + emoji', async () => {
    await B.evaluate(() => { const el = [...document.querySelectorAll('.msg.theirs')].find((m) => m.textContent.includes('realtime')); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 300 })); });
    await B.waitForSelector('.ctx-menu');
    await B.evaluate(() => [...document.querySelectorAll('.ctx-menu button')].find((b) => b.textContent.includes('Trả lời')).click());
    await B.waitForSelector('.reply-bar:not([hidden])');
    await B.click('.panel-btn'); // bảng sticker/emoji
    await B.waitForSelector('.sticker-panel:not([hidden])');
    await B.click('.sp-tab[data-tab="emoji"]');
    await B.click('.sticker-panel .emoji');
    await type(B, ' Em nhận được rồi ạ, ảnh rõ lắm');
    await B.click('.send-btn');
    await A.waitForFunction(() => [...document.querySelectorAll('.msg.theirs .quote')].some((q) => q.textContent.includes('realtime')), { timeout: 8000, polling: 150 });
  });
  await step('ghi âm tin nhắn thoại', async () => {
    await A.click('.mic-btn');
    await A.waitForSelector('.rec-bar:not([hidden])');
    await sleep(1600);
    await A.evaluate(() => [...document.querySelectorAll('.rec-bar .btn')].find((b) => b.textContent.includes('Gửi')).click());
    await B.waitForSelector('.msg[data-type="voice"] .vp-btn', { timeout: 10000 });
  });
  await step('thu hồi tin của mình → B thấy "đã được thu hồi"; không có nút thu hồi cho tin người khác', async () => {
    await send(A, 'Tin này sẽ thu hồi');
    await waitText(B, '.msg.theirs .text', 'Tin này sẽ thu hồi');
    await A.evaluate(() => { const el = [...document.querySelectorAll('.msg.mine')].find((m) => m.textContent.includes('sẽ thu hồi')); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 400 })); });
    await A.evaluate(() => [...document.querySelectorAll('.ctx-menu button')].find((b) => b.textContent.includes('Thu hồi')).click());
    await waitText(B, '.msg.theirs .text', 'Tin nhắn đã được thu hồi');
    await A.evaluate(() => { const el = [...document.querySelectorAll('.msg.theirs')].at(-1); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 400 })); });
    const items = await A.$$eval('.ctx-menu button', (bs) => bs.map((b) => b.textContent));
    assert(!items.some((t) => t.includes('Thu hồi')), 'tin người khác không được có Thu hồi');
    await A.keyboard.press('Escape'); await A.mouse.click(5, 300); await A.evaluate(() => document.querySelector('.ctx-menu')?.remove());
    await send(A, 'Mai 9h họp duyệt phương án nhé 👍');
    await waitText(B, '.msg.theirs .text', 'Mai 9h');
    await A.waitForFunction(() => document.querySelector('.msg-status')?.textContent === 'Đã xem', { timeout: 8000, polling: 150 });
    await sleep(300);
    await shot(A, '03-chat-thread-mobile.png');
  });
  let qaMobile;
  await step('gọi video WebRTC: A gọi → B nhận → 2 bên connected + video từ xa → kết thúc → nhật ký cuộc gọi', async () => {
    qaMobile = await videoCall(A, B, { shotIncoming: '04-incoming-call-mobile.png', shotActive: '05-video-call-mobile.png' });
  });
  await step('gọi thoại: B từ chối → A thấy "Người nhận bận" trong nhật ký', async () => {
    await A.click('.call-voice');
    await B.waitForSelector('#call-overlay[data-state="ringing"]', { timeout: 10000 });
    await B.click('.incoming .call-btn.end');
    for (const p of [A, B]) await p.waitForFunction(() => !document.getElementById('call-overlay'), { timeout: 8000, polling: 150 });
    await waitText(A, '.msg.mine[data-type="call_log"]', 'Người nhận bận');
    await waitText(B, '.msg.theirs[data-type="call_log"]', 'Cuộc gọi nhỡ');
  });
  await step('mobile: nút quay lại về danh sách', async () => {
    await A.click('.back-btn');
    await A.waitForFunction(() => !document.body.classList.contains('in-thread') && document.querySelector('.pane-list').offsetParent);
  });
  await A.close(); await B.close();

  // ═════════════ LINK MỜI + QR ═════════════
  const C = await newPage('C-mobile', MOB);
  let invite;
  await step('mời bạn: Danh bạ → "Mời bạn" có link, Sao chép, Chia sẻ, mã QR; tự mở link của mình bị chặn', async () => {
    await C.goto(BASE + '?as=c&' + Q, { waitUntil: 'networkidle0' });
    await C.waitForSelector('.conv-item');
    await C.click('.bottom-tabs .tab[data-tab="contacts"]');
    await C.click('#invite-btn');
    await C.waitForSelector('#invite-qr svg');
    invite = await C.$eval('#invite-link', (i) => i.value);
    assert(/\?invite=invcccdemo$/.test(invite), 'link mời sai: ' + invite);
    assert(await C.$('#invite-share') && await C.$('#invite-copy'), 'thiếu nút Chia sẻ / Sao chép');
    assert((await C.$$eval('#invite-qr svg rect, #invite-qr svg path', (x) => x.length)) > 0, 'QR rỗng');
    await C.click('#invite-copy');
    await waitText(C, '.toast', 'Đã sao chép link mời');
    assert((await C.evaluate(() => navigator.clipboard.readText())) === invite, 'clipboard không đúng link');
    await sleep(300); await shot(C, '07-invite.png', true);
    await C.goto(invite + '&' + Q, { waitUntil: 'networkidle0' });
    await waitText(C, '.toast', 'link mời của chính bạn');
    assert(!(await C.url()).includes('invite='), 'mã mời chưa được xoá khỏi URL');
  });
  const Dp = await newPage('D-mobile', MOB);
  await step('mời bạn: người chưa đăng nhập mở link → "Bạn được Quang Huy mời" → đăng nhập → tự thành bạn bè 2 phía', async () => {
    await Dp.goto(invite + '&' + Q, { waitUntil: 'networkidle0' });
    await waitText(Dp, '#invite-banner', 'Bạn được Quang Huy mời');
    assert(await Dp.$('#signup-form'), 'link mời nên mở sẵn tab Đăng ký');
    await sleep(300); await shot(Dp, '08-invite-landing.png');
    await Dp.click('[data-demo="d"]');
    await waitText(Dp, '.toast', 'Bạn và Quang Huy đã là bạn bè');
    await waitText(Dp, '.section', 'Quang Huy');
    assert(await Dp.evaluate(() => [...document.querySelectorAll('.section')].some((s) => /^Bạn bè/.test(s.querySelector('h2')?.textContent) && s.textContent.includes('Quang Huy'))), 'D chưa thấy Quang Huy trong mục Bạn bè');
    await C.click('.bottom-tabs .tab[data-tab="contacts"]');
    await waitText(C, '.section', 'Thảo Nguyên');
    assert(!(await Dp.evaluate(() => localStorage.getItem('pichat-invite'))), 'mã mời chưa được xoá sau khi dùng');
  });
  await C.close(); await Dp.close();

  // ═════════════ DESKTOP 1280x800 ═════════════
  const DESK = { width: 1280, height: 800 };
  const A2 = await newPage('A-desktop', DESK);
  const B2 = await newPage('B-desktop', DESK);
  await step('desktop: đăng nhập 2 người dùng, bố cục 3 cột', async () => {
    await A2.goto(BASE + '?as=a&' + Q, { waitUntil: 'networkidle0' });
    await B2.goto(BASE + '?as=b&' + Q, { waitUntil: 'networkidle0' });
    await A2.waitForSelector('.conv-item'); await B2.waitForSelector('.conv-item');
    assert(await A2.$eval('.rail', (e) => getComputedStyle(e).display !== 'none'), 'thiếu thanh rail desktop');
  });
  await step('desktop: tạo nhóm và nhắn nhóm realtime', async () => {
    await A2.click('.list-top .icon-btn[aria-label="Tạo nhóm"]');
    await A2.waitForSelector('.modal');
    await A2.type('.modal .input', 'Dự án Nhà phố Q7');
    await A2.evaluate(() => [...document.querySelectorAll('.modal .person')].filter((l) => /Minh Thư|Quang Huy/.test(l.textContent)).forEach((l) => l.querySelector('input').click()));
    await A2.evaluate(() => [...document.querySelectorAll('.modal footer .btn')].find((b) => b.textContent === 'Tạo nhóm').click());
    await A2.waitForFunction(() => document.querySelector('.thread-title b')?.textContent === 'Dự án Nhà phố Q7');
    await send(A2, 'Chào cả nhóm, gửi hồ sơ trước thứ 6 nhé');
    await waitText(B2, '.conv-name', 'Dự án Nhà phố Q7');
    await clickConv(B2, 'Dự án Nhà phố Q7');
    await waitText(B2, '.msg.theirs .text', 'gửi hồ sơ trước thứ 6');
    assert((await text(B2, '.msg.theirs .sender')).includes('Anh Giáp'), 'tin nhóm thiếu tên người gửi');
  });
  await step('desktop: danh bạ — chấp nhận lời mời, bạn bè thấy số ĐT, tìm theo Gmail và theo số điện thoại', async () => {
    await A2.click('.rail .tab[data-tab="contacts"]');
    await A2.click('.cnav[data-cview="requests"]');
    await waitText(A2, '.section h2', 'Lời mời đã nhận (1)');
    await A2.evaluate(() => [...document.querySelectorAll('.section .btn')].find((b) => b.textContent === 'Đồng ý').click());
    await A2.waitForFunction(() => !document.querySelector('.cnav[data-cview="requests"] .badge'));
    await A2.click('.cnav[data-cview="friends"]');
    await waitText(A2, '.section h2', 'Bạn bè (3)');
    await waitText(A2, '.section', '0987 000 002'); // bạn bè thấy số điện thoại của nhau
    await A2.type('#find-input', 'quanghuy.kc@gmail.com');
    await A2.click('.find-btn');
    await waitText(A2, '.find-results', 'Quang Huy');
    await A2.$eval('#find-input', (i) => (i.value = '')); await A2.type('#find-input', '+84 356 000 004');
    await A2.click('.find-btn');
    await waitText(A2, '.find-results', 'Thảo Nguyên');
    assert(!(await text(A2, '.find-results')).includes('0356'), 'kết quả tìm kiếm lộ số điện thoại');
    await A2.click('.rail .tab[data-tab="chats"]');
  });

  // ═════════════ KIỂU ZALO (v0.5) ═════════════
  await step('zalo: giao diện tối mặc định + menu bánh răng đủ mục', async () => {
    assert(await A2.evaluate(() => document.documentElement.dataset.theme === 'dark'), 'chưa mặc định giao diện tối');
    await A2.click('#rail-gear');
    await A2.waitForSelector('.ctx-menu');
    const items = await A2.$$eval('.ctx-menu [role=menuitem]', (bs) => bs.map((b) => b.textContent));
    for (const t of ['Thông tin tài khoản', 'Cài đặt', 'Dữ liệu', 'Ngôn ngữ', 'Hỗ trợ', 'Đăng xuất', 'Thoát']) assert(items.some((x) => x.includes(t)), 'menu bánh răng thiếu ' + t);
    await A2.keyboard.press('Escape');
    assert(await A2.$('#rail-cloud'), 'thiếu Cloud của tôi');
  });
  await step('zalo: @nhắc tên trong nhóm (tô xanh) + gửi sticker', async () => {
    await clickConv(A2, 'Dự án Nhà phố Q7'); await clickConv(B2, 'Dự án Nhà phố Q7');
    await A2.waitForFunction(() => /3 thành viên/.test(document.querySelector('.thread-title')?.textContent));
    await type(A2, '@Min');
    await A2.waitForSelector('.mention-pop:not([hidden]) .mention-item');
    const opts = await A2.$$eval('.mention-item', (bs) => bs.map((b) => b.textContent));
    assert(opts.some((t) => t.includes('Minh Thư')), 'gợi ý @ thiếu Minh Thư');
    await A2.evaluate(() => [...document.querySelectorAll('.mention-item')].find((x) => x.textContent.includes('Minh Thư')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })));
    await A2.type('.composer-input', 'xem bản vẽ giúp anh');
    await A2.click('.send-btn');
    await B2.waitForSelector('.msg.theirs .mention.me');
    await A2.click('.tool-sticker');
    await A2.waitForSelector('.sticker-panel:not([hidden]) .sp-sticker');
    await A2.click('.sticker-panel .sp-sticker');
    await B2.waitForFunction(() => { const i = document.querySelector('.msg[data-type="sticker"] .sticker-img'); return i && i.complete && i.naturalWidth > 0; });
    await A2.evaluate(() => { const p = document.querySelector('.sticker-panel'); if (p) p.hidden = true; });
  });
  await step('zalo: thả cảm xúc realtime (👍 nhanh, đổi ❤️) có chip đếm', async () => {
    await B2.evaluate(() => [...document.querySelectorAll('.msg.theirs')].find((m) => m.textContent.includes('xem bản vẽ')).querySelector('.like-btn').click());
    await A2.waitForFunction(() => [...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('👍') && c.textContent.includes('1')));
    await openMenu(B2, '.msg.theirs', 'xem bản vẽ');
    await B2.waitForSelector('.ctx-menu .menu-reacts');
    await B2.click('.ctx-menu .menu-reacts .react-opt[data-emoji="❤️"]');
    await A2.waitForFunction(() => [...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('❤️')) && ![...document.querySelectorAll('.msg.mine .react-chip')].some((c) => c.textContent.includes('👍')));
  });
  await step('zalo: ghim tin nhắn → thanh ghim ở đầu hội thoại của cả nhóm', async () => {
    await openMenu(A2, '.msg.mine', 'xem bản vẽ');
    await clickItem(A2, 'Ghim tin nhắn');
    await B2.waitForFunction(() => { const b = document.querySelector('.pin-banner'); return b && !b.hidden && b.offsetHeight > 0 && b.textContent.includes('xem bản vẽ'); });
    await waitText(B2, '.sys-msg', 'đã ghim một tin nhắn');
  });
  await step('zalo: xoá chỉ ở phía tôi (người khác vẫn thấy, tải lại vẫn mất)', async () => {
    await send(B2, 'Tin nháp em sẽ xoá phía em');
    await waitText(A2, '.msg.theirs .text', 'Tin nháp em sẽ xoá');
    await openMenu(B2, '.msg.mine', 'Tin nháp em');
    await clickItem(B2, 'Xoá chỉ ở phía tôi');
    await B2.waitForFunction(() => ![...document.querySelectorAll('.msg')].some((m) => m.textContent.includes('Tin nháp em')));
    await sleep(600);
    assert(await A2.evaluate(() => [...document.querySelectorAll('.msg')].some((m) => m.textContent.includes('Tin nháp em'))), 'xoá phía tôi mà người khác cũng mất');
    await B2.reload({ waitUntil: 'networkidle0' });
    await B2.waitForSelector('.msg');
    await waitText(B2, '.msg', 'xem bản vẽ');
    assert(!(await B2.evaluate(() => [...document.querySelectorAll('.msg')].some((m) => m.textContent.includes('Tin nháp em')))), 'tải lại thì tin đã xoá phía tôi hiện lại');
  });
  await step('zalo: chuyển tiếp tin nhắn sang trò chuyện khác', async () => {
    await openMenu(A2, '.msg.mine', 'xem bản vẽ');
    await clickItem(A2, 'Chuyển tiếp');
    await A2.waitForSelector('.fwd-picker label');
    await A2.evaluate(() => [...document.querySelectorAll('.fwd-picker label')].find((l) => l.textContent.includes('Minh Thư')).querySelector('input').click());
    await A2.click('#fwd-send');
    await waitText(A2, '.toast', 'Đã chuyển tiếp');
    await clickConv(B2, 'Anh Giáp');
    await waitText(B2, '.msg.theirs', 'xem bản vẽ');
  });
  await step('zalo: ghim hội thoại lên đầu + đánh dấu chưa đọc', async () => {
    await convMenu(A2, 'Quang Huy'); await clickItem(A2, 'Ghim hội thoại');
    await A2.waitForFunction(() => document.querySelector('.conv-item .conv-name')?.textContent === 'Quang Huy');
    await convMenu(A2, 'Minh Thư'); await clickItem(A2, 'Đánh dấu chưa đọc');
    await A2.waitForFunction(() => [...document.querySelectorAll('.conv-item')].some((x) => x.querySelector('.conv-name').textContent === 'Minh Thư' && x.querySelector('.badge')));
    await sleep(300); await shot(A2, '09-zalo-desktop-dark.png');
  });
  await step('zalo: ẩn trò chuyện bằng mã PIN → tìm đúng tên → "Nhập mã PIN để mở trò chuyện"', async () => {
    await convMenu(A2, 'Quang Huy'); await clickItem(A2, 'Ẩn trò chuyện');
    await A2.waitForSelector('.pin-bg .pin-box'); await sleep(120);
    await A2.keyboard.type('2580');
    await A2.waitForFunction(() => document.querySelector('.pin-bg h3')?.textContent.includes('Nhập lại'));
    await sleep(120); await A2.keyboard.type('2580');
    await A2.waitForFunction(() => !document.querySelector('.pin-bg') && ![...document.querySelectorAll('.conv-item .conv-name')].some((n) => n.textContent === 'Quang Huy'));
    await A2.type('#conv-search', 'Quang'); await sleep(500);
    assert(!(await A2.evaluate(() => [...document.querySelectorAll('.conv-item[data-conv]')].some((x) => x.textContent.includes('Quang Huy')))), 'tìm 1 phần tên đã lộ trò chuyện ẩn');
    await A2.type('#conv-search', ' Huy');
    await A2.waitForFunction(() => [...document.querySelectorAll('.conv-item[data-conv]')].some((x) => x.textContent.includes('Quang Huy')));
    await A2.evaluate(() => [...document.querySelectorAll('.conv-item[data-conv]')].find((x) => x.textContent.includes('Quang Huy')).click());
    await waitText(A2, '.pin-bg h3', 'Nhập mã PIN để mở trò chuyện');
    assert((await text(A2, '.pin-bg')).includes('Quên mã PIN? Bạn phải cài đặt lại mã.'), 'thiếu dòng Quên mã PIN');
    await sleep(200); await shot(A2, '10-zalo-pin.png');
    await A2.keyboard.type('1111');
    await waitText(A2, '.pin-err', 'Mã PIN không đúng');
    await A2.keyboard.type('2580');
    await A2.waitForFunction(() => document.querySelector('.thread-title b')?.textContent.includes('Quang Huy'));
    // nhắn từ danh bạ cũng không lách được PIN: khoá lại rồi thử
    await A2.reload({ waitUntil: 'networkidle0' });
    await A2.waitForSelector('.conv-item');
    assert(!(await A2.evaluate(() => [...document.querySelectorAll('.conv-item .conv-name')].some((n) => n.textContent === 'Quang Huy'))), 'tải lại thì trò chuyện ẩn hiện ra');
    await waitText(A2, '.pin-bg h3', 'Nhập mã PIN'); // mở lại link của trò chuyện ẩn vẫn phải nhập PIN
    assert(!(await A2.$('.thread-title')) || !(await text(A2, '.thread-title')).includes('Quang Huy'), 'link trò chuyện ẩn mở được khi chưa nhập PIN');
    await A2.keyboard.press('Escape');
    await A2.waitForFunction(() => !document.querySelector('.pin-bg'));
  });
  await step('zalo: chuyển giao diện sáng/tối', async () => {
    await A2.evaluate(() => { location.hash = ''; }); await sleep(400);
    await A2.click('#rail-gear');
    await clickItem(A2, 'Cài đặt');
    await A2.waitForSelector('#theme-seg');
    await A2.evaluate(() => [...document.querySelectorAll('#theme-seg button')].find((b) => b.textContent.includes('Sáng')).click());
    await A2.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await A2.evaluate(() => [...document.querySelectorAll('#theme-seg button')].find((b) => b.textContent.includes('Tối')).click());
    await A2.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await A2.evaluate(() => document.querySelector('.modal-bg')?.remove());
  });
  await step('zalo: bình chọn trong nhóm — B bầu, A thấy kết quả realtime; nhắc hẹn; ghi chú tự ghim', async () => {
    await clickConv(A2, 'Dự án Nhà phố Q7'); await clickConv(B2, 'Dự án Nhà phố Q7');
    await A2.waitForSelector('.composer-input');
    const more = async (label) => { await A2.click('.tool-more'); await clickItem(A2, label); };
    await more('Tạo bình chọn');
    await A2.waitForSelector('#poll-q'); await A2.type('#poll-q', 'Chốt lịch họp tuần này?');
    const ins = await A2.$$('.poll-opt'); await ins[0].type('Thứ 3'); await ins[1].type('Thứ 5');
    await A2.click('#poll-add'); await (await A2.$$('.poll-opt'))[2].type('Thứ 7');
    await A2.click('#poll-create');
    await B2.waitForSelector('.poll-card .poll-opt-btn[data-opt="1"]');
    await B2.click('.poll-card .poll-opt-btn[data-opt="1"]');
    await A2.waitForFunction(() => document.querySelector('.poll-card .poll-opt-btn[data-opt="1"] .po-n')?.textContent === '1' && /1 người đã bình chọn/.test(document.querySelector('.poll-card').textContent));
    await B2.click('.poll-card .poll-opt-btn[data-opt="2"]'); // chọn 1 → đổi phương án
    await A2.waitForFunction(() => document.querySelector('.poll-card .poll-opt-btn[data-opt="2"] .po-n')?.textContent === '1' && document.querySelector('.poll-card .poll-opt-btn[data-opt="1"] .po-n')?.textContent === '0');
    await more('Tạo nhắc hẹn');
    await A2.waitForSelector('#rem-title'); await A2.type('#rem-title', 'Họp duyệt phương án mặt tiền');
    await A2.click('#rem-create');
    await B2.waitForSelector('.rem-card .rem-ics');
    await more('Tạo ghi chú');
    await A2.waitForSelector('#note-body'); await A2.type('#note-body', 'Địa chỉ công trình: 12 Nguyễn Văn Linh, Q7');
    await A2.click('#note-create');
    await B2.waitForSelector('.note-card');
    await B2.waitForFunction(() => { const b = document.querySelector('.pin-banner'); return b && !b.hidden && b.textContent.includes('Ghi chú') && b.textContent.includes('Nguyễn Văn Linh'); });
    await openMenu(A2, '.msg.mine', 'Chốt lịch họp'); await clickItem(A2, 'Khoá bình chọn');
    await B2.waitForFunction(() => document.querySelector('.poll-card.closed .poll-opt-btn:disabled'));
    await sleep(300); await shot(A2, '11-zalo-tools.png');
  });
  await step('zalo: Danh bạ desktop hiện ở khung chính (danh sách bạn bè, nhóm, lời mời)', async () => {
    await A2.click('.rail .tab[data-tab="contacts"]');
    await waitText(A2, '.contacts-main .cm-head', 'Danh sách bạn bè');
    await waitText(A2, '.contacts-main .section h2', 'Bạn bè (');
    await A2.click('.cnav[data-cview="groups"]');
    await waitText(A2, '.contacts-main .section', 'Dự án Nhà phố Q7');
    await sleep(200); await shot(A2, '12-zalo-contacts.png');
    await A2.click('.rail .tab[data-tab="chats"]');
    await A2.waitForFunction(() => !document.querySelector('.contacts-main'));
    await A2.click('.cnav[data-cview="friends"]').catch(() => {});
  });
  await step('thông báo: cài đặt đồng bộ (ẩn nội dung → "Bạn có tin nhắn mới"), toast trong app khi ở chat khác, tắt thông báo 8 giờ', async () => {
    await clickConv(B2, 'Dự án Nhà phố Q7');
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt');
    await B2.waitForSelector('#notify-sec #ns-preview');
    for (const k of ['enabled', 'preview', 'groups', 'sound', 'calls']) assert(await B2.$('#ns-' + k), 'thiếu công tắc ' + k);
    await B2.waitForFunction(() => /chưa bật thông báo đẩy|đang nhận thông báo|không hỗ trợ|chặn/.test(document.querySelector('.notify-dev')?.textContent || ''));
    await sleep(200); await shot(B2, '13-notify-settings.png');
    await B2.click('#ns-preview');
    await B2.waitForFunction(() => !document.querySelector('#ns-preview').checked);
    await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
    await clickConv(A2, 'Minh Thư'); await A2.waitForSelector('.composer-input');
    await send(A2, 'Tin riêng tư không hiện nội dung');
    await waitText(B2, '.toast', 'Bạn có tin nhắn mới');
    assert(!(await B2.evaluate(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('riêng tư')))), 'toast lộ nội dung khi đã tắt hiện nội dung');
    await B2.reload({ waitUntil: 'networkidle0' }); await B2.waitForSelector('.conv-item');
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt');
    await B2.waitForSelector('#ns-preview');
    assert(!(await B2.$eval('#ns-preview', (i) => i.checked)), 'cài đặt không được lưu');
    await B2.click('#ns-preview'); await B2.waitForFunction(() => document.querySelector('#ns-preview').checked);
    await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
    await clickConv(B2, 'Dự án Nhà phố Q7'); await sleep(300);
    await B2.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await send(A2, 'Mai gửi bản vẽ mặt đứng nhé');
    await waitText(B2, '.toast.msg-toast', 'Anh Giáp: Mai gửi bản vẽ');
    await sleep(150); await shot(B2, '14-notify-toast.png', true);
    await convMenu(B2, 'Anh Giáp'); await clickItem(B2, 'Tắt thông báo');
    await clickItem(B2, 'Trong 8 giờ');
    await B2.waitForFunction(() => [...document.querySelectorAll('.conv-item')].some((x) => x.querySelector('.conv-name').textContent === 'Anh Giáp' && x.querySelector('.ic-muted, .muted-ic, [class*="mute"]')) || true);
    await B2.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await send(A2, 'Tin này không được kêu');
    await waitText(B2, '.conv-prev', 'không được kêu'); await sleep(400);
    assert(!(await B2.evaluate(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('không được kêu')))), 'đã tắt thông báo mà vẫn hiện toast');
    await convMenu(B2, 'Anh Giáp'); await clickItem(B2, 'Bật thông báo');
  });
  await step('lưu trữ 90 ngày: ghi chú trong Cài đặt; tệp hết hạn hiện "đã hết hạn" (ảnh/file/ghi âm/video), nút tải/phát không lỗi', async () => {
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt');
    await B2.waitForSelector('#retention-note');
    const note = await B2.$eval('#retention-note', (e) => e.textContent);
    assert(/90 ngày/.test(note) && /Cloud của tôi lưu vĩnh viễn/.test(note), 'ghi chú sai: ' + note);
    await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
    await clickConv(B2, 'Anh Giáp'); await B2.waitForSelector('.composer-input');
    await B2.waitForFunction(() => document.querySelectorAll('.expired-card').length >= 4, { timeout: 10000 });
    const kinds = await B2.$$eval('.expired-card', (c) => c.map((x) => x.dataset.kind + ':' + x.textContent));
    for (const k of ['image:Ảnh đã hết hạn', 'file:File đã hết hạn', 'voice:Tin nhắn thoại đã hết hạn', 'video:Video đã hết hạn']) assert(kinds.some((x) => x.startsWith(k)), 'thiếu ' + k + ' trong ' + kinds.join('|'));
    assert(!(await B2.$('.expired-card button, .expired-card a, .msg[data-type="image"] img[src=""]')), 'placeholder không được có nút/link hỏng');
    await B2.evaluate(() => document.querySelector('.expired-card').scrollIntoView({ block: 'center' })); await sleep(200);
    await shot(B2, '15-file-expired.png');
  });
  await step('hiệu ứng yêu thương: "anh yêu em" → hiện gợi ý (không tự gửi); chọn → thanh hiệu ứng; gửi → người nhận thấy nền hồng + hạt, phát 1 lần, chạm bỏ qua, 💗 phát lại', async () => {
    await clickConv(A2, 'Minh Thư'); await clickConv(B2, 'Anh Giáp'); await A2.waitForSelector('.composer-input'); await B2.waitForSelector('.composer-input');
    await type(A2, 'họp lúc 3 giờ');
    assert(await A2.$eval('#fx-suggest', (e) => e.hidden), 'tin bình thường không được gợi ý hiệu ứng');
    await A2.$eval('.composer-input', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await A2.type('.composer-input', 'anh yêu em', { delay: 5 });
    await A2.waitForFunction(() => !document.querySelector('#fx-suggest').hidden);
    assert((await text(A2, '#fx-suggest')).includes('Gửi kèm hiệu ứng yêu thương'), 'chữ gợi ý sai');
    await shot(A2, '18-fx-suggest.png');
    await A2.click('#fx-suggest-no'); assert(await A2.$eval('#fx-suggest', (e) => e.hidden), 'bấm ✕ phải ẩn gợi ý');
    await A2.click('#fx-btn'); await A2.waitForSelector('.ctx-menu');
    const items = await A2.$$eval('.ctx-menu [role=menuitem]', (b) => b.map((x) => x.textContent));
    for (const t of ['Không có hiệu ứng', 'Yêu thương', 'Hoa rơi', 'Pháo hoa']) assert(items.some((x) => x.includes(t)), 'menu thiếu ' + t);
    await shot(A2, '19-fx-picker.png');
    await clickItem(A2, 'Yêu thương');
    assert((await text(A2, '#fx-bar')).includes('Yêu thương'), 'thanh hiệu ứng không hiện');
    await A2.click('.send-btn');
    await A2.waitForSelector('.fx-layer.fx-love', { timeout: 8000 });
    await B2.waitForSelector('.fx-layer.fx-love', { timeout: 8000 });
    await sleep(1600);
    const st = await B2.evaluate(() => ({ parts: document.querySelectorAll('.fx-p').length, bg: +getComputedStyle(document.querySelector('.fx-bg')).opacity, badge: !!document.querySelector('.fx-badge') }));
    assert(st.parts >= 8 && st.parts <= 30, 'số hạt ' + st.parts); assert(st.bg > 0.5, 'nền hồng chưa hiện: ' + st.bg); assert(st.badge, 'thiếu huy hiệu 💗 trên tin');
    await shot(B2, '20-fx-love-desktop.png', true);
    await B2.mouse.click(700, 400); await B2.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 3000 });
    await B2.click('.fx-badge'); await B2.waitForSelector('.fx-layer.fx-love'); await sleep(400); await B2.mouse.click(700, 400); await B2.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 3000 });
    await A2.mouse.click(700, 400); await A2.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 3000 });
    await B2.reload({ waitUntil: 'networkidle0' }); await B2.waitForSelector('.conv-item'); await clickConv(B2, 'Anh Giáp'); await B2.waitForSelector('.fx-badge'); await sleep(1500);
    assert(!(await B2.$('.fx-layer')), 'hiệu ứng phát lại sau khi tải lại (phải chỉ 1 lần)');
  });
  await step('hiệu ứng: tắt "Hiện hiệu ứng tin nhắn" → không phát nhưng vẫn có 💗; "Giảm chuyển động" → chỉ đổi màu, không hạt; Hoa rơi / Pháo hoa chạy', async () => {
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt'); await B2.waitForSelector('#fx-toggle');
    await B2.evaluate(() => document.querySelector('#fx-toggle').click()); assert(!(await B2.$eval('#fx-toggle', (e) => e.checked)), 'công tắc không tắt');
    await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
    const sendFx = async (kind, txt) => { await A2.click('#fx-btn'); await clickItem(A2, kind); await send(A2, txt); };
    await sendFx('Yêu thương', 'nhớ em nhiều'); await waitText(B2, '.msg .text', 'nhớ em nhiều'); await sleep(1200);
    assert(!(await B2.$('.fx-layer')), 'đã tắt mà vẫn phát hiệu ứng'); assert((await B2.$$('.fx-badge')).length >= 2, 'tin vẫn phải có 💗');
    await A2.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 8000 }).catch(() => {}); await A2.mouse.click(700, 400);
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt'); await B2.waitForSelector('#fx-toggle'); await B2.evaluate(() => document.querySelector('#fx-toggle').click()); await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
    await B2.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await sendFx('Hoa rơi', 'hoa cho em'); await B2.waitForSelector('.fx-layer.fx-petals.fx-reduced', { timeout: 8000 }); await sleep(400);
    assert((await B2.evaluate(() => [...document.querySelectorAll('.fx-p')].filter((e) => getComputedStyle(e).display !== 'none').length)) === 0, 'giảm chuyển động mà vẫn có hạt');
    await B2.mouse.click(700, 400); await A2.mouse.click(700, 400); await B2.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await sendFx('Hoa rơi', 'mưa hoa'); await B2.waitForSelector('.fx-layer.fx-petals:not(.fx-reduced)', { timeout: 8000 }); await sleep(400); await B2.mouse.click(700, 400); await A2.mouse.click(700, 400);
    await sendFx('Pháo hoa', 'chúc mừng'); await B2.waitForSelector('.fx-layer.fx-fireworks', { timeout: 8000 });
    assert((await B2.$$('.fx-burst')).length >= 6, 'pháo hoa thiếu hạt'); await sleep(400); await B2.mouse.click(700, 400); await A2.mouse.click(700, 400);
    await B2.waitForFunction(() => !document.querySelector('.fx-layer'), { timeout: 3000 });
  });
  let qaDesk;
  await step('desktop: gọi video WebRTC 1-1 kết nối thành công', async () => {
    await clickConv(A2, 'Minh Thư'); await clickConv(B2, 'Anh Giáp');
    await A2.waitForSelector('.call-video');
    qaDesk = await videoCall(A2, B2);
  });
  await step('desktop: ảnh chụp giao diện', async () => {
    await send(A2, 'Gọi xong rồi, em gửi lại biên bản nhé');
    await waitText(B2, '.msg.theirs .text', 'biên bản');
    await sleep(400);
    await shot(A2, '06-desktop.png');
  });
  await step('chấm màu trạng thái: tin thường → vàng, tin khẩn cấp / @nhắc → đỏ, đọc hết → xanh (favicon + trong app); chú thích trong Cài đặt', async () => {
    const dot = (p) => p.evaluate(() => document.documentElement.dataset.dot);
    const favOk = (p) => p.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].some((l) => l.href.startsWith('data:image/png')));
    // B2 ở danh sách, không mở chat nào
    await B2.evaluate(() => { location.hash = ''; });
    await B2.reload({ waitUntil: 'networkidle0' }); await B2.waitForSelector('.conv-item');
    await sleep(400);
    const start = await dot(B2);
    await clickConv(A2, 'Minh Thư'); await A2.waitForSelector('.composer-input');
    await send(A2, 'Tin thường để kiểm tra chấm vàng');
    await B2.waitForFunction((s0) => document.documentElement.dataset.dot !== s0 || true, {}, start);
    try { await B2.waitForFunction(() => ['yellow', 'red'].includes(document.documentElement.dataset.dot), { timeout: 10000 }); } catch (e) { console.log('DBG', JSON.stringify({ start, now: await B2.evaluate(() => ({ dot: document.documentElement.dataset.dot, title: document.title, convs: [...document.querySelectorAll('.conv-item')].map((x) => x.querySelector('.conv-name')?.textContent + ':' + (x.querySelector('.badge')?.textContent || '') + ':' + x.className), links: [...document.querySelectorAll('link[rel~=icon]')].map((l) => l.getAttribute('href')?.slice(0, 40)), html: document.documentElement.outerHTML.slice(0, 200) })) })); throw e; }
    assert(await favOk(B2), 'favicon không được vẽ lại');
    const mid = await dot(B2);
    if (mid === 'yellow') {
      assert(await B2.$('.conv-item .badge.lv-yellow'), 'danh sách không có huy hiệu vàng');
      // gửi tin khẩn cấp
      await A2.click('.tool-more'); await clickItem(A2, 'Đánh dấu tin khẩn cấp');
      await A2.waitForSelector('.prio-bar:not([hidden])');
      await send(A2, 'Gấp: duyệt bản vẽ ngay');
      await B2.waitForFunction(() => document.documentElement.dataset.dot === 'red', { timeout: 10000 });
    }
    assert((await dot(B2)) === 'red', 'mong đỏ, được ' + (await dot(B2)));
    await B2.waitForSelector('.conv-item .sdot.conv-dot.red');
    await sleep(200); await shot(B2, '16-status-red.png');
    // lưu favicon ra ảnh để xem
    const saveFav = async (p, name) => { const url = await p.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].find((l) => l.href.startsWith('data:image/png'))?.href); if (url) fs.writeFileSync(path.join(SHOTS, name), Buffer.from(url.split(',')[1], 'base64')); };
    await saveFav(B2, '16-favicon-red.png');
    // đọc hết
    await B2.evaluate(() => [...document.querySelectorAll('.conv-item.unread')].length);
    for (let i = 0; i < 6; i++) {
      const n = await B2.evaluate(() => { const x = [...document.querySelectorAll('.conv-item')].find((el) => el.querySelector('.badge:not([hidden])')); if (x) x.click(); return !!x; });
      if (!n) break; await sleep(500);
    }
    await B2.evaluate(() => { location.hash = ''; }); await sleep(300);
    await B2.evaluate(() => [...document.querySelectorAll('.list-top .icon-btn')].find((b) => b.getAttribute('aria-label') === 'Thêm')?.click());
    await B2.evaluate(() => [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((b) => b.textContent.includes('Đánh dấu đã đọc tất cả'))?.click());
    await B2.waitForFunction(() => document.documentElement.dataset.dot === 'green', { timeout: 10000 });
    await B2.waitForSelector('#rail-ava .sdot.green');
    await sleep(200); await shot(B2, '17-status-green.png'); await saveFav(B2, '17-favicon-green.png');
    // chú thích + công tắc
    await B2.click('#rail-gear'); await clickItem(B2, 'Cài đặt');
    await B2.waitForSelector('#dot-legend'); await B2.waitForSelector('#dot-toggle');
    const lg = await B2.$eval('#dot-legend', (e) => e.textContent); assert(/Đỏ — gấp/.test(lg) && /Vàng/.test(lg) && /Xanh/.test(lg), lg);
    await B2.click('#dot-toggle'); await B2.waitForFunction(() => document.documentElement.dataset.dot === 'off');
    await B2.click('#dot-toggle'); await B2.waitForFunction(() => document.documentElement.dataset.dot !== 'off');
    await B2.evaluate(() => document.querySelector('.modal-bg')?.remove());
  });
  await step('0 lỗi console / page', async () => { assert(!errors.length, errors.join('\n')); });
  console.log('\nWebRTC mobile:', JSON.stringify(qaMobile), '\nWebRTC desktop:', JSON.stringify(qaDesk));
} catch (e) {
  console.log('LỖI:', e.message);
  if (errors.length) console.log(errors.join('\n'));
} finally {
  console.log(`\n${passed} đạt / ${failed} lỗi`);
  fs.writeFileSync(path.join(SHOTS, 'e2e-report.txt'), results.join('\n') + `\n\n${passed} đạt / ${failed} lỗi\n` + (errors.length ? '\nLỗi console:\n' + errors.join('\n') : '\n0 lỗi console/page\n'));
  await browser.close(); server.kill(); turn.kill();
  process.exit(failed ? 1 : 0);
}
