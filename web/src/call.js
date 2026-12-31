/** Cuộc gọi 1-1 WebRTC. Báo chuông qua bảng calls (realtime), tín hiệu SDP/ICE qua kênh call:<id>. */
import { h, avatar, fmtDur, toast } from './util.js';
import { ic } from './icons.js';
import { startRing, stopRing, endTone } from './sound.js';
import { isDesktop, sendNewMessage } from './desktop.js';
import { stopNativeRinging } from './native.js';
import { showCallNotice, closeCallNotice } from './push.js';

const RING_TIMEOUT = 40000;

export function createCallManager(api, { profileOf, onLog }) {
  let cur = null; // phiên gọi hiện tại
  const qa = (window.__pichatCall = { state: 'idle', pcState: null, iceState: null, remoteVideoTracks: 0, remoteAudioTracks: 0, iceSent: 0, iceRecv: 0, history: [] });
  if (import.meta.env.VITE_DEMO_MODE === 'true') Object.defineProperty(qa, 'pc', { get: () => cur?.pc, enumerable: false });
  const setQa = (patch) => Object.assign(qa, patch);

  async function getMedia(kind, facing = 'user') {
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: kind === 'video' ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false });
  }

  function makePc() {
    const pc = new RTCPeerConnection({ iceServers: api.iceServers() });
    pc.onicecandidate = (e) => { if (e.candidate) { qa.iceSent++; cur?.sig?.send({ t: 'ice', c: e.candidate.toJSON() }); } };
    pc.oniceconnectionstatechange = () => setQa({ iceState: pc.iceConnectionState });
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      cur.remote = stream;
      ui.remoteVideo.srcObject = stream;
      ui.remoteVideo.play?.().catch(() => {});
      setQa({ remoteVideoTracks: stream.getVideoTracks().length, remoteAudioTracks: stream.getAudioTracks().length });
    };
    pc.onconnectionstatechange = () => {
      setQa({ pcState: pc.connectionState });
      if (!cur || cur.pc !== pc) return;
      if (pc.connectionState === 'connected' && !cur.startedAt) {
        cur.startedAt = Date.now(); setState('active');
        cur.timer = setInterval(() => (ui.status.textContent = fmtDur((Date.now() - cur.startedAt) / 1000)), 1000);
        ui.status.textContent = '00:00';
      } else if (pc.connectionState === 'failed') {
        toast('Kết nối cuộc gọi thất bại (mạng chặn — cần máy chủ TURN).');
        hangup();
      } else if (pc.connectionState === 'disconnected') {
        clearTimeout(cur.discTimer);
        cur.discTimer = setTimeout(() => { if (cur?.pc === pc && pc.connectionState !== 'connected') hangup(); }, 10000);
      }
    };
    cur.local.getTracks().forEach((t) => pc.addTrack(t, cur.local));
    return pc;
  }
  async function flushIce() { const pc = cur.pc; for (const c of cur.iceQ.splice(0)) { try { await pc.addIceCandidate(c); } catch {} } }

  async function onSignal(d) {
    if (!cur) return;
    try {
      if (d.t === 'ready' && cur.role === 'caller' && !cur.pc) {
        cur.pc = makePc();
        const offer = await cur.pc.createOffer();
        await cur.pc.setLocalDescription(offer);
        cur.sig.send({ t: 'offer', sdp: cur.pc.localDescription.toJSON() });
        stopRing(); setState('connecting');
      } else if (d.t === 'offer' && cur.role === 'callee' && cur.pc && !cur.pc.remoteDescription) {
        clearInterval(cur.readyTimer);
        await cur.pc.setRemoteDescription(d.sdp);
        await flushIce();
        const ans = await cur.pc.createAnswer();
        await cur.pc.setLocalDescription(ans);
        cur.sig.send({ t: 'answer', sdp: cur.pc.localDescription.toJSON() });
      } else if (d.t === 'answer' && cur.role === 'caller' && cur.pc && !cur.pc.remoteDescription) {
        await cur.pc.setRemoteDescription(d.sdp);
        await flushIce();
      } else if (d.t === 'ice') {
        qa.iceRecv++;
        if (cur.pc?.remoteDescription) await cur.pc.addIceCandidate(d.c).catch(() => {});
        else cur.iceQ.push(d.c);
      } else if (d.t === 'cam') {
        ui.root.classList.toggle('remote-cam-off', !d.on);
      } else if (d.t === 'hangup') {
        finish(d.reason || 'ended', false);
      }
    } catch (e) { console.warn('[pichat] signal', e); }
  }

  // ───────── UI ─────────
  const ui = {};
  function buildUi(peer, kind, convTitle) {
    ui.remoteVideo = h('video', { class: 'call-remote', autoplay: true, playsinline: true });
    ui.localVideo = h('video', { class: 'call-local', autoplay: true, playsinline: true, muted: true });
    ui.localVideo.muted = true;
    ui.name = h('div', { class: 'call-name' }, convTitle || peer?.display_name || 'Cuộc gọi');
    ui.status = h('div', { class: 'call-status' }, '');
    const btn = (name, label, cls, on) => { const b = h('button', { class: 'call-btn ' + cls, 'aria-label': label, title: label, onclick: on }, ic(name), h('small', {}, label)); return b; };
    ui.btnMute = btn('mic', 'Tắt mic', 'ghost', toggleMute);
    ui.btnCam = btn('video', 'Tắt camera', 'ghost video-only', toggleCam);
    ui.btnFlip = btn('flip', 'Đổi camera', 'ghost video-only', flipCam);
    ui.btnSpk = btn('speaker', 'Loa ngoài', 'ghost', toggleSpeaker);
    ui.btnEnd = btn('end', 'Kết thúc', 'end', () => hangup());
    ui.btnDecline = btn('end', 'Từ chối', 'end', decline);
    ui.btnAccept = btn(kind === 'video' ? 'video' : 'phone', 'Nhận', 'accept', accept);
    ui.root = h('div', { class: `call-overlay kind-${kind}`, id: 'call-overlay', role: 'dialog', 'aria-label': 'Cuộc gọi' },
      ui.remoteVideo,
      h('div', { class: 'call-backdrop' }),
      h('div', { class: 'call-head' }, h('div', { class: 'call-ava' }, avatar(peer, 112)), ui.name, ui.status),
      ui.localVideo,
      h('div', { class: 'call-ctrls in-call' }, ui.btnMute, ui.btnCam, ui.btnFlip, ui.btnSpk, ui.btnEnd),
      h('div', { class: 'call-ctrls incoming' }, ui.btnDecline, ui.btnAccept));
    document.body.append(ui.root);
  }
  function setState(s) {
    if (!cur) return;
    cur.state = s; setQa({ state: s });
    ui.root.dataset.state = s;
    const kindTxt = cur.kind === 'video' ? 'video' : 'thoại';
    if (s === 'calling') ui.status.textContent = 'Đang gọi…';
    if (s === 'ringing') ui.status.textContent = `Cuộc gọi ${kindTxt} đến…`;
    if (s === 'connecting') ui.status.textContent = 'Đang kết nối…';
  }

  function toggleMute() {
    const t = cur?.local?.getAudioTracks()[0]; if (!t) return;
    t.enabled = !t.enabled;
    ui.btnMute.replaceChildren(ic(t.enabled ? 'mic' : 'micOff'), h('small', {}, t.enabled ? 'Tắt mic' : 'Bật mic'));
    ui.btnMute.classList.toggle('off', !t.enabled);
  }
  function toggleCam() {
    const t = cur?.local?.getVideoTracks()[0]; if (!t) return;
    t.enabled = !t.enabled;
    ui.root.classList.toggle('local-cam-off', !t.enabled);
    ui.btnCam.replaceChildren(ic(t.enabled ? 'video' : 'videoOff'), h('small', {}, t.enabled ? 'Tắt camera' : 'Bật camera'));
    ui.btnCam.classList.toggle('off', !t.enabled);
    cur.sig?.send({ t: 'cam', on: t.enabled });
  }
  async function flipCam() {
    if (!cur?.local?.getVideoTracks()[0]) return;
    cur.facing = cur.facing === 'user' ? 'environment' : 'user';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: cur.facing } });
      const nt = s.getVideoTracks()[0];
      const old = cur.local.getVideoTracks()[0];
      cur.pc?.getSenders().find((x) => x.track?.kind === 'video')?.replaceTrack(nt);
      cur.local.removeTrack(old); old.stop(); cur.local.addTrack(nt);
      ui.localVideo.srcObject = cur.local;
    } catch { toast('Không đổi được camera'); }
  }
  async function toggleSpeaker() {
    if (!cur) return;
    cur.loud = !cur.loud;
    const v = ui.remoteVideo;
    try {
      if (v.setSinkId) {
        const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
        if (outs.length > 1) await v.setSinkId(cur.loud ? outs.find((d) => /speaker|loa/i.test(d.label))?.deviceId || 'default' : outs.find((d) => /earpiece|headset|tai/i.test(d.label))?.deviceId || 'default');
      }
    } catch {}
    v.volume = cur.loud ? 1 : 0.4;
    ui.btnSpk.replaceChildren(ic(cur.loud ? 'speaker' : 'speakerLow'), h('small', {}, cur.loud ? 'Loa ngoài' : 'Loa trong'));
    ui.btnSpk.classList.toggle('on', cur.loud);
  }

  // ───────── luồng gọi ─────────
  async function start(conv, peer, kind) {
    if (cur) return toast('Bạn đang trong một cuộc gọi khác');
    let local;
    try { local = await getMedia(kind); } catch (e) {
      if (kind === 'video') { try { local = await getMedia('voice'); kind = 'voice'; toast('Không mở được camera — chuyển sang gọi thoại'); } catch {} }
      if (!local) return toast('Không truy cập được micro/camera. Hãy cấp quyền cho trình duyệt.');
    }
    cur = { role: 'caller', conv, peer, kind, local, iceQ: [], facing: 'user', loud: true };
    buildUi(peer, kind); setState('calling');
    ui.localVideo.srcObject = local;
    try {
      cur.call = await api.startCall(conv, peer.id, kind);
      cur.sig = await api.joinCall(cur.call.id, onSignal);
    } catch (e) { toast('Không gọi được: ' + e.message); return cleanup(); }
    startRing(true);
    cur.ringTimeout = setTimeout(() => { if (cur && !cur.pc) finish('missed', true); }, RING_TIMEOUT);
  }

  async function incoming(call) {
    if (call.callee_id !== api.uid || call.status !== 'ringing') return;
    if (Date.now() - new Date(call.created_at) > RING_TIMEOUT) return;
    if (cur) { if (cur.call?.id !== call.id) api.updateCall(call.id, { status: 'declined', ended_at: new Date().toISOString() }).catch(() => {}); return; }
    const peer = await profileOf(call.caller_id);
    cur = { role: 'callee', conv: call.conversation_id, peer, kind: call.kind, call, iceQ: [], facing: 'user', loud: true };
    buildUi(peer, call.kind); setState('ringing');
    startRing(false);
    cur.ringTimeout = setTimeout(() => { if (cur?.state === 'ringing') finish('missed', false); }, RING_TIMEOUT);
    if (isDesktop()) sendNewMessage({ urgent: true, call: true, conv: call.conversation_id, title: `Cuộc gọi đến từ ${peer?.display_name || 'ai đó'}`, body: `Cuộc gọi ${call.kind === 'video' ? 'video' : 'thoại'} — bấm để mở PiChat` });
    else if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      showCallNotice(call.id, `📞 ${peer?.display_name || 'Ai đó'} đang gọi ${call.kind === 'video' ? 'video' : 'thoại'}`, 'Chạm để trả lời cuộc gọi', `./?call=${call.id}#/c/${call.conversation_id}`);
    }
  }

  async function accept() {
    if (!cur || cur.role !== 'callee' || cur.state !== 'ringing') return;
    stopRing(); clearTimeout(cur.ringTimeout); closeCallNotice(cur.call.id); stopNativeRinging(cur.call.id); setState('connecting');
    try { cur.local = await getMedia(cur.kind); } catch {
      try { cur.local = await getMedia('voice'); } catch { toast('Không truy cập được micro'); return decline(); }
    }
    ui.localVideo.srcObject = cur.local;
    cur.sig = await api.joinCall(cur.call.id, onSignal);
    cur.pc = makePc();
    api.updateCall(cur.call.id, { status: 'accepted', answered_at: new Date().toISOString() }).catch(() => {});
    let n = 0;
    const ready = () => { if (!cur || cur.pc?.remoteDescription || n++ > 12) return clearInterval(cur?.readyTimer); cur.sig.send({ t: 'ready' }); };
    ready(); cur.readyTimer = setInterval(ready, 1500);
  }
  function decline() { if (cur) finish('declined', true); }
  function hangup() {
    if (!cur) return;
    const reason = cur.startedAt ? 'ended' : cur.role === 'caller' ? 'cancelled' : 'declined';
    finish(reason, true);
  }

  /** Kết thúc: local=true nghĩa là phía này chủ động (báo cho phía kia + cập nhật DB). */
  async function finish(reason, local) {
    if (!cur || cur.finishing) return;
    cur.finishing = true;
    const c = cur;
    const duration = c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0;
    const status = duration > 0 ? 'ended' : reason;
    if (local) {
      c.sig?.send({ t: 'hangup', reason: status });
      if (c.call) api.updateCall(c.call.id, { status, ended_at: new Date().toISOString() }).catch(() => {});
    }
    if (c.role === 'caller' && c.call) {
      onLog?.(c.conv, { kind: c.kind, status, duration, call_id: c.call.id, started_at: c.call.created_at || null, answered_at: c.call.answered_at || null, ended_at: c.call.ended_at || null });
    }
    qa.history.push({ role: c.role, status, duration, kind: c.kind });
    const msg = { ended: `Kết thúc · ${fmtDur(duration)}`, declined: c.role === 'caller' ? 'Người nhận bận' : 'Đã từ chối', missed: c.role === 'caller' ? 'Không trả lời' : 'Cuộc gọi nhỡ', cancelled: 'Đã huỷ' }[status] || 'Đã kết thúc';
    ui.status.textContent = msg; ui.root.dataset.state = 'ended'; setQa({ state: 'ended' });
    stopRing(); endTone(); if (c.call) { closeCallNotice(c.call.id); stopNativeRinging(c.call.id); }
    setTimeout(cleanup, 1200, c);
  }
  function cleanup(c = cur) {
    if (!c) return;
    clearTimeout(c.ringTimeout); clearInterval(c.timer); clearInterval(c.readyTimer); clearTimeout(c.discTimer);
    try { c.pc?.close(); } catch {}
    c.local?.getTracks().forEach((t) => t.stop());
    c.sig?.leave?.();
    if (cur === c) { cur = null; ui.root?.remove(); setQa({ state: 'idle' }); }
  }

  function onCallRow(row) {
    if (!row) return;
    if (cur?.call?.id === row.id) {
      cur.call = row;
      if (['declined', 'missed', 'cancelled', 'ended'].includes(row.status) && !cur.finishing) finish(row.status, false);
      return;
    }
    if (row.status === 'ringing') return incoming(row);
  }

  return { start, onCallRow, accept, decline, get active() { return !!cur; }, hangup };
}
