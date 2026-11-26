/* 全局规则参数（数值框架 v1 §3；原 tools/sim/engine.mjs 的 RULES 搬到这里，模拟改为从这里导入）。
 * 本场生效的是 state.rules = RULES + config.rules 覆盖后的完整副本（load 后能接着跑）。
 * 数值归数值岗；原型开发期间由 core 岗位代改（契约 §3）。 */

export const RULES = Object.freeze({
  energy: 3, handDraw: 5, maxHp: 75,
  handMax: 10,      // 手牌上限：满 10 张停止抽牌（牌留在抽牌堆，不洗牌、不耗随机数）
  downMult: 0.7,    // 一人倒地后，敌方攻击数值 ×0.7（倒地不雪崩，红线 8）
  // 偏硬核基础难度（制作人 2026-11-20）：主体敌人生命倍率，部件不乘。
  // 1.2 → 1.4（闭环 v1.2 重标，2026-11-20 规则核心岗）：v1.2 地图只有普通战 4.5 + 精英 1.0、战后 20% 复活、三人起始牌与起始遗物后，
  // `tools/sim/run.mjs --act --loop` 在 1.2 时激进配合 / 不配合 / 中点 = 98% / 85% / 92%；1.4 时 78–81% / 55–56% / 67–68%（两个种子，N = 150），
  // 对上第一幕 ≈ 70% 与 U7（配合 80–88%、不配合 50–60%）。只动这一个全局旋钮（数值框架：进阶只改此系数）。
  hpMult: 1.4,
  // CORE_REV 29：按幕、按档的生命系数（N=300 模拟链标定对准 70 / 60 / 55 / 80 目标带）。生成与转阶段 round(基础 × hpMult × 系数)，部件不乘。
  // 打断阈值仍除以同一个系数，回到乘倍率之前的生命。同档里不能共用系数的身体写在 enemyHpCoef（守卫与经纬都是首领档；第二幕三首领拉平）。
  actTierHp: Object.freeze({
    1: Object.freeze({ normal: 1.24, elite: 1.38, boss: 1.42 }),
    2: Object.freeze({ normal: 1.50, elite: 1.80, boss: 1.92 }),
    3: Object.freeze({ normal: 1.58, elite: 1.72, boss: 1.76 }),
    4: Object.freeze({ normal: 1.58, elite: 1.54, boss: 1.88, guard: 1.54 }),
  }),
  enemyHpCoef: Object.freeze({
    hengSun: 1.88, hengMoon: 1.88, hengUnion: 1.88,
    huanmu: 1.78, qiandeng: 2.12,
    loomGuard: 1.54, starTide: 1.54, shuttleLord: 1.54,
  }),
  // 星魂（制作人 2026-11-20 采纳）：每回合一次星魂之助（护佑 3 格挡 / 星引 抽 1 / 星印 刻 1）；搭档花 2 能量唤醒，回 20% 最大生命，每场 1 次
  soulBlock: 3, soulDraw: 1, soulMark: 1,
  reviveCost: 2, reviveHpPct: 0.2,
  // 单回合单人受伤上限（格挡前），红线 2：min(k × EB, p × 最大生命)；模拟统计超限用
  caps: Object.freeze({ normal: 14, elite: 18, boss: 20 }),
  chargedCaps: Object.freeze({ normal: 14, elite: 22, boss: 26 }),
  // 第二幕起按幕取（数值框架 §8.3；engine.capsOf(R, act, charged)，--check 同一口径）。第一幕仍是上面的 caps / chargedCaps。
  actCaps: Object.freeze({ 2: Object.freeze({ normal: 14, elite: 18, boss: 20 }), 3: Object.freeze({ normal: 17, elite: 24, boss: 28 }), 4: Object.freeze({ normal: 17, elite: 24, boss: 28 }) }),
  actChargedCaps: Object.freeze({ 2: Object.freeze({ normal: 14, elite: 22, boss: 26 }), 3: Object.freeze({ normal: 17, elite: 28, boss: 36 }), 4: Object.freeze({ normal: 17, elite: 28, boss: 36 }) }),
  // 星痕对拍（数值框架 §3.4①）
  markCap: 6,       // 每个目标、每种颜色最多 6 层
  detPerTurn: 4,    // 每个目标每个玩家回合最多被引爆 4 次
  echo: 1,          // 引爆后留下 1 层引爆者颜色（回响）
  // 伏星（数值框架 §3.4②）：每人 2 个位（= layout.js TRAP.dx 的长度，改位数要连坐标一起改）；没触发保留 1 个敌方回合
  trapSlots: 2, trapKeep: 1,
  // 灼烧（卡池_火枪少女 P14 / Q9 A）：敌人状态，不分颜色，每敌最多 6 层；两人都准备后按生成顺序结算（无视格挡、不是攻击），
  // 有任一色星痕则保层，否则向下减半；随后才是星痕减半 → 余烬星火 → 敌人出手
  burnCap: 6,
  // 转轮（装填 / 射出，Q10 A）：每人 0–6 发，溢出舍弃无惩罚，跨回合保留，战斗结束清空
  ammoCap: 6,
  // 输送（P3，Q3 ②）：每名接收方每回合最多从搭档的牌 / 伏星 / 个人遗物收 1 能量、2 张额外抽牌；共鸣遗物不计
  recvEnergyCap: 1, recvDrawCap: 2,
  // 少抽下限（P12）：少抽不会让一回合抽到少于 4 张
  drawFloor: 4,
  // 【仅模拟】不配合对照组（两人不刻印、不引爆）；回合上限（0 = 不限；到达后 phase = 'timeout'）；超限回合的出手记录；
  // revealBoth：静态检查（--check）把"凝视：？"按同时打两人计入上限（照常掷一次随机数，随机流不变；数值框架 §4.4 R1′）
  noCoop: false, maxTurns: 0, trace: false, revealBoth: false,
  // 合体技伤害比例按幕取（首领当前阶段最大生命 × 比例，向下取整；数值框架 §3.4⑤ ≤ 25%）。首领定义里写了 combo.pct 才覆盖。
  comboPct: Object.freeze({ 1: 0.22, 2: 0.22, 3: 0.22, 4: 0.25 }),
  // 第几个连星解锁合体技，按幕取（首领星位盘写了 comboAt 才覆盖）。第二幕 2 → 3（星位盘岗 2026-11-21：第二幕随机轮换配合组合体技发动率 90–95%、
  // 配合差 42；比例 22% → 15% / 10% 只平移两组、发动率不动，改解锁数后发动率 50–85%、差 37，见 design/星座与合体技_v1.md §3.3）
  comboAt: Object.freeze({ 1: 2, 2: 3, 3: 2, 4: 2 }),
  // v1.8 合体技（卡牌与数值岗 2026-11-22，design/合体技_v18.html；只对"有星位盘且配了合体技"的首领生效）：
  //   ward 星障：开盘时首领受到的伤害 −pct%（合体技本身不减）；每成立一个连星 −step%（不低于 min）。
  //        合体技解锁后可以攒着：最多保留 hold 个敌方回合（第 hold + 1 个敌方回合开始时星光散去，要再连 1 个连星）；攒着的每个敌方回合首领重聚星障 +regrow%（不超过 pct）。
  //        lean：本场连星里两种颜色的星数相差 ≥ lean 时，合体技换成那一方的招式（comboLean），否则是均衡的「双星合击」。
  //   comboKinds：mul = 伤害倍率（× 幕比例 comboPct）；daze = 打断（首领本回合的招式作废、循环跳过它）；weak / vuln = 虚弱 / 易伤层数。三种都会击碎星障。
  //   comboLean：座位 → 偏向那一方时的招式（缺省 1P 星锁、2P 焚星；run_api.battleConfig 按角色改写：露缇亚 = 星锁、菲尔 = 焚星）
  ward: Object.freeze({ pct: 30, step: 10, min: 10, regrow: 10, hold: 3, lean: 2 }),
  comboKinds: Object.freeze({
    rimeSeal: Object.freeze({ name: '霜封', mul: 0.75 }),
    iceFire: Object.freeze({ name: '冰火交织', mul: 1.25 }),
    duo:   Object.freeze({ name: '双星合击', mul: 1.25 }),
    lock:  Object.freeze({ name: '星锁', mul: 0.75, daze: 1, weak: 2 }),
    burst: Object.freeze({ name: '焚星', mul: 0.75, vuln: 3 }),
  }),
  // v1.8 独奏引爆：引爆牌打在没有搭档星痕、但有你自己星痕的目标上 → 按你自己的星痕层数 × pct%（向上取整）兑现，不消耗、不计引爆次数、不留回响、不算"引爆搭档"。
  //   每个构筑自己就能转起来；引爆搭档的星痕（满层数 + 回响 + 呼应类加成）是配合的额外收益。pct = 0 关掉（旧口径）
  selfDet: Object.freeze({ pct: 50 }),
  forgeDetPer: 1,
  // 【仅模拟】indie：各玩各的对照组——谁都不引爆搭档的星痕（只能独奏引爆自己的）、不留引信；刻印、灼烧、易伤 / 虚弱等对敌人的状态照常互相受益
  indie: false,
  // v1.8 迎击（菲尔的非格挡防御）：敌人对你出手时对冲 1 发，造成 interceptDmg（受力量影响）并让这一击对你的伤害减少同样的数；破限「星陨连斩 / 连爆引信」引爆次数上限本场至多 +detCapMax
  interceptDmg: 5, detCapMax: 2,
  // v1.9 压力检定：狂暴（检定失败后果之一）每层让这名敌人之后的检定招打断值 + 当前阶段生命 × rageStep
  rageStep: 0.05,
  // v1.8 打断口径：✦ 蓄力招（charged / breakAt / halveIfShieldBroken / halveIfBothHit）在它是当前意图的那个玩家回合里，累计受到 ≥ 阈值的攻击 / 引爆 / 反击 / 伏星伤害（被格挡的也算）就被打断：
  //   这一招作废、敌人失衡（不出手，循环前进一步）。阈值 = 招式写的 breakAt，没写的 = 当前阶段最大生命 × chargeBreak[档]（向上取整）
  chargeBreak: Object.freeze({ normal: 0.6, elite: 0.15, boss: 0.2 }),   // v1.9：按乘本幕生命倍率之前的生命算（engine.breakAtOf）；首领 20% / 精英 15% ≈ 升级后牌组检定回合伤害的中位（v1.8 是实际生命的 25% / 40%：首领几乎打不断、精英打不断）
  comboLean: Object.freeze({ p1: 'lock', p2: 'burst' }),
  charLean: Object.freeze({ lutia: 'lock', gunner: 'burst', rin: 'rimeSeal' }),
  // 凛专属 · 霜剑鞘（单槽霜鞘，三大流派通用联动）
  sheath: Object.freeze({
    maxCharge: 2,          // 霜剑鞘上限 2 层鞘霜
    armorHitCharge: 1,     // 敌方回合霜铠抵消攻击 +1（与搭档引爆共限每轮最多 +1）
    partnerDetCharge: 1,   // 搭档引爆凛的星痕 +1（与霜铠抵消共限每轮最多 +1）
    unsheathFrost: 1,      // 拔鞘单目标额外冻伤 = 当前鞘霜（最多 2；全体牌每个存活敌人只加 1）
    endArmor: 1,           // 鞘中存牌时己方回合结束 +1 霜铠
  }),
  // 【仅模拟】noConst：不开首领星座盘（tools/sim --approx 用旧的"星座近似"做前后对比）
  noConst: false,
});

/** 这一只的生命系数：具名身体优先，其次本幕本档，再其次旧存档的 actHp，最后 1。 */
export function hpCoefOf(rules, act, tier, key) {
  if (!rules) return 1;
  const named = rules.enemyHpCoef && key && rules.enemyHpCoef[key];
  if (named) return named;
  const table = rules.actTierHp && rules.actTierHp[act || 1];
  const t = tier || 'normal';
  if (table && table[t] != null) return table[t];
  if (rules.actHp && rules.actHp[act || 1] != null) return rules.actHp[act || 1];
  return 1;
}

/** RULES + 覆盖 → 纯 JSON 的完整副本（嵌套对象也复制）。 */
export function mergeRules(over) {
  const r = JSON.parse(JSON.stringify(RULES));
  if (over) for (const k in over) r[k] = over[k] && typeof over[k] === 'object' ? JSON.parse(JSON.stringify(over[k])) : over[k];
  return r;
}
