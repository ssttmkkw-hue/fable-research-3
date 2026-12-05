/* 帧时间测量：把同一随机种子的对局快进到指定时刻，然后分别测「模拟一步」与「渲染一帧」的耗时。
 * 用法：node tools/perf.js <url> <stage> <char> <t> [WxH] [out.png]
 * 注意：云端是无头 Chromium + SwiftShader 软件光栅，绝对值远慢于真机 GPU，仅用于方案间横向比较。 */
const { chromium } = require('playwright');
const [url, stage = 'meadow', char = 'aileen', T = '200', vp = '1280x720', shot] = process.argv.slice(2);
const [W, H] = vp.split('x').map(Number);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await b.newPage({ viewport: { width: W, height: H } });
  await page.addInitScript(() => { let s = 7; Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  await page.goto(url);
  await page.waitForFunction(() => window.SF && SF.Game && SF.UI && document.getElementById('screens').children.length > 0);
  const r = await page.evaluate(async ([stage, char, T, EXTRA]) => {
    SF.Audio.set(false, false); SF.Save.save = () => {};
    SF.Game.start(stage, char);
    const G = SF.G, In = SF.Input;
    G.p.maxHp = G.p.hp = 1e9;   // 测性能：不死，站在怪堆里
    let n = 0;
    while (G.time < T && n < 60000) {
      if (G.state === 'levelup') { if (G.chestMode) SF.Game.closeChest(); else SF.Game.pick(0); continue; }
      if (G.state !== 'play') break;
      In.ax = Math.cos(G.time * 0.3) * 0.6; In.ay = Math.sin(G.time * 0.3) * 0.6; G.p.hp = 1e9;
      SF.Game.update(1 / 60); n++;
    }
    const cv = document.getElementById('cv'), gl = cv.getContext('webgl2'), g2 = gl ? null : cv.getContext('2d');
    const px = new Uint8Array(4);
    const flush = () => { if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); else g2.getImageData(0, 0, 1, 1); };   // 强制同步完成光栅化
    // 压力场景：在玩家周围补足到指定数量的敌人
    const ids = ['slime', 'bat', 'skeleton', 'orc', 'archer'];
    for (let i = G.enemies.length; i < EXTRA; i++) { const a = i * 2.399, r = 60 + (i % 40) * 8; SF.Core.spawnEnemy(ids[i % ids.length], G.p.x + Math.cos(a) * r, G.p.y + Math.sin(a) * r * 0.7); }
    for (let i = 0; i < 10; i++) { SF.Render.draw(); flush(); }
    let up = 0, dr = 0; const N = 40;
    for (let i = 0; i < N; i++) {
      let t0 = performance.now(); if (G.state === 'play') SF.Game.update(1 / 60); else if (G.state === 'levelup') { if (G.chestMode) SF.Game.closeChest(); else SF.Game.pick(0); } up += performance.now() - t0;
      G.p.hp = 1e9;
      t0 = performance.now(); SF.Render.draw(); flush(); dr += performance.now() - t0;
    }
    return { t: +G.time.toFixed(1), enemies: G.enemies.length, proj: G.proj.length, eproj: G.eproj.length, parts: G.parts.length, updateMs: +(up / N).toFixed(2), drawMs: +(dr / N).toFixed(2), webgl: !!gl, canvas: cv.width + 'x' + cv.height, stats: SF.GL ? SF.GL.stats : null };
  }, [stage, char, +T, +(process.env.EXTRA || 0)]);
  if (shot) { await page.waitForTimeout(200); await page.screenshot({ path: shot }); }
  console.log(JSON.stringify({ url: url.replace(/^.*8765/, ''), vp, ...r }));
  await b.close();
})();
