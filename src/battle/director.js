/* 演出导演（UI 动效统一 v1 落地，2026-11-21；规范 doc/twin-spire/ui/UI动效统一_v1/规范.md §1.3、§6）
 * 战斗演出的"时间权威"：命中分级（顿帧 / 点光 / 闪白 / 震屏一张表）与拍型常量都只在这里定，stage / fx 只按它播。
 * 结构说明：控制器仍是"逐事件 play → 等节拍"的泵（契约 §4），导演不另起时间轴，而是把五拍落在事件上：
 *   预兆 = 意图 / 选中（stage、cards）；出手 = CARD_PLAY / ENEMY_ACT 的前冲（Promise 在演员命中帧兑现，控制器这时才放 DAMAGE）；
 *   命中 = DAMAGE：stage 冻结演员 stop 毫秒（顿帧）+ 按档点光，fx 同一刻震屏、跳字推迟 stop 才弹；数字 = fx 跳字；收尾 = CARD_MOVE / ENEMY_ACT_END 回位。
 * 纯数据 + 纯函数，node 可测；不起循环、不碰 DOM。 */
import { MO } from './shared.js';
import { PALETTE } from '../render/palette_data.js';

/** 命中三档（规范 §1.3）。light 的 k / r 用统一渲染器的点光口径（接入说明 §4：普通受击 k 1 / r 250，重击 1.35 / 300）。 */
export const HIT = Object.freeze({
  1: Object.freeze({ stop: 40, shake: 1, light: Object.freeze({ k: 0.8, r: 220, dur: MO.t3 }) }),
  2: Object.freeze({ stop: 80, shake: 2, light: Object.freeze({ k: 1.1, r: 270, dur: MO.t4 }) }),
  3: Object.freeze({ stop: 120, shake: 3, light: Object.freeze({ k: 1.4, r: 330, dur: MO.t4 }) }),
});
/** 震屏档 → 时长（毫秒）：1 档 t1、2 档 t3、3 档 t4（振幅走令牌 --fx-jitter / --fx-shake / --fx-shake-big = 2 / 6 / 10 px）。 */
export const SHAKE_DUR = Object.freeze([0, MO.t1, MO.t3, MO.t4]);

const HEAVY_ABS = 15, HEAVY_FRAC = 0.3;
const isPid = (x) => x === 'p1' || x === 'p2';

/** 一次伤害的命中档：0 = 不演命中（无伤害），1 轻 / 2 中 / 3 重。
 *  全挡住 = 1 档（有光、不震）；多段攻击的非末段 = 1 档；你掉血 = 2 档、挨重击 = 3 档；敌人重击 / 被打死 = 2 档。 */
export function hitTier(ev, maxHp) {
  if (!ev || ev.type !== 'damage') return 0;
  const loss = ev.hpLoss | 0;
  if (loss <= 0) return (ev.blocked | 0) > 0 ? 1 : 0;
  const heavy = (ev.amount | 0) >= HEAVY_ABS || (maxHp > 0 && loss >= maxHp * HEAVY_FRAC);
  const last = !(ev.hits > 1) || (ev.hit | 0) >= (ev.hits | 0);
  if (isPid(ev.target)) return heavy ? 3 : (last ? 2 : 1);
  if (!last && !heavy) return 1;
  return heavy || ev.hp === 0 ? 2 : 1;
}
/** 顿帧（毫秒，speed = 1 时）。全挡住不顿。 */
export function stopOf(ev, maxHp) {
  const t = hitTier(ev, maxHp);
  return t && (ev.hpLoss | 0) > 0 ? HIT[t].stop : 0;
}
/** 引爆固定 2 档（规范 §1.3；修 fx/timing.js 注释与代码不一致）。 */
export const DETONATE_TIER = 2;
/** 引爆两套（v1.8 单人闭环，特效美术 2026-11-22）：
 *  coop 配合引爆 = 引爆搭档的星痕：双色爆点、星光连线亮、引爆震 2 档，随后那段伤害命中档至少 3 档（顿帧 / 点光 / 震屏）、跳字大号 × 1.2；
 *  self 自爆 = 引爆自己的星痕：单色、小一圈、连线不亮、引爆只轻抖 1 档，随后那段伤害按导演常规、跳字缩到 0.8 且不用大号。
 *  shake = 引爆那一下的震屏档；hit = 随后那段伤害的命中档下限（0 = 照常）；num = 跳字字号倍率（GPU 世界层 / DOM 回退同口径）；big = 必用大号；light = 引爆点光倍率。 */
export const DET = Object.freeze({
  coop: Object.freeze({ shake: 2, hit: 3, num: 1.2, big: true, light: 1.45 }),
  self: Object.freeze({ shake: 1, hit: 0, num: 0.8, big: false, light: 0.75 }),
});
/** 引爆来源 'self' | 'coop'。主数值岗定字段名之前先认这几种写法：source / from = 'self' | 'partner'（或 'mate' / 'coop'）、self / partner（布尔）；
 *  都没有时看星痕颜色：color = 引爆者自己 → 自爆，否则配合（v1.7 及以前只有引爆搭档这一种）。 */
export function detSide(ev) {
  if (!ev) return 'coop';
  const s = ev.source != null ? ev.source : ev.from;
  if (s === 'self' || s === 'own') return 'self';
  if (s === 'partner' || s === 'mate' || s === 'coop' || s === 'both') return 'coop';
  if (typeof ev.self === 'boolean') return ev.self ? 'self' : 'coop';
  if (typeof ev.partner === 'boolean') return ev.partner ? 'coop' : 'self';
  return ev.color != null && ev.by != null && ev.color === ev.by ? 'self' : 'coop';
}
/** 引爆之后紧跟的那段伤害（同一出手者打同一目标、有掉血或被挡）属于哪一套；pend = { by, target, side }。不匹配返回 null。 */
export function detHitOf(ev, pend) {
  if (!pend || !ev || ev.type !== 'damage' || ev.src !== pend.by || ev.target !== pend.target) return null;
  return pend.side;
}

/** 幕色环境光（规范 §2.4）：--amb = 本幕天空近地与白瓷 40% 混合（与演员环境染色同源），--amb-rim = 本幕主光混白。换幕时写一次，零动画。 */
export function ambOf(act) {
  const a = PALETTE.acts[String(act)] || PALETTE.acts['1'];
  const hx = (h) => { const n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (p, q, k) => p.map((v, i) => Math.round(v + (q[i] - v) * k));
  const css = (c) => 'rgb(' + c.join(',') + ')';
  return { amb: css(mix(hx(a.pal.skyLow), hx(PALETTE.global.porc), 0.4)), rim: css(mix(hx(a.pal.main), [255, 255, 255], 0.35)) };
}
export function writeAmb(el, act) {
  if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
  const v = ambOf(act);
  el.style.setProperty('--amb', v.amb); el.style.setProperty('--amb-rim', v.rim);
}

/** 触屏预留（规范 §9.6）：安全区内缩（设计口径的屏幕像素）。令牌 --safe-l/t/r/b = env(safe-area-inset-*)；桌面全是 0。
 *  舞台缩放只在 resize 时调一次：k = min((宽 − 左右) / 1600, (高 − 上下) / 900)，偏移加上左 / 上。全局舞台（src/render/stage.js）接入时也要用同一个。 */
export function safeInsets(win, el) {
  const z = { l: 0, t: 0, r: 0, b: 0 };
  try {
    const cs = win && el && win.getComputedStyle ? win.getComputedStyle(el) : null;
    if (!cs) return z;
    const g = (k) => { const v = parseFloat(cs.getPropertyValue(k)); return v > 0 ? v : 0; };
    z.l = g('--safe-l'); z.t = g('--safe-t'); z.r = g('--safe-r'); z.b = g('--safe-b');
  } catch (e) { /* 拿不到就当 0 */ }
  return z;
}

/** 演出倍率 → CSS（DOM 过渡统一写 calc(var(--mo-t2) * var(--mo-k))）。speed 0 → 0（直接到终态）。 */
export function writeMoK(el, speed) {
  if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
  const k = speed > 0 ? 1 / speed : 0;
  el.style.setProperty('--mo-k', String(Math.round(k * 1000) / 1000));
}
