/* cards 模块 · 卡面皮肤（局外收藏「星绘卡面」）的运行时选择（纯函数 + 一份模块状态；node 可测）。技术美术 2026-11-22。
 * 默认卡面一律是程序插画；已经生图的人物卡图（figures_baked.js 里的 62 张）降为可收藏的「星绘卡面」：解锁后可以给对应的卡换上。
 * 规则数据（掉落、概率、保底、补偿）在 src/run/skins.js；这里只回答"这张卡现在用不用星绘卡面"。
 * 局内外壳读到局外进度后调 setSkinPrefs({ own, use, auto })：
 *   own  = 已拥有的星绘卡面（卡 id 数组 / Set）；
 *   use  = 逐张选择 { 卡 id: true（用星绘）| false（用程序卡面） }，没写的按 auto；
 *   auto = 一键默认：拥有的卡面默认就用（true）/ 默认仍用程序卡面（false）。
 * 没调用过 setSkinPrefs 时（node 单测、预览页）一律不用星绘卡面。改了偏好要让缓存 outerHTML 的界面重建卡（skinRev() 变了就清缓存）。 */
import { FIGURES } from './figures.js';
import { BAKED } from './figures_baked.js';

/** 全部星绘卡面（= 有烘焙人物图的卡 id），顺序固定。 */
export const SKIN_IDS = Object.freeze(Object.keys(BAKED).filter((id) => FIGURES[id]));
const SKIN_SET = new Set(SKIN_IDS);
export const hasSkin = (id) => SKIN_SET.has(id);

let OWN = new Set(), USE = {}, AUTO = true, REV = 0;
/** 设偏好（见文件头）。返回新的版本号。 */
let SIG = '';
export function setSkinPrefs(p) {
  p = p || {};
  const own = [...(p.own || [])].filter((id) => SKIN_SET.has(id)).sort(), use = Object.assign({}, p.use || {}), auto = p.auto !== false;
  const sig = JSON.stringify([own, Object.keys(use).sort().map((k) => [k, !!use[k]]), auto]);
  if (sig === SIG && REV) return REV;   // 没变就不动版本号（loadMeta 每次都会同步一次，缓存不该因此失效）
  SIG = sig; OWN = new Set(own); USE = use; AUTO = auto;
  return ++REV;
}
/** 偏好版本号：卡面 outerHTML 缓存按它失效。 */
export const skinRev = () => REV;
/** 这张卡现在用星绘卡面吗。 */
export function skinOn(id) {
  if (!id || !OWN.has(id)) return false;
  return USE[id] != null ? !!USE[id] : AUTO;
}
