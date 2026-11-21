/* 随机：mulberry32。状态是一个对象 {s}（int32），只由规则核心推进；与 tools/sim 改造前的 mulberry32 闭包逐位一致。
 * 确定性约束（契约 §5.3）：只用整数位运算与 Math.imul / floor；不用 Math.random / Date / performance.now。 */

/** 推进一步，返回 [0, 1)。rng = {s}；模拟多场共用同一个对象（直接引用，不复制）。 */
export function rngNext(rng) {
  const a = (rng.s + 0x6d2b79f5) | 0;
  rng.s = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 由种子建随机流状态（与旧版 mulberry32(seed) 的初值 seed >>> 0 相同）。 */
export function makeRng(seed) {
  return { s: seed >>> 0 };
}

/** Fisher–Yates（从尾到头、j = floor(r·(i+1))），返回打乱后的新数组，不改原数组。与模拟的 shuffle 逐位一致。 */
export function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rngNext(rng) * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
