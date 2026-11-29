/* 遗物数据（规则单一来源；文案由 selectors.relicView 从效果字段生成）。
 * v1.3（规则核心岗 2026-11-20）：第一幕闭环会出现的遗物全部进 core 并在战斗里生效——
 *   三人起始 3 件、星匣 / 商店池 19 件（卡池与构筑 §4 的 16 件 + 火枪少女 3 件）、首领 5 件、开局物资 3 件、事件遗物 1 件。
 *   局内层（src/run/core_adapter.js）按名字把设计表补位换成这里的 id，BattleConfig.relics 只带这里的 id。
 * 品级复用卡牌的 RARITY（起始遗物 = common + starter；"起始""首领""物资""事件"是来源 source，不是品级）。
 * 字段：
 *   id name rarity starter char（归属角色）shared（共鸣遗物：对两人同时生效，BattleConfig.relics.shared）
 *   source 'start' | 'pool'（星匣 / 商店 / 事件随机）| 'boss'（首领遗物池）| 'supply'（开局物资）| 'event'（事件固定给）
 *   onlyWith 只在队伍里有该角色时进池（双焰之誓：灼烧是火枪少女的角色词）
 * 效果字段（engine 在对应时机读；每场计数放 player.bc / state.rc，回合计数放 player.tc，己方回合开始清零）：
 *   —— 起始 / 火枪少女 ——
 *   startMarkAll  每场战斗开始时，对所有敌人刻印 N（你的颜色）
 *   startArmor    每场战斗第一回合获得 N 层霜铠
 *   startFrostAll 每场战斗开始时，对所有敌人施加 N 层冻伤
 *   firstAttack   {dmg, mark}  每场你打出的第一张攻击牌：第一段伤害 +dmg，结算后对目标额外刻印 mark
 *   firstDetEnergy 每场你第一次引爆时，获得 N 能量（自己的，不算输送）
 *   startLoad     每场战斗开始时装填 N
 *   firstFireMark 每场你第一次射出时，对主目标（全体射出则生命最高的敌人）刻印 N
 *   firstEchoLoad 每场搭档第一次引爆你的星痕时，装填 N
 *   burnPlusIfPartnerMark {n, cap}  你施加灼烧时，若目标有负面（v1.8 统一负面：任意颜色星痕 / 灼烧 / 易伤 / 虚弱；字段名沿用旧名），灼烧 +n（每回合最多 cap 次）
 *   linkFirstBurn 每回合在搭档结算过攻击牌之后，你打出的第一张攻击牌对其目标额外灼烧 N
 *   —— 个人（星匣 / 商店）——
 *   endNoBlockAlly   你的回合结束时，若你没有格挡，搭档获得 N 格挡（浮岩护符）
 *   freeTraps        每场你盖下的前 N 张伏星不耗能量（牧风人风铃）
 *   firstTurnDrawBoth 每场第 1 回合，你和搭档各多抽 N（牧风人羽饰；搭档那份计入输送上限）
 *   sporeWeak {start, echo}  开场生命最高的敌人虚弱 start；搭档第一次引爆你的星痕时，它再虚弱 echo（荧光菌囊）
 *   echoPlus {n, cap}  每场你的前 cap 张引爆牌，回响 +n（回响音叉；按牌计，P8）
 *   evenTurnEcho {energy, draw}  第 2、4、6…个己方回合开始时，若上个己方回合搭档引爆过你的星痕，你得能量与抽牌（星尘沙漏）
 *   firstBlockPlus   每回合你第一次获得格挡时（含搭档给的），额外 +N（晶簇护腕）
 *   bigMarkDraw {min, draw}  每回合你第一次单次刻印 ≥ min 层时，抽 draw（星芒戒指；敌方回合里触发则下回合多抽）
 *   thirdAttackMarkAll 每回合你打出第 3 张攻击牌时，所有敌人各刻印 N（星辉碎片；重放不算）
 *   aoeDetEach       规则改写：你的全体引爆对每个敌人各算 1 次"引爆"（每张牌最多 N 次；织星者棱镜）
 *   lastHitDet       规则改写：你的多段攻击最后一段改为引爆：目标有搭档星痕时消耗它们，每层 +N（算一次引爆，留回响；坠星剑穗）
 *   —— 共鸣（两人；整场计数在 state.rc）——
 *   detOwnerBlock {block, cap}  每场前 cap 张引爆牌：被引爆星痕的主人获得 block 格挡（双月吊坠）
 *   startBlockBoth / downBlock / reviveDiscount   第 1 回合两人各 N 格挡；一人倒下时另一人 +N；唤醒费用 −N（同心绳结）
 *   coverBlock       每回合一名角色第一次把伏星盖在搭档身前时，被盖的一方 +N 格挡（两人各自计次；护星徽记）
 *   bothDetBlock     己方回合结束时，若本回合两人都引爆过，两人各 +N 格挡（共鸣星核）
 *   startCharm       每场开局两人身前各出现一枚衍生伏星（cards.js TOKENS；虫洞罗盘）
 *   firstDetDrawBoth 每场第一次有人引爆时，两人各抽 N（双星信标，开局物资）
 *   firstSingleBlock 每场第一次有人被单体攻击点名时，另一人 +N 格挡（风铃兽的羽铃，事件）
 *   —— 首领（规则改写）——
 *   energyPlus       每回合 +N 能量（伊瑟之心）；noRest / wormholeHeal 是局内代价（营地不能休憩、穿越虫洞只回 50% 已损失生命，局内流程读）
 *   noDecay / ownMarkCap   你的星痕不减半；你的星痕每色上限 N（恒星余烬）
 *   partnerOnly / trapReturn   你只能把伏星盖在搭档身前；你盖的伏星被触发后回到你的手牌（每回合 N 张，兜底翻开的不回；双生星位 v1.3）
 *   halfDet          你的引爆只消耗一半的搭档星痕（向上取整），按消耗的层数兑现（半月棱镜）
 *   keepHand / drawMinus   回合结束时自动保留手里费用最高的至多 N 张；每回合少抽 N（不低于 4）（星盘守望 v1.3）
 *   —— 开局物资（个人）——
 *   firstTurnBlock / firstTurnEnergy   每场第 1 回合获得 N 格挡 / N 能量（应急护盾核 / 星辉储能瓶）
 *   —— v1.4 新增（卡牌与数值岗 2026-11-21；数值依据见 design/卡池与构筑_v1.md §4 v1.4 表）——
 *   bigDetPlus {min, per}   每回合你第一次引爆 ≥ min 层时，这次引爆每层再 +per（破晓剑镡，露缇亚）
 *   bigFireAlly {min, block, mark}   你一次射出 ≥ min 发时：搭档获得 发数 × block 格挡；单体射出时目标再刻印 mark（满膛誓约，菲尔）
 *   bigDetBoth {min, draw, block}    共鸣：每个己方回合第一次有人引爆 ≥ min 层搭档星痕时，两人各抽 draw、各 +block 格挡（双星和弦）
 *   mirrorEcho       共鸣·规则改写：每个己方回合第一次有人引爆搭档星痕时，回响层数 = 被引爆的层数（上限照常；双子星轨）
 *   flipAllyDraw {draw, cap}   你盖的伏星翻开时（含兜底），搭档下次抽牌多抽 draw（每回合 1 次，每场 cap 次；牧风人的信笛，事件）
 *   turnBoth {turn, energy, draw}   共鸣：每场第 turn 个己方回合开始时，两人各 +energy 能量、抽 draw（不计输送；潮汐月石，事件）
 *   atlasTop {draw}  开战时把你抽牌堆里费用最高的一张联动牌放到顶上（不耗随机数），第 1 回合多抽 draw（星图拓本，商店）
 *   shopDiscount     局内字段：商店价格 × (1 − N)（含删卡），战斗里无效果，由局内流程读（织星者会员证，商店；折扣数归玩法系统岗）
 *   —— 第三幕（玩法系统 2026-11-21）——
 *   fromAct N        第 N 幕起才进星匣 / 商店 / 首领池（relicAllowed 的 opts.act，缺省按第一幕）
 *   statusWarm {draw, block}  每场你第一次被塞状态牌时抽 draw、获得 block 格挡（霜港的暖炉）
 *   dualKeep N       共鸣：星痕减半前敌人身上两色都有 → 两色各至少留 N 层（暗星罗盘）
 *   blockedPlus N    你的攻击牌第一个"有格挡"的目标，第一段 +N（每张牌 1 次；冰棱护符）
 *   blockShare       共鸣·规则改写：每个敌方回合一次，被攻击且格挡不足时，搭档剩余格挡的一半（向下取整）补上缺口（同温层）
 *   starDust         首领战星位盘：每场你点亮的第一颗星额外点亮一颗相邻星位（维迦的星屑；constellation.js 读）
 *   revealAid {block, draw}   共鸣："凝视：？"揭晓时没被打的那一位获得格挡、抽牌（澜的贝灯）
 *   firstTurnBlockBoth N  每场第 1 回合你和搭档各获得 N 格挡（临时增益「两颗星的画」；source 'temp' 不进任何池）
 *   noTrapT1         每场第 1 回合你不能盖伏星（缄之心的代价；校验拒绝 setTrap）
 *   trapStay N       每场前 N 次：你盖的伏星被触发（不含兜底）后留在原位，再保留一个敌方回合，可再触发一次（冻结时刻）
 *   constKeep N      首领战星位盘：点亮的星多保留 N 个敌方回合（霜裔的星图；constellation.js 读，两人都带取大）
 *   removeFixed N    局内字段：你在商店删卡的价格固定 N，不随次数上涨（霜裔的冰镐；shop.js 读）
 *   source 新值 'shop'：商店专属，只由 relicPoolIds(chars, {shop: true}) 给出，不进星匣 / 事件随机池
 *   —— 终幕（fromAct 4；终幕首领规则程序岗 2026-11-21，design/终幕_v1.md §5.1；追加在表尾，前三幕的池子逐位不变）——
 *   downAid {pct, draw}   共鸣：每场一次，一人倒下时另一人立即获得自己最大生命 pct 的格挡并抽 draw（双股星丝；engine.goDown）
 *   fallbackX2       你盖在搭档身前的伏星兜底效果翻倍（织星者的梭；engine.flipTrap）
 *   centerLit        共鸣：首领战星位盘开盘时中心星位已点亮为两人中生命较低者的颜色（经纬罗盘；constellation.openBoard）
 *   battleCard id    每场开始把一张该衍生牌放进你的手牌（老啾的齿轮 → 啾比的助攻；engine.firstTurnRelics）
 *   phaseBlockBoth N 共鸣：首领战每个阶段开始时两人各 +N 格挡（星径终点的信标；含守关两段与经纬三段；engine.phaseBeacon）
 *   constPrelit N    临时增益（source 'temp'）：首领战星位盘开盘时持有者颜色预先点亮 N 颗外圈星位（星图碎屑）
 *   noLoner          临时增益（source 'temp'）：维迦的独行者对两人都不生效（霍克的口信；engine.lonerOn）
 *   —— v1.7 构筑成长（卡牌与数值岗 2026-11-21）——
 *   markCapPlus / burnCapPlus / ammoCapPlus   破限：你的星痕上限 / 灼烧上限（所有敌人）/ 你的转轮上限 +N（engine.markCapOf / burnCapOf / ammoCapOf；能力牌同字段）
 *   markSpill / burnSpill / loadSpill         满溢：超出上限的每层（每发）改为 N 点直接伤害（engine.spillRate；能力牌同字段，牌上的 spill 只管那张牌） */
const R = (o) => {
  const r = { starter: false, shared: false, char: null, onlyWith: null, source: 'pool', ...o };
  for (const k in r) if (r[k] && typeof r[k] === 'object') Object.freeze(r[k]);
  return Object.freeze(r);
};

export const RELICS = Object.freeze({
  // —— 起始 ——
  sealRing: R({ id: 'sealRing', name: '封星环', rarity: 'common', starter: true, source: 'start', char: 'rin', startArmor: 2, startFrostAll: 1 }),
  frostPendant: R({ id: 'frostPendant', name: '霜晶坠', rarity: 'common', char: 'rin', firstFreeze: 1, freezeDraw: 2, iceText: '每场首次冻结敌人时抽 2 张，获得 1 能量。' }),
  stillTassel: R({ id: 'stillTassel', name: '静水剑穗', rarity: 'uncommon', char: 'rin', bankEdge: 2, edgeBankMax: 4, energyStep: 1, iceText: '开战凝锋 2。回合结束每剩 1 能量，凝锋 2，至多 4。' }),
  rimeEdge: R({ id: 'rimeEdge', name: '凛冽剑铭', rarity: 'uncommon', char: 'rin', shatterBonus: 2, shatterEdge: 1, iceText: '你的碎冰每层冻伤额外 +2 伤害，每次触发碎冰后获得 1 层凝锋。' }),
  frostMantle: R({ id: 'frostMantle', name: '寒晶护肩', rarity: 'common', char: 'rin', armorReflectDmg: 4, armorReflectCap: 2, iceText: '你的霜铠抵消敌人攻击伤害时，对攻击者造成 4 伤害（每回合至多 2 次）。' }),
  rimeStars: R({ id: 'rimeStars', name: '霜星同辉', rarity: 'uncommon', fromAct: 2, shared: true, party: ['rin', 'lutia'], rimeStars: true, iceText: '敌人同时有任意星痕与冻伤时，两者均不减半。' }),
  sharedEmberFrost: R({ id: 'sharedEmberFrost', name: '同心炉霜', rarity: 'rare', shared: true, party: ['rin', 'gunner'], bond: true, shareIceFire: true, iceText: '按冻伤或灼烧层数计算时，两者合计。消耗层数时一同消耗。' }),
  rimePromise: R({ id: 'rimePromise', name: '融雪之约', rarity: 'uncommon', shared: true, party: ['rin', 'gunner'], bond: true, melt: 4, iceText: '灼烧结算时每对冰火额外造成 4 伤害并相互消耗。' }),
  starHairpin:  R({ id: 'starHairpin',  name: '星形发饰', rarity: 'common', starter: true, source: 'start', char: 'lutia', startMarkAll: 2 }),
  brassAstrolabe: R({ id: 'brassAstrolabe', name: '黄铜星盘', rarity: 'common', starter: true, source: 'start', char: 'nova', firstDetEnergy: 1 }),
  tracerWheel:  R({ id: 'tracerWheel',  name: '曳光转轮', rarity: 'common', starter: true, source: 'start', char: 'gunner', startLoad: 2, firstFireMark: 2 }),
  // —— 火枪少女池 ——
  spareMag:     R({ id: 'spareMag',     name: '备用弹匣', rarity: 'common', char: 'gunner', startLoad: 2, firstEchoLoad: 1 }),   // 11.27 #1：开场装填 3 → 2，防止开局直接爆溢伤
  flameHairpin: R({ id: 'flameHairpin', name: '焰心发饰', rarity: 'uncommon', char: 'gunner', burnPlusIfPartnerMark: { n: 2, cap: 3 } }),   // v1.7：+1 → +2（盘点几乎没用）
  twinFlameOath: R({ id: 'twinFlameOath', name: '双焰之誓', rarity: 'uncommon', shared: true, onlyWith: 'gunner', linkFirstBurn: 2 }),   // v1.4：3 → 2（实测每场 −10 血 −1.3 回合，超罕见共鸣区间）
  fullChamber:  R({ id: 'fullChamber',  name: '满膛誓约', rarity: 'uncommon', char: 'gunner', bigFireAlly: { min: 3, block: 2, mark: 2 } }),   // v1.4 G2：打空转轮护住搭档、留一颗球
  // —— 露缇亚池（v1.4：原来没有任何露缇亚专属的池内遗物）——
  dawnHilt:     R({ id: 'dawnHilt',     name: '破晓剑镡', rarity: 'uncommon', char: 'lutia', bigDetPlus: { min: 3, per: 2 } }),   // v1.4 L3：搭档攒够 3 层，我来一刀；v1.6（第三幕配合差收敛，终幕关卡岗 2026-11-21）：每层 +4 → +2
  // —— 星匣 / 商店池（卡池与构筑 §4）：普通 ——
  floatAmulet:  R({ id: 'floatAmulet',  name: '浮岩护符',   rarity: 'common', endNoBlockAlly: 3 }),   // v1.4：4 → 3（实测每场 −13 血，超普通区间）
  windBell:     R({ id: 'windBell',     name: '牧风人风铃', rarity: 'common', freeTraps: 2 }),
  windFeather:  R({ id: 'windFeather',  name: '牧风人羽饰', rarity: 'common', firstTurnDrawBoth: 1 }),
  sporeSac:     R({ id: 'sporeSac',     name: '荧光菌囊',   rarity: 'common', sporeWeak: { start: 2, echo: 2 } }),
  echoFork:     R({ id: 'echoFork',     name: '回响音叉',   rarity: 'common', echoPlus: { n: 1, cap: 2 } }),   // v1.6：前 3 张 → 前 2 张
  twinMoon:     R({ id: 'twinMoon',     name: '双月吊坠',   rarity: 'common', shared: true, detOwnerBlock: { block: 3, cap: 2 } }),   // v1.6：4 格挡 × 3 次 → 3 × 2   // v1.4：5 → 4（中段牌组实测每场 −9 血，普通共鸣里最高）
  heartKnot:    R({ id: 'heartKnot',    name: '同心绳结',   rarity: 'common', shared: true, startBlockBoth: 5, downBlock: 12, reviveDiscount: 1 }),
  // —— 罕见 ——
  hourglass:    R({ id: 'hourglass',    name: '星尘沙漏',   rarity: 'uncommon', evenTurnDraw: 1, evenTurnEcho: { energy: 0, draw: 1 } }),   // v1.6：只有配合才吃得到的 +1 能量 + 抽 1 → 单打也有的抽 1 + 配合时再抽 1（联动遗物也要有单打兜底）
  crystalBracer: R({ id: 'crystalBracer', name: '晶簇护腕', rarity: 'uncommon', firstBlockPlus: 3 }),
  glintRing:    R({ id: 'glintRing',    name: '星芒戒指',   rarity: 'uncommon', bigMarkDraw: { min: 2, draw: 2 } }),   // v1.7：抽 1 → 2
  starShard:    R({ id: 'starShard',    name: '星辉碎片',   rarity: 'uncommon', firstDetEnergy: 1, firstDetDmg: 6 }),   // 首次引爆时自己 +1 能量，且这一击 +6 伤害
  guardCrest:   R({ id: 'guardCrest',   name: '护星徽记',   rarity: 'uncommon', shared: true, coverBlock: 6 }),
  resonChord:   R({ id: 'resonChord',   name: '双星和弦',   rarity: 'uncommon', shared: true, bigDetBoth: { min: 3, draw: 0, block: 4 } }),   // v1.6：两人各抽 1 去掉（格挡保留）   // v1.4：大爆的那一刻两人都有份
  // —— 稀有 ——
  weaverPrism:  R({ id: 'weaverPrism',  name: '织星者棱镜', rarity: 'rare', detEachAll: true }),   // v1.7 规则改写换成「连锁」：原「全体引爆各算一次」只对少数牌生效（盘点几乎没用）
  fallingTassel: R({ id: 'fallingTassel', name: '坠星剑穗', rarity: 'rare', lastHitDet: 4 }),   // v1.7：每层 3 → 4
  resonCore:    R({ id: 'resonCore',    name: '共鸣星核',   rarity: 'rare', shared: true, bothDetBlock: 4 }),
  wormCompass:  R({ id: 'wormCompass',  name: '虫洞罗盘',   rarity: 'rare', shared: true, startCharm: 'starCharm' }),
  twinOrbit:    R({ id: 'twinOrbit',    name: '双子星轨',   rarity: 'rare', shared: true, mirrorEcho: true }),   // v1.4 规则改写：每回合第一次对拍，回响 = 引爆层数
  // —— 首领（稀有 + source boss；首领战后 4 件按星匣规则各取 1）——
  iseHeart:     R({ id: 'iseHeart',     name: '伊瑟之心',   rarity: 'rare', source: 'boss', energyPlus: 1, noRest: true, wormholeHeal: 0.5 }),
  stellarEmber: R({ id: 'stellarEmber', name: '恒星余烬',   rarity: 'rare', source: 'boss', noDecay: true, ownMarkCap: 4 }),
  twinSlots:    R({ id: 'twinSlots',    name: '双生星位',   rarity: 'rare', source: 'boss', partnerOnly: true, trapReturn: 1, trapReturnFree: true }),   // 11.27 #7 重做：去掉与牧风人风铃重复的 freeTraps，改为触发回手后下回合免费再盖
  halfMoon:     R({ id: 'halfMoon',     name: '半月棱镜',   rarity: 'rare', source: 'boss', halfDet: true, detPer: 2, firstTurnBlock: 4 }),   // v1.7 收带（卡牌与数值岗 2026-11-22）：首回合格挡 8 → 4（首领遗物每人每幕必拿，8 时第二 / 三幕中点 +13 / +25 超带）
  starWatch:    R({ id: 'starWatch',    name: '星盘守望',   rarity: 'rare', source: 'boss', keepHand: 2 }),   // v1.7 收带：保留"去掉少抽"，撤掉每回合第一次格挡 +2（正式链新 loop 种子 1 / 2：连乘 18.6% / 20.7%）
  // —— 开局物资（坠毁的星舟，局内流程 §3.3 事件 0）与事件遗物 ——
  shieldCore:   R({ id: 'shieldCore',   name: '应急护盾核', rarity: 'common', source: 'supply', firstTurnBlock: 8 }),
  energyJar:    R({ id: 'energyJar',    name: '星辉储能瓶', rarity: 'common', source: 'supply', firstTurnEnergy: 1 }),
  beacon:       R({ id: 'beacon',       name: '双星信标',   rarity: 'common', source: 'supply', shared: true, firstDetDrawBoth: 1, firstDetSelfBlock: 4 }),   // 首次引爆双人各抽 1 + 引爆者自己 +4 格挡（避开双月吊坠 detOwnerBlock）
  // —— 着陆物资（source 'supply'，一件一记、不盖掉事件 / 商店 / 大成字段）——
  prismLens:    R({ id: 'prismLens',    name: '折光星镜',   rarity: 'common', source: 'supply', firstAttack: { dmg: 3, mark: 2, capDmg: 3, capMark: 2 } }),
  anchorClip:   R({ id: 'anchorClip',   name: '星锚书签',   rarity: 'common', source: 'supply', freeTraps: 1 }),
  tideWatch:    R({ id: 'tideWatch',    name: '双拍怀表',   rarity: 'common', source: 'supply', turnDraw: { turn: 3, draw: 2 } }),
  voidCloak:    R({ id: 'voidCloak',    name: '空隙披风',   rarity: 'common', source: 'supply', firstTurnBlock: 6 }),
  twinPulse:    R({ id: 'twinPulse',    name: '同频星扣',   rarity: 'common', source: 'supply', shared: true, turnEnergyBoth: { turn: 4, energy: 1 } }),
  // 局外解锁的开局物资（归途星图「星舟货舱」档，src/run/meta.js；局外成长岗 2026-11-21）：只用已有效果字段，不加引擎代码；不进任何随机池（source 'supply'）
  trapKit:      R({ id: 'trapKit',      name: '伏星工具匣', rarity: 'common', source: 'supply', freeTraps: 1, firstTurnBlock: 4 }),   // 设计价值 ≈ 5.6（第 1 张伏星免费 × 盖率 0.8）+ 4.8 ≈ 10 V / 场（同应急护盾核 9.6）
  rescueLine:   R({ id: 'rescueLine',   name: '星舟救生索', rarity: 'common', source: 'supply', shared: true, once: { maxHp: 5 } }),   // v1.7 一次性：两人最大生命各 +5   // 共鸣：3 × 1.2 + 抽 1 × 3.5 × 盖给搭档率 0.7 ≈ 6 V，×1.6 ≈ 10 V / 场
  fawnBell:     R({ id: 'fawnBell',     name: '风铃兽的羽铃', rarity: 'common', source: 'event', shared: true, firstSingleBlock: 4 }),
  // —— 第二幕事件固定给（第二幕_v1 §4 / §5.1；玩法系统 2026-11-21，强度按框架 §3.2：个人普通 8–12 V / 场，共鸣 ×1.6）——
  sorenKey:     R({ id: 'sorenKey',     name: '索伦的发条钥匙', rarity: 'common', source: 'event', shared: true, turnEnergyBoth: { turn: 2, energy: 1 } }),   // 11.27 #7 重做：告别首回合格挡重复，发条上满在第 2 回合两人各 +1 能量
  balanceBadge: R({ id: 'balanceBadge', name: '衡律徽章',   rarity: 'common', source: 'event', shared: true, balanceBlock: { gap: 0.2, block: 4 } }),   // 事件「天秤法庭」：护弱
  twinBeacon:   R({ id: 'twinBeacon',   name: '双塔信灯',   rarity: 'common', source: 'event', shared: true, coverDraw: 2, coverBlock: 4 }),   // 重做：伏星保护搭档抓牌 + 格挡，替换一次性回血
  masterRule:   R({ id: 'masterRule',   name: '师傅的星规', rarity: 'common', source: 'event', firstDetPartnerDraw: { draw: 1, cap: 2 } }),   // 11.27 #7 重做：区别于黄铜星盘，前 2 次引爆让搭档抽 1（不计输送上限）
  // v1.4 事件遗物（玩法系统岗的事件固定给：windFlute「迷路的牧风人孩子」、tideStone「双月潮汐」）
  windFlute:    R({ id: 'windFlute',    name: '牧风人的信笛', rarity: 'common', source: 'event', flipAllyDraw: { draw: 1, cap: 3 } }),   // 重做：伏星翻开给搭档过牌
  tideStone:    R({ id: 'tideStone',    name: '潮汐月石',   rarity: 'common', source: 'event', shared: true, turnBoth: { turn: 3, energy: 1, draw: 1 } }),
  // v1.4 商店专属（共享柜台第 3 格，relicPoolIds(chars, {shop: true})）
  starAtlas:    R({ id: 'starAtlas',    name: '星图拓本',   rarity: 'common', source: 'shop', atlasTop: { draw: 1 } }),   // 重做：联动牌置顶 + 首回合多抽 1
  memberCard:   R({ id: 'memberCard',   name: '织星者会员证', rarity: 'uncommon', source: 'shop', shopDiscount: 0.2 }),
  // —— 第三幕（第三幕_v1 §5.1；玩法系统 2026-11-21）。fromAct：第几幕起才进池（星匣 / 商店 / 首领池按当前幕过滤，relicAllowed opts.act）——
  frostStove:   R({ id: 'frostStove',   name: '霜港的暖炉', rarity: 'common', fromAct: 3, statusWarm: { draw: 2, block: 6 } }),   // 状态牌的软解：每场第一次被塞 → 抽 1、3 格挡
  darkCompass:  R({ id: 'darkCompass',  name: '暗星罗盘',   rarity: 'uncommon', fromAct: 3, shared: true, dualKeep: 1 }),       // 减半前身上两色都有 → 两色各至少留 1 层
  iceCharm:     R({ id: 'iceCharm',     name: '冰棱护符',   rarity: 'uncommon', fromAct: 3, blockedPlus: 3 }),                  // 打有格挡的敌人：每张攻击牌第一段 +3
  isotherm:     R({ id: 'isotherm',     name: '同温层',     rarity: 'rare', fromAct: 3, shared: true, blockShare: true }),      // 规则改写：每个敌方回合一次，搭档剩余格挡的一半补缺口
  vegaDust:     R({ id: 'vegaDust',     name: '维迦的星屑', rarity: 'common', source: 'event', starDust: true }),               // 事件「冰封的星舟舱」：首领战你点亮的第一颗星带出一颗相邻星位（constellation.js）
  lanLamp:      R({ id: 'lanLamp',      name: '澜的贝灯',   rarity: 'common', source: 'event', shared: true, once: { heal: 15 } }),   // v1.7 一次性：两人各回 15 生命   // 事件「暗海垂钓」："？"揭晓时没被打的那位 +4 格挡、抽 1
  frostPick:    R({ id: 'frostPick',    name: '霜裔的冰镐', rarity: 'common', source: 'shop', fromAct: 3, removeFixed: 70 }),   // 商店专属：你的删卡价固定 70（局内流程 shop.js 读）
  // 第三幕事件：「孩子们的画」两人都挑"两颗星" → 双星画片（共鸣）；只一人挑 → 临时增益「两颗星」（source 'temp'：不进任何池，只借给 P.temp 用）
  twinPicture:  R({ id: 'twinPicture',  name: '双星画片',   rarity: 'common', source: 'event', shared: true, linkFirstBonus: 4 }),   // 11.27 #7 重做：区别于首回合格挡重复，每回合两人首次连携攻击第一段 +4 伤害
  starDrawing:  R({ id: 'starDrawing',  name: '两颗星的画', rarity: 'common', source: 'temp', firstTurnBlockBoth: 4 }),
  // 第三幕首领遗物池（第三幕_v1 §5.1；fromAct 3：打完第三幕首领才进池）
  jianHeart:    R({ id: 'jianHeart',    name: '缄之心',     rarity: 'rare', source: 'boss', fromAct: 3, firstTurnEnergy: 2, noTrapT1: true }),
  frozenMoment: R({ id: 'frozenMoment', name: '冻结时刻',   rarity: 'rare', source: 'boss', fromAct: 3, trapStay: 2 }),
  frostAtlas:   R({ id: 'frostAtlas',   name: '霜裔的星图', rarity: 'rare', source: 'boss', fromAct: 3, shared: true, constKeep: 1, constFormBlock: 5 }),   // 11.27 #7 重做：去掉首回合格挡凑数，连星成立时两人各 +5 格挡
  // —— 终幕（终幕_v1 §5.1；fromAct 4）——
  twinThread:   R({ id: 'twinThread',   name: '双股星丝',   rarity: 'rare', fromAct: 4, shared: true, downAid: { pct: 0.2, draw: 2 } }),   // 池 · 共鸣：倒地不雪崩的玩家侧补强
  weaverShuttle: R({ id: 'weaverShuttle', name: '织星者的梭', rarity: 'uncommon', fromAct: 4, once: { upRand: 3 } }),                     // 池 · 个人：伏星向终盘件
  warpCompass:  R({ id: 'warpCompass',  name: '经纬罗盘',   rarity: 'uncommon', fromAct: 4, shared: true, centerLit: true }),            // 池 · 共鸣：首领战件
  oldGear:      R({ id: 'oldGear',      name: '老啾的齿轮', rarity: 'common', source: 'shop', fromAct: 4, battleCard: 'chubiAssist' }),  // 商店专属（遗赠库）· 个人
  pathBeacon:   R({ id: 'pathBeacon',   name: '星径终点的信标', rarity: 'common', source: 'supply', fromAct: 4, shared: true, phaseBlockBoth: 5 }),   // 抵达物资 · 共鸣
  // 终幕回响事件借给 P.temp 的临时增益（source 'temp'：不进任何池）
  vegaShard:    R({ id: 'vegaShard',    name: '星图碎屑',   rarity: 'common', source: 'temp', constPrelit: 1 }),   // 「维迦的信」：首领战星位盘开局你的颜色多亮一颗外圈星位
  hawkWord:     R({ id: 'hawkWord',     name: '霍克的口信', rarity: 'common', source: 'temp', noLoner: true }),   // 「回响·誓约」：维迦的独行者对两人都不生效
  // —— v1.7 构筑成长（卡牌与数值岗 2026-11-21 / 22，design/构筑成长方案_v1.html）：本轮先加了 9 件破限 / 满溢 / 对轴遗物，遗物盘点（relic_audit）里 7 件几乎没用、
  //    只会稀释星匣池，删掉；破限 / 满溢改由「星座加护」（成型时开战自动带上，见下）承担。留下爆燃火种（第二幕起、有菲尔时）与引线星盘（对轴检索）。表尾追加（前面的池子顺序不变）。
  blastSeed:    R({ fromAct: 2, id: 'blastSeed',    name: '爆燃火种', rarity: 'uncommon', char: 'gunner', onlyWith: 'gunner', burnTransfer: true }),   // 11.27 #5/#7：显式标 char:'gunner' 防错分，重做为灼烧遗体转移（区别于焚天炉心/G1满溢）
  // v1.7 对轴（刻印 / 引爆错位）：刻完自动给搭档检索引爆牌
  markTutor:    R({ id: 'markTutor',    name: '引线星盘', rarity: 'uncommon', markTutor: 1 }),
  // v1.8 精简牌组的收益（补强途径）：牌组不超过 max 张时，每场第一回合 +n 能量
  // v1.9 反击破限的极品遗物：反击回合开始不消失（同大成）
  thornCrown:   R({ id: 'thornCrown',   name: '荆棘王冠', rarity: 'rare', char: 'lutia', keepThornsPct: 100 }),
  lightPack:    R({ id: 'lightPack',    name: '轻装星囊', rarity: 'uncommon', thinEnergy: { max: 20, n: 1 } }),   // 每回合你第一次刻印后，搭档手里没有引爆牌 → 他从抽牌堆检索 1 张
  // —— v1.7 星座加护（卡牌与数值岗 2026-11-22）：流派星座点亮 4 颗（成型）/ 6 颗（圆满）时，开战自动带上的加护（source 'cst'：不进任何池、不是战利品，
  //    由 run_api.battleConfig 按牌组现算塞进 BattleConfig.relics；界面在星座盘里写「成型加护」）。字段全部复用遗物字段，引爆每层 detPer、引爆每层再灼烧 detBurnPer 是新加的
  cstR1a: R({ id: 'cstR1a', name: '星座加护·霜蚀', rarity: 'uncommon', source: 'cst', char: 'rin', frostLimit: 2, frostSpill: 1, frostRemnant: 4, iceText: '冻伤上限 +2，满溢每层造成 1 伤害。敌方回合结束减半时，丢掉的层数变成余寒（至多 4），下一张冻伤牌加上一次。冻住造成的减半不进余寒。' }),
  cstR1b: R({ id: 'cstR1b', name: '星座圆满·霜蚀', rarity: 'uncommon', source: 'cst', char: 'rin', freezeEase: 1, iceText: '冻结线降低 1。' }),
  cstR1c: R({ id: 'cstR1c', name: '星座大成·霜蚀', rarity: 'uncommon', source: 'cst', char: 'rin', frostLimit: 2, freezeEase: 1, keepFrost: 1, iceText: '冻伤上限再 +2，冻结线合计降低 2，冻伤不再自然减半。' }),
  cstR2a: R({ id: 'cstR2a', name: '星座加护·凝锋', rarity: 'uncommon', source: 'cst', char: 'rin', edgeLimit: 2, edgeKeep: 2, iceText: '凝锋上限 +2。重斩后留下 2 层凝锋。' }),
  cstR2b: R({ id: 'cstR2b', name: '星座圆满·凝锋', rarity: 'uncommon', source: 'cst', char: 'rin', halfEdge: 1, iceText: '重斩后保留半数凝锋。' }),
  cstR2c: R({ id: 'cstR2c', name: '星座大成·凝锋', rarity: 'uncommon', source: 'cst', char: 'rin', freeHeavy: 1, iceText: '每回合第一次重斩保留全部凝锋。' }),
  cstR3a: R({ id: 'cstR3a', name: '星座加护·霜铠', rarity: 'uncommon', source: 'cst', char: 'rin', armorLimit: 2, armorRemnant: 4, iceText: '霜铠上限 +2。你的回合开始霜铠减少时，丢掉的层数变成余铠（至多 4），下一次你自己获得霜铠时加上。' }),
  cstR3b: R({ id: 'cstR3b', name: '星座圆满·霜铠', rarity: 'uncommon', source: 'cst', char: 'rin', armorBlock: 1, iceText: '每回合霜铠首次抵挡攻击，获得 1 格挡。' }),
  cstR3c: R({ id: 'cstR3c', name: '星座大成·霜铠', rarity: 'uncommon', source: 'cst', char: 'rin', keepArmor: 1, armorFrost: 2, iceText: '霜铠不再自然减少。每回合霜铠首次抵挡攻击，攻击者冻伤 2。' }),
  cstL1a: R({ id: 'cstL1a', name: '星座加护·流星连斩', rarity: 'uncommon', source: 'cst', char: 'lutia', markCapPlus: 3, markSpill: 1 }),
  cstL1b: R({ id: 'cstL1b', name: '星座圆满·流星连斩', rarity: 'rare', source: 'cst', char: 'lutia', markCapPlus: 2, markSpill: 1 }),
  cstL2a: R({ id: 'cstL2a', name: '星座加护·星盾守誓', rarity: 'uncommon', source: 'cst', char: 'lutia', keepBlockPct: 50, keepThornsPct: 50 }),   // v1.9 中成：格挡 / 反击回合开始只减半
  cstL2b: R({ id: 'cstL2b', name: '星座圆满·星盾守誓', rarity: 'rare', source: 'cst', char: 'lutia', firstBlockPlus: 1 }),
  cstL3a: R({ id: 'cstL3a', name: '星座加护·破晓终结', rarity: 'uncommon', source: 'cst', char: 'lutia', detPer: 1 }),
  cstL3b: R({ id: 'cstL3b', name: '星座圆满·破晓终结', rarity: 'rare', source: 'cst', char: 'lutia', detPer: 1 }),
  cstG1a: R({ id: 'cstG1a', name: '星座加护·星火连射', rarity: 'uncommon', source: 'cst', char: 'gunner', burnCapPlus: 3, burnSpill: 1 }),
  cstG1b: R({ id: 'cstG1b', name: '星座圆满·星火连射', rarity: 'rare', source: 'cst', char: 'gunner', burnCapPlus: 2, burnSpill: 1 }),
  cstG2a: R({ id: 'cstG2a', name: '星座加护·转轮满膛', rarity: 'uncommon', source: 'cst', char: 'gunner', ammoCapPlus: 1, loadSpill: 1 }),   // 11.28：全角色满溢统一削弱
  cstG2b: R({ id: 'cstG2b', name: '星座圆满·转轮满膛', rarity: 'rare', source: 'cst', char: 'gunner', startLoad: 1 }),   // 11.27 #1：开局装填 2 → 1
  cstG3a: R({ id: 'cstG3a', name: '星座加护·引爆火', rarity: 'uncommon', source: 'cst', char: 'gunner', detBurnPer: 1 }),
  cstG3b: R({ id: 'cstG3b', name: '星座圆满·引爆火', rarity: 'rare', source: 'cst', char: 'gunner', detPer: 1 }),
  // —— v1.8 星座大成（成型第三档：核心件 ≥ 8、质变件 ≥ 3、破限件 ≥ 1）：大成难凑，凑成了要有质的飞跃 ——
  cstL1c: R({ id: 'cstL1c', name: '星座大成·流星连斩', rarity: 'rare', source: 'cst', char: 'lutia', markCapPlus: 2, markSpill: 1, noDecay: true }),   // 11.28：满溢 1/2/3（原 4/5/8）
  cstL2c: R({ id: 'cstL2c', name: '星座大成·星盾守誓', rarity: 'rare', source: 'cst', char: 'lutia', keepBlockPct: 100, keepThornsPct: 100 }),   // v1.9 大成：格挡 / 反击回合开始不消失（不设上限，靠收割牌和挨打消耗）
  cstL3c: R({ id: 'cstL3c', name: '星座大成·破晓终结', rarity: 'rare', source: 'cst', char: 'lutia', detPer: 2, echoBonus: 1 }),
  cstG1c: R({ id: 'cstG1c', name: '星座大成·星火连射', rarity: 'rare', source: 'cst', char: 'gunner', burnCapPlus: 2, burnSpill: 1, burnNoDecay: true }),   // 11.28：满溢 1/2/3（原 4/5/8）
  cstG2c: R({ id: 'cstG2c', name: '星座大成·转轮满膛', rarity: 'rare', source: 'cst', char: 'gunner', ammoCapPlus: 1, loadSpill: 1, shotReload: 1 }),   // 11.28：大成合计满溢 2（原 4）、上限 +2（总硬顶 8）
  cstG3c: R({ id: 'cstG3c', name: '星座大成·引爆火', rarity: 'rare', source: 'cst', char: 'gunner', detBurnPer: 1, detPer: 1, echoBonus: 1 }),
});

/** 遗物图标（v1.4 卡牌与数值岗）：先借用页面重设计的程序图标键（doc/twin-spire/ui/页面重设计_v1/icons.js，游戏内 src/ui/icons.js）；
 *  同一个键被多件遗物共用的，专属图标需求见 design/本轮调整汇总_v1.4.md「图标需求清单」。界面没接之前一律可退回通用的 'relic'。 */
export const RELIC_ICONS = Object.freeze({
  starHairpin: 'mark', brassAstrolabe: 'det', tracerWheel: 'ammo',
  spareMag: 'load', flameHairpin: 'burn', twinFlameOath: 'burn', fullChamber: 'fire', dawnHilt: 'det',
  floatAmulet: 'block', windBell: 'trap', windFeather: 'draw', sporeSac: 'weak', echoFork: 'echo', twinMoon: 'resonance', heartKnot: 'soul',
  hourglass: 'draw', crystalBracer: 'plating', glintRing: 'engrave', starShard: 'mark', guardCrest: 'trap', resonChord: 'resonance',
  weaverPrism: 'det', fallingTassel: 'det', resonCore: 'resonance', wormCompass: 'trap', twinOrbit: 'echo',
  iseHeart: 'energy', stellarEmber: 'mark', twinSlots: 'trap', halfMoon: 'det', starWatch: 'retain',
  shieldCore: 'block', energyJar: 'energy', beacon: 'draw', fawnBell: 'block',
  prismLens: 'mark', anchorClip: 'trap', tideWatch: 'draw', voidCloak: 'block', twinPulse: 'energy',
  trapKit: 'trap', rescueLine: 'soul',   // 局外解锁的开局物资
  windFlute: 'trap', tideStone: 'energy', starAtlas: 'deck', memberCard: 'coin',
  sorenKey: 'block', balanceBadge: 'block', twinBeacon: 'draw', masterRule: 'energy',   // 第二幕事件（玩法系统 2026-11-21）
  frostStove: 'draw', darkCompass: 'resonance', iceCharm: 'plating', isotherm: 'block', vegaDust: 'mark', lanLamp: 'block', frostPick: 'coin',   // 第三幕
  jianHeart: 'energy', frozenMoment: 'trap', frostAtlas: 'resonance', twinPicture: 'block', starDrawing: 'block',
  twinThread: 'soul', weaverShuttle: 'trap', warpCompass: 'resonance', oldGear: 'hand', pathBeacon: 'block', vegaShard: 'mark', hawkWord: 'link',   // 终幕
  blastSeed: 'burn', markTutor: 'draw', lightPack: 'energy', thornCrown: 'plating',   // v1.7 满溢 / 对轴
  sealRing: 'plating', frostPendant: 'draw', stillTassel: 'energy', rimeEdge: 'det', frostMantle: 'plating', rimeStars: 'resonance', sharedEmberFrost: 'resonance', rimePromise: 'burn',
  cstR1a: 'mark', cstR1b: 'mark', cstR1c: 'mark', cstR2a: 'det', cstR2b: 'det', cstR2c: 'det', cstR3a: 'plating', cstR3b: 'plating', cstR3c: 'plating',
  cstL1a: 'mark', cstL1b: 'mark', cstL2a: 'plating', cstL2b: 'plating', cstL3a: 'det', cstL3b: 'det', cstG1a: 'burn', cstG1b: 'burn', cstG2a: 'ammo', cstG2b: 'load', cstG3a: 'burn', cstG3b: 'det', cstL1c: 'mark', cstL2c: 'plating', cstL3c: 'det', cstG1c: 'burn', cstG2c: 'ammo', cstG3c: 'det',
});
