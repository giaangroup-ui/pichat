// Cầu nối an toàn (contextIsolation): web PiChat gọi window.pichatDesktop.*
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const on = (ch, cb) => { if (typeof cb !== 'function') return; ipcRenderer.on(ch, (_e, v) => { try { cb(v); } catch { /* bỏ qua */ } }); };
contextBridge.exposeInMainWorld('pichatDesktop', {
  platform: process.platform,
  version: process.env.PICHAT_APP_VERSION || '',
  update: (s) => ipcRenderer.send('pichat:update', { level: String(s?.level || ''), count: Number(s?.count) || 0 }),
  newMessage: (m) => ipcRenderer.send('pichat:new', { urgent: !!m?.urgent, call: !!m?.call, conv: String(m?.conv || '').slice(0, 64), title: String(m?.title || 'PiChat').slice(0, 120), body: String(m?.body || '').slice(0, 240) }),
  ready: (info) => ipcRenderer.send('pichat:ready', { version: String(info?.version || '') }),
  onOpenConv: (cb) => on('pichat:open-conv', cb),
  onMute: (cb) => on('pichat:mute', cb),
});
