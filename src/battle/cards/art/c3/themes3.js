/* 卡面 C v3 · 拉开差异的主体（技术美术 2026-11-22）。
 * v2 里同一主题的牌（菲尔射击 / 贯穿 / 环斩 / 引爆，露缇亚劈落 / 贯穿）共用一个画法，只靠背景和点缀色区分 → v3 给每张牌一个专属主体：
 *   主体形态（数量、方向、轨迹形状）+ 构图位置都不同，副记号再加一层。画法都用 v2 的笔（ink.js）和色板，风格不变。
 * 每个函数画在卡窗坐标（168×140，露出 x 12–156、y 12–112）。 */
import { rgba, star4, circle, line } from './draw.js';
import { MOTIF } from './series.js';

const TAU = Math.PI * 2, pol = (cx, cy, r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
const flameAt = (P, g, cx, cy, ang, s, a) => { P.push(cx, cy, ang, s); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(a == null ? 0.6 : a, g.pal.acc.burn.c, g.tone.glow) })); P.pop(); };
const bullet = (g, cx, cy, ang, s) => g.part('shell', cx, cy, ang + Math.PI / 2, s);
function burst(P, g, cx, cy, r, col) {
  const { x } = g; col = col || g.acc;
  P.halo(cx, cy, r * 2, col, 0.3);
  circle(x, cx, cy, r * 0.62); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.4, g.tone.light, col); P.main(0.7);
  for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + 0.15, r1 = r * (i % 2 ? 1.3 : 1.7); P.taper([pol(cx, cy, r * 0.8, a), pol(cx, cy, r1, a)], 0.35, 0.45, 0.05, g.tone.light, 0.85); }
  P.spark(cx, cy, r * 0.4);
}
/** 折线 / 曲线弹道：pts 是控制点，画成两头收笔的笔触。 */
function trail(P, pts, wm, col, a) { P.taper(pts, 0.1, wm * 1.9, 0.2, P.tone.main, 0.35); P.taper(pts, 0.05, wm, 0.15, col || P.col.main, a == null ? 1 : a); P.taper(pts, 0.02, wm * 0.32, 0.04, P.col.inner, 0.9); }
function bez(p0, p1, p2, n) { const o = []; for (let i = 0; i <= (n || 16); i++) { const t = i / (n || 16), u = 1 - t; o.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]); } return o; }

export const ATTACK3 = {
  /* ── 菲尔 · 射击组 ── */
  /** 双枪点射：同一条弹道上一前一后两颗子弹（双击），打在右上的三环靶上两个弹孔。 */
  twinLines(P, g) { const { x } = g; trail(P, [[40, 96], [84, 66], [118, 44]], 1.3); for (const t of [0.55, 0.85]) bullet(g, 40 + 78 * t, 96 - 52 * t, -0.59, 4.2); const T = [130, 36]; for (const r of [5, 10, 15]) { circle(x, T[0], T[1], r); P.sub(0.9, r === 15 ? 1.2 : 0.8); } P.spark(T[0] - 2, T[1] + 2, 3.4); P.spark(T[0] + 3, T[1] - 3, 2.6); },
  /** 转轮速射：左下大转轮在转（动势弧），沿一道上弯的弧线吐出一串五颗子弹。 */
  rapid(P, g) { g.part('gunner:cylinder', 52, 78, 0.3, 15); for (const a0 of [0.4, 2.5, 4.6]) P.arcStroke(52, 78, 20, 20, 0, a0, a0 + 1.2, 0.8); const pts = bez([66, 70], [96, 22], [148, 30], 20); trail(P, pts, 0.9, null, 0.8); for (let i = 1; i <= 5; i++) { const p = pts[i * 3 + 2], q = pts[i * 3 + 3]; bullet(g, p[0], p[1], Math.atan2(q[1] - p[1], q[0] - p[0]), 3.2 + i * 0.25); } P.spark(148, 30, 4); },
  /** 双枪连射（灼烧）：两道跳弹折线，末端各一簇火。 */
  zigzag(P, g) { trail(P, [[44, 92], [74, 60], [92, 76], [124, 40]], 1.2); trail(P, [[56, 100], [86, 84], [100, 96], [136, 62]], 1); flameAt(P, g, 128, 34, 0.2, 10); flameAt(P, g, 140, 56, 0.35, 8); },
  /** 双枪齐射：五颗子弹排成一面竖墙同时向右，右侧一道虚线靶。 */
  volleyWall(P, g) { const { x } = g; for (let i = 0; i < 5; i++) { const y = 26 + i * 16, x0 = 52 + (i % 2) * 8; trail(P, [[x0, y], [x0 + 46, y]], 0.9, null, 0.85); bullet(g, x0 + 52, y, 0, 4.2); } x.save(); x.setLineDash([2, 2.5]); line(x, 136, 18, 136, 102); P.sub(1, 1.2); x.restore(); P.spark(136, 60, 3.5); },
  /** 交叉火力：两道弹道从左下、右下交叉到正上方，交点大爆。 */
  crossX(P, g) { trail(P, [[24, 104], [60, 70], [88, 38]], 1.5); trail(P, [[150, 104], [116, 70], [88, 38]], 1.5); bullet(g, 62, 68, -0.82, 4.5); bullet(g, 114, 68, -2.3, 4.5); burst(P, g, 88, 32, 11); },
  /** 全弹发射：中间一枚转轮，六颗子弹向六个方向放射飞出。 */
  fanOut(P, g) { g.part('gunner:cylinder', 86, 62, 0, 13); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * TAU / 6; trail(P, [pol(86, 62, 17, a), pol(86, 62, 36, a)], 0.8, null, 0.85); bullet(g, ...pol(86, 62, 40, a), a, 3.6); } },
  /* ── 菲尔 · 贯穿组 ── */
  /** 趁隙射击：一颗子弹从两道竖栅的缝隙里水平穿过。 */
  thread(P, g) { const { x } = g; for (const [y0, y1] of [[16, 50], [66, 104]]) { x.beginPath(); if (x.roundRect) x.roundRect(98, y0, 9, y1 - y0, 2); else x.rect(98, y0, 9, y1 - y0); P.fillBox([98, y0, 107, y1], 0.35); P.main(0.8); } trail(P, [[30, 58], [100, 58], [150, 58]], 1.3); bullet(g, 132, 58, 0, 4.5); P.spark(98, 50, 2.6); P.spark(107, 66, 2.6); },
  /** 点射牵制：一根细针陡直上射，钉进右上的三环靶心。 */
  pin(P, g) { const { x } = g, T = [118, 34]; for (const r of [6, 11, 16]) { circle(x, T[0], T[1], r); P.sub(0.9, r === 16 ? 1.2 : 0.9); } trail(P, [[70, 104], [96, 66], [T[0] - 2, T[1] + 3]], 0.7); bullet(g, T[0] - 3, T[1] + 5, -0.97, 3.4); flameAt(P, g, T[0] + 12, T[1] + 14, 0.3, 6, 0.5); },
  /** 交锋射击：两颗子弹迎头相撞，中间炸开十字火花与竖向冲击环。 */
  clash(P, g) { const { x } = g; trail(P, [[22, 62], [80, 58]], 1.2); trail(P, [[150, 54], [96, 58]], 1.2); bullet(g, 76, 58, 0, 4.2); bullet(g, 100, 58, Math.PI, 4.2); x.beginPath(); x.ellipse(88, 58, 5, 22, 0, 0, TAU); P.sub(1, 1.2); x.beginPath(); x.ellipse(88, 58, 9, 32, 0, 0, TAU); P.hi(0.5); P.spark(88, 58, 7); },
  /** 炽心弹：一条上扬弹道上三颗越来越大、越来越红的子弹。 */
  grow(P, g) { trail(P, [[30, 100], [84, 70], [140, 30]], 1); for (const [t, s] of [[0.35, 3], [0.6, 4.5], [0.86, 6.5]]) { const px = 30 + 110 * t, py = 100 - 70 * t; P.halo(px, py, s * 3, g.pal.acc.burn.c, 0.15 + t * 0.2); bullet(g, px, py, -0.57, s); } },
  /* ── 菲尔 · 环斩组 ── */
  /** 火花散射：从左下枪口喷出一扇火花（长短不一），扇尖几簇小火。 */
  spray(P, g) { const o = [48, 92]; for (let i = 0; i < 14; i++) { const a = -1.25 + i * 0.07 + (g.R() - 0.5) * 0.04, L = 40 + g.R() * 50; P.taper([pol(o[0], o[1], 14, a), pol(o[0], o[1], L, a)], 0.2, 0.6, 0.05, i % 3 ? g.tone.light : g.pal.acc.burn.c, 0.85); if (i % 4 === 1) flameAt(P, g, ...pol(o[0], o[1], L + 4, a), a + Math.PI / 2, 5, 0.55); } },
  /** 旋焰双枪：两臂火焰漩涡，臂端各一簇火。 */
  vortex(P, g) { const { x } = g, cx = 92, cy = 56; for (const s of [0, Math.PI]) { const pts = []; for (let i = 0; i <= 30; i++) { const t = i / 30, a = s + t * 5, r = 4 + t * 40; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7]); } trail(P, pts, 1.6); const e = pts[pts.length - 1]; flameAt(P, g, e[0], e[1], s + 5 + Math.PI / 2, 8); } P.spark(cx, cy, 4); },
  /** 玫瑰绽放：中心一朵玫瑰，五片花瓣向外绽开，瓣尖带火星。 */
  bloom(P, g) { const { x } = g, cx = 90, cy = 58; for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * TAU / 5, [tx, ty] = pol(cx, cy, 40, a), [lx, ly] = pol(cx, cy, 22, a - 0.45), [rx, ry] = pol(cx, cy, 22, a + 0.45); x.beginPath(); x.moveTo(cx, cy); x.quadraticCurveTo(lx, ly, tx, ty); x.quadraticCurveTo(rx, ry, cx, cy); P.fillBox([cx - 40, cy - 40, cx + 40, cy + 40], 0.35, g.pal.tones.gunner.light, g.pal.acc.burn.c); P.main(0.8); P.spark(tx, ty, 2.6); } P.push(cx, cy, 0, 11); MOTIF.rose(P); P.pop(); },
  /** 烈阳焚风：右上一轮烈日，下半幅四道焚风从右向左横扫。 */
  sunwind(P, g) { const { x } = g, S = [126, 32]; P.halo(S[0], S[1], 34, g.pal.acc.det.c, 0.3); circle(x, S[0], S[1], 13); P.fillBox([S[0] - 13, S[1] - 13, S[0] + 13, S[1] + 13], 0.55, g.pal.acc.det.c, g.pal.acc.burn.c); P.main(1); for (let i = 0; i < 12; i++) { const a = i * TAU / 12; P.taper([pol(S[0], S[1], 16, a), pol(S[0], S[1], i % 2 ? 22 : 27, a)], 0.6, 0.5, 0.05, g.tone.light, 0.85); } for (let k = 0; k < 4; k++) { const y = 62 + k * 11, pts = []; for (let i = 0; i <= 16; i++) pts.push([150 - i * 8, y + Math.sin(i * 0.8 + k) * 3]); trail(P, pts, 1.1 - k * 0.15, k % 2 ? g.pal.acc.burn.c : null, 0.85); } },
  /** 流火弹幕：三排斜落的子弹雨，落地一排小爆点。 */
  barrage(P, g) { const { x } = g; for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) { const px = 40 + i * 28 + r * 10, py = 20 + r * 20 + i * 4; trail(P, [[px - 14, py - 12], [px, py]], 0.7, null, 0.7); bullet(g, px + 2, py + 2, 0.7, 3.2); } line(x, 20, 100, 150, 100); P.sub(0.7); for (const px of [50, 84, 118]) burst(P, g, px, 98, 5); },
  /* ── 菲尔 · 引爆组 ── */
  /** 引燃弹：一颗拖着燃烧引线（波浪火星线）的子弹，前方一小爆。 */
  fuseLit(P, g) { const pts = []; for (let i = 0; i <= 18; i++) pts.push([30 + i * 4.4, 92 - i * 2.6 + Math.sin(i * 1.1) * 4]); trail(P, pts, 0.8, g.pal.acc.burn.c, 0.9); for (let i = 0; i < 6; i++) P.spark(pts[i * 3][0], pts[i * 3][1] - 3, 1.6, 0.8); bullet(g, 112, 44, -0.53, 5); burst(P, g, 132, 32, 8); },
  /** 连锁引信：三个爆点由一条折线引信串起来，从左下到右上逐个变大。 */
  chain3(P, g) { const B = [[44, 84, 6], [86, 58, 9], [128, 34, 12]]; trail(P, [[B[0][0], B[0][1]], [62, 62], [72, 76], [B[1][0], B[1][1]], [104, 36], [112, 52], [B[2][0], B[2][1]]], 0.8, g.pal.acc.det.c, 0.9); for (const [px, py, r] of B) burst(P, g, px, py, r); },
  /** 星火引信：一枚大星痕，一条卷曲的引信从左下烧向它，引信头一点火星。 */
  markFuse(P, g) { const { x } = g, M = [110, 48]; star4(x, M[0], M[1], 20, 0.22); P.fillBox([M[0] - 20, M[1] - 20, M[0] + 20, M[1] + 20], 0.5, g.tone.light, g.pal.acc.mark.c); P.main(1); const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push([28 + t * 64 + Math.sin(t * 9) * 6, 100 - t * 42 + Math.cos(t * 9) * 5]); } trail(P, pts, 0.7, g.pal.acc.det.c); const e = pts[pts.length - 1]; P.halo(e[0], e[1], 10, g.pal.acc.burn.c, 0.3); P.spark(e[0], e[1], 4); },
  /** 焰心爆破：一颗心形火核在中心炸开，焰舌与碎屑向外。 */
  heart(P, g) { const { x } = g, cx = 92, cy = 54; P.halo(cx, cy, 40, g.pal.acc.burn.c, 0.3); x.beginPath(); x.moveTo(cx, cy + 16); x.bezierCurveTo(cx - 24, cy + 2, cx - 16, cy - 20, cx, cy - 7); x.bezierCurveTo(cx + 16, cy - 20, cx + 24, cy + 2, cx, cy + 16); x.closePath(); P.fillBox([cx - 20, cy - 20, cx + 20, cy + 16], 0.65, g.pal.acc.det.c, g.pal.acc.burn.c); P.main(1.1); for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.2; flameAt(P, g, ...pol(cx, cy, 30, a), a + Math.PI / 2, 6, 0.5); } P.spark(cx - 4, cy - 4, 4.5); },
  /** 星火回响：左侧一爆，三道回响弧向右扩散。 */
  echoBurst(P, g) { burst(P, g, 54, 60, 11); for (const r of [26, 42, 58]) P.arcStroke(54, 60, r, r * 0.9, 0, -0.85, 0.85, 1.5 - r / 60); P.spark(54 + 58 * 0.9, 60 - 20, 3); },
  /** 连爆引信：下面一个大爆、上面一个小爆，中间一道向上的箭头（上限 +）。 */
  doubleBurst(P, g) { const { x } = g; burst(P, g, 92, 82, 13); burst(P, g, 92, 28, 7); trail(P, [[92, 66], [92, 40]], 1.1); x.beginPath(); x.moveTo(86, 44); x.lineTo(92, 37); x.lineTo(98, 44); P.main(0.9); },
  /* ── 菲尔 · 其它 ── */
  /** 焚尽：一颗星的下半被火焰吞没，上方飘灰。 */
  consume(P, g) { const { x } = g, cx = 96, cy = 50; star4(x, cx, cy, 22, 0.24); P.fillBox([cx - 22, cy - 22, cx + 22, cy + 22], 0.35); P.main(1); for (const [dx, s] of [[-12, 10], [0, 14], [12, 10]]) flameAt(P, g, cx + dx, cy + 14, 0, s); for (let i = 0; i < 8; i++) P.dot(cx - 20 + g.R() * 40, cy - 34 + g.R() * 12, 0.7, 0.6); },
  /** 曳光弹：一道长弧光弹道从左下绕到右上，末端一枚星痕。 */
  tracerArc(P, g) { const pts = bez([28, 98], [40, 20], [128, 40], 24); trail(P, pts, 1.6, g.pal.acc.burn.c, 0.9); bullet(g, 112, 37, 0.15, 4.2); g.part('lutia:mark', 134, 42, 0, 8); },
  /** 标定弹：地面一圈靶环，竖直升起一道信标光，子弹从左边来。 */
  beacon(P, g) { const { x } = g; x.beginPath(); x.ellipse(110, 96, 22, 6, 0, 0, TAU); P.main(0.8); x.beginPath(); x.ellipse(110, 96, 12, 3.4, 0, 0, TAU); P.sub(); x.beginPath(); x.moveTo(104, 96); x.lineTo(107, 18); x.lineTo(113, 18); x.lineTo(116, 96); x.closePath(); P.fillBox([104, 18, 116, 96], 0.25, g.tone.light, g.pal.acc.mark.c); P.main(0.6); trail(P, [[28, 64], [70, 70], [100, 80]], 1); bullet(g, 92, 78, 0.25, 4); P.spark(110, 18, 4); },
  /** 信号弹：一枚照明弹从下方竖直升空，顶端炸成一颗大星。 */
  flareUp(P, g) { const { x } = g; trail(P, [[84, 106], [80, 74], [86, 40]], 1.2); bullet(g, 86, 40, -Math.PI / 2, 4.4); star4(x, 88, 24, 14, 0.2); P.fillBox([74, 10, 102, 38], 0.5, g.tone.light, g.pal.acc.mark.c); P.main(0.9); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; P.taper([pol(88, 24, 16, a), pol(88, 24, 24, a)], 0.4, 0.4, 0.05, g.tone.light, 0.7); } },
  /* ── 露缇亚 · 劈落组 ── */
  /** 星落斩：一道细光柱 + 顶上一颗星 + 底部一道横斩。 */
  starfall(P, g) { const { x } = g, cx = 104; x.beginPath(); x.moveTo(cx - 3, 14); x.lineTo(cx + 3, 14); x.lineTo(cx + 5, 78); x.lineTo(cx - 5, 78); x.closePath(); P.fillBox([cx - 5, 14, cx + 5, 78], 0.35); P.main(0.6); star4(x, cx, 18, 8, 0.22); P.fillBox([cx - 8, 10, cx + 8, 26], 0.6, g.tone.light, g.acc); P.main(0.8); P.arcStroke(96, 120, 64, 40, 0, 3.75, 5.5, 2.6); P.spark(cx, 80, 5); },
  /** 坠星重斩：一道宽厚光柱砸进地面，砸出陨坑与放射裂纹、碎石。 */
  crater(P, g) { const { x } = g, cx = 84; x.beginPath(); x.moveTo(cx - 12, 12); x.lineTo(cx + 12, 12); x.lineTo(cx + 16, 82); x.lineTo(cx - 16, 82); x.closePath(); const gr = x.createLinearGradient(0, 12, 0, 82); gr.addColorStop(0, rgba(g.tone.light, 0.05)); gr.addColorStop(1, rgba(g.tone.main, 0.45)); x.fillStyle = gr; x.fill(); P.main(0.7); x.beginPath(); x.ellipse(cx, 92, 46, 9, 0, 0, TAU); P.fillBox([cx - 46, 83, cx + 46, 101], 0.2); P.main(0.9); for (let i = 0; i < 9; i++) { const a = Math.PI + 0.15 + i * (Math.PI - 0.3) / 8; let [px, py] = [cx + Math.cos(a) * 46, 92 - Math.sin(a) * 9 * -1]; x.beginPath(); x.moveTo(cx + Math.cos(a) * 20, 92 + Math.sin(a) * 4); x.lineTo(cx + Math.cos(a) * 56, 92 + Math.sin(a) * 4 - 6 - (i % 3) * 3); P.main(0.45); } for (let i = 0; i < 6; i++) { const px = cx - 40 + i * 16, py = 70 - (i % 2) * 10; star4(x, px, py, 2.6, 0.5); P.fillBox([px - 3, py - 3, px + 3, py + 3], 0.7); P.main(0.35); } },
  /** 回天星陨：三道斜落的陨星光柱从右上排下来，一道比一道大。 */
  shower(P, g) { const { x } = g; for (const [x0, y0, x1, y1, w] of [[150, 12, 120, 54, 4], [138, 14, 92, 80, 6], [118, 12, 58, 98, 8.5]]) { const a = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(a), ny = Math.cos(a); x.beginPath(); x.moveTo(x0 + nx, y0 + ny); x.lineTo(x1 + nx * w, y1 + ny * w); x.lineTo(x1 - nx * w, y1 - ny * w); x.lineTo(x0 - nx, y0 - ny); x.closePath(); P.fillBox([x1, y0, x0, y1], 0.3); P.main(0.6); star4(x, x1, y1, w * 1.4, 0.24); P.fillBox([x1 - w * 1.4, y1 - w * 1.4, x1 + w * 1.4, y1 + w * 1.4], 0.65, g.tone.light, g.acc); P.main(0.8); } },
  /* ── 露缇亚 · 贯穿组 ── */
  /** 裂星突刺：一道竖向撕开的星隙（锯齿裂口），一束光水平刺穿它。 */
  rift(P, g) { const { x } = g, cx = 106; const L = [[cx, 14], [cx - 6, 30], [cx + 2, 42], [cx - 8, 58], [cx + 1, 72], [cx - 5, 90], [cx, 104]], Rr = L.map(([px, py], i) => [px + 9 + (i % 2) * 4, py]); x.beginPath(); x.moveTo(...L[0]); for (const p of L) x.lineTo(...p); for (let i = Rr.length - 1; i >= 0; i--) x.lineTo(...Rr[i]); x.closePath(); P.fillBox([cx - 8, 14, cx + 14, 104], 0.4, g.tone.deep, g.tone.main); P.main(0.9); trail(P, [[22, 66], [90, 58], [156, 50]], 2.2); P.spark(cx + 4, 58, 6); },
  /** 星芒追刺：三道越来越短的弯曲突刺，追着同一颗星收拢。 */
  chase(P, g) { const { x } = g, T = [136, 40]; for (const [y0, c, w] of [[100, 70, 1.6], [82, 56, 1.2], [64, 46, 0.9]]) trail(P, bez([24, y0], [80, y0 - c], [T[0] - 8, T[1] + 4], 18), w); star4(x, T[0], T[1], 10, 0.24); P.fillBox([T[0] - 10, T[1] - 10, T[0] + 10, T[1] + 10], 0.6, g.tone.light, g.acc); P.main(0.9); P.spark(T[0], T[1], 4); },
  /** 极光贯星：一条极光丝带（波浪带）由左下贯到右上，穿过一颗星。 */
  aurora(P, g) { const { x } = g; const top = [], bot = []; for (let i = 0; i <= 24; i++) { const t = i / 24, px = 18 + t * 136, py = 100 - t * 76 + Math.sin(t * 7) * 6, w = 3 + Math.sin(t * Math.PI) * 6; top.push([px, py - w]); bot.push([px, py + w]); } x.beginPath(); x.moveTo(...top[0]); for (const p of top) x.lineTo(...p); for (let i = bot.length - 1; i >= 0; i--) x.lineTo(...bot[i]); x.closePath(); const gr = x.createLinearGradient(18, 100, 154, 24); gr.addColorStop(0, rgba(g.pal.acc.thorns.c, 0.1)); gr.addColorStop(0.5, rgba(g.tone.main, 0.45)); gr.addColorStop(1, rgba(g.pal.acc.mark.c, 0.5)); x.fillStyle = gr; x.fill(); P.main(0.6); trail(P, top.map(([a, b], i) => [a, (b + bot[i][1]) / 2]), 0.8, null, 0.9); star4(x, 104, 50, 14, 0.22); P.fillBox([90, 36, 118, 64], 0.5, g.tone.light, g.acc); P.main(1); circle(x, 104, 50, 3); x.fillStyle = rgba(g.tone.deep, 0.9); x.fill(); },
};

/* ───────── 技能 / 能力 / 伏星的新形态 ───────── */
export const EMBLEM3 = {
  /** 星盘盾：圆盾外圈刻度 + 罗盘指针（星盘守护）。 */
  shieldAstro(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.4, g.acc, 0.24); circle(x, cx, cy, r * 0.8); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.4, g.tone.light, g.acc); P.main(1.1); for (let i = 0; i < 24; i++) { const a = i * TAU / 24; line(x, ...pol(cx, cy, r * 0.62, a), ...pol(cx, cy, r * (i % 3 ? 0.7 : 0.76), a)); P.hi(0.7); } x.beginPath(); x.moveTo(cx, cy - r * 0.55); x.lineTo(cx + r * 0.12, cy); x.lineTo(cx, cy + r * 0.55); x.lineTo(cx - r * 0.12, cy); x.closePath(); P.fillBox([cx - 4, cy - r, cx + 4, cy + r], 0.7, g.tone.light); P.main(0.8); P.spark(cx, cy - r * 0.55, 2.6); },
  /** 羽翼星盾：鸢盾 + 两侧展开的羽翼弧。 */
  shieldWing(P, g, cx, cy, r) { P.halo(cx, cy, r * 1.4, g.acc, 0.24); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) P.arcStroke(cx + s * r * 0.45, cy + r * 0.1, r * (0.8 + k * 0.18), r * (0.5 + k * 0.1), s > 0 ? -0.2 : Math.PI + 0.2, s > 0 ? -1.4 : -1.4, s > 0 ? 0.1 : 0.1, 1 - k * 0.2); g.part('lutia:shield', cx, cy, 0, r * 0.56); },
  /** 环轨星盾：小鸢盾 + 一道斜轨上三枚星痕绕行。 */
  shieldOrbit(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.3, g.acc, 0.24); x.beginPath(); x.ellipse(cx, cy, r * 1.05, r * 0.4, 0.5, 0, TAU); P.sub(1, 1.2); g.part('lutia:shield', cx, cy, 0, r * 0.5); for (const a of [0.3, 2.4, 4.2]) { const ex = Math.cos(a) * r * 1.05, ey = Math.sin(a) * r * 0.4, px = cx + ex * Math.cos(0.5) - ey * Math.sin(0.5), py = cy + ex * Math.sin(0.5) + ey * Math.cos(0.5); g.part('lutia:mark', px, py, 0, 4.2); } },
  /** 弹膛圆盾（菲尔的防御）：六角护缘里是一面转轮弹膛，像一面圆盾，前面一道格挡青的弧光。 */
  cylShield(P, g, cx, cy, r) { const { x } = g; P.halo(cx, cy, r * 1.4, g.pal.acc.block.c, 0.3); x.beginPath(); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * TAU / 6; x.lineTo(...pol(cx, cy, r * 0.95, a)); } x.closePath(); P.fillBox([cx - r, cy - r, cx + r, cy + r], 0.3, g.pal.acc.block.c, g.tone.main); P.main(1.1); g.part('gunner:cylinder', cx, cy, 0.26, r * 0.62); P.arcStroke(cx, cy, r * 1.12, r * 1.12, 0, -2.4, -0.7, 1.4, g.pal.acc.block.c, 0.9); P.spark(cx - r * 0.5, cy - r * 0.7, 3); },
};
export const RETICLE3 = {
  /** 掩护准星（火力掩护）：左半是护住队友的圆角括弧 + 星盾，右上角一枚小准星盯着来敌，枪口对准它。 */
  escort(P, g) { const { x } = g; P.halo(70, 64, 34, g.pal.acc.block.c, 0.2); x.beginPath(); x.moveTo(66, 24); x.quadraticCurveTo(36, 24, 36, 54); x.lineTo(36, 74); x.quadraticCurveTo(36, 102, 66, 102); P.main(1); g.part('lutia:shield', 62, 64, 0, 15); const T = [122, 34]; circle(x, T[0], T[1], 13); P.main(0.8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; line(x, ...pol(T[0], T[1], 6, a), ...pol(T[0], T[1], 17, a)); P.main(0.6); } g.part('gunner:gun', 92, 84, -0.75, 36); x.save(); x.setLineDash([2, 2.5]); line(x, 108, 66, T[0] - 6, T[1] + 8); P.sub(0.9); x.restore(); },
  /** 焰幕（焰弹追射）：上下两道横梁之间垂下四道火幕，一道追踪弧线穿出右侧。 */
  curtain(P, g) { const { x } = g; for (const y of [20, 100]) { line(x, 40, y, 128, y); P.main(0.9); } for (let i = 0; i < 4; i++) { const px = 52 + i * 21, pts = []; for (let k = 0; k <= 12; k++) pts.push([px + Math.sin(k * 0.9 + i) * 3, 22 + k * 6.3]); P.taper(pts, 0.4, 1.2, 0.1, g.pal.acc.burn.c, 0.7); flameAt(P, g, px, 92, 0, 6, 0.5); } const pts = bez([60, 70], [110, 30], [152, 52], 18); trail(P, pts, 1); bullet(g, 146, 50, 0.4, 4); },
};

/* ───────── 菲尔"焰"系列的子主题背景 ───────── */
export const BACKDROP3 = {
  heat(P, g) { const { x, R } = g, oc = g.pal.acc.burn.c; for (let k = 0; k < 6; k++) { const x0 = 22 + k * 24 + R() * 6, pts = []; for (let t = 0; t <= 10; t++) pts.push([x0 + Math.sin(t * 0.9 + k) * 3.2, 112 - t * (5 + (k % 3) * 1.2)]); P.taper(pts, 0.9, 0.7, 0.05, oc, 0.35); } },
  embers(P, g) { const { x, R } = g, oc = g.pal.acc.burn.c; for (let i = 0; i < 40; i++) { const px = 14 + R() * 140, py = 14 + R() * 96, r = 0.4 + R() * 1.1; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fillStyle = rgba(i % 3 ? oc : g.tone.light, 0.25 + R() * 0.45); x.fill(); } },
  sun(P, g) { const { x } = g, oc = g.pal.acc.det.c; P.halo(150, 16, 70, oc, 0.22); for (let i = 0; i < 9; i++) { const a = Math.PI * 0.55 + i * 0.13; P.taper([pol(150, 16, 24, a), pol(150, 16, 110, a)], 0.8, 0.6, 0.05, oc, 0.22); } },
  smoke(P, g) { const { x } = g; x.save(); x.globalAlpha = 0.4; for (let k = 0; k < 4; k++) { const cx = 30 + k * 34, pts = []; for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push([cx + Math.sin(t * 6 + k) * (4 + t * 8), 108 - t * 92]); } P.taper(pts, 0.4, 1.4, 0.2, g.tone.light, 0.35); } x.restore(); },
  sparks(P, g) { const { R } = g, oc = g.pal.acc.burn.c; for (let i = 0; i < 18; i++) { const px = 16 + R() * 136, py = 16 + R() * 92, a = -0.9 + R() * 0.5, L = 4 + R() * 8; P.taper([[px, py], pol(px, py, L, a)], 0.05, 0.45, 0.05, i % 2 ? oc : g.tone.light, 0.4 + R() * 0.3); } },
};
