/* cards 模块 · 程序卡图插画：通用（无色）、诅咒、状态、诺瓦。技术美术 · 卡面程序插画 v1，2026-11-21。
 * 颜色：无色用 thread（淡金白）/ gold / block / moon；诅咒 = vuln（紫）+ ink（深空靛）侵蚀；状态：冻伤 / 寒噤用 block + smoke（冷白），炫目用 thread 芯白，回声用 moon；
 * 诺瓦 = 黄铜星盘（gold）+ 星图光丝（thread）。画法签名与构图禁区同 illust_lutia.js。 */
import { ROW, TAU, Pth, toP, cel, flat, bloom, shade, streak, quad, spark, dust, shape, groundSigil, blade, starBurst, taperStroke, smoothClosed, named, star4, crescent, ringBand, ticks } from './illust_kit.js';
import { glintAt, star4At } from './illust_lutia.js';
import { flameAt } from './illust_gunner.js';

const TH = ROW.thread, GD = ROW.gold, B = ROW.block, M = ROW.moon, SM = ROW.smoke, SMW = ROW.smokeWarm, V = ROW.vuln, INK = ROW.ink, WK = ROW.weak, RO = ROW.rose, F = ROW.fire, EM = ROW.ember, S = ROW.star;

/** 立起来的尖拱碑板（壁垒）：宽 w、高 h，底边 y = 0，尖顶"先弧再尖"。 */
export function tablet(p, w, h) {
  p.moveTo(-w, 0); p.lineTo(-w, -h * 0.55);
  p.bezierCurveTo(-w, -h * 0.82, -w * 0.4, -h * 0.94, 0, -h);
  p.bezierCurveTo(w * 0.4, -h * 0.94, w, -h * 0.82, w, -h * 0.55);
  p.lineTo(w, 0); p.quadraticCurveTo(0, h * 0.04, -w, 0); p.closePath();
}
/** 宝石（能量）：四角星 + 饱满的菱形腹（先弧再尖）。 */
export function gem(p) { blade(p, -Math.PI / 2, 0, 0.9, 0.42, 0.35); blade(p, Math.PI / 2, 0, 0.9, 0.42, 0.35); blade(p, 0, 0, 0.62, 0.3, 0.3); blade(p, Math.PI, 0, 0.62, 0.3, 0.3); }
/** 一道平滑的锯齿裂纹（不出直线折角）：pts 为折点，沿线用锥形笔画逐段收细。 */
export function crackLine(p, pts, w) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], k = 1 - i / (pts.length - 1);
    taperStroke(p, a[0], a[1], (a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.12, (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.12, b[0], b[1], w * k + 0.2, w * (k - 1 / (pts.length - 1)) + 0.2);
  }
}
/** 黄铜星盘（诺瓦）：外环 + 刻度 + 内环 + 指针。 */
export function astrolabe(x, cx, cy, r, rot) {
  cel(x, shape(cx, cy, r, 0, (p) => ringBand(p, 1, 0.12, 0)), GD, { d: 1 });
  flat(x, shape(cx, cy, r, 0, (p) => ticks(p, 0.72, 36, 1, 0.08, 3)), GD, 0.85, 0.9, { layer: 'main' });
  cel(x, shape(cx, cy, r, rot || 0, (p) => { ringBand(p, 0.5, 0.05, 3, 1, 0.3); blade(p, 0, 0, 0.95, 0.07, 0.3); blade(p, Math.PI, 0, 0.5, 0.06, 0.3); }), GD, { d: 0.5, h: 0.4 });
  cel(x, shape(cx, cy, r * 0.16, 0, (p) => p.arc(0, 0, 1, 0, TAU)), GD, { d: 0.3, h: 0.3, lw: 0.3, t: [0.6, 0.8, 0.95] });
}
/** 被侵蚀的星芒（诅咒的共同底子）：一枚灰蓝四角星芒。 */
function dimStar(x, cx, cy, s) { cel(x, shape(cx, cy, s, 0, (p) => star4(p, 0.2)), WK, { d: 1.4, core: shape(cx, cy, s * 0.32, 0, (p) => star4(p, 0.24)), ct: 0.85 }); }

export const MISC = {
  /* ───── 通用（无色）───── */
  // 星辉壁垒（技能 · 普通）：一面高大的星光壁垒——三块尖拱碑板并立（中间最高），板面竖向光纹，顶上一枚星芒，地面一道光
  starWall(x, R, tier) {
    const cx = 88, gy = 104;
    shade(x, cx, 64, 70, 0.55);
    bloom(x, cx, gy - 4, 60, B, 0.32, 0.8, 0.3);
    bloom(x, cx, 52, 46, B, 0.22, 0.8, 1.2);
    [[cx - 34, 22, 66, 0.75], [cx + 34, 22, 66, 0.75], [cx, 26, 86, 1]].forEach(([tx, w, h, a]) => {
      cel(x, shape(tx, gy, 1, 0, (p) => tablet(p, w, h)), B, { d: 2, a, t: a < 1 ? [0.3, 0.5, 0.72] : undefined });
      const p = new Pth(); for (let k = -1; k <= 1; k++) taperStroke(p, tx + k * w * 0.45, gy - 6, tx + k * w * 0.42, gy - h * 0.4, tx + k * w * 0.3, gy - h * 0.72, 0.6, 0.15);
      flat(x, p, B, 0.95, a * 0.8, { layer: 'main' });
    });
    glintAt(x, cx, gy - 86, 12, TH);
    flat(x, shape(cx, gy, 66, 0, (p) => ringBand(p, 1, 0.03, 0, 0.12)), B, 0.85, 0.8, { layer: 'main' });
    dust(x, R, 14 + tier * 6, (r) => [cx - 60 + r * 120, gy - R() * 70], B, 0.3, 1, 0.3, 0.8);
  },
  // 净化星辉（技能 · 罕见）：一枚星被一圈光洗净——身上的暗紫污渍剥落、往外飞散并消融
  purify(x, R, tier) {
    const cx = 86, cy = 58;
    shade(x, cx, cy, 66, 0.55);
    bloom(x, cx, cy, 56, TH, 0.42);
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * TAU + R() * 0.4, r = 30 + R() * 26, k = 1 - (r - 30) / 30;
      cel(x, shape(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.86, 4 + 3.5 * k, a, named('shard' + (i % 3))), INK, { lrow: V, tl: 0.55, t: [0.25, 0.6, 1], d: 0.4, h: 0.3, a: 0.35 + 0.6 * k, layer: 'fg' });
    }
    cel(x, shape(cx, cy, 48, -0.6, named('brushRing')), M, { d: 0.7, h: 0.5, a: 0.95 });
    cel(x, shape(cx, cy, 38, 2.2, (p) => crescent(p, 0.08)), TH, { d: 0.5, h: 0.4, a: 0.85 });
    star4At(x, cx, cy, 31, TH);
    [[cx - 8, cy + 13, 0.45], [cx + 11, cy - 5, 0.4]].forEach(([px, py, a]) => cel(x, shape(px, py, 5, 0.5, named('ember')), INK, { lrow: V, tl: 0.5, t: [0.25, 0.6, 1], d: 0.3, h: 0.2, a, layer: 'fg' }));
    for (let i = 0; i < 8 + tier * 4; i++) spark(x, cx - 50 + R() * 100, cy - 44 + R() * 88, 1.2 + R() * 1.4, TH, 0.9);
  },
  // 弱点解析（技能 · 罕见）：一块灰蓝甲壳上的紫色裂痕被准星锁住，分析光线从准星拉出两枚读数环
  weakSpot(x, R, tier) {
    const cx = 92, cy = 62;
    shade(x, cx, cy, 66, 0.5);
    cel(x, shape(cx + 4, cy + 8, 1, 0, (p) => smoothClosed(p, [[-48, -16], [-12, -38], [34, -34], [54, 4], [36, 34], [-8, 40], [-46, 22]])), WK, { t: [0.3, 0.46, 0.62], d: 3 });
    cel(x, shape(cx + 4, cy + 8, 1, 0, (p) => smoothClosed(p, [[-30, -10], [-6, -24], [22, -20], [34, 2], [22, 20], [-4, 24], [-28, 12]])), WK, { t: [0.42, 0.56, 0.7], d: 1.6, lw: 0.4 });
    const p = new Pth(); crackLine(p, [[cx - 14, cy - 18], [cx - 4, cy - 6], [cx - 9, cy + 4], [cx + 2, cy + 14], [cx - 2, cy + 26]], 2.6); crackLine(p, [[cx - 4, cy - 6], [cx + 12, cy - 10], [cx + 22, cy - 4]], 1.8);
    bloom(x, cx - 2, cy + 2, 24, V, 0.5);
    flat(x, p, V, 0.85, 1, { layer: 'main', lw: 0.7, tl: 0.05 });
    streak(x, [[cx, cy], [cx + 40, cy - 30], [146, 28]], TH, 0.5, 0.65);
    streak(x, [[cx, cy], [cx - 30, cy - 30], [58, 24]], TH, 0.5, 0.55);
    [[146, 28], [58, 24]].forEach(([px, py]) => cel(x, shape(px, py, 6, 0, (q) => ringBand(q, 1, 0.16, 0)), TH, { d: 0.3, h: 0.3, lw: 0.3, layer: 'fg' }));
    cel(x, shape(cx - 2, cy + 2, 31, 0.2, named('scope')), GD, { d: 0.7, h: 0.5 });
    cel(x, shape(cx - 2, cy + 2, 46, -0.4, (p2) => ringBand(p2, 1, 0.025, 4, 1, 0.3)), GD, { d: 0.3, h: 0.3, a: 0.75 });
    for (let i = 0; i < 6 + tier * 4; i++) { const a = R() * TAU, r = 10 + R() * 22; cel(x, shape(cx - 2 + Math.cos(a) * r, cy + 2 + Math.sin(a) * r, 2.4 + R() * 2, a, named('shard' + (i % 3))), V, { d: 0.3, h: 0.2, lw: 0.3, layer: 'fg' }); }
  },
  // 星核过载（技能 · 稀有）：一颗过载发光的星核，表面裂出光缝，光刃与电弧向外溢出，外圈刻度环被撑开
  coreOverload(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 70, 0.6);
    bloom(x, cx, cy, 64, GD, 0.38);
    cel(x, shape(cx, cy, 54, 0.2, named('speedFan')), TH, { d: 0.4, h: 0.3, a: 0.6, lw: 0.3 });
    cel(x, shape(cx, cy, 44, 0.05, named('burst8')), GD, { d: 1.2, h: 0.6, core: shape(cx, cy, 20, 0.05, named('burst8')) });
    cel(x, shape(cx, cy, 36, 0, (p) => ringBand(p, 1, 0.05, 5, 1, 0.26)), GD, { d: 0.5, h: 0.4 });
    flat(x, shape(cx, cy, 36, 0, (p) => ticks(p, 1.08, 30, 1, 0.07, 3)), GD, 0.8, 0.8, { layer: 'main' });
    for (let k = 0; k < 3; k++) {
      const a0 = -2.4 + k * 2.1, pts = [[cx + Math.cos(a0) * 16, cy + Math.sin(a0) * 16]];
      for (let i = 1; i <= 4; i++) { const r = 16 + i * 10, a = a0 + (i % 2 ? 0.22 : -0.18); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      const p = new Pth(); crackLine(p, pts, 1.6); cel(x, p, TH, { d: 0.2, h: 0.2, lw: 0.4 });
    }
    cel(x, shape(cx, cy, 17, 0, (p) => p.arc(0, 0, 1, 0, TAU)), M, { d: 2.2, h: 1.2, t: [0.6, 0.8, 0.94] });
    const p = new Pth(); crackLine(p, [[cx - 12, cy - 6], [cx - 3, cy - 2], [cx + 2, cy - 10], [cx + 10, cy - 4]], 1.4); crackLine(p, [[cx - 3, cy - 2], [cx + 1, cy + 8], [cx + 8, cy + 12]], 1.2);
    flat(x, p, TH, 1, 1, { layer: 'main' });
    for (let i = 0; i < 12 + tier * 6; i++) { const a = R() * TAU, r = 40 + R() * 26; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 1 + R() * 2, i % 2 ? GD : TH, 0.9); }
  },
  // 回溯星光（技能 · 稀有）：钟面刻度前一道斩击 / 一发弹道被时光倒卷，残影沿逆时针的回旋箭头倒退重放
  rewind(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 70, 0.6);
    bloom(x, cx, cy, 58, M, 0.32);
    cel(x, shape(cx, cy, 44, 0, (p) => ringBand(p, 1, 0.035, 12, 1, 0.08)), GD, { d: 0.4, h: 0.3, a: 0.85 });
    flat(x, shape(cx, cy, 44, 0, (p) => ticks(p, 0.86, 60, 1, 0.06, 5)), GD, 0.8, 0.7, { layer: 'main' });
    cel(x, shape(cx, cy, 36, -0.4, (p) => { p.arc(0, 0, 1.05, -2.6, 1.0); p.arc(0, 0, 0.93, 1.0, -2.6, true); p.closePath(); }), TH, { d: 0.6, h: 0.4 });
    const ah = [cx + Math.cos(-3.0) * 37.8, cy + Math.sin(-3.0) * 37.8];
    cel(x, shape(ah[0], ah[1], 9, -3.0 - Math.PI / 2 + 0.2, (p) => blade(p, 0, -0.4, 0.9, 0.5, 0.2)), TH, { d: 0.5, h: 0.4 });
    [[0.32, 0.35, 12], [0.6, 0.16, 22]].forEach(([a, al, dx]) => cel(x, shape(cx + 8 - dx, cy - 4 + dx * 0.5, 32, -0.5 - a, named('slashFan')), M, { d: 0.6, h: 0.4, a: al, lw: 0.4 }));
    cel(x, shape(cx + 8, cy - 4, 32, -0.5, named('slashFan')), S, { d: 1, h: 0.5, core: shape(cx + 10, cy - 6, 22, -0.5, named('crescent')) });
    if (tier >= 2) { [[60, 88, 0.5], [74, 84, 0.3]].forEach(([bx, by, a]) => cel(x, shape(bx, by, 6, -0.3, named('bullet')), F, { d: 0.3, h: 0.2, a, lw: 0.3 })); cel(x, shape(104, 76, 7, -0.3, named('bullet')), F, { d: 0.4, h: 0.3, t: [0.6, 0.8, 0.95] }); }
    for (let i = 0; i < 12 + tier * 5; i++) { const a = -2.6 + R() * 3.6, r = 34 + R() * 10; spark(x, cx + Math.cos(a - 0.4) * r, cy + Math.sin(a - 0.4) * r, 1 + R() * 1.6, i % 2 ? GD : M, 0.9); }
  },
  // 灯烬（技能 · 普通 · 事件牌）：一粒将熄的灯烬星火悬在一圈细刻度里，上方一缕淡烟
  emberSpark(x, R, tier) {
    const cx = 86, cy = 64;
    shade(x, cx, cy, 56, 0.55);
    bloom(x, cx, cy, 34, EM, 0.4);
    cel(x, shape(cx, cy - 34, 14, 0.2, named('puff0')), SMW, { d: 0.8, h: 0.5, a: 0.45, lw: 0.4 });
    cel(x, shape(cx + 4, cy - 46, 9, -0.3, named('puff1')), SMW, { d: 0.6, h: 0.4, a: 0.3, lw: 0.4 });
    cel(x, shape(cx, cy, 28, 0, (p) => ringBand(p, 1, 0.04, 8, 1, 0.12)), GD, { d: 0.4, h: 0.3 });
    flat(x, shape(cx, cy, 28, 0, (p) => ticks(p, 1.08, 40, 1, 0.07, 5)), GD, 0.8, 0.8, { layer: 'main' });
    flameAt(x, cx, cy - 2, 15, { k: 'flame0' });
    cel(x, shape(cx, cy + 6, 5, 0, named('ember')), EM, { d: 0.4, h: 0.3, t: [0.5, 0.75, 0.95] });
    for (let i = 0; i < 5 + tier * 3; i++) spark(x, cx - 18 + R() * 36, cy - 30 + R() * 30, 1 + R() * 1.2, EM, 0.85, 'ember');
  },

  /* ───── 诅咒（只来自事件）───── */
  // 星蚀低语：一枚四角星芒被墨黑的裂纹从中间蚀开，裂纹边缘泛暗紫，周围几缕低语般的暗色烟丝
  curse1(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 66, 0.65);
    bloom(x, cx, cy, 52, V, 0.24);
    for (let k = 0; k < 4; k++) { const a = k * 1.6 + 0.4; cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, cx + Math.cos(a) * 30, cy + Math.sin(a) * 26, cx + Math.cos(a + 0.7) * 46, cy + Math.sin(a + 0.7) * 38, cx + Math.cos(a + 1.3) * 40, cy + Math.sin(a + 1.3) * 30, 2.6)), V, { t: [0.15, 0.3, 0.5], d: 0.5, h: 0.3, a: 0.7, layer: 'bg' }); }
    const split = (side) => { x.save(); x.clip(toP(halfPlane(side))); dimStar(x, cx + side * 2.2, cy - side * 1.2, 34); x.restore(); };
    split(-1); split(1);
    const p = new Pth(); crackLine(p, [[cx - 4, cy - 36], [cx + 3, cy - 18], [cx - 4, cy - 4], [cx + 4, cy + 10], [cx - 2, cy + 22], [cx + 3, cy + 36]], 3.4);
    crackLine(p, [[cx - 4, cy - 4], [cx - 16, cy + 4], [cx - 24, cy + 2]], 1.6); crackLine(p, [[cx + 4, cy + 10], [cx + 15, cy + 6], [cx + 22, cy + 12]], 1.4);
    bloom(x, cx, cy, 24, V, 0.45, 0.6, 1.6);
    flat(x, p, INK, 0.1, 1, { layer: 'main', lw: 1.1, tl: 0 });
    for (let i = 0; i < 10 + tier * 4; i++) { const a = R() * TAU, r = 14 + R() * 34; cel(x, shape(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.8 + R() * 2.2, a, named('ember')), V, { t: [0.15, 0.3, 0.55], d: 0.3, h: 0.2, lw: 0.3, layer: 'fg' }); }
  },
  // 拂晓烙印：一道拂晓色的烙印弧压在四角星芒上，弧的边缘焦黑、冒着暖灰的烟
  dawnBrand(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 66, 0.65);
    bloom(x, cx + 10, cy - 6, 50, RO, 0.26);
    dimStar(x, cx, cy, 34);
    cel(x, shape(cx - 6, cy + 4, 40, -0.75, (p) => crescent(p, 0.2)), RO, { lrow: INK, tl: 0, lw: 1.4, d: 1.6, h: 0.8, core: shape(cx - 4, cy + 2, 34, -0.75, (p) => crescent(p, 0.06)) });
    [[cx + 26, cy - 36, 10, 0], [cx - 30, cy + 34, 8, 1], [cx + 36, cy - 20, 6, 0]].forEach(([px, py, s, k]) => cel(x, shape(px, py, s, 0.3, named('puff' + k)), SMW, { d: 0.6, h: 0.4, a: 0.6, lw: 0.4, layer: 'fg' }));
    for (let i = 0; i < 8 + tier * 4; i++) { const t = R(), a = -0.75 + (t - 0.5) * 2.4; spark(x, cx - 6 + Math.cos(a) * 42, cy + 4 + Math.sin(a) * 42, 1 + R() * 1.4, EM, 0.85, 'ember'); }
  },
  // 寒噤：一枚四角星芒被冰霜从边缘冻住——冰棱碎片从四周往里长，冷白的霜裂纹爬上星芒
  chill(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 66, 0.6);
    bloom(x, cx, cy, 54, B, 0.26);
    dimStar(x, cx, cy, 34);
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU + 0.2, r = 30 + (i % 2) * 6, s = 9 + (i % 3) * 3;
      cel(x, shape(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, s, a + Math.PI, (p) => blade(p, 0, -0.2, 1, 0.26, 0.4, (i % 2 ? 0.3 : -0.3))), SM, { d: 0.6, h: 0.5, lrow: B, tl: 0.15 });
    }
    const p = new Pth(); crackLine(p, [[cx - 26, cy - 4], [cx - 14, cy - 2], [cx - 8, cy - 10]], 1.2); crackLine(p, [[cx + 24, cy + 6], [cx + 12, cy + 2], [cx + 6, cy + 10]], 1.2); crackLine(p, [[cx + 2, cy - 30], [cx - 2, cy - 18], [cx + 4, cy - 10]], 1.1);
    flat(x, p, SM, 0.95, 1, { layer: 'main', lw: 0.4, tl: 0.2 });
    for (let i = 0; i < 10 + tier * 4; i++) spark(x, cx - 52 + R() * 104, cy - 44 + R() * 88, 1 + R() * 1.4, SM, 0.85);
  },

  /* ───── 状态（第三幕起敌人塞进弃牌堆）───── */
  // 冻伤：地面上冒出一簇冰晶（冰裂纹 + 冷白高光），一滴冻住的水珠，四周冷雾
  frostbite(x, R, tier) {
    const cx = 86, gy = 98;
    shade(x, cx, 66, 66, 0.55);
    bloom(x, cx, gy - 20, 56, B, 0.3, 0.8, 0.7);
    flat(x, shape(cx, gy, 52, 0, (p) => ringBand(p, 1, 0.03, 0, 0.18)), B, 0.85, 0.7, { layer: 'bg' });
    [[-34, -1.95, 34, 7], [30, -1.15, 38, 7], [-16, -1.75, 52, 9], [14, -1.35, 58, 10], [0, -1.57, 70, 11], [-46, -2.3, 20, 5], [44, -0.85, 24, 5]].sort((a, b) => a[2] - b[2]).forEach(([dx, a, L, w], i) => {
      const bx = cx + dx * 0.6, by = gy;
      cel(x, shape(bx, by, 1, 0, (p) => blade(p, a, 0, L, w, 0.2)), B, { d: 1.4, h: 0.8, t: [0.3, 0.55, 0.85], core: shape(bx, by, 1, 0, (p) => blade(p, a, L * 0.3, L * 0.85, w * 0.22, 0.2)), ct: 1 });
    });
    const p = new Pth(); crackLine(p, [[cx - 4, gy - 60], [cx + 1, gy - 44], [cx - 3, gy - 30]], 0.9); crackLine(p, [[cx + 10, gy - 44], [cx + 14, gy - 30]], 0.8);
    flat(x, p, SM, 1, 0.9, { layer: 'main' });
    cel(x, shape(cx + 34, gy - 52, 7, 0, (p2) => { p2.moveTo(0, -1); p2.bezierCurveTo(0.5, -0.3, 0.75, 0.2, 0.62, 0.55); p2.arc(0, 0.45, 0.62, 0.16, Math.PI - 0.16); p2.bezierCurveTo(-0.75, 0.2, -0.5, -0.3, 0, -1); p2.closePath(); }), SM, { d: 0.6, h: 0.4 });
    for (let i = 0; i < 12 + tier * 4; i++) spark(x, cx - 56 + R() * 112, gy - 10 - R() * 80, 0.9 + R() * 1.4, SM, 0.85);
  },
  // 炫目：一团刺眼的白光爆闪（长短交替的光刃 + 两圈光环），三颗晕头小星沿椭圆轨道打转
  dazzle(x, R, tier) {
    const cx = 86, cy = 58;
    shade(x, cx, cy, 62, 0.5);
    bloom(x, cx, cy, 64, TH, 0.5, 0.95);
    cel(x, shape(cx, cy, 50, 0.12, named('speedFan')), TH, { d: 0.4, h: 0.3, a: 0.7, lw: 0.3 });
    cel(x, shape(cx, cy, 42, 0.2, named('burst8')), TH, { d: 1, h: 0.6, t: [0.6, 0.8, 0.94], core: shape(cx, cy, 24, 0.2, named('burst8')) });
    cel(x, shape(cx, cy, 30, 0.8, named('brushRing')), TH, { d: 0.5, h: 0.4, a: 0.85 });
    const ox = cx, oy = cy - 34;
    flat(x, shape(ox, oy, 26, 0, (p) => ringBand(p, 1, 0.03, 3, 0.3, 0.35)), GD, 0.85, 0.8, { layer: 'fg' });
    [0.3, 2.4, 4.4].forEach((a, i) => star4At(x, ox + Math.cos(a) * 26, oy + Math.sin(a) * 26 * 0.3, 6 - i, GD, { layer: 'fg' }));
    for (let i = 0; i < 10 + tier * 4; i++) { const a = R() * TAU, r = 38 + R() * 24; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 1 + R() * 1.6, TH, 0.9); }
  },
  // 回声：一枚星芒发出的波纹一圈圈荡开，同一枚星芒的残影沿波纹越来越淡地重复
  echoCard(x, R, tier) {
    const cx = 56, cy = 60;
    shade(x, 88, cy, 70, 0.55);
    bloom(x, cx, cy, 36, M, 0.36);
    [24, 44, 66, 90].forEach((r, i) => cel(x, shape(cx, cy, r, 0, (p) => { p.arc(0, 0, 1, -0.9, 0.9); p.arc(0, 0, 1 - 0.07 / (1 + i * 0.4), 0.9, -0.9, true); p.closePath(); }), M, { d: 0.4, h: 0.3, a: 0.95 - i * 0.2, lw: 0.4 }));
    [[cx + 34, cy, 10, 0.75], [cx + 56, cy, 8, 0.5], [cx + 80, cy, 6.5, 0.3]].forEach(([px, py, s, a]) => glintAt(x, px, py, s, M, { a }));
    glintAt(x, cx, cy, 16, M);
    for (let i = 0; i < 8 + tier * 4; i++) { const a = (R() - 0.5) * 1.6, r = 20 + R() * 70; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.9 + R() * 1.2, M, 0.85); }
  },
  // 旧日回响（终幕 · 纬·维迦塞的状态牌）：一枚半透明的黄铜星盘残影（维迦六十年的记忆）悬在中间，一圈圈环纹荡开、越往外越淡，旁边几颗褪色的星
  pastEcho(x, R, tier) {
    const cx = 84, cy = 60;
    shade(x, 86, cy, 70, 0.55);
    bloom(x, cx, cy, 46, M, 0.34);
    [30, 48, 68].forEach((r, i) => cel(x, shape(cx, cy, r, 0, (p) => { p.arc(0, 0, 1, 0.2, TAU - 0.2); p.arc(0, 0, 1 - 0.06 / (1 + i * 0.5), TAU - 0.2, 0.2, true); p.closePath(); }), M, { d: 0.4, h: 0.3, a: 0.85 - i * 0.22, lw: 0.4 }));
    astrolabe(x, cx, cy, 22, 0.7);
    [[cx + 38, cy - 28, 8, 0.6], [cx - 42, cy + 22, 6.5, 0.45], [cx + 30, cy + 30, 5, 0.35]].forEach(([px, py, s, a]) => glintAt(x, px, py, s, M, { a }));
    for (let i = 0; i < 8 + tier * 4; i++) { const a = R() * TAU, r = 28 + R() * 46; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.85, 0.9 + R() * 1.2, M, 0.8); }
  },

  /* ───── 衍生（不进任何池）───── */
  // 啾比的助攻（终幕「老啾的齿轮」每场塞一张）：圆滚滚的小星盘机器啾比从左下飞来，身后一道速度光带，朝右上抛出一张发光的牌（机器没有脸，只有一颗镜头星光）
  chubiAssist(x, R, tier) {
    const cx = 66, cy = 70, kx = 116, ky = 40;
    shade(x, 86, 60, 68, 0.5);
    bloom(x, cx, cy, 42, GD, 0.3);
    streak(x, quad([18, 104], [34, 92], [cx - 18, cy + 8], 10), TH, 0.9, 0.7);
    cel(x, shape(cx - 14, cy - 17, 9, -0.55, (p) => blade(p, -Math.PI / 2, 0, 1, 0.42, 0.3)), GD, { d: 0.5, h: 0.4 });
    cel(x, shape(cx + 14, cy - 17, 9, 0.55, (p) => blade(p, -Math.PI / 2, 0, 1, 0.42, 0.3)), GD, { d: 0.5, h: 0.4 });
    cel(x, shape(cx, cy, 20, 0, (p) => p.arc(0, 0, 1, 0, TAU)), GD, { d: 1, h: 0.6, core: shape(cx - 5, cy - 6, 7, 0, (p) => p.arc(0, 0, 1, 0, TAU)), ct: 0.8 });
    cel(x, shape(cx, cy, 27, -0.35, (p) => ringBand(p, 1, 0.07, 0, 0.3)), TH, { d: 0.4, h: 0.3, a: 0.9 });
    glintAt(x, cx + 6, cy - 2, 6, TH);
    streak(x, quad([cx + 20, cy - 12], [92, 48], [kx - 12, ky + 4], 10), TH, 0.8, 0.6);
    cel(x, shape(kx, ky, 15, 0.35, (p) => { p.moveTo(-0.5, -1); p.lineTo(0.5, -1); p.quadraticCurveTo(0.62, -1, 0.62, -0.86); p.lineTo(0.62, 0.86); p.quadraticCurveTo(0.62, 1, 0.5, 1); p.lineTo(-0.5, 1); p.quadraticCurveTo(-0.62, 1, -0.62, 0.86); p.lineTo(-0.62, -0.86); p.quadraticCurveTo(-0.62, -1, -0.5, -1); p.closePath(); }), TH, { d: 0.6, h: 0.5, core: shape(kx, ky, 6, 0.35, (p) => star4(p, 0.3)), ct: 0.9 });
    for (let i = 0; i < 8 + tier * 4; i++) { const a = R() * TAU, r = 10 + R() * 22; spark(x, kx + Math.cos(a) * r, ky + Math.sin(a) * r, 0.9 + R() * 1.3, TH, 0.9); }
  },

  /* ───── 诺瓦（星图师：黄铜星盘 + 星图光丝）───── */
  // 观星（起始 · 技能）：悬浮的黄铜星盘投出星图光丝，连到右边几颗被标记的星；星盘下一圈淡淡的格挡光
  stargaze(x, R, tier) {
    shade(x, 86, 60, 68, 0.5);
    bloom(x, 62, 66, 40, GD, 0.32);
    flat(x, shape(62, 92, 30, 0, (p) => ringBand(p, 1, 0.05, 0, 0.24)), B, 0.85, 0.7, { layer: 'bg' });
    const T = [[114, 34], [138, 58], [118, 84]];
    T.forEach(([tx, ty]) => streak(x, quad([70, 60], [96, (ty + 60) / 2 - 4], [tx, ty], 12), TH, 0.55, 0.75));
    astrolabe(x, 62, 64, 24, 0.5);
    T.forEach(([tx, ty], i) => glintAt(x, tx, ty, 10 - i, TH));
    for (let i = 0; i < 8 + tier * 4; i++) spark(x, 90 + R() * 60, 24 + R() * 80, 0.9 + R() * 1.3, TH, 0.85);
  },
  // 定位射击（起始 · 攻击）：一道星图光束钉进右上的准星，准星中心的星芒炸开（引爆）
  pinShot(x, R, tier) {
    shade(x, 90, 60, 68, 0.5);
    bloom(x, 116, 48, 34, TH, 0.36);
    streak(x, [[46, 86], [80, 68], [112, 50]], TH, 1.2, 0.85);
    astrolabe(x, 50, 84, 12, -0.5);
    cel(x, shape(116, 48, 18, Math.PI + 0.5, named('burstDir')), GD, { d: 0.7, h: 0.4, core: shape(116, 48, 8, Math.PI + 0.5, named('burstDir')) });
    cel(x, shape(116, 48, 24, 0.3, named('scope')), GD, { d: 0.5, h: 0.4 });
    glintAt(x, 116, 48, 10, TH);
    for (let i = 0; i < 8 + tier * 4; i++) { const a = R() * TAU, r = 14 + R() * 20; spark(x, 116 + Math.cos(a) * r, 48 + Math.sin(a) * r, 1 + R() * 1.4, TH, 0.9); }
  },
  // 星轨导引（起始 · 伏星）：地面星阵上绕起一圈倾斜的星轨，引着一颗彗星往右上飞，轨道上几颗导引小星
  starGuide(x, R, tier) {
    const cx = 80;
    shade(x, 86, 60, 68, 0.5);
    bloom(x, cx, 96, 52, GD, 0.32, 0.8, 0.4);
    groundSigil(x, cx, 98, 48, 0.24, GD, 0.85);
    bloom(x, 118, 40, 26, TH, 0.36);
    const orb = []; for (let i = 0; i <= 40; i++) { const a = Math.PI * 0.85 + i / 40 * Math.PI * 1.55; orb.push([cx + Math.cos(a) * 46, 64 + Math.sin(a) * 22 - (i / 40) * 18]); }
    streak(x, orb, TH, 1.1, 0.75);
    [8, 18, 28].forEach((i, k) => glintAt(x, orb[i][0], orb[i][1], 5 + k, GD));
    const h = orb[40], q = orb[36], ang = Math.atan2(h[1] - q[1], h[0] - q[0]);
    cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, h[0], h[1], orb[34][0], orb[34][1] + 2, orb[26][0], orb[26][1], 5.4)), TH, { d: 0.6, h: 0.45, core: shape(0, 0, 1, 0, (p) => taperStroke(p, h[0], h[1], orb[37][0], orb[37][1], orb[33][0], orb[33][1], 2)) });
    cel(x, shape(h[0], h[1], 12, ang, named('tear')), TH, { d: 0.5, h: 0.4, t: [0.55, 0.78, 0.95] });
    glintAt(x, h[0] + Math.cos(ang) * 5, h[1] + Math.sin(ang) * 5, 11, TH);
    for (let i = 0; i < 10 + tier * 4; i++) { const p = orb[Math.floor(R() * 40)]; spark(x, p[0] + (R() - 0.5) * 8, p[1] + (R() - 0.5) * 8, 1 + R() * 1.3, GD, 0.85); }
  },
  // 星辉转赠（技能 · 普通）：一颗能量宝石沿一条金色光带从左下飞向右边搭档的光环，身后拖着星屑
  starGift(x, R, tier) {
    shade(x, 90, 60, 68, 0.5);
    bloom(x, 124, 62, 36, TH, 0.32);
    cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, 104, 46, 76, 18, 40, 92, 4.6, 0.4)), GD, { d: 0.7, h: 0.5, a: 0.9, core: shape(0, 0, 1, 0, (p) => taperStroke(p, 104, 46, 82, 26, 62, 52, 1.4, 0.2)) });
    cel(x, shape(128, 62, 28, 0.12, (p) => { p.push(0, 0, 1, Math.PI / 2); ringBand(p, 1, 0.1, 0, 0.4); p.pop(); }), TH, { d: 0.9 });
    flat(x, shape(128, 62, 28, 0.12 + Math.PI / 2, (p) => ticks(p, 1.12, 26, 0.4, 0.06, 4)), GD, 0.8, 0.8, { layer: 'main' });
    bloom(x, 106, 46, 20, GD, 0.5);
    cel(x, shape(106, 46, 16, 0.35, gem), GD, { d: 1.2, h: 0.7, t: [0.55, 0.78, 0.95], core: shape(106, 46, 6, 0.35, gem) });
    dust(x, R, 18 + tier * 6, (r) => [104 - r * 60 + (R() - 0.5) * 10, 46 - Math.sin(r * Math.PI) * 26 + r * 46 + (R() - 0.5) * 10], GD, 0.3, 1.1, 0.3, 0.9);
    for (let i = 0; i < 5 + tier * 3; i++) spark(x, 116 + R() * 26, 34 + R() * 56, 1 + R() * 1.4, TH, 0.85);
  },
  // 晨星预兆（伏星 · 普通）：低处一道地平线弧光，一颗晨星正从弧后升起、放出长短光芒，四周两圈预兆的细环
  dawnOmen(x, R, tier) {
    const cx = 84, sy0 = 58;
    shade(x, cx, 62, 68, 0.5);
    bloom(x, cx, 92, 70, GD, 0.36, 0.8, 0.35);
    bloom(x, cx, sy0, 40, GD, 0.34);
    [30, 42].forEach((r, i) => flat(x, shape(cx, sy0, r, 0, (p) => ringBand(p, 1, 0.03, 6, 1, 0.16)), GD, 0.8, 0.7 - i * 0.25, { layer: 'bg' }));
    cel(x, shape(cx, sy0, 46, 0, (p) => { for (let i = 0; i < 8; i++) blade(p, i * TAU / 8 + TAU / 16, 0.3, i % 2 ? 0.62 : 0.9, 0.03, 0.3); }), GD, { a: 0.55, d: 0.3, h: 0.3, lw: 0.3, layer: 'bg' });
    cel(x, shape(cx, 196, 106, 0, (p) => { p.arc(0, 0, 1, Math.PI + 0.62, -0.62); p.arc(0, 0, 0.965, -0.62, Math.PI + 0.62, true); p.closePath(); }), GD, { d: 0.6, h: 0.4, layer: 'bg' });
    star4At(x, cx, sy0, 26, GD, { w: 0.22 });
    glintAt(x, cx, sy0, 10, TH);
    for (let i = 0; i < 8 + tier * 4; i++) spark(x, cx - 54 + R() * 108, 24 + R() * 64, 0.9 + R() * 1.2, TH, 0.85);
  },
  // 星潮涌动（技能 · 稀有）：三层星光潮浪从左往右卷起，浪头翻着白沫，浪尖托着能量宝石，最上方一颗大星放出金线
  starTide(x, R, tier) {
    shade(x, 86, 62, 72, 0.6);
    bloom(x, 104, 30, 40, GD, 0.36);
    bloom(x, 86, 84, 62, S, 0.3, 0.8, 0.6);
    if (tier >= 2) cel(x, shape(104, 30, 44, 0, (p) => { for (let i = 0; i < 12; i++) blade(p, i * TAU / 12, 0.15, i % 2 ? 0.6 : 1, 0.03, 0.3); }), GD, { a: 0.5, d: 0.3, h: 0.3, lw: 0.3, layer: 'bg' });
    const wave = (p, y0, amp, ph) => {
      const top = []; for (let i = 0; i <= 14; i++) { const t = i / 14; top.push([10 + t * 150, y0 - amp * Math.sin(t * Math.PI * 1.7 + ph) - t * 10]); }
      p.moveTo(10, 116); p.lineTo(top[0][0], top[0][1]);
      for (let i = 1; i < top.length; i++) { const q = top[i - 1], c = top[i]; p.quadraticCurveTo(q[0], q[1], (q[0] + c[0]) / 2, (q[1] + c[1]) / 2); }
      p.lineTo(160, top[14][1]); p.lineTo(160, 116); p.closePath();
      return top;
    };
    const crests = [];
    [[74, 9, 0.2, 0.8, [0.05, 0.12, 0.22]], [88, 11, 1.4, 0.92, [0.08, 0.17, 0.3]], [102, 9, 2.6, 1, [0.12, 0.24, 0.4]]].forEach(([y0, amp, ph, a, t]) => {
      const p = new Pth(), top = wave(p, y0, amp, ph);
      cel(x, p, S, { d: 2.2, h: 1, a, t });
      let best = 1; top.forEach((q, i) => { if (i > 0 && i < 14 && q[1] < top[best][1]) best = i; });
      const c = top[best]; crests.push(c);
      cel(x, shape(c[0] + 6, c[1] + 3, 9, -0.5, (q) => crescent(q, 0.14)), M, { d: 0.4, h: 0.3, a, layer: 'fg' });
    });
    crests.forEach(([gx, gy], i) => { bloom(x, gx, gy - 9, 13, GD, 0.45); cel(x, shape(gx, gy - 9, 8 - i, 0.2, gem), GD, { d: 0.6, h: 0.4, t: [0.55, 0.78, 0.95] }); });
    star4At(x, 104, 30, 15, GD);
    for (let i = 0; i < 12 + tier * 6; i++) spark(x, 20 + R() * 134, 48 + R() * 56, 0.9 + R() * 1.4, i % 2 ? TH : GD, 0.85);
  },
  // 星潮共鸣（能力 · 罕见，无色，v1.7 破限）：三道同心刻度环（星痕青 / 灼烧橙 / 黄铜转轮），每道环上的刻度都往外推出一格新的光点；中心一枚四角星
  tideResonance(x, R, tier) {
    const cx = 86, cy = 60;
    shade(x, cx, cy, 72, 0.6);
    bloom(x, cx, cy, 60, TH, 0.32, 0.75, 0.9);
    [[46, GD, 12], [34, F, 10], [22, S, 8]].forEach(([r, row, n], k) => {
      cel(x, shape(cx, cy, r, 0.3 * k, (p) => ringBand(p, 1, 0.07, n, 1, 0.1)), row, { d: 0.5, h: 0.4 });
      const a = -Math.PI / 2 + 0.5 * k;
      glintAt(x, cx + Math.cos(a) * (r + 7), cy + Math.sin(a) * (r + 7), 6, row);
      cel(x, shape(cx + Math.cos(a) * (r + 1), cy + Math.sin(a) * (r + 1), 5, a, (p) => blade(p, 0, -0.3, 0.9, 0.45, 0.25)), row, { d: 0.4, h: 0.3 });
    });
    bloom(x, cx, cy, 18, TH, 0.5);
    star4At(x, cx, cy, 12, TH, { rot: Math.PI / 4, w: 0.22 });
    for (let i = 0; i < 12 + tier * 5; i++) { const a = R() * TAU, r = 50 + R() * 16; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 1 + R() * 1.6, i % 3 ? TH : GD, 0.9); }
    dust(x, R, 14, (r) => [44 + r * 86, 18 + R() * 84], TH, 0.3, 0.8, 0.25, 0.7);
  },

};

/** 星蚀低语的左右两半裁切（一条略弯的竖向分界）。 */
function halfPlane(side) {
  const p = new Pth(), cx = 86;
  p.moveTo(cx, 0); p.bezierCurveTo(cx + 6, 40, cx - 6, 80, cx + 2, 140);
  if (side < 0) { p.lineTo(0, 140); p.lineTo(0, 0); } else { p.lineTo(168, 140); p.lineTo(168, 0); }
  p.closePath();
  return p;
}
