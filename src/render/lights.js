/* 瞬时点光源（统一渲染 v1 · "动作带光"）：剑光、枪口火、引爆、星痕在统一光照里当作一次性点光，照亮出手者、目标与附近地面，约 250 ms 衰减。
 * 固定 4 个槽（满了顶掉最弱的），帧里零分配：sample(now) 把还亮着的写进预分配的 Float32Array，舞台着色器按 uniform 数组读。
 *
 *   const L = createLights();   L.push({ x, y, gy, color: [r,g,b], k: 1, r: 260, dur: 260 }, now)
 *   L.sample(now) → 亮着几盏；L.pos（x, y, 半径, 强度）/ L.col（r, g, b, 0）各 4×4
 *   L.alive(now)  还有没灭的（渲染器据此保持动作帧率）
 */
export const MAX_LIGHTS = 4;
export const LIGHT_RISE_MS = 30;

export function createLights() {
  const n = MAX_LIGHTS;
  const X = new Float32Array(n), Y = new Float32Array(n), R = new Float32Array(n), K = new Float32Array(n);
  const CR = new Float32Array(n), CG = new Float32Array(n), CB = new Float32Array(n);
  const T0 = new Float64Array(n), DUR = new Float32Array(n), GY = new Float32Array(n);
  const pos = new Float32Array(n * 4), col = new Float32Array(n * 4);
  let count = 0;

  /** 某槽此刻的强度（0..1 × k）。起亮 30ms，之后按 (1 − u)² 衰减到 dur。 */
  function level(i, now) {
    const t = now - T0[i];
    if (t < 0 || t >= DUR[i]) return 0;
    if (t < LIGHT_RISE_MS) return K[i] * (t / LIGHT_RISE_MS);
    const u = (t - LIGHT_RISE_MS) / Math.max(1, DUR[i] - LIGHT_RISE_MS);
    return K[i] * (1 - u) * (1 - u);
  }

  const api = {
    pos, col, gy: GY,
    get count() { return count; },
    /** o = { x, y（设计坐标）, color: [r,g,b], k = 1, r = 260（设计 px）, dur = 260（ms）}。 */
    push(o, now) {
      let slot = -1, weakest = Infinity;
      for (let i = 0; i < n; i++) {
        if (now - T0[i] >= DUR[i] || now < T0[i]) { slot = i; break; }   // 空槽（按时间判，刚点亮的那一刻强度虽为 0 也不算空）
        const l = level(i, now);
        if (l < weakest) { weakest = l; slot = i; }
      }
      const c = o.color || [1, 1, 1];
      X[slot] = +o.x || 0; Y[slot] = +o.y || 0; R[slot] = o.r > 0 ? +o.r : 260; K[slot] = o.k > 0 ? +o.k : 1;
      CR[slot] = c[0]; CG[slot] = c[1]; CB[slot] = c[2];
      T0[slot] = now; DUR[slot] = o.dur > 0 ? +o.dur : 260;
      GY[slot] = Number.isFinite(o.gy) ? +o.gy : Y[slot] + 110;   // 地面光斑的 y（缺省胸口往下 110）
      return slot;
    },
    /** 写 pos / col（未亮的槽强度 0），返回亮着的盏数。 */
    sample(now) {
      count = 0;
      for (let i = 0; i < n; i++) {
        const l = level(i, now), o = i * 4;
        pos[o] = X[i]; pos[o + 1] = Y[i]; pos[o + 2] = R[i]; pos[o + 3] = l;
        col[o] = CR[i]; col[o + 1] = CG[i]; col[o + 2] = CB[i]; col[o + 3] = 0;
        if (l > 0) count++;
      }
      return count;
    },
    alive(now) { for (let i = 0; i < n; i++) if (now - T0[i] < DUR[i] && now >= T0[i]) return true; return false; },
    /** 某设计坐标点此刻受到的总光（标量，测试 / 演员反应用）。 */
    at(x, y, now) {
      let s = 0;
      for (let i = 0; i < n; i++) {
        const l = level(i, now); if (l <= 0) continue;
        const d = Math.hypot(x - X[i], y - Y[i]) / R[i];
        s += l * Math.exp(-d * d * 2.2);
      }
      return s;
    },
    clear() { for (let i = 0; i < n; i++) DUR[i] = 0; count = 0; },
  };
  return api;
}
