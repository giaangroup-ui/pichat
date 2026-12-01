/** Kiểm thử đăng ký/đăng nhập mật khẩu qua GIAO DIỆN với máy chủ Supabase thật. Dùng: PICHAT_ENV=... node live-auth.mjs <SITE> [shot.png] */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2], SHOT = process.argv[3], INVITE_SHOT = process.argv[4];
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `pichat-pw-${Date.now().toString(36)}@example.com`, phoneDigits = '39' + String(Math.floor(1e7 + Math.random() * 9e7)).slice(0, 7), phoneE164 = '+84' + phoneDigits, phoneTyped = `0${phoneDigits.slice(0, 2)}${phoneDigits[2]} ${phoneDigits.slice(3, 6)} ${phoneDigits.slice(6)}`, phoneShown = phoneTyped.slice(0, 4), pw1 = 'MatKhau#' + Math.random().toString(36).slice(2, 8), pw2 = 'MoiHon#' + Math.random().toString(36).slice(2, 8);
let pass = 0, fail = 0; const errs = [];
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(c ? '✔' : '✖', n, c ? '' : x); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
try {
  // server: mật khẩu < 8 bị từ chối
  const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const weak = await anon.auth.signUp({ email: `pichat-weak-${Date.now()}@example.com`, password: 'Ab1!xyz' });
  ok('máy chủ từ chối mật khẩu 7 ký tự', !!weak.error, JSON.stringify(weak.data?.user?.id));
  async function flow(tag, idv, name, wrongMsg, first, PW1, PW2) {
    const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    p.on('console', (m) => m.type() === 'error' && !/400|401|422/.test(m.text()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(SITE, { waitUntil: 'networkidle0' });
    await p.waitForSelector('#login-form');
    await p.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 500));
    if (SHOT && first) await p.screenshot({ path: SHOT });
    await p.evaluate(() => [...document.querySelectorAll('.auth-tabs button')].find((x) => x.textContent === 'Đăng ký').click()); await new Promise((r) => setTimeout(r, 300));
    await p.type('#signup-form input[name=name]', name);
    await p.type('#signup-form input[name=username]', idv);
    await p.type('#signup-form input[name="new-password"]', PW1);
    await p.type('#signup-form input[name="confirm-password"]', PW1 + 'x');
    await p.click('#signup-form button[type=submit]');
    { const t = await p.$eval('.login-err', (e) => e.textContent); ok(tag + 'báo "Hai mật khẩu chưa khớp"', t.includes('chưa khớp'), t); }
    await p.$eval('#signup-form input[name="confirm-password"]', (i) => (i.value = ''));
    await p.type('#signup-form input[name="confirm-password"]', PW1);
    await p.click('#signup-form button[type=submit]');
    await p.waitForSelector('.list-head', { timeout: 15000 });
    ok(tag + 'đăng ký mật khẩu → vào app ngay (không cần email xác nhận)', true);
    await p.reload({ waitUntil: 'networkidle0' });
    await p.waitForSelector('.list-head', { timeout: 15000 });
    ok(tag + 'tải lại trang → vẫn đăng nhập', true);
    ok(tag + 'phiên lưu bền trong localStorage (có refresh_token)', await p.evaluate(() => Object.keys(localStorage).some((k) => /auth-token/.test(k) && JSON.parse(localStorage.getItem(k)).refresh_token)));
    // đổi mật khẩu
    await p.click('.bottom-tabs .tab[data-tab="me"]');
    await p.click('#change-pw');
    await p.type('.modal input[name="new-password"]', PW2); await p.type('.modal input[name="confirm-password"]', PW2);
    await p.evaluate(() => [...document.querySelectorAll('.modal footer .btn')].find((x) => x.textContent === 'Lưu mật khẩu').click());
    await p.waitForFunction(() => !document.querySelector('.modal'), { timeout: 10000, polling: 200 });
    ok(tag + 'đổi mật khẩu trong Cá nhân', true);
    await p.evaluate(() => [...document.querySelectorAll('.menu-item')].find((x) => x.textContent.includes('Đăng xuất')).click());
    await p.waitForSelector('#login-form', { timeout: 10000 });
    ok(tag + 'đăng xuất → về màn đăng nhập', true);
    await p.type('#login-form input[name=username]', idv); await p.type('#login-form input[name=password]', PW1);
    await p.click('#login-form button[type=submit]');
    await p.waitForFunction(() => document.querySelector('.login-err')?.textContent.length > 0, { timeout: 10000, polling: 200 });
    const msg = await p.$eval('.login-err', (e) => e.textContent);
    ok(tag + `sai mật khẩu (mật khẩu cũ) báo tiếng Việt: "${msg}"`, msg === wrongMsg);
    await p.$eval('#login-form input[name=password]', (i) => (i.value = '')); await p.type('#login-form input[name=password]', PW2);
    await p.click('#login-form button[type=submit]');
    await p.waitForSelector('.list-head', { timeout: 15000 });
    ok(tag + 'đăng nhập bằng mật khẩu mới', true);
    await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.list-head', { timeout: 15000 });
    ok(tag + 'tải lại → vẫn đăng nhập', true);
    return p;
  }
  const pa = await flow('[Gmail] ', email, 'Thử Gmail', 'Sai Gmail hoặc mật khẩu.', true, pw1, pw2);
  const pb = await flow('[SĐT] ', phoneTyped, 'Thử Số Điện Thoại', 'Sai số điện thoại hoặc mật khẩu.', false, pw1 + 'b', pw2 + 'b');
  await pb.bringToFront(); await pb.click('.bottom-tabs .tab[data-tab="me"]'); await pb.waitForSelector('#me-login');
  ok('[SĐT] Cá nhân hiện số điện thoại, không hiện email giả', await pb.$eval('#me-login', (e) => e.textContent).then((t) => (console.log('   me-login:', t.replace(/\d{3}$/, 'xxx')), t.includes(phoneShown) && !t.includes('@'))).catch(() => false));
  // quyền riêng tư số điện thoại (máy chủ thật): Gmail-user là người lạ với SĐT-user
  const sA = await pa.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /auth-token/.test(k)))).access_token);
  const ua = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + sA } } });
  const f = await ua.rpc('find_users', { q: phoneTyped });
  ok('tìm bạn theo số điện thoại chính xác (máy chủ thật), không trả số', f.data?.length === 1 && !('phone' in f.data[0]), JSON.stringify(f.error));
  ok('không tìm theo một phần số', (await ua.rpc('find_users', { q: phoneTyped.slice(0, 7) })).data?.length === 0);
  const sel = await ua.from('profiles').select('phone').limit(1);
  ok('người dùng không đọc được cột phone', !!sel.error, JSON.stringify(sel.data));
  ok('người lạ không thấy số qua friend_phones', ((await ua.rpc('friend_phones')).data || []).length === 0);
  // tìm theo số trên giao diện
  await pa.bringToFront(); await pa.click('.bottom-tabs .tab[data-tab="contacts"]');
  await pa.type('#find-input', phoneTyped); await pa.click('.find-btn');
  await pa.waitForFunction(() => document.querySelector('.find-results')?.textContent.includes('Thử Số Điện Thoại'), { timeout: 10000, polling: 200 });
  ok('giao diện: tìm theo số điện thoại ra đúng người', true);
  // ── link mời ──
  await pa.click('#invite-btn'); await pa.waitForSelector('#invite-qr svg');
  const link = await pa.$eval('#invite-link', (i) => i.value);
  ok('link mời dạng ?invite=<mã 10 ký tự>', /\?invite=[a-z0-9]{10}$/.test(link) && link.startsWith(SITE), link.replace(/=.*/, '=…'));
  ok('mã mời không chứa username/email/số', !link.includes('pichat-pw') && !link.includes(phoneDigits));
  await pa.click('.modal header .icon-btn');
  const ctxC = await b.createBrowserContext(); const pc = await ctxC.newPage(); await pc.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  pc.on('pageerror', (e) => errs.push(e.message));
  await pc.goto(link, { waitUntil: 'networkidle0' });
  await pc.waitForFunction(() => document.querySelector('#invite-banner:not([hidden])')?.textContent.includes('Bạn được Thử Gmail mời'), { timeout: 10000, polling: 200 });
  ok('mở link khi chưa đăng nhập → "Bạn được Thử Gmail mời", tab Đăng ký', !!(await pc.$('#signup-form')) && !pc.url().includes('invite='));
  await pc.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 500));
  if (INVITE_SHOT) await pc.screenshot({ path: INVITE_SHOT });
  await new Promise((r) => setTimeout(r, 300));
  await pc.type('#signup-form input[name=name]', 'Thử Được Mời');
  await pc.type('#signup-form input[name=username]', email.replace('pichat-pw-', 'pichat-pw-c-'));
  await pc.type('#signup-form input[name="new-password"]', pw1); await pc.type('#signup-form input[name="confirm-password"]', pw1);
  await pc.click('#signup-form button[type=submit]');
  await pc.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Bạn và Thử Gmail đã là bạn bè')), { timeout: 15000, polling: 200 });
  await pc.waitForFunction(() => [...document.querySelectorAll('.section')].some((s) => /^Bạn bè/.test(s.querySelector('h2')?.textContent) && s.textContent.includes('Thử Gmail')), { timeout: 10000, polling: 200 });
  ok('đăng ký qua link mời → tự thành bạn bè với người mời', true);
  // người đã đăng nhập (SĐT) mở link → thành bạn; người mời giờ thấy số điện thoại của bạn
  await pb.bringToFront(); await pb.goto(link, { waitUntil: 'networkidle0' });
  await pb.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('đã là bạn bè')), { timeout: 15000, polling: 200 });
  ok('người đã đăng nhập mở link → thành bạn bè', true);
  ok('bạn bè thấy số điện thoại (friend_phones)', ((await ua.rpc('friend_phones')).data || []).some((r) => r.phone === phoneE164));
  await pa.bringToFront(); await pa.reload({ waitUntil: 'networkidle0' }); await pa.click('.bottom-tabs .tab[data-tab="contacts"]');
  await pa.waitForFunction((t) => document.querySelector('.friend-phone')?.textContent === t, { timeout: 10000, polling: 200 }, phoneTyped);
  ok('giao diện: danh bạ người mời hiện số ĐT của bạn mới', true);
  await pa.goto(link, { waitUntil: 'networkidle0' });
  await pa.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('link mời của chính bạn')), { timeout: 10000, polling: 200 });
  ok('tự mở link của mình → báo, không tự kết bạn', true);
} catch (e) { fail++; console.log('✖ LỖI', e.message); }
finally {
  ok('0 lỗi JS/console (bỏ qua 400 auth có chủ đích)', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  const del = (data?.users || []).filter((u) => /^pichat-(pw|weak)-.*@example\.com$/.test(u.email || '') || (u.phone && '+' + u.phone.replace(/^\+/, '') === phoneE164 && !u.email));
  for (const u of del) await admin.auth.admin.deleteUser(u.id);
  console.log(`đã xoá ${del.length} user thử\n${pass} đạt / ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
