/* 程序化像素美术工具：
 * 用带"体积"的图元（椭球 / 胶囊 / 斜面矩形 / 多边形）在低分辨率网格上作画，
 * 同时得到 反照率（按左上主光分色阶、冷暗暖亮的偏色色带）、法线、自发光 三张图，
 * 再自动加选择性描边。法线图供运行时动态光照使用。 */
(function (SF) {
'use strict';
const Pix = SF.Pix = {};

/* ---------------- 颜色 ---------------- */
function hex2rgb(h) {
  let s = h.replace('#', '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
}
function hueTo(h, target, amt) { let d = ((target - h + 540) % 360) - 180; return h + Math.max(-amt, Math.min(amt, d)); }
Pix.hex2rgb = hex2rgb; Pix.rgb2hsl = rgb2hsl; Pix.hsl2rgb = hsl2rgb;
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// 6 阶色带：暗部偏冷紫、亮部偏暖黄（像素画常用的 hue shifting）
const rampCache = {};
Pix.ramp = function (hex, o) {
  const key = hex + (o ? JSON.stringify(o) : '');
  if (rampCache[key]) return rampCache[key];
  const [r, g, b] = hex2rgb(hex), [h, s, l] = rgb2hsl(r, g, b);
  const c = (o && o.contrast) || 1, cold = (o && o.cold !== undefined) ? o.cold : 265, warm = (o && o.warm !== undefined) ? o.warm : 52;
  const dl = [-0.33, -0.2, -0.085, 0.02, 0.13, 0.25], ds = [0.07, 0.05, 0.02, 0, -0.06, -0.16], dh = [30, 20, 9, 0, 10, 20];
  const sk = (o && o.sat !== undefined) ? o.sat : 1, hk = (o && o.shift !== undefined) ? o.shift : 1;
  const out = [];
  for (let i = 0; i < 6; i++) {
    const hh = i < 3 ? hueTo(h, cold, dh[i] * hk) : hueTo(h, warm, dh[i] * hk);
    const ll = clamp01(l + dl[i] * c * (i < 3 ? Math.min(1, l / 0.42 + 0.25) : Math.min(1, (1 - l) / 0.4 + 0.2)));
    out.push(hsl2rgb(hh, s < 0.04 ? s : clamp01(s + ds[i] * sk), ll));
  }
  return (rampCache[key] = out);
};
Pix.mixHex = function (a, b, t) { const x = hex2rgb(a), y = hex2rgb(b); return '#' + [0, 1, 2].map(i => ('0' + Math.round(x[i] + (y[i] - x[i]) * t).toString(16)).slice(-2)).join(''); };
Pix.shadeHex = function (a, k) { const c = hex2rgb(a); return '#' + c.map(v => ('0' + Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)).toString(16)).slice(-2)).join(''); };

/* ---------------- 画布 ---------------- */
const LX = -0.52, LY = -0.66, LZ = 0.54; // 主光：左上
const TH = [-0.3, -0.02, 0.3, 0.6, 0.86];
function hash2(x, y, s) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1013904223); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
Pix.hash = hash2;

function Canvas(w, h, seed) {
  this.w = w; this.h = h; const n = w * h;
  this.m = new Int16Array(n).fill(-1);
  this.nx = new Float32Array(n); this.ny = new Float32Array(n); this.nz = new Float32Array(n);
  this.fx = new Int8Array(n).fill(-1);   // 固定色阶（不参与光照分阶）
  this.em = new Uint8Array(n);           // 自发光 0-255
  this.pid = new Uint16Array(n);         // 部件序号：用于部件间的接触阴影
  this.mats = []; this.matKey = {}; this.part = 1; this.seed = seed || 1;
  this.ox = 0; this.oy = 0;              // 绘制偏移
  this.clipY = 1e9;                      // 局部坐标下的底部裁剪线（含）
}
Pix.canvas = (w, h, seed) => new Canvas(w, h, seed);
const C = Canvas.prototype;
// 材质：hex 或 [hex, {tex: 噪点比例, gloss: 高光偏移, contrast}]
C.mat = function (hex, o) {
  const key = hex + (o ? JSON.stringify(o) : '');
  let i = this.matKey[key];
  if (i === undefined) { i = this.mats.length; this.mats.push({ ramp: Pix.ramp(hex, o), tex: (o && o.tex) || 0, gloss: (o && o.gloss) || 0 }); this.matKey[key] = i; }
  return i;
};
C.next = function () { this.part++; return this; };
C.set = function (x, y, m, nx, ny, nz, o) {
  if (y > this.clipY) return;
  x = Math.floor(x + this.ox); y = Math.floor(y + this.oy);
  if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
  const i = y * this.w + x;
  if (o && o.under && this.m[i] >= 0) return;
  if (o && o.over && this.m[i] < 0) return;   // 只画在已有像素上（花纹）
  this.m[i] = typeof m === 'number' ? m : this.mat(m);
  const l = Math.hypot(nx, ny, nz) || 1;
  this.nx[i] = nx / l; this.ny[i] = ny / l; this.nz[i] = nz / l;
  this.fx[i] = o && o.tone !== undefined ? o.tone : -1;
  this.em[i] = o && o.em ? Math.round(o.em * 255) : 0;
  this.pid[i] = (o && o.pid) || this.part;
};
// 椭球：flat 越大越"扁"（法线更朝向观察者）
C.ball = function (cx, cy, rx, ry, m, o) {
  if (typeof m !== 'number') m = this.mat(m);
  const fl = (o && o.flat) || 0;
  const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry, d2 = dx * dx + dy * dy;
    if (d2 > 1) continue;
    this.set(x, y, m, dx, dy, Math.sqrt(1 - d2) + fl, o);
  }
  return this;
};
// 胶囊（粗线段）
C.cap = function (x0, y0, x1, y1, r, m, o) {
  if (typeof m !== 'number') m = this.mat(m);
  const r1 = (o && o.r1 !== undefined) ? o.r1 : r, fl = (o && o.flat) || 0;
  const mx = Math.max(r, r1), vx = x1 - x0, vy = y1 - y0, L2 = vx * vx + vy * vy || 1e-6;
  for (let y = Math.floor(Math.min(y0, y1) - mx); y <= Math.ceil(Math.max(y0, y1) + mx); y++)
    for (let x = Math.floor(Math.min(x0, x1) - mx); x <= Math.ceil(Math.max(x0, x1) + mx); x++) {
      const px = x + 0.5, py = y + 0.5;
      const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / L2));
      const qx = x0 + vx * t, qy = y0 + vy * t, rr = r + (r1 - r) * t, dx = (px - qx) / rr, dy = (py - qy) / rr, d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      this.set(x, y, m, dx, dy, Math.sqrt(1 - d2) + fl, o);
    }
  return this;
};
// 矩形：bev 为斜面宽度；n 可指定固定法线
C.rect = function (x, y, w, h, m, o) {
  if (typeof m !== 'number') m = this.mat(m);
  const bev = (o && o.bev) || 0, n = o && o.n;
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    let nx = 0, ny = 0, nz = 1;
    if (n) { nx = n[0]; ny = n[1]; nz = n[2]; }
    else if (bev) {
      if (xx < bev) nx = -(bev - xx) / bev; else if (xx >= w - bev) nx = (xx - (w - bev) + 1) / bev;
      if (yy < bev) ny = -(bev - yy) / bev; else if (yy >= h - bev) ny = (yy - (h - bev) + 1) / bev;
      nz = 0.9;
    }
    this.set(Math.round(x) + xx, Math.round(y) + yy, m, nx, ny, nz, o);
  }
  return this;
};
// 多边形（奇偶填充）；n 固定法线；round>0 时按到重心的方向鼓起
C.poly = function (pts, m, o) {
  if (typeof m !== 'number') m = this.mat(m);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, cx = 0, cy = 0;
  const np = pts.length / 2;
  for (let i = 0; i < np; i++) { const x = pts[i * 2], y = pts[i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); cx += x / np; cy += y / np; }
  const n = (o && o.n) || [0, 0, 1], rd = (o && o.round) || 0, hw = (x1 - x0) / 2 || 1, hh = (y1 - y0) / 2 || 1;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
    const px = x + 0.5, py = y + 0.5;
    let inside = false;
    for (let i = 0, j = np - 1; i < np; j = i++) {
      const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
      if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
    }
    if (!inside) continue;
    if (rd) this.set(x, y, m, (px - cx) / hw * rd, (py - cy) / hh * rd, 1, o);
    else this.set(x, y, m, n[0], n[1], n[2], o);
  }
  return this;
};
// 固定色阶像素 / 线
C.dot = function (x, y, m, tone, em) { this.set(x, y, m, 0, 0, 1, { tone: tone === undefined ? 3 : tone, em: em || 0 }); return this; };
C.line = function (x0, y0, x1, y1, m, tone, em, o) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  const oo = Object.assign({ tone: tone === undefined ? 3 : tone, em: em || 0 }, o);
  for (let k = 0; k < 400; k++) {
    this.set(x0, y0, m, 0, 0, 1, oo);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
  return this;
};
// 把另一张画布贴进来（可水平翻转）
C.blit = function (src, dx, dy, flip) {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const i = y * src.w + x;
    if (src.m[i] < 0) continue;
    const tx = dx + (flip ? src.w - 1 - x : x) + this.ox, ty = dy + y + this.oy;
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) continue;
    const j = ty * this.w + tx, sm = src.mats[src.m[i]];
    let mi = this.mats.indexOf(sm); if (mi < 0) { mi = this.mats.length; this.mats.push(sm); }
    this.m[j] = mi; this.nx[j] = flip ? -src.nx[i] : src.nx[i]; this.ny[j] = src.ny[i]; this.nz[j] = src.nz[i];
    this.fx[j] = src.fx[i]; this.em[j] = src.em[i]; this.pid[j] = this.part + src.pid[i];
  }
  this.part += 40;
  return this;
};

/* 输出：{w,h,a:Uint8ClampedArray 反照率, n:Uint8ClampedArray 法线(rgb)+自发光(a)}
 * opt.outline: 0 无 / 1 外描边（默认）；opt.ink: 描边墨色；opt.selout: 受光侧描边提亮 */
C.bake = function (opt) {
  opt = opt || {};
  const w = this.w, h = this.h, n = w * h, a = new Uint8ClampedArray(n * 4), nb = new Uint8ClampedArray(n * 4);
  const ink = hex2rgb(opt.ink || '#1b1226'), outline = opt.outline === undefined ? 1 : opt.outline;
  const tone = new Int8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, mi = this.m[i];
    if (mi < 0) continue;
    const M = this.mats[mi];
    let t;
    if (this.fx[i] >= 0) t = this.fx[i];
    else {
      const v = this.nx[i] * LX + this.ny[i] * LY + this.nz[i] * LZ + M.gloss;
      t = v < TH[0] ? 0 : v < TH[1] ? 1 : v < TH[2] ? 2 : v < TH[3] ? 3 : v < TH[4] ? 4 : 5;
      // 接触阴影：左上方紧邻的"更靠前"的部件在本像素上投下一阶暗部
      const p = this.pid[i];
      if ((x > 0 && y > 0 && this.m[i - w - 1] >= 0 && this.pid[i - w - 1] > p) || (y > 0 && this.m[i - w] >= 0 && this.pid[i - w] > p)) t = Math.max(0, t - 1);
      if (M.tex) { const r = hash2(x >> 1, (y >> 1) + (x >> 2), this.seed + mi * 7) * 0.7 + hash2(x, y, this.seed + mi * 7) * 0.3; if (r < M.tex) t = Math.max(0, t - 1); else if (r > 1 - M.tex * 0.6) t = Math.min(5, t + 1); }
    }
    tone[i] = t;
    const c = M.ramp[t];
    a[i * 4] = c[0]; a[i * 4 + 1] = c[1]; a[i * 4 + 2] = c[2]; a[i * 4 + 3] = 255;
    nb[i * 4] = this.nx[i] * 127 + 128; nb[i * 4 + 1] = this.ny[i] * 127 + 128; nb[i * 4 + 2] = this.nz[i] * 127 + 128; nb[i * 4 + 3] = this.em[i];
  }
  if (outline) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (this.m[i] >= 0) continue;
      // 找相邻的实心像素
      let j = -1, lit = false;
      if (x < w - 1 && this.m[i + 1] >= 0) { j = i + 1; lit = true; }
      if (y < h - 1 && this.m[i + w] >= 0) { j = i + w; lit = true; }
      if (j < 0 && x > 0 && this.m[i - 1] >= 0) j = i - 1;
      if (j < 0 && y > 0 && this.m[i - w] >= 0) j = i - w;
      if (j < 0) continue;
      const c0 = this.mats[this.m[j]].ramp[0], k = (lit && opt.selout !== false) ? 0.62 : 0.3;
      a[i * 4] = ink[0] + (c0[0] - ink[0]) * k; a[i * 4 + 1] = ink[1] + (c0[1] - ink[1]) * k; a[i * 4 + 2] = ink[2] + (c0[2] - ink[2]) * k; a[i * 4 + 3] = 255;
      const sx = (j === i + 1 ? -1 : j === i - 1 ? 1 : 0), sy = (j === i + w ? -1 : j === i - w ? 1 : 0);
      nb[i * 4] = sx * 90 + 128; nb[i * 4 + 1] = sy * 90 + 128; nb[i * 4 + 2] = 200; nb[i * 4 + 3] = this.em[j] > 128 ? 90 : 0;
    }
  }
  return { w, h, a, n: nb };
};

/* 把旧版矢量贴图（任意 canvas）转成像素画：缩小 → 调色板量化 → 描边 → 由轮廓/明度推出法线 */
Pix.fromCanvas = function (src, tw, th, o) {
  o = o || {};
  const c = document.createElement('canvas'); c.width = tw; c.height = th;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const sx = o.sx || 0, sy = o.sy || 0, sw = o.sw || src.width, sh = o.sh || src.height;
  // 分步缩小以获得面积平均
  let cur = src, cw = sw, ch = sh, cx = sx, cy = sy;
  while (cw > tw * 2.2) {
    const nw = Math.max(tw, Math.ceil(cw / 2)), nh = Math.max(th, Math.ceil(ch / 2));
    const t = document.createElement('canvas'); t.width = nw; t.height = nh;
    const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(cur, cx, cy, cw, ch, 0, 0, nw, nh);
    cur = t; cw = nw; ch = nh; cx = 0; cy = 0;
  }
  g.drawImage(cur, cx, cy, cw, ch, 0, 0, tw, th);
  const d = g.getImageData(0, 0, tw, th).data, n = tw * th;
  const a = new Uint8ClampedArray(n * 4), nb = new Uint8ClampedArray(n * 4);
  const solid = new Uint8Array(n), lum = new Float32Array(n);
  const cut = o.cut || 110, lv = o.levels || 7;
  for (let i = 0; i < n; i++) {
    if (d[i * 4 + 3] < cut) continue;
    solid[i] = 1;
    let r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2];
    // 量化：明度分阶 + 色相/饱和取整，暗部偏冷
    let [hh, ss, ll] = rgb2hsl(r, gg, b);
    lum[i] = ll;
    ll = (Math.round(ll * lv) / lv);
    ss = Math.round(ss * 5) / 5; hh = Math.round(hh / 12) * 12;
    if (ll < 0.3 && ss > 0.05) hh = hueTo(hh, 265, 14);
    const q = hsl2rgb(hh, Math.min(1, ss * 1.08), ll);
    a[i * 4] = q[0]; a[i * 4 + 1] = q[1]; a[i * 4 + 2] = q[2]; a[i * 4 + 3] = 255;
  }
  // 到轮廓的距离（两遍 chamfer）→ 高度
  const dist = new Float32Array(n).fill(0), INF = 1e6;
  for (let i = 0; i < n; i++) dist[i] = solid[i] ? INF : 0;
  const pass = (xs, xe, xd, ys, ye, yd) => {
    for (let y = ys; y !== ye; y += yd) for (let x = xs; x !== xe; x += xd) {
      const i = y * tw + x; if (!solid[i]) continue;
      let v = dist[i];
      const px = x - xd, py = y - yd;
      v = Math.min(v, (px < 0 || px >= tw ? 0 : dist[y * tw + px]) + 1, (py < 0 || py >= th ? 0 : dist[py * tw + x]) + 1);
      if (px >= 0 && px < tw && py >= 0 && py < th) v = Math.min(v, dist[py * tw + px] + 1.41);
      dist[i] = v;
    }
  };
  pass(0, tw, 1, 0, th, 1); pass(tw - 1, -1, -1, th - 1, -1, -1);
  const R = o.bevel || Math.max(2.5, Math.min(tw, th) * 0.18);
  const H = i => { const v = Math.min(1, dist[i] / R); return Math.sqrt(v * (2 - v)) * R * 0.9 + lum[i] * (o.detail === undefined ? 1.2 : o.detail); };
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const i = y * tw + x; if (!solid[i]) continue;
    const hl = x > 0 && solid[i - 1] ? H(i - 1) : 0, hr = x < tw - 1 && solid[i + 1] ? H(i + 1) : 0;
    const hu = y > 0 && solid[i - tw] ? H(i - tw) : 0, hd = y < th - 1 && solid[i + tw] ? H(i + tw) : 0;
    let nx = (hl - hr) * 0.5, ny = (hu - hd) * 0.5, nz = 1; const l = Math.hypot(nx, ny, nz);
    nb[i * 4] = nx / l * 127 + 128; nb[i * 4 + 1] = ny / l * 127 + 128; nb[i * 4 + 2] = nz / l * 127 + 128;
    nb[i * 4 + 3] = o.em ? o.em(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]) : 0;
  }
  if (o.outline !== 0) {
    const ink = hex2rgb(o.ink || '#1b1226');
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const i = y * tw + x; if (solid[i]) continue;
      if ((x > 0 && solid[i - 1]) || (x < tw - 1 && solid[i + 1]) || (y > 0 && solid[i - tw]) || (y < th - 1 && solid[i + tw])) {
        a[i * 4] = ink[0]; a[i * 4 + 1] = ink[1]; a[i * 4 + 2] = ink[2]; a[i * 4 + 3] = 255;
        nb[i * 4] = 128; nb[i * 4 + 1] = 128; nb[i * 4 + 2] = 255;
      }
    }
  }
  return { w: tw, h: th, a, n: nb };
};
// 调试：把烘焙结果画到 2D 画布（放大）
Pix.toCanvas = function (img, scale, which) {
  const c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
  const id = new ImageData(new Uint8ClampedArray(which === 'n' ? img.n : img.a), img.w, img.h);
  if (which === 'n') for (let i = 3; i < id.data.length; i += 4) id.data[i] = img.a[i];
  c.getContext('2d').putImageData(id, 0, 0);
  if (!scale || scale === 1) return c;
  const o = document.createElement('canvas'); o.width = img.w * scale; o.height = img.h * scale;
  const g = o.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, o.width, o.height);
  return o;
};
})(window.SF = window.SF || {});
