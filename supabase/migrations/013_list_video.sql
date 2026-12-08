-- 013: danh sách hội thoại trả thêm loại tệp (file_mime) và thời lượng video (file_duration) của tin cuối để hiện "[Video] 0:12" thay cho "[File] …".
create or replace function public.list_conversations()
returns table (id uuid, type text, title text, avatar_url text, last_message_at timestamptz,
               members jsonb, last_message jsonb, unread int, my_role text,
               is_self boolean, pinned_at timestamptz, muted_until timestamptz, hidden boolean,
               marked_unread boolean, cleared_at timestamptz,
               urgent_unread int, mention_unread int, missed_calls int)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.title, c.avatar_url, c.last_message_at,
    (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
              'avatar_url', p.avatar_url, 'last_seen', p.last_seen, 'role', cm2.role) order by cm2.joined_at)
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
