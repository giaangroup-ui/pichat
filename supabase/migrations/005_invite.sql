-- PiChat 005 · Link mời kết bạn: ?invite=<mã bí mật 10 ký tự>
-- Mã chỉ chủ tài khoản đọc được (cột KHÔNG cấp quyền select). Mở link + đăng nhập → RPC accept_invite kiểm tra mã
-- trên máy chủ và tạo quan hệ bạn bè "accepted" (người mời đã đồng ý trước khi chia sẻ link). Không tin dữ liệu client.

create or replace function public.gen_invite_code() returns text
language sql volatile set search_path = public as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 10)
$$;

alter table public.profiles add column if not exists invite_code text unique default public.gen_invite_code()
  check (invite_code ~ '^[a-z0-9]{6,32}$');
update public.profiles set invite_code = public.gen_invite_code() where invite_code is null;
alter table public.profiles alter column invite_code set not null;

-- Mã mời của tôi / đổi mã (link cũ hết hiệu lực)
create or replace function public.my_invite_code() returns text
language sql stable security definer set search_path = public as $$
  select invite_code from profiles where id = auth.uid()
$$;
create or replace function public.reset_invite_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  loop
    c := public.gen_invite_code();
    exit when not exists (select 1 from profiles where invite_code = c);
  end loop;
  update profiles set invite_code = c where id = auth.uid();
  return c;
end $$;

-- Thông tin người mời (hiện "Bạn được … mời" kể cả khi chưa đăng nhập) — chỉ tên + ảnh, chỉ khi biết đúng mã
create or replace function public.invite_info(code text)
returns table (display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.display_name, p.avatar_url from profiles p where p.invite_code = lower(trim(code)) limit 1
$$;

-- Nhận lời mời: kết bạn ngay với người mời. Trả về id người mời.
create or replace function public.accept_invite(code text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); inviter uuid; c contacts;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select id into inviter from profiles where invite_code = lower(trim(code));
  if inviter is null then raise exception 'invalid invite'; end if;
  if inviter = me then raise exception 'self invite'; end if;
  select * into c from contacts
    where least(requester_id, addressee_id) = least(me, inviter) and greatest(requester_id, addressee_id) = greatest(me, inviter);
  if found then
    if c.status = 'blocked' then raise exception 'blocked'; end if;
    if c.status = 'pending' then update contacts set status = 'accepted', updated_at = now() where id = c.id; end if;
  else
    insert into contacts(requester_id, addressee_id, status) values (inviter, me, 'accepted');
  end if;
  return inviter;
end $$;

revoke execute on function public.gen_invite_code(), public.my_invite_code(), public.reset_invite_code(),
  public.invite_info(text), public.accept_invite(text) from public, anon;
grant execute on function public.my_invite_code(), public.reset_invite_code(), public.accept_invite(text) to authenticated;
grant execute on function public.invite_info(text) to anon, authenticated;
grant all on public.profiles to service_role;
