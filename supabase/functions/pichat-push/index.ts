// PiChat — gửi Web Push (VAPID) và FCM HTTP v1 (Android native) khi có tin nhắn mới / cuộc gọi đến / cuộc gọi nhỡ.
// Gọi bởi trigger Postgres (pg_net) với header x-pichat-secret, hoặc bởi người dùng đã đăng nhập (type 'test' → gửi thử tới thiết bị của chính họ).
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const SECRET = env('PICHAT_PUSH_WEBHOOK_SECRET');
webpush.setVapidDetails(env('PICHAT_VAPID_SUBJECT') || 'https://giaangroup-ui.github.io/pichat/', env('PICHAT_VAPID_PUBLIC_KEY'), env('PICHAT_VAPID_PRIVATE_KEY'));
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const DEF = { enabled: true, preview: true, sound: true, calls: true, groups: true };
type Payload = {
  title: string; body: string; tag: string; url: string; kind: string; sound: boolean;
  conv?: string; callId?: string; level?: string; callerName?: string; callKind?: string;
};

// ── FCM HTTP v1 (OAuth2 JWT RS256 bằng Web Crypto, không cần thư viện ngoài) ──
type FcmSa = { client_email: string; private_key: string; project_id: string };
let fcmSaCache: FcmSa | null = null;
let fcmKeyCache: CryptoKey | null = null;
let fcmTokenCache: { token: string; exp: number } | null = null;

let fcmSaLoading: Promise<FcmSa | null> | null = null;

function parseFcmSa(raw: string): FcmSa | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.startsWith('{') ? raw : atob(raw));
    if (parsed?.client_email && parsed?.private_key && parsed?.project_id) {
      return { client_email: parsed.client_email, private_key: parsed.private_key, project_id: parsed.project_id };
    }
  } catch {
    console.error('FCM: cấu hình Firebase không hợp lệ.');
  }
  return null;
}

async function loadFcmSa(): Promise<FcmSa | null> {
  const fromEnv = env('FIREBASE_SERVICE_ACCOUNT_JSON').trim();
  if (fromEnv) return parseFcmSa(fromEnv);
  const { data, error } = await db.rpc('pichat_get_firebase_secret');
  if (error) {
    console.error('FCM: không đọc được cấu hình Firebase từ kho riêng tư.', error.code ?? '');
    return null;
  }
  return parseFcmSa(typeof data === 'string' ? data.trim() : '');
}

async function getFcmSa(): Promise<FcmSa | null> {
  if (fcmSaCache) return fcmSaCache;
  if (!fcmSaLoading) {
    fcmSaLoading = loadFcmSa().then((sa) => {
      if (sa) fcmSaCache = sa;
      return sa;
    }).finally(() => { fcmSaLoading = null; });
  }
  return fcmSaLoading;
}

const b64url = (input: Uint8Array | string) => {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  if (fcmKeyCache) return fcmKeyCache;
  const body = pem.replace(/-----BEGIN [A-Z ]+-----/g, '').replace(/-----END [A-Z ]+-----/g, '').replace(/\s+/g, '');
  const raw = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  fcmKeyCache = await crypto.subtle.importKey('pkcs8', raw.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  return fcmKeyCache;
}

async function getFcmAccessToken(sa: FcmSa): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (fcmTokenCache && fcmTokenCache.exp > now + 60) return fcmTokenCache.token;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await importPrivateKey(sa.private_key);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput)));
  const assertion = `${signingInput}.${b64url(sig)}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.access_token) throw new Error('FCM OAuth failed: ' + (data.error_description || data.error || resp.status));
  fcmTokenCache = { token: data.access_token, exp: now + Number(data.expires_in || 3600) };
  return data.access_token;
}

function snippet(m: any): string {
  switch (m.type) {
    case 'image': return '[Hình ảnh]';
    case 'sticker': return '[Sticker]';
    case 'voice': return '[Tin nhắn thoại]';
    case 'file': {
      const a = m.attachment || {};
      if (/^video\//.test(a.mime || '') || /\.(mp4|m4v|webm|mov|ogv|3gp|mkv|avi)$/i.test(a.name || '')) {
        const d = Number(a.duration);
        if (!Number.isFinite(d) || d <= 0) return '[Video]';
        const t = Math.round(d), hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60, p2 = (n: number) => String(n).padStart(2, '0');
        return `[Video] ${hh ? hh + ':' + p2(mm) : mm}:${p2(ss)}`;
      }
      return `[File] ${a.name ?? ''}`.trim();
    }
    case 'poll': return `[Bình chọn] ${m.body ?? ''}`;
    case 'reminder': return `[Nhắc hẹn] ${m.body ?? ''}`;
    case 'note': return `[Ghi chú] ${m.body ?? ''}`;
    default: return m.meta?.contact ? '[Danh thiếp]' : (m.body ?? '');
  }
}
const cut = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

async function sendFcm(userIds: string[], build: (uid: string) => Payload | null, ttl: number) {
  const sa = await getFcmSa();
  const out = { configured: !!sa, recipients: 0, sent: 0, failed: 0, removed: 0, statuses: [] as number[], errors: [] as string[] };
  if (!sa || !userIds.length) return out;
  const { data: toks } = await db.from('native_push_tokens').select('id,user_id,platform,token').in('user_id', userIds);
  if (!toks?.length) return out;
  let accessToken: string;
  try { accessToken = await getFcmAccessToken(sa); }
  catch (e: any) { out.failed = toks.length; out.errors.push(String(e?.message ?? e).slice(0, 140)); return out; }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const seen = new Set<string>();
  const jobs: Promise<void>[] = [];
  for (const t of toks) {
    const p = build(t.user_id); if (!p) continue;
    if (!seen.has(t.user_id)) { seen.add(t.user_id); out.recipients++; }
    // data-only ưu tiên cao: Android gọi thẳng PiChatMessagingService.onMessageReceived kể cả khi app đã đóng / máy khoá → mở full-screen call / chuông lặp
    const data: Record<string, string> = {
      kind: p.kind,
      title: p.title,
      body: p.body,
      tag: p.tag,
      url: p.url,
      sound: p.sound ? '1' : '0',
      level: p.level || 'yellow',
      ts: String(Date.now()),
    };
    if (p.conv) data.conv = p.conv;
    if (p.callId) data.callId = p.callId;
    if (p.callerName) data.callerName = p.callerName;
    if (p.callKind) data.callKind = p.callKind;

    const fcmMsg: any = {
      message: {
        token: t.token,
        data,
        android: {
          priority: 'HIGH',
          ttl: `${Math.max(10, Math.min(ttl, 2419200))}s`,
        },
      },
    };
    jobs.push(fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(fcmMsg),
    }).then(async (r) => {
      out.statuses.push(r.status);
      if (r.ok) {
        out.sent++;
        await db.from('native_push_tokens').update({ last_ok_at: new Date().toISOString() }).eq('id', t.id);
      } else {
        const txt = await r.text();
        const dead = r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT|Requested entity was not found/i.test(txt);
        if (dead) { out.removed++; await db.from('native_push_tokens').delete().eq('id', t.id); }
        else { out.failed++; out.errors.push(`${r.status} ${txt.slice(0, 120)}`); }
      }
    }).catch((e: any) => { out.failed++; out.errors.push(String(e?.message ?? e).slice(0, 120)); }));
  }
  await Promise.all(jobs);
  return out;
}

async function sendTo(userIds: string[], build: (uid: string) => Payload | null, ttl: number, urgency: 'high' | 'normal', nativeOnly = false) {
  const out = { recipients: 0, sent: 0, failed: 0, removed: 0, statuses: [] as number[], errors: [] as string[], fcm: { configured: false, recipients: 0, sent: 0, failed: 0, removed: 0, statuses: [] as number[], errors: [] as string[] } };
  if (!userIds.length) return out;
  const fcmP = sendFcm(userIds, build, ttl);
  if (!nativeOnly) {
    const { data: subs } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,created_at,last_ok_at').in('user_id', userIds);
    const jobs: Promise<void>[] = [];
    const seen = new Set<string>();
    for (const s of subs ?? []) {
      const p = build(s.user_id); if (!p) continue;
      if (!seen.has(s.user_id)) { seen.add(s.user_id); out.recipients++; }
      jobs.push(webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: ttl, urgency, topic: p.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) })
        .then(async (r: any) => { out.sent++; out.statuses.push(r?.statusCode ?? 0); await db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', s.id); })
        .catch(async (e: any) => {
          const code = e?.statusCode;
          const young = !s.last_ok_at && Date.now() - new Date(s.created_at).getTime() < 15 * 60e3;
          if (code === 410 || (code === 404 && !young)) { out.removed++; await db.from('push_subscriptions').delete().eq('id', s.id); }
          else { out.failed++; if (code) out.statuses.push(code); out.errors.push(`${code ?? ''} ${String(e?.body ?? e?.message ?? e).slice(0, 120)}`); }
        }));
    }
    await Promise.all(jobs);
  }
  out.fcm = await fcmP;
  if (out.fcm.sent > 0) {
    out.sent += out.fcm.sent;
    out.recipients = Math.max(out.recipients, out.fcm.recipients);
  }
  return out;
}

async function settingsOf(ids: string[]) {
  const { data } = await db.from('notification_settings').select('*').in('user_id', ids);
  const map = new Map<string, typeof DEF>(); (data ?? []).forEach((r: any) => map.set(r.user_id, r));
  return (u: string) => map.get(u) ?? DEF;
}

async function onMessage(id: string) {
  const { data: m } = await db.from('messages').select('id,conversation_id,sender_id,type,body,meta,attachment,recalled_at').eq('id', id).maybeSingle();
  if (!m || m.recalled_at || ['system', 'call_log'].includes(m.type)) return { skipped: 'not notifiable' };
  const [{ data: conv }, { data: mem }, { data: sender }] = await Promise.all([
    db.from('conversations').select('id,type,title').eq('id', m.conversation_id).single(),
    db.from('conversation_members').select('user_id').eq('conversation_id', m.conversation_id),
    db.from('profiles').select('display_name').eq('id', m.sender_id).single(),
  ]);
  const others = (mem ?? []).map((x: any) => x.user_id).filter((u: string) => u !== m.sender_id);
  if (!others.length) return { skipped: 'no recipients' };
  const { data: prefs } = await db.from('conversation_prefs').select('user_id,muted_until,hidden').eq('conversation_id', m.conversation_id).in('user_id', others);
  const pref = new Map((prefs ?? []).map((p: any) => [p.user_id, p]));
  const set = await settingsOf(others);
  const mentions = new Set<string>((m.meta?.mentions ?? []).map((x: any) => x.id));
  const group = conv?.type === 'group';
  const name = sender?.display_name ?? 'Ai đó';
  const now = Date.now();
  return sendTo(others, (u) => {
    const s = set(u); const p: any = pref.get(u);
    const tagged = mentions.has(u) || mentions.has('all');
    if (!s.enabled) return null;
    if (group && !s.groups && !tagged) return null;
    if (p?.muted_until && new Date(p.muted_until).getTime() > now && !tagged) return null;
    const show = s.preview && !p?.hidden;
    const text = cut(snippet(m));
    const urgent = tagged || m.meta?.priority === 'urgent';
    return {
      kind: 'message', conv: m.conversation_id, tag: 'c-' + m.conversation_id, url: './#/c/' + m.conversation_id, sound: s.sound, level: urgent ? 'red' : 'yellow',
      title: show ? (group ? (conv?.title || 'Nhóm') : name) : 'PiChat',
      body: show ? `${tagged ? '[Nhắc đến bạn] ' : ''}${group ? name + ': ' : ''}${text}` : 'Bạn có tin nhắn mới',
    };
  }, 86400, 'high');
}

const kindVi = (k: string) => (k === 'video' ? 'video' : 'thoại');
async function onCall(id: string) {
  const { data: c } = await db.from('calls').select('id,conversation_id,caller_id,callee_id,kind,status').eq('id', id).maybeSingle();
  if (!c || c.status !== 'ringing') return { skipped: 'not ringing' };
  const { data: caller } = await db.from('profiles').select('display_name').eq('id', c.caller_id).single();
  const set = await settingsOf([c.callee_id]);
  const callerName = caller?.display_name ?? 'Ai đó';
  return sendTo([c.callee_id], (u) => (set(u).calls ? {
    kind: 'call', conv: c.conversation_id, callId: c.id, callerName, callKind: c.kind, tag: 'call-' + c.id, url: `./?call=${c.id}#/c/${c.conversation_id}`, sound: true, level: 'red',
    title: `📞 ${callerName} đang gọi ${kindVi(c.kind)}`, body: 'Chạm để mở PiChat và trả lời cuộc gọi',
  } : null), 40, 'high');
}

// cuộc gọi nhỡ: người gọi huỷ khi chưa nghe máy, hoặc hết giờ chuông. Cùng tag với thông báo đang gọi → thay thế nó.
async function onMissed(id: string) {
  const { data: c } = await db.from('calls').select('id,conversation_id,caller_id,callee_id,kind,status,created_at').eq('id', id).maybeSingle();
  if (!c || !['missed', 'cancelled'].includes(c.status)) return { skipped: 'not missed' };
  const { data: caller } = await db.from('profiles').select('display_name').eq('id', c.caller_id).single();
  const set = await settingsOf([c.callee_id]);
  const at = new Date(c.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
  return sendTo([c.callee_id], (u) => (set(u).calls ? {
    kind: 'missed', conv: c.conversation_id, callId: c.id, callerName: caller?.display_name ?? 'Ai đó', callKind: c.kind, tag: 'call-' + c.id, url: `./?call=${c.id}#/c/${c.conversation_id}`, sound: true, level: 'red',
    title: `Cuộc gọi nhỡ từ ${caller?.display_name ?? 'ai đó'}`, body: `Cuộc gọi ${kindVi(c.kind)} lúc ${at} (giờ Việt Nam) — chạm để mở trò chuyện`,
  } : null), 86400, 'high');
}

// cuộc gọi đã được nghe / từ chối / kết thúc trên thiết bị khác → chỉ gửi FCM data để app Android tắt chuông ngay (không gửi Web Push để tránh iOS hiện thông báo trống)
async function onCallEnd(id: string) {
  const { data: c } = await db.from('calls').select('id,conversation_id,callee_id,status').eq('id', id).maybeSingle();
  if (!c || !['accepted', 'declined', 'ended'].includes(c.status)) return { skipped: 'not ended' };
  return sendTo([c.callee_id], () => ({
    kind: 'call_end', conv: c.conversation_id, callId: c.id, tag: 'call-' + c.id, url: `./#/c/${c.conversation_id}`, sound: false, level: 'green',
    title: 'PiChat', body: '',
  }), 30, 'high', true);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (SECRET && req.headers.get('x-pichat-secret') === SECRET) {
      if (body.type === 'message' && body.id) return json(await onMessage(body.id));
      if (body.type === 'call' && body.id) return json(await onCall(body.id));
      if (body.type === 'missed' && body.id) return json(await onMissed(body.id));
      if (body.type === 'call_end' && body.id) return json(await onCallEnd(body.id));
      return json({ error: 'bad type' }, 400);
    }
    // người dùng đăng nhập: chỉ gửi thử tới thiết bị của chính mình
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!u?.user) return json({ error: 'unauthorized' }, 401);
    if (body.type !== 'test') return json({ error: 'forbidden' }, 403);
    const r = await sendTo([u.user.id], () => ({ kind: 'test', tag: 'test', url: './', sound: true, title: 'PiChat', body: 'Thông báo thử — thiết bị này đã nhận được tin nhắn mới 🎉' }), 600, 'high');
    return json(r);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
