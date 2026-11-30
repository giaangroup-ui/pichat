-- PiChat · schema + RLS (Supabase Postgres)
-- Bảng: profiles, contacts, conversations, conversation_members, messages, message_reads, calls
-- gen_random_uuid() có sẵn trong Postgres 13+

-- ───────────────────────── profiles ─────────────────────────
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9._]{3,32}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_url   text,
  last_seen    timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text; uname text; i int := 0; dname text;
begin
  base := lower(regexp_replace(split_part(coalesce(new.email, 'user'), '@', 1), '[^a-zA-Z0-9._]', '', 'g'));
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 26);
  uname := base;
  while exists (select 1 from public.profiles where username = uname) loop
    i := i + 1; uname := base || i::text;
  end loop;
  dname := coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''),
                    split_part(coalesce(new.email, 'Người dùng'), '@', 1));
  insert into public.profiles(id, username, display_name, avatar_url)
  values (new.id, uname, left(dname, 60), new.raw_user_meta_data->>'avatar_url');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── contacts ─────────────────────────
create table public.contacts (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','accepted','blocked')),
  blocked_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index contacts_pair_uq on public.contacts (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from contacts where status = 'accepted'
    and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a)))
$$;
create or replace function public.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from contacts where status = 'blocked'
    and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a)))
$$;

-- ───────────────────────── conversations ─────────────────────────
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  type            text not null check (type in ('direct','group')),
  title           text check (title is null or char_length(title) <= 80),
  avatar_url      text,
  direct_key      text unique,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check ((type = 'direct') = (direct_key is not null))
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  role            text not null default 'member' check (role in ('owner','admin','member')),
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members(user_id);

-- security definer => không đệ quy RLS
create or replace function public.is_member(conv uuid, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = conv and user_id = uid)
$$;
create or replace function public.member_role(conv uuid, uid uuid default auth.uid()) returns text
language sql stable security definer set search_path = public as $$
  select role from conversation_members where conversation_id = conv and user_id = uid
$$;
create or replace function public.shares_conversation(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members m1 join conversation_members m2 using (conversation_id)
                 where m1.user_id = a and m2.user_id = b)
$$;

-- ───────────────────────── messages ─────────────────────────
create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references public.profiles(id) on delete set null,
  type            text not null check (type in ('text','image','file','voice','call_log','system')),
  body            text check (body is null or char_length(body) <= 5000),
  attachment      jsonb,
  meta            jsonb,
  reply_to        uuid references public.messages(id) on delete set null,
  created_at      timestamptz not null default now(),
  recalled_at     timestamptz
);
create index messages_conv_created_idx on public.messages(conversation_id, created_at desc);

create or replace function public.messages_touch_conv() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;
create or replace function public.message_conversation(msg uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select conversation_id from messages where id = msg
$$;

create trigger messages_touch_conv after insert on public.messages
  for each row execute function public.messages_touch_conv();

-- Watermark đã nhận / đã xem theo từng thành viên
create table public.message_reads (
  conversation_id   uuid not null references public.conversations(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  last_read_at      timestamptz not null default 'epoch',
  last_delivered_at timestamptz not null default 'epoch',
  primary key (conversation_id, user_id)
);

-- ───────────────────────── calls ─────────────────────────
create table public.calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  caller_id       uuid not null references public.profiles(id) on delete cascade,
  callee_id       uuid not null references public.profiles(id) on delete cascade,
  kind            text not null check (kind in ('voice','video')),
  status          text not null default 'ringing' check (status in ('ringing','accepted','declined','missed','cancelled','ended')),
  created_at      timestamptz not null default now(),
  answered_at     timestamptz,
  ended_at        timestamptz
);
create index calls_conv_idx on public.calls(conversation_id, created_at desc);

-- ───────────────────────── RLS ─────────────────────────
alter table public.profiles             enable row level security;
alter table public.contacts             enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.message_reads        enable row level security;
alter table public.calls                enable row level security;

-- profiles: mọi người đã đăng nhập xem hồ sơ công khai (không chứa email); chỉ sửa của mình
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- contacts
create policy contacts_select on public.contacts for select to authenticated
  using (auth.uid() in (requester_id, addressee_id));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and blocked_by is null);
create policy contacts_update on public.contacts for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status in ('accepted','blocked')
              and (status <> 'blocked' or blocked_by = auth.uid()));
create policy contacts_delete on public.contacts for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id) and (status <> 'blocked' or blocked_by = auth.uid()));

-- conversations: chỉ thành viên; tạo qua RPC
create policy conversations_select on public.conversations for select to authenticated using (public.is_member(id));
create policy conversations_update on public.conversations for update to authenticated
  using (type = 'group' and public.member_role(id) in ('owner','admin'))
  with check (type = 'group' and direct_key is null);

-- members
create policy members_select on public.conversation_members for select to authenticated
  using (public.is_member(conversation_id));
create policy members_leave on public.conversation_members for delete to authenticated
  using (user_id = auth.uid()
         and (select type from public.conversations c where c.id = conversation_id) = 'group');

-- messages: đọc khi là thành viên; gửi khi là thành viên, đúng sender, không giả loại system / thu hồi
create policy messages_select on public.messages for select to authenticated using (public.is_member(conversation_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id)
              and type in ('text','image','file','voice','call_log') and recalled_at is null
              and (reply_to is null or public.message_conversation(reply_to) = conversation_id)
              and (attachment is null or attachment->>'path' like 'conv/' || conversation_id::text || '/%'));
-- không có policy update/delete: thu hồi chỉ qua RPC recall_message

create policy reads_select on public.message_reads for select to authenticated using (public.is_member(conversation_id));
create policy reads_insert on public.message_reads for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(conversation_id));
create policy reads_update on public.message_reads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(conversation_id));

create policy calls_select on public.calls for select to authenticated using (public.is_member(conversation_id));
create policy calls_insert on public.calls for insert to authenticated
  with check (caller_id = auth.uid() and status = 'ringing' and caller_id <> callee_id
              and public.is_member(conversation_id) and public.is_member(conversation_id, callee_id)
              and not public.is_blocked(caller_id, callee_id));
create policy calls_update on public.calls for update to authenticated
  using (auth.uid() in (caller_id, callee_id))
  with check (auth.uid() in (caller_id, callee_id));

-- ───────────────────────── grants ─────────────────────────
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.contacts to authenticated;
grant select, update on public.conversations to authenticated;
grant select, delete on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert, update on public.message_reads to authenticated;
grant select, insert, update on public.calls to authenticated;
-- profiles: không cho đổi id/created_at
revoke update on public.profiles from authenticated;
grant update (username, display_name, avatar_url, last_seen) on public.profiles to authenticated;
-- calls: chỉ đổi trạng thái
revoke update on public.calls from authenticated;
grant update (status, answered_at, ended_at) on public.calls to authenticated;
revoke update on public.conversations from authenticated;
grant update (title, avatar_url) on public.conversations to authenticated;
revoke update on public.contacts from authenticated;
grant update (status, blocked_by, updated_at) on public.contacts to authenticated;

-- ───────────────────────── RPC ─────────────────────────
-- Tìm người dùng theo email chính xác hoặc username (không lộ email)
create or replace function public.find_users(q text)
returns table (id uuid, username text, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url
  from profiles p join auth.users u on u.id = p.id
  where auth.uid() is not null and p.id <> auth.uid() and char_length(trim(q)) >= 3
    and (lower(u.email) = lower(trim(q)) or p.username = lower(trim(leading '@' from trim(q)))
         or p.username like lower(trim(leading '@' from trim(q))) || '%')
  order by (p.username = lower(trim(leading '@' from trim(q)))) desc, p.username
  limit 20
$$;

create or replace function public.get_or_create_direct(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text; cid uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if other is null or other = me then raise exception 'invalid user'; end if;
  if not exists (select 1 from profiles where id = other) then raise exception 'user not found'; end if;
  if is_blocked(me, other) then raise exception 'blocked'; end if;
  k := least(me::text, other::text) || ':' || greatest(me::text, other::text);
  select id into cid from conversations where direct_key = k;
  if cid is null then
    insert into conversations(type, direct_key, created_by) values ('direct', k, me) returning id into cid;
    insert into conversation_members(conversation_id, user_id, role) values (cid, me, 'member'), (cid, other, 'member');
  end if;
  return cid;
end $$;

create or replace function public.create_group(p_title text, member_ids uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cid uuid; m uuid; n int := 0;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'title required'; end if;
  insert into conversations(type, title, created_by) values ('group', left(trim(p_title), 80), me) returning id into cid;
  insert into conversation_members(conversation_id, user_id, role) values (cid, me, 'owner');
  foreach m in array coalesce(member_ids, '{}') loop
    if m <> me and are_friends(me, m) then
      insert into conversation_members(conversation_id, user_id) values (cid, m) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n < 1 then raise exception 'group needs at least one friend'; end if;
  insert into messages(conversation_id, sender_id, type, body) values (cid, me, 'system', 'đã tạo nhóm');
  return cid;
end $$;

create or replace function public.add_group_members(conv uuid, member_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m uuid; n int := 0;
begin
  if (select type from conversations where id = conv) is distinct from 'group' then raise exception 'not a group'; end if;
  if not is_member(conv, me) then raise exception 'not a member'; end if;
  foreach m in array coalesce(member_ids, '{}') loop
    if m <> me and are_friends(me, m) and not is_member(conv, m) then
      insert into conversation_members(conversation_id, user_id) values (conv, m);
      n := n + 1;
    end if;
  end loop;
  if n > 0 then
    insert into messages(conversation_id, sender_id, type, body) values (conv, me, 'system', 'đã thêm ' || n || ' thành viên');
  end if;
  return n;
end $$;

create or replace function public.recall_message(msg uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update messages set recalled_at = now(), body = null, attachment = null
   where id = msg and sender_id = auth.uid() and recalled_at is null and type in ('text','image','file','voice');
  if not found then raise exception 'cannot recall this message'; end if;
end $$;

create or replace function public.mark_conversation(conv uuid, seen boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(conv, auth.uid()) then raise exception 'not a member'; end if;
  insert into message_reads(conversation_id, user_id, last_read_at, last_delivered_at)
  values (conv, auth.uid(), case when seen then now() else 'epoch' end, now())
  on conflict (conversation_id, user_id) do update
    set last_delivered_at = now(),
        last_read_at = case when seen then now() else message_reads.last_read_at end;
end $$;

-- Danh sách hội thoại của tôi: thành viên, tin cuối, số chưa đọc
create or replace function public.list_conversations()
returns table (id uuid, type text, title text, avatar_url text, last_message_at timestamptz,
               members jsonb, last_message jsonb, unread int, my_role text)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.title, c.avatar_url, c.last_message_at,
    (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
              'avatar_url', p.avatar_url, 'last_seen', p.last_seen, 'role', cm2.role) order by cm2.joined_at)
       from conversation_members cm2 join profiles p on p.id = cm2.user_id where cm2.conversation_id = c.id),
    (select to_jsonb(x) from (select m.id, m.sender_id, m.type, m.body, m.meta, m.created_at, m.recalled_at,
              m.attachment->>'name' as file_name
            from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) x),
    (select count(*)::int from messages m
       where m.conversation_id = c.id and m.sender_id is distinct from auth.uid() and m.type <> 'system'
         and m.created_at > coalesce((select r.last_read_at from message_reads r
                                       where r.conversation_id = c.id and r.user_id = auth.uid()), 'epoch')),
    cm.role
  from conversation_members cm join conversations c on c.id = cm.conversation_id
  where cm.user_id = auth.uid()
  order by c.last_message_at desc
$$;

create or replace function public.touch_last_seen() returns void
language sql security definer set search_path = public as $$
  update profiles set last_seen = now() where id = auth.uid()
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.find_users(text), public.get_or_create_direct(uuid), public.create_group(text, uuid[]),
  public.add_group_members(uuid, uuid[]), public.recall_message(uuid), public.mark_conversation(uuid, boolean),
  public.list_conversations(), public.touch_last_seen(),
  public.is_member(uuid, uuid), public.member_role(uuid, uuid), public.are_friends(uuid, uuid),
  public.is_blocked(uuid, uuid), public.shares_conversation(uuid, uuid), public.message_conversation(uuid) to authenticated;
