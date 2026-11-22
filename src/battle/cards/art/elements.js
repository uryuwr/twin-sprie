/* cards 模块 · 程序卡面的「角色元素」描述（技术美术 2026-11-22；管线说明 doc/twin-spire/dev/程序卡图_角色元素管线_v1.md）。
 * 每个角色一份纯数据：色板（渐变条行名）+ 武器 / 标志物 / 身上元素 / 特效母题 / 粒子 / 边角装饰，都从 gen_parts.js 的部件词表里选。
 * 新角色接入只要在这里加一项（必要时在 tokens.css § cards 加 --ch-<角色>-hair-1..3 / -cloth-1..3 三档色），生成器就能出整套程序卡面；
 * 部件词表不够用时，在 gen_parts.js 加一个部件（同样用 A 风格 cel、只用渐变条取色），不改生成器。
 * 硬规则：不画人脸 / 人物。身上元素只画剪影、局部特写、道具、符号（发束、发饰、裙摆、外套下摆、徽记）。 */

/** 角色元素色板：tokens.css 里的三档色（亮 / 中 / 暗）→ bake.js 现算成扩展渐变条，行名 = 键名。 */
export const ELEMENT_TOKENS = Object.freeze({
  lutiaHair: ['--ch-lutia-hair-1', '--ch-lutia-hair-2', '--ch-lutia-hair-3'],
  lutiaCloth: ['--ch-lutia-cloth-1', '--ch-lutia-cloth-2', '--ch-lutia-cloth-3'],
  gunnerHair: ['--ch-gunner-hair-1', '--ch-gunner-hair-2', '--ch-gunner-hair-3'],
  gunnerCloth: ['--ch-gunner-cloth-1', '--ch-gunner-cloth-2', '--ch-gunner-cloth-3'],
  novaHair: ['--ch-nova-hair-1', '--ch-nova-hair-2', '--ch-nova-hair-3'],
  novaCloth: ['--ch-nova-cloth-1', '--ch-nova-cloth-2', '--ch-nova-cloth-3'],
});

/**
 * 角色元素表。字段：
 *   rows     色板：main 主招式色 / glow 背景光 / metal 金属件 / hair 发色 / cloth 服装 / accent 点缀（行名：fx2 固定行或 ELEMENT_TOKENS 的扩展行）
 *   weapon   武器部件（sword 星光细剑 / revolver 魔导转轮手铳 / dial 黄铜星盘 / none）
 *   strikeFx 出手特效母题（slash 月牙剑光 / shot 枪口焰 + 弹道 / beam 星图光束 / burst 星爆）
 *   emblem   标志物（astrolabe 星盘光环盾 / cylinder 转轮弹巢 / brass 黄铜星盘 / star 四角星）
 *   hair     身上元素·发（long 长发束 + 星形发饰 / twin 双马尾 + 火焰发饰 / short 短发刘海 + 星形耳坠 / none）
 *   garment  身上元素·服装（skirt 蓝白裙摆 / coat 绯红外套下摆 + 徽记 / cape 半披风 + 银星刺绣 / none）
 *   mark     星痕 / 印记形（glint 星芒 / ember 余烬 / star 四角星）
 *   particle 前景粒子（glint 星屑 / ember 余烬 / brass 黄铜星尘 / dust 淡金星点）
 *   ornament 边角装饰（crescent 月牙 + 星 / gear 齿弧 + 火苗 / ticks 刻度弧 + 星 / thread 淡金点线）
 */
export const ELEMENTS = Object.freeze({
  lutia: Object.freeze({
    key: 'lutia', name: '露缇亚',
    rows: Object.freeze({ main: 'star', glow: 'moon', metal: 'gold', hair: 'lutiaHair', cloth: 'lutiaCloth', accent: 'thread' }),
    weapon: 'sword', strikeFx: 'slash', emblem: 'astrolabe', hair: 'long', garment: 'skirt', mark: 'glint', particle: 'glint', ornament: 'crescent',
  }),
  gunner: Object.freeze({
    key: 'gunner', name: '菲尔',
    rows: Object.freeze({ main: 'fire', glow: 'fire', metal: 'gold', hair: 'gunnerHair', cloth: 'gunnerCloth', accent: 'rose' }),
    weapon: 'revolver', strikeFx: 'shot', emblem: 'cylinder', hair: 'twin', garment: 'coat', mark: 'ember', particle: 'ember', ornament: 'gear',
  }),
  nova: Object.freeze({
    key: 'nova', name: '诺瓦',
    rows: Object.freeze({ main: 'gold', glow: 'thread', metal: 'gold', hair: 'novaHair', cloth: 'novaCloth', accent: 'thread' }),
    weapon: 'dial', strikeFx: 'beam', emblem: 'brass', hair: 'short', garment: 'cape', mark: 'star', particle: 'brass', ornament: 'ticks',
  }),
  /** 通用（无色）牌：不属于任何人，没有身上元素，只用淡金白与格挡蓝。 */
  colorless: Object.freeze({
    key: 'colorless', name: '通用',
    rows: Object.freeze({ main: 'thread', glow: 'thread', metal: 'gold', hair: 'thread', cloth: 'block', accent: 'gold' }),
    weapon: 'none', strikeFx: 'burst', emblem: 'star', hair: 'none', garment: 'none', mark: 'star', particle: 'dust', ornament: 'thread',
  }),
});

/** 卡表的归属 → 元素表的键（三人共有的起始牌按出牌人；双人卡不走这里，诅咒 / 状态 / 衍生按通用）。 */
export function elementKey(cardChar, owner) {
  if (cardChar === 'any') return ELEMENTS[owner] ? owner : 'lutia';
  return ELEMENTS[cardChar] ? cardChar : 'colorless';
}
