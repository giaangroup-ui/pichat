-- PiChat · siết quyền: Supabase mặc định GRANT ALL bảng/hàm cho anon & authenticated.
-- RLS không áp cho TRUNCATE → thu hồi tường minh; anon không được chạm bảng/hàm nào của app.
do $$
declare t text;
begin
  foreach t in array array['profiles','contacts','conversations','conversation_members','messages','message_reads','calls'] loop
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;
revoke delete on public.profiles, public.conversations, public.messages, public.message_reads, public.calls from authenticated;
revoke insert on public.profiles, public.conversations, public.conversation_members from authenticated;
revoke update on public.conversation_members, public.messages from authenticated;
revoke execute on all functions in schema public from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- service_role (chỉ dùng phía máy chủ/Admin) cần toàn quyền để quản trị & dọn dữ liệu
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
