import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDb, as, signup, rejects } from "./db.mjs";

test("private secrets (020): anon và authenticated không đọc/ghi được; chỉ service_role qua RPC", async () => {
  const db = await makeDb();
  try {
    const uid = await signup(db, "secret-test@example.com");
    await db.exec("begin; set local role service_role;");
    try {
      await db.query("select public.pichat_set_firebase_secret($1)", ["dummy-test-value"]);
      const r = await db.query("select public.pichat_get_firebase_secret() as v");
      assert.equal(r.rows[0].v, "dummy-test-value");
      await db.exec("commit");
    } catch (e) {
      await db.exec("rollback");
      throw e;
    }
    for (const user of [null, uid]) {
      await rejects(as(db, user, "select * from private.pichat_secrets"), /permission denied/i);
      await rejects(as(db, user, "insert into private.pichat_secrets(name,value) values ('x','y')"), /permission denied/i);
      await rejects(as(db, user, "select public.pichat_get_firebase_secret()"), /permission denied/i);
      await rejects(as(db, user, "select public.pichat_set_firebase_secret('x')"), /permission denied/i);
    }
  } finally {
    await db.close();
  }
});
