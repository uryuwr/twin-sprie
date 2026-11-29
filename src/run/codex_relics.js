/* 星录 ·「遗物」页的数据（UI 设计 + 前端 2026-11-22）：纯数据 + 纯函数，不碰 DOM（界面在 src/menu/codex_relic.js）。
 * 名单、品级、效果全部从 core 现读（core.RELICS + selectors.relicView），数值岗增删遗物不用改这里；分组按遗物自己的字段现算：
 *   cst  星座加护（source 'cst'）· temp 临时增益（source 'temp'）· boss 首领（source 'boss'）· once 一次性（带 once：拿到立刻结算后碎裂）·
 *   flow 流派（归属某位角色：起始遗物 + 只有带这位角色才进池的）· common 通用（其余：星匣 / 商店 / 开局物资 / 事件）。
 * 解锁 / 次数在 src/run/codex.js（seeRelics / seenRelics / relicCounts），本文件只按传进来的"获得过的 id"算。 */
import * as core from '../core/index.js';

export const RELIC_GROUPS = Object.freeze([
  Object.freeze({ k: 'flow', name: '流派', note: '角色专属：起始遗物，以及队伍里有这位角色才会出现的遗物' }),
  Object.freeze({ k: 'common', name: '通用', note: '星匣、商店、开局物资和事件里给的遗物；谁拿到都能用' }),
  Object.freeze({ k: 'boss', name: '首领', note: '击败首领后的首领遗物：规则改写，通常带代价' }),
  Object.freeze({ k: 'once', name: '一次性', note: '拿到时立刻结算（回血、加生命上限、升级牌…），然后碎裂' }),
  Object.freeze({ k: 'cst', name: '星座加护', note: '流派星座成型 / 圆满时自动生效，不进遗物栏' }),
  Object.freeze({ k: 'temp', name: '临时增益', note: '事件借给的增益：只在接下来几场战斗里有效，不进任何池' }),
]);
export const groupOfRelic = (id) => {
  const r = core.RELICS[id];
  if (!r) return null;
  if (r.source === 'cst') return 'cst';
  if (r.source === 'temp') return 'temp';
  if (r.source === 'boss') return 'boss';
  if (r.once) return 'once';
  if (r.char) return 'flow';
  return 'common';
};
const RORD = core.RARITY_ORDER;
const CH_ORD = ['lutia', 'gunner', 'rin', 'nova'];
/** 某一组的遗物（顺序：起始遗物在前 → 角色 → 品级 → 表顺序）。 */
export function groupRelics(k) {
  const ids = Object.keys(core.RELICS), idx = new Map(ids.map((id, i) => [id, i]));
  const chi = (id) => { const c = core.RELICS[id].char; const i = CH_ORD.indexOf(c); return c ? (i < 0 ? 9 : i) : -1; };
  return ids.filter((id) => groupOfRelic(id) === k)
    .sort((a, b) => (core.RELICS[b].starter ? 1 : 0) - (core.RELICS[a].starter ? 1 : 0) || chi(a) - chi(b) || RORD.indexOf(core.RELICS[a].rarity) - RORD.indexOf(core.RELICS[b].rarity) || idx.get(a) - idx.get(b));
}
const charName = (k) => (k && core.CHARACTERS[k] ? core.CHARACTERS[k].name : '');
const actWord = (n) => (n > 1 ? `第 ${n} 幕起` : '第一幕起');
/** 来源一句话（从 source / fromAct / char / onlyWith 现算）。 */
export function relicSource(id) {
  const r = core.RELICS[id];
  if (!r) return '';
  const who = r.char && !r.shared ? ` · 需${charName(r.char)}在队` : r.onlyWith ? ` · 需${charName(r.onlyWith)}在队` : '';   // 短写：星录卡格一行 ≤ 21 字
  switch (r.source) {
    case 'start': return `${charName(r.char)}的起始遗物`;
    case 'pool': return `星匣 / 商店 / 事件 · ${actWord(r.fromAct || 1)}${who}`;
    case 'shop': return `商店专属 · ${actWord(r.fromAct || 1)}${who}`;
    case 'boss': return `首领遗物 · ${actWord(r.fromAct || 1)}`;
    case 'supply': return '开局物资（每局开始时挑）';
    case 'event': return '事件给的遗物';
    case 'temp': return '事件借给的临时增益';
    case 'cst': {
      const code = Object.keys(core.CST_BONUS || {}).find((c) => core.CST_BONUS[c].includes(id));
      const full = code && core.CST_BONUS[code][1] === id;
      return `${charName(r.char)}的流派星座${full ? `圆满（${core.REWARD.fullAt} 颗）` : `成型（${core.REWARD.formedAt} 颗）`}时生效`;
    }
    default: return '';
  }
}
/** 进度：{ got, total, by: {品级: {got, total}} }（seen = 获得过的 id Set）。k 缺省 = 全部遗物。 */
export function relicProgress(seen, k) {
  const ids = k ? groupRelics(k) : Object.keys(core.RELICS);
  const by = {};
  for (const r of RORD) by[r] = { got: 0, total: 0 };
  let got = 0;
  for (const id of ids) { const b = by[core.RELICS[id].rarity] || (by[core.RELICS[id].rarity] = { got: 0, total: 0 }); b.total++; if (seen.has(id)) { b.got++; got++; } }
  return { got, total: ids.length, by };
}
