import { test } from "node:test";
import assert from "node:assert/strict";
import { statusOf, convLevel } from "../web/src/status.js";
const c = (o) => ({ id: Math.random().toString(36), unread: 0, ...o });

test("xanh: không có gì chưa đọc", () => {
  assert.deepEqual(statusOf([]), { level: "green", count: 0 });
  assert.deepEqual(statusOf([c({}), c({ unread: 3, id: "a" })].map((x) => x)), { level: "yellow", count: 3 });
});
test("vàng: tin chưa đọc bình thường, đếm số", () => {
  assert.deepEqual(statusOf([c({ unread: 2 }), c({ unread: 1 })]), { level: "yellow", count: 3 });
});
test("đỏ: tin khẩn cấp / @nhắc / @All / cuộc gọi nhỡ chưa xem", () => {
  assert.equal(statusOf([c({ unread: 1, urgent_unread: 1 })]).level, "red");
  assert.equal(statusOf([c({ unread: 1, mention_unread: 1 })]).level, "red");
  assert.equal(statusOf([c({ unread: 2, missed_calls: 1 })]).level, "red");
});
test("tắt thông báo: không tính (vàng) nhưng @nhắc vẫn đỏ; tin khẩn cấp và cuộc gọi nhỡ vẫn đỏ dù đã tắt thông báo", () => {
  const future = new Date(Date.now() + 3600e3).toISOString();
  assert.deepEqual(statusOf([c({ unread: 5, muted_until: future })]), { level: "green", count: 0 });
  assert.equal(statusOf([c({ unread: 5, muted_until: future, mention_unread: 1 })]).level, "red");
  assert.equal(statusOf([c({ unread: 1, muted_until: future, missed_calls: 1 })]).level, "red");
  const past = new Date(Date.now() - 1000).toISOString();
  assert.equal(statusOf([c({ unread: 2, muted_until: past })]).level, "yellow");
});
test("hội thoại đang mở, ẩn, Cloud của tôi không tính", () => {
  assert.equal(statusOf([c({ id: "x", unread: 4, urgent_unread: 1 })], { activeId: "x" }).level, "green");
  assert.equal(statusOf([c({ unread: 4, hidden: true })]).level, "green");
  assert.equal(statusOf([c({ unread: 4, is_self: true })]).level, "green");
});
test("đánh dấu chưa đọc thủ công → vàng", () => {
  assert.deepEqual(statusOf([c({ marked_unread: true })]), { level: "yellow", count: 1 });
});
test("mức từng hội thoại", () => {
  assert.equal(convLevel(c({ unread: 1 })), "yellow");
  assert.equal(convLevel(c({ unread: 1, urgent_unread: 1 })), "red");
  assert.equal(convLevel(c({})), null);
  assert.equal(convLevel(c({ id: "a", unread: 1 }), { activeId: "a" }), null);
});
