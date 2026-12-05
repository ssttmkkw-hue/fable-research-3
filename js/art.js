/* 程序化像素美术：角色 / 敌人 / Boss / 掉落 / 道具。
 * 约定：1 像素 = 1 世界单位；局部坐标原点在脚底中心，y 向上为负，默认朝右。 */
(function (SF) {
'use strict';
const Pix = SF.Pix, TAU = Math.PI * 2;
const Art = SF.Art = {};
const defs = {}, baked = {};
const SKIN_HEX = '#f4c9a4', SKIN_O = { shift: 0.35, sat: 0.3, contrast: 0.75 };
const INK = '#221630', BONE = '#e6e0cc', STEEL = '#9aa6b8', WOOD = '#8a5a34', GOLD = '#f2c23c';

// 注册：draw(p, f, nf) 在画布 p 上画第 f 帧
function def(name, w, h, ox, oy, nf, draw, opt) { defs[name] = { w, h, ox, oy, nf, draw, opt: opt || {} }; }
Art.def = def;
Art.has = name => !!defs[name];
// 取得烘焙结果：{w,h,ox,oy,nf,frames:[{w,h,a,n}]}
Art.get = function (name) {
  let b = baked[name];
  if (b) return b;
  const d = defs[name];
  if (!d) return null;
  b = baked[name] = { name, w: d.w, h: d.h, ox: d.ox, oy: d.oy, nf: d.nf, fps: d.opt.fps || 8, frames: [] };
  for (let f = 0; f < d.nf; f++) {
    const p = Pix.canvas(d.w, d.h, 17 + name.length * 31);
    p.ox = d.ox; p.oy = d.oy;
    d.draw(p, f, d.nf);
    b.frames.push(p.bake(d.opt));
  }
  return b;
};
Art.names = () => Object.keys(defs);
Art.clear = () => { for (const k in baked) delete baked[k]; };

/* ======================= 英雄 ======================= */
const HATS = {
  wizard(p, c1, c2, hy) { // 尖顶巫师帽
    const m = p.mat(c1, { contrast: 1.1 });
    p.next(); p.poly([-7, hy - 3, 7, hy - 3, 4, hy - 6, 1, hy - 14, -3, hy - 10, -4, hy - 6], m, { round: 0.7 });
    p.cap(-8, hy - 2.5, 8, hy - 2.5, 1.4, m); p.rect(-4, hy - 6, 9, 1, p.mat(GOLD), { tone: 4 });
    p.dot(1, hy - 15, p.mat('#fff2a8'), 5, 1);
  },
  helm(p, c1, c2, hy) { // 钢盔 + 红缨
    const m = p.mat(c1, { gloss: 0.12 });
    p.next(); p.ball(0.5, hy - 2.5, 6.6, 5.6, m); p.rect(-6, hy - 1, 13, 4, m, { n: [0.2, 0.2, 1] });
    p.rect(1, hy, 6, 2, p.mat(INK), { tone: 1 }); p.dot(3, hy, p.mat('#9fe6ff'), 5, 0.8); p.dot(5, hy, p.mat('#9fe6ff'), 5, 0.8);
    p.cap(-1, hy - 8, -6, hy - 11, 1.6, p.mat('#d8443a')); p.cap(-6, hy - 11, -8, hy - 7, 1.2, p.mat('#d8443a'));
  },
  hood(p, c1, c2, hy) { // 兜帽
    const m = p.mat(c1);
    p.next(); p.ball(-0.5, hy - 1.5, 7, 6.6, m); p.poly([-7, hy - 2, -3, hy - 10, 2, hy - 7], m, { round: 0.6 });
    p.ball(1.5, hy + 0.5, 4.6, 4.4, p.mat(SKIN_HEX, SKIN_O), { flat: 0.5 }); eyes(p, hy);
    p.rect(-3, hy - 4, 8, 1, p.mat(c2), { tone: 1 });
  },
  ice(p, c1, c2, hy) { // 白发 + 冰晶头饰
    const m = p.mat('#e8f4ff');
    p.next(); p.ball(-0.8, hy - 3.7, 6.6, 3.7, m); p.cap(-5.2, hy - 1, -6, hy + 6, 2, m); p.cap(-3.6, hy + 1, -4, hy + 5, 1.3, m);
    const k = p.mat(c1, { gloss: 0.3 });
    p.poly([0, hy - 6, 2, hy - 12, 4, hy - 6], k, { n: [-0.3, -0.5, 0.8], em: 0.5 }); p.poly([-4, hy - 6, -3, hy - 10, -1, hy - 6], k, { n: [-0.5, -0.3, 0.8], em: 0.4 });
  },
  spark(p, c1, c2, hy) { // 刺猬黄发
    const m = p.mat(c1);
    p.next(); for (const [x, y] of [[-5, -8], [-1, -10], [3, -9], [-7, -5], [6, -7]]) p.poly([x - 2, hy - 3, x, hy + y, x + 2, hy - 3], m, { round: 0.5 });
    p.ball(-0.5, hy - 3.7, 6.5, 3.7, m);
    p.dot(4, hy - 10, p.mat('#fffbd0'), 5, 1);
  },
  alch(p, c1, c2, hy) { // 护目镜 + 绿色乱发
    const m = p.mat(c1);
    p.next(); p.ball(-1, hy - 4, 6.4, 3.4, m); p.ball(-4, hy - 6.5, 2.4, 2.4, m); p.ball(2, hy - 7.5, 2.2, 2.2, m);
    p.rect(-6, hy - 2, 13, 1, p.mat('#5a4030'), { tone: 2 }); p.rect(0, hy - 3, 6, 3, p.mat('#5a4030'), { tone: 1 }); p.rect(1, hy - 2, 4, 1, p.mat('#ffd24a'), { tone: 5, em: 0.5 });
  },
  halo(p, c1, c2, hy) { // 金发 + 光环
    const m = p.mat('#f6dc7a');
    p.next(); p.ball(-0.8, hy - 3.7, 6.5, 3.7, m); p.cap(-5.3, hy - 1, -5.8, hy + 5, 1.8, m);
    const g = p.mat('#fff3b0');
    for (let x = -4; x <= 5; x++) p.dot(x, hy - 10 - (x === -4 || x === 5 ? -1 : 0), g, 5, 1);
    p.dot(-3, hy - 8, g, 4, 1); p.dot(4, hy - 8, g, 4, 1);
  },
  flame(p, c1, c2, hy, f) { // 火焰头发（自发光）
    const m = p.mat(c1), y2 = p.mat('#ffd24a');
    p.next(); p.ball(-0.5, hy - 3.8, 6.3, 3.6, m, { em: 0.5 });
    const w = [0, 1, 0, -1][f % 4];
    for (const [x, y, ww] of [[-4, -9, 2.2], [0, -12, 2.6], [4, -9, 2]]) p.poly([x - ww, hy - 4, x + w, hy + y, x + ww, hy - 4], m, { round: 0.5, em: 0.7 });
    p.poly([-2, hy - 5, 0 + w, hy - 9, 2, hy - 5], y2, { em: 1, tone: 5 });
  }
};
function eyes(p, hy) { const k = p.mat(INK); p.dot(1, hy, k, 0); p.dot(1, hy + 1, k, 0); p.dot(4, hy, k, 0); p.dot(4, hy + 1, k, 0); }
function hero(p, ch, f, moving) {
  const c1 = ch.c1, c2 = ch.c2;
  const ph = f / (moving ? 6 : 4) * TAU;
  const bob = moving ? ([0, -1, 0, 0, -1, 0][f]) : (f >= 2 ? 1 : 0);
  const sw = moving ? Math.sin(ph) * 3.2 : 0;
  const pants = p.mat(Pix.shadeHex(c2, -0.35)), boot = p.mat('#4a3528');
  // 披风（身后）
  p.poly([-3, -15 + bob, -8 - (moving ? 1.5 : 0), -4 + bob, -2, -4 + bob], p.mat(c2), { round: 0.5 });
  p.next();
  // 腿
  p.cap(-2, -6, -2 + sw, -1 - Math.max(0, -Math.cos(ph)) * (moving ? 2 : 0), 1.7, pants); p.rect(-4 + sw, -2 - (moving && Math.cos(ph) < -0.3 ? 2 : 0), 4, 2, boot, { n: [0, -0.3, 1] });
  p.cap(2, -6, 2 - sw, -1 - Math.max(0, Math.cos(ph)) * (moving ? 2 : 0), 1.7, pants); p.rect(0 - sw, -2 - (moving && Math.cos(ph) > 0.3 ? 2 : 0), 4, 2, boot, { n: [0, -0.3, 1] });
  p.next();
  // 身体
  const body = p.mat(c1);
  p.ball(0, -10 + bob, 5.6, 5.8, body); p.rect(-5, -7 + bob, 11, 1, p.mat(c2), { tone: 1 }); p.dot(1, -7 + bob, p.mat(GOLD), 4);
  // 手臂
  p.next(); p.cap(3, -11 + bob, 5 + sw * 0.4, -8 + bob, 1.6, body); p.ball(5.5 + sw * 0.4, -7.5 + bob, 1.5, 1.5, p.mat(SKIN_HEX, SKIN_O));
  // 头
  p.next(); const hy = -18 + bob;
  if (ch.hat !== 'hood') { p.ball(0.5, hy, 6, 5.6, p.mat(SKIN_HEX, SKIN_O)); eyes(p, hy); p.dot(-2, hy + 2, p.mat('#e08a80'), 3); }
  (HATS[ch.hat] || HATS.wizard)(p, c1, c2, hy, f);
}
Art.heroName = (id, moving) => 'h:' + id + (moving ? ':r' : ':i');
function ensureHero(id) {
  const ch = SF.CHARS[id];
  if (defs['h:' + id + ':r']) return;
  def('h:' + id + ':r', 30, 38, 15, 35, 6, (p, f) => hero(p, ch, f, true), { fps: 11 });
  def('h:' + id + ':i', 30, 38, 15, 35, 4, (p, f) => hero(p, ch, f, false), { fps: 3 });
}
Art.hero = function (id, moving) { ensureHero(id); return Art.get(Art.heroName(id, moving)); };

// 手持武器（握点在原点，指向右）
def('wp:staff', 26, 11, 5, 5, 2, (p, f) => {
  p.cap(-3, 0, 14, 0, 1, p.mat(WOOD)); p.ball(17, 0, 3.2, 3.2, p.mat('#8fe0ff', { gloss: 0.3 }), { em: 0.8 });
  p.dot(16, -1, p.mat('#ffffff'), 5, 1); p.cap(13, -2, 15, -3.5, 0.8, p.mat(GOLD)); p.cap(13, 2, 15, 3.5, 0.8, p.mat(GOLD));
  if (f) p.dot(19, -3, p.mat('#ffffff'), 5, 1);
});
def('wp:sword', 28, 11, 5, 5, 1, (p) => {
  p.rect(-3, -1, 5, 2, p.mat(WOOD), { bev: 1 }); p.rect(2, -4, 2, 8, p.mat(GOLD), { bev: 1 });
  p.poly([4, -2.5, 19, -2, 22, 0, 19, 2, 4, 2.5], p.mat('#dfe8f4', { gloss: 0.25 }), { n: [0, -0.5, 0.85] });
  p.line(5, 0, 19, 0, p.mat('#8a98b0'), 2);
});
def('wp:bow', 16, 25, 5, 12, 1, (p) => {
  const m = p.mat('#a8703c');
  for (let i = -10; i <= 10; i++) { const x = 6 - (i * i) / 22; p.rect(Math.round(x), i, 2, 1, m, { n: [0.5, i / 12, 0.8] }); }
  p.line(2, -10, 2, 10, p.mat('#e8e0d0'), 4);
  p.line(0, 0, 9, 0, p.mat(WOOD), 3); p.dot(9, 0, p.mat(STEEL), 5); p.dot(10, 0, p.mat(STEEL), 5);
});
def('wp:flask', 16, 13, 4, 7, 1, (p) => {
  p.ball(7, 0, 4.5, 4.5, p.mat('#7ed44a', { gloss: 0.3 }), { em: 0.4 }); p.rect(1, -1.5, 4, 3, p.mat('#cfe8e0'), { bev: 1 }); p.rect(-1, -2, 2, 4, p.mat(WOOD), { bev: 1 });
  p.dot(6, -2, p.mat('#ffffff'), 5, 1);
});

def('fx:axe', 20, 20, 10, 10, 1, (p) => {
  p.cap(-6, 6, 4, -4, 1.2, p.mat(WOOD)); p.poly([1, -8, 8, -6, 7, 1, 3, -2], p.mat('#d0d8e6', { gloss: 0.25 }), { n: [0.3, -0.5, 0.8] }); p.line(6, -6, 7, 0, p.mat('#ffffff'), 5);
});
const HERO_WP = { aileen: 'staff', kane: 'sword', vera: 'bow', yuki: 'staff', sael: 'staff', rock: 'flask', odin: 'sword', ignis: 'staff' };
SF.heroWeapon = id => HERO_WP[id] || 'staff';

/* ======================= 敌人（按体型参数化） ======================= */
// 每个体型：box(r) → [w,h,ox,oy]；draw(p, s, c1, c2, f, nf)，s = r/12
const SHAPES = {};
function shape(name, nf, fps, box, draw) { SHAPES[name] = { nf, fps, box, draw }; }
const B = (hw, up, down) => r => { const s = r / 12; return [Math.ceil(hw * s) * 2 + 4, Math.ceil(up * s + (down || 1) * s) + 4, Math.ceil(hw * s) + 2, Math.ceil(up * s) + 2]; };
function eyePair(p, x, y, s, col, em) { const m = p.mat(col || INK), e = Math.max(1, Math.round(s)); for (const dx of [0, Math.max(2, Math.round(3 * s))]) for (let i = 0; i < e; i++) for (let j = 0; j < e + (s < 1.4 ? 1 : 0); j++) p.dot(x + dx + i, y + j, m, col ? 5 : 0, em || 0); }

shape('slime', 4, 6, B(13, 18, 2), (p, s, c1, c2, f) => {
  const q = [0, 0.1, 0, -0.08][f], rx = 11.5 * s * (1 + q), ry = 9.5 * s * (1 - q);
  p.clipY = 0;
  p.ball(0, -ry * 0.78, rx, ry, p.mat(c1, { gloss: 0.1 }));
  p.ball(-1 * s, -ry * 0.6, rx * 0.55, ry * 0.5, p.mat(Pix.shadeHex(c1, -0.18)), { over: 1, flat: 2 });
  p.ball(-rx * 0.45, -ry * 1.3, 2.2 * s, 1.4 * s, p.mat('#ffffff'), { tone: 5, over: 1 });
  const ey = Math.round(-ry * 0.82), er = Math.max(1.3, 1.5 * s);
  for (const ex of [1.5 * s, 6 * s]) { p.ball(ex, ey, er, er * 1.25, p.mat(INK), { tone: 0 }); p.dot(Math.floor(ex - 0.5), Math.floor(ey - er * 0.6), p.mat('#ffffff'), 5); }
});
shape('crownSlime', 4, 5, B(13, 24, 2), (p, s, c1, c2, f) => {
  SHAPES.slime.draw(p, s, c1, c2, f); p.clipY = 1e9;
  const q = [0, 0.1, 0, -0.08][f], top = -9.5 * s * (1 - q) * 1.72, g = p.mat(GOLD, { gloss: 0.2 });
  p.next(); p.rect(-5 * s, top - 1 * s, 10 * s, 3 * s, g, { bev: 1 });
  for (const x of [-4.5, 0, 4.5]) p.poly([(x - 1.6) * s, top - 1 * s, x * s, top - 5 * s, (x + 1.6) * s, top - 1 * s], g, { round: 0.5 });
  p.ball(0, top + 0.5 * s, 1.2 * s, 1.2 * s, p.mat('#ff4a6a'), { em: 0.8 });
});
shape('bat', 4, 12, B(15, 26, 0), (p, s, c1, c2, f) => {
  const up = [-7, -2, 5, -1][f] * s, y = -15 * s, w = p.mat(Pix.shadeHex(c1, -0.2));
  for (const d of [-1, 1]) { p.poly([d * 3 * s, y - 2 * s, d * 13 * s, y + up - 3 * s, d * 12 * s, y + up + 4 * s, d * 8 * s, y + up * 0.5 + 2 * s, d * 5 * s, y + 4 * s], w, { n: [d * 0.4, -0.3, 0.8] }); }
  p.next(); p.ball(0, y, 5 * s, 5.4 * s, p.mat(c1));
  p.poly([-4 * s, y - 4 * s, -3 * s, y - 9 * s, -1 * s, y - 4 * s], p.mat(c1), { round: 0.4 }); p.poly([1 * s, y - 4 * s, 3 * s, y - 9 * s, 4 * s, y - 4 * s], p.mat(c1), { round: 0.4 });
  eyePair(p, Math.round(-2 * s), Math.round(y - 1 * s), s, '#ffe24a', 0.9);
  p.dot(-1, Math.round(y + 3 * s), p.mat('#ffffff'), 5); p.dot(1, Math.round(y + 3 * s), p.mat('#ffffff'), 5);
});
function legs(p, s, f, col, spread, len, th) {
  const ph = f / 4 * TAU, sw = Math.sin(ph) * 2.6 * s, m = p.mat(col);
  p.cap(-spread * s, -len * s, -spread * s + sw, -0.5 - Math.max(0, -Math.cos(ph)) * 2 * s, th * s, m);
  p.cap(spread * s, -len * s, spread * s - sw, -0.5 - Math.max(0, Math.cos(ph)) * 2 * s, th * s, m);
}
shape('skeleton', 4, 8, B(11, 30, 1), (p, s, c1, c2, f) => {
  const b = p.mat(c1), bob = (f % 2) ? -1 : 0, dk = p.mat(INK);
  legs(p, s, f, c1, 2.2, 8, 1.1); p.next();
  p.cap(0, -9 * s + bob, 0, -16 * s + bob, 1.2 * s, b);
  for (let i = 0; i < 3; i++) p.cap(-3.5 * s, (-10.5 - i * 2.2) * s + bob, 3.5 * s, (-10.5 - i * 2.2) * s + bob, 0.9 * s, b);
  const sw = Math.sin(f / 4 * TAU) * 2 * s;
  p.cap(-4.5 * s, -15 * s + bob, -6.5 * s - sw, -9 * s + bob, 1 * s, b); p.cap(4.5 * s, -15 * s + bob, 7 * s + sw, -10 * s + bob, 1 * s, b);
  p.cap(7 * s + sw, -10 * s + bob, 10 * s + sw, -17 * s + bob, 0.9 * s, p.mat(c2 && c2[0] === '#' ? STEEL : STEEL)); // 骨刀
  p.next(); const hy = -21.5 * s + bob;
  p.ball(0.5 * s, hy, 5.4 * s, 5 * s, b); p.rect(-2 * s, hy + 3.5 * s, 5 * s, 2 * s, b, { bev: 1 });
  p.ball(-0.8 * s, hy + 0.3 * s, 1.5 * s, 1.7 * s, dk, { tone: 0 }); p.ball(3.3 * s, hy + 0.3 * s, 1.5 * s, 1.7 * s, dk, { tone: 0 });
  p.dot(Math.round(-0.8 * s), Math.round(hy + 0.3 * s), p.mat(c2), 5, 1); p.dot(Math.round(3.3 * s), Math.round(hy + 0.3 * s), p.mat(c2), 5, 1);
  p.line(-1 * s, hy + 4.5 * s, 3 * s, hy + 4.5 * s, dk, 1);
});
shape('orc', 4, 7, B(14, 26, 1), (p, s, c1, c2, f) => {
  const bob = (f % 2) ? -1 : 0, sk = p.mat(c1), sw = Math.sin(f / 4 * TAU) * 2 * s;
  legs(p, s, f, Pix.shadeHex(c1, -0.3), 3.5, 6, 2.2); p.next();
  // 木棒（身后手）
  p.cap(-8 * s - sw, -9 * s + bob, -11 * s - sw, -20 * s + bob, 1.4 * s, p.mat(WOOD), { r1: 2.6 * s });
  p.next(); p.ball(0, -11 * s + bob, 8.5 * s, 7.5 * s, sk);
  p.rect(-7 * s, -7.5 * s + bob, 14 * s, 2 * s, p.mat('#5a3a24'), { n: [0, 0.3, 1] }); p.ball(0, -6.5 * s + bob, 1.6 * s, 1.6 * s, p.mat(GOLD));
  p.ball(-7 * s, -15 * s + bob, 3.2 * s, 3.2 * s, p.mat(STEEL, { gloss: 0.2 })); p.poly([-9 * s, -17 * s + bob, -8 * s, -21 * s + bob, -6 * s, -17.5 * s + bob], p.mat(BONE), { round: 0.4 });
  p.next(); p.cap(7 * s, -13 * s + bob, 9 * s + sw, -7 * s + bob, 2.4 * s, sk);
  p.next(); const hy = -19.5 * s + bob;
  p.ball(1.5 * s, hy, 5.2 * s, 4.6 * s, sk); p.rect(-1 * s, hy + 1.5 * s, 7 * s, 3 * s, sk, { bev: 1 });
  eyePair(p, Math.round(1 * s), Math.round(hy - 1 * s), s * 0.8, c2, 0.8);
  p.poly([0, hy + 4 * s, 0.8 * s, hy + 1 * s, 1.8 * s, hy + 4 * s], p.mat(BONE), { tone: 5 }); p.poly([4 * s, hy + 4 * s, 4.8 * s, hy + 1 * s, 5.8 * s, hy + 4 * s], p.mat(BONE), { tone: 5 });
});
shape('archer', 4, 8, B(11, 28, 1), (p, s, c1, c2, f) => {
  const bob = (f % 2) ? -1 : 0, m = p.mat(c1);
  legs(p, s, f, Pix.shadeHex(c1, -0.4), 2, 7, 1.5); p.next();
  p.poly([-4 * s, -16 * s + bob, -7 * s, -4 * s + bob, 0, -5 * s + bob], p.mat(Pix.shadeHex(c1, -0.25)), { round: 0.5 });
  p.ball(0, -10.5 * s + bob, 4.8 * s, 5.6 * s, m);
  p.next(); const hy = -19 * s + bob;
  p.ball(0, hy, 5.2 * s, 5 * s, m); p.poly([-5 * s, hy - 1 * s, -2 * s, hy - 8 * s, 2 * s, hy - 4 * s], m, { round: 0.6 });
  p.ball(1.5 * s, hy + 1 * s, 3.3 * s, 3 * s, p.mat('#2a1e30'), { flat: 1 }); eyePair(p, Math.round(0.5 * s), Math.round(hy + 0.5 * s), s * 0.8, c2, 0.9);
  // 弓
  p.next(); const bm = p.mat('#a8703c');
  for (let i = -7; i <= 7; i++) p.dot(Math.round((8 - i * i / 14) * s), Math.round((-11 + i) * s + bob), bm, 3);
  p.line(6.5 * s, -18 * s + bob, 6.5 * s, -4 * s + bob, p.mat('#e8e0d0'), 4);
  p.cap(4 * s, -12 * s + bob, 7 * s, -11 * s + bob, 1.3 * s, m);
});
shape('bomber', 4, 10, B(11, 24, 1), (p, s, c1, c2, f) => {
  const bob = (f % 2) ? -1 : 0;
  legs(p, s, f, '#3a2a30', 2.5, 4, 1.3); p.next();
  p.ball(0, -10 * s + bob, 8 * s, 8 * s, p.mat(c1, { gloss: 0.2 }));
  p.ball(-3 * s, -14 * s + bob, 2 * s, 1.4 * s, p.mat('#ffffff'), { tone: 5, over: 1 });
  p.rect(-2 * s, -19.5 * s + bob, 4 * s, 2.5 * s, p.mat(STEEL), { bev: 1 });
  p.cap(0, -19 * s + bob, 3 * s, -22 * s + bob, 0.8 * s, p.mat('#c8a070'));
  const sp = p.mat('#fff2a0'); p.ball(3.5 * s, -22.5 * s + bob, (1.5 + (f % 2) * 0.8) * s, (1.5 + (f % 2) * 0.8) * s, sp, { tone: 5, em: 1 });
  if (f % 2) { p.dot(Math.round(5.5 * s), Math.round(-24.5 * s + bob), p.mat('#ff8a2a'), 5, 1); p.dot(Math.round(1.5 * s), Math.round(-24 * s + bob), p.mat('#ff8a2a'), 5, 1); }
  eyePair(p, Math.round(0), Math.round(-11 * s + bob), s, '#ffffff', 0.6);
  p.line(-1 * s, -7 * s + bob, 4 * s, -7 * s + bob, p.mat(INK), 0);
});
shape('golem', 4, 5, B(14, 27, 1), (p, s, c1, c2, f) => {
  const bob = (f % 2) ? -1 : 0, m = p.mat(c1, { tex: 0.1 }), dk = p.mat(Pix.shadeHex(c1, -0.25), { tex: 0.1 }), sw = Math.sin(f / 4 * TAU) * 1.5 * s;
  p.rect(-6 * s + sw, -5 * s, 5 * s, 5 * s, dk, { bev: 1.5 * s }); p.rect(1 * s - sw, -5 * s, 5 * s, 5 * s, dk, { bev: 1.5 * s }); p.next();
  p.ball(0, -12 * s + bob, 9 * s, 8 * s, m); p.rect(-6 * s, -18 * s + bob, 12 * s, 9 * s, m, { bev: 2 * s });
  p.next(); p.ball(-10 * s, -14 * s + bob, 4.2 * s, 4.6 * s, m); p.ball(10 * s, -14 * s + bob, 4.2 * s, 4.6 * s, m);
  p.cap(-10.5 * s, -11 * s + bob, -11 * s - sw, -4 * s + bob, 2.8 * s, dk); p.cap(10.5 * s, -11 * s + bob, 11 * s + sw, -4 * s + bob, 2.8 * s, dk);
  p.next(); p.rect(-3.5 * s, -23 * s + bob, 8 * s, 6 * s, m, { bev: 1.5 * s });
  const e = p.mat(c2); p.rect(-1 * s, -21 * s + bob, 5 * s, 2 * s, e, { tone: 5, em: 1 });
  p.line(-3 * s, -12 * s + bob, 0, -9 * s + bob, e, 4, 0.7); p.line(0, -9 * s + bob, 3 * s, -11 * s + bob, e, 4, 0.7);
});
shape('mage', 4, 6, B(11, 31, 1), (p, s, c1, c2, f) => {
  const bob = [0, -1, -2, -1][f], m = p.mat(c1), dk = p.mat(Pix.shadeHex(c1, -0.3));
  p.poly([-6.5 * s, -1, -4 * s, -14 * s + bob, 4 * s, -14 * s + bob, 6.5 * s, -1], m, { round: 0.8 });
  p.rect(-6 * s, -2.5, 12 * s, 2, dk, { n: [0, 0.4, 1] });
  p.next(); const hy = -18 * s + bob;
  p.ball(0.5 * s, hy, 4.6 * s, 4.4 * s, p.mat('#2a1e30'), { flat: 1 }); eyePair(p, Math.round(0), Math.round(hy), s * 0.8, c2, 1);
  p.next(); p.poly([-7 * s, hy - 2 * s, 7 * s, hy - 2 * s, 3 * s, hy - 5 * s, 0, hy - 12 * s, -3.5 * s, hy - 5 * s], m, { round: 0.7 });
  p.cap(-7.5 * s, hy - 1.5 * s, 7.5 * s, hy - 1.5 * s, 1.2 * s, dk);
  p.next(); p.cap(8 * s, -2, 8 * s, -22 * s + bob, 0.9 * s, p.mat(WOOD)); p.ball(8 * s, -24 * s + bob, 2.6 * s, 2.6 * s, p.mat(c2, { gloss: 0.3 }), { em: 0.9 });
  p.cap(4 * s, -11 * s + bob, 8 * s, -12 * s + bob, 1.4 * s, m);
});
shape('charger', 4, 10, B(15, 21, 1), (p, s, c1, c2, f) => {
  const ph = f / 4 * TAU, m = p.mat(c1, { tex: 0.1 }), dk = p.mat(Pix.shadeHex(c1, -0.3)), bob = (f % 2) ? -1 : 0;
  for (const [x, o] of [[-7, 0], [-3, Math.PI], [5, Math.PI], [8, 0]]) p.cap(x * s, -6 * s, x * s + Math.sin(ph + o) * 2.5 * s, -0.5 - Math.max(0, Math.cos(ph + o)) * 2 * s, 1.6 * s, dk);
  p.next(); p.ball(-1 * s, -10 * s + bob, 10 * s, 7 * s, m);
  for (let i = 0; i < 4; i++) p.poly([(-8 + i * 3.4) * s, -15.5 * s + bob, (-6.5 + i * 3.4) * s, -19.5 * s + bob, (-5 + i * 3.4) * s, -15.5 * s + bob], dk, { round: 0.4 });
  p.cap(-11 * s, -11 * s + bob, -13.5 * s, -14 * s + bob, 0.8 * s, dk);
  p.next(); p.ball(8.5 * s, -9 * s + bob, 5.5 * s, 5 * s, m); p.ball(12.5 * s, -7.5 * s + bob, 2.6 * s, 2.4 * s, p.mat(Pix.shadeHex(c1, 0.25)));
  p.poly([10 * s, -6 * s + bob, 13.5 * s, -11 * s + bob, 12.5 * s, -5.5 * s + bob], p.mat(BONE), { tone: 5 });
  p.poly([5 * s, -13 * s + bob, 4 * s, -17 * s + bob, 7.5 * s, -13.5 * s + bob], dk, { round: 0.4 });
  eyePair(p, Math.round(8 * s), Math.round(-11 * s + bob), s * 0.7, c2, 1);
});
shape('ghost', 4, 6, B(11, 30, 0), (p, s, c1, c2, f) => {
  const bob = [0, -1, -2, -1][f] * s, m = p.mat(c1, { gloss: 0.1 }), y = -17 * s + bob;
  p.ball(0, y, 8 * s, 8 * s, m, { em: 0.15 }); p.rect(-8 * s, y, 16 * s, 8 * s, m, { n: [0, 0.2, 1], em: 0.15 });
  for (let i = 0; i < 4; i++) p.ball((-6 + i * 4 + ((f + i) % 2 ? 0.6 : -0.6)) * s, y + 8.5 * s + ((i + f) % 2) * 1.5 * s, 2.1 * s, 2.6 * s, m, { em: 0.15 });
  p.ball(-1.5 * s, y - 1 * s, 1.8 * s, 2.4 * s, p.mat(INK), { tone: 0 }); p.ball(3.5 * s, y - 1 * s, 1.8 * s, 2.4 * s, p.mat(INK), { tone: 0 });
  p.dot(Math.round(-1.5 * s), Math.round(y - 1 * s), p.mat(c2), 5, 1); p.dot(Math.round(3.5 * s), Math.round(y - 1 * s), p.mat(c2), 5, 1);
  p.ball(1 * s, y + 3.5 * s, 1.3 * s, 1.6 * s, p.mat(INK), { tone: 0 });
});
shape('robot', 4, 8, B(11, 27, 1), (p, s, c1, c2, f) => {
  const bob = (f % 2) ? -1 : 0, m = p.mat(c1, { gloss: 0.15 }), dk = p.mat(Pix.shadeHex(c1, -0.35));
  legs(p, s, f, Pix.shadeHex(c1, -0.4), 3, 6, 1.6); p.next();
  p.rect(-6 * s, -15 * s + bob, 12 * s, 10 * s, m, { bev: 2 * s }); p.rect(-3 * s, -12 * s + bob, 6 * s, 4 * s, dk, { n: [0, 0, 1] });
  p.dot(Math.round(-1 * s), Math.round(-11 * s + bob), p.mat(c2), 5, 1); p.dot(Math.round(1 * s), Math.round(-10 * s + bob), p.mat('#ff5a4a'), 5, 1);
  p.cap(-7.5 * s, -13 * s + bob, -8.5 * s, -6 * s + bob, 1.5 * s, dk); p.cap(7.5 * s, -13 * s + bob, 9 * s, -7 * s + bob, 1.5 * s, dk);
  p.next(); p.rect(-4.5 * s, -22 * s + bob, 9 * s, 7 * s, m, { bev: 1.5 * s });
  p.rect(-2.5 * s, -20 * s + bob, 7 * s, 2.4 * s, p.mat(c2), { tone: 5, em: 1 });
  p.line(0, -22 * s + bob, 0, -25 * s + bob, dk, 2); p.dot(0, Math.round(-26 * s + bob), p.mat('#ff5a4a'), 5, f % 2 ? 1 : 0.3);
});
shape('edrone', 4, 14, B(12, 26, 0), (p, s, c1, c2, f) => {
  const y = -16 * s + [0, -1, 0, 1][f], m = p.mat(c1, { gloss: 0.2 });
  p.ball(0, y, 8 * s, 5 * s, m); p.ball(0, y - 2.5 * s, 4.5 * s, 3.4 * s, p.mat(Pix.shadeHex(c1, 0.2), { gloss: 0.3 }));
  p.ball(2 * s, y + 0.5 * s, 2.4 * s, 2.4 * s, p.mat(c2), { tone: 5, em: 1 });
  const bl = p.mat('#d8e0ea'); const L = (f % 2 ? 10 : 5) * s;
  p.line(-L, y - 6.5 * s, L, y - 6.5 * s, bl, 4); p.line(0, y - 6 * s, 0, y - 4 * s, p.mat(INK), 1);
  p.cap(-5 * s, y + 4 * s, -6 * s, y + 7 * s, 0.8 * s, m); p.cap(5 * s, y + 4 * s, 6 * s, y + 7 * s, 0.8 * s, m);
});

/* ---------- 精心设计的三个机制 Boss ---------- */
// 装甲巨兽：正面厚甲，背部有发光核心（弱点）。r≈40
shape('beast', 4, 8, B(15, 23, 1), (p, s, c1, c2, f, nf, st) => {
  const ph = f / 4 * TAU, bob = (f % 2) ? -0.5 * s : 0;
  const hide = p.mat(c1, { tex: 0.12 }), dk = p.mat(Pix.shadeHex(c1, -0.32), { tex: 0.1 }), arm = p.mat('#66708a', { gloss: 0.1, tex: 0.06, contrast: 1.15 }), armD = p.mat('#3d4458', { tex: 0.05 }), trim = p.mat('#c9973a', { gloss: 0.15 });
  for (const [x, o] of [[-8, 0], [-4.5, Math.PI], [4, Math.PI], [7.5, 0]]) { p.cap(x * s, -6 * s, x * s + Math.sin(ph + o) * 1.8 * s, -1.2 * s - Math.max(0, Math.cos(ph + o)) * 1.4 * s, 2 * s, dk); p.rect((x - 2) * s + Math.sin(ph + o) * 1.8 * s, -1.6 * s, 4 * s, 1.6 * s, armD, { bev: 1 }); }
  p.next(); p.ball(-2 * s, -10.5 * s + bob, 11 * s, 7.6 * s, hide);
  // 背部核心（弱点）
  p.next(); p.ball(-8.5 * s, -12 * s + bob, 3.6 * s, 3.6 * s, armD); p.ball(-8.5 * s, -12 * s + bob, 2.6 * s, 2.6 * s, p.mat(c2, { gloss: 0.3 }), { em: 1, tone: st === 'open' ? 5 : 4 });
  p.dot(Math.round(-9.5 * s), Math.round(-13 * s + bob), p.mat('#ffffff'), 5, 1);
  // 鬃毛
  for (let i = 0; i < 4; i++) p.poly([(-5.5 + i * 2.8) * s, -16.5 * s + bob, (-4.2 + i * 2.8) * s, -20.5 * s + bob, (-2.8 + i * 2.8) * s, -16.8 * s + bob], dk, { round: 0.4 });
  // 肩甲与头甲（正面护甲）
  p.next(); p.ball(4.5 * s, -12.5 * s + bob, 6 * s, 6.4 * s, arm); p.rect(1 * s, -9 * s + bob, 8 * s, 3 * s, armD, { bev: 1 });
  for (const [x, y] of [[2.5, -17], [6.5, -16.5], [0.5, -13]]) p.ball(x * s, y * s + bob, 0.9 * s, 0.9 * s, trim);
  p.rect(1 * s, -9.4 * s + bob, 8 * s, 0.8 * s, trim);
  p.next(); p.ball(10 * s, -8.5 * s + bob, 5 * s, 5 * s, arm); p.rect(8 * s, -6 * s + bob, 6.5 * s, 3 * s, hide, { bev: 1 });
  p.poly([11 * s, -5 * s + bob, 15 * s, -10.5 * s + bob, 13.5 * s, -4 * s + bob], p.mat(BONE), { tone: 5 });
  p.poly([8.5 * s, -5 * s + bob, 11.5 * s, -9 * s + bob, 10.5 * s, -4 * s + bob], p.mat(BONE), { tone: 4 });
  p.poly([8 * s, -13 * s + bob, 9.5 * s, -18 * s + bob, 11.5 * s, -12.5 * s + bob], armD, { round: 0.4 });
  p.rect(9.5 * s, -10 * s + bob, 3 * s, 1.2 * s, p.mat(c2), { tone: 5, em: 1 });
}, );
// 雷霆机关：悬浮的古代机械，线圈 + 中央雷核
shape('engine', 4, 8, B(14, 30, 0), (p, s, c1, c2, f, nf, st) => {
  const y = -15 * s + [0, -0.6, -1, -0.6][f] * s, m = p.mat(c1, { gloss: 0.15, tex: 0.06 }), dk = p.mat(Pix.shadeHex(c1, -0.35), { tex: 0.06 }), br = p.mat('#c9973a', { gloss: 0.2 }), core = p.mat(c2, { gloss: 0.3 });
  // 下方推进环
  p.ball(0, y + 9.5 * s, 6 * s, 2.2 * s, dk); p.ball(0, y + 10 * s, 3.5 * s, 1.2 * s, core, { em: 1, tone: 5 });
  p.next(); p.poly([-11 * s, y - 3 * s, -8 * s, y - 9 * s, 8 * s, y - 9 * s, 11 * s, y - 3 * s, 9 * s, y + 7 * s, -9 * s, y + 7 * s], m, { round: 0.8 });
  p.rect(-10 * s, y - 1 * s, 20 * s, 1.5 * s, br, { n: [0, -0.3, 1] }); p.rect(-9 * s, y + 5 * s, 18 * s, 1.5 * s, br, { n: [0, 0.3, 1] });
  // 雷核（护盾开启时被装甲罩住）
  p.next();
  if (st === 'shield') { p.ball(0, y + 2 * s, 4.6 * s, 4.6 * s, dk); p.line(-3 * s, y + 2 * s, 3 * s, y + 2 * s, core, 5, 1); p.line(0, y - 1 * s, 0, y + 5 * s, core, 5, 1); }
  else { p.ball(0, y + 2 * s, 4.6 * s, 4.6 * s, dk); p.ball(0, y + 2 * s, 3.5 * s, 3.5 * s, core, { em: 1, tone: 4 + (f % 2) }); p.dot(Math.round(-1 * s), Math.round(y + 1 * s), p.mat('#ffffff'), 5, 1); }
  // 两侧特斯拉线圈
  for (const d of [-1, 1]) {
    p.next(); p.cap(d * 9.5 * s, y - 9 * s, d * 10.5 * s, y - 15 * s, 1.5 * s, br);
    for (let i = 0; i < 3; i++) p.rect(d * 10 * s - 2.2 * s, y - (10.5 + i * 1.8) * s, 4.4 * s, 1 * s, dk, { n: [0, -0.4, 0.9] });
    p.ball(d * 10.8 * s, y - 16.5 * s, 2.3 * s, 2.3 * s, core, { em: 1, tone: 5 });
  }
  // 顶部眼
  p.next(); p.rect(-4 * s, y - 12 * s, 8 * s, 4 * s, dk, { bev: 1 }); p.rect(-2.5 * s, y - 11 * s, 5 * s, 1.6 * s, core, { tone: 5, em: 1 });
});
// 古树守卫：树干巨人，胸口树心（弱点），st='open' 时树皮裂开
shape('treant', 4, 4, B(16, 34, 1), (p, s, c1, c2, f, nf, st) => {
  const sway = [0, 0.5, 0, -0.5][f] * s, bark = p.mat(c1, { tex: 0.13 }), dk = p.mat(Pix.shadeHex(c1, -0.3), { tex: 0.13 }), leaf = p.mat('#3f8a3a', { tex: 0.14 }), leaf2 = p.mat('#62ae4a', { tex: 0.13 }), core = p.mat(c2, { gloss: 0.3 });
  // 根
  for (const [x, w] of [[-9, 4], [-3, 3], [4, 3.4], [9.5, 4]]) p.cap(x * s * 0.8, -4 * s, x * s, -0.8 * s, 2 * s, dk, { r1: w * 0.35 * s });
  p.next(); p.poly([-7 * s, -2 * s, -8.5 * s, -14 * s, -6 * s, -22 * s, 6 * s, -22 * s, 8.5 * s, -14 * s, 7 * s, -2 * s], bark, { round: 0.9 });
  // 树心
  p.next();
  if (st === 'open') { p.ball(0.5 * s, -11.5 * s, 4.4 * s, 5 * s, dk); p.ball(0.5 * s, -11.5 * s, 3.2 * s, 3.8 * s, core, { em: 1, tone: 5 }); p.dot(Math.round(-0.5 * s), Math.round(-13 * s), p.mat('#ffffff'), 5, 1); }
  else { p.line(0.5 * s, -15 * s, -0.5 * s, -12 * s, core, 4, 0.9); p.line(-0.5 * s, -12 * s, 1.5 * s, -9.5 * s, core, 4, 0.9); p.line(1.5 * s, -9.5 * s, 0.5 * s, -7.5 * s, core, 4, 0.9); }
  // 手臂（粗枝）
  p.next(); p.cap(-8 * s, -17 * s, -13.5 * s + sway, -9 * s, 2.4 * s, bark, { r1: 3 * s }); p.cap(8 * s, -17 * s, 13.5 * s + sway, -9 * s, 2.4 * s, bark, { r1: 3 * s });
  for (const d of [-1, 1]) for (let i = -1; i <= 1; i++) p.cap(d * 13.5 * s + sway, -8.5 * s, d * 13.5 * s + sway + i * 1.8 * s, -5.5 * s, 0.9 * s, dk);
  // 面孔
  p.next(); p.poly([-4.5 * s, -18.5 * s, -1 * s, -17 * s, -4 * s, -16.4 * s], p.mat(INK), { tone: 0 }); p.poly([5 * s, -18.5 * s, 1.6 * s, -17 * s, 4.6 * s, -16.4 * s], p.mat(INK), { tone: 0 });
  p.dot(Math.round(-3 * s), Math.round(-17.4 * s), core, 5, 1); p.dot(Math.round(3 * s), Math.round(-17.4 * s), core, 5, 1);
  // 树冠
  p.next();
  for (const [x, y, r] of [[-7, -25, 5.5], [7, -25, 5.5], [0, -28, 7], [-3, -24, 4.5], [4, -24, 4.5]]) p.ball(x * s + sway, y * s, r * s, r * 0.82 * s, leaf);
  for (const [x, y, r] of [[-2, -30, 3.5], [-8, -27, 2.6], [6, -28, 2.6]]) p.ball(x * s + sway, y * s, r * s, r * 0.8 * s, leaf2, { over: 1 });
  p.dot(Math.round(-5 * s + sway), Math.round(-26 * s), p.mat('#ff8ab0'), 5); p.dot(Math.round(5 * s + sway), Math.round(-29 * s), p.mat('#ffe08a'), 5);
});

Art.SHAPES = SHAPES;
// 敌人贴图：按 def（体型 + 配色 + 半径）；state 用于 Boss 的状态外观（如核心暴露）
Art.enemy = function (d, state) {
  const sh = SHAPES[d.shape];
  if (!sh) return null;
  const name = 'e:' + d.id + (state ? ':' + state : '');
  if (!defs[name]) {
    const bx = sh.box(d.r), s = d.r / 12;
    def(name, bx[0], bx[1], bx[2], bx[3], sh.nf, (p, f, nf) => sh.draw(p, s, d.c1, d.c2, f, nf, state), { fps: sh.fps });
  }
  return Art.get(name);
};

/* ======================= 掉落 / 物件 ======================= */
for (const [t, col] of [[0, '#4aa8ff'], [1, '#5ae08a'], [2, '#ff5a7a']]) def('gem' + t, 9 + t * 2, 11 + t * 2, 4 + t, 9 + t * 2, 2, (p, f) => {
  const r = 3 + t, m = p.mat(col, { gloss: 0.25 });
  p.poly([0, -r * 2.4, r, -r * 1.4, 0, 0, -r, -r * 1.4], m, { n: [-0.4, -0.5, 0.75], em: 0.35 });
  p.poly([0, -r * 2.4, r, -r * 1.4, 0, 0], m, { n: [0.6, 0.3, 0.7], em: 0.35 });
  p.dot(-1, Math.round(-r * 1.7) + (f ? 1 : 0), p.mat('#ffffff'), 5, 1);
}, { fps: 3 });
def('pk:coin', 9, 10, 4, 9, 4, (p, f) => {
  const w = [3.5, 2.4, 1, 2.4][f], m = p.mat(GOLD, { gloss: 0.3 });
  p.ball(0, -4, w, 3.6, m, { em: 0.25 }); if (w > 2) p.line(0, -5.5, 0, -2.5, p.mat('#b8791c'), 2, 0, { over: 1 });
}, { fps: 9 });
def('pk:heart', 13, 12, 6, 11, 2, (p, f) => {
  const m = p.mat('#ff4a6a', { gloss: 0.3 }), y = f ? -1 : 0;
  p.ball(-2.4, -7 + y, 3, 3, m, { em: 0.3 }); p.ball(2.4, -7 + y, 3, 3, m, { em: 0.3 }); p.poly([-5.4, -6 + y, 5.4, -6 + y, 0, -0.5 + y], m, { n: [0, 0.4, 0.8], em: 0.3 });
  p.dot(-3, -8 + y, p.mat('#ffffff'), 5, 1);
}, { fps: 2 });
def('pk:magnet', 13, 13, 6, 12, 1, (p) => {
  const m = p.mat('#e0483e', { gloss: 0.2 });
  for (let a = Math.PI; a <= TAU + 0.01; a += 0.2) p.ball(Math.cos(a) * 3.6, -5 + Math.sin(a) * 3.6, 1.7, 1.7, m);
  p.rect(-5.4, -5, 3.4, 4, m, { bev: 1 }); p.rect(2, -5, 3.4, 4, m, { bev: 1 }); p.rect(-5.4, -2.4, 3.4, 2.4, p.mat('#e8eef6'), { bev: 1 }); p.rect(2, -2.4, 3.4, 2.4, p.mat('#e8eef6'), { bev: 1 });
});
def('pk:bomb', 13, 15, 6, 13, 2, (p, f) => {
  p.ball(0, -5, 5, 5, p.mat('#3a3a4a', { gloss: 0.25 })); p.rect(-1.5, -11.5, 3, 2, p.mat(STEEL), { bev: 1 }); p.cap(0, -11, 2.5, -13, 0.7, p.mat('#c8a070'));
  p.ball(3, -13.2, f ? 1.8 : 1.2, f ? 1.8 : 1.2, p.mat('#fff2a0'), { tone: 5, em: 1 }); p.dot(-2, -7, p.mat('#ffffff'), 5);
}, { fps: 6 });
def('pk:chest', 22, 19, 11, 17, 2, (p, f) => {
  const w = p.mat('#a8642c', { tex: 0.12 }), g = p.mat(GOLD, { gloss: 0.25 });
  p.rect(-9, -9, 18, 9, w, { bev: 1.5 }); p.next(); p.ball(0, -9, 9, 6, w); p.rect(-9, -9, 18, 2, p.mat('#6e3e1a'), { n: [0, 0.4, 1] });
  for (const x of [-9, -1, 7]) p.rect(x, -14, 2, 14, g, { n: [0, -0.2, 1], over: 1 });
  p.rect(-2, -10, 4, 4, g, { bev: 1, em: f ? 0.6 : 0.2 }); p.dot(0, -8, p.mat(INK), 0);
}, { fps: 2 });
def('crate', 24, 26, 12, 22, 1, (p) => {
  const w = p.mat('#b07a40', { tex: 0.18 }), d = p.mat('#7a4e26', { tex: 0.15 });
  p.rect(-10, -8, 20, 10, d, { n: [0, 0.5, 0.85] }); p.rect(-10, -20, 20, 13, w, { n: [0, -0.5, 0.85] });
  for (const x of [-10, 8]) { p.rect(x, -20, 2, 22, d, { n: [-0.3, 0, 1] }); }
  p.rect(-10, -20, 20, 2, p.mat('#d09a58'), { n: [0, -0.7, 0.7] }); p.rect(-10, -9, 20, 2, d, { n: [0, 0.2, 1] }); p.rect(-10, 0, 20, 2, d, { n: [0, 0.6, 0.8] });
  p.line(-7, -17, 6, -10, d, 1, 0, { over: 1 }); p.line(-7, -6, 6, -1, p.mat('#5a3818'), 2, 0, { over: 1 });
});
def('barrel', 22, 28, 11, 24, 2, (p, f) => {
  const m = p.mat('#c8483a', { gloss: 0.15 }), st = p.mat('#5a5f6e', { gloss: 0.2 });
  p.cap(0, -17, 0, -5, 8, m); p.ball(0, -18, 8, 3.4, p.mat('#e0645a')); p.ball(0, -18, 5.5, 2, p.mat('#8a2a24'), { tone: 1 });
  for (const y of [-14, -6]) p.rect(-8, y, 16, 2, st, { n: [0, -0.3, 1], over: 1 });
  p.poly([0, -13, 4, -7, -4, -7], p.mat('#ffd24a'), { tone: 5, em: f ? 0.7 : 0.3 }); p.dot(0, -10, p.mat(INK), 0); p.dot(0, -9, p.mat(INK), 0);
}, { fps: 2 });

/* ---------- Boss 战场景物件 ---------- */
def('root', 26, 34, 13, 30, 4, (p, f) => { // 古树的地根（可摧毁）
  const sway = [0, 1, 0, -1][f], b = p.mat('#6a4a2a', { tex: 0.13 }), d = p.mat('#4a3020', { tex: 0.13 });
  p.cap(-5, -1, -3 + sway * 0.4, -14, 3.4, d, { r1: 2.2 }); p.cap(5, -1, 4 + sway * 0.6, -16, 3.2, d, { r1: 2 });
  p.next(); p.cap(0, -1, sway, -24, 4.2, b, { r1: 2 });
  for (const [y, dx] of [[-9, -6], [-15, 6], [-20, -5]]) p.poly([sway * (-y / 24), y + 1, dx + sway, y - 3, sway * (-y / 24), y - 2], p.mat(BONE), { tone: 4 });
  p.dot(sway, -26, p.mat('#8aff5a'), 5, 1); p.dot(sway - 1, -22, p.mat('#8aff5a'), 4, 0.8);
}, { fps: 5 });
def('pylon', 22, 46, 11, 42, 2, (p, f) => { // 雷霆机关的导电节点
  const m = p.mat('#7a8494', { gloss: 0.15, tex: 0.06 }), d = p.mat('#4a5262', { tex: 0.06 }), br = p.mat('#c9973a', { gloss: 0.2 }), c = p.mat('#7ae8ff');
  p.rect(-8, -6, 16, 7, d, { bev: 2 }); p.rect(-6, -10, 12, 5, m, { bev: 1.5 });
  p.next(); p.cap(0, -10, 0, -30, 2.6, m);
  for (let i = 0; i < 4; i++) p.rect(-4.5, -14 - i * 4.4, 9, 1.8, br, { n: [0, -0.4, 0.9] });
  p.next(); p.ball(0, -35, 5, 5, c, { em: 1, tone: 4 + f }); p.dot(-2, -37, p.mat('#ffffff'), 5, 1);
}, { fps: 6 });
def('pylon:dead', 22, 16, 11, 12, 1, (p) => {
  const d = p.mat('#4a5262', { tex: 0.1 }); p.rect(-8, -6, 16, 7, d, { bev: 2 }); p.cap(-2, -7, 3, -10, 2.4, p.mat('#3a3f4a', { tex: 0.13 })); p.dot(3, -11, p.mat('#ffb04a'), 5, 1);
});
def('rock:boss', 20, 20, 10, 17, 1, (p) => { const m = p.mat('#8a8478', { tex: 0.13 }); p.ball(0, -7, 8, 7, m); p.ball(-3, -10, 4, 3.5, p.mat('#a8a294', { tex: 0.13 })); });

/* ======================= 像素字体（伤害数字） ======================= */
const FONT = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111',
  '+': '000010111010000', '-': '000000111000000', '!': '010010010000010', 'x': '000101010101000', '%': '101001010100101'
};
Art.FONT = FONT;
// 字形图集：每个字 5x7（含 1px 描边），按 styles 着色
Art.glyphs = function () {
  const keys = Object.keys(FONT), W = 5, H = 7, cols = keys.length;
  const styles = [['#ffffff', '#1b1226'], ['#ffd84a', '#5a2a00'], ['#ff6a7a', '#3a0a14'], ['#7aff9a', '#0a3a1a'], ['#8fdcff', '#0a2a4a']];
  const w = cols * W, h = styles.length * H, a = new Uint8ClampedArray(w * h * 4);
  styles.forEach((st, si) => {
    const fg = Pix.hex2rgb(st[0]), bg = Pix.hex2rgb(st[1]);
    keys.forEach((k, ki) => {
      const bits = FONT[k];
      const put = (x, y, c) => { const i = ((si * H + y) * w + ki * W + x) * 4; a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255; };
      for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (bits[y * 3 + x] === '1') for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(x + 1 + dx, y + 1 + dy, bg);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (bits[y * 3 + x] === '1') put(x + 1, y + 1, fg);
    });
  });
  const n = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { n[i * 4] = 128; n[i * 4 + 1] = 128; n[i * 4 + 2] = 255; n[i * 4 + 3] = 255; }
  return { w, h, a, n, keys, W, H };
};
})(window.SF = window.SF || {});
