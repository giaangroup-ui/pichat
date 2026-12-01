import { h } from './util.js';
const EYE = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.1 10.1 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M1 1l22 22"/></svg>';
/** Ô mật khẩu có nút ẩn/hiện. Trả về { el, input } */
export function passwordField({ autocomplete = 'current-password', placeholder = 'Mật khẩu', name = 'password', id } = {}) {
  const input = h('input', { class: 'input lg', type: 'password', name, id, autocomplete, placeholder, 'aria-label': placeholder, minlength: autocomplete === 'new-password' ? 8 : null, required: true });
  const eye = h('button', { class: 'pw-eye', type: 'button', 'aria-label': 'Hiện mật khẩu', html: EYE, onclick: () => {
    const show = input.type === 'password'; input.type = show ? 'text' : 'password';
    eye.innerHTML = show ? EYE_OFF : EYE; eye.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  } });
  return { el: h('div', { class: 'pw-wrap' }, input, eye), input };
}
