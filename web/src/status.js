// Chấm màu trạng thái (kiểu Zalo): đỏ = gấp, vàng = bình thường, xanh = an nhiên bình an
export const DOT_COLORS = { red: '#e53935', yellow: '#fbc02d', green: '#43a047' };
export const DOT_LABELS = { red: 'Gấp: có tin khẩn cấp, được nhắc tên hoặc cuộc gọi nhỡ', yellow: 'Có tin nhắn chưa đọc', green: 'Không có gì chưa đọc — an nhiên bình an' };
const PREF = 'pichat-dot';
export const dotEnabled = () => { try { return localStorage.getItem(PREF) !== 'off'; } catch { return true; } };
export const setDotEnabled = (on) => { try { localStorage.setItem(PREF, on ? 'on' : 'off'); } catch { /* bỏ qua */ } };
const muted = (c, now) => !!c.muted_until && new Date(c.muted_until) > now;

/**
 * convs: danh sách hội thoại của người dùng (unread, urgent_unread, mention_unread, missed_calls, muted_until, hidden, marked_unread).
 * Trả về { level: 'red'|'yellow'|'green', count } — count = số tin chưa đọc được tính (hội thoại đã tắt thông báo không tính, trừ khi được @nhắc).
 */
export function statusOf(convs, { activeId = null, now = Date.now() } = {}) {
  let red = false, count = 0;
  for (const c of convs || []) {
    if (c.hidden || c.is_self || c.id === activeId) continue;
    const unread = c.unread || 0;
    const mention = c.mention_unread || 0;
    const urgent = c.urgent_unread || 0, missed = c.missed_calls || 0;
    if (mention > 0 || (unread > 0 && (urgent > 0 || missed > 0))) red = true;
    if (muted(c, now)) { count += mention; continue; }
    count += unread || (c.marked_unread ? 1 : 0);
  }
  return { level: red ? 'red' : count > 0 ? 'yellow' : 'green', count };
}

/** mức của một hội thoại trong danh sách: 'red' | 'yellow' | null */
export function convLevel(c, { activeId = null, now = Date.now() } = {}) {
  if (!c || c.id === activeId || c.hidden) return null;
  const unread = c.unread || 0;
  if ((c.mention_unread || 0) > 0 || (unread > 0 && ((c.urgent_unread || 0) > 0 || (c.missed_calls || 0) > 0))) return 'red';
  if (muted(c, now)) return null;
  return unread > 0 || c.marked_unread ? 'yellow' : null;
}
