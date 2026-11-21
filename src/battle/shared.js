/* 战斗视图共用的小工具（四个视图模块 + 控制器共用；纯函数，不碰规则状态）。
 * 由来：修复第 1 轮审查 #27 / #33——令牌读取、refOwner / isTrapRef / other、演出类型缺省规则原先在各模块各写一份，
 * 单位解析还不一致（有的把 ".26s" 当成 0.26ms）。这里是唯一一份；改动前先和各岗位对齐。
 * 带缓存的 DOM 写入器仍各模块一份（三套的 null / 首次写入语义不同，统一要连 2.5 万条整合断言一起回归，留给架构单独做）。 */
export { cardFx } from '../core/index.js';

/** 另一名玩家。 */
export const other = (pid) => (pid === 'p1' ? 'p2' : 'p1');
export const isPid = (x) => x === 'p1' || x === 'p2';
/** 伏星位 ref（'p1#t0'）。 */
export const isTrapRef = (ref) => typeof ref === 'string' && ref.indexOf('#t') > 0;
/** 'p1#t0' → 'p1'；'p2' → 'p2'；其余（敌人、空）→ null。 */
export function refOwner(ref) {
  if (typeof ref !== 'string') return null;
  const c = ref.charCodeAt(0), d = ref.charCodeAt(1);
  if (c === 112 && (d === 49 || d === 50) && (ref.length === 2 || ref.charCodeAt(2) === 35)) return ref.slice(0, 2);
  return null;
}
/** 伏星位 ref 的槽位号（'p1#t1' → 1）；不是伏星位 → -1。 */
export function trapSlotOf(ref) {
  const i = typeof ref === 'string' ? ref.indexOf('#t') : -1;
  return i > 0 ? parseInt(ref.slice(i + 2), 10) : -1;
}

/** CSS 时长 → 毫秒："260ms" → 260，".26s" / "0.26s" → 260，纯数字按毫秒；读不到 / 非正 → d。 */
export function cssMs(raw, d) {
  const t = String(raw == null ? '' : raw).trim();
  const v = parseFloat(t);
  if (!(v > 0)) return d;
  if (/ms$/i.test(t)) return v;
  if (/s$/i.test(t)) return v * 1000;
  return v;
}

/* 令牌缺席时（node 桩、样式表还没到）的兜底：与 src/ui/tokens.css 的值一致。 */
/* UI 动效统一 v1（2026-11-21）：5 档时长 + 4 条命名缓动；旧键 dur.xs/s/m/l/banner、ease.in/out/pop 是它们的别名（值对齐到新档）。 */
export const MO = Object.freeze({ t1: 90, t2: 160, t3: 240, t4: 400, t5: 700, warp: 1800, stagger: 40, read: 1600 });
export const EASE4 = Object.freeze({
  enter: 'cubic-bezier(0.16, 0.84, 0.3, 1)', exit: 'cubic-bezier(0.5, 0, 0.84, 0.3)',
  charge: 'cubic-bezier(0.55, -0.3, 0.8, 0.1)', impact: 'cubic-bezier(0.2, 1.65, 0.42, 1)',
});
const DUR = Object.freeze({ xs: MO.t1, s: MO.t2, m: MO.t3, l: MO.t4, banner: MO.t3 * 3 });
const EASE = Object.freeze({ in: EASE4.exit, out: EASE4.enter, pop: EASE4.impact });
const FX_EASE = Object.freeze({ num: EASE4.enter, slash: EASE4.charge, pop: EASE4.enter });
const MO_CSS = Object.freeze({ t1: '--mo-t1', t2: '--mo-t2', t3: '--mo-t3', t4: '--mo-t4', t5: '--mo-t5', warp: '--mo-warp', stagger: '--mo-stagger', read: '--read-short' });

/**
 * 读一次动效令牌（控制器在 mount 前调，放进 ctx.tokens；模块缺 ctx.tokens 时自己调一次）。
 * 返回 { dur: {xs, s, m, l, banner}（毫秒）, ease: {in, out, pop, enter, exit, charge, impact}, fx: {ease: {num, slash, pop}}, mo: {t1..t5, warp, stagger, read} }。
 */
export function readTokens(doc) {
  const out = { dur: Object.assign({}, DUR), ease: Object.assign({}, EASE, EASE4), fx: { ease: Object.assign({}, FX_EASE) }, mo: Object.assign({}, MO) };
  const win = doc && doc.defaultView;
  const gcs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle.bind(win) : (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  if (!gcs || !doc || !doc.documentElement) return out;
  let cs = null;
  try { cs = gcs(doc.documentElement); } catch (e) { return out; }
  if (!cs) return out;
  const get = (k) => String(cs.getPropertyValue(k) || '').trim();
  for (const k in out.mo) out.mo[k] = cssMs(get(MO_CSS[k]), out.mo[k]);
  for (const k in out.dur) out.dur[k] = cssMs(get('--dur-' + k), out.dur[k]);
  for (const k in out.ease) { const v = get('--ease-' + k); if (v) out.ease[k] = v; }
  for (const k in out.fx.ease) { const v = get('--fx-ease-' + k); if (v) out.fx.ease[k] = v; }
  return out;
}
