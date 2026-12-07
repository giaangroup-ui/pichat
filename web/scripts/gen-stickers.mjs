// Sinh bộ sticker SVG tự vẽ (bản quyền của PiChat, dùng tự do) → public/stickers/<pack>/<id>.svg + src/zalo/stickers.js
import fs from 'node:fs';
const OUT = new URL('../public/stickers/', import.meta.url);
const svg = (body, bg = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">${bg}${body}</svg>`;
const F = `font-family="'Be Vietnam Pro','Segoe UI',Roboto,Arial,sans-serif" font-weight="800"`;

// ── Pack 1: Pi (bé tròn màu thương hiệu) ──
const blob = (c = '#0444fc') => `<defs><radialGradient id="g" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#5b8bff"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><ellipse cx="64" cy="118" rx="34" ry="5" fill="#0002"/><path d="M64 14c30 0 50 22 50 50 0 30-20 48-50 48S14 94 14 64C14 36 34 14 64 14z" fill="url(#g)"/><ellipse cx="44" cy="34" rx="12" ry="7" fill="#fff4" transform="rotate(-25 44 34)"/>`;
const eye = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="8" fill="#fff"/><circle cx="${x + 1}" cy="${y + 1}" r="4" fill="#0b1f44"/><circle cx="${x + 2}" cy="${y - 2}" r="1.6" fill="#fff"/>`;
const cheeks = `<ellipse cx="34" cy="72" rx="7" ry="4" fill="#ff7aa8" opacity=".7"/><ellipse cx="94" cy="72" rx="7" ry="4" fill="#ff7aa8" opacity=".7"/>`;
const heart = (x, y, s = 1, c = '#ff3b6b') => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -4c-3-6-12-5-12 2 0 6 8 11 12 15 4-4 12-9 12-15 0-7-9-8-12-2z" fill="${c}"/>`;
const pi = {
  hi: ['Xin chào', 'chào hi hello', `${eye(48, 58)}${eye(80, 58)}${cheeks}<path d="M52 78q12 12 24 0" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M104 40l10-14M110 52l14-6M96 32l2-16" stroke="#ffb020" stroke-width="5" stroke-linecap="round"/>`],
  love: ['Yêu', 'yêu thương tim love', `${heart(48, 58, 1.1)}${heart(80, 58, 1.1)}${cheeks}<path d="M50 80q14 14 28 0" stroke="#0b1f44" stroke-width="4" fill="#ff7aa8" stroke-linecap="round"/>${heart(104, 24, .8)}${heart(24, 28, .6)}`],
  haha: ['Haha', 'cười haha vui', `<path d="M40 58q8-8 16 0M72 58q8-8 16 0" stroke="#0b1f44" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M42 72q22 30 44 0z" fill="#0b1f44"/><path d="M52 86q12 6 24 0" fill="#ff5c7a"/>${cheeks}`],
  wow: ['Wow', 'ngạc nhiên wow bất ngờ', `${eye(46, 54)}${eye(82, 54)}<ellipse cx="64" cy="84" rx="9" ry="12" fill="#0b1f44"/><path d="M38 38l14 4M90 38l-14 4" stroke="#0b1f44" stroke-width="4" stroke-linecap="round"/>`],
  sad: ['Buồn', 'buồn khóc sad', `<path d="M40 60q8 6 16 0M72 60q8 6 16 0" stroke="#0b1f44" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M50 88q14-12 28 0" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M44 66q-6 14 0 20q6-6 0-20z" fill="#5fd0ff"/><path d="M86 66q-6 14 0 20q6-6 0-20z" fill="#5fd0ff"/>`],
  angry: ['Giận', 'giận tức angry', `<path d="M36 46l18 8M92 46l-18 8" stroke="#0b1f44" stroke-width="5" stroke-linecap="round"/>${eye(46, 62)}${eye(82, 62)}<path d="M50 90q14-10 28 0" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M98 22l6 8 8-4-4 8 8 6-10 0-2 10-4-10-10 2 6-8z" fill="#ff4d4d"/>`],
  ok: ['OK', 'ok đồng ý like được', `${eye(46, 54)}${eye(82, 54)}<path d="M50 74q14 12 28 0" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/><g transform="translate(86 74)"><rect x="0" y="12" width="12" height="22" rx="3" fill="#ffd166"/><path d="M12 14h8l4-14c1-4 8-3 7 2l-2 10h9c4 0 6 4 5 7l-4 13c-1 3-3 4-6 4H12z" fill="#ffd166" stroke="#c98a00" stroke-width="2"/></g>`],
  thanks: ['Cảm ơn', 'cảm ơn thanks', `${eye(48, 50)}${eye(80, 50)}${cheeks}<path d="M54 68q10 8 20 0" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="14" y="84" width="100" height="30" rx="15" fill="#fff" stroke="#0444fc" stroke-width="3"/><text x="64" y="105" text-anchor="middle" font-size="17" fill="#0444fc" ${F}>CẢM ƠN</text>`],
  sleepy: ['Buồn ngủ', 'ngủ mệt ngủ ngon', `<path d="M40 60h16M72 60h16" stroke="#0b1f44" stroke-width="5" stroke-linecap="round"/><ellipse cx="64" cy="84" rx="6" ry="5" fill="#0b1f44"/><text x="92" y="36" font-size="18" fill="#fff" ${F}>z</text><text x="104" y="22" font-size="13" fill="#fff" ${F}>z</text>`],
  cool: ['Ngầu', 'ngầu cool kính', `<path d="M30 50h68v6l-6 14h-18l-6-12h-8l-6 12H36l-6-14z" fill="#0b1f44"/><path d="M40 54l8 0M78 54h8" stroke="#fff6" stroke-width="3"/><path d="M50 84q16 8 28-4" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/>`],
  kiss: ['Hôn', 'hôn kiss chụt', `<path d="M40 58q8-8 16 0" stroke="#0b1f44" stroke-width="5" fill="none" stroke-linecap="round"/>${eye(82, 56)}${cheeks}<path d="M60 78q8-4 4 4q8 0 0 6" stroke="#0b1f44" stroke-width="4" fill="none" stroke-linecap="round"/>${heart(96, 86, .8)}`],
  think: ['Suy nghĩ', 'suy nghĩ hmm think', `${eye(48, 56)}${eye(80, 52)}<path d="M54 84h20" stroke="#0b1f44" stroke-width="4" stroke-linecap="round"/><circle cx="100" cy="26" r="10" fill="#fff"/><circle cx="88" cy="42" r="4" fill="#fff"/><text x="100" y="32" text-anchor="middle" font-size="15" fill="#0444fc" ${F}>?</text>`],
};
// ── Pack 2: Chữ (bóng thoại tiếng Việt) ──
const word = (t, c1, c2, rot = -4) => `<g transform="rotate(${rot} 64 64)"><path d="M14 30q0-12 12-12h76q12 0 12 12v48q0 12-12 12H56l-22 18 4-18H26q-12 0-12-12z" fill="${c1}" stroke="#fff" stroke-width="4"/><text x="64" y="${t.includes('\n') ? 50 : 62}" text-anchor="middle" font-size="${t.length > 9 ? 17 : 21}" fill="${c2}" ${F}>${t.split('\n').map((l, i) => `<tspan x="64" dy="${i ? 22 : 0}">${l}</tspan>`).join('')}</text></g>`;
const chu = {
  chao: ['Chào bạn', 'chào hello', word('Chào bạn!', '#0444fc', '#fff')],
  camon: ['Cảm ơn', 'cảm ơn thanks', word('Cảm ơn\nnhiều!', '#12b76a', '#fff', 3)],
  okna: ['OK nha', 'ok đồng ý', word('OK nha!', '#ffb020', '#3a2600')],
  tuyetvoi: ['Tuyệt vời', 'tuyệt vời giỏi', word('Tuyệt vời!', '#7a5af8', '#fff', 4)],
  hihi: ['Hihi', 'cười hihi', word('Hihi 😆', '#ff5c8a', '#fff')],
  doixiu: ['Đợi xíu', 'đợi chờ', word('Đợi xíu\nnha...', '#06aed4', '#fff', 3)],
  xinloi: ['Xin lỗi', 'xin lỗi sorry', word('Xin lỗi\nnhé!', '#6b778c', '#fff')],
  chucmung: ['Chúc mừng', 'chúc mừng congrats', word('Chúc mừng!', '#f0384a', '#ffe680', 4)],
  yeu: ['Yêu lắm', 'yêu thương love', word('Yêu lắm\n❤', '#ff3b6b', '#fff')],
  ban: ['Đang bận', 'bận busy', word('Đang bận\nxíu', '#344054', '#fff', 3)],
  ngungon: ['Ngủ ngon', 'ngủ ngon good night', word('Ngủ ngon\n🌙', '#1d2a5a', '#ffe680')],
  coLen: ['Cố lên', 'cố lên fighting', word('Cố lên!', '#e04f16', '#fff', 4)],
};
// ── Pack 3: Mèo ──
const catHead = (c = '#ffb46b') => `<ellipse cx="64" cy="118" rx="36" ry="5" fill="#0002"/><path d="M22 40l6-28 26 18h20l26-18 6 28c6 10 8 20 8 30 0 28-22 44-56 44S10 98 10 70c0-10 4-20 12-30z" fill="${c}"/><path d="M30 22l4 16 10-6zM98 22l-4 16-10-6z" fill="#ff9db8"/><ellipse cx="64" cy="84" rx="20" ry="14" fill="#fff6"/><path d="M58 76h12l-6 6z" fill="#ff6b8a"/><path d="M18 76h18M18 84h18M92 76h18M92 84h18" stroke="#7a4a1c" stroke-width="2" stroke-linecap="round"/>`;
const meo = {
  hi: ['Mèo chào', 'mèo chào hi', `${eye(46, 62)}${eye(82, 62)}<path d="M58 88q6 6 12 0" stroke="#7a4a1c" stroke-width="3" fill="none"/>`],
  love: ['Mèo yêu', 'mèo yêu tim', `${heart(46, 62)}${heart(82, 62)}<path d="M58 88q6 6 12 0" stroke="#7a4a1c" stroke-width="3" fill="none"/>`],
  haha: ['Mèo cười', 'mèo cười haha', `<path d="M38 62q8-8 16 0M74 62q8-8 16 0" stroke="#7a4a1c" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M52 86q12 16 24 0z" fill="#7a4a1c"/>`],
  wow: ['Mèo sốc', 'mèo sốc wow', `${eye(46, 60)}${eye(82, 60)}<ellipse cx="64" cy="92" rx="6" ry="8" fill="#7a4a1c"/>`],
  sad: ['Mèo khóc', 'mèo buồn khóc', `<path d="M38 64q8 6 16 0M74 64q8 6 16 0" stroke="#7a4a1c" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M44 70q-5 12 0 18q5-6 0-18zM84 70q-5 12 0 18q5-6 0-18z" fill="#5fd0ff"/><path d="M56 94q8-6 16 0" stroke="#7a4a1c" stroke-width="3" fill="none"/>`],
  angry: ['Mèo giận', 'mèo giận', `<path d="M36 50l16 8M92 50l-16 8" stroke="#7a4a1c" stroke-width="4" stroke-linecap="round"/>${eye(46, 66)}${eye(82, 66)}<path d="M56 94q8-6 16 0" stroke="#7a4a1c" stroke-width="3" fill="none"/>`],
  sleep: ['Mèo ngủ', 'mèo ngủ', `<path d="M38 64h16M74 64h16" stroke="#7a4a1c" stroke-width="4" stroke-linecap="round"/><text x="98" y="30" font-size="18" fill="#0444fc" ${F}>z z</text>`],
  ok: ['Mèo OK', 'mèo ok', `${eye(46, 62)}${eye(82, 62)}<path d="M56 88q8 6 16 0" stroke="#7a4a1c" stroke-width="3" fill="none"/><text x="100" y="112" text-anchor="middle" font-size="22" fill="#12b76a" ${F}>OK</text>`],
};
const packs = [
  { id: 'pi', name: 'Bé Pi', items: Object.entries(pi).map(([k, [n, tags, b]]) => [k, n, tags, svg(blob() + b)]) },
  { id: 'chu', name: 'Lời chào', items: Object.entries(chu).map(([k, [n, tags, b]]) => [k, n, tags, svg(b)]) },
  { id: 'meo', name: 'Mèo Mập', items: Object.entries(meo).map(([k, [n, tags, b]]) => [k, n, tags, svg(catHead() + b)]) },
];
const manifest = [];
for (const p of packs) {
  fs.mkdirSync(new URL(p.id + '/', OUT), { recursive: true });
  for (const [k, , , s] of p.items) fs.writeFileSync(new URL(`${p.id}/${k}.svg`, OUT), s);
  manifest.push({ id: p.id, name: p.name, items: p.items.map(([k, n, tags]) => ({ id: `${p.id}/${k}`, name: n, tags })) });
}
fs.writeFileSync(new URL('../src/zalo/stickers.js', import.meta.url), `// Tự sinh bởi scripts/gen-stickers.mjs — sticker tự vẽ của PiChat (SVG, dùng tự do)\nexport const STICKER_PACKS = ${JSON.stringify(manifest, null, 1)};\nexport const stickerUrl = (id) => 'stickers/' + id + '.svg';\n`);
console.log('stickers:', manifest.map((p) => `${p.id}=${p.items.length}`).join(' '));
