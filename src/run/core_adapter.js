/* 局内 ↔ 规则核心的适配层（第一幕闭环）。局内界面只通过这里拿卡牌 / 遗物 / 起始配置 / 奖励与开战配置。
 *
 * ┌ 与规则岗（core）的接口 ─────────────────────────────────────────────────────────────────────────┐
 * │ core 接口（src/core/index.js · run_api.js）           │ 这里怎么用                                         │
 * │ CHARACTERS[k].poolReady / name                         │ 选角：能不能选、显示名（诺瓦 poolReady=false → 锁定） │
 * │ starterConfig(charKey)                                 │ 开局牌组 / 起始遗物                                │
 * │ battleConfig({enc, seed, chars, decks, hp, relics,     │ 开战配置（+ run:true、maxHp 随带）                  │
 * │   firstBattle})                                        │                                                    │
 * │ rollCardReward(run, rng, opts)                         │ 战后卡牌三选一（来源 77/8/15、软保底、分层、新词、偏置）│
 * │ cardPool(source, {tiers, rarity}) / openTiers          │ 商店货架、事件"罕见卡三选一"（本地抽，见 rules_local）  │
 * │ canTransfer(id, kind)                                  │ 赠予 / 代付 / 信物交换的合法性                     │
 * │ relicAllowed(id, chars) / RELICS / selectors.relicView │ 遗物池与文案                                       │
 * │ selectors.cardView(state, pid, {id, up})               │ 卡面（含升级版）                                   │
 * ├────────────────────────────────────────────────────────────────────────────────────────────────┤
 * │ v1.3（规则核心岗 2026-11-20）：第一幕全部遗物已进 core 并在战斗里生效——星匣 / 商店池、首领池、       │
 * │  开局物资（应急护盾核 / 星辉储能瓶 / 双星信标）、事件遗物「风铃兽的羽铃」；设计表补位（EXTRA）现为空，│
 * │  data/design_relics.js 只剩按名字对照的作用，可以删（删时把下面 EXTRA 一段一起去掉）。               │
 * │ TODO 规则岗（未到，先在本层补位）                                                                 │
 * │  · 诅咒「星蚀低语」：v1.4 起 core 有 curse1，进战斗；本层的 CURSE 只在 core 缺它时补位               │
 * │  · 商店 genShop、遗物抽取、事件奖励（罕见 / 稀有三选一）的分布：rules_local.js 本地实现              │
 * │  · 每人最大生命：CORE_REV 13 起 core 读 config.maxHp（局内 +8 的上限在战斗里生效，生命不再截到 75） │
 * └────────────────────────────────────────────────────────────────────────────────────────────────┘ */
import * as core from '../core/index.js';
import { RELICS as DESIGN_RELICS } from './data/design_relics.js';
import { CHARS, ECON } from './data/run_data.js';
import { ascBattleRules } from './ascension.js';
import { novaUnlocked } from './meta.js';   // 进阶：按本场档位与第几场给 rules 覆盖

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 角色 ---------- */
/** 能不能选：core 的奖励池已实现（poolReady）且局内表里登记了。 */
/** meta（可选，局外进度）：诺瓦是最终解锁项，传了 meta 时还要满足 meta.js 的 NOVA_RULE（点亮第 4 段）；不传 = 只看卡池（测试 / 局内校验）。 */
export const charOpen = (k, meta) => !!(core.CHARACTERS[k] && core.CHARACTERS[k].poolReady && CHARS[k]) && (k !== 'nova' || !meta || novaUnlocked(meta, true));
export const charName = (k) => (core.CHARACTERS[k] ? core.CHARACTERS[k].name : CHARS[k] ? CHARS[k].name : '');

/* ---------- 卡牌（全部来自 core.CARDS） ---------- */
/** 诅咒「星蚀低语」：core v1.4 起有 curse1（type 'curse'，进战斗）；core 没有时才用这里的补位（只在局内牌组、不进战斗）。 */
const CURSE = Object.freeze({ id: 'curse1', name: '星蚀低语', type: 'curse', rarity: 'common', cost: '—', starter: false, signature: false, char: 'curse', kw: [], text: '不能打出。回合结束时若在手中，失去 1 生命。' });
export const CURSE_ID = CURSE.id;
export const isCurse = (id) => id === CURSE.id || !!(core.CARDS[id] && core.CARDS[id].type === 'curse');

/** 卡定义（显示与筛选用）：core 的字段原样 + 归一的几个键。 */
export function cardDef(id) {
  if (core.CARDS[id]) return core.CARDS[id];
  return id === CURSE.id ? CURSE : null;
}
export function cardName(id, up) { const c = cardDef(id); return c ? c.name + (up ? '+' : '') : '？'; }

const STUB = { rules: core.RULES, players: {}, enemies: [], cardDefs: null };
/** buildCard（src/battle/cards/card.js）要的 view：文案由 core.selectors.cardView 生成（含升级版）。 */
export function cardView(id, up) {
  if (id === CURSE.id && !core.CARDS[id]) return { id: CURSE.id, name: CURSE.name, type: 'skill', rarity: 'common', starter: false, duo: false, cost: '—', text: CURSE.text, kw: [], art: CURSE.id };
  let v = null;
  try { v = core.selectors.cardView(STUB, 'p1', up ? { id, up: 1 } : id); } catch (e) { v = null; }
  return v;
}
/** 卡上的关键词（浮窗 ≤ 4 条）：core 的 kw 键 → KEYWORDS 的名字与说明。 */
export function cardKeywords(id, up) {
  const c = up && core.CARDS_UP[id] ? core.CARDS_UP[id] : cardDef(id);
  if (!c || !c.kw) return [];
  return c.kw.slice(0, 4).map((k) => (core.KEYWORDS[k] ? { name: core.KEYWORDS[k].name, text: core.KEYWORDS[k].text } : null)).filter(Boolean);
}
/** 升级后的文案（浮窗"升级后："一行；若有减费或费用变动一并写出）。 */
export function upText(id) {
  const c = core.CARDS[id];
  if (!c || !c.up) return '';
  const u = core.CARDS_UP[id];
  const v = cardView(id, true);
  const body = v ? v.text.replace(/<[^>]+>/g, '') : '';
  const costChg = u && typeof c.cost === 'number' && typeof u.cost === 'number' && u.cost !== c.cost ? `费用 ${c.cost}→${u.cost}。` : '';
  return costChg + body;
}
/** v1.9 锻星：升级前后对照（core selectors.upgradeDiff）+ 数值项的显示名（CORE_REV 25 接进选牌器的升级比较）。 */
export const upgradeDiff = (id) => core.selectors.upgradeDiff(id);
export const UP_NUM_NAME = Object.freeze({
  dmg: '伤害', block: '格挡', blockAny: '格挡', blockBoth: '两人各格挡', blockAlly: '搭档格挡', blockDouble: '格挡翻倍', blockPerTrap: '每张伏星格挡',
  thorns: '反击', det: '引爆每层', mark: '刻印', markHit: '每段刻印', burn: '灼烧', burnHit: '每段灼烧', burnAll: '全体灼烧', load: '装填',
  draw: '抽牌', drawAlly: '搭档抽牌', vuln: '易伤', str: '力量', keepBlock: '格挡保留', blockBurst: '盾爆', thornsDouble: '反击翻倍',
  intercept: '迎击', trapBonus: '每张伏星加伤', linkBlock: '连携格挡', linkMark: '连携刻印', detBoost: '下次引爆每层', allyDetBoost: '搭档下次引爆每层',
  purge: '拂除', pickDiscard: '选弃', spill: '满溢每层', armor: '霜铠', frostHit: '每段冻伤', frostAll: '全体冻伤', edge: '凝锋', plusIfPartnerMark: '有负面加伤',
});
export const plainText = (id, up) => { const v = cardView(id, up); return v ? String(v.text).replace(/<[^>]+>/g, '') : ''; };

/** 构筑概览（刻 / 爆 / 伏 / 防）：读 core 的效果字段。 */
export function kindOf(id) {
  const c = core.CARDS[id];
  if (!c) return { mark: false, det: false, trap: false, def: false };
  const det = !!(c.det || c.detBurn || c.detAoe || c.detAoeBurn || c.detBlockAlly || c.detBoth);
  return {
    mark: !!(c.mark || c.markHit || c.markAll || c.multiply || c.linkMark || (c.trap && (c.trap.mark || c.trap.markTarget || c.trap.markBoth))),
    det, trap: c.type === 'trap',
    def: c.type !== 'attack' && !!(c.block || c.blockAny || c.blockAlly || c.blockBoth || (c.trap && (c.trap.block || c.trap.blockBoth))),
  };
}
/** 联动牌（共修只能选它）：core 现算的 linked。 */
export const isLinked = (id) => !!(core.CARDS[id] && core.CARDS[id].linked);
/** 赠予 / 代买 / 交换：core.canTransfer（标志牌三种都禁、起始牌不能交换；toCh = 收牌人的角色键时再查卡的 notFor）。返回 '' 或不可用原因。 */
export function transferWhy(id, kind, toCh) {
  if (id === CURSE.id) return '诅咒不能流通';
  const r = core.canTransfer(id, kind, toCh);
  return r.ok ? '' : r.reason;
}
/** 这张牌能不能进角色 ch 的牌组（卡的 notFor，例：援护不给菲尔）：'' 或原因。自己买柜台 / 分头行动买货架也要查。 */
export const forWhy = (id, ch) => core.notForWhy(id, ch);

/* ---------- 遗物：core 优先，其余用设计表补位（只显示，不进战斗） ---------- */
const CORE_RELIC_BY_NAME = {};
for (const k in core.RELICS) CORE_RELIC_BY_NAME[core.RELICS[k].name] = core.RELICS[k];
const EXTRA = {};
for (const r of DESIGN_RELICS) if (!CORE_RELIC_BY_NAME[r.name]) EXTRA['d:' + r.id] = r;
/** 遗物显示条目 {id, name, text, rarity, res, boss, start, core}。id = core 的 id，或补位的 'd:<设计 id>'。 */
export function relicDef(id) {
  if (core.RELICS[id]) {
    const v = core.selectors.relicView(id);
    return { id, name: v.name, text: v.text, rarity: v.rarity, res: !!v.shared, char: v.char || null, boss: !!v.boss, start: !!v.starter, core: true };
  }
  const d = EXTRA[id];
  if (!d) return null;
  return { id, name: d.name, text: d.text, rarity: d.rarity || 'common', res: !!d.res, boss: d.source === 'boss', start: false, core: false, requires: d.requires || null };
}
/** 遗物池（星匣 / 商店 / 事件）：core 允许进池的 + 设计表补位的普通池；boss = 首领遗物池（v1.3：core 的首领遗物）。 */
export function relicPool(chars, boss, act, rinBond) {
  if (boss) return core.relicPoolIds(chars, { boss: true, act }).concat(Object.keys(EXTRA).filter((id) => EXTRA[id].source === 'boss'));
  const out = core.relicPoolIds(chars, { act, rinBond });   // act：fromAct 更晚的遗物不进池（第三幕起的遗物；第一、二幕的池逐位不变）
  const design = { lu: 'lutia', no: 'nova', gun: 'gunner' };
  for (const id of Object.keys(EXTRA)) {
    const d = EXTRA[id];
    if (d.source !== 'pool') continue;
    if (d.requires && !chars.includes(design[d.requires] || d.requires)) continue;
    out.push(id);
  }
  return out;
}

/* ---------- 起始配置 ---------- */
export function startConfig(charKey) {
  const s = core.starterConfig(charKey);
  return { deck: s.deck.slice(), relics: s.relics.slice(), maxHp: core.RULES.maxHp, gold: ECON.startGold, firstDet: s.firstDet, signature: s.signature.slice() };
}

/* ---------- 开战配置 ---------- */
/** 局内牌组 → core 牌组（卡 id 或 {id, up: 1}）；诅咒先不进战斗（TODO 规则岗）。 */
export function toCoreDeck(deck) {
  const out = [];
  for (const it of deck) {
    if (!core.CARDS[it.id]) continue;
    out.push(it.up ? { id: it.id, up: 1 } : it.id);
  }
  if (!out.length) out.push('strike');
  return out;
}
/** 局内遗物条目 → core 遗物 id：遗物用 id，开局物资 / 事件遗物用 key（v1.3：core 里同名同 key）；core 没有的返回 null。 */
export function coreRelicId(r) {
  if (!r) return null;
  if (r.id && core.RELICS[r.id]) return r.id;
  if (r.key && core.RELICS[r.key]) return r.key;
  return null;
}
/** 局内遗物 → BattleConfig.relics（只带 core 有的；共鸣遗物进 shared，去重）。 */
function coreRelics(run) {
  const out = { p1: [], p2: [], shared: [] };
  for (const pid of ['p1', 'p2']) for (const r of run.P[pid].relics) {
    const id = coreRelicId(r);
    if (!id || r.once) continue;   // v1.7 一次性补给拿到时已结算、碎裂，不进战斗
    if (core.RELICS[id].shared) { if (!out.shared.includes(id)) out.shared.push(id); } else if (!out[pid].includes(id)) out[pid].push(id);
  }
  // 临时增益（事件"星辉电池"、守夜者的"警觉"）：借用 core 遗物的效果，只在接下来 n 场战斗里带上（flow.battleWon 扣次数）；
  // 本人已经有同一件遗物时不叠加（去重）。
  for (const pid of ['p1', 'p2']) for (const t of run.P[pid].temp || []) {
    if (t.n > 0 && core.RELICS[t.id] && !core.RELICS[t.id].shared && !out[pid].includes(t.id)) out[pid].push(t.id);
  }
  return out;
}
/** v1.8 星露瓶位（旧档没有 items 时按空瓶位算）。 */
const itemsOf = (P) => (Array.isArray(P.items) ? P.items.slice() : new Array(core.ITEM_SLOTS).fill(null));
/** 开战配置（交给 battle_bridge → controller.start）。 */
export function battleConfig(run, enc, seed) {
  const hp = {}, maxHp = {};
  for (const pid of ['p1', 'p2']) { const P = run.P[pid]; maxHp[pid] = Math.max(1, P.maxHp | 0); hp[pid] = Math.max(1, Math.min(P.hp, maxHp[pid])); }   // 每人最大生命进战斗（旧口径截到 RULES.maxHp = 75，+8 上限在战斗里不生效）
  // 敌人亚种（敌人变体 v1）：本幕第几场普通战 + 战斗种子派生的哈希 → 换不换、换哪只（不耗局内 / 战斗随机流；联机由主机算好随配置下发）
  // 第一幕起改由 flow 在建战斗步骤时按编排表定好（step.subs，亚种分布岗 2026-11-21：混编 / 进阶 / 本局见过的优先）；步骤里没有 subs 字段的（第二、三幕、旧存档）照旧按战斗种子掷
  const st = run.step && run.step.t === 'battle' && run.step.enc === enc ? run.step : null;
  const fightNo = (run.fightsDone || 0) - ((run.actStart && run.actStart.fights) || 0) + 1;
  const subs = st && st.subs !== undefined ? st.subs : core.rollSubs(core.ENCOUNTERS[enc], ((seed >>> 0) ^ 0x9e3779b9) >>> 0, { battleNo: fightNo, EN: core.ENEMIES });
  const cfg = core.battleConfig({
    enc, seed: seed >>> 0, chars: { p1: run.P.p1.ch, p2: run.P.p2.ch },
    decks: { p1: toCoreDeck(run.P.p1.deck), p2: toCoreDeck(run.P.p2.deck) },
    rinRings: run.flags?.rinRings || 0, rinBond: run.flags?.rinBond, rinBacklashPerRing: run.flags?.rinBacklashPerRing,
    hp, relics: coreRelics(run), firstBattle: run.battlesDone === 0, subs,
    items: { p1: itemsOf(run.P.p1), p2: itemsOf(run.P.p2) },   // v1.8 星露瓶位（战斗里用掉的随战果写回 run）
  });
  // 进阶（src/run/ascension.js）：敌人生命倍率、伏星位、唤醒费用、合体技解锁数、横扫 / 凝视改写；进阶 0 → null，配置逐位不变
  const ar = run.asc ? ascBattleRules(run.asc, (core.ENCOUNTERS[enc] && core.ENCOUNTERS[enc].tier) || 'normal', run.act || 1, run.battlesDone + 1) : null;
  if (ar) cfg.rules = Object.assign({}, cfg.rules || {}, ar);
  // 星蚀扇区：普通战与精英战套用星蚀强化（敌人生命 ×1.6，不加攻击）；星蚀之夜（anomaly）不再叠层
  const battleKind = st ? st.kind : (core.ENCOUNTERS[enc] && core.ENCOUNTERS[enc].tier === 'elite' ? 'elite' : 'fight');
  if (run.lastZone === 'eclipse' && (battleKind === 'fight' || battleKind === 'elite')) {
    cfg.rules = Object.assign({}, cfg.rules || {}, { eclipseStrong: true });
  }
  // 终幕「织机守卫·回响」：回响本局第一幕打过的首领（core 只在开战配置带 echo 时才存，第一到第三幕配置逐位不变）
  if ((run.act || 1) >= 4) { const a1 = (run.acts || []).find((x) => x.act === 1); if (a1 && a1.boss) cfg.echo = a1.boss; }
  cfg.run = true;
  cfg.act = run.act || 1;      // 第几幕：战斗背景 / 全局舞台色板（battle_bridge 读）；红线上限由 core 按遭遇的 act 取（RULES.actCaps）
  cfg.chars = { p1: run.P.p1.ch, p2: run.P.p2.ch };   // 战场选演员用（stage/cast 的 HERO_ACTORS 应按它填：TODO 演员接入岗）；core 不读
  cfg.maxHp = maxHp;           // 每人最大生命（core createBattle 读，CORE_REV 13）
  return cfg;
}

export const ENCOUNTERS = core.ENCOUNTERS;
export const encName = (id) => (core.ENCOUNTERS[id] ? core.ENCOUNTERS[id].name : id);
export const RARITY_ORDER = core.RARITY_ORDER;
export const rarityName = (k) => (core.RARITY[k] ? core.RARITY[k].name : '');
export const typeName = (k) => (k === 'curse' ? '诅咒' : core.CARD_TYPES[k] ? core.CARD_TYPES[k].name : '');
export const OWNER_NAME = Object.freeze({ any: '起始', lutia: '露缇亚', nova: '诺瓦', gunner: '菲尔', rin: '凛', colorless: '通用', duo: '双人', curse: '诅咒' });
