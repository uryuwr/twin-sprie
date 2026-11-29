/* 局内抽取（第一幕闭环）：战后卡牌奖励转给 core.rollCardReward；core 还没有的部分在这里本地实现（TODO 规则岗）。
 *   rollCards     战斗 / 首领奖励 → core.rollCardReward（来源 77/8/15、软保底、分层 openTiers、新词预算、第 4 场起 25% 偏置）；
 *                 事件的"罕见卡三选一（本角色池）""稀有卡三选一"→ 本地从 core.cardPool 抽（core 没有按品级的奖励入口）。
 *   rollRelics    遗物（星匣 / 商店 / 事件）：池 = core_adapter.relicPool（core.relicPoolIds；v1.3 起第一幕遗物全部在 core 实现、战斗里生效，设计表补位为空）。
 *   genShop       商店（局内流程 §3.1：个人货架 5 张 1 张半价 + 共享柜台 2 卡 3 遗物；价格 局内流程 §5）。
 * 随机：局内分流 run.rs.<流>（整数）↔ core 的 {s} 状态对象，调用前后互相写回，结果确定。 */
import * as core from '../core/index.js';
import { cardDef, relicDef, relicPool, RARITY_ORDER, transferWhy } from './core_adapter.js';

const RORD = RARITY_ORDER;
const seenOf = (run, p) => run.P[p].seenKw || (run.P[p].seenKw = []);
export function markSeen(run, p, ids) {
  const S = seenOf(run, p);
  for (const id of ids) { const c = core.CARDS[id]; if (c) for (const k of c.kw) if (!S.includes(k)) S.push(k); }
}
/* 局外解锁（归途星图，src/run/meta.js）：run.unl.lockCards / lockRelics 是这一局还没开放的卡 / 遗物（开局从局外进度读一次）。
 * 没有 run.unl（旧存档）或列表为空时一律不过滤、不改随机消耗（= 全解锁 = 现行口径）。 */
const lockSet = (run, k) => { const a = run && run.unl && run.unl[k]; return a && a.length ? new Set(a) : null; };
/** 卡池过滤（商店货架 / 柜台、事件三选一、以物易物都走它）：core.cardPool 去掉这一局还没解锁的卡。 */
export function poolOf(run, src, opts) {
  const o = Object.assign({ act: (run && run.act) || 1 }, opts || {});
  const L = lockSet(run, 'lockCards');
  let pool = core.cardPool(src, o);
  if (L) pool = pool.filter((id) => !L.has(id));
  let deck = o.deck, ch = o.char;
  if (!deck && run && run.P && src !== 'colorless' && src !== 'duo') {
    ch = ch || src;
    for (const pid of ['p1', 'p2']) if (run.P[pid] && run.P[pid].ch === ch) { deck = run.P[pid].deck; break; }
  }
  if (deck && ch && core.blockedOffers) {
    const blocked = core.blockedOffers(deck, ch, o.act || 1);
    if (blocked.size) pool = pool.filter((id) => !blocked.has(id));
  }
  return pool;
}
const tiersOf = (run) => core.openTiers(run.battlesDone, run.elitesDone > 0, run.act || 1);   // 第二幕起多开 T3（卡池扩充 v1.5）

/** 用局内的某条随机流跑一段 core 的随机函数（{s} 状态写回 run.rs）。 */
function withStream(run, stream, fn) {
  const rng = { s: run.rs[stream] | 0 };
  const out = fn(rng);
  run.rs[stream] = rng.s | 0;
  return out;
}

/** 卡牌三选一（支持 extraOpts = { n, exclude } 用于单张刷新）。kind：fight / elite / boss / guard（战斗奖励，走 core）；unc / rare（事件，本地）。ownOnly：只从本角色池。 */
export function rollCards(run, R, p, kind, ownOnly, chOver, extraOpts) {
  const P = run.P[p];
  if (kind === 'fight' || kind === 'elite' || kind === 'boss' || kind === 'guard') {   // guard：终幕守关首领（core REWARD.byAct[4].guard）
    const lock = lockSet(run, 'lockCards');
    const guaranteeRare = (kind === 'fight' || kind === 'elite') && run.lastZone === 'eclipse';
    const ex = extraOpts && extraOpts.exclude ? [...new Set([...(lock ? run.unl.lockCards : []), ...extraOpts.exclude])] : (lock ? run.unl.lockCards : null);
    const hasOpt = ex || guaranteeRare || (extraOpts && extraOpts.n);
    const opts = hasOpt ? { ...(ex ? { exclude: ex } : {}), ...(guaranteeRare ? { guaranteeRare: true } : {}), ...(extraOpts && extraOpts.n ? { n: extraOpts.n } : {}) } : undefined;
    const r = withStream(run, 'reward', (rng) => core.rollCardReward({
      char: P.ch, deck: P.deck.map((x) => (x.up ? { id: x.id, up: 1 } : x.id)), battleNo: run.battlesDone, eliteCleared: run.elitesDone > 0,
      kind: kind === 'fight' ? 'normal' : kind, rarePity: P.pity, seen: seenOf(run, p).slice(), act: run.act || 1,
    }, rng, opts));   // 局外未解锁的卡不出 / 星蚀扇区三选一保底 1 张稀有
    if (!(extraOpts && extraOpts.keepPity)) P.pity = r.rarePity;
    const ids = r.cards.map((c) => c.id);
    markSeen(run, p, ids);
    return ids;
  }
  // 事件：罕见（本角色池）/ 稀有（本角色 + 通用 + 双人）三选一，不受分层限制（事件奖励本来就是"超前拿一张"）
  const rarity = kind === 'unc' ? 'uncommon' : 'rare';
  const tiers = (run.act || 1) >= 2 ? core.openTiers(99, true, run.act) : undefined;   // 第二幕起事件也能出 T3 新卡（第一幕缺省分层，结果逐位不变）
  let pool = poolOf(run, chOver || P.ch, { rarity, tiers, for: P.ch, deck: chOver ? undefined : P.deck, char: chOver || P.ch });   // for：卡的 notFor（援护不给菲尔）
  if (chOver) pool = pool.filter((id) => !transferWhy(id, 'gift'));   // 别人的卡池（终幕「没送出的礼物」）：标志牌等不能流通的不出
  if (!ownOnly) pool = pool.concat(poolOf(run, 'colorless', { rarity, tiers, for: P.ch }), poolOf(run, 'duo', { rarity, tiers, for: P.ch }));
  const ids = R.shuffle('reward', pool).slice(0, 3);
  markSeen(run, p, ids);
  return ids;
}

/** 某人已有的遗物 id（池里的遗物带 id；开局物资 / 事件遗物只有 key，也算上——去重口径：两人任一人有了就不再出，共鸣遗物两人各存一份）。 */
export const ownedRelicIds = (run, p) => run.P[p].relics.map((r) => r.id || r.key).filter(Boolean);
/** 两人已有的遗物 id 合集（星匣 / 商店 / 事件 / 首领遗物抽取都按它去重）。 */
export const teamRelicIds = (run) => ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
const charsOf = (run) => [run.P.p1.ch, run.P.p2.ch];

/** 遗物抽取：n 件、品级权重 w（普通 / 罕见 / 稀有）、resChance = 其中一格是共鸣遗物的概率、excl = 不能再出的 id。
 *  boost（可选）= {id: 权重}：同档候选里这些遗物按权重抽（缺省 1）；池里没有它们时走原来的等权抽法（随机消耗逐位不变）。 */
export function rollRelics(run, R, n, w, resChance, excl, boost) {
  const LR = lockSet(run, 'lockRelics');   // 局外未解锁的遗物不进星匣 / 商店 / 事件
  const chars = charsOf(run);
  const all = relicPool(chars, false, run.act || 1, run.flags?.rinBond).filter((id) => !excl.includes(id) && !(LR && LR.has(id)));
  const out = [], resSlot = R.rnd('relic') < resChance ? Math.floor(R.rnd('relic') * n) : -1;
  const usableBy = (id, ch) => { const r = relicDef(id); return !!(r && (!r.char || r.res || r.char === ch)); };
  const charCount = {};
  for (let i = 0; i < n; i++) {
    const rar = R.wpick('relic', [['common', w[0]], ['uncommon', w[1]], ['rare', w[2]]]);
    let res = i === resSlot, pool = [];
    // 11.27 #5 硬保底：同一角色专属遗物同盒最多 1 件；最后一格若某角色至今 0 件可用，则强制抽该角色可用的遗物
    let mustFor = null;
    if (n >= 2 && i === n - 1 && !res) {
      const missing = chars.filter((ch) => !out.some((id) => usableBy(id, ch)));
      if (missing.length === 1) mustFor = missing[0];
    }
    const okPick = (id, strictChar) => {
      if (out.includes(id)) return false;
      const r = relicDef(id);
      if (!r || r.res !== res) return false;
      if (mustFor && !usableBy(id, mustFor)) return false;
      if (strictChar && n >= 2 && r.char && !r.res && (charCount[r.char] || 0) >= 1) return false;
      return true;
    };
    for (let pass = 0; pass < 2 && !pool.length; pass++) {
      const strictChar = pass === 0;
      for (let g = 0; g < 2 && !pool.length; g++) {
        for (let j = RORD.indexOf(rar); j >= 0 && !pool.length; j--) pool = all.filter((id) => relicDef(id).rarity === RORD[j] && okPick(id, strictChar));
        for (let j = RORD.indexOf(rar) + 1; j < RORD.length && !pool.length; j++) pool = all.filter((id) => relicDef(id).rarity === RORD[j] && okPick(id, strictChar));
        if (!pool.length) res = !res;
      }
      if (!pool.length) res = i === resSlot;
    }
    if (pool.length) {
      const picked = boost && pool.some((id) => boost[id]) ? R.wpick('relic', pool.map((id) => [id, boost[id] || 1])) : R.pick('relic', pool);
      out.push(picked);
      const pr = relicDef(picked);
      if (pr && pr.char && !pr.res) charCount[pr.char] = (charCount[pr.char] || 0) + 1;
    }
  }
  return out;
}
/** 首领遗物：首领池抽 4 件（v1.3：首领遗物已进 core 并在战斗里生效；伊瑟之心的营地 / 虫洞代价读 core.RELICS.iseHeart.noRest / wormholeHeal，流程侧待接）。 */
export function rollBossRelics(run, R) {
  // 已有的首领遗物不再摆出来（第二幕起首领池仍含第一幕的首领遗物；第一幕谁都还没有首领遗物 → 池数组不变、随机消耗逐位不变）
  const own = teamRelicIds(run);
  return R.shuffle('relic', relicPool(charsOf(run), true, run.act || 1).filter((id) => !own.includes(id))).slice(0, 4);
}

/* 商店（生成、价格、购买、刷新）v1.3 起在 shop.js；这里保留旧导出名，免得界面 / 测试的 import 断掉。 */
export { genShop, removePrice } from './shop.js';
