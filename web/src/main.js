import './style.css';
import { loadBackend } from './backend/index.js';
import { startApp } from './app.js';
import { h, toast } from './util.js';
import { ic, I } from './icons.js';
import { initPwa } from './pwa.js';

const root = document.getElementById('app');
let app = null;

function loginView(api) {
  let email = '';
  const err = h('div', { class: 'login-err', role: 'alert' });
  const card = h('div', { class: 'login-card' });
  const step1 = () => {
    const input = h('input', { class: 'input lg', type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: 'ten.ban@gmail.com', 'aria-label': 'Gmail', value: email });
    const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Gửi mã đăng nhập');
    const form = h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      email = input.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = 'Email chưa đúng định dạng'; return; }
      btn.disabled = true; btn.textContent = 'Đang gửi…';
      try { await api.sendOtp(email); step2(); } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Gửi mã đăng nhập'; }
    } }, h('label', { class: 'lbl' }, 'Đăng nhập / đăng ký bằng Gmail'), input, btn);
    card.replaceChildren(
      h('button', { class: 'btn google lg block', type: 'button', onclick: async () => { err.textContent = ''; try { await api.signInGoogle(); } catch (x) { err.textContent = x.message; } } }, h('span', { class: 'ic', html: I.google }), 'Tiếp tục với Google'),
      h('div', { class: 'or' }, h('span', {}, 'hoặc nhận mã qua Gmail')), form, err);
  };
  const step2 = () => {
    const code = h('input', { class: 'input lg otp', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8, placeholder: '••••••', 'aria-label': 'Mã xác nhận' });
    const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Xác nhận');
    card.replaceChildren(h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.textContent = 'Đang xác nhận…';
      try { await api.verifyOtp(email, code.value.replace(/\D/g, '')); } catch (x) { err.textContent = x.message.includes('expired') || x.message.includes('invalid') ? 'Mã không đúng hoặc đã hết hạn' : x.message; btn.disabled = false; btn.textContent = 'Xác nhận'; }
    } }, h('p', { class: 'muted' }, 'Mã xác nhận đã gửi tới ', h('b', {}, email), '. Kiểm tra hộp thư Gmail (cả mục Spam).'), code, btn,
      h('div', { class: 'row between' }, h('button', { class: 'link', type: 'button', onclick: step1 }, 'Đổi email'), h('button', { class: 'link', type: 'button', onclick: async () => { try { await api.sendOtp(email); toast('Đã gửi lại mã'); } catch (x) { err.textContent = x.message; } } }, 'Gửi lại mã'))), err);
    setTimeout(() => code.focus(), 50);
  };
  step1();
  const demo = import.meta.env.VITE_DEMO_MODE === 'true' && api.mode === 'demo' ? h('div', { class: 'demo-box' }, h('b', {}, 'Chế độ kiểm thử — đăng nhập nhanh (mã OTP: 123456)'),
    h('div', { class: 'demo-users' }, ...Object.entries(api.demoUsers).map(([k, u]) => h('button', { class: 'btn sm', 'data-demo': k, onclick: () => api.signInAs(k) }, u.display_name)))) : null;
  return h('main', { class: 'login' },
    h('div', { class: 'login-hero' },
      h('img', { class: 'login-logo', src: 'icons/icon-192.png', alt: 'PiChat' }),
      h('h1', {}, 'PiChat'),
      h('p', {}, 'Nhắn tin, gửi ảnh, tệp, ghi âm và gọi thoại · video miễn phí cho đồng nghiệp và bạn bè.')),
    card, demo,
    h('p', { class: 'login-foot muted sm' }, 'Tiếp tục nghĩa là bạn đồng ý với quy định sử dụng nội bộ. Dữ liệu tin nhắn chỉ thành viên hội thoại xem được.'));
}

function render(api, user) {
  app?.destroy(); app = null;
  document.body.classList.toggle('logged-in', !!user);
  if (user) app = startApp(api, root);
  else root.replaceChildren(loginView(api));
}

(async () => {
  initPwa();
  let api;
  try { api = await loadBackend(); } catch (e) {
    root.replaceChildren(h('main', { class: 'login' }, h('div', { class: 'login-card' }, h('h2', {}, 'Chưa cấu hình máy chủ'), h('p', { class: 'muted' }, e.message))));
    return;
  }
  if (import.meta.env.VITE_DEMO_MODE === 'true' && api.mode === 'demo') document.body.append(h('div', { class: 'demo-ribbon' }, 'CHẾ ĐỘ KIỂM THỬ'));
  const user = await api.init();
  api.on('auth', (u) => render(api, u));
  render(api, user);
})();
