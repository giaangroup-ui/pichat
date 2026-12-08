import { dayLabelFull } from './time.js';
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
const COLORS = ['#0a68fe', '#f5871f', '#12b76a', '#7a5af8', '#ee46bc', '#06aed4', '#e04f16', '#2e90fa'];
export function colorFor(id = '') { let n = 0; for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[n % COLORS.length]; }
export function initials(name = '?') { const w = name.trim().split(/\s+/); return ((w.length > 1 ? w.at(-2)[0] : '') + (w.at(-1)?.[0] || '?')).toUpperCase(); }
export function avatar(p, size = 44, online = false) {
  const el = h('div', { class: 'avatar' + (online ? ' online' : ''), style: `--s:${size}px;background:${p?.avatar_url ? 'transparent' : colorFor(p?.id)}` });
  if (p?.avatar_url) el.append(h('img', { src: p.avatar_url, alt: '', loading: 'lazy', decoding: 'async' }));
  else el.append(h('span', {}, initials(p?.display_name || p?.title || '?')));
  return el;
}
export function groupAvatar(members, size = 44) {
  const el = h('div', { class: 'avatar group', style: `--s:${size}px;--gs:${size}px`, 'data-count': members.length });
  const many = members.length > 4;
  members.slice(0, many ? 3 : 4).forEach((m) => el.append(avatar(m, Math.round(size * 0.5))));
  if (many) el.append(h('div', { class: 'avatar ga-count', style: `--s:${Math.round(size * 0.5)}px` }, h('span', {}, members.length > 99 ? '99+' : String(members.length))));
  return el;
}
const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (d) => { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export function dayLabel(d) { return dayLabelFull(d); }
function _dayLabelOld(d) {
  d = new Date(d); const t = new Date(); const y = new Date(Date.now() - 864e5);
  if (sameDay(d, t)) return 'Hôm nay';
  if (sameDay(d, y)) return 'Hôm qua';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export const dayKey = (d) => { d = new Date(d); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export function shortTime(d) {
  d = new Date(d); const diff = (Date.now() - d) / 1000;
  if (diff < 60) return 'Vừa xong';
  if (diff < 3600) return `${Math.floor(diff / 60)} phút`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ`;
  const days = Math.floor(diff / 86400);
  if (days < 7) return `${days} ngày`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
export function lastSeenText(iso) {
  if (!iso) return 'Ngoại tuyến';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 120) return 'Vừa truy cập';
  if (s < 3600) return `Truy cập ${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `Truy cập ${Math.floor(s / 3600)} giờ trước`;
  return `Truy cập ${Math.floor(s / 86400)} ngày trước`;
}
export const fmtDur = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return m >= 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}:${pad(s)}` : `${pad(m)}:${pad(s)}`; };
export const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b > 1024 ? Math.round(b / 1024) + ' KB' : (b || 0) + ' B');
export function toast(text, { onClick, icon, cls = '' } = {}) {
  const host = document.getElementById('toasts');
  const t = h('div', { class: 'toast ' + cls, role: 'status', onclick: () => { onClick?.(); t.remove(); } }, icon ? h('span', { class: 'toast-ic' }, icon) : null, h('span', {}, text));
  host.append(t);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}
export function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, '<br>');
}

/** Ô "Gmail hoặc số điện thoại": trả { kind:'email'|'phone', value } hoặc { error } */
export function normalizeVnPhone(v) {
  let d = String(v || '').replace(/[\s.()\-]/g, '');
  if (/^\+84/.test(d)) d = d.slice(3);
  else if (/^84\d{9}$/.test(d)) d = d.slice(2);
  else if (/^0\d{9}$/.test(d)) d = d.slice(1);
  else return null;
  return /^[35789]\d{8}$/.test(d) ? '+84' + d : null;
}
export function parseLoginId(v) {
  v = String(v || '').trim();
  if (!v) return { error: 'Hãy nhập Gmail hoặc số điện thoại' };
  if (v.includes('@')) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? { kind: 'email', value: v.toLowerCase() } : { error: 'Gmail chưa đúng định dạng' };
  if (/^[+\d\s.()\-]+$/.test(v)) { const p = normalizeVnPhone(v); return p ? { kind: 'phone', value: p } : { error: 'Số điện thoại chưa đúng (VD: 0912 345 678 hoặc +84 912 345 678)' }; }
  return { error: 'Hãy nhập Gmail (có @) hoặc số điện thoại' };
}
/** +84912345678 → 0912 345 678 */
export function fmtPhone(p) {
  const m = /^\+84(\d{3})(\d{3})(\d{3})$/.exec(p || '') || /^84(\d{3})(\d{3})(\d{3})$/.exec(p || '');
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p || '';
}

/** Dịch lỗi Supabase Auth sang tiếng Việt (kind = 'phone' khi người dùng dùng số điện thoại) */
export function viError(e, kind = 'email') {
  const m = String(e?.message || e || '');
  const ph = kind === 'phone';
  const map = [
    [/phone_exists|phone.*already|already.*phone/i, 'Số điện thoại này đã thuộc tài khoản khác.'],
    [/invalid login credentials/i, ph ? 'Sai số điện thoại hoặc mật khẩu.' : 'Sai Gmail hoặc mật khẩu.'],
    [/user already registered|already been registered|email_exists|user_already_exists/i, ph ? 'Số điện thoại này đã có tài khoản — hãy đăng nhập.' : 'Gmail này đã có tài khoản — hãy đăng nhập (hoặc dùng «Quên mật khẩu»).'],
    [/invalid phone|phone.*(format|invalid)|validation_failed.*phone/i, 'Số điện thoại không hợp lệ.'],
    [/phone.*(disabled|not enabled)|phone_provider_disabled|sms.*(provider|send)|error sending (sms|confirmation sms)/i, 'Đăng nhập bằng số điện thoại tạm thời chưa hoạt động. Hãy dùng Gmail.'],
    [/rate limit|too many requests|over_email_send_rate_limit/i, 'Hệ thống đã gửi quá nhiều email trong giờ này, vui lòng đăng nhập bằng mật khẩu hoặc thử lại sau.'],
    [/for security purposes, you can only request this after (\d+) seconds?/i, (x) => `Vui lòng đợi ${x[1]} giây rồi thử lại.`],
    [/invalid login credentials/i, 'Sai Gmail hoặc mật khẩu.'],
    [/user already registered|already been registered|email_exists|user_already_exists/i, 'Gmail này đã có tài khoản — hãy đăng nhập (hoặc dùng «Quên mật khẩu»).'],
    [/password should be at least|weak password|weak_password|password is too short/i, 'Mật khẩu quá yếu: cần ít nhất 8 ký tự.'],
    [/same.?password|should be different from the old/i, 'Mật khẩu mới phải khác mật khẩu cũ.'],
    [/email not confirmed/i, 'Gmail chưa được xác nhận. Hãy dùng «đăng nhập bằng link email».'],
    [/confirm_required/, 'Đã tạo tài khoản. Hãy mở Gmail và bấm link xác nhận rồi đăng nhập.'],
    [/unable to validate email|invalid email|email address .* is invalid|validation_failed/i, 'Địa chỉ Gmail không hợp lệ.'],
    [/signups? not allowed|signup is disabled/i, 'Hiện chưa mở đăng ký tài khoản mới.'],
    [/token has expired|otp.*expired|invalid.*otp|token.*invalid/i, 'Mã hoặc link đã hết hạn / không đúng. Vui lòng yêu cầu lại.'],
    [/auth session missing|session.*not found|jwt expired/i, 'Phiên đăng nhập đã hết, vui lòng đăng nhập lại.'],
    [/failed to fetch|networkerror|load failed/i, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'],
    [/provider is not enabled|unsupported provider/i, 'Cách đăng nhập này chưa được bật.'],
  ];
  for (const [re, vi] of map) { const x = re.exec(m); if (x) return typeof vi === 'function' ? vi(x) : vi; }
  return m || 'Đã có lỗi, vui lòng thử lại.';
}
