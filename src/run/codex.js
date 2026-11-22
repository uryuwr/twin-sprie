/* 星录（角色与卡牌图鉴）的解锁记录与查询：纯数据，不碰 DOM（界面在 src/menu/codex.js）。
 * 设计：doc/twin-spire/design/角色与图鉴_v1.md；落地说明：doc/twin-spire/dev/图鉴_落地_v1.md。
 *
 * 解锁规则（杀戮尖塔式"见过即录入"，【暂定·待制作人确认】）：
 *   - 一张卡只要在任意一局里被获得，或者在奖励 / 商店 / 事件里出现过，就永久录入；
 *   - 起始牌（core 卡表 starter: true）默认已录入；
 *   - 只记卡 id（升级版跟着本体走，"显示升级版"开关只换卡面）。
 * 打点（各一行）：flow.mkReward（卡牌奖励的全部选项，含事件的"罕见 / 稀有三选一"）、flow.addCard（任何入组：奖励、商店、事件、
 *   信物交换、诅咒）、shop.genShop / refresh（货架与柜台）。选牌器只列自己牌组里的牌，入组时已经录过，不另打点。
 * 持久化：和归途星图同一份局外存档 localStorage 'ts_run_meta_v1'，字段 codex = { v: 1, ids: [卡 id…] }。
 *   每次只在"有新卡"时读一次、写一次（一个节点最多几次，不在高频路径上，玩法系统 方法论 §2）；不缓存，
 *   所以"清空局外进度"之后立刻生效，不会把旧记录写回去。
 * 调试：网址带 ?codex=all 时全部视为已录入（不写存档）。 */
import * as core from '../core/index.js';

export const META_KEY = 'ts_run_meta_v1';
let storage = null;
/** 测试注入存储（{getItem, setItem}）；不注入时用 globalThis.localStorage（node 里没有就什么都不做）。 */
export function setCodexStorage(s) { storage = s || null; }
function store() {
  if (storage) return storage;
  try { return globalThis.localStorage || null; } catch (e) { return null; }
}
function readMeta() {
  const s = store();
  if (!s) return null;
  try { return JSON.parse(s.getItem(META_KEY) || 'null') || { pts: 0, segs: 0, runs: 0, best: 0 }; } catch (e) { return { pts: 0, segs: 0, runs: 0, best: 0 }; }
}
function idsOf(m) {
  const c = m && m.codex;
  return c && Array.isArray(c.ids) ? c.ids.filter((x) => typeof x === 'string') : [];
}

/** 调试开关 ?codex=all（只读网址，不写存档）。 */
export function codexAllFlag() {
  try { return typeof location !== 'undefined' && new URLSearchParams(location.search).get('codex') === 'all'; } catch (e) { return false; }
}

/** 录入一批卡（去重；不认识的 id、衍生伏星不记）。返回新录入的 id 数组。没有存储时返回 []。 */
export function seeCards(ids) {
  if (!ids || !ids.length) return [];
  const m = readMeta();
  if (!m) return [];
  const have = new Set(idsOf(m)), fresh = [];
  for (const id of ids) {
    const c = core.CARDS[id];
    if (!c || c.token || c.starter || have.has(id)) continue;
    have.add(id); fresh.push(id);
  }
  if (!fresh.length) return [];
  m.codex = Object.assign({}, m.codex, { v: 1, ids: [...have] });   // 保留 en（敌人记录）
  try { store().setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 存储被禁用：忽略 */ }
  return fresh;
}
/** 敌人记录（亚种分布岗 2026-11-21 起攒；星录敌人页 2026-11-21 起显示，src/menu/codex_enemy.js）：
 *  打赢一场就把场上的敌人键（含亚种、星蚀强化亚种 _ex）记进 codex.en（去重），并给每只的击败次数 codex.kc[键] +1（同场两只同种记 2）。
 *  每场胜利写一次存档（一个节点一次，不在高频路径上）。返回新记下的键。 */
export function seeEnemies(keys) {
  if (!keys || !keys.length) return [];
  const m = readMeta();
  if (!m) return [];
  const old = m.codex && Array.isArray(m.codex.en) ? m.codex.en : [];
  const kc0 = m.codex && m.codex.kc && typeof m.codex.kc === 'object' ? m.codex.kc : {};
  const have = new Set(old), fresh = [], kc = Object.assign({}, kc0);
  let any = false;
  for (const k of keys) {
    if (!core.ENEMIES[k]) continue;
    any = true;
    kc[k] = ((kc[k] | 0) || 0) + 1;
    if (!have.has(k)) { have.add(k); fresh.push(k); }
  }
  if (!any) return [];
  m.codex = Object.assign({ v: 1, ids: idsOf(m) }, m.codex, { en: [...have], kc });
  try { store().setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
  return fresh;
}
/** 记录过的敌人键（Set）。 */
export function seenEnemies() { const m = readMeta(); return new Set(m && m.codex && Array.isArray(m.codex.en) ? m.codex.en : []); }
/** 星露获得记录（v1.8；星录「星露」页 src/menu/codex_items.js）：真正放进瓶位才算获得（flow.gainItem 放进空瓶位、commands.putItem 替换一瓶），
 *  记进 codex.it（去重）与 codex.ic[id] 次数。局域网两端都执行同一条局内指令，各自写本机局外存档（和卡牌 / 敌人记录同一口径）。返回新记下的 id。 */
export function seeItems(ids) { return recordInto(ids, (id) => !!(core.ITEMS && core.ITEMS[id]), 'it', 'ic'); }
/** 记一批"获得"（星露 / 遗物共用）：去重进 codex[listKey]、次数进 codex[cntKey]；没有可记的 id 时不写存档。返回新记下的 id。 */
function recordInto(ids, ok, listKey, cntKey) {
  if (!ids || !ids.length) return [];
  const m = readMeta();
  if (!m) return [];
  const old = m.codex && Array.isArray(m.codex[listKey]) ? m.codex[listKey] : [];
  const cnt = Object.assign({}, m.codex && m.codex[cntKey] && typeof m.codex[cntKey] === 'object' ? m.codex[cntKey] : {});
  const have = new Set(old), fresh = [];
  let any = false;
  for (const id of ids) {
    if (!ok(id)) continue;
    any = true; cnt[id] = (cnt[id] | 0) + 1;
    if (!have.has(id)) { have.add(id); fresh.push(id); }
  }
  if (!any) return [];
  m.codex = Object.assign({ v: 1, ids: idsOf(m) }, m.codex, { [listKey]: [...have], [cntKey]: cnt });
  try { store().setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
  return fresh;
}
/** 遗物获得记录（星录「遗物」页 src/menu/codex_relic.js；规则同星露：只写本机局外进度，不碰 run、不耗随机数）：
 *  flow.addRelic（星匣 / 商店 / 事件 / 首领 / 开局物资 / 一次性）、flow.battleWon（本场生效的星座加护）、events.js 'temp'（临时增益）各一行打点。
 *  起始遗物默认已录入（同起始牌）。codex.rl = [id…]、codex.rc = {id: 次数}。 */
export function seeRelics(ids) { return recordInto(ids, (id) => !!core.RELICS[id], 'rl', 'rc'); }
/** 获得过的遗物（Set）：存档里的 + 全部起始遗物；?codex=all 时为全部。 */
export function seenRelics() {
  const out = new Set();
  for (const id in core.RELICS) if (codexAllFlag() || core.RELICS[id].starter) out.add(id);
  const m = readMeta();
  if (m && m.codex && Array.isArray(m.codex.rl)) for (const id of m.codex.rl) if (core.RELICS[id]) out.add(id);
  return out;
}
/** 遗物获得次数 { id: 次数 }。 */
export function relicCounts() { const m = readMeta(); const rc = m && m.codex && m.codex.rc; return rc && typeof rc === 'object' ? Object.assign({}, rc) : {}; }
/** 获得过的星露（Set；?codex=all 时为全部）。 */
export function seenItems() {
  if (codexAllFlag()) return new Set(core.ITEM_IDS || []);
  const m = readMeta(); return new Set(m && m.codex && Array.isArray(m.codex.it) ? m.codex.it : []);
}
/** 星露获得次数 { id: 次数 }。 */
export function itemCounts() { const m = readMeta(); const ic = m && m.codex && m.codex.ic; return ic && typeof ic === 'object' ? Object.assign({}, ic) : {}; }
/** 击败次数 { 敌人键: 次数 }（旧存档只有 en、没有 kc 时为空对象；界面按"见过 = 至少 1 次"兜底）。 */
export function enemyKills() { const m = readMeta(); const kc = m && m.codex && m.codex.kc; return kc && typeof kc === 'object' ? Object.assign({}, kc) : {}; }
/** 清空星录（测试 / 调试用；"清空局外进度"会连同整份 meta 一起清掉）。 */
export function resetCodex() {
  const m = readMeta();
  if (!m || !m.codex) return;
  delete m.codex;
  try { store().setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
}

/** 已录入的卡（Set）：存档里的 + 全部起始牌；?codex=all 时为全部卡。 */
export function unlockedSet() {
  const out = new Set();
  const all = codexAllFlag();
  for (const id in core.CARDS) { const c = core.CARDS[id]; if (!c.token && (all || c.starter)) out.add(id); }
  if (!all) for (const id of idsOf(readMeta())) if (core.CARDS[id]) out.add(id);
  return out;
}

/* ---------- 页签与卡表 ---------- */
/** 页签：三位角色（诺瓦锁定）+ 通用 + 双人 + 敌人。角色是否开放读 core 的 poolReady（和选角同一个判定）。 */
export function codexTabs() {
  const ch = (k) => ({ k, kind: 'char', name: core.CHARACTERS[k] ? core.CHARACTERS[k].name : k, locked: !(core.CHARACTERS[k] && core.CHARACTERS[k].poolReady) });
  return [ch('lutia'), ch('gunner'), ch('nova'), { k: 'common', kind: 'common', name: '通用', locked: false }, { k: 'duo', kind: 'duo', name: '双人', locked: false },
    { k: 'relics', kind: 'relics', name: '遗物', locked: false },   // 遗物（2026-11-22）：数据 codex_relics.js，界面 menu/codex_relic.js；不进卡牌合计
    { k: 'items', kind: 'items', name: '星露', locked: false },   // 星露（v1.8 一次性道具，2026-11-22）：界面 menu/codex_items.js；不进卡牌合计
    { k: 'enemy', kind: 'enemy', name: '敌人', locked: false },   // 敌人页（2026-11-21）：数据 codex_enemies.js，界面 menu/codex_enemy.js；不进卡牌合计
    { k: 'skins', kind: 'skins', name: '卡面收藏', locked: false }];   // 星绘卡面收藏（2026-11-22）：规则 run/skins.js，界面 menu/codex_skins.js；不进卡牌合计
}
export const tabOf = (k) => codexTabs().find((t) => t.k === k) || null;

const RORD = core.RARITY_ORDER;
const TORD = ['attack', 'skill', 'power', 'trap', 'curse'];
const costNum = (c) => (typeof c.cost === 'number' ? c.cost : 9);
/** 默认顺序：起始在前 → 品级 → 类型 → 费用 → 卡表顺序。 */
function baseOrder(a, b, idx) {
  const A = core.CARDS[a], B = core.CARDS[b];
  return (B.starter ? 1 : 0) - (A.starter ? 1 : 0) || RORD.indexOf(A.rarity) - RORD.indexOf(B.rarity)
    || TORD.indexOf(A.type) - TORD.indexOf(B.type) || costNum(A) - costNum(B) || idx.get(a) - idx.get(b);
}
const IDX = new Map(Object.keys(core.CARDS).map((id, i) => [id, i]));
/** 某页签的全部卡（默认顺序）。角色页 = 该角色的起始牌 + 卡池；通用 = 三人共有的起始牌 + 通用卡 + 诅咒；双人 = 双人卡池。不含衍生伏星。 */
export function tabCards(k) {
  const want = k === 'common' ? (c) => c.char === 'any' || c.char === 'colorless' || c.char === 'curse' : (c) => c.char === k;
  return Object.keys(core.CARDS).filter((id) => { const c = core.CARDS[id]; return !c.token && want(c); }).sort((a, b) => baseOrder(a, b, IDX));
}

/** 费用分档（筛选用）：'0' '1' '2' '3+'；诅咒等非数字费用归 '—'。 */
export function costBand(c) {
  if (typeof c.cost !== 'number') return '—';
  return c.cost >= 3 ? '3+' : String(c.cost);
}
/**
 * 筛选 + 排序。st = { ft: 类型键 | 'all', fr: 品级键 | 'all', fc: '0'|'1'|'2'|'3+' | 'all', sort: 'rarity'|'type'|'cost' }。
 * 未录入的卡只露出类型（卡窗形状）和品级（卡框），所以类型 / 品级筛选照常作用；费用对它们是未知的：
 * 费用筛选打开时未录入的卡不出现，按费用排序时排在最后（不泄露费用）。
 */
export function filterSort(ids, st, unlocked) {
  st = st || {};
  const ok = ids.filter((id) => {
    const c = core.CARDS[id], on = unlocked.has(id);
    if (st.ft && st.ft !== 'all' && c.type !== st.ft) return false;
    if (st.fr && st.fr !== 'all' && c.rarity !== st.fr) return false;
    if (st.fc && st.fc !== 'all' && (!on || costBand(c) !== st.fc)) return false;
    return true;
  });
  const pos = new Map(ids.map((id, i) => [id, i]));
  if (st.sort === 'type') ok.sort((a, b) => TORD.indexOf(core.CARDS[a].type) - TORD.indexOf(core.CARDS[b].type) || pos.get(a) - pos.get(b));
  else if (st.sort === 'cost') ok.sort((a, b) => (unlocked.has(a) ? 0 : 1) - (unlocked.has(b) ? 0 : 1) || (unlocked.has(a) ? costNum(core.CARDS[a]) - costNum(core.CARDS[b]) : 0) || pos.get(a) - pos.get(b));
  return ok;
}

/** 进度：{ got, total, by: { common: {got, total}, uncommon: …, rare: … } }（起始牌算普通，品级只有一套）。 */
export function progressOf(ids, unlocked) {
  const by = {};
  for (const r of RORD) by[r] = { got: 0, total: 0 };
  let got = 0;
  for (const id of ids) {
    const c = core.CARDS[id], b = by[c.rarity] || (by[c.rarity] = { got: 0, total: 0 });
    b.total++;
    if (unlocked.has(id)) { b.got++; got++; }
  }
  return { got, total: ids.length, by };
}
/** 全部开放页签的合计（主页菜单副标题用）：锁定角色的卡不计。 */
export function codexSummary(unlocked) {
  const u = unlocked || unlockedSet();
  let got = 0, total = 0;
  for (const t of codexTabs()) { if (t.locked || t.kind === 'enemy' || t.kind === 'skins' || t.kind === 'items' || t.kind === 'relics') continue; const p = progressOf(tabCards(t.k), u); got += p.got; total += p.total; }   // 卡牌合计（敌人另算：codex_enemies.enemyProgress）
  return { got, total };
}

/** 卡牌最早从哪里出现（详情页"来源"一行）：分层 → 一句话。 */
export const POOL_TEXT = Object.freeze({ T0: '第 1 场起', T1a: '第 4 场起', T1b: '打过第一个精英后', T2: '打过第一个精英后' });
export function sourceText(id) {
  const c = core.CARDS[id];
  if (!c) return '';
  if (c.starter) return c.char === 'any' ? '三人共有的起始牌' : '起始牌组';
  if (c.char === 'curse') return '事件（诅咒）：可以在商店删掉';
  const who = c.char === 'colorless' ? '通用卡' : c.char === 'duo' ? '双人卡' : `${core.CHARACTERS[c.char] ? core.CHARACTERS[c.char].name : ''}的卡池`;
  const share = c.char === 'colorless' ? core.REWARD.sources.colorless : c.char === 'duo' ? core.REWARD.sources.duo : core.REWARD.sources.char;
  return `${who} · ${POOL_TEXT[c.pool] || ''} · 奖励里约 ${share}%`;
}
