/** Kiểm thử đăng ký/đăng nhập mật khẩu qua GIAO DIỆN với máy chủ Supabase thật. Dùng: PICHAT_ENV=... node live-auth.mjs <SITE> [shot.png] */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv[2], SHOT = process.argv[3];
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `pichat-pw-${Date.now().toString(36)}@example.com`, pw1 = 'MatKhau#' + Math.random().toString(36).slice(2, 8), pw2 = 'MoiHon#' + Math.random().toString(36).slice(2, 8);
let pass = 0, fail = 0; const errs = [];
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(c ? '✔' : '✖', n, c ? '' : x); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
try {
  // server: mật khẩu < 8 bị từ chối
  const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const weak = await anon.auth.signUp({ email: `pichat-weak-${Date.now()}@example.com`, password: 'Ab1!xyz' });
  ok('máy chủ từ chối mật khẩu 7 ký tự', !!weak.error, JSON.stringify(weak.data?.user?.id));
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  p.on('console', (m) => m.type() === 'error' && !/400|401|422/.test(m.text()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.waitForSelector('#login-form');
  await p.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 500));
  if (SHOT) await p.screenshot({ path: SHOT });
  await p.evaluate(() => [...document.querySelectorAll('.auth-tabs button')].find((x) => x.textContent === 'Đăng ký').click());
  await p.type('#signup-form input[name=name]', 'Kiểm Thử Mật Khẩu');
  await p.type('#signup-form input[type=email]', email);
  await p.type('#signup-form input[name="new-password"]', pw1);
  await p.type('#signup-form input[name="confirm-password"]', pw1 + 'x');
  await p.click('#signup-form button[type=submit]');
  ok('báo "Hai mật khẩu chưa khớp"', (await p.$eval('.login-err', (e) => e.textContent)).includes('chưa khớp'));
  await p.$eval('#signup-form input[name="confirm-password"]', (i) => (i.value = ''));
  await p.type('#signup-form input[name="confirm-password"]', pw1);
  await p.click('#signup-form button[type=submit]');
  await p.waitForSelector('.list-head', { timeout: 15000 });
  ok('đăng ký mật khẩu → vào app ngay (không cần email xác nhận)', true);
  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForSelector('.list-head', { timeout: 15000 });
  ok('tải lại trang → vẫn đăng nhập', true);
  const ctx2 = await b.createBrowserContext(); // phiên khác (như mở lại máy) dùng chung localStorage? → không; kiểm tra localStorage có refresh token
  ok('phiên lưu bền trong localStorage (có refresh_token)', await p.evaluate(() => Object.keys(localStorage).some((k) => /auth-token/.test(k) && JSON.parse(localStorage.getItem(k)).refresh_token)));
  await ctx2.close();
  // đổi mật khẩu
  await p.click('.bottom-tabs .tab[data-tab="me"]');
  await p.click('#change-pw');
  await p.type('.modal input[name="new-password"]', pw2); await p.type('.modal input[name="confirm-password"]', pw2);
  await p.evaluate(() => [...document.querySelectorAll('.modal footer .btn')].find((x) => x.textContent === 'Lưu mật khẩu').click());
  await p.waitForFunction(() => !document.querySelector('.modal'), { timeout: 10000, polling: 200 });
  ok('đổi mật khẩu trong Cá nhân', true);
  await p.evaluate(() => [...document.querySelectorAll('.menu-item')].find((x) => x.textContent.includes('Đăng xuất')).click());
  await p.waitForSelector('#login-form', { timeout: 10000 });
  ok('đăng xuất → về màn đăng nhập', true);
  await p.type('#login-form input[type=email]', email); await p.type('#login-form input[name=password]', pw1);
  await p.click('#login-form button[type=submit]');
  await p.waitForFunction(() => document.querySelector('.login-err')?.textContent.length > 0, { timeout: 10000, polling: 200 });
  const msg = await p.$eval('.login-err', (e) => e.textContent);
  ok(`sai mật khẩu (mật khẩu cũ) báo tiếng Việt: "${msg}"`, msg === 'Sai Gmail hoặc mật khẩu.');
  await p.$eval('#login-form input[name=password]', (i) => (i.value = '')); await p.type('#login-form input[name=password]', pw2);
  await p.click('#login-form button[type=submit]');
  await p.waitForSelector('.list-head', { timeout: 15000 });
  ok('đăng nhập bằng mật khẩu mới', true);
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.list-head', { timeout: 15000 });
  ok('tải lại → vẫn đăng nhập', true);
} catch (e) { fail++; console.log('✖ LỖI', e.message); }
finally {
  ok('0 lỗi JS/console (bỏ qua 400 auth có chủ đích)', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  const del = (data?.users || []).filter((u) => /^pichat-(pw|weak)-/.test(u.email));
  for (const u of del) await admin.auth.admin.deleteUser(u.id);
  console.log(`đã xoá ${del.length} user thử\n${pass} đạt / ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
