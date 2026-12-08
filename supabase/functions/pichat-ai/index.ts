// PiChat — Trợ lý Pi AI (Gemini, chạy phía máy chủ). Khoá GEMINI_API_KEY chỉ nằm ở secret của hàm này.
// Chỉ người trong bảng pichat_ai_allow (chủ dự án) được dùng; người khác nhận 403. Giới hạn 30 lượt/giờ/người.
// Trả về SSE: data: {"t":"..."} (từng đoạn chữ) ... data: {"done":true,"model":"..."}.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });
const LIMIT = 30;
// Mô hình nhanh, miễn phí; tự chuyển mô hình khác khi 404 / 429 / 5xx / 400 trước khi bắt đầu trả chữ.
const MODELS = ['gemini-3-flash-preview', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

const BASE = `Bạn là Pi AI, trợ lý viết tiếng Việt trong ứng dụng nhắn tin PiChat. Viết tự nhiên như người Việt thật, không máy móc, không sáo rỗng.
Quy tắc bắt buộc: giữ đúng ý và đúng ngôi xưng của người dùng (anh/em/mình/tôi/con/bố/mẹ…, không tự đổi); không bịa thêm sự kiện, con số, tên riêng; giữ nguyên tên, số điện thoại, đường dẫn. Chỉ trả về đúng phần nội dung cuối cùng để gửi đi: không lời dẫn, không giải thích, không đặt trong ngoặc kép, không dùng markdown đậm/nghiêng, không ghi "Dưới đây là…". Nếu chữ gốc ngắn thì kết quả cũng ngắn gọn, vừa một tin nhắn.`;
const TASKS: Record<string, string> = {
  better: 'Nhiệm vụ: viết lại câu/đoạn dưới đây cho hay hơn, mượt và tự nhiên hơn, giữ nguyên ý và giọng điệu gốc.',
  polish: 'Nhiệm vụ: trau chuốt đoạn dưới đây cho lịch sự, chỉn chu, lễ phép nhưng vẫn gần gũi, giữ nguyên ý.',
  sweet: 'Nhiệm vụ: viết lại đoạn dưới đây theo giọng ngọt ngào, lãng mạn, tình cảm chân thành (không sến quá đà), giữ nguyên ý và cách xưng hô.',
  short: 'Nhiệm vụ: rút gọn đoạn dưới đây cho ngắn gọn, súc tích nhất có thể mà vẫn đủ ý.',
  funny: 'Nhiệm vụ: viết lại đoạn dưới đây theo giọng vui vẻ, hài hước nhẹ nhàng, dễ thương, giữ nguyên ý.',
  fix: 'Nhiệm vụ: chỉ sửa lỗi chính tả, dấu thanh, dấu câu và viết hoa trong đoạn dưới đây. Không đổi từ ngữ hay văn phong nếu không sai.',
  poem_lucbat: 'Nhiệm vụ: làm một bài thơ lục bát đúng luật (câu 6 chữ rồi câu 8 chữ nối nhau; chữ cuối câu 6 vần với chữ thứ 6 câu 8; chữ cuối câu 8 vần với chữ cuối câu 6 kế tiếp; thanh bằng/trắc đúng ở các chữ 2-6-8) dựa trên ý/chủ đề dưới đây, độ 4 đến 8 câu, xưng hô theo ý người dùng. Chỉ trả về bài thơ, mỗi câu một dòng.',
  poem_free: 'Nhiệm vụ: làm một bài thơ tự do giàu cảm xúc, ngắn gọn (khoảng 8–12 dòng), dựa trên ý/chủ đề dưới đây, xưng hô theo ý người dùng. Chỉ trả về bài thơ.',
  translate_en: 'Nhiệm vụ: dịch đoạn dưới đây sang tiếng Anh tự nhiên, đúng giọng điệu như người bản xứ nhắn tin. Chỉ trả về bản tiếng Anh.',
  prompt: 'Nhiệm vụ: làm đúng theo yêu cầu của người dùng dưới đây (ví dụ viết lời chúc, bài thơ, tin nhắn…). Nội dung viết ra để người dùng gửi đi, nên không kèm lời dẫn. Nếu là thơ lục bát thì phải đúng luật lục bát.',
  chat: 'Bạn đang trò chuyện trực tiếp với người dùng như một trợ lý thông minh, thân thiện. Trả lời bằng tiếng Việt (trừ khi người dùng dùng ngôn ngữ khác), rõ ràng, ngắn gọn, có thể dùng gạch đầu dòng khi cần. Với yêu cầu viết nội dung để gửi, chỉ đưa nội dung đó.',
};
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

type Turn = { role: 'user' | 'model'; parts: { text: string }[] };

function buildRequest(b: any): { system: string; contents: Turn[] } | string {
  const mode = String(b.mode || 'better');
  if (!TASKS[mode]) return 'Chế độ không hợp lệ';
  let system = mode === 'chat' ? BASE.replace(/Chỉ trả về đúng phần nội dung cuối cùng[^]*$/, '') + '\n' + TASKS.chat : BASE + '\n' + TASKS[mode];
  if (Array.isArray(b.context) && b.context.length && mode !== 'chat') {
    const ctx = b.context.slice(-12).map((x: any) => `${x.me ? 'Tôi' : clip(x.name, 40) || 'Bạn'}: ${clip(x.text, 300)}`).join('\n');
    system += `\n\nNgữ cảnh các tin nhắn gần đây trong cuộc trò chuyện (chỉ để hiểu giọng điệu và người nhận, KHÔNG chép lại, KHÔNG trả lời thay họ):\n${ctx}`;
  }
  if (b.variant) system += `\nĐây là lần viết lại: hãy cho một cách diễn đạt khác hẳn bản trước nhưng vẫn đúng ý.`;
  if (mode === 'chat') {
    const hist = (Array.isArray(b.history) ? b.history : []).slice(-20).map((x: any) => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: clip(x.content, 4000) }] } as Turn));
    const text = clip(b.text, 4000).trim();
    if (!text) return 'Chưa có nội dung';
    return { system, contents: [...hist, { role: 'user', parts: [{ text }] }] };
  }
  const text = clip(mode === 'prompt' || mode.startsWith('poem') ? (b.text || b.prompt) : b.text, 4000).trim();
  if (!text) return 'Chưa có nội dung';
  const label = mode === 'prompt' ? 'Yêu cầu' : mode.startsWith('poem') ? 'Ý/chủ đề' : 'Văn bản gốc';
  return { system, contents: [{ role: 'user', parts: [{ text: `${label}:\n${text}` }] }] };
}

async function openStream(model: string, system: string, contents: Turn[]) {
  return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'x-goog-api-key': env('GEMINI_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.85, topP: 0.95, maxOutputTokens: 1500 } }),
  });
}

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
    if (take?.reason === 'rate_limited') return json({ error: 'rate_limited', message: `Bạn đã dùng hết ${LIMIT} lượt AI trong giờ này. Thử lại sau ${Math.ceil((take.retry_after || 60) / 60)} phút.`, retry_after: take.retry_after }, 429, { 'Retry-After': String(take.retry_after || 60) });
    return json({ error: 'unauthenticated', message: 'Cần đăng nhập' }, 401);
  }

  // mở luồng từ Gemini, thử lần lượt các mô hình
  let up: Response | null = null, used = '', lastStatus = 0;
  for (const m of MODELS) {
    try {
      const r = await openStream(m, built.system, built.contents);
      lastStatus = r.status;
      if (r.ok && r.body) { up = r; used = m; break; }
      await r.body?.cancel();
    } catch { lastStatus = 0; }
  }
  if (!up) return json({ error: lastStatus === 429 ? 'busy' : 'unavailable', message: lastStatus === 429 ? 'AI đang quá tải hoặc hết hạn mức miễn phí, thử lại sau ít phút.' : 'AI đang bận, thử lại sau ít phút.' }, 503);

  const enc = new TextEncoder(), dec = new TextDecoder();
  const out = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      const reader = up!.body!.getReader();
      let buf = '', any = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            try {
              const j = JSON.parse(line.slice(5));
              const t = (j.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
              if (t) { any = true; send({ t }); }
            } catch { /* bỏ qua dòng lỗi */ }
          }
        }
        send(any ? { done: true, model: used, remaining: take.remaining } : { error: 'empty', message: 'AI không trả lời được, thử lại nhé.' });
      } catch { send({ error: 'stream', message: 'Kết nối AI bị ngắt, thử lại nhé.' }); }
      ctrl.close();
    },
  });
  return new Response(out, { headers: { ...CORS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
});
