/* 局内数据：选角页文案、开局物资、遭遇池、经济、节点说明（第一幕闭环 · 2026-11-20）。
 * 角色"能不能选"由数据决定：core 的 CHARACTERS[k].poolReady（奖励池已实现）且本表登记了（core_adapter.charOpen）。
 *   制作人：第一幕可选露缇亚与火枪少女，诺瓦显示但锁定（core 里 nova.poolReady = false）。
 * 角色名、起始牌组、起始遗物的唯一来源是 core（CHARACTERS / starterConfig）；本表只放选角页的介绍文案（tag / tend / flows）与锁定说明。
 * actor = assets/actors 的演员 id。 */

import { RELICS, selectors, STRONG } from '../../core/index.js';   // 星蚀强化亚种的生命倍率（节点说明现算）

export const CHARS = Object.freeze({
  lutia: Object.freeze({
    key: 'lutia', name: '露缇亚', actor: 'lutia',
    tag: '见习星行者 · 星辉剑（旧版）', tend: '刻印多、引爆少而重；会挺身护住搭档',
    flows: ['流星连斩 · 多段刻印', '星盾守誓 · 挺身与反击', '破晓终结 · 重引爆'],
  }),
  gunner: Object.freeze({
    key: 'gunner', name: '菲尔', actor: 'gunner',
    tag: '双枪手 · 曳光转轮', tend: '装填、射出与持续灼烧',
    flows: ['持续灼烧', '转轮爆发', '引爆与支援'],
  }),
  rin: Object.freeze({
    key: 'rin', name: '凛', actor: 'rin', tag: '星行者 · 冰晶巨剑',
    tend: '封住敌人的攻击，在霜铠掩护下蓄力重斩', flows: ['霜蚀 · 冻结与碎冰', '凝锋 · 蓄力重斩', '霜铠 · 防守反击'],
  }),
  nova: Object.freeze({
    key: 'nova', name: '诺瓦', actor: null,
    tag: '观星庭星图师 · 悬浮星盘', tend: '引爆多而轻、刻印走群体；伏星；资源调度',
    flows: ['星轨精算 · 高频引爆', '星图布阵 · 伏星阵', '星图推演 · 群体标定'],
    lockWhy: '最终解锁：首次走完四幕（点亮归途星图第 4 段）后开放；诺瓦的卡池还在开发中',   // 条件唯一来源 src/run/meta.js NOVA_RULE
  }),
  wind: Object.freeze({
    key: 'wind', name: '牧风人同伴', actor: null,
    tag: '第一幕本地同伴', tend: '', flows: [],
    lockWhy: '本地同伴：首次打倒翠澜星的守门者后结识，之后坠毁的星舟多翻出一件物资；可玩版本开发中',   // src/run/meta.js SEGMENTS / LANDING_WITH_COMPANION
  }),
});
export const CHAR_ORDER = Object.freeze(['lutia', 'gunner', 'rin', 'nova', 'wind']);

/** 开局物资（第 0 层「坠毁的星舟」随机抽 4/5 件；共 8 件：6 件个人 + 2 件共鸣）。 */
const supRelic = (key) => {
  const r = RELICS[key], v = selectors.relicView(key);
  return Object.freeze({ key, name: v ? v.name : key, kind: 'relic', rarity: (r && r.rarity) || 'common', res: !!(r && r.shared), text: v ? v.text : '' });
};
export const SUPPLIES = Object.freeze([
  supRelic('energyJar'),
  supRelic('prismLens'),
  supRelic('anchorClip'),
  supRelic('tideWatch'),
  supRelic('voidCloak'),
  { key: 'log', name: '星舟日志', kind: 'strike', rarity: 'common', text: '从牌组删除 1 张打击' },
  supRelic('beacon'),
  supRelic('twinPulse'),
]);
/** 兼容旧档、守夜临时遗物与历史单测用（不放进第一幕随机抽取池）。 */
export const LEGACY_SUPPLIES = Object.freeze([
  { key: 'shieldCore', name: '应急护盾核', kind: 'relic', rarity: 'common', text: '每场战斗第一回合获得 8 格挡' },
  { key: 'crate', name: '补给箱', kind: 'gold', n: 60, rarity: 'common', text: '立即获得 60 金币' },
  { key: 'armor', name: '备用护甲', kind: 'maxhp', n: 8, rarity: 'common', text: '最大生命 +8' },
]);

/** 遭遇池（数值框架 §4；id 对应 core 的 ENCOUNTERS）。第 1 场固定 E1；第 1–3 场简单池，第 4 场起困难池。 */
export const ENC_POOLS = Object.freeze({
  easy: ['E1', 'E2', 'E3'],
  hard: ['H1', 'H2', 'H3', 'H4'],
  elite: ['L1', 'L2', 'L3'],
  boss: ['B1'],
  /** 本幕第一个精英不抽最硬的组合。 */
  firstEliteBan: 'L1',
});

/** 经济（局内流程 §1.1 / §5，v1.2）。 */
export const ECON = Object.freeze({
  startGold: 75, startHp: 75,
  gold: { fight: [14, 18], elite: [30, 38], chest: [24, 32], boss: [75, 85] },
  reviveHpPct: 0.2,          // 战后复活回 20% 最大生命（局内流程 v1.1，与唤醒同一个数）
  restPct: 0.3, cotrainPct: 0.1,
  skipUp: Object.freeze({ elite: true, boss: true, guard: true, fight: false }),   // v1.9 / 11.27 #3：精英、首领与守关首领的选牌跳过 = 改为升级一张已有的牌（与刷新单张互斥）
  removeBase: 70, removeStep: 25,
  cardPrice: { common: 50, uncommon: 75, rare: 150 },
  relicPrice: { common: 150, uncommon: 225, rare: 285 },
  // —— 商店（商店与经济_v1，玩法系统 2026-11-21）——
  shelfRarity: [54, 37, 9],  // 个人货架品级权重（未开 T2 时稀有改罕见）
  counterCardMult: 1.1,      // 共享柜台的通用 / 双人卡
  sharedMult: 1.6,           // 共鸣遗物 = 同品级个人遗物 ×1.6，两人合购各付一半
  shopRelicW: [55, 35, 10],  // 柜台遗物品级权重
  buyForPerShop: 1,          // 买给搭档 / 替搭档付删卡：每店每人 1 件
  refreshCost: 25,           // 刷新自己的个人货架：每店 1 次（暂定·待制作人确认）
  trustMult: 0.8,            // 事件「迷路的牧风人孩子」→ 牧风人的信任：本幕商店 ×0.8
});

/** 节点：类型键 → [名称, 说明]。S0 坠落点、S 商店、D 分头行动（店∥营）。 */
export const NODE_INFO = Object.freeze({
  S0: ['坠落点', '开局：坠毁的星舟'],
  F: ['普通战斗', '金币 14–18（两人同额）+ 各自卡牌三选一（可赠 1）'],
  Q: ['事件', '进入时揭晓：事件 80% / 伏击战 20%（上一个事件是战斗时这次必为事件）'],
  E: ['精英', '进入时才揭晓是哪一只；金币 30–38 + 星匣 + 卡牌（品级更好）'],
  S: ['星际行商', '星际行商：个人货架 + 共享柜台；可以替搭档付钱'],
  C: ['空间补给站', '休憩 30% / 锻星 / 守夜 / 共修'],
  T: ['宝箱', '艾瑟拉星舟残骸：两把锁各开一把；星匣 + 每人 24–32 金币'],
  D: ['分头行动', '一人逛星际行商、一人去空间补给站，下一层汇合'],
  B: ['首领', '守门者·伊瑟：打开虫洞门'],
  X: ['暗域', '前方太暗，看不清是什么：走到 4 层以内才看得见（第三幕暗域）'],
  G: ['守关首领', '织机的看守（终幕第 3 层，进终幕时就定好是哪一位）：金币 30–38 + 星匣 + 卡牌三选一（罕见 / 稀有各半）'],   // 终幕（src/run/finale.js）
  // 异变节点（亚种分布岗 2026-11-21，src/run/anomaly.js）：数字从 core STRONG 与 ECON 现算
  V: ['星蚀之夜', `异变战：三只星蚀强化亚种（生命 +${Math.round((STRONG.hp - 1) * 100)}%，头顶星蚀环）；胜利：金币 ${ECON.gold.elite[0]}–${ECON.gold.elite[1]} + 星匣 + 两人各一次稀有卡三选一。不想打可以绕路`],
});
