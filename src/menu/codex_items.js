/* 星录 ·「星露」页签（v1.8 一次性道具；UI 设计 + 前端 2026-11-22，【暂定·待制作人确认】）。
 * 11 种星露一页放下（4 × 3 格），不翻页、不滚动：
 *   说明条 40, 100, 1520×124（瓷面板，三栏：用法 / 投给搭档 / 从哪里来；数字全部从 core 的 ITEM_SLOTS / ITEM_ALLY_MUL / ITEM_DROP 现算）；
 *   卡格 40, 240：每格 368×166（瓷面板）= 瓶子图标（局内 UI 岗 src/ui/items.js 的 itemIcon，品级走靛釉圆的外圈）+ 名字 + 品级 · 目标 +
 *   效果全文（core.selectors.itemView）+ 投给搭档 +50% 后的数值 + 获得次数 / "战斗外也能喝"。
 * 未获得 = 同一个瓶子图标的静态剪影 + "？？？"，只露品级（和卡牌页只露品级卡框同一口径）。获得记录：src/run/codex.js seeItems（真正放进瓶位才算）。
 * 右上合计换成"星露已获得"。性能：只在操作后整屏重写，没有动画、rAF、计时器。 */
import * as core from '../core/index.js';
import { esc } from '../run/ui/widgets.js';
import { itemView, itemIcon } from '../ui/items.js';
import { seenItems, itemCounts } from '../run/codex.js';

export const IT_LOCK = '在旅途中获得后录入（战斗胜利、商店、事件）';
const RORD = core.RARITY_ORDER;
const pct = (x) => Math.round(x * 100);
/** 显示顺序：品级（普通 → 罕见 → 稀有）→ 目标（自己或搭档 → 敌人 → 两人 → 星位盘）→ 表顺序。 */
const TORD = ['ally', 'enemy', 'both', 'board'];
export function itemOrder() {
  const ids = (core.ITEM_IDS || []).slice(), idx = new Map(ids.map((id, i) => [id, i]));
  return ids.sort((a, b) => RORD.indexOf(core.ITEMS[a].rarity) - RORD.indexOf(core.ITEMS[b].rarity) || TORD.indexOf(core.ITEMS[a].target) - TORD.indexOf(core.ITEMS[b].target) || idx.get(a) - idx.get(b));
}
export function itemProgress(seen) {
  const ids = core.ITEM_IDS || [];
  return { got: ids.filter((id) => seen.has(id)).length, total: ids.length };
}
/** 右上合计（星露页签换成"星露已获得"）。 */
export function itemsSumHTML() {
  const p = itemProgress(seenItems());
  return `<div class="cx-sum ui-on-scene" data-ts="codexSum" data-kind="items" data-got="${p.got}" data-total="${p.total}"><span>星露已获得</span><b class="ui-num">${p.got}<span class="of"> / ${p.total}</span></b></div>`;
}
/** 说明条三栏（规则数字全部现算）。 */
function infoHTML() {
  const D = core.ITEM_DROP, mul = core.ITEM_ALLY_MUL, P = D.price;
  const use = `每人 ${core.ITEM_SLOTS} 个瓶位。己方回合点瓶位、选目标就用掉，不耗能量、不算出牌；瓶位满了再拿到，要换掉一瓶或放弃。`;
  const ally = `"自己或搭档"类的星露投给搭档时效果 ×${mul}（+${pct(mul - 1)}%，向下取整）；打敌人、星位盘、两人同享的不加成。`;
  const src = `普通战胜利约 ${pct(D.base)}% 掉一瓶（没掉下一场 +${pct(D.step)}%）；精英战、星蚀之夜必掉；商店每人货架 ${D.shelf} 瓶（约 ${P.common} / ${P.uncommon} / ${P.rare} 金币）；部分事件也给。`;
  return `<div class="cx-iinfo ui-p1" data-ts="codexItemInfo">
<div class="cx-isec"><span class="cx-k">用法</span><p class="cx-etx">${esc(use)}</p></div>
<div class="cx-isec"><span class="cx-k">投给搭档</span><p class="cx-etx">${esc(ally)}</p></div>
<div class="cx-isec"><span class="cx-k">从哪里来</span><p class="cx-etx">${esc(src)}</p></div></div>`;
}
function cardHTMLOf(id, on, n) {
  const v = itemView(id), rar = core.RARITY[v.rarity];
  const ic = `<span class="cx-iic ts-r-${v.rarity}${on ? '' : ' is-sil'}">${itemIcon(id, { size: 40 })}${on ? '' : '<i class="cx-eq" aria-hidden="true">？</i>'}</span>`;
  if (!on) {
    return `<div class="cx-icard ui-p1 is-lock" data-ts="codexItem" data-id="${esc(id)}" data-on="0">${ic}<div class="cx-ib"><b class="cx-enm-s">？？？</b><span class="cx-etx is-dim">${esc(rar ? rar.name : '')} · 星露</span><p class="cx-etx is-dim">${esc(IT_LOCK)}</p></div></div>`;
  }
  const ally = v.canAlly && v.allyText ? `<p class="cx-etx cx-ially"><i>投给搭档 +${pct(core.ITEM_ALLY_MUL - 1)}%</i>${esc(String(v.allyText).replace(/^投给搭档：/, ''))}</p>` : '';
  const foot = [n > 0 ? `获得 ${n} 次` : '', v.outOfBattle ? '战斗外也能喝' : ''].filter(Boolean).join(' · ');
  return `<div class="cx-icard ui-p1" data-ts="codexItem" data-id="${esc(id)}" data-on="1" data-tipi="${esc(id)}">${ic}<div class="cx-ib"><b class="cx-enm-s">${esc(v.name)}</b><span class="cx-etx is-dim">${esc(rar ? rar.name : '')} · 目标：${esc(v.targetName)}</span>
<p class="cx-etx">${esc(v.text)}</p>${ally}${foot ? `<span class="cx-etx is-dim" data-ts="codexItemN" data-n="${n}">${esc(foot)}</span>` : ''}</div></div>`;
}
/** 整页（外壳 / 页签 / 返回由 menu/codex.js 的 codexHTML 给）。 */
export function itemsPageHTML() {
  const seen = seenItems(), cnt = itemCounts();
  const cells = itemOrder().map((id) => cardHTMLOf(id, seen.has(id), cnt[id] | 0)).join('');
  return `${infoHTML()}<div class="cx-igrid" data-ts="codexItemGrid" data-n="${(core.ITEM_IDS || []).length}">${cells}</div>`;
}
