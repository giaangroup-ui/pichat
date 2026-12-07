-- PiChat 006 · Tính năng kiểu Zalo
--  • sticker (loại tin mới), ghim tin nhắn (tối đa 3/hội thoại, qua RPC pin_message, có tin hệ thống)
--  • thả cảm xúc message_reactions (1 cảm xúc / người / tin, qua RPC react_message; emoji null = gỡ)
--  • xoá tin chỉ ở phía tôi + đánh dấu tin (message_user_state, riêng từng người)
--  • tuỳ chọn hội thoại riêng từng người conversation_prefs: ghim, tắt thông báo, ẩn (PIN), đánh dấu chưa đọc, xoá hội thoại phía tôi
--  • mã PIN trò chuyện ẩn: user_pins chỉ lưu băm (salt + sha256), KHÔNG cấp quyền đọc bảng; khoá 5 phút sau 5 lần sai
--  • Cloud của tôi: hội thoại với chính mình (get_or_create_self)

-- ───────── messages: sticker + ghim ─────────
alter table public.messages drop constraint if exists messages_type_check;
alter table public.messages add constraint messages_type_check
  check (type in ('text','image','file','voice','call_log','system','sticker'));
alter table public.messages add column if not exists pinned_at timestamptz;
alter table public.messages add column if not exists pinned_by uuid references public.profiles(id) on delete set null;
create index if not exists messages_pinned_idx on public.messages(conversation_id, pinned_at) where pinned_at is not null;

-- ───────── tuỳ chọn hội thoại (riêng từng người) ─────────
create table if not exists public.conversation_prefs (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  pinned_at       timestamptz,
  muted_until     timestamptz,
  hidden          boolean not null default false,
  marked_unread   boolean not null default false,
  cleared_at      timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.conversation_prefs enable row level security;
create policy cprefs_select on public.conversation_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy cprefs_insert on public.conversation_prefs for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(conversation_id));
create policy cprefs_update on public.conversation_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(conversation_id));
grant select, insert, update on public.conversation_prefs to authenticated;

-- ───────── trạng thái tin nhắn riêng từng người: xoá phía tôi / đánh dấu ─────────
create table if not exists public.message_user_state (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  message_id      uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  hidden_at       timestamptz,
  starred_at      timestamptz,
  primary key (user_id, message_id)
);
create index if not exists message_user_state_conv_idx on public.message_user_state(user_id, conversation_id);
alter table public.message_user_state enable row level security;
create policy mus_select on public.message_user_state for select to authenticated using (user_id = (select auth.uid()));
create policy mus_insert on public.message_user_state for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(conversation_id) and public.message_conversation(message_id) = conversation_id);
create policy mus_update on public.message_user_state for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.is_member(conversation_id) and public.message_conversation(message_id) = conversation_id);
grant select, insert, update on public.message_user_state to authenticated;

-- messages: thành viên đọc được, trừ tin tôi đã xoá phía tôi và tin trước lúc tôi xoá hội thoại
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated using (
  public.is_member(conversation_id)
  and not exists (select 1 from public.message_user_state s
                   where s.user_id = (select auth.uid()) and s.message_id = messages.id and s.hidden_at is not null)
  and not exists (select 1 from public.conversation_prefs p
                   where p.user_id = (select auth.uid()) and p.conversation_id = messages.conversation_id
                     and p.cleared_at is not null and messages.created_at <= p.cleared_at));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id)
              and type in ('text','image','file','voice','call_log','sticker') and recalled_at is null
              and pinned_at is null and pinned_by is null
              and (reply_to is null or public.message_conversation(reply_to) = conversation_id)
              and (attachment is null or attachment->>'path' like 'conv/' || conversation_id::text || '/%'));

-- ───────── thả cảm xúc ─────────
create table if not exists public.message_reactions (
  message_id      uuid not null references public.messages(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  emoji           text check (emoji is null or emoji in ('❤️','👍','😆','😮','😭','😡')),
  updated_at      timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists message_reactions_conv_idx on public.message_reactions(conversation_id);
alter table public.message_reactions enable row level security;
create policy reactions_select on public.message_reactions for select to authenticated using (public.is_member(conversation_id));
grant select on public.message_reactions to authenticated;

create or replace function public.react_message(msg uuid, emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); conv uuid; m messages;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into m from messages where id = msg;
  if not found or not is_member(m.conversation_id, me) then raise exception 'not a member'; end if;
  if m.recalled_at is not null or m.type = 'system' then raise exception 'cannot react'; end if;
  if emoji is not null and emoji not in ('❤️','👍','😆','😮','😭','😡') then raise exception 'invalid reaction'; end if;
  insert into message_reactions(message_id, user_id, conversation_id, emoji, updated_at)
  values (msg, me, m.conversation_id, emoji, now())
  on conflict (message_id, user_id) do update set emoji = excluded.emoji, updated_at = now();
end $$;

-- ───────── ghim tin nhắn (tối đa 3, bỏ ghim cũ nhất) ─────────
create or replace function public.pin_message(msg uuid, pin boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m messages; old uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into m from messages where id = msg;
  if not found or not is_member(m.conversation_id, me) then raise exception 'not a member'; end if;
  if pin then
    if m.recalled_at is not null or m.type in ('system','call_log') then raise exception 'cannot pin'; end if;
    if m.pinned_at is not null then return; end if;
    if (select count(*) from messages where conversation_id = m.conversation_id and pinned_at is not null) >= 3 then
      select id into old from messages where conversation_id = m.conversation_id and pinned_at is not null order by pinned_at asc limit 1;
      update messages set pinned_at = null, pinned_by = null where id = old;
    end if;
    update messages set pinned_at = now(), pinned_by = me where id = msg;
    insert into messages(conversation_id, sender_id, type, body, meta)
    values (m.conversation_id, me, 'system', 'đã ghim một tin nhắn', jsonb_build_object('pin', msg));
  else
    if m.pinned_at is null then return; end if;
    update messages set pinned_at = null, pinned_by = null where id = msg;
    insert into messages(conversation_id, sender_id, type, body, meta)
    values (m.conversation_id, me, 'system', 'đã bỏ ghim một tin nhắn', jsonb_build_object('unpin', msg));
  end if;
end $$;

-- thu hồi: thêm sticker, tự bỏ ghim
create or replace function public.recall_message(msg uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update messages set recalled_at = now(), body = null, attachment = null, pinned_at = null, pinned_by = null
   where id = msg and sender_id = auth.uid() and recalled_at is null and type in ('text','image','file','voice','sticker');
  if not found then raise exception 'cannot recall this message'; end if;
  update message_reactions set emoji = null, updated_at = now() where message_id = msg and emoji is not null;
end $$;

-- ───────── mã PIN trò chuyện ẩn ─────────
create table if not exists public.user_pins (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  salt         text not null,
  pin_hash     text not null,
  failed       int not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.user_pins enable row level security;  -- không có policy: chỉ đọc/ghi qua RPC
revoke all on public.user_pins from anon, authenticated;

create or replace function public.pin_digest(salt text, pin text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(salt || ':pichat:' || pin, 'UTF8')), 'hex')
$$;

create or replace function public.has_hidden_pin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_pins where user_id = auth.uid())
$$;

-- Kiểm tra PIN (sai 5 lần → khoá 5 phút). Không raise khi sai để giữ bộ đếm.
create or replace function public.verify_hidden_pin(pin text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); r user_pins;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into r from user_pins where user_id = me for update;
  if not found then return false; end if;
  if r.locked_until is not null and r.locked_until > now() then raise exception 'pin locked'; end if;
  if pin_digest(r.salt, coalesce(pin, '')) = r.pin_hash then
    update user_pins set failed = 0, locked_until = null where user_id = me;
    return true;
  end if;
  update user_pins set failed = case when r.failed + 1 >= 5 then 0 else r.failed + 1 end,
                       locked_until = case when r.failed + 1 >= 5 then now() + interval '5 minutes' else null end
   where user_id = me;
  return false;
end $$;

-- Đặt / đổi PIN (đổi phải đúng PIN cũ). Trả false khi PIN cũ sai (không raise để giữ bộ đếm sai/khoá).
create or replace function public.set_hidden_pin(new_pin text, old_pin text default null) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); s text := gen_random_uuid()::text;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if new_pin is null or new_pin !~ '^[0-9]{4}$' then raise exception 'invalid pin'; end if;
  if exists (select 1 from user_pins where user_id = me) then
    if not public.verify_hidden_pin(old_pin) then return false; end if;
  end if;
  insert into user_pins(user_id, salt, pin_hash) values (me, s, pin_digest(s, new_pin))
  on conflict (user_id) do update set salt = excluded.salt, pin_hash = excluded.pin_hash, failed = 0, locked_until = null, updated_at = now();
  return true;
end $$;

-- Quên PIN: xoá PIN, các trò chuyện đang ẩn bị xoá lịch sử PHÍA TÔI (người khác không ảnh hưởng) và bỏ ẩn. Trả về số hội thoại.
create or replace function public.reset_hidden_pin() returns int
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'not authenticated'; end if;
  delete from user_pins where user_id = me;
  update conversation_prefs set hidden = false, pinned_at = null, cleared_at = now(), marked_unread = false, updated_at = now()
   where user_id = me and hidden;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────── Cloud của tôi (hội thoại với chính mình) ─────────
create or replace function public.get_or_create_self() returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text; cid uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  k := 'self:' || me::text;
  select id into cid from conversations where direct_key = k;
  if cid is null then
    insert into conversations(type, direct_key, created_by) values ('direct', k, me) returning id into cid;
    insert into conversation_members(conversation_id, user_id, role) values (cid, me, 'owner');
  end if;
  return cid;
end $$;

-- ───────── danh sách hội thoại (kèm tuỳ chọn riêng, bỏ tin đã xoá phía tôi) ─────────
drop function if exists public.list_conversations();
create function public.list_conversations()
returns table (id uuid, type text, title text, avatar_url text, last_message_at timestamptz,
               members jsonb, last_message jsonb, unread int, my_role text,
               is_self boolean, pinned_at timestamptz, muted_until timestamptz, hidden boolean,
               marked_unread boolean, cleared_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.title, c.avatar_url, c.last_message_at,
    (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
              'avatar_url', p.avatar_url, 'last_seen', p.last_seen, 'role', cm2.role) order by cm2.joined_at)
       from conversation_members cm2 join profiles p on p.id = cm2.user_id where cm2.conversation_id = c.id),
    (select to_jsonb(x) from (select m.id, m.sender_id, m.type, m.body, m.meta, m.created_at, m.recalled_at,
              m.attachment->>'name' as file_name
            from messages m where m.conversation_id = c.id
              and (cp.cleared_at is null or m.created_at > cp.cleared_at)
              and not exists (select 1 from message_user_state s where s.user_id = auth.uid() and s.message_id = m.id and s.hidden_at is not null)
            order by m.created_at desc limit 1) x),
    (select count(*)::int from messages m
       where m.conversation_id = c.id and m.sender_id is distinct from auth.uid() and m.type <> 'system'
         and (cp.cleared_at is null or m.created_at > cp.cleared_at)
         and m.created_at > coalesce((select r.last_read_at from message_reads r
                                       where r.conversation_id = c.id and r.user_id = auth.uid()), 'epoch')),
    cm.role,
    coalesce(c.direct_key like 'self:%', false),
    cp.pinned_at, cp.muted_until, coalesce(cp.hidden, false), coalesce(cp.marked_unread, false), cp.cleared_at
  from conversation_members cm join conversations c on c.id = cm.conversation_id
  left join conversation_prefs cp on cp.user_id = cm.user_id and cp.conversation_id = c.id
  where cm.user_id = auth.uid()
  order by cp.pinned_at desc nulls last, c.last_message_at desc
$$;

-- ───────── quyền ─────────
revoke execute on function public.react_message(uuid, text), public.pin_message(uuid, boolean), public.recall_message(uuid),
  public.pin_digest(text, text), public.has_hidden_pin(), public.verify_hidden_pin(text), public.set_hidden_pin(text, text),
  public.reset_hidden_pin(), public.get_or_create_self(), public.list_conversations() from public, anon;
grant execute on function public.react_message(uuid, text), public.pin_message(uuid, boolean), public.recall_message(uuid),
  public.has_hidden_pin(), public.verify_hidden_pin(text), public.set_hidden_pin(text, text),
  public.reset_hidden_pin(), public.get_or_create_self(), public.list_conversations() to authenticated;
revoke execute on function public.pin_digest(text, text) from authenticated;
revoke all on public.conversation_prefs, public.message_user_state, public.message_reactions from anon;
grant all on public.conversation_prefs, public.message_user_state, public.message_reactions, public.user_pins to service_role;
grant execute on all functions in schema public to service_role;

-- ───────── realtime ─────────
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'message_reactions') then
      alter publication supabase_realtime add table public.message_reactions;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'conversation_prefs') then
      alter publication supabase_realtime add table public.conversation_prefs;
    end if;
  end if;
end $$;
alter table public.message_reactions replica identity full;
alter table public.conversation_prefs replica identity full;
