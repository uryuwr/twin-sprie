import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as flow from '../../src/run/flow.js';
import { applyRunCmd } from '../../src/run/commands.js';
import { RIN_EVENTS, rinCampEvent } from '../../src/run/rin_events.js';
import { eventAllowed } from '../../src/run/events.js';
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
