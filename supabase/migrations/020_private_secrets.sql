-- 020: Lưu cấu hình bí mật phía máy chủ cho PiChat. Không expose schema private qua API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.pichat_secrets (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table private.pichat_secrets enable row level security;
revoke all on table private.pichat_secrets from public, anon, authenticated, service_role;

create function public.pichat_get_firebase_secret()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.value from private.pichat_secrets s where s.name = 'FIREBASE_SERVICE_ACCOUNT_JSON';
$$;

create function public.pichat_set_firebase_secret(p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_value is null or length(p_value) = 0 then
    raise exception 'empty secret';
  end if;
  insert into private.pichat_secrets (name, value, updated_at)
  values ('FIREBASE_SERVICE_ACCOUNT_JSON', p_value, now())
  on conflict (name) do update
    set value = excluded.value, updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.pichat_get_firebase_secret() from public, anon, authenticated;
revoke all on function public.pichat_set_firebase_secret(text) from public, anon, authenticated;
grant execute on function public.pichat_get_firebase_secret() to service_role;
grant execute on function public.pichat_set_firebase_secret(text) to service_role;

notify pgrst, 'reload schema';
