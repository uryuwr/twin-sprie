/* 特效精修 v3（「A 精修」，特效美术 2026-11-23；doc/twin-spire/art/特效精修_v3/）——游戏缺省即用。显式 vfx.look === 'v2' 时不经过本文件。
 * 做法：配方表、节拍（弹道飞行时长、顿帧、屏幕级）、音效全不动。缺省 v3 时共用零件走文末 PARTS（枪口 / 子弹 / 火花 / 剑弧 / 冰刃），LOOK3[卡 id] 的同名键覆盖。
 *   没进 PARTS 的母题仍走 v2（弹壳 casing、引爆 detonate、能力光环 aura、枪焰 gunFlame）。`_cast` 只由单卡登记，不进 PARTS。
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
import { MOTIFS, KIT, flightOf } from './vfx_motifs.js';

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
/** 冰的"光与托"（stack3 的冰版）：暗托 1.3 R0 →【主形】→ 雪白高光 0.2 R0 → 一道细霜环 + 一圈折射扭曲（冰会折射，不发光）→ 地面冰裂；敌人剪影描边亮一下（冷）。 */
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

/** 凛 · 挥剑角色性格与背景特效（全品级 普通 lv0 < 罕见 lv1 < 稀有 lv2；严守冰系白名单 R.ice / R.iceLt / R.plate / R.smoke / R.ink、零 EMIT、零遮脸）。
 *  ① 颈部封星环（墨靛封印高领的三道冰蓝裂纹，追踪活体 lerp(head, chest, 0.82)）：普通一环微亮 / 罕见双环纹脉 + 逆辉微吸 / 稀有三环共鸣 + 黑钢冰片浮起（还原解封原画）；
 *  ② 逆辉吸热 & 霜脊巨剑（追踪活体 hand → tip）：护手深蓝宝石脉冲 + 向内收束环；罕见 / 稀有剑刃两侧生出锯齿冰棱；
 *  ③ 踏霜步（走过的地方草尖结霜，追踪活体 foot，演员之下）：普通单霜环 / 罕见霜环 + 冰裂 / 稀有双层冰原环 + 大冰裂 + 破地冰尖；
 *  ④ 沉默克制余韵（屏息寒雾下沉 + 冰晶肩甲与冻蓝蝴蝶结落雪 + 冷色剪影描边）。 */
function rinNeckLive(C) {
  const ref = C.srcRef || C.pid, s = C.s || 1, face = C.face || 1;
  const hDef = { x: C.src.x, y: C.src.y - 90 * s };
  const H = live(C, ref, 'head', hDef), Ch = live(C, ref, 'chest', C.src);
  const h0 = { x: 0, y: 0 }, c0 = { x: 0, y: 0 };
  return (out) => {
    H(h0); Ch(c0);
    const dy = c0.y - h0.y;
    if (dy > 24 * s) { out.x = h0.x + (c0.x - h0.x) * 0.86 + face * 3 * s; out.y = h0.y + dy * 0.86; }
    else { out.x = c0.x + face * 3 * s; out.y = c0.y - 13 * s; }
    return out;
  };
}
function rinBladeLive(C) {
  const ref = C.srcRef || C.pid, s = C.s || 1, face = C.face || 1;
  const H = live(C, ref, 'hand', { x: C.src.x - face * 24 * s, y: C.src.y + 18 * s });
  const Tp = live(C, ref, 'tip', { x: C.src.x + face * 96 * s, y: C.src.y + 44 * s });
  const h0 = { x: 0, y: 0 }, t0 = { x: 0, y: 0 };
  return (f, out, offN) => {
    H(h0); Tp(t0);
    let dx = t0.x - h0.x, dy = t0.y - h0.y, L = Math.hypot(dx, dy);
    if (L < 14 * s) { dx = face * 110 * s; dy = 30 * s; L = Math.hypot(dx, dy); }
    out.x = h0.x + dx * f; out.y = h0.y + dy * f;
    if (offN) { out.x += (-dy / L) * offN; out.y += (dx / L) * offN; }
    return Math.atan2(dy, dx);
  };
}
/** ① 颈部封星环脉冲（追踪活体颈口；brushRing 带深冰描边 + 亮白芯，亮底与墨靛高领上皆清晰读成"脖子上的环"）。 */
function rinNeckSeal(C, lv, phase, o) {
  o = o || {};
  if (!C.src) return;
  const s = C.s || 1, face = C.face || 1, N = rinNeckLive(C), P = (u, out) => N(out);
  const hit = phase === 'hit', low = (C.tk || 1) < 0.52;
  const kS = hit ? 1.12 : 0.94;
  // 第 1 环（普通 / 罕见 / 稀有必出）：紧贴墨靛高领的冰白裂纹环（带深冰轮廓线）
  sp(C, { cell: 'brushRing', path: P, life: hit ? 0.32 + lv * 0.05 : 0.26, s: 18 * s, s1: (27 + lv * 3) * kS * s, sp: 5, sy: 0.34, rot: face * 0.08, vrot: face * 1.4,
    row: R.iceLt, flags: ICE.flags, heatOff: 0.08, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 1.2, e1: 1.05, es: 0.52, fo: 0.92, tag: 'core', seed: C.rnd() });
  if (low && lv === 0) return;
  // 领前封印扣一颗克制小霜星（不遮过环本身）
  sp(C, { cell: 'frost', path: P, life: hit ? 0.22 + lv * 0.04 : 0.18, s: (5 + lv) * s, s1: (9 + lv * 4) * kS * s, sp: 6, rot: 0.25, vrot: lv >= 1 ? 1.6 : 0,
    row: R.iceLt, flags: ICE.flags, heatOff: 0.22, heatK: 1.1, noiseK: 0.06, outline: 1.4, core: 0.8, es: 0.55, fo: 0.9, tag: 'shape', seed: C.rnd() });
  // 罕见起（lv ≥ 1）：第 2 道封星环（冰川蓝中环）+ 逆辉微霜向颈口内收
  if (lv >= 1) {
    sp(C, { cell: 'brushRing', path: P, life: 0.36 + lv * 0.04, delay: 0.045, s: 24 * s, s1: (40 + lv * 4) * kS * s, sp: 4.2, sy: 0.34, rot: -face * 0.1, vrot: -face * 1.2,
      row: R.ice, flags: ICE.flags, heatOff: -0.1, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.9, e1: 1.05, es: 0.5, fo: 0.92, tag: 'shape', seed: C.rnd() });
    if (!hit && !low) {
      for (let i = 0; i < 2; i++) {
        const sg = i ? 1 : -1;
        sp(C, { cell: 'frost', life: 0.22, delay: 0.02 * i, s: 7 * s, s1: 3.5 * s, row: R.iceLt, flags: ICE.flags, heatOff: 0.18, outline: 1.1, core: 0.3, fo: 0.9, tag: 'spark', seed: C.rnd(),
          path: (u, out) => { N(out); const kk = (1 - u) * (1 - u); out.x += sg * 42 * s * kk; out.y += (8 + 10 * i) * s * kk; } });
      }
    }
  }
  // 稀有（lv ≥ 2）：第 3 道封星环（黑钢扣边外环 R.plate）+ 高领浮起黑钢/冰晶碎片（还原 rin_cutin，向后下方飘离、零遮脸）+ 颈侧微折射
  if (lv >= 2) {
    sp(C, { cell: 'brushRing', path: P, life: 0.44, delay: 0.085, s: 32 * s, s1: 58 * kS * s, sp: 3.8, sy: 0.32, rot: face * 0.06, vrot: face * 0.9,
      row: R.plate, flags: ICE.flags, heatOff: -0.02, heatK: 1.05, noiseK: 0.06, outline: 1.5, core: 0.6, e1: 1.05, es: 0.48, fo: 0.9, tag: 'shape', seed: C.rnd() });
    if (hit && !o.noIcicle && !low) {
      const shards = [[-26, 4, R.plate, 12], [-40, 14, R.iceLt, 14], [24, 10, R.plate, 11]];
      shards.forEach(([ox, oy, row, sz], i) => {
        sp(C, { cell: 'icicle', life: 0.46, delay: 0.02 + i * 0.025, s: sz * 0.72 * s, s1: sz * s, sp: 4, sy: 0.65, rot: -0.35 + i * 0.45, vrot: (i % 2 ? 1 : -1) * 1.4,
          row, flags: ICE.flags, heatOff: row === R.plate ? 0.02 : -0.04, heatK: 1.05, noiseK: 0.06, outline: 1.6, core: 0.3, es: 0.62, fo: 0.88, tag: 'shape', seed: C.rnd(),
          path: (u, out) => { N(out); const k = 1 - Math.pow(1 - u, 2.5); out.x += face * ox * s * (0.45 + 0.8 * k); out.y += (oy + 10 * u) * s; } });
      });
      const pt = N({ x: 0, y: 0 });
      C.vfx.distort({ x: pt.x, y: pt.y, r0: 14 * s, r1: 58 * s, w: 0.1, strength: 6, life: 0.24, sy: 0.4 });
    }
  }
}
/** ② 逆辉内收 + 霜脊巨剑护手宝石脉冲 & 锯齿冰棱生长（追踪活体 hand → tip）。 */
function rinSwordFrost(C, lv, phase, o) {
  o = o || {};
  if (!C.src) return;
  const s = C.s || 1, B = rinBladeLive(C), low = (C.tk || 1) < 0.52;
  const G = (u, out) => { B(0.22, out, 0); };
  // 逆辉向护手宝石内收的细环 + 护手雪花宝石微闪
  ring(C, 0, 0, (22 + lv * 14) * s, 6 * s, { path: G, life: 0.2 + lv * 0.04, sp: 1.8, th: 0.42, row: R.iceLt, emit: false, heat: 0.3 });
  sp(C, { cell: 'frost', path: G, life: 0.22 + lv * 0.06, s: (6 + lv * 2) * s, s1: (14 + lv * 7) * s, sp: 6, rot: 0.2, vrot: lv ? 1.6 : 0,
    row: R.iceLt, flags: ICE.flags, heatOff: 0.26, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.8, es: 0.55, fo: 0.9, tag: 'shape', seed: C.rnd() });
  if (phase !== 'hit' || lv === 0 || low) return;
  // 罕见（2 根）/ 稀有（4 根）：挥斩瞬间沿剑身两侧生出锯齿冰棱（shatter 无收割时改用霜晶，守住单测）
  const fs = lv >= 2 ? [0.38, 0.56, 0.74, 0.9] : [0.52, 0.76];
  const cell = o.noIcicle ? 'frost' : 'icicle';
  const tmp = { x: 0, y: 0 }, ang = B(0.5, tmp, 0);
  fs.forEach((f, i) => {
    const side = i % 2 ? 1 : -1, sz = (lv >= 2 ? 20 : 15) * (0.85 + 0.25 * (i % 2)) * s;
    sp(C, { cell, life: 0.24 + lv * 0.04, delay: 0.015 * i, s: sz * 0.55, s1: sz, sp: 7, sy: o.noIcicle ? 1 : 0.68, rot: ang + side * 0.58,
      row: i % 2 ? R.iceLt : R.ice, flags: ICE.flags, heatOff: i % 2 ? 0.06 : -0.1, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.35, es: 0.48, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { B(f, out, side * (8 + 8 * u) * s); } });
  });
  if (lv >= 2) ring(C, 0, 0, 42 * s, 8 * s, { path: (u, out) => { B(0.65, out, 0); }, life: 0.22, sp: 1.8, th: 0.36, row: R.ice, emit: false, heat: 0.1 });
}
/** ③ 踏霜步（她走过的地方草尖结霜，追踪活体 foot，演员之下）。 */
function rinFrostStep(C, lv, phase, o) {
  o = o || {};
  if (!C.srcFoot) return;
  const s = C.s || 1, ref = C.srcRef || C.pid, F0 = live(C, ref, 'foot', C.srcFoot), ft = F0({ x: 0, y: 0 });
  const low = (C.tk || 1) < 0.52;
  iceRing(C, ft.x, ft.y, (10 + lv * 4) * s, (42 + lv * 32) * s, { life: 0.34 + lv * 0.08, sy: 0.26, th: 0.26 + lv * 0.03, row: lv >= 1 ? R.ice : R.iceLt });
  if (phase !== 'hit' || lv === 0 || low) return;
  KIT.decal(C, 'crack', ft.x + (C.face || 1) * 8 * s, ft.y, lv >= 2 ? 84 : 54, { row: lv >= 2 ? R.ice : R.iceLt, life: lv >= 2 ? 0.78 : 0.5 });
  if (lv >= 2) {
    iceRing(C, ft.x, ft.y, 16 * s, 80 * s, { life: 0.44, delay: 0.05, sy: 0.26, th: 0.24, row: R.iceLt });
    if (!o.noIcicle) {
      for (const sg of [-1, 1]) {
        sp(C, { cell: 'icicle', x: ft.x + sg * 24 * s, y: ft.y - 8 * s, s: 10 * s, s1: 19 * s, sp: 7, sy: 0.65, rot: -PI / 2 + sg * 0.38, life: 0.36, delay: 0.03,
          layer: 'under', row: R.ice, flags: ICE.flags, heatOff: -0.1, heatK: 1.1, noiseK: 0.06, outline: 1.4, core: 0.25, es: 0.52, fo: 0.88, tag: 'shape', seed: C.rnd() });
      }
    }
  }
}
/** ④ 沉默克制余韵（屏息寒息下沉 + 冰晶肩甲 / 冻蓝蝴蝶结落雪 + 自身冷色剪影描边）。 */
function rinSilentWake(C, lv, o) {
  o = o || {};
  if (!C.src) return;
  const s = C.s || 1, face = C.face || 1, ref = C.srcRef || C.pid, low = (C.tk || 1) < 0.52;
  const Ch = live(C, ref, 'chest', C.src), cp = Ch({ x: 0, y: 0 });
  const nSnow = low ? (lv >= 2 ? 2 : 1) : (lv === 0 ? 1 : lv === 1 ? 2 : 4);
  for (let i = 0; i < nSnow; i++) {
    const life = 0.4 + lv * 0.06 + (i % 2) * 0.05, dl = 0.02 + i * 0.03;
    const x0 = cp.x + face * (14 + (i - 1) * 18) * s, y0 = cp.y - (6 - (i % 2) * 8) * s;
    const dx = -face * (18 + i * 12) * s, dy = (34 + i * 10) * s;
    sp(C, { cell: 'frost', life, delay: dl, s: (6.5 + lv * 1.2) * s, s1: 3 * s, sp: 1.3, rot: C.rnd() * 0.8, row: R.iceLt, flags: ICE.flags, heatOff: 0.04, heatK: 1.1, noiseK: 0.06,
      outline: 1.3, core: 0.3, es: 0.52, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { out.x = x0 + dx * u + Math.sin(u * 7 + i) * 7 * s; out.y = y0 + dy * u; } });
  }
  if (lv >= 1) {
    if (C.pid) C.vfx.rim(C.pid, lv >= 2 ? 0.88 : 0.56);
    if (!low) {
      // 屏息后从胸领下方呼出一口下沉冷雾（绝不进头部）
      sp(C, { cell: 'puff0', x: cp.x + face * 16 * s, y: cp.y + 4 * s, vx: face * 42 * s, vy: 34 * s, k: 2.8, s: 10 * s, s1: (18 + lv * 5) * s, sp: 3,
        life: 0.42 + lv * 0.08, delay: 0.04, a: 0.36 + lv * 0.08, row: R.smoke, flags: MAIN, heatOff: 0.16, noiseK: 0.25, outline: 0, core: 0, es: 0.38, fo: 0.88, layer: 'low', tag: 'smoke', seed: C.rnd() });
    }
  }
  if (lv >= 2 && !low && !o.noIcicle) {
    // 稀有：右肩冰晶肩甲处溅出 2 枚寒晶微屑（用 path 追踪不设 vy，不干扰重剑重力单测）
    const sx = cp.x + face * 18 * s, sy = cp.y - 6 * s;
    for (let i = 0; i < 2; i++) {
      const a = (face > 0 ? 0.25 : PI - 0.25) + (i ? 0.42 : -0.32), dist = (46 + i * 20) * s;
      sp(C, { cell: 'icicle', life: 0.34, delay: 0.02 + i * 0.02, s: 10 * s, s1: 7 * s, sy: 0.72, rot: a, row: R.ice, flags: ICE.flags, heatOff: -0.08, heatK: 1.1, noiseK: 0.06,
        outline: 1.4, core: 0.25, es: 0.55, fo: 0.86, tag: 'spark', seed: C.rnd(),
        path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = sx + Math.cos(a) * dist * k; out.y = sy + Math.sin(a) * dist * k + 18 * s * u * u; } });
    }
  }
}
/** 凛挥剑起手（出牌 / 重剑蓄势）：颈部封星环蓄脉 + 护手逆辉一收 + 迈步踏霜。每牌只放一次。 */
function rinSwingCast(C, o) {
  if (!C || !C.src || once(C, 'rinCast') > 0) return;
  const lv = Math.max(0, Math.min(2, C.ord | 0));
  rinNeckSeal(C, lv, 'cast', o);
  if ((C.tk || 1) >= 0.52 || lv >= 1) rinSwordFrost(C, lv, 'cast', o);
  if (lv >= 1) rinFrostStep(C, lv, 'cast', o);
}
/** 凛挥剑命中一瞬（前冲就位后）：活体颈部封星环爆亮 + 护手宝石/剑刃生棱 + 踏霜落脚 + 屏息冷雪余韵。每牌只放一次。 */
function rinSwingStrike(C, o) {
  if (!C || !C.src || once(C, 'rinStrike') > 0) return;
  const lv = Math.max(0, Math.min(2, C.ord | 0));
  rinNeckSeal(C, lv, 'hit', o);
  rinSwordFrost(C, lv, 'hit', o);
  rinFrostStep(C, lv, 'hit', o);
  rinSilentWake(C, lv, o);
}

/* —— 凛 · 霜屑连斩（普通）：每段一根冰棱尖刺穿过目标（主形 R0 50，FLOW|RIM、不发光），突刺轨迹是线形中件 —— */
function pierceIce3(C, a) {
  rinSwingStrike(C);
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
function frostCharge3(C, o) {
  o = o || {};
  const pid = C.pid;
  if (!pid) return;
  rinSwingCast(C);
  const s = C.s, chest = { x: C.src.x, y: C.src.y }, dur = 0.42;
  const H = live(C, pid, 'hand', chest), Tp = live(C, pid, 'tip', { x: chest.x + 60 * C.face, y: chest.y + 40 }), H0 = { x: 0, y: 0 }, T0 = { x: 0, y: 0 };
  const blade = (f, out) => { H(H0); Tp(T0); out.x = H0.x + (T0.x - H0.x) * f; out.y = H0.y + (T0.y - H0.y) * f; return out; };
  C.vfx.strip({ segs: 12, life: dur, row: R.iceLt, flags: FLOW | RIM, heatOff: 0.05, heatK: 1.1, noiseK: 0.06, scroll: 0, es: 0.7, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'ARC',   // 剑身结霜：从剑柄凝到剑尖
    path: (t, age, u, out) => { const hd = Math.min(1, u / 0.5); if (hd < 0.03) return false; blade(0.1 + 0.9 * hd * t, out); return true; },
    width: (t) => 6 * s * Math.pow(Math.sin(PI * t), 0.6) });
  if (o.ring !== false) ring(C, 0, 0, 60 * s, 8 * s, { path: (u, out) => Tp(out), life: 0.28, delay: 0.06, sp: 1.5, th: 0.4, fi: 0.2, es: 0.95, row: R.iceLt, emit: false, heat: 0.4 });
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
  rinSwingStrike(C);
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

/* ───────── 稀有三张 × 三（2026-11-24；小样 art/特效精修_v3/稀有_v1.html）─────────
 * 只追加。诊断来自强制 v2 实拍（work/shots/vfx3rare_probe_*_v2.png）。每拍一个主形。
 * 冰：stackIce / 冷边，不用火舌、不用柔光团、色行只写 R.ice / R.iceLt。全体大形 once()。拖尾 max ≤ 150。 */

/** 直线中件：宽 W（设计 px，调用方保证 ≤ 0.2 R0）。ice 不自发光、噪声不滚。 */
function beam3(C, x0, y0, x1, y1, W, o) {
  o = o || {};
  const ice = !!o.ice, life = o.life || 0.28;
  C.vfx.strip({ segs: 16, life, delay: o.delay || 0, row: o.row != null ? o.row : (ice ? R.iceLt : R.star), flags: FLOW | RIM | (ice || o.emit === false ? 0 : E1),
    heatOff: o.heat != null ? o.heat : (ice ? -0.12 : -0.08), heatK: ice ? 1.1 : 1, noiseK: ice ? 0.06 : 0.22, scroll: ice ? 0 : 1.4, fo: 0.9, es: 0.45, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (s, age, u, out) => { const h = 1 - Math.pow(1 - Math.min(1, u / (o.reveal || 0.22)), 3); if (h < 0.02) return false; const t = s * h; out.x = x0 + (x1 - x0) * t; out.y = y0 + (y1 - y0) * t; return true; },
    width: (s) => W * C.s * Math.pow(Math.sin(PI * Math.min(1, s)), 0.65) });
}
/** 星辉主形：一颗八芒（两层 glint 同心）+ stack3。R0 = 看得见的半径。 */
function starMain(C, x, y, R0, o) {
  o = o || {};
  const row = o.row != null ? o.row : R.star;
  stack3(C, x, y, R0, { row, life: o.life || 0.2, ground: o.ground, ring: o.ring, main() {
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: o.rot || 0.12, life: o.life || 0.2, row, flags: MAIN | RAD | E1, heatOff: -0.06, heatK: 0.95, noiseK: 0.3, nScroll: 2.2,
      outline: 1.8, core: 2.2, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.42, s1: R0 / 0.74 * 0.56, sp: 8, rot: (o.rot || 0.12) + PI / 4, life: (o.life || 0.2) * 0.9, row, flags: MAIN | RAD | E1, heatOff: 0.04, heatK: 0.95, noiseK: 0.28, nScroll: 2.2,
      outline: 1.4, core: 1.5, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
}
/** 冰主形：一枚霜晶 + stackIce（无柔光、无火舌）。lite 不放扭曲。 */
function frostMain(C, x, y, R0, o) {
  o = o || {};
  stackIce(C, x, y, R0, { lite: !!o.lite, main() {
    sp(C, { cell: 'frost', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 7, rot: o.rot || C.rnd() * 0.4, life: o.life || 0.26, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.08, nScroll: 0,
      outline: 2.2, core: 3, e1: 1.05, es: 0.45, fi: 0, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
}
function foeList(C) { return C.foes ? C.foes() : []; }
function centroid(C) {
  const fs = foeList(C);
  if (!fs.length) return { x: C.at.x, y: C.at.y };
  let x = 0, y = 0; for (const f of fs) { x += f.x; y += f.y; }
  return { x: x / fs.length, y: y / fs.length };
}

/** 回天星陨 · 坠星拖尾（线形中件，已落地，≤140px）。主形在 starburst。 */
function heavenMeteor(C) {
  const x = C.at.x, y = C.at.y - 8 * C.s;
  landedTrail(C, x - 90 * C.face, y - 260 * C.s, x, y, { W: 8, life: 0.2, row: R.star, heat: 0.02, max: 140 });
}
function heavenSlash(C, a) {
  const k = (a && a.size) || 1, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x - 8, cy: y - 6, r: 96 * k, a0: -2.6, sw: 2.4, rot: -0.25, sy: 0.6, W: 10, life: 0.26, delay: 0.02, row: R.star, heat: -0.12 });
}
/** 回天星陨收尾主形：落点一颗回天大星，R0 88。rays 只留 4 条反溅，不再 9 条等大火花。 */
function heavenBurst(C) {
  const x = C.at.x, y = C.at.y - 6 * C.s, R0 = 88 * C.s;
  starMain(C, x, y, R0, { life: 0.26 });
  streaks(C, x, y, 4, -PI / 2, 0.9, { s: 6.5, sp0: 380, sp1: 860, life: 0.28, row: R.star, delay: 0.03 });
  if (C.ord >= 1) drift3(C, x, y, 3, { delay: 0.12, life: 0.7 });
}
function heavenRays(C) {
  streaks(C, C.at.x, C.at.y, 4, 0, PI, { s: 5.5, sp0: 280, sp1: 640, life: 0.24, row: R.star, gy: 80, delay: 0.04 });
}

/** 星陨连斩 · 每段小星（lite，R0 32），终段不跟巨陨抢。拖尾 ≤130。 */
function meteorStrike3(C) {
  const x = C.at.x, y = C.at.y - 8 * C.s, alt = (C.hit | 0) % 2 ? -1 : 1, s = C.s, dur = 0.14;
  const x1 = x + alt * 8 * s, last = (C.hits | 0) > 1 && (C.hit | 0) >= (C.hits | 0) - 1;
  const head = (u, out) => { const k = Math.min(1, u); out.x = x1 + alt * 20 * s + (1 - k) * (alt * 40); out.y = y - (1 - k) * 240 * s; };
  sp(C, { cell: 'glint', path: head, life: dur, s: 10 * s, s1: 16 * s, sp: 3, row: R.star, flags: MAIN | E1, heatOff: 0.1, noiseK: 0.1, outline: 1.2, core: 1.2, fo: 1, tag: 'shape', seed: C.rnd() });
  landedTrail(C, x1 - alt * 40 * s, y - 240 * s, x1, y, { W: 7, life: 0.16, delay: dur, row: R.star, heat: 0.02, max: 130 });
  arc3(C, { cx: x1, cy: y, r: 78, a0: alt > 0 ? 3.5 : -0.4, sw: alt > 0 ? 2.3 : -2.3, rot: alt * -0.45, sy: 0.6, W: 8, life: 0.26, delay: dur, row: R.star, heat: -0.1 });
  if (!last) {
    const R0 = ((C.hit | 0) <= 0 ? 22 : 40) * s;
    glow(C, x1, y, 1.4 * R0, { life: 0.14, a: 0.26, emit: true, row: R.star, delay: dur });
    under(C, x1, y, 1.3 * R0, { a: 0.2, life: 0.16 });
    sp(C, { cell: 'glint', x: x1, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, life: 0.16, delay: dur, row: R.star, flags: MAIN | RAD | E1, heatOff: -0.04, noiseK: 0.28, nScroll: 2, outline: 1.6, core: 1.8, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    core(C, x1, y, 0.27 * R0, { life: 0.06, delay: dur, row: R.star });
    streaks(C, x1, y, 3, alt > 0 ? 0.4 : PI - 0.4, 0.8, { s: 5, row: R.star, life: 0.22, delay: dur + 0.02 });
  }
}
/** 终段巨陨主形 R0 96：飞 0.16s 后才在落点张开。拖尾宽 9、≤150。 */
function meteorFinale3(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s, dur = 0.16, R0 = 96 * s, row = R.star;
  const x0 = x + 220 * s, y0 = y - 280 * s;
  const head = (u, out) => { const k = Math.min(1, u); out.x = x0 + (x - x0) * k; out.y = y0 + (y - y0) * k; };
  sp(C, { cell: 'glint', path: head, life: dur, s: 16 * s, s1: 26 * s, sp: 3, row, flags: MAIN | E2, heatOff: 0.2, noiseK: 0.08, outline: 1.4, core: 1.6, fo: 1, tag: 'core', seed: C.rnd() });
  landedTrail(C, x0, y0, x, y, { W: 9, life: 0.18, delay: dur, row, heat: 0.04, max: 150 });
  const f = C.atFoot;
  glow(C, f.x, f.y, 2.1 * R0, { sy: 0.26, life: 0.36, a: 0.3, layer: 'under', fo: 0.2, row, delay: dur });
  glow(C, x, y, 1.5 * R0, { life: 0.22, a: 0.3, emit: true, row, delay: dur });
  under(C, x, y, 1.4 * R0, { a: 0.3, life: 0.28 });
  sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: 0.2, life: 0.26, delay: dur, row, flags: MAIN | RAD | E1, heatOff: -0.06, heatK: 0.95, noiseK: 0.3, nScroll: 2.2,
    outline: 1.8, core: 2.2, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.42, s1: R0 / 0.74 * 0.56, sp: 8, rot: 0.2 + PI / 4, life: 0.22, delay: dur, row, flags: MAIN | RAD | E1, heatOff: 0.04, noiseK: 0.28, nScroll: 2.2,
    outline: 1.4, core: 1.5, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.27 * R0, { life: 0.07, delay: dur, row });
  ring(C, x, y, 0.5 * R0, 1.8 * R0, { life: 0.26, delay: dur, row });
  streaks(C, x, y, 4, -0.8, 0.7, { s: 6, row, life: 0.26, delay: dur + 0.02 });
  if (C.ord >= 1) drift3(C, x, y, 3, { delay: dur + 0.08, life: 0.75 });
  if (C.ref) C.vfx.rim(C.ref, 0.85);
}

/** 极光贯星 · 极光带是线形中件（宽 11 ≤ 0.2×80）。主形在 starburst。 */
function auroraBand(C) {
  const dir = C.face || 1, x = C.at.x, y = C.at.y, s = C.s;
  beam3(C, x - dir * 280 * s, y + 8 * s, x + dir * 120 * s, y - 10 * s, 11, { life: 0.32, row: R.star, heat: -0.1 });
  beam3(C, x - dir * 260 * s, y - 4 * s, x + dir * 100 * s, y - 18 * s, 4, { life: 0.34, delay: 0.03, row: R.thread, heat: 0.05, emit: false });
}
function auroraStar(C) {
  const x = C.at.x, y = C.at.y - 4 * C.s, R0 = 80 * C.s;
  starMain(C, x, y, R0, { life: 0.24 });
  streaks(C, x, y, 4, C.face > 0 ? 0 : PI, 0.5, { s: 6, row: R.star, life: 0.26, delay: 0.02 });
  if (C.ord >= 1) drift3(C, x, y, 2, { delay: 0.1, life: 0.65 });
}

/** 玫瑰绽放 · 场地中央一朵大玫瑰（只一次）。R0 ≈ 外圈 60 + 瓣。每敌命中改小。 */
function roseField(C) {
  if (once(C, 'roseField')) return;
  const p = centroid(C), at = C.at;
  C.at = { x: p.x, y: p.y - 24 * C.s };
  rose3(C, { size: 1.05 });
  C.at = at;
}
function roseHitLite(C) { hit3(C, { size: 0.62, lite: true, jitter: 14 }); }

/** 交叉火力 · 收尾主形是交叉的两道焰（线宽 8），交点一颗冲击星 R0 52。不是七舌爆团。 */
function crossBlast(C) {
  const x = C.at.x, y = C.at.y - 6 * C.s, s = C.s, R0 = 52 * s;
  const an = C.mz ? Math.atan2(y - C.mz.y, x - C.mz.x) : 0;
  for (const d of [0.75, -0.75]) {
    const a = an + d, dx = Math.cos(a) * 70 * s, dy = Math.sin(a) * 70 * s;
    beam3(C, x - dx, y - dy, x + dx, y + dy, 9, { life: 0.32, row: R.fire, heat: 0.06 });
  }
  starMain(C, x, y, R0, { row: R.fire, life: 0.22, rot: an + 0.75, ring: false });
  tongue(C, x, y + 6 * s, -PI / 2, 36 * s, { life: 0.32, delay: 0.04 });
  streaks(C, x, y, 4, an + PI, 0.8, { s: 6, life: 0.24, delay: 0.03 });
}
function crossTracer(C) {
  if (!C.mz) return;
  bullet3(C, C.mz.x, C.mz.y, C.at.x, C.at.y, { size: 0.85, wob: 1.6 });
}
function crossHit(C) {
  const last = (C.hits | 0) > 1 && (C.hit | 0) >= (C.hits | 0) - 1;
  if (!last) hit3(C, { size: 0.55, lite: true });
}

/** 星火回响 · 预兆：枪口汇一颗星火（火色，不是玫瑰）。环和星都活过出牌后 0.18s，挂在枪口上。 */
function echoCharge(C) {
  const s = C.s, M0 = live(C, C.srcRef, 'muzzle', C.mz || C.src), P = (u, out) => { M0(out); };
  ring(C, 0, 0, 62 * s, 12 * s, { path: P, life: 0.34, sp: 0.9, th: 0.42, fi: 0.12, es: 0.95, row: R.fire });
  sp(C, { cell: 'glint', path: P, life: 0.38, delay: 0.02, s: 14 * s, s1: 36 * s, sp: 2.2, rot: 0.2, row: R.fire, flags: FLOW | E2, heatOff: 0.18, heatK: 0.95, noiseK: 0.08,
    outline: 1.2, core: 1.6, e1: 1.05, es: 0.55, fi: 0, fo: 0.85, tag: 'shape', seed: C.rnd() });
  glow(C, 0, 0, 28 * s, { path: P, life: 0.36, a: 0.32, emit: true, fi: 0.2, fo: 0.55, row: R.fire });
  const n = C.n(2);
  for (let i = 0; i < n; i++) {
    const a2 = C.rnd() * TAU, d = (46 + C.rnd() * 20) * s;
    sp(C, { cell: 'tear', life: 0.2, delay: 0.02 + C.rnd() * 0.05, s: 8 * s, s1: 3 * s, sy: 0.75, align: true, row: R.fire, flags: F.CEL2 | E1, heatOff: 0.3, outline: 0.8, core: 1, fi: 0.15, fo: 1, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { P(u, out); const r = d * (1 - u) * (1 - u); out.x += Math.cos(a2) * r; out.y += Math.sin(a2) * r; } });
  }
  C.vfx.emit({ delay: 0.06, dur: 0.0001, tick() { const m = M0({ x: 0, y: 0 }); C.hostLight(m.x, m.y, C.pal.fire2, 0.85, 170, 180, C.srcFoot.y); return false; } });
}
/** 星火回响 · 星头焰弹只飞向敌人。飞行很短（lead 约 0.07s），落点后拖尾再留 0.14s，命中格能看见星刚到。拖尾 ≤ 110px。 */
function echoShell(C) {
  if (!C.mz) return;
  const m = C.mz, s = C.s, x1 = C.at.x, y1 = C.at.y - 4 * s, dur = Math.max(0.06, C.lead || 0.08);
  const mx = (m.x + x1) * 0.5, my = Math.min(m.y, y1) - 72 * s;
  const head = (u, out) => { const w = 1 - u; out.x = w * w * m.x + 2 * w * u * mx + u * u * x1; out.y = w * w * m.y + 2 * w * u * my + u * u * y1; };
  let px = m.x, py = m.y, len = 0;
  for (let i = 1; i <= 8; i++) { const o = { x: 0, y: 0 }; head(i / 8, o); len += Math.hypot(o.x - px, o.y - py); px = o.x; py = o.y; }
  const tailFrac = Math.min(0.38, (110 * s) / (len || 1));
  sp(C, { cell: 'glint', path: head, life: dur, s: 13 * s, s1: 18 * s, sp: 2, row: R.fire, flags: MAIN | E2, heatOff: 0.28, noiseK: 0.08, outline: 1.2, core: 1.5, fo: 1, tag: 'core', seed: C.rnd() });
  glow(C, 0, 0, 16 * s, { path: head, life: dur, a: 0.3, emit: true, fo: 1, row: R.fire });
  C.vfx.strip({ segs: 12, life: dur + 0.14, row: R.fire, flags: FLOW | E1, heatOff: 0.06, noiseK: 0.26, scroll: 2.6, fo: 0.88, es: 0.5, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (t, age, u, out) => { const hu = Math.min(1, age / dur); if (hu < 0.08) return false; const u0 = Math.max(0, hu - tailFrac); if (hu - u0 < 0.02) return false; head(u0 + (hu - u0) * t, out); return true; },
    width: (t) => 6.5 * s * Math.pow(t, 0.7) * Math.min(1, (1 - t) * 7 + 0.35) });
}
/** 星火回响 · 落点主形：一颗星火星 R0 82（大于普通命中约 56，小于焰心爆破）。两根火舌是中件。扭曲只一次。 */
function echoBlast(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 6 * s, R0 = 82 * s;
  starMain(C, x, y, R0, { row: R.fire, life: 0.24, rot: 0.18 });
  tongue(C, x - 8 * s, y + 6 * s, -PI / 2 - 0.35, 44 * s, { life: 0.36, delay: 0.03 });
  tongue(C, x + 12 * s, y + 8 * s, -PI / 2 + 0.4, 30 * s, { life: 0.32, delay: 0.05, emit: false });
  streaks(C, x, y, 3, -PI / 2, 0.85, { s: 6, sp0: 340, sp1: 760, life: 0.26, delay: 0.04, row: R.fire });
  C.vfx.distort({ x, y, r0: 0.32 * R0, r1: 1.55 * R0, w: 0.08, strength: 7, life: 0.26 });
  C.light(x, y, C.th.glow, 1.05, 260, 300);
  if (C.ord >= 1) embers(C, x, y, 2, { delay: 0.2, life: 0.62, row: R.fire });
}
/** 星火回响 · 配方键仍是 rose。画面是三道回响弧（徽记：一爆、三道弧），朝搭档张开；几颗星屑贴地送回搭档，留下星痕。弧宽 ≤ 0.2×82。 */
function echoArcs(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s;
  const mate = C.mate, ax = mate ? mate.x : (C.mz ? C.mz.x : x - 180 * s), ay = mate ? mate.y : (C.mz ? C.mz.y : y);
  const aim = Math.atan2(ay - y, ax - x), nx = -Math.sin(aim), ny = Math.cos(aim);
  const waves = [{ r: 50, W: 11, delay: 0.16, life: 0.5, heat: -0.02 }, { r: 76, W: 9, delay: 0.26, life: 0.52, heat: -0.08 }, { r: 104, W: 7, delay: 0.36, life: 0.5, heat: -0.14 }];
  for (const g of waves) arc3(C, { cx: x, cy: y, r: g.r, a0: aim - 1.05, sw: 2.1, sy: 0.58, W: g.W, life: g.life, delay: g.delay, reveal: 0.4, row: R.fire, heat: g.heat });
  const n = C.n(2), cpx = (x + ax) * 0.5, cpy = Math.max(y, ay) + 78 * s;
  for (let i = 0; i < n; i++) {
    const life = 0.5, delay = 0.18 + i * 0.05, off = (i - (n - 1) / 2) * 16 * s;
    const x1 = ax + nx * off * 0.35, y1 = ay + ny * off * 0.35, qx = cpx + nx * off;
    sp(C, { cell: 'glint', life, delay, s: 7 * s, s1: 11 * s, sp: 2, row: R.fire, flags: FLOW | E1, heatOff: 0.15, noiseK: 0.06, outline: 1, core: 1.1, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const w = 1 - u; out.x = w * w * x + 2 * w * u * qx + u * u * x1; out.y = w * w * y + 2 * w * u * cpy + u * u * y1; } });
  }
}

/** 落雪粒子（冰，不自发光）：从落点上方飘下来，左右摆，落到胸口附近。n 走 C.n。 */
function snowMotes(C, x, y, n, o) {
  o = o || {};
  const N = C.n(n), s = C.s;
  for (let i = 0; i < N; i++) {
    const life = 0.42 + (i % 3) * 0.04, delay = (o.delay || 0) + i * 0.025;
    const x0 = x + (C.rnd() - 0.5) * (o.spread || 100) * s, y0 = y - (70 + C.rnd() * 80) * s, y1 = y + (6 + C.rnd() * 16) * s;
    sp(C, { cell: 'frost', life, delay, s: (6 + (i % 3)) * s, s1: 3.2 * s, sp: 1.3, rot: C.rnd() * 0.6, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06,
      outline: 1.3, core: 0.3, e1: 1.05, es: 0.45, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const t = u * life; out.x = x0 + Math.sin(t * 7 + i) * 12 * s; out.y = y0 + (y1 - y0) * (t / life); } });
  }
}
/** 千霜葬 · 全体只放一次的霜晶主形 R0 78（葬的记号），每只敌人一道细弧。碎冰：霜晶旁迸出冰屑。 */
function frostTomb(C) {
  const p = centroid(C), n = once(C, 'tomb');
  foeList(C).forEach((f, j) => {
    arc3(C, { cx: f.x, cy: f.y, r: 86, a0: 3.15, sw: 2.8, rot: 0, sy: 0.42, W: 8, life: 0.28, delay: 0.02 + j * 0.03, row: R.iceLt, heat: -0.12, ice: true });
  });
  if (n === 0) {
    const x = p.x, y = p.y - 10 * C.s, s = C.s;
    frostMain(C, x, y, 78 * s, {});
    arc3(C, { cx: x, cy: y + 22 * s, r: 74, a0: 0.25, sw: 2.6, sy: 0.36, W: 8, life: 0.36, row: R.ice, heat: -0.12, ice: true });
    for (let i = 0; i < 4; i++) {
      const a = -0.4 + (i / 4) * TAU, x0 = x + Math.cos(a) * 118 * s, y0 = y + Math.sin(a) * 46 * s;
      const x1 = x + Math.cos(a) * 16 * s, y1 = y + Math.sin(a) * 8 * s, dl = 0.02 * i;
      const head = (u, out) => { out.x = x0 + (x1 - x0) * u; out.y = y0 + (y1 - y0) * u; };
      sp(C, { cell: 'icicle', path: head, life: 0.22, delay: dl, s: 9 * s, sy: 1.8, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.3, fo: 1, tag: 'shape', seed: C.rnd() });
    }
    chips(C, p.x, p.y, 3, -PI / 2, 1.15, { s: 7, life: 0.42, gy: 720, delay: 0.08, sp0: 160, sp1: 380 });
  } else if (C.at) frostMain(C, C.at.x, C.at.y, 28 * C.s, { lite: true });
}
function frostSlashLite(C) {
  rinSwingStrike(C);
  const x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y - 4, r: 70, a0: -2.4, sw: 2.2, rot: -0.2, sy: 0.55, W: 7, life: 0.24, delay: 0.02, row: R.ice, heat: -0.14, ice: true });
}
function frostDust(C) {
  const n = once(C, 'dust');
  chips(C, C.at.x, C.at.y, n === 0 ? 4 : 2, -PI / 2, 1.1, { s: 6, life: 0.4, gy: 700, delay: 0.04 });
}

/** 冰原坠雪 / 星落霜庭共用的扩散：冰棱弹头 + 霜白拖尾（测试要 cell icicle 且 row iceLt）。 */
function frostSpread3(C) {
  const src = C.at, s = C.s;
  foeList(C).forEach((f, j) => {
    if (Math.abs(f.x - src.x) < 4 && Math.abs(f.y - src.y) < 4) return;
    const dl = j * 0.04, dur = 0.22, mx = (src.x + f.x) / 2, my = (src.y + f.y) / 2 - 80 * s;
    const head = (u, out) => { const w = 1 - u, uu = u; out.x = w * w * src.x + 2 * w * uu * mx + uu * uu * f.x; out.y = w * w * src.y + 2 * w * uu * my + uu * uu * f.y; };
    sp(C, { cell: 'icicle', path: head, life: dur, delay: dl, s: 14 * s, sy: 1.7, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.4, fo: 1, tag: 'shape', seed: C.rnd() });
    C.vfx.strip({ segs: 12, life: dur, delay: dl, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, scroll: 0, fo: 0.85, es: 0.4, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
      path: (t, age, u, out) => { const hu = Math.min(1, Math.max(0, age / dur)); if (hu < 0.05) return false; head(hu * (0.2 + 0.8 * t), out); return true; },
      width: (t) => 6 * s * Math.pow(Math.sin(PI * Math.min(1, t)), 0.7) });
    sp(C, { cell: 'frost', x: f.x, y: f.y, s: 8 * s, s1: 20 * s, sp: 6, life: 0.2, delay: dl + dur, row: R.iceLt, flags: ICE.flags, heatOff: -0.1, outline: 1.4, core: 0.4, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
    chips(C, f.x, f.y, 2, -PI / 2, 1, { delay: dl + dur, s: 6, sp0: 140, sp1: 280, gy: 600 });
  });
}
/** 冰原坠雪命中：横穿的一根冰针（线形中件），主形是收尾的坠冰。 */
function glacierPierce(C) {
  rinSwingStrike(C);
  const x = C.at.x, y = C.at.y, s = C.s, dir = C.face || 1;
  sp(C, { cell: 'icicle', x, y, s: 11 * s, sy: 3.4, rot: dir > 0 ? 0.15 : PI - 0.15, life: 0.22, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.3, e1: 1.05, es: 0.45, fo: 0.9, tag: 'shape', seed: C.rnd() });
}
/** 冰原坠雪收尾主形：全体只砸一次。落点霜晶 R0 72，三根冰棱是中件（中 28 / 侧 16），周围落雪。 */
function glacierDrop(C) {
  const n = once(C, 'iceFall'), s = C.s, x = C.at.x, y = C.at.y;
  if (n > 0) {
    sp(C, { cell: 'frost', x, y, s: 8 * s, s1: 16 * s, sp: 6, life: 0.18, row: R.iceLt, flags: ICE.flags, heatOff: -0.1, outline: 1.3, core: 0.3, fo: 0.9, tag: 'shape', seed: C.rnd() });
    return;
  }
  const p = centroid(C), cx = p.x, cy = p.y - 70 * s;
  frostMain(C, cx, cy, 72 * s, { life: 0.5 });
  arc3(C, { cx, cy: cy - 6 * s, r: 96, a0: Math.PI + 0.35, sw: 2.3, sy: 0.32, W: 11, life: 0.42, row: R.iceLt, heat: -0.1, ice: true });
  snowMotes(C, cx, cy + 40 * s, 3, { delay: 0.02, spread: 140 });
  for (let i = 0; i < 3; i++) {
    const ox = (i - 1) * 36 * s, x1 = cx + ox, y1 = cy, big = i === 1, rad = (big ? 28 : 16) * s, dl = 0.04 * i;
    const x0 = x1 + 60 * s, y0 = y1 - 200 * s;
    const head = (u, out) => { const k = Math.min(1, u); out.x = x0 + (x1 - x0) * k; out.y = y0 + (y1 - y0) * k; };
    sp(C, { cell: 'icicle', path: head, life: 0.16, delay: dl, s: rad / 0.74 * 0.7, sy: 2.1, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.7, core: 0.4, fo: 1, tag: 'shape', seed: C.rnd() });
    chips(C, x1, y1, 2, -PI / 2, 0.8, { delay: dl + 0.16, s: 6, gy: 800 });
  }
}

/** 星落霜庭收尾：卡面是三道带霜尾的陨星落入同一座庭。贴地扁环是庭院，三根冰棱带霜尾落下，落点各一粒霜晶。不用星辉行，也不再放一座和千霜葬一样的大霜晶。 */
function frostCourt(C) {
  const n = once(C, 'court'), s = C.s;
  if (n > 0) { chips(C, C.at.x, C.at.y, 2, -PI / 2, 1, { s: 5, life: 0.36, gy: 500 }); return; }
  const p = centroid(C), x = p.x, y = p.y + 4 * s;
  ring(C, x, y + 12 * s, 16 * s, 84 * s, { life: 0.55, sy: 0.28, sp: 2.2, row: R.iceLt, emit: false, th: 0.2, heat: 0.35 });
  const spots = [[-46, 6], [2, -12], [50, 8]];
  for (let i = 0; i < spots.length; i++) {
    const x1 = x + spots[i][0] * s, y1 = y + spots[i][1] * s, x0 = x1 - 26 * s, y0 = y1 - 148 * s, dl = 0.05 * i, dur = 0.2;
    const head = (u, out) => { out.x = x0 + (x1 - x0) * u; out.y = y0 + (y1 - y0) * u; };
    sp(C, { cell: 'icicle', path: head, life: dur, delay: dl, s: 11 * s, sy: 2.15, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.35, fo: 1, tag: 'shape', seed: C.rnd() });
    C.vfx.strip({ segs: 10, life: dur + 0.14, delay: dl, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, scroll: 0, fo: 0.85, es: 0.4, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
      path: (t, age, u, out) => { const hu = Math.min(1, age / dur); if (hu < 0.06) return false; const u0 = Math.max(0, hu - 0.4); if (hu - u0 < 0.02) return false; head(u0 + (hu - u0) * t, out); return true; },
      width: (t) => 5 * s * Math.pow(Math.sin(PI * Math.min(1, t)), 0.7) });
    sp(C, { cell: 'frost', x: x1, y: y1, s: 6 * s, s1: 14 * s, sp: 6, life: 0.22, delay: dl + dur, row: R.iceLt, flags: ICE.flags, heatOff: -0.1, outline: 1.3, core: 0.3, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
  snowMotes(C, x, y, 3, { delay: 0.08, spread: 130 });
  chips(C, x, y, 2, -PI / 2, 1.1, { s: 5, delay: 0.24, gy: 560 });
}

/* ───────── 三角色稀有补齐（2026-11-24）─────────
 * 只补还没有 LOOK3 的 19 张。配方字符串、节拍、音效不动；aura / gunFlame / embers / orbit / ignite / 刻印样式留 v2。
 * 稀有读得出牌意，主形比罕见 / 普通更大；件数仍要少于同牌 v2（低画质 / 普通档 v2 会按 C.n 缩小，固定件数用 Math.min(设计数, C.n(小基数))）。
 * 能力牌（⑦）粒子 delay+life ≤ 1.05，靠出牌剪影描边 0.6s 托住下限，整段 busy 落在 0.5–1.25s。条带和扭曲都进 busy。
 * hl 从最后一段 hit 的 final 回调起算，不从 aoe 起。全体大形 once()。
 * block() 不读 LOOK3：大六角写进会被施放调用的母题，不登记 shield 键。
 * 精灵顶缘 ≈ y − s1×sy×0.74。头挂点存在且在胸口之上时，盾 / 刃的上沿停在下巴以下。拖拽行程 ≈ v/k。
 * 冰写死 R.ice / R.iceLt，碎甲 R.plate，盾框 R.block，寒雾 R.smoke。不加柔光团、不加 EMIT。新冰刃 heatOff −0.12（白面、冰川蓝暗边）。
 * es 是开始被吃掉的寿命比例（缺省 0.45）；要撑住的主形显式写 0.85–0.9。飞行尾用 flyTrail，不用已经落地的拖尾。 */

const _H = { x: 0, y: 0 };
/** 身前徽记点：脚底往上 78、朝面朝方向 84。出手者空则没有。 */
function emblemAt(C) {
  const src = C.src || C.srcFoot;
  if (!src) return null;
  const foot = C.srcFoot || src, s = C.s || 1, face = C.face || 1;
  return { x: src.x + 84 * face * s, y: foot.y - 78 * s };
}
/** 下巴以下：头挂点比胸口至少高 20px 才算数（测试宿主缺挂点会退回胸口）。 */
function chinY(C, ref) {
  if (!ref || !C.vfx || !C.vfx.anchor(ref, 'head', _H)) return null;
  const chest = ref === C.ref && C.at ? C.at.y : (ref === C.pid && C.src ? C.src.y : null);
  if (chest != null && _H.y > chest - 20) return null;
  return _H.y + 38;
}
/** 六角顶缘留在下巴下。s1 / sy 是四边形半宽和纵横比。 */
function hexFront(C, ref, x, y, s1, sy, o) {
  o = o || {};
  const chin = chinY(C, ref);
  if (chin != null) { const top = y - s1 * sy * 0.74; if (top < chin) y += chin - top; }
  return sp(C, { cell: 'hex', x, y, s: s1 * (o.k0 || 0.55), s1, sy, sp: o.sp || 5, life: o.life || 0.55, delay: o.delay || 0, rot: o.rot || 0, row: R.block,
    flags: FLOW | RIM, heatOff: 0.06, noiseK: 0.08, outline: o.outline != null ? o.outline : 1.7, core: 0.35, e1: 1.05, es: o.es != null ? o.es : 0.62, fo: 0.9, hold: o.hold || 0, tag: 'shape', seed: C.rnd() });
}
/** 飞行尾：头按 0–1 走完 dur，尾段按路径长裁到 ≤110 设计 px。ice 用霜白、不自发光。 */
function flyTrail(C, head, dur, o) {
  o = o || {};
  const s = C.s, tmp = { x: 0, y: 0 };
  head(0, tmp);
  let px = tmp.x, py = tmp.y, len = 0;
  for (let i = 1; i <= 8; i++) { head(i / 8, tmp); len += Math.hypot(tmp.x - px, tmp.y - py); px = tmp.x; py = tmp.y; }
  const tail = Math.min(0.4, (110 * s) / (len || 1)), ice = o.ice !== false, delay = o.delay || 0;
  C.vfx.strip({ segs: 12, life: dur + (o.linger != null ? o.linger : 0.1), delay, row: o.row != null ? o.row : (ice ? R.iceLt : R.fire),
    flags: ice ? ICE.flags : (FLOW | E1), heatOff: ice ? -0.08 : 0.06, heatK: ice ? 1.1 : 1, noiseK: ice ? 0.06 : 0.22, scroll: ice ? 0 : 2.2,
    fo: 0.88, es: 0.45, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (t, age, u, out) => { const hu = Math.min(1, age / dur); if (hu < 0.06) return false; const u0 = Math.max(0, hu - tail); if (hu - u0 < 0.02) return false; head(u0 + (hu - u0) * t, out); return true; },
    width: (t) => (o.W || 5) * s * Math.pow(t, 0.7) * Math.min(1, (1 - t) * 7 + 0.35) });
}
function iceRing(C, x, y, r0, r1, o) {
  o = o || {};
  ring(C, x, y, r0, r1, { life: o.life || 0.5, delay: o.delay || 0, sy: o.sy != null ? o.sy : 0.3, sp: o.sp || 2.1, layer: o.layer || 'under', emit: false, th: o.th || 0.22, row: o.row || R.iceLt, heat: o.heat != null ? o.heat : -0.1 });
}

/* —— 菲尔 · 永燃星核：焰心不塌掉，慢转，过半再跳一拍。gunFlame / embers 仍是 v2 —— */
function eternalCore(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, x = E.x, y = E.y;
  sp(C, { cell: 'glint', x, y, s: 22 * s, s1: 56 * s, sp: 1.5, vrot: 0.5, life: 0.9, row: R.fire, flags: MAIN | E2, heatOff: 0.12, heatK: 0.95, noiseK: 0.1, outline: 1.4, core: 2, e1: 1.05, es: 0.9, fo: 0.78, hold: HOLD, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'heart', x, y, s: 14 * s, s1: 32 * s, sp: 1.6, life: 0.9, row: R.fire, flags: MAIN | E2, heatOff: 0.22, noiseK: 0.18, nScroll: 0.7, outline: 1.2, core: 2.2, e1: 1.05, es: 0.9, fo: 0.8, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'heart', x, y, s: 20 * s, s1: 28 * s, sp: 3, life: 0.36, delay: 0.42, row: R.fire, flags: MAIN | E1, heatOff: 0.3, noiseK: 0.16, outline: 1, core: 1.6, es: 0.55, fo: 0.9, tag: 'shape', seed: C.rnd() });
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * TAU;
    sp(C, { cell: 'ember', life: 0.82, delay: 0.08, s: 7 * s, s1: 4.2 * s, sp: 1.2, row: R.ember, flags: F.CEL2 | E1, heatOff: 0.25, outline: 0.7, core: 0, fo: 0.75, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU * 1.35, r = (26 + 5 * Math.sin(u * TAU)) * s; out.x = x + Math.cos(a) * r; out.y = y + Math.sin(a) * r * 0.55; } });
  }
  ring(C, x, y, 18 * s, 64 * s, { life: 0.36, delay: 0.42, row: R.rose, th: 0.26 });
}
/* —— 菲尔 · 烈焰弹头：六发排成转轮再收紧，只在收紧时窜出一根火舌。不逐发闪光 —— */
function flameCylinder(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * TAU - PI / 2, delay = 0.04 + i * 0.04;
    const x0 = E.x + Math.cos(a0) * 36 * s, y0 = E.y + Math.sin(a0) * 36 * s;
    sp(C, { cell: 'bullet', x: x0, y: y0, life: 0.58, delay, s: 11 * s, sy: 0.68, align: true, row: R.fire, flags: MAIN | E1, heatOff: 0.2, noiseK: 0.12, outline: 1.2, core: 1.4, es: 0.75, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (36 - 28 * Math.max(0, (u - 0.55) / 0.45)) * s, a = a0 + u * 2.1; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r; } });
  }
  tongue(C, E.x, E.y + 4 * s, -PI / 2, 46 * s, { life: 0.34, delay: 0.48 });
  const R0 = 44 * s;
  sp(C, { cell: 'burst8', x: E.x, y: E.y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 8, life: 0.18, delay: 0.5, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.28, nScroll: 2, outline: 1.6, core: 2, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, E.x, E.y, 12 * s, { life: 0.06, delay: 0.5 });
}
/* —— 菲尔 · 焚天炉心：脚下六根火舌（三档长短），焰心比舌大 —— */
function furnaceCore(C) {
  const E = emblemAt(C); if (!E || !C.srcFoot) return;
  const s = C.s, f = C.srcFoot, lens = [44, 32, 22, 44, 32, 22];
  for (let i = 0; i < 6; i++) {
    const an = (i / 6) * TAU;
    tongue(C, f.x + Math.cos(an) * 86 * s, f.y + Math.sin(an) * 20 * s, -PI / 2 + (i - 2.5) * 0.12, lens[i] * s, { life: 0.38, delay: 0.05 + i * 0.035, layer: Math.sin(an) < 0 ? 'under' : undefined, emit: i % 2 === 0 });
  }
  sp(C, { cell: 'heart', x: E.x, y: E.y, s: 18 * s, s1: 56 * s, sp: 1.7, life: 0.8, row: R.fire, flags: MAIN | E2, heatOff: 0.16, noiseK: 0.2, nScroll: 0.8, outline: 1.4, core: 2.4, e1: 1.05, es: 0.88, fo: 0.8, hold: HOLD, tag: 'core', seed: C.rnd() });
  ring(C, E.x, E.y, 16 * s, 72 * s, { life: 0.32, delay: 0.42, row: R.fire, th: 0.28 });
}
/* —— 菲尔 · 枪林：五管成扇。搭档在身前（同排 280 内）就立到身后、画在演员下，高度 ≤96×缩放 —— */
function gunGrove(C) {
  if (!C.src || !C.srcFoot) return;
  const s = C.s, f = C.srcFoot, face = C.face || 1, mate = C.mate;
  const back = !!(mate && (mate.x - C.src.x) * face > 0 && Math.abs(mate.x - C.src.x) < 280 * s);
  const tubes = [];
  for (let i = 0; i < 5; i++) {
    const u = i / 4, span = (back ? 36 + u * 110 : 72 + u * 130) * s;
    const px = C.src.x + (back ? -1 : 1) * face * span;
    const py = f.y - 4 * s + Math.sin(u * PI) * (back ? -8 : 10) * s;
    const h = (70 + 26 * Math.sin(u * PI)) * s;
    const tx = px + face * (back ? -6 : 12) * s, ty = py - h;
    tubes.push({ px, py, tx, ty, delay: 0.06 + i * 0.05 });
  }
  for (const t of tubes) {
    C.vfx.strip({ segs: 8, life: 0.55, delay: t.delay, row: R.fire, flags: FLOW | RIM | E1, heatOff: 0.08, noiseK: 0.2, scroll: 1.1, fo: 0.85, es: 0.42, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'BEAM', layer: back ? 'under' : undefined,
      path: (k, age, u, out) => { const h = 1 - Math.pow(1 - Math.min(1, u / 0.28), 3); if (h < 0.02) return false; out.x = t.px + (t.tx - t.px) * k * h; out.y = t.py + (t.ty - t.py) * k * h; return true; },
      width: (k) => 8 * s * Math.pow(Math.sin(PI * Math.min(1, k)), 0.55) });
  }
  const m = tubes[2], an = Math.atan2(m.ty - m.py, m.tx - m.px);
  sp(C, { cell: 'muzzle', x: m.tx, y: m.ty, s: 12 * s, s1: 22 * s, sp: 6, rot: an, life: 0.16, delay: m.delay + 0.16, row: R.fire, flags: MAIN | E1, heatOff: 0.12, noiseK: 0.25, outline: 1.2, core: 2, es: 0.4, fo: 0.95, tag: 'core', layer: back ? 'under' : undefined, seed: C.rnd() });
}
/* —— 菲尔 · 星引焰弹：普通也播的轨道只留一颗火色星从枪口引到徽记；竖盘和五颗焰心在 @2 —— */
function shellGuide(C) {
  const E = emblemAt(C); if (!E || !C.mz) return;
  const s = C.s, m = C.mz, life = 0.36;
  sp(C, { cell: 'glint', x: m.x, y: m.y, life, s: 10 * s, s1: 16 * s, sp: 2, row: R.fire, flags: MAIN | E1, heatOff: 0.2, noiseK: 0.08, outline: 1.1, core: 1.3, fo: 1, tag: 'shape', seed: C.rnd(),
    path: (u, out) => { out.x = m.x + (E.x - m.x) * u; out.y = m.y + (E.y - m.y) * u; } });
}
function shellDisc(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  sp(C, { cell: 'sigil', x: E.x, y: E.y, s: 16 * s, s1: 48 * s, sp: 2.2, vrot: 1.3, life: 0.7, row: R.fire, flags: MAIN, heatOff: 0.04, noiseK: 0.12, outline: 1.2, core: 0, es: 0.75, fo: 0.85, tag: 'shape', seed: C.rnd() });
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * TAU;
    sp(C, { cell: 'heart', x: E.x, y: E.y, life: 0.52, delay: 0.08, s: 9 * s, s1: 13 * s, row: R.fire, flags: MAIN | E1, heatOff: 0.18, noiseK: 0.14, outline: 1.1, core: 1.4, es: 0.7, fo: 0.85, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = 40 * s * (1 - 0.82 * u * u), a = a0 + u * 4; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.72; } });
  }
  const R0 = 40 * s;
  sp(C, { cell: 'burst8', x: E.x, y: E.y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 8, life: 0.16, delay: 0.55, row: R.fire, flags: MAIN | RAD | E1, outline: 1.5, core: 2, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
}

/* —— 露缇亚 · 星盾裁决：每段盾色弧 + 胸口前的六角；裁决的 X 从 verdict 起 0.17s（配方 hl 0.18）—— */
function shieldCut(C) {
  const s = C.s, x = C.at.x, y = C.at.y, dir = C.face || 1, alt = (C.hit | 0) % 2 ? -1 : 1;
  arc3(C, { cx: x, cy: y, r: 96, a0: alt > 0 ? 3.4 : -0.25, sw: alt > 0 ? 2.5 : -2.5, rot: alt * -0.3, sy: 0.55, W: 12, life: 0.28, row: R.block, heat: 0.02, emit: false });
  const hx = x - dir * 38 * s, hy = y + 16 * s;
  hexFront(C, C.ref, hx, hy, 64 * s, 1.2, { life: 0.26, sp: 6 });
  const n = Math.min(3, C.n(2));
  for (let i = 0; i < n; i++) {
    const a = (dir > 0 ? 0 : PI) + (C.rnd() - 0.5) * 1.1, v = lerp(160, 240, C.rnd()) * s;
    sp(C, { cell: 'hex', x: hx, y: hy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.35, k: 4, gy: 360, s: 8 * s, sy: 1.15, rot: a, life: 0.32, row: R.block, flags: FLOW | RIM, outline: 1, core: 0, es: 0.55, fo: 0.8, tag: 'spark', seed: C.rnd() });
  }
}
function shieldVerdict3(C) {
  const s = C.s, x = C.at.x, y = C.at.y, dir = C.face || 1;
  hexFront(C, C.ref, x - dir * 36 * s, y + 12 * s, 58 * s, 1.15, { life: 0.2, sp: 7, es: 0.5 });
  let y0 = y - 70 * s, y1 = y + 70 * s;
  const chin = chinY(C, C.ref);
  if (chin != null && y0 < chin) y0 = chin;
  const t = 0.17;
  beam3(C, x - 120 * s, y0, x + 120 * s, y1, 14, { life: 0.32, delay: t, row: R.block, heat: 0.02, emit: false });
  beam3(C, x + 120 * s, y0, x - 120 * s, y1, 10, { life: 0.32, delay: t + 0.02, row: R.thread, heat: 0.04, emit: false });
  const R0 = 48 * s;
  sp(C, { cell: 'burst8', x, y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 8, life: 0.2, delay: t, row: R.block, flags: MAIN | RAD | E1, heatOff: 0.04, noiseK: 0.22, outline: 1.5, core: 1.6, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU, v = (180 + (i % 3) * 40) * s;
    sp(C, { cell: 'hex', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.45, k: 3.2, gy: 420, s: 9 * s, sy: 1.15, rot: a, life: 0.4, delay: t, row: R.block, flags: FLOW | RIM, outline: 1.1, core: 0, es: 0.55, fo: 0.85, tag: 'spark', seed: C.rnd() });
  }
  ring(C, x, y, 20 * s, 90 * s, { life: 0.28, delay: t, row: R.block, th: 0.24 });
  C.vfx.distort({ x, y, r0: 24 * s, r1: 120 * s, w: 0.08, strength: 6, life: 0.24, delay: t });
  KIT.decal(C, 'crack', C.atFoot.x, C.atFoot.y, 90, { row: R.block, life: 0.7, delay: t });
}
/* —— 露缇亚 · 星图满天：每敌星座连线 + 一颗小流星（普通也播）。主星只在 starburst 里飞 0.50s，落地对齐 hl 0.54 —— */
function skyMap(C) {
  const s = C.s, nG = Math.min(3, C.n(2));
  foeList(C).forEach((f, j) => {
    const pts = [];
    for (let i = 0; i < nG; i++) {
      const px = f.x + (i - (nG - 1) / 2) * 26 * s, py = f.y + (i % 2 ? 10 : -8) * s;
      pts.push({ x: px, y: py });
      sp(C, { cell: 'glint', x: px, y: py, s: 7 * s, s1: 12 * s, sp: 3, life: 0.42, delay: j * 0.03, row: R.star, flags: MAIN | E1, heatOff: 0.12, noiseK: 0.06, outline: 1, core: 1, es: 0.6, fo: 0.85, tag: 'shape', seed: C.rnd() });
    }
    for (let i = 0; i + 1 < pts.length; i++) beam3(C, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 3, { life: 0.36, delay: j * 0.03, row: R.thread, heat: 0.08, emit: false });
    const x1 = f.x, y1 = f.y - 4 * s, x0 = x1 + 70 * s, y0 = y1 - 150 * s, dur = 0.26, delay = 0.04 + j * 0.04;
    const head = (u, out) => { out.x = x0 + (x1 - x0) * u; out.y = y0 + (y1 - y0) * u; };
    sp(C, { cell: 'glint', x: x0, y: y0, path: head, life: dur, delay, s: 11 * s, s1: 16 * s, sp: 2, row: R.star, flags: MAIN | E1, heatOff: 0.16, noiseK: 0.08, outline: 1.1, core: 1.2, fo: 1, tag: 'shape', seed: C.rnd() });
    flyTrail(C, head, dur, { delay, ice: false, row: R.star, W: 5, linger: 0.08 });
  });
}
function skyBurst(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s;
  if (once(C, 'sky')) {
    sp(C, { cell: 'glint', x, y: y - 20 * s, s: 8 * s, s1: 14 * s, sp: 4, life: 0.28, row: R.star, flags: MAIN | E1, heatOff: 0.1, outline: 1, core: 1, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
    return;
  }
  const x0 = x + 120 * s, y0 = y - 200 * s, dur = 0.5;
  const head = (u, out) => { out.x = x0 + (x - x0) * u; out.y = y0 + (y - y0) * u; };
  sp(C, { cell: 'glint', x: x0, y: y0, path: head, life: dur, s: 16 * s, s1: 26 * s, sp: 2, row: R.star, flags: MAIN | E2, heatOff: 0.2, noiseK: 0.08, outline: 1.3, core: 1.6, fo: 1, tag: 'core', seed: C.rnd() });
  flyTrail(C, head, dur, { ice: false, row: R.star, W: 7, linger: 0.06 });
  C.vfx.emit({ delay: 0.48, dur: 0.0001, tick() { starMain(C, x, y, 76 * s, { life: 0.22 }); streaks(C, x, y, 4, -PI / 2, 0.8, { s: 6, row: R.star, life: 0.24 }); C.vfx.distort({ x, y, r0: 28 * s, r1: 130 * s, w: 0.08, strength: 7, life: 0.24 }); return false; } });
}
/* —— 露缇亚 · 银河剑阵：六柄浅扇，显式朝向，射出约 200px、上下分量夹住 —— */
function galaxyFan(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face >= 0 ? 1 : -1, base = face > 0 ? 0 : PI;
  for (let i = 0; i < 6; i++) {
    const a = base + (i - 2.5) * 0.16;
    const ox = Math.cos(a) * 44 * s, oy = Math.max(-28 * s, Math.min(28 * s, Math.sin(a) * 44 * s));
    let dy = Math.sin(a) * 200 * s; dy = Math.max(-36 * s, Math.min(36 * s, dy));
    const dx = Math.cos(a) * 200 * s;
    sp(C, { cell: 'sword', x: E.x + ox, y: E.y + oy, life: 0.72, delay: i * 0.03, s: 28 * s, sy: 0.55, rot: a, row: R.star, flags: MAIN | E1, heatOff: 0.04, noiseK: 0.1, outline: 1.2, core: 1, es: 0.72, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { if (u < 0.42) { out.x = E.x + ox; out.y = E.y + oy; } else { const k = (u - 0.42) / 0.58; const w = k * k; out.x = E.x + ox + dx * w; out.y = E.y + oy + dy * w; } } });
  }
}
function galaxyDisc(C) {
  if (!C.srcFoot) return;
  const s = C.s, f = C.srcFoot;
  sp(C, { cell: 'sigil', x: f.x, y: f.y, s: 28 * s, s1: 78 * s, sp: 2.4, sy: 0.32, vrot: 0.8 * (C.face || 1), life: 0.8, layer: 'under', row: R.star, flags: MAIN, heatOff: 0.02, noiseK: 0.1, outline: 1.1, core: 0, es: 0.75, fo: 0.85, tag: 'shape', seed: C.rnd() });
  ring(C, f.x + (C.face || 1) * 20 * s, f.y, 24 * s, 150 * s, { life: 0.6, sy: 0.26, layer: 'under', th: 0.22, row: R.star });
}
/* —— 露缇亚 · 晨星誓约：徽记点一颗晨星 + 四道 X，向上不超过 40×缩放 —— */
function oathStar(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 18 * s, s1: 64 * s, sp: 1.8, vrot: 0.35, life: 0.9, row: R.star, flags: MAIN | E2, heatOff: 0.08, noiseK: 0.1, outline: 1.5, core: 2, e1: 1.05, es: 0.88, fo: 0.8, tag: 'core', seed: C.rnd() });
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + i * PI / 2, L = 52 * s;
    let dx = Math.cos(a) * L, dy = Math.sin(a) * L;
    if (dy < -40 * s) dy = -40 * s;
    beam3(C, E.x, E.y, E.x + dx, E.y + dy, 5, { life: 0.36, delay: 0.18 + i * 0.02, row: i % 2 ? R.thread : R.star, heat: -0.04, emit: i % 2 === 0 });
  }
  ring(C, E.x, E.y, 16 * s, 58 * s, { life: 0.4, delay: 0.16, row: R.star, th: 0.24 });
}
/* —— 露缇亚 · 星河不息：腰前椭圆一直转，不流完就灭 —— */
function riverLoop(C) {
  if (!C.srcFoot) return;
  const s = C.s, f = C.srcFoot, cx = C.src.x + (C.face || 1) * 70 * s, cy = f.y - 70 * s, rx = 78 * s, ry = 22 * s;
  const loop = (row, rad, W, life, spin) => C.vfx.strip({ segs: 24, life, row, flags: FLOW | RIM | (row === R.thread ? 0 : E1), heatOff: 0.02, noiseK: 0.16, scroll: 1.4, fo: 0.85, es: 0.5, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: (t, age, u, out) => { const a = t * TAU + age * spin; out.x = cx + Math.cos(a) * rx * rad; out.y = cy + Math.sin(a) * ry * rad; return true; },
    width: (t) => W * s * Math.pow(Math.sin(PI * Math.min(1, t)), 0.55) });
  loop(R.star, 1, 7, 0.95, 2.1);
  loop(R.thread, 0.72, 3, 0.9, 2.6);
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * TAU;
    sp(C, { cell: 'glint', life: 0.9, s: 8 * s, s1: 12 * s, row: R.star, flags: MAIN | E1, heatOff: 0.16, noiseK: 0.06, outline: 1, core: 1, es: 0.8, fo: 0.85, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU * 1.3; out.x = cx + Math.cos(a) * rx; out.y = cy + Math.sin(a) * ry; } });
  }
}
/* —— 露缇亚 · 星海无垠：脚下两道大环，星只升到腰 —— */
function starOcean(C) {
  if (!C.srcFoot) return;
  const s = C.s, f = C.srcFoot, face = C.face || 1, cx = f.x + face * 36 * s;
  ring(C, cx, f.y, 30 * s, 280 * s, { life: 0.7, sy: 0.26, layer: 'under', th: 0.2, row: R.star });
  ring(C, cx, f.y, 22 * s, 200 * s, { life: 0.62, delay: 0.1, sy: 0.26, layer: 'under', th: 0.16, row: R.thread, emit: false });
  const E = emblemAt(C);
  if (E) sp(C, { cell: 'glint', x: E.x, y: E.y, s: 12 * s, s1: 36 * s, sp: 2, life: 0.75, row: R.star, flags: MAIN | E1, heatOff: 0.1, noiseK: 0.08, outline: 1.2, core: 1.4, es: 0.8, fo: 0.85, tag: 'shape', seed: C.rnd() });
  for (let i = 0; i < 4; i++) {
    const x0 = f.x + face * (30 + i * 28) * s, y0 = f.y - 20 * s, y1 = f.y - 80 * s;
    sp(C, { cell: 'glint', x: x0, y: y0, life: 0.6, delay: 0.06 * i, s: 8 * s, s1: 11 * s, row: i % 2 ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.14, outline: 1, core: 1, es: 0.7, fo: 0.8, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { out.x = x0 + Math.sin(u * 6 + i) * 6 * s; out.y = y0 + (y1 - y0) * u; } });
  }
}
/* —— 露缇亚 · 万星守誓：星盘 + 水平荆棘 + 三星冠。大盾在 morningStar 里（block 不走 LOOK3）—— */
function crownDial(C) {
  if (!C.srcFoot) return;
  const s = C.s, f = C.srcFoot;
  sp(C, { cell: 'sigil', x: f.x, y: f.y, s: 24 * s, s1: 70 * s, sp: 2.2, sy: 0.3, vrot: 0.7 * (C.face || 1), life: 0.75, layer: 'under', row: R.star, flags: MAIN, outline: 1.1, core: 0, es: 0.75, fo: 0.85, tag: 'shape', seed: C.rnd() });
  ring(C, f.x, f.y, 18 * s, 110 * s, { life: 0.55, sy: 0.28, layer: 'under', th: 0.2, row: R.thread, emit: false });
}
function crownThorns(C) {
  if (!C.srcFoot) return;
  const s = C.s, f = C.srcFoot, n = Math.min(6, C.n(3)), face = C.face || 1;
  for (let i = 0; i < n; i++) {
    const a = (face > 0 ? 0 : PI) + (i - (n - 1) / 2) * (n > 1 ? 0.42 : 0);
    const x = f.x + face * 16 * s, y = f.y - 6 * s, v = 160 * s;
    sp(C, { cell: 'thorn', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * 18 * s, k: 4, life: 0.46, s: 16 * s, sy: 0.7, align: true, row: R.star, flags: MAIN, outline: 1.2, core: 0, es: 0.55, fo: 0.85, tag: 'shape', seed: C.rnd() });
  }
}
function crownStar(C) {
  const E = emblemAt(C); if (!E || !C.src) return;
  const s = C.s;
  for (let i = 0; i < 3; i++) {
    const big = i === 1;
    sp(C, { cell: 'glint', x: E.x + (i - 1) * 18 * s, y: E.y - (big ? 34 : 28) * s, s: (big ? 12 : 8) * s, s1: (big ? 28 : 18) * s, sp: 3, life: 0.75, delay: 0.04 * i, row: R.star, flags: MAIN | E1, heatOff: 0.12, noiseK: 0.08, outline: 1.2, core: 1.3, es: 0.75, fo: 0.88, tag: 'shape', seed: C.rnd() });
  }
  hexFront(C, C.pid, C.src.x + (C.face || 1) * 34 * s, C.src.y + 18 * s, 64 * s, 1.15, { life: 0.7, es: 0.7 });
}

/* —— 凛 · 碎铠冰華：甲片走霜甲，冰華走冰。普通档甲片更少、霜晶不带环和扭曲 —— */
function armorBloomSweep(C) {
  const s = C.s, rare = C.ord >= 2, fs = foeList(C), origin = fs.length ? fs : [{ x: C.at.x, y: C.at.y, fx: C.atFoot.x, fy: C.atFoot.y }];
  const nPlate = rare ? 5 : Math.min(3, C.n(2));
  for (let i = 0; i < nPlate; i++) {
    const f = origin[i % origin.length], a = (i / Math.max(1, nPlate)) * TAU;
    const vx = Math.cos(a) * 220 * s, vy = Math.max(-80 * s, Math.sin(a) * 40 * s);
    sp(C, { cell: 'icicle', x: f.x, y: f.y, vx, vy, k: 3.2, life: 0.36, s: (12 + (i % 3) * 3) * s, sy: 0.55, align: true, row: R.plate, flags: ICE.flags, heatOff: 0.04, heatK: 1, noiseK: 0.06, outline: 1.3, core: 0.2, es: 0.6, fo: 0.85, tag: 'shape', seed: C.rnd() });
  }
  origin.forEach((f, j) => arc3(C, { cx: f.x, cy: f.y + 6 * s, r: 70, a0: 0.4, sw: 2.3, sy: 0.36, W: 7, life: 0.3, delay: 0.08 + j * 0.03, row: R.iceLt, heat: -0.12, ice: true }));
  const p = centroid(C);
  if (rare) frostMain(C, p.x, p.y - 6 * s, 64 * s, { life: 0.36 });
  else sp(C, { cell: 'frost', x: p.x, y: p.y - 6 * s, s: 14 * s, s1: 36 * s, sp: 5, life: 0.28, delay: 0.1, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.08, outline: 1.8, core: 1.2, es: 0.5, fo: 0.9, tag: 'core', seed: C.rnd() });
}
function armorPierce(C) {
  rinSwingStrike(C);
  const s = C.s, dir = C.face >= 0 ? 1 : -1, x = C.at.x, y = C.at.y;
  sp(C, { cell: 'icicle', x, y, s: 22 * s, s1: 40 * s, sy: 0.42, rot: dir > 0 ? 0.12 : PI - 0.12, life: 0.24, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.3, es: 0.55, fo: 0.9, hold: HOLD, tag: 'shape', seed: C.rnd() });
  if (C.ord >= 1) chips(C, x, y, 2, dir > 0 ? -0.2 : PI + 0.2, 0.5, { s: 6, life: 0.32, gy: 720, sp0: 140, sp1: 280 });
}
function armorDust(C) {
  if (once(C, 'armorDust') === 0) snowMotes(C, C.atFoot.x, C.atFoot.y - 8 * C.s, 3, { delay: 0.02, spread: 80 });
  else chips(C, C.at.x, C.at.y, 2, -PI / 2, 0.7, { s: 5, life: 0.32, gy: 640 });
}
/* —— 凛 · 凛冬一断：一根贯穿躯干的大冰棱，比雪际一线的霜晶更大。蓄势复用 frostCharge3 ——
 * 普通 + 低画质 tk < 0.5 时 v2 蓄势只剩约 4 个精灵，收剑环会多出 1 个，所以这一档不放环。 */
function winterCharge(C) { frostCharge3(C, { ring: (C.tk || 1) >= 0.5 }); }
function severCleave(C, a) {
  rinSwingStrike(C);
  const sz = (a && a.size) || 1.5, s = C.s, x = C.at.x, y = C.at.y, d = C.face >= 0 ? 1 : -1;
  let y0 = y - 36 * s;
  const chin = chinY(C, C.ref);
  if (chin != null && y0 < chin + 6 * s) y0 = chin + 6 * s;
  const x0 = x - d * 70 * s, x1 = x + d * 36 * s, y1 = y + 80 * s;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, an = Math.atan2(y1 - y0, x1 - x0), S1 = (100 * sz * s) / 1.5;
  sp(C, { cell: 'icicle', x: mx, y: my, s: S1 * 0.72, s1: S1, sy: 0.36, rot: an, life: 0.42, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.8, core: 0.4, e1: 1.05, es: 0.55, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'frost', x: mx, y: my, s: 8 * s, s1: 16 * s, sp: 5, life: 0.22, row: R.iceLt, flags: ICE.flags, heatOff: -0.08, heatK: 1.1, noiseK: 0.06, outline: 1.3, core: 0.4, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
  chips(C, mx, my, 2, -PI / 2, 0.8, { s: 6, life: 0.36, gy: 800, delay: 0.04 });
  C.vfx.distort({ x: mx, y: my, r0: 16 * s, r1: 90 * s, w: 0.08, strength: 6, life: 0.26 });
  wisp(C, C.atFoot.x, C.atFoot.y - 6 * s, { h: 34, w: 5, life: 0.48, delay: 0.08, row: R.smoke, a: 0.55 });
}
function severPierce(C) {
  const s = C.s, x = C.at.x, y = C.at.y + 28 * s;
  sp(C, { cell: 'icicle', x, y, s: 16 * s, s1: 34 * s, sy: 0.42, rot: -PI / 2, life: 0.36, delay: 0.16, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.3, es: 0.55, fo: 0.9, hold: HOLD, tag: 'shape', seed: C.rnd() });
}
/* —— 凛 · 霜镜：立在胸口以下的竖冰棱，两侧钢灰边是给的甲。尖刺从镜缘水平出去 —— */
function frostMirror(C) {
  if (!C.src) return;
  const s = C.s, face = C.face || 1, x = C.src.x + face * 8 * s, y = C.src.y + 52 * s;
  sp(C, { cell: 'icicle', x, y, s: 42 * s, s1: 60 * s, sy: 0.45, rot: PI / 2, life: 0.8, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.7, core: 0.35, es: 0.78, fo: 0.9, tag: 'shape', seed: C.rnd() });
  for (const sg of [-1, 1]) sp(C, { cell: 'icicle', x: x + sg * 22 * s, y: y + 6 * s, s: 30 * s, s1: 48 * s, sy: 0.35, rot: PI / 2, life: 0.75, row: R.plate, flags: ICE.flags, heatOff: 0.02, heatK: 1, noiseK: 0.05, outline: 1.2, core: 0.15, es: 0.75, fo: 0.88, tag: 'shape', seed: C.rnd() });
  sp(C, { cell: 'frost', x, y: C.src.y + 16 * s, s: 12 * s, s1: 26 * s, sp: 4, life: 0.7, row: R.iceLt, flags: ICE.flags, heatOff: -0.08, heatK: 1.1, noiseK: 0.06, outline: 1.3, core: 0.4, es: 0.7, fo: 0.88, tag: 'shape', seed: C.rnd() });
  C.vfx.distort({ x, y, r0: 18 * s, r1: 70 * s, w: 0.1, strength: 5, life: 0.28, sy: 1.4 });
}
function mirrorSpikes(C) {
  if (!C.src) return;
  const s = C.s, face = C.face || 1, n = Math.min(5, C.n(3)), x0 = C.src.x + face * 28 * s, y0 = C.src.y + 12 * s;
  for (let i = 0; i < n; i++) {
    const a = (face > 0 ? 0 : PI) + (i - (n - 1) / 2) * (n > 1 ? 0.32 : 0);
    sp(C, { cell: 'icicle', x: x0, y: y0, vx: Math.cos(a) * 160 * s, vy: Math.sin(a) * 16 * s, k: 4, life: 0.4, s: 12 * s, sy: 0.55, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.3, core: 0.25, es: 0.55, fo: 0.85, tag: 'shape', seed: C.rnd() });
  }
}
/* —— 凛 · 三环尽解：脚下三道冰环依次张开，最后一道碎成冰屑。不往胸口收人脸 —— */
function ringsOpen(C) {
  if (!C.srcFoot) return;
  const f = C.srcFoot, s = C.s;
  iceRing(C, f.x, f.y, 18 * s, 78 * s, { life: 0.48, row: R.iceLt });
  iceRing(C, f.x, f.y, 28 * s, 120 * s, { life: 0.48, delay: 0.14, row: R.ice });
  iceRing(C, f.x, f.y, 40 * s, 168 * s, { life: 0.46, delay: 0.28, row: R.iceLt });
}
function ringsBreak(C) {
  if (!C.srcFoot) return;
  chips(C, C.srcFoot.x, C.srcFoot.y - 4 * C.s, 3, -PI / 2, 1.05, { delay: 0.42, s: 6, life: 0.34, gy: 680, sp0: 90, sp1: 200 });
}
/* —— 凛 · 雪国无声：慢的地面霜环 + 落雪，不爆、不扭曲 —— */
function silenceField(C) {
  if (!C.srcFoot) return;
  const f = C.srcFoot, s = C.s;
  iceRing(C, f.x, f.y, 16 * s, 86 * s, { life: 0.9, sy: 0.3, sp: 1.15, row: R.ice, th: 0.18, heat: -0.06 });
}
function silenceSnow(C) {
  if (!C.srcFoot) return;
  snowMotes(C, C.srcFoot.x, C.srcFoot.y - 10 * C.s, 3, { delay: 0.04, spread: 90 });
}
/* —— 凛 · 凛冬将至：贴地低弧把霜铺到敌人脚下。有敌人就一定发出冰棱和霜白尾 —— */
function winterSpread(C) {
  const src = C.srcFoot || C.src; if (!src) return;
  const s = C.s;
  foeList(C).forEach((f, j) => {
    if (Math.abs(f.x - src.x) < 4 && Math.abs(f.y - src.y) < 4) return;
    const x0 = src.x, y0 = src.y, x1 = f.x, y1 = f.y, cx = (x0 + x1) / 2, cy = Math.max(y0, y1) + 32 * s;
    const dur = 0.32, delay = j * 0.05;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * x0 + 2 * w * u * cx + u * u * x1; out.y = w * w * y0 + 2 * w * u * cy + u * u * y1; };
    sp(C, { cell: 'icicle', x: x0, y: y0, path: head, life: dur, delay, s: 14 * s, sy: 1.5, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.3, fo: 1, tag: 'shape', seed: C.rnd() });
    flyTrail(C, head, dur, { delay, ice: true, row: R.iceLt, W: 5, linger: 0.08 });
    sp(C, { cell: 'frost', x: x1, y: y1 + 8 * s, s: 7 * s, s1: 16 * s, sp: 5, life: 0.22, delay: delay + dur, row: R.iceLt, flags: ICE.flags, heatOff: -0.08, outline: 1.2, core: 0.3, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
  });
}
function winterDust(C) {
  const f = C.srcFoot || C.atFoot;
  if (once(C, 'winterDust') === 0) snowMotes(C, f.x, f.y - 8 * C.s, 3, { spread: 100 });
  else chips(C, C.at.x, C.at.y, 2, -PI / 2, 0.6, { s: 5, life: 0.3, gy: 600 });
}
/* —— 凛 · 映月：冰上的浅盘读成月。大盾在 halo 里，不登记 shield，也不用月色行 —— */
function moonGather(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(4, C.n(2));
  for (let i = 0; i < n; i++) {
    const x0 = E.x + (i - (n - 1) / 2) * 14 * s, y0 = E.y - 36 * s;
    sp(C, { cell: 'frost', x: x0, y: y0, life: 0.5, delay: i * 0.04, s: 8 * s, s1: 5 * s, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, outline: 1.1, core: 0.3, es: 0.6, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { out.x = x0 + (E.x - x0) * u; out.y = y0 + (E.y - y0) * u; } });
  }
}
function moonDisc(C) {
  const E = emblemAt(C); if (!E || !C.src) return;
  const s = C.s;
  sp(C, { cell: 'frost', x: E.x, y: E.y, s: 14 * s, s1: 42 * s, sp: 2, sy: 0.42, life: 0.8, layer: 'under', row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, outline: 1.4, core: 0.5, es: 0.8, fo: 0.88, tag: 'shape', seed: C.rnd() });
  iceRing(C, E.x, E.y, 12 * s, 48 * s, { life: 0.55, sy: 0.55, layer: 'high', row: R.ice, th: 0.2 });
  hexFront(C, C.pid, C.src.x + (C.face || 1) * 32 * s, C.src.y + 18 * s, 64 * s, 1.15, { life: 0.7, es: 0.7 });
}

/* ───────── 罕见补齐（2026-11-24，露缇亚 19 / 菲尔 16 / 凛 16 / 通用 4 / 双人 4 = 59 张，加已有 roseRapid / flowBarrage 共 61 张全部覆盖）─────────
 * 配方、节拍（hl / lead / 顿帧）、音效、第三轮色板不动；既有 32 张稀有与 5 张小样 LOOK3 原样保留。
 * 尺幅介于普通（R0 ~56）与稀有（R0 88–111）之间：罕见高光攻击主形 R0 68–80，非高光攻击 58–68，技能 / 能力 / 伏星读得出牌名与徽记且 ≤ 1.05s 清场。
 * 凛的冰系仍严格守住 R.ice / R.iceLt / R.plate / R.block / R.smoke / R.ink、零柔光团、零 EMIT；chargeSlash 翻开 0 条带、命中恰 2 条带；frostVine 始终出 icicle + R.iceLt。
 * 友方连线一律走胸口下方弧（drop 60–80），盾 / 徽记用 chinY / emblemAt 避脸；伏星翻开 / 盖下兼容 C.slot / C.foe 缺省（vfx_edges 遍历）。 */

/** 安全下弧连线：从 (x0,y0) 经下方控制点飞到 (x1,y1)，绕开两人头部 ROI。 */
function allyArc(C, x0, y0, x1, y1, dur, o) {
  o = o || {};
  const s = C.s, d = Math.hypot(x1 - x0, y1 - y0);
  if (d < 14 * s) return;
  const ice = !!o.ice, row = o.row != null ? o.row : (ice ? R.iceLt : R.thread), delay = o.delay || 0;
  const cx = (x0 + x1) * 0.5, cy = Math.max(y0, y1) + (o.drop != null ? o.drop : 68) * s;
  const head = (u, out) => { const w = 1 - u; out.x = w * w * x0 + 2 * w * u * cx + u * u * x1; out.y = w * w * y0 + 2 * w * u * cy + u * u * y1; };
  sp(C, { cell: o.cell || (ice ? 'frost' : 'glint'), x: x0, y: y0, path: head, life: dur, delay, s: (o.s0 || 9) * s, s1: (o.s1 || 14) * s, sp: 2.5, align: !!o.align,
    row, flags: ice ? ICE.flags : (MAIN | E2), heatOff: ice ? -0.06 : 0.2, heatK: ice ? 1.1 : 1, noiseK: 0.08, outline: 1.2, core: ice ? 0.4 : 1.4, fo: 1, tag: 'shape', seed: C.rnd() });
  flyTrail(C, head, dur, { delay, ice, row: o.trailRow != null ? o.trailRow : row, W: o.W || 4.5, linger: 0.08 });
}
/** 脚下刻环底座（贴地、演员之下，不遮脸）。 */
function footSigil(C, f, s1, o) {
  o = o || {};
  if (!f) return;
  const s = C.s, ice = !!o.ice, row = o.row != null ? o.row : (ice ? R.ice : R.star);
  sp(C, { cell: 'sigil', x: f.x, y: f.y, s: s1 * 0.42 * s, s1: s1 * s, sp: 2.6, sy: 0.3, vrot: (o.vrot != null ? o.vrot : 0.9) * (C.face || 1),
    life: o.life || 0.62, delay: o.delay || 0, layer: 'under', row, flags: ice ? ICE.flags : MAIN, heatOff: ice ? -0.08 : 0.04, heatK: ice ? 1.1 : 1, noiseK: 0.08,
    outline: 1.1, core: 0, es: 0.72, fo: 0.86, tag: 'shape', seed: C.rnd() });
  if (o.ring !== false) ring(C, f.x, f.y, s1 * 0.35 * s, s1 * 1.55 * s, { life: (o.life || 0.62) * 0.8, delay: o.delay || 0, sy: 0.28, layer: 'under', th: 0.22, row: o.ringRow != null ? o.ringRow : row, emit: !ice });
}
/** 任意色行且避下巴的六角护盾（双人盾 / 双层盾用）。 */
function hexColor(C, ref, x, y, s1, sy, row, o) {
  o = o || {};
  const chin = chinY(C, ref);
  if (chin != null) { const top = y - s1 * sy * 0.74; if (top < chin) y += chin - top; }
  return sp(C, { cell: 'hex', x, y, s: s1 * (o.k0 || 0.55), s1, sy, sp: o.sp || 5, life: o.life || 0.52, delay: o.delay || 0, rot: o.rot || 0, row,
    flags: o.ice ? ICE.flags : (FLOW | RIM | (o.emit ? E1 : 0)), heatOff: o.heat != null ? o.heat : 0.06, noiseK: 0.08, outline: o.outline != null ? o.outline : 1.6, core: 0.35, e1: 1.05, es: o.es != null ? o.es : 0.62, fo: 0.9, tag: 'shape', seed: C.rnd() });
}
/** 准星锁紧：外圈收紧 + 中心亮星。 */
function scopeLock(C, x, y, R0, row, o) {
  o = o || {};
  const s = C.s, life = o.life || 0.44, delay = o.delay || 0;
  sp(C, { cell: 'scope', x, y, s: R0 * 1.55 * s, s1: R0 * s, sp: 3.2, vrot: o.vrot != null ? o.vrot : 1.4, life, delay, row, flags: MAIN | E1,
    heatOff: 0.06, noiseK: 0.1, outline: 1.3, core: 0.6, es: 0.68, fo: 0.88, tag: 'shape', seed: C.rnd() });
  ring(C, x, y, R0 * 1.3 * s, R0 * 0.45 * s, { life: life * 0.6, delay, sp: 2.2, th: 0.32, row });
  sp(C, { cell: 'glint', x, y, s: 7 * s, s1: R0 * 0.52 * s, sp: 6, life: life * 0.7, delay: delay + 0.12, row: o.coreRow != null ? o.coreRow : row,
    flags: MAIN | E2, heatOff: 0.24, noiseK: 0.08, outline: 1.1, core: 1.4, es: 0.55, fo: 0.9, tag: 'core', seed: C.rnd() });
}
/** 伏星盖下 v3（兼容 slot 缺省；0 条带）。 */
function trapSet3(C, row, o) {
  o = o || {};
  const t = C.slot || C.at; if (!t) return;
  const s = C.s, ice = !!o.ice;
  sp(C, { cell: o.cell || 'sigil', x: t.x, y: t.y - 52 * s, vy: 240 * s, k: 4.2, s: 28 * s, s1: 20 * s, sp: 3, vrot: ice ? 1.5 : 2.6, life: 0.34,
    row, flags: ice ? ICE.flags : (MAIN | E1), heatOff: ice ? -0.08 : 0.1, heatK: ice ? 1.1 : 1, noiseK: 0.08, outline: 1.3, core: ice ? 0.4 : 1, es: 0.7, fo: 0.9, tag: 'shape', seed: C.rnd() });
  ring(C, t.x, t.y, 28 * s, 10 * s, { life: 0.28, delay: 0.12, sp: 2.2, th: 0.36, row, emit: !ice });
  if (o.double) ring(C, t.x, t.y, 40 * s, 16 * s, { life: 0.3, delay: 0.06, sp: 2, th: 0.26, row: R.block, emit: !ice });
}
/** 伏星翻开 v3（兼容 slot 缺省；0 条带，满足 chargeSlash 单测 strips === before）。 */
function trapFlip3(C, row, o) {
  o = o || {};
  const t = C.slot || C.at; if (!t) return;
  const s = C.s, ice = !!o.ice, n = o.sparks != null ? o.sparks : (ice ? 2 : 3);
  sp(C, { cell: 'sigil', x: t.x, y: t.y, s: 22 * s, s1: 58 * s, sp: 5, vrot: 2.8, life: 0.36, row, flags: ice ? ICE.flags : (MAIN | E1),
    heatOff: ice ? -0.08 : 0.12, heatK: ice ? 1.1 : 1, noiseK: 0.1, outline: 1.4, core: ice ? 0.3 : 1, es: 0.45, fo: 0.9, tag: 'shape', seed: C.rnd() });
  ring(C, t.x, t.y, 14 * s, 62 * s, { life: 0.28, sp: 4.5, th: 0.3, row, emit: !ice });
  if (n > 0) {
    if (ice) chips(C, t.x, t.y, n, -PI / 2, 1.3, { s: 6.5, sp0: 160, sp1: 360, gy: 560, life: 0.34 });
    else streaks(C, t.x, t.y, n, 0, PI, { s: 5.5, sp0: 260, sp1: 560, life: 0.24, gy: 180, row });
  }
}
/** 延后在目标 / 指定点放星芒主形（对齐配方 hl 秒）。 */
function starMainAt(C, x, y, R0, delay, o) {
  o = o || {};
  const run = () => {
    starMain(C, x, y, R0, o);
    if (o.streaks) streaks(C, x, y, o.streaks, o.ang != null ? o.ang : -PI / 2, o.half != null ? o.half : PI, { s: 6.2, sp0: 360, sp1: 820, life: 0.28, row: o.row != null ? o.row : R.star, delay: 0.02 });
    if (o.drift && C.ord >= 1) drift3(C, x, y, o.drift, { delay: 0.08, life: 0.65, row: o.row != null ? o.row : R.star });
    if (o.crack && C.atFoot) KIT.decal(C, 'crack', o.fx != null ? o.fx : C.atFoot.x, o.fy != null ? o.fy : C.atFoot.y, o.crack, { row: o.row != null ? o.row : R.star, life: 0.85 });
  };
  if (delay > 0) C.vfx.emit({ delay, dur: 0.0001, tick() { run(); return false; } });
  else run();
}
/** 点夹在下巴以下的安全纵坐标。 */
function belowChin(C, ref, y, pad) {
  const ch = chinY(C, ref);
  return ch != null && y < ch + (pad || 0) ? ch + (pad || 0) : y;
}

/* ── 一、露缇亚 · 罕见（19 张）── */

/** 星辉乱舞：轻盈交替细弧 → 五道风车斩痕（0..0.14s）→ 0.18s 中心八芒星高光（对齐 hl=0.2）。 */
function danceSlash(C) {
  const alt = (C.hit | 0) % 2 ? -1 : 1, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y - 4, r: 84, a0: alt > 0 ? -2.6 : 2.6, sw: alt > 0 ? 2.4 : -2.4, rot: alt * -0.35, sy: 0.56, W: 8, life: 0.24, row: R.star, heat: -0.1 });
  if (C.ord >= 1) arc3(C, { cx: x, cy: y - 4, r: 94, a0: alt > 0 ? -2.6 : 2.6, sw: alt > 0 ? 2.4 : -2.4, rot: alt * -0.35, sy: 0.56, W: 3.5, life: 0.25, delay: 0.02, row: R.thread, heat: 0.08, emit: false });
}
function danceGlint(C) {
  const s = C.s, x = C.at.x + (C.rnd() - 0.5) * 14 * s, y = C.at.y - 6 * s + (C.rnd() - 0.5) * 10 * s, R0 = 24 * s;
  glow(C, x, y, 1.4 * R0, { life: 0.14, a: 0.24, emit: true, row: R.star });
  sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 8, rot: (C.rnd() - 0.5) * 0.5, life: 0.15, row: R.star, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.26, nScroll: 2, outline: 1.2, core: 1.4, es: 0.4, fo: 0.95, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.26 * R0, { life: 0.05, row: R.star });
}
function danceDust(C) { drift3(C, C.at.x, C.at.y, 2, { life: 0.55, r: 24 }); }
function danceWhirl(C) {
  const x = C.at.x, y = C.at.y - 6 * C.s, s = C.s;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU, cx = x + Math.cos(a) * 14 * s, cy = y + Math.sin(a) * 10 * s, alt = i % 2 ? -1 : 1;
    arc3(C, { cx, cy, r: 84 + (i % 3) * 10, a0: alt > 0 ? 3.3 : -0.2, sw: alt > 0 ? 2.5 : -2.5, rot: a * 0.65, sy: 0.44, W: 11, life: 0.28, delay: i * 0.028, reveal: 0.16, row: i % 2 ? R.thread : R.star, heat: -0.04 });
    sp(C, { cell: 'glint', x: cx + Math.cos(a) * 46 * s, y: cy + Math.sin(a) * 28 * s, s: 8 * s, s1: 16 * s, sp: 6, life: 0.2, delay: i * 0.028 + 0.03, row: i % 2 ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.08, outline: 1.3, core: 1.2, es: 0.45, fo: 0.9, tag: 'spark', seed: C.rnd() });
  }
}
function danceBurst(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 6 * s, R0 = 76 * s;
  C.vfx.emit({ delay: 0.16, dur: 0.0001, tick() {
    stack3(C, x, y, R0, { row: R.star, life: 0.26, main() {
      under(C, x, y, 1.35 * R0, { a: 0.34, life: 0.26 });
      sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.74, s1: R0 / 0.74 * 1.06, sp: 8, rot: 0.08, life: 0.26, row: R.star, flags: MAIN | RAD | E1, heatOff: -0.08, noiseK: 0.26, nScroll: 2.2, outline: 2.0, core: 2.2, es: 0.42, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
      sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.48, s1: R0 / 0.74 * 0.68, sp: 8, rot: 0.08 + PI / 4, life: 0.24, row: R.thread, flags: MAIN | RAD | E2, heatOff: 0.1, noiseK: 0.22, nScroll: 2.0, outline: 1.6, core: 1.8, es: 0.44, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    } });
    streaks(C, x, y, 4, -PI / 2, PI, { s: 6.5, sp0: 360, sp1: 820, life: 0.28, row: R.thread, delay: 0.02 });
    if (C.ord >= 1) drift3(C, x, y, 3, { delay: 0.08, life: 0.65, row: R.star });
    return false;
  } });
}

/** 破晓一击：淡金剑尖蓄光 → 水平地平线细光 + 破晓大弯弧 → 0.07s 日出八芒星 R0 80（对齐 hl=0.08）。 */
function dawnArc(C) {
  const x = C.at.x, y = C.at.y - 6 * C.s, s = C.s, dir = C.face || 1;
  arc3(C, { cx: x - dir * 8 * s, cy: y + 6 * s, r: 102, a0: dir > 0 ? 3.4 : -0.25, sw: dir > 0 ? 2.7 : -2.7, rot: dir * -0.25, sy: 0.68, W: 11, life: 0.28, row: R.thread, heat: -0.04 });
  streaks(C, x, y, 3, -PI / 2, 0.9, { s: 6, sp0: 360, sp1: 760, life: 0.24, row: R.thread, gy: 120 });
  if (C.ord < 1) starMain(C, x, y, 44 * s, { row: R.thread, life: 0.18, ground: false });
}
function dawnBladeMain(C, a) {
  const sz = (a && a.size) || 1, s = C.s, x = C.at.x, y = C.at.y, dir = C.face || 1;
  beam3(C, x - 190 * s * sz, y + 26 * s, x + 190 * s * sz, y + 26 * s, 6 * sz, { life: 0.34, row: R.thread, heat: 0.08 });
  arc3(C, { cx: x - dir * 8 * s, cy: y + 10 * s, r: 128 * sz, a0: dir > 0 ? 2.55 : PI - 2.55, sw: dir > 0 ? 2.5 : -2.5, rot: dir * -0.18, sy: 0.68, W: 13 * sz, life: 0.34, delay: 0.02, row: R.thread, heat: -0.02 });
  starMainAt(C, x, y - 4 * s, 80 * s * sz, 0.07, { row: R.thread, life: 0.26, streaks: 5, ang: -PI / 2, half: 1.05, drift: 3 });
}

/** 破晓连锋：与破晓一击拉开——双锋交叉（淡金 + 星辉）→ 0.07s 斜角八芒星 R0 72×size（对齐 hl=0.08）。 */
function dawnComboHit(C) {
  const x = C.at.x, y = C.at.y - 4 * C.s, s = C.s;
  arc3(C, { cx: x, cy: y, r: 90, a0: -2.5, sw: 2.35, rot: -0.35, sy: 0.56, W: 9, life: 0.26, row: R.thread, heat: -0.04 });
  arc3(C, { cx: x, cy: y, r: 84, a0: 2.5, sw: -2.35, rot: 0.35, sy: 0.56, W: 7, life: 0.26, delay: 0.025, row: R.star, heat: -0.08 });
  if (C.ord < 1) starMain(C, x, y, 42 * s, { row: R.thread, life: 0.18, ground: false });
}
function dawnComboFinale(C, a) {
  const sz = (a && a.size) || 0.85, s = C.s, x = C.at.x, y = C.at.y - 4 * s;
  beam3(C, x - 115 * s * sz, y - 64 * s * sz, x + 115 * s * sz, y + 64 * s * sz, 10 * sz, { life: 0.32, delay: 0.02, row: R.thread, heat: 0.06 });
  beam3(C, x + 115 * s * sz, y - 64 * s * sz, x - 115 * s * sz, y + 64 * s * sz, 8 * sz, { life: 0.32, delay: 0.04, row: R.star, heat: 0.02 });
  starMainAt(C, x, y, 74 * s * sz, 0.07, { row: R.thread, life: 0.24, rot: PI / 4, streaks: 4, drift: 2 });
}

/** 流星雨：每敌两颗坠星（飞尾 ≤110）→ 一颗主星 0.22→0.44s 砸下，0.44s 开 R0 78 主星（对齐 hl=0.47）。 */
function rainShower(C) {
  const s = C.s, foes = foeList(C), list = foes.length ? foes : [{ x: C.at.x, y: C.at.y, fx: C.atFoot.x, fy: C.atFoot.y }];
  const per = C.ord >= 1 ? 2 : 1;
  list.forEach((f, j) => {
    for (let i = 0; i < per; i++) {
      const ox = (i ? 22 : -18) * s, x1 = f.x + ox, y1 = f.y + (i ? 10 : -8) * s, x0 = x1 + 110 * s, y0 = y1 - 210 * s, dl = 0.04 * j + 0.07 * i, dur = 0.18;
      const head = (u, out) => { out.x = x0 + (x1 - x0) * u; out.y = y0 + (y1 - y0) * u; };
      sp(C, { cell: 'glint', x: x0, y: y0, path: head, life: dur, delay: dl, s: 10 * s, s1: 15 * s, sp: 2.5, row: R.star, flags: MAIN | E1, heatOff: 0.14, noiseK: 0.08, outline: 1.1, core: 1.2, fo: 1, tag: 'shape', seed: C.rnd() });
      flyTrail(C, head, dur, { delay: dl, ice: false, row: R.star, W: 5, linger: 0.07 });
      C.vfx.emit({ delay: dl + dur, dur: 0.0001, tick() {
        sp(C, { cell: 'glint', x: x1, y: y1, s: 18 * s, s1: 28 * s, sp: 7, life: 0.18, row: R.star, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.24, outline: 1.3, core: 1.4, es: 0.42, fo: 0.92, tag: 'core', seed: C.rnd() });
        ring(C, x1, f.fy, 12 * s, 54 * s, { life: 0.22, sy: 0.28, layer: 'under', th: 0.24, row: R.star });
        return false;
      } });
    }
  });
  const p = C.at, f = C.atFoot, x0 = p.x + 150 * s, y0 = p.y - 260 * s, dlM = 0.22, durM = 0.22;
  const headM = (u, out) => { out.x = x0 + (p.x - x0) * u; out.y = y0 + (p.y - y0) * u; };
  sp(C, { cell: 'glint', x: x0, y: y0, path: headM, life: durM, delay: dlM, s: 15 * s, s1: 24 * s, sp: 2.5, row: R.star, flags: MAIN | E2, heatOff: 0.2, noiseK: 0.08, outline: 1.3, core: 1.6, fo: 1, tag: 'core', seed: C.rnd() });
  flyTrail(C, headM, durM, { delay: dlM, ice: false, row: R.star, W: 8, linger: 0.06 });
  flyTrail(C, headM, durM, { delay: dlM + 0.02, ice: false, row: R.thread, W: 3.5, linger: 0.05 });
  starMainAt(C, p.x, p.y - 4 * s, 78 * s, dlM + durM, { row: R.star, life: 0.24, streaks: 5, drift: 3, crack: 110, fx: f.x, fy: f.y });
}
function rainGlintLite(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  sp(C, { cell: 'glint', x, y, s: 12 * s, s1: 20 * s, sp: 7, life: 0.16, row: R.star, flags: MAIN | E1, heatOff: 0.08, outline: 1.2, core: 1.2, es: 0.45, fo: 0.9, tag: 'shape', seed: C.rnd() });
}

/** 星芒倍增：落点一颗星分裂成两颗并排绕转（星辉 + 淡金）。 */
function multiplyCast(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s;
  footSigil(C, C.srcFoot, 54, { life: 0.46, ring: false });
  under(C, x, y, 48 * s, { a: 0.24, life: 0.38 });
  sp(C, { cell: 'glint', x, y, s: 18 * s, s1: 38 * s, sp: 6, life: 0.2, row: R.star, flags: MAIN | E2, heatOff: 0.16, outline: 1.4, core: 1.6, es: 0.45, fo: 0.9, tag: 'core', seed: C.rnd() });
  for (let i = 0; i < 2; i++) {
    const sg = i ? 1 : -1;
    sp(C, { cell: 'glint', x, y, life: 0.48, delay: 0.14, s: 14 * s, s1: 24 * s, sp: 4, row: i ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.12, outline: 1.2, core: 1.4, es: 0.65, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const a = sg * (0.2 + u * 2.3), r = (10 + 36 * (1 - Math.pow(1 - u, 3))) * s; out.x = x + Math.cos(a) * r; out.y = y + Math.sin(a) * r * 0.55; } });
  }
  ring(C, x, y, 16 * s, 68 * s, { life: 0.34, delay: 0.14, row: R.star, th: 0.26 });
  drift3(C, x, y, 2, { delay: 0.18, life: 0.55, row: R.thread });
}

/** 星辉呼应：徽记点一颗星向外张开两道回响弧 + 三颗腰前绕转星屑。 */
function echoCallOrbit(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1, aim = face > 0 ? 0 : PI;
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 12 * s, s1: 32 * s, sp: 3.5, vrot: 0.5, life: 0.72, row: R.star, flags: MAIN | E2, heatOff: 0.12, noiseK: 0.08, outline: 1.3, core: 1.6, es: 0.78, fo: 0.85, tag: 'core', seed: C.rnd() });
  arc3(C, { cx: E.x, cy: E.y, r: 42, a0: aim - 0.9, sw: 1.8, sy: 0.72, W: 6, life: 0.42, delay: 0.1, reveal: 0.35, row: R.star, heat: 0 });
  arc3(C, { cx: E.x, cy: E.y, r: 62, a0: aim - 0.85, sw: 1.7, sy: 0.72, W: 4, life: 0.44, delay: 0.2, reveal: 0.35, row: R.thread, heat: 0.08, emit: false });
  const n = Math.min(3, C.n(2));
  for (let i = 0; i < n; i++) {
    const a0 = (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'glint', x: E.x, y: E.y, life: 0.7, delay: 0.06, s: 7 * s, s1: 10 * s, row: i % 2 ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.14, outline: 1, core: 1, es: 0.72, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU * 1.1; out.x = E.x + Math.cos(a) * 34 * s; out.y = E.y + Math.sin(a) * 14 * s; } });
  }
}

/** 星辉剑势：徽记点三柄星剑依次升起（中大侧小，画在演员下 + 压在下巴下）。 */
function momentumBlades(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(3, C.n(2));
  for (let i = 0; i < n; i++) {
    const mid = i === 1 || n === 1, ox = (i - (n - 1) / 2) * 24 * s, sz = (mid ? 30 : 22) * s;
    const y0 = E.y + 18 * s, y1 = belowChin(C, C.pid, E.y - (mid ? 34 : 22) * s, sz * 0.6);
    sp(C, { cell: 'sword', x: E.x + ox, y: y0, life: 0.64, delay: 0.06 + i * 0.05, s: sz * 0.7, s1: sz, sp: 4, sy: 0.6, rot: -PI / 2,
      row: mid ? R.thread : R.star, flags: MAIN | E1, heatOff: mid ? 0.14 : 0.06, noiseK: 0.1, outline: 1.2, core: 1.2, es: 0.68, fo: 0.88, layer: 'under', tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = E.x + ox; out.y = y0 + (y1 - y0) * k; } });
  }
  if (C.srcFoot) ring(C, C.srcFoot.x + (C.face || 1) * 40 * s, C.srcFoot.y, 16 * s, 86 * s, { life: 0.44, sy: 0.28, layer: 'under', th: 0.22, row: R.star });
}

/** 守誓光环：伏星格挡六角 + 淡金誓约环。 */
function oathHaloSet(C) { trapSet3(C, R.block, { cell: 'hex' }); }
function oathHaloFlip(C) { trapFlip3(C, R.block); }
function oathHaloShield(C) {
  const s = C.s, t = C.at || C.src, fx = t.x + (C.face || 1) * 34 * s, fy = t.y + 14 * s;
  hexFront(C, C.ref || C.pid, fx, fy, 54 * s, 1.2, { life: 0.56, es: 0.65 });
  ring(C, fx, fy, 20 * s, 64 * s, { life: 0.36, sy: 0.48, row: R.thread, th: 0.24 });
  streaks(C, fx, fy, 3, C.face > 0 ? 0 : PI, 1.1, { s: 5.5, sp0: 220, sp1: 480, life: 0.26, row: R.thread });
}

/** 星垣誓约：双层星垣伏星（内盾外星）。 */
function starOathSet(C) { trapSet3(C, R.star, { double: true }); }
function starOathFlip(C) { trapFlip3(C, R.star); }
function starOathShield(C) {
  const s = C.s, t = C.at || C.src, fx = t.x + (C.face || 1) * 34 * s, fy = t.y + 14 * s;
  hexFront(C, C.ref || C.pid, fx, fy, 46 * s, 1.18, { life: 0.56, es: 0.7 });
  hexColor(C, C.ref || C.pid, fx, fy, 62 * s, 1.18, R.star, { life: 0.52, delay: 0.04, emit: true, es: 0.58 });
  if (C.atFoot) ring(C, C.atFoot.x, C.atFoot.y, 18 * s, 92 * s, { life: 0.42, sy: 0.28, layer: 'under', th: 0.22, row: R.block });
}

/** 守望之誓：剑尖星光 + 徽记点护盾冠星。 */
function watchOathAura(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  swordCharge3(C, { dur: 0.2, row: R.star });
  hexFront(C, C.pid, E.x, E.y + 6 * s, 42 * s, 1.15, { life: 0.68, es: 0.72 });
  sp(C, { cell: 'glint', x: E.x, y: belowChin(C, C.pid, E.y - 26 * s, 16 * s), s: 10 * s, s1: 22 * s, sp: 4, life: 0.66, delay: 0.08, row: R.thread, flags: MAIN | E2, heatOff: 0.16, outline: 1.2, core: 1.4, es: 0.72, fo: 0.88, tag: 'core', seed: C.rnd() });
  if (C.srcFoot) ring(C, C.srcFoot.x, C.srcFoot.y, 18 * s, 96 * s, { life: 0.5, sy: 0.28, layer: 'under', th: 0.22, row: R.star });
}

/** 荆棘光环：脚下一圈水平弹出的星棘 + 地环。 */
function thornAuraRing(C) {
  if (!C.srcFoot) return;
  const f = C.srcFoot, s = C.s, n = Math.min(6, C.n(4));
  ring(C, f.x, f.y, 22 * s, 108 * s, { life: 0.48, sy: 0.28, layer: 'under', th: 0.24, row: R.star });
  for (let i = 0; i < n; i++) {
    const an = (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'thorn', x: f.x + Math.cos(an) * 26 * s, y: f.y - 16 * s + Math.sin(an) * 10 * s, vx: Math.cos(an) * 130 * s, vy: Math.sin(an) * 24 * s, k: 3.8,
      life: 0.46, s: 15 * s, sy: 0.72, align: true, row: i % 2 ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.06, outline: 1.2, core: 0.5, es: 0.55, fo: 0.86, tag: 'shape', seed: C.rnd() });
  }
}

/** 星棘光纹（与荆棘光环拉开）：徽记点旋转星盘 + 六个带刺六芒顶点 + 小盾闪。 */
function thornSigilRing(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(6, C.n(4));
  sp(C, { cell: 'sigil', x: E.x, y: E.y, s: 18 * s, s1: 42 * s, sp: 3, vrot: 1.4, life: 0.68, row: R.star, flags: MAIN | E1, heatOff: 0.06, outline: 1.2, core: 0, es: 0.74, fo: 0.86, tag: 'shape', seed: C.rnd() });
  for (let i = 0; i < n; i++) {
    const a = -PI / 2 + (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'thorn', x: E.x, y: E.y, life: 0.52, delay: 0.05 + i * 0.025, s: 12 * s, sy: 0.7, rot: a, row: R.thread, flags: MAIN | E1, heatOff: 0.14, outline: 1.1, core: 0.5, es: 0.58, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (20 + 24 * (1 - Math.pow(1 - u, 3))) * s; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.72; } });
  }
  hexFront(C, C.pid, E.x, E.y + 4 * s, 36 * s, 1.15, { life: 0.5, delay: 0.06, es: 0.62 });
}

/** 星链共守：两人身前双盾 + 胸口下方星链相连。 */
function chainGuardDial(C) {
  const s = C.s, src = C.src; if (!src) return;
  const fx = src.x + (C.face || 1) * 34 * s, fy = src.y + 16 * s;
  hexFront(C, C.pid, fx, fy, 50 * s, 1.18, { life: 0.62, es: 0.68 });
  if (C.mate) {
    allyArc(C, src.x, src.y + 16 * s, C.mate.x, C.mate.y + 16 * s, 0.2, { row: R.block, trailRow: R.thread, cell: 'hex', s0: 8, s1: 11, drop: 64 });
    hexFront(C, C.mateId, C.mate.x + (C.face || 1) * 32 * s, C.mate.y + 16 * s, 44 * s, 1.18, { life: 0.58, delay: 0.16, es: 0.68 });
  } else footSigil(C, C.srcFoot, 58, { row: R.block, life: 0.5 });
}

/** 星辉授予：脚下星盘 + 目标星芒标记 + 胸下淡金授星弧飞向搭档。 */
function starGrantCast(C) {
  const s = C.s;
  footSigil(C, C.srcFoot, 56, { row: R.star, life: 0.48 });
  if (C.at && C.at !== C.src) {
    sp(C, { cell: 'glint', x: C.at.x, y: C.at.y, s: 14 * s, s1: 30 * s, sp: 6, life: 0.34, row: R.star, flags: MAIN | E1, heatOff: 0.1, outline: 1.3, core: 1.4, es: 0.55, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
}
function starGrantMote(C) {
  if (!C.mate || !C.src) return;
  const s = C.s, dur = 0.24;
  allyArc(C, C.src.x, C.src.y + 14 * s, C.mate.x, C.mate.y + 14 * s, dur, { row: R.thread, cell: 'glint', s0: 12, s1: 18, drop: 72, W: 6.5 });
  ring(C, C.mate.x, C.mate.y + 12 * s, 14 * s, 58 * s, { life: 0.34, delay: dur, sy: 0.52, row: R.thread, th: 0.32 });
  drift3(C, C.mate.x, C.mate.y + 12 * s, 2, { delay: dur + 0.04, life: 0.55, row: R.thread });
}

/** 盾爆：身前星盾爆裂 → 盾色横扫冲击波扫过全体敌人（即使 0 格挡演示也完整可读）。 */
function shieldBurstHalo(C) {
  const s = C.s, src = C.src; if (!src) return;
  const fx = src.x + (C.face || 1) * 42 * s, fy = src.y + 14 * s;
  hexFront(C, C.pid, fx, fy, 56 * s, 1.18, { life: 0.34, es: 0.24 });
  core(C, fx, fy, 14 * s, { life: 0.07, row: R.block });
  const n = Math.min(4, C.n(3));
  for (let i = 0; i < n; i++) {
    const a = (C.face > 0 ? 0 : PI) + (i - (n - 1) / 2) * 0.48, v = lerp(220, 380, C.rnd()) * s;
    sp(C, { cell: 'hex', x: fx, y: fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.45, k: 3.5, gy: 360, s: 9 * s, sy: 1.15, rot: a, life: 0.36, row: R.block, flags: FLOW | RIM | E1, outline: 1.1, core: 0.3, es: 0.5, fo: 0.85, tag: 'spark', seed: C.rnd() });
  }
}
function shieldBurstSweep(C) {
  const s = C.s, foes = foeList(C), list = foes.length ? foes : [{ x: C.at.x, y: C.at.y, fx: C.atFoot.x, fy: C.atFoot.y }];
  const p = centroid(C);
  arc3(C, { cx: p.x, cy: p.y + 6 * s, r: 126, a0: 3.25, sw: 2.8, sy: 0.38, W: 13, life: 0.32, row: R.block, heat: 0.04 });
  ring(C, p.x, list[0].fy, 28 * s, 178 * s, { life: 0.38, sy: 0.26, layer: 'under', th: 0.26, row: R.block });
  list.forEach((f, j) => {
    const dl = 0.03 * j, R0 = (j === 0 ? 52 : 38) * s;
    under(C, f.x, f.y, 1.2 * R0, { a: j === 0 ? 0.26 : 0.18, life: 0.22 });
    sp(C, { cell: 'hex', x: f.x, y: f.y, s: R0 * 0.72, s1: R0 * 1.15, sp: 7, sy: 1.18, life: 0.26, delay: dl, row: R.block, flags: MAIN | E1, heatOff: 0.08, outline: 1.6, core: 0.5, es: 0.36, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
    core(C, f.x, f.y, 0.24 * R0, { life: 0.06, delay: dl, row: R.block });
    if (j === 0) streaks(C, f.x, f.y, 4, C.face > 0 ? 0 : PI, 1.1, { s: 6, row: R.block, life: 0.26, delay: dl });
  });
}
function shieldBurstBash(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y, r: 74, a0: -2.4, sw: 2.2, sy: 0.55, W: 8, life: 0.22, row: R.block, heat: 0.02 });
  sp(C, { cell: 'hex', x: x - (C.face || 1) * 24 * s, y, s: 26 * s, s1: 42 * s, sp: 6, sy: 1.15, life: 0.24, row: R.block, flags: FLOW | RIM, outline: 1.4, core: 0.3, es: 0.45, fo: 0.9, tag: 'shape', seed: C.rnd() });
}

/** 以牙还牙：双交错棘弧 + 前刺反击尖芒 + 护盾闪。 */
function toothThorns(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1, n = Math.min(4, C.n(3));
  arc3(C, { cx: E.x, cy: E.y, r: 52, a0: -1.4, sw: 2.2, rot: -0.25, sy: 0.65, W: 7, life: 0.34, row: R.star, heat: 0 });
  arc3(C, { cx: E.x, cy: E.y, r: 48, a0: 1.4, sw: -2.2, rot: 0.25, sy: 0.65, W: 6, life: 0.34, delay: 0.03, row: R.thread, heat: 0.06 });
  for (let i = 0; i < n; i++) {
    const a = (face > 0 ? 0 : PI) + (i - (n - 1) / 2) * 0.44, v = 180 * s;
    sp(C, { cell: 'thorn', x: E.x, y: E.y, vx: Math.cos(a) * v, vy: Math.sin(a) * 28 * s, k: 3.8, life: 0.42, delay: 0.04, s: 15 * s, sy: 0.72, align: true, row: i % 2 ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.1, outline: 1.3, core: 0.6, es: 0.52, fo: 0.88, tag: 'shape', seed: C.rnd() });
  }
}
function toothDial(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  ring(C, E.x, E.y, 14 * s, 64 * s, { life: 0.36, sy: 0.56, row: R.thread, th: 0.26 });
  hexFront(C, C.pid, E.x - (C.face || 1) * 14 * s, E.y + 4 * s, 40 * s, 1.15, { life: 0.48, delay: 0.05, es: 0.64 });
}

/** 星刻之刃：剑刃流光星刻 + 徽记点两柄前指的刻星飞剑（与星辉剑势的竖升剑阵区分）。 */
function starEdgeBlades(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1, ang = face > 0 ? 0 : PI;
  swordCharge3(C, { dur: 0.24, row: R.thread });
  for (let i = 0; i < 2; i++) {
    const oy = (i ? 14 : -14) * s, dl = 0.08 + i * 0.06;
    sp(C, { cell: 'sword', x: E.x, y: E.y + oy, life: 0.58, delay: dl, s: 24 * s, s1: 30 * s, sp: 4, sy: 0.52, rot: ang,
      row: i ? R.thread : R.star, flags: MAIN | E1, heatOff: 0.1, noiseK: 0.1, outline: 1.2, core: 1.2, es: 0.68, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = E.x + face * (-10 + 38 * k) * s; out.y = E.y + oy; } });
  }
  sp(C, { cell: 'glint', x: E.x + face * 36 * s, y: E.y, s: 10 * s, s1: 24 * s, sp: 5, life: 0.4, delay: 0.18, row: R.thread, flags: MAIN | E2, heatOff: 0.2, outline: 1.1, core: 1.4, es: 0.55, fo: 0.9, tag: 'core', seed: C.rnd() });
}

/** 星律：卡面是星辉天平——水平横梁 + 两端对称平明星 + 中心支点淡金星 + 刻盘。 */
function starRuleOrbit(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  sp(C, { cell: 'sigil', x: E.x, y: E.y, s: 16 * s, s1: 42 * s, sp: 2.5, vrot: 0.7, life: 0.74, row: R.star, flags: MAIN, heatOff: 0.02, outline: 1.1, core: 0, es: 0.74, fo: 0.86, tag: 'shape', seed: C.rnd() });
  beam3(C, E.x - 42 * s, E.y, E.x + 42 * s, E.y, 4, { life: 0.62, delay: 0.06, row: R.thread, heat: 0.08 });
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 12 * s, s1: 28 * s, sp: 3.5, life: 0.72, row: R.thread, flags: MAIN | E2, heatOff: 0.18, outline: 1.2, core: 1.6, es: 0.78, fo: 0.88, tag: 'core', seed: C.rnd() });
  for (const sg of [-1, 1]) {
    sp(C, { cell: 'glint', x: E.x + sg * 40 * s, y: E.y, life: 0.64, delay: 0.1, s: 11 * s, s1: 18 * s, sp: 3, row: R.star, flags: MAIN | E1, heatOff: 0.12, outline: 1.1, core: 1.2, es: 0.72, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { out.x = E.x + sg * 40 * s; out.y = E.y + Math.sin(u * PI * 2) * 5 * s * sg; } });
  }
}

/** 星垣：三面相嵌的弧形星盾城墙 + 脚下地环 + 盾顶淡金小星（压在下巴下）。 */
function starBastionDial(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1;
  hexFront(C, C.pid, E.x, E.y + 4 * s, 52 * s, 1.18, { life: 0.72, es: 0.78 });
  hexFront(C, C.pid, E.x - face * 26 * s, E.y + 12 * s, 34 * s, 1.15, { life: 0.64, delay: 0.06, es: 0.72 });
  hexFront(C, C.pid, E.x + face * 26 * s, E.y + 12 * s, 34 * s, 1.15, { life: 0.64, delay: 0.08, es: 0.72 });
  sp(C, { cell: 'glint', x: E.x, y: belowChin(C, C.pid, E.y - 26 * s, 14 * s), s: 9 * s, s1: 20 * s, sp: 4, life: 0.62, delay: 0.12, row: R.thread, flags: MAIN | E2, heatOff: 0.18, outline: 1.1, core: 1.3, es: 0.68, fo: 0.88, tag: 'core', seed: C.rnd() });
  if (C.srcFoot) ring(C, C.srcFoot.x + face * 30 * s, C.srcFoot.y, 22 * s, 124 * s, { life: 0.56, sy: 0.28, layer: 'under', th: 0.22, row: R.block });
}

/* ── 二、菲尔 · 罕见（16 张，roseRapid / flowBarrage 已有）── */

/** 全弹发射：轻盈连发弹道 + 终段三发齐射收尾 → 0.07s 主形爆团 R0 76（对齐 hl=0.08）。 */
function fullBarrageTracer(C) { const m = muzzlePoint(C); bullet3(C, m.x, m.y, C.at.x, C.at.y, { size: 0.74, wob: 2.0 }); }
function fullBarrageHit(C) { hit3(C, { size: 0.62, lite: true, jitter: 16 }); }
function fullBarrageStorm(C) {
  const m = muzzlePoint(C), s = C.s, an = Math.atan2(C.at.y - m.y, C.at.x - m.x), nx = -Math.sin(an), ny = Math.cos(an);
  muzzle3(C, { size: 1.05, ring: true, light: 0.85 });
  const n = Math.min(3, Math.max(2, C.n(3)));
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * 8 * s;
    bullet3(C, m.x, m.y, C.at.x + nx * off, C.at.y + ny * off, { size: 0.85, dur: 0.065, delay: i * 0.015, wob: 1.4 });
  }
}
function fullBarrageBlast(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 6 * s, R0 = 76 * s;
  C.vfx.emit({ delay: 0.07, dur: 0.0001, tick() {
    stack3(C, x, y, R0, { row: R.fire, life: 0.28, main() {
      sp(C, { cell: 'burst8', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74 * 1.15, sp: 7, rot: C.rnd() * TAU, life: 0.16, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.02, noiseK: 0.3, nScroll: 2.8, outline: 1.8, core: 2.4, es: 0.32, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
      sp(C, { cell: 'blast', x, y, s: R0 * 0.85, s1: R0 * 1.12, sp: 7, rot: C.rnd() * 0.4, life: 0.42, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.2, noiseK: 0.46, nScroll: 0.9, warp: 0.04, outline: 1.7, core: 2.6, edge: 2.5, es: 0.38, fo: 0.96, hold: HOLD, tag: 'core', seed: C.rnd() });
    } });
    tongue(C, x - 12 * s, y + 6 * s, -PI / 2 - 0.3, 62 * s, { life: 0.4, delay: 0.02 });
    tongue(C, x + 14 * s, y + 6 * s, -PI / 2 + 0.35, 48 * s, { life: 0.36, delay: 0.04 });
    tongue(C, x, y + 2 * s, -PI / 2, 40 * s, { life: 0.34, delay: 0.05, emit: false });
    streaks(C, x, y, 5, 0, PI, { s: 7, sp0: 480, sp1: 1100, life: 0.3, k: 8 });
    if (C.ord >= 1) embers(C, x, y, 3, { delay: 0.12, life: 0.72 });
    wisp(C, x, y - 16 * s, { h: 76, w: 5.5, life: 0.72, delay: 0.22 });
    C.light(x, y, C.th.glow, 1.15, 280, 340);
    return false;
  } });
}

/** 连锁引信：主目标初爆 → 火星引信沿折弧跳向其余敌人，0.19s 连锁引爆（对齐 hl=0.2）。单敌则引信绕收再爆。 */
function fusePrimaryHit(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s, R0 = 54 * s;
  stack3(C, x, y, R0, { row: R.fire, life: 0.2, ground: false, main() {
    sp(C, { cell: 'burst8', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: C.rnd() * TAU, life: 0.16, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.32, nScroll: 2.6, outline: 1.7, core: 2.2, es: 0.36, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
  tongue(C, x - 6 * s, y + 4 * s, -PI / 2 - 0.2, 42 * s, { life: 0.32, delay: 0.02 });
  streaks(C, x, y, 3, 0, PI, { s: 6, life: 0.24 });
}
function chainFuseFinale(C) {
  const s = C.s, others = foeList(C).filter((f) => Math.abs(f.x - C.at.x) > 8 || Math.abs(f.y - C.at.y) > 8);
  if (!others.length) {
    const x = C.at.x, y = C.at.y - 4 * s, n = Math.min(4, C.n(3));
    for (let i = 0; i < n; i++) {
      const a0 = (i / Math.max(1, n)) * TAU;
      sp(C, { cell: 'ember', x, y, life: 0.19, s: 7 * s, s1: 4 * s, row: R.ember, flags: F.CEL2 | E1, heatOff: 0.28, outline: 0.8, core: 0, fo: 0.9, tag: 'spark', seed: C.rnd(),
        path: (u, out) => { const r = (66 - 52 * u) * s, a = a0 + u * 4.5; out.x = x + Math.cos(a) * r; out.y = y + Math.sin(a) * r * 0.6; } });
    }
    C.vfx.emit({ delay: 0.19, dur: 0.0001, tick() {
      stack3(C, x, y, 72 * s, { row: R.fire, life: 0.24, main() {
        sp(C, { cell: 'blast', x, y, s: 62 * s, s1: 86 * s, sp: 7, life: 0.36, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.18, noiseK: 0.44, nScroll: 1.0, outline: 1.7, core: 2.4, es: 0.38, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
      } });
      tongue(C, x - 10 * s, y + 6 * s, -PI / 2 - 0.28, 54 * s, { life: 0.36, delay: 0.02 });
      tongue(C, x + 12 * s, y + 8 * s, -PI / 2 + 0.3, 40 * s, { life: 0.32, delay: 0.04, emit: false });
      streaks(C, x, y, 4, 0, PI, { s: 6.5, life: 0.28 });
      return false;
    } });
    return;
  }
  others.forEach((f, j) => {
    const dl = j * 0.04, dur = 0.18, mx = (C.at.x + f.x) * 0.5, my = Math.min(C.at.y, f.y) - 52 * s;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * C.at.x + 2 * w * u * mx + u * u * f.x; out.y = w * w * C.at.y + 2 * w * u * my + u * u * f.y; };
    sp(C, { cell: 'ember', x: C.at.x, y: C.at.y, path: head, life: dur, delay: dl, s: 10 * s, s1: 12 * s, vrot: 12, row: R.fire, flags: MAIN | E2, heatOff: 0.26, outline: 1, core: 1.2, fo: 1, tag: 'shape', seed: C.rnd() });
    flyTrail(C, head, dur, { delay: dl, ice: false, row: R.ember, W: 5, linger: 0.07 });
    C.vfx.emit({ delay: dl + dur, dur: 0.0001, tick() {
      const R0 = (j === 0 ? 66 : 52) * s;
      stack3(C, f.x, f.y, R0, { row: R.fire, life: 0.22, ground: j === 0, ring: j === 0, main() {
        sp(C, { cell: 'blast', x: f.x, y: f.y, s: R0 * 0.82, s1: R0 * 1.1, sp: 7, life: 0.34, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.18, noiseK: 0.44, nScroll: 1.0, outline: 1.7, core: 2.2, es: 0.38, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
      } });
      tongue(C, f.x, f.y + 6 * s, -PI / 2, (j === 0 ? 50 : 38) * s, { life: 0.34, delay: 0.02, emit: j === 0 });
      streaks(C, f.x, f.y, j === 0 ? 4 : 2, 0, PI, { s: 6, life: 0.26 });
      return false;
    } });
  });
}

/** 连爆引信（与连锁引信拉开，对卡面 doubleBurst）：初爆在腰下 → 竖向火焰引信冲升 0.18s → 0.19s 上方更大二段爆（对齐 hl=0.2）。 */
function chainBlastFinale(C) {
  const s = C.s, x = C.at.x, y0 = C.at.y + 12 * s, y1 = C.at.y - 34 * s;
  beam3(C, x, y0, x, y1, 7, { life: 0.24, row: R.fire, heat: 0.14 });
  for (const sg of [-1, 1]) {
    sp(C, { cell: 'ember', x, y: y0, life: 0.18, s: 7 * s, s1: 5 * s, row: R.ember, flags: F.CEL2 | E1, heatOff: 0.28, outline: 0.8, core: 0, fo: 0.95, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { out.x = x + Math.sin(u * PI * 2) * 14 * s * sg; out.y = y0 + (y1 - y0) * u; } });
  }
  C.vfx.emit({ delay: 0.19, dur: 0.0001, tick() {
    const R0 = 74 * s;
    stack3(C, x, y1, R0, { row: R.fire, life: 0.26, main() {
      sp(C, { cell: 'burst8', x, y: y1, s: R0 / 0.74 * 0.72, s1: R0 / 0.74 * 1.12, sp: 7, rot: PI / 8, life: 0.18, row: R.thread, flags: MAIN | RAD | E1, heatOff: 0.12, noiseK: 0.28, nScroll: 2.4, outline: 1.7, core: 2.2, es: 0.36, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
      sp(C, { cell: 'blast', x, y: y1, s: R0 * 0.84, s1: R0 * 1.1, sp: 7, life: 0.38, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.2, noiseK: 0.45, nScroll: 0.9, outline: 1.7, core: 2.4, es: 0.38, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    } });
    tongue(C, x - 10 * s, y1 + 8 * s, -PI / 2 - 0.3, 56 * s, { life: 0.38, delay: 0.02 });
    tongue(C, x + 12 * s, y1 + 8 * s, -PI / 2 + 0.3, 44 * s, { life: 0.34, delay: 0.04, emit: false });
    streaks(C, x, y1, 5, -PI / 2, 1.3, { s: 6.5, life: 0.28 });
    if (C.ord >= 1) embers(C, x, y1, 3, { delay: 0.1, life: 0.68 });
    return false;
  } });
}

/** 星火引信：弧线星火弹飞向目标 → 0s 炸开火金双色八芒星火（对齐 hl=0）。 */
function fuseShellTravel(C) {
  const m = muzzlePoint(C), s = C.s, x1 = C.at.x, y1 = C.at.y - 4 * s, dur = Math.max(0.06, C.lead || 0.08);
  const mx = (m.x + x1) * 0.5, my = Math.min(m.y, y1) - 62 * s;
  const head = (u, out) => { const w = 1 - u; out.x = w * w * m.x + 2 * w * u * mx + u * u * x1; out.y = w * w * m.y + 2 * w * u * my + u * u * y1; };
  sp(C, { cell: 'glint', x: m.x, y: m.y, path: head, life: dur, s: 12 * s, s1: 17 * s, sp: 2.5, row: R.thread, flags: MAIN | E2, heatOff: 0.24, noiseK: 0.08, outline: 1.2, core: 1.5, fo: 1, tag: 'core', seed: C.rnd() });
  flyTrail(C, head, dur, { ice: false, row: R.fire, W: 5.5, linger: 0.1 });
}
function fuseShellHit(C) { hit3(C, { size: 0.62, lite: true }); }
function starFlareFinale(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 6 * s, R0 = 72 * s;
  stack3(C, x, y, R0, { row: R.fire, life: 0.24, main() {
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: 0.08, life: 0.24, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.06, noiseK: 0.28, nScroll: 2.2, outline: 1.8, core: 2.2, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.44, s1: R0 / 0.74 * 0.6, sp: 8, rot: 0.08 + PI / 4, life: 0.22, row: R.thread, flags: MAIN | RAD | E1, heatOff: 0.16, noiseK: 0.24, nScroll: 2.0, outline: 1.3, core: 1.6, es: 0.42, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
  streaks(C, x, y, 3, 0, PI, { s: 6.5, sp0: 360, sp1: 840, life: 0.26, row: R.thread, delay: 0.02 });
  petals3(C, { always: true, n: 1, big: 1.1, delay: 0.04, emit: true });
}

/** 旋焰双枪：高弧火弹越过前排头顶 → 双臂螺旋火带从敌人中央盘旋上升 0.36s → 0.36s 顶爆主形 R0 76（对齐 hl=0.38）。 */
function whirlMuzzle(C) { if (!once(C, 'wm' + C.hit)) muzzle3(C, { size: 0.76, light: 0.65 }); }
function whirlCyl(C) { if (!once(C, 'wc')) cylinderPart(C); }
function whirlSpray(C) {
  const m = muzzlePoint(C), s = C.s, foes = foeList(C), list = foes.length ? foes : [{ x: C.at.x, y: C.at.y }];
  list.forEach((f, j) => {
    const dl = j * 0.03, dur = 0.14, mx = (m.x + f.x) * 0.5, my = Math.min(m.y, f.y) - 110 * s;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * m.x + 2 * w * u * mx + u * u * f.x; out.y = w * w * m.y + 2 * w * u * my + u * u * f.y; };
    sp(C, { cell: 'bullet', x: m.x, y: m.y, path: head, life: dur, delay: dl, s: 10 * s, sy: 0.65, align: true, row: R.fire, flags: MAIN | E2, heatOff: 0.24, outline: 1, core: 1.4, fo: 1, tag: 'shape', seed: C.rnd() });
    flyTrail(C, head, dur, { delay: dl, ice: false, row: R.fire, W: 5, linger: 0.07 });
  });
}
function whirlHitLite(C) { hit3(C, { size: 0.54, lite: true, jitter: 14 }); }
function flameWhirlFinale(C) {
  const s = C.s;
  if (once(C, 'whirl') > 0) {
    tongue(C, C.at.x, C.at.y + 8 * s, -PI / 2, 38 * s, { life: 0.34, delay: 0.12, emit: false });
    return;
  }
  const p = centroid(C), x = p.x, y = p.y - 6 * s;
  for (let arm = 0; arm < 2; arm++) {
    const ph = arm * PI, row = arm ? R.rose : R.fire;
    C.vfx.strip({ segs: 28, life: 0.44, delay: 0.02 * arm, row, flags: FLOW | RIM | E1, heatOff: 0.04, noiseK: 0.3, scroll: 3.0, fo: 0.9, es: 0.42, e1: 1.05, tag: 'core', seed: C.rnd(), fam: 'ARC',
      path: (t, age, u, out) => {
        const hd = Math.min(1, u / 0.72), tl = Math.max(0, hd - 0.6); if (hd - tl < 0.01) return false;
        const k = tl + (hd - tl) * t, r = (92 - 64 * k) * s, a = ph + k * 5.2 * (C.face || 1);
        out.x = x + Math.cos(a) * r; out.y = y + 34 * s - 78 * s * k + Math.sin(a) * r * 0.32; return true;
      },
      width: (t) => 10 * s * Math.pow(Math.sin(PI * Math.min(1, t)), 0.65) });
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    tongue(C, x + Math.cos(a) * 44 * s, y + 18 * s + Math.sin(a) * 14 * s, -PI / 2 + Math.cos(a) * 0.25, 48 * s, { life: 0.36, delay: 0.06 + i * 0.04, emit: i === 0 });
  }
  C.vfx.emit({ delay: 0.36, dur: 0.0001, tick() {
    const ty = y - 28 * s, R0 = 76 * s;
    stack3(C, x, ty, R0, { row: R.fire, life: 0.26, main() {
      sp(C, { cell: 'burst8', x, y: ty, s: R0 / 0.74 * 0.72, s1: R0 / 0.74 * 1.1, sp: 7, rot: C.rnd() * TAU, life: 0.2, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.08, noiseK: 0.32, nScroll: 2.6, outline: 1.7, core: 2.4, es: 0.38, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    } });
    streaks(C, x, ty, 5, -PI / 2, 1.35, { s: 6.5, sp0: 420, sp1: 960, life: 0.3 });
    if (C.ord >= 1) embers(C, x, ty, 3, { delay: 0.08, life: 0.66 });
    wisp(C, x, ty - 14 * s, { h: 72, w: 5, life: 0.68, delay: 0.14 });
    return false;
  } });
}

/** 燎原：主目标点火 → 火苗沿高弧跳到其余敌人，每敌窜起干净火舌与爆芯（严控件数 ≤ v2）。 */
function wildfireCast(C) {
  const s = C.s;
  if (C.srcFoot) ring(C, C.srcFoot.x, C.srcFoot.y, 18 * s, 76 * s, { life: 0.36, sy: 0.28, layer: 'under', th: 0.22, row: R.fire });
  if (C.at && C.at !== C.src) tongue(C, C.at.x, C.at.y + 8 * s, -PI / 2, 46 * s, { life: 0.34 });
}
function wildfireSpread(C) {
  const src = C.at, s = C.s, others = foeList(C).filter((f) => Math.abs(f.x - src.x) > 4 || Math.abs(f.y - src.y) > 4);
  if (!others.length) {
    ring(C, C.atFoot.x, C.atFoot.y, 24 * s, 112 * s, { life: 0.36, sy: 0.28, layer: 'under', th: 0.26, row: R.fire });
    tongue(C, src.x - 14 * s, src.y + 10 * s, -PI / 2 - 0.22, 46 * s, { life: 0.36, delay: 0.04 });
    tongue(C, src.x + 14 * s, src.y + 10 * s, -PI / 2 + 0.22, 36 * s, { life: 0.32, delay: 0.08, emit: false });
    return;
  }
  others.forEach((f, j) => {
    const dl = j * 0.05, dur = 0.2, mx = (src.x + f.x) * 0.5, my = Math.min(src.y, f.y) - 80 * s;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * src.x + 2 * w * u * mx + u * u * f.x; out.y = w * w * src.y + 2 * w * u * my + u * u * f.y; };
    sp(C, { cell: 'heart', x: src.x, y: src.y, path: head, life: dur, delay: dl, s: 11 * s, s1: 15 * s, sp: 3, row: R.fire, flags: MAIN | E2, heatOff: 0.2, noiseK: 0.2, outline: 1.2, core: 1.6, fo: 1, tag: 'core', seed: C.rnd() });
    flyTrail(C, head, dur, { delay: dl, ice: false, row: R.fire, W: 6, linger: 0.08 });
    C.vfx.emit({ delay: dl + dur, dur: 0.0001, tick() {
      if (j === 0) glow(C, f.x, f.y, 64 * s, { life: 0.2, a: 0.28, emit: true, row: R.fire });
      sp(C, { cell: 'burstDir', x: f.x, y: f.y, s: 30 * s, s1: 46 * s, sp: 7, rot: -PI / 2, life: 0.18, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.32, outline: 1.6, core: 2, es: 0.4, fo: 0.94, hold: HOLD, tag: 'core', seed: C.rnd() });
      tongue(C, f.x, f.y + 8 * s, -PI / 2, 52 * s, { life: 0.36, delay: 0.02, emit: j === 0 });
      return false;
    } });
  });
}

/** 星火相引：出手者脚下环与星盾 → 每敌胸口星芒引燃成火舌（首敌带主光环，其余轻量化）。 */
function starSparkCast(C) {
  const s = C.s;
  footSigil(C, C.srcFoot, 52, { row: R.thread, ringRow: R.fire, life: 0.42 });
  if (C.src) hexFront(C, C.pid, C.src.x + (C.face || 1) * 32 * s, C.src.y + 16 * s, 42 * s, 1.15, { life: 0.5, es: 0.65 });
}
function starSparkAoe(C) {
  const s = C.s, foes = foeList(C), list = foes.length ? foes : [{ x: C.at.x, y: C.at.y, fx: C.atFoot.x, fy: C.atFoot.y }];
  list.forEach((f, j) => {
    const dl = 0.04 * j, R0 = (j === 0 ? 48 : 38) * s;
    sp(C, { cell: 'glint', x: f.x, y: f.y, s: 12 * s, s1: 26 * s, sp: 6, life: 0.16, delay: dl, row: R.thread, flags: MAIN | E2, heatOff: 0.2, outline: 1.2, core: 1.5, es: 0.45, fo: 0.9, tag: 'shape', seed: C.rnd() });
    C.vfx.emit({ delay: dl + 0.06, dur: 0.0001, tick() {
      if (j === 0) {
        stack3(C, f.x, f.y, R0, { row: R.fire, life: 0.2, main() {
          sp(C, { cell: 'burstDir', x: f.x, y: f.y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 7, rot: -PI / 2, life: 0.18, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.02, noiseK: 0.32, outline: 1.6, core: 2, es: 0.38, fo: 0.94, hold: HOLD, tag: 'core', seed: C.rnd() });
        } });
        streaks(C, f.x, f.y, 3, -PI / 2, 1.0, { s: 6, life: 0.24 });
      } else {
        under(C, f.x, f.y, 1.2 * R0, { a: 0.22, life: 0.18 });
        sp(C, { cell: 'burstDir', x: f.x, y: f.y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 7, rot: -PI / 2, life: 0.18, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.02, noiseK: 0.32, outline: 1.6, core: 2, es: 0.38, fo: 0.94, hold: HOLD, tag: 'core', seed: C.rnd() });
      }
      tongue(C, f.x, f.y + 8 * s, -PI / 2, 46 * s, { life: 0.34, delay: 0.02, emit: j === 0 });
      return false;
    } });
  });
}

/** 余烬星火：徽记点一颗暖星火核 + 一根火舌 + 旋升余烬。 */
function emberPower(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 14 * s, s1: 38 * s, sp: 2.6, vrot: 0.6, life: 0.72, row: R.fire, flags: MAIN | E2, heatOff: 0.16, noiseK: 0.14, outline: 1.3, core: 1.8, es: 0.8, fo: 0.85, tag: 'core', seed: C.rnd() });
  tongue(C, E.x, E.y + 8 * s, -PI / 2, 36 * s, { life: 0.42, delay: 0.06 });
  ring(C, E.x, E.y, 14 * s, 52 * s, { life: 0.36, delay: 0.1, row: R.fire, th: 0.24 });
  embers(C, E.x, E.y, 3, { delay: 0.08, life: 0.64, r: 16, sp0: 40, sp1: 120 });
}

/** 共燃（与余烬星火拉开）：火与玫瑰双焰绕徽记对转共燃。 */
function coBurnPower(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  for (let i = 0; i < 2; i++) {
    const a0 = i * PI, row = i ? R.rose : R.fire;
    sp(C, { cell: 'heart', x: E.x, y: E.y, life: 0.68, delay: 0.04 * i, s: 12 * s, s1: 20 * s, sp: 3, row, flags: MAIN | E1, heatOff: 0.16, noiseK: 0.18, outline: 1.2, core: 1.6, es: 0.75, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU * 1.15, r = (24 - 10 * u) * s; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.55; } });
  }
  tongue(C, E.x - 10 * s, E.y + 8 * s, -PI / 2 - 0.18, 44 * s, { life: 0.44, delay: 0.08, row: R.fire });
  tongue(C, E.x + 10 * s, E.y + 8 * s, -PI / 2 + 0.18, 34 * s, { life: 0.4, delay: 0.12, row: R.rose });
  ring(C, E.x, E.y, 16 * s, 56 * s, { life: 0.38, delay: 0.14, row: R.rose, th: 0.24 });
  embers(C, E.x, E.y, 3, { delay: 0.1, life: 0.62, r: 18 });
}

/** 弹链：五发焰弹连成弧形弹链送进枪身 + 扣膛环。 */
function ammoBeltCyl(C) {
  const g = C.grip || C.mz || C.src, E = emblemAt(C); if (!g || !E) return;
  const s = C.s, n = Math.min(5, Math.max(3, C.n(3))), x0 = E.x + (C.face || 1) * 18 * s, y0 = E.y + 24 * s, mx = (x0 + g.x) * 0.5, my = Math.max(y0, g.y) + 28 * s;
  for (let i = 0; i < n; i++) {
    sp(C, { cell: 'bullet', x: x0, y: y0, life: 0.36, delay: i * 0.045, s: 13 * s, sy: 0.65, align: true, row: R.fire, flags: MAIN | E1, heatOff: 0.04, noiseK: 0.1, outline: 1.5, core: 1.3, es: 0.72, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const w = 1 - u; out.x = w * w * x0 + 2 * w * u * mx + u * u * g.x; out.y = w * w * y0 + 2 * w * u * my + u * u * g.y; } });
  }
  ring(C, g.x, g.y, 10 * s, 38 * s, { life: 0.26, delay: 0.18, row: R.fire, th: 0.32 });
  streaks(C, g.x, g.y, 3, -PI / 2, 1.2, { s: 5.5, sp0: 200, sp1: 440, life: 0.22, delay: 0.2, gy: 80, row: R.fire });
}

/** 连环弹巢（与弹链拉开）：六发焰弹围成旋转弹巢收紧 + 双圈扣环。 */
function ammoNestCyl(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(6, Math.max(3, C.n(4)));
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU - PI / 2;
    sp(C, { cell: 'bullet', x: E.x, y: E.y, life: 0.54, delay: 0.03 * i, s: 13.5 * s, sy: 0.66, align: true, row: R.fire, flags: MAIN | E1, heatOff: 0.04, noiseK: 0.1, outline: 1.6, core: 1.3, es: 0.72, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (30 - 16 * Math.max(0, (u - 0.55) / 0.45)) * s, a = a0 + u * 2.4; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r; } });
  }
  ring(C, E.x, E.y, 14 * s, 50 * s, { life: 0.32, delay: 0.08, row: R.fire, th: 0.32 });
  ring(C, E.x, E.y, 20 * s, 62 * s, { life: 0.34, delay: 0.18, row: R.rose, th: 0.28 });
  core(C, E.x, E.y, 12 * s, { life: 0.08, delay: 0.26, row: R.fire });
}

/** 屏息瞄准：枪口前准星凝缩锁定 + 小盾。 */
function steadyAimScope(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  scopeLock(C, E.x, E.y, 36, R.fire, { coreRow: R.thread, life: 0.48 });
  if (C.src) hexFront(C, C.pid, C.src.x + (C.face || 1) * 28 * s, C.src.y + 18 * s, 38 * s, 1.15, { life: 0.46, es: 0.65 });
}

/** 火控标定：双反向旋转标定环 + 细十字标定线。 */
function fireControlScope(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  scopeLock(C, E.x, E.y, 40, R.fire, { coreRow: R.thread, life: 0.6, vrot: 1.8 });
  sp(C, { cell: 'sigil', x: E.x, y: E.y, s: 18 * s, s1: 30 * s, sp: 3, vrot: -1.6, life: 0.58, delay: 0.04, row: R.thread, flags: MAIN, heatOff: 0.1, outline: 1.1, core: 0, es: 0.7, fo: 0.88, tag: 'shape', seed: C.rnd() });
  beam3(C, E.x - 40 * s, E.y, E.x + 40 * s, E.y, 3.5, { life: 0.42, delay: 0.1, row: R.fire, heat: 0.1 });
  const yTop = belowChin(C, C.pid, E.y - 34 * s, 8 * s);
  beam3(C, E.x, yTop, E.x, E.y + 34 * s, 3.5, { life: 0.42, delay: 0.12, row: R.thread, heat: 0.1, emit: false });
}

/** 标定弹膛：四发子弹旋入弹膛 + 淡金标定准星。 */
function markChamberCyl(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(4, C.n(3));
  for (let i = 0; i < n; i++) {
    const a0 = (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'bullet', x: E.x, y: E.y, life: 0.46, delay: 0.03 * i, s: 9.5 * s, sy: 0.65, align: true, row: R.fire, flags: MAIN | E1, heatOff: 0.2, outline: 1.1, core: 1.2, es: 0.7, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (34 - 22 * u) * s, a = a0 + u * 2.2; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r; } });
  }
  streaks(C, E.x, E.y, 2, 0, PI, { s: 5, sp0: 200, sp1: 420, life: 0.22, delay: 0.1, row: R.fire });
}
function markChamberScope(C) {
  const E = emblemAt(C); if (!E) return;
  scopeLock(C, E.x, E.y, 34, R.thread, { coreRow: R.fire, life: 0.52, delay: 0.06 });
}

/** 速装：三发高速并列弹推入握把 + 急转环 + 满膛淡金星。 */
function quickLoadCyl(C) {
  const g = C.grip || C.mz || C.src; if (!g) return;
  const s = C.s, face = C.face || 1, n = Math.min(3, C.n(3));
  for (let i = 0; i < n; i++) {
    const y0 = g.y + (i - 1) * 14 * s, x0 = g.x - face * 54 * s;
    sp(C, { cell: 'bullet', x: x0, y: y0, life: 0.18, delay: i * 0.03, s: 10 * s, sy: 0.65, align: true, row: R.fire, flags: MAIN | E1, heatOff: 0.24, outline: 1.1, core: 1.4, fo: 0.95, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = x0 + (g.x - x0) * k; out.y = y0 + (g.y - y0) * k; } });
  }
  ring(C, g.x, g.y, 10 * s, 40 * s, { life: 0.24, delay: 0.1, sp: 7, row: R.fire, th: 0.3 });
  sp(C, { cell: 'glint', x: g.x + face * 16 * s, y: g.y - 6 * s, s: 10 * s, s1: 24 * s, sp: 6, life: 0.28, delay: 0.16, row: R.thread, flags: MAIN | E2, heatOff: 0.24, outline: 1.1, core: 1.4, es: 0.5, fo: 0.9, tag: 'core', seed: C.rnd() });
  streaks(C, g.x, g.y, 3, -PI / 2, 1.4, { s: 5.5, sp0: 240, sp1: 520, life: 0.22, delay: 0.14, gy: 100, row: R.fire });
}

/** 预判射击：火色准星伏星 + 狙击补射。 */
function sideFireSet(C) { trapSet3(C, R.fire, { cell: 'scope' }); }
function sideFireFlip(C) { trapFlip3(C, R.fire, { sparks: 2 }); }
function sideFireShot(C) {
  if (!C.foe) return;
  const m = muzzlePoint(C), lead = flightOf(m.x, m.y, C.foe.x, C.foe.y);
  const C2 = Object.assign({}, C, { at: C.foe, lead });
  muzzle3(C2, { size: 0.85 });
  bullet3(C2, m.x, m.y, C.foe.x, C.foe.y, { size: 1.05, wob: 1.4, dur: lead });
  C.vfx.emit({ delay: lead, dur: 0.0001, tick() { hit3(C2, { size: 0.85, lite: true }); return false; } });
}

/* ── 三、凛 · 罕见（16 张；严守冰系白名单：只用 R.ice / R.iceLt / R.plate / R.block / R.smoke / R.ink，零 EMIT、零柔光）── */

/** 破冰斩：蓄势复用 winterCharge → 宽冰弧 + 裂开的冰晶主形 R0 66 + 四根碎裂冰楔。 */
function breakIceCleave(C) {
  rinSwingStrike(C);
  const s = C.s, x = C.at.x, y = C.at.y, d = (C.face || 1) >= 0 ? 1 : -1;
  const a0 = d > 0 ? -2.4 : PI + 2.4, sw = d > 0 ? 2.85 : -2.85;
  arc3(C, { cx: x - 6 * d, cy: y - 10, r: 106, a0, sw, sy: 0.78, W: 15, life: 0.34, reveal: 0.15, row: R.ice, heat: -0.1, ice: true });
  arc3(C, { cx: x - 6 * d, cy: y - 10, r: 94, a0: a0 + sw * 0.08, sw: sw * 0.85, sy: 0.78, W: 4, life: 0.32, delay: 0.02, reveal: 0.15, row: R.iceLt, heat: -0.02, ice: true });
  frostMain(C, x + 6 * d * s, y + 6 * s, 66 * s, { life: 0.3 });
  const n = Math.min(4, C.n(3));
  for (let i = 0; i < n; i++) {
    const an = -PI / 2 + (i - (n - 1) / 2) * 0.75, v = lerp(210, 420, C.rnd()) * s;
    sp(C, { cell: 'icicle', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 4, gy: 760, life: 0.42, delay: 0.03, s: 12 * s, sy: 0.72, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.7, core: 0.4, es: 0.5, fo: 0.88, tag: 'shape', seed: C.rnd() });
  }
  chips(C, x, y + 8 * s, 3, -PI / 2 + 0.3 * d, 1.0, { s: 6.5, life: 0.4, gy: 820, delay: 0.03 });
  wisp(C, C.atFoot.x, C.atFoot.y - 6 * s, { h: 40, w: 5.5, life: 0.52, delay: 0.1, row: R.smoke, a: 0.6 });
}

/** 趁寒：迅捷寒刺 + 跟进冰弧 + 霜晶主形 R0 58（补足原先 0 精灵的空细线）。 */
function coldOpeningPierce(C) {
  rinSwingStrike(C);
  const s = C.s, dir = (C.face || 1) >= 0 ? 1 : -1, x = C.at.x, y = C.at.y - 4 * s;
  beam3(C, x - dir * 130 * s, y + 6 * s, x + dir * 72 * s, y - 6 * s, 8, { ice: true, row: R.ice, life: 0.24 });
  for (const da of [-0.28, 0.24]) {
    const a = (dir > 0 ? 0 : PI) + da;
    sp(C, { cell: 'icicle', x: x + dir * 24 * s, y, s: 14 * s, s1: 26 * s, sp: 7, sy: 0.6, rot: a, life: 0.24, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.7, core: 0.4, es: 0.48, fo: 0.9, hold: HOLD, tag: 'shape', seed: C.rnd() });
  }
}
function coldOpeningSlash(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y - 4, r: 86, a0: -2.5, sw: 2.4, rot: -0.25, sy: 0.56, W: 10, life: 0.26, delay: 0.03, row: R.ice, heat: -0.12, ice: true });
  frostMain(C, x, y, 58 * s, { lite: C.ord === 0, life: 0.26 });
  chips(C, x, y, 3, (C.face || 1) > 0 ? -0.2 : PI + 0.2, 0.7, { s: 6.5, life: 0.34, delay: 0.03 });
}

/** 蓄力斩·霜月：伏星翻开 0 条带，荆棘命中恰 2 条霜月宽弧 + 霜晶主形 R0 64（严格满足 strips === before + 2）。 */
function chargeSlashSet(C) { trapSet3(C, R.iceLt, { ice: true, cell: 'frost' }); }
function chargeSlashFlip(C) { trapFlip3(C, R.ice, { ice: true, sparks: 0 }); }
function chargeSlashBlade(C, a) {
  rinSwingStrike(C);
  const size = (a && a.size) || 1.4, s = C.s, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y - 4 * s, r: 96 * size, a0: 2.95, sw: -2.9, rot: -0.12, sy: 0.46, W: 16 * size, life: 0.34, row: R.ice, heat: -0.12, ice: true });
  arc3(C, { cx: x, cy: y - 4 * s, r: 96 * size * 0.82, a0: 2.95 - 2.9 * 0.08, sw: -2.9 * 0.86, rot: -0.12, sy: 0.46, W: 5 * size, life: 0.32, delay: 0.02, row: R.iceLt, heat: -0.04, ice: true });
  frostMain(C, x, y, 64 * s, { life: 0.3 });
  for (const sg of [-1, 1]) {
    sp(C, { cell: 'icicle', x: x + sg * 54 * s, y: y - 8 * s, s: 12 * s, s1: 22 * s, sp: 6, sy: 0.65, rot: sg > 0 ? -0.3 : PI + 0.3, life: 0.28, delay: 0.03, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.4, es: 0.5, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
  chips(C, x, y, 2, -0.2, 0.65, { s: 7, sp0: 220, sp1: 480, gy: 560, life: 0.38 });
}

/** 寒流：敌人身上一道贴身寒流霜弧 + 霜晶主形 → 寒气下弧折返并起盾。 */
function coldWakeGlint(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y + 6 * s, r: 78, a0: 3.3, sw: 2.6, sy: 0.42, W: 9, life: 0.3, row: R.iceLt, heat: -0.08, ice: true });
  frostMain(C, x, y, 52 * s, { lite: C.ord === 0, life: 0.26 });
  snowMotes(C, x, y, 3, { delay: 0.04, spread: 80 });
  wisp(C, C.atFoot.x, C.atFoot.y - 6 * s, { h: 38, w: 5, life: 0.5, delay: 0.06, row: R.smoke, a: 0.58 });
}
function coldWakeMote(C) {
  const s = C.s;
  if (C.src && C.at && C.at !== C.src) allyArc(C, C.at.x, C.at.y + 10 * s, C.src.x, C.src.y + 14 * s, 0.22, { ice: true, row: R.iceLt, drop: 62 });
  if (C.src) hexFront(C, C.pid, C.src.x + (C.face || 1) * 30 * s, C.src.y + 18 * s, 40 * s, 1.15, { life: 0.46, delay: 0.14, es: 0.65 });
}

/** 霜蔓：贴地蔓延的霜蔓冰棱弹头飞向其余敌人（始终含 icicle + R.iceLt，满足 vfx.test ⑧）。 */
function frostVineSpread(C) {
  const src = C.at, s = C.s, others = foeList(C).filter((f) => Math.abs(f.x - src.x) > 4 || Math.abs(f.y - src.y) > 4);
  iceRing(C, C.atFoot.x, C.atFoot.y, 18 * s, 84 * s, { life: 0.42, row: R.iceLt });
  sp(C, { cell: 'icicle', x: src.x, y: C.atFoot.y - 12 * s, s: 10 * s, s1: 18 * s, sp: 6, sy: 0.65, rot: -PI / 2, life: 0.34, row: R.iceLt, flags: ICE.flags, heatOff: -0.08, heatK: 1.1, noiseK: 0.06, outline: 1.4, core: 0.3, es: 0.55, fo: 0.9, tag: 'shape', seed: C.rnd() });
  others.forEach((f, j) => {
    const dl = j * 0.045, dur = 0.24, cx = (src.x + f.x) * 0.5, cy = Math.max(src.y, f.y) + 28 * s;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * src.x + 2 * w * u * cx + u * u * f.x; out.y = w * w * src.y + 2 * w * u * cy + u * u * f.y; };
    sp(C, { cell: 'icicle', x: src.x, y: src.y, path: head, life: dur, delay: dl, s: 13 * s, sy: 1.65, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 0.35, fo: 1, tag: 'shape', seed: C.rnd() });
    flyTrail(C, head, dur, { delay: dl, ice: true, row: R.iceLt, W: 6, linger: 0.08 });
    sp(C, { cell: 'frost', x: f.x, y: f.y, s: 10 * s, s1: 26 * s, sp: 6, life: 0.26, delay: dl + dur, row: R.iceLt, flags: ICE.flags, heatOff: -0.08, outline: 1.5, core: 0.4, es: 0.5, fo: 0.9, tag: 'core', seed: C.rnd() });
    for (const sg of [-1, 1]) {
      sp(C, { cell: 'icicle', x: f.fx + sg * 18 * s, y: f.fy - 10 * s, s: 8 * s, s1: 16 * s, sp: 6, sy: 0.65, rot: -PI / 2 + sg * 0.35, life: 0.34, delay: dl + dur + 0.02, row: R.ice, flags: ICE.flags, heatOff: -0.12, outline: 1.4, core: 0.3, es: 0.55, fo: 0.88, tag: 'shape', seed: C.rnd() });
    }
  });
}
function frostVineMote(C) {
  const s = C.s;
  if (C.src && C.at && C.at !== C.src) allyArc(C, C.at.x, C.at.y + 12 * s, C.src.x, C.src.y + 14 * s, 0.2, { ice: true, row: R.iceLt, drop: 64, W: 4 });
  if (C.src) hexFront(C, C.pid, C.src.x + (C.face || 1) * 30 * s, C.src.y + 18 * s, 38 * s, 1.15, { life: 0.44, delay: 0.14, es: 0.65 });
}

/** 寒眸：徽记点四片霜晶收拢成一只上下弧构成的菱形寒眸。 */
function rimeSightGather(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(4, C.n(3));
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * TAU + 0.4, d = 52 * s;
    sp(C, { cell: 'frost', x: E.x, y: E.y, life: 0.28, delay: i * 0.025, s: 8 * s, s1: 4.5 * s, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, outline: 1.1, core: 0.3, fo: 0.9, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const r = d * (1 - u) * (1 - u); out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.6; } });
  }
}
function rimeSightEye(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s;
  arc3(C, { cx: E.x, cy: E.y + 14 * s, r: 34, a0: -2.4, sw: 1.65, sy: 0.6, W: 4.5, life: 0.44, delay: 0.06, row: R.iceLt, heat: -0.06, ice: true });
  arc3(C, { cx: E.x, cy: E.y - 14 * s, r: 34, a0: 0.75, sw: 1.65, sy: 0.6, W: 4.5, life: 0.44, delay: 0.06, row: R.iceLt, heat: -0.06, ice: true });
  sp(C, { cell: 'frost', x: E.x, y: E.y, s: 12 * s, s1: 26 * s, sp: 5, life: 0.48, delay: 0.08, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.7, core: 0.6, es: 0.65, fo: 0.9, tag: 'core', seed: C.rnd() });
  iceRing(C, E.x, E.y, 12 * s, 46 * s, { life: 0.38, delay: 0.12, sy: 0.52, layer: 'high', row: R.ice });
}

/** 凝冰锁：四根尖朝内的重冰棱夹紧目标 + 暗托 + 胸口与脚下凝冰锁环 + 折射冰裂。 */
function iceLockGather(C) {
  const s = C.s, x = C.at.x, y = C.at.y, n = Math.min(4, C.n(3));
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * TAU + PI / 4;
    sp(C, { cell: 'icicle', x, y, life: 0.42, delay: i * 0.025, s: 22 * s, sy: 0.72, rot: a + PI, row: R.ice, flags: ICE.flags, heatOff: -0.16, heatK: 1.1, noiseK: 0.06, outline: 2.0, core: 0.4, es: 0.64, fo: 0.92, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (84 - 52 * (1 - Math.pow(1 - u, 3))) * s; out.x = x + Math.cos(a) * r; out.y = y + Math.sin(a) * r * 0.72; } });
  }
}
function iceLockSeal(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  under(C, x, y, 64 * s, { a: 0.34, life: 0.34, delay: 0.06 });
  iceRing(C, x, y, 96 * s, 42 * s, { life: 0.44, sy: 0.38, layer: 'high', row: R.ice, sp: 2.8, th: 0.36 });
  iceRing(C, C.atFoot.x, C.atFoot.y, 22 * s, 92 * s, { life: 0.48, delay: 0.06, sy: 0.28, layer: 'under', row: R.ice, th: 0.28 });
  sp(C, { cell: 'frost', x, y, s: 22 * s, s1: 52 * s, sp: 6, life: 0.4, delay: 0.08, row: R.ice, flags: ICE.flags, heatOff: -0.16, heatK: 1.1, noiseK: 0.06, outline: 2.0, core: 0.65, es: 0.58, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
  C.vfx.distort({ x, y, r0: 18 * s, r1: 88 * s, w: 0.09, strength: 7, life: 0.28, delay: 0.1 });
  KIT.decal(C, 'crack', C.atFoot.x, C.atFoot.y, 82, { row: R.ice, life: 0.72, delay: 0.1 });
}

/** 寒心：徽记点一枚清冽旋转的晶体霜心 + 三粒霜晶绕转 + 细冰环。 */
function frostHeartEmblem(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, n = Math.min(3, C.n(2));
  sp(C, { cell: 'frost', x: E.x, y: E.y, s: 14 * s, s1: 40 * s, sp: 2.2, vrot: 0.6, life: 0.74, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.08, outline: 1.7, core: 0.6, es: 0.82, fo: 0.88, tag: 'core', seed: C.rnd() });
  for (let i = 0; i < n; i++) {
    const a0 = (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'frost', x: E.x, y: E.y, life: 0.68, delay: 0.06, s: 7 * s, s1: 9 * s, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, outline: 1.1, core: 0.3, es: 0.72, fo: 0.86, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU; out.x = E.x + Math.cos(a) * 32 * s; out.y = E.y + Math.sin(a) * 16 * s; } });
  }
  iceRing(C, E.x, E.y, 14 * s, 48 * s, { life: 0.44, delay: 0.08, sy: 0.56, layer: 'high', row: R.iceLt });
}

/** 纳剑：寒气沿剑从尖收回剑柄 + 稳健护盾 + 轻雪沉落。 */
function swordRestGather(C) {
  if (!C.src) return;
  const s = C.s, H = live(C, C.pid, 'hand', C.src), Tp = live(C, C.pid, 'tip', { x: C.src.x + 60 * (C.face || 1), y: C.src.y + 40 });
  const h0 = { x: 0, y: 0 }, t0 = { x: 0, y: 0 };
  C.vfx.strip({ segs: 12, life: 0.34, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, scroll: 0, es: 0.6, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: (t, age, u, out) => { H(h0); Tp(t0); const k = 1 - u * 0.85, f = 0.1 + 0.9 * k * t; if (k < 0.08) return false; out.x = h0.x + (t0.x - h0.x) * f; out.y = h0.y + (t0.y - h0.y) * f; return true; },
    width: (t) => 5 * s * Math.pow(Math.sin(PI * t), 0.6) });
  hexFront(C, C.pid, C.src.x + (C.face || 1) * 34 * s, C.src.y + 18 * s, 48 * s, 1.16, { life: 0.56, delay: 0.06, es: 0.68 });
  snowMotes(C, C.src.x + (C.face || 1) * 34 * s, C.src.y + 16 * s, 3, { delay: 0.08, spread: 64 });
}

/** 拔刀：徽记处一道锋利出鞘寒光横斩 + 尖锐霜晶一闪。 */
function drawBladeFlash(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1, y0 = belowChin(C, C.pid, E.y, 12 * s);
  beam3(C, E.x - face * 26 * s, y0 + 16 * s, E.x + face * 84 * s, y0 - 12 * s, 7, { ice: true, row: R.iceLt, life: 0.3 });
  for (let i = 0; i < 2; i++) {
    sp(C, { cell: 'icicle', x: E.x + face * (12 + i * 24) * s, y: y0 + (i ? -8 : 8) * s, s: 12 * s, s1: 22 * s, sp: 6, sy: 0.52, rot: face > 0 ? -0.22 : PI + 0.22,
      life: 0.3, delay: 0.03 * i, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.4, es: 0.52, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
}
function drawBladeGlint(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, x = E.x + (C.face || 1) * 32 * s, y = belowChin(C, C.pid, E.y - 6 * s, 14 * s);
  sp(C, { cell: 'frost', x, y, s: 12 * s, s1: 28 * s, sp: 7, life: 0.3, delay: 0.06, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, outline: 1.5, core: 0.6, es: 0.5, fo: 0.9, tag: 'core', seed: C.rnd() });
  iceRing(C, x, y, 10 * s, 44 * s, { life: 0.3, delay: 0.08, sy: 0.46, layer: 'high', row: R.ice });
  chips(C, x, y, 2, (C.face || 1) > 0 ? -0.2 : PI + 0.2, 0.5, { s: 6, life: 0.3, delay: 0.08, gy: 560 });
}

/** 止水：脚下清晰深冰涟漪 + 水平镜面水线 + 徽记处定格霜晶（浅灰地面清晰可读）。 */
function stillWaterGather(C) {
  if (!C.srcFoot) return;
  const f = C.srcFoot, s = C.s, E = emblemAt(C);
  iceRing(C, f.x, f.y, 16 * s, 102 * s, { life: 0.68, sy: 0.26, sp: 1.35, row: R.ice, th: 0.32 });
  iceRing(C, f.x, f.y, 28 * s, 148 * s, { life: 0.72, delay: 0.12, sy: 0.26, sp: 1.3, row: R.ice, th: 0.28 });
  beam3(C, f.x - 96 * s, f.y - 4 * s, f.x + 96 * s, f.y - 4 * s, 5.5, { ice: true, row: R.ice, life: 0.58, delay: 0.04 });
  sp(C, { cell: 'frost', x: f.x, y: f.y, s: 18 * s, s1: 44 * s, sp: 1.8, sy: 0.28, life: 0.7, layer: 'under', row: R.ice, flags: ICE.flags, heatOff: -0.16, outline: 1.8, core: 0.5, es: 0.75, fo: 0.88, tag: 'shape', seed: C.rnd() });
  if (E) sp(C, { cell: 'frost', x: E.x, y: E.y, s: 12 * s, s1: 30 * s, sp: 3, life: 0.62, delay: 0.06, row: R.ice, flags: ICE.flags, heatOff: -0.14, heatK: 1.1, noiseK: 0.06, outline: 1.8, core: 0.5, es: 0.72, fo: 0.88, tag: 'core', seed: C.rnd() });
  snowMotes(C, f.x, f.y - 14 * s, 2, { delay: 0.08, spread: 80 });
}

/** 冰壳反照：三片钢灰霜甲立于身前（R.plate）+ 三枚冰蓝反刺向外弹出（R.ice）。 */
function rimeShellThorns(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, face = C.face || 1, yBase = belowChin(C, C.pid, E.y + 8 * s, 18 * s);
  for (let i = 0; i < 3; i++) {
    const oy = (i - 1) * 16 * s, ang = (face > 0 ? 0 : PI) + (i - 1) * 0.28;
    sp(C, { cell: 'icicle', x: E.x - face * 10 * s, y: yBase + oy, s: 16 * s, s1: 26 * s, sp: 4, sy: 0.48, rot: PI / 2 + (i - 1) * 0.25,
      life: 0.62, delay: i * 0.03, row: R.plate, flags: ICE.flags, heatOff: 0.02, heatK: 1, noiseK: 0.06, outline: 1.4, core: 0.2, es: 0.72, fo: 0.88, tag: 'shape', seed: C.rnd() });
    sp(C, { cell: 'icicle', x: E.x + face * 8 * s, y: yBase + oy, vx: Math.cos(ang) * 145 * s, vy: Math.sin(ang) * 32 * s, k: 3.6,
      life: 0.42, delay: 0.1 + i * 0.03, s: 12 * s, sy: 0.56, align: true, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.3, es: 0.55, fo: 0.88, tag: 'shape', seed: C.rnd() });
  }
  iceRing(C, E.x, yBase, 16 * s, 54 * s, { life: 0.42, delay: 0.08, sy: 0.55, layer: 'high', row: R.plate });
}

/** 冰衣：三片霜甲紧覆躯干前侧（压在下巴下）+ 格挡六角 + 轻霜旋附。 */
function iceVestHalo(C) {
  if (!C.src) return;
  const s = C.s, face = C.face || 1, bx = C.src.x + face * 26 * s, by = belowChin(C, C.pid, C.src.y + 22 * s, 20 * s);
  for (let i = 0; i < 3; i++) {
    const ox = (i - 1) * 14 * s, x0 = bx + ox * 2.2;
    sp(C, { cell: 'icicle', x: x0, y: by, life: 0.62, delay: i * 0.04, s: 18 * s, s1: 28 * s, sp: 4, sy: 0.44, rot: PI / 2,
      row: R.plate, flags: ICE.flags, heatOff: 0.02, heatK: 1, noiseK: 0.06, outline: 1.4, core: 0.2, es: 0.74, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = x0 + (bx + ox - x0) * k; out.y = by; } });
  }
  hexFront(C, C.pid, bx + face * 10 * s, by, 44 * s, 1.12, { life: 0.56, delay: 0.06, es: 0.68 });
}
function iceVestGather(C) {
  if (!C.src || !C.srcFoot) return;
  const s = C.s, bx = C.src.x + (C.face || 1) * 26 * s, by = C.src.y + 24 * s, n = Math.min(3, C.n(2));
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * TAU;
    sp(C, { cell: 'frost', x: bx, y: by, life: 0.44, delay: 0.06 + i * 0.04, s: 8 * s, s1: 5 * s, row: R.iceLt, flags: ICE.flags, heatOff: -0.06, outline: 1.1, core: 0.3, fo: 0.86, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const r = (46 - 30 * u) * s; out.x = bx + Math.cos(a + u * 2.5) * r; out.y = by + Math.sin(a + u * 2.5) * r * 0.55; } });
  }
  iceRing(C, C.srcFoot.x, C.srcFoot.y, 16 * s, 72 * s, { life: 0.46, row: R.plate });
}

/** 冰垣：身前地面错落升起四柱霜甲冰墙（压在下巴下）+ 冰裂。 */
function iceRampartWall(C) {
  if (!C.srcFoot) return;
  const f = C.srcFoot, s = C.s, face = C.face || 1, cols = [[44, 34, R.plate], [62, 50, R.ice], [80, 42, R.plate], [96, 30, R.ice]];
  const chin = chinY(C, C.pid);
  cols.forEach(([dx, h, row], i) => {
    const x = f.x + face * dx * s;
    let S1 = h * s, y = f.y - S1 * 0.5;
    if (chin != null && y - S1 * 0.74 < chin) { const maxH = Math.max(18 * s, (f.y - chin) / 1.24); S1 = Math.min(S1, maxH); y = f.y - S1 * 0.5; }
    sp(C, { cell: 'icicle', x, y: f.y, life: 0.68, delay: 0.04 * i, s: S1 * 0.45, s1: S1, sp: 5, sy: 0.46, rot: -PI / 2,
      row, flags: ICE.flags, heatOff: row === R.plate ? 0.02 : -0.12, heatK: 1.05, noiseK: 0.06, outline: 1.5, core: 0.25, es: 0.76, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 4); out.x = x; out.y = f.y - (f.y - y) * k; } });
  });
  iceRing(C, f.x + face * 54 * s, f.y, 20 * s, 108 * s, { life: 0.54, row: R.plate });
  KIT.decal(C, 'crack', f.x + face * 64 * s, f.y, 76, { row: R.iceLt, life: 0.72, delay: 0.08 });
}

/** 白雪孤城：大圈白雪城环护住两人 + 双方身前盾与霜甲翼片 + 落雪。 */
function whiteFortressSweep(C) {
  if (!C.src || !C.srcFoot) return;
  const s = C.s, face = C.face || 1;
  iceRing(C, C.srcFoot.x, C.srcFoot.y, 26 * s, 162 * s, { life: 0.64, sy: 0.26, row: R.iceLt, th: 0.22 });
  const guard = (ref, pt, dl) => {
    const gx = pt.x + face * 34 * s, gy = pt.y + 16 * s;
    hexFront(C, ref, gx, gy, 52 * s, 1.16, { life: 0.62, delay: dl, es: 0.7 });
    for (const sg of [-1, 1]) {
      sp(C, { cell: 'icicle', x: gx + sg * 24 * s, y: belowChin(C, ref, gy + 4 * s, 18 * s), s: 14 * s, s1: 24 * s, sp: 4, sy: 0.42, rot: PI / 2,
        life: 0.56, delay: dl + 0.04, row: R.plate, flags: ICE.flags, heatOff: 0.02, outline: 1.3, core: 0.2, es: 0.7, fo: 0.88, tag: 'shape', seed: C.rnd() });
    }
  };
  guard(C.pid, C.src, 0);
  if (C.mate) guard(C.mateId, C.mate, 0.08);
  snowMotes(C, C.src.x + face * 24 * s, C.src.y + 6 * s, 4, { delay: 0.06, spread: 120 });
}

/** 长夜：静谧飘雪 + 地面冰环 + 低弧霜晶送给搭档并立起双盾。 */
function silentNightGather(C) {
  if (!C.src || !C.srcFoot) return;
  const s = C.s;
  iceRing(C, C.srcFoot.x, C.srcFoot.y, 18 * s, 92 * s, { life: 0.66, sp: 1.4, row: R.ice, th: 0.2 });
  hexFront(C, C.pid, C.src.x + (C.face || 1) * 32 * s, C.src.y + 18 * s, 42 * s, 1.15, { life: 0.56, es: 0.68 });
  snowMotes(C, C.src.x + (C.face || 1) * 20 * s, C.src.y + 6 * s, 4, { delay: 0.04, spread: 90 });
}
function silentNightMote(C) {
  if (!C.mate || !C.src) return;
  const s = C.s, dur = 0.22;
  allyArc(C, C.src.x, C.src.y + 16 * s, C.mate.x, C.mate.y + 16 * s, dur, { ice: true, row: R.iceLt, drop: 66 });
  hexFront(C, C.mateId, C.mate.x + (C.face || 1) * 30 * s, C.mate.y + 18 * s, 42 * s, 1.15, { life: 0.54, delay: dur - 0.02, es: 0.68 });
}

/* ── 四、通用 · 罕见（4 张）── */

/** 破晓星约：淡金破晓伏星盖下 / 翻开 + 上升星屑。 */
function dawnPactSet(C) { trapSet3(C, R.thread, { cell: 'glint' }); }
function dawnPactFlip(C) { trapFlip3(C, R.thread, { sparks: 2 }); }
function dawnPactMote(C) {
  const s = C.s, t = C.at || C.src; if (!t) return;
  ring(C, t.x, t.y + 12 * s, 14 * s, 56 * s, { life: 0.36, sy: 0.52, row: R.thread, th: 0.26 });
  sp(C, { cell: 'glint', x: t.x, y: belowChin(C, C.ref || C.pid, t.y + 8 * s, 16 * s), s: 12 * s, s1: 28 * s, sp: 5, life: 0.44, row: R.thread, flags: MAIN | E2, heatOff: 0.2, outline: 1.2, core: 1.5, es: 0.6, fo: 0.9, tag: 'core', seed: C.rnd() });
  drift3(C, t.x, t.y + 14 * s, 2, { delay: 0.06, life: 0.52, row: R.thread });
}

/** 净化星辉：徽记前移避开白裙 → 收束淡金净化环 + 暗托 + 清朗双层八芒闪 + 脚下地环。 */
function purifyCast(C) {
  const s = C.s, t = C.at || C.src; if (!t) return;
  const E = (C.at && C.at !== C.src) ? { x: t.x, y: belowChin(C, C.ref, t.y + 12 * s, 14 * s) } : (emblemAt(C) || { x: t.x + (C.face || 1) * 44 * s, y: t.y + 12 * s });
  under(C, E.x, E.y, 46 * s, { a: 0.28, life: 0.34, delay: 0.08 });
  ring(C, E.x, E.y, 76 * s, 18 * s, { life: 0.28, sy: 0.56, sp: 2.2, row: R.thread, th: 0.34 });
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 16 * s, s1: 46 * s, sp: 6, life: 0.42, delay: 0.12, row: R.thread, flags: MAIN | E2, heatOff: 0.02, outline: 1.8, core: 1.8, es: 0.58, fo: 0.92, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 10 * s, s1: 28 * s, sp: 6, rot: PI / 4, life: 0.38, delay: 0.14, row: R.star, flags: MAIN | E1, heatOff: -0.04, outline: 1.5, core: 1.4, es: 0.58, fo: 0.9, tag: 'core', seed: C.rnd() });
  if (C.atFoot) ring(C, C.atFoot.x, C.atFoot.y, 20 * s, 108 * s, { life: 0.46, delay: 0.12, sy: 0.28, layer: 'under', th: 0.28, row: R.star });
  drift3(C, E.x, E.y, 3, { delay: 0.16, life: 0.58, row: R.thread });
}

/** 弱点解析：易伤紫准星收紧锁定 + 交叉解析细线 + 菱星破点闪。 */
function weakSpotScope(C) {
  const s = C.s, x = C.at.x, y = C.at.y;
  scopeLock(C, x, y, 42, R.vuln, { life: 0.52, vrot: 1.6 });
  beam3(C, x - 44 * s, y - 34 * s, x + 44 * s, y + 34 * s, 3.8, { life: 0.3, delay: 0.12, row: R.vuln, heat: 0.1 });
  beam3(C, x + 44 * s, y - 34 * s, x - 44 * s, y + 34 * s, 3.8, { life: 0.3, delay: 0.14, row: R.vuln, heat: 0.1 });
  streaks(C, x, y, 3, 0, PI, { s: 5.5, sp0: 240, sp1: 520, life: 0.24, delay: 0.16, row: R.vuln, gy: 120 });
}

/** 星潮共鸣：三色绕转星（星痕蓝 / 灼烧火 / 弹舱金）共鸣三项上限 + 脚下双潮环。 */
function tideResonanceOrbit(C) {
  const E = emblemAt(C); if (!E) return;
  const s = C.s, rows = [R.star, R.fire, R.thread];
  sp(C, { cell: 'glint', x: E.x, y: E.y, s: 12 * s, s1: 32 * s, sp: 3, vrot: 0.6, life: 0.74, row: R.thread, flags: MAIN | E2, heatOff: 0.18, outline: 1.2, core: 1.6, es: 0.8, fo: 0.88, tag: 'core', seed: C.rnd() });
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * TAU;
    sp(C, { cell: 'glint', x: E.x, y: E.y, life: 0.68, delay: 0.04 * i, s: 10 * s, s1: 14 * s, row: rows[i], flags: MAIN | E1, heatOff: 0.16, outline: 1.1, core: 1.2, es: 0.72, fo: 0.88, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const a = a0 + u * TAU * 1.25, r = (34 - 10 * Math.sin(u * PI)) * s; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.56; } });
  }
  if (C.srcFoot) {
    ring(C, C.srcFoot.x, C.srcFoot.y, 22 * s, 124 * s, { life: 0.56, sy: 0.26, layer: 'under', th: 0.22, row: R.star });
    ring(C, C.srcFoot.x, C.srcFoot.y, 16 * s, 92 * s, { life: 0.5, delay: 0.1, sy: 0.26, layer: 'under', th: 0.2, row: R.thread });
  }
}

/* ── 五、双人 · 罕见（4 张；两色识别色 ra = 出手者 / rb = 搭档）── */

function duoRows(C) { const ra = C.pid === 'p2' ? R.p2 : R.p1; return [ra, ra === R.p1 ? R.p2 : R.p1]; }

/** 双星同步：两色星沿胸口下方一浅一深双弧交错互传 + 双方同步脉冲环。 */
function syncDrawMotes(C) {
  if (!C.src || !C.mate) return;
  const s = C.s, [ra, rb] = duoRows(C), dur = 0.24;
  allyArc(C, C.src.x, C.src.y + 18 * s, C.mate.x, C.mate.y + 18 * s, dur, { row: ra, drop: 54 });
  allyArc(C, C.mate.x, C.mate.y + 18 * s, C.src.x, C.src.y + 18 * s, dur, { row: rb, drop: 82 });
  ring(C, C.mate.x, C.mate.y + 14 * s, 12 * s, 48 * s, { life: 0.3, delay: dur, sy: 0.5, row: ra, th: 0.24 });
  ring(C, C.src.x, C.src.y + 14 * s, 12 * s, 48 * s, { life: 0.3, delay: dur, sy: 0.5, row: rb, th: 0.24 });
}

/** 星守之刃：双色护持弧夹住星盾 → 目标处双色星守八芒主形 R0 68。 */
function guardBladeTell(C) { const [ra] = duoRows(C); swordCharge3(C, { row: ra, dur: 0.22 }); }
function guardBladeHit(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s, [ra, rb] = duoRows(C), R0 = 68 * s;
  arc3(C, { cx: x, cy: y, r: 92, a0: -2.55, sw: 2.45, rot: -0.25, sy: 0.62, W: 11, life: 0.28, row: ra, heat: -0.04 });
  arc3(C, { cx: x, cy: y, r: 86, a0: 2.55, sw: -2.45, rot: 0.25, sy: 0.62, W: 7.5, life: 0.28, delay: 0.02, row: rb, heat: -0.04 });
  hexColor(C, C.ref, x - (C.face || 1) * 26 * s, y + 6 * s, 44 * s, 1.18, R.block, { life: 0.26, es: 0.45 });
  stack3(C, x, y, R0, { row: ra, life: 0.22, main() {
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: 0.1, life: 0.22, row: ra, flags: MAIN | RAD | E1, heatOff: -0.02, noiseK: 0.28, nScroll: 2.2, outline: 1.7, core: 2, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.44, s1: R0 / 0.74 * 0.58, sp: 8, rot: 0.1 + PI / 4, life: 0.2, row: rb, flags: MAIN | RAD | E1, heatOff: 0.06, noiseK: 0.24, nScroll: 2.0, outline: 1.3, core: 1.5, es: 0.42, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
  streaks(C, x, y, 4, 0, PI, { s: 6, row: rb, life: 0.26, delay: 0.02 });
}

/** 比翼双星：两人身后演员下各展左右双翼弧（宽展越肩、零遮脸）+ 翼尖星芒 + 脚下共振环。 */
function twinWingsCast(C) {
  const s = C.s, [ra, rb] = duoRows(C);
  const wing = (pt, foot, row, dl) => {
    if (!pt) return;
    for (const sg of [-1, 1]) {
      C.vfx.strip({ segs: 26, life: 0.58, delay: dl, row, flags: FLOW | RIM | E1, heatOff: -0.08, noiseK: 0.18, scroll: 1.8, fo: 0.9, es: 0.48, e1: 1.05, layer: 'under', tag: 'core', seed: C.rnd(), fam: 'ARC',
        path: arcP(pt.x + sg * 12 * s, pt.y + 8 * s, 88 * s, sg > 0 ? -0.35 : PI + 0.35, sg > 0 ? -1.45 : 1.45, { sy: 0.76, rot: 0, reveal: 0.24, tail: 0.92 }),
        width: bladeW3(15 * s, 0.72) });
      sp(C, { cell: 'glint', x: pt.x + sg * 86 * s, y: pt.y - 20 * s, s: 10 * s, s1: 26 * s, sp: 5, life: 0.5, delay: dl + 0.08, row, flags: MAIN | E2, heatOff: 0.08, outline: 1.5, core: 1.5, es: 0.62, fo: 0.9, tag: 'core', seed: C.rnd() });
    }
    if (foot) ring(C, foot.x, foot.y, 20 * s, 102 * s, { life: 0.52, delay: dl, sy: 0.28, layer: 'under', th: 0.28, row });
  };
  wing(C.src, C.srcFoot, ra, 0);
  if (C.mate) wing(C.mate, { x: C.mate.x, y: C.mate.y + 96 * s }, rb, 0.06);
}

/** 同缆星链：预兆拉起两人胸下星链 → 两道鲜明双色星链光缆弧绕到目标合击成双色主星 R0 66（双盾由配方 block: duoShield 承担，不重复叠盾）。 */
function cableStrikeTell(C) {
  if (!C.src || !C.mate) return;
  const s = C.s, [ra, rb] = duoRows(C);
  allyArc(C, C.src.x, C.src.y + 16 * s, C.mate.x, C.mate.y + 16 * s, 0.16, { row: ra, trailRow: rb, drop: 64, W: 5.5 });
}
function cableStrikeHit(C) {
  const s = C.s, x = C.at.x, y = C.at.y - 4 * s, [ra, rb] = duoRows(C), R0 = 66 * s;
  const cable = (from, row, drop, dl) => {
    if (!from || Math.hypot(x - from.x, y - from.y) < 16 * s) return;
    const cx = (from.x + x) * 0.5, cy = Math.max(from.y, y) + drop * s;
    const head = (u, out) => { const w = 1 - u; out.x = w * w * from.x + 2 * w * u * cx + u * u * x; out.y = w * w * from.y + 2 * w * u * cy + u * u * y; };
    flyTrail(C, head, 0.14, { delay: dl, ice: false, row, W: 8, linger: 0.11 });
  };
  cable(C.src, ra, 46, 0);
  cable(C.mate || C.src, rb, 84, 0.02);
  stack3(C, x, y, R0, { row: ra, life: 0.24, main() {
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.72, s1: R0 / 0.74, sp: 8, rot: 0.15, life: 0.24, row: ra, flags: MAIN | RAD | E1, heatOff: -0.02, noiseK: 0.28, nScroll: 2.2, outline: 1.8, core: 2, es: 0.4, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.46, s1: R0 / 0.74 * 0.62, sp: 8, rot: 0.15 + PI / 4, life: 0.22, row: rb, flags: MAIN | RAD | E1, heatOff: 0.06, noiseK: 0.24, nScroll: 2.0, outline: 1.5, core: 1.6, es: 0.42, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  } });
  streaks(C, x, y, 4, 0, PI, { s: 6.5, row: rb, life: 0.24, delay: 0.02 });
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
  frostFlurry: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }); rinSwingCast(C); }, pierce: (C, a) => pierceIce3(C, a), glint: NOOP }),
  snowHorizon: Object.freeze({ frostCharge: (C) => frostCharge3(C), frostCleave: (C, a) => cleave3(C, a), frostLine: (C) => line3(C) }),
  flowBarrage: Object.freeze({ _cast: (C) => lob3(C), barrage: (C) => barrage3(C), flameHit: (C) => volleyHit3(C), flameSweep: (C) => sweep3(C), ignite: (C) => ignite3(C) }),
  sunWind: Object.freeze({ heatWave: (C) => heatWave3(C), barrage: (C) => barrage3(C), consume: (C) => consume3(C), flameHit: (C) => volleyHit3(C), ignite: (C) => ignite3(C) }),
  heavenFall: Object.freeze({ _cast: (C) => swordCharge3(C), meteor: heavenMeteor, slash: heavenSlash, glint: NOOP, rays: heavenRays, starburst: heavenBurst }),
  meteorFall: Object.freeze({ _cast: (C) => swordCharge3(C), meteorStrike: meteorStrike3, glint: NOOP, meteorFinale: meteorFinale3 }),
  auroraPierce: Object.freeze({ _cast: (C) => swordCharge3(C), aurora: auroraBand, glint: NOOP, starburst: auroraStar }),
  roseBloom: Object.freeze({ _cast: (C) => charge3(C, { row: R.rose }), muzzle: (C) => muzzle3(C, { size: 0.8 }), roseBloom: roseField, flameHit: roseHitLite, petals: NOOP, ignite: (C) => ignite3(C) }),
  crossFire: Object.freeze({ _cast: (C) => charge3(C), muzzle: (C) => muzzle3(C, { size: 0.72 }), flameTracer: crossTracer, flameHit: crossHit, glint: NOOP, blast: crossBlast }),
  flareEcho: Object.freeze({ _cast: (C) => echoCharge(C), muzzle: (C) => muzzle3(C, { size: 0.9 }), flareShell: echoShell, blast: echoBlast, rose: echoArcs }),
  thousandFrost: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }); rinSwingCast(C); }, ringSweep: frostTomb, slash: frostSlashLite, glint: NOOP, stardust: frostDust }),
  glacierFall: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }); rinSwingCast(C); }, frostSpread: frostSpread3, pierce: glacierPierce, glint: NOOP, iceFall: glacierDrop }),
  starfallIce: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }); rinSwingCast(C); }, frostSpread: frostSpread3, slash: frostSlashLite, glint: NOOP, stardust: frostCourt }),
  eternalFlame: Object.freeze({ coreRite: eternalCore }),
  flameRounds: Object.freeze({ loadRite: flameCylinder }),
  furnaceHeart: Object.freeze({ furnaceRite: furnaceCore }),
  gunForest: Object.freeze({ forestRite: gunGrove }),
  starShells: Object.freeze({ orbitShells: shellGuide, shellRite: shellDisc }),
  shieldVerdict: Object.freeze({ shieldEdge: shieldCut, glint: NOOP, verdict: shieldVerdict3 }),
  starSky: Object.freeze({ meteorShower: skyMap, glint: NOOP, starburst: skyBurst }),
  galaxyArray: Object.freeze({ galaxy: galaxyFan, arrayRite: galaxyDisc }),
  morningOath: Object.freeze({ oathRite: oathStar }),
  starKeep: Object.freeze({ riverRite: riverLoop }),
  starSea: Object.freeze({ starSeaRite: starOcean }),
  oathCrown: Object.freeze({ dial: crownDial, thornRing: crownThorns, morningStar: crownStar }),
  armorBloom: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true }); rinSwingCast(C); }, ringSweep: armorBloomSweep, pierce: armorPierce, glint: NOOP, stardust: armorDust }),
  winterSever: Object.freeze({ frostCharge: winterCharge, frostCleave: severCleave, pierce: severPierce }),
  mirrorWall: Object.freeze({ halo: frostMirror, thornRing: mirrorSpikes }),
  threeRings: Object.freeze({ thornRing: ringsOpen, gather: ringsBreak }),
  whiteSilence: Object.freeze({ halo: silenceField, stardust: silenceSnow }),
  winterComing: Object.freeze({ frostSpread: winterSpread, stardust: winterDust }),
  moonReservoir: Object.freeze({ gather: moonGather, halo: moonDisc }),
  // 罕见补齐（2026-11-24）：露缇亚 19 / 菲尔 16 / 凛 16 / 通用 4 / 双人 4
  starDance: Object.freeze({ _cast: (C) => swordCharge3(C), slash: danceSlash, glint: danceGlint, stardust: danceDust, starWhirl: danceWhirl, starburst: danceBurst }),
  dawnStrike: Object.freeze({ _cast: (C) => swordCharge3(C, { row: R.thread }), dawn: dawnArc, glint: NOOP, dawnBlade: dawnBladeMain }),
  dawnCombo: Object.freeze({ _cast: (C) => swordCharge3(C, { row: R.thread }), dawn: dawnComboHit, glint: NOOP, dawnBlade: dawnComboFinale }),
  meteorRain: Object.freeze({ _cast: (C) => swordCharge3(C), meteorShower: rainShower, glint: rainGlintLite }),
  multiply: Object.freeze({ cast: multiplyCast }),
  echoCall: Object.freeze({ orbit: echoCallOrbit }),
  swordMomentum: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { row: R.star, life: 0.52 }), risingBlades: momentumBlades }),
  oathHalo: Object.freeze({ trapSet: oathHaloSet, trapFlip: oathHaloFlip, halo: oathHaloShield }),
  starOath: Object.freeze({ trapSet: starOathSet, trapFlip: starOathFlip, halo: starOathShield }),
  watchOath: Object.freeze({ aura: watchOathAura }),
  thornAura: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 56, { row: R.star, life: 0.56 }), thornRing: thornAuraRing }),
  thornSigil: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 56, { row: R.thread, life: 0.56 }), thornRing: thornSigilRing }),
  chainGuard: Object.freeze({ dial: chainGuardDial }),
  starGrant: Object.freeze({ cast: starGrantCast, mote: starGrantMote }),
  shieldBurst: Object.freeze({ halo: shieldBurstHalo, ringSweep: shieldBurstSweep, bash: shieldBurstBash }),
  toothForTooth: Object.freeze({ thornRing: toothThorns, dial: toothDial }),
  starEdge: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { row: R.thread, life: 0.54 }), risingBlades: starEdgeBlades }),
  starRule: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 58, { row: R.star, ringRow: R.thread, life: 0.58 }), orbit: starRuleOrbit }),
  starBastion: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 56, { row: R.block, ring: false, life: 0.56 }), dial: starBastionDial }),
  fullBarrage: Object.freeze({ _cast: (C) => charge3(C), muzzle: (C) => muzzle3(C, { size: 0.78, light: 0.65 }), cylinder: (C) => { if (!once(C, 'fc')) cylinderPart(C); }, casing: NOOP, flameTracer: fullBarrageTracer, flameHit: fullBarrageHit, muzzleStorm: fullBarrageStorm, blast: fullBarrageBlast }),
  chainFuse: Object.freeze({ _cast: (C) => charge3(C), muzzle: (C) => muzzle3(C, { size: 0.85 }), blast: fusePrimaryHit, fuseChain: chainFuseFinale }),
  chainBlast: Object.freeze({ _cast: (C) => charge3(C), muzzle: (C) => muzzle3(C, { size: 0.85 }), blast: fusePrimaryHit, fuseChain: chainBlastFinale }),
  fuseShell: Object.freeze({ _cast: (C) => charge3(C, { row: R.thread }), flareShell: fuseShellTravel, flameHit: fuseShellHit, starFlare: starFlareFinale }),
  whirlFlame: Object.freeze({ _cast: (C) => charge3(C), muzzle: whirlMuzzle, cylinder: whirlCyl, spray: whirlSpray, flameHit: whirlHitLite, flameWhirl: flameWhirlFinale, ignite: (C) => ignite3(C) }),
  wildfire: Object.freeze({ cast: wildfireCast, spread: wildfireSpread, ignite: (C) => ignite3(C) }),
  starSpark: Object.freeze({ cast: starSparkCast, starSpark: starSparkAoe, ignite: (C) => ignite3(C) }),
  ember: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { row: R.fire, life: 0.56 }), embers: emberPower }),
  coBurn: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 56, { row: R.rose, ringRow: R.fire, life: 0.58 }), embers: coBurnPower }),
  ammoBelt: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 52, { row: R.fire, life: 0.52 }), cylinder: ammoBeltCyl }),
  ammoNest: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 56, { row: R.fire, ringRow: R.rose, life: 0.56 }), cylinder: ammoNestCyl }),
  steadyAim: Object.freeze({ scopeSelf: steadyAimScope }),
  fireControl: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { row: R.fire, ringRow: R.thread, life: 0.54 }), scopeSelf: fireControlScope }),
  markChamber: Object.freeze({ cylinder: markChamberCyl, scopeSelf: markChamberScope }),
  quickLoad: Object.freeze({ cylinder: quickLoadCyl, casing: NOOP }),
  sideFire: Object.freeze({ trapSet: sideFireSet, trapFlip: sideFireFlip, counterShot: sideFireShot, cylinder: cylinderPart }),
  breakIce: Object.freeze({ frostCharge: winterCharge, frostCleave: breakIceCleave }),
  coldOpening: Object.freeze({ _cast: (C) => { swordCharge3(C, { row: R.iceLt, cell: 'frost', ice: true, dur: 0.2 }); rinSwingCast(C); }, pierce: coldOpeningPierce, slash: coldOpeningSlash }),
  chargeSlash: Object.freeze({ trapSet: chargeSlashSet, trapFlip: chargeSlashFlip, frostBlade: chargeSlashBlade }),
  coldWake: Object.freeze({ glint: coldWakeGlint, mote: coldWakeMote }),
  frostVine: Object.freeze({ frostSpread: frostVineSpread, mote: frostVineMote }),
  rimeSight: Object.freeze({ gather: rimeSightGather, glint: rimeSightEye }),
  iceLock: Object.freeze({ gather: iceLockGather, thornRing: iceLockSeal }),
  frostHeart: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { ice: true, row: R.ice, ringRow: R.iceLt, life: 0.56 }), glint: frostHeartEmblem }),
  swordRest: Object.freeze({ gather: swordRestGather }),
  drawBlade: Object.freeze({ risingBlades: drawBladeFlash, glint: drawBladeGlint }),
  stillWater: Object.freeze({ aura: NOOP, gather: stillWaterGather }),
  rimeShell: Object.freeze({ aura: (C) => footSigil(C, C.srcFoot, 54, { ice: true, row: R.plate, ringRow: R.ice, life: 0.54 }), thornRing: rimeShellThorns }),
  iceVest: Object.freeze({ halo: iceVestHalo, gather: iceVestGather }),
  iceRampart: Object.freeze({ aura: NOOP, shield: iceRampartWall }),
  whiteFortress: Object.freeze({ ringSweep: whiteFortressSweep }),
  silentNight: Object.freeze({ gather: silentNightGather, mote: silentNightMote }),
  dawnPact: Object.freeze({ trapSet: dawnPactSet, trapFlip: dawnPactFlip, mote: dawnPactMote }),
  purify: Object.freeze({ purify: purifyCast }),
  weakSpot: Object.freeze({ scope: weakSpotScope }),
  tideResonance: Object.freeze({ aura: NOOP, orbit: tideResonanceOrbit }),
  syncDraw: Object.freeze({ duoMotes: syncDrawMotes }),
  guardBlade: Object.freeze({ _cast: guardBladeTell, duo: guardBladeHit, glint: NOOP }),
  twinWings: Object.freeze({ duoWings: twinWingsCast }),
  cableStrike: Object.freeze({ _cast: cableStrikeTell, duo: cableStrikeHit, glint: NOOP }),
  // 凛 · 全品级挥剑起手（普通攻牌 + 凛执剑打击：出牌即亮颈部封星环 + 护手逆辉微收；命中由 PARTS 冰弧 / 冰刺补齐落刃段）
  strike: Object.freeze({ _cast: (C) => { if (iceTheme(C)) rinSwingCast(C); } }),
  coldEdge: Object.freeze({ _cast: rinSwingCast }),
  iceCleave: Object.freeze({ _cast: rinSwingCast }),
  rimeCut: Object.freeze({ _cast: rinSwingCast }),
  shatter: Object.freeze({ _cast: (C) => rinSwingCast(C, { noIcicle: true }) }),
  glacierBlade: Object.freeze({ _cast: rinSwingCast }),
  whetEdge: Object.freeze({ _cast: rinSwingCast }),
  iceParry: Object.freeze({ _cast: rinSwingCast }),
  frostSpike: Object.freeze({ _cast: rinSwingCast }),
  shedShard: Object.freeze({ _cast: rinSwingCast }),
  frostMark: Object.freeze({ _cast: rinSwingCast }),
  iceSpur: Object.freeze({ _cast: rinSwingCast }),
  coldLight: Object.freeze({ _cast: rinSwingCast }),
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

/* ───────── 缺省 v3 的共用零件（2026-11-24）─────────
 * 普通 / 罕见 / 稀有走同一套零件。优先用菲尔三张（双枪点射 / 玫瑰连发 / 焰心爆破）的 muzzle3、bullet3、hit3、streaks、ignite3、petals3、rose3、blast3；
 * 其次用已有精修（slash3、meteor3、heatWave3、consume3、frostCharge3、cleave3、frostSpread3、beam3、drift3）；还没有的按同一套骨架新写（冰弧、霜晶、星芒、散射）。
 * 稀有更华丽靠零件内部的 C.ord / 配方 size，以及单卡 LOOK3 的收尾，不把稀有件数贴到普通牌上。
 * 冰 / 星按 C.rw.main === R.ice 分叉（测试里凛牌的 C.char 可能仍是露缇亚）。冰路径显式传 R.ice / R.iceLt，不用 streaks / tongue / embers 的缺省火行。
 * 单卡 LOOK3 同名键覆盖本表，含 glint: NOOP。不放 _cast、aura、gunFlame、embers、orbit、shield、casing、刻印。 */

function iceTheme(C) { return !!(C && C.rw && C.rw.main === R.ice); }
function muzzlePoint(C) { return C.mz || C.src; }

function tracerPart(C) {
  const m = muzzlePoint(C);
  bullet3(C, m.x, m.y, C.at.x, C.at.y);
}
function flameTracerPart(C) {
  const m = muzzlePoint(C);
  bullet3(C, m.x, m.y, C.at.x, C.at.y, { wob: 3.2 });
}
/** 转轮火花：和枪口同一条状火花，沿切向甩出，再加一道细环。不新做弹壳。 */
function cylinderPart(C) {
  const g = C.grip || C.mz;
  if (!g) return;
  streaks(C, g.x, g.y, 4 + C.ord, -PI / 2, PI, { s: 5.5, sp0: 280, sp1: 620, life: 0.2, gy: 80, row: R.fire });
  ring(C, g.x, g.y, 8 * C.s, 28 * C.s, { life: 0.18 });
}
/** 散射：每名敌人几发 bullet3（与点射同一颗弹），不改 v2 的 M.spray。 */
function spray3(C) {
  const m = muzzlePoint(C);
  const foes = C.foes ? C.foes() : [];
  for (let j = 0; j < foes.length; j++) {
    const f = foes[j], an = Math.atan2(f.y - m.y, f.x - m.x), d = Math.hypot(f.x - m.x, f.y - m.y) || 1, n = C.n(3);
    for (let i = 0; i < n; i++) {
      const aa = an + (C.rnd() - 0.5) * 0.12;
      bullet3(C, m.x, m.y, m.x + Math.cos(aa) * d, m.y + Math.sin(aa) * d, { size: 0.7, delay: C.rnd() * 0.03, dur: flightOf(m.x, m.y, f.x, f.y) });
    }
  }
}

/** 冰弧：和坠星同一套 arc3，色行改冰，按段交替方向。罕见起加一条霜白细弧；首次命中叠凛的角色挥剑演出。 */
function iceSlash3(C, a) {
  rinSwingStrike(C);
  const k = (a && a.size) || 1, alt = (C.hit | 0) % 2 === 0 ? 1 : -1, x = C.at.x, y = C.at.y;
  const g = alt > 0
    ? { cx: x - 10, cy: y - 8, r: 92 * k, a0: -2.7, sw: 2.55, rot: -0.3, sy: 0.62 }
    : { cx: x + 8, cy: y - 6, r: 88 * k, a0: 2.65, sw: -2.5, rot: 0.35, sy: 0.6 };
  arc3(C, { cx: g.cx, cy: g.cy, r: g.r, a0: g.a0, sw: g.sw, rot: g.rot, sy: g.sy, W: 9 * Math.min(1.15, k), life: 0.28, delay: 0.02, row: R.ice, heat: -0.12, ice: true });
  if (C.ord >= 1) arc3(C, { cx: g.cx, cy: g.cy, r: g.r * 1.12, a0: g.a0, sw: g.sw, rot: g.rot, sy: g.sy, W: 3.2, life: 0.3, delay: 0.04, row: R.iceLt, heat: 0.05, ice: true });
}
function slashPart(C, a) {
  if (iceTheme(C)) return iceSlash3(C, a);
  if (C.rw && C.rw.main === R.star) return slash3(C, a);
  const k = (a && a.size) || 1, x = C.at.x, y = C.at.y, row = C.rw ? C.rw.main : R.gold;
  arc3(C, { cx: x - 10, cy: y - 8, r: 92 * k, a0: -2.7, sw: 2.55, rot: -0.3, sy: 0.62, W: 9 * Math.min(1.15, k), life: 0.28, delay: 0.02, row, heat: -0.12 });
}

/** 星芒：从满月斩每段的小星抽出。火花数走 C.n，普通 / 罕见 / 稀有件数严格拉开（星痕、碎星的档位递增靠它）。 */
function starGlint3(C, a, row) {
  const sz = (a && a.size) || 1, s = C.s, use = row != null ? row : R.star;
  const x = C.at.x + (C.rnd() - 0.5) * 12 * s, y = C.at.y - 6 * s + (C.rnd() - 0.5) * 8 * s, R0 = (22 + 4 * C.ord) * s * sz;
  glow(C, x, y, 1.4 * R0, { life: 0.14, a: 0.26, emit: true, row: use });
  under(C, x, y, 1.2 * R0, { a: 0.18, life: 0.14 });
  sp(C, { cell: 'glint', x, y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 8, rot: (C.rnd() - 0.5) * 0.4, life: 0.16, row: use, flags: MAIN | RAD | E1, heatOff: 0, noiseK: 0.28, nScroll: 2,
    outline: 1.2, core: 1.4, e1: 1.05, es: 0.4, fi: 0, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.27 * R0, { life: 0.06, row: use });
  streaks(C, x, y, 3 + C.ord, C.face > 0 ? 0 : PI, 0.9, { s: 5.5, row: use, life: 0.22, delay: 0.02 });
}
/** 霜晶命中：白面 + 冰川蓝暗边。不放冰棱碎片——碎冰测试要求没收割冻伤时不出 icicle。 */
function frostGlint3(C, a) {
  const sz = (a && a.size) || 1, s = C.s;
  const x = C.at.x + (C.rnd() - 0.5) * 10 * s, y = C.at.y + (C.rnd() - 0.5) * 8 * s, R0 = (16 + 3 * C.ord) * s * sz;
  under(C, x, y, 1.2 * R0, { a: 0.22, life: 0.16 });
  sp(C, { cell: 'frost', x, y, s: R0 / 0.74 * 0.7, s1: R0 / 0.74, sp: 7, rot: C.rnd() * 0.4, life: 0.18, row: R.ice, flags: ICE.flags, heatOff: -0.12, heatK: 1.1, noiseK: 0.06,
    outline: 1.6, core: 0.6, e1: 1.05, es: 0.45, fi: 0, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 0.2 * R0, { life: 0.06, row: R.iceLt });
}
function glintPart(C, a) {
  if (iceTheme(C)) return frostGlint3(C, a);
  if (C.rw && C.rw.main === R.fire) {
    streaks(C, C.at.x, C.at.y, 3 + C.ord, C.face > 0 ? 0 : PI, 0.8, { s: 6, row: R.fire, life: 0.24 });
    return;
  }
  starGlint3(C, a, C.rw && C.rw.main === R.star ? R.star : (C.rw ? C.rw.light : R.star));
}

/** 突刺中件：星辉或冰的一道细刃。星不画在线上（交给 glint），冰不放冰棱扇（那是霜屑连斩自己的 pierceIce3）；冰路径补凛的挥剑角色演出（不放 icicle 守碎冰单测）。 */
function piercePart(C, a) {
  const k = (a && a.size) || 1, dir = (C.face || 1) >= 0 ? 1 : -1, y = C.at.y - 4 * C.s, len = 180 * k;
  const x0 = C.at.x - dir * len * 0.55, x1 = C.at.x + dir * len * 0.4, ice = iceTheme(C);
  if (ice) rinSwingStrike(C, { noIcicle: true });
  const row = ice ? R.ice : (C.rw && C.rw.main === R.star ? R.star : (C.rw ? C.rw.main : R.star));
  beam3(C, x0, y + 6 * C.s, x1, y - 4 * C.s, 7, { ice, row, life: 0.24, heat: ice ? -0.12 : -0.08 });
}
function stardustPart(C, a) {
  const n = (a && a.n) || 3;
  if (iceTheme(C)) drift3(C, C.at.x, C.at.y, n, { cell: 'frost', row: R.iceLt, emit: false, life: 0.55 });
  else drift3(C, C.at.x, C.at.y, n, { life: 0.7 });
}
function iceMeteor(C) {
  const x = C.at.x, y = C.at.y - 8 * C.s;
  landedTrail(C, x - 80 * (C.face || 1), y - 200 * C.s, x, y, { W: 6, life: 0.16, row: R.iceLt, heat: -0.08, emit: false, max: 120, noiseK: 0.06, scroll: 0 });
  sp(C, { cell: 'frost', x, y, s: 10 * C.s, s1: 22 * C.s, sp: 6, life: 0.2, row: R.iceLt, flags: ICE.flags, heatOff: -0.1, outline: 1.3, core: 0.4, fo: 0.9, tag: 'shape', seed: C.rnd() });
}
function meteorPart(C, a) { if (iceTheme(C)) iceMeteor(C); else meteor3(C, a); }

/** 重剑蓄势：雪际一线的 frostCharge3。低画质关掉收剑环（普通档多 1 个精灵会顶过同牌 v2）。 */
function frostChargePart(C) { frostCharge3(C, { ring: (C.tk || 1) >= 0.5 }); }
/** 重剑落刃：cleave3。v2 宽弧参数是 19，cleave3 写成 14，乘 19/14 后主刃半宽与重剑测试对齐，牌与牌之间的 size 比例保留。
 *  cleave3 冰屑基数是 4，普通档再补 2 片朝上的，断岳才数得到 5 片受重力的冰屑。不改 cleave3 本体。 */
function frostCleavePart(C, a) {
  const sz = ((a && a.size) || 1) * (19 / 14);
  cleave3(C, { size: sz });
  if ((C.ord | 0) === 0) chips(C, C.at.x, C.at.y + 12 * C.s, 2, -PI / 2, 0.6, { s: 7, sp0: 300, sp1: 720, gy: 1000, life: 0.5 });
}
/** 反斩：外刃 + 内刃正好两条冰弧（翻开测试要 strips + 2）。碎冰与凛的角色挥剑演出不是条带。 */
function frostBladePart(C, a) {
  rinSwingStrike(C);
  const size = (a && a.size) || 1, x = C.at.x, y = C.at.y;
  arc3(C, { cx: x, cy: y, r: 98 * size, a0: 2.9, sw: -2.85, rot: -0.1, sy: 0.42, W: 16 * size, life: 0.32, row: R.ice, heat: -0.12, ice: true });
  arc3(C, { cx: x, cy: y, r: 98 * size * 0.82, a0: 2.9 + -2.85 * 0.08, sw: -2.85 * 0.86, rot: -0.1, sy: 0.42, W: 5 * size, life: 0.3, delay: 0.02, row: R.iceLt, heat: -0.06, ice: true });
  chips(C, x, y, 3, -0.16, 0.45, { s: 7, sp0: 210, sp1: 440, gy: 500, life: 0.4 });
}

/** 冻伤 / 冻结附上那一瞬的 v3 精修演出（其余状态仍回落 MOTIFS.statusPop）：
 *  - frost（冻伤）：冷托 + 1 枚锐利切面霜晶绽开 + 细冷霜环 + 两侧 2–3 枚斜生切面霜针（不出 icicle，守碎冰单测）+ 脚下霜波 + 下沉雪屑 + 冷色剪影描边；
 *  - frozen（冻结）：冷气向内猛收 → 折射扭曲 + 地面冰裂与寒环 + 5 根前后分层错落拔起的切面冰晶簇（背后高耸、身前斜锁，告别平排尖刺）+ 通透冰封棱罩一瞬凝实 + 碎冰屑崩落。 */
function statusPop3(C, a) {
  a = a || {};
  const key = a.key;
  if (key !== 'frost' && key !== 'frozen') return MOTIFS.statusPop(C, a);
  const s = C.s || 1, x = C.at.x, y = C.at.y, f = C.atFoot;
  if (key === 'frost') {
    const n = Math.max(1, (a.n | 0) || 1), k = Math.min(1.25, 0.92 + 0.08 * n);
    under(C, x, y + 6 * s, 38 * s * k, { a: 0.22, life: 0.18 });
    sp(C, { cell: 'frost', x, y: y + 4 * s, s: 12 * s * k, s1: 28 * s * k, sp: 7, rot: C.rnd() * 0.5, vrot: 0.5, life: 0.24,
      row: R.ice, flags: ICE.flags, heatOff: -0.06, heatK: 1.1, noiseK: 0.06, outline: 1.5, core: 0.7, e1: 1.05, es: 0.45, fo: 0.92, hold: HOLD, tag: 'core', seed: C.rnd() });
    sp(C, { cell: 'dot', x, y: y + 4 * s, s: 8 * s * k, s1: 3 * s, sp: 2.5, life: 0.07, row: R.iceLt, flags: FLOW, heatOff: 0.42, noiseK: 0, outline: 0, core: 4 * s, fo: 0.7, tag: 'core', seed: 0 });
    ring(C, x, y + 6 * s, 12 * s, 54 * s * k, { life: 0.24, row: R.iceLt, emit: false, th: 0.24, heat: 0.35 });
    ring(C, f.x, f.y - 2 * s, 14 * s, 68 * s * k, { life: 0.30, sy: 0.26, row: R.iceLt, emit: false, th: 0.26, heat: 0.25, layer: 'under', delay: 0.02 });
    const nC = n >= 3 ? 3 : 2;
    for (let i = 0; i < nC; i++) {
      const sg = i === 0 ? -1 : i === 1 ? 1 : (C.rnd() < 0.5 ? -1 : 1);
      const sx0 = (i === 0 ? 18 : i === 1 ? 15 : 11) * s * k;
      sp(C, { cell: 'iceCrystal', x: x + sg * (28 + i * 10) * s, y: y + (10 - i * 8) * s, s: sx0 * 0.45, s1: sx0, sp: 7, sy: 1.45, rot: sg * (0.48 + i * 0.14),
        life: 0.28, delay: 0.02 + i * 0.025, hold: HOLD, row: i === 1 ? R.iceLt : R.ice, flags: ICE.flags, heatOff: -0.04, heatK: 1.08, noiseK: 0.06,
        outline: 1.3, core: 0.45, e1: 1.05, es: 0.52, fo: 0.88, tag: 'shape', seed: (0.18 + i * 0.31) % 1 });
    }
    const nM = C.n(2 + Math.min(4, n));
    for (let i = 0; i < nM; i++) {
      const an = (C.rnd() - 0.5) * 2.2, v = lerp(24, 68, C.rnd()) * s;
      sp(C, { cell: 'frost', x: x + (C.rnd() - 0.5) * 68 * s, y: y + (C.rnd() - 0.5) * 32 * s, vx: Math.sin(an) * v, vy: 12 * s + C.rnd() * 24 * s, k: 2.5, gy: 42,
        life: lerp(0.38, 0.56, C.rnd()), delay: 0.03 + C.rnd() * 0.06, s: lerp(4.5, 7.5, C.rnd()) * s, s1: 2.5 * s, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 3,
        row: R.iceLt, flags: ICE.flags, heatOff: 0.1, noiseK: 0.06, outline: 0.9, core: 0.4, fi: 0.06, fo: 0.65, tag: 'spark', seed: C.rnd() });
    }
    if (C.ref) C.vfx.rim(C.ref, 0.55);
    return;
  }
  // key === 'frozen'（瞬冻封壳）：向内锁气 → 折射脉冲 + 多面冰罩凝实 + 前后分层冰晶簇拔起 + 碎冰屑崩落
  const fy = f.y;
  ring(C, x, y, 88 * s, 20 * s, { life: 0.11, sp: 1.5, row: R.iceLt, emit: false, th: 0.38, fi: 0.1, es: 0.92, heat: 0.35 });
  under(C, x, y + 10 * s, 72 * s, { a: 0.28, life: 0.32, delay: 0.03 });
  ring(C, f.x, fy - 2 * s, 22 * s, 128 * s, { life: 0.38, sy: 0.28, row: R.iceLt, emit: false, th: 0.30, layer: 'under', delay: 0.03, heat: 0.32 });
  KIT.decal(C, 'crack', f.x, fy - 1 * s, 108, { row: R.iceLt, life: 0.85, delay: 0.03 });
  C.vfx.distort({ x, y: y + 6 * s, r0: 26 * s, r1: 140 * s, w: 0.11, strength: 10, life: 0.28, delay: 0.03 });
  // 瞬凝多面冰封棱罩（尖冠晶体从 55% 猛胀到 108% 再无缝收进常驻冰壳；主角是棱罩与切面晶簇，不再贴大号雪花）
  sp(C, { cell: 'iceBlock', x, y: fy - 54 * s, s: 38 * s, s1: 72 * s, sp: 8, sy: 1.04, rot: 0, life: 0.36, delay: 0.035, hold: HOLD,
    row: R.ice, flags: ICE.flags, heatOff: 0.02, heatK: 1.08, noiseK: 0.06, a: 0.68, add: 0.18, outline: 1.6, core: 0.6, e1: 1.05, es: 0.58, fo: 0.88, tag: 'core', seed: 0.27 });
  sp(C, { cell: 'frost', x, y: y + 4 * s, s: 10 * s, s1: 24 * s, sp: 8, rot: 0.2, life: 0.14, delay: 0.035, row: R.iceLt, flags: ICE.flags, heatOff: 0.22, noiseK: 0.06, outline: 1.3, core: 0.9, e1: 1.05, es: 0.35, fo: 0.88, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'dot', x, y: y + 4 * s, s: 15 * s, s1: 4 * s, sp: 2.5, life: 0.08, delay: 0.035, row: R.iceLt, flags: FLOW, heatOff: 0.45, noiseK: 0, outline: 0, core: 7 * s, fo: 0.7, tag: 'core', seed: 0 });
  // 5 根前后分层外展拔起的切面冰晶簇（背后 3 根外展高耸、身前 2 根斜锁，全都在 fy 之上）
  const spires = [
    { dx: -52, h: 76, w: 0.56, rot: -0.34, dl: 0.03, layer: 'under', row: R.ice, a: 0.94, sd: 0.21 },
    { dx:  12, h: 88, w: 0.54, rot:  0.09, dl: 0.02, layer: 'under', row: R.ice, a: 0.94, sd: 0.64 },
    { dx:  54, h: 70, w: 0.56, rot:  0.36, dl: 0.04, layer: 'under', row: R.ice, a: 0.92, sd: 0.38 },
    { dx: -54, h: 44, w: 0.58, rot: -0.38, dl: 0.06, layer: 'high',  row: R.ice, a: 0.76, sd: 0.14 },
    { dx:  56, h: 40, w: 0.58, rot:  0.38, dl: 0.07, layer: 'high',  row: R.ice, a: 0.74, sd: 0.78 },
  ];
  for (const sp0 of spires) {
    const sh = sp0.h * s, sw = sh * sp0.w;
    sp(C, { cell: 'iceCrystal', x: f.x + sp0.dx * s, y: fy - 5 * s - sh * 0.64, s: sw * 0.35, s1: sw, sp: 8, sy: 1 / sp0.w, rot: sp0.rot,
      life: 0.42, delay: sp0.dl, hold: HOLD, layer: sp0.layer, row: sp0.row, flags: ICE.flags, heatOff: -0.02, heatK: 1.08, noiseK: 0.06,
      a: sp0.a, outline: 1.5, core: 0.55, e1: 1.05, es: 0.58, fo: 0.85, tag: 'shape', seed: sp0.sd });
  }
  chips(C, x, y + 6 * s, 5, -PI / 2, 1.35, { delay: 0.04, s: 7, sp0: 210, sp1: 460, gy: 720, life: 0.42 });
  const nSnow = C.n(4);
  for (let i = 0; i < nSnow; i++) {
    sp(C, { cell: 'frost', x: x + (C.rnd() - 0.5) * 90 * s, y: y - 10 * s + (C.rnd() - 0.5) * 44 * s, vx: (C.rnd() - 0.5) * 90 * s, vy: 10 * s + C.rnd() * 35 * s, k: 2.5, gy: 55,
      life: lerp(0.45, 0.72, C.rnd()), delay: 0.06 + C.rnd() * 0.08, s: lerp(5, 8.5, C.rnd()) * s, s1: 2.5 * s, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 4,
      row: R.iceLt, flags: ICE.flags, heatOff: 0.14, noiseK: 0.06, outline: 0.9, core: 0.4, fi: 0.06, fo: 0.65, tag: 'spark', seed: C.rnd() });
  }
  C.hostLight(x, y, C.pal.ice2 || C.th.glow, 0.75, 210, 260, fy);
  if (C.ref) C.vfx.rim(C.ref, 0.95);
}
/** 碎冰收割（v3）：保留 icicle + frost（守碎冰单测），补切面冰晶爆裂 + 折射扭曲 + 冷霜细环。 */
function iceShatter3(C, a) {
  const n = Math.max(1, (a && a.n) | 0), k = Math.min(1.5, 0.84 + 0.08 * n), x = C.at.x, y = C.at.y, s = C.s || 1;
  under(C, x, y, 48 * s * k, { a: 0.26, life: 0.22 });
  sp(C, { cell: 'frost', x, y, s: 14 * s * k, s1: 38 * s * k, sp: 7, rot: C.rnd() * 0.6, life: 0.22,
    row: R.iceLt, flags: ICE.flags, heatOff: 0.12, heatK: 1.1, noiseK: 0.06, outline: 1.6, core: 1.2, e1: 1.05, es: 0.4, fo: 0.9, hold: HOLD, tag: 'core', seed: C.rnd() });
  sp(C, { cell: 'dot', x, y, s: 12 * s * k, s1: 3 * s, sp: 2.5, life: 0.07, row: R.iceLt, flags: FLOW, heatOff: 0.45, noiseK: 0, outline: 0, core: 6 * s, fo: 0.7, tag: 'core', seed: 0 });
  ring(C, x, y, 16 * s * k, 84 * s * k, { life: 0.24, row: R.iceLt, emit: false, th: 0.28, heat: 0.35 });
  C.vfx.distort({ x, y, r0: 18 * s * k, r1: 105 * s * k, w: 0.1, strength: 8, life: 0.24 });
  chips(C, x, y, 4 + Math.min(5, n), 0, PI, { s: 9.5 * k, sp0: 250, sp1: 580, gy: 760, life: 0.52 });
  for (let i = 0; i < 3; i++) {
    const an = -PI / 2 + (i - 1) * 1.15 + (C.rnd() - 0.5) * 0.25, v = lerp(160, 320, C.rnd()) * s;
    sp(C, { cell: 'iceCrystal', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 4, gy: 620, life: 0.44,
      s: (9 + 2 * k) * s, sy: 1.35, rot: an + PI / 2, vrot: (i - 1) * 5, row: R.ice, flags: ICE.flags, heatOff: 0.05, heatK: 1.08, noiseK: 0.06,
      outline: 1.2, core: 0.4, e1: 1.05, es: 0.55, fo: 0.8, tag: 'spark', seed: (0.2 + i * 0.31) % 1 });
  }
  const nM = C.n(2 + Math.min(3, n >> 1));
  for (let i = 0; i < nM; i++) {
    const an = C.rnd() * TAU, v = lerp(90, 260, C.rnd()) * s;
    sp(C, { cell: 'frost', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3.5, gy: 320, life: 0.48,
      s: 6.5 * s, s1: 2.5 * s, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 6, row: R.iceLt, flags: ICE.flags, heatOff: 0.14, noiseK: 0.06, outline: 0.9, core: 0.4, fo: 0.7, tag: 'spark', seed: C.rnd() });
  }
  if (C.ref) C.vfx.rim(C.ref, 0.8);
}

/** 灼烧回合末跳伤 v3：脚下与体内火势向上一窜（暗托 + 内燃爆团 + 白芯 + 细环 + 3 根动态火舌 + 上窜火星 + 一缕升腾烟丝）。 */
function burnTick3(C, a) {
  if (C.ref) C.vfx.ignite(C.ref);
  const s = C.s || 1, x = C.at.x, y = C.at.y + 6 * s;
  under(C, x, y + 4 * s, 54 * s, { a: 0.26, life: 0.24 });
  glow(C, x, y, 52 * s, { life: 0.20, a: 0.28, emit: true });
  sp(C, { cell: 'blast', x, y, s: 26 * s, s1: 46 * s, sp: 7, life: 0.20, rot: C.rnd() * 0.5, row: R.fire, flags: MAIN | RAD | E1, heatOff: 0.14, noiseK: 0.4, nScroll: 1.4,
    outline: 1.5, core: 2.2, e1: 1.05, es: 0.38, fo: 0.95, hold: HOLD, tag: 'core', seed: C.rnd() });
  core(C, x, y, 13 * s, { life: 0.07 });
  ring(C, x, y + 4 * s, 16 * s, 72 * s, { life: 0.22, row: R.fire, th: 0.28 });
  tongue(C, x - 14 * s, y + 8 * s, -PI / 2 - 0.28, 52 * s, { life: 0.38, delay: 0 });
  tongue(C, x + 2 * s, y + 6 * s, -PI / 2 + 0.04, 66 * s, { life: 0.42, delay: 0.025 });
  tongue(C, x + 16 * s, y + 10 * s, -PI / 2 + 0.32, 44 * s, { life: 0.34, delay: 0.05 });
  streaks(C, x, y, 4, -PI / 2, 0.85, { s: 6, sp0: 360, sp1: 780, life: 0.28 });
  embers(C, x, y, 4, { delay: 0.06, life: 0.78 });
  wisp(C, x + (C.rnd() - 0.5) * 18 * s, y - 8 * s, { h: 64, w: 4.8, life: 0.76, delay: 0.14 });
  if (C.ref) C.vfx.rim(C.ref, 0.75);
}

const PARTS = {
  burnTick: burnTick3,
  muzzle: (C, a) => muzzle3(C, a),
  tracer: tracerPart,
  flameTracer: flameTracerPart,
  flameHit: (C, a) => hit3(C, a),
  ignite: (C) => ignite3(C),
  petals: (C, a) => petals3(C, a),
  rose: (C, a) => rose3(C, a),
  blast: (C, a) => blast3(C, a),
  heatWave: (C) => heatWave3(C),
  consume: (C) => consume3(C),
  meteor: meteorPart,
  slash: slashPart,
  glint: glintPart,
  pierce: piercePart,
  stardust: stardustPart,
  frostCharge: frostChargePart,
  frostCleave: frostCleavePart,
  frostSpread: (C) => frostSpread3(C),
  frostBlade: frostBladePart,
  cylinder: cylinderPart,
  spray: spray3,
  statusPop: statusPop3,
  iceShatter: iceShatter3,
};
/** 缺省 v3 的母题表：共用零件在下，单卡 LOOK3 同名键在上。显式 v2 不要调。 */
export function overFor(id) {
  const card = LOOK3[id];
  return Object.assign({}, PARTS, card || null);
}
