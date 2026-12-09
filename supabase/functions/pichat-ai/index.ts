// PiChat — Trợ lý Pi AI (Gemini, chạy phía máy chủ). Khoá GEMINI_API_KEY chỉ nằm ở secret của hàm này.
// Chỉ người trong bảng pichat_ai_allow (chủ dự án) được dùng; người khác nhận 403. Giới hạn 30 lượt/giờ/người.
// Trả về SSE: data: {"t":"..."} (từng đoạn chữ) ... data: {"done":true,"model":"..."}.
// Prompt/mô hình dự phòng dùng chung với pichat-ai-shortcut qua ../_shared/ai.ts.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { env, CORS, json, LIMIT, buildRequest, openAny, busyMsg, limitMsg, readGemini } from '../_shared/ai.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: 'unauthenticated', message: 'Cần đăng nhập' }, 401);
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u, error: ue } = await sb.auth.getUser();
  if (ue || !u?.user) return json({ error: 'unauthenticated', message: 'Phiên đăng nhập không hợp lệ' }, 401);
  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad_request', message: 'Yêu cầu không hợp lệ' }, 400); }

  if (b.action === 'status') {
    const { data } = await sb.rpc('pichat_ai_status');
    return json(data ?? { allowed: false });
  }
  const built = buildRequest(b);
  if (typeof built === 'string') return json({ error: 'bad_request', message: built }, 400);
  if (!env('GEMINI_API_KEY')) return json({ error: 'unavailable', message: 'AI chưa được cấu hình' }, 503);

  const { data: take, error: te } = await sb.rpc('pichat_ai_take', { p_kind: String(b.mode || 'better'), p_limit: LIMIT });
  if (te) return json({ error: 'server', message: 'Không kiểm tra được lượt dùng AI' }, 500);
  if (!take?.ok) {
    if (take?.reason === 'forbidden') return json({ error: 'forbidden', message: 'Tính năng AI chỉ dành cho chủ dự án' }, 403);
    if (take?.reason === 'rate_limited') return json({ error: 'rate_limited', message: limitMsg(take.retry_after), retry_after: take.retry_after }, 429, { 'Retry-After': String(take.retry_after || 60) });
    return json({ error: 'unauthenticated', message: 'Cần đăng nhập' }, 401);
  }

  const { up, used, lastStatus } = await openAny(built);
  if (!up) return json({ error: lastStatus === 429 ? 'busy' : 'unavailable', message: busyMsg(lastStatus) }, 503);

  const enc = new TextEncoder();
  const out = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      try {
        const all = await readGemini(up, (t) => send({ t }));
        send(all ? { done: true, model: used, remaining: take.remaining } : { error: 'empty', message: 'AI không trả lời được, thử lại nhé.' });
      } catch { send({ error: 'stream', message: 'Kết nối AI bị ngắt, thử lại nhé.' }); }
      ctrl.close();
    },
  });
  return new Response(out, { headers: { ...CORS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
});
