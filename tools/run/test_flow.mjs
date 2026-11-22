// 局内流程纯 Node 自测（不开浏览器，约 1 秒）：开局 → 地图 → 逐节点走到首领（战斗结果用假数据）→ 结算。
// 运行：node tools/run/test_flow.mjs [局数=30]
// 检查：地图生成约束、坐标表、开局配置、每类步骤都能走通、奖励 / 商店 / 遗物抽取结果合法、存档可 JSON 往返、同种子结果确定。
import * as flow from '../../src/run/flow.js';
import { rngOf } from '../../src/run/rng.js';
import { colOf, nodeXY, threadPath, routeTo } from '../../src/run/map.js';
import { cardDef, battleConfig, toCoreDeck, startConfig, relicDef, charOpen } from '../../src/run/core_adapter.js';
import { ACT1_MAP } from '../../src/run/data/act1_map.js';
import { eventById, resolveEvent } from '../../src/run/events.js';
import * as core from '../../src/core/index.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } };
const fx = { toast() {}, gain() {} };
const N = Number(process.argv[2] || 30);
const seen = {};

// —— 坐标表 ——
for (let c = 1; c <= 10; c++) check(`坐标表第 ${c} 列 6 道`, (ACT1_MAP.slots[c] || []).length === 6);
check('坠落点 / 首领坐标', ACT1_MAP.start.length === 2 && ACT1_MAP.boss.length === 2);

// —— 开局配置 ——
for (const ch of ['lutia', 'gunner']) {
  const s = startConfig(ch);
  check(`${ch} 起始牌组 10 张`, s.deck.length === 10, s.deck);
  check(`${ch} 起始牌都在卡表`, s.deck.every((id) => cardDef(id)), s.deck);
  check(`${ch} 起始遗物`, s.relics.length === 1 && relicDef(s.relics[0]), s.relics);
}

function playRun(seed, chars, pickPolicy) {
  const run = flow.newRun(seed, chars, 'single');
  check('开局停在物资', run.step && run.step.t === 'box' && run.step.items.length === flow.landingCount(run, 1));   // 结识牧风人同伴后 4 → 5 件（局外成长，src/run/meta.js）
  let guard = 0;
  while (guard++ < 400) {
    const st = run.step;
    if (!st) {
      const kids = run.map.kids[run.pos] || [];
      if (!kids.length) { check('地图走到头前应已遇首领', false, run.pos); break; }
      const k = pickPolicy(run, kids);
      flow.enterNode(run, k, fx);
      continue;
    }
    seen[st.t] = (seen[st.t] || 0) + 1;
    if (st.t === 'result') break;
    if (st.t === 'box') { st.own.p1 = 0; st.own.p2 = 1; for (const p of flow.PIDS) { const it = st.items[st.own[p]]; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), fx); else flow.addRelic(run, p, flow.relicItem(it.id), fx); } flow.nextStep(run); continue; }
    if (st.t === 'battle') {
      const cfg = battleConfig(run, st.enc, 1);
      check('开战配置：遭遇存在', !!core.ENCOUNTERS[cfg.enc], cfg.enc);
      let r;
      try { r = core.createBattle(cfg); } catch (e) { check('core.createBattle 接受局内配置', false, e.message); }
      check('core 开战成功', !!(r && r.state), st.enc);
      const hp = { p1: Math.max(0, cfg.hp.p1 - 12), p2: Math.max(0, cfg.hp.p2 - 30) };
      flow.battleWon(run, { won: true, hp, down: { p1: false, p2: hp.p2 <= 0 }, passed: cfg.hp }, fx);
      continue;
    }
    if (st.t === 'reward') {
      for (const p of flow.PIDS) {
        const c = st.cols[p];
        if (st.kind === 'card') check('奖励卡都在卡表', c.opts.every((x) => cardDef(x.id)), c.opts);
        if (!c.none) { c.pick = c.opts[0].id; c.done = true; }
      }
      for (const p of flow.PIDS) { const c = st.cols[p]; if (c.none || !c.pick) continue; if (st.kind === 'card') flow.addCard(run, p, c.pick); else if (st.kind === 'item') flow.gainItem(run, p, c.pick, fx); else flow.addRelic(run, p, flow.relicItem(c.pick), fx); }   // v1.8 星露奖励
      flow.nextStep(run); continue;
    }
    if (st.t === 'shop') {
      check('商店货架各 5 张', st.shelf.p1.length === 5 && st.shelf.p2.length === 5, [st.shelf.p1.length, st.shelf.p2.length]);
      check('共享柜台 3 件遗物', st.cr.length === 3 && st.cr.every((w) => relicDef(w.id)), st.cr);
      flow.nextStep(run); continue;
    }
    if (st.t === 'split') { flow.nextStep(run); continue; }
    if (st.t === 'camp') { flow.nextStep(run); continue; }
    if (st.t === 'chest') { flow.pushFront(run, [flow.mkRelicBox(run, rngOf(run), 't', 's', [40, 45, 15])]); flow.nextStep(run); continue; }
    if (st.t === 'event') {
      const ev = eventById(st.ev);
      const ch = ev.st === 'joint' || ev.st === 'claim' ? { k: ev.opts[0].k, who: ev.opts[0].who ? 'p1' : null } : { p1: ev.opts[0].k, p2: ev.opts[ev.opts.length - 1].k };
      const out = resolveEvent(run, rngOf(run), ev, ch, fx);
      check('事件结算有结果行', out.res.length > 0, ev.id);
      flow.nextStep(run); flow.pushFront(run, out.after); if (!run.step && run.steps.length) flow.nextStep(run);
      continue;
    }
    if (st.t === 'pick' || st.t === 'frag') { flow.nextStep(run); continue; }
    if (st.t === 'worm') { flow.finishRun(run, true); continue; }
    check('未知步骤 ' + st.t, false); flow.nextStep(run);
  }
  return run;
}

for (let i = 0; i < N; i++) {
  const seed = 1000 + i;
  const chars = i % 2 ? { p1: 'gunner', p2: 'lutia' } : { p1: 'lutia', p2: 'gunner' };
  const pol = (run, kids) => kids[Math.floor(rngOf({ seed, rs: { x: seed * 31 + run.path.length } }).rnd('x') * kids.length)];
  const run = playRun(seed, chars, pol);
  check(`第 ${i} 局走到结算`, run.step && run.step.t === 'result' && run.result && run.result.win, run.step);
  check(`第 ${i} 局经过首领`, run.path.includes('B'));
  // 地图约束
  const m = run.map;
  check('第 1 列全是普通战', m.nodes.filter((k) => k.startsWith('1,')).every((k) => m.type[k] === 'F'));
  check('第 6 列全是宝箱', m.nodes.filter((k) => k.startsWith('6,')).every((k) => m.type[k] === 'T'));
  check('第 10 列全是营地', m.nodes.filter((k) => k.startsWith('10,')).every((k) => m.type[k] === 'C'));
  check('每个节点都能从坠落点到达', m.nodes.every((k) => routeTo(m, 'S', k)));
  check('所有节点坐标在图内', ['S', 'B', ...m.nodes].every((k) => { const [x, y] = nodeXY(k); return x > 0 && y > 0 && x < 2300 && y < 768; }));
  check('星丝路径可生成', Object.keys(m.kids).every((a) => m.kids[a].every((b) => /^M/.test(threadPath(a, b, 20, 20).d))));
  check('存档 JSON 往返', JSON.stringify(JSON.parse(JSON.stringify(run))) === JSON.stringify(run));
}
// 确定性
const a = flow.newRun(77, { p1: 'lutia', p2: 'gunner' }), b = flow.newRun(77, { p1: 'lutia', p2: 'gunner' });
check('同种子开局与地图一致', JSON.stringify(a) === JSON.stringify(b));
// 牌组换算：诅咒不进战斗、升级随牌走
const sub = toCoreDeck([{ id: 'twinBurst', up: false }, { id: 'curse1', up: false }, { id: 'strike', up: true }]);
check('诅咒随 core 进战斗（core 有 curse1 时）、升级随牌走', (core.CARDS.curse1 ? sub.length === 3 && sub[1] === 'curse1' : sub.length === 2) && sub[0] === 'twinBurst' && sub[sub.length - 1].id === 'strike' && sub[sub.length - 1].up === 1, sub);
check('诺瓦锁定由 core 数据决定', !charOpen('nova') && charOpen('lutia') && charOpen('gunner'));
// 首局第 0 层（局内流程 §1.7）：局外 0 局 → 每人从自己面前的 2 件里挑 1 件；之后 → 共享桌面。同一次洗牌（随机消耗相同），首局只跳过共鸣物资
{
  const keep = localStorage.getItem('ts_run_meta_v1');
  localStorage.removeItem('ts_run_meta_v1');
  const f1 = flow.newRun(91, { p1: 'lutia', p2: 'gunner' });
  localStorage.setItem('ts_run_meta_v1', JSON.stringify({ runs: 1 }));
  const f2 = flow.newRun(91, { p1: 'lutia', p2: 'gunner' });
  if (keep != null) localStorage.setItem('ts_run_meta_v1', keep); else localStorage.removeItem('ts_run_meta_v1');
  const s1 = f1.step, s2 = f2.step, nonRes = (st) => st.items.filter((it) => !flow.supplyDef(it.supply).res).map((it) => it.supply);
  check('首局第 0 层：每人面前 2 件、没有共鸣物资', f1.firstRun && s1.items.length === 4 && JSON.stringify(s1.mine) === '{"p1":[0,2],"p2":[1,3]}' && nonRes(s1).length === 4, s1);
  check('第二局起：共享桌面（没有 mine）', !f2.firstRun && !s2.mine && s2.items.length === flow.landingCount(f2, 1));
  check('首局与第二局同一次洗牌：第二局的非共鸣件是首局 4 件的前缀', nonRes(s2).length >= 3 && nonRes(s2).every((k, i) => k === nonRes(s1)[i]), [nonRes(s1), nonRes(s2)]);
  check('首局第 0 层：地图、物资随机流和第二局逐位一致（只多跳过共鸣件，不多耗随机数；首领在首局固定伊瑟不抽）', JSON.stringify(f1.map) === JSON.stringify(f2.map) && f1.rs.relic === f2.rs.relic, [f1.rs.relic, f2.rs.relic]);
}
// —— 援护 notFor ['gunner']（主管 2026-11-21）：柜台买不了 / 不能买给菲尔、交换交不到她手里；露缇亚照常 ——
{
  const SH = await import('../../src/run/shop.js');
  const { transferWhy, forWhy } = await import('../../src/run/core_adapter.js');
  const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
  run.P.p1.gold = run.P.p2.gold = 999;
  const nm = (p) => run.P[p].ch;
  const st = { t: 'shop', cc: [{ id: 'cover', price: 50, sold: false, to: null }], cr: [], shelf: { p1: [], p2: [] }, gave: { p1: 0, p2: 0 }, want: { p1: [], p2: [] } };
  check('援护：菲尔自己买柜台的援护 → 拒绝', /援护/.test(SH.buyWhy(run, st, 'cc', 0, 'p2', 'p2', nm)), SH.buyWhy(run, st, 'cc', 0, 'p2', 'p2', nm));
  check('援护：露缇亚替菲尔买 → 拒绝', /援护/.test(SH.buyWhy(run, st, 'cc', 0, 'p1', 'p2', nm)));
  check('援护：露缇亚自己买 / 菲尔替露缇亚买 → 可以', SH.buyWhy(run, st, 'cc', 0, 'p1', 'p1', nm) === '' && SH.buyWhy(run, st, 'cc', 0, 'p2', 'p1', nm) === '', [SH.buyWhy(run, st, 'cc', 0, 'p1', 'p1', nm), SH.buyWhy(run, st, 'cc', 0, 'p2', 'p1', nm)]);
  check('援护：不能送给菲尔、能送给露缇亚', !!transferWhy('cover', 'gift', 'gunner') && !transferWhy('cover', 'gift', 'lutia') && !!forWhy('cover', 'gunner'));
  run.P.p1.deck.push({ u: 9999, id: 'cover', up: false });
  const n2 = run.P.p2.deck.length, msg = flow.applyPick(run, { mode: 'give', pid: 'p1', toCh: 'gunner' }, run.P.p1.deck.find((x) => x.u === 9999));
  check('援护：信物交换交不到菲尔手里（提示并取消，两人牌组不变）', msg[0] === '!' && run.P.p2.deck.length === n2 && run.P.p1.deck.some((x) => x.u === 9999), msg);
}
// —— 规则核心修 bug 岗 2026-11-21：加最大生命的物资 / 遗物去重 ——
{
  // 「备用护甲」（maxhp 物资）：拿了以后留在遗物栏；局内最大生命 +8，而且开战配置把 83 交给 core（旧口径截到 75，战斗里 +8 不生效）
  const run = flow.newRun(11, { p1: 'lutia', p2: 'gunner' }, 'single');
  const P = run.P.p1, mx0 = P.maxHp, n0 = P.relics.length;
  flow.applySupply(run, 'p1', flow.supplyDef('armor'), fx);
  check('备用护甲：最大生命 +8、生命 +8', P.maxHp === mx0 + 8 && P.hp === mx0 + 8, [P.maxHp, P.hp]);
  check('备用护甲：拿了以后留在遗物栏（物资桌上画的是遗物牌）', P.relics.length === n0 + 1 && P.relics.some((r) => r.key === 'armor' && r.supply && r.name === '备用护甲'), P.relics);
  const cfg = battleConfig(run, 'E1', 123);
  check('开战配置：生命 / 最大生命按局内值交给 core（不截到 75）', cfg.hp.p1 === mx0 + 8 && cfg.maxHp.p1 === mx0 + 8 && cfg.maxHp.p2 === run.P.p2.maxHp, [cfg.hp, cfg.maxHp]);
  const S = core.createBattle(cfg).state;
  check('战斗里 1P 最大生命 = 局内最大生命，生命满', S.players.p1.maxHp === mx0 + 8 && S.players.p1.hp === mx0 + 8 && S.players.p2.maxHp === core.RULES.maxHp, [S.players.p1.hp, S.players.p1.maxHp, S.players.p2.maxHp]);
  check('不给 maxHp 的开战配置（模拟 / 调试入口）照旧用 RULES.maxHp', core.createBattle({ enc: 'E1', seed: 1, decks: { p1: ['strike'], p2: ['strike'] } }).state.players.p1.maxHp === core.RULES.maxHp);
  // 战后折回：交给 core 83、打完剩 70 → 局内 70（旧口径交 75、剩 70 → 局内 83 − 5 = 78，战斗里却只有 75 血可扣）
  run.step = { t: 'battle', kind: 'fight', enc: 'E1' };
  flow.battleWon(run, { hp: { p1: mx0 + 8 - 13, p2: run.P.p2.hp }, down: { p1: false, p2: false }, passed: { p1: cfg.hp.p1, p2: cfg.hp.p2 } }, fx);
  check('战后折回：局内生命 = 战斗结束时的生命', P.hp === mx0 + 8 - 13, P.hp);
  check('备用护甲留在遗物栏、不进战斗配置', !battleConfig(run, 'E1', 5).relics.p1.includes('armor'));
  // 存档往返后还在
  const back = flow.migrateRun(JSON.parse(JSON.stringify(run)));
  check('读档后备用护甲仍在遗物栏、最大生命不变', back.P.p1.relics.some((r) => r.key === 'armor') && back.P.p1.maxHp === mx0 + 8);
}
{
  // 已有的遗物不再出现：星匣 / 商店 / 事件按两人合计去重（池里遗物带 id，物资 / 事件遗物只有 key 也算）；首领遗物跨幕不再摆出已有的
  const { ownedRelicIds, teamRelicIds, rollBossRelics } = await import('../../src/run/rules_local.js');
  const run = flow.newRun(21, { p1: 'lutia', p2: 'gunner' }, 'single');
  flow.applySupply(run, 'p1', flow.supplyDef('shieldCore'), fx);
  check('只有 key 的物资遗物也算"已有"', ownedRelicIds(run, 'p1').includes('shieldCore'), ownedRelicIds(run, 'p1'));
  const R = rngOf(run);
  const bossAll = core.relicPoolIds([run.P.p1.ch, run.P.p2.ch], { boss: true, act: 1 });
  flow.addRelic(run, 'p1', flow.relicItem(bossAll[0]));
  flow.addRelic(run, 'p2', flow.relicItem(bossAll[1]));
  run.act = 2;
  for (let i = 0; i < 30; i++) {
    const ids = rollBossRelics(run, R);
    if (ids.includes(bossAll[0]) || ids.includes(bossAll[1])) { check('首领遗物：已有的不再摆出来', false, ids); break; }
  }
  check('首领遗物：去重后仍有 4 件可选', rollBossRelics(run, R).length === Math.min(4, bossAll.length - 2));
  // 第一幕谁都没有首领遗物：首领池与旧口径逐位一致（随机消耗不变）
  const r2 = flow.newRun(21, { p1: 'lutia', p2: 'gunner' }, 'single'), r3 = flow.newRun(21, { p1: 'lutia', p2: 'gunner' }, 'single');
  const own0 = teamRelicIds(r2);
  check('第一幕：首领池不受去重影响', JSON.stringify(rollBossRelics(r2, rngOf(r2))) === JSON.stringify(rngOf(r3).shuffle('relic', core.relicPoolIds([r3.P.p1.ch, r3.P.p2.ch], { boss: true, act: 1 }).filter((id) => !own0.includes(id))).slice(0, 4)));
  // 星匣 / 商店：已有的不出
  const owned = teamRelicIds(run);
  for (let i = 0; i < 20; i++) {
    const box = flow.mkRelicBox(run, R, 't', 's', [60, 30, 10]);
    const ids = box.items.map((x) => x.id).concat(box.bonus ? [box.bonus] : []);
    if (ids.some((id) => owned.includes(id))) { check('星匣：已有的遗物不再出现', false, ids); break; }
  }
  // 事件「两人各三选一」：两人的选项互不重复（否则两人各拿一件同名遗物）
  const ev = eventById(309);
  for (let i = 0; i < 12; i++) {
    const r = flow.newRun(300 + i, { p1: 'lutia', p2: 'gunner' }, 'single');
    r.act = 3;
    const out = resolveEvent(r, rngOf(r), ev, { k: 'B' }, fx);
    const rw = out.after.find((x) => x.t === 'reward' && x.kind === 'relic');
    const a = rw.cols.p1.opts.map((o) => o.id), b = rw.cols.p2.opts.map((o) => o.id);
    if (a.some((id) => b.includes(id))) { check('事件遗物三选一：两人的选项互不重复', false, [a, b]); break; }
    if (i === 11) check('事件遗物三选一：两人的选项互不重复（12 局）', true);
  }
}
// —— v1.8 星露（局内）：瓶位 / 掉落保底 / 拿取与替换 / 丢弃 / 战斗外用 / 商店 / 战果写回 / 事件 / 存档迁移 ——
{
  const { applyRunCmd } = await import('../../src/run/commands.js');
  const SH = await import('../../src/run/shop.js');
  const fresh = (seed) => { const r = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single'); r.step = null; r.steps = []; return r; };
  const cmd = (run, c) => applyRunCmd(run, c, fx);
  let run = fresh(901);
  check('星露：开局两人各 2 个空瓶位', ['p1', 'p2'].every((p) => JSON.stringify(run.P[p].items) === '[null,null]'), run.P.p1.items);
  // 掉落保底：普通战 20% 起，没掉 +10%、掉了 −10%；精英 +25%（v1.8 平衡）
  {
    const r = fresh(902), seq = [];
    for (let i = 0; i < 30; i++) { const p0 = r.itemP == null ? core.ITEM_DROP.base : r.itemP; const d = flow.rollItemDrop(r, false); seq.push(!!d); check('星露掉率：没掉 +10%、掉了 −10%', Math.abs(r.itemP - Math.max(0, Math.min(1, p0 + (d ? -0.1 : 0.1)))) < 1e-9, [p0, r.itemP, !!d]); }
    check('星露掉落：30 场里有掉有不掉', seq.some(Boolean) && seq.some((x) => !x), seq);
    { const q = fresh(904); q.itemP = 0.75; const g = flow.rollItemDrop(q, true);   // 0.75 + 精英 0.25 = 必掉
      check('星露掉落：精英掉率 +25%（0.75 + 0.25 = 必掉）、掉了照常 −10%', g && core.ITEMS[g.p1] && core.ITEMS[g.p2] && Math.abs(q.itemP - 0.65) < 1e-9, [g, q.itemP]); }
    const a = fresh(903), b = fresh(903);
    check('星露掉落：同种子结果确定', JSON.stringify([flow.rollItemDrop(a, false), flow.rollItemDrop(a, false)]) === JSON.stringify([flow.rollItemDrop(b, false), flow.rollItemDrop(b, false)]));
  }
  // 奖励步骤 kind 'item'：itemTake 放进空位 / 满了必须选替换或放弃 / 替换 / 放弃
  {
    run = fresh(904);
    run.step = flow.mkReward('星露', 'item', 0, { p1: ['lightDew'], p2: ['markDew'] });
    check('itemTake：放进第一个空位', cmd(run, { t: 'itemTake', pid: 'p1', id: 'lightDew' }).ok && run.P.p1.items[0] === 'lightDew' && run.step.cols.p1.locked && run.step.cols.p1.done, run.P.p1.items);
    check('itemTake：这一栏锁定后不能再拿', !cmd(run, { t: 'itemTake', pid: 'p1', id: 'lightDew' }).ok);
    run.P.p2.items = ['burnDew', 'bindDew'];
    check('itemTake：瓶位满了不给替换 → 拒绝', !cmd(run, { t: 'itemTake', pid: 'p2', id: 'markDew' }).ok);
    check('itemTake：替换第 2 瓶', cmd(run, { t: 'itemTake', pid: 'p2', id: 'markDew', replace: 1 }).ok && JSON.stringify(run.P.p2.items) === '["burnDew","markDew"]', run.P.p2.items);
    check('奖励：两栏都拿完能继续', cmd(run, { t: 'rnext', pid: 'p1' }).ok);
    run = fresh(905);
    run.step = flow.mkReward('星露', 'item', 0, { p1: ['swiftDew'], p2: ['stoneDew'] });
    check('itemTake：replace -1 = 放弃（有指令、栏位推进）', cmd(run, { t: 'itemTake', pid: 'p1', id: 'swiftDew', replace: -1 }).ok && run.P.p1.items.every((x) => x === null) && run.step.cols.p1.pick === 'skip' && run.step.cols.p1.done);
    check('itemTake：不在选项里的拿不了', !cmd(run, { t: 'itemTake', pid: 'p1', id: 'coreShard' }).ok);
    check('itemTake：瓶位下标不对 → 拒绝', !cmd(run, { t: 'itemTake', pid: 'p2', id: 'stoneDew', replace: 5 }).ok);
    // rpick + rnext 也能提交（满了进待处理）
    run.P.p2.items = ['burnDew', 'bindDew'];
    cmd(run, { t: 'rpick', pid: 'p2', who: 'p2', ref: 0 });
    cmd(run, { t: 'rnext', pid: 'p1' });
    check('奖励 rnext：瓶位满 → 进待处理 itemOffer', JSON.stringify(run.P.p2.itemOffer) === '["stoneDew"]', run.P.p2.itemOffer);
    check('待处理 itemTake：替换第 1 瓶并移出待处理', cmd(run, { t: 'itemTake', pid: 'p2', id: 'stoneDew', replace: 0 }).ok && run.P.p2.items[0] === 'stoneDew' && run.P.p2.itemOffer.length === 0, run.P.p2);
  }
  // 丢弃 / 战斗外用（只有回光星露；投给搭档 +50%）/ 战斗中不能
  {
    run = fresh(906);
    run.P.p1.items = ['lightDew', 'markDew'];
    run.P.p2.hp = 20;
    check('itemUseOut：刻星露战斗外不能用', !cmd(run, { t: 'itemUseOut', pid: 'p1', slot: 1, target: 'p1' }).ok);
    check('itemUseOut：回光投给搭档 +18', cmd(run, { t: 'itemUseOut', pid: 'p1', slot: 0, target: 'p2' }).ok && run.P.p2.hp === 38 && run.P.p1.items[0] === null, run.P.p2.hp);
    check('itemDrop：丢掉第 2 瓶', cmd(run, { t: 'itemDrop', pid: 'p1', slot: 1 }).ok && run.P.p1.items[1] === null);
    check('itemDrop：空瓶位 → 拒绝', !cmd(run, { t: 'itemDrop', pid: 'p1', slot: 1 }).ok);
    run.P.p1.items = ['lightDew', null]; run.step = { t: 'battle', enc: 'E1', kind: 'fight' };
    check('战斗中：itemUseOut / itemDrop 都拒绝', !cmd(run, { t: 'itemUseOut', pid: 'p1', slot: 0, target: 'p1' }).ok && !cmd(run, { t: 'itemDrop', pid: 'p1', slot: 0 }).ok);
  }
  // 战斗：开战配置带瓶位；战果写回（用掉的清空）；普通战胜利有概率多一步星露奖励、精英必有
  {
    run = fresh(907);
    run.P.p1.items = ['stoneDew', null];
    const st = { t: 'battle', enc: 'E1', kind: 'fight' }; run.step = st;
    const cfg = battleConfig(run, 'E1', 1);
    check('开战配置：items = 两人瓶位', JSON.stringify(cfg.items) === JSON.stringify({ p1: ['stoneDew', null], p2: [null, null] }), cfg.items);
    const B = core.createBattle(cfg).state;
    check('战斗状态：players[pid].items', JSON.stringify(B.players.p1.items) === '["stoneDew",null]');
    run.itemP = 1;   // 必掉
    flow.battleWon(run, { won: true, hp: cfg.hp, down: { p1: false, p2: false }, passed: cfg.hp, items: { p1: [null, null], p2: [null, null] } }, fx);
    check('战果写回：用掉的星露清空', run.P.p1.items.every((x) => x === null), run.P.p1.items);
    const kinds = [run.step].concat(run.steps).filter(Boolean).map((x) => x.t + ':' + (x.kind || ''));
    check('胜利：多一步星露奖励（kind item，两人各一瓶）', kinds.includes('reward:item') && [run.step].concat(run.steps).some((x) => x && x.kind === 'item' && x.cols.p1.opts.length === 1 && x.cols.p2.opts.length === 1), kinds);
    const r2 = fresh(908); r2.itemP = 0.75; r2.step = { t: 'battle', enc: 'H1', kind: 'elite' };
    const c2 = battleConfig(r2, 'H1', 1);
    flow.battleWon(r2, { won: true, hp: c2.hp, down: { p1: false, p2: false }, passed: c2.hp }, fx);
    check('精英：掉率 +25%（0.75 + 0.25 = 必掉）', [r2.step].concat(r2.steps).some((x) => x && x.kind === 'item'));
    check('旧战果（没有 items）：瓶位不变', JSON.stringify(r2.P.p1.items) === '[null,null]');
  }
  // v1.9 锻星：精英战选牌跳过 = 改为升级一张已有的牌（普通战不给）；两人一跳一拿 → 只给跳过的人插锻星步骤
  {
    const r = fresh(912); r.step = { t: 'battle', enc: 'L1', kind: 'elite' };
    const c = battleConfig(r, 'L1', 1);
    flow.battleWon(r, { won: true, hp: c.hp, down: { p1: false, p2: false }, passed: c.hp }, fx);
    const all = [r.step].concat(r.steps).filter(Boolean), card = all.find((x) => x.t === 'reward' && x.kind === 'card');
    check('精英战：卡牌奖励带 skipUp', card && card.skipUp === true, card && Object.keys(card));
    r.steps = r.steps.filter((x) => x !== card); r.step = card;
    check('跳过（p1）', cmd(r, { t: 'rskip', pid: 'p1', who: 'p1' }).ok);
    check('选牌（p2）', cmd(r, { t: 'rpick', pid: 'p2', who: 'p2', ref: 0 }).ok);
    const d0 = r.P.p1.deck.filter((x) => x.up).length;
    check('继续', cmd(r, { t: 'rnext', pid: 'p1' }).ok);
    check('跳过的人：插一步锻星（mode upgrade，pid p1）', r.step && r.step.t === 'pick' && r.step.mode === 'upgrade' && r.step.pid === 'p1' && !r.steps.some((x) => x && x.t === 'pick' && x.pid === 'p2'), r.step);
    const it = r.P.p1.deck.find((x) => flow.upgradable(r, x));
    check('锻星一张', it && cmd(r, { t: 'pkSel', pid: 'p1', u: it.u }).ok && cmd(r, { t: 'pkGo', pid: 'p1' }).ok && it.up && r.P.p1.deck.filter((x) => x.up).length === d0 + 1, it);
    const r3 = fresh(913); r3.step = { t: 'battle', enc: 'E1', kind: 'fight' };
    const c3 = battleConfig(r3, 'E1', 1);
    flow.battleWon(r3, { won: true, hp: c3.hp, down: { p1: false, p2: false }, passed: c3.hp }, fx);
    check('普通战：不带 skipUp（制作人只点名精英战）', [r3.step].concat(r3.steps).filter(Boolean).every((x) => !x.skipUp));
    void d0;
  }
  // 商店：每人货架 2 瓶（价格按品级）；买 'itp1'（满了可带 replace；不带进待处理）
  {
    run = fresh(909);
    run.P.p1.gold = 999;
    const st = flow.mkShop(run, rngOf(run)); run.step = st;
    check('商店：每人 2 瓶星露', ['p1', 'p2'].every((p) => st.items[p].length === 2 && st.items[p].every((w) => core.ITEMS[w.id] && w.price > 0 && !w.sold)), st.items);
    const w0 = st.items.p1[0];
    check('商店：买星露进瓶位', cmd(run, { t: 'buy', pid: 'p1', to: 'p1', where: 'itp1', i: 0 }).ok && run.P.p1.items[0] === w0.id && w0.sold && run.P.p1.gold === 999 - w0.paid, run.P.p1);
    run.P.p1.items = ['burnDew', 'bindDew'];
    check('商店：瓶位满带 replace 替换', cmd(run, { t: 'buy', pid: 'p1', to: 'p1', where: 'itp1', i: 1, replace: 0 }).ok && run.P.p1.items[0] === st.items.p1[1].id, run.P.p1.items);
    const a = flow.mkShop(fresh(910), rngOf(fresh(910))), b = flow.mkShop(fresh(910), rngOf(fresh(910)));
    check('商店：货架确定', JSON.stringify(a.items) === JSON.stringify(b.items));
  }
  // 事件 op item：随机一瓶 / 指定一瓶；结果 items
  {
    run = fresh(911);
    const out = resolveEvent(run, rngOf(run), { id: 'tItem', name: '测试', st: 'joint', opts: [{ k: 'A', fx: [{ op: 'item', to: 'both' }] }] }, { k: 'A' }, fx);
    check('事件：两人各得一瓶星露（out.items）', out.items.length === 2 && run.P.p1.items[0] && run.P.p2.items[0], out.items);
  }
  // 存档：JSON 往返、旧档（没有 items）迁移补空瓶位
  {
    run = fresh(912);
    run.P.p1.items = ['lightDew', null];
    const back = flow.migrateRun(JSON.parse(JSON.stringify(run)));
    check('存档往返：瓶位保留', JSON.stringify(back.P.p1.items) === '["lightDew",null]');
    const old = JSON.parse(JSON.stringify(run)); delete old.P.p1.items; delete old.P.p2.items;
    const m = flow.migrateRun(old);
    check('旧档迁移：补 2 个空瓶位', JSON.stringify(m.P.p1.items) === '[null,null]' && JSON.stringify(m.P.p2.items) === '[null,null]');
  }
}

// 战后复活比例：结算与战斗胜利面板同一个数（进阶 8 = ASC_VAL.reviveHpPct；修胜利面板写死"20%"，局内 UI 岗 2026-11-22）
{
  const r0 = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
  check('战后复活比例：无进阶 = 20%', Math.round(flow.revivePctOf(r0) * 100) === 20, flow.revivePctOf(r0));
  r0.asc = 8;
  check('战后复活比例：进阶 8 = 15%', Math.round(flow.revivePctOf(r0) * 100) === 15, flow.revivePctOf(r0));
}
console.log('步骤覆盖：', JSON.stringify(seen));
console.log(`${fails ? 'FAIL' : 'PASS'} test_flow：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
