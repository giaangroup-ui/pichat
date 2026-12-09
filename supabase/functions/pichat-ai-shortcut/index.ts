// PiChat — Phím tắt iOS "Pi AI": gọi AI từ ngoài app bằng TOKEN CÁ NHÂN (không có JWT Supabase).
// verify_jwt TẮT (deploy --no-verify-jwt). Token dạng pcs_…; DB chỉ lưu SHA-256. Token sai/đã thu hồi → 401; chủ không còn trong allowlist → 403; dùng chung 30 lượt/giờ với pichat-ai → 429.
// Trả JSON (không stream, để Phím tắt đọc dễ): { ok, text, notice, model, remaining }. Khi lỗi, `text` = chữ gốc (để clipboard không bị mất) và `notice` = thông báo tiếng Việt.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { env, CORS, json, LIMIT, buildRequest, modeOf, openAny, busyMsg, limitMsg, readGemini } from '../_shared/ai.ts';

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method', notice: 'Chỉ nhận POST' }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* thân rỗng */ }
  const echo = typeof b.text === 'string' ? b.text : '';
  const fail = (status: number, error: string, notice: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) => json({ ok: false, error, notice, text: echo, ...extra }, status, headers);

  const m = /^Bearer\s+(pcs_[A-Za-z0-9]{32,80})\s*$/.exec(req.headers.get('Authorization') || '') || /^(pcs_[A-Za-z0-9]{32,80})$/.exec((req.headers.get('x-pichat-token') || '').trim());
  if (!m) return fail(401, 'unauthenticated', 'Token Phím tắt thiếu hoặc sai. Vào PiChat → Cá nhân → Phím tắt Pi AI để tạo token mới.');
  const mode = modeOf(b.mode);
  const built = buildRequest({ ...b, mode });
  if (typeof built === 'string') return fail(400, 'bad_request', built === 'Chưa có nội dung' ? 'Chưa có chữ nào. Hãy bôi đen chữ trước khi chia sẻ.' : built);

  const { data: take, error: te } = await db.rpc('pichat_ai_shortcut_take', { p_hash: await sha256(m[1]), p_kind: 'shortcut:' + mode, p_limit: LIMIT });
  if (te) return fail(500, 'server', 'Không kiểm tra được token, thử lại sau.');
  if (!take?.ok) {
    if (take?.reason === 'forbidden') return fail(403, 'forbidden', 'Tính năng AI chỉ dành cho chủ dự án.');
    if (take?.reason === 'rate_limited') return fail(429, 'rate_limited', limitMsg(take.retry_after), { retry_after: take.retry_after }, { 'Retry-After': String(take.retry_after || 60) });
    return fail(401, 'unauthenticated', 'Token Phím tắt sai hoặc đã bị thu hồi. Tạo token mới trong PiChat.');
  }
  if (!env('GEMINI_API_KEY')) return fail(503, 'unavailable', 'AI chưa được cấu hình.');

  const { up, used, lastStatus } = await openAny(built);
  if (!up) return fail(503, lastStatus === 429 ? 'busy' : 'unavailable', busyMsg(lastStatus));
  let text = '';
  try { text = (await readGemini(up, () => {})).trim(); } catch { return fail(502, 'stream', 'Kết nối AI bị ngắt, thử lại nhé.'); }
  if (!text) return fail(502, 'empty', 'AI không trả lời được, thử lại nhé.');
  return json({ ok: true, text, notice: 'Đã chép kết quả. Hãy dán lại vào ô soạn tin.', model: used, remaining: take.remaining });
});
