-- 014: trạng thái truy cập đúng thực tế (kiểu Zalo).
-- • profiles.show_activity (mặc định bật): tắt thì người khác không thấy "Đang hoạt động"/lần truy cập cuối.
-- • Trigger trên messages: khi gửi tin (chữ/ảnh/tệp/video…) cập nhật profiles.last_seen của NGƯỜI GỬI bằng giờ máy chủ của tin.
--   (Trước đây last_seen chỉ được cập nhật bởi nhịp touch_last_seen của trình duyệt; người dùng "Thi Thi" có last_seen 04/12 nhưng nhắn tin 08/12.)
-- • list_conversations: mỗi thành viên có thêm last_msg_at (tin cuối họ gửi trong hội thoại) và show_activity; last_seen/last_msg_at = null nếu người đó tắt hiển thị.
-- • get_presence(ids): đọc trạng thái của danh bạ (ẩn nếu tắt), không lộ số điện thoại.

alter table public.profiles add column if not exists show_activity boolean not null default true;

create or replace function public.pichat_touch_sender_seen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender_id is not null and new.type <> 'system' then
    update public.profiles set last_seen = greatest(last_seen, new.created_at) where id = new.sender_id;
  end if;
  return new;
end $$;
drop trigger if exists pichat_touch_sender_seen on public.messages;
create trigger pichat_touch_sender_seen after insert on public.messages
  for each row execute function public.pichat_touch_sender_seen();
revoke execute on function public.pichat_touch_sender_seen() from public, anon, authenticated;

create or replace function public.get_presence(ids uuid[]) returns table (id uuid, last_seen timestamptz, last_msg_at timestamptz, show_activity boolean)
language sql stable security definer set search_path = public as $$
  select p.id,
    case when p.id = auth.uid() or coalesce(p.show_activity, true) then p.last_seen end,
    case when p.id = auth.uid() or coalesce(p.show_activity, true) then
      (select max(m.created_at) from messages m join conversation_members cm on cm.conversation_id = m.conversation_id and cm.user_id = auth.uid()
        where m.sender_id = p.id) end,
    coalesce(p.show_activity, true)
  from profiles p where p.id = any (ids) and auth.uid() is not null
$$;
revoke execute on function public.get_presence(uuid[]) from public, anon;
grant execute on function public.get_presence(uuid[]) to authenticated;

create or replace function public.list_conversations()
returns table (id uuid, type text, title text, avatar_url text, last_message_at timestamptz,
               members jsonb, last_message jsonb, unread int, my_role text,
               is_self boolean, pinned_at timestamptz, muted_until timestamptz, hidden boolean,
               marked_unread boolean, cleared_at timestamptz,
               urgent_unread int, mention_unread int, missed_calls int)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.title, c.avatar_url, c.last_message_at,
    (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
              'avatar_url', p.avatar_url, 'role', cm2.role,
              'show_activity', coalesce(p.show_activity, true),
              'last_seen', case when p.id = auth.uid() or coalesce(p.show_activity, true) then p.last_seen end,
              'last_msg_at', case when p.id = auth.uid() or coalesce(p.show_activity, true) then
                  (select max(mm.created_at) from messages mm where mm.conversation_id = c.id and mm.sender_id = p.id) end) order by cm2.joined_at)
       from conversation_members cm2 join profiles p on p.id = cm2.user_id where cm2.conversation_id = c.id),
    (select to_jsonb(x) from (select m.id, m.sender_id, m.type, m.body, m.meta, m.created_at, m.recalled_at,
              m.attachment->>'name' as file_name, m.attachment->>'mime' as file_mime,
              nullif(m.attachment->>'duration', '') as file_duration
            from messages m where m.conversation_id = c.id
              and (cp.cleared_at is null or m.created_at > cp.cleared_at)
              and not exists (select 1 from message_user_state s where s.user_id = auth.uid() and s.message_id = m.id and s.hidden_at is not null)
            order by m.created_at desc limit 1) x),
    u.unread, cm.role,
    coalesce(c.direct_key like 'self:%', false),
    cp.pinned_at, cp.muted_until, coalesce(cp.hidden, false), coalesce(cp.marked_unread, false), cp.cleared_at,
    u.urgent_unread, u.mention_unread, u.missed_calls
  from conversation_members cm join conversations c on c.id = cm.conversation_id
  left join conversation_prefs cp on cp.user_id = cm.user_id and cp.conversation_id = c.id
  cross join lateral (
    select count(*) filter (where m.type <> 'system')::int as unread,
           count(*) filter (where m.meta->>'priority' = 'urgent' and m.recalled_at is null)::int as urgent_unread,
           count(*) filter (where m.recalled_at is null and exists (
               select 1 from jsonb_array_elements(case when jsonb_typeof(m.meta->'mentions') = 'array' then m.meta->'mentions' else '[]'::jsonb end) e
                where e->>'id' = auth.uid()::text or e->>'id' = 'all'))::int as mention_unread,
           count(*) filter (where m.type = 'call_log' and m.meta->>'status' in ('missed', 'cancelled'))::int as missed_calls
      from messages m
     where m.conversation_id = c.id and m.sender_id is distinct from auth.uid()
       and (cp.cleared_at is null or m.created_at > cp.cleared_at)
       and m.created_at > coalesce((select r.last_read_at from message_reads r
                                     where r.conversation_id = c.id and r.user_id = auth.uid()), 'epoch')
  ) u
  where cm.user_id = auth.uid()
  order by cp.pinned_at desc nulls last, c.last_message_at desc
$$;
revoke execute on function public.list_conversations() from public, anon;
grant execute on function public.list_conversations() to authenticated;

-- Giờ gửi tin luôn là giờ MÁY CHỦ (bằng chứng): client không được tự đặt created_at.
create or replace function public.pichat_force_server_time() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  return new;
end $$;
drop trigger if exists pichat_force_server_time on public.messages;
create trigger pichat_force_server_time before insert on public.messages
  for each row execute function public.pichat_force_server_time();

grant update (show_activity) on public.profiles to authenticated;
grant select (show_activity) on public.profiles to authenticated;
