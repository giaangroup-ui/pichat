/** Khung chat trên nhiều điện thoại giả lập (iPhone SE/14/15/Pro Max, Android nhỏ, Galaxy, ngang) – trang thật. PICHAT_ENV=... node qa/live-phones.mjs [URL] */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
import { checkPhones, seedPhoneData } from './lib-phones.mjs';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(process.env.PICHAT_ENV, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SITE = process.argv.find((a) => a.startsWith('http')) || 'https://giaangroup-ui.github.io/pichat/';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const tag = Date.now().toString(36); const users = {}, sessions = {}; let conv;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 90000, args: ['--no-sandbox'] });
let code = 0;
try {
  for (const k of ['a', 'b']) {
    const email = `pichat-ph-${tag}-${k}@example.com`, password = crypto.randomUUID() + 'Aa1!';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: k === 'a' ? 'Âm Điện Thoại' : 'Bình Điện Thoại' } }); if (error) throw error; users[k] = data.user.id;
    const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }); const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error; sessions[k] = s.data.session;
    if (k === 'a') globalThis.ca = c; else globalThis.cb = c;
  }
  const r = await ca.from('contacts').insert({ requester_id: users.a, addressee_id: users.b }).select('id').single(); if (r.error) throw r.error; await cb.from('contacts').update({ status: 'accepted' }).eq('id', r.data.id);
  conv = (await ca.rpc('get_or_create_direct', { other: users.b })).data;
  const wide = `conv/${conv}/${users.b}/wide.png`; const up = await admin.storage.from('chat').upload(wide, fs.readFileSync('/tmp/pichat-wide.png'), { contentType: 'image/png' }); if (up.error) throw up.error;
  await seedPhoneData(admin, { conv, a: users.a, b: users.b, wideImagePath: wide });
  const res = await checkPhones({ b, SITE, ref, session: sessions.b, conv, shots: '/workspace/pichat/qa-shots/' });
  fs.writeFileSync('/tmp/phones-result.json', JSON.stringify(res, null, 1));
  code = res.every((x) => x.ok) ? 0 : 1; console.log(`\n${res.filter((x) => x.ok).length}/${res.length} thiết bị đạt`);
} catch (e) { console.log('LỖI', e.message); code = 1; }
finally {
  await b.close().catch(() => {});
  if (conv) { await admin.storage.from('chat').remove([`conv/${conv}/${users.b}/wide.png`]); await admin.from('conversations').delete().eq('id', conv); }
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  process.exit(code);
}
