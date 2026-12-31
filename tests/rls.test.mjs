import { test, before } from "node:test";
import assert from "node:assert/strict";
import { makeDb, as, signup, rejects } from "./db.mjs";

let db, A, B, C, D, dm, grp;
const rows = async (uid, sql, p) => (await as(db, uid, sql, p)).rows;
const DENY = /row-level security|permission denied|cannot recall|not a member|blocked|violates/i;

before(async () => {
  db = await makeDb();
  A = await signup(db, "anh.giap@gmail.com", { full_name: "Anh Giáp" });
  B = await signup(db, "minhthu@gmail.com", { full_name: "Minh Thư" });
  C = await signup(db, "quanghuy@gmail.com", { full_name: "Quang Huy" });
  D = await signup(db, "nguoila@gmail.com");
});

test("profiles: tạo tự động khi đăng ký, username duy nhất, không lộ email", async () => {
  const p = await rows(A, "select id, username, display_name, avatar_url, last_seen, created_at from profiles where id = $1", [A]);
  assert.equal(p[0].username, "anh.giap");
  assert.equal(p[0].display_name, "Anh Giáp");
  assert.ok(!("email" in p[0]));
  const dup = await signup(db, "anh.giap@yahoo.com");
  assert.equal((await rows(dup, "select username from profiles where id=$1", [dup]))[0].username, "anh.giap1");
});
test("profiles: anon không đọc được; chỉ sửa hồ sơ của mình", async () => {
  await rejects(as(db, null, "select * from profiles"), DENY);
  await as(db, A, "update profiles set display_name='Hacked' where id=$1", [B]);
  assert.equal((await rows(B, "select display_name from profiles where id=$1", [B]))[0].display_name, "Minh Thư");
  await as(db, A, "update profiles set display_name='Anh Giáp KTS' where id=$1", [A]);
  assert.equal((await rows(A, "select display_name from profiles where id=$1", [A]))[0].display_name, "Anh Giáp KTS");
});
test("find_users: tìm theo email chính xác hoặc username, không trả về chính mình, anon bị chặn", async () => {
  const r = await rows(A, "select * from find_users($1)", ["MINHTHU@gmail.com"]);
  assert.equal(r.length, 1); assert.equal(r[0].id, B); assert.ok(!("email" in r[0]));
  assert.equal((await rows(A, "select * from find_users('@quanghuy')"))[0].id, C);
  assert.equal((await rows(A, "select * from find_users('anh.giap@gmail.com')")).length, 0);
  assert.equal((await rows(A, "select * from find_users('gmail.com')")).length, 0, "không quét email theo đuôi");
  await rejects(as(db, null, "select * from find_users('minhthu')"), DENY);
});
test("contacts: gửi lời mời, chỉ người nhận được đồng ý, không giả mạo người gửi", async () => {
  await rejects(as(db, A, "insert into contacts(requester_id, addressee_id) values ($1,$2)", [B, C]), DENY);
  await rejects(as(db, A, "insert into contacts(requester_id, addressee_id, status) values ($1,$2,'accepted')", [A, B]), DENY);
  const [req] = await rows(A, "insert into contacts(requester_id, addressee_id) values ($1,$2) returning id", [A, B]);
  await as(db, A, "update contacts set status='accepted' where id=$1", [req.id]);
  assert.equal((await rows(A, "select status from contacts where id=$1", [req.id]))[0].status, "pending", "người gửi tự đồng ý bị chặn");
  assert.equal((await rows(C, "select * from contacts where id=$1", [req.id])).length, 0, "người ngoài không thấy");
  await as(db, B, "update contacts set status='accepted' where id=$1", [req.id]);
  assert.equal((await rows(A, "select status from contacts where id=$1", [req.id]))[0].status, "accepted");
  await rejects(as(db, B, "insert into contacts(requester_id, addressee_id) values ($1,$2)", [B, A]), /duplicate|unique/i);
  const [r2] = await rows(A, "insert into contacts(requester_id, addressee_id) values ($1,$2) returning id", [A, C]);
  await as(db, C, "update contacts set status='accepted' where id=$1", [r2.id]);
});
test("direct: get_or_create_direct idempotent, thành viên đúng 2 người", async () => {
  dm = (await rows(A, "select get_or_create_direct($1) id", [B]))[0].id;
  assert.equal((await rows(B, "select get_or_create_direct($1) id", [A]))[0].id, dm);
  assert.equal((await rows(A, "select * from conversation_members where conversation_id=$1", [dm])).length, 2);
  await rejects(as(db, A, "select get_or_create_direct($1)", [A]), /invalid/);
  await rejects(as(db, A, "insert into conversations(type, direct_key) values ('direct','x')"), DENY);
});
test("messages: thành viên gửi/đọc; người ngoài không đọc, không chèn, không giả sender", async () => {
  await as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','Chào em')", [dm, A]);
  assert.equal((await rows(B, "select body from messages where conversation_id=$1", [dm]))[0].body, "Chào em");
  assert.equal((await rows(C, "select * from messages where conversation_id=$1", [dm])).length, 0, "C không đọc được");
  assert.equal((await rows(C, "select * from conversations where id=$1", [dm])).length, 0);
  assert.equal((await rows(C, "select * from conversation_members where conversation_id=$1", [dm])).length, 0);
  await rejects(as(db, C, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','xâm nhập')", [dm, C]), DENY);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','giả B')", [dm, B]), DENY);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'system','giả hệ thống')", [dm, A]), DENY);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body, recalled_at) values ($1,$2,'text','x',now())", [dm, A]), DENY);
  await rejects(as(db, null, "select * from messages"), DENY);
});
test("messages: không sửa/xoá trực tiếp; thu hồi chỉ tin của chính mình", async () => {
  const [m] = await rows(B, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','Dạ em chào anh') returning id", [dm, B]);
  await rejects(as(db, A, "update messages set body='sửa' where id=$1", [m.id]), DENY);
  await rejects(as(db, B, "delete from messages where id=$1", [m.id]), DENY);
  await rejects(as(db, A, "select recall_message($1)", [m.id]), /cannot recall/);
  await as(db, B, "select recall_message($1)", [m.id]);
  const [r] = await rows(A, "select body, recalled_at from messages where id=$1", [m.id]);
  assert.equal(r.body, null); assert.ok(r.recalled_at);
  await rejects(as(db, B, "select recall_message($1)", [m.id]), /cannot recall/, "không thu hồi 2 lần");
});
test("messages: reply_to phải cùng hội thoại; attachment phải nằm trong conv/<id>/", async () => {
  const other = (await rows(A, "select get_or_create_direct($1) id", [C]))[0].id;
  const [m] = await rows(A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','gửi Huy') returning id", [other, A]);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body, reply_to) values ($1,$2,'text','x',$3)", [dm, A, m.id]), DENY);
  await as(db, A, "insert into messages(conversation_id, sender_id, type, body, reply_to) values ($1,$2,'text','trả lời',$3)", [other, A, m.id]);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, attachment) values ($1,$2,'image',$3)", [dm, A, { path: `conv/${other}/${A}/a.png` }]), DENY);
  await as(db, A, "insert into messages(conversation_id, sender_id, type, attachment) values ($1,$2,'image',$3)", [dm, A, { path: `conv/${dm}/${A}/a.png`, name: "a.png" }]);
});
test("group: chỉ thêm bạn bè; người ngoài không đọc; thành viên mới đọc được", async () => {
  await rejects(as(db, A, "select create_group('Nhóm', $1)", [[D]]), /at least one friend/);
  grp = (await rows(A, "select create_group('Hợp Phát KTS', $1) id", [[B, D]]))[0].id;
  const mem = (await rows(A, "select user_id, role from conversation_members where conversation_id=$1", [grp])).map((r) => r.user_id).sort();
  assert.deepEqual(mem, [A, B].sort(), "D không phải bạn nên không được thêm");
  assert.equal((await rows(C, "select * from messages where conversation_id=$1", [grp])).length, 0);
  assert.equal((await rows(B, "select add_group_members($1, $2) n", [grp, [C]]))[0].n, 0, "B chưa là bạn C");
  assert.equal((await rows(A, "select add_group_members($1, $2) n", [grp, [C]]))[0].n, 1);
  assert.ok((await rows(C, "select * from messages where conversation_id=$1", [grp])).length >= 1);
  await rejects(as(db, C, "select add_group_members($1, $2)", [dm, [C]]), /not a group/);
});
test("group: chỉ owner/admin đổi tên; thành viên rời nhóm được, không rời 1-1", async () => {
  await as(db, B, "update conversations set title='B đổi' where id=$1", [grp]);
  assert.equal((await rows(A, "select title from conversations where id=$1", [grp]))[0].title, "Hợp Phát KTS");
  await as(db, A, "update conversations set title='HP KTS' where id=$1", [grp]);
  assert.equal((await rows(A, "select title from conversations where id=$1", [grp]))[0].title, "HP KTS");
  await as(db, C, "delete from conversation_members where conversation_id=$1 and user_id=$2", [grp, C]);
  assert.equal((await rows(C, "select * from messages where conversation_id=$1", [grp])).length, 0, "rời nhóm thì hết quyền đọc");
  await as(db, B, "delete from conversation_members where conversation_id=$1 and user_id=$2", [dm, B]);
  assert.equal((await rows(B, "select * from conversation_members where conversation_id=$1", [dm])).length, 2);
  await as(db, B, "delete from conversation_members where conversation_id=$1 and user_id=$2", [grp, A]);
  assert.equal((await rows(A, "select * from conversation_members where conversation_id=$1 and user_id=$2", [grp, A])).length, 1, "không đuổi người khác");
});
test("list_conversations + mark_conversation: số chưa đọc và đã xem", async () => {
  let b = await rows(B, "select * from list_conversations() where id=$1", [dm]);
  assert.ok(b[0].unread >= 2);
  assert.equal(b[0].members.length, 2);
  await as(db, B, "select mark_conversation($1, true)", [dm]);
  b = await rows(B, "select * from list_conversations() where id=$1", [dm]);
  assert.equal(b[0].unread, 0);
  assert.equal((await rows(A, "select * from message_reads where conversation_id=$1 and user_id=$2", [dm, B])).length, 1, "A thấy watermark đã xem của B");
  await rejects(as(db, C, "select mark_conversation($1, true)", [dm]), /not a member/);
  await rejects(as(db, C, "insert into message_reads(conversation_id, user_id) values ($1,$2)", [dm, C]), DENY);
  assert.equal((await rows(C, "select * from list_conversations() where id=$1", [dm])).length, 0);
});
test("calls: chỉ thành viên gọi nhau; người ngoài không thấy, không sửa", async () => {
  const [c] = await rows(A, "insert into calls(conversation_id, caller_id, callee_id, kind) values ($1,$2,$3,'video') returning id", [dm, A, B]);
  await rejects(as(db, C, "insert into calls(conversation_id, caller_id, callee_id, kind) values ($1,$2,$3,'voice')", [dm, C, B]), DENY);
  await rejects(as(db, A, "insert into calls(conversation_id, caller_id, callee_id, kind) values ($1,$2,$3,'voice')", [dm, A, C]), DENY, "callee phải là thành viên");
  await rejects(as(db, A, "insert into calls(conversation_id, caller_id, callee_id, kind, status) values ($1,$2,$3,'voice','ended')", [dm, A, B]), DENY);
  assert.equal((await rows(C, "select * from calls where id=$1", [c.id])).length, 0);
  await as(db, C, "update calls set status='declined' where id=$1", [c.id]);
  assert.equal((await rows(B, "select status from calls where id=$1", [c.id]))[0].status, "ringing");
  await as(db, B, "update calls set status='accepted', answered_at=now() where id=$1", [c.id]);
  assert.equal((await rows(A, "select status from calls where id=$1", [c.id]))[0].status, "accepted");
  await rejects(as(db, B, "update calls set callee_id=$2 where id=$1", [c.id, C]), /permission denied/);
  await as(db, A, "insert into messages(conversation_id, sender_id, type, meta) values ($1,$2,'call_log',$3)", [dm, A, { kind: "video", status: "ended", duration: 42 }]);
});
test("storage: file chat chỉ thành viên hội thoại đọc/ghi; avatar chỉ ghi thư mục của mình", async () => {
  await as(db, A, "insert into storage.objects(bucket_id, name) values ('chat', $1)", [`conv/${dm}/${A}/hinh.webp`]);
  assert.equal((await rows(B, "select * from storage.objects where name=$1", [`conv/${dm}/${A}/hinh.webp`])).length, 1);
  assert.equal((await rows(C, "select * from storage.objects where name=$1", [`conv/${dm}/${A}/hinh.webp`])).length, 0);
  await rejects(as(db, C, "insert into storage.objects(bucket_id, name) values ('chat', $1)", [`conv/${dm}/${C}/x.png`]), DENY);
  await rejects(as(db, B, "insert into storage.objects(bucket_id, name) values ('chat', $1)", [`conv/${dm}/${A}/gia.png`]), DENY, "không ghi vào thư mục người khác");
  await rejects(as(db, A, "insert into storage.objects(bucket_id, name) values ('chat', $1)", [`conv/khong-phai-uuid/${A}/x.png`]), DENY);
  await rejects(as(db, A, "insert into storage.objects(bucket_id, name) values ('chat', $1)", [`khac/${dm}/${A}/x.png`]), DENY);
  await as(db, A, "insert into storage.objects(bucket_id, name) values ('avatars', $1)", [`${A}/avatar.webp`]);
  await rejects(as(db, A, "insert into storage.objects(bucket_id, name) values ('avatars', $1)", [`${B}/avatar.webp`]), DENY);
  assert.equal((await rows(null, "select count(*)::int n from storage.buckets where id='chat' and public")).at(0).n, 0);
});
test("realtime: kênh private conv:/call: chỉ cho thành viên; online cho mọi người đăng nhập", async () => {
  const sel = (uid, topic) => as(db, uid, "insert into realtime.messages(topic, event, payload) values ($1,'typing','{}') returning id", [topic], { topic });
  await sel(A, `conv:${dm}`);
  await rejects(sel(C, `conv:${dm}`), DENY);
  const [c] = await rows(A, "select id from calls where conversation_id=$1 limit 1", [dm]);
  await sel(B, `call:${c.id}`);
  await rejects(sel(C, `call:${c.id}`), DENY);
  await rejects(sel(A, `call:not-a-uuid`), DENY);
  await sel(C, "online");
  const read = await as(db, C, "select * from realtime.messages where topic=$1", [`conv:${dm}`], { topic: `conv:${dm}` });
  assert.equal(read.rows.length, 0, "C không nghe được kênh gõ phím của hội thoại khác");
});
test("block: chặn thì không mở 1-1 và không gọi được", async () => {
  const [r] = await rows(D, "insert into contacts(requester_id, addressee_id) values ($1,$2) returning id", [D, A]);
  await as(db, A, "update contacts set status='blocked', blocked_by=$2 where id=$1", [r.id, A]);
  await rejects(as(db, D, "select get_or_create_direct($1)", [A]), /blocked/);
  await as(db, D, "delete from contacts where id=$1", [r.id]);
  assert.equal((await rows(A, "select status from contacts where id=$1", [r.id]))[0].status, "blocked", "người bị chặn không tự gỡ chặn");
});

test("phone: chuẩn hoá số VN, hồ sơ có phone, ẩn với người lạ, tìm theo số chính xác, bạn bè mới thấy số", async () => {
  const n = (q) => rows(A, "select normalize_vn_phone($1) v", [q]).then((r) => r[0].v);
  for (const q of ["0912 345 678", "+84 912.345.678", "84912345678", "091-234-5678"]) assert.equal(await n(q), "+84912345678", q);
  for (const q of ["0212345678", "091234567", "+8491234567890", "abc", "1912345678"]) assert.equal(await n(q), null, q);
  const P = await signup(db, null, { full_name: "Lan SĐT" }, "84912345678");
  const Q = await signup(db, null, {}, "84387654321");
  const [pp] = await rows(P, "select username, display_name from profiles where id=$1", [P]);
  assert.equal(pp.display_name, "Lan SĐT"); assert.ok(!/912|345|678/.test(pp.username), "username không chứa số điện thoại");
  assert.equal((await rows(Q, "select display_name from profiles where id=$1", [Q]))[0].display_name, "Người dùng");
  await rejects(as(db, A, "select phone from profiles where id=$1", [P]), /permission denied/);
  await rejects(as(db, A, "select * from profiles"), /permission denied/);
  // tìm theo số chính xác (mọi cách viết), không theo một phần
  assert.deepEqual((await rows(A, "select * from find_users('0912 345 678')")).map((r) => r.id), [P]);
  assert.deepEqual((await rows(A, "select * from find_users('+84912345678')")).map((r) => r.id), [P]);
  assert.ok(!("phone" in (await rows(A, "select * from find_users('0912345678')"))[0]));
  assert.equal((await rows(A, "select * from find_users('0912345')")).length, 0, "không tìm theo một phần số");
  assert.equal((await rows(A, "select * from find_users('912345678')")).length, 0);
  // số chỉ lộ cho chính mình và bạn đã đồng ý
  assert.deepEqual(await rows(P, "select * from friend_phones()"), [{ id: P, phone: "+84912345678" }]);
  assert.equal((await rows(A, "select * from friend_phones() where id=$1", [P])).length, 0, "người lạ không thấy số");
  const [req] = await rows(A, "insert into contacts(requester_id, addressee_id) values ($1,$2) returning id", [A, P]);
  assert.equal((await rows(A, "select * from friend_phones() where id=$1", [P])).length, 0, "lời mời chưa đồng ý vẫn ẩn");
  await as(db, P, "update contacts set status='accepted' where id=$1", [req.id]);
  assert.equal((await rows(A, "select phone from friend_phones() where id=$1", [P]))[0].phone, "+84912345678");
  assert.equal((await rows(D, "select * from friend_phones() where id=$1", [P])).length, 0);
  await rejects(as(db, null, "select * from friend_phones()"), DENY);
  await rejects(as(db, P, "update profiles set phone='+84999999999' where id=$1", [P]), /permission denied/);
  // đổi số trong auth → đồng bộ hồ sơ; trùng số bị chặn
  await db.query("update auth.users set phone='84398887777' where id=$1", [Q]);
  assert.equal((await db.query("select phone from profiles where id=$1", [Q])).rows[0].phone, "+84398887777");
  await rejects(signup(db, null, {}, "+84912345678"), /duplicate|unique/i);
});

test("invite: mã bí mật chỉ chủ đọc được, nhận lời mời → bạn bè ngay, chặn tự mời/mã sai/bị chặn, không trùng", async () => {
  const X = await signup(db, "nguoimoi@gmail.com", { full_name: "Người Mời" });
  const Y = await signup(db, "duocmoi@gmail.com", { full_name: "Được Mời" });
  const Z = await signup(db, "khac@gmail.com", { full_name: "Khác" });
  const code = (await rows(X, "select my_invite_code() c"))[0].c;
  assert.match(code, /^[a-z0-9]{10}$/);
  await rejects(as(db, Y, "select invite_code from profiles where id=$1", [X]), /permission denied/);
  assert.equal((await rows(Y, "select my_invite_code() c"))[0].c !== code, true);
  // người chưa đăng nhập xem được tên người mời khi biết mã; mã sai → rỗng
  assert.deepEqual(await rows(null, "select display_name from invite_info($1)", [code.toUpperCase()]), [{ display_name: "Người Mời" }]);
  assert.equal((await rows(null, "select * from invite_info('khongcoma1')")).length, 0);
  await rejects(as(db, null, "select accept_invite($1)", [code]), DENY);
  await rejects(as(db, null, "select my_invite_code()"), DENY);
  await rejects(as(db, X, "select accept_invite($1)", [code]), /self invite/);
  await rejects(as(db, Y, "select accept_invite('khongcoma1')"), /invalid invite/);
  // nhận lời mời: bạn bè ngay, gọi lại không tạo trùng
  assert.equal((await rows(Y, "select accept_invite($1) id", [code]))[0].id, X);
  assert.equal((await rows(Y, "select accept_invite($1) id", [code]))[0].id, X);
  const cs = await rows(X, "select status from contacts where (requester_id=$1 and addressee_id=$2) or (requester_id=$2 and addressee_id=$1)", [X, Y]);
  assert.deepEqual(cs, [{ status: "accepted" }]);
  // đang có lời mời chờ (Z → X) → nhận link của X thì thành bạn
  await as(db, Z, "insert into contacts(requester_id, addressee_id) values ($1,$2)", [Z, X]);
  await as(db, Z, "select accept_invite($1)", [code]);
  assert.equal((await rows(X, "select status from contacts where requester_id=$1 and addressee_id=$2", [Z, X]))[0].status, "accepted");
  // bị chặn → không kết bạn qua link
  const W = await signup(db, "bichan@gmail.com");
  const [r] = await rows(W, "insert into contacts(requester_id, addressee_id) values ($1,$2) returning id", [W, X]);
  await as(db, X, "update contacts set status='blocked', blocked_by=$2 where id=$1", [r.id, X]);
  await rejects(as(db, W, "select accept_invite($1)", [code]), /blocked/);
  // đổi mã → link cũ hết hiệu lực; không ai sửa trực tiếp được invite_code
  const code2 = (await rows(X, "select reset_invite_code() c"))[0].c;
  assert.notEqual(code2, code);
  const V = await signup(db, "muon@gmail.com");
  await rejects(as(db, V, "select accept_invite($1)", [code]), /invalid invite/);
  await rejects(as(db, X, "update profiles set invite_code='abcdefghij' where id=$1", [X]), /permission denied/);
});

// ═════════════ 006 · kiểu Zalo ═════════════
test("zalo: sticker gửi được; không tự đặt pinned_at khi chèn; thu hồi sticker", async () => {
  const [s] = await rows(A, "insert into messages(conversation_id, sender_id, type, meta) values ($1,$2,'sticker',$3) returning id", [dm, A, { sticker: "pi/hi" }]);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body, pinned_at) values ($1,$2,'text','x',now())", [dm, A]), DENY);
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'system','giả hệ thống')", [dm, A]), DENY);
  await as(db, A, "select recall_message($1)", [s.id]);
  assert.ok((await rows(B, "select recalled_at from messages where id=$1", [s.id]))[0].recalled_at);
});
test("zalo: thả cảm xúc — thành viên thả/đổi/gỡ qua RPC, người ngoài không thấy, không ghi trực tiếp", async () => {
  const [m] = await rows(B, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','Thả tim đi') returning id", [dm, B]);
  await as(db, A, "select react_message($1, '❤️')", [m.id]);
  await as(db, B, "select react_message($1, '👍')", [m.id]);
  await as(db, A, "select react_message($1, '😆')", [m.id]); // đổi
  let r = await rows(B, "select user_id, emoji from message_reactions where message_id=$1 order by emoji", [m.id]);
  assert.equal(r.length, 2); assert.deepEqual(r.map((x) => x.emoji).sort(), ["👍", "😆"].sort());
  assert.equal((await rows(C, "select * from message_reactions where message_id=$1", [m.id])).length, 0, "người ngoài không thấy");
  await rejects(as(db, C, "select react_message($1, '❤️')", [m.id]), /not a member/);
  await rejects(as(db, A, "select react_message($1, '💩')", [m.id]), /invalid reaction/);
  await rejects(as(db, A, "insert into message_reactions(message_id, user_id, conversation_id, emoji) values ($1,$2,$3,'❤️')", [m.id, B, dm]), DENY);
  await rejects(as(db, A, "update message_reactions set emoji='😡' where message_id=$1", [m.id]), DENY);
  await as(db, A, "select react_message($1, null)", [m.id]); // gỡ
  r = await rows(A, "select emoji from message_reactions where message_id=$1 and user_id=$2", [m.id, A]);
  assert.equal(r[0].emoji, null);
});
test("zalo: xoá tin chỉ ở phía tôi — tôi không thấy nữa, người kia vẫn thấy; không xoá hộ người khác", async () => {
  const [m] = await rows(A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','Xoá phía tôi') returning id", [dm, A]);
  await as(db, A, "insert into message_user_state(user_id, message_id, conversation_id, hidden_at) values ($1,$2,$3,now())", [A, m.id, dm]);
  assert.equal((await rows(A, "select * from messages where id=$1", [m.id])).length, 0, "A đã xoá phía mình");
  assert.equal((await rows(B, "select * from messages where id=$1", [m.id])).length, 1, "B vẫn thấy");
  await rejects(as(db, A, "insert into message_user_state(user_id, message_id, conversation_id, hidden_at) values ($1,$2,$3,now())", [B, m.id, dm]), DENY);
  await rejects(as(db, C, "insert into message_user_state(user_id, message_id, conversation_id, hidden_at) values ($1,$2,$3,now())", [C, m.id, dm]), DENY);
  assert.equal((await rows(B, "select * from message_user_state")).length, 0, "B không thấy trạng thái riêng của A");
  const l = await rows(A, "select last_message from list_conversations() where id=$1", [dm]);
  assert.notEqual(l[0].last_message?.id, m.id, "tin cuối trong danh sách không còn tin đã xoá");
});
test("zalo: ghim tin nhắn — thành viên ghim/bỏ ghim qua RPC, tối đa 3, có tin hệ thống; người ngoài bị chặn", async () => {
  const ids = [];
  for (const t of ["g1", "g2", "g3", "g4"]) ids.push((await rows(A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text',$3) returning id", [dm, A, t]))[0].id);
  for (const id of ids) await as(db, B, "select pin_message($1, true)", [id]);
  const pinned = await rows(A, "select id from messages where conversation_id=$1 and pinned_at is not null", [dm]);
  assert.equal(pinned.length, 3); assert.ok(!pinned.some((p) => p.id === ids[0]), "tin ghim cũ nhất bị bỏ");
  assert.ok((await rows(A, "select * from messages where conversation_id=$1 and type='system' and body like 'đã ghim%'", [dm])).length >= 4);
  await rejects(as(db, C, "select pin_message($1, true)", [ids[1]]), /not a member/);
  await as(db, A, "select pin_message($1, false)", [ids[3]]);
  assert.equal((await rows(A, "select id from messages where conversation_id=$1 and pinned_at is not null", [dm])).length, 2);
});
test("zalo: tuỳ chọn hội thoại riêng tư — ghim/tắt TB/ẩn/chưa đọc chỉ mình thấy; xoá hội thoại phía tôi", async () => {
  await as(db, A, "insert into conversation_prefs(user_id, conversation_id, pinned_at, muted_until, marked_unread) values ($1,$2,now(),'infinity',true)", [A, dm]);
  let l = await rows(A, "select pinned_at, muted_until, marked_unread, hidden from list_conversations() where id=$1", [dm]);
  assert.ok(l[0].pinned_at); assert.ok(l[0].marked_unread); assert.equal(l[0].hidden, false);
  assert.equal((await rows(B, "select * from conversation_prefs")).length, 0, "B không thấy tuỳ chọn của A");
  l = await rows(B, "select pinned_at from list_conversations() where id=$1", [dm]);
  assert.equal(l[0].pinned_at, null);
  await rejects(as(db, A, "insert into conversation_prefs(user_id, conversation_id) values ($1,$2)", [B, dm]), DENY);
  await rejects(as(db, D, "insert into conversation_prefs(user_id, conversation_id, hidden) values ($1,$2,true)", [D, dm]), DENY);
  await as(db, A, "update conversation_prefs set cleared_at=now() where user_id=$1 and conversation_id=$2", [A, dm]);
  assert.equal((await rows(A, "select * from messages where conversation_id=$1", [dm])).length, 0, "A đã xoá lịch sử phía mình");
  assert.ok((await rows(B, "select * from messages where conversation_id=$1", [dm])).length > 3, "B vẫn còn lịch sử");
  l = await rows(A, "select last_message, unread from list_conversations() where id=$1", [dm]);
  assert.equal(l[0].last_message, null); assert.equal(l[0].unread, 0);
  await as(db, B, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','tin mới sau khi xoá')", [dm, B]);
  l = await rows(A, "select last_message, unread from list_conversations() where id=$1", [dm]);
  assert.equal(l[0].last_message.body, "tin mới sau khi xoá"); assert.equal(l[0].unread, 1);
});
test("zalo: mã PIN trò chuyện ẩn — chỉ lưu băm, không đọc được bảng, sai 5 lần khoá, quên PIN xoá lịch sử phía tôi", async () => {
  await rejects(as(db, A, "select * from user_pins"), DENY);
  assert.equal((await rows(A, "select has_hidden_pin() v"))[0].v, false);
  await rejects(as(db, A, "select set_hidden_pin('12a4')"), /invalid pin/);
  assert.equal((await rows(A, "select set_hidden_pin('1234') v"))[0].v, true);
  assert.equal((await rows(A, "select has_hidden_pin() v"))[0].v, true);
  const raw = (await db.query("select pin_hash, salt from user_pins where user_id=$1", [A])).rows[0];
  assert.ok(raw.pin_hash.length === 64 && !raw.pin_hash.includes("1234"), "không lưu PIN dạng rõ");
  assert.equal((await rows(A, "select verify_hidden_pin('1234') v"))[0].v, true);
  assert.equal((await rows(A, "select verify_hidden_pin('0000') v"))[0].v, false);
  assert.equal((await rows(B, "select verify_hidden_pin('1234') v"))[0].v, false, "B chưa có PIN");
  assert.equal((await rows(A, "select set_hidden_pin('5678', '0000') v"))[0].v, false, "đổi PIN cần đúng PIN cũ");
  assert.equal((await rows(A, "select set_hidden_pin('5678', '1234') v"))[0].v, true);
  for (let i = 0; i < 5; i++) await rows(A, "select verify_hidden_pin('1111') v");
  await rejects(as(db, A, "select verify_hidden_pin('5678')"), /pin locked/);
  await rejects(as(db, null, "select verify_hidden_pin('5678')"), DENY);
  // ẩn hội thoại A–C rồi quên PIN
  const ac = (await rows(A, "select get_or_create_direct($1) id", [C]))[0].id;
  await as(db, A, "insert into conversation_prefs(user_id, conversation_id, hidden) values ($1,$2,true) on conflict (user_id, conversation_id) do update set hidden=true", [A, ac]);
  assert.equal((await rows(A, "select hidden from list_conversations() where id=$1", [ac]))[0].hidden, true);
  const n = (await rows(A, "select reset_hidden_pin() n"))[0].n;
  assert.equal(n, 1);
  assert.equal((await rows(A, "select has_hidden_pin() v"))[0].v, false);
  const after = (await rows(A, "select hidden, cleared_at from list_conversations() where id=$1", [ac]))[0];
  assert.equal(after.hidden, false); assert.ok(after.cleared_at);
  assert.equal((await rows(A, "select * from messages where conversation_id=$1", [ac])).length, 0);
  assert.ok((await rows(C, "select * from messages where conversation_id=$1", [ac])).length >= 1, "C không mất tin");
});
test("zalo: Cloud của tôi — hội thoại với chính mình, idempotent, người khác không thấy", async () => {
  const s1 = (await rows(A, "select get_or_create_self() id"))[0].id;
  assert.equal((await rows(A, "select get_or_create_self() id"))[0].id, s1);
  await as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','ghi chú riêng')", [s1, A]);
  assert.equal((await rows(A, "select is_self from list_conversations() where id=$1", [s1]))[0].is_self, true);
  assert.equal((await rows(B, "select * from messages where conversation_id=$1", [s1])).length, 0);
  await rejects(as(db, B, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','x')", [s1, B]), DENY);
  await rejects(as(db, null, "select get_or_create_self()"), DENY);
});
test("tools: bình chọn — tạo hợp lệ, thành viên bầu qua RPC, chọn 1 bị chặn chọn nhiều, người ngoài không thấy/không bầu, khoá bình chọn", async () => {
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body, meta) values ($1,$2,'poll','Một phương án',$3)", [grp, A, { options: ["A"] }]), DENY);
  const [p] = await rows(A, "insert into messages(conversation_id, sender_id, type, body, meta) values ($1,$2,'poll','Họp lúc nào?',$3) returning id", [grp, A, { options: ["Sáng", "Chiều", "Tối"], multi: false }]);
  await as(db, B, "select vote_poll($1, $2)", [p.id, [1]]);
  await rejects(as(db, B, "select vote_poll($1, $2)", [p.id, [0, 1]]), /single choice/);
  await rejects(as(db, B, "select vote_poll($1, $2)", [p.id, [5]]), /bad option/);
  await rejects(as(db, C, "select vote_poll($1, $2)", [p.id, [0]]), /not a member/);
  await rejects(as(db, B, "insert into poll_votes(message_id, user_id, conversation_id, options) values ($1,$2,$3,'{2}')", [p.id, D, grp]), DENY);
  assert.deepEqual((await rows(A, "select options from poll_votes where message_id=$1", [p.id]))[0].options, [1]);
  assert.equal((await rows(C, "select * from poll_votes where message_id=$1", [p.id])).length, 0);
  await as(db, B, "select vote_poll($1, '{}')", [p.id]);
  assert.deepEqual((await rows(A, "select options from poll_votes where message_id=$1 and user_id=$2", [p.id, B]))[0].options, []);
  await rejects(as(db, B, "select close_poll($1)", [p.id]), /cannot close/);
  await as(db, A, "select close_poll($1)", [p.id]);
  await rejects(as(db, B, "select vote_poll($1, $2)", [p.id, [0]]), /poll closed/);
  await rejects(as(db, A, "update messages set meta = '{\"options\":[\"x\",\"y\"]}' where id=$1", [p.id]), DENY);
  assert.equal((await rows(A, "select meta->>'closed' c from messages where id=$1", [p.id]))[0].c, "true", "không sửa trực tiếp được meta");
});
test("tools: nhắc hẹn cần thời gian; ghi chú ghim được; thu hồi được", async () => {
  await rejects(as(db, A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'reminder','Thiếu giờ')", [grp, A]), DENY);
  const [r] = await rows(A, "insert into messages(conversation_id, sender_id, type, body, meta) values ($1,$2,'reminder','Nộp hồ sơ',$3) returning id", [grp, A, { at: "2026-12-10T02:00:00Z" }]);
  const [n] = await rows(B, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'note','Mật mã wifi văn phòng: hỏi lễ tân') returning id", [grp, B]);
  await as(db, B, "select pin_message($1, true)", [n.id]);
  assert.ok((await rows(A, "select pinned_at from messages where id=$1", [n.id]))[0].pinned_at);
  await as(db, A, "select recall_message($1)", [r.id]);
  assert.ok((await rows(B, "select recalled_at from messages where id=$1", [r.id]))[0].recalled_at);
});
test("push: thiết bị chỉ chủ thấy/xoá; đăng ký qua RPC, endpoint chuyển sang người đăng nhập sau; không ghi trực tiếp", async () => {
  const ep = "https://fcm.googleapis.com/fcm/send/abc123";
  await as(db, A, "select register_push($1,'p256','authk','Chrome')", [ep]);
  assert.equal((await rows(A, "select endpoint from push_subscriptions")).length, 1);
  assert.equal((await rows(B, "select * from push_subscriptions")).length, 0, "B không thấy thiết bị của A");
  await rejects(as(db, B, "insert into push_subscriptions(user_id, endpoint, p256dh, auth) values ($1,'https://x.y/z','a','b')", [A]), DENY);
  await as(db, B, "delete from push_subscriptions where endpoint=$1", [ep]);
  assert.equal((await rows(A, "select * from push_subscriptions")).length, 1, "B không xoá được thiết bị của A");
  await rejects(as(db, A, "select register_push('http://khong-an-toan/x','p','a')"), /violates|check/i);
  await as(db, B, "select register_push($1,'p2','a2','Edge')", [ep]); // cùng trình duyệt, B đăng nhập
  assert.equal((await rows(A, "select * from push_subscriptions")).length, 0);
  assert.equal((await rows(B, "select p256dh from push_subscriptions"))[0].p256dh, "p2");
  await as(db, B, "delete from push_subscriptions where endpoint=$1", [ep]);
  assert.equal((await rows(B, "select * from push_subscriptions")).length, 0);
  await rejects(as(db, null, "select register_push('https://a.b/c','p','a')"), /not signed in|permission denied/i);
});
test("push: cài đặt thông báo riêng từng người; cấu hình bí mật không ai đọc được; trigger không chặn gửi tin", async () => {
  await as(db, A, "insert into notification_settings(user_id, preview, groups) values ($1, false, false)", [A]);
  assert.deepEqual((await rows(A, "select enabled, preview, sound, calls, groups from notification_settings"))[0], { enabled: true, preview: false, sound: true, calls: true, groups: false });
  assert.equal((await rows(B, "select * from notification_settings")).length, 0);
  await rejects(as(db, B, "insert into notification_settings(user_id) values ($1)", [A]), DENY);
  await as(db, B, "update notification_settings set preview = true where user_id=$1", [A]);
  assert.equal((await rows(A, "select preview from notification_settings"))[0].preview, false);
  await rejects(as(db, A, "select * from pichat_private_config"), DENY);
  await rejects(as(db, A, "select pichat_push_hook()"), /permission denied|trigger/i);
  const [m] = await rows(A, "insert into messages(conversation_id, sender_id, type, body) values ($1,$2,'text','vẫn gửi được') returning id", [dm, A]);
  assert.ok(m.id);
});

test("retention: chọn tệp > 90 ngày; loại Cloud của tôi, avatars/sticker, tệp mới, tin chữ; đánh dấu giữ tin nhắn; chạy lại không lặp; người dùng không gọi được", async () => {
  const [{ get_or_create_self: self }] = await rows(A, "select get_or_create_self()");
  const old = "now() - interval '120 days'", recent = "now() - interval '10 days'";
  const ins = async (conv, type, att, when, body = null) => (await db.query(`insert into messages(conversation_id, sender_id, type, body, attachment, created_at) values ($1,$2,$3,$4,$5::jsonb,${when}) returning id`, [conv, A, type, body, att && JSON.stringify(att)])).rows[0].id;
  const file = (conv, n) => ({ path: `conv/${conv}/${A}/${n}`, name: n, size: 1000, mime: "application/pdf" });
  const mImg = await ins(dm, "image", file(dm, "cu.jpg"), old);
  const mVoice = await ins(grp, "voice", file(grp, "cu.webm"), old);
  const mFile = await ins(dm, "file", file(dm, "cu.pdf"), old);
  const mNew = await ins(dm, "image", file(dm, "moi.jpg"), recent);
  const mCloud = await ins(self, "file", file(self, "cloud.pdf"), old);
  const mText = await ins(dm, "text", null, old, "tin chữ cũ");
  const mSticker = await ins(dm, "sticker", null, old);
  const mAvatarLike = await ins(dm, "image", { path: `${A}/avatar.png`, name: "avatar.png" }, old);
  const sel = async (days) => (await db.query("select * from retention_select(100, $1)", [days ?? null])).rows;
  let ids = (await sel()).map((r) => r.message_id).sort();
  assert.deepEqual(ids, [mImg, mVoice, mFile].sort(), "chỉ ảnh/ghi âm/file cũ trong chat thường");
  assert.ok(!ids.includes(mCloud) && !ids.includes(mNew) && !ids.includes(mText) && !ids.includes(mSticker) && !ids.includes(mAvatarLike));
  assert.equal(Number((await db.query("select files from retention_count()")).rows[0].files), 3);
  assert.equal((await sel(200)).length, 0, "ngưỡng ngày cấu hình được");
  assert.equal((await sel(1)).length, 4, "ngưỡng 1 ngày bị nâng lên tối thiểu 7 ngày → thêm tệp 10 ngày, vẫn không có Cloud");
  assert.equal((await db.query("select retention_days() d")).rows[0].d, 90);
  await db.query("update pichat_private_config set value='5' where key='retention_days'");
  assert.equal((await sel()).length, 4, "cấu hình 5 ngày bị nâng lên 7"); await db.query("update pichat_private_config set value='90' where key='retention_days'");
  assert.equal((await db.query("select retention_mark($1::uuid[]) n", [[mImg, mVoice, mCloud, mNew]])).rows[0].n, 2, "chỉ đánh dấu mục thật sự hết hạn (Cloud/mới thì không)");
  const m = (await db.query("select attachment, attachment_expired_at, type, body from messages where id=$1", [mImg])).rows[0];
  assert.ok(m.attachment_expired_at && !m.attachment.path && m.attachment.name === "cu.jpg" && m.type === "image");
  assert.equal((await db.query("select attachment->>'path' p from messages where id=$1", [mCloud])).rows[0].p, `conv/${self}/${A}/cloud.pdf`);
  assert.equal((await db.query("select count(*)::int n from messages where id=any($1::uuid[])", [[mImg, mVoice, mFile, mNew, mCloud, mText, mSticker, mAvatarLike]])).rows[0].n, 8, "không xoá dòng tin nhắn nào");
  assert.deepEqual((await sel()).map((r) => r.message_id), [mFile], "chạy lại chỉ còn mục chưa xử lý");
  assert.equal((await db.query("select retention_mark($1::uuid[]) n", [[mImg, mVoice]])).rows[0].n, 0, "idempotent");
  assert.equal((await rows(A, "select app_retention_days() d"))[0].d, 90);
  await rejects(as(db, A, "select * from retention_select(10)"), /permission denied/i);
  await rejects(as(db, A, "select retention_mark(array[gen_random_uuid()])"), /permission denied/i);
  await rejects(as(db, null, "select app_retention_days()"), /permission denied/i);
  await db.query("set role service_role"); const r = await db.query("select count(*)::int n from retention_select(10)"); await db.query("reset role");
  assert.equal(r.rows[0].n, 1);
});

test("status dot: đếm tin khẩn cấp / @nhắc (kể cả @All) / cuộc gọi nhỡ chưa đọc; hết khi đã đọc; thu hồi không tính; người khác không thấy; meta cuộc gọi sai bị chặn", async () => {
  const mine = async (u, conv) => (await rows(u, "select unread, urgent_unread, mention_unread, missed_calls from list_conversations() where id=$1", [conv]))[0];
  const ins = (u, type, meta, body = 'x') => db.query("insert into messages(conversation_id, sender_id, type, body, meta) values ($1,$2,$3,$4,$5::jsonb) returning id", [grp, u, type, type === 'call_log' ? null : body, meta && JSON.stringify(meta)]).then((r) => r.rows[0].id);
  await db.query("insert into message_reads(conversation_id,user_id,last_read_at) values ($1,$2,now()) on conflict (conversation_id,user_id) do update set last_read_at=now()", [grp, B]);
  await db.query("select pg_sleep(0.01)");
  await ins(A, 'text', null);
  await db.query("select pg_sleep(0.01)");
  assert.deepEqual(await mine(B, grp), { unread: 1, urgent_unread: 0, mention_unread: 0, missed_calls: 0 });
  const u1 = await ins(A, 'text', { priority: 'urgent' });
  await ins(A, 'text', { mentions: [{ id: B, name: 'B' }] });
  await ins(A, 'text', { mentions: [{ id: 'all', name: 'All' }] });
  await ins(A, 'call_log', { kind: 'voice', status: 'missed' });
  await ins(A, 'call_log', { kind: 'video', status: 'ended' });
  await ins(A, 'text', { priority: 'important' });
  const r = await mine(B, grp);
  assert.deepEqual([r.urgent_unread, r.mention_unread, r.missed_calls], [1, 2, 1]);
  await db.query("update messages set recalled_at=now(), body=null where id=$1", [u1]);
  assert.equal((await mine(B, grp)).urgent_unread, 0, 'tin khẩn cấp đã thu hồi không tính');
  const a = await mine(A, grp); assert.deepEqual([a.urgent_unread, a.mention_unread, a.missed_calls], [0, 0, 0], 'tin của chính mình không tính');
  await db.query("insert into message_reads(conversation_id,user_id,last_read_at) values ($1,$2,now()) on conflict (conversation_id,user_id) do update set last_read_at=now()", [grp, B]);
  const r2 = await mine(B, grp); assert.deepEqual([r2.unread, r2.urgent_unread, r2.mention_unread, r2.missed_calls], [0, 0, 0, 0], 'đã đọc thì hết');
  await rejects(db.query("insert into messages(conversation_id, sender_id, type, meta) values ($1,$2,'call_log',$3::jsonb)", [grp, A, JSON.stringify({ kind: 'fax', status: 'missed' })]), /invalid call log/);
  await rejects(as(db, null, "select * from list_conversations()"), /permission denied/i);
});
test("hiệu ứng tin nhắn (011): chỉ 'love'/'petals'/'fireworks' trên tin chữ do chính mình gửi; không sửa được sau khi gửi; người trong hội thoại thấy, người ngoài không", async () => {
  const send = (u, type, effect, conv = grp) => as(db, u, "insert into messages(conversation_id, sender_id, type, body, effect) values ($1,$2,$3,'anh yêu em',$4) returning id, effect", [conv, u, type, effect]);
  for (const e of ['love', 'petals', 'fireworks']) assert.equal((await send(A, 'text', e)).rows[0].effect, e);
  assert.equal((await send(A, 'text', null)).rows[0].effect, null, 'không hiệu ứng vẫn gửi bình thường');
  await rejects(send(A, 'text', 'confetti'), /violates|check/i);
  await rejects(send(A, 'note', 'love'), DENY);
  await rejects(as(db, B, "insert into messages(conversation_id, sender_id, type, body, effect) values ($1,$2,'text','x','love')", [grp, A]), DENY);
  const id = (await send(A, 'text', 'love')).rows[0].id;
  await rejects(as(db, A, "update messages set effect=null where id=$1", [id]), DENY);
  assert.equal((await rows(A, "select effect from messages where id=$1", [id]))[0].effect, 'love', 'client không có quyền UPDATE → không đổi được');
  assert.equal((await rows(B, "select effect from messages where id=$1", [id]))[0].effect, 'love', 'thành viên khác thấy hiệu ứng');
  assert.equal((await rows(D, "select effect from messages where id=$1", [id])).length, 0, 'người ngoài không thấy tin');
});

test("AI (015): danh sách cho phép + giới hạn 30 lượt/giờ + lịch sử riêng", async () => {
  await db.query("insert into pichat_ai_allow(user_id) values ($1)", [A]); // admin thêm chủ dự án
  assert.equal((await rows(A, "select pichat_ai_status() s"))[0].s.allowed, true);
  assert.equal((await rows(B, "select pichat_ai_status() s"))[0].s.allowed, false, "người thường không được phép");
  assert.equal((await rows(B, "select * from pichat_ai_allow")).length, 0, "không thấy danh sách của người khác");
  await rejects(as(db, B, "insert into pichat_ai_allow(user_id) values ($1)", [B]), DENY);
  assert.equal((await rows(B, "select pichat_ai_take('better', 30) r"))[0].r.reason, "forbidden");
  for (let i = 0; i < 30; i++) assert.equal((await rows(A, "select pichat_ai_take('better', 30) r"))[0].r.ok, true);
  const lim = (await rows(A, "select pichat_ai_take('better', 30) r"))[0].r;
  assert.equal(lim.ok, false); assert.equal(lim.reason, "rate_limited"); assert.ok(lim.retry_after > 0);
  await rejects(as(db, A, "insert into pichat_ai_usage(user_id) values ($1)", [A]), DENY);
  await rejects(as(db, A, "delete from pichat_ai_usage"), DENY);
  await as(db, A, "insert into pichat_ai_chat(user_id, role, content) values ($1,'user','xin chào')", [A]);
  assert.equal((await rows(A, "select * from pichat_ai_chat")).length, 1);
  assert.equal((await rows(B, "select * from pichat_ai_chat")).length, 0, "người khác không đọc được lịch sử AI");
  await rejects(as(db, B, "insert into pichat_ai_chat(user_id, role, content) values ($1,'user','x')", [B]), DENY);
  await rejects(as(db, B, "insert into pichat_ai_chat(user_id, role, content) values ($1,'user','x')", [A]), DENY);
  assert.equal((await db.query("select * from pichat_ai_chat")).rows.length, 1);
  await rejects(as(db, null, "select * from pichat_ai_chat"), DENY);
});

test("Phím tắt AI (016): chỉ chủ tạo token, chỉ lưu hash, thu hồi được, dùng chung giới hạn", async () => {
  await db.query("delete from pichat_ai_usage");
  await rejects(as(db, B, "select pichat_ai_token_create('x')"), /chủ dự án|permission|42501/i);
  const t = (await rows(A, "select pichat_ai_token_create('iPhone') r"))[0].r;
  assert.match(t.token, /^pcs_[0-9a-f]{64}$/);
  assert.equal((await rows(A, "select id, label, revoked_at from pichat_ai_tokens")).length, 1);
  await rejects(as(db, A, "select token_hash from pichat_ai_tokens"), DENY);
  assert.equal((await rows(B, "select id from pichat_ai_tokens")).length, 0, "người khác không thấy token của chủ");
  await rejects(as(db, A, "insert into pichat_ai_tokens(user_id, token_hash) values ($1, 'x')", [A]), DENY);
  await rejects(as(db, A, "select pichat_ai_shortcut_take('x')"), DENY);
  const hash = (await db.query("select token_hash h from pichat_ai_tokens")).rows[0].h;
  assert.notEqual(hash, t.token); assert.equal(hash.length, 64);
  const take = async (h) => (await db.query("select pichat_ai_shortcut_take($1, 'shortcut:better', 30) r", [h])).rows[0].r;
  assert.equal((await take("sai")).reason, "unauthenticated");
  assert.equal((await take(hash)).ok, true);
  assert.ok((await db.query("select last_used_at from pichat_ai_tokens")).rows[0].last_used_at, "ghi last_used_at");
  for (let i = 0; i < 29; i++) assert.equal((await take(hash)).ok, true);
  assert.equal((await take(hash)).reason, "rate_limited", "đủ 30 lượt");
  assert.equal((await rows(A, "select pichat_ai_take('better', 30) r"))[0].r.reason, "rate_limited", "giới hạn dùng chung với app");
  await db.query("delete from pichat_ai_usage");
  assert.equal((await rows(A, "select pichat_ai_token_revoke($1) r", [t.id]))[0].r, true);
  assert.equal((await take(hash)).reason, "unauthenticated", "token thu hồi → 401");
  const t3 = (await rows(A, "select pichat_ai_token_create('b') r"))[0].r;
  const h3 = (await db.query("select token_hash h from pichat_ai_tokens where id=$1", [t3.id])).rows[0].h;
  await db.query("delete from pichat_ai_allow where user_id=$1", [A]);
  assert.equal((await take(h3)).reason, "forbidden", "gỡ khỏi allowlist → 403");
  await db.query("insert into pichat_ai_allow(user_id) values ($1)", [A]);
});

test("native push (019): chỉ chủ thấy/xoá token; đăng ký qua RPC, chuyển chủ khi đổi tài khoản; chặn ghi trực tiếp và platform lạ", async () => {
  const tk = "fcm_token_android_demo_1234567890abcdef";
  await as(db, A, "select register_native_push('android', $1, 'Pixel 8', '0.9.4')", [tk]);
  assert.equal((await rows(A, "select token, platform from native_push_tokens")).length, 1);
  assert.equal((await rows(B, "select * from native_push_tokens")).length, 0, "B không thấy token của A");
  await rejects(as(db, B, "insert into native_push_tokens(user_id, platform, token) values ($1, 'android', 'fcm_fake_token_123456789012345')", [A]), DENY);
  await as(db, B, "delete from native_push_tokens where token=$1", [tk]);
  assert.equal((await rows(A, "select * from native_push_tokens")).length, 1, "B không xoá được token của A");
  await rejects(as(db, A, "select register_native_push('windows', $1)", [tk]), /invalid platform/i);
  await rejects(as(db, A, "select register_native_push('android', 'short')"), /invalid token/i);
  await as(db, B, "select register_native_push('android', $1, 'Pixel 8', '0.9.4')", [tk]);
  assert.equal((await rows(A, "select * from native_push_tokens")).length, 0);
  assert.equal((await rows(B, "select token from native_push_tokens"))[0].token, tk);
  await as(db, B, "delete from native_push_tokens where token=$1", [tk]);
  assert.equal((await rows(B, "select * from native_push_tokens")).length, 0);
  await rejects(as(db, null, "select register_native_push('android', $1)", [tk]), /not signed in|permission denied/i);
});
