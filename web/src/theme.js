// Giao diện sáng/tối (mặc định tối như Zalo PC dark), lưu trong localStorage
export const getTheme = () => localStorage.getItem('pichat-theme') || 'dark';
export function applyTheme(t = getTheme()) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#1a1b1e' : '#0444fc');
}
export function setTheme(t) { localStorage.setItem('pichat-theme', t); applyTheme(t); }
