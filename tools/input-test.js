/* 真实输入冒烟测试：不走机器人接口，用真实键鼠事件与 CDP 多点触摸驱动游戏，实时运行。
 * 用法：node tools/input-test.js <outDir>   （需先启动本地服务器） */
const { chromium } = require('playwright');
const fs = require('fs');
const out = process.argv[2] || 'docs/input-test';
const URL = process.env.URL || 'http://127.0.0.1:8765/index.html';
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const st = p => p.evaluate(() => { const G = SF.G, P = G.p, cb = G.cb; return { x: Math.round(P.x), y: Math.round(P.y), aim: +P.aim.toFixed(2), aimOn: P.aimOn, casts: cb.casts, dodges: cb.dodges, hold: cb.hold ? cb.slots[cb.hold.slot].id : null, preview: G.preview ? G.preview.k : null, cd: cb.slots.map(s => +s.cd.toFixed(1)), state: G.state, t: +G.time.toFixed(1), kills: G.kills, proj: G.proj.length }; });
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const res = {}, errs = [];
  const b = await chromium.launch({ args: ARGS });
  /* ---------- 键鼠 ---------- */
  {
    const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', e => errs.push('pc: ' + e));
    await page.goto(URL); await page.waitForFunction(() => window.SF && SF.UI && document.getElementById('screens').children.length > 0);
    await page.evaluate(() => { SF.Audio.set(false, false); SF.Save.save = () => {}; SF.Game.start('meadow', 'aileen'); });
    const s0 = await st(page);
    await page.mouse.move(1000, 200); await page.keyboard.down('d'); await page.waitForTimeout(700); await page.keyboard.up('d');
    const s1 = await st(page);
    await page.keyboard.down('q'); await page.waitForTimeout(900); const sHold = await st(page);
    await page.screenshot({ path: `${out}/pc-lance-charge.png` });
    await page.keyboard.up('q'); await page.waitForTimeout(120); const s2 = await st(page);
    await page.mouse.move(400, 500); await page.keyboard.down('e'); await page.waitForTimeout(250); await page.screenshot({ path: `${out}/pc-well-aim.png` }); const sE = await st(page);
    await page.keyboard.press('x'); await page.waitForTimeout(80); const sCancel = await st(page); await page.keyboard.up('e');
    await page.keyboard.down('e'); await page.waitForTimeout(100); await page.keyboard.up('e'); await page.waitForTimeout(100); const s3 = await st(page);
    await page.keyboard.down('a'); await page.keyboard.press(' '); await page.waitForTimeout(350); await page.keyboard.up('a'); const s4 = await st(page);
    await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up(); const s5 = await st(page);
    res.pc = { moved: s1.x > s0.x + 40, mouseAim: s1.aimOn && Math.abs(s1.aim) < 1.2, holdPreview: sHold.hold === 'lance' && sHold.preview === 'line', castOnRelease: s2.casts === s1.casts + 1 && s2.cd[0] > 0,
      circlePreview: sE.preview === 'circle', cancelKeepsCd: sCancel.hold === null && sCancel.casts === s2.casts && sCancel.cd[1] === 0, tapCast: s3.casts === s2.casts + 1, dodge: s4.dodges === 1 && s4.x < s3.x - 60, aimFollowsMouse: Math.abs(Math.abs(s5.aim) - 2.6) < 0.9, detail: { s0, s1, s2, s3, s4, s5 } };
    await page.close();
  }
  /* ---------- 触摸（横屏 / 竖屏） ---------- */
  for (const [name, w, h] of [['landscape', 844, 390], ['portrait', 390, 844]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(name + ': ' + e));
    await page.goto(URL); await page.waitForFunction(() => window.SF && SF.UI && document.getElementById('screens').children.length > 0);
    await page.evaluate(() => { SF.Audio.set(false, false); SF.Save.save = () => {}; SF.Game.start('meadow', 'kane'); });
    const cdp = await ctx.newCDPSession(page);
    const pts = {};
    const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(pts).map(([id, p]) => ({ x: p[0], y: p[1], id: +id })) });
    const down = async (id, x, y) => { pts[id] = [x, y]; await send('touchStart'); };
    const move = async (id, x, y) => { pts[id] = [x, y]; await send('touchMove'); };
    const up = async id => { delete pts[id]; await send(Object.keys(pts).length ? 'touchMove' : 'touchEnd'); if (Object.keys(pts).length) { /* 仍有其它手指：补发一次带剩余触点的 touchEnd 语义 */ } };
    const s0 = await st(page);
    // 左摇杆向右推 + 右摇杆向上瞄准（同时两指）
    await down(1, w * 0.2, h * 0.7); await move(1, w * 0.2 + 50, h * 0.7); await page.waitForTimeout(150);
    await down(2, w * 0.72, h * 0.45); await move(2, w * 0.72, h * 0.45 - 45); await page.waitForTimeout(600);
    const s1 = await st(page);
    await page.screenshot({ path: `${out}/touch-${name}-twinstick.png` });
    delete pts[2]; await send('touchMove'); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: w * 0.2 + 50, y: h * 0.7, id: 1 }] }).catch(() => {});
    // 技能按钮：按住拖动瞄准 → 截图 → 松手释放
    const box = await page.evaluate(() => { const r = document.getElementById('btn-s0').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    for (const k of Object.keys(pts)) delete pts[k];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(100);
    await down(5, box[0], box[1]); await move(5, box[0] - 50, box[1] - 30); await page.waitForTimeout(300);
    const sHold = await st(page);
    await page.screenshot({ path: `${out}/touch-${name}-skill-aim.png` });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); delete pts[5];
    await page.waitForTimeout(150); const s2 = await st(page);
    // 拖到取消区松手
    const box1 = await page.evaluate(() => { const r = document.getElementById('btn-s1').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await down(6, box1[0], box1[1]); await move(6, box1[0] - 40, box1[1] - 40); await page.waitForTimeout(120);
    const cz = await page.evaluate(() => { const r = document.getElementById('cancel').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, getComputedStyle(document.getElementById('cancel')).display]; });
    await move(6, cz[0], cz[1]); await page.waitForTimeout(120);
    await page.screenshot({ path: `${out}/touch-${name}-cancel.png` });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); delete pts[6];
    await page.waitForTimeout(120); const s3 = await st(page);
    // 闪避按钮
    await page.evaluate(() => { let n = 0; while (SF.G.state === 'levelup' && n++ < 20) { if (SF.G.chestMode) SF.Game.closeChest(); else SF.Game.pick(0); } });   // 测试途中升级会弹出选择界面，先关掉
    const bd = await page.evaluate(() => { const r = document.getElementById('btn-dash').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.touchscreen.tap(bd[0], bd[1]); await page.waitForTimeout(200); const s4 = await st(page);
    res[name] = { moveStick: s1.x > s0.x + 30, aimStick: s1.aimOn && s1.aim < -1.0 && s1.aim > -2.1, skillHoldPreview: sHold.hold !== null && !!sHold.preview, skillRelease: s2.casts === s1.casts + 1, cancelShown: cz[2] === 'block', cancelWorks: s3.casts === s2.casts && s3.cd[1] === 0, dodgeBtn: s4.dodges >= 1, detail: { s0, s1, sHold, s2, s3, s4 } };
    await ctx.close();
  }
  await b.close();
  const summary = {}; for (const k in res) { summary[k] = {}; for (const f in res[k]) if (f !== 'detail') summary[k][f] = res[k][f]; }
  console.log(JSON.stringify({ summary, errs }, null, 1));
  fs.writeFileSync(`${out}/result.json`, JSON.stringify({ summary, res, errs }, null, 1));
})();
