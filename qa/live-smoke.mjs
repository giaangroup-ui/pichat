/**
 * Smoke test máy chủ Supabase THẬT (không gửi email): tạo 3 user tạm bằng Admin API (đã xác nhận),
 * đăng nhập mật khẩu, kiểm tra kết bạn / hội thoại / tin nhắn realtime / kênh private / Storage, rồi xoá sạch.
 * Chạy: PICHAT_ENV=/đường/dẫn/env node live-smoke.mjs   (env chứa VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');

const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const URL_ = env.VITE_SUPABASE_URL, ANON = env.VITE_SUPABASE_ANON_KEY, SR = env.SUPABASE_SERVICE_ROLE_KEY;
const admin = createClient(URL_, SR, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = Date.now().toString(36);
const users = {}, clients = {};
let pass = 0, fail = 0, conv = null;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('✔', name); } else { fail++; console.log('✖', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  for (const k of ['a', 'b', 'c']) {
    const email = `pichat-smoke-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Smoke ${k.toUpperCase()}` } });
    if (error) throw new Error('createUser: ' + error.message);
    users[k] = { id: data.user.id, email };
    const c = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await c.auth.signInWithPassword({ email, password });
    if (r.error) throw new Error('signIn: ' + r.error.message);
    await c.realtime.setAuth();
    clients[k] = c;
  }
  const { A, B, C } = { A: clients.a, B: clients.b, C: clients.c };
  ok('3 user tạm đăng nhập được', true);
  const pa = await A.from('profiles').select('id, username, display_name').eq('id', users.a.id).single();
  ok('trigger tạo profile tự động', pa.data?.display_name === 'Smoke A' && /^pichatsmoke/.test(pa.data?.username), JSON.stringify(pa.error));
  { const r = await createClient(URL_, ANON).from('profiles').select('id'); ok('anon không đọc được profiles', !!r.error || r.data?.length === 0); }

  const found = await A.rpc('find_users', { q: users.b.email });
  ok('tìm bạn theo Gmail chính xác', found.data?.length === 1 && found.data[0].id === users.b.id, JSON.stringify(found.error));
  const req = await A.from('contacts').insert({ requester_id: users.a.id, addressee_id: users.b.id }).select().single();
  ok('A gửi lời mời kết bạn', !req.error, JSON.stringify(req.error));
  const selfAccept = await A.from('contacts').update({ status: 'accepted' }).eq('id', req.data.id).select();
  ok('A không tự đồng ý thay B', !selfAccept.data?.length);
  const acc = await B.from('contacts').update({ status: 'accepted' }).eq('id', req.data.id).select();
  ok('B đồng ý kết bạn', acc.data?.[0]?.status === 'accepted', JSON.stringify(acc.error));

  const d = await A.rpc('get_or_create_direct', { other: users.b.id });
  conv = d.data;
  ok('tạo hội thoại 1-1', !!conv, JSON.stringify(d.error));

  // realtime: B nghe postgres_changes + kênh private conv:<id>
  let got = null, typing = null, cStatus = null;
  const ch = B.channel('db-smoke').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => { got = p.new; });
  await new Promise((res) => ch.subscribe((s) => s === 'SUBSCRIBED' && res()));
  const tb = B.channel('conv:' + conv, { config: { private: true } }).on('broadcast', { event: 'typing' }, (p) => { typing = p.payload; });
  await new Promise((res) => tb.subscribe((s) => s === 'SUBSCRIBED' && res()));
  const ta = A.channel('conv:' + conv, { config: { private: true } });
  await new Promise((res) => ta.subscribe((s) => s === 'SUBSCRIBED' && res()));
  const tc = C.channel('conv:' + conv, { config: { private: true } });
  tc.subscribe((s, e) => { cStatus = s; });
  await sleep(1500);
  const t0 = Date.now();
  const sent = await A.from('messages').insert({ conversation_id: conv, sender_id: users.a.id, type: 'text', body: 'Xin chào từ smoke test' }).select().single();
  ok('A gửi tin nhắn', !sent.error, JSON.stringify(sent.error));
  for (let i = 0; i < 100 && !got; i++) await sleep(100);
  ok(`B nhận tin realtime (${Date.now() - t0} ms)`, got?.id === sent.data?.id);
  await ta.send({ type: 'broadcast', event: 'typing', payload: { uid: users.a.id } });
  for (let i = 0; i < 50 && !typing; i++) await sleep(100);
  ok('kênh private "đang soạn tin" A → B', typing?.uid === users.a.id);
  ok('C (người ngoài) bị từ chối kênh private', cStatus !== 'SUBSCRIBED', 'status=' + cStatus);
  ok('C không đọc được tin của hội thoại', (await C.from('messages').select('id').eq('conversation_id', conv)).data?.length === 0);
  const ci = await C.from('messages').insert({ conversation_id: conv, sender_id: users.c.id, type: 'text', body: 'xâm nhập' });
  ok('C không chèn được tin vào hội thoại', !!ci.error);
  const rc = await B.rpc('recall_message', { msg: sent.data.id });
  ok('B không thu hồi được tin của A', !!rc.error);
  ok('A thu hồi tin của mình', !(await A.rpc('recall_message', { msg: sent.data.id })).error);

  // storage
  const path = `conv/${conv}/${users.a.id}/smoke.txt`;
  const up = await A.storage.from('chat').upload(path, new Blob(['tep thu nghiem PiChat'], { type: 'text/plain' }));
  ok('A (thành viên) tải tệp lên kho riêng tư', !up.error, JSON.stringify(up.error));
  const sb = await B.storage.from('chat').createSignedUrl(path, 60);
  const txt = sb.data ? await (await fetch(sb.data.signedUrl)).text() : '';
  ok('B (thành viên) tải về được', txt === 'tep thu nghiem PiChat', JSON.stringify(sb.error));
  const sc = await C.storage.from('chat').createSignedUrl(path, 60);
  ok('C (người ngoài) không lấy được link tải', !!sc.error || !sc.data);
  const uc = await C.storage.from('chat').upload(`conv/${conv}/${users.c.id}/x.txt`, new Blob(['x']));
  ok('C (người ngoài) không tải lên được vào hội thoại', !!uc.error);
  const pub = await fetch(`${URL_}/storage/v1/object/public/chat/${path}`);
  ok('link public của bucket chat bị chặn', pub.status >= 400, 'status ' + pub.status);

  // cuộc gọi
  const call = await A.from('calls').insert({ conversation_id: conv, caller_id: users.a.id, callee_id: users.b.id, kind: 'video' }).select().single();
  ok('A tạo cuộc gọi tới B', !call.error, JSON.stringify(call.error));
  const cu = await B.from('calls').update({ status: 'accepted', answered_at: new Date().toISOString() }).eq('id', call.data.id).select();
  ok('B nhận cuộc gọi', cu.data?.[0]?.status === 'accepted', JSON.stringify(cu.error));
  for (const c of [A, B, C]) await c.removeAllChannels();
} catch (e) { fail++; console.log('✖ LỖI', e.message); }
finally {
  // dọn dẹp
  try {
    if (conv) {
      const { data: objs } = await admin.storage.from('chat').list(`conv/${conv}/${users.a?.id}`);
      if (objs?.length) await admin.storage.from('chat').remove(objs.map((o) => `conv/${conv}/${users.a.id}/${o.name}`));
      await admin.from('conversations').delete().eq('id', conv);
    }
    for (const u of Object.values(users)) await admin.auth.admin.deleteUser(u.id);
    const left = await admin.from('profiles').select('id').like('username', 'pichatsmoke%');
    console.log(`đã dọn dẹp: ${Object.keys(users).length} user, còn lại profile smoke = ${left.data?.length}`);
  } catch (e) { console.log('dọn dẹp lỗi:', e.message); }
  console.log(`\n${pass} đạt / ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
