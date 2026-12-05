/* WebGL2 像素风渲染器：
 * 低分辨率 G-Buffer（反照率+自发光 / 法线）→ 动态点光源累积（法线光照、分阶+抖动）→ 合成
 * → 不受光特效层（弹体、粒子、预警）→ 泛光 → 整数倍放大输出。
 * 所有精灵/形状走同一个实例化批次。 */
(function (SF) {
'use strict';
const GLR = SF.GL = { ok: false };
let gl, canvas, prog, lightProg, compProg, blurProg, finalProg, terrProg;
let quadVBO, instVBO, lightVBO, vao, lightVAO, fsVAO;
let W = 320, H = 180, K = 2;           // 低分辨率缓冲尺寸与放大倍数
let fboG, fboC, fboL, fboS, fboB1, fboB2, texA, texN, texL, texS, texB1, texB2;
let atlasTex, atlasNTex;
const ATLAS = 2048;
const FL = 21;                          // 每个实例的 float 数
const MAXI = 6000;
const LAYERS = 6;                       // 0 贴地 1 贴地发光 2 实体(按y排序) 3 特效(混合) 4 特效(叠加) 5 顶层UI
GLR.L = { DECAL: 0, GLOW: 1, SPRITE: 2, FX: 3, ADD: 4, TOP: 5 };
const bufs = [], counts = new Int32Array(LAYERS);
const sortKeys = new Float32Array(MAXI), sortIdx = new Uint16Array(MAXI);
const sorted = new Float32Array(MAXI * FL);
const lights = new Float32Array(256 * 8); let nLights = 0;
const cam = { x: 0, y: 0 };
const env = { amb: [0.8, 0.8, 0.9], sun: [0.25, 0.22, 0.15], bloom: 0.7, vig: 0.35, flash: 0, hurt: 0, tint: [0, 0, 0, 0], sat: 1, time: 0, shake: [0, 0], chroma: 0 };
GLR.env = env;
let terrain = null;                     // { tiles, tilesN, mask, origin, size, params }
const opt = { bloom: true, lights: true, scale: 0 };
GLR.opt = opt;

/* ---------------- 着色器 ---------------- */
const VS = `#version 300 es
layout(location=0) in vec2 a_corner;
layout(location=1) in vec4 a_ps;      // x,y,w,h
layout(location=2) in vec4 a_ar;      // anchorX, anchorY, rot, skew
layout(location=3) in vec4 a_uv;
layout(location=4) in vec4 a_col;
layout(location=5) in vec4 a_par;
layout(location=6) in float a_kind;
uniform vec2 u_cam, u_half;
out vec2 v_uv, v_loc, v_size; out vec4 v_col, v_par; flat out float v_kind; flat out vec2 v_rs; flat out float v_flip;
void main() {
  vec2 local = (a_corner - a_ar.xy) * a_ps.zw;
  local.x += -local.y * a_ar.w;
  float c = cos(a_ar.z), s = sin(a_ar.z);
  vec2 world = a_ps.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vec2 scr = (world - u_cam) / u_half;
  gl_Position = vec4(scr.x, -scr.y, 0.0, 1.0);
  v_uv = mix(a_uv.xy, a_uv.zw, a_corner) / ${ATLAS}.0;
  v_loc = a_corner * 2.0 - 1.0; v_size = abs(a_ps.zw);
  v_col = a_col; v_par = a_par; v_kind = a_kind; v_rs = vec2(c, s); v_flip = a_ps.z < 0.0 ? -1.0 : 1.0;
}`;
const BAYER = `
float bayer(vec2 p) { ivec2 i = ivec2(p) & 3; int b = (i.y << 2) | i.x;
  const int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[b]) + 0.5) / 16.0; }`;
const FS = `#version 300 es
precision mediump float;
in vec2 v_uv, v_loc, v_size; in vec4 v_col, v_par; flat in float v_kind; flat in vec2 v_rs; flat in float v_flip;
uniform sampler2D u_atlas, u_natlas; uniform int u_mode; // 0 G-Buffer, 1 颜色混合（预乘输出）, 2 贴地发光
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
${BAYER}
void main() {
  int k = int(v_kind + 0.5);
  vec4 col; vec3 nrm = vec3(0.0, 0.0, 1.0); float em = 0.0;
  if (k == 0 || k == 6) {            // 贴图精灵（6 = 剪影，用于投影/残影）
    vec4 t = texture(u_atlas, v_uv);
    if (t.a < 0.5) discard;
    if (k == 6) { col = v_col; }
    else {
      if (u_mode == 0 && v_col.a < 0.99 && bayer(gl_FragCoord.xy) > v_col.a) discard;   // 抖动半透明（遮挡淡出）
      vec4 n = texture(u_natlas, v_uv);
      col = vec4(mix(t.rgb * v_col.rgb, v_par.yzw, v_par.x), v_col.a);
      nrm = n.rgb * 2.0 - 1.0; nrm.x *= v_flip; nrm.xy = vec2(nrm.x * v_rs.x - nrm.y * v_rs.y, nrm.x * v_rs.y + nrm.y * v_rs.x);
      em = max(n.a, v_par.x * 0.55);
    }
  } else {
    vec2 px = v_loc * v_size * 0.5;  // 以中心为原点的像素坐标
    float a = 0.0;
    if (k == 1) {                    // 圆环/圆盘：par = 内径比, 边宽px, 填充透明度, 抖动
      float d = length(px), R = v_size.x * 0.5;
      if (d > R) discard;
      float edge = d > R - v_par.y ? 1.0 : 0.0, inner = d < R * v_par.x ? 0.0 : 1.0;
      a = max(edge, v_par.z * inner);
      if (v_par.w > 0.5 && edge < 0.5) a = (a > bayer(gl_FragCoord.xy) * v_par.w * 0.999) ? min(1.0, a * 1.6) : 0.0;
    } else if (k == 2) {             // 扇形：par = 半角, 边宽px, 填充透明度, 进度(0..1 从内向外填充)
      float d = length(px), R = v_size.x * 0.5, ang = abs(atan(px.y, px.x));
      if (d > R || ang > v_par.x) discard;
      float edge = (d > R - v_par.y || ang > v_par.x - v_par.y / max(d, 1.0)) ? 1.0 : 0.0;
      float fill = d < R * v_par.w ? v_par.z * 1.8 : v_par.z;
      a = max(edge, (fill > bayer(gl_FragCoord.xy)) ? 0.75 : 0.0);
    } else if (k == 3) {             // 胶囊/光束：par = 亮芯比例, 0, 填充透明度, 进度
      float hw = v_size.y * 0.5, hl = v_size.x * 0.5 - hw;
      vec2 q = vec2(max(abs(px.x) - hl, 0.0), px.y); float d = length(q);
      if (d > hw) discard;
      a = v_par.z;
      if (v_par.x > 0.0 && d < hw * v_par.x) { col = vec4(1.0, 1.0, 1.0, v_col.a); o0 = vec4(col.rgb * col.a, col.a); o1 = vec4(0.5, 0.5, 1.0, 1.0); return; }
      if (v_par.w > 0.0) { float t = (px.x + v_size.x * 0.5) / v_size.x; a = (t < v_par.w ? v_par.z * 1.8 : v_par.z); a = max(d > hw - 1.0 ? 1.0 : 0.0, a > bayer(gl_FragCoord.xy) ? 0.75 : 0.0); }
    } else if (k == 4) {             // 柔光（分阶）：par.x = 硬度
      float d = length(v_loc); if (d > 1.0) discard;
      float f = 1.0 - d; f = f * f * (1.0 + v_par.x);
      a = floor(f * 6.0 + bayer(gl_FragCoord.xy)) / 6.0;
    } else if (k == 5) {             // 实心矩形
      a = 1.0;
    } else if (k == 7) {             // 弧形刀光：par = 半角, 厚度比, 0, 进度
      float d = length(v_loc), ang = atan(px.y, px.x);
      if (d > 1.0 || d < 1.0 - v_par.y || abs(ang) > v_par.x) discard;
      float t = (ang + v_par.x) / (2.0 * v_par.x);      // 0..1 沿挥砍方向
      float tail = clamp((t - v_par.w + 0.75) / 0.75, 0.0, 1.0) * step(t, v_par.w + 0.02);
      float core = smoothstep(1.0 - v_par.y, 1.0 - v_par.y * 0.35, d);
      a = tail * (0.35 + 0.65 * core);
      a = floor(a * 4.0 + bayer(gl_FragCoord.xy)) / 4.0;
      col = vec4(mix(v_col.rgb, vec3(1.0), core * tail * 0.7), v_col.a);
      o0 = vec4(col.rgb * col.a * a, col.a * a); o1 = vec4(0.5, 0.5, 1.0, 1.0); return;
    }
    col = vec4(v_col.rgb, v_col.a * a);
    em = 1.0;
  }
  if (u_mode == 0) { o0 = vec4(col.rgb, em); o1 = vec4(nrm * 0.5 + 0.5, 1.0); }
  else if (u_mode == 2) { o0 = vec4(col.rgb * col.a, col.a); o1 = vec4(0.0); }
  else { o0 = vec4(col.rgb * col.a, col.a); o1 = vec4(0.0); }
}`;
const FSQ_VS = `#version 300 es
layout(location=0) in vec2 a_corner; out vec2 v_uv;
void main() { v_uv = a_corner; gl_Position = vec4(a_corner * 2.0 - 1.0, 0.0, 1.0); }`;
// 地形：平铺地砖 + 液体（由距离场遮罩驱动）
const TERR_FS = `#version 300 es
precision highp float;
in vec2 v_uv; uniform vec2 u_cam, u_half, u_origin, u_size; uniform float u_time;
uniform sampler2D u_tiles, u_tilesN, u_mask; uniform vec3 u_liqA, u_liqB, u_liqC, u_out; uniform float u_liqEm, u_liqKind;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 world = floor(u_cam + (v_uv - 0.5) * 2.0 * u_half * vec2(1.0, -1.0)) + 0.5;
  vec2 muv = (world - u_origin) / u_size;
  vec4 m = texture(u_mask, muv);
  float outside = (muv.x < 0.0 || muv.y < 0.0 || muv.x > 1.0 || muv.y > 1.0) ? 1.0 : 0.0;
  // 地砖：64px，每格从 4x4 变体中挑一个
  vec2 cell = floor(world / 64.0), f = fract(world / 64.0);
  float v = hash(cell); float pv = m.b + (vnoise(world / 26.0) - 0.5) * 0.16 + (vnoise(floor(world / 2.0) / 3.0) - 0.5) * 0.035; float pch = step(0.5, pv);
  float vi = floor(v * 4.0), vj = pch > 0.5 ? 2.0 + floor(hash(cell + 7.7) * 2.0) : floor(hash(cell + 3.1) * 2.0);
  vec2 tuv = (vec2(vi, vj) * 64.0 + clamp(f * 64.0, 0.5, 63.5)) / 256.0;
  vec3 col = texture(u_tiles, tuv).rgb; vec3 nrm = texture(u_tilesN, tuv).rgb * 2.0 - 1.0; float em = 0.0;
  // 斑块边缘：草皮压在泥地上的一圈暗边 + 大尺度明暗起伏（按 2px 量化，保持像素感）
  if (pv > 0.5 && pv < 0.512) col *= 0.74; else if (pv <= 0.5 && pv > 0.488) col *= 1.07;
  float mv = vnoise(floor(world / 2.0) * 2.0 / 90.0 + 13.0) * 0.7 + vnoise(floor(world / 2.0) * 2.0 / 37.0 + 5.0) * 0.3;
  col *= mv < 0.36 ? 0.93 : (mv > 0.66 ? 1.055 : 1.0);
  float sd = (m.r - 0.5) * 128.0;   // 到液体边缘的有向距离（世界单位，负=液体内）
  if (sd < 0.0) {
    float t = u_time;
    vec2 wp = floor(world / 2.0) * 2.0;
    float n1 = vnoise(wp / 14.0 + vec2(t * 0.35, t * 0.12)), n2 = vnoise(wp / 7.0 - vec2(t * 0.22, -t * 0.3));
    float w = n1 * 0.6 + n2 * 0.4;
    vec3 c = mix(u_liqA, u_liqB, step(0.5, w));
    if (w > 0.72) c = u_liqC;
    float depth = clamp(-sd / 26.0, 0.0, 1.0);
    c = mix(c, u_liqA * 0.82, depth * 0.45 * (1.0 - u_liqEm));
    // 岸边泡沫/亮边
    float foam = -sd < 3.0 + sin(t * 2.0 + world.x * 0.15 + world.y * 0.11) * 1.5 ? 1.0 : 0.0;
    c = mix(c, u_liqC, foam * 0.85);
    col = c; nrm = normalize(vec3((n1 - 0.5) * 0.9, (n2 - 0.5) * 0.9, 1.0)); em = u_liqEm * (0.55 + 0.45 * w);
  } else if (sd < 7.0) { col *= 0.72 + 0.04 * sd; }
  if (outside > 0.5) { col = u_out; em = 0.0; nrm = vec3(0.0, 0.0, 1.0); }
  else { // 地图边缘内侧渐暗
    vec2 e = min(muv, 1.0 - muv) * u_size; float ed = min(e.x, e.y);
    if (ed < 40.0) col = mix(u_out, col, 0.55 + 0.45 * ed / 40.0);
  }
  o0 = vec4(col, em); o1 = vec4(nrm * 0.5 + 0.5, 1.0);
}`;
const LIGHT_VS = `#version 300 es
layout(location=0) in vec2 a_corner; layout(location=1) in vec4 a_l; layout(location=2) in vec4 a_c;
uniform vec2 u_cam, u_half; out vec2 v_world; flat out vec4 v_l, v_c;
void main() { vec2 world = a_l.xy + (a_corner * 2.0 - 1.0) * a_l.z; v_world = world; v_l = a_l; v_c = a_c;
  vec2 scr = (world - u_cam) / u_half; gl_Position = vec4(scr.x, -scr.y, 0.0, 1.0); }`;
const LIGHT_FS = `#version 300 es
precision mediump float;
in vec2 v_world; flat in vec4 v_l, v_c; uniform sampler2D u_normal; uniform vec2 u_res; out vec4 o;
${BAYER}
void main() {
  vec3 n = texture(u_normal, gl_FragCoord.xy / u_res).rgb * 2.0 - 1.0;
  vec3 L = vec3(v_l.xy - v_world, v_l.w);
  float d = length(L.xy) / v_l.z; if (d > 1.0) discard;
  float att = 1.0 - d * d; att *= att;
  float ndl = max(dot(normalize(n), normalize(L)), 0.0);
  float I = att * (0.3 + 0.9 * ndl) * v_c.a;
  I = floor(I * 7.0 + bayer(gl_FragCoord.xy)) / 7.0;
  o = vec4(v_c.rgb * I, 1.0);
}`;
const COMP_FS = `#version 300 es
precision mediump float;
in vec2 v_uv; uniform sampler2D u_albedo, u_normal, u_light; uniform vec3 u_amb, u_sun; out vec4 o;
void main() {
  vec4 a = texture(u_albedo, v_uv); vec3 n = texture(u_normal, v_uv).rgb * 2.0 - 1.0; vec3 l = texture(u_light, v_uv).rgb;
  float sun = max(dot(normalize(n), normalize(vec3(-0.5, -0.62, 0.6))), 0.0);
  l = l / (1.0 + 0.55 * max(l.r, max(l.g, l.b)));
  vec3 lit = min(a.rgb * (u_amb + u_sun * sun + l), vec3(0.97));
  o = vec4(mix(lit, a.rgb * (1.0 + 0.6 * max(l.r, max(l.g, l.b))), a.a), a.a);   // alpha = 自发光强度，供泛光取样
}`;
const BLUR_FS = `#version 300 es
precision mediump float;
in vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_dir; uniform float u_thr; out vec4 o;
void main() {
  vec3 s = vec3(0.0); float w[5] = float[5](0.227, 0.194, 0.122, 0.054, 0.016);
  for (int i = -4; i <= 4; i++) { vec4 t = texture(u_tex, v_uv + u_dir * float(i)); vec3 c = t.rgb;
    if (u_thr > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(u_thr, u_thr + 0.25, l) * mix(0.08, 1.0, clamp(t.a, 0.0, 1.0)); }   // 只让自发光与特效层发光，受光表面的高光不过曝
    s += c * w[abs(i)]; }
  o = vec4(s, 1.0);
}`;
const FINAL_FS = `#version 300 es
precision mediump float;
in vec2 v_uv; uniform sampler2D u_scene, u_bloom; uniform float u_bloomK, u_vig, u_flash, u_hurt, u_sat, u_chroma; uniform vec4 u_tint; uniform vec2 u_res, u_off; out vec4 o;
void main() {
  vec2 uv = v_uv + u_off / u_res;
  vec3 c = texture(u_scene, uv).rgb;
  if (u_chroma > 0.0) { vec2 d = (uv - 0.5) * u_chroma * 0.012; c.r = texture(u_scene, uv + d).r; c.b = texture(u_scene, uv - d).b; }
  c += texture(u_bloom, uv).rgb * u_bloomK;
  float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(l), c, u_sat);
  c = mix(c, u_tint.rgb, u_tint.a);
  vec2 q = v_uv - 0.5; float v = dot(q, q);
  c *= 1.0 - u_vig * smoothstep(0.12, 0.6, v);
  c = mix(c, vec3(0.75, 0.05, 0.1), u_hurt * smoothstep(0.1, 0.5, v) * 0.75);
  c = mix(c, vec3(1.0), u_flash);
  o = vec4(c, 1.0);
}`;

function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').slice(0, 5).join('\n')); return s; }
function program(vs, fs, names) {
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; for (const n of names) u[n] = gl.getUniformLocation(p, n);
  return { p, u };
}
function tex(w, h, filter, data, fmt) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt || gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function fbo(texs) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(texs.map((t, i) => gl.COLOR_ATTACHMENT0 + i));
  return f;
}

/* ---------------- 初始化 ---------------- */
GLR.init = function (cv) {
  canvas = cv;
  gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) { GLR.ok = false; return false; }
  GLR.gl = gl;
  prog = program(VS, FS, ['u_cam', 'u_half', 'u_atlas', 'u_natlas', 'u_mode']);
  lightProg = program(LIGHT_VS, LIGHT_FS, ['u_cam', 'u_half', 'u_normal', 'u_res']);
  compProg = program(FSQ_VS, COMP_FS, ['u_albedo', 'u_normal', 'u_light', 'u_amb', 'u_sun']);
  blurProg = program(FSQ_VS, BLUR_FS, ['u_tex', 'u_dir', 'u_thr']);
  finalProg = program(FSQ_VS, FINAL_FS, ['u_scene', 'u_bloom', 'u_bloomK', 'u_vig', 'u_flash', 'u_hurt', 'u_sat', 'u_tint', 'u_res', 'u_off', 'u_chroma']);
  terrProg = program(FSQ_VS, TERR_FS, ['u_cam', 'u_half', 'u_origin', 'u_size', 'u_time', 'u_tiles', 'u_tilesN', 'u_mask', 'u_liqA', 'u_liqB', 'u_liqC', 'u_out', 'u_liqEm', 'u_liqKind']);
  quadVBO = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  // 精灵批次
  vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  instVBO = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instVBO); gl.bufferData(gl.ARRAY_BUFFER, MAXI * FL * 4, gl.DYNAMIC_DRAW);
  const at = [[1, 4, 0], [2, 4, 4], [3, 4, 8], [4, 4, 12], [5, 4, 16], [6, 1, 20]];
  for (const [loc, n, off] of at) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, FL * 4, off * 4); gl.vertexAttribDivisor(loc, 1); }
  // 光源批次
  lightVAO = gl.createVertexArray(); gl.bindVertexArray(lightVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  lightVBO = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, lightVBO); gl.bufferData(gl.ARRAY_BUFFER, lights.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
  fsVAO = gl.createVertexArray(); gl.bindVertexArray(fsVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  for (let i = 0; i < LAYERS; i++) bufs[i] = new Float32Array((i === 2 ? MAXI : 3000) * FL);
  atlasTex = tex(ATLAS, ATLAS, gl.NEAREST); atlasNTex = tex(ATLAS, ATLAS, gl.NEAREST);
  atlasReset();
  GLR.ok = true;
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); GLR.lost = true; });
  cv.addEventListener('webglcontextrestored', () => { GLR.lost = false; GLR.init(cv); GLR.resize(); if (GLR.onRestore) GLR.onRestore(); });
  return true;
};

/* ---------------- 图集 ---------------- */
let shelfX = 1, shelfY = 1, shelfH = 0;
function atlasReset() { shelfX = 1; shelfY = 1; shelfH = 0; GLR.atlasGen = (GLR.atlasGen || 0) + 1; }
GLR.atlasReset = atlasReset;
// 加入一张图（{w,h,a,n}），返回 [u0,v0,u1,v1]（像素）
GLR.addImage = function (img) {
  if (shelfX + img.w + 1 > ATLAS) { shelfX = 1; shelfY += shelfH + 1; shelfH = 0; }
  if (shelfY + img.h + 1 > ATLAS) { console.warn('atlas full'); return [0, 0, 1, 1]; }
  const x = shelfX, y = shelfY;
  gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, img.w, img.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.a.buffer, img.a.byteOffset, img.a.byteLength));
  gl.bindTexture(gl.TEXTURE_2D, atlasNTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, img.w, img.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.n.buffer, img.n.byteOffset, img.n.byteLength));
  shelfX += img.w + 1; shelfH = Math.max(shelfH, img.h);
  return [x, y, x + img.w, y + img.h];
};
GLR.atlasUse = () => (shelfY + shelfH) / ATLAS;

/* ---------------- 尺寸 ---------------- */
GLR.resize = function () {
  if (!gl) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cw = Math.max(1, Math.round(canvas.clientWidth * dpr)), ch = Math.max(1, Math.round(canvas.clientHeight * dpr));
  let k = Math.max(1, Math.round(Math.min(cw, ch) / 380));
  if (Math.max(cw, ch) / k > 900) k++;
  if (opt.scale) k = Math.max(1, k + opt.scale);
  K = k; W = Math.ceil(cw / k); H = Math.ceil(ch / k);
  canvas.width = cw; canvas.height = ch;
  for (const t of [texA, texN, texL, texS, texB1, texB2]) if (t) gl.deleteTexture(t);
  for (const f of [fboG, fboC, fboL, fboS, fboB1, fboB2]) if (f) gl.deleteFramebuffer(f);
  texA = tex(W, H, gl.NEAREST); texN = tex(W, H, gl.NEAREST); texL = tex(W, H, gl.NEAREST); texS = tex(W, H, gl.NEAREST);
  const bw = Math.ceil(W / 2), bh = Math.ceil(H / 2);
  texB1 = tex(bw, bh, gl.LINEAR); texB2 = tex(bw, bh, gl.LINEAR);
  fboG = fbo([texA, texN]); fboC = fbo([texA]); fboL = fbo([texL]); fboS = fbo([texS]); fboB1 = fbo([texB1]); fboB2 = fbo([texB2]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  GLR.W = W; GLR.H = H; GLR.K = K;
  SF.view.hw = W / 2; SF.view.hh = H / 2;
};

/* ---------------- 地形资源 ---------------- */
// tiles/tilesN: 256x256 RGBA Uint8；mask: {w,h,data RGBA}；origin/size: 世界范围
GLR.setTerrain = function (t) {
  if (terrain) { gl.deleteTexture(terrain.tt); gl.deleteTexture(terrain.tn); gl.deleteTexture(terrain.tm); }
  const mk = (w, h, data, filter, wrap) => { const x = tex(w, h, filter, data); if (wrap) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); } return x; };
  terrain = Object.assign({}, t, { tt: mk(256, 256, t.tiles, gl.NEAREST), tn: mk(256, 256, t.tilesN, gl.NEAREST), tm: mk(t.mask.w, t.mask.h, t.mask.data, gl.LINEAR) });
};

/* ---------------- 每帧提交 ---------------- */
GLR.begin = function (cx, cy) {
  cam.x = Math.round(cx); cam.y = Math.round(cy);
  // 奇数尺寸时让像素中心对齐
  if (W & 1) cam.x += 0.5; if (H & 1) cam.y += 0.5;
  counts.fill(0); nLights = 0;
  GLR.cam = cam;
};
// 通用实例。kind: 0 精灵 1 环 2 扇 3 胶囊 4 柔光 5 矩形 6 剪影 7 刀光
function push(layer, x, y, w, h, ax, ay, rot, skew, u0, v0, u1, v1, r, g, b, a, p0, p1, p2, p3, kind, sortY) {
  const n = counts[layer]; const buf = bufs[layer];
  if ((n + 1) * FL > buf.length) return;
  if (layer === 2) sortKeys[n] = sortY === undefined ? y : sortY;
  let o = n * FL;
  buf[o++] = x; buf[o++] = y; buf[o++] = w; buf[o++] = h; buf[o++] = ax; buf[o++] = ay; buf[o++] = rot; buf[o++] = skew;
  buf[o++] = u0; buf[o++] = v0; buf[o++] = u1; buf[o++] = v1; buf[o++] = r; buf[o++] = g; buf[o++] = b; buf[o++] = a;
  buf[o++] = p0; buf[o++] = p1; buf[o++] = p2; buf[o++] = p3; buf[o] = kind;
  counts[layer] = n + 1;
}
GLR.push = push;
const WHITE = [1, 1, 1, 1];
/* 精灵：fr = {uv:[u0,v0,u1,v1], w,h,ox,oy}；o: {flip, rot, sx, sy, tint[4], flash, flashCol[3], a, sortY, sil(剪影色[4]), skew} */
GLR.sprite = function (layer, fr, x, y, o) {
  o = o || WHITE;
  const sx = (o.sx || 1) * (o.flip ? -1 : 1), sy = o.sy || 1, t = o.tint || WHITE, rot = o.rot || 0;
  if (!rot) { x = Math.round(x); y = Math.round(y); }
  const uv = fr.uv, fc = o.flashCol;
  if (o.sil) push(layer, x, y, fr.w * sx, fr.h * sy, fr.ox / fr.w, fr.oy / fr.h, rot, o.skew || 0, uv[0], uv[1], uv[2], uv[3], o.sil[0], o.sil[1], o.sil[2], o.sil[3], 0, 0, 0, 0, 6, o.sortY);
  else push(layer, x, y, fr.w * sx, fr.h * sy, fr.ox / fr.w, fr.oy / fr.h, rot, 0, uv[0], uv[1], uv[2], uv[3], t[0], t[1], t[2], o.a === undefined ? 1 : o.a, o.flash || 0, fc ? fc[0] : 1, fc ? fc[1] : 1, fc ? fc[2] : 1, 0, o.sortY);
};
GLR.ring = (layer, x, y, r, c, inner, edge, fill, dither) => push(layer, Math.round(x), Math.round(y), r * 2, r * 2, 0.5, 0.5, 0, 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], inner || 0, edge === undefined ? 1 : edge, fill || 0, dither || 0, 1);
GLR.sector = (layer, x, y, r, ang, half, c, edge, fill, prog) => push(layer, x, y, r * 2, r * 2, 0.5, 0.5, ang, 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], half, edge === undefined ? 1 : edge, fill || 0, prog || 0, 2);
GLR.capsule = (layer, x0, y0, x1, y1, wid, c, core, fill, prog) => { const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy); push(layer, (x0 + x1) / 2, (y0 + y1) / 2, L + wid, wid, 0.5, 0.5, Math.atan2(dy, dx), 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], core || 0, 0, fill === undefined ? 1 : fill, prog || 0, 3); };
GLR.glow = (layer, x, y, r, c, hard) => push(layer, x, y, r * 2, r * 2, 0.5, 0.5, 0, 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], hard || 0, 0, 0, 0, 4);
GLR.rect = (layer, x, y, w, h, c) => push(layer, Math.round(x), Math.round(y), w, h, 0, 0, 0, 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], 0, 0, 0, 0, 5);
GLR.slash = (layer, x, y, r, ang, half, thick, prog, c) => push(layer, x, y, r * 2, r * 2, 0.5, 0.5, ang, 0, 0, 0, 0, 0, c[0], c[1], c[2], c[3], half, thick, 0, prog, 7);
// 点光源：z 为高度（越高越"平"），i 为强度
GLR.light = function (x, y, r, c, i, z) {
  if (nLights >= 256 || !opt.lights) return;
  if (x + r < cam.x - W / 2 || x - r > cam.x + W / 2 || y + r < cam.y - H / 2 || y - r > cam.y + H / 2) return;
  const o = nLights * 8;
  lights[o] = x; lights[o + 1] = y; lights[o + 2] = r; lights[o + 3] = z || 28; lights[o + 4] = c[0]; lights[o + 5] = c[1]; lights[o + 6] = c[2]; lights[o + 7] = i === undefined ? 1 : i;
  nLights++;
};
GLR.visible = (x, y, m) => !(x + m < cam.x - W / 2 || x - m > cam.x + W / 2 || y + m < cam.y - H / 2 || y - m > cam.y + H / 2);

function drawLayer(layer, mode) {
  const n = counts[layer];
  if (!n) return;
  let data = bufs[layer];
  if (layer === 2) { // 按 y 排序
    for (let i = 0; i < n; i++) sortIdx[i] = i;
    const idx = sortIdx.subarray(0, n); idx.sort((a, b) => sortKeys[a] - sortKeys[b]);
    for (let i = 0; i < n; i++) { const s = idx[i] * FL; sorted.set(data.subarray(s, s + FL), i * FL); }
    data = sorted;
  }
  gl.uniform1i(prog.u.u_mode, mode);
  gl.bindBuffer(gl.ARRAY_BUFFER, instVBO); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * FL);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
}
function useSprite() {
  gl.useProgram(prog.p); gl.bindVertexArray(vao);
  gl.uniform2f(prog.u.u_cam, cam.x, cam.y); gl.uniform2f(prog.u.u_half, W / 2, H / 2);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(prog.u.u_atlas, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlasNTex); gl.uniform1i(prog.u.u_natlas, 1);
}
function fsq(p, binds) {
  gl.useProgram(p.p); gl.bindVertexArray(fsVAO);
  binds.forEach((b, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, b[1]); gl.uniform1i(p.u[b[0]], i); });
}

GLR.end = function () {
  if (!gl || GLR.lost) return;
  gl.disable(gl.DEPTH_TEST); gl.viewport(0, 0, W, H);
  // 1) 地形 → G-Buffer
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboG); gl.disable(gl.BLEND);
  if (terrain) {
    const t = terrain;
    fsq(terrProg, [['u_tiles', t.tt], ['u_tilesN', t.tn], ['u_mask', t.tm]]);
    const u = terrProg.u;
    gl.uniform2f(u.u_cam, cam.x, cam.y); gl.uniform2f(u.u_half, W / 2, H / 2); gl.uniform2f(u.u_origin, t.origin[0], t.origin[1]); gl.uniform2f(u.u_size, t.size[0], t.size[1]);
    gl.uniform1f(u.u_time, Math.floor(env.time * 8) / 8);
    gl.uniform3fv(u.u_liqA, t.liq[0]); gl.uniform3fv(u.u_liqB, t.liq[1]); gl.uniform3fv(u.u_liqC, t.liq[2]); gl.uniform3fv(u.u_out, t.out); gl.uniform1f(u.u_liqEm, t.liqEm || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  } else { gl.clearColor(0.1, 0.1, 0.12, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  // 2) 贴地层（只写颜色）：阴影、贴花；发光贴地（预警圈等，写入自发光）
  useSprite();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboC); gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); drawLayer(0, 1);
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); drawLayer(1, 2);
  // 3) 实体 → G-Buffer
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboG); gl.disable(gl.BLEND); drawLayer(2, 0);
  // 4) 光照累积
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboL); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  if (nLights) {
    gl.useProgram(lightProg.p); gl.bindVertexArray(lightVAO);
    gl.uniform2f(lightProg.u.u_cam, cam.x, cam.y); gl.uniform2f(lightProg.u.u_half, W / 2, H / 2); gl.uniform2f(lightProg.u.u_res, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texN); gl.uniform1i(lightProg.u.u_normal, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lightVBO); gl.bufferSubData(gl.ARRAY_BUFFER, 0, lights, 0, nLights * 8);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nLights);
  }
  // 5) 合成
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboS); gl.disable(gl.BLEND);
  fsq(compProg, [['u_albedo', texA], ['u_normal', texN], ['u_light', texL]]);
  gl.uniform3fv(compProg.u.u_amb, env.amb); gl.uniform3fv(compProg.u.u_sun, env.sun);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  // 6) 不受光特效层
  useSprite(); gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); drawLayer(3, 1);
  gl.blendFunc(gl.ONE, gl.ONE); drawLayer(4, 1);
  // 7) 泛光
  const bw = Math.ceil(W / 2), bh = Math.ceil(H / 2);
  if (opt.bloom) {
    gl.disable(gl.BLEND); gl.viewport(0, 0, bw, bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB1); fsq(blurProg, [['u_tex', texS]]); gl.uniform2f(blurProg.u.u_dir, 1.2 / W, 0); gl.uniform1f(blurProg.u.u_thr, 0.62); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB2); fsq(blurProg, [['u_tex', texB1]]); gl.uniform2f(blurProg.u.u_dir, 0, 1.6 / bh); gl.uniform1f(blurProg.u.u_thr, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB1); fsq(blurProg, [['u_tex', texB2]]); gl.uniform2f(blurProg.u.u_dir, 1.6 / bw, 0); gl.uniform1f(blurProg.u.u_thr, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // 8) 顶层（血条、数字）画进场景缓冲，不参与泛光
  gl.viewport(0, 0, W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, fboS);
  useSprite(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); drawLayer(5, 1);
  // 9) 输出到屏幕（整数倍放大，最近邻）
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND);
  gl.viewport(0, canvas.height - H * K, W * K, H * K);
  fsq(finalProg, [['u_scene', texS], ['u_bloom', texB1]]);
  const u = finalProg.u;
  gl.uniform1f(u.u_bloomK, opt.bloom ? env.bloom : 0); gl.uniform1f(u.u_vig, env.vig); gl.uniform1f(u.u_flash, env.flash); gl.uniform1f(u.u_hurt, env.hurt);
  gl.uniform1f(u.u_sat, env.sat); gl.uniform4fv(u.u_tint, env.tint); gl.uniform2f(u.u_res, W, H); gl.uniform2f(u.u_off, Math.round(env.shake[0]), -Math.round(env.shake[1])); gl.uniform1f(u.u_chroma, env.chroma);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  GLR.stats = { sprites: counts[2], fx: counts[3] + counts[4], decals: counts[0] + counts[1], lights: nLights };
};
})(window.SF = window.SF || {});
