// PiChat — mã dùng chung cho pichat-ai (JWT) và pichat-ai-shortcut (token cá nhân): prompt, mô hình dự phòng, gọi Gemini.
// Khoá GEMINI_API_KEY chỉ đọc từ secret của hàm, không bao giờ ghi log.
export const env = (k: string) => Deno.env.get(k) ?? '';
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pichat-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });
export const LIMIT = 30;
// Mô hình nhanh, miễn phí; tự chuyển mô hình khác khi 404 / 429 / 5xx / 400 trước khi bắt đầu trả chữ.
export const MODELS = ['gemini-3-flash-preview', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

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

export type Turn = { role: 'user' | 'model'; parts: { text: string }[] };

export function buildRequest(b: any): { system: string; contents: Turn[] } | string {
  const mode = modeOf(b.mode);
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
  // 'prompt': yêu cầu riêng, kèm chữ đang bôi đen nếu có (Phím tắt gửi cả hai)
  const text = clip(mode === 'prompt' && b.prompt && b.text ? `${b.prompt}\n\nVăn bản của tôi: ${b.text}` : (mode === 'prompt' || mode.startsWith('poem') ? (b.text || b.prompt) : b.text), 4000).trim();
  if (!text) return 'Chưa có nội dung';
  const label = mode === 'prompt' ? 'Yêu cầu' : mode.startsWith('poem') ? 'Ý/chủ đề' : 'Văn bản gốc';
  return { system, contents: [{ role: 'user', parts: [{ text: `${label}:\n${text}` }] }] };
}

export async function openStream(model: string, system: string, contents: Turn[]) {
  return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'x-goog-api-key': env('GEMINI_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.85, topP: 0.95, maxOutputTokens: 1500 } }),
  });
}


/** Nhãn tiếng Việt (trong Phím tắt iOS) → mã chế độ */
const LABELS: Record<string, string> = {
  'viết hay hơn': 'better', 'trau chuốt': 'polish', 'trau chuốt, lịch sự hơn': 'polish', 'ngọt ngào': 'sweet', 'ngọt ngào, lãng mạn': 'sweet', 'ngắn gọn': 'short',
  'vui vẻ': 'funny', 'vui vẻ, hài hước': 'funny', 'sửa chính tả': 'fix', 'thơ lục bát': 'poem_lucbat', 'làm thơ lục bát': 'poem_lucbat', 'thơ tự do': 'poem_free', 'làm thơ tự do': 'poem_free',
  'dịch sang tiếng anh': 'translate_en', 'dịch tiếng anh': 'translate_en', 'yêu cầu riêng': 'prompt',
};
export const modeOf = (m: unknown) => { const k = String(m ?? 'better').trim(); return TASKS[k] ? k : (LABELS[k.toLowerCase()] || k); };

/** Thử lần lượt các mô hình; trả luồng đã mở hoặc mã lỗi cuối. */
export async function openAny(built: { system: string; contents: Turn[] }) {
  let up: Response | null = null, used = '', lastStatus = 0;
  for (const m of MODELS) {
    try {
      const r = await openStream(m, built.system, built.contents);
      lastStatus = r.status;
      if (r.ok && r.body) { up = r; used = m; break; }
      await r.body?.cancel();
    } catch { lastStatus = 0; }
  }
  return { up, used, lastStatus };
}
export const busyMsg = (st: number) => (st === 429 ? 'AI đang quá tải hoặc hết hạn mức miễn phí, thử lại sau ít phút.' : 'AI đang bận, thử lại sau ít phút.');
export const limitMsg = (retry?: number) => `Bạn đã dùng hết ${LIMIT} lượt AI trong giờ này. Thử lại sau ${Math.ceil((retry || 60) / 60)} phút.`;

/** Đọc SSE của Gemini → gọi onText cho từng đoạn chữ; trả về toàn bộ chữ. */
export async function readGemini(up: Response, onText: (t: string) => void): Promise<string> {
  const reader = up.body!.getReader(), dec = new TextDecoder();
  let buf = '', all = '';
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
        if (t) { all += t; onText(t); }
      } catch { /* bỏ qua dòng lỗi */ }
    }
  }
  return all;
}
