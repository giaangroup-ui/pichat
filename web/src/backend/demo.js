/**
 * demoAdapter — CHỈ dùng cho QA/demo (VITE_DEMO_MODE). Dữ liệu trong localStorage,
 * "realtime" qua BroadcastChannel giữa các tab cùng trình duyệt. Không bao giờ vào bản production.
 */
import { emitter, rid, extOf } from './emitter.js';
import { normalizeVnPhone } from '../util.js';

const bc = new BroadcastChannel('pichat-demo');
const now = () => new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

const U = {
  a: { id: 'd0000000-0000-4000-8000-00000000000a', email: 'anh.giap@gmail.com', phone: '+84912000001', username: 'anh.giap', display_name: 'Anh Giáp', color: 0 },
  b: { id: 'd0000000-0000-4000-8000-00000000000b', email: 'minhthu.hp@gmail.com', phone: '+84987000002', username: 'minhthu.hp', display_name: 'Minh Thư', color: 1 },
  c: { id: 'd0000000-0000-4000-8000-00000000000c', email: 'quanghuy.kc@gmail.com', username: 'quanghuy.kc', display_name: 'Quang Huy', color: 2 },
  d: { id: 'd0000000-0000-4000-8000-00000000000d', email: 'thaonguyen.mep@gmail.com', phone: '+84356000004', username: 'thaonguyen.mep', display_name: 'Thảo Nguyên', color: 3 },
};
export const DEMO_USERS = U;

function seed() {
  const profiles = Object.values(U).map(({ email, phone, color, ...p }) => ({ ...p, avatar_url: null, last_seen: ago(30), created_at: ago(9000) }));
  const ab = 'd1000000-0000-4000-8000-0000000000ab', grp = 'd1000000-0000-4000-8000-0000000000f1', ac = 'd1000000-0000-4000-8000-0000000000ac';
  const conv = (id, type, title, mins) => ({ id, type, title, avatar_url: null, created_at: ago(mins), last_message_at: ago(mins) });
  const mem = (c, u, role = 'member', mins = 9000) => ({ conversation_id: c, user_id: U[u].id, role, joined_at: ago(mins) });
  let i = 0;
  const msg = (c, u, body, mins, type = 'text', extra = {}) => ({ id: `d2000000-0000-4000-8000-${String(++i).padStart(12, '0')}`, conversation_id: c, sender_id: u ? U[u].id : null, type, body, attachment: null, meta: null, reply_to: null, created_at: ago(mins), recalled_at: null, ...extra });
  const messages = [
    msg(ab, 'b', null, 140000, 'image', { attachment: { name: 'phoi-canh.jpg', size: 380000, mime: 'image/jpeg' }, attachment_expired_at: ago(100) }),
    msg(ab, 'b', null, 139990, 'file', { attachment: { name: 'bang-khoi-luong.xlsx', size: 91000, mime: 'application/vnd.ms-excel' }, attachment_expired_at: ago(100) }),
    msg(ab, 'a', null, 139980, 'voice', { attachment: { name: 'ghi-am.webm', size: 20000, mime: 'audio/webm', duration: 12 }, attachment_expired_at: ago(100) }),
    msg(ab, 'b', null, 139970, 'file', { attachment: { name: 'cong-trinh.mp4', size: 9000000, mime: 'video/mp4' }, attachment_expired_at: ago(100) }),
    msg(ab, 'b', 'Anh ơi, em gửi bản vẽ mặt bằng tầng 2 rồi nhé', 1500),
    msg(ab, 'a', 'Ok em, anh xem chiều nay', 1490),
    msg(ab, 'b', 'Mai họp lúc 9h anh nhé 👍', 300),
    msg(grp, 'a', 'đã tạo nhóm', 3000, 'system'),
    msg(grp, 'c', 'Kết cấu móng đã cập nhật theo QCVN mới', 200),
    msg(grp, 'b', 'Em nhận rồi ạ', 190),
    msg(ac, 'c', 'Anh gửi giúp em file DWG khung thép nhé', 60),
  ];
  const last = (c) => messages.filter((m) => m.conversation_id === c).at(-1).created_at;
  return {
    profiles,
    contacts: [
      { id: rid(), requester_id: U.a.id, addressee_id: U.b.id, status: 'accepted', blocked_by: null, created_at: ago(9000), updated_at: ago(9000) },
      { id: rid(), requester_id: U.a.id, addressee_id: U.c.id, status: 'accepted', blocked_by: null, created_at: ago(9000), updated_at: ago(9000) },
      { id: rid(), requester_id: U.b.id, addressee_id: U.c.id, status: 'accepted', blocked_by: null, created_at: ago(9000), updated_at: ago(9000) },
      { id: rid(), requester_id: U.d.id, addressee_id: U.a.id, status: 'pending', blocked_by: null, created_at: ago(100), updated_at: ago(100) },
    ],
    conversations: [
      { ...conv(ab, 'direct', null, 1500), last_message_at: last(ab) },
      { ...conv(grp, 'group', 'Hợp Phát · KTS', 3000), last_message_at: last(grp) },
      { ...conv(ac, 'direct', null, 60), last_message_at: last(ac) },
    ],
    members: [mem(ab, 'a'), mem(ab, 'b'), mem(grp, 'a', 'owner'), mem(grp, 'b'), mem(grp, 'c'), mem(ac, 'a'), mem(ac, 'c')],
    messages,
    reads: [
      { conversation_id: ab, user_id: U.a.id, last_read_at: ago(1480), last_delivered_at: ago(200) },
      { conversation_id: ab, user_id: U.b.id, last_read_at: ago(290), last_delivered_at: ago(290) },
    ],
    calls: [], reactions: [], mstate: [], prefs: [], pins: [], pollvotes: [],
  };
}

// Mỗi bản ghi một khoá localStorage (các tab Chrome đồng bộ localStorage không tức thời — ghi cả khối sẽ đè mất dữ liệu)
const P = 'pichat-demo:';
const TABLES = { profiles: (r) => r.id, contacts: (r) => r.id, conversations: (r) => r.id, members: (r) => r.conversation_id + '|' + r.user_id, messages: (r) => r.id, reads: (r) => r.conversation_id + '|' + r.user_id, calls: (r) => r.id,
  reactions: (r) => r.message_id + '|' + r.user_id, mstate: (r) => r.user_id + '|' + r.message_id, prefs: (r) => r.user_id + '|' + r.conversation_id, pins: (r) => r.user_id, pollvotes: (r) => r.message_id + '|' + r.user_id };
const put = (t, r) => localStorage.setItem(`${P}${t}:${TABLES[t](r)}`, JSON.stringify(r));
const del = (t, r) => localStorage.removeItem(`${P}${t}:${TABLES[t](r)}`);
function load() {
  if (!localStorage.getItem(P + 'seeded')) { const s = seed(); for (const t of Object.keys(TABLES)) s[t].forEach((r) => put(t, r)); localStorage.setItem(P + 'seeded', '1'); }
  const s = Object.fromEntries(Object.keys(TABLES).map((t) => [t, []]));
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i); if (!k.startsWith(P) || k === P + 'seeded') continue;
    const t = k.slice(P.length, k.indexOf(':', P.length));
    try { s[t]?.push(JSON.parse(localStorage.getItem(k))); } catch {}
  }
  s.messages.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return s;
}

export async function createDemoBackend() {
  const ev = emitter();
  let uid = sessionStorage.getItem('pichat-demo-uid');
  const params = new URLSearchParams(location.search);
  if (params.get('reset') === '1') { for (const k of Object.keys(localStorage)) if (k.startsWith(P) || k.startsWith('pichat-demo-file:')) localStorage.removeItem(k); }
  if (params.get('as') && U[params.get('as')]) { uid = U[params.get('as')].id; sessionStorage.setItem('pichat-demo-uid', uid); }
  load();
  const online = new Map(); // uid -> lastSeen ms
  const signalHandlers = new Map(); // callId -> fn
  const callCache = new Map();
  const isMember = (s, conv, u = uid) => s.members.some((m) => m.conversation_id === conv && m.user_id === u);
  const profile = (s, id) => s.profiles.find((p) => p.id === id);
  // tin hiển thị với tôi: chưa xoá phía tôi, sau lúc xoá hội thoại
  const visible = (s, m) => !s.mstate.some((x) => x.user_id === uid && x.message_id === m.id && x.hidden_at)
    && !s.prefs.some((p) => p.user_id === uid && p.conversation_id === m.conversation_id && p.cleared_at && m.created_at <= p.cleared_at);

  // Thay đổi DB: ghi + phát cho tab khác + xử lý tại tab này
  function change(table, op, row) { const m = { kind: 'db', table, op, row }; bc.postMessage(m); handle(m); }
  function handle(m) {
    if (!uid) return;
    if (m.kind === 'db') {
      const s = load();
      const conv = m.row?.conversation_id;
      if (m.table === 'calls') callCache.set(m.row.id, m.row);
      if (conv && ['messages', 'calls', 'reads'].includes(m.table) && !isMember(s, conv) && !m.retried) { setTimeout(() => handle({ ...m, retried: true }), 400); return; }
      if (m.table === 'messages') { if (isMember(s, conv)) ev.emit(m.op === 'INSERT' ? 'message' : 'message:update', m.row); }
      else if (m.table === 'calls') { if (isMember(s, conv)) ev.emit('call', m.row); }
      else if (m.table === 'contacts') { if ([m.row.requester_id, m.row.addressee_id].includes(uid)) ev.emit('contacts'); }
      else if (m.table === 'members' || m.table === 'conversations') ev.emit('conversations');
      else if (m.table === 'reads') { if (isMember(s, conv)) ev.emit('reads', m.row); }
      else if (m.table === 'profiles') ev.emit('profiles', m.row);
      else if (m.table === 'reactions') { if (isMember(s, conv)) ev.emit('reaction', m.row); }
      else if (m.table === 'pollvotes') { if (isMember(s, conv)) ev.emit('pollvote', m.row); }
      else if (m.table === 'prefs') { if (m.row.user_id === uid) ev.emit('conversations'); }
    } else if (m.kind === 'typing') { if (m.uid !== uid && isMember(load(), m.conv)) ev.emit('typing', { conv: m.conv, uid: m.uid }); }
    else if (m.kind === 'presence') { online.set(m.uid, Date.now()); if (m.leave) online.delete(m.uid); emitPresence(); }
    else if (m.kind === 'signal') { if (m.data.from !== uid) signalHandlers.get(m.callId)?.(m.data); }
  }
  bc.onmessage = (e) => handle(e.data);
  let lastPresence = '';
  function emitPresence() {
    const set = new Set([...online].filter(([, t]) => Date.now() - t < 12000).map(([u]) => u));
    if (uid) set.add(uid);
    const key = [...set].sort().join();
    if (key !== lastPresence) { lastPresence = key; ev.emit('presence', set); }
  }
  setInterval(() => { if (uid) { bc.postMessage({ kind: 'presence', uid }); touchSeen(); } emitPresence(); }, 4000);
  function touchSeen() { const p = JSON.parse(localStorage.getItem(`${P}profiles:${uid}`) || 'null'); if (p) { p.last_seen = now(); put('profiles', p); } }
  addEventListener('pagehide', () => uid && bc.postMessage({ kind: 'presence', uid, leave: true }));
  const announce = () => { if (uid) { bc.postMessage({ kind: 'presence', uid }); touchSeen(); emitPresence(); } };

  const fail = (msg) => { throw new Error(msg); };
  const delay = (v) => new Promise((r) => setTimeout(() => r(v), 30));
  const fileToDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

  const api = {
    mode: 'demo',
    demoUsers: U,
    on: ev.on,
    ensureRealtime: async () => true,
    realtimeHealthy: () => true,
    async messagesSince(conv, since) { const s = load(); if (!isMember(s, conv)) return []; return s.messages.filter((m) => m.conversation_id === conv && visible(s, m) && (!since || m.created_at > since)).slice(-200); },
    // QA: ?turn=host:port → TURN/TCP cục bộ (coturn) để kiểm thử khi trình duyệt chặn UDP trực tiếp
    iceServers: () => { const t = params.get('turn') || sessionStorage.getItem('pichat-demo-turn'); if (t) sessionStorage.setItem('pichat-demo-turn', t); return t ? [{ urls: [`turn:${t}?transport=tcp`, `turn:${t}?transport=udp`], username: 'qa', credential: 'qa' }] : []; },
    async init() { announce(); return uid ? { id: uid } : null; },
    get uid() { return uid; },
    get email() { return Object.values(U).find((u) => u.id === uid)?.email || ''; },
    get phone() { return Object.values(U).find((u) => u.id === uid)?.phone || ''; },
    async setPhone(phone) { if (Object.values(U).some((u) => u.phone === phone && u.id !== uid)) fail('phone_exists'); Object.values(U).find((u) => u.id === uid).phone = phone; return delay(); },
    async sendOtp(email) { if (!Object.values(U).some((u) => u.email === email.trim().toLowerCase())) fail('Demo: dùng một trong các Gmail mẫu bên dưới.'); return delay(); },
    async verifyOtp(email, token) {
      if (token !== '123456') fail('Mã không đúng (demo: 123456).');
      const u = Object.values(U).find((x) => x.email === email.trim().toLowerCase());
      uid = u.id; sessionStorage.setItem('pichat-demo-uid', uid); announce(); ev.emit('auth', { id: uid });
    },
    async signInAs(key) { uid = U[key].id; sessionStorage.setItem('pichat-demo-uid', uid); announce(); ev.emit('auth', { id: uid }); },
    async providers() { return { google: true }; },
    recovery: false,
    async signUpPassword() { fail('Demo: dùng tài khoản mẫu (mật khẩu pichat123).'); },
    async signInPassword(id, password) {
      if (typeof id === 'string') id = { kind: 'email', value: id.trim().toLowerCase() };
      const u = Object.values(U).find((x) => (id.kind === 'phone' ? x.phone === id.value : x.email === id.value));
      if (!u || password !== 'pichat123') fail('Invalid login credentials');
      uid = u.id; sessionStorage.setItem('pichat-demo-uid', uid); announce(); ev.emit('auth', { id: uid });
    },
    async sendReset() { return delay(); },
    async updatePassword() { return delay(); },
    async signInGoogle() { fail('Demo: đăng nhập Google chỉ hoạt động trên bản thật.'); },
    async signOut() { bc.postMessage({ kind: 'presence', uid, leave: true }); uid = null; sessionStorage.removeItem('pichat-demo-uid'); ev.emit('auth', null); },

    async me() { return delay(profile(load(), uid)); },
    async updateProfile(patch) { const s = load(); const p = profile(s, uid); Object.assign(p, patch); put('profiles', p); change('profiles', 'UPDATE', p); return p; },
    async uploadAvatar(file) { return fileToDataUrl(file); },
    async profiles(ids) { const s = load(); return s.profiles.filter((p) => ids.includes(p.id)); },
    async findUsers(q) {
      const ph = normalizeVnPhone(q);
      q = q.trim().toLowerCase().replace(/^@/, ''); if (q.length < 3) return [];
      return Object.values(U).filter((u) => u.id !== uid && (u.email === q || (ph && u.phone === ph) || u.username.startsWith(q))).map((u) => profile(load(), u.id));
    },
    async myInviteCode() { return delay(localStorage.getItem(`${P}invite:${uid}`) || `inv${Object.keys(U).find((k) => U[k].id === uid).repeat(3)}demo`); },
    async resetInviteCode() { const c = 'inv' + Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, 'x'); localStorage.setItem(`${P}invite:${uid}`, c); return delay(c); },
    async inviteInfo(code) { const k = Object.keys(U).find((x) => (localStorage.getItem(`${P}invite:${U[x].id}`) || `inv${x.repeat(3)}demo`) === code); return k ? { display_name: U[k].display_name, avatar_url: null } : null; },
    async acceptInvite(code) {
      const k = Object.keys(U).find((x) => (localStorage.getItem(`${P}invite:${U[x].id}`) || `inv${x.repeat(3)}demo`) === code);
      if (!k) fail('invalid invite'); const inviter = U[k].id; if (inviter === uid) fail('self invite');
      const s = load(); const r = s.contacts.find((x) => [x.requester_id, x.addressee_id].includes(uid) && [x.requester_id, x.addressee_id].includes(inviter));
      if (r?.status === 'blocked') fail('blocked');
      if (r) { if (r.status === 'pending') { r.status = 'accepted'; r.updated_at = now(); put('contacts', r); change('contacts', 'UPDATE', r); } }
      else { const row = { id: rid(), requester_id: inviter, addressee_id: uid, status: 'accepted', blocked_by: null, created_at: now(), updated_at: now() }; put('contacts', row); change('contacts', 'INSERT', row); }
      return delay(inviter);
    },
    async listContacts() {
      const s = load();
      return s.contacts.filter((r) => [r.requester_id, r.addressee_id].includes(uid)).map((r) => { const o = r.requester_id === uid ? r.addressee_id : r.requester_id; return { ...r, incoming: r.addressee_id === uid, profile: profile(s, o), phone: r.status === 'accepted' ? Object.values(U).find((u) => u.id === o)?.phone || null : null }; });
    },
    async requestContact(other) {
      const s = load();
      if (s.contacts.some((r) => [r.requester_id, r.addressee_id].includes(uid) && [r.requester_id, r.addressee_id].includes(other))) fail('Đã có lời mời hoặc đã là bạn.');
      const row = { id: rid(), requester_id: uid, addressee_id: other, status: 'pending', blocked_by: null, created_at: now(), updated_at: now() };
      put('contacts', row); change('contacts', 'INSERT', row);
    },
    async respondContact(id, accept) {
      const s = load(); const r = s.contacts.find((x) => x.id === id && x.addressee_id === uid) || fail('Không tìm thấy lời mời');
      if (accept) { r.status = 'accepted'; r.updated_at = now(); put('contacts', r); } else del('contacts', r);
      change('contacts', 'UPDATE', r);
    },

    async listConversations() {
      const s = load();
      return s.members.filter((m) => m.user_id === uid).map((cm) => {
        const c = s.conversations.find((x) => x.id === cm.conversation_id);
        const msgs = s.messages.filter((m) => m.conversation_id === c.id);
        const lastRead = s.reads.find((r) => r.conversation_id === c.id && r.user_id === uid)?.last_read_at || '1970-01-01T00:00:00Z';
        const pf = s.prefs.find((p) => p.user_id === uid && p.conversation_id === c.id) || {};
        const vis = msgs.filter((m) => visible(s, m));
        const lm = vis.at(-1);
        return { ...c, my_role: cm.role, is_self: c.id.startsWith('self-'), pinned_at: pf.pinned_at || null, muted_until: pf.muted_until || null, hidden: !!pf.hidden, marked_unread: !!pf.marked_unread, cleared_at: pf.cleared_at || null,
          members: s.members.filter((m) => m.conversation_id === c.id).map((m) => ({ ...profile(s, m.user_id), role: m.role })),
          last_message: lm ? { ...lm, file_name: lm.attachment?.name } : null,
          unread: vis.filter((m) => m.sender_id !== uid && m.type !== 'system' && m.created_at > lastRead).length,
          ...(() => { const un = vis.filter((m) => m.sender_id !== uid && m.type !== 'system' && m.created_at > lastRead);
            return { urgent_unread: un.filter((m) => m.meta?.priority === 'urgent' && !m.recalled_at).length,
              mention_unread: un.filter((m) => !m.recalled_at && (m.meta?.mentions || []).some((x) => x.id === uid || x.id === 'all')).length,
              missed_calls: un.filter((m) => m.type === 'call_log' && ['missed', 'cancelled'].includes(m.meta?.status)).length }; })() };
      }).sort((a, b) => (b.pinned_at || '').localeCompare(a.pinned_at || '') || b.last_message_at.localeCompare(a.last_message_at));
    },
    async getOrCreateDirect(other) {
      const s = load();
      const found = s.conversations.find((c) => c.type === 'direct' && isMember(s, c.id, uid) && isMember(s, c.id, other));
      if (found) return found.id;
      const c = { id: rid(), type: 'direct', title: null, avatar_url: null, created_at: now(), last_message_at: now() };
      put('conversations', c); put('members', { conversation_id: c.id, user_id: uid, role: 'member', joined_at: now() }); put('members', { conversation_id: c.id, user_id: other, role: 'member', joined_at: now() });
      change('members', 'INSERT', { conversation_id: c.id }); return c.id;
    },
    async createGroup(title, ids) {
      const s = load();
      const c = { id: rid(), type: 'group', title: title.trim(), avatar_url: null, created_at: now(), last_message_at: now() };
      put('conversations', c); put('members', { conversation_id: c.id, user_id: uid, role: 'owner', joined_at: now() }); ids.forEach((u) => put('members', { conversation_id: c.id, user_id: u, role: 'member', joined_at: now() }));
      const m = { id: rid(), conversation_id: c.id, sender_id: uid, type: 'system', body: 'đã tạo nhóm', attachment: null, meta: null, reply_to: null, created_at: now(), recalled_at: null };
      put('messages', m); change('members', 'INSERT', { conversation_id: c.id }); return c.id;
    },
    async addMembers(conv, ids) {
      const s = load(); const add = ids.filter((u) => !isMember(s, conv, u));
      add.forEach((u) => put('members', { conversation_id: conv, user_id: u, role: 'member', joined_at: now() }));
      const m = { id: rid(), conversation_id: conv, sender_id: uid, type: 'system', body: `đã thêm ${add.length} thành viên`, attachment: null, meta: null, reply_to: null, created_at: now(), recalled_at: null };
      put('messages', m); change('members', 'INSERT', { conversation_id: conv }); change('messages', 'INSERT', m); return add.length;
    },
    async leaveGroup(conv) { del('members', { conversation_id: conv, user_id: uid }); change('members', 'DELETE', { conversation_id: conv }); },

    async listMessages(conv) { const s = load(); if (!isMember(s, conv)) return []; return s.messages.filter((m) => m.conversation_id === conv && visible(s, m)).slice(-200); },
    // ── kiểu Zalo (006) ──
    async registerPush(sub) { localStorage.setItem('pichat-demo-push:' + uid, JSON.stringify(sub)); },
    async unregisterPush() { localStorage.removeItem('pichat-demo-push:' + uid); },
    async registerNativePush(sub) { localStorage.setItem('pichat-demo-native-push:' + uid, JSON.stringify(sub)); },
    async unregisterNativePush() { localStorage.removeItem('pichat-demo-native-push:' + uid); },
    async pushDevices() { const x = localStorage.getItem('pichat-demo-push:' + uid); return x ? [JSON.parse(x)] : []; },
    async getNotifySettings() { let r = {}; try { r = JSON.parse(localStorage.getItem('pichat-demo-notif:' + uid) || '{}'); } catch {} return { enabled: true, preview: true, sound: true, calls: true, groups: true, ...r }; },
    async setNotifySettings(patch) { const cur = await api.getNotifySettings(); localStorage.setItem('pichat-demo-notif:' + uid, JSON.stringify({ ...cur, ...patch })); },
    async aiStatus() { return { allowed: false }; },
    async aiStream() { throw new Error('AI không có trong bản demo'); },
    aiShortcutUrl: '',
    async aiTokens() { return []; },
    async aiTokenCreate() { throw new Error('Không có trong bản demo'); },
    async aiTokenRevoke() {},
    async aiChatHistory() { return []; },
    async aiChatAdd() { return null; },
    async aiChatClear() {},
    async testPush() { return { recipients: 0, sent: 0, demo: true }; },
    async votePoll(msg, opts) {
      const s = load(); const m = s.messages.find((x) => x.id === msg); if (!m || !isMember(s, m.conversation_id)) fail('not a member');
      if (m.type !== 'poll' || m.recalled_at) fail('not a poll'); if (m.meta?.closed) fail('Bình chọn đã khoá');
      opts = [...new Set(opts || [])].sort((a, b) => a - b); if (opts.length > 1 && !m.meta?.multi) fail('single choice');
      if (opts.some((o) => o < 0 || o >= (m.meta?.options || []).length)) fail('bad option');
      const r = { message_id: msg, user_id: uid, conversation_id: m.conversation_id, options: opts, updated_at: now() }; put('pollvotes', r); change('pollvotes', 'UPDATE', r);
    },
    async closePoll(msg) {
      const s = load(); const m = s.messages.find((x) => x.id === msg && x.sender_id === uid && x.type === 'poll') || fail('cannot close');
      m.meta = { ...(m.meta || {}), closed: true }; put('messages', m); change('messages', 'UPDATE', m);
    },
    async pollVotes(conv, ids) { return load().pollvotes.filter((r) => r.conversation_id === conv && ids.includes(r.message_id)); },
    async react(msg, emoji) {
      const s = load(); const m = s.messages.find((x) => x.id === msg); if (!m || !isMember(s, m.conversation_id)) fail('not a member');
      if (m.recalled_at || m.type === 'system') fail('cannot react');
      const r = { message_id: msg, user_id: uid, conversation_id: m.conversation_id, emoji, updated_at: now() }; put('reactions', r); change('reactions', 'UPDATE', r);
    },
    async reactions(conv, ids) { return load().reactions.filter((r) => r.conversation_id === conv && ids.includes(r.message_id) && r.emoji); },
    async hideMessage(m) { const s = load(); const r = { ...(s.mstate.find((x) => x.user_id === uid && x.message_id === m.id) || { user_id: uid, message_id: m.id, conversation_id: m.conversation_id }), hidden_at: now() }; put('mstate', r); return delay(); },
    async starMessage(m, on) { const s = load(); const r = { ...(s.mstate.find((x) => x.user_id === uid && x.message_id === m.id) || { user_id: uid, message_id: m.id, conversation_id: m.conversation_id }), starred_at: on ? now() : null }; put('mstate', r); return delay(); },
    async starredIds(conv) { return load().mstate.filter((r) => r.user_id === uid && r.conversation_id === conv && r.starred_at).map((r) => r.message_id); },
    async pinMessage(msg, pin) {
      const s = load(); const m = s.messages.find((x) => x.id === msg); if (!m || !isMember(s, m.conversation_id)) fail('not a member');
      if (pin) {
        if (m.recalled_at || ['system', 'call_log'].includes(m.type)) fail('cannot pin'); if (m.pinned_at) return;
        const pinned = s.messages.filter((x) => x.conversation_id === m.conversation_id && x.pinned_at).sort((a, b) => a.pinned_at.localeCompare(b.pinned_at));
        if (pinned.length >= 3) { const o = pinned[0]; o.pinned_at = null; o.pinned_by = null; put('messages', o); change('messages', 'UPDATE', o); }
        m.pinned_at = now(); m.pinned_by = uid;
      } else { if (!m.pinned_at) return; m.pinned_at = null; m.pinned_by = null; }
      put('messages', m); change('messages', 'UPDATE', m);
      const sys = { id: rid(), conversation_id: m.conversation_id, sender_id: uid, type: 'system', body: pin ? 'đã ghim một tin nhắn' : 'đã bỏ ghim một tin nhắn', attachment: null, meta: pin ? { pin: msg } : { unpin: msg }, reply_to: null, created_at: now(), recalled_at: null };
      put('messages', sys); change('messages', 'INSERT', sys);
    },
    async pinnedMessages(conv) { const s = load(); return s.messages.filter((m) => m.conversation_id === conv && m.pinned_at && visible(s, m)).sort((a, b) => b.pinned_at.localeCompare(a.pinned_at)).slice(0, 3); },
    async setConvPrefs(conv, patch) { const s = load(); if (!isMember(s, conv)) fail('not a member'); const r = { ...(s.prefs.find((p) => p.user_id === uid && p.conversation_id === conv) || { user_id: uid, conversation_id: conv }), ...patch, updated_at: now() }; put('prefs', r); change('prefs', 'UPDATE', r); },
    async retentionDays() { return 90; },
    async hasPin() { return delay(!!load().pins.find((p) => p.user_id === uid)); },
    async setPin(newPin, oldPin = null) {
      if (!/^\d{4}$/.test(newPin || '')) fail('invalid pin');
      const p = load().pins.find((x) => x.user_id === uid); if (p && p.pin !== oldPin) return false;
      put('pins', { user_id: uid, pin: newPin }); return delay(true);
    },
    async verifyPin(pin) { const p = load().pins.find((x) => x.user_id === uid); return delay(!!p && p.pin === pin); },
    async resetPin() {
      const s = load(); del('pins', { user_id: uid }); let n = 0;
      s.prefs.filter((p) => p.user_id === uid && p.hidden).forEach((p) => { n++; const r = { ...p, hidden: false, pinned_at: null, cleared_at: now(), marked_unread: false }; put('prefs', r); change('prefs', 'UPDATE', r); });
      return n;
    },
    async getOrCreateSelf() {
      const id = 'self-' + uid.slice(-12); const s = load();
      if (!s.conversations.find((c) => c.id === id)) { put('conversations', { id, type: 'direct', title: null, avatar_url: null, created_at: now(), last_message_at: now() }); put('members', { conversation_id: id, user_id: uid, role: 'owner', joined_at: now() }); change('members', 'INSERT', { conversation_id: id }); }
      return id;
    },
    async searchMessages(q, kind = 'text') {
      const s = load(); q = q.toLowerCase();
      return s.messages.filter((m) => isMember(s, m.conversation_id) && visible(s, m) && !m.recalled_at && (kind === 'file' ? m.type === 'file' && (m.attachment?.name || '').toLowerCase().includes(q) : m.type === 'text' && (m.body || '').toLowerCase().includes(q))).reverse().slice(0, 30);
    },
    async forward(m, conv) {
      const s = load(); if (!isMember(s, conv)) fail('Không phải thành viên');
      let attachment = m.attachment || null;
      if (attachment?.path) { const to = `conv/${conv}/${uid}/${Date.now()}-${rid().slice(0, 8)}.${extOf(attachment.name, attachment.mime)}`; localStorage.setItem('pichat-demo-file:' + to, localStorage.getItem('pichat-demo-file:' + attachment.path) || ''); attachment = { ...attachment, path: to }; }
      const x = { id: rid(), conversation_id: conv, sender_id: uid, type: m.type, body: m.body, attachment, meta: { ...(m.meta || {}), forwarded: true, mentions: undefined }, reply_to: null, created_at: now(), recalled_at: null };
      put('messages', x); const cv = s.conversations.find((c) => c.id === conv); cv.last_message_at = x.created_at; put('conversations', cv); change('messages', 'INSERT', x); return x;
    },
    async sendMessage(conv, { type = 'text', body = null, file = null, thumb = null, meta = null, reply_to = null, extra = {}, effect = null }) {
      let attachment = null;
      if (file) {
        if (file.size > 3e6) fail('Demo: tệp tối đa 3 MB.');
        const path = `conv/${conv}/${uid}/${Date.now()}-${rid().slice(0, 8)}.${extOf(file.name, file.type)}`;
        localStorage.setItem('pichat-demo-file:' + path, await fileToDataUrl(file));
        attachment = { path, name: file.name || path.split('/').pop(), size: file.size, mime: file.type, ...extra };
      }
      const s = load(); if (!isMember(s, conv)) fail('Không phải thành viên');
      const m = { id: rid(), conversation_id: conv, sender_id: uid, type, body, attachment, meta, reply_to, effect: type === 'text' && ['love', 'petals', 'fireworks'].includes(effect) ? effect : null, created_at: now(), recalled_at: null };
      put('messages', m); const cv = s.conversations.find((c) => c.id === conv); cv.last_message_at = m.created_at; put('conversations', cv);
      change('messages', 'INSERT', m); return m;
    },
    async recall(id) {
      const s = load(); const m = s.messages.find((x) => x.id === id && x.sender_id === uid && !x.recalled_at) || fail('Không thể thu hồi');
      m.recalled_at = now(); m.body = null; m.attachment = null; m.pinned_at = null; put('messages', m); change('messages', 'UPDATE', m);
    },
    async mark(conv, seen) {
      const s = load(); let r = s.reads.find((x) => x.conversation_id === conv && x.user_id === uid);
      if (!r) r = { conversation_id: conv, user_id: uid, last_read_at: '1970-01-01T00:00:00.000Z', last_delivered_at: now() };
      r.last_delivered_at = now(); if (seen) r.last_read_at = now();
      put('reads', r); change('reads', 'UPDATE', r);
    },
    async reads(conv) { return load().reads.filter((r) => r.conversation_id === conv); },
    async fileUrl(path) { for (let i = 0; i < 40; i++) { const v = localStorage.getItem('pichat-demo-file:' + path); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return ''; },

    openTyping(conv) { return { typing: () => bc.postMessage({ kind: 'typing', conv, uid }), close() {} }; },

    async startCall(conv, callee, kind) {
      const s = load(); const c = { id: rid(), conversation_id: conv, caller_id: uid, callee_id: callee, kind, status: 'ringing', created_at: now(), answered_at: null, ended_at: null };
      put('calls', c); change('calls', 'INSERT', c); return c;
    },
    async updateCall(id, patch) { const s = load(); const c = { ...(callCache.get(id) || {}), ...(s.calls.find((x) => x.id === id) || {}) }; Object.assign(c, patch); put('calls', c); change('calls', 'UPDATE', c); return c; },
    async ringingCalls(sinceMs = 40000) { return load().calls.filter((x) => x.callee_id === uid && x.status === 'ringing' && Date.now() - new Date(x.created_at) < sinceMs); },
    async getCall(id) { return load().calls.find((x) => x.id === id); },
    async joinCall(callId, onSignal) {
      signalHandlers.set(callId, onSignal);
      return { send: (data) => bc.postMessage({ kind: 'signal', callId, data: { from: uid, ...data } }), leave: () => signalHandlers.delete(callId) };
    },
  };
  return api;
}
