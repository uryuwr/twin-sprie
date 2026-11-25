/* 卡面 C v3 · 第二轮补的专属主体（相似度自检第一轮最像的 10 对，技术美术 2026-11-22）。约定同 themes3.js。 */
import { rgba, star4, circle, line } from './draw.js';
import { MOTIF } from './series.js';

const TAU = Math.PI * 2, pol = (cx, cy, r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
function trail(P, pts, wm, col, a) { P.taper(pts, 0.1, wm * 1.9, 0.2, P.tone.main, 0.35); P.taper(pts, 0.05, wm, 0.15, col || P.col.main, a == null ? 1 : a); P.taper(pts, 0.02, wm * 0.32, 0.04, P.col.inner, 0.9); }
function bez(p0, p1, p2, n) { const o = []; for (let i = 0; i <= (n || 16); i++) { const t = i / (n || 16), u = 1 - t; o.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]); } return o; }
const blade = (P, g, cx, cy, ang, s) => { const { x } = g; x.save(); x.translate(cx, cy); x.rotate(ang); x.beginPath(); x.arc(0, 0, s, -1.2, 1.2); x.arc(-s * 0.45, 0, s * 0.8, 1.05, -1.05, true); x.closePath(); x.restore(); P.fillBox([cx - s, cy - s, cx + s, cy + s], 0.55, g.tone.light, g.acc); P.main(0.9); };

export const ATTACK4 = {
  /** 回旋星刃：一枚月牙星刃沿一个回环飞出又飞回（环形轨迹），起点和终点各一颗星。 */
  boomerangArc(P, g) { const pts = []; for (let i = 0; i <= 40; i++) { const t = i / 40 * TAU * 0.92 - 0.3; pts.push([92 + Math.cos(t) * 46, 58 + Math.sin(t) * 26]); } trail(P, pts, 1.1, null, 0.85); blade(P, g, ...pts[28], 0.8, 13); P.spark(...pts[0], 3); P.spark(...pts[40], 3.4); },
  /** 净尘斩：一道低斩把星尘扫向右边（尘粒由密到疏），刀口一道收笔弧。 */
  purge(P, g) { P.arcStroke(70, 30, 70, 54, 0.2, 0.7, 2.3, 2.6); const { x, R } = g; for (let i = 0; i < 40; i++) { const t = R(), px = 72 + t * 80, py = 72 + (R() - 0.5) * 30 * (0.4 + t); x.beginPath(); x.arc(px, py, 0.4 + (1 - t) * 1.2, 0, TAU); x.fillStyle = rgba(g.tone.light, 0.85 - t * 0.6); x.fill(); } for (let k = 0; k < 3; k++) P.taper([[60, 76 + k * 6], [130, 70 + k * 9]], 0.05, 0.5, 0.05, g.tone.light, 0.5); },
  /** 星辰烙印：圆形烙印章压在地面上（透视椭圆），章心四芒星，向上一道箭头（上限 +）。 */
  brand(P, g) { const { x } = g, cx = 96, cy = 80; x.beginPath(); x.ellipse(cx, cy, 40, 13, 0, 0, TAU); P.fillBox([cx - 40, cy - 13, cx + 40, cy + 13], 0.3, g.tone.light, g.pal.acc.mark.c); P.main(1.1); x.beginPath(); x.ellipse(cx, cy, 30, 9.5, 0, 0, TAU); P.sub(1); x.save(); x.translate(cx, cy); x.scale(1, 0.33); star4(x, 0, 0, 24, 0.22); x.restore(); P.main(0.9); for (let i = 0; i < 7; i++) { const px = cx - 30 + i * 10; P.taper([[px, cy - 10], [px + (i % 2 ? 2 : -2), cy - 30 - (i % 3) * 6]], 0.6, 0.4, 0.05, g.tone.light, 0.45); } trail(P, [[cx, 50], [cx, 22]], 1.2); x.beginPath(); x.moveTo(cx - 6, 28); x.lineTo(cx, 20); x.lineTo(cx + 6, 28); P.main(0.9); },
  /** 星光协奏（双人）：蓝色剑光与橙色弹道绕成双螺旋，螺旋中心一颗星。 */
  duet(P, g) { const L = g.pal.tones.lutia, G = g.pal.tones.gunner; for (const [ph, col] of [[0, L.main], [Math.PI, G.glow]]) { const pts = []; for (let i = 0; i <= 30; i++) { const t = i / 30; pts.push([24 + t * 128, 62 + Math.sin(t * 9 + ph) * 18 * (1 - t * 0.4) - t * 22]); } trail(P, pts, 1.4, col, 0.9); } P.halo(116, 42, 18, g.acc, 0.3); P.spark(116, 42, 5); },
  /** 星守之刃（双人）：一把剑竖插在星盾前，盾后一道护持弧。 */
  guardBlade(P, g) { P.arcStroke(88, 70, 46, 34, 0, Math.PI + 0.3, TAU - 0.3, 1.4); g.part('lutia:shield', 88, 56, 0, 22); g.part('lutia:sword', 88, 100, -Math.PI / 2, 90); P.spark(88, 18, 4); },
  /** 星辉乱舞：五道月牙斩痕排成风车，绕中心旋转。 */
  flurry(P, g) { for (let i = 0; i < 5; i++) { const a = i * TAU / 5; const [cx, cy] = pol(90, 58, 16, a); P.arcStroke(cx, cy, 28, 18, a + 1.1, -1.2, 0.6, 1.6 - i * 0.12); } P.spark(90, 58, 4.5); },
  /** 星屑连点：一列点刺（短促的小星芒）沿水平线排开，越往右越大。 */
  stipple(P, g) { const { x } = g; for (let i = 0; i < 6; i++) { const px = 40 + i * 20, py = 62 - i * 4, s = 3 + i * 1.2; P.taper([[px - 12, py + 3], [px - 2, py]], 0.05, 0.5, 0.2, g.tone.light, 0.7); star4(x, px, py, s, 0.26); P.fillBox([px - s, py - s, px + s, py + s], 0.6, g.tone.light, g.acc); P.main(0.6); } },
  /** 星图满天：一张横跨卡窗的大星图（八星连线），三颗星上各落一个命中点。 */
  skyMap(P, g) { const { x } = g, S = [[22, 70], [44, 40], [70, 58], [92, 26], [112, 48], [134, 22], [146, 62], [118, 88]]; for (let i = 0; i < S.length - 1; i++) { line(x, ...S[i], ...S[i + 1]); P.sub(1, 1.2); } S.forEach(([px, py], i) => { if (i % 3 === 1) { P.halo(px, py, 10, g.acc, 0.3); star4(x, px, py, 7, 0.24); P.fillBox([px - 7, py - 7, px + 7, py + 7], 0.6, g.tone.light, g.acc); P.main(0.7); } else P.spark(px, py, 2.6); }); },
  /** 星陨连斩：三颗陨星沿阶梯一级级斩下（左上 → 右下），每级一道短斩痕。 */
  meteorChain(P, g) { const { x } = g; for (let i = 0; i < 3; i++) { const px = 50 + i * 34, py = 30 + i * 24; P.taper([[px - 26, py - 22], [px, py]], 0.05, 1.1, 1.6, g.tone.light, 0.6); star4(x, px, py, 6 + i * 2, 0.24); P.fillBox([px - 8, py - 8, px + 8, py + 8], 0.65, g.tone.light, g.acc); P.main(0.8); P.arcStroke(px + 6, py + 14, 14, 8, 0.3, 3.6, 5.4, 1.2); } },
};
export const EMBLEM4 = {
  /** 上膛：一颗大弹头斜着压进左下的小转轮，带两道动势线。 */
  loadOne(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.3, g.acc, 0.24); g.part('gunner:cylinder', cx - r * 0.45, cy + r * 0.4, 0.2, r * 0.42); g.part('shell', cx + r * 0.25, cy - r * 0.3, -2.4 + Math.PI / 2, r * 0.42); for (const k of [-1, 1]) P.taper([[cx + r * 0.75 + k * 4, cy - r * 0.95 + k * 4], [cx + r * 0.35 + k * 4, cy - r * 0.5 + k * 4]], 0.05, 0.5, 0.1, g.tone.light, 0.7); },
  /** 星棘光纹：两个交叠的三角（六芒星）由带刺的藤线画成。 */
  thornSigil(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.3, g.pal.acc.thorns.c, 0.24); for (const off of [-Math.PI / 2, Math.PI / 2]) { const pts = [0, 1, 2, 0].map((k) => pol(cx, cy, r, off + k * TAU / 3)); x.beginPath(); x.moveTo(...pts[0]); for (const p of pts.slice(1)) x.lineTo(...p); P.main(0.9); for (let k = 0; k < 3; k++) { const [ax, ay] = pts[k], [bx, by] = pts[k + 1]; for (const t of [0.3, 0.7]) { const px = ax + (bx - ax) * t, py = ay + (by - ay) * t, a = Math.atan2(by - ay, bx - ax) - Math.PI / 2; x.beginPath(); x.moveTo(...pol(px, py, 1.6, a + Math.PI / 2)); x.lineTo(...pol(px, py, 4.5, a)); x.lineTo(...pol(px, py, 1.6, a - Math.PI / 2)); x.closePath(); P.fillBox([px - 4, py - 4, px + 4, py + 4], 0.6, g.pal.acc.thorns.c); P.main(0.35); } } } P.spark(cx, cy, 3.4); },
  /** 星律：一杆星辉天平（横梁 + 两盘 + 顶上一颗星）。 */
  scale(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.3, g.acc, 0.22); line(x, cx, cy - r * 0.7, cx, cy + r * 0.8); P.main(1); line(x, cx - r * 0.9, cy - r * 0.45, cx + r * 0.9, cy - r * 0.45); P.main(1); for (const s of [-1, 1]) { const px = cx + s * r * 0.9; line(x, px, cy - r * 0.45, px - r * 0.25, cy + r * 0.2); P.sub(0.9); line(x, px, cy - r * 0.45, px + r * 0.25, cy + r * 0.2); P.sub(0.9); x.beginPath(); x.ellipse(px, cy + r * 0.22, r * 0.3, r * 0.09, 0, 0, Math.PI); P.fillBox([px - r * 0.3, cy, px + r * 0.3, cy + r * 0.4], 0.4, g.tone.light, g.acc); P.main(0.8); } line(x, cx - r * 0.4, cy + r * 0.8, cx + r * 0.4, cy + r * 0.8); P.main(0.9); star4(x, cx, cy - r * 0.78, r * 0.2, 0.26); P.fillBox([cx - 5, cy - r, cx + 5, cy - r * 0.5], 0.7, g.tone.light, g.acc); P.main(0.6); },
};
