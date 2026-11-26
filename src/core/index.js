/* 规则核心对外接口（契约 contracts.js §5 CoreAPI；契约文档 dev/战斗原型契约_v1.md §5）。
 * 视图只许用 selectors 与只读数据；apply 只有控制器调用（热座 LocalChannel 直接调，局域网主机 / 各端同序调）。
 * 【仅模拟】的接口在 ./simapi.js，视图不得 import。 */
import { RULES, hpCoefOf } from './rules.js';
import { CARDS, CARDS_UP, CARD_TYPES, STARTER_DECK, PLAYER_NAMES } from './data/cards.js';
import { RELICS, RELIC_ICONS } from './data/relics.js';
import { CHARACTERS, CHARACTER_KEYS } from './data/characters.js';
import { ENEMIES, ENCOUNTERS, PROTO_ENCOUNTERS } from './data/enemies.js';
import { KEYWORDS } from './data/keywords.js';
import { RARITY, RARITY_ORDER } from './rarity.js';
import { fnv1a } from './serial.js';
import { ITEMS } from './data/items.js';

export { createBattle, apply, EV_EXTRA, cardFx } from './engine.js';
export { applyEvent } from './events.js';
export { ITEMS, ITEM_IDS, ITEM_SLOTS, ITEM_ALLY_MUL, ITEM_DROP, itemFx } from './data/items.js';   // v1.8 星露（一次性主动道具）
export { clone, serialize, load, checksum } from './serial.js';
export { selectors } from './selectors.js';
export { RULES, hpCoefOf, CARDS, CARDS_UP, CARD_TYPES, STARTER_DECK, PLAYER_NAMES, ENEMIES, ENCOUNTERS, PROTO_ENCOUNTERS, KEYWORDS, RARITY, RARITY_ORDER,
  RELICS, RELIC_ICONS, CHARACTERS, CHARACTER_KEYS };
export { SUBSPECIES, SUB_BY_BASE, SUB_BY_KEY, SUB_RULES, familyOf } from './data/subspecies.js';   // 敌人亚种（敌人变体 v1，2026-11-21）
export { rollSubs, SUB_PLAN, STRONG, strongKeyOf, subKeyOf, mixSlots, looksOf } from './data/sub_dist.js';   // 亚种分布 / 星蚀强化 / 编排（亚种分布岗 2026-11-21）：rollSubs 第一幕走编排表，第二三幕回落 SUB_RULES
export { starterConfig, battleConfig, rollCardReward, missingCore, blockedOffers, canTransfer, notForWhy, cardPool, isNewWordCard, openTiers, relicAllowed, relicPoolIds, CORE_PIECES, REWARD, BASE_WORDS, CST_BONUS, KEYSTONES, cstBonusOf, CAP_PIECES, buildTierOf } from './run_api.js';

/** 规则核心修订号：改了结算口径就 +1（局域网 hello.ver 不一致时拒绝开局）。
 *  2（2026-11-20 修复第 1 轮）：星痕衰减挪到敌人出手前（卡池 P1）；倒下清能量；死亡清星痕；引爆致死的回响带 lethal。 */
export { CHECKS } from './data/checks.js';   // v1.9 压力检定
export const CORE_REV = 30; // 凛专属「霜剑鞘（单槽霜鞘）」：CMD.SHEATH / CMD.UNSHEATH、敛息护铠 + 三渠道充能（跨回合 / 霜铠受击 / 搭档引爆）、拔鞘减费并附加冻伤；非凛战斗逐位不变。
// 29 // 霜铠不减敌人攻击，和格挡一起从这一轮将受里扣一次（不按段重复，incomingRule 不扣霜铠守住公平点名）；霜护同袍+ 不再超搭档 3 层上限；劈山改为起始重斩每层 +2 并带凝锋词条；actTierHp / enemyHpCoef 复标对准 70/60/55/80；修第二幕 2 亚种红线 2。
// 28 // 分档血量、第二幕上限收回、按幕封顶与上限层、余寒和各流派中成/大成补强、冻伤现场说明。未和解时灼烧和冻伤不再相消，冷热冲击取消；和解后的共享层数只来自稀有遗物「同心炉霜」或和解信物。
// 27 // 迎击不再在敌方回合结束时清零（制作人 2026-11-24：回合末清零会把刚获得的层数抹掉，迎击接不到下一次出手）。对冲仍每次扣 1 层迎击和 1 发焰弹；枪林仍在敌方回合开始按焰弹把迎击补到上限。关键词去掉「回合末清零」。
// 26 // 审核 1123「制作人保留的三项」（卡牌与数值岗 2026-11-23，制作人确认是 bug）：① 一环解封加消耗（0 费 + 抽 1 + 不消耗，两张互抽在 1 生命、0 能量下同回合打 100 次、三项上限 +100；现每张每场生效一次）；凝冰锁+ 减到 0 费后不再抽牌（同一类循环，配凛冬将至满溢 0 能量打穿首领）。② 冷热冲击照常吃星障但每次至少 1（原来 1 × 70% 取整 = 0），伤害事件 src = 施加的一方并计入 stats.dmgBy（engine.hurtEnemy 第 6 参）。③ 合体技「霜封」的"冻伤达到上限"改走 cancelIceFire（误会 1:1 / 解冻 2:1 相消 + 冷热冲击；和解后事件流不变）。
// 25 // 审核 1123 规则修复（卡牌与数值岗 2026-11-23）：锻星分项按这次实际扣掉的搭档星痕算（engine.partnerDetLeft 与 detonate 共用：极光贯星留半、星河不息留层、半月棱镜）；连锁引爆的副目标单独算锻星分项与检定窗口；引爆的机制加成 onDet 收集整张牌的实际引爆后统一结算一次（含连锁 / 坠星剑穗）；两席先结算开局兑现再分别起手抽牌（双星结界两种座次对称）；星刻之刃 / 标定弹膛要这个目标至少吃到一段本体攻击（0 能量 X 费不刻）；trapFlip 带 fired、applyEvent 同步兼得已触发；凛 12 张牌改数值 / 锻星质变、雪国无声改为冻结线 −2（powerSum freezeLine）。
// 24 // 中后幕敌人的检定招强化锻星引爆搭档星痕。
// 22 // 凛的冰系资源、冻结与冰火联动。   // 21（v1.9 构筑改版，卡牌与数值岗 2026-11-22，design/构筑改版_v1.9.html）：压力检定（data/checks.js：检定招打断 / 失败后果狂暴·护盾·回血，事件 checkFail；清场检定 adds；打断值按乘本幕倍率前的生命）、守势破限（keepBlockPct / keepThornsPct、荆棘王冠、事件 thornsHit、盾爆 / 以牙还牙 / 磐石之心）、伏星下回合开局兑现（trap.dawn、兼得 both、每人每回合伏星能量至多 1）、星刻之刃 / 标定弹膛（atkMark）、引爆机制加成 onDet、锻星质变（133 张升级版）、留存 keepHalf、selectors comboRecipes / upgradeDiff / keepInfo、actHp / chargeBreak 复标。   // 20（玩法系统 2026-11-22，制作人试玩反馈）：能力牌打出、生效后进消耗堆（p.powers 照旧登记生效，另一份副本进 p.exhaust，牌堆查看里看得到；事件 cardMove{to: 'exhaust', power: true}，不再发 to: 'power'）；不算"消耗"，不触发任何消耗时效果。   // 19（v1.8 打断口径统一，卡牌与数值岗 2026-11-22）：所有 ✦ 蓄力招都能被"本玩家回合伤害阈值"打断（没写 breakAt 的按 RULES.chargeBreak × 当前阶段最大生命），结果统一 = 失衡（这一招作废、不出手），intentBroken {to: 'daze', by}，灼烧结算不再计入；actHp 各幕生命倍率。   // 18（v1.8 星露，卡牌与数值岗 2026-11-22）：战斗指令 useItem（星露瓶位 S.players[pid].items，配置 items 给了才写）、事件 itemUse、REJECT empty / badTarget；VERSION 哈希含 ITEMS。   // 17（v1.8 各玩各的 + 底层配合，卡牌与数值岗 2026-11-22）：独奏引爆（selfDet：没有搭档星痕时按自己的层数 × pct% 兑现、不消耗）、首领星障 / 连星削障 / 攒住合体技 / 三种合体技（星锁打断 · 焚星易伤 · 双星合击）、状态 ward / dazed、事件 ward / guardBreak / comboHold / dazed、模拟 rules.indie。   // 16：每人只启用主流派加护，已升级的质变件可进入首手。   // 15（测试岗 2026-11-22，规则 bug 岗报）：衡·影缚（target 'other'）的目标在定意图时锁定（engine lockOther，敌人字段 otherTo），日芒被援护 / 挺身改向后不再换人，意图显示 = 结算。   // 14（构筑成长 v1.7，卡牌与数值岗 2026-11-21）：破限（星痕 / 灼烧 / 转轮上限可提高：markCapOf / burnCapOf / ammoCapOf）、满溢（超出上限改为直接伤害 cause 'spill'）、转刻 / 连锁 / 大爆返还 / 回响 +N / 格挡翻倍 / 按伏星加格挡 / 伏星反击；6 件破限 / 满溢遗物、5 张新卡、10 张重复牌重做。   // 13（规则核心修 bug 岗 2026-11-21）：每人最大生命 config.maxHp（局内 +8 上限进战斗）；敌人攻击每段至少 1（虚弱 / 倒地 / 减半不再把 1 点的招打成 0，荧鳞鱼群·回旋）。   // 12（菲尔伏星 v2，卡牌与数值岗 2026-11-21）：伏星新触发 enemyTurn（敌方回合开始时）、效果 shot / shotBurn / snipe，出手后类 TRAP_FLIP.src = 那张牌的目标。   // 11（终幕首领，终幕首领规则程序岗 2026-11-21）：守关三选一（织机守卫·回响 / 星潮·无昼 / 梭长·考线者）+ 经纬三段；config.echo、通用钩子 onTurnStart / afterCmd / onMark / decayHold / detPct、搭档帮助记录（trackHelp）、lonerPlus / halveIfAtLeast、星位盘 gate / cycle / permanent / pctFull、事件 constGate、5 件终幕遗物 + 2 件临时增益。   // 10（进阶，局外成长岗 2026-11-21）：rules.asc 时普通 / 精英战每回合的横扫 / 凝视改写（敌人字段 ovr，只在有 asc 时占位）。   // 9（敌人亚种，2026-11-21）：config.subs 换入同族亚种、slot 按族分配（亚种与基础种互认同伴）。    // 8（第二幕首领轮换，2026-11-21）：环暮（昼夜两面 / 昼鳞 / 日落之咬 / 晨昏环轮转）、千灯（灯数 / 熄灯 / 灯阵盘）、星位盘 rotate、onDet 钩子、halveIfFlag。   // 7（星位盘 / 合体技，2026-11-21）：首领星位盘 + 合体技指令 combo、伊瑟双月盘、第二幕衡、第一幕苍翼 / 孢冠、按幕上限 actCaps。   // 6（v1.4）：8 件新遗物（破晓剑镡、满膛誓约、双星和弦、双子星轨、牧风人的信笛、潮汐月石、星图拓本、织星者会员证）、商店专属池、通用 / 双人小池子不回落。5（v1.3）：选弃牌指令、重放、全部第一幕遗物进战斗、星芒追刺 / 标定弹、伊瑟重标。4（闭环 v1.2）：灼烧、装填 / 射出、输送上限、挺身新口径与改向、直取、反击、三人起始配置。3：星魂的延迟状态。

/** 局域网 hello 用的版本串：修订号 + 规则 / 卡表 / 敌人表的数据哈希（函数不参与，改钩子代码时记得 +CORE_REV）。 */
export const VERSION = `core${CORE_REV}-${fnv1a(JSON.stringify({ RULES, CARDS, ENEMIES, ENCOUNTERS, RELICS, CHARACTERS, ITEMS }))}`;
