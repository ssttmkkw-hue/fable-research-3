// 通用截图：node tools/shot.js <url> <out.png> [WxH] [waitMs]
const { chromium } = require('playwright');
(async () => {
  const [url, out, vp = '1500x1300', wait = '300'] = process.argv.slice(2);
  const [w, h] = vp.split('x').map(Number);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', e => console.log('PAGEERROR', String(e), (e.stack || '').split('\n').slice(0, 6).join(' | ')));
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.text()); });
  await p.goto(url); await p.waitForTimeout(+wait);
  await p.screenshot({ path: out });
  await b.close();
})();
