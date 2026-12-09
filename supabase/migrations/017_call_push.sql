-- PiChat 017: thông báo cuộc gọi nhỡ + dọn cuộc gọi treo
-- 1) pichat_push_hook: ngoài tin nhắn / cuộc gọi đến, gửi thêm 'missed' khi cuộc gọi đang đổ chuông chuyển sang nhỡ hoặc bị người gọi huỷ
create or replace function public.pichat_push_hook() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text; s text; payload jsonb;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return new; end if;
  if tg_table_name = 'messages' then
    if new.type in ('system', 'call_log') then return new; end if;
    payload := jsonb_build_object('type', 'message', 'id', new.id);
  elsif tg_op = 'UPDATE' then
    if old.status <> 'ringing' or new.status not in ('missed', 'cancelled') then return new; end if;
    payload := jsonb_build_object('type', 'missed', 'id', new.id);
  else
    if new.status <> 'ringing' then return new; end if;
    payload := jsonb_build_object('type', 'call', 'id', new.id);
  end if;
  select value into u from pichat_private_config where key = 'push_url';
  select value into s from pichat_private_config where key = 'push_secret';
  if u is null or s is null then return new; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)'
    using u, payload, jsonb_build_object('Content-Type', 'application/json', 'x-pichat-secret', s);
  return new;
exception when others then
  return new; -- không bao giờ chặn việc gọi/nhắn vì lỗi thông báo
end $$;
revoke execute on function public.pichat_push_hook() from public, anon, authenticated;

drop trigger if exists pichat_push_call_missed on public.calls;
create trigger pichat_push_call_missed after update of status on public.calls
  for each row when (old.status = 'ringing' and new.status in ('missed', 'cancelled')) execute function public.pichat_push_hook();

-- 2) cuộc gọi đang đổ chuông quá 60 giây (người gọi tắt app / mất mạng) → tự chuyển 'nhỡ' mỗi phút (cũng kích hoạt thông báo nhỡ)
create or replace function public.pichat_sweep_calls() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update calls set status = 'missed', ended_at = now() where status = 'ringing' and created_at < now() - interval '60 seconds';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.pichat_sweep_calls() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
exception when others then raise notice 'pg_cron không khả dụng: %', sqlerrm; end $$;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pichat-sweep-calls';
    perform cron.schedule('pichat-sweep-calls', '* * * * *', 'select public.pichat_sweep_calls()');
  end if;
end $$;
