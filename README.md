# PiChat — nhắn tin & gọi thoại/video (PWA)

App kiểu Zalo cho đội ngũ: đăng nhập Gmail (OTP + Google), danh bạ kết bạn, chat 1-1 & nhóm, ảnh/tệp/ghi âm,
đã nhận/đã xem, đang soạn tin, trả lời, thu hồi, gọi thoại & video 1-1 (WebRTC), nhật ký cuộc gọi. Cài được lên điện thoại (PWA, tự cập nhật).

```
web/        Vite + JS thuần (src/app.js giao diện, src/call.js WebRTC, src/backend/{supabase,demo}.js)
supabase/   migrations/001_pichat.sql (bảng + RLS + RPC), 002_storage_realtime.sql (Storage riêng tư + Realtime private)
tests/      PGlite: kiểm thử RLS (npm test)
qa/         E2E Chrome 2 người dùng (npm run e2e) → qa-shots/
```

## Chạy thử cục bộ (không cần máy chủ)
```bash
cd web && npm install && npm run dev:qa     # http://localhost:5180 — chế độ kiểm thử, mở 2 tab: ?as=a và ?as=b
```
Demo dùng localStorage + BroadcastChannel giữa các tab; mã OTP demo `123456`. Bản `npm run build` **không** chứa mã demo (kiểm tra tự động `check:prod`).

## Kiểm thử
```bash
cd tests && npm install && npm test          # RLS (PGlite)
cd web && npm run build:qa && cd ../qa && npm install && npm run e2e   # cần google-chrome; coturn (turnserver) nếu Chrome chặn UDP
```

## Đưa lên mạng (go-live)
1. **Supabase** (gói Free): tạo project (region Singapore) → SQL Editor chạy lần lượt
   `supabase/migrations/001_pichat.sql`, `002_storage_realtime.sql` (hoặc `supabase db push`).
2. **Auth**
   - Authentication → URL Configuration: Site URL = `https://giaangroup-ui.github.io/pichat/`, thêm Redirect URL đó.
   - Email: bật Email OTP; Templates → *Magic Link* thêm mã `{{ .Token }}` (người dùng nhập mã 6 số trong app).
     Nên cấu hình SMTP riêng (Gmail App Password / Resend) vì SMTP mặc định của Supabase chỉ ~2 email/giờ.
   - Google: Google Cloud Console → OAuth client (Web) với redirect `https://<project>.supabase.co/auth/v1/callback` → dán Client ID/Secret vào Providers → Google.
3. **Realtime**: Project Settings → Realtime: bật *Private channels* (không cho public). Publication `supabase_realtime` đã được migration thêm bảng.
4. **TURN** (bắt buộc để gọi ổn định qua 4G/5G, mạng công ty): Metered.ca Open Relay / Cloudflare Calls TURN (free tier) → lấy URL, username, credential.
   STUN `stun.l.google.com:19302` đã có sẵn nhưng chỉ đủ khi 2 máy cùng mạng thông thoáng.
5. **GitHub Pages**: repo `giaangroup-ui/pichat` → Settings → Pages → Source: *GitHub Actions*; Settings → Secrets → Actions:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`. Push `main` → workflow `.github/workflows/deploy.yml` build + deploy.
6. Thử 2 tài khoản Gmail thật trên 2 điện thoại: kết bạn → nhắn → gửi ảnh → gọi video qua 4G.

## Giai đoạn 2
Web Push khi app đóng (Edge Function + VAPID), gọi nhóm (SFU: LiveKit/Cloudflare Calls), chỉnh sửa tin, ghim/tìm trong hội thoại,
cảm xúc (reaction), chặn người dùng từ giao diện, sticker, đồng bộ danh bạ điện thoại.

> Lưu ý TURN: thông tin TURN nằm trong bundle công khai — dùng khoá TURN có hạn mức/ngắn hạn (Metered/Cloudflare cấp API tạo credential tạm) khi có nhiều người dùng.
