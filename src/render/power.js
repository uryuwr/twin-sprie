/* 省电模式（全局设置；统一渲染 v1 从 src/battle/stage/cast.js 挪到这里，cast 原样转出，旧调用不用改）。
 * 省电 = 舞台和演员只画静帧：没有待机动作、星潮不走；只在动作 / 转场 / 参数变化时画，画完即停（零 rAF、零计时器）。
 * 默认关（制作人 2026-11-20）；URL ?powersave=1 临时打开；localStorage 'ts.actors.powerSave' 持久化（键名沿用旧的，老存档不丢）。
 */
export const POWER_SAVE_KEY = 'ts.actors.powerSave';
const subs = new Set();

function urlPowerSave() {
  try { return /(?:^|[?&])powersave=1(?:&|$)/.test(String(globalThis.location && globalThis.location.search).slice(1)); } catch (e) { return false; }
}
/** 省电模式是否打开（URL ?powersave=1 优先，其次 localStorage）。 */
export function getPowerSave() {
  if (urlPowerSave()) return true;
  try { return globalThis.localStorage ? globalThis.localStorage.getItem(POWER_SAVE_KEY) === '1' : false; } catch (e) { return false; }
}
/** 打开 / 关闭省电模式（持久化 + 立即通知舞台与演员）。 */
export function setPowerSave(on) {
  on = !!on;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(POWER_SAVE_KEY, on ? '1' : '0'); } catch (e) { /* 存储被禁用：只本次生效 */ }
  for (const fn of Array.from(subs)) { try { fn(on); } catch (e) { /* 单个订阅出错不影响别的 */ } }
}
/** 订阅切换（返回取消函数）。 */
export function onPowerSave(fn) { subs.add(fn); return () => subs.delete(fn); }
