/* 规则引擎：指令驱动、结果确定、状态纯 JSON（契约 §5）。不碰 DOM，不读"当前操作的是谁"。
 *   createBattle(config) → {state, events}：洗牌 → 首手固定牌 → 生成敌人 → 定意图 → battleStart{snapshot} → 开场遗物 → 第 1 回合开始。
 *   apply(state, cmd)   → {ok, reason?, events}：先校验后修改（拒绝时 state 不动）；敌方回合在最后一人准备时一次算完。
 * 结算口径照搬 tools/sim 改造前的 engine.mjs（同一 seed 同一指令序列逐位一致，compare.sh 验收）；
 * 在它之上加了游戏需要的真规则：伏星盖放 / 触发 / 兜底、星魂之助、唤醒指令、意图显示字段、事件流；
 * 闭环 v1.2（dev/闭环实现_规则变更_v1.md）：灼烧、装填 / 射出、输送上限与超额替代、挺身新口径与改向（P9）、直取、反击、连携、保留、
 * X 费、引爆变体（P8 计次、P11 不涉及、只减半、双色）、能力与遗物钩子、三人起始配置（P13 首手）。
 * 新机制只在用到时才发事件：不用新牌、新遗物时事件流与随机流和改造前逐位一致（模拟基线不变）。
 * 随机只用 state.rng；只用整数与 + − × ÷、floor / round / min / max（契约 §5.3①）。 */
import { PIDS, CMD, REJECT, EV } from '../battle/contracts.js';
import { rngNext, shuffled } from './rng.js';
import { mergeRules, hpCoefOf } from './rules.js';
import { CARDS, CARDS_UP, PLAYER_NAMES, isDetCard } from './data/cards.js';
import { ENEMIES, ENCOUNTERS } from './data/enemies.js';
import { CHECKS } from './data/checks.js';   // v1.9 压力检定
import { familyOf } from './data/subspecies.js';   // 亚种与基础种同族（slot 按族分配：成对锁定、按槽轮换锁定都认同族）
import { RELICS } from './data/relics.js';
import { STRONG } from './data/sub_dist.js';
import { CONST_EV, openBoard, onCard as constCard, onEnemyTurn as constEnemyTurn, onTurnStart as constTurnStart, checkCombo, doCombo, boardCfg, comboAtOf, wardOf } from './constellation.js';
import { ITEMS, itemFx } from './data/items.js';   // v1.8 星露（一次性主动道具）
import { HELP } from './data/enemies_act4.js';   // 终幕：搭档帮助的种类位（维迦的独行者、梭长的考题读）

/** contracts.js EV 之外的事件（只在精英 / 首领出现，原型界面不开放；applyEvent 会处理）：
 *   spawn{ enemy }                         战斗中生成敌人（浮岩巨兽"积岩"），enemy = 完整 EnemyState 快照，下标 = enemy.idx
 *   enemyPhase{ eid, phase, hp, maxHp, block }   首领转阶段（溢出伤害已结转）
 * 闭环 v1.2 不新增事件类型：灼烧 / 转轮 / 挺身 / 反击都走 status（敌人 burn，玩家 ammo / taunt / thorns），
 * 灼烧伤害是 damage{kind: 'direct', cause: 'burn'}，反击与伏星伤害是 damage{kind: 'thorns'}，输送的能量是对方的 energy。 */
export const EV_EXTRA = Object.freeze({ SPAWN: 'spawn', ENEMY_PHASE: 'enemyPhase',
  // 首领星座盘 + 合体技（src/core/constellation.js；载荷见那里的 CONST_EV 注释）
  CONST_OPEN: CONST_EV.OPEN, CONST_LIGHT: CONST_EV.LIGHT, CONST_FORM: CONST_EV.FORM, CONST_RESET: CONST_EV.RESET,
  COMBO_READY: CONST_EV.COMBO_READY, COMBO_FIRE: CONST_EV.COMBO_FIRE, CONST_HOLD: CONST_EV.HOLD, WARD: CONST_EV.WARD, GUARD_BREAK: CONST_EV.GUARD_BREAK, DAZED: 'dazed', INTERCEPT: 'intercept', CHECK_FAIL: 'checkFail', THORNS_HIT: 'thornsHit', ITEM_USE: 'itemUse', CONST_BLOCK: CONST_EV.BLOCK, CONST_SEEN: CONST_EV.SEEN, CONST_GATE: CONST_EV.GATE,
  SHEATH: 'sheath', SHEATH_CHARGE: 'sheathCharge', UNSHEATH: 'unsheath', SHEATH_CLEAR: 'sheathClear' });

const cloneJ = (o) => JSON.parse(JSON.stringify(o));

/* ======================================================================
 * 查询（纯函数；模拟经 simapi 复用，视图走 selectors）
 * ====================================================================== */

export const playersOf = (S) => [S.players.p1, S.players.p2];
export const alivePlayers = (S) => playersOf(S).filter((p) => !p.down);
export const aliveEnemies = (S) => S.enemies.filter((e) => e.alive);
/** 另一名玩家（不管是否倒下：引爆的是"搭档颜色"）。 */
export const otherOf = (S, p) => S.players[p.id === 'p1' ? 'p2' : 'p1'];
/** 存活的搭档；搭档是星魂时为 null。 */
export const partnerOf = (S, p) => { const q = otherOf(S, p); return q && !q.down ? q : null; };
export const defOf = (S, id) => (S.cardDefs && S.cardDefs[id]) || CARDS[id] || null;
/** 卡牌实例（或 id）→ 生效的定义：实例带 up 时用升级版（CARDS_UP，合并了 up 覆盖字段）。 */
export function cardOf(S, inst) {
  if (!inst) return null;
  if (typeof inst === 'string') return defOf(S, inst);
  if (S.cardDefs && S.cardDefs[inst.id]) return S.cardDefs[inst.id];
  return (inst.up ? CARDS_UP[inst.id] : CARDS[inst.id]) || null;
}
export const enemyDef = (e) => ENEMIES[e.key];
export const enemyById = (S, id) => (typeof id === 'string' ? S.enemies.find((e) => e.id === id) || null : null);
export const unitOf = (S, ref) => (ref === 'p1' || ref === 'p2' ? S.players[ref] : enemyById(S, ref));
/** 当前意图对应的招式定义（规则内部；出手后仍保留到下回合重定，猎手的猎印要读）。 */
/** v1.8 ✦ 蓄力招（意图上带 ✦）。 */
export const isCharged = (m) => !!(m && (m.breakAt || m.halveIfShieldBroken || m.halveIfBothHit || m.charged));
/** v1.9 压力检定（data/checks.js）：这名敌人的检定招与失败后果；亚种按基础种查，星蚀强化亚种没登记时最重的一招自动成为检定招（失败狂暴 +1）。 */
const CHECK_CACHE = new Map();
export function checkOf(key) {
  if (CHECK_CACHE.has(key)) return CHECK_CACHE.get(key);
  const d = ENEMIES[key];
  let c = d ? CHECKS[key] || CHECKS[d.base] || null : null;
  if (!c && d && d.strong && d.moves) {
    const tot = (m) => (m.dmg || 0) * (m.hits || 1) * (m.target === 'all' ? 2 : 1);
    const best = Object.entries(d.moves).filter(([, m]) => m.dmg).sort((a, b) => tot(b[1]) - tot(a[1]))[0];
    if (best) c = { moves: [best[0]], fail: { rage: 1 } };
  }
  CHECK_CACHE.set(key, c);
  return c;
}
/** 这一招是不是检定招（v1.9）或 ✦ 蓄力招。 */
export const isCheckMove = (e, id) => { const c = e ? checkOf(e.key) : null; return !!(c && c.moves.includes(id)); };
/** v1.8 打断阈值：招式写了 breakAt 用它，否则 当前阶段最大生命 × chargeBreak[档]（部件按普通档）；不是蓄力招 = 0。 */
export function breakAtOf(S, e, m) {
  if (!e || (!isCharged(m) && !isCheckMove(e, e.intentId))) return 0;
  const base = ENEMIES[e.key].part ? e.maxHp : e.maxHp / actHpOf(S, e.key);   // v1.9：按乘本幕生命倍率之前的生命算（倍率只管整体标定，不让检定跟着变难）
  if (m.breakAt) return m.breakAt + Math.ceil(base * (e.rage || 0) * (S.rules.rageStep || 0));   // v1.9 狂暴对写死打断值的招也生效
  const cb = S.rules.chargeBreak, tier = ENEMIES[e.key].part ? 'normal' : S.tier;
  return cb && cb[tier] ? Math.ceil(base * (cb[tier] + (e.rage || 0) * (S.rules.rageStep || 0))) : 0;   // v1.9 狂暴：每层打断值 + rageStep
}
const HAS_CHARGE = new Map();
const hasCharge = (key) => { if (!HAS_CHARGE.has(key)) { const d = ENEMIES[key]; HAS_CHARGE.set(key, Object.values(d.moves || {}).some(isCharged) || !!checkOf(key)); } return HAS_CHARGE.get(key); };
/** v1.8 被星锁打断的首领这回合的招式：失衡（没有伤害、没有目标；意图 / 预计受伤 / 改向计划都读它）。 */
const DAZE_MOVE = Object.freeze({ label: '失衡', kind: 'none', dazed: true });
export const moveOf = (e) => {
  if (!e.intentId) return null;
  if (e.dazed) return DAZE_MOVE;
  const m = ENEMIES[e.key].moves[e.intentId] || null;
  return m && e.ovr ? ascMove(e.key, e.intentId, m, e.ovr) : m;
};
/* 进阶改写（src/run/ascension.js 经 battleConfig 传 rules.asc = {sweep: {pct}, reveal: {every, max}}；局外成长岗 2026-11-21）：
 * planIntents 时把普通 / 精英战某个敌人本回合的单体招式改成"横扫两人（每人 pct%）"或"凝视：？"，记在 e.ovr（'sweep:60' | 'reveal'），
 * 下次定意图时清掉。改写只换 target / dmg，其余字段原样保留；同一（敌人, 招式, 改写）只建一份冻结对象（moveOf 很热）。
 * 没有 rules.asc 时 e.ovr 这个键都不存在（newEnemy 只在有 asc 时占位），状态与随机流逐位不变。 */
const ASC_MOVES = new Map();
function ascMove(key, id, m, ovr) {
  const k = key + '|' + id + '|' + ovr;
  let o = ASC_MOVES.get(k);
  if (o) return o;
  if (ovr === 'reveal') o = Object.assign({}, m, { target: 'reveal' });
  else { const pct = +ovr.split(':')[1] || 60; o = Object.assign({}, m, { target: 'all', dmg: Math.max(1, Math.floor((m.dmg || 0) * pct / 100)) }); }
  o = Object.freeze(o);
  ASC_MOVES.set(k, o);
  return o;
}
/** 能不能被进阶改写：普通单体攻击（固定数值、非蓄力 / 破盾 / 直取 / 条件减半 / 塞状态牌（R5 每人每回合 ≤ 1 张）），不改部件和首领。 */
const ascOk = (S, e, m) => !!(m && m.target === 'one' && m.dmg && !m.dmgFn && !m.charged && !m.breakAt && !m.halveIfShieldBroken
  && !m.halveIfSuppressed && !m.halveIfBothHit && !m.halveIfFlag && !m.halveIfTrapped && !m.fixed && !m.statusTo && !e.part && !ENEMIES[e.key].constellation && !ENEMIES[e.key].phase2);
const loopOf = (e) => { const d = ENEMIES[e.key]; return e.phase === 2 && d.phase2 ? d.phase2.loop : d.loop; };
/** 全部非部件敌人死亡。 */
export const mainsDead = (S) => S.enemies.every((e) => !e.alive || e.part);
const hasMarks = (e) => (e.marks.p1 || 0) > 0 || (e.marks.p2 || 0) > 0;
/** v1.8 底层配合协议·统一负面：任意颜色的星痕、灼烧、易伤、虚弱都算（谁施加的都算）。 */
export const hasDebuff = (e) => hasMarks(e) || (e.frost || 0) > 0 || (e.burn || 0) > 0 || (e.vuln || 0) > 0 || (e.weak || 0) > 0;

/** 能力牌常驻参数：p.powers 里各实例（含升级）同名数值字段之和。 */
export function powerSum(S, p, key) {
  let s = 0;
  for (const inst of p.powers) { const d = cardOf(S, inst); if (!d) continue; if (typeof d[key] === 'number') s += d[key]; else if (d[key] === true) s += 1; }
  return s;
}
/** 能力牌常驻参数（对象型）列表。 */
export function powerObjs(S, p, key) {
  const out = [];
  for (const inst of p.powers) { const d = cardOf(S, inst); if (d && d[key] && typeof d[key] === 'object') out.push(d[key]); }
  return out;
}
/** 对该玩家生效的遗物定义（个人 + 共鸣）。 */
export function relicsOf(S, p) {
  const R = S.relics;
  if (!R) return [];
  const ids = [...(R[p.id] || []), ...(R.shared || [])];
  return ids.map((id) => RELICS[id]).filter(Boolean);
}
/** 对该玩家生效的遗物某数值字段之和（true 记 1）。共鸣遗物"两人同时生效、只结算一次"的字段用 sharedRelic。 */
export function relicNum(S, p, key) {
  let s = 0;
  for (const r of relicsOf(S, p)) { const v = r[key]; if (typeof v === 'number') s += v; else if (v === true) s += 1; }
  return s;
}
/** 对该玩家生效的遗物某对象字段（第一个）。 */
export function relicObj(S, p, key) {
  for (const r of relicsOf(S, p)) if (r[key] && typeof r[key] === 'object') return r[key];
  return null;
}
/** 共鸣遗物（BattleConfig.relics.shared）的字段：整场只结算一次，计数放 state.rc。 */
export function sharedRelic(S, key) {
  const R = S.relics;
  if (!R) return 0;
  for (const id of R.shared || []) { const r = RELICS[id]; if (r && r[key]) return r[key]; }
  return 0;
}
const rcOf = (S) => S.rc || (S.rc = {});
const rUse = (o, id) => (o && o.rel && o.rel[id]) || 0;
const rAdd = (o, id, n = 1) => { const m = o.rel || (o.rel = {}); return (m[id] = (m[id] || 0) + n); };
const rSet = (o, id, v) => { const m = o.rel || (o.rel = {}); return (m[id] = v); };
function sharedRelicsOf(S) {
  const R = S.relics;
  return R ? (R.shared || []).map((id) => RELICS[id]).filter(Boolean) : [];
}
function consumeFirstDetDmg(S, p) {
  let dmg = 0;
  const names = [];
  for (const rl of relicsOf(S, p)) {
    if (rl.firstDetDmg && !rUse(p.bc, rl.id + ':dmg')) {
      rAdd(p.bc, rl.id + ':dmg', 1);
      dmg += rl.firstDetDmg;
      names.push(rl.name);
    }
  }
  return { dmg, names };
}

/* ---------- 搭档帮助（终幕：维迦的独行者、梭长的考题读；只在有 trackHelp 敌人在场时记，其余战斗的状态逐位不变）----------
 * 帮助 = 给搭档格挡 / 给搭档盖伏星 / 给搭档输送能量或抽牌 / 引爆了搭档的星痕 / 挺身（含晨星誓约）替搭档扛（HELP 的位）。
 * 记在本回合计数 tc（己方回合开始清零）：to.tc.helped = 收到的、from.tc.gave = 给出去的、自己给自己的记 selfg（考题有人倒下时用）。
 * 己方回合开始（兜底翻开等）不算（X.noHelp）。 */
const helpOn = (S) => S.enemies.some((e) => e.alive && ENEMIES[e.key].trackHelp);
const isPid = (r) => r === 'p1' || r === 'p2';
function noteHelp(X, from, to, kind) {
  if (X.noHelp || !from || !to || !isPid(from.id) || !isPid(to.id) || !helpOn(X.S)) return;
  if (from === to) { from.tc.selfg = (from.tc.selfg || 0) | kind; return; }
  to.tc.helped = (to.tc.helped || 0) | kind;
  from.tc.gave = (from.tc.gave || 0) | kind;
}
/** 维迦·独行者：这名玩家现在会不会吃"孤立 +N"——两人都在、本回合没得到搭档任何帮助、队伍里没有 noLoner 遗物（霍克的口信）。 */
export function lonerOn(S, p) {
  if (!p || S.players.p1.down || S.players.p2.down) return false;
  if (p.tc && p.tc.helped) return false;
  return !(relicNum(S, S.players.p1, 'noLoner') || relicNum(S, S.players.p2, 'noLoner'));
}
/** 星痕每色上限：基础 = RULES.markCap（恒星余烬：该玩家颜色的基础改为 4）；
 *  v1.7 构筑成长（卡牌与数值岗 2026-11-21）：再加上这名玩家的遗物 / 能力 markCapPlus 与本场卡牌累计的 markCapUp（星辰烙印）。 */
export function markCapOf(S, color) {
  const p = S.players[color];
  const k = p ? relicNum(S, p, 'ownMarkCap') : 0;
  const base = k ? Math.min(k, S.rules.markCap) : S.rules.markCap;
  return p ? base + relicNum(S, p, 'markCapPlus') + powerSum(S, p, 'markCapPlus') + ((p.bc && p.bc.markCapUp) || 0) : base;
}
/** 灼烧每敌上限（v1.7）：RULES.burnCap + 两人的遗物 / 能力 burnCapPlus + 两人本场卡牌累计的 burnCapUp（添薪）。灼烧不分颜色，上限对所有敌人一样。 */
export function burnCapOf(S) {
  let n = S.rules.burnCap;
  for (const p of playersOf(S)) n += relicNum(S, p, 'burnCapPlus') + powerSum(S, p, 'burnCapPlus') + ((p.bc && p.bc.burnCapUp) || 0);
  return n;
}
/** 转轮上限（v1.7 + 11.27 #1）：RULES.ammoCap(5) + 遗物 / 能力 ammoCapPlus + 本场卡牌累计的 ammoCapUp，硬封顶 RULES.ammoCapMax(8)。 */
export function ammoCapOf(S, p) {
  const base = S.rules.ammoCap;
  if (!p) return base;
  const raw = base + relicNum(S, p, 'ammoCapPlus') + powerSum(S, p, 'ammoCapPlus') + ((p.bc && p.bc.ammoCapUp) || 0);
  return Math.min(S.rules.ammoCapMax || 8, raw);
}
/** 满溢（v1.7）：星痕 / 灼烧 / 装填超过上限的部分，每层（发）改为 N 点直接伤害。
 *  N = 正在结算的那张牌 / 伏星的 spill（X.spill，只认它的主人）+ 这名玩家遗物与能力的 markSpill / burnSpill / loadSpill。 */
function spillRate(X, p, key) {
  if (!p) return 0;
  const S = X.S;
  return (X.spill && X.spillBy === p.id ? X.spill : 0) + relicNum(S, p, key) + powerSum(S, p, key);
}
/** 实付费用：X 费 = 当前能量；伏星在牧风人风铃的免费次数内为 0。selectors（卡面费用、canPlay）与结算共用。 */
export function costOf(S, p, c) {
  if (c.x) return p.energy;
  if (c.trap && c.cost > 0 && p && p.tc && p.tc.freeRetTrap > 0) return 0;
  if (c.trap && c.cost > 0 && p && relicsOf(S, p).some((rl) => rl.freeTraps && rUse(p.bc, rl.id) < rl.freeTraps)) return 0;
  return c.cost;
}
/** 凛 · 霜剑鞘：拔鞘实付费用（满 2 层鞘霜 −1 费，未满层不减费，最低 0；X 费仍消耗当前全部能量）。 */
export function sheathCostOf(S, p) {
  if (!p || !p.sheath) return 0;
  const c = cardOf(S, p.sheath);
  if (!c) return 0;
  if (c.x) return p.energy;
  const charge = p.sheath.charge || 0;
  const cap = (S.rules.sheath && S.rules.sheath.maxCharge) || 2;
  const disc = charge >= cap ? 1 : 0;
  return Math.max(0, costOf(S, p, c) - disc);
}
/** 唤醒费用（同心绳结 −1）。 */
export function reviveCostOf(S) { return Math.max(0, S.rules.reviveCost - (sharedRelic(S, 'reviveDiscount') || 0)); }
/** 这名玩家的伏星能不能盖在自己身前（双生星位：只能盖给搭档）。 */
export const trapSelfOk = (S, p) => !relicNum(S, p, 'partnerOnly');

/** 卡的目标类型（契约 CardDef.target）；模拟的占位卡没写 target 时按效果推断。 */
export function targetKind(c) {
  if (c.target) return c.target === 'partner' ? 'player' : c.target;
  if (c.trap) return 'player';
  if (c.aoe) return 'allEnemies';
  if (c.dmg) return 'enemy';
  if (c.blockAny) return 'player';
  if (c.block || c.str || c.draw) return 'self';
  return 'none';
}
/** 卡的类型（占位卡没写 type 时按效果推断）。 */
export const cardType = (c) => c.type || (c.trap ? 'trap' : c.power ? 'power' : c.dmg ? 'attack' : 'skill');
/** 卡的演出类型（契约 CardDef.fx；缺省：攻击 = slash，其余 = cast）。唯一一份：selectors.cardView、stage、fx 都用它。 */
export function cardFx(c) {
  if (!c) return 'slash';
  if (c.fx === 'slash' || c.fx === 'shot' || c.fx === 'cast') return c.fx;
  return cardType(c) === 'attack' ? 'slash' : 'cast';
}

/** 意图的目标（acting = 出手时：凝视：？此时掷随机数揭晓；只剩一人存活也照掷，与模拟一致）。不含改向（见 redirectPlan）。 */
export function targetsOf(S, e, m, acting) {
  const alive = alivePlayers(S);
  if (!alive.length || !m.target) return [];
  const byId = (id) => alive.find((p) => p.id === id);
  switch (m.target) {
    case 'all': return alive;
    case 'one': { if (e.tgt == null) return []; return [byId(e.tgt) || alive[0]]; }   // 未分配目标的不计入
    case 'reveal': {
      if (!acting) return alive;
      const r = alive[Math.floor(rngNext(S.rng) * alive.length)];   // 照常掷一次（随机流不变）
      return S.rules.revealBoth ? alive : [r];                       // 【仅模拟】--check 把"？"按同时打两人计入上限
    }
    case 'locked': return [byId(e.lock) || alive[0]];
    case 'marked': return [byId(S.marked) || alive[0]];
    case 'unlocked': { const u = alive.filter((p) => p.id !== e.lock); return [u[0] || alive[0]]; }
    case 'unmarked': { const u = alive.filter((p) => p.id !== S.marked); return [u.length ? u[e.step % u.length] : alive[0]]; }
    case 'other': {   // 打"搭档敌人（pairWith）这回合点名的"另一人（衡·夜衡的影缚）；搭档敌人不在 / 没点名时按自己的公平点名
      // 定意图时已锁定（e.otherTo，lockOther）：之后搭档那一下被援护 / 挺身改向也不换人，意图显示 = 结算；锁定的人已经不在场才按下面现算
      if (e.otherTo) { const lk = byId(e.otherTo); if (lk) return [lk]; }
      const pw = ENEMIES[e.key].pairWith, sib = pw ? S.enemies.find((x) => x.alive && x.key === pw && x.tgt) : null;
      if (sib) { const o = alive.find((p) => p.id !== sib.tgt); if (o) return [o]; }
      if (e.tgt == null) return [];
      return [byId(e.tgt) || alive[0]];
    }
    // 环暮·昼夜两面（第二幕首领岗 2026-11-21）：'day' = 朝昼面的那名角色（e.day），'night' = 另一名；朝向的人倒下时打存活者
    case 'day': return [byId(e.day) || alive[0]];
    case 'night': { const o = alive.find((p) => p.id !== e.day); return [o || alive[0]]; }
  }
  return [];
}

/** 意图每段伤害（已计力量、虚弱、星盾 / 星座减半、倒地 ×0.7；不含目标易伤）。乘法顺序与模拟一致（浮点结果逐位相同）。
 *  每段至少 1（CORE_REV 13）：虚弱 / 倒地 / 减半这类乘法不会把攻击打成 0（荧鳞鱼群「回旋」1 × 条数，虚弱或有人倒下时曾经整招 0 伤害）；
 *  只有力量等加减把每段压到 ≤ 0 时才是 0。 */
/** 敌人是否为首领（首领被冻结仍可攻击，仅降低 40% 伤害；普通与精英冻结时跳过并顺延原招）。 */
export const isBossEnemy = (e) => !!(e && ENEMIES[e.key] && ENEMIES[e.key].boss);
const frozenSkips = (e) => !!(e && e.frozen && !isBossEnemy(e));
/** 是否属于冻结/冻伤路线牌：仅该类卡牌从霜剑鞘拔鞘时附带额外冻伤（初始卡与非冻结流派拔鞘只享减费）。 */
export function isFrostRouteCard(c) {
  return !!(c && (c.route === 'R1' || c.frost || c.frostAll || c.frostHit || c.shatter || c.detFrost || c.frostIfArmor || c.linkFrost || c.armorBurst));
}

export function intentHit(S, e, m) {
  let d = m.dmgFn ? m.dmgFn(e, S) : m.dmg || 0;
  if (!d) return 0;
  d += e.str;
  if (e.nextPlus) d += e.nextPlus;   // 下一次出招 +N（持灯学徒点灯 / 衡的倾斜；第二幕 2026-11-21）：每段都加，出手后清零
  if (e.frost) d -= e.frost;         // 11.29 #8：减攻只认冻伤本身，不再经同心炉霜叠加灼烧导致首领攻击归零
  if (d <= 0) return 0;
  if (e.weak > 0) d *= 0.75;
  if (e.frozen && isBossEnemy(e)) d *= 0.6;   // 11.29 #9：首领被冻结仍可攻击，本回合伤害 −40%
  if (m.halveIfShieldBroken && e.shieldBroken) d *= 0.5;
  if (m.halveIfSuppressed) for (let i = 0; i < (e.suppressed || 0); i++) d *= 0.5;   // 星座压制：每层减半（第二幕"摆平"可到 2 层）
  if (m.halveIfBothHit && bothHit(S, e, m.halveIfBothHit)) d *= 0.5;
  if (m.halveIfFlag && e[m.halveIfFlag]) d *= 0.5;   // 条件减半（环暮·日落之咬：上一个玩家回合夜面的人打出 ≥ 3 层引爆 → e.nightDet）
  if (m.halveIfAtLeast && (e[m.halveIfAtLeast.key] || 0) >= m.halveIfAtLeast.n) d *= 0.5;   // 终幕·星潮吞没：这一涨潮回合引爆层数合计 ≥ n
  if (S.players.p1.down || S.players.p2.down) d *= S.rules.downMult;
  return Math.max(1, Math.floor(d));
}

/** 苍翼·落羽：这招打到身前有伏星的人时减半（伏星照常先翻开）。p = 目标玩家。 */
export function trapHalf(m, p, d) { return m && m.halveIfTrapped && p && p.traps.some(Boolean) ? Math.floor(d / 2) : d; }

/** 招式段数：hitsFn(e, S) 动态段数（第三幕荧鳞鱼群：段数 = 剩余条数；渊幕光雨 = 1 + 光点数），至少 1。 */
export function hitsOf(S, e, m) { return m.hitsFn ? Math.max(1, m.hitsFn(e, S) | 0) : (m.hits || 1); }
/** 招式格挡：blockFn(e, S) 动态格挡（鱼群聚团 3 × 条数）。 */
export function blockOf(S, e, m) { return m.blockFn ? Math.max(0, m.blockFn(e, S) | 0) : (m.block || 0); }
/** 按目标的加伤（第三幕，每段都加，在落羽减半之后、易伤之前）：
 *  plusIfNoTrap 目标身前没有伏星 → +N（渊鳗·缠绕；搭档给他盖伏星，意图立刻降回）；
 *  围猎（敌人定义 huntPlus）：其他存活的霜裔猎手锁定的就是这名玩家 → 每个 +N（只加单段的单体攻击；多段、"？"和横扫不加）。 */
export function tgtPlus(S, e, m, p) {
  if (!p) return 0;
  let n = 0;
  if (m.plusIfNoTrap && !p.traps.some(Boolean)) n += m.plusIfNoTrap;
  if (m.lonerPlus && lonerOn(S, p)) n += m.lonerPlus;   // 终幕·维迦的独行者：本回合没得到搭档帮助的人 +N（意图逐人显示）
  if (m.target !== 'all' && m.target !== 'reveal' && !m.hitsFn && !(m.hits > 1)) for (const x of S.enemies) if (x.alive && x !== e && x.lock === p.id && ENEMIES[x.key].huntPlus) n += ENEMIES[x.key].huntPlus;
  return n;
}

/** 衡·日夜交错：本玩家回合里自己和搭档敌人（pairWith）各受到 ≥ n 伤害（已倒下的一半视为满足）。 */
function bothHit(S, e, n) {
  const pw = ENEMIES[e.key].pairWith, sib = pw ? S.enemies.find((x) => x.key === pw) : null;
  return (e.tdmg || 0) >= n && (!sib || !sib.alive || (sib.tdmg || 0) >= n);
}

/* ---------- 改向（挺身 / 晨星誓约 / 援护；P9：每次攻击只改向一次）---------- */

/** 这一下能不能被改向：单体攻击、不是"？"（揭晓前不知道打谁）、不是直取。 */
const redirectable = (m) => !!(m && (m.dmg || m.dmgFn) && m.target && m.target !== 'all' && m.target !== 'reveal' && !m.fixed);

/** 当前可用的改向计数（视图预演与真结算共用同一套口径）。 */
function redirectCounters(S) {
  const c = { taunt: {}, oath: {}, cover: {} };
  for (const p of playersOf(S)) {
    c.taunt[p.id] = p.down ? 0 : p.taunt || 0;
    c.oath[p.id] = p.down ? 0 : p.oathLeft || 0;
    c.cover[p.id] = [];
    p.traps.forEach((t, i) => {
      if (!t) return;
      const d = cardOf(S, t);
      if (d && d.trap && d.trap.when === 'attackedSingle' && d.trap.redirect && t.by !== p.id) c.cover[p.id].push(i);
    });
    // 先翻盖得久的（同龄 slot 小的先）
    c.cover[p.id].sort((a, b) => (p.traps[b].age - p.traps[a].age) || (a - b));
  }
  return c;
}

/** 一次单体攻击（原目标 orig）按 援护 → 晨星誓约 → 挺身 的顺序找改向；找到就扣计数（cnt 是 redirectCounters 的副本）。 */
function findRedirect(S, orig, cnt) {
  if (!orig || orig.down) return null;
  const p = otherOf(S, orig);
  if (!p || p.down) return null;
  const cov = cnt.cover[orig.id];
  for (let k = 0; k < cov.length; k++) {
    const t = orig.traps[cov[k]];
    if (t && t.by === p.id) { const slot = cov.splice(k, 1)[0]; return { to: p.id, from: orig.id, cause: 'cover', slot }; }
  }
  if (cnt.oath[p.id] > 0) { cnt.oath[p.id]--; return { to: p.id, from: orig.id, cause: 'oath' }; }
  if (cnt.taunt[p.id] > 0) { cnt.taunt[p.id]--; return { to: p.id, from: orig.id, cause: 'taunt' }; }
  return null;
}

/** 本敌方回合（或即将到来的敌方回合）里还没出手的敌人，按出手顺序预演改向：{eid: {to, from, cause}}。 */
export function redirectPlan(S) {
  const cnt = redirectCounters(S), out = {};
  for (const e of aliveEnemies(S)) {
    if (e.acted || frozenSkips(e)) continue;
    const m = moveOf(e);
    if (!redirectable(m) || intentHit(S, e, m) <= 0) continue;
    const t = targetsOf(S, e, m, false);
    if (t.length !== 1) continue;
    const r = findRedirect(S, t[0], cnt);
    if (r) out[e.id] = r;
  }
  return out;
}

/** 某敌人当前意图的最终目标（含改向）。 */
function finalTargets(S, e, m, plan) {
  const r = plan && plan[e.id];
  if (r) return [S.players[r.to]];
  return targetsOf(S, e, m, false);
}

/** 某玩家在当前意图下将受到的伤害——规则版（读招式表，公平点名用；含改向；已扣冻伤，未扣格挡和霜铠，与 selectors.incoming 同口径）。 */
export function incomingRule(S, p) {
  let s = 0;
  const plan = redirectPlan(S);
  for (const e of aliveEnemies(S)) {
    const m = moveOf(e); if (!m || frozenSkips(e) || !(m.dmg || m.dmgFn)) continue;
    if (!finalTargets(S, e, m, plan).includes(p)) continue;
    const h0 = intentHit(S, e, m);
    if (h0 <= 0) continue;
    const perHit = Math.floor((trapHalf(m, p, h0) + tgtPlus(S, e, m, p)) * (p.vuln > 0 ? 1.5 : 1));
    s += perHit * hitsOf(S, e, m);
  }
  // CORE_REV 29：霜铠和格挡一样，在将受与结算里各扣一次，不参与公平点名（否则回合末尚未减半的霜铠会诱导多敌集火凛，也与 selectors.incoming 口径冲突）。
  return s;
}

/** 冻伤按每段基础伤害减算（同步兼容外部签名）。霜铠不在这里扣。 */
export function afterIceDefense(S, e, _p, hit, hits) {
  const frost = (e && e.frost) || 0;
  return Math.max(0, hit - frost) * hits;
}

export function intentTotal(S, e) {
  const m = moveOf(e); if (!m || !(m.dmg || m.dmgFn)) return 0;
  return intentHit(S, e, m) * hitsOf(S, e, m) * targetsOf(S, e, m, false).length;
}

/** 搭档 q 本回合是否被单体意图点名（守望类"给搭档格挡"用高档）。 */
export function isSingleTarget(S, q) {
  return aliveEnemies(S).some((e) => {
    const m = moveOf(e);
    return m && m.target !== 'all' && (m.dmg || m.dmgFn) && targetsOf(S, e, m, false).includes(q);
  });
}

/** 公平点名（红线 8）：预计受伤更少的玩家；平局换成该敌人上次没点名的那位；首次按生成序号轮换。 */
function pickFair(S, e) {
  const alive = alivePlayers(S);
  if (alive.length < 2) return alive[0] ? alive[0].id : null;
  const a = incomingRule(S, alive[0]), b = incomingRule(S, alive[1]);
  let id;
  if (a !== b) id = (a < b ? alive[0] : alive[1]).id;
  else if (e.lastTgt) id = alive.find((p) => p.id !== e.lastTgt).id;
  else id = alive[e.idx % 2].id;
  e.lastTgt = id;
  return id;
}

/** 引爆层数：目标身上搭档颜色的层数（双色引爆再加自己颜色）；不是引爆牌、0 层、本回合已被引爆满次数、不配合对照组时为 0。 */
export function detLayers(S, p, c, e) {
  if (!isDetCard(c) || S.rules.noCoop || !e) return 0;
  const q = otherOf(S, p);
  if ((e.detCount || 0) >= detCapOf(S, p)) return 0;
  let n = partnerMarks(S, p, e);   // v1.7：上限可被提高（星海无垠 / 星辰烙印），引爆按实际层数
  if (n && relicNum(S, p, 'halfDet')) n = Math.ceil(n / 2);   // 半月棱镜：只消耗一半（向上取整），按消耗的层数兑现
  if (c.detBoth) n += Math.min(e.marks[p.id] || 0, markCapOf(S, p.id));
  else if (!n) n = selfLayers(S, p, e);   // v1.8 独奏引爆：没有搭档星痕时引爆自己的（按比例）
  return n;
}
/** 每个敌人每回合可被 p 引爆的次数：detPerTurn + 本场破限（星陨连斩 / 连爆引信，至多 detCapMax）。 */
export function detCapOf(S, p) { return S.rules.detPerTurn + Math.min(S.rules.detCapMax || 0, (p && p.bc && p.bc.detCapUp) || 0); }
/** v1.8 成长 / 迎击加成：炽心弹每打出一次 +n（本场、至多 cap）；交锋射击每迎击成功一次 +n（至多 cap）。 */
export function cardGrowOf(p, c) {
  let g = 0;
  if (c.grow) g += Math.min(c.grow.cap, ((p.bc && p.bc.grow && p.bc.grow[c.id]) || 0) * c.grow.n);
  if (c.plusPerIntercept) g += Math.min(c.plusPerIntercept.cap, ((p.bc && p.bc.intercepts) || 0) * c.plusPerIntercept.n);
  return g;
}
/** 目标身上可被 p 引爆的搭档星痕层数（封顶；各玩各的对照组 = 0）。 */
export function partnerMarks(S, p, e) {
  const q = otherOf(S, p);
  if (!q || S.rules.indie) return 0;
  return Math.min(e.marks[q.id] || 0, markCapOf(S, q.id));
}
/** v1.8 独奏引爆的兑现层数：自己的星痕（封顶）× selfDet.pct%，向上取整；没开 / 没有 = 0。 */
export function selfLayers(S, p, e) {
  const sd = S.rules.selfDet;
  if (!sd || !sd.pct || S.rules.noCoop) return 0;
  const own = Math.min(e.marks[p.id] || 0, markCapOf(S, p.id));
  return own ? Math.ceil(own * sd.pct / 100) : 0;
}

/** 这次引爆后目标身上搭档星痕的变化 {old, left}（detonate 扣层与锻星分项共用这一份算式，CORE_REV 25）。
 *  半月棱镜：只扣一半（向上取整，按封顶后的层数）；keepHalf（极光贯星）：剩一半（向下取整）；星河不息（搭档的能力）：至少留 N 层（不足 N 层则不扣）。 */
export function partnerDetLeft(S, p, e, keepHalf) {
  const q = otherOf(S, p);
  if (!q) return { old: 0, left: 0 };
  const old = e.marks[q.id] || 0;
  const half = relicNum(S, p, 'halfDet') > 0;
  const lq = half ? Math.ceil(Math.min(old, markCapOf(S, q.id)) / 2) : 0;
  let left = keepHalf ? Math.floor(old / 2) : half ? old - lq : 0;
  const keepN = !q.down ? powerSum(S, q, 'markKeep') : 0;   // 星河不息（v1.5）：留 N 层（不足 N 层则不消耗）
  if (keepN) left = Math.max(left, Math.min(old, keepN));
  return { old, left };
}

// 锻星的双色收益只来自这次确实扣掉的搭档星痕（CORE_REV 25：原来按"可兑现层数"算，极光贯星+ 遇 5 层只扣 3 层、星河不息留 2 层扣 0 层，
// 加成却按 5 / 2 层给，终幕检定窗口每层 21 时多出 42）。双色引爆另外计入自己的层数；独奏引爆不扣搭档的，没有锻星分项。
// keepHalf 由调用方按这一次引爆的口径传（主目标 = 牌的 detKeepHalf；连锁引爆的副目标 = false，与 detonate 一致）。
function forgedDetBonus(S, p, c, e, layers, keepHalf) {
  if (!c.upgraded || !layers || !partnerMarks(S, p, e)) return 0;
  const { old, left } = partnerDetLeft(S, p, e, keepHalf);
  const used = Math.max(0, old - left);
  const exposed = !e.frozen && !e.dazed && isCheckMove(e, e.intentId)
    ? (checkOf(e.key).forgeDetPer || 0) : 0;
  return Math.min(layers, used) * ((S.rules.forgeDetPer || 0) + exposed);
}

/** 引爆加成（并入第一段的伤害）：层数 × 每层伤害（含"下一次引爆每层 +N"）。 */
export function detExtra(S, p, c, e) {
  const n = detLayers(S, p, c, e);
  if (!n) return 0;
  const hilt = relicObj(S, p, 'bigDetPlus');
  const per = (c.det || 0) + (c.detBoth || 0) + (p.detBoost || 0) + (hilt && n >= hilt.min && !(p.tc && p.tc.hilt) ? hilt.per : 0) + relicNum(S, p, 'detPer');   // v1.7 星座加护：引爆每层 +N
  return n * per + forgedDetBonus(S, p, c, e, n, !!c.detKeepHalf);
}

/** 出牌者每段伤害（力量、联动、虚弱；extra = 并入这一段的加成）。 */
export function perHitOf(S, p, c, extra = 0) {
  const q = partnerOf(S, p);
  let d = c.dmg + extra + p.str + (c.linkAtk && q && q.attacks > 0 ? c.linkAtk : 0) + cardGrowOf(p, c);
  if (c.dmgPlusBlock) d += Math.max(p.block, q ? q.block : 0);
  if (p.weak > 0) d *= 0.75;
  return Math.floor(d);
}
/** 预览分解（v1.4.1）：和 perHitOf 同一套算术，逐项记下来源；只在 apply(…, trace) 时调用。返回 {d, parts}，parts 求和 = d。 */
export function hitParts(S, p, c, extras) {
  const q = partnerOf(S, p);
  const parts = [{ k: 'base', label: '基础', v: c.dmg }];
  let d = c.dmg;
  for (const x of extras || []) if (x && x.v) { parts.push(x); d += x.v; }
  if (p.str) { parts.push({ k: 'str', label: '力量', v: p.str }); d += p.str; }
  const gw = cardGrowOf(p, c);
  if (gw) { parts.push({ k: 'grow', label: c.grow ? '成长' : '迎击加成', v: gw }); d += gw; }
  const la = c.linkAtk && q && q.attacks > 0 ? c.linkAtk : 0;
  if (la) { parts.push({ k: 'link', label: '连携', v: la }); d += la; }
  if (c.dmgPlusBlock) { const b = Math.max(p.block, q ? q.block : 0); if (b) { parts.push({ k: 'plusBlock', label: '加较高的格挡', v: b }); d += b; } }
  if (p.weak > 0) { const w = Math.floor(d * 0.75); if (w !== d) parts.push({ k: 'weak', label: '虚弱', v: w - d }); d = w; }
  return { d, parts };
}
/** 独立段（焰弹）的分解：同 segDmg。 */
function segParts(p, base, label, extras) {
  const parts = [{ k: 'shell', label, v: base }];
  let d = base;
  for (const x of extras || []) if (x && x.v) { parts.push(x); d += x.v; }
  if (p.str) { parts.push({ k: 'str', label: '力量', v: p.str }); d += p.str; }
  if (p.weak > 0) { const w = Math.floor(d * 0.75); if (w !== d) parts.push({ k: 'weak', label: '虚弱', v: w - d }); d = w; }
  return { d, parts };
}
/** 易伤（×1.5 向下取整）记成一项差值。 */
function vulnParts(e, r) {
  if (e.vuln > 0) { const v = Math.floor(r.d * 1.5); if (v !== r.d) r.parts.push({ k: 'vuln', label: '易伤', v: v - r.d }); r.d = v; }
  return r;
}
/** 不属于牌面基础伤害的一段（焰弹、满月斩末段加成之外的独立段）：只吃力量与虚弱。 */
function segDmg(p, base) {
  let d = base + p.str;
  if (p.weak > 0) d *= 0.75;
  return Math.floor(d);
}

/* ======================================================================
 * 意图显示（IntentView，存在 enemy.intent；core 维护，有变化就补发 INTENT）
 * ====================================================================== */

export function moveKind(m) {
  if (m.kind) return m.kind;
  if (m.dmg || m.dmgFn) return 'attack';
  if (m.block || m.blockFn) return 'defend';
  if (m.str) return 'buff';
  if (m.weakT || m.clogT || m.statusTo) return 'debuff';
  if (m.custom) return 'special';
  return 'none';
}

function viewTarget(S, e, m, plan) {
  if (!m.target) return null;
  const alive = alivePlayers(S);
  if (!alive.length) return null;
  if (m.target === 'all') return 'both';
  if (m.target === 'reveal') return alive.length >= 2 ? '?' : alive[0].id;
  const t = finalTargets(S, e, m, plan);
  return t.length ? t[0].id : null;
}

/** 重新计算某敌人的 IntentView（出手完 / 死亡 / 无意图时为 null）。键顺序固定（比较与校验和都依赖它）。
 *  redir：被改向时的原因（'taunt' 挺身 / 'oath' 晨星誓约 / 'cover' 援护），target 已是改向后的角色；from = 原目标。 */
export function intentView(S, e, plan) {
  if (!e.alive || e.acted) return null;
  const m = moveOf(e);
  if (!m) return null;
  if (frozenSkips(e)) return { move: e.intentId, label: '冻结 · ' + m.label + '顺延', kind: 'none', target: null, frozen: true };
  if (e.dazed) return { move: e.intentId, label: '失衡', kind: 'none', target: null, dazed: true };   // v1.8 星锁打断：这回合不出手
  if (plan === undefined) plan = redirectPlan(S);
  const v = { move: e.intentId, label: m.label, kind: moveKind(m) };
  if (e.frozen && isBossEnemy(e)) v.frozenBoss = true;
  if (m.dmg || m.dmgFn) { v.dmg = intentHit(S, e, m); v.hits = hitsOf(S, e, m); }
  v.target = viewTarget(S, e, m, plan);
  if (v.dmg && m.halveIfTrapped && (v.target === 'p1' || v.target === 'p2')) v.dmg = trapHalf(m, S.players[v.target], v.dmg);
  if (v.dmg && (v.target === 'p1' || v.target === 'p2')) v.dmg += tgtPlus(S, e, m, S.players[v.target]);   // 第三幕：缠绕 / 围猎（意图上的数已算好）
  if (v.target === '?') v.cands = alivePlayers(S).map((p) => p.id);
  if (m.breakAt || m.halveIfShieldBroken || m.halveIfBothHit || m.charged || isCheckMove(e, e.intentId)) v.charged = true;
  if (isCheckMove(e, e.intentId)) v.check = true;   // v1.9 压力检定：打不断有失败后果（interruptInfo.fail）
  if (m.block || m.blockFn) v.block = blockOf(S, e, m);
  const extra = [];
  if (v.frozenBoss) extra.push('frozen');
  if (m.weakT) extra.push('weakNext');
  if (m.clogT) extra.push('clog');
  if (m.statusTo) extra.push(m.statusTo);   // 第三幕状态牌：关键词键 = 状态牌 id（frostbite / dazzle / echoCard）
  if (m.str) extra.push('str');
  if (m.extra) for (const k of m.extra) extra.push(k);
  if (m.lonerPlus && (v.target === 'p1' || v.target === 'p2') && lonerOn(S, S.players[v.target])) extra.push('loner');   // 孤立 +N 生效中（搭档一帮就撤）
  if (m.fixed && (m.dmg || m.dmgFn)) extra.push('fixedAim');
  if (extra.length) v.extra = extra;
  const r = plan && plan[e.id];
  if (r) { v.redir = r.cause; v.from = r.from; }
  return v;
}

const sameArr = (a, b) => (!a && !b) || (a && b && a.length === b.length && a.every((x, i) => x === b[i]));
function sameIntent(a, b) {
  if (!a || !b) return a === b;
  return a.move === b.move && a.label === b.label && a.kind === b.kind && a.dmg === b.dmg && a.hits === b.hits
    && a.target === b.target && a.charged === b.charged && a.frozen === b.frozen && a.frozenBoss === b.frozenBoss
    && a.block === b.block && sameArr(a.cands, b.cands) && sameArr(a.extra, b.extra) && sameArr(a.iceDamage, b.iceDamage)
    && a.redir === b.redir && a.from === b.from;
}

/* ======================================================================
 * 结算上下文：X = { S, ev: 事件列表, H: 给敌人钩子用的改状态接口 }
 * ====================================================================== */

function emit(X, type, payload) {
  const ev = { type };
  for (const k in payload) ev[k] = payload[k];
  X.ev.push(ev);
}

export function mkCtx(S) {
  const X = { S, ev: [], H: null };
  X.H = {
    S,
    players: () => playersOf(S),
    setStatus: (u, key, value, src) => setStatus(X, u, key, value, src),
    addBlock: (u, n, src, cause) => addBlock(X, u, n, src, cause),
    hurt: (e, n) => hurtEnemy(X, e, n),
    kill: (e) => killEnemy(X, e),
    spawn: (key, extra) => spawn(X, key, extra, 0),
    pickFair: (e) => pickFair(S, e),
    hurtPlayer: (p, n, o) => hurtPlayer(X, p, n, o),
    // 清掉某单位的全部格挡（发 blockReset；霜冠「枪线」）
    clearBlock: (u) => { if (u && u.block) { u.block = 0; emit(X, EV.BLOCK_RESET, { targets: [u.id] }); } },
    // 塞一张状态牌进某人的弃牌堆（第三幕 R5；每人每个敌方回合 ≤ 1 张，超出改 3 伤害）
    addStatusCard: (p, id, src) => addStatusCard(X, p, id, src),
    // 终幕「归途星图」的段效果：回生命（发 status{key: 'hp'}）、自己获得能量（不计输送）
    heal: (p, n) => healPlayer(X, p, n),
    gainEnergy: (p, n) => giveEnergy(X, p, p, n, null),
  };
  return X;
}

/** 回复生命（不超过最大生命；已经高于最大生命的不压回去）。事件 status{target, key: 'hp', delta, value}（applyEvent 照常赋值）。 */
function healPlayer(X, p, n) {
  if (!p || p.down || !(n > 0)) return 0;
  const v = Math.min(Math.max(p.maxHp, p.hp), p.hp + n);
  if (v === p.hp) return 0;
  const d = v - p.hp;
  setStatus(X, p, 'hp', v, null);
  return d;
}

/** 钩子用：直接伤害一名玩家（不是攻击：不触发"被攻击时"伏星、不记点名伤害）。o = {blockable, src, cause, lethal}。
 *  lethal 缺省 false：最多把生命打到 1（玩家回合里发生时不会有人当场倒下；灯笼精爆灯用）。 */
function hurtPlayer(X, p, n, o) {
  const S = X.S;
  o = o || {};
  if (!p || p.down || n <= 0) return 0;
  const b = o.blockable ? Math.min(p.block, n) : 0;
  p.block -= b;
  const u = n - b, floor = o.lethal ? 0 : 1;
  const loss = Math.max(0, Math.min(u, p.hp - floor));
  p.hp -= loss; S.stats.loss[p.id] += loss;
  if (X.turnIn0) X.turnIn0[p.id] += n;
  emit(X, EV.DAMAGE, { src: o.src || null, target: p.id, amount: n, blocked: b, hpLoss: loss, hp: p.hp, block: p.block, hit: 1, hits: 1, kind: 'direct', cause: o.cause || 'passive' });
  return loss;
}

/** 状态牌（第三幕 R5）：塞进 p 的弃牌堆，新实例 uid 照常递增；事件 cardMove{to: 'discard', from: 敌人 id, cause: 'status'}（视图从敌人飞向弃牌堆）。
 *  同一名玩家每个敌方回合（X.stc，runEnemyTurn 开头清零）最多 1 张，超出的改成 3 点直接伤害（不可格挡、不致死，计入本回合单人受伤）。
 *  霜港的暖炉（statusWarm）：每场你第一次被塞状态牌时抽牌 + 格挡。没用到状态牌的遭遇不发事件、不耗随机数。 */
export const STATUS_OVER_DMG = 3;
function addStatusCard(X, p, id, src) {
  const S = X.S;
  if (!p || p.down || !defOf(S, id)) return false;
  const cnt = X.stc || (X.stc = { p1: 0, p2: 0 });
  if (cnt[p.id] >= 1) {
    hurtPlayer(X, p, STATUS_OVER_DMG, { blockable: false, src: src || null, cause: 'status', lethal: false });
    if (!X.turnIn0 && X.turnInAct) X.turnInAct[p.id] += STATUS_OVER_DMG;
    return false;
  }
  cnt[p.id]++;
  const inst = { uid: 'c' + S.nextUid++, id };
  p.discard.push(inst);
  emit(X, EV.CARD_MOVE, { pid: p.id, uid: inst.uid, id, to: 'discard', from: src || null, cause: 'status' });
  for (const wRl of relicsOf(S, p)) {
    const w = wRl.statusWarm;
    if (!w || p.bc.warm || rUse(p.bc, wRl.id)) continue;
    rAdd(p.bc, wRl.id, 1);
    if (w.draw) drawN(X, p, w.draw);
    if (w.block) addBlock(X, p, w.block, p.id, 'passive', X.bd ? [{ k: 'relic', label: wRl.name, v: w.block }] : null);
  }
  return true;
}

function setStatus(X, u, key, value, src) {
  const old = u[key];
  if (old === value) return;
  u[key] = value;
  const delta = typeof value === 'number' && typeof old === 'number' ? value - old : 0;
  emit(X, EV.STATUS, { target: u.id, key, delta, value, src: src == null ? null : src });
}

const BLOCK_LABEL = { card: '卡牌', trap: '伏星', soul: '星魂之助', passive: '遗物', enemy: '敌人' };
function addBlock(X, u, n, src, cause, parts) {
  if (!n) return;
  u.block += n;
  emit(X, EV.BLOCK, { target: u.id, delta: n, value: u.block, src: src == null ? null : src, cause });
  if (n > 0 && isPid(u.id) && isPid(src)) noteHelp(X, X.S.players[src], u, HELP.block);   // 终幕：给格挡算帮助（只在 trackHelp 敌人在场时记）
  if (X.bd) X.bd.push({ t: 'block', target: u.id, v: n, parts: parts || [{ k: cause, label: (cause === 'card' && X.card ? X.card.name : BLOCK_LABEL[cause] || cause), v: n }] });
  // 晶簇护腕：每回合你第一次获得格挡时（含搭档给的）额外 +N
  if (n > 0 && (u.id === 'p1' || u.id === 'p2') && !u.down && u.tc && !u.tc.bracer) {
    const k = relicNum(X.S, u, 'firstBlockPlus');
    if (k) {
      u.tc.bracer = 1; u.block += k; emit(X, EV.BLOCK, { target: u.id, delta: k, value: u.block, src: u.id, cause: 'passive' });
      if (X.bd) {
        const parts = relicsOf(X.S, u).filter(r => r.firstBlockPlus).map(r => ({ k: 'relic', label: r.name, v: r.firstBlockPlus }));
        X.bd.push({ t: 'block', target: u.id, v: k, parts });
      }
    }
  }
  // 首领钩子 onPlayerBlock（千须"拉回来"：搭档给被拖拽者格挡 → 拖拽 −1）：只在有这个钩子的敌人在场时调用
  if (n > 0 && (u.id === 'p1' || u.id === 'p2') && !u.down) {
    for (const e of X.S.enemies) { if (!e.alive) continue; const d = ENEMIES[e.key]; if (d.onPlayerBlock) d.onPlayerBlock(e, u, n, src == null ? null : src, X.H); }
  }
}

/** 刻印（颜色 = color）。银河剑阵：该玩家本回合第一次刻印额外 +N（回响、星魂不算"你刻印"）。 */
function addMark(X, e, color, n, by, cause) {
  const S = X.S, R = S.rules;
  if (!e.alive || n <= 0) return;
  if (by && (by === 'p1' || by === 'p2') && cause !== 'echo' && cause !== 'soul' && cause !== 'carry' && S.phase === 'player') {
    const p = S.players[by];
    if (p.tc && !p.tc.galaxy) { const k = powerSum(S, p, 'firstMarkPlus'); if (k) { n += k; p.tc.galaxy = 1; } }
  }
  const old = e.marks[color] || 0;
  const v = Math.min(markCapOf(S, color), old + n);
  e.marks[color] = v;
  if (v !== old) emit(X, EV.MARK, { target: e.id, color, delta: v - old, value: v, by, cause });
  if (v > old && cause === 'card') X.marked = true;
  if (v > old && ENEMIES[e.key].onMark) ENEMIES[e.key].onMark(e, color, v - old, cause, X.H);   // 终幕·经：本回合两色刻印
  // 星芒戒指：每回合你第一次单次刻印 ≥ min 层时抽牌（敌方回合里触发 = 下回合多抽）
  if ((by === 'p1' || by === 'p2') && cause !== 'echo' && cause !== 'soul' && cause !== 'carry') {
    const p = S.players[by], h = relicObj(S, p, 'bigMarkDraw');
    if (h && n >= h.min && !p.down && !p.tc.glint) {
      p.tc.glint = 1;
      if (S.phase === 'player') drawN(X, p, h.draw); else p.nextDraw = (p.nextDraw || 0) + h.draw;
    }
  }
  // v1.7 对轴：搭档本回合留在这个敌人身上的引信（引爆牌打在没星痕的目标上留下）→ 你刻下星痕后立即替他引爆；
  //           引线星盘：每回合你第一次刻下星痕后，搭档手里没有引爆牌 → 他从抽牌堆检索 1 张（计入输送抽牌上限）
  if ((by === 'p1' || by === 'p2') && color === by && v > old && e.alive && S.phase === 'player' && cause !== 'echo' && cause !== 'soul' && cause !== 'carry') {
    const o = otherOf(S, S.players[by]);
    if (o && !o.down && o.tc && o.tc.fuse && o.tc.fuse.e === e.id && (e.detCount || 0) < S.rules.detPerTurn && !S.rules.noCoop && !S.rules.indie) {
      const per = o.tc.fuse.per, n = Math.min(e.marks[color], markCapOf(S, color));
      o.tc.fuse = null;
      const { dmg: fuseDetDmg, names: fuseNames } = consumeFirstDetDmg(S, o);
      detonate(X, o, e, n * per + fuseDetDmg, null);
      const fp = X.bd ? vulnParts(e, { d: n * per + fuseDetDmg, parts: [{ k: 'det', label: `引信 ${n} 层 × ${per}`, v: n * per }, fuseDetDmg ? { k: 'relic', label: fuseNames.join('、'), v: fuseDetDmg } : null].filter(Boolean) }) : null;
      dealDamage(X, e, Math.floor((n * per + fuseDetDmg) * (e.vuln > 0 ? 1.5 : 1)), o.id, 1, 1, undefined, fp && fp.parts);
      afterDetonate(X, o, n, true);
    }
    const me = S.players[by];
    const cap = markCapOf(S, color), ce = v >= cap && old < cap && !me.tc.capE ? powerSum(S, me, 'capEnergy') : 0;   // v1.8 星律：每回合第一次刻到上限 +能量
    if (ce) { me.tc.capE = 1; giveEnergy(X, me, me, ce, null); }
    if (o && !o.down && !me.tc.tutor && relicNum(S, me, 'markTutor')) {
      me.tc.tutor = 1;
      const room = Math.max(0, S.rules.recvDrawCap - (o.recvD || 0));
      if (room > 0 && !o.hand.some((c) => isDetCard(cardOf(S, c))) && drawMatch(X, o, isDetCard, { fromDiscard: true })) { o.recvD = (o.recvD || 0) + 1; noteHelp(X, me, o, HELP.feed); }
    }
  }
  // v1.7 满溢：你刻下的你的星痕超过上限 → 超出的每层改为 N 点直接伤害（回响 / 星魂 / 转移来的不算）
  if ((by === 'p1' || by === 'p2') && color === by && cause !== 'echo' && cause !== 'soul' && cause !== 'carry' && old + n > v && e.alive) {
    const r = spillRate(X, S.players[by], 'markSpill');
    if (r > 0) hurtEnemy(X, e, (old + n - v) * r, 'spill');
  }
}

/** 灼烧（P14 / P16 / P17）：最多 burnCapOf 层（v1.7 可被提高）；by = 施加者（焰心发饰、统计用）。超出上限的部分按满溢结算（burnSpill / 牌的 spill）。 */
// 凛的资源与冰火联动。计数按当前战斗、持牌席位归属；可赠的职业牌也能由搭档使用。
export function iceCap(S, p, kind) {
  const ring = S.rules.rinPid === p.id ? S.rules.rinRings || 0 : 0;
  const base = kind === 'frost' ? 8 : 6;
  return base + ring + (p.bc[kind + 'Cap'] || 0) + powerSum(S, p, kind + 'Limit')
    + powerSum(S, p, 'allLimits') + relicNum(S, p, kind + 'Limit');
}
function iceStock(X, p, kind, n, from = p) {
  if (!p || p.down || !n) return;
  if (kind === 'armor' && from === p && p.bc && p.bc.armorRemnant) {
    n += p.bc.armorRemnant;
    p.bc.armorRemnant = 0;
  }
  if (kind === 'armor' && from !== p) {
    n = Math.min(n, 3 - (p.tc.armorReceived || 0));
    p.tc.armorReceived = (p.tc.armorReceived || 0) + n;
  }
  if (n > 0) setStatus(X, p, kind, Math.min(iceCap(X.S, p, kind), (p[kind] || 0) + n), from.id);
}
function spendIce(S, e, key) {
  const paired = sharedRelic(S, 'shareIceFire') && S.rules.rinBond === 'mended';
  return (e[key] || 0) + (paired ? e[key === 'frost' ? 'burn' : 'frost'] || 0 : 0);
}
function reduceBurn(X, e, n) {
  const old = e.burn || 0;
  if (!old || !n) return;
  const next = Math.max(0, old - n);
  if (e.burnBy) {
    const total = e.burnBy.p1 + e.burnBy.p2;
    const a = total ? Math.round(next * e.burnBy.p1 / total) : 0;
    e.burnBy = { p1: a, p2: next - a };
  }
  setStatus(X, e, 'burn', next, null);
}
function meltIce(X, e) {
  const n = Math.min(e.frost || 0, e.burn || 0);
  if (!n || !e.alive) return;
  X.S.stats.melt = (X.S.stats.melt || 0) + n;
  setStatus(X, e, 'frost', e.frost - n, null);
  reduceBurn(X, e, n);
  hurtEnemy(X, e, n * 4, 'melt');
}
function cancelIceFire(_X, _e, _key, n) {
  // CORE_REV 28：未和解不再相消，冷热冲击和相消带来的打断一并取消。和解后两种状态本来就共存；共享层数只来自稀有遗物或和解信物。
  return n;
}
function addFrost(X, e, n, by, opt) {
  if (!e?.alive || n <= 0 || !by) return;
  const S = X.S;
  if (by.bc && by.bc.frostRemnant) { n += by.bc.frostRemnant; by.bc.frostRemnant = 0; }
  n = cancelIceFire(X, e, 'burn', n, by);
  if (!e.alive || !n) return;
  const cap = iceCap(S, by, 'frost'), raw = (e.frost || 0) + n;
  setStatus(X, e, 'frost', Math.min(cap, raw), by.id);
  const spill = opt && opt.noSpill ? 0 : powerSum(S, by, 'frostSpill') + relicNum(S, by, 'frostSpill');
  if (raw > cap && spill) hurtEnemy(X, e, (raw - cap) * spill, 'spill');
  // 11.29 #9：基础冻结线提高至 8 层（不随冻伤上限提高；普通/精英顺延行动，首领仍可攻击但伤害 −40%）
  const threshold = Math.max(1, 8 - (e.freezeEase || 0) - relicNum(S, by, 'freezeEase') - powerSum(S, by, 'freezeLine'));
  if (!e.alive || e.frozen || e.iceCrack || e.frost < threshold) return;
  S.stats.freeze = (S.stats.freeze || 0) + 1;
  setStatus(X, e, 'frozen', 1, by.id);
  setStatus(X, e, 'frost', Math.floor(e.frost / 2), by.id);
  if (powerSum(S, by, 'onFreeze') && !by.tc.frostHeart) {
    by.tc.frostHeart = 1; giveEnergy(X, by, by, 1); drawN(X, by, 1);
  }
  for (const rl of relicsOf(S, by)) {
    if (!rl.firstFreeze || rUse(by.bc, rl.id)) continue;
    rAdd(by.bc, rl.id, 1);
    by.bc.firstFreeze = 1;
    giveEnergy(X, by, by, rl.firstFreeze);
    if (rl.freezeDraw) drawN(X, by, rl.freezeDraw);
  }
}
function useEdge(X, p, half) {
  const n = p.edge || 0;
  if (!n) return 0;
  if (p.tc && p.tc.nextHeavyFree > 0) { p.tc.nextHeavyFree--; return n; }   // 11.27 #6 映月：本回合下一张重斩不消耗凝锋
  if (relicNum(X.S, p, 'freeHeavy') && !p.tc.freeHeavy) { p.tc.freeHeavy = 1; return n; }
  const keepHalf = (half || relicNum(X.S, p, 'halfEdge')) ? Math.floor(n / 2) : 0;
  const keepN = relicNum(X.S, p, 'edgeKeep');
  const left = keepN ? Math.max(keepHalf, Math.min(n, keepN)) : keepHalf;
  if (left !== n) setStatus(X, p, 'edge', left, p.id);
  return n;
}
function iceCost(X, p, n, cause = 'iceBacklash') {
  if (n > 0 && p.hp > 1) {
    const loss = Math.min(p.hp - 1, n);
    X.S.stats.loss[p.id] += loss;
    p.hp -= loss;
    if (X.bd) X.bd.push({ t: 'dmg', target: p.id, amount: loss, blocked: 0, hpLoss: loss, overkill: 0, parts: [{ k: 'unseal', label: '解封代价', v: loss }] });
    emit(X, EV.DAMAGE, {
      src: null, target: p.id, amount: loss, blocked: 0, hpLoss: loss, hp: p.hp, block: p.block,
      hit: 1, hits: 1, kind: 'direct', cause,
      ...(cause === 'rinUnseal' ? { rings: X.S.rules.rinRings || 0 } : {}),
    });
  }
}
function addBurn(X, e, n, by, opt) {
  const S = X.S;
  if (!e || !e.alive || n <= 0) return;
  if (by) {
    const q = otherOf(S, by);
    for (const rl of relicsOf(S, by)) {
      const h = rl.burnPlusIfPartnerMark;
      if (h && hasDebuff(e) && (by.tc.hairpin || 0) < h.cap) { n += h.n; by.tc.hairpin = (by.tc.hairpin || 0) + 1; }   // v1.8：目标有负面（原：有搭档星痕）
    }
  }
  n = cancelIceFire(X, e, 'frost', n, by);
  if (!n || !e.alive) return;
  const old = e.burn || 0, v = Math.min(burnCapOf(S), old + n);
  const over = by && !(opt && opt.noSpill) ? old + n - v : 0;
  if (v !== old) {
    if (by) { e.burnBy = e.burnBy || { p1: 0, p2: 0 }; e.burnBy[by.id] += v - old; }
    setStatus(X, e, 'burn', v, by ? by.id : null);
  }
  if (over > 0) { const r = spillRate(X, by, 'burnSpill'); if (r > 0 && e.alive) hurtEnemy(X, e, over * r, 'spill'); }
}

/** 装填（溢出舍弃，Q10 A；v1.7：上限 ammoCapOf，有满溢加成时超出的每发改为对目标 / 生命最低的敌人 N 点直接伤害）。 */
function loadAmmo(X, p, n) {
  if (!p || p.down || n <= 0) return;
  const old = p.ammo || 0, v = Math.min(ammoCapOf(X.S, p), old + n);
  if (v !== old) setStatus(X, p, 'ammo', v, p.id);
  if (old + n > v) {
    const r = spillRate(X, p, 'loadSpill');
    const t = r > 0 ? (X.spillTgt && X.spillTgt.alive ? X.spillTgt : lowestEnemy(X.S)) : null;
    if (t) hurtEnemy(X, t, (old + n - v) * r, 'spill');
  }
}

/** 输送能量（P3）：from 给 to。to ≠ from 时计入接收方每回合上限；超额部分按 over（替代效果）结算给接收方。返回实际给到的能量。 */
function giveEnergy(X, from, to, n, over) {
  const S = X.S;
  if (!to || to.down || n <= 0) return 0;
  let give = n;
  if (from.id !== to.id) {
    const room = Math.max(0, S.rules.recvEnergyCap - (to.recvE || 0));
    give = Math.min(n, room);
    to.recvE = (to.recvE || 0) + give;
  }
  if (give) { to.energy += give; emit(X, EV.ENERGY, { pid: to.id, value: to.energy, max: to.maxEnergy }); }
  if (give && from.id !== to.id) noteHelp(X, from, to, HELP.feed);
  if (give < n && over && over.block) addBlock(X, to, over.block * (n - give), from.id, 'card');
  return give;
}
/** 输送抽牌（P3：接收方每回合额外抽牌 ≤ recvDrawCap）；from = to 时就是自己抽。 */
function giveDraw(X, from, to, n) {
  const S = X.S;
  if (!to || to.down || n <= 0) return;
  if (from.id !== to.id) {
    const room = Math.max(0, S.rules.recvDrawCap - (to.recvD || 0));
    n = Math.min(n, room);
    to.recvD = (to.recvD || 0) + n;
    if (n > 0) noteHelp(X, from, to, HELP.feed);
  }
  if (n > 0) drawN(X, to, n);
}

/** 引爆：先发 detonate，再成对发 consume / echo 两条 mark（delta 可为 0），计次。返回 echo 那条事件
 *  （这一击把目标打死时，resolveCard 给它补 lethal: true，视图据此不放"回响飞向搭档"）。
 *  opt.keepHalf：搭档星痕只减半（极光贯星）；opt.both：双色引爆、不留回响（双星交错）。 */
function detonate(X, p, e, extra, opt) {
  const S = X.S, R = S.rules, q = otherOf(S, p);
  const o = opt || {};
  if (!o.both && !partnerMarks(S, p, e) && selfLayers(S, p, e) > 0) return detonateSelf(X, p, e, extra);   // v1.8 独奏引爆
  const half = relicNum(S, p, 'halfDet') > 0;
  const lq0 = Math.min(e.marks[q.id] || 0, markCapOf(S, q.id)), lq = half ? Math.ceil(lq0 / 2) : lq0;   // v1.7：上限可被提高
  const lp = o.both ? Math.min(e.marks[p.id] || 0, markCapOf(S, p.id)) : 0;
  emit(X, EV.DETONATE, { by: p.id, target: e.id, color: q.id, layers: lq + lp, bonus: extra });
  const { old, left } = partnerDetLeft(S, p, e, !!o.keepHalf);   // 扣层与锻星分项同一份算式（半月棱镜 / 极光贯星 / 星河不息）
  e.marks[q.id] = left;
  emit(X, EV.MARK, { target: e.id, color: q.id, delta: e.marks[q.id] - old, value: e.marks[q.id], by: p.id, cause: 'consume' });
  const o2 = e.marks[p.id] || 0;
  if (o.both) {
    e.marks[p.id] = 0;
    emit(X, EV.MARK, { target: e.id, color: p.id, delta: -o2, value: 0, by: p.id, cause: 'consume' });
    emit(X, EV.MARK, { target: e.id, color: p.id, delta: 0, value: 0, by: p.id, cause: 'echo' });
  } else {
    let ep = 0;   // 回响音叉等（一件一记）：每件前 cap 张引爆牌回响 +n（按牌计数在 afterDetonate）
    for (const rl of relicsOf(S, p)) if (rl.echoPlus && rUse(p.bc, rl.id) < rl.echoPlus.cap) ep += rl.echoPlus.n;
    let echo = R.echo + ep + (o.echoUp || 0) + relicNum(S, p, 'echoBonus');   // v1.7 裂星突刺：这张牌的回响 +N；大成加护 echoBonus 再 +N，不占回响音叉的次数
    if (o.echoAll && lq > 0) echo = Math.max(echo, lq);   // 回天星陨 / 星火回响（v1.5）：这次引爆的回响 = 被引爆的层数（上限照常）
    // 双子星轨（共鸣，v1.4）：每个己方回合第一次有人引爆搭档星痕，回响 = 被引爆的层数（上限照常）
    if (lq > 0) for (const rl of sharedRelicsOf(S)) if (rl.mirrorEcho && rUse(rcOf(S), rl.id + ':turn') !== S.turn) { rSet(rcOf(S), rl.id + ':turn', S.turn); rcOf(S).orbitTurn = S.turn; echo = Math.max(echo, lq); }
    e.marks[p.id] = Math.min(markCapOf(S, p.id), o2 + echo);
    emit(X, EV.MARK, { target: e.id, color: p.id, delta: e.marks[p.id] - o2, value: e.marks[p.id], by: p.id, cause: 'echo' });
  }
  const echoEv = X.ev[X.ev.length - 1];
  e.detCount = (e.detCount || 0) + 1;
  S.stats.dets++;
  const dd = ENEMIES[e.key];
  if (lq > 0) noteHelp(X, p, q, HELP.det);   // 终幕：引爆搭档的星痕算帮助
  if (!o.both && dd.onMark && e.alive && e.marks[p.id] > o2) dd.onMark(e, p.id, e.marks[p.id] - o2, 'echo', X.H);   // 回响也算"刻下"（终幕·经）
  if (dd.onDet && e.alive) dd.onDet(e, p.id, lq + lp, X.H);   // 首领钩子（环暮：夜面的人打出 ≥ 3 层引爆 → 日落之咬减半）；在取 echoEv 之后，钩子发的事件不影响 lethal 标记
  return echoEv;
}

/** v1.8 独奏引爆：按自己的星痕兑现 selfLayers 层，不消耗、不计引爆次数、不留回响；发 detonate{self: true}，再成对发 consume / echo（delta 都是 0）。 */
function detonateSelf(X, p, e, extra) {
  const S = X.S, n = selfLayers(S, p, e), old = e.marks[p.id] || 0;
  emit(X, EV.DETONATE, { by: p.id, target: e.id, color: p.id, layers: n, bonus: extra, self: true });
  emit(X, EV.MARK, { target: e.id, color: p.id, delta: 0, value: old, by: p.id, cause: 'consume' });   // 独奏不消耗：星痕留给搭档（成对事件照发，delta = 0）
  emit(X, EV.MARK, { target: e.id, color: p.id, delta: 0, value: old, by: p.id, cause: 'echo' });
  const echoEv = X.ev[X.ev.length - 1];
  S.stats.dets++;   // 不计引爆次数（不占搭档引爆这个敌人的名额）
  const dd = ENEMIES[e.key];
  if (dd.onDet && e.alive) dd.onDet(e, p.id, n, X.H);
  return echoEv;
}

/** 一张牌引爆过之后（P8：收益按每张牌算一次）：呼应、备用弹匣、星核过载、黄铜星盘、星辉剑势。 */
function afterDetonate(X, p, maxLayers, consumedPartner) {
  const S = X.S, q = otherOf(S, p);
  p.tc.dets = (p.tc.dets || 0) + 1;
  const dd2 = !p.tc.detDraw ? powerSum(S, p, 'detDraw') : 0;   // v1.8 火控标定：每回合你第一次引爆后抽 N
  if (dd2 && S.phase === 'player') { p.tc.detDraw = 1; drawN(X, p, dd2); }
  // 引爆者自己的钩子（一件一记；firstDetDmg 由伤害引爆分支按 rl.id + ':dmg' 独立兑现，避免护持星环等无伤引爆吞掉 +6 伤害）
  for (const rl of relicsOf(S, p)) {
    if (rl.firstDetEnergy && !rUse(p.bc, rl.id)) {
      rAdd(p.bc, rl.id, 1);
      p.bc.firstDet = 1;
      giveEnergy(X, p, p, rl.firstDetEnergy, null);
    }
    if (rl.firstDetPartnerDraw && q && !q.down && S.phase === 'player' && rUse(p.bc, rl.id) < rl.firstDetPartnerDraw.cap) {
      rAdd(p.bc, rl.id, 1);
      drawN(X, q, rl.firstDetPartnerDraw.draw);
    }
  }
  { let g = 0, cap = 0;   // 同名能力叠加（CORE_REV 20）：够层数的每张各 +str，"每场至多"上限相加（之前共用一个计数、上限不变）
    for (const h of powerObjs(S, p, 'onBigDet')) { cap += h.cap; if (maxLayers >= h.min) g += h.str; }
    const k = Math.min(g, cap - (p.bc.bigDetStr || 0));
    if (k > 0) { p.bc.bigDetStr = (p.bc.bigDetStr || 0) + k; setStatus(X, p, 'str', p.str + k, p.id); } }
  for (const rl of relicsOf(S, p)) if (rl.echoPlus && rUse(p.bc, rl.id) < rl.echoPlus.cap) { rAdd(p.bc, rl.id, 1); p.bc.fork = (p.bc.fork || 0) + 1; }
  // 共鸣遗物（整场计数，一件一记）：双月吊坠（被引爆星痕的主人 +格挡）、双星信标（第一次引爆两人各抽 + 引爆者自己 +格挡）
  for (const rl of sharedRelicsOf(S)) {
    const moon = rl.detOwnerBlock;
    if (moon && consumedPartner && q && !q.down && rUse(rcOf(S), rl.id) < moon.cap) {
      rAdd(rcOf(S), rl.id, 1);
      rcOf(S).moon = (rcOf(S).moon || 0) + 1;
      addBlock(X, q, moon.block, p.id, 'passive', X.bd ? [{ k: 'relic', label: rl.name, v: moon.block }] : null);
    }
    if ((rl.firstDetDrawBoth || rl.firstDetSelfBlock) && !rUse(rcOf(S), rl.id)) {
      rAdd(rcOf(S), rl.id, 1);
      rcOf(S).beacon = 1;
      if (rl.firstDetDrawBoth && S.phase === 'player') for (const u of alivePlayers(S)) drawN(X, u, rl.firstDetDrawBoth);
      if (rl.firstDetSelfBlock && !p.down) addBlock(X, p, rl.firstDetSelfBlock, p.id, 'passive', X.bd ? [{ k: 'relic', label: rl.name, v: rl.firstDetSelfBlock }] : null);
    }
    // 双星和弦（共鸣，v1.4）：每个己方回合第一次有人引爆 ≥ min 层搭档星痕：两人各 +格挡、各抽
    const chord = rl.bigDetBoth;
    if (chord && consumedPartner && maxLayers >= chord.min && rUse(rcOf(S), rl.id + ':turn') !== S.turn) {
      rSet(rcOf(S), rl.id + ':turn', S.turn);
      rcOf(S).chordTurn = S.turn;
      for (const u of alivePlayers(S)) { addBlock(X, u, chord.block, p.id, 'passive', X.bd ? [{ k: 'relic', label: rl.name, v: chord.block }] : null); if (S.phase === 'player' && chord.draw) drawN(X, u, chord.draw); }
    }
  }
  // 呼应：搭档引爆了 q 的星痕（q 倒下时能力与遗物不触发）
  if (!consumedPartner || !q || q.down) return;
  q.tc.echoed = 1;   // 星尘沙漏读"上个己方回合搭档引爆过你的星痕"
  for (const rl of relicsOf(S, q)) {
    if (rl.sporeWeak && !rUse(q.bc, rl.id)) {
      rAdd(q.bc, rl.id, 1);
      q.bc.sporeEcho = 1;
      const se = enemyById(S, q.bc.sporeE);
      if (se && se.alive) setStatus(X, se, 'weak', se.weak + rl.sporeWeak.echo, q.id);
    }
    if (rl.firstEchoLoad && !rUse(q.bc, rl.id)) { rAdd(q.bc, rl.id, 1); q.bc.firstEcho = 1; loadAmmo(X, q, rl.firstEchoLoad); }
  }
  // 同名能力叠加（CORE_REV 20）：每张的"每回合至多"各算各的 = 上限相加（之前多张共用一个计数、上限不变，第二张只在第一次呼应时多抽）
  { let dr = 0, dc = 0, ld = 0, lc = 0;
    for (const h of powerObjs(S, q, 'onEcho')) { if (h.draw) { dr += h.draw; dc += h.cap; } if (h.load) { ld += h.load; lc += h.cap; } }
    if (dr) { const k = Math.min(dr, dc - (q.tc.echoDraw || 0)); if (k > 0) { q.tc.echoDraw = (q.tc.echoDraw || 0) + k; if (S.phase === 'player') drawN(X, q, k); } }
    if (ld) { const k = Math.min(ld, lc - (q.tc.echoLoad || 0)); if (k > 0) { q.tc.echoLoad = (q.tc.echoLoad || 0) + k; loadAmmo(X, q, k); } } }
  if (q.tc.pdb) {
    const b = q.tc.pdb; q.tc.pdb = null;
    if (b.energy) giveEnergy(X, q, q, b.energy, null);
    if (b.draw && S.phase === 'player') drawN(X, q, b.draw);
  }
  if (q.sheath) chargeSheath(X, q, S.rules.sheath.partnerDetCharge, 'echo');
}

/** 卡牌实例的事件载荷 {uid, id[, up]}（升级等实例信息随牌走，呈现状态才不会在演出期间丢掉 up）。 */
const instOut = (c) => (c.up != null ? { uid: c.uid, id: c.id, up: c.up } : { uid: c.uid, id: c.id });

/* ---------- 抽牌 ---------- */
function drawN(X, p, n) {
  const S = X.S, R = S.rules;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    emit(X, EV.DRAW, { pid: p.id, cards: batch, drawN: p.draw.length, discardN: p.discard.length });
    batch = [];
  };
  for (let i = 0; i < n; i++) {
    if (p.hand.length >= R.handMax) break;   // 手牌满：停止抽牌，不洗牌、不耗随机数
    if (!p.draw.length) {
      if (!p.discard.length) break;
      flush();
      const k = p.discard.length;
      p.draw = shuffled(p.discard, S.rng);
      p.discard = [];
      emit(X, EV.SHUFFLE, { pid: p.id, n: k, order: p.draw.map((c) => c.uid) });
    }
    const c = p.draw.pop();
    p.hand.push(c);
    batch.push(instOut(c));
  }
  flush();
}

/** 检索（v1.7 对轴，11.28 补齐弃牌堆取回）：先从抽牌堆（从顶往下）找第一张满足 pred 的牌放进手牌；
 *  若抽牌堆没有且 opt.fromDiscard 为真，则再从弃牌堆（从顶往下）取回（不洗牌、不耗随机数）。返回是否抽到。 */
function drawMatch(X, p, pred, opt) {
  const S = X.S;
  if (!p || p.down || p.hand.length >= S.rules.handMax) return false;
  for (let i = p.draw.length - 1; i >= 0; i--) {
    const d = cardOf(S, p.draw[i]);
    if (!d || !pred(d)) continue;
    const c = p.draw.splice(i, 1)[0];
    p.hand.push(c);
    emit(X, EV.DRAW, { pid: p.id, cards: [instOut(c)], drawN: p.draw.length, discardN: p.discard.length });
    return true;
  }
  if (opt && opt.fromDiscard) {
    for (let i = p.discard.length - 1; i >= 0; i--) {
      const d = cardOf(S, p.discard[i]);
      if (!d || !pred(d)) continue;
      const c = p.discard.splice(i, 1)[0];
      p.hand.push(c);
      emit(X, EV.DRAW, { pid: p.id, from: 'discard', cards: [instOut(c)], drawN: p.draw.length, discardN: p.discard.length });
      return true;
    }
  }
  return false;
}
/** 刻印牌（检索用）：带刻印 / 每段刻印 / 全体刻印的非伏星牌。 */
export const isMarkCard = (d) => !!(d && !d.trap && (d.mark || d.markHit || d.markAll));

/* ---------- 敌人受伤 / 死亡 / 生成 ---------- */
/** 打敌人一段（kind：'attack' 牌面攻击 | 'thorns' 反击 / 伏星伤害，后者不触发"受到攻击"类被动）。 */
function dealDamage(X, e, d, src, hit, hits, kind, parts, trapCard) {
  const S = X.S;
  if (!e.alive) return;
  // 护阵（第二幕巡卫偶，敌人定义 guardAura）：每个玩家回合，其他敌人各自受到的第一段攻击伤害 −50%（向下取整；引爆也算攻击）
  if ((!kind || kind === 'attack') && S.phase === 'player' && !e.guarded && d > 0 && S.enemies.some((x) => x.alive && x !== e && ENEMIES[x.key].guardAura)) {
    e.guarded = true;
    const nd = Math.floor(d / 2);
    if (X.bd) parts = (parts || [{ k: kind || 'attack', label: '伤害', v: d }]).concat([{ k: 'aura', label: '护阵 ×0.5', v: nd - d }]);
    d = nd;
  }
  // 昼鳞（第二幕首领环暮，敌人定义 dayScale）：朝昼面的那名角色（e.day）对它的攻击伤害每段 −50%（向下取整；引爆加成在第一段里一起减）；
  // 星痕、灼烧、合体技不受影响；连星「晨昏线」成立后本回合失效（e.dayOff）
  // dayScale = 保留的百分比（50 = 每段 −50%），整数运算
  const ds = ENEMIES[e.key].dayScale;
  if ((!kind || kind === 'attack') && src && src === e.day && !e.dayOff && d > 0 && ds) {
    const nd = Math.floor(d * ds / 100);
    if (X.bd) parts = (parts || [{ k: kind || 'attack', label: '伤害', v: d }]).concat([{ k: 'dayScale', label: `昼鳞 ×${ds / 100}`, v: nd - d }]);
    d = nd;
  }
  // 星障（v1.8 合体技）：首领开盘后受到的伤害 −ward%（向下取整；攻击 / 引爆 / 反击 / 伏星都算），合体技击碎后为 0
  if (e.ward > 0 && d > 0) {
    const nd = Math.floor(d * (100 - e.ward) / 100);
    if (X.bd) parts = (parts || [{ k: kind || 'attack', label: kind === 'thorns' ? '反击 / 伏星' : '伤害', v: d }]).concat([{ k: 'ward', label: `星障 −${e.ward}%`, v: nd - d }]);
    d = nd;
  }
  const hpPre = e.hp, blkPre = e.block;
  if (src) S.stats.dmgBy[src] += d;
  const m = moveOf(e);
  let broke = null;
  const bk = m && S.phase === 'player' && !e.dazed && !e.frozen ? breakAtOf(S, e, m) : 0;   // v1.8 统一打断：伤害阈值 → 这一招作废、失衡
  if (bk) {
    e.chargeDmg += d;
    if (e.chargeDmg >= bk && e.hp + e.block > d) { broke = { from: e.intentId, to: 'daze', by: 'damage' }; setStatus(X, e, 'dazed', 1, src || null); S.stats.breaks++; }   // 这一击就打死 / 打进下一阶段时不算打断（没有招可断，也不抢转阶段的演出）
  }
  if (S.phase === 'player') e.tdmg = (e.tdmg || 0) + d;   // 衡的天平 / 日夜交错读它（规则内部）
  const b = Math.min(e.block, d); e.block -= b; const u = d - b;
  if (e.shieldUp && e.block === 0) e.shieldBroken = true;
  const hp0 = e.hp;
  e.hp -= u;
  emit(X, EV.DAMAGE, { src: src || null, target: e.id, amount: d, blocked: b, hpLoss: Math.min(u, Math.max(hp0, 0)),
    hp: Math.max(e.hp, 0), block: e.block, hit, hits, kind: kind || 'attack', ...(trapCard ? { trapCard } : {}) });
  if (X.bd) {   // 预览分解：parts 求和 = amount；amount − blocked − overkill = hpLoss
    const hl = Math.min(u, Math.max(hpPre, 0));
    X.bd.push({ t: 'dmg', target: e.id, amount: d, blocked: b, hpLoss: hl, overkill: u - hl, blockPre: blkPre,
      parts: parts || [{ k: kind || 'attack', label: kind === 'thorns' ? '反击 / 伏星' : '伤害', v: d }] });
  }
  if (broke) emit(X, EV.INTENT_BROKEN, { eid: e.id, from: broke.from, to: broke.to, by: broke.by });
  const def = ENEMIES[e.key];
  if (def.onHit && (!kind || kind === 'attack')) def.onHit(e, d, u, X.H, src || null, hit || 1);   // 第 5 参 = 出手的玩家（鸣钟机楼的钟律按人统计）；第 6 参 = 这张牌的第几段（冰棱蛛蟹·棱刺）
  if (e.hp <= 0) zeroed(X, e);
  if (e.part && e.owner && !e.alive) clearCheck(X, e.owner, src);
}

/** v1.9 清场检定（checks adds）：检定招当回合（玩家回合）把它的部件全清掉 = 打断（失衡，同伤害阈值）。 */
function clearCheck(X, oid, src) {
  const S = X.S, o = enemyById(S, oid);
  if (!o || !o.alive || o.dazed || S.phase !== 'player' || !isCheckMove(o, o.intentId)) return;
  const ck = checkOf(o.key);
  if (!ck || !ck.adds || S.enemies.some((x) => x.alive && x.owner === o.id && x.key === ck.adds)) return;
  setStatus(X, o, 'dazed', 1, src || null); S.stats.breaks++;
  emit(X, EV.INTENT_BROKEN, { eid: o.id, from: o.intentId, to: 'daze', by: 'clear' });
}

/** v1.9 检定失败后果：rage 狂暴 +n（打断值上涨）/ block 当前阶段生命 × 比例的格挡 / heal 回复当前阶段生命 × 比例。发 checkFail {eid, move, fx}。 */
function checkFail(X, e) {
  const S = X.S, c = checkOf(e.key);
  if (!c) return;
  const f = c.fail, fx = {}, def = ENEMIES[e.key];
  if (f.rage) { fx.rage = f.rage; setStatus(X, e, 'rage', (e.rage || 0) + f.rage, e.id); }   // 狂暴：之后的检定招更难打断
  if (f.str) {
    const cap = def.strCap != null ? def.strCap : 99;
    const next = Math.min(cap, (e.str || 0) + f.str);
    if (next > (e.str || 0)) { fx.str = next - (e.str || 0); setStatus(X, e, 'str', next, e.id); }
  }
  if (f.block) { const n = Math.ceil(e.maxHp * f.block); fx.block = n; addBlock(X, e, n, e.id, 'enemy'); }
  if (f.heal) { const v = Math.min(e.maxHp, e.hp + Math.ceil(e.maxHp * f.heal)); if (v > e.hp) { fx.heal = v - e.hp; setStatus(X, e, 'hp', v, e.id); } }
  emit(X, EV_EXTRA.CHECK_FAIL, { eid: e.id, move: e.intentId, fx });
}

/** v1.8 被合体技「星锁」打断的首领：清掉失衡、这一招作废（循环前进一步；转阶段的喘息回合照常结束），发 dazed 事件（演出）。 */
function dazeSkip(X, e) {
  setStatus(X, e, 'dazed', 0, null);
  emit(X, EV_EXTRA.DAZED, { eid: e.id, move: e.intentId });
  if (e.intentId === 'awaken') e.transition = false; else e.step++;
  e.acted = true;
  if (e.intent) { e.intent = null; emit(X, EV.INTENT, { eid: e.id, intent: null }); }
}

/** 直接伤害（不走格挡 / 力量 / 易伤）。src = 这次伤害算谁的（缺省无归属：满溢 / 融化 / 合体技 / 敌人钩子照旧 src null）。
 *  CORE_REV 26：冷热冲击带 src（施加的一方，计入 stats.dmgBy）；它照常吃星障，但每次至少 1
 *  （原来 1 点 × 70% 向下取整 = 0，首领开盘后"灭火换打断"只剩打断进度、冲击伤害整个没了）。 */
function hurtEnemy(X, e, n, cause, label, src) {
  if (!e.alive) return;
  const n0 = n;
  if (cause !== 'combo' && cause !== 'const' && e.ward > 0 && n > 0) {   // 星障（v1.8）：满溢 / 连星伤害也减；合体技不减
    n = Math.floor(n * (100 - e.ward) / 100);
    if (cause === 'thermalShock' && n < 1) n = 1;
  }
  const hp0 = e.hp;
  if (X.S.phase === 'player') e.tdmg = (e.tdmg || 0) + n;
  e.hp -= n;
  if (src && X.S.stats.dmgBy[src] != null) X.S.stats.dmgBy[src] += n;
  const ev = { src: src || null, target: e.id, amount: n, blocked: 0, hpLoss: Math.min(n, Math.max(hp0, 0)),
    hp: Math.max(e.hp, 0), block: e.block, hit: 1, hits: 1, kind: 'direct' };
  if (cause) ev.cause = cause;   // 'combo'：合体技（只在有来源时带，旧事件流不变）
  emit(X, EV.DAMAGE, ev);
  if (X.bd) { const hl = Math.min(n, Math.max(hp0, 0)); X.bd.push({ t: 'dmg', target: e.id, amount: n, blocked: 0, hpLoss: hl, overkill: n - hl, blockPre: e.block, parts: [{ k: cause === 'spill' ? 'spill' : 'direct', label: label || (cause === 'spill' ? '满溢' : cause === 'melt' ? '融化' : '直接伤害'), v: n0 }].concat(n !== n0 ? [{ k: 'ward', label: `星障 −${e.ward}%`, v: n - n0 }] : []) }); }
  if (e.hp <= 0) zeroed(X, e);
}

/** 生命归零：首领阶段一转阶段二（溢出伤害结转，红线 7），否则死亡并触发死亡钩子。 */
function zeroed(X, e) {
  const S = X.S, def = ENEMIES[e.key], p2 = def.phase2;
  if (p2 && e.phase === 1) {
    const overflow = Math.min(0 - e.hp, p2.hp - 1);
    S.stats.overflow = overflow;
    const coef = def.part ? 1 : (e.hpCoef || actHpOf(S, e.key));
    const p2hp = Math.round(p2.hp * (def.part ? 1 : S.rules.hpMult * coef));
    e.phase = 2; e.maxHp = p2hp; e.hp = p2hp - Math.min(overflow, p2hp - 1); e.block = 0; e.shieldUp = false;
    e.step = 0; e.transition = true; e.intentId = 'awaken'; e.tgt = null;
    if (e.dazed) setStatus(X, e, 'dazed', 0, null);   // v1.8：转阶段清掉失衡（打断与转阶段同一击时，阶段二的喘息回合照常）
    e.chargeDmg = 0;
    emit(X, EV_EXTRA.ENEMY_PHASE, { eid: e.id, phase: 2, hp: e.hp, maxHp: e.maxHp, block: 0 });
    if (sharedRelic(S, 'phaseBlockBoth')) rcOf(S).bp = (rcOf(S).bp || 1) + 1;   // 星径终点的信标：首领进入新阶段（下个己方回合开始给格挡）
    if (def.constellation && def.constellation.phase === 2) openBoard(X, CK, ENEMIES, e);   // 伊瑟：阶段二开星座盘
    if (def.onPhase) def.onPhase(e, X.H);   // 首领转阶段钩子（苍翼回到低空、孢冠的孢囊枯萎、千灯灯落……）
    return;
  }
  const over = Math.max(0, 0 - e.hp);   // 溢出伤害（衡：两半都倒下时结转给合衡）
  const deadBurn = e.burn || 0;
  killEnemy(X, e);
  // 11.27 #7 爆燃火种重做：带灼烧的敌人死亡时，剩余灼烧转移给生命最低的存活敌人
  if (deadBurn > 0) {
    const holder = alivePlayers(S).find((u) => relicNum(S, u, 'burnTransfer'));
    const nextE = holder ? lowestEnemy(S) : null;
    if (nextE) addBurn(X, nextE, deadBurn, holder);
  }
  if (def.onDeath) def.onDeath(e, X.H, over);
  if (!e.part) enemyDeathTraps(X, e);
}

/** 死亡：星痕与灼烧一并清零（死者的记号没有任何规则会读；不清会留下"幽灵星痕"）。
 *  applyEvent 的 DEATH 分支同样清零，不另发 mark / status 事件。 */
function killEnemy(X, e) {
  if (!e.alive) return;
  e.alive = false; e.hp = 0; e.block = 0; e.intent = null;
  e.marks.p1 = 0; e.marks.p2 = 0;
  if (e.burn) e.burn = 0;
  emit(X, EV.DEATH, { target: e.id });
}

function newEnemy(S, key, hp, offset) {
  const def = ENEMIES[key], idx = S.enemies.length;
  const e = {
    id: 'e' + (idx + 1), key, name: def.name, hp, maxHp: hp, block: 0, alive: true, part: !!def.part,
    marks: { p1: 0, p2: 0 }, intent: null,
    str: 0, weak: 0, vuln: 0, plating: 0, lock: null, burn: 0, frost: 0, frozen: 0, iceCrack: 0, freezeEase: 0,
    // —— 以下是规则内部数据，视图不要读 ——
    idx, slot: S.enemies.filter((x) => familyOf(ENEMIES, x.key) === familyOf(ENEMIES, key)).length, step: offset, phase: 1, transition: false,
    intentId: null, tgt: null, lastTgt: null, acted: false, chargeDmg: 0, detCount: 0,
    owner: null, marked: null, shieldUp: false, shieldBroken: false, suppressed: 0, t: 0, tdmg: 0, burnBy: { p1: 0, p2: 0 },
    nextPlus: 0, guarded: false,
  };
  if (def.constellation && def.constellation.combo && S.rules.ward && S.rules.ward.pct > 0) { e.ward = 0; e.dazed = 0; }
  else if (hasCharge(key)) e.dazed = 0;
  if (checkOf(key)) e.rage = 0;   // v1.9 压力检定：狂暴层数占位   // v1.8 有 ✦ 蓄力招的敌人：失衡占位（可被伤害阈值打断）   // v1.8 星障 / 失衡：只在有合体技的首领身上占位（其余敌人状态逐位不变）
  if (S.rules.asc) e.ovr = null;   // 进阶改写（见 ascMove）：只在开了进阶改写的战斗里占位，缺省状态逐位不变
  return e;
}

/** 这一只的生命系数（具名身体优先于战斗档）。旧存档只有 actHp 时走 hpCoefOf 的回落。 */
export const actHpOf = (S, key) => hpCoefOf(S.rules, S.act || 1, S.tier, key);
/** 生成敌人：掷一次生命（固定生命的部件也掷，与模拟同序）；主体乘 hpMult × 系数，部件不乘。 */
function spawn(X, key, extra, offset) {
  const S = X.S, def = ENEMIES[key];
  if (!def) throw new Error('未知敌人 ' + key);
  const coef = def.part ? 1 : actHpOf(S, key);
  const ecMult = !def.part && S.rules.eclipseStrong ? STRONG.hp : 1;
  const mult = def.part ? 1 : S.rules.hpMult * coef * ecMult;
  const hp = Math.round((def.hp[0] + Math.floor(rngNext(S.rng) * (def.hp[1] - def.hp[0] + 1))) * mult);
  const e = newEnemy(S, key, hp, offset || 0);
  e.hpCoef = coef;
  if (extra && extra.owner) e.owner = extra.owner;
  if (extra && extra.host) e.host = extra.host;                                           // 长在某名玩家身前的部件（孢冠的孢囊）
  if (extra && extra.carry) e.hp = Math.max(1, e.hp - extra.carry);                       // 衡：两半溢出的伤害结转给合衡（红线 7）
  if (extra && extra.awaken) { e.transition = true; e.intentId = 'awaken'; }            // 生成即转阶段（喘息回合：不攻击）
  if (extra && extra.awaken && def.boss && sharedRelic(S, 'phaseBlockBoth')) rcOf(S).bp = (rcOf(S).bp || 1) + 1;   // 星径终点的信标：首领的下一段（合衡、维迦、经纬之心）
  S.enemies.push(e);
  if (def.init) def.init(e, X.H);
  emit(X, EV_EXTRA.SPAWN, { enemy: cloneJ(e) });
  if (def.constellation && !def.constellation.phase) openBoard(X, CK, ENEMIES, e);
  return e;
}

/* ---------- 意图 ---------- */
/** 比对全部敌人的 IntentView，有变化就写回并补发 INTENT。 */
function refreshIntents(X) {
  const S = X.S;
  const plan = redirectPlan(S);
  for (const e of S.enemies) {
    const v = intentView(S, e, plan);
    if (sameIntent(v, e.intent)) continue;
    e.intent = v;
    emit(X, EV.INTENT, { eid: e.id, intent: v ? cloneJ(v) : null });
  }
}

/** 定下回合意图（公平点名按生成顺序逐个分配，未分配的单体意图不计入预计受伤）。 */
function planIntents(X) {
  const S = X.S;
  if (S.rules.asc) { planIntentsAsc(X, S.rules.asc); return; }
  const planned = aliveEnemies(S).filter((e) => !e.deferredIntent);
  for (const e of planned) { e.intentId = null; e.tgt = null; }
  for (const e of planned) {
    const loop = loopOf(e);
    if (!loop.length) continue;
    const pm = ENEMIES[e.key].pickMove;   // 条件换招（鸣钟机楼：钟数到 0 → 鸣钟），返回 null 照循环走
    const id = e.transition ? 'awaken' : (pm && pm(e, X.H)) || loop[e.step % loop.length];
    e.intentId = id; e.chargeDmg = 0;
    const tk = ENEMIES[e.key].moves[id].target;
    if (tk === 'one' || tk === 'other') e.tgt = pickFair(S, e);
  }
  lockOther(S);
  for (const e of S.enemies) e.acted = false;
  refreshIntents(X);
}
/** 影缚类意图（target 'other'）在宣告时锁定目标 = 搭档敌人此刻点名的另一人（测试岗 2026-11-22，规则 bug 岗报）：
 *  以前出手时现算，日芒被援护 / 挺身改向后（出手时 e.tgt = 改向后的人）影缚就换去打"另一个"人，还可能再吃一次援护，
 *  意图上写的目标和实际不一致。只给本回合是 'other' 招的敌人写字段（别的敌人状态不多出键，不改其它首领的校验和）；不耗随机数。 */
function lockOther(S) {
  for (const e of aliveEnemies(S)) {
    if (e.deferredIntent) { delete e.deferredIntent; continue; }
    const m = moveOf(e);
    if (!m || m.target !== 'other') { if (e.otherTo) e.otherTo = null; continue; }
    e.otherTo = null;
    const t = targetsOf(S, e, m, false);
    e.otherTo = t.length ? t[0].id : null;
  }
}
/** 进阶版定意图（只在 rules.asc 时走；局外成长岗 2026-11-21）：先按原口径定招式与公平点名（与缺省同序），再挑改写——
 *  横扫（sweep）：第一个"改了之后两人本回合预计受伤都不超过本场上限（R2）"的单体攻击改成横扫两人（每人 pct%）；
 *  凝视（reveal）：只在"凝视回合"（下一回合序号 % every = 0）、本回合没有原生"凝视：？"时（R1′ 每回合至多 1 个），
 *  挑一个 ≤ max（格挡基准 EB，R1′）且按"同时打两人"计（revealBoth 口径）仍不超上限的单体攻击改"凝视：？"。
 *  预计受伤用 incomingRule（含力量、虚弱、倒地 ×0.7、易伤）；上限 = capsOf(本幕, 非蓄力)[本场档位]，减 margin 给敌方回合中途的加成（点灯、倾斜）留余量。 */
function planIntentsAsc(X, A) {
  const S = X.S, alive = aliveEnemies(S), planned = alive.filter((e) => !e.deferredIntent);
  for (const e of planned) { e.intentId = null; e.tgt = null; e.ovr = null; }
  for (const e of planned) {
    const loop = loopOf(e);
    if (!loop.length) continue;
    const pm = ENEMIES[e.key].pickMove;
    const id = e.transition ? 'awaken' : (pm && pm(e, X.H)) || loop[e.step % loop.length];
    e.intentId = id; e.chargeDmg = 0;
    const tk = ENEMIES[e.key].moves[id].target;
    if (tk === 'one' || tk === 'other') e.tgt = pickFair(S, e);
  }
  const base = (e) => (e.intentId ? ENEMIES[e.key].moves[e.intentId] || null : null);
  const cap = (capsOf(S.rules, S.act, false)[S.tier] || 1e9) - (A.margin || 0);
  const fits = () => alivePlayers(S).every((p) => incomingRule(S, p) <= cap);
  const tryOvr = (pick, ovr) => { for (const e of planned) { if (e.ovr || !pick(e)) continue; e.ovr = ovr; if (fits()) return; e.ovr = null; } };
  if (A.sweep) tryOvr((e) => ascOk(S, e, base(e)), 'sweep:' + (A.sweep.pct || 60));
  if (A.reveal && (S.turn + 1) % (A.reveal.every || 2) === 0 && !alive.some((x) => { const m = base(x); return m && m.target === 'reveal'; })) {
    tryOvr((e) => ascOk(S, e, base(e)) && intentHit(S, e, base(e)) * (base(e).hits || 1) <= (A.reveal.max || 10), 'reveal');
  }
  lockOther(S);
  for (const e of S.enemies) e.acted = false;
  refreshIntents(X);
}

/* ---------- 伏星 ---------- */
const trapRef = (owner, slot) => `${owner.id}#t${slot}`;
const freeSlot = (S, o) => { for (let i = 0; i < S.rules.trapSlots; i++) if (!o.traps[i]) return i; return -1; };

/** 离开伏星位：牌进盖牌人（by）的弃牌堆。衍生伏星（token）直接消失；双生星位：被触发（cause = 'trigger'）的回到盖牌人手牌
 *  （每回合 trapReturn 张，手牌满则照常进弃牌堆），发 draw{from: 伏星位}（applyEvent 照抽牌处理：抽牌堆里没有就直接进手牌）。 */
function clearTrap(X, owner, slot, cause) {
  const S = X.S, t = owner.traps[slot];
  owner.traps[slot] = null;
  emit(X, EV.TRAP_CLEAR, { owner: owner.id, slot, uid: t.uid, id: t.id, by: t.by });
  const d = cardOf(S, t);
  if (d && d.token) return;
  const byP = S.players[t.by];
  const ret = cause === 'trigger' && byP && !byP.down ? relicNum(S, byP, 'trapReturn') : 0;
  if (ret && (byP.tc.trapRet || 0) < ret && byP.hand.length < S.rules.handMax) {
    byP.tc.trapRet = (byP.tc.trapRet || 0) + 1;
    if (relicNum(S, byP, 'trapReturnFree')) byP.nextFreeTrap = (byP.nextFreeTrap || 0) + 1;   // 11.27 #7 双生星位：回手后下回合免费盖 1 张伏星
    byP.hand.push(instOut(t));
    emit(X, EV.DRAW, { pid: byP.id, cards: [instOut(t)], drawN: byP.draw.length, discardN: byP.discard.length, from: trapRef(owner, slot) });
    return;
  }
  const inst = instOut(t);
  S.players[t.by].discard.push(inst);
  emit(X, EV.CARD_MOVE, Object.assign({ pid: t.by }, instOut(t), { to: 'discard', from: trapRef(owner, slot) }));
}

/** 生命最低的存活非部件敌人（平局取生成序靠前的）。 */
function lowestEnemy(S) {
  let best = null;
  for (const e of aliveEnemies(S)) if (!e.part && (!best || e.hp < best.hp)) best = e;
  return best;
}

/** 翻开：trigger = 主效果，fallback = 兜底（卡定义里写明的数值）。格挡给伏星位所在的角色（持有者）；
 *  "你"= 盖牌人（by：星痕颜色、装填）；ctx.attacker = 触发它的敌人，ctx.target = 出手后那张牌的目标。 */
function flipTrap(X, owner, slot, cause, src, ctx) {
  const S = X.S, t = owner.traps[slot], d = cardOf(S, t), T = d.trap, by = S.players[t.by];
  const sp0 = [X.spill, X.spillBy, X.spillTgt];   // v1.7 满溢：伏星的 spill 只管它自己翻开时的装填 / 刻印 / 灼烧（目标 = 同一目标或攻击者）
  X.spill = cause !== 'fallback' ? T.spill || 0 : 0; X.spillBy = t.by; X.spillTgt = (ctx && (ctx.target || ctx.attacker)) || null;
  emit(X, EV.TRAP_FLIP, { owner: owner.id, slot, uid: t.uid, id: t.id, by: t.by, cause, src: src || null });
  const flipEv = X.ev[X.ev.length - 1];
  // 牧风人的信笛（v1.4，一件一记）：你盖的伏星翻开时，搭档下次抽牌多抽（每回合 1 次、每场 cap 次；己方回合里翻开就当场抽）
  if (by && !by.down) {
    const q = otherOf(S, by);
    if (q && !q.down) {
      for (const rl of relicsOf(S, by)) {
        const fl = rl.flipAllyDraw;
        if (!fl || rUse(by.tc, rl.id) || rUse(by.bc, rl.id) >= fl.cap) continue;
        rAdd(by.tc, rl.id, 1); rAdd(by.bc, rl.id, 1);
        by.tc.flute = 1; by.bc.flute = (by.bc.flute || 0) + 1;
        if (S.phase === 'player' && S.turn > 0) giveDraw(X, by, q, fl.draw); else q.nextDraw = (q.nextDraw || 0) + fl.draw;
      }
    }
  }
  const bothBlock = (n) => { addBlock(X, by, n, t.by, 'trap'); const q = otherOf(S, by); if (q && !q.down) addBlock(X, q, n, t.by, 'trap'); };
  if (cause === 'dawn') dawnFx(X, owner, by, t, T.dawn, owner.id !== t.by && by && !by.down && relicNum(S, by, 'fallbackX2') ? 2 : 1);   // v1.9 开局兑现（织星者的梭：盖在搭档身前的翻倍）
  else if (cause === 'fallback') {
    const f = T.fallback;
    // 织星者的梭（终幕）：你盖在搭档身前的伏星，兜底效果翻倍
    const k = owner.id !== t.by && by && !by.down && relicNum(S, by, 'fallbackX2') ? 2 : 1;
    if (f && typeof f === 'object') {
      if (f.block) addBlock(X, owner, f.block * k, t.by, 'trap');
      if (f.blockBoth) bothBlock(f.blockBoth * k);
      if (f.byBlock) addBlock(X, by, f.byBlock * k, t.by, 'trap');
      if (f.markLowest) { const e = lowestEnemy(S); if (e) addMark(X, e, t.by, f.markLowest * k, t.by, 'trap'); }
      if (f.burnLowest) { const e = lowestEnemy(S); if (e) addBurn(X, e, f.burnLowest * k, by); }   // v1.4.1 焰幕：生命最低的敌人灼烧
      if (f.load) loadAmmo(X, by, f.load * k);
    } else addBlock(X, owner, (f || 0) * k, t.by, 'trap');
  } else {
    const atk = ctx && ctx.attacker;
    if (T.armor) iceStock(X, owner, 'armor', T.armor, by);
    if (T.edge) iceStock(X, by, 'edge', T.edge);
    if (T.block) addBlock(X, owner, T.block, t.by, 'trap');
    if (T.blockBoth) bothBlock(T.blockBoth);
    if (T.byBlock) addBlock(X, by, T.byBlock, t.by, 'trap');
    if (atk && atk.alive && T.dmg) {
      const ab = T.armorStep ? Math.min(T.armorStep.cap, Math.floor((owner.armor || 0) / T.armorStep.step) * T.armorStep.per) : 0;
      dealDamage(X, atk, T.dmg + ab, t.by, 1, 1, 'thorns', null, t.id);
    }
    if (atk && atk.alive && T.mark) addMark(X, atk, t.by, T.mark, t.by, 'trap');
    if (atk && atk.alive && T.markBoth) { addMark(X, atk, 'p1', T.markBoth, t.by, 'trap'); addMark(X, atk, 'p2', T.markBoth, t.by, 'trap'); }
    if (atk && atk.alive && T.burn) addBurn(X, atk, T.burn, by);
    // v2 菲尔的伏星：shot / shotBurn 打"同一目标"（出手后那张牌的目标）；snipe 打意图伤害最高的敌人（敌方回合开始时，触发处已选好放进 ctx.target）
    const tg = ctx && ctx.target;
    if (tg && tg.alive && T.shot) dealDamage(X, tg, T.shot, t.by, 1, 1, 'thorns');
    if (tg && tg.alive && T.shotBurn) addBurn(X, tg, T.shotBurn, by);
    if (T.snipe) { const e = tg && tg.alive ? tg : threatEnemy(S); if (e) dealDamage(X, e, T.snipe, t.by, 1, 1, 'thorns'); }
    if (T.load) loadAmmo(X, by, T.load);
    if (T.markTarget && ctx && ctx.target && ctx.target.alive) addMark(X, ctx.target, t.by, T.markTarget, t.by, 'trap');
    if (T.energy) giveEnergy(X, by, owner, T.energy, T.over);
    if (T.draw) giveDraw(X, by, owner, T.draw);
    if (T.thorns && !owner.down) setStatus(X, owner, 'thorns', (owner.thorns || 0) + T.thorns, t.by);   // 守誓光环（v1.7）：身前角色本回合反击 +N（这次攻击就生效）
  }
  X.spill = sp0[0]; X.spillBy = sp0[1]; X.spillTgt = sp0[2];
  // v1.9 锻星「兼得」：伏星升级版被触发后留在原位，下一个己方回合开局照样兑现（盖牌人 bc.fired[uid]；不会再被触发）
  if (cause === 'trigger' && T.both && T.dawn && by && owner.traps[slot] === t && !owner.down) { (by.bc.fired || (by.bc.fired = {}))[t.uid] = 1; flipEv.fired = true; return; }   // CORE_REV 25：trapFlip 带 fired，呈现状态据此同步（trapView.fired 在演出期间也对）
  // 冻结时刻（第三幕首领遗物，一件一记）：每场前 N 次，你盖的伏星被触发（不含兜底）后留在原位，再保留一个敌方回合（可再触发一次）。
  if (cause !== 'fallback' && by && !by.down && owner.traps[slot] === t && !(by.bc.stay && by.bc.stay[t.uid] != null)) {
    const stayRl = relicsOf(S, by).find((rl) => rl.trapStay && rUse(by.bc, rl.id) < rl.trapStay);
    if (stayRl) {
      rAdd(by.bc, stayRl.id, 1);
      by.bc.trapStay = (by.bc.trapStay || 0) + 1;
      (by.bc.stay || (by.bc.stay = {}))[t.uid] = S.phase === 'enemy' ? S.turn + 1 : S.turn;
      return;
    }
  }
  clearTrap(X, owner, slot, cause);
}

/** v1.9 伏星开局兑现："身前角色" = owner（格挡 / 反击 / 抽牌 / 能量给它），"你" = by（装填 / 破限 / 引爆加成 / 灼烧给盖牌人）。
 *  能量：每人每回合从伏星至多拿 1（owner.tc.dawnE），多出来的每点换 5 格挡（不会做成无限回能）。 */
function dawnFx(X, owner, by, t, D, k) {
  const S = X.S;
  if (!D || !owner || owner.down) return;
  if (D.armor) iceStock(X, owner, 'armor', D.armor * k, by);
  if (D.edge) iceStock(X, by, 'edge', D.edge * k);
  if (D.iceSlash) {
    if (D.edgeCap) by.bc.edgeCap = (by.bc.edgeCap || 0) + D.edgeCap;
    const e = threatEnemy(S);
    if (e) dealDamage(X, e, (D.iceSlash + useEdge(X, by, false) * D.heavy) * k, by.id, 1, 1, 'thorns', null, t.id);
  }
  if (D.block) addBlock(X, owner, D.block * k, t.by, 'trap');
  if (D.blockBoth) for (const u of alivePlayers(S)) addBlock(X, u, D.blockBoth * k, t.by, 'trap');
  if (D.thorns) setStatus(X, owner, 'thorns', (owner.thorns || 0) + D.thorns * k, t.by);
  if (D.keepBlock) owner.tc.dawnKeep = 1;   // 星垣誓约：这回合结束（下个回合开始）格挡只减半
  if (D.energy) {
    const room = Math.max(0, 1 - (owner.tc.dawnE || 0)), n = Math.min(room, D.energy * k);
    if (n) { owner.tc.dawnE = (owner.tc.dawnE || 0) + n; owner.energy += n; emit(X, EV.ENERGY, { pid: owner.id, value: owner.energy, max: owner.maxEnergy }); }
    if (D.energy * k > n) addBlock(X, owner, 5 * (D.energy * k - n), t.by, 'trap');
  }
  if (D.draw) owner.nextDraw = (owner.nextDraw || 0) + D.draw * k;   // 开局兑现在起手抽牌之前：并进这回合的起手
  if (D.drawBoth) for (const u of alivePlayers(S)) u.nextDraw = (u.nextDraw || 0) + D.drawBoth * k;
  if (by && !by.down) {
    if (D.load) loadAmmo(X, by, D.load * k);
    for (const key of ['ammoCapUp', 'burnCapUp', 'markCapUp']) if (D[key]) by.bc[key] = (by.bc[key] || 0) + D[key] * k;   // 破限层数：本场上限 +N
    if (D.detBoost) setStatus(X, by, 'detBoost', (by.detBoost || 0) + D.detBoost * k, t.by);
    if (D.burnLowest) { const e = lowestEnemy(S); if (e) addBurn(X, e, D.burnLowest * k, by); }
  }
}

/** v1.9 兼得：这张伏星已经触发过、只等开局兑现。 */
const firedT = (S, t) => { const b = S.players[t.by]; return !!(b && b.bc.fired && b.bc.fired[t.uid]); };
/** 被攻击时：一次攻击行动只翻该角色身前一张"被攻击时"伏星（age 大的先，同龄 slot 小的先）。 */
function triggerAttacked(X, p, e) {
  const S = X.S;
  let best = -1;
  for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    const d = cardOf(S, t);
    if (!d || !d.trap || d.trap.when !== 'attacked' || firedT(S, t)) continue;
    if (best < 0 || t.age > p.traps[best].age) best = i;
  }
  if (best >= 0) flipTrap(X, p, best, 'trigger', e.id, { attacker: e });
}

/** 持有者打出攻击牌后（P10：每张牌只翻一张，先翻盖得久的）。 */
function triggerHolderAttack(X, p, target) {
  const S = X.S;
  let best = -1;
  for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    const d = cardOf(S, t);
    if (!d || !d.trap || d.trap.when !== 'holderAttack' || firedT(S, t)) continue;
    if (best < 0 || t.age > p.traps[best].age) best = i;
  }
  if (best >= 0) flipTrap(X, p, best, 'trigger', target ? target.id : null, { target });   // src = 这张牌的目标（火力掩护朝它开火；演出读 src）
}

/** 意图伤害（合计）最高的存活非部件敌人；平局取生成序靠前的。都不攻击时取生成序第一个（预判射击）。 */
function threatEnemy(S) {
  let best = null, bv = -1;
  for (const e of aliveEnemies(S)) { if (e.part) continue; const v = intentTotal(S, e); if (v > bv) { best = e; bv = v; } }
  return best;
}

/** 敌方回合开始时（清敌人格挡之后、灼烧之前）：每名存活角色身前的"敌方回合开始时"伏星全部翻开（预判射击）。 */
function triggerEnemyTurn(X) {
  const S = X.S;
  for (const p of alivePlayers(S)) for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    const d = cardOf(S, t);
    if (!d || !d.trap || d.trap.when !== 'enemyTurn' || firedT(S, t)) continue;
    const tg = threatEnemy(S);
    flipTrap(X, p, i, 'trigger', tg ? tg.id : null, { target: tg });
    if (mainsDead(S)) return;
  }
}

/** 回合开始时（抽完牌之后）：持有者身前的"回合开始时"伏星全部翻开。 */
function triggerTurnStart(X, p) {
  const S = X.S;
  for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    const d = cardOf(S, t);
    if (d && d.trap && d.trap.when === 'turnStart') flipTrap(X, p, i, 'trigger', null, null);
  }
}

/** 敌人倒下时（含灼烧致死）：每名存活角色身前的"敌人倒下时"伏星翻开。 */
function enemyDeathTraps(X, e) {
  const S = X.S;
  for (const p of alivePlayers(S)) for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    const d = cardOf(S, t);
    if (d && d.trap && d.trap.when === 'enemyDeath') flipTrap(X, p, i, 'trigger', e.id, { target: e });
  }
}

/* ---------- 倒下 ---------- */
/** 倒下：hp / 格挡 / 能量清零（星魂当回合坐着不动）。applyEvent 的 DOWN 分支同样清零，不另发 energy 事件（契约 §7 序列不变）。 */
function goDown(X, p) {
  const S = X.S;
  p.down = true; p.hp = 0; p.block = 0; p.energy = 0;
  S.stats.downs++;
  emit(X, EV.DOWN, { pid: p.id });
  for (let i = 0; i < p.traps.length; i++) if (p.traps[i]) clearTrap(X, p, i);   // 身前伏星离场：不兑现、不兜底
  if (p.sheath) {
    const inst = instOut(p.sheath);
    p.sheath = null;
    p.discard.push(inst);
    emit(X, EV_EXTRA.SHEATH_CLEAR, Object.assign({ pid: p.id }, inst));
    emit(X, EV.CARD_MOVE, Object.assign({ pid: p.id }, inst, { to: 'discard' }));
  }
  if (p.pickDiscard) setStatus(X, p, 'pickDiscard', 0, null);
  // 同心绳结：一人倒下时，另一人立即获得格挡
  const kb = sharedRelic(S, 'downBlock'), q = otherOf(S, p);
  if (kb && q && !q.down && q.hp > 0) addBlock(X, q, kb, q.id, 'passive', X.bd ? [{ k: 'relic', label: '同心绳结', v: kb }] : null);
  // 双股星丝（共鸣，终幕，一件一记）：每场一次，一人倒下时另一人立即获得自己最大生命 pct 的格挡并抽牌（敌方回合里抽的牌留到下回合）
  if (q && !q.down && q.hp > 0) for (const rl of sharedRelicsOf(S)) {
    const da = rl.downAid;
    if (!da || rUse(rcOf(S), rl.id)) continue;
    rAdd(rcOf(S), rl.id, 1);
    rcOf(S).thread = 1;
    const b = Math.floor(q.maxHp * da.pct);
    addBlock(X, q, b, q.id, 'passive', X.bd ? [{ k: 'relic', label: rl.name, v: b }] : null);
    if (da.draw) drawN(X, q, da.draw);
  }
}

/* ======================================================================
 * 回合流程
 * ====================================================================== */

/** 本回合计数（己方回合开始清零；规则内部）。 */
const freshTc = () => ({});

/** 己方回合开始：两人 ready / soulAidUsed / revealed 清零；先对每名存活玩家（p1 再 p2）
 *  清格挡 → 能量 → 虚弱 = 下回合虚弱 → 反击清零（荆棘光环再给）→ 伏星开局兑现 / 兜底；两人都兑现完（CORE_REV 25）再逐人
 *  抽 5 − 少抽（不低于 4，P12）→ 少抽清零 → 弹链装填 → "回合开始时"伏星；
 *  两人都做完后结算延迟能量（星潮涌动）；各敌人本回合引爆次数清零。 */
function startTurn(X) {
  const S = X.S, R = S.rules;
  X.noHelp = true;   // 回合开始的结算（兜底翻开、遗物）不算"搭档帮助"（终幕）
  S.turn++;
  emit(X, EV.TURN_START, { turn: S.turn });
  for (const p of playersOf(S)) { p.ready = false; p.soulAidUsed = false; p.revealed = false; }
  const echoedBy = {};   // 星尘沙漏：上个己方回合搭档引爆过你的星痕（tc 在第一段清零，第二段起手后才读）
  for (const p of playersOf(S)) {
    if (p.down) {
      // 「下个己方回合」仍会到来。星魂没有起手抽牌，但少抽和延迟虚弱都按原定回合到期。
      setStatus(X, p, 'weak', p.weakNext, null);
      setStatus(X, p, 'weakNext', 0, null);
      setStatus(X, p, 'clog', 0, null);
      if (p.intercept) setStatus(X, p, 'intercept', 0, null);
      if (p.detBoost) setStatus(X, p, 'detBoost', 0, null);
      p.tc = freshTc(); p.nextDraw = 0; p.pend = null;
      continue;
    }
    if (p.armor && !p.tc.keepArmor && !powerSum(S, p, 'noIceDecay') && !relicNum(S, p, 'keepArmor')) {
      const next = Math.max(0, p.armor - 1), lost = p.armor - next, cap = relicNum(S, p, 'armorRemnant');
      if (cap && lost > 0 && p.bc) p.bc.armorRemnant = Math.min(cap, (p.bc.armorRemnant || 0) + lost);
      setStatus(X, p, 'armor', next, p.id);
    }
    iceCost(X, p, powerSum(S, p, 'iceBacklash'), 'threeRingsBacklash');
    echoedBy[p.id] = !!(p.tc && p.tc.echoed);   // 星尘沙漏：上个己方回合搭档引爆过你的星痕
    const kpb = Math.max(Math.min(100, relicNum(S, p, 'keepBlockPct')), p.tc && p.tc.dawnKeep ? 50 : 0);   // v1.9 星垣誓约（伏星开局兑现）：这回合结束只减半   // v1.9 守势破限：中成留一半、大成全留（星座加护；不设上限）
    const kb = p.block ? Math.max(Math.min(p.block, powerSum(S, p, 'keepBlock')), Math.floor(p.block * kpb / 100)) : 0;   // v1.8 星垣：格挡不清空、至多保留 N（先清后补，事件成对）
    if (p.block) { p.block = 0; emit(X, EV.BLOCK_RESET, { targets: [p.id] }); }
    if (kb) addBlock(X, p, kb, p.id, 'passive', X.bd ? [{ k: 'keep', label: '星垣保留', v: kb }] : null);
    if (p.energy !== p.maxEnergy) { p.energy = p.maxEnergy; emit(X, EV.ENERGY, { pid: p.id, value: p.energy, max: p.maxEnergy }); }
    const wn = p.weakNext;
    setStatus(X, p, 'weak', wn, null);
    setStatus(X, p, 'weakNext', 0, null);
    p.attacks = 0; p.played = 0; p.spent = 0; p.recvE = 0; p.recvD = 0; p.tc = freshTc();
    if (p.detBoost) setStatus(X, p, 'detBoost', 0, null);
    if (p.nextFreeTrap) { p.tc.freeRetTrap = p.nextFreeTrap; p.nextFreeTrap = 0; }
    if (p.sheathUsed != null) p.sheathUsed = false;
    if (p.edge && p.edge >= iceCap(S, p, 'edge') && powerSum(S, p, 'quietEdge')) giveEnergy(X, p, p, 1);
    const kpt = Math.min(100, relicNum(S, p, 'keepThornsPct'));   // v1.9 反击破限：中成留一半、大成 / 荆棘王冠全留
    const th = powerSum(S, p, 'turnThorns') + Math.floor((p.thorns || 0) * kpt / 100);
    if ((p.thorns || 0) !== th) setStatus(X, p, 'thorns', th, th ? p.id : null);
    const it = powerSum(S, p, 'interceptTurn');
    if ((p.intercept || 0) !== it) setStatus(X, p, 'intercept', it, it ? p.id : null);   // 11.29 #4：单回合迎击到期清零，枪林能力每回合开始稳定补充迎击
    for (let i = 0; i < p.traps.length; i++) {
      const t = p.traps[i];
      if (!t) continue;
      const bs = S.players[t.by] && S.players[t.by].bc.stay, till = bs ? bs[t.uid] : undefined;
      if (till != null) { if (S.turn > till) { delete bs[t.uid]; clearTrap(X, p, i, 'stay'); } continue; }   // 冻结时刻：停留到期就离场（不再兜底）
      if (cardOf(S, t) && cardOf(S, t).trap && cardOf(S, t).trap.dawn) { const fd = firedT(S, t); if (fd) delete S.players[t.by].bc.fired[t.uid]; if (t.age >= 1 || fd) flipTrap(X, p, i, 'dawn', null, null); continue; }   // v1.9 开局兑现：盖下后的第一个己方回合开局
      if (t.age > R.trapKeep) flipTrap(X, p, i, 'fallback', null, null);
    }
  }
  // CORE_REV 25：两席的开局兑现（含「双星结界」两人各多抽）都先结算完，再分别起手抽牌。原来 p1 整套做完再 p2，
  // 盖在 p2 身前的双星结界+ 给 p1 的 2 张要拖到下一回合（P1 位开局两人各 7 张，P2 位开局 5 / 7）。
  for (const p of playersOf(S)) {
    if (p.down) continue;
    const n = R.handDraw - p.clog - relicNum(S, p, 'drawMinus');   // 星盘守望：每回合少抽（同少抽，不低于 4）
    const h0 = p.hand.length, base = Math.max(n, Math.min(R.drawFloor, R.handDraw)) + (p.nextDraw || 0);
    drawN(X, p, base);
    // 第三幕 R5：下限 4 按非状态牌计——起手抽到的非状态牌不足 4 张就补抽，直到够 4 张（或手牌满 / 牌堆空）。
    // 没有状态牌时起手至少抽 4 张，这里一步不走（不发事件、不耗随机数）。
    {
      const isSt = (c) => { const d = cardOf(S, c); return !!d && d.type === 'status'; };
      let non = p.hand.slice(h0).filter((c) => !isSt(c)).length;
      const floor = Math.min(R.drawFloor, R.handDraw);
      while (non < floor && p.hand.length < R.handMax && (p.draw.length || p.discard.length)) {
        const k = p.hand.length;
        drawN(X, p, 1);
        if (p.hand.length === k) break;
        if (!isSt(p.hand[p.hand.length - 1])) non++;
      }
    }
    p.nextDraw = 0;
    setStatus(X, p, 'clog', 0, null);
    const tl = powerSum(S, p, 'turnLoad');
    if (tl) loadAmmo(X, p, tl);
    triggerTurnStart(X, p);
    const etd = S.turn % 2 === 0 ? relicNum(S, p, 'evenTurnDraw') : 0;   // 星尘沙漏 v1.6：偶数回合单打也有的抽牌（兜底）
    if (etd) drawN(X, p, etd);
    for (const rl of relicsOf(S, p)) {
      const td = rl.turnDraw;
      if (td && S.turn === td.turn && !rUse(p.bc, rl.id)) {
        rAdd(p.bc, rl.id, 1);
        drawN(X, p, td.draw);
      }
    }
    const hg = echoedBy[p.id] && S.turn % 2 === 0 ? relicObj(S, p, 'evenTurnEcho') : null;
    if (hg) { if (hg.energy) giveEnergy(X, p, p, hg.energy, null); if (hg.draw) drawN(X, p, hg.draw); }
  }
  for (const p of playersOf(S)) {
    const pd = p.pend; p.pend = null;
    if (!pd || p.down) continue;
    if (pd.energyBoth) { giveEnergy(X, p, p, pd.energyBoth, null); const q = partnerOf(S, p); if (q) giveEnergy(X, p, q, pd.energyBoth, pd.over); }
  }
  for (const e of S.enemies) { e.detCount = 0; e.guarded = false; }
  if (S.turn === 1) firstTurnRelics(X);
  // 衡律徽章（共鸣，第二幕事件）：两人生命比例相差 ≥ 20% 时，每回合开始生命比例较低的一方 +格挡
  const bb = sharedRelic(S, 'balanceBlock');
  if (bb) {
    const al = alivePlayers(S);
    if (al.length === 2) {
      const r = (p) => p.hp / p.maxHp, lo = r(al[0]) <= r(al[1]) ? al[0] : al[1];
      if (Math.abs(r(al[0]) - r(al[1])) >= bb.gap) addBlock(X, lo, bb.block, lo.id, 'passive', X.bd ? [{ k: 'relic', label: '衡律徽章', v: bb.block }] : null);
    }
  }
  // 潮汐月石 / 同频星扣（共鸣，一件一记）：第 N 个己方回合开始时两人各 +能量（及抽牌）
  for (const rl of sharedRelicsOf(S)) {
    const tide = rl.turnBoth;
    if (tide && S.turn === tide.turn && !rUse(rcOf(S), rl.id)) {
      rAdd(rcOf(S), rl.id, 1);
      for (const p of alivePlayers(S)) { giveEnergy(X, p, p, tide.energy, null); if (tide.draw) drawN(X, p, tide.draw); }
    }
    const teb = rl.turnEnergyBoth;
    if (teb && S.turn === teb.turn && !rUse(rcOf(S), rl.id)) {
      rAdd(rcOf(S), rl.id, 1);
      for (const p of alivePlayers(S)) giveEnergy(X, p, p, teb.energy, null);
    }
  }
  phaseBeacon(X);
  // 终幕：敌人的己方回合开始钩子（梭长亮考题）、星位盘的指定图形 / 关闭星位（经纬盘 / 潮位盘）；没有这些配置时什么都不做
  for (const e of aliveEnemies(S)) { const d = ENEMIES[e.key]; if (d.onTurnStart) d.onTurnStart(e, X.H); }
  if (S.const) constTurnStart(X, CK, ENEMIES);
  X.noHelp = false;
}

/** 星径终点的信标（共鸣，终幕 phaseBlockBoth）：首领战每个阶段开始时两人各 +N 格挡（含守关的两段与经纬的三段）。
 *  阶段数 state.rc.bp（开场 1，转阶段 / 生成下一段 +1），已给到第几段 rc.bpg；在每个己方回合开始时补给（新阶段的喘息回合之后的第一个己方回合）。 */
function phaseBeacon(X) {
  const S = X.S, n = sharedRelic(S, 'phaseBlockBoth');
  if (!n || S.tier !== 'boss') return;
  const rc = rcOf(S), want = rc.bp || 1;
  if ((rc.bpg || 0) >= want) return;
  rc.bpg = want;
  for (const p of alivePlayers(S)) addBlock(X, p, n, p.id, 'passive', X.bd ? [{ k: 'relic', label: '星径终点的信标', v: n }] : null);
}

/** 每场第 1 回合（抽完牌后）：同心绳结（两人各格挡）、应急护盾核、星辉储能瓶、牧风人羽饰（你和搭档各多抽）。 */
function firstTurnRelics(X) {
  const S = X.S;
  let hk = 0; for (const id of (S.relics && S.relics.shared) || []) { const r = RELICS[id]; if (r && r.startBlockBoth) hk += r.startBlockBoth; }   // 同心绳结 / 索伦的发条钥匙
  if (hk) for (const p of alivePlayers(S)) addBlock(X, p, hk, p.id, 'passive');
  for (const p of alivePlayers(S)) {
    const b = relicNum(S, p, 'firstTurnBlock');
    if (b) addBlock(X, p, b, p.id, 'passive');
    const sa = relicNum(S, p, 'startArmor');
    if (sa) iceStock(X, p, 'armor', sa);
    const bb = relicNum(S, p, 'firstTurnBlockBoth');   // 第三幕事件「孩子们的画·两颗星」（临时增益）：你和搭档各 +N
    if (bb) { addBlock(X, p, bb, p.id, 'passive'); const q = partnerOf(S, p); if (q) addBlock(X, q, bb, p.id, 'passive'); }
    const en = relicNum(S, p, 'firstTurnEnergy');
    if (en) giveEnergy(X, p, p, en, null);
    const thin = relicObj(S, p, 'thinEnergy');   // v1.8 轻装星囊：牌组（抽牌堆 + 手牌 + 弃牌堆 + 剑鞘内牌）不超过 max 张
    if (thin && p.draw.length + p.hand.length + p.discard.length + (p.sheath ? 1 : 0) <= thin.max) giveEnergy(X, p, p, thin.n, null);
    const at = relicObj(S, p, 'atlasTop');   // 星图拓本（v1.4）：第 1 回合多抽
    if (at && at.draw) drawN(X, p, at.draw);
    const dr = relicNum(S, p, 'firstTurnDrawBoth');
    if (dr) { drawN(X, p, dr); const q = partnerOf(S, p); if (q) giveDraw(X, p, q, dr); }
    // 老啾的齿轮（终幕，商店）：每场开始把一张衍生牌（啾比的助攻）放进手牌（新实例，事件 draw；手牌满则不给）
    for (const rl of relicsOf(S, p)) {
      if (!rl.battleCard || !defOf(S, rl.battleCard) || p.hand.length >= S.rules.handMax) continue;
      const inst = { uid: 'c' + S.nextUid++, id: rl.battleCard };
      p.hand.push(inst);
      emit(X, EV.DRAW, { pid: p.id, cards: [instOut(inst)], drawN: p.draw.length, discardN: p.discard.length, from: 'relic' });   // from：不是从抽牌堆来的（applyEvent 照抽牌处理：抽牌堆里没有就直接进手牌）
    }
  }
}

/** 这一轮霜铠还能扣多少。层数不消耗；中途新获得的层数（反照 +1）还能再扣。 */
function absorbArmor(X, e, p, d) {
  if (d <= 0 || !(p.armor > 0)) return d;
  const S = X.S;
  if (!X.armorUsed) X.armorUsed = {};
  const used = X.armorUsed[p.id] || 0;
  const use = Math.min(Math.max(0, p.armor - used), d);
  if (use <= 0) return d;
  X.armorUsed[p.id] = used + use;
  if (!X.iceArmorHits) X.iceArmorHits = new Set();
  const key = e.id + '/' + p.id;
  if (!X.iceArmorHits.has(key)) {
    X.iceArmorHits.add(key);
    const rin = S.rules.rinPid ? S.players[S.rules.rinPid] : null;
    if (rin && !rin.down && rin.sheath) chargeSheath(X, rin, S.rules.sheath.armorHitCharge, 'armor');
    const reflect = powerSum(S, p, 'reflectFrost');
    if (reflect) { addFrost(X, e, reflect, p); if (!p.tc.reflectedIce) iceStock(X, p, 'armor', 1); p.tc.reflectedIce = 1; }
    if (!p.tc.armorBlock) {
      p.tc.armorBlock = 1;
      if (powerSum(S, p, 'armorDraw')) drawN(X, p, 1);
      if (relicNum(S, p, 'armorBlock')) addBlock(X, p, 1, p.id, 'passive');
      if (relicNum(S, p, 'armorFrost')) addFrost(X, e, 2, p);
    }
    const rDmg = relicNum(S, p, 'armorReflectDmg'), rCap = relicNum(S, p, 'armorReflectCap') || 2;
    if (rDmg > 0 && e.alive && (p.tc.armorRef || 0) < rCap) {
      p.tc.armorRef = (p.tc.armorRef || 0) + 1;
      dealDamage(X, e, rDmg, p.id, 1, 1, 'thorns');
    }
  }
  return d - use;
}

/** 敌人对一名玩家的一段伤害。 */
function hitPlayer(X, e, p, d, hit, hits, m, turnIn) {
  const S = X.S;
  if (p.tc && p.tc.halfDmg && d > 0) d = Math.floor(d / 2);   // 11.27 虚空星露：本回合受到的攻击伤害减半
  turnIn[p.id] += d;
  if (m.target !== 'all') S.stats.tgtDmg[p.id] += d;
  d = absorbArmor(X, e, p, d);
  if (S.simTrace) S.simTrace.push(`R${S.turn} ${e.name}.${e.intentId}->${p.id}:${d}`);
  // 同温层（第三幕，共鸣·规则改写）：每个敌方回合一次，被攻击且格挡不足 → 搭档剩余格挡的一半（向下取整）挪过来补缺口
  if (d > p.block && !X.isoUsed && sharedRelic(S, 'blockShare')) {
    const q = partnerOf(S, p), give = q ? Math.min(d - p.block, Math.floor(q.block / 2)) : 0;
    if (give > 0) {
      X.isoUsed = true;
      q.block -= give; emit(X, EV.BLOCK, { target: q.id, delta: -give, value: q.block, src: q.id, cause: 'passive' });
      p.block += give; emit(X, EV.BLOCK, { target: p.id, delta: give, value: p.block, src: q.id, cause: 'passive' });
    }
  }
  const b = Math.min(p.block, d); p.block -= b; const u = d - b;
  const loss = Math.min(u, Math.max(p.hp, 0));
  S.stats.loss[p.id] += loss;
  p.hp = Math.max(0, p.hp - u);
  emit(X, EV.DAMAGE, { src: e.id, target: p.id, amount: d, blocked: b, hpLoss: loss, hp: p.hp, block: p.block, hit, hits, kind: 'attack' });
  // 同缆（第二幕拽阶巨偶，敌人定义 cable）：一名玩家受到的未被格挡伤害，另一名存活玩家也受到其一半（向下取整；可被格挡；不是攻击）
  if (u > 1 && S.enemies.some((x) => x.alive && ENEMIES[x.key].cable)) {
    const q = otherOf(S, p);
    if (q && !q.down) {
      const d2 = Math.floor(u / 2);
      turnIn[q.id] += d2;
      const b2 = Math.min(q.block, d2); q.block -= b2; const u2 = d2 - b2, l2 = Math.min(u2, Math.max(q.hp, 0));
      S.stats.loss[q.id] += l2; q.hp = Math.max(0, q.hp - u2);
      emit(X, EV.DAMAGE, { src: e.id, target: q.id, amount: d2, blocked: b2, hpLoss: l2, hp: q.hp, block: q.block, hit: 1, hits: 1, kind: 'direct', cause: 'cable' });
    }
  }
}

/** 真结算的改向：用真计数找，扣计数（挺身发 status、援护翻开伏星），再触发守望之誓。 */
function applyRedirect(X, e, m, orig) {
  const S = X.S;
  if (!redirectable(m)) return null;
  const r = findRedirect(S, orig, redirectCounters(S));
  if (!r) return null;
  const to = S.players[r.to];
  if (r.cause === 'taunt') setStatus(X, to, 'taunt', to.taunt - 1, to.id);
  else if (r.cause === 'oath') {
    // 同名能力叠加（CORE_REV 20）：每张晨星誓约 = 每个敌方回合改向 1 次、那一次刻印它自己的层数（之前每次改向都刻所有誓约的层数之和，两张 = 改向 2 次 × 4 层）
    const L = powerObjs(S, to, 'oath'), mk = (L[Math.max(0, L.length - to.oathLeft)] || {}).mark || 0;
    to.oathLeft--;
    if (mk) addMark(X, e, to.id, mk, to.id, 'trap');
  } else if (r.cause === 'cover') flipTrap(X, orig, r.slot, 'trigger', e.id, { attacker: e });
  for (const h of powerObjs(S, to, 'onRedirect')) {
    if (h.block) addBlock(X, to, h.block, to.id, 'card');
    if (h.mark && e.alive) addMark(X, e, to.id, h.mark, to.id, 'trap');
  }
  S.stats.redirects = (S.stats.redirects || 0) + 1;
  return r;
}

/** 反击（每次攻击行动一次，不按段）：荆棘光环在挺身状态下翻倍。 */
/** v1.8 迎击：p 有迎击层数和焰弹 → 消耗各 1，对出手的敌人造成 interceptDmg + 力量（反击类伤害），返回这一击要减掉的伤害。发 intercept 事件（演出：子弹对撞）。 */
function interceptHit(X, p, e) {
  const S = X.S;
  if (!p || p.down || !(p.intercept > 0) || !(p.ammo > 0) || !e.alive) return 0;
  const d = Math.max(0, (S.rules.interceptDmg || 0) + (p.str || 0));
  setStatus(X, p, 'intercept', p.intercept - 1, p.id);
  setStatus(X, p, 'ammo', p.ammo - 1, p.id);
  p.bc.intercepts = (p.bc.intercepts || 0) + 1;
  emit(X, EV_EXTRA.INTERCEPT, { pid: p.id, eid: e.id, dmg: d });
  dealDamage(X, e, d, p.id, 1, 1, 'thorns', X.bd ? [{ k: 'intercept', label: '迎击', v: d }] : undefined);
  return d;
}

function thornsBack(X, p, e, redir) {
  const S = X.S;
  let n = p.thorns || 0;
  if (!n || p.down || !e.alive) return;
  if (powerSum(S, p, 'tauntDouble') && ((p.taunt || 0) > 0 || (redir && redir.cause === 'taunt' && redir.to === p.id))) n *= 2;
  emit(X, EV_EXTRA.THORNS_HIT, { pid: p.id, eid: e.id, dmg: n });   // v1.9「荆棘回刺」演出 + 跳字
  dealDamage(X, e, n, p.id, 1, 1, 'thorns');
  const tb = powerSum(S, p, 'thornsBlock');   // v1.9 星棘光纹：回刺时你获得格挡（反击 / 格挡两支互喂）
  if (tb && !p.down) addBlock(X, p, tb, p.id, 'passive', X.bd ? [{ k: 'power', label: '星棘光纹', v: tb }] : null);
  const tm = powerSum(S, p, 'thornsMark');   // 星棘光纹（v1.5）
  if (tm && e.alive && !S.rules.noCoop) addMark(X, e, p.id, tm, p.id, 'power');
}

/** 一个敌人出手。 */
function enemyAct(X, e, m, turnIn, flags) {
  const S = X.S, def = ENEMIES[e.key];
  S.acting = e.id;
  emit(X, EV.ENEMY_ACT, { eid: e.id, move: e.intentId, label: m.label, kind: moveKind(m) });
  let tg = targetsOf(S, e, m, true);
  if (m.target === 'reveal' && tg.length) {
    if (e.intent) e.intent.target = tg[0].id;
    emit(X, EV.TARGET_REVEAL, { eid: e.id, target: tg[0].id });
    // 澜的贝灯（第三幕事件，共鸣）："？"揭晓时没被打的那一位 +格挡、抽牌（在挨打之前到账；敌方回合里抽的牌留到下回合）
    const rv = sharedRelic(S, 'revealAid');
    const o = rv ? otherOf(S, tg[0]) : null;
    if (o && !o.down) {
      if (rv.block) addBlock(X, o, rv.block, o.id, 'passive', X.bd ? [{ k: 'relic', label: '澜的贝灯', v: rv.block }] : null);
      if (rv.draw) drawN(X, o, rv.draw);
    }
  }
  const ph = intentHit(S, e, m);
  let redir = null;
  if (ph > 0 && tg.length === 1) {
    redir = applyRedirect(X, e, m, tg[0]);
    if (redir) { tg = [S.players[redir.to]]; if (m.target === 'one') e.tgt = redir.to; }
    // 风铃兽的羽铃（一件一记）：每场第一次有人被单体攻击点名时，另一人 +格挡（在挨打之前到账）
    if (m.target !== 'all') for (const rl of sharedRelicsOf(S)) {
      if (!rl.firstSingleBlock || rUse(rcOf(S), rl.id)) continue;
      const o = otherOf(S, tg[0]);
      if (o && !o.down) { rAdd(rcOf(S), rl.id, 1); rcOf(S).fawn = 1; addBlock(X, o, rl.firstSingleBlock, o.id, 'passive', X.bd ? [{ k: 'relic', label: rl.name, v: rl.firstSingleBlock }] : null); }
    }
  }
  if (ph > 0) {
    if (m.breakAt || m.halveIfShieldBroken || m.halveIfBothHit || m.charged || isCheckMove(e, e.intentId)) flags.charged = true;
    const hits = hitsOf(S, e, m);
    for (const p of tg) {
      const php = trapHalf(m, p, ph) + tgtPlus(S, e, m, p);   // 第三幕：缠绕 / 围猎按目标加   // 落羽：出手那一刻身前有伏星（伏星照常先翻开）
      triggerAttacked(X, p, e);
      const cut = interceptHit(X, p, e);   // v1.8 迎击：对冲这次攻击的第一段（只抵消打向自己的伤害）
      for (let h = 0; h < hits; h++) hitPlayer(X, e, p, Math.max(0, Math.floor(php * (p.vuln > 0 ? 1.5 : 1)) - (h === 0 ? cut : 0)), h + 1, hits, m, turnIn);
      thornsBack(X, p, e, redir);
    }
  }
  if (ph > 0 && e.nextPlus) setStatus(X, e, 'nextPlus', 0, null);   // 下一次出招 +N 用掉了（非伤害招不消耗）
  if (m.weakT) for (const p of tg) setStatus(X, p, 'weakNext', Math.max(p.weakNext, m.weakT), e.id);
  if (m.clogT) for (const p of tg) setStatus(X, p, 'clog', p.clog + m.clogT, e.id);
  if (m.statusTo && e.alive) for (const p of tg) addStatusCard(X, p, m.statusTo, e.id);   // 第三幕：给这一招实际打到的人塞状态牌（改向后的那位）
  if (m.custom && e.alive) m.custom(e, X.H);
  if (m.setHigh != null && e.alive) {   // 苍翼·乘风：翼风 / 风暴旋之后高空，卷风 / 爪击之后低空；被逆风之翼压住的那一轮不起飞
    if (m.setHigh && e.grounded) setStatus(X, e, 'grounded', 0, null);
    else if ((e.high || 0) !== m.setHigh) setStatus(X, e, 'high', m.setHigh, e.id);
  }
  if ((m.block || m.blockFn) && e.alive) {
    let to = e;
    if (m.blockTo === 'lowest') {
      const al = aliveEnemies(S).filter((x) => !x.part);
      to = al.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || e;
    }
    addBlock(X, to, blockOf(S, e, m), e.id, 'enemy');
  }
  if (m.str && e.alive) setStatus(X, e, 'str', Math.min(e.str + m.str, def.strCap ?? 99), e.id);
  if (m.halveIfSuppressed && e.suppressed) setStatus(X, e, 'suppressed', 0, null);
  if (e.alive && isCheckMove(e, e.intentId)) checkFail(X, e);   // v1.9 压力检定：没被打断、出手了 → 失败后果
  if (e.intentId === 'awaken') e.transition = false; else e.step++;
  // 出手完：意图显示置空（规则内部的 intentId 保留到回合末重定）
  e.acted = true;
  if (e.intent) { e.intent = null; emit(X, EV.INTENT, { eid: e.id, intent: null }); }
  for (const p of playersOf(S)) if (!p.down && p.hp <= 0) goDown(X, p);
  refreshIntents(X);
  S.acting = null;
  emit(X, EV.ENEMY_ACT_END, { eid: e.id });
}

/** 灼烧结算（P14）：按生成顺序，每个有灼烧的敌人受到等层伤害（无视格挡、不是攻击，计入蓄力打断）；
 *  活着且身上有任一色星痕则保层，否则向下减半。伤害按施加层数比例计给施加者（P17，stats.burnDmg）。 */
function burnTick(X) {
  const S = X.S;
  const noDecay = alivePlayers(S).some((u) => powerSum(S, u, 'burnNoDecay') || relicNum(S, u, 'burnNoDecay'));   // 永燃星核（v1.5）；v1.9 星座大成·星火连射
  for (const e of aliveEnemies(S)) {
    if (!e.alive || !e.burn) continue;
    const burn = spendIce(S, e, 'burn');
    const d = e.ward > 0 ? Math.floor(burn * (100 - e.ward) / 100) : burn;   // 星障（v1.8）也减灼烧结算
    const bb = e.burnBy || { p1: 0, p2: 0 }, tot = bb.p1 + bb.p2;
    if (tot > 0) { const a = Math.round(d * bb.p1 / tot); S.stats.burnDmg.p1 += a; S.stats.burnDmg.p2 += d - a; }
    const hp0 = e.hp;
    e.hp -= d;
    emit(X, EV.DAMAGE, { src: null, target: e.id, amount: d, blocked: 0, hpLoss: Math.min(d, Math.max(hp0, 0)),
      hp: Math.max(e.hp, 0), block: e.block, hit: 1, hits: 1, kind: 'direct', cause: 'burn' });   // v1.8：灼烧结算不再计入打断（打断只看玩家回合）
    if (e.hp <= 0) { zeroed(X, e); continue; }
    if (sharedRelic(S, 'melt') && S.rules.rinBond === 'mended') meltIce(X, e);
    if (!e.alive) continue;
    if (!hasMarks(e) && !noDecay) {
      const v = Math.floor(e.burn / 2);
      if (!v) e.burnBy = { p1: 0, p2: 0 };
      setStatus(X, e, 'burn', v, null);
    }
  }
}

/** 余烬星火（星痕减半之后）：灼烧最高的存活敌人身上若没有你的星痕，你对它刻印 N。 */
function emberTick(X) {
  const S = X.S;
  for (const p of alivePlayers(S)) {
    const n = powerSum(S, p, 'ember');
    if (!n) continue;
    let best = null;
    for (const e of aliveEnemies(S)) if (e.burn > 0 && (!best || e.burn > best.burn)) best = e;
    if (best && !(best.marks[p.id] > 0)) addMark(X, best, p.id, n, p.id, 'ember');
  }
}

/** 所有玩家准备 → 弃整手（保留的牌留下）、虚弱清零 → 敌方回合（清敌人格挡 → 灼烧 → 星痕减半 → 余烬星火 → 逐个出手，一次算完）
 *  → 挺身过期、晨星誓约刷新 → 胜负判定 → 定下回合意图 → 下一个己方回合。 */
function runEnemyTurn(X) {
  const S = X.S, R = S.rules;
  // 比翼双星：本回合两人都引爆过 → 下回合两人各多抽
  {
    const ps = playersOf(S);
    const both = ps.every((p) => (p.tc && p.tc.dets) > 0);
    if (both) for (const p of ps) { const k = powerSum(S, p, 'bothDetDraw'); if (k) for (const o of ps) o.nextDraw = (o.nextDraw || 0) + k; }
    // 共鸣星核：本回合两人都引爆过 → 两人各 +格挡
    const rb = sharedRelic(S, 'bothDetBlock');
    if (rb && both && ps.every((p) => !p.down)) for (const p of ps) addBlock(X, p, rb, p.id, 'passive');
  }
  for (const p of alivePlayers(S)) {
    if (!p.attacks && powerSum(S, p, 'quietEdge')) iceStock(X, p, 'edge', powerSum(S, p, 'quietEdge'));
    if (p.energy && relicNum(S, p, 'bankEdge')) iceStock(X, p, 'edge', Math.min(relicNum(S, p, 'edgeBankMax'), p.energy * relicNum(S, p, 'bankEdge')));
    if (p.sheath) iceStock(X, p, 'armor', R.sheath.endArmor);
  }
  // 浮岩护符：你的回合结束时没有格挡 → 搭档 +格挡；星盾凝露：回合结束常驻格挡
  for (const p of alivePlayers(S)) {
    const k = relicNum(S, p, 'endNoBlockAlly'), q = partnerOf(S, p);
    if (k && q && p.block === 0) addBlock(X, q, k, p.id, 'passive');
    if (p.bc && p.bc.endBlock) addBlock(X, p, p.bc.endBlock, p.id, 'passive');
  }
  // 诅咒（v1.4）：回合结束时在手 → 失去生命（直接失去，不吃格挡；不会因此倒下）
  for (const p of alivePlayers(S)) {
    let n = 0;
    let cl = 0;
    for (const c of p.hand) { const d = cardOf(S, c); if (d && d.endInHandHp) n += d.endInHandHp; if (d && d.endInHandClog) cl += d.endInHandClog; }
    if (cl) setStatus(X, p, 'clog', p.clog + cl, p.id);   // 拂晓烙印（第二幕事件诅咒）：下回合少抽，受少抽下限 4 约束
    const loss = Math.min(n, Math.max(0, p.hp - 1));
    if (!loss) continue;
    p.hp -= loss; S.stats.loss[p.id] += loss;
    emit(X, EV.DAMAGE, { src: null, target: p.id, amount: loss, blocked: 0, hpLoss: loss, hp: p.hp, block: p.block, hit: 1, hits: 1, kind: 'direct', cause: 'curse' });
  }
  // 状态牌（第三幕）：回合结束时在手且 endInHandExhaust（冻伤 / 炫目）→ 消耗（事件同拂除：cardMove{to: 'exhaust', fromHand: true}）
  for (const p of playersOf(S)) {
    for (let i = p.hand.length - 1; i >= 0; i--) {
      const d = cardOf(S, p.hand[i]);
      if (!d || !d.endInHandExhaust) continue;
      const inst = p.hand.splice(i, 1)[0];
      p.exhaust.push(inst);
      emit(X, EV.CARD_MOVE, Object.assign({ pid: p.id }, instOut(inst), { to: 'exhaust', fromHand: true }));
    }
  }
  for (const p of playersOf(S)) {
    if (!p.hand.length) continue;
    const keep = [], uids = [];
    // 星盘守望：自动保留手里费用最高的至多 N 张（同费按手牌顺序；本来就保留的牌不占名额）
    const kh = p.down ? 0 : relicNum(S, p, 'keepHand');
    let kept = null;
    if (kh) {
      const cand = p.hand.map((c, i) => ({ c, i, d: cardOf(S, c) })).filter((o) => o.d && !o.d.retain);
      cand.sort((a, b) => ((b.d.x ? p.maxEnergy : b.d.cost) - (a.d.x ? p.maxEnergy : a.d.cost)) || (a.i - b.i));
      kept = new Set(cand.slice(0, kh).map((o) => o.c.uid));
    }
    for (const c of p.hand) { const d = cardOf(S, c); if ((d && d.retain && !p.down) || (kept && kept.has(c.uid))) keep.push(c); else { p.discard.push(c); uids.push(c.uid); } }
    p.hand = keep;
    if (uids.length) emit(X, EV.DISCARD_HAND, { pid: p.id, uids });
  }
  for (const p of playersOf(S)) {
    setStatus(X, p, 'weak', 0, null);
    if (p.detBoost) setStatus(X, p, 'detBoost', 0, null);   // 11.29 #6：本回合引爆强化严格在回合结束清零，不跨回合
  }
  S.phase = 'enemy';
  emit(X, EV.PHASE, { phase: 'enemy' });
  constEnemyTurn(X, CK, ENEMIES);   // 星座盘：亮星熄灭、本回合计数与合体按钮清零（没有星座盘时什么都不做）
  const reset = [];
  for (const e of aliveEnemies(S)) { if (e.block) reset.push(e.id); e.block = 0; }
  if (reset.length) emit(X, EV.BLOCK_RESET, { targets: reset });
  X.turnIn0 = { p1: 0, p2: 0 };   // 敌方回合开始钩子里的直接伤害（孢冠的孢囊）也计入本回合单人受伤
  X.stc = { p1: 0, p2: 0 };       // 状态牌：本敌方回合每人已塞几张（R5：≤ 1）
  triggerEnemyTurn(X);            // 预判射击（v2）：敌人出手前先开枪；打死了全部主体就直接胜利
  if (mainsDead(S)) { S.phase = 'won'; emit(X, EV.VICTORY, { turn: S.turn }); return; }
  for (const e of aliveEnemies(S)) { const d = ENEMIES[e.key]; if (d.enemyTurnStart) d.enemyTurnStart(e, X.H); }   // 衡：秤倾（清格挡之后给）
  // 灼烧先结算（P14），可致死；全部非部件敌人死亡 = 胜利（敌人不再出手）
  burnTick(X);
  if (mainsDead(S)) { S.phase = 'won'; emit(X, EV.VICTORY, { turn: S.turn }); return; }
  // 星痕每色减半：两人都准备、敌人出手前（卡池与构筑_v1 P1）。
  const dualKeep = sharedRelic(S, 'dualKeep');   // 暗星罗盘（第三幕，共鸣）：减半前身上两色都有 → 两色各至少留 N 层
  for (const e of aliveEnemies(S)) {
    if (e.frost && sharedRelic(S, 'rimeStars')) continue;
    const hold = ENEMIES[e.key].decayHold;
    if (hold && hold(e)) continue;   // 终幕·星潮：退潮回合它身上的星痕不减半
    const both = dualKeep && e.marks.p1 > 0 && e.marks.p2 > 0;
    for (const k of PIDS) {
      if (relicNum(S, S.players[k], 'noDecay')) continue;   // 恒星余烬：你的星痕不减半
      let v = relicNum(S, S.players[k], 'decayOne') ? Math.max(0, e.marks[k] - relicNum(S, S.players[k], 'decayOne')) : Math.floor(e.marks[k] / 2);   // v1.7 凝星砂：你的星痕只减 1 层
      if (both) v = Math.max(v, Math.min(dualKeep, e.marks[k]));
      if (v !== e.marks[k]) { const d = v - e.marks[k]; e.marks[k] = v; emit(X, EV.MARK, { target: e.id, color: k, delta: d, value: v, by: null, cause: 'decay' }); }
    }
  }
  emberTick(X);
  refreshIntents(X);

  const turnIn = X.turnIn0 || { p1: 0, p2: 0 }, flags = { charged: false };
  X.turnIn0 = null;
  X.turnInAct = turnIn;   // 出手期间的状态牌超额伤害也计入（addStatusCard）
  for (const e of aliveEnemies(S)) {   // 出手名单在开头定好（中途生成的浮岩本回合不行动；中途死亡的照模拟不跳过）
    const m = moveOf(e);
    if (!m) continue;
    if (!e.alive) { e.acted = true; continue; }   // 被反击 / 伏星打死的不再出手
    if (e.frozen) {
      if (!isBossEnemy(e)) {
        e.deferredIntent = true;
        // 解冻后给 2 层冰裂 → 本敌方回合末减至 1 层 → 刚解冻的下一个己方回合免疫冻结，无法连续冻住；再过一轮敌方出手后归零
        setStatus(X, e, 'frozen', 0, null); setStatus(X, e, 'iceCrack', 2, null);
        e.acted = false; continue;
      }
      // 11.29 #9：首领被冻结后仍会出手（本回合伤害 −40%），出手后解冻并进入冰裂
      if (e.dazed) dazeSkip(X, e);
      else enemyAct(X, e, m, turnIn, flags);
      if (e.alive) { setStatus(X, e, 'frozen', 0, null); setStatus(X, e, 'iceCrack', 2, null); }
      continue;
    }
    if (e.dazed) { dazeSkip(X, e); continue; }   // v1.8 失衡（星锁 / 伤害阈值打断）：这一招作废，循环照常往后走
    enemyAct(X, e, m, turnIn, flags);
  }
  // 回合末被动 → 敌人易伤 / 虚弱 −1 → 玩家易伤 −1 → 伏星 age + 1
  for (const e of aliveEnemies(S)) { const d = ENEMIES[e.key]; if (d.endTurn) d.endTurn(e, X.H); }
  X.turnInAct = null;
  let frostLost = 0;
  const keepRemnant = playersOf(S).some((p) => !p.down && relicNum(S, p, 'frostRemnant'));
  for (const e of aliveEnemies(S)) {
    if (e.iceCrack) setStatus(X, e, 'iceCrack', e.iceCrack - 1, null);
    if (e.freezeEase) setStatus(X, e, 'freezeEase', 0, null);
    const skipHalve = (hasMarks(e) && sharedRelic(S, 'rimeStars')) || playersOf(S).some((p) => powerSum(S, p, 'noIceDecay') || relicNum(S, p, 'keepFrost'));
    if (e.frost && !skipHalve) {
      const next = Math.floor(e.frost / 2);
      if (keepRemnant && e.frost - next > frostLost) frostLost = e.frost - next;
      setStatus(X, e, 'frost', next, null);
    }
    if (e.vuln > 0) setStatus(X, e, 'vuln', e.vuln - 1, null);
    if (e.weak > 0) setStatus(X, e, 'weak', e.weak - 1, null);
  }
  if (frostLost > 0) for (const p of playersOf(S)) {
    if (p.down || !p.bc) continue;
    const cap = relicNum(S, p, 'frostRemnant');
    if (cap) p.bc.frostRemnant = Math.min(cap, frostLost);
  }
  for (const p of playersOf(S)) if (p.vuln > 0) setStatus(X, p, 'vuln', p.vuln - 1, null);
  // CORE_REV 27：迎击不在回合末清零。对冲仍每次扣 1 层；枪林在敌方回合开始按焰弹补到上限，留下的层数可以接下一次出手。
  for (const p of playersOf(S)) for (let i = 0; i < p.traps.length; i++) {
    const t = p.traps[i];
    if (!t) continue;
    t.age++;
    emit(X, EV.TRAP_AGE, { owner: p.id, slot: i, age: t.age });
  }
  // 挺身只管本回合（没用上就过期）；晨星誓约每个敌方回合刷新
  for (const p of playersOf(S)) {
    if (p.taunt) setStatus(X, p, 'taunt', 0, null);
    p.oathLeft = powerObjs(S, p, 'oath').length;
  }
  // 红线统计（模拟读 state.stats）
  const peak = Math.max(turnIn.p1, turnIn.p2);
  const capsN = capsOf(R, S.act, false), capsC = capsOf(R, S.act, true);
  if (S.simTrace && peak > capsN[S.tier]) S.stats.trace = S.simTrace.filter((t) => t.startsWith(`R${S.turn} `));
  const cap = (flags.charged ? capsC : capsN)[S.tier];
  if (peak > S.stats.peak) S.stats.peak = peak;
  if (peak > cap) S.stats.capBreaches++;
  // 胜负：两人都倒下 = 失败（先判）；全部非部件敌人死亡 = 胜利
  if (!alivePlayers(S).length) { S.phase = 'lost'; emit(X, EV.DEFEAT, { turn: S.turn }); return; }
  if (mainsDead(S)) { S.phase = 'won'; emit(X, EV.VICTORY, { turn: S.turn }); return; }
  for (const e of S.enemies) e.tdmg = 0;   // 本玩家回合受伤从下回合重新计（规则内部，不发事件）
  planIntents(X);
  if (R.maxTurns && S.turn >= R.maxTurns) { S.phase = 'timeout'; return; }   // 【仅模拟】回合上限
  S.phase = 'player';
  emit(X, EV.PHASE, { phase: 'player' });
  startTurn(X);
}

/** 指令结算完后的统一收尾：补发意图变化；全部非部件敌人死亡 = 胜利（致死那张牌的剩余效果已照常结算）。 */
function settle(X) {
  const S = X.S;
  if (S.phase !== 'player') return;
  for (const e of S.enemies) { if (!e.alive) continue; const d = ENEMIES[e.key]; if (d.afterCmd) d.afterCmd(e, X.H); }   // 终幕·梭长：考题合格当场改写意图（R1：只会变好）
  refreshIntents(X);
  if (mainsDead(S)) { S.phase = 'won'; emit(X, EV.VICTORY, { turn: S.turn }); }
}

/* ======================================================================
 * 出牌
 * ====================================================================== */

/** 一张牌的效果。paid = 实付能量（X 费按它计段）。 */
function resolveCard(X, p, c, target, paid) {
  const S = X.S, R = S.rules;
  const q = partnerOf(S, p);
  const tgtE = enemyById(S, target);
  const link = !!(q && q.attacks > 0);
  const card0 = X.card; X.card = c;   // 预览分解：格挡来源写卡名
  // v1.7 构筑成长：这张牌的满溢（spill：它造成的星痕 / 灼烧 / 装填超过上限的部分每层改为 N 伤害）与本场上限累计（星辉烙印 / 添薪 / 全弹发射；重放不重复累计）
  const sp0 = [X.spill, X.spillBy, X.spillTgt]; X.spill = c.spill || 0; X.spillBy = p.id; X.spillTgt = tgtE;
  if (!X.replaying) for (const k of ['markCapUp', 'burnCapUp', 'ammoCapUp', 'detCapUp']) if (c[k]) p.bc[k] = (p.bc[k] || 0) + c[k];
  if (c.char === 'rin') {
    if (c.unseal) iceCost(X, p, c.unseal, 'unsealCard');
    if (!X.replaying) for (const k of ['frostCap', 'edgeCap', 'armorCap']) {
      const n = (c[k] || 0) + (c.allCaps || 0);
      if (n) p.bc[k] = (p.bc[k] || 0) + n;
    }
    if (c.armor) iceStock(X, p, 'armor', c.armor);
    if (c.armorAlly && q) iceStock(X, q, 'armor', c.armorAlly, p);
    if (c.edge) iceStock(X, p, 'edge', c.edge);
    if (c.nextHeavyFree) p.tc.nextHeavyFree = (p.tc.nextHeavyFree || 0) + c.nextHeavyFree;
    if (c.keepArmor) p.tc.keepArmor = true;
    if (c.freezeEase && tgtE) setStatus(X, tgtE, 'freezeEase', c.freezeEase, p.id);
    if (c.frost && !c.dmg) addFrost(X, tgtE, c.frost, p);
    if (c.frostAll) for (const e of aliveEnemies(S)) addFrost(X, e, c.frostAll, p);
    if (c.spreadFrost && tgtE) for (const e of aliveEnemies(S)) if (e !== tgtE) addFrost(X, e, tgtE.frost || 0, p, { noSpill: true });
    if (c.findFrost) for (let i = 0; i < c.findFrost; i++) drawMatch(X, p, (d) => d.frost || d.frostAll || d.frostHit || d.detFrost || d.frostIfArmor, { fromDiscard: true });
    if (c.findHeavy) for (let i = 0; i < c.findHeavy; i++) drawMatch(X, p, (d) => d.heavy || d.trap?.dawn?.heavy, { fromDiscard: true });
  }
  if (c.block) addBlock(X, p, c.block, p.id, 'card');
  if (c.blockDouble) { const n = Math.min(p.block, c.blockDouble); if (n > 0) addBlock(X, p, n, p.id, 'card', X.bd ? [{ k: 'double', label: '格挡翻倍', v: n }] : null); }   // 挺身（v1.7）：你的格挡翻倍（至多 +N）
  if (c.blockAny) {
    const u = S.players[target], nt = c.blockPerTrap && u ? u.traps.filter(Boolean).length : 0;   // 星盘光环（v1.7）：该角色身前每张伏星再 +N
    addBlock(X, u, c.blockAny + nt * (c.blockPerTrap || 0), p.id, 'card', X.bd && nt ? [{ k: 'card', label: c.name, v: c.blockAny }, { k: 'trap', label: `身前伏星 ${nt} 张 × ${c.blockPerTrap}`, v: nt * c.blockPerTrap }] : null);
  }
  if (c.blockAlly && q) {
    const hi = isSingleTarget(S, q) && c.blockAllyHi != null ? c.blockAllyHi : c.blockAlly;
    addBlock(X, q, hi, p.id, 'card', X.bd && hi !== c.blockAlly ? [{ k: 'card', label: c.name, v: c.blockAlly }, { k: 'hi', label: '搭档被点名', v: hi - c.blockAlly }] : null);
  }
  if (c.blockBoth) {
    const lb = link && c.linkBlock ? c.linkBlock : 0, n = c.blockBoth + lb;
    const bp = X.bd && lb ? [{ k: 'card', label: c.name, v: c.blockBoth }, { k: 'link', label: '连携', v: lb }] : null;
    addBlock(X, p, n, p.id, 'card', bp);
    if (q) addBlock(X, q, n, p.id, 'card', bp && bp.map((x) => ({ ...x })));
  }
  if (c.str) setStatus(X, p, 'str', p.str + c.str, p.id);
  if (c.taunt) setStatus(X, p, 'taunt', (p.taunt || 0) + c.taunt, p.id);
  if ((c.taunt || c.oath) && q) noteHelp(X, p, q, HELP.taunt);   // 终幕：挺身替搭档扛算帮助
  const hadThorns = (p.thorns || 0) > 0;
  if (c.thorns) setStatus(X, p, 'thorns', (p.thorns || 0) + c.thorns + (c.thornsIfThorns && hadThorns ? c.thornsIfThorns : 0), p.id);   // v1.9 光环反击：有反击时再 +N
  if (c.thornsDouble && (p.thorns || 0) > 0) setStatus(X, p, 'thorns', (p.thorns || 0) + Math.min(p.thorns, c.thornsDouble), p.id);   // v1.9 以牙还牙：反击翻倍（至多 +N）
  if (c.tauntIfBlock && p.block >= c.tauntIfBlock) setStatus(X, p, 'taunt', (p.taunt || 0) + 1, p.id);
  if (c.drawIfBlock && p.block >= c.drawIfBlock.at) drawN(X, p, c.drawIfBlock.n);
  if (c.keepHalf) p.tc.dawnKeep = 1;   // v1.9 锻星「留存」：这回合结束（下个回合开始）你的格挡只减半   // v1.9 磐石之心：格挡 ≥ X 时抽
  if (c.blockBurst && p.block > 0) {   // v1.9 盾爆（收割）：消耗你一部分格挡，对所有敌人造成等量伤害
    const n = Math.floor(p.block * c.blockBurst / 100);
    if (n > 0) {
      p.block -= n;
      emit(X, EV.BLOCK, { target: p.id, delta: -n, value: p.block, src: p.id, cause: 'card' });
      for (const o of aliveEnemies(S)) dealDamage(X, o, Math.floor(n * (o.vuln > 0 ? 1.5 : 1)), p.id, 1, 1, undefined, X.bd ? vulnParts(o, { d: n, parts: [{ k: 'burst', label: '盾爆（消耗的格挡）', v: n }] }).parts : undefined);
    }
  }
  if (c.oath) p.oathLeft = (p.oathLeft || 0) + 1;
  if (c.energy) giveEnergy(X, p, p, c.energy, null);
  if (c.load) loadAmmo(X, p, c.load);
  if (c.fullEnergy && (p.ammo || 0) >= ammoCapOf(S, p) && !p.tc.fullE) { p.tc.fullE = 1; giveEnergy(X, p, p, c.fullEnergy, null); }   // 11.29 #1 速装：转轮已满时（含打出前本就已满）即返还能量，每回合限 1 次
  if (c.intercept) setStatus(X, p, 'intercept', (p.intercept || 0) + c.intercept, p.id);   // v1.8 迎击
  if (c.interceptTurn) setStatus(X, p, 'intercept', (p.intercept || 0) + c.interceptTurn, p.id);   // 11.29 #4 枪林：打出当回合立即获得迎击
  if (c.cleanse) {
    const list = c.cleanseBoth ? alivePlayers(S) : [S.players[target]];
    for (const u of list) for (const k of ['weak', 'weakNext', 'vuln', 'clog']) if (u[k]) setStatus(X, u, k, 0, p.id);
  }
  // —— 指向敌人、但不造成伤害的效果（星芒倍增、燎原、护持星环、引星归位、弱点解析）——
  if (tgtE && !c.dmg) {
    const e = tgtE;
    if (c.multiply) { const v = Math.min(markCapOf(S, p.id), (e.marks[p.id] || 0) * 2); addMark(X, e, p.id, v - (e.marks[p.id] || 0), p.id, 'card'); }
    if (c.spreadBurn && e.burn) for (const o of aliveEnemies(S)) if (o !== e) addBurn(X, o, e.burn, p, { noSpill: true });
    if (c.detBlockAlly && !X.replaying) {
      const n = detLayers(S, p, c, e);
      if (n) { detonate(X, p, e, 0, null); if (q) addBlock(X, q, n * c.detBlockAlly, p.id, 'card', X.bd ? [{ k: 'det', label: `引爆 ${n} 层 × ${c.detBlockAlly}`, v: n * c.detBlockAlly }] : null); afterDetonate(X, p, n, true); }
    }
    if (c.mark && !R.noCoop) addMark(X, e, p.id, c.mark, p.id, 'card');
    if (c.vuln && e.alive) setStatus(X, e, 'vuln', e.vuln + c.vuln, p.id);
    if (c.weak && e.alive) setStatus(X, e, 'weak', e.weak + c.weak, p.id);
  }
  if (c.markAll && !R.noCoop) for (const e of aliveEnemies(S)) addMark(X, e, p.id, c.markAll, p.id, 'card');
  if (c.burnAll) for (const e of aliveEnemies(S)) addBurn(X, e, c.burnAll, p);
  if (c.burnMarked) for (const e of aliveEnemies(S)) if (hasMarks(e)) addBurn(X, e, c.burnMarked, p);
  if (c.dmg) resolveAttack(X, p, c, target, paid, link);
  if (c.draw) drawN(X, p, c.draw);
  if (c.drawDet) for (let i = 0; i < c.drawDet; i++) drawMatch(X, p, isDetCard, { fromDiscard: true });    // v1.7 对轴 · 检索：先抽牌堆、再弃牌堆
  if (c.drawMark) for (let i = 0; i < c.drawMark; i++) drawMatch(X, p, isMarkCard, { fromDiscard: true });
  if (c.allyDrawDet && q && !q.down) for (let i = 0; i < c.allyDrawDet; i++) {   // 星引双轨：搭档检索引爆牌（先抽牌堆、再弃牌堆，均无时改为抽 1 张；算输送抽牌，受 recvDrawCap 约束）
    if (Math.max(0, R.recvDrawCap - (q.recvD || 0)) <= 0) break;
    let got = drawMatch(X, q, isDetCard, { fromDiscard: true });
    if (!got && q.hand.length < R.handMax) {
      const h0 = q.hand.length;
      drawN(X, q, 1);
      got = q.hand.length > h0;
    }
    if (got) { q.recvD = (q.recvD || 0) + 1; noteHelp(X, p, q, HELP.feed); }
  }
  if (c.purge) purgeHand(X, p, c.purge, c.purgeDraw || 0);   // v1.5 拂除（第三幕状态牌的解法）
  if (c.allyDetBoost && q && !q.down) setStatus(X, q, 'detBoost', (q.detBoost || 0) + c.allyDetBoost, p.id);   // v1.5：搭档本回合下一次引爆每层 +N
  if (c.drawTarget) { const u = S.players[target]; if (u) giveDraw(X, p, u, c.drawTarget); }
  if (c.drawAlly && q) giveDraw(X, p, q, c.drawAlly);
  if (c.energyAlly && q) {
    const got = giveEnergy(X, p, q, c.energyAlly, c.energyOver);
    if (got && c.spentBonus) p.tc.sb = { spent: c.spentBonus.spent, block: c.spentBonus.block };
    if (got && c.spentBonus) checkSpentBonus(X, q);
  }
  if (c.nextEnergyBoth) p.pend = { energyBoth: c.nextEnergyBoth, over: c.energyOver || null };
  if (c.nextAtkPlus && q) q.tc.atkPlus = (q.tc.atkPlus || 0) + c.nextAtkPlus;
  if (c.partnerDetBonus) p.tc.pdb = { energy: c.partnerDetBonus.energy || 0, draw: c.partnerDetBonus.draw || 0 };
  if (c.detBoost) setStatus(X, p, 'detBoost', (p.detBoost || 0) + c.detBoost, p.id);
  // 星径跃迁：抽完再选弃（选弃牌指令 discard；手牌不够就按手牌数）
  if (c.pickDiscard) { const n = Math.min(c.pickDiscard, p.hand.length); if (n) setStatus(X, p, 'pickDiscard', (p.pickDiscard || 0) + n, p.id); }
  // 回溯星光：本回合你下一张 ≤ cost 费的攻击牌再结算一次（doPlayCard 里兑现）
  if (c.replay) { p.tc.replay = (p.tc.replay || 0) + 1; p.tc.replayCost = c.replay.cost; }
  X.card = card0;
  X.spill = sp0[0]; X.spillBy = sp0[1]; X.spillTgt = sp0[2];
}

/** 拂除（v1.5）：消耗你手牌中至多 n 张状态牌或诅咒（从右往左找），每拂除一张抽 per。
 *  事件 cardMove{to: 'exhaust', fromHand: true}（applyEvent 先从手牌取出；没有 from，视图不放飞牌）。 */
function purgeHand(X, p, n, per) {
  const S = X.S;
  let k = 0;
  for (let i = p.hand.length - 1; i >= 0 && k < n; i--) {
    const t = cardType(cardOf(S, p.hand[i]));
    if (t !== 'curse' && t !== 'status') continue;
    const inst = p.hand.splice(i, 1)[0];
    p.exhaust.push(inst);
    emit(X, EV.CARD_MOVE, Object.assign({ pid: p.id }, instOut(inst), { to: 'exhaust', fromHand: true }));
    k++;
  }
  if (k && per) drawN(X, p, k * per);
}

/** 星辉转赠：搭档用了这次输送且本回合累计实付满 N 能量时，输送者获得格挡（一次）。payer = 刚付费的人。 */
function checkSpentBonus(X, payer) {
  const S = X.S, giver = otherOf(S, payer);
  const sb = giver && giver.tc && giver.tc.sb;
  if (!sb || giver.down || !(payer.recvE > 0) || payer.spent < sb.spent) return;
  giver.tc.sb = null;
  addBlock(X, giver, sb.block, giver.id, 'card');
}

/** 攻击牌：逐目标 引爆 → 各段伤害（每段刻印 / 灼烧）→ 引爆附带 → 刻印 / 易伤 / 虚弱 / 灼烧；单体牌最后射出转轮。 */
function resolveAttack(X, p, c, target, paid, link) {
  const S = X.S, R = S.rules;
  const mate = otherOf(S, p);
  let baseHits = c.hits === 'X' ? (paid > 0 ? paid + (c.xPlus || 0) : 0) : (c.hits || 1);   // X 费实付 0：没有效果
  if (c.linkHits && link && baseHits > 0) baseHits += c.linkHits;
  const xBig = c.hits === 'X' && c.xBigLast && paid >= (c.xBigAt || 4) ? c.xBigLast : 0;   // 门槛写在卡数据（xBigAt），卡面数字可从数据推出
  const replay = !!X.replaying;   // 重放的那次（P11）：不引爆（坠星剑穗也不）、不计攻击张数；转轮已空，射出自然只结算本体（P15）
  if (!replay) p.attacks++;
  const shard = !replay && relicNum(S, p, 'thirdAttackMarkAll') && p.attacks === (relicNum(S, p, 'nthAttack') || 3) ? relicNum(S, p, 'thirdAttackMarkAll') : 0;   // 星辉碎片
  const tassel = !replay && !R.noCoop ? relicNum(S, p, 'lastHitDet') : 0;               // 坠星剑穗
  // 每场第一张攻击牌（一件一记；折光星镜等带上限的补到上限，与起始件顺序无关）；搭档结算过攻击后的第一张攻击牌（双焰之誓）
  let firstBonus = 0, firstMark = 0, oathBurn = 0;
  const firstNames = [], triggeredFirst = [];
  const rawFirst = [];
  let linkRelicBonus = 0;
  for (const rl of relicsOf(S, p)) {
    if (rl.firstAttack && !p.bc.firstAttack && !rUse(p.bc, rl.id)) rawFirst.push(rl);
    if (rl.linkFirstBurn && link && !p.tc.flameOath) oathBurn += rl.linkFirstBurn;
    if (rl.linkFirstBonus && link && !p.tc.linkPic) linkRelicBonus += rl.linkFirstBonus;
  }
  if (linkRelicBonus) { firstBonus += linkRelicBonus; p.tc.linkPic = 1; }
  const orderedFirst = [
    ...rawFirst.filter((rl) => rl.firstAttack.capDmg == null && rl.firstAttack.capMark == null),
    ...rawFirst.filter((rl) => rl.firstAttack.capDmg != null || rl.firstAttack.capMark != null),
  ];
  for (const rl of orderedFirst) {
    const fa = rl.firstAttack;
    const addD = fa.capDmg != null ? Math.max(0, Math.min(fa.dmg || 0, fa.capDmg - firstBonus)) : (fa.dmg || 0);
    const addM = fa.capMark != null ? Math.max(0, Math.min(fa.mark || 0, fa.capMark - firstMark)) : (fa.mark || 0);
    if (addD || addM) { firstBonus += addD; firstMark += addM; firstNames.push(rl.name); }
    triggeredFirst.push(rl);
  }
  if (triggeredFirst.length) {
    p.bc.firstAttack = 1;
    for (const rl of triggeredFirst) rAdd(p.bc, rl.id, 1);
  }
  if (oathBurn) p.tc.flameOath = 1;
  const atkPlus = p.tc.atkPlus || 0; p.tc.atkPlus = 0;
  const trapPlus = c.trapBonus ? c.trapBonus * p.traps.filter((t) => t && t.by !== p.id).length : 0;
  const hitBurnMarked = powerSum(S, p, 'hitBurnMarked');
  const iceN = relicNum(S, p, 'blockedPlus');   // 冰棱护符（第三幕）：这张攻击牌第一个"出手时有格挡"的目标，第一段 +N（每张牌 1 次）
  let iceUsed = false;
  const heavy = c.heavy ? c.heavy * useEdge(X, p, c.halfEdge) : 0;
  const hadArmor = (p.armor || 0) > 0;
  const armorPlus = c.armorPlus ? Math.min(c.armorPlus.cap, (p.armor || 0) * c.armorPlus.per) : 0;
  const armorSpendUsed = c.armorSpend ? Math.min(p.armor || 0, c.armorSpend.max) : 0;
  const armorSpendDmg = c.armorSpend ? armorSpendUsed * c.armorSpend.per : 0;
  const armorSpendLost = c.armorSpend ? (c.halfArmorSpend ? Math.ceil(armorSpendUsed / 2) : armorSpendUsed) : 0;
  if (armorSpendLost) setStatus(X, p, 'armor', (p.armor || 0) - armorSpendLost, p.id);
  const shatteredArmor = c.armorBurst ? p.armor || 0 : 0;
  if (shatteredArmor) setStatus(X, p, 'armor', 0, p.id);
  const frostGrowth = c.growFrost ? Math.min(4, p.bc.frostGrowth || 0) : 0;
  if (c.growFrost && !replay) p.bc.frostGrowth = frostGrowth + c.growFrost;
  const ph = perHitOf(S, p, c);
  const list = c.aoe ? aliveEnemies(S) : [enemyById(S, target)];
  const single = !c.aoe;
  const shells = c.fire ? Math.min(p.ammo || 0, ammoCapOf(S, p)) : 0;   // v1.7：转轮上限可被提高（满膛加成仍按 RULES.ammoCap 判）
  let detAny = 0, detMax = 0, consumedPartner = false, boostUsed = false;
  const detList = [];   // 每个被引爆的目标 {layers, consumed}（织星者棱镜按目标各算一次）
  const segEffects = (e) => {
    if (e.alive && c.markHit && !R.noCoop) addMark(X, e, p.id, c.markHit, p.id, 'card');
    if (e.alive && c.frostHit) addFrost(X, e, c.frostHit + frostGrowth, p);
    if (e.alive && c.burnHit) addBurn(X, e, c.burnHit, p);
    if (e.alive && hitBurnMarked && hasMarks(e)) addBurn(X, e, hitBurnMarked, p);
  };
  for (const e of list) {
    if (!e || !e.alive) continue;
    const extraHit = (c.plusHitIfMarked && hasMarks(e) ? c.plusHitIfMarked : 0) + (c.hitsIfTaunt && p.taunt > 0 && baseHits > 0 ? c.hitsIfTaunt - baseHits : 0);   // v1.8 星盾裁决：你有嘲讽时改为 N 段
    let hits = baseHits + extraHit;
    if (X.bd) {   // 段数说明（预览分解的算式用）
      const why = [];
      if (c.linkHits && link && baseHits > 0) why.push(`连携 +${c.linkHits} 段`);
      if (extraHit && c.plusHitIfMarked) why.push(`目标有任意星痕 +${c.plusHitIfMarked} 段`);
      if (c.hitsIfTaunt && p.taunt > 0 && baseHits > 0) why.push(`你有嘲讽：${c.hitsIfTaunt} 段`);
      X.bd.push({ t: 'hits', target: e.id, card: c.name, per: c.dmg, n: hits, why });
    }
    // v1.7 对轴 · 同步星针（搭档持有）：你对没有搭档星痕的敌人打出引爆牌时，搭档先给它刻印 N（每回合 1 次）
    if (!replay && isDetCard(c) && mate && !mate.down && !R.noCoop && !(e.marks[mate.id] > 0) && !mate.tc.syncPin && relicNum(S, mate, 'autoMark')) {
      mate.tc.syncPin = 1;
      addMark(X, e, mate.id, relicNum(S, mate, 'autoMark'), mate.id, 'relic');
    }
    const hadOwn = (e.marks[p.id] || 0) > 0;   // 星芒追刺：出牌前目标身上已有你的星痕
    const layers = replay ? 0 : detLayers(S, p, c, e);
    const { dmg: firstDetDmg, names: firstDetNames } = layers > 0 && !replay ? consumeFirstDetDmg(S, p) : { dmg: 0, names: [] };
    const hilt = layers ? relicObj(S, p, 'bigDetPlus') : null;   // 破晓剑镡（v1.4）：每回合第一次引爆 ≥ min 层，每层再 +per
    const hiltPer = hilt && layers >= hilt.min && !p.tc.hilt ? hilt.per : 0;
    if (hiltPer) p.tc.hilt = 1;
    const cstPer = layers ? relicNum(S, p, 'detPer') : 0;   // v1.7 星座加护（引爆流成型）：引爆每层 +N
    const forgeBonus = forgedDetBonus(S, p, c, e, layers, !!c.detKeepHalf);
    const detPart0 = forgeBonus + layers * ((c.det || 0) + (c.detBoth || 0) + (p.detBoost || 0) + hiltPer + cstPer);
    // 终幕·星潮（敌人定义 detPct）：涨潮回合对它的引爆每层加成 ×1.5（整次引爆加成取整一次，向下）；没配置时 = 原值
    const dpct = layers && ENEMIES[e.key].detPct ? ENEMIES[e.key].detPct(e) : 100;
    const detPart = dpct === 100 ? detPart0 : Math.floor(detPart0 * dpct / 100);
    let extra = detPart + firstDetDmg + firstBonus + atkPlus + trapPlus + heavy + armorPlus + armorSpendDmg + shatteredArmor * (c.armorBurst || 0);
    let shatterDamage = 0;
    if (c.shatter) {
      const n = spendIce(S, e, 'frost');
      const perShatter = c.shatter + relicNum(S, p, 'shatterBonus');
      shatterDamage = perShatter * n * (c.frozenShatter && e.frozen ? 2 : 1);
      extra += shatterDamage;
      if (n && c.shatterBlock) addBlock(X, p, n * c.shatterBlock, p.id, 'card');
      if (n && relicNum(S, p, 'shatterEdge')) iceStock(X, p, 'edge', relicNum(S, p, 'shatterEdge'));
      if (e.frost) setStatus(X, e, 'frost', 0, p.id);
      if (S.rules.rinBond === 'mended' && sharedRelic(S, 'shareIceFire')) reduceBurn(X, e, e.burn || 0);
    }
    const xl = X.bd ? [] : null;   // 第一段的加成来源（预览分解）
    if (xl) {
      if (heavy) xl.push({ k: 'heavy', label: '重斩', v: heavy });
      if (armorPlus) xl.push({ k: 'armorPlus', label: '霜铠加成', v: armorPlus });
      if (armorSpendDmg) xl.push({ k: 'armorSpend', label: '消耗霜铠', v: armorSpendDmg });
      if (shatteredArmor) xl.push({ k: 'armorBurst', label: '碎铠', v: shatteredArmor * c.armorBurst });
      if (shatterDamage) xl.push({ k: 'shatter', label: '碎冰', v: shatterDamage });
      if (layers && (c.det || c.detBoth)) xl.push({ k: 'det', label: `引爆 ${layers} 层 × ${(c.det || 0) + (c.detBoth || 0)}`, v: layers * ((c.det || 0) + (c.detBoth || 0)) });
      if (forgeBonus) xl.push({ k: 'forge', label: '锻星引爆搭档星痕', v: forgeBonus });
      if (layers && p.detBoost) xl.push({ k: 'detBoost', label: `下次引爆加成 ${layers} 层 × ${p.detBoost}`, v: layers * p.detBoost });
      if (layers && hiltPer) xl.push({ k: 'relic', label: `破晓剑镡 ${layers} 层 × ${hiltPer}`, v: layers * hiltPer });
      if (layers && cstPer) for (const r of relicsOf(S, p)) {
        if (r.detPer) xl.push({ k: 'relic', label: `${r.name} ${layers} 层 × ${r.detPer}`, v: layers * r.detPer });
      }
      if (detPart !== detPart0) xl.push({ k: 'detPct', label: `${ENEMIES[e.key].detPctLabel || '引爆加成'} ×${dpct / 100}`, v: detPart - detPart0 });
      if (firstDetDmg) xl.push({ k: 'relic', label: firstDetNames.join('、'), v: firstDetDmg });
      if (firstBonus) xl.push({ k: 'relic', label: firstNames.join('、'), v: firstBonus });
      if (atkPlus) xl.push({ k: 'atkPlus', label: '搭档给的加成', v: atkPlus });
      if (trapPlus) xl.push({ k: 'trapBonus', label: `身前搭档伏星 ${trapPlus / c.trapBonus} 张 × ${c.trapBonus}`, v: trapPlus });
    }
    if (c.consumeBurn) {
      const n = spendIce(S, e, 'burn');
      if (n) {
        if (xl) xl.push({ k: 'burn', label: '消耗冰火层数 ' + n + ' × ' + c.consumeBurn, v: n * c.consumeBurn });
        extra += n * c.consumeBurn;
        if (n > (e.burn || 0)) setStatus(X, e, 'frost', 0, p.id);
        reduceBurn(X, e, e.burn);
      }
    }
    if (c.plusIfPartnerMark && hasDebuff(e)) { extra += c.plusIfPartnerMark; if (xl) xl.push({ k: 'pmark', label: '目标有负面', v: c.plusIfPartnerMark }); }
    if (iceN && !iceUsed && e.block > 0 && baseHits > 0) { iceUsed = true; extra += iceN; if (xl) xl.push({ k: 'relic', label: '冰棱护符', v: iceN }); }
    const ph0 = perHitOf(S, p, c, extra);
    let echoEv = null;
    // v1.7 对轴 · 引信：目标身上没有搭档星痕 → 留下引信，本回合搭档给它刻印后立即引爆（每层 +det）；同时只留一枚（后放的顶掉先放的）
    if (c.fuse && c.det && !replay && !R.noCoop && !R.indie && layers === 0 && mate && !mate.down && !(e.marks[mate.id] > 0) && (e.detCount || 0) < R.detPerTurn) p.tc.fuse = { e: e.id, per: c.det + (p.detBoost || 0) + relicNum(S, p, 'detPer') };
    if (layers > 0) {
      const hadPartner = !!mate && partnerMarks(S, p, e) > 0;
      echoEv = detonate(X, p, e, detPart, { keepHalf: !!c.detKeepHalf, both: !!c.detBoth, echoAll: !!c.echoAll, echoUp: c.echoUp || 0 });
      detAny++; if (layers > detMax) detMax = layers; if (hadPartner) consumedPartner = true;
      detList.push({ layers, consumed: hadPartner });
      if (p.detBoost) boostUsed = true;
    }
    const total = hits + (single ? shells : 0);
    let bodyHit = false;   // 这个目标至少吃到一段本体攻击（星刻之刃 / 标定弹膛的刻印条件）
    for (let h = 0; h < hits; h++) {
      if (!e.alive) break;
      bodyHit = true;
      let d = h === 0 ? ph0 : ph;
      if (xBig && h === hits - 1) d = perHitOf(S, p, c, (h === 0 ? extra : 0) + xBig);
      // 坠星剑穗：多段攻击的最后一段改为引爆（目标身上有搭档星痕时；算一次引爆、留回响）
      if (tassel && hits >= 2 && h === hits - 1 && (e.detCount || 0) < R.detPerTurn && partnerMarks(S, p, e) > 0) {
        let n = Math.min(e.marks[mate.id], markCapOf(S, mate.id));
        if (relicNum(S, p, 'halfDet')) n = Math.ceil(n / 2);
        const { dmg: tasDetDmg, names: tasDetNames } = consumeFirstDetDmg(S, p);
        const ev2 = detonate(X, p, e, n * tassel + tasDetDmg, null);
        d = perHitOf(S, p, c, n * tassel + tasDetDmg + xBig);
        detAny++; if (n > detMax) detMax = n; consumedPartner = true;
        detList.push({ layers: n, consumed: true });
        const tb = X.bd ? vulnParts(e, hitParts(S, p, c, [{ k: 'relic', label: `坠星剑穗 引爆 ${n} 层 × ${tassel}`, v: n * tassel }, tasDetDmg ? { k: 'relic', label: tasDetNames.join('、'), v: tasDetDmg } : null, xBig ? { k: 'xbig', label: '末段加成', v: xBig } : null])) : null;
        dealDamage(X, e, Math.floor(d * (e.vuln > 0 ? 1.5 : 1)), p.id, h + 1, total, undefined, tb && tb.parts);
        if (!e.alive) ev2.lethal = true;
        segEffects(e);
        continue;
      }
      const hb = X.bd ? vulnParts(e, hitParts(S, p, c, [...(h === 0 ? xl : []), xBig && h === hits - 1 ? { k: 'xbig', label: '末段加成', v: xBig } : null])) : null;
      if (single && e.high > 0) {   // 苍翼·乘风：引爆的每层加成照算，其余减半（向下取整）
        const keep = h === 0 && detPart ? Math.max(0, ph0 - perHitOf(S, p, c, extra - detPart)) : 0;
        const vm = e.vuln > 0 ? 1.5 : 1, a0 = Math.floor(d * vm);
        d = Math.floor((d - keep) / 2) + keep;
        if (hb) hb.parts.push({ k: 'air', label: '乘风 ×0.5（引爆加成不减）', v: Math.floor(d * vm) - a0 });
      }
      dealDamage(X, e, Math.floor(d * (e.vuln > 0 ? 1.5 : 1)), p.id, h + 1, total, undefined, hb && hb.parts);
      segEffects(e);
    }
    // 引爆把目标打死：回响那条事件补 lethal（回响已随死亡清零；视图不放"回响飞向搭档"、不亮连线）
    if (echoEv && !e.alive) echoEv.lethal = true;
    // 坠星重斩（v1.7）：引爆并打死目标时，被引爆的层数改刻到生命最低的敌人身上（仍是搭档的颜色，你可以接着引爆）
    if (layers > 0 && c.killCarry && !e.alive && !R.noCoop) { const o = lowestEnemy(S); if (o) addMark(X, o, detList.length && detList[0].consumed ? mate.id : p.id, layers, p.id, 'carry'); }   // v1.8：独奏引爆转刻成自己的颜色
    const frostArmor = hadArmor && c.frostIfArmor ? c.frostIfArmor : 0;
    if (c.frost || frostArmor || (layers && c.detFrost) || (link && c.linkFrost) || shatteredArmor)
      addFrost(X, e, (c.frost || 0) + frostGrowth + frostArmor + (layers ? c.detFrost || 0 : 0) + (link ? c.linkFrost || 0 : 0) + Math.floor(shatteredArmor / 2), p);
    if (!e.alive && c.killEnergy && !p.tc.iceKill) { p.tc.iceKill = 1; giveEnergy(X, p, p, c.killEnergy); }
    if (layers > 0 && c.detBurn && e.alive) addBurn(X, e, layers * c.detBurn, p);
    if (layers > 0 && e.alive && relicNum(S, p, 'detBurnPer')) addBurn(X, e, layers * relicNum(S, p, 'detBurnPer'), p);   // v1.7 星座加护（引爆火成型）：引爆每层再灼烧 N
    if (layers > 0 && c.detAoe) for (const o of aliveEnemies(S)) {
      const ab = X.bd ? vulnParts(o, { d: layers * c.detAoe, parts: [{ k: 'detAoe', label: `引爆 ${layers} 层 × ${c.detAoe}（全体）`, v: layers * c.detAoe }] }) : null;
      dealDamage(X, o, Math.floor(layers * c.detAoe * (o.vuln > 0 ? 1.5 : 1)), p.id, 1, 1, undefined, ab && ab.parts);
    }
    if (layers > 0 && c.detAoeBurn) for (const o of aliveEnemies(S)) addBurn(X, o, layers * c.detAoeBurn, p);
    if (e.alive && c.mark && !R.noCoop) addMark(X, e, p.id, c.mark, p.id, 'card');
    { const am = !replay && !R.noCoop && bodyHit ? powerSum(S, p, 'atkMark') : 0; if (am && e.alive) addMark(X, e, p.id, am, p.id, 'atk'); }   // v1.9 星刻之刃 / 标定弹膛：攻击命中后刻 N（不点亮星位盘的"刻印"星）；CORE_REV 25：这个目标至少有一段本体攻击出手才刻（0 能量的 X 费牌 0 段不刻；被格挡照刻）
    if (e.alive && c.markIfOwn && hadOwn && !R.noCoop) addMark(X, e, p.id, c.markIfOwn, p.id, 'card');
    if (e.alive && c.markIfBurn && e.burn > 0 && !R.noCoop) addMark(X, e, p.id, c.markIfBurn, p.id, 'card');
    if (e.alive && c.linkMark && link && !R.noCoop) addMark(X, e, p.id, c.linkMark, p.id, 'card');
    if (e.alive && c.vuln) setStatus(X, e, 'vuln', e.vuln + c.vuln, p.id);
    if (e.alive && c.weak) setStatus(X, e, 'weak', e.weak + c.weak, p.id);
    if (e.alive && c.burn) addBurn(X, e, c.burn, p);
    if (e.alive && oathBurn) addBurn(X, e, oathBurn, p);
    if (e.alive && firstMark && !R.noCoop) addMark(X, e, p.id, firstMark, p.id, 'relic');
    if (e.alive && c.linkLoad && link) loadAmmo(X, p, c.linkLoad);
    // 射出（单体）：转轮里的焰弹是这张牌追加的段
    if (single && shells > 0) {
      setStatus(X, p, 'ammo', 0, p.id);
      shotBack(X, p);
      bigFire(X, p, mate, shells, e);
      firstFireMarkOf(X, p, e);
      refillAfterFire(X, p);
      const bonus = powerSum(S, p, 'shellBonus');
      for (let s = 0; s < shells; s++) {
        if (!e.alive) break;
        const sb = bonus && hasDebuff(e) ? bonus : 0;   // v1.8：目标有负面（原：有搭档星痕）
        const d = segDmg(p, c.fire.dmg + sb);
        const fb = X.bd ? vulnParts(e, segParts(p, c.fire.dmg, '焰弹', [sb ? { k: 'shellBonus', label: '星引焰弹', v: sb } : null])) : null;
        dealDamage(X, e, Math.floor(d * (e.vuln > 0 ? 1.5 : 1)), p.id, hits + s + 1, total, undefined, fb && fb.parts);
        segEffects(e);
      }
    }
  }
  // 射出（全体，玫瑰绽放）
  if (!single && shells > 0) {
    setStatus(X, p, 'ammo', 0, p.id);
    shotBack(X, p);
    bigFire(X, p, mate, shells, null);
    firstFireMarkOf(X, p, null);
    refillAfterFire(X, p);
    for (let s = 0; s < shells; s++) for (const o of aliveEnemies(S)) {
      if (c.fire.aoe) dealDamage(X, o, Math.floor(segDmg(p, c.fire.aoe) * (o.vuln > 0 ? 1.5 : 1)), p.id, s + 1, shells, undefined, X.bd ? vulnParts(o, segParts(p, c.fire.aoe, '焰弹（全体）')).parts : undefined);
      if (o.alive && c.fire.burn) addBurn(X, o, c.fire.burn, p);
      if (o.alive && hitBurnMarked && hasMarks(o)) addBurn(X, o, hitBurnMarked, p);
    }
    if (shells >= R.ammoCap && c.fire.full) for (const o of aliveEnemies(S)) dealDamage(X, o, Math.floor(segDmg(p, c.fire.full) * (o.vuln > 0 ? 1.5 : 1)), p.id, 1, 1, undefined, X.bd ? vulnParts(o, segParts(p, c.fire.full, '满膛')).parts : undefined);
  }
  // 连锁引信（v1.7）：主目标之外，每个身上有搭档星痕的敌人也各引爆一次（每层 det 伤害；各计一次引爆次数）
  if ((c.detEach || (isDetCard(c) && c.det && relicNum(S, p, 'detEachAll'))) && !replay && !R.noCoop) for (const o of aliveEnemies(S)) {   // v1.7 织星者棱镜：你的引爆都连锁
    if (list.includes(o)) continue;
    const n = detLayers(S, p, c, o);
    if (!n) continue;
    const per = (c.det || 0) + (p.detBoost || 0) + relicNum(S, p, 'detPer');
    const hadPartner = !!mate && partnerMarks(S, p, o) > 0;
    // CORE_REV 25：副目标的锻星分项按它自己的扣层与检定窗口单独算（原来副目标没有锻星分项：连锁引信+ 第二幕两目标各 3 层，主 30、副 9）
    const fb = forgedDetBonus(S, p, c, o, n, false);
    const { dmg: chainDetDmg, names: chainNames } = consumeFirstDetDmg(S, p);
    const ev = detonate(X, p, o, n * per + fb + chainDetDmg, { echoUp: c.echoUp || 0 });
    const ab = X.bd ? vulnParts(o, { d: n * per + fb + chainDetDmg, parts: [{ k: 'det', label: `连锁引爆 ${n} 层 × ${per}`, v: n * per }, fb ? { k: 'forge', label: '锻星引爆搭档星痕', v: fb } : null, chainDetDmg ? { k: 'relic', label: chainNames.join('、'), v: chainDetDmg } : null].filter(Boolean) }) : null;
    dealDamage(X, o, Math.floor((n * per + fb + chainDetDmg) * (o.vuln > 0 ? 1.5 : 1)), p.id, 1, 1, undefined, ab && ab.parts);
    if (!o.alive) ev.lethal = true;
    detAny++; if (n > detMax) detMax = n; if (hadPartner) consumedPartner = true;
    detList.push({ layers: n, consumed: hadPartner });
    if (p.detBoost) boostUsed = true;
  }
  if (boostUsed) setStatus(X, p, 'detBoost', 0, null);
  if (shard && !R.noCoop) for (const o of aliveEnemies(S)) addMark(X, o, p.id, shard, p.id, 'relic');
  if (detAny) {
    // v1.9 引爆的机制加成：这张牌只要有一次实际引爆就给，整张牌统一结算一次（CORE_REV 25：原来只看主目标，
    // 织星者棱镜连锁到副目标的引爆、坠星剑穗末段的引爆都不给，「破晓一击」星痕只在副目标时有引爆却抽 0 张）
    if (c.onDet) {
      const od = c.onDet;
      if (od.draw && S.phase === 'player') drawN(X, p, od.draw);
      if (od.energy && !p.tc.detE) { p.tc.detE = 1; giveEnergy(X, p, p, od.energy, null); }
      if (od.burnCapUp) p.bc.burnCapUp = (p.bc.burnCapUp || 0) + od.burnCapUp;
      if (od.load) loadAmmo(X, p, od.load);
    }
    // 织星者棱镜：全体引爆对每个敌人各算 1 次"引爆"（每张牌最多 N 次）；否则按牌算 1 次（P8）
    const each = c.aoe ? relicNum(S, p, 'aoeDetEach') : 0;
    if (each && detList.length > 1) for (const d of detList.slice(0, each)) afterDetonate(X, p, d.layers, d.consumed);
    else afterDetonate(X, p, detMax, consumedPartner);
    // 破晓连锋（v1.7）：这张牌引爆 ≥ min 层时，你 +能量、抽牌（2 费返 1、要 min 层搭档星痕，不会循环；重放不引爆所以不返）
    const rf = c.detRefund;
    if (rf && detMax >= rf.min && !p.down) { if (rf.energy) giveEnergy(X, p, p, rf.energy, null); if (rf.draw) drawN(X, p, rf.draw); }
  }
}

/** 星座大成·转轮：每回合第一次射出打空后，再装填 N。这一发的段数已经定了，装进去的留给下一张。 */
function shotBack(X, p) {
  const n = relicNum(X.S, p, 'shotReload');
  if (!n || p.tc.shotBack) return;
  p.tc.shotBack = 1;
  loadAmmo(X, p, n);
}

/** 连环弹巢（v1.5）：每回合你第一次射出（转轮打空）之后装填 N。装进去的焰弹留给下一张射出牌（这张的段数已经定了）。 */
function refillAfterFire(X, p) {
  const n = powerSum(X.S, p, 'refill');
  if (!n || p.tc.refill) return;
  p.tc.refill = 1;
  loadAmmo(X, p, n);
}

/** 满膛誓约（v1.4）：一次射出 ≥ min 发 → 搭档获得 发数 × block 格挡；单体射出时目标再刻印 mark（你的颜色）。 */
function bigFire(X, p, mate, shells, e) {
  const S = X.S, h = relicObj(S, p, 'bigFireAlly');
  if (!h || shells < h.min) return;
  if (mate && !mate.down) addBlock(X, mate, shells * h.block, p.id, 'passive', X.bd ? [{ k: 'relic', label: `满膛誓约 ${shells} 发 × ${h.block}`, v: shells * h.block }] : null);
  if (e && e.alive && h.mark && !S.rules.noCoop) addMark(X, e, p.id, h.mark, p.id, 'relic');
}

function highestEnemy(S) {
  let best = null;
  for (const e of aliveEnemies(S)) if (!e.part && (!best || e.hp > best.hp)) best = e;
  return best || aliveEnemies(S)[0] || null;
}

/** 曳光转轮：每场你第一次射出时，对主目标（全体射出则生命最高的敌人）刻印 N。 */
function firstFireMarkOf(X, p, e) {
  const S = X.S;
  if (S.rules.noCoop) return;
  const target = e ? (e.alive ? e : null) : highestEnemy(S);
  if (!target) return;
  for (const rl of relicsOf(S, p)) {
    if (!rl.firstFireMark || rUse(p.bc, rl.id)) continue;
    rAdd(p.bc, rl.id, 1);
    addMark(X, target, p.id, rl.firstFireMark, p.id, 'relic');
  }
}

function takeFromHand(S, p, uid) {
  const i = p.hand.findIndex((c) => c.uid === uid);
  const inst = p.hand[i];
  p.hand.splice(i, 1);
  return inst;
}

function finishPlayCard(X, p, inst, c, target, paid, sheathCharge) {
  const S = X.S;
  const dets0 = S.stats.dets; X.marked = false;
  p.energy -= paid; p.played++; p.spent = (p.spent || 0) + paid;
  const cp = { pid: p.id, uid: inst.uid, id: inst.id, target, cost: paid };
  if (sheathCharge != null) { cp.from = 'sheath'; cp.charge = sheathCharge; }
  emit(X, EV.CARD_PLAY, cp);
  if (paid) emit(X, EV.ENERGY, { pid: p.id, value: p.energy, max: p.maxEnergy });
  if (paid) checkSpentBonus(X, p);
  resolveCard(X, p, c, target, paid);
  if (sheathCharge > 0 && isFrostRouteCard(c)) {
    const cap = (S.rules.sheath && S.rules.sheath.maxCharge) || 2;
    const per = S.rules.sheath ? S.rules.sheath.unsheathFrost : 1;
    const bf = Math.min(cap, sheathCharge) * per;
    if (bf > 0) {
      if (c.aoe) {
        const aoeBf = Math.min(1, bf);
        for (const e of aliveEnemies(S)) addFrost(X, e, aoeBf, p);
      } else {
        const tgtE = enemyById(S, target); if (tgtE && tgtE.alive) addFrost(X, tgtE, bf, p);
      }
    }
  }
  if (c.grow) { p.bc.grow = p.bc.grow || {}; p.bc.grow[c.id] = (p.bc.grow[c.id] || 0) + 1; }   // v1.8 炽心弹：本场这张牌（同名共享）成长一次
  // 回溯星光（实付 ≤ 2 攻击） / 镜星露（任意攻击或技能）：再结算一次；重放的那次不引爆（P11），照常刻印
  const canReplay = (p.tc.replay || 0) > 0 && !p.down && S.phase === 'player' && !mainsDead(S)
    && (p.tc.replayAny ? (cardType(c) === 'attack' || cardType(c) === 'skill') : (c.dmg && cardType(c) === 'attack' && paid <= (p.tc.replayCost || 0)));
  if (canReplay) {
    p.tc.replay--;
    if (!p.tc.replay) p.tc.replayAny = 0;
    X.replaying = true;
    resolveCard(X, p, c, target, paid);
    X.replaying = false;
  }
  // 星座盘（首领）：这张牌结算完按费用 / 类型、引爆 / 刻印点亮星位（重放不另点）
  if (S.const) constCard(X, CK, ENEMIES, p, { paid, type: cardType(c), det: S.stats.dets > dets0, mark: !!X.marked });
  // 出手后（P10）：持有者打出攻击牌、结算完之后，翻他身前一张"出手后"伏星；目标 = 这张牌的目标（全体取第一个存活敌人）
  if (c.dmg && !p.down) {
    const tg = c.aoe ? aliveEnemies(S)[0] || null : enemyById(S, target);
    triggerHolderAttack(X, p, tg);
  }
  // 打出的牌在抽牌之后才进弃牌堆（抽空洗牌时它不会被洗进去，随机数才与模拟对得上）
  // 能力牌（CORE_REV 20）：生效登记在 p.powers（powerSum / powerObjs 只读它），同时一份副本进消耗堆，牌堆查看里看得到；
  // 事件 cardMove{to: 'exhaust', power: true}。这不是"消耗"：不触发任何"消耗时"效果（目前 core 没有这类钩子；以后加的话要排除 power）。
  // 副本而不是同一个对象：快照 / 读档（JSON）之后两处本来就是两个对象，活状态也这样，校验和与重放才一致。
  const to = c.power ? 'exhaust' : c.exhaust ? 'exhaust' : 'discard';
  if (c.power) { p.powers.push(inst); p.exhaust.push(instOut(inst)); }
  else (to === 'exhaust' ? p.exhaust : p.discard).push(inst);
  emit(X, EV.CARD_MOVE, Object.assign({ pid: p.id }, instOut(inst), { to }, c.power ? { power: true } : null));
}

function doPlayCard(X, p, cmd) {
  const S = X.S;
  const inst = takeFromHand(S, p, cmd.uid), c = cardOf(S, inst);
  const target = cmd.target == null ? null : cmd.target;
  const paid = costOf(S, p, c);
  finishPlayCard(X, p, inst, c, target, paid, null);
}

function chargeSheath(X, p, n, cause) {
  if (!p || p.down || !p.sheath || !(n > 0)) return;
  const isActive = cause === 'armor' || cause === 'echo';
  if (isActive && p.tc && p.tc.sheathBonus) return;
  const cap = (X.S.rules.sheath && X.S.rules.sheath.maxCharge) || 2;
  const old = p.sheath.charge || 0;
  const next = Math.min(cap, old + n);
  if (next > old) {
    if (isActive && p.tc) p.tc.sheathBonus = 1;
    p.sheath.charge = next;
    emit(X, EV_EXTRA.SHEATH_CHARGE, { pid: p.id, charge: next, delta: next - old, cause });
  }
}

function doSheath(X, p, cmd) {
  const inst = takeFromHand(X.S, p, cmd.uid);
  p.sheath = Object.assign(instOut(inst), { charge: 0 });
  p.sheathUsed = true;
  emit(X, EV_EXTRA.SHEATH, Object.assign({ pid: p.id }, instOut(inst), { charge: 0 }));
}

function doUnsheath(X, p, cmd) {
  const S = X.S, sh = p.sheath;
  const paid = sheathCostOf(S, p);
  const charge = sh.charge || 0;
  const inst = instOut(sh);
  const c = cardOf(S, inst);
  const target = cmd.target == null ? null : cmd.target;
  p.sheath = null;
  p.sheathUsed = true;
  emit(X, EV_EXTRA.UNSHEATH, Object.assign({ pid: p.id }, inst, { charge, target, cost: paid }));
  finishPlayCard(X, p, inst, c, target, paid, charge);
}

function doSetTrap(X, p, cmd) {
  const S = X.S;
  const inst = takeFromHand(S, p, cmd.uid), c = cardOf(S, inst);
  const o = S.players[cmd.owner], slot = freeSlot(S, o);
  const cost = costOf(S, p, c);
  if (cost < c.cost) {
    if (p.tc && p.tc.freeRetTrap > 0) {
      p.tc.freeRetTrap--;
    } else {
      p.bc.freeTraps = (p.bc.freeTraps || 0) + 1;
      const freeRl = relicsOf(S, p).find((rl) => rl.freeTraps && rUse(p.bc, rl.id) < rl.freeTraps);
      if (freeRl) rAdd(p.bc, freeRl.id, 1);
    }
  }
  p.energy -= cost; p.played++; p.spent = (p.spent || 0) + cost;
  emit(X, EV.CARD_PLAY, { pid: p.id, uid: inst.uid, id: inst.id, target: o.id, cost, slot });
  if (cost) emit(X, EV.ENERGY, { pid: p.id, value: p.energy, max: p.maxEnergy });
  if (cost) checkSpentBonus(X, p);
  const t = { uid: inst.uid, id: inst.id, by: p.id, age: 0 };
  if (inst.up != null) t.up = inst.up;
  o.traps[slot] = t;
  emit(X, EV.TRAP_SET, Object.assign({ by: p.id, owner: o.id, slot }, instOut(inst)));
  emit(X, EV.CARD_MOVE, Object.assign({ pid: p.id }, instOut(inst), { to: 'trap' }));
  noteHelp(X, p, o, HELP.trap);   // 终幕：给搭档盖伏星算帮助（盖给自己记 selfg）
  // 护星徽记：每回合第一次把伏星盖在搭档身前时，被盖的一方 +格挡（两人各自计次）
  const cb = o.id !== p.id ? sharedRelic(S, 'coverBlock') : 0;
  if (cb && !p.tc.crest) { p.tc.crest = 1; addBlock(X, o, cb, p.id, 'passive', X.bd ? [{ k: 'relic', label: '护星徽记', v: cb }] : null); }
  // 双塔信灯（共鸣，第二幕事件，一件一记）：每场第一次有人把伏星盖在搭档身前时，被保护的一方抽 N（共鸣遗物的抽牌不计输送上限）
  if (o.id !== p.id && !o.down) for (const rl of sharedRelicsOf(S)) {
    if (!rl.coverDraw || rUse(rcOf(S), rl.id)) continue;
    rAdd(rcOf(S), rl.id, 1);
    rcOf(S).beaconCover = 1;
    drawN(X, o, rl.coverDraw);
  }
  if (S.const) constCard(X, CK, ENEMIES, p, { paid: cost, type: 'trap', det: false, mark: false });
}

/** 选弃牌（星径跃迁）：把手牌里的这张放进弃牌堆，待弃数 −1。 */
function doDiscard(X, p, cmd) {
  const inst = takeFromHand(X.S, p, cmd.uid);
  p.discard.push(inst);
  emit(X, EV.DISCARD_HAND, { pid: p.id, uids: [inst.uid] });
  setStatus(X, p, 'pickDiscard', p.pickDiscard - 1, p.id);
}

function doSoulAid(X, p, cmd) {
  const S = X.S, R = S.rules, q = otherOf(S, p);
  p.soulAidUsed = true;
  if (cmd.kind === 'guard') {
    emit(X, EV.SOUL_AID, { pid: p.id, kind: 'guard', target: q.id, amount: R.soulBlock });
    addBlock(X, q, R.soulBlock, p.id, 'soul');
  } else if (cmd.kind === 'draw') {
    emit(X, EV.SOUL_AID, { pid: p.id, kind: 'draw', target: q.id, amount: R.soulDraw });
    drawN(X, q, R.soulDraw);
  } else {
    const e = enemyById(S, cmd.target);
    emit(X, EV.SOUL_AID, { pid: p.id, kind: 'mark', target: e.id, amount: R.soulMark });
    addMark(X, e, p.id, R.soulMark, p.id, 'soul');   // 刻的是星魂自己的颜色，存活的搭档照常能引爆
  }
}

function doRevive(X, p) {
  const S = X.S, R = S.rules, q = otherOf(S, p);
  const cost = reviveCostOf(S);
  p.energy -= cost;
  p.spent = (p.spent || 0) + cost;
  if (cost) emit(X, EV.ENERGY, { pid: p.id, value: p.energy, max: p.maxEnergy });
  q.down = false; q.hp = Math.round(q.maxHp * R.reviveHpPct); q.block = 0; q.played = 0; q.attacks = 0;
  S.flags.revived = true; S.stats.revives++;
  emit(X, EV.REVIVE, { pid: q.id, by: p.id, hp: q.hp, cost });
}

/* ======================================================================
 * 校验（selectors.canPlay / check 与这里同序：提示的原因 = 真拒绝的原因）
 * ====================================================================== */

const CMD_FIELDS = {
  [CMD.PLAY_CARD]: ['type', 'pid', 'uid', 'target', 'cid'],
  [CMD.SET_TRAP]: ['type', 'pid', 'uid', 'owner', 'cid'],
  [CMD.END_TURN]: ['type', 'pid', 'cid'],
  [CMD.UNREADY]: ['type', 'pid', 'cid'],
  [CMD.SOUL_AID]: ['type', 'pid', 'kind', 'target', 'cid'],
  [CMD.REVIVE]: ['type', 'pid', 'cid'],
  [CMD.REVEAL_HAND]: ['type', 'pid', 'on', 'cid'],
  [CMD.DISCARD]: ['type', 'pid', 'uid', 'cid'],
  [CMD.COMBO]: ['type', 'pid', 'on', 'cid'],
  [CMD.USE_ITEM]: ['type', 'pid', 'slot', 'target', 'cid'],
  [CMD.SHEATH]: ['type', 'pid', 'uid', 'cid'],
  [CMD.UNSHEATH]: ['type', 'pid', 'target', 'cid'],
};
const SOUL_KINDS = ['guard', 'draw', 'mark'];
const isRefOrNull = (t) => t === undefined || t === null || typeof t === 'string';

function checkTarget(S, c, t) {
  const kind = targetKind(c);
  if (kind === 'enemy') { const e = enemyById(S, t); return e && e.alive ? null : REJECT.TARGET; }
  if (kind === 'player') { const q = t === 'p1' || t === 'p2' ? S.players[t] : null; return q && !q.down ? null : REJECT.TARGET; }
  return t == null ? null : REJECT.TARGET;
}

/** 出牌 / 盖伏星前半段（不看目标）：badCmd → phase → down → ready → notInHand → [wrongKind] → energy。selectors.canPlay 共用。 */
export function checkCardBase(S, pid, uid, wantTrap) {
  if (!PIDS.includes(pid) || typeof uid !== 'string') return REJECT.BAD_CMD;
  if (S.phase !== 'player') return REJECT.PHASE;
  const p = S.players[pid];
  if (p.down) return REJECT.DOWN;
  if (p.ready) return REJECT.READY;
  if (p.pickDiscard > 0) return REJECT.PICK;
  const inst = p.hand.find((c) => c.uid === uid);
  if (!inst) return REJECT.NOT_IN_HAND;
  const c = cardOf(S, inst);
  if (!c) return REJECT.BAD_CMD;
  if (c.unplayable) return REJECT.UNPLAYABLE;   // 诅咒（v1.4）
  if (wantTrap !== undefined && !!c.trap !== wantTrap) return REJECT.WRONG_KIND;
  if (!c.x && costOf(S, p, c) > p.energy) return REJECT.ENERGY;
  return null;
}

/** 凛 · 入鞘校验：badCmd → phase → down → ready → pickDiscard → noSheath → sheathFull → used → notInHand → wrongKind。 */
export function checkSheath(S, pid, uid) {
  if (!PIDS.includes(pid) || typeof uid !== 'string') return REJECT.BAD_CMD;
  if (S.phase !== 'player') return REJECT.PHASE;
  const p = S.players[pid];
  if (p.down) return REJECT.DOWN;
  if (p.ready) return REJECT.READY;
  if (p.pickDiscard > 0) return REJECT.PICK;
  if (!S.rules || pid !== S.rules.rinPid) return REJECT.NO_SHEATH;
  if (p.sheath) return REJECT.SHEATH_FULL;
  if (p.sheathUsed) return REJECT.USED;
  const inst = p.hand.find((c) => c.uid === uid);
  if (!inst) return REJECT.NOT_IN_HAND;
  const c = cardOf(S, inst);
  if (!c) return REJECT.BAD_CMD;
  if (c.unplayable || cardType(c) !== 'attack') return REJECT.WRONG_KIND;
  return null;
}

/** 凛 · 拔鞘前半段校验（不看目标）：badCmd → phase → down → ready → pickDiscard → noSheath → sheathEmpty → energy。 */
export function checkUnsheathBase(S, pid) {
  if (!PIDS.includes(pid)) return REJECT.BAD_CMD;
  if (S.phase !== 'player') return REJECT.PHASE;
  const p = S.players[pid];
  if (p.down) return REJECT.DOWN;
  if (p.ready) return REJECT.READY;
  if (p.pickDiscard > 0) return REJECT.PICK;
  if (!S.rules || pid !== S.rules.rinPid) return REJECT.NO_SHEATH;
  if (!p.sheath) return REJECT.SHEATH_EMPTY;
  const c = cardOf(S, p.sheath);
  if (!c) return REJECT.BAD_CMD;
  if (!c.x && sheathCostOf(S, p) > p.energy) return REJECT.ENERGY;
  return null;
}

/** 唤醒的校验：badCmd → phase → down → ready → noSoul → used → energy。 */
export function checkRevive(S, pid) {
  if (!PIDS.includes(pid)) return REJECT.BAD_CMD;
  if (S.phase !== 'player') return REJECT.PHASE;
  const p = S.players[pid];
  if (p.down) return REJECT.DOWN;
  if (p.ready) return REJECT.READY;
  if (p.pickDiscard > 0) return REJECT.PICK;
  if (!otherOf(S, p).down) return REJECT.NO_SOUL;
  if (S.flags.revived) return REJECT.USED;
  if (p.energy < reviveCostOf(S)) return REJECT.ENERGY;
  return null;
}

/** 完整校验（= apply 的校验部分）；返回拒绝原因或 null。 */
export function validate(S, cmd) {
  if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) return REJECT.BAD_CMD;
  const fields = CMD_FIELDS[cmd.type];
  if (!fields) return REJECT.BAD_CMD;
  for (const k in cmd) if (!fields.includes(k)) return REJECT.BAD_CMD;
  if (!PIDS.includes(cmd.pid)) return REJECT.BAD_CMD;
  if (cmd.cid !== undefined && typeof cmd.cid !== 'number') return REJECT.BAD_CMD;
  const p = S.players[cmd.pid];
  switch (cmd.type) {
    case CMD.PLAY_CARD: {
      if (!isRefOrNull(cmd.target)) return REJECT.BAD_CMD;
      const r = checkCardBase(S, cmd.pid, cmd.uid, false);
      if (r) return r;
      return checkTarget(S, cardOf(S, p.hand.find((c) => c.uid === cmd.uid)), cmd.target == null ? null : cmd.target);
    }
    case CMD.SET_TRAP: {
      if (!PIDS.includes(cmd.owner)) return REJECT.BAD_CMD;
      const r = checkCardBase(S, cmd.pid, cmd.uid, true);
      if (r) return r;
      const o = S.players[cmd.owner];
      if (o.down) return REJECT.TARGET;
      const c = cardOf(S, p.hand.find((x) => x.uid === cmd.uid));
      if (c.target === 'partner' && cmd.owner === cmd.pid) return REJECT.TARGET;   // 援护：只能盖给搭档
      if (cmd.owner === cmd.pid && !trapSelfOk(S, p)) return REJECT.TARGET;        // 双生星位：只能盖给搭档
      if (S.turn === 1 && relicNum(S, p, 'noTrapT1')) return REJECT.TRAP_LOCKED;   // 缄之心：每场第 1 回合不能盖伏星
      if (freeSlot(S, o) < 0) return REJECT.TRAP_FULL;
      return null;
    }
    case CMD.END_TURN:
      if (S.phase !== 'player') return REJECT.PHASE;
      if (p.ready) return REJECT.BAD_CMD;       // 重复准备 = badCmd
      return p.pickDiscard > 0 ? REJECT.PICK : null;
    case CMD.DISCARD:
      if (typeof cmd.uid !== 'string') return REJECT.BAD_CMD;
      if (S.phase !== 'player') return REJECT.PHASE;
      if (p.down) return REJECT.DOWN;
      if (!(p.pickDiscard > 0)) return REJECT.BAD_CMD;   // 没有待弃的牌
      return p.hand.some((c) => c.uid === cmd.uid) ? null : REJECT.NOT_IN_HAND;
    case CMD.UNREADY:
      if (S.phase !== 'player') return REJECT.PHASE;
      return p.ready ? null : REJECT.BAD_CMD;   // 没准备却取消 = badCmd
    case CMD.REVEAL_HAND:
      if (typeof cmd.on !== 'boolean') return REJECT.BAD_CMD;
      return S.phase !== 'player' ? REJECT.PHASE : null;
    case CMD.SOUL_AID: {
      if (!SOUL_KINDS.includes(cmd.kind) || !isRefOrNull(cmd.target)) return REJECT.BAD_CMD;
      if (S.phase !== 'player') return REJECT.PHASE;
      if (!p.down) return REJECT.NOT_SOUL;
      if (p.ready) return REJECT.READY;
      if (p.soulAidUsed) return REJECT.USED;
      const q = otherOf(S, p);
      if (cmd.kind === 'mark') { const e = enemyById(S, cmd.target); return e && e.alive ? null : REJECT.TARGET; }
      return cmd.target == null || cmd.target === q.id ? null : REJECT.TARGET;
    }
    case CMD.REVIVE:
      return checkRevive(S, cmd.pid);
    case CMD.COMBO:
      return checkCombo(S, ENEMIES, cmd, REJECT);
    case CMD.USE_ITEM:
      return checkItem(S, cmd);
    case CMD.SHEATH:
      return checkSheath(S, cmd.pid, cmd.uid);
    case CMD.UNSHEATH: {
      if (!isRefOrNull(cmd.target)) return REJECT.BAD_CMD;
      const r = checkUnsheathBase(S, cmd.pid);
      if (r) return r;
      return checkTarget(S, cardOf(S, p.sheath), cmd.target == null ? null : cmd.target);
    }
  }
  return REJECT.BAD_CMD;
}

/* ---------- v1.8 星露（src/core/data/items.js）：校验顺序 badCmd → phase → down → ready → pickDiscard → empty → badTarget ---------- */
function checkItem(S, cmd) {
  if (!Number.isInteger(cmd.slot) || !isRefOrNull(cmd.target)) return REJECT.BAD_CMD;
  if (S.phase !== 'player') return REJECT.PHASE;
  const p = S.players[cmd.pid];
  if (p.down) return REJECT.DOWN;
  if (p.ready) return REJECT.READY;
  if (p.pickDiscard > 0) return REJECT.PICK;
  const id = Array.isArray(p.items) ? p.items[cmd.slot] : null;
  if (!id || !ITEMS[id]) return REJECT.EMPTY;
  return itemTargetWhy(S, ITEMS[id], cmd.target == null ? null : cmd.target);
}
/** 这瓶星露能不能用在 t 上（null = 能，否则 REJECT.BAD_TARGET）；selectors.itemTargets 同一处判定。 */
export function itemTargetWhy(S, it, t) {
  if (it.target === 'ally') { const q = t === 'p1' || t === 'p2' ? S.players[t] : null; return q && !q.down ? null : REJECT.BAD_TARGET; }
  if (it.target === 'enemy') { const e = enemyById(S, t); return e && e.alive ? null : REJECT.BAD_TARGET; }
  if (t != null) return REJECT.BAD_TARGET;
  if (it.target === 'allEnemies') return aliveEnemies(S).length > 0 ? null : REJECT.BAD_TARGET;
  if (it.target === 'board') {
    const st = S.const, owner = st ? S.enemies.find((e) => e.id === st.eid) : null;
    return st && !st.used && boardCfg(ENEMIES, st) && owner && owner.alive ? null : REJECT.BAD_TARGET;
  }
  return null;
}
/** 用星露：先清瓶位、发 itemUse，再按种类结算（投给搭档 +50%：itemFx）。 */
function doUseItem(X, p, cmd) {
  const S = X.S, slot = cmd.slot, id = p.items[slot], it = ITEMS[id], t = cmd.target == null ? null : cmd.target;
  const ally = it.target === 'ally' && t !== p.id;
  p.items[slot] = null;
  emit(X, EV_EXTRA.ITEM_USE, { pid: p.id, slot, id, target: t, ally });
  const fx = itemFx(id, ally);
  if (it.target === 'ally' || it.target === 'both') {
    for (const u of it.target === 'both' ? alivePlayers(S) : [S.players[t]]) {
      if (fx.heal) healPlayer(X, u, fx.heal);
      if (fx.block) addBlock(X, u, fx.block, p.id, 'passive', X.bd ? [{ k: 'item', label: it.name, v: fx.block }] : null);
      if (fx.str) setStatus(X, u, 'str', (u.str || 0) + fx.str, p.id);
      if (fx.endBlock) u.bc.endBlock = (u.bc.endBlock || 0) + fx.endBlock;
      if (fx.recover && u.discard.length && u.hand.length < S.rules.handMax) {
        const cand = u.discard.map((inst, i) => ({ inst, i, d: cardOf(S, inst) }))
          .filter((o) => o.d && !o.d.unplayable && cardType(o.d) !== 'status' && cardType(o.d) !== 'curse')
          .sort((a, b) => ((b.d.x ? u.maxEnergy : (b.d.cost || 0)) - (a.d.x ? u.maxEnergy : (a.d.cost || 0))) || (b.i - a.i));
        const take = Math.min(fx.recover, cand.length, S.rules.handMax - u.hand.length);
        const picked = [];
        for (let k = 0; k < take; k++) {
          const idx = u.discard.findIndex((x) => x.uid === cand[k].inst.uid);
          if (idx >= 0) { const inst = u.discard.splice(idx, 1)[0]; u.hand.push(inst); picked.push(instOut(inst)); }
        }
        if (picked.length) emit(X, EV.DRAW, { pid: u.id, cards: picked, drawN: u.draw.length, discardN: u.discard.length, from: 'discard' });
      }
      if (fx.draw) drawN(X, u, fx.draw);
      if (fx.energy) { u.energy += fx.energy; emit(X, EV.ENERGY, { pid: u.id, value: u.energy, max: u.maxEnergy }); }   // 不计输送上限
      if (fx.load) { if (fx.ammoCapUp) u.bc.ammoCapUp = (u.bc.ammoCapUp || 0) + fx.ammoCapUp; loadAmmo(X, u, fx.load); }
      if (fx.dupCard) { u.tc.replay = (u.tc.replay || 0) + fx.dupCard; u.tc.replayCost = Math.max(u.tc.replayCost || 0, 99); u.tc.replayAny = 1; }
      if (fx.halfDmg) u.tc.halfDmg = 1;
    }
  } else if (it.target === 'enemy') {
    const e = enemyById(S, t);
    if (fx.dmg && e.alive) dealDamage(X, e, fx.dmg, p.id, 1, 1, 'thorns');
    if (fx.burnCapUp) p.bc.burnCapUp = (p.bc.burnCapUp || 0) + fx.burnCapUp;
    if (fx.mark && e.alive && !S.rules.noCoop) addMark(X, e, p.id, fx.mark, p.id, 'item');
    if (fx.burn && e.alive) addBurn(X, e, fx.burn, p);
    if (fx.frost && e.alive) addFrost(X, e, fx.frost, p);
    if (fx.vuln && e.alive) setStatus(X, e, 'vuln', e.vuln + fx.vuln, p.id);
    if (fx.weak && e.alive) setStatus(X, e, 'weak', e.weak + fx.weak, p.id);
    if (fx.wardCut && e.alive && e.ward > 0) setStatus(X, e, 'ward', Math.max(0, e.ward - fx.wardCut), p.id);
    if (fx.selfEdge) iceStock(X, p, 'edge', fx.selfEdge);
    if (fx.selfArmor) iceStock(X, p, 'armor', fx.selfArmor);
  } else if (it.target === 'allEnemies') {
    const list = aliveEnemies(S).slice();
    for (const e of list) {
      if (!e.alive) continue;
      if (fx.aoeDmg) dealDamage(X, e, fx.aoeDmg, p.id, 1, 1, 'thorns');
    }
  } else if (it.target === 'board') {
    // 星核碎片：连星进度 +N（够了就解锁），并按连星规则削星障一档；显示态走 comboHold（applyEvent 同步 hold / unlocked / formed）
    const st = S.const, cfg = boardCfg(ENEMIES, st), owner = S.enemies.find((e) => e.id === st.eid);
    st.formed += fx.form;
    if (!st.unlocked && st.formed >= comboAtOf(S, cfg)) { st.unlocked = true; if (st.tally) st.hold = 0; }
    const w = st.tally ? wardOf(S, cfg) : null;
    emit(X, CONST_EV.HOLD, { hold: st.hold, left: w && st.unlocked ? w.hold - (st.hold || 0) : 0, unlocked: st.unlocked, formed: st.formed, fade: false });
    if (w && owner.alive && owner.ward > 0) {
      const v = Math.max(w.min, owner.ward - w.step);
      if (v !== owner.ward) { setStatus(X, owner, 'ward', v, null); emit(X, CONST_EV.WARD, { eid: owner.id, value: v, cause: 'form' }); }
    }
  }
}

/* ======================================================================
 * 对外接口
 * ====================================================================== */

function newPlayer(pid, name, hp, R, maxHp) {
  return {
    id: pid, name, hp, maxHp: maxHp || R.maxHp, block: 0, energy: 0, maxEnergy: R.energy,
    hand: [], draw: [], discard: [], exhaust: [], powers: [],
    traps: new Array(R.trapSlots).fill(null),
    down: hp <= 0, ready: false, revealed: false, soulAidUsed: false,
    str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0, edge: 0, armor: 0,
    ammo: 0, taunt: 0, thorns: 0, pickDiscard: 0, intercept: 0,
    // —— 规则内部 ——
    attacks: 0, played: 0, spent: 0, recvE: 0, recvD: 0, detBoost: 0, oathLeft: 0, nextDraw: 0, pend: null,
    tc: {}, bc: {},
  };
}

/** 开场遗物（battleStart 之后、第 1 回合开始前）：星形发饰刻印、备用弹匣装填。 */
function battleStartRelics(X) {
  const S = X.S;
  for (const p of playersOf(S)) {
    if (p.down) continue;
    if (p.id === S.rules.rinPid) iceCost(X, p, (S.rules.rinRings || 0) * (S.rules.rinBacklashPerRing ?? 2), 'rinUnseal');
    if (relicNum(S, p, 'bankEdge')) iceStock(X, p, 'edge', relicNum(S, p, 'bankEdge'));
    for (const rl of relicsOf(S, p)) {
      if (rl.startMarkAll && !S.rules.noCoop) for (const e of aliveEnemies(S)) if (!e.part) addMark(X, e, p.id, rl.startMarkAll, p.id, 'relic');
      if (rl.startLoad) loadAmmo(X, p, rl.startLoad);
      if (rl.startFrostAll) for (const e of aliveEnemies(S)) addFrost(X, e, rl.startFrostAll, p);
      // 荧光菌囊：生命最高的敌人虚弱（记下是谁，搭档第一次引爆你时再虚弱）
      if (rl.sporeWeak) {
        let best = null;
        for (const e of aliveEnemies(S)) if (!e.part && (!best || e.hp > best.hp)) best = e;
        if (best) { p.bc.sporeE = best.id; setStatus(X, best, 'weak', best.weak + rl.sporeWeak.start, p.id); }
      }
    }
  }
  // 虫洞罗盘：两人身前各出现一枚衍生伏星（不是卡牌，翻开后消失；占伏星位）
  const charm = sharedRelic(S, 'startCharm');
  if (charm) for (const p of alivePlayers(S)) {
    const slot = freeSlot(S, p);
    if (slot < 0) continue;
    const t = { uid: 'c' + S.nextUid++, id: charm, by: p.id, age: 0 };
    p.traps[slot] = t;
    emit(X, EV.TRAP_SET, { by: p.id, owner: p.id, slot, uid: t.uid, id: t.id });
  }
}

/**
 * 开一场战斗。config 见 contracts.js BattleConfig；闭环 v1.2 另有：
 *   relics: {p1?: string[], p2?: string[], shared?: string[]}   个人遗物与共鸣遗物（data/relics.js 的 id）
 *   firstHand: {p1?, p2?}：每项是卡 id 或 {id, up}                      第一手固定的牌（P13：每局第一战的起始引爆牌；只调抽牌顺序，不耗随机数）
 *   names: {p1, p2}                                            角色名（局内流程按选角给）
 * 【仅模拟】字段：
 *   encDef: {tier, list}   不在 ENCOUNTERS 里的临时遭遇（--dummy 木桩）
 *   sim: {worstStr, startPhase2}   静态检查：成长型敌人按力量封顶开局 / 首领直接从阶段二开始
 */
export function createBattle(config) {
  const R = mergeRules(config.rules);
  const enc = config.encDef || ENCOUNTERS[config.enc];
  if (!enc) throw new Error('未知遭遇 ' + config.enc);
  const seed = config.seed == null ? 0 : config.seed;
  const S = {
    v: 1, seed, rng: config.rng || { s: seed >>> 0 }, rules: R,
    cardDefs: config.cardDefs ? cloneJ(config.cardDefs) : null,
    enc: config.enc || 'custom', tier: enc.tier, turn: 0, phase: 'player', acting: null,
    nextUid: 1, players: {}, enemies: [], marked: null, flags: { revived: false }, rc: {},
    act: enc.act || 1, const: null,   // 第几幕（按幕取红线上限）；首领星座盘（开盘后才有，见 constellation.js）
    stats: { breaks: 0, downs: 0, revives: 0, constellations: 0, combo: 0, peak: 0, capBreaches: 0, overflow: 0,
      dmgBy: { p1: 0, p2: 0 }, tgtDmg: { p1: 0, p2: 0 }, dets: 0, loss: { p1: 0, p2: 0 }, burnDmg: { p1: 0, p2: 0 } },
  };
  if (config.relics) {
    const rl = { p1: [], p2: [], shared: [] };
    for (const k of ['p1', 'p2', 'shared']) for (const id of config.relics[k] || []) {
      if (!RELICS[id]) throw new Error('未知遗物 ' + id);
      rl[k].push(id);
    }
    S.relics = rl;
  }
  if (config.echo) S.echo = config.echo;   // 终幕·织机守卫的回响：本局第一幕打败的首领（'B1' | 'B1b' | 'B1c'）；没给就不写（第一至三幕状态逐位不变）
  for (const k in S.cardDefs || {}) if (CARDS[k]) throw new Error('cardDefs 的 id 不得与游戏卡表重名：' + k);
  if (R.trace) S.simTrace = [];
  const names = config.names || {};
  if (!R.rinPid && config.chars) {
    if (config.chars.p1 === 'rin') R.rinPid = 'p1';
    else if (config.chars.p2 === 'rin') R.rinPid = 'p2';
  }
  for (const pid of PIDS) {
    // 每人最大生命（局内 maxHp：开局物资「备用护甲」、事件 +N 等）：config.maxHp[pid] 是正整数时用它，否则用全局 RULES.maxHp（模拟 / 调试入口逐位不变）
    const mx = config.maxHp && Number.isInteger(config.maxHp[pid]) && config.maxHp[pid] > 0 ? config.maxHp[pid] : 0;
    const hp = config.hp && config.hp[pid] != null ? config.hp[pid] : mx || R.maxHp;
    S.players[pid] = newPlayer(pid, names[pid] || PLAYER_NAMES[pid], hp, R, mx);
    if (pid === R.rinPid) { S.players[pid].sheath = null; S.players[pid].sheathUsed = false; }
    if (config.items && Array.isArray(config.items[pid])) S.players[pid].items = config.items[pid].map((x) => (x && ITEMS[x] ? x : null));   // v1.8 星露瓶位（没给就不写这个字段：旧战斗状态逐位不变）
    const ep = relicNum(S, S.players[pid], 'energyPlus');   // 伊瑟之心：每回合 +1 能量
    if (ep) S.players[pid].maxEnergy = R.energy + ep;
  }
  // 卡牌实例 uid：按 p1 牌组、p2 牌组的列表顺序分配；随后先洗 p1 再洗 p2（随机消耗顺序与模拟一致）
  // 牌组的每一项是卡 id，或 {id, up}（带升级等实例信息：up 为真时按升级版结算）
  const insts = {};
  for (const pid of PIDS) {
    insts[pid] = config.decks[pid].map((it) => {
      const id = it && typeof it === 'object' ? it.id : it;
      if (!defOf(S, id)) throw new Error('未知卡牌 ' + id);
      const inst = { uid: 'c' + S.nextUid++, id };
      if (it && typeof it === 'object' && it.up != null) inst.up = it.up;
      return inst;
    });
  }
  for (const pid of PIDS) S.players[pid].draw = shuffled(insts[pid], S.rng);
  const matchesFirst = (c, fixed) => typeof fixed === "string" ? c.id === fixed : c.id === fixed.id && !!c.up === !!fixed.up;
  // 首手固定（P13）：把指定牌的第一张挪到抽牌堆顶（末尾先抽），不耗随机数
  if (config.firstHand) for (const pid of PIDS) {
    const fixed = config.firstHand[pid];
    if (!fixed) continue;
    const d = S.players[pid].draw, i = d.findIndex((c) => matchesFirst(c, fixed));
    if (i >= 0 && i !== d.length - 1) d.push(d.splice(i, 1)[0]);
  }
  // 星图拓本（v1.4）：抽牌堆里费用最高的联动牌（同费取更靠近顶的）放到顶上；首手固定的那张仍在最顶，它放在第二张。不耗随机数
  for (const pid of PIDS) {
    if (!relicObj(S, S.players[pid], 'atlasTop')) continue;
    const d = S.players[pid].draw, fixed = config.firstHand && config.firstHand[pid] && d.length && matchesFirst(d[d.length - 1], config.firstHand[pid]) ? 1 : 0;
    let bi = -1, bc = -1;
    for (let i = 0; i < d.length - fixed; i++) { const c = defOf(S, d[i].id); const k = c && c.linked ? (c.x ? 3 : c.cost) : -1; if (k >= 0 && k >= bc) { bc = k; bi = i; } }
    const to = d.length - 1 - fixed;
    if (bi >= 0 && bi !== to) d.splice(to, 0, d.splice(bi, 1)[0]);
  }

  const X = mkCtx(S);
  // 亚种（敌人变体 v1）：config.subs = { 槽位下标: 亚种 key }（rollSubs 掷出），只能换成同族亚种；不耗战斗随机数
  const subs = config.subs || null;
  enc.list.forEach(([key, off], i) => {
    const sk = subs && subs[i];
    if (sk && !(ENEMIES[sk] && ENEMIES[sk].base === key)) throw new Error('亚种 ' + sk + ' 不是 ' + key + ' 的亚种');
    spawn(X, sk || key, null, off);
  });
  const sim = config.sim || {};
  if (sim.worstStr) for (const e of S.enemies) { const d = ENEMIES[e.key]; if (d.growth && !(d.phase2 && !sim.startPhase2)) e.str = d.strCap; }
  if (sim.startPhase2) for (const e of S.enemies) if (ENEMIES[e.key].phase2) { e.hp = 0; zeroed(X, e); e.transition = false; }
  planIntents(X);
  // 开局事件：battleStart{snapshot} → phase{player} → [开场遗物] → turnStart{1} → 每名玩家 {energy → [shuffle] → draw}
  X.ev = [];
  emit(X, EV.BATTLE_START, { snapshot: cloneJ(S) });
  emit(X, EV.PHASE, { phase: 'player' });
  battleStartRelics(X);
  startTurn(X);
  settle(X);
  return { state: S, events: X.ev };
}

/** 给 constellation.js 的改状态 / 发事件接口（函数声明会提升，这里直接引用）。 */
const CK = { iceCap, meltIce, cancelIceFire, emit, setStatus, addBlock, hurtEnemy, drawN, relicNum, sharedRelic };   // relicNum：星位盘读「维迦的星屑」「星图碎屑」；sharedRelic：「经纬罗盘」

/** 本幕的单回合单人上限（数值框架 §8.3）：RULES.actCaps[act] 没写就用第一幕的 caps。 */
export function capsOf(R, act, charged) {
  const t = charged ? R.actChargedCaps : R.actCaps;
  return (t && t[act]) || (charged ? R.chargedCaps : R.caps);
}

/** 唯一改规则状态的入口：先校验后修改；拒绝时 state 不动、events 为空。 */
export function apply(S, cmd, trace) {
  const reason = validate(S, cmd);
  if (reason) return { ok: false, reason, events: [] };
  const X = mkCtx(S);
  if (trace) X.bd = [];   // 预览分解（selectors.preview 用）：伤害 / 格挡逐项记来源，不改结算
  const p = S.players[cmd.pid];
  switch (cmd.type) {
    case CMD.PLAY_CARD: doPlayCard(X, p, cmd); break;
    case CMD.SET_TRAP: doSetTrap(X, p, cmd); break;
    case CMD.SOUL_AID: doSoulAid(X, p, cmd); break;
    case CMD.REVIVE: doRevive(X, p); break;
    case CMD.DISCARD: doDiscard(X, p, cmd); break;
    case CMD.COMBO: doCombo(X, CK, ENEMIES, p, cmd.on, EV); break;
    case CMD.USE_ITEM: doUseItem(X, p, cmd); break;
    case CMD.SHEATH: doSheath(X, p, cmd); break;
    case CMD.UNSHEATH: doUnsheath(X, p, cmd); break;
    case CMD.REVEAL_HAND:
      if (p.revealed !== cmd.on) { p.revealed = cmd.on; emit(X, EV.REVEAL, { pid: p.id, on: cmd.on }); }
      break;
    case CMD.UNREADY:
      p.ready = false; emit(X, EV.READY, { pid: p.id, ready: false });
      break;
    case CMD.END_TURN:
      p.ready = true; emit(X, EV.READY, { pid: p.id, ready: true });
      if (playersOf(S).every((x) => x.ready)) runEnemyTurn(X);   // 所有玩家（含星魂）都准备 → 敌方立即行动
      break;
  }
  settle(X);
  return trace ? { ok: true, events: X.ev, bd: X.bd } : { ok: true, events: X.ev };
}

/** 【仅模拟】对敌人造成直接伤害（伊瑟合体技近似），随后补发意图、判胜。返回事件。 */
export function simHurt(S, e, n) {
  const X = mkCtx(S);
  hurtEnemy(X, e, n);
  settle(X);
  return X.ev;
}
/** 【仅模拟】模拟直接改了规则内部字段（如伊瑟的 suppressed）后调用：补发意图、判胜。 */
export function simTouch(S) {
  const X = mkCtx(S);
  settle(X);
  return X.ev;
}
