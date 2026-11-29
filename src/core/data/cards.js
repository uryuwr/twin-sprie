/* 卡牌数据（游戏卡表，规则单一来源）。卡面文案一律由 selectors.cardView 从这些字段生成，不手写（知识库 玩法系统/范例 #3 #4）。
 * 数据来源：design/卡池与构筑_v1.md §3.0（三人起始牌，v1.2）、§3.1（露缇亚 27）、§3.3–3.4（通用 / 双人）；design/卡池_火枪少女_v1.md §4（25 张）。
 * 诺瓦卡池不进本次闭环（制作人：先跑火枪少女 + 露缇亚），只收起始牌与三张输送牌（输送规则与超额替代效果要有实物）。
 *
 * 展示 / 归属字段：
 *   id name type rarity cost target art fx kw
 *   starter 起始牌（品级仍是 common，不另起档）  signature 标志牌（禁赠予 / 代买 / 交换，§v1.2 表）  duo 双人卡徽记（只给双人卡池，P6）
 *   char 归属：'any'（三人共有的起始牌）| 'lutia' | 'nova' | 'gunner' | 'colorless'（通用）| 'duo'（双人卡池）
 *   notFor 不进这些角色的牌组（角色键数组；奖励 / 事件 / 货架取池时滤掉，代买 / 赠予 / 交换给她也拒绝；援护 → ['gunner']）
 *   pool 奖励池分层：'T0' 第 1 场起 | 'T1a' 第 4 场起 | 'T1b' / 'T2' 打过第一个精英后（§6.2）；起始牌没有 pool（不进奖励 / 货架）
 *   linked 联动牌（审查 #28：由效果字段现算，不手写）
 *   up 升级后的完整覆盖字段（实例 {id, up: 1} 结算时合并；文案也从合并后的字段生成）
 * 效果字段（engine.resolveCard 一个解释器结算）：
 *   伤害：dmg 每段 / hits 段数（'X' = X 费按实付计段）/ aoe 全体 / xPlus X 费多几段 / xBigLast 实付 X ≥ 4 时末段 +N
 *         dmgPlusBlock 伤害 + 你和搭档中较高的格挡（光环盾击）/ plusHitIfMarked 目标身上有任何星痕时多打 N 段
 *   格挡：block 自己 / blockAny 任选一名角色 / blockAlly·blockAllyHi 搭档（被点名时用 Hi）/ blockBoth 你和搭档各得
 *   星痕：mark 刻印（每目标一次）/ markHit 每段刻印 / markAll 所有敌人各刻印（非攻击）/ multiply 你的星痕翻倍（上限 6）
 *   引爆：det 每层伤害 / detBurn 每层灼烧 / detAoe 每层对所有敌人伤害 / detAoeBurn 每层所有敌人灼烧 / detBlockAlly 每层搭档格挡
 *         detKeepHalf 引爆后搭档星痕只减半 / detBoth 双色引爆、不留回响 / detBoost 本回合你的下一次引爆每层 +N
 *   连携（搭档本回合已结算过攻击牌）：linkAtk 每段 +N / linkMark 再刻印 / linkLoad 装填 / linkHits 多打 N 段 / linkBlock 两人各再 +N
 *   灼烧：burn 每目标一次 / burnHit 每段 / burnAll 所有敌人 / burnMarked 所有身上有星痕的敌人 / consumeBurn 消耗目标灼烧每层 +N 伤害
 *         spreadBurn 其余敌人获得与目标相同层数的灼烧
 *   装填 / 射出：load 装填 / fire {dmg} 每发对目标再打一段 · {aoe, burn, full} 每发全体伤害并灼烧，满 6 发再全体 full
 *   跨人：drawAlly 搭档抽（输送）/ energyAlly 搭档能量（输送）/ energyOver 搭档本回合已收满能量时改给的替代效果 {block}
 *         spentBonus 搭档用了这次输送且本回合累计实付 ≥ N 能量时你得格挡 {spent, block} / nextAtkPlus 搭档本回合下一张攻击牌 +N
 *         nextEnergyBoth 下个己方回合开始时你和搭档各 +N 能量（搭档那份计入输送上限）/ partnerDetBonus 本回合搭档下一次引爆你时你 +能量 / 抽
 *   其它：taunt 挺身 / thorns 反击 / str 力量 / draw 抽牌 / energy 你获得能量 / vuln·weak 易伤·虚弱 / cleanse 清除减益（purify）
 *         pickDiscard 结算后从手牌选 N 张弃掉（选弃牌指令 discard，v1.3）/ replay {cost} 本回合你下一张 ≤ cost 费的攻击牌再结算一次（不引爆，P11）
 *         markIfOwn 目标身上已有你的星痕时再刻印 N（星芒追刺）/ markIfBurn 目标在灼烧时再刻印 N（标定弹）
 *   v1.5（T3）：purge 拂除——消耗你手牌中至多 N 张状态牌或诅咒，purgeDraw 每拂除一张抽 N / allyDetBoost 搭档本回合下一次引爆每层 +N
 *         echoAll 这次引爆的回响 = 被引爆的层数 / 能力：thornsMark 你的反击触发时再对攻击者刻印 N、markKeep 搭档引爆你的星痕后留 N 层（不足 N 层则不消耗）、
 *         refill 每回合你第一次射出后装填 N、burnNoDecay 灼烧结算后不再减半；taunt 可以 > 1（本回合接下来 N 次打向搭档的单体攻击改打你）
 *   token: true = 不是卡牌的伏星（虫洞罗盘的星辉护符）：翻开后消失，不进任何牌堆、不进奖励池
 *         retain 保留 / exhaust 消耗 / power 能力牌（整场生效，常驻参数见下）/ trapBonus 你身前每张搭档盖的伏星 +N 伤害
 *   能力常驻参数（引擎按 powers 里的实例求和）：onEcho {draw|load, cap} 呼应 / onBigDet {min, str, cap} / onRedirect {block, mark}
 *         turnThorns + tauntDouble / firstMarkPlus / oath {mark} 晨星誓约 / ember 余烬星火 / turnLoad 弹链 / hitBurnMarked 烈焰弹头
 *         shellBonus 星引焰弹 / bothDetDraw 比翼双星
 *   trap 伏星：{ when: 'attacked'|'attackedSingle'|'holderAttack'|'turnStart'|'enemyDeath'|'enemyTurn', block 持有者格挡, blockBoth 盖牌人与其搭档各得,
 *         dmg / mark / markBoth / burn 对攻击者, load 盖牌人装填, energy / draw 持有者, markTarget 对同一目标（出手后那张牌的目标）刻印, redirect 改为攻击盖牌人,
 *         shot / shotBurn 对同一目标造成伤害 / 灼烧（出手后：火力掩护）, snipe 对意图伤害最高的敌人造成伤害（敌方回合开始时：预判射击）,
 *         fallback: 数字 = 持有者格挡 | {block, blockBoth, markLowest, burnLowest, load} }。fallback 一律写明确数值（P2：格挡类主效果 × 35% 四舍五入）；必定触发的条件（回合开始时 / 敌方回合开始时）不写兜底。
 *   v2（卡牌与数值岗 2026-11-21，制作人："菲尔的伏星不该是替队友防御"）：菲尔的伏星一律不用"被攻击时"——盖给搭档 = 给搭档做火力掩护（搭档出手她跟射），
 *         盖给自己 = 预设火力点；露缇亚的伏星保持守护向（被攻击时 + 格挡），两人拉开。tools/test_core.mjs 守住"菲尔伏星没有被攻击类条件、没有格挡 / 改向"。 */

import { rinCards } from './rin_cards.js';

export const CARD_TYPES = Object.freeze({
  attack: Object.freeze({ key: 'attack', name: '攻击', order: 0 }),
  skill:  Object.freeze({ key: 'skill',  name: '技能', order: 1 }),
  power:  Object.freeze({ key: 'power',  name: '能力', order: 2 }),
  trap:   Object.freeze({ key: 'trap',   name: '伏星', order: 3 }),
  curse:  Object.freeze({ key: 'curse',  name: '诅咒', order: 4 }),   // v1.4：只来自事件（局内流程放进牌组），不进任何奖励池
  status: Object.freeze({ key: 'status', name: '状态', order: 5 }),   // 第三幕起：敌人在战斗中塞进弃牌堆（R5），只活一场，不进牌组 / 奖励 / 星录
});

/** 联动牌（卡池 §3 末统一定义）：刻印、引爆、伏星、给搭档或"一名角色"格挡、用到搭档格挡、连携、挺身、呼应、输送、双人卡。 */
export function isLinked(c) {
  return !!(c.duo || c.trap || c.mark || c.markHit || c.markAll || c.multiply || c.det || c.detBurn || c.detAoe || c.detAoeBurn
    || c.detBlockAlly || c.detBoth || c.blockAny || c.blockAlly || c.blockBoth || c.dmgPlusBlock || c.linkAtk || c.linkMark
    || c.linkLoad || c.linkHits || c.linkBlock || c.taunt || c.onEcho || c.drawAlly || c.energyAlly || c.nextEnergyBoth
    || c.nextAtkPlus || c.partnerDetBonus || c.oath || c.onRedirect || c.trapBonus || c.bothDetDraw
    // v1.3：读搭档星痕 / 刻印条件的牌也算联动（火枪少女稿 §4 标 [星痕] 的 12 张强联动、星爆）
    || c.markIfOwn || c.markIfBurn || c.plusIfPartnerMark || c.plusHitIfMarked || c.burnMarked || c.hitBurnMarked || c.shellBonus || c.ember
    // v1.5：给搭档的引爆加成、反击刻印、搭档引爆后留层
    || c.armorAlly || c.linkFrost || c.allyDetBoost || c.thornsMark || c.markKeep
    // v1.7：星痕上限 / 星痕满溢 / 连锁引爆
    || c.markCapUp || c.markCapPlus || c.markSpill || c.detEach || c.killCarry || c.fuse || c.allyDrawDet);
}
export const isDetCard = (c) => !!(c.det || c.detBurn || c.detAoe || c.detAoeBurn || c.detBlockAlly || c.detBoth);

/** 关键词（浮窗）现算：顺序固定，键都要在 KEYWORDS 里（tools/test_core.mjs 会查）。 */
function deriveKw(c) {
  const k = [];
  const add = (x) => { if (!k.includes(x)) k.push(x); };
  if (c.frost || c.frostAll || c.frostHit || c.detFrost || c.linkFrost || c.findFrost || c.frostLimit || c.spreadFrost || c.reflectFrost || c.frostIfArmor) add('frostWound');
  if (c.freezeEase || c.freezeLine || c.onFreeze || c.frozenShatter) add('frozen');
  if (c.shatter) add('shatterIce');
  if (c.edge || c.quietEdge || c.nextHeavyFree || c.trap?.edge || c.heavy || c.trap?.dawn?.heavy) add('edge');
  if (c.heavy || c.findHeavy || c.nextHeavyFree || c.trap?.dawn?.heavy) add('iceHeavy');
  if (c.armor || c.armorAlly || c.trap?.armor || c.reflectFrost || c.armorBurst || c.armorPlus || c.armorSpend || c.trap?.armorStep) add('armor');
  if (c.unseal || c.allLimits) add('iceUnseal');
  if (c.trap) add('trap');
  if (c.trap?.both) add('both');
  if (c.trap?.dawn) add('dawn');
  if (c.block || c.blockAny || c.blockAlly || c.blockBoth || c.dmgPlusBlock || (c.onRedirect && c.onRedirect.block) || (c.trap && (c.trap.block || c.trap.blockBoth || c.trap.dawn?.block || c.trap.dawn?.blockBoth))) add('block');
  if (c.mark || c.markHit || c.markAll || c.multiply || c.linkMark || c.markIfOwn || c.markIfBurn || c.firstMarkPlus || c.oath || c.onRedirect || c.ember || c.thornsMark || c.markKeep
    || c.plusIfPartnerMark || c.plusHitIfMarked || c.hitBurnMarked || (c.trap && (c.trap.mark || c.trap.markTarget || c.trap.markBoth))) add('mark');
  if (c.upgraded && isDetCard(c)) add('forgeDet');
  if (isDetCard(c)) { add('det'); if (!c.detBoth) add('echo'); }
  if (c.bothDetDraw || c.partnerDetBonus || c.allyDetBoost) add('det');
  if (c.trapBonus) add('trap');
  if (c.link || c.linkAtk || c.linkMark || c.linkLoad || c.linkHits || c.linkBlock) add('link');
  if (c.burn || c.burnHit || c.burnAll || c.burnMarked || c.consumeBurn || c.spreadBurn || c.detBurn || c.detAoeBurn || c.hitBurnMarked || c.markIfBurn || c.ember || c.burnNoDecay
    || (c.fire && c.fire.burn) || (c.trap && (c.trap.burn || c.trap.shotBurn))) add('burn');
  if (c.load || c.linkLoad || c.turnLoad || c.refill || (c.trap && c.trap.load) || (c.onEcho && c.onEcho.load)) add('load');
  if (c.fire || c.shellBonus || c.refill) add('fire');
  if (c.taunt || c.oath || c.onRedirect) add('taunt');
  if (c.thorns || c.turnThorns || c.thornsMark) add('thorns');
  if (c.onEcho || c.markKeep) add('echoCall');
  if (c.drawAlly || c.energyAlly || c.nextEnergyBoth || (c.trap && c.trap.energy)) add('transfer');
  if (c.vuln) add('vuln');
  if (c.weak) add('weak');
  if (c.str) add('str');
  if (c.retain) add('retain');
  if (c.exhaust) add('exhaust');
  if (c.hits === 'X') add('xcost');
  if (c.pickDiscard) add('pickDiscard');
  if (c.replay) add('replay');
  if (c.trap && c.trap.redirect) add('taunt');
  if (c.unplayable) add('unplayable');
  if (c.type === 'status') add('statusCard');
  if (c.purge) add('purge');
  // v1.7 构筑成长：破限（本场 / 常驻上限）与满溢
  if (c.markCapUp || c.markCapPlus || c.markSpill) add('mark');
  if (c.burnCapUp || c.burnCapPlus || c.burnSpill) add('burn');
  if (c.ammoCapUp || c.ammoCapPlus || c.loadSpill || (c.trap && c.trap.spill)) add('load');
  if (c.markCapUp || c.burnCapUp || c.ammoCapUp || c.markCapPlus || c.burnCapPlus || c.ammoCapPlus) add('capUp');
  if (c.spill || c.markSpill || c.burnSpill || c.loadSpill || (c.trap && c.trap.spill)) add('spill');
  if (c.trap && c.trap.thorns) add('thorns');
  if (c.killCarry) add('carry');
  if (c.fuse) add('fuse');
  if (c.drawMark || c.drawDet || c.allyDrawDet) add('seek');
  if (c.detEach) add('chainDet');
  if (c.detCapUp || c.keepBlock) add('capUp');   // v1.8：引爆次数上限 / 格挡保留上限也是破限
  if (c.intercept || c.interceptTurn || c.plusPerIntercept) add('intercept');
  if (c.grow) add('grow');
  if (c.atkMark) add('mark');
  if (c.onDet) add('det');
  if (c.thornsDouble || c.thornsIfThorns || c.thornsBlock) add('thorns');
  if (c.blockBurst || c.drawIfBlock || c.tauntIfBlock) add('block');
  if (c.tauntDouble || c.burnNoDecay) add('noStack');   // CORE_REV 20：能力里的开关项（翻倍 / 不减半）同名再打不会更强
  return k;
}

const BASE = { starter: false, signature: false, duo: false, char: 'any', pool: null };
const FREEZE_DEEP = (o) => { for (const k in o) if (o[k] && typeof o[k] === 'object' && !Object.isFrozen(o[k])) FREEZE_DEEP(o[k]); return Object.freeze(o); };
function def(o) {
  const c = { ...BASE, ...o };
  if (!c.kw) c.kw = deriveKw(c);
  c.linked = isLinked(c);
  return FREEZE_DEEP(c);
}

/* ======================================================================
 * 起始牌（§3.0：13 种；品级 = 普通 + starter；不进奖励池与货架，也不能在信物交换里交出）
 * ====================================================================== */
const STARTERS = {
  strike:    def({ id: 'strike',    name: '打击',     type: 'attack', rarity: 'common', starter: true, cost: 1, target: 'enemy', art: 'strike', fx: 'slash', kw: [], dmg: 6, up: { dmg: 9 } }),
  defend:    def({ id: 'defend',    name: '防御',     type: 'skill',  rarity: 'common', starter: true, cost: 1, target: 'self', art: 'defend', fx: 'cast', kw: ['block'], block: 6, up: { block: 9 } }),
  // 伏星：盖在自己或搭档身前，被攻击时 8 格挡；未触发兜底 3（P2）。不挂双人徽记（P6）。
  guardStar: def({ id: 'guardStar', name: '护星',     type: 'trap',   rarity: 'common', starter: true, cost: 1, target: 'player', art: 'guardStar', fx: 'cast', kw: ['trap', 'block'],
    trap: { when: 'attacked', block: 8, dawn: { draw: 1, block: 4 } }, up: { cost: 0 } }),   // v1.9 护星：被打 8 格挡；没被打 → 下回合开局抽 1、格挡 4   // v1.9 锻星：费用−1
  // —— 露缇亚 ——
  starMark:  def({ id: 'starMark',  name: '星落斩',   type: 'attack', rarity: 'common', starter: true, char: 'lutia', cost: 1, target: 'enemy', art: 'starMark', fx: 'slash', kw: ['mark'], dmg: 5, mark: 2, up: { dmg: 4, hits: 2, markHit: 1, mark: 1 } }),   // v1.9 锻星：多段
  breakStar: def({ id: 'breakStar', name: '破星斩',   type: 'attack', rarity: 'common', starter: true, char: 'lutia', cost: 1, target: 'enemy', art: 'riftPierce', fx: 'slash', dmg: 5, det: 4, up: { dmg: 8, fuse: true } }),   // v1.7 升级 = 引信（对轴：锻星第一张就能修"有引爆没球"）
  astroGuard: def({ id: 'astroGuard', name: '星盘守护', type: 'skill', rarity: 'common', starter: true, signature: true, char: 'lutia', cost: 1, target: 'self', art: 'stepUp', fx: 'cast', block: 7, taunt: 1, up: { block: 9, thorns: 3 } }),   // v1.9 锻星：加反击
  // v1.4.1（制作人：起始伏星按角色分开）：露缇亚的起始伏星——守护向，挨打时把攻击者标给搭档（星盾 + 反击刻印）。
  // 定价按伏星公式 V = E×P×0.9 + 0.2E + F(1−P)：E = 6 格挡 × 1.2 + 刻印 1 × 3 = 10.2 → ≈ 11.2 V（原护星 8 格挡 ≈ 10.6 V）；兜底 6 × 35% ≈ 2（P2）
  vowShield: def({ id: 'vowShield', name: '誓约星盾', type: 'trap', rarity: 'common', starter: true, char: 'lutia', cost: 1, target: 'player', art: 'guardStar', fx: 'cast',
    trap: { when: 'attacked', block: 6, thorns: 2, dawn: { thorns: 3, block: 3 } }, up: { trap: { when: 'attacked', block: 9, thorns: 3, dawn: { thorns: 4, block: 4 }, both: true } } }),   // v1.9 誓约星盾：接反击 / 格挡两支   // v1.9 锻星：兼得
  // —— 诺瓦 ——
  stargaze:  def({ id: 'stargaze',  name: '观星',     type: 'skill',  rarity: 'common', starter: true, char: 'nova', cost: 1, target: 'self', art: 'stargaze', fx: 'cast', block: 4, markAll: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  pinShot:   def({ id: 'pinShot',   name: '定位射击', type: 'attack', rarity: 'common', starter: true, char: 'nova', cost: 0, target: 'enemy', art: 'pinShot', fx: 'shot', kw: ['det', 'echo'], dmg: 3, det: 3, up: { dmg: 3, hits: 2 } }),   // v1.9 锻星：多段
  starGuide: def({ id: 'starGuide', name: '星轨导引', type: 'trap',   rarity: 'common', starter: true, signature: true, char: 'nova', cost: 1, target: 'player', art: 'guardStar', fx: 'cast',
    trap: { when: 'holderAttack', markTarget: 3, fallback: { markLowest: 1 } }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  // —— 火枪少女 ——
  twinShot:  def({ id: 'twinShot',  name: '双枪点射', type: 'attack', rarity: 'common', starter: true, signature: true, char: 'gunner', cost: 1, target: 'enemy', art: 'pinShot', fx: 'shot', dmg: 3, hits: 2, det: 3, up: { hits: 3 } }),   // v1.9 锻星：多段
  flare:     def({ id: 'flare',     name: '信号弹',   type: 'attack', rarity: 'common', starter: true, char: 'gunner', cost: 1, target: 'enemy', art: 'pinShot', fx: 'shot', dmg: 6, mark: 1, up: { dmg: 5, target: 'allEnemies', aoe: true } }),   // v1.9 锻星：变全体
  chamber:   def({ id: 'chamber',   name: '上膛',     type: 'skill',  rarity: 'common', starter: true, char: 'gunner', cost: 1, target: 'self', art: 'defend', fx: 'cast', block: 6, load: 2, up: { block: 8, ammoCapUp: 1 } }),   // v1.9 锻星：破限+1
  rapidFire: def({ id: 'rapidFire', name: '转轮速射', type: 'attack', rarity: 'common', starter: true, char: 'gunner', cost: 1, target: 'enemy', art: 'pinShot', fx: 'shot', dmg: 5, fire: { dmg: 3 }, up: { dmg: 7, retain: true } }),   // 11.27 #1 菲尔 G2 回调（升级质变：保留）
  // v2（制作人 2026-11-21 第二次："菲尔怎么还是替人格挡"）：起始伏星 = 火力掩护（立牌只露前两字"火力"；不叫"掩护射击"，免得立牌上的"掩护"读成护人）——触发条件从"身前角色被攻击时"改成"身前角色出手后"：
  // 盖给搭档 → 搭档每次出手她都跟一枪打同一目标、顺手装填（火力掩护 / 装填节奏）；盖给自己 → 自己下一张攻击牌后追射。不再等谁挨打。
  // 不带火（Q11）。定价 work/gunner_trap_v2/price.mjs：E = 6 + 装填 1 × 3.5 = 9.5，P（出手后）实测 1.00（trap_rate.mjs）→ V 10.5（0.95 B，与旧警戒射击同价）；兜底装填 1。
  //   跟射 7 时整幕中点 76%（出带），定 6 并把 v1.4.1 的普通 / 精英生命回调收回 4%（enemies.js）。
  // id 沿用 overwatch：卡图（掩体后双枪平举瞄准）就是火力掩护的画面，存档 / 星录不用迁移。
  overwatch: def({ id: 'overwatch', name: '火力掩护', type: 'trap', rarity: 'common', starter: true, char: 'gunner', cost: 1, target: 'player', art: 'pinShot', fx: 'cast',
    trap: { when: 'holderAttack', shot: 6, load: 1, dawn: { load: 2, draw: 1 } }, up: { trap: { when: 'holderAttack', shot: 9, both: true, dawn: { load: 3, draw: 1 } } } }),   // v1.9 火力掩护   // v1.9 锻星：兼得
};

/* ======================================================================
 * 露缇亚（27：普通 14 / 罕见 9 / 稀有 4；§3.1，v1.2 口径）
 * ====================================================================== */
const L = (o) => def({ char: 'lutia', art: o.type === 'attack' ? 'starMark' : o.type === 'trap' ? 'guardStar' : 'defend', fx: o.type === 'attack' ? 'slash' : 'cast', ...o });
const LUTIA = {   // v1.3：28 = 普通 15 / 罕见 9 / 稀有 4
  meteorSlash:  L({ id: 'meteorSlash',  name: '流星连斩', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 3, hits: 2, markHit: 1, up: { hits: 3 } }),   // v1.7 构筑成长（卡牌与数值岗 2026-11-21，design/构筑成长方案_v1.html）：升级 = 满溢（堆满后不浪费）   // v1.9 锻星：多段
  starRing:     L({ id: 'starRing',     name: '星环斩',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'allEnemies', dmg: 5, aoe: true, mark: 1, up: { hits: 2 } }),   // v1.9 锻星：多段（全体）
  // v1.7 构筑成长（卡牌与数值岗 2026-11-21，design/构筑成长方案_v1.html）：原"12 伤害 + 刻印 2"与起始星落斩只差数字 → 刻印流的普通破限件：每打一张，本场你的星痕上限 +1（可累计）
  starBrand:    L({ id: 'starBrand',    name: '星辰烙印', type: 'attack', rarity: 'common', pool: 'T1a', cost: 2, target: 'enemy', dmg: 11, mark: 2, markCapUp: 1, up: { dmg: 14, markCapUp: 2 } }),
  boomerang:    L({ id: 'boomerang',    name: '回旋星刃', type: 'attack', rarity: 'common', pool: 'T1a', cost: 1, target: 'enemy', dmg: 8, linkMark: 2, retain: true, up: { dmg: 10, linkMark: 2, markCapUp: 1 } }),   // v1.7 升级 = 破限
  // v1.7：原"7 伤害 + 引爆每层 4"是起始破星斩的放大版 → 对拍件：引爆后多留 1 层回响，搭档马上能爆回来
  riftPierce:   L({ id: 'riftPierce',   name: '裂星突刺', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 7, det: 3, echoUp: 1, up: { dmg: 9, echoUp: 0, fuse: true } }),   // 升级 = 引信（对轴：没球时等搭档本回合刻印再爆；回响 +1 换成引信）
  // v1.7：原"14 伤害 + 引爆每层 4"同上 → 连锁：引爆并击杀时，被引爆的层数转刻到生命最低的敌人（多敌战里一刀接一刀）
  fallingStar:  L({ id: 'fallingStar',  name: '坠星重斩', type: 'attack', rarity: 'common', pool: 'T1a', cost: 2, target: 'enemy', dmg: 14, det: 4, killCarry: true, up: { cost: 1, dmg: 12 } }),   // v1.9 锻星：费用−1
  // v1.7：原"任选一名角色 8 格挡"与通用星辉壁垒只差数字 → 伏星守护件：该角色身前每张伏星再 +3
  haloGuard:    L({ id: 'haloGuard',    name: '星盘光环', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'player', blockAny: 7, blockPerTrap: 3, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  // v1.7：原"8 格挡 + 挺身"与起始星盘守护只差数字 → 守护流的成长件：格挡翻倍（叠得越厚越值；手上没格挡时只剩挺身）
  stepUp:       L({ id: 'stepUp',       name: '挺身',     type: 'skill',  rarity: 'common', pool: 'T1a', signature: true, cost: 1, target: 'self', blockDouble: 12, taunt: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  haloCounter:  L({ id: 'haloCounter',  name: '光环反击', type: 'skill',  rarity: 'common', pool: 'T1a', cost: 1, target: 'self', block: 7, thorns: 3, thornsIfThorns: 3, up: { block: 9, thorns: 4, retain: true } }),   // v1.9：有反击时再 +3（反击牌之间的显式联动）
  shieldBash:   L({ id: 'shieldBash',   name: '光环盾击', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 5, dmgPlusBlock: true, up: { dmg: 8, retain: true } }),   // v1.4：4 → 5（单张实测 ≈ 0）；v1.7 升级 = 保留（等格挡叠厚再打）
  starThorn:    L({ id: 'starThorn',    name: '星棘',     type: 'trap',   rarity: 'common', pool: 'T0', cost: 1, target: 'player',
    trap: { when: 'attacked', dmg: 5, thorns: 3, dawn: { thorns: 4 } }, up: { trap: { when: 'attacked', dmg: 8, thorns: 4, dawn: { thorns: 6 }, both: true } } }),   // v1.9 星棘：反击支   // v1.9 锻星：兼得
  inspire:      L({ id: 'inspire',      name: '星辉鼓舞', type: 'skill',  rarity: 'common', pool: 'T1b', cost: 1, target: 'self', block: 6, drawAlly: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  gatherStar:   L({ id: 'gatherStar',   name: '星辉蓄势', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'self', block: 5, draw: 1, detBoost: 2, up: { block: 6, allyDetBoost: 2 } }),   // v1.9 锻星：惠及搭档
  guardRing:    L({ id: 'guardRing',    name: '护持星环', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', blockAlly: 6, detBlockAlly: 2, up: { blockAlly: 0, blockBoth: 7 } }),   // v1.9 锻星：惠及两人
  // v1.3 新增：L1 的普通堆层件（原来堆层只有罕见星芒倍增 / 稀有银河剑阵，L1 第一幕成型率最低）。细剑连点同一处：已有你的星痕时再刻 2
  starChase:    L({ id: 'starChase',    name: '星芒追刺', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 5, mark: 1, markIfOwn: 2, up: { dmg: 8, spill: 1 } }),
  // 罕见
  // v1.7：原"4 × 3 段、每段刻印 1"是流星连斩的放大版 → 刻印流的满溢终结：星痕叠满后每段改为伤害
  starDance:    L({ id: 'starDance',    name: '星辉乱舞', type: 'attack', rarity: 'uncommon', pool: 'T1a', cost: 2, target: 'enemy', dmg: 4, hits: 3, markHit: 1, spill: 1, up: { hits: 4 } }),
  multiply:     L({ id: 'multiply',     name: '星芒倍增', type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'enemy', multiply: true, draw: 1, retain: true, up: { cost: 0 } }),
  echoCall:     L({ id: 'echoCall',     name: '星辉呼应', type: 'power',  rarity: 'uncommon', pool: 'T1b', cost: 1, target: 'none', power: true, onEcho: { draw: 1, cap: 2 }, up: { cost: 0 } }),
  swordMomentum: L({ id: 'swordMomentum', name: '星辉剑势', type: 'power', rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, str: 2, onBigDet: { min: 3, str: 1, cap: 2 }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  dawnStrike:   L({ id: 'dawnStrike',   name: '破晓一击', type: 'attack', rarity: 'uncommon', pool: 'T0', cost: 2, target: 'enemy', dmg: 9, vuln: 1, det: 5, onDet: { draw: 1 }, up: { dmg: 11, vuln: 1, retain: true } }),   // v1.7 升级 = 保留（对轴：握着等球）
  // v1.7：原"被攻击时 12 格挡 + 刻印 2"是起始誓约星盾的放大版 → 守护反击：翻开时身前角色本回合反击 +3（这次攻击就生效）；刻印 2 保留（星痕在身上灼烧才不减半，不配合的队伍也靠它）
  oathHalo:     L({ id: 'oathHalo',     name: '守誓光环', type: 'trap',   rarity: 'uncommon', pool: 'T0', cost: 2, target: 'player',
    trap: { when: 'attacked', block: 10, thorns: 3, dawn: { block: 8, thorns: 4 } }, up: { trap: { when: 'attacked', block: 13, thorns: 5, dawn: { block: 10, thorns: 5 }, both: true } } }),   // v1.9 守誓光环：格挡 / 反击两支   // v1.9 锻星：兼得
  watchOath:    L({ id: 'watchOath',    name: '守望之誓', type: 'power',  rarity: 'uncommon', pool: 'T1a', signature: true, cost: 1, target: 'none', power: true, onRedirect: { block: 3, mark: 1 }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  thornAura:    L({ id: 'thornAura',    name: '荆棘光环', type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, turnThorns: 2, tauntDouble: true, up: { cost: 0 } }),
  meteorRain:   L({ id: 'meteorRain',   name: '流星雨',   type: 'attack', rarity: 'uncommon', pool: 'T1a', cost: 3, target: 'allEnemies', dmg: 13, aoe: true, det: 4, up: { cost: 2 } }),   // v1.9 锻星：费用−1
  // 稀有
  galaxyArray:  L({ id: 'galaxyArray',  name: '银河剑阵', type: 'power',  rarity: 'rare', pool: 'T2', cost: 2, target: 'none', power: true, firstMarkPlus: 2, up: { markCapPlus: 2 } }),   // v1.7 升级 = 破限（原费用 −1）
  morningOath:  L({ id: 'morningOath',  name: '晨星誓约', type: 'power',  rarity: 'rare', pool: 'T2', signature: true, cost: 2, target: 'none', power: true, oath: { mark: 2 }, up: { cost: 1 } }),
  auroraPierce: L({ id: 'auroraPierce', name: '极光贯星', type: 'attack', rarity: 'rare', pool: 'T2', cost: 2, target: 'enemy', dmg: 14, det: 6, detKeepHalf: true, up: { dmg: 19, echoUp: 1 } }),
  fullMoon:     L({ id: 'fullMoon',     name: '满月斩',   type: 'attack', rarity: 'rare', pool: 'T2', cost: 0, x: true, target: 'enemy', dmg: 5, hits: 'X', markHit: 1, linkHits: 1, xBigLast: 5, xBigAt: 4, up: { xPlus: 1 } }),
  // v1.7 新增：刻印流的质变件——你的星痕上限 +4，叠满后多刻的每层改为伤害（搭档一次能爆 10 层）
  starSea:      L({ id: 'starSea',      name: '星海无垠', type: 'power',  rarity: 'rare', pool: 'T2', cost: 1, target: 'none', power: true, markCapPlus: 4, markSpill: 1, up: { cost: 0 } }),
  // —— v1.5 卡池扩充（T3：第二幕起进池；卡牌与数值主笔 2026-11-21，design/卡池与构筑_v1.md v1.5）——
  // 普通：星屑连点（0 费两段：先手破护阵、防守回合也能"摸一下"鸣钟）、净尘斩（第三幕状态牌的解法）
  dustPoke:     L({ id: 'dustPoke',     name: '星屑连点', type: 'attack', rarity: 'common', pool: 'T3', cost: 0, target: 'enemy', dmg: 2, hits: 2, retain: true, up: { hits: 3 } }),   // v1.9 锻星：多段
  purgeSlash:   L({ id: 'purgeSlash',   name: '净尘斩',   type: 'attack', rarity: 'common', pool: 'T3', cost: 1, target: 'enemy', dmg: 8, mark: 1, purge: 1, purgeDraw: 1, up: { dmg: 7, target: 'allEnemies', aoe: true } }),   // v1.9 锻星：变全体
  // 罕见
  chainGuard:   L({ id: 'chainGuard',   name: '星链共守', type: 'skill',  rarity: 'uncommon', pool: 'T3', cost: 1, target: 'self', blockBoth: 6, taunt: 1, up: { blockBoth: 6, thorns: 3 } }),   // v1.9 锻星：加反击
  starGrant:    L({ id: 'starGrant',    name: '星辉授予', type: 'skill',  rarity: 'uncommon', pool: 'T3', cost: 1, target: 'enemy', block: 3, mark: 2, allyDetBoost: 1, up: { cost: 0 } }),   // v1.5.1：每层 +2 → +1（第二幕配合差收窄）   // v1.9 锻星：费用−1
  thornSigil:   L({ id: 'thornSigil',   name: '星棘光纹', type: 'power',  rarity: 'uncommon', pool: 'T3', cost: 1, target: 'none', power: true, block: 3, thorns: 2, thornsMark: 1, thornsBlock: 1, up: { cost: 0 } }),   // v1.9：回刺时你获得 1 格挡
  // v1.7：原"7 × 2 段 + 引爆每层 4"与裂星突刺同机制 → 大爆返还：一次引爆 ≥ 4 层时 +1 能量、抽 1（2 费、要 4 层，不会循环）
  dawnCombo:    L({ id: 'dawnCombo',    name: '破晓连锋', type: 'attack', rarity: 'uncommon', pool: 'T3', cost: 2, target: 'enemy', dmg: 13, det: 4, detRefund: { min: 4, energy: 1, draw: 1 }, up: { dmg: 14, detRefund: { min: 4, energy: 2, draw: 1 } } }),   // v1.9 锻星：引爆满即免费
  // 稀有：星河不息（规则改写：搭档引爆后你的星痕留 2 层）、万星守誓（挺身 2 次）、回天星陨（回响 = 被引爆层数）、星图满天（三敌遭遇的全场铺星）
  starKeep:     L({ id: 'starKeep',     name: '星河不息', type: 'power',  rarity: 'rare', pool: 'T3', cost: 1, target: 'none', power: true, markKeep: 2, up: { cost: 0 } }),
  oathCrown:    L({ id: 'oathCrown',    name: '万星守誓', type: 'skill',  rarity: 'rare', pool: 'T3', cost: 2, target: 'self', block: 12, taunt: 2, thorns: 3, up: { cost: 1 } }),   // v1.9 锻星：费用−1
  heavenFall:   L({ id: 'heavenFall',   name: '回天星陨', type: 'attack', rarity: 'rare', pool: 'T3', cost: 3, target: 'enemy', dmg: 18, det: 6, echoAll: true, up: { cost: 2 } }),   // v1.9 锻星：费用−1
  // —— v1.9 守势破限（卡牌与数值岗 2026-11-22，design/构筑改版_v1.9.html）：收割牌、反击翻倍、格挡阈值 ——
  starOath:     L({ id: 'starOath',     name: '星垣誓约', type: 'trap',   rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'player', trap: { when: 'attacked', block: 6, thorns: 2, dawn: { block: 5, keepBlock: 1 } }, up: { trap: { when: 'attacked', block: 9, thorns: 3, dawn: { block: 7, keepBlock: 1 }, both: true } } }),   // v1.9 格挡支：开局这回合结束格挡只减半   // v1.9 锻星：兼得
  shieldBurst:  L({ id: 'shieldBurst',  name: '盾爆',     type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'allEnemies', blockBurst: 50, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  toothForTooth: L({ id: 'toothForTooth', name: '以牙还牙', type: 'skill', rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'self', thornsDouble: 10, tauntIfBlock: 15, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  rockHeart:    L({ id: 'rockHeart',    name: '磐石之心', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'self', block: 8, drawIfBlock: { at: 20, n: 1 }, up: { block: 9, keepHalf: true } }),   // v1.9 锻星：留存
  // —— v1.8 构筑改版（卡牌与数值岗 2026-11-22，design/构筑改版_v1.8.html）：上限手段补缺 + 第一幕的剑技终结牌（制作人：露缇亚的华丽攻击要和菲尔对等）——
  starEdge:     L({ id: 'starEdge',     name: '星刻之刃', type: 'power',  rarity: 'uncommon', pool: 'T0', cost: 1, target: 'none', power: true, atkMark: 1, up: { cost: 0 } }),   // v1.9 刻印流构筑件：你的攻击命中后刻 1（可叠加）
  starRule:     L({ id: 'starRule',     name: '星律',     type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, capEnergy: 1, up: { cost: 0 } }),   // L1 小回能：每回合第一次刻到上限 +1 能量
  starBastion:  L({ id: 'starBastion',  name: '星垣',     type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 2, target: 'none', power: true, keepBlock: 12, up: { cost: 1 } }),   // L2 破限：格挡保留上限   // v1.9 锻星：费用−1
  shieldVerdict: L({ id: 'shieldVerdict', name: '星盾裁决', type: 'attack', rarity: 'rare', pool: 'T2', cost: 2, target: 'enemy', fx: 'slash', dmg: 4, dmgPlusBlock: true, hitsIfTaunt: 2, up: { dmg: 5, hitsIfTaunt: 3 } }),   // L2 高光：以盾为剑   // v1.9 锻星：多段
  meteorFall:   L({ id: 'meteorFall',   name: '星陨连斩', type: 'attack', rarity: 'rare', pool: 'T2', cost: 2, target: 'enemy', fx: 'slash', dmg: 6, hits: 3, detCapUp: 1, up: { hits: 4 } }),   // L3 高光 + 破限：引爆次数上限（三段星陨，给后面的引爆牌腾次数）   // v1.9 锻星：多段
  starSky:      L({ id: 'starSky',      name: '星图满天', type: 'attack', rarity: 'rare', pool: 'T3', cost: 2, target: 'allEnemies', dmg: 7, aoe: true, mark: 2, linkMark: 1, up: { dmg: 6, hits: 2 } }),   // v1.9 锻星：多段（全体）
};

/* ======================================================================
 * 火枪少女（25：普通 12 / 罕见 9 / 稀有 4；卡池_火枪少女_v1 §4）
 * ====================================================================== */
const G = (o) => def({ char: 'gunner', art: o.type === 'attack' ? 'pinShot' : o.type === 'trap' ? 'guardStar' : 'defend', fx: o.type === 'attack' ? 'shot' : 'cast', ...o });
const GUNNER = {   // v1.3：26 = 普通 13 / 罕见 9 / 稀有 4
  twinBurst:   G({ id: 'twinBurst',   name: '双枪连射', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 4, hits: 2, burnHit: 1, up: { hits: 3 } }),   // v1.9 锻星：多段
  sparkSpray:  G({ id: 'sparkSpray',  name: '火花散射', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'allEnemies', dmg: 4, aoe: true, burn: 2, up: { hits: 2 } }),   // v1.4：5 → 4（第一幕 2–3 敌遭遇里是普通牌第一，必拿）   // v1.9 锻星：多段（全体）
  heatWave:    G({ id: 'heatWave',    name: '热浪',     type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'player', blockAny: 7, burnAll: 1, up: { burnAll: 2, burnCapUp: 1 } }),   // v1.9 锻星：破限+1
  burnOut:     G({ id: 'burnOut',     name: '焚尽',     type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 7, consumeBurn: 3, up: { dmg: 10, retain: true } }),
  tracer:      G({ id: 'tracer',      name: '曳光弹',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 5, mark: 2, burn: 1, up: { dmg: 7, spill: 1 } }),   // v1.4：6 伤害刻 1 → 5 伤害刻 2（给搭档的重引爆喂球，对拍双向）
  ignite:      G({ id: 'ignite',      name: '引燃弹',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 7, detBurn: 2, onDet: { burnCapUp: 1 }, up: { dmg: 10, retain: true } }),   // v1.7 升级 = 保留（对轴）
  blastShell:  G({ id: 'blastShell',  name: '爆燃弹',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 4, detAoe: 2, onDet: { load: 1 }, up: { dmg: 6, retain: true } }),   // v1.7 升级 = 保留（对轴）
  // v2：焰幕 → 焰弹追射（出手后）：身前角色出手后，她朝同一目标补一发焰弹（伤害 + 灼烧）；兜底给生命最低的敌人点火。
  // E = 5 + 灼烧 4 × 1.4 = 10.6，P 1.0 → V 11.7（1.06 B；旧焰幕 9.0 = 0.82 B）。id 沿用（没有人物卡图，程序插画改画"追射焰弹"）
  flameCurtain: G({ id: 'flameCurtain', name: '焰弹追射', type: 'trap', rarity: 'common', pool: 'T0', cost: 1, target: 'player',
    trap: { when: 'holderAttack', shot: 5, shotBurn: 4, dawn: { burnCapUp: 2 } }, up: { trap: { when: 'holderAttack', shotBurn: 6, both: true, dawn: { burnCapUp: 3 } } } }),   // v1.9 焰弹追射：开局叠破限   // v1.9 锻星：兼得
  volley:      G({ id: 'volley',      name: '双枪齐射', type: 'attack', rarity: 'common', pool: 'T1a', cost: 1, target: 'enemy', dmg: 3, hits: 2, fire: { dmg: 3 }, up: { dmg: 4, hits: 2, vuln: 1 } }),   // 11.27 #1 回调（升级质变：易伤 1）
  reloadCover: G({ id: 'reloadCover', name: '换弹掩护', type: 'skill',  rarity: 'common', pool: 'T1a', cost: 1, target: 'player', blockAny: 4, load: 2, up: { blockAny: 7, spill: 1 } }),
  // v2：出手后——身前角色出手后，她朝同一目标补一枪、装填 2（装填节奏件，G2）。E = 3 + 2 × 3.5 = 10，P 1.0 → V 11.0（1.00 B）
  // v1.7（制作人 #19：与起始火力掩护"同一目标伤害 + 装填"只差数字）→ 满膛开火：只装填，转轮满了以后多装的每发改为打同一目标
  fireLine:    G({ id: 'fireLine',    name: '火线换弹', type: 'trap',   rarity: 'common', pool: 'T1a', cost: 1, target: 'player',
    trap: { when: 'holderAttack', load: 2, dawn: { load: 1, ammoCapUp: 1 } }, up: { trap: { when: 'holderAttack', load: 3, dawn: { load: 2, ammoCapUp: 1 }, both: true } } }),   // 11.27 #1：1费最高装填 5 发而非 7 发，防满溢爆伤
  openingShot: G({ id: 'openingShot', name: '趁隙射击', type: 'attack', rarity: 'common', pool: 'T1a', cost: 1, target: 'enemy', dmg: 9, linkLoad: 1, up: { dmg: 12, retain: true } }),
  // v1.3 新增：她卡池里唯一的"单次刻 ≥ 2 层"（原来只有刻 1 的曳光弹），搭档的重引爆（L3 破晓终结）有球可吃；在烧的目标上再多刻 1
  beaconShell: G({ id: 'beaconShell', name: '标定弹',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 5, mark: 2, markIfBurn: 1, up: { dmg: 8, spill: 1 } }),   // v1.4：4 → 5（单张实测为负）
  // v1.7 新增：灼烧流的普通破限件——每打一张，本场灼烧上限 +2（两人共享、对所有敌人生效）
  stoke:       G({ id: 'stoke',       name: '添薪',     type: 'skill',  rarity: 'common', pool: 'T1a', cost: 1, target: 'self', block: 5, burnAll: 2, burnCapUp: 2, up: { draw: 1 } }),
  // 罕见
  roseRapid:   G({ id: 'roseRapid',   name: '玫瑰连发', type: 'attack', rarity: 'uncommon', pool: 'T0', cost: 2, target: 'enemy', dmg: 2, hits: 4, burnHit: 1, plusHitIfMarked: 1, up: { hits: 5 } }),   // v1.9 锻星：多段
  wildfire:    G({ id: 'wildfire',    name: '燎原',     type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'enemy', spreadBurn: true, draw: 1, up: { draw: 2, retain: true } }),
  ember:       G({ id: 'ember',       name: '余烬星火', type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, ember: 1, up: { cost: 0 } }),
  starSpark:   G({ id: 'starSpark',   name: '星火相引', type: 'skill',  rarity: 'uncommon', pool: 'T0', cost: 1, target: 'self', block: 6, burnMarked: 2, up: { block: 8, spill: 1 } }),
  flowBarrage: G({ id: 'flowBarrage', name: '流火弹幕', type: 'attack', rarity: 'uncommon', pool: 'T0', cost: 2, target: 'allEnemies', dmg: 8, aoe: true, detBurn: 2, up: { cost: 1 } }),   // v1.4：10 + 每层灼烧 3 → 9 + 每层灼烧 2（T0 罕见里单张实测第一、配合回报最高，必拿；把一部分价值从"触发"挪回底子）   // v1.9 锻星：费用−1
  // 11.27 #1 菲尔 G2 重算：全弹发射升级不减费（保持 2 费），单发 4 伤 + 破限 1（升级加伤与破限 2，受硬上限 8 约束）
  fullBarrage: G({ id: 'fullBarrage', name: '全弹发射', type: 'attack', rarity: 'uncommon', pool: 'T1a', signature: true, cost: 2, target: 'enemy', dmg: 10, fire: { dmg: 4 }, ammoCapUp: 1, up: { dmg: 14, ammoCapUp: 2 } }),
  ammoBelt:    G({ id: 'ammoBelt',    name: '弹链',     type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, turnLoad: 1, up: { ammoCapPlus: 1 } }),   // 11.27 #1：上限 +2 → +1
  coBurn:      G({ id: 'coBurn',      name: '共燃',     type: 'power',  rarity: 'uncommon', pool: 'T1b', signature: true, cost: 1, target: 'none', power: true, onEcho: { load: 1, cap: 2 }, up: { cost: 0 } }),
  steadyAim:   G({ id: 'steadyAim',   name: '屏息瞄准', type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'self', block: 5, load: 1, detBoost: 2, up: { block: 8, retain: true } }),
  // v1.7 新增：引爆火的质变件——引爆主目标的同时，其余身上有搭档星痕的敌人也各爆一次（露缇亚开场全体刻印 2，第一手就能清场）
  chainFuse:   G({ id: 'chainFuse',   name: '连锁引信', type: 'attack', rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'enemy', dmg: 6, det: 3, detEach: true, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  // 稀有
  // 11.27 #1 菲尔 G2 重算：玫瑰绽放升级不减费（保持 2 费），按当前上限判定满膛，控制群体爆发曲线
  roseBloom:   G({ id: 'roseBloom',   name: '玫瑰绽放', type: 'attack', rarity: 'rare', pool: 'T2', signature: true, cost: 2, target: 'allEnemies', dmg: 6, aoe: true, fire: { aoe: 2, burn: 1, full: 8 }, up: { dmg: 8, fire: { aoe: 3, burn: 1, full: 10 }, retain: true } }),
  flameRounds: G({ id: 'flameRounds', name: '烈焰弹头', type: 'power',  rarity: 'rare', pool: 'T2', cost: 1, target: 'none', power: true, burnMarked: 1, hitBurnMarked: 1, up: { cost: 0 } }),
  starShells:  G({ id: 'starShells',  name: '星引焰弹', type: 'power',  rarity: 'rare', pool: 'T2', cost: 1, target: 'none', power: true, load: 2, shellBonus: 1, up: { load: 3, ammoCapPlus: 1 } }),   // 11.27 #1：每发加伤 2 → 1，上限 +2 → +1
  heartBlast:  G({ id: 'heartBlast',  name: '焰心爆破', type: 'attack', rarity: 'rare', pool: 'T2', cost: 2, target: 'enemy', dmg: 12, detAoe: 4, detAoeBurn: 1, up: { dmg: 14, onDet: { energy: 1 } } }),   // v1.9 锻星：引爆加成
  // v1.7 新增：灼烧流的质变件——灼烧上限 +4（所有敌人），你点的火叠满后多出的每层改为伤害
  furnaceHeart: G({ id: 'furnaceHeart', name: '焚天炉心', type: 'power', rarity: 'rare', pool: 'T2', cost: 1, target: 'none', power: true, burnCapPlus: 4, burnSpill: 1, up: { cost: 0 } }),
  // —— v1.5 卡池扩充（T3：第二幕起进池；卡牌与数值主笔 2026-11-21，design/卡池_火枪少女_v1.md v1.5）——
  // 普通：清膛（第三幕状态牌的解法）、点射牵制（0 费：破护阵、鸣钟回合防守方也能出手）
  clearChamber: G({ id: 'clearChamber', name: '清膛',     type: 'skill',  rarity: 'common', pool: 'T3', cost: 1, target: 'self', block: 6, load: 1, purge: 1, purgeDraw: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  snapShot:    G({ id: 'snapShot',    name: '点射牵制', type: 'attack', rarity: 'common', pool: 'T3', cost: 0, target: 'enemy', dmg: 3, burn: 1, up: { hits: 2 } }),   // v1.9 锻星：多段
  // 罕见
  ammoNest:    G({ id: 'ammoNest',    name: '连环弹巢', type: 'power',  rarity: 'uncommon', pool: 'T3', cost: 1, target: 'none', power: true, refill: 1, up: { cost: 0 } }),   // 11.27 #1：refill 2 → 1
  fuseShell:   G({ id: 'fuseShell',   name: '星火引信', type: 'attack', rarity: 'uncommon', pool: 'T3', cost: 1, target: 'enemy', dmg: 4, mark: 2, allyDetBoost: 1, up: { dmg: 6, retain: true } }),   // v1.5.1：每层 +2 → +1（第二幕配合差收窄）
  whirlFlame:  G({ id: 'whirlFlame',  name: '旋焰双枪', type: 'attack', rarity: 'uncommon', pool: 'T3', cost: 2, target: 'allEnemies', dmg: 5, hits: 2, aoe: true, burnHit: 1, up: { dmg: 7, spill: 1 } }),
  // v2：并肩火线（两人各 4 格挡）→ 预判射击（敌方回合开始时）：敌人出手前，她先朝意图伤害最高的敌人开一枪、装填 1——预设火力点，盖在谁身前都一样。
  // 必定触发（盖下的那个敌方回合），不写兜底。E = 8 + 3.5 = 11.5，P 1 → V 12.65（1.00 B；旧并肩火线 12.3）
  sideFire:    G({ id: 'sideFire',    name: '预判射击', type: 'trap',   rarity: 'uncommon', pool: 'T3', cost: 1, target: 'player',
    trap: { when: 'enemyTurn', snipe: 8, both: true, dawn: { detBoost: 2 } }, up: { cost: 0 } }),   // v1.9 预判射击：敌方回合开始必定狙击，所以本体就是兼得（狙击后下回合开局下一次引爆每层 +2）   // v1.9 锻星：费用−1
  // 稀有：永燃星核（灼烧不再减半）、交叉火力（打空转轮给搭档 +5）、星火回响（回响 = 被引爆层数）、烈阳焚风（全体吃火再点火）
  eternalFlame: G({ id: 'eternalFlame', name: '永燃星核', type: 'power', rarity: 'rare', pool: 'T3', ceiling: true, cost: 1, target: 'none', power: true, burnAll: 3, draw: 1, burnNoDecay: true, up: { cost: 0 } }),
  crossFire:   G({ id: 'crossFire',   name: '交叉火力', type: 'attack', rarity: 'rare', pool: 'T3', cost: 2, target: 'enemy', dmg: 8, fire: { dmg: 3 }, nextAtkPlus: 5, up: { dmg: 12, nextAtkPlus: 7, retain: true } }),   // 11.27 #1：保持 2 费，升级保留
  flareEcho:   G({ id: 'flareEcho',   name: '星火回响', type: 'attack', rarity: 'rare', pool: 'T3', cost: 2, target: 'enemy', dmg: 12, detAoe: 3, echoAll: true, up: { cost: 1 } }),   // v1.9 锻星：费用−1
  // —— v1.8 构筑改版：上限手段补缺（G1 / G2 成长单卡、G2 小回能、G3 抽牌引擎与破限）+ 迎击方向（非格挡防御：以攻代守，吃焰弹）——
  markChamber: G({ id: 'markChamber', name: '标定弹膛', type: 'power',  rarity: 'uncommon', pool: 'T0', cost: 1, target: 'none', power: true, atkMark: 1, up: { cost: 0 } }),   // v1.9 引爆火构筑件：你的攻击命中后刻 1（可叠加）
  forgeShot:   G({ id: 'forgeShot',   name: '炽心弹',   type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 6, grow: { n: 2, cap: 10 }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  quickLoad:   G({ id: 'quickLoad',   name: '速装',     type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'self', load: 2, fullEnergy: 1, up: { load: 3, retain: true } }),   // 11.27 #1：2 发（升级 3 发+保留），仅在由未满装满时返能
  fireControl: G({ id: 'fireControl', name: '火控标定', type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, detDraw: 1, up: { cost: 0 } }),
  chainBlast:  G({ id: 'chainBlast',  name: '连爆引信', type: 'attack', rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'enemy', dmg: 6, det: 2, detCapUp: 1, up: { detCapUp: 2 } }),   // v1.9 锻星：破限+1
  counterShot: G({ id: 'counterShot', name: '交锋射击', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 6, intercept: 1, plusPerIntercept: { n: 1, cap: 6 }, up: { dmg: 5, hits: 2 } }),   // v1.9 锻星：多段
  standGround: G({ id: 'standGround', name: '以攻代守', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'self', intercept: 2, load: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  gunForest:   G({ id: 'gunForest',   name: '枪林',     type: 'power',  rarity: 'rare', pool: 'T2', cost: 2, target: 'none', power: true, interceptTurn: 2, up: { cost: 1 } }),   // 11.27 #10：配合迎击回合清零，每回合稳定给 2 层
  sunWind:     G({ id: 'sunWind',     name: '烈阳焚风', type: 'attack', rarity: 'rare', pool: 'T3', cost: 2, target: 'allEnemies', dmg: 7, aoe: true, consumeBurn: 2, burn: 2, up: { cost: 1 } }),   // v1.9 锻星：费用−1
};

/* ======================================================================
 * 诺瓦（不进本次闭环）：只收三张输送牌——输送上限与超额替代效果的实物（审核问题 5：晨星预兆、星潮涌动补替代效果）
 * ====================================================================== */
const N = (o) => def({ char: 'nova', art: o.type === 'trap' ? 'guardStar' : 'defend', fx: 'cast', ...o });
const NOVA = {
  starGift:    N({ id: 'starGift',    name: '星辉转赠', type: 'skill', rarity: 'common', pool: 'T1b', cost: 1, target: 'self', energyAlly: 1, energyOver: { block: 5 }, draw: 1, spentBonus: { spent: 4, block: 5 }, up: { drawAlly: 1 } }),
  dawnOmen:    N({ id: 'dawnOmen',    name: '晨星预兆', type: 'trap',  rarity: 'common', pool: 'T1b', cost: 1, target: 'player',
    trap: { when: 'turnStart', energy: 1, draw: 1, over: { block: 5 } }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  starTide:    N({ id: 'starTide',    name: '星潮涌动', type: 'skill', rarity: 'rare', pool: 'T2', cost: 1, target: 'self', nextEnergyBoth: 1, energyOver: { block: 5 }, draw: 1, up: { drawAlly: 1 } }),
};

/* ======================================================================
 * 通用（无色，§3.3；v1.3 补齐 7 张）：星径跃迁走"选弃牌"指令（discard），回溯星光重放下一张 ≤ 2 费攻击牌（P11 不引爆）
 * ====================================================================== */
const C = (o) => def({ char: 'colorless', art: o.type === 'attack' ? 'strike' : 'defend', fx: o.type === 'attack' ? 'slash' : 'cast', ...o });
const COLORLESS = {
  starWall:    C({ id: 'starWall',    name: '星辉壁垒', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'player', blockAny: 10, exhaust: true, up: { exhaust: false } }),   // v1.9 锻星：不再消耗
  dawnPact:    C({ id: 'dawnPact',    name: '破晓星约', type: 'trap',   rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'player', trap: { when: 'never', dawn: { energy: 1, draw: 2 } }, up: { cost: 0 } }),   // v1.9 纯开局兑现：下回合 +1 能量、抽 2（伏星给的能量每人每回合至多 1）   // v1.9 锻星：费用−1
  starBurst:   C({ id: 'starBurst',   name: '星爆',     type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'allEnemies', dmg: 6, aoe: true, plusIfPartnerMark: 3, up: { hits: 2 } }),   // v1.9 锻星：多段（全体）
  purify:      C({ id: 'purify',      name: '净化星辉', type: 'skill',  rarity: 'uncommon', pool: 'T1a', cost: 0, target: 'player', cleanse: true, drawTarget: 1, up: { cleanseBoth: true } }),
  weakSpot:    C({ id: 'weakSpot',    name: '弱点解析', type: 'skill',  rarity: 'uncommon', pool: 'T0', cost: 1, target: 'enemy', vuln: 1, draw: 1, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  coreOverload: C({ id: 'coreOverload', name: '星核过载', type: 'skill', rarity: 'rare', pool: 'T2', cost: 1, target: 'self', energy: 1, partnerDetBonus: { energy: 1, draw: 1 }, exhaust: true, up: { draw: 1 } }),
  starPath:    C({ id: 'starPath',    name: '星径跃迁', type: 'skill',  rarity: 'common', pool: 'T0', cost: 0, target: 'self', draw: 2, pickDiscard: 1, up: { draw: 3, pickDiscard: 2, retain: true } }),   // v1.9 锻星：保留
  rewind:      C({ id: 'rewind',      name: '回溯星光', type: 'skill',  rarity: 'rare', pool: 'T2', cost: 1, target: 'self', replay: { cost: 2 }, up: { draw: 1 } }),
  // v1.7 新增：通用破限——三种上限各 +2，配哪套构筑都有用（同一套构筑每局多一种变化）
  tideResonance: C({ id: 'tideResonance', name: '星潮共鸣', type: 'power', rarity: 'uncommon', pool: 'T1b', cost: 1, target: 'none', power: true, markCapPlus: 2, burnCapPlus: 2, ammoCapPlus: 2, draw: 1, up: { cost: 0 } }),
  // v1.5（T3）：第三幕状态牌的通用解法（诺瓦进来也能用）
  dustOff:     C({ id: 'dustOff',     name: '拂尘',     type: 'skill',  rarity: 'common', pool: 'T3', cost: 0, target: 'self', draw: 1, purge: 1, purgeDraw: 1, up: { purge: 2, retain: true } }),
};

/* ======================================================================
 * 衍生物（token：不是卡牌；不进奖励池、货架、牌组）
 * ====================================================================== */
const TOKENS = {
  // 虫洞罗盘：每场开局两人身前各一枚。兜底按 P2（12 × 35% ≈ 4）
  starCharm: def({ id: 'starCharm', name: '星辉护符', type: 'trap', rarity: 'common', char: 'token', token: true, cost: 0, target: 'player', art: 'guardStar', fx: 'cast',
    trap: { when: 'attacked', block: 12, draw: 1, fallback: 4 } }),
};

/* ======================================================================
 * 双人卡（§3.4；双人徽记，两人共用一池）
 * ====================================================================== */
const D = (o) => def({ char: 'duo', duo: true, art: o.type === 'attack' ? 'strike' : o.type === 'trap' ? 'guardStar' : 'defend', fx: o.type === 'attack' ? 'slash' : 'cast', ...o });
const DUO = {
  concert:     D({ id: 'concert',     name: '星光协奏', type: 'attack', rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', dmg: 8, nextAtkPlus: 4, up: { dmg: 11, retain: true } }),
  guideHome:   D({ id: 'guideHome',   name: '引星归位', type: 'skill',  rarity: 'common', pool: 'T0', cost: 1, target: 'enemy', blockAlly: 5, mark: 2, up: { blockAlly: 8, spill: 1 } }),
  heartShield: D({ id: 'heartShield', name: '同心光盾', type: 'skill',  rarity: 'common', pool: 'T1a', cost: 1, target: 'self', blockBoth: 4, linkBlock: 3, up: { blockBoth: 5, linkBlock: 4, retain: true } }),   // v1.9 锻星：保留
  // 援护（替搭档挨打）是守护向的双人卡：菲尔不拿（制作人 / 主管 2026-11-21，菲尔伏星 v2）。notFor = 这些角色的奖励、事件、货架都不出，也不能被买给 / 送给 / 交给她（run_api.cardPool / canTransfer / notForWhy）
  cover:       D({ id: 'cover',       name: '援护',     type: 'trap',   rarity: 'common', pool: 'T1b', cost: 1, target: 'partner', notFor: ['gunner'],
    trap: { when: 'attackedSingle', redirect: true, byBlock: 6, fallback: { byBlock: 2 } }, up: { cost: 0 } }),   // v1.9 锻星：费用−1
  syncDraw:    D({ id: 'syncDraw',    name: '双星同步', type: 'skill',  rarity: 'uncommon', pool: 'T1b', cost: 1, target: 'self', draw: 2, drawAlly: 2, up: { draw: 3, retain: true } }),   // v1.9 锻星：保留
  guardBlade:  D({ id: 'guardBlade',  name: '星守之刃', type: 'attack', rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'enemy', dmg: 9, trapBonus: 4, up: { dmg: 11, trapBonus: 5, retain: true } }),   // v1.9 锻星：保留
  twinWings:   D({ id: 'twinWings',   name: '比翼双星', type: 'power',  rarity: 'uncommon', pool: 'T1a', cost: 1, target: 'none', power: true, bothDetDraw: 1, up: { cost: 0 } }),
  crossDet:    D({ id: 'crossDet',    name: '双星交错', type: 'attack', rarity: 'rare', pool: 'T2', cost: 2, target: 'enemy', dmg: 10, detBoth: 3, drawAlly: 1, up: { dmg: 14, drawAlly: 2, retain: true } }),   // v1.9 锻星：保留
  twinBarrier: D({ id: 'twinBarrier', name: '双星结界', type: 'trap',   rarity: 'rare', pool: 'T2', cost: 2, target: 'player',
    trap: { when: 'attacked', blockBoth: 7, dawn: { drawBoth: 1 } }, up: { trap: { when: 'attacked', blockBoth: 10, dawn: { drawBoth: 2 }, both: true } } }),   // v1.9 双星结界   // v1.9 锻星：兼得
  // v1.5（T3）：同缆星链（攻击 + 两人格挡：鸣钟要两人都出手、同缆要两人都有格挡）、双星加冕（两人下一次引爆都加成；跨两人 ≥ 3 张的破格组合，Q1 B）
  // v1.7 对轴（制作人："要么有引爆时没刻印，要么有刻印时没引爆"）：你检索一张刻印牌、搭档检索一张引爆牌——两人的手牌对上轴
  syncStar:    D({ id: 'syncStar',    name: '星引双轨', type: 'skill',  rarity: 'common', pool: 'T1a', cost: 1, target: 'self', block: 3, drawMark: 1, allyDrawDet: 1, up: { retain: true } }),
  cableStrike: D({ id: 'cableStrike', name: '同缆星链', type: 'attack', rarity: 'uncommon', pool: 'T3', cost: 1, target: 'enemy', dmg: 6, blockBoth: 4, up: { dmg: 5, hits: 2, blockBoth: 5 } }),   // v1.9 锻星：多段
  twinCrown:   D({ id: 'twinCrown',   name: '双星加冕', type: 'skill',  rarity: 'rare', pool: 'T3', cost: 1, target: 'self', blockBoth: 4, draw: 1, detBoost: 2, allyDetBoost: 2, up: { detBoost: 3, allyDetBoost: 3, retain: true } }),   // v1.9 锻星：保留
};

/* ======================================================================
 * 诅咒（v1.4；char 'curse'、无 pool：不进奖励 / 货架，只由局内事件放进牌组）
 *   unplayable 不能打出（校验拒绝 unplayable）；endInHandHp 己方回合结束时在手：失去 N 生命（不会因此倒下）
 * ====================================================================== */
const CURSES = {
  curse1: def({ id: 'curse1', name: '星蚀低语', type: 'curse', rarity: 'common', char: 'curse', cost: 0, target: 'none', art: 'curse', fx: 'cast', unplayable: true, endInHandHp: 1 }),
  // 第二幕事件「拂晓会的招募」（卧底）：回合结束在手 → 下回合少抽 1（受少抽下限 4 约束，R5）
  dawnBrand: def({ id: 'dawnBrand', name: '拂晓烙印', type: 'curse', rarity: 'common', char: 'curse', cost: 0, target: 'none', art: 'curse', fx: 'cast', unplayable: true, endInHandClog: 1 }),
  // 第三幕事件「冰魄的低语」：同拂晓烙印（回合结束在手 → 下回合少抽 1，受少抽下限 4 约束）
  chill: def({ id: 'chill', name: '寒噤', type: 'curse', rarity: 'common', char: 'curse', cost: 0, target: 'none', art: 'curse', fx: 'cast', unplayable: true, endInHandClog: 1 }),
};

/* ======================================================================
 * 状态牌（第三幕起，design/第三幕_v1.md §3 R5；char 'status'、token：不进奖励 / 货架 / 星录，只由敌人在战斗里塞进弃牌堆，打完即散）
 *   endInHandExhaust 己方回合结束时在手：消耗（不进弃牌堆）。塞牌走 engine addStatusCard（每人每个敌方回合 ≤ 1 张，超出改 3 伤害）。
 *   都能被拂除（purge 认 type 'status'）。少抽下限 4 按非状态牌计（engine startTurn）。
 * ====================================================================== */
const STATUS = {
  frostbite: def({ id: 'frostbite', name: '冻僵', type: 'status', rarity: 'common', char: 'status', token: true, cost: 1, target: 'self', art: 'curse', fx: 'cast', exhaust: true, endInHandExhaust: true }),
  dazzle:    def({ id: 'dazzle',    name: '炫目', type: 'status', rarity: 'common', char: 'status', token: true, cost: 0, target: 'none', art: 'curse', fx: 'cast', unplayable: true, endInHandExhaust: true }),
  echoCard:  def({ id: 'echoCard',  name: '回声', type: 'status', rarity: 'common', char: 'status', token: true, cost: 0, target: 'self', art: 'curse', fx: 'cast', exhaust: true, blockAlly: 3, endInHandHp: 1 }),
};

/* ======================================================================
 * 本局临时牌（第二幕事件「灯烬雨」放进牌组，打完 5 场战斗离开；通用色、无 pool：不进奖励 / 货架）
 * ====================================================================== */
const EVENT_CARDS = {
  emberSpark: def({ id: 'emberSpark', name: '灯烬', type: 'skill', rarity: 'common', char: 'colorless', eventOnly: true, cost: 0, target: 'self', art: 'defend', fx: 'cast', draw: 1, exhaust: true }),
};

/* ======================================================================
 * 终幕（终幕首领规则程序岗 2026-11-21；追加在表尾，前三幕的卡表顺序逐位不变）
 *   pastEcho   状态牌「旧日回响」：纬·维迦的「回忆」两人各塞 1 张（写法同回声 echoCard）：0 费、消耗、打出抽 1；回合结束仍在手中失去 1 生命（不致死）
 *   chubiAssist 衍生牌「啾比的助攻」：遗物老啾的齿轮每场开始放进手牌；0 费、抽 1、消耗；token：不进奖励 / 货架 / 星录
 * ====================================================================== */
const ACT4_CARDS = {
  pastEcho:    def({ id: 'pastEcho',    name: '旧日回响',   type: 'status', rarity: 'common', char: 'status', token: true, cost: 0, target: 'self', art: 'curse', fx: 'cast', exhaust: true, draw: 1, endInHandHp: 1 }),
  chubiAssist: def({ id: 'chubiAssist', name: '啾比的助攻', type: 'skill',  rarity: 'common', char: 'token', token: true, cost: 0, target: 'self', art: 'defend', fx: 'cast', draw: 1, exhaust: true }),
};

export const CARDS = Object.freeze({ ...STARTERS, ...rinCards(def), ...LUTIA, ...GUNNER, ...NOVA, ...COLORLESS, ...DUO, ...TOKENS, ...CURSES, ...STATUS, ...EVENT_CARDS, ...ACT4_CARDS });

/** 升级版（合并 up 覆盖后的完整定义；文案、结算都读它）。键 = 卡 id。 */
export const CARDS_UP = Object.freeze(Object.fromEntries(Object.entries(CARDS).map(([k, c]) => {
  if (!c.up) return [k, c];
  const m = { ...c, ...c.up, upgraded: true };
  delete m.up;
  m.kw = deriveKw(m);
  m.linked = isLinked(m);
  return [k, FREEZE_DEEP(m)];
})));

/** v1.1 统一起始牌组 S0（两人相同：4 打击 + 3 防御 + 护星 + 星落斩 + 定位射击）。战斗原型的默认牌组与模拟 / 单测基线仍用它；
 *  v1.2 三人差异化起始牌组见 data/characters.js（CHARACTERS[*].deck），局内流程用 starterConfig()。 */
const S0 = Object.freeze(['strike', 'strike', 'strike', 'strike', 'defend', 'defend', 'defend', 'guardStar', 'starMark', 'pinShot']);
export const STARTER_DECK = Object.freeze({ p1: S0, p2: S0 });

/** 原型默认的角色名（p1 = 露缇亚，p2 = 诺瓦）。局内流程按选角用 CHARACTERS[*].name，经 BattleConfig.names 传入。 */
export const PLAYER_NAMES = Object.freeze({ p1: '露缇亚', p2: '诺瓦' });
