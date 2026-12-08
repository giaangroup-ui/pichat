// Logic khay hệ thống (thuần, không phụ thuộc Electron → test được): chấm màu, số, nháy, nháy nút taskbar, thông báo.
'use strict';
const LEVELS = ['green', 'yellow', 'red'];
const BLINK_MS = { red: 300, yellow: 550 };
const trayIcon = (level, frame = 'on') => (frame === 'off' ? 'tray-blank' : `tray-${LEVELS.includes(level) ? level : 'green'}`);
const overlayIcon = (level, count) => (level === 'green' || !(count > 0) ? null : `overlay-${level}-${count > 9 ? '9p' : count}`);
const tooltip = (level, count) => (level === 'red' ? `PiChat — ${count} tin chưa đọc (có tin gấp)` : level === 'yellow' ? `PiChat — ${count} tin chưa đọc` : 'PiChat — không có tin chưa đọc');

class TrayController {
  /** io: { setTray(name, tooltip), setOverlay(name|null, desc), flash(on), notify(info), isFocused(), log?(evt) }; timers: { setInterval, clearInterval } */
  constructor(io, timers = { setInterval, clearInterval }) {
    this.io = io; this.t = timers;
    this.level = 'green'; this.count = 0; this.blink = null; this.frame = 'on'; this.peak = 0;
    this.render();
  }
  log(e) { try { this.io.log?.(e); } catch { /* bỏ qua */ } }
  render() {
    this.io.setTray(trayIcon(this.level, this.frame), tooltip(this.level, this.count));
    this.io.setOverlay(overlayIcon(this.level, this.count), tooltip(this.level, this.count));
  }
  update(s) {
    const level = LEVELS.includes(s?.level) ? s.level : 'green';
    const count = Math.max(0, Math.min(9999, Number(s?.count) | 0));
    this.level = level; this.count = count;
    this.log({ ev: 'update', level, count });
    if (this.blink) {
      if (level === 'green' || count < this.peak) this.stopBlink('read');
      else { this.peak = Math.max(this.peak, count); if (level === 'red' && this.blink.kind !== 'red') this.startBlink('red'); }
    }
    this.render();
  }
  newMessage(info = {}) {
    const urgent = !!info.urgent;
    this.log({ ev: 'new', urgent, focused: this.io.isFocused() });
    if (this.io.isFocused()) return false;
    if (urgent) this.level = 'red'; else if (this.level === 'green') this.level = 'yellow';
    this.startBlink(this.level === 'red' ? 'red' : 'yellow');
    this.io.flash(true);
    this.io.notify({ ...info, urgent });
    return true;
  }
  startBlink(kind) {
    if (this.blink) this.t.clearInterval(this.blink.id);
    if (!this.blink) this.peak = this.count;
    const ms = BLINK_MS[kind];
    this.frame = 'off'; this.render();
    const id = this.t.setInterval(() => { this.frame = this.frame === 'on' ? 'off' : 'on'; this.render(); }, ms);
    this.blink = { id, kind, ms };
    this.log({ ev: 'blink', kind, ms });
  }
  stopBlink(why) {
    if (!this.blink) return;
    this.t.clearInterval(this.blink.id); this.blink = null; this.frame = 'on';
    this.log({ ev: 'blink-stop', why }); this.render();
  }
  focus() { this.stopBlink('focus'); this.io.flash(false); }
}
module.exports = { TrayController, trayIcon, overlayIcon, tooltip, BLINK_MS };
