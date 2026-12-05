/* 基线（原版）自动试玩：快进模拟 + 定点截图。
 * 用法：node tools/baseline-sim.js <policy: afk|kite> <stage> <char> <outDir> [seed] [viewport WxH]
 * 仅作为辅助数据；不替代真实试玩。 */
const { chromium } = require('playwright');
const fs = require('fs');
const [policy = 'kite', stage = 'meadow', char = 'aileen', outDir = 'docs/baseline', seedArg = '1', vp = '390x844'] = process.argv.slice(2);
const [W, H] = vp.split('x').map(Number);
const URL = process.env.URL || 'http://127.0.0.1:8765/baseline/index.html';
const SHOTS = (process.env.SHOTS || '20,90,200,245,300,400,470,485,500').split(',').map(Number);

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(seed => {
    // 可复现随机数
    let s = seed >>> 0;
    Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }, Number(seedArg));
  await page.goto(URL);
  await page.waitForFunction(() => window.SF && SF.Game && SF.UI && document.getElementById('screens').children.length > 0);
  await page.screenshot({ path: `${outDir}/menu-${vp}.png` });
  await page.evaluate(([stage, char]) => { SF.Save.data.set.sound = false; SF.Save.data.set.music = false; SF.Audio.set(false, false); SF.Game.start(stage, char); }, [stage, char]);

  const log = [];
  let done = false, shotIdx = 0;
  while (!done) {
    const until = shotIdx < SHOTS.length ? SHOTS[shotIdx] : 1e9;
    const r = await page.evaluate(([policy, until]) => {
      const G = SF.G, In = SF.Input;
      const t0 = performance.now();
      let steps = 0;
      while (G.state !== 'over' && G.time < until && steps < 40000) {
        if (G.state === 'levelup') {
          if (G.chestMode) SF.Game.closeChest();
          else SF.Game.pick((Math.random() * G.opts.length) | 0);
          continue;
        }
        if (G.state !== 'play') break;
        // 策略
        if (policy === 'afk') { In.ax = 0; In.ay = 0; }
        else {
          // 风筝：远离附近敌人的加权方向 + 吸引向经验宝石；Boss 冲刺时侧移
          const P = G.p; let fx = 0, fy = 0;
          for (const e of G.enemies) {
            if (e.dead) continue;
            const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1;
            if (d < 220) { const w = (220 - d) / 220 * (e.boss ? 4 : 1); fx += dx / d * w; fy += dy / d * w; }
          }
          for (const b of G.eproj) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 90) { fx += dx / d * 1.5; fy += dy / d * 1.5; } }
          let gx = 0, gy = 0, gd = 1e9;
          for (const g of G.gems) { const d = Math.hypot(g.x - P.x, g.y - P.y); if (d < gd && d < 320) { gd = d; gx = (g.x - P.x) / (d || 1); gy = (g.y - P.y) / (d || 1); } }
          const danger = Math.hypot(fx, fy);
          if (danger < 0.6) { fx += gx * 1.2; fy += gy * 1.2; }
          const m = Math.hypot(fx, fy);
          if (m > 0.05) { In.ax = fx / m; In.ay = fy / m; } else { In.ax = 0; In.ay = 0; }
          if (danger > 2.2 && G.sk.dashCd <= 0) SF.Feat.dash();
          if (G.sk.ultCd <= 0 && (G.enemies.length > 40 || G.bossRef)) SF.Feat.ult();
        }
        SF.Game.update(1 / 60); steps++;
      }
      const P = G.p;
      return { state: G.state, time: +G.time.toFixed(1), kills: G.kills, level: G.level, hp: Math.round(P.hp), maxHp: P.maxHp, enemies: G.enemies.length, victory: !!G.victory, bossKills: G.bossKills,
        weapons: G.weapons.map(w => w.id + w.lv + (w.evo ? '*' : '')).join(','), dmgTaken: Math.round(G.damageTaken), simMs: Math.round(performance.now() - t0), steps };
    }, [policy, until]);
    log.push(r);
    if (r.state === 'over' || r.state !== 'play' && r.state !== 'levelup') done = true;
    if (!done && shotIdx < SHOTS.length) {
      await page.waitForTimeout(120);
      await page.screenshot({ path: `${outDir}/${policy}-${stage}-${vp}-t${String(SHOTS[shotIdx]).padStart(3, '0')}.png` });
      shotIdx++;
      if (process.env.STOP && shotIdx >= SHOTS.length) done = true;
    } else if (!done) done = true;
    if (r.time > 900) done = true;
  }
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${outDir}/${policy}-${stage}-${vp}-end.png` });
  const last = log[log.length - 1];
  console.log(JSON.stringify({ policy, stage, char, seed: seedArg, vp, result: last, errors: errors.slice(0, 5) }));
  fs.writeFileSync(`${outDir}/${policy}-${stage}-${char}-s${seedArg}.json`, JSON.stringify({ policy, stage, char, seed: seedArg, log, errors }, null, 1));
  await browser.close();
})();
