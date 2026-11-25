/* cards 模块 · 卡图图层的键（卡面 DOM 的 data-k 与 bake.js 插入的样式规则共用；纯函数）。tier = RARITY 的 order。 */
export const bgKey = (type, tier) => type + '.' + tier;
export const glyphKey = (g, type, tier) => g + ':' + type + '.' + tier;
/** C v3 运行时烘焙键。as = 三人共有牌的出牌人；其余为空。up = 升级层。 */
export const c3Key = (id, as, up) => 'c3:' + id + '@' + (as || '') + ':' + (up ? '1' : '0');
