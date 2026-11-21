/* 特效路径（纯函数、零分配）：二次贝塞尔、缓动、飞行星芒的轨迹。
 * 与 layout.qpt 同一条公式，但结果写进调用方给的 out，不新建对象（帧循环里每帧要算几十个点）。
 * 本文件不碰 DOM，node 里可直接 import 测试。
 */

/** 二次贝塞尔取点，写进 out。 */
export function quadInto(x0, y0, cx, cy, x1, y1, t, out) {
  const u = 1 - t;
  out.x = u * u * x0 + 2 * u * t * cx + t * t * x1;
  out.y = u * u * y0 + 2 * u * t * cy + t * t * y1;
  return out;
}

/** 与 layout.qpt(l, t) 等价的零分配版本（星光连线 / 回响飞行用）。 */
export function qptInto(l, t, out) {
  return quadInto(l.x0, l.y0, l.cx, l.cy, l.x1, l.y1, t, out);
}

export function easeOut(t) { return 1 - (1 - t) * (1 - t); }
export function easeIn(t) { return t * t; }
export function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }

/* 飞行星芒（旅行者）的参数布局：每个旅行者在 Float32Array 里占 TP 个数。
 *   kind 0 弧线：a → (控制点 c) → b
 *   kind 1 回响：a（目标胸口）→ 拱起（c）→ b（= 星光连线中点）→ 沿连线走到 tEnd（0 = p1 胸口，1 = p2 胸口）
 */
export const TP = 14;
export const T_AX = 0, T_AY = 1, T_CX = 2, T_CY = 3, T_BX = 4, T_BY = 5, T_SPLIT = 6;
export const T_L = 7;          // 7..12：连线 x0 y0 cx cy x1 y1
export const T_TEND = 13;

/** 旅行者在归一化进度 u（0–1）处的位置，写进 out。f = 参数数组，o = 该旅行者的起始下标。 */
export function travPos(kind, f, o, u, out) {
  if (u < 0) u = 0; else if (u > 1) u = 1;
  if (kind === 0) {
    return quadInto(f[o + T_AX], f[o + T_AY], f[o + T_CX], f[o + T_CY], f[o + T_BX], f[o + T_BY], easeInOut(u), out);
  }
  const s = f[o + T_SPLIT];
  if (u < s) {
    // 第一段：从目标胸口拱起、并入连线中点（先快后慢，像被"吸"进连线）
    return quadInto(f[o + T_AX], f[o + T_AY], f[o + T_CX], f[o + T_CY], f[o + T_BX], f[o + T_BY], easeOut(u / s), out);
  }
  // 第二段：沿连线从中点（t = 0.5）走到搭档胸口
  const w = easeInOut((u - s) / (1 - s));
  const t = 0.5 + (f[o + T_TEND] - 0.5) * w;
  const L = o + T_L;
  return quadInto(f[L], f[L + 1], f[L + 2], f[L + 3], f[L + 4], f[L + 5], t, out);
}
