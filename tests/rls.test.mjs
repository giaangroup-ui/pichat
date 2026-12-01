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
