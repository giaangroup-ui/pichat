// Trợ lý Pi AI: bảng ✨ trong ô soạn tin (viết hay hơn, trau chuốt, làm thơ…) và khung chat riêng với AI.
// Khoá Gemini KHÔNG ở đây — chỉ gọi Edge Function pichat-ai bằng phiên đăng nhập; máy chủ quyết định ai được dùng.
import { h, toast } from './util.js';
import { ic } from './icons.js';

const NEED_TEXT = new Set(['better', 'polish', 'sweet', 'short', 'funny', 'fix', 'translate_en']);
const ACTIONS = [
  ['better', '✍️ Viết hay hơn'], ['polish', '🎩 Trau chuốt, lịch sự hơn'], ['sweet', '💗 Ngọt ngào, lãng mạn'], ['short', '✂️ Ngắn gọn'],
  ['funny', '😄 Vui vẻ, hài hước'], ['fix', '🔤 Sửa chính tả'], ['poem_lucbat', '📜 Làm thơ lục bát'], ['poem_free', '🌸 Làm thơ tự do'], ['translate_en', '🌐 Dịch sang tiếng Anh'],
];
export const aiError = (e) => {
  if (e?.name === 'AbortError') return '';
  if (e?.status === 429 || e?.code === 'rate_limited') return e.message || 'Bạn đã dùng hết lượt AI trong giờ này, thử lại sau nhé.';
  if (e?.status === 403) return 'Tính năng AI chỉ dành cho chủ dự án.';
  if (e?.status === 401) return 'Phiên đăng nhập hết hạn, hãy đăng nhập lại.';
  if (e?.status === 503 || e?.code === 'busy' || e?.code === 'unavailable') return e.message || 'AI đang bận hoặc hết hạn mức miễn phí, thử lại sau ít phút.';
  if (e?.name === 'TypeError') return 'Không kết nối được AI, kiểm tra mạng rồi thử lại.';
  return e?.message || 'AI đang bận, thử lại sau nhé.';
};
const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Đã sao chép'); } catch { toast('Không sao chép được'); } };

/** Bảng AI cho ô soạn tin. getText(): chữ đang soạn; getContext(): vài tin gần đây (chỉ gọi khi người dùng bật tuỳ chọn); onUse(text): đưa vào ô soạn (không tự gửi). */
export function openAiSheet({ api, getText, getContext, onUse }) {
  document.querySelector('.ai-bg')?.remove();
  const text = (getText() || '').trim();
  let ctl = null, last = null, result = '';
  const close = () => { ctl?.abort(); bg.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const prompt = h('input', { class: 'input ai-prompt', id: 'ai-prompt', placeholder: 'Nhờ AI viết… vd: bài thơ tặng vợ ngày sinh nhật', maxlength: 600, enterkeyhint: 'send', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); goPrompt(); } } });
  const ctxChk = h('input', { type: 'checkbox', id: 'ai-ctx' });
  const status = h('span', { class: 'ai-status muted sm' });
  const out = h('div', { class: 'ai-out', id: 'ai-out' });
  const bUse = h('button', { class: 'btn primary', id: 'ai-use', type: 'button', onclick: () => { if (!result.trim()) return; onUse(result.trim()); close(); } }, 'Dùng');
  const bAgain = h('button', { class: 'btn', id: 'ai-again', type: 'button', onclick: () => last && run(last, true) }, 'Viết lại');
  const bCopy = h('button', { class: 'btn', id: 'ai-copy', type: 'button', onclick: () => copy(result) }, 'Copy');
  const bCancel = h('button', { class: 'btn', id: 'ai-cancel', type: 'button', onclick: () => { ctl?.abort(); card.hidden = true; result = ''; } }, 'Huỷ');
  const card = h('div', { class: 'ai-card', id: 'ai-card', hidden: true }, out, h('div', { class: 'ai-actions' }, bUse, bAgain, bCopy, bCancel), status);
  const setBusy = (b) => { bUse.disabled = bAgain.disabled = bCopy.disabled = b || !result; sheet.classList.toggle('busy', b); };
  async function run(req, variant = false) {
    ctl?.abort(); ctl = new AbortController(); last = req; result = ''; card.hidden = false; out.textContent = ''; out.classList.add('streaming'); status.textContent = 'Pi AI đang viết…'; setBusy(true);
    const body = { ...req, variant };
    if (ctxChk.checked) { try { body.context = getContext?.() || []; } catch { /* bỏ qua */ } }
    try {
      const r = await api.aiStream(body, { signal: ctl.signal, onText: (_t, all) => { result = all; out.textContent = all; out.scrollTop = out.scrollHeight; } });
      result = (r.text || result).trim(); out.textContent = result; status.textContent = 'Xong. Bấm "Dùng" để đưa vào ô soạn tin — bạn vẫn bấm Gửi.';
    } catch (e) { const m = aiError(e); if (m) { status.textContent = ''; out.textContent = ''; out.append(h('span', { class: 'ai-err' }, m)); result = ''; } }
    out.classList.remove('streaming'); setBusy(false);
  }
  const go = (mode) => {
    if (NEED_TEXT.has(mode) && !text) { toast('Hãy gõ vài chữ vào ô soạn tin trước, rồi mở lại ✨'); prompt.focus(); return; }
    run({ mode, text });
  };
  function goPrompt() {
    const p = prompt.value.trim(); if (!p) { toast('Hãy ghi bạn muốn AI viết gì'); return; }
    // chỉ đính kèm chữ đang soạn khi yêu cầu nhắc tới nó ("câu này", "đoạn trên"…); còn lại AI viết mới theo đúng yêu cầu
    const refers = /(này|trên|đoạn|câu|tin nhắn|văn bản|bản gốc|đang soạn)/i.test(p);
    run({ mode: 'prompt', text: text && refers ? `${p}\n\nVăn bản tôi đang soạn: ${text}` : p });
  }
  const sheet = h('div', { class: 'ai-sheet', role: 'dialog', 'aria-label': 'Trợ lý Pi AI', id: 'ai-sheet' },
    h('header', {}, h('b', {}, ic('sparkle'), ' Pi AI'), h('button', { class: 'icon-btn', 'aria-label': 'Đóng', title: 'Đóng', onclick: close }, ic('x'))),
    text ? h('div', { class: 'ai-src' }, h('span', { class: 'muted sm' }, 'Văn bản của bạn'), h('div', { class: 'ai-src-t' }, text)) : h('div', { class: 'ai-src muted sm' }, 'Gõ vài chữ trong ô soạn tin để AI viết lại, hoặc nhờ AI viết mới bên dưới.'),
    h('div', { class: 'ai-chips' }, ...ACTIONS.map(([m, l]) => h('button', { class: 'ai-chip' + (NEED_TEXT.has(m) && !text ? ' dim' : ''), type: 'button', 'data-mode': m, onclick: () => go(m) }, l))),
    h('div', { class: 'ai-promptrow' }, prompt, h('button', { class: 'btn primary', id: 'ai-go', type: 'button', onclick: goPrompt }, 'Viết')),
    getContext ? h('label', { class: 'ai-ctxrow' }, ctxChk, h('span', {}, 'Cho AI xem vài tin nhắn gần đây trong cuộc trò chuyện này để hợp giọng (chỉ lần này)')) : null,
    card,
    h('p', { class: 'ai-note muted sm' }, 'Nội dung bạn gửi cho AI được xử lý bởi Google Gemini. AI chỉ gợi ý, không tự gửi tin.'));
  const bg = h('div', { class: 'ai-bg', id: 'ai-bg', onclick: (e) => e.target === bg && close() }, sheet);
  document.body.append(bg); document.addEventListener('keydown', esc);
  setTimeout(() => (text ? null : prompt.focus()), 50);
  return { close };
}

/** Khung chat riêng với Trợ lý Pi AI (lịch sử lưu trong bảng riêng, RLS theo người dùng). */
export function renderAiChat(host, { api, onBack, popMenu }) {
  const list = h('div', { class: 'msg-list ai-chat-list', id: 'ai-chat-list', role: 'log', 'aria-live': 'polite' });
  const input = h('textarea', { class: 'composer-input', id: 'ai-chat-input', rows: 1, placeholder: 'Nhắn cho Trợ lý Pi AI…', 'aria-label': 'Nhắn cho Trợ lý Pi AI', enterkeyhint: 'send' });
  const sendBtn = h('button', { class: 'icon-btn send-btn', id: 'ai-chat-send', 'aria-label': 'Gửi', title: 'Gửi', onclick: () => send() }, ic('send'));
  let hist = [], busy = false, ctl = null;
  const bubble = (role, text) => {
    const b = h('div', { class: 'bubble ai-b' + (role === 'user' ? ' mine' : '') }, h('div', { class: 'ai-b-t' }, text));
    const row = h('div', { class: 'msg ai-msg ' + (role === 'user' ? 'mine' : 'theirs') }, b);
    if (role !== 'user') b.append(h('button', { class: 'ai-copy-b', type: 'button', title: 'Sao chép', 'aria-label': 'Sao chép', onclick: () => copy(b.firstChild.textContent) }, ic('copy')));
    list.append(row); list.scrollTop = list.scrollHeight; return b.firstChild;
  };
  const autosize = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  async function send() {
    const t = input.value.trim(); if (!t || busy) return; busy = true; input.value = ''; autosize();
    bubble('user', t); const slot = bubble('assistant', ''); slot.classList.add('streaming');
    const before = hist.slice(-20);
    try {
      api.aiChatAdd('user', t).catch(() => {});
      ctl = new AbortController();
      const r = await api.aiStream({ mode: 'chat', text: t, history: before }, { signal: ctl.signal, onText: (_x, all) => { slot.textContent = all; list.scrollTop = list.scrollHeight; } });
      const ans = (r.text || '').trim(); slot.textContent = ans;
      hist.push({ role: 'user', content: t }, { role: 'assistant', content: ans }); api.aiChatAdd('assistant', ans).catch(() => {});
    } catch (e) { const m = aiError(e); if (m) { slot.textContent = ''; slot.append(h('span', { class: 'ai-err' }, m)); } }
    slot.classList.remove('streaming'); busy = false; input.focus();
  }
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth >= 700) { e.preventDefault(); send(); } });
  const head = h('header', { class: 'thread-head ai-head' },
    h('button', { class: 'icon-btn back-btn', 'aria-label': 'Quay lại', title: 'Quay lại', onclick: onBack }, ic('back')),
    h('div', { class: 'avatar ai-ava', style: '--s:40px' }, ic('sparkle')),
    h('div', { class: 'thread-title' }, h('b', {}, 'Trợ lý Pi AI'), h('span', { class: 'muted sm' }, 'Chỉ mình bạn thấy cuộc trò chuyện này · Google Gemini')),
    h('button', { class: 'icon-btn', 'aria-label': 'Tuỳ chọn', title: 'Tuỳ chọn', onclick: (e) => popMenu(e.currentTarget, [['trash', 'Xoá lịch sử trò chuyện', async () => { if (!confirm('Xoá toàn bộ lịch sử trò chuyện với Trợ lý Pi AI?')) return; try { await api.aiChatClear(); hist = []; list.replaceChildren(intro()); toast('Đã xoá lịch sử'); } catch (er) { toast(er.message); } }]]) }, ic('more')));
  const intro = () => h('div', { class: 'ai-intro' }, h('div', { class: 'ai-ava big' }, ic('sparkle')), h('h3', {}, 'Xin chào, mình là Pi AI'), h('p', { class: 'muted' }, 'Nhờ mình viết lời chúc, bài thơ, tin nhắn khó nói, hoặc hỏi bất cứ điều gì. Nội dung được xử lý bởi Google Gemini.'),
    h('div', { class: 'ai-sugg' }, ...['Viết bài thơ lục bát tặng vợ ngày sinh nhật', 'Soạn lời xin lỗi chân thành gửi bạn', 'Viết tin nhắn chúc mừng năm mới cho đối tác'].map((s) => h('button', { class: 'ai-chip', type: 'button', onclick: () => { input.value = s; autosize(); input.focus(); } }, s))));
  const composer = h('footer', { class: 'composer ai-composer' }, h('div', { class: 'composer-row' }, input, sendBtn));
  host.replaceChildren(head, list, composer);
  list.append(intro());
  api.aiChatHistory().then((rows) => {
    if (!rows.length) return; hist = rows.map((r) => ({ role: r.role, content: r.content })); list.replaceChildren(...[]);
    rows.forEach((r) => bubble(r.role, r.content)); list.scrollTop = list.scrollHeight;
  }).catch(() => {});
  return { destroy() { ctl?.abort(); } };
}
