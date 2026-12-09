-- 016: token cá nhân cho Phím tắt iOS "Pi AI" (chạy ngoài PWA nên không có JWT Supabase).
-- Chỉ lưu SHA-256 của token; token gốc chỉ hiện đúng 1 lần lúc tạo, trong app của chủ. Thu hồi được. Chỉ người trong pichat_ai_allow tạo được.

create table if not exists public.pichat_ai_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  label text not null default 'iPhone',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists pichat_ai_tokens_user on public.pichat_ai_tokens(user_id, created_at desc);
alter table public.pichat_ai_tokens enable row level security;
drop policy if exists ai_tokens_self on public.pichat_ai_tokens;
create policy ai_tokens_self on public.pichat_ai_tokens for select to authenticated using (user_id = auth.uid());
revoke all on public.pichat_ai_tokens from anon, authenticated;
-- client chỉ đọc được các cột không nhạy cảm (KHÔNG có token_hash); ghi qua RPC
grant select (id, user_id, label, created_at, last_used_at, revoked_at) on public.pichat_ai_tokens to authenticated;

-- tạo token: trả token gốc đúng 1 lần
create or replace function public.pichat_ai_token_create(p_label text default 'iPhone')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tok text; rid uuid;
begin
  if uid is null or not exists (select 1 from pichat_ai_allow where user_id = uid) then raise exception 'Chỉ chủ dự án được tạo token' using errcode = '42501'; end if;
  if (select count(*) from pichat_ai_tokens where user_id = uid and revoked_at is null) >= 5 then raise exception 'Tối đa 5 token đang dùng, hãy thu hồi bớt' using errcode = 'P0001'; end if;
  tok := 'pcs_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into pichat_ai_tokens(user_id, token_hash, label) values (uid, encode(sha256(convert_to(tok, 'utf8')), 'hex'), left(coalesce(nullif(trim(p_label), ''), 'iPhone'), 40)) returning id into rid;
  return jsonb_build_object('id', rid, 'token', tok);
end $$;
revoke all on function public.pichat_ai_token_create(text) from public, anon;
grant execute on function public.pichat_ai_token_create(text) to authenticated;

create or replace function public.pichat_ai_token_revoke(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update pichat_ai_tokens set revoked_at = now() where id = p_id and user_id = auth.uid() and revoked_at is null;
  return found;
end $$;
revoke all on function public.pichat_ai_token_revoke(uuid) from public, anon;
grant execute on function public.pichat_ai_token_revoke(uuid) to authenticated;

-- Edge Function (service_role) kiểm tra token + allowlist + giới hạn dùng chung 30 lượt/giờ với pichat-ai
create or replace function public.pichat_ai_shortcut_take(p_hash text, p_kind text default 'shortcut', p_limit int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare tk record; used int; oldest timestamptz;
begin
  select id, user_id into tk from pichat_ai_tokens where token_hash = p_hash and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not exists (select 1 from pichat_ai_allow where user_id = tk.user_id) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select count(*), min(created_at) into used, oldest from pichat_ai_usage where user_id = tk.user_id and created_at > now() - interval '1 hour';
  if used >= p_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'limit', p_limit, 'retry_after', greatest(1, ceil(extract(epoch from (oldest + interval '1 hour' - now())))::int));
  end if;
  insert into pichat_ai_usage(user_id, kind) values (tk.user_id, left(coalesce(p_kind, 'shortcut'), 24));
  update pichat_ai_tokens set last_used_at = now() where id = tk.id;
  return jsonb_build_object('ok', true, 'used', used + 1, 'limit', p_limit, 'remaining', p_limit - used - 1);
end $$;
revoke all on function public.pichat_ai_shortcut_take(text, text, int) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.pichat_ai_shortcut_take(text, text, int) to service_role;
    grant all on public.pichat_ai_tokens to service_role;
  end if;
end $$;
