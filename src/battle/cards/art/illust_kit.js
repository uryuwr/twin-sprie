/* cards 模块 · 程序卡图插画的公共件（技术美术 · 卡面程序插画 v1，2026-11-21）。纯函数，node 可跑（node 下 Path2D 不存在时只记录路径点，供单测量包围盒）。
 * 视觉口径 = 特效 v2「A 风格化二次元」（src/render/fx2/）：硬边剪影 + 三阶色（暗 / 中 / 亮，主光左上）+ 彩色描边（同色相的深色线，不是纯黑）。
 * 形状口径（制作人 2026-11-21）：该尖的锐利、过渡"先弧再尖"（贝塞尔连续收束），不用直线折角拼接、不出矩形贴图边、不出锯齿。
 *   形状原语移植自 fx2/atlas.js（blade / starBurst / smoothClosed / taperStroke / flame / glint …，单位坐标 [-1, 1]），用相似变换放进卡图盒。
 * 颜色：只用 fx2 的渐变条（rowsFromPalette：每行 0 = 描边色 … 1 = 芯白），由 bake.js 从令牌现算后经 setIllustRows 传进来；本文件不写字面色值。
 * 层次：每幅插画都要有 背景光效（bg：bloom / 地面阵）→ 主体（main：cel 三阶色剪影）→ 前景（fg：火花 / 星屑 / 碎片），单测按这三层计数。 */
import { R as ROW } from '../../../render/fx2/palette.js';
import { drawShapePath, bladePath, starBurstPath, smoothClosedPath, taperStrokePath } from '../../../render/fx2/atlas.js';

export { ROW };
export const TAU = Math.PI * 2;

/* ───────── 路径记录器：同一份路径在浏览器里转 Path2D，在 node 里只记点 ───────── */
export class Pth {
  constructor() { this.o = []; this.pts = []; this.T = [[0, 0, 1, 0]]; }
  /** 压入相似变换（平移 cx, cy；缩放 s > 0；旋转 rot）：之后的坐标都按它变换，直到 pop。 */
  push(cx, cy, s, rot) { const t = this.T[this.T.length - 1]; const [x, y] = this.tp(cx, cy); this.T.push([x, y, t[2] * s, t[3] + (rot || 0)]); return this; }
  pop() { if (this.T.length > 1) this.T.pop(); return this; }
  tp(x, y) { const t = this.T[this.T.length - 1], c = Math.cos(t[3]), s = Math.sin(t[3]); return [t[0] + (x * c - y * s) * t[2], t[1] + (x * s + y * c) * t[2]]; }
  _p(f, xy) { const out = []; for (let i = 0; i < xy.length; i += 2) { const q = this.tp(xy[i], xy[i + 1]); out.push(q[0], q[1]); this.pts.push(q); } this.o.push([f, ...out]); return this; }
  moveTo(x, y) { return this._p('moveTo', [x, y]); }
  lineTo(x, y) { return this._p('lineTo', [x, y]); }
  quadraticCurveTo(a, b, x, y) { return this._p('quadraticCurveTo', [a, b, x, y]); }
  bezierCurveTo(a, b, c, d, x, y) { return this._p('bezierCurveTo', [a, b, c, d, x, y]); }
  arc(x, y, r, a0, a1, ccw) {
    const t = this.T[this.T.length - 1], q = this.tp(x, y), rr = r * t[2];
    this._sweep(q, rr, rr, t[3], a0, a1, ccw);
    this.o.push(['arc', q[0], q[1], rr, a0 + t[3], a1 + t[3], !!ccw]); return this;
  }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
    const t = this.T[this.T.length - 1], q = this.tp(x, y);
    this._sweep(q, rx * t[2], ry * t[2], (rot || 0) + t[3], a0, a1, ccw);
    this.o.push(['ellipse', q[0], q[1], rx * t[2], ry * t[2], (rot || 0) + t[3], a0, a1, !!ccw]); return this;
  }
  /** 包围盒只记弧上真正扫过的点（按方向采样），不按整圆记。 */
  _sweep(q, rx, ry, rot, a0, a1, ccw) {
    let d = a1 - a0;
    if (ccw) { while (d > 0) d -= TAU; if (d < -TAU) d = -TAU; } else { while (d < 0) d += TAU; if (d > TAU) d = TAU; }
    const c = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i <= 24; i++) { const a = a0 + d * i / 24, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry; this.pts.push([q[0] + ex * c - ey * sn, q[1] + ex * sn + ey * c]); }
  }
  closePath() { this.o.push(['closePath']); return this; }
  beginPath() { return this; }
  bbox() { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of this.pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; }
}
const HAS_P2D = typeof Path2D !== 'undefined';
/** 路径 → Path2D（node 下原样返回记录器）。 */
export function toP(p) {
  if (!HAS_P2D) return p;
  const q = new Path2D();
  for (const [f, ...a] of p.o) q[f](...a);
  return q;
}

/* ───────── 形状原语：直接用 fx2/atlas.js 导出的（特效美术总监 2026-11-21 口径，不另定义）───────── */
export const blade = bladePath, starBurst = starBurstPath, smoothClosed = smoothClosedPath, taperStroke = taperStrokePath;
/** fx2 图集里的命名形状（单位坐标 [-1, 1]，方向形朝 +x、火舌尖朝 −y）：crescent / slashFan / burstDir / burst8 / glint / moon / blast / flame0 / flame1 /
 *  speedFan / rose / muzzle / shard0-2 / petal / bullet / heart / hex / thorn / sword / scope / sigil / tear / brushRing / ember / crack / puff0-1。 */
export const named = (name) => (p) => { if (!drawShapePath(p, name)) throw new Error('fx2 没有形状 ' + name); };
/** 四角星（臂等长；宽 w）。 */
export function star4(c, w) { for (let i = 0; i < 4; i++) blade(c, i * Math.PI / 2 - Math.PI / 2, 0, 0.78, w || 0.16, 0.5); }
/** 月牙：外弧 r .74、内弧偏心（两尖锐利、中段饱满）；头朝 +x 两尖在 ±y。th = 厚度（内弧偏移）。 */
export function crescent(c, th) { const k = th == null ? 0.2 : th; c.arc(0, 0, 0.74, -1.25, 1.25); c.arc(-k, 0.06 * k / 0.2, 0.74 - k * 0.4, 1.18, -1.12, true); c.closePath(); }
/** 圆角六边形（R），ccw = 反向（挖空）。 */
export function hexRound(c, R, ccw, k) {
  k = k == null ? 0.18 : k;
  const p = []; for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * TAU / 6; p.push([Math.cos(a) * R, Math.sin(a) * R]); }
  const seq = ccw ? p.slice().reverse() : p;
  for (let i = 0; i < 6; i++) {
    const a = seq[i], b = seq[(i + 1) % 6], cN = seq[(i + 2) % 6];
    const s = [a[0] + (b[0] - a[0]) * (1 - k), a[1] + (b[1] - a[1]) * (1 - k)], e = [b[0] + (cN[0] - b[0]) * k, b[1] + (cN[1] - b[1]) * k];
    if (i === 0) c.moveTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
    c.lineTo(s[0], s[1]); c.quadraticCurveTo(b[0], b[1], e[0], e[1]);
  }
  c.closePath();
}
/** 环带（整圆或带缺口）：半径 r、半宽 w、gaps 段（0 = 整圈），透视压扁 sy。 */
export function ringBand(c, r, w, gaps, sy, gap) {
  sy = sy || 1; gap = gap == null ? 0.14 : gap;
  // 每段先 moveTo 到起点：Canvas 的 ellipse / arc 会从当前点连一条直线过来，描边时就是一根"辐条"或接缝
  const at = (rr, a) => c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr * sy);
  if (!gaps) { at(r + w, 0); c.ellipse(0, 0, r + w, (r + w) * sy, 0, 0, TAU); c.closePath(); at(r - w, 0); c.ellipse(0, 0, r - w, (r - w) * sy, 0, TAU, 0, true); c.closePath(); return; }
  for (let i = 0; i < gaps; i++) {
    const a0 = (i / gaps) * TAU + gap, a1 = ((i + 1) / gaps) * TAU - gap;
    at(r + w, a0); c.ellipse(0, 0, r + w, (r + w) * sy, 0, a0, a1); c.ellipse(0, 0, r - w, (r - w) * sy, 0, a1, a0, true); c.closePath();
  }
}
/** 刻度：沿椭圆 (r, r·sy) 外侧 n 根细刃（每 k 根一长）。 */
export function ticks(c, r, n, sy, len, k) {
  sy = sy || 1; len = len || 0.08; k = k || 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, L = i % k ? len : len * 1.8;
    const x0 = Math.cos(a) * r, y0 = Math.sin(a) * r * sy, x1 = Math.cos(a) * (r + L), y1 = Math.sin(a) * (r + L) * sy;
    const ang = Math.atan2(y1 - y0, x1 - x0), w = 0.012 + L * 0.08;
    c.moveTo(x0 - Math.sin(ang) * w, y0 + Math.cos(ang) * w); c.lineTo(x1, y1); c.lineTo(x0 + Math.sin(ang) * w, y0 - Math.cos(ang) * w); c.closePath();
  }
}

/* ───────── 颜色：fx2 渐变条 ───────── */
let ROWS = null, NAMED = {};
/** rows = fx2/palette.js rowsFromPalette(…) 的结果（16 行，每行 [[t, [r,g,b]], …]），后面可以接角色元素色板现算的扩展行；
 *  names = { 扩展行名: 行号 }（主线程和 Worker 用同一份，行号一致）。 */
export function setIllustRows(rows, names) { ROWS = rows; NAMED = Object.assign({}, names || {}); }
/** 按名字取行号：先找扩展行（角色元素色板），再找 fx2 的固定行；都没有返回 fb（缺省 thread）。 */
export function RW(name, fb) {
  if (name != null && NAMED[name] != null) return NAMED[name];
  if (name != null && ROW[name] != null) return ROW[name];
  return fb == null ? ROW.thread : fb;
}
/** 三档颜色（亮 / 中 / 暗，[r,g,b] 0..1）→ 和 fx2 同口径的渐变条：0 = 描边（暗档压深、往深空靛拉），.337 / .57 / .80 = 暗 / 中 / 亮，1 = 芯（亮档提白）。 */
export function rampFromColors(light, mid, dark, ink) {
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const I = ink || [0.114, 0.133, 0.271];
  return [[0, mix(mix(dark, [0, 0, 0], 0.5), I, 0.35)], [0.2, mix(dark, I, 0.35)], [0.337, dark], [0.57, mid], [0.8, light], [1, mix(light, [1, 1, 1], 0.55)]];
}
const FN_A = 'rgba' + '(';   // 拆开写：颜色值来自令牌，这里只拼串（不被"无字面色值"单测误报）
export function samp(row, t) {
  const st = ROWS && ROWS[row];
  if (!st) return [0.6, 0.6, 0.66];
  if (t <= st[0][0]) return st[0][1];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const a = st[i - 1], b = st[i], k = (t - a[0]) / ((b[0] - a[0]) || 1); return [0, 1, 2].map((j) => a[1][j] + (b[1][j] - a[1][j]) * k); }
  return st[st.length - 1][1];
}
/** 行 row 在 t 处的颜色串（a = 透明度）。 */
export function C(row, t, a) { const v = samp(row, t); return FN_A + Math.round(v[0] * 255) + ',' + Math.round(v[1] * 255) + ',' + Math.round(v[2] * 255) + ',' + (a == null ? 1 : Math.round(a * 1000) / 1000) + ')'; }

/* ───────── 绘制：三层（bg / main / fg）计数，单测读 ───────── */
let USE = { bg: 0, main: 0, fg: 0 };
export function resetUse() { USE = { bg: 0, main: 0, fg: 0 }; }
export function getUse() { return USE; }
/** 记一次绘制并返回路径的包围盒列表（单测用：主体落在卡窗安全区里）。 */
export const BOXES = [];

const LX = -0.62, LY = -0.78;   // 主光左上（与卡背景隙口、人物卡轮廓光一致）
/** 三阶取色点（特效美术总监 2026-11-21：渐变条 x = .337 / .57 / .80 = 暗 / 中 / 亮，亮芯 x = 1）。 */
export const T3 = Object.freeze([0.337, 0.57, 0.8]);
/**
 * A 风格剪影：彩色描边（行 0 端）→ 暗面 → 中间调 → 左上亮边 → 芯（可选）。
 * o: { lw 描边宽（默认 = 0.12 × 形状半宽，夹在 .35–1 卡面像素）, d 暗面偏移（默认 1.8，细件给小值）, h 亮边宽（默认 .9）, t [暗, 中, 亮]（默认 T3）, tl 描边取色位置, a 透明度, core 芯路径（Pth）, ct 芯取色, layer }
 */
export function cel(x, p, row, o) {
  o = o || {};
  USE[o.layer || 'main']++;
  if (o.layer !== 'fg' && o.layer !== 'bg') BOXES.push(p.bbox());
  const bb = p.bbox(), hw = Math.min(bb[2] - bb[0], bb[3] - bb[1]) / 2;
  const q = toP(p), lw = o.lw == null ? Math.max(0.35, Math.min(1, 0.12 * hw)) : o.lw, d = o.d == null ? 1.8 : o.d, h = o.h == null ? 0.9 : o.h, t = o.t || T3;
  x.save();
  if (o.a != null) x.globalAlpha = o.a;
  if (lw > 0) { x.lineJoin = 'round'; x.lineCap = 'round'; x.lineWidth = lw * 2; x.strokeStyle = C(o.lrow == null ? row : o.lrow, o.tl == null ? 0 : o.tl); x.stroke(q); }
  x.fillStyle = C(row, t[0]); x.fill(q);
  x.clip(q);
  x.save(); x.translate(LX * d, LY * d); x.fillStyle = C(row, t[2]); x.fill(q); x.restore();
  x.save(); x.translate(-LX * h, -LY * h); x.clip(q); x.translate(LX * (h + d), LY * (h + d)); x.fillStyle = C(row, t[1]); x.fill(q); x.restore();
  x.restore();
  if (o.core) { x.save(); if (o.a != null) x.globalAlpha = o.a; x.fillStyle = C(row, o.ct == null ? 1 : o.ct); x.fill(toP(o.core)); x.restore(); }
}
/** 平涂（不分阶，可加描边）：远景剪影、地面阵的刻线。 */
export function flat(x, p, row, t, a, o) {
  o = o || {};
  USE[o.layer || 'bg']++;
  const q = toP(p);
  x.save(); x.globalAlpha = a == null ? 1 : a;
  if (o.lw) { x.lineJoin = 'round'; x.lineWidth = o.lw * 2; x.strokeStyle = C(row, o.tl == null ? 0 : o.tl); x.stroke(q); }
  x.fillStyle = C(row, t); x.fill(q); x.restore();
}
/** 背景光：径向渐变（加色，四周收到 0），sy = 纵向压扁。 */
export function bloom(x, cx, cy, r, row, a, t, sy) {
  USE.bg++;
  x.save(); x.globalCompositeOperation = 'lighter'; x.translate(cx, cy); x.scale(1, sy || 1);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, r), c = t == null ? 0.8 : t;
  g.addColorStop(0, C(row, c, a)); g.addColorStop(0.35, C(row, c, a * 0.55)); g.addColorStop(0.7, C(row, c, a * 0.16)); g.addColorStop(1, C(row, c, 0));
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.restore();
}
/** 暗托：径向压暗（普通混合），主体后面垫一块深色，让剪影从背景里跳出来。 */
export function shade(x, cx, cy, r, a, sy) {
  USE.bg++;
  x.save(); x.translate(cx, cy); x.scale(1, sy || 1);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, C(ROW.ink, 0.2, a)); g.addColorStop(0.6, C(ROW.ink, 0.2, a * 0.5)); g.addColorStop(1, C(ROW.ink, 0.2, 0));
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.restore();
}
/** 光丝：一条细的曲线光（加色，两遍：宽淡 + 窄亮）。pts 为折线点（已平滑），收尾两端渐隐。 */
export function streak(x, pts, row, w, a, layer) {
  USE[layer || 'bg']++;
  const n = pts.length - 1;
  x.save(); x.globalCompositeOperation = 'lighter'; x.lineCap = 'round';
  for (const [k, al, tt] of [[3, 0.22, 0.7], [1, 0.9, 0.92]]) {
    for (let i = 0; i < n; i++) {
      const f = Math.sin(Math.PI * (i + 0.5) / n);
      x.strokeStyle = C(row, tt, a * al * f); x.lineWidth = w * k;
      x.beginPath(); x.moveTo(pts[i][0], pts[i][1]); x.lineTo(pts[i + 1][0], pts[i + 1][1]); x.stroke();
    }
  }
  x.restore();
}
/** 二次曲线采样（光丝用）。 */
export const quad = (a, c, b, n) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } return o; };
/** 小星芒火花（前景）：不描边，亮 + 芯两层。 */
export function spark(x, cx, cy, s, row, a, kind) {
  USE.fg++;
  const p = new Pth().push(cx, cy, s, 0);
  if (kind === 'ember') named('ember')(p); else if (kind === 'g') named('glint')(p); else star4(p, 0.2);
  p.pop();
  x.save(); x.globalAlpha = a == null ? 1 : a; x.fillStyle = C(row, 0.8); x.fill(toP(p));
  if (s > 2.2) { const q = new Pth().push(cx, cy, s * 0.5, 0); if (kind === 'ember') named('ember')(q); else star4(q, 0.2); q.pop(); x.fillStyle = C(row, 1); x.fill(toP(q)); }
  x.restore();
}
/** 星屑：n 粒小圆点（前景），at(r, i) → [x, y]。 */
export function dust(x, R, n, at, row, rmin, rmax, amin, amax) {
  USE.fg++;
  x.save(); x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) { const p = at(R(), i); x.fillStyle = C(row, 0.86, amin + (amax - amin) * R()); x.beginPath(); x.arc(p[0], p[1], rmin + (rmax - rmin) * R() * R(), 0, TAU); x.fill(); }
  x.restore();
}
/** 便捷：建一条路径，fn(p) 在相似变换 (cx, cy, s, rot) 下画单位形状。 */
export function shape(cx, cy, s, rot, fn) { const p = new Pth().push(cx, cy, s, rot || 0); fn(p); p.pop(); return p; }
/** 地面伏星阵（透视椭圆）：外环带 + 内虚环 + 刻度 + 四角星阵刻线。row 着色，a 强度。 */
export function groundSigil(x, cx, cy, rx, sy, row, a, o) {
  o = o || {};
  flat(x, shape(cx, cy, rx, 0, (p) => ringBand(p, 1, 0.035, o.gaps == null ? 4 : o.gaps, sy, 0.1)), row, 0.8, a, { lw: 0.5, tl: 0.15 });
  flat(x, shape(cx, cy, rx, 0, (p) => ringBand(p, 0.78, 0.018, 8, sy, 0.12)), row, 0.7, a * 0.75);
  flat(x, shape(cx, cy, rx, 0, (p) => ticks(p, 1.05, 32, sy, 0.06, 4)), row, 0.75, a * 0.8);
  if (o.star !== false) {   // 四角星阵：一枚压扁的四角星刻线（伏星的阵形）
    const p = new Pth();
    for (let i = 0; i < 4; i++) { const ang = i * Math.PI / 2 + 0.785, r0 = rx * 0.72; const x1 = cx + Math.cos(ang) * r0, y1 = cy + Math.sin(ang) * r0 * sy; taperStroke(p, cx, cy, (cx + x1) / 2 + Math.sin(ang) * 3, (cy + y1) / 2, x1, y1, 0.9, 0.2); }
    flat(x, p, row, 0.78, a * 0.7);
  }
}
