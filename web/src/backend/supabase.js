import { createClient } from '@supabase/supabase-js';
import { emitter, rid, extOf } from './emitter.js';

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const PCOLS = 'id,username,display_name,avatar_url,last_seen,created_at,show_activity'; // cột phone bị ẩn (chỉ đọc qua RPC friend_phones)

export function iceServers() {
  const list = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turn = import.meta.env.VITE_TURN_URLS;
  if (turn) list.push({ urls: turn.split(',').map((s) => s.trim()), username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL });
  return list;
}

export async function createSupabaseBackend() {
  if (!URL_ || !KEY) throw new Error('Thiếu cấu hình máy chủ (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
  // Quay lại từ link đặt lại mật khẩu: #...type=recovery (phải đọc trước khi supabase-js xoá hash)
  const recoveryLink = /type=recovery/.test(location.hash);
  // Phiên đăng nhập lưu bền trong localStorage, tự làm mới token → đăng nhập 1 lần, tới khi bấm Đăng xuất
  const sb = createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storage: window.localStorage } });
  const ev = emitter();
  let user = null;
  let dbChan = null, onlineChan = null, seenTimer = null;
  let dbStatus = 'INIT', rejoining = null;
  const urlCache = new Map();
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  // ── tải tệp lên Storage: ≤6 MB: XHR (có tiến độ); lớn hơn: TUS chia khúc 6 MB, thử lại từng khúc, nối tiếp được khi rớt mạng ──
  async function token() { const { data } = await sb.auth.getSession(); return data?.session?.access_token || null; }
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
  function xhr(method, url, headers, body, onUp) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest(); x.open(method, url); Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
      if (onUp) x.upload.onprogress = (e) => e.lengthComputable && onUp(e.loaded);
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x) : reject(Object.assign(new Error('HTTP ' + x.status + ' ' + (x.responseText || '').slice(0, 160)), { status: x.status })));
      x.onerror = () => reject(Object.assign(new Error('Mất kết nối khi tải lên'), { net: true })); x.send(body);
    });
  }
  async function tusUpload(path, file, ctype, tok, onProgress) {
    const b64 = (v) => btoa(unescape(encodeURIComponent(v)));
    const hdr = { Authorization: 'Bearer ' + tok, apikey: KEY, 'Tus-Resumable': '1.0.0' };
    const cr = await xhr('POST', `${URL_}/storage/v1/upload/resumable`, { ...hdr, 'Upload-Length': String(file.size), 'Upload-Metadata': `bucketName ${b64('chat')},objectName ${b64(path)},contentType ${b64(ctype)},cacheControl ${b64('3600')}`, 'x-upsert': 'false' }, null);
    const loc = cr.getResponseHeader('Location'); if (!loc) throw new Error('tus: không có Location');
    const CH = 6 * 1024 * 1024; let off = 0;
    while (off < file.size) {
      const chunk = file.slice(off, off + CH); let done = false, moved = false, lastErr;
      for (let a = 0; a < 5 && !done && !moved; a++) {
        try { await xhr('PATCH', loc, { ...hdr, 'Upload-Offset': String(off), 'Content-Type': 'application/offset+octet-stream' }, chunk, (n) => onProgress?.((off + n) / file.size)); done = true; }
        catch (e) {
          lastErr = e; await new Promise((r) => setTimeout(r, 600 * (a + 1)));
          try { // hỏi máy chủ đã nhận tới đâu để nối tiếp, không gửi lại từ đầu
            const so = Number((await xhr('HEAD', loc, hdr, null)).getResponseHeader('Upload-Offset'));
            if (so >= off + chunk.size) done = true; else if (so > off) { off = so; moved = true; }
          } catch { /* thử lại */ }
        }
      }
      if (moved) continue;
      if (!done) throw lastErr;
      off += chunk.size;
    }
    onProgress?.(1);
  }
  async function upload(path, file, ctype, onProgress) {
    const tok = await token();
    if (tok && typeof XMLHttpRequest !== 'undefined') {
      try {
        if (file.size > 6 * 1024 * 1024) return await tusUpload(path, file, ctype, tok, onProgress);
        if (onProgress) { await xhr('POST', `${URL_}/storage/v1/object/chat/${enc(path)}`, { Authorization: 'Bearer ' + tok, apikey: KEY, 'x-upsert': 'false', 'Content-Type': ctype, 'cache-control': 'max-age=3600' }, file, (n) => onProgress(n / file.size)); onProgress(1); return; }
      } catch (e) { if (e.status && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e; /* lỗi mạng/máy chủ: thử đường SDK */ }
    }
    ok(await sb.storage.from('chat').upload(path, file, { contentType: ctype }));
    onProgress?.(1);
  }

  // lần truy cập cuối: cập nhật khi mở app, quay lại tab, mỗi 60 giây khi đang mở, khi gửi tin, khi rời trang
  let seenAt = 0;
  function touchSeen(force) {
    if (!user) return;
    if (!force && Date.now() - seenAt < 20000) return;
    seenAt = Date.now(); sb.rpc('touch_last_seen').then(() => {}, () => {});
  }
  const onVisSeen = () => { if (document.visibilityState === 'visible') { touchSeen(true); try { onlineChan?.track({ at: Date.now() }); } catch {} } };
  document.addEventListener('visibilitychange', onVisSeen);
  window.addEventListener('focus', () => touchSeen());
  window.addEventListener('pageshow', () => touchSeen());
  window.addEventListener('pagehide', () => touchSeen(true));

  function openDbChannel() {
    dbStatus = 'INIT';
    dbChan = sb.channel('db-' + user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => ev.emit('message', p.new))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => ev.emit('message:update', p.new))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, (p) => ev.emit('call', p.new))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, () => ev.emit('contacts'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members' }, () => ev.emit('conversations'))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, () => ev.emit('conversations'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, (p) => ev.emit('reads', p.new))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (p) => p.new?.message_id && ev.emit('reaction', p.new))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_prefs' }, () => ev.emit('conversations'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes' }, (p) => p.new?.message_id && ev.emit('pollvote', p.new))
      .subscribe((st) => {
        const was = dbStatus; dbStatus = st;
        // nối lại sau khi rớt (mạng chập chờn, máy khoá, app chạy nền) → báo app tải bù tin bị lỡ
        if (st === 'SUBSCRIBED' && was && was !== 'SUBSCRIBED' && was !== 'INIT') ev.emit('resync', 'rejoined');
      });
  }
  async function startRealtime() {
    await sb.realtime.setAuth();
    openDbChannel();
    onlineChan = sb.channel('online', { config: { private: true, presence: { key: user.id } } });
    onlineChan.on('presence', { event: 'sync' }, () => ev.emit('presence', new Set(Object.keys(onlineChan.presenceState()))))
      .subscribe((s) => { if (s === 'SUBSCRIBED') onlineChan.track({ at: Date.now() }); });
    touchSeen();
    seenTimer = setInterval(() => { if (document.visibilityState === 'visible') touchSeen(); }, 60000);
  }
  // Đảm bảo kênh realtime còn sống: socket chết / kênh lỗi → nối lại ngay (không chờ backoff), kênh đã đóng → tạo lại.
  async function ensureRealtime(force) {
    if (!user) return false;
    if (rejoining) return rejoining;
    rejoining = (async () => {
      try {
        const sockOk = sb.realtime.isConnected();
        const st = dbChan?.state;
        if (!sockOk || force) {
          try { await sb.realtime.disconnect(); } catch { /* bỏ qua */ }
          try { sb.realtime.connect(); } catch { /* bỏ qua */ }
        }
        if (!dbChan || st === 'closed' || st === 'errored') {
          if (dbChan) { try { await sb.removeChannel(dbChan); } catch { /* bỏ qua */ } }
          dbChan = null;
          await sb.realtime.setAuth();
          openDbChannel();
        } else if ((!sockOk || force) && st !== 'joined') {
          try { dbChan.subscribe(); } catch { /* bỏ qua */ }
        }
        return true;
      } finally { rejoining = null; }
    })();
    return rejoining;
  }
  function realtimeHealthy() { return !!dbChan && dbChan.state === 'joined' && sb.realtime.isConnected(); }

  function stopRealtime() {
    clearInterval(seenTimer);
    sb.removeAllChannels();
    dbChan = onlineChan = null;
  }

  const api = {
    mode: 'supabase',
    touchSeen: (f) => touchSeen(f),
    on: ev.on,
    iceServers,
    async init() {
      const { data } = await sb.auth.getSession();
      user = data.session?.user || null;
      if (user) await startRealtime();
      sb.auth.onAuthStateChange((event, session) => {
        const nu = session?.user || null;
        if ((nu?.id || null) !== (user?.id || null)) {
          if (user) stopRealtime();
          user = nu;
          if (user) startRealtime();
          ev.emit('auth', user);
        } else if (event === 'TOKEN_REFRESHED') sb.realtime.setAuth();
        if (event === 'PASSWORD_RECOVERY') { api.recovery = true; ev.emit('recovery'); }
      });
      return user;
    },
    recovery: recoveryLink,
    get uid() { return user?.id || null; },
    get email() { return user?.email || ''; },
    get phone() { return user?.phone ? '+' + String(user.phone).replace(/^\+/, '') : ''; },
    async sendOtp(email) { ok(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } })); },
    async verifyOtp(email, token) { ok(await sb.auth.verifyOtp({ email, token, type: 'email' })); },
    // Google chỉ hiện khi đã bật provider trên Supabase
    async providers() {
      try { const r = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } }); const j = await r.json(); return { google: !!j.external?.google }; } catch { return { google: false }; }
    },
    async signInGoogle() { ok(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })); },
    // id = { kind: 'email'|'phone', value } (số điện thoại E.164; không gửi SMS — sms.enable_confirmations=false)
    async signUpPassword(id, password, name) {
      if (typeof id === 'string') id = { kind: 'email', value: id };
      const cred = id.kind === 'phone' ? { phone: id.value } : { email: id.value, options: { emailRedirectTo: location.origin + location.pathname } };
      const d = ok(await sb.auth.signUp({ ...cred, password, options: { ...cred.options, data: { full_name: name } } }));
      if (!d.session) throw new Error('confirm_required');
    },
    async signInPassword(id, password) {
      if (typeof id === 'string') id = { kind: 'email', value: id };
      ok(await sb.auth.signInWithPassword(id.kind === 'phone' ? { phone: id.value, password } : { email: id.value, password }));
    },
    async setPhone(phone) { const d = ok(await sb.auth.updateUser({ phone })); if (d?.user) user = d.user; },
    async sendReset(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
    async updatePassword(password) { ok(await sb.auth.updateUser({ password })); api.recovery = false; },
    async signOut() { await sb.auth.signOut(); },

    async presence(ids) { return ids.length ? ok(await sb.rpc('get_presence', { ids })) : []; },
    async me() { return ok(await sb.from('profiles').select(PCOLS).eq('id', user.id).single()); },
    async updateProfile(patch) { return ok(await sb.from('profiles').update(patch).eq('id', user.id).select(PCOLS).single()); },
    async uploadAvatar(file) {
      const path = `${user.id}/avatar-${Date.now()}.${extOf(file.name, file.type)}`;
      ok(await sb.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: true }));
      return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    },
    async profiles(ids) {
      if (!ids.length) return [];
      const rows = ok(await sb.from('profiles').select(PCOLS).in('id', ids));
      // trạng thái truy cập qua RPC (ẩn nếu người đó tắt "Hiện trạng thái truy cập")
      try { const pr = ok(await sb.rpc('get_presence', { ids })); const map = new Map((pr || []).map((x) => [x.id, x])); rows.forEach((r) => { const x = map.get(r.id); if (x) { r.last_seen = x.last_seen; r.last_msg_at = x.last_msg_at; r.show_activity = x.show_activity; } }); } catch { /* bản cũ */ }
      return rows;
    },
    async myInviteCode() { return ok(await sb.rpc('my_invite_code')); },
    async resetInviteCode() { return ok(await sb.rpc('reset_invite_code')); },
    async inviteInfo(code) { return (ok(await sb.rpc('invite_info', { code })) || [])[0] || null; },
    async acceptInvite(code) { return ok(await sb.rpc('accept_invite', { code })); },
    async friendPhones() { return new Map(ok(await sb.rpc('friend_phones')).map((r) => [r.id, r.phone])); },
    async findUsers(q) { return ok(await sb.rpc('find_users', { q })); },

    async listContacts() {
      const rows = ok(await sb.from('contacts').select('*').order('updated_at', { ascending: false }));
      const ids = [...new Set(rows.map((r) => (r.requester_id === user.id ? r.addressee_id : r.requester_id)))];
      const [plist, phones] = await Promise.all([api.profiles(ids), api.friendPhones().catch(() => new Map())]);
      const profs = new Map(plist.map((p) => [p.id, p]));
      return rows.map((r) => { const other = r.requester_id === user.id ? r.addressee_id : r.requester_id; return { ...r, incoming: r.addressee_id === user.id, profile: profs.get(other), phone: r.status === 'accepted' ? phones.get(other) || null : null }; });
    },
    async requestContact(uid) { ok(await sb.from('contacts').insert({ requester_id: user.id, addressee_id: uid })); },
    async respondContact(id, accept) {
      if (accept) ok(await sb.from('contacts').update({ status: 'accepted', updated_at: new Date().toISOString() }).eq('id', id));
      else ok(await sb.from('contacts').delete().eq('id', id));
    },

    async listConversations() { return ok(await sb.rpc('list_conversations')); },
    async getOrCreateDirect(other) { return ok(await sb.rpc('get_or_create_direct', { other })); },
    async createGroup(title, ids) { return ok(await sb.rpc('create_group', { p_title: title, member_ids: ids })); },
    async addMembers(conv, ids) { return ok(await sb.rpc('add_group_members', { conv, member_ids: ids })); },
    async leaveGroup(conv) { ok(await sb.from('conversation_members').delete().eq('conversation_id', conv).eq('user_id', user.id)); },

    ensureRealtime: (force) => ensureRealtime(force),
    realtimeHealthy: () => realtimeHealthy(),
    // tin mới hơn mốc created_at (tải bù tin bị lỡ khi mất kết nối realtime)
    async messagesSince(conv, since) {
      let q = sb.from('messages').select('*').eq('conversation_id', conv).order('created_at', { ascending: true }).limit(200);
      if (since) q = q.gt('created_at', since);
      else q = q.order('created_at', { ascending: false });
      const rows = ok(await q);
      return since ? rows : rows.reverse();
    },
    async listMessages(conv, before) {
      let q = sb.from('messages').select('*').eq('conversation_id', conv).order('created_at', { ascending: false }).limit(60);
      if (before) q = q.lt('created_at', before);
      return ok(await q).reverse();
    },
    primeUrl(path, url) { if (path && url) urlCache.set(path, { url, exp: Date.now() + 3500e3 }); },
    async sendMessage(conv, { type = 'text', body = null, file = null, thumb = null, meta = null, reply_to = null, extra = {}, effect = null, onProgress = null }) {
      let attachment = null;
      if (file) {
        // Tệp gửi lên NGUYÊN BẢN (không nén). Ảnh thu nhỏ (nếu có) lưu cạnh: <đường dẫn>.t.webp
        const path = `conv/${conv}/${user.id}/${Date.now()}-${rid().slice(0, 8)}.${extOf(file.name, file.type)}`;
        const ctype = file.type || 'application/octet-stream';
        let hasThumb = false;
        const up = thumb ? Promise.resolve(thumb).then(async (t) => { if (t) { await upload(path + '.t.webp', t, t.type || 'image/webp'); hasThumb = true; } }).catch(() => {}) : Promise.resolve();
        await upload(path, file, ctype, onProgress); await up;
        extra = (await Promise.resolve(extra).catch(() => ({}))) || {};
        attachment = { path, name: file.name || path.split('/').pop(), size: file.size, mime: file.type, ...extra, ...(hasThumb ? { thumb: true } : {}) };
      }
      const row = ok(await sb.from('messages').insert({ conversation_id: conv, sender_id: user.id, type, body, attachment, meta, reply_to, ...(effect ? { effect } : {}) }).select().single());
      touchSeen(true); return row;
    },
    async recall(id) { ok(await sb.rpc('recall_message', { msg: id })); },
    // ── kiểu Zalo (006) ──
    // ── thông báo đẩy (008) ──
    async registerPush({ endpoint, p256dh, auth, ua }) { ok(await sb.rpc('register_push', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_ua: ua || null })); },
    async unregisterPush(endpoint) { ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
    async registerNativePush({ platform, token, deviceName, appVersion }) { ok(await sb.rpc('register_native_push', { p_platform: platform, p_token: token, p_device_name: deviceName || null, p_app_version: appVersion || null })); },
    async unregisterNativePush(token) { ok(await sb.from('native_push_tokens').delete().eq('token', token)); },
    async pushDevices() { return ok(await sb.from('push_subscriptions').select('id,endpoint,user_agent,created_at,last_ok_at').order('created_at', { ascending: false })); },
    async getNotifySettings() { const r = ok(await sb.from('notification_settings').select('enabled,preview,sound,calls,groups').maybeSingle()); return { enabled: true, preview: true, sound: true, calls: true, groups: true, ...(r || {}) }; },
    async setNotifySettings(patch) { ok(await sb.from('notification_settings').upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })); },
    // ── Trợ lý Pi AI: khoá Gemini nằm ở Edge Function pichat-ai, trình duyệt chỉ gọi hàm bằng phiên đăng nhập ──
    async aiStatus() { try { const { data, error } = await sb.rpc('pichat_ai_status'); if (error) return { allowed: false }; return data || { allowed: false }; } catch { return { allowed: false }; } },
    async aiStream(body, { onText, signal } = {}) {
      const tok = await token();
      const r = await fetch(`${URL_}/functions/v1/pichat-ai`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, apikey: KEY }, body: JSON.stringify(body) });
      const ct = r.headers.get('content-type') || '';
      if (!r.ok || !ct.includes('text/event-stream')) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.message || 'AI đang bận, thử lại sau nhé.'), { status: r.status, code: j.error }); }
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', model = '', out = '';
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 2);
          if (!line.startsWith('data:')) continue;
          let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
          if (j.t) { out += j.t; onText?.(j.t, out); } else if (j.error) throw Object.assign(new Error(j.message || 'AI lỗi'), { code: j.error }); else if (j.done) model = j.model || '';
        }
      }
      return { text: out, model };
    },
    aiShortcutUrl: `${URL_}/functions/v1/pichat-ai-shortcut`,
    async aiTokens() { return ok(await sb.from('pichat_ai_tokens').select('id,label,created_at,last_used_at,revoked_at').order('created_at', { ascending: false }).limit(20)); },
    async aiTokenCreate(label) { return ok(await sb.rpc('pichat_ai_token_create', { p_label: label || 'iPhone' })); },
    async aiTokenRevoke(id) { return ok(await sb.rpc('pichat_ai_token_revoke', { p_id: id })); },
    async aiChatHistory() { return ok(await sb.from('pichat_ai_chat').select('id,role,content,created_at').order('created_at', { ascending: false }).limit(60)).reverse(); },
    async aiChatAdd(role, content) { return ok(await sb.from('pichat_ai_chat').insert({ user_id: user.id, role, content }).select('id,role,content,created_at').single()); },
    async aiChatClear() { ok(await sb.from('pichat_ai_chat').delete().eq('user_id', user.id)); },
    async testPush() { const { data, error } = await sb.functions.invoke('pichat-push', { body: { type: 'test' } }); if (error) throw error; return data; },
    // ── bình chọn (007) ──
    async votePoll(msg, opts) { ok(await sb.rpc('vote_poll', { msg, opts })); },
    async closePoll(msg) { ok(await sb.rpc('close_poll', { msg })); },
    async pollVotes(conv, ids) {
      if (!ids.length) return [];
      return ok(await sb.from('poll_votes').select('message_id,user_id,options').eq('conversation_id', conv).in('message_id', ids.slice(-100)));
    },
    async react(msg, emoji) { ok(await sb.rpc('react_message', { msg, emoji })); },
    async reactions(conv, ids) {
      if (!ids.length) return [];
      return ok(await sb.from('message_reactions').select('message_id,user_id,emoji').eq('conversation_id', conv).in('message_id', ids.slice(-150)).not('emoji', 'is', null));
    },
    async hideMessage(m) { ok(await sb.from('message_user_state').upsert({ user_id: user.id, message_id: m.id, conversation_id: m.conversation_id, hidden_at: new Date().toISOString() }, { onConflict: 'user_id,message_id' })); },
    async starMessage(m, on) { ok(await sb.from('message_user_state').upsert({ user_id: user.id, message_id: m.id, conversation_id: m.conversation_id, starred_at: on ? new Date().toISOString() : null }, { onConflict: 'user_id,message_id' })); },
    async starredIds(conv) { return ok(await sb.from('message_user_state').select('message_id').eq('user_id', user.id).eq('conversation_id', conv).not('starred_at', 'is', null)).map((r) => r.message_id); },
    async pinMessage(msg, pin) { ok(await sb.rpc('pin_message', { msg, pin })); },
    async pinnedMessages(conv) { return ok(await sb.from('messages').select('*').eq('conversation_id', conv).not('pinned_at', 'is', null).order('pinned_at', { ascending: false }).limit(3)); },
    async setConvPrefs(conv, patch) { ok(await sb.from('conversation_prefs').upsert({ user_id: user.id, conversation_id: conv, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id,conversation_id' })); },
    async hasPin() { return !!ok(await sb.rpc('has_hidden_pin')); },
    async setPin(new_pin, old_pin = null) { return !!ok(await sb.rpc('set_hidden_pin', { new_pin, old_pin })); },
    async verifyPin(pin) { return !!ok(await sb.rpc('verify_hidden_pin', { pin })); },
    async resetPin() { return ok(await sb.rpc('reset_hidden_pin')); },
    async getOrCreateSelf() { return ok(await sb.rpc('get_or_create_self')); },
    async searchMessages(q, kind = 'text') {
      const like = '%' + q.replace(/[%_\\]/g, '') + '%';
      let x = sb.from('messages').select('*').is('recalled_at', null).order('created_at', { ascending: false }).limit(30);
      x = kind === 'file' ? x.eq('type', 'file').ilike('attachment->>name', like) : x.eq('type', 'text').ilike('body', like);
      return ok(await x);
    },
    async forward(m, conv) {
      let attachment = m.attachment || null;
      if (attachment?.path) {
        const to = `conv/${conv}/${user.id}/${Date.now()}-${rid().slice(0, 8)}.${extOf(attachment.name, attachment.mime)}`;
        ok(await sb.storage.from('chat').copy(attachment.path, to));
        attachment = { ...attachment, path: to };
      }
      return ok(await sb.from('messages').insert({ conversation_id: conv, sender_id: user.id, type: m.type, body: m.body, attachment, meta: { ...(m.meta || {}), forwarded: true, mentions: undefined } }).select().single());
    },
    async mark(conv, seen) { await sb.rpc('mark_conversation', { conv, seen }); },
    async reads(conv) { return ok(await sb.from('message_reads').select('*').eq('conversation_id', conv)); },
    async retentionDays() { return Number(ok(await sb.rpc('app_retention_days'))) || 90; },
    async fileUrl(path) {
      if (!path) throw new Error('File đã hết hạn');
      const c = urlCache.get(path);
      if (c && c.exp > Date.now()) return c.url;
      const d = ok(await sb.storage.from('chat').createSignedUrl(path, 3600));
      urlCache.set(path, { url: d.signedUrl, exp: Date.now() + 3500e3 });
      return d.signedUrl;
    },

    // gõ phím: kênh private conv:<id>
    openTyping(conv) {
      const ch = sb.channel('conv:' + conv, { config: { private: true, broadcast: { self: false } } });
      ch.on('broadcast', { event: 'typing' }, ({ payload }) => ev.emit('typing', { conv, uid: payload.uid }));
      ch.subscribe();
      return { typing: () => ch.send({ type: 'broadcast', event: 'typing', payload: { uid: user.id } }), close: () => sb.removeChannel(ch) };
    },

    // cuộc gọi
    async startCall(conv, callee, kind) { return ok(await sb.from('calls').insert({ conversation_id: conv, caller_id: user.id, callee_id: callee, kind }).select().single()); },
    async updateCall(id, patch) { return ok(await sb.from('calls').update(patch).eq('id', id).select().single()); },
    // cuộc gọi đang đổ chuông tới tôi (mở app từ thông báo / từ nền: bắt kịp cuộc gọi đã lỡ sự kiện realtime)
    async ringingCalls(sinceMs = 40000) { return ok(await sb.from('calls').select('*').eq('callee_id', user.id).eq('status', 'ringing').gte('created_at', new Date(Date.now() - sinceMs).toISOString())); },
    async getCall(id) { return ok(await sb.from('calls').select('*').eq('id', id).single()); },
    joinCall(callId, onSignal) {
      return new Promise((resolve) => {
        const ch = sb.channel('call:' + callId, { config: { private: true, broadcast: { self: false, ack: true } } });
        ch.on('broadcast', { event: 'sig' }, ({ payload }) => onSignal(payload));
        let done = false;
        const handle = { send: (data) => ch.send({ type: 'broadcast', event: 'sig', payload: { from: user.id, ...data } }), leave: () => sb.removeChannel(ch) };
        ch.subscribe((s) => { if (s === 'SUBSCRIBED' && !done) { done = true; resolve(handle); } });
        setTimeout(() => { if (!done) { done = true; resolve(handle); } }, 8000);
      });
    },
  };
  return api;
}
