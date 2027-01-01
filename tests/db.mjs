// PGlite harness: stub nền tảng Supabase + migrations PiChat
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
export const MIGRATIONS = ["../supabase/migrations/001_pichat.sql", "../supabase/migrations/002_storage_realtime.sql", "../supabase/migrations/003_hardening.sql", "../supabase/migrations/004_phone.sql", "../supabase/migrations/005_invite.sql", "../supabase/migrations/006_zalo.sql", "../supabase/migrations/007_tools.sql", "../supabase/migrations/008_push.sql", "../supabase/migrations/009_retention.sql", "../supabase/migrations/010_status_dot.sql", "../supabase/migrations/011_effects.sql", "../supabase/migrations/013_list_video.sql", "../supabase/migrations/014_presence.sql", "../supabase/migrations/015_ai_assistant.sql", "../supabase/migrations/016_ai_shortcut_tokens.sql", "../supabase/migrations/017_call_push.sql", "../supabase/migrations/019_native_push.sql", "../supabase/migrations/020_private_secrets.sql"];

export async function makeDb() {
  const db = new PGlite();
  await db.exec(read("./prelude.sql"));
  for (const m of MIGRATIONS) await db.exec(read(m));
  return db;
}
/** Chạy sql với vai trò người dùng uid (authenticated) hoặc anon; topic = realtime.topic() */
export async function as(db, uid, sql, params = [], { topic } = {}) {
  const r = uid ? "authenticated" : "anon";
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role: r } : { role: r })]);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || ""]);
    await tx.query(`select set_config('realtime.topic', $1, true)`, [topic || ""]);
    await tx.exec(`set local role ${r}`);
    return tx.query(sql, params);
  });
}
let n = 0;
export async function signup(db, email, meta = {}, phone = null) {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  await db.query("insert into auth.users(id, email, raw_user_meta_data, phone) values ($1, $2, $3, $4)", [id, email, meta, phone]);
  return id;
}
export async function rejects(p, re) {
  try { await p; } catch (e) { if (re && !re.test(e.message)) throw new Error(`sai lỗi: ${e.message}`); return e; }
  throw new Error("lẽ ra phải bị từ chối");
}
