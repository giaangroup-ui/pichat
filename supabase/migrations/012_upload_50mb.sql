-- 012: bucket chat nhận tệp tới 50 MB (mức tối đa của gói Supabase Free) để gửi ảnh/video NGUYÊN BẢN, không nén.
-- Ảnh thu nhỏ lưu cạnh tệp gốc theo tên <path>.t.webp (cùng thư mục conv/<id>/<user>/ nên dùng chung policy chat_read / chat_upload).
update storage.buckets set file_size_limit = 52428800 where id = 'chat';
