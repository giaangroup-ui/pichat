/** Đo 3 việc chủ app thấy giật: (1) gửi tin nhắn, (2) gửi ảnh, (3) mở app lần đầu / mở lại trên điện thoại (CPU 4x, mạng 4G chậm).
 *  Dùng: PICHAT_ENV=... node qa/perf-send.mjs URL [--photo file.jpg] [--out file.json] */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const args = process.argv.slice(2);
const SITES = args.filter((a) => a.startsWith('http'));
const PHOTO = args.includes('--photo') ? args[args.indexOf('--photo') + 1] : '/tmp/perf-photo.jpg';
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, sessions = {}, convs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const NET = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }; // "Slow 4G"
const res = { at: new Date().toISOString(), net: 'Slow 4G (150 ms, 1,6 Mb/s xuống, 750 Kb/s lên)', cpu: '4x chậm', photoKB: Math.round(fs.statSync(PHOTO).size / 1024), sites: {} };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 180000, userDataDir: '/tmp/pichat-perf2-' + tag, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
async function mk(site, { throttle = false, cold = false } = {}) {
  const ctx = await b.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport(PHONE);
  const cdp = await page.createCDPSession(); await cdp.send('Network.enable');
  await page.evaluateOnNewDocument(() => {
    window.__lt = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true }); } catch {}
    window.__fcp = 0; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.name === 'first-contentful-paint') window.__fcp = e.startTime; })).observe({ type: 'paint', buffered: true }); } catch {}
    const poll = () => { if (!window.__tList && document.querySelector('.conv-item')) window.__tList = performance.now(); if (!window.__tList) requestAnimationFrame(poll); };
    requestAnimationFrame(poll);
  });
  await page.goto(site, { waitUntil: 'networkidle0' });
  await page.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(sessions.b));
  if (cold) { await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); await cdp.send('Network.setBypassServiceWorker', { bypass: true }); await page.evaluate(() => localStorage.removeItem('pichat-boot-v1')); }
  return { ctx, page, cdp };
}
async function startMetric(page, cdp, withThrottle) {
  if (withThrottle) { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await cdp.send('Network.emulateNetworkConditions', NET); }
  const t0 = Date.now(); await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.conv-item', { timeout: 90000 });
  const m = await page.evaluate(() => ({ list: Math.round(window.__tList || performance.now()), fcp: Math.round(window.__fcp || 0), long: window.__lt.length, longMs: Math.round(window.__lt.reduce((a, x) => a + x, 0)) }));
  return { ...m, wall: Date.now() - t0 };
}
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-perf2-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Hiệu Năng An' : 'Hiệu Năng Bình' } }); if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; sessions[k] = s.data.session;
  }
  const ca = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }); await ca.auth.setSession(sessions.a);
  const cb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }); await cb.auth.setSession(sessions.b);
  const r = await ca.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await cb.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await ca.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  const rows = Array.from({ length: 80 }, (_, i) => ({ conversation_id: dm, sender_id: i % 3 ? users.a : users.b, type: 'text', body: 'Tin số ' + i + ' dự án nhà phố bản vẽ mặt bằng', created_at: new Date(Date.now() - (80 - i) * 60e3).toISOString() }));
  { const e = await admin.from('messages').insert(rows); if (e.error) throw e.error; }
  await cb.rpc('mark_conversation', { conv: dm, seen: true });
  // thêm 12 nhóm để danh sách hội thoại có độ dài thật
  for (let i = 0; i < 12; i++) { const g = (await ca.rpc('create_group', { p_title: 'Nhóm thử ' + (i + 1), member_ids: [users.b] })).data; convs.push(g); await admin.from('messages').insert({ conversation_id: g, sender_id: users.a, type: 'text', body: 'Chào cả nhóm ' + i }); }

  for (const site of SITES) {
    const o = res.sites[site] = {};
    // (3) mở app trên điện thoại: lần đầu (không cache) và mở lại (đã có cache + danh sách lưu)
    const cold = [], warm = [];
    for (let i = 0; i < 3; i++) {
      let t = await mk(site, { cold: true }); cold.push(await startMetric(t.page, t.cdp, true)); await t.ctx.close();
      t = await mk(site); await t.page.reload({ waitUntil: 'networkidle0' }); await t.page.waitForSelector('.conv-item'); await sleep(3500); // nạp cache SW + danh sách lưu
      warm.push(await startMetric(t.page, t.cdp, true)); await t.ctx.close();
    }
    const sum = (a) => ({ listMs: med(a.map((x) => x.list)), fcpMs: med(a.map((x) => x.fcp)), longTasks: med(a.map((x) => x.long)), longMs: med(a.map((x) => x.longMs)), runs: a.map((x) => x.list) });
    o.coldStart = sum(cold); o.reopen = sum(warm);
    // (1)(2) gửi tin / gửi ảnh
    const t = await mk(site); await t.page.reload({ waitUntil: 'networkidle0' }); await t.page.waitForSelector('.conv-item');
    await t.page.waitForFunction(() => [...document.querySelectorAll('.conv-item')].some((x) => x.textContent.includes('Tin số')), { timeout: 20000 }).catch(async () => { console.log('DEBUG2', JSON.stringify(await t.page.evaluate(() => [...document.querySelectorAll('.conv-item')].map((x) => x.textContent.slice(0, 50)).slice(-3)))); });
    await t.page.evaluate(() => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes('Tin số')).click());
    await t.page.waitForFunction(() => document.querySelectorAll('.msg').length >= 40, { timeout: 30000 }).catch(async (e) => { console.log('DEBUG', JSON.stringify(await t.page.evaluate(() => ({ msgs: document.querySelectorAll('.msg').length, items: [...document.querySelectorAll('.conv-item')].map((x) => x.textContent.slice(0, 40)), hash: location.hash, title: document.querySelector('.thread-title')?.textContent }))), 'preview'); throw e; }); await sleep(800);
    await t.cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await t.cdp.send('Network.emulateNetworkConditions', NET);
    const show = [], conf = [], key = [];
    for (let i = 0; i < 5; i++) {
      const text = `đo gửi ${tag} ${i}`;
      await t.page.click('textarea.composer-input'); await t.page.keyboard.type(text, { delay: 0 });
      const r = await t.page.evaluate((text) => new Promise((res) => {
        const t0 = performance.now(); let tRow = 0; document.querySelector('.send-btn').click();
        const iv = setInterval(() => {
          const row = [...document.querySelectorAll('.msg.mine')].find((x) => x.textContent.includes(text));
          if (row && !tRow) tRow = performance.now() - t0;
          if (row && !row.classList.contains('pending')) { clearInterval(iv); res({ tRow: Math.round(tRow), tConf: Math.round(performance.now() - t0) }); }
          if (performance.now() - t0 > 30000) { clearInterval(iv); res({ tRow: Math.round(tRow), tConf: -1 }); }
        }, 8);
      }), text);
      show.push(r.tRow); conf.push(r.tConf); await sleep(400);
    }
    o.sendText = { rowVisibleMs: med(show), confirmedMs: med(conf), rowVisibleRuns: show, confirmedRuns: conf };
    const photo = []; const input = await t.page.$('#pick-image');
    for (let i = 0; i < 2; i++) {
      await t.page.evaluate(() => { window.__lt.length = 0; });
      const before = await t.page.evaluate(() => document.querySelectorAll('.msg.mine[data-type=image]').length);
      const p = t.page.evaluate((before) => new Promise((res) => {
        const t0 = performance.now(); let tHold = 0, tPrev = 0;
        const iv = setInterval(() => {
          const el = performance.now() - t0;
          if (!tHold && document.querySelector('.uploading, .msg.pending')) tHold = el;
          const rows = document.querySelectorAll('.msg.mine[data-type=image]');
          const last = rows[rows.length - 1]; const img = last?.querySelector('img.img');
          if (!tPrev && rows.length > before && img && img.complete && img.naturalWidth > 0) tPrev = el;
          if (rows.length > before && !last.classList.contains('pending') && img && img.complete && img.naturalWidth > 0) { clearInterval(iv); res({ hold: Math.round(tHold), preview: Math.round(tPrev), done: Math.round(el) }); }
          if (el > 120000) { clearInterval(iv); res({ hold: Math.round(tHold), preview: Math.round(tPrev), done: -1 }); }
        }, 10);
      }), before);
      await input.uploadFile(PHOTO); const r = await p;
      const lt = await t.page.evaluate(() => ({ n: window.__lt.length, total: Math.round(window.__lt.reduce((a, x) => a + x, 0)), max: Math.round(Math.max(0, ...window.__lt)) }));
      const bubble = await t.page.evaluate(async () => { const im = [...document.querySelectorAll('.msg.mine[data-type=image] img.img')].pop(); if (!im?.currentSrc || im.currentSrc.startsWith('blob:')) return { kb: -1, src: im?.currentSrc?.slice(0, 5) }; try { const r = await fetch(im.currentSrc, { method: 'HEAD' }); return { kb: Math.round(Number(r.headers.get('content-length') || 0) / 1024), src: /\.t\.webp/.test(im.currentSrc) ? 'thumb' : 'original' }; } catch { return { kb: -1 }; } });
      photo.push({ ...r, bubbleKB: bubble.kb, bubbleSrc: bubble.src, longTasks: lt.n, longMsTotal: lt.total, longMsMax: lt.max }); await sleep(1500);
    }
    const sizes = (await admin.from('messages').select('attachment').eq('conversation_id', dm).eq('type', 'image').order('created_at', { ascending: false }).limit(2)).data || [];
    o.sendImage = { runs: photo, uploadedKB: sizes.map((s) => Math.round((s.attachment?.size || 0) / 1024)), dims: sizes.map((s) => `${s.attachment?.width}x${s.attachment?.height}`) };
    await t.ctx.close();
    console.log(site, JSON.stringify(o));
  }
} catch (e) { console.log('LỖI', e.stack); res.error = e.message; }
finally {
  await b.close().catch(() => {});
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 2));
  console.log('đã dọn', Object.keys(users).length, 'tài khoản tạm');
}
