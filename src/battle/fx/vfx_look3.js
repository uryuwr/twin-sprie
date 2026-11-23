/* 特效精修 v3（「A 精修」小样，特效美术 2026-11-23；doc/twin-spire/art/特效精修_v3/）——只在 vfx.look === 'v3' 时生效，缺省观感（v2）不经过本文件。
 * 做法：配方表、节拍（弹道飞行时长、顿帧、屏幕级）、音效全不动；LOOK3[卡 id] 按"母题名"给出精修版实现，vfx_play 在这张牌的结算期间用它顶替 MOTIFS 里的同名母题
 *   （没列的母题照旧走 v2，例如弹壳 casing、引爆 detonate）。`_cast` = 出牌那一刻追加的预兆（配方里没有 cast 阶段的射击牌用）。
 * 小样只做菲尔的三张：双枪点射 twinShot（普通）/ 玫瑰连发 roseRapid（罕见）/ 焰心爆破 heartBlast（稀有）。复现_v1 另加 6 张（见文件后段「复现_v1」一节）。
 * 相对 v2 改的五件事（A 风格化二次元不变：硬边剪影、先弧再尖、不出矩形边、火 = 橙黄 + 粉红边缘）：
 *   ① 构图：每一拍 1 个大而干净的主形 + 2–3 个中件 + 稀疏小件，尺寸拉开三档（不再是一堆同尺寸小贴纸）；
 *   ② 形内流动：主形用 F3.FLOW（平滑渐变 + 一道硬阶，噪声沿形状方向 / 往外流）+ F3.RIM（左上受光边、右下暗边），描边收到 ≤ 1.6 px；火舌换成每帧都在动的程序火舌；
 *   ③ 光：F3.EMIT 自发光进泛光缓冲；爆点 / 枪口的柔光斑 + 敌人脚下地面光斑；枪口点光照亮菲尔，命中时敌人剪影描边亮一下；
 *   ④ 节拍：预兆（枪口蓄光 / 焰心蓄势 / 落点前一收）→ 冲击（第 0 帧就是最大白芯，顿帧正好定在这一帧）→ 指数缓出 → 余韵（卷曲烟丝、带湍流上飘的余烬、热浪）；
 *   ⑤ 招牌：子弹 = 亮芯弹头 + 收尖的火焰飘带尾（≤ 84 设计 px，仍读成子弹）；玫瑰 = 三圈花瓣逐层绽开；焰心爆破 = 蓄焰心 → 一收 → 爆团 + 细环 + 火舌外窜 → 烟与余烬。
 * 预算：都经 KIT.sp 计入本张牌的预算组（TIER.parts 不变）；数量用 C.n（跟档、跟画质）。
 */
import { F, R, F3 } from '../../render/vfx.js';
import { KIT, flightOf } from './vfx_motifs.js';

const { sp, live, HOLD } = KIT;
const TAU = Math.PI * 2, PI = Math.PI;
const lerp = (a, b, k) => a + (b - a) * k;
const FLOW = F3.FLOW, RIM = F3.RIM, E1 = F3.EMIT, E2 = F3.EMIT2, RAD = F3.RADIAL;
const MAIN = FLOW | RIM;

/* ───────── 小件 ───────── */
/** 柔光斑（解析 glow）：r = 看得见的半径（设计 px）。普通混合为主（add .35）：亮底上是一片暖色光，不往白里洗。 */
function glow(C, x, y, r, o) {
  o = o || {};
  return sp(C, { cell: 'glow', x, y, s: r * 1.4 * (o.k0 || 0.7), s1: r * 1.4, sp: o.sp || 6, sy: o.sy || 1, life: o.life || 0.2, delay: o.delay || 0, row: o.row != null ? o.row : R.fire, heatOff: o.heat || 0,
    a: o.a != null ? o.a : 0.34, add: o.add != null ? o.add : 0.3, fi: o.fi || 0, fo: o.fo != null ? o.fo : 0.15, flags: o.emit ? E1 : 0, layer: o.layer || 'low', tag: 'glow', path: o.path || null, seed: 0 });
}
/** 暗托：亮底 / 受击闪白的敌人身上先垫一片柔的深靛，托住上面的亮色（硬边暗圆会读成一块圆牌）。 */
function under(C, x, y, r, o) {
  o = o || {};
  return glow(C, x, y, r, { row: R.ink, a: o.a != null ? o.a : 0.3, add: 0, life: o.life || 0.2, fi: o.fi || 0, fo: o.fo != null ? o.fo : 0.3, k0: 0.85, layer: 'low' });
}
/** 白芯：冲击那 1–2 帧的最大亮点（第 0 帧最大，随后急缩）。顿帧时特效时间停在第 0 帧，所以定格的就是它。 */
function core(C, x, y, r, o) {
  o = o || {};
  return sp(C, { cell: 'dot', x, y, s: r / 0.62, s1: (r / 0.62) * (o.k1 || 0.35), sp: 2.2, life: o.life || 0.075, delay: o.delay || 0, row: o.row != null ? o.row : R.fire,
    flags: FLOW | E2, heatOff: 0.42, heatK: 0.9, noiseK: 0, core: r * 0.5, outline: 0, fi: 0, fo: 0.7, tag: 'core', path: o.path || null, seed: 0 });
}
/** 细冲击环（解析 ring）：r0 → r1 指数缓出，线细，末段沿圈被吃掉。 */
function ring(C, x, y, r0, r1, o) {
  o = o || {};
  return sp(C, { cell: 'ring', x, y, s: r0 / 0.72, s1: r1 / 0.72, sp: o.sp || 5, sy: o.sy || 1, life: o.life || 0.26, delay: o.delay || 0, row: o.row != null ? o.row : R.fire,
    flags: F.CEL2 | (o.emit === false ? 0 : E1), ringTh: o.th || 0.32, heatOff: o.heat != null ? o.heat : 0.25, noiseK: 0.1, outline: 0, core: 0, e1: 1.05, es: o.es != null ? o.es : 0.35,
    fi: o.fi || 0, fo: 0.9, layer: o.layer || 'high', tag: 'shock', path: o.path || null, seed: C.rnd() });
}
/** 条状火花：泪滴沿速度拉长，初速快、阻力大（冲出去就慢下来），受重力；尺寸分三档（1 大 : 2 中 : 2 小）。 */
function streaks(C, x, y, n, ang, half, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = ang + (C.rnd() * 2 - 1) * half, cls = i % 5 === 0 ? 1.6 : i % 2 ? 1 : 0.66;
    const v = lerp(o.sp0 || 500, o.sp1 || 1100, C.rnd()) * C.s * (0.8 + 0.25 * cls), s0 = (o.s || 7) * C.s * cls;
    sp(C, { cell: 'tear', x: x + Math.cos(a) * (o.r0 || 6) * C.s, y: y + Math.sin(a) * (o.r0 || 6) * C.s, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: o.k || 9, gy: o.gy != null ? o.gy : 420,
      life: (o.life || 0.3) * lerp(0.7, 1.3, C.rnd()), delay: (o.delay || 0) + C.rnd() * (o.stagger != null ? o.stagger : 0.02), align: true, stretch: 0.0016 * s0,   // 拉伸跟尺寸走：长宽比 ≤ 约 3.5（再细，压扁的四边形里距离场抗锯齿会漏到边上，vfx_edges 查得出）
      s: s0, s1: s0 * 0.65, sp: 1.5, sy: 0.9, row: o.row != null ? o.row : R.fire, flags: F.CEL2 | E1, heatOff: 0.3, outline: 0.9, core: 1, e1: 1.05, es: 0.6, fi: 0, fo: 0.85, tag: 'spark', seed: C.rnd() });
  }
}
/** 余烬：先被爆点推出去，再边往上飘边左右摆（湍流），越飘越小。 */
function embers(C, x, y, n, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = (o.ang != null ? o.ang : -PI / 2) + (C.rnd() * 2 - 1) * (o.half != null ? o.half : 1.3), v0 = lerp(o.sp0 || 60, o.sp1 || 240, C.rnd()) * C.s;
    const vx = Math.cos(a) * v0, vy = Math.sin(a) * v0, kk = 3.2, life = (o.life || 0.9) * lerp(0.7, 1.3, C.rnd()), up = lerp(40, 110, C.rnd()) * (o.up != null ? o.up : 1) * C.s;
    const amp = lerp(5, 14, C.rnd()) * C.s, fq = lerp(5, 9, C.rnd()), ph = C.rnd() * TAU, rr = (o.r || 10) * C.s;
    const x0 = x + (C.rnd() - 0.5) * 2 * rr, y0 = y + (C.rnd() - 0.5) * 1.2 * rr, s0 = (o.s || 4.6) * C.s * lerp(0.6, 1.5, C.rnd());
    sp(C, { cell: 'ember', life, delay: (o.delay || 0) + C.rnd() * (o.stagger != null ? o.stagger : 0.15), s: s0, s1: 1.4 * C.s, sp: 1.2, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 10,
      row: o.row != null ? o.row : R.fire, flags: F.CEL2 | E1, heatOff: 0.25, outline: 0.7, core: 0, fi: 0.05, fo: 0.6, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const t = u * life, f = (1 - Math.exp(-kk * t)) / kk; out.x = x0 + vx * f + Math.sin(ph + t * fq) * amp * Math.min(1, t * 3); out.y = y0 + vy * f - up * t * (0.25 + 0.9 * t); } });
  }
}
/** 程序火舌（解析 flame，每帧都在动）：根在 (x, y)，朝 ang 窜出 len（设计 px）；根部不动（中心随尺寸前移），尖端先被吃掉。 */
function tongue(C, x, y, ang, len, o) {
  o = o || {};
  const dx = Math.cos(ang), dy = Math.sin(ang), asp = o.asp || 1.7, s1 = len / (1.38 * asp), s0 = s1 * (o.k0 || 0.35), spw = o.sp || 4, life = o.life || 0.4, drift = o.drift || 0;
  return sp(C, { cell: 'flame', life, delay: o.delay || 0, s: s0, s1, sp: spw, sy: asp, rot: ang + PI / 2, row: o.row != null ? o.row : R.fire, flags: MAIN | (o.emit === false ? 0 : E1),
    outline: o.outline != null ? o.outline : 1, core: o.core != null ? o.core : 2, heatOff: o.heat != null ? o.heat : 0.05, heatK: 1.05, noiseK: 0.3, nScroll: o.scroll || 1.6,
    e1: 1.05, es: o.es != null ? o.es : 0.4, fi: 0, fo: 0.92, tag: o.tag || 'shape', layer: o.layer, seed: C.rnd(),
    path: (u, out) => { const sz = s0 + (s1 - s0) * (1 - Math.pow(1 - u, spw)), d = 0.64 * sz * asp + drift * u; out.x = x + dx * d; out.y = y + dy * d; } });
}
/** 烟丝：一缕卷曲上升的细烟（条带），越升越长、左右卷，根部先散。 */
function wisp(C, x, y, o) {
  o = o || {};
  const H = (o.h || 70) * C.s, W = (o.w || 5) * C.s, life = o.life || 0.8, ph = C.rnd() * TAU, lean = (o.lean != null ? o.lean : (C.rnd() - 0.5) * 40) * C.s, amp = (o.amp || 9) * C.s, fq = 2.2 + C.rnd() * 1.4;
  C.vfx.strip({ segs: 22, life, delay: o.delay || 0, row: o.row != null ? o.row : R.smokeWarm, flags: FLOW, heatOff: o.heat != null ? o.heat : 0.1, noiseK: 0.35, scroll: 0.6, a: o.a != null ? o.a : 0.8,
    fi: 0.3, fo: 0.7, es: 0.3, e1: 1.05, tag: 'smoke', seed: C.rnd(), fam: 'RING',
    path: (s, age, u, out) => { const g = 1 - Math.pow(1 - u, 2.2), h = H * (0.45 + 0.55 * g); out.x = x + lean * s * g + Math.sin(ph + s * fq * 2 + age * 2.4) * amp * s * (0.4 + g); out.y = y - s * h - H * 0.5 * u; return true; },
    width: (s) => W * Math.pow(Math.sin(PI * Math.min(1, s * 0.96 + 0.02)), 0.6) });
}
/** 子弹 v3（仍守"像子弹不像激光"）：亮芯弹头（带一点光晕）+ 收尖的火焰飘带尾（≤ 84 设计 px，尾段轻摆）。 */
function bullet3(C, x0, y0, x1, y1, o) {
  o = o || {};
  const sz = (o.size || 1) * C.s, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, an = Math.atan2(dy, dx);
  const dur = Math.max(0.05, o.dur || C.lead || flightOf(x0, y0, x1, y1)), delay = o.delay || 0;
  const tailMax = Math.min(84 * C.s, L * 0.55), nx = -uy, ny = ux, wob = (o.wob != null ? o.wob : 2.4) * sz, ph = C.rnd() * TAU;
  const head = (u, out) => { out.x = x0 + dx * u; out.y = y0 + dy * u; };
  glow(C, 0, 0, 20 * sz, { path: head, life: dur, a: 0.4, emit: true, fo: 1, k0: 1 });
  C.vfx.strip({ segs: 14, life: dur + 0.05, delay, row: o.row != null ? o.row : R.fire, flags: FLOW | E1, heatOff: 0.1, noiseK: 0.3, scroll: 3, fo: 0.9, es: 0.55, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (s, age, u, out) => {
      const hu = Math.min(1, age / dur), hx = L * hu, tl = Math.min(tailMax, hx); if (tl < 1) return false;
      const d = hx - tl + tl * s - 6 * sz, wv = Math.sin(ph + d * 0.085 - age * 46) * wob * (1 - s);
      out.x = x0 + ux * d + nx * wv; out.y = y0 + uy * d + ny * wv; return true;
    },
    width: (s) => 5.2 * sz * Math.pow(s, 0.8) * Math.min(1, (1 - s) * 9 + 0.45) });
  sp(C, { cell: 'bullet', path: head, life: dur, delay, s: 12 * sz, sy: 0.7, rot: an, row: R.fire, flags: FLOW | E2, heatOff: 0.45, heatK: 0.8, noiseK: 0.05, outline: 1.2, core: 1.6, fi: 0, fo: 1, tag: 'core', seed: C.rnd() });
}

/* ───────── 母题（精修版） ───────── */
/** 预兆 · 枪口蓄光（出牌那一刻，跟着举枪的枪口走）：一道细环往枪口收 + 枪口"叮"的一颗星形闪光。 */
function charge3(C, o) {
  o = o || {};
  const s = C.s, dur = o.dur || 0.16, row = o.row != null ? o.row : R.fire, M0 = live(C, C.srcRef, 'muzzle', C.mz || C.src), P = (u, out) => { M0(out); };
  ring(C, 0, 0, 34 * s, 6 * s, { path: P, life: dur, sp: 1.6, th: 0.5, fi: 0.2, es: 0.95, row });
  sp(C, { cell: 'glint', path: P, life: dur + 0.1, delay: dur * 0.45, s: 6 * s, s1: 22 * s, sp: 5, rot: 0.3, row, flags: FLOW | E2, heatOff: 0.35, noiseK: 0.05, outline: 0.8, core: 1.4, e1: 1.05, es: 0.5, fi: 0, fo: 0.9, tag: 'shape', seed: C.rnd() });
  glow(C, 0, 0, 26 * s, { path: P, life: dur + 0.12, a: 0.36, emit: true, fi: 0.3, fo: 0.6, row });
}
/** 枪口焰：第 0 帧白芯 + 三叉枪口焰（形内流动、受光边、细描边）+ 柔光斑 + 前向条状火花 + 一缕枪烟；一盏短点光照亮菲尔自己。a = { size, ring }。 */
function muzzle3(C, a) {
  a = a || {};
  const m = C.mz, an = Math.atan2(C.at.y - m.y, C.at.x - m.x), s = C.s, k = (a.size || 1) * (1 + 0.1 * C.ord) * s, ux = Math.cos(an), uy = Math.sin(an);
  glow(C, m.x + ux * 14 * k, m.y + uy * 14 * k, 46 * k, { life: 0.16, a: 0.36, emit: true });
  sp(C, { cell: 'muzzle', x: m.x + ux * 22 * k, y: m.y + uy * 22 * k, s: 34 * k, s1: 46 * k, sp: 8, rot: an, life: 0.12, row: R.fire, flags: MAIN | E1, heatOff: 0.12, noiseK: 0.3, nScroll: 4,
    outline: 1.2, core: 3, e1: 1.05, es: 0.35, fi: 0, fo: 0.95, tag: 'core', seed: C.rnd() });
  core(C, m.x + ux * 8 * k, m.y + uy * 8 * k, 10 * k, { life: 0.06 });
  if (a.ring) ring(C, m.x + ux * 10 * k, m.y + uy * 10 * k, 10 * k, 40 * k, { life: 0.15 });
  streaks(C, m.x, m.y, 3 + C.ord, an, 0.32, { s: 6, sp0: 500, sp1: 1000, life: 0.2, gy: 120 });
  if (C.ord >= 1) wisp(C, m.x + ux * 10 * k, m.y + uy * 10 * k - 2, { h: 44 + 12 * C.ord, w: 3.6 + C.ord, life: 0.6, delay: 0.07, a: 0.7 });   // 枪烟、余烬这类余韵罕见起才有：普通档干净利落（分档口径不变）
  C.hostLight(m.x - ux * 26 * s, m.y, C.pal.fire2, (a.light != null ? a.light : 0.9) * (a.size || 1), 190, 150, C.srcFoot.y);
}
/** 火焰命中：第 0 帧白芯 + 定向冲击星（主形）+ 细环 + 柔光斑 / 地面光斑 + 1–2 根往上窜的程序火舌（中件）+ 反溅的条状火花、上飘余烬（小件）；敌人剪影描边亮一下。a = { size, lite, jitter }。 */
function hit3(C, a) {
  a = a || {};
  const k = a.size || 1, s = C.s * k, jx = a.jitter ? (C.rnd() - 0.5) * 2 * a.jitter * C.s : 0, jy = a.jitter ? (C.rnd() - 0.5) * 1.4 * a.jitter * C.s : 0;
  const x = C.at.x + jx, y = C.at.y + jy, f = C.atFoot, an = C.mz ? Math.atan2(C.at.y - C.mz.y, C.at.x - C.mz.x) : (C.face > 0 ? 0 : PI);
  if (!a.lite) glow(C, f.x, f.y, 120 * s, { sy: 0.26, life: 0.34, a: 0.3, layer: 'under', fo: 0.2 });
  glow(C, x, y, 78 * s, { life: 0.2, a: 0.3, emit: true });
  under(C, x, y, 70 * s, { a: a.lite ? 0.2 : 0.3 });
  sp(C, { cell: 'burstDir', x, y, s: 54 * s, s1: 76 * s, sp: 8, rot: an + (a.jitter ? (C.rnd() - 0.5) * 0.7 : 0), life: 0.17, row: R.fire, flags: MAIN | RAD | E1, heatOff: -0.04, heatK: 0.95, noiseK: 0.34, nScroll: 2.5,
    outline: 1.8, core: 2.5, e1: 1.05, es: 0.38, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 15 * s, { life: 0.07 });
  if (!a.lite) ring(C, x, y, 30 * s, 96 * s, { life: 0.24 });
  tongue(C, x - 10 * s, y + 4 * s, -PI / 2 - 0.25, 54 * s, { life: 0.4, delay: 0.02 });
  if (!a.lite) tongue(C, x + 12 * s, y + 8 * s, -PI / 2 + 0.35, 36 * s, { life: 0.34, delay: 0.05 });
  streaks(C, x, y, a.lite ? 3 : 5, an + PI, 1.15, { s: 6.5, sp0: 420, sp1: 980, life: 0.3 });
  if (C.ord >= 1) embers(C, x, y, (a.lite ? 1 : 2) + C.ord, { delay: 0.1, life: 0.8 });
  if (C.ref) C.vfx.rim(C.ref, 0.75);
}
/** 花瓣（罕见起）：每段命中迸出两三片，1 大 2 小；先被推出去，再左右飘着往下落。 */
function petals3(C, a) {
  a = a || {};
  if (C.ord < 1 && !a.always) return;
  const N = C.n(a.n || 2), x0 = C.at.x, y0 = C.at.y, big0 = a.big || 1;
  for (let i = 0; i < N; i++) {
    const an = C.rnd() * TAU, v = lerp(140, 300, C.rnd()) * C.s, vx = Math.cos(an) * v, vy = Math.sin(an) * v - 60, kk = 4, life = lerp(0.6, 0.85, C.rnd());
    const amp = lerp(8, 16, C.rnd()) * C.s, fq = lerp(5, 8, C.rnd()), ph = C.rnd() * TAU, big = big0 * (i === 0 ? 1.35 : C.rnd() < 0.5 ? 1 : 0.75);
    sp(C, { cell: 'petal', life, delay: (a.delay || 0) + 0.02 * i, s: 9 * C.s * big, s1: 13 * C.s * big, sp: 3, rot: an + PI / 2, vrot: (C.rnd() - 0.5) * 9, row: R.rose, flags: MAIN | (a.emit ? E1 : 0), heatOff: -0.16, heatK: 1.0, noiseK: 0.2,
      outline: 1.1, core: 0, e1: 1.05, es: 0.55, fi: 0, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const t = u * life, f = (1 - Math.exp(-kk * t)) / kk; out.x = x0 + vx * f + Math.sin(ph + t * fq) * amp * Math.min(1, t * 2.5); out.y = y0 + vy * f + 90 * t * t; } });
  }
}
/** 玫瑰火（收尾）：三圈花瓣逐层绽开——内圈先开、外圈后开，整朵慢转，停一拍后花瓣从尖端被吃掉、往外飘散；花心一朵小玫瑰。
 *  周围只留：一道细环、几条火花、几粒余烬、两缕烟（稀疏小件）。 */
const ROSE_RINGS = [{ n: 9, r: 60, sz: 34, d: 0.07, heat: -0.2, off: 0.2 }, { n: 7, r: 40, sz: 28, d: 0.035, heat: -0.1, off: 0.7 }, { n: 5, r: 21, sz: 21, d: 0, heat: 0.02, off: 0 }];
function rose3(C, a) {
  a = a || {};
  const k = (a.size || 1) * (0.92 + 0.12 * C.ord), s = C.s * k, x = C.at.x, y = C.at.y - 6 * C.s, f = C.atFoot, LIFE = 0.8, SPIN = 0.55;
  glow(C, f.x, f.y, 160 * s, { sy: 0.26, life: 0.6, a: 0.3, layer: 'under', row: R.rose });
  glow(C, x, y, 120 * s, { life: 0.45, a: 0.28, emit: true, row: R.rose, fo: 0.3 });
  under(C, x, y, 120 * s, { a: 0.34, life: 0.75, fo: 0.55 });
  for (const g of ROSE_RINGS) {
    for (let i = 0; i < g.n; i++) {
      const a0 = (i / g.n) * TAU + g.off, rr = g.r * s, inner = g.d === 0;
      sp(C, { cell: 'petal', life: LIFE, delay: g.d, s: g.sz * s * 0.55, s1: g.sz * s, sp: 9, rot: a0 + PI / 2, vrot: SPIN / LIFE, row: R.rose, flags: MAIN | (inner ? E1 : 0), heatOff: g.heat, heatK: 1.0, noiseK: 0.2,
        outline: 1.6, core: 0, e1: 1.05, es: 0.62, fi: 0, fo: 0.95, tag: 'shape', seed: C.rnd(),
        path: (u, out) => { const op = 1 - Math.pow(1 - u, 14), late = Math.max(0, (u - 0.6) / 0.4), ang = a0 + SPIN * u, R1 = rr * (0.15 + 0.85 * op) + late * late * 26 * s; out.x = x + Math.cos(ang) * R1; out.y = y + Math.sin(ang) * R1 * 0.94 + late * late * 16 * s; } });
    }
  }
  sp(C, { cell: 'rose', x, y, s: 12 * s, s1: 24 * s, sp: 9, rot: -0.6, vrot: SPIN / LIFE * 1.6, life: LIFE * 0.94, row: R.rose, flags: MAIN | E1, heatOff: 0.22, noiseK: 0.1, outline: 1.2, core: 0, e1: 1.05, es: 0.66, fi: 0, fo: 0.95, tag: 'shape', seed: C.rnd() });
  core(C, x, y, 18 * s, { life: 0.07, row: R.rose });
  ring(C, x, y, 26 * s, 140 * s, { life: 0.3, row: R.rose });
  streaks(C, x, y, 5, 0, PI, { s: 7, sp0: 520, sp1: 1100, life: 0.32, row: R.rose, r0: 30 * k });
  embers(C, x, y, 4, { delay: 0.2, life: 1.0, r: 40 * k, sp0: 80, sp1: 260, half: 1.5 });
  wisp(C, x - 34 * s, y - 20 * s, { h: 90, w: 5.5, life: 0.9, delay: 0.36 });
  wisp(C, x + 30 * s, y - 28 * s, { h: 70, w: 4.5, life: 0.8, delay: 0.44 });
  C.light(x, y, C.pal.fire3, 0.9 + 0.2 * C.ord, 240 + 40 * C.ord, 380);
  if (C.ref) C.vfx.rim(C.ref, 1);
}
/** 引燃（灼烧附上的那一下）：身体下缘窜起两根程序火舌（不再是一圈五片小火苗）；演员着色器的引燃脉冲照旧。 */
function ignite3(C) {
  if (C.ref) C.vfx.ignite(C.ref);
  const x = C.at.x, y = C.at.y, s = C.s;
  for (let i = 0; i < 2; i++) tongue(C, x + (C.rnd() - 0.5) * 96 * s, y + (44 + C.rnd() * 18) * s, -PI / 2 + (C.rnd() - 0.5) * 0.4, (30 + C.rnd() * 18) * s, { life: 0.36, delay: 0.03 + i * 0.05, emit: i === 0 });
}
/** 焰心（蓄势，跟着枪口走）：两道细环往里收 → 焰心长大（形内有火在流）+ 光斑渐亮 + 光丝吸入；一盏点光渐亮照着菲尔。 */
function heart3(C) {
  const s = C.s, dur = 0.42, M0 = live(C, C.srcRef, 'muzzle', C.mz || C.src), an = Math.atan2(C.at.y - C.mz.y, C.at.x - C.mz.x), ox = Math.cos(an) * 30 * s, oy = Math.sin(an) * 30 * s;
  const P = (u, out) => { M0(out); out.x += ox; out.y += oy; };
  glow(C, 0, 0, 56 * s, { path: P, life: dur, a: 0.38, emit: true, fi: 0.5, fo: 0.92, k0: 0.4, sp: 1.5 });
  for (const d of [0, 0.16]) ring(C, 0, 0, 88 * s, 12 * s, { path: P, life: 0.24, delay: d, sp: 1.5, th: 0.4, fi: 0.25, es: 0.95 });
  sp(C, { cell: 'heart', path: P, life: dur, s: 5 * s, s1: 25 * s, sp: 1.8, row: R.fire, flags: MAIN | E2, heatOff: 0.15, noiseK: 0.3, nScroll: 1.2, warp: 0.03, outline: 1.3, core: 2.4, e1: 1.05, es: 0.9, fi: 0, fo: 1, tag: 'core', seed: C.rnd() });
  const n = C.n(4);
  for (let i = 0; i < n; i++) {
    const a2 = C.rnd() * TAU, d = (64 + C.rnd() * 40) * s;
    sp(C, { cell: 'tear', life: 0.2, delay: C.rnd() * 0.2, s: 9 * s, s1: 4 * s, sy: 0.8, align: true, row: R.fire, flags: F.CEL2 | E1, heatOff: 0.3, outline: 0.8, core: 1, fi: 0.2, fo: 1, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { P(u, out); const r = d * (1 - u) * (1 - u); out.x += Math.cos(a2) * r; out.y += Math.sin(a2) * r; } });
  }
  C.vfx.emit({ delay: 0.2, dur: 0.0001, tick() { const m = M0({ x: 0, y: 0 }); C.hostLight(m.x, m.y, C.pal.fire2, 1.1, 220, 260, C.srcFoot.y); return false; } });
}
/** 焰心弹：大一号的亮芯弹头 + 飘带尾；落点前 0.07 秒目标处"一收"（暗托 + 细环 + 光丝往命中点收），给爆破让出一拍。 */
function heartShot3(C) {
  bullet3(C, C.mz.x, C.mz.y, C.at.x, C.at.y, { size: 1.6, wob: 4 });
  const s = C.s, x = C.at.x, y = C.at.y - 8 * s, lead = C.lead || 0.08, d0 = Math.max(0, lead - 0.07), T0 = Math.min(0.07, lead);
  glow(C, x, y, 80 * s, { row: R.ink, a: 0.3, add: 0, life: T0, delay: d0, fi: 0.3, fo: 1, k0: 1.2, sp: 1.3, layer: 'low' });
  ring(C, x, y, 110 * s, 16 * s, { life: T0, delay: d0, sp: 1.3, th: 0.4, fi: 0.3, es: 0.98 });
  const n = C.n(3);
  for (let i = 0; i < n; i++) {
    const a2 = (i / n) * TAU + C.rnd(), d = (110 + C.rnd() * 30) * s;
    sp(C, { cell: 'tear', life: T0, delay: d0, s: 12 * s, s1: 5 * s, sy: 0.8, align: true, row: R.fire, flags: F.CEL2 | E1, heatOff: 0.3, outline: 0.8, core: 1, fi: 0.3, fo: 1, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const r = d * (1 - u) * (1 - u) + 14 * s; out.x = x + Math.cos(a2) * r; out.y = y + Math.sin(a2) * r; } });
  }
}
/** 爆破：冲击（白芯 + 八向冲击星，顿帧定在这一帧）→ 爆团（形内往外翻滚、边缘被吃出亮边）压在一团暖烟上 → 细环 + 地面环 + 扭曲 →
 *  七根程序火舌往外窜（三档长短，偏上半圈）→ 条状火花、余烬、三缕烟丝、热浪、地面焦裂；柔光斑 + 地面光斑 + 点光 + 敌人描边。 */
const BLAST_TONGUES = [[-1.57, 96], [-2.42, 70], [-0.72, 74], [-3.0, 48], [-0.12, 50], [-1.98, 44], [-1.14, 40]];
function blast3(C, a) {
  a = a || {};
  const k = a.size || 1, s = C.s * k, x = C.at.x, y = C.at.y - 8 * C.s, f = C.atFoot;
  glow(C, f.x, f.y, 240 * s, { sy: 0.26, life: 0.7, a: 0.34, layer: 'under', fo: 0.25 });
  glow(C, x, y, 170 * s, { life: 0.36, a: 0.32, emit: true, fo: 0.2 });
  under(C, x, y, 150 * s, { a: 0.34, life: 0.5 });
  for (let i = 0; i < 3; i++) {
    const an = -PI / 2 + (i - 1) * 1.5 + (C.rnd() - 0.5) * 0.4;
    sp(C, { cell: 'puff' + (i % 2), x: x + Math.cos(an) * 40 * s, y: y + Math.sin(an) * 30 * s - 10 * s, vx: Math.cos(an) * 60 * s, vy: Math.sin(an) * 30 * s - 70 * s, k: 1.5, s: 40 * s, s1: 66 * s, sp: 4, life: 0.85, a: 0.9, delay: 0.06 + i * 0.03,
      rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 0.8, row: R.smokeWarm, flags: MAIN | RAD, heatOff: -0.05, noiseK: 0.35, nScroll: 0.5, warp: 0.05, outline: 1.2, core: 0, e1: 1.05, es: 0.35, fi: 0.1, fo: 0.95,
      hold: HOLD, layer: 'low', tag: 'smoke', seed: C.rnd() });
  }
  sp(C, { cell: 'burst8', x, y, s: 118 * s, s1: 170 * s, sp: 7, rot: C.rnd() * TAU, life: 0.16, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.02, noiseK: 0.3, nScroll: 3, outline: 1.8, core: 2.5, e1: 1.05, es: 0.3,
    fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'blast', x, y, s: 92 * s, s1: 128 * s, sp: 7, life: 0.58, rot: C.rnd() * 0.4, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.2, heatK: 1.0, noiseK: 0.5, nScroll: 0.9, warp: 0.05,
    outline: 1.8, core: 3, edge: 3, e1: 1.05, es: 0.36, fi: 0, fo: 0.97, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 34 * s, { life: 0.09, k1: 0.3 });
  ring(C, x, y, 40 * s, 215 * s, { life: 0.32, th: 0.3 });
  ring(C, f.x, f.y, 50 * s, 235 * s, { life: 0.3, sy: 0.28, th: 0.28, layer: 'under', delay: 0.02, es: 0.2 });
  C.vfx.distort({ x, y, r0: 44 * s, r1: 240 * s, w: 0.1, strength: 12, life: 0.34 });
  BLAST_TONGUES.forEach(([ang, len], i) => {
    const a1 = ang + (C.rnd() - 0.5) * 0.25;
    tongue(C, x + Math.cos(a1) * 34 * s, y + Math.sin(a1) * 30 * s, a1, len * s * (1 + 0.06 * C.ord), { life: 0.42 + 0.14 * (len / 96), delay: 0.03 + i * 0.008, drift: 26 * s, sp: 5 });
  });
  streaks(C, x, y, 6, 0, PI, { s: 8, sp0: 600, sp1: 1400, life: 0.36, k: 7, r0: 30 * k });
  embers(C, x, y, 5, { delay: 0.16, life: 1.1, sp0: 120, sp1: 380, r: 30 * k, half: 1.5 });
  for (let i = 0; i < 3; i++) wisp(C, x + (i - 1) * 42 * s, y - 20 * s, { h: 110, w: 7, life: 1.0, delay: 0.3 + i * 0.08 });
  C.vfx.distort({ kind: 'haze', x, y: y - 60 * s, r0: 120 * s, r1: 150 * s, strength: 5, life: 0.9, delay: 0.2, sy: 1.2 });
  KIT.decal(C, 'crack', f.x, f.y, 150 * k, { row: R.ember, life: 1.2 });
  C.light(x, y, C.th.glow, 1.3, 320, 460);
  if (C.ref) C.vfx.rim(C.ref, 1);
}
/** 焰心爆破的收尾（稀有）：爆完之后几片大火焰花瓣从爆心飘出来（菲尔的玫瑰记号；不再叠一整朵玫瑰，免得和爆团抢）。 */
function afterRose3(C) {
  petals3(C, { always: true, n: 2, big: 1.7, delay: 0.2, emit: true });
}

/* ───────── 复现_v1（特效美术 2026-11-23，照 knowledge/美术风格/方法论_特效精修.md 的流程给露缇亚 / 凛 / 菲尔各精修 2 张；小样 doc/twin-spire/art/特效精修_v3/复现_v1.html） ─────────
 * 露缇亚：坠星重斩 fallingStar（普通）/ 满月斩 fullMoon（稀有）；凛：霜屑连斩 frostFlurry（普通）/ 雪际一线 snowHorizon（稀有）；菲尔：流火弹幕 flowBarrage（罕见）/ 烈阳焚风 sunWind（稀有）。
 * 配方、节拍、音效不动；只按母题名顶替。文档没覆盖、这里补的口径：
 *   ① 近战剑弧（条带）不当主形：剑弧是"动作的轨迹"，按线形中件算（宽 ≤ 0.2 R0、heatOff 比主形低一档、FLOW|RIM 不描边）；主形是落点上的那个"记号"（星芒 / 冰棱迸裂 / 满月）。
 *   ② 冰（凛）：不发光团——不用 EMIT、不铺柔光斑、不用加法；"有光"改成 冷色剪影描边 + 一圈折射扭曲（distort）+ 地面冰裂；FLOW 的噪声量 0.06–0.1、不滚动（冰不流动），靠硬阶 + RIM 读出刻面。
 *   ③ 全体牌一张牌里同名母题会按"每个敌人一次"被调 N 次（final 也是）：一次性的东西（横扫火带、主冲击的环 / 地面光斑）用本牌预算对象上的计数只放一次。
 *   ④ 落点前没有飞行时间的弹幕（aoe 和命中同一刻结算）：第一发画成"已经落地的拖尾"（条带头在目标、尾从天上往下被吃掉），后几发再真的飞，补成连击。 */
const ICE = { flags: FLOW | RIM, noiseK: 0.08, nScroll: 0, heatK: 1.1 };
/** 本牌只放一次（全体牌同名母题会被每个敌人各调一次）：返回这是第几次（0 起）。 */
function once(C, key) { const B = C.budget; if (!B) return 0; const k = '_r3_' + key, n = B[k] | 0; B[k] = n + 1; return n; }
/** 解析弧（同 vfx_motifs arcPath，文件内私有，复制一份）：头在 reveal 寿命内扫过去，尾长 tail。 */
function arcP(cx, cy, r, a0, sw, o) {
  const sy = o.sy || 1, rot = o.rot || 0, reveal = o.reveal || 0.2, tail = o.tail != null ? o.tail : 0.9, cs = Math.cos(rot), sn = Math.sin(rot);
  return (s, age, u, out) => {
    const h = 1 - Math.pow(1 - Math.min(1, u / reveal), 3);
    if (h <= 0.001) return false;
    const t0 = Math.max(0, h - tail), f = t0 + (h - t0) * s, a = a0 + sw * f, lx = Math.cos(a) * r, ly = Math.sin(a) * r * sy;
    out.x = cx + lx * cs - ly * sn; out.y = cy + lx * sn + ly * cs; return true;
  };
}
const bladeW3 = (W, hb) => (s) => W * Math.pow(Math.sin(PI * Math.min(1, s)), 0.7) * ((1 - hb) + hb * s);
/** 剑弧 v3（线形中件）：FLOW + RIM 的一道收尖条带；ice = 冰（不自发光、噪声不滚）。g = { cx, cy, r, a0, sw, rot, sy, W, life, reveal, delay, row, heat }。 */
function arc3(C, g) {
  const ice = !!g.ice;
  C.vfx.strip({ segs: 40, life: g.life || 0.3, delay: g.delay || 0, row: g.row != null ? g.row : R.star, flags: FLOW | RIM | (ice || g.emit === false ? 0 : E1),
    heatOff: g.heat != null ? g.heat : -0.05, heatK: ice ? 1.1 : 1, noiseK: ice ? 0.06 : 0.25, scroll: ice ? 0 : 2.2, es: 0.4, e1: 1.05, fo: 0.92, tag: 'core', seed: C.rnd(),
    path: arcP(g.cx, g.cy, g.r * C.s, g.a0, g.sw, g), width: bladeW3(g.W * C.s, 0.7) });
}
/** 剑尖蓄光（近战牌的预兆，跟着剑尖走）：一道细环往剑尖收 + 剑尖一颗星芒 / 霜晶；星辉有小光斑 + 点光，冰没有光斑。o = { row, cell, ice, dur, big }。 */
function swordCharge3(C, o) {
  o = o || {};
  if (!C.srcRef) return;
  const s = C.s, dur = o.dur || 0.26, row = o.row != null ? o.row : R.star, ice = !!o.ice, k = o.big ? 1.3 : 1;
  const T0 = live(C, C.srcRef, 'tip', { x: C.src.x + 60 * C.face, y: C.src.y + 40 }), P = (u, out) => { T0(out); };
  ring(C, 0, 0, 40 * s * k, 6 * s, { path: P, life: dur, sp: 1.6, th: 0.45, fi: 0.2, es: 0.95, row, emit: !ice });
  sp(C, { cell: o.cell || 'glint', path: P, life: dur + 0.2, delay: dur * 0.45, s: 6 * s * k, s1: 20 * s * k, sp: 5, rot: ice ? 0.26 : 0.12, vrot: ice ? 1.2 : 0, row, flags: ice ? ICE.flags : FLOW | E2,
    heatOff: ice ? 0.15 : 0.35, heatK: ice ? 1.1 : 1, noiseK: ice ? 0.06 : 0.05, outline: 1, core: ice ? 0.8 : 1.4, e1: 1.05, es: 0.5, fi: 0, fo: 0.9, tag: 'shape', seed: C.rnd() });
  if (!ice) glow(C, 0, 0, 22 * s * k, { path: P, life: dur + 0.1, a: 0.32, emit: true, fi: 0.3, fo: 0.6, row });
  const c = ice ? C.pal.ice2 || C.th.glow : C.pal.star2 || C.th.glow;
  C.vfx.emit({ delay: dur * 0.45, dur: 0.0001, tick() { const m = T0({ x: 0, y: 0 }); C.hostLight(m.x, m.y, c, ice ? 0.6 : 0.8, 160, 200, C.srcFoot.y); return false; } });
}
/** 冰的"光与托"（stack3 的冰版）：暗托 1.3 R0 →【主形】→ 白芯 0.2 R0（霜白）→ 一道细霜环 + 一圈折射扭曲（冰会折射，不发光）→ 地面冰裂；敌人剪影描边亮一下（冷）。 */
function stackIce(C, x, y, R0, o) {
  o = o || {};
  const f = C.atFoot;
  under(C, x, y, 1.3 * R0, { a: o.lite ? 0.2 : 0.3, life: 0.3 });
  if (o.main) o.main();
  core(C, x, y, 0.2 * R0, { life: 0.06, row: R.iceLt });
  if (!o.lite) {
    ring(C, x, y, 0.5 * R0, 1.7 * R0, { life: 0.24, row: R.iceLt, emit: false, th: 0.26, heat: 0.4 });
    C.vfx.distort({ x, y, r0: 0.4 * R0, r1: 2.2 * R0, w: 0.1, strength: 9, life: 0.3 });
    KIT.decal(C, 'crack', f.x + 6 * C.face * C.s, f.y, 1.3 * R0 / C.s, { row: R.iceLt, life: C.ord >= 1 ? 0.8 : 0.4 });   // 普通档 0.4 s：清场 ≤ 0.5 s
  }
  if (C.ref) C.vfx.rim(C.ref, o.lite ? 0.6 : 0.85);
}
/** 冰屑（v3）：冰棱碎片三档尺寸、尖朝飞行方向、阻力 + 重力（不发光、细描边）。 */
function chips(C, x, y, n, ang, half, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = ang + (C.rnd() * 2 - 1) * half, cls = i % 5 === 0 ? 1.6 : i % 2 ? 1 : 0.66, v = lerp(o.sp0 || 260, o.sp1 || 620, C.rnd()) * C.s * (0.8 + 0.25 * cls);
    sp(C, { cell: 'icicle', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: 5, gy: o.gy != null ? o.gy : 900, life: (o.life || 0.42) * lerp(0.8, 1.2, C.rnd()), delay: (o.delay || 0) + C.rnd() * 0.03,
      s: (o.s || 7) * C.s * cls, sy: 0.8, align: true, row: R.ice, flags: ICE.flags, heatOff: 0.12, heatK: 1.1, noiseK: 0.06, outline: 0.8, core: 0, e1: 1.05, es: 0.55, fi: 0, fo: 0.75, tag: 'spark', seed: C.rnd() });
  }
}
/** 星屑上飘（v3，星辉版余烬）：先被推开再上飘、左右摆、越飘越小。 */
function drift3(C, x, y, n, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = -PI / 2 + (C.rnd() * 2 - 1) * 1.4, v0 = lerp(60, 220, C.rnd()) * C.s, vx = Math.cos(a) * v0, vy = Math.sin(a) * v0, kk = 3.2, life = (o.life || 0.8) * lerp(0.75, 1.25, C.rnd());
    const up = lerp(30, 80, C.rnd()) * C.s, amp = lerp(4, 10, C.rnd()) * C.s, fq = lerp(5, 9, C.rnd()), ph = C.rnd() * TAU, rr = (o.r || 20) * C.s;
    const x0 = x + (C.rnd() - 0.5) * 2 * rr, y0 = y + (C.rnd() - 0.5) * rr, s0 = (o.s || 6) * C.s * lerp(0.6, 1.4, C.rnd());
    sp(C, { cell: o.cell || 'glint', life, delay: (o.delay || 0) + C.rnd() * 0.12, s: s0, s1: 1.6 * C.s, sp: 1.2, rot: 0, row: o.row != null ? o.row : R.star, flags: F.CEL2 | (o.emit === false ? 0 : E1), heatOff: 0.3,
      outline: 0.7, core: 0.6, fi: 0.05, fo: 0.6, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const t = u * life, f = (1 - Math.exp(-kk * t)) / kk; out.x = x0 + vx * f + Math.sin(ph + t * fq) * amp * Math.min(1, t * 3); out.y = y0 + vy * f - up * t * (0.3 + t); } });
  }
}
/** 已经落地的拖尾（落点没有飞行时间的弹幕 / 坠星用）：条带头在落点，尾从 (x0, y0) 方向往落点被吃掉；第 0 帧就是完整一道。 */
function landedTrail(C, x0, y0, x1, y1, o) {
  o = o || {};
  const L0 = Math.hypot(x1 - x0, y1 - y0) || 1, k = Math.min(1, (o.max || 110) * C.s / L0);   // 拖尾 ≤ 110 设计 px：再长就读成激光（坑_特效 VX11，第一轮实拍就踩了）
  x0 = x1 - (x1 - x0) * k; y0 = y1 - (y1 - y0) * k;
  const life = o.life || 0.16, W = (o.W || 6) * C.s, dx = x1 - x0, dy = y1 - y0;
  C.vfx.strip({ segs: 16, life, delay: o.delay || 0, row: o.row != null ? o.row : R.fire, flags: FLOW | (o.emit === false ? 0 : E1), heatOff: o.heat != null ? o.heat : 0.05, noiseK: o.noiseK != null ? o.noiseK : 0.3, scroll: o.scroll != null ? o.scroll : 3,
    fo: 0.9, es: 0.5, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (s, age, u, out) => { const t0 = Math.pow(u, 0.7) * 0.96, f = t0 + (1 - t0) * s; if (1 - t0 < 0.02) return false; out.x = x0 + dx * f; out.y = y0 + dy * f; return true; },
    width: (s) => W * Math.pow(s, 0.9) * Math.min(1, (1 - s) * 14 + 0.3) });
}

/* —— 露缇亚 · 坠星重斩（普通）：坠星落地的星芒是主形（R0 58），剑弧是线形中件 —— */
/** 坠星（冲击拍）：一道收尖的星辉拖尾已经落到目标（第 0 帧完整、从天上往下被吃掉）→ 落点四角星芒（主形，FLOW|RIM|RADIAL）+ 光与托 + 反溅星屑条。 */
function meteor3(C, a) {
  a = a || {};
  const s = C.s * (a.size || 1), x = C.at.x, y = C.at.y - 10 * C.s, R0 = (a.R0 || 66) * s, row = R.star;
  landedTrail(C, x - 150 * C.face + 60, y - 300 * C.s, x, y, { W: 12 * (a.size || 1), life: 0.18, row, heat: 0.08, max: 150 });
  stack3(C, x, y, R0, { row, life: 0.2, main() {
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: 0.1, life: 0.22, row, flags: MAIN | RAD | E1, heatOff: -0.06, heatK: 0.95, noiseK: 0.3, nScroll: 2.2,
      outline: 1.8, core: 2.2, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.4, s1: R0 / 0.74 * 0.55, sp: 8, rot: 0.1 + PI / 4, life: 0.18, row, flags: MAIN | RAD | E1, heatOff: 0.06, heatK: 0.95, noiseK: 0.3, nScroll: 2.2,
      outline: 1.4, core: 1.6, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });   // 同一个主形的第二层：转 45° 的小星芒，拼成八芒（同心，不算第二个主形）
  } });
  streaks(C, x, y, 5, C.face > 0 ? 0.35 : PI - 0.35, 1.0, { s: 6, sp0: 420, sp1: 950, life: 0.28, row, delay: 0.02 });
  if (C.ord >= 1) drift3(C, x, y, 2 + C.ord, { delay: 0.1 });
}
/** 坠星重斩的剑弧（线形中件）：一道细的 FLOW 弧，晚 20 ms、比主形暗一档。 */
function slash3(C, a) {
  const k = (a && a.size) || 1, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x - 10, cy: y - 8, r: 92 * k, a0: -2.7, sw: 2.55, rot: -0.3, sy: 0.62, W: 9 * Math.min(1.15, k), life: 0.28, delay: 0.02, row: R.star, heat: -0.12 });
}

/* —— 露缇亚 · 满月斩（稀有）：每段 = 细月牙弧 + 小星芒（lite）；收尾的满月是主形（R0 111），从 72% 升起、带形内流动与受光边 —— */
function crescent3(C, a) {
  const alt = (C.hit | 0) % 2 ? -1 : 1, R1 = (100 + 10 * C.ord) * ((a && a.size) || 1), x = C.at.x, y = C.at.y - 6, s = C.s;
  arc3(C, { cx: x, cy: y, r: R1, a0: alt > 0 ? 3.35 : -0.2, sw: alt > 0 ? 3.1 : -3.1, rot: alt * -0.5, sy: 0.8, W: 11, life: 0.32, reveal: 0.22, row: R.star, heat: -0.06 });
  if (C.ord >= 1) arc3(C, { cx: x, cy: y, r: R1 * 1.16, a0: alt > 0 ? 3.35 : -0.2, sw: alt > 0 ? 3.1 : -3.1, rot: alt * -0.5, sy: 0.8, W: 3, life: 0.34, delay: 0.04, reveal: 0.22, row: R.thread, heat: 0.1, emit: false });
  const R0 = 26 * s, hx = x + (C.rnd() - 0.5) * 16 * s, hy = y + (C.rnd() - 0.5) * 10 * s;   // 每段的小命中（lite：无环、无地面光斑、暗托 0.2）
  glow(C, hx, hy, 1.5 * R0, { life: 0.16, a: 0.28, emit: true, row: R.star });
  under(C, hx, hy, 1.4 * R0, { a: 0.2 });
  sp(C, { cell: 'glint', x: hx, y: hy, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: (C.rnd() - 0.5) * 0.4, life: 0.16, row: R.star, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.3, nScroll: 2.2,
    outline: 1.2, core: 1.6, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, hx, hy, 0.27 * R0, { life: 0.06, row: R.star });
  streaks(C, hx, hy, 3, C.face > 0 ? 0 : PI, 0.9, { s: 5.5, row: R.star, life: 0.24, delay: 0.02 });
  if (C.ref) C.vfx.rim(C.ref, 0.6);
}
function fullMoon3(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 14 * s, f = C.atFoot, R0 = 111 * s, S1 = R0 / 0.74;
  glow(C, f.x, f.y, 2.1 * R0, { sy: 0.26, life: 0.7, a: 0.3, layer: 'under', fo: 0.25, row: R.star });
  sp(C, { cell: 'moon', x: x + 10 * s, y: y - 34 * s, s: S1 * 0.72, s1: S1, sp: 8, life: 0.9, row: R.moon, flags: MAIN | F.DETDARK, heatOff: -0.14, heatK: 1.15, noiseK: 0.25, nScroll: 0.3,
    outline: 1.6, core: 0, e1: 1.05, es: 0.5, fi: 0, fo: 0.96, hold: HOLD, layer: 'under', tag: 'shape', seed: C.rnd() });   // 主形：满月（演员之下，被敌人挡住一块 = 在它身后升起）
  glow(C, x + 10 * s, y - 34 * s, 1.2 * R0, { life: 0.4, a: 0.16, row: R.star, layer: 'under', fo: 0.3 });   // 第一轮 1.5 R0 / 0.26 / 自发光：满月整个洗白、和底色糊在一起（弃 1 又犯）
  under(C, x, C.at.y, 1.0 * R0, { a: 0.26, life: 0.4 });
  core(C, x, C.at.y, 0.27 * R0 * 0.7, { life: 0.08, row: R.star });
  ring(C, x, C.at.y, 0.4 * R0, 1.35 * R0, { life: 0.28, row: R.star, th: 0.26 });   // 第一轮 1.8 R0：环比满月还大，抢了主形
  C.vfx.strip({ segs: 10, life: 0.26, delay: 0.05, row: R.star, flags: FLOW | E2, heatOff: 0.3, noiseK: 0.2, scroll: 4, es: 0.45, e1: 1.05, tag: 'core', seed: C.rnd(),   // 一刀横断（中件，比主形窄得多）
    path: (t, age, u, out) => { const h = Math.min(1, u / 0.22); out.x = x - 175 * s + 350 * s * t * h; out.y = y + (t - 0.5) * 22 * s; return h > 0.01; },
    width: (t) => 6 * s * Math.pow(Math.sin(PI * t), 0.6) });
  streaks(C, x, C.at.y, 6, 0, PI, { s: 7, sp0: 520, sp1: 1200, life: 0.32, row: R.star, delay: 0.05, k: 8 });
  drift3(C, x, C.at.y, 5, { delay: 0.2, life: 1.0, r: 50 });
  wisp(C, x - 40 * s, C.at.y + 10 * s, { h: 70, w: 5, life: 0.8, delay: 0.3, row: R.smoke });
  wisp(C, x + 36 * s, C.at.y + 4 * s, { h: 56, w: 4.5, life: 0.7, delay: 0.38, row: R.smoke });
  KIT.decal(C, 'crack', f.x, f.y, 150, { life: 1.0, row: R.star, delay: 0.034 });
  C.light(x, y, C.th.glow, 1.3, 340, 520);
  if (C.ref) C.vfx.rim(C.ref, 1);
}

/* —— 凛 · 霜屑连斩（普通）：每段一根冰棱尖刺穿过目标（主形 R0 50，FLOW|RIM、不发光），突刺轨迹是线形中件 —— */
function pierceIce3(C, a) {
  const k = (a && a.size) || 1, s = C.s * k, dir = C.face >= 0 ? 1 : -1, alt = (C.hit | 0) % 2 ? -1 : 1;
  const x = C.at.x, y = C.at.y - 4 * C.s + alt * 8 * C.s, an = dir > 0 ? -0.08 * alt : PI + 0.08 * alt, R0 = 68 * s;   // 第二轮 56 → 68：甲兽体型大，56 的冰棱扇在定格图里只有一小簇
  C.vfx.strip({ segs: 12, life: 0.22, row: R.ice, flags: FLOW | RIM, heatOff: -0.05, heatK: 1.1, noiseK: 0.06, scroll: 0, es: 0.4, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'BEAM',   // 突刺轨迹（线形中件）：已经穿过去的一道冰白刃光，从尾往头被吃掉
    path: (t, age, u, out) => { const t0 = Math.pow(u, 0.8); if (1 - t0 < 0.03) return false; const f = t0 + (1 - t0) * t; out.x = x - dir * 150 * s + dir * 220 * s * f; out.y = y + 6 * s - 10 * s * f; return true; },
    width: (t) => 5 * s * Math.pow(t, 0.8) * Math.min(1, (1 - t) * 10 + 0.3) });
  stackIce(C, x, y, R0, { lite: C.hit > 0 && C.hit < C.hits - 1, main() {
    // 主形 = 穿出的冰棱扇（3 根，长 1 / 0.7 / 0.6 R0 × 1.3，从目标的另一侧往前上张开）。第一轮是 1 根横着的冰棱、heatOff 0.06：
    //   ① 淡色落在受击闪白的敌人身上整根看不见（弃 4 的冰版）→ heatOff −0.12、描边 1.8；② 横着的一根和凛的剑重叠，读成剑的一部分 → 挪到目标另一侧、扇开。
    [[0, 1], [-0.5, 0.7], [0.42, 0.6]].forEach(([da, kk], i) => {
      const L = R0 * 1.3 * kk, a2 = an + da * dir - 0.3 * dir, bx = x + dir * 38 * s, S1 = L / 1.5;
      sp(C, { cell: 'icicle', x: bx + Math.cos(a2) * L * 0.42, y: y + Math.sin(a2) * L * 0.42, s: S1 * 0.72, s1: S1, sp: 8, sy: 0.85, rot: a2, life: 0.26 - 0.03 * i, delay: i ? 0.015 : 0, row: R.ice, flags: ICE.flags,
        heatOff: -0.12 + 0.04 * i, heatK: 1.0, noiseK: ICE.noiseK, nScroll: 0, outline: 1.8, core: 0.8, e1: 1.05, es: 0.42, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    });
    sp(C, { cell: 'frost', x, y, s: 10 * s, s1: 18 * s, sp: 6, rot: C.rnd(), life: 0.2, delay: 0.02, row: R.iceLt, flags: ICE.flags, heatOff: 0.2, heatK: 1.1, noiseK: 0.06, outline: 1, core: 0.8, e1: 1.05, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
  } });
  chips(C, x + dir * 10 * C.s, y, 4, dir > 0 ? -0.3 : PI + 0.3, 0.6, { s: 7, sp0: 260, sp1: 560, delay: 0.02, life: 0.32 });   // 普通档清场 ≤ 0.5 s（第一轮 0.42 → 清场 0.57 s）
}

/* —— 凛 · 雪际一线（稀有）：蓄势（剑尖霜晶 + 冰棱吸入）→ 落刃：冰棱迸裂（主形，5 根三档长短的冰棱往上张开，R0 ≈ 70）+ 宽弧（线形中件）→ 收尾：横贯冰线 + 每个敌人脚下冰棱破地 —— */
function frostCharge3(C) {
  const pid = C.pid;
  if (!pid) return;
  const s = C.s, chest = { x: C.src.x, y: C.src.y }, dur = 0.42;
  const H = live(C, pid, 'hand', chest), Tp = live(C, pid, 'tip', { x: chest.x + 60 * C.face, y: chest.y + 40 }), H0 = { x: 0, y: 0 }, T0 = { x: 0, y: 0 };
  const blade = (f, out) => { H(H0); Tp(T0); out.x = H0.x + (T0.x - H0.x) * f; out.y = H0.y + (T0.y - H0.y) * f; return out; };
  C.vfx.strip({ segs: 12, life: dur, row: R.iceLt, flags: FLOW | RIM, heatOff: 0.05, heatK: 1.1, noiseK: 0.06, scroll: 0, es: 0.7, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'ARC',   // 剑身结霜：从剑柄凝到剑尖
    path: (t, age, u, out) => { const hd = Math.min(1, u / 0.5); if (hd < 0.03) return false; blade(0.1 + 0.9 * hd * t, out); return true; },
    width: (t) => 6 * s * Math.pow(Math.sin(PI * t), 0.6) });
  ring(C, 0, 0, 60 * s, 8 * s, { path: (u, out) => Tp(out), life: 0.28, delay: 0.06, sp: 1.5, th: 0.4, fi: 0.2, es: 0.95, row: R.iceLt, emit: false, heat: 0.4 });
  for (let i = 0, n = 3; i < n; i++) {   // 三根冰棱从四周吸向剑身（尖朝剑）
    const f = 0.45 + 0.5 * C.rnd(), an = (i / n) * TAU + C.rnd() * 0.6, d = (70 + C.rnd() * 30) * s;
    sp(C, { cell: 'icicle', life: 0.24, delay: 0.04 + C.rnd() * 0.08, s: 9 * s, s1: 5 * s, sy: 0.8, rot: an + PI, row: R.ice, flags: ICE.flags, heatOff: 0.12, heatK: 1.1, noiseK: 0.06, outline: 0.9, core: 0, fi: 0.15, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { blade(f, out); const kk = (1 - u) * (1 - u); out.x += Math.cos(an) * d * kk; out.y += Math.sin(an) * d * 0.7 * kk; } });
  }
  sp(C, { cell: 'frost', path: (u, out) => Tp(out), life: 0.34, delay: 0.14, s: 10 * s, s1: 34 * s,   /* 第一轮 24：定格图里只有一个小点 */ sp: 5, rot: 0.3, vrot: 0.8, row: R.iceLt, flags: ICE.flags, heatOff: 0.2, heatK: 1.1, noiseK: 0.06,
    outline: 1.2, core: 1, e1: 1.05, es: 0.6, fo: 0.8, tag: 'shape', seed: C.rnd() });   // 剑尖霜晶亮起停住（蓄势的停顿）
  C.vfx.emit({ delay: 0.2, dur: 0.0001, tick() { const m = Tp({ x: 0, y: 0 }); C.hostLight(m.x, m.y, C.pal.ice2 || C.th.glow, 0.7, 180, 240, C.srcFoot.y); return false; } });
}
const ICE_FAN = [[-1.57, 1], [-2.2, 0.8], [-0.95, 0.74], [-2.75, 0.6], [-0.42, 0.56]];   // 冰棱迸裂：角度（往上半圈张开）+ 长度比（三档）
function cleave3(C, a) {
  const sz = (a && a.size) || 1, s = C.s, x = C.at.x, y = C.at.y, d = C.face >= 0 ? 1 : -1, R0 = 70 * s * Math.min(1.2, sz), cx = x + 6 * d * s, cy = y + 14 * s;
  const a0 = d > 0 ? -2.45 : PI + 2.45, sw = d > 0 ? 2.95 : -2.95;
  arc3(C, { cx: x - 6 * d, cy: y - 14, r: 110 * sz, a0, sw, rot: 0, sy: 0.82, W: 14 * sz, life: 0.36, reveal: 0.14, tail: 0.95, row: R.ice, heat: -0.02, ice: true });   // 宽弧（线形中件，宽 14 ≤ 0.2 R0）
  if (C.ord >= 1) arc3(C, { cx: x - 6 * d, cy: y - 14, r: 110 * sz * 1.15, a0, sw, rot: 0, sy: 0.82, W: 3.2 * sz, life: 0.38, delay: 0.03, reveal: 0.14, tail: 0.95, row: R.iceLt, heat: 0.1, ice: true });
  stackIce(C, cx, cy, R0, { main() {
    ICE_FAN.forEach(([ang, k], i) => {
      const L = R0 * 1.25 * k, an = ang + (C.rnd() - 0.5) * 0.12, S1 = L / 1.5;   // icicle 格朝 +x，看得见的长 ≈ 1.5 × 半宽
      sp(C, { cell: 'icicle', x: cx + Math.cos(an) * L * 0.42, y: cy + Math.sin(an) * L * 0.42, s: S1 * 0.72, s1: S1, sp: 8, sy: 0.9, rot: an, life: 0.5 + 0.08 * k, delay: i < 3 ? 0 : 0.03, row: R.ice, flags: ICE.flags,
        heatOff: 0.04 + 0.04 * k, heatK: ICE.heatK, noiseK: ICE.noiseK, nScroll: 0, outline: 1.6, core: 0.8, e1: 1.05, es: 0.45, fi: 0, fo: 0.96, hold: HOLD, tag: 'core', seed: C.rnd() });
    });
    sp(C, { cell: 'frost', x: cx, y: cy, s: 14 * s, s1: 24 * s, sp: 6, rot: C.rnd(), life: 0.24, row: R.iceLt, flags: ICE.flags, heatOff: 0.22, heatK: 1.1, noiseK: 0.06, outline: 1.2, core: 1, e1: 1.05, es: 0.5, fo: 0.9, tag: 'core', seed: C.rnd() });
  } });
  chips(C, cx, cy, 4, -PI / 2 + 0.3 * d, 1.1, { s: 7, sp0: 300, sp1: 720, gy: 1000, life: 0.5, delay: 0.03 });
  wisp(C, C.atFoot.x - 30 * s, C.atFoot.y - 8 * s, { h: 46, w: 6, life: 0.6, delay: 0.16, row: R.smoke, lean: -30, a: 0.6 });
  wisp(C, C.atFoot.x + 34 * s, C.atFoot.y - 6 * s, { h: 38, w: 5, life: 0.55, delay: 0.2, row: R.smoke, lean: 30, a: 0.6 });
  C.light(x, y, C.th.glow, 0.8 + 0.15 * C.ord, 240, 300);
}
function line3(C) {
  const foes = C.foes();
  if (!foes.length || once(C, 'line')) return;
  const s = C.s, d = C.face >= 0 ? 1 : -1;
  let x0 = Infinity, x1 = -Infinity, yy = 0;
  for (const f of foes) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); yy += f.y; }
  yy /= foes.length;
  const xa = d > 0 ? x0 - 160 * s : x1 + 160 * s, xb = d > 0 ? x1 + 160 * s : x0 - 160 * s, life = 0.5, rev = 0.2;
  C.vfx.strip({ segs: 28, life, row: R.iceLt, flags: FLOW | RIM, heatOff: 0.02, heatK: 1.1, noiseK: 0.06, scroll: 0, es: 0.45, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'BEAM',   // 横贯冰线（收尾拍的主形：一道 9 px 的冰白刃线，头先划过去、尾后被吃掉）
    path: (t, age, u, out) => { const h = 1 - Math.pow(1 - Math.min(1, u / rev), 3), tl = u > 0.5 ? Math.pow((u - 0.5) / 0.5, 1.3) * h : 0; if (h - tl < 0.004) return false; out.x = xa + (xb - xa) * (tl + (h - tl) * t); out.y = yy + 6 - 12 * (tl + (h - tl) * t); return true; },
    width: (t) => 9 * s * Math.pow(Math.sin(PI * Math.min(1, t)), 0.5) });
  C.vfx.distort({ x: (xa + xb) / 2, y: yy, r0: 40 * s, r1: Math.abs(xb - xa) * 0.55, w: 0.06, strength: 6, life: 0.36, sy: 0.12 });   // 一道压扁的折射环：冰线经过的地方空气被"切开"
  foes.forEach((f, j) => {
    const t = Math.min(0.2, rev * Math.abs(f.x - xa) / Math.max(1, Math.abs(xb - xa))), dl = t + 0.05;
    [[0, 46], [-0.42, 30], [0.42, 26]].forEach(([u, L], i) => {   // 脚下冰棱破地（中 46 / 侧 30 / 26，三档）
      const S1 = L * s / 1.5, an = -PI / 2 + u;
      sp(C, { cell: 'icicle', x: f.fx + u * 52 * s + Math.cos(an) * L * s * 0.4, y: f.fy - 6 * s + Math.sin(an) * L * s * 0.4, s: S1 * 0.72, s1: S1, sp: 8, sy: 0.9, rot: an, life: 0.5, delay: dl + i * 0.025, hold: HOLD,
        row: R.ice, flags: ICE.flags, heatOff: 0.08, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.8, e1: 1.05, es: 0.5, fi: 0, fo: 0.9, tag: 'shape', seed: C.rnd() });
    });
    KIT.decal(C, 'crack', f.fx, f.fy, 70, { row: R.iceLt, life: 0.8, delay: dl });
    if (j === 0) chips(C, f.fx, f.fy - 16 * s, 2, -PI / 2, 0.9, { s: 6, sp0: 200, sp1: 420, gy: 900, delay: dl });   // 件数：稀有不高于 v2（38），碎冰只给第一个敌人
    if (j === 0 || C.ref === f.ref) { /* 主目标的剪影描边由宽弧那一下给过了 */ } else C.vfx.rim(f.ref, 0.6);
  });
}

/* —— 菲尔 · 流火弹幕（罕见）/ 烈阳焚风（稀有）：弹幕 aoe 和命中同一刻结算 → 第一发画成"已落地的拖尾"、后几发再飞（补成连击）；横扫火带一张牌只放一次、跟高光拍走 —— */
/** 曲射预兆（出牌时，跟着枪口走）：枪口朝前上方一团枪口焰 + 三发焰弹往上飞出画面 + 枪口点光。 */
function lob3(C) {
  if (!C.srcRef) return;
  const s = C.s, d = C.face >= 0 ? 1 : -1, an = -PI / 2 + 0.55 * d, ux = Math.cos(an), uy = Math.sin(an), M0 = live(C, C.srcRef, 'muzzle', C.mz || C.src), m = M0({ x: 0, y: 0 });
  glow(C, m.x + ux * 14 * s, m.y + uy * 14 * s, 40 * s, { life: 0.16, a: 0.34, emit: true });
  sp(C, { cell: 'muzzle', x: m.x + ux * 20 * s, y: m.y + uy * 20 * s, s: 30 * s, s1: 42 * s, sp: 8, rot: an, life: 0.12, row: R.fire, flags: MAIN | E1, heatOff: 0.12, noiseK: 0.3, nScroll: 4, outline: 1.2, core: 3, e1: 1.05, es: 0.35, fi: 0, fo: 0.95, tag: 'core', seed: C.rnd() });
  core(C, m.x + ux * 8 * s, m.y + uy * 8 * s, 9 * s, { life: 0.06 });
  for (let i = 0; i < 3; i++) { const a2 = an + (i - 1) * 0.12; bullet3(C, m.x, m.y, m.x + Math.cos(a2) * 520 * s, m.y + Math.sin(a2) * 520 * s, { dur: 0.13, delay: i * 0.035, size: 0.85 }); }
  wisp(C, m.x + ux * 10 * s, m.y + uy * 10 * s, { h: 40, w: 4, life: 0.5, delay: 0.08, a: 0.7 });
  C.hostLight(m.x - 20 * s * d, m.y, C.pal.fire2, 0.9, 190, 150, C.srcFoot.y);
}
/** 补刀小命中（弹幕后几发）：柔光斑 + 小冲击星 + 白芯 + 两条火花（比 hit3 的 lite 还少：不放火舌、余烬、暗托）。 */
function miniHit3(C, x, y, an) {
  const s = C.s, R0 = 24 * s;
  glow(C, x, y, 1.5 * R0, { life: 0.14, a: 0.28, emit: true });
  sp(C, { cell: 'burstDir', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: an, life: 0.14, row: R.fire, flags: MAIN | RAD | E1, heatOff: -0.02, noiseK: 0.3, nScroll: 2.5, outline: 1.3, core: 1.8, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.27 * R0, { life: 0.05 });
  streaks(C, x, y, 2, an + PI, 1.0, { s: 5, life: 0.22 });
}
/** 弹幕（每个敌人头上落几发）：第一发已落地（拖尾 + 由 flameHit 给主冲击），其余 1–2 发真的飞 0.1 s，各一个补刀小命中，落点抖 ±18 px。 */
function barrage3(C) {
  const s = C.s;
  C.foes().forEach((f, j) => {
    landedTrail(C, f.x - 160 * s, f.y - 280 * s, f.x, f.y - 6 * s, { W: 6, life: 0.14, delay: 0 });
    const n = Math.min(2, 1 + C.ord);
    for (let i = 0; i < n; i++) {
      const dl = 0.05 + i * 0.06 + j * 0.03, ox = (C.rnd() - 0.5) * 70 * s, tx = f.x + ox * 0.4 + (C.rnd() - 0.5) * 36 * s, ty = f.y - 6 * s + (C.rnd() - 0.5) * 24 * s, x0 = f.x + ox - 160 * s, y0 = f.y - 280 * s;
      bullet3(C, x0, y0, tx, ty, { dur: 0.1, delay: dl, size: 0.9 });
      C.vfx.emit({ delay: dl + 0.1, dur: 0.0001, tick() { miniHit3(C, tx, ty, Math.atan2(ty - y0, tx - x0)); return false; } });
    }
  });
}
/** 弹幕的落点：每个敌人一个主冲击（hit3），第一个敌人带环和地面光斑，其余 lite（全体牌三个主冲击同时落地，各带一圈环会花）。 */
function volleyHit3(C) {
  const n = once(C, 'hit'), mz = { x: C.at.x - 160 * C.s, y: C.at.y - 280 * C.s };
  hit3(Object.assign({}, C, { mz }), { size: n ? 0.8 : 0.95, lite: n > 0 });
}
/** 横扫火带（流火弹幕收尾，罕见高光拍 hl 0.1 同一时刻）：一张牌只放一次；一道 FLOW 火带从出手方一侧扫过全部敌人，经过每个敌人时窜起两根程序火舌。 */
function sweep3(C) {
  if (once(C, 'sweep')) return;
  const foes = C.foes();
  if (!foes.length) return;
  const s = C.s, d = C.face >= 0 ? 1 : -1, D0 = 0.1, life = 0.44, rev = 0.36;
  let lo = Infinity, hi = -Infinity, yy = 0;
  for (const f of foes) { lo = Math.min(lo, f.x); hi = Math.max(hi, f.x); yy += f.y; }
  yy /= foes.length; lo -= 120 * s; hi += 120 * s;
  const xa = d > 0 ? lo : hi, xb = d > 0 ? hi : lo;
  C.vfx.strip({ segs: 30, life, delay: D0, row: R.fire, flags: FLOW | RIM | E1, heatOff: 0.02, noiseK: 0.35, scroll: 3.2, es: 0.42, e1: 1.05, fo: 0.88, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (t, age, u, out) => { const h = 1 - Math.pow(1 - Math.min(1, u / rev), 2.5), tl = u > 0.42 ? Math.pow((u - 0.42) / 0.58, 1.3) * h : 0; if (h - tl < 0.003) return false; const k = tl + (h - tl) * t; out.x = xa + (xb - xa) * k; out.y = yy + 14 * s - 28 * s * k - 26 * s * 4 * k * (1 - k); return true; },
    width: bladeW3(13 * s, 0.6) });
  foes.forEach((f) => {
    const t = D0 + rev * 0.6 * Math.abs(f.x - xa) / Math.max(1, Math.abs(xb - xa));
    tongue(C, f.x - 12 * s, f.y + 18 * s, -PI / 2 - 0.2, 58 * s, { life: 0.42, delay: t });
    tongue(C, f.x + 14 * s, f.y + 24 * s, -PI / 2 + 0.3, 38 * s, { life: 0.36, delay: t + 0.03, emit: false });
    embers(C, f.x, f.y, 2, { delay: t + 0.08, life: 0.7 });
  });
  C.light((xa + xb) / 2, yy, C.th.glow, 1.0, 300, 360);
}
/** 热浪（烈阳焚风的出牌预兆，0.19 s 后就落弹）：枪口一颗焰心长大（跟着枪口）+ 脚下一道细地面环往前推 + 地面上的热浪扭曲 + 枪口点光。不再是两圈 900 px 的大地面环。 */
function heatWave3(C) {
  if (!C.srcRef) return;
  const s = C.s, d = C.face >= 0 ? 1 : -1, M0 = live(C, C.srcRef, 'muzzle', C.mz || C.src), P = (u, out) => { M0(out); out.x += 18 * s * d; out.y -= 10 * s; }, f = C.srcFoot;
  glow(C, 0, 0, 48 * s, { path: P, life: 0.3, a: 0.36, emit: true, fi: 0.4, fo: 0.8, k0: 0.4, sp: 1.6 });
  sp(C, { cell: 'heart', path: P, life: 0.28, s: 5 * s, s1: 22 * s, sp: 1.8, row: R.fire, flags: MAIN | E2, heatOff: 0.15, noiseK: 0.3, nScroll: 1.2, warp: 0.03, outline: 1.3, core: 2.4, e1: 1.05, es: 0.8, fi: 0, fo: 1, tag: 'core', seed: C.rnd() });
  ring(C, f.x + 30 * s * d, f.y, 40 * s, 260 * s, { life: 0.32, sy: 0.28, th: 0.28, layer: 'under', es: 0.2 });
  C.vfx.distort({ kind: 'haze', x: f.x + 300 * s * d, y: f.y - 60 * s, r0: 220 * s, r1: 300 * s, strength: 5, life: 0.6, delay: 0.05, sy: 0.5 });
  C.vfx.emit({ delay: 0.08, dur: 0.0001, tick() { const m = M0({ x: 0, y: 0 }); C.hostLight(m.x, m.y, C.pal.fire2, 1.0, 220, 220, C.srcFoot.y); return false; } });
}
/** 焚尽（烈阳焚风）：敌人身上三根程序火舌往胸口收（0.16 s）→ 一颗八向冲击星炸开（第一个敌人大一号 + 细环 + 点光）+ 两根火舌往上窜 + 余烬。 */
function consume3(C) {
  const s = C.s, x = C.at.x, y = C.at.y, n = once(C, 'consume'), big = n === 0, T = 0.16, R0 = (big ? 50 : 40) * s;
  for (let i = 0; i < 3; i++) {
    const an = -PI / 2 + (i - 1) * 1.6 + (C.rnd() - 0.5) * 0.3, d0 = (70 + C.rnd() * 20) * s;
    sp(C, { cell: 'flame', life: T, s: 16 * s, s1: 10 * s, sp: 2, sy: 1.7, rot: an - PI / 2, row: R.fire, flags: MAIN | E1, outline: 1, core: 1.5, heatOff: 0.05, heatK: 1.05, noiseK: 0.3, nScroll: 1.6, fi: 0.1, fo: 1, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = d0 * (1 - u * u); out.x = x + Math.cos(an) * r; out.y = y + Math.sin(an) * r; } });
  }
  sp(C, { cell: 'burst8', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: C.rnd() * TAU, life: 0.2, delay: T, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.32, nScroll: 2.6, outline: 1.8, core: 2.4, e1: 1.05, es: 0.36, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.27 * R0, { life: 0.07, delay: T });
  if (big) { ring(C, x, y, 0.5 * R0, 1.8 * R0, { life: 0.26, delay: T }); C.light(x, y, C.th.glow, 1.1, 280, 360); }
  tongue(C, x - 10 * s, y + 6 * s, -PI / 2 - 0.2, 50 * s, { life: 0.4, delay: T + 0.03 });
  tongue(C, x + 14 * s, y + 10 * s, -PI / 2 + 0.3, 34 * s, { life: 0.34, delay: T + 0.05, emit: false });
  embers(C, x, y, 2, { delay: T + 0.1, life: 0.7 });
}

/** 卡 id → { 母题名: 精修版实现, _cast: 出牌时追加的预兆 }。 */
export const LOOK3 = Object.freeze({
  twinShot: Object.freeze({ _cast: (C) => charge3(C), muzzle: (C) => muzzle3(C), tracer: (C) => bullet3(C, C.mz.x, C.mz.y, C.at.x, C.at.y), flameHit: (C, a) => hit3(C, a) }),
  roseRapid: Object.freeze({ _cast: (C) => charge3(C, { row: R.rose }), muzzle: (C) => muzzle3(C, { size: 0.85, light: 0.8 }), flameTracer: (C) => bullet3(C, C.mz.x, C.mz.y, C.at.x, C.at.y, { wob: 3.2 }),
    flameHit: (C) => hit3(C, { size: 0.78, lite: true, jitter: 16 }), petals: (C, a) => petals3(C, a), rose: (C, a) => rose3(C, a), ignite: (C) => ignite3(C) }),
  heartBlast: Object.freeze({ heart: (C) => heart3(C), muzzle: (C) => muzzle3(C, { size: 1.5, ring: true }), flameTracer: (C) => heartShot3(C), blast: (C, a) => blast3(C, a), rose: (C) => afterRose3(C), ignite: (C) => ignite3(C) }),
  // 复现_v1（2026-11-23）：glint 并进了主形（坠星星芒 / 每段小星芒 / 冰棱），在这几张牌里不再另放一颗
  fallingStar: Object.freeze({ _cast: (C) => swordCharge3(C), meteor: (C, a) => meteor3(C, a), slash: (C, a) => slash3(C, a), glint: NOOP }),
  fullMoon: Object.freeze({ _cast: (C) => swordCharge3(C, { big: true }), crescent: (C, a) => crescent3(C, a), glint: NOOP, fullMoon: (C) => fullMoon3(C) }),
  frostFlurry: Object.freeze({ _cast: (C) => swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }), pierce: (C, a) => pierceIce3(C, a), glint: NOOP }),
  snowHorizon: Object.freeze({ frostCharge: (C) => frostCharge3(C), frostCleave: (C, a) => cleave3(C, a), frostLine: (C) => line3(C) }),
  flowBarrage: Object.freeze({ _cast: (C) => lob3(C), barrage: (C) => barrage3(C), flameHit: (C) => volleyHit3(C), flameSweep: (C) => sweep3(C), ignite: (C) => ignite3(C) }),
  sunWind: Object.freeze({ heatWave: (C) => heatWave3(C), barrage: (C) => barrage3(C), consume: (C) => consume3(C), flameHit: (C) => volleyHit3(C), ignite: (C) => ignite3(C) }),
});
function NOOP() {}
/** 骨架 · 冲击拍的"光与托"一摞（给新母题照抄用；hit3 / rose3 / blast3 里手写的那几行就是它，比例取三者实测值的中位）：
 *  R0 = 主形看得见的半径（设计 px；图集形 ≈ 0.74 × 四边形半宽 s1）。按 R0 的比例铺：地面光斑 2.1 R0（压扁 0.26）→ 柔光斑 1.5 R0（自发光）→ 暗托 1.4 R0 →
 *  【调用方在这之后、白芯之前自己放主形】→ 调 o.after() 之后放白芯 0.27 R0 + 细环 0.5 R0 → 1.8 R0；敌人剪影描边亮一下。
 *  o = { row 色行（缺省 R.fire）, ground: false 不要地面光斑, ring: false 不要环, life 柔光寿命, main() 放主形的回调 }。 */
function stack3(C, x, y, R0, o) {
  o = o || {};
  const row = o.row != null ? o.row : R.fire, f = C.atFoot;
  if (o.ground !== false) glow(C, f.x, f.y, 2.1 * R0, { sy: 0.26, life: (o.life || 0.22) * 1.6, a: 0.3, layer: 'under', fo: 0.2, row });
  glow(C, x, y, 1.5 * R0, { life: o.life || 0.22, a: 0.3, emit: true, row });
  under(C, x, y, 1.4 * R0, { a: 0.3, life: (o.life || 0.22) * 1.2 });
  if (o.main) o.main();
  core(C, x, y, 0.27 * R0, { life: 0.07, row });
  if (o.ring !== false) ring(C, x, y, 0.5 * R0, 1.8 * R0, { life: 0.26, row });
  if (C.ref) C.vfx.rim(C.ref, 0.75);
}
export const LOOK3_KIT = Object.freeze({ glow, under, core, ring, streaks, embers, tongue, wisp, bullet3, stack3, charge3, muzzle3, hit3, petals3,
  arc3, swordCharge3, stackIce, chips, drift3, landedTrail, once });   // 后一行：复现_v1 补的（近战剑弧、剑尖预兆、冰的光与托、冰屑、星屑、已落地拖尾、全体牌只放一次）
