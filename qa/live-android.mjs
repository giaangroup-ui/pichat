// Live QA cho bản Android native + nút Tải app Android trên trang thật v0.9.4
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync('/home/box/pichat-secrets/env', 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = 'https://giaangroup-ui.github.io/pichat/';
const APK_URL = 'https://github.com/giaangroup-ui/pichat/releases/latest/download/PiChat.apk';
const SHOTS = '/workspace/pichat-android/qa-shots/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36);
const assert = (c, m) => { if (!c) throw new Error(m); };
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message); } }

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 60000, args: ['--no-sandbox'] });
let uid = null;
try {
  // 1) kiểm tra link tải APK cố định & live version
  await step('link tải APK cố định trả 200 và > 1 MB', async () => {
    const r = await fetch(APK_URL, { method: 'HEAD', redirect: 'follow' });
    const len = Number(r.headers.get('content-length') || 0);
    assert(r.ok && len > 1_000_000, 'status=' + r.status + ' len=' + len);
    console.log('   PiChat.apk:', (len / 1024 / 1024).toFixed(2), 'MB');
  });

  await step('trang thật chạy v0.9.4+', async () => {
    const v = await (await fetch(SITE + 'version.json?' + Date.now())).json();
    assert(/^0\.(9\.[4-9]|\d\d)/.test(v.v) || /^[1-9]/.test(v.v), 'version ' + v.v);
    console.log('   live version:', v.v);
  });

  // 2) trình duyệt Android → thấy nút "Tải app Android" ở màn hình đăng nhập
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage();
  await p.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36');
  await p.setViewport({ width: 393, height: 851, isMobile: true, hasTouch: true });
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await step('trình duyệt Android: màn hình đăng nhập hiện nút "Tải app Android"', async () => {
    const a = await p.waitForSelector('#login-download-android', { timeout: 10000 });
    const href = await a.evaluate((el) => el.getAttribute('href'));
    const txt = await a.evaluate((el) => el.textContent.trim());
    assert(href === APK_URL && txt.includes('Tải app Android'), txt + ' | ' + href);
    await p.screenshot({ path: SHOTS + 'live-android-login.jpg', type: 'jpeg', quality: 82 });
  });

  // 3) đăng nhập user test → Cài đặt hiện mục PiChat cho Android + nút Tải app Android
  const email = `pichat-and-${tag}@example.com`, password = crypto.randomUUID() + 'Aa1!';
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Android QA' } });
  if (error) throw error; uid = data.user.id;
  const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;

  await p.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(s.data.session));
  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForSelector('.tab[data-tab="me"]', { timeout: 20000 });
  await p.evaluate(() => [...document.querySelectorAll('[data-tab="me"]')].find((el) => el.offsetParent)?.click());
  await p.waitForSelector('#me-settings', { timeout: 10000 });
  await p.click('#me-settings');
  await step('trình duyệt Android: Cài đặt hiện nút "Tải app Android"', async () => {
    const btn = await p.waitForSelector('#download-android', { timeout: 15000 });
    const href = await btn.evaluate((el) => el.getAttribute('href'));
    assert(href === APK_URL, 'href=' + href);
    await btn.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await p.screenshot({ path: SHOTS + 'live-android-settings.jpg', type: 'jpeg', quality: 82 });
  });

  // 4) test RPC register_native_push live + Edge Function pichat-push
  await step('RPC register_native_push lưu token vào native_push_tokens và pichat-push trả 200', async () => {
    const fakeTok = 'fcm_live_qa_token_' + tag + '_0123456789abcdef';
    const r1 = await c.rpc('register_native_push', { p_platform: 'android', p_token: fakeTok, p_device_name: 'Pixel 8 QA', p_app_version: '0.9.4' });
    assert(!r1.error, 'rpc error: ' + r1.error?.message);
    const r2 = await c.from('native_push_tokens').select('platform,token').eq('token', fakeTok);
    assert(!r2.error && r2.data.length === 1 && r2.data[0].platform === 'android', 'select failed');
    const fn = await c.functions.invoke('pichat-push', { body: { type: 'test' } });
    assert(!fn.error && fn.data?.fcm && fn.data.fcm.configured === false, 'pichat-push: ' + JSON.stringify(fn.data || fn.error?.message));
    await c.from('native_push_tokens').delete().eq('token', fakeTok);
  });

  // 5) giả lập môi trường Capacitor Android native → Cài đặt hiện công cụ pin/toàn màn hình/thông báo Android
  const p2 = await ctx.newPage();
  await p2.setViewport({ width: 393, height: 851, isMobile: true, hasTouch: true });
  await p2.evaluateOnNewDocument(() => {
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        PiChatNative: {
          getPermissionStatus: async () => ({ notifications: true, fullScreenIntent: true, batteryOptimized: true, firebaseConfigured: false }),
          getFcmToken: async () => ({ token: null, configured: false, deviceName: 'Pixel 8' }),
          getLaunchAction: async () => ({}),
          addListener: () => {},
          stopRinging: async () => {},
          openBatterySettings: async () => {},
          openFullScreenIntentSettings: async () => {},
          openNotificationSettings: async () => {},
        },
      },
    };
  });
  await p2.goto(SITE, { waitUntil: 'networkidle0' });
  await p2.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(s.data.session));
  await p2.reload({ waitUntil: 'networkidle0' });
  await p2.waitForSelector('.tab[data-tab="me"]', { timeout: 20000 });
  await p2.evaluate(() => [...document.querySelectorAll('[data-tab="me"]')].find((el) => el.offsetParent)?.click());
  await p2.waitForSelector('#me-settings', { timeout: 10000 });
  await p2.click('#me-settings');
  await step('trong app Android native: Cài đặt hiện nút tối ưu pin, gọi toàn màn hình và trạng thái Firebase', async () => {
    await p2.waitForSelector('#android-perm-tools', { timeout: 15000 });
    assert(await p2.$('#android-battery-btn'), 'thiếu nút tối ưu pin');
    assert(await p2.$('#android-fsi-btn'), 'thiếu nút gọi toàn màn hình');
    assert(await p2.$('#android-notif-btn'), 'thiếu nút cài đặt thông báo');
    await p2.$eval('#notify-sec', (el) => el.scrollIntoView({ block: 'start' }));
    await p2.screenshot({ path: SHOTS + 'live-android-native-settings.jpg', type: 'jpeg', quality: 82 });
  });
} finally {
  if (uid) { await admin.from('native_push_tokens').delete().eq('user_id', uid); await admin.auth.admin.deleteUser(uid); }
  await b.close();
  console.log(`\n${pass} đạt / ${fail} lỗi`);
  if (fail) process.exit(1);
}
