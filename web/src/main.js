import './style.css';
import { loadBackend } from './backend/index.js';
import { startApp } from './app.js';
import { h, toast, viError, parseLoginId } from './util.js';
import { passwordField } from './pwfield.js';
import { ic, I } from './icons.js';
import { initPwa } from './pwa.js';
import { applyTheme } from './theme.js';
import { initViewport } from './viewport.js';
applyTheme();
initViewport((h, prev) => window.dispatchEvent(new CustomEvent('pichat:viewport', { detail: { h, prev } })));
import { captureInvite, pendingInvite } from './invite.js';
import { showDownload, DOWNLOAD_URL } from './desktop.js';
import { showAndroidDownload, ANDROID_APK_URL } from './native.js';

const root = document.getElementById('app');
let app = null;


function loginView(api, providers = { google: false }, initial = 'login') {
  const err = h('div', { class: 'login-err', role: 'alert' });
  const card = h('div', { class: 'login-card' });
  const busy = (btn, on, label) => { btn.disabled = on; btn.textContent = on ? 'Đang xử lý…' : label; };
  const fail = (btn, label, x, kind) => { err.textContent = viError(x, kind); busy(btn, false, label); };
  const tabs = (active) => h('div', { class: 'auth-tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', class: active === 'login' ? 'on' : '', 'aria-selected': active === 'login', onclick: () => show('login') }, 'Đăng nhập'),
    h('button', { type: 'button', role: 'tab', class: active === 'signup' ? 'on' : '', 'aria-selected': active === 'signup', onclick: () => show('signup') }, 'Đăng ký'));
  const google = () => h('button', { class: 'btn google lg block', type: 'button', hidden: !providers.google, onclick: async () => { err.textContent = ''; try { await api.signInGoogle(); } catch (x) { err.textContent = viError(x); } } }, h('span', { class: 'ic', html: I.google }), 'Tiếp tục với Google');
  const or = () => h('div', { class: 'or', hidden: !providers.google }, h('span', {}, 'hoặc'));
  let lastEmail = '';
  const idInput = () => h('input', { class: 'input lg', type: 'text', name: 'username', inputmode: 'email', autocapitalize: 'off', autocorrect: 'off', spellcheck: false, autocomplete: 'username', placeholder: 'Gmail hoặc 0912 345 678', 'aria-label': 'Gmail hoặc số điện thoại', value: lastEmail, required: true, oninput: (e) => (lastEmail = e.target.value.trim()) });
  const ID_LABEL = 'Gmail hoặc số điện thoại';

  function show(mode) {
    err.textContent = '';
    if (mode === 'login') {
      const email = idInput(); const pw = passwordField({ autocomplete: 'current-password' });
      const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Đăng nhập');
      card.replaceChildren(tabs('login'), google(), or(), h('form', { class: 'login-form', id: 'login-form', method: 'post', action: '#', onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const id = parseLoginId(email.value); if (id.error) { err.textContent = id.error; return; }
        if (!pw.input.value) { err.textContent = 'Hãy nhập mật khẩu'; return; }
        busy(btn, true); try { await api.signInPassword(id, pw.input.value); } catch (x) { fail(btn, 'Đăng nhập', x, id.kind); }
      } }, h('label', { class: 'lbl' }, ID_LABEL), email, h('label', { class: 'lbl' }, 'Mật khẩu'), pw.el, btn,
        h('button', { class: 'link center-link', type: 'button', onclick: () => show('link') }, 'Quên mật khẩu / đăng nhập bằng link email')), err);
      setTimeout(() => (lastEmail ? pw.input : email).focus(), 50);
    } else if (mode === 'signup') {
      const name = h('input', { class: 'input lg', name: 'name', autocomplete: 'name', placeholder: 'Họ và tên', 'aria-label': 'Họ và tên', maxlength: 60, required: true });
      const email = idInput(); const pw = passwordField({ autocomplete: 'new-password', name: 'new-password', placeholder: 'Mật khẩu (ít nhất 8 ký tự)' }); const pw2 = passwordField({ autocomplete: 'new-password', name: 'confirm-password', placeholder: 'Nhập lại mật khẩu' });
      const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Tạo tài khoản');
      card.replaceChildren(tabs('signup'), h('form', { class: 'login-form', id: 'signup-form', method: 'post', action: '#', onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        if (!name.value.trim()) { err.textContent = 'Hãy nhập họ tên'; return; }
        const id = parseLoginId(email.value); if (id.error) { err.textContent = id.error; return; }
        if (pw.input.value.length < 8) { err.textContent = 'Mật khẩu cần ít nhất 8 ký tự'; return; }
        if (pw.input.value !== pw2.input.value) { err.textContent = 'Hai mật khẩu chưa khớp'; return; }
        busy(btn, true); try { await api.signUpPassword(id, pw.input.value, name.value.trim()); } catch (x) { fail(btn, 'Tạo tài khoản', x, id.kind); }
      } }, h('label', { class: 'lbl' }, 'Họ và tên'), name, h('label', { class: 'lbl' }, ID_LABEL), email, h('label', { class: 'lbl' }, 'Mật khẩu'), pw.el, pw2.el, btn,
        h('p', { class: 'muted sm center' }, 'Đăng ký một lần — lần sau mở app là vào luôn, tới khi bạn bấm Đăng xuất.')), err);
      setTimeout(() => name.focus(), 50);
    } else if (mode === 'link') {
      const email = idInput();
      const b1 = h('button', { class: 'btn primary lg block', type: 'button' }, 'Gửi link đặt lại mật khẩu');
      const b2 = h('button', { class: 'btn lg block', type: 'button' }, 'Gửi link đăng nhập (không cần mật khẩu)');
      const go = (btn, label, fn, done) => async () => {
        err.textContent = ''; const id = parseLoginId(email.value); if (id.error) { err.textContent = id.error; return; }
        if (id.kind === 'phone') { err.textContent = 'Tài khoản số điện thoại chưa thể đặt lại mật khẩu qua SMS. Nếu bạn đã thêm số này vào tài khoản Gmail, hãy nhập Gmail đó; nếu không, hãy nhờ quản trị PiChat hỗ trợ.'; return; }
        const em = id.value;
        busy(btn, true); try { await fn(em); card.replaceChildren(h('div', { class: 'login-form' }, h('p', {}, done(em)), h('p', { class: 'muted sm' }, 'Mở Gmail (xem cả Spam/Quảng cáo) và bấm link trong email trên chính thiết bị này.'), h('button', { class: 'btn lg block', type: 'button', onclick: () => show('login') }, 'Quay lại đăng nhập'))); } catch (x) { fail(btn, label, x); }
      };
      b1.onclick = go(b1, 'Gửi link đặt lại mật khẩu', (em) => api.sendReset(em), (em) => `Đã gửi link đặt lại mật khẩu tới ${em}.`);
      b2.onclick = go(b2, 'Gửi link đăng nhập (không cần mật khẩu)', (em) => api.sendOtp(em), (em) => `Đã gửi link đăng nhập tới ${em}.`);
      card.replaceChildren(h('div', { class: 'login-form' }, h('h3', { class: 'auth-title' }, 'Quên mật khẩu'), h('label', { class: 'lbl' }, ID_LABEL), email, b1, b2,
        h('p', { class: 'muted sm' }, 'Link được gửi qua Gmail. Tài khoản chỉ có số điện thoại hiện chưa đặt lại mật khẩu qua SMS được.'),
        h('button', { class: 'link center-link', type: 'button', onclick: () => show('login') }, '← Quay lại đăng nhập')), err);
    }
  }
  show(initial);
  const inviteBox = h('div', { class: 'invite-banner', id: 'invite-banner', hidden: true });
  const code = pendingInvite();
  if (code) api.inviteInfo?.(code).then((p) => { if (!p) return; inviteBox.replaceChildren(h('b', {}, `Bạn được ${p.display_name} mời`), h('span', {}, ' kết nối trên PiChat. Đăng ký hoặc đăng nhập — hai bạn sẽ tự động thành bạn bè.')); inviteBox.hidden = false; }).catch(() => {});
  const demo = import.meta.env.VITE_DEMO_MODE === 'true' && api.mode === 'demo' ? h('div', { class: 'demo-box' }, h('b', {}, 'Chế độ kiểm thử — đăng nhập nhanh (mật khẩu mẫu: pichat123)'),
    h('div', { class: 'demo-users' }, ...Object.entries(api.demoUsers).map(([k, u]) => h('button', { class: 'btn sm', 'data-demo': k, onclick: () => api.signInAs(k) }, u.display_name)))) : null;
  return h('main', { class: 'login' },
    h('div', { class: 'login-hero' },
      h('img', { class: 'login-logo', src: 'icons/icon-192.png', alt: 'PiChat' }),
      h('h1', {}, 'PiChat'),
      h('p', {}, 'Nhắn tin, gửi ảnh, tệp, ghi âm và gọi thoại · video miễn phí cho đồng nghiệp và bạn bè.')),
    inviteBox, card, demo,
    showDownload() ? h('a', { class: 'btn login-download', id: 'login-download', href: DOWNLOAD_URL, rel: 'noopener', download: '' }, 'Tải PiChat cho Windows') : null,
    showAndroidDownload() ? h('a', { class: 'btn primary login-download', id: 'login-download-android', href: ANDROID_APK_URL, rel: 'noopener', download: '' }, 'Tải app Android') : null,
    h('p', { class: 'login-foot muted sm' }, 'Dữ liệu tin nhắn chỉ thành viên hội thoại xem được.'));
}

/** Màn hình đặt mật khẩu mới khi quay lại từ link đặt lại mật khẩu */
function setPasswordView(api, onDone) {
  const err = h('div', { class: 'login-err', role: 'alert' });
  const pw = passwordField({ autocomplete: 'new-password', name: 'new-password', placeholder: 'Mật khẩu mới (ít nhất 8 ký tự)' });
  const pw2 = passwordField({ autocomplete: 'new-password', name: 'confirm-password', placeholder: 'Nhập lại mật khẩu mới' });
  const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Lưu mật khẩu mới');
  return h('main', { class: 'login' },
    h('div', { class: 'login-hero' }, h('img', { class: 'login-logo', src: 'icons/icon-192.png', alt: 'PiChat' }), h('h1', {}, 'Đặt mật khẩu mới')),
    h('div', { class: 'login-card' }, h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      if (pw.input.value.length < 8) { err.textContent = 'Mật khẩu cần ít nhất 8 ký tự'; return; }
      if (pw.input.value !== pw2.input.value) { err.textContent = 'Hai mật khẩu chưa khớp'; return; }
      btn.disabled = true; try { await api.updatePassword(pw.input.value); toast('Đã đặt mật khẩu mới'); onDone(); } catch (x) { err.textContent = viError(x); btn.disabled = false; }
    } }, pw.el, pw2.el, btn), err));
}

function render(api, user) {
  app?.destroy(); app = null;
  document.body.classList.toggle('logged-in', !!user);
  if (!user) { try { localStorage.removeItem('pichat-boot-v1'); localStorage.removeItem('pichat-msgs-v1'); } catch {} }
  if (user && api.recovery) { root.replaceChildren(setPasswordView(api, () => render(api, user))); return; }
  if (user) app = startApp(api, root, user);
  else {
    const first = pendingInvite() ? 'signup' : 'login';
    root.replaceChildren(loginView(api, undefined, first));
    api.providers?.().then((p) => { if (p.google && !app) root.replaceChildren(loginView(api, p, first)); });
  }
}

(async () => {
  initPwa();
  captureInvite();
  let api;
  try { api = await loadBackend(); } catch (e) {
    root.replaceChildren(h('main', { class: 'login' }, h('div', { class: 'login-card' }, h('h2', {}, 'Chưa cấu hình máy chủ'), h('p', { class: 'muted' }, e.message))));
    return;
  }
  if (import.meta.env.VITE_DEMO_MODE === 'true' && api.mode === 'demo') document.body.append(h('div', { class: 'demo-ribbon' }, 'CHẾ ĐỘ KIỂM THỬ'));
  const user = await api.init();
  let cur = user;
  api.on('auth', (u) => { cur = u; render(api, u); });
  api.on('recovery', () => render(api, cur));
  render(api, user);
})();
