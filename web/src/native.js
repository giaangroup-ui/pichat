// Cầu nối với app Android native (Capacitor).
// Khi chạy trong APK Android, Capacitor gắn window.Capacitor và plugin PiChatNative.
// Khi chạy trên trình duyệt Android, hiện nút "Tải app Android" trỏ tới GitHub Releases.
export const ANDROID_APK_URL = 'https://github.com/giaangroup-ui/pichat/releases/latest/download/PiChat.apk';
export const ANDROID_RELEASES_URL = 'https://github.com/giaangroup-ui/pichat/releases/latest';
const LIVE_VERSION_URL = 'https://giaangroup-ui.github.io/pichat/version.json';

export const isNativeAndroid = () => {
  try {
    return typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.() && window.Capacitor?.getPlatform?.() === 'android';
  } catch { return false; }
};
export const isAndroidBrowser = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) && !isNativeAndroid();
export const showAndroidDownload = () => isAndroidBrowser();

const plugin = () => (typeof window !== 'undefined' ? window.Capacitor?.Plugins?.PiChatNative || null : null);
const appVer = () => (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev');

let lastToken = null;
let listenerBound = false;

export async function nativePushStatus() {
  const p = plugin();
  if (!p) return { supported: false, configured: false, granted: false, fullScreenIntent: true, batteryOptimized: false, token: null };
  try {
    const [perm, tok] = await Promise.all([
      p.getPermissionStatus().catch(() => ({ notifications: false, fullScreenIntent: true, batteryOptimized: false, firebaseConfigured: false })),
      p.getFcmToken().catch(() => ({ token: null, configured: false })),
    ]);
    return {
      supported: true,
      configured: !!(tok?.configured ?? perm?.firebaseConfigured),
      granted: !!perm?.notifications,
      fullScreenIntent: perm?.fullScreenIntent !== false,
      batteryOptimized: !!perm?.batteryOptimized,
      token: tok?.token || null,
    };
  } catch {
    return { supported: true, configured: false, granted: false, fullScreenIntent: true, batteryOptimized: false, token: null };
  }
}

export async function nativePushState() {
  const st = await nativePushStatus();
  if (!st.supported) return 'unsupported';
  if (!st.configured) return 'native-no-firebase';
  if (!st.granted) return 'off';
  return st.token ? 'on' : 'off';
}

export async function enableNativePush(api) {
  const p = plugin();
  if (!p) throw new Error('Không tìm thấy cầu nối Android.');
  const perm = await p.requestCallPermissions().catch(() => ({ notifications: false }));
  if (!perm?.notifications) throw new Error('Bạn chưa cấp quyền thông báo cho PiChat. Mở Cài đặt › Ứng dụng › PiChat › Thông báo để bật.');
  const res = await p.getFcmToken().catch(() => ({ token: null, configured: false }));
  if (!res?.configured) throw new Error('Bản APK này chưa gắn cấu hình Firebase (google-services.json). Tin nhắn/cuộc gọi khi mở app vẫn chạy bình thường.');
  if (!res?.token) throw new Error('Chưa lấy được mã thiết bị FCM. Kiểm tra kết nối mạng và thử lại.');
  lastToken = res.token;
  await api.registerNativePush({ platform: 'android', token: res.token, deviceName: res.deviceName || navigator.userAgent.slice(0, 120), appVersion: appVer() });
  return res.token;
}

export async function disableNativePush(api) {
  const p = plugin();
  let tok = lastToken;
  if (!tok && p) { try { tok = (await p.getFcmToken())?.token || null; } catch {} }
  if (tok) { try { await api.unregisterNativePush(tok); } catch {} }
  lastToken = null;
}

export async function refreshNativePush(api) {
  const p = plugin();
  if (!p) return false;
  if (!listenerBound && typeof p.addListener === 'function') {
    listenerBound = true;
    p.addListener('fcmToken', async (ev) => {
      if (!ev?.token) return;
      lastToken = ev.token;
      try { await api.registerNativePush({ platform: 'android', token: ev.token, deviceName: ev.deviceName || navigator.userAgent.slice(0, 120), appVersion: appVer() }); } catch {}
    });
  }
  try {
    const st = await nativePushStatus();
    if (!st.configured || !st.granted || !st.token) return false;
    lastToken = st.token;
    await api.registerNativePush({ platform: 'android', token: st.token, deviceName: navigator.userAgent.slice(0, 120), appVersion: appVer() });
    return true;
  } catch { return false; }
}

export function stopNativeRinging(callId) {
  try { plugin()?.stopRinging?.({ callId: callId || '' }); } catch {}
}

export function openBatterySettings() { try { plugin()?.openBatterySettings?.(); } catch {} }
export function openFullScreenIntentSettings() { try { plugin()?.openFullScreenIntentSettings?.(); } catch {} }
export function openNotificationSettings() { try { plugin()?.openNotificationSettings?.(); } catch {} }

export function initNativeAndroid({ openConv, onCallAction, onUpdateAvailable }) {
  if (!isNativeAndroid()) return;
  document.documentElement.classList.add('in-native-android');
  const p = plugin();
  if (!p) return;

  const dispatch = (act) => {
    if (!act) return;
    if (act.callId) { onCallAction?.(act); return; }
    if (act.conv) openConv?.(act.conv);
  };
  const drain = async () => {
    try { const act = await p.getLaunchAction(); if (act && (act.callId || act.conv)) dispatch(act); } catch {}
  };
  drain();
  if (typeof p.addListener === 'function') {
    p.addListener('nativeAction', (act) => dispatch(act));
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') drain(); });

  // Kiểm tra phiên bản web mới nhất để nhắc tải APK mới (vì APK nạp bundle cục bộ cho tốc độ mở nhanh)
  const checkUpdate = async () => {
    try {
      const cur = appVer().split('-')[0];
      const r = await fetch(LIVE_VERSION_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const latest = String(j.v || '').split('-')[0];
      if (latest && cur && latest !== cur && latest !== 'dev') onUpdateAvailable?.(latest);
    } catch {}
  };
  setTimeout(checkUpdate, 8000);
}
