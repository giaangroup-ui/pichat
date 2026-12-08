/** v0.8.3 trên trang thật: video phát ngay trong khung chat: gửi tin lạc quan (hiện ngay), ảnh/tệp NGUYÊN BẢN (băm SHA-256 khớp), ảnh thu nhỏ cho bong bóng, chạm mở bản gốc,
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

const VID = '/tmp/vid/clip.mp4'; const vidBuf = fs.readFileSync(VID);
let A, B, path1;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-video-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Video An' : 'Video Bình' } });
    if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; clients[k] = c; sessions[k] = s.data.session;
  }
  const r = await clients.a.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error;
  await clients.b.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  const dm = (await clients.a.rpc('get_or_create_direct', { other: users.b })).data; convs.push(dm);
  A = await open('a', { width: 1280, height: 800 }); B = await open('b', MOBILE);
  await openChat(A, 'Video Bình'); await openChat(B, 'Video An');

  await step('gửi video: xem trước tức thì + tiến độ; tệp gốc nguyên bản (SHA-256 khớp); có ảnh bìa WebP', async () => {
    const input = await A.$('#pick-file');
    const p = A.evaluate(() => new Promise((res) => {
      const t0 = performance.now(); let first = 0;
      const iv = setInterval(() => {
        const b = document.querySelector('.msg.mine .vid'); if (b && !first) first = performance.now() - t0;
        if (b && !b.classList.contains('pending') && !b.closest('.msg').dataset.id.startsWith('local-')) { clearInterval(iv); res({ first: Math.round(first), done: Math.round(performance.now() - t0) }); }
        if (performance.now() - t0 > 90000) { clearInterval(iv); res({ first: Math.round(first), done: -1 }); }
      }, 10);
    }));
    await input.uploadFile(VID); await sleep(120);
    const r = await p; console.log('   bong bóng video hiện sau', r.first, 'ms; xong sau', r.done, 'ms');
    assert(r.first > 0 && r.first < 1000, 'không hiện xem trước'); assert(r.done > 0, 'gửi không xong');
    const m = (await admin.from('messages').select('attachment,type').eq('conversation_id', dm).eq('type', 'file').single()).data; path1 = m.attachment.path;
    assert(m.attachment.size === vidBuf.length, 'kích thước đổi'); assert(m.attachment.thumb === true, 'thiếu ảnh bìa: ' + JSON.stringify(m.attachment));
    console.log('   attachment:', JSON.stringify({ w: m.attachment.width, h: m.attachment.height, duration: m.attachment.duration, mime: m.attachment.mime }));
    const orig = Buffer.from(await (await admin.storage.from('chat').download(path1)).data.arrayBuffer()); assert(sha(orig) === sha(vidBuf), 'SHA-256 gốc không khớp');
    const th = Buffer.from(await (await admin.storage.from('chat').download(path1 + '.t.webp')).data.arrayBuffer());
    console.log('   gốc', orig.length, 'B (SHA khớp), ảnh bìa', Math.round(th.length / 1024), 'KB', th.subarray(8, 12).toString());
    assert(th.subarray(8, 12).toString() === 'WEBP' && th.length < 150 * 1024, 'ảnh bìa không hợp lệ');
    assert(m.attachment.width === 640 && m.attachment.height === 360 && Math.abs(m.attachment.duration - 6) < 0.5, 'thiếu kích thước/thời lượng');
  });

  await step('người gửi: bong bóng có ảnh bìa, ▶, thời lượng + dung lượng, nút tải về; chưa tải video', async () => {
    await A.waitForSelector('.msg.mine .vid img.vid-poster');
    await A.waitForFunction(() => { const i = document.querySelector('.msg.mine .vid img.vid-poster'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 20000 });
    const x = await A.evaluate(() => { const b = document.querySelector('.msg.mine .vid'); return { info: b.querySelector('.vid-info').textContent, play: !!b.querySelector('.vid-play'), dl: !!b.closest('.vid-wrap')?.querySelector('.vid-dl'), video: !!b.querySelector('video') }; });
    console.log('   ', JSON.stringify(x)); assert(x.play && x.dl && /0?6s|00:06/.test(x.info) && /KB|MB/.test(x.info) && !x.video, 'thiếu thành phần bong bóng');
    await A.screenshot({ path: SHOTS + 'live-video-poster-desktop.jpg', type: 'jpeg', quality: 72 });
  });

  await step('người nhận (điện thoại): thấy ảnh bìa; chạm ▶ → phát ngay trong bong bóng (native controls, playsinline); không tràn ngang', async () => {
    await B.waitForSelector('.msg.theirs .vid img.vid-poster', { timeout: 30000 });
    await B.waitForFunction(() => { const i = document.querySelector('.msg.theirs .vid img.vid-poster'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 30000 });
    await B.screenshot({ path: SHOTS + 'live-video-poster-mobile.jpg', type: 'jpeg', quality: 72 });
    await B.evaluate(() => document.querySelector('.msg.theirs .vid .vid-play').click());
    await B.waitForFunction(() => { const v = document.querySelector('.vid video.vid-el'); return v && v.readyState >= 2 && v.currentTime > 0.2 && !v.paused; }, { timeout: 30000 });
    const x = await B.evaluate(() => { const v = document.querySelector('.vid video.vid-el'); return { controls: v.controls, playsinline: v.hasAttribute('playsinline'), preload: v.preload, t: Math.round(v.currentTime * 10) / 10, fs: (() => { const e = document.querySelector('.vid-wrap .vid-fs'); return e ? getComputedStyle(e).display : 'none'; })() }; });
    await B.screenshot({ path: SHOTS + 'live-video-dang-phat-mobile.jpg', type: 'jpeg', quality: 72 });
    console.log('   ', JSON.stringify(x)); assert(x.controls && x.playsinline && x.preload === 'metadata', 'thiếu controls/playsinline/preload');
    await B.screenshot({ path: SHOTS + 'live-video-dang-phat-mobile.jpg', type: 'jpeg', quality: 72 });
    const w = await B.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, body: document.body.scrollWidth }));
    assert(w.sw === w.cw, 'tràn ngang ' + JSON.stringify(w));
  });

  await step('danh sách hội thoại hiện "[Video] 0:06" thay cho "[File] clip.mp4"', async () => {
    const txt = await B.evaluate(() => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes('Video An'))?.textContent || '');
    const txtA = await A.evaluate(() => [...document.querySelectorAll('.conv-item')].find((x) => x.textContent.includes('Video Bình'))?.textContent || '');
    console.log('   B:', txt.slice(0, 80), '| A:', txtA.slice(0, 80));
    assert(/\[Video\] 0:06/.test(txt) && !/\[File\]/.test(txt), 'B sai: ' + txt.slice(0, 80));
    await A.screenshot({ path: SHOTS + 'live-video-danh-sach-desktop.jpg', type: 'jpeg', quality: 72 });
  });

  await step('chỉ 1 video phát cùng lúc; cuộn khuất thì tạm dừng', async () => {
    const input = await A.$('#pick-file'); await input.uploadFile(VID);
    await B.waitForFunction(() => document.querySelectorAll('.msg.theirs .vid').length >= 2, { timeout: 60000 });
    { const rows = Array.from({ length: 25 }, (_, i) => ({ conversation_id: dm, sender_id: users.a, type: 'text', body: 'Tin đệm ' + i })); const e = await admin.from('messages').insert(rows); if (e.error) throw e.error; }
    await B.waitForFunction(() => document.querySelectorAll('.msg').length >= 25, { timeout: 30000 }); await sleep(800);
    // người nhận: phát video 2 rồi video 1
    await B.waitForFunction(() => document.querySelectorAll('.msg.theirs .vid').length >= 2, { timeout: 30000 });
    const res = await B.evaluate(async () => {
      const boxes = [...document.querySelectorAll('.vid')]; const cur = () => [...document.querySelectorAll('.vid')]; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const st = () => [...document.querySelectorAll('.vid')].map((b) => { const v = b.querySelector('video.vid-el'); return v ? (v.paused ? 'paused' : 'playing') + '@' + v.currentTime.toFixed(1) : 'poster'; });
      const dbg = cur().map((b) => ({ play: !!b.querySelector('.vid-play'), pending: b.classList.contains('pending'), cls: b.className, msgPending: b.closest('.msg')?.classList.contains('pending') }));
      cur()[0].querySelector('.vid-play')?.click(); await wait(300); const mid = { playing: cur()[0].classList.contains('playing'), vids: document.querySelectorAll('video.vid-el').length }; await wait(1200); const s1 = st();
      cur()[1].querySelector('.vid-play')?.click(); await wait(300); const mid2 = { cls: cur()[1].className, vids: document.querySelectorAll('video.vid-el').length, connected: cur()[1].isConnected }; await wait(2200); const s2 = st();
      // cuộn khuất: đẩy danh sách lên đầu (video ở cuối)
      const list = document.querySelector('.msg-list'); const sc = { top: list.scrollTop, sh: list.scrollHeight, ch: list.clientHeight, attached: list.isConnected }; list.scrollTop = 0; await wait(150); const sc2 = list.scrollTop; list.scrollTop = list.scrollHeight; await wait(150); const sc3 = list.scrollTop; await wait(1200); const s3 = st();
      list.scrollTop = list.scrollHeight; await wait(300);
      const vs = [...document.querySelectorAll('video.vid-el')]; return { sc, sc2, sc3, dbg, mid, mid2, n: vs.length, playing: vs.filter((v) => !v.paused).length, s1, s2, afterScrollAway: s3, boxes: boxes.length };
    });
    console.log('   ', JSON.stringify(res)); const playingIn = (a) => a.filter((x) => x.startsWith('playing')).length;
    assert(res.n === 2 && playingIn(res.s2) === 1, 'phát nhiều video cùng lúc: ' + JSON.stringify(res.s2));
    assert(playingIn(res.afterScrollAway) === 0, 'cuộn khuất không tạm dừng: ' + JSON.stringify(res.afterScrollAway));
  });

  await step('tin video cũ (không ảnh bìa): hiện khung hình metadata hoặc nền + ▶, vẫn phát và tải về được', async () => {
    const p = `${path1.replace(/[^/]+$/, '')}old-${tag}.mp4`;
    await admin.storage.from('chat').upload(p, vidBuf, { contentType: 'video/mp4' });
    const e = await admin.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'file', attachment: { path: p, name: 'video-cu.mp4', size: vidBuf.length, mime: 'video/mp4' } }); if (e.error) throw e.error;
    await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.conv-item'); await openChat(B, 'Video An');
    await B.waitForFunction(() => document.querySelectorAll('.msg.theirs .vid').length >= 3, { timeout: 30000 });
    const x = await B.evaluate(async () => { const b = [...document.querySelectorAll('.msg.theirs .vid')].pop(); await new Promise((r) => setTimeout(r, 1500)); const v = b.querySelector('video.vid-meta'); return { meta: !!v, ready: v ? v.readyState : 0, w: v?.videoWidth, play: !!b.querySelector('.vid-play'), dl: !!b.closest('.vid-wrap')?.querySelector('.vid-dl'), noPoster: b.classList.contains('no-poster') }; });
    console.log('   ', JSON.stringify(x)); assert(x.play && x.dl && (x.meta || x.noPoster), 'tin cũ không hiện đúng');
    await B.screenshot({ path: SHOTS + 'live-video-tin-cu.jpg', type: 'jpeg', quality: 72 });
  });

  await step('định dạng không phát được (HEVC .mov giả lập): hiện nút tải về thay thế', async () => {
    const fake = Buffer.from('not a real video ' + tag); const p = `${path1.replace(/[^/]+$/, '')}hevc-${tag}.mov`;
    await admin.storage.from('chat').upload(p, fake, { contentType: 'video/quicktime' });
    const e = await admin.from('messages').insert({ conversation_id: dm, sender_id: users.a, type: 'file', attachment: { path: p, name: 'iphone-hevc.mov', size: fake.length, mime: 'video/quicktime' } }); if (e.error) throw e.error;
    await B.reload({ waitUntil: 'networkidle0' }); await B.waitForSelector('.conv-item'); await openChat(B, 'Video An');
    await B.waitForFunction(() => [...document.querySelectorAll('.vid')].some((b) => b.querySelector('.vid-info') && /iphone/.test(b.textContent) || b.classList.contains('no-poster')), { timeout: 30000 });
    const x = await B.evaluate(async () => {
      const b = [...document.querySelectorAll('.vid')].pop(); b.querySelector('.vid-play')?.click();
      await new Promise((r) => setTimeout(r, 6000)); const fb = b.querySelector('.vid-fallback');
      return { fallback: fb && !fb.hidden, text: fb?.textContent.slice(0, 60), noPoster: b.classList.contains('no-poster') };
    });
    console.log('   ', JSON.stringify(x)); assert(x.fallback, 'không hiện phương án tải về');
    await B.screenshot({ path: SHOTS + 'live-video-khong-phat-duoc.jpg', type: 'jpeg', quality: 72 });
  });

  await step('nút tải về / toàn màn hình nằm dưới bong bóng, không che thanh điều khiển khi đang phát', async () => {
    const x = await B.evaluate(() => {
      const box = [...document.querySelectorAll('.vid.playing')].pop(); if (!box) return { none: true };
      const wrap = box.closest('.vid-wrap'); const acts = wrap?.querySelector('.vid-acts');
      const br = box.getBoundingClientRect(); const inside = [...box.querySelectorAll('.vid-dl, .vid-fs')].length;
      const ar = acts?.getBoundingClientRect();
      const vis = (sel) => { const e = acts?.querySelector(sel); return e ? getComputedStyle(e).display !== 'none' : false; };
      return { inside, below: ar ? ar.top >= br.bottom - 1 : false, dl: vis('.vid-dl'), fs: vis('.vid-fs') };
    });
    console.log('   ', JSON.stringify(x)); assert(!x.none && x.inside === 0 && x.below && x.dl && x.fs, 'nút vẫn nằm trong bong bóng hoặc thiếu');
  });

  await step('video > 50 MB bị từ chối rõ ràng', async () => {
    const fd = fs.openSync('/tmp/vid/qua-lon.mp4', 'w'); fs.ftruncateSync(fd, 51 * 1048576); fs.closeSync(fd);
    const input = await A.$('#pick-file'); await input.uploadFile('/tmp/vid/qua-lon.mp4');
    await A.waitForFunction(() => /tối đa 50 MB/.test(document.body.textContent), { timeout: 8000 }); fs.unlinkSync('/tmp/vid/qua-lon.mp4');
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
