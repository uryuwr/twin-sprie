/* 主流程界面的纯 Node 空跑（不开浏览器，几秒）：node tools/run/test_screens.mjs [局数=12]
 * 用一个极小的 DOM 桩（只够 buildCard 拼卡面 outerHTML），从主菜单开始，按界面 HTML 里的 data-act / data-arg 随机"点"按钮，
 * 一直走到结算（战斗由假桥直接给结果），检查：
 *   - 每个界面 render 不抛错、HTML 里没有 undefined / NaN / [object Object]；
 *   - HTML 里每个 data-act 都有处理函数（界面自己的 act、全局 act 或覆盖层）；
 *   - 带 data-off 的按钮不被当成可点（它们只弹原因）；
 *   - 每局能走到结算；所有界面类型都被走到。
 * 浏览器里的排版、点击命中、缩放由测试岗的场景检查（见知识库 玩法系统/工具.md「主流程」）。 */
import * as flow from '../../src/run/flow.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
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

const { SCREENS } = await import('../../src/run/ui/screens/index.js');
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 40) console.log('FAIL ' + name, info === undefined ? '' : String(info).slice(0, 300)); } return !!ok; };
const seen = {};
const OVERLAY_ACTS = new Set(['ovClose', 'ovTab', 'ovPage', 'ovSort', 'setTab', 'setVal', 'saveQuit', 'abandon', 'abandonYes', 'codex', 'itemUseOut', 'itemDrop', 'itemDropYes', 'itemTakeAt', 'itemTakeNo']);   // item*：星露（v1.8）的局内浮层   // codex = 头像小卡的"星录"（overlays.js → menu/codex.js）
const GLOBAL_ACTS = new Set(['deck', 'settings', 'toTitle', 'team', 'cst', 'itemSlot']);   // itemSlot：星露瓶位（v1.8）   // cst = 流派星座徽章钉住星座盘（app.js GLOBAL_ACT，2026-11-21）

function mkApp(seed) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const A = {
    run: null, menu: { screen: 'title' }, ov: null, gen: 0, fit: { k: 1 }, rand,
    R: () => {
      // 与 app.js 相同：rngOf(run)
      return A._rng(A.run);
    },
    render() {}, renderOv() {}, toast() {}, gain() {},
    cmd(c) { return A._apply(A.run, c, A); },   // 界面 act 发的局内指令（src/run/commands.js；与 app.js 的 A.cmd 单人分支一致）
    go(screen, extra) { A.run = null; A.menu = Object.assign({ screen }, extra || {}); A.ov = null; },
    startRun(run) { A.run = run; A.ov = null; A.menu = { screen: null }; },
    next() { flow.nextStep(A.run); },
    screenName() { if (A.run) return A.run.step ? A.run.step.t : 'map'; return A.menu.screen || 'title'; },
  };
  return A;
}

const { rngOf } = await import('../../src/run/rng.js');
const { applyRunCmd } = await import('../../src/run/commands.js');
const N = Number(process.argv[2] || 12);
for (let g = 0; g < N; g++) {
  const A = mkApp(100 + g);
  A._rng = rngOf;
  A._apply = applyRunCmd;
  let steps = 0, done = false;
  const order = g % 2 ? ['gunner', 'lutia'] : ['lutia', 'gunner'];
  while (steps++ < 3000) {
    const name = A.screenName();
    seen[name] = (seen[name] || 0) + 1;
    if (name === 'result') { done = true; break; }
    if (name === 'battle') {   // 假战斗：两人各掉一点血，偶尔有人倒下
      const st = A.run.step, hp = {}, down = {};
      for (const p of flow.PIDS) { const P = A.run.P[p]; const h = Math.min(P.hp, 75); hp[p] = Math.max(0, h - Math.floor(A.rand() * 20)); down[p] = hp[p] <= 0; }
      flow.battleWon(A.run, { won: true, hp, down, passed: { p1: Math.min(A.run.P.p1.hp, 75), p2: Math.min(A.run.P.p2.hp, 75) } }, A);
      continue;
    }
    const S = SCREENS[name];
    if (!check('有界面模块 ' + name, !!S)) break;
    let html = '';
    try { html = S.render(A); } catch (e) { check('render 不抛错 ' + name, false, e.stack); break; }
    check(`HTML 无 undefined/NaN（${name}）`, !/undefined|NaN|\[object Object\]/.test(html.replace(/data-[a-z-]+="[^"]*"/g, '')), (html.match(/.{60}(undefined|NaN|\[object Object\]).{40}/) || [])[0]);
    // 可点的 data-act（不带 data-off）
    const acts = [];
    const re = /<[^>]*?data-act="([^"]+)"[^>]*>/g;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[0];
      const act = m[1], arg = (/data-arg="([^"]*)"/.exec(tag) || [])[1];
      const has = (S.act && S.act[act]) || GLOBAL_ACTS.has(act) || OVERLAY_ACTS.has(act);
      check(`data-act 有处理函数（${name}.${act}）`, !!has);
      if (/data-off="/.test(tag)) continue;
      if (GLOBAL_ACTS.has(act) || OVERLAY_ACTS.has(act)) continue;
      acts.push([act, arg == null ? undefined : arg.replace(/&quot;/g, '"').replace(/&amp;/g, '&')]);
    }
    // 菜单：按固定路径走；其余随机点，偏向"往前走"的按钮
    let pick = null;
    if (name === 'title') pick = ['go', 'mode'];
    else if (name === 'mode') pick = ['mode', 'single'];
    else if (name === 'select') {
      const M = A.menu;
      if (!M.chars.p1) pick = ['pickChar', order[0]]; else if (!M.chars.p2) pick = ['pickChar', order[1]]; else pick = ['startRun'];
    } else if (name === 'map') {
      const kids = A.run.map.kids[A.run.pos];
      const k = kids[Math.floor(A.rand() * kids.length)];
      flow.enterNode(A.run, k, A);
      continue;
    } else {
      const fwd = ['boxTake', 'rnext', 'leaveShop', 'campGo', 'pkGo', 'pkSkip', 'evNext', 'evEachGo', 'chestGo', 'fragGo', 'wormGo', 'splitJoin'];
      const forward = acts.filter(([a]) => fwd.includes(a));
      const other = acts.filter(([a]) => !fwd.includes(a) && a !== 'toMeta' && a !== 'again');
      pick = forward.length && (A.rand() < 0.35 || !other.length) ? forward[Math.floor(A.rand() * forward.length)] : other.length ? other[Math.floor(A.rand() * other.length)] : null;
      if (!pick) { check(`界面 ${name} 有可点的按钮`, false, html.slice(0, 200)); break; }
    }
    const f = (S.act && S.act[pick[0]]);
    if (!f) { check('处理函数 ' + name + '.' + pick[0], false); break; }
    try { f(A, pick[1], null, null); } catch (e) { check(`act 不抛错 ${name}.${pick[0]}(${pick[1]})`, false, e.stack); break; }
  }
  check(`第 ${g} 局走到结算`, done, A.screenName());
}
for (const s of ['title', 'mode', 'select', 'box', 'map', 'reward', 'shop', 'camp', 'chest', 'pick', 'frag', 'worm', 'result']) check('走到过界面 ' + s, !!seen[s]);

/* 局域网：每人自己的当前步骤（零碎交互岗 2026-11-21）。本机 = 2P，界面读 A.step()（= commands.viewOf），不直接读 run.step。 */
{
  const { viewOf } = await import('../../src/run/commands.js');
  const A = mkApp(7);
  A._rng = rngOf; A._apply = applyRunCmd;
  A.net = { active: () => true, pid: 'p2' };
  A.step = () => viewOf(A.run, 'p2');
  A.screenName = () => { const st = A.step(); return st ? st.t : 'map'; };
  const run = flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'net');
  A.startRun(run);
  run.step = flow.mkCamp(false); run.steps = [];
  for (const p of ['p1', 'p2']) applyRunCmd(run, { t: 'camp', pid: p, who: p, k: 'smith' }, A, { by: p });
  applyRunCmd(run, { t: 'campGo', pid: 'p1' }, A, { by: 'p1' }); applyRunCmd(run, { t: 'campGo', pid: 'p2' }, A, { by: 'p2' });
  check('局域网：营地两人都锻星 → 本机看到自己车道里的选牌', A.screenName() === 'pick' && A.step().by === 'p2', A.screenName());
  const html = SCREENS.pick.render(A);
  check('局域网：选牌页渲染本机车道的那一步（2P 的牌组）', html.includes(run.P.p2.deck.length + ' 张') && !/undefined|NaN/.test(html.replace(/data-[a-z-]+="[^"]*"/g, '')));
  const u = run.P.p2.deck.find((x) => flow.upgradable(run, x)).u;
  SCREENS.pick.act.pkSel(A, String(u));
  {
    // 锻星对照（CORE_REV 25 审核 1123）：升级比较除了两张卡面，还要有 upgradeDiff 的质变标签 / 数值变化
    const hs = SCREENS.pick.render(A), id = run.P.p2.deck.find((x) => x.u === u).id;
    const { upgradeDiff } = await import('../../src/run/core_adapter.js');
    const d = upgradeDiff(id), m = hs.match(/data-ts="upDiff"[^>]*>(.*?)<\/div>/);
    check('锻星对照：选中后显示质变标签与数值变化（upgradeDiff.tags / nums）', !!m && d.tags.every((t) => m[1].includes(t.label)) && d.nums.every((n) => m[1].includes(`${n.from}→${n.to}`)), { id, d, m: m && m[1] });
  }
  SCREENS.pick.act.pkGo(A);
  check('局域网：本机挑完 → 回到地图（1P 还在挑）', A.screenName() === 'map' && viewOf(run, 'p1').t === 'pick' && run.P.p2.deck.find((x) => x.u === u).up);
  check('局域网：地图界面在 1P 还在挑时照常渲染', !/undefined|NaN/.test(SCREENS.map.render(A).replace(/data-[a-z-]+="[^"]*"/g, '')));
}

/* 首局第 0 层 / 共享柜台"意向 + 优先星" / 单人共修两栏（玩法系统兼联机岗 2026-11-21） */
{
  const clean = (h) => !/undefined|NaN|\[object Object\]/.test(h.replace(/data-[a-z-]+="[^"]*"/g, ''));
  const acts = (h, a) => [...h.matchAll(new RegExp(`<[^>]*data-act="${a}"[^>]*>`, 'g'))].map((m) => ({ arg: (/data-arg="([^"]*)"/.exec(m[0]) || [])[1], off: /data-off="/.test(m[0]) }));
  // 首局第 0 层
  localStorage.removeItem('ts_run_meta_v1');
  const A = mkApp(9); A._rng = rngOf; A._apply = applyRunCmd;
  const run = flow.newRun(51, { p1: 'lutia', p2: 'gunner' }, 'single');
  A.startRun(run);
  let h = SCREENS.box.render(A);
  const gv = acts(h, 'boxGive');
  check('首局第 0 层：两组、每件只有主人一个按钮（1P 0/2，2P 1/3）', clean(h) && (h.match(/data-ts="boxMine"/g) || []).length === 2 && JSON.stringify(gv.map((x) => x.arg).sort()) === JSON.stringify(['p1:0', 'p1:2', 'p2:1', 'p2:3']), gv);
  SCREENS.box.act.boxGive(A, 'p1:2'); SCREENS.box.act.boxGive(A, 'p2:1');
  h = SCREENS.box.render(A);
  check('首局第 0 层：选好后"收下"可点', !acts(h, 'boxTake')[0].off && /已选/.test(h));
  SCREENS.box.act.boxTake(A);
  check('首局第 0 层：收下后到地图', A.screenName() === 'map');
  localStorage.setItem('ts_run_meta_v1', JSON.stringify({ runs: 1 }));

  // 局域网商店：柜台点一下 = 想买、再点 = 买下；两人都想要 → 小签写优先星在谁
  const B = mkApp(10); B._rng = rngOf; B._apply = (r, c, fx) => applyRunCmd(r, c, fx, { by: c.pid });
  B.net = { active: () => true, pid: 'p1' };
  const nr = flow.newRun(52, { p1: 'lutia', p2: 'gunner' }, 'net');
  B.startRun(nr); nr.steps = []; nr.step = flow.mkShop(nr, rngOf(nr)); nr.op = 'p1'; nr.P.p1.gold = nr.P.p2.gold = 900; nr.prio = 'p2';
  h = SCREENS.shop.render(B);
  check('局域网商店：柜台卡第一下是"想买"', clean(h) && acts(h, 'want').some((x) => x.arg === 'cc:0:p1' && !x.off) && /点一下 = 想买/.test(h));
  SCREENS.shop.act.want(B, 'cc:0:p1');
  h = SCREENS.shop.render(B);
  check('局域网商店：挂了想买 → 卡变"买下"、小签写自己、价签"再点买下"、出现"撤掉想买"', acts(h, 'buy').some((x) => x.arg === 'cc:0:p1:p1' && !x.off) && /data-who="p1"/.test(h) && /再点买下/.test(h) && /撤掉想买/.test(h));
  applyRunCmd(nr, { t: 'want', pid: 'p2', where: 'cc', i: 0 }, null, { by: 'p2' });
  h = SCREENS.shop.render(B);
  const blk = acts(h, 'buy').find((x) => x.arg === 'cc:0:p1:p1');
  check('局域网商店：两人都想要、优先星在搭档 → 买下灰掉（点了说原因）、小签写优先星在谁', blk && blk.off && /都想买 · 菲尔先/.test(h) && /title="两人都想买：优先星在菲尔手上/.test(h) && /data-who="both"/.test(h));
  nr.prio = 'p1';
  SCREENS.shop.act.buy(B, 'cc:0:p1:p1');
  h = SCREENS.shop.render(B);
  check('局域网商店：持优先星买下 → 优先星交给搭档、徽章上常驻', nr.step.cc[0].sold && nr.prio === 'p2' && nr.prioOn && /data-ts="prioStar" data-pid="p2"/.test(h) && clean(h));
  const sh = mkApp(11); sh._rng = rngOf; sh._apply = applyRunCmd;
  const sr = flow.newRun(53, { p1: 'lutia', p2: 'gunner' }, 'single');
  sh.startRun(sr); sr.steps = []; sr.step = flow.mkShop(sr, rngOf(sr)); sr.op = 'p1';
  h = SCREENS.shop.render(sh);
  check('单人双控商店：柜台点了直接买（没有"想买"）', !acts(h, 'want').length && acts(h, 'buy').some((x) => x.arg === 'cc:0:p1:p1') && !/data-ts="prioStar"/.test(h));

  // 单人双控共修：两栏同屏，一次确认
  const C = mkApp(12); C._rng = rngOf; C._apply = applyRunCmd;
  const cr = flow.newRun(54, { p1: 'lutia', p2: 'gunner' }, 'single');
  C.startRun(cr); cr.steps = []; cr.step = flow.mkCamp(false);
  applyRunCmd(cr, { t: 'camp', pid: 'p1', who: 'p1', k: 'cotrain' }); applyRunCmd(cr, { t: 'camp', pid: 'p2', who: 'p2', k: 'cotrain' }); applyRunCmd(cr, { t: 'campGo', pid: 'p1' });
  h = SCREENS.pick.render(C);
  const s1 = acts(h, 'pkSel').filter((x) => !String(x.arg).startsWith('1:')), s2 = acts(h, 'pkSel').filter((x) => String(x.arg).startsWith('1:'));
  check('单人共修：两栏同屏（每栏只列能升级的联动牌）', clean(h) && (h.match(/data-ts="pickCol"/g) || []).length === 2 && s1.length > 0 && s2.length > 0 && acts(h, 'pkGo')[0].arg === 'both' && acts(h, 'pkGo')[0].off, { s1: s1.length, s2: s2.length });
  SCREENS.pick.act.pkSel(C, s1[0].arg); SCREENS.pick.act.pkSel(C, s2[0].arg);
  h = SCREENS.pick.render(C);
  check('单人共修：两栏都选了 → 确认可点、两栏都有"升级后"', !acts(h, 'pkGo')[0].off && (h.match(/class="pk2-after"/g) || []).length === 2);
  SCREENS.pick.act.pkGo(C, 'both');
  check('单人共修：一次确认两栏都升级、回到地图', C.screenName() === 'map' && cr.P.p2.deck.find((x) => x.u === +s1[0].arg).up && cr.P.p1.deck.find((x) => x.u === +s2[0].arg.slice(2)).up);
}
// 2P 行囊和事件交牌都应读取当前查看的角色。旧档保存的文案不能盖过现行规则。
{
  const { renderOverlay, overlayAct } = await import('../../src/run/ui/overlays.js');
  const { setCardDeck, relicTipHTML } = await import('../../src/run/ui/widgets.js');
  const A = mkApp(61);
  const run = flow.newRun(61, { p1: 'lutia', p2: 'gunner' }, 'net');
  A.startRun(run);
  A.renderOv = () => {};
  flow.applySupply(run, 'p2', flow.supplyDef('armor'));
  const ember = { ...flow.relicItem('stellarEmber'), text: '你的星痕每色上限 4' };
  run.P.p2.relics.push(ember);
  A.ov = { t: 'deck', pid: 'p1', tab: 'relic', page: 0 };
  check('1P 行囊不列 2P 的备用护甲', !renderOverlay(A).includes('备用护甲'));
  overlayAct(A, 'ovTab', 'p2:relic');
  const relics = renderOverlay(A);
  check('2P 遗物页保留备用护甲并标出拾取时已生效', relics.includes('备用护甲') && relics.includes('拾取时已生效'));
  check('旧档恒星余烬的行囊说明与浮签均读当前规则', [relics, relicTipHTML(ember)].every((s) => s.includes('在每个敌人身上') && !s.includes(ember.text)));
  overlayAct(A, 'ovTab', 'p2:sup');
  check('已结算护甲不计入常驻物资', !renderOverlay(A).includes('备用护甲'));

  setCardDeck((pid) => run.P[pid].deck);
  const id = 'meteorSlash';
  run.P.p1.deck = [{ id, up: false, u: 1 }, { id, up: true, u: 2 }];
  run.P.p2.deck = [{ id, up: true, u: 3 }];
  run.step = flow.mkPickStep({ mode: 'give', pid: 'p1', by: 'p1', title: '信物交换' });
  run.step.sel = 1;
  const pick = SCREENS.pick.render(A);
  check('事件交牌按原牌组计数，升级版合并', (pick.match(/data-ts="ownCount" data-n="2"/g) || []).length === 2);
  check('事件收牌预览按搭档牌组计数', (pick.match(/data-ts="ownCount" data-n="1"/g) || []).length === 1);
  run.P.p2.deck.length = 0;
  check('收牌人没有同名卡时不画已有标签', (SCREENS.pick.render(A).match(/data-ts="ownCount"/g) || []).length === 2);
  setCardDeck(null);

  const { RELICS } = await import('../../src/core/index.js');
  const ids = Object.keys(RELICS).slice(0, 13);
  run.P.p1.relics = [];
  run.P.p2.relics = ids.map(flow.relicItem);
  flow.finishRun(run, false);
  const snapshot = JSON.stringify(run);
  const summary = SCREENS.result.render(A);
  const previewIds = Array.from(summary.matchAll(/data-tipr="([^"]+)"/g), (match) => match[1]);
  check('多遗物结算只预览最近三件，最新的在前', previewIds.join() === ids.slice(-3).reverse().join());
  check('两位角色的结算行均能打开自己的遗物页', ['p1:relic', 'p2:relic'].every((arg) => summary.includes(`data-act="deck" data-arg="${arg}"`)));
  A.ov = { t: 'deck', pid: 'p2', tab: 'relic', page: 0 };
  check('13 件遗物的第一页列 10 件', (renderOverlay(A).match(/data-ts="bagRow"/g) || []).length === 10);
  overlayAct(A, 'ovPage', '1');
  const lastPage = renderOverlay(A);
  check('遗物尾页列出最后三件', (lastPage.match(/data-ts="bagRow"/g) || []).length === 3 && ids.slice(10).every((key) => lastPage.includes(RELICS[key].name)));
  check('查看结算摘要和翻页保持结算数据一致', JSON.stringify(run) === snapshot);
}
// 同一种子重打可再次到达同一个宝箱，沿用 app.render 的页面离开钩子。
{
  const A = mkApp(17);
  const chest = SCREENS.chest;
  const root = { ownerDocument: new EventTarget(), querySelector: () => null, querySelectorAll: () => [] };
  const screen = { querySelector: () => root };
  let attempts = 0;
  A._apply = (run, cmd, fx) => {
    if (cmd.t === 'chestGo') attempts++;
    return applyRunCmd(run, cmd, fx);
  };
  A.startRun(flow.newRun(17, { p1: 'lutia', p2: 'gunner' }, 'single'));
  for (let visit = 1; visit <= 2; visit++) {
    if (visit === 2) A.startRun(flow.restartRun(A.run));
    A.run.steps = [];
    A.run.step = { t: 'chest', locks: { p1: false, p2: false }, gold: 0 };
    chest.after(A, screen);
    chest.act.unlock(A, 'both');
    chest.after(A, screen);
    check(`同种子第 ${visit} 次开匣自动进入遗物三选，结算指令恰好一次`, A.screenName() === 'box' && attempts === visit);
    chest.leave?.(A);
  }
  // 开匣演出中回主页，再读回两把锁已开的存档。
  A.run.step = { t: 'chest', locks: { p1: false, p2: true }, gold: 0 };
  let finishAnimation;
  root.animate = () => ({ finished: new Promise((resolve) => { finishAnimation = resolve; }) });
  chest.after(A, screen);
  chest.act.unlock(A, 'p1');
  chest.after(A, screen);
  const savedRun = structuredClone(A.run);
  chest.leave?.(A);
  A.startRun(savedRun);
  chest.after(A, screen);
  finishAnimation();
  await Promise.resolve();
  check('读回已解锁的宝箱时，上一页迟到的演出回调不会推进存档', A.screenName() === 'chest' && attempts === 2);
  chest.act.chestGo(A);
  check('读档后可手动进入遗物三选一次', A.screenName() === 'box' && attempts === 3);
}
console.log('界面覆盖：', JSON.stringify(seen));
console.log(`${fails ? 'FAIL' : 'PASS'} test_screens：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
