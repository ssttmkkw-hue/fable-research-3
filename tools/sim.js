/* 升级版自动试玩：快进模拟 + 定点截图 + 指标输出（仅作辅助数据，不替代真人试玩）
 * 用法：node tools/sim.js <policy> <stage> <char> <outDir> [seed] [WxH]
 *   policy: afk（完全不操作，仅自动普攻）| kite（只走位，不放技能不闪避）| active（走位+技能+闪避）| skilled（active + 针对 Boss 机制）
 * 环境变量：URL、SHOTS=20,120（截图时刻）、STOP=1（截完即停）、BUILD=melee|ranged|control（升级选择倾向）、LOADOUT=lance,well */
const { chromium } = require('playwright');
const fs = require('fs');
const [policy = 'active', stage = 'meadow', char = 'aileen', outDir = 'docs/sim', seedArg = '1', vp = '1280x720'] = process.argv.slice(2);
const [W, H] = vp.split('x').map(Number);
const URL = process.env.URL || 'http://127.0.0.1:8765/index.html';
const SHOTS = (process.env.SHOTS || '').split(',').filter(Boolean).map(Number);   // 可用小数，如 6.5
const BUILD = process.env.BUILD || '';
const LOADOUT = (process.env.LOADOUT || '').split(',').filter(Boolean);
const TAG = process.env.TAG || `${policy}-${stage}-${char}-s${seedArg}`;

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e) + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(seed => {
    let s = seed >>> 0;
    Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }, Number(seedArg));
  await page.goto(URL);
  await page.waitForFunction(() => window.SF && SF.Game && SF.UI && document.getElementById('screens').children.length > 0);
  await page.evaluate(([stage, char, lo, boss, lv]) => {
    SF.Save.data.set.sound = false; SF.Save.data.set.music = false; SF.Audio.set(false, false);
    if (lo.length === 2) { SF.Save.data.loadout = SF.Save.data.loadout || {}; SF.Save.data.loadout[char] = lo; }
    SF.Save.save = () => {};   // 测试不落盘
    SF.frozen = true;          // 冻结实时循环：只由本脚本步进，截图等待不会让游戏空跑
    SF.Game.start(stage, char);
    if (boss) { // 调试：BOSS=b_beast@5 直接在指定时刻刷 Boss；LV=12 先给若干级
      const [id, t] = boss.split('@');
      SF.G.stage = Object.assign({}, SF.G.stage, { events: [{ t: +t || 3, k: 'boss', e: id, final: true }], bossAt: 9999 });
      SF.G.evIdx = 0;
    }
    if (lv) SF.G.pending = lv;
  }, [stage, char, LOADOUT, process.env.BOSS || '', +(process.env.LV || 0)]);

  const log = [];
  let done = false, shotIdx = 0;
  while (!done) {
    const until = shotIdx < SHOTS.length ? SHOTS[shotIdx] : 1e9;
    const r = await page.evaluate(([policy, until, build]) => {
      const G = SF.G, In = SF.Input, Cb = SF.Combat, TAU = Math.PI * 2;
      const PREF = { melee: ['orbit', 'aura', 'axe', 'nova'], ranged: ['bolt', 'beam', 'gatling', 'ricochet'], control: ['vortex', 'meteor', 'poison', 'nova', 'mine'] }[build] || null;
      const t0 = performance.now();
      let steps = 0;
      const pickOpt = () => {
        const o = G.opts; if (!o || !o.length) return 0;
        if (policy === 'afk' || policy === 'kite' || !build) return (Math.random() * o.length) | 0;
        let best = 0, bs = -1;
        for (let i = 0; i < o.length; i++) {
          const x = o[i]; let s = Math.random() * 0.5;
          if (x.type === 'sk' || x.type === 'ba') s += 3;
          else if (x.type === 'evo') s += 4;
          else if ((x.type === 'w' || x.type === 'wn') && PREF && PREF.includes(x.id)) s += 2.5;
          else if (x.type === 'p' || x.type === 'pn') s += 1.2;
          else if (x.type === 'w') s += 1;
          if (s > bs) { bs = s; best = i; }
        }
        return best;
      };
      while (G.state !== 'over' && G.time < until && steps < 60000) {
        if (G.state === 'levelup') { if (G.chestMode) SF.Game.closeChest(); else SF.Game.pick(pickOpt()); continue; }
        if (G.state !== 'play') break;
        const P = G.p, cb = G.cb;
        if (policy === 'afk') { In.ax = 0; In.ay = 0; }
        else {
          let fx = 0, fy = 0, boss = G.bossRef;
          const melee = cb.wp === 'sword';
          for (const e of G.enemies) {
            if (e.dead || e.static) continue;
            const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1, R = (e.boss ? 200 : melee ? 120 : 200) + e.r;
            if (d < R) { const w = (R - d) / R * (e.boss ? 3.5 : 1); fx += dx / d * w; fy += dy / d * w; }
          }
          for (const b of G.eproj) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 90) { // 垂直于弹道方向闪开
            const sp = Math.hypot(b.vx, b.vy) || 1, nx = -b.vy / sp, ny = b.vx / sp, side = (dx * nx + dy * ny) >= 0 ? 1 : -1; fx += nx * side * 1.6 + dx / d * 0.6; fy += ny * side * 1.6 + dy / d * 0.6; } }
          let danger = Math.hypot(fx, fy), inTele = null, urgent = false;
          const smart = policy === 'active' || policy === 'skilled';
          // 预警区：所有策略都会尝试走出去（kite 只走不闪避）
          for (const o of G.tele) {
            if (o.dead || !Cb.inTele(o, P.x, P.y, 26)) continue;
            inTele = o; let ax, ay;
            if (o.k === 'circle') { ax = P.x - o.x; ay = P.y - o.y; }
            else if (o.k === 'line') { const vx = o.x2 - o.x, vy = o.y2 - o.y, L = Math.hypot(vx, vy) || 1, nx = -vy / L, ny = vx / L, side = ((P.x - o.x) * nx + (P.y - o.y) * ny) >= 0 ? 1 : -1; ax = nx * side; ay = ny * side; }
            else { const a = Math.atan2(P.y - o.y, P.x - o.x), df = Cb.angDiff(a, o.ang), side = df >= 0 ? 1 : -1; ax = Math.cos(o.ang + side * Math.PI / 2); ay = Math.sin(o.ang + side * Math.PI / 2); }
            const m = Math.hypot(ax, ay) || 1; fx += ax / m * 6; fy += ay / m * 6;
            if (o.t < 0.3) urgent = true;
          }
          // 机关的旋转电弧：顺着旋转方向跑 / 远离
          if (boss && boss.beam) { const b = boss.beam, a = Math.atan2(P.y - boss.y, P.x - boss.x), df = Cb.angDiff(a, b.ang); if (Math.abs(df) < 0.6) { const s = b.dir; fx += Math.cos(a + s * Math.PI / 2) * 5; fy += Math.sin(a + s * Math.PI / 2) * 5; if (smart && Math.abs(df) < 0.12) urgent = true; } }
          let gx = 0, gy = 0, gd = 1e9;
          for (const g of G.gems) { const d = Math.hypot(g.x - P.x, g.y - P.y); if (d < gd && d < 320) { gd = d; gx = (g.x - P.x) / (d || 1); gy = (g.y - P.y) / (d || 1); } }
          for (const g of G.picks) { const d = Math.hypot(g.x - P.x, g.y - P.y); if (d < 400 && (g.k === 'chest' || g.k === 'heart' && P.hp < P.maxHp * 0.7)) { gx = (g.x - P.x) / (d || 1) * 1.5; gy = (g.y - P.y) / (d || 1) * 1.5; } }
          // 目标牵引：近战要贴上去；Boss 战要保持在输出距离内
          let tx = 0, ty = 0;
          if (smart) {
            let tgt = null;
            if (boss) {
              tgt = boss;
              if (boss.kind === 'engine' && boss.pylN > 0) { let bd = 1e9; for (const p of boss.pyl) if (!p.dead) { const d = Math.hypot(p.x - P.x, p.y - P.y); if (d < bd) { bd = d; tgt = p; } } }
              if (boss.kind === 'treant' && boss.look !== 'open') { let bd = 260; for (const e of G.enemies) if (e.static && !e.dead && e.def.id === 'root') { const d = Math.hypot(e.x - P.x, e.y - P.y); if (d < bd) { bd = d; tgt = e; } } }
            } else if (melee) { const n = SF.Core.nearest(1, 260); if (n.length) tgt = n[0]; }
            if (tgt) {
              let px = tgt.x, py = tgt.y, want = melee ? tgt.r + 44 : (tgt.boss ? 210 : 150);
              if (tgt.kind === 'beast' && tgt.look !== 'open' && policy === 'skilled') { // 绕背
                const back = tgt.fa + Math.PI; px = tgt.x + Math.cos(back) * (tgt.r + (melee ? 40 : 150)); py = tgt.y + Math.sin(back) * (tgt.r + (melee ? 40 : 150)); want = 10;
              }
              const dx = px - P.x, dy = py - P.y, d = Math.hypot(dx, dy) || 1;
              if (d > want) { tx = dx / d; ty = dy / d; } else if (d < want * 0.6 && !melee) { tx = -dx / d * 0.5; ty = -dy / d * 0.5; }
              // 给 kite 式的排斥让路：Boss 暴露弱点时大胆贴近
              if (tgt.boss && (tgt.look === 'open' || tgt.stun > 0)) { fx *= 0.3; fy *= 0.3; }
            }
          }
          // Boss 在屏幕外时（红色边缘指示）优先赶回战场，真人也会这么做
          const bossFar = boss && Math.hypot(boss.x - P.x, boss.y - P.y) > 380 ? 2.6 : 0;
          if (danger < 0.6 && !inTele) { fx += gx * 1.2 + tx * 1.5; fy += gy * 1.2 + ty * 1.5; } else { fx += tx * (0.9 + bossFar); fy += ty * (0.9 + bossFar); }
          const m = Math.hypot(fx, fy);
          if (m > 0.05) { In.ax = fx / m; In.ay = fy / m; } else { In.ax = 0; In.ay = 0; }
          if (smart) {
            // 闪避：预警将至 / 被包围 / 冲锋线
            if (G.sk.dashCd <= 0 && (urgent || danger > 2.6)) SF.Feat.dash();
            // 技能
            const near = SF.Core.nearest(1, 420)[0];
            let cnt = 0; if (near) Cb.forCircle(near.x, near.y, 110, () => cnt++);
            for (let i = 0; i < 3; i++) {
              const s = cb.slots[i]; if (!Cb.ready(i) || cb.hold) continue;
              const id = s.id;
              if (id === 'starfall') {
                const good = boss ? (boss.look === 'open' || boss.stun > 0 || policy !== 'skilled' || (boss.kind === 'engine' && boss.pylN > 0)) : cnt >= 10;
                if (good && (boss ? Math.hypot(boss.x - P.x, boss.y - P.y) < 330 : !!near)) { if (boss && !(boss.kind === 'engine' && boss.pylN > 0)) Cb.use(i, undefined, boss.x, boss.y); else Cb.use(i); }
              } else if (id === 'lance') { if (near && (cnt >= 3 || boss)) { const t = boss && Math.hypot(boss.x - P.x, boss.y - P.y) < 430 ? boss : near; Cb.use(i, Math.atan2(t.y - P.y, t.x - P.x), undefined, undefined, policy === 'skilled' ? 0.85 : 0.3); } }
              else if (id === 'lunge') {
                if (policy === 'skilled' && boss && boss.kind === 'beast' && boss.look !== 'open' && Math.hypot(boss.x - P.x, boss.y - P.y) < 150) { Cb.use(i, Math.atan2(boss.y - P.y, boss.x - P.x)); }   // 穿过身体到背后
                else if (inTele && inTele.t < 0.5 && G.sk.dashCd > 0) { Cb.use(i, Math.atan2(In.ay, In.ax)); }
                else if (melee && near && Math.hypot(near.x - P.x, near.y - P.y) > 90 && cnt >= 3 && P.hp > P.maxHp * 0.5) Cb.use(i, Math.atan2(near.y - P.y, near.x - P.x));
              }
              else if (id === 'well') { if (cnt >= 6 || (boss && near)) Cb.use(i); }
              else if (id === 'shatter') {
                let tg = null;
                Cb.forCircle(P.x, P.y, 125, e => { if (e.cast > 0 || e.shield > 0 || (e.boss && e.kind === 'beast' && e.look !== 'open')) tg = e; });
                let c2 = 0; Cb.forCircle(P.x, P.y, 120, () => c2++);
                if (tg && (policy === 'skilled' || Math.random() < 0.05)) Cb.use(i, Math.atan2(tg.y - P.y, tg.x - P.x));
                else if (c2 >= 5) Cb.use(i);
              }
              else if (id === 'aegis') { if ((inTele && inTele.t < 0.2 && G.sk.dashCd > 0.2) || danger > 3.2) Cb.use(i); }
            }
          }
          if (G.items) for (let i = 0; i < G.items.length; i++) if (G.items[i].cd <= 0 && (G.items[i].id !== 'potion' || P.hp < P.maxHp * 0.45)) SF.Feat.useItem(i);
        }
        SF.Game.update(1 / 60); steps++;
      }
      const P = G.p, cb = G.cb, by = G.dmgBy, tot = (by.basic + by.skill + by.weapon + by.other) || 1;
      return { state: G.state, time: +G.time.toFixed(1), kills: G.kills, level: G.level, hp: Math.round(P.hp), maxHp: P.maxHp, enemies: G.enemies.length, victory: !!G.victory, bossKills: G.bossKills,
        weapons: G.weapons.map(w => w.id + w.lv + (w.evo ? '*' : '')).join(','), skills: cb.slots.map(s => s.id + s.lv).join(',') + ',basic' + cb.basicLv, dmgTaken: Math.round(G.damageTaken),
        share: { basic: +(by.basic / tot).toFixed(2), skill: +(by.skill / tot).toFixed(2), weapon: +(by.weapon / tot).toFixed(2) },
        casts: cb.casts, dodges: cb.dodges, perfect: cb.perfect, breaks: cb.breaks, interrupts: cb.interrupts, bosses: G.bossLog, simMs: Math.round(performance.now() - t0), steps };
    }, [policy, until, BUILD]);
    log.push(r);
    if (r.state === 'over' || (r.state !== 'play' && r.state !== 'levelup')) done = true;
    if (!done && shotIdx < SHOTS.length) {
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));
      await page.screenshot({ path: `${outDir}/${TAG}-t${String(SHOTS[shotIdx]).padStart(3, '0')}.png`, clip: process.env.CLIP ? (c => ({ x: +c[0], y: +c[1], width: +c[2], height: +c[3] }))(process.env.CLIP.split(',')) : undefined });
      shotIdx++;
      if (process.env.STOP && shotIdx >= SHOTS.length) done = true;
    } else if (!done) done = true;
    if (r.time > 1200) done = true;
  }
  const last = log[log.length - 1];
  if (!process.env.STOP) { await page.waitForTimeout(200); await page.screenshot({ path: `${outDir}/${TAG}-end.png` }); }
  delete last.simMs; delete last.steps;
  console.log(JSON.stringify({ policy, stage, char, seed: seedArg, build: BUILD, result: last, errors: errors.slice(0, 4) }));
  fs.writeFileSync(`${outDir}/${TAG}.json`, JSON.stringify({ policy, stage, char, seed: seedArg, build: BUILD, vp, result: last, errors }, null, 1));
  await browser.close();
})();
