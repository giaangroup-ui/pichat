// PiChat — dọn tệp đính kèm cũ (mặc định > 90 ngày). Gọi hằng đêm bởi pg_cron (qua pg_net) với header x-pichat-secret.
// Việc chọn tệp nằm trong SQL (retention_select: loại Cloud của tôi, avatars, sticker, bucket khác). Xoá qua Storage API; tin nhắn chỉ được đánh dấu hết hạn.
// Body: { type: 'run' | 'dry_run', limit?: số tệp tối đa mỗi lần chạy }
import { createClient } from 'jsr:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const SECRET = env('PICHAT_PUSH_WEBHOOK_SECRET');
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const BUCKET = 'chat';
const BATCH = 100;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const same = (a: string, b: string) => { if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!SECRET || !same(req.headers.get('x-pichat-secret') ?? '', SECRET)) return json({ error: 'unauthorized' }, 401);
  let body: any = {}; try { body = await req.json(); } catch { /* rỗng */ }
  try {
    const { data: days } = await db.rpc('retention_days');
    if (body.type === 'dry_run') {
      const { data, error } = await db.rpc('retention_count');
      if (error) throw error;
      const r = Array.isArray(data) ? data[0] : data;
      return json({ dry_run: true, days, files: Number(r?.files ?? 0), bytes: Number(r?.bytes ?? 0) });
    }
    const max = Math.min(Math.max(Number(body.limit) || 2000, 1), 5000);
    const out = { days, deleted: 0, marked: 0, failed: 0, batches: 0, remaining: false, errors: [] as string[] };
    while (out.deleted + out.failed < max) {
      const { data: rows, error } = await db.rpc('retention_select', { p_limit: BATCH });
      if (error) throw error;
      if (!rows?.length) break;
      out.batches++;
      const paths = [...new Set(rows.map((r: any) => r.path as string))].filter((p) => p.startsWith('conv/'));
      // xoá cả ảnh thu nhỏ đi kèm (<path>.t.webp); tệp không tồn tại thì Storage bỏ qua → chạy lại an toàn
      const { error: rmErr } = await db.storage.from(BUCKET).remove([...paths, ...paths.map((p) => p + '.t.webp')]);
      if (rmErr) { out.failed += rows.length; out.errors.push(String(rmErr.message).slice(0, 120)); break; }
      out.deleted += paths.length;
      const { data: n, error: mErr } = await db.rpc('retention_mark', { p_ids: rows.map((r: any) => r.message_id) });
      if (mErr) { out.errors.push(String(mErr.message).slice(0, 120)); break; }
      out.marked += Number(n ?? 0);
    }
    const { data: left } = await db.rpc('retention_select', { p_limit: 1 });
    out.remaining = !!left?.length;
    return json(out);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
