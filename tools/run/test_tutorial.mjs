/* 新手教学单测（新手教学岗 2026-11-21）：纯 Node，约 1 秒，不开浏览器、不占槽位。
 * 运行（工程根目录）：node tools/run/test_tutorial.mjs        SELFCHECK=1 故意造一条失败（确认 FAIL 能出来，UI设计/坑.md #51）
 * 覆盖：
 *   ① 记录与开关（store）：只提示一次、重置、开 / 关、网址 ?tips= 与自动化环境默认关、和局外存档其它字段共存、清空局外进度后重来
 *   ② 文案表：每条有字、模板全部填上（不漏 {键名}）、长度预算、星魂几页的数字来自 core.RULES
 *   ③ 气泡摆放：不出舞台、有地方时不压目标
 *   ④ 触发条件（battle_rules）：事件 → 提示、局面 → 提示、首场引导（真 core 开局：先换人 / 先引爆 / 先刻印）与"第一次引爆即完成"
 *   ⑤ 战斗视图（DOM 桩 + 真 core 事件流）：引导与星痕提示的先后、只提示一次（第二场不再弹）、关掉 = 跳过引导、
 *      热座第一次倒下 → services.hold 暂停 + 对话框 + 弹层栈（Esc = 跳过 → 放行）、局域网 → 不暂停的气泡、两人都倒下不讲、提示关时什么都不弹、重置后再弹
 *   ⑥ 局内（pickRunTip）：地图总览 / 推进、奖励（收到赠予优先、可送才提示赠予）、商店代付、星座徽章、局域网只看本机座位 */
import * as core from '../../src/core/index.js';
import { EV } from '../../src/battle/contracts.js';
import * as store from '../../src/tutorial/store.js';
import { TIPS, tipText, soulPages, fill, nums, CORE_TIP_IDS } from '../../src/tutorial/tips.js';
import { placeBubble } from '../../src/tutorial/bubble.js';
import { factsOf, stateFacts, guideStep, guideDone, isMarkCard, isDetCard } from '../../src/tutorial/battle_rules.js';
import { createTutorView } from '../../src/tutorial/battle_view.js';
import { useFallbackDialog } from '../../src/tutorial/dialog.js';
import { pickRunTip } from '../../src/tutorial/run_tutor.js';
import { PARTNER_FIRST } from '../../src/tutorial/tips.js';
import { SPLIT_MS } from '../../src/net/session.js';
import { orderKind, cashNow, classifyHand } from '../../src/tutorial/order_hints.js';
import { makeDom } from '../integ/domstub.mjs';

let pass = 0, fail = 0;
function ok(c, msg, extra) { if (c) pass++; else { fail++; console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } return !!c; }
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));

/* ========== ① store ========== */
{
  const S = mem();
  S.setItem('ts_run_meta_v1', JSON.stringify({ pts: 7, codex: { v: 1, ids: ['flare'] } }));
  store.setTutorStorage(S);
  store.setTutorEnv({ url: '', webdriver: false });
  ok(store.tipsOn() === true, '缺省开');
  ok(store.want('b.mark') === true, '没弹过 → 要弹');
  ok(store.markSeen('b.mark') === true, '第一次记下返回 true');
  ok(store.markSeen('b.mark') === false, '第二次记下返回 false（只提示一次）');
  ok(store.want('b.mark') === false, '弹过之后不再弹');
  store.refresh();
  ok(store.seen('b.mark') === true, '写进存档：重新读仍是弹过');
  const meta = JSON.parse(S.getItem('ts_run_meta_v1'));
  ok(meta.pts === 7 && meta.codex && meta.codex.ids[0] === 'flare', '和局外存档的其它字段共存（不覆盖星录 / 星图点）', meta);
  ok(meta.tut && meta.tut.v === 1 && meta.tut.seen['b.mark'] === 1, '存档字段 tut = {v:1, seen, mode}', meta.tut);
  store.setTipsMode(false);
  ok(store.tipsOn() === false && store.want('b.det') === false, '设置关 → 都不弹');
  ok(store.tipsMode() === 'off', '开关写进存档');
  store.setTutorEnv({ url: '?tips=1', webdriver: true });
  ok(store.tipsOn() === true, '网址 ?tips=1 优先于设置与测试环境');
  store.setTipsMode(true);
  store.setTutorEnv({ url: '', webdriver: true });
  ok(store.tipsOn() === false, '自动化测试环境（navigator.webdriver）缺省关');
  store.setTutorEnv({ url: '?tips=0', webdriver: false });
  ok(store.tipsOn() === false, '网址 ?tips=0 = 关');
  store.setTutorEnv({ url: '', webdriver: false });
  store.markSeen('r.vote');
  ok(store.seenCount() === 2, '弹过的条数', store.seenCount());
  store.resetTips();
  ok(store.want('b.mark') && store.want('r.vote') && store.seenCount() === 0, '重置 → 全部重新弹');
  ok(store.tipsMode() === 'on', '重置不改开关');
  store.markSeen('b.det');
  S.removeItem('ts_run_meta_v1');   // "清空局外进度"
  store.refresh();
  ok(store.want('b.det') === true, '清空局外进度后 refresh → 重新弹');
  store.setTutorStorage({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } });
  let threw = false;
  try { store.refresh(); store.markSeen('x'); store.resetTips(); store.setTipsMode(false); } catch (e) { threw = true; }
  ok(!threw, '存储被禁用不抛错');
}

/* ========== ② 文案 ========== */
{
  const c = { me: '露缇亚', mate: '菲尔', who: '露缇亚' };
  for (const id of Object.keys(TIPS)) {
    const t = tipText(id, c);
    ok(t.length > 4, '有文案 ' + id);
    ok(!/[{}]/.test(t), '模板全部填上 ' + id, t);
    ok(t.length <= 48, '长度 ≤ 48 字（气泡三行以内）' + id, t.length);
    ok(!/[A-Za-z]{3,}/.test(t.replace(/Tab/g, '')), '不把英文键名漏给玩家（按键名 Tab 除外）' + id, t);
  }
  ok(fill('{nope}{mate}', {}) === '搭档', '缺的占位：键名不漏、搭档兜底');
  const n = nums();
  const pages = soulPages({ who: '露缇亚', mate: '菲尔' });
  ok(pages.length === 4 && pages.every((p) => !/[{}]/.test(p)), '星魂教学 4 页、模板填满', pages);
  ok(pages.join('').includes(String(core.RULES.reviveCost)) && pages.join('').includes(core.RULES.reviveHpPct * 100 + '%'), '唤醒费用 / 回血比例从 core.RULES 现算', n);
  ok(tipText('r.cst', c).includes(String(core.REWARD.formedAt)), '成型阈值从 core.REWARD 现算');
  ok(CORE_TIP_IDS.includes('b.soul') && CORE_TIP_IDS.includes('r.shop') && !CORE_TIP_IDS.some((k) => k.startsWith('b.guide.')), '核心提示清单');
  // 任务要求的每个概念都有提示
  const groups = new Set(Object.values(TIPS).map((t) => t.group));
  for (const g of ['星痕', '回响', '伏星', '同时出牌', '点名', '横扫', '凝视：？', '亮牌', '首领星位盘', '连星', '合体技', '破限', '满溢', '流派星座', '地图投票', '推荐路线', '赠予', '商店代付', '星魂', '共享桌面', '投票分歧', '补偿比例', '优先星', '守夜 / 共修', '共享柜台'])
    ok(groups.has(g), '概念有提示：' + g);
  // 局域网：搭档第一次遇到的概念在本机胶囊写一行小字（主流程 §9），每条都有对应的 r.* 提示
  ok(Object.keys(PARTNER_FIRST).every((k) => TIPS[k] && TIPS[k].where === 'run'), '胶囊小字只对应局内提示', Object.keys(PARTNER_FIRST));
  ok(tipText('r.split', c).includes(String(Math.round(SPLIT_MS / 1000))), '分歧改票窗口秒数从联机常量现算');
}

/* ========== ③ 摆放 ========== */
{
  let bad = 0, cover = 0;
  for (let i = 0; i < 400; i++) {
    const r = { x: (i * 97) % 1500, y: (i * 61) % 860, w: 20 + (i % 7) * 30, h: 20 + (i % 5) * 24 };
    const p = placeBubble(r, 380, 96);
    if (p.x < 16 || p.y < 56 || p.x + 380 > 1584 || p.y + 96 > 884) bad++;
    const hit = p.x < r.x + r.w && p.x + 380 > r.x && p.y < r.y + r.h && p.y + 96 > r.y;
    const room = r.y - 14 - 96 >= 56 || r.y + r.h + 14 + 96 <= 884 || r.x + r.w + 14 + 380 <= 1584 || r.x - 14 - 380 >= 16;
    if (hit && room) cover++;
  }
  ok(bad === 0, '气泡不出舞台', bad);
  ok(cover === 0, '放得下时不压目标', cover);
  const top = placeBubble({ x: 700, y: 650, w: 168, h: 236 }, 380, 96);
  ok(top.side === 'top' && top.y + 96 <= 650 - 10, '手牌上的提示：气泡在牌上方', top);
  const low = placeBubble({ x: 700, y: 60, w: 104, h: 40 }, 380, 96);
  ok(low.side === 'bottom', '顶边的意图牌：气泡翻到下方', low);
  const fld = placeBubble({ x: 1150, y: 520, w: 70, h: 24 }, 380, 96, null, ['left', 'right', 'bottom', 'top']);
  ok(fld.side === 'left' && fld.x + 380 <= 1150 - 10, '战场上的敌人：先放左边（不压头顶的意图牌）', fld);
  const edge = placeBubble({ x: 120, y: 520, w: 70, h: 24 }, 380, 96, null, ['left', 'right', 'bottom', 'top']);
  ok(edge.side === 'right', '左边放不下 → 换右边', edge);
  // 合体技引导 v2 · Q3：首领战保护区（星位盘 + 首领 + 意图牌）里不放气泡，箭头照样指目标
  const Z = [{ x: 1028, y: 72, w: 416, h: 530 }];
  const zin = (q) => q.x < 1444 && q.x + 380 > 1028 && q.y < 602 && q.y + 96 > 72;
  for (const r of [{ x: 1296, y: 58, w: 280, h: 30 }, { x: 1150, y: 80, w: 160, h: 40 }, { x: 1100, y: 300, w: 60, h: 60 }, { x: 1300, y: 640, w: 200, h: 40 }]) {
    const q = placeBubble(r, 380, 96, null, ['left', 'right', 'bottom', 'top'], Z);
    ok(!zin(q), '气泡不进保护区', { r, q });
  }
  const far = { x: 300, y: 400, w: 60, h: 60 };
  ok(JSON.stringify(placeBubble(far, 380, 96, null, null, Z)) === JSON.stringify(placeBubble(far, 380, 96)), '目标离保护区远：摆法不变');
}

/* ========== ④ 触发条件 ========== */
{
  ok(factsOf({ type: EV.MARK, target: 'e1', color: 'p1', delta: 2, value: 2, by: 'p1', cause: 'relic' }, null)[0].id === 'b.mark', '遗物开场刻印 → 星痕');
  ok(factsOf({ type: EV.MARK, target: 'e1', color: 'p1', delta: -2, value: 0, cause: 'consume' }, null).length === 0, '引爆消耗不算星痕提示');
  ok(factsOf({ type: EV.MARK, target: 'e1', color: 'p2', delta: 1, value: 1, cause: 'echo' }, null)[0].id === 'b.echo', '回响');
  ok(factsOf({ type: EV.MARK, target: 'e1', color: 'p2', delta: 1, value: 1, cause: 'echo', lethal: true }, null).length === 0, '致死引爆的回响不提示（星痕随死亡清零）');
  ok(factsOf({ type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 2 }, null)[0].id === 'b.det', '引爆');
  ok(factsOf({ type: EV.TRAP_SET, by: 'p1', owner: 'p2', slot: 1 }, null)[0].at.ref === 'p2#t1', '伏星立牌定位');
  const S0 = { enemies: [{ id: 'e1', alive: true }] };
  ok(factsOf({ type: EV.INTENT, eid: 'e1', intent: { kind: 'attack', dmg: 6, target: 'p2' } }, S0)[0].id === 'b.gaze', '点名');
  ok(factsOf({ type: EV.INTENT, eid: 'e1', intent: { kind: 'attack', dmg: 6, target: 'both' } }, S0)[0].id === 'b.sweep', '横扫');
  ok(factsOf({ type: EV.INTENT, eid: 'e1', intent: { kind: 'attack', dmg: 6, target: '?' } }, S0)[0].id === 'b.unknown', '凝视：？');
  ok(factsOf({ type: EV.INTENT, eid: 'e1', intent: { kind: 'buff', target: null } }, S0).length === 0, '不打人的意图不提示');
  ok(factsOf({ type: core.EV_EXTRA.CONST_OPEN, board: {} }, null)[0].id === 'b.const', '开盘 → 星位盘');
  const fm = factsOf({ type: core.EV_EXTRA.CONST_FORM, unlocked: true }, null).map((f) => f.id);
  ok(fm.includes('b.link') && fm.includes('b.combo'), '连星 + 解锁合体技', fm);

  // 首场引导：真 core 开局（firstBattle：首手固定各自的起始引爆牌）
  const mk = (p1, p2, seed) => core.createBattle(core.battleConfig({ enc: 'E1', seed: seed || 3, chars: { p1, p2 }, firstBattle: true }));
  const B = mk('lutia', 'gunner');
  const S = core.clone(B.state);
  const hs = (local) => ({ local, partner: local === 'p1' ? 'p2' : 'p1', mode: 'hotseat', prep: { p1: null, p2: null } });
  // 先把开场事件推进到第 1 回合（state 已经是第 1 回合）
  ok(S.phase === 'player' && S.turn === 1, '开局在第 1 回合', { phase: S.phase, turn: S.turn });
  const marked = S.enemies.some((e) => e.alive && e.marks.p1 > 0);
  ok(marked, '露缇亚的星形发饰：开场每个敌人刻 1P 星痕（引导的前提）');
  const g1 = guideStep(S, hs('p1'));
  ok(g1 && g1.id === 'b.guide.switch', '1P 露缇亚：自己的星痕已在、引爆牌在菲尔手里 → 提示换人', g1);
  const g2 = guideStep(S, hs('p2'));
  ok(g2 && g2.id === 'b.guide.det' && isDetCard(S.players.p2.hand.find((c) => c.uid === g2.at.ref)), '2P 菲尔：高亮她的引爆牌', g2);
  const lan1 = guideStep(S, Object.assign(hs('p1'), { mode: 'lan' }));
  ok(!lan1 || lan1.id !== 'b.guide.switch', '局域网不提示"换人"', lan1);
  // 菲尔真的引爆 → guideDone
  const cmd = { type: 'playCard', pid: 'p2', uid: g2.at.ref, target: g2.target };
  const r = core.apply(B.state, cmd);
  ok(r.ok, '按引导出牌规则接受', r.reason);
  ok(r.events.some(guideDone), '第一次引爆 = 引导完成');
  // 反过来坐：1P 菲尔 / 2P 露缇亚 → 1P 直接引爆露缇亚的星痕
  const B2 = mk('gunner', 'lutia');
  const g3 = guideStep(B2.state, hs('p1'));
  ok(g3 && g3.id === 'b.guide.det', '1P 菲尔：2P 的星痕已在 → 直接引爆', g3);
  // 没有任何星痕时：先刻印
  const S3 = core.clone(B2.state);
  for (const e of S3.enemies) e.marks = { p1: 0, p2: 0 };
  S3.players.p2.hand.push({ uid: 'mX', id: 'starMark' });   // 保证露缇亚手里有刻印牌（首手只固定了引爆牌）
  const g4 = guideStep(S3, hs('p2'));
  ok(g4 && g4.id === 'b.guide.mark' && isMarkCard(S3.players.p2.hand.find((c) => c.uid === g4.at.ref)), '没有星痕 → 先刻印（露缇亚的星落斩）', g4);
  const S4 = core.clone(S3); S4.turn = 3;
  ok(guideStep(S4, hs('p2')) === null, '第 3 回合起不引导');

  // 局面提示
  const S5 = core.clone(B.state);
  const tr = S5.players.p1.hand.find((c) => core.CARDS[c.id].type === 'trap') || (S5.players.p1.hand.push({ uid: 'tX', id: 'guardStar' }), S5.players.p1.hand[S5.players.p1.hand.length - 1]);
  const sf = stateFacts(S5, hs('p1')).map((f) => f.id);
  ok(sf.includes('b.trap'), '手里有伏星牌 → 伏星', sf);
  ok(!sf.includes('b.prep') && !sf.includes('b.reveal'), '第 1 回合不提示同时出牌 / 亮牌（概念预算）', sf);
  S5.turn = 2;
  const sf2 = stateFacts(S5, hs('p1'));
  ok(sf2.some((f) => f.id === 'b.prep' && f.at.kind === 'switch') && sf2.some((f) => f.id === 'b.reveal'), '第 2 回合：同时出牌（指切换页签）+ 亮牌', sf2.map((f) => f.id));
  const sf3 = stateFacts(S5, Object.assign(hs('p1'), { mode: 'lan', prep: { p1: null, p2: { uid: 'c', id: 'strike', target: 'e1' } } }));
  ok(sf3.some((f) => f.id === 'b.prepLan' && f.at.kind === 'prep' && f.at.ref === 'p2'), '局域网：搭档的预备牌出现 → 指它', sf3.map((f) => f.id));
  S5.players.p1.down = true;
  ok(stateFacts(S5, hs('p1')).map((f) => f.id).join() === 'b.soulAid', '自己是星魂 → 只提示星魂之助');
  ok(stateFacts(S5, hs('p2')).some((f) => f.id === 'b.revive'), '搭档是星魂 → 唤醒');

  // 出牌顺序提示（教学关卡）：归类读卡表、"现在最划算"读规则预览分解
  ok(orderKind('starMark') === 'setup' && orderKind('guardStar') === 'setup' && orderKind('astroGuard') === 'setup', '起手：刻印 / 伏星 / 挺身');
  ok(orderKind('breakStar') === 'finish' && orderKind('twinShot') === 'finish' && orderKind('pinShot') === 'finish', '收尾：引爆');
  ok(orderKind('strike') === null && orderKind('defend') === null, '普通打击 / 防御不贴标签');
  const SO = core.clone(B2.state);   // 1P 菲尔 / 2P 露缇亚：开场 2P 星痕在所有敌人身上
  const tw = SO.players.p1.hand.find((c) => c.id === 'twinShot');
  const cn = cashNow(SO, 'p1', tw.uid, core.selectors);
  ok(cn.glow && cn.gain > 0 && !!cn.target, '搭档星痕在 → 引爆牌发亮（预览分解里有引爆加成）', cn);
  const SO2 = core.clone(SO); for (const e of SO2.enemies) e.marks = { p1: 0, p2: 0 };
  ok(!cashNow(SO2, 'p1', tw.uid, core.selectors).glow, '没有搭档星痕 → 不发亮');
  const SO3 = core.clone(SO); SO3.players.p1.energy = 0;
  ok(!cashNow(SO3, 'p1', tw.uid, core.selectors).glow, '能量不够打不出 → 不发亮');
  const ch = classifyHand(SO, 'p1', core.selectors);
  ok(ch.length === SO.players.p1.hand.length && ch.find((h) => h.uid === tw.uid).glow, 'classifyHand：整手牌、只算这名角色', ch.map((h) => h.id + ':' + h.kind + (h.glow ? '!' : '')));
  const before = JSON.stringify(SO);
  classifyHand(SO, 'p1', core.selectors);
  ok(JSON.stringify(SO) === before, '预览不改状态（同一套结算在副本上跑）');
}

/* ========== ⑤ 战斗视图 ========== */
function makeView(o) {
  const { doc, win } = makeDom({});
  const stage = doc.createElement('div'); stage.id = 'ts-stage';
  const ui = doc.createElement('div'); ui.id = 'ts-ui';
  stage.appendChild(ui); doc.body.appendChild(stage);
  const holds = [], layerStack = [];
  let vm = null, cfg = o.cfg;
  // 手牌 / 切换页签 / 单位的几何代理（真游戏里由 cards / hud / stage 画）
  const proxies = doc.createElement('div'); stage.appendChild(proxies);
  function syncProxies() {
    for (const c of proxies.children.slice()) proxies.removeChild(c);
    const S = vm && vm.state; if (!S) return;
    const hand = S.players[vm.local].hand;
    hand.forEach((c, i) => { const e = doc.createElement('div'); e.setAttribute('data-ts', 'card'); e.setAttribute('data-uid', c.uid); e.setAttribute('data-pid', vm.local); Object.assign(e.style, { left: (420 + i * 150) + 'px', top: '650px', width: '168px', height: '236px' }); proxies.appendChild(e); });
    for (const p of ['p1', 'p2']) { const e = doc.createElement('div'); e.setAttribute('data-ts', 'switch'); e.setAttribute('data-pid', p); Object.assign(e.style, { left: (24 + (p === 'p2' ? 170 : 0)) + 'px', top: '624px', width: '160px', height: '46px' }); proxies.appendChild(e); }
    for (const id of ['reveal', 'endTurn']) { const e = doc.createElement('div'); e.setAttribute('data-ts', id); Object.assign(e.style, { left: '1380px', top: id === 'reveal' ? '600px' : '780px', width: '180px', height: '56px' }); proxies.appendChild(e); }
  }
  const ctx = {
    dom: { stage, world: stage, ui },
    services: { toDesign: (x, y) => ({ x, y }), layers: { push: (el, f) => layerStack.push({ el, f }), pop: (el) => { const i = layerStack.findIndex((l) => l.el === el); if (i >= 0) layerStack.splice(i, 1); } },
      hold: (p) => holds.push(p), anchor: (ref, part) => { const i = /^e(\d)/.exec(ref); const x = i ? 1000 + 160 * +i[1] : ref === 'p1' ? 360 : 240; return { x, y: part === 'head' ? 380 : 600 }; } },
    config: () => cfg, vm: () => vm, report: (w, e) => { throw e; },
  };
  const view = createTutorView();
  view.mount(ctx);
  const layer = () => ui.querySelector('[data-ts="tutor"]');
  return {
    view, doc, ui, holds, layerStack, layer,
    tip: () => { const l = layer(); return l ? l.getAttribute('data-tip') : null; },
    setCfg: (c) => { cfg = c; },
    /** 播一串事件：每个事件 applyEvent → play → update（busy），最后 busy = false 再 update 一次（= 控制器 finishQueue）。 */
    run(events, local, mode) {
      for (const ev of events) {
        const st = core.applyEvent(vm ? vm.state : null, ev);
        vm = { state: st, local: local || (vm && vm.local) || 'p1', partner: (local || (vm && vm.local) || 'p1') === 'p1' ? 'p2' : 'p1', mode: mode || 'hotseat', prep: { p1: null, p2: null }, busy: true };
        view.play(ev, vm); view.update(vm);
      }
      vm.busy = false; syncProxies(); view.update(vm);
    },
    switchTo(p) { vm = Object.assign({}, vm, { local: p, partner: p === 'p1' ? 'p2' : 'p1' }); syncProxies(); view.update(vm); },
    idle() { syncProxies(); view.update(vm); },
    vm: () => vm,
    close() { const x = ui.querySelector('[data-ts="tutorClose"]'); x.dispatch('click', { bubbles: true }); },
  };
}

async function viewTests() {
  store.setTutorStorage(mem());
  store.setTutorEnv({ url: '', webdriver: false });
  useFallbackDialog(true);
  const cfg = core.battleConfig({ enc: 'E1', seed: 3, chars: { p1: 'lutia', p2: 'gunner' }, firstBattle: true });
  const B = core.createBattle(cfg);
  const T = makeView({ cfg });
  T.run(B.events, 'p1');
  ok(T.tip() === 'b.mark', '首场开局：先讲星痕（开场的星痕来自遗物）', T.view.test());
  const tags = T.ui.querySelectorAll('[data-ts="orderTag"]');
  ok(T.view.test().tutorBattle && tags.length > 0, '教学关卡：手牌上出现出牌顺序标签', tags.length);
  ok(tags.every((e) => /^(起手|收尾|现在出最划算)$/.test(e.textContent)), '标签文字只有 起手 / 收尾 / 现在出最划算', tags.map((e) => e.textContent));
  T.close();
  await tick(800);
  T.idle();
  ok(T.tip() === 'b.guide.switch', '星痕讲完 → 引导：换到菲尔', T.view.test());
  T.switchTo('p2');
  ok(T.tip() === 'b.guide.det', '换到菲尔 → 引导：高亮她的引爆牌', T.view.test());
  const step = T.view.test();
  ok(step.guide === true, '引导进行中');
  // 按引导出牌
  const g = guideStep(T.vm().state, T.vm());
  const r = core.apply(B.state, { type: 'playCard', pid: 'p2', uid: g.at.ref, target: g.target });
  T.run(r.events, 'p2');
  ok(T.view.test().guide === false && store.seen('b.guide'), '第一次引爆 → 引导结束并记下', T.view.test());
  await tick(800); T.idle();
  ok(['b.order', 'b.det', 'b.echo', 'b.gaze', 'b.trap', 'b.sweep', 'b.unknown'].includes(T.tip()), '引导结束后继续讲（先讲出牌顺序标签，再讲刚发生的概念）', T.tip());
  ok(T.view.test().tutorBattle === true && T.view.test().order > 0, '教学关卡：引导结束后出牌顺序标签仍在（整场有效）', T.view.test());
  const seenNow = T.view.test().shown.slice();
  ok(seenNow.includes('b.mark') && seenNow.includes('b.guide.det'), '弹过的提示有记录', seenNow);
  // 自动收起后能接着弹下一条（不连珠炮：至少隔 GAP）
  T.close(); await tick(800); T.idle();
  const second = T.tip();
  ok(second && second !== seenNow[seenNow.length - 1], '关掉一条后接着弹下一条', { second, seenNow });

  T.run([{ type: EV.VICTORY, turn: 3 }]);
  ok(T.view.test().order === 0 && T.view.test().tutorBattle === false, '教学关卡打完：标签撤掉', T.view.test());
  // 第二场（同一份局外记录）：星痕、引导都不再出现
  const cfg2 = core.battleConfig({ enc: 'E1', seed: 5, chars: { p1: 'lutia', p2: 'gunner' }, firstBattle: true });
  const B2 = core.createBattle(cfg2);
  const T2 = makeView({ cfg: cfg2 });
  T2.run(B2.events, 'p1');
  ok(T2.tip() !== 'b.mark' && !String(T2.tip()).startsWith('b.guide'), '只提示一次：第二场不再讲星痕 / 不再引导', T2.tip());
  ok(T2.view.test().guide === false, '引导记过就不再开');
  ok(T2.view.test().tutorBattle === false && T2.view.test().order === 0 && T2.ui.querySelectorAll('[data-ts="orderTag"]').length === 0, '教学关卡之后：出牌顺序提示不再出现', T2.view.test());

  // 关掉引导 = 跳过
  store.setTutorStorage(mem());
  const T3 = makeView({ cfg });
  const B3 = core.createBattle(cfg);
  store.markSeen('b.mark');
  T3.run(B3.events, 'p1');
  ok(T3.tip() === 'b.guide.switch', '（没有星痕提示时）直接进引导', T3.tip());
  T3.close();
  ok(T3.view.test().guide === false && store.seen('b.guide'), '点关闭 = 跳过引导并记下');

  // 不是每局第一战（没有 firstHand）：不引导
  store.setTutorStorage(mem());
  const cfgN = core.battleConfig({ enc: 'E1', seed: 3, chars: { p1: 'lutia', p2: 'gunner' } });
  const T4 = makeView({ cfg: cfgN });
  T4.run(core.createBattle(cfgN).events, 'p1');
  ok(T4.view.test().guide === false, '不是每局第一战 → 不引导');

  // 提示关：什么都不弹
  store.setTutorStorage(mem());
  store.setTutorEnv({ url: '', webdriver: true });
  const T5 = makeView({ cfg });
  T5.run(core.createBattle(cfg).events, 'p1');
  ok(T5.tip() === null && T5.view.test().guide === false, '测试环境缺省关：不弹、不引导', T5.view.test());
  store.setTutorEnv({ url: '', webdriver: false });

  // 星魂：热座第一次倒下 → 暂停 + 对话框 + 弹层栈
  store.setTutorStorage(mem());
  const T6 = makeView({ cfg: cfgN });
  const B6 = core.createBattle(cfgN);
  T6.run(B6.events, 'p1');
  const downEv = { type: EV.DOWN, pid: 'p1' };
  const st6 = core.clone(T6.vm().state); st6.players.p1.hp = 0;
  T6.view.play(downEv, Object.assign({}, T6.vm(), { state: Object.assign(st6, { players: Object.assign({}, st6.players, { p1: Object.assign({}, st6.players.p1, { down: true }) }) }), busy: true }));
  ok(T6.holds.length === 1, '热座第一次倒下 → services.hold 暂停事件泵', T6.holds.length);
  let released = false;
  T6.holds[0].then(() => { released = true; });
  await tick(5);
  const dlg = T6.ui.querySelector('[data-ts="tutorDialog"]');
  ok(!!dlg, '星魂教学对话框挂在战斗界面层（兜底组件）');
  ok(T6.layerStack.length === 1, '对话框进了弹层栈（Esc 走控制器那一条链）');
  ok(dlg && /倒下|星魂/.test(dlg.textContent), '第一页讲星魂', dlg && dlg.textContent);
  ok(T6.view.test().soul === true, '讲解中');
  ok(!released, '讲完前不放行');
  dlg.dispatch('click', { bubbles: true });   // 点一下 = 下一页
  ok(/星魂之助/.test(T6.ui.querySelector('[data-ts="tutorDialog"]').textContent), '点一下翻到第 2 页（星魂之助）');
  T6.layerStack[0].f();                        // Esc（控制器弹层栈的 onClose）= 跳过全部
  await tick(5);
  ok(released && !T6.ui.querySelector('[data-ts="tutorDialog"]') && T6.layerStack.length === 0, 'Esc 跳过 → 对话框撤掉、出栈、放行', { released, stack: T6.layerStack.length });
  ok(store.seen('b.soul'), '星魂教学记下（只讲一次）');
  T6.view.play(downEv, Object.assign({}, T6.vm(), { busy: true }));
  ok(T6.holds.length === 1, '第二次倒下不再暂停');

  // 星魂：局域网 → 不暂停的气泡
  store.setTutorStorage(mem());
  const T7 = makeView({ cfg: cfgN });
  T7.run(core.createBattle(cfgN).events, 'p2', 'lan');
  const vm7 = T7.vm();
  T7.view.play(downEv, Object.assign({}, vm7, { busy: true, state: Object.assign({}, vm7.state, { players: Object.assign({}, vm7.state.players, { p1: Object.assign({}, vm7.state.players.p1, { down: true, hp: 0 }) }) }) }));
  ok(T7.holds.length === 0, '局域网：不暂停');
  ok(T7.tip() === 'b.soul' && /星魂/.test(T7.layer().textContent), '局域网：本机气泡指着倒下的人', T7.tip());

  // 两人都倒下（= 输了）不讲
  store.setTutorStorage(mem());
  const T8 = makeView({ cfg: cfgN });
  T8.run(core.createBattle(cfgN).events, 'p1');
  const v8 = T8.vm(), both = Object.assign({}, v8.state, { players: { p1: Object.assign({}, v8.state.players.p1, { down: true }), p2: Object.assign({}, v8.state.players.p2, { down: true }) } });
  T8.view.play(downEv, Object.assign({}, v8, { state: both, busy: true }));
  ok(T8.holds.length === 0 && !store.seen('b.soul'), '两人都倒下不讲、不记');

  // 重置后再弹
  store.resetTips();
  const T9 = makeView({ cfg });
  T9.run(core.createBattle(cfg).events, 'p1');
  ok(T9.tip() === 'b.mark', '重置后第一场又从星痕讲起', T9.tip());
  useFallbackDialog(false);
}

/* ========== ⑥ 局内 ========== */
function runTests() {
  store.setTutorStorage(mem());
  store.setTutorEnv({ url: '', webdriver: false });
  const has = (list) => (sel) => (list.includes(sel) ? {} : null);
  const base = { plan: false, solo: true, lan: false, mine: ['p1', 'p2'], cst: true };
  ok(pickRunTip(has(['.sm-chips .sm-chip']), Object.assign({}, base, { screen: 'map', plan: true })).id === 'r.plan', '地图总览 → 推荐路线');
  ok(pickRunTip(has(['.sn.is-reach .hit']), Object.assign({}, base, { screen: 'map' })).id === 'r.voteSolo', '推进视图（单人双控）→ 投票（合成一步）');
  ok(pickRunTip(has(['.sn.is-reach .hit']), Object.assign({}, base, { screen: 'map', solo: false, lan: true, mine: ['p2'] })).id === 'r.vote', '局域网 → 投票');
  const rw = '[data-ts="rewardCol"][data-pid="p1"]';
  ok(pickRunTip(has([`${rw} [data-act="rgift"]:not([data-off])`, '[data-ts="cstChip"]']), Object.assign({}, base, { screen: 'reward' })).id === 'r.gift', '奖励：能送 → 赠予优先于星座');
  ok(pickRunTip(has([`${rw} .rn-slot.is-gift`, `${rw} [data-act="rgift"]:not([data-off])`]), Object.assign({}, base, { screen: 'reward' })).id === 'r.giftRecv', '收到赠予优先');
  ok(pickRunTip(has(['[data-ts="cstChip"]']), Object.assign({}, base, { screen: 'reward' })).id === 'r.cst', '不能送时讲星座徽章');
  ok(pickRunTip(has(['[data-ts="skinDrop"]', `${rw} [data-act="rgift"]:not([data-off])`]), Object.assign({}, base, { screen: 'reward' })).id === 'r.skin', '奖励页掉了星绘卡面：先讲卡面收藏（星绘卡面 2026-11-22）');
  ok(pickRunTip(has(['[data-ts="cstChip"]']), Object.assign({}, base, { screen: 'reward', cst: false })) === null, '星座提醒关了不讲星座');
  ok(pickRunTip(has(['[data-ts="shopShelf"][data-pid="p2"]']), Object.assign({}, base, { screen: 'shop', mine: ['p2'] })).pid === 'p2', '商店：局域网只看本机座位的货架');
  ok(pickRunTip(has(['[data-ts="shopShelf"][data-pid="p2"]']), Object.assign({}, base, { screen: 'shop', mine: ['p1'] })) === null, '搭档的货架不提示');
  store.markSeen('r.plan');
  ok(pickRunTip(has(['.sm-chips .sm-chip']), Object.assign({}, base, { screen: 'map', plan: true })) === null, '弹过的不再弹');
  ok(pickRunTip(has(['.sn.is-reach .hit']), Object.assign({}, base, { screen: 'camp' })) === null, '无关界面不弹');

  // 主流程 §9 首次触发表补齐（玩法系统兼联机岗 2026-11-21）
  const lan2 = Object.assign({}, base, { solo: false, lan: true, mine: ['p2'], me: 'p2' });
  ok(pickRunTip(has(['[data-ts="runBox"]']), Object.assign({}, base, { screen: 'box' })).id === 'r.boxSolo', '共享桌面（单人双控）');
  ok(pickRunTip(has(['[data-ts="runBox"]']), Object.assign({}, lan2, { screen: 'box' })).id === 'r.box', '共享桌面（局域网）');
  ok(pickRunTip(has(['[data-ts="runBox"]']), Object.assign({}, base, { screen: 'box', mineBox: true })) === null, '首局第 0 层各挑各的：不教（局内流程 §1.7）');
  ok(pickRunTip(has(['[data-ts="prioStar"]', '[data-ts="runBox"]']), Object.assign({}, lan2, { screen: 'box' })).id === 'r.clash', '优先星第一次出现：先讲撞车');
  ok(pickRunTip(has(['.sm-pin.ts-p2', '.sn.is-reach .hit']), Object.assign({}, lan2, { screen: 'map', split: true })).id === 'r.split', '局域网地图分歧 → 讲改票窗口与星盘');
  ok(pickRunTip(has(['.sm-pin.ts-p2']), Object.assign({}, lan2, { screen: 'map', split: true, comp: true })).id === 'r.comp', '被补偿的一方：先讲补偿');
  ok(pickRunTip(has(['.sm-pin.ts-p2', '.sn.is-reach .hit']), Object.assign({}, base, { screen: 'map', split: true })).id !== 'r.split', '单人双控没有分歧');
  const rw2 = '[data-ts="rewardCol"][data-pid="p1"]';
  ok(pickRunTip(has([`${rw2} .rn-slot.is-given`, `${rw2} [data-act="rgift"]:not([data-off])`]), Object.assign({}, base, { screen: 'reward' })).id === 'r.giftSent', '自己送出去之后：讲"对方自己决定"');
  ok(pickRunTip(has(['[data-act="camp"][data-arg="p2:watch"]']), Object.assign({}, lan2, { screen: 'camp' })).id === 'r.camp', '营地：讲守夜 / 共修（本机那一栏）');
  ok(pickRunTip(has(['[data-act="camp"][data-arg="p1:watch"]']), Object.assign({}, lan2, { screen: 'camp' })) === null, '营地：搭档那一栏不讲');
  store.markSeen('r.shop');
  ok(pickRunTip(has(['[data-ts="shopCounter"]', '[data-ts="shopShelf"][data-pid="p2"]']), Object.assign({}, lan2, { screen: 'shop' })).id === 'r.counter', '局域网商店：讲柜台的意向 + 优先星');
  ok(pickRunTip(has(['[data-ts="shopCounter"]']), Object.assign({}, base, { screen: 'shop', cst: false })) === null, '单人双控没有柜台意向');
}

await viewTests();
runTests();
if (process.env.SELFCHECK === '1') ok(false, 'SELFCHECK：故意造的失败');
console.log(`${fail ? 'FAIL' : 'PASS'} 新手教学单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
