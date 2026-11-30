#!/usr/bin/env node
/** Bản production không được chứa mã demo/QA. */
import fs from 'node:fs';
import path from 'node:path';
const dist = path.resolve(process.argv[2] || 'dist');
const FORBIDDEN = ['createDemoBackend', 'pichat-demo', 'CHẾ ĐỘ KIỂM THỬ', 'anh.giap@gmail.com', 'signInAs'];
const bad = [];
(function walk(p) { for (const f of fs.readdirSync(p)) { const fp = path.join(p, f); if (fs.statSync(fp).isDirectory()) { walk(fp); continue; }
  if (/\.(js|html|css|json|webmanifest)$/.test(f)) { const t = fs.readFileSync(fp, 'utf8'); for (const s of FORBIDDEN) if (t.includes(s)) bad.push(`"${s}" trong ${path.relative(dist, fp)}`); } } })(dist);
if (bad.length) { console.error('✗ Bundle production KHÔNG sạch:\n  ' + bad.join('\n  ')); process.exit(1); }
console.log(`✓ ${path.basename(dist)}/ sạch: không có mã demo/QA.`);
