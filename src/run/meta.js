/* 归途星图（局外成长）：星图点、解锁表、归途四段、同伴、外观、进阶记录。规则数据的唯一来源；纯数据 + 纯函数，不碰 DOM、不碰 localStorage
 * （读写存档在 flow.loadMeta / saveMeta，本文件只做迁移与结算）。设计：doc/twin-spire/design/局外成长与进阶_v1.md。
 *
 * 原则（杀戮尖塔式"解锁多样性，不解锁数值"）：
 *   - 解锁的是**选项**：卡进奖励池、遗物进星匣池、开局物资多两种、？事件多两个、着陆时同伴多翻出一件、外观、进阶难度、诺瓦；
 *     没有最大生命、开局金币、伤害这类永久数值。全解锁 = 现行标定口径（模拟链默认就是全解锁）。
 *   - 新玩家锁住的卡都是 v1.5 扩充卡（T3，第二幕起才进池）里的构筑件，第一幕逐位不变；第三幕的拂除解法牌永远不锁。
 *   - 投入越深越安全：星图点、点亮的段、解锁永远不丢；失败也按走到哪里给点。
 *   - 顺序固定、不随机；联机：开局时主机按自己的局外进度把"这一局开放什么"写进 run.unl（两端同序）。
 *
 * 存档 localStorage 'ts_run_meta_v1'（和星录 codex、最近事件 / 首领同一份），v2 字段见 DEF；migrateMeta 给旧档补缺省。 */
import { MAX_ASC, ascPtsMult } from './ascension.js';
import * as core from '../core/index.js';
import { migrateSkins, SKINS_DEF } from './skins.js';   // 星绘卡面（局外收藏，2026-11-22）

export const META_V = 2;
/** 局外存档缺省（v1 只有 pts / segs / runs / best；其余字段 v2 起有）。 */
export const META_DEF = Object.freeze({
  v: META_V, pts: 0, segs: 0, runs: 0, best: 0,
  wins: 0,                 // 通关次数（任意进阶）
  ascMax: 0,               // 已开放的最高进阶（0 = 还没开放；首次通关 → 1；在进阶 N 通关 → N + 1，封顶 MAX_ASC）
  ascLast: 0,              // 上一局选的进阶（选角页默认停在这里）
  ascRec: {},              // 进阶记录 { 级: { runs, wins, best: '第 N 幕 第 M 层' 的数值 act*100+floor } }
  known: [],               // 已经展示过"新解锁"提示的解锁 id（主页 / 星图页的"新"角标）
  cos: { dial: 'porcelain', sky: 1 },   // 外观：星盘配色、主页星空（按幕色板）
  skins: SKINS_DEF,        // 星绘卡面收藏 { own, use, auto, dry, noRare, dup, got, pts, log }（src/run/skins.js；本机各记各的）
});

/** 旧档 / 坏档 → v2（不改传入对象以外的东西；null → 缺省）。 */
export function migrateMeta(m) {
  const o = m && typeof m === 'object' ? m : {};
  for (const k of Object.keys(META_DEF)) if (o[k] == null) o[k] = JSON.parse(JSON.stringify(META_DEF[k]));
  if (typeof o.cos !== 'object') o.cos = { dial: 'porcelain', sky: 1 };
  if (!Array.isArray(o.known)) o.known = [];
  if (typeof o.ascRec !== 'object' || Array.isArray(o.ascRec)) o.ascRec = {};
  o.ascMax = Math.max(0, Math.min(MAX_ASC, o.ascMax | 0));
  o.ascLast = Math.max(0, Math.min(o.ascMax, o.ascLast | 0));
  o.skins = migrateSkins(o.skins);
  o.v = META_V;
  return o;
}

/* ======================= 归途四段：每段对应一幕（首次打倒该幕首领点亮） ======================= */
export const SEGMENTS = Object.freeze([
  { seg: 1, act: 1, name: '翠澜星', companion: 'wind', compName: '牧风人同伴',
    clue: '星舟残骸里的航行日志："我们不是第一批坠落者。"坐标指向一颗黄昏不落的星。' },
  { seg: 2, act: 2, name: '暮阶星', companion: 'soren', compName: '索伦（灯匠）',
    clue: '铜衣客把归途星图的第二段刻进了静日门："门的守护者认得我们的星盘。"' },
  { seg: 3, act: 3, name: '渊冰星', companion: 'lan', compName: '澜（潜冰者）',
    clue: '船长维迦日志的最后一页："第三段交给霜裔保管。所有门的源头，在织机里。"' },
  { seg: 4, act: 4, name: '织星者核心', companion: null, compName: '',
    clue: '四段连成一条星径。维迦守了六十年的织机，终于等到两个人一起来。' },
].map(Object.freeze));

/** 同伴：首次打倒某幕首领 = 结识那颗星球的同伴 → 之后每局到那一幕着陆（第一幕是坠毁的星舟）时多翻出一件物资（4 → 5 件里两人各拿 1 件）。
 *  增加的是选择，不是数值（局内流程 §6.2"唯一一条略带力度的解锁"）；可玩角色化是储备（路线图 §6）。 */
export const LANDING_BASE = 4, LANDING_WITH_COMPANION = 5;

/* ======================= 星图点解锁表（固定顺序；同一档里的内容一起开放） ======================= */
/** 卡池档：只锁 v1.5 扩充卡（T3）里的构筑件；拂除解法牌（净尘斩、清膛、拂尘）和两张 0 费普通（星屑连点、点射牵制）永远开放。 */
const CARD_TIERS = Object.freeze({
  cards1: Object.freeze(['chainGuard', 'thornSigil', 'oathCrown', 'ammoNest', 'sideFire', 'crossFire']),                    // 星盾守誓 / 转轮满膛的扩展
  cards2: Object.freeze(['starGrant', 'starKeep', 'starSky', 'fuseShell', 'flareEcho', 'whirlFlame', 'cableStrike']),        // 流星连斩 / 引爆火的扩展 + 双人
  cards3: Object.freeze(['dawnCombo', 'heavenFall', 'eternalFlame', 'sunWind', 'twinCrown']),                                 // 破晓终结 / 星火连射的扩展 + 双人
});
/** 遗物档：规则改写 / 引擎件（机器人测出的下限本来就远低于设计价值，锁住对新手的硬强度影响小，卡池扩充岗 2026-11-21 确认）。 */
const RELIC_TIERS = Object.freeze({
  relics1: Object.freeze(['echoFork', 'guardCrest', 'twinOrbit']),
  relics2: Object.freeze(['resonChord', 'weaverPrism', 'fallingTassel']),
});
/** 开局物资档：坠毁的星舟多两种可选（core/data/relics.js 的 source: 'supply'，只用已有效果字段）。 */
export const SUPPLY_UNLOCK = Object.freeze(['rescueLine', 'trapKit']);
/** 开局物资条目（flow.supplyDef / applySupply 的形状；文案从 core 的遗物字段生成，规则单一来源）。 */
export const META_SUPPLIES = Object.freeze(SUPPLY_UNLOCK.map((key) => {
  const r = core.RELICS[key], v = r ? core.selectors.relicView(key) : null;
  return Object.freeze({ key, name: v ? v.name : key, kind: 'relic', rarity: (r && r.rarity) || 'common', res: !!(r && r.shared), text: v ? v.text : '', meta: true });
}));
/** 事件档：src/run/events_meta.js。 */
const EVENT_UNLOCK = Object.freeze([31, 231]);
/** 外观：星盘配色（主页星盘仪 + 归途星图；颜色全部复用 tokens 里已有的色，不另起色值）。 */
export const DIAL_SKINS = Object.freeze([
  { id: 'porcelain', name: '织星白瓷', unlock: null },
  { id: 'frost', name: '渊冰霜蓝', unlock: 'dialFrost' },
  { id: 'dusk', name: '暮阶铜金', unlock: 'dialDusk' },
  { id: 'duo', name: '双星对拍', unlock: 'dialDuo' },
].map(Object.freeze));

/**
 * 解锁表（按星图点累计的固定顺序）。kind：cards / relics / supply / events / cos。
 * 阈值曲线见设计文档 §2.3（work/meta_v1/meta_curve.mjs：中位玩家约 2 / 3 / 4 / 6 / 7 / 9 / 11 局到各档；外观在后面给高进阶留目标）。
 */
export const UNLOCKS = Object.freeze([
  { id: 'cards1', pts: 15, kind: 'cards', name: '星河 · 第一卷', text: '露缇亚 3 张、菲尔 3 张新卡进奖励池（第二幕起出现）', list: CARD_TIERS.cards1 },
  { id: 'supply1', pts: 35, kind: 'supply', name: '星舟货舱', text: '坠毁的星舟多两种开局物资：星舟救生索、伏星工具匣', list: SUPPLY_UNLOCK },
  { id: 'relics1', pts: 60, kind: 'relics', name: '星匣 · 前人遗物', text: '回响音叉、护星徽记、双子星轨进遗物池', list: RELIC_TIERS.relics1 },
  { id: 'cards2', pts: 90, kind: 'cards', name: '星河 · 第二卷', text: '露缇亚 3 张、菲尔 3 张、双人 1 张新卡进奖励池', list: CARD_TIERS.cards2 },
  { id: 'events1', pts: 125, kind: 'events', name: '前人的足迹', text: '两个新的？事件：前人的营火（第一幕）、铜衣客的星图残页（第二幕）', list: EVENT_UNLOCK },
  { id: 'relics2', pts: 165, kind: 'relics', name: '星匣 · 织星者的工艺', text: '双星和弦、织星者棱镜、坠星剑穗进遗物池', list: RELIC_TIERS.relics2 },
  { id: 'cards3', pts: 210, kind: 'cards', name: '星河 · 第三卷', text: '露缇亚 2 张、菲尔 2 张、双人 1 张新卡进奖励池', list: CARD_TIERS.cards3 },
  { id: 'dialFrost', pts: 270, kind: 'cos', name: '星盘配色 · 渊冰霜蓝', text: '主页星盘仪与归途星图换成霜蓝配色', list: ['frost'] },
  { id: 'dialDusk', pts: 340, kind: 'cos', name: '星盘配色 · 暮阶铜金', text: '主页星盘仪与归途星图换成铜金配色', list: ['dusk'] },
  { id: 'dialDuo', pts: 420, kind: 'cos', name: '星盘配色 · 双星对拍', text: '两人识别色交替的星盘配色', list: ['duo'] },
].map(Object.freeze));
export const unlockById = (id) => UNLOCKS.find((u) => u.id === id) || null;

/** 诺瓦（最终解锁项）：首次走完四幕（点亮第 4 段）+ 规则核心里诺瓦的卡池已实现（poolReady）。两条都满足才开放。 */
export const NOVA_RULE = Object.freeze({ segs: 4, text: '首次走完四幕（点亮归途星图第 4 段）后解锁；诺瓦的卡池还在开发中' });
export const novaUnlocked = (meta, poolReady) => !!poolReady && ((meta && meta.segs) || 0) >= NOVA_RULE.segs;

/** 某份局外进度已开放的解锁 id（按星图点）。 */
export function unlockedIds(meta) {
  const pts = (meta && meta.pts) || 0;
  return UNLOCKS.filter((u) => pts >= u.pts).map((u) => u.id);
}
/** 下一档（没有 = null）。 */
export function nextUnlock(meta) { const pts = (meta && meta.pts) || 0; return UNLOCKS.find((u) => pts < u.pts) || null; }
/** 结识过的同伴的幕号（= 点亮过的段，只算有同伴的段）。 */
export const companionActs = (meta) => SEGMENTS.filter((s) => s.companion && ((meta && meta.segs) || 0) >= s.seg).map((s) => s.act);

/**
 * 这一局开放什么（开局时由 flow.newRun 读一次，写进 run.unl；局域网按主机）。纯 JSON：
 *   lockCards / lockRelics  还没解锁的卡 / 遗物（奖励、商店、事件、星匣都排除）
 *   supplies                解锁了的开局物资（坠毁的星舟物资池追加）
 *   events                  解锁了的事件 id（events_meta）
 *   comp                    结识了同伴的幕号（该幕着陆物资 4 → 5 件）
 */
export function runUnlocks(meta) {
  const got = new Set(unlockedIds(meta));
  const lock = (kind) => UNLOCKS.filter((u) => u.kind === kind && !got.has(u.id)).flatMap((u) => u.list);
  const open = (kind) => UNLOCKS.filter((u) => u.kind === kind && got.has(u.id)).flatMap((u) => u.list);
  return { lockCards: lock('cards'), lockRelics: lock('relics'), supplies: open('supply'), events: open('events'), comp: companionActs(meta) };
}
/** 全解锁（局外调试、模拟默认口径）。 */
export const ALL_UNLOCKED = Object.freeze({ lockCards: [], lockRelics: [], supplies: SUPPLY_UNLOCK.slice(), events: EVENT_UNLOCK.slice(), comp: [1, 2, 3] });

/** 模拟的局外对照（tools/sim/run.mjs --lock all | <星图点>）：返回 runActLoop 的 opts.lock。 */
export function lockedForSim(arg) {
  const pts = arg === 'all' || arg == null ? 0 : Math.max(0, Number(arg) || 0);
  const u = runUnlocks({ pts, segs: 0 });
  return { tag: arg === 'all' || arg == null ? '全锁（新玩家）' : `星图点 ${pts}`, cards: u.lockCards, relics: u.lockRelics, supplies: u.supplies };
}

/* ======================= 星图点 ======================= */
/** 星图点公式（失败也给：走到哪算到哪）。r = 结算记录 {floors, elites, cleared, firstSegs, win, allClear}，asc = 进阶级。
 *  每层 +1、精英 +3、首领 +10、首次点亮一段 +10、通关 +20；再 × 进阶加成（每级 +5%，向下取整）；最少 3 点。 */
export const PTS = Object.freeze({ floor: 1, elite: 3, boss: 10, firstSeg: 10, clear: 20, min: 3 });
export function pointsOf(r, asc) {
  const base = r.floors * PTS.floor + r.elites * PTS.elite + r.cleared * PTS.boss + r.firstSegs * PTS.firstSeg + (r.allClear ? PTS.clear : 0);
  const total = Math.max(PTS.min, Math.floor(base * ascPtsMult(asc)));
  return { base, bonus: total - base, total };
}

/**
 * 一局结束：把结算记录记进局外进度（原地改 meta 并返回报告）。r = flow.finishRun 算出的记录（含 pts 明细）；asc = 本局进阶。
 * 报告 {unlocked: [解锁 id], segsLit: [新点亮的段号], ascOpened: 新开放的进阶级 | 0, novaOpened}。
 */
export function applyRun(meta, r, asc) {
  const m = migrateMeta(meta);
  const before = new Set(unlockedIds(m)), segs0 = m.segs || 0, ascMax0 = m.ascMax;
  m.pts += r.pts; m.runs++;
  if (r.allClear) m.wins++;
  m.segs = Math.max(segs0, r.cleared);
  m.best = Math.max(m.best || 0, r.floors);
  const a = Math.max(0, Math.min(MAX_ASC, asc | 0));
  const rec = m.ascRec[a] || (m.ascRec[a] = { runs: 0, wins: 0, best: 0 });
  rec.runs++; if (r.allClear) rec.wins++;
  rec.best = Math.max(rec.best, (r.act || 1) * 100 + (r.allClear ? 99 : r.floor || 0));
  if (r.allClear) m.ascMax = Math.max(m.ascMax, Math.min(MAX_ASC, a + 1));
  m.ascLast = a;
  const unlocked = unlockedIds(m).filter((id) => !before.has(id));
  const segsLit = []; for (let s = segs0 + 1; s <= m.segs; s++) segsLit.push(s);
  return { unlocked, segsLit, ascOpened: m.ascMax > ascMax0 ? m.ascMax : 0, novaOpened: segs0 < NOVA_RULE.segs && m.segs >= NOVA_RULE.segs };
}

/* ======================= 外观 ======================= */
/** 能用的星盘配色 id（默认 + 已解锁）。 */
export const dialSkinsOpen = (meta) => DIAL_SKINS.filter((s) => !s.unlock || unlockedIds(meta).includes(s.unlock)).map((s) => s.id);
/** 能用的主页星空（按幕色板）：翠澜（第一幕）一直有；点亮第 N 段 → 那颗星球（第 N 幕）的星空。 */
export const skiesOpen = (meta) => { const out = [1]; for (let a = 2; a <= 4; a++) if (((meta && meta.segs) || 0) >= a) out.push(a); return out; };
/** 当前生效的外观（存档里选的不可用时回落缺省）。 */
export function cosmetic(meta) {
  const m = meta || {}, c = m.cos || {};
  return { dial: dialSkinsOpen(m).includes(c.dial) ? c.dial : 'porcelain', sky: skiesOpen(m).includes(c.sky) ? c.sky : 1 };
}
