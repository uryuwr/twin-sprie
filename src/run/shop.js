/* 商店（牧风人商队）规则：生成、价格、购买 / 买给搭档 / 合购 / 删卡 / 刷新。设计文档 doc/twin-spire/design/商店与经济_v1.md。
 * 界面（ui/screens/shop.js、分头行动）只收集操作，判定与结算都在这里（规则单一来源，玩法系统 范例 #3）；每个操作返回 '' = 成功，
 * 或一段"为什么不行"的原因（界面 data-off 用同一句）。
 *
 * 结构：个人货架 ×2（各 5 张本角色卡：攻击 2、技能 2、能力或伏星 1；1 张半价；每店可刷新 1 次）
 *      + 共享柜台（2 张通用 / 双人卡、2 件个人遗物（有商店专属遗物时第 1 格放它）、1 件共鸣遗物 = 合购、删卡服务）。
 * 价格：ECON（data/run_data.js）× 浮动 0.9–1.1；通用 / 双人卡 ×1.1；共鸣遗物 ×1.6 两人各付一半（向上取整）；
 *      删卡 70 起、这副牌组每删一次 +25（只计商店删卡），每店每副牌组 1 次；"牧风人的信任"本幕全部 ×0.8；
 *      付钱的人持有带 shopDiscount 的遗物（织星者会员证 0.2）时，他付的每一笔再 ×(1 − 折扣)：标价不变，按付钱的人现算实付（payPrice）。
 * 双人：买给搭档 / 替搭档付删卡 每店每人 1 件（对方可婉拒，单人双控直接成交）；标志牌不能代买；对方离店后不能发起合购。 */
import * as core from '../core/index.js';
import { cardDef, relicDef, transferWhy, forWhy, coreRelicId, RARITY_ORDER } from './core_adapter.js';
import { ECON } from './data/run_data.js';
import { rollRelics, ownedRelicIds, markSeen, poolOf } from './rules_local.js';
import { seeCards } from './codex.js';

const RORD = RARITY_ORDER;
const other = (p) => (p === 'p1' ? 'p2' : 'p1');
const tiersOf = (run) => core.openTiers(run.battlesDone, run.elitesDone > 0, run.act || 1);   // 第二幕起多开 T3
const seenOf = (run, p) => run.P[p].seenKw || (run.P[p].seenKw = []);

/** 本幕的价格系数（"牧风人的信任" = 0.8）。 */
export function priceMult(run) {
  const act = run.act || (run.map && run.map.act) || 1;
  return run.flags && run.flags.trust === act ? (run.flags.trustMult || ECON.trustMult) : 1;
}
/** 本次商店的星辉盛区折扣（无折扣时 = 1）。 */
export const shopDiscount = (run) => (run && run.step && (run.step.discount || (run.step.shop && run.step.shop.discount))) || 1;
const applyStepDiscount = (price, discount) => (discount && discount < 1 ? Math.max(1, Math.round(price * discount)) : price);
/** 付钱的人的个人折扣（core 遗物字段 shopDiscount，局内读；织星者会员证 = 0.2）。 */
export function payerMult(run, payer) {
  if (!payer || !run.P[payer]) return 1;
  let d = 0;
  for (const r of run.P[payer].relics) { const id = coreRelicId(r); if (id && core.RELICS[id].shopDiscount) d = Math.max(d, core.RELICS[id].shopDiscount); }
  return 1 - d;
}
/** payer 买这件实付多少（标价 × 个人折扣）。 */
export const payPrice = (run, w, payer) => Math.max(1, Math.round(w.price * payerMult(run, payer)));
/** 霜裔的冰镐（第三幕商店专属，removeFixed）：牌组主人带着它 → 这副牌组的删卡底价固定 N，不随次数上涨（折扣照算）。 */
function removeFixedOf(run, p) {
  let n = 0;
  for (const r of run.P[p].relics) { const id = coreRelicId(r); if (id && core.RELICS[id].removeFixed) n = n ? Math.min(n, core.RELICS[id].removeFixed) : core.RELICS[id].removeFixed; }
  return n;
}
/** 删卡价：70 + 25 × 这副牌组在商店删过的次数（冰镐：固定底价），× 信任折扣，× 付钱的人的个人折扣（payer 缺省 = 牌组主人），× 商店星辉折扣。 */
export const removePrice = (run, p, payer) => applyStepDiscount(Math.round((removeFixedOf(run, p) || ECON.removeBase + ECON.removeStep * run.P[p].removes) * priceMult(run) * payerMult(run, payer || p)), shopDiscount(run));
/** 刷新价（每店每个货架 1 次；p = 付钱的人）。 */
export const refreshPrice = (run, p) => applyStepDiscount(Math.round(ECON.refreshCost * priceMult(run) * payerMult(run, p)), shopDiscount(run));

const jitter = (R) => 0.9 + 0.2 * R.rnd('shop');
function cardPrice(run, R, id, k) { return Math.max(1, Math.round(ECON.cardPrice[cardDef(id).rarity] * jitter(R) * (k || 1) * priceMult(run))); }

/** 一个货架格：want = 'attack' | 'skill' | 'power' | 'trap'；ids = 本货架已有（不重复）；每个货架最多 1 张"本局新词"牌。 */
function shelfCard(run, R, p, want, ids) {
  const ch = run.P[p].ch, tiers = tiersOf(run), seen = seenOf(run, p);
  let r = R.wpick('shop', [['common', ECON.shelfRarity[0]], ['uncommon', ECON.shelfRarity[1]], ['rare', ECON.shelfRarity[2]]]);
  if (!tiers.includes('T2') && r === 'rare') r = 'uncommon';
  const nu = ids.some((id) => core.isNewWordCard(id, seen)), okKw = (id) => !(nu && core.isNewWordCard(id, seen));
  let pool = [];
  const deck = run.P[p].deck;
  for (let j = RORD.indexOf(r); j >= 0 && !pool.length; j--) pool = poolOf(run, ch, { tiers, rarity: RORD[j], deck, char: ch }).filter((id) => core.CARDS[id].type === want && !ids.includes(id) && okKw(id));
  if (!pool.length) pool = poolOf(run, ch, { tiers, deck, char: ch }).filter((id) => !ids.includes(id) && okKw(id));
  if (!pool.length) pool = poolOf(run, ch, { tiers, deck, char: ch }).filter((id) => !ids.includes(id));
  return pool.length ? R.pick('shop', pool) : null;
}
const SHELF_WANT = (R) => ['attack', 'attack', 'skill', 'skill', R.rnd('shop') < 0.5 ? 'power' : 'trap'];

/** 商店专属遗物（core 遗物 source = 'shop'，卡牌与数值岗 v1.4 计划新增；没有时为空，柜台回落普通池）。 */
export function shopOnlyRelics(run) {
  const chars = [run.P.p1.ch, run.P.p2.ch];
  return Object.keys(core.RELICS).filter((id) => {
    const r = core.RELICS[id];
    return r.source === 'shop' && (!r.fromAct || (run.act || 1) >= r.fromAct) && (!r.onlyWith || chars.includes(r.onlyWith)) && (!r.char || r.shared || chars.includes(r.char));
  });
}

/** 生成一家店（进店时一次，随机只走 run.rs.shop / relic）。 */
export function genShop(run, R, discount) {
  const tiers = tiersOf(run), shelf = {};
  for (const p of ['p1', 'p2']) {
    const ids = [];
    for (const t of SHELF_WANT(R)) { const id = shelfCard(run, R, p, t, ids); if (id) ids.push(id); }
    markSeen(run, p, ids);
    const half = Math.floor(R.rnd('shop') * ids.length);
    shelf[p] = ids.map((id, i) => ({ id, price: applyStepDiscount(cardPrice(run, R, id, i === half ? 0.5 : 1), discount), half: i === half, sold: false, to: null }));
  }
  const cc = [];
  for (let i = 0; i < 2; i++) {
    const src = i === 0 ? 'duo' : R.rnd('shop') < 0.5 ? 'colorless' : 'duo';
    const pool = poolOf(run, src, { tiers }).filter((id) => !cc.some((x) => x.id === id));   // 局外未解锁的卡不上柜台
    if (!pool.length) continue;
    const id = R.pick('shop', pool);
    cc.push({ id, price: applyStepDiscount(cardPrice(run, R, id, ECON.counterCardMult), discount), sold: false, to: null });
  }
  const excl = ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
  const so = shopOnlyRelics(run).filter((id) => !excl.includes(id));
  const first = so.length ? [R.pick('relic', so)] : [];
  const pr = first.concat(rollRelics(run, R, 2 - first.length, ECON.shopRelicW, 0, excl.concat(first)));
  const rr = rollRelics(run, R, 1, ECON.shopRelicW, 1, excl.concat(pr));
  const cr = pr.concat(rr).map((id) => {
    const r = relicDef(id);
    return { id, price: applyStepDiscount(Math.round(ECON.relicPrice[r.rarity] * (r.res ? ECON.sharedMult : 1) * jitter(R) * priceMult(run)), discount), sold: false, to: null, shopOnly: first.includes(id) };
  });
  seeCards(['p1', 'p2'].flatMap((p) => shelf[p].map((w) => w.id)).concat(cc.map((w) => w.id)));   // 星录：货架 / 柜台出现过即录入
  // v1.8 星露：每人货架 ITEM_DROP.shelf 瓶（随机只走 'item' 分流，不影响卡 / 遗物的货；按队伍角色过滤专属星露）
  const items = {};
  const partyChars = [run.P.p1.ch, run.P.p2.ch];
  const allowedItems = core.ITEM_IDS.filter((id) => { const it = core.ITEMS[id]; return it && (!it.char || partyChars.includes(it.char)); });
  const itemPool = allowedItems.length ? allowedItems : core.ITEM_IDS;
  for (const p of ['p1', 'p2']) items[p] = Array.from({ length: core.ITEM_DROP.shelf }, () => {
    const r = R.wpick('item', core.ITEM_DROP.rarityW), ids = itemPool.filter((id) => core.ITEMS[id].rarity === r);
    const id = R.pick('item', ids.length ? ids : itemPool);
    return { id, price: applyStepDiscount(Math.max(1, Math.round(core.ITEM_DROP.price[core.ITEMS[id].rarity] * (0.9 + 0.2 * R.rnd('item')) * priceMult(run))), discount), sold: false, to: null, item: true };
  });
  return { shelf, cc, cr, items, refreshed: { p1: false, p2: false } };
}

/* ---------- 操作（st = shop 步骤：{shelf, cc, cr, rm, gave, refreshed, left, want}） ---------- */
const itemOf = (st, where, i) => (where === 'cc' ? st.cc[i] : where === 'cr' ? st.cr[i] : isItemWhere(where) ? ((st.items || {})[where.slice(2)] || [])[i] || null : st.shelf[where.slice(2)] ? st.shelf[where.slice(2)][i] : null);
/** v1.8 星露货架：where = 'itp1' | 'itp2'（st.items[pid]）。 */
export const isItemWhere = (where) => typeof where === 'string' && where.startsWith('it');
const lack = (run, who, n, name) => `${name(who)}的金币不够：还差 ${n - run.P[who].gold}`;
const giftLeft = (st, payer) => (st.gave ? st.gave[payer] || 0 : 0) < ECON.buyForPerShop;

/* ---------- 共享柜台："意向 + 优先星"（局内流程 §3.1 v1.1，审查 #25：先到先得是比手速） ----------
 * 柜台上的卡和个人遗物（共鸣遗物走合购、删卡按牌组算，都不算）：点一下先挂"想买"（st.want[p] = ['cc:0', 'cr:1' …]，搭档看得见），再点才买下。
 * 两人都想买同一件时：持优先星的一方能买，买下后优先星交给对方（run.prio，与星匣同一颗星）；没有优先星的一方被拒，原因写清"等 X 买下或撤掉'想买'"。
 * 买给想要它的那个人不算撞车；离开商队 = 自己的意向作废。单人双控一个人决定两个人的购买，不挂意向（规则照样成立：没有意向就不会撞车）。 */
export const wantKey = (where, i) => where + ':' + i;
export const COUNTER = (where) => where === 'cc' || where === 'cr';
/** p 在柜台上挂了"想买"的件（['cc:0', …]）。 */
export const wantsOf = (st, p) => (st && st.want && st.want[p]) || [];
/** 谁在这件上挂了"想买"：['p1'] / ['p1', 'p2'] / []。 */
export const wantersOf = (st, where, i) => ['p1', 'p2'].filter((p) => wantsOf(st, p).includes(wantKey(where, i)));
/** 能不能挂 / 撤"想买"：'' 或原因。 */
export function wantWhy(run, st, where, i, p) {
  if (!COUNTER(where)) return '只有共享柜台的东西要先挂"想买"';
  const w = itemOf(st, where, i);
  if (!w) return '没有这件商品';
  if (w.sold) return '已售出';
  if (where === 'cr' && relicDef(w.id) && relicDef(w.id).res) return '共鸣遗物要两人合购';
  if (st.left && st.left[p]) return '你已经离开商队了';
  return '';
}
/** 挂 / 撤"想买"（切换）。返回 true = 现在挂着。 */
export function toggleWant(st, where, i, p) {
  st.want = st.want || { p1: [], p2: [] };
  const L = st.want[p] || (st.want[p] = []), k = wantKey(where, i), at = L.indexOf(k);
  if (at >= 0) { L.splice(at, 1); return false; }
  L.push(k);
  return true;
}
/** 撞车判定：payer 买柜台上这件给 to 时，搭档也挂着"想买"（而且不是买给搭档）→ 是撞车。 */
const clashOf = (st, where, i, payer, to) => COUNTER(where) && to === payer && wantsOf(st, other(payer)).includes(wantKey(where, i));
/** 撞车时没有优先星就不能买：'' 或原因。 */
export function clashWhy(run, st, where, i, payer, to, name) {
  if (!clashOf(st, where, i, payer, to)) return '';
  const o = other(payer);
  return (run.prio || 'p1') === payer ? '' : `${name(o)}也想买，优先星在${name(o)}手上：等${name(o)}买下或撤掉"想买"`;
}
/** 离开商队：自己的意向作废（局内流程 §3.1 对照表"对方的意向随离店作废"）。 */
export function dropWants(st, p) { if (st && st.want && st.want[p]) st.want[p] = []; }

/** 能不能买：where = 'shp1' | 'shp2' | 'cc' | 'cr'；payer 付钱、to 收货。返回 '' 或原因。name(pid) = 角色名。 */
export function buyWhy(run, st, where, i, payer, to, name) {
  const w = itemOf(st, where, i);
  if (!w) return '没有这件商品';
  if (w.sold) return '已售出';
  const isRelic = where === 'cr', isItem = isItemWhere(where);
  if (isRelic && relicDef(w.id) && relicDef(w.id).res) return '共鸣遗物要两人合购';
  if (isRelic && relicDef(w.id) && relicDef(w.id).char && !relicDef(w.id).res && relicDef(w.id).char !== run.P[to].ch) {
    const ch = relicDef(w.id).char;
    return `「${relicDef(w.id).name}」仅${core.CHARACTERS[ch] ? core.CHARACTERS[ch].name : ch}可用`;
  }
  if (!isRelic && !isItem) { const f = forWhy(w.id, run.P[to].ch); if (f) return f; }   // 卡的 notFor：柜台上的援护菲尔买不了（也不能买给她）
  if (payer !== to) {
    if (!giftLeft(st, payer)) return `每家店每人只能替搭档付 ${ECON.buyForPerShop} 件（${name(payer)}已经付过了）`;
    if (!isRelic && !isItem) { const t = transferWhy(w.id, 'buy'); if (t) return t; }
  }
  const pay = payPrice(run, w, payer);
  if (run.P[payer].gold < pay) return lack(run, payer, pay, name);
  return clashWhy(run, st, where, i, payer, to, name);
}
/** 买（含买给搭档）。成交返回 {ok: true, w, clash}；否则 {ok: false, why}。收货（加牌 / 遗物）由调用方用 flow.addCard / addRelic 做，便于界面出获得提示。
 *  clash = 柜台撞车（两人都挂了"想买"）：持优先星的一方买下，优先星随即交给对方（run.prioOn 起头像上常驻优先星）。 */
export function buy(run, st, where, i, payer, to, name) {
  const why = buyWhy(run, st, where, i, payer, to, name);
  if (why) return { ok: false, why };
  const w = itemOf(st, where, i);
  const paid = payPrice(run, w, payer), clash = clashOf(st, where, i, payer, to);
  run.P[payer].gold -= paid; w.sold = true; w.to = to; w.paid = paid;
  if (payer !== to) { st.gave[payer] = (st.gave[payer] || 0) + 1; run.st.buyFor[payer]++; }
  if (COUNTER(where) && st.want) { const k = wantKey(where, i); for (const p of ['p1', 'p2']) if (st.want[p]) st.want[p] = st.want[p].filter((x) => x !== k); }
  if (clash) { run.prio = other(payer); run.prioOn = true; st.clash = (st.clash || 0) + 1; }
  return { ok: true, w, isRelic: where === 'cr', isItem: isItemWhere(where), clash };
}
/** 合购共鸣遗物：两人各付一半（向上取整）；对方已离店不行。 */
export function coBuyWhy(run, st, i, name) {
  const w = st.cr[i];
  if (!w || w.sold) return '已售出';
  if (!relicDef(w.id) || !relicDef(w.id).res) return '只有共鸣遗物能合购';
  if (st.left && (st.left.p1 || st.left.p2)) return `${name(st.left.p1 ? 'p1' : 'p2')}已离开商队`;
  for (const p of ['p1', 'p2']) { const h = coHalf(run, w, p); if (run.P[p].gold < h) return lack(run, p, h, name); }
  return '';
}
/** 合购时 p 付的那一半：标价的一半向上取整 × p 自己的个人折扣。 */
export const coHalf = (run, w, p) => Math.max(1, Math.round(Math.ceil(w.price / 2) * payerMult(run, p)));
export function coBuy(run, st, i, name) {
  const why = coBuyWhy(run, st, i, name);
  if (why) return { ok: false, why };
  const w = st.cr[i], h1 = coHalf(run, w, 'p1'), h2 = coHalf(run, w, 'p2');
  run.P.p1.gold -= h1; run.P.p2.gold -= h2; w.sold = true; w.to = 'both'; run.st.coBuy++;
  return { ok: true, w, half: { p1: h1, p2: h2 } };
}
/** 这副牌组有没有一张"商店删卡"的选牌还没挑完（局域网：选牌在车道里、商店还是共享步骤，st.rm 要挑完才记）。 */
const rmPending = (run, deckOf) => [].concat(run.lanes ? (run.lanes.p1 || []).concat(run.lanes.p2 || []) : [], run.steps || [])
  .some((s) => s && s.t === 'pick' && s.mode === 'remove' && s.shopRef && s.pid === deckOf);
/** 删卡：payer 付钱，删 deckOf 那副牌组的一张；每店每副牌组 1 次；替搭档付算"买给搭档"的 1 件。 */
export function removeWhy(run, st, payer, deckOf, name) {
  if ((st.rm && st.rm[deckOf]) || rmPending(run, deckOf)) return '这家店已经为这副牌组删过了';
  if (payer !== deckOf && !giftLeft(st, payer)) return `每家店每人只能替搭档付 ${ECON.buyForPerShop} 件（${name(payer)}已经付过了）`;
  const price = removePrice(run, deckOf, payer);
  if (run.P[payer].gold < price) return lack(run, payer, price, name);
  return '';
}
/** 刷新 p 的个人货架（只换没卖出的格子，类型不变；原半价格没卖出就在新货里重新指定一张半价）。p 自己付钱，每店 1 次。 */
export function refreshWhy(run, st, p, name) {
  if (st.refreshed && st.refreshed[p]) return '这家店已经刷新过这个货架了';
  if (!st.shelf[p].some((w) => !w.sold)) return '货架已经买空了';
  const price = refreshPrice(run, p);
  if (run.P[p].gold < price) return lack(run, p, price, name);
  return '';
}
export function refresh(run, R, st, p, name) {
  const why = refreshWhy(run, st, p, name);
  if (why) return { ok: false, why };
  run.P[p].gold -= refreshPrice(run, p);
  st.refreshed = st.refreshed || { p1: false, p2: false }; st.refreshed[p] = true;
  const old = st.shelf[p], keep = old.filter((w) => w.sold).map((w) => w.id);
  const halfOpen = old.some((w) => w.half && !w.sold);
  const ids = keep.slice(), fresh = [];
  old.forEach((w) => {
    if (w.sold) return;
    const t = core.CARDS[w.id] ? core.CARDS[w.id].type : 'attack';
    const id = shelfCard(run, R, p, t, ids.concat(old.map((x) => x.id)));
    if (id) { ids.push(id); fresh.push(id); }
  });
  markSeen(run, p, fresh);
  seeCards(fresh);   // 星录
  let fi = 0;
  const halfAt = halfOpen && fresh.length ? Math.floor(R.rnd('shop') * fresh.length) : -1;
  st.shelf[p] = old.map((w) => {
    if (w.sold || fi >= fresh.length) return w;
    const id = fresh[fi], isHalf = fi === halfAt; fi++;
    return { id, price: applyStepDiscount(cardPrice(run, R, id, isHalf ? 0.5 : 1), st.discount), half: isHalf, sold: false, to: null };
  });
  return { ok: true };
}
