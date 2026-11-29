/* 星录（角色与卡牌图鉴）的纯 Node 单测：node tools/run/test_codex.mjs（约 1 秒，不开浏览器、不占槽位）。
 * 覆盖：解锁记录（见过即录入、起始牌默认、去重、只在有新卡时写、和局外存档共存、清空）、页签卡表、筛选 / 排序 / 进度（未录入不泄露费用）、
 *   打点（奖励 / 入组 / 商店货架与柜台 / 刷新 / 事件三选一）、界面渲染（五个页签 × 筛选组合：无 undefined / NaN、每个 data-act 有处理、
 *   未录入的卡不出现卡名、一页 ≤ 14 张、翻页夹住）、覆盖层（局内入口、卡牌详情、Esc 回到图鉴）、主页菜单第 5 项与头像小卡按钮；
 *   敌人页（§5：击败记录与次数、条目覆盖、亚种 / 星蚀 / 首领阶段、立像覆盖、未录入不露名字与机制、翻页 / 换幕、局内覆盖层、无 rAF / 计时器）。
 * 输出逐条 FAIL，最后一行 PASS|FAIL；有失败退出码 1。SELFCHECK=1 故意造一条失败（坑 #51）。 */
const mem = { _m: {}, n: 0, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this.n++; this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
globalThis.localStorage = mem;
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
class E {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.kids = []; this._html = null; this._text = null; this.style = {}; this.className = ''; this.title = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(c) { this.kids.push(c); return c; }
  set innerHTML(v) { this._html = String(v); this.kids = []; }
  get innerHTML() { return this._html || ''; }
  set textContent(v) { this._text = String(v); this.kids = []; }
  get outerHTML() {
    const a = Object.assign({}, this.attrs);
    if (this.className) a.class = this.className;
    const st = Object.entries(this.style).map(([k, v]) => k + ':' + v).join(';');
    if (st) a.style = st;
    const at = Object.entries(a).map(([k, v]) => ` ${k}="${escA(v)}"`).join('');
    const inner = this._html != null ? this._html : this._text != null ? this._text : this.kids.map((k) => k.outerHTML).join('');
    return `<${this.tag}${at}>${inner}</${this.tag}>`;
  }
}
globalThis.document = { createElement: (t) => new E(t), getElementById: () => null };

const core = await import('../../src/core/index.js');
const CX = await import('../../src/run/codex.js');
const flow = await import('../../src/run/flow.js');
const SH = await import('../../src/run/shop.js');
const { rngOf } = await import('../../src/run/rng.js');
const UI = await import('../../src/menu/codex.js');
const { SCREENS } = await import('../../src/run/ui/screens/index.js');
const { teamBadges } = await import('../../src/run/ui/widgets.js');
const { renderOverlay, overlayAct } = await import('../../src/run/ui/overlays.js');

let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : String(typeof info === 'object' ? JSON.stringify(info) : info).slice(0, 300)); } return !!ok; };
if (process.env.SELFCHECK) check('自检：故意失败', false);
const reset = () => { mem._m = {}; mem.n = 0; };
const metaOf = () => JSON.parse(mem.getItem(CX.META_KEY) || 'null');

/* ---------- 1. 解锁记录 ---------- */
reset();
let U = CX.unlockedSet();
const starters = Object.keys(core.CARDS).filter((id) => core.CARDS[id].starter);
check('起始牌默认已录入', starters.length > 0 && starters.every((id) => U.has(id)), starters.length);
check('非起始牌默认未录入', !U.has('meteorSlash') && !U.has('concert'));
check('衍生伏星不进星录', !U.has('starCharm') && !CX.tabCards('common').includes('starCharm') && !CX.tabCards('lutia').includes('starCharm'));
check('没存过时不写存档', mem.n === 0, mem.n);
let fresh = CX.seeCards(['meteorSlash', 'meteorSlash', 'strike', 'starCharm', 'nope', 'concert']);
check('录入：去重、跳过起始 / 衍生 / 未知 id', JSON.stringify(fresh) === JSON.stringify(['meteorSlash', 'concert']), fresh);
check('录入后写了一次存档', mem.n === 1, mem.n);
U = CX.unlockedSet();
check('录入后可查到', U.has('meteorSlash') && U.has('concert'));
CX.seeCards(['meteorSlash']);
check('没有新卡时不写存档', mem.n === 1, mem.n);
check('存档字段 codex = {v:1, ids}', metaOf() && metaOf().codex && metaOf().codex.v === 1 && metaOf().codex.ids.length === 2, metaOf());
// 和归途星图同一份局外存档：结算写 meta 不丢星录；星录写入不丢星图点
flow.saveMeta(Object.assign(flow.loadMeta(), { pts: 37 }));
CX.seeCards(['starRing']);
check('星录写入保留星图点', flow.loadMeta().pts === 37 && CX.unlockedSet().has('starRing'), flow.loadMeta());
const m2 = flow.loadMeta(); m2.runs = 5; flow.saveMeta(m2);
check('局外存档写回保留星录', CX.unlockedSet().has('starRing') && CX.unlockedSet().has('concert'));
CX.resetCodex();
check('清空星录', !CX.unlockedSet().has('starRing') && flow.loadMeta().pts === 37);
flow.saveMeta({ pts: 0, segs: 0, runs: 0, best: 0 });
check('"清空局外进度"连同星录一起清掉（不缓存，立即生效）', !CX.unlockedSet().has('concert'));
// 没有存储（node 里没有 localStorage 的模块用法）：不抛错、返回空
CX.setCodexStorage({ getItem() { throw new Error('禁用'); }, setItem() { throw new Error('禁用'); } });
let threw = false; try { CX.seeCards(['concert']); CX.unlockedSet(); } catch (e) { threw = true; }
check('存储被禁用时不抛错', !threw);
CX.setCodexStorage(null);
check('调试开关 ?codex=all 在 node 里为假', CX.codexAllFlag() === false);

/* ---------- 2. 页签卡表 / 筛选 / 进度 ---------- */
const tabs = CX.codexTabs();
check('十个页签：露缇亚 / 菲尔 / 凛 / 诺瓦 / 通用 / 双人 / 遗物 / 星露 / 敌人 / 卡面收藏', tabs.map((t) => t.name).join('/') === '露缇亚/菲尔/凛/诺瓦/通用/双人/遗物/星露/敌人/卡面收藏', tabs.map((t) => t.name));
check('诺瓦锁定（core poolReady = false），其余开放', tabs.find((t) => t.k === 'nova').locked && tabs.filter((t) => t.locked).length === 1);
const cnt = (k) => CX.tabCards(k).length;
const expect = (k, f) => Object.keys(core.CARDS).filter((id) => !core.CARDS[id].token && f(core.CARDS[id])).length;
check('露缇亚页 = 起始牌 + 卡池', cnt('lutia') === expect('lutia', (c) => c.char === 'lutia') && cnt('lutia') > 20, cnt('lutia'));
check('凛页收录全部角色牌', cnt('rin') === expect('rin', (c) => c.char === 'rin') && cnt('rin') > 20);
check('菲尔页 = 起始牌 + 卡池', cnt('gunner') === expect('gunner', (c) => c.char === 'gunner') && cnt('gunner') > 20, cnt('gunner'));
check('通用页 = 三人共有起始 + 通用 + 诅咒', cnt('common') === expect('common', (c) => ['any', 'colorless', 'curse'].includes(c.char)), cnt('common'));
check('双人页 = 双人卡池', cnt('duo') === expect('duo', (c) => c.char === 'duo') && cnt('duo') > 0, cnt('duo'));
const L = CX.tabCards('lutia');
check('默认顺序：起始在前', core.CARDS[L[0]].starter && !L.slice(0, 3).some((id) => !core.CARDS[id].starter), L.slice(0, 4));
reset();
CX.seeCards(['starDance']);
U = CX.unlockedSet();
const byType = CX.filterSort(L, { ft: 'attack' }, U);
check('类型筛选对未录入的卡也生效（窗形本来就露出类型）', byType.length && byType.every((id) => core.CARDS[id].type === 'attack') && byType.some((id) => !U.has(id)));
const byRar = CX.filterSort(L, { fr: 'rare' }, U);
check('品级筛选', byRar.length === L.filter((id) => core.CARDS[id].rarity === 'rare').length && byRar.every((id) => core.CARDS[id].rarity === 'rare'));
const byCost = CX.filterSort(L, { fc: '2' }, U);
check('费用筛选只列已录入的卡（不泄露费用）', byCost.length >= 1 && byCost.every((id) => U.has(id) && core.CARDS[id].cost === 2), byCost);
const sCost = CX.filterSort(L, { sort: 'cost' }, U);
const firstLock = sCost.findIndex((id) => !U.has(id));
check('按费用排序：已录入的按费用升序，未录入的排最后', firstLock > 0 && sCost.slice(firstLock).every((id) => !U.has(id))
  && sCost.slice(0, firstLock).every((id, i, a) => i === 0 || core.CARDS[a[i - 1]].cost <= core.CARDS[id].cost), sCost.slice(0, firstLock + 1));
const sType = CX.filterSort(L, { sort: 'type' }, U);
const TORD = ['attack', 'skill', 'power', 'trap', 'curse'];
check('按类型排序', sType.every((id, i, a) => i === 0 || TORD.indexOf(core.CARDS[a[i - 1]].type) <= TORD.indexOf(core.CARDS[id].type)));
const pr = CX.progressOf(L, U);
check('进度：总数 = 页签张数、已录 = 起始 + 1', pr.total === L.length && pr.got === L.filter((id) => core.CARDS[id].starter).length + 1, pr);
check('进度按品级拆分，合计一致', Object.values(pr.by).reduce((s, b) => s + b.total, 0) === pr.total && Object.values(pr.by).reduce((s, b) => s + b.got, 0) === pr.got);
const sum = CX.codexSummary(U);
const openTotal = tabs.filter((t) => !t.locked && t.kind !== 'enemy' && t.kind !== 'skins' && t.kind !== 'items' && t.kind !== 'relics').reduce((s, t) => s + cnt(t.k), 0);
check('合计只算开放的卡牌页签（诺瓦、敌人不计）', sum.total === openTotal, sum);
check('来源一行：每张卡都有，奖励比例从 core 现算', L.every((id) => CX.sourceText(id).length > 3) && CX.sourceText('concert').includes(String(core.REWARD.sources.duo)));

/* ---------- 3. 打点：奖励 / 入组 / 商店 / 事件 ---------- */
reset();
const run = flow.newRun(4242, { p1: 'lutia', p2: 'gunner' }, 'single');
const R = rngOf(run);
// 战斗胜利 → 卡牌奖励（mkReward）
run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '', bonus: 0 };
flow.battleWon(run, { won: true, hp: { p1: 70, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, null);
const rw = run.step && run.step.t === 'reward' ? run.step : null;
check('战斗后到奖励步骤', !!rw, run.step && run.step.t);
check('战斗胜利 → 星录记下场上的敌人与击败次数（E1 = 浮游水母 ×2）', CX.seenEnemies().has('jelly') && CX.enemyKills().jelly === 2, CX.enemyKills());
const offered = rw ? ['p1', 'p2'].flatMap((p) => rw.cols[p].opts.map((x) => x.id)) : [];
U = CX.unlockedSet();
check('奖励里出现过的卡全部录入（没选也算）', offered.length >= 3 && offered.every((id) => U.has(id)), offered);
// 入组
const before = CX.unlockedSet().has('curse1');
flow.addCard(run, 'p1', 'curse1');
check('入组即录入（诅咒）', !before && CX.unlockedSet().has('curse1'));
// 商店：货架 + 柜台
const shop = flow.mkShop(run, R);
const shown = ['p1', 'p2'].flatMap((p) => shop.shelf[p].map((w) => w.id)).concat(shop.cc.map((w) => w.id));
U = CX.unlockedSet();
check('商店货架与柜台出现过即录入', shown.length >= 8 && shown.every((id) => U.has(id)), shown.length);
run.P.p1.gold = 999;
const r1 = SH.refresh(run, R, shop, 'p1', (q) => q);
const shown2 = shop.shelf.p1.map((w) => w.id);
check('刷新货架后的新货也录入', r1.ok && shown2.every((id) => CX.unlockedSet().has(id)), r1);
// 事件"稀有卡三选一"（resolveEvent → mkReward）
const EV = await import('../../src/run/events.js');
const evRare = EV.EVENTS ? EV.EVENTS.find((e) => JSON.stringify(e).includes('"cardPick"')) : null;
if (evRare) {
  const o = evRare.opts.find((x) => JSON.stringify(x.fx || []).includes('cardPick'));
  let out = null;
  try { out = EV.resolveEvent(run, R, evRare, evRare.st === 'secret' || evRare.st === 'each' ? { p1: o.k, p2: o.k } : { k: o.k, who: o.who ? 'p1' : undefined }, null); } catch (e) { out = { err: e.message }; }
  const rs = out && out.after ? out.after.filter((s) => s.t === 'reward' && s.kind === 'card') : [];
  const ids = rs.flatMap((s) => ['p1', 'p2'].flatMap((p) => s.cols[p].opts.map((x) => x.id)));
  check('事件的卡牌三选一也录入', ids.length > 0 && ids.every((id) => CX.unlockedSet().has(id)), out && out.err ? out.err : ids);
} else check('找到带卡牌三选一的事件', false, Object.keys(EV));

/* ---------- 4. 界面渲染 ---------- */
reset();
CX.seeCards(['meteorSlash', 'starDance', 'fullMoon', 'twinBurst', 'concert', 'starWall']);
U = CX.unlockedSet();
function mkApp() {
  const A = {
    run: null, menu: { screen: 'codex' }, ov: null, toasts: [], renders: 0, ovRenders: 0,
    render() { A.renders++; }, renderOv() { A.ovRenders++; }, toast(m) { A.toasts.push(m); }, gain() {},
    go(screen, extra) { A.run = null; A.menu = Object.assign({ screen }, extra || {}); A.ov = null; },
    screenName() { if (A.run) return A.run.step ? A.run.step.t : 'map'; return A.menu.screen || 'title'; },
  };
  return A;
}
const S = SCREENS.codex;
check('界面注册表有 codex', !!S && typeof S.render === 'function');
const ACT_OK = (S2, act) => (S2.act && S2.act[act]) || act === 'ovClose' || act === 'go';
function audit(name, html, S2, { lockedIds = [], unlockedIds = [] } = {}) {
  check(`HTML 无 undefined/NaN（${name}）`, !/undefined|NaN|\[object Object\]/.test(html.replace(/data-[a-z-]+="[^"]*"/g, '')), (html.match(/.{60}(undefined|NaN|\[object Object\]).{40}/) || [])[0]);
  const re = /<[^>]*?data-act="([^"]+)"[^>]*>/g; let m; const acts = new Set();
  while ((m = re.exec(html))) acts.add(m[1]);
  for (const a of acts) check(`data-act 有处理（${name}.${a}）`, !!ACT_OK(S2, a));
  check(`可见文字无 3 个以上连续拉丁字母（${name}）`, !/[A-Za-z]{3,}/.test(html.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ')), (html.replace(/<[^>]*>/g, ' ').match(/.{20}[A-Za-z]{3,}.{20}/) || [])[0]);
  for (const id of lockedIds) {
    const cell = (html.match(new RegExp(`<div class="cx-cell is-lock" data-ts="codexCard" data-id="${id}"[\\s\\S]*?<i class="cx-q"`)) || [])[0] || '';
    check(`未录入的卡不出现卡名（${name}:${id}）`, cell && !cell.includes(core.CARDS[id].name), cell.slice(0, 200));
  }
  for (const id of unlockedIds) check(`已录入的卡显示卡名（${name}:${id}）`, html.includes(core.CARDS[id].name));
}
for (const t of tabs) {
  if (t.kind === 'enemy' || t.kind === 'skins' || t.kind === 'items' || t.kind === 'relics') continue;   // 敌人页单独测（§5）、卡面收藏单独测（§6）、星露页单独测（§7）
  const A = mkApp(); A.menu.cx = UI.cxState(t.k);
  const html = S.render(A);
  const ids = CX.tabCards(t.k), cells = (html.match(/data-ts="codexCard"/g) || []).length;
  if (t.locked) { check(`锁定页签没有卡格、显示稍后开放（${t.k}）`, cells === 0 && html.includes('稍后开放') && html.includes('data-ts="codexLocked"')); audit(t.k, html, S); continue; }
  check(`一页 ≤ 14 张（${t.k}）`, cells === Math.min(14, ids.length), cells);
  const shownIds = [...html.matchAll(/data-ts="codexCard" data-id="([^"]+)"/g)].map((x) => x[1]);
  audit(t.k, html, S, { lockedIds: shownIds.filter((id) => !U.has(id)).slice(0, 3), unlockedIds: shownIds.filter((id) => U.has(id) && !core.CARDS[id].starter).slice(0, 3) });
  const p = CX.progressOf(ids, U);
  check(`进度数字（${t.k}）`, html.includes(`data-got="${p.got}" data-total="${p.total}"`), p);
  check(`左栏信息面板（${t.k}）`, html.includes('data-ts="codexInfo"'));
}
// 角色页的内容：起始遗物、起始牌组、流派、背景
{
  const A = mkApp(); A.menu.cx = UI.cxState('gunner');
  const html = S.render(A);
  const cfg = core.starterConfig('gunner');
  check('菲尔页：起始遗物名', html.includes(core.selectors.relicView(cfg.relics[0]).name));
  check('菲尔页：流派 G1–G3', html.includes('G1') && html.includes('G2') && html.includes('G3'));
  check('菲尔页：起始牌组张数', html.includes(`起始牌组 ${cfg.deck.length} 张`));
}
// 操作：页签、筛选、升级版、翻页
{
  const A = mkApp(); A.menu.cx = UI.cxState('lutia');
  S.render(A);
  S.act.cxSet(A, 'ft:attack');
  check('筛选：类型 = 攻击', A.menu.cx.ft === 'attack' && A.menu.cx.page === 0 && A.renders === 1);
  let html = S.render(A);
  const ids = [...html.matchAll(/data-ts="codexCard" data-id="([^"]+)"/g)].map((x) => x[1]);
  check('筛选后只剩攻击牌', ids.length && ids.every((id) => core.CARDS[id].type === 'attack'));
  S.act.cxSet(A, 'ft:all'); S.act.cxPage(A, 1); html = S.render(A);
  check('翻到第 2 页', A.menu.cx.page === 1 && html.includes('data-page="1"'));
  S.act.cxPage(A, 9); html = S.render(A);
  const pages = Math.ceil(CX.tabCards('lutia').length / 14);
  check('翻页越界时夹住', A.menu.cx.page === pages - 1, A.menu.cx.page);
  S.act.cxPage(A, -99); S.render(A);
  check('翻页下界夹住', A.menu.cx.page === 0);
  S.act.cxUp(A); html = S.render(A);
  check('显示升级版：已录入的卡换升级卡面（名字带 +）', A.menu.cx.up && html.includes(core.CARDS.meteorSlash.name + '+'));
  check('显示升级版不影响未录入的卡', !html.includes(core.CARDS.auroraPierce.name));
  S.act.cxTab(A, 'duo');
  check('切页签：页码与筛选复位', A.menu.cx.tab === 'duo' && A.menu.cx.page === 0 && A.menu.cx.ft === 'all');
  S.act.cxTab(A, 'nope');
  check('不存在的页签不切', A.menu.cx.tab === 'duo');
  // 卡牌详情
  S.act.cxCard(A, 'auroraPierce');
  check('点未录入的卡：只贴提示，不开详情', !A.ov && A.toasts.length === 1);
  S.act.cxCard(A, 'meteorSlash');
  check('点已录入的卡：开详情覆盖层', A.ov && A.ov.t === 'cxCard' && A.ov.id === 'meteorSlash' && A.ov.back === null);
  const dh = renderOverlay(A);
  audit('detail', dh, { act: {} });
  check('详情：升级前 / 后两张卡 + 关键词 + 来源', (dh.match(/data-ts="cardView"/g) || []).length === 2 && dh.includes('关键词') && dh.includes('来源') && dh.includes(core.CARDS.meteorSlash.name + '+'));
  check('详情的大卡不挂悬停浮签', !/data-tipc=/.test(dh));
  overlayAct(A, 'ovClose');
  check('关闭详情回到图鉴页', A.ov === null);
}
// 星座筛选（流派星座 v1，2026-11-21）：左栏流派 = 筛选按钮；只列已录入的卡；同值再点取消；切页签复位；页数与网格一致
{
  const CST = await import('../../src/ui/constellations.js');
  const A = mkApp(); A.menu.cx = UI.cxState('lutia');
  let html = S.render(A);
  check('星座筛选：左栏三个流派按钮（L1–L3）', (html.match(/data-ts="codexFlow"/g) || []).length === 3 && /data-act="cxSet" data-arg="fs:L1"/.test(html));
  check('星座筛选：默认全部', A.menu.cx.fs === 'all');
  S.act.cxSet(A, 'fs:L1'); html = S.render(A);
  const ids = [...html.matchAll(/data-ts="codexCard" data-id="([^"]+)"/g)].map((x) => x[1]);
  const want = CX.tabCards('lutia').filter((id) => U.has(id) && CST.cardCst(id).some((c) => c.code === 'L1'));
  check('星座筛选：只剩 L1 的已录入卡', A.menu.cx.fs === 'L1' && A.menu.cx.page === 0 && ids.length === want.length && ids.every((id) => want.includes(id)), { ids, want });
  check('星座筛选：未录入的 L1 卡不列出（不泄露流派）', !ids.includes('galaxyArray') && !U.has('galaxyArray'));
  check('星座筛选：按钮亮起', /class="cx-flow cst-f is-on"[^>]*data-arg="fs:L1"/.test(html));
  check('星座筛选：cxList 与网格同一口径', UI.cxList(CX.tabOf('lutia'), A.menu.cx, U).length === want.length);
  S.act.cxSet(A, 'fs:L1');
  check('星座筛选：同值再点 = 取消', A.menu.cx.fs === 'all');
  S.act.cxSet(A, 'fs:L2'); S.act.cxPage(A, 5); html = S.render(A);
  check('星座筛选：页数按筛选后的张数夹住', A.menu.cx.page === 0 && html.includes('data-pages="1"'), A.menu.cx.page);
  S.act.cxTab(A, 'gunner');
  check('星座筛选：切页签复位', A.menu.cx.fs === 'all');
  html = S.render(A);
  check('星座筛选：菲尔页是 G1–G3', /data-arg="fs:G1"/.test(html) && /data-arg="fs:G3"/.test(html) && !/data-arg="fs:L1"/.test(html));
  const gs = mkApp(); gs.menu.cx = UI.cxState('common'); const gh = S.render(gs);
  check('星座筛选：通用页没有星座按钮', !/data-ts="codexFlow"/.test(gh));
}
// 局内入口：头像小卡"星录" → 覆盖层，停在那名角色的页签
{
  const A = mkApp(); A.menu = { screen: null }; A.run = run; run.step = null;
  const tb = teamBadges(run);
  check('头像小卡有"星录"按钮（两人各一）', (tb.match(/data-act="codex"/g) || []).length === 2 && tb.includes('data-arg="p2"'));
  check('overlayAct 认 codex', overlayAct(A, 'codex', 'p2') === true && A.ov && A.ov.t === 'codex' && A.ov.tab === 'gunner', A.ov);
  const oh = renderOverlay(A);
  audit('overlay', oh, { act: { cxTab: 1, cxSet: 1, cxUp: 1, cxPage: 1, cxCard: 1 } });
  check('覆盖层用同一套页面、带关闭', oh.includes('data-ts="codex"') && oh.includes('data-mode="ov"') && oh.includes('data-act="ovClose"'));
  overlayAct(A, 'cxTab', 'lutia');
  check('覆盖层里切页签（overlayAct 分发）', A.ov.tab === 'lutia' && A.ovRenders >= 2);
  overlayAct(A, 'cxCard', 'starDance');
  check('覆盖层里点卡 → 详情，back = 图鉴', A.ov.t === 'cxCard' && A.ov.back && A.ov.back.t === 'codex');
  overlayAct(A, 'ovClose');
  check('Esc / 关闭只关详情，回到图鉴（状态保留）', A.ov && A.ov.t === 'codex' && A.ov.tab === 'lutia');
  check('其它覆盖层操作照常（ovClose 关图鉴）', overlayAct(A, 'ovClose') === true && A.ov === null);
}
// 主页菜单：第 5 项"星录"
{
  const A = mkApp(); A.menu = { screen: 'title' };
  const th = SCREENS.title.render(A);
  const items = th.match(/data-ts="runMenu"/g) || [];
  check('主页菜单 5 项，含星录', items.length === 5 && /data-k="codex"[^>]*data-act="go" data-arg="codex"/.test(th));
  check('星录副标题带已录入数', /已录入 \d+ \/ \d+/.test(th));
}

/* ---------- 5. 敌人页（星录敌人页 2026-11-21）---------- */
{
  const CE = await import('../../src/run/codex_enemies.js');
  const CEU = await import('../../src/menu/codex_enemy.js');
  const { ENEMY_ART } = await import('../../src/run/data/codex_enemy_art.js');
  const fs = await import('node:fs');
  const ROOT = new URL('../../', import.meta.url);
  // 5.1 记录：去重 + 击败次数（同场两只记 2）；只认 core 里有的键；和卡牌记录 / 星图点共存
  reset();
  flow.saveMeta(Object.assign(flow.loadMeta(), { pts: 11 }));
  CX.seeCards(['concert']);
  let fr = CX.seeEnemies(['jelly', 'jelly', 'stalker_night_ex', 'nope']);
  check('敌人记录：返回新键（去重、跳过未知）', JSON.stringify(fr) === JSON.stringify(['jelly', 'stalker_night_ex']), fr);
  check('敌人记录：击败次数按只数累计', CX.enemyKills().jelly === 2 && CX.enemyKills().stalker_night_ex === 1 && !('nope' in CX.enemyKills()), CX.enemyKills());
  fr = CX.seeEnemies(['jelly']);
  check('敌人记录：再打一场同种 → 次数 +1、不算新键', fr.length === 0 && CX.enemyKills().jelly === 3, CX.enemyKills());
  check('敌人记录：卡牌记录与星图点不丢', CX.unlockedSet().has('concert') && flow.loadMeta().pts === 11);
  const wBefore = mem.n; CX.seeEnemies(['nope']); CX.seeEnemies([]);
  check('敌人记录：没有可记的键时不写存档', mem.n === wBefore, mem.n - wBefore);
  // 旧存档只有 en（亚种分布岗攒的），没有 kc：见过的按 1 次兜底
  mem.setItem(CX.META_KEY, JSON.stringify({ pts: 0, segs: 0, runs: 0, best: 0, codex: { v: 1, ids: [], en: ['spore'] } }));
  check('旧存档（只有 en）：见过 = 至少 1 次', CE.killsOf('spore', CX.enemyKills(), CX.seenEnemies()) === 1 && CE.killsOf('jelly', CX.enemyKills(), CX.seenEnemies()) === 0);

  // 5.2 条目覆盖：每个出现在遭遇里的敌人（不含部件、亚种、调试木桩）都在某一条里；首领按遭遇；亚种 / 星蚀强化挂在本种下
  const B = CE.enemyBook();
  const inEnc = new Set();
  for (const id in core.ENCOUNTERS) {
    const E = core.ENCOUNTERS[id];
    if (E.pool && String(E.pool).startsWith('anomaly')) continue;
    for (const [k] of E.list.concat(E.phase2List || [])) if (!core.ENEMIES[k].part) inEnc.add(k);
  }
  const covered = new Set(B.entries.flatMap((e) => e.keys.concat(e.phases ? e.phases.flatMap((p) => p.keys) : [])));
  const miss = [...inEnc].filter((k) => !covered.has(k));
  check('敌人页覆盖遭遇里的全部敌人（含首领阶段二）', miss.length === 0, miss);
  check('部件 / 调试木桩不单列', !B.entries.some((e) => e.keys.some((k) => core.ENEMIES[k].part) || e.keys.includes('dummy')));
  const subKeys = B.entries.flatMap((e) => e.subs.map((s) => s.key));
  const subsIn = core.SUBSPECIES.filter((s) => core.ENEMIES[s.key]);
  check('全部亚种都挂在本种下面', subsIn.every((s) => subKeys.includes(s.key) && B.byId[s.base] && B.byId[s.base].subs.some((x) => x.key === s.key)), subsIn.length);
  const exKeys = Object.keys(core.ENEMIES).filter((k) => core.ENEMIES[k].strong);
  check('全部星蚀强化亚种都挂在对应亚种上', exKeys.length > 0 && exKeys.every((k) => B.entries.some((e) => e.subs.some((s) => s.strong && s.strong.key === k))), exKeys.length);
  check('亚种写了外观差异和机制', B.entries.every((e) => e.subs.every((s) => s.looks.length > 6 && s.mech.length > 6)));
  check('档位和敌人定义一致（精英 / 首领 / 普通）', B.entries.every((e) => (e.tier === 'boss') === !!core.ENEMIES[e.keys[0]].boss && (e.tier === 'elite') === !!core.ENEMIES[e.keys[0]].elite));
  for (const a of CE.CX_ACTS) {
    const g = B.byAct[a];
    const want = (t) => [...inEnc].filter((k) => !core.ENEMIES[k].boss && (t === 'elite') === !!core.ENEMIES[k].elite && B.byId[k] && B.byId[k].act === a).length;
    const wantBoss = Object.values(core.ENCOUNTERS).filter((E) => E.tier === 'boss' && (E.act || 1) === a).length;
    check(`第 ${a} 幕：首领条数 = 首领遭遇数（${wantBoss}）`, g.boss.length === wantBoss && wantBoss > 0, { b: g.boss.length });
    check(`第 ${a} 幕：普通 / 精英条数与遭遇表一致`, g.normal.length === want('normal') && g.elite.length === want('elite'), { n: g.normal.length, e: g.elite.length });
  }
  const bosses = B.entries.filter((e) => e.tier === 'boss');
  check('首领都有两个以上阶段，每段都有招式（经纬三段）', bosses.every((e) => e.phases.length >= 2 && e.phases.every((p) => p.moves.length > 0)) && B.byId['boss:B4'].phases.length === 3, bosses.filter((e) => e.phases.length < 2).map((e) => e.id));
  check('意图摘要：每条都有招式、数字来自招式表', B.entries.every((e) => e.moves.length > 0) && B.byId.jelly.moves.join('|') === '放电 10|电涌 5 全体|漂浮 格挡 6' && B.byId.stalker.moves.includes('撕裂 4×2'), B.byId.jelly.moves);
  check('被动说明来自关键词表', B.byId.stalker.passives[0].name === core.KEYWORDS.pairLock.name);
  check('亚种进遭遇的说明从编排表现算', CE.subNote(1).includes(String(core.SUB_PLAN[1].from)) && CE.subNote(2).includes(String(Math.round(core.SUB_RULES[2].p * 100))));
  check('星蚀说明的生命倍率从 core.STRONG 现算', CE.strongNote().includes(String(Math.round((core.STRONG.hp - 1) * 100))));

  // 5.3 立像：每个条目 / 亚种 / 星蚀 / 首领阶段都有烘焙好的静帧（阶段二不换造型的退回阶段一）
  const artKeys = [...new Set(B.entries.flatMap((e) => CE.slotsOf(e).concat(e.phases ? e.phases.flatMap((p) => p.arts.concat(p.keys)) : [])))];
  const noArt = artKeys.filter((k) => !ENEMY_ART[k] && !(k.endsWith('_p2') && ENEMY_ART[k.slice(0, -3)]));
  check(`立像尺寸表覆盖全部 ${artKeys.length} 个键（缺的跑 W=1600 H=900 node tools/run.mjs codex_bake）`, noArt.length === 0, noArt);
  const noFile = Object.keys(ENEMY_ART).filter((k) => !fs.existsSync(new URL(`assets/codex/enemies/${k}.webp`, ROOT)));
  check('立像文件都在 assets/codex/enemies/', noFile.length === 0, noFile);
  check('立像尺寸合理（最长边 ≤ 360、脚底位置 0..1、像素比 r > 0）', Object.values(ENEMY_ART).every((a) => a.w > 8 && a.h > 8 && Math.max(a.w, a.h) <= 360 && a.fx >= 0 && a.fx <= 1 && a.r > 0.2 && a.r <= 3.2), Object.entries(ENEMY_ART).filter(([, a]) => !(a.r > 0.2 && a.r <= 3.2)).map(([k]) => k).slice(0, 5));

  // 5.4 界面：未录入不露名字 / 机制，已录入露名字 / 击败次数；亚种外观 + 机制；星蚀单独标；首领阶段；精英同场
  reset();
  const A = mkApp(); A.menu.cx = UI.cxState('enemy');
  let html = S.render(A);
  audit('enemy-空', html, S);
  const a1 = CE.actEntries(1);
  check('敌人页：没打过任何敌人 → 全部剪影、写"在旅途中击败后"', html.includes(CEU.EN_LOCK) && !html.includes('浮游水母') && !html.includes('放电 10') && (html.match(/data-ts="codexEnemy"/g) || []).length === a1.length && !/data-ts="codexEnemy"[^>]*data-on="1"/.test(html));
  check('敌人页：右上合计换成敌人进度', /data-kind="enemy" data-got="0" data-total="\d+"/.test(html) && html.includes('敌人已录入'));
  check('敌人页：未录入只提示在哪类战斗里遇到、不画击败次数', html.includes('在第一幕的普通战里遇到') && !html.includes('data-ts="codexKills"'));
  CX.seeEnemies(['jelly', 'jelly', 'jelly_deep', 'stalker', 'stalker_night_ex', 'sentinel', 'ise']);
  html = S.render(A);
  audit('enemy-第一幕', html, S);
  check('敌人页：已录入的本种露名字、招式、击败次数', html.includes('浮游水母') && html.includes('放电 10') && /data-ts="codexKills" data-n="2"/.test(html));
  check('敌人页：录入的亚种写外观差异和机制', html.includes(core.SUB_BY_KEY.jelly_deep.looks) && html.includes(core.SUB_BY_KEY.jelly_deep.mech));
  check('敌人页：没录入的亚种不露名字和机制', !html.includes(core.SUB_BY_KEY.jelly_spark.name) && !html.includes(core.SUB_BY_KEY.jelly_spark.mech) && /data-ts="codexSub" data-key="jelly_spark" data-on="0"/.test(html));
  check('敌人页：星蚀强化亚种单独一行（未录入 = 星蚀·？？？）', /data-ts="codexStrong" data-key="jelly_deep_ex" data-on="0"/.test(html) && html.includes('星蚀·？？？'));
  check('敌人页：目录条列出本幕全部条目（普通 → 精英 → 首领）', [...html.matchAll(/data-ts="codexEnemy" data-id="([^"]+)"/g)].map((m) => m[1]).join(',') === a1.map((e) => e.id).join(','));
  check('敌人页：没打过的条目不露名字（title 也是？？？）', !html.includes('浮岩巨兽') && !html.includes('天穹圣兽'));
  S.act.cxESel(A, 'stalker'); html = S.render(A);
  check('敌人页：点目录 → 换条目；本种见过、亚种只见过星蚀版', /data-ts="codexEnemyInfo" data-id="stalker" data-on="1"/.test(html) && /data-ts="codexStrong" data-key="stalker_night_ex" data-on="1"/.test(html) && html.includes(core.ENEMIES.stalker_night_ex.name) && /data-ts="codexSub" data-key="stalker_night" data-on="0"/.test(html));
  S.act.cxESel(A, 'sentinel'); html = S.render(A);
  audit('enemy-精英', html, S);
  check('敌人页：精英 → 出没的遭遇卡（同场小立像）', html.includes('data-ts="codexEnc"') && html.includes('失控哨兵+维护机'));
  S.act.cxESel(A, 'boss:B1'); html = S.render(A);
  audit('enemy-首领', html, S);
  check('敌人页：首领 → 阶段一 / 阶段二卡 + 星位盘一句', (html.match(/data-ts="codexPhase"/g) || []).length === 2 && html.includes('双月盘') && html.includes('阶段二'));
  // 翻页：本幕上一种 / 下一种，夹住；换幕停在第一种
  const iB1 = a1.findIndex((e) => e.id === 'boss:B1');
  S.act.cxPage(A, 1); S.render(A);
  check('敌人页：→ 下一种', A.menu.cx.es === a1[iB1 + 1].id, A.menu.cx.es);
  for (let i = 0; i < a1.length + 2; i++) S.act.cxPage(A, 1);
  html = S.render(A);
  check('敌人页：翻到本幕最后一种夹住', A.menu.cx.es === a1[a1.length - 1].id && html.includes(`data-page="${a1.length - 1}" data-pages="${a1.length}"`), A.menu.cx.es);
  S.act.cxEAct(A, 3); html = S.render(A);
  audit('enemy-第三幕', html, S);
  check('敌人页：换到第三幕 → 停在第一种', A.menu.cx.ea === 3 && A.menu.cx.es === CE.actEntries(3)[0].id && /data-ea="3"/.test(html));
  S.act.cxTab(A, 'lutia'); S.act.cxTab(A, 'enemy');
  check('敌人页：切走再回来，幕和条目还在', A.menu.cx.ea === 3 && A.menu.cx.es === CE.actEntries(3)[0].id);
  // 全部录入（等同 ?codex=all 的显示）：每一幕每一种都渲染一遍，无 undefined / NaN、名字和亚种机制都在
  CX.seeEnemies(artKeys.filter((k) => core.ENEMIES[k]));
  let bad = 0;
  for (const a of CE.CX_ACTS) for (const e of CE.actEntries(a)) {
    A.menu.cx.ea = a; A.menu.cx.es = e.id;
    const h = S.render(A);
    if (/undefined|NaN|\[object Object\]/.test(h.replace(/data-[a-z-]+="[^"]*"/g, '')) || !h.includes(e.name) || e.subs.some((s) => !h.includes(s.mech))) bad++;
  }
  check('全部录入：三幕每一种都正常渲染（名字 / 亚种机制都在）', bad === 0, bad);
  check('卡牌合计不受敌人页影响', CX.codexSummary(CX.unlockedSet()).total === openTotal);
  // 局内覆盖层：切到敌人页签
  const O = mkApp(); O.menu = { screen: null }; O.run = run; run.step = null;
  overlayAct(O, 'codex', 'p1'); overlayAct(O, 'cxTab', 'enemy');
  const oh = renderOverlay(O);
  check('局内覆盖层：敌人页签', O.ov.tab === 'enemy' && oh.includes('data-ts="codexEnemyIdx"') && oh.includes('data-mode="ov"'));
  overlayAct(O, 'cxESel', 'crystal');
  check('局内覆盖层：目录点选（overlayAct 分发）', O.ov.es === 'crystal');
  // 性能静态检查：敌人页只贴静帧——不起 rAF / 计时器、不加载演员；CSS 无常驻动画
  const src = fs.readFileSync(new URL('src/menu/codex_enemy.js', ROOT), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('敌人页无 rAF / 计时器 / 演员加载', !/requestAnimationFrame|setInterval|setTimeout|loadActor|getActorRenderer/.test(src));
  const css = fs.readFileSync(new URL('src/run/ui/codex.css', ROOT), 'utf8');
  const ecss = css.slice(css.indexOf('—— 敌人页'));
  check('敌人页样式：没有 infinite / animation、过渡只动 transform', ecss.length > 100 && !/infinite|animation\s*:/.test(ecss) && [...ecss.matchAll(/transition\s*:\s*([^;]+);/g)].every((m) => /^transform\b/.test(m[1].trim())), ecss.length);
}

/* ---------- 6. 卡面收藏（星绘卡面，2026-11-22） ---------- */
{
  const SK = await import('../../src/run/skins.js');
  SK.setSkinCollect(true);   // 收藏开关当前关着（生图卡面默认显示）；这里测的是收藏系统本身，打开再测
  const SA = await import('../../src/battle/cards/art/skins.js');
  const flowM = await import('../../src/run/flow.js');
  const saveSk = (sk) => { const m = flowM.loadMeta(); m.skins = SK.migrateSkins(sk); flowM.saveMeta(m); };
  check('页签：卡面收藏在最后、不进卡牌合计', tabs.length === CX.codexTabs().length && CX.codexTabs().slice(-1)[0].k === 'skins');
  saveSk({});
  let A = mkApp(); A.menu.cx = UI.cxState('skins');
  let html = S.render(A);
  audit('skins-空', html, S);
  const SK_TOTAL = SA.SKIN_IDS.length;
  const SK_PAGES = Math.ceil(SK_TOTAL / 14);
  check(`卡面收藏：空收藏 0 / ${SK_TOTAL}、全部剪影、一页 14 张`, html.includes(`data-ts="skinProgress" data-got="0" data-total="${SK_TOTAL}"`) && (html.match(/data-ts="skinCell"/g) || []).length === 14 && !html.includes('data-own="1"'), (html.match(/data-ts="skinCell"/g) || []).length);
  check('卡面收藏：右上合计换成收藏进度', new RegExp(`data-ts="codexSum" data-got="0" data-total="${SK_TOTAL}"`).test(html));
  check('卡面收藏：说明里的概率从规则现算', html.includes(Math.round(SK.SKIN_RULES.chance.boss * 100) + '%') && html.includes(String(SK.SKIN_RULES.pity)));
  check('卡面收藏：未获得的强制按星绘卡面画（剪影类）', html.includes('sk-cardc is-sil'));
  // 拥有两张：排在最前、显示"使用中"，点一下切成程序卡面
  saveSk({ own: ['fullMoon', 'heartBlast'] });
  A = mkApp(); A.menu.cx = UI.cxState('skins'); html = S.render(A);
  audit('skins-两张', html, S);
  const first2 = [...html.matchAll(/data-ts="skinCell" data-id="([^"]+)" data-own="(\d)"/g)].slice(0, 2).map((m) => m[1] + ':' + m[2]);
  check('卡面收藏：已获得的排最前', first2.every((x) => x.endsWith(':1')), first2);
  check('卡面收藏：拥有 + 一键默认 → 使用中', html.includes('data-id="fullMoon" data-own="1" data-on="1"'));
  S.act.cxSkin(A, 'fullMoon');
  check('切换：写局外进度、偏好同步到卡面', flowM.loadMeta().skins.use.fullMoon === false && !SA.skinOn('fullMoon') && SA.skinOn('heartBlast') && A.renders > 0);
  S.act.cxSkin(A, 'starMark');
  check('切换：没获得的只提示、不写', A.toasts.length === 1 && flowM.loadMeta().skins.use.starMark === undefined);
  S.act.cxSkinAuto(A);
  check('一键默认关：全部回程序卡面', flowM.loadMeta().skins.auto === false && !SA.skinOn('heartBlast'));
  S.act.cxSkinAuto(A);
  check('一键默认开：全部换上（清掉逐张选择）', flowM.loadMeta().skins.auto === true && SA.skinOn('fullMoon') && SA.skinOn('heartBlast'));
  // 筛选与翻页
  S.act.cxSkSet(A, 'so:own'); html = S.render(A);
  check('筛选"已获得"：只剩 2 张', (html.match(/data-ts="skinCell"/g) || []).length === 2);
  S.act.cxSkSet(A, 'so:all'); S.act.cxSkSet(A, 'sk:gunner'); html = S.render(A);
  check('筛选角色：只有菲尔的卡面', [...html.matchAll(/data-ts="skinCell" data-id="([^"]+)"/g)].every((m) => core.CARDS[m[1]].char === 'gunner'));
  S.act.cxSkSet(A, 'sk:all'); S.act.cxPage(A, 99); html = S.render(A);
  check(`翻页夹住：${SK_TOTAL} 张 → ${SK_PAGES} 页`, html.includes(`data-pages="${SK_PAGES}"`) && A.menu.cx.page === SK_PAGES - 1, A.menu.cx.page);
  // 卡牌详情：已拥有的有开关
  const O2 = mkApp(); O2.ov = { t: 'cxCard', id: 'heartBlast' };
  const det = renderOverlay ? renderOverlay(O2) : '';
  check('卡牌详情：已拥有星绘卡面 → 有"星绘 / 程序"开关', typeof det === 'string' && det.includes('data-act="skinUse"'), String(det).slice(0, 120));
  overlayAct(O2, 'skinUse', 'heartBlast');
  check('卡牌详情开关：切成程序卡面', flowM.loadMeta().skins.use.heartBlast === false);
  saveSk({});
}

/* ---------- 7. 星露页（v1.8 一次性道具，2026-11-22）---------- */
{
  const CI = await import('../../src/menu/codex_items.js');
  const fs = await import('node:fs');
  const ROOT = new URL('../../', import.meta.url);
  // 7.1 记录：只在真正放进瓶位时记（flow.gainItem 空位、commands.putItem 替换）；去重 + 次数；不碰 run、不耗随机数
  reset();
  CX.seeCards(['concert']);
  let fr = CX.seeItems(['lightDew', 'lightDew', 'nope']);
  check('星露记录：去重、跳过未知、次数按瓶累计', JSON.stringify(fr) === JSON.stringify(['lightDew']) && CX.itemCounts().lightDew === 2 && CX.seenItems().has('lightDew'), CX.itemCounts());
  check('星露记录：卡牌记录不丢', CX.unlockedSet().has('concert'));
  const w0 = mem.n; CX.seeItems(['nope']); CX.seeItems([]);
  check('星露记录：没有可记的 id 时不写存档', mem.n === w0);
  reset();
  const run2 = flow.newRun(99, { p1: 'lutia', p2: 'gunner' }, 'single');
  const snap = JSON.stringify(run2);   // 局内随机流在 run.rs 里，整份比对就覆盖了"不耗随机数"
  flow.gainItem(run2, 'p1', 'stoneDew', null);
  check('gainItem 放进空瓶位 → 录入', CX.seenItems().has('stoneDew') && CX.itemCounts().stoneDew === 1);
  const runAfter = JSON.parse(JSON.stringify(run2)); runAfter.P.p1.items = JSON.parse(snap).P.p1.items;
  check('录入不改局内状态（除了瓶位本身）、不耗随机数', JSON.stringify(runAfter) === snap);
  flow.gainItem(run2, 'p1', 'swiftDew', null); flow.gainItem(run2, 'p1', 'blazeDew', null);
  check('瓶位满了进待处理 → 先不录入', !CX.seenItems().has('blazeDew') && (run2.P.p1.itemOffer || []).includes('blazeDew'));
  const CMD = await import('../../src/run/commands.js');
  const fxStub = { toast() {}, gain() {}, render() {} };
  let took = null; try { took = CMD.applyRunCmd(run2, { t: 'itemTake', pid: 'p1', id: 'blazeDew', replace: 0 }, fxStub, {}); } catch (e) { took = { err: e.message }; }
  check('替换一瓶（itemTake）→ 录入', CX.seenItems().has('blazeDew'), took);

  // 7.2 界面：一页 11 种（不翻页）；未获得只露品级 + 剪影；获得的写效果与投给搭档 +50% 的数值
  reset();
  const A = mkApp(); A.menu.cx = UI.cxState('items');
  let html = S.render(A);
  audit('items-空', html, S);
  check('星露页：11 种一页、全部未获得', (html.match(/data-ts="codexItem"/g) || []).length === core.ITEM_IDS.length && !/data-ts="codexItem"[^>]*data-on="1"/.test(html) && !/data-ts="codexPager"/.test(html));
  check('星露页：未获得不露名字和效果', core.ITEM_IDS.every((id) => !html.includes(core.ITEMS[id].name)) && html.includes(CI.IT_LOCK));
  check('星露页：右上合计换成星露进度', new RegExp(`data-kind="items" data-got="0" data-total="${core.ITEM_IDS.length}"`).test(html));
  check('星露页：说明条的数字从 core 现算', html.includes(`每人 ${core.ITEM_SLOTS} 个瓶位`) && html.includes(`×${core.ITEM_ALLY_MUL}`) && html.includes(`${Math.round(core.ITEM_DROP.base * 100)}%`) && html.includes(`${core.ITEM_DROP.price.rare} 金币`));
  CX.seeItems(['lightDew', 'markDew', 'lightDew']);
  html = S.render(A);
  audit('items-两种', html, S);
  const lv = core.selectors.itemView('lightDew');
  check('星露页：获得的写名字、效果全文、投给搭档 +50% 的数值、获得次数', html.includes(lv.name) && html.includes(lv.text) && html.includes('投给搭档 +50%') && html.includes(lv.allyText.replace(/^投给搭档：/, '')) && /data-ts="codexItemN" data-n="2"/.test(html));
  check('星露页：打敌人的星露不写投给搭档', (html.match(/cx-ially/g) || []).length === 1);
  check('星露页：图标用局内星露图标（瓶身）', (html.match(/si-bottle/g) || []).length >= core.ITEM_IDS.length);
  CX.seeItems(core.ITEM_IDS.slice());
  html = S.render(A);
  audit('items-全部', html, S);
  check('星露页：全部获得 → 11 种都露效果', core.ITEM_IDS.every((id) => html.includes(core.selectors.itemView(id).text)));
  check('星露页：顺序按品级（普通 → 罕见 → 稀有）', (() => { const ids = [...html.matchAll(/data-ts="codexItem" data-id="([^"]+)"/g)].map((m) => m[1]), r = ids.map((id) => core.RARITY_ORDER.indexOf(core.ITEMS[id].rarity)); return r.every((x, i) => i === 0 || r[i - 1] <= x); })());
  S.act.cxPage(A, 1); S.render(A);
  check('星露页：翻页操作无副作用', A.menu.cx.tab === 'items');
  check('卡牌合计不含星露', CX.codexSummary(CX.unlockedSet()).total === openTotal);
  const src = fs.readFileSync(new URL('src/menu/codex_items.js', ROOT), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('星露页无 rAF / 计时器', !/requestAnimationFrame|setInterval|setTimeout/.test(src));
}

/* ---------- 8. 遗物页（2026-11-22）---------- */
{
  const CR = await import('../../src/run/codex_relics.js');
  const UR = await import('../../src/menu/codex_relic.js');
  const fs = await import('node:fs');
  const ROOT = new URL('../../', import.meta.url);
  // 8.1 分组：每件遗物正好一组，六组覆盖全部（名单从 core 现读）
  const all = Object.keys(core.RELICS);
  const inGroups = CR.RELIC_GROUPS.flatMap((g) => CR.groupRelics(g.k));
  check('遗物分组：六组覆盖全部遗物、不重复', inGroups.length === all.length && new Set(inGroups).size === all.length, { all: all.length, got: inGroups.length });
  check('遗物分组：星座加护 = source cst、临时增益 = source temp、首领 = source boss、一次性 = 带 once', all.every((id) => { const r = core.RELICS[id], g = CR.groupOfRelic(id); return (g === 'cst') === (r.source === 'cst') && (g === 'temp') === (r.source === 'temp') && (g === 'boss') === (r.source === 'boss') && (g !== 'once' || !!r.once); }));
  check('遗物分组：流派 = 归属某位角色（不含星座加护）', CR.groupRelics('flow').every((id) => !!core.RELICS[id].char) && CR.groupRelics('flow').some((id) => core.RELICS[id].starter));
  check('来源：每件都有一句、按 fromAct 写第几幕起', all.every((id) => CR.relicSource(id).length > 3) && all.filter((id) => core.RELICS[id].fromAct > 1 && ['pool', 'shop', 'boss'].includes(core.RELICS[id].source)).every((id) => CR.relicSource(id).includes(`第 ${core.RELICS[id].fromAct} 幕起`)));
  const units = (s) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 1 : 0.45), 0);   // 汉字 1、半角 / 空格约 0.45（15px 字一行 26 个汉字宽）
  check('来源：一行放得下（≤ 25 个汉字宽，卡格预算）', all.every((id) => units(CR.relicSource(id)) <= 25), all.filter((id) => units(CR.relicSource(id)) > 25).map((id) => CR.relicSource(id)));
  check('效果全文 ≤ 4 行（26 字一行，卡格预算）', all.every((id) => ((core.selectors.relicView(id) || {}).text || '').length <= 104), all.map((id) => [id, (core.selectors.relicView(id) || {}).text.length]).filter((x) => x[1] > 104));

  // 8.2 记录：起始遗物默认已录入；addRelic / 星座加护（battleWon）/ 临时增益（事件）打点；去重 + 次数；不改 run、不耗随机数
  reset();
  let S0 = CX.seenRelics();
  check('起始遗物默认已录入，其余未录入', all.filter((id) => core.RELICS[id].starter).every((id) => S0.has(id)) && S0.size === all.filter((id) => core.RELICS[id].starter).length);
  const fr = CX.seeRelics(['floatAmulet', 'floatAmulet', 'nope']);
  check('遗物记录：去重、跳过未知、次数累计', JSON.stringify(fr) === JSON.stringify(['floatAmulet']) && CX.relicCounts().floatAmulet === 2, CX.relicCounts());
  reset();
  const run3 = flow.newRun(321, { p1: 'lutia', p2: 'gunner' }, 'single');
  const pid = all.find((id) => core.RELICS[id].source === 'pool' && !core.RELICS[id].once && !core.RELICS[id].char);
  const { relicItem } = flow;
  const before = JSON.stringify(run3.rs);
  flow.addRelic(run3, 'p1', relicItem(pid), null);
  check(`addRelic → 录入（${pid}）`, CX.seenRelics().has(pid) && CX.relicCounts()[pid] === 1);
  check('录入不耗随机数', JSON.stringify(run3.rs) === before);
  // 星座加护：牌组按 CORE_PIECES 凑成型 → 打赢一场即录入加护 a
  reset();
  const code = 'L1', pieces = core.CORE_PIECES.lutia[code], keys = core.KEYSTONES[code];
  run3.P.p1.deck = pieces.slice(0, core.REWARD.formedAt).concat(keys.filter((k) => !pieces.slice(0, core.REWARD.formedAt).includes(k)).slice(0, 1)).map((id, i) => ({ u: 900 + i, id, up: false }));
  const want = core.cstBonusOf(run3.P.p1.deck, run3.P.p1.ch);
  run3.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '', bonus: 0 };
  flow.battleWon(run3, { won: true, hp: { p1: 70, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, null);
  check('打赢一场 → 本场生效的星座加护录入', want.length > 0 && want.every((id) => CX.seenRelics().has(id)), want);
  // 临时增益：事件结果 'temp' 那一支打点（事件流程太长，这里核对源码里打点存在、且只认 source 'temp' 的遗物）
  const evSrc = fs.readFileSync(new URL('src/run/events.js', ROOT), 'utf8');
  const tl = evSrc.split(/\r?\n/).find((l) => l.includes("case 'temp':")) || '';
  check('事件 temp 分支有遗物打点（只认 source temp）', tl.includes('seeRelics([o.id])') && tl.includes("source === 'temp'"), tl.slice(0, 80));

  // 8.3 界面：分组条、9 件一页、未获得只露品级和来源、获得的写名字 / 效果 / 次数；翻页夹住；换组复位
  reset();
  const A = mkApp(); A.menu.cx = UI.cxState('relics');
  let html = S.render(A);
  audit('relics-流派', html, S);
  check('遗物页：六个分组按钮', (html.match(/data-ts="codexRelicGroup"/g) || []).length === CR.RELIC_GROUPS.length);
  check('遗物页：一页 ≤ 9 件', (html.match(/data-ts="codexRelic"/g) || []).length === Math.min(9, CR.groupRelics('flow').length));
  check('遗物页：起始遗物显示名字与效果', all.filter((id) => core.RELICS[id].starter).every((id) => html.includes(core.RELICS[id].name) && html.includes(core.selectors.relicView(id).text)));
  const lockedFlow = CR.groupRelics('flow').filter((id) => !core.RELICS[id].starter);
  check('遗物页：未获得的不露名字和效果、照样写来源', lockedFlow.every((id) => !html.includes(core.selectors.relicView(id).text)) && lockedFlow.slice(0, 2).every((id) => html.includes(CR.relicSource(id))) && html.includes(UR.RL_LOCK));
  check('遗物页：右上合计换成遗物进度', new RegExp(`data-kind="relics" data-got="\\d+" data-total="${all.length}"`).test(html));
  check('遗物页：用三档遗物章和外框', /class="rf ts-r-/.test(html) && /class="si-medal/.test(html));
  S.act.cxRGroup(A, 'common'); html = S.render(A);
  audit('relics-通用', html, S);
  const pages = Math.ceil(CR.groupRelics('common').length / 9);
  check('遗物页：换组 → 页码复位、页数按组算', A.menu.cx.rg === 'common' && A.menu.cx.page === 0 && html.includes(`data-pages="${pages}"`));
  S.act.cxPage(A, 99); html = S.render(A);
  check('遗物页：翻页越界夹住', A.menu.cx.page === pages - 1);
  CX.seeRelics(all.slice());
  let bad = 0;
  for (const g of CR.RELIC_GROUPS) {
    A.menu.cx.rg = g.k;
    const n = Math.ceil(CR.groupRelics(g.k).length / 9);
    for (let i = 0; i < n; i++) {
      A.menu.cx.page = i; const h = S.render(A);
      audit(`relics-${g.k}-${i}`, h, S);
      const eh = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      if (CR.groupRelics(g.k).slice(i * 9, i * 9 + 9).some((id) => !h.includes(eh(core.RELICS[id].name)) || !(h.includes(core.selectors.relicView(id).text) || h.includes(eh(core.selectors.relicView(id).text))))) bad++;
    }
  }
  check('全部获得：每组每页都写名字和效果全文', bad === 0, bad);
  check('卡牌合计不含遗物', CX.codexSummary(CX.unlockedSet()).total === openTotal);
  const src = fs.readFileSync(new URL('src/menu/codex_relic.js', ROOT), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('遗物页无 rAF / 计时器', !/requestAnimationFrame|setInterval|setTimeout/.test(src));
}

console.log(`${fails ? 'FAIL' : 'PASS'} test_codex：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
