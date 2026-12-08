/** Đo hiệu năng PiChat trên trang thật (hoặc URL bất kỳ): hội thoại 160 tin, 2 hồ sơ (máy tính / điện thoại giả lập CPU chậm 4x).
 *  Đo: kích thước tải về, thời gian mở chat, tác vụ dài (long task) khi mở + khi 30 tin realtime ập tới, số lần gọi list_conversations, FPS khi cuộn, Lighthouse (nếu --lh).
 *  Dùng: PICHAT_ENV=... node qa/perf.mjs [URL] [--lh] [--out file.json] */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const args = process.argv.slice(2);
const SITE = args.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const LH = args.includes('--lh') || args.includes('--lh-only'); const LH_ONLY = args.includes('--lh-only'); const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, sessions = {}, convs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
const res = { site: SITE, at: new Date().toISOString(), profiles: {} };
const PORT = 9333;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 120000, userDataDir: '/tmp/pichat-perf-profile-' + tag, args: ['--no-sandbox', `--remote-debugging-port=${PORT}`, '--autoplay-policy=no-user-gesture-required'] });
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-perf-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Hiệu Năng An' : 'Hiệu Năng Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; sessions[k] = s.data.session;
  }
  const ca = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }); await ca.auth.setSession(sessions.a);
  const cb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }); await cb.auth.setSession(sessions.b);
  const r = await ca.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await cb.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await ca.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  // 160 tin cũ (2 ngày), xen kẽ người gửi, có link/emoji/tin dài/sticker
  const words = 'dự án nhà phố bản vẽ mặt bằng kết cấu duyệt họp khách hàng tiến độ thanh toán hợp đồng thi công'.split(' ');
  const rows = []; const t0 = Date.now() - 2 * 86400e3;
  for (let i = 0; i < 160; i++) {
    const len = 3 + (i * 7) % 40; const body = Array.from({ length: len }, (_, j) => words[(i + j * 3) % words.length]).join(' ') + (i % 11 === 0 ? ' https://example.com/bao-gia-' + i : '') + (i % 5 === 0 ? ' 😀👍' : '');
    const mine = i % 3 !== 0; const sticker = i % 17 === 0;
    rows.push({ conversation_id: dm, sender_id: mine ? users.a : users.b, type: sticker ? 'sticker' : 'text', body: sticker ? null : body, meta: sticker ? { sticker: 'hi' } : null, created_at: new Date(t0 + i * 1000 * 60 * 17).toISOString() });
  }
  for (let i = 0; i < rows.length; i += 80) { const e = await admin.from('messages').insert(rows.slice(i, i + 80)); if (e.error) throw e.error; }
  await cb.rpc('mark_conversation', { conv: dm, seen: true });
  const g2 = (await ca.rpc('create_group', { p_title: 'Nhóm đo hiệu năng', member_ids: [users.b] })).data; convs.push(g2);
  const rows2 = Array.from({ length: 100 }, (_, i) => ({ conversation_id: g2, sender_id: i % 2 ? users.a : users.b, type: 'text', body: 'Tin nhóm ' + i + ' ' + words.slice(0, 2 + (i * 5) % 14).join(' '), created_at: new Date(t0 + 3 * 86400e3 / 4 + i * 60e3).toISOString() }));
  { const e = await admin.from('messages').insert(rows2); if (e.error) throw e.error; }
  await cb.rpc('mark_conversation', { conv: g2, seen: true });

  const PROFILES = { 'may-tinh': { vp: { width: 1366, height: 800 }, cpu: 1, mobile: false }, 'dien-thoai (CPU chậm 4x)': { vp: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, cpu: 4, mobile: true } };
  for (const [name, P] of LH_ONLY ? [] : Object.entries(PROFILES)) {
    const ctx = await b.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport(P.vp);
    const client = await page.createCDPSession(); await client.send('Performance.enable');
    let bytes = 0, reqs = 0, lc = 0, js = 0, css = 0;
    page.on('response', async (resp) => { const u = resp.url(); if (u.includes('/rpc/list_conversations')) lc++; });
    client.on?.call(client, 'Network.loadingFinished', () => {}); await client.send('Network.enable');
    const sizes = new Map(); client.on('Network.responseReceived', (e) => sizes.set(e.requestId, e.response.url)); client.on('Network.loadingFinished', (e) => { const u = sizes.get(e.requestId) || ''; if (u.startsWith(SITE)) { bytes += e.encodedDataLength; reqs++; if (/\.js(\?|$)/.test(u)) js += e.encodedDataLength; if (/\.css(\?|$)/.test(u)) css += e.encodedDataLength; } });
    await page.evaluateOnNewDocument(() => { window.__lt = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true }); } catch {} });
    await page.goto(SITE, { waitUntil: 'networkidle0' });
    await page.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
    await client.send('Network.clearBrowserCache').catch(() => {});
    bytes = 0; reqs = 0; js = 0; css = 0;
    await client.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
    const nav0 = Date.now(); await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.conv-item', { timeout: 60000 }); const loadMs = Date.now() - nav0; const listVisibleMs = Math.round(await page.evaluate(() => performance.now()));
    const m0 = await client.send('Performance.getMetrics'); const g = (m, n) => m.metrics.find((x) => x.name === n)?.value || 0;
    const o = { loadToListMs: loadMs, listVisibleMs, transferKB: Math.round(bytes / 1024), jsKB: Math.round(js / 1024), cssKB: Math.round(css / 1024), requests: reqs, longTasksInitial: await page.evaluate(() => window.__lt.length) };
    // mở chat
    await page.evaluate(() => { window.__lt.length = 0; });
    lc = 0;
    o.openChatMs = await page.evaluate(() => new Promise((res) => {
      const t = performance.now(); const item = [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes('Hiệu Năng An')); item.click();
      const iv = setInterval(() => { if (document.querySelectorAll('.msg').length >= 55) { clearInterval(iv); requestAnimationFrame(() => requestAnimationFrame(() => res(Math.round(performance.now() - t)))); } }, 5);
    }));
    await sleep(800);
    o.openChat = { longTasks: await page.evaluate(() => window.__lt.length), longTaskMsTotal: Math.round(await page.evaluate(() => window.__lt.reduce((a, x) => a + x, 0))), domNodes: await page.evaluate(() => document.getElementsByTagName('*').length), msgsInDom: await page.evaluate(() => document.querySelectorAll('.msg').length) };
    // cuộn lên xuống
    const scroll = await page.evaluate(() => new Promise((res) => {
      const el = document.querySelector('#msg-list'); const fr = []; let last = performance.now(), n = 0, dir = -1; el.scrollTop = el.scrollHeight;
      const lt0 = window.__lt.length;
      const step = (t) => { fr.push(t - last); last = t; el.scrollTop += dir * 38; n++; if (el.scrollTop <= 0) dir = 1; if (n < 180) requestAnimationFrame(step); else res({ fr, lt: window.__lt.length - lt0 }); };
      requestAnimationFrame(step);
    }));
    const fr = scroll.fr.slice(2); const sum = fr.reduce((a, x) => a + x, 0);
    o.scroll = { frames: fr.length, avgFps: +(1000 / (sum / fr.length)).toFixed(1), p95FrameMs: +pct(fr, 0.95).toFixed(1), worstFrameMs: +Math.max(...fr).toFixed(1), framesOver33ms: fr.filter((x) => x > 33.4).length, longTasks: scroll.lt };
    // gõ phím trong ô soạn: độ trễ sự kiện (Event Timing) khi chat 60+ tin đang mở
    await page.evaluate(() => { window.__ev = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (/^(keydown|keyup|input|beforeinput|keypress)$/.test(e.name)) window.__ev.push(e.duration); })).observe({ type: 'event', durationThreshold: 16, buffered: false }); } catch {} window.__lt.length = 0; });
    const typeRun = async (label) => {
      await page.evaluate(() => { window.__ev.length = 0; window.__lt.length = 0; }); const t1 = await client.send('Performance.getMetrics');
      await page.focus('.composer-input'); await page.keyboard.type('Gõ thử một câu khá dài để đo độ trễ khi nhập chữ trong khung soạn tin', { delay: 25 }); await sleep(300);
      const t2 = await client.send('Performance.getMetrics'); const ev = await page.evaluate(() => window.__ev.slice());
      const r = { slowEvents: ev.length, worstEventMs: Math.round(Math.max(0, ...ev)), longTasks: await page.evaluate(() => window.__lt.length), scriptMs: Math.round((g(t2, 'ScriptDuration') - g(t1, 'ScriptDuration')) * 1000), layoutMs: Math.round((g(t2, 'LayoutDuration') - g(t1, 'LayoutDuration')) * 1000), styleMs: Math.round((g(t2, 'RecalcStyleDuration') - g(t1, 'RecalcStyleDuration')) * 1000), layouts: Math.round(g(t2, 'LayoutCount') - g(t1, 'LayoutCount')), recalcs: Math.round(g(t2, 'RecalcStyleCount') - g(t1, 'RecalcStyleCount')) };
      await page.$eval('.composer-input', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); }); return r;
    };
    o.typing = await typeRun();
    if (process.env.PERF_EXPERIMENT) { const st = await page.addStyleTag({ content: '#msg-list { display: none !important; }' }); o.typingNoList = await typeRun(); await st.evaluate((e) => e.remove()); }
    // chuyển qua lại giữa 2 cuộc trò chuyện (lần đầu tải từ mạng, lần sau dùng bộ nhớ)
    const sw = (name) => page.evaluate((n) => new Promise((res) => { const t = performance.now(); const it = [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes(n)); it.click(); const iv = setInterval(() => { const ok = document.querySelector('.thread-title b')?.textContent.includes(n) && document.querySelectorAll('.msg').length >= 40; if (ok || performance.now() - t > 8000) { clearInterval(iv); requestAnimationFrame(() => requestAnimationFrame(() => res(ok ? Math.round(performance.now() - t) : -1))); } }, 4); }), name);
    await page.evaluate(() => { window.__lt.length = 0; });
    const s1 = await sw('Nhóm đo hiệu năng'); await sleep(600); const s2 = await sw('Hiệu Năng An'); await sleep(600); const s3 = await sw('Nhóm đo hiệu năng'); await sleep(600);
    o.switchChat = { firstOpenMs: s1, backMs: s2, cachedMs: s3, longTasks: await page.evaluate(() => window.__lt.length) };
    await sw('Hiệu Năng An'); await sleep(600);
    // 30 tin realtime ập tới khi chat đang mở
    await page.evaluate(() => { window.__lt.length = 0; }); lc = 0; const mA = await client.send('Performance.getMetrics');
    // 30 tin gửi cách nhau 120 ms (không chờ phản hồi lần trước) → đợt tin dồn dập ~3,6 giây
    await Promise.all(Array.from({ length: 30 }, (_, i) => sleep(i * 120).then(() => admin.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'Tin realtime số ' + (i + 1) + ' — ' + words.slice(0, 1 + i % 8).join(' ') }))));
    await page.waitForFunction(() => document.body.innerText.includes('Tin realtime số 30'), { timeout: 30000 }); await sleep(800);
    const mB = await client.send('Performance.getMetrics');
    o.realtime30 = { longTasks: await page.evaluate(() => window.__lt.length), longTaskMsTotal: Math.round(await page.evaluate(() => window.__lt.reduce((a, x) => a + x, 0))), listConversationsCalls: lc, scriptMs: Math.round((g(mB, 'ScriptDuration') - g(mA, 'ScriptDuration')) * 1000), layoutMs: Math.round((g(mB, 'LayoutDuration') - g(mA, 'LayoutDuration')) * 1000), styleMs: Math.round((g(mB, 'RecalcStyleDuration') - g(mA, 'RecalcStyleDuration')) * 1000) };
    res.profiles[name] = o; console.log(name, JSON.stringify(o));
    await ctx.close();
  }
  if (LH) {
    // Lighthouse (Node API) trên app đã đăng nhập, mở thẳng hội thoại 160 tin; mô phỏng mạng/CPU mặc định của Lighthouse
    const lighthouse = (await import(new URL('./perf/node_modules/lighthouse/core/index.js', import.meta.url).href)).default;
    const desktopConfig = (await import(new URL('./perf/node_modules/lighthouse/core/config/desktop-config.js', import.meta.url).href)).default;
    res.lighthouse = {};
    for (const form of ['mobile', 'desktop']) {
      const tab = await (await b.createBrowserContext()).newPage(); await tab.goto(SITE, { waitUntil: 'networkidle0' });
      await tab.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
      try {
        const runs = [];
        for (let n = 0; n < 2; n++) {
          const r = await lighthouse(SITE + '#/c/' + dm, { port: PORT, output: 'json', logLevel: 'error', onlyCategories: ['performance'], disableStorageReset: true }, form === 'desktop' ? desktopConfig : undefined, tab);
          const a = r.lhr.audits; runs.push({ score: Math.round(r.lhr.categories.performance.score * 100), FCPms: Math.round(a['first-contentful-paint'].numericValue), LCPms: Math.round(a['largest-contentful-paint'].numericValue), TBTms: Math.round(a['total-blocking-time'].numericValue), CLS: +a['cumulative-layout-shift'].numericValue.toFixed(3), SpeedIndexMs: Math.round(a['speed-index'].numericValue), TTIms: Math.round(a['interactive'].numericValue), totalKB: Math.round(a['total-byte-weight'].numericValue / 1024), bootupMs: Math.round(a['bootup-time'].numericValue), mainThreadMs: Math.round(a['mainthread-work-breakdown'].numericValue), domSize: a['dom-size'].numericValue });
        }
        res.lighthouse[form] = runs.sort((x, y) => x.score - y.score)[0]; res.lighthouse[form + '_runs'] = runs.map((x) => x.score);
      } catch (e) { res.lighthouse[form] = { error: String(e.message).slice(0, 200) }; }
      console.log('lighthouse', form, JSON.stringify(res.lighthouse[form]), JSON.stringify(res.lighthouse[form + '_runs']));
      await tab.close().catch(() => {});
    }
  }
} catch (e) { console.log('LỖI', e.message); res.error = e.message; }
finally {
  await b.close().catch(() => {});
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 2));
  console.log('đã dọn', Object.keys(users).length, 'tài khoản tạm');
}
