/* 战斗核心：瞄准、普攻、闪避、主动技能、能量、预警、精英词缀、打击感
 * 设计原则：普攻可自动/辅助，但关键输出、爆发、控制、位移、破盾、保命都必须由玩家主动完成。 */
(function (SF) {
'use strict';
const U = SF.U, TAU = U.TAU, G = SF.G;
const Cb = SF.Combat = {};
const C = () => SF.Core, V = () => SF.VFX, A = () => SF.Audio, UI = () => SF.UI, In = () => SF.Input;
const set = () => SF.Save.data.set;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
Cb.angDiff = angDiff;

/* ======================= 数据 ======================= */
// 普攻形态（按英雄武器）
SF.BASIC = {
  staff: { name: '星辉法杖', desc: '沿瞄准方向连射星辉弹，可穿透 1 个敌人', cd: 0.40, dmg: 11, range: 330, spd: 560 },
  sword: { name: '破阵长剑', desc: '近身三连斩，第三击范围更大并可斩落弹幕', cd: 0.42, dmg: 17, range: 78 },
  bow:   { name: '逐风长弓', desc: '远距离穿透箭，对远处目标伤害更高', cd: 0.52, dmg: 16, range: 430, spd: 820 },
  flask: { name: '炼金药瓶', desc: '抛掷药瓶，在落点爆炸造成范围伤害', cd: 0.72, dmg: 15, range: 230, rad: 50 }
};
// 主动技能
SF.SKILLS = {
  lance:    { name: '星辉长枪', tag: '穿透 · 蓄力', cd: 5, aim: 'line', len: 400, w: 22, refund: 0.25, desc: '按住蓄力、松开沿瞄准方向贯穿一线敌人；满蓄力伤害翻倍并击碎护盾' },
  lunge:    { name: '流星突进', tag: '位移 · 无敌', cd: 6, aim: 'line', len: 190, w: 36, refund: 0.7, desc: '朝瞄准方向突进并斩过沿途敌人，期间无敌；击杀返还冷却' },
  well:     { name: '引力奇点', tag: '聚怪 · 控制', cd: 11, aim: 'circle', range: 270, r: 105, refund: 0.12, desc: '在目标点生成奇点，持续牵引周围敌人，结束时引爆' },
  shatter:  { name: '破甲震击', tag: '破盾 · 打断', cd: 7, aim: 'cone', len: 135, half: 0.78, refund: 0.3, desc: '扇形震击：击碎护盾与甲壳、打断施法并眩晕，还能震碎弹幕' },
  aegis:    { name: '星辉壁垒', tag: '保命 · 反制', cd: 9, aim: 'self', r: 140, refund: 0, desc: '展开 0.6 秒壁垒：抵挡伤害时反震周围敌人、清除弹幕并返还一半冷却' },
  starfall: { name: '星陨', tag: '爆发 · 终结', energy: 100, aim: 'circle', range: 330, r: 118, desc: '能量充满后把巨星砸向指定地点；对眩晕或暴露弱点的目标伤害提升 60%' }
};
SF.SKILL_IDS = ['lance', 'lunge', 'well', 'shatter', 'aegis'];
SF.SKILL_MAX = 5;
SF.LOADOUT_DEF = { aileen: ['lance', 'well'], kane: ['lunge', 'shatter'], vera: ['lance', 'lunge'], yuki: ['well', 'shatter'], sael: ['lance', 'aegis'], rock: ['shatter', 'well'], odin: ['lunge', 'aegis'], ignis: ['lance', 'shatter'] };
SF.loadout = function (ch) {
  const d = SF.Save.data, lo = (d.loadout && d.loadout[ch]) || SF.LOADOUT_DEF[ch] || ['lance', 'well'];
  const a = SF.SKILL_IDS.includes(lo[0]) ? lo[0] : 'lance';
  let b = SF.SKILL_IDS.includes(lo[1]) ? lo[1] : 'well';
  if (b === a) b = SF.SKILL_IDS.find(x => x !== a);
  return [a, b];
};
const ELITE_MODS = {
  shield: { name: '护盾', col: '#7fd8ff' },
  caster: { name: '咒术', col: '#ff9a3a' },
  swift:  { name: '迅捷', col: '#9fffb0' }
};
SF.ELITE_MODS = ELITE_MODS;

const bm = () => G.stats.might * (1 + 0.06 * (G.level - 1));   // 普攻/技能随等级成长
Cb.bm = bm;
const skMul = s => 1 + 0.22 * (s.lv - 1);

/* ======================= 开局 ======================= */
Cb.start = function () {
  const P = G.p, lo = SF.loadout(G.chId), wp = SF.heroWeapon(G.chId);
  const mk = id => ({ id, cd: 0, max: SF.SKILLS[id].cd || 0, lv: 1, buf: 0 });
  G.cb = {
    wp, atkT: 0.3, combo: 0, comboT: 0, basicLv: 1, energy: 0, empower: 0,
    slots: [mk(lo[0]), mk(lo[1]), mk('starfall')], hold: null, wells: [], falls: [], faceT: 0,
    perfect: 0, dodges: 0, casts: 0, interrupts: 0, breaks: 0
  };
  G.tele = []; G.objs = []; G.links = []; G.preview = null; G.hitstop = 0; G.slowT = 0; G.chroma = 0;
  G.dmgBy = { basic: 0, skill: 0, weapon: 0, other: 0 };
  Object.assign(P, { aim: 0, aimOn: false, swing: 0, swingT: 0.16, swingDir: 1, recoil: 0, guard: 0, guardHit: false, lungeT: 0, lvx: 0, lvy: 0, dodgeI: 0, dodgeOk: false, hitFlash: 0 });
};

/* ======================= 通用 ======================= */
Cb.stop = function (t) { if (set().hitstop !== false) G.hitstop = Math.max(G.hitstop || 0, t); };
Cb.kick = function (ang, amt) { const k = G.kick || (G.kick = [0, 0]); k[0] += Math.cos(ang) * amt; k[1] += Math.sin(ang) * amt; };
Cb.energy = function (v) { const cb = G.cb; if (!cb) return; const full = cb.energy >= 100; cb.energy = Math.max(0, Math.min(100, cb.energy + v)); if (!full && cb.energy >= 100) { A().sfx('levelup'); UI().toast && UI().toast('☄ 星陨已就绪'); } };
function hurt(e, dmg, kx, ky, src, brk) {
  const c = C(); c.src = src; c.brk = brk || 0;
  c.hurt(e, dmg, kx, ky);
  c.src = null; c.brk = 0;
}
Cb.hurt = hurt;
function forCone(x, y, r, ang, half, fn) {
  const arr = G.enemies;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i]; if (e.dead) continue;
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 0.01;
    if (d > r + e.r) continue;
    if (d > e.r && Math.abs(angDiff(Math.atan2(dy, dx), ang)) > half + Math.asin(Math.min(1, e.r / d))) continue;
    fn(e, dx / d, dy / d, d);
  }
}
function forCircle(x, y, r, fn) {
  const arr = G.enemies;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i]; if (e.dead) continue;
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 0.01;
    if (d > r + e.r) continue;
    fn(e, dx / d, dy / d, d);
  }
}
Cb.forCircle = forCircle; Cb.forCone = forCone;
function clearBullets(x, y, r, ang, half) {
  let n = 0;
  for (const b of G.eproj) {
    if (b.dead) continue;
    const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy);
    if (d > r) continue;
    if (half !== undefined && d > 14 && Math.abs(angDiff(Math.atan2(dy, dx), ang)) > half) continue;
    b.dead = true; n++; V().burst(b.x, b.y, '#ffffff', 3, 70, 0.25, 2, 'spark');
  }
  return n;
}
Cb.clearBullets = clearBullets;
// 没有手动瞄准时的辅助目标（最近的敌人；优先暴露弱点的 Boss）
function assistTarget(range) {
  const t = C().nearest(3, range);
  if (!t.length) return null;
  for (let i = 0; i < t.length; i++) if (t[i].boss && (t[i].look === 'open' || t[i].stun > 0)) return t[i];
  return t[0];
}

/* ======================= 预警（敌方范围攻击的统一入口） ======================= */
// o: { k:'circle'|'line'|'cone', x,y, r | x2,y2,w | r,ang,half, t, dmg, owner?, on?(o, hit), col?, follow? }
Cb.tele = function (o) { o.T = o.t; G.tele.push(o); return o; };
Cb.inTele = function (o, px, py, pad) {
  pad = pad || 0;
  if (o.k === 'circle') return Math.hypot(px - o.x, py - o.y) < o.r + pad;
  if (o.k === 'line') {
    const vx = o.x2 - o.x, vy = o.y2 - o.y, L2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((px - o.x) * vx + (py - o.y) * vy) / L2));
    return Math.hypot(px - o.x - vx * t, py - o.y - vy * t) < o.w / 2 + pad;
  }
  if (o.k === 'cone') {
    const dx = px - o.x, dy = py - o.y, d = Math.hypot(dx, dy);
    return d < o.r + pad && (d < 8 || Math.abs(angDiff(Math.atan2(dy, dx), o.ang)) < o.half + pad / Math.max(d, 1));
  }
  return false;
};
function updateTele(dt) {
  const P = G.p, arr = G.tele;
  for (let i = 0; i < arr.length; i++) {
    const o = arr[i];
    if (o.dead) continue;
    if (o.owner && (o.owner.dead || (o.stunCancel && o.owner.stun > 0))) { o.dead = true; continue; }
    if (o.follow && o.owner) { const dx = o.owner.x - o.x, dy = o.owner.y - o.y; o.x += dx; o.y += dy; if (o.k === 'line') { o.x2 += dx; o.y2 += dy; } }
    o.t -= dt;
    if (o.t <= 0) {
      o.dead = true;
      const hit = Cb.inTele(o, P.x, P.y, -P.r * 0.35);
      if (hit && o.dmg) C().hurtPlayer(o.dmg);
      if (o.on) o.on(o, hit);
    }
  }
  let j = 0; for (let i = 0; i < arr.length; i++) if (!arr[i].dead) arr[j++] = arr[i]; arr.length = j;
}

/* ======================= 普攻 ======================= */
function basicAttack(ang, cb) {
  const P = G.p, wp = cb.wp, b = SF.BASIC[wp], lv = cb.basicLv, emp = cb.empower > 0;
  let dmg = b.dmg * bm() * (1 + 0.15 * (lv - 1)) * (emp ? 2.5 : 1) * (G.berserkT > 0 ? 1.4 : 1);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  if (emp) { cb.empower = 0; V().burst(P.x + ca * 14, P.y + sa * 14, '#fff2a0', 8, 160, 0.3, 3, 'spark'); }
  cb.faceT = 0.5; P.recoil = 0.09;
  if (wp === 'staff') {
    const n = 1 + (lv >= 3 ? 1 : 0) + (lv >= 5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = ang + (i - (n - 1) / 2) * 0.13;
      C().addProj({ x: P.x + ca * 14, y: P.y - 4 + sa * 14, vx: Math.cos(a) * b.spd, vy: Math.sin(a) * b.spd, r: emp ? 9 : 6, dmg: dmg * (i ? 0.6 : 1), pierce: emp ? 6 : 1, life: b.range / b.spd, kb: 90, k: 'bolt', col: emp ? '#fff2a0' : '#9fd8ff', src: 'basic' });
    }
    A().sfx('shoot');
  } else if (wp === 'bow') {
    C().addProj({ x: P.x + ca * 12, y: P.y - 4 + sa * 12, vx: ca * b.spd, vy: sa * b.spd, r: emp ? 8 : 5, dmg, pierce: 2 + (lv - 1) + (emp ? 6 : 0), life: b.range / b.spd, kb: 110, k: 'arrow', col: emp ? '#fff2a0' : '#c8ff9a', src: 'basic', x0: P.x, y0: P.y,
      onHit: (p, e) => { if (Math.hypot(e.x - p.x0, e.y - p.y0) > 190) { hurt(e, p.dmg * 0.4, 0, 0, 'basic'); } } });
    A().sfx('shoot');
  } else if (wp === 'flask') {
    let dist = b.range * 0.75;
    const t = assistTarget(b.range + 30), ai = In().aimInfo();
    if (ai && ai.wx !== undefined) dist = Math.min(b.range, Math.hypot(ai.wx - P.x, ai.wy - P.y));
    else if (ai) dist = b.range * Math.max(0.3, ai.mag);
    else if (t) dist = Math.min(b.range, Math.hypot(t.x - P.x, t.y - P.y));
    const T = 0.36 + dist / 900, rad = b.rad * (1 + 0.1 * (lv - 1)) * (emp ? 1.4 : 1);
    C().addProj({ x: P.x, y: P.y - 4, vx: ca * dist / T, vy: sa * dist / T, r: 1, dmg, pierce: 99, life: T + 0.2, k: 'flask', nohit: true, t: 0, src: 'basic',
      upd: (p, dt) => {
        p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.h = Math.sin(Math.PI * Math.min(1, p.t / T)) * 34;
        if (p.t >= T) {
          p.dead = true;
          forCircle(p.x, p.y, rad, (e, ux, uy) => hurt(e, p.dmg, ux * 170, uy * 170, 'basic'));
          SF.Map.hitProps(p.x, p.y, rad, p.dmg);
          V().explosion(p.x, p.y, rad * 0.8, emp ? ['#fff2a0', '#ffffff'] : ['#7ae06a', '#eaffb0']);
          G.fx.push({ k: 'ring', x: p.x, y: p.y, r: 6, max: rad, life: 0.25, T: 0.25, col: '#b8ff8a' });
          A().sfx('explode');
        }
      } });
    A().sfx('dash');
  } else { // sword
    cb.combo = cb.comboT > 0 ? (cb.combo + 1) % 3 : 0; cb.comboT = 0.9;
    const fin = cb.combo === 2, r = (fin ? 92 : 74) * (1 + 0.1 * (lv - 1)) * (emp ? 1.25 : 1), half = fin ? 1.5 : 1.05;
    if (fin) dmg *= 1.7;
    let n = 0;
    forCone(P.x, P.y, r, ang, half, (e, ux, uy) => { hurt(e, dmg, ux * (fin ? 330 : 190), uy * (fin ? 330 : 190), 'basic', fin ? 0.6 : 0); n++; });
    SF.Map.hitProps(P.x + ca * r * 0.5, P.y + sa * r * 0.5, r * 0.6, dmg);
    if (fin || emp) clearBullets(P.x, P.y, r, ang, half);
    P.swing = P.swingT = fin ? 0.2 : 0.15; P.swingDir = cb.combo === 1 ? -1 : 1;
    G.fx.push({ k: 'slash', x: P.x, y: P.y - 3, r: r, ang, half, dir: P.swingDir, thick: fin ? 0.5 : 0.4, life: P.swingT + 0.06, T: P.swingT + 0.06, col: emp ? '#fff2a0' : fin ? '#ffe08a' : '#dff3ff', follow2: true });
    if (n) { Cb.kick(ang, fin ? 5 : 2); if (fin) { Cb.stop(0.05); C().shake(4); } }
    A().sfx(fin ? 'slam' : 'dash');
  }
}

/* ======================= 技能 ======================= */
// 计算某技能当前的瞄准参数（方向 / 落点）
function aimFor(sk, hold) {
  const P = G.p, d = SF.SKILLS[sk.id], inp = In();
  let ang = P.aim, tx, ty, manual = false;
  if (hold && hold.src === 'touch' && inp.drag.mag > 0.18) {
    ang = Math.atan2(inp.drag.y, inp.drag.x); manual = true;
    if (d.aim === 'circle') { const m = Math.min(1, inp.drag.mag) * d.range; tx = P.x + Math.cos(ang) * m; ty = P.y + Math.sin(ang) * m; }
  } else {
    const ai = inp.aimInfo();
    if (ai) {
      ang = ai.ang; manual = true;
      if (d.aim === 'circle') {
        if (ai.wx !== undefined) { const dx = ai.wx - P.x, dy = ai.wy - P.y, dd = Math.hypot(dx, dy) || 1, m = Math.min(d.range, dd); tx = P.x + dx / dd * m; ty = P.y + dy / dd * m; }
        else { const m = Math.max(0.35, ai.mag) * d.range; tx = P.x + Math.cos(ang) * m; ty = P.y + Math.sin(ang) * m; }
      }
    }
  }
  if (!manual) { // 辅助：朝最近目标；落点技能选敌群质心
    const t = assistTarget((d.range || d.len || 200) + 60);
    if (t) {
      ang = Math.atan2(t.y - P.y, t.x - P.x);
      if (d.aim === 'circle') {
        let sx = 0, sy = 0, n = 0;
        forCircle(t.x, t.y, d.r, e => { sx += e.x; sy += e.y; n++; });
        tx = n ? sx / n : t.x; ty = n ? sy / n : t.y;
        const dx = tx - P.x, dy = ty - P.y, dd = Math.hypot(dx, dy) || 1; if (dd > d.range) { tx = P.x + dx / dd * d.range; ty = P.y + dy / dd * d.range; }
      }
    } else if (d.aim === 'circle') { tx = P.x + Math.cos(ang) * d.range * 0.6; ty = P.y + Math.sin(ang) * d.range * 0.6; }
  }
  return { ang, tx, ty };
}
function ready(sk) { return sk.id === 'starfall' ? G.cb.energy >= 100 : sk.cd <= 0; }
Cb.ready = i => !!G.cb && ready(G.cb.slots[i]);
// 按下：开始瞄准（返回 true 表示进入瞄准状态）
Cb.press = function (i, src) {
  const cb = G.cb, P = G.p;
  if (!cb || G.state !== 'play' || G.mount || P.dead) return false;
  const sk = cb.slots[i]; if (!sk) return false;
  if (!ready(sk)) {
    if (sk.id !== 'starfall' && sk.cd < 0.4) sk.buf = 0.45; else { A().sfx('back'); sk.deny = 0.3; }
    return false;
  }
  if (SF.SKILLS[sk.id].aim === 'self') { cast(i, { ang: P.aim }, 0); return false; }
  if (cb.hold) return false;
  cb.hold = { slot: i, t: 0, src: src || 'key' };
  return true;
};
Cb.release = function (i, cancel) {
  const cb = G.cb; if (!cb || !cb.hold || cb.hold.slot !== i) return;
  const h = cb.hold; cb.hold = null; G.preview = null;
  if (cancel || G.state !== 'play') return;
  cast(i, aimFor(cb.slots[i], h), h.t);
};
Cb.cancel = function () { if (G.cb && G.cb.hold) { G.cb.hold = null; G.preview = null; A().sfx('back'); } };
// 机器人/测试用：直接按当前瞄准释放
Cb.use = function (i, ang, tx, ty, charge) {
  const cb = G.cb; if (!cb || !ready(cb.slots[i]) || G.mount) return false;
  const a = aimFor(cb.slots[i], null);
  if (ang !== undefined) a.ang = ang; if (tx !== undefined) { a.tx = tx; a.ty = ty; }
  cast(i, a, charge === undefined ? 0 : charge); return true;
};
function cast(i, a, held) {
  const cb = G.cb, P = G.p, sk = cb.slots[i], d = SF.SKILLS[sk.id], id = sk.id, src = 'sk:' + id;
  const cdm = Math.max(0.5, 1 - 0.06 * (sk.lv - 1)) * (0.6 + 0.4 * G.stats.cd);
  const ang = a.ang, ca = Math.cos(ang), sa = Math.sin(ang), m = bm() * skMul(sk);
  cb.casts++; cb.faceT = 0.6; P.aim = ang;
  if (id === 'starfall') cb.energy = 0; else { sk.max = d.cd * cdm; sk.cd = sk.max; }
  if (id === 'lance') {
    const ch = Math.min(1, held / (sk.lv >= 3 ? 0.55 : 0.8)), full = ch >= 1, spd = 1150, len = d.len + 80 * ch;
    C().addProj({ x: P.x + ca * 10, y: P.y - 4 + sa * 10, vx: ca * spd, vy: sa * spd, r: 9 + 6 * ch, dmg: (34 + 44 * ch) * m, pierce: 99, life: len / spd, kb: 240 + 200 * ch, k: 'lance', len: 34 + 20 * ch, col: full ? '#fff2a0' : '#8fe8ff', src, brk: full ? 2 : 0.5 });
    G.fx.push({ k: 'line', x0: P.x, y0: P.y - 4, x1: P.x + ca * len, y1: P.y - 4 + sa * len, w: 10 + 12 * ch, life: 0.18, T: 0.18, col: full ? '#fff2a0' : '#8fe8ff' });
    P.recoil = 0.2; Cb.kick(ang + Math.PI, 5 + 6 * ch); C().shake(3 + 5 * ch); if (full) { Cb.stop(0.05); G.chroma = 0.6; }
    P.x -= ca * (4 + 8 * ch); P.y -= sa * (4 + 8 * ch);
    A().sfx(full ? 'ult' : 'shoot');
  } else if (id === 'lunge') {
    const T = 0.17, len = d.len * (1 + 0.06 * (sk.lv - 1));
    P.lungeT = T; P.lvx = ca * len / T; P.lvy = sa * len / T; P.inv = Math.max(P.inv, T + 0.14); P.lungeDmg = 36 * m; P.lungeSrc = src; P.lungeAng = ang;
    P.dashT = 0; A().sfx('dash'); Cb.kick(ang, 6);
    V().burst(P.x, P.y, '#9fe6ff', 10, 200, 0.35, 3, 'spark');
  } else if (id === 'well') {
    const r = d.r * (1 + 0.05 * (sk.lv - 1)), T = 2.2;
    cb.wells.push({ x: a.tx, y: a.ty, r, t: T, T, dmg: 7 * m, boom: 58 * m, tick: 0, src });
    G.fx.push({ k: 'well', x: a.tx, y: a.ty, r, life: T, T, col: '#b07aff' });
    A().sfx('warn');
  } else if (id === 'shatter') {
    const r = d.len * (1 + 0.05 * (sk.lv - 1));
    let n = 0;
    forCone(P.x, P.y, r, ang, d.half, (e, ux, uy) => {
      hurt(e, 32 * m, ux * 320, uy * 320, src, 3);
      if (!e.boss && !e.dead) e.stun = Math.max(e.stun, 1.2);
      n++;
    });
    SF.Map.hitProps(P.x + ca * r * 0.5, P.y + sa * r * 0.5, r * 0.7, 60 * m);
    const nb = clearBullets(P.x, P.y, r + 10, ang, d.half + 0.1);
    G.fx.push({ k: 'cone', x: P.x, y: P.y - 3, r, ang, half: d.half, life: 0.28, T: 0.28, col: '#ffd86a' });
    V().burst(P.x + ca * r * 0.6, P.y + sa * r * 0.6, '#ffd86a', 14, 260, 0.4, 3, 'shard');
    G.decals.push({ k: 'scorch', x: P.x + ca * r * 0.55, y: P.y + sa * r * 0.55, r: r * 0.4, life: 5, T: 5, rot: ang });
    Cb.kick(ang, 8); C().shake(n || nb ? 8 : 4); if (n) Cb.stop(0.07);
    P.swing = P.swingT = 0.2; A().sfx('slam');
  } else if (id === 'aegis') {
    P.guard = 0.6; P.guardHit = false; P.guardDmg = 46 * m; P.guardSlot = i; P.inv = Math.max(P.inv, 0.1);
    A().sfx('warn');
  } else if (id === 'starfall') {
    const r = d.r;
    cb.falls.push({ x: a.tx, y: a.ty, r, t: 0.55, dmg: 240 * bm() });
    G.fx.push({ k: 'meteor', x: a.tx, y: a.ty, t: 0.55, T: 0.55, r, dmg: 0, slot: 7, evo: true, rot: 0, src: 'ult' });
    G.run.ults++; A().sfx('ult'); G.flash = 0.25;
  }
}
function updateSkills(dt, cb) {
  const P = G.p;
  for (let i = 0; i < cb.slots.length; i++) {
    const s = cb.slots[i];
    if (s.cd > 0) s.cd -= dt;
    if (s.deny > 0) s.deny -= dt;
    if (s.buf > 0) { s.buf -= dt; if (ready(s) && !cb.hold) { s.buf = 0; if (SF.SKILLS[s.id].aim === 'self') cast(i, { ang: P.aim }, 0); else cast(i, aimFor(s, null), 0); } }
  }
  // 瞄准中：更新预览
  const h = cb.hold;
  if (h) {
    h.t += dt;
    const s = cb.slots[h.slot], d = SF.SKILLS[s.id], a = aimFor(s, h), inp = In();
    const pv = { bad: h.src === 'touch' && inp.drag.cancel };
    if (d.aim === 'line') { pv.k = 'line'; pv.ang = a.ang; pv.len = d.len + (s.id === 'lance' ? 80 * Math.min(1, h.t / 0.8) : 0); pv.w = d.w; if (s.id === 'lance') pv.charge = Math.min(1, h.t / (s.lv >= 3 ? 0.55 : 0.8)); }
    else if (d.aim === 'cone') { pv.k = 'cone'; pv.ang = a.ang; pv.len = d.len; pv.half = d.half; }
    else { pv.k = 'circle'; pv.x = a.tx; pv.y = a.ty; pv.r = d.r; pv.range = d.range; }
    G.preview = pv; P.aim = a.ang; cb.faceT = 0.3;
    if (s.id === 'lance' && pv.charge >= 1 && !h.full) { h.full = true; A().sfx('gem'); V().burst(P.x, P.y - 6, '#fff2a0', 8, 120, 0.3, 2, 'spark'); }
  }
  // 奇点
  for (const w of cb.wells) {
    w.t -= dt; w.tick -= dt;
    const tick = w.tick <= 0; if (tick) w.tick = 0.3;
    forCircle(w.x, w.y, w.r + 30, (e, ux, uy, d) => {
      if (!e.boss && !e.static) { const pull = 250 * Math.min(1, 0.35 + d / w.r); e.x -= ux * Math.min(d, pull * dt); e.y -= uy * Math.min(d, pull * dt); e.slow = 0.4; e.slowT = Math.max(e.slowT, 0.3); }
      if (tick) hurt(e, w.dmg, 0, 0, w.src);
    });
    if (w.t <= 0) {
      w.dead = true;
      forCircle(w.x, w.y, w.r + 14, (e, ux, uy) => { hurt(e, w.boom, ux * 300, uy * 300, w.src, 0.5); });
      clearBullets(w.x, w.y, w.r);
      V().explosion(w.x, w.y, w.r * 0.9, ['#b07aff', '#ffffff']);
      G.fx.push({ k: 'ring', x: w.x, y: w.y, r: 10, max: w.r * 1.4, life: 0.35, T: 0.35, col: '#d8b0ff' });
      C().shake(7); Cb.stop(0.05); A().sfx('explode');
    }
  }
  if (cb.wells.length) cb.wells = cb.wells.filter(w => !w.dead);
  // 星陨落地
  for (const f of cb.falls) {
    f.t -= dt;
    if (f.t <= 0) {
      f.dead = true; let n = 0;
      forCircle(f.x, f.y, f.r, (e, ux, uy) => {
        const weak = e.stun > 0 || e.look === 'open' || e.vuln > 0;
        hurt(e, f.dmg * (weak ? 1.6 : 1), ux * 420, uy * 420, 'ult', 2); n++;
        if (!e.boss && !e.dead) e.stun = Math.max(e.stun, 1);
      });
      SF.Map.hitProps(f.x, f.y, f.r, f.dmg);
      clearBullets(f.x, f.y, f.r + 40);
      G.decals.push({ k: 'scorch', x: f.x, y: f.y, r: f.r * 0.8, life: 8, T: 8, rot: 0 });
      G.fx.push({ k: 'ring', x: f.x, y: f.y, r: 10, max: f.r * 2, life: 0.5, T: 0.5, col: '#ffb0f0' });
      G.fx.push({ k: 'pillar', x: f.x, y: f.y, life: 0.4, T: 0.4 });
      V().burst(f.x, f.y, '#ffb0f0', 24, 360, 0.7, 4, 'shard');
      G.flash = 0.6; C().shake(14); Cb.stop(0.1); G.chroma = 1; Cb.kick(Math.atan2(f.y - G.p.y, f.x - G.p.x), -8);
    }
  }
  if (cb.falls.length) cb.falls = cb.falls.filter(f => !f.dead);
}

/* ======================= 闪避 / 格挡 / 受击钩子 ======================= */
// hurtPlayer 调用前询问：返回 true 表示伤害被闪避或格挡
Cb.intercept = function (dmg) {
  const P = G.p, cb = G.cb;
  if (!cb) return false;
  if (P.guard > 0) {
    if (!P.guardHit) {
      P.guardHit = true; P.guard = Math.min(P.guard, 0.25); P.inv = Math.max(P.inv, 0.6);
      forCircle(P.x, P.y, SF.SKILLS.aegis.r, (e, ux, uy) => { hurt(e, P.guardDmg, ux * 380, uy * 380, 'sk:aegis', 1.5); if (!e.boss && !e.dead) e.stun = Math.max(e.stun, 0.9); });
      clearBullets(P.x, P.y, 220);
      G.fx.push({ k: 'ring', x: P.x, y: P.y, r: 12, max: 150, life: 0.3, T: 0.3, col: '#ffe08a', follow: true });
      const s = cb.slots[P.guardSlot]; if (s) s.cd *= 0.5;
      Cb.energy(10); C().popText(P.x, P.y - 30, '格挡!', '#ffe08a', true);
      Cb.stop(0.08); C().shake(8); A().sfx('slam'); G.flash = 0.2;
    }
    return true;
  }
  if (P.dodgeI > 0) {
    if (!P.dodgeOk) {
      P.dodgeOk = true; cb.perfect++;
      G.slowT = 0.45; G.chroma = 0.8; G.sk.dashCd = Math.min(G.sk.dashCd, 0.35); cb.empower = 3.5; Cb.energy(12);
      P.inv = Math.max(P.inv, 0.5);
      C().popText(P.x, P.y - 30, '完美闪避!', '#9fe6ff', true);
      G.fx.push({ k: 'ring', x: P.x, y: P.y, r: 8, max: 70, life: 0.3, T: 0.3, col: '#9fe6ff', follow: true });
      A().sfx('gem');
    }
    return true;
  }
  return false;
};
Cb.onDodge = function () { const P = G.p, cb = G.cb; P.dodgeI = 0.3; P.dodgeOk = false; cb.dodges++; if (cb.hold && SF.SKILLS[cb.slots[cb.hold.slot].id].aim !== 'line') { /* 闪避不打断瞄准 */ } };
// 突进接管移动
Cb.movePlayer = function (dt) {
  const P = G.p;
  if (!(P.lungeT > 0)) return false;
  P.lungeT -= dt; P.x += P.lvx * dt; P.y += P.lvy * dt; P.moving = true;
  P.face = P.lvx >= 0 ? 1 : -1;
  P.ghostT = (P.ghostT || 0) - dt;
  if (P.ghostT <= 0) { P.ghostT = 0.028; G.fx.push({ k: 'ghost', x: P.x, y: P.y, face: P.face, t: P.t, life: 0.26, T: 0.26 }); }
  const c = C(); c.src = P.lungeSrc; c.brk = 1;
  const n = c.hitCircle(P.x, P.y, P.r + 22, 8, 0.5, P.lungeDmg, 260);
  c.src = null; c.brk = 0;
  if (n) { P.lungeHits = (P.lungeHits || 0) + n; }
  if (P.lungeT <= 0) {
    const a = P.lungeAng;
    G.fx.push({ k: 'slash', x: P.x, y: P.y - 3, r: 60, ang: a, half: 1.5, dir: 1, thick: 0.5, life: 0.2, T: 0.2, col: '#9fe6ff' });
    forCone(P.x, P.y, 60, a, 1.6, (e, ux, uy) => hurt(e, P.lungeDmg * 0.6, ux * 260, uy * 260, P.lungeSrc, 1));
    if (P.lungeHits) { Cb.stop(0.04); C().shake(4); } P.lungeHits = 0;
  }
  return true;
};

/* ======================= 击杀 / 命中回调 ======================= */
Cb.onKill = function (e) {
  const cb = G.cb; if (!cb) return;
  Cb.energy(e.boss ? 40 : e.elite ? 10 : e.static ? 3 : 1.3);
  const s = e.lastSrc;
  if (typeof s === 'string' && s.startsWith('sk:')) {
    const id = s.slice(3), sl = cb.slots.find(x => x.id === id);
    if (sl && sl.cd > 0) sl.cd = Math.max(0, sl.cd - (SF.SKILLS[id].refund || 0));
  }
};
// Core.hurt 内调用：处理护盾、打断、易伤；返回修正后的伤害
Cb.modify = function (e, dmg, src, brk) {
  if (e.vuln > 0) dmg *= 1.5;
  if (e.shield > 0) {
    const sd = dmg * (brk ? 1 + brk * 1.6 : 1);
    e.shield -= sd;
    if (e.shield <= 0) {
      e.shield = 0; e.stun = Math.max(e.stun, 1.6); e.vuln = 3; G.cb.breaks++;
      C().popText(e.x, e.y - e.r - 16, '破盾!', '#7fd8ff', true);
      V().burst(e.x, e.y, '#7fd8ff', 16, 260, 0.5, 3, 'shard'); A().sfx('explode'); Cb.stop(0.06); Cb.energy(6);
    }
    return dmg * 0.15;
  }
  if (e.cast > 0 && brk >= 1 && !e.boss) Cb.interrupt(e);
  return dmg;
};
Cb.interrupt = function (e) {
  if (!(e.cast > 0)) return false;
  e.cast = 0; e.stun = Math.max(e.stun, e.boss ? 2.2 : 2); e.vuln = Math.max(e.vuln || 0, 3); G.cb.interrupts++;
  C().popText(e.x, e.y - e.r - 16, '打断!', '#ff9a3a', true);
  V().burst(e.x, e.y - e.r, '#ffb04a', 14, 220, 0.5, 3, 'spark'); A().sfx('explode'); Cb.stop(0.07); Cb.energy(8);
  return true;
};

/* ======================= 精英词缀 ======================= */
Cb.onElite = function (e) {
  if (e.boss) return;
  const t = G.time, pool = t < 70 ? ['swift'] : ['shield', 'caster', 'swift', 'shield', 'caster'];
  const k = pool[(Math.random() * pool.length) | 0];
  e.mod = k; e.mark = 2;
  if (k === 'shield') { e.shieldMax = e.shield = e.maxHp * 0.5; e.hp = e.maxHp = e.maxHp * 0.7; }
  else if (k === 'caster') { e.castCd = 3; e.hp = e.maxHp = e.maxHp * 0.85; }
  else { e.spd *= 1.3; }
};
function updateElites(dt) {
  const P = G.p, arr = G.enemies;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead) continue;
    if (e.vuln > 0) e.vuln -= dt;
    if (e.mark > 0) e.mark -= dt;
    if (e.mod !== 'caster') continue;
    if (e.cast > 0) {
      if (e.stun > 0) { e.cast = 0; continue; }
      e.cast -= dt; e.still = true;
      if (e.cast <= 0) {
        e.still = false;
        for (let k = 0; k < 3; k++) Cb.tele({ k: 'circle', x: P.x + (k ? U.rand(-70, 70) : 0), y: P.y + (k ? U.rand(-70, 70) : 0), r: 46, t: 0.75 + k * 0.28, dmg: e.dmg * 1.2, on: o => { V().explosion(o.x, o.y, 40, ['#ff9a3a', '#ffe08a']); A().sfx('explode'); } });
        e.castCd = 5.5;
      }
    } else {
      e.still = false; e.castCd -= dt;
      const d = Math.hypot(P.x - e.x, P.y - e.y);
      if (e.castCd <= 0 && d < 420 && !(e.stun > 0)) { e.cast = e.castT = 2.1; A().sfx('warn'); }
    }
  }
}

/* ======================= 每帧更新 ======================= */
Cb.update = function (dt) {
  const cb = G.cb, P = G.p, inp = In();
  if (!cb) return;
  if (P.swing > 0) P.swing -= dt;
  if (P.recoil > 0) P.recoil -= dt;
  if (P.dodgeI > 0) P.dodgeI -= dt;
  if (P.hitFlash > 0) P.hitFlash -= dt;
  if (cb.comboT > 0) cb.comboT -= dt;
  if (cb.empower > 0) cb.empower -= dt;
  if (cb.faceT > 0) cb.faceT -= dt;
  if (G.chroma > 0) G.chroma = Math.max(0, G.chroma - dt * 3);
  if (P.guard > 0) {
    P.guard -= dt;
    if (P.guard <= 0 && !P.guardHit) { forCircle(P.x, P.y, 90, (e, ux, uy) => hurt(e, P.guardDmg * 0.3, ux * 300, uy * 300, 'sk:aegis')); G.fx.push({ k: 'ring', x: P.x, y: P.y, r: 10, max: 90, life: 0.25, T: 0.25, col: '#ffe08a', follow: true }); }
  }
  // 瞄准
  const b = SF.BASIC[cb.wp], ai = G.mount ? null : inp.aimInfo();
  let fire = false, tgt = null;
  if (ai) { P.aim = ai.ang; P.aimOn = true; fire = !!ai.fire; cb.faceT = 0.3; }
  else { P.aimOn = false; }
  if (!ai || (!fire && set().autoFire !== false)) {
    tgt = assistTarget(b.range + (cb.wp === 'sword' ? 16 : 30));
    if (tgt) { if (!ai) P.aim = Math.atan2(tgt.y - P.y, tgt.x - P.x); if (set().autoFire !== false) fire = true; }
    else if (!ai && P.moving && !cb.hold) P.aim = Math.atan2(P.vy, P.vx);
  }
  if (cb.faceT > 0 || P.aimOn) P.face = Math.cos(P.aim) >= 0 ? 1 : -1;
  // 普攻
  cb.atkT -= dt;
  if (fire && cb.atkT <= 0 && !G.mount && !(P.lungeT > 0) && !(P.dashT > 0) && !(cb.hold && cb.slots[cb.hold.slot].id === 'lance')) {
    cb.atkT = b.cd * Math.max(0.45, G.stats.cd) * (G.berserkT > 0 ? 0.7 : 1);
    basicAttack(P.aim, cb);
  }
  updateSkills(dt, cb);
  updateTele(dt);
  updateElites(dt);
  // Boss 落石等实体障碍：把玩家推出去
  for (const o of G.objs) {
    if (o.dead) continue;
    if (o.rise > 0) o.rise -= dt;
    if (o.flash > 0) o.flash -= dt;
    if (o.life !== undefined) { o.life -= dt; if (o.life <= 0) { o.dead = true; V().burst(o.x, o.y, '#9a968c', 10, 160, 0.5, 3, 'shard'); continue; } }
    if (o.solid) { const dx = P.x - o.x, dy = P.y - o.y, d = Math.hypot(dx, dy) || 0.01, rr = o.r + P.r; if (d < rr) { P.x += dx / d * (rr - d); P.y += dy / d * (rr - d); } }
  }
  if (G.objs.length && G.frame % 30 === 0) G.objs = G.objs.filter(o => !o.dead);
};
})(window.SF = window.SF || {});
