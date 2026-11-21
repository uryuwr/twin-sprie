/* 星录（角色与卡牌图鉴）的纯 Node 单测：node tools/run/test_codex.mjs（约 1 秒，不开浏览器、不占槽位）。
 * 覆盖：解锁记录（见过即录入、起始牌默认、去重、只在有新卡时写、和局外存档共存、清空）、页签卡表、筛选 / 排序 / 进度（未录入不泄露费用）、
 *   打点（奖励 / 入组 / 商店货架与柜台 / 刷新 / 事件三选一）、界面渲染（五个页签 × 筛选组合：无 undefined / NaN、每个 data-act 有处理、
 *   未录入的卡不出现卡名、一页 ≤ 14 张、翻页夹住）、覆盖层（局内入口、卡牌详情、Esc 回到图鉴）、主页菜单第 5 项与头像小卡按钮。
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
check('五个页签：露缇亚 / 菲儿 / 诺瓦 / 通用 / 双人', tabs.map((t) => t.name).join('/') === '露缇亚/菲儿/诺瓦/通用/双人', tabs.map((t) => t.name));
check('诺瓦锁定（core poolReady = false），其余开放', tabs.find((t) => t.k === 'nova').locked && tabs.filter((t) => t.locked).length === 1);
const cnt = (k) => CX.tabCards(k).length;
const expect = (k, f) => Object.keys(core.CARDS).filter((id) => !core.CARDS[id].token && f(core.CARDS[id])).length;
check('露缇亚页 = 起始牌 + 卡池', cnt('lutia') === expect('lutia', (c) => c.char === 'lutia') && cnt('lutia') > 20, cnt('lutia'));
check('菲儿页 = 起始牌 + 卡池', cnt('gunner') === expect('gunner', (c) => c.char === 'gunner') && cnt('gunner') > 20, cnt('gunner'));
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
const openTotal = tabs.filter((t) => !t.locked).reduce((s, t) => s + cnt(t.k), 0);
check('合计只算开放页签（诺瓦不计）', sum.total === openTotal, sum);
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
  check('菲儿页：起始遗物名', html.includes(core.selectors.relicView(cfg.relics[0]).name));
  check('菲儿页：流派 G1–G3', html.includes('G1') && html.includes('G2') && html.includes('G3'));
  check('菲儿页：起始牌组张数', html.includes(`起始牌组 ${cfg.deck.length} 张`));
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
  check('星座筛选：菲儿页是 G1–G3', /data-arg="fs:G1"/.test(html) && /data-arg="fs:G3"/.test(html) && !/data-arg="fs:L1"/.test(html));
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

console.log(`${fails ? 'FAIL' : 'PASS'} test_codex：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
