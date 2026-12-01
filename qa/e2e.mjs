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
  catch (e) { failed++;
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
  (globalThis.__pages ||= {})[label] = p;
  return p;
}
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name) });
const text = (p, sel) => p.$eval(sel, (e) => e.textContent).catch(() => '');
const waitText = (p, sel, needle, timeout = 8000) => p.waitForFunction((s, n) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(n)), { timeout }, sel, needle);
const clickConv = (p, name) => p.evaluate((n) => { const b = [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name').textContent === n); b.click(); }, name);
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
    await B.click('.composer-row .icon-btn'); // emoji
    await B.click('.emoji-pop .emoji');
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
    await sleep(300); await shot(C, '07-invite.png');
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
    await A2.click('.list-head .icon-btn[aria-label="Tạo nhóm"]');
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
    await waitText(A2, '.section h2', 'Lời mời kết bạn');
    await A2.evaluate(() => [...document.querySelectorAll('.section .btn')].find((b) => b.textContent === 'Đồng ý').click());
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
