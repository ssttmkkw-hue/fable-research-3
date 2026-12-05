/* 场景渲染（WebGL 像素风管线）：地形、实体、光源、特效、预警、数字。 */
(function (SF) {
'use strict';
const U = SF.U, TAU = U.TAU, G = SF.G, GL = SF.GL, L = GL.L, Art = SF.Art, Spr = SF.Spr, Ter = SF.Terrain, Pix = SF.Pix;
const R = SF.Render = {};
let cv, now = 0, glyph = null, glyphGen = -1, ambStage = null;
const amb = [];

/* ---------------- 颜色工具 ---------------- */
const rgbC = {};
function rgb(hex) { let c = rgbC[hex]; if (!c) { const v = Pix.hex2rgb(hex && hex[0] === '#' && (hex.length === 7 || hex.length === 4) ? hex : '#ffffff'); c = rgbC[hex] = [v[0] / 255, v[1] / 255, v[2] / 255]; } return c; }
const pool = []; let pi = 0;
for (let i = 0; i < 16; i++) pool.push([0, 0, 0, 0]);
function c4(hex, a) { const c = rgb(hex), o = pool[pi = (pi + 1) & 15]; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = a === undefined ? 1 : a; return o; }
function f4(r, g, b, a) { const o = pool[pi = (pi + 1) & 15]; o[0] = r; o[1] = g; o[2] = b; o[3] = a; return o; }
R.rgb = rgb;
const SHADOW = [0.04, 0.03, 0.1, 0.34];
const ENEMY_BULLET = '#ff3a6a';

/* ---------------- 初始化 ---------------- */
R.init = function (canvas) {
  cv = canvas;
  if (!GL.init(cv)) { R.failed = true; return false; }
  R.applyQuality();
  R.resize();
  window.addEventListener('resize', R.resize);
  window.addEventListener('orientationchange', () => setTimeout(R.resize, 200));
  GL.onRestore = () => R.reset();
  return true;
};
R.applyQuality = function () {
  const s = SF.Save.data.set, q = s.gfx || 'high';
  GL.opt.bloom = q !== 'low'; GL.opt.scale = q === 'low' ? 1 : 0;
  R.lightBudget = q === 'low' ? 40 : q === 'mid' ? 110 : 220;
  R.fxScale = s.flash === false ? 0.35 : 1; R.shakeScale = s.shake === undefined ? 1 : s.shake;
};
R.resize = function () {
  cv.style.width = window.innerWidth + 'px'; cv.style.height = window.innerHeight + 'px';
  GL.resize();
};
R.onStart = function () { ambStage = null; perf.t = 0; perf.n = 0; perf.acc = 0; Ter.build(G.stage, SF.Map.get()); };
R.reset = function () { ambStage = null; if (G.stage && SF.Map.get()) Ter.build(G.stage, SF.Map.get()); R.resize(); };
// 性能采样：连续偏慢则自动降一档画质
const perf = { t: 0, n: 0, acc: 0, bad: 0, last: 0 };
R.perfSample = function (dt) {
  perf.t += dt; perf.n++;
  if (perf.t < 2) return;
  const avg = perf.t / perf.n; perf.last = avg; perf.t = 0; perf.n = 0;
  if (avg > 0.026) { if (++perf.bad >= 3) { perf.bad = 0; const s = SF.Save.data.set; if (s.gfxAuto !== false) { if ((s.gfx || 'high') === 'high') s.gfx = 'mid'; else if (s.gfx === 'mid') s.gfx = 'low'; R.applyQuality(); R.resize(); } } }
  else perf.bad = 0;
};
R.frameMs = () => perf.last * 1000;

/* ---------------- 小地图（2D 画布，沿用原版逻辑） ---------------- */
R.drawMini = function (c) {
  const mp = SF.Map.get();
  if (!mp || !G.p) return;
  const g = c.getContext('2d'), W2 = c.width, sc = W2 / (mp.maxX - mp.minX);
  const X = x => (x - mp.minX) * sc, Y = y => (y - mp.minY) * sc;
  if (!mp.mini) {
    const b = document.createElement('canvas'); b.width = W2; b.height = W2;
    const q = b.getContext('2d'), th = SF.THEMES[mp.kind] || SF.THEMES.meadow;
    q.fillStyle = Pix.shadeHex(th.base, -0.25); q.fillRect(0, 0, W2, W2);
    q.lineCap = 'round';
    for (const s of mp.liquids) {
      const col = { lava: '#ff6a1a', chasm: '#0c1830', bog: '#3a4a22', acid: '#6aff3a', void: '#0a0c24' }[s.k] || '#3a8ad0';
      if (s.t === 's') { q.strokeStyle = col; q.lineWidth = Math.max(2, s.r * 2 * sc); q.beginPath(); q.moveTo(X(s.x1), Y(s.y1)); q.lineTo(X(s.x2), Y(s.y2)); q.stroke(); }
    }
    q.fillStyle = 'rgba(20,16,24,.75)';
    for (const s of mp.solids) { if (s.t === 'c') { q.beginPath(); q.arc(X(s.x), Y(s.y), Math.max(1.2, s.r * sc), 0, TAU); q.fill(); } else q.fillRect(X(s.x), Y(s.y), Math.max(1.5, s.w * sc), Math.max(1.5, s.h * sc)); }
    const ZC = { tesla: '#9fd8ff', obelisk: '#4a8aff', curse: '#c060ff', boost: '#7affff', spikes: '#8a8a96', spring: '#5ae0ff', might: '#ff4a5a', haste: '#3affd0', shrine: '#ffd24a', swamp: '#6a7a3a', sand: '#d8b060', frost: '#e8f8ff', pool: '#ff8a3a', vent: '#ff4a1a', toxic: '#8aff3a', storm: '#ffe84a' };
    for (const z of mp.zones) { q.fillStyle = ZC[z.k] || '#fff'; q.globalAlpha = 0.85; q.beginPath(); q.arc(X(z.x), Y(z.y), Math.max(2.5, z.r * sc), 0, TAU); q.fill(); }
    q.globalAlpha = 1; q.fillStyle = '#c890ff';
    for (const p of mp.portals) { q.beginPath(); q.arc(X(p.x), Y(p.y), 3, 0, TAU); q.fill(); }
    mp.mini = b;
  }
  g.clearRect(0, 0, W2, W2); g.drawImage(mp.mini, 0, 0);
  const cam = SF.Map.camera();
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2;
  g.strokeRect(X(cam[0] - SF.view.hw), Y(cam[1] - SF.view.hh), SF.view.hw * 2 * sc, SF.view.hh * 2 * sc);
  g.fillStyle = '#ffd24a';
  for (const m of G.mapw || []) g.fillRect(X(m.x) - 3, Y(m.y) - 3, 6, 6);
  for (const o of G.objs || []) { if (o.dead || !o.mini) continue; g.fillStyle = o.mini; g.fillRect(X(o.x) - 3, Y(o.y) - 3, 6, 6); }
  for (const e of G.bigs) { if (e.dead) continue; g.fillStyle = e.boss ? '#ff2a3a' : '#ff8a5a'; g.beginPath(); g.arc(X(e.x), Y(e.y), e.boss ? 6 : 3.5, 0, TAU); g.fill(); }
  for (const e of G.enemies) if (e.elite && !e.dead && !e.big) { g.fillStyle = '#ffb04a'; g.beginPath(); g.arc(X(e.x), Y(e.y), 3.5, 0, TAU); g.fill(); }
  g.fillStyle = '#ffffff'; g.strokeStyle = '#1a1030'; g.lineWidth = 2;
  g.beginPath(); g.arc(X(G.p.x), Y(G.p.y), 4.5, 0, TAU); g.fill(); g.stroke();
};

/* ---------------- 小工具 ---------------- */
function glyphs() {
  if (glyph && glyphGen === GL.atlasGen) return glyph;
  const gimg = Art.glyphs(), uv = GL.addImage(gimg);
  glyph = { uv, keys: gimg.keys, W: gimg.W, H: gimg.H, fr: {} }; glyphGen = GL.atlasGen;
  return glyph;
}
// 像素数字：style 0 白 1 金(暴击) 2 红 3 绿 4 蓝；sc 整数放大
function text(layer, str, x, y, style, sc, alpha) {
  const g = glyphs(); sc = sc || 1;
  let w = 0; for (let i = 0; i < str.length; i++) w += (g.keys.indexOf(str[i]) >= 0 ? 4 : 2) * sc;
  let cx = Math.round(x - w / 2);
  for (let i = 0; i < str.length; i++) {
    const k = g.keys.indexOf(str[i]);
    if (k < 0) { cx += 2 * sc; continue; }
    const u0 = g.uv[0] + k * g.W, v0 = g.uv[1] + style * g.H;
    GL.push(layer, cx, Math.round(y), g.W * sc, g.H * sc, 0, 0, 0, 0, u0, v0, u0 + g.W, v0 + g.H, 1, 1, 1, alpha === undefined ? 1 : alpha, 0, 1, 1, 1, 0);
    cx += 4 * sc;
  }
}
R.text = text;
function bar(x, y, w, f, col, h) {
  h = h || 2;
  GL.rect(L.TOP, x - w / 2 - 1, y - 1, w + 2, h + 2, f4(0.06, 0.04, 0.1, 0.85));
  if (f > 0) GL.rect(L.TOP, x - w / 2, y, Math.max(1, Math.round(w * Math.min(1, f))), h, col);
}
// 法阵：双环 + 旋转刻点
function rune(layer, x, y, r, hex, rot, a, n) {
  GL.ring(layer, x, y, r, c4(hex, a), 0, 1, 0, 0);
  GL.ring(layer, x, y, r * 0.72, c4(hex, a * 0.6), 0, 1, 0, 0);
  n = n || 6;
  for (let i = 0; i < n; i++) { const an = rot + i / n * TAU; GL.rect(layer, x + Math.cos(an) * r * 0.86 - 1, y + Math.sin(an) * r * 0.86 - 1, 2, 2, c4(hex, a)); }
}
function shadowOf(fr, x, y, flip, k) {
  GL.sprite(L.DECAL, fr, x, y, { sil: SHADOW, sy: -(k || 0.42), skew: -0.55, flip });
}
function blob(x, y, rx, ry) { GL.push(L.DECAL, Math.round(x), Math.round(y), rx * 2, ry * 2, 0.5, 0.5, 0, 0, 0, 0, 0, 0, SHADOW[0], SHADOW[1], SHADOW[2], SHADOW[3], 0, 0, 1, 0, 1); }
function legacyObj(name, worldW, ox, oy, o) { // 旧版地图物件 → 像素化
  const b = SF.Sprites.MOBOX[name];
  return Spr.legacy('mo' + name + (worldW | 0), () => SF.Sprites.mobj(name), b[0] * 2.4 / worldW, ox, oy, o);
}
function legacyMw(name, sc) { const b = SF.Sprites.MWBOX[name]; sc = sc || 1; return Spr.legacy('mw' + name + sc, () => SF.Sprites.mapw(name), 2.4 / sc, b[2] * sc, b[3] * sc); }
const FLYS = { bat: 1, ghost: 1, edrone: 1, engine: 1, lich: 1, wyvern: 1, demon: 1 };
// 敌人当前帧
function enemyFrame(e) {
  const d = e.def;
  if (e.art) { const b = Art.get(e.art); return Spr.art(b, ((e.t * (b.fps || 1)) | 0) % b.nf); }
  if (Art.SHAPES[d.shape]) {
    let b;
    if (e.elite && !e.boss) { const k = 'E' + d.id; b = Art.enemy(R._ed[k] || (R._ed[k] = Object.assign({}, d, { id: d.id + '_E', r: Math.round(d.r * 1.3) }))); }
    else b = Art.enemy(d, e.look || '');
    if (e.art) b = Art.get(e.art) || b;
    const moving = !(e.stun > 0) && !(G.freezeT > 0) && !e.still;
    return Spr.art(b, moving ? ((e.t * b.fps) | 0) % b.nf : 0);
  }
  const spr = e.spr || (e.spr = SF.Sprites.enemy(d)), fi = ((e.t * spr.fps) | 0) % spr.nf;
  const fr = Spr.legacy('e' + d.id + fi, () => SF.Sprites.frame(spr, fi, 'n'), SF.Sprites.frame(spr, fi, 'n').width / spr.size, undefined, undefined, { levels: 7 });
  return fr;
}
R._ed = {};

/* ---------------- 氛围粒子 ---------------- */
function ambient(dt, cx, cy, hw, hh) {
  const kind = SF.Map.get().kind;
  if (ambStage !== kind) { ambStage = kind; amb.length = 0; for (let i = 0; i < 26; i++) amb.push({ x: cx + U.rand(-hw, hw), y: cy + U.rand(-hh, hh), ph: Math.random() * 6, s: U.rand(0.5, 1) }); }
  const th = Ter.theme, col = th.dust;
  for (const a of amb) {
    a.ph += dt;
    if (kind === 'frost') { a.y += 26 * a.s * dt; a.x += Math.sin(a.ph) * 8 * dt; }
    else if (kind === 'desert') { a.x += 50 * a.s * dt; a.y += 6 * dt; }
    else if (kind === 'lava') { a.y -= 22 * a.s * dt; a.x += Math.sin(a.ph * 2) * 8 * dt; }
    else { a.x += Math.sin(a.ph * 0.7) * 9 * dt; a.y += Math.cos(a.ph * 0.5) * 7 * dt; }
    if (a.x < cx - hw - 10) a.x += hw * 2 + 20; if (a.x > cx + hw + 10) a.x -= hw * 2 + 20;
    if (a.y < cy - hh - 10) a.y += hh * 2 + 20; if (a.y > cy + hh + 10) a.y -= hh * 2 + 20;
    const tw = 0.5 + 0.5 * Math.sin(a.ph * 2.3);
    if (kind === 'meadow' || kind === 'swamp' || kind === 'lava' || kind === 'city') { GL.rect(L.ADD, a.x, a.y, 1, 1, c4(col, 0.25 + 0.6 * tw)); if (tw > 0.75) GL.glow(L.ADD, a.x, a.y, 5, c4(col, 0.18), 0); }
    else GL.rect(L.FX, a.x, a.y, a.s > 0.8 ? 2 : 1, 1, c4(col, 0.5));
  }
}

/* ======================= 主绘制 ======================= */
let lastT = 0;
R.draw = function () {
  if (!GL.ok || GL.lost) return;
  const P = G.p, mp = SF.Map.get();
  if (!mp) return;
  const tNow = performance.now(), rdt = Math.min(0.05, (tNow - lastT) / 1000 || 0.016); lastT = tNow;
  now = G.time;
  const cam = SF.Map.camera(), hw = SF.view.hw, hh = SF.view.hh;
  // 镜头：朝瞄准方向略微前探 + 冲击偏移
  const look = G.camLook || (G.camLook = [0, 0]);
  const lx = (P.aimOn ? Math.cos(P.aim) : 0) * 18, ly = (P.aimOn ? Math.sin(P.aim) : 0) * 12;
  look[0] += (lx - look[0]) * Math.min(1, rdt * 3); look[1] += (ly - look[1]) * Math.min(1, rdt * 3);
  const kick = G.kick || (G.kick = [0, 0]); kick[0] *= Math.max(0, 1 - rdt * 14); kick[1] *= Math.max(0, 1 - rdt * 14);
  const cx = cam[0] + look[0] + kick[0], cy = cam[1] + look[1] + kick[1]; R.cam = [cx, cy];
  GL.begin(cx, cy);
  const env = GL.env; env.time = now;
  const vis = GL.visible;
  let lightN = 0; const LB = R.lightBudget;
  const light = (x, y, r, hex, i, z) => { if (lightN++ < LB) GL.light(x, y, r, rgb(hex), i, z); };

  /* ---- 桥 ---- */
  for (const b of mp.bridges) { if (!vis(b.x, b.y, b.len)) continue; GL.sprite(L.DECAL, Ter.bridge(b), b.x, b.y, { rot: b.ang || 0.0001 }); }

  /* ---- 特殊区域 ---- */
  for (const z of mp.zones) {
    if (!vis(z.x, z.y, z.r + 60)) continue;
    const pulse = 0.5 + 0.5 * Math.sin(now * 3 + z.x);
    if (z.k === 'spring') {
      GL.sprite(L.DECAL, legacyObj('spring', z.r * 2.3), z.x, z.y);
      GL.ring(L.GLOW, z.x, z.y, z.r, c4('#7fe8ff', 0.5 + 0.3 * pulse), 0, 1, 0.12, 1);
      light(z.x, z.y, z.r * 1.8, '#7fe8ff', 0.5 + 0.2 * pulse, 30);
      if (((now * 2 + z.x) % 1) < 0.05 && SF.VFX.room(0.6)) SF.VFX.p('star', z.x + U.rand(-z.r, z.r) * 0.6, z.y + U.rand(-z.r, z.r) * 0.5, 0, -30, 0.6, 5, '#bff8ff');
    } else if (z.k === 'might' || z.k === 'haste') {
      const col = z.k === 'might' ? '#ff4a5a' : '#3affd0';
      GL.ring(L.GLOW, z.x, z.y, z.r, c4(col, 0.18 + 0.1 * pulse), 0, 0, 1, 1);
      rune(L.GLOW, z.x, z.y, z.r, col, now * (z.k === 'might' ? 0.6 : -1.2), 0.8, 8);
      light(z.x, z.y, z.r * 2, col, 0.55 + 0.25 * pulse, 26);
      GL.sprite(L.SPRITE, Spr.named('gem' + (z.k === 'might' ? 2 : 1), 0), z.x, z.y - 6 + Math.sin(now * 3) * 3, { sortY: z.y });
    } else if (z.k === 'shrine') {
      const ready = z.cd <= 0;
      rune(L.GLOW, z.x, z.y + 4, z.r * 1.15, '#ffd86a', now * 0.4, ready ? 0.8 : 0.25, 10);
      const b2 = SF.Sprites.MOBOX.altar; GL.sprite(L.SPRITE, legacyObj('altar', b2[0], b2[2], b2[3] - 10), z.x, z.y, { sortY: z.y + 8 });
      if (ready) { GL.sprite(L.SPRITE, Spr.named('gem2', 0), z.x, z.y - 34 + Math.sin(now * 2) * 3, { sortY: z.y + 9 }); light(z.x, z.y - 20, 70, '#ffd24a', 0.8, 30); }
      if (z.p > 0) GL.sector(L.GLOW, z.x, z.y, z.r + 8, -Math.PI / 2 + Math.PI * Math.min(1, z.p / 3), Math.PI * Math.min(1, z.p / 3), c4('#ffd86a', 0.9), 3, 0, 0);
    } else if (z.k === 'swamp' || z.k === 'sand' || z.k === 'frost' || z.k === 'pool' || z.k === 'toxic') {
      const col = { swamp: '#4a5a24', sand: '#c49a52', frost: '#d8f2ff', pool: '#ff5a1a', toxic: '#5ad82a' }[z.k], hot = z.k === 'pool' || z.k === 'toxic';
      GL.ring(hot ? L.GLOW : L.DECAL, z.x, z.y, z.r, c4(col, hot ? 0.75 : 0.62), 0, 2, 0.8, 0);
      GL.ring(hot ? L.GLOW : L.DECAL, z.x + 3, z.y - 2, z.r * 0.7, c4(Pix.shadeHex(col, hot ? 0.3 : -0.15), 0.5), 0, 0, 1, 1);
      for (let i = 0; i < 4; i++) { const ph = (now * 0.8 + i * 0.37) % 1, an = i * 2.4 + z.x, rr = z.r * 0.6 * ((i * 0.31 + 0.2) % 1); GL.ring(hot ? L.GLOW : L.DECAL, z.x + Math.cos(an) * rr, z.y + Math.sin(an) * rr * 0.8, 1.5 + ph * 4, c4(z.k === 'frost' ? '#ffffff' : Pix.shadeHex(col, 0.45), (1 - ph) * 0.8), 0, 1, 0, 0); }
      if (hot) light(z.x, z.y, z.r * 1.7, z.k === 'pool' ? '#ff7a2a' : '#7aff3a', 0.6 + 0.2 * pulse, 20);
    } else if (z.k === 'storm') {
      GL.ring(L.DECAL, z.x, z.y, z.r, f4(0.1, 0.16, 0.32, 0.35), 0, 0, 1, 1);
      rune(L.GLOW, z.x, z.y, z.r + 14, z.warn ? '#ffe84a' : '#8ab8ff', now * 0.8, z.warn ? 0.5 + 0.45 * Math.abs(Math.sin(now * 14)) : 0.35, 10);
      if (z.warn) light(z.x, z.y, z.r * 2, '#ffe84a', 0.6, 30);
    } else if (z.k === 'vent') {
      GL.sprite(L.DECAL, legacyObj('crater', z.r * 2), z.x, z.y);
      light(z.x, z.y, z.r * (1.6 + (z.warn ? 1 : 0)), '#ff6a1a', z.warn ? 1 : 0.5, 18);
      if (z.warn) rune(L.GLOW, z.x, z.y, z.r + 14, '#ff3a2a', now * 2, 0.5 + 0.45 * Math.abs(Math.sin(now * 14)), 10);
      if (Math.random() < 0.08 && SF.VFX.room(0.6)) SF.VFX.p('ember', z.x + U.rand(-12, 12), z.y, U.rand(-20, 20), U.rand(-90, -50), 0.9, 2, '#ffb44a', { drag: 0.5 });
    } else if (z.k === 'boost') {
      GL.push(L.DECAL, z.x, z.y, 68, 44, 0.5, 0.5, z.ang, 0, 0, 0, 0, 0, 0.08, 0.12, 0.2, 0.8, 0, 0, 1, 0, 5);
      for (let i = 0; i < 3; i++) { const o = ((now * 1.6 + i / 3) % 1) * 44 - 22; GL.push(L.GLOW, z.x + Math.cos(z.ang) * o, z.y + Math.sin(z.ang) * o, 4, 24, 0.5, 0.5, z.ang, 0, 0, 0, 0, 0, 0.5, 1, 1, (1 - Math.abs(o) / 30) * 0.9, 0, 0, 1, 0, 5); }
    } else if (z.k === 'spikes') {
      GL.rect(L.DECAL, z.x - 40, z.y - 34, 80, 68, f4(0.26, 0.26, 0.3, 0.9));
      if (z.warn && ((now * 10) | 0) % 2) GL.rect(L.GLOW, z.x - 40, z.y - 34, 80, 68, f4(1, 0.16, 0.16, 0.35));
      const hgt = z.up ? 11 : z.warn ? 4 : 1;
      for (let yy = -24; yy <= 24; yy += 16) for (let xx = -30; xx <= 30; xx += 15) { if (z.up) GL.rect(L.SPRITE, z.x + xx - 1, z.y + yy + 3 - hgt, 3, hgt, f4(0.9, 0.93, 0.97, 1)); else GL.rect(L.DECAL, z.x + xx - 1, z.y + yy + 2 - hgt, 3, hgt + 1, f4(0.12, 0.12, 0.16, 1)); }
    } else if (z.k === 'tesla' || z.k === 'obelisk' || z.k === 'curse') {
      const nm = z.k === 'curse' ? 'cursealtar' : z.k, b2 = SF.Sprites.MOBOX[nm], ready = !(z.cd > 0), col = z.k === 'tesla' ? '#9fd8ff' : z.k === 'obelisk' ? '#7fd8ff' : '#c060ff';
      rune(L.GLOW, z.x, z.y + 4, z.r * 1.05, col, now * 0.5, ready ? 0.75 : 0.22, 8);
      GL.sprite(L.SPRITE, legacyObj(nm, b2[0], b2[2], b2[3] - 14), z.x, z.y, { sortY: z.y + 12, tint: ready ? null : [0.6, 0.6, 0.7, 1] });
      if (z.on > 0 || (ready && z.k !== 'tesla')) light(z.x, z.y - 30, 80, col, z.on > 0 ? 1.1 : 0.6, 30);
      if (z.p > 0) { const f = Math.min(1, z.p / (z.k === 'tesla' ? 1.2 : z.k === 'obelisk' ? 2 : 1.5)); GL.sector(L.GLOW, z.x, z.y, z.r + 6, -Math.PI / 2 + Math.PI * f, Math.PI * f, c4(col, 0.9), 3, 0, 0); }
    }
  }
  if (G.hold) { const hz = G.hold; GL.ring(L.GLOW, hz.x, hz.y, hz.r, c4('#5aff8a', 0.25), 0, 0, 1, 1); rune(L.GLOW, hz.x, hz.y, hz.r, '#5aff8a', now * 0.8, 0.9, 10); }
  for (const pt of mp.portals) {
    if (!vis(pt.x, pt.y, 70)) continue;
    GL.ring(L.GLOW, pt.x, pt.y, pt.r, c4('#2a104a', 0.85), 0, 2, 1, 0);
    for (let i = 0; i < 3; i++) GL.ring(L.GLOW, pt.x, pt.y, pt.r * (0.35 + i * 0.25) * (0.9 + 0.1 * Math.sin(now * (2 + i))), c4('#d0a0ff', 0.7), 0, 1, 0, 0);
    rune(L.GLOW, pt.x, pt.y, pt.r * 1.15, '#a86aff', now * 1.5, 0.8, 6);
    light(pt.x, pt.y, pt.r * 3, '#a86aff', 0.8, 26);
  }
  for (const pd of mp.pads) {
    if (!vis(pd.x, pd.y, 50) || (G.mapw || []).some(m => Math.hypot(m.x - pd.x, m.y - pd.y) < 40)) continue;
    GL.ring(L.DECAL, pd.x, pd.y + 4, 26, f4(0.2, 0.2, 0.26, 0.7), 0, 2, 0.8, 0); rune(L.DECAL, pd.x, pd.y + 4, 22, '#8a8a9a', 0, 0.6, 4);
  }

  /* ---- 地面贴花 ---- */
  for (const d of G.decals) {
    if (!vis(d.x, d.y, d.r)) continue;
    const a = Math.min(1, d.life / 1.2);
    if (d.k === 'scorch') { for (let i = 0; i < 5; i++) { const an = d.rot + i * 2.4, rr = d.r * (i ? 0.34 : 0); GL.ring(L.DECAL, d.x + Math.cos(an) * rr, d.y + Math.sin(an) * rr * 0.7, d.r * (i ? 0.3 + 0.08 * (i % 3) : 0.5), f4(0.06, 0.04, 0.05, (i ? 0.2 : 0.3) * a), 0, 0, 1, 1); } }
    else if (d.k === 'frost') { GL.ring(L.DECAL, d.x, d.y, d.r, f4(0.8, 0.94, 1, 0.5 * a), 0, 1, 0.6, 1); }
    else { const c = rgb(d.col); GL.ring(L.DECAL, d.x, d.y, d.r * 0.8, f4(c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, 0.5 * a), 0, 0, 1, 0.8); GL.ring(L.DECAL, d.x + d.r * 0.5 * Math.cos(d.rot), d.y + d.r * 0.4 * Math.sin(d.rot), d.r * 0.35, f4(c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, 0.5 * a), 0, 0, 1, 0); }
  }

  /* ---- 障碍物 ---- */
  let occl = false;
  const sol = SF.Map.near(cx - hw - 160, cy - hh - 100, cx + hw + 160, cy + hh + 220);
  for (let i = 0; i < sol.length; i++) {
    const s = sol[i];
    if (s.liquid || s.dead) continue;
    if (s.prop) {
      const fr = Spr.named(s.k, s.k === 'barrel' ? ((now * 2) | 0) % 2 : 0);
      GL.sprite(L.SPRITE, fr, s.x, s.y + 8, { flash: s.flash > 0 ? 0.5 : 0 }); blob(s.x + 3, s.y + 9, 12, 5);
      if (s.hp < s.max) bar(s.x, s.y - 22, 20, s.hp / s.max, c4('#ffd24a', 1));
    } else if (s.t === 'c') {
      const fr = Ter.solid(s), fy = s.y + s.r * 0.45;
      const hide = fr.h > 44 && fy > P.y + 2 && Math.abs(s.x - P.x) < fr.w * 0.42 && fy - fr.h < P.y - 4;
      s.fade = Math.max(0.36, Math.min(1, (s.fade === undefined ? 1 : s.fade) + (hide ? -0.12 : 0.12)));
      GL.sprite(L.SPRITE, fr, s.x, fy, s.fade < 1 ? { a: s.fade } : undefined);
      if (s.k === 'tree' || fr.h > 50) shadowOf(fr, s.x, fy - 1, false, 0.5); else blob(s.x + s.r * 0.2, fy, s.r * 1.1, s.r * 0.4);
      if (s.k === 'crystal') light(s.x, s.y - s.r, 60, '#7fd8ff', 0.6, 24);
      else if (s.k === 'lamp') light(s.x, s.y - 20, 120, '#ffd98a', 0.9, 40);
      if (!occl && fy > P.y + 4 && Math.abs(s.x - P.x) < fr.w * 0.4 && fy - fr.h < P.y - 6) occl = true;
    } else if (s.t === 'r') {
      const fr = Ter.wall(s), Hh = (Ter.WALL[s.k] || Ter.WALL.ruin)[1];
      GL.sprite(L.SPRITE, fr, s.x, s.y, { sortY: s.y + s.h });
      GL.push(L.DECAL, s.x + 4, s.y + s.h, s.w, 9, 0, 0, 0, 0.5, 0, 0, 0, 0, SHADOW[0], SHADOW[1], SHADOW[2], SHADOW[3], 0, 0, 1, 0, 5);
      if (!occl && s.y + s.h > P.y + 4 && P.x > s.x - 4 && P.x < s.x + s.w + 4 && P.y > s.y - Hh - 14) occl = true;
    }
  }

  /* ---- 地雷 / 漩涡 / 毒池 ---- */
  for (const t of G.traps || []) {
    if (!vis(t.x, t.y, 30)) continue;
    GL.ring(L.SPRITE, t.x, t.y, 6, f4(0.2, 0.2, 0.26, 1), 0, 1, 1, 0); GL.ring(L.SPRITE, t.x, t.y - 1, 3, t.arm <= 0 && ((now * 3 + t.t) % 1) < 0.5 ? f4(1, 0.25, 0.25, 1) : f4(0.45, 0.1, 0.1, 1), 0, 0, 1, 0);
    if (t.arm <= 0 && ((now * 3 + t.t) % 1) < 0.5) light(t.x, t.y, 26, '#ff3a3a', 0.8, 10);
  }
  for (const v of G.vortex || []) {
    if (!vis(v.x, v.y, v.r * 1.6)) continue;
    const a = Math.min(1, v.t / 0.4, (v.T - v.t) / 0.25 + 0.2), col = v.evo ? '#ff7ad8' : '#b07aff';
    GL.ring(L.DECAL, v.x, v.y, v.r, f4(0.06, 0, 0.12, 0.3 * a), 0, 0, 1, 1);
    for (let i = 0; i < 4; i++) GL.sector(L.GLOW, v.x, v.y, v.r * (0.3 + i * 0.22), -now * (5 - i * 0.7) + i * 1.7, 1.5, c4(col, 0.75 * a), 2, 0, 0);
    light(v.x, v.y, v.r * 1.8, col, 0.8 * a, 20);
  }
  for (const z of G.zones) {
    if (!vis(z.x, z.y, z.r)) continue;
    const col = z.evo ? '#9a5aff' : '#5ac83a', lit = z.evo ? '#e0b0ff' : '#c8ff8a';
    const grow = Math.min(1, (z.T - z.t) / 0.18), a = Math.min(1, z.t / 0.45), r = z.r * (0.4 + 0.6 * grow);
    GL.ring(L.DECAL, z.x, z.y, r, c4(col, 0.4 * a), 0, 1, 0.5, 1);
    for (let i = 0; i < 5; i++) { const ph = (now * 0.9 + i * 0.37 + z.ph) % 1, ang = z.ph * 7 + i * 2.3, rr = z.r * 0.65 * ((i * 0.29 + 0.2) % 1); GL.ring(L.GLOW, z.x + Math.cos(ang) * rr, z.y + Math.sin(ang) * rr, 1.5 + ph * 4, c4(lit, a * (1 - ph)), 0, 1, 0, 0); }
    light(z.x, z.y, z.r * 1.5, col, 0.45 * a, 16);
  }

  /* ---- 预警 ---- */
  const WARN = '#ff3a4a';
  for (const f of G.fx) {
    if (f.k === 'meteor') {
      const a = 1 - f.t / f.T, col = f.src === 'ult' || f.evo ? '#ff6ad8' : f.hostile ? WARN : '#ff9a3a';
      GL.ring(L.GLOW, f.x, f.y, f.r, c4(col, 0.85), 0, 1, 0.16, 1);
      GL.ring(L.GLOW, f.x, f.y, f.r * a, c4(col, 0.4), 0, 0, 1, 0.7);
    } else if (f.k === 'slam') {
      const a = 1 - f.t / f.T;
      GL.ring(L.GLOW, f.x, f.y, f.r, c4(WARN, 0.55 + 0.4 * Math.abs(Math.sin(now * 12))), 0, 2, 0.2, 1);
      GL.ring(L.GLOW, f.x, f.y, f.r * (0.15 + 0.85 * a), c4(WARN, 0.5), 0, 0, 1, 0.6);
    }
  }
  for (const t of G.tele || []) {
    const a = 1 - t.t / t.T, col = t.col || WARN, bl = 0.6 + 0.35 * Math.abs(Math.sin(now * 12));
    if (t.k === 'circle') { GL.ring(L.GLOW, t.x, t.y, t.r, c4(col, bl), 0, 2, 0.18, 1); GL.ring(L.GLOW, t.x, t.y, t.r * (0.1 + 0.9 * a), c4(col, 0.45), 0, 0, 1, 0.6); }
    else if (t.k === 'line') GL.capsule(L.GLOW, t.x, t.y, t.x2, t.y2, t.w, c4(col, bl), 0, 0.2, Math.max(0.02, a));
    else if (t.k === 'cone') GL.sector(L.GLOW, t.x, t.y, t.r, t.ang, t.half, c4(col, bl), 2, 0.15, Math.max(0.02, a));
  }
  for (const e of G.enemies) {
    if (e.dead || !(e.bst === 'tele' || (e.ai === 'charger' && e.st === 1))) continue;
    const ang = e.lockAng !== undefined ? e.lockAng : Math.atan2(P.y - e.y, P.x - e.x), wdt = Math.max(16, e.r * 1.7), Ln = e.chargeLen || 300, T = e.ai === 'charger' ? 0.6 : 0.75;
    GL.capsule(L.GLOW, e.x, e.y, e.x + Math.cos(ang) * Ln, e.y + Math.sin(ang) * Ln, wdt, c4(WARN, 0.75), 0, 0.3, Math.max(0.03, 1 - e.bt / T));
  }

  /* ---- 拾取物 ---- */
  for (const g of G.gems) {
    if (!vis(g.x, g.y, 12)) continue;
    const b = Art.get('gem' + g.tier);
    GL.sprite(L.SPRITE, Spr.art(b, ((now * 3 + g.t) | 0) % 2), g.x, g.y + 4 + (g.mag ? 0 : Math.sin(now * 3 + g.t) * 1.2));
    if (g.tier > 0 && lightN < LB * 0.5) light(g.x, g.y, 22, g.tier === 2 ? '#ff5a7a' : '#5ae08a', 0.5, 12);
  }
  for (const p of G.picks) {
    if (!vis(p.x, p.y, 30)) continue;
    if (p.life < 5 && p.k !== 'chest' && ((now * 8) | 0) % 2) continue;
    const b = Art.get('pk:' + p.k); if (!b) continue;
    const bob = p.k === 'chest' ? 0 : Math.sin(now * 4 + p.x) * 1.5;
    GL.sprite(L.SPRITE, Spr.anim(b, now + p.x), p.x, p.y + 6 + bob, { sortY: p.y + 6 }); blob(p.x + 1, p.y + 7, b.w * 0.36, 2.5);
    if (p.k === 'chest') { light(p.x, p.y - 4, 60, '#ffd24a', 0.7 + 0.2 * Math.sin(now * 4), 22); rune(L.GLOW, p.x, p.y + 4, 18, '#ffd86a', now, 0.7, 6); }
    else if (p.k !== 'coin') light(p.x, p.y, 34, p.k === 'heart' ? '#ff4a6a' : '#ffd24a', 0.55, 14);
  }

  /* ---- 场景机关 / Boss 物件 ---- */
  for (const o of G.objs || []) {
    if (o.dead || !vis(o.x, o.y, 80)) continue;
    const b = Art.get(o.art); if (!b) continue;
    const fr = Spr.anim(b, now + o.x * 0.01), rise = o.rise > 0 ? o.rise / o.riseT : 0;
    GL.sprite(L.SPRITE, fr, o.x, o.y + 4 + rise * 10, { flash: o.flash > 0 ? Math.min(1, o.flash * 8) : 0, sy: 1 - rise * 0.85, tint: o.tint });
    blob(o.x + 2, o.y + 5, o.r * 0.9, o.r * 0.32);
    if (o.light) light(o.x, o.y - (o.lh || 20), o.light[1], o.light[0], o.light[2] * (0.85 + 0.15 * Math.sin(now * 9 + o.x)), 30);
    if (o.maxHp && o.hp < o.maxHp) bar(o.x, o.y - b.h + 2, 22, o.hp / o.maxHp, c4('#ffd24a', 1));
    if (o.mark) { GL.ring(L.GLOW, o.x, o.y + 4, o.r + 6, c4(o.mark, 0.5 + 0.3 * Math.sin(now * 6)), 0, 1, 0, 0); }
  }
  for (const k of G.links || []) { // 电弧连线
    drawBolt(k.x0, k.y0, k.x1, k.y1, k.col || '#7ae8ff', (now * 14 | 0) + (k.seed || 0), k.w || 2, 0.9);
    light((k.x0 + k.x1) / 2, (k.y0 + k.y1) / 2, 70, k.col || '#7ae8ff', 0.5, 26);
  }

  /* ---- 地图武器 ---- */
  for (const mw of G.mapw || []) {
    if (!vis(mw.x, mw.y, 70)) continue;
    const rc = (mw.recoil || 0) * 6;
    if (G.near === mw) GL.ring(L.GLOW, mw.x, mw.y + 4, 40, c4('#ffd86a', 0.55 + 0.35 * Math.sin(now * 6)), 0, 2, 0, 0);
    else if (!mw.mounted) rune(L.GLOW, mw.x, mw.y + 6, 34, '#ffd86a', now * 0.5, 0.6, 6);
    if (mw.kind === 'cannon') { GL.sprite(L.SPRITE, legacyMw('cannonBase'), mw.x, mw.y, { sortY: mw.y + 10 }); GL.sprite(L.SPRITE, legacyMw('cannonBarrel'), mw.x - Math.cos(mw.aim) * rc, mw.y - 6 - Math.sin(mw.aim) * rc, { rot: mw.aim || 0.0001, sortY: mw.y + 11 }); }
    else if (mw.kind === 'flamer') { GL.sprite(L.SPRITE, legacyMw('flamerBase'), mw.x, mw.y, { sortY: mw.y + 10 }); GL.sprite(L.SPRITE, legacyMw('flamerNozzle'), mw.x, mw.y - 6, { rot: mw.aim || 0.0001, sortY: mw.y + 11 }); if (mw.firing) for (let i = 1; i <= 3; i++) light(mw.x + Math.cos(mw.aim) * (26 + i * 50), mw.y - 8 + Math.sin(mw.aim) * (26 + i * 50), 60 + i * 14, '#ff8a2a', 0.9, 20); }
    else if (mw.kind === 'tank') { GL.sprite(L.SPRITE, legacyMw('tankBody'), mw.x, mw.y, { rot: mw.ang || 0.0001, sortY: mw.y + 10, flash: mw.flash > 0 ? 0.7 : 0 }); GL.sprite(L.SPRITE, legacyMw('tankTurret'), mw.x - Math.cos(mw.tAng) * rc, mw.y - 4 - Math.sin(mw.tAng) * rc, { rot: mw.tAng || 0.0001, sortY: mw.y + 11 }); }
    blob(mw.x + 3, mw.y + 12, 26, 9);
    if (mw.energy < mw.max || mw.mounted) { bar(mw.x, mw.y - 36, 30, mw.energy / mw.max, c4('#5ad0ff', 1)); if (mw.maxHp) bar(mw.x, mw.y - 31, 30, mw.hp / mw.maxHp, c4('#ff7a5a', 1)); }
  }
  for (const t of G.turrets || []) {
    if (!vis(t.x, t.y, 50)) continue;
    GL.sprite(L.SPRITE, legacyMw('cannonBase', 0.72), t.x, t.y, { sortY: t.y + 8 }); GL.sprite(L.SPRITE, legacyMw('cannonBarrel', 0.72), t.x - Math.cos(t.aim) * (t.recoil || 0) * 4, t.y - 5 - Math.sin(t.aim) * (t.recoil || 0) * 4, { rot: t.aim || 0.0001, sortY: t.y + 9 });
    bar(t.x, t.y + 16, 22, t.t / t.T, c4('#5ad0ff', 1));
  }

  /* ---- 敌人 ---- */
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (e.dead || !vis(e.x, e.y, e.r * 2.6 + 30)) continue;
    const fr = enemyFrame(e), art = !!Art.SHAPES[e.def.shape] || !!e.art, fly = FLYS[e.def.shape];
    const fy = art ? e.y + e.r * 0.85 : e.y, flip = e.face < 0;
    let tint = null, sq = 1;
    if (e.slowT > 0) tint = [0.62, 0.82, 1.25, 1];
    if (e.burn > 0) tint = [1.3, 0.75, 0.5, 1];
    if (e.vuln > 0) tint = [1.25, 0.8, 1.3, 1];
    if (e.ai === 'charger' && e.st === 1) sq = 1 + 0.12 * Math.sin(now * 40);
    if (e.windup > 0) sq = 1 + 0.1 * Math.sin(now * 36);
    const fl = e.flash > 0 ? Math.min(1, e.flash / 0.09) * (e.boss ? 0.3 : e.static ? 0.5 : 0.8) : 0, hop = e.hop || 0;
    GL.sprite(L.SPRITE, fr, e.x, fy - hop, { flip, tint, flash: fl, flashCol: e.flashCol, sx: (art ? 1 : (e.sc || 1)) * sq, sy: (art ? 1 : (e.sc || 1)) / sq, sortY: (art ? fy : e.y + e.r) });
    if (fly || !art) blob(e.x, e.y + e.r * (art ? 0.9 : 0.8), e.r * 0.8, e.r * 0.3); else if (e.r >= 16) shadowOf(fr, e.x, fy, flip, 0.4); else blob(e.x + 2, fy, e.r * 0.85, e.r * 0.32);
    if (e.elite && !e.boss) { GL.ring(L.GLOW, e.x, e.y + e.r * 0.8, e.r * 1.3, c4('#ffcf3a', 0.55 + 0.25 * Math.sin(now * 5 + e.id)), 0, 1, 0, 0); light(e.x, e.y, e.r * 3, '#ffcf3a', 0.5, 22); bar(e.x, e.y - e.r * 1.9 - 6, Math.round(e.r * 1.6), e.hp / e.maxHp, c4('#ffd24a', 1)); }
    if (e.shield > 0) { GL.ring(L.ADD, e.x, e.y - e.r * 0.2, e.r * 1.5, c4('#7fd8ff', 0.6 + 0.2 * Math.sin(now * 8)), 0, 1, 0.14, 1); bar(e.x, e.y - e.r * 1.9 - 10, Math.round(e.r * 1.6), e.shield / e.shieldMax, c4('#7fd8ff', 1)); }
    if (e.cast > 0) { bar(e.x, e.y - e.r * 2.1 - 12, Math.round(e.r * 2), 1 - e.cast / e.castT, c4('#ff9a3a', 1), 3); text(L.TOP, '!', e.x, e.y - e.r * 2.1 - 22, 1, 1); }
    if (e.weakOpen > 0 || e.look === 'open') { const wx = e.x + (e.wx || 0) * (flip ? -1 : 1), wy = e.y + (e.wy || 0); GL.ring(L.ADD, wx, wy, 9 + 3 * Math.sin(now * 10), c4(e.def.c2, 0.9), 0, 1, 0, 0); GL.ring(L.ADD, wx, wy, 16 + 5 * Math.sin(now * 10), c4(e.def.c2, 0.45), 0, 1, 0, 0); light(wx, wy, 60, e.def.c2, 0.55, 20); }
    if (e.boss && e.glow !== false) light(e.x, e.y - e.r * 0.3, e.r * 2.6, e.def.c2, 0.45, 40);
    if (e.stun > 0 && !(G.freezeT > 0) && e.r >= 14) for (let k = 0; k < 3; k++) { const an = now * 6 + k * 2.1; GL.rect(L.TOP, e.x + Math.cos(an) * e.r * 0.7 - 1, e.y - e.r * 1.7 + Math.sin(an) * 3, 2, 2, c4('#ffe84a', 1)); }
    if (e.bounty) { GL.sprite(L.TOP, Spr.named('pk:coin', 0), e.x, e.y - e.r * 2 - 4 + Math.sin(now * 5) * 2); }
    if (e.chal) rune(L.GLOW, e.x, e.y + e.r * 0.5, e.r * 1.6, '#ff4a6a', now * 2, 0.8, 6);
    if (e.mark > 0) text(L.TOP, '!', e.x, e.y - e.r * 2 - 14, 2, 2);
  }

  /* ---- 玩家 ---- */
  const tank = G.mount && G.mount.kind === 'tank';
  if (!tank) {
    const blink = P.inv > 0 && P.dashT <= 0 && ((now * 14) | 0) % 2;
    const b = Art.hero(G.chId, P.moving), fr = Spr.art(b, ((P.t * b.fps) | 0) % b.nf), flip = P.face < 0, fy = P.y + 12;
    const hf = P.hitFlash > 0 ? 1 : 0;
    if (!blink) GL.sprite(L.SPRITE, fr, P.x, fy, { flip, flash: hf, flashCol: [1, 0.3, 0.3] });
    blob(P.x + 1, fy, 9, 3.5);
    // 手持武器朝向瞄准方向
    const wp = SF.heroWeapon ? SF.heroWeapon(G.chId) : 'staff', wa = P.aim || 0, wb = Art.get('wp:' + wp);
    if (wb && !blink && !G.mount) {
      const back = Math.sin(wa) < -0.3, sw = P.swing > 0 ? (1 - P.swing / P.swingT) : -1;
      const ang = wa + (sw >= 0 && wp === 'sword' ? (sw - 0.5) * 2.6 * (P.swingDir || 1) : 0), rc = P.recoil > 0 ? P.recoil * 3 : 0;
      GL.sprite(L.SPRITE, Spr.art(wb, wp === 'staff' && P.recoil > 0 ? 1 : 0), P.x + Math.cos(wa) * (5 - rc), P.y + 1 + Math.sin(wa) * (4 - rc), { rot: ang || 0.0001, sy: Math.cos(wa) < 0 ? -1 : 1, sortY: fy + (back ? -1 : 1) });
    }
    if (occl) GL.sprite(L.FX, fr, P.x, fy, { flip, sil: [0.55, 0.85, 1, 0.42] });
    light(P.x, P.y - 6, 96, '#ffe8c0', 0.34, 34);
    if (P.dashT > 0) light(P.x, P.y, 80, '#9fe6ff', 0.8, 20);
  }
  bar(P.x, P.y + 16, 22, P.hp / P.maxHp, P.hp / P.maxHp > 0.5 ? c4('#5ae07a', 1) : P.hp / P.maxHp > 0.25 ? c4('#f0c030', 1) : c4('#f04058', 1));
  if (G.shieldHp > 0) GL.ring(L.ADD, P.x, P.y - 2, 22, c4('#7fd8ff', 0.7), 0, 1, 0.16, 1);
  if (G.berserkT > 0) { GL.ring(L.ADD, P.x, P.y, 20 + 2 * Math.sin(now * 12), c4('#ff5a3a', 0.6), 0, 1, 0, 0); light(P.x, P.y, 90, '#ff5a3a', 0.6, 20); }
  if (P.guard > 0) { GL.ring(L.ADD, P.x, P.y - 2, 24, c4('#ffe08a', 0.9), 0, 2, 0.22, 1); light(P.x, P.y, 90, '#ffe08a', 0.9, 20); }
  // 瞄准指示
  if (P.aimOn && !G.mount) { const a = P.aim; for (let i = 0; i < 4; i++) GL.rect(L.FX, P.x + Math.cos(a) * (26 + i * 8) - 1, P.y - 2 + Math.sin(a) * (26 + i * 8) - 1, 2, 2, f4(1, 1, 1, 0.5 - i * 0.1)); }
  // 技能预览
  const pv = G.preview;
  if (pv) {
    const col = pv.bad ? '#ff6a6a' : '#8fe8ff';
    if (pv.k === 'line') GL.capsule(L.FX, P.x, P.y, P.x + Math.cos(pv.ang) * pv.len, P.y + Math.sin(pv.ang) * pv.len, pv.w, c4(col, 0.28), 0, 1, 0);
    else if (pv.k === 'cone') GL.sector(L.FX, P.x, P.y, pv.len, pv.ang, pv.half, c4(col, 0.5), 1, 0.22, 0);
    else if (pv.k === 'circle') { GL.ring(L.FX, pv.x, pv.y, pv.r, c4(col, 0.7), 0, 1, 0.16, 1); GL.ring(L.FX, P.x, P.y, pv.range, c4(col, 0.25), 0, 1, 0, 0); }
    if (pv.charge !== undefined) bar(P.x, P.y - 34, 24, pv.charge, pv.charge >= 1 ? c4('#fff2a0', 1) : c4('#8fe8ff', 1), 3);
  }

  /* ---- 武器外观 ---- */
  for (const w of G.weapons) {
    if (w.id === 'aura' && w.rad) { const col = w.evo ? '#ffd86a' : '#fff3a0'; GL.ring(L.ADD, P.x, P.y, w.rad, c4(col, 0.22), 0, 1, 0.1 + 0.03 * Math.sin(now * 4), 1); rune(L.ADD, P.x, P.y, w.rad * 0.9, col, now * 0.7, 0.25, 12); light(P.x, P.y, w.rad * 1.4, col, 0.35, 30); }
    else if (w.id === 'summon' && w.pets) { const d = w.evo ? R._petE || (R._petE = { id: 'pet_e', shape: 'golem', r: 20, c1: '#e8c070', c2: '#ffb43a' }) : R._pet || (R._pet = { id: 'pet_n', shape: 'golem', r: 16, c1: '#c8b28a', c2: '#7affff' }); const b = Art.enemy(d);
      for (const pet of w.pets) { if (!vis(pet.x, pet.y, 60)) continue; const sq = pet.smash > 0 ? 1 + pet.smash * 1.2 : 1; GL.sprite(L.SPRITE, Spr.art(b, pet.moving ? ((pet.t * b.fps) | 0) % b.nf : 0), pet.x, pet.y + d.r * 0.85, { flip: pet.face < 0, sx: sq, sy: 1 / sq }); blob(pet.x, pet.y + d.r * 0.85, d.r, d.r * 0.35); } }
    else if (w.id === 'drone' && w.dr) { const b = Art.enemy(R._dr || (R._dr = { id: 'pdrone', shape: 'edrone', r: 8, c1: '#c8d4e6', c2: '#7affff' })), b2 = Art.enemy(R._dr2 || (R._dr2 = { id: 'pdrone2', shape: 'edrone', r: 8, c1: '#e8c8f0', c2: '#ff7ad8' }));
      for (const d of w.dr) { GL.sprite(L.SPRITE, Spr.anim(w.evo ? b2 : b, now), d.x, d.y + 14, { sortY: d.y + 30 }); blob(d.x, d.y + 32, 5, 2); } }
    else if (w.id === 'orbit' && w.n) {
      const col = w.evo ? '#ffd86a' : '#8fd0ff', dir = Math.sign(w.s.rot) || 1, sw = Art.get('wp:sword');
      for (let i = 0; i < w.n; i++) {
        const a = w.a + i * TAU / w.n, x = P.x + Math.cos(a) * w.rad, y = P.y + Math.sin(a) * w.rad;
        GL.slash(L.ADD, P.x, P.y, w.rad + w.br * 0.6, a - dir * 0.45, 0.5, Math.min(0.5, w.br * 1.4 / w.rad), dir > 0 ? 1 : 0, c4(col, 0.55));
        GL.sprite(L.FX, Spr.art(sw, 0), x, y, { rot: a + dir * (Math.PI / 2), sx: Math.max(0.8, w.br / 9), sy: Math.max(0.8, w.br / 9), tint: w.evo ? [1.3, 1.1, 0.6, 1] : null });
        light(x, y, 36, col, 0.6, 16);
      }
    }
  }

  /* ---- 玩家弹体 ---- */
  for (const p of G.proj) {
    if (!vis(p.x, p.y, 30)) continue;
    const ang = Math.atan2(p.vy, p.vx), col = p.col || '#8fd8ff';
    if (p.k === 'axe') { const b = Art.get('fx:axe'); GL.sprite(L.FX, Spr.art(b, 0), p.x, p.y, { rot: p.rot || 0.0001, sx: p.r / 9, sy: p.r / 9, tint: p.evo ? [1.3, 1, 0.6, 1] : null }); GL.slash(L.ADD, p.x, p.y, p.r * 1.2, (p.rot || 0) - 1.2, 1.4, 0.4, 1, c4(p.evo ? '#ffd86a' : '#c9d4e6', 0.5)); }
    else if (p.k === 'disc') { GL.ring(L.FX, p.x, p.y, p.r, c4(col, 1), 0.35, 2, 1, 0); GL.ring(L.FX, p.x, p.y, p.r * 0.4, f4(1, 1, 1, 1), 0, 0, 1, 0); GL.sector(L.ADD, p.x, p.y, p.r + 3, (p.rot || 0), 1, c4(col, 0.7), 2, 0, 0); }
    else if (p.k === 'shell') { GL.capsule(L.FX, p.x - Math.cos(ang) * 5, p.y - Math.sin(ang) * 5, p.x + Math.cos(ang) * 4, p.y + Math.sin(ang) * 4, 6, f4(0.2, 0.2, 0.25, 1), 0, 1, 0); GL.capsule(L.ADD, p.x - Math.cos(ang) * 18, p.y - Math.sin(ang) * 18, p.x - Math.cos(ang) * 5, p.y - Math.sin(ang) * 5, 4, c4('#ffb04a', 0.8), 0.4, 1, 0); }
    else if (p.k === 'lance') { const Ln = p.len || 40; GL.capsule(L.ADD, p.x - Math.cos(ang) * Ln, p.y - Math.sin(ang) * Ln, p.x + Math.cos(ang) * 8, p.y + Math.sin(ang) * 8, p.r * 2, c4(col, 0.95), 0.45, 1, 0); GL.capsule(L.ADD, p.x - Math.cos(ang) * Ln * 2.2, p.y - Math.sin(ang) * Ln * 2.2, p.x, p.y, p.r * 1.1, c4(col, 0.35), 0, 1, 0); light(p.x, p.y, 110, col, 1.3, 22); continue; }
    else if (p.k === 'arrow') { GL.capsule(L.FX, p.x - Math.cos(ang) * 10, p.y - Math.sin(ang) * 10, p.x + Math.cos(ang) * 3, p.y + Math.sin(ang) * 3, 2, f4(0.95, 0.9, 0.75, 1), 0, 1, 0); GL.capsule(L.ADD, p.x - Math.cos(ang) * 22, p.y - Math.sin(ang) * 22, p.x - Math.cos(ang) * 8, p.y - Math.sin(ang) * 8, 2, c4(col, 0.5), 0, 1, 0); }
    else if (p.k === 'flask') { const h = p.h || 0; GL.sprite(L.FX, Spr.named('wp:flask', 0), p.x, p.y - h, { rot: now * 9 }); blob(p.x, p.y + 2, 4, 2); }
    else { // bolt / dart 等：亮芯 + 拖尾
      const Ln = p.k === 'dart' ? 9 : 13, wd = Math.max(3, p.r * (p.k === 'dart' ? 0.9 : 1.1));
      GL.capsule(L.ADD, p.x - Math.cos(ang) * Ln * 1.8, p.y - Math.sin(ang) * Ln * 1.8, p.x, p.y, wd * 0.7, c4(col, 0.4), 0, 1, 0);
      GL.capsule(L.ADD, p.x - Math.cos(ang) * Ln * 0.7, p.y - Math.sin(ang) * Ln * 0.7, p.x + Math.cos(ang) * 2, p.y + Math.sin(ang) * 2, wd, c4(col, 1), 0.5, 1, 0);
    }
    if (lightN < LB * 0.7) light(p.x, p.y, p.k === 'dart' ? 30 : 46, col, 0.7, 14);
  }
  /* ---- 敌方弹幕：红芯白心 + 深色描边，任何背景下都醒目 ---- */
  for (const b of G.eproj) {
    if (!vis(b.x, b.y, 20)) continue;
    const r = b.r + 1, pul = ((now * 10 + b.x) | 0) % 2;
    GL.ring(L.FX, b.x, b.y, r + 2, f4(0.1, 0, 0.06, 0.9), 0, 0, 1, 0);
    GL.ring(L.FX, b.x, b.y, r + (pul ? 0.5 : 0), c4(b.col2 || ENEMY_BULLET, 1), 0, 0, 1, 0);
    GL.ring(L.FX, b.x, b.y, Math.max(1.5, r * 0.45), f4(1, 0.95, 0.9, 1), 0, 0, 1, 0);
    if (lightN < LB * 0.85) light(b.x, b.y, 34, '#ff3a5a', 0.75, 12);
  }

  /* ---- 技能特效 ---- */
  for (const f of G.fx) {
    if (f.dead) continue;
    const k = f.k;
    if (k === 'ring') { const a = f.life / f.T, r = f.r + (f.max - f.r) * (1 - a); if (!vis(f.x, f.y, r)) continue; GL.ring(L.ADD, f.x, f.y, r, c4(f.col || '#ffffff', a), 0, Math.max(1, 3 * a), 0, 0); if (r > 30) GL.ring(L.ADD, f.x, f.y, r * 0.9, c4(f.col || '#ffffff', a * 0.4), 0, 1, 0, 0); }
    else if (k === 'nova') { if (!vis(f.x, f.y, f.r + 10)) continue; const a = 1 - f.r / f.max; GL.ring(L.ADD, f.x, f.y, f.r, c4(f.col || '#8fdcff', 0.5 + 0.5 * a), 0.8, 3, 0.25 * a, 1); light(f.x, f.y, f.r * 1.5 + 30, f.col || '#8fdcff', 0.9 * a + 0.2, 24); }
    else if (k === 'bolt') { const a = f.life / f.T; for (let i = 0; i + 3 < f.pts.length; i += 2) drawBolt(f.pts[i], f.pts[i + 1], f.pts[i + 2], f.pts[i + 3], f.col, (f.seed | 0) + i + ((now * 20) | 0), 2, a); if (a > 0.5) for (let i = 2; i + 1 < f.pts.length; i += 2) light(f.pts[i], f.pts[i + 1], 64, f.col, 1.1 * a, 18); }
    else if (k === 'beam') { const a = f.life / f.T, col = f.evo ? '#ffffff' : '#ffe08a'; const bw = Math.min(14, f.w * 0.3); GL.capsule(L.ADD, f.x0, f.y0, f.x1, f.y1, bw * (0.4 + 0.6 * a), c4(f.evo ? '#ffe8b0' : '#ffd070', 0.7 * a), 0.35, 1, 0); GL.capsule(L.ADD, f.x0, f.y0, f.x1, f.y1, Math.min(34, f.w * 0.8) * a, c4('#ff9a2a', 0.12 * a), 0, 1, 0); for (let i = 0; i <= 3; i++) light(f.x0 + (f.x1 - f.x0) * i / 3, f.y0 + (f.y1 - f.y0) * i / 3, 50, '#ffe08a', 0.35 * a, 22); }
    else if (k === 'laser') { const a = f.life / f.T; GL.capsule(L.ADD, f.x0, f.y0, f.x1, f.y1, 2, c4(f.col, a), 0.5, 1, 0); light(f.x1, f.y1, 30, f.col, a, 12); }
    else if (k === 'pillar') { const a = f.life / f.T; if (!vis(f.x, f.y, 140)) continue; GL.capsule(L.ADD, f.x, f.y - 130, f.x, f.y, 12 * a + 2, c4('#fff2a0', 0.75 * a), 0.4, 1, 0); GL.ring(L.ADD, f.x, f.y, 18 * (1.4 - a), c4('#ffd86a', a), 0, 1, 0, 0); light(f.x, f.y - 10, 130, '#ffd86a', 1.2 * a, 30); }
    else if (k === 'ghost') { const b = Art.hero(G.chId, true); GL.sprite(L.FX, Spr.art(b, ((f.t * b.fps) | 0) % b.nf), f.x, f.y + 12, { flip: f.face < 0, sil: [0.55, 0.9, 1, 0.5 * f.life / f.T] }); }
    else if (k === 'meteor') { if (!vis(f.x, f.y, 300)) continue; const q = 1 - f.t / f.T, h = (1 - q) * 240, col = f.src === 'ult' || f.evo ? '#ff6ad8' : '#ff9a3a', sz = Math.max(5, f.r * 0.16);
      GL.capsule(L.ADD, f.x + h * 0.35, f.y - h - 40, f.x + h * 0.06, f.y - h - 4, sz, c4(col, 0.6), 0, 1, 0); GL.ring(L.FX, f.x + h * 0.05, f.y - h, sz, f4(0.25, 0.14, 0.12, 1), 0, 0, 1, 0); GL.ring(L.ADD, f.x + h * 0.05 - 1, f.y - h + 1, sz * 0.7, c4(col, 1), 0, 0, 1, 0);
      light(f.x, f.y, f.r * 1.6, col, 0.5 + 0.8 * q, 24); }
    else if (k === 'slash') { const a = f.life / f.T; GL.slash(L.ADD, f.x, f.y, f.r, f.ang, f.half, f.thick || 0.42, f.dir > 0 ? 1 - a : a, c4(f.col || '#ffffff', 0.4 + 0.6 * a)); if (a > 0.4) light(f.x + Math.cos(f.ang) * f.r * 0.6, f.y + Math.sin(f.ang) * f.r * 0.6, f.r * 1.4, f.col || '#ffffff', 0.9 * a, 18); }
    else if (k === 'cone') { const a = f.life / f.T; GL.sector(L.ADD, f.x, f.y, f.r * (1.15 - 0.4 * a), f.ang, f.half, c4(f.col || '#ffffff', a), 3 * a + 1, 0.3 * a, 0); light(f.x + Math.cos(f.ang) * f.r * 0.5, f.y + Math.sin(f.ang) * f.r * 0.5, f.r * 1.3, f.col || '#ffffff', 1.2 * a, 20); }
    else if (k === 'line') { const a = f.life / f.T; GL.capsule(L.ADD, f.x0, f.y0, f.x1, f.y1, f.w * a, c4(f.col || '#ffffff', a), 0.5, 1, 0); }
    else if (k === 'well') { const q = f.life / f.T, r = f.r, c = f.col || '#b07aff';
      GL.ring(L.DECAL, f.x, f.y, r, f4(0.22, 0.08, 0.42, 0.26), 0, 0, 1, 1);
      for (let i = 0; i < 3; i++) { const ph = (now * 1.3 + i / 3) % 1; GL.ring(L.GLOW, f.x, f.y, r * (1 - ph * 0.92), c4(c, 0.25 + 0.55 * ph), 0, 1, 0, 0); }
      for (let i = 0; i < 8; i++) { const ph = (now * 0.9 + i * 0.37) % 1, an = i * 0.785 + now * 3 + ph * 2.5, rr = r * (1 - ph); GL.rect(L.ADD, f.x + Math.cos(an) * rr - 1, f.y + Math.sin(an) * rr * 0.9 - 1, 2, 2, c4('#e8d0ff', 0.4 + 0.6 * ph)); }
      GL.ring(L.FX, f.x, f.y, 7, f4(0.04, 0, 0.1, 1), 0, 0, 1, 0); GL.ring(L.ADD, f.x, f.y, 9 + Math.sin(now * 20), c4(c, 0.9), 0, 1, 0, 0);
      GL.ring(L.GLOW, f.x, f.y, r, c4(c, 0.55), 0, 1, 0, 0); light(f.x, f.y, r * 1.7, c, 0.8, 24);
      if (q < 0.15) GL.ring(L.ADD, f.x, f.y, r * (q / 0.15), f4(1, 1, 1, 0.8), 0, 2, 0, 0); }
    else if (k === 'afterimg') { GL.sprite(L.FX, f.fr, f.x, f.y, { flip: f.flip, sil: [f.c[0], f.c[1], f.c[2], 0.5 * f.life / f.T] }); }
  }

  /* ---- 粒子 ---- */
  const parts = G.parts;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.dead || !vis(p.x, p.y, 40)) continue;
    const a = Math.min(1, p.life / p.max * 1.6) * (p.a === undefined ? 1 : p.a), k = p.k;
    if (k === 'spark') { const sp = Math.hypot(p.vx, p.vy) || 1, ln = Math.min(10, sp * 0.03) + 1; GL.capsule(L.ADD, p.x - p.vx / sp * ln, p.y - p.vy / sp * ln, p.x, p.y, Math.max(1, p.sz * 0.6), c4(p.col, a), 0, 1, 0); }
    else if (k === 'glow') { GL.glow(L.ADD, p.x, p.y, p.sz, c4(p.col, a * 0.7 * R.fxScale), 0.4); light(p.x, p.y, p.sz * 2.6, p.col, a * 1.5, 26); }
    else if (k === 'fire') { const q = p.life / p.max, r = Math.max(1, p.sz * 0.42); GL.ring(L.ADD, p.x, p.y, r, q > 0.6 ? f4(1, 0.95, 0.7, a) : c4(p.col, a * 0.9), 0, 0, 1, q < 0.35 ? 0.9 : 0); if ((i & 3) === 0) light(p.x, p.y, r * 5, p.col, a * 0.8, 18); }
    else if (k === 'smoke') { GL.ring(L.FX, p.x, p.y, Math.max(1, p.sz * 0.5), c4(p.col, a * 0.8), 0, 0, 1, 0.75); }
    else if (k === 'shard') { GL.push(L.FX, p.x, p.y, p.sz, p.sz * 0.6, 0.5, 0.5, p.rot || 0.01, 0, 0, 0, 0, 0, rgb(p.col)[0], rgb(p.col)[1], rgb(p.col)[2], a, 0, 0, 1, 0, 5); }
    else if (k === 'star' || k === 'plus') { const s = Math.max(1, Math.round(p.sz * 0.35 * Math.min(1, p.life / p.max * 2))); GL.rect(L.ADD, p.x - s, p.y, s * 2 + 1, 1, c4(p.col, a)); GL.rect(L.ADD, p.x, p.y - s, 1, s * 2 + 1, c4(p.col, a)); }
    else if (k === 'ember') { GL.rect(L.ADD, p.x, p.y, p.sz > 2 ? 2 : 1, p.sz > 2 ? 2 : 1, c4(p.col, a)); }
    else { const s = Math.max(1, Math.round(p.sz * 0.6)); GL.rect(L.FX, p.x - s / 2, p.y - s / 2, s, s, c4(p.col, a)); }
  }

  /* ---- 伤害数字 ---- */
  for (const t of G.texts) {
    if (!vis(t.x, t.y, 40)) continue;
    const q = t.life / t.max, st = t.col === '#ffd24a' ? 1 : t.col === '#ff6a7a' ? 2 : t.col === '#7aff9a' ? 3 : t.col === '#8fdcff' ? 4 : 0;
    const pop = q > 0.8 ? 1 : 0;
    text(L.TOP, String(t.txt).replace(/[^0-9+\-!x%]/g, ''), t.x, t.y - 6, st, (t.big ? 2 : 1) + (t.huge ? 1 : 0) + (pop && t.big ? 0 : 0), Math.min(1, q * 2.2));
  }

  ambient(rdt, cx, cy, hw, hh);

  /* ---- 屏幕外指示 ---- */
  const edge = (x, y, hex) => {
    if (vis(x, y, 0)) return;
    const dx = x - cx, dy = y - cy, s = Math.min((hw - 12) / Math.abs(dx || 1e-3), (hh - 12) / Math.abs(dy || 1e-3));
    const ex = cx + dx * s, ey = cy + dy * s;
    GL.ring(L.TOP, ex, ey, 5, f4(0.06, 0.04, 0.1, 0.85), 0, 0, 1, 0); GL.ring(L.TOP, ex, ey, 3, c4(hex, 0.6 + 0.4 * Math.sin(now * 6)), 0, 0, 1, 0);
  };
  for (const mw of G.mapw || []) if (!mw.mounted) edge(mw.x, mw.y, '#ffd86a');
  for (const e of G.bigs) if (!e.dead && (e.boss || e.elite)) edge(e.x, e.y, e.boss ? '#ff3a4a' : '#ffb04a');
  if (G.bossRef && G.bossRef.pyl) for (const q of G.bossRef.pyl) if (!q.dead) edge(q.x, q.y, '#7ae8ff');   // 电塔在屏幕外时指路
  for (const p of G.picks) if (p.k === 'chest') edge(p.x, p.y, '#ffd24a');
  for (const o of G.objs || []) if (!o.dead && o.edge) edge(o.x, o.y, o.edge);

  /* ---- 屏幕效果 ---- */
  const sk = G.shake * 0.5 * R.shakeScale;
  env.shake[0] = sk ? (Math.random() - 0.5) * 2 * sk : 0; env.shake[1] = sk ? (Math.random() - 0.5) * 2 * sk : 0;
  env.flash = Math.max(0, Math.min(0.85, G.flash * 0.7)) * R.fxScale;
  env.hurt = Math.max(0, G.hurtFlash || 0) + (P.hp / P.maxHp < 0.3 ? 0.25 + 0.15 * Math.sin(now * 5) : 0);
  const ult = G.cb && G.cb.falls.length > 0;
  env.tint[0] = ult ? 0.5 : G.frenzy ? 0.5 : 0; env.tint[1] = 0.05; env.tint[2] = ult ? 0.4 : 0.05; env.tint[3] = ult ? 0.14 : G.frenzy ? 0.06 : 0;
  env.sat = G.freezeT > 0 ? 0.35 : G.hitstopSat || 1; env.chroma = (G.chroma || 0) * R.fxScale;
  env.bloom = 0.75; env.vig = 0.42;
  GL.end();
};

// 锯齿电弧
function drawBolt(x0, y0, x1, y1, hex, seed, w, a) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1, n = Math.max(2, Math.min(8, (d / 22) | 0)), nx = -dy / d, ny = dx / d;
  let px = x0, py = y0;
  for (let i = 1; i <= n; i++) {
    const t = i / n, j = i === n ? 0 : (U.hash(seed, i, 7) - 0.5) * Math.min(26, d * 0.22);
    const qx = x0 + dx * t + nx * j, qy = y0 + dy * t + ny * j;
    GL.capsule(L.ADD, px, py, qx, qy, w + 2, c4(hex, 0.45 * a), 0, 1, 0); GL.capsule(L.ADD, px, py, qx, qy, w, f4(1, 1, 1, a), 0, 1, 0);
    px = qx; py = qy;
  }
}
})(window.SF = window.SF || {});
