/* 局内随机：按用途分流（局内流程 §1.4 M7 / §7：map / q / enc / reward / relic / shop / event / misc）。
 * 状态纯 JSON：run.rs = { 流名: 整数 }，存档、读档后接着同一条随机流（同种子 + 同操作序列 → 同结果）。
 * 算法 mulberry32（与主流程灰盒一致）。只给局内流程用；战斗内随机仍只用 core 的 state.rng。 */

export const STREAMS = Object.freeze(['map', 'q', 'enc', 'reward', 'relic', 'shop', 'event', 'misc', 'battle']);

function mb(a) {
  a |= 0; a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [a, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}

/** 新的一组随机流（每条流的种子由局种子派生）。 */
export function seedStreams(seed) {
  const rs = {};
  STREAMS.forEach((s, i) => { rs[s] = (seed * 7919 + i * 104729 + 13) | 0; });
  return rs;
}

/** 绑定到某个 run 的随机工具（run.rs 被原地推进）。 */
export function rngOf(run) {
  const rnd = (s) => {
    if (run.rs[s] == null) run.rs[s] = (run.seed * 31 + s.length * 977) | 0;
    const r = mb(run.rs[s]); run.rs[s] = r[0]; return r[1];
  };
  const ri = (s, a, b) => a + Math.floor(rnd(s) * (b - a + 1));
  const pick = (s, arr) => arr[Math.floor(rnd(s) * arr.length)];
  const wpick = (s, pairs) => {
    let x = rnd(s) * pairs.reduce((t, p) => t + p[1], 0);
    for (const [k, w] of pairs) { if ((x -= w) < 0) return k; }
    return pairs[pairs.length - 1][0];
  };
  const shuffle = (s, arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  };
  return { rnd, ri, pick, wpick, shuffle };
}
