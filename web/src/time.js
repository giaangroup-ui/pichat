// Giờ hiển thị: luôn theo múi giờ của máy người xem (anh ở Asia/Ho_Chi_Minh). Dữ liệu lưu timestamptz (UTC) từ máy chủ.
const pad = (n) => String(n).padStart(2, '0');
const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** số ngày lịch (theo giờ máy người xem) từ d đến now: 0 = hôm nay, 1 = hôm qua */
export const calendarDaysAgo = (iso, now = Date.now()) => Math.round((dayStart(new Date(now)) - dayStart(new Date(iso))) / 864e5);
export const dmy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
/** "HH:mm:ss, dd/mm/yyyy" — mốc thời gian đầy đủ để đối chiếu */
export function exactStamp(iso) { if (!iso) return ''; const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}, ${dmy(d)}`; }
/** dấu ngày giữa các tin: Hôm nay / Hôm qua / Thứ X, dd/mm/yyyy */
export function dayLabelFull(iso) {
  const d = new Date(iso), ago = calendarDaysAgo(iso);
  if (ago === 0) return 'Hôm nay';
  if (ago === 1) return 'Hôm qua';
  return `${WD[d.getDay()]}, ${dmy(d)}`;
}
/** trạng thái truy cập kiểu Zalo. iso = mốc hoạt động cuối (đã lấy max(last_seen, tin cuối của họ)) */
export function presenceText(iso, online, now = Date.now()) {
  if (online) return 'Đang hoạt động';
  if (!iso) return 'Ngoại tuyến';
  const s = (now - new Date(iso)) / 1000;
  if (s < 120) return 'Vừa truy cập';
  if (s < 3600) return `Truy cập ${Math.floor(s / 60)} phút trước`;
  const ago = calendarDaysAgo(iso, now);
  if (ago === 0) return `Truy cập ${Math.floor(s / 3600)} giờ trước`;
  if (ago === 1) return 'Truy cập hôm qua';
  return `Truy cập ${ago} ngày trước`;
}
