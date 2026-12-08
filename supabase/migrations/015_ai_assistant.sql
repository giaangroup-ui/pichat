-- 015: Trợ lý Pi AI — chỉ chủ dự án được dùng (danh sách cho phép phía máy chủ), giới hạn lượt/giờ, lịch sử chat riêng tư.
-- Khoá Gemini nằm ở secret của Edge Function pichat-ai, KHÔNG bao giờ ở frontend.

create table if not exists public.pichat_ai_allow (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.pichat_ai_allow enable row level security;
-- người dùng chỉ thấy dòng của chính mình (để UI biết có hiện nút ✨ hay không); không ai ghi được qua API
drop policy if exists ai_allow_self on public.pichat_ai_allow;
create policy ai_allow_self on public.pichat_ai_allow for select to authenticated using (user_id = auth.uid());
revoke all on public.pichat_ai_allow from anon, authenticated;
grant select on public.pichat_ai_allow to authenticated;

-- chủ dự án: tài khoản "Pi"
insert into public.pichat_ai_allow(user_id) select id from auth.users where id = 'a76558af-c57f-4bed-bba7-df668664a923' on conflict do nothing;

create table if not exists public.pichat_ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'rewrite',
  created_at timestamptz not null default now()
);
create index if not exists pichat_ai_usage_user_time on public.pichat_ai_usage(user_id, created_at desc);
alter table public.pichat_ai_usage enable row level security;
drop policy if exists ai_usage_self on public.pichat_ai_usage;
create policy ai_usage_self on public.pichat_ai_usage for select to authenticated using (user_id = auth.uid());
revoke all on public.pichat_ai_usage from anon, authenticated;
grant select on public.pichat_ai_usage to authenticated;

-- lịch sử trò chuyện với Trợ lý Pi AI (riêng từng người)
create table if not exists public.pichat_ai_chat (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists pichat_ai_chat_user_time on public.pichat_ai_chat(user_id, created_at);
alter table public.pichat_ai_chat enable row level security;
drop policy if exists ai_chat_sel on public.pichat_ai_chat;
drop policy if exists ai_chat_ins on public.pichat_ai_chat;
drop policy if exists ai_chat_del on public.pichat_ai_chat;
create policy ai_chat_sel on public.pichat_ai_chat for select to authenticated using (user_id = auth.uid());
create policy ai_chat_ins on public.pichat_ai_chat for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.pichat_ai_allow a where a.user_id = auth.uid()));
create policy ai_chat_del on public.pichat_ai_chat for delete to authenticated using (user_id = auth.uid());
revoke all on public.pichat_ai_chat from anon, authenticated;
grant select, insert, delete on public.pichat_ai_chat to authenticated;

-- xin một lượt AI: kiểm tra quyền + giới hạn theo giờ. Gọi bằng JWT của người dùng.
create or replace function public.pichat_ai_take(p_kind text default 'rewrite', p_limit int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); used int; oldest timestamptz;
begin
  if uid is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not exists (select 1 from pichat_ai_allow where user_id = uid) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select count(*), min(created_at) into used, oldest from pichat_ai_usage where user_id = uid and created_at > now() - interval '1 hour';
  if used >= p_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'limit', p_limit, 'retry_after', greatest(1, ceil(extract(epoch from (oldest + interval '1 hour' - now())))::int));
  end if;
  insert into pichat_ai_usage(user_id, kind) values (uid, left(coalesce(p_kind, 'rewrite'), 24));
  delete from pichat_ai_usage where user_id = uid and created_at < now() - interval '2 days';
  return jsonb_build_object('ok', true, 'used', used + 1, 'limit', p_limit, 'remaining', p_limit - used - 1);
end $$;
revoke all on function public.pichat_ai_take(text, int) from public, anon;
grant execute on function public.pichat_ai_take(text, int) to authenticated;

-- trạng thái cho UI (không tốn lượt)
create or replace function public.pichat_ai_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('allowed', exists (select 1 from pichat_ai_allow where user_id = auth.uid()),
    'used', (select count(*) from pichat_ai_usage where user_id = auth.uid() and created_at > now() - interval '1 hour'), 'limit', 30);
$$;
revoke all on function public.pichat_ai_status() from public, anon;
grant execute on function public.pichat_ai_status() to authenticated;

-- quyền quản trị (service_role) cho bảo trì/test: thêm người vào danh sách, dọn lượt dùng
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.pichat_ai_allow, public.pichat_ai_usage, public.pichat_ai_chat to service_role;
    grant usage, select on all sequences in schema public to service_role;
  end if;
end $$;
