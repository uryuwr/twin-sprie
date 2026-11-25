/* 进阶（局外难度阶梯，类杀戮尖塔 Ascension）：规则数据的唯一来源。设计：doc/twin-spire/design/局外成长与进阶_v1.md §3。
 * 首次通关后开放进阶 1；在进阶 N 通关 → 开放 N + 1（局外进度 meta.ascMax）。每一级**叠加**前面所有级的修正。
 * 原则：只改全局系数和"选择 / 恢复"的多少，红线 R1–R8 不动（单回合伤害上限、意图透明、成长封顶…）；修正尽量落在双人机制上
 *       （点名、横扫、伏星位、唤醒、星位盘、凝视：？）。数值由模拟链标定（work/meta_v1/asc_chain.mjs，见设计文档 §3.3）。
 *
 * 谁读：
 *   flow.js            newRun（开局诅咒）、battleWon（战后复活比例）、resolveCamp（营地回血）、crossWormhole（过幕回血）、nextFightEnc（简单池场数）、地图精英权重
 *   core_adapter.js    battleConfig → ascBattleRules（敌人生命倍率、伏星位、唤醒费用、合体技解锁数、横扫 / 凝视改写）
 *   tools/sim/loop.mjs runActLoop({asc}) 同一份 ascMods（模拟与游戏口径一致）
 *   界面               选角页的进阶选择、结算、归途星图的进阶页（ASC_LEVELS 的 name / text）
 * 进阶 0 时 ascMods 返回 BASE（全部是现行口径），调用方逐位不变。 */
import { RULES, STRONG } from '../core/index.js';
import { ACTS } from './acts.js';

export const MAX_ASC = 13;

/** 各级的数值（标定见设计文档 §3.3；改这里，文案 ASC_LEVELS 的数字要一起改——单测核对）。 */
export const ASC_VAL = Object.freeze({ hpNormal: 1.05, restPct: 0.25, cotrainPct: 0.08, hpElite: 1.1, wormPct: 0.8, sweepPct: 60, reviveHpPct: 0.15, hpBoss: 1.05, hpBossAct4: 1.35 });   // v1.1：单条诊断（--asc-only）后从 1.08 / 22% / 7% / 10% / 1.08 下调，见设计文档 §3.3。终幕首领用 hpBossAct4 换掉这 5%，不叠乘。
const P = (x) => Math.round(x * 100);
/** 星蚀档的异变节点出现率（亚种分布岗的 ACTS[1].anomaly.pStrong；文案按数据现算） */
const ANOM_P = (() => { const a = ACTS && ACTS[1] && ACTS[1].anomaly; return a ? P(a.pStrong == null ? a.p : a.pStrong) : 100; })();
/** 每一级新加的一条修正（玩家看到的文案；数字从 ASC_VAL / RULES 现算，不手写）。key 仅作标识。 */
export const ASC_LEVELS = Object.freeze([
  { n: 1, key: 'elites', name: '精英更多', text: '地图上的精英更多（每条路线约 +0.3 个）' },
  { n: 2, key: 'hpNormal', name: '普通敌人更硬、更多样', text: `普通战敌人生命 +${P(ASC_VAL.hpNormal - 1)}%；第 2 场起的普通战都混进亚种，困难遭遇 2 只` },
  { n: 3, key: 'hpElite', name: '精英更硬', text: `精英生命 +${P(ASC_VAL.hpElite - 1)}%` },
  { n: 4, key: 'sweep', name: '横扫增多', text: `普通战与精英战：每个敌方回合，一个单体攻击改为横扫两人（每人 ${ASC_VAL.sweepPct}%，不超过单回合上限）` },
  { n: 5, key: 'worm', name: '虫洞颠簸', text: `穿越虫洞不再回满：回复已损失生命的 ${P(ASC_VAL.wormPct)}%` },
  { n: 6, key: 'focus', name: '点名更密', text: '第二幕起每幕的简单遭遇少 1 场：多敌同回合点名的困难遭遇提前到来' },
  { n: 7, key: 'camp', name: '营火更冷', text: `营地休憩回复 30% → ${P(ASC_VAL.restPct)}%，共修回复 10% → ${P(ASC_VAL.cotrainPct)}%` },
  { n: 8, key: 'revive', name: '救援更难', text: `星魂唤醒 ${RULES.reviveCost} → ${RULES.reviveCost + 1} 能量；战后复活只回 ${P(ASC_VAL.reviveHpPct)}% 最大生命` },
  { n: 9, key: 'hpBoss', name: '首领更硬', text: `首领生命 +${P(ASC_VAL.hpBoss - 1)}%。终幕首领改为 ×${ASC_VAL.hpBossAct4}，不再另加这 ${P(ASC_VAL.hpBoss - 1)}%` },
  { n: 10, key: 'traps', name: '伏星位减少', text: `每人的伏星位 ${RULES.trapSlots} → 1` },
  { n: 11, key: 'reveal', name: '凝视更多 · 星位更深', text: '普通战第 4 场起每两个敌方回合，一个不超过格挡基准的单体攻击改为"凝视：？"；首领战合体技解锁所需的连星 +1' },
  { n: 12, key: 'strong', name: '星蚀', text: `第 4 场起每场普通战有 1 只星蚀强化亚种（生命 +${P(STRONG.hp - 1)}%，头顶星蚀环）；地图上${ANOM_P >= 100 ? '必定' : ANOM_P + '% '}出现「星蚀之夜」` },
  { n: 13, key: 'curse', name: '星蚀低语', text: '第二幕着陆时随机一人带上 1 张诅咒「星蚀低语」（商店可删）' },
].map(Object.freeze));

/** 进阶 0 的口径（= 现行规则；调用方拿它当缺省，所以不能和 run_data.ECON / RULES 脱节：单测核对）。 */
export const BASE = Object.freeze({
  eliteW: null,                 // 地图精英权重（null = 用 acts 的 wt.E）
  simElites: null,              // 模拟路线的精英数分布 [0,1,2,3]（null = 模拟缺省 25 / 50 / 25）
  hp: Object.freeze({ normal: 1, elite: 1, boss: 1 }),
  restPct: 0.3, cotrainPct: 0.1, // run_data ECON
  wormPct: 1,                   // 穿越虫洞回复已损失生命的比例（伊瑟之心再 × 自己的 0.5）
  easyMinus: 0,                 // 每幕简单池少几场
  sweep: null,                  // {pct}：普通 / 精英战每个敌方回合第一个单体攻击改全体
  reviveCost: RULES.reviveCost, reviveHpPct: 0.2,
  trapSlots: RULES.trapSlots,
  reveal: null,                 // {every, from}：普通战隔回合一个 ≤ EB 的单体攻击改"凝视：？"
  comboPlus: 0,                 // 合体技解锁所需连星 +N
  curse: 0,                     // 开局诅咒张数（随机一人）
  subMore: false, subStrong: 0, // 敌人亚种：异种增多 / 星蚀强化（亚种分布岗的 rollSubs 读；挂到哪一级等单条数据，2026-11-21 对齐中）
});

/** 进阶 1 的精英权重：真生成器实测（work/meta_v1/elite_dist.mjs，N = 2000）：E 28 → 80 时随机路线精英 1.03 → 1.43 个，
 *  分布 0/1/2/3 = 26/46/25/2% → 12/41/41/7%（激进路线 1.51 → 2.05）。模拟路线照这个分布抽。 */
export const ASC_ELITE_W = 60;
export const ASC_SIM_ELITES = Object.freeze([16, 43, 36, 5]);   // E 60：随机路线精英 1.03 → 1.30（v1.1 从 E 80 / 1.43 下调：单条 −6 个百分点偏陡）
/** 凝视改写的数值上限 = 各幕的格挡基准 EB（数值框架 §8.3：第一幕 10、第二幕 15、第三幕 20、终幕 24；R1′ ≤ 1.0 × EB）。 */
export const EB_BY_ACT = Object.freeze({ 1: 10, 2: 15, 3: 20, 4: 24 });

/** 进阶 n（0–MAX_ASC）的累计修正。only = true：只开第 n 级这一条（模拟诊断"单条的影响"，tools/sim/run.mjs --asc-only n）。 */
export function ascMods(n, only) {
  const a = Math.max(0, Math.min(MAX_ASC, n | 0));
  if (!a) return BASE;
  const m = JSON.parse(JSON.stringify(BASE)), on = (k) => (only ? a === k : a >= k);
  // v1.2 顺序（按单条诊断把机器人测得较陡的"恢复类"挪到中段，前几级先上温和的；设计文档 §3.3）
  if (on(1)) { m.eliteW = ASC_ELITE_W; m.simElites = ASC_SIM_ELITES.slice(); }
  if (on(2)) { m.hp.normal = ASC_VAL.hpNormal; m.subMore = true; }   // 亚种分布岗 2026-11-21：异种增多单条 ≈ 0（纯多样性），与生命 +5% 并成一级
  if (on(3)) m.hp.elite = ASC_VAL.hpElite;
  if (on(4)) m.sweep = { pct: ASC_VAL.sweepPct };
  if (on(5)) m.wormPct = ASC_VAL.wormPct;
  if (on(6)) m.easyMinus = 1;
  if (on(7)) { m.restPct = ASC_VAL.restPct; m.cotrainPct = ASC_VAL.cotrainPct; }
  if (on(8)) { m.reviveCost = RULES.reviveCost + 1; m.reviveHpPct = ASC_VAL.reviveHpPct; }
  if (on(9)) m.hp.boss = ASC_VAL.hpBoss;
  if (on(10)) m.trapSlots = 1;
  if (on(11)) { m.reveal = { every: 2, from: 4 }; m.comboPlus = 1; }   // 合体技 +1 连星单条对机器人 ≈ 0（它会多连一颗），并进凝视这一级
  if (on(12)) m.subStrong = 1;                                        // 星蚀：单条 激进配合 −2.6（亚种分布岗 N=150 × 2 种子）
  if (on(13)) m.curse = 1;
  return Object.freeze(m);
}

/** 本幕简单池场数（第二幕起才少 1 场——第一幕的前 3 场是教学节奏，v1.1 单条诊断 −10 个百分点太陡；至少留 1 场）。 */
export const ascEasyCount = (easyCount, asc, act) => ((act | 0) >= 2 ? Math.max(1, (easyCount || 0) - ascMods(asc).easyMinus) : easyCount || 0);

/** 地图生成参数（acts.mapOpts 的结果）按进阶改精英权重；进阶 0 原样返回同一个对象。 */
export function ascMapOpts(opts, asc) {
  const m = ascMods(asc);
  if (!m.eliteW) return opts;
  return Object.assign({}, opts, { wt: Object.assign({}, opts.wt, { E: m.eliteW }) });
}

/**
 * 一场战斗的规则覆盖（交给 core.battleConfig 的 rules；进阶 0 返回 null，配置逐位不变）。
 * tier = 遭遇的 tier（'normal' | 'elite' | 'boss'），act = 第几幕，battleNo = 这是本局第几场（1 起）。
 * 敌人生命只改全局旋钮 hpMult（只乘主体、部件不乘，数值框架 §3.7"进阶只改此系数"）。
 */
export function ascBattleRules(asc, tier, act, battleNo, only) {
  const a = Math.max(0, Math.min(MAX_ASC, asc | 0));
  if (!a) return null;
  const m = ascMods(a, only), out = {};
  const act4Boss = a >= 9 && (act | 0) >= 4 && tier === 'boss';
  const hm = act4Boss ? ASC_VAL.hpBossAct4 : (m.hp[tier] || 1);
  if (hm !== 1) out.hpMult = Math.round(RULES.hpMult * hm * 10000) / 10000;
  if (m.trapSlots !== RULES.trapSlots) out.trapSlots = m.trapSlots;
  if (m.reviveCost !== RULES.reviveCost) out.reviveCost = m.reviveCost;
  if (m.comboPlus) { const c = {}; for (const k of Object.keys(RULES.comboAt)) c[k] = RULES.comboAt[k] + m.comboPlus; out.comboAt = c; }   // RULES.comboAt 按幕整表替换（mergeRules）
  const asc2 = {};
  if (m.sweep && (tier === 'normal' || tier === 'elite')) asc2.sweep = { pct: m.sweep.pct };
  if (m.reveal && tier === 'normal' && (battleNo || 1) >= m.reveal.from) asc2.reveal = { every: m.reveal.every, max: EB_BY_ACT[act] || EB_BY_ACT[1] };
  if (act4Boss) asc2.act4Snap = 4;
  if (asc2.sweep || asc2.reveal || asc2.act4Snap) out.asc = asc2;
  return Object.keys(out).length ? out : null;
}

/** 本局星图点的进阶加成：每级 +5%（向下取整）。高进阶的失败局也比低进阶多给一点，用来推后面的外观档。 */
export const ascPtsMult = (asc) => 1 + 0.05 * Math.max(0, Math.min(MAX_ASC, asc | 0));
