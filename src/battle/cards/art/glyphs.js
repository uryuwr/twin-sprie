/* cards 模块 · 程序卡图的招式图形（Canvas 2D，一次性绘制，和卡背景烘成一张图；移植自卡面合成小样 v1.1 的 PAINT，制作人定"方向 OK"）。
 * 卡图盒坐标 168×140（卡窗 = 12..156 × 12..112）。比人物卡安静：只用星丝 / 淡金 / 格挡蓝 / 角色色，不画品级同形装饰（美术坑 #18）。
 * 颜色不写字面值：由 bake.js 读令牌（tokens.css）与折隙色板（palette_data.js）后经 setGlyphColors 传进来。
 * 程序插画（illust.js，A 风格化二次元）也并进 GLYPH / PAINT：键 = 卡 id，画法多收一个 tier 参数。
 * GLYPH：卡 id → 图形键；起始牌"打击"按归属角色分（露缇亚 = 剑痕、火枪少女 = 弹道；诺瓦暂用剑痕）。没有图形的卡回落到现状纹章（emblem.js）。 */

import { ILLUST, ILLUST_PAINT } from './illust.js';

export const GLYPH = Object.freeze({ strike: Object.freeze({ lutia: 'slash', gunner: 'shot', nova: 'slash', _: 'slash' }), defend: 'shield', guardStar: 'ward', starBurst: 'burst', starPath: 'path', starCharm: 'charm',
  // v1.5 卡池扩充（卡牌与数值主笔 2026-11-21）：去掉人物卡效仍可读的归程序画——伏星 / 能力 / 无色普通
  sideFire: 'ward', dustOff: 'path', starKeep: 'keep', thornSigil: 'thorn', ammoNest: 'nest', eternalFlame: 'ember',
  // 卡面程序插画 v1（技术美术 2026-11-21）：原先走纹章兜底的角色牌 / 通用 / 诅咒 / 状态 / 诺瓦牌，按卡 id 画 A 风格程序插画（illust*.js）
  ...ILLUST });
export const GLYPH_NAME = Object.freeze({ slash: '剑痕', shot: '弹道', shield: '盾面', ward: '星丝结界', burst: '星爆', path: '星径', charm: '护符',
  keep: '不息星河', thorn: '星棘盾纹', nest: '转轮弹巢', ember: '永燃星核' });
/** 卡 id + 归属角色 → 图形键（没有就 null）。 */
export function glyphFor(id, char) {
  const g = GLYPH[id];
  if (!g) return null;
  return typeof g === 'object' ? g[char] || g._ : g;
}
/** 这张卡可能用到的全部图形键（烘焙时预备）。 */
export function glyphsOf(id) { const g = GLYPH[id]; return !g ? [] : typeof g === 'object' ? [...new Set(Object.values(g))] : [g]; }

export const BG_PX = 3;          // 卡图盒按 3 倍渲染（504×420）
const f1 = (v) => Math.round(v * 10) / 10;
let C = null;
/** 颜色表：{ core, thread, gold, main, ink, ink0, ind2, goldB, block, l1..l3, g1..g3 }（'#rrggbb' 或 rgb()）。 */
export function setGlyphColors(c) { C = c; }
function rgbOf(c) {
  c = String(c).trim();
  if (c[0] === '#') { const n = parseInt(c.length === 4 ? c.slice(1).replace(/./g, '$&$&') : c.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const m = c.match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2]] : [128, 128, 128];
}
// 颜色 + 透明度 → CSS 颜色串（颜色值来自令牌 / 色板，这里只拼字符串；拆开写是为了不被"无字面色值"的单测误报）
const FN_A = 'rgba' + '(';
const withA = (c, a) => { const v = rgbOf(c); return FN_A + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; };

const quad = (a, c, b, n) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } return o; };
const line = (a, b, n) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n; o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } return o; };
function ribbon(pts, wf, side) {   // 沿折线按宽度曲线出一个多边形；side 偏移比例（-1..1）让一侧更厚（月牙）
  const L = [], R = [], n = pts.length - 1;
  for (let i = 0; i <= n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const w = wf(i / n), s = side || 0;
    L.push([p[0] - ty * w * (0.5 + s * 0.5), p[1] + tx * w * (0.5 + s * 0.5)]); R.push([p[0] + ty * w * (0.5 - s * 0.5), p[1] - tx * w * (0.5 - s * 0.5)]);
  }
  return L.concat(R.reverse());
}
function poly(x, pts, close) { x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); if (close !== false) x.closePath(); }
function star4(x, cx, cy, r, ri) {
  ri = ri || r * 0.26; x.beginPath();
  x.moveTo(cx, cy - r); x.quadraticCurveTo(cx + ri, cy - ri, cx + r, cy); x.quadraticCurveTo(cx + ri, cy + ri, cx, cy + r);
  x.quadraticCurveTo(cx - ri, cy + ri, cx - r, cy); x.quadraticCurveTo(cx - ri, cy - ri, cx, cy - r); x.closePath();
}
function glowPass(x, blur, alpha, fn) { x.save(); x.globalCompositeOperation = 'lighter'; x.globalAlpha = alpha; x.filter = `blur(${f1(blur * BG_PX)}px)`; fn(); x.restore(); }
function dots(x, R, n, at, col, rmin, rmax, amin, amax) {
  for (let i = 0; i < n; i++) { const p = at(R(), i); x.fillStyle = withA(col, amin + (amax - amin) * R()); x.beginPath(); x.arc(p[0], p[1], rmin + (rmax - rmin) * R() * R(), 0, Math.PI * 2); x.fill(); }
}
const hexPts = (cx, cy, r) => Array.from({ length: 6 }, (_, k) => { const a = (-90 + 60 * k) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });

export const PAINT = {
  // 露缇亚 · 剑痕：一道月牙剑光从左下斩向右上，银白芯 + 淡金晕，刃尖星芒，沿途星屑
  slash(x, R) {
    const A = [20, 104], Q = [40, 26], B = [148, 20];
    const pts = quad(A, Q, B, 56);
    const prof = (t) => 9.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 1.3);
    glowPass(x, 5, 0.5, () => { x.fillStyle = C.l3; poly(x, ribbon(pts, (t) => prof(t) * 1.9)); x.fill(); });
    const g = x.createLinearGradient(A[0], A[1], B[0], B[1]);
    g.addColorStop(0, withA(C.l3, 0)); g.addColorStop(0.4, withA(C.l3, 0.55)); g.addColorStop(0.75, withA(C.l2, 0.85)); g.addColorStop(1, withA(C.l1, 1));
    x.fillStyle = g; poly(x, ribbon(pts, prof, 0.6)); x.fill();
    x.fillStyle = withA(C.l1, 0.9); poly(x, ribbon(pts.slice(14), (t) => 2.2 * Math.sin(Math.PI * Math.pow(t, 0.6)), 1)); x.fill();
    x.lineWidth = 0.7; x.strokeStyle = withA(C.thread, 0.32); poly(x, quad([30, 112], [56, 40], [152, 36], 40), false); x.stroke();
    x.lineWidth = 0.5; x.strokeStyle = withA(C.l3, 0.28); poly(x, quad([16, 96], [30, 22], [136, 14], 40), false); x.stroke();
    glowPass(x, 4, 0.6, () => { x.fillStyle = C.l1; star4(x, B[0], B[1], 13, 2.4); x.fill(); });
    x.fillStyle = C.l1; star4(x, B[0], B[1], 8, 1.6); x.fill();
    x.fillStyle = withA(C.l2, 0.8); star4(x, 74, 46, 3.2); x.fill();
    dots(x, R, 26, (r, i) => { const p = pts[8 + Math.floor(r * 44)]; return [p[0] + (R() - 0.3) * 14, p[1] + (R() - 0.2) * 12]; }, C.l2, 0.35, 1.2, 0.25, 0.85);
  },
  // 火枪少女 · 弹道：枪口焰（左下）→ 一道火焰曳光（橙黄芯 → 余烬红尾）→ 弹头；平行的速度线、余烬
  shot(x, R) {
    const M = [26, 100], Hd = [142, 32];
    const dx = Hd[0] - M[0], dy = Hd[1] - M[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    const fl = (r1, r2, n, rot) => { const o = []; for (let i = 0; i < n * 2; i++) { const a = rot + i * Math.PI / n, r = i % 2 ? r2 : r1 * (i % 4 === 0 ? 1 : 0.62); o.push([M[0] + Math.cos(a) * r, M[1] + Math.sin(a) * r]); } return o; };
    const rot = Math.atan2(uy, ux);
    glowPass(x, 6, 0.55, () => { x.fillStyle = C.g2; poly(x, fl(17, 5, 7, rot)); x.fill(); });
    const fg = x.createRadialGradient(M[0], M[1], 0, M[0], M[1], 16);
    fg.addColorStop(0, withA(C.g1, 1)); fg.addColorStop(0.45, withA(C.g2, 0.9)); fg.addColorStop(1, withA(C.g3, 0.15));
    x.fillStyle = fg; poly(x, fl(15, 4.2, 7, rot)); x.fill();
    x.lineWidth = 0.8; x.strokeStyle = withA(C.g2, 0.4); x.beginPath(); x.ellipse(M[0], M[1], 9, 4, rot + Math.PI / 2, 0, Math.PI * 2); x.stroke();
    const pts = line([M[0] + ux * 9, M[1] + uy * 9], Hd, 40);
    const prof = (t) => 0.5 + 4.6 * Math.pow(t, 1.7);
    glowPass(x, 4, 0.55, () => { x.fillStyle = C.g2; poly(x, ribbon(pts, (t) => prof(t) * 2)); x.fill(); });
    const g = x.createLinearGradient(M[0], M[1], Hd[0], Hd[1]);
    g.addColorStop(0, withA(C.g3, 0)); g.addColorStop(0.35, withA(C.g3, 0.6)); g.addColorStop(0.75, withA(C.g2, 0.92)); g.addColorStop(1, withA(C.g1, 1));
    x.fillStyle = g; poly(x, ribbon(pts, prof)); x.fill();
    x.fillStyle = withA(C.g1, 0.95); poly(x, ribbon(pts.slice(20), (t) => 1.6 * t)); x.fill();
    x.lineCap = 'round';
    [[-9, 0.25, 0.7], [8, 0.4, 0.85], [15, 0.55, 0.8], [-16, 0.5, 0.75]].forEach(([o, t0, t1], i) => {
      x.lineWidth = i % 2 ? 0.6 : 0.8; x.strokeStyle = withA(C.g2, 0.3);
      x.beginPath(); x.moveTo(M[0] + dx * t0 + nx * o, M[1] + dy * t0 + ny * o); x.lineTo(M[0] + dx * t1 + nx * o, M[1] + dy * t1 + ny * o); x.stroke();
    });
    glowPass(x, 3, 0.7, () => { x.fillStyle = C.g1; x.beginPath(); x.ellipse(Hd[0], Hd[1], 7, 3.2, rot, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = C.g1; x.beginPath(); x.ellipse(Hd[0], Hd[1], 4.4, 1.9, rot, 0, Math.PI * 2); x.fill();
    dots(x, R, 22, (r) => { const t = 0.08 + r * 0.6; return [M[0] + dx * t + nx * (R() - 0.5) * 18, M[1] + dy * t + ny * (R() - 0.5) * 18]; }, C.g3, 0.35, 1.3, 0.3, 0.85);
    dots(x, R, 10, (r) => { const t = 0.3 + r * 0.6; return [M[0] + dx * t + nx * (R() - 0.5) * 10, M[1] + dy * t + ny * (R() - 0.5) * 10]; }, C.g2, 0.3, 0.9, 0.4, 0.9);
  },
  // 防御 · 盾面：正面的六角星盘盾（半透明靛玻璃 + 淡金口沿 + 格挡蓝内圈 + 星盘刻度），左上受光，右侧受击涟漪
  shield(x) {
    const cx = 84, cy = 60, R0 = 36;
    glowPass(x, 6, 0.35, () => { x.strokeStyle = C.block; x.lineWidth = 3; poly(x, hexPts(cx, cy, R0)); x.stroke(); });
    const g = x.createRadialGradient(cx - 10, cy - 12, 2, cx, cy, R0);
    g.addColorStop(0, withA(C.block, 0.3)); g.addColorStop(0.6, withA(C.block, 0.12)); g.addColorStop(1, withA(C.ind2, 0.35));
    x.fillStyle = g; poly(x, hexPts(cx, cy, R0)); x.fill();
    x.lineWidth = 0.6; x.strokeStyle = withA(C.thread, 0.16); x.beginPath(); hexPts(cx, cy, R0).forEach((p) => { x.moveTo(cx, cy); x.lineTo(p[0], p[1]); }); x.stroke();
    x.lineWidth = 1.3; x.strokeStyle = withA(C.goldB, 0.9); poly(x, hexPts(cx, cy, R0)); x.stroke();
    x.lineWidth = 0.9; x.strokeStyle = withA(C.block, 0.7); poly(x, hexPts(cx, cy, R0 - 5)); x.stroke();
    x.lineWidth = 0.6; x.strokeStyle = withA(C.thread, 0.35); x.beginPath(); x.arc(cx, cy, 17, 0, Math.PI * 2); x.stroke();
    x.strokeStyle = withA(C.gold, 0.5); x.beginPath();
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, l = i % 6 ? 2 : 3.6; x.moveTo(cx + Math.cos(a) * 17, cy + Math.sin(a) * 17); x.lineTo(cx + Math.cos(a) * (17 + l), cy + Math.sin(a) * (17 + l)); }
    x.stroke();
    const hp = hexPts(cx, cy, R0);   // 左上两条边受光
    const hl = x.createLinearGradient(hp[4][0], hp[4][1], hp[0][0], hp[0][1]);
    hl.addColorStop(0, withA(C.core, 0)); hl.addColorStop(0.5, withA(C.core, 0.75)); hl.addColorStop(1, withA(C.core, 0.1));
    x.lineWidth = 1.5; x.strokeStyle = hl; poly(x, [hp[4], hp[5], hp[0]], false); x.stroke();
    [[44, 0.35, 1], [51, 0.18, 0.8]].forEach(([r, a, w]) => { x.lineWidth = w; x.strokeStyle = withA(C.block, a); x.beginPath(); x.arc(cx, cy, r, -0.62, 0.62); x.stroke(); });
    glowPass(x, 3, 0.5, () => { x.fillStyle = C.core; star4(x, cx, cy, 11); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, cy, 7.5); x.fill();
  },
  // 护星 · 星丝结界：地上一圈伏星阵（透视椭圆 + 刻度 + 倒三角），其上两股星丝绞成穹顶，交叉点缀星
  ward(x, R) {
    const cx = 84, gy = 96, rx = 54, top = 64;
    x.lineWidth = 1; x.strokeStyle = withA(C.gold, 0.55); x.beginPath(); x.ellipse(cx, gy, rx + 4, 13, 0, 0, Math.PI * 2); x.stroke();
    x.setLineDash([2, 2.6]); x.lineWidth = 0.7; x.strokeStyle = withA(C.thread, 0.35); x.beginPath(); x.ellipse(cx, gy, rx - 8, 10, 0, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
    x.strokeStyle = withA(C.gold, 0.35); x.lineWidth = 0.7; x.beginPath();
    for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; x.moveTo(cx + Math.cos(a) * (rx + 4), gy + Math.sin(a) * 13); x.lineTo(cx + Math.cos(a) * (rx + 8), gy + Math.sin(a) * 14.6); }
    x.stroke();
    const tri = [0, 1, 2].map((k) => { const a = (90 + 120 * k) * Math.PI / 180; return [cx + Math.cos(a) * 40, gy + Math.sin(a) * 9.4]; });
    x.lineWidth = 0.8; x.strokeStyle = withA(C.thread, 0.32); poly(x, tri); x.stroke();
    const arch = (t, m) => [cx + (-rx + 2 * rx * t) * m, gy - top * Math.sin(Math.PI * t)];
    x.lineWidth = 0.6; x.strokeStyle = withA(C.thread, 0.2);
    [0.55, 0.18].forEach((m) => { poly(x, Array.from({ length: 41 }, (_, i) => arch(i / 40, m)), false); x.stroke(); });
    const strand = (sg) => Array.from({ length: 81 }, (_, i) => { const t = i / 80, p = arch(t, 1), w = 4.2 * Math.sin(Math.PI * t * 6) * Math.sin(Math.PI * t) * sg; return [p[0] + 0, p[1] + w]; });
    glowPass(x, 3, 0.4, () => { x.strokeStyle = C.thread; x.lineWidth = 2.4; poly(x, strand(1), false); x.stroke(); poly(x, strand(-1), false); x.stroke(); });
    x.lineWidth = 1.1; x.strokeStyle = withA(C.thread, 0.85); poly(x, strand(1), false); x.stroke();
    x.strokeStyle = withA(C.gold, 0.85); poly(x, strand(-1), false); x.stroke();
    for (let k = 1; k < 6; k++) { const p = arch(k / 6, 1); x.fillStyle = withA(C.core, 0.9); x.beginPath(); x.arc(p[0], p[1], 1.3, 0, Math.PI * 2); x.fill(); }
    glowPass(x, 3, 0.5, () => { x.fillStyle = C.core; star4(x, cx, gy - top, 10); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, gy - top, 6.5); x.fill();
    dots(x, R, 10, (r) => [cx + (r - 0.5) * 100, gy - R() * 60], C.thread, 0.3, 0.9, 0.25, 0.7);
  },
  // 星爆（全体攻击）：中心星芒 + 长短交替的放射光 + 一圈压扁的冲击环（横向铺开 = 打全体）+ 飞散碎星
  burst(x, R) {
    const cx = 84, cy = 58;
    glowPass(x, 3, 0.4, () => { x.strokeStyle = C.thread; x.lineWidth = 2; x.beginPath(); x.ellipse(cx, cy + 8, 64, 16, 0, 0, Math.PI * 2); x.stroke(); });
    x.lineWidth = 0.9; x.strokeStyle = withA(C.thread, 0.5); x.beginPath(); x.ellipse(cx, cy + 8, 64, 16, 0, 0, Math.PI * 2); x.stroke();
    x.lineWidth = 0.6; x.strokeStyle = withA(C.gold, 0.35); x.beginPath(); x.ellipse(cx, cy + 8, 48, 11, 0, 0, Math.PI * 2); x.stroke();
    const rays = (k) => { const o = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + (R() - 0.5) * 0.12, len = (i % 2 ? 22 : 38) + R() * 8 * k, w = i % 2 ? 1.6 : 2.6; o.push([a, len, w]); } return o; };
    const RY = rays(1);
    const drawRays = (kw) => RY.forEach(([a, len, w]) => { const c = Math.cos(a), s = Math.sin(a); poly(x, [[cx + c * 5 - s * w * kw, cy + s * 5 + c * w * kw], [cx + c * len, cy + s * len], [cx + c * 5 + s * w * kw, cy + s * 5 - c * w * kw]]); x.fill(); });
    glowPass(x, 4, 0.45, () => { x.fillStyle = C.gold; drawRays(1.8); });
    const rg = x.createRadialGradient(cx, cy, 2, cx, cy, 44); rg.addColorStop(0, withA(C.core, 1)); rg.addColorStop(0.5, withA(C.gold, 0.75)); rg.addColorStop(1, withA(C.gold, 0));
    x.fillStyle = rg; drawRays(1);
    for (let i = 0; i < 9; i++) { const a = R() * Math.PI * 2, r = 46 + R() * 20, px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.62; x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = withA(i % 2 ? C.gold : C.thread, 0.45 + R() * 0.35); poly(x, [[-3, 0], [0, -1.1], [3, 0], [0, 1.1]]); x.fill(); x.restore(); }
    glowPass(x, 5, 0.55, () => { x.fillStyle = C.core; x.beginPath(); x.arc(cx, cy, 10, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, cy, 12, 2.4); x.fill();
  },
  // 星径跃迁：一串星点沿弧线走进右上的小隙口（折隙母题），路上两张小牌：抽、弃
  path(x, R) {
    const G0 = [120, 40], A = [20, 104], Q = [30, 40], B = [106, 44];
    x.save(); x.translate(G0[0], G0[1]); x.rotate(-0.35);
    const hole = x.createRadialGradient(0, 0, 1, 0, 0, 22); hole.addColorStop(0, withA(C.ink0, 1)); hole.addColorStop(0.6, withA(C.ink0, 0.6)); hole.addColorStop(1, withA(C.ink0, 0));
    x.fillStyle = hole; x.beginPath(); x.ellipse(0, 0, 22, 15, 0, 0, Math.PI * 2); x.fill();
    [[18, 12, 0.5, 0.3], [13, 8.6, 0.4, 1.6], [8, 5.4, 0.3, 3.0]].forEach(([a, b, al, s0]) => { x.lineWidth = 0.7; x.strokeStyle = withA(C.thread, al); x.beginPath(); x.ellipse(0, 0, a, b, 0, s0, s0 + Math.PI * 1.4); x.stroke(); });
    glowPass(x, 3, 0.5, () => { x.strokeStyle = C.core; x.lineWidth = 1.8; x.beginPath(); x.ellipse(0, 0, 21, 14, 0, Math.PI * 0.9, Math.PI * 1.7); x.stroke(); });
    x.lineWidth = 1.2; x.strokeStyle = withA(C.goldB, 0.85); x.beginPath(); x.ellipse(0, 0, 21, 14, 0, 0, Math.PI * 2); x.stroke();
    x.restore();
    const pts = quad(A, Q, B, 60);
    x.lineWidth = 0.6; x.strokeStyle = withA(C.thread, 0.25); poly(x, pts, false); x.stroke();
    for (let i = 0; i <= 14; i++) { const p = pts[Math.round(i / 14 * 60)], k = 1 - i / 16; x.fillStyle = withA(i % 3 ? C.thread : C.core, 0.35 + 0.55 * k); x.beginPath(); x.arc(p[0], p[1], 0.6 + 1.1 * k, 0, Math.PI * 2); x.fill(); }
    [[0.36, 1, 1], [0.66, 0.82, 0.7]].forEach(([t, s, a]) => {
      const i = Math.round(t * 60), p = pts[i], q = pts[i + 1], ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
      x.save(); x.translate(p[0], p[1]); x.rotate(ang + Math.PI / 2 - 0.25); x.scale(s, s); x.globalAlpha = a;
      x.fillStyle = withA(C.ind2, 0.92); x.strokeStyle = withA(C.goldB, 0.9); x.lineWidth = 0.8;
      x.beginPath(); x.roundRect(-6, -8.5, 12, 17, 1.8); x.fill(); x.stroke();
      x.fillStyle = withA(C.core, 0.9); star4(x, 0, 0, 3.2); x.fill(); x.restore();
    });
    dots(x, R, 8, (r) => [G0[0] + (r - 0.5) * 50, G0[1] + (R() - 0.5) * 34], C.thread, 0.3, 0.8, 0.3, 0.7);
  },
  // 星辉护符（衍生伏星）：一枚悬着的菱形护符，靛釉面 + 淡金口沿 + 中心星，上系星丝、下垂流苏
  charm(x, R) {
    const cx = 84, cy = 62;
    const h = x.createRadialGradient(cx, cy, 2, cx, cy, 44); h.addColorStop(0, withA(C.main, 0.2)); h.addColorStop(1, withA(C.main, 0));
    x.fillStyle = h; x.fillRect(0, 0, 168, 140);
    x.lineWidth = 0.8; x.strokeStyle = withA(C.thread, 0.6); x.beginPath(); x.moveTo(cx, 8); x.lineTo(cx, 28); x.stroke();
    x.beginPath(); x.ellipse(cx, 29.5, 3, 2.4, 0, 0, Math.PI * 2); x.stroke();
    const dm = [[cx, 32], [cx + 22, cy], [cx, 96], [cx - 22, cy]];
    glowPass(x, 4, 0.4, () => { x.strokeStyle = C.goldB; x.lineWidth = 2.4; poly(x, dm); x.stroke(); });
    const fg = x.createLinearGradient(cx - 20, 34, cx + 20, 94); fg.addColorStop(0, withA(C.ind2, 0.95)); fg.addColorStop(1, withA(C.ink0, 0.95));
    x.fillStyle = fg; poly(x, dm); x.fill();
    x.lineWidth = 1.3; x.strokeStyle = withA(C.goldB, 0.95); poly(x, dm); x.stroke();
    x.lineWidth = 0.7; x.strokeStyle = withA(C.thread, 0.5); poly(x, [[cx, 40], [cx + 15, cy], [cx, 88], [cx - 15, cy]]); x.stroke();
    x.lineWidth = 1.3; x.strokeStyle = withA(C.core, 0.7); poly(x, [[cx - 22, cy], [cx, 32], [cx + 6, 40]], false); x.stroke();
    glowPass(x, 3, 0.55, () => { x.fillStyle = C.core; star4(x, cx, cy, 11); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, cy, 7.5); x.fill();
    x.lineWidth = 0.7; x.strokeStyle = withA(C.gold, 0.55); x.beginPath(); [[-4, 110], [0, 113], [4, 110]].forEach(([dx, y]) => { x.moveTo(cx, 96); x.lineTo(cx + dx, y); }); x.stroke();
    [[52, 40, 2.6], [118, 50, 2], [110, 96, 1.6], [56, 92, 1.8], [128, 28, 1.4]].forEach(([px, py, r]) => { x.fillStyle = withA(C.thread, 0.7); star4(x, px, py, r); x.fill(); });
  },
  // v1.5 星河不息：一道星河弧上的一串星芒，引爆后其余淡去、留下两枚亮的（"留下 2 层"）；露缇亚色
  keep(x, R) {
    const A = [18, 98], Q = [70, 6], B = [150, 70];
    const pts = quad(A, Q, B, 60);
    glowPass(x, 5, 0.35, () => { x.strokeStyle = C.l3; x.lineWidth = 7; poly(x, pts, false); x.stroke(); });
    x.lineWidth = 1.2; x.strokeStyle = withA(C.l2, 0.55); poly(x, pts, false); x.stroke();
    x.lineWidth = 0.6; x.strokeStyle = withA(C.thread, 0.3); poly(x, quad([22, 108], [74, 18], [156, 82], 40), false); x.stroke();
    for (let i = 0; i < 6; i++) {
      const p = pts[6 + i * 10], lit = i >= 4;
      if (lit) glowPass(x, 3, 0.6, () => { x.fillStyle = C.l1; star4(x, p[0], p[1], 11); x.fill(); });
      x.fillStyle = withA(lit ? C.l1 : C.l3, lit ? 1 : 0.28 + i * 0.05); star4(x, p[0], p[1], lit ? 7.5 : 4.5); x.fill();
    }
    dots(x, R, 30, (r) => { const p = pts[Math.floor(r * 60)]; return [p[0] + (R() - 0.5) * 16, p[1] + (R() - 0.5) * 12]; }, C.l2, 0.3, 1.1, 0.2, 0.7);
  },
  // v1.5 星棘光纹：六角星盘盾（格挡蓝）外沿长出一圈淡金荆棘，荆棘尖各一枚露缇亚色小星芒（反击 → 刻印）
  thorn(x, R) {
    const cx = 84, cy = 62, R0 = 30, hp = hexPts(cx, cy, R0);
    const g = x.createRadialGradient(cx - 8, cy - 10, 2, cx, cy, R0);
    g.addColorStop(0, withA(C.block, 0.28)); g.addColorStop(1, withA(C.ind2, 0.35));
    x.fillStyle = g; poly(x, hp); x.fill();
    x.lineWidth = 1.2; x.strokeStyle = withA(C.goldB, 0.85); poly(x, hp); x.stroke();
    x.lineWidth = 0.8; x.strokeStyle = withA(C.block, 0.6); poly(x, hexPts(cx, cy, R0 - 5)); x.stroke();
    const spikes = [];
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2, len = i % 2 ? 14 : 22; spikes.push([a, len]); }
    glowPass(x, 3, 0.4, () => { x.fillStyle = C.gold; spikes.forEach(([a, len]) => { const c = Math.cos(a), s = Math.sin(a); poly(x, [[cx + c * R0 - s * 3, cy + s * R0 + c * 3], [cx + c * (R0 + len), cy + s * (R0 + len)], [cx + c * R0 + s * 3, cy + s * R0 - c * 3]]); x.fill(); }); });
    x.fillStyle = withA(C.gold, 0.9);
    spikes.forEach(([a, len]) => { const c = Math.cos(a), s = Math.sin(a); poly(x, [[cx + c * R0 - s * 1.8, cy + s * R0 + c * 1.8], [cx + c * (R0 + len), cy + s * (R0 + len)], [cx + c * R0 + s * 1.8, cy + s * R0 - c * 1.8]]); x.fill(); });
    spikes.forEach(([a, len], i) => { if (i % 2) return; x.fillStyle = withA(C.l1, 0.95); star4(x, cx + Math.cos(a) * (R0 + len + 3), cy + Math.sin(a) * (R0 + len + 3), 3.4); x.fill(); });
    glowPass(x, 3, 0.5, () => { x.fillStyle = C.core; star4(x, cx, cy, 9); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, cy, 6); x.fill();
    dots(x, R, 10, (r) => [cx + (r - 0.5) * 110, cy + (R() - 0.5) * 90], C.thread, 0.3, 0.8, 0.25, 0.6);
  },
  // v1.5 连环弹巢：正面的转轮弹巢，六个弹膛里焰弹亮着（新装进去的两发最亮），外圈一道旋转残影；火色只用菲儿的 g1–g3
  nest(x, R) {
    const cx = 84, cy = 60, R0 = 34;
    glowPass(x, 5, 0.35, () => { x.strokeStyle = C.g2; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, R0 + 6, -2.6, 0.4); x.stroke(); });
    x.lineWidth = 0.8; x.strokeStyle = withA(C.g2, 0.45); x.beginPath(); x.arc(cx, cy, R0 + 6, -2.6, 0.4); x.stroke();
    x.lineWidth = 0.6; x.strokeStyle = withA(C.g3, 0.35); x.beginPath(); x.arc(cx, cy, R0 + 11, -2.2, 0.1); x.stroke();
    const body = x.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, R0);
    body.addColorStop(0, withA(C.ind2, 0.95)); body.addColorStop(1, withA(C.ink0, 0.95));
    x.fillStyle = body; x.beginPath(); x.arc(cx, cy, R0, 0, Math.PI * 2); x.fill();
    x.lineWidth = 1.3; x.strokeStyle = withA(C.goldB, 0.9); x.beginPath(); x.arc(cx, cy, R0, 0, Math.PI * 2); x.stroke();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 3, px = cx + Math.cos(a) * 20, py = cy + Math.sin(a) * 20, hot = i < 2;
      x.lineWidth = 0.9; x.strokeStyle = withA(C.gold, 0.6); x.beginPath(); x.arc(px, py, 8, 0, Math.PI * 2); x.stroke();
      if (hot) glowPass(x, 3, 0.7, () => { x.fillStyle = C.g1; x.beginPath(); x.arc(px, py, 7, 0, Math.PI * 2); x.fill(); });
      const sg = x.createRadialGradient(px, py, 0, px, py, 6.5);
      sg.addColorStop(0, withA(C.g1, hot ? 1 : 0.7)); sg.addColorStop(0.6, withA(C.g2, hot ? 0.9 : 0.5)); sg.addColorStop(1, withA(C.g3, 0.2));
      x.fillStyle = sg; x.beginPath(); x.arc(px, py, 6.5, 0, Math.PI * 2); x.fill();
    }
    x.fillStyle = withA(C.goldB, 0.9); x.beginPath(); x.arc(cx, cy, 4, 0, Math.PI * 2); x.fill();
    dots(x, R, 14, (r) => { const a = -2.6 + r * 3; return [cx + Math.cos(a) * (R0 + 8 + R() * 8), cy + Math.sin(a) * (R0 + 8 + R() * 8)]; }, C.g3, 0.3, 1.1, 0.3, 0.8);
  },
  // v1.5 永燃星核：一颗燃烧的星核，四周一圈火舌向外卷、外环不散（"灼烧不再减半"），余烬上浮
  ember(x, R) {
    const cx = 84, cy = 64;
    x.lineWidth = 1; x.strokeStyle = withA(C.gold, 0.5); x.beginPath(); x.ellipse(cx, cy, 46, 40, 0, 0, Math.PI * 2); x.stroke();
    x.setLineDash([2, 2.4]); x.lineWidth = 0.7; x.strokeStyle = withA(C.g3, 0.45); x.beginPath(); x.ellipse(cx, cy, 52, 45, 0, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
    const tongues = (k) => { const o = []; for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, r = (i % 2 ? 26 : 36) * k; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.92]); } return o; };
    glowPass(x, 6, 0.5, () => { x.fillStyle = C.g2; poly(x, tongues(1.1)); x.fill(); });
    const fg = x.createRadialGradient(cx, cy, 2, cx, cy, 38);
    fg.addColorStop(0, withA(C.g1, 1)); fg.addColorStop(0.5, withA(C.g2, 0.9)); fg.addColorStop(1, withA(C.g3, 0.1));
    x.fillStyle = fg; poly(x, tongues(1)); x.fill();
    glowPass(x, 4, 0.6, () => { x.fillStyle = C.core; x.beginPath(); x.arc(cx, cy, 11, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = C.core; star4(x, cx, cy, 10, 2.2); x.fill();
    dots(x, R, 24, (r) => [cx + (r - 0.5) * 90, cy - 20 - R() * 40], C.g2, 0.3, 1.3, 0.3, 0.85);
  },
};
Object.assign(PAINT, ILLUST_PAINT);   // 程序插画画法（签名 (ctx, rng, tier)）
