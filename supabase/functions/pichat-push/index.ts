// PiChat — gửi Web Push khi có tin nhắn mới / cuộc gọi đến.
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
type Payload = { title: string; body: string; tag: string; url: string; kind: string; sound: boolean; conv?: string; callId?: string; level?: string };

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

async function sendTo(userIds: string[], build: (uid: string) => Payload | null, ttl: number, urgency: 'high' | 'normal') {
  const out = { recipients: 0, sent: 0, failed: 0, removed: 0, statuses: [] as number[], errors: [] as string[] };
  if (!userIds.length) return out;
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
        // 410 = thiết bị đã huỷ đăng ký → xoá. 404 có thể xảy ra vài phút đầu sau khi đăng ký (FCM chưa đồng bộ) → chỉ xoá khi đăng ký đã cũ
        const young = !s.last_ok_at && Date.now() - new Date(s.created_at).getTime() < 15 * 60e3;
        if (code === 410 || (code === 404 && !young)) { out.removed++; await db.from('push_subscriptions').delete().eq('id', s.id); }
        else { out.failed++; if (code) out.statuses.push(code); out.errors.push(`${code ?? ''} ${String(e?.body ?? e?.message ?? e).slice(0, 120)}`); }
      }));
  }
  await Promise.all(jobs);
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
  return sendTo([c.callee_id], (u) => (set(u).calls ? {
    kind: 'call', conv: c.conversation_id, callId: c.id, tag: 'call-' + c.id, url: `./?call=${c.id}#/c/${c.conversation_id}`, sound: true, level: 'red',
    title: `📞 ${caller?.display_name ?? 'Ai đó'} đang gọi ${kindVi(c.kind)}`, body: 'Chạm để mở PiChat và trả lời cuộc gọi',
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
    kind: 'missed', conv: c.conversation_id, callId: c.id, tag: 'call-' + c.id, url: `./?call=${c.id}#/c/${c.conversation_id}`, sound: true, level: 'red',
    title: `Cuộc gọi nhỡ từ ${caller?.display_name ?? 'ai đó'}`, body: `Cuộc gọi ${kindVi(c.kind)} lúc ${at} (giờ Việt Nam) — chạm để mở trò chuyện`,
  } : null), 86400, 'high');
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
