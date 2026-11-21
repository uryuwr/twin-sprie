/* cards 模块 · 卡图图层的键（卡面 DOM 的 data-k 与 bake.js 插入的样式规则共用；纯函数）。tier = RARITY 的 order。 */
export const bgKey = (type, tier) => type + '.' + tier;
export const glyphKey = (g, type, tier) => g + ':' + type + '.' + tier;
