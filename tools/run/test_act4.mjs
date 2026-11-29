// 终幕流程单测（纯 Node，几秒）：node tools/run/test_act4.mjs [局数=12]
// 覆盖：ACTS[4]（单线 4 层 + 首领、守关池、回响事件、着陆物资、星匣 / 已升级）；单线地图不耗随机数；第三幕虫洞 → 终幕着陆（星径终点）；
//       开幕抽守关首领（run.guardId，地图预告）；进 ①②④ 层前的回响事件（≤ 3 个、条件 / 权重 / 不重复）；守关首领战（kind 'guard'）→ 星匣 + 卡牌（0 / 50 / 50）；
//       门前营地（篝火）→ 经纬（三段）→ 不发奖励 → 碎片 4 / 4 → 虫洞 → 通关结算（allClear）；剧情门（着陆 / 营地① / 商店 / 守关 / 篝火 / 首领前 / 首领后 / 结局投票）；
//       11 个回响事件每个选项都能结算；终幕的遗物 / 临时增益 / 奖励口径在 core 里存在；每步存读档一致；终幕开战配置（echo = 第一幕首领）。
import * as flow from '../../src/run/flow.js';
import { rngOf } from '../../src/run/rng.js';
import { ACTS, MAX_ACT, actOf, mapOpts } from '../../src/run/acts.js';
import { genMap, colOf } from '../../src/run/map.js';
import { battleConfig, cardDef, relicDef } from '../../src/run/core_adapter.js';
import { eventById, resolveEvent, eventsOfAct, eventAllowed, pickEcho, ALL_EVENTS } from '../../src/run/events.js';
import { EVENTS_4 } from '../../src/run/events_act4.js';
import { guardOf, isFinalAct } from '../../src/run/finale.js';
import { gateId, beatOf, initStory, guardKey } from '../../src/story/gate.js';
import { applyRunCmd } from '../../src/run/commands.js';
import { result as resultScreen } from '../../src/run/ui/screens/steps.js';
import * as core from '../../src/core/index.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
const fx = { toast() {}, gain() {} };
const N = Number(process.argv[2] || 12);
const PIDS = ['p1', 'p2'];
const J = (x) => JSON.stringify(x);
const A4 = ACTS[4];

// ============ 1. 幕数据 ============
check('MAX_ACT = 4（终幕已接入）', MAX_ACT === 4);
check('终幕：单线 4 层 = 营地 / 商店 / 守关 / 营地', A4 && J(A4.line) === J(['C', 'S', 'G', 'C']) && A4.cols === 4 && A4.regions.length === A4.cols + 2);
check('终幕：守关三选一 + 最终首领固定', J(A4.pools.guard) === J(['G4a', 'G4b', 'G4c']) && J(A4.pools.boss) === J(['B4']));
check('终幕：守关 / 最终首领都在 core（act 4、首领档）', ['G4a', 'G4b', 'G4c', 'B4'].every((id) => core.ENCOUNTERS[id] && core.ENCOUNTERS[id].act === 4 && core.ENCOUNTERS[id].tier === 'boss'), ['G4a', 'G4b', 'G4c', 'B4'].map((id) => core.ENCOUNTERS[id] && [core.ENCOUNTERS[id].act, core.ENCOUNTERS[id].tier]));
check('终幕：守关首领 pool guard4 / 最终首领 pool boss4', ['G4a', 'G4b', 'G4c'].every((id) => core.ENCOUNTERS[id].pool === 'guard4') && core.ENCOUNTERS.B4.pool === 'boss4');
check('终幕：守关首领有地图预告 hint', ['G4a', 'G4b', 'G4c'].every((id) => core.ENCOUNTERS[id].hint));
check('终幕：星匣 40 / 40 / 20、已升级 25%', J(A4.relicW.guard) === J([40, 40, 20]) && A4.upReward === 0.25);
check('终幕：守关卡牌奖励 0 / 50 / 50（REWARD.byAct[4].guard）', J(core.REWARD.byAct[4] && core.REWARD.byAct[4].guard) === J([0, 50, 50]));
check('终幕：上限 首领 30 / 蓄力 66', A4.caps.boss === 30 && A4.chargedCaps.boss === 66);
check('终幕：回响事件在第 1 / 2 / 4 层、至多 3 个', J(A4.echo.cols) === J([1, 2, 4]) && A4.echo.max === 3);
for (const k of A4.landing.supplies) check(`着陆物资 ${k} 有定义`, !!flow.supplyDef(k) || !!core.RELICS[k], k);
check('着陆物资「星径终点的信标」是 core 遗物（物资来源）', core.RELICS.pathBeacon && core.RELICS.pathBeacon.source === 'supply');
for (const id of ['twinThread', 'weaverShuttle', 'warpCompass', 'oldGear', 'pathBeacon']) check(`终幕遗物 ${id} 在 core（fromAct 4）`, core.RELICS[id] && core.RELICS[id].fromAct === 4, id);
for (const id of ['vegaShard', 'hawkWord']) check(`临时增益 ${id} 在 core（source temp，不进任何池）`, core.RELICS[id] && core.RELICS[id].source === 'temp', id);
check('第一到第三幕遗物池不含终幕遗物', [1, 2, 3].every((a) => !core.relicPoolIds(['lutia', 'gunner'], { act: a }).some((id) => core.RELICS[id].fromAct === 4)));
check('终幕遗物池含双股星丝 / 织星者的梭 / 经纬罗盘', ['twinThread', 'weaverShuttle', 'warpCompass'].every((id) => core.relicPoolIds(['lutia', 'gunner'], { act: 4 }).includes(id)));

// ============ 2. 单线地图 ============
{
  const R = rngOf({ rs: { map: 123 } });
  const before = J(R.st || null);
  const m = genMap({ rnd() { throw new Error('单线地图不该耗随机数'); }, wpick() { throw new Error('x'); }, pick() { throw new Error('x'); } }, mapOpts(4));
  check('单线地图：不耗随机数', !!m, before);
  check('单线地图：4 个节点、类型 C S G C', J(m.nodes.map((k) => m.type[k])) === J(['C', 'S', 'G', 'C']) && m.cols === 4);
  check('单线地图：起点 → 1 → 2 → 3 → 4 → 首领，每层只有一条路', J(m.kids.S) === J([m.nodes[0]]) && m.nodes.every((k, i) => J(m.kids[k]) === J([m.nodes[i + 1] || 'B'])));
  check('单线地图：colOf 与层号一致、首领在第 5 层', m.nodes.every((k, i) => colOf(m, k) === i + 1) && colOf(m, 'B') === 5);
}

// ============ 3. 回响事件 ============
check('终幕回响事件 11 个（401–411）', EVENTS_4.length === 11 && EVENTS_4.every((e, i) => e.id === 401 + i && e.act === 4));
check('eventsOfAct(4) = 终幕回响事件', eventsOfAct(4) === EVENTS_4);
check('事件 id 全局不重复（含终幕）', new Set(ALL_EVENTS.map((e) => e.id)).size === ALL_EVENTS.length);
check('终幕回响事件台词：露缇亚 / 菲尔 / 诺瓦都有', EVENTS_4.every((e) => e.talk && e.talk.lutia && e.talk.gunner && e.talk.nova));
for (const ev of EVENTS_4) for (const o of ev.opts) for (const op of o.fx) if (op.op === 'temp') check(`事件 ${ev.id} 的临时增益 ${op.id} 在 core`, !!core.RELICS[op.id], op.id);

/** 造一局走到终幕着陆（直接调 nextAct 三次：第一幕 → 第二幕 → 第三幕 → 终幕）。 */
function toFinale(seed, mut) {
  globalThis.localStorage._m = {};
  const run = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 0, unl: null });
  initStory(run);
  if (mut) mut(run);
  for (const b of ['B1', 'B2', 'B3']) { run.bossId = run.bossId || b; flow.nextAct(run); }
  return run;
}
{
  const run = toFinale(11);
  const upgrades = () => run.P.p2.deck.filter((card) => card.up).length;
  const before = upgrades(), partner = J(run.P.p1.deck);
  flow.addRelic(run, 'p2', flow.relicItem('weaverShuttle'), fx);
  check('织星者的梭只升级拾取者的牌', upgrades() - before === core.RELICS.weaverShuttle.once.upRand && J(run.P.p1.deck) === partner);
  check('梭留下碎裂记录，后续首领战不再携带', run.P.p2.relics.some((r) => r.id === 'weaverShuttle' && r.once) && !Object.values(battleConfig(run, 'B4', 1).relics).flat().includes('weaverShuttle'));
}
// 条件
{
  const run = toFinale(7);
  run.acts.forEach((a) => { a.boss = ['B1', 'B2', 'B3'][a.act - 1]; });   // 第三幕不是霜冠（「回响·誓约」不进池）
  const ids = (r, col) => eventsOfAct(4).filter((e) => eventAllowed(r, e, col)).map((e) => e.id);
  check('没有经历时：只有 4 个无条件事件 + 金币够时「最后的星辉」（第 4 层）', J(ids(run, 1)) === J([401, 402, 403, 404]), ids(run, 1));
  run.P.p1.gold = 60;
  check('「最后的星辉」只在第 4 层（商店之后）', !ids(run, 2).includes(410) && ids(run, 4).includes(410));
  run.st.downs.p2 = 1; run.st.gifts.p1 = 1; run.met = ['soren', 'lan'];
  run.acts = [{ act: 1, boss: 'B1' }, { act: 2, boss: 'B2' }, { act: 3, boss: 'B3c' }];
  run.P.p1.relics.push(flow.relicItem('fawnBell'));
  check('经历齐全时：回响 405–409、411 都进池', [405, 406, 407, 408, 409, 411].every((id) => ids(run, 1).includes(id)), ids(run, 1));
}
// 每个回响事件的每个选项都能结算（条件全满足的局）
for (const ev of EVENTS_4) {
  const opts = ev.st === 'joint' || ev.st === 'claim' ? ev.opts.map((o) => ({ k: o.k, who: o.who ? 'p2' : null }))
    : ev.st === 'secret' ? [{ single: true, k: ev.opts[0].k }, { p1: ev.opts[0].k, p2: ev.opts[1].k }] : ev.opts.map((o) => ({ p1: o.k, p2: (ev.opts[1] || o).k }));
  for (const ch of opts) {
    const run = toFinale(11, (r) => { r.st.downs.p1 = 2; r.st.gifts.p2 = 1; r.met = ['soren', 'lan']; });
    run.acts[2].boss = 'B3c'; run.P.p1.gold = 120; run.P.p2.gold = 80;
    const hp0 = { p1: run.P.p1.hp, p2: run.P.p2.hp };
    let out = null;
    try { out = resolveEvent(run, rngOf(run), ev, ch, fx); } catch (e) { check(`事件 ${ev.id} ${J(ch)} 结算不报错`, false, e.message); continue; }
    check(`事件 ${ev.id} ${J(ch)} 有结果行`, out.res.length > 0);
    check(`事件 ${ev.id} ${J(ch)} 不致死`, PIDS.every((p) => run.P[p].hp >= 1));
    check(`事件 ${ev.id} ${J(ch)} 扣血一次 ≤ 13`, PIDS.every((p) => hp0[p] - run.P[p].hp <= 13), [hp0, run.P.p1.hp, run.P.p2.hp]);
    if (ev.id === 410 && ch.k === 'A') check('「最后的星辉」全投：两人金币清零、各得一件罕见个人遗物', run.P.p1.gold === 0 && run.P.p2.gold === 0 && out.relics.length === 2);
    if (ev.id === 408 && ch.k === 'A') check('「星魂的记忆」：倒下多的 1P 回血、2P（救人的搭档）挑升级', out.after.some((s) => s.t === 'pick' && s.pid === 'p2'));
    if (ev.id === 409 && ch.p1 === 'take') check('「没送出的礼物」：1P 的三选一来自菲尔的卡池（标志牌除外）', out.after.some((s) => s.t === 'reward' && s.cols.p1.opts.length && s.cols.p1.opts.every((o) => cardDef(o.id).char === 'gunner' && !core.CHARACTERS.gunner.signature.includes(o.id))), out.after.map((s) => s.cols && s.cols.p1.opts.map((o) => o.id)));
    if (ev.id === 411 && ch.k === 'A') check('「回响·誓约」：出面的人带上霍克的口信（2 场）', run.P.p2.temp && run.P.p2.temp.some((t) => t.id === 'hawkWord' && t.n === 2));
  }
}

// ============ 4. 第三幕虫洞 → 终幕着陆 → 走完终幕 ============
const gateOf = (run) => gateId(run);
const seenGates = new Set();
let finished = 0;
const guardCount = {};
for (let s = 1; s <= N; s++) {
  globalThis.localStorage._m = {};
  const run = flow.newRun(100 + s, { p1: 'lutia', p2: s % 2 ? 'gunner' : 'lutia' === 'lutia' ? 'gunner' : 'gunner' }, 'single', { asc: 0, unl: null });
  initStory(run);
  run.bossId = 'B1'; flow.nextAct(run); flow.nextAct(run);
  run.bossId = s % 3 === 0 ? 'B3c' : 'B3';
  // 模拟第三幕首领后 碎片 → 虫洞
  run.steps = [{ t: 'frag' }, { t: 'worm' }]; flow.nextStep(run);
  flow.takeFrag(run); flow.nextStep(run);
  check('第三幕虫洞：还有下一幕', flow.hasNextAct(run) && run.step.t === 'worm');
  const lw = flow.leaveWorm(run);
  check('第三幕虫洞 → 终幕（next = 4）', lw.next === 4 && run.act === 4 && isFinalAct(run));
  check('终幕着陆：星径终点（第 0 层，物资两人各 1）', run.step && run.step.t === 'box' && run.step.landing === 4 && run.step.items.length >= 4 && run.step.title.includes('星径终点'), run.step);
  check('终幕剧情门：着陆 a4.land', gateOf(run) === 'a4.land' && !!beatOf(run, 'a4.land'));
  seenGates.add(gateOf(run));
  check('终幕开幕抽好守关首领', A4.pools.guard.includes(run.guardId), run.guardId);
  guardCount[run.guardId] = (guardCount[run.guardId] || 0) + 1;
  check('终幕最终首领 = 经纬', run.bossId === 'B4');
  check('终幕地图：单线', run.map.line && run.map.nodes.length === 4);
  for (const p of PIDS) run.P[p].seenKw = Object.keys(core.KEYWORDS);
  run.battlesDone = Math.max(run.battlesDone, 18); run.elitesDone = Math.max(run.elitesDone, 3);   // 走到终幕时早已打过十几场、几个精英（奖励分层全开）   // 终幕的玩家早已见过全部关键词（否则"每屏至多 1 张新词牌"会把稀有 / 罕见换成普通）
  // 着陆：两人各拿 1 件
  { const st = run.step; st.own.p1 = 0; st.own.p2 = 1; for (const p of PIDS) { const it = st.items[st.own[p]]; flow.applySupply(run, p, flow.supplyDef(it.supply) || { key: it.supply, kind: 'relic' }, fx); } flow.nextStep(run); }
  let echoN = 0, guardWon = false, g = 0;
  const evAt = [];
  while (g++ < 200) {
    if (run.step) {
      const st = run.step, gid = gateOf(run);
      if (gid) seenGates.add(gid);
      if (gid && /^a4\./.test(gid)) check(`剧情门 ${gid} 有剧本`, !!beatOf(run, gid), gid);   // 回响事件（ev.4xx）目前没有 NPC 对话，门不存在 = 不放剧情
      if (st.t === 'result') break;
      if (st.t === 'event') {
        const ev = eventById(st.ev);
        check('终幕事件都是回响事件（401–411）', ev.act === 4 && ev.id >= 401 && ev.id <= 411, ev.id);
        evAt.push(run.floor); echoN++;
        const ch = ev.st === 'joint' || ev.st === 'claim' ? { k: ev.opts[0].k, who: ev.opts[0].who ? 'p1' : null } : { p1: ev.opts[0].k, p2: ev.opts[0].k };
        const out = resolveEvent(run, rngOf(run), ev, ch, fx);
        flow.nextStep(run); flow.pushFront(run, out.after); if (!run.step && run.steps.length) flow.nextStep(run);
        continue;
      }
      if (st.t === 'battle') {
        const cfg = battleConfig(run, st.enc, 1);
        check('终幕开战：遭遇在 core 里、属于终幕', core.ENCOUNTERS[cfg.enc] && core.ENCOUNTERS[cfg.enc].act === 4, cfg.enc);
        check('终幕开战：配置带幕号 4，core 按遭遇的幕取上限（首领 30 / 蓄力 66）', cfg.act === 4 && core.RULES.actCaps[4].boss === 30 && core.RULES.actChargedCaps[4].boss === 66, cfg.act);
        if (st.kind === 'guard') {
          check('守关首领战：kind guard、遭遇 = 开幕抽好的那位、在第 3 层', st.enc === run.guardId && run.floor === 3);
          check('守关首领战：剧情门 a4.guard（按守关首领分支）', gateOf(run) === 'a4.guard' && ['loomGuard', 'tide', 'shuttle'].includes(guardKey(st.enc)), guardKey(st.enc));
          if (st.enc === 'G4a') check('织机守卫：开战配置带第一幕首领（回响）', cfg.echo === 'B1', cfg.echo);
        } else check('最终首领战：经纬在首领节点', st.kind === 'boss' && st.enc === 'B4' && run.pos === 'B');
        let r = null; try { r = core.createBattle(cfg); } catch (e) { check('终幕 core.createBattle 接受局内配置', false, e.message); }
        check('终幕 core 开战成功', !!(r && r.state), st.enc);
        const goldBefore = run.P.p1.gold;
        flow.battleWon(run, { won: true, hp: { p1: Math.max(1, cfg.hp.p1 - 12), p2: Math.max(1, cfg.hp.p2 - 18) }, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
        if (st.kind === 'guard') {
          guardWon = true;
          check('守关胜利：先星匣（守关品级）', run.step.t === 'box' && run.step.items.length === 3);
          check('守关胜利：金币按精英档', run.P.p1.gold - goldBefore >= 30 && run.P.p1.gold - goldBefore <= 38, run.P.p1.gold - goldBefore);
          const rw = run.steps.find((x) => x.t === 'reward');
          check('守关胜利：两人各卡牌三选一，没有普通品级', rw && PIDS.every((p) => rw.cols[p].opts.length === 3 && rw.cols[p].opts.every((o) => cardDef(o.id).rarity !== 'common')), rw && PIDS.map((p) => rw.cols[p].opts.map((o) => cardDef(o.id).rarity)));
          check('守关胜利：不给首领遗物、不点碎片', !run.steps.some((x) => x.boss || x.t === 'frag'));
        } else {
          check('经纬胜利：不发奖励，直接 碎片 → 虫洞', run.step.t === 'frag' && run.steps.length === 1 && run.steps[0].t === 'worm');
          check('经纬胜利：剧情门 a4.bossPost（碎片这一步）', gateOf(run) === 'a4.bossPost');
        }
        continue;
      }
      if (st.t === 'box') { st.own.p1 = 0; st.own.p2 = st.items.length > 1 ? 1 : 0; for (const p of PIDS) { const it = st.items[st.own[p]]; if (it) flow.addRelic(run, p, flow.relicItem(it.id), fx); } flow.nextStep(run); continue; }
      if (st.t === 'reward') { for (const p of PIDS) { const c = st.cols[p]; if (!c.none) flow.addCard(run, p, c.opts[0].id, flow.rewardUp(st, p, c.opts[0].id)); } flow.nextStep(run); continue; }
      if (st.t === 'camp') { check(`营地：第 1 层不是篝火、第 4 层是篝火（第 ${run.floor} 层）`, st.fire === (run.floor === 4)); flow.nextStep(run); continue; }
      if (st.t === 'frag') { flow.takeFrag(run); check('碎片 4 / 4', run.frags === 4); flow.nextStep(run); continue; }
      if (st.t === 'worm') { check('终幕虫洞：结局投票剧情门 a4.end', gateOf(run) === 'a4.end' && !flow.hasNextAct(run)); const lw2 = flow.leaveWorm(run); check('终幕虫洞 → 通关结算', lw2.next === 0 && run.step.t === 'result'); continue; }
      if (st.t === 'pick') { flow.nextStep(run); continue; }
      flow.nextStep(run);
      continue;
    }
    const kids = run.map.kids[run.pos] || [];
    check('终幕地图：每层只有一条路', kids.length === 1, kids);
    flow.enterNode(run, kids[0], fx);
    if (!run.step) { flow.saveRun(run); const l = flow.loadSave(); check(`终幕存读档一致（第 ${run.floor} 层）`, l && J(l) === J(run)); }
  }
  check('终幕回响事件 3 个（第 1 / 2 / 4 层各 1）', echoN === 3 && J(evAt) === J([1, 2, 4]), evAt);
  check('守关首领打过', guardWon);
  const R = run.result;
  check('终幕通关结算：win + allClear + 第 4 幕 + 打倒 4 位首领', R && R.win && R.allClear && R.act === 4 && R.cleared === 4, R && [R.win, R.allClear, R.act, R.cleared]);
  if (R && R.allClear) finished++;
}
check(`${N} 局都走完终幕`, finished === N, finished);
for (const gid of ['a4.land', 'a4.camp1', 'a4.shop', 'a4.guard', 'a4.camp', 'a4.bossPre', 'a4.bossPost', 'a4.end']) check(`剧情门 ${gid} 走到过`, seenGates.has(gid), [...seenGates]);
check('守关三位都抽到过', Object.keys(guardCount).length === 3, guardCount);

// ============ 5. 存档：终幕中途存档 → 读档 → 守关首领缺省（旧档没有 guardId）============
{
  const run = toFinale(31);
  const s = JSON.parse(JSON.stringify(run)); delete s.guardId;
  const m = flow.migrateRun(s);
  check('终幕旧档没有 guardId：守关首领缺省 = 池里第一位（不耗随机数）', m && guardOf(m) === 'G4a');
}
// 两票都经局内指令提交。检查结算页自己的副标题，以免结局标题卡也有同名文字而误判。
for (const [p1, p2, name] of [
  ['home', 'home', '归途'], ['stay', 'stay', '双股'],
  ['home', 'stay', '约定'], ['stay', 'home', '约定'],
]) {
  const run = toFinale(31);
  run.pos = 'B';
  run.step = { t: 'worm' };
  run.steps = [];
  const cmd = (t, args = {}) => applyRunCmd(run, { t, pid: 'p1', ...args }, fx);
  check(`${p1}/${p2} 第一票后结局仍待定`, cmd('storyEnd', { who: 'p1', k: p1 }).ok && !run.story.ending);
  check(`${p1}/${p2} 第二票后可结束剧情`, cmd('storyEnd', { who: 'p2', k: p2 }).ok && cmd('storyDone', { id: 'a4.end' }).ok);
  check(`${p1}/${p2} 走出虫洞进入四幕通关结算`, cmd('wormGo').ok && run.step.t === 'result' && run.result.allClear);
  check(`${p1}/${p2} 结算副标题显示「${name}」`, resultScreen.render({ run }).includes(`<p>结局 · ${name} · `));
}
console.log(`${fails ? 'FAIL' : 'PASS'} 终幕流程：通过 ${passes}，失败 ${fails}`);
process.exitCode = fails ? 1 : 0;
