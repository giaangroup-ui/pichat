// Link mời kết bạn + mã QR (qrcode-generator, MIT, chạy hoàn toàn trên máy)
import qrcode from 'qrcode-generator';

export const INVITE_KEY = 'pichat-invite';
const OK = /^[a-z0-9]{6,32}$/;

/** Lấy ?invite=… từ URL, lưu vào localStorage (giữ qua đăng ký/đăng nhập) rồi xoá khỏi thanh địa chỉ */
export function captureInvite() {
  try {
    const u = new URL(location.href);
    const c = (u.searchParams.get('invite') || '').trim().toLowerCase();
    if (u.searchParams.has('invite')) {
      if (OK.test(c)) localStorage.setItem(INVITE_KEY, c);
      u.searchParams.delete('invite');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    }
  } catch { /* bỏ qua */ }
  return pendingInvite();
}
export const pendingInvite = () => { const c = localStorage.getItem(INVITE_KEY); return c && OK.test(c) ? c : null; };
export const clearInvite = () => localStorage.removeItem(INVITE_KEY);
export const inviteLink = (code) => `${location.origin}${location.pathname}?invite=${code}`;
export const inviteText = (link) => `Mình mời bạn dùng PiChat để nhắn tin và gọi miễn phí: ${link}`;
export function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'Mã QR link mời PiChat' });
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: t }); ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ } ta.remove(); return ok;
  }
}
