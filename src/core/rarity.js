/* 品级的唯一定义（全局约定第 1 条：品级只有一套）。
 * 卡牌、遗物、奖励等任何需要品级的系统都复用这里的键名，不另起档位名（"起始"不是品级：起始牌 = common + starter: true）。
 * 颜色只在 src/ui/tokens.css 的 --r-<键>-1..4 / --r-<键>-line，这里不放任何色值。 */

export const RARITY = Object.freeze({
  common:   Object.freeze({ key: 'common',   name: '普通', order: 0 }),
  uncommon: Object.freeze({ key: 'uncommon', name: '罕见', order: 1 }),
  rare:     Object.freeze({ key: 'rare',     name: '稀有', order: 2 }),
});

/** 从低到高的顺序（排序、遍历用）。 */
export const RARITY_ORDER = Object.freeze(['common', 'uncommon', 'rare']);
