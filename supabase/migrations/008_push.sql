-- PiChat 008: thông báo đẩy (Web Push) + cài đặt thông báo theo người dùng
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net không có (môi trường test) — bỏ qua'; end $$;

-- thiết bị nhận thông báo (mỗi trình duyệt/điện thoại 1 endpoint)
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint    text not null unique check (endpoint like 'https://%' and char_length(endpoint) < 1000),
  p256dh      text not null check (char_length(p256dh) < 200),
  auth        text not null check (char_length(auth) < 100),
  user_agent  text check (char_length(user_agent) < 400),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_subs_select on public.push_subscriptions;
drop policy if exists push_subs_delete on public.push_subscriptions;
create policy push_subs_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_subs_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- đăng ký thiết bị: endpoint là của trình duyệt này → chuyển sang tài khoản đang đăng nhập
create or replace function public.register_push(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from push_subscriptions where user_id = auth.uid()) >= 10 then
    delete from push_subscriptions where id = (select id from push_subscriptions where user_id = auth.uid() order by coalesce(last_ok_at, created_at) asc limit 1);
  end if;
  insert into push_subscriptions(user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 390))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
end $$;

-- cài đặt thông báo (đồng bộ mọi thiết bị)
create table if not exists public.notification_settings (
  user_id     uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  enabled     boolean not null default true,   -- thông báo tin nhắn
  preview     boolean not null default true,   -- hiện nội dung
  sound       boolean not null default true,   -- âm thanh
  calls       boolean not null default true,   -- cuộc gọi đến
  groups      boolean not null default true,   -- tin nhắn nhóm
  updated_at  timestamptz not null default now()
);
alter table public.notification_settings enable row level security;
drop policy if exists notif_select on public.notification_settings;
drop policy if exists notif_insert on public.notification_settings;
drop policy if exists notif_update on public.notification_settings;
create policy notif_select on public.notification_settings for select to authenticated using (user_id = auth.uid());
create policy notif_insert on public.notification_settings for insert to authenticated with check (user_id = auth.uid());
create policy notif_update on public.notification_settings for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.notification_settings from anon, authenticated;
grant select, insert, update on public.notification_settings to authenticated;

-- cấu hình riêng tư (URL hàm gửi + khoá webhook) — không cấp quyền cho ai, giá trị đặt ngoài git
create table if not exists public.pichat_private_config (key text primary key, value text not null);
alter table public.pichat_private_config enable row level security;
revoke all on public.pichat_private_config from anon, authenticated;

-- trigger: tin mới / cuộc gọi đang đổ chuông → gọi Edge Function pichat-push (pg_net, bất đồng bộ sau commit)
create or replace function public.pichat_push_hook() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text; s text; payload jsonb;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return new; end if;
  if tg_table_name = 'messages' then
    if new.type in ('system', 'call_log') then return new; end if;
    payload := jsonb_build_object('type', 'message', 'id', new.id);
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
  return new; -- không bao giờ chặn việc gửi tin vì lỗi thông báo
end $$;
revoke execute on function public.pichat_push_hook() from public, anon, authenticated;

drop trigger if exists pichat_push_msg on public.messages;
create trigger pichat_push_msg after insert on public.messages for each row execute function public.pichat_push_hook();
drop trigger if exists pichat_push_call on public.calls;
create trigger pichat_push_call after insert on public.calls for each row execute function public.pichat_push_hook();

revoke execute on function public.register_push(text, text, text, text) from public, anon;
grant execute on function public.register_push(text, text, text, text) to authenticated;
grant all on public.push_subscriptions, public.notification_settings, public.pichat_private_config to service_role;
