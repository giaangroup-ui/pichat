/** Kiểm tra khung chat trên điện thoại (giống Zalo: vừa khít màn hình, không trượt ngang). Dùng chung cho qa/live-phones.mjs và qa/live-effects.mjs. */
import fs from 'node:fs';
export const DEVICES = [
  { name: 'iPhone-SE-375', w: 375, h: 667, dpr: 2 }, { name: 'iPhone-14-390', w: 390, h: 844, dpr: 3 }, { name: 'iPhone-15-393', w: 393, h: 852, dpr: 3 },
  { name: 'iPhone-ProMax-430', w: 430, h: 932, dpr: 3 }, { name: 'Android-nho-360', w: 360, h: 640, dpr: 2 }, { name: 'Galaxy-S-412', w: 412, h: 915, dpr: 2.6 },
  { name: 'Galaxy-ngang-844', w: 844, h: 390, dpr: 3, land: true }, { name: 'iPhone-SE-ngang-667', w: 667, h: 375, dpr: 2, land: true },
];
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const LONG = 'A'.repeat(180), URL = 'https://example.com/' + 'duong-dan-rat-dai-khong-co-khoang-trang/'.repeat(4) + '?q=' + 'x'.repeat(60);
/** Dữ liệu "khó": chuỗi dài không ngắt, link dài, ảnh rất rộng, tệp tên dài, trích dẫn dài, danh thiếp, bình chọn */
export async function seedPhoneData(admin, { conv, a, b, wideImagePath }) {
  const t0 = Date.now() - 3600e3; let i = 0;
  const mk = (sender, type, body, extra = {}) => ({ conversation_id: conv, sender_id: sender, type, body, created_at: new Date(t0 + i++ * 60e3).toISOString(), ...extra });
  const rows = [
    mk(a, 'text', 'Chào em, anh gửi vài thứ dài để thử khung chat'), mk(b, 'text', LONG), mk(a, 'text', LONG + ' ' + LONG), mk(b, 'text', URL), mk(a, 'text', 'Link: ' + URL + ' và chữ tiếp theo'),
    mk(b, 'text', '😀'.repeat(60)), mk(a, 'text', '`' + 'code'.repeat(40) + '`'), mk(b, 'text', 'Văn bản bình thường ' + 'dự án nhà phố Quận 7 bản vẽ mặt bằng '.repeat(6)),
    mk(a, 'file', null, { attachment: { path: `conv/${conv}/${a}/file.xlsx`, name: 'bang-khoi-luong-cong-trinh-nha-pho-quan-7-phien-ban-cuoi-cung-da-duyet-v12.xlsx', size: 123456, mime: 'application/vnd.ms-excel' } }),
    mk(b, 'text', 'Trả lời tin dài', { reply_to: null }), mk(a, 'text', '@Âm ' + LONG),
    mk(a, 'text', '[Danh thiếp] ' + 'Nguyễn Văn Tên Rất Dài '.repeat(3) + ' (@' + 'username'.repeat(6) + ')'),
  ];
  if (wideImagePath) rows.splice(5, 0, mk(b, 'image', null, { attachment: { path: wideImagePath, name: 'anh-rong.png', size: 9999, mime: 'image/png', w: 2400, h: 360 } }));
  for (let n = 0; n < 25; n++) rows.push(mk(n % 2 ? a : b, 'text', 'Tin ' + (n + 1) + ' ' + 'chữ '.repeat(n % 12)));
  const e = await admin.from('messages').insert(rows); if (e.error) throw e.error;
}
/** Quét phần tử tràn ngang (ra ngoài viewport) để chỉ rõ thủ phạm */
const OFFENDERS = () => { const W = document.documentElement.clientWidth; const out = []; for (const el of document.body.querySelectorAll('*')) { if (el.closest('.fx-layer, .toasts, #toasts')) continue; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' && el.closest('.pane-side:not(.on)')) continue; const r = el.getBoundingClientRect(); if (r.width && (r.right > W + 1.5 || r.left < -1.5)) { let clip = false; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/(hidden|auto|scroll|clip)/.test(o.overflowX) && p.getBoundingClientRect().right <= W + 1.5) { clip = true; break; } } if (!clip) out.push((el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ').join('.') + ' ' + Math.round(r.left) + '→' + Math.round(r.right) + ' (viewport ' + W + ')'); } } return out.slice(0, 8); };
const WIDTHS = () => { const q = (s) => { const e = document.querySelector(s); return e ? [e.scrollWidth, e.clientWidth] : null; }; return { html: [document.documentElement.scrollWidth, document.documentElement.clientWidth], body: [document.body.scrollWidth, document.body.clientWidth], list: q('#list'), msgList: q('#msg-list'), thread: q('#thread'), composer: q('.composer'), modal: q('.modal'), modalBody: q('.modal-body, .modal .body'), shell: q('.shell'), scrollX: window.scrollX, vv: window.visualViewport ? [Math.round(window.visualViewport.width), Math.round(window.visualViewport.height), window.innerHeight] : null }; };
export async function checkPhones({ b, SITE, ref, session, conv, convName, shots, log = console.log, only }) {
  const results = [];
  for (const d of DEVICES.filter((x) => !only || only.includes(x.name))) {
    const ctx = await b.createBrowserContext(); const page = await ctx.newPage();
    await page.setUserAgent(UA); await page.setViewport({ width: d.w, height: d.h, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, isLandscape: !!d.land });
    await page.goto(SITE, { waitUntil: 'networkidle0' });
    await page.evaluate((k, v) => localStorage.setItem(k, v), `sb-${ref}-auth-token`, JSON.stringify(session));
    await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.conv-item', { timeout: 30000 });
    const rec = { device: d.name, views: {}, problems: [] };
    const view = async (name, extra) => {
      const w = await page.evaluate(WIDTHS); const off = await page.evaluate(OFFENDERS);
      // thử kéo ngang cả trang
      const sx = await page.evaluate(() => { window.scrollTo(80, 0); document.documentElement.scrollLeft = 80; document.body.scrollLeft = 80; const x = window.scrollX; window.scrollTo(0, 0); return x; });
      rec.views[name] = { w, off, panX: sx };
      for (const [k, v] of Object.entries(w)) if (Array.isArray(v) && k !== 'vv' && v[0] > v[1]) rec.problems.push(`${name}: ${k} scrollWidth ${v[0]} > clientWidth ${v[1]}`);
      if (sx !== 0) rec.problems.push(`${name}: trang kéo ngang được (scrollX=${sx})`);
      if (off.length) rec.problems.push(`${name}: tràn ngang: ${off.join(' | ')}`);
      if (shots) await page.screenshot({ path: `${shots}phone-${d.name}-${name}.jpg`, type: 'jpeg', quality: 70 });
      void extra;
    };
    await view('danh-sach');
    await page.evaluate((n) => { const l = [...document.querySelectorAll('.conv-item')]; (l.find((x) => n && x.textContent.includes(n)) || l[0]).click(); }, convName || '');
    await page.waitForSelector('.msg', { timeout: 20000 }); await new Promise((r) => setTimeout(r, 900));
    await view('chat');
    if (shots) { await page.evaluate(() => { const l = document.querySelector('#msg-list'); l.scrollTop = 0; }); await new Promise((r) => setTimeout(r, 300)); await page.evaluate(() => { const m = [...document.querySelectorAll('.msg')].find((x) => x.textContent.includes('AAAAAAAAAA')); m?.scrollIntoView({ block: 'start' }); }); await new Promise((r) => setTimeout(r, 300)); await page.screenshot({ path: `${shots}phone-${d.name}-chat-tin-dai.jpg`, type: 'jpeg', quality: 70 }); await page.evaluate(() => { const l = document.querySelector('#msg-list'); l.scrollTop = l.scrollHeight; }); }
    // bàn phím: thu nhỏ viewport (mô phỏng) → bố cục vẫn kín, ô soạn nằm sát đáy
    const bottomGap = await page.evaluate(() => { const c = document.querySelector('.composer').getBoundingClientRect(); return Math.round(window.innerHeight - c.bottom); });
    if (bottomGap > 2) rec.problems.push(`chat: ô soạn cách đáy ${bottomGap}px`);
    const headTop = await page.evaluate(() => Math.round(document.querySelector('.thread-head').getBoundingClientRect().top));
    if (headTop !== 0) rec.problems.push(`chat: thanh tiêu đề lệch ${headTop}px`);
    await page.setViewport({ width: d.w, height: Math.round(d.h * 0.55), deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, isLandscape: !!d.land }); await new Promise((r) => setTimeout(r, 400));
    const kb = await page.evaluate(() => { const c = document.querySelector('.composer').getBoundingClientRect(), hd = document.querySelector('.thread-head').getBoundingClientRect(); return { gap: Math.round(window.innerHeight - c.bottom), headTop: Math.round(hd.top), pageScroll: window.scrollY }; });
    if (kb.gap > 2 || kb.headTop !== 0 || kb.pageScroll) rec.problems.push('chat(bàn phím): ' + JSON.stringify(kb));
    rec.views.chat.keyboard = kb;
    if (shots) await page.screenshot({ path: `${shots}phone-${d.name}-chat-ban-phim.jpg`, type: 'jpeg', quality: 70 });
    await page.setViewport({ width: d.w, height: d.h, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, isLandscape: !!d.land });
    await page.evaluate(() => { location.hash = ''; }); await page.waitForSelector('.conv-item', { visible: true });
    await page.evaluate(() => { const g = document.querySelector('#rail-gear, .bottom-tabs .tab:last-child'); g?.click(); });
    await page.waitForFunction(() => document.querySelector('.ctx-menu, .modal'), { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => { const m = [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')); m?.click(); });
    await page.waitForSelector('.modal #fx-sec, .modal #notify-sec', { timeout: 8000 }).catch(() => {});
    await view('cai-dat');
    rec.ok = rec.problems.length === 0; results.push(rec);
    log((rec.ok ? '✔ ' : '✖ ') + d.name + (rec.ok ? '' : ' — ' + rec.problems.slice(0, 4).join(' ; ')));
    await ctx.close();
  }
  return results;
}
