/* fx2 · 程序贴图（特效 v2 · A 风格化二次元；特效设计研究_v1 §8.1）。启动时生成，不用生图：
 *   ① 噪声图 256² RGBA（可平铺）：R 值噪声 fbm / G Worley 细胞（亮 = 胞心）/ B 横向条纹 fbm / A 高频 fbm
 *   ② 形状图集 1024²：大格 256 px（主形：剑弧、冲击星、星芒、满月、爆团、火舌、速度线、玫瑰）+ 小格 128 px（碎片、烟、花瓣、弹头…）
 *       Canvas2D 按路径画剪影 → 欧氏距离变换成有符号距离场：R = 距离场（0.5 = 边，±0.25 个四边形半宽）、G = 热度（渐变映射横坐标）、
 *       B = 侵蚀顺序（小 = 先被吃掉）、A = 细节（条纹 / 刻线 / 环形山）
 *   ③ 渐变条 256 × 16 行：每行一套配色（0 = 描边 / 暗托色 … 1 = 芯白），颜色由调用方从令牌现算（palette.js）
 * 形状口径（制作人 2026-11-21）：轮廓曲率连续——从根部到尖端用贝塞尔连续收束（"先弧再尖"），只有真正的尖点是锐的；
 *   不用直线折角拼接、不出多边形硬转折、不出断续折线；四边形边上一圈距离场恒在外面（α = 0，单测 edgeCheck 核对）。
 * 生成可以分片（makeAtlasJob：每次 step() 画一个形状，宿主在空闲时调用），避免一次 0.2–0.4 秒的长任务。
 * 本文件不 import 任何东西（游戏与小样共用）。
 */

export const ATLAS = 1024, NOISE = 256, RAMP_W = 256, RAMP_ROWS = 32;   // 渐变条 32 行：0–15 玩家 / 机制，16–24 敌人色系（palette.js R）
/** 距离场的量程：四边形半宽的 0.25（大格 32 px、小格 16 px）。 */
export const SPREAD_U = 0.25;

/* ───────── 小工具 ───────── */
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const radial = (x, y) => Math.hypot(x, y);
const along = (x) => clamp01((x + 0.8) / 1.6);       // −x 尾 → +x 头

/** 可平铺值噪声（周期 f 格）。 */
function makeVN(f, seed) {
  const r = rng(seed), g = new Float32Array(f * f);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % f) + f) % f, y0 = ((yi % f) + f) % f, x1 = (x0 + 1) % f, y1 = (y0 + 1) % f;
    const a = g[y0 * f + x0], b = g[y0 * f + x1], c = g[y1 * f + x0], d = g[y1 * f + x1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
}
/** 各向异性 fbm（u, v ∈ [0,1) 可平铺；x 周期 fx、y 周期 fy）。 */
function makeFbm(fx, fy, oct, seed) {
  const L = [];
  for (let k = 0; k < oct; k++) {
    const mx = fx << k, my = fy << k, r = rng(seed + k * 77), g = new Float32Array(mx * my);
    for (let i = 0; i < g.length; i++) g[i] = r();
    L.push({ mx, my, g });
  }
  return (u, v) => {
    let s = 0, amp = 0.5, tot = 0;
    for (const o of L) {
      const x = u * o.mx, y = v * o.my, xi = Math.floor(x), yi = Math.floor(y);
      let ax = x - xi, ay = y - yi; ax = ax * ax * (3 - 2 * ax); ay = ay * ay * (3 - 2 * ay);
      const x0 = ((xi % o.mx) + o.mx) % o.mx, y0 = ((yi % o.my) + o.my) % o.my, x1 = (x0 + 1) % o.mx, y1 = (y0 + 1) % o.my;
      const a = o.g[y0 * o.mx + x0], b = o.g[y0 * o.mx + x1], c = o.g[y1 * o.mx + x0], d = o.g[y1 * o.mx + x1];
      s += ((a + (b - a) * ax) * (1 - ay) + (c + (d - c) * ax) * ay) * amp; tot += amp; amp *= 0.5;
    }
    return s / tot;
  };
}
/** 可平铺 Worley F1（n×n 格，每格一点）：0..1（胞心 1）。 */
function makeWorley(n, seed) {
  const r = rng(seed), px = new Float32Array(n * n), py = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) { px[i] = r(); py[i] = r(); }
  return (u, v) => {
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y);
    let best = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy, wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n, k = wy * n + wx;
      const ddx = cx + px[k] - x, ddy = cy + py[k] - y, d = ddx * ddx + ddy * ddy;
      if (d < best) best = d;
    }
    return clamp01(1 - Math.sqrt(best) * 1.15);
  };
}
function stretch(arr, ch, stride) {
  let lo = 1e9, hi = -1e9;
  for (let i = ch; i < arr.length; i += stride) { if (arr[i] < lo) lo = arr[i]; if (arr[i] > hi) hi = arr[i]; }
  const k = hi > lo ? 1 / (hi - lo) : 1;
  for (let i = ch; i < arr.length; i += stride) arr[i] = (arr[i] - lo) * k;
}

/* ───────── ① 噪声图 ───────── */
export function buildNoise() {
  const S = NOISE, f = new Float32Array(S * S * 4);
  const R = makeFbm(4, 4, 5, 11), G = makeWorley(12, 23), B = makeFbm(2, 24, 4, 37), A = makeFbm(16, 16, 3, 51);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, o = (y * S + x) * 4;
    f[o] = R(u, v); f[o + 1] = G(u, v); f[o + 2] = B(u, v); f[o + 3] = A(u, v);
  }
  for (const ch of [0, 2, 3]) stretch(f, ch, 4);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(clamp01(f[i]) * 255);
  return out;
}

/* ───────── ② 形状 ─────────
 * draw(c) 在单位坐标里画（[-1, 1]，形状落在半径 ≈ 0.74 以内，外面留距离场量程）；x 右 y 下（同 Canvas）；方向性形状一律朝 +x，火舌 / 花瓣尖朝 −y。
 * heat / ero / detail (x, y, n) → 0..1；n = 本格局部噪声。big = 大格（256 px）。 */
const S_ = [];
function shape(name, big, draw, heat, ero, detail) { S_.push({ name, big, draw, heat, ero, detail }); }

/** "先弧再尖"的刃：从根部两侧 (±w) 出发，前段饱满（控制点外鼓 bulge），末段收成锐尖。a = 朝向角，r0 = 根半径，len = 尖端半径。 */
function blade(c, a, r0, len, w, bulge, bend) {
  const ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca, b = bend || 0;
  const P = (t, s) => [ca * t + px * s, sa * t + py * s];
  const tip = P(len, b * len * 0.25), m1 = P(r0 + (len - r0) * 0.38, w * (1 + bulge) + b * len * 0.1), m2 = P(r0 + (len - r0) * 0.38, -w * (1 + bulge * 0.6) + b * len * 0.1);
  const q1 = P(r0 + (len - r0) * 0.78, w * 0.42 + b * len * 0.2), q2 = P(r0 + (len - r0) * 0.78, -w * 0.32 + b * len * 0.2);
  const s0 = P(r0, w), s1 = P(r0, -w);
  c.moveTo(s0[0], s0[1]);
  c.bezierCurveTo(m1[0], m1[1], q1[0], q1[1], tip[0], tip[1]);
  c.bezierCurveTo(q2[0], q2[1], m2[0], m2[1], s1[0], s1[1]);
  c.closePath();
}
/** 星爆 = 若干刃从中心放射（刃根在中心重叠 → 刃间是连续凹弧，不用中心圆拼）。 */
function starBurst(c, n, fn, rot) {
  for (let i = 0; i < n; i++) { const s = fn(i); blade(c, rot + (i / n) * TAU + (s.da || 0), 0, s.len, s.w, s.bulge != null ? s.bulge : 0.35, s.bend || 0); }
}
function blobs(c, cs) { for (const [x, y, r] of cs) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } }
/** 平滑闭合曲线：过点集的 Catmull-Rom → 贝塞尔（曲率连续，不出折角）。 */
function smoothClosed(c, pts) {
  const n = pts.length, P = (i) => pts[((i % n) + n) % n];
  c.moveTo(P(0)[0], P(0)[1]);
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    c.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  c.closePath();
}
/** 锥形曲线笔画：沿二次贝塞尔从 w0 收到 0（裂纹、刺）。 */
function taperStroke(c, x0, y0, cx, cy, x1, y1, w0) {
  const N = 14, L = [], R = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, it = 1 - t;
    const x = it * it * x0 + 2 * it * t * cx + t * t * x1, y = it * it * y0 + 2 * it * t * cy + t * t * y1;
    const tx = 2 * it * (cx - x0) + 2 * t * (x1 - cx), ty = 2 * it * (cy - y0) + 2 * t * (y1 - cy), l = Math.hypot(tx, ty) || 1;
    const w = w0 * Math.pow(1 - t, 0.85);
    L.push([x - ty / l * w, y + tx / l * w]); R.push([x + ty / l * w, y - tx / l * w]);
  }
  c.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i <= N; i++) c.lineTo(L[i][0], L[i][1]);
  for (let i = N; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
  c.closePath();
}

/* —— 大格（主形） —— */
/* 月牙剑光：外弧 r .74、内弧偏心 → 两尖锐利、中段饱满（"先弧再尖"）；头在 +y 端。热度沿弧长（头热），侵蚀尾先散。 */
shape('crescent', true, (c) => { c.arc(0, 0, 0.74, -1.25, 1.25); c.arc(-0.2, 0.06, 0.66, 1.18, -1.12, true); c.closePath(); },
  (x, y) => clamp01(0.5 + Math.atan2(y, x) / 2.5) * 0.85 + 0.15 * sstep(0.5, 0.74, radial(x, y)),
  (x, y, n) => clamp01((0.5 + Math.atan2(y, x) / 2.5) * 0.7 + n * 0.3));
/* 斩击扫面（宽月牙，内部沿弧的速度条纹 = 细节通道）。 */
shape('slashFan', true, (c) => { c.arc(-0.1, 0, 0.84, -1.1, 1.1); c.arc(-0.44, 0, 0.6, 0.97, -0.97, true); c.closePath(); },
  (x, y) => clamp01(0.3 + sstep(0.4, 0.84, Math.hypot(x + 0.1, y)) * 0.7) * (0.55 + 0.45 * clamp01(0.5 + Math.atan2(y, x + 0.1) / 2.2)),
  (x, y, n) => clamp01((1 - sstep(0.5, 0.84, Math.hypot(x + 0.1, y))) * 0.6 + n * 0.4),
  (x, y) => { const r = Math.hypot(x + 0.1, y); return sstep(0.25, 0.5, Math.abs(((r * 22) % 1) - 0.5)) * sstep(0.8, 0.6, r); });
/* 定向冲击：朝 +x 的扇形刃（一根主刃 + 两侧渐短），背后短刃；刃间凹弧连续。 */
shape('burstDir', true, (c) => {
  const r = rng(4);
  starBurst(c, 9, (i) => { const a = (i / 9) * TAU, fw = Math.cos(a); return { len: fw > 0 ? 0.42 + fw * 0.34 * (0.85 + r() * 0.15) : 0.24 + r() * 0.06, w: fw > 0 ? 0.13 : 0.15, bulge: 0.45 }; }, 0);
}, (x, y) => clamp01(1 - radial(x, y) / 0.7), (x, y, n) => clamp01(1 - radial(x, y) * 0.9 - n * 0.2 + 0.15));
/* 八向冲击星（长短交替）。 */
shape('burst8', true, (c) => { const r = rng(3); starBurst(c, 8, (i) => ({ len: (i % 2 ? 0.48 : 0.76) * (0.88 + r() * 0.12), w: i % 2 ? 0.15 : 0.13, bulge: 0.4, da: (r() - 0.5) * 0.14 }), -0.2); },
  (x, y) => clamp01(1 - radial(x, y) / 0.76), (x, y, n) => clamp01(1 - radial(x, y) / 0.8 * 0.8 - n * 0.2 + 0.1));
/* 星芒（露缇亚 / 星痕）：长横臂 + 短竖臂 + 四根细斜臂，臂是"先弧再尖"的刃。 */
shape('glint', true, (c) => {
  for (const [a, len, w] of [[0, 0.78, 0.075], [Math.PI, 0.78, 0.075], [-Math.PI / 2, 0.46, 0.075], [Math.PI / 2, 0.46, 0.075], [0.78, 0.25, 0.05], [2.36, 0.25, 0.05], [-0.78, 0.25, 0.05], [-2.36, 0.25, 0.05]]) blade(c, a, 0, len, w, 0.55);
}, (x, y) => clamp01(1 - Math.min(Math.abs(x), Math.abs(y)) * 4 - radial(x, y) * 0.6), (x, y, n) => clamp01(1 - radial(x, y) * 1.1 - n * 0.15 + 0.1));
/* 满月：圆盘 + 环形山（细节 = 暗斑）；热度左上受光、右下一弯冷影（月相）。 */
shape('moon', true, (c) => { c.arc(0, 0, 0.74, 0, TAU); },
  (x, y) => clamp01(0.12 + 0.88 * sstep(0.78, 0.5, Math.hypot(x + 0.24, y + 0.2)) - 0.12 * sstep(0.5, 0.74, radial(x, y))),
  (x, y, n) => clamp01(1 - radial(x, y) / 0.8 * 0.55 - n * 0.45 + 0.25),
  (x, y) => { let m = 0; for (const [cx, cy, r] of [[0.22, 0.12, 0.17], [-0.25, 0.3, 0.12], [0.05, -0.32, 0.1], [0.38, -0.18, 0.07], [-0.36, -0.08, 0.08]]) m = Math.max(m, sstep(r, r * 0.55, Math.hypot(x - cx, y - cy))); return m; });
/* 爆团：一团大小不一的圆鼓（卡通爆炸），热度中心偏左上。 */
shape('blast', true, (c) => {
  blobs(c, [[0, 0.04, 0.4], [-0.34, 0.16, 0.28], [0.36, 0.14, 0.28], [-0.22, -0.26, 0.29], [0.2, -0.3, 0.27], [0.0, 0.36, 0.26], [-0.5, -0.06, 0.2], [0.52, -0.1, 0.19], [-0.02, -0.46, 0.2], [0.44, 0.38, 0.14], [-0.44, 0.4, 0.14]]);
}, (x, y) => clamp01(1 - Math.hypot(x + 0.06, y + 0.08) / 0.72), (x, y, n) => clamp01(1 - radial(x, y) / 0.8 * 0.65 - n * 0.35 + 0.15));
/* 火舌（尖朝 −y）：贝塞尔多舌。热度：根部中心热 → 尖冷；侵蚀尖先散。 */
const flame = (c, tips) => {
  c.moveTo(-0.42, 0.55);
  c.bezierCurveTo(-0.62, 0.25, -0.5, -0.05, -0.3, -0.18);
  for (const [tx, ty, bx] of tips) { c.quadraticCurveTo(bx, ty * 0.35, tx, ty); c.quadraticCurveTo(tx + 0.06, ty * 0.3 + 0.05, tx + 0.12, -0.05); }
  c.bezierCurveTo(0.55, 0.0, 0.62, 0.3, 0.42, 0.55);
  c.quadraticCurveTo(0, 0.72, -0.42, 0.55); c.closePath();
};
shape('flame0', true, (c) => flame(c, [[-0.22, -0.55, -0.32], [0.02, -0.8, -0.1], [0.24, -0.5, 0.12]]),
  (x, y) => clamp01((y + 0.6) / 1.3) * (1 - Math.abs(x) * 0.6), (x, y, n) => clamp01((y + 0.8) / 1.4 * 0.7 + n * 0.3));
shape('flame1', true, (c) => flame(c, [[-0.3, -0.42, -0.36], [-0.06, -0.74, -0.18], [0.14, -0.62, 0.05], [0.3, -0.36, 0.22]]),
  (x, y) => clamp01((y + 0.6) / 1.3) * (1 - Math.abs(x) * 0.6), (x, y, n) => clamp01((y + 0.8) / 1.4 * 0.7 + n * 0.3));
/* 速度线（冲击线）：从内圈往外的细刃，长短不一、有缝。 */
shape('speedFan', true, (c) => { const r = rng(20); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU + (r() - 0.5) * 0.18, r0 = 0.36 + r() * 0.1; blade(c, a, r0, 0.62 + r() * 0.15, 0.03 + r() * 0.02, 0.3); } },
  (x, y) => clamp01(1 - (radial(x, y) - 0.36) / 0.42), (x, y, n) => clamp01(1 - radial(x, y) * 0.9 - n * 0.2 + 0.2));
/* 玫瑰（俯视）：中心螺旋 + 三圈花瓣弧，花瓣间留缝（负空间）。 */
shape('rose', true, (c) => {
  for (let ring = 0; ring < 3; ring++) {
    const n = 5, R0 = 0.2 + ring * 0.19, R1 = R0 + 0.2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + ring * 0.6, a2 = a + TAU / n * 0.86;
      c.moveTo(Math.cos(a) * R0, Math.sin(a) * R0);
      c.quadraticCurveTo(Math.cos((a + a2) / 2) * R1 * 1.18, Math.sin((a + a2) / 2) * R1 * 1.18, Math.cos(a2) * R0, Math.sin(a2) * R0);
      c.quadraticCurveTo(Math.cos((a + a2) / 2) * (R0 + 0.04), Math.sin((a + a2) / 2) * (R0 + 0.04), Math.cos(a) * R0, Math.sin(a) * R0);
      c.closePath();
    }
  }
  c.moveTo(0.16, 0); for (let k = 0; k <= 40; k++) { const t = k / 40, a = t * TAU * 1.6, r = 0.04 + t * 0.15; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  for (let k = 40; k >= 0; k--) { const t = k / 40, a = t * TAU * 1.6, r = 0.02 + t * 0.1; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath();
}, (x, y) => clamp01(1 - radial(x, y) / 0.85), (x, y, n) => clamp01(radial(x, y) / 0.8 * 0.5 + n * 0.5));

/* —— 小格 —— */
/* 枪口焰（朝 +x）：主叉 + 上下叉 + 侧小叉，都是"先弧再尖"的刃；根部一团。 */
shape('muzzle', false, (c) => {
  blade(c, 0, -0.3, 0.78, 0.17, 0.4); blade(c, 0.62, -0.25, 0.5, 0.11, 0.4); blade(c, -0.62, -0.25, 0.5, 0.11, 0.4); blade(c, 1.55, -0.2, 0.3, 0.07, 0.3); blade(c, -1.55, -0.2, 0.3, 0.07, 0.3);
  c.moveTo(-0.05, 0); c.arc(-0.3, 0, 0.25, 0, TAU);
}, (x, y) => clamp01(1 - Math.hypot(x + 0.3, y * 1.6) / 1.0), (x, y, n) => clamp01(1 - Math.hypot(x + 0.3, y) * 0.8 - n * 0.25 + 0.1));
/* 碎刃（弯月牙形碎片，三种）：曲线收尖，不用多边形。 */
[[0.2, 0.62, 0.16], [-0.3, 0.55, 0.12], [0.5, 0.48, 0.2]].forEach(([bend, len, w], k) => shape('shard' + k, false, (c) => { blade(c, Math.PI, 0, len, w, 0.6, bend); blade(c, 0, 0, len * 0.9, w, 0.6, -bend); },
  (x, y) => clamp01(0.62 - (x * 0.3 + y * 0.6)), (x, y, n) => clamp01(0.5 + x * 0.3 - n * 0.4 + 0.1)));
/* 烟团：圆的并集，右下暗（卡通体积）。 */
[[[-0.32, 0.12, 0.34], [0.05, -0.12, 0.42], [0.38, 0.12, 0.32], [0.0, 0.28, 0.3], [-0.5, -0.12, 0.2], [0.52, -0.2, 0.18]],
  [[-0.2, -0.05, 0.38], [0.28, -0.2, 0.3], [0.32, 0.22, 0.32], [-0.35, 0.3, 0.26], [0.0, 0.38, 0.22], [-0.55, 0.05, 0.18]]]
  .forEach((cs, k) => shape('puff' + k, false, (c) => blobs(c, cs), (x, y) => clamp01(0.72 - (x * 0.45 + y * 0.6)), (x, y, n) => clamp01(1 - radial(x, y) / 0.8 * 0.6 - n * 0.4 + 0.15)));
/* 花瓣（尖朝 −y）：根窄、缘口一道缺刻。 */
shape('petal', false, (c) => {
  c.moveTo(0, 0.7); c.bezierCurveTo(-0.62, 0.3, -0.62, -0.42, -0.24, -0.66); c.quadraticCurveTo(-0.05, -0.52, 0, -0.62);
  c.quadraticCurveTo(0.08, -0.5, 0.26, -0.68); c.bezierCurveTo(0.64, -0.4, 0.6, 0.3, 0, 0.7); c.closePath();
}, (x, y) => clamp01(0.25 + (0.7 - y) / 1.4 * 0.75), (x, y, n) => clamp01((0.7 - y) / 1.4 * 0.6 + n * 0.4),
  (x, y) => sstep(0.03, 0, Math.abs(x + y * 0.08)) * sstep(0.6, 0.0, y) * 0.8);
/* 弹头（朝 +x）：弹身 + 尖拱头，后缘圆角。 */
shape('bullet', false, (c) => { c.moveTo(-0.62, -0.16); c.lineTo(0.18, -0.16); c.bezierCurveTo(0.5, -0.16, 0.72, -0.08, 0.78, 0); c.bezierCurveTo(0.72, 0.08, 0.5, 0.16, 0.18, 0.16); c.lineTo(-0.62, 0.16); c.quadraticCurveTo(-0.72, 0.16, -0.72, 0.06); c.lineTo(-0.72, -0.06); c.quadraticCurveTo(-0.72, -0.16, -0.62, -0.16); c.closePath(); },
  (x, y) => clamp01(0.4 + along(x) * 0.5 - Math.abs(y) * 1.5 + 0.2), (x, y, n) => clamp01(along(x) * 0.6 + n * 0.4));
/* 裂纹（地面贴花）：从中心分叉的锥形曲线（越往外越细）。 */
shape('crack', false, (c) => {
  const r = rng(17);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + r() * 0.5, L = 0.5 + r() * 0.22, bend = (r() - 0.5) * 0.5;
    const ex = Math.cos(a) * L, ey = Math.sin(a) * L, mx = Math.cos(a + bend) * L * 0.5, my = Math.sin(a + bend) * L * 0.5;
    taperStroke(c, 0, 0, mx, my, ex, ey, 0.055);
    const t = 0.45, bx = (mx * 2 * (1 - t) * t + ex * t * t), by = (my * 2 * (1 - t) * t + ey * t * t), ba = a + (r() > 0.5 ? 0.7 : -0.7);
    taperStroke(c, bx, by, bx + Math.cos(ba) * 0.12, by + Math.sin(ba) * 0.12, bx + Math.cos(ba + 0.2) * 0.24, by + Math.sin(ba + 0.2) * 0.24, 0.03);
  }
  c.moveTo(0.1, 0); c.arc(0, 0, 0.1, 0, TAU);
}, (x, y) => clamp01(1 - radial(x, y) / 0.8), (x, y, n) => clamp01(1 - radial(x, y) / 0.85 - n * 0.25 + 0.2));
/* 星盘刻环：两道同心细环（断口）+ 刻度。地面贴花 / 施放。 */
shape('sigil', false, (c) => {
  const ring = (r, w, gaps) => { for (let i = 0; i < gaps; i++) { const a0 = (i / gaps) * TAU + 0.12, a1 = ((i + 1) / gaps) * TAU - 0.12; c.moveTo(Math.cos(a0) * (r + w), Math.sin(a0) * (r + w)); c.arc(0, 0, r + w, a0, a1); c.arc(0, 0, r - w, a1, a0, true); c.closePath(); } };
  ring(0.7, 0.028, 3); ring(0.54, 0.018, 6);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; blade(c, a, 0.58, 0.58 + (i % 3 ? 0.06 : 0.1), 0.014, 0.2); }
}, () => 0.7, (x, y, n) => clamp01(0.5 + Math.atan2(y, x) / TAU * 0.6 + n * 0.2));
/* 余烬屑：圆润的不规则小片（不用星形，主基调 PA5）。 */
shape('ember', false, (c) => smoothClosed(c, [[-0.5, -0.3], [0.1, -0.62], [0.62, -0.1], [0.3, 0.5], [-0.42, 0.4]]),
  (x, y) => clamp01(0.7 - (x * 0.3 + y * 0.5)), (x, y, n) => n);
/* 泪滴火花（朝 +x，头圆尾尖）。 */
shape('tear', false, (c) => { c.moveTo(-0.8, 0); c.bezierCurveTo(-0.3, -0.06, 0.2, -0.2, 0.55, -0.17); c.arc(0.55, 0, 0.17, -Math.PI / 2, Math.PI / 2); c.bezierCurveTo(0.2, 0.2, -0.3, 0.06, -0.8, 0); c.closePath(); },
  (x) => along(x), (x, y, n) => clamp01(along(x) * 0.7 + n * 0.3));
/* 一笔环（粗细不均，留一道缺口）：冲击波。 */
shape('brushRing', false, (c) => {
  const N = 72, r = rng(26), w = [];
  for (let i = 0; i <= N; i++) { const t = i / N; w.push(0.012 + 0.03 * Math.pow(Math.sin(Math.PI * t), 0.7) * (0.9 + r() * 0.1)); }
  c.moveTo(0.7 + w[0], 0); for (let i = 0; i <= N; i++) { const a = (i / N) * TAU * 0.92; c.lineTo(Math.cos(a) * (0.7 + w[i]), Math.sin(a) * (0.7 + w[i])); }
  for (let i = N; i >= 0; i--) { const a = (i / N) * TAU * 0.92; c.lineTo(Math.cos(a) * (0.7 - w[i]), Math.sin(a) * (0.7 - w[i])); } c.closePath();
}, (x, y) => clamp01(0.4 + (Math.atan2(y, x) + Math.PI) / TAU * 0.6), (x, y, n) => clamp01((Math.atan2(y, x) + Math.PI) / TAU * 0.6 + n * 0.4));
/* 焰心：心形 + 顶上三根火舌。 */
shape('heart', false, (c) => {
  c.moveTo(0, 0.66); c.bezierCurveTo(-0.7, 0.2, -0.62, -0.38, -0.3, -0.42); c.quadraticCurveTo(-0.4, -0.7, -0.22, -0.8); c.quadraticCurveTo(-0.15, -0.55, -0.04, -0.5);
  c.quadraticCurveTo(0.02, -0.82, 0.14, -0.78); c.quadraticCurveTo(0.12, -0.56, 0.24, -0.46); c.quadraticCurveTo(0.46, -0.66, 0.5, -0.5);
  c.bezierCurveTo(0.7, -0.24, 0.62, 0.22, 0, 0.66); c.closePath();
}, (x, y) => clamp01(1 - Math.hypot(x, y - 0.05) / 0.62), (x, y, n) => clamp01(Math.hypot(x, y) / 0.8 * 0.6 + n * 0.4));
/* 六角护盾框（圆角六边形的框 + 内一圈细框）：格挡。 */
shape('hex', false, (c) => {
  const hexPts = (R) => { const p = []; for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * TAU / 6; p.push([Math.cos(a) * R, Math.sin(a) * R]); } return p; };
  const rounded = (R, ccw) => {
    const p = hexPts(R), k = 0.18;
    const seq = ccw ? p.slice().reverse() : p;
    for (let i = 0; i < 6; i++) {
      const a = seq[i], b = seq[(i + 1) % 6], cN = seq[(i + 2) % 6];
      const s = [a[0] + (b[0] - a[0]) * (1 - k), a[1] + (b[1] - a[1]) * (1 - k)], e = [b[0] + (cN[0] - b[0]) * k, b[1] + (cN[1] - b[1]) * k];
      if (i === 0) c.moveTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
      c.lineTo(s[0], s[1]); c.quadraticCurveTo(b[0], b[1], e[0], e[1]);
    }
    c.closePath();
  };
  rounded(0.74, false); rounded(0.62, true);
  rounded(0.5, false); rounded(0.46, true);
}, (x, y) => clamp01(0.5 + radial(x, y) * 0.5), (x, y, n) => clamp01(0.5 + Math.atan2(y, x) / TAU * 0.5 + n * 0.3));
/* 弯刺（荆棘环）：一根弯曲收尖的刺（尖朝 +x）。 */
shape('thorn', false, (c) => blade(c, 0, -0.6, 0.74, 0.2, 0.5, 0.6), (x) => clamp01(0.3 + along(x) * 0.7), (x, y, n) => clamp01(along(x) * 0.6 + n * 0.4));
/* 星剑（剑影 / 剑阵）：细长剑身（"先弧再尖"）+ 护手。 */
shape('sword', false, (c) => { blade(c, 0, -0.38, 0.8, 0.07, 0.25); c.moveTo(-0.36, -0.2); c.quadraticCurveTo(-0.3, -0.04, -0.4, 0); c.quadraticCurveTo(-0.3, 0.04, -0.36, 0.2); c.quadraticCurveTo(-0.46, 0, -0.36, -0.2); c.closePath(); blade(c, Math.PI, 0.38, 0.66, 0.035, 0.2); },
  (x) => clamp01(0.3 + along(x) * 0.7), (x, y, n) => clamp01(along(x) * 0.6 + n * 0.4));
/* 准星：外环（四处断口）+ 四根向内的刃形刻线。 */
shape('scope', false, (c) => {
  for (let i = 0; i < 4; i++) { const a0 = i * TAU / 4 + 0.3, a1 = (i + 1) * TAU / 4 - 0.3; c.moveTo(Math.cos(a0) * 0.72, Math.sin(a0) * 0.72); c.arc(0, 0, 0.72, a0, a1); c.arc(0, 0, 0.64, a1, a0, true); c.closePath(); }
  for (let i = 0; i < 4; i++) blade(c, i * TAU / 4 + Math.PI, -0.78, -0.3, 0.045, 0.2);
  c.moveTo(0.06, 0); c.arc(0, 0, 0.06, 0, TAU);
}, () => 0.75, (x, y, n) => clamp01(0.5 + Math.atan2(y, x) / TAU * 0.5 + n * 0.3));
/* —— 凛的冰（特效美术 2026-11-23）：冰系专属弹头 / 碎片 / 霜斑，不借火舌、余烬、星芒 —— */
/* 冰棱（朝 +x）：一根主棱（根部圆收、尖端锐）+ 侧上方一根短棱；细节 = 沿棱脊的一道刻面高光。热度：棱脊亮、两侧暗；侵蚀从尖和侧棱先散。
 * 圆的绕向和刃一致（逆时针），nonzero 填充时重叠处不抠洞。 */
shape('icicle', false, (c) => {
  blade(c, 0, -0.5, 0.8, 0.17, 0.1);
  blade(c, -0.62, -0.08, 0.42, 0.075, 0.12);
  c.moveTo(-0.5 + 0.17, 0); c.arc(-0.5, 0, 0.17, 0, -TAU, true);
}, (x, y) => clamp01(0.25 + along(x) * 0.35 + (0.12 - Math.abs(y + 0.03)) * 3),
  (x, y, n) => clamp01(0.85 - along(x) * 0.45 - n * 0.3 + (y < -0.1 ? -0.15 : 0)),
  (x, y) => sstep(0.035, 0.0, Math.abs(y + 0.03)) * sstep(-0.55, -0.3, x) * sstep(0.72, 0.45, x) * 0.85);
/* 霜晶（六角雪晶）：六根主臂 + 六根短臂，主臂中段各两根小枝（"先弧再尖"的刃）；热度中心亮、臂梢冷；侵蚀臂梢先散。 */
shape('frost', false, (c) => {
  starBurst(c, 6, () => ({ len: 0.76, w: 0.085, bulge: 0.22 }), -Math.PI / 2);
  starBurst(c, 6, () => ({ len: 0.34, w: 0.07, bulge: 0.3 }), -Math.PI / 2 + Math.PI / 6);
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * TAU, bx = Math.cos(a) * 0.46, by = Math.sin(a) * 0.46;
    for (const sg of [-1, 1]) { c.save(); c.translate(bx, by); blade(c, a + sg * 1.0, -0.02, 0.22, 0.05, 0.25); c.restore(); }
  }
}, (x, y) => clamp01(1 - radial(x, y) / 0.8), (x, y, n) => clamp01(1 - radial(x, y) * 0.95 - n * 0.2 + 0.12));

export const SHAPES = Object.freeze(S_.map((s) => s.name));
/** 复用（卡面程序插画等）：在 Canvas2D 上下文里按单位坐标（[-1,1]，x 右 y 下，方向形朝 +x、火舌朝 −y）画一个形状的路径（只 beginPath + 路径，不填充）。 */
export function drawShapePath(c, name) { const s = S_[CELL_OF[name]]; if (!s) return false; c.beginPath(); s.draw(c); return true; }
export { blade as bladePath, starBurst as starBurstPath, smoothClosed as smoothClosedPath, taperStroke as taperStrokePath };
export const CELL_OF = Object.freeze(Object.fromEntries(S_.map((s, i) => [s.name, i])));

/** 图集布局：大格 256（4 列 × 3 行 = 12 个）在上，小格 128 铺满剩下的 2 行 + 大格区的空位。返回 [{ x, y, size }]（像素）。 */
export const LAYOUT = (() => {
  const out = new Array(S_.length);
  let bi = 0;
  const freeSmall = [];
  for (let i = 0; i < S_.length; i++) if (S_[i].big) { out[i] = { x: (bi % 4) * 256, y: Math.floor(bi / 4) * 256, size: 256 }; bi++; }
  const bigRows = Math.ceil(bi / 4);
  for (let k = bi; k < bigRows * 4; k++) { const x = (k % 4) * 256, y = Math.floor(k / 4) * 256; freeSmall.push([x, y], [x + 128, y], [x, y + 128], [x + 128, y + 128]); }
  for (let y = bigRows * 256; y + 128 <= ATLAS; y += 128) for (let x = 0; x + 128 <= ATLAS; x += 128) freeSmall.push([x, y]);
  let si = 0;
  for (let i = 0; i < S_.length; i++) if (!S_[i].big) { const p = freeSmall[si++]; if (!p) throw new Error('fx2 图集放不下：' + S_[i].name); out[i] = { x: p[0], y: p[1], size: 128 }; }
  return Object.freeze(out);
})();
/** 着色器用的格表：每格 (u0, v0, du, dv)。 */
export function cellTable() { const t = new Float32Array(S_.length * 4); LAYOUT.forEach((L, i) => { t[i * 4] = L.x / ATLAS; t[i * 4 + 1] = L.y / ATLAS; t[i * 4 + 2] = L.size / ATLAS; t[i * 4 + 3] = L.size / ATLAS; }); return t; }

/* —— 欧氏距离变换（Felzenszwalb & Huttenlocher 2012，两遍一维） —— */
const INF = 1e20;
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
function edt(grid, w, h, tmp) {
  const { f, d, v, z } = tmp;
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = grid[y * w + x]; edt1d(f, h, d, v, z); for (let y = 0; y < h; y++) grid[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = grid[y * w + x]; edt1d(f, w, d, v, z); for (let x = 0; x < w; x++) grid[y * w + x] = Math.sqrt(d[x]); }
}

/**
 * 分片生成图集。makeCanvas(w, h) → 带 getContext('2d') 的画布（OffscreenCanvas 或 DOM canvas）。
 * 返回 { data, step() → 还有没有下一片, done, ms }；每次 step 画一个形状（小格约 5 ms、大格约 20 ms）。
 */
export function makeAtlasJob(makeCanvas) {
  const data = new Uint8Array(ATLAS * ATLAS * 4);
  const cv = makeCanvas(256, 256), c = cv.getContext('2d', { willReadFrequently: true });
  const gIn = new Float64Array(256 * 256), gOut = new Float64Array(256 * 256);
  const tmp = { f: new Float64Array(256), d: new Float64Array(256), v: new Int32Array(256), z: new Float64Array(257) };
  const nloc = makeFbm(4, 4, 3, 77);
  let i = 0, ms = 0;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const job = {
    data, get done() { return i >= S_.length; }, get ms() { return ms; },
    step() {
      if (i >= S_.length) return false;
      const t0 = now();
      const s = S_[i], L = LAYOUT[i], N = L.size, NN = N * N, sp = SPREAD_U * N / 2;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 256, 256);
      c.setTransform(N / 2, 0, 0, N / 2, N / 2, N / 2);
      c.fillStyle = '#fff'; c.beginPath(); s.draw(c); c.fill('nonzero');
      const px = c.getImageData(0, 0, N, N).data;
      for (let k = 0; k < NN; k++) { const inside = px[k * 4 + 3] >= 128; gIn[k] = inside ? 0 : INF; gOut[k] = inside ? INF : 0; }
      edt(gIn.subarray(0, NN), N, N, tmp); edt(gOut.subarray(0, NN), N, N, tmp);
      const seed = i * 0.137;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const k = y * N + x, a = px[k * 4 + 3] / 255;
        let sd = gIn[k] > 0 ? -(gIn[k] - 0.5) : gOut[k] - 0.5;      // 正 = 里面（像素）
        if (a > 0.02 && a < 0.98) sd = a - 0.5;                       // 抗锯齿边：用覆盖率定亚像素位置
        const ux = (x + 0.5) / N * 2 - 1, uy = (y + 0.5) / N * 2 - 1;
        const n = nloc(((ux * 0.5 + 0.5 + seed) % 1 + 1) % 1, ((uy * 0.5 + 0.5 + seed * 1.7) % 1 + 1) % 1);
        const o = ((L.y + y) * ATLAS + L.x + x) * 4;
        data[o] = Math.round(clamp01(0.5 + sd / (2 * sp)) * 255);
        data[o + 1] = Math.round(clamp01(s.heat(ux, uy, n)) * 255);
        data[o + 2] = Math.round(clamp01(s.ero(ux, uy, n)) * 255);
        data[o + 3] = Math.round(clamp01(s.detail ? s.detail(ux, uy, n) : 0) * 255);
      }
      i++; ms += now() - t0;
      return i < S_.length;
    },
  };
  return job;
}
/** 一次生成完（测试 / 小样用）。 */
export function buildAtlas(makeCanvas) { const j = makeAtlasJob(makeCanvas); while (j.step()); return { data: j.data, ms: j.ms }; }

/**
 * 边缘自检（单测 / 小样用）：每格边上 2 像素一圈的距离场都要"在形状外面至少 m 个量程比例"——描边最宽 0.12 个半宽 + 抗锯齿余量，
 * 这样任何尺寸下四边形边上 α 都是 0，不会出现矩形边。返回 [{ name, worst }]（worst = 最靠里的 R/255；> lim 即不合格）。
 */
export function edgeCheck(data, lim) {
  lim = lim == null ? 0.5 - 0.6 * 0.5 : lim;   // R < 0.2：至少在外面 0.6 个量程（= 0.15 个半宽）
  const out = [];
  LAYOUT.forEach((L, i) => {
    let worst = 0;
    for (let y = 0; y < L.size; y++) for (let x = 0; x < L.size; x++) {
      if (x > 1 && y > 1 && x < L.size - 2 && y < L.size - 2) continue;
      const r = data[((L.y + y) * ATLAS + L.x + x) * 4] / 255;
      if (r > worst) worst = r;
    }
    out.push({ name: S_[i].name, worst: +worst.toFixed(3), ok: worst <= lim });
  });
  return out;
}

/* ───────── ③ 渐变条 ───────── */
/** rows: [[ [t, [r,g,b]], … ], …]（颜色 0..1）→ Uint8Array(RAMP_W × RAMP_ROWS × 4)。 */
export function buildRamps(rows) {
  const out = new Uint8Array(RAMP_W * RAMP_ROWS * 4);
  rows.forEach((stops, r) => {
    if (!stops || r >= RAMP_ROWS) return;
    for (let x = 0; x < RAMP_W; x++) {
      const t = x / (RAMP_W - 1);
      let i = 0; while (i < stops.length - 2 && stops[i + 1][0] < t) i++;
      const [ta, ca] = stops[i], [tb, cb] = stops[Math.min(i + 1, stops.length - 1)];
      const k = tb > ta ? clamp01((t - ta) / (tb - ta)) : 0;
      const o = (r * RAMP_W + x) * 4;
      for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.round(clamp01(ca[ch] + (cb[ch] - ca[ch]) * k) * 255);
      out[o + 3] = 255;
    }
  });
  return out;
}
