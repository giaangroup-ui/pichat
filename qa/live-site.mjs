import puppeteer from 'puppeteer-core';
const URL_ = process.argv[2] || 'https://giaangroup-ui.github.io/pichat/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const errs = [];
for (const vp of [{ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { width: 1280, height: 800 }]) {
  const p = await b.newPage(); await p.setViewport(vp);
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', (e) => errs.push(e.message));
  const r = await p.goto(URL_, { waitUntil: 'networkidle0' });
  await p.waitForSelector('.login-card', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1500));
  const info = await p.evaluate(() => ({ google: !document.querySelector('.btn.google')?.hidden, demo: !!document.querySelector('.demo-ribbon,.demo-box'), email: !!document.querySelector('input[type=email]'), sw: !!navigator.serviceWorker?.controller || 'pending' }));
  console.log(vp.width, 'status', r.status(), JSON.stringify(info));
  await p.screenshot({ path: `/workspace/pichat/qa-shots/${vp.width === 390 ? 'live-login.png' : 'live-login-' + vp.width + '.png'}` });
}
console.log('console/page errors:', errs.length, errs.slice(0, 5));
await b.close();
