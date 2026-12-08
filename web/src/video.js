// Ảnh bìa (poster) cho video: lấy 1 khung hình ở giây ~0,5–1, xuất WebP 640px. Tệp video gốc KHÔNG bị đụng tới.
// Dùng phần tử <video> ẩn (giải mã do trình duyệt), vẽ lên OffscreenCanvas nếu có. Không tạo được (vd. HEVC .mov trên trình duyệt không hỗ trợ) → null.
const at = (v, t) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('timeout')), 8000); v.onseeked = () => { clearTimeout(to); res(); }; v.currentTime = t; });
const loaded = (v) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('timeout')), 8000); v.onloadeddata = () => { clearTimeout(to); res(); }; v.onerror = () => { clearTimeout(to); rej(new Error('decode')); }; });
export async function makeVideoPoster(file, max = 640, q = 0.8) {
  const url = URL.createObjectURL(file); const v = document.createElement('video');
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await loaded(v);
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const t = dur ? Math.min(dur > 2 ? 0.8 : dur / 2, dur - 0.05) : 0;
    if (t > 0) await at(v, t);
    const W = v.videoWidth, H = v.videoHeight; if (!W || !H) return null;
    const s = Math.min(1, max / Math.max(W, H)), w = Math.round(W * s), h = Math.round(H * s);
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(v, 0, 0, w, h);
    let blob = cv.convertToBlob ? await cv.convertToBlob({ type: 'image/webp', quality: q }) : await new Promise((r) => cv.toBlob(r, 'image/webp', q));
    if (!blob || !blob.size) return null;
    return { blob, width: W, height: H, duration: dur };
  } catch { return null; }
  finally { v.removeAttribute('src'); try { v.load(); } catch {} URL.revokeObjectURL(url); }
}
export const isVideoAttachment = (a) => /^video\//.test(a?.mime || '') || /\.(mp4|m4v|webm|mov|ogv|3gp|mkv|avi)$/i.test(a?.name || '');
// Nhãn xem trước "[Video] 0:12" (thời lượng nếu biết). m có thể là tin đầy đủ (attachment) hoặc tin cuối trong danh sách hội thoại (file_name/file_mime/file_duration)
export function isVideoPreview(m) {
  if (!m || m.type !== 'file') return false;
  return isVideoAttachment(m.attachment) || /^video\//.test(m.file_mime || '') || /\.(mp4|m4v|webm|mov|ogv|3gp|mkv|avi)$/i.test(m.file_name || '');
}
export function videoLabel(m) {
  const d = Number(m?.attachment?.duration ?? m?.file_duration);
  if (!Number.isFinite(d) || d <= 0) return '[Video]';
  const t = Math.round(d), hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60, p2 = (n) => String(n).padStart(2, '0');
  return `[Video] ${hh ? hh + ':' + p2(mm) : mm}:${p2(ss)}`;
}
