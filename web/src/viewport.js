// Khung app bám đúng vùng nhìn thấy (visualViewport) để bàn phím không đẩy/trượt bố cục; chặn phóng to/kéo cả trang (ảnh trong trình xem vẫn zoom được).
export function initViewport(onChange) {
  const root = document.documentElement, vv = window.visualViewport;
  let last = Math.round(vv?.height || innerHeight);
  const sync = () => {
    const hgt = Math.round(vv?.height || innerHeight), top = Math.round(vv?.offsetTop || 0);
    root.style.setProperty('--app-h', hgt + 'px'); root.style.setProperty('--app-top', top + 'px');
    if ((window.scrollY || window.scrollX) && document.querySelector('.shell')) scrollTo(0, 0);
    if (hgt !== last) { const prev = last; last = hgt; onChange?.(hgt, prev); }
  };
  vv?.addEventListener('resize', sync); vv?.addEventListener('scroll', sync);
  addEventListener('resize', sync); addEventListener('orientationchange', () => setTimeout(sync, 250));
  const inViewer = (t) => !!t?.closest?.('.lightbox');
  document.addEventListener('gesturestart', (e) => { if (!inViewer(e.target)) e.preventDefault(); });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && !inViewer(e.target)) e.preventDefault(); }, { passive: false });
  sync();
}
