-- PiChat · Tự xoá tệp đính kèm cũ (ảnh, video, tệp, ghi âm) sau N ngày (mặc định 90). Chạy mỗi đêm 03:00 giờ VN (20:00 UTC).
-- • Chỉ tệp đính kèm của tin nhắn trong bucket 'chat' (đường dẫn conv/...). KHÔNG đụng: Cloud của tôi (hội thoại self:), avatars, sticker/app assets, bucket khác.
-- • Không bao giờ xoá dòng tin nhắn hay chữ; tin chỉ được đánh dấu attachment_expired_at và bỏ đường dẫn tệp → app hiện "File đã hết hạn".
-- • Việc xoá tệp đi qua Storage API trong Edge Function `pichat-retention` (service role phía máy chủ), không xoá thẳng storage.objects.

alter table public.messages add column if not exists attachment_expired_at timestamptz;

-- cấu hình duy nhất: số ngày lưu (mặc định 90). Đổi: update public.pichat_private_config set value='60' where key='retention_days';
create table if not exists public.pichat_private_config (key text primary key, value text not null);
alter table public.pichat_private_config enable row level security;
revoke all on public.pichat_private_config from anon, authenticated;
insert into public.pichat_private_config(key, value) values ('retention_days', '90') on conflict (key) do nothing;

create or replace function public.retention_days() returns int
language sql stable security definer set search_path = public as $$
  select greatest(coalesce((select nullif(value, '')::int from pichat_private_config where key = 'retention_days'), 90), 7)
$$;
-- app đọc để hiển thị ghi chú trong Cài đặt
create or replace function public.app_retention_days() returns int
language sql stable security definer set search_path = public as $$ select public.retention_days() $$;

-- chọn tệp hết hạn (logic duy nhất, dùng cho cả chạy thật và chạy thử)
create or replace function public.retention_select(p_limit int default 100, p_days int default null)
returns table (message_id uuid, conversation_id uuid, path text, type text, size bigint)
language sql stable security definer set search_path = public as $$
  select m.id, m.conversation_id, m.attachment->>'path', m.type, nullif(m.attachment->>'size', '')::bigint
    from messages m
    join conversations c on c.id = m.conversation_id
   where m.attachment_expired_at is null
     and m.type in ('image', 'file', 'voice')
     and m.attachment->>'path' like 'conv/%'
     and m.created_at < now() - make_interval(days => greatest(coalesce(p_days, public.retention_days()), 7))
     and not (c.type = 'direct' and c.direct_key like 'self:%')
   order by m.created_at
   limit greatest(p_limit, 0)
$$;

create or replace function public.retention_count(p_days int default null)
returns table (files bigint, bytes bigint)
language sql stable security definer set search_path = public as $$
  select count(*), coalesce(sum(size), 0)::bigint from public.retention_select(1000000, p_days)
$$;

-- đánh dấu SAU KHI Storage API đã xoá tệp: bỏ path, giữ tên/kích thước/loại để hiện placeholder
create or replace function public.retention_mark(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with t as (select message_id from public.retention_select(1000000) where message_id = any (p_ids))
  update messages m set attachment_expired_at = now(), attachment = (m.attachment - 'path')
    from t where m.id = t.message_id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.retention_days(), public.retention_select(int, int), public.retention_count(int), public.retention_mark(uuid[]) from public, anon, authenticated;
grant execute on function public.retention_days(), public.retention_select(int, int), public.retention_count(int), public.retention_mark(uuid[]) to service_role;
revoke execute on function public.app_retention_days() from public, anon;
grant execute on function public.app_retention_days() to authenticated;

-- lịch chạy: pg_cron gọi hàm này; hàm đọc URL + khoá từ pichat_private_config (không để khoá trong cron.job)
create or replace function public.pichat_retention_run() returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  select value into u from pichat_private_config where key = 'retention_url';
  select value into s from pichat_private_config where key = 'push_secret';
  if u is null or s is null then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using u, jsonb_build_object('type', 'run'), jsonb_build_object('Content-Type', 'application/json', 'x-pichat-secret', s);
end $$;
revoke execute on function public.pichat_retention_run() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
exception when others then raise notice 'pg_cron không khả dụng: %', sqlerrm; end $$;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pichat-retention';
    perform cron.schedule('pichat-retention', '0 20 * * *', 'select public.pichat_retention_run()');
  end if;
exception when others then raise notice 'không đặt được lịch: %', sqlerrm; end $$;
