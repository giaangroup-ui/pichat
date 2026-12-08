// Tạo ảnh thu nhỏ (thumbnail) ngoài luồng chính; ảnh gốc KHÔNG bị nén hay đổi, chỉ ảnh thu nhỏ để bong bóng chat nhẹ
self.onmessage = async (e) => {
  const { id, file, max, q } = e.data;
  try {
    const bmp = await createImageBitmap(file);
    const W = bmp.width, H = bmp.height, scale = Math.min(1, max / Math.max(W, H));
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const cv = new OffscreenCanvas(w, h);
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); bmp.close?.();
    let blob = await cv.convertToBlob({ type: 'image/webp', quality: q });
    if (blob.type !== 'image/webp') blob = await cv.convertToBlob({ type: 'image/jpeg', quality: q });
    self.postMessage({ id, blob, width: W, height: H });
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
