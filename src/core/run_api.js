/* 局内流程用的纯函数（玩法系统岗 / 流程岗调用；本文件不碰战斗状态、不碰 DOM）。
 * 规则单一来源：卡池分层、品级、标志牌、起始配置都读 data/*，不在流程层另写一份。
 *   starterConfig(charKey)            起始配置（10 张起始牌、起始遗物、首手引爆牌、标志牌）
 *   battleConfig(opts)                局内一场战斗 → createBattle 的 BattleConfig（名字、牌组、生命、遗物、首手固定）
 *   cardPool(source, opts)            某来源（角色键 / 'colorless' / 'duo'）在已开放分层里的卡 id
 *   rollCardReward(run, rng, opts)    一名玩家一次战后卡牌奖励（三选一）：来源 77/8/15、品级 + 软保底、分层、新词预算、隐性偏置
 *   missingCore(deck, char)           隐性偏置的候选：本角色已起步但未拿到的流派核心件（已成型 / 没起步 → []）
 *   canTransfer(cardId, kind)         赠予 / 代买 / 交换的合法性（标志牌、起始牌）
 *   isNewWordCard(id, seen)           这张牌带不带"本局没见过的关键词"
 * 随机：rng = {s}（core 的 mulberry32 状态对象，rngNext 推进）；流程层按用途从 run 种子派生（局内流程 M7），不要和战斗共用一条流。
 * 依据：design/局内流程_v1.md §2.2、design/卡池与构筑_v1.md §6.2 / v1.2 决定、dev/闭环实现_规则变更_v1.md 第 7、8 条。 */
import { rngNext } from './rng.js';
import { CARDS } from './data/cards.js';
import { CHARACTERS } from './data/characters.js';
import { RELICS } from './data/relics.js';
import { RARITY_ORDER } from './rarity.js';
import { RULES } from './rules.js';

/** 奖励口径（局内流程 §2.2；数值归数值岗）。 */
export const REWARD = Object.freeze({
  sources: Object.freeze({ char: 77, colorless: 8, duo: 15 }),
  rarity: Object.freeze({ normal: [63, 34, 3], elite: [50, 40, 10], boss: [0, 0, 100] }),
  // 按幕的品级曲线（第二幕_v1 §5.2 / 数值框架 §8.5；玩法系统 2026-11-21 加）：run.act 缺省或没有条目时用上面第一幕的常量，第一幕结果逐位不变
  byAct: Object.freeze({ 2: Object.freeze({ normal: [55, 38, 7], elite: [43, 42, 15], boss: [0, 0, 100] }),
    3: Object.freeze({ normal: [47, 41, 12], elite: [36, 44, 20], boss: [0, 0, 100] }),   // 第三幕_v1 §5.2
    // 终幕_v1 §5.2（终幕首领规则程序岗 2026-11-21）：守关首领 kind 'guard' = 0 / 50 / 50（软保底同精英口径：从普通挪到稀有）；终幕首领打完即通关，boss 档留着备用
    4: Object.freeze({ normal: [30, 45, 25], elite: [30, 45, 25], boss: [0, 0, 100], guard: [0, 50, 50] }) }),
  pityStep: 1, pityCap: 10,            // 稀有软保底：一次奖励没出稀有 → 下次每格稀有 +1%，封顶 +10%，出稀有清零
  bias: 0.25, biasFrom: 4,             // 隐性偏置：第 4 场战斗结算起，每格独立 25% 换成缺的核心件（Q4 A）
  biasAct3: 0.15,                     // 第三幕降到 15%，一直偏到大成；第四幕关掉
  wordBudget: 1,                       // 每屏最多 1 张带新关键词的牌（审查 #32）
  formedAt: 4,                         // 某流派已拿到 ≥ 4 张不同核心件 = 已成型，不再偏置
  fullAt: 6,                           // v1.7：≥ 6 张不同核心件 = 星座圆满（星座加护第二档）
  grandAt: 8, grandKeys: 3,            // v1.8：≥ 8 张不同核心件、≥ 3 张质变件、≥ 1 张破限件 = 大成（星座加护第三档；模拟第三幕首领门口约两成局）
});
/** 玩家熟悉的爬塔词：不算"新词"（卡池 §5.1；格挡 / 易伤 / 虚弱 / 力量 / 消耗）。noStack（不可叠加，CORE_REV 20）只是能力牌的说明标签，不算新词。 */
export const BASE_WORDS = Object.freeze(['block', 'vuln', 'weak', 'str', 'exhaust', 'noStack']);

/** 流派核心件（卡池与构筑 §2.1、卡池_火枪少女 §3；只列本角色卡池里的牌）。隐性偏置按它找缺件。 */
export const CORE_PIECES = Object.freeze({
  lutia: Object.freeze({
    L1: Object.freeze(['meteorSlash', 'starDance', 'multiply', 'galaxyArray', 'fullMoon', 'starRing', 'starChase', 'starGrant', 'starKeep', 'starBrand', 'starSea']),   // v1.3 +星芒追刺（普通堆层件）；v1.5 +星辉授予、星河不息（T3）；v1.7 +星辰烙印（普通破限）、星海无垠（质变件）
    L2: Object.freeze(['stepUp', 'haloCounter', 'watchOath', 'morningOath', 'oathHalo', 'starThorn', 'shieldBash', 'thornAura', 'thornSigil', 'oathCrown', 'starBastion', 'shieldVerdict', 'shieldBurst', 'toothForTooth', 'starOath']),   // v1.9 +盾爆（收割）、以牙还牙（反击翻倍）   // v1.5 +星棘光纹、万星守誓
    L3: Object.freeze(['riftPierce', 'fallingStar', 'dawnStrike', 'meteorRain', 'auroraPierce', 'swordMomentum', 'gatherStar', 'dawnCombo', 'heavenFall', 'meteorFall']),   // v1.5 +破晓连锋、回天星陨
  }),
  gunner: Object.freeze({
    G1: Object.freeze(['twinBurst', 'roseRapid', 'sparkSpray', 'heatWave', 'burnOut', 'wildfire', 'ember', 'flameRounds', 'eternalFlame', 'sunWind', 'stoke', 'furnaceHeart', 'forgeShot']),   // v1.5 +永燃星核、烈阳焚风（T3）；v1.7 +添薪（普通破限）、焚天炉心（质变件）
    G2: Object.freeze(['reloadCover', 'fireLine', 'openingShot', 'ammoBelt', 'coBurn', 'volley', 'fullBarrage', 'roseBloom', 'starShells', 'ammoNest', 'crossFire', 'quickLoad', 'gunForest']),   // v1.8 +速装（小回能）、枪林（迎击方向的质变件；交锋射击 / 以攻代守是迎击的过渡件，不进星座）   // v1.5 +连环弹巢、交叉火力
    G3: Object.freeze(['ignite', 'blastShell', 'flowBarrage', 'heartBlast', 'starSpark', 'steadyAim', 'beaconShell', 'fuseShell', 'flareEcho', 'chainFuse', 'chainBlast']),   // v1.8 +连爆引信（破限；火控标定是抽牌引擎，不进星座）   // v1.3 +标定弹（给搭档喂 2 层）；v1.5 +星火引信、星火回响；v1.7 +连锁引信（质变件）
  }),
  rin: Object.freeze(Object.fromEntries(['R1', 'R2', 'R3'].map((r) => [r, Object.freeze(Object.values(CARDS).filter((c) => c.route === r).map((c) => c.id))]))),
  nova: Object.freeze({}),
});

const idOf = (it) => (it && typeof it === 'object' ? it.id : it);

/** v1.7 星座加护（卡牌与数值岗 2026-11-22）：流派星座点亮 formedAt 颗 = 成型（加护 a）、fullAt 颗 = 圆满（再加 b）。遗物 id 在 data/relics.js（source 'cst'）。 */
export const CST_BONUS = Object.freeze({
  R1: Object.freeze(['cstR1a', 'cstR1b', 'cstR1c']), R2: Object.freeze(['cstR2a', 'cstR2b', 'cstR2c']), R3: Object.freeze(['cstR3a', 'cstR3b', 'cstR3c']),
  L1: Object.freeze(['cstL1a', 'cstL1b', 'cstL1c']), L2: Object.freeze(['cstL2a', 'cstL2b', 'cstL2c']), L3: Object.freeze(['cstL3a', 'cstL3b', 'cstL3c']),   // v1.8 第三件 = 大成
  G1: Object.freeze(['cstG1a', 'cstG1b', 'cstG1c']), G2: Object.freeze(['cstG2a', 'cstG2b', 'cstG2c']), G3: Object.freeze(['cstG3a', 'cstG3b', 'cstG3c']),
});
/** 每个流派的质变件（规则改写 / 缩放类核心件）：星座加护要求成型时至少有 1 张、圆满时至少 2 张——只堆面板数字凑满的星座不给加护（「数值派」拿不到）。 */
export const KEYSTONES = Object.freeze({
  R1: ['iceLock', 'frostHeart', 'winterComing'], R2: ['chargeSlash', 'stillWater', 'winterSever'], R3: ['rimeShell', 'iceRampart', 'mirrorWall'],
  L1: Object.freeze(['starSea', 'galaxyArray', 'multiply', 'starKeep', 'fullMoon', 'starGrant']),
  L2: Object.freeze(['watchOath', 'morningOath', 'thornAura', 'thornSigil', 'shieldVerdict']),
  L3: Object.freeze(['swordMomentum', 'auroraPierce', 'heavenFall', 'meteorFall']),
  G1: Object.freeze(['furnaceHeart', 'ember', 'wildfire', 'flameRounds', 'eternalFlame']),
  G2: Object.freeze(['ammoBelt', 'coBurn', 'starShells', 'ammoNest', 'gunForest']),
  G3: Object.freeze(['chainFuse', 'fuseShell', 'flareEcho']),
});
/** v1.8 破限件（成型三档的"大成"要求至少 1 张）：抬高本流派上限的牌。 */
export const CAP_PIECES = Object.freeze({
  R1: ['winterComing', 'rimeTide', 'unsealOne', 'threeRings'], R2: ['chargeSlash', 'winterSever', 'unsealOne', 'threeRings'], R3: ['iceRampart', 'unsealOne', 'threeRings'],
  L1: Object.freeze(['starBrand', 'starSea', 'galaxyArray']), L2: Object.freeze(['starBastion']), L3: Object.freeze(['meteorFall']),
  G1: Object.freeze(['stoke', 'furnaceHeart']), G2: Object.freeze(['fullBarrage', 'ammoBelt', 'starShells', 'gunForest']), G3: Object.freeze(['chainBlast']),
});
/** v1.8 成型三档：小成 = 核心件 ≥ 2；中成 = 核心件 ≥ formedAt 且质变件 ≥ 1（= 成型，圆满也算中成）；大成 = 核心件 ≥ grandAt、质变件 ≥ grandKeys、破限件 ≥ 1。返回 0（未入门）/ 1 / 2 / 3。 */
export function buildTierOf(deck, charKey, code) {
  const list = (CORE_PIECES[charKey] || {})[code];
  if (!list) return 0;
  const have = new Set((deck || []).map(idOf));
  const n = list.filter((id) => have.has(id)).length, k = (KEYSTONES[code] || []).filter((id) => have.has(id)).length, cp = (CAP_PIECES[code] || []).filter((id) => have.has(id)).length;
  if (n >= REWARD.grandAt && k >= REWARD.grandKeys && cp >= 1) return 3;
  if (n >= REWARD.formedAt && k >= 1) return 2;
  return n >= 2 ? 1 : 0;
}
/** 这副牌组现在生效的星座加护（遗物 id 列表）。只认本角色的星座（送来的别人角色的牌不算本角色的星）。
 *  成型 = 点亮 formedAt 颗且其中有 ≥ 1 张质变件；圆满 = 点亮 fullAt 颗且有 ≥ 2 张质变件。 */
export function cstBonusOf(deck, charKey) {
  const have = new Set((deck || []).map(idOf));
  let active = [], best = -1;
  for (const [code, list] of Object.entries(CORE_PIECES[charKey] || {})) {
    const count = list.filter(id => have.has(id)).length;
    const keys = KEYSTONES[code].filter(id => have.has(id)).length;
    if (!keys || count < REWARD.formedAt) continue;
    const full = count >= REWARD.fullAt && keys >= 2;
    const grand = buildTierOf(deck, charKey, code) === 3;   // v1.8 大成：再加第三件
    const priority = Number(grand) * 100000 + Number(full) * 10000 + count * 100 + keys;
    if (priority <= best) continue;
    best = priority;
    active = CST_BONUS[code].slice(0, grand ? 3 : full ? 2 : 1);
  }
  return active;
}

/** 起始配置（选角页、开局用）。 */
export function starterConfig(charKey) {
  const ch = CHARACTERS[charKey];
  if (!ch) throw new Error('未知角色 ' + charKey);
  return { char: ch.key, name: ch.name, deck: ch.deck.slice(), relics: [ch.relic], firstDet: ch.firstDet, signature: ch.signature.slice(), word: ch.word };
}

/**
 * 局内一场战斗的 BattleConfig。
 * @param {Object} o
 * @param {string} o.enc  遭遇 id；@param {number} o.seed  战斗种子（流程层派生）
 * @param {{p1: string, p2: string}} o.chars       角色键
 * @param {{p1?: Array, p2?: Array}} [o.decks]       当前牌组（卡 id 或 {id, up}）；缺省 = 起始牌组
 * @param {{p1?: number, p2?: number}} [o.hp]       当前生命
 * @param {{p1?: string[], p2?: string[], shared?: string[]}} [o.relics]   缺省 = 各自起始遗物
 * @param {boolean} [o.firstBattle]                 每局第一战：首手固定各自的起始引爆牌（P13）
 * @param {'B1'|'B1b'|'B1c'} [o.echo]               终幕·织机守卫回响的首领（本局第一幕打败的那位）；只在有值时写进配置（前三幕配置逐位不变）
 */
export function battleConfig(o) {
  const c1 = CHARACTERS[o.chars.p1], c2 = CHARACTERS[o.chars.p2];
  if (!c1 || !c2) throw new Error('未知角色 ' + o.chars.p1 + ' / ' + o.chars.p2);
  const decks = o.decks || {};
  const rl = o.relics || {};
  const cfg = {
    enc: o.enc, seed: o.seed,
    decks: { p1: (decks.p1 || c1.deck).slice(), p2: (decks.p2 || c2.deck).slice() },
    names: { p1: c1.name, p2: c2.name },
    relics: { p1: (rl.p1 || [c1.relic]).slice(), p2: (rl.p2 || [c2.relic]).slice(), shared: (rl.shared || []).slice() },
  };
  // v1.7 星座加护：按当前牌组现算，开战时附在个人遗物后面（不进局内遗物栏、不进存档；o.noCst 关掉 = 对照组）
  for (const pid of ['p1', 'p2']) {
    if (o.noCst) continue;
    const deck = cfg.decks[pid], ids = cstBonusOf(deck, o.chars[pid]);
    for (const id of ids) if (!cfg.relics[pid].includes(id)) cfg.relics[pid].push(id);
    if (ids.length && !o.firstBattle) {
      const code = Object.keys(CST_BONUS).find(k => CST_BONUS[k][0] === ids[0]);
      const key = deck.find(card => card.up && KEYSTONES[code].includes(idOf(card)));
      if (key) (cfg.firstHand ||= {})[pid] = { id: key.id, up: true };
    }
  }
  if (Object.values(o.chars).includes('rin')) {
    cfg.rules = { ...(o.rules || {}), rinPid: o.chars.p1 === 'rin' ? 'p1' : 'p2',
      rinBacklashPerRing: o.rinBacklashPerRing ?? 2,
      rinRings: Math.max(0, Math.min(3, o.rinRings | 0)),
      rinBond: Object.values(o.chars).includes('gunner') ? o.rinBond || 'rift' : null };
  }
  if (o.hp) cfg.hp = { ...o.hp };
  if (o.firstBattle) cfg.firstHand = { p1: c1.firstDet, p2: c2.firstDet };
  if (o.items) cfg.items = { p1: (o.items.p1 || []).slice(), p2: (o.items.p2 || []).slice() };   // v1.8 星露瓶位（局内 run.P[pid].items；没给就不写）
  if (o.rules && !cfg.rules) cfg.rules = o.rules;
  // v1.8 合体技：偏向哪一方的招式按角色定（露缇亚 = 星锁、菲尔 = 焚星；没登记的角色 = 双星合击）。只在和缺省不同时写进 rules（配置逐位不变）
  { const L = RULES.charLean || {}, lean = { p1: L[o.chars.p1] || 'duo', p2: L[o.chars.p2] || 'duo' };
    if (RULES.comboLean && (lean.p1 !== RULES.comboLean.p1 || lean.p2 !== RULES.comboLean.p2)) cfg.rules = Object.assign({}, cfg.rules || {}, { comboLean: lean }); }
  if (o.subs) cfg.subs = Object.assign({}, o.subs);   // 敌人亚种：{ 槽位下标: 亚种 key }（rollSubs 掷出）
  if (o.echo) cfg.echo = o.echo;                        // 终幕·织机守卫的回响（G4a）
  return cfg;
}

/** 已开放的分层：T0 一直开；T1a 第 4 场起；T1b / T2 打过第一个精英后（含这场精英自己的奖励）；
 *  T3 第二幕起（act ≥ 2，卡池扩充 v1.5，数值框架 §8.5）。act 缺省 = 1，第一幕结果逐位不变。 */
export function openTiers(battleNo, eliteCleared, act) {
  const t = ['T0'];
  if (battleNo >= 4) t.push('T1a');
  if (eliteCleared) t.push('T1b', 'T2');
  if ((act || 1) >= 2) t.push('T3');
  return t;
}

/** 某来源在已开放分层里的卡 id（不含起始牌）。source = 角色键 | 'colorless' | 'duo'。 */
export function cardPool(source, opts = {}) {
  const tiers = opts.tiers || ['T0', 'T1a', 'T1b', 'T2'];   // 缺省不含 T3（第二幕起的层）：要 T3 就传 openTiers(…, act)
  const out = [];
  for (const [id, c] of Object.entries(CARDS)) {
    if (c.starter || !c.pool || c.char !== source || !tiers.includes(c.pool)) continue;
    if (c.ceiling && !(opts.act >= 3)) continue;   // 上限层只在第三幕起进池；没传幕次时也不出
    if (opts.rarity && c.rarity !== opts.rarity) continue;
    if (opts.for && c.notFor && c.notFor.includes(opts.for)) continue;   // notFor：这名角色拿不到（援护不给菲尔）；不传 for 时逐位不变
    out.push(id);
  }
  return out;
}

/** 这张牌带不带"没见过的关键词"（seen = 已见关键词键列表）。 */
export function isNewWordCard(id, seen) {
  const c = CARDS[id];
  if (!c) return false;
  return c.kw.some((k) => !seen.includes(k) && !BASE_WORDS.includes(k));
}
const newWordsOf = (id, seen) => CARDS[id].kw.filter((k) => !seen.includes(k) && !BASE_WORDS.includes(k));

/** 硬封顶：这些核心件不再进这名玩家的奖励、商店和事件。第三幕起不封。按流派算，不按整副牌。 */
export function blockedOffers(deck, charKey, act) {
  const a = act || 1;
  if (a >= 3) return new Set();
  const cp = CORE_PIECES[charKey] || {};
  const have = new Set((deck || []).map(idOf));
  const out = new Set();
  for (const [code, list] of Object.entries(cp)) {
    const got = list.filter((id) => have.has(id)).length;
    const keys = (KEYSTONES[code] || []).filter((id) => have.has(id)).length;
    if (a <= 1) {
      if (got < 2) continue;
      for (const id of list) if (!have.has(id) && !(KEYSTONES[code] || []).includes(id)) out.add(id);
    } else if (buildTierOf(deck, charKey, code) >= 2) {
      for (const id of list) if (!have.has(id)) out.add(id);
    } else {
      if (keys >= 1) for (const id of (KEYSTONES[code] || [])) if (!have.has(id)) out.add(id);
      for (const id of (CAP_PIECES[code] || [])) {
        if ((KEYSTONES[code] || []).includes(id) && keys === 0) continue;
        if (!have.has(id)) out.add(id);
      }
    }
  }
  return out;
}

/** 隐性偏置候选。第一幕偏到小成，第二幕偏到中成，第三幕偏到大成（含质变件和破限件），第四幕关掉。act 缺省 = 1。 */
export function missingCore(deck, charKey, act) {
  const a = act == null ? 1 : act;
  if (a >= 4) return [];
  const stop = a <= 1 ? 1 : a === 2 ? 2 : 3;
  const cp = CORE_PIECES[charKey] || {};
  const have = new Set((deck || []).map(idOf));
  const blocked = a < 3 ? blockedOffers(deck, charKey, a) : new Set();
  const out = [];
  const push = (id) => {
    if (have.has(id) || out.includes(id) || blocked.has(id)) return;
    const c = CARDS[id];
    if (c && c.ceiling && a < 3) return;
    out.push(id);
  };
  for (const [code, list] of Object.entries(cp)) {
    const got = list.filter((id) => have.has(id)).length;
    if (got < 1 || buildTierOf(deck, charKey, code) >= stop) continue;
    const keys = (KEYSTONES[code] || []).filter((id) => have.has(id)).length;
    if (a >= 3) {
      for (const id of list) push(id);
      for (const id of (KEYSTONES[code] || [])) push(id);
      for (const id of (CAP_PIECES[code] || [])) push(id);
    } else {
      for (const id of list) push(id);
      if (a === 2 && keys === 0) for (const id of (KEYSTONES[code] || [])) push(id);
    }
  }
  return out;
}

/** 这张牌能不能进 charKey 的牌组（卡字段 notFor）：返回 '' 或原因。奖励 / 事件 / 货架取池（cardPool 的 opts.for）和代买 / 赠予 / 交换都走它。 */
export function notForWhy(cardId, charKey) {
  const c = CARDS[idOf(cardId)];
  if (!c || !charKey || !c.notFor || !c.notFor.includes(charKey)) return '';
  return `「${c.name}」不进${CHARACTERS[charKey] ? CHARACTERS[charKey].name : charKey}的牌组`;
}

/** 赠予（gift）/ 代买（buy）/ 交换（trade）的合法性：标志牌三种都禁；起始牌一律不能交换（也不进奖励与货架）；toChar = 收牌人的角色键（给了就再查 notFor）。 */
export function canTransfer(cardId, kind, toChar) {
  const c = CARDS[idOf(cardId)];
  if (!c) return { ok: false, reason: '未知卡牌' };
  const nf = notForWhy(cardId, toChar);
  if (nf) return { ok: false, reason: nf };
  if (c.signature) return { ok: false, reason: '标志牌不能赠予、代买或交换' };
  if (c.starter) return { ok: false, reason: kind === 'trade' ? '起始牌不能交换' : '起始牌不能流通' };
  return { ok: true };
}

const pickIdx = (rng, n) => Math.floor(rngNext(rng) * n);
function rollWeighted(rng, weights) {
  let tot = 0; for (const w of weights) tot += w;
  let x = rngNext(rng) * tot;
  for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x < 0) return i; }
  return weights.length - 1;
}

/**
 * 一名玩家一次战后卡牌奖励（三选一）。纯函数：只推进 rng。
 * @param {Object} run
 * @param {string} run.char                 本角色键（'lutia' | 'gunner' | 'nova'）
 * @param {Array}  run.deck                 当前牌组（id 或 {id, up}）
 * @param {number} run.battleNo             这是本局第几场战斗（1 起；这场的奖励）
 * @param {boolean} [run.eliteCleared]      已打过第一个精英（含本场就是精英）
 * @param {'normal'|'elite'|'boss'|'guard'} [run.kind]   战斗类型（默认 normal；'guard' = 终幕守关首领，按 REWARD.byAct[4].guard，软保底同精英）
 * @param {number} [run.rarePity]           稀有软保底当前值（百分点，0–10）
 * @param {number} [run.act]               第几幕（缺省 1；按 REWARD.byAct 取品级曲线）
 * @param {string[]} [run.seen]             本局这名玩家已见过的关键词键（缺省 = 牌组里所有牌的关键词）
 * @param {{s: number}} rng
 * @param {Object} [opts]  { n: 3, sources, bias, biasFrom, wordBudget, exclude: [id] }
 * @returns {{cards: Array<{id: string, source: string, rarity: string, biased: boolean}>, rarePity: number, newWords: string[]}}
 */
export function rollCardReward(run, rng, opts = {}) {
  const n = opts.n || 3;
  const kind = run.kind || 'normal';
  const src = opts.sources || REWARD.sources;
  const act = run.act || 1;
  const biasP = opts.bias == null ? (act >= 4 ? 0 : act >= 3 ? REWARD.biasAct3 : REWARD.bias) : opts.bias;
  const biasFrom = opts.biasFrom || REWARD.biasFrom;
  const budget = opts.wordBudget == null ? REWARD.wordBudget : opts.wordBudget;
  const tiers = openTiers(run.battleNo, !!run.eliteCleared, run.act);
  const t0Only = !tiers.includes('T1a') && !run.eliteCleared;
  const ch = CHARACTERS[run.char];
  const charReady = !!(ch && ch.poolReady);
  const deckIds = (run.deck || []).map(idOf);
  const seen = run.seen ? run.seen.slice() : [...new Set(deckIds.flatMap((id) => (CARDS[id] ? CARDS[id].kw : [])))];
  const pity = Math.max(0, Math.min(REWARD.pityCap, run.rarePity || 0));
  const chosen = [], exclude = new Set(opts.exclude || []);
  let newWordUsed = 0, sawRare = false;
  const newWords = [];
  const blocked = blockedOffers(run.deck, run.char, act);
  const missing = biasP > 0 && run.battleNo >= biasFrom && kind !== 'boss' ? missingCore(run.deck, run.char, act) : [];

  const okWord = (id) => !isNewWordCard(id, seen) || newWordUsed < budget;   // 同屏第二张带本局新词的牌（哪怕是同一个新词）也不行
  const take = (id, source, biased) => {
    const c = CARDS[id];
    chosen.push({ id, source, rarity: c.rarity, biased });
    const nw = newWordsOf(id, seen);
    if (nw.length) { newWordUsed++; for (const k of nw) if (!newWords.includes(k)) newWords.push(k); }
    if (c.rarity === 'rare') sawRare = true;
  };
  const free = (id) => !exclude.has(id) && !blocked.has(id) && !chosen.some((x) => x.id === id);

  for (let slot = 0; slot < n; slot++) {
    const forceRare = !!(opts.guaranteeRare && slot === n - 1 && !sawRare);
    // 来源（本角色池未实现时改由通用 / 双人补位）
    let source = ['char', 'colorless', 'duo'][rollWeighted(rng, [src.char, src.colorless, src.duo])];
    if (source === 'char' && !charReady) source = 'duo';
    const poolKey = source === 'char' ? run.char : source;
    // 品级（软保底从普通里挪）
    const base = ((run.act && REWARD.byAct[run.act]) || REWARD.rarity)[kind] || REWARD.rarity.normal;
    const w = kind === 'boss' ? base.slice() : [Math.max(0, base[0] - pity), base[1], base[2] + pity];
    let ri = forceRare ? 2 : rollWeighted(rng, w);
    if (t0Only && ri === 2 && kind !== 'boss' && !forceRare) ri = 1;   // T0 阶段掷出稀有改罕见（星蚀保底稀有除外）
    const pickTiers = forceRare && !tiers.includes('T2') ? tiers.concat(['T2']) : tiers;
    // 隐性偏置：同品级、已开放层、合法卡池（本角色 / 通用 / 双人）、同屏去重、新词预算
    if (missing.length && rngNext(rng) < biasP) {
      const cands = missing.filter((id) => { const c = CARDS[id]; return c && !(c.ceiling && act < 3) && c.rarity === RARITY_ORDER[ri] && pickTiers.includes(c.pool) && free(id) && okWord(id); });
      if (cands.length) { take(cands[pickIdx(rng, cands.length)], 'char', true); continue; }
    }
    // 常规：该来源该品级，不够 3 张就回落到下一品级；新词超预算的换成关键词都见过的
    let picked = null;
    for (let r = ri; r >= 0 && !picked; r--) {
      if (forceRare && r < 2) break;
      const pool = cardPool(poolKey, { tiers: pickTiers, rarity: RARITY_ORDER[r], for: run.char, act });
      if (!forceRare && pool.length < (poolKey === run.char ? 3 : 1) && r > 0) continue;   // 本角色池该品级不够 3 张：回落；通用 / 双人小池子只要有牌就不回落（v1.4）
      const ok = pool.filter(free).filter(okWord);
      if (ok.length) picked = ok[pickIdx(rng, ok.length)];
    }
    // 兜底链：其它来源（同品级向下回落、守新词预算）→ 任意来源任意品级（放开新词预算）。保证每屏凑满 n 张
    const keys = [charReady ? run.char : null, 'colorless', 'duo'].filter((k) => k && k !== poolKey);
    if (forceRare && !picked) {
      for (const k of keys) {
        const ok = cardPool(k, { tiers: pickTiers, rarity: 'rare', for: run.char, act }).filter(free).filter(okWord);
        if (ok.length) { picked = ok[pickIdx(rng, ok.length)]; source = k === run.char ? 'char' : k; break; }
      }
      if (!picked) {
        for (const k of [poolKey, ...keys]) {
          const ok = cardPool(k, { tiers: pickTiers, rarity: 'rare', for: run.char, act }).filter(free);
          if (ok.length) { picked = ok[pickIdx(rng, ok.length)]; source = k === run.char ? 'char' : k; break; }
        }
      }
    }
    for (let k = 0; k < keys.length && !picked; k++) for (let r = ri; r >= 0 && !picked; r--) {
      const ok = cardPool(keys[k], { tiers: pickTiers, rarity: RARITY_ORDER[r], for: run.char, act }).filter(free).filter(okWord);
      if (ok.length) { picked = ok[pickIdx(rng, ok.length)]; source = keys[k] === run.char ? 'char' : keys[k]; }
    }
    if (!picked) {
      const all = [poolKey, ...keys].flatMap((k) => cardPool(k, { tiers: pickTiers, for: run.char, act })).filter(free);
      if (all.length) { picked = all[pickIdx(rng, all.length)]; const c = CARDS[picked].char; source = c === run.char ? 'char' : c; }
    }
    if (picked) take(picked, source, false);
  }
  const rarePity = sawRare ? 0 : Math.min(REWARD.pityCap, pity + REWARD.pityStep);
  return { cards: chosen, rarePity, newWords };
}

/** 某件遗物能不能进这支队伍的星匣 / 商店 / 事件随机池（v1.3：只收 source = 'pool'；起始、首领、开局物资、事件固定遗物都不进；
 *  双焰之誓只在队伍里有火枪少女时进池，角色专属遗物要求队伍里有该角色）。opts.boss = true 时改问首领遗物池；
 *  opts.shop = true 时改问商店专属池（source 'shop'，v1.4）。opts.act = 当前第几幕（缺省 1）：fromAct 更晚的遗物不进池（第三幕起）。 */
export function relicAllowed(relicId, chars, opts = {}) {
  const r = RELICS[relicId];
  if (!r || r.starter) return false;
  if (r.source !== (opts.boss ? 'boss' : opts.shop ? 'shop' : 'pool')) return false;   // v1.4：opts.shop = 商店专属池
  if (r.party && !r.party.every((k) => chars.includes(k))) return false;
  if (r.bond && opts.rinBond !== 'mended') return false;
  if (r.fromAct && (opts.act || 1) < r.fromAct) return false;
  if (r.onlyWith && !chars.includes(r.onlyWith)) return false;
  if (r.char && !r.shared && !chars.includes(r.char)) return false;
  return true;
}
/** 这支队伍的遗物池 id 列表（星匣 / 商店；boss = 首领遗物池）。顺序 = RELICS 的定义顺序（抽取的随机流由调用方管）。 */
export function relicPoolIds(chars, opts = {}) {
  return Object.keys(RELICS).filter((id) => relicAllowed(id, chars, opts));
}
