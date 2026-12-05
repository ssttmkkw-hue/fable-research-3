/* 贴图注册（美术 → 图集）与地形美术：主题地砖、液体距离场、树石、墙体。 */
(function (SF) {
'use strict';
const Pix = SF.Pix, Art = SF.Art, U = SF.U, TAU = Math.PI * 2;
const Spr = SF.Spr = {};
let cache = {}, gen = -1;
function chk() { if (gen !== SF.GL.atlasGen) { cache = {}; gen = SF.GL.atlasGen; } }
function reg(key, img, ox, oy) { return (cache[key] = { uv: SF.GL.addImage(img), w: img.w, h: img.h, ox, oy }); }
// 程序化像素贴图的第 f 帧
Spr.art = function (b, f) {
  chk();
  if (!b) return null;
  const key = b.name + '#' + f;
  return cache[key] || reg(key, b.frames[f % b.nf], b.ox, b.oy);
};
Spr.named = (name, f) => Spr.art(Art.get(name), f || 0);
// 按时间取动画帧
Spr.anim = function (b, t) { return Spr.art(b, ((Math.abs(t) * (b.fps || 1)) | 0) % b.nf); };
// 旧版矢量贴图 → 像素化（scale: 源图每世界单位的像素数）
Spr.legacy = function (key, make, scale, ox, oy, o) {
  chk();
  let fr = cache['L:' + key];
  if (fr) return fr;
  const src = make();
  const tw = Math.max(2, Math.round(src.width / scale)), th = Math.max(2, Math.round(src.height / scale));
  const img = Pix.fromCanvas(src, tw, th, o);
  return (cache['L:' + key] = { uv: SF.GL.addImage(img), w: tw, h: th, ox: ox === undefined ? tw / 2 : ox, oy: oy === undefined ? th / 2 : oy });
};
Spr.custom = function (key, make) { chk(); return cache[key] || (() => { const r = make(); return reg(key, r.img, r.ox, r.oy); })(); };

/* ======================= 主题 ======================= */
const TH = SF.THEMES = {
  meadow: { kind: 'grass', base: '#4f8d47', alt: '#8c6c48', out: '#16301f', amb: [0.72, 0.72, 0.86], sun: [0.36, 0.33, 0.2], dust: '#fff2a0' },
  desert: { kind: 'sand', base: '#c9a45f', alt: '#a58c68', out: '#5a3e24', amb: [0.86, 0.8, 0.74], sun: [0.3, 0.26, 0.16], dust: '#ffe0a0' },
  swamp: { kind: 'grass', base: '#3d5b3a', alt: '#4a4232', out: '#0e1a14', amb: [0.46, 0.56, 0.6], sun: [0.1, 0.13, 0.12], dust: '#a0ff8a' },
  frost: { kind: 'snow', base: '#dbe8f4', alt: '#9ecbe9', out: '#3a5a80', amb: [0.74, 0.82, 0.98], sun: [0.24, 0.24, 0.22], dust: '#ffffff' },
  city: { kind: 'stone', base: '#4b4f5c', alt: '#5e6270', out: '#12131c', amb: [0.42, 0.44, 0.62], sun: [0.06, 0.06, 0.1], dust: '#ff8ae0' },
  lava: { kind: 'stone', base: '#3b2d31', alt: '#4c3035', out: '#120808', amb: [0.5, 0.38, 0.38], sun: [0.12, 0.06, 0.04], dust: '#ff8a3a', crack: '#ff7a2a' },
  sky: { kind: 'stone', base: '#d6d2ca', alt: '#bcc6d8', out: '#6fa8dc', amb: [0.86, 0.88, 0.98], sun: [0.26, 0.24, 0.16], dust: '#ffffff' }
};
const LIQ = {
  water: [['#2a5fa6', '#3a7dc6', '#cdeeff'], 0], lava: [['#c22e08', '#ff7a1a', '#ffe680'], 1], chasm: [['#0b1320', '#111e30', '#3a5f88'], 0],
  bog: [['#39481f', '#4b5d29', '#8fa64e'], 0], acid: [['#2f8418', '#62cf2a', '#dcff70'], 0.75], void: [['#0a0818', '#151033', '#6a58c8'], 0.25], sand: [['#a17c46', '#b48c56', '#ead092'], 0]
};
const rgbf = hex => { const c = Pix.hex2rgb(hex); return [c[0] / 255, c[1] / 255, c[2] / 255]; };
SF.rgbf = rgbf;

// 周期值噪声（保证地砖可无缝平铺）
function pnoise(x, y, cells, seed) {
  const fx = x / 64 * cells, fy = y / 64 * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const h = (a, b) => Pix.hash(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, seed);
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  return (h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx) * (1 - sy) + (h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx) * sy;
}
function tile(th, seed, alt) {
  const p = Pix.canvas(64, 64, seed), R = (i) => Pix.hash(i, seed, 91), kind = th.kind;
  const base = p.mat(alt ? th.alt : th.base);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const n = pnoise(x, y, 4, 77) * 0.6 + pnoise(x, y, 8, 82) * 0.4;   // 所有变体共用同一底纹，接缝处色调连续
    p.set(x, y, base, 0, 0, 1, { tone: n < 0.2 ? 2 : 3 });
  }
  const wrap = (fn, x, y) => { for (const dx of [0, -64, 64]) for (const dy of [0, -64, 64]) { p.ox = dx; p.oy = dy; fn(x, y); } p.ox = p.oy = 0; };
  let k = 0;
  if (kind === 'grass' && !alt) {
    const dark = p.mat(Pix.shadeHex(th.base, -0.12));
    for (let i = 0; i < 13; i++) { const x = (R(k++) * 64) | 0, y = (R(k++) * 64) | 0, hgt = 2 + ((R(k++) * 2.4) | 0), lit = R(k++) < 0.6; wrap((x, y) => { for (let j = 0; j < hgt; j++) p.dot(x + (j === hgt - 1 && R(k) < 0.5 ? 1 : 0), y - j, base, lit ? (j === hgt - 1 ? 5 : 4) : 1); p.dot(x + 1, y, dark, 2); }, x, y); }
    const nf = R(k++) < 0.35 ? 1 : 0;
    for (let i = 0; i < nf; i++) { const x = (R(k++) * 64) | 0, y = (R(k++) * 64) | 0, c = ['#ffffff', '#ffe27a', '#ff9ac0', '#b8a0ff'][(R(k++) * 4) | 0]; wrap((x, y) => { p.dot(x, y, p.mat(c), 4); p.dot(x - 1, y, p.mat(c), 3); p.dot(x + 1, y, p.mat(c), 3); p.dot(x, y - 1, p.mat(c), 4); p.dot(x, y + 1, p.mat(c), 2); p.dot(x, y, p.mat('#ffd24a'), 4); }, x, y); }
  } else if (kind === 'grass') { // 泥地
    const st = p.mat('#9a968c');
    for (let i = 0; i < 2; i++) { const x = R(k++) * 64, y = R(k++) * 64, r = 1.2 + R(k++) * 2; wrap((x, y) => p.ball(x, y, r, r * 0.8, st), x, y); }
    for (let i = 0; i < 12; i++) { const x = (R(k++) * 64) | 0, y = (R(k++) * 64) | 0, d = R(k++) < 0.5; p.dot(x, y, base, d ? 2 : 4); p.dot(x + 1, y, base, d ? 2 : 4); }
    const g = p.mat(th.base);
    for (let i = 0; i < 3; i++) { const x = (R(k++) * 64) | 0, y = (R(k++) * 64) | 0; wrap((x, y) => { p.dot(x, y, g, 3); p.dot(x, y - 1, g, 4); p.dot(x + 1, y, g, 2); }, x, y); }
  } else if (kind === 'sand') {
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const v = (y + Math.sin(x / 64 * TAU * 2 + seed) * 2.5 + Math.sin(x / 64 * TAU * 5) * 1) % 9; if (v >= 0 && v < 1 && pnoise(x, y, 4, seed + 9) > 0.35) p.dot(x, y, base, alt ? 1 : 2); else if (v >= 1 && v < 2 && !alt) p.dot(x, y, base, 4); }
    const st = p.mat(alt ? '#8a7a60' : '#b89a6a');
    for (let i = 0; i < (alt ? 9 : 3); i++) { const x = R(k++) * 64, y = R(k++) * 64, r = 1.2 + R(k++) * 2.2; wrap((x, y) => p.ball(x, y, r, r * 0.8, st), x, y); }
    if (alt) for (let i = 0; i < 3; i++) { let x = R(k++) * 64, y = R(k++) * 64; for (let j = 0; j < 14; j++) { p.dot(((x | 0) + 64) % 64, ((y | 0) + 64) % 64, base, 0); x += R(k++) * 2 - 0.5; y += R(k++) * 2 - 1; } }
  } else if (kind === 'snow') {
    if (!alt) { for (let i = 0; i < 16; i++) p.dot((R(k++) * 64) | 0, (R(k++) * 64) | 0, base, 5); for (let i = 0; i < 5; i++) { const x = R(k++) * 64, y = R(k++) * 64; wrap((x, y) => p.ball(x, y, 3 + R(i) * 3, 2, base, { flat: 1.5 }), x, y); } }
    else { for (let i = 0; i < 9; i++) { let x = R(k++) * 64, y = R(k++) * 64; const len = 5 + R(k++) * 12; for (let j = 0; j < len; j++) { p.dot(((x | 0) + 64) % 64, ((y | 0) + 64) % 64, base, 5); x += 1; y += (R(k++) < 0.3 ? 1 : 0); } } }
  } else { // stone：错缝石板 + 裂纹
    const cr = th.crack ? p.mat(th.crack) : null;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const row = (y / 16) | 0, xo = (x + (row % 2) * 16 + ((seed * 7) % 8)) % 32; if (y % 16 === 0 || xo === 0) p.dot(x, y, base, 1); else if (y % 16 === 1 || xo === 1) p.dot(x, y, base, 4); }
    for (let i = 0; i < (alt ? 4 : 2); i++) { let x = R(k++) * 64, y = R(k++) * 64; const len = 8 + R(k++) * 16; for (let j = 0; j < len; j++) { if (cr && alt) p.set(((x | 0) + 64) % 64, ((y | 0) + 64) % 64, cr, 0, 0, 1, { tone: 4, em: 0.9 }); else p.dot(((x | 0) + 64) % 64, ((y | 0) + 64) % 64, base, 0); x += R(k++) * 2 - 0.7; y += R(k++) * 2 - 0.9; } }
    for (let i = 0; i < 14; i++) p.dot((R(k++) * 64) | 0, (R(k++) * 64) | 0, base, R(k++) < 0.5 ? 2 : 4);
  }
  return p.bake({ outline: 0 });
}

/* ======================= 构建地形 ======================= */
const Ter = SF.Terrain = {};
Ter.build = function (stage, m) {
  const th = TH[m.kind] || TH.meadow;
  Ter.theme = th;
  const tiles = new Uint8Array(256 * 256 * 4), tilesN = new Uint8Array(256 * 256 * 4);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const t = tile(th, 11 + i * 13 + j * 57 + (m.kind.length * 3), j >= 2);
    for (let y = 0; y < 64; y++) { const o = ((j * 64 + y) * 256 + i * 64) * 4; tiles.set(t.a.subarray(y * 256, y * 256 + 256), o); tilesN.set(t.n.subarray(y * 256, y * 256 + 256), o); }
  }
  // 距离场遮罩：R = 液体有向距离，B = 地表斑块
  const RES = 4, mw = Math.ceil((m.maxX - m.minX) / RES), mh = Math.ceil((m.maxY - m.minY) / RES), data = new Uint8Array(mw * mh * 4);
  const liq = m.liquids.slice();
  // 桥下的水面保持连续（仅视觉），桥板画在上面
  for (const b of m.bridges) { const ux = Math.cos(b.ang), uy = Math.sin(b.ang), g = b.len / 2; liq.push({ x1: b.x - ux * g, y1: b.y - uy * g, x2: b.x + ux * g, y2: b.y + uy * g, r: (b.w - 40) / 2 }); }
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const wx = m.minX + (x + 0.5) * RES, wy = m.minY + (y + 0.5) * RES;
    let sd = 64;
    for (let i = 0; i < liq.length; i++) {
      const s = liq[i], vx = s.x2 - s.x1, vy = s.y2 - s.y1, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((wx - s.x1) * vx + (wy - s.y1) * vy) / L2));
      const d = Math.hypot(wx - s.x1 - vx * t, wy - s.y1 - vy * t) - s.r + 4;
      if (d < sd) sd = d;
    }
    const o = (y * mw + x) * 4;
    data[o] = Math.max(0, Math.min(255, 127.5 + sd / 128 * 255));
    const n = Pix.hash((wx / 150) | 0, (wy / 150) | 0, 5);
    const fx = wx / 150 - Math.floor(wx / 150), fy = wy / 150 - Math.floor(wy / 150);
    const h = (a, b) => Pix.hash(Math.floor(wx / 150) + a, Math.floor(wy / 150) + b, 5), sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const v = (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sy) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sy;
    data[o + 2] = Math.max(0, Math.min(255, (v - 0.2) * 255)); data[o + 3] = 255; data[o + 1] = n * 255;
  }
  // 桥：把桥面范围内的液体抹掉由贴地层绘制桥板（保持液体，桥画在上面）
  const lk = (liq[0] && liq[0].k) || 'water', L = LIQ[lk] || LIQ.water;
  SF.GL.setTerrain({ tiles, tilesN, mask: { w: mw, h: mh, data }, origin: [m.minX, m.minY], size: [m.maxX - m.minX, m.maxY - m.minY], liq: L[0].map(rgbf), liqEm: L[1], out: rgbf(th.out) });
  Ter.liqEm = L[1]; Ter.liqCol = rgbf(L[0][1]);
  SF.GL.env.amb = th.amb.slice(); SF.GL.env.sun = th.sun.slice();
};

/* ======================= 障碍物贴图 ======================= */
const OBS = { tree: ['meadow', 0, 26], rock: ['meadow', 2, 20], drock: ['desert', 3, 20], pillar: ['desert', 1, 11], cactus: ['desert', 0, 13], crystal: ['frost', 1, 18], pine: ['frost', 0, 21], snowrock: ['frost', 2, 20], spire: ['lava', 0, 16], deadtree: ['lava', 1, 12],
  mangrove: ['swamp', 0, 26], shroom: ['swamp', 1, 20], stump: ['swamp', 2, 15], reeds: ['swamp', 3, 13], car: ['city', 0, 20], lamp: ['city', 1, 6], hydrant: ['city', 2, 14], junk: ['city', 3, 18],
  column: ['sky', 0, 11], ctree: ['sky', 1, 20], statue: ['sky', 2, 15], cloudbush: ['sky', 3, 17] };
const WALL = { ruin: ['#a4a498', 24], sand: ['#dcc088', 26], ice: ['#cfeaff', 22], basalt: ['#4e3e46', 26], cliff: ['#a88052', 40], rotwood: ['#7a6040', 22], building: ['#5a6070', 58], building2: ['#6a6070', 30], marble: ['#ece8e0', 26] };
Ter.WALL = WALL;
function drawTree(p, r, seed, leafA, leafB, trunk) {
  const R = i => Pix.hash(i, seed, 3), tk = p.mat(trunk || '#6e4a2c', { tex: 0.14 }), la = p.mat(leafA, { tex: 0.16 }), lb = p.mat(leafB, { tex: 0.12 });
  p.cap(0, -1, 0, -r * 1.3, r * 0.26, tk, { r1: r * 0.18 }); p.cap(-r * 0.2, -1, -r * 0.42, 1, r * 0.12, tk); p.cap(r * 0.2, -1, r * 0.42, 1, r * 0.12, tk);
  p.next();
  const cy = -r * 2.0;
  for (const [x, y, rr] of [[-0.62, 0.22, 0.62], [0.62, 0.2, 0.62], [0, 0.42, 0.7], [-0.36, -0.28, 0.66], [0.4, -0.3, 0.64], [0, -0.62, 0.6]]) p.ball(x * r + (R(x * 9) - 0.5) * 3, cy + y * r, rr * r, rr * r * 0.86, la);
  for (const [x, y, rr] of [[-0.42, -0.44, 0.34], [0.2, -0.76, 0.3], [0.5, -0.2, 0.26], [-0.1, -0.1, 0.3], [-0.7, 0.04, 0.2]]) p.ball(x * r, cy + y * r, rr * r, rr * r * 0.8, lb, { over: 1 });
  for (let i = 0; i < 4; i++) if (R(i + 20) < 0.5) p.dot(Math.round((R(i + 30) - 0.5) * r * 1.6), Math.round(cy + (R(i + 40) - 0.5) * r * 1.2), p.mat(i % 2 ? '#ff7a6a' : '#ffe08a'), 4, 0, { over: 1 });
}
function drawRock(p, r, seed, col) {
  const R = i => Pix.hash(i, seed, 5), m = p.mat(col, { tex: 0.12 }), m2 = p.mat(Pix.shadeHex(col, 0.14), { tex: 0.1 });
  p.clipY = 0;
  p.ball(0, -r * 0.5, r * 1.02, r * 0.78, m); p.ball(-r * 0.3 + R(1) * 4, -r * 0.82, r * 0.62, r * 0.52, m2); p.ball(r * 0.48, -r * 0.42, r * 0.5, r * 0.46, m);
  p.line(-r * 0.2, -r * 0.5, r * 0.1, -r * 0.15, m, 1, 0, { over: 1 }); p.dot(Math.round(-r * 0.5), Math.round(-r * 0.3), p.mat('#6a9a4a'), 3, 0, { over: 1 }); p.dot(Math.round(-r * 0.5) + 1, Math.round(-r * 0.3), p.mat('#6a9a4a'), 4, 0, { over: 1 });
}
// 圆形障碍：返回贴图帧（脚底锚点）
Ter.solid = function (s) {
  const r = Math.round(s.r / 2) * 2, v = ((Math.abs(s.x * 7 + s.y * 13) | 0) % 3);
  if (s.k === 'tree') return Spr.custom('tree' + r + v, () => { const w = Math.ceil(r * 3) + 4, h = Math.ceil(r * 3.1) + 4, p = Pix.canvas(w, h, r + v * 7); p.ox = w / 2; p.oy = h - 3; drawTree(p, r, r + v * 31, ['#3d8a3c', '#4a9440', '#37803e'][v], ['#6cba4c', '#7cc454', '#5fae52'][v]); return { img: p.bake(), ox: w / 2, oy: h - 3 }; });
  if (s.k === 'rock' || s.k === 'drock' || s.k === 'snowrock') return Spr.custom(s.k + r + v, () => { const w = Math.ceil(r * 2.3) + 4, h = Math.ceil(r * 1.5) + 4, p = Pix.canvas(w, h, r + v); p.ox = w / 2; p.oy = h - 3; drawRock(p, r, r + v * 17, s.k === 'rock' ? '#8a8a84' : s.k === 'drock' ? '#b0885a' : '#b8c8dc'); return { img: p.bake(), ox: w / 2, oy: h - 3 }; });
  if (s.k === 'palm') return Spr.legacy('palm' + r, () => SF.Sprites.mobj('palm'), 2.4 * 14 / r, undefined, undefined);
  const o = OBS[s.k] || OBS.rock, sc = r / o[2];
  const fr = Spr.legacy(s.k + r, () => SF.Sprites.deco(o[0], o[1]), 2.4 / sc, 50 * sc, 80 * sc - r * 0.3, { em: s.k === 'crystal' ? (() => 90) : s.k === 'lamp' ? ((r2, g2, b2) => (r2 + g2 > 400 ? 255 : 0)) : null });
  return fr;
};
// 矩形墙体：顶面 + 正面
Ter.wall = function (s) {
  const c = WALL[s.k] || WALL.ruin, Hh = c[1], w = Math.round(s.w), h = Math.round(s.h);
  return Spr.custom('wall' + s.k + w + 'x' + h, () => {
    const p = Pix.canvas(w + 2, h + Hh + 2, w * 3 + h), top = p.mat(c[0], { tex: 0.1 }), front = p.mat(Pix.shadeHex(c[0], -0.34), { tex: 0.1 }), R = i => Pix.hash(i, w + h, 9);
    p.ox = 1; p.oy = 1;
    p.rect(0, Hh, w, h, front, { n: [0, 0.75, 0.6] });
    p.next(); p.rect(0, 0, w, h, top, { n: [0, -0.12, 1] });
    for (let x = 0; x < w; x++) { p.dot(x, 0, top, 5); p.dot(x, h - 1, top, 2); }
    for (let y = 0; y < h; y++) { p.dot(0, y, top, 4); p.dot(w - 1, y, top, 2); }
    const bw = s.k === 'building' ? 0 : 22;
    if (bw) { // 砖缝
      for (let y = Hh + (h % 11); y < h + Hh; y += 11) for (let x = 0; x < w; x++) p.dot(x, y, front, 0);
      for (let y = Hh, row = 0; y < h + Hh; y += 11, row++) for (let x = (row % 2) * 11 + 6; x < w; x += bw) for (let j = 0; j < 11 && y + j < h + Hh; j++) p.dot(x, y + j, front, 0);
      for (let i = 0; i < w * h / 500; i++) { const x = (R(i) * (w - 4)) | 0, y = (R(i + 50) * (h - 4)) | 0; p.dot(x + 2, y + 2, top, 2); p.dot(x + 3, y + 2, top, 2); p.dot(x + 2, y + 3, top, 4); }
      if (s.k === 'ruin' || s.k === 'rotwood') for (let i = 0; i < w / 14; i++) { const x = (R(i + 70) * (w - 6)) | 0; for (let j = 0; j < 3 + R(i + 80) * 5; j++) p.dot(x + (j % 2), Hh + h * 0 + j, p.mat('#5a9a48'), 2 + (j % 2), 0, { over: 1 }); }
      if (s.k === 'basalt') for (let i = 0; i < w / 40; i++) { let x = R(i + 90) * w, y = 2; for (let j = 0; j < h - 4; j++) { p.set(x | 0, y | 0, p.mat('#ff7a2a'), 0, 0, 1, { tone: 4, em: 0.9, over: 1 }); x += R(i * 9 + j) * 2 - 1; y += 1; } }
    } else { // 建筑：窗户（部分亮灯）+ 屋顶设备
      for (let y = Hh + 6; y < h + Hh - 8; y += 13) for (let x = 6; x < w - 10; x += 14) { const hh = Pix.hash(x, y, w); const lit = hh < 0.3, cy = hh < 0.38 && !lit; p.rect(x, y, 8, 7, p.mat(lit ? '#ffd98a' : cy ? '#7affff' : '#1e2230'), { tone: lit || cy ? 4 : 2, em: lit || cy ? 0.9 : 0 }); }
      p.rect(6, 6, w - 12, h - 12, top, { n: [0, 0, 1], tone: 2 });
      for (let i = 0; i < Math.max(1, (w / 90) | 0); i++) { const x = 14 + i * 80, y = 12 + ((R(i) * Math.max(1, h - 44)) | 0); p.next(); p.rect(x, y, 22, 14, p.mat('#8a90a0'), { bev: 2 }); p.rect(x + 3, y + 3, 16, 8, p.mat('#3a3e4a'), { tone: 1 }); }
    }
    return { img: p.bake(), ox: 1, oy: 1 + Hh };
  });
};
// 桥面木板（按长度/宽度生成，沿 +x 方向）
Ter.bridge = function (b) {
  const L = Math.round(b.len), W = Math.round(b.w), stone = b.k === 'lava' || b.k === 'void' || b.k === 'acid';
  return Spr.custom('bridge' + L + 'x' + W + (stone ? 's' : 'w'), () => {
    const p = Pix.canvas(L + 2, W + 2, L + W), wd = p.mat(stone ? '#7a7684' : '#9a6a3c', { tex: 0.14 }), dk = p.mat(stone ? '#4a4654' : '#5e3c20', { tex: 0.1 });
    p.ox = 1; p.oy = 1;
    p.rect(0, 0, L, W, wd, { n: [0, 0, 1] });
    for (let x = 0; x < L; x += 9) for (let y = 0; y < W; y++) p.dot(x, y, wd, 1);
    for (let x = 1; x < L; x += 9) for (let y = 0; y < W; y++) p.dot(x, y, wd, 4);
    p.next(); p.rect(0, 0, L, 5, dk, { bev: 1.5 }); p.rect(0, W - 5, L, 5, dk, { bev: 1.5 });
    for (let x = 6; x < L; x += 26) { p.rect(x, 0, 4, 5, p.mat('#c8b890'), { bev: 1 }); p.rect(x, W - 5, 4, 5, p.mat('#c8b890'), { bev: 1 }); }
    return { img: p.bake({ outline: 1 }), ox: (L + 2) / 2, oy: (W + 2) / 2 };
  });
};
})(window.SF = window.SF || {});
