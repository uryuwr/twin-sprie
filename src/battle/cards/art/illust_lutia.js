/* cards 模块 · 程序卡图插画：露缇亚（冷青星辉、星芒、月牙、星盘光环盾）。技术美术 · 卡面程序插画 v1，2026-11-21。
 * 每个画法 (x, R, tier)：x = 已按 BG_PX 缩放到卡图盒 168×140 的 2D 上下文（卡窗 12..156 × 12..112），R = 确定性随机，tier = RARITY 的 order。
 * 构图避开禁区：费用章 (21,21) r17.5、星座徽 (21,99) r13.5、伏星封印钮 (147,21) r10.5、标题条 y ≥ 113；主体落在 (88, 60) 附近。 */
import { ROW, TAU, Pth, cel, flat, bloom, shade, streak, quad, spark, dust, shape, groundSigil, blade, taperStroke, named, star4, crescent, ringBand, ticks } from './illust_kit.js';

const S = ROW.star, M = ROW.moon, TH = ROW.thread, GD = ROW.gold, INK = ROW.ink, V = ROW.vuln;

/** 星芒（星痕）：硬边剪影 + 芯。 */
export function glintAt(x, cx, cy, s, row, o) {
  o = o || {};
  cel(x, shape(cx, cy, s, o.rot || 0, named('glint')), row == null ? S : row, { d: Math.min(1.2, s * 0.05), h: 0.45, core: shape(cx, cy, s * 0.42, o.rot || 0, named('glint')), a: o.a, layer: o.layer });
}
/** 四角星（实心臂）。 */
export function star4At(x, cx, cy, s, row, o) {
  o = o || {};
  cel(x, shape(cx, cy, s, o.rot || 0, (p) => star4(p, o.w || 0.2)), row == null ? TH : row, { d: Math.min(1.6, s * 0.07), h: 0.6, core: shape(cx, cy, s * 0.4, o.rot || 0, (p) => star4(p, 0.24)), a: o.a, layer: o.layer });
}
/** 星图连线：点集 + 连线（淡金细线 + 小星点）。 */
function chart(x, pts, links, row, a) {
  const p = new Pth();
  for (const [i, j] of links) { const A = pts[i], B = pts[j]; taperStroke(p, A[0], A[1], (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, B[0], B[1], 0.45, 0.45); }
  flat(x, p, row, 0.85, a, { layer: 'main' });
  pts.forEach(([px, py], i) => spark(x, px, py, i % 2 ? 2 : 2.8, row, 0.95));
}
/** 运动弧：一道月牙形的扫光（"星纹流转"），中心 (cx, cy)、半径 r、朝向 rot。 */
function sweep(x, cx, cy, r, rot, row, a, th) { cel(x, shape(cx, cy, r, rot, (p) => crescent(p, th == null ? 0.06 : th)), row, { d: 0.5, h: 0.4, a, lw: 0.5 }); }

/** 星光细剑（剑尖朝 +x）：比 fx2 的 sword 宽一档的剑身（卡面尺寸下要读得出是剑）+ 弯护手 + 剑柄 + 圆柄头。 */
function starSword(p) {
  blade(p, 0, -0.22, 0.98, 0.12, 0.22);
  p.moveTo(-0.2, -0.3); p.quadraticCurveTo(-0.1, -0.06, -0.24, 0); p.quadraticCurveTo(-0.1, 0.06, -0.2, 0.3); p.quadraticCurveTo(-0.36, 0, -0.2, -0.3); p.closePath();
  blade(p, Math.PI, 0.2, 0.56, 0.05, 0.15);
  p.moveTo(-0.5, 0); p.arc(-0.58, 0, 0.08, 0, TAU);
}

export const LUTIA = {
  // 星盘守护（起始 · 技能 · 普通）：星盘展开成护盾，刻度环 + 星图连线，外圈两道星纹流转；盾后一道背光（被护住的搭档方向）
  astroGuard(x, R, tier) {
    const cx = 88, cy = 60;
    shade(x, cx, cy, 60, 0.55);
    bloom(x, cx + 6, cy - 4, 58, S, 0.34);
    bloom(x, cx - 30, cy + 8, 30, M, 0.18, 0.7, 1.4);
    sweep(x, cx, cy, 52, -2.5, S, 0.75);
    sweep(x, cx, cy, 50, 0.65, S, 0.6);
    flat(x, shape(cx, cy, 38, 0, (p) => p.arc(0, 0, 1, 0, TAU)), S, 0.22, 0.6, { layer: 'main' });
    cel(x, shape(cx, cy, 40, 0, (p) => ringBand(p, 1, 0.1, 0)), S, { d: 1.6 });
    cel(x, shape(cx, cy, 40, 0, (p) => ringBand(p, 0.72, 0.035, 6, 1, 0.12)), GD, { d: 0.5, h: 0.4 });
    flat(x, shape(cx, cy, 40, 0, (p) => ticks(p, 0.77, 40, 1, 0.07, 5)), GD, 0.8, 0.85, { layer: 'main' });
    const pts = [[cx - 18, cy - 10], [cx - 4, cy - 20], [cx + 14, cy - 12], [cx + 18, cy + 8], [cx + 2, cy + 18], [cx - 14, cy + 12]];
    chart(x, pts, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4]], TH, 0.7);
    glintAt(x, cx, cy, 15);
    for (let i = 0; i < 7; i++) { const a = -2.6 + i * 0.22; spark(x, cx + Math.cos(a) * 54, cy + Math.sin(a) * 54, 1.6 + R() * 1.6, S, 0.9); }
    dust(x, R, 14 + tier * 8, (r) => { const a = r * TAU; return [cx + Math.cos(a) * (44 + R() * 16), cy + Math.sin(a) * (44 + R() * 14)]; }, S, 0.3, 0.9, 0.3, 0.8);
  },
  // 誓约星盾（起始伏星）：地面四角星阵翻起一道光柱，阵上浮着一面星盘光环盾的轮廓，盾内四角星刻线；右上一枚小星芒（挨打时给攻击者刻印）
  vowShield(x, R, tier) {
    const cx = 84, cy = 54;
    shade(x, cx, cy + 8, 62, 0.5);
    bloom(x, cx, 96, 52, S, 0.32, 0.8, 0.35);
    groundSigil(x, cx, 98, 48, 0.24, S, 0.9);
    bloom(x, cx, cy, 40, S, 0.24);
    streak(x, [[cx - 22, 96], [cx - 24, 70], [cx - 20, 40]], S, 0.8, 0.5);
    streak(x, [[cx + 22, 96], [cx + 24, 70], [cx + 20, 40]], S, 0.8, 0.5);
    cel(x, shape(cx, cy, 31, 0, (p) => ringBand(p, 1, 0.12, 0)), S, { d: 1.4 });
    cel(x, shape(cx, cy, 31, 0, (p) => ringBand(p, 0.74, 0.04, 4, 1, 0.2)), GD, { d: 0.5, h: 0.4 });
    cel(x, shape(cx, cy, 24, Math.PI / 4, (p) => star4(p, 0.1)), S, { d: 0.6, h: 0.5, core: shape(cx, cy, 9, Math.PI / 4, (p) => star4(p, 0.2)) });
    glintAt(x, 113, 34, 11, S);
    streak(x, quad([cx + 16, cy - 10], [104, 34], [113, 34], 10), S, 0.5, 0.6, 'fg');
    dust(x, R, 12 + tier * 6, (r) => [cx - 40 + r * 80, 92 - R() * 52], S, 0.3, 1, 0.3, 0.85);
  },
  // 星盘光环：一枚倾斜的光环盾被推向画面左侧（护向搭档），光环面上的星图连线亮起，右侧拖出三道星纹
  haloGuard(x, R, tier) {
    const cx = 78, cy = 58, rot = -0.42;
    shade(x, cx, cy, 58, 0.5);
    bloom(x, cx - 6, cy, 54, S, 0.32, 0.8, 0.8);
    for (let k = 0; k < 3; k++) {
      const yy = cy - 14 + k * 14, x0 = 104 + k * 4;
      cel(x, shape(x0 + 14, yy + 4, 1, 0, (p) => taperStroke(p, 0, 0, 14, -2 - k, 36 - k * 4, -k * 3, 3.4 - k * 0.6)), S, { d: 0.5, h: 0.4, a: 0.85 - k * 0.15, lw: 0.5 });
    }
    cel(x, shape(cx + 18, cy + 2, 30, rot, (p) => ringBand(p, 1, 0.16, 0, 0.42)), S, { a: 0.35, d: 0.8, lw: 0.4 });
    flat(x, shape(cx, cy, 36, rot, (p) => p.ellipse(0, 0, 1, 0.42, 0, 0, TAU)), S, 0.24, 0.6, { layer: 'main' });
    const pts = [[-0.6, -0.1], [-0.2, -0.26], [0.3, -0.18], [0.62, 0.06], [0.1, 0.24], [-0.4, 0.18]].map(([u, v]) => [cx + (u * Math.cos(rot) - v * 36 / 36 * Math.sin(rot)) * 36, cy + (u * Math.sin(rot) + v * Math.cos(rot)) * 36]);
    chart(x, pts, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], TH, 0.75);
    cel(x, shape(cx, cy, 36, rot, (p) => ringBand(p, 1, 0.13, 0, 0.42)), S, { d: 1.2 });
    flat(x, shape(cx, cy, 36, rot, (p) => ticks(p, 1.12, 36, 0.42, 0.06, 6)), GD, 0.8, 0.85, { layer: 'main' });
    glintAt(x, cx - 30, cy + 13, 12, S);
    dust(x, R, 12 + tier * 6, (r) => [96 + r * 50, cy - 20 + R() * 40], S, 0.3, 1, 0.3, 0.8);
  },
  // 星棘（伏星）：地面星阵刻线翻起一圈星光荆棘，刺向从右边扑来的暗色爪影，荆棘尖各一枚小星芒
  starThorn(x, R, tier) {
    const cx = 80, gy = 98;
    shade(x, cx, 70, 64, 0.5);
    bloom(x, cx, gy - 6, 56, S, 0.3, 0.8, 0.4);
    groundSigil(x, cx, gy, 50, 0.24, S, 0.85);
    cel(x, shape(140, 48, 26, Math.PI + 0.35, named('shard1')), V, { tl: 0, t: [0.1, 0.2, 0.34], d: 1.2 });
    bloom(x, 122, 52, 18, V, 0.25);
    const TH6 = [[-38, 0, -2.0, 22], [-22, 2, -1.75, 30], [-6, 3, -1.45, 40], [10, 3, -1.15, 46], [26, 2, -0.85, 40], [40, 0, -0.55, 30]];
    const tips = [];
    TH6.forEach(([dx, dy, a, L], i) => {
      const bx = cx + dx, by = gy - 4 + dy;
      cel(x, shape(bx, by, 1, 0, (p) => blade(p, a, 0, L, 3.6, 0.5, i < 3 ? -0.5 : 0.45)), S, { d: 0.9, h: 0.5, core: shape(bx, by, 1, 0, (p) => blade(p, a, L * 0.15, L * 0.75, 1.1, 0.3, i < 3 ? -0.5 : 0.45)) });
      tips.push([bx + Math.cos(a) * L, by + Math.sin(a) * L]);
    });
    tips.forEach(([tx, ty], i) => glintAt(x, tx, ty, i === 3 ? 9 : 6));
    cel(x, shape(118, 48, 12, 0.6, named('burstDir')), TH, { d: 0.6, h: 0.4 });
    dust(x, R, 12 + tier * 6, (r) => [cx - 44 + r * 96, gy - 8 - R() * 60], S, 0.3, 1, 0.3, 0.85);
  },
  // 护持星环：右侧一枚星痕化作光点，沿弧线飞回左侧，凝成一道竖立的护身星环
  guardRing(x, R, tier) {
    shade(x, 84, 60, 64, 0.5);
    bloom(x, 58, 62, 44, S, 0.32, 0.8, 1.2);
    bloom(x, 128, 44, 22, TH, 0.28);
    glintAt(x, 128, 44, 13, TH);
    const path = quad([122, 48], [104, 6], [70, 30], 22);
    streak(x, path, TH, 0.7, 0.7);
    path.forEach(([px, py], i) => { if (i % 2 === 0 && i > 1) spark(x, px, py, 1.2 + (22 - i) * 0.09, TH, 0.95); });
    cel(x, shape(58, 62, 34, 0.12, (p) => ringBand(p, 1, 0.13, 0, 0.36)), S, { a: 0.5, d: 0.6, lw: 0.4 });
    cel(x, shape(58, 62, 34, 0.12, (p) => { p.push(0, 0, 1, Math.PI / 2); ringBand(p, 1, 0.12, 0, 0.42); p.pop(); }), S, { d: 1.1 });
    flat(x, shape(58, 62, 34, 0.12 + Math.PI / 2, (p) => ticks(p, 1.13, 30, 0.42, 0.06, 5)), GD, 0.8, 0.8, { layer: 'main' });
    glintAt(x, 64, 30, 8, S);
    dust(x, R, 12 + tier * 6, (r) => [40 + r * 40, 30 + R() * 64], S, 0.3, 1, 0.3, 0.85);
  },
  // 星芒倍增（罕见）：一枚星芒一分为二、二分为四，分裂的残影 + 连成扇形的光丝
  multiply(x, R, tier) {
    shade(x, 90, 60, 66, 0.5);
    bloom(x, 60, 62, 40, S, 0.34);
    bloom(x, 118, 60, 50, S, 0.22, 0.8, 1.2);
    const A = [60, 62], B = [[102, 38], [102, 86]], Cc = [[136, 26], [140, 50], [140, 74], [134, 98]];
    B.forEach((b) => streak(x, quad(A, [84, b[1] + (b[1] < 62 ? 4 : -4)], b, 12), S, 0.8, 0.7));
    Cc.forEach((c, i) => streak(x, quad(B[i < 2 ? 0 : 1], [124, c[1]], c, 10), S, 0.6, 0.6));
    for (const k of [6, 3]) glintAt(x, A[0] + k, A[1] - k * 0.6, 20, S, { a: 0.22 });
    cel(x, shape(A[0], A[1], 28, 0, (p) => ringBand(p, 1, 0.05, 6, 1, 0.2)), S, { a: 0.7, d: 0.4, h: 0.3 });
    glintAt(x, A[0], A[1], 21, S);
    B.forEach(([bx, by]) => { glintAt(x, bx - 4, by + (by < 62 ? 3 : -3), 13, S, { a: 0.25 }); glintAt(x, bx, by, 14, S); });
    Cc.forEach(([cx, cy]) => glintAt(x, cx, cy, 9, S));
    for (let i = 0; i < 8 + tier * 6; i++) spark(x, 70 + R() * 76, 22 + R() * 84, 1.2 + R() * 1.4, TH, 0.85);
    dust(x, R, 18, (r) => [50 + r * 100, 20 + R() * 90], S, 0.3, 0.9, 0.25, 0.7);
  },
  // 守誓光环（罕见 · 伏星）：伏星阵翻开成一面竖立的大光环盾，挡住从右边砸来的重击，攻击者身上被印上两枚星芒
  oathHalo(x, R, tier) {
    const cx = 74, cy = 56;
    shade(x, cx + 10, 62, 66, 0.55);
    bloom(x, cx, cy, 52, S, 0.34);
    groundSigil(x, cx, 100, 46, 0.24, S, 0.85);
    streak(x, [[cx - 30, 98], [cx - 33, 70], [cx - 28, 34]], S, 0.8, 0.45);
    flat(x, shape(cx, cy, 34, 0, (p) => p.ellipse(0, 0, 0.92, 1.04, 0, 0, TAU)), S, 0.2, 0.55, { layer: 'main' });
    cel(x, shape(cx, cy, 34, 0, (p) => { p.moveTo(1.06, 0); p.ellipse(0, 0, 1.06, 1.18, 0, 0, TAU); p.closePath(); p.moveTo(0.88, 0); p.ellipse(0, 0, 0.88, 1, 0, TAU, 0, true); p.closePath(); }), S, { d: 1.6 });
    cel(x, shape(cx, cy, 34, 0, (p) => ringBand(p, 0.66, 0.035, 6, 1.12, 0.14)), GD, { d: 0.5, h: 0.4 });
    cel(x, shape(cx, cy, 22, Math.PI / 4, (p) => star4(p, 0.1)), S, { d: 0.6, h: 0.5, core: shape(cx, cy, 8, Math.PI / 4, (p) => star4(p, 0.2)) });
    cel(x, shape(140, 60, 30, Math.PI - 0.15, named('shard2')), V, { tl: 0, t: [0.1, 0.2, 0.34], d: 1.4 });
    bloom(x, 112, 54, 26, TH, 0.3);
    cel(x, shape(110, 54, 20, Math.PI, named('burstDir')), TH, { d: 0.8, h: 0.5, core: shape(110, 54, 9, Math.PI, named('burstDir')) });
    glintAt(x, 128, 36, 8, S); glintAt(x, 140, 76, 8, S);
    for (let i = 0; i < 8 + tier * 4; i++) { const a = Math.PI + (R() - 0.5) * 1.6, r = 12 + R() * 18; spark(x, 110 - Math.cos(a) * r * -1, 54 + Math.sin(a) * r, 1.2 + R() * 1.5, TH, 0.9); }
    dust(x, R, 16, (r) => [cx - 36 + r * 72, 100 - R() * 74], S, 0.3, 1, 0.3, 0.8);
  },
  // 荆棘光环（罕见 · 能力）：身周一圈星光荆棘光环（上下两圈，荆棘向外张开），中间一道站立的光柱
  thornAura(x, R, tier) {
    const cx = 84, cy = 66;
    shade(x, cx, cy, 66, 0.55);
    bloom(x, cx, cy - 6, 30, S, 0.4, 0.85, 2.2);
    streak(x, [[cx, 104], [cx, 60], [cx, 24]], S, 1.4, 0.5);
    const ring = (yy, rx, sy, n, L, a, front) => {
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n * TAU, sn = Math.sin(t);
        if ((sn > 0) !== front) continue;
        const bx = cx + Math.cos(t) * rx, by = yy + sn * rx * sy;
        const ang = Math.atan2(sn * sy - 0.55, Math.cos(t)), len = L * (0.75 + 0.25 * Math.abs(Math.cos(t))) * (front ? 1 : 0.8);
        cel(x, shape(bx, by, 1, 0, (p) => blade(p, ang, 0, len, 2.6, 0.5, 0.5)), S, { d: 0.7, h: 0.45, a: front ? 1 : 0.55 });
        if (front && i % 2 === 0) glintAt(x, bx + Math.cos(ang) * len, by + Math.sin(ang) * len, 5);
      }
      cel(x, shape(cx, yy, rx, 0, (p) => ringBand(p, 1, 0.07, 0, sy)), S, { d: 0.7, a: front ? 1 : 0.5, lw: front ? undefined : 0.4 });
    };
    ring(cy + 14, 44, 0.28, 14, 16, 1, false);
    ring(cy - 20, 30, 0.28, 10, 11, 1, false);
    glintAt(x, cx, cy - 2, 14, S);
    ring(cy + 14, 44, 0.28, 14, 16, 1, true);
    ring(cy - 20, 30, 0.28, 10, 11, 1, true);
    for (let i = 0; i < 6 + tier * 4; i++) spark(x, cx - 50 + R() * 100, 30 + R() * 72, 1.2 + R() * 1.4, S, 0.85);
    dust(x, R, 18, (r) => [cx - 52 + r * 104, 26 + R() * 80], S, 0.3, 0.9, 0.25, 0.75);
  },
  // 流星雨（罕见 · 攻击）：一片星芒化作流星斜着砸下，地面上星芒溅起
  meteorRain(x, R, tier) {
    shade(x, 92, 64, 70, 0.5);
    bloom(x, 100, 104, 66, S, 0.36, 0.8, 0.28);
    const ang = 0.92, ux = Math.cos(ang), uy = Math.sin(ang);
    const MS = [[122, 46, 50, 5.6, 0.6], [72, 54, 44, 5, 0.75], [144, 74, 34, 4.2, 0.85], [100, 80, 64, 7.4, 1], [54, 34, 28, 3.6, 0.6]];
    MS.forEach(([hx, hy, L, w, a], i) => {
      if (i === 3) return;
      const tx = hx - ux * L, ty = hy - uy * L;
      cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, hx, hy, (hx + tx) / 2 + 2, (hy + ty) / 2 - 2, tx, ty, w)), S, { d: 0.7, h: 0.45, a });
      cel(x, shape(hx, hy, w * 2.2, ang, named('tear')), TH, { d: 0.5, h: 0.3, a });
    });
    [[66, 102, 10], [112, 104, 13], [146, 98, 8]].forEach(([gx, gy, s]) => {
      bloom(x, gx, gy - 2, s * 2.2, S, 0.4, 0.85, 0.6);
      cel(x, shape(gx, gy - s * 0.35, s, -Math.PI / 2, named('burstDir')), S, { d: 0.6, h: 0.4, core: shape(gx, gy - s * 0.35, s * 0.45, -Math.PI / 2, named('burstDir')) });
      glintAt(x, gx, gy - s * 1.1, s * 0.55);
    });
    const [hx, hy, L, w] = MS[3], tx = hx - ux * L, ty = hy - uy * L;
    cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, hx, hy, (hx + tx) / 2 + 3, (hy + ty) / 2 - 3, tx, ty, w)), S, { d: 1, h: 0.5, core: shape(0, 0, 1, 0, (p) => taperStroke(p, hx, hy, hx - ux * L * 0.4, hy - uy * L * 0.4, hx - ux * L * 0.7, hy - uy * L * 0.7, w * 0.4)) });
    cel(x, shape(hx, hy, w * 2.4, ang, named('tear')), TH, { d: 0.6, h: 0.4 });
    glintAt(x, hx + 2, hy + 1, 9, TH);
    for (let i = 0; i < 10 + tier * 6; i++) { const gx = 50 + R() * 104; spark(x, gx, 96 - R() * 22, 1 + R() * 1.6, S, 0.9); }
    dust(x, R, 22, (r) => [40 + r * 116, 18 + R() * 70], S, 0.3, 0.8, 0.25, 0.7);
  },
  // 银河剑阵（稀有 · 能力）：八柄星光细剑环成一圈悬在空中、剑尖朝外，脚下星盘刻度环，中心一枚大星芒，背后两条螺旋银河臂
  galaxyArray(x, R, tier) {
    const cx = 84, cy = 64, sy = 0.64;
    shade(x, cx, cy, 74, 0.6);
    bloom(x, cx, cy, 62, M, 0.32, 0.75, 0.8);
    for (let arm = 0; arm < 2; arm++) {
      const pts = [];
      for (let i = 0; i <= 30; i++) { const t = i / 30, a = arm * Math.PI + 0.6 + t * 3.2, r = 8 + t * 62; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5]); }
      streak(x, pts, M, 1.6, 0.6);
      dust(x, R, 30, (r) => { const p = pts[Math.floor(r * 30)]; return [p[0] + (R() - 0.5) * 10, p[1] + (R() - 0.5) * 7]; }, TH, 0.3, 1.1, 0.3, 0.9);
    }
    if (tier >= 2) cel(x, shape(cx, cy, 60, 0, (p) => { for (let i = 0; i < 16; i++) blade(p, i * TAU / 16 + 0.2, 0.3, i % 2 ? 0.62 : 0.92, 0.022, 0.3); }), GD, { a: 0.5, d: 0.3, h: 0.3, lw: 0.3, layer: 'bg' });
    cel(x, shape(cx, cy, 30, 0, (p) => ringBand(p, 1, 0.07, 8, sy, 0.1)), GD, { d: 0.6, h: 0.4 });
    flat(x, shape(cx, cy, 30, 0, (p) => ticks(p, 1.1, 48, sy, 0.08, 4)), GD, 0.8, 0.9, { layer: 'main' });
    const N = 8, sw = (front) => {
      for (let i = 0; i < N; i++) {
        const t = i / N * TAU - Math.PI / 2 + Math.PI / 8, sn = Math.sin(t);
        if ((sn >= 0) !== front) continue;
        const ang = Math.atan2(sn * sy, Math.cos(t)), rr = Math.hypot(Math.cos(t), sn * sy), k = 0.86 + 0.14 * sn;
        const mx = cx + Math.cos(ang) * (16 + 22 * rr) * 1, my = cy + Math.sin(ang) * (16 + 22 * rr);
        cel(x, shape(mx, my, 20 * k, ang, starSword), S, { d: 0.9, h: 0.5, a: front ? 1 : 0.8, core: shape(mx, my, 20 * k, ang, (p) => blade(p, 0, 0.05, 0.86, 0.035, 0.2)) });
      }
    };
    sw(false);
    bloom(x, cx, cy, 26, TH, 0.45);
    glintAt(x, cx, cy, 24, S);
    star4At(x, cx, cy, 10, TH, { rot: Math.PI / 4, w: 0.2 });
    sw(true);
    for (let i = 0; i < 10 + tier * 6; i++) { const a = R() * TAU, r = 44 + R() * 22; spark(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6, 1 + R() * 2, i % 3 ? S : TH, 0.9); }
  },
  // 星海无垠（稀有 · 能力，v1.7 破限）：一圈金色刻度环是"上限"，环里星芒层层叠满，最上面几颗越过环口往上溢出、拖着星辉，溢出的地方迸成小爆点（满溢）
  starSea(x, R, tier) {
    const cx = 84, cy = 70, sy = 0.5;
    shade(x, cx, 62, 74, 0.6);
    bloom(x, cx, cy, 60, M, 0.32, 0.75, 0.7);
    groundSigil(x, cx, cy + 22, 44, 0.24, GD, 0.85);
    cel(x, shape(cx, cy, 40, 0, (p) => ringBand(p, 1, 0.06, 10, sy, 0.08)), GD, { d: 0.6, h: 0.4 });
    flat(x, shape(cx, cy, 40, 0, (p) => ticks(p, 1.1, 40, sy, 0.07, 4)), GD, 0.8, 0.85, { layer: 'main' });
    const rows = [[cy + 6, 4, 9], [cy - 4, 5, 8.5], [cy - 14, 4, 8]];
    rows.forEach(([yy, n, s], k) => { for (let i = 0; i < n; i++) { const xx = cx - (n - 1) * 9 + i * 18 + (k % 2) * 4; glintAt(x, xx, yy, s, i % 2 ? S : TH); } });
    [[cx - 14, 34, -0.3], [cx + 6, 26, 0.1], [cx + 24, 32, 0.4]].forEach(([sx, syy, rot], i) => {
      streak(x, quad([sx, cy - 16], [sx + rot * 10, (cy - 16 + syy) / 2], [sx + rot * 18, syy], 10), S, 0.9, 0.75);
      glintAt(x, sx + rot * 18, syy, 10 - i, TH, { rot });
      if (tier >= 1) cel(x, shape(sx + rot * 18, syy - 2, 9, -Math.PI / 2 + rot, named('burstDir')), M, { d: 0.5, h: 0.4, a: 0.8 });
    });
    for (let i = 0; i < 12 + tier * 6; i++) spark(x, 40 + R() * 92, 18 + R() * 40, 1 + R() * 1.8, i % 3 ? S : TH, 0.9);
    dust(x, R, 18, (r) => [44 + r * 84, 20 + R() * 70], S, 0.3, 0.8, 0.25, 0.7);
  },

};
