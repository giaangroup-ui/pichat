// Phím tắt iOS "Pi AI": quản lý token cá nhân (chỉ chủ) + hướng dẫn cài từng bước kèm hình minh hoạ.
// Token gốc chỉ hiện trong app này (và lưu trên chính máy này để bấm "Chép" lại); DB chỉ giữ SHA-256. Không bao giờ ghi log.
import { h, toast } from './util.js';
import { ic } from './icons.js';
import { exactStamp } from './time.js';

const LS = 'pichat-ai-shortcut-token';
const MENU = ['Viết hay hơn', 'Trau chuốt', 'Ngọt ngào', 'Ngắn gọn', 'Vui vẻ', 'Sửa chính tả', 'Thơ lục bát', 'Thơ tự do', 'Dịch sang tiếng Anh', 'Yêu cầu riêng'];
const local = () => { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; } };

/** Một "thẻ hành động" giả lập giao diện Phím tắt để minh hoạ từng bước. */
const act = (title, ...rows) => h('div', { class: 'sc-act' }, h('div', { class: 'sc-act-t' }, title), ...rows.map((r) => (typeof r === 'string' ? h('div', { class: 'sc-act-r' }, r) : r)));
const pill = (t, cls = '') => h('span', { class: 'sc-pill ' + cls }, t);
const row = (k, ...v) => h('div', { class: 'sc-act-r' }, h('span', { class: 'sc-k' }, k), ...v);
const li = (k, ...v) => h('div', { class: 'sc-act-r sc-li' }, h('span', { class: 'sc-k' }, k), ...v);

export function shortcutPanel({ api, copyText }) {
  const root = h('div', { class: 'sc-panel', id: 'sc-panel' });
  let tokens = [], fresh = null, loading = true, busy = false;
  const cp = async (t, what) => { if (!t) return; toast((await copyText(t)) ? `Đã chép ${what}` : 'Không chép được, hãy giữ ngón tay để chép thủ công'); };
  async function load() { try { tokens = await api.aiTokens(); } catch (e) { toast('Không tải được danh sách token: ' + e.message); } loading = false; draw(); }
  async function create() {
    if (busy) return; busy = true; draw();
    try { const r = await api.aiTokenCreate('iPhone'); fresh = r.token; localStorage.setItem(LS, JSON.stringify({ id: r.id, token: r.token })); await load(); } catch (e) { toast(e.message || 'Không tạo được token'); }
    busy = false; draw();
  }
  async function revoke(t) {
    if (!confirm('Thu hồi token này? Phím tắt đang dùng token này sẽ ngừng hoạt động.')) return;
    try { await api.aiTokenRevoke(t.id); if (local()?.id === t.id) { localStorage.removeItem(LS); fresh = null; } await load(); toast('Đã thu hồi token'); } catch (e) { toast(e.message); }
  }
  const tok = () => fresh || local()?.token || '';
  function step(n, title, desc, ...cards) { return h('div', { class: 'sc-step' }, h('div', { class: 'sc-n' }, n), h('div', { class: 'sc-body' }, h('b', {}, title), h('p', {}, desc), h('div', { class: 'sc-cards' }, ...cards))); }
  function draw() {
    const mine = local(); const active = tokens.filter((t) => !t.revoked_at);
    const T = tok();
    root.replaceChildren(
      h('p', { class: 'muted sm' }, 'Dùng AI ngay trong Zalo hay bất kỳ ứng dụng nào: bôi đen chữ → Chia sẻ → "Pi AI" → chọn kiểu → dán kết quả. Phím tắt gọi máy chủ PiChat bằng token cá nhân bên dưới (chỉ chủ dự án tạo được; dùng chung 30 lượt AI mỗi giờ với nút ✨).'),
      h('section', { class: 'sc-sec' }, h('h4', {}, '1. Token của bạn'),
        fresh ? h('div', { class: 'sc-fresh' }, h('div', { class: 'sc-warn' }, '⚠️ Token chỉ hiện ở đây. Đừng gửi cho ai, đừng dán vào chat. Mất thì thu hồi và tạo lại.'), h('code', { class: 'sc-token', id: 'sc-token' }, fresh)) : null,
        h('div', { class: 'sc-btns' },
          h('button', { class: 'btn primary', id: 'sc-create', disabled: busy || active.length >= 5, onclick: create }, busy ? 'Đang tạo…' : 'Tạo token mới'),
          h('button', { class: 'btn', id: 'sc-copy-token', disabled: !T, onclick: () => cp(T, 'token') }, ic('copy'), ' Chép token'),
          h('button', { class: 'btn', id: 'sc-copy-auth', disabled: !T, onclick: () => cp('Bearer ' + T, 'giá trị Authorization') }, ic('copy'), ' Chép "Bearer …"')),
        !T && active.length ? h('p', { class: 'muted sm' }, 'Token cũ không lưu lại trên máy này (máy chủ chỉ giữ dấu vân tay). Muốn chép lại hãy tạo token mới.') : null,
        loading ? h('p', { class: 'muted sm' }, 'Đang tải…') : tokens.length ? h('div', { class: 'sc-list' }, ...tokens.map((t) => h('div', { class: 'sc-tok' + (t.revoked_at ? ' off' : ''), 'data-id': t.id },
          h('div', { class: 'sc-tok-i' }, h('b', {}, t.label, mine?.id === t.id ? ' · máy này' : ''), h('span', { class: 'muted sm' }, 'Tạo ' + exactStamp(t.created_at)), h('span', { class: 'muted sm' }, t.revoked_at ? 'Đã thu hồi ' + exactStamp(t.revoked_at) : t.last_used_at ? 'Dùng lần cuối ' + exactStamp(t.last_used_at) : 'Chưa dùng')),
          t.revoked_at ? null : h('button', { class: 'btn sm danger', 'data-revoke': t.id, onclick: () => revoke(t) }, 'Thu hồi')))) : h('p', { class: 'muted sm' }, 'Chưa có token nào.')),
      h('section', { class: 'sc-sec' }, h('h4', {}, '2. Thông số cần chép vào Phím tắt'),
        h('div', { class: 'sc-kv' }, h('span', { class: 'sc-k' }, 'URL'), h('code', { class: 'sc-code' }, api.aiShortcutUrl), h('button', { class: 'btn sm', id: 'sc-copy-url', onclick: () => cp(api.aiShortcutUrl, 'URL') }, 'Chép')),
        h('div', { class: 'sc-kv' }, h('span', { class: 'sc-k' }, 'Phương thức'), h('code', { class: 'sc-code' }, 'POST')),
        h('div', { class: 'sc-kv' }, h('span', { class: 'sc-k' }, 'Tiêu đề'), h('code', { class: 'sc-code' }, 'Authorization = Bearer ' + (T ? '••••' + T.slice(-4) : '<token>')))),
      h('section', { class: 'sc-sec', id: 'sc-guide' }, h('h4', {}, '3. Cài phím tắt (làm một lần, khoảng 5 phút)'),
        h('p', { class: 'muted sm' }, 'Apple không cho tạo sẵn phím tắt có ký số từ máy chủ, nên bạn dựng tay theo các thẻ dưới đây (hình minh hoạ mô phỏng ứng dụng Phím tắt). Tên hành động bằng tiếng Anh ghi trong ngoặc nếu iPhone để tiếng Anh.'),
        step(1, 'Tạo phím tắt mới', 'Mở ứng dụng Phím tắt → dấu + → đặt tên "Pi AI". Bấm biểu tượng (i) → bật "Hiện trong Bảng chia sẻ" → "Loại đầu vào" chỉ để "Văn bản" (Text).',
          act('Chi tiết phím tắt', row('Tên', pill('Pi AI')), row('Hiện trong Bảng chia sẻ', pill('BẬT', 'on')), row('Loại đầu vào', pill('Văn bản')))),
        step(2, 'Tạo biến "YeuCau" rỗng', 'Thêm hành động "Văn bản" (Text), để trống → thêm "Đặt biến" (Set Variable) tên YeuCau.',
          act('Văn bản (Text)', h('div', { class: 'sc-empty' }, '(để trống)')), act('Đặt biến (Set Variable)', row('Biến', pill('YeuCau', 'var')))),
        step(3, 'Danh sách kiểu viết', 'Thêm "Danh sách" (List) rồi gõ đúng 10 mục sau (mỗi mục một dòng, đúng chính tả):',
          act('Danh sách (List)', ...MENU.map((m, i) => li(i + 1, m)))),
        step(4, 'Chọn kiểu', 'Thêm "Chọn từ danh sách" (Choose from List), lời nhắc "Pi AI muốn làm gì?" → thêm "Đặt biến" tên Kieu.',
          act('Chọn từ danh sách (Choose from List)', row('Lời nhắc', pill('Pi AI muốn làm gì?'))), act('Đặt biến (Set Variable)', row('Biến', pill('Kieu', 'var')))),
        step(5, 'Nếu chọn "Yêu cầu riêng" thì hỏi thêm', 'Thêm "Nếu" (If): Kieu → "là" (is) → "Yêu cầu riêng". Bên trong: "Hỏi nhập" (Ask for Input), kiểu Văn bản, câu hỏi "Bạn muốn AI viết gì?" → "Đặt biến" YeuCau. Rồi "Kết thúc Nếu".',
          act('Nếu (If)', row('Kieu', pill('là'), pill('Yêu cầu riêng'))), act('Hỏi nhập (Ask for Input)', row('Câu hỏi', pill('Bạn muốn AI viết gì?'))), act('Đặt biến (Set Variable)', row('Biến', pill('YeuCau', 'var'))), act('Kết thúc Nếu (End If)')),
        step(6, 'Gọi AI', 'Thêm "Lấy nội dung của URL" (Get Contents of URL). Dán URL ở mục 2 → bấm mũi tên "Hiện thêm" (Show More): Phương thức POST; Tiêu đề thêm Authorization = Bearer <token> (dùng nút "Chép Bearer …"); Nội dung yêu cầu: JSON, thêm 3 trường kiểu Văn bản như hình.',
          act('Lấy nội dung của URL (Get Contents of URL)', row('URL', pill('dán URL ở mục 2')), row('Phương thức', pill('POST')), row('Tiêu đề', pill('Authorization'), pill('Bearer …', 'var')), row('Nội dung yêu cầu', pill('JSON')),
            li('mode', pill('Kieu', 'var')), li('text', pill('Đầu vào phím tắt', 'var')), li('prompt', pill('YeuCau', 'var')))),
        step(7, 'Lấy kết quả và chép vào bảng nhớ tạm', 'Thêm "Lấy giá trị từ điển" (Get Dictionary Value): lấy giá trị của khoá "text" trong Nội dung URL → thêm "Sao chép vào bảng nhớ tạm" (Copy to Clipboard).',
          act('Lấy giá trị từ điển (Get Dictionary Value)', row('Lấy', pill('Giá trị'), h('span', {}, ' của khoá '), pill('text')), row('Trong', pill('Nội dung URL', 'var'))), act('Sao chép vào bảng nhớ tạm (Copy to Clipboard)')),
        step(8, 'Báo cho bạn biết', 'Thêm "Lấy giá trị từ điển" khoá "notice" trong Nội dung URL → thêm "Hiển thị thông báo" (Show Notification) với nội dung là giá trị đó.',
          act('Lấy giá trị từ điển (Get Dictionary Value)', row('Lấy', pill('Giá trị'), h('span', {}, ' của khoá '), pill('notice'))), act('Hiển thị thông báo (Show Notification)', row('Nội dung', pill('Giá trị từ điển', 'var')))),
        step(9, 'Dùng thử', 'Trong Zalo: bôi đen chữ đang gõ → Chia sẻ… → "Pi AI" → chọn kiểu. Đợi vài giây, có thông báo "Đã chép kết quả" → quay lại ô soạn, giữ → Dán.',
          act('Zalo → Chia sẻ', row('1', h('span', {}, 'Bôi đen chữ')), row('2', h('span', {}, 'Chia sẻ… → Pi AI')), row('3', h('span', {}, 'Chọn kiểu viết')), row('4', h('span', {}, 'Thông báo → quay lại Zalo → Dán')))),
        h('p', { class: 'muted sm' }, 'Gặp lỗi? Thông báo sẽ ghi rõ: token sai/đã thu hồi, hết 30 lượt trong giờ, hoặc AI đang bận. Khi lỗi, bảng nhớ tạm vẫn giữ chữ gốc của bạn. Nội dung được xử lý bởi Google Gemini.')));
  }
  draw(); load();
  return root;
}
