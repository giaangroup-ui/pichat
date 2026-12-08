// Chỉ dùng khi chạy kiểm thử (PICHAT_TEST_LOG): kịch bản tự động trên bản demo của web để kiểm tra cầu nối + khay + nháy. Không đóng gói vào bản cài.
'use strict';
const { BrowserWindow } = require('electron');
const fs = require('fs');
module.exports = function run({ app, getWin, getCtrl, testLog, setMute, APP_URL }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (w, code) => w.webContents.executeJavaScript(code, true);
  const until = async (fn, label, ms = 20000) => { const t0 = Date.now(); for (;;) { try { if (await fn()) return; } catch { /* thử lại */ } if (Date.now() - t0 > ms) throw new Error('quá thời gian: ' + label); await sleep(150); } };
  const step = (name, extra = {}) => testLog({ ev: 'step', name, ...extra });
  const clickConv = (name) => `(() => { const b = [...document.querySelectorAll('.conv-item')].find((x) => x.querySelector('.conv-name')?.textContent === ${JSON.stringify(name)}); if (!b) return false; b.click(); return true; })()`;
  const send = (text) => `(() => { const i = document.querySelector('.composer-input'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.send-btn').click(); return true; })()`;
  const shot = async (w, file) => { const im = await w.webContents.capturePage(); fs.writeFileSync(file, im.toPNG()); };
  const SHOTS = process.env.PICHAT_SHOTS || '';
  (async () => {
    const win = getWin(); const ctrl = getCtrl();
    try {
      await sleep(4000); step('b-probe', { info: await js(win, `location.href + ' | ' + document.title + ' | ' + document.body.innerText.slice(0, 200) + ' | pd=' + !!window.pichatDesktop`).catch((e) => 'ERR ' + e.message) });
      await until(() => js(win, `!!document.querySelector('.conv-item')`), 'B tải xong');
      await until(() => js(win, `!!window.pichatDesktop && document.documentElement.classList.contains('in-desktop')`), 'cầu nối');
      step('b-loaded', { level: ctrl.level, count: ctrl.count, bridge: true });
      const a = new BrowserWindow({ show: false, webPreferences: { partition: 'persist:pichat', contextIsolation: true, backgroundThrottling: false } });
      await a.loadURL(APP_URL.replace('as=b', 'as=a'));
      await until(() => js(a, `!!document.querySelector('.conv-item')`), 'A tải xong');
      await js(win, `location.hash = ''`); await sleep(400);
      win.hide(); await sleep(400); step('b-hidden', { focused: win.isFocused(), visible: win.isVisible() });
      await until(() => js(a, clickConv('Minh Thư')), 'A mở chat'); await until(() => js(a, `!!document.querySelector('.composer-input')`), 'A composer');
      await js(a, send('Tin thường từ kiểm thử app Windows'));
      await until(() => ctrl.blink && ctrl.blink.kind === 'yellow', 'nháy vàng');
      step('normal-blink', { ms: ctrl.blink.ms, level: ctrl.level, count: ctrl.count });
      await sleep(1300);
      await js(a, `document.querySelector('.tool-more').click()`); await sleep(300);
      await until(() => js(a, `(() => { const b = [...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Đánh dấu tin khẩn cấp')); if (!b) return false; b.click(); return true; })()`), 'menu khẩn cấp');
      await js(a, send('GẤP: duyệt bản vẽ ngay'));
      await until(() => ctrl.blink && ctrl.blink.kind === 'red' && ctrl.level === 'red', 'nháy đỏ');
      step('urgent-blink', { ms: ctrl.blink.ms, level: ctrl.level, count: ctrl.count });
      await sleep(1000);
      setMute(Date.now() + 3600e3);
      await until(() => js(win, `Number(document.documentElement.dataset.mute || 0) > Date.now()`), 'web nhận tắt tiếng');
      step('mute-bridged'); setMute(0);
      const n = global.__lastNotification;
      if (n) n.emit('click'); else throw new Error('không có thông báo');
      await until(() => js(win, `location.hash.startsWith('#/c/')`), 'bấm thông báo mở đúng chat');
      const hash = await js(win, 'location.hash'); step('notification-opened', { hash, visible: win.isVisible(), focused: win.isFocused() });
      await until(() => !ctrl.blink, 'dừng nháy khi đọc/focus');
      step('blink-stopped');
      await js(win, `location.hash = ''`); await sleep(500);
      await js(win, `document.querySelector('.icon-btn.sm[aria-label="Thêm"]')?.click()`); await sleep(300);
      await js(win, `[...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((b) => b.textContent.includes('Đánh dấu đã đọc tất cả'))?.click()`);
      await until(() => ctrl.level === 'green', 'xanh khi đọc hết');
      step('green', { count: ctrl.count });
      if (SHOTS) {
        win.setSize(1100, 800); await js(win, `document.querySelector('#rail-gear').click()`); await sleep(300);
        await js(win, `[...document.querySelectorAll('.ctx-menu [role=menuitem]')].find((x) => x.textContent.includes('Cài đặt')).click()`);
        await until(() => js(win, `!!document.querySelector('#snd-sec')`), 'cài đặt âm');
        await js(win, `document.querySelector('#snd-sec').scrollIntoView({ block: 'center' })`); await sleep(3500); await js(win, `document.querySelectorAll('.toast, .toasts > *, .inapp-banner, .notif-banner').forEach((x) => x.remove())`);
        await shot(win, SHOTS + 'desktop-app-sound-settings.png');
        step('shot', { nullText: await js(win, `document.querySelector('#snd-sec').innerText.includes('null')`), has: await js(win, `!!document.querySelector('#desktop-sec') && document.querySelector('#desktop-sec').textContent.includes('Bạn đang dùng app')`), download: await js(win, `!!document.querySelector('#download-win')`) });
      }
      win.close(); await sleep(300);
      step('close-to-tray', { destroyed: win.isDestroyed(), visible: !win.isDestroyed() && win.isVisible() });
      a.destroy(); testLog({ ev: 'done' });
      setTimeout(() => app.quit(), 300);
    } catch (e) { testLog({ ev: 'error', msg: e.message }); setTimeout(() => app.exit(1), 300); }
  })();
};
