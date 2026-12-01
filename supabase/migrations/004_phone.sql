-- PiChat 004 · Đăng nhập bằng số điện thoại (Supabase phone + mật khẩu, KHÔNG gửi SMS: sms.enable_confirmations=false)
-- profiles.phone (E.164 +84…, duy nhất) đồng bộ từ auth.users.phone; chỉ chính mình và bạn bè đã đồng ý xem được.

-- Chuẩn hoá số di động Việt Nam: 0xxxxxxxxx / +84xxxxxxxxx / 84xxxxxxxxx (cho phép dấu cách . - ()) → +84XXXXXXXXX; sai → null
create or replace function public.normalize_vn_phone(q text) returns text
language plpgsql immutable set search_path = public as $$
declare d text := regexp_replace(coalesce(q, ''), '[[:space:].()-]', '', 'g');
begin
  if d ~ '^\+84' then d := substr(d, 4);
  elsif d ~ '^84[0-9]{9}$' then d := substr(d, 3);
  elsif d ~ '^0[0-9]{9}$' then d := substr(d, 2);
  else return null; end if;
  if d ~ '^[35789][0-9]{8}$' then return '+84' || d; end if;
  return null;
end $$;

alter table public.profiles add column if not exists phone text unique
  check (phone ~ '^\+84[35789][0-9]{8}$');

-- Hồ sơ cho người dùng mới: username KHÔNG chứa số điện thoại (tránh lộ số qua tìm kiếm username)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text; uname text; i int := 0; dname text;
begin
  if new.email is not null and new.email <> '' then
    base := lower(regexp_replace(split_part(new.email, '@', 1), '[^a-zA-Z0-9._]', '', 'g'));
  else
    base := 'pi' || left(md5(new.id::text), 6);
  end if;
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 26);
  uname := base;
  while exists (select 1 from public.profiles where username = uname) loop
    i := i + 1; uname := base || i::text;
  end loop;
  dname := coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''),
                    nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Người dùng');
  insert into public.profiles(id, username, display_name, avatar_url, phone)
  values (new.id, uname, left(dname, 60), new.raw_user_meta_data->>'avatar_url',
          public.normalize_vn_phone('+' || ltrim(coalesce(new.phone, ''), '+')));
  return new;
end $$;

create or replace function public.sync_user_phone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set phone = public.normalize_vn_phone('+' || ltrim(coalesce(new.phone, ''), '+')) where id = new.id;
  return new;
end $$;
drop trigger if exists on_auth_user_phone on auth.users;
create trigger on_auth_user_phone after update of phone on auth.users
  for each row when (old.phone is distinct from new.phone) execute function public.sync_user_phone();

update public.profiles p set phone = public.normalize_vn_phone('+' || ltrim(u.phone, '+'))
  from auth.users u where u.id = p.id and u.phone is not null and u.phone <> '' and p.phone is null;

-- Ẩn cột phone với người dùng thường: chỉ đọc qua RPC dưới đây
revoke select on public.profiles from authenticated;
grant select (id, username, display_name, avatar_url, last_seen, created_at) on public.profiles to authenticated;

-- Số điện thoại của chính mình + bạn bè đã đồng ý
create or replace function public.friend_phones() returns table (id uuid, phone text)
language sql stable security definer set search_path = public as $$
  select p.id, p.phone from profiles p
  where auth.uid() is not null and p.phone is not null
    and (p.id = auth.uid() or public.are_friends(auth.uid(), p.id))
$$;

-- Tìm người dùng: Gmail chính xác, số điện thoại chính xác (mọi cách viết), @username (không lộ email/số)
create or replace function public.find_users(q text)
returns table (id uuid, username text, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url
  from profiles p join auth.users u on u.id = p.id
  where auth.uid() is not null and p.id <> auth.uid() and char_length(trim(q)) >= 3
    and (lower(u.email) = lower(trim(q))
         or (p.phone is not null and p.phone = public.normalize_vn_phone(q))
         or p.username = lower(trim(leading '@' from trim(q)))
         or p.username like lower(trim(leading '@' from trim(q))) || '%')
  order by (p.username = lower(trim(leading '@' from trim(q)))) desc, p.username
  limit 20
$$;

revoke execute on function public.normalize_vn_phone(text), public.friend_phones(), public.sync_user_phone() from public, anon;
grant execute on function public.normalize_vn_phone(text), public.friend_phones(), public.find_users(text) to authenticated;
grant all on public.profiles to service_role;
