import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as flow from '../../src/run/flow.js';
import { applyRunCmd } from '../../src/run/commands.js';
import { RIN_EVENTS, rinCampEvent } from '../../src/run/rin_events.js';
import { eventAllowed } from '../../src/run/events.js';
import { rollRelics } from '../../src/run/rules_local.js';
import { battleConfig } from '../../src/run/core_adapter.js';
import { createClientSession } from '../../src/net/session.js';
import { runSum } from '../../src/net/protocol.js';

const pair = { p1: 'gunner', p2: 'rin' };
const make = (chars = pair, mode = 'single', opts) => flow.newRun(412, chars, mode, opts);
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
function cmd(run, t, pid, args = {}) {
  const result = applyRunCmd(run, { t, pid, ...args }, undefined, run.mode === 'net' ? { by: pid } : undefined);
  assert.ok(result.ok, result.reason);
}
function vote(run, a, b) {
  cmd(run, 'evEach', 'p1', { who: 'p1', k: a });
  cmd(run, 'evEach', 'p2', { who: 'p2', k: b });
  cmd(run, 'evEachGo', 'p1');
  if (run.mode === 'net') cmd(run, 'evEachGo', 'p2');
  assert.equal(run.step.phase, 'done');
}

test('凛的出场组合、剧情机会与跨局解锁', () => {
  storage.clear();
  const run = make();
  assert.equal(run.flags.rinBond, 'rift');
  assert.equal(rinCampEvent(run, true), null);
  assert.equal(eventAllowed(make({p1: 'lutia', p2: 'gunner'}), RIN_EVENTS.lamp, 4), false);
  flow.nextAct(run);
  run.step = flow.mkEvent(RIN_EVENTS.lamp);
  vote(run, 'in', 'in');
  assert.equal(rinCampEvent(run, true), RIN_EVENTS.talk);
  run.step = flow.mkEvent(RIN_EVENTS.talk);
  vote(run, 'yes', 'no');
  assert.equal(run.flags.rinBond, 'thaw');
  flow.nextAct(run);
  const chest = run.map.nodes.find(id => run.map.type[id] === 'T');
  flow.enterNode(run, chest);
  assert.equal(flow.loadMeta().bond['gunner+rin'].truth, true);
  run.step = flow.mkEvent(RIN_EVENTS.talk);
  vote(run, 'yes', 'yes');
  cmd(run, 'evNext', 'p1');
  assert.equal(run.step.ev, RIN_EVENTS.token.id);
  cmd(run, 'evPick', 'p1', { k: 'A' });
  for (const seat of ['p1', 'p2']) assert.equal(run.P[seat].relics.filter(r => r.id === 'sharedEmberFrost').length, 1);
  assert.equal(flow.loadMeta().ach?.bingShi, undefined);
  assert.equal(make(pair, 'single', {rinMended: true}).flags.rinBond, 'rift');
  const lost = structuredClone(run);
  lost.step = { t: 'battle', kind: 'boss' };
  flow.finishRun(lost, false);
  assert.ok(lost.result.rinLoss);
  assert.equal(flow.loadMeta().ach?.bingShi, undefined);
  const hp = Object.fromEntries(['p1','p2'].map(p => [p, run.P[p].hp]));
  run.step = { t: 'battle', kind: 'boss', enc: run.bossId };
  flow.battleWon(run, { hp, passed: hp, down: {} });
  assert.ok(flow.loadMeta().ach.bingShi);
  assert.ok(run.steps.some(s => s.ev === RIN_EVENTS.ring.id));
  const replay = make({p1:'rin', p2:'gunner'}, 'single', {rinMended:true});
  assert.equal(replay.flags.rinBond, 'mended');
  assert.equal(replay.step.ev, RIN_EVENTS.token.id);
  assert.deepEqual(flow.restartRun(replay).step, replay.step);
  assert.equal(rinCampEvent(make(), true), RIN_EVENTS.talk);
  assert.equal(flow.restartRun(run).rinStart.truth, false);
});

test('双人投票与存档保留封星环，露缇亚路线独立', () => {
  storage.clear();
  const run = make({p1:'rin', p2:'lutia'}, 'net');
  assert.equal(run.flags.rinBond, undefined);
  run.step = flow.mkEvent(RIN_EVENTS.ring);
  assert.equal(applyRunCmd(run, {t:'evEach', pid:'p1', who:'p2', k:'open'}, undefined, {by:'p1'}).ok, false);
  vote(run, 'open', 'keep');
  assert.equal(run.flags.rinRings || 0, 0);
  for (let i = 0; i < 3; i++) {
    run.step = flow.mkEvent(RIN_EVENTS.ring);
    vote(run, 'open', 'open');
  }
  run.act = 3;
  assert.equal(rinCampEvent(run, true), RIN_EVENTS.guardian);
  run.flags.rinPartners = 3;
  flow.nextAct(run);
  flow.enterNode(run, run.map.nodes.find(id => +id.split(',')[0] === run.map.cols && run.map.type[id] === 'C'));
  assert.equal(run.flags.rinBacklashPerRing, 1);
  run.mode = 'single';
  flow.saveRun(run);
  const restored = flow.loadSave();
  assert.deepEqual(restored.flags, run.flags);
  assert.deepEqual(battleConfig(restored, 'H1', 42), battleConfig(run, 'H1', 42));
});

test('客机从快照补记线索与冰释，重复收包保留原有局外进度', () => {
  storage.clear();
  const run = make(pair, 'net');
  let receive;
  const client = createClientSession({ link: { on(fn) { receive = fn; } } });
  const sync = seq => receive({ k: 'rsnap', seq, run: structuredClone(run) });
  run.flags.rinClues = 1;
  sync(1);
  assert.equal(flow.loadMeta().bond['gunner+rin'].clue, 1);
  assert.ok(!flow.loadMeta().ach?.bingShi);
  Object.assign(run.flags, { rinClues: 4, rinTruth: true, rinBossWin: true });
  sync(2);
  const unlocked = flow.loadMeta();
  assert.equal(unlocked.bond['gunner+rin'].clue, 5);
  assert.equal(unlocked.bond['gunner+rin'].truth, true);
  assert.equal(unlocked.ach.bingShi, true);
  assert.equal(runSum(client.run), runSum(run));
  sync(2);
  assert.deepEqual(flow.loadMeta(), unlocked);
});

// RUN_REV 11（审核 1123 §2）：灯库失火按设计落地；星匣附赠位给未选的和解信物 ×3 同档权重。
test('审核 1123：灯库失火按搭档分结构、第 3–7 列，进去的人 −6 生命并各得普通遗物', () => {
  storage.clear();
  const g = make();
  flow.nextAct(g);
  assert.deepEqual([2, 3, 7, 8].map((c) => eventAllowed(g, RIN_EVENTS.lamp, c)), [false, true, true, false]);
  assert.equal(eventAllowed(g, RIN_EVENTS.lampClaim, 4), false, '菲尔 + 凛不出一人出面版');
  const snap = (run) => Object.fromEntries(['p1', 'p2'].map((p) => [p, { hp: run.P[p].hp, n: run.P[p].relics.length }]));
  for (const [a, b] of [['in', 'in'], ['in', 'out'], ['out', 'in'], ['out', 'out']]) {
    const run = structuredClone(g);
    const s0 = snap(run);
    run.step = flow.mkEvent(RIN_EVENTS.lamp);
    vote(run, a, b);
    for (const [p, k] of [['p1', a], ['p2', b]]) {
      const got = run.P[p].relics.slice(s0[p].n);
      assert.equal(run.P[p].hp, k === 'in' ? s0[p].hp - 6 : s0[p].hp, `${a}+${b} ${p} 生命`);
      assert.equal(got.length, k === 'in' ? 1 : 0, `${a}+${b} ${p} 遗物`);
      for (const r of got) assert.equal(flow.relicItem(r.id).rarity, 'common');
    }
    assert.equal(!!run.flags.rinLamp, a === 'in' && b === 'in', '两人都进去才记 rinLamp（组合不再顶替个人效果）');
  }
  for (const chars of [{ p1: 'lutia', p2: 'rin' }, { p1: 'rin', p2: 'lutia' }]) {
    const l = make(chars);
    flow.nextAct(l);
    assert.equal(eventAllowed(l, RIN_EVENTS.lamp, 4), false);
    assert.equal(eventAllowed(l, RIN_EVENTS.lampClaim, 4), true);
    for (const who of ['p1', 'p2']) {
      const run = structuredClone(l), s0 = snap(run);
      run.step = flow.mkEvent(RIN_EVENTS.lampClaim);
      cmd(run, 'evPick', 'p1', { k: 'in', who });
      const o = who === 'p1' ? 'p2' : 'p1';
      assert.equal(run.P[who].hp, s0[who].hp - 6);
      assert.equal(run.P[who].relics.length, s0[who].n + 1);
      assert.deepEqual([run.P[o].hp, run.P[o].relics.length], [s0[o].hp, s0[o].n], '露缇亚队由一人认领：搭档不变');
    }
  }
});

test('审核 1123：星匣附赠位给未选的和解信物 ×3 同档权重（二选一、已拥有、去重）', () => {
  storage.clear();
  const run = make();
  assert.equal(flow.bondTokenBoost(run), null, '误会期没有加权');
  run.flags.rinBond = 'mended';
  assert.equal(flow.bondTokenBoost(run), null, '还没选信物');
  for (const [mine, left] of [['sharedEmberFrost', 'rimePromise'], ['rimePromise', 'sharedEmberFrost']]) {
    const r = structuredClone(run);
    flow.addRelic(r, 'p1', flow.relicItem(mine));
    assert.deepEqual(flow.bondTokenBoost(r), { [left]: 3 });
    // 附赠位（共鸣、1 件）同档候选里，未选的那件按 3 倍权重抽：用一个记录权重的随机源看候选
    let seen = null;
    const R = { rnd: () => 0.5, pick: (s, a) => a[0], wpick: (s, pairs) => { if (pairs.some(([k]) => k === left)) seen = pairs; return (pairs.find(([, v]) => v > 0) || pairs[0])[0]; }, shuffle: (s, a) => a };
    const want = flow.relicItem(left).rarity === 'common' ? [1, 0, 0] : [0, 1, 0];
    const own = ['p1', 'p2'].flatMap((p) => r.P[p].relics.map((x) => x.id || x.key));
    rollRelics(r, R, 1, want, 1, own, flow.bondTokenBoost(r));
    assert.ok(seen, '池里有未选信物时走加权抽');
    const w = Object.fromEntries(seen);
    assert.equal(w[left], 3);
    assert.ok(Object.entries(w).every(([k, v]) => k === left || v === 1));
    assert.ok(!(mine in w), '已拥有的那件不在候选里');
    flow.addRelic(r, 'p1', flow.relicItem(left));
    assert.equal(flow.bondTokenBoost(r), null, '两件都有了：不再加权');
  }
  const lutia = make({ p1: 'lutia', p2: 'rin' });
  lutia.flags.rinBond = 'mended';
  assert.equal(flow.bondTokenBoost(lutia), null, '露缇亚队没有和解信物');
});

/* CORE_REV 26（审核 1123「制作人保留的三项」）：局内的关系状态 / 松环数经 core_adapter.battleConfig 带进首领战后的实际结算。
 * ③ 误会、解冻期的霜封照常冰火相消（原来直接把冻伤写到上限：灼烧 3 + 冻伤 6 并存），和解后共存；
 * ② 霜封里的冷热冲击算凛的；① 松过环的凛打一环解封：每张每场只生效一次（原来两张互抽、1 生命 0 能量无限叠上限）。两种座次。 */
test('CORE_REV 26：关系状态带进首领战——误会 / 解冻期霜封相消、和解后共存；松环后一环解封每张只生效一次', async () => {
  const core = await import('../../src/core/index.js');
  storage.clear();
  for (const chars of [{ p1: 'gunner', p2: 'rin' }, { p1: 'rin', p2: 'gunner' }]) {
    const rin = chars.p1 === 'rin' ? 'p1' : 'p2', fire = rin === 'p1' ? 'p2' : 'p1';
    for (const [bond, burn, shock] of [['rift', 0, 3], ['thaw', 0, 3], ['mended', 3, 0]]) {
      const run = make(chars);
      assert.equal(run.flags.rinBond, 'rift');
      run.flags.rinBond = bond;                       // 状态怎么变由上面的事件用例覆盖；这里只看状态 → 战斗规则
      const cfg = battleConfig(run, 'B1', 7);
      assert.deepEqual([cfg.rules.rinBond, cfg.rules.rinPid], [bond, rin]);
      const fresh = () => {
        const s = core.createBattle({ ...structuredClone(cfg), sim: { startPhase2: true } }).state;
        const owner = s.enemies.find(e => e.id === s.const.eid);
        s.const.formed = 2; s.const.unlocked = true; s.const.tally = { p1: 2, p2: 2 }; s.const.tally[rin] += 3;
        owner.burn = 3; owner.burnBy = { p1: 0, p2: 0, [fire]: 3 }; owner.frost = 0;
        for (const pid of ['p1', 'p2']) s.players[pid].energy = 3;
        return { s, owner };
      };
      const { s, owner } = fresh();
      const cap = 6;   // 冻伤上限：没松环、没打破限牌
      const events = [];
      for (const pid of ['p1', 'p2']) { const r = core.apply(s, { type: 'combo', pid, on: true }); assert.ok(r.ok, r.reason); events.push(...r.events); }
      assert.ok(events.some(e => e.kind === 'rimeSeal'), '凛偏色 = 霜封');
      const frost = bond === 'rift' ? cap - 3 : bond === 'thaw' ? cap - 6 : cap;
      assert.deepEqual([owner.burn || 0, owner.frost || 0, owner.frozen], [burn, frost, 1], `凛在 ${rin}、${bond}`);
      const sh = events.filter(e => e.type === 'damage' && e.cause === 'thermalShock');
      assert.equal(sh.reduce((a, e) => a + e.amount, 0), shock);
      assert.ok(sh.every(e => e.src === rin), '霜封里的冷热冲击算凛的');
      const again = fresh();
      for (const pid of ['p1', 'p2']) core.apply(again.s, { type: 'combo', pid, on: true });
      assert.equal(core.checksum(again.s), core.checksum(s), '同配置同指令重放校验和一致');
    }
    // ① 松开两环（每场开战上限各 +2、反噬 4），再打两张一环解封：上限 = 2（环）+ 2（两张牌），打不出第三次
    const run = make(chars);
    run.flags.rinRings = 2;
    const s = core.createBattle(battleConfig(run, 'E1', 9)).state, p = s.players[rin];
    assert.equal(p.hp, p.maxHp - 4);
    p.hand = [{ id: 'unsealOne', uid: 'u1' }, { id: 'unsealOne', uid: 'u2' }]; p.draw = []; p.discard = []; p.energy = 0; p.hp = 1;
    let n = 0;
    for (; n < 100; n++) { const c = p.hand.find(h => h.id === 'unsealOne'); if (!c || !core.apply(s, { type: 'playCard', pid: rin, uid: c.uid, target: null }).ok) break; }
    assert.equal(n, 2, `凛在 ${rin}：两张一环解封同回合打了 ${n} 次`);
    assert.deepEqual([p.bc.frostCap, p.bc.edgeCap, p.bc.armorCap, p.hp], [2, 2, 2, 1]);
  }
});
