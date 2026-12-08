-- PiChat 011: hiệu ứng tin nhắn (người gửi tuỳ chọn): 'love' Yêu thương, 'petals' Hoa rơi, 'fireworks' Pháo hoa.
-- Chỉ gắn được vào tin chữ, lúc gửi; không có policy UPDATE nên không sửa được về sau. Cột rỗng = tin thường.
alter table public.messages add column if not exists effect text;
alter table public.messages drop constraint if exists messages_effect_check;
alter table public.messages add constraint messages_effect_check check (effect is null or effect in ('love', 'petals', 'fireworks'));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id)
              and type in ('text','image','file','voice','call_log','sticker','poll','reminder','note') and recalled_at is null
              and pinned_at is null and pinned_by is null
              and (effect is null or type = 'text')
              and (reply_to is null or public.message_conversation(reply_to) = conversation_id)
              and (attachment is null or attachment->>'path' like 'conv/' || conversation_id::text || '/%')
              and (type <> 'poll' or (char_length(coalesce(body, '')) between 1 and 200
                    and jsonb_typeof(meta->'options') = 'array' and jsonb_array_length(meta->'options') between 2 and 10))
              and (type <> 'reminder' or (char_length(coalesce(body, '')) between 1 and 200 and (meta->>'at') is not null))
              and (type <> 'note' or char_length(coalesce(body, '')) between 1 and 2000));
