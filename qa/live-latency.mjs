// Đo độ trễ tin nhắn trên trang thật với 2 tài khoản test tạm (xoá sau khi đo). Chỉ dùng nội dung test tự sinh.
// Chạy: node qa/live-latency.mjs <nhãn>
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync('/home/box/pichat-secrets/env', 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const LABEL = process.argv[2] || 'run';
const SITE = process.env.SITE || 'https://giaangroup-ui.github.io/pichat/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Date.now().toString(36); const users = {}, sessions = {}, clients = {};
const out = { label: LABEL, site: SITE, at: new Date().toISOString() };
const trackWs = (p) => p.evaluateOnNewDocument(() => { const O = window.WebSocket; window.__socks = []; window.WebSocket = class extends O { constructor(...a) { super(...a); window.__socks.push(this); } }; });
const launch = (dir) => puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 120000, userDataDir: fs.mkdtempSync('/tmp/pichat-lat-' + dir), args: ['--no-sandbox'] });
async function login(browser, k) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage(); await trackWs(p); await p.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true });
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, v) => localStorage.setItem(key, v), 'sb-' + ref + '-auth-token', JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 30000 });
  return p;
}
// gắn đồng hồ: ghi thời điểm (Date.now) khi phần tử chứa marker xuất hiện trong DOM
async function arm(p, marker) {
  await p.evaluate((mk) => {
    window.__lat = { mk, t: 0 };
    const check = () => { if (window.__lat.t) return; const l = document.getElementById('msg-list'); if (l && l.textContent.includes(mk)) window.__lat.t = Date.now(); };
    window.__latObs?.disconnect();
    window.__latObs = new MutationObserver(check); window.__latObs.observe(document.body, { childList: true, subtree: true, characterData: true });
    clearInterval(window.__latIv); window.__latIv = setInterval(check, 20);
  }, marker);
}
async function seen(p, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { const t = await p.evaluate(() => window.__lat.t).catch(() => 0); if (t) return t; await sleep(25); }
  return 0;
}
async function send(marker) {
  const t0 = Date.now();
  const r = await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: marker }).select('id,created_at').single();
  if (r.error) throw r.error;
  return { t0, t1: Date.now(), created: new Date(r.data.created_at).getTime(), id: r.data.id };
}
let conv; const browsers = [];
try {
  for (const k of ['a', 'b']) {
    const email = 'pichat-lat-' + tag + '-' + k + '@example.com', password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Đo Trễ An' : 'Đo Trễ Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
    clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  conv = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data;
  await clients.a.from('messages').insert({ conversation_id: conv, sender_id: users.a, type: 'text', body: 'lat-init' });
  out.version = (await (await fetch(SITE + 'version.json?' + Date.now())).json()).v;

  const bA = await launch('a'), bB = await launch('b'); browsers.push(bA, bB);
  const A = await login(bA, 'a'); const B = await login(bB, 'b');
  await B.click('.conv-item[data-conv="' + conv + '"]'); await B.waitForSelector('#msg-list', { timeout: 20000 });
  await A.click('.conv-item[data-conv="' + conv + '"]'); await A.waitForSelector('#msg-list', { timeout: 20000 });
  await sleep(2500);
  // theo dõi trạng thái websocket realtime phía B
  const cdpB = await B.createCDPSession(); await cdpB.send('Network.enable');
  const ws = []; cdpB.on('Network.webSocketCreated', (e) => { if (/realtime/.test(e.url)) ws.push({ ev: 'created', t: Date.now() }); });
  cdpB.on('Network.webSocketClosed', () => ws.push({ ev: 'closed', t: Date.now() }));

  // 1) app đang mở
  out.open = [];
  for (let i = 0; i < 5; i++) {
    const mk = 'lat-open-' + tag + '-' + i;
    await arm(B, mk);
    const s = await send(mk);
    const t = await seen(B, 30000);
    const dbg = await B.evaluate((m) => ({ now: Date.now(), perfNow: performance.now(), timeOrigin: performance.timeOrigin, has: document.getElementById('msg-list')?.textContent.includes(m), lat: window.__lat.t, vis: document.visibilityState }), mk);
    out.open.push({ insert_ms: s.t1 - s.t0, t1: s.t1, created: s.created, seen: t, dbg, from_insert_done_ms: t ? t - s.t1 : null, from_created_at_ms: t ? t - s.created : null });
    await sleep(1500);
  }

  const sockState = (p) => p.evaluate(() => (window.__socks || []).filter((s) => /realtime/.test(s.url)).map((s) => s.readyState).join(','));
  const dropSocks = (p) => p.evaluate(() => (window.__socks || []).filter((s) => /realtime/.test(s.url) && s.readyState <= 1).forEach((s) => s.close()));
  const listHas = (p, m) => p.evaluate((mk) => document.querySelector('.conv-list, .list, #list')?.textContent.includes(mk) || [...document.querySelectorAll('.conv-item')].some((e) => e.textContent.includes(mk)), m).catch(() => false);
  const waitList = async (p, m, timeout = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await listHas(p, m)) return Date.now(); await sleep(25); } return 0; };
  const setVis = (p, state) => p.evaluate((st) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => st }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => st === 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }, state);
  out.sock_before = await sockState(B);

  // 2) tab ẩn nhưng kết nối còn sống: tin phải tới ngay cả khi ẩn
  out.hidden_alive = [];
  for (let i = 0; i < 2; i++) {
    const mk = 'lat-hidalive-' + tag + '-' + i;
    await setVis(B, 'hidden'); await sleep(3000);
    await arm(B, mk);
    const s = await send(mk);
    const t = await seen(B, 30000);
    out.hidden_alive.push({ from_created_at_ms: t ? t - s.created : null });
    await setVis(B, 'visible'); await sleep(1500);
  }

  // 3) giả lập khoá máy / chạy nền: trang bị ẩn + websocket realtime bị hệ điều hành cắt (không báo đóng)
  out.suspended = [];
  for (let i = 0; i < 3; i++) {
    const mk = 'lat-susp-' + tag + '-' + i;
    await setVis(B, 'hidden');
    await B.setOfflineMode(true); await dropSocks(B);
    await sleep(1500);
    const st = await sockState(B);
    const s = await send(mk);
    await sleep(4000);
    const before = await B.evaluate((m) => document.getElementById('msg-list')?.textContent.includes(m) || false, mk);
    await arm(B, mk);
    const tv = Date.now();
    await B.setOfflineMode(false); await setVis(B, 'visible');
    const t = await seen(B, 90000);
    out.suspended.push({ sock_while_suspended: st, shown_while_suspended: before, resume_to_show_ms: t ? t - tv : null, sock_after_10s: await (async () => { await sleep(10000); return sockState(B); })(), in_list_after: await listHas(B, mk) });
    await sleep(4000);
  }

  // 4) mất mạng khi đang mở (không ẩn), rồi có mạng lại
  out.offline = [];
  for (let i = 0; i < 2; i++) {
    const mk = 'lat-offline-' + tag + '-' + i;
    await B.setOfflineMode(true); await dropSocks(B); await sleep(2000);
    const s = await send(mk);
    await sleep(4000);
    const before = await B.evaluate((m) => document.getElementById('msg-list')?.textContent.includes(m) || false, mk);
    await arm(B, mk);
    const tv = Date.now(); await B.setOfflineMode(false);
    const t = await seen(B, 90000);
    out.offline.push({ shown_while_offline: before, online_to_show_ms: t ? t - tv : null, sock_after_10s: await (async () => { await sleep(10000); return sockState(B); })() });
    await sleep(4000);
  }

  // 5) mở lại app từ đầu (bị hệ điều hành đóng) khi đang ở danh sách: đo từ lúc bắt đầu mở tới khi danh sách hiện tin mới
  out.reopen_list = [];
  for (let i = 0; i < 2; i++) {
    await B.goto('about:blank');
    const mk = 'lat-reopen-' + tag + '-' + i;
    await send(mk);
    await sleep(1000);
    const tv = Date.now();
    await B.goto(SITE, { waitUntil: 'domcontentloaded' });
    const t = await waitList(B, mk);
    out.reopen_list.push({ open_to_show_ms: t ? t - tv : null });
    await B.waitForSelector('.conv-item', { timeout: 20000 });
    await B.click('.conv-item[data-conv="' + conv + '"]'); await B.waitForSelector('#msg-list', { timeout: 20000 });
    await sleep(1500);
  }
  out.ws = ws.map((w) => w.ev + '@' + new Date(w.t).toISOString().slice(11, 23));
} catch (e) { out.error = e.message; }
finally {
  for (const b of browsers) await b.close().catch(() => {});
  for (const k of Object.keys(users)) { await admin.from('push_subscriptions').delete().eq('user_id', users[k]); await admin.auth.admin.deleteUser(users[k]); }
  console.log(JSON.stringify(out, null, 1));
}
