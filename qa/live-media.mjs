/** v0.8.2 trên trang thật: gửi tin lạc quan (hiện ngay), ảnh/tệp NGUYÊN BẢN (băm SHA-256 khớp), ảnh thu nhỏ cho bong bóng, chạm mở bản gốc,
 *  tệp lớn qua TUS chia khúc, chặn >50 MB, mở app nhanh từ danh sách lưu. Dọn sạch sau khi chạy.
 *  PICHAT_ENV=... node qa/live-media.mjs [URL] */
import fs from 'node:fs';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const SHOTS = '/workspace/pichat/qa-shots/';
const PHOTO = '/tmp/perf-photo.jpg';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, clients = {}, sessions = {}, convs = []; let pass = 0, fail = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function step(name, fn) { try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✖', name, '—', e.message.split('\n')[0]); } }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 240000, args: ['--no-sandbox'] });
async function open(k, vp) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp);
  const cdp = await p.createCDPSession(); p.__cdp = cdp;
  await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.evaluate((key, v) => localStorage.setItem(key, v), `sb-${ref}-auth-token`, JSON.stringify(sessions[k]));
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.conv-item', { timeout: 30000 }); return p;
}
const openChat = async (p, name) => { await p.evaluate((n) => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes(n)).click(), name); await p.waitForSelector('.composer-input'); await sleep(600); };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
let A, B, path1, photoBuf = fs.readFileSync(PHOTO);
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-media-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Ảnh Gốc An' : 'Ảnh Gốc Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  await clients.b.rpc('mark_conversation', { conv: dm, seen: true });
  A = await open('a', MOBILE); B = await open('b', { width: 1280, height: 800 });
  await openChat(A, 'Ảnh Gốc Bình'); await openChat(B, 'Ảnh Gốc An');

  await step('gửi tin lạc quan: hiện ngay (<150 ms) dù mạng trễ 400 ms, sau đó thành tin thật', async () => {
    await A.__cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: -1, uploadThroughput: -1 });
    await A.click('textarea.composer-input'); await A.keyboard.type('xin chào đo tốc độ');
    const r = await A.evaluate(() => new Promise((res) => {
      const t0 = performance.now(); document.querySelector('.send-btn').click(); let vis = 0, pend = false;
      const iv = setInterval(() => {
        const row = [...document.querySelectorAll('.msg.mine')].find((x) => x.textContent.includes('xin chào đo tốc độ'));
        if (row && !vis) { vis = performance.now() - t0; pend = row.classList.contains('pending'); }
        if (row && !row.classList.contains('pending') && !row.dataset.id.startsWith('local-')) { clearInterval(iv); res({ vis: Math.round(vis), pend, conf: Math.round(performance.now() - t0) }); }
        if (performance.now() - t0 > 20000) { clearInterval(iv); res({ vis: Math.round(vis), pend, conf: -1 }); }
      }, 4);
    }));
    await A.__cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    console.log('   hiện sau', r.vis, 'ms (mờ=' + r.pend + '), xác nhận sau', r.conf, 'ms');
    assert(r.vis >= 0 && r.vis < 150 && r.pend, 'tin không hiện ngay'); assert(r.conf > 400, 'không xác nhận từ máy chủ');
    await B.waitForFunction(() => [...document.querySelectorAll('.msg.theirs')].some((x) => x.textContent.includes('xin chào đo tốc độ')), { timeout: 15000 });
    const n = await A.evaluate(() => [...document.querySelectorAll('.msg.mine')].filter((x) => x.textContent.includes('xin chào đo tốc độ')).length); assert(n === 1, 'tin bị lặp ' + n);
  });

  await step('gửi ảnh: xem trước tức thì + thanh tiến độ; tải lên NGUYÊN BẢN (không nén)', async () => {
    await A.__cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 50, downloadThroughput: -1, uploadThroughput: (1500 * 1024) / 8 });
    const input = await A.$('#pick-image');
    const p = A.evaluate(() => new Promise((res) => {
      const t0 = performance.now(); let first = 0; const seen = new Set();
      const iv = setInterval(() => {
        const row = [...document.querySelectorAll('.msg.mine[data-type=image]')].pop(); const img = row?.querySelector('img.img');
        if (row?.classList.contains('pending')) { if (!first && img && img.complete && img.naturalWidth) first = performance.now() - t0; const w = parseInt(row.querySelector('.up-bar i')?.style.width || '0'); seen.add(w); }
        if (row && !row.classList.contains('pending') && !row.dataset.id.startsWith('local-')) { clearInterval(iv); res({ first: Math.round(first), prog: [...seen].sort((a, b) => a - b), done: Math.round(performance.now() - t0) }); }
        if (performance.now() - t0 > 120000) { clearInterval(iv); res({ first: Math.round(first), prog: [...seen], done: -1 }); }
      }, 10);
    }));
    await input.uploadFile(PHOTO); await sleep(900); await A.screenshot({ path: SHOTS + 'live-media-dang-gui.jpg', type: 'jpeg', quality: 70 });
    const r = await p; await A.__cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    console.log('   xem trước sau', r.first, 'ms; tiến độ thấy được:', r.prog.join(','), '; xong sau', r.done, 'ms');
    assert(r.first > 0 && r.first < 800, 'xem trước chậm/không có'); assert(r.prog.some((x) => x > 0 && x < 100), 'không thấy tiến độ giữa chừng'); assert(r.done > 0, 'gửi không xong');
    const m = (await admin.from('messages').select('attachment').eq('conversation_id', dm).eq('type', 'image').single()).data.attachment; path1 = m.path;
    assert(m.size === photoBuf.length, `kích thước lưu ${m.size} ≠ gốc ${photoBuf.length}`); assert(m.name === 'perf-photo.jpg', 'tên bị đổi: ' + m.name); assert(m.mime === 'image/jpeg', 'loại bị đổi ' + m.mime);
    assert(m.thumb === true && m.width === 4032 && m.height === 3024, 'thiếu thumb/kích thước: ' + JSON.stringify(m));
    const orig = Buffer.from(await (await admin.storage.from('chat').download(path1)).data.arrayBuffer()); assert(sha(orig) === sha(photoBuf), 'SHA-256 bản gốc không khớp');
    const th = Buffer.from(await (await admin.storage.from('chat').download(path1 + '.t.webp')).data.arrayBuffer()); console.log('   gốc', Math.round(orig.length / 1024), 'KB (SHA khớp), thumb', Math.round(th.length / 1024), 'KB');
    assert(th.length < 200 * 1024 && th.subarray(8, 12).toString() === 'WEBP', 'thumb không hợp lệ');
  });

  await step('người nhận: bong bóng chỉ tải thumb ≤640px; chạm → mở bản gốc 4032×3024; có aspect-ratio cố định', async () => {
    await B.waitForSelector('.msg.theirs[data-type=image] img.img', { timeout: 30000 });
    await B.waitForFunction(() => { const i = document.querySelector('.msg.theirs[data-type=image] img.img'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 30000 });
    const i = await B.evaluate(() => { const i = document.querySelector('.msg.theirs[data-type=image] img.img'); return { src: /\.t\.webp/.test(i.currentSrc), w: i.naturalWidth, h: i.naturalHeight, ar: i.style.aspectRatio, dec: i.decoding, lazy: i.loading }; });
    console.log('   ', JSON.stringify(i)); assert(i.src && i.w <= 640 && i.w >= 400, 'không dùng thumb'); assert(i.dec === 'async' && i.lazy === 'lazy' && i.ar, 'thiếu lazy/async/aspect-ratio');
    await B.screenshot({ path: SHOTS + 'live-media-nguoi-nhan.jpg', type: 'jpeg', quality: 70 });
    await B.evaluate(() => document.querySelector('.msg.theirs[data-type=image] img.img').click());
    await B.waitForSelector('.lightbox img'); await B.waitForFunction(() => { const i = document.querySelector('.lightbox img'); return i && !/\.t\.webp/.test(i.currentSrc) && i.naturalWidth === 4032; }, { timeout: 40000 });
    await B.screenshot({ path: SHOTS + 'live-media-ban-goc.jpg', type: 'jpeg', quality: 70 }); await B.evaluate(() => document.querySelector('.lightbox .lb-x').click());
  });

  await step('tệp lớn 14 MB (video giả) qua TUS chia khúc: nguyên bản, SHA khớp', async () => {
    const big = crypto.randomBytes(14 * 1024 * 1024); fs.writeFileSync('/tmp/video-thu.mp4', big);
    const before = await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', dm).eq('type', 'file');
    const input = await A.$('#pick-file'); await input.uploadFile('/tmp/video-thu.mp4');
    // v0.8.3: tệp .mp4 hiện thành bong bóng video (không ghi tên tệp) → nhận diện theo data-type=file đã gửi xong
    await A.waitForFunction(() => [...document.querySelectorAll('.msg.mine[data-type=file]')].some((x) => !x.classList.contains('pending') && !x.dataset.id.startsWith('local-')), { timeout: 120000 }).catch(async (e) => { console.log('   DEBUG', JSON.stringify(await A.evaluate(() => [...document.querySelectorAll('.msg.mine')].map((x) => x.dataset.type + ':' + x.className + ':' + x.textContent.slice(0, 40)).slice(-4))), JSON.stringify(await A.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent)))); throw e; });
    const m = (await admin.from('messages').select('attachment').eq('conversation_id', dm).eq('type', 'file').single()).data.attachment;
    assert(m.size === big.length && m.name === 'video-thu.mp4', 'sai kích thước/tên');
    const got = Buffer.from(await (await admin.storage.from('chat').download(m.path)).data.arrayBuffer()); assert(sha(got) === sha(big), 'SHA-256 tệp lớn không khớp'); fs.unlinkSync('/tmp/video-thu.mp4');
  });

  await step('tệp > 50 MB bị từ chối rõ ràng (không nén ngầm)', async () => {
    const fd = fs.openSync('/tmp/qua-lon.bin', 'w'); fs.ftruncateSync(fd, 51 * 1048576); fs.closeSync(fd);
    const input = await A.$('#pick-file'); await input.uploadFile('/tmp/qua-lon.bin');
    await A.waitForFunction(() => /tối đa 50 MB/.test(document.body.textContent), { timeout: 8000 }); fs.unlinkSync('/tmp/qua-lon.bin');
    const n = (await admin.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', dm).eq('type', 'file')).count; assert(n === 1, 'tệp quá lớn vẫn lên');
  });

  await step('mở lại app: danh sách hội thoại hiện ngay từ bộ nhớ lưu dù máy chủ trả lời chậm 4 giây', async () => {
    await sleep(2000);
    const ok = await B.evaluate(() => !!localStorage.getItem('pichat-boot-v1')); assert(ok, 'chưa có danh sách lưu');
    const C = await B.browserContext().newPage(); await C.close();
    await B.setRequestInterception(true);
    B.on('request', (rq) => { if (/rest\/v1\/rpc\/list_conversations/.test(rq.url())) setTimeout(() => rq.continue().catch(() => {}), 4000); else rq.continue().catch(() => {}); });
    const t0 = Date.now(); await B.reload({ waitUntil: 'domcontentloaded' }); await B.waitForSelector('.conv-item', { timeout: 20000 }); const ms = Date.now() - t0;
    console.log('   danh sách hiện sau', ms, 'ms'); assert(ms < 2500, 'vẫn chờ máy chủ: ' + ms);
    await B.screenshot({ path: SHOTS + 'live-media-mo-nhanh.jpg', type: 'jpeg', quality: 70 });
  });
} catch (e) { fail++; console.log('✖ LỖI chung —', e.stack); }
finally {
  await b.close().catch(() => {});
  try {
    const { data: ms } = await admin.from('messages').select('attachment').in('conversation_id', convs).not('attachment', 'is', null);
    const paths = (ms || []).map((m) => m.attachment?.path).filter(Boolean); if (paths.length) await admin.storage.from('chat').remove([...paths, ...paths.map((p) => p + '.t.webp')]);
  } catch {}
  for (const c of convs) await admin.from('conversations').delete().eq('id', c);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  console.log(`\n${pass} đạt / ${fail} lỗi — đã dọn ${Object.keys(users).length} tài khoản tạm`);
  process.exit(fail ? 1 : 0);
}
