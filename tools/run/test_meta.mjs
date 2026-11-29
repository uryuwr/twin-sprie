// 局外成长（归途星图）/ 进阶 / 配乐选曲 的 node 单测（局外成长岗 2026-11-21）。纯 Node、单进程、不开浏览器，约 10 秒。
// 运行（工程根目录）：node tools/run/test_meta.mjs     SELFCHECK=1 故意造一条失败。
globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const flow = await import('../../src/run/flow.js');
const M = await import('../../src/run/meta.js');
const AS = await import('../../src/run/ascension.js');
const core = await import('../../src/core/index.js');
const { battleConfig } = await import('../../src/run/core_adapter.js');
const { rngOf } = await import('../../src/run/rng.js');
const { rollCards, rollRelics } = await import('../../src/run/rules_local.js');
const { genShop } = await import('../../src/run/shop.js');
const { pickEvent, eventById } = await import('../../src/run/events.js');
const { EVENTS_META } = await import('../../src/run/events_meta.js');
const { ECON } = await import('../../src/run/data/run_data.js');
const bank = await import('../../src/audio/music_bank.js');
const DIR = await import('../../src/audio/music_director.js');

let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 300) : '')); } return !!ok; }
const J = (x) => JSON.stringify(x);
const CH = { p1: 'lutia', p2: 'gunner' };
const resetMeta = (m) => localStorage.setItem('ts_run_meta_v1', JSON.stringify(m || {}));

/* ========== 1. 星图点 ========== */
{
  const p = M.pointsOf({ floors: 11, elites: 2, cleared: 1, firstSegs: 1, allClear: false }, 0);
  check('星图点：11 层 + 2 精英 + 1 首领 + 首次点亮 = 11 + 6 + 10 + 10', p.total === 37 && p.bonus === 0, p);
  const q = M.pointsOf({ floors: 22, elites: 2, cleared: 2, firstSegs: 0, allClear: true }, 4);
  check('星图点：通关 +20、进阶 4 加成 +20%（向下取整）', q.base === 22 + 6 + 20 + 20 && q.total === Math.floor(q.base * 1.2), q);
  check('星图点：最少 3 点（第 1 层就倒下也给）', M.pointsOf({ floors: 1, elites: 0, cleared: 0, firstSegs: 0 }, 0).total === 3);
  check('星图点：公式常量 = PTS', M.PTS.floor === 1 && M.PTS.elite === 3 && M.PTS.boss === 10 && M.PTS.firstSeg === 10 && M.PTS.clear === 20);
}

/* ========== 2. 存档迁移 ========== */
{
  const m = M.migrateMeta({ pts: 40, segs: 1, runs: 3, best: 12, codex: { v: 1, ids: ['starRing'] }, recentEv: [1, 2] });
  check('迁移：v1 → v2 补缺省、保留旧字段与星录', m.v === 2 && m.pts === 40 && m.ascMax === 0 && Array.isArray(m.known) && m.codex.ids[0] === 'starRing' && m.recentEv.length === 2 && m.cos.dial === 'porcelain', m);
  check('迁移：null / 坏档 → 缺省', M.migrateMeta(null).pts === 0 && M.migrateMeta('x').runs === 0);
  check('迁移：ascMax 夹在 0–MAX、ascLast ≤ ascMax', M.migrateMeta({ ascMax: 99, ascLast: 50 }).ascMax === AS.MAX_ASC && M.migrateMeta({ ascMax: 2, ascLast: 50 }).ascLast === 2);
  resetMeta(null); localStorage.removeItem('ts_run_meta_v1');
  check('flow.loadMeta：没存过 → v2 缺省', flow.loadMeta().v === 2 && flow.loadMeta().pts === 0);
}

/* ========== 3. 解锁表与解锁条件 ========== */
{
  const ids = M.UNLOCKS.map((u) => u.id), pts = M.UNLOCKS.map((u) => u.pts);
  check('解锁表：阈值严格递增、id 不重复', pts.every((x, i) => !i || x > pts[i - 1]) && new Set(ids).size === ids.length, pts);
  const allCards = M.UNLOCKS.filter((u) => u.kind === 'cards').flatMap((u) => u.list);
  check('解锁表：锁住的卡都在 core 卡表里、都是 T3 扩充卡', allCards.length && allCards.every((id) => core.CARDS[id] && core.CARDS[id].pool === 'T3'), allCards.filter((id) => !core.CARDS[id] || core.CARDS[id].pool !== 'T3'));
  check('解锁表：拂除解法牌（第三幕状态牌的答案）永远不锁', ['purgeSlash', 'clearChamber', 'dustOff'].every((id) => !allCards.includes(id)));
  const rel = M.UNLOCKS.filter((u) => u.kind === 'relics').flatMap((u) => u.list);
  check('解锁表：锁住的遗物都是 core 的星匣池遗物', rel.length === 6 && rel.every((id) => core.RELICS[id] && core.RELICS[id].source === 'pool'), rel);
  check('解锁表：开局物资是 core 的 supply 遗物、文案非空', M.META_SUPPLIES.every((s) => core.RELICS[s.key] && core.RELICS[s.key].source === 'supply' && s.text && !/undefined|NaN/.test(s.text)), M.META_SUPPLIES);
  check('解锁表：事件档的事件存在、按幕', M.UNLOCKS.find((u) => u.kind === 'events').list.every((id) => EVENTS_META.some((e) => e.id === id)));
  const u0 = M.runUnlocks({ pts: 0, segs: 0 }), uAll = M.runUnlocks({ pts: 9999, segs: 4 });
  check('新玩家：18 张卡、6 件遗物锁着，没有新物资 / 事件 / 同伴', u0.lockCards.length === 18 && u0.lockRelics.length === 6 && !u0.supplies.length && !u0.events.length && !u0.comp.length, u0);
  check('全解锁：什么都不锁、物资 / 事件都开、三位同伴', !uAll.lockCards.length && !uAll.lockRelics.length && uAll.supplies.length === 2 && uAll.events.length === 2 && J(uAll.comp) === '[1,2,3]', uAll);
  check('星图点 60：卡池第一卷 + 货舱 + 遗物第一档', J(M.unlockedIds({ pts: 60 })) === J(['cards1', 'supply1', 'relics1']));
  check('nextUnlock：差多少', M.nextUnlock({ pts: 61 }).id === 'cards2' && M.nextUnlock({ pts: 99999 }) === null);
  check('诺瓦：卡池没就绪时永远锁', !M.novaUnlocked({ segs: 4 }, false) && !M.novaUnlocked({ segs: 3 }, true) && M.novaUnlocked({ segs: 4 }, true));
  check('外观：配色按星图点开、星空按点亮的段开', J(M.dialSkinsOpen({ pts: 300 })) === J(['porcelain', 'frost']) && J(M.skiesOpen({ segs: 2 })) === J([1, 2]) && M.cosmetic({ pts: 0, cos: { dial: 'frost', sky: 3 } }).dial === 'porcelain');
  const sim = M.lockedForSim('all');
  check('模拟对照 --lock all = 新玩家', sim.cards.length === 18 && sim.relics.length === 6 && !sim.supplies.length);
}

/* ========== 4. 一局结束记进局外进度 ========== */
{
  const m = M.migrateMeta({});
  let rep = M.applyRun(m, { pts: 37, floors: 11, cleared: 1, act: 1, floor: 11, allClear: false }, 0);
  check('结算：+37 点、点亮第 1 段、解锁 卡池第一卷（15）', m.pts === 37 && m.segs === 1 && J(rep.segsLit) === '[1]' && rep.unlocked.includes('cards1') && rep.unlocked.includes('supply1') && !rep.ascOpened, rep);
  rep = M.applyRun(m, { pts: 80, floors: 22, cleared: 2, act: 2, floor: 11, allClear: true }, 0);
  check('首次通关：开放进阶 1、通关次数 +1、进阶 0 的记录', m.ascMax === 1 && m.wins === 1 && rep.ascOpened === 1 && m.ascRec[0].wins === 1, m);
  rep = M.applyRun(m, { pts: 5, floors: 3, cleared: 0, act: 1, floor: 3, allClear: false }, 1);
  check('进阶 1 失败：不开放新级，记录 1 局', m.ascMax === 1 && m.ascRec[1].runs === 1 && !m.ascRec[1].wins && !rep.ascOpened && m.ascLast === 1);
  rep = M.applyRun(m, { pts: 90, floors: 22, cleared: 2, act: 2, floor: 11, allClear: true }, 1);
  check('进阶 1 通关 → 开放进阶 2', m.ascMax === 2 && rep.ascOpened === 2);
  M.applyRun(m, { pts: 90, floors: 22, cleared: 2, act: 2, floor: 11, allClear: true }, 0);
  check('低级通关不会把已开放的高级收回', m.ascMax === 2);
  const top = M.migrateMeta({ ascMax: AS.MAX_ASC });
  M.applyRun(top, { pts: 1, floors: 22, cleared: 2, act: 2, allClear: true }, AS.MAX_ASC);
  check(`进阶封顶 ${AS.MAX_ASC}`, top.ascMax === AS.MAX_ASC);
  check('点亮的段不会变少（失败也不丢）', (() => { const k = M.migrateMeta({ segs: 2 }); M.applyRun(k, { pts: 3, floors: 1, cleared: 0, act: 1, allClear: false }, 0); return k.segs === 2; })());
}

/* ========== 5. flow.finishRun 写局外存档 ========== */
{
  resetMeta({ pts: 0, segs: 0, runs: 0, best: 0 });
  const run = flow.newRun(42, CH, 'single', { asc: 0 });
  run.st.elites = 1; run.path = ['S', 'a', 'b', 'c']; run.floor = 3;
  flow.finishRun(run, false);
  const m = flow.loadMeta();
  check('finishRun：结算记录带星图点明细与局外报告', run.result.pts === 3 + 3 && run.result.ptsBase === 6 && run.result.meta && Array.isArray(run.result.meta.unlocked), run.result);
  check('finishRun：局外存档 +6 点、1 局', m.pts === 6 && m.runs === 1 && m.v === 2, m);
  const r2 = flow.newRun(43, CH, 'single', { asc: 3 });
  r2.path = ['S', 'a']; r2.floor = 1;
  flow.finishRun(r2, false);
  check('finishRun：进阶 3 的加成（×1.15）进记录', r2.result.asc === 3 && r2.result.pts === Math.max(3, Math.floor(1 * 1.15)), r2.result);
}

/* ========== 6. 这一局开放什么（run.unl）==========
 * 卡 / 遗物：全解锁 = 现状逐位一致（run.unl = 空锁 vs 旧存档 null）；锁住的永远不出现。物资 / 事件 / 同伴是加法内容。 */
{
  const EMPTY = { lockCards: [], lockRelics: [], supplies: [], events: [], comp: [] };
  const mk = (seed, unl, act) => { resetMeta({}); const r = flow.newRun(seed, CH, 'single', { unl: unl || EMPTY }); if (unl === null) r.unl = null; r.steps = []; r.step = null; if (act === 2) { flow.nextAct(r); r.steps = []; r.step = null; } return r; };   // unl null = 旧存档（没有 run.unl）
  const sample = (r) => {
    const R = rngOf(r), out = [];
    for (let i = 0; i < 12; i++) { r.battlesDone = 4 + i; r.elitesDone = 1; out.push(rollCards(r, R, 'p1', 'fight'), rollCards(r, R, 'p2', 'elite'), rollCards(r, R, 'p1', 'rare'), rollRelics(r, R, 3, [40, 45, 15], 0.15, [])); }
    const s = genShop(r, R); out.push(s.shelf, s.counter);
    return out;
  };
  for (const act of [1, 2]) {
    const a = sample(mk(901, EMPTY, act)), b = sample(mk(901, null, act));
    check(`全解锁 = 现状（第 ${act} 幕：奖励 / 事件三选一 / 星匣 / 商店逐位一致）`, J(a) === J(b));
  }
  const LOCK = M.runUnlocks({ pts: 0, segs: 0 }), LC = new Set(LOCK.lockCards), LR = new Set(LOCK.lockRelics);
  let seenLocked = [], n = 0;
  for (let s = 0; s < 40; s++) {
    const r = mk(1000 + s, LOCK, 2), R = rngOf(r);
    for (let i = 0; i < 6; i++) { r.battlesDone = 6 + i; r.elitesDone = 2; for (const id of [].concat(rollCards(r, R, 'p1', 'fight'), rollCards(r, R, 'p2', 'boss'), rollCards(r, R, 'p1', 'rare'), rollCards(r, R, 'p2', 'unc'))) { n++; if (LC.has(id)) seenLocked.push(id); } }
    for (const id of rollRelics(r, R, 3, [0, 0, 100], 0.5, [])) if (LR.has(id)) seenLocked.push(id);
    const sh = genShop(r, R);
    for (const p of ['p1', 'p2']) for (const w of sh.shelf[p]) if (LC.has(w.id)) seenLocked.push(w.id);
    for (const w of sh.counter || []) if (LC.has(w.id) || LR.has(w.id)) seenLocked.push(w.id);
  }
  check(`新玩家第二幕：${n} 张奖励 / 商店 / 事件卡与遗物里没有一件锁住的`, n > 300 && !seenLocked.length, seenLocked.slice(0, 6));
  // 物资：解锁了才进坠毁的星舟；结识牧风人同伴 → 5 件
  const sup = new Set();
  for (let s = 0; s < 60; s++) { resetMeta({}); const r = flow.newRun(2000 + s, CH, 'single', { unl: Object.assign({}, EMPTY, { supplies: ['rescueLine', 'trapKit'], comp: [1] }) }); r.step.items.forEach((it) => sup.add(it.supply)); check('同伴：坠毁的星舟 5 件', r.step.items.length === 5); }
  check('解锁的开局物资会出现', sup.has('rescueLine') && sup.has('trapKit'));
  { resetMeta({}); const r = flow.newRun(2100, CH, 'single', { unl: EMPTY }); check('没结识同伴：4 件、不出新物资', r.step.items.length === 4 && r.step.items.every((it) => !['rescueLine', 'trapKit'].includes(it.supply))); }
  { const d = flow.supplyDef('trapKit'); const r = mk(2200, EMPTY, 1); flow.applySupply(r, 'p1', d, null); check('新物资是 core 遗物、进战斗', battleConfig(r, 'E1', 1).relics.p1.includes('trapKit')); }
  { const d = flow.supplyDef('rescueLine'); const r = mk(2201, EMPTY, 1); const m1 = r.P.p1.maxHp, m2 = r.P.p2.maxHp; flow.applySupply(r, 'p2', d, null); const n = core.RELICS.rescueLine.once.maxHp; check('救生索（v1.7 一次性补给）：两人最大生命各 +' + n + '、碎裂不进战斗', r.P.p1.maxHp === m1 + n && r.P.p2.maxHp === m2 + n && !battleConfig(r, 'E1', 1).relics.shared.includes('rescueLine')); }
  // 着陆：第二幕结识索伦 → 5 件
  { const r = mk(2300, Object.assign({}, EMPTY, { comp: [1, 2] }), 2); const r2 = flow.newRun(2300, CH, 'single', { unl: Object.assign({}, EMPTY, { comp: [1, 2] }) }); r2.steps = []; r2.step = null; flow.nextAct(r2); check('第二幕结识索伦：着陆物资 5 件', r2.step && r2.step.items && r2.step.items.length === 5, r2.step && r2.step.items); }
  // 事件：只在解锁后进池；能结算
  const seenEv = (unl, act) => { const ids = new Set(); for (let s = 0; s < 200; s++) { const r = mk(3000 + s, unl, act), R = rngOf(r); const e = pickEvent(r, R, 5); if (e) ids.add(e.id); } return ids; };
  check('解锁事件：没解锁时不出', !seenEv(EMPTY, 1).has(31) && !seenEv(EMPTY, 2).has(231));
  check('解锁事件：解锁后第一 / 二幕各自出现', seenEv(Object.assign({}, EMPTY, { events: [31, 231] }), 1).has(31) && seenEv(Object.assign({}, EMPTY, { events: [31, 231] }), 2).has(231));
  check('eventById 认得解锁事件', eventById(31).name === '前人的营火' && eventById(231).act === 2);
  check('解锁事件台词 ≤ 22 字、三人都有', EVENTS_META.every((e) => ['lutia', 'gunner', 'nova'].every((c) => e.talk[c] && e.talk[c].length <= 22)));
}

/* ========== 7. 进阶修正叠加 ========== */
{
  const B = AS.ascMods(0);
  check('进阶 0 = 现行口径（ECON / RULES）', B.restPct === ECON.restPct && B.cotrainPct === ECON.cotrainPct && B.reviveHpPct === ECON.reviveHpPct && B.reviveCost === core.RULES.reviveCost && B.trapSlots === core.RULES.trapSlots && B.wormPct === 1);
  check('进阶 0：没有战斗规则覆盖、地图参数原样', AS.ascBattleRules(0, 'normal', 1, 9) === null && AS.ascMapOpts({ wt: { E: 28 } }, 0).wt.E === 28);
  check(`进阶表 ${AS.MAX_ASC} 级、序号连续、文案非空`, AS.ASC_LEVELS.length === AS.MAX_ASC && AS.ASC_LEVELS.every((L, i) => L.n === i + 1 && L.name && L.text));
  // 每一级都比上一级多改一处、不回退
  const keys = (m) => J({ e: m.eliteW, h: m.hp, r: m.restPct, w: m.wormPct, ez: m.easyMinus, sw: m.sweep, rc: m.reviveCost, rh: m.reviveHpPct, t: m.trapSlots, rv: m.reveal, c: m.comboPlus, cu: m.curse, sm: m.subMore, ss: m.subStrong });
  let mono = true;
  for (let n = 1; n <= AS.MAX_ASC; n++) { const a = AS.ascMods(n - 1), b = AS.ascMods(n); if (keys(a) === keys(b)) mono = false; if (b.restPct > a.restPct || b.wormPct > a.wormPct || b.reviveHpPct > a.reviveHpPct || b.trapSlots > a.trapSlots || b.reviveCost < a.reviveCost || b.hp.normal < a.hp.normal || b.hp.elite < a.hp.elite || b.hp.boss < a.hp.boss) mono = false; }
  check('每一级都在前一级基础上加一条、不回退', mono);
  const r13 = AS.ascBattleRules(13, 'normal', 2, 9), rb = AS.ascBattleRules(13, 'boss', 2, 9);
  check(`进阶 13 · 普通战：生命 ×${AS.ASC_VAL.hpNormal}、伏星位 1、唤醒 3、横扫 + 凝视（EB 15）`, Math.abs(r13.hpMult - core.RULES.hpMult * AS.ASC_VAL.hpNormal) < 1e-4 && r13.trapSlots === 1 && r13.reviveCost === 3 && r13.asc.sweep.pct === 60 && r13.asc.reveal.max === 15, r13);
  check(`进阶 13 · 首领战：首领生命 ×${AS.ASC_VAL.hpBoss}、合体技解锁 +1、不改写首领招式`, Math.abs(rb.hpMult - core.RULES.hpMult * AS.ASC_VAL.hpBoss) < 1e-4 && rb.comboAt[2] === core.RULES.comboAt[2] + 1 && !rb.asc, rb);
  const a4 = AS.ascBattleRules(9, 'boss', 4, 9), a2 = AS.ascBattleRules(9, 'boss', 2, 9);
  check('进阶 9 终幕首领：生命换成 ×1.35，并给断经 +4', !!a4 && Math.abs(a4.hpMult - Math.round(core.RULES.hpMult * AS.ASC_VAL.hpBossAct4 * 10000) / 10000) < 1e-9 && a4.asc && a4.asc.act4Snap === 4, a4);
  check('进阶 9 第二幕首领仍是 +5%，不写断经', !!a2 && Math.abs(a2.hpMult - core.RULES.hpMult * AS.ASC_VAL.hpBoss) < 1e-4 && !a2.asc, a2);
  check('凝视改写：前 3 场不开（R1′）', !(AS.ascBattleRules(11, 'normal', 1, 3).asc || {}).reveal && AS.ascBattleRules(11, 'normal', 1, 4).asc.reveal);
  check('精英战：横扫开、凝视不开', AS.ascBattleRules(13, 'elite', 1, 9).asc.sweep && !AS.ascBattleRules(13, 'elite', 1, 9).asc.reveal);
  // 进 flow
  resetMeta({});
  const r = flow.newRun(77, CH, 'single', { asc: 13 });
  check('进阶 13：开局没有诅咒、第二幕着陆时随机一人带一张星蚀低语', r.asc === 13 && ['p1', 'p2'].every((p) => !r.P[p].deck.some((c) => c.id === 'curse1')) && (() => { const r2 = flow.newRun(78, CH, 'single', { asc: 13 }); r2.steps = []; r2.step = null; flow.nextAct(r2); return ['p1', 'p2'].reduce((t, p) => t + r2.P[p].deck.filter((c) => c.id === 'curse1').length, 0) === 1; })());
  check('进阶 13 开战配置带 rules', (() => { const c = battleConfig(r, 'H1', 1); return c.rules && c.rules.trapSlots === 1 && c.rules.asc && c.rules.asc.sweep; })());
  check('进阶 0 开战配置没有 rules（逐位不变）', (() => { const r0 = flow.newRun(77, CH, 'single'); return !battleConfig(r0, 'H1', 1).rules; })());
  // 恢复：营地 / 虫洞 / 战后复活
  const P = r.P.p1; P.maxHp = 100; P.hp = 40;
  check(`进阶 3 起营地休憩 ${AS.ASC_VAL.restPct * 100}%`, flow.restPctOf(r) === AS.ASC_VAL.restPct && flow.healOf(P, flow.restPctOf(r)) === Math.floor(100 * AS.ASC_VAL.restPct));
  check(`进阶 5 起虫洞回 ${AS.ASC_VAL.wormPct * 100}% 已损失`, flow.wormholeHealOf(r, 'p1') === Math.floor(60 * AS.ASC_VAL.wormPct));
  r.step = { t: 'battle', kind: 'fight', enc: 'E1', bonus: 0 };
  flow.battleWon(r, { hp: { p1: 0, p2: 30 }, down: { p1: true, p2: false }, passed: { p1: 40, p2: 40 } }, null);
  check(`进阶 8 起战后复活 ${AS.ASC_VAL.reviveHpPct * 100}%`, r.P.p1.hp === Math.round(100 * AS.ASC_VAL.reviveHpPct), r.P.p1.hp);
  // 简单池少 1 场
  const easyRun = (asc, act) => { resetMeta({}); const x = flow.newRun(88, CH, 'single', { asc }); x.steps = []; x.step = null; if (act === 2) { flow.nextAct(x); x.steps = []; x.step = null; x.actStart = { fights: 0, elites: 0 }; } const encs = []; for (let i = 0; i < 4; i++) { x.fightsDone = i; x.lastEnc = null; encs.push(flow.mkFightStep(x, rngOf(x), '', 0).enc); } return encs; };
  check('进阶 6：第一幕不变（前 3 场简单池、第 1 场 E1）', (() => { const a = easyRun(0), b = easyRun(6); return J(a) === J(b) && a[0] === 'E1' && /^E/.test(a[2]); })(), [easyRun(0), easyRun(6)]);
  check('进阶 6：第二幕起第 2 场已是困难池', (() => { const a = easyRun(0, 2), b = easyRun(6, 2); return /^EA/.test(a[1]) && /^HA/.test(b[1]); })(), [easyRun(0, 2), easyRun(6, 2)]);
  // 地图精英
  const elitesOn = (asc) => { let n = 0; for (let s = 0; s < 120; s++) { resetMeta({}); const x = flow.newRun(5000 + s, CH, 'single', { asc }); n += x.map.nodes.filter((k) => x.map.type[k] === 'E').length; } return n / 120; };
  const e0 = elitesOn(0), e1 = elitesOn(1);
  check('进阶 1：地图上的精英节点更多', e1 > e0 * 1.2, [e0, e1]);
  // 存档迁移：旧档 = 进阶 0、不锁
  const old = JSON.parse(JSON.stringify(r)); delete old.asc; delete old.unl;
  const mig = flow.migrateRun(old);
  check('读旧档：asc 0、unl null（不锁不加）', mig.asc === 0 && mig.unl === null);
}

/* ========== 8. 规则核心：横扫 / 凝视改写（确定性、序列化、红线） ========== */
{
  const { fightLoop } = await import('../sim/loop.mjs');
  const { mulberry32 } = await import('../sim/engine.mjs');
  let sweeps = 0, reveals = 0, ok = true;
  for (const enc of ['H1', 'H2', 'H3', 'H4', 'HA1', 'HA4', 'L2']) {
    for (const seed of [1, 2]) {
      const rules = Object.assign({}, AS.ascBattleRules(13, core.ENCOUNTERS[enc].tier, core.ENCOUNTERS[enc].act || 1, 9));
      const run1 = fightLoop(enc, { rng: mulberry32(seed).state, prof: { bw: 0.8 }, chars: CH, rules });
      const run2 = fightLoop(enc, { rng: mulberry32(seed).state, prof: { bw: 0.8 }, chars: CH, rules });
      if (J(run1) !== J(run2)) ok = false;
    }
    const cfg = core.battleConfig({ enc, seed: 3, chars: CH });
    cfg.rules = AS.ascBattleRules(13, core.ENCOUNTERS[enc].tier, core.ENCOUNTERS[enc].act || 1, 9);
    const { state: S } = core.createBattle(cfg);
    let X = S;
    for (let k = 0; k < 6 && X.phase === 'player'; k++) {
      for (const e of X.enemies) { if (e.ovr && e.ovr.startsWith('sweep')) sweeps++; if (e.ovr === 'reveal') reveals++; }
      const sum = core.checksum(X), L = core.load(core.serialize(X));
      if (core.checksum(L) !== sum) ok = false;
      const r1 = core.apply(X, { type: 'endTurn', pid: 'p1' }), r2 = core.apply(r1.state || X, { type: 'endTurn', pid: 'p2' });
      X = (r2 && r2.state) || X;
    }
  }
  check('进阶改写：同种子两遍逐位一致、load(serialize) 校验和不变', ok);
  check('进阶改写：随机对局里出现过横扫与凝视', sweeps > 0 && reveals > 0, [sweeps, reveals]);
  const cfg0 = core.battleConfig({ enc: 'H1', seed: 3, chars: CH });
  check('没有进阶时敌人状态里没有 ovr 键（缺省逐位不变）', core.createBattle(cfg0).state.enemies.every((e) => !('ovr' in e)));
}

/* ========== 9. 配乐：乐谱与选曲 ========== */
{
  const DRUM = new Set(['kick', 'snare', 'clap', 'hat', 'ohat', 'tom', 'frame', 'shaker', 'taiko', 'shuttle', 'swell', 'shimmer', 'crackle']), LOW = new Set(['sub', 'bass', 'synbass', 'drone']);
  const need = ['menu', 'map1', 'map2', 'map3', 'map4', 'battle', 'elite', 'boss1', 'boss2', 'boss3', 'boss4', 'rest', 'ending', 'win', 'lose'];
  check('曲目齐全（主菜单、四幕地图、普通 / 精英 / 四幕首领、商店营地、胜负短乐句、结局）', need.every((id) => bank.TRACKS[id] && bank.scoreOf(id)), need.filter((id) => !bank.scoreOf(id)));
  for (const id of need) {
    const s = bank.scoreOf(id), all = Object.values(s.layers).flat();
    check(`${id}：长度 / 音符都在循环里`, s.L > 2 && all.length > 4 && all.every((n) => n.t >= 0 && n.t < s.L && n.d > 0 && n.v > 0 && n.v <= 1.2), [s.L, all.length]);
    const bad = all.filter((n) => !DRUM.has(n.i) && !LOW.has(n.i) && [].concat(n.m).some((m) => !bank.isPent(m)));
    check(`${id}：旋律 / 和声只用 D 五声（与音效同调）`, !bad.length, bad.slice(0, 3));
    const lows = all.filter((n) => LOW.has(n.i)).flatMap((n) => [].concat(n.m));
    check(`${id}：低音根音在 D 大调里`, lows.every((m) => [2, 4, 6, 7, 9, 11].includes(((m % 12) + 12) % 12)), lows.filter((m) => ![2, 4, 6, 7, 9, 11].includes(((m % 12) + 12) % 12)));
    if (!s.oneShot) check(`${id}：循环 8–60 秒（内存与重复感的折中）`, s.L >= 8 && s.L <= 60, s.L);
  }
  check('战斗 / 首领有局势层（top），地图没有', ['battle', 'elite', 'boss1', 'boss4'].every((id) => bank.LAYERS(id).includes('top')) && !bank.LAYERS('map1').includes('top'));
  check('短乐句是一次性的', bank.scoreOf('win').oneShot && bank.scoreOf('lose').oneShot && !bank.scoreOf('menu').oneShot);
  const T = DIR.trackFor;
  check('选曲：主菜单 / 选角 / 归途星图 = menu', ['title', 'select', 'meta'].every((sc) => T({ screen: sc, inRun: false }) === 'menu'));
  check('选曲：地图按幕', T({ screen: 'map', inRun: true, act: 1 }) === 'map1' && T({ screen: 'event', inRun: true, act: 3 }) === 'map3' && T({ screen: 'reward', inRun: true, act: 2 }) === 'map2');
  check('选曲：商店 / 营地 / 分头 = rest', ['shop', 'camp', 'split'].every((sc) => T({ screen: sc, inRun: true, act: 2 }) === 'rest'));
  check('选曲：战斗按档位，首领按幕', T({ screen: 'battle', inRun: true, act: 2, battle: { tier: 'normal' } }) === 'battle' && T({ screen: 'battle', inRun: true, act: 1, battle: { tier: 'elite' } }) === 'elite' && T({ screen: 'battle', inRun: true, act: 3, battle: { tier: 'boss' } }) === 'boss3');
  check('选曲：结算——从虫洞过场来（走完最后一幕）放结局，失败 / 放弃回主菜单曲', T({ screen: 'result', inRun: true }, { prev: 'worm' }) === 'ending' && T({ screen: 'result', inRun: true }, { prev: 'battle' }) === 'menu' && T({ screen: 'result', inRun: true }, { prev: 'map' }) === 'menu');
  check('局势层：有人倒下 / 生命 < 35% / 首领阶段二', DIR.intensityFor({ down: { p1: true } }) === 1 && DIR.intensityFor({ hp: { p1: 0.3, p2: 1 } }) === 1 && DIR.intensityFor({ tier: 'boss', phase: 2 }) === 1 && DIR.intensityFor({ hp: { p1: 0.6, p2: 0.9 }, tier: 'normal' }) === 0);
  // 渲染排期：首次交互 = 胜负短乐句（+ 本幕地图，由 createMusic 加）；跃迁 = 本幕地图 + 商店营地；虫洞 / 碎片 = 下一幕地图 + 首领，最后一幕 = 结局；静止画面不开渲染
  const W = DIR.warmFor, ACTS = await import('../../src/run/acts.js');
  check('排期：首次交互 / 跃迁 / 虫洞', J(W(null)) === J(['win', 'lose']) && J(W({ screen: 'battle', inRun: true, act: 2, battle: { tier: 'elite' } })) === J(['map2', 'rest'])
    && J(W({ screen: 'worm', inRun: true, act: 1 })) === J(['map2', 'boss2']) && J(W({ screen: 'frag', inRun: true, act: ACTS.MAX_ACT })) === J(['ending']), [W(null), W({ screen: 'worm', inRun: true, act: 1 })]);
  check('排期：静止画面（地图 / 事件 / 奖励 / 商店 / 结算 / 主菜单）不预取、不为当前曲开渲染', ['map', 'event', 'reward', 'shop', 'camp', 'result', 'box'].every((sc) => !W({ screen: sc, inRun: true, act: 1 }).length && !DIR.renderOk({ screen: sc, inRun: true, act: 1 }))
    && !DIR.renderOk({ screen: 'title', inRun: false }) && DIR.renderOk({ screen: 'battle', inRun: true, battle: { tier: 'boss' } }) && DIR.renderOk({ screen: 'worm', inRun: true }));
  // 渲染布局：预卷 PRE 秒（取整到 128 样本）+ 一遍
  for (const id of ['menu', 'map1', 'map3', 'battle', 'boss3', 'win']) {
    const L = bank.layoutOf(id, 32000), sc = bank.scoreOf(id);
    check(`${id}：渲染布局（预卷 + 一遍 / 短乐句 + 尾巴）`, sc.oneShot ? L.i0 === 0 && L.len > sc.L : L.i0 % 128 === 0 && L.i0 >= bank.PRE * 32000 - 64 && L.n === Math.round(sc.L * 32000) && L.n % 128 === 0 && Math.ceil(L.len * 32000) >= L.i0 + L.n && L.len <= sc.L * 2 + 0.05, L);
  }
  // 引擎：渲染一次一首、play 插队、静止画面不开新渲染、主菜单常驻（假的音频接口，不出声）
  {
    const { createMusicEngine } = await import('../../src/audio/music.js');
    let live = 0, peak = 0; const order = [];
    const fakeBuf = (n) => ({ length: n, sampleRate: 32000, duration: n / 32000, getChannelData: () => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = 0.1 * Math.sin(i * 0.05); return y; }, copyToChannel() {} });
    const ctx = { currentTime: 0, createBuffer: (c, n) => fakeBuf(n), createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
      createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {} }) };
    const fa = { whenStarted: () => Promise.resolve(), context: () => ctx, musicBus: () => ({}), setMusicActive() {},
      renderOffline: async (o) => { live++; peak = Math.max(peak, live); order.push(o.id); await new Promise((r) => setTimeout(r, 2)); live--; return fakeBuf(Math.ceil(o.len * o.rate)); } };
    const E = createMusicEngine(fa);
    for (const id of ['map1', 'win', 'lose', 'rest']) E.prefetch(id);
    E.play('battle');
    await E.whenReady('rest');
    check('引擎：渲染串行（同时最多 1 首），play 要的插到队首', peak === 1 && order.indexOf('mus.battle.base') < order.indexOf('mus.win.base') && order[0] === 'mus.map1.base', { peak, order });
    E.play('elite', { noRender: true });
    check('引擎：noRender 且没排过 → 不开渲染、不换曲', !E.state().cached.includes('elite') && E.state().cur === 'battle', E.state());
    for (const id of ['menu', 'boss1', 'boss2', 'map2', 'map3', 'elite', 'boss3']) E.prefetch(id);
    await E.whenReady('boss3');
    const st = E.state(), loops = st.cached.filter((k) => !bank.TRACKS[k].oneShot && k !== 'menu');
    check('引擎：最多留 6 首循环（主菜单常驻、正在放的不丢、短乐句常驻）', loops.length <= 6 && st.cached.includes('menu') && st.cached.includes('battle') && st.cached.includes('win'), st.cached);
    E.setPaused(true); const n0 = order.length; E.prefetch('ending');
    await new Promise((r) => setTimeout(r, 20));
    check('引擎：页面隐藏时不开新渲染，回来接着排', order.length === n0 && E.state().queued.includes('ending'), E.state());
    E.setPaused(false); await E.whenReady('ending');
    check('引擎：恢复后渲完', E.state().ready.includes('ending'));
    // 选曲器：没有 scene（?enc= 调试战斗）时首次交互不渲染任何曲目；有 scene 后才排首批
    const subs = {}, st2 = [];
    let go; const started = new Promise((r) => { go = r; });
    const fb = Object.assign({}, fa, { whenStarted: () => started, on: (t, f) => { subs[t] = f; }, onState: (f) => st2.push(f) });
    order.length = 0;
    const M = DIR.createMusic(fb);
    go(); await new Promise((r) => setTimeout(r, 30));
    check('选曲器：没有 scene 时首次交互不渲染', order.length === 0 && !M.engine.state().cached.length, order);
    subs.scene({ scene: 'menu', screen: 'title', act: null, inRun: false, battle: null });
    await M.engine.whenReady('lose');
    check('选曲器：有 scene 后排首批（主菜单 → 第一幕地图 → 胜负短乐句）', order[0] === 'mus.menu.base' && ['mus.map1.base', 'mus.win.base', 'mus.lose.base'].every((k) => order.includes(k)) && !order.some((k) => /battle|elite|boss/.test(k)), order);
    order.length = 0;
    subs.scene({ scene: 'map', screen: 'map', act: 1, inRun: true, battle: null });
    await new Promise((r) => setTimeout(r, 30));
    const curMap = M.engine.state().cur;
    subs.scene({ scene: 'map', screen: 'shop', act: 1, inRun: true, battle: null });
    await new Promise((r) => setTimeout(r, 30));
    check('选曲器：地图换上已渲好的地图曲；商店（静止画面、营地曲没渲过）不开新渲染、地图曲继续', order.length === 0 && curMap === 'map1' && M.engine.state().cur === 'map1', [order, curMap, M.engine.state()]);
    subs.scene({ scene: 'fold', screen: 'battle', act: 1, inRun: true, battle: { enc: 'E1', tier: 'elite' } });
    await M.engine.whenReady('rest');
    check('选曲器：进精英战的跃迁 → 先渲精英曲，再渲营地曲', order[0] === 'mus.elite.base' && order.includes('mus.rest.base'), order);
    // 空闲期预渲染（whenPreloaded）先于首次交互：首批照排，渲好后等首次交互才起播
    let goS, goP, bus = null; const sP = new Promise((r) => { goS = r; }), pP = new Promise((r) => { goP = r; });
    const fc = Object.assign({}, fa, { whenStarted: () => sP, whenPreloaded: () => pP, musicBus: () => bus, on: (t, f) => { subs[t] = f; }, onState() {} });
    order.length = 0;
    const M2 = DIR.createMusic(fc);
    subs.scene({ scene: 'menu', screen: 'title', act: null, inRun: false, battle: null });
    goP(); await new Promise((r) => setTimeout(r, 10)); await M2.engine.whenReady('lose');
    check('选曲器：空闲期预渲染开始后就排首批（不等首次交互），但还不起播', ['mus.menu.base', 'mus.map1.base', 'mus.win.base'].every((k) => order.includes(k)) && M2.engine.state().cur === null, [order, M2.engine.state()]);
    bus = {}; goS(); await new Promise((r) => setTimeout(r, 30));
    check('选曲器：首次交互时接上主菜单曲', M2.engine.state().cur === 'menu', M2.engine.state());
  }
}

/* ========== 10. 界面文案（不开浏览器，只查字符串） ========== */
{
  const W = await import('../../src/menu/meta_screen.js');
  resetMeta({ pts: 130, segs: 2, runs: 9, wins: 1, ascMax: 3, ascLast: 2, ascRec: { 0: { runs: 8, wins: 1, best: 299 }, 2: { runs: 1, wins: 0, best: 105 } } });
  const A = { menu: {}, render() {} };
  for (const tab of ['unl', 'seg', 'asc', 'cos']) {
    A.menu.metaTab = tab;
    const h = W.meta.render(A);
    check(`归途星图 · ${tab} 页：无 undefined / NaN、有 data-ts`, !/undefined|NaN|\[object/.test(h) && h.includes('data-ts="runMeta"'), h.slice(0, 200));
  }
  check('解锁页：已解锁 / 下一档都标出', (A.menu.metaTab = 'unl', W.meta.render(A)).includes('is-next'));
  const pk = W.ascPickerHTML(A, '');
  check('选角页进阶条：默认停在上一局选的进阶 2，能升到 3', pk.includes('data-asc="2"') && W.pickedAsc(A) === 2);
  W.ascActs.ascUp(A); W.ascActs.ascUp(A);
  check('进阶条：最高只能到已开放的 3', W.pickedAsc(A) === 3);
  check('局域网客户端：进阶条两边都是 data-off', (W.ascPickerHTML(A, '进阶由主机选').match(/data-off/g) || []).length === 2);
  resetMeta({});
  check('没开放进阶：选角页不显示进阶条', W.ascPickerHTML({ menu: {} }, '') === '');
  const run = flow.newRun(91, CH, 'single', { asc: 4 }); run.st.elites = 1; run.path = ['S', 'a', 'b']; run.floor = 2; flow.finishRun(run, false);
  const acc = W.resultAccountHTML(run, run.result);
  check('结算「账」：进阶加成一行、无 undefined', acc.includes('进阶 4') && !/undefined|NaN/.test(acc), acc);
  check('虫洞说明：进阶 5 起写明回复比例', W.ascWormNote({ asc: 5 }).includes(`${AS.ASC_VAL.wormPct * 100}%`) && W.ascWormNote({ asc: 4 }) === '');
}

/* ========== 星绘卡面（局外收藏，2026-11-22）：规则、确定性、保底、补偿、领取、迁移、偏好 ========== */
{
  const SK = await import('../../src/run/skins.js');
  SK.setSkinCollect(true);   // 收藏开关当前关着（生图卡面默认显示）；这里测的是收藏系统本身，打开再测
  const SA = await import('../../src/battle/cards/art/skins.js');
  const R = SK.SKIN_RULES;
  const SK_TOTAL = SA.SKIN_IDS.length;
  check(`卡面：${SK_TOTAL} 张（≥ 62）、全是卡表里的卡、品级都是 RARITY 键`, SK_TOTAL >= 62 && SA.SKIN_IDS.every((id) => core.CARDS[id] && core.RARITY[core.CARDS[id].rarity]), SK_TOTAL);
  check(`卡面：按品级分组合计 = ${SK_TOTAL}`, Object.values(SK.SKINS_BY_RARITY).reduce((t, a) => t + a.length, 0) === SK_TOTAL);
  check('掉率：首领 > 精英；进阶抬高、封顶', SK.dropChance('boss', 0, 0) > SK.dropChance('elite', 0, 0) && SK.dropChance('elite', 5, 0) > SK.dropChance('elite', 0, 0) && SK.dropChance('elite', 99, 0) <= R.chance.elite + R.ascChanceCap + 1e-9);
  check('掉率：普通战 / 异变战不掉', SK.dropChance('fight', 0, 0) === 0 && SK.dropChance('anomaly', 0, 0) === 0);
  check('保底：连续 pity 场没掉 → 必掉', SK.dropChance('elite', 0, R.pity) === 1 && SK.dropChance('elite', 0, R.pity - 1) < 1);
  const w0 = SK.rarityWeights(0), w9 = SK.rarityWeights(9);
  check('品级权重：进阶越高稀有越多、普通越少', w9.rare > w0.rare && w9.uncommon > w0.uncommon && w9.common < w0.common, { w0, w9 });
  // 确定性：同一种子 + 同一场 + 同一座位 → 同样的结果；座位不同 → 不同的流
  const a = SK.skinRng(123, 4, 'p1'), b = SK.skinRng(123, 4, 'p1'), c2 = SK.skinRng(123, 4, 'p2');
  const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c2(), c2(), c2()];
  check('掷骰确定：同钥匙同结果、座位不同流不同', J(sa) === J(sb) && J(sa) !== J(sc));
  // 保底：一直掷不中（rnd 恒 0.999）也会在第 pity+1 场掉
  { const sk = SK.migrateSkins({}); let n = 0, got = null; const hi = () => 0.999;
    while (n < R.pity + 3 && !got) { n++; const r = SK.rollSkin(hi, { kind: 'elite', asc: 0, chars: [] }, sk); SK.applySkin(sk, r, 'k' + n); if (r.drop) got = r; }
    check(`保底：最多 ${R.pity + 1} 场精英必掉 1 张`, !!got && n === R.pity + 1 && got.pity === true, { n, got }); }
  // 稀有保底：连续 rarePity−1 张非稀有后，下一张一定是稀有
  { const sk = SK.migrateSkins({ noRare: R.rarePity - 1 }); const r = SK.rollSkin(() => 0.01, { kind: 'boss', asc: 0, chars: [] }, sk);
    check('稀有保底：下一张必是稀有', r.drop && r.rarity === 'rare' && r.rarePity, r); }
  // 重复 → 星图点；连续 2 次重复后必出新卡
  { const all = SK.SKINS_BY_RARITY.common; const sk = SK.migrateSkins({ own: all.slice(0, all.length - 1) });
    const r = SK.rollSkin(() => 0.0, { kind: 'boss', asc: 0, chars: [] }, Object.assign({}, sk, { dup: R.dupStreakForce }));
    check('连续重复后：同品级还有没收的就一定给新的', r.drop && r.rarity === 'common' && !r.dup && r.id === all[all.length - 1], r);
    const full = SK.migrateSkins({ own: SA.SKIN_IDS.slice() });
    const d = SK.rollSkin(() => 0.0, { kind: 'boss', asc: 0, chars: [] }, full);
    check('收齐后再掉 = 重复 → 按品级转星图点', d.drop && d.dup && d.pts === R.dupPts[d.rarity], d);
    const m = { pts: 10, skins: full };
    const run = { seed: 77, battlesDone: 3, asc: 0, skinDrop: { k: 'boss', n: 3 }, P: { p1: { ch: 'lutia' }, p2: { ch: 'gunner' } } };
    // 找一把会掉的种子（首领 60%）
    let rec = null; for (let s = 1; s < 50 && !(rec && rec.drop); s++) { run.seed = s; m.skins = SK.migrateSkins({ own: SA.SKIN_IDS.slice() }); m.pts = 10; rec = SK.claimSkinDrop(m, run, 'p1'); }
    check('领取：重复补偿加到局外星图点', rec && rec.drop && rec.dup && m.pts === 10 + rec.pts && m.skins.pts === rec.pts, { rec, pts: m.pts }); }
  // 领取幂等、过期不领、按座位分钥匙
  { const m = M.migrateMeta({});
    const run = { seed: 4242, battlesDone: 5, asc: 0, skinDrop: { k: 'boss', n: 5 }, P: { p1: { ch: 'lutia' }, p2: { ch: 'gunner' } } };
    const r1 = SK.claimSkinDrop(m, run, 'p1'), n1 = m.skins.log.length, r2 = SK.claimSkinDrop(m, run, 'p1');
    check('领取幂等：同一把钥匙第二次只返回原记录', r1 && r1.fresh && r2 && !r2.fresh && m.skins.log.length === n1 && J(Object.assign({}, r1, { fresh: 0, prog: 0 })) === J(Object.assign({}, r2, { fresh: 0, prog: 0 })), { r1, r2 });
    const r3 = SK.claimSkinDrop(m, run, 'p2');
    check('领取：座位不同 = 不同钥匙（局域网各领各的）', r3 && r3.key !== r1.key);
    run.battlesDone = 6;
    check('领取：过了这一场（下一场胜利后）不再领旧的', SK.claimSkinDrop(m, run, 'p1') === null && SK.pendingDrop(run) === null);
    check('领取：普通战不记掉落', SK.pendingDrop({ battlesDone: 2, skinDrop: { k: 'fight', n: 2 } }) === null); }
  // flow：精英 / 首领胜利记 run.skinDrop，不动局内随机流；普通战不记
  { const run = flow.newRun(5150, CH, 'single'); const R0 = J(run.rs);
    run.step = { t: 'battle', kind: 'elite', enc: Object.keys(core.ENCOUNTERS)[0] };
    const res = { hp: { p1: run.P.p1.hp, p2: run.P.p2.hp }, down: { p1: false, p2: false }, passed: { p1: run.P.p1.hp, p2: run.P.p2.hp } };
    const runA = JSON.parse(J(run)), runB = JSON.parse(J(run));
    flow.battleWon(runA, res, null);
    delete runB.skinDrop; flow.battleWon(runB, res, null);
    check('flow：精英胜利记 run.skinDrop = {k, n}', runA.skinDrop && runA.skinDrop.k === 'elite' && runA.skinDrop.n === runA.battlesDone, runA.skinDrop);
    const strip = (r) => { const o = JSON.parse(J(r)); delete o.skinDrop; return J(o); };
    check('flow：记掉落不动局内随机流 / 其余状态逐位一致', strip(runA) === strip(runB) && J(runA.rs) !== R0);
    const runC = JSON.parse(J(run)); runC.step.kind = 'fight'; flow.battleWon(runC, res, null);
    check('flow：普通战不记掉落', !runC.skinDrop); }
  // 迁移 + 偏好
  { const m = M.migrateMeta({ pts: 1, skins: { own: ['fullMoon', 'nope', 'fullMoon'], use: { fullMoon: false }, auto: true } });
    check('迁移：skins 补缺省、去掉不认识 / 重复的卡面', J(m.skins.own) === J(['fullMoon']) && m.skins.dry === 0 && Array.isArray(m.skins.log), m.skins);
    check('迁移：旧档没有 skins → 缺省（auto 开）', M.migrateMeta({}).skins.auto === true && M.migrateMeta({}).skins.own.length === 0);
    check('偏好：逐张关掉的不用、没写的跟一键默认', !SK.skinInUse(m.skins, 'fullMoon') && !SK.skinInUse(m.skins, 'starMark'));
    m.skins.own.push('starMark');
    check('偏好：拥有 + auto → 默认用', SK.skinInUse(m.skins, 'starMark'));
    SK.toggleSkin(m.skins, 'fullMoon'); check('切换：逐张改成用 = 和默认一致就不单独记', SK.skinInUse(m.skins, 'fullMoon') && m.skins.use.fullMoon === undefined, m.skins.use);
    SK.setSkinAuto(m.skins, false); check('一键默认关：已拥有的都回程序卡面、清掉逐张选择', !SK.skinInUse(m.skins, 'fullMoon') && !SK.skinInUse(m.skins, 'starMark') && !Object.keys(m.skins.use).length);
    check('切换：没拥有的不改', SK.toggleSkin(m.skins, 'heartBlast') === false && m.skins.use.heartBlast === undefined);
    resetMeta(m); flow.loadMeta();
    check('flow.loadMeta 同步偏好到卡面（auto 关 → 不用星绘）', !SA.skinOn('fullMoon'));
    m.skins.auto = true; flow.saveMeta(m);
    check('flow.saveMeta 同步偏好（auto 开 → 用星绘）、没拥有的不用', SA.skinOn('fullMoon') && !SA.skinOn('heartBlast'));
    const rev = SA.skinRev(); flow.loadMeta();
    check('偏好没变：版本号不动（卡面缓存不白失效）', SA.skinRev() === rev);
    resetMeta({}); flow.loadMeta(); }
  // 进度
  { const p = SK.skinProgress({ own: SK.SKINS_BY_RARITY.rare.slice(0, 2) });
    check(`进度：稀有 2 / ${SK.SKINS_BY_RARITY.rare.length}、合计 2 / ${SK_TOTAL}`, p.got === 2 && p.total === SK_TOTAL && p.by.rare.got === 2, p); }
  // 收齐节奏（模拟 200 次）：随星绘卡面总数按比例放宽上限，不会 20 局内集齐
  { const rs = []; for (let i = 1; i <= 200; i++) rs.push(SK.simulateCollect(i * 7919, { asc: 0 }).runs); rs.sort((x, y) => x - y);
    const mean = rs.reduce((t, x) => t + x, 0) / rs.length;
    const meanMax = Math.ceil(70 * SK_TOTAL / 62), p90Max = Math.ceil(80 * SK_TOTAL / 62);
    check(`收齐节奏：平均 ${mean.toFixed(1)} 局（30–${meanMax}）、最快 ${rs[0]} 局 ≥ 20、p90 ${rs[180]} ≤ ${p90Max}`, mean >= 30 && mean <= meanMax && rs[0] >= 20 && rs[180] <= p90Max, { mean, min: rs[0], p90: rs[180] }); }
}

if (process.env.SELFCHECK) check('SELFCHECK：故意失败', false);
console.log(`${fail ? 'FAIL' : 'PASS'} 局外成长 / 进阶 / 配乐单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
