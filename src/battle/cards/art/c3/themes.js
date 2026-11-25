/* 卡面 C v2 · 招式主题（主体）与系列背景（技术美术 2026-11-22）。
 * v1 的问题：主体总是武器本体（一页 22 把斜放的剑）。v2 主体按"招式主题"换，武器退成辅助元素：
 *   攻击：引爆 = 炸开的星核 / 碎裂星痕；全体 = 环形斩痕；多段 = 多道剑轨 / 连射弹道；刺 = 贯穿线 + 冲击环；劈落 = 自上而下的光柱；
 *         灼烧 = 火焰纹；刻印 = 星痕印；盾击 = 星盾撞击；斩 = 大月牙斩痕；射击 = 弹道 + 命中爆环；诺瓦 = 棱镜折光。
 *   技能 / 能力：星盾四形态（鸢盾 / 光环圆盾 / 三联护壁 / 荆棘回刺盾）、弹膛转轮、火焰纹章、星辉输送、星痕环绕、炸开的星核、拂尘、弱点准星…
 *   伏星：准星五形态（守护方框 / 射击圆准星 / 星形准星 / 菱形转引框 / 荆棘框）。
 *   系列（流星、破晓、星环、月、玫瑰…）画成整张卡的大背景母题（低透明度大尺寸），是构图的一部分。
 * 所有主题共用 ink.js 的笔与 palette.js 的色板；画在卡窗坐标（168×140，露出 x 12–156、y 12–112）。 */
import { rgba, star4, circle, line } from './draw.js';
import { MOTIF } from './series.js';

const TAU = Math.PI * 2;
const pol = (cx, cy, r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];

/* ───────── 攻击主体 ───────── */
export const ATTACK = {
  /** 引爆：碎裂的星痕在中心炸开，碎片带拖尾飞出，外圈是断开的冲击环。 */
  det(P, g) {
    const { x, R } = g, cx = 98, cy = 54;
    P.halo(cx, cy, 36, g.acc, 0.3);
    for (let i = 0; i < 4; i++) { const a0 = i * TAU / 4 + 0.35 + R() * 0.25; P.arcStroke(cx, cy, 27, 25, 0, a0, a0 + 1.05, 1.3); }
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + R() * 0.35, r0 = 11 + R() * 3, r1 = r0 + 9 + R() * 13;
      P.taper([pol(cx, cy, r0, a), pol(cx, cy, (r0 + r1) / 2, a), pol(cx, cy, r1, a)], 0.05, 0.75, 0.1, g.tone.light, 0.75);
      const [sx, sy] = pol(cx, cy, r1 + 2, a), [tx, ty] = pol(cx, cy, r1 + 7, a), [lx, ly] = pol(sx, sy, 2.2, a + Math.PI / 2), [qx, qy] = pol(sx, sy, 2.2, a - Math.PI / 2);
      x.beginPath(); x.moveTo(lx, ly); x.lineTo(tx, ty); x.lineTo(qx, qy); x.closePath(); P.fillBox([lx, ly, tx, ty], 0.75, g.acc); P.main(0.55);
    }
    for (let q = 0; q < 4; q++) {                       // 星痕裂成四瓣，各自外移
      const a = q * Math.PI / 2 - Math.PI / 2, ox = Math.cos(a) * 2.6, oy = Math.sin(a) * 2.6, b = a + Math.PI / 2;
      x.beginPath(); x.moveTo(cx + ox + Math.cos(a) * 15, cy + oy + Math.sin(a) * 15); x.lineTo(cx + ox + Math.cos(b) * 4, cy + oy + Math.sin(b) * 4); x.lineTo(cx + ox, cy + oy); x.lineTo(cx + ox + Math.cos(b - Math.PI) * 4, cy + oy + Math.sin(b - Math.PI) * 4); x.closePath();
      P.fillBox([cx - 15, cy - 15, cx + 15, cy + 15], 0.8, g.tone.light, g.acc); P.main(0.85);
    }
    P.spark(cx, cy, 6);
  },
  /** 全体：三道倾斜的环形斩痕绕场一周，环上三个命中星。 */
  ring(P, g) {
    const cx = 88, cy = 60;
    P.halo(cx, cy, 44, g.tone.glow, 0.16);
    const n = 2 + Math.min(1, g.lv);
    for (let k = 0; k < n; k++) P.arcStroke(cx, cy, 58 - k * 9, 24 - k * 4, -0.16, 0.5 + k * 0.4, 0.5 + k * 0.4 + 5.1, 2.6 - k * 0.6);
    for (const a of [0.9, 2.7, 4.6]) { const px = cx + Math.cos(a) * 58 * Math.cos(-0.16) - Math.sin(a) * 24 * Math.sin(-0.16), py = cy + Math.cos(a) * 58 * Math.sin(-0.16) + Math.sin(a) * 24 * Math.cos(-0.16); P.halo(px, py, 9, g.acc, 0.28); P.spark(px, py, 4.2); }
  },
  /** 多段：剑系 = 多道错开的剑轨；枪系 = 多道连射弹道汇到一点。 */
  multi(P, g) {
    const n = Math.max(2, Math.min(4, g.hits));
    if (g.gun) {
      const T = [126, 42];
      for (let i = 0; i < n; i++) { const y0 = 70 + i * 8, x0 = 60 - i * 4; P.lineStroke(x0, y0, T[0] - 8, T[1] + (i - (n - 1) / 2) * 3, 1.5); g.part('shell', x0 + (T[0] - x0) * 0.62, y0 + (T[1] - y0) * 0.62, Math.atan2(T[1] - y0, T[0] - x0) + Math.PI / 2, 4.4); }
      ATTACK.burst(P, g, T[0], T[1], 12);
    } else {
      for (let i = 0; i < n; i++) { const ox = (i - (n - 1) / 2) * 12, oy = -(i - (n - 1) / 2) * 9; P.arcStroke(86 + ox, 70 + oy, 44, 30, -0.55, 3.75, 5.55, 2.5 - i * 0.25); }
      P.spark(124, 28, 4.6); P.spark(112, 40, 3);
    }
  },
  /** 刺：一道贯穿线横穿卡窗，沿线三个冲击环，被贯穿的星。 */
  pierce(P, g) {
    const { x } = g, y0 = 72, y1 = 50, at = (t) => [16 + 142 * t, y0 + (y1 - y0) * t];
    P.halo(108, 56, 30, g.acc, 0.24);
    P.lineStroke(16, y0, 156, y1, 3.2);
    for (const [t, ry] of [[0.38, 12], [0.55, 17], [0.72, 22]]) { const [px, py] = at(t); x.save(); x.translate(px, py); x.rotate(-0.16); x.beginPath(); x.ellipse(0, 0, ry * 0.22, ry, 0, 0, TAU); x.restore(); P.fillBox([px - 4, py - ry, px + 4, py + ry], 0.14); P.main(0.6); }
    const [sx, sy] = at(0.66); star4(x, sx, sy, 13, 0.24); P.fillBox([sx - 13, sy - 13, sx + 13, sy + 13], 0.4, g.tone.light, g.acc); P.main(0.9);
    circle(x, sx, sy, 3.2); x.fillStyle = rgba(g.tone.deep, 0.95); x.fill(); P.hi(0.9);
    const [hx, hy] = at(0.93); x.beginPath(); x.moveTo(hx + 8, hy - 1.3); x.lineTo(hx - 3, hy - 5.5); x.lineTo(hx - 1, hy); x.lineTo(hx - 3, hy + 4.5); x.closePath(); P.fillBox([hx - 3, hy - 5, hx + 8, hy + 5], 0.8, g.tone.light); P.main(0.8);
    P.spark(hx + 6, hy - 1, 4.5);
  },
  /** 劈落：自上而下的光柱，顶上一颗坠星，底部溅起冲击弧。 */
  pillar(P, g) {
    const { x } = g, cx = 94;
    P.halo(cx, 86, 34, g.acc, 0.26);
    x.beginPath(); x.moveTo(cx - 6, 12); x.lineTo(cx + 6, 12); x.lineTo(cx + 12, 92); x.lineTo(cx - 12, 92); x.closePath();
    const gr = x.createLinearGradient(0, 12, 0, 92); gr.addColorStop(0, rgba(g.tone.light, 0.05)); gr.addColorStop(0.7, rgba(g.tone.main, 0.32)); gr.addColorStop(1, rgba(g.tone.light, 0.55)); x.fillStyle = gr; x.fill();
    P.lineStroke(cx - 6, 12, cx - 12, 92, 1.1); P.lineStroke(cx + 6, 12, cx + 12, 92, 1.1); P.lineStroke(cx, 16, cx, 90, 0.8);
    for (let i = 0; i < 3; i++) { const y = 40 + i * 16; x.beginPath(); x.moveTo(cx - 6, y); x.lineTo(cx, y + 6); x.lineTo(cx + 6, y); P.main(0.6); }
    for (let k = 0; k < 3; k++) P.arcStroke(cx, 94, 22 + k * 11, 6 + k * 2.5, 0, Math.PI + 0.2, TAU - 0.2, 1.6 - k * 0.35);
    for (let i = 0; i < 7; i++) { const a = Math.PI + 0.35 + i * (Math.PI - 0.7) / 6; P.taper([pol(cx, 92, 14, a), pol(cx, 92, 22 + (i % 2) * 8, a)], 0.05, 0.6, 0.05, g.tone.light, 0.8); }
    star4(x, cx, 22, 9, 0.24); P.fillBox([cx - 9, 13, cx + 9, 31], 0.6, g.tone.light, g.acc); P.main(0.9); P.spark(cx, 22, 4);
  },
  /** 灼烧：一簇火焰纹（三束焰舌 + 回旋焰线 + 余烬）。 */
  flame(P, g) {
    const { x, R } = g, cx = 106, cy = 56;
    P.halo(cx, cy + 6, 34, g.acc, 0.3);
    for (const [dx, dy, s, a] of [[-14, 8, 13, -0.35], [14, 6, 14, 0.3], [0, 0, 22, 0]]) { P.push(cx + dx, cy + dy, a, s); MOTIF.flame(Object.assign(Object.create(P), { fill: (al) => P.fill(0.55, g.acc, g.tone.glow) })); P.pop(); }
    P.arcStroke(cx, cy + 4, 30, 14, -0.2, 0.3, 2.6, 1.2, null, 0.9); P.arcStroke(cx, cy + 4, 34, 17, -0.2, 3.5, 5.6, 1, null, 0.8);
    for (let i = 0; i < 9; i++) { const px = cx - 26 + R() * 52, py = cy - 28 + R() * 30; x.beginPath(); x.arc(px, py, 0.6 + R() * 0.8, 0, TAU); x.fillStyle = rgba(g.acc, 0.6 + R() * 0.4); x.fill(); }
    P.spark(cx + 2, cy - 18, 4);
  },
  /** 刻印：大星痕印 + 刻度环 + 三枚环绕的小星痕。 */
  mark(P, g) {
    const { x } = g, cx = 100, cy = 52;
    P.halo(cx, cy, 34, g.acc, 0.28);
    circle(x, cx, cy, 27); P.main(0.7);
    for (let i = 0; i < 36; i++) { const a = i * TAU / 36, r0 = i % 3 ? 28.5 : 27.5; line(x, ...pol(cx, cy, r0, a), ...pol(cx, cy, 31, a)); P.hi(0.7); }
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + 0.13; P.taper([pol(cx, cy, 20, a), pol(cx, cy, 25, a)], 0.05, 0.4, 0.05, g.tone.light, 0.7); }
    star4(x, cx, cy, 19, 0.22); P.fillBox([cx - 19, cy - 19, cx + 19, cy + 19], 0.55, g.tone.light, g.acc); P.main(1.1);
    circle(x, cx, cy, 9); P.hi(0.7);
    for (const a of [-2.3, -0.4, 1.6]) { const [px, py] = pol(cx, cy, 31, a); star4(x, px, py, 4.2, 0.26); P.fillBox([px - 4, py - 4, px + 4, py + 4], 0.7, g.acc); P.main(0.6); }
    P.spark(cx - 6, cy - 8, 4);
  },
  /** 盾击：星盾正面撞出，前方裂纹与碎星。 */
  bash(P, g) {
    const { x } = g, cx = 90, cy = 56;
    P.halo(cx + 14, cy, 34, g.acc, 0.26);
    g.part('lutia:shield', cx, cy, -0.22, 26);
    for (let i = 0; i < 5; i++) { const a = -0.9 + i * 0.45; let [px, py] = pol(cx + 22, cy - 4, 6, a); x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 3; k++) { const L = 7 + k * 4; px += Math.cos(a + (k % 2 ? 0.4 : -0.4)) * L; py += Math.sin(a + (k % 2 ? 0.4 : -0.4)) * L; x.lineTo(px, py); } P.main(0.6); }
    P.spark(cx + 34, cy - 14, 4.5); P.spark(cx + 40, cy + 12, 3);
  },
  /** 斩：一道大月牙斩痕横过卡窗（双层收笔弧）。 */
  slash(P, g) {
    P.halo(96, 50, 38, g.tone.glow, 0.2);
    P.arcStroke(80, 74, 62, 46, -0.42, 3.95, 5.75, 3.6);
    P.arcStroke(84, 74, 50, 36, -0.42, 4.05, 5.6, 1.4, null, 0.85);
    P.spark(132, 26, 5); P.spark(40, 46, 2.6);
  },
  /** 射击：一道弹道从左下射向右上，弹头 + 命中爆环。 */
  shot(P, g) {
    const T = [124, 40];
    P.lineStroke(58, 78, T[0] - 10, T[1] + 6, 1.8);
    g.part('shell', 98, 56, Math.atan2(T[1] - 78, T[0] - 58) + Math.PI / 2, 5);
    ATTACK.burst(P, g, T[0], T[1], 14);
  },
  /** 命中爆环（射击 / 连射共用）。 */
  burst(P, g, cx, cy, r) {
    const { x } = g;
    P.halo(cx, cy, r * 2.2, g.acc, 0.3);
    circle(x, cx, cy, r * 0.7); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.3, g.tone.light, g.acc); P.main(0.8);
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12, r1 = r * (i % 2 ? 1.35 : 1.75); P.taper([pol(cx, cy, r * 0.85, a), pol(cx, cy, r1, a)], 0.4, 0.5, 0.05, g.tone.light, 0.85); }
    P.spark(cx, cy, r * 0.42);
  },
  /** 棱镜折光（诺瓦）：一枚棱镜把一道光折成三道。 */
  prism(P, g) {
    const { x } = g, cx = 84, cy = 60;
    P.halo(cx, cy, 30, g.tone.glow, 0.22);
    P.lineStroke(18, 82, cx - 8, cy + 4, 2);
    for (const [ty, w] of [[30, 1.6], [50, 2.2], [72, 1.4]]) P.lineStroke(cx + 8, cy, 154, ty, w);
    x.beginPath(); x.moveTo(cx, cy - 16); x.lineTo(cx + 11, cy + 9); x.lineTo(cx - 11, cy + 9); x.closePath(); P.fillBox([cx - 11, cy - 16, cx + 11, cy + 9], 0.5, g.tone.light, g.acc); P.main(1);
    line(x, cx, cy - 16, cx, cy + 9); P.hi(0.6);
    P.spark(cx - 3, cy - 10, 3.6);
  },
};

/* ───────── 技能 / 能力主体（画在 cx, cy，半径约 r） ───────── */
export const EMBLEM = {
  shieldHeater(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.4, g.acc, 0.24); g.part('lutia:shield', cx, cy, 0, r * 0.72); },
  shieldHalo(P, g, cx, cy, r) {
    const { x } = g; P.halo(cx, cy, r * 1.4, g.acc, 0.24);
    x.save(); x.translate(cx, cy); x.rotate(-0.3); x.beginPath(); x.ellipse(0, 0, r * 0.98, r * 0.34, 0, Math.PI, TAU); x.restore(); P.main(0.8);
    circle(x, cx, cy, r * 0.56); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.45, g.tone.light, g.acc); P.main(1.1);
    circle(x, cx, cy, r * 0.42); P.hi(0.7);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; P.dot(...pol(cx, cy, r * 0.49, a), 0.7); }
    star4(x, cx, cy, r * 0.3, 0.24); P.main(0.8); P.spark(cx, cy, r * 0.12);
    x.save(); x.translate(cx, cy); x.rotate(-0.3); x.beginPath(); x.ellipse(0, 0, r * 0.98, r * 0.34, 0, 0, Math.PI); x.restore(); P.main(0.8);
  },
  shieldWall(P, g, cx, cy, r) {
    P.halo(cx, cy, r * 1.4, g.acc, 0.22);
    const s = r * 0.33;
    for (const [dx, dy] of [[-1.55, 0.35], [1.55, 0.35], [0, -0.35]]) g.part('neutral:ward', cx + dx * s, cy + dy * s, 0, s);
    g.P.spark(cx, cy - s * 0.35, r * 0.12);
  },
  shieldThorn(P, g, cx, cy, r) {
    const { x } = g; P.halo(cx, cy, r * 1.4, g.acc, 0.24);
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + 0.26, [bx, by] = pol(cx, cy, r * 0.78, a), [tx, ty] = pol(cx, cy, r * 1.02, a), [lx, ly] = pol(bx, by, 2.2, a + Math.PI / 2), [qx, qy] = pol(bx, by, 2.2, a - Math.PI / 2); x.beginPath(); x.moveTo(lx, ly); x.lineTo(tx, ty); x.lineTo(qx, qy); x.closePath(); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.6, g.acc); P.main(0.5); }
    g.part('lutia:shield', cx, cy, 0, r * 0.6);
    for (const s of [-1, 1]) { P.arcStroke(cx, cy, r * 1.15, r * 1.15, 0, s > 0 ? -0.9 : Math.PI - 0.9 + 1.8 - 1.8, s > 0 ? -0.2 : Math.PI + 0.2 - 0.0, 1.1); }
  },
  cape(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.3, g.tone.glow, 0.2); g.part('lutia:cape', cx, cy, 0, r * 0.74); for (let i = 0; i < 3; i++) { const y = cy - 6 + i * 7; g.x.beginPath(); g.x.moveTo(cx + r * 0.85, y - 3); g.x.lineTo(cx + r * 1.0, y); g.x.lineTo(cx + r * 0.85, y + 3); P.main(0.6); } },
  cylinder(P, g, cx, cy, r) {
    P.halo(cx, cy, r * 1.4, g.acc, 0.26);
    g.part('gunner:cylinder', cx, cy, 0.2, r * 0.6);
    for (const a0 of [0.2, 3.34]) { const pts = P.arcStroke(cx, cy, r * 0.86, r * 0.86, 0, a0, a0 + 2.2, 1.2); const e = pts[pts.length - 1], f = pts[pts.length - 3]; const a = Math.atan2(e[1] - f[1], e[0] - f[0]); g.x.beginPath(); g.x.moveTo(...pol(e[0], e[1], 3.5, a + 2.5)); g.x.lineTo(e[0], e[1]); g.x.lineTo(...pol(e[0], e[1], 3.5, a - 2.5)); P.main(0.8); }
    g.part('shell', cx + r * 0.95, cy - r * 0.62, 0.5, 3.8);
  },
  flameCrest(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.4, g.acc, 0.3); P.push(cx, cy + 2, 0, r * 0.7); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(0.6, g.acc, g.tone.glow) })); P.pop(); P.push(cx - r * 0.42, cy + r * 0.25, -0.3, r * 0.36); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(0.5, g.acc, g.tone.glow) })); P.pop(); P.spark(cx + 2, cy - r * 0.45, 3); },
  transfer(P, g, cx, cy, r) {
    const { x } = g; P.halo(cx, cy, r * 1.3, g.acc, 0.22);
    for (const [dx, s] of [[-0.45, 0.42], [0.45, 0.36]]) { star4(x, cx + dx * r, cy + (dx < 0 ? 4 : -4), r * s, 0.24); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.5, g.tone.light, g.acc); P.main(0.9); }
    const pts = P.arcStroke(cx, cy + 2, r * 0.62, r * 0.42, 0, 3.6, 5.9, 1.3); const e = pts[pts.length - 1]; x.beginPath(); x.moveTo(e[0] - 4, e[1] - 2); x.lineTo(e[0], e[1]); x.lineTo(e[0] - 2.5, e[1] + 3.5); P.main(0.8);
    P.spark(cx + r * 0.45, cy - 4, 3);
  },
  markOrbit(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.3, g.acc, 0.26); g.part('lutia:mark', cx, cy, 0, r * 0.56); x.beginPath(); x.ellipse(cx, cy, r * 0.95, r * 0.42, -0.4, 0, TAU); P.sub(0.9); for (const a of [0.6, 2.6, 4.4]) { const px = cx + Math.cos(a) * r * 0.95 * Math.cos(-0.4) - Math.sin(a) * r * 0.42 * Math.sin(-0.4), py = cy + Math.cos(a) * r * 0.95 * Math.sin(-0.4) + Math.sin(a) * r * 0.42 * Math.cos(-0.4); star4(x, px, py, 3.4, 0.26); P.fillBox([px - 3, py - 3, px + 3, py + 3], 0.8, g.acc); P.main(0.5); } },
  core(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.3, g.acc, 0.3); g.part('neutral:core', cx, cy, 0, r * 0.66); for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.5; const [sx, sy] = pol(cx, cy, r * 0.95, a); star4(g.x, sx, sy, 2.4, 0.3); P.fillBox([sx - 2, sy - 2, sx + 2, sy + 2], 0.8, g.acc); P.main(0.4); } P.spark(cx, cy, r * 0.16); },
  sweep(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.2, g.tone.glow, 0.2); g.part('neutral:charm', cx - r * 0.15, cy, 0, r * 0.6); for (let i = 0; i < 3; i++) P.arcStroke(cx + r * 0.2, cy + 2, r * (0.7 + i * 0.15), r * (0.5 + i * 0.1), -0.5, -0.6, 1.1, 1.1 - i * 0.25); },
  scope(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.2, g.acc, 0.24); g.part('gunner:reticle', cx, cy, 0, r * 0.66); const { x } = g; x.beginPath(); x.moveTo(cx + 2, cy - r * 0.5); x.lineTo(cx - 3, cy - 4); x.lineTo(cx + 3, cy + 2); x.lineTo(cx - 1, cy + r * 0.5); P.main(0.7); },
  path(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.2, g.tone.glow, 0.2); g.part('neutral:path', cx, cy, 0, r * 0.72); for (const [dx, dy] of [[-0.5, 0.3], [0.1, -0.3], [0.55, -0.2]]) P.spark(cx + dx * r, cy + dy * r, 2.2); },
  astrolabe(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.3, g.tone.glow, 0.24); g.part('nova:astrolabe', cx, cy, 0.2, r * 0.7); },
  orbit(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.3, g.tone.glow, 0.22); g.part('nova:orbit', cx, cy, 0, r * 0.74); },
  twin(P, g, cx, cy, r) { P.halo(cx - r * 0.3, cy, r, g.pal.tones.lutia.glow, 0.2); P.halo(cx + r * 0.3, cy, r, g.pal.tones.gunner.glow, 0.2); g.part('duo:twin', cx, cy, 0, r * 0.72); },
  link(P, g, cx, cy, r) { P.halo(cx - r * 0.3, cy, r, g.pal.tones.lutia.glow, 0.2); P.halo(cx + r * 0.3, cy, r, g.pal.tones.gunner.glow, 0.2); g.part('duo:link', cx, cy, 0, r * 0.72); },
  gunPair(P, g, cx, cy, r) {
    // 双枪交叉成 X（枪管朝上、握把朝下），交点一颗星
    P.halo(cx, cy, r * 1.3, g.acc, 0.24);
    const L = r * 1.55;
    for (const s of [1, -1]) { const a = s > 0 ? -1.05 : Math.PI + 1.05, ca = Math.cos(a), sa = Math.sin(a); g.part('gunner:gun', cx - ca * 0.3 * L, cy - sa * 0.3 * L + r * 0.1, a, L, s < 0); }
    P.spark(cx, cy - r * 0.15, 3.2);
  },
  gunGuard(P, g, cx, cy, r) {
    // 菲尔的防御：六角护壁在前，两把枪交叉在后
    P.halo(cx, cy, r * 1.35, g.pal.acc.block.c, 0.26);
    const L = r * 1.5;
    for (const s of [1, -1]) { const a = s > 0 ? -0.95 : Math.PI + 0.95, ca = Math.cos(a), sa = Math.sin(a); g.x.save(); g.x.globalAlpha = 0.85; g.part('gunner:gun', cx - ca * 0.5 * L, cy - sa * 0.5 * L + r * 0.2, a, L, s < 0); g.x.restore(); }
    g.part('neutral:ward', cx, cy + r * 0.05, 0, r * 0.62);
  },
  burden(P, g, cx, cy, r) { g.part(g.spec.main, cx, cy, 0, r * 0.75); },
};

/* ───────── 伏星：准星五形态 ───────── */
export const RETICLE = {
  /** 守护方框：圆角四角括弧 + 中间星盾。 */
  guard(P, g, inner) { const { x } = g, B = [46, 22, 122, 98]; P.halo(84, 60, 36, g.acc, 0.2); for (const [bx, by, sx, sy] of [[B[0], B[1], 1, 1], [B[2], B[1], -1, 1], [B[0], B[3], 1, -1], [B[2], B[3], -1, -1]]) { x.beginPath(); x.moveTo(bx, by + sy * 14); x.lineTo(bx, by + sy * 4); x.quadraticCurveTo(bx, by, bx + sx * 4, by); x.lineTo(bx + sx * 14, by); P.main(1.05); } inner(84, 60, 22); },
  /** 射击圆准星：刻度外圈 + 四个内指针 + 中间弹头。 */
  shot(P, g, inner) { const { x } = g, cx = 84, cy = 60; P.halo(cx, cy, 36, g.acc, 0.22); circle(x, cx, cy, 34); P.main(0.9); for (let i = 0; i < 48; i++) { const a = i * TAU / 48; line(x, ...pol(cx, cy, 34.5, a), ...pol(cx, cy, i % 4 ? 36.5 : 38.5, a)); P.hi(0.7); } for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; P.taper([pol(cx, cy, 32, a), pol(cx, cy, 22, a)], 1.6, 1.1, 0.1, P.col.main, 1); } inner(cx, cy, 18); },
  /** 星形准星：大四芒星框 + 内圈。 */
  mark(P, g, inner) { const { x } = g, cx = 84, cy = 60; P.halo(cx, cy, 36, g.acc, 0.24); star4(x, cx, cy, 42, 0.36); P.fillBox([cx - 40, cy - 40, cx + 40, cy + 40], 0.08); P.main(0.9); circle(x, cx, cy, 22); P.sub(0.9); inner(cx, cy, 18); },
  /** 菱形转引框：菱形框 + 两道转向箭头。 */
  turn(P, g, inner) { const { x } = g, cx = 84, cy = 60; P.halo(cx, cy, 34, g.acc, 0.22); x.beginPath(); x.moveTo(cx, cy - 40); x.lineTo(cx + 40, cy); x.lineTo(cx, cy + 40); x.lineTo(cx - 40, cy); x.closePath(); P.main(0.9); for (const s of [-1, 1]) { const pts = P.arcStroke(cx, cy, 30, 30, 0, s > 0 ? -1.2 : 1.9, s > 0 ? -0.2 : 2.9, 1.1); const e = pts[pts.length - 1]; P.spark(e[0], e[1], 2.6); } inner(cx, cy, 18); },
  /** 荆棘框：方框四边长出棘刺。 */
  thorn(P, g, inner) { const { x } = g, B = [46, 22, 122, 98]; P.halo(84, 60, 36, g.acc, 0.22); x.beginPath(); x.rect(B[0], B[1], B[2] - B[0], B[3] - B[1]); P.sub(0.8); for (let i = 0; i < 16; i++) { const side = i % 4, t = 0.15 + Math.floor(i / 4) * 0.23; let px, py, a; if (side === 0) { px = B[0] + (B[2] - B[0]) * t; py = B[1]; a = -Math.PI / 2; } else if (side === 1) { px = B[2]; py = B[1] + (B[3] - B[1]) * t; a = 0; } else if (side === 2) { px = B[0] + (B[2] - B[0]) * t; py = B[3]; a = Math.PI / 2; } else { px = B[0]; py = B[1] + (B[3] - B[1]) * t; a = Math.PI; } x.beginPath(); x.moveTo(...pol(px, py, 2.2, a + Math.PI / 2)); x.lineTo(...pol(px, py, 6, a)); x.lineTo(...pol(px, py, 2.2, a - Math.PI / 2)); x.closePath(); P.fillBox([px - 5, py - 5, px + 5, py + 5], 0.6, g.acc); P.main(0.45); } inner(84, 60, 22); },
};

/* ───────── 系列背景（大尺寸、低对比，是构图的一部分） ───────── */
export const BACKDROP = {
  meteor(P, g) { for (const [x0, y0, L, w] of [[150, 14, 90, 1.6], [158, 40, 70, 1.1], [128, 8, 60, 0.9]]) { const a = Math.PI - 0.62, x1 = x0 + Math.cos(a) * L, y1 = y0 + Math.sin(a) * L; P.taper([[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2], [x1, y1]], 0.05, w * 0.9, w * 1.4, g.tone.light, 0.42); star4(g.x, x1, y1, 4 + w * 2, 0.26); P.fillBox([x1 - 6, y1 - 6, x1 + 6, y1 + 6], 0.55, g.tone.light, g.acc); P.main(0.45); } },
  dawn(P, g) { const { x } = g, cx = 84, cy = 108; P.halo(cx, cy, 60, g.pal.acc.det.c, 0.22); x.beginPath(); x.arc(cx, cy, 44, Math.PI, TAU); P.fillBox([cx - 44, cy - 44, cx + 44, cy], 0.12, g.pal.acc.det.c); P.sub(0.9, 1.4); for (let i = 0; i < 13; i++) { const a = Math.PI + (i + 0.5) * Math.PI / 13; P.taper([pol(cx, cy, 50, a), pol(cx, cy, i % 2 ? 66 : 80, a)], 0.6, 0.5, 0.05, g.tone.light, 0.35); } line(x, 14, cy - 2, 154, cy - 2); P.sub(0.6); },
  oath(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.59; P.push(84, 24, 0, 20); MOTIF.oath(P); P.pop(); x.restore(); for (const s of [-1, 1]) { x.save(); x.globalAlpha = 0.54; for (let i = 0; i < 6; i++) { const a = s > 0 ? -0.5 + i * 0.32 : Math.PI + 0.5 - i * 0.32, [px, py] = pol(84, 66, 52, a); x.beginPath(); x.ellipse(px, py, 5, 2, a + s * 1.2, 0, TAU); P.fillBox([px - 5, py - 5, px + 5, py + 5], 0.5); P.sub(0.9); } x.restore(); } },
  moon(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.64; x.beginPath(); x.arc(118, 46, 40, -1.9, 1.9); x.arc(100, 46, 36, 1.62, -1.62, true); x.closePath(); P.fillBox([78, 6, 158, 86], 0.3); P.main(0.7); x.restore(); },
  rose(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.56; P.push(120, 40, 0.3, 26); MOTIF.rose(Object.assign(Object.create(P), { fill: () => P.fill(0.4, g.pal.tones.gunner.light) })); P.pop(); x.restore(); },
  thorn(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.64; P.push(28, 60, 1.35, 46); MOTIF.thorn(P); P.pop(); P.push(142, 60, -1.75, 46); MOTIF.thorn(P); P.pop(); x.restore(); },
  galaxy(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.52; P.push(84, 60, 0.3, 62); MOTIF.galaxy(P); P.pop(); x.restore(); },
  halo(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.64; x.beginPath(); x.ellipse(84, 64, 72, 22, -0.12, 0, TAU); P.sub(1, 1.5); x.beginPath(); x.ellipse(84, 64, 64, 17, -0.12, 0, TAU); P.hi(0.5); x.restore(); },
  fuse(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.44; P.push(100, 52, 0.2, 50); MOTIF.fuse(Object.assign(Object.create(P), { fill: () => P.fill(0.25, g.acc) })); P.pop(); x.restore(); },
  twin(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.59; star4(x, 34, 36, 16, 0.24); P.fillBox([18, 20, 50, 52], 0.25, g.pal.tones.lutia.light, g.pal.tones.lutia.main); P.sub(1, 1.2); star4(x, 136, 88, 14, 0.24); P.fillBox([122, 74, 150, 102], 0.25, g.pal.tones.gunner.light, g.pal.tones.gunner.main); P.sub(1, 1.2); x.restore(); },
  tide(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.59; P.push(84, 96, 0, 76); MOTIF.tide(P); P.pop(); x.restore(); },
  echo(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.54; for (const r of [46, 62, 78]) { x.beginPath(); x.arc(24, 60, r, -0.75, 0.75); P.sub(1, 1.3); } x.restore(); },
  chain(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.56; for (let i = 0; i < 7; i++) { const t = i / 6, px = 18 + t * 132, py = 18 + Math.sin(t * Math.PI) * 10; x.beginPath(); x.ellipse(px, py, 8, 4.5, i % 2 ? Math.PI / 2 : 0.2, 0, TAU); P.sub(1, 1.4); } x.restore(); },
  flame(P, g) { const { x, R } = g, oc = g.pal.acc.burn.c; for (let k = 0; k < 6; k++) { const x0 = 22 + k * 24 + R() * 6, pts = []; for (let t = 0; t <= 10; t++) pts.push([x0 + Math.sin(t * 0.9 + k) * 3.2, 112 - t * (5 + (k % 3) * 1.2)]); P.taper(pts, 0.9, 0.7, 0.05, oc, 0.35); } for (let i = 0; i < 16; i++) { x.beginPath(); x.arc(16 + R() * 136, 40 + R() * 70, 0.5 + R() * 0.8, 0, TAU); x.fillStyle = rgba(oc, 0.35 + R() * 0.4); x.fill(); } },
  shell(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.44; for (let i = 0; i < 4; i++) { P.push(118 + i * 10, 30 + i * 6, 0.6, 12); MOTIF.shell(P); P.pop(); } x.restore(); },
};
