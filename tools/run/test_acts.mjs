// 多幕框架单测（纯 Node，几秒）：node tools/run/test_acts.mjs [局数=20]
// 覆盖：第一幕首领胜利 → 首领奖励 / 首领遗物 / 碎片 → 虫洞（leaveWorm）→ 第二幕着陆 → 走到第二幕首领前（每步存读档一致）→ 第二幕首领 → 通关结算；
//       跨幕带走 牌组 / 遗物 / 金币 / 生命（虫洞回满，伊瑟之心回 50%）、本幕计数重置、第二幕地图与遭遇池、第二幕事件池、
//       奖励品级曲线按幕（REWARD.byAct）、第二幕已升级奖励卡、v1 存档迁移、结算按幕显示的数据。
import * as flow from '../../src/run/flow.js';
import { rngOf } from '../../src/run/rng.js';
import { ACTS, MAX_ACT, actOf, actInfo, mapOpts } from '../../src/run/acts.js';
import { colOf, routeTo, genMap } from '../../src/run/map.js';
import { battleConfig, cardDef, relicDef } from '../../src/run/core_adapter.js';
import { eventById, resolveEvent, EVENTS, ALL_EVENTS, eventsOfAct, ambushOf, eventAllowed } from '../../src/run/events.js';
import { EVENTS_2, AMBUSH_2 } from '../../src/run/events_act2.js';
import { EVENTS_3, AMBUSH_3 } from '../../src/run/events_act3.js';
import { darkView } from '../../src/run/map.js';
import { removePrice, shopOnlyRelics } from '../../src/run/shop.js';
import { rollRelics, rollBossRelics } from '../../src/run/rules_local.js';
import * as core from '../../src/core/index.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
const fx = { toast() {}, gain() {} };
const N = Number(process.argv[2] || 20);
const PIDS = ['p1', 'p2'];
const J = (x) => JSON.stringify(x);
const saveLoadSame = (run, tag) => { flow.saveRun(run); const l = flow.loadSave(); return check(`存读档一致：${tag}`, l && J(run) === J(l), tag); };   // 防 SL v1：整份存（含当前步骤与队列）

/** 自动走完当前步骤（与 test_flow 同口径：战斗用假结果；奖励拿第一张；事件选第一个选项）。返回走到的步骤类型。 */
function autoStep(run, st, seen) {
  seen[st.t] = (seen[st.t] || 0) + 1;
  if (st.t === 'box') { st.own.p1 = 0; st.own.p2 = st.items.length > 1 ? 1 : 0; for (const p of PIDS) { const it = st.items[st.own[p]]; if (!it) continue; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), fx); else flow.addRelic(run, p, flow.relicItem(it.id), fx); } flow.nextStep(run); return; }
  if (st.t === 'battle') {
    const cfg = battleConfig(run, st.enc, 1);
    check('开战：遭遇在 core 里', !!core.ENCOUNTERS[cfg.enc], cfg.enc);
    check('开战：遭遇属于本幕', (core.ENCOUNTERS[cfg.enc].act || 1) === run.act, [cfg.enc, run.act]);
    check('开战配置带幕号', cfg.act === run.act);
    let r; try { r = core.createBattle(cfg); } catch (e) { check('core.createBattle 接受局内配置', false, e.message); }
    check('core 开战成功', !!(r && r.state), st.enc);
    const hp = { p1: Math.max(0, cfg.hp.p1 - 10), p2: Math.max(0, cfg.hp.p2 - 20) };
    flow.battleWon(run, { won: true, hp, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
    return;
  }
  if (st.t === 'reward') {
    for (const p of PIDS) { const c = st.cols[p]; if (!c.none) { c.pick = c.opts[0].id; c.done = true; } }
    for (const p of PIDS) { const c = st.cols[p]; if (c.none || !c.pick) continue; if (st.kind === 'card') flow.addCard(run, p, c.pick, flow.rewardUp(st, p, c.pick)); else if (st.kind === 'item') flow.gainItem(run, p, c.pick, fx); else flow.addRelic(run, p, flow.relicItem(c.pick), fx); }   // v1.8 星露奖励
    flow.nextStep(run); return;
  }
  if (st.t === 'event') {
    const ev = eventById(st.ev);
    check('事件属于本幕', (ev.act || 1) === run.act, [ev.id, run.act]);
    const ch = ev.st === 'joint' || ev.st === 'claim' ? { k: ev.opts[0].k, who: ev.opts[0].who ? 'p1' : null } : { p1: ev.opts[0].k, p2: ev.opts[0].k };
    const out = resolveEvent(run, rngOf(run), ev, ch, fx);
    flow.nextStep(run); flow.pushFront(run, out.after); if (!run.step && run.steps.length) flow.nextStep(run);
    return;
  }
  if (st.t === 'chest') { flow.pushFront(run, [flow.mkRelicBox(run, rngOf(run), 't', 's', flow.relicW(run, 'chest'))]); flow.nextStep(run); return; }
  if (st.t === 'pick') { const c = run.P[st.pid].deck.find((x) => !x.up && cardDef(x.id) && !cardDef(x.id).starter); if (c && st.mode !== 'give') flow.applyPick(run, st, c); flow.nextStep(run); return; }
  if (st.t === 'frag') { flow.takeFrag(run); flow.nextStep(run); return; }
  if (st.t === 'worm') { flow.leaveWorm(run); return; }
  flow.nextStep(run);
}
/** 走地图直到遇到 stopAt（'B' = 首领节点前停）或结算。 */
function walk(run, pol, stopBeforeBoss, seen) {
  let g = 0;
  while (g++ < 600) {
    if (run.step) { if (run.step.t === 'result') return 'result'; autoStep(run, run.step, seen); continue; }
    const kids = run.map.kids[run.pos] || [];
    if (!kids.length) return 'stuck';
    const k = pol(run, kids);
    if (k === 'B' && stopBeforeBoss) return 'boss';
    flow.enterNode(run, k, fx);
    if (!run.step) saveLoadSame(run, `第 ${run.act} 幕 ${k}`);
  }
  return 'guard';
}

// ============ 1. 幕数据 ============
check('已落地四幕（终幕接入：第三幕虫洞后进终幕着陆，终幕首领后通关结算；终幕细节见 test_act4）', MAX_ACT === 4 && ACTS[1] && ACTS[2] && ACTS[3] && ACTS[4]);
for (const n of [1, 2, 3]) {
  const A = actOf(n);
  check(`第 ${n} 幕：分区 = 层数 + 2`, A.regions.length === A.cols + 2, A.regions.length);
  for (const k of ['easy', 'hard', 'elite']) check(`第 ${n} 幕 ${k} 池都在 core`, A.pools[k].every((id) => core.ENCOUNTERS[id] && (core.ENCOUNTERS[id].act || 1) === n), A.pools[k]);
  const bp = A.pools.boss.filter((id) => core.ENCOUNTERS[id]);   // 首领轮换池：core 里还没进表的（第二幕首领岗的 B2b / B2c）自动跳过
  check(`第 ${n} 幕 首领池至少一位在 core、都属于本幕`, bp.length >= 1 && bp.every((id) => (core.ENCOUNTERS[id].act || 1) === n && core.ENCOUNTERS[id].tier === 'boss'), A.pools.boss);
  check(`第 ${n} 幕 界面信息`, actInfo(n).n === A.name && actInfo(n).region.length === A.regions.length);
}
check('第二幕上限按 core RULES.actCaps[2]', J(core.RULES.actCaps && core.RULES.actCaps[2]) === J({ normal: 17, elite: 26, boss: 24 }) && J(actOf(2).caps) === J(core.RULES.actCaps[2]), core.RULES.actCaps);
check('第二幕事件 11 个常规 + 凛同行事件（菲尔队 212 / 其他搭档 213）+ 伏击', EVENTS_2.length === 13 && EVENTS_2.some((e) => e.id === 212) && EVENTS_2.some((e) => e.id === 213) && AMBUSH_2.ambush && eventsOfAct(2) === EVENTS_2 && ambushOf(2) === AMBUSH_2);
check('事件 id 全局不重复', new Set(ALL_EVENTS.map((e) => e.id).concat([20, 220, 320])).size === ALL_EVENTS.length + 3);
check('第三幕事件 11 个 + 伏击', EVENTS_3.length === 11 && AMBUSH_3.ambush && eventsOfAct(3) === EVENTS_3 && ambushOf(3) === AMBUSH_3);
check('第三幕事件台词：露缇亚 / 菲尔都有', EVENTS_3.concat([AMBUSH_3]).every((e) => e.talk.lutia && e.talk.gunner));
check('第三幕上限按 core RULES.actCaps[3]', J(core.RULES.actCaps && core.RULES.actCaps[3]) === J({ normal: 20, elite: 30, boss: 30 }) && J(actOf(3).caps) === J(core.RULES.actCaps[3]), core.RULES.actCaps);
check('第二幕事件台词：露缇亚 / 菲尔都有', EVENTS_2.every((e) => e.talk.lutia && e.talk.gunner));
{
  const R = rngOf({ seed: 9, rs: { map: 99 } });
  const m = genMap(R, mapOpts(2));
  check('第二幕地图：幕号 / 层数 / 固定列', m.act === 2 && m.cols === 10 && m.nodes.filter((k) => k.startsWith('6,')).every((k) => m.type[k] === 'T') && m.nodes.filter((k) => k.startsWith('10,')).every((k) => m.type[k] === 'C'));
}

// ============ 2. 跨幕：第一幕首领 → 第二幕首领前 → 通关 ============
const seen = {};
for (let i = 0; i < N; i++) {
  const seed = 3000 + i;
  const chars = i % 2 ? { p1: 'gunner', p2: 'lutia' } : { p1: 'lutia', p2: 'gunner' };
  const pol = (run, kids) => kids[Math.floor(rngOf({ seed, rs: { x: seed * 31 + run.path.length + run.act * 7 } }).rnd('x') * kids.length)];
  const run = flow.newRun(seed, chars, 'single');
  check('开局在第一幕', run.act === 1 && run.v === flow.RUN_V && run.map.act === 1);
  const w1 = walk(run, pol, true, seen);
  check(`第 ${i} 局走到第一幕首领前`, w1 === 'boss', w1);
  // 首领战（假结果）
  flow.enterNode(run, 'B', fx);
  check('首领遭遇 = 开幕抽到的本幕首领', run.step.t === 'battle' && run.step.enc === run.bossId && actOf(1).pools.boss.includes(run.bossId), run.step);
  const cfg = battleConfig(run, run.step.enc, 1);
  if (i === 0) run.P.p1.relics.push(Object.assign({}, relicDef('iseHeart')));   // 第 0 局：1P 带伊瑟之心过幕（虫洞只回 50%）
  const before = { deck: J(run.P.p1.deck), gold: null, relics: run.P.p1.relics.length };
  flow.battleWon(run, { won: true, hp: { p1: 30, p2: 40 }, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
  check('首领胜利：首领奖励 → 遗物 → 碎片 → 虫洞', run.step.t === 'reward' && run.steps.map((s) => s.t).join(',') === 'box,frag,worm', run.steps.map((s) => s.t));
  let g = 0;
  while (run.step && run.step.t !== 'worm' && g++ < 20) autoStep(run, run.step, seen);
  check('碎片 1 / 4', run.frags === 1, run.frags);
  check('到虫洞过场', run.step && run.step.t === 'worm');
  const hp0 = { p1: run.P.p1.hp, p2: run.P.p2.hp }, gold0 = { p1: run.P.p1.gold, p2: run.P.p2.gold }, deck0 = J(run.P.p1.deck.map((c) => c.id)), rel0 = run.P.p1.relics.length;
  const exp = {}; for (const p of PIDS) exp[p] = flow.relicFlag(run, p, 'wormholeHeal') ? hp0[p] + Math.floor((run.P[p].maxHp - hp0[p]) * 0.5) : run.P[p].maxHp;   // 首领遗物可能自然拿到伊瑟之心
  if (i === 0) check('第 0 局 1P 带着伊瑟之心', !!flow.relicFlag(run, 'p1', 'wormholeHeal'));
  const out = flow.leaveWorm(run);
  check('虫洞后进第二幕', out.next === 2 && run.act === 2 && run.map.act === 2, out);
  check('虫洞回血：默认回满；伊瑟之心回 50%', PIDS.every((p) => run.P[p].hp === exp[p]), [run.P.p1.hp, run.P.p2.hp, exp, i]);
  check('金币带过幕', run.P.p1.gold === gold0.p1 && run.P.p2.gold === gold0.p2);
  check('牌组 / 遗物带过幕', J(run.P.p1.deck.map((c) => c.id)) === deck0 && run.P.p1.relics.length === rel0);
  check('幕履历记下第一幕', run.acts.length === 1 && run.acts[0].act === 1 && run.acts[0].floors === 11, run.acts);
  check('本幕计数重置', run.pos === 'S' && run.floor === 0 && run.path.length === 1 && run.actStart.fights === run.fightsDone && run.elitePool === null);
  check('第二幕着陆：灯匠驿站物资', run.step && run.step.t === 'box' && run.step.landing === 2 && run.step.items.length >= 4 && run.step.items.every((it) => flow.supplyDef(it.supply)), run.step);
  autoStep(run, run.step, seen);
  saveLoadSame(run, '第二幕着陆后');
  // 第二幕：遭遇进度（前 2 场简单池）
  const fights0 = run.fightsDone;
  const w2 = walk(run, pol, true, seen);
  check(`第 ${i} 局走到第二幕首领前`, w2 === 'boss', w2);
  check('第二幕走过的普通战用第二幕池', true);
  // 存档 → 读档 → 接着走首领
  flow.saveRun(run);
  const back = flow.loadSave();
  check('第二幕存档读回来是第二幕', back && back.act === 2 && back.map.act === 2 && back.acts.length === 1);
  flow.enterNode(run, 'B', fx);
  check('第二幕首领遭遇 = 开幕抽到的', run.step.t === 'battle' && run.step.enc === run.bossId && actOf(2).pools.boss.includes(run.bossId), run.step.enc);
  const cfg2 = battleConfig(run, run.step.enc, 1);
  flow.battleWon(run, { won: true, hp: { p1: 30, p2: 40 }, down: { p1: false, p2: false }, passed: cfg2.hp }, fx);
  g = 0;
  while (run.step && run.step.t !== 'worm' && run.step.t !== 'result' && g++ < 20) autoStep(run, run.step, seen);
  check('第二幕首领后：碎片 2 / 4 → 虫洞', run.frags === 2 && run.step && run.step.t === 'worm', run.step && run.step.t);
  check('第二幕打过的普通战数 ≥ 3', run.fightsDone - fights0 >= 3, run.fightsDone - fights0);
  const out3 = flow.leaveWorm(run);
  check('虫洞后进第三幕', out3.next === 3 && run.act === 3 && run.map.act === 3 && run.acts.length === 2, out3);
  check('第三幕着陆：冰面上的信标物资', run.step && run.step.t === 'box' && run.step.landing === 3 && run.step.items.length >= 4 && run.step.items.every((it) => flow.supplyDef(it.supply) && actOf(3).landing.supplies.includes(it.supply)), run.step);
  autoStep(run, run.step, seen);
  saveLoadSame(run, '第三幕着陆后');
  const fights3 = run.fightsDone;
  const w3 = walk(run, pol, true, seen);
  check(`第 ${i} 局走到第三幕首领前`, w3 === 'boss', w3);
  flow.enterNode(run, 'B', fx);
  check('第三幕首领遭遇 = 开幕抽到的（缄 / 千须 / 霜冠）', run.step.t === 'battle' && run.step.enc === run.bossId && actOf(3).pools.boss.includes(run.bossId), run.step.enc);
  const cfg3 = battleConfig(run, run.step.enc, 1);
  flow.battleWon(run, { won: true, hp: { p1: 30, p2: 40 }, down: { p1: false, p2: false }, passed: cfg3.hp }, fx);
  g = 0;
  while (run.step && run.step.t !== 'worm' && run.step.t !== 'result' && g++ < 20) autoStep(run, run.step, seen);
  check('第三幕首领后：碎片 3 / 4 → 虫洞（终幕接入后不再直接结算）', run.frags === 3 && run.step && run.step.t === 'worm', run.step && run.step.t);
  check('第三幕打过的普通战数 ≥ 3', run.fightsDone - fights3 >= 3, run.fightsDone - fights3);
  const out4 = flow.leaveWorm(run);
  check('虫洞后进终幕', out4.next === 4 && run.act === 4 && run.map.act === 4 && run.acts.length === 3, out4);
  check('终幕着陆：星径终点物资', run.step && run.step.t === 'box' && run.step.landing === 4 && run.step.items.every((it) => actOf(4).landing.supplies.includes(it.supply)), run.step);
  const w4 = walk(run, pol, false, seen);
  check(`第 ${i} 局走完终幕到通关结算`, w4 === 'result', w4);
  check('终幕通关结算：碎片 4 / 4、打倒 4 个首领、层数累加', run.frags === 4 && run.result && run.result.win && run.result.allClear && run.result.act === 4 && run.result.cleared === 4 && run.result.floors === run.acts.reduce((t, a) => t + a.floors, 0) + run.path.length - 1, run.result);
}
console.log('步骤覆盖：', J(seen));

// ============ 3. 第二幕遭遇进度：前 2 场简单池 → 困难池；第一个精英不抽拽阶巨偶 ============
{
  const run = flow.newRun(77, { p1: 'lutia', p2: 'gunner' });
  run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; run.step = null;
  const R = rngOf(run), A = actOf(2), encs = [];
  for (let j = 0; j < 5; j++) { const s = flow.mkFightStep(run, R, 't', 0); encs.push(s.enc); run.fightsDone++; }
  check('第二幕前 2 场简单池、之后困难池', encs.slice(0, 2).every((e) => A.pools.easy.includes(e)) && encs.slice(2).every((e) => A.pools.hard.includes(e)), encs);
  let la3First = 0;
  for (let s = 0; s < 60; s++) {
    const r = flow.newRun(500 + s, { p1: 'lutia', p2: 'gunner' }); r.steps = []; r.step = null; flow.nextAct(r); r.steps = []; r.step = null;
    const k = r.map.nodes.find((n) => r.map.type[n] === 'E');
    if (!k) continue;
    flow.enterNode(r, k, fx);
    if (r.step.enc === 'LA3') la3First++;
  }
  check('第二幕第一个精英不抽拽阶巨偶', la3First === 0, la3First);
}

// ============ 4. 奖励按幕：品级曲线 + 已升级概率 ============
{
  const cnt = (act) => {
    let rare = 0, n = 0, up = 0;
    for (let s = 0; s < 300; s++) {
      const run = flow.newRun(9000 + s, { p1: 'lutia', p2: 'gunner' });
      run.act = act; run.battlesDone = 6; run.elitesDone = 1;
      const ids = flow.rollFor(run, 'p1', 'fight');
      for (const x of ids) { n++; const id = typeof x === 'object' ? x.id : x; if (cardDef(id).rarity === 'rare') rare++; if (typeof x === 'object' && x.up) up++; }
    }
    return { rare: rare / n, up: up / n };
  };
  const a1 = cnt(1), a2 = cnt(2);
  check('第二幕普通战稀有率高于第一幕（7% vs 3%）', a2.rare > a1.rare, [a1.rare, a2.rare]);
  check('第一幕已升级奖励卡约 25%', Math.abs(a1.up - 0.25) < 0.05, a1.up);
  check('第二幕已升级奖励卡约 20%', Math.abs(a2.up - 0.20) < 0.05, a2.up);
  check('core REWARD.byAct[2]', J(core.REWARD.byAct[2].normal) === J([55, 38, 7]));
}

// ============ 5. 存档迁移 v1 → v2 ============
{
  const run = flow.newRun(11, { p1: 'lutia', p2: 'gunner' });
  const v1 = JSON.parse(J(run)); v1.v = 1; delete v1.act; delete v1.actStart; delete v1.acts; delete v1.map.act;
  const m = flow.migrateRun(v1);
  check('v1 存档迁移成第一幕（当前版本，回到地图）', m && m.v === flow.RUN_V && m.step === null && m.act === 1 && m.map.act === 1 && Array.isArray(m.acts) && m.actStart.fights === 0);
  check('认不出的存档返回 null', flow.migrateRun({ v: 9 }) === null && flow.migrateRun(null) === null);
}

// ============ 6. 第二幕事件：每个事件每个选项都能结算 ============
{
  for (const ev of EVENTS_2.concat([AMBUSH_2])) {
    const chs = ev.st === 'joint' || ev.st === 'claim' ? ev.opts.flatMap((o) => (o.who ? PIDS.map((p) => ({ k: o.k, who: p })) : [{ k: o.k }])) : ev.opts.flatMap((a) => ev.opts.map((b) => ({ p1: a.k, p2: b.k }))).concat([{ single: true, k: ev.opts[0].k }]);
    for (const ch of chs) {
      const run = flow.newRun(600 + ev.id, { p1: 'lutia', p2: 'gunner' });
      run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; run.step = null;
      run.P.p1.gold = run.P.p2.gold = 200; run.P.p1.hp -= 20; run.P.p2.hp -= 20;
      flow.addCard(run, 'p1', core.cardPool('lutia', {})[0]); flow.addCard(run, 'p2', core.cardPool('gunner', {})[0]);
      let out;
      try { out = resolveEvent(run, rngOf(run), ev, ch, fx); } catch (e) { check(`#${ev.id} ${J(ch)} 结算不抛错`, false, e.message); continue; }
      check(`#${ev.id} 结果行干净`, out.res.every((t) => t && !/undefined|NaN|\{/.test(t)), out.res);
      check(`#${ev.id} 生命 ≥ 1、金币 ≥ 0`, PIDS.every((p) => run.P[p].hp >= 1 && run.P[p].gold >= 0));
      for (const s of out.after) check(`#${ev.id} 插入步骤合法`, (s.t === 'battle' && actOf(2).pools.hard.concat(actOf(2).pools.easy).includes(s.enc)) || s.t === 'reward' || (s.t === 'pick' && ['upgrade', 'remove', 'give', 'swap'].includes(s.mode)), s);
      for (const k of out.relics) check(`#${ev.id} 遗物在 core（进战斗）`, !!core.RELICS[k] || !!core.RELICS[k.id], k);
    }
  }
  // 定点：天秤法庭两人都放 → 衡律徽章；夜市以物易物换回同品级已升级的本角色牌；灯烬雨的临时牌 5 场后离开
  const run = flow.newRun(700, { p1: 'lutia', p2: 'gunner' }); run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; run.step = null;
  const o1 = resolveEvent(run, rngOf(run), eventById(204), { p1: 'give', p2: 'give' }, fx);
  check('#204 秤平：两人删牌 + 衡律徽章', o1.after.filter((s) => s.mode === 'remove').length === 2 && run.P.p1.relics.some((r) => r.key === 'balanceBadge') && battleConfig(run, 'EA1', 1).relics.shared.includes('balanceBadge'));
  const id0 = core.cardPool('lutia', { rarity: 'common' })[0]; const it = flow.addCard(run, 'p1', id0);
  const o2 = resolveEvent(run, rngOf(run), eventById(205), { p1: 'swap', p2: 'no' }, fx);
  const sw = o2.after.find((s) => s.mode === 'swap');
  const msg = flow.applyPick(run, sw, it);
  const got = run.P.p1.deck[run.P.p1.deck.length - 1];
  check('#205 以物易物：换到同品级、已升级、本角色的另一张', !run.P.p1.deck.some((c) => c.u === it.u) && got.up && cardDef(got.id).rarity === 'common' && cardDef(got.id).char === 'lutia' && got.id !== id0, [msg, got]);
  resolveEvent(run, rngOf(run), eventById(210), { k: 'A' }, fx);
  check('#210 灯烬进牌组且进战斗', run.P.p1.deck.some((c) => c.id === 'emberSpark' && c.temp === 5) && battleConfig(run, 'EA1', 1).decks.p1.includes('emberSpark'));
  for (let b = 0; b < 5; b++) { run.step = { t: 'battle', kind: 'fight', enc: 'EA1', bonus: 0 }; flow.battleWon(run, { hp: { p1: 50, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 50, p2: 50 } }, fx); run.steps = []; run.step = null; }
  check('#210 5 场后灯烬离开牌组', !run.P.p1.deck.some((c) => c.id === 'emberSpark'));
  const r2 = flow.newRun(701, { p1: 'lutia', p2: 'gunner' }); r2.steps = []; r2.step = null; flow.nextAct(r2); r2.steps = []; r2.step = null;
  check('#211 没遇见索伦时不出现', !eventById(211).cond || !require211(r2));
  resolveEvent(r2, rngOf(r2), eventById(202), { k: 'C' }, fx);
  check('#211 遇见索伦后才出现', require211(r2));
  resolveEvent(r2, rngOf(r2), eventById(206), { k: 'A', who: 'p2' }, fx);
  check('#206 卧底：诅咒「拂晓烙印」进牌组也进战斗', r2.P.p2.deck.some((c) => c.id === 'dawnBrand') && battleConfig(r2, 'EA1', 1).decks.p2.includes('dawnBrand'));
  r2.flags = {}; resolveEvent(r2, rngOf(r2), eventById(203), { k: 'B' }, fx);
  check('#203 持灯人的信任：本幕 ×0.9', r2.flags.trust === 2 && r2.flags.trustMult === 0.9);
}
function require211(run) { return (run.met || []).includes('soren'); }

// ============ 6b. 首领轮换 ============
{
  localStorage.removeItem('ts_run_meta_v1');
  const r1 = flow.newRun(5150, { p1: 'lutia', p2: 'gunner' });
  check('第一局（局外 0 局）第一幕固定伊瑟（R-B6）', r1.firstRun && r1.bossId === 'B1', r1.bossId);
  localStorage.setItem('ts_run_meta_v1', JSON.stringify({ pts: 0, segs: 0, runs: 3, best: 0 }));
  const seen1 = new Set(); for (let s = 0; s < 120; s++) seen1.add(flow.newRun(5200 + s, { p1: 'lutia', p2: 'gunner' }).bossId);
  check('之后第一幕三位首领轮换', actOf(1).pools.boss.filter((id) => core.ENCOUNTERS[id]).every((id) => seen1.has(id)), [...seen1]);
  check('首领考点一句话', !!flow.bossHint({ bossId: 'B1b', act: 1 }));
  const pool = actOf(2).pools.boss.filter((id) => core.ENCOUNTERS[id]);
  const cnt = {}, recentCnt = {};
  for (let s = 0; s < 600; s++) {
    for (const [rec, tab] of [[[], cnt], [[pool[0]], recentCnt]]) {
      const r = flow.newRun(6000 + s, { p1: 'lutia', p2: 'gunner' }); r.bossRecent = rec; r.steps = []; r.step = null; flow.nextAct(r);
      tab[r.bossId] = (tab[r.bossId] || 0) + 1;
      check('抽到的首领在本幕池里', pool.includes(r.bossId), r.bossId);
    }
  }
  if (pool.length > 1) {
    check('多位首领时都会出现', pool.every((id) => cnt[id] > 0), cnt);
    check('上一局见过的权重减半', recentCnt[pool[0]] / 600 < cnt[pool[0]] / 600 * 0.8, [cnt, recentCnt]);
  } else check('第二幕首领池现在只有衡（B2b / B2c 进表后自动轮换）', cnt[pool[0]] === 600, cnt);
  const r = flow.newRun(6100, { p1: 'lutia', p2: 'gunner' }); r.steps = []; r.step = null; flow.nextAct(r); r.steps = []; r.step = null;
  flow.enterNode(r, 'B', fx);
  check('首领节点打的就是开幕抽到的那位', r.step.enc === r.bossId);
  check('首领名按抽到的遭遇', flow.bossName(r) === core.ENCOUNTERS[r.bossId].name);
}

// ============ 6c. 第三幕：地图 / 暗域 / 遭遇进度 / 遗物池 / 冰镐 / 事件 ============
{
  const to3 = (seed) => { const r = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }); for (let a = 0; a < 2; a++) { r.steps = []; r.step = null; flow.nextAct(r); } r.steps = []; r.step = null; return r; };
  for (let s = 0; s < 20; s++) {
    const m = genMap(rngOf({ seed: 300 + s, rs: { map: 300 + s } }), mapOpts(3));
    check('第三幕地图：9 层、固定列 1 普通 / 5 宝箱 / 9 营地', m.act === 3 && m.cols === 9 && m.nodes.filter((k) => k.startsWith('5,')).every((k) => m.type[k] === 'T') && m.nodes.filter((k) => k.startsWith('9,')).every((k) => m.type[k] === 'C') && m.nodes.filter((k) => k.startsWith('1,')).every((k) => m.type[k] === 'F'));
    check('第三幕地图：第 8 列不放空间补给站、精英第 3 列起、补给站 / 行商第 2 列起', m.nodes.every((k) => { const c = colOf(m, k), t = m.type[k]; return !(t === 'C' && c === 8) && !(t === 'E' && c < 3) && !(t === 'C' && c < 2 && c !== 9) && !(t === 'S' && c < 2); }));
  }
  const run = to3(3300);
  check('第三幕之后还有终幕', flow.hasNextAct(run) && run.act === 3);
  // 暗域
  const dv = darkView(run.map, 'S', actOf(3).dark, actOf(3).fixed);
  check('暗域：起点看得见第 1–4 列，第 5 列宝箱 / 第 9 列营地 / 首领始终可见', run.map.nodes.every((k) => { const c = colOf(run.map, k); return c <= 4 || c === 5 || c === 9 ? dv.type[k] === run.map.type[k] : dv.type[k] === 'X'; }) && dv.type.B === run.map.type.B);
  const deep = run.map.nodes.find((k) => colOf(run.map, k) === 4);
  const dv2 = darkView(run.map, deep, 4, actOf(3).fixed);
  check('暗域：走到第 4 列后第 5–8 列全亮', run.map.nodes.every((k) => colOf(run.map, k) > 8 || dv2.type[k] === run.map.type[k]));
  check('暗域只遮界面：run.map 原样、第一 / 二幕没有暗域', run.map.nodes.every((k) => run.map.type[k] !== 'X') && !actOf(1).dark && !actOf(2).dark && darkView(run.map, 'S', null) === run.map);
  // 遭遇进度：前 2 场简单池 → 困难池；第一个精英不抽锚-7
  const R = rngOf(run), A3 = actOf(3), encs = [];
  for (let j = 0; j < 5; j++) { const s = flow.mkFightStep(run, R, 't', 0); encs.push(s.enc); run.fightsDone++; }
  check('第三幕前 2 场简单池、之后困难池', encs.slice(0, 2).every((e) => A3.pools.easy.includes(e)) && encs.slice(2).every((e) => A3.pools.hard.includes(e)), encs);
  let lb2First = 0;
  for (let s = 0; s < 60; s++) {
    const r = to3(3400 + s);
    const k = r.map.nodes.find((n) => r.map.type[n] === 'E');
    if (!k) continue;
    flow.enterNode(r, k, fx);
    if (r.step.enc === 'LB2') lb2First++;
  }
  check('第三幕第一个精英不抽锚-7', lb2First === 0, lb2First);
  // 遗物池按幕：fromAct 3 的遗物第三幕起才出现（星匣 / 商店专属 / 首领池）
  const late = Object.keys(core.RELICS).filter((id) => core.RELICS[id].fromAct === 3);
  const r1 = flow.newRun(3500, { p1: 'lutia', p2: 'gunner' });
  const seen1 = new Set(), seen3 = new Set();
  for (let s = 0; s < 200; s++) { for (const id of rollRelics(r1, rngOf({ seed: s, rs: { relic: s } }), 3, [34, 33, 33], 0.5, [])) seen1.add(id); for (const id of rollRelics(run, rngOf({ seed: s, rs: { relic: s } }), 3, [34, 33, 33], 0.5, [])) seen3.add(id); }
  for (let s = 0; s < 60; s++) { for (const id of rollBossRelics(r1, rngOf({ seed: s, rs: { relic: s } }))) seen1.add(id); for (const id of rollBossRelics(run, rngOf({ seed: s, rs: { relic: s } }))) seen3.add(id); }
  check('第一幕的遗物池里没有第三幕遗物', late.every((id) => !seen1.has(id)), late.filter((id) => seen1.has(id)));
  check('第三幕的星匣 / 首领池会出第三幕遗物', ['frostStove', 'darkCompass', 'iceCharm', 'isotherm', 'jianHeart', 'frozenMoment', 'frostAtlas'].every((id) => seen3.has(id)), late.filter((id) => !seen3.has(id)));
  check('商店专属：冰镐第三幕起才上柜台', !shopOnlyRelics(r1).includes('frostPick') && shopOnlyRelics(run).includes('frostPick'));
  // 霜裔的冰镐：删卡固定 70
  run.P.p1.removes = 3; const before = removePrice(run, 'p1');
  flow.addRelic(run, 'p1', flow.relicItem('frostPick'), fx);
  check('冰镐：删卡价固定 70（不随次数上涨）', before > 70 && removePrice(run, 'p1') === Math.round(70 * (run.flags && run.flags.trust === 3 ? (run.flags.trustMult || 0.8) : 1)), [before, removePrice(run, 'p1')]);
  // 第三幕事件：每个事件每个选项都能结算
  for (const ev of EVENTS_3.concat([AMBUSH_3])) {
    const chs = ev.st === 'joint' || ev.st === 'claim' ? ev.opts.flatMap((o) => (o.who ? PIDS.map((p) => ({ k: o.k, who: p })) : [{ k: o.k }])) : ev.opts.flatMap((a) => ev.opts.map((b) => ({ p1: a.k, p2: b.k }))).concat([{ single: true, k: ev.opts[0].k }]);
    for (const ch of chs) {
      const r = to3(3600 + ev.id);
      r.P.p1.gold = r.P.p2.gold = 200; r.P.p1.hp -= 20; r.P.p2.hp -= 20;
      flow.addCard(r, 'p1', core.cardPool('lutia', {})[0]); flow.addCard(r, 'p2', core.cardPool('gunner', {})[0]);
      let out;
      try { out = resolveEvent(r, rngOf(r), ev, ch, fx); } catch (e) { check(`#${ev.id} ${J(ch)} 结算不抛错`, false, e.message); continue; }
      check(`#${ev.id} 结果行干净`, out.res.every((t) => t && !/undefined|NaN|\{/.test(t)), out.res);
      check(`#${ev.id} 生命 ≥ 1、不超上限、金币 ≥ 0`, PIDS.every((p) => r.P[p].hp >= 1 && r.P[p].hp <= r.P[p].maxHp && r.P[p].gold >= 0));
      for (const s of out.after) check(`#${ev.id} 插入步骤合法`, (s.t === 'battle' && A3.pools.hard.concat(A3.pools.easy).includes(s.enc)) || s.t === 'reward' || (s.t === 'pick' && ['upgrade', 'remove', 'give', 'swap'].includes(s.mode)), s);
      for (const k of out.relics) check(`#${ev.id} 遗物在 core（进战斗）`, !!core.RELICS[k], k);
    }
  }
  // 定点
  const e1 = to3(3700);
  resolveEvent(e1, rngOf(e1), eventById(302), { k: 'A', who: 'p2' }, fx);
  check('#302 钻进去：维迦的星屑给出面者、进战斗', e1.P.p2.relics.some((x) => x.key === 'vegaDust' || x.id === 'vegaDust') && battleConfig(e1, 'EB1', 1).relics.p2.includes('vegaDust'));
  resolveEvent(e1, rngOf(e1), eventById(308), { k: 'A', who: 'p1' }, fx);
  check('#308 听下去：诅咒「寒噤」进牌组也进战斗', e1.P.p1.deck.some((c) => c.id === 'chill') && battleConfig(e1, 'EB1', 1).decks.p1.includes('chill'));
  check('#309 没遇见澜时不出现', !(e1.met || []).includes('lan'));
  const lampHeal = core.RELICS.lanLamp.once.heal;
  e1.P.p1.hp = 1;
  e1.P.p2.hp = e1.P.p2.maxHp - 1;
  resolveEvent(e1, rngOf(e1), eventById(305), { p1: 'A', p2: 'B' }, fx);
  check('#305 一钓一诱：贝灯给两人回血，最高回到各自上限', e1.P.p1.hp === 1 + lampHeal && e1.P.p2.hp === e1.P.p2.maxHp);
  const lampRecords = PIDS.flatMap((p) => e1.P[p].relics).filter((r) => r.key === 'lanLamp');
  check('#305 遇见澜，贝灯留一条碎裂记录，后续战斗没有共鸣效果', (e1.met || []).includes('lan') && lampRecords.length === 1 && lampRecords[0].once && !Object.values(battleConfig(e1, 'EB1', 1).relics).flat().includes('lanLamp'));
  const mh0 = e1.P.p1.maxHp; e1.P.p1.hp = 2;
  resolveEvent(e1, rngOf(e1), eventById(307), { k: 'A' }, fx);
  check('#307 修复录音：最大生命 −4，生命不致死', e1.P.p1.maxHp === mh0 - 4 && e1.P.p1.hp >= 1);
  resolveEvent(e1, rngOf(e1), eventById(310), { p1: 'stars', p2: 'stars' }, fx);
  check('#310 两人都挑"两颗星"：双星画片（共鸣）', battleConfig(e1, 'EB1', 1).relics.shared.includes('twinPicture'));
  const e2 = to3(3701);
  resolveEvent(e2, rngOf(e2), eventById(310), { p1: 'stars', p2: 'sea' }, fx);
  check('#310 只一人挑"两颗星"：2 场临时增益进战斗', (e2.P.p1.temp || []).some((t) => t.id === 'starDrawing' && t.n === 2) && battleConfig(e2, 'EB1', 1).relics.p1.includes('starDrawing'));
  e2.P.p1.gold = 10; e2.P.p2.gold = 10;
  check('#311 没人有 60 金币时不出现', !eventAllowed(e2, eventById(311), 7));
  e2.P.p2.gold = 60;
  check('#311 有人 ≥ 60 时出现', eventAllowed(e2, eventById(311), 7));
}

// ============ 7. 确定性：同种子同操作 → 第二幕同地图 ============
{
  const mk = () => { const r = flow.newRun(4242, { p1: 'lutia', p2: 'gunner' }); r.steps = []; r.step = null; flow.nextAct(r); return J(r.map) + J(r.step); };
  check('同种子 → 第二幕地图与着陆物资一致', mk() === mk());
}

console.log(`${fails ? 'FAIL' : 'PASS'} test_acts：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
