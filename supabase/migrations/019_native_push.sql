-- PiChat 019: token thông báo đẩy native (Android FCM / iOS APNs) + báo dừng chuông khi cuộc gọi đã được nghe/từ chối/kết thúc
create table if not exists public.native_push_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  platform    text not null check (platform in ('android', 'ios')),
  token       text not null unique check (char_length(token) between 20 and 500),
  device_name text check (char_length(device_name) < 200),
  app_version text check (char_length(app_version) < 60),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists native_push_tokens_user_idx on public.native_push_tokens(user_id);

alter table public.native_push_tokens enable row level security;
drop policy if exists native_push_select on public.native_push_tokens;
drop policy if exists native_push_delete on public.native_push_tokens;
create policy native_push_select on public.native_push_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy native_push_delete on public.native_push_tokens
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.native_push_tokens from anon, authenticated;
grant select, delete on public.native_push_tokens to authenticated;
grant all on public.native_push_tokens to service_role;

-- đăng ký token thiết bị native: nếu cùng máy chuyển tài khoản thì gán sang tài khoản đang đăng nhập
create or replace function public.register_native_push(
  p_platform text,
  p_token text,
  p_device_name text default null,
  p_app_version text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_platform not in ('android', 'ios') then raise exception 'invalid platform'; end if;
  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 500 then raise exception 'invalid token'; end if;
  if (select count(*) from native_push_tokens where user_id = auth.uid()) >= 10 then
    delete from native_push_tokens where id = (
      select id from native_push_tokens where user_id = auth.uid()
      order by coalesce(last_ok_at, created_at) asc limit 1
    );
  end if;
  insert into native_push_tokens(user_id, platform, token, device_name, app_version)
  values (auth.uid(), p_platform, p_token, left(p_device_name, 190), left(p_app_version, 55))
  on conflict (token) do update set
    user_id = auth.uid(),
    platform = excluded.platform,
    device_name = excluded.device_name,
    app_version = excluded.app_version,
    created_at = now();
end $$;

revoke execute on function public.register_native_push(text, text, text, text) from public, anon;
grant execute on function public.register_native_push(text, text, text, text) to authenticated;

-- mở rộng pichat_push_hook: khi cuộc gọi đang đổ chuông được nghe / từ chối / kết thúc trên thiết bị khác → gửi 'call_end' để app Android tắt chuông ngay
create or replace function public.pichat_push_hook() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text; s text; payload jsonb;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return new; end if;
  if tg_table_name = 'messages' then
    if new.type in ('system', 'call_log') then return new; end if;
    payload := jsonb_build_object('type', 'message', 'id', new.id);
  elsif tg_op = 'UPDATE' then
    if old.status <> 'ringing' then return new; end if;
    if new.status in ('missed', 'cancelled') then
      payload := jsonb_build_object('type', 'missed', 'id', new.id);
    elsif new.status in ('accepted', 'declined', 'ended') then
      payload := jsonb_build_object('type', 'call_end', 'id', new.id);
    else
      return new;
    end if;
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
  for each row when (old.status = 'ringing' and new.status in ('missed', 'cancelled', 'accepted', 'declined', 'ended'))
  execute function public.pichat_push_hook();
