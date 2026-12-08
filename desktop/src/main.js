// PiChat cho Windows — vỏ Electron mở trang PiChat thật, giữ đăng nhập, biểu tượng khay có chấm màu + nháy, âm báo do trang web phát.
'use strict';
const { app, BrowserWindow, Tray, Menu, nativeImage, Notification, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { TrayController } = require('./tray-state');

const APP_URL = process.env.PICHAT_URL || 'https://giaangroup-ui.github.io/pichat/';
const ORIGIN = new URL(APP_URL).origin;
const TEST_LOG = process.env.PICHAT_TEST_LOG || '';
const ASSETS = path.join(__dirname, '..', 'assets');
const ALLOWED_NAV = [ORIGIN, 'https://fkccxzworbmxonqtqnnl.supabase.co', 'https://accounts.google.com'];
process.env.PICHAT_APP_VERSION = app.getVersion();

app.setAppUserModelId('vn.giaan.pichat');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let win = null, tray = null, ctrl = null, quitting = false, muteUntil = 0, muteTimer = null;
const icons = new Map();
const img = (name) => { if (!icons.has(name)) icons.set(name, nativeImage.createFromPath(path.join(ASSETS, name + '.png'))); return icons.get(name); };
const testLog = (e) => { if (TEST_LOG) fs.appendFileSync(TEST_LOG, JSON.stringify({ t: Date.now(), ...e }) + '\n'); };

const SETTINGS = () => path.join(app.getPath('userData'), 'settings.json');
function settings() { try { return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8')); } catch { return {}; } }
function saveSettings(p) { const s = { ...settings(), ...p }; try { fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true }); fs.writeFileSync(SETTINGS(), JSON.stringify(s)); } catch { /* bỏ qua */ } return s; }
const autoStart = () => settings().autoStart !== false;
function applyAutoStart(on) {
  saveSettings({ autoStart: on });
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  testLog({ ev: 'autostart', on });
}

function showWin() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function openConv(id) { showWin(); win?.webContents.send('pichat:open-conv', id); testLog({ ev: 'open-conv', id }); }

function notify(info) {
  testLog({ ev: 'notify', urgent: info.urgent, call: info.call, conv: info.conv, title: info.title });
  const n = new Notification({ title: info.title || 'PiChat', body: info.body || 'Bạn có tin nhắn mới', icon: img(info.urgent ? 'tray-red@2x' : 'tray-yellow@2x'), silent: true, urgency: info.urgent ? 'critical' : 'normal', timeoutType: info.urgent ? 'never' : 'default' });
  n.on('click', () => openConv(info.conv));
  if (TEST_LOG) global.__lastNotification = n;
  if (Notification.isSupported()) n.show();
  return n;
}

function setMute(until) {
  muteUntil = until; clearTimeout(muteTimer);
  if (until > Date.now()) muteTimer = setTimeout(() => setMute(0), until - Date.now());
  win?.webContents.send('pichat:mute', muteUntil); testLog({ ev: 'mute', until }); buildMenu();
}
function buildMenu() {
  if (!tray) return;
  const muted = muteUntil > Date.now();
  const items = [
    { label: 'Mở PiChat', click: showWin },
    { type: 'separator' },
    muted ? { label: 'Bật tiếng lại', click: () => setMute(0) } : { label: 'Tắt tiếng 1 giờ', click: () => setMute(Date.now() + 3600e3) },
    { label: 'Khởi động cùng Windows', type: 'checkbox', checked: autoStart(), click: (mi) => applyAutoStart(mi.checked) },
    { type: 'separator' },
    { label: 'Thoát', click: () => { quitting = true; app.quit(); } },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
  testLog({ ev: 'menu', labels: items.filter((i) => i.label).map((i) => i.label) });
}

function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 380, minHeight: 500, show: !hidden, autoHideMenuBar: true, title: 'PiChat', icon: img('app'), backgroundColor: '#1f2023',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), partition: 'persist:pichat', contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  win.removeMenu();
  win.loadURL(APP_URL);
  if (TEST_LOG) { win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) testLog({ ev: 'console', msg: String(msg).slice(0, 300) }); }); win.webContents.on('did-fail-load', (_e, c, d, u) => testLog({ ev: 'fail-load', c, d, u })); win.webContents.on('preload-error', (_e, p, err) => testLog({ ev: 'preload-error', msg: err.message })); }
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); testLog({ ev: 'hide-to-tray' }); } });
  win.on('focus', () => ctrl?.focus());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!ALLOWED_NAV.some((o) => url.startsWith(o))) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
}

function setupPermissions() {
  const ses = session.fromPartition('persist:pichat');
  const ok = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'display-capture']);
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ok.has(perm) && (details.requestingUrl || '').startsWith(ORIGIN)));
  ses.setPermissionCheckHandler((wc, perm, origin) => ok.has(perm) && String(origin || '').startsWith(ORIGIN));
}

function fromApp(e) { try { return new URL(e.senderFrame.url).origin === ORIGIN; } catch { return false; } }

app.on('second-instance', showWin);
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(() => {
  setupPermissions();
  const hidden = process.argv.includes('--hidden');
  createWindow(hidden);
  tray = new Tray(img('tray-green'));
  tray.setToolTip('PiChat');
  tray.on('click', showWin);
  ctrl = new TrayController({
    setTray: (name, tip) => { tray.setImage(img(name)); tray.setToolTip(tip); testLog({ ev: 'tray', name }); },
    setOverlay: (name, desc) => { if (process.platform === 'win32') win?.setOverlayIcon(name ? img(name) : null, name ? desc : ''); testLog({ ev: 'overlay', name }); },
    flash: (on) => { win?.flashFrame(on); testLog({ ev: 'flash', on }); },
    notify,
    isFocused: () => !!win && win.isVisible() && win.isFocused(),
    log: testLog,
  });
  buildMenu();
  if (settings().autoStart === undefined) applyAutoStart(true);
  ipcMain.on('pichat:update', (e, s) => { if (fromApp(e)) ctrl.update(s); });
  ipcMain.on('pichat:new', (e, m) => { if (fromApp(e)) ctrl.newMessage(m); });
  ipcMain.on('pichat:ready', (e, info) => { if (!fromApp(e)) return; testLog({ ev: 'ready', version: info?.version }); if (muteUntil > Date.now()) win.webContents.send('pichat:mute', muteUntil); });
  if (app.isPackaged && !TEST_LOG) {
    try { const { autoUpdater } = require('electron-updater'); const check = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {}); check(); setInterval(check, 6 * 3600e3); } catch { /* bỏ qua */ }
  }
  if (TEST_LOG) require('./test-hooks')({ app, getWin: () => win, getCtrl: () => ctrl, testLog, setMute, openConv, buildMenu, ORIGIN, APP_URL });
});
app.on('window-all-closed', (e) => e.preventDefault());
