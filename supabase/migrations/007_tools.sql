-- PiChat 007: bình chọn, nhắc hẹn, ghi chú (menu "…" kiểu Zalo)
alter table public.messages drop constraint if exists messages_type_check;
alter table public.messages add constraint messages_type_check
  check (type in ('text','image','file','voice','call_log','system','sticker','poll','reminder','note'));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id)
              and type in ('text','image','file','voice','call_log','sticker','poll','reminder','note') and recalled_at is null
              and pinned_at is null and pinned_by is null
              and (reply_to is null or public.message_conversation(reply_to) = conversation_id)
              and (attachment is null or attachment->>'path' like 'conv/' || conversation_id::text || '/%')
              and (type <> 'poll' or (char_length(coalesce(body, '')) between 1 and 200
                    and jsonb_typeof(meta->'options') = 'array' and jsonb_array_length(meta->'options') between 2 and 10))
              and (type <> 'reminder' or (char_length(coalesce(body, '')) between 1 and 200 and (meta->>'at') is not null))
              and (type <> 'note' or char_length(coalesce(body, '')) between 1 and 2000));

-- phiếu bầu: mỗi người 1 dòng / bình chọn, mảng chỉ số phương án (rỗng = bỏ chọn; không xoá để realtime không lộ)
create table if not exists public.poll_votes (
  message_id      uuid not null references public.messages(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  options         int[] not null default '{}',
  updated_at      timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists poll_votes_conv_idx on public.poll_votes(conversation_id);
alter table public.poll_votes enable row level security;
drop policy if exists poll_votes_select on public.poll_votes;
create policy poll_votes_select on public.poll_votes for select to authenticated using (public.is_member(conversation_id));
revoke all on public.poll_votes from anon, authenticated;
grant select on public.poll_votes to authenticated;

create or replace function public.vote_poll(msg uuid, opts int[]) returns void
language plpgsql security definer set search_path = public as $$
declare m messages; n int; o int;
begin
  select * into m from messages where id = msg;
  if not found or not is_member(m.conversation_id) then raise exception 'not a member'; end if;
  if m.type <> 'poll' or m.recalled_at is not null then raise exception 'not a poll'; end if;
  if coalesce((m.meta->>'closed')::boolean, false) then raise exception 'poll closed'; end if;
  opts := coalesce(opts, '{}');
  n := jsonb_array_length(m.meta->'options');
  if cardinality(opts) > 1 and not coalesce((m.meta->>'multi')::boolean, false) then raise exception 'single choice'; end if;
  foreach o in array opts loop if o < 0 or o >= n then raise exception 'bad option'; end if; end loop;
  insert into poll_votes(message_id, user_id, conversation_id, options, updated_at)
  values (msg, auth.uid(), m.conversation_id, (select coalesce(array_agg(distinct x order by x), '{}') from unnest(opts) x), now())
  on conflict (message_id, user_id) do update set options = excluded.options, updated_at = now();
end $$;

-- người tạo khoá bình chọn
create or replace function public.close_poll(msg uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update messages set meta = coalesce(meta, '{}'::jsonb) || '{"closed": true}'::jsonb
   where id = msg and sender_id = auth.uid() and type = 'poll' and recalled_at is null;
  if not found then raise exception 'cannot close'; end if;
end $$;

-- thu hồi: thêm bình chọn / nhắc hẹn / ghi chú
create or replace function public.recall_message(msg uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update messages set recalled_at = now(), body = null, attachment = null, pinned_at = null, pinned_by = null
   where id = msg and sender_id = auth.uid() and recalled_at is null and type in ('text','image','file','voice','sticker','poll','reminder','note');
  if not found then raise exception 'cannot recall this message'; end if;
  update message_reactions set emoji = null, updated_at = now() where message_id = msg and emoji is not null;
  update poll_votes set options = '{}', updated_at = now() where message_id = msg and options <> '{}';
end $$;

revoke execute on function public.vote_poll(uuid, int[]), public.close_poll(uuid), public.recall_message(uuid) from public, anon;
grant execute on function public.vote_poll(uuid, int[]), public.close_poll(uuid), public.recall_message(uuid) to authenticated;
grant all on public.poll_votes to service_role;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'poll_votes') then
      alter publication supabase_realtime add table public.poll_votes;
    end if;
  end if;
end $$;
alter table public.poll_votes replica identity full;
