/* cards 模块 · 程序卡面生成器的部件词表（技术美术 2026-11-22）。每个部件 = 一个画法，只用 A 风格 cel（illust_kit）、只按行名取色。
 * S = 生成上下文 { el: 角色元素（elements.js）, rw(role) → 行号, R: 确定性随机, tier: RARITY.order }。坐标 = 卡图盒 168×140（卡窗 12..156 × 12..112）。
 * 词表：武器 WEAPON、出手母题 STRIKE_FX、标志物 EMBLEM、发 HAIR、服装 GARMENT、印记 MARK、粒子 PARTICLE、边角 ORNAMENT、目标剪影 target。
 * 硬规则：不画人脸 / 人物，身上元素只画剪影与局部（发束、发饰、裙摆、外套下摆、徽记、星盘、枪）。 */
import { ROW, TAU, Pth, cel, flat, bloom, streak, quad, spark, dust, shape, blade, taperStroke, smoothClosed, named, star4, crescent, ringBand, ticks, RW } from './illust_kit.js';
import { glintAt, star4At } from './illust_lutia.js';
import { flameAt, cylinderAt, shell } from './illust_gunner.js';
import { astrolabe, gem } from './illust_misc.js';

/* ───────── 武器 ───────── */
function swordPaths(cx, cy, s, ang) {
  const bladeP = shape(cx, cy, s, ang, (p) => blade(p, 0, -0.18, 1.0, 0.1, 0.22));
  const coreP = shape(cx, cy, s, ang, (p) => blade(p, 0, 0.02, 0.9, 0.028, 0.15));
  const guardP = shape(cx, cy, s, ang, (p) => { p.moveTo(-0.17, -0.34); p.quadraticCurveTo(-0.08, -0.08, -0.2, 0); p.quadraticCurveTo(-0.08, 0.08, -0.17, 0.34); p.quadraticCurveTo(-0.34, 0, -0.17, -0.34); p.closePath(); });
  const gripP = shape(cx, cy, s, ang, (p) => blade(p, Math.PI, 0.2, 0.5, 0.05, 0.1));
  const pomP = shape(cx - Math.cos(ang) * s * 0.58, cy - Math.sin(ang) * s * 0.58, s * 0.1, ang, (p) => star4(p, 0.3));
  return { bladeP, coreP, guardP, gripP, pomP };
}
/** 武器：画在 (cx, cy)，长度约 s，朝 ang（尖 / 枪口方向）。返回尖端 / 枪口位置。 */
export const WEAPON = {
  sword(x, S, cx, cy, s, ang, a) {
    const P = swordPaths(cx, cy, s, ang), m = S.rw('metal');
    cel(x, P.gripP, S.rw('cloth'), { d: 0.5, h: 0.4, a, t: [0.2, 0.34, 0.5] });
    cel(x, P.bladeP, S.rw('main'), { d: Math.min(1.4, s * 0.03), h: 0.6, a, core: P.coreP });
    cel(x, P.guardP, m, { d: 0.6, h: 0.5, a });
    cel(x, P.pomP, m, { d: 0.3, h: 0.3, a, lw: 0.4 });
    return [cx + Math.cos(ang) * s, cy + Math.sin(ang) * s];
  },
  revolver(x, S, cx, cy, s, ang, a) {
    // 魔导转轮手铳（侧面剪影，枪口朝 +x）：短粗枪管 + 下导轨 + 机匣 + 带槽转轮 + 击锤 + 扳机护圈 + 绯红握把，枪管侧面一扇粉色晶窗
    const m = S.rw('metal'), cl = S.rw('cloth'), ac = S.rw('accent');
    const rr = (x0, y0, x1, y1, r) => (p) => { p.moveTo(x0 + r, y0); p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r); p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1); p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r); p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0); p.closePath(); };
    const P = (u, v) => [cx + (u * Math.cos(ang) - v * Math.sin(ang)) * s, cy + (u * Math.sin(ang) + v * Math.cos(ang)) * s];
    cel(x, shape(cx, cy, s, ang, (p) => { p.moveTo(-0.3, 0.06); p.bezierCurveTo(-0.22, 0.3, -0.3, 0.52, -0.42, 0.66); p.quadraticCurveTo(-0.58, 0.7, -0.62, 0.56); p.bezierCurveTo(-0.54, 0.4, -0.52, 0.22, -0.56, 0.06); p.closePath(); }), cl, { d: 0.8, h: 0.5, a, t: [0.22, 0.4, 0.6] });
    cel(x, shape(cx, cy, s, ang, (p) => { p.moveTo(-0.26, 0.1); p.quadraticCurveTo(-0.2, 0.3, -0.04, 0.26); p.quadraticCurveTo(-0.08, 0.2, -0.12, 0.1); p.closePath(); }), m, { d: 0.3, h: 0.2, lw: 0.35, a, t: [0.14, 0.26, 0.42] });
    cel(x, shape(cx, cy, s, ang, rr(-0.48, -0.2, 0.08, 0.12, 0.08)), m, { d: 1, h: 0.6, a, t: [0.2, 0.38, 0.62] });
    cel(x, shape(cx, cy, s, ang, rr(0.02, -0.15, 0.8, 0.0, 0.05)), m, { d: 0.8, h: 0.5, a, t: [0.28, 0.48, 0.74] });
    cel(x, shape(cx, cy, s, ang, rr(0.06, 0.0, 0.6, 0.09, 0.035)), m, { d: 0.4, h: 0.3, lw: 0.4, a, t: [0.14, 0.26, 0.44] });
    cel(x, shape(cx, cy, s, ang, (p) => blade(p, -Math.PI / 2, 0.14, 0.24, 0.035, 0.2)), m, { d: 0.2, h: 0.2, lw: 0.3, a });
    const cyl = P(-0.18, -0.04);
    cel(x, shape(cyl[0], cyl[1], s * 0.17, ang, (p) => p.arc(0, 0, 1, 0, TAU)), m, { d: 0.6, h: 0.5, a, t: [0.32, 0.54, 0.8] });
    for (const dv of [-0.08, 0, 0.08]) { const q = P(-0.18, -0.04 + dv); cel(x, shape(q[0], q[1], s * 0.045, ang, (p) => p.ellipse(0, 0, 2.4, 0.7, 0, 0, TAU)), m, { d: 0.1, h: 0.1, lw: 0.2, a, t: [0.08, 0.14, 0.24] }); }
    cel(x, shape(cx, cy, s, ang, (p) => blade(p, Math.PI * 0.86, 0.44, 0.7, 0.06, 0.25)), m, { d: 0.3, h: 0.2, lw: 0.35, a });
    const w = P(0.42, -0.075);
    bloom(x, w[0], w[1], s * 0.24, ac, 0.5);
    cel(x, shape(w[0], w[1], s * 0.12, ang, (p) => p.ellipse(0, 0, 1, 0.42, 0, 0, TAU)), ac, { d: 0.3, h: 0.3, lw: 0.35, a, t: [0.5, 0.75, 0.95] });
    return P(0.82, -0.075);
  },
  dial(x, S, cx, cy, s, ang) { astrolabe(x, cx, cy, s * 0.5, ang); return [cx + Math.cos(ang) * s * 0.55, cy + Math.sin(ang) * s * 0.55]; },
  none(x, S, cx, cy, s, ang) { return [cx, cy]; },
};

/* ───────── 出手母题（从 from 打向 to）───────── */
export const STRIKE_FX = {
  slash(x, S, from, to, k) {
    const f0 = S.base || from, mx = (f0[0] + to[0]) / 2, my = (f0[1] + to[1]) / 2, ang = Math.atan2(to[1] - f0[1], to[0] - f0[0]), L = Math.max(46, Math.hypot(to[0] - f0[0], to[1] - f0[1]));
    bloom(x, mx, my, L * 0.6, S.rw('glow'), 0.3 * k);
    cel(x, shape(mx, my, L * 0.62, ang - Math.PI / 2 - 0.25, named('slashFan')), S.rw('main'), { d: 1, h: 0.5, a: Math.min(1, 0.55 + 0.45 * k), core: shape(mx + 2, my - 2, L * 0.5, ang - Math.PI / 2 - 0.25, named('crescent')) });
    glintAt(x, to[0], to[1], 7 + 4 * k, S.rw('main'));
  },
  shot(x, S, from, to, k) {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]), f = S.rw('main');
    bloom(x, from[0], from[1], 16, f, 0.45 * k);
    cel(x, shape(from[0] + Math.cos(ang) * 5, from[1] + Math.sin(ang) * 5, 11 * (0.8 + 0.3 * k), ang, named('muzzle')), f, { d: 0.5, h: 0.4, core: shape(from[0] + Math.cos(ang) * 3, from[1] + Math.sin(ang) * 3, 5, ang, named('muzzle')) });
    const hx = from[0] + (to[0] - from[0]) * 0.86, hy = from[1] + (to[1] - from[1]) * 0.86;
    shell(x, hx, hy, ang, 5.5 + 1.5 * k, Math.hypot(hx - from[0], hy - from[1]) * 0.55, 0.95);
  },
  beam(x, S, from, to, k) {
    streak(x, [from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - 4], to], S.rw('accent'), 1.1 + 0.5 * k, 0.9);
    cel(x, shape(to[0], to[1], 12 + 4 * k, 0.3, named('scope')), S.rw('metal'), { d: 0.5, h: 0.4 });
    glintAt(x, to[0], to[1], 7, S.rw('accent'));
  },
  burst(x, S, from, to, k) {
    bloom(x, to[0], to[1], 26, S.rw('glow'), 0.4);
    cel(x, shape(to[0], to[1], 16 + 6 * k, 0.2, named('burst8')), S.rw('main'), { d: 0.7, h: 0.5, core: shape(to[0], to[1], 8, 0.2, named('burst8')) });
  },
};

/* ───────── 标志物 ───────── */
export const EMBLEM = {
  astrolabe(x, S, cx, cy, r) {
    flat(x, shape(cx, cy, r * 0.94, 0, (p) => p.arc(0, 0, 1, 0, TAU)), S.rw('main'), 0.2, 0.55, { layer: 'main' });
    cel(x, shape(cx, cy, r, 0, (p) => ringBand(p, 1, 0.11, 0)), S.rw('main'), { d: Math.min(1.6, r * 0.05) });
    cel(x, shape(cx, cy, r, 0, (p) => ringBand(p, 0.7, 0.04, 6, 1, 0.13)), S.rw('metal'), { d: 0.5, h: 0.4 });
    flat(x, shape(cx, cy, r, 0, (p) => ticks(p, 0.76, 36, 1, 0.07, 4)), S.rw('metal'), 0.8, 0.85, { layer: 'main' });
    glintAt(x, cx, cy, r * 0.42, S.rw('main'));
  },
  cylinder(x, S, cx, cy, r) {
    bloom(x, cx, cy, r * 1.3, S.rw('glow'), 0.3);
    cel(x, shape(cx, cy, r * 1.25, 0, (p) => ringBand(p, 1, 0.05, 6, 1, 0.12)), S.rw('metal'), { d: 0.4, h: 0.3 });
    cylinderAt(x, cx, cy, r, 6, 0.2);
  },
  brass(x, S, cx, cy, r) { astrolabe(x, cx, cy, r, 0.4); },
  star(x, S, cx, cy, r) {
    cel(x, shape(cx, cy, r * 1.2, 0, (p) => ringBand(p, 1, 0.05, 4, 1, 0.2)), S.rw('metal'), { d: 0.4, h: 0.3 });
    star4At(x, cx, cy, r * 0.9, S.rw('main'));
  },
};

/* ───────── 身上元素：发 ───────── */
/** 一束发：从 (x0, y0) 经控制点到 (x1, y1) 的锥形带（根粗梢尖），亮芯一条细线。 */
function strand(x, S, x0, y0, cx, cy, x1, y1, w, a, curl) {
  // 一缕发：两段二次曲线接成 S 形（根粗梢尖，梢部按 curl 往外勾一点），亮芯一条细线
  const hr = S.rw('hair'), k = curl || 0;
  const mx = (cx + x1) / 2 + k * 0.4, my = (cy + y1) / 2;
  cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, x0, y0, cx, cy, mx, my, w, w * 0.55)), hr, { layer: 'bg', d: Math.min(1.4, w * 0.3), h: 0.6, a, core: shape(0, 0, 1, 0, (p) => taperStroke(p, x0 + 0.8, y0, cx + 0.6, cy - 1, mx, my, w * 0.16, 0.12)) });
  cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, mx, my, (mx + x1) / 2 - k, (my + y1) / 2 + 4, x1 + k, y1, w * 0.55, 0.2)), hr, { layer: 'bg', d: Math.min(1, w * 0.2), h: 0.5, a });
}
export const HAIR = {
  /** 露缇亚：几束长发从左上斜扫过画面（背后），根部一枚星形发饰。side = 1 从左上 / -1 从右上。 */
  long(x, S, o) {
    // 露缇亚：几缕银白长发从左上方垂落、S 形飘向左下（在招式背后），发根一枚星形发饰
    const R = S.R, a = o.a == null ? 0.85 : o.a, n = 3 + Math.min(1, S.tier);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1 || 1), x0 = 48 + t * 14, y0 = 28 + t * 3;
      strand(x, S, x0, y0, x0 - 22 + (R() - 0.5) * 6, y0 + 36, 24 + t * 20, 106, 8 - t * 1.8, a, -10);
    }
    star4At(x, 52, 30, 8, S.rw('metal'), { w: 0.24, layer: 'bg' });
    glintAt(x, 54, 29, 4.5, S.rw('main'), { layer: 'bg' });
  },
  twin(x, S, o) {
    // 菲尔：两条粉红双马尾从上方两侧垂下、发梢微卷，发根各一朵火焰发饰
    const a = o.a == null ? 0.84 : o.a;
    for (const sd of [-1, 1]) {
      const bx = 84 + sd * 34, y0 = 15;
      strand(x, S, bx, y0, bx + sd * 22, y0 + 44, bx + sd * 10, y0 + 90, 9, a, sd * 10);
      strand(x, S, bx + sd * 4, y0 + 3, bx + sd * 30, y0 + 34, bx + sd * 26, y0 + 72, 4.6, a * 0.9, sd * 8);
      flameAt(x, bx, y0 - 1, 8, { k: 'flame0', rot: sd * 0.3, layer: 'bg' });
    }
  },
  short(x, S, o) {
    const a = o.a == null ? 0.8 : o.a;
    for (let i = 0; i < 3; i++) strand(x, S, 46 + i * 14, 14, 50 + i * 18, 34, 58 + i * 16 - 6, 44 + i * 4, 6 - i, a);
    flat(x, shape(0, 0, 1, 0, (p) => taperStroke(p, 120, 22, 121, 32, 120, 42, 0.5, 0.5)), S.rw('metal'), 0.8, 0.9, { layer: 'main' });
    star4At(x, 120, 46, 6, S.rw('metal'), { layer: 'bg' });
  },
  none() {},
};

/* ───────── 身上元素：服装 ───────── */
export const GARMENT = {
  /** 露缇亚：画面下沿两层蓝白裙摆（上沿起伏、下沿一串圆弧扇边），一道淡金滚边。 */
  skirt(x, S, o) {
    const cl = S.rw('cloth'), y = o.y == null ? 96 : o.y, a = o.a == null ? 0.95 : o.a;
    const band = (y0, h, amp, sc, t) => {
      const p = new Pth(); const top = [];
      for (let i = 0; i <= 12; i++) { const u = i / 12; top.push([10 + u * 148, y0 - amp * Math.sin(u * Math.PI * 1.4 + 0.4)]); }
      p.moveTo(top[0][0], top[0][1]);
      for (let i = 1; i < top.length; i++) { const q = top[i - 1], c = top[i]; p.quadraticCurveTo(q[0], q[1], (q[0] + c[0]) / 2, (q[1] + c[1]) / 2); }
      p.lineTo(158, y0 + h);
      for (let i = sc; i > 0; i--) { const xa = 10 + (i / sc) * 148, xb = 10 + ((i - 1) / sc) * 148; p.quadraticCurveTo((xa + xb) / 2, y0 + h + 7, xb, y0 + h); }
      p.closePath();
      cel(x, p, cl, { layer: 'bg', d: 1.6, h: 0.8, a, t });
      return top;
    };
    band(y - 8, 12, 4, 7, [0.3, 0.5, 0.66]);
    const top = band(y, 10, 3, 9, [0.56, 0.74, 0.9]);
    streak(x, top.map(([px, py]) => [px, py + 1]), S.rw('metal'), 0.6, 0.6);
  },
  /** 菲尔：右侧一片绯红外套下摆（金色滚边），下摆上一枚玫瑰徽记。 */
  coat(x, S, o) {
    // 菲尔：右下一角绯红外套下摆（弧形下缘 + 金色滚边），下摆上一枚玫瑰徽记
    const cl = S.rw('cloth'), a = o.a == null ? 0.95 : o.a;
    const p = new Pth();
    p.moveTo(104, 116); p.bezierCurveTo(112, 92, 132, 70, 158, 58); p.lineTo(158, 116); p.closePath();
    cel(x, p, cl, { layer: 'bg', d: 2, h: 0.9, a, t: [0.3, 0.48, 0.66] });
    const q = new Pth();
    q.moveTo(118, 116); q.bezierCurveTo(124, 100, 140, 86, 158, 78); q.lineTo(158, 116); q.closePath();
    cel(x, q, cl, { layer: 'bg', d: 1.4, h: 0.7, a, t: [0.2, 0.34, 0.5] });
    streak(x, [[104, 115], [112, 96], [130, 76], [157, 59]], S.rw('metal'), 0.9, 0.9, 'bg');
    cel(x, shape(130, 88, 7.5, 0, (r) => r.arc(0, 0, 1, 0, TAU)), S.rw('metal'), { layer: 'bg', d: 0.5, h: 0.4, a });
    cel(x, shape(130, 88, 6, 0.3, named('rose')), S.rw('accent'), { layer: 'bg', d: 0.4, h: 0.3, lw: 0.4, a });
  },
  cape(x, S, o) {
    const cl = S.rw('cloth'), a = o.a == null ? 0.95 : o.a;
    const p = new Pth();
    p.moveTo(158, 14); p.bezierCurveTo(120, 30, 108, 70, 120, 116); p.lineTo(158, 116); p.closePath();
    cel(x, p, cl, { layer: 'bg', d: 2, h: 0.9, a, t: [0.2, 0.34, 0.5] });
    for (let i = 0; i < 5; i++) star4At(x, 132 + (i % 2) * 12, 34 + i * 16, 2.6, S.rw('hair'), { layer: 'fg' });
  },
  none() {},
};

/* ───────── 印记 / 粒子 ───────── */
export const MARK = {
  glint(x, S, cx, cy, s) { glintAt(x, cx, cy, s, S.rw('main')); },
  ember(x, S, cx, cy, s) { flameAt(x, cx, cy - s * 0.3, s * 0.9, { k: 'flame0' }); },
  star(x, S, cx, cy, s) { star4At(x, cx, cy, s * 0.8, S.rw('main')); },
};
export const PARTICLE = {
  glint(x, S, n, box) { const R = S.R; for (let i = 0; i < n; i++) spark(x, box[0] + R() * box[2], box[1] + R() * box[3], 1 + R() * 1.6, S.rw('main'), 0.9); dust(x, R, n, () => [box[0] + R() * box[2], box[1] + R() * box[3]], S.rw('glow'), 0.3, 0.9, 0.25, 0.75); },
  ember(x, S, n, box) { const R = S.R; for (let i = 0; i < n; i++) spark(x, box[0] + R() * box[2], box[1] + R() * box[3], 1.2 + R() * 1.6, ROW.ember, 0.9, 'ember'); },
  brass(x, S, n, box) { const R = S.R; dust(x, R, n * 2, () => [box[0] + R() * box[2], box[1] + R() * box[3]], S.rw('metal'), 0.3, 1.1, 0.3, 0.85); },
  dust(x, S, n, box) { const R = S.R; dust(x, R, n * 2, () => [box[0] + R() * box[2], box[1] + R() * box[3]], S.rw('main'), 0.3, 1, 0.3, 0.8); },
};

/* ───────── 目标剪影（打击 / 印记 / 引爆的对象；抽象晶簇，不画敌人的脸）───────── */
export function target(x, S, cx, cy, s, o) {
  // 抽象的敌方晶簇：一团暗色基座 + 三根朝上的暗紫晶棱（第一幕晶背甲兽的母题），只是剪影，不画敌人的脸
  const R = S.R, v = ROW.vuln, a = o && o.a;
  bloom(x, cx, cy, s * 1.4, v, 0.22);
  const base = [];
  for (let i = 0; i < 7; i++) { const t = i / 7 * TAU, r = 0.8 + R() * 0.2; base.push([Math.cos(t) * r, 0.25 + Math.sin(t) * r * 0.5]); }
  cel(x, shape(cx, cy, s, 0, (p) => smoothClosed(p, base)), v, { t: [0.08, 0.16, 0.28], d: Math.min(1.6, s * 0.08), h: 0.5, a });
  [[-1.95, 1.0, 0.24], [-1.5, 1.35, 0.3], [-1.08, 0.9, 0.22]].forEach(([ang, len, w]) => cel(x, shape(cx, cy + s * 0.1, s, 0, (p) => blade(p, ang + (R() - 0.5) * 0.12, 0, len, w, 0.3)), v, { t: [0.12, 0.24, 0.42], d: Math.min(1.4, s * 0.07), h: 0.6, a }));
}

/* ───────── 边角装饰（每个角色一套，所有程序卡面都画，按品级加细节；避开禁区：只用右下角与右沿）───────── */
export const ORNAMENT = {
  crescent(x, S, tier) {
    cel(x, shape(148, 99, 10, 2.5, (p) => crescent(p, 0.1)), S.rw('main'), { d: 0.4, h: 0.3, lw: 0.35, layer: 'fg' });
    star4At(x, 136, 106, 2.8, S.rw('main'), { layer: 'fg' });
    if (tier >= 1) star4At(x, 152, 82, 2.4, S.rw('metal'), { layer: 'fg' });
    if (tier >= 2) streak(x, [[118, 109], [136, 108], [154, 100]], S.rw('metal'), 0.5, 0.8, 'fg');
  },
  gear(x, S, tier) {
    cel(x, shape(158, 116, 20, 0, (p) => { ringBand(p, 1, 0.07, 0); for (let i = 0; i < 12; i++) blade(p, Math.PI + i / 12 * TAU * 0.5, 1.02, 1.22, 0.07, 0.2); }), S.rw('metal'), { d: 0.4, h: 0.3, lw: 0.35, layer: 'fg' });
    flameAt(x, 140, 104, 5.5, { k: 'flame0', layer: 'fg' });
    if (tier >= 1) spark(x, 150, 88, 2, ROW.ember, 0.9, 'ember');
    if (tier >= 2) streak(x, [[116, 110], [134, 108], [150, 98]], S.rw('metal'), 0.5, 0.8, 'fg');
  },
  ticks(x, S, tier) {
    cel(x, shape(158, 116, 22, 0, (p) => ringBand(p, 1, 0.05, 2, 1, 0.3)), S.rw('metal'), { d: 0.3, h: 0.3, lw: 0.3, layer: 'fg' });
    flat(x, shape(158, 116, 22, 0, (p) => ticks(p, 1.06, 24, 1, 0.1, 3)), S.rw('metal'), 0.8, 0.8, { layer: 'fg' });
    star4At(x, 138, 104, 3, S.rw('accent'), { layer: 'fg' });
    if (tier >= 1) star4At(x, 152, 84, 2.2, S.rw('hair'), { layer: 'fg' });
    if (tier >= 2) streak(x, [[118, 110], [138, 108], [154, 98]], S.rw('metal'), 0.5, 0.8, 'fg');
  },
  thread(x, S, tier) {
    for (let i = 0; i <= tier + 1; i++) spark(x, 152 - i * 8, 104 - i * 4, 1.6, S.rw('main'), 0.85);
  },
};
export { gem, RW };
