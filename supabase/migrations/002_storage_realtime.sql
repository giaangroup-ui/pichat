-- PiChat · Storage (riêng tư theo hội thoại) + Realtime (postgres_changes + kênh private)

-- Chuyển text -> uuid an toàn (đường dẫn sai định dạng => null, không lỗi)
create or replace function public.try_uuid(t text) returns uuid
language plpgsql immutable as $$
begin return t::uuid; exception when others then return null; end $$;
grant execute on function public.try_uuid(text) to authenticated;

-- Bucket chat: riêng tư, ảnh/file/ghi âm. Đường dẫn: conv/<conversation_id>/<user_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat', 'chat', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
-- Bucket avatars: công khai để hiển thị ảnh đại diện. Đường dẫn: <user_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = true;

create policy chat_read on storage.objects for select to authenticated
  using (bucket_id = 'chat' and (storage.foldername(name))[1] = 'conv'
         and public.is_member(public.try_uuid((storage.foldername(name))[2])));
create policy chat_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[1] = 'conv'
              and public.is_member(public.try_uuid((storage.foldername(name))[2]))
              and (storage.foldername(name))[3] = auth.uid()::text);
create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Realtime postgres_changes (Realtime tự áp RLS select ở trên cho từng người nhận)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.calls, public.contacts,
      public.conversation_members, public.message_reads, public.conversations;
  end if;
end $$;
alter table public.messages replica identity full;
alter table public.calls replica identity full;
alter table public.contacts replica identity full;
alter table public.message_reads replica identity full;

-- Kênh broadcast/presence PRIVATE (Realtime Authorization):
--  conv:<id>   gõ phím       → chỉ thành viên hội thoại
--  call:<id>   tín hiệu WebRTC → chỉ người gọi / người nhận
--  online      presence      → mọi người đã đăng nhập
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'realtime' and table_name = 'messages') then
    execute $p$
      create policy pichat_rt_read on realtime.messages for select to authenticated using (
        realtime.topic() = 'online'
        or (realtime.topic() like 'conv:%' and public.is_member(public.try_uuid(substr(realtime.topic(), 6))))
        or (realtime.topic() like 'call:%' and exists (select 1 from public.calls c
              where c.id = public.try_uuid(substr(realtime.topic(), 6)) and auth.uid() in (c.caller_id, c.callee_id))))
    $p$;
    execute $p$
      create policy pichat_rt_write on realtime.messages for insert to authenticated with check (
        realtime.topic() = 'online'
        or (realtime.topic() like 'conv:%' and public.is_member(public.try_uuid(substr(realtime.topic(), 6))))
        or (realtime.topic() like 'call:%' and exists (select 1 from public.calls c
              where c.id = public.try_uuid(substr(realtime.topic(), 6)) and auth.uid() in (c.caller_id, c.callee_id))))
    $p$;
  end if;
end $$;
