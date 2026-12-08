'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TrayController, trayIcon, overlayIcon, BLINK_MS } = require('../src/tray-state');
function fakeTimers() { const t = { n: 0, live: new Map(), setInterval(fn, ms) { const id = ++t.n; t.live.set(id, { fn, ms }); return id; }, clearInterval(id) { t.live.delete(id); }, tick(k = 1) { for (let i = 0; i < k; i++) for (const v of [...t.live.values()]) v.fn(); } }; return t; }
function make(focused = false) {
  const calls = { tray: [], overlay: [], flash: [], notify: [] }; let f = focused;
  const io = { setTray: (n) => calls.tray.push(n), setOverlay: (n) => calls.overlay.push(n), flash: (on) => calls.flash.push(on), notify: (i) => calls.notify.push(i), isFocused: () => f };
  const timers = fakeTimers(); const c = new TrayController(io, timers);
  return { c, calls, timers, setFocused: (v) => { f = v; } };
}
test('tên biểu tượng theo màu và số', () => {
  assert.equal(trayIcon('red'), 'tray-red'); assert.equal(trayIcon('bogus'), 'tray-green'); assert.equal(trayIcon('yellow', 'off'), 'tray-blank');
  assert.equal(overlayIcon('green', 3), null); assert.equal(overlayIcon('yellow', 0), null); assert.equal(overlayIcon('yellow', 3), 'overlay-yellow-3'); assert.equal(overlayIcon('red', 25), 'overlay-red-9p');
});
test('mặc định xanh, cập nhật vàng/đỏ đổi khay + overlay', () => {
  const { c, calls } = make();
  assert.equal(calls.tray.at(-1), 'tray-green'); assert.equal(calls.overlay.at(-1), null);
  c.update({ level: 'yellow', count: 2 }); assert.equal(calls.tray.at(-1), 'tray-yellow'); assert.equal(calls.overlay.at(-1), 'overlay-yellow-2');
  c.update({ level: 'red', count: 12 }); assert.equal(calls.tray.at(-1), 'tray-red'); assert.equal(calls.overlay.at(-1), 'overlay-red-9p');
  c.update({ level: 'green', count: 0 }); assert.equal(calls.tray.at(-1), 'tray-green'); assert.equal(calls.overlay.at(-1), null);
});
test('tin mới khi cửa sổ không focus: nháy chậm (vàng), nháy nút taskbar, thông báo; đọc xong thì dừng', () => {
  const { c, calls, timers } = make();
  c.update({ level: 'green', count: 0 });
  assert.equal(c.newMessage({ urgent: false, conv: 'x' }), true);
  assert.equal(c.blink.ms, BLINK_MS.yellow); assert.deepEqual(calls.flash, [true]); assert.equal(calls.notify.length, 1);
  c.update({ level: 'yellow', count: 1 });
  timers.tick(3); const frames = calls.tray.slice(-4);
  assert.ok(frames.includes('tray-blank') && frames.includes('tray-yellow'), frames.join(','));
  c.update({ level: 'green', count: 0 }); assert.equal(c.blink, null); assert.equal(calls.tray.at(-1), 'tray-green'); assert.equal(timers.live.size, 0);
});
test('tin gấp nháy nhanh hơn; tin gấp đến khi đang nháy vàng thì chuyển nhanh', () => {
  const { c } = make();
  c.newMessage({ urgent: false }); c.update({ level: 'yellow', count: 1 }); assert.equal(c.blink.kind, 'yellow');
  c.newMessage({ urgent: true }); assert.equal(c.blink.kind, 'red'); assert.ok(BLINK_MS.red < BLINK_MS.yellow);
  const { c: c2 } = make(); c2.update({ level: 'yellow', count: 1 }); c2.newMessage({ urgent: false }); c2.update({ level: 'red', count: 2 }); assert.equal(c2.blink.kind, 'red');
});
test('focus cửa sổ dừng nháy + tắt nháy taskbar; đang focus thì không nháy/không thông báo', () => {
  const { c, calls, timers, setFocused } = make();
  c.newMessage({ urgent: true }); c.focus(); assert.equal(c.blink, null); assert.equal(calls.flash.at(-1), false); assert.equal(timers.live.size, 0);
  setFocused(true); assert.equal(c.newMessage({ urgent: true }), false); assert.equal(c.blink, null); assert.equal(calls.notify.length, 1);
});
test('đọc một phần (số giảm) cũng dừng nháy; số tăng tiếp thì vẫn nháy', () => {
  const { c } = make();
  c.update({ level: 'yellow', count: 3 }); c.newMessage({}); c.update({ level: 'yellow', count: 4 }); assert.ok(c.blink);
  c.update({ level: 'yellow', count: 5 }); assert.ok(c.blink);
  c.update({ level: 'yellow', count: 2 }); assert.equal(c.blink, null);
});
test('dữ liệu lạ từ web bị chuẩn hoá', () => {
  const { c, calls } = make(); c.update({ level: '<script>', count: 'abc' }); assert.equal(c.level, 'green'); assert.equal(c.count, 0); assert.equal(calls.tray.at(-1), 'tray-green');
});
