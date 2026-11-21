/* cards 模块 · 程序卡图插画：菲儿（火焰、转轮、弹道）。技术美术 · 卡面程序插画 v1，2026-11-21。
 * 火焰只用 fx2 的 fire 行（令牌 --fx-fire-1..4，方案 B 橙黄 + 粉红边缘，和战斗特效同源）；金属用 gold 行（黄铜 / 玫瑰铜的中性泥金）；格挡用 block 行。
 * 画法签名与构图禁区同 illust_lutia.js。 */
import { ROW, TAU, Pth, cel, flat, bloom, shade, streak, quad, spark, dust, shape, groundSigil, blade, taperStroke, smoothClosed, named, ringBand, ticks, crescent } from './illust_kit.js';
import { glintAt } from './illust_lutia.js';

const F = ROW.fire, EM = ROW.ember, GD = ROW.gold, B = ROW.block, S = ROW.star, TH = ROW.thread, SMW = ROW.smokeWarm;

/** 一团火舌（尖朝上，rot 可歪），芯 = 根部一团更小的火（只在热的根部发白）。 */
export function flameAt(x, cx, cy, s, o) {
  o = o || {};
  const k = o.k || 'flame1', rot = o.rot || 0;
  cel(x, shape(cx, cy, s, rot, named(k)), F, { d: Math.min(2, s * 0.08), h: 0.6, a: o.a, core: shape(cx + Math.sin(rot) * -s * 0.18, cy + s * 0.22, s * 0.42, rot, named('flame0')), layer: o.layer });
}
/** 转轮弹巢（正面）：黄铜圆盘 + 六个弹膛（hot 个亮着焰弹）+ 中轴。 */
export function cylinderAt(x, cx, cy, r, hot, rot) {
  rot = rot || 0;
  cel(x, shape(cx, cy, r, 0, (p) => { p.arc(0, 0, 1, 0, TAU); }), GD, { t: [0.18, 0.34, 0.6], d: Math.min(2, r * 0.12) });
  for (let i = 0; i < 6; i++) {
    const a = rot - Math.PI / 2 + i * TAU / 6, px = cx + Math.cos(a) * r * 0.58, py = cy + Math.sin(a) * r * 0.58, lit = i < hot;
    if (lit) bloom(x, px, py, r * 0.5, F, 0.5);
    cel(x, shape(px, py, r * 0.25, 0, (p) => p.arc(0, 0, 1, 0, TAU)), lit ? F : GD, { t: lit ? [0.55, 0.8, 0.95] : [0.08, 0.16, 0.3], d: 0.4, h: 0.3, lw: 0.4 });
  }
  cel(x, shape(cx, cy, r * 0.17, 0, (p) => p.arc(0, 0, 1, 0, TAU)), GD, { d: 0.3, h: 0.3, lw: 0.3 });
}
/** 焰弹（朝 ang），后面拖一截锥形火尾。 */
function shell(x, hx, hy, ang, s, tail, a) {
  const tx = hx - Math.cos(ang) * tail, ty = hy - Math.sin(ang) * tail;
  if (tail > 0) cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, hx - Math.cos(ang) * s * 0.3, hy - Math.sin(ang) * s * 0.3, (hx + tx) / 2, (hy + ty) / 2, tx, ty, s * 0.32)), F, { d: 0.5, h: 0.4, a: a == null ? 0.9 : a, lw: 0.4 });
  cel(x, shape(hx, hy, s, ang, named('bullet')), F, { t: [0.6, 0.8, 0.95], d: 0.4, h: 0.3, a, core: shape(hx + Math.cos(ang) * s * 0.2, hy + Math.sin(ang) * s * 0.2, s * 0.45, ang, named('bullet')) });
}
/** 摇曳的环带（热浪）：r、宽 w、压扁 sy、波数 n、幅度 amp。 */
function waveRing(p, r, w, sy, n, amp, ph) {
  const N = 72, O = [], I = [];
  for (let i = 0; i < N; i++) { const a = i / N * TAU, rr = r * (1 + amp * Math.sin(a * n + ph)); O.push([Math.cos(a) * (rr + w), Math.sin(a) * (rr + w) * sy]); I.push([Math.cos(a) * (rr - w), Math.sin(a) * (rr - w) * sy]); }
  smoothClosed(p, O); smoothClosed(p, I.reverse());
}

export const GUNNER = {
  // 热浪（技能 · 普通）：双枪朝地面开火的落点炸出一团火，一圈圈扭曲的热浪向外推开，最左边那圈热浪立起成一道格挡蓝的护壁
  heatWave(x, R, tier) {
    const cx = 92, cy = 92;
    shade(x, cx, 66, 70, 0.5);
    bloom(x, cx, cy - 4, 56, F, 0.38, 0.75, 0.5);
    [[62, 0.22, 0.45], [44, 0.32, 0.65], [27, 0.45, 0.9]].forEach(([r, sy, a], i) => cel(x, shape(cx, cy - 4, r, 0, (p) => waveRing(p, 1, 0.05 + i * 0.01, sy / 0.32 * 0.32, 7 + i * 2, 0.06, i * 1.3)), F, { d: 0.8, h: 0.5, a }));
    for (let k = 0; k < 5; k++) { const bx = cx - 40 + k * 20; streak(x, [[bx, 82], [bx + 4, 66], [bx - 3, 50], [bx + 3, 34]], F, 0.7, 0.4); }
    cel(x, shape(36, 64, 34, Math.PI, (p) => crescent(p, 0.14)), B, { d: 1, h: 0.6, a: 0.9 });
    flameAt(x, cx - 8, cy - 14, 18, { k: 'flame0', rot: -0.15 });
    flameAt(x, cx + 8, cy - 12, 22, { rot: 0.1 });
    for (let i = 0; i < 8 + tier * 4; i++) spark(x, cx - 50 + R() * 100, 40 + R() * 56, 1.4 + R() * 1.4, EM, 0.9, 'ember');
  },
  // 焰幕（伏星 · 普通）：地面伏星阵的前沿翻起一道火幕，前后两排火舌长短不一，余烬往上飘
  flameCurtain(x, R, tier) {
    const cx = 86, gy = 98;
    shade(x, cx, 70, 70, 0.5);
    bloom(x, cx, gy - 18, 60, F, 0.36, 0.75, 0.6);
    groundSigil(x, cx, gy, 52, 0.22, GD, 0.85);
    const row = (n, y0, h0, a, back) => {
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), fx = cx - 54 + t * 108, h = h0 * (0.55 + 0.45 * Math.sin(Math.PI * t)) * (0.85 + R() * 0.3);
        flameAt(x, fx, y0 - h * 0.45, h, { k: i % 2 ? 'flame0' : 'flame1', rot: (t - 0.5) * 0.3, a, layer: back ? 'bg' : 'main' });
      }
    };
    row(6, gy - 8, 34, 0.55, true);
    row(7, gy - 2, 44, 1, false);
    for (let i = 0; i < 10 + tier * 5; i++) spark(x, cx - 54 + R() * 108, 30 + R() * 40, 1.2 + R() * 1.6, EM, 0.9, 'ember');
    dust(x, R, 14, (r) => [cx - 56 + r * 112, 24 + R() * 50], F, 0.3, 0.9, 0.3, 0.8);
  },
  // 火线换弹（伏星 · 普通）：伏星阵亮起，阵中射出一发焰弹打向右边扑来的敌人，另两发焰弹沿弧线跳回上方的转轮
  fireLine(x, R, tier) {
    shade(x, 86, 62, 70, 0.5);
    bloom(x, 70, 96, 46, F, 0.32, 0.75, 0.45);
    groundSigil(x, 70, 98, 40, 0.24, GD, 0.85);
    bloom(x, 62, 44, 26, F, 0.3);
    cylinderAt(x, 62, 44, 17, 4, 0.3);
    [[78, 90, 54, 58], [64, 92, 72, 60]].forEach(([sx, sy, ex, ey], i) => {
      const pts = quad([sx, sy], [sx + 22 - i * 14, sy - 30], [ex, ey], 14);
      streak(x, pts, F, 0.8, 0.7);
      const q = pts[pts.length - 3], a = Math.atan2(ey - q[1], ex - q[0]);
      shell(x, pts[pts.length - 4][0], pts[pts.length - 4][1], a, 4.2, 0, 0.95);
    });
    cel(x, shape(140, 58, 24, Math.PI + 0.2, named('shard0')), ROW.vuln, { tl: 0, t: [0.1, 0.2, 0.34], d: 1.2 });
    const ang = Math.atan2(58 - 86, 128 - 80);
    shell(x, 120, 63, ang, 7, 40);
    cel(x, shape(130, 58, 14, Math.PI + ang, named('burstDir')), F, { d: 0.7, h: 0.4, core: shape(130, 58, 6, Math.PI + ang, named('burstDir')) });
    for (let i = 0; i < 8 + tier * 4; i++) spark(x, 60 + R() * 84, 40 + R() * 56, 1.2 + R() * 1.4, EM, 0.9, 'ember');
  },
  // 燎原（技能 · 罕见）：一枪打在燃烧的敌人身上，火像野火一样沿地面窜向旁边的敌人，连成一片
  wildfire(x, R, tier) {
    shade(x, 92, 66, 72, 0.5);
    bloom(x, 96, 92, 72, F, 0.36, 0.75, 0.42);
    for (let k = 0; k < 3; k++) {
      const y0 = 96 - k * 3, pts = [];
      for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push([54 + t * 98, y0 - Math.sin(t * Math.PI * 3 + k) * 2]); }
      cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, 150, y0, 108, y0 - 4, 54, y0 - 1, 3.6 - k, 0.6)), F, { d: 0.6, h: 0.4, a: 0.9 - k * 0.2, lw: 0.5 });
    }
    [[146, 92, 14], [124, 88, 22], [56, 92, 13]].forEach(([fx, fy, s], i) => flameAt(x, fx, fy - s * 0.4, s, { k: i ? 'flame0' : 'flame1', rot: 0.1 * (i - 1) }));
    flameAt(x, 84, 70, 34, { rot: 0.05 });
    [[92, 46, 124, 70], [80, 50, 56, 78], [100, 54, 146, 80]].forEach(([a, b, c, d]) => streak(x, quad([a, b], [(a + c) / 2, Math.min(b, d) - 16], [c, d], 14), F, 0.6, 0.7));
    cel(x, shape(100, 40, 12, 2.2, named('burstDir')), F, { d: 0.5, h: 0.4, core: shape(100, 40, 5, 2.2, named('burstDir')) });
    for (let i = 0; i < 12 + tier * 5; i++) spark(x, 48 + R() * 104, 30 + R() * 64, 1.2 + R() * 1.8, EM, 0.9, 'ember');
    dust(x, R, 20, (r) => [48 + r * 106, 28 + R() * 66], F, 0.3, 0.9, 0.3, 0.8);
  },
  // 星火相引（技能 · 罕见）：左边一道格挡护壁，枪口焰从护壁后点向三个身上有星芒的敌人，星芒处同时冒起火
  starSpark(x, R, tier) {
    shade(x, 90, 62, 70, 0.5);
    bloom(x, 46, 62, 40, B, 0.26, 0.8, 1.3);
    cel(x, shape(44, 62, 36, Math.PI, (p) => crescent(p, 0.16)), B, { d: 1, h: 0.6 });
    flat(x, shape(44, 62, 36, Math.PI, (p) => ticks(p, 0.8, 18, 1, 0.05, 3)), B, 0.85, 0.5, { layer: 'main' });
    cel(x, shape(58, 62, 12, 0, named('muzzle')), F, { d: 0.5, h: 0.4, core: shape(55, 62, 5, 0, named('muzzle')) });
    const T = [[108, 36, 1], [136, 62, 0.85], [110, 88, 0.95]];
    T.forEach(([tx, ty]) => streak(x, quad([64, 62], [86, (ty + 62) / 2 - 6], [tx - 6, ty], 14), TH, 0.6, 0.7));
    T.forEach(([tx, ty, k]) => {
      bloom(x, tx, ty, 18 * k, F, 0.4);
      flameAt(x, tx + 2, ty - 8 * k, 18 * k, { k: 'flame0', rot: 0.1 });
      glintAt(x, tx, ty, 10 * k, TH);
    });
    for (let i = 0; i < 10 + tier * 5; i++) { const t = T[i % 3]; spark(x, t[0] - 8 + R() * 16, t[1] - 22 + R() * 18, 1.1 + R() * 1.4, EM, 0.9, 'ember'); }
    dust(x, R, 14, (r) => [70 + r * 80, 22 + R() * 80], F, 0.3, 0.9, 0.3, 0.75);
  },
  // 星引焰弹（稀有 · 能力）：一圈环绕的焰弹，弹头嵌着小星芒；中心转轮弹巢 + 刻度环；背后放射金线
  starShells(x, R, tier) {
    const cx = 84, cy = 62, rx = 56, sy = 0.4, tilt = -0.12;
    shade(x, cx, cy, 72, 0.6);
    bloom(x, cx, cy, 58, F, 0.34, 0.75, 0.8);
    if (tier >= 2) cel(x, shape(cx, cy, 56, 0, (p) => { for (let i = 0; i < 16; i++) blade(p, i * TAU / 16 + 0.1, 0.36, i % 2 ? 0.7 : 1, 0.025, 0.3); }), GD, { a: 0.5, d: 0.3, h: 0.3, lw: 0.3 });
    const orbit = (a) => { const ex = Math.cos(a) * rx, ey = Math.sin(a) * rx * sy; return [cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), cy + ex * Math.sin(tilt) + ey * Math.cos(tilt)]; };
    const N = 6, put = (front) => {
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + 0.35, sn = Math.sin(a);
        if ((sn > 0) !== front) continue;
        const pts = []; for (let k = 0; k <= 10; k++) pts.push(orbit(a - 0.75 + k * 0.075));
        streak(x, pts, F, front ? 1 : 0.7, front ? 0.8 : 0.45);
        const [hx, hy] = orbit(a), [nx, ny] = orbit(a + 0.05), ang = Math.atan2(ny - hy, nx - hx), k = 0.8 + 0.25 * sn;
        shell(x, hx, hy, ang, 7.5 * k, 0, front ? 1 : 0.6);
        glintAt(x, hx + Math.cos(ang) * 5 * k, hy + Math.sin(ang) * 5 * k, 6.5 * k, S, { a: front ? 1 : 0.6 });
      }
    };
    put(false);
    cel(x, shape(cx, cy, 30, 0, (p) => ringBand(p, 1, 0.05, 6, 1, 0.12)), GD, { d: 0.5, h: 0.4 });
    flat(x, shape(cx, cy, 30, 0, (p) => ticks(p, 1.06, 36, 1, 0.07, 3)), GD, 0.8, 0.85, { layer: 'main' });
    cylinderAt(x, cx, cy, 20, 6, 0.2);
    put(true);
    for (let i = 0; i < 10 + tier * 6; i++) { const a = R() * TAU; const [px, py] = orbit(a); spark(x, px + (R() - 0.5) * 10, py + (R() - 0.5) * 8, 1.1 + R() * 1.4, i % 3 ? EM : TH, 0.9, i % 3 ? 'ember' : undefined); }
  },
};
