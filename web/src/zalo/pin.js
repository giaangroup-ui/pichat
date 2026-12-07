// Hộp nhập mã PIN 4 số (ẩn trò chuyện) kiểu Zalo
import { h } from '../util.js';
import { ic } from '../icons.js';

/** title, sub, onSubmit(pin) → trả true để đóng, chuỗi = lỗi; extra: phần tử thêm (link quên PIN) */
export function pinDialog({ title, sub = '', extra = null, onSubmit }) {
  const boxes = Array.from({ length: 4 }, (_, i) => h('input', { class: 'pin-box', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 1, 'aria-label': `Số thứ ${i + 1}`, 'data-i': i }));
  const err = h('div', { class: 'pin-err', role: 'alert' });
  const close = () => bg.remove();
  const value = () => boxes.map((b) => b.value).join('');
  let busy = false;
  async function submit() {
    if (busy || !/^\d{4}$/.test(value())) return;
    busy = true; err.textContent = '';
    try {
      const r = await onSubmit(value());
      if (r === true) return close();
      err.textContent = r || 'Mã PIN không đúng';
    } catch (e) { err.textContent = String(e?.message || e); }
    busy = false; boxes.forEach((b) => (b.value = '')); boxes[0].focus();
    bg.querySelector('.pin-row').classList.remove('shake'); void bg.offsetWidth; bg.querySelector('.pin-row').classList.add('shake');
  }
  boxes.forEach((b, i) => {
    b.addEventListener('input', () => { b.value = b.value.replace(/\D/g, '').slice(-1); if (b.value && i < 3) boxes[i + 1].focus(); if (value().length === 4) submit(); });
    b.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !b.value && i > 0) { boxes[i - 1].focus(); boxes[i - 1].value = ''; } if (e.key === 'Escape') close(); });
    b.addEventListener('paste', (e) => { const t = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 4); if (t) { e.preventDefault(); t.split('').forEach((c, j) => (boxes[j].value = c)); submit(); } });
  });
  const bg = h('div', { class: 'modal-bg pin-bg', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal pin-modal', role: 'dialog', 'aria-label': title },
      h('header', {}, h('h3', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Đóng', onclick: close }, ic('x'))),
      h('div', { class: 'modal-body pin-body' }, h('div', { class: 'pin-lock' }, ic('lock')), sub ? h('p', { class: 'muted sm center' }, sub) : null, h('div', { class: 'pin-row' }, ...boxes), err, extra)));
  document.body.append(bg);
  setTimeout(() => boxes[0].focus(), 50);
  return { close };
}
