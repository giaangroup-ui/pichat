# PiChat — nhắn tin & gọi thoại/video (PWA)

App kiểu Zalo cho đội ngũ: đăng nhập bằng **Gmail hoặc số điện thoại** + **mật khẩu** (đăng nhập 1 lần, nhớ phiên; quên mật khẩu → link email; Google nếu bật), danh bạ kết bạn, chat 1-1 & nhóm, ảnh/tệp/ghi âm,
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
Demo dùng localStorage + BroadcastChannel giữa các tab; mật khẩu demo `pichat123` (mã OTP demo `123456`). Bản `npm run build` **không** chứa mã demo (kiểm tra tự động `check:prod`).

## Kiểm thử
```bash
cd tests && npm install && npm test          # RLS (PGlite)
cd web && npm run build:qa && cd ../qa && npm install && npm run e2e   # cần google-chrome; coturn (turnserver) nếu Chrome chặn UDP
PICHAT_ENV=/đường/dẫn/env node qa/live-push.mjs   # thông báo đẩy thật trên trang live (user tạm, tự dọn)
```

## Đang chạy (go-live 01/12/2026)
- **App:** https://giaangroup-ui.github.io/pichat/ (GitHub Pages, workflow `.github/workflows/deploy.yml`, tự build khi push `main`)
- **Supabase:** project `pichat` (`fkccxzworbmxonqtqnnl`, Singapore, gói Free). Đã chạy migrations 001 → 003 bằng
  `supabase db query --remote=fkccxzworbmxonqtqnnl -f supabase/migrations/<file>.sql`; cấu hình Auth trong `supabase/config.jsonc` (`supabase config push`).
- **Secrets GitHub Actions:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key — KHÔNG bao giờ dùng service_role ở frontend). `VITE_TURN_*` để trống → chỉ có STUN.
- **Kiểm tra máy chủ thật:** `PICHAT_ENV=<file env có SUPABASE_SERVICE_ROLE_KEY> node qa/live-smoke.mjs` (API) và `node qa/live-ui.mjs` (giao diện thật, 2 user tạm) — tự xoá user tạm.
- **Đăng nhập (v0.3.0):** Gmail + mật khẩu là cách chính. Auth: *Confirm email* TẮT (`enable_confirmations=false` → đăng ký là vào luôn, không tốn email),
  mật khẩu tối thiểu 8 ký tự (kiểm ở máy chủ), không giới hạn thời gian/không hoạt động của phiên → đăng nhập một lần, phiên lưu trong localStorage và tự làm mới token.
  "Quên mật khẩu" gửi link đặt lại (mở link → màn đặt mật khẩu mới); "Đổi / tạo mật khẩu" trong tab Cá nhân. Kiểm tra: `PICHAT_ENV=... node qa/live-auth.mjs <URL>` (tự xoá user thử).
- **Số điện thoại (v0.4.0, miễn phí, KHÔNG gửi SMS):** dùng phone auth gốc của Supabase — `auth.sms.enabled=true`, `auth.sms.enable_confirmations=false`
  (không cần nhà cung cấp SMS; số chưa được xác minh bằng OTP). Ô "Gmail hoặc số điện thoại" nhận `0xxxxxxxxx`, `+84…`, `84…` (có cách/chấm/gạch),
  chuẩn hoá về `+84XXXXXXXXX` (đầu số 3/5/7/8/9). Migration `004_phone.sql`: cột `profiles.phone` (duy nhất, đồng bộ từ `auth.users.phone`),
  cột này bị ẩn với người dùng (chỉ đọc qua RPC `friend_phones()` — chính mình + bạn đã kết bạn); `find_users` tìm theo số chính xác (không theo một phần).
  Người dùng Gmail có thể "Thêm số điện thoại đăng nhập" trong Cá nhân. Tài khoản chỉ có số điện thoại chưa đặt lại mật khẩu được (cần SMS hoặc Gmail;
  Supabase hiện không cho tài khoản SĐT tự thêm email — lỗi `email_address_invalid`), quản trị có thể đặt lại mật khẩu trong Dashboard.
- **Link mời + QR (v0.4.1):** Danh bạ / Cá nhân → "Mời bạn": link `…/pichat/?invite=<mã 10 ký tự>`, Sao chép, Chia sẻ (`navigator.share` → Zalo/Messenger/SMS),
  mã QR tạo ngay trên máy (`qrcode-generator`). Migration `005_invite.sql`: `profiles.invite_code` bí mật (không cấp quyền đọc; chỉ chủ lấy qua `my_invite_code()`,
  đổi bằng `reset_invite_code()`), `invite_info(code)` (tên người mời, cho cả khách chưa đăng nhập), `accept_invite(code)` kiểm mã trên máy chủ và tạo quan hệ
  bạn bè `accepted` (chặn tự mời, mã sai, người đã bị chặn; không tạo trùng; lời mời đang chờ → thành bạn). Mã mời được giữ trong localStorage qua bước đăng ký.
  Kiểm tra máy chủ thật: `PICHAT_ENV=... node qa/live-auth.mjs <URL> [ảnh-login.png] [ảnh-mời.png]`.
- **Giao diện kiểu Zalo PC (v0.5.0):** mặc định nền tối (đổi Sáng/Tối ở Cài đặt hoặc Cá nhân), rail trái (Tin nhắn, Danh bạ, Cloud của tôi, bánh răng:
  Thông tin tài khoản / Cài đặt / Dữ liệu / Ngôn ngữ / Hỗ trợ / Đăng xuất / Thoát), danh sách có tab Tất cả / Chưa đọc / Phân loại, ảnh nhóm ghép + số thành viên,
  thời gian "4 phút", "2 giờ"; đầu hội thoại có thêm thành viên, gọi video, tìm trong hội thoại, bảng thông tin bên phải; thanh công cụ soạn tin (sticker, ảnh, file,
  danh thiếp, chụp màn hình, định dạng `*đậm*` `_nghiêng_` `~gạch~`, tin nhắn nhanh, "…": quan trọng/khẩn cấp).
  - Tin nhắn: Trả lời, Chuyển tiếp, Sao chép, **Ghim** (thanh ghim ở đầu, tối đa 3), Đánh dấu tin quan trọng, **Thu hồi** (mọi người), **Xoá chỉ ở phía tôi**.
  - **Cảm xúc** ❤️👍😆😮😭😡: nút 👍 góc bong bóng (bấm = 👍, rê chuột/chạm = bảng chọn), chip đếm, realtime.
  - **Ẩn trò chuyện bằng mã PIN 4 số**: tìm đúng tên → "Nhập mã PIN để mở trò chuyện"; PIN băm SHA-256 + salt trên máy chủ, khoá 5 phút sau 5 lần sai;
    "Quên mã PIN?" → cài lại mã = xoá lịch sử các trò chuyện ẩn **ở phía mình**.
  - Hội thoại: ghim lên đầu, đánh dấu chưa đọc, tắt thông báo (1 giờ / 4 giờ / đến 8:00 / đến khi mở lại), ẩn, xoá hội thoại (phía mình).
  - @nhắc tên trong nhóm (@Tất cả, @tên — tô xanh, báo cả khi tắt thông báo); Sticker (32 sticker SVG tự vẽ — `web/scripts/gen-stickers.mjs`) / Emoji (tìm tiếng Việt, Gần đây).
  - Danh bạ: bạn bè (tìm, sắp xếp, A–Z), nhóm, lời mời; tìm kiếm có tab Tất cả / Liên hệ / Tin nhắn / File; Cloud của tôi (tự nhắn cho mình, thẻ file "Đã gửi").
  - Migration `006_zalo.sql`: `message_reactions`, `message_user_state` (xoá phía tôi, gắn sao), `conversation_prefs` (ghim/tắt TB/ẩn/chưa đọc/xoá — chỉ chủ thấy),
    `user_pins` (không cấp quyền; chỉ qua RPC), RPC `react_message`, `pin_message`, `set/verify/reset_hidden_pin`, `get_or_create_self`; RLS test `tests/` (24 test).
  - v0.5.1: @nhắc tên gõ được cả họ tên có dấu cách, mở lại hội thoại đang mở không bị trắng, link `#/c/<id>` của trò chuyện ẩn vẫn đòi PIN, nhắn từ Danh bạ tới người đang ẩn cũng đòi PIN.
    Kiểm tra trang thật: `PICHAT_ENV=... node qa/live-zalo.mjs` (3 user tạm, tự dọn).
  - v0.5.2: menu "…" → **Tạo bình chọn** (2–10 phương án, chọn 1 hoặc nhiều, kết quả realtime, người tạo khoá được), **Tạo nhắc hẹn** (thẻ có giờ,
    nhắc bằng toast/thông báo khi app đang mở, nút "Thêm vào lịch" tải file .ics để điện thoại tự nhắc cả khi đóng app), **Tạo ghi chú** (tự ghim lên đầu).
    Danh bạ trên máy tính hiện ở khung chính như Zalo PC. Migration `007_tools.sql`: bảng `poll_votes` (chỉ thành viên đọc, ghi qua RPC `vote_poll`),
    `close_poll`, kiểm tra dữ liệu bình chọn/nhắc hẹn/ghi chú trong policy chèn tin; RLS test 26.
  - v0.6.0: **Thông báo tin nhắn kiểu Zalo/Messenger.** Web Push thật (VAPID) tới Android Chrome, Chrome/Edge máy tính, iPhone/iPad iOS 16.4+ khi đã
    "Thêm vào MH chính". Migration `008_push.sql`: `push_subscriptions` (mỗi người chỉ thấy/xoá thiết bị của mình, ghi qua RPC `register_push`, tối đa 10 máy),
    `notification_settings` (bật/tắt, hiện nội dung, nhóm, âm thanh, cuộc gọi — đồng bộ theo tài khoản), trigger `pichat_push_hook` gọi Edge Function
    `supabase/functions/pichat-push` qua pg_net (secret lưu ở bảng `pichat_private_config` không ai đọc được qua API). Function bỏ qua người gửi, hội thoại đang
    tắt thông báo (trừ khi bị @nhắc), tin thu hồi; ẩn nội dung → "Bạn có tin nhắn mới"; ảnh/sticker → [Hình ảnh]/[Sticker]; tự xoá thiết bị hết hạn (410).
    Cuộc gọi đến → "Cuộc gọi đến từ X". Trong app: banner + âm thanh + số chưa đọc trên tiêu đề/biểu tượng app; không bật popup cho chat đang mở.
    Secrets function: `PICHAT_VAPID_PUBLIC_KEY`, `PICHAT_VAPID_PRIVATE_KEY`, `PICHAT_PUSH_WEBHOOK_SECRET` (khoá riêng chỉ ở Supabase secrets, không có trong git).
    Deploy: `supabase functions deploy pichat-push --project-ref fkccxzworbmxonqtqnnl --use-api --no-verify-jwt`. Test thật: `qa/live-push.mjs`.
    **Trên điện thoại:** Cài đặt → Thông báo → "Bật thông báo trên thiết bị này" → Cho phép. iPhone: Safari → Chia sẻ → Thêm vào MH chính → mở PiChat từ màn hình chính rồi bật.
  - v0.6.2: **Tự xoá tệp đính kèm cũ.** Ảnh/video/tệp/ghi âm trong trò chuyện bị xoá sau **90 ngày** (một giá trị cấu hình duy nhất:
    `update public.pichat_private_config set value='60' where key='retention_days'`, tối thiểu 7). Chạy mỗi đêm **03:00 giờ VN (20:00 UTC)** bằng pg_cron (`pichat-retention`, cron `0 20 * * *`)
    → `pichat_retention_run()` → pg_net → Edge Function `supabase/functions/pichat-retention` (khoá `x-pichat-secret`; URL lưu ở `pichat_private_config.retention_url`).
    Logic chọn nằm trong SQL (`retention_select`, migration `009_retention.sql`): chỉ bucket `chat`, đường dẫn `conv/…`, loại **Cloud của tôi**, avatars, sticker/app assets; không bao giờ xoá dòng tin nhắn hay chữ.
    Xoá qua Storage API (service role phía máy chủ, theo lô 100, tối đa 2000 tệp/đêm, chạy lại an toàn), xoá xong mới đánh dấu `messages.attachment_expired_at` và bỏ `path`
    → app hiện "Ảnh/Video/File/Tin nhắn thoại đã hết hạn". Chạy thử không xoá: POST `{"type":"dry_run"}` tới hàm (kèm khoá) → `{files, bytes}`. Test thật: `qa/live-retention.mjs`.
  - v0.6.3: **Chấm màu trạng thái kiểu Zalo.** Đỏ (#e53935) = gấp: có tin khẩn cấp (menu "…" cạnh ô soạn → *Đánh dấu tin khẩn cấp*), được @nhắc tên/@All, hoặc cuộc gọi nhỡ chưa xem.
    Vàng (#fbc02d) = có tin chưa đọc khác (hội thoại đã tắt thông báo không tính, trừ @nhắc). Xanh (#43a047) = không có gì chưa đọc.
    Migration `010_status_dot.sql`: `list_conversations` thêm `urgent_unread`, `mention_unread`, `missed_calls`; kiểm tra meta tin gọi. Hiện ở: favicon tab (logo + chấm + số), tiêu đề "(3)",
    thanh trái Tin nhắn, danh sách trò chuyện, ảnh đại diện góc trên (chấm xanh khi yên). Cài đặt → Thông báo: chú thích 3 màu + công tắc bật/tắt (lưu trên thiết bị).
    Thông báo đẩy: biểu tượng lớn có chấm đỏ/vàng, biểu tượng nhỏ đơn sắc Android, tiêu đề "Gấp:" và giữ trên màn hình khi gấp. Test: `tests/status.test.mjs`, `qa/live-dot.mjs`.
  - v0.7.0: **PiChat cho Windows + âm báo tuỳ chỉnh.** App Electron ở `desktop/` mở trang PiChat thật (giữ đăng nhập trong `persist:pichat`), biểu tượng khay có chấm
    xanh/vàng/đỏ, **nháy** khi có tin (vàng 550 ms, đỏ 300 ms) cho tới khi mở/đọc, nháy nút taskbar (`flashFrame`), biểu tượng phủ taskbar có số, thông báo Windows (im lặng —
    âm do trang web phát nên không bị kêu đôi), bấm thông báo mở đúng chat. Bấm X → ẩn xuống khay; menu khay: Mở PiChat, Tắt tiếng 1 giờ, Khởi động cùng Windows, Thoát; chỉ 1 cửa sổ.
    Tự cập nhật bằng electron-updater từ GitHub Releases. Cầu nối `window.pichatDesktop` (`desktop/src/preload.js`, web: `web/src/desktop.js`).
    Đóng gói: đẩy tag `vX.Y.Z` (trùng `desktop/package.json`) → workflow `.github/workflows/desktop.yml` (windows-latest, chỉ dùng GITHUB_TOKEN) đăng `PiChat-Setup-X.Y.Z.exe`,
    `PiChat-Setup.exe` (tên cố định cho nút tải) và `latest.yml`. Bản cài chưa ký số → SmartScreen: **Thông tin bổ sung → Vẫn chạy**.
    Âm báo (web + PWA + app): Cài đặt → Thông báo → *Chọn âm báo*: riêng cho tin gấp / tin thường / cuộc gọi đến, 11 âm có sẵn (`web/public/sounds`, tự tạo bằng
    `web/scripts/gen-sounds.py`, không bản quyền), "Tắt", tệp .mp3/.wav của bạn (≤1,5 MB, lưu trên máy), âm lượng, Nghe thử (`web/src/sounds.js`).
    Nút **Tải PiChat cho Windows** ở màn đăng nhập và Cài đặt. Test: `cd desktop && npm test` (logic nháy), `npm run smoke` (Electron thật dưới xvfb với bản demo),
    `qa/live-sounds-bridge.mjs` (trang thật). Tài nguyên khay: `python3 desktop/scripts/gen-assets.py`.
  - v0.8.5: **Trạng thái truy cập đúng + mốc thời gian đầy đủ.** Nguyên nhân "Truy cập 4 ngày": `last_seen` chỉ được cập nhật bởi nhịp `touch_last_seen` của trình duyệt (không chạy khi app ở nền/đóng), gửi tin không cập nhật. Sửa: migration `014_presence.sql` — trigger cập nhật `last_seen` của người gửi khi có tin mới (giờ máy chủ), `profiles.show_activity` (mặc định bật, Cài đặt → "Hiện trạng thái truy cập"), `list_conversations` trả thêm `last_msg_at`/`show_activity` cho từng thành viên, RPC `get_presence`; trigger `pichat_force_server_time` ép `created_at` = giờ máy chủ khi client chèn. App: "Đang hoạt động" khi người kia đang mở (Realtime presence), nếu không thì mốc = max(last_seen, tin cuối họ gửi) → "Vừa truy cập / X phút trước / X giờ trước / hôm qua / X ngày trước"; nhịp cập nhật khi mở app, quay lại tab, mỗi 60 s khi đang mở, gửi tin, rời trang. Dấu ngày: "Hôm nay / Hôm qua / Thứ X, dd/mm/yyyy". Menu tin nhắn → "Xem chi tiết tin nhắn": giờ gửi đầy đủ "HH:mm:ss, dd/mm/yyyy", mốc đã nhận/đã xem, cuộc gọi bắt đầu/kết thúc/thời lượng. Test: `qa/live-time.mjs`.
  - v0.9.2: **Thông báo cuộc gọi.** Nguyên nhân "gọi mà không hiện thông báo": tài khoản Pi và Thi Thi chưa có thiết bị nào đăng ký đẩy (`push_subscriptions` chỉ còn dòng của user test) → mọi cuộc gọi đều gọi hàm `pichat-push` thành công (200) nhưng `recipients: 0`. Sửa: app tự đăng ký đẩy lại mỗi lần mở khi đã cho phép thông báo (kể cả khi hệ điều hành xoá đăng ký); chưa bật/bị chặn thì hiện banner nhắc (iPhone: Cài đặt › Thông báo › PiChat); thông báo "📞 X đang gọi thoại/video" (tag `call-<id>`, requireInteraction, rung) và "Cuộc gọi nhỡ từ X" (migration 017: trigger + `pichat_sweep_calls` mỗi phút); bấm thông báo → `?call=<id>` mở màn hình nhận cuộc gọi hoặc báo nhỡ; mở app/quay lại app tự bắt cuộc gọi đang đổ chuông; iOS luôn hiện 1 thông báo cho mỗi lần đẩy (không thì Safari huỷ đăng ký). Giới hạn iOS: PWA không có CallKit, không đổ chuông liên tục khi khoá máy. Test: `qa/live-call-push.mjs`.
  - v0.9.0: **Trợ lý Pi AI (chỉ chủ dự án).** Nút ✨ trong ô soạn tin → bảng: Viết hay hơn / Trau chuốt / Ngọt ngào / Ngắn gọn / Vui vẻ / Sửa chính tả / Làm thơ lục bát, tự do / Dịch tiếng Anh / ô "Nhờ AI viết…"; kết quả stream vào thẻ xem trước với Dùng (điền ô soạn, không tự gửi) / Viết lại / Copy / Huỷ; tuỳ chọn cho AI xem ~10 tin gần đây (phải tick từng lần). Khung chat riêng "Trợ lý Pi AI" ở đầu danh sách (lịch sử trong `pichat_ai_chat`, RLS theo người dùng). Phía máy chủ: Edge Function `pichat-ai` (verify_jwt bật, khoá `GEMINI_API_KEY` chỉ ở secret của hàm, mô hình `gemini-3-flash-preview` → dự phòng `gemini-flash-lite-latest`, `gemini-3.5-flash-lite`, `gemini-flash-latest` khi 404/429/5xx). Migration `015_ai_assistant.sql`: bảng `pichat_ai_allow` (danh sách cho phép; nút ✨ chỉ hiện khi RPC `pichat_ai_status` trả allowed), `pichat_ai_usage` + RPC `pichat_ai_take` (30 lượt/giờ/người). Người không có trong danh sách nhận 403. Thêm người dùng AI: `insert into pichat_ai_allow(user_id) values ('<uuid>')` bằng quyền admin. Test: `qa/live-ai.mjs`.
  - v0.9.1: **Phím tắt iOS "Pi AI"** (chỉ chủ dự án). Bôi đen chữ ở Zalo → Chia sẻ → Pi AI → chọn kiểu (Viết hay hơn, Trau chuốt, Ngọt ngào, Ngắn gọn, Vui vẻ, Sửa chính tả, Thơ lục bát/tự do, Dịch tiếng Anh, Yêu cầu riêng) → kết quả vào clipboard + thông báo. Vì phím tắt chạy ngoài PWA nên dùng **token cá nhân** `pcs_…` (migration `016_ai_shortcut_tokens.sql`: bảng `pichat_ai_tokens` chỉ lưu SHA-256, tạo/thu hồi qua RPC, tối đa 5 token, chỉ người trong `pichat_ai_allow`). Edge Function `pichat-ai-shortcut` (deploy `--no-verify-jwt`; token sai/thu hồi 401, ngoài allowlist 403, dùng chung 30 lượt/giờ với `pichat-ai` → 429) dùng chung prompt/mô hình dự phòng qua `supabase/functions/_shared/ai.ts`. Trong app: Cá nhân → "Phím tắt Pi AI cho iPhone" (tạo/thu hồi/chép token + hướng dẫn 9 bước có hình minh hoạ). Không thể xuất file .shortcut ký sẵn từ máy chủ (cần macOS), nên cài tay theo hướng dẫn. Test: `qa/live-shortcut.mjs`.
  - v0.8.4: **Chỉnh video.** Nút tải về / toàn màn hình của video chuyển xuống DƯỚI bong bóng (không còn che thanh điều khiển gốc khi đang phát). Danh sách hội thoại, trích dẫn/thông báo trong app và thông báo đẩy hiện `[Video] 0:12` thay cho `[File] clip.mp4` (migration `013_list_video.sql`: `list_conversations` trả thêm `file_mime`, `file_duration`; Edge Function `pichat-push` cập nhật).
  - v0.8.3: **Video phát ngay trong khung chat (kiểu Zalo).** Video (mp4/webm/mov…) hiện dạng ảnh bìa + nút ▶ + thời lượng · dung lượng + nút tải về; ảnh bìa lấy khung hình ~0,8 s tạo trên máy gửi (WebP 640px) lưu cạnh `<path>.t.webp` (song song với tải lên), tệp video gốc NGUYÊN BẢN. Chạm ▶ → phát trong bong bóng (controls gốc, `playsinline`, `preload=metadata`), nút toàn màn hình; chỉ 1 video phát cùng lúc; cuộn khuất khỏi danh sách thì tạm dừng; bong bóng video đang phát được giữ nguyên khi danh sách vẽ lại. Tin video cũ không ảnh bìa: hiện khung hình metadata (`#t=0.8`), không giải mã được thì nền tối + ▶; trình duyệt không phát được (vd. HEVC .mov) → hiện nút tải về. Nút chọn ảnh nay nhận cả video. Hàm `pichat-retention` đã xoá kèm `*.t.webp` từ v0.8.2 nên không cần sửa. Test: `qa/live-video.mjs`.
  - v0.8.2: **Gửi nhanh, ảnh/video nguyên bản.** Tin nhắn hiện ngay (mờ) rồi gửi ngầm, xong thì thay bằng tin thật (lỗi thì gỡ và trả lại chữ vào ô soạn). Ảnh/tệp gửi **NGUYÊN BẢN, không nén/đổi cỡ** (đã bỏ bước nén 1920px WebP của bản cũ); xem trước cục bộ tức thì + thanh tiến độ; ảnh có thêm ảnh thu nhỏ 640px WebP lưu cạnh (`<path>.t.webp`, tạo trong worker) để bong bóng chat nhẹ, chạm mới mở bản gốc. Tệp >6 MB tải bằng TUS chia khúc 6 MB, tự nối tiếp khi rớt mạng. Migration `012_upload_50mb.sql`: bucket chat tối đa 50 MB (mức tối đa gói Free; vượt thì báo rõ, không nén ngầm). Edge Function `pichat-retention` xoá cả ảnh thu nhỏ. Mở lại app: danh sách hội thoại hiện ngay từ bộ nhớ (`pichat-boot-v1`, không lưu hội thoại ẩn PIN), tải mới ngầm; `call.js` nạp lười; chunk supabase được modulepreload; mở app từ cache nếu mạng chậm >1,5 s. Test: `qa/live-media.mjs`, đo: `qa/perf-send.mjs`.
  - v0.8.1: **Mượt hơn khi gõ + tải đầu nhanh hơn.** Ô soạn chỉ đổi chiều cao khi cần (bố cục tính lại khi gõ giảm ~207 → ~74 lần/70 phím); font Google tải không chặn hiển thị; service worker nhớ thêm `/sounds/` và `/stickers/` (khoá theo phiên bản, không cũ). Đo bằng `qa/perf.mjs`.
  - v0.8.0: **Hiệu ứng yêu thương + mượt hơn + khung chat vừa khít điện thoại.** Migration `011_effects.sql`: `messages.effect` (null | `love` | `petals` | `fireworks`, check constraint; chỉ tin chữ, chỉ lúc gửi — client không có quyền UPDATE; policy insert cập nhật). Người gửi chọn ở nút ♡ cạnh ô soạn
    (hoặc giữ nút Gửi): Không / Yêu thương 💗 (nền hồng, nụ hôn 💋, hoa 🌹🌸, tim) / Hoa rơi 🌸 / Pháo hoa 🎆; gõ câu yêu thương ("anh yêu em", "nhớ em", "I love you", 😘…) thì hiện chip gợi ý, người gửi tự quyết (không tự gửi).
    Người nhận: nền hồng mờ dần ~5 s + hạt bay (chỉ transform/opacity, tối đa 26 hạt, 16 trên máy yếu/điện thoại), chạm bất kỳ đâu hoặc Esc để bỏ qua, mỗi tin 1 lần trên mỗi thiết bị (`localStorage pichat-fx-played`), chạm 💗 trên tin để phát lại;
    tôn trọng "Giảm chuyển động" (chỉ đổi màu nhẹ) và công tắc Cài đặt → "Hiện hiệu ứng tin nhắn". Mã: `web/src/effects.js` (nhỏ), `web/src/fx-play.js` (tải khi cần).
    Hiệu năng: tin realtime chèn tăng dần thay vì dựng lại cả danh sách; danh sách/huy hiệu/tiêu đề gộp theo khung hình; tải lại danh sách hội thoại tối đa 1 lần/2,5 s thay vì mỗi tin; mở chat vẽ ngay khi có tin (không chờ đã-đọc/ghim/cảm xúc); biểu tượng SVG parse 1 lần rồi nhân bản. Đo: `qa/perf.mjs` (số liệu trong `qa/perf/`).
    Điện thoại: `viewport.js` bám `visualViewport` (biến `--app-h`/`--app-top`) nên bàn phím không đẩy/trượt bố cục; chặn phóng to/kéo cả trang (ảnh trong trình xem vẫn chụm/chạm đúp/lăn chuột để zoom), chữ nhập ≥16px chống iOS tự zoom, tôn trọng safe-area (cả hai bên khi xoay ngang), `overflow-x` ẩn, chữ dài tự xuống dòng.
    Test: `tests` (RLS), `qa/e2e.mjs`, `qa/live-effects.mjs` (hiệu ứng + 8 kiểu điện thoại + bàn phím giả lập + trình xem ảnh), `qa/live-phones.mjs`, `qa/perf.mjs`.
- **Logo:** `python3 web/scripts/gen-icons.py <logo.png>` sinh favicon/apple-touch/PWA/maskable và cập nhật theme-color.

## Còn thiếu (cần chủ dự án)
1. **SMTP riêng** (Gmail App Password hoặc Resend): SMTP mặc định của Supabase chỉ gửi ~2 email/giờ cho cả dự án (chỉ còn dùng cho quên mật khẩu/link đăng nhập) và gói Free
   không cho sửa mẫu email → email đăng nhập hiện là mẫu tiếng Anh có **liên kết** "Log In" (bấm là vào app). Có SMTP rồi thì bỏ comment khối
   `template` trong `supabase/config.jsonc` (mẫu tiếng Việt có mã 6 số ở `supabase/templates/`) và `supabase config push`.
2. **TURN** (Metered/Cloudflare): thêm secrets `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` rồi chạy lại workflow. Thiếu TURN, gọi giữa hai mạng 4G khác nhau có thể không kết nối.
3. **Google OAuth:** tạo OAuth client (Web) với redirect `https://fkccxzworbmxonqtqnnl.supabase.co/auth/v1/callback`, bật provider Google trong Supabase → nút "Tiếp tục với Google" tự hiện.
4. Realtime "chỉ kênh private": app đã dùng kênh private cho gõ phím/cuộc gọi/online; danh sách tin dùng postgres_changes (đã lọc RLS). Không bật tuỳ chọn "Private only" trong Dashboard nếu chưa chuyển kênh `db-*` sang private.

## Giai đoạn 2
Gọi nhóm (SFU: LiveKit/Cloudflare Calls), chỉnh sửa tin, chặn người dùng từ giao diện,
GIF (cần khoá GIPHY/Tenor), nhắc hẹn bằng thông báo đẩy khi đóng app (cần pg_cron), tiếng Anh, đồng bộ danh bạ điện thoại.

> Lưu ý TURN: thông tin TURN nằm trong bundle công khai — dùng khoá TURN có hạn mức/ngắn hạn (Metered/Cloudflare cấp API tạo credential tạm) khi có nhiều người dùng.

  - v0.9.4: **App Android native (Capacitor)** trong `mobile/` (`com.giaangroup.pichat`, logo #0444fc). Nạp bundle cục bộ từ `web/dist` để mở nhanh; nhắc tải APK mới khi có phiên bản mới. Push native qua FCM HTTP v1 (migration `019_native_push.sql`: bảng `native_push_tokens` + RPC `register_native_push`, Edge Function `pichat-push` gửi cả Web Push lẫn FCM data-only ưu tiên cao). Cuộc gọi đến mở màn hình toàn màn hình (`IncomingCallActivity`) + chuông lặp (`CallRingService`, tự tắt sau 60s) kể cả khi khoá máy; cuộc gọi nhỡ hiện thông báo và tự tắt chuông. GitHub Actions (`.github/workflows/android.yml`) build `PiChat.apk` và phát hành tại `releases/latest/download/PiChat.apk`; trên trình duyệt Android hiện nút "Tải app Android".
