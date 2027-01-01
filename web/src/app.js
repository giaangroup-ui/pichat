import { $, h, esc, avatar, groupAvatar, hhmm, dayLabel, dayKey, shortTime, lastSeenText, fmtDur, fmtSize, toast, linkify } from './util.js';
import { ic } from './icons.js';
import { passwordField } from './pwfield.js';
import { viError, fmtPhone, normalizeVnPhone } from './util.js';
import { pendingInvite, clearInvite, inviteLink, inviteText, qrSvg, copyText } from './invite.js';
import { stickerPanel } from './zalo/panel.js';
import { stickerUrl, STICKER_PACKS } from './zalo/stickers.js';
import { pinDialog } from './zalo/pin.js';
import { fold } from './zalo/emoji.js';
import { EFFECTS, fxEnabled, setFxEnabled, wasPlayed, markPlayed, looksLoving } from './effects.js';
import { getTheme, setTheme } from './theme.js';
import { pushState, enablePush, disablePush, refreshPush, setBadge, isIOS, isStandalone, closeCallNotice } from './push.js';
import { statusOf as dotStatusOf, convLevel, dotEnabled, setDotEnabled, DOT_LABELS } from './status.js';
import { setFavicon } from './favicon.js';
import { SOUNDS, SLOTS, getSoundPrefs, setSoundPrefs, setCustomSound, customName, playSound, stopSound, setMuteUntil, isMuted as soundMuted } from './sounds.js';
import { setIncomingRing } from './sound.js';
import { makeVideoPoster, isVideoAttachment, isVideoPreview, videoLabel } from './video.js';
import { presenceText, exactStamp } from './time.js';
import { openAiSheet, renderAiChat } from './ai.js';
import { shortcutPanel } from './ai-shortcut.js';
import { isDesktop, sendStatus, sendNewMessage, initDesktop, showDownload, DOWNLOAD_URL } from './desktop.js';
import { isNativeAndroid, showAndroidDownload, ANDROID_APK_URL, nativePushStatus, initNativeAndroid, openBatterySettings, openFullScreenIntentSettings, openNotificationSettings } from './native.js';

const REACTS = ['❤️', '👍', '😆', '😮', '😭', '😡'];
const MAX_UPLOAD = 50 * 1048576;
const FOREVER = '9999-12-31T00:00:00.000Z';
const QUICK_DEFAULT = ['Ok anh/chị nhé', 'Em đã nhận, cảm ơn!', 'Đang bận, lát em gọi lại nhé', 'Em đang trên đường tới', 'Gửi giúp em file nhé'];
const isTouch = () => innerWidth < 700 || (innerWidth < 900 && matchMedia('(hover: none)').matches);
const stickerName = (id) => STICKER_PACKS.flatMap((p) => p.items).find((s) => s.id === id)?.name || 'Sticker';

export const THUMB_SUFFIX = '.t.webp';
export function startApp(api, root, user) {
  const S = { me: null, convs: [], contacts: [], online: new Set(), active: null, msgs: new Map(), reads: new Map(), tab: 'chats', reply: null, typing: new Map(), profiles: new Map(), filter: '', typingCh: null,
    listTab: 'all', category: 'all', reactions: new Map(), starred: new Map(), pinned: new Map(), unlocked: new Set(), hasPin: null, side: false, csearch: null, srTab: 'all', srMsgs: null, contactsView: 'friends', polls: new Map(),
    notif: { enabled: true, preview: true, sound: true, calls: true, groups: true }, pushOn: false };
  // call.js nạp lười (ra khỏi gói khởi động); tạo ngay sau khi app sẵn sàng để cuộc gọi đến vẫn đổ chuông kịp
  let callsP = null;
  const callMgr = () => (callsP ||= import('./call.js').then((m) => m.createCallManager(api, { profileOf, onLog: (conv, meta) => api.sendMessage(conv, { type: 'call_log', meta }).then(onMessage).catch(() => {}) })));
  const calls = { start: (...a) => callMgr().then((c) => c.start(...a)), onCallRow: (r) => callMgr().then((c) => c.onCallRow(r)), hangup: () => callsP?.then((c) => c.hangup()) };
  const unsub = [];
  window.__pichat = { S, api };

  // ───────────────────────── dữ liệu ─────────────────────────
  async function profileOf(id) {
    if (S.profiles.has(id)) return S.profiles.get(id);
    const [p] = await api.profiles([id]); if (p) S.profiles.set(id, p); return p;
  }
  const cacheProfiles = (list) => list.forEach((p) => p && S.profiles.set(p.id, { ...S.profiles.get(p.id), ...p }));
  const convById = (id) => S.convs.find((c) => c.id === id);
  const others = (c) => (c?.members || []).filter((m) => m.id !== S.me.id);
  const convTitle = (c) => (c.is_self ? 'Cloud của tôi' : c.type === 'group' ? c.title || 'Nhóm' : others(c)[0]?.display_name || 'Người dùng');
  const cloudAva = (size) => h('div', { class: 'avatar cloud-ava', style: `--s:${size}px` }, ic('cloud'));
  const convAvatar = (c, size) => (c.is_self ? cloudAva(size) : c.type === 'group' ? groupAvatar(c.members, size) : avatar(others(c)[0], size, S.online.has(others(c)[0]?.id)));
  const nameOf = (id) => (id === S.me.id ? 'Bạn' : S.profiles.get(id)?.display_name || 'Thành viên');
  const isMuted = (c) => !!c?.muted_until && new Date(c.muted_until) > Date.now();
  const listed = (c) => c.id === S.active || ((!c.hidden || S.unlocked.has(c.id)) && !(c.cleared_at && !c.last_message));
  const unreadOf = (c) => (c.id === S.active ? 0 : c.unread || 0);
  const totalUnread = () => S.convs.reduce((n, c) => n + (c.hidden ? 0 : unreadOf(c)), 0);

  let convTimer;
  const BOOT = 'pichat-boot-v1';
  // bộ nhớ đệm tin nhắn của các hội thoại đã mở: mở lại app / quay lại từ nền thì hiện ngay từ cache, rồi tải bù tin mới
  const MSGCACHE = 'pichat-msgs-v1';
  let msgCacheTimer;
  const readMsgCache = () => { try { const b = JSON.parse(localStorage.getItem(MSGCACHE) || 'null'); return b && b.uid === user?.id && b.msgs && typeof b.msgs === 'object' ? b.msgs : null; } catch { return null; } };
  const saveMsgCache = () => { clearTimeout(msgCacheTimer); msgCacheTimer = setTimeout(() => { try {
    const ids = [...new Set([S.active, ...S.convs.map((c) => c.id)].filter((id) => id && S.msgs.has(id)))].slice(0, 12);
    const msgs = {}; for (const id of ids) msgs[id] = (S.msgs.get(id) || []).filter((m) => !m._pending).slice(-40);
    localStorage.setItem(MSGCACHE, JSON.stringify({ uid: S.me.id, msgs }));
  } catch { /* hết chỗ lưu: bỏ qua */ } }, 800); };
  const readBoot = () => { try { const b = JSON.parse(localStorage.getItem(BOOT) || 'null'); return b && b.uid === user?.id && b.me && Array.isArray(b.convs) ? b : null; } catch { return null; } };
  let bootTimer;
  const saveBoot = () => { clearTimeout(bootTimer); bootTimer = setTimeout(() => { try { localStorage.setItem(BOOT, JSON.stringify({ uid: S.me.id, me: S.me, convs: S.convs.filter((c) => !c.hidden).slice(0, 40).map((c) => ({ ...c, last_message: c.last_message && !c.last_message._pending ? c.last_message : null })) })); } catch {} }, 1500); };
  async function loadConvs(pre) {
    S.convs = await (pre || api.listConversations());
    S.convs.forEach((c) => cacheProfiles(c.members));
    if (S.me) saveBoot();
    sortConvs();
    renderList(); renderBadges();
    if (S.active) { renderThreadHead(); if (S.side) renderSide(); }
  }
  const sortConvs = () => S.convs.sort((a, b) => (b.pinned_at || '').localeCompare(a.pinned_at || '') || (b.last_message_at || '').localeCompare(a.last_message_at || ''));
  const reloadConvs = () => { clearTimeout(convTimer); convTimer = setTimeout(() => { convLast = Date.now(); loadConvs().catch(() => {}); }, 120); };
  // sự kiện realtime (mỗi tin nhắn kéo theo cập nhật hội thoại/đã đọc): tối đa 1 lần tải lại mỗi 2,5 giây thay vì mỗi tin
  let convLast = 0, soonTimer;
  const reloadConvsSoon = () => { if (soonTimer) return; soonTimer = setTimeout(() => { soonTimer = 0; convLast = Date.now(); loadConvs().catch(() => {}); }, Math.max(150, 2500 - (Date.now() - convLast))); };
  // vẽ lại danh sách/huy hiệu/tiêu đề tab gộp theo khung hình (tab ẩn thì chạy ngay để tiêu đề và huy hiệu vẫn cập nhật)
  let chromeRaf = 0;
  const runChrome = () => { chromeRaf = 0; renderList(); renderBadges(); const u = totalUnread(); document.title = u ? `(${u}) PiChat` : 'PiChat'; };
  const queueChrome = () => { if (chromeRaf) return; if (document.hidden) runChrome(); else chromeRaf = requestAnimationFrame(runChrome); };
  async function loadContacts() { S.contacts = await api.listContacts(); cacheProfiles(S.contacts.map((c) => c.profile)); renderBadges(); if (S.tab === 'contacts') renderList(); }
  async function setPrefs(c, patch, msg) {
    Object.assign(c, patch); sortConvs(); renderList(); renderBadges(); if (S.active === c.id) { renderThreadHead(); if (S.side) renderSide(); }
    try { await api.setConvPrefs(c.id, patch); if (msg) toast(msg); } catch (e) { toast(viError(e)); reloadConvs(); }
  }

  // ───────────────────────── khung ─────────────────────────
  const tabs = [['chats', 'chat', 'Tin nhắn'], ['contacts', 'contacts', 'Danh bạ'], ['me', 'user', 'Cá nhân']];
  const wide = () => innerWidth >= 900;
  const goTab = (id) => {
    const was = S.tab; S.tab = id; if (S.active && !wide()) location.hash = '';
    renderList(); renderTabs(); if (id === 'contacts') loadContacts();
    if (wide() && was === 'contacts' && id !== 'contacts') { if (S.active && convById(S.active)) showConv(S.active); else renderEmptyThread(); }
  };
  const tabBtn = (id, icon, label) => h('button', { class: 'tab', 'data-tab': id, 'aria-label': label, title: label, onclick: () => goTab(id) }, ic(icon), h('span', { class: 'tab-lbl' }, label), h('b', { class: 'tab-badge', hidden: true }));
  const shell = h('div', { class: 'shell' },
    h('nav', { class: 'rail' },
      h('button', { class: 'rail-ava', id: 'rail-ava', title: 'Thông tin tài khoản', 'aria-label': 'Thông tin tài khoản', onclick: () => goTab('me') }),
      ...tabs.slice(0, 2).map((t) => tabBtn(...t)),
      h('div', { class: 'grow' }),
      h('button', { class: 'tab', id: 'rail-cloud', title: 'Cloud của tôi', 'aria-label': 'Cloud của tôi', onclick: openSelf }, ic('cloud')),
      h('button', { class: 'tab', id: 'rail-gear', title: 'Cài đặt', 'aria-label': 'Cài đặt', onclick: (e) => gearMenu(e) }, ic('gear'))),
    h('section', { class: 'pane-list', id: 'list' }),
    h('section', { class: 'pane-thread', id: 'thread' }),
    h('aside', { class: 'pane-side', id: 'side', hidden: true }),
    h('nav', { class: 'bottom-tabs' }, ...tabs.map((t) => tabBtn(...t))));
  root.replaceChildren(shell);
  const listEl = $('#list', shell), threadEl = $('#thread', shell), sideEl = $('#side', shell);

  function renderTabs() { shell.querySelectorAll('.tab[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab)); }
  const dotEl = (level, cls = '', n = 0) => h('i', { class: `sdot ${level} ${cls}`, 'data-level': level, 'aria-label': DOT_LABELS[level], title: DOT_LABELS[level] }, n > 0 && level !== 'green' ? (n > 99 ? '99+' : String(n)) : null);
  function renderBadges() {
    const unread = totalUnread();
    const st = dotStatusOf(S.convs, { activeId: S.active }), on = dotEnabled();
    S.status = st;
    sendStatus(st.level, st.count);
    setBadge(st.level === 'green' ? 0 : st.count);
    setFavicon(st.level, st.count, on);
    const cnt = on && st.level !== 'green' ? st.count : unread;
    document.title = cnt ? `(${cnt}) PiChat` : 'PiChat';
    const req = S.contacts.filter((c) => c.incoming && c.status === 'pending').length;
    shell.querySelectorAll('.tab[data-tab]').forEach((b) => {
      const chats = b.dataset.tab === 'chats';
      const n = chats ? (on && st.level !== 'green' ? st.count : unread) : b.dataset.tab === 'contacts' ? req : 0;
      const bd = b.querySelector('.tab-badge'); bd.hidden = !n; bd.textContent = n > 99 ? '99+' : n;
      bd.classList.toggle('sdot-badge', on && chats && !!n); bd.dataset.level = on && chats ? st.level : '';
    });
    const ava = $('#rail-ava', shell);
    ava.replaceChildren(...[avatar(S.me, 44), on && st.level === 'green' ? dotEl('green', 'ava-dot') : null].filter(Boolean));
  }

  // ───────────────────────── menu nổi / sheet ─────────────────────────
  function popMenu(anchor, items, { header = null, cls = '' } = {}) {
    document.querySelector('.ctx-menu')?.remove();
    const sheet = isTouch();
    const menu = h('div', { class: 'ctx-menu ' + cls + (sheet ? ' sheet' : ''), role: 'menu' }, header,
      ...items.filter(Boolean).map((it) => (it === '-' ? h('div', { class: 'menu-sep' }) : h('button', { role: 'menuitem', class: it[3] || '', 'data-act': it[1], onclick: () => { menu.remove(); bgx?.remove(); it[2](); } }, it[0] ? ic(it[0]) : null, h('span', {}, it[1]), it[4] ? h('span', { class: 'menu-check' }, ic('check')) : null))));
    let bgx = null;
    if (sheet) { bgx = h('div', { class: 'sheet-bg', onclick: () => { menu.remove(); bgx.remove(); } }); document.body.append(bgx); }
    document.body.append(menu);
    if (!sheet) {
      const r = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor?.currentTarget?.getBoundingClientRect?.() || { left: anchor?.clientX || 100, right: anchor?.clientX || 100, top: anchor?.clientY || 100, bottom: anchor?.clientY || 100 };
      const mw = menu.offsetWidth, mh = menu.offsetHeight;
      let x = Math.min(innerWidth - mw - 8, Math.max(8, r.left)), y = r.bottom + 4;
      if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 4);
      menu.style.left = x + 'px'; menu.style.top = y + 'px';
    }
    const off = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); bgx?.remove(); removeEventListener('pointerdown', off, true); } };
    setTimeout(() => addEventListener('pointerdown', off, true), 0);
    addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { menu.remove(); bgx?.remove(); removeEventListener('keydown', esc); } });
    return menu;
  }
  function longPress(el, fn) {
    let t = null, x = 0, y = 0;
    el.addEventListener('touchstart', (e) => { const p = e.touches[0]; x = p.clientX; y = p.clientY; clearTimeout(t); t = setTimeout(() => { t = null; el.__lp = Date.now(); navigator.vibrate?.(15); fn(e); }, 480); }, { passive: true });
    el.addEventListener('touchmove', (e) => { const p = e.touches[0]; if (Math.hypot(p.clientX - x, p.clientY - y) > 10) clearTimeout(t); }, { passive: true });
    el.addEventListener('touchend', () => clearTimeout(t));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (Date.now() - (el.__lp || 0) > 800) fn(e); });
  }

  // ───────────────────────── cài đặt (bánh răng) ─────────────────────────
  function gearMenu(e) {
    popMenu(e.currentTarget, [
      ['user', 'Thông tin tài khoản', () => goTab('me')],
      ['gear', 'Cài đặt', openSettings],
      ['data', 'Dữ liệu', openData],
      ['globe', 'Ngôn ngữ', openLanguage],
      ['help', 'Hỗ trợ', openHelp],
      '-',
      ['logout', 'Đăng xuất', async () => { if (confirm('Đăng xuất khỏi PiChat trên thiết bị này?')) await api.signOut(); }, 'danger'],
      ['power', 'Thoát', quitApp],
    ], { cls: 'gear-menu' });
  }
  function quitApp() {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (standalone) { window.close(); setTimeout(() => toast('Hãy vuốt/đóng cửa sổ PiChat để thoát (vẫn giữ đăng nhập).'), 300); }
    else toast('Đóng thẻ trình duyệt để thoát — PiChat vẫn giữ đăng nhập cho lần sau.');
  }
  // ───── Thông báo (cài đặt đồng bộ máy chủ + thiết bị) ─────
  // ───── Trợ lý Pi AI (chỉ chủ dự án; quyền do máy chủ quyết định) ─────
  const aiOn = () => !!S.ai?.allowed;
  function syncAi() { document.querySelectorAll('.ai-btn').forEach((b) => { b.hidden = !aiOn(); }); if (S.tab === 'chats' && !S.filter) renderChats(); else if (S.tab === 'me') renderMe(); }
  function openAiShortcut() { if (aiOn()) modal('Phím tắt Pi AI cho iPhone', shortcutPanel({ api, copyText }), (close) => [h('button', { class: 'btn primary', onclick: close }, 'Xong')]).classList.add('sc-modal'); }
  function aiContext() { const c = convById(S.active); return (S.msgs.get(S.active) || []).filter((m) => m.type === 'text' && m.body && !m.recalled_at).slice(-10).map((m) => ({ me: m.sender_id === S.me.id, name: m.sender_id === S.me.id ? 'Tôi' : nameOf(m.sender_id), text: m.body })); }
  function openAi() {
    if (!aiOn()) return;
    openAiSheet({ api, getText: () => T.input?.value || '', getContext: S.active ? aiContext : null, onUse: (t) => { T.input.value = t; autosize(true); updateSendBtn(); updateFxSuggest(); T.input.focus(); T.input.setSelectionRange(t.length, t.length); toast('Đã đưa vào ô soạn tin. Bấm Gửi khi bạn ưng ý.'); } });
  }
  let aiChat = null;
  function showAi() {
    if (!aiOn()) { location.hash = ''; return; }
    S.typingCh?.close(); S.typingCh = null; S.active = null; setSide(false); document.body.classList.add('in-thread');
    aiChat?.destroy(); aiChat = renderAiChat(threadEl, { api, onBack: () => { location.hash = ''; }, popMenu });
    renderList();
  }
  function aiSection() {
    if (!aiOn()) return null;
    return h('div', { class: 'set-sec', id: 'ai-sec' }, h('h4', {}, 'Trợ lý Pi AI'),
      h('p', { class: 'muted sm' }, 'Nút ✨ trong ô soạn tin giúp viết hay hơn, trau chuốt, làm thơ… Nội dung bạn gửi cho AI được xử lý bởi Google Gemini (chỉ khi bạn bấm). Tính năng này chỉ dành cho chủ dự án, tối đa 30 lượt mỗi giờ.'));
  }
  function presenceSection() {
    const on = S.me?.show_activity !== false;
    return h('div', { class: 'set-sec', id: 'presence-sec' }, h('h4', {}, 'Trạng thái truy cập'),
      h('label', { class: 'switch-row' }, h('span', { class: 'sw-txt' }, h('b', {}, 'Hiện trạng thái truy cập'), h('span', { class: 'muted sm' }, 'Cho bạn bè biết bạn đang hoạt động hoặc lần cuối truy cập. Khi tắt, người khác chỉ thấy tên bạn, không thấy "Đang hoạt động" hay lần cuối truy cập.')),
        h('input', { type: 'checkbox', class: 'switch', id: 'presence-toggle', checked: on, onchange: async (e) => {
          const v = e.target.checked;
          try { await api.updateProfile({ show_activity: v }); S.me.show_activity = v; toast(v ? 'Đã bật trạng thái truy cập' : 'Đã ẩn trạng thái truy cập'); } catch (er) { e.target.checked = !v; toast(viError(er)); }
        } })));
  }
  function fxSection() {
    return h('div', { class: 'set-sec', id: 'fx-sec' }, h('h4', {}, 'Hiệu ứng'),
      h('label', { class: 'switch-row' }, h('span', { class: 'sw-txt' }, h('b', {}, 'Hiện hiệu ứng tin nhắn'), h('span', { class: 'muted sm' }, 'Màn hình ngả hồng, nụ hôn, hoa… khi nhận tin mà người gửi chọn kèm hiệu ứng (mỗi tin chỉ chạy một lần, chạm để bỏ qua). Máy bật "Giảm chuyển động" thì chỉ đổi màu nhẹ.')),
        h('input', { type: 'checkbox', class: 'switch', id: 'fx-toggle', checked: fxEnabled(), onchange: (e) => setFxEnabled(e.target.checked) })));
  }
  function notifySection(redraw) {
    const sec = h('div', { class: 'set-sec', id: 'notify-sec' }, h('h4', {}, 'Thông báo'));
    const dev = h('div', { class: 'notify-dev' }, h('span', { class: 'muted sm' }, 'Đang kiểm tra thiết bị…'));
    const sw = (key, label, sub, disabled = false) => h('label', { class: 'switch-row' + (disabled ? ' disabled' : '') },
      h('span', { class: 'sw-txt' }, h('b', {}, label), sub ? h('span', { class: 'muted sm' }, sub) : null),
      h('input', { type: 'checkbox', class: 'switch', id: 'ns-' + key, checked: !!S.notif[key], disabled, onchange: async (e) => {
        const v = e.target.checked; S.notif[key] = v; redraw?.();
        try { await api.setNotifySettings({ [key]: v }); } catch (er) { S.notif[key] = !v; toast('Không lưu được: ' + viError(er)); redraw?.(); }
      } }));
    const off = !S.notif.enabled;
    sec.append(dev,
      sw('enabled', 'Thông báo tin nhắn mới', 'Báo khi có tin nhắn tới (kể cả khi đóng app nếu đã bật trên thiết bị)'),
      sw('preview', 'Hiện nội dung tin nhắn', S.notif.preview ? 'Hiện "Tên: nội dung" trong thông báo' : 'Chỉ hiện "Bạn có tin nhắn mới"', off),
      sw('groups', 'Thông báo tin nhắn nhóm', 'Tắt thì nhóm chỉ báo khi có người @nhắc bạn', off),
      sw('sound', 'Âm thanh thông báo', null),
      soundSection(redraw),
      sw('calls', 'Thông báo cuộc gọi đến và cuộc gọi nhỡ', 'Báo cuộc gọi khi đóng app'),
      h('div', { class: 'dot-legend', id: 'dot-legend' }, h('b', {}, 'Chấm màu trạng thái'),
        ...[['red', 'Đỏ — gấp: có tin khẩn cấp, được @nhắc tên (kể cả @All) hoặc cuộc gọi nhỡ chưa xem'],
            ['yellow', 'Vàng — bình thường: có tin nhắn chưa đọc'],
            ['green', 'Xanh — an nhiên bình an: không có gì chưa đọc']].map(([lv, t]) => h('div', { class: 'dot-legend-row' }, h('i', { class: 'sdot ' + lv }), h('span', { class: 'sm' }, t))),
        h('p', { class: 'muted sm' }, 'Hiện trên biểu tượng tab trình duyệt (kèm số) và trong app. Biểu tượng app đã cài trên Windows/Android/iPhone do hệ điều hành tự tô màu huy hiệu, app không đổi màu được.')),
      h('label', { class: 'switch-row' }, h('span', { class: 'sw-txt' }, h('b', {}, 'Hiện chấm màu trạng thái')),
        h('input', { type: 'checkbox', class: 'switch', id: 'dot-toggle', checked: dotEnabled(), onchange: (e) => { setDotEnabled(e.target.checked); renderBadges(); renderList(); } })),
      isNativeAndroid() ? h('div', { class: 'row wrap', id: 'android-perm-tools' },
        h('button', { class: 'btn sm', id: 'android-battery-btn', onclick: () => openBatterySettings() }, 'Tắt tối ưu pin (nhận tin/gọi ngay)'),
        h('button', { class: 'btn sm', id: 'android-fsi-btn', onclick: () => openFullScreenIntentSettings() }, 'Bật gọi toàn màn hình khi khoá máy'),
        h('button', { class: 'btn sm', id: 'android-notif-btn', onclick: () => openNotificationSettings() }, 'Cài đặt thông báo Android')) : null,
      h('p', { class: 'muted sm' }, 'Tắt thông báo từng trò chuyện: chuột phải (hoặc nhấn giữ) vào trò chuyện → Tắt thông báo (1 giờ, 4 giờ, 8 giờ, đến khi mở lại).'));
    (async () => {
      const st = await pushState(); S.pushOn = st === 'on';
      const btn = (id, label, cls, fn) => h('button', { class: 'btn sm ' + cls, id, onclick: async (e) => { e.target.disabled = true; try { await fn(); } catch (er) { toast(er.message || viError(er)); } e.target.disabled = false; redraw?.(); } }, label);
      const line = (txt, cls = '') => h('p', { class: 'sm notify-state ' + cls }, txt);
      if (st === 'on') dev.replaceChildren(line('✅ Thiết bị này đang nhận thông báo, kể cả khi đóng PiChat.', 'ok'), h('div', { class: 'row wrap' },
        btn('push-test', 'Gửi thông báo thử', '', async () => { const r = await api.testPush(); toast(r?.sent ? 'Đã gửi — xem thông báo trên thiết bị' : r?.demo ? 'Chế độ demo: không gửi thật' : 'Chưa gửi được, thử bật lại thông báo'); }),
        btn('push-off', 'Tắt trên thiết bị này', '', async () => { await disablePush(api); S.pushOn = false; toast('Đã tắt thông báo trên thiết bị này'); })));
      else if (st === 'ios-install') dev.replaceChildren(line('📱 iPhone/iPad: để nhận thông báo khi đóng app, mở PiChat bằng Safari → bấm nút Chia sẻ → "Thêm vào MH chính", rồi mở PiChat từ màn hình chính và bật thông báo ở đây (cần iOS 16.4 trở lên).', 'warn'));
      else if (st === 'denied') dev.replaceChildren(line('🚫 Trình duyệt đang chặn thông báo của PiChat. Bấm biểu tượng ổ khoá cạnh địa chỉ trang (hoặc Cài đặt trang web) → Thông báo → Cho phép, rồi tải lại.', 'warn'));
      else if (st === 'native-no-firebase') dev.replaceChildren(line('⚠️ App Android chưa gắn cấu hình Firebase (google-services.json) nên thông báo đẩy nền chưa bật. Tin nhắn & cuộc gọi khi mở app vẫn chạy realtime.', 'warn'));
      else if (st === 'unsupported') dev.replaceChildren(line('Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome / Edge / Safari mới.', 'warn'));
      else dev.replaceChildren(line('Thiết bị này chưa bật thông báo đẩy — chưa nhận được tin khi đóng app.'),
        btn('push-on', 'Bật thông báo trên thiết bị này', 'primary', async () => { await enablePush(api); S.pushOn = true; toast('Đã bật thông báo trên thiết bị này'); }));
      if (isIOS()) dev.append(h('p', { class: 'muted sm', id: 'ios-limit' }, 'iPhone: cuộc gọi đến hiện bằng thông báo kèm âm báo mặc định của iOS, không đổ chuông liên tục như cuộc gọi thường (PWA không dùng được CallKit). Hãy bật Cài đặt › Thông báo › PiChat (Cho phép thông báo, Âm thanh, Màn hình khoá) và tắt chế độ Tập trung / Không làm phiền. Khi đang mở PiChat thì có màn hình gọi và chuông trong app.'));
    })();
    return sec;
  }
  function soundSection(redraw) {
    const p = getSoundPrefs();
    const box = h('div', { class: 'snd-sec', id: 'snd-sec' }, h('b', {}, 'Chọn âm báo'), h('p', { class: 'muted sm' }, 'Mỗi loại một âm để nhận biết nhanh (giống Zalo). Có thể dùng tệp .mp3/.wav của bạn.'));
    const row = (slot) => {
      const file = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.ogg,.m4a', hidden: true, id: 'snd-file-' + slot, onchange: async (e) => {
        try { const n = await setCustomSound(slot, e.target.files[0]); toast('Đã dùng tệp: ' + n); redraw?.(); playSound(slot, { force: true }); } catch (er) { toast(er.message); } e.target.value = ''; } });
      const sel = h('select', { class: 'select snd-select', id: 'snd-' + slot, 'aria-label': 'Âm cho ' + SLOTS[slot], onchange: (e) => {
        const v = e.target.value;
        if (v === 'custom-pick') { e.target.value = getSoundPrefs()[slot]; file.click(); return; }
        setSoundPrefs({ [slot]: v }); if (v !== 'off') playSound(slot, { force: true });
      } }, h('option', { value: 'off' }, 'Tắt'), ...SOUNDS.map((x) => h('option', { value: x.id }, x.name)),
        customName(slot) ? h('option', { value: 'custom' }, 'Tệp của tôi: ' + customName(slot)) : null,
        h('option', { value: 'custom-pick' }, 'Chọn tệp của tôi (.mp3, .wav)…'));
      sel.value = p[slot] === 'custom' && !customName(slot) ? 'pichat' : p[slot];
      return h('div', { class: 'snd-row' }, h('span', { class: 'snd-lbl sm' }, SLOTS[slot]), sel,
        h('button', { class: 'btn sm snd-test', id: 'snd-test-' + slot, type: 'button', onclick: () => playSound(slot, { force: true }) }, 'Nghe thử'), file);
    };
    const vlab = h('span', { class: 'muted sm', id: 'snd-volume-val' }, Math.round(p.volume * 100) + '%');
    box.append(row('urgent'), row('normal'), row('call'),
      h('div', { class: 'snd-row' }, h('span', { class: 'snd-lbl sm' }, 'Âm lượng'),
        h('input', { type: 'range', class: 'snd-volume', id: 'snd-volume', min: 0, max: 100, step: 5, value: Math.round(p.volume * 100), 'aria-label': 'Âm lượng',
          oninput: (e) => { setSoundPrefs({ volume: e.target.value / 100 }); vlab.textContent = e.target.value + '%'; }, onchange: () => playSound('normal', { force: true }) }), vlab),
    );
    if (soundMuted()) box.append(h('p', { class: 'sm notify-state warn' }, 'Đang tắt tiếng tạm thời từ khay hệ thống của app Windows.'));
    return box;
  }
  function androidSection() {
    if (isNativeAndroid()) return h('div', { class: 'set-sec', id: 'android-sec' }, h('h4', {}, 'PiChat cho Android'),
      h('p', { class: 'muted sm' }, 'Bạn đang dùng ứng dụng PiChat Android native. Nếu có bản mới, tải file APK để cập nhật trực tiếp.'),
      h('a', { class: 'btn sm', id: 'download-android-upd', href: ANDROID_APK_URL, rel: 'noopener' }, 'Tải bản APK mới nhất'));
    if (!showAndroidDownload()) return null;
    return h('div', { class: 'set-sec', id: 'android-sec' }, h('h4', {}, 'PiChat cho Android'),
      h('p', { class: 'muted sm' }, 'Cài ứng dụng Android native để mở nhanh hơn, nhận thông báo tin nhắn và cuộc gọi đến toàn màn hình kể cả khi khoá máy.'),
      h('a', { class: 'btn primary', id: 'download-android', href: ANDROID_APK_URL, rel: 'noopener', download: '' }, 'Tải app Android'));
  }
  function desktopSection() {
    if (isDesktop()) return h('div', { class: 'set-sec', id: 'desktop-sec' }, h('h4', {}, 'PiChat cho Windows'),
      h('p', { class: 'muted sm' }, 'Bạn đang dùng app PiChat cho Windows. Biểu tượng ở góc phải thanh Taskbar nháy và kêu khi có tin; bấm X để thu xuống khay, chuột phải biểu tượng để Tắt tiếng 1 giờ / Thoát.'));
    if (!showDownload()) return null;
    return h('div', { class: 'set-sec', id: 'desktop-sec' }, h('h4', {}, 'PiChat cho Windows'),
      h('p', { class: 'muted sm' }, 'Cài app để có biểu tượng PiChat ở góc phải thanh Taskbar: nháy và phát âm báo khi có tin, chấm đỏ/vàng/xanh, tự mở cùng Windows, tự cập nhật.'),
      h('a', { class: 'btn primary', id: 'download-win', href: DOWNLOAD_URL, rel: 'noopener', download: '' }, 'Tải PiChat cho Windows'),
      h('p', { class: 'muted sm' }, 'Windows 10/11 · miễn phí. Lần đầu mở, nếu Windows hiện "Windows đã bảo vệ máy tính của bạn", bấm "Thông tin bổ sung" → "Vẫn chạy".'));
  }
  async function loadNotify() { try { S.notif = await api.getNotifySettings(); } catch { /* giữ mặc định */ } }
  async function ensurePinState() { if (S.hasPin === null) { try { S.hasPin = await api.hasPin(); } catch { S.hasPin = false; } } return S.hasPin; }
  async function openSettings() {
    await ensurePinState();
    const keepDays = await api.retentionDays().catch(() => 90);
    const body = h('div', { class: 'settings' });
    const draw = () => body.replaceChildren(
      h('div', { class: 'set-sec' }, h('h4', {}, 'Giao diện'),
        h('div', { class: 'seg', id: 'theme-seg' }, ...[['light', 'sun', 'Sáng'], ['dark', 'moon', 'Tối']].map(([v, i, l]) => h('button', { class: 'seg-btn' + (getTheme() === v ? ' on' : ''), 'data-theme': v, onclick: () => { setTheme(v); draw(); } }, ic(i), l)))),
      h('div', { class: 'set-sec' }, h('h4', {}, 'Trò chuyện ẩn'),
        h('p', { class: 'muted sm' }, S.hasPin ? 'Đã đặt mã PIN. Trò chuyện ẩn chỉ mở được khi tìm đúng tên và nhập mã PIN.' : 'Chưa đặt mã PIN. Đặt mã để ẩn các trò chuyện riêng tư.'),
        h('div', { class: 'row wrap' },
          S.hasPin ? h('button', { class: 'btn sm', id: 'pin-change', onclick: () => changePinFlow(draw) }, 'Đổi mã PIN') : h('button', { class: 'btn sm primary', id: 'pin-set', onclick: () => setPinFlow(draw) }, 'Đặt mã PIN'),
          S.hasPin ? h('button', { class: 'btn sm danger', id: 'pin-reset', onclick: () => resetPinFlow(draw) }, 'Quên mã PIN — cài lại') : null)),
      notifySection(draw),
      presenceSection(),
      fxSection(),
      ...[aiSection(), androidSection(), desktopSection()].filter(Boolean),
      h('div', { class: 'set-sec', id: 'retention-note' }, h('h4', {}, 'Lưu trữ tệp'),
        h('p', { class: 'muted sm' }, `Ảnh, video, tệp và tin nhắn thoại trong trò chuyện được lưu ${keepDays} ngày, sau đó tự động xoá (tin nhắn chữ vẫn giữ). Cloud của tôi lưu vĩnh viễn.`)),
      h('p', { class: 'muted sm center' }, `PiChat · phiên bản ${__APP_VERSION__}`));
    draw();
    modal('Cài đặt', body, (close) => [h('button', { class: 'btn primary', onclick: close }, 'Xong')]);
  }
  function openData() {
    modal('Dữ liệu', h('div', { class: 'settings' },
      h('p', { class: 'muted sm' }, 'Tin nhắn, ảnh và tệp được lưu an toàn trên máy chủ PiChat (Singapore) và đồng bộ giữa các thiết bị khi bạn đăng nhập.'),
      h('button', { class: 'menu-item', onclick: () => { document.querySelector('.modal-bg')?.remove(); openSelf(); } }, ic('cloud'), 'Mở Cloud của tôi (lưu & đồng bộ file giữa các thiết bị)'),
      h('button', { class: 'menu-item', onclick: async () => { try { for (const k of await caches.keys()) await caches.delete(k); } catch {} toast('Đã xoá bộ nhớ đệm, đang tải lại…'); setTimeout(() => location.reload(), 600); } }, ic('trash'), 'Xoá bộ nhớ đệm trên thiết bị này (không mất tin nhắn)')),
    (close) => [h('button', { class: 'btn', onclick: close }, 'Đóng')]);
  }
  function openLanguage() {
    modal('Ngôn ngữ', h('div', { class: 'settings' },
      h('button', { class: 'menu-item on' }, ic('check'), 'Tiếng Việt (đang dùng)'),
      h('button', { class: 'menu-item', onclick: () => toast('Tiếng Anh sẽ có ở bản sau') }, ic('globe'), 'English (sắp có)')),
    (close) => [h('button', { class: 'btn', onclick: close }, 'Đóng')]);
  }
  function openHelp() {
    modal('Hỗ trợ', h('div', { class: 'settings' },
      h('p', {}, h('b', {}, 'Mẹo dùng nhanh')),
      h('ul', { class: 'help-list' },
        h('li', {}, 'Rê chuột vào tin nhắn (hoặc nhấn giữ trên điện thoại) để Trả lời, Chuyển tiếp, Ghim, Thu hồi, Xoá phía tôi.'),
        h('li', {}, 'Bấm biểu tượng 👍 ở góc tin nhắn để thả cảm xúc.'),
        h('li', {}, 'Trong nhóm, gõ @ để nhắc tên thành viên hoặc @All.'),
        h('li', {}, 'Ẩn trò chuyện: chuột phải vào trò chuyện → Ẩn trò chuyện. Mở lại: tìm đúng tên rồi nhập mã PIN.')),
      h('p', { class: 'muted sm' }, `Phiên bản ${__APP_VERSION__}. Cần giúp đỡ? Nhắn cho quản trị PiChat.`)),
    (close) => [h('button', { class: 'btn', onclick: close }, 'Đóng')]);
  }

  // ───────────────────────── mã PIN ─────────────────────────
  function setPinFlow(done, then) {
    let first = null;
    const d = pinDialog({ title: 'Đặt mã PIN', sub: 'Nhập mã PIN gồm 4 số để bảo vệ trò chuyện ẩn', onSubmit: async (pin) => {
      if (!first) { first = pin; d.close(); const d2 = pinDialog({ title: 'Nhập lại mã PIN', sub: 'Nhập lại mã PIN để xác nhận', onSubmit: async (p2) => {
        if (p2 !== first) return 'Hai mã PIN không khớp';
        const ok = await api.setPin(p2); if (!ok) return 'Không đặt được mã PIN';
        S.hasPin = true; toast('Đã đặt mã PIN'); done?.(); then?.(); return true;
      } }); return true; }
      return true;
    } });
  }
  function changePinFlow(done) {
    pinDialog({ title: 'Nhập mã PIN hiện tại', onSubmit: async (old) => {
      let okOld; try { okOld = await api.verifyPin(old); } catch (e) { return /locked/.test(e.message) ? 'Sai quá nhiều lần, thử lại sau 5 phút' : viError(e); }
      if (!okOld) return 'Mã PIN không đúng';
      setTimeout(() => pinDialog({ title: 'Nhập mã PIN mới', onSubmit: async (p) => { const ok = await api.setPin(p, old); if (!ok) return 'Không đổi được mã PIN'; toast('Đã đổi mã PIN'); done?.(); return true; } }), 50);
      return true;
    } });
  }
  async function resetPinFlow(done) {
    if (!confirm('Cài đặt lại mã PIN?\n\nCác trò chuyện đang ẩn sẽ bị XOÁ LỊCH SỬ ở phía bạn (người khác không bị ảnh hưởng) và hiện trở lại danh sách khi có tin mới.')) return;
    try { const n = await api.resetPin(); S.hasPin = false; S.unlocked.clear(); toast(n ? `Đã cài lại — đã xoá lịch sử ${n} trò chuyện ẩn` : 'Đã xoá mã PIN'); await loadConvs(); done?.(); setPinFlow(done); } catch (e) { toast(viError(e)); }
  }
  async function hideConv(c) {
    if (!(await ensurePinState())) {
      toast('Hãy đặt mã PIN để ẩn trò chuyện');
      return setPinFlow(null, () => hideConv(c));
    }
    S.unlocked.delete(c.id);
    await setPrefs(c, { hidden: true, pinned_at: null }, 'Đã ẩn trò chuyện. Tìm đúng tên và nhập mã PIN để mở lại.');
    if (S.active === c.id) location.hash = '';
  }
  function openHidden(c) {
    pinDialog({ title: 'Nhập mã PIN để mở trò chuyện', sub: convTitle(c),
      extra: h('p', { class: 'pin-forgot' }, 'Quên mã PIN? ', h('button', { class: 'link', type: 'button', onclick: () => { document.querySelector('.pin-bg')?.remove(); resetPinFlow(); } }, 'Bạn phải cài đặt lại mã.')),
      onSubmit: async (pin) => {
        let ok; try { ok = await api.verifyPin(pin); } catch (e) { return /locked/.test(e.message) ? 'Sai quá nhiều lần, thử lại sau 5 phút' : viError(e); }
        if (!ok) return 'Mã PIN không đúng';
        S.unlocked.add(c.id); S.filter = ''; renderList(); openConv(c.id); return true;
      } });
  }

  // ───────────────────────── danh sách ─────────────────────────
  const iconBtn = (name, label, on, cls = '') => h('button', { class: 'icon-btn ' + cls, 'aria-label': label, title: label, onclick: on }, ic(name));
  function renderList() {
    renderTabs();
    if (S.tab === 'chats') return renderChats();
    if (S.tab === 'contacts') return renderContacts();
    return renderMe();
  }
  function preview(c) {
    const m = c.last_message; if (!m) return c.is_self ? 'Lưu và đồng bộ dữ liệu giữa các thiết bị' : 'Bắt đầu trò chuyện';
    const who = m.sender_id === S.me.id && !c.is_self ? 'Bạn: ' : c.type === 'group' && m.type !== 'system' ? `${nameOf(m.sender_id)}: ` : '';
    if (m.recalled_at) return who + 'Tin nhắn đã được thu hồi';
    if (m.type === 'image') return who + '[Hình ảnh]';
    if (m.type === 'sticker') return who + '[Sticker]';
    if (m.type === 'poll') return who + '[Bình chọn] ' + (m.body || '');
    if (m.type === 'reminder') return who + '[Nhắc hẹn] ' + (m.body || '');
    if (m.type === 'note') return who + '[Ghi chú] ' + (m.body || '');
    if (isVideoPreview(m)) return who + videoLabel(m);
    if (m.type === 'file') return who + `[File] ${m.file_name || ''}`;
    if (m.type === 'voice') return who + '[Tin nhắn thoại]';
    if (m.type === 'system') return `${nameOf(m.sender_id)} ${m.body}`;
    if (m.type === 'call_log') { const k = m.meta?.kind === 'video' ? 'video' : 'thoại'; return m.meta?.status === 'ended' ? `Cuộc gọi ${k} · ${fmtDur(m.meta.duration)}` : m.sender_id === S.me.id ? `Cuộc gọi ${k} đi` : `Cuộc gọi ${k} nhỡ`; }
    if (m.meta?.contact) return who + `[Danh thiếp] ${m.meta.contact.display_name}`;
    return who + (m.body || '');
  }
  const mentionedMe = (m) => (m?.meta?.mentions || []).some((x) => x.id === S.me.id || x.id === 'all');
  function convMenu(e, c) {
    const pinned = !!c.pinned_at, muted = isMuted(c);
    popMenu(e.currentTarget || e, [
      [pinned ? 'pin' : 'pin', pinned ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại', () => setPrefs(c, { pinned_at: pinned ? null : new Date().toISOString() }, pinned ? 'Đã bỏ ghim' : 'Đã ghim lên đầu')],
      unreadOf(c) || c.marked_unread ? ['check', 'Đánh dấu đã đọc', () => { c.unread = 0; clearDotCounts(c); setPrefs(c, { marked_unread: false }); api.mark(c.id, true).catch(() => {}); }] : ['unread', 'Đánh dấu chưa đọc', () => setPrefs(c, { marked_unread: true })],
      muted ? ['bell', 'Bật thông báo', () => setPrefs(c, { muted_until: null }, 'Đã bật thông báo')] : ['bellOff', 'Tắt thông báo', () => muteMenu(e, c)],
      c.hidden ? ['eye', 'Bỏ ẩn trò chuyện', () => setPrefs(c, { hidden: false }, 'Đã bỏ ẩn trò chuyện')] : ['eyeOff', 'Ẩn trò chuyện', () => hideConv(c)],
      '-',
      ['trash', 'Xoá hội thoại', () => clearConv(c), 'danger'],
    ], { header: h('div', { class: 'menu-head' }, convTitle(c)) });
  }
  function muteMenu(e, c) {
    const until = (ms) => new Date(Date.now() + ms).toISOString();
    setTimeout(() => popMenu(e.currentTarget || e, [
      [null, 'Trong 1 giờ', () => setPrefs(c, { muted_until: until(3600e3) }, 'Đã tắt thông báo 1 giờ')],
      [null, 'Trong 4 giờ', () => setPrefs(c, { muted_until: until(4 * 3600e3) }, 'Đã tắt thông báo 4 giờ')],
      [null, 'Trong 8 giờ', () => setPrefs(c, { muted_until: until(8 * 3600e3) }, 'Đã tắt thông báo 8 giờ')],
      [null, 'Đến 8 giờ sáng', () => { const d = new Date(); d.setHours(8, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); setPrefs(c, { muted_until: d.toISOString() }, 'Đã tắt thông báo đến 8:00'); }],
      [null, 'Cho đến khi được mở lại', () => setPrefs(c, { muted_until: FOREVER }, 'Đã tắt thông báo')],
    ], { header: h('div', { class: 'menu-head' }, 'Tắt thông báo') }), 0);
  }
  async function clearConv(c) {
    if (!confirm(`Xoá hội thoại "${convTitle(c)}"?\n\nToàn bộ lịch sử trò chuyện sẽ bị xoá ở phía bạn. Người khác vẫn giữ tin nhắn.`)) return;
    await setPrefs(c, { cleared_at: new Date().toISOString(), pinned_at: null, marked_unread: false }, 'Đã xoá hội thoại');
    c.last_message = null; c.unread = 0; clearDotCounts(c);
    if (S.active === c.id) { S.msgs.set(c.id, []); S.pinned.set(c.id, []); location.hash = ''; }
    renderList();
  }

  function convItem(c) {
    const unread = unreadOf(c);
    const typing = [...(S.typing.get(c.id)?.keys() || [])];
    const tagged = c.last_message && mentionedMe(c.last_message) && unread;
    const el = h('div', { class: 'conv-item' + (c.id === S.active ? ' on' : '') + (unread || c.marked_unread ? ' unread' : ''), role: 'listitem', tabindex: 0, 'data-conv': c.id, onclick: (e) => { if (!e.target.closest('.conv-more')) openConv(c.id); }, onkeydown: (e) => e.key === 'Enter' && openConv(c.id) },
      convAvatar(c, 48),
      h('div', { class: 'conv-main' },
        h('div', { class: 'conv-top' }, h('span', { class: 'conv-name' }, convTitle(c)), dotEnabled() && convLevel(c, { activeId: S.active }) === 'red' ? dotEl('red', 'conv-dot') : null, h('span', { class: 'conv-time' }, c.last_message ? shortTime(c.last_message.created_at) : '')),
        h('div', { class: 'conv-bottom' },
          h('span', { class: 'conv-prev' + (typing.length ? ' typing' : '') }, tagged ? h('b', { class: 'tag-me' }, '[Nhắc đến bạn] ') : null, typing.length ? 'Đang soạn tin…' : preview(c)),
          c.pinned_at ? h('span', { class: 'conv-flag', title: 'Đã ghim' }, ic('pin')) : null,
          isMuted(c) ? h('span', { class: 'conv-flag', title: 'Đã tắt thông báo' }, ic('bellOff')) : null,
          unread ? h('b', { class: 'badge' + (isMuted(c) ? ' muted' : '') + (dotEnabled() && convLevel(c, { activeId: S.active }) ? ' lv-' + convLevel(c, { activeId: S.active }) : '') }, unread > 99 ? '99+' : unread) : c.marked_unread ? h('b', { class: 'badge dot', 'aria-label': 'Chưa đọc' }) : null)),
      h('button', { class: 'conv-more', 'aria-label': 'Tuỳ chọn hội thoại', title: 'Thêm', onclick: (e) => { e.stopPropagation(); convMenu(e, c); } }, ic('more')));
    longPress(el, (e) => convMenu(e.touches ? el : e, c));
    return el;
  }

  function listTop() {
    const search = h('input', { class: 'search', id: 'conv-search', type: 'search', placeholder: 'Tìm kiếm', value: S.filter, 'aria-label': 'Tìm kiếm', autocomplete: 'off',
      oninput: (e) => { S.filter = e.target.value; S.srMsgs = null; const pos = e.target.selectionStart; renderChats(); const i = $('#conv-search', listEl); i?.focus(); i?.setSelectionRange(pos, pos); scheduleMsgSearch(); },
      onkeydown: (e) => { if (e.key === 'Escape') { S.filter = ''; renderChats(); } } });
    return h('header', { class: 'list-top' },
      h('div', { class: 'search-wrap' }, ic('search'), search, S.filter ? h('button', { class: 'search-x', 'aria-label': 'Xoá tìm kiếm', onclick: () => { S.filter = ''; renderChats(); } }, ic('x')) : null),
      iconBtn('userPlus', 'Thêm bạn', () => { S.tab = 'contacts'; S.contactsView = 'friends'; renderList(); setTimeout(() => $('#find-input')?.focus(), 50); }),
      iconBtn('users', 'Tạo nhóm', openCreateGroup));
  }
  function renderChats() {
    const a = document.activeElement, keep = a?.id === 'conv-search' ? [a.selectionStart, a.selectionEnd] : null;
    renderChats0();
    if (keep) { const i = $('#conv-search', listEl); if (i && document.activeElement !== i) { i.focus(); i.setSelectionRange(...keep); } }
  }
  function renderChats0() {
    if (S.filter.trim()) return renderSearch();
    const pinCount = S.convs.filter((c) => listed(c) && c.pinned_at).length;
    let items = S.convs.filter(listed);
    if (S.listTab === 'unread') items = items.filter((c) => unreadOf(c) || c.marked_unread);
    if (S.category === 'pinned') items = items.filter((c) => c.pinned_at);
    else if (S.category === 'group') items = items.filter((c) => c.type === 'group');
    else if (S.category === 'direct') items = items.filter((c) => c.type === 'direct');
    else if (S.category === 'muted') items = items.filter(isMuted);
    const catLabel = { all: 'Phân loại', pinned: 'Đã ghim', group: 'Nhóm', direct: 'Cá nhân', muted: 'Tắt thông báo' }[S.category];
    listEl.replaceChildren(
      listTop(),
      h('div', { class: 'list-tabs' },
        h('button', { class: 'ltab' + (S.listTab === 'all' ? ' on' : ''), 'data-ltab': 'all', onclick: () => { S.listTab = 'all'; renderChats(); } }, 'Tất cả'),
        h('button', { class: 'ltab' + (S.listTab === 'unread' ? ' on' : ''), 'data-ltab': 'unread', onclick: () => { S.listTab = 'unread'; renderChats(); } }, 'Chưa đọc'),
        h('div', { class: 'grow' }),
        h('button', { class: 'ltab drop' + (S.category !== 'all' ? ' on' : ''), id: 'cat-btn', onclick: (e) => popMenu(e.currentTarget, [
          [null, 'Tất cả', () => { S.category = 'all'; renderChats(); }, '', S.category === 'all'],
          ['pin', `Đã ghim (${pinCount})`, () => { S.category = 'pinned'; renderChats(); }, '', S.category === 'pinned'],
          ['users', 'Nhóm', () => { S.category = 'group'; renderChats(); }, '', S.category === 'group'],
          ['user', 'Cá nhân', () => { S.category = 'direct'; renderChats(); }, '', S.category === 'direct'],
          ['bellOff', 'Đã tắt thông báo', () => { S.category = 'muted'; renderChats(); }, '', S.category === 'muted'],
        ]) }, catLabel, ic('down')),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Thêm', title: 'Thêm', onclick: (e) => popMenu(e.currentTarget, [['check', 'Đánh dấu đã đọc tất cả', markAllRead]]) }, ic('more'))),
      h('div', { class: 'conv-list', role: 'list' }, aiOn() && S.listTab === 'all' && S.category === 'all' ? aiRow() : null, ...(items.length ? items.map(convItem)
        : [h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, ic('chat')), h('p', {}, S.listTab === 'unread' ? 'Không có tin nhắn chưa đọc' : 'Chưa có hội thoại nào'), S.listTab === 'all' ? h('button', { class: 'btn primary', onclick: () => { S.tab = 'contacts'; renderList(); } }, 'Tìm bạn bè') : null)])));
  }
  const aiRow = () => h('div', { class: 'conv-item ai-row' + (location.hash === '#/ai' ? ' on' : ''), id: 'ai-row', role: 'listitem', tabindex: 0, onclick: () => { location.hash = '/ai'; }, onkeydown: (e) => e.key === 'Enter' && (location.hash = '/ai') },
    h('div', { class: 'avatar ai-ava', style: '--s:48px' }, ic('sparkle')),
    h('div', { class: 'conv-main' }, h('div', { class: 'conv-top' }, h('span', { class: 'conv-name' }, 'Trợ lý Pi AI')), h('div', { class: 'conv-bottom' }, h('span', { class: 'conv-snippet' }, 'Nhờ AI viết hộ, làm thơ, trả lời câu hỏi…'))));
  function markAllRead() { S.convs.forEach((c) => { if (c.unread || c.marked_unread) { c.unread = 0; clearDotCounts(c); if (c.marked_unread) setPrefs(c, { marked_unread: false }); api.mark(c.id, true).catch(() => {}); } }); renderList(); renderBadges(); toast('Đã đánh dấu đã đọc tất cả'); }

  // tìm kiếm: liên hệ / trò chuyện (ẩn: đúng tên → PIN) / tin nhắn / file
  let srTimer;
  function scheduleMsgSearch() {
    clearTimeout(srTimer);
    const q = S.filter.trim(); if (q.length < 2) return;
    srTimer = setTimeout(async () => {
      try { const [t, f] = await Promise.all([api.searchMessages(q, 'text'), api.searchMessages(q, 'file')]); if (S.filter.trim() === q) { S.srMsgs = { text: t, file: f }; if (S.tab === 'chats') renderChats(); } } catch { /* bỏ qua */ }
    }, 300);
  }
  function renderSearch() {
    const q = fold(S.filter.trim());
    const friends = S.contacts.filter((c) => c.status === 'accepted' && fold(c.profile.display_name + ' ' + c.profile.username).includes(q)).map((c) => c.profile);
    const convs = S.convs.filter((c) => (c.hidden && !S.unlocked.has(c.id) ? fold(convTitle(c)) === q : fold(convTitle(c)).includes(q)));
    const tab = S.srTab;
    const msgs = (S.srMsgs?.text || []).filter((m) => { const c = convById(m.conversation_id); return c && (!c.hidden || S.unlocked.has(c.id)); });
    const files = (S.srMsgs?.file || []).filter((m) => { const c = convById(m.conversation_id); return c && (!c.hidden || S.unlocked.has(c.id)); });
    const sec = (title, list, more) => h('div', { class: 'sr-sec' }, h('div', { class: 'sr-head' }, h('b', {}, title), more ? h('button', { class: 'link sm', onclick: more }, 'Xem tất cả') : null), ...list);
    const convRow = (c) => h('div', { class: 'conv-item sr', 'data-conv': c.id, onclick: () => (c.hidden && !S.unlocked.has(c.id) ? openHidden(c) : (S.filter = '', openConv(c.id))) }, convAvatar(c, 44), h('div', { class: 'conv-main' }, h('span', { class: 'conv-name' }, convTitle(c)), h('span', { class: 'conv-prev' }, c.hidden && !S.unlocked.has(c.id) ? 'Trò chuyện ẩn — nhập mã PIN để mở' : c.type === 'group' ? `${c.members.length} thành viên` : 'Trò chuyện')));
    const friendRow = (p) => h('div', { class: 'conv-item sr', onclick: () => { S.filter = ''; chatWith(p.id); } }, avatar(p, 44, S.online.has(p.id)), h('div', { class: 'conv-main' }, h('span', { class: 'conv-name' }, p.display_name), h('span', { class: 'conv-prev' }, '@' + p.username)));
    const msgRow = (m) => { const c = convById(m.conversation_id); return h('div', { class: 'conv-item sr', onclick: () => { S.filter = ''; openConv(c.id); setTimeout(() => jumpTo(m.id), 600); } }, convAvatar(c, 44), h('div', { class: 'conv-main' }, h('div', { class: 'conv-top' }, h('span', { class: 'conv-name' }, convTitle(c)), h('span', { class: 'conv-time' }, shortTime(m.created_at))), h('span', { class: 'conv-prev' }, `${nameOf(m.sender_id)}: ${m.type === 'file' ? m.attachment?.name : m.body}`))); };
    const contactsList = [...friends.map(friendRow), ...convs.map(convRow)];
    const body = h('div', { class: 'conv-list sr-list' });
    if (tab === 'all') {
      body.append(...[
        contactsList.length ? sec(`Liên hệ (${contactsList.length})`, contactsList.slice(0, 4), contactsList.length > 4 ? () => { S.srTab = 'contacts'; renderChats(); } : null) : null,
        msgs.length ? sec(`Tin nhắn (${msgs.length})`, msgs.slice(0, 4).map(msgRow), msgs.length > 4 ? () => { S.srTab = 'messages'; renderChats(); } : null) : null,
        files.length ? sec(`File (${files.length})`, files.slice(0, 3).map(msgRow), files.length > 3 ? () => { S.srTab = 'files'; renderChats(); } : null) : null].filter(Boolean));
      if (!body.childElementCount) body.append(h('div', { class: 'empty' }, h('p', {}, S.srMsgs || q.length < 2 ? 'Không tìm thấy kết quả' : 'Đang tìm…')));
    } else if (tab === 'contacts') body.append(...(contactsList.length ? contactsList : [h('p', { class: 'muted pad' }, 'Không có liên hệ phù hợp')]));
    else if (tab === 'messages') body.append(...(msgs.length ? msgs.map(msgRow) : [h('p', { class: 'muted pad' }, S.srMsgs ? 'Không có tin nhắn phù hợp' : 'Đang tìm…')]));
    else body.append(...(files.length ? files.map(msgRow) : [h('p', { class: 'muted pad' }, S.srMsgs ? 'Không có file phù hợp' : 'Đang tìm…')]));
    listEl.replaceChildren(listTop(),
      h('div', { class: 'list-tabs sr-tabs' }, ...[['all', 'Tất cả'], ['contacts', 'Liên hệ'], ['messages', 'Tin nhắn'], ['files', 'File']].map(([id, l]) => h('button', { class: 'ltab' + (tab === id ? ' on' : ''), 'data-srtab': id, onclick: () => { S.srTab = id; renderChats(); } }, l))),
      body);
  }

  // ───────────────────────── danh bạ ─────────────────────────
  function renderContacts() {
    const friends = S.contacts.filter((c) => c.status === 'accepted').sort((a, b) => a.profile.display_name.localeCompare(b.profile.display_name, 'vi'));
    const incoming = S.contacts.filter((c) => c.status === 'pending' && c.incoming);
    const outgoing = S.contacts.filter((c) => c.status === 'pending' && !c.incoming);
    const groups = S.convs.filter((c) => c.type === 'group' && listed(c));
    const results = h('div', { class: 'find-results', id: 'find-results' });
    const input = h('input', { id: 'find-input', class: 'search', type: 'search', placeholder: 'Gmail, số điện thoại hoặc @tên', 'aria-label': 'Tìm bạn', enterkeyhint: 'search', value: S.find?.q || '', oninput: (e) => { if (S.find) S.find.q = e.target.value; }, onkeydown: (e) => e.key === 'Enter' && find() });
    // kết quả tìm giữ qua các lần vẽ lại danh bạ (presence/realtime có thể vẽ lại giữa lúc đang tìm)
    const drawFind = () => {
      const el = document.getElementById('find-results') || results; const f = S.find;
      if (!f || f.rows === undefined && !f.busy && !f.err) return el.replaceChildren();
      if (f.busy) return el.replaceChildren(h('div', { class: 'muted pad' }, 'Đang tìm…'));
      if (f.err) return el.replaceChildren(h('div', { class: 'muted pad' }, f.err));
      el.replaceChildren(...(f.rows.length ? f.rows.map((p) => {
        const rel = S.contacts.find((c) => c.profile?.id === p.id);
        const action = rel?.status === 'accepted' ? h('button', { class: 'btn sm', onclick: () => chatWith(p.id) }, 'Nhắn tin')
          : rel?.status === 'pending' ? (rel.incoming ? h('button', { class: 'btn sm primary', onclick: () => respond(rel.id, true) }, 'Đồng ý') : h('span', { class: 'muted sm' }, 'Đã gửi lời mời'))
          : h('button', { class: 'btn sm primary', onclick: async (e) => { e.target.disabled = true; try { await api.requestContact(p.id); toast('Đã gửi lời mời kết bạn'); loadContacts(); } catch (er) { toast(er.message); e.target.disabled = false; } } }, 'Kết bạn');
        return h('div', { class: 'person' }, avatar(p, 44), h('div', { class: 'person-main' }, h('b', {}, p.display_name), h('span', { class: 'muted' }, '@' + p.username)), h('div', { class: 'person-act' }, iconBtn('chat', 'Nhắn tin', () => chatWith(p.id)), action));
      }) : [h('div', { class: 'muted pad' }, 'Không tìm thấy người dùng. Hãy nhập đúng Gmail, số điện thoại hoặc @tên người dùng.')]));
    };
    async function find() {
      const q = input.value.trim(); if (q.length < 3) return toast('Nhập ít nhất 3 ký tự');
      const f = S.find = { q: input.value, busy: true }; drawFind();
      try { f.rows = await api.findUsers(q); } catch (e) { f.err = e.message; }
      f.busy = false; if (S.find === f) drawFind();
    }
    drawFind();
    const nav = (id, icon, label, n) => h('button', { class: 'cnav' + (S.contactsView === id ? ' on' : ''), 'data-cview': id, onclick: () => { S.contactsView = id; renderContacts(); } }, ic(icon), h('span', {}, label), n ? h('b', { class: 'badge' }, n) : null);
    const section = (title, ...kids) => h('div', { class: 'section' }, h('h2', {}, title), ...kids);
    const v = S.contactsView;
    let content;
    if (v === 'friends') {
      let fq = '', sort = 'az';
      const listBox = h('div', {});
      const drawFriends = () => {
        let fl = friends.filter((c) => !fq || fold(c.profile.display_name).includes(fold(fq)));
        if (sort === 'za') fl = [...fl].reverse();
        if (sort === 'online') fl = [...fl].sort((a, b) => (S.online.has(b.profile.id) ? 1 : 0) - (S.online.has(a.profile.id) ? 1 : 0));
        let letter = null; const out = [];
        fl.forEach((c) => {
          const L = fold(c.profile.display_name)[0]?.toUpperCase() || '#';
          if (sort !== 'online' && L !== letter) { letter = L; out.push(h('div', { class: 'az' }, L)); }
          out.push(h('div', { class: 'person clickable', onclick: (e) => { if (!e.target.closest('.icon-btn, a')) chatWith(c.profile.id); } },
            avatar(c.profile, 44, S.online.has(c.profile.id)),
            h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, contactPresence(c.profile)), c.phone ? h('a', { class: 'muted sm friend-phone', href: 'tel:' + c.phone }, fmtPhone(c.phone)) : null),
            h('div', { class: 'person-act' }, iconBtn('phone', 'Gọi thoại', () => callUser(c.profile, 'voice')), iconBtn('video', 'Gọi video', () => callUser(c.profile, 'video')))));
        });
        listBox.replaceChildren(...(out.length ? out : [h('p', { class: 'muted pad' }, friends.length ? 'Không có bạn bè phù hợp' : 'Tìm bạn bè bằng Gmail, số điện thoại hoặc @tên người dùng ở ô phía trên.')]));
      };
      drawFriends();
      content = h('div', { class: 'section' }, h('h2', {}, `Bạn bè (${friends.length})`),
        h('div', { class: 'friend-tools' },
          h('div', { class: 'search-wrap sm' }, ic('search'), h('input', { class: 'search', id: 'friend-filter', type: 'search', placeholder: 'Tìm bạn', oninput: (e) => { fq = e.target.value; drawFriends(); } })),
          h('select', { class: 'select', id: 'friend-sort', 'aria-label': 'Sắp xếp', onchange: (e) => { sort = e.target.value; drawFriends(); } }, h('option', { value: 'az' }, 'Tên (A-Z)'), h('option', { value: 'za' }, 'Tên (Z-A)'), h('option', { value: 'online' }, 'Đang hoạt động'))),
        listBox);
    } else if (v === 'groups') {
      content = section(`Nhóm và cộng đồng (${groups.length})`, ...(groups.length ? groups.map((c) => h('div', { class: 'person clickable', onclick: () => { S.tab = 'chats'; renderList(); openConv(c.id); } }, convAvatar(c, 44), h('div', { class: 'person-main' }, h('b', {}, convTitle(c)), h('span', { class: 'muted' }, `${c.members.length} thành viên`)))) : [h('p', { class: 'muted pad' }, 'Chưa tham gia nhóm nào.'), h('button', { class: 'btn primary', style: 'margin:0 16px', onclick: openCreateGroup }, 'Tạo nhóm')]));
    } else if (v === 'requests') {
      content = h('div', {},
        section(`Lời mời đã nhận (${incoming.length})`, ...(incoming.length ? incoming.map((c) => h('div', { class: 'person' }, avatar(c.profile, 44), h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, 'Muốn kết bạn với bạn')), h('div', { class: 'person-act' }, h('button', { class: 'btn sm', onclick: () => respond(c.id, false) }, 'Từ chối'), h('button', { class: 'btn sm primary', onclick: () => respond(c.id, true) }, 'Đồng ý')))) : [h('p', { class: 'muted pad' }, 'Không có lời mời mới.')])),
        outgoing.length ? section(`Lời mời đã gửi (${outgoing.length})`, ...outgoing.map((c) => h('div', { class: 'person' }, avatar(c.profile, 40), h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, '@' + c.profile.username)), h('span', { class: 'muted sm' }, 'Đang chờ')))) : null);
    } else {
      content = section('Lời mời vào nhóm và cộng đồng', h('p', { class: 'muted pad' }, 'Hiện bạn bè thêm bạn vào nhóm trực tiếp, nên không có lời mời chờ duyệt.'));
    }
    listEl.replaceChildren(
      h('header', { class: 'list-top' }, h('h1', { class: 'list-title' }, 'Danh bạ'), h('div', { class: 'grow' }),
        h('button', { class: 'btn sm primary', id: 'invite-btn', onclick: openInvite }, 'Mời bạn'), iconBtn('users', 'Tạo nhóm', openCreateGroup)),
      h('div', { class: 'search-wrap' }, ic('search'), input, h('button', { class: 'btn sm primary find-btn', onclick: find }, 'Tìm')),
      results,
      h('div', { class: 'cnavs' }, nav('friends', 'user', 'Danh sách bạn bè'), nav('groups', 'users', 'Danh sách nhóm và cộng đồng'), nav('requests', 'userPlus', 'Lời mời kết bạn', incoming.length), nav('ginvites', 'contacts', 'Lời mời vào nhóm và cộng đồng')),
      ...(wide() ? [] : [h('div', { class: 'scroll' }, content)]));
    if (wide()) {
      const [icn, ttl] = { friends: ['user', 'Danh sách bạn bè'], groups: ['users', 'Danh sách nhóm và cộng đồng'], requests: ['userPlus', 'Lời mời kết bạn'], ginvites: ['contacts', 'Lời mời vào nhóm và cộng đồng'] }[v];
      const fa = document.activeElement?.id === 'friend-filter' ? document.activeElement.selectionStart : null;
      threadEl.replaceChildren(h('div', { class: 'contacts-main' }, h('header', { class: 'cm-head' }, ic(icn), h('b', {}, ttl)), h('div', { class: 'cm-body' }, content)));
      if (fa !== null) { const i = $('#friend-filter', threadEl); i?.focus(); i?.setSelectionRange(fa, fa); }
    }
  }
  async function respond(id, accept) { try { await api.respondContact(id, accept); toast(accept ? 'Đã trở thành bạn bè' : 'Đã từ chối lời mời'); loadContacts(); } catch (e) { toast(e.message); } }
  async function chatWith(uid) { try { const id = await api.getOrCreateDirect(uid); await loadConvs(); S.tab = 'chats'; renderList(); const hc = convById(id); if (hc?.hidden && !S.unlocked.has(id)) return openHidden(hc); openConv(id); } catch (e) { toast(e.message); } }
  async function callUser(p, kind) { try { const id = await api.getOrCreateDirect(p.id); calls.start(id, p, kind); } catch (e) { toast(e.message); } }
  async function openSelf() { try { const id = await api.getOrCreateSelf(); if (!convById(id)) await loadConvs(); S.tab = 'chats'; renderList(); openConv(id); } catch (e) { toast(viError(e)); } }

  // ───────────────────────── cá nhân ─────────────────────────
  function renderMe() {
    const me = S.me;
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { const small = await compressImage(f, 512); const url = await api.uploadAvatar(small); S.me = await api.updateProfile({ avatar_url: url }); toast('Đã cập nhật ảnh đại diện'); renderMe(); renderBadges(); } catch (er) { toast(er.message); } } });
    const name = h('input', { class: 'input', value: me.display_name, maxlength: 60, 'aria-label': 'Tên hiển thị' });
    listEl.replaceChildren(
      h('header', { class: 'list-top' }, h('h1', { class: 'list-title' }, 'Cá nhân')),
      h('div', { class: 'scroll' },
        h('div', { class: 'me-card' },
          h('button', { class: 'me-ava', 'aria-label': 'Đổi ảnh đại diện', onclick: () => file.click() }, avatar(me, 96), h('span', { class: 'me-cam' }, ic('camera'))), file,
          h('h2', {}, me.display_name), h('div', { class: 'muted' }, '@' + me.username), h('div', { class: 'muted sm', id: 'me-login' }, [api.email, fmtPhone(api.phone)].filter(Boolean).join(' · '))),
        h('div', { class: 'card' }, h('label', { class: 'lbl' }, 'Tên hiển thị'), h('div', { class: 'row' }, name, h('button', { class: 'btn primary', onclick: async () => { const v = name.value.trim(); if (!v) return; try { S.me = await api.updateProfile({ display_name: v }); toast('Đã lưu'); renderMe(); } catch (e) { toast(e.message); } } }, 'Lưu')),
          h('p', { class: 'muted sm' }, 'Bạn bè tìm bạn bằng ', api.email ? 'Gmail, ' : '', api.phone ? 'số điện thoại, ' : '', 'hoặc @', me.username, '. Số điện thoại chỉ bạn bè đã kết bạn mới thấy.')),
        h('div', { class: 'card menu' },
          h('button', { class: 'menu-item', id: 'me-cloud', onclick: openSelf }, ic('cloud'), 'Cloud của tôi'),
          h('button', { class: 'menu-item', id: 'me-theme', onclick: () => { setTheme(getTheme() === 'dark' ? 'light' : 'dark'); renderMe(); } }, ic(getTheme() === 'dark' ? 'sun' : 'moon'), getTheme() === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'),
          aiOn() ? h('button', { class: 'menu-item', id: 'me-ai-shortcut', onclick: openAiShortcut }, ic('sparkle'), 'Phím tắt Pi AI cho iPhone') : null,
          h('button', { class: 'menu-item', id: 'me-settings', onclick: openSettings }, ic('gear'), 'Cài đặt (mã PIN trò chuyện ẩn, thông báo)'),
          h('button', { class: 'menu-item', id: 'install-btn', hidden: !window.__pichatInstall, onclick: () => window.__pichatInstall?.() }, ic('install'), 'Cài PiChat lên máy'),
          h('button', { class: 'menu-item', id: 'invite-me', onclick: openInvite }, ic('users'), 'Mời bạn dùng PiChat (link + mã QR)'),
          h('button', { class: 'menu-item', id: 'change-pw', onclick: openChangePassword }, ic('lock'), 'Đổi / tạo mật khẩu'),
          h('button', { class: 'menu-item', id: 'set-phone', onclick: openSetPhone }, ic('phone'), api.phone ? 'Đổi số điện thoại đăng nhập' : 'Thêm số điện thoại đăng nhập'),
          h('button', { class: 'menu-item', onclick: openHelp }, ic('help'), 'Hỗ trợ'),
          h('button', { class: 'menu-item danger', onclick: async () => { try { localStorage.removeItem('pichat-ai-shortcut-token'); } catch { /* */ } await api.signOut(); } }, ic('logout'), 'Đăng xuất')),
        h('p', { class: 'muted sm center' }, `PiChat · phiên bản ${__APP_VERSION__}`)));
  }

  function openChangePassword() {
    const pw = passwordField({ autocomplete: 'new-password', name: 'new-password', placeholder: 'Mật khẩu mới (ít nhất 8 ký tự)' });
    const pw2 = passwordField({ autocomplete: 'new-password', name: 'new-password-2', placeholder: 'Nhập lại mật khẩu mới' });
    const err = h('div', { class: 'login-err', role: 'alert' });
    modal('Đổi / tạo mật khẩu', h('div', { class: 'login-form' }, h('p', { class: 'muted sm' }, 'Sau khi đặt, bạn đăng nhập bằng Gmail/số điện thoại và mật khẩu này.'), pw.wrap, pw2.wrap, err), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', onclick: async (e) => {
        err.textContent = '';
        if (pw.input.value.length < 8) { err.textContent = 'Mật khẩu cần ít nhất 8 ký tự'; return; }
        if (pw.input.value !== pw2.input.value) { err.textContent = 'Hai mật khẩu chưa khớp'; return; }
        e.target.disabled = true;
        try { await api.updatePassword(pw.input.value); toast('Đã lưu mật khẩu'); close(); } catch (x) { err.textContent = viError(x); e.target.disabled = false; }
      } }, 'Lưu mật khẩu')]);
    setTimeout(() => pw.input.focus(), 50);
  }
  async function openInvite() {
    let code; try { code = await api.myInviteCode(); } catch (e) { return toast(viError(e)); }
    const link = h('input', { class: 'input', id: 'invite-link', readonly: true, 'aria-label': 'Link mời', onfocus: (e) => e.target.select() });
    const qr = h('div', { class: 'invite-qr', id: 'invite-qr' });
    const set = (c) => { link.value = inviteLink(c); qr.innerHTML = qrSvg(link.value); };
    set(code);
    modal('Mời bạn dùng PiChat', h('div', { class: 'invite' },
      h('p', { class: 'muted sm' }, 'Gửi link qua Zalo, Messenger, SMS… hoặc cho bạn quét mã QR. Ai mở link và đăng nhập/đăng ký sẽ tự động thành bạn bè với bạn.'),
      qr,
      h('div', { class: 'row' }, link, h('button', { class: 'btn', id: 'invite-copy', onclick: async () => toast((await copyText(link.value)) ? 'Đã sao chép link mời' : 'Không sao chép được — hãy chọn và sao chép link') }, 'Sao chép')),
      h('button', { class: 'link center-link', type: 'button', onclick: async () => { if (!confirm('Đổi link mời? Link và mã QR cũ sẽ không dùng được nữa.')) return; try { set(await api.resetInviteCode()); toast('Đã đổi link mời'); } catch (e) { toast(viError(e)); } } }, 'Đổi link mời (vô hiệu link cũ)')),
    (close) => [h('button', { class: 'btn', onclick: close }, 'Đóng'),
      h('button', { class: 'btn primary', id: 'invite-share', onclick: async () => {
        const text = inviteText(link.value);
        if (navigator.share) { try { await navigator.share({ title: 'PiChat', text }); } catch { /* người dùng huỷ */ } }
        else toast((await copyText(text)) ? 'Đã sao chép lời mời — dán vào Zalo/Messenger/SMS để gửi' : 'Không chia sẻ được');
      } }, 'Chia sẻ')]);
  }
  async function processInvite() {
    const code = pendingInvite(); if (!code) return;
    clearInvite();
    try {
      const inviter = await api.acceptInvite(code);
      await loadContacts();
      const p = S.profiles.get(inviter) || (await profileOf(inviter));
      toast(`Bạn và ${p?.display_name || 'người mời'} đã là bạn bè trên PiChat`);
      S.tab = 'contacts'; S.contactsView = 'friends'; renderList();
    } catch (e) {
      const m = String(e?.message || e);
      toast(/self invite/.test(m) ? 'Đây là link mời của chính bạn — hãy gửi nó cho bạn bè.' : /blocked/.test(m) ? 'Không thể kết bạn qua link mời này.' : /invalid invite/.test(m) ? 'Link mời không hợp lệ hoặc đã được đổi.' : viError(e));
    }
  }
  function openSetPhone() {
    const input = h('input', { class: 'input', type: 'tel', name: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: '0912 345 678', value: fmtPhone(api.phone), 'aria-label': 'Số điện thoại' });
    const err = h('div', { class: 'login-err', role: 'alert' });
    modal(api.phone ? 'Đổi số điện thoại' : 'Thêm số điện thoại', h('div', { class: 'login-form' }, h('p', { class: 'muted sm' }, 'Sau khi thêm, bạn đăng nhập được bằng số này với mật khẩu hiện tại; bạn bè cũng tìm được bạn bằng số này. Chỉ bạn bè đã kết bạn mới thấy số của bạn.'), input, err), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', onclick: async (e) => {
        err.textContent = ''; const p = normalizeVnPhone(input.value);
        if (!p) { err.textContent = 'Số điện thoại chưa đúng (VD: 0912 345 678 hoặc +84 912 345 678)'; return; }
        e.target.disabled = true;
        try { await api.setPhone(p); toast('Đã lưu số điện thoại'); close(); renderMe(); } catch (x) { err.textContent = viError(x, 'phone'); e.target.disabled = false; }
      } }, 'Lưu')]);
    setTimeout(() => input.focus(), 50);
  }

  // ───────────────────────── modal, nhóm ─────────────────────────
  function modal(title, body, actions) {
    const close = () => m.remove();
    const m = h('div', { class: 'modal-bg', onclick: (e) => e.target === m && close() }, h('div', { class: 'modal', role: 'dialog', 'aria-label': title }, h('header', {}, h('h3', {}, title), iconBtn('x', 'Đóng', () => close())), h('div', { class: 'modal-body' }, body), h('footer', {}, ...actions(close))));
    document.body.append(m); return m;
  }
  function friendPicker(exclude = [], single = false) {
    const friends = S.contacts.filter((c) => c.status === 'accepted' && !exclude.includes(c.profile.id)).map((c) => c.profile);
    const picked = new Set();
    const el = h('div', { class: 'picker' }, ...(friends.length ? friends.map((p) => h('label', { class: 'person clickable' }, h('input', { type: single ? 'radio' : 'checkbox', name: 'pick', onchange: (e) => { if (single) picked.clear(); e.target.checked ? picked.add(p.id) : picked.delete(p.id); } }), avatar(p, 36), h('b', {}, p.display_name))) : [h('p', { class: 'muted' }, 'Chưa có bạn bè để chọn.')]));
    return { el, picked };
  }
  function openCreateGroup() {
    const name = h('input', { class: 'input', placeholder: 'Đặt tên nhóm', maxlength: 80 });
    const pick = friendPicker();
    modal('Tạo nhóm', h('div', {}, name, h('div', { class: 'lbl' }, 'Chọn thành viên'), pick.el), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', onclick: async () => {
        if (!name.value.trim()) return toast('Hãy đặt tên nhóm'); if (!pick.picked.size) return toast('Chọn ít nhất 1 thành viên');
        try { const id = await api.createGroup(name.value, [...pick.picked]); close(); await loadConvs(); S.tab = 'chats'; renderList(); openConv(id); } catch (e) { toast(e.message); }
      } }, 'Tạo nhóm')]);
    setTimeout(() => name.focus(), 50);
  }
  function openAddMembers(c) {
    const pick = friendPicker(c.members.map((m) => m.id));
    modal('Thêm thành viên', pick.el, (close) => [h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', onclick: async () => { if (!pick.picked.size) return close(); try { const n = await api.addMembers(c.id, [...pick.picked]); toast(`Đã thêm ${n} thành viên`); close(); loadConvs(); } catch (e) { toast(e.message); } } }, 'Thêm')]);
  }

  // ───────────────────────── hội thoại ─────────────────────────
  function openConv(id) { if (location.hash !== '#/c/' + id) location.hash = '/c/' + id; else showConv(id); }
  async function showConv(id) {
    let c = convById(id);
    if (!c) { try { await loadConvs(); } catch { /* bỏ qua */ } c = convById(id); }
    if (!c) { S.active = null; renderEmptyThread(); return; }
    if (c.hidden && !S.unlocked.has(id)) { location.hash = ''; return openHidden(c); }
    if (S.active === id && T.list && threadEl.contains(T.list)) { document.body.classList.add('in-thread'); return; }
    if (S.active !== id) { S.typingCh?.close(); S.typingCh = api.openTyping(id); S.reply = null; S.csearch = null; }
    S.active = id; document.body.classList.add('in-thread');
    renderThread();
    if (S.msgs.has(id)) { try { renderMessages(true); renderPinned(); } catch { /* bỏ qua */ } }
    const unreadAtOpen = c.unread || 0;
    // tải song song; vẽ danh sách tin ngay khi có tin (không chờ đã-đọc/ghim/cảm xúc) rồi bổ sung
    const restP = Promise.all([api.reads(id), api.pinnedMessages(id).catch(() => []), api.starredIds(id).catch(() => [])]);
    const msgs = await api.listMessages(id);
    if (S.active !== id) return;
    S.msgs.set(id, msgs); S.cachedMsgs?.delete(id); saveMsgCache(); if (!S.reads.has(id)) S.reads.set(id, []); if (!S.pinned.has(id)) S.pinned.set(id, []); if (!S.starred.has(id)) S.starred.set(id, new Set());
    renderMessages(true);
    const [reads, pinned, starred] = await restP;
    if (S.active !== id) return;
    S.reads.set(id, reads); S.pinned.set(id, pinned); S.starred.set(id, new Set(starred));
    await Promise.all([loadReactions(id), loadPolls(id)]);
    if (S.active !== id) return;
    renderMessages(true); renderPinned();
    // tin có hiệu ứng chưa xem (trong số tin chưa đọc lúc mở) → phát 1 lần (tin mới nhất), các tin còn lại coi như đã xem
    if (unreadAtOpen) { const cand = msgs.slice(-unreadAtOpen).filter((x) => x.effect && x.sender_id !== S.me.id && !wasPlayed(x.id)); cand.slice(0, -1).forEach((x) => markPlayed(x.id)); if (cand.length) { if (document.visibilityState === 'visible') playFx(cand.at(-1)); else fxPending.set(cand.at(-1).id, cand.at(-1)); } }
    markSeen();
    c.unread = 0; clearDotCounts(c); if (c.marked_unread) setPrefs(c, { marked_unread: false });
    renderList(); renderBadges(); if (S.side) renderSide();
  }
  async function loadPolls(conv) {
    const ids = (S.msgs.get(conv) || []).filter((m) => m.type === 'poll').map((m) => m.id);
    if (!ids.length) return;
    try {
      const rows = await api.pollVotes(conv, ids); const map = new Map();
      rows.forEach((r) => { if (!map.has(r.message_id)) map.set(r.message_id, new Map()); map.get(r.message_id).set(r.user_id, r.options || []); });
      S.polls.set(conv, map);
    } catch { /* bỏ qua */ }
  }
  function onPollVote(r) {
    if (!S.polls.has(r.conversation_id)) S.polls.set(r.conversation_id, new Map());
    const map = S.polls.get(r.conversation_id); if (!map.has(r.message_id)) map.set(r.message_id, new Map());
    map.get(r.message_id).set(r.user_id, r.options || []);
    if (S.active === r.conversation_id) renderMessages();
  }
  async function loadReactions(conv) {
    try {
      const rows = await api.reactions(conv, (S.msgs.get(conv) || []).map((m) => m.id));
      const map = new Map(); rows.forEach((r) => { if (!map.has(r.message_id)) map.set(r.message_id, new Map()); map.get(r.message_id).set(r.user_id, r.emoji); });
      S.reactions.set(conv, map);
    } catch { S.reactions.set(conv, new Map()); }
  }
  async function loadPinned(conv) { try { S.pinned.set(conv, await api.pinnedMessages(conv)); if (S.active === conv) { renderPinned(); if (S.side) renderSide(); } } catch {} }
  function closeConv() { S.typingCh?.close(); S.typingCh = null; const was = S.active; S.active = null; if (was && convById(was)?.hidden) S.unlocked.delete(was); document.body.classList.remove('in-thread'); setSide(false); renderEmptyThread(); renderList(); }
  const clearDotCounts = (c) => { if (c) c.mention_unread = c.urgent_unread = c.missed_calls = 0; };
  function markSeen() { if (S.active && document.visibilityState === 'visible') { const c = convById(S.active); if (c) { c.unread = 0; clearDotCounts(c); } api.mark(S.active, true).catch(() => {}); } }

  function renderEmptyThread() {
    threadEl.replaceChildren(h('div', { class: 'thread-empty' }, h('div', { class: 'brand-big' }, h('img', { src: 'icons/icon-192.png', alt: '' })), h('h2', {}, 'Chào mừng đến với PiChat'), h('p', { class: 'muted' }, 'Khám phá những tiện ích hỗ trợ làm việc và trò chuyện cùng người thân, bạn bè được tối ưu hoá cho máy tính và điện thoại.'),
      h('div', { class: 'welcome-tips' }, h('span', {}, ic('smile'), 'Thả cảm xúc'), h('span', {}, ic('pin'), 'Ghim tin nhắn'), h('span', {}, ic('eyeOff'), 'Ẩn trò chuyện bằng PIN'), h('span', {}, ic('sticker'), 'Sticker'))));
  }

  // ───────── side panel: thông tin hội thoại ─────────
  function setSide(on) { S.side = on; sideEl.hidden = !on; shell.classList.toggle('with-side', on); if (on) renderSide(); }
  function renderSide() {
    const c = convById(S.active); if (!c) return setSide(false);
    const msgs = S.msgs.get(c.id) || [];
    const imgs = msgs.filter((m) => m.type === 'image' && !m.recalled_at && !m.attachment_expired_at).slice(-9).reverse();
    const files = msgs.filter((m) => m.type === 'file' && !m.recalled_at && !m.attachment_expired_at).slice(-5).reverse();
    const pins = S.pinned.get(c.id) || [];
    const sec = (t, ...k) => h('details', { class: 'side-sec', open: true }, h('summary', {}, t), ...k);
    const act = (icon, label, fn, id) => h('button', { class: 'side-act', id, onclick: fn }, h('span', { class: 'side-ic' }, ic(icon)), h('small', {}, label));
    const thumbs = h('div', { class: 'side-grid' }, ...imgs.map((m) => { const im = h('img', { alt: '', loading: 'lazy', decoding: 'async' }); api.fileUrl(m.attachment?.thumb ? m.attachment.path + THUMB_SUFFIX : m.attachment?.path).then((u) => (im.src = u)).catch(() => {}); im.onclick = () => lightbox(im.src); return im; }));
    sideEl.replaceChildren(
      h('header', { class: 'side-head' }, h('b', {}, c.type === 'group' ? 'Thông tin nhóm' : 'Thông tin hội thoại'), iconBtn('x', 'Đóng', () => setSide(false))),
      h('div', { class: 'side-scroll' },
        h('div', { class: 'side-top' }, convAvatar(c, 64), h('b', {}, convTitle(c))),
        h('div', { class: 'side-acts' },
          act(isMuted(c) ? 'bell' : 'bellOff', isMuted(c) ? 'Bật thông báo' : 'Tắt thông báo', (e) => (isMuted(c) ? setPrefs(c, { muted_until: null }, 'Đã bật thông báo') : muteMenu(e, c)), 'side-mute'),
          act('pin', c.pinned_at ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại', () => setPrefs(c, { pinned_at: c.pinned_at ? null : new Date().toISOString() }), 'side-pin'),
          c.type === 'group' ? act('userPlus', 'Thêm thành viên', () => openAddMembers(c)) : !c.is_self ? act('users', 'Tạo nhóm trò chuyện', openCreateGroup) : null),
        c.type === 'group' ? sec(`Thành viên (${c.members.length})`, ...c.members.map((m) => h('div', { class: 'person sm' }, avatar(m, 32, S.online.has(m.id)), h('div', { class: 'person-main' }, h('b', {}, m.id === S.me.id ? `${m.display_name} (bạn)` : m.display_name), h('span', { class: 'muted sm' }, { owner: 'Trưởng nhóm', admin: 'Phó nhóm', member: 'Thành viên' }[m.role] || ''))))) : null,
        pins.length ? sec(`Tin nhắn đã ghim (${pins.length})`, ...pins.map((m) => h('button', { class: 'side-pin-item', onclick: () => jumpTo(m.id) }, ic('pin'), h('span', {}, `${nameOf(m.sender_id)}: ${snippet(m)}`)))) : null,
        sec('Ảnh/Video', imgs.length ? thumbs : h('p', { class: 'muted sm' }, 'Chưa có ảnh nào được chia sẻ')),
        sec('File', ...(files.length ? files.map((m) => h('button', { class: 'side-file', onclick: () => download(m.attachment) }, h('span', { class: 'file-ic sm' }, (m.attachment?.name?.split('.').pop() || 'file').slice(0, 4).toUpperCase()), h('span', { class: 'file-info' }, h('b', {}, m.attachment?.name), h('span', { class: 'muted sm' }, fmtSize(m.attachment?.size))))) : [h('p', { class: 'muted sm' }, 'Chưa có file nào')])),
        sec('Thiết lập bảo mật',
          !c.is_self ? h('label', { class: 'side-toggle' }, ic('eyeOff'), h('span', {}, 'Ẩn trò chuyện'), h('input', { type: 'checkbox', id: 'side-hide', checked: !!c.hidden, onchange: (e) => (e.target.checked ? hideConv(c) : setPrefs(c, { hidden: false }, 'Đã bỏ ẩn trò chuyện')) })) : null,
          h('button', { class: 'side-danger', id: 'side-clear', onclick: () => clearConv(c) }, ic('trash'), 'Xoá lịch sử trò chuyện'),
          c.type === 'group' ? h('button', { class: 'side-danger', onclick: async () => { if (!confirm('Rời khỏi nhóm này?')) return; await api.leaveGroup(c.id); setSide(false); location.hash = ''; loadConvs(); } }, ic('logout'), 'Rời nhóm') : null)));
  }

  const T = {}; // phần tử thread
  function renderThread() {
    const c = convById(S.active);
    T.head = h('header', { class: 'thread-head' });
    T.pinBar = h('div', { class: 'pin-banner', hidden: true });
    T.sbar = h('div', { class: 'chat-search', hidden: true });
    T.list = h('div', { class: 'msg-list', id: 'msg-list', role: 'log', 'aria-live': 'polite' });
    T.typing = h('div', { class: 'typing-line' });
    T.replyBar = h('div', { class: 'reply-bar', hidden: true });
    T.prio = null; T.mentions = new Map();
    T.prioBar = h('div', { class: 'prio-bar', hidden: true });
    T.mention = h('div', { class: 'mention-pop', hidden: true, role: 'listbox' });
    T.input = h('textarea', { class: 'composer-input', rows: 1, placeholder: c?.is_self ? 'Lưu tin nhắn, file, ảnh… vào Cloud của tôi' : `Nhập @, tin nhắn tới ${convTitle(c)}`, 'aria-label': 'Nhập tin nhắn', enterkeyhint: 'send' });
    T.send = h('button', { class: 'icon-btn send-btn', 'aria-label': 'Gửi', title: 'Gửi (Enter) · giữ để chọn hiệu ứng', onclick: () => { if (Date.now() - (T.send.__lp || 0) < 900) return; sendText(); } }, ic('send'));
    longPress(T.send, () => fxMenu(T.send));
    T.fx = null; T.fxDismiss = false;
    T.fxBar = h('div', { class: 'fx-bar', id: 'fx-bar', hidden: true });
    T.fxSuggest = h('div', { class: 'fx-suggest', id: 'fx-suggest', hidden: true }, h('span', {}, 'Gửi kèm hiệu ứng yêu thương? 💗'),
      h('button', { class: 'btn sm', id: 'fx-suggest-yes', type: 'button', onclick: () => setFx('love') }, 'Gửi kèm'),
      h('button', { class: 'x', id: 'fx-suggest-no', type: 'button', 'aria-label': 'Không', onclick: () => { T.fxDismiss = true; updateFxSuggest(); } }, '✕'));
    T.fxBtn = iconBtn('heart', 'Hiệu ứng tin nhắn (hôn, hoa, pháo hoa…)', (e) => fxMenu(e.currentTarget), 'fx-btn');
    T.fxBtn.id = 'fx-btn';
    T.aiBtn = iconBtn('sparkle', 'Trợ lý AI: viết hay hơn, làm thơ…', openAi, 'ai-btn tool-ai'); T.aiBtn.id = 'ai-btn'; T.aiBtn.hidden = !aiOn();
    T.aiBtnM = iconBtn('sparkle', 'Trợ lý AI', openAi, 'ai-btn ai-btn-m mobile-only'); T.aiBtnM.id = 'ai-btn-m'; T.aiBtnM.hidden = !aiOn();
    T.like = h('button', { class: 'icon-btn like-send', 'aria-label': 'Gửi nhanh biểu tượng thích', title: 'Gửi 👍', onclick: () => sendQuick('👍') }, h('span', { class: 'like-emoji' }, '👍'));
    T.mic = h('button', { class: 'icon-btn mic-btn', 'aria-label': 'Ghi âm', title: 'Ghi âm tin nhắn thoại', onclick: startRecord }, ic('mic'));
    T.img = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true, id: 'pick-image', onchange: (e) => sendFiles(e.target.files, 'image') });
    T.file = h('input', { type: 'file', hidden: true, id: 'pick-file', multiple: true, onchange: (e) => sendFiles(e.target.files, 'file') });
    T.panel = stickerPanel({ onSticker: (id) => { T.panel.hidden = true; sendSticker(id); }, onEmoji: (e) => insertText(e), onClose: () => (T.panel.hidden = true) });
    const togglePanel = (tab) => { if (!T.panel.hidden) { T.panel.hidden = true; return; } T.panel.open(tab); };
    const canShot = !!navigator.mediaDevices?.getDisplayMedia && !isTouch();
    T.tools = h('div', { class: 'composer-tools' },
      iconBtn('sticker', 'Gửi Sticker', () => togglePanel('sticker'), 'tool-sticker'),
      iconBtn('image', 'Gửi hình ảnh', () => T.img.click(), 'tool-image'),
      iconBtn('clip', 'Đính kèm File', () => T.file.click(), 'tool-file'),
      !c?.is_self ? iconBtn('card', 'Gửi danh thiếp', sendContactCard, 'tool-card') : null,
      canShot ? h('span', { class: 'tool-split' }, iconBtn('crop', 'Chụp màn hình', () => screenshot(false), 'tool-shot'), iconBtn('down', 'Tuỳ chọn chụp màn hình', (e) => popMenu(e.currentTarget, [['crop', 'Chụp màn hình', () => screenshot(false)], ['eyeOff', 'Chụp và ẩn cửa sổ PiChat (gợi ý chọn cửa sổ khác)', () => screenshot(true)]]), 'tool-caret')) : null,
      T.fxBtn,
      T.aiBtn,
      iconBtn('format', 'Định dạng tin nhắn', toggleFormat, 'tool-format'),
      iconBtn('zap', 'Tin nhắn nhanh', quickMenu, 'tool-quick'),
      iconBtn('more', 'Thêm', moreMenu, 'tool-more'));
    T.fmtHint = h('div', { class: 'fmt-hint', hidden: true }, 'Định dạng: ', h('b', {}, '*đậm*'), ' · ', h('i', {}, '_nghiêng_'), ' · ', h('s', {}, '~gạch~'), ' · ', h('code', {}, '`mã`'));
    T.row = h('div', { class: 'composer-row' },
      iconBtn('sticker', 'Sticker và emoji', () => togglePanel(), 'mobile-only panel-btn'),
      T.input,
      T.aiBtnM,
      iconBtn('smile', 'Biểu tượng cảm xúc', () => togglePanel('emoji'), 'emoji-btn'),
      iconBtn('more', 'Thêm công cụ', () => T.composer.classList.toggle('tools-open'), 'mobile-only tools-toggle'),
      iconBtn('image', 'Gửi ảnh', () => T.img.click(), 'mobile-only'),
      T.mic, T.like, T.send);
    T.rec = h('div', { class: 'rec-bar', hidden: true });
    T.composer = h('footer', { class: 'composer' }, T.panel, T.mention, T.tools, T.replyBar, T.prioBar, T.fxBar, T.fxSuggest, T.fmtHint, T.row, T.rec, T.img, T.file);
    T.input.addEventListener('input', () => { autosize(); updateSendBtn(); sendTyping(); updateMention(); updateFxSuggest(); });
    T.input.addEventListener('keydown', (e) => {
      if (!T.mention.hidden && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) { e.preventDefault(); return mentionKey(e.key); }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth >= 700) { e.preventDefault(); sendText(); }
    });
    T.input.addEventListener('paste', (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); sendFiles(files, files.every((f) => f.type.startsWith('image/')) ? 'image' : 'file'); } });
    T.input.addEventListener('focus', () => { if (isTouch()) T.panel.hidden = true; });
    threadEl.ondragover = (e) => e.preventDefault();
    threadEl.ondrop = (e) => { e.preventDefault(); const files = [...e.dataTransfer.files]; if (files.length) sendFiles(files, files.every((f) => f.type.startsWith('image/')) ? 'image' : 'file'); };
    threadEl.replaceChildren(T.head, T.pinBar, T.sbar, T.list, T.typing, T.composer);
    renderThreadHead(); updateSendBtn();
    if (innerWidth >= 900) T.input.focus();
  }
  // trạng thái truy cập của người kia trong chat 1-1: "Đang hoạt động" nếu đang mở app (presence), nếu không thì mốc = max(last_seen, tin cuối họ gửi)
  const peerMember = (c, peer) => (c?.members || []).find((m) => m.id === peer?.id) || {};
  function peerLastActive(c, peer) {
    if (!peer) return null;
    const mm = peerMember(c, peer), pr = S.profiles.get(peer.id) || {};
    const ts = [mm.last_seen, mm.last_msg_at, pr.last_seen, pr.last_msg_at, S.peerMsgAt?.get(peer.id)].filter(Boolean).map((x) => new Date(x).getTime());
    return ts.length ? new Date(Math.max(...ts)).toISOString() : null;
  }
  const peerHidden = (c, peer) => { const mm = peerMember(c, peer), pr = S.profiles.get(peer?.id) || {}; return mm.show_activity === false || pr.show_activity === false; };
  function peerPresence(c, peer) {
    if (!peer) return '';
    if (peerHidden(c, peer)) return '';
    return presenceText(peerLastActive(c, peer), S.online.has(peer.id));
  }
  function contactPresence(p) {
    if (!p || p.show_activity === false) return '';
    const ts = [p.last_seen, p.last_msg_at, S.peerMsgAt?.get(p.id)].filter(Boolean).map((x) => new Date(x).getTime());
    return presenceText(ts.length ? new Date(Math.max(...ts)).toISOString() : null, S.online.has(p.id));
  }
  // ghi nhận giờ tin cuối của từng người gửi (để trạng thái truy cập không bao giờ cũ hơn tin họ vừa gửi)
  function noteSenderActivity(m) {
    if (!m || !m.sender_id || m.sender_id === S.me?.id || m._pending || m.type === 'system') return;
    S.peerMsgAt ||= new Map();
    const prev = S.peerMsgAt.get(m.sender_id);
    if (!prev || new Date(m.created_at) > new Date(prev)) S.peerMsgAt.set(m.sender_id, m.created_at);
  }
  function renderThreadHead() {
    const c = convById(S.active); if (!c || !T.head) return;
    const peer = others(c)[0];
    const sub = c.is_self ? 'Lưu và đồng bộ dữ liệu giữa các thiết bị' : c.type === 'group' ? `${c.members.length} thành viên` : peerPresence(c, peer);
    T.head.replaceChildren(
      iconBtn('back', 'Quay lại', () => (location.hash = ''), 'back-btn'),
      h('button', { class: 'thread-ava', 'aria-label': 'Thông tin hội thoại', onclick: () => setSide(!S.side) }, convAvatar(c, 44)),
      h('div', { class: 'thread-title' }, h('b', {}, convTitle(c), isMuted(c) ? h('span', { class: 'title-flag' }, ic('bellOff')) : null), h('span', { class: 'muted sm' + (S.online.has(peer?.id) && c.type === 'direct' && !c.is_self ? ' green' : '') }, c.type === 'group' ? h('span', { class: 'sub-ic' }, ic('user')) : null, sub)),
      h('div', { class: 'head-actions' },
        c.type === 'group' ? iconBtn('userPlus', 'Thêm thành viên', () => openAddMembers(c), 'add-member') : null,
        c.type === 'direct' && !c.is_self ? iconBtn('phone', 'Gọi thoại', () => calls.start(c.id, peer, 'voice'), 'call-voice') : null,
        c.type === 'direct' && !c.is_self ? iconBtn('video', 'Gọi video', () => calls.start(c.id, peer, 'video'), 'call-video') : c.type === 'group' ? iconBtn('video', 'Gọi nhóm', () => toast('Gọi nhóm sẽ có ở giai đoạn 2')) : null,
        iconBtn('search', 'Tìm tin nhắn', toggleChatSearch, 'chat-search-btn'),
        iconBtn('sidebar', 'Thông tin hội thoại', () => setSide(!S.side), 'side-btn' + (S.side ? ' on' : ''))));
  }
  function renderPinned() {
    const c = convById(S.active); if (!c || !T.pinBar) return;
    const pins = S.pinned.get(c.id) || [];
    if (!pins.length) { T.pinBar.hidden = true; return; }
    const top = pins[0];
    const list = h('div', { class: 'pin-list', hidden: true }, ...pins.map((m) => h('div', { class: 'pin-row' }, h('button', { class: 'pin-main', onclick: () => jumpTo(m.id) }, ic(pinKind(m)[0]), h('span', {}, h('b', {}, pinKind(m)[1]), h('span', { class: 'pin-txt' }, `${nameOf(m.sender_id)}: ${snippet(m)}`))), iconBtn('x', 'Bỏ ghim', () => api.pinMessage(m.id, false).then(() => loadPinned(c.id)).catch((e) => toast(viError(e))), 'sm unpin'))));
    T.pinBar.hidden = false;
    T.pinBar.replaceChildren(
      h('div', { class: 'pin-top' },
        h('button', { class: 'pin-main', id: 'pin-jump', onclick: () => jumpTo(top.id) }, h('span', { class: 'pin-ic' }, ic(pinKind(top)[0])), h('span', {}, h('b', {}, pinKind(top)[1]), h('span', { class: 'pin-txt' }, `${nameOf(top.sender_id)}: ${snippet(top)}`))),
        pins.length > 1 ? h('button', { class: 'pin-more', onclick: () => (list.hidden = !list.hidden) }, `+${pins.length - 1} ghim`, ic('down')) : null,
        iconBtn('x', 'Bỏ ghim', () => api.pinMessage(top.id, false).then(() => loadPinned(c.id)).catch((e) => toast(viError(e))), 'sm unpin')),
      list);
  }
  function toggleChatSearch() {
    if (!T.sbar.hidden) { T.sbar.hidden = true; S.csearch = null; renderMessages(); return; }
    S.csearch = { q: '', hits: [], i: 0 };
    const input = h('input', { class: 'search', id: 'chat-search-input', type: 'search', placeholder: 'Tìm tin nhắn trong trò chuyện', oninput: (e) => run(e.target.value), onkeydown: (e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); if (e.key === 'Escape') toggleChatSearch(); } });
    const count = h('span', { class: 'muted sm cs-count' });
    const run = (q) => {
      const fq = fold(q.trim());
      S.csearch.q = fq; S.csearch.hits = fq ? (S.msgs.get(S.active) || []).filter((m) => m.type === 'text' && !m.recalled_at && fold(m.body || '').includes(fq)).map((m) => m.id).reverse() : []; S.csearch.i = 0;
      count.textContent = fq ? (S.csearch.hits.length ? `1/${S.csearch.hits.length}` : 'Không có kết quả') : '';
      renderMessages(); if (S.csearch.hits[0]) jumpTo(S.csearch.hits[0]);
    };
    const step = (d) => { const s = S.csearch; if (!s.hits.length) return; s.i = (s.i + d + s.hits.length) % s.hits.length; count.textContent = `${s.i + 1}/${s.hits.length}`; jumpTo(s.hits[s.i]); };
    T.sbar.hidden = false;
    T.sbar.replaceChildren(h('div', { class: 'search-wrap' }, ic('search'), input), count, iconBtn('up', 'Kết quả trước', () => step(1)), iconBtn('down', 'Kết quả sau', () => step(-1)), h('button', { class: 'btn sm', onclick: toggleChatSearch }, 'Đóng'));
    setTimeout(() => input.focus(), 30);
  }
  // chỉ đổi chiều cao khi cần (mỗi lần đổi làm bố cục cả khung chat tính lại): lớn lên khi tràn, co lại khi xoá bớt hoặc trống
  function autosize(force) {
    const i = T.input, len = i.value.length, shrank = len < (T.lastLen ?? 0); T.lastLen = len;
    if (!len) { if (i.style.height) i.style.height = ''; return; }
    if (!force && !shrank && i.scrollHeight <= i.clientHeight) return;
    i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 140) + 'px';
  }
  function fxMenu(anchor) {
    popMenu(anchor, [[null, 'Không có hiệu ứng', () => setFx(null), '', !T.fx], ...Object.entries(EFFECTS).map(([k, v]) => [null, v.label, () => setFx(k), '', T.fx === k])], { header: h('div', { class: 'menu-head muted sm' }, 'Hiệu ứng khi người nhận đọc tin') });
  }
  function setFx(k) {
    T.fx = k && EFFECTS[k] ? k : null; T.fxBar.hidden = !T.fx; T.fxBtn?.classList.toggle('on', !!T.fx);
    if (T.fx) T.fxBar.replaceChildren(h('span', { class: 'fx-chip' }, EFFECTS[T.fx].icon + ' ' + EFFECTS[T.fx].name), h('span', { class: 'muted sm' }, 'Tin tiếp theo sẽ kèm hiệu ứng'), iconBtn('x', 'Bỏ hiệu ứng', () => setFx(null)));
    updateFxSuggest();
  }
  function updateFxSuggest() { if (T.fxSuggest) T.fxSuggest.hidden = !!T.fx || T.fxDismiss || !looksLoving(T.input?.value); }
  function updateSendBtn() { const has = !!T.input.value.trim(); T.send.hidden = !has; T.like.hidden = has; T.mic.hidden = has; }
  function insertText(t) { const i = T.input; const s = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, s) + t + i.value.slice(i.selectionEnd ?? s); if (!isTouch()) i.focus(); i.setSelectionRange(s + t.length, s + t.length); updateSendBtn(); autosize(); }
  let lastTyping = 0;
  function sendTyping() { if (Date.now() - lastTyping > 2500 && T.input.value) { lastTyping = Date.now(); S.typingCh?.typing(); } }

  // ── @nhắc tên ──
  let mIdx = 0, mItems = [];
  function updateMention() {
    const c = convById(S.active);
    if (c?.type !== 'group') { T.mention.hidden = true; return; }
    const pos = T.input.selectionStart; const before = T.input.value.slice(0, pos);
    const m = /(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,20}){0,2})$/.exec(before);
    if (!m) { T.mention.hidden = true; return; }
    const q = fold(m[2]);
    mItems = [{ id: 'all', display_name: 'All', all: true }, ...others(c)].filter((p) => !q || fold(p.display_name).includes(q) || (p.all && 'tat ca'.includes(q)));
    if (!mItems.length) { T.mention.hidden = true; return; }
    mIdx = 0; drawMention(m[2].length);
  }
  function drawMention(qlen) {
    T.mention.hidden = false; T.mention.dataset.q = qlen;
    T.mention.replaceChildren(...mItems.map((p, i) => h('button', { class: 'mention-item' + (i === mIdx ? ' on' : ''), role: 'option', 'data-uid': p.id, onmousedown: (e) => { e.preventDefault(); pickMention(p); } },
      p.all ? h('div', { class: 'avatar at-all', style: '--s:32px' }, '@') : avatar(p, 32), h('span', {}, p.all ? h('b', {}, '@All') : p.display_name, p.all ? h('small', { class: 'muted' }, ' Báo cho cả nhóm') : null))));
  }
  function mentionKey(k) {
    if (k === 'Escape') { T.mention.hidden = true; return; }
    if (k === 'ArrowDown') mIdx = (mIdx + 1) % mItems.length; else if (k === 'ArrowUp') mIdx = (mIdx - 1 + mItems.length) % mItems.length; else return pickMention(mItems[mIdx]);
    drawMention(+T.mention.dataset.q);
  }
  function pickMention(p) {
    const qlen = +T.mention.dataset.q || 0; const pos = T.input.selectionStart;
    const name = p.all ? 'All' : p.display_name;
    T.input.value = T.input.value.slice(0, pos - qlen - 1) + '@' + name + ' ' + T.input.value.slice(pos);
    const np = pos - qlen - 1 + name.length + 2; T.input.setSelectionRange(np, np); T.input.focus();
    T.mentions.set(name, p.id); T.mention.hidden = true; updateSendBtn();
  }
  const collectMentions = (text) => [...T.mentions].filter(([name]) => text.includes('@' + name)).map(([name, id]) => ({ id, name }));

  // ── công cụ soạn ──
  function toggleFormat() { T.fmtHint.hidden = !T.fmtHint.hidden; T.input.focus(); }
  function quickList() { try { return JSON.parse(localStorage.getItem('pichat-quick') || 'null') || QUICK_DEFAULT; } catch { return QUICK_DEFAULT; } }
  function quickMenu(e) {
    const list = quickList();
    popMenu(e.currentTarget, [...list.map((t) => [null, t, () => { T.input.value = t; autosize(true); updateSendBtn(); T.input.focus(); }]), '-',
      ['plus', 'Thêm tin nhắn nhanh', () => { const t = prompt('Nội dung tin nhắn nhanh:'); if (t?.trim()) { localStorage.setItem('pichat-quick', JSON.stringify([...quickList(), t.trim()].slice(-12))); toast('Đã thêm tin nhắn nhanh'); } }],
      list.length ? ['trash', 'Xoá tin nhắn nhanh cuối', () => { localStorage.setItem('pichat-quick', JSON.stringify(quickList().slice(0, -1))); toast('Đã xoá'); }] : null,
    ], { header: h('div', { class: 'menu-head' }, 'Tin nhắn nhanh'), cls: 'quick-menu' });
  }
  function setPrio(p) {
    T.prio = T.prio === p ? null : p;
    T.prioBar.hidden = !T.prio;
    if (T.prio) T.prioBar.replaceChildren(h('span', { class: 'prio-tag ' + T.prio }, T.prio === 'urgent' ? 'KHẨN CẤP' : 'QUAN TRỌNG'), h('span', { class: 'muted sm' }, 'Tin tiếp theo sẽ được đánh dấu'), iconBtn('x', 'Bỏ đánh dấu', () => setPrio(T.prio), 'sm'));
    T.input.focus();
  }
  function moreMenu(e) {
    popMenu(e.currentTarget, [
      ['alert', 'Đánh dấu tin quan trọng', () => setPrio('important'), '', T.prio === 'important'],
      ['alert', 'Đánh dấu tin khẩn cấp', () => setPrio('urgent'), 'danger', T.prio === 'urgent'],
      '-',
      ['poll', 'Tạo bình chọn', openPollForm],
      ['clock', 'Tạo nhắc hẹn', openReminderForm],
      ['note', 'Tạo ghi chú', openNoteForm],
      ['mic', 'Ghi âm tin nhắn thoại', startRecord],
    ]);
  }
  // ───── bình chọn / nhắc hẹn / ghi chú ─────
  function openPollForm() {
    const conv = S.active;
    const q = h('input', { class: 'input', id: 'poll-q', maxlength: 200, placeholder: 'Đặt câu hỏi bình chọn' });
    const list = h('div', { class: 'poll-opts' });
    const addOpt = (v = '') => { if (list.children.length >= 10) return toast('Tối đa 10 phương án'); const row = h('div', { class: 'poll-opt-row' }, h('input', { class: 'input poll-opt', maxlength: 100, placeholder: `Phương án ${list.children.length + 1}`, value: v }), iconBtn('x', 'Xoá phương án', () => { if (list.children.length > 2) row.remove(); }, 'sm')); list.append(row); };
    addOpt(); addOpt();
    const multi = h('input', { type: 'checkbox', id: 'poll-multi' });
    modal('Tạo bình chọn', h('div', { class: 'poll-form' }, h('div', { class: 'lbl' }, 'Chủ đề'), q, h('div', { class: 'lbl' }, 'Các phương án'), list,
      h('button', { class: 'link', type: 'button', id: 'poll-add', onclick: () => addOpt() }, '+ Thêm phương án'),
      h('label', { class: 'row gap' }, multi, 'Cho phép chọn nhiều phương án')), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', id: 'poll-create', onclick: async (e) => {
        const question = q.value.trim(); const options = [...list.querySelectorAll('.poll-opt')].map((i) => i.value.trim()).filter(Boolean);
        if (!question) return toast('Nhập chủ đề bình chọn');
        if (options.length < 2) return toast('Cần ít nhất 2 phương án');
        if (new Set(options).size !== options.length) return toast('Các phương án không được trùng nhau');
        e.target.disabled = true;
        try { onMessage(await api.sendMessage(conv, { type: 'poll', body: question, meta: { options, multi: multi.checked } })); close(); } catch (er) { toast('Không tạo được bình chọn: ' + viError(er)); e.target.disabled = false; }
      } }, 'Tạo bình chọn')]);
    setTimeout(() => q.focus(), 50);
  }
  const pinKind = (m) => ({ note: ['note', 'Ghi chú'], poll: ['poll', 'Bình chọn'], reminder: ['clock', 'Nhắc hẹn'] }[m.type] || ['chat', 'Tin nhắn']);
  const pad2 = (n) => String(n).padStart(2, '0');
  const localInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  function openReminderForm() {
    const conv = S.active;
    const t = h('input', { class: 'input', id: 'rem-title', maxlength: 200, placeholder: 'Nội dung nhắc hẹn (VD: Họp duyệt phương án)' });
    const def = new Date(Date.now() + 3600e3); def.setMinutes(0, 0, 0);
    const at = h('input', { class: 'input', id: 'rem-at', type: 'datetime-local', value: localInput(def) });
    modal('Tạo nhắc hẹn', h('div', { class: 'poll-form' }, h('div', { class: 'lbl' }, 'Nội dung'), t, h('div', { class: 'lbl' }, 'Thời gian'), at,
      h('p', { class: 'muted sm' }, 'Mọi người trong trò chuyện sẽ được nhắc khi đang mở PiChat. Bấm "Thêm vào lịch" trên thẻ nhắc hẹn để điện thoại tự nhắc cả khi đóng app.')), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', id: 'rem-create', onclick: async (e) => {
        const title = t.value.trim(); const d = new Date(at.value);
        if (!title) return toast('Nhập nội dung nhắc hẹn');
        if (isNaN(d)) return toast('Chọn thời gian');
        if (d.getTime() < Date.now() - 60e3) return toast('Thời gian nhắc phải ở tương lai');
        e.target.disabled = true;
        try { onMessage(await api.sendMessage(conv, { type: 'reminder', body: title, meta: { at: d.toISOString() } })); close(); } catch (er) { toast('Không tạo được nhắc hẹn: ' + viError(er)); e.target.disabled = false; }
      } }, 'Tạo nhắc hẹn')]);
    setTimeout(() => t.focus(), 50);
  }
  function openNoteForm() {
    const conv = S.active;
    const t = h('textarea', { class: 'input', id: 'note-body', rows: 5, maxlength: 2000, placeholder: 'Nội dung ghi chú (VD: thông tin dự án, địa chỉ công trình, mật khẩu wifi…)' });
    const pin = h('input', { type: 'checkbox', id: 'note-pin', checked: true });
    modal('Tạo ghi chú', h('div', { class: 'poll-form' }, t, h('label', { class: 'row gap' }, pin, 'Ghim lên đầu trò chuyện')), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', id: 'note-create', onclick: async (e) => {
        const body = t.value.trim(); if (!body) return toast('Nhập nội dung ghi chú');
        e.target.disabled = true;
        try {
          const m = await api.sendMessage(conv, { type: 'note', body }); onMessage(m); close();
          if (pin.checked) { await api.pinMessage(m.id, true).catch(() => {}); loadPinned(conv); }
        } catch (er) { toast('Không tạo được ghi chú: ' + viError(er)); e.target.disabled = false; }
      } }, 'Tạo ghi chú')]);
    setTimeout(() => t.focus(), 50);
  }
  const fmtWhen = (iso) => { const d = new Date(iso); return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][d.getDay()]}, ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`; };
  function downloadIcs(m) {
    const d = new Date(m.meta.at); const z = (x) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const end = new Date(d.getTime() + 30 * 60e3);
    const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PiChat//VI', 'BEGIN:VEVENT', `UID:${m.id}@pichat`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(d)}`, `DTEND:${z(end)}`,
      `SUMMARY:${(m.body || 'Nhắc hẹn').replace(/[\n,;]/g, ' ')}`, 'DESCRIPTION:Nhắc hẹn từ PiChat', 'BEGIN:VALARM', 'TRIGGER:-PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Nhắc hẹn', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob([txt], { type: 'text/calendar' })), download: 'nhac-hen.ics' }); document.body.append(a); a.click(); a.remove();
  }
  function pollCard(m) {
    const opts = m.meta?.options || []; const votes = S.polls.get(m.conversation_id)?.get(m.id) || new Map();
    const counts = opts.map(() => []); votes.forEach((arr, u) => arr.forEach((i) => counts[i]?.push(u)));
    const voters = [...votes.values()].filter((a) => a.length).length;
    const mineSel = new Set(votes.get(S.me.id) || []); const closed = !!m.meta?.closed;
    const max = Math.max(1, ...counts.map((c) => c.length));
    const vote = async (i) => {
      if (closed) return toast('Bình chọn đã khoá');
      let next = m.meta?.multi ? (mineSel.has(i) ? [...mineSel].filter((x) => x !== i) : [...mineSel, i]) : (mineSel.has(i) ? [] : [i]);
      onPollVote({ message_id: m.id, conversation_id: m.conversation_id, user_id: S.me.id, options: next });
      try { await api.votePoll(m.id, next); } catch (e) { toast(/closed/.test(e.message) ? 'Bình chọn đã khoá' : viError(e)); loadPolls(m.conversation_id).then(renderMessages); }
    };
    return h('div', { class: 'tc-card poll-card' + (closed ? ' closed' : '') },
      h('div', { class: 'tc-head' }, ic('poll'), h('span', {}, 'Bình chọn'), closed ? h('b', { class: 'tc-tag' }, 'Đã khoá') : null),
      h('b', { class: 'tc-title' }, m.body || ''),
      h('div', { class: 'muted sm' }, (m.meta?.multi ? 'Chọn nhiều phương án' : 'Chọn 1 phương án') + ` · ${voters} người đã bình chọn`),
      ...opts.map((o, i) => h('button', { class: 'poll-opt-btn' + (mineSel.has(i) ? ' on' : ''), 'data-opt': i, disabled: closed, onclick: () => vote(i) },
        h('span', { class: 'po-bar', style: `width:${Math.round((counts[i].length / max) * 100)}%` }),
        h('span', { class: 'po-check' }, mineSel.has(i) ? ic('check') : null), h('span', { class: 'po-txt' }, o),
        h('span', { class: 'po-n', title: counts[i].map((u) => profileOf(u)?.display_name || '').join(', ') }, String(counts[i].length)))));
  }
  function reminderCard(m) {
    const at = m.meta?.at; const past = at && new Date(at) < new Date();
    return h('div', { class: 'tc-card rem-card' + (past ? ' past' : '') },
      h('div', { class: 'tc-head' }, ic('clock'), h('span', {}, 'Nhắc hẹn'), past ? h('b', { class: 'tc-tag' }, 'Đã đến giờ') : null),
      h('b', { class: 'tc-title' }, m.body || ''),
      h('div', { class: 'rem-when' }, at ? fmtWhen(at) : ''),
      h('button', { class: 'btn sm rem-ics', onclick: () => downloadIcs(m) }, ic('calendar'), 'Thêm vào lịch'));
  }
  function noteCard(m) {
    return h('div', { class: 'tc-card note-card' }, h('div', { class: 'tc-head' }, ic('note'), h('span', {}, 'Ghi chú')), h('div', { class: 'note-body', html: linkify(m.body || '') }));
  }
  // nhắc khi đến giờ (app đang mở)
  const FIRED = 'pichat-reminders-fired';
  function checkReminders() {
    let fired; try { fired = new Set(JSON.parse(localStorage.getItem(FIRED) || '[]')); } catch { fired = new Set(); }
    const now = Date.now(); let changed = false;
    for (const list of S.msgs.values()) for (const m of list) {
      if (m.type !== 'reminder' || m.recalled_at || !m.meta?.at || fired.has(m.id)) continue;
      const t = new Date(m.meta.at).getTime(); if (t > now || now - t > 15 * 60e3) continue;
      fired.add(m.id); changed = true;
      const c = convById(m.conversation_id); const txt = `⏰ Nhắc hẹn: ${m.body}`;
      toast(txt, { onClick: () => c && openConv(c.id) });
      try { if (document.visibilityState !== 'visible' && Notification.permission === 'granted') new Notification('PiChat — Nhắc hẹn', { body: m.body + (c ? ' · ' + convTitle(c) : ''), icon: 'icons/icon-192.png', tag: 'rem-' + m.id }); } catch { /* bỏ qua */ }
    }
    if (changed) localStorage.setItem(FIRED, JSON.stringify([...fired].slice(-300)));
  }
  function sendContactCard() {
    const pick = friendPicker([], true);
    modal('Gửi danh thiếp', pick.el, (close) => [h('button', { class: 'btn', onclick: close }, 'Huỷ'), h('button', { class: 'btn primary', onclick: async () => {
      const id = [...pick.picked][0]; if (!id) return toast('Chọn 1 người bạn'); const p = S.profiles.get(id); close();
      try { onMessage(await api.sendMessage(S.active, { type: 'text', body: `[Danh thiếp] ${p.display_name} (@${p.username})`, meta: { contact: { id: p.id, display_name: p.display_name, username: p.username, avatar_url: p.avatar_url || null } } })); } catch (er) { toast('Gửi thất bại: ' + er.message); }
    } }, 'Gửi')]);
  }
  async function screenshot(hint) {
    if (hint) toast('Chọn cửa sổ/màn hình bạn muốn chụp');
    let stream; try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch { return; }
    try {
      const v = h('video', { muted: true, playsinline: true }); v.srcObject = stream; await v.play(); await new Promise((r) => setTimeout(r, 250));
      const cv = h('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight; cv.getContext('2d').drawImage(v, 0, 0);
      stream.getTracks().forEach((t) => t.stop());
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const url = URL.createObjectURL(blob);
      modal('Gửi ảnh chụp màn hình', h('img', { class: 'shot-preview', src: url, alt: 'Ảnh chụp màn hình' }), (close) => [h('button', { class: 'btn', onclick: () => { URL.revokeObjectURL(url); close(); } }, 'Huỷ'), h('button', { class: 'btn primary', onclick: () => { close(); sendFiles([new File([blob], `chup-man-hinh-${Date.now()}.png`, { type: 'image/png' })], 'image'); } }, 'Gửi')]);
    } catch (e) { stream?.getTracks().forEach((t) => t.stop()); toast('Không chụp được màn hình'); }
  }

  function setReply(m) {
    S.reply = m;
    if (!m) { T.replyBar.hidden = true; return; }
    T.replyBar.hidden = false;
    T.replyBar.replaceChildren(h('div', { class: 'reply-quote' }, h('div', { class: 'reply-txt' }, h('b', {}, ic('reply'), ' Trả lời ', nameOf(m.sender_id)), h('span', {}, snippet(m)))), iconBtn('x', 'Huỷ trả lời', () => setReply(null)));
    T.input.focus();
  }
  const snippet = (m) => (m.recalled_at ? 'Tin nhắn đã thu hồi' : m.type === 'image' ? '[Hình ảnh]' : m.type === 'sticker' ? '[Sticker]' : isVideoPreview(m) ? videoLabel(m) : m.type === 'file' ? `[File] ${m.attachment?.name}` : m.type === 'voice' ? '[Tin nhắn thoại]' : m.type === 'call_log' ? '[Cuộc gọi]' : m.type === 'poll' ? '[Bình chọn] ' + (m.body || '') : m.type === 'reminder' ? '[Nhắc hẹn] ' + (m.body || '') : m.type === 'note' ? '[Ghi chú] ' + (m.body || '').slice(0, 100) : (m.body || '').slice(0, 120));

  // gửi lạc quan: tin hiện ngay (mờ) rồi gửi ngầm; xong thì thay bằng tin thật, lỗi thì gỡ và báo
  function makeLocal(conv, p) {
    const last = (S.msgs.get(conv) || []).at(-1)?.created_at;
    const t = Math.max(Date.now(), last ? Date.parse(last) + 1 : 0);
    return { id: 'local-' + Math.random().toString(36).slice(2, 10), conversation_id: conv, sender_id: S.me.id, type: 'text', body: null, attachment: null, meta: null, reply_to: null, effect: null, created_at: new Date(t).toISOString(), _pending: true, ...p };
  }
  const sameOut = (x, m) => x._pending && x.sender_id === m.sender_id && x.type === m.type && (m.type === 'text' ? (x.body ?? null) === (m.body ?? null) : !!x.attachment && x.attachment.name === m.attachment?.name && x.attachment.size === m.attachment?.size);
  function settleLocal(local, real) {
    if (local._settled) return; local._settled = true;
    const conv = local.conversation_id, list = S.msgs.get(conv), c = convById(conv);
    const dup = !!list?.some((x) => x.id === real.id), i = list ? list.indexOf(local) : -1;
    if (list && i >= 0) { if (dup) list.splice(i, 1); else list[i] = real; }
    if (c?.last_message?.id === local.id) c.last_message = { ...real, file_name: real.attachment?.name, file_mime: real.attachment?.mime, file_duration: real.attachment?.duration };
    if (real.effect) markPlayed(real.id);
    if (local.attachment?.local && real.attachment?.path) api.primeUrl?.(real.attachment.path, local.attachment.local);
    if (S.active === conv && T.list?.isConnected && T.X) {
      const row = T.list.querySelector(`.msg[data-id="${local.id}"]`);
      const X = T.X; X.byId.delete(local.id);
      if (dup) { row?.remove(); T.rendN = list.length; }
      else if (row && list && i >= 0) {
        X.byId.set(real.id, real); if (X.lastMine?.id === local.id) X.lastMine = real;
        const tmp = []; T.build(i, tmp); const nr = tmp.find((n) => n.classList?.contains('msg'));
        if (nr) { const keep = T.list.scrollTop; row.replaceWith(nr); T.list.scrollTop = keep; }
        const st = tmp.find((n) => n.classList?.contains('msg-status')); if (st) { T.list.querySelector('.msg-status')?.remove(); T.list.append(st); }
      }
    }
    queueChrome(); saveBoot();
  }
  function failLocal(local) {
    local._settled = true;
    const conv = local.conversation_id, list = S.msgs.get(conv), c = convById(conv);
    if (list) { const i = list.indexOf(local); if (i >= 0) list.splice(i, 1); }
    if (S.active === conv && T.list?.isConnected) { T.list.querySelector(`.msg[data-id="${local.id}"]`)?.remove(); if (list) T.rendN = list.length; T.X?.byId.delete(local.id); }
    if (c?.last_message?.id === local.id) { const prev = list?.at(-1); c.last_message = prev ? { ...prev, file_name: prev.attachment?.name, file_mime: prev.attachment?.mime, file_duration: prev.attachment?.duration } : null; }
    queueChrome();
  }
  function sendText() {
    const text = T.input.value.trim(); if (!text || !S.active) return;
    const conv = S.active, reply_to = S.reply?.id || null;
    const meta = {}; const ms = collectMentions(text); if (ms.length) meta.mentions = ms; if (T.prio) meta.priority = T.prio;
    const effect = T.fx; setFx(null); T.fxDismiss = false;
    T.input.value = ''; autosize(); updateSendBtn(); setReply(null); T.panel.hidden = true; T.mention.hidden = true; T.mentions = new Map(); if (T.prio) setPrio(T.prio);
    const mm = Object.keys(meta).length ? meta : null;
    const local = makeLocal(conv, { body: text, reply_to, meta: mm, effect: effect || null });
    onMessage(local);
    api.sendMessage(conv, { type: 'text', body: text, reply_to, meta: mm, effect }).then((real) => settleLocal(local, real)).catch((e) => {
      failLocal(local); toast('Gửi thất bại: ' + e.message);
      if (S.active === conv) { T.input.value = T.input.value ? text + ' ' + T.input.value : text; autosize(true); if (effect) setFx(effect); updateSendBtn(); }
    });
  }
  async function sendQuick(t) { try { onMessage(await api.sendMessage(S.active, { type: 'text', body: t, reply_to: S.reply?.id || null })); setReply(null); } catch (e) { toast('Gửi thất bại: ' + e.message); } }
  async function sendSticker(id) { try { onMessage(await api.sendMessage(S.active, { type: 'sticker', meta: { sticker: id }, reply_to: S.reply?.id || null })); setReply(null); } catch (e) { toast('Gửi sticker thất bại: ' + e.message); } }
  async function sendFiles(list, kind) {
    const conv = S.active; const files = [...list]; T.img.value = ''; T.file.value = '';
    const reply_to = S.reply?.id || null; if (reply_to) setReply(null);
    const jobs = [];
    for (const f of files) {
      if (f.size > MAX_UPLOAD) { toast(`${f.name}: tối đa ${MAX_UPLOAD / 1048576} MB (giới hạn gói Supabase Free)`); continue; }
      const isVid = !f.type.startsWith('image/') && isVideoAttachment({ mime: f.type, name: f.name });
      const type = kind === 'image' && f.type.startsWith('image/') ? 'image' : 'file';
      // hiện ngay bản xem trước cục bộ (có thanh tiến độ), rồi tải NGUYÊN BẢN lên ngầm — không nén, không đổi chất lượng
      const local = makeLocal(conv, { type, reply_to, attachment: { name: f.name, size: f.size, mime: f.type, ...(type === 'image' ? { local: URL.createObjectURL(f) } : {}), ...(isVid ? { video: true, localVid: URL.createObjectURL(f) } : {}) }, _progress: 0 });
      onMessage(local); jobs.push({ f, type, local, isVid });
    }
    if (jobs.length) scrollBottom();
    for (const { f, type, local, isVid } of jobs) {
      const bar = () => T.list?.querySelector(`.msg[data-id="${local.id}"] .up-bar i`);
      try {
        let thumb = null, extra = {};
        if (type === 'image') { const r = await (await import('./img.js')).makeThumb(f); if (r) { thumb = r.blob; extra = { width: r.width, height: r.height }; Object.assign(local.attachment, extra); } }
        else if (isVid) {
          // ảnh bìa tạo song song với việc tải lên (không làm chậm tải lên); kích thước/thời lượng ghi vào attachment khi xong, trước khi chèn tin
          const pp = makeVideoPoster(f).catch(() => null);
          thumb = pp.then((r) => r?.blob || null);
          extra = pp.then((r) => (r ? { width: r.width, height: r.height, ...(r.duration ? { duration: Math.round(r.duration * 10) / 10 } : {}) } : {}));
        }
        const real = await api.sendMessage(conv, { type, file: f, thumb, extra, reply_to, onProgress: (p) => { local._progress = p; const b = bar(); if (b) b.style.width = Math.round(p * 100) + '%'; } });
        settleLocal(local, real);
      } catch (e) { failLocal(local); toast('Gửi tệp thất bại: ' + e.message); }
    }
  }

  // ghi âm
  let rec = null;
  async function startRecord() {
    if (!window.MediaRecorder) return toast('Trình duyệt chưa hỗ trợ ghi âm');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Không truy cập được micro'); }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec = { mr, stream, chunks, t0: Date.now(), cancel: false, conv: S.active };
    const timer = h('span', { class: 'rec-time' }, '00:00');
    rec.iv = setInterval(() => (timer.textContent = fmtDur((Date.now() - rec.t0) / 1000)), 250);
    T.rec.replaceChildren(h('span', { class: 'rec-dot' }), h('span', {}, 'Đang ghi âm'), timer, h('span', { class: 'grow' }), h('button', { class: 'btn sm', onclick: () => stopRecord(true) }, 'Huỷ'), h('button', { class: 'btn sm primary', onclick: () => stopRecord(false) }, ic('send'), ' Gửi'));
    T.rec.hidden = false; T.row.hidden = true;
    mr.onstop = async () => {
      const r = rec; rec = null; clearInterval(r.iv); r.stream.getTracks().forEach((t) => t.stop());
      T.rec.hidden = true; T.row.hidden = false;
      const dur = (Date.now() - r.t0) / 1000;
      if (r.cancel || dur < 0.8) return dur < 0.8 && !r.cancel ? toast('Ghi âm quá ngắn') : null;
      const type = (mr.mimeType || 'audio/webm').split(';')[0];
      const file = new File(r.chunks, `ghi-am-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      try { onMessage(await api.sendMessage(r.conv, { type: 'voice', file, extra: { duration: Math.round(dur) } })); } catch (e) { toast('Gửi ghi âm thất bại: ' + e.message); }
    };
    mr.start(250);
  }
  function stopRecord(cancel) { if (!rec) return; rec.cancel = cancel; rec.mr.stop(); }

  // ───────────────────────── tin nhắn ─────────────────────────
  const nearBottom = () => T.list && T.list.scrollHeight - T.list.scrollTop - T.list.clientHeight < 120;
  const scrollBottom = () => T.list && (T.list.scrollTop = T.list.scrollHeight);

  function statusOf(m, c) {
    if (c.is_self) return 'Đã gửi';
    const rs = (S.reads.get(c.id) || []).filter((r) => r.user_id !== S.me.id);
    if (c.type === 'direct') {
      const r = rs[0]; if (!r) return 'Đã gửi';
      if (r.last_read_at >= m.created_at) return 'Đã xem';
      if (r.last_delivered_at >= m.created_at) return 'Đã nhận';
      return 'Đã gửi';
    }
    const n = rs.filter((r) => r.last_read_at >= m.created_at).length;
    return n ? `${n} người đã xem` : 'Đã gửi';
  }
  function reactChips(m, c) {
    const map = S.reactions.get(c.id)?.get(m.id); if (!map?.size) return null;
    const by = new Map(); for (const [u, e] of map) { if (!by.has(e)) by.set(e, []); by.get(e).push(u); }
    const mine = map.get(S.me.id);
    return h('div', { class: 'react-chips' }, ...[...by].sort((a, b) => b[1].length - a[1].length).map(([e, us]) => h('button', { class: 'react-chip' + (e === mine ? ' mine' : ''), title: us.map(nameOf).join(', '), 'data-emoji': e, onclick: () => react(m, e === mine ? null : e) }, h('span', {}, e), h('b', {}, us.length))));
  }
  function react(m, emoji) {
    const conv = m.conversation_id;
    if (!S.reactions.has(conv)) S.reactions.set(conv, new Map());
    const map = S.reactions.get(conv); if (!map.has(m.id)) map.set(m.id, new Map());
    if (emoji) map.get(m.id).set(S.me.id, emoji); else map.get(m.id).delete(S.me.id);
    renderMessages();
    api.react(m.id, emoji).catch((e) => { toast(viError(e)); loadReactions(conv).then(() => renderMessages()); });
  }
  function reactPop(anchor, m) {
    document.querySelector('.react-pop')?.remove();
    const mine = S.reactions.get(m.conversation_id)?.get(m.id)?.get(S.me.id);
    const pop = h('div', { class: 'react-pop', role: 'menu' }, ...REACTS.map((e) => h('button', { class: 'react-opt' + (e === mine ? ' on' : ''), 'aria-label': 'Thả ' + e, 'data-emoji': e, onclick: () => { pop.remove(); react(m, e); } }, e)),
      mine ? h('button', { class: 'react-opt rm', 'aria-label': 'Gỡ cảm xúc', title: 'Gỡ cảm xúc', onclick: () => { pop.remove(); react(m, null); } }, ic('x')) : null);
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth + 10)) + 'px';
    pop.style.top = Math.max(8, r.top - pop.offsetHeight - 6) + 'px';
    let tm; const keep = () => clearTimeout(tm); const leave = () => { tm = setTimeout(() => pop.remove(), 350); };
    pop.addEventListener('mouseenter', keep); pop.addEventListener('mouseleave', leave); anchor.addEventListener('mouseleave', leave, { once: true });
    setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!pop.contains(ev.target) && ev.target !== anchor) { pop.remove(); removeEventListener('pointerdown', off, true); } }, true), 0);
  }

  function renderMessages(forceBottom = false) {
    const c = convById(S.active); if (!c || !T.list) return;
    const keep = forceBottom || nearBottom();
    const msgs = S.msgs.get(c.id) || [];
    const byId = new Map(msgs.map((m) => [m.id, m]));
    const starred = S.starred.get(c.id) || new Set();
    const lastMine = [...msgs].reverse().find((m) => m.sender_id === S.me.id && !['system', 'call_log'].includes(m.type));
    const hits = new Set(S.csearch?.hits || []);
    const X = { byId, starred, lastMine, hits };
    const buildAt = (i, out) => {
      const m = msgs[i];
      const d = dayKey(m.created_at);
      if (i === 0 || d !== dayKey(msgs[i - 1].created_at)) out.push(h('div', { class: 'day-sep' }, h('span', {}, dayLabel(m.created_at))));
      if (m.type === 'system') { const target = m.meta?.pin; out.push(h('div', { class: 'sys-msg' }, h('span', { class: target ? 'clickable' : '', onclick: target ? () => jumpTo(target) : null }, target ? ic('pin') : null, `${nameOf(m.sender_id)} ${m.body}`))); return; }
      const mine = m.sender_id === S.me.id;
      const prev = msgs[i - 1], next = msgs[i + 1];
      const sameAsPrev = prev && prev.sender_id === m.sender_id && prev.type !== 'system' && dayKey(prev.created_at) === d && new Date(m.created_at) - new Date(prev.created_at) < 300000;
      const sameAsNext = next && next.sender_id === m.sender_id && next.type !== 'system' && dayKey(next.created_at) === d && new Date(next.created_at) - new Date(m.created_at) < 300000;
      const isSticker = m.type === 'sticker' && !m.recalled_at;
      const row = h('div', { class: `msg ${mine ? 'mine' : 'theirs'}${sameAsPrev ? ' cont' : ''}${X.hits.has(m.id) ? ' hit' : ''}${mentionedMe(m) && !mine ? ' mentioned' : ''}${m._pending ? ' pending' : ''}`, 'data-id': m.id, 'data-type': m.type });
      if (!mine) row.append(sameAsNext ? h('div', { class: 'ava-space' }) : avatar(S.profiles.get(m.sender_id) || { id: m.sender_id, display_name: '?' }, 36));
      const bubble = h('div', { class: 'bubble' + (m.recalled_at ? ' recalled' : '') + ((m.type === 'image' || isVidMsg(m)) && !m.recalled_at ? ' media' : '') + (isSticker ? ' sticker' : '') + (m.type === 'call_log' ? ' call-card' : '') + (m.pinned_at ? ' pinned' : '') });
      if (!mine && c.type === 'group' && !sameAsPrev) bubble.append(h('div', { class: 'sender' }, nameOf(m.sender_id)));
      if (m.meta?.priority && !m.recalled_at) bubble.append(h('div', { class: 'prio-tag ' + m.meta.priority }, ic('alert'), m.meta.priority === 'urgent' ? 'KHẨN CẤP' : 'QUAN TRỌNG'));
      if (m.meta?.forwarded && !m.recalled_at) bubble.append(h('div', { class: 'fwd-tag' }, ic('forward'), 'Đã chuyển tiếp'));
      if (m.reply_to && !m.recalled_at) { const r = X.byId.get(m.reply_to); bubble.append(h('div', { class: 'quote', onclick: () => jumpTo(m.reply_to) }, h('b', {}, r ? nameOf(r.sender_id) : 'Tin nhắn'), h('span', {}, r ? snippet(r) : 'Tin nhắn cũ'))); }
      bubble.append(content(m, mine));
      bubble.append(h('div', { class: 'meta' }, X.starred.has(m.id) ? h('span', { class: 'star', title: 'Đã đánh dấu' }, ic('starFill')) : null, m.pinned_at ? h('span', { class: 'pin-flag', title: 'Đã ghim' }, ic('pin')) : null, m.effect && EFFECTS[m.effect] && !m.recalled_at ? h('button', { class: 'fx-badge', type: 'button', 'aria-label': 'Phát lại hiệu ứng ' + EFFECTS[m.effect].name, title: 'Phát lại hiệu ứng ' + EFFECTS[m.effect].name, onclick: (e) => { e.stopPropagation(); playFx(m, true); } }, EFFECTS[m.effect].icon) : null, hhmm(m.created_at)));
      const wrap = h('div', { class: 'bwrap' }, bubble);
      const chips = !m.recalled_at ? reactChips(m, c) : null;
      if (chips) { wrap.append(chips); row.classList.add('has-react'); }
      if (!m.recalled_at) {
        const like = h('button', { class: 'like-btn' + (chips ? ' has' : ''), 'aria-label': 'Thả cảm xúc', title: 'Thả cảm xúc', onclick: (e) => { e.stopPropagation(); const mineR = S.reactions.get(c.id)?.get(m.id)?.get(S.me.id); if (isTouch()) reactPop(like, m); else react(m, mineR ? null : '👍'); } }, ic('thumb'));
        let hov; like.addEventListener('mouseenter', () => { hov = setTimeout(() => reactPop(like, m), 280); }); like.addEventListener('mouseleave', () => clearTimeout(hov));
        wrap.append(like);
      }
      row.append(wrap);
      row.append(h('div', { class: 'msg-tools' },
        !m.recalled_at && m.type !== 'call_log' ? h('button', { class: 'mt-btn', 'aria-label': 'Trả lời', title: 'Trả lời', onclick: () => setReply(m) }, ic('reply')) : null,
        !m.recalled_at && m.type !== 'call_log' ? h('button', { class: 'mt-btn', 'aria-label': 'Chuyển tiếp', title: 'Chuyển tiếp', onclick: () => openForward(m) }, ic('forward')) : null,
        h('button', { class: 'mt-btn msg-act', 'aria-label': 'Tuỳ chọn tin nhắn', title: 'Thêm', onclick: (e) => msgMenu(e, m) }, ic('more'))));
      longPress(row, (e) => msgMenu(e.touches ? { currentTarget: bubble } : e, m));
      out.push(row);
      if (X.lastMine && m.id === X.lastMine.id) out.push(h('div', { class: 'msg-status', 'data-status': statusOf(m, c) }, statusOf(m, c)));
    };
    const out = []; for (let i = 0; i < msgs.length; i++) buildAt(i, out);
    T.build = buildAt; T.X = X; T.rendConv = c.id; T.rendN = msgs.length;
    if (!msgs.length) out.push(h('div', { class: 'empty-thread' }, convAvatar(c, 80), h('b', {}, convTitle(c)), h('p', { class: 'muted' }, c.is_self ? 'Lưu và đồng bộ dữ liệu giữa các thiết bị — gửi file, ảnh, ghi chú cho chính bạn.' : 'Hãy gửi lời chào 👋')));
    // video đang phát: giữ nguyên bong bóng cũ (không dựng lại) để không bị ngắt khi danh sách vẽ lại
    const keepVids = new Map(); T.list.querySelectorAll('.msg .vid.playing').forEach((b) => { const id = b.closest('.msg')?.dataset.id; if (id) keepVids.set(id, b); });
    T.list.replaceChildren(...out);
    keepVids.forEach((b, id) => { const nb = T.list.querySelector(`.msg[data-id="${id}"] .vid`); if (nb && nb !== b) nb.replaceWith(b); });
    if (keep) { scrollBottom(); requestAnimationFrame(scrollBottom); }
  }
  // chèn tăng dần 1 tin mới ở cuối (không dựng lại cả danh sách): chỉ dựng lại hàng liền trước (ảnh đại diện/gộp nhóm có thể đổi)
  function appendMessage(m, c, forceBottom) {
    const msgs = S.msgs.get(c.id) || [], X = T.X;
    if (!T.list || !X || !T.build || T.rendConv !== c.id || !T.rendN || T.rendN !== msgs.length - 1 || msgs.at(-1) !== m || S.csearch?.hits?.length || !T.list.isConnected) return false;
    const stick = forceBottom || nearBottom();
    X.byId.set(m.id, m);
    const i = msgs.length - 1;
    if (i > 0) { const prev = T.list.querySelector(`.msg[data-id="${msgs[i - 1].id}"]`); if (prev && !prev.querySelector('.vid.playing')) { const tmp = []; T.build(i - 1, tmp); const nr = tmp.find((n) => n.classList?.contains('msg')); if (nr) prev.replaceWith(nr); } }
    if (m.sender_id === S.me.id && !['system', 'call_log'].includes(m.type)) { X.lastMine = m; T.list.querySelector('.msg-status')?.remove(); }
    T.list.querySelectorAll('.uploading').forEach((x) => x.remove());
    const out = []; T.build(i, out); T.list.append(...out); T.rendN = msgs.length;
    if (stick) { scrollBottom(); requestAnimationFrame(scrollBottom); }
    return true;
  }
  // hiệu ứng tin nhắn: mỗi tin chỉ phát 1 lần trên mỗi thiết bị (nhớ id trong localStorage); chạm vào 💗 để phát lại
  const fxPending = new Map();
  function playFx(m, force = false) {
    const kind = m?.effect; if (!kind || !EFFECTS[kind] || m.recalled_at) return;
    if (!force) { if (wasPlayed(m.id)) return; markPlayed(m.id); if (!fxEnabled()) return; }
    if (S.active !== m.conversation_id || !T.list?.isConnected) return;
    import('./fx-play.js').then((x) => x.playEffect(kind, threadEl)).catch(() => {});
  }
  function jumpTo(id) {
    const el = T.list?.querySelector(`[data-id="${id}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); }
    else toast('Tin nhắn này đã cũ, hãy cuộn lên để xem');
  }
  function fmtText(s) {
    let x = linkify(s || '');
    if (!/https?:\/\//.test(s || '')) x = x.replace(/\*([^*\n<]+)\*/g, '<b>$1</b>').replace(/(^|[\s>])_([^_\n<]+)_/g, '$1<i>$2</i>').replace(/~([^~\n<]+)~/g, '<s>$1</s>').replace(/`([^`\n<]+)`/g, '<code>$1</code>');
    return x;
  }
  function content(m, mine) {
    if (m.recalled_at) return h('div', { class: 'text muted-i' }, 'Tin nhắn đã được thu hồi');
    if (m.type === 'text') {
      if (m.meta?.contact) { const p = m.meta.contact; return h('div', { class: 'contact-card' }, h('div', { class: 'cc-top' }, avatar(p, 44), h('div', {}, h('b', {}, p.display_name), h('div', { class: 'muted sm' }, '@' + p.username))), p.id !== S.me.id ? h('button', { class: 'btn sm block', onclick: () => (S.contacts.some((c) => c.profile?.id === p.id && c.status === 'accepted') ? chatWith(p.id) : (S.tab = 'contacts', renderList(), setTimeout(() => { const i = $('#find-input'); if (i) { i.value = '@' + p.username; } }, 50))) }, 'Nhắn tin') : null); }
      const emojiOnly = /^(\p{Extended_Pictographic}|\uFE0F|\u200D|\s){1,8}$/u.test(m.body || '');
      let html = fmtText(m.body);
      for (const x of m.meta?.mentions || []) { const tok = esc('@' + x.name); html = html.split(tok).join(`<span class="mention${x.id === S.me.id || x.id === 'all' ? ' me' : ''}" data-uid="${esc(x.id)}">${tok}</span>`); }
      return h('div', { class: 'text' + (emojiOnly ? ' big-emoji' : ''), html });
    }
    if (m.type === 'poll') return pollCard(m);
    if (m.type === 'reminder') return reminderCard(m);
    if (m.type === 'note') return noteCard(m);
    if (m.type === 'sticker') return h('img', { class: 'sticker-img', src: stickerUrl(m.meta?.sticker || 'pi/hi'), alt: stickerName(m.meta?.sticker), title: stickerName(m.meta?.sticker), width: 130, height: 130 });
    if (m.attachment_expired_at && ['image', 'file', 'voice'].includes(m.type)) return expiredCard(m);
    if (m.type === 'image') {
      const a = m.attachment || {};
      const ratio = a.width && a.height ? Math.min(1.4, Math.max(0.5, a.height / a.width)) : 0.75;
      const img = h('img', { class: 'img', alt: a.name || 'Hình ảnh', loading: m._pending ? 'eager' : 'lazy', decoding: 'async', style: `aspect-ratio:${1 / ratio}` });
      // bong bóng chỉ tải ảnh thu nhỏ (nhẹ); chạm vào mới mở bản gốc nguyên chất lượng
      if (a.local) img.src = a.local; else api.fileUrl(a.thumb ? a.path + THUMB_SUFFIX : a.path).catch(() => (a.thumb ? api.fileUrl(a.path) : null)).then((u) => u && (img.src = u)).catch(() => {});
      img.onclick = () => lightbox(img.src, a.path && !m._pending ? () => api.fileUrl(a.path) : null);
      if (m._pending) return h('div', { class: 'img-up' }, img, h('div', { class: 'up-bar' }, h('i', { style: `width:${Math.round((m._progress || 0) * 100)}%` })));
      return img;
    }
    if (m.type === 'file' && isVidMsg(m)) return videoBubble(m);
    if (m.type === 'file') {
      const a = m.attachment || {};
      const ext = (a.name?.split('.').pop() || 'file').slice(0, 4).toUpperCase();
      return h('div', { class: 'file-card' },
        h('span', { class: 'file-ic', 'data-ext': ext }, ext), h('span', { class: 'file-info' }, h('b', {}, a.name), h('span', { class: 'muted sm' }, fmtSize(a.size), convById(m.conversation_id)?.is_self && mine ? ' · Đã gửi' : '')),
        h('button', { class: 'icon-btn file-dl', 'aria-label': 'Tải về', title: 'Tải về', onclick: () => download(a) }, ic('download')));
    }
    if (m.type === 'voice') return voicePlayer(m);
    if (m.type === 'call_log') {
      const k = m.meta?.kind === 'video';
      const st = m.meta?.status;
      const missed = st !== 'ended';
      const label = st === 'ended' ? (mine ? 'Cuộc gọi đi' : 'Cuộc gọi đến') : mine ? { missed: 'Không trả lời', declined: 'Người nhận bận', cancelled: 'Đã huỷ' }[st] || 'Cuộc gọi đi' : 'Cuộc gọi nhỡ';
      const c = convById(m.conversation_id);
      return h('div', { class: 'call-log' + (missed && !mine ? ' missed' : '') },
        h('div', { class: 'call-log-top' }, h('span', { class: 'call-log-ic' }, ic(missed && !mine ? 'missed' : k ? 'video' : 'phone')),
          h('div', {}, h('b', {}, `${label}`), h('div', { class: 'muted sm' }, (k ? 'Video' : 'Thoại') + (st === 'ended' ? ` · ${fmtDur(m.meta.duration)}` : '')))),
        c?.type === 'direct' ? h('button', { class: 'btn sm call-back', onclick: () => calls.start(c.id, others(c)[0], k ? 'video' : 'voice') }, 'Gọi lại') : null);
    }
    return h('div', { class: 'text' }, m.body || '');
  }
  // ── video trong khung chat (kiểu Zalo): ảnh bìa + ▶, chạm để phát ngay trong bong bóng ──
  const isVidMsg = (m) => m.type === 'file' && !m.recalled_at && !m.attachment_expired_at && isVideoAttachment(m.attachment);
  let curVid = null; // chỉ 1 video phát cùng lúc
  // tạm dừng video khi cuộn khuất khỏi khung danh sách tin (theo dõi trực tiếp vị trí, không phụ thuộc IntersectionObserver)
  let vidScrollRaf = 0;
  const pauseOffscreen = () => {
    vidScrollRaf = 0; const root = T.list; if (!root) return; const rr = root.getBoundingClientRect();
    root.querySelectorAll('video.vid-el').forEach((v) => { if (v.paused) return; const r = v.getBoundingClientRect(); const vis = Math.min(r.bottom, rr.bottom) - Math.max(r.top, rr.top); if (vis < Math.min(r.height, rr.height) * 0.25) v.pause(); });
  };
  const onVidScroll = () => { if (!vidScrollRaf) vidScrollRaf = requestAnimationFrame(pauseOffscreen); };
  const vidIO = { observe(v) { const root = v.closest('.msg-list'); if (root && !root.__vidScroll) { root.__vidScroll = true; root.addEventListener('scroll', onVidScroll, { passive: true }); } } };
  function goFullscreen(v) {
    try {
      if (v.requestFullscreen) v.requestFullscreen().catch(() => v.webkitEnterFullscreen?.());
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else if (v.webkitRequestFullscreen) v.webkitRequestFullscreen();
    } catch { toast('Không mở được toàn màn hình'); }
  }
  function videoBubble(m) {
    const a = m.attachment || {};
    const ratio = a.width && a.height ? Math.min(1.8, Math.max(0.5, a.height / a.width)) : 0.62;
    const box = h('div', { class: 'vid' + (m._pending ? ' pending' : ''), style: `aspect-ratio:${1 / ratio}` });
    const poster = h('img', { class: 'vid-poster', alt: a.name || 'Video', loading: m._pending ? 'eager' : 'lazy', decoding: 'async' });
    const play = h('button', { class: 'vid-play', type: 'button', 'aria-label': 'Phát video' }, ic('play'));
    const info = h('span', { class: 'vid-info' }, a.duration ? fmtDur(a.duration) + ' · ' : '', fmtSize(a.size));
    const dl = a.path ? h('button', { class: 'vid-dl', type: 'button', 'aria-label': 'Tải về', title: 'Tải video gốc về', onclick: (e) => { e.stopPropagation(); download(a); } }, ic('download')) : null;
    const fs = h('button', { class: 'vid-fs', type: 'button', 'aria-label': 'Toàn màn hình', title: 'Toàn màn hình' }, '⛶');
    box.append(poster, play, info);
    // nút tải về / toàn màn hình nằm DƯỚI bong bóng để không che thanh điều khiển gốc của video
    const acts = h('div', { class: 'vid-acts' }, fs, dl);
    if (m._pending) box.append(h('div', { class: 'up-bar' }, h('i', { style: `width:${Math.round((m._progress || 0) * 100)}%` })));
    // ảnh bìa: đã lưu (thumb) → ảnh bìa nhẹ; đang gửi → khung hình của tệp cục bộ; tin cũ không có ảnh bìa → khung hình metadata; không giải mã được → nền tối + ▶
    if (a.thumb && a.path) api.fileUrl(a.path + THUMB_SUFFIX).then((u) => (poster.src = u)).catch(() => {});
    else if (m._pending || a.path) {
      const pv = h('video', { class: 'vid-poster vid-meta', muted: true, playsinline: true, preload: 'metadata' });
      pv.setAttribute('playsinline', ''); pv.setAttribute('muted', '');
      const setSrc = (u) => { pv.src = u + (u.includes('#') ? '' : '#t=0.8'); };
      if (a.localVid) setSrc(a.localVid); else api.fileUrl(a.path).then(setSrc).catch(() => {});
      pv.onerror = () => { pv.remove(); box.classList.add('no-poster'); };
      poster.replaceWith(pv);
    } else box.classList.add('no-poster');
    const wrap = h('div', { class: 'vid-wrap' + (m.sender_id === S.me.id ? ' mine' : '') }, box, (dl || fs) && !m._pending ? acts : null);
    if (m._pending) return wrap;
    const start = () => {
      if (!a.path) return;
      box.classList.add('playing');
      const v = h('video', { class: 'vid-el', controls: true, playsinline: true, preload: 'metadata' });
      v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
      const fb = h('div', { class: 'vid-fallback', hidden: true }, h('span', {}, 'Trình duyệt không phát được định dạng video này.'), h('button', { class: 'btn sm primary', type: 'button', onclick: () => download(a) }, ic('download'), ' Tải video về'));
      box.replaceChildren(v, fb);
      fs.onclick = (e) => { e.stopPropagation(); goFullscreen(v); };
      v.addEventListener('play', () => { document.querySelectorAll('video.vid-el').forEach((o) => { if (o !== v && !o.paused) o.pause(); }); curVid = v; });
      v.addEventListener('ended', () => { if (curVid === v) curVid = null; });
      v.onerror = () => { v.hidden = true; fb.hidden = false; box.classList.add('failed'); };
      vidIO?.observe(v);
      api.fileUrl(a.path).then((u) => { v.src = u; v.play().catch(() => {}); }).catch(() => { v.hidden = true; fb.hidden = false; });
    };
    play.onclick = (e) => { e.stopPropagation(); start(); };
    box.addEventListener('click', (e) => { if (!box.classList.contains('playing') && !e.target.closest('.vid-dl, .vid-fs')) start(); });
    return wrap;
  }
  function expiredCard(m) {
    const a = m.attachment || {};
    const kind = m.type === 'image' ? 'image' : m.type === 'voice' ? 'voice' : /^video\//.test(a.mime || '') ? 'video' : 'file';
    const label = { image: 'Ảnh', video: 'Video', file: 'File', voice: 'Tin nhắn thoại' }[kind];
    return h('div', { class: 'expired-card', 'data-kind': kind, role: 'note' },
      h('span', { class: 'expired-ic' }, ic(kind === 'image' ? 'image' : kind === 'video' ? 'video' : kind === 'voice' ? 'mic' : 'file')),
      h('span', { class: 'expired-txt' }, h('b', {}, `${label} đã hết hạn`), h('span', { class: 'muted sm' }, kind === 'file' && a.name ? `${a.name} · đã quá thời gian lưu` : 'Đã quá thời gian lưu trữ')));
  }
  async function download(a) { if (!a?.path) return toast('File đã hết hạn'); try { const u = await api.fileUrl(a.path); const l = h('a', { href: u, download: a.name, target: '_blank', rel: 'noopener' }); document.body.append(l); l.click(); l.remove(); } catch (e) { toast('Không tải được file'); } }
  function voicePlayer(m) {
    const a = m.attachment || {};
    const audio = new Audio(); audio.preload = 'none';
    const bar = h('div', { class: 'vp-fill' });
    const btn = h('button', { class: 'vp-btn', 'aria-label': 'Phát' }, ic('play'));
    const time = h('span', { class: 'vp-time' }, fmtDur(a.duration || 0));
    btn.onclick = async () => {
      if (!a.path) return toast('Tin nhắn thoại đã hết hạn'); if (!audio.src) audio.src = await api.fileUrl(a.path);
      if (audio.paused) { document.querySelectorAll('audio.__playing').forEach((x) => x.pause()); audio.play(); } else audio.pause();
    };
    audio.onplay = () => btn.replaceChildren(ic('pause'));
    audio.onpause = audio.onended = () => btn.replaceChildren(ic('play'));
    audio.ontimeupdate = () => { const d = audio.duration && isFinite(audio.duration) ? audio.duration : a.duration || 1; bar.style.width = (100 * audio.currentTime) / d + '%'; time.textContent = fmtDur(audio.currentTime); };
    audio.onended = () => { btn.replaceChildren(ic('play')); bar.style.width = '0'; time.textContent = fmtDur(a.duration || 0); };
    return h('div', { class: 'voice' }, btn, h('div', { class: 'vp-track' }, ...Array.from({ length: 28 }, (_, i) => h('i', { style: `height:${30 + Math.abs(Math.sin(i * 1.7 + (a.size || 1))) * 70}%` })), bar), time);
  }
  // Chi tiết tin nhắn: mốc thời gian đầy đủ theo giờ máy người xem (HH:mm:ss, dd/mm/yyyy) — dùng để đối chiếu
  function messageDetails(m) {
    const c = convById(m.conversation_id);
    const row = (k, v) => v ? h('div', { class: 'md-row' }, h('span', { class: 'md-k' }, k), h('b', { class: 'md-v' }, v)) : null;
    const rs = (S.reads.get(m.conversation_id) || []).filter((r) => r.user_id !== S.me.id);
    const r = c?.type === 'direct' ? rs[0] : null;
    const mine = m.sender_id === S.me.id;
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })();
    const kind = m.type === 'call_log' ? 'Cuộc gọi' : isVideoPreview(m) ? 'Video' : m.type === 'image' ? 'Hình ảnh' : m.type === 'file' ? 'Tệp' : m.type === 'voice' ? 'Tin nhắn thoại' : m.type === 'sticker' ? 'Sticker' : 'Tin nhắn';
    const body = h('div', { class: 'msg-details', id: 'msg-details' },
      row('Loại', kind),
      row('Người gửi', nameOf(m.sender_id)),
      row(m.type === 'call_log' ? 'Ghi lúc' : 'Đã gửi', exactStamp(m.created_at) + (m._pending ? ' (đang gửi)' : '')),
      m.type === 'call_log' && m.meta?.started_at ? row('Bắt đầu gọi', exactStamp(m.meta.started_at)) : null,
      m.type === 'call_log' && m.meta?.answered_at ? row('Bắt máy', exactStamp(m.meta.answered_at)) : null,
      m.type === 'call_log' && m.meta?.ended_at ? row('Kết thúc', exactStamp(m.meta.ended_at)) : null,
      m.type === 'call_log' && m.meta?.status === 'ended' ? row('Thời lượng', fmtDur(m.meta.duration)) : null,
      m.recalled_at ? row('Đã thu hồi', exactStamp(m.recalled_at)) : null,
      m.edited_at ? row('Đã sửa', exactStamp(m.edited_at)) : null,
      mine && r && r.last_delivered_at >= m.created_at ? row('Đã nhận (mốc đã nhận của người nhận)', exactStamp(r.last_delivered_at)) : null,
      mine && r && r.last_read_at >= m.created_at ? row('Đã xem (mốc đã xem của người nhận)', exactStamp(r.last_read_at)) : null,
      m.attachment?.name ? row('Tệp', `${m.attachment.name}${m.attachment.size ? ' · ' + fmtSize(m.attachment.size) : ''}`) : null,
      h('div', { class: 'muted sm md-tz' }, `Giờ theo múi giờ máy bạn${tz ? ' (' + tz + ')' : ''}. Giờ gửi do máy chủ ghi.`));
    modal('Chi tiết tin nhắn', body, (close) => [h('button', { class: 'btn primary', onclick: close }, 'Đóng')]);
  }
  function msgMenu(e, m) {
    document.querySelector('.react-pop')?.remove();
    const mine = m.sender_id === S.me.id;
    const live = !m.recalled_at;
    const starred = S.starred.get(m.conversation_id)?.has(m.id);
    const reacts = live && m.type !== 'system' ? h('div', { class: 'menu-reacts' }, ...REACTS.map((x) => h('button', { class: 'react-opt', 'data-emoji': x, onclick: () => { document.querySelector('.ctx-menu')?.remove(); document.querySelector('.sheet-bg')?.remove(); react(m, x); } }, x))) : null;
    popMenu(e.currentTarget || e, [
      live && m.type !== 'call_log' ? ['reply', 'Trả lời', () => setReply(m)] : null,
      live && !['call_log', 'poll'].includes(m.type) ? ['forward', 'Chuyển tiếp', () => openForward(m)] : null,
      live && m.type === 'poll' && mine && !m.meta?.closed ? ['lock', 'Khoá bình chọn', () => api.closePoll(m.id).then(() => toast('Đã khoá bình chọn')).catch((er) => toast(viError(er)))] : null,
      live && ['text', 'note'].includes(m.type) ? ['copy', 'Sao chép', async () => toast((await copyText(m.body || '')) ? 'Đã sao chép' : 'Không sao chép được')] : null,
      live && m.type === 'image' && !m.attachment_expired_at ? ['copy', 'Sao chép ảnh (tải về)', () => download(m.attachment)] : null,
      live && !['call_log'].includes(m.type) ? ['pin', m.pinned_at ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn', () => api.pinMessage(m.id, !m.pinned_at).then(() => { toast(m.pinned_at ? 'Đã bỏ ghim' : 'Đã ghim tin nhắn'); loadPinned(m.conversation_id); }).catch((er) => toast(viError(er)))] : null,
      live ? [starred ? 'starFill' : 'star', starred ? 'Bỏ đánh dấu tin nhắn' : 'Đánh dấu tin quan trọng', () => starMsg(m, !starred)] : null,
      ['info', 'Xem chi tiết tin nhắn', () => messageDetails(m)],
      '-',
      mine && live && ['text', 'image', 'file', 'voice', 'sticker', 'poll', 'reminder', 'note'].includes(m.type) ? ['undo', 'Thu hồi', async () => { try { await api.recall(m.id); } catch (er) { toast(viError(er)); } }, 'danger'] : null,
      ['trash', 'Xoá chỉ ở phía tôi', () => hideMsg(m), 'danger'],
    ], { header: reacts, cls: 'msg-menu' });
  }
  async function starMsg(m, on) {
    const set = S.starred.get(m.conversation_id) || new Set(); S.starred.set(m.conversation_id, set);
    on ? set.add(m.id) : set.delete(m.id); renderMessages();
    try { await api.starMessage(m, on); toast(on ? 'Đã đánh dấu tin quan trọng' : 'Đã bỏ đánh dấu'); } catch (e) { toast(viError(e)); }
  }
  async function hideMsg(m) {
    const list = S.msgs.get(m.conversation_id) || [];
    const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list.splice(i, 1);
    renderMessages();
    const c = convById(m.conversation_id);
    if (c?.last_message?.id === m.id) { const prev = [...list].reverse()[0]; c.last_message = prev ? { ...prev, file_name: prev.attachment?.name, file_mime: prev.attachment?.mime, file_duration: prev.attachment?.duration } : null; renderList(); }
    try { await api.hideMessage(m); toast('Đã xoá tin nhắn ở phía bạn'); } catch (e) { toast(viError(e)); }
  }
  function openForward(m) {
    if (m.attachment_expired_at) return toast('File đã hết hạn, không thể chuyển tiếp');
    const picked = new Set();
    let q = '';
    const box = h('div', { class: 'picker fwd-picker' });
    const draw = () => box.replaceChildren(...S.convs.filter((c) => listed(c) && (!q || fold(convTitle(c)).includes(fold(q)))).map((c) => h('label', { class: 'person clickable' }, h('input', { type: 'checkbox', checked: picked.has(c.id), onchange: (e) => (e.target.checked ? picked.add(c.id) : picked.delete(c.id)) }), convAvatar(c, 36), h('b', {}, convTitle(c)))));
    draw();
    modal('Chia sẻ / Chuyển tiếp', h('div', {},
      h('div', { class: 'search-wrap' }, ic('search'), h('input', { class: 'search', placeholder: 'Tìm trò chuyện', oninput: (e) => { q = e.target.value; draw(); } })),
      h('div', { class: 'fwd-preview' }, h('b', {}, 'Nội dung: '), snippet(m)), box), (close) => [
      h('button', { class: 'btn', onclick: close }, 'Huỷ'),
      h('button', { class: 'btn primary', id: 'fwd-send', onclick: async (e) => {
        if (!picked.size) return toast('Chọn ít nhất 1 trò chuyện');
        e.target.disabled = true; let n = 0;
        for (const id of picked) { try { onMessage(await api.forward(m, id)); n++; } catch (er) { toast('Lỗi chuyển tiếp: ' + viError(er)); } }
        close(); if (n) toast(`Đã chuyển tiếp tới ${n} trò chuyện`);
      } }, 'Chia sẻ')]);
  }
  // trình xem ảnh: chụm 2 ngón / lăn chuột để phóng to, kéo khi đã phóng, chạm đúp phóng/thu, chạm một lần (khi chưa phóng) hoặc nút X để đóng
  function lightbox(src, full) {
    const img = h('img', { src, alt: '', draggable: 'false' });
    // hiện ngay ảnh thu nhỏ, tải bản gốc phía sau rồi thay vào (không chớp)
    if (full) full().then((u) => { const pre = new Image(); pre.onload = () => { if (img.isConnected) img.src = u; }; pre.src = u; }).catch(() => {});
    const x = h('button', { class: 'icon-btn lb-x', 'aria-label': 'Đóng', onclick: (e) => { e.stopPropagation(); lb.remove(); } }, ic('x'));
    const lb = h('div', { class: 'lightbox' }, img, x);
    let sc = 1, tx = 0, ty = 0, d0 = 0, sc0 = 1, tap = 0, moved = false; const pts = new Map();
    const apply = () => { if (sc <= 1.02) { sc = 1; tx = ty = 0; } img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${sc})`; lb.classList.toggle('zoomed', sc > 1); };
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    lb.addEventListener('pointerdown', (e) => { if (e.target === x || x.contains(e.target)) return; lb.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = false; if (pts.size === 2) { d0 = dist(); sc0 = sc; moved = true; } });
    lb.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); sc = Math.min(6, Math.max(1, sc0 * dist() / (d0 || 1))); apply(); }
      else if (sc > 1) { tx += e.clientX - p[0]; ty += e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved = true; apply(); }
      else if (Math.hypot(e.clientX - p[0], e.clientY - p[1]) > 8) moved = true;
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId) || pts.size || moved) return;
      const now = Date.now();
      if (now - tap < 320) { tap = 0; sc = sc > 1 ? 1 : 2.5; apply(); return; }
      tap = now; setTimeout(() => { if (tap === now && sc <= 1) lb.remove(); }, 330);
    };
    lb.addEventListener('pointerup', up); lb.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
    lb.addEventListener('wheel', (e) => { e.preventDefault(); sc = Math.min(6, Math.max(1, sc * (e.deltaY < 0 ? 1.15 : 0.87))); apply(); }, { passive: false });
    document.body.append(lb);
  }

  // ───────────────────────── realtime ─────────────────────────
  function onMessage(m) {
    if (!m) return;
    noteSenderActivity(m);
    const list = S.msgs.get(m.conversation_id);
    if (!m._pending && m.sender_id === S.me.id && list) { const lo = list.find((x) => sameOut(x, m)); if (lo) { settleLocal(lo, m); return; } }
    const fresh = !list?.some((x) => x.id === m.id);
    if (list && fresh) { list.push(m); list.sort((a, b) => a.created_at.localeCompare(b.created_at)); }
    const c = convById(m.conversation_id);
    if (!c) { reloadConvs(); return; }
    if (fresh || !c.last_message || c.last_message.id !== m.id) {
      c.last_message = { ...m, file_name: m.attachment?.name, file_mime: m.attachment?.mime, file_duration: m.attachment?.duration }; c.last_message_at = m.created_at;
      if (c.cleared_at && m.created_at <= c.cleared_at) c.last_message = null;
      sortConvs();
    }
    if (m.type === 'system' && (m.meta?.pin || m.meta?.unpin)) loadPinned(m.conversation_id);
    const incoming = m.sender_id !== S.me.id && m.type !== 'system';
    const tagged = mentionedMe(m);
    const loud = incoming && fresh && S.notif.enabled && (!isMuted(c) || tagged) && (c?.type !== 'group' || S.notif.groups || tagged);
    const hot = tagged || (m.meta?.priority === 'urgent' && !m.recalled_at) || (m.type === 'call_log' && ['missed', 'cancelled'].includes(m.meta?.status));
    const ding = () => { if (S.notif.sound) playSound(hot ? 'urgent' : 'normal'); };
    const toDesktop = () => sendNewMessage({ urgent: hot, conv: c.id, title: S.notif.preview ? (hot ? 'Gấp: ' : '') + convTitle(c) : 'PiChat', body: S.notif.preview ? `${nameOf(m.sender_id)}: ${snippet(m) || preview(c)}` : 'Bạn có tin nhắn mới' });
    if (S.active === m.conversation_id) {
      if (fresh) { if (!appendMessage(m, c, m.sender_id === S.me.id)) renderMessages(m.sender_id === S.me.id); } else if (T.rendN !== (S.msgs.get(c.id) || []).length) renderMessages(m.sender_id === S.me.id);
      if (fresh && m.effect) { if (m.sender_id === S.me.id || document.visibilityState === 'visible') playFx(m); else fxPending.set(m.id, m); }
      if (incoming && fresh) { clearTyping(m.conversation_id, m.sender_id); if (document.visibilityState === 'visible') markSeen(); else { api.mark(m.conversation_id, false).catch(() => {}); if (loud) { ding(); toDesktop(); } } }
    } else if (incoming && fresh) {
      c.unread = (c.unread || 0) + 1;
      if (tagged) c.mention_unread = (c.mention_unread || 0) + 1;
      if (m.meta?.priority === 'urgent' && !m.recalled_at) c.urgent_unread = (c.urgent_unread || 0) + 1;
      if (m.type === 'call_log' && ['missed', 'cancelled'].includes(m.meta?.status)) c.missed_calls = (c.missed_calls || 0) + 1;
      api.mark(m.conversation_id, false).catch(() => {});
      clearTyping(m.conversation_id, m.sender_id);
      if (loud && !c.hidden) {
        ding(); toDesktop();
        const txt = S.notif.preview ? `${tagged ? '[Nhắc đến bạn] ' : ''}${c.type === 'group' ? convTitle(c) + ' · ' : ''}${nameOf(m.sender_id)}: ${snippet(m) || preview(c)}` : 'Bạn có tin nhắn mới';
        toast(txt, { onClick: () => openConv(c.id), icon: avatar(S.profiles.get(m.sender_id) || { display_name: '?' }, 28), cls: 'msg-toast' });
        if (!isDesktop() && document.hidden && !S.pushOn && 'Notification' in window && Notification.permission === 'granted') { try { const hot = tagged || m.meta?.priority === 'urgent'; const t0 = S.notif.preview ? convTitle(c) : 'PiChat'; new Notification(hot ? '🔴 Gấp: ' + t0 : t0, { body: S.notif.preview ? `${nameOf(m.sender_id)}: ${snippet(m)}` : 'Bạn có tin nhắn mới', tag: 'c-' + c.id, silent: !S.notif.sound, icon: `icons/icon-192-${hot ? 'red' : 'yellow'}.png`, badge: 'icons/badge-mono.png', requireInteraction: hot }); } catch {} }
      }
    }
    queueChrome(); saveMsgCache();
  }
  function onMessageUpdate(m) {
    const list = S.msgs.get(m.conversation_id);
    let pinChanged = false;
    if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) { pinChanged = (list[i].pinned_at || null) !== (m.pinned_at || null); list[i] = m; } }
    const c = convById(m.conversation_id); if (c?.last_message?.id === m.id) c.last_message = { ...m, file_name: m.attachment?.name, file_mime: m.attachment?.mime, file_duration: m.attachment?.duration };
    if (m.recalled_at) S.reactions.get(m.conversation_id)?.delete(m.id);
    if (pinChanged || m.recalled_at) loadPinned(m.conversation_id);
    if (S.active === m.conversation_id) renderMessages(); renderList();
  }
  function onReaction(r) {
    if (r.user_id === S.me.id && S.reactions.get(r.conversation_id)?.get(r.message_id)?.get(S.me.id) === r.emoji) return;
    if (!S.reactions.has(r.conversation_id)) S.reactions.set(r.conversation_id, new Map());
    const map = S.reactions.get(r.conversation_id); if (!map.has(r.message_id)) map.set(r.message_id, new Map());
    if (r.emoji) map.get(r.message_id).set(r.user_id, r.emoji); else map.get(r.message_id).delete(r.user_id);
    if (S.active === r.conversation_id) renderMessages();
  }
  function onReads(r) {
    if (!r) return;
    const list = S.reads.get(r.conversation_id); if (!list) return;
    const i = list.findIndex((x) => x.user_id === r.user_id); if (i >= 0) list[i] = r; else list.push(r);
    if (S.active === r.conversation_id) renderMessages();
  }
  function clearTyping(conv, uid) { const m = S.typing.get(conv); if (m?.has(uid)) { clearTimeout(m.get(uid)); m.delete(uid); renderTyping(); } }
  function onTyping({ conv, uid }) {
    if (uid === S.me.id) return;
    if (!S.typing.has(conv)) S.typing.set(conv, new Map());
    const m = S.typing.get(conv); clearTimeout(m.get(uid));
    m.set(uid, setTimeout(() => { m.delete(uid); renderTyping(); }, 4000));
    renderTyping();
  }
  function renderTyping() {
    if (T.typing && S.active) { const who = [...(S.typing.get(S.active)?.keys() || [])]; T.typing.replaceChildren(...(who.length ? [h('span', { class: 'dots' }, h('i'), h('i'), h('i')), `${who.map(nameOf).join(', ')} đang soạn tin…`] : [])); }
    if (S.tab === 'chats' && !S.filter) renderChats();
  }

  unsub.push(api.on('message', onMessage), api.on('message:update', onMessageUpdate), api.on('reads', onReads), api.on('typing', onTyping), api.on('reaction', onReaction), api.on('pollvote', onPollVote),
    api.on('call', (row) => { calls.onCallRow(row); }),
    api.on('contacts', () => loadContacts()),
    api.on('conversations', reloadConvsSoon),
    api.on('profiles', (p) => { cacheProfiles([p]); reloadConvsSoon(); }),
    api.on('presence', (set) => { S.online = set; if (!S.filter) renderList(); if (S.active) renderThreadHead(); }));

  // ── cuộc gọi: bắt kịp cuộc gọi đang đổ chuông + mở từ thông báo ──
  const CALL_WINDOW = 40000;
  async function checkRinging() { try { (await api.ringingCalls(CALL_WINDOW)).forEach((r) => calls.onCallRow(r)); } catch { /* bỏ qua */ } }
  async function openFromCall(id, action = 'open') {
    closeCallNotice(id);
    if (action === 'decline') {
      if (calls.active) calls.decline?.();
      await api.updateCall(id, { status: 'declined', ended_at: new Date().toISOString() }).catch(() => {});
      toast('Đã từ chối cuộc gọi', { icon: '📞' });
      return;
    }
    let row; try { row = await api.getCall(id); } catch { /* bỏ qua */ }
    if (!row) return toast('Không tìm thấy cuộc gọi này');
    const mine = row.callee_id === S.me?.id;
    if (row.conversation_id && location.hash !== '#/c/' + row.conversation_id) location.hash = '#/c/' + row.conversation_id;
    if (mine && row.status === 'ringing' && Date.now() - new Date(row.created_at) < CALL_WINDOW) {
      await calls.onCallRow(row);
      if (action === 'accept') setTimeout(() => calls.accept?.(), 150);
      return;
    }
    const peer = await profileOf(mine ? row.caller_id : row.callee_id).catch(() => null);
    const name = peer?.display_name || 'ai đó';
    if (mine && ['ringing', 'missed', 'cancelled'].includes(row.status)) toast(`Cuộc gọi nhỡ từ ${name}`, { icon: '📞' });
    else toast('Cuộc gọi đã kết thúc', { icon: '📞' });
  }
  // thiết bị chưa đăng ký đẩy / bị chặn → nhắc bật (cần chạm của người dùng vì iOS không cho tự xin quyền)
  async function pushHint() {
    if (isDesktop() || document.getElementById('push-hint')) return;
    const st = await pushState();
    if (st === 'on' || st === 'unsupported' || st === 'native-no-firebase') return;
    if (Date.now() - (Number(localStorage.getItem('pichat-push-hint')) || 0) < 3 * 864e5) return;
    const close = () => { localStorage.setItem('pichat-push-hint', String(Date.now())); bar.remove(); };
    const msg = st === 'ios-install' ? '📱 Để nhận cuộc gọi và tin nhắn khi đóng app: bấm Chia sẻ trong Safari → "Thêm vào MH chính", rồi mở PiChat từ màn hình chính.'
      : st === 'denied' ? '🚫 Thông báo của PiChat đang bị chặn. ' + (isIOS() ? 'Mở Cài đặt › Thông báo › PiChat → bật Cho phép thông báo, rồi mở lại PiChat.' : 'Bật lại trong cài đặt trang web → Thông báo.')
      : '🔔 Bật thông báo để nhận cuộc gọi, cuộc gọi nhỡ và tin nhắn khi đóng app.';
    const bar = h('div', { class: 'push-hint', id: 'push-hint', role: 'alert' }, h('span', {}, msg),
      st === 'off' ? h('button', { class: 'btn sm primary', id: 'push-hint-on', onclick: async (e) => { e.target.disabled = true; try { await enablePush(api); S.pushOn = true; toast('Đã bật thông báo trên thiết bị này'); bar.remove(); } catch (er) { toast(er.message || viError(er)); e.target.disabled = false; } } }, 'Bật ngay') : null,
      h('button', { class: 'btn sm', id: 'push-hint-later', onclick: close }, 'Để sau'));
    document.body.append(bar);
  }
  const onSwMsg = (e) => {
    const d = e.data || {};
    if (d.type === 'open' && d.url) { const u = new URL(d.url); if (u.hash && u.hash !== location.hash) location.hash = u.hash; if (d.callId) openFromCall(d.callId); }
  };
  navigator.serviceWorker?.addEventListener('message', onSwMsg);
  function route() {
    const m = /^#\/c\/([\w-]+)/.exec(location.hash);
    if (location.hash === '#/ai') { if (S.ai) showAi(); else api.aiStatus().then((st) => { S.ai = st; syncAi(); showAi(); }); } else if (m) showConv(m[1]); else if (S.active || document.body.classList.contains('in-thread')) closeConv();
  }
  addEventListener('hashchange', route);
  // bàn phím ảo mở/đóng làm đổi chiều cao: nếu đang xem cuối cuộc trò chuyện thì giữ nguyên ở cuối
  addEventListener('pichat:viewport', (e) => { if (!T.list?.isConnected) return; const { h: nh, prev } = e.detail || {}; const gap = T.list.scrollHeight - T.list.scrollTop - T.list.clientHeight; if (gap <= Math.max(0, (prev || 0) - (nh || 0)) + 120) { scrollBottom(); requestAnimationFrame(scrollBottom); } });
  // ── đồng bộ lại khi quay lại app / có mạng lại / realtime nối lại ──
  // Realtime không phát lại tin đã lỡ trong lúc mất kết nối → phải tự tải bù theo created_at.
  let syncing = null, syncAgain = false, lastSync = 0;
  async function catchUpConv(id) {
    const list = S.msgs.get(id);
    if (!list) return;
    const real = list.filter((m) => !m._pending);
    const since = real.length ? real.reduce((a, m) => (m.created_at > a ? m.created_at : a), real[0].created_at) : null;
    const [newer, latest] = await Promise.all([since ? api.messagesSince(id, since) : api.listMessages(id), api.listMessages(id)]);
    const cur = S.msgs.get(id); if (!cur) return;
    const byId = new Map(cur.map((m) => [m.id, m]));
    let added = 0, changed = false;
    for (const m of latest) { const old = byId.get(m.id); if (old && (old.recalled_at !== m.recalled_at || old.pinned_at !== m.pinned_at || old.body !== m.body || old.attachment_expired_at !== m.attachment_expired_at)) { Object.assign(old, m); changed = true; } }
    for (const m of newer) {
      if (byId.has(m.id)) continue;
      if (m.sender_id === S.me.id) { const lo = cur.find((x) => sameOut(x, m)); if (lo) { settleLocal(lo, m); continue; } }
      cur.push(m); byId.set(m.id, m); added++;
      const c = convById(id);
      if (c && (!c.last_message || m.created_at >= (c.last_message_at || ''))) { c.last_message = { ...m, file_name: m.attachment?.name, file_mime: m.attachment?.mime, file_duration: m.attachment?.duration }; c.last_message_at = m.created_at; }
    }
    if (added || changed) {
      cur.sort((a, b) => a.created_at.localeCompare(b.created_at));
      if (S.active === id) renderMessages(true);
      sortConvs(); queueChrome(); saveMsgCache();
    }
    return added;
  }
  function resync(reason) {
    if (syncing) { syncAgain = true; return syncing; }
    syncing = (async () => {
      try {
        if (navigator.onLine === false) return;
        // tải bù tin ngay, không chờ nối lại realtime xong
        const jobs = [Promise.resolve(api.ensureRealtime?.()).catch(() => {}), loadConvs().catch(() => {}), checkRinging()];
        const ids = new Set([S.active, ...(S.cachedMsgs || [])].filter((id) => id && S.msgs.has(id)));
        for (const id of ids) jobs.push(catchUpConv(id).catch(() => {}));
        await Promise.all(jobs);
        S.cachedMsgs?.clear();
        lastSync = Date.now();
      } finally { syncing = null; if (syncAgain) { syncAgain = false; setTimeout(() => resync('again'), 300); } }
    })();
    return syncing;
  }
  const onResume = () => { if (document.visibilityState === 'visible') resync('resume'); };
  window.addEventListener('focus', onResume);
  window.addEventListener('pageshow', onResume);
  window.addEventListener('online', () => resync('online'));
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'push') resync('push'); });
  api.on('resync', () => resync('rejoined'));
  // dự phòng: khi đang mở mà realtime không khoẻ thì cứ 5 giây tải bù một lần; khoẻ thì vẫn đối chiếu mỗi 30 giây
  const syncTimer = setInterval(() => {
    if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
    const healthy = api.realtimeHealthy ? api.realtimeHealthy() : true;
    if (!healthy || Date.now() - lastSync > 30000) resync(healthy ? 'periodic' : 'fallback');
  }, 5000);

  const onVis = () => { if (document.visibilityState === 'visible') { markSeen(); resync('visible'); checkRinging(); if (fxPending.size) { const l = [...fxPending.values()]; fxPending.clear(); l.slice(0, -1).forEach((x) => markPlayed(x.id)); playFx(l.at(-1)); } } };
  document.addEventListener('visibilitychange', onVis);
  const onDocClick = (e) => { if (T.panel && !T.panel.hidden && !e.target.closest('.sticker-panel, .tool-sticker, .emoji-btn, .panel-btn')) T.panel.hidden = true; };
  document.addEventListener('pointerdown', onDocClick);
  const remTimer = setInterval(checkReminders, 15000); setTimeout(checkReminders, 3000);
  const clock = setInterval(() => { if (S.tab === 'chats' && !S.filter && !document.querySelector('.ctx-menu')) renderChats(); if (S.active) renderThreadHead(); }, 30000);

  (async () => {
    const boot = readBoot();
    const convP = api.listConversations(); convP.catch(() => {}); // tải danh sách song song với hồ sơ (bớt 1 vòng chờ mạng)
    const mc = readMsgCache();
    if (mc) for (const [id, l] of Object.entries(mc)) if (Array.isArray(l) && l.length && !S.msgs.has(id)) { S.msgs.set(id, l); S.cachedMsgs = (S.cachedMsgs || new Set()).add(id); }
    if (boot) {
      // mở nhanh: vẽ ngay danh sách hội thoại đã lưu lần trước, rồi tải mới ngầm bên dưới
      S.me = boot.me; cacheProfiles([S.me]); S.convs = boot.convs; S.convs.forEach((c) => cacheProfiles(c.members || []));
      renderEmptyThread(); renderList(); renderBadges(); document.body.classList.add('ready');
      api.me().then((m) => { if (m) { S.me = m; cacheProfiles([m]); } }).catch(() => {});
    } else { S.me = await api.me(); cacheProfiles([S.me]); renderEmptyThread(); }
    initDesktop({ openConv: (id) => openConv(id), setMute: (until) => setMuteUntil(until) });
    initNativeAndroid({
      openConv: (id) => openConv(id),
      onCallAction: ({ callId, conv, action }) => {
        if (conv && location.hash !== '#/c/' + conv) location.hash = '#/c/' + conv;
        if (callId) openFromCall(callId, action || 'open');
      },
      onUpdateAvailable: (ver) => toast(`PiChat đã có bản mới v${ver} — vào Cài đặt để tải APK`, { onClick: () => open(ANDROID_APK_URL, '_blank') }),
    });
    setIncomingRing(() => { if (!S.notif.sound || soundMuted()) return 'off'; const id = getSoundPrefs().call; if (id === 'pichat') return null; if (id === 'off') return 'off'; playSound('call', { loop: true, force: true }); return { stop: stopSound }; });
    api.aiStatus().then((st) => { S.ai = st; syncAi(); if (location.hash === '#/ai') showAi(); }).catch(() => {});
    await Promise.all([loadConvs(convP), loadContacts(), loadNotify()]);
    refreshPush(api).then((on) => { S.pushOn = on; }).finally(() => setTimeout(pushHint, 2500));
    S.convs.filter((c) => c.unread > 0).forEach((c) => api.mark(c.id, false).catch(() => {}));
    route();
    const qp = new URLSearchParams(location.search), cid = qp.get('call');
    if (cid) { qp.delete('call'); history.replaceState(null, '', location.pathname + (qp.toString() ? '?' + qp : '') + location.hash); openFromCall(cid); } else checkRinging();
    processInvite();
    document.body.classList.add('ready');
  })().catch((e) => toast('Lỗi tải dữ liệu: ' + e.message));

  return { destroy() { unsub.forEach((f) => f()); clearInterval(clock); clearInterval(remTimer); clearInterval(syncTimer); removeEventListener('hashchange', route); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('pointerdown', onDocClick); S.typingCh?.close(); calls.hangup(); document.body.classList.remove('in-thread', 'ready'); } };
}

// ───────────────────────── ảnh ─────────────────────────
export async function compressImage(file, max = 1920) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900 * 1024) return file;
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
  } catch { return file; }
}
async function imageSize(file) { try { const b = await createImageBitmap(file); return { width: b.width, height: b.height }; } catch { return {}; } }
