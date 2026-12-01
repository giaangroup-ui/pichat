import { $, h, esc, avatar, groupAvatar, hhmm, dayLabel, dayKey, shortTime, lastSeenText, fmtDur, fmtSize, toast, linkify } from './util.js';
import { ic, I } from './icons.js';
import { beep } from './sound.js';
import { createCallManager } from './call.js';
import { passwordField } from './pwfield.js';
import { viError, fmtPhone, normalizeVnPhone } from './util.js';
import { pendingInvite, clearInvite, inviteLink, inviteText, qrSvg, copyText } from './invite.js';

const EMOJIS = '😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😅 😢 😭 😡 😱 🥰 😴 🤗 🙏 👍 👎 👏 💪 🙌 👌 ✌️ 🤝 ❤️ 💔 🔥 ⭐ 🎉 🎂 🌹 ☕ 🍜 🏠 🏗️ 📐 📎 ✅ ❌ ⏰ 📞'.split(' ');

export function startApp(api, root) {
  const S = { me: null, convs: [], contacts: [], online: new Set(), active: null, msgs: new Map(), reads: new Map(), tab: 'chats', reply: null, typing: new Map(), profiles: new Map(), filter: '', typingCh: null };
  const calls = createCallManager(api, { profileOf, onLog: (conv, meta) => api.sendMessage(conv, { type: 'call_log', meta }).then(onMessage).catch(() => {}) });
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
  const convTitle = (c) => (c.type === 'group' ? c.title || 'Nhóm' : others(c)[0]?.display_name || 'Người dùng');
  const convAvatar = (c, size) => (c.type === 'group' ? groupAvatar(c.members, size) : avatar(others(c)[0], size, S.online.has(others(c)[0]?.id)));
  const nameOf = (id) => (id === S.me.id ? 'Bạn' : S.profiles.get(id)?.display_name || 'Thành viên');

  let convTimer;
  async function loadConvs() {
    S.convs = await api.listConversations();
    S.convs.forEach((c) => cacheProfiles(c.members));
    const unread = S.convs.reduce((n, c) => n + (c.active ? 0 : c.unread), 0);
    document.title = unread ? `(${unread}) PiChat` : 'PiChat';
    renderList(); renderBadges();
    if (S.active) renderThreadHead();
  }
  const reloadConvs = () => { clearTimeout(convTimer); convTimer = setTimeout(loadConvs, 120); };
  async function loadContacts() { S.contacts = await api.listContacts(); cacheProfiles(S.contacts.map((c) => c.profile)); renderBadges(); if (S.tab === 'contacts') renderList(); }

  // ───────────────────────── khung ─────────────────────────
  const tabs = [['chats', 'chat', 'Tin nhắn'], ['contacts', 'contacts', 'Danh bạ'], ['me', 'user', 'Cá nhân']];
  const tabBtn = (id, icon, label) => h('button', { class: 'tab', 'data-tab': id, 'aria-label': label, onclick: () => { S.tab = id; if (S.active && innerWidth < 900) location.hash = ''; renderList(); renderTabs(); } }, ic(icon), h('span', { class: 'tab-lbl' }, label), h('b', { class: 'tab-badge', hidden: true }));
  const shell = h('div', { class: 'shell' },
    h('nav', { class: 'rail' }, h('img', { class: 'rail-logo', src: 'icons/icon-192.png', alt: 'PiChat' }), h('div', { class: 'rail-ava', id: 'rail-ava' }), ...tabs.map((t) => tabBtn(...t))),
    h('section', { class: 'pane-list', id: 'list' }),
    h('section', { class: 'pane-thread', id: 'thread' }),
    h('nav', { class: 'bottom-tabs' }, ...tabs.map((t) => tabBtn(...t))));
  root.replaceChildren(shell);
  const listEl = $('#list', shell), threadEl = $('#thread', shell);

  function renderTabs() { shell.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab)); }
  function renderBadges() {
    const unread = S.convs.reduce((n, c) => n + (c.id === S.active ? 0 : c.unread), 0);
    const req = S.contacts.filter((c) => c.incoming && c.status === 'pending').length;
    shell.querySelectorAll('.tab').forEach((b) => {
      const n = b.dataset.tab === 'chats' ? unread : b.dataset.tab === 'contacts' ? req : 0;
      const bd = b.querySelector('.tab-badge'); bd.hidden = !n; bd.textContent = n > 99 ? '99+' : n;
    });
    $('#rail-ava', shell).replaceChildren(avatar(S.me, 40));
  }

  // ───────────────────────── danh sách ─────────────────────────
  function listHeader(title, ...actions) { return h('header', { class: 'list-head' }, h('h1', {}, h('img', { class: 'brand-mini', src: 'icons/icon-192.png', alt: '' }), title), h('div', { class: 'head-actions' }, ...actions)); }
  const iconBtn = (name, label, on, cls = '') => h('button', { class: 'icon-btn ' + cls, 'aria-label': label, title: label, onclick: on }, ic(name));

  function renderList() {
    renderTabs();
    if (S.tab === 'chats') return renderChats();
    if (S.tab === 'contacts') return renderContacts();
    return renderMe();
  }
  function preview(c) {
    const m = c.last_message; if (!m) return 'Bắt đầu trò chuyện';
    const who = m.sender_id === S.me.id ? 'Bạn: ' : c.type === 'group' && m.type !== 'system' ? `${nameOf(m.sender_id)}: ` : '';
    if (m.recalled_at) return who + 'Tin nhắn đã được thu hồi';
    if (m.type === 'image') return who + '[Hình ảnh]';
    if (m.type === 'file') return who + `[Tệp] ${m.file_name || ''}`;
    if (m.type === 'voice') return who + '[Tin nhắn thoại]';
    if (m.type === 'system') return `${nameOf(m.sender_id)} ${m.body}`;
    if (m.type === 'call_log') { const k = m.meta?.kind === 'video' ? 'video' : 'thoại'; return m.meta?.status === 'ended' ? `Cuộc gọi ${k} · ${fmtDur(m.meta.duration)}` : m.sender_id === S.me.id ? `Cuộc gọi ${k} đi` : `Cuộc gọi ${k} nhỡ`; }
    return who + (m.body || '');
  }
  function renderChats() {
    const q = S.filter.trim().toLowerCase();
    const items = S.convs.filter((c) => !q || convTitle(c).toLowerCase().includes(q));
    const search = h('input', { class: 'search', type: 'search', placeholder: 'Tìm kiếm', value: S.filter, 'aria-label': 'Tìm hội thoại', oninput: (e) => { S.filter = e.target.value; const pos = e.target.selectionStart; renderChats(); const i = $('.search', listEl); i.focus(); i.setSelectionRange(pos, pos); } });
    listEl.replaceChildren(
      listHeader('Tin nhắn', iconBtn('userPlus', 'Thêm bạn', () => { S.tab = 'contacts'; renderList(); setTimeout(() => $('#find-input')?.focus(), 50); }), iconBtn('users', 'Tạo nhóm', openCreateGroup)),
      h('div', { class: 'search-wrap' }, ic('search'), search),
      h('div', { class: 'conv-list', role: 'list' }, items.length ? items.map((c) => {
        const unread = c.id === S.active ? 0 : c.unread;
        const typing = [...(S.typing.get(c.id)?.keys() || [])];
        return h('button', { class: 'conv-item' + (c.id === S.active ? ' on' : '') + (unread ? ' unread' : ''), role: 'listitem', 'data-conv': c.id, onclick: () => openConv(c.id) },
          convAvatar(c, 52),
          h('div', { class: 'conv-main' },
            h('div', { class: 'conv-top' }, h('span', { class: 'conv-name' }, convTitle(c)), h('span', { class: 'conv-time' }, c.last_message ? shortTime(c.last_message.created_at) : '')),
            h('div', { class: 'conv-bottom' }, h('span', { class: 'conv-prev' + (typing.length ? ' typing' : '') }, typing.length ? 'Đang soạn tin…' : preview(c)), unread ? h('b', { class: 'badge' }, unread > 99 ? '99+' : unread) : null)));
      }) : h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, ic('chat')), h('p', {}, q ? 'Không tìm thấy hội thoại' : 'Chưa có hội thoại nào'), h('button', { class: 'btn primary', onclick: () => { S.tab = 'contacts'; renderList(); } }, 'Tìm bạn bè'))));
  }

  function renderContacts() {
    const friends = S.contacts.filter((c) => c.status === 'accepted').sort((a, b) => a.profile.display_name.localeCompare(b.profile.display_name, 'vi'));
    const incoming = S.contacts.filter((c) => c.status === 'pending' && c.incoming);
    const outgoing = S.contacts.filter((c) => c.status === 'pending' && !c.incoming);
    const results = h('div', { class: 'find-results', id: 'find-results' });
    const input = h('input', { id: 'find-input', class: 'search', type: 'search', placeholder: 'Gmail, số điện thoại hoặc @tên', 'aria-label': 'Tìm bạn', enterkeyhint: 'search', onkeydown: (e) => e.key === 'Enter' && find() });
    async function find() {
      const q = input.value.trim(); if (q.length < 3) return toast('Nhập ít nhất 3 ký tự');
      results.replaceChildren(h('div', { class: 'muted pad' }, 'Đang tìm…'));
      try {
        const rows = await api.findUsers(q);
        results.replaceChildren(...(rows.length ? rows.map((p) => {
          const rel = S.contacts.find((c) => c.profile?.id === p.id);
          const action = rel?.status === 'accepted' ? h('button', { class: 'btn sm', onclick: () => chatWith(p.id) }, 'Nhắn tin')
            : rel?.status === 'pending' ? (rel.incoming ? h('button', { class: 'btn sm primary', onclick: () => respond(rel.id, true) }, 'Đồng ý') : h('span', { class: 'muted sm' }, 'Đã gửi lời mời'))
            : h('button', { class: 'btn sm primary', onclick: async (e) => { e.target.disabled = true; try { await api.requestContact(p.id); toast('Đã gửi lời mời kết bạn'); loadContacts(); } catch (er) { toast(er.message); e.target.disabled = false; } } }, 'Kết bạn');
          return h('div', { class: 'person' }, avatar(p, 44), h('div', { class: 'person-main' }, h('b', {}, p.display_name), h('span', { class: 'muted' }, '@' + p.username)), h('div', { class: 'person-act' }, iconBtn('chat', 'Nhắn tin', () => chatWith(p.id)), action));
        }) : [h('div', { class: 'muted pad' }, 'Không tìm thấy người dùng. Hãy nhập đúng Gmail, số điện thoại hoặc @tên người dùng.')]));
      } catch (e) { results.replaceChildren(h('div', { class: 'muted pad' }, e.message)); }
    }
    const section = (title, ...kids) => h('div', { class: 'section' }, h('h2', {}, title), ...kids);
    listEl.replaceChildren(
      listHeader('Danh bạ', h('button', { class: 'btn sm primary', id: 'invite-btn', onclick: openInvite }, 'Mời bạn'), iconBtn('users', 'Tạo nhóm', openCreateGroup)),
      h('div', { class: 'search-wrap' }, ic('search'), input, h('button', { class: 'btn sm primary find-btn', onclick: find }, 'Tìm')),
      results,
      h('div', { class: 'scroll' },
        incoming.length ? section(`Lời mời kết bạn (${incoming.length})`, ...incoming.map((c) => h('div', { class: 'person' }, avatar(c.profile, 44), h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, 'Muốn kết bạn với bạn')), h('div', { class: 'person-act' }, h('button', { class: 'btn sm', onclick: () => respond(c.id, false) }, 'Từ chối'), h('button', { class: 'btn sm primary', onclick: () => respond(c.id, true) }, 'Đồng ý'))))) : null,
        outgoing.length ? section('Đã gửi lời mời', ...outgoing.map((c) => h('div', { class: 'person' }, avatar(c.profile, 40), h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, '@' + c.profile.username)), h('span', { class: 'muted sm' }, 'Đang chờ')))) : null,
        section(`Bạn bè (${friends.length})`, ...(friends.length ? friends.map((c) => h('div', { class: 'person clickable', onclick: (e) => { if (!e.target.closest('.icon-btn')) chatWith(c.profile.id); } },
          avatar(c.profile, 44, S.online.has(c.profile.id)),
          h('div', { class: 'person-main' }, h('b', {}, c.profile.display_name), h('span', { class: 'muted' }, S.online.has(c.profile.id) ? 'Đang hoạt động' : lastSeenText(c.profile.last_seen)), c.phone ? h('a', { class: 'muted sm friend-phone', href: 'tel:' + c.phone, onclick: (e) => e.stopPropagation() }, fmtPhone(c.phone)) : null),
          h('div', { class: 'person-act' }, iconBtn('phone', 'Gọi thoại', () => callUser(c.profile, 'voice')), iconBtn('video', 'Gọi video', () => callUser(c.profile, 'video'))))) : [h('p', { class: 'muted pad' }, 'Tìm bạn bè bằng Gmail, số điện thoại hoặc @tên người dùng ở ô phía trên.')]))));
  }
  async function respond(id, accept) { try { await api.respondContact(id, accept); toast(accept ? 'Đã trở thành bạn bè' : 'Đã từ chối lời mời'); loadContacts(); } catch (e) { toast(e.message); } }
  async function chatWith(uid) { try { const id = await api.getOrCreateDirect(uid); await loadConvs(); S.tab = 'chats'; renderList(); openConv(id); } catch (e) { toast(e.message); } }
  async function callUser(p, kind) { try { const id = await api.getOrCreateDirect(p.id); calls.start(id, p, kind); } catch (e) { toast(e.message); } }

  function renderMe() {
    const me = S.me;
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { const small = await compressImage(f, 512); const url = await api.uploadAvatar(small); S.me = await api.updateProfile({ avatar_url: url }); toast('Đã cập nhật ảnh đại diện'); renderMe(); renderBadges(); } catch (er) { toast(er.message); } } });
    const name = h('input', { class: 'input', value: me.display_name, maxlength: 60, 'aria-label': 'Tên hiển thị' });
    listEl.replaceChildren(
      listHeader('Cá nhân'),
      h('div', { class: 'scroll' },
        h('div', { class: 'me-card' },
          h('button', { class: 'me-ava', 'aria-label': 'Đổi ảnh đại diện', onclick: () => file.click() }, avatar(me, 96), h('span', { class: 'me-cam' }, ic('camera'))), file,
          h('h2', {}, me.display_name), h('div', { class: 'muted' }, '@' + me.username), h('div', { class: 'muted sm', id: 'me-login' }, [api.email, fmtPhone(api.phone)].filter(Boolean).join(' · '))),
        h('div', { class: 'card' }, h('label', { class: 'lbl' }, 'Tên hiển thị'), h('div', { class: 'row' }, name, h('button', { class: 'btn primary', onclick: async () => { const v = name.value.trim(); if (!v) return; try { S.me = await api.updateProfile({ display_name: v }); toast('Đã lưu'); renderMe(); } catch (e) { toast(e.message); } } }, 'Lưu')),
          h('p', { class: 'muted sm' }, 'Bạn bè tìm bạn bằng ', api.email ? 'Gmail, ' : '', api.phone ? 'số điện thoại, ' : '', 'hoặc @', me.username, '. Số điện thoại chỉ bạn bè đã kết bạn mới thấy.')),
        h('div', { class: 'card menu' },
          h('button', { class: 'menu-item', id: 'install-btn', hidden: !window.__pichatInstall, onclick: () => window.__pichatInstall?.() }, ic('install'), 'Cài PiChat lên máy'),
          'Notification' in window ? h('button', { class: 'menu-item', onclick: async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Đã bật thông báo' : 'Thông báo chưa được cho phép'); } }, ic('info'), 'Bật thông báo trên thiết bị') : null,
          h('button', { class: 'menu-item', id: 'invite-me', onclick: openInvite }, ic('users'), 'Mời bạn dùng PiChat (link + mã QR)'),
          h('button', { class: 'menu-item', id: 'change-pw', onclick: openChangePassword }, ic('info'), 'Đổi / tạo mật khẩu'),
          h('button', { class: 'menu-item', id: 'set-phone', onclick: openSetPhone }, ic('phone'), api.phone ? 'Đổi số điện thoại đăng nhập' : 'Thêm số điện thoại đăng nhập'),
          h('button', { class: 'menu-item danger', onclick: async () => { await api.signOut(); } }, ic('logout'), 'Đăng xuất')),
        h('p', { class: 'muted sm center' }, `PiChat · phiên bản ${__APP_VERSION__}`)));
  }

  function openChangePassword() {
    const pw = passwordField({ autocomplete: 'new-password', name: 'new-password', placeholder: 'Mật khẩu mới (ít nhất 8 ký tự)' });
    const pw2 = passwordField({ autocomplete: 'new-password', name: 'confirm-password', placeholder: 'Nhập lại mật khẩu mới' });
    const err = h('div', { class: 'login-err', role: 'alert' });
    modal('Đổi / tạo mật khẩu', h('form', { class: 'login-form', onsubmit: (e) => e.preventDefault() }, h('input', { type: 'text', name: 'username', autocomplete: 'username', value: api.email || api.phone, hidden: true, readonly: true }), h('p', { class: 'muted sm' }, 'Dùng mật khẩu này để đăng nhập bằng ', h('b', {}, [api.email, fmtPhone(api.phone)].filter(Boolean).join(' hoặc ')), '.'), pw.el, pw2.el, err), (close) => [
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
      S.tab = 'contacts'; renderList();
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

  // ───────────────────────── nhóm ─────────────────────────
  function modal(title, body, actions) {
    const close = () => m.remove();
    const m = h('div', { class: 'modal-bg', onclick: (e) => e.target === m && close() }, h('div', { class: 'modal', role: 'dialog', 'aria-label': title }, h('header', {}, h('h3', {}, title), iconBtn('x', 'Đóng', () => close())), h('div', { class: 'modal-body' }, body), h('footer', {}, ...actions(close))));
    document.body.append(m); return m;
  }
  function friendPicker(exclude = []) {
    const friends = S.contacts.filter((c) => c.status === 'accepted' && !exclude.includes(c.profile.id)).map((c) => c.profile);
    const picked = new Set();
    const el = h('div', { class: 'picker' }, ...(friends.length ? friends.map((p) => h('label', { class: 'person clickable' }, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? picked.add(p.id) : picked.delete(p.id)) }), avatar(p, 36), h('b', {}, p.display_name))) : [h('p', { class: 'muted' }, 'Chưa có bạn bè để thêm.')]));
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
  function openGroupInfo(c) {
    const pick = friendPicker(c.members.map((m) => m.id));
    modal(c.title, h('div', {},
      h('div', { class: 'lbl' }, `Thành viên (${c.members.length})`),
      ...c.members.map((m) => h('div', { class: 'person' }, avatar(m, 36, S.online.has(m.id)), h('div', { class: 'person-main' }, h('b', {}, m.id === S.me.id ? `${m.display_name} (bạn)` : m.display_name), h('span', { class: 'muted sm' }, { owner: 'Trưởng nhóm', admin: 'Phó nhóm', member: 'Thành viên' }[m.role] || '')))),
      h('div', { class: 'lbl' }, 'Thêm thành viên'), pick.el), (close) => [
      h('button', { class: 'btn danger', onclick: async () => { if (!confirm('Rời khỏi nhóm này?')) return; await api.leaveGroup(c.id); close(); location.hash = ''; loadConvs(); } }, 'Rời nhóm'),
      h('button', { class: 'btn primary', onclick: async () => { if (!pick.picked.size) return close(); try { const n = await api.addMembers(c.id, [...pick.picked]); toast(`Đã thêm ${n} thành viên`); close(); loadConvs(); } catch (e) { toast(e.message); } } }, 'Thêm')]);
  }

  // ───────────────────────── hội thoại ─────────────────────────
  function openConv(id) { if (location.hash !== '#/c/' + id) location.hash = '/c/' + id; else showConv(id); }
  async function showConv(id) {
    const c = convById(id);
    if (!c) { S.active = null; renderEmptyThread(); return; }
    if (S.active !== id) { S.typingCh?.close(); S.typingCh = api.openTyping(id); S.reply = null; }
    S.active = id; document.body.classList.add('in-thread');
    renderThread();
    const [msgs, reads] = await Promise.all([api.listMessages(id), api.reads(id)]);
    if (S.active !== id) return;
    S.msgs.set(id, msgs); S.reads.set(id, reads);
    renderMessages(true);
    markSeen();
    c.unread = 0; renderList(); renderBadges();
  }
  function closeConv() { S.typingCh?.close(); S.typingCh = null; S.active = null; document.body.classList.remove('in-thread'); renderEmptyThread(); renderList(); }
  function markSeen() { if (S.active && document.visibilityState === 'visible') { const c = convById(S.active); if (c) c.unread = 0; api.mark(S.active, true).catch(() => {}); } }

  function renderEmptyThread() {
    threadEl.replaceChildren(h('div', { class: 'thread-empty' }, h('div', { class: 'brand-big' }, h('img', { src: 'icons/icon-192.png', alt: '' })), h('h2', {}, 'Chào mừng đến với PiChat'), h('p', { class: 'muted' }, 'Nhắn tin, gửi ảnh, tệp, ghi âm và gọi video miễn phí với đồng nghiệp.')));
  }

  const T = {}; // phần tử thread
  function renderThread() {
    const c = convById(S.active);
    T.head = h('header', { class: 'thread-head' });
    T.list = h('div', { class: 'msg-list', id: 'msg-list', role: 'log', 'aria-live': 'polite' });
    T.typing = h('div', { class: 'typing-line' });
    T.replyBar = h('div', { class: 'reply-bar', hidden: true });
    T.input = h('textarea', { class: 'composer-input', rows: 1, placeholder: 'Nhập tin nhắn…', 'aria-label': 'Nhập tin nhắn', enterkeyhint: 'send' });
    T.send = h('button', { class: 'icon-btn send-btn', 'aria-label': 'Gửi', title: 'Gửi', onclick: sendText }, ic('send'));
    T.mic = h('button', { class: 'icon-btn mic-btn', 'aria-label': 'Ghi âm', title: 'Ghi âm tin nhắn thoại', onclick: startRecord }, ic('mic'));
    T.img = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'pick-image', onchange: (e) => sendFiles(e.target.files, 'image') });
    T.file = h('input', { type: 'file', hidden: true, id: 'pick-file', multiple: true, onchange: (e) => sendFiles(e.target.files, 'file') });
    T.emoji = h('div', { class: 'emoji-pop', hidden: true }, ...EMOJIS.map((e) => h('button', { class: 'emoji', onclick: () => insertText(e) }, e)));
    T.row = h('div', { class: 'composer-row' },
      iconBtn('smile', 'Biểu tượng cảm xúc', () => (T.emoji.hidden = !T.emoji.hidden)),
      T.input,
      iconBtn('image', 'Gửi ảnh', () => T.img.click()), iconBtn('clip', 'Gửi tệp', () => T.file.click()),
      T.mic, T.send);
    T.rec = h('div', { class: 'rec-bar', hidden: true });
    T.composer = h('footer', { class: 'composer' }, T.replyBar, T.emoji, T.row, T.rec, T.img, T.file);
    T.input.addEventListener('input', () => { autosize(); updateSendBtn(); sendTyping(); });
    T.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth >= 700) { e.preventDefault(); sendText(); } });
    T.input.addEventListener('paste', (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); sendFiles(files, files.every((f) => f.type.startsWith('image/')) ? 'image' : 'file'); } });
    threadEl.ondragover = (e) => e.preventDefault();
    threadEl.ondrop = (e) => { e.preventDefault(); const files = [...e.dataTransfer.files]; if (files.length) sendFiles(files, files.every((f) => f.type.startsWith('image/')) ? 'image' : 'file'); };
    threadEl.replaceChildren(T.head, T.list, T.typing, T.composer);
    renderThreadHead(); updateSendBtn();
    if (innerWidth >= 900) T.input.focus();
  }
  function renderThreadHead() {
    const c = convById(S.active); if (!c || !T.head) return;
    const peer = others(c)[0];
    const sub = c.type === 'group' ? `${c.members.length} thành viên` : S.online.has(peer?.id) ? 'Đang hoạt động' : lastSeenText(S.profiles.get(peer?.id)?.last_seen || peer?.last_seen);
    T.head.replaceChildren(
      iconBtn('back', 'Quay lại', () => (location.hash = ''), 'back-btn'),
      convAvatar(c, 42),
      h('div', { class: 'thread-title' }, h('b', {}, convTitle(c)), h('span', { class: 'muted sm' + (S.online.has(peer?.id) && c.type === 'direct' ? ' green' : '') }, sub)),
      h('div', { class: 'head-actions' },
        c.type === 'direct' ? iconBtn('phone', 'Gọi thoại', () => calls.start(c.id, peer, 'voice'), 'call-voice') : null,
        c.type === 'direct' ? iconBtn('video', 'Gọi video', () => calls.start(c.id, peer, 'video'), 'call-video') : iconBtn('video', 'Gọi nhóm', () => toast('Gọi nhóm sẽ có ở giai đoạn 2')),
        c.type === 'group' ? iconBtn('info', 'Thông tin nhóm', () => openGroupInfo(c)) : null));
  }
  function autosize() { T.input.style.height = 'auto'; T.input.style.height = Math.min(T.input.scrollHeight, 140) + 'px'; }
  function updateSendBtn() { const has = !!T.input.value.trim(); T.send.hidden = !has; T.mic.hidden = has; }
  function insertText(t) { const i = T.input; const s = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, s) + t + i.value.slice(i.selectionEnd ?? s); i.focus(); i.setSelectionRange(s + t.length, s + t.length); updateSendBtn(); }
  let lastTyping = 0;
  function sendTyping() { if (Date.now() - lastTyping > 2500 && T.input.value) { lastTyping = Date.now(); S.typingCh?.typing(); } }

  function setReply(m) {
    S.reply = m;
    if (!m) { T.replyBar.hidden = true; return; }
    T.replyBar.hidden = false;
    T.replyBar.replaceChildren(ic('reply'), h('div', { class: 'reply-txt' }, h('b', {}, 'Trả lời ' + nameOf(m.sender_id)), h('span', {}, snippet(m))), iconBtn('x', 'Huỷ trả lời', () => setReply(null)));
    T.input.focus();
  }
  const snippet = (m) => (m.recalled_at ? 'Tin nhắn đã thu hồi' : m.type === 'image' ? '[Hình ảnh]' : m.type === 'file' ? `[Tệp] ${m.attachment?.name}` : m.type === 'voice' ? '[Tin nhắn thoại]' : (m.body || '').slice(0, 120));

  async function sendText() {
    const text = T.input.value.trim(); if (!text || !S.active) return;
    const conv = S.active, reply_to = S.reply?.id || null;
    T.input.value = ''; autosize(); updateSendBtn(); setReply(null); T.emoji.hidden = true;
    try { onMessage(await api.sendMessage(conv, { type: 'text', body: text, reply_to })); } catch (e) { toast('Gửi thất bại: ' + e.message); T.input.value = text; updateSendBtn(); }
  }
  async function sendFiles(list, kind) {
    const conv = S.active; const files = [...list]; T.img.value = ''; T.file.value = '';
    for (let f of files) {
      if (f.size > 25 * 1048576) { toast(`${f.name}: tối đa 25 MB`); continue; }
      const type = kind === 'image' && f.type.startsWith('image/') ? 'image' : 'file';
      const pending = h('div', { class: 'uploading' }, `Đang gửi ${f.name}…`); T.list.append(pending); scrollBottom();
      try {
        let extra = {};
        if (type === 'image') { f = await compressImage(f, 1920); const d = await imageSize(f); extra = d; }
        onMessage(await api.sendMessage(conv, { type, file: f, extra, reply_to: S.reply?.id || null }));
        setReply(null);
      } catch (e) { toast('Gửi tệp thất bại: ' + e.message); }
      pending.remove();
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

  function renderMessages(forceBottom = false) {
    const c = convById(S.active); if (!c || !T.list) return;
    const keep = forceBottom || nearBottom();
    const msgs = S.msgs.get(c.id) || [];
    const byId = new Map(msgs.map((m) => [m.id, m]));
    const lastMine = [...msgs].reverse().find((m) => m.sender_id === S.me.id && !['system', 'call_log'].includes(m.type));
    const out = [];
    let prevDay = null;
    msgs.forEach((m, i) => {
      const d = dayKey(m.created_at);
      if (d !== prevDay) { out.push(h('div', { class: 'day-sep' }, h('span', {}, dayLabel(m.created_at)))); prevDay = d; }
      if (m.type === 'system') { out.push(h('div', { class: 'sys-msg' }, h('span', {}, `${nameOf(m.sender_id)} ${m.body}`))); return; }
      const mine = m.sender_id === S.me.id;
      const prev = msgs[i - 1], next = msgs[i + 1];
      const sameAsPrev = prev && prev.sender_id === m.sender_id && !['system'].includes(prev.type) && dayKey(prev.created_at) === d && new Date(m.created_at) - new Date(prev.created_at) < 300000;
      const sameAsNext = next && next.sender_id === m.sender_id && next.type !== 'system' && dayKey(next.created_at) === d && new Date(next.created_at) - new Date(m.created_at) < 300000;
      const row = h('div', { class: `msg ${mine ? 'mine' : 'theirs'}${sameAsPrev ? ' cont' : ''}`, 'data-id': m.id, 'data-type': m.type });
      if (!mine) row.append(sameAsNext ? h('div', { class: 'ava-space' }) : avatar(S.profiles.get(m.sender_id) || { id: m.sender_id, display_name: '?' }, 32));
      const bubble = h('div', { class: 'bubble' + (m.recalled_at ? ' recalled' : '') + (['image'].includes(m.type) && !m.recalled_at ? ' media' : '') + (m.type === 'call_log' ? ' call-card' : '') });
      if (!mine && c.type === 'group' && !sameAsPrev) bubble.append(h('div', { class: 'sender' }, nameOf(m.sender_id)));
      if (m.reply_to && !m.recalled_at) { const r = byId.get(m.reply_to); bubble.append(h('div', { class: 'quote', onclick: () => jumpTo(m.reply_to) }, h('b', {}, r ? nameOf(r.sender_id) : 'Tin nhắn'), h('span', {}, r ? snippet(r) : 'Tin nhắn cũ'))); }
      bubble.append(content(m, mine));
      bubble.append(h('div', { class: 'meta' }, hhmm(m.created_at)));
      row.append(bubble);
      if (!m.recalled_at && m.type !== 'call_log') row.append(h('button', { class: 'msg-act', 'aria-label': 'Tuỳ chọn tin nhắn', onclick: (e) => msgMenu(e, m) }, ic('more')));
      row.addEventListener('contextmenu', (e) => { if (m.recalled_at || m.type === 'call_log') return; e.preventDefault(); msgMenu(e, m); });
      out.push(row);
      if (lastMine && m.id === lastMine.id) out.push(h('div', { class: 'msg-status', 'data-status': statusOf(m, c) }, statusOf(m, c)));
    });
    if (!msgs.length) out.push(h('div', { class: 'empty-thread' }, convAvatar(c, 80), h('b', {}, convTitle(c)), h('p', { class: 'muted' }, 'Hãy gửi lời chào 👋')));
    T.list.replaceChildren(...out);
    if (keep) { scrollBottom(); requestAnimationFrame(scrollBottom); }
  }
  function jumpTo(id) { const el = T.list.querySelector(`[data-id="${id}"]`); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } }

  function content(m, mine) {
    if (m.recalled_at) return h('div', { class: 'text muted-i' }, 'Tin nhắn đã được thu hồi');
    if (m.type === 'text') { const emojiOnly = /^(\p{Extended_Pictographic}|\uFE0F|\u200D|\s){1,8}$/u.test(m.body || ''); return h('div', { class: 'text' + (emojiOnly ? ' big-emoji' : ''), html: linkify(m.body || '') }); }
    if (m.type === 'image') {
      const a = m.attachment || {};
      const ratio = a.width && a.height ? Math.min(1.4, Math.max(0.5, a.height / a.width)) : 0.75;
      const img = h('img', { class: 'img', alt: a.name || 'Hình ảnh', loading: 'lazy', style: `aspect-ratio:${1 / ratio}` });
      api.fileUrl(a.path).then((u) => (img.src = u)).catch(() => {});
      img.onclick = () => lightbox(img.src);
      return img;
    }
    if (m.type === 'file') {
      const a = m.attachment || {};
      const ext = (a.name?.split('.').pop() || 'file').slice(0, 4).toUpperCase();
      return h('button', { class: 'file-card', onclick: async () => { const u = await api.fileUrl(a.path); const l = h('a', { href: u, download: a.name, target: '_blank', rel: 'noopener' }); document.body.append(l); l.click(); l.remove(); } },
        h('span', { class: 'file-ic' }, ext), h('span', { class: 'file-info' }, h('b', {}, a.name), h('span', { class: 'muted sm' }, fmtSize(a.size))), ic('download'));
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
  function voicePlayer(m) {
    const a = m.attachment || {};
    const audio = new Audio(); audio.preload = 'none';
    const bar = h('div', { class: 'vp-fill' });
    const btn = h('button', { class: 'vp-btn', 'aria-label': 'Phát' }, ic('play'));
    const time = h('span', { class: 'vp-time' }, fmtDur(a.duration || 0));
    btn.onclick = async () => {
      if (!audio.src) audio.src = await api.fileUrl(a.path);
      if (audio.paused) { document.querySelectorAll('audio.__playing').forEach((x) => x.pause()); audio.play(); } else audio.pause();
    };
    audio.onplay = () => btn.replaceChildren(ic('pause'));
    audio.onpause = audio.onended = () => btn.replaceChildren(ic('play'));
    audio.ontimeupdate = () => { const d = audio.duration && isFinite(audio.duration) ? audio.duration : a.duration || 1; bar.style.width = (100 * audio.currentTime) / d + '%'; time.textContent = fmtDur(audio.currentTime); };
    audio.onended = () => { btn.replaceChildren(ic('play')); bar.style.width = '0'; time.textContent = fmtDur(a.duration || 0); };
    return h('div', { class: 'voice' }, btn, h('div', { class: 'vp-track' }, ...Array.from({ length: 28 }, (_, i) => h('i', { style: `height:${30 + Math.abs(Math.sin(i * 1.7 + (a.size || 1))) * 70}%` })), bar), time);
  }
  function msgMenu(e, m) {
    document.querySelector('.ctx-menu')?.remove();
    const mine = m.sender_id === S.me.id;
    const items = [
      ['reply', 'Trả lời', () => setReply(m)],
      m.type === 'text' ? ['copy', 'Sao chép', () => navigator.clipboard?.writeText(m.body).then(() => toast('Đã sao chép'))] : null,
      mine && ['text', 'image', 'file', 'voice'].includes(m.type) ? ['undo', 'Thu hồi', async () => { try { await api.recall(m.id); } catch (er) { toast(er.message); } }] : null,
    ].filter(Boolean);
    const menu = h('div', { class: 'ctx-menu', role: 'menu' }, ...items.map(([i, l, fn]) => h('button', { role: 'menuitem', class: l === 'Thu hồi' ? 'danger' : '', onclick: () => { menu.remove(); fn(); } }, ic(i), l)));
    document.body.append(menu);
    const r = (e.currentTarget?.getBoundingClientRect?.() || { left: e.clientX, top: e.clientY, bottom: e.clientY });
    const x = Math.min(innerWidth - 180, Math.max(8, (r.left ?? e.clientX) - 100)), y = Math.min(innerHeight - items.length * 44 - 16, (r.bottom ?? e.clientY) + 4);
    menu.style.left = x + 'px'; menu.style.top = y + 'px';
    setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); removeEventListener('pointerdown', off); } }), 0);
  }
  function lightbox(src) { const lb = h('div', { class: 'lightbox', onclick: () => lb.remove() }, h('img', { src, alt: '' }), h('button', { class: 'icon-btn lb-x', 'aria-label': 'Đóng' }, ic('x'))); document.body.append(lb); }

  // ───────────────────────── realtime ─────────────────────────
  function onMessage(m) {
    if (!m) return;
    const list = S.msgs.get(m.conversation_id);
    const fresh = !list?.some((x) => x.id === m.id);
    if (list && fresh) { list.push(m); list.sort((a, b) => a.created_at.localeCompare(b.created_at)); }
    const c = convById(m.conversation_id);
    if (!c) { reloadConvs(); return; }
    if (fresh || !c.last_message || c.last_message.id !== m.id) {
      c.last_message = { ...m, file_name: m.attachment?.name }; c.last_message_at = m.created_at;
      S.convs.sort((a, b) => (b.last_message_at || '').localeCompare(a.last_message_at || ''));
    }
    const incoming = m.sender_id !== S.me.id && m.type !== 'system';
    if (S.active === m.conversation_id) {
      renderMessages(m.sender_id === S.me.id);
      if (incoming && fresh) { clearTyping(m.conversation_id, m.sender_id); if (document.visibilityState === 'visible') markSeen(); else { api.mark(m.conversation_id, false).catch(() => {}); beep(); } }
    } else if (incoming && fresh) {
      c.unread = (c.unread || 0) + 1;
      api.mark(m.conversation_id, false).catch(() => {});
      clearTyping(m.conversation_id, m.sender_id);
      beep();
      toast(`${nameOf(m.sender_id)}: ${snippet(m) || preview(c)}`, { onClick: () => openConv(c.id) });
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(convTitle(c), { body: `${nameOf(m.sender_id)}: ${snippet(m)}`, tag: c.id }); } catch {} }
    }
    renderList(); renderBadges();
    const unread = S.convs.reduce((n, x) => n + (x.id === S.active ? 0 : x.unread), 0);
    document.title = unread ? `(${unread}) PiChat` : 'PiChat';
  }
  function onMessageUpdate(m) {
    const list = S.msgs.get(m.conversation_id);
    if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list[i] = m; }
    const c = convById(m.conversation_id); if (c?.last_message?.id === m.id) c.last_message = { ...m };
    if (S.active === m.conversation_id) renderMessages(); renderList();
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
    if (S.tab === 'chats') renderChats();
  }

  unsub.push(api.on('message', onMessage), api.on('message:update', onMessageUpdate), api.on('reads', onReads), api.on('typing', onTyping),
    api.on('call', (row) => { calls.onCallRow(row); }),
    api.on('contacts', () => loadContacts()),
    api.on('conversations', reloadConvs),
    api.on('profiles', (p) => { cacheProfiles([p]); reloadConvs(); }),
    api.on('presence', (set) => { S.online = set; renderList(); if (S.active) renderThreadHead(); }));

  function route() {
    const m = /^#\/c\/([\w-]+)/.exec(location.hash);
    if (m) showConv(m[1]); else if (S.active || document.body.classList.contains('in-thread')) closeConv();
  }
  addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { markSeen(); reloadConvs(); } });

  (async () => {
    S.me = await api.me(); cacheProfiles([S.me]);
    renderEmptyThread();
    await Promise.all([loadConvs(), loadContacts()]);
    S.convs.filter((c) => c.unread > 0).forEach((c) => api.mark(c.id, false).catch(() => {}));
    route();
    processInvite();
    document.body.classList.add('ready');
  })().catch((e) => toast('Lỗi tải dữ liệu: ' + e.message));

  return { destroy() { unsub.forEach((f) => f()); removeEventListener('hashchange', route); S.typingCh?.close(); calls.hangup(); document.body.classList.remove('in-thread', 'ready'); } };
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
