// Bảng STICKER / EMOJI / GIF kiểu Zalo: tìm kiếm, "Gần đây", chuyển gói ở đáy
import { h } from '../util.js';
import { ic } from '../icons.js';
import { STICKER_PACKS, stickerUrl } from './stickers.js';
import { EMOJI_CATS, searchEmoji, fold } from './emoji.js';

const RK = { sticker: 'pichat-recent-stickers', emoji: 'pichat-recent-emoji' };
const recent = (k) => { try { return JSON.parse(localStorage.getItem(RK[k]) || '[]'); } catch { return []; } };
const pushRecent = (k, v) => localStorage.setItem(RK[k], JSON.stringify([v, ...recent(k).filter((x) => x !== v)].slice(0, k === 'sticker' ? 8 : 24)));
const allStickers = STICKER_PACKS.flatMap((p) => p.items);

/** onSticker(id), onEmoji(char). Trả về phần tử .sticker-panel (ẩn/hiện bằng hidden) */
export function stickerPanel({ onSticker, onEmoji, onClose }) {
  let tab = localStorage.getItem('pichat-panel-tab') || 'sticker', q = '', pack = 'recent';
  const body = h('div', { class: 'sp-body' });
  const foot = h('div', { class: 'sp-foot' });
  const search = h('input', { class: 'sp-search', type: 'search', placeholder: 'Tìm kiếm', 'aria-label': 'Tìm sticker hoặc emoji', oninput: (e) => { q = e.target.value; draw(); } });
  const tabs = h('div', { class: 'sp-tabs', role: 'tablist' });
  const el = h('div', { class: 'sticker-panel', hidden: true, role: 'dialog', 'aria-label': 'Sticker và biểu tượng cảm xúc' },
    tabs, h('div', { class: 'sp-search-wrap' }, ic('search'), search), body, foot);
  el.addEventListener('keydown', (e) => e.key === 'Escape' && onClose?.());

  const stk = (it) => h('button', { class: 'sp-sticker', title: it.name, 'aria-label': 'Sticker ' + it.name, 'data-sticker': it.id, onclick: () => { pushRecent('sticker', it.id); onSticker(it.id); } }, h('img', { src: stickerUrl(it.id), alt: it.name, loading: 'lazy', width: 72, height: 72 }));
  const emo = (e) => h('button', { class: 'emoji', 'aria-label': e, onclick: () => { pushRecent('emoji', e); onEmoji(e); } }, e);
  const sec = (title, ...kids) => h('section', { class: 'sp-sec' }, h('h4', {}, title), ...kids);

  function drawTabs() {
    tabs.replaceChildren(...[['sticker', 'STICKER'], ['emoji', 'EMOJI'], ['gif', 'GIF']].map(([id, l]) => h('button', { class: 'sp-tab' + (tab === id ? ' on' : ''), role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', 'data-tab': id, onclick: () => { tab = id; localStorage.setItem('pichat-panel-tab', id); q = ''; search.value = ''; pack = 'recent'; draw(); } }, l)));
  }
  function draw() {
    drawTabs();
    search.placeholder = tab === 'sticker' ? 'Tìm sticker' : tab === 'emoji' ? 'Tìm emoji (vd: cười, tim, ok)' : 'Tìm GIF';
    const fq = fold(q.trim());
    if (tab === 'sticker') {
      if (fq) {
        const hits = allStickers.filter((s) => fold(s.name + ' ' + s.tags).includes(fq));
        body.replaceChildren(hits.length ? h('div', { class: 'sp-grid' }, ...hits.map(stk)) : h('p', { class: 'muted pad center' }, 'Không tìm thấy sticker'));
      } else {
        const rec = recent('sticker').map((id) => allStickers.find((s) => s.id === id)).filter(Boolean);
        const packs = pack === 'recent' ? STICKER_PACKS : STICKER_PACKS.filter((p) => p.id === pack);
        body.replaceChildren(...[
          pack === 'recent' && rec.length ? sec('Gần đây', h('div', { class: 'sp-grid' }, ...rec.map(stk))) : null,
          ...packs.map((p) => sec(p.name, h('div', { class: 'sp-grid' }, ...p.items.map(stk))))].filter(Boolean));
      }
      foot.hidden = false;
      foot.replaceChildren(
        h('button', { class: 'sp-pack' + (pack === 'recent' ? ' on' : ''), title: 'Gần đây / tất cả', 'aria-label': 'Gần đây', onclick: () => { pack = 'recent'; body.scrollTop = 0; draw(); } }, ic('clock')),
        ...STICKER_PACKS.map((p) => h('button', { class: 'sp-pack' + (pack === p.id ? ' on' : ''), title: p.name, 'aria-label': 'Gói ' + p.name, 'data-pack': p.id, onclick: () => { pack = p.id; body.scrollTop = 0; draw(); } }, h('img', { src: stickerUrl(p.items[0].id), alt: '' }))));
    } else if (tab === 'emoji') {
      if (fq) {
        const hits = searchEmoji(q);
        body.replaceChildren(hits.length ? h('div', { class: 'sp-emojis' }, ...hits.map(emo)) : h('p', { class: 'muted pad center' }, 'Không tìm thấy emoji'));
      } else {
        const rec = recent('emoji');
        body.replaceChildren(...[rec.length ? sec('Gần đây', h('div', { class: 'sp-emojis' }, ...rec.map(emo))) : null,
          ...EMOJI_CATS.map((c) => { const s = sec(c.name, h('div', { class: 'sp-emojis' }, ...c.list.map(emo))); s.id = 'emo-' + c.id; return s; })].filter(Boolean));
      }
      foot.hidden = !!fq;
      foot.replaceChildren(h('button', { class: 'sp-pack', title: 'Gần đây', onclick: () => (body.scrollTop = 0) }, ic('clock')),
        ...EMOJI_CATS.map((c) => h('button', { class: 'sp-pack emo', title: c.name, onclick: () => body.querySelector('#emo-' + c.id)?.scrollIntoView({ block: 'start' }) }, c.list[0])));
    } else {
      foot.hidden = true;
      body.replaceChildren(h('div', { class: 'sp-gif-empty' }, h('div', { class: 'empty-ic' }, ic('gif')), h('b', {}, 'GIF sắp có'),
        h('p', { class: 'muted sm' }, 'Kho GIF (GIPHY/Tenor) cần khoá API riêng. Khi có khoá, PiChat sẽ hiện GIF tại đây. Hiện bạn có thể dùng Sticker và Emoji.')));
    }
  }
  el.open = (t) => { if (t) { tab = t; localStorage.setItem('pichat-panel-tab', t); } draw(); el.hidden = false; };
  return el;
}
