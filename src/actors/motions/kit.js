/* 动作模块通用件（A 运行时岗）：缓动、关键姿势表插值、贴地反解、两节肢体换算。
 * 规格：doc/twin-spire/dev/演员系统_v1.md §4；姿势 P 的格式见 contracts.js（每根骨骼 [转角, 平移 x, 平移 y, 缩放 x, 缩放 y]，ref 像素）。
 * 全部函数每帧可调、不分配对象（keyPose / makeKeys 只在 setup 里调）。
 *
 * 贴地反解 solveLegs：**运行时会自动调**（动作模块的 idle + 动作姿势叠完之后、蒙皮之前）。动作模块一般不用自己调；
 * 如果模块确实要在贴地之后再改姿势，可以自己先调 solveLegs(P, c)，运行时看到 c.legsDone 就不再调第二遍（它不是幂等的）。
 * 离地高度写 c.out.air（ref 像素，正 = 向上），由 solveLegs 在贴地求解之后叠到根骨骼上（没有腿的演员同样由运行时叠）。
 */
import { solveLimb, limbBend } from '../mesh_rig.js';

/* ───────── 缓动（u ∈ [0, 1]）───────── */
export const linear = (u) => u;
export const easeInQuad = (u) => u * u;
export const easeOutQuad = (u) => 1 - (1 - u) * (1 - u);
export const easeInOutQuad = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
export const easeOutCubic = (u) => 1 - (1 - u) * (1 - u) * (1 - u);
export const easeInOutCubic = (u) => (u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2);
export const easeOutQuart = (u) => 1 - (1 - u) ** 4;
export const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
export const easeOutBack = (u) => { const c1 = 1.70158, c3 = c1 + 1, v = u - 1; return 1 + c3 * v * v * v + c1 * v * v; };
export const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
export const lerp = (a, b, u) => a + (b - a) * u;
/** smoothstep：x 从 a 到 b 时 0 → 1。 */
export const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
/** 阻尼振荡 e^(−t/τ)·cos(2πt/T)（受击回弹、落地回弹）。 */
export const ring = (t, tau, period) => Math.exp(-t / tau) * Math.cos((2 * Math.PI * t) / period);
/** 0 → 1 → 0 的钟形（t ∈ [a, b] 内 sin 半波），区间外 0。 */
export const bump = (a, b, t) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));
/** 缓动按名字取（rig.json 的 actions.*.p 里写名字，例 "inOutSine"；也认带 ease 前缀的写法 "easeInOutSine"）。 */
export const EASE = Object.freeze({
  linear, inQuad: easeInQuad, outQuad: easeOutQuad, inOutQuad: easeInOutQuad, outCubic: easeOutCubic,
  inOutCubic: easeInOutCubic, outQuart: easeOutQuart, inOutSine: easeInOutSine, outBack: easeOutBack,
});
/** 名字 → 缓动函数（函数原样返回；未知名字抛错）。只在 setup 里调。 */
export function ease(e) {
  if (typeof e === 'function') return e;
  if (e == null) return easeInOutSine;
  const k = String(e).replace(/^ease/, '');
  const f = EASE[k] || EASE[k.charAt(0).toLowerCase() + k.slice(1)];
  if (!f) throw new Error('kit.ease：未知缓动 ' + e);
  return f;
}

/* ───────── 关键姿势表 ───────── */

/**
 * 建一张关键姿势（setup 里调）：o = { 骨骼名: [转角, 平移x, 平移y, 缩放x增量, 缩放y增量] }，返回长度 nb·5 的 Float32Array（全是"增量"，
 * 叠加到当前 P 上；缩放槽也是增量：0.03 = 放大 3%）。未知骨骼名直接抛错（rig 和动作模块对不上时尽早发现）。
 */
export function keyPose(B, nb, o) {
  const a = new Float32Array(nb * 5);
  for (const k in o) {
    const i = B[k];
    if (i === undefined) throw new Error('keyPose：rig 里没有骨骼 ' + k);
    const v = o[k];
    for (let j = 0; j < 5 && j < v.length; j++) a[i * 5 + j] = v[j] || 0;
  }
  return a;
}

/**
 * 建关键姿势表（setup 里调）：times = 每个关键姿势的时刻（升序），poses = keyPose 的结果（或 { 骨骼名: [...] } 对象），
 * eases = 每段的缓动（函数 / 名字，或长度 = 段数的数组；缺省 easeInOutSine）。返回给 applyKeys 用的表。
 */
export function makeKeys(B, nb, times, poses, eases) {
  if (times.length !== poses.length || times.length < 2) throw new Error('makeKeys：times 与 poses 长度要相同且至少 2 个');
  const P = poses.map((p) => (p instanceof Float32Array ? p : keyPose(B, nb, p)));
  const E = [];
  for (let i = 0; i < times.length - 1; i++) E.push(ease(Array.isArray(eases) ? eases[i] : eases));
  return { t: Float32Array.from(times), p: P, e: E, n: nb * 5 };
}

/** 按时间 t 在关键姿势表里插值，乘 w 后叠加到 P（不分配）。t 超出表的范围时夹到两端。 */
export function applyKeys(P, K, t, w = 1) {
  const T = K.t, last = T.length - 1;
  let i = 0;
  while (i < last - 1 && t > T[i + 1]) i++;
  const span = T[i + 1] - T[i];
  const u = K.e[i](clamp01(span > 0 ? (t - T[i]) / span : 1));
  const A = K.p[i], Bk = K.p[i + 1], n = K.n;
  if (w === 1) for (let k = 0; k < n; k++) P[k] += A[k] + (Bk[k] - A[k]) * u;
  else for (let k = 0; k < n; k++) P[k] += (A[k] + (Bk[k] - A[k]) * u) * w;
  return P;
}

/* ───────── 两节肢体 ───────── */
const LIMB = new Float64Array(4);

/**
 * 两节肢体（手臂 / 怪的足）按"整条摆角 swing + 关节弯曲 bend"叠加转角（mesh_rig.solveLimb 的封装）：
 * upper / lower = 骨骼下标；末端 = lower 的末端 (tx, ty)。往 P[upper·5]、P[lower·5] 各加局部转角，返回 [上段, 下段, 末端 dx, dy]（共享的
 * 暂存数组，下次调用会被覆盖）。c = MotionCtx（用它的绑定骨骼坐标 c.BX / c.BY / c.TX / c.TY）。
 */
export function limb(P, c, upper, lower, swing, bend) {
  solveLimb(c.BX[upper], c.BY[upper], c.BX[lower], c.BY[lower], c.TX[lower], c.TY[lower], swing, bend, LIMB);
  P[upper * 5] += LIMB[0];
  P[lower * 5] += LIMB[1];
  return LIMB;
}

/* ───────── 腿：贴地反解（骨骼试水 v1 的算法，按演员实例的骨骼表跑）───────── */
// 关键帧语义（美术风格/本项目约定「Q 版骨骼小人」·膝盖）：根骨骼只平移，ty = 下压量 D（髋往下沉多少，两条腿各自按余弦定理反算屈膝，
// 两只鞋底同时落地）；倾斜 / 挤压放在 hip；大腿槽 = 整条腿摆角，小腿槽 = 最小屈膝（空中收腿 / 待机微屈），脚掌槽 = 脚掌世界倾角
// （正 = 脚跟抬起）；离地高度 c.out.air 在贴地之后叠加；屈膝上限 BEND_MAX。
export const BEND_MAX = 0.79;

function contactY(L, tilt) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  let m = -Infinity;
  for (let i = 0; i < L.cn; i++) { const y = L.cx[i] * s + L.cy[i] * c; if (y > m) m = y; }
  return m;
}

function legPass(P, c, D) {
  const legs = c.legs, BX = c.BX, BY = c.BY;
  let minF = Infinity;
  for (let g = 0; g < legs.length; g++) {
    const L = legs[g], cs = Math.cos(L.sw), sn = Math.sin(L.sw);
    const uy = sn * L.ux + cs * L.uy, co = contactY(L, L.tl);
    let b = 0;
    if (uy > 0.2) {
      const need = (L.ground - co - (BY[L.thi] + D)) / uy;
      if (need < L.len0) b = limbBend(BX[L.thi], BY[L.thi], BX[L.shi], BY[L.shi], BX[L.fti], BY[L.fti], need);
    }
    b = Math.min(BEND_MAX, Math.max(L.bk, b > 0 ? b : 0));
    solveLimb(BX[L.thi], BY[L.thi], BX[L.shi], BY[L.shi], BX[L.fti], BY[L.fti], L.sw, b, LIMB);
    P[L.thi * 5] = LIMB[0]; P[L.shi * 5] = LIMB[1]; P[L.fti * 5] = L.tl - (LIMB[0] + LIMB[1]);
    L.bend = b;
    const f = L.ground - (BY[L.fti] + LIMB[3] + D + co);
    L.lift = f;
    if (f < minF) minF = f;
  }
  return minF;
}

/**
 * 贴地反解 + 叠离地高度。c.legs = 运行时从 rig 建好的腿表（mesh.limb === 'leg' 且链长 3 的网格部件）；没有腿时只把 c.out.air 叠到根骨骼。
 * 结果：c.drop = 本帧下压量（ref 像素，影子用），c.knee = 两腿里最大的屈膝角；置 c.legsDone = true。
 */
export function solveLegs(P, c) {
  if (c.legsDone) return;
  c.legsDone = true;
  const R0 = c.R0, air = c.out.air || 0, legs = c.legs;
  if (!legs || !legs.length) { c.drop = 0; c.knee = 0; P[R0 + 2] -= air; return; }
  for (let g = 0; g < legs.length; g++) { const L = legs[g]; L.sw = P[L.thi * 5]; L.bk = Math.max(0, P[L.shi * 5]); L.tl = P[L.fti * 5]; }
  let D = P[R0 + 2];
  const minF = legPass(P, c, D);
  // 贴地时：两脚都悬空 → 整体压下去；有脚陷地（屈到上限还不够）→ 整体抬起来。再解一遍
  if (air <= 0 && Math.abs(minF) > 0.05) { D += minF; legPass(P, c, D); }
  let knee = 0;
  for (let g = 0; g < legs.length; g++) if (legs[g].bend > knee) knee = legs[g].bend;
  c.drop = D; c.knee = knee;
  P[R0 + 2] = D - air;
}
