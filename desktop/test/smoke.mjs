// Kiểm thử khói app Windows trên Linux (xvfb): chạy Electron thật với bản demo dist-qa, đọc nhật ký hành động khay/nháy/cầu nối.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const repo = path.resolve(root, '..');
const PORT = 4179;
const log = '/tmp/pichat-desktop-smoke.jsonl';
fs.rmSync(log, { force: true });
const userData = fs.mkdtempSync('/tmp/pichat-desktop-ud-');
const preview = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--mode', 'qa', '--outDir', 'dist-qa', '--port', String(PORT), '--strictPort'], { cwd: path.join(repo, 'web'), stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, fail = 0;
const check = (cond, msg) => { if (cond) { ok++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch { /* chờ */ } await sleep(200); }
  const base = '/';
  const url = `http://localhost:${PORT}${base}?as=b`;
  const electron = path.join(root, 'node_modules', '.bin', 'electron');
  const code = await new Promise((res) => {
    const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 1280x900x24', electron, '.', '--no-sandbox', `--user-data-dir=${userData}`], { cwd: root, env: { ...process.env, PICHAT_URL: url, PICHAT_TEST_LOG: log, PICHAT_SHOTS: path.join(repo, 'qa-shots') + '/', ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), 120000);
    p.on('exit', (c) => { clearTimeout(t); if (c) console.log(err.split('\n').filter((l) => !/dbus|Gtk|libva|viz|gpu|GLES|vaapi/i.test(l)).slice(-15).join('\n')); res(c); });
  });
  const ev = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const steps = Object.fromEntries(ev.filter((e) => e.ev === 'step').map((e) => [e.name, e]));
  const after = (name) => { const t = steps[name]?.t ?? Infinity; return ev.filter((e) => e.t >= t); };
  console.log('Electron thoát với mã', code, '— số sự kiện', ev.length);
  const err = ev.find((e) => e.ev === 'error'); if (err) console.log('  lỗi kịch bản:', err.msg);
  check(ev.some((e) => e.ev === 'menu' && ['Mở PiChat', 'Tắt tiếng 1 giờ', 'Khởi động cùng Windows', 'Thoát'].every((l) => e.labels.includes(l))), 'menu khay đủ 4 mục tiếng Việt');
  check(ev.some((e) => e.ev === 'autostart' && e.on === true), 'mặc định khởi động cùng Windows');
  check(ev.some((e) => e.ev === 'ready'), 'web gọi pichatDesktop.ready (cầu nối hoạt động)');
  check(!!steps['b-loaded']?.bridge, 'window.pichatDesktop có trong trang, html có class in-desktop');
  check(steps['normal-blink']?.ms === 550, 'tin thường → nháy vàng 550 ms');
  const nb = ev.filter((e) => e.ev === 'tray' && e.t >= steps['b-hidden']?.t && e.t < (steps['urgent-blink']?.t ?? Infinity)).map((e) => e.name);
  check(nb.includes('tray-yellow') && nb.includes('tray-blank'), `khung nháy vàng xen kẽ logo/trống (${nb.length} khung)`);
  check(ev.some((e) => e.ev === 'flash' && e.on === true), 'flashFrame(true) nháy thanh taskbar');
  check(ev.some((e) => e.ev === 'notify' && !e.urgent && e.conv), 'thông báo hệ thống (im lặng) cho tin thường');
  check(ev.some((e) => e.ev === 'overlay' && /^overlay-yellow-/.test(e.name || '')), 'biểu tượng phủ taskbar vàng + số');
  check(steps['urgent-blink']?.ms === 300 && steps['urgent-blink']?.level === 'red', 'tin gấp → đỏ, nháy nhanh 300 ms');
  const rb = after('urgent-blink').filter((e) => e.ev === 'tray' && e.t < (steps['notification-opened']?.t ?? Infinity)).map((e) => e.name);
  check(rb.includes('tray-red') && rb.includes('tray-blank'), 'khung nháy đỏ xen kẽ');
  check(ev.some((e) => e.ev === 'notify' && e.urgent && /^Gấp/.test(e.title || '')), 'thông báo gấp có tiêu đề "Gấp: …"');
  check(ev.some((e) => e.ev === 'overlay' && /^overlay-red-/.test(e.name || '')), 'biểu tượng phủ taskbar đỏ');
  check(!!steps['mute-bridged'], '"Tắt tiếng 1 giờ" truyền xuống web');
  check(/^#\/c\//.test(steps['notification-opened']?.hash || ''), 'bấm thông báo → mở đúng cuộc trò chuyện');
  check(!!steps['blink-stopped'] && ev.some((e) => e.ev === 'flash' && e.on === false), 'mở/đọc → dừng nháy, tắt flashFrame');
  check(!!steps['green'] && after('green').some(() => true) && ev.filter((e) => e.ev === 'tray').at(-1)?.name === 'tray-green', 'đọc hết → khay xanh');
  check(ev.filter((e) => e.ev === 'overlay').at(-1)?.name === null, 'xanh → gỡ biểu tượng phủ');
  check(steps['close-to-tray'] && !steps['close-to-tray'].destroyed && !steps['close-to-tray'].visible, 'bấm X → ẩn xuống khay, không thoát');
  if (steps.shot) check(!steps.shot.nullText, 'phần Chọn âm báo không lỗi chữ "null"');
  if (steps.shot) check(steps.shot.has && !steps.shot.download, 'trong app: Cài đặt báo "Bạn đang dùng app", không hiện nút tải');
  check(ev.some((e) => e.ev === 'done') && code === 0, 'kịch bản chạy hết, app thoát sạch');
} finally { preview.kill(); fs.rmSync(userData, { recursive: true, force: true }); }
console.log(`\nKết quả: ${ok} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
