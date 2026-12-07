// Web Push: bật/tắt nhận thông báo trên thiết bị này
import { VAPID_PUBLIC_KEY } from './push-config.js';

const b64ToBytes = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const permission = () => ('Notification' in window ? Notification.permission : 'unsupported');

async function reg() {
  const r = await navigator.serviceWorker.getRegistration('./');
  if (r) return r;
  return navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'), { scope: './' });
}
export async function currentSub() {
  if (!pushSupported()) return null;
  try { return await (await reg()).pushManager.getSubscription(); } catch { return null; }
}
/** trạng thái: 'on' | 'off' | 'denied' | 'ios-install' | 'unsupported' */
export async function pushState() {
  if (isIOS() && !isStandalone()) return 'ios-install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentSub()) && Notification.permission === 'granted' ? 'on' : 'off';
}
export async function enablePush(api) {
  if (isIOS() && !isStandalone()) throw new Error('Trên iPhone/iPad: bấm Chia sẻ → "Thêm vào MH chính", mở PiChat từ màn hình chính rồi bật thông báo.');
  if (!pushSupported()) throw new Error('Trình duyệt này không hỗ trợ thông báo đẩy.');
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error(p === 'denied' ? 'Thông báo đang bị chặn. Mở cài đặt trang (biểu tượng ổ khoá cạnh địa chỉ) → Thông báo → Cho phép.' : 'Bạn chưa cho phép thông báo.');
  const r = await reg(); await navigator.serviceWorker.ready;
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  await api.registerPush({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent });
  return sub;
}
export async function disablePush(api) {
  const sub = await currentSub(); if (!sub) return;
  try { await api.unregisterPush(sub.endpoint); } catch { /* bỏ qua */ }
  await sub.unsubscribe().catch(() => {});
}
/** gọi khi mở app: thiết bị đã bật thì đăng ký lại cho tài khoản đang đăng nhập (đổi tài khoản / khoá đổi) */
export async function refreshPush(api) {
  if (permission() !== 'granted') return false;
  const sub = await currentSub(); if (!sub) return false;
  const j = sub.toJSON();
  try { await api.registerPush({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent }); return true; } catch { return false; }
}
export function setBadge(n) {
  try { if (!('setAppBadge' in navigator)) return; n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch { /* bỏ qua */ }
}
