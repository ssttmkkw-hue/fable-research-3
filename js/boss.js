/* 机制 Boss：重甲兽 / 雷霆机关 / 古树守卫
 * 共同原则：每个招式都有可读的前摇与预警；每个 Boss 都有弱点与多种解法
 * （普攻、走位、场景、破甲/打断技能任选其一即可），没有无预警秒杀与长时间无敌。 */
(function (SF) {
'use strict';
const U = SF.U, TAU = U.TAU, G = SF.G;
const B = SF.Boss = {};
const C = () => SF.Core, V = () => SF.VFX, A = () => SF.Audio, UI = () => SF.UI, Cb = () => SF.Combat;
const Z = [0, 0];
const E = SF.ENEMIES;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };

/* ======================= 数据 ======================= */
const mkBoss = (id, shape, name, c1, c2, o) => { E[id] = Object.assign({ id, shape, name, c1, c2, boss: true, ai: 'boss', xp: 0, cd: 2.2, minion: 'slime', pat: [] }, o); };
mkBoss('b_beast', 'beast', '重甲兽·格罗姆', '#7a4038', '#ff9a3a', { kind: 'beast', r: 40, hp: 3800, spd: 60, dmg: 20, title: '正面甲壳坚不可摧——绕到背后，或引它撞上岩石' });
mkBoss('b_engine', 'engine', '雷霆机关·伏特', '#4a587a', '#7ae8ff', { kind: 'engine', r: 36, hp: 7500, spd: 30, dmg: 20, fly: true, title: '电塔为它供能——摧毁全部电塔使其过载' });
mkBoss('b_treant', 'treant', '古树守卫·埃尔德', '#a8502a', '#ffd24a', { kind: 'treant', r: 46, hp: 15000, spd: 0, dmg: 22, minion: 'slime', title: '树皮厚重——斩断根须或等它重击落空后攻击树心' });
E.pylon = { id: 'pylon', shape: 'pylon', art: 'pylon', name: '导电塔', c1: '#5a6a8a', c2: '#7ae8ff', r: 13, hp: 110, spd: 0, dmg: 0, xp: 0, ai: 'static', static: true };
E.root = { id: 'root', shape: 'root', art: 'root', name: '缠绕根须', c1: '#6a4a2a', c2: '#9ad85a', r: 12, hp: 46, spd: 0, dmg: 10, xp: 0, ai: 'static', static: true };

const say = (e, t, col) => C().popText(e.x, e.y - e.r - 22, t, col || '#ffe08a', true);
const tele = o => Cb().tele(o);
const boom = (x, y, r, cols) => { V().explosion(x, y, r, cols || ['#ff7a3a', '#ffe08a']); A().sfx('explode'); };
function ring(e, n, spd, dmg, off, gap) {
  for (let i = 0; i < n; i++) { if (gap && (i % gap.every) < gap.n) continue; C().shootAt(e.x, e.y, off + i / n * TAU, spd, dmg, e.def.c2, 6); }
  A().sfx('shoot');
}

// 在玩家周围找一个「直线走得到」的落点（不隔河、不隔墙），找不到再退回最近可站立点
function reachSpot(dist) {
  const P = G.p, M = SF.Map, a0 = Math.random() * TAU;
  for (let i = 0; i < 16; i++) {
    const a = a0 + i * 2.399, tx = P.x + Math.cos(a) * dist, ty = P.y + Math.sin(a) * dist * 0.8;
    let ok = M.valid(tx, ty, 30);
    for (let s = 1; ok && s < 10; s++) ok = M.valid(P.x + (tx - P.x) * s / 10, P.y + (ty - P.y) * s / 10, 12);
    if (ok) return [tx, ty];
  }
  return M.nearestValid(P.x + Math.cos(a0) * dist, P.y + Math.sin(a0) * dist * 0.8);
}
/* ======================= 生命周期 ======================= */
B.start = function () { G.bossFx = []; G.bossIntro = null; G.bossLog = []; };
B.init = function (e) {
  const k = e.def.kind, P = G.p;
  e.kind = k; e.intro = 1.7; e.noTouch = true; e.bs = 'idle'; e.bt = 0; e.cd = 1.2; e.pi = 0; e.ph2 = false; e.trans = 0;
  e.onHurt = onHurt;
  if (k !== 'beast') { // 机关与古树直接在战场中登场
    const p = reachSpot(250);
    e.x = p[0]; e.y = p[1];
  }
  if (k === 'beast') { e.fa = Math.atan2(P.y - e.y, P.x - e.x); e.crack = 0; e.wx = -15; e.wy = -12; }
  else if (k === 'engine') { e.pyl = []; e.wx = 0; e.wy = -6; e.look = 'shield'; e.beam = null; }
  else { e.roots = []; e.wx = 0; e.wy = -8; e.rise = 1; e.treeNoTouch = true; }
  G.bossIntro = { t: 2.6, T: 2.6, name: e.def.name, sub: e.def.title };
  e.log = { id: e.def.id, t0: +G.time.toFixed(1), hp0: Math.round(G.p.hp), taken0: G.damageTaken }; G.bossLog.push(e.log);
  G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 10, max: 160, life: 0.8, T: 0.8, col: e.def.c2 });
  V().burst(e.x, e.y, e.def.c2, 20, 240, 0.8, 4, 'shard');
};
function introEnd(e) {
  e.noTouch = !!e.treeNoTouch;   // 古树不造成接触伤害，近战可以贴身输出
  G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 20, max: 260, life: 0.5, T: 0.5, col: '#ffffff' });
  C().shake(9); A().sfx('slam');
  if (e.kind === 'engine') spawnPylons(e, 3);
}
function phase2(e) {
  e.ph2 = true; e.trans = 1.3; e.bs = 'idle'; e.bt = 0; e.cd = 1; e.cast = 0; e.beam = null;
  for (const o of G.tele) if (o.owner === e) o.dead = true;
  for (const b of G.eproj) b.dead = true;
  G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 20, max: 340, life: 0.6, T: 0.6, col: e.def.c2 });
  V().burst(e.x, e.y, e.def.c2, 26, 320, 0.8, 4, 'spark');
  UI().banner('⚠ ' + e.def.name.split('·')[0] + ' 进入狂暴', 1600);
  C().shake(10); A().sfx('boss'); G.flash = 0.3;
  if (e.kind === 'beast') { e.look = ''; for (const o of G.objs) if (o.rock) o.life = 0; }
}
// 伤害修正：甲壳 / 护盾 / 弱点
function onHurt(e, dmg, kx, ky, src, brk) {
  if (e.intro > 0 || e.trans > 0) return 0;
  const k = e.kind, P = G.p;
  if (k === 'beast') {
    if (e.look === 'open') return dmg * 1.6;
    // 攻击来向：用击退方向反推；无击退的伤害按玩家位置算
    const from = (kx || ky) ? Math.atan2(-ky, -kx) : Math.atan2(P.y - e.y, P.x - e.x);
    if (Math.abs(angDiff(from, e.fa)) < 1.75) {
      if (brk >= 0.5) { e.crack += brk >= 2 ? 1.5 : brk >= 1 ? 1 : 0.34; if (e.crack >= 3) { e.crack = 0; armorBreak(e, 5, '甲壳碎裂!'); return dmg; } }
      if ((G.frame + (e.id | 0)) % 12 === 0) { say(e, '格挡', '#c8d4e6'); A().sfx('back'); }
      V().burst(e.x + Math.cos(from) * e.r * 0.8, e.y + Math.sin(from) * e.r * 0.6, '#dfe8f5', 2, 120, 0.2, 2, 'spark');
      return dmg * 0.22;
    }
    return dmg * 1.35;
  }
  if (k === 'engine') {
    if (e.cast > 0 && brk >= 1) Cb().interrupt(e);
    if (e.pylN > 0) { if ((G.frame + (e.id | 0)) % 14 === 0) say(e, '护盾', '#7ae8ff'); return dmg * 0.1; }
    return e.stun > 0 ? dmg * 1.5 : dmg;
  }
  // treant
  if (e.look === 'open') return dmg * 1.7;
  if ((G.frame + (e.id | 0)) % 16 === 0) say(e, '树皮', '#b0c890');
  return dmg * 0.4;
}
function armorBreak(e, t, txt) {
  e.look = 'open'; e.stun = Math.max(e.stun, t); e.bs = 'idle'; e.cd = 0.8; e.openT = t;
  for (const o of G.tele) if (o.owner === e) o.dead = true;
  say(e, txt, '#ffd24a');
  V().burst(e.x, e.y, '#dfe8f5', 22, 300, 0.7, 4, 'shard');
  G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 10, max: 140, life: 0.4, T: 0.4, col: '#ffe08a' });
  C().shake(12); Cb().stop(0.1); Cb().energy(14); A().sfx('explode'); G.cb.breaks++;
}
// 眩晕期间由主循环调用
B.stunned = function (e, dt) {
  if (e.intro > 0) { B.ai(e, dt, 0, 0, 999); return; }
  if (e.stun <= dt && e.look === 'open' && e.kind !== 'treant') { e.look = e.kind === 'engine' && e.pylN > 0 ? 'shield' : ''; }
  if (e.kind === 'treant' && e.stun <= dt && e.look === 'open') e.look = '';
};
B.ai = function (e, dt, dx, dy, d) {
  if (e.intro > 0) { e.intro -= dt; if (e.rise > 0) e.rise = Math.max(0, e.intro / 1.7); if (e.intro <= 0) introEnd(e); return Z; }
  if (!e.ph2 && e.hp < e.maxHp * 0.5) phase2(e);
  if (e.trans > 0) { e.trans -= dt; return Z; }
  return AI[e.kind](e, dt, dx, dy, d);
};
B.onKill = function (e) {
  if (e.log) { e.log.t1 = +G.time.toFixed(1); e.log.dur = +(G.time - e.log.t0).toFixed(1); e.log.taken = Math.round(G.damageTaken - e.log.taken0); }
  for (const o of G.enemies) if (o.static && o.owner === e && !o.dead) { o.dead = true; V().burst(o.x, o.y, o.def.c2, 8, 160, 0.4, 3, 'shard'); }
  for (const o of G.objs) if (o.rock) o.life = 0;
  for (const o of G.tele) o.dead = true;
  G.links.length = 0;
  for (let i = 0; i < 7; i++) G.bossFx.push({ t: 0.08 + i * 0.13, x: e.x + U.rand(-e.r, e.r), y: e.y + U.rand(-e.r, e.r) - 6, r: 30 + Math.random() * 30, c: e.def.c2 });
};
B.update = function (dt) {
  // 击败演出：连环爆炸
  const fx = G.bossFx;
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t -= dt; if (f.t <= 0) { V().explosion(f.x, f.y, f.r, [f.c, '#ffffff']); C().shake(6); A().sfx('explode'); fx.splice(i, 1); } }
  if (G.bossIntro) { G.bossIntro.t -= dt; if (G.bossIntro.t <= 0) G.bossIntro = null; }
  // 电弧连线每帧重建
  G.links.length = 0;
  for (const e of G.bigs) {
    if (e.dead || e.kind !== 'engine') continue;
    let n = 0;
    for (const p of e.pyl) if (!p.dead) { n++; G.links.push({ x0: e.x, y0: e.y - 8, x1: p.x, y1: p.y - 22, col: '#7ae8ff', seed: p.id, w: 2 }); }
    e.pylN = n;
    if (e.beam) { const b = e.beam; G.links.push({ x0: e.x, y0: e.y - 6, x1: e.x + Math.cos(b.ang) * b.len, y1: e.y - 6 + Math.sin(b.ang) * b.len, col: '#fff2a0', seed: 7, w: 4 }); }
  }
};

/* ======================= A 重甲兽 ======================= */
function crashed(e, ca, sa) {
  const m = SF.Map.get(), x = e.x + ca * e.r * 0.8, y = e.y + sa * e.r * 0.8, pad = 12;
  if (x < m.minX + pad || x > m.maxX - pad || y < m.minY + pad || y > m.maxY - pad) return true;
  const list = SF.Map.near(x - 60, y - 60, x + 60, y + 60);
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.dead || s.liquid) continue;
    if (s.prop) { if (Math.hypot(s.x - x, s.y - y) < s.r + 26) SF.Map.hitProps(s.x, s.y, 10, 999); continue; }
    if (s.t === 'c') { if (s.r >= 12 && Math.hypot(s.x - x, s.y - y) < s.r + pad) return true; }
    else if (s.t === 'r') { if (x > s.x - pad && x < s.x + s.w + pad && y > s.y - pad && y < s.y + s.h + pad) return true; }
  }
  for (const o of G.objs) if (!o.dead && o.rock && Math.hypot(o.x - x, o.y - y) < o.r + pad + 6) { o.life = 0; return true; }
  return false;
}
const AI = {};
AI.beast = function (e, dt, dx, dy, d) {
  const P = G.p, toP = Math.atan2(dy, dx), ph2 = e.ph2;
  if (e.look === 'open' && !(e.stun > 0)) e.look = '';
  const turn = (rate) => { const df = angDiff(toP, e.fa); e.fa += Math.max(-rate * dt, Math.min(rate * dt, df)); };
  e.face = Math.cos(e.fa) >= 0 ? 1 : -1;
  if (e.bs === 'idle') {
    turn(ph2 ? 2.0 : 1.5);
    e.cd -= dt;
    if (e.cd <= 0) {
      const seq = ph2 ? ['charge', 'stomp', 'charge', 'rocks'] : ['charge', 'stomp', 'rocks'];
      let a = seq[e.pi++ % seq.length];
      if (a === 'stomp' && d > 190) a = 'charge';
      if (a === 'charge') { e.bs = 'ctele'; e.bt = ph2 ? 0.75 : 0.95; e.chargeN = ph2 ? 2 : 1; e.lockAng = toP; e.fa = toP; e.tl = tele({ k: 'line', x: e.x, y: e.y, x2: e.x + Math.cos(toP) * 520, y2: e.y + Math.sin(toP) * 520, w: e.r * 1.9, t: e.bt, owner: e, stunCancel: true }); A().sfx('warn'); }
      else if (a === 'stomp') { e.bs = 'stomp'; e.bt = 0.9; tele({ k: 'circle', x: e.x, y: e.y, r: 125, t: 0.9, dmg: e.dmg * 1.3, owner: e, follow: true, stunCancel: true, on: o => { boom(o.x, o.y, 100, ['#ff8a3a', '#ffe08a']); C().shake(10); G.decals.push({ k: 'scorch', x: o.x, y: o.y, r: 80, life: 6, T: 6, rot: 0 }); if (e.ph2) ring(e, 16, 150, e.dmg * 0.5, Math.random() * TAU, { every: 4, n: 1 }); } }); }
      else { e.bs = 'rocks'; e.bt = 0.6; const n = ph2 ? 4 : 3; for (let i = 0; i < n; i++) { const ox = i ? U.rand(-90, 90) : 0, oy = i ? U.rand(-90, 90) : 0; tele({ k: 'circle', x: P.x + ox + P.vx * 0.3, y: P.y + oy + P.vy * 0.3, r: 42, t: 0.95 + i * 0.22, dmg: e.dmg, on: o => { boom(o.x, o.y, 40, ['#b0a898', '#ffffff']); C().shake(5); const rocks = G.objs.filter(q => q.rock && !q.dead); if (rocks.length >= 5) rocks[0].life = 0; G.objs.push({ art: 'rock:boss', x: o.x, y: o.y, r: 18, solid: true, rock: true, life: 16, rise: 0.25, riseT: 0.25, mini: '#b0a898' }); } }); } A().sfx('warn'); }
    }
    if (d > e.r + 46) return [Math.cos(e.fa) * e.spd * (ph2 ? 1.25 : 1), Math.sin(e.fa) * e.spd * (ph2 ? 1.25 : 1)];
    return Z;
  }
  if (e.bs === 'ctele') {
    e.bt -= dt; e.windup = 0.1;
    if (e.bt > 0.3) { // 前段还会缓慢修正方向，最后 0.3 秒锁死
      const df = angDiff(toP, e.lockAng); e.lockAng += Math.max(-1.2 * dt, Math.min(1.2 * dt, df)); e.fa = e.lockAng;
      if (e.tl && !e.tl.dead) { e.tl.x = e.x; e.tl.y = e.y; e.tl.x2 = e.x + Math.cos(e.lockAng) * 520; e.tl.y2 = e.y + Math.sin(e.lockAng) * 520; }
    }
    if (e.bt <= 0) { e.bs = 'charge'; e.bt = 0.95; e.windup = 0; A().sfx('dash'); }
    return Z;
  }
  if (e.bs === 'charge') {
    e.bt -= dt;
    const ca = Math.cos(e.lockAng), sa = Math.sin(e.lockAng);
    if ((G.frame & 1) === 0) V().burst(e.x - ca * e.r, e.y + e.r * 0.5, '#b0a898', 2, 80, 0.4, 3, 'smoke');
    if (crashed(e, ca, sa)) {
      e.x -= ca * 10; e.y -= sa * 10;
      armorBreak(e, ph2 ? 2.4 : 3, '撞晕!');
      e.kx = 0; e.ky = 0;
      return Z;
    }
    if (e.bt <= 0) {
      if (--e.chargeN > 0) { e.bs = 'ctele'; e.bt = 0.55; e.lockAng = toP; e.fa = toP; e.tl = tele({ k: 'line', x: e.x, y: e.y, x2: e.x + Math.cos(toP) * 520, y2: e.y + Math.sin(toP) * 520, w: e.r * 1.9, t: e.bt, owner: e, stunCancel: true }); }
      else { e.bs = 'rest'; e.bt = 0.9; }
    }
    return [ca * 560, sa * 560];
  }
  if (e.bs === 'stomp' || e.bs === 'rocks' || e.bs === 'rest') {
    e.bt -= dt; if (e.bs !== 'rest') e.windup = 0.1;
    if (e.bt <= 0) { e.bs = 'idle'; e.cd = ph2 ? 1.0 : 1.5; e.windup = 0; }
    return Z;
  }
  e.bs = 'idle'; return Z;
};

/* ======================= B 雷霆机关 ======================= */
function spawnPylons(e, n) {
  const off = Math.random() * TAU, P = G.p;
  // 以「机关与玩家之间」为圆心部署，保证电塔落在玩家这一侧、走得到
  const cx = (e.x + P.x) / 2, cy = (e.y + P.y) / 2;
  e.pyl = [];
  for (let i = 0; i < n; i++) {
    const a = off + i / n * TAU, p = SF.Map.nearestValid(cx + Math.cos(a) * 150, cy + Math.sin(a) * 125);
    const py = C().spawnEnemy('pylon', p[0], p[1]);
    py.owner = e; py.noTouch = true; py.fireT = 2 + i * 0.8;
    py.onDie = q => { const left = e.pyl.filter(x => !x.dead && x !== q).length; if (!e.dead) { if (e.cast > 0) Cb().interrupt(e); if (left === 0) overload(e); else say(e, '电塔 ' + left, '#7ae8ff'); } };
    py.upd = (q, dt) => {
      if (!e.ph2 || e.dead) return;
      q.fireT -= dt;
      if (q.fireT <= 0.5 && q.fireT + dt > 0.5) q.flash = 0.3;
      if (q.fireT <= 0) { q.fireT = 3.2; C().shootAt(q.x, q.y - 20, Math.atan2(G.p.y - q.y + 20, G.p.x - q.x), 150, e.dmg * 0.45, '#7ae8ff', 5); }
    };
    G.fx.push({ k: 'pillar', x: p[0], y: p[1], life: 0.4, T: 0.4 });
    e.pyl.push(py);
  }
  e.pylN = n; e.look = 'shield'; A().sfx('warn');
}
function overload(e) {
  e.look = ''; e.stun = e.ph2 ? 4.2 : 5; e.beam = null; e.cast = 0; e.bs = 'reboot'; e.bt = 0; e.weakOpen = e.stun;
  for (const o of G.tele) if (o.owner === e) o.dead = true;
  say(e, '过载!', '#fff2a0');
  V().burst(e.x, e.y, '#7ae8ff', 26, 320, 0.8, 4, 'spark');
  G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 10, max: 200, life: 0.5, T: 0.5, col: '#7ae8ff' });
  C().shake(12); Cb().stop(0.1); Cb().energy(16); A().sfx('explode'); G.cb.breaks++;
}
AI.engine = function (e, dt, dx, dy, d) {
  const P = G.p, toP = Math.atan2(dy, dx), ph2 = e.ph2;
  if (e.weakOpen > 0) e.weakOpen -= dt;
  let vx = 0, vy = 0;
  if (e.bs === 'reboot') { // 过载结束：重启并重新架设电塔
    e.bt = (e.bt || 0) + dt;
    if (e.bt > 0.9) { e.bt = 0; e.bs = 'idle'; e.cd = 1.4; spawnPylons(e, ph2 ? 4 : 3); G.fx.push({ k: 'ring', x: e.x, y: e.y, r: 20, max: 220, life: 0.4, T: 0.4, col: '#7ae8ff' }); }
    return Z;
  }
  if (e.cast > 0) { // 过载充能：被破甲技能命中或失去一座电塔即被打断
    e.cast -= dt;
    if (e.cast <= 0) { e.cast = 0; e.volley = 3; e.vt = 0; }
    return Z;
  }
  if (e.volley > 0) { e.vt -= dt; if (e.vt <= 0) { e.vt = 0.55; ring(e, 20, 135, e.dmg * 0.5, (e.volley % 2) * 0.157 + toP, { every: 5, n: 2 }); e.volley--; if (!e.volley) e.cd = 1.6; } return Z; }
  if (e.beam) { // 旋转电弧
    const b = e.beam; b.t -= dt; b.ang += b.dir * b.rate * dt;
    const ca = Math.cos(b.ang), sa = Math.sin(b.ang), t = Math.max(0, Math.min(b.len, (P.x - e.x) * ca + (P.y - e.y) * sa));
    if (Math.hypot(P.x - e.x - ca * t, P.y - e.y - sa * t) < 11 + P.r * 0.5) C().hurtPlayer(e.dmg);
    if ((G.frame & 3) === 0) V().burst(e.x + ca * b.len * Math.random(), e.y + sa * b.len * Math.random(), '#fff2a0', 1, 60, 0.25, 2, 'spark');
    if (b.t <= 0) { e.beam = null; e.cd = 1.3; }
    return Z;
  }
  if (e.bs === 'sweepT') { e.bt -= dt; if (e.bt <= 0) { e.bs = 'idle'; e.beam = { ang: e.sa, dir: e.sd, rate: ph2 ? 1.25 : 1.0, t: ph2 ? 2.0 : 1.7, len: 400 }; A().sfx('ult'); } return Z; }
  // 悬浮：与玩家保持中距离；被拉远时加速追上
  const sp = d > 420 ? 170 : e.spd;
  if (d > 280) { vx = dx / d * sp; vy = dy / d * sp; } else if (d < 150) { vx = -dx / d * e.spd; vy = -dy / d * e.spd; }
  // 战场被拖走（电塔全在远处）：把剩余电塔召回到玩家附近重新部署，避免「护盾常驻、塔在屏幕外」
  if (e.pylN > 0) {
    let nearPy = 1e9; for (const q of e.pyl) if (!q.dead) nearPy = Math.min(nearPy, Math.hypot(q.x - P.x, q.y - P.y));
    e.farT = nearPy > 430 ? (e.farT || 0) + dt : 0;
    if (e.farT > 2.5 && d < 330) {
      e.farT = 0; const alive = e.pyl.filter(q => !q.dead), off = Math.random() * TAU, cx = (e.x + P.x) / 2, cy = (e.y + P.y) / 2;
      alive.forEach((q, i) => {
        V().burst(q.x, q.y, '#7ae8ff', 8, 160, 0.4, 3, 'spark');
        const a = off + i / alive.length * TAU, p = SF.Map.nearestValid(cx + Math.cos(a) * 150, cy + Math.sin(a) * 125);
        q.x = p[0]; q.y = p[1];
        G.fx.push({ k: 'ring', x: q.x, y: q.y, r: 6, max: 46, life: 0.35, T: 0.35, col: '#7ae8ff' });
      });
      say(e, '电塔重新部署', '#7ae8ff'); A().sfx('warn');
    }
  }
  e.cd -= dt;
  if (e.cd <= 0) {
    const seq = ['strike', 'sweep', 'tether', 'cast'];
    let a = seq[e.pi++ % seq.length];
    if (a === 'tether' && e.pylN < 2) a = 'strike';
    if (a === 'strike') { const n = ph2 ? 5 : 4; for (let i = 0; i < n; i++) tele({ k: 'circle', x: P.x + P.vx * 0.25 * i + (i ? U.rand(-40, 40) : 0), y: P.y + P.vy * 0.25 * i + (i ? U.rand(-40, 40) : 0), r: 46, t: 0.7 + i * 0.3, dmg: e.dmg, col: '#7ae8ff', on: o => { G.fx.push({ k: 'pillar', x: o.x, y: o.y, life: 0.3, T: 0.3 }); V().burst(o.x, o.y, '#7ae8ff', 8, 200, 0.35, 3, 'spark'); A().sfx('explode'); } }); e.cd = 2.4; A().sfx('warn'); }
    else if (a === 'sweep') { e.sd = Math.random() < 0.5 ? 1 : -1; e.sa = toP - e.sd * 0.9; e.bs = 'sweepT'; e.bt = 0.9; tele({ k: 'line', x: e.x, y: e.y, x2: e.x + Math.cos(e.sa) * 400, y2: e.y + Math.sin(e.sa) * 400, w: 16, t: 0.9, owner: e, col: '#fff2a0' }); tele({ k: 'cone', x: e.x, y: e.y, r: 400, ang: e.sa + e.sd * 0.85, half: 0.85, t: 0.9, owner: e, col: '#ffe08a' }); A().sfx('warn'); }
    else if (a === 'tether') { const ps = e.pyl.filter(p => !p.dead); for (let i = 0; i < ps.length; i++) { const p = ps[i], q = ps[(i + 1) % ps.length]; if (ps.length === 2 && i === 1) break; tele({ k: 'line', x: p.x, y: p.y, x2: q.x, y2: q.y, w: 20, t: 1.1, dmg: e.dmg, owner: e, col: '#7ae8ff', on: o => { G.fx.push({ k: 'line', x0: o.x, y0: o.y - 16, x1: o.x2, y1: o.y2 - 16, w: 12, life: 0.3, T: 0.3, col: '#bff4ff' }); A().sfx('explode'); } }); } e.cd = 2.2; A().sfx('warn'); }
    else { e.cast = e.castT = ph2 ? 2.6 : 3.1; say(e, '充能中!', '#ff9a3a'); A().sfx('warn'); }
  }
  return [vx, vy];
};

/* ======================= C 古树守卫 ======================= */
function spikeLine(e, ang, n, t0) {
  for (let i = 0; i < n; i++) {
    const x = e.x + Math.cos(ang) * (e.r + 26 + i * 48), y = e.y + Math.sin(ang) * (e.r + 26 + i * 48);
    tele({ k: 'circle', x, y, r: 30, t: t0 + i * 0.11, dmg: e.dmg, owner: e, col: '#ff8a3a', on: o => { G.objs.push({ art: 'root', x: o.x, y: o.y, r: 10, life: 0.5, rise: 0.12, riseT: 0.12 }); V().burst(o.x, o.y, '#8a6a3a', 5, 140, 0.35, 3, 'shard'); if (i % 2 === 0) A().sfx('slam'); } });
  }
}
function rootCage(e) {
  const P = G.p, n = e.ph2 ? 6 : 5, off = Math.random() * TAU;
  const set = [];
  for (let i = 0; i < n; i++) {
    const a = off + i / n * TAU, p = SF.Map.nearestValid(P.x + Math.cos(a) * 92, P.y + Math.sin(a) * 78);
    tele({ k: 'circle', x: p[0], y: p[1], r: 20, t: 0.8, owner: e, col: '#ff8a3a', on: o => {
      if (e.dead) return;
      const r = C().spawnEnemy('root', o.x, o.y);
      r.owner = e; r.life = 11; r.lash = 1.6 + Math.random(); r.cage = set; set.push(r);
      const dd = Math.hypot(G.p.x - o.x, G.p.y - o.y); if (dd < 24) C().hurtPlayer(e.dmg * 0.6);
      r.onDie = q => { if (q.wither || e.dead) return; if (set.length >= n && set.every(x => x.dead || x === q)) { armorBreak(e, 3.2, '根须尽断!'); } };
      r.upd = (q, dt) => {
        q.life -= dt; q.lash -= dt;
        if (q.life <= 0) { q.wither = true; q.hp = 0; q.dead = true; V().burst(q.x, q.y, '#6a4a2a', 6, 100, 0.4, 3, 'shard'); return; }
        const dx = G.p.x - q.x, dy = G.p.y - q.y, d = Math.hypot(dx, dy) || 0.01, rr = q.r + G.p.r - 2;
        if (d < rr) { G.p.x += dx / d * (rr - d); G.p.y += dy / d * (rr - d); }
        if (q.lash <= 0) { q.lash = 2.6; tele({ k: 'circle', x: q.x, y: q.y, r: 38, t: 0.65, dmg: e.dmg * 0.7, owner: q, col: '#ff8a3a' }); }
      };
      V().burst(o.x, o.y, '#8a6a3a', 6, 140, 0.4, 3, 'shard');
    } });
  }
  A().sfx('warn');
}
AI.treant = function (e, dt, dx, dy, d) {
  const P = G.p, toP = Math.atan2(dy, dx), ph2 = e.ph2;
  e.rise = 0;
  if (e.bs === 'tired') { e.bt -= dt; if (e.bt <= 0) { e.bs = 'idle'; e.look = ''; e.cd = 1; } return Z; }
  if (e.look === 'open' && !(e.stun > 0)) e.look = '';
  if (e.bs === 'slam') { e.bt -= dt; e.windup = 0.1; if (e.bt <= 0) { e.windup = 0; e.bs = 'tired'; e.bt = ph2 ? 2.2 : 2.8; e.look = 'open'; say(e, '树心暴露!', '#ffd24a'); } return Z; }
  if (ph2 && e.leaf > 0) { e.leaf -= dt; e.lt = (e.lt || 0) - dt; if (e.lt <= 0) { e.lt = 0.16; e.la = (e.la || 0) + 0.55; C().shootAt(e.x, e.y - 10, e.la, 115, e.dmg * 0.4, '#9ad85a', 5); C().shootAt(e.x, e.y - 10, e.la + Math.PI, 115, e.dmg * 0.4, '#9ad85a', 5); } }
  // 逃得太远：脚下冒出根刺把人赶回来
  if (d > 470) { e.far = (e.far || 0) - dt; if (e.far <= 0) { e.far = 1.1; tele({ k: 'circle', x: P.x + P.vx * 0.3, y: P.y + P.vy * 0.3, r: 40, t: 0.7, dmg: e.dmg * 0.8, owner: e, col: '#ff8a3a' }); } }
  // 玩家长时间远离（被怪群挤走或绕到地形另一侧）：古树遁地，在玩家附近带预警地重新破土，避免关底战停滞
  e.awayT = d > 600 ? (e.awayT || 0) + dt : Math.min(e.awayT || 0, 0);
  if (e.awayT > 5 && e.bs === 'idle' && !(e.stun > 0)) {
    e.awayT = -4; const p = reachSpot(210);
    say(e, '遁地', '#c8a05a'); A().sfx('warn');
    tele({ k: 'circle', x: p[0], y: p[1], r: 64, t: 1.5, dmg: e.dmg, owner: e, col: '#ff8a3a', on: o => { boom(e.x, e.y, 40, ['#8a6a3a', '#c8a05a']); e.x = o.x; e.y = o.y; boom(o.x, o.y, 70, ['#c8a05a', '#ffe08a']); C().shake(12); } });
  }
  e.cd -= dt;
  if (e.cd <= 0) {
    const seq = ['spikes', 'cage', 'slam', 'seeds', 'spikes', 'slam'];
    let a = seq[e.pi++ % seq.length];
    if (a === 'cage' && G.enemies.some(q => q.def === E.root && !q.dead)) a = 'spikes';
    if (a === 'slam' && d > 300) a = 'spikes';
    if (a === 'spikes') { const n = Math.min(9, Math.max(4, Math.ceil((d - e.r) / 48) + 2)); spikeLine(e, toP, n, 0.6); if (ph2) { spikeLine(e, toP + 0.5, n, 0.75); spikeLine(e, toP - 0.5, n, 0.75); } e.cd = ph2 ? 1.7 : 2.2; A().sfx('warn'); }
    else if (a === 'cage') { rootCage(e); e.cd = 2.6; }
    else if (a === 'slam') { e.bs = 'slam'; e.bt = 1.15; tele({ k: 'cone', x: e.x, y: e.y, r: 270, ang: toP, half: 0.62, t: 1.15, dmg: e.dmg * 1.6, owner: e, stunCancel: true, on: o => { for (let i = 1; i <= 3; i++) boom(o.x + Math.cos(o.ang) * i * 75, o.y + Math.sin(o.ang) * i * 75, 50, ['#c8a05a', '#ffe08a']); C().shake(12); } }); A().sfx('warn'); }
    else { const n = ph2 ? 4 : 3; for (let i = 0; i < n; i++) { const a2 = Math.random() * TAU, p = SF.Map.nearestValid(P.x + Math.cos(a2) * 130, P.y + Math.sin(a2) * 110); tele({ k: 'circle', x: p[0], y: p[1], r: 26, t: 1.0 + i * 0.15, dmg: e.dmg * 0.5, owner: e, col: '#9ad85a', on: o => { for (let k = 0; k < 2; k++) C().spawnEnemy(ph2 && k ? 'bat' : e.def.minion, o.x + U.rand(-10, 10), o.y + U.rand(-10, 10)); V().burst(o.x, o.y, '#9ad85a', 8, 150, 0.4, 3); } }); } e.cd = 2.4; if (ph2) e.leaf = 2.2; A().sfx('warn'); }
  }
  return Z;
};
})(window.SF = window.SF || {});
