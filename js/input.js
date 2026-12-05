/* 输入：双摇杆（左移动 / 右瞄准）+ 键鼠（WASD 移动、鼠标瞄准）+ 技能按钮拖拽瞄准 */
(function (SF) {
'use strict';
const In = SF.Input = {
  ax: 0, ay: 0, active: false, keys: {}, onPause: null,
  aim: { on: false, x: 0, y: 0, mag: 0 },          // 右摇杆
  mouse: { x: 0, y: 0, seen: false, down: false }, // 鼠标（出现过鼠标移动后启用鼠标瞄准）
  drag: { x: 0, y: 0, mag: 0, cancel: false },     // 技能按钮拖拽
  bot: null                                         // 测试机器人可写入 { ang, mag, fire }
};
const R = 56, R2 = 50;
let moveId = null, aimId = null, ox = 0, oy = 0, ax0 = 0, ay0 = 0, joyEl, knobEl, joy2El, knob2El, area, cancelEl;
const Cb = () => SF.Combat;

function moveStart(e) {
  moveId = e.pointerId;
  const fixed = SF.Save.data.set.joy === 'fixed';
  if (fixed) { ox = Math.min(110, innerWidth * .2); oy = innerHeight - 120; } else { ox = e.clientX; oy = e.clientY; }
  joyEl.style.display = 'block'; joyEl.style.transform = `translate(${ox}px,${oy}px)`;
  In.active = true; moveUpd(e);
}
function moveUpd(e) {
  let dx = e.clientX - ox, dy = e.clientY - oy;
  const d = Math.hypot(dx, dy);
  if (d > R) { dx = dx / d * R; dy = dy / d * R; }
  knobEl.style.transform = `translate(${dx}px,${dy}px)`;
  const m = Math.min(1, d / R);
  if (m < .12) { In.ax = In.ay = 0; return; }
  In.ax = dx / (d || 1) * m; In.ay = dy / (d || 1) * m;
}
function aimStart(e) {
  aimId = e.pointerId; ax0 = e.clientX; ay0 = e.clientY;
  joy2El.style.display = 'block'; joy2El.style.transform = `translate(${ax0}px,${ay0}px)`;
  knob2El.style.transform = 'translate(0,0)';
  In.aim.on = false; In.aim.mag = 0; In.aim.hold = true;
}
function aimUpd(e) {
  let dx = e.clientX - ax0, dy = e.clientY - ay0;
  const d = Math.hypot(dx, dy);
  if (d > R2) { dx = dx / d * R2; dy = dy / d * R2; }
  knob2El.style.transform = `translate(${dx}px,${dy}px)`;
  const m = Math.min(1, d / R2);
  In.aim.mag = m;
  if (m > .18) { In.aim.on = true; In.aim.x = dx / (d || 1); In.aim.y = dy / (d || 1); }
}

In.init = function () {
  joyEl = document.getElementById('joy'); knobEl = joyEl.querySelector('i');
  joy2El = document.getElementById('joy2'); knob2El = joy2El.querySelector('i');
  cancelEl = document.getElementById('cancel');
  area = document.getElementById('touch');
  area.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') { if (e.button === 0) In.mouse.down = true; else if (e.button === 2) Cb().press(0, 'key'); return; }
    try { area.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    const left = e.clientX < innerWidth * 0.5;
    if (left && moveId === null) moveStart(e);
    else if (!left && aimId === null) aimStart(e);
    else if (moveId === null) moveStart(e);
    else if (aimId === null) aimStart(e);
  });
  area.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { In.mouse.x = e.clientX; In.mouse.y = e.clientY; In.mouse.seen = true; return; }
    if (e.pointerId === moveId) moveUpd(e); else if (e.pointerId === aimId) aimUpd(e);
  });
  const end = e => {
    if (e.pointerType === 'mouse') { if (e.button === 0) In.mouse.down = false; else if (e.button === 2) Cb().release(0, false); return; }
    if (e.pointerId === moveId) {
      moveId = null; In.active = false; In.ax = In.ay = 0; knobEl.style.transform = 'translate(0,0)';
      if (SF.Save.data.set.joy !== 'fixed') joyEl.style.display = 'none';
    } else if (e.pointerId === aimId) {
      aimId = null; In.aim.on = false; In.aim.mag = 0; In.aim.hold = false; joy2El.style.display = 'none';
    }
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', end);
  area.addEventListener('lostpointercapture', e => { if (e.pointerType !== 'mouse') end(e); });
  area.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('mousemove', e => { In.mouse.x = e.clientX; In.mouse.y = e.clientY; In.mouse.seen = true; });
  window.addEventListener('mouseup', e => { if (e.button === 0) In.mouse.down = false; });

  const KEYSLOT = { q: 0, e: 1, r: 2 };
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    In.keys[k] = true;
    if (k === 'escape' || k === 'p') { if (In.onPause) In.onPause(); }
    if (!e.repeat && SF.Feat && SF.G.state === 'play') {
      if (k === ' ' || k === 'shift') SF.Feat.dash();
      else if (k in KEYSLOT) Cb().press(KEYSLOT[k], 'key');
      else if (k === 'x') Cb().cancel();
      else if (k === 'f') SF.Feat.toggleMount();
      else if (k === '1') SF.Feat.useItem(0);
      else if (k === '2') SF.Feat.useItem(1);
    }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  });
  window.addEventListener('keyup', e => {
    const k = e.key.toLowerCase(); In.keys[k] = false;
    if (k in KEYSLOT && SF.G.state === 'play') Cb().release(KEYSLOT[k], false);
  });
  window.addEventListener('blur', () => { In.keys = {}; In.mouse.down = false; if (SF.Combat) SF.Combat.cancel(); });
};
// 技能按钮：按下开始瞄准，拖动调整方向/落点，松手释放；拖到「取消」区松手则取消
In.bindSkill = function (el, slot) {
  let id = null, cx = 0, cy = 0;
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    if (id !== null) return;
    id = e.pointerId; try { el.setPointerCapture(id); } catch (err) { /* 忽略 */ }
    const b = el.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2;
    In.drag.x = In.drag.y = In.drag.mag = 0; In.drag.cancel = false;
    const src = e.pointerType === 'mouse' ? 'key' : 'touch';
    if (Cb().press(slot, src) && src === 'touch') cancelEl.classList.add('on');
  });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy), RR = 64;
    In.drag.mag = Math.min(1, d / RR);
    if (d > 10) { In.drag.x = dx / d; In.drag.y = dy / d; }
    const c = cancelEl.getBoundingClientRect();
    In.drag.cancel = e.clientX > c.left - 12 && e.clientX < c.right + 12 && e.clientY > c.top - 12 && e.clientY < c.bottom + 12;
    cancelEl.classList.toggle('hot', In.drag.cancel);
  });
  const up = e => {
    if (e.pointerId !== id) return;
    id = null; cancelEl.classList.remove('on', 'hot');
    Cb().release(slot, In.drag.cancel || e.type === 'pointercancel');
    In.drag.mag = 0; In.drag.cancel = false;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
};
// 在进入对局时调用：固定摇杆模式下一直显示底座
In.showJoy = function (on) {
  if (!joyEl) return;
  if (on && SF.Save.data.set.joy === 'fixed') {
    ox = Math.min(110, innerWidth * .2); oy = innerHeight - 120;
    joyEl.style.display = 'block'; joyEl.style.transform = `translate(${ox}px,${oy}px)`;
  } else if (!In.active) joyEl.style.display = 'none';
};
// 读取最终移动向量
In.vec = function () {
  if (In.active) return [In.ax, In.ay];
  const k = In.keys;
  let x = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0);
  let y = (k['s'] || k['arrowdown'] ? 1 : 0) - (k['w'] || k['arrowup'] ? 1 : 0);
  if (x && y) { x *= .7071; y *= .7071; }
  if (x || y) return [x, y];
  return [In.ax, In.ay]; // 测试/机器人可直接写入
};
// 屏幕坐标 → 世界坐标
In.toWorld = function (sx, sy) {
  const cv = document.getElementById('cv'), b = cv.getBoundingClientRect(), GL = SF.GL, c = SF.Render.cam || SF.Map.camera();
  const k = (GL.K || 1) / (cv.width / (b.width || 1));   // 每世界单位的 CSS 像素
  return [c[0] + (sx - b.left - b.width / 2) / k, c[1] + (sy - b.top - b.height / 2) / k];
};
/* 手动瞄准：返回 null（无手动输入，交给辅助瞄准）或 { ang, mag, wx, wy, fire }
 * wx/wy 仅鼠标提供（落点类技能直接用鼠标位置） */
In.aimInfo = function () {
  if (In.bot) return In.bot;
  if (In.aim.on) return { ang: Math.atan2(In.aim.y, In.aim.x), mag: In.aim.mag, fire: true };
  if (In.mouse.seen && !In.active && !In.aim.hold) {
    const P = SF.G.p, w = In.toWorld(In.mouse.x, In.mouse.y), dx = w[0] - P.x, dy = w[1] - (P.y - 6);
    return { ang: Math.atan2(dy, dx), mag: 1, wx: w[0], wy: w[1], fire: In.mouse.down, mouse: true };
  }
  return null;
};
})(window.SF = window.SF || {});
