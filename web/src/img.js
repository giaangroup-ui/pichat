// Ảnh gửi đi giữ NGUYÊN BẢN (không nén, không đổi cỡ). Ở đây chỉ tạo thêm ảnh thu nhỏ 640px (WebP 0.8) lưu cạnh ảnh gốc
// để khung chat cuộn nhẹ; chạm vào ảnh sẽ mở bản gốc. Chạy trong worker (OffscreenCanvas), dự phòng luồng chính.
export const THUMB_SUFFIX = '.t.webp';
let worker = null, seq = 0; const waits = new Map();
function getWorker() {
  if (worker !== null) return worker;
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return (worker = false);
    worker = new Worker(new URL('./img-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waits.get(e.data.id); if (w) { waits.delete(e.data.id); e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data); } };
    worker.onerror = () => { waits.forEach((w) => w.reject(new Error('worker'))); waits.clear(); worker = false; };
  } catch { worker = false; }
  return worker;
}
async function mainThread(file, max, q) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
  let blob = await new Promise((r) => cv.toBlob(r, 'image/webp', q));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q));
  return { blob, width: bmp.width, height: bmp.height };
}
/** → { blob, width, height } (kích thước ảnh GỐC) hoặc null nếu không tạo được (vd. HEIC): khi đó chỉ gửi bản gốc. */
export async function makeThumb(file, max = 640, q = 0.8) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return null;
  try {
    const wk = getWorker();
    if (wk) { const id = ++seq; return await new Promise((resolve, reject) => { waits.set(id, { resolve, reject }); wk.postMessage({ id, file, max, q }); }); }
    return await mainThread(file, max, q);
  } catch { try { return await mainThread(file, max, q); } catch { return null; } }
}
