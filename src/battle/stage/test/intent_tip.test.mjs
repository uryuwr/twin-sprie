/* 意图牌悬停浮窗的"将受合计"（战斗视觉岗 2026-11-21，协调岗派单）：口径和血条旁的"将受 N"一致——
 * hud/logic.incomingLeft（全部敌人这一轮的伤害 − 现有格挡 − 伏星必定给的格挡）+ trapNote（"伏星 +8 已计 · +4 可能"），只列这一招打得到的人。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStage } from '../index.js';
import { inspect } from '../../inspect.js';
import { scene, PLAN } from '../../layout.js';
import { makeDoc } from './domstub.mjs';

const SC1 = scene(PLAN, '1P');
const E = (id, key, extra) => Object.assign({ id, key, name: key, hp: 30, maxHp: 30, block: 0, alive: true, marks: { p1: 0, p2: 0 }, intent: null }, extra);
const P = (id, name) => ({ id, name, hp: 75, maxHp: 75, block: 2, energy: 3, maxEnergy: 3, hand: [], draw: [], discard: [], exhaust: [], powers: [],
  traps: [null, null], down: false, ready: false, revealed: false, soulAidUsed: false, str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0 });

test('意图浮窗：将受合计 = 血条旁同口径（含伏星已计 / 可能），只列这一招打得到的人', () => {
  const doc = makeDoc();
  let shown = null;
  const ctx = {
    dom: { stage: doc.createElement('div'), world: doc.createElement('div'), ui: doc.createElement('div') },
    dispatch() {}, emit() {}, on: () => () => {}, data: { CARDS: {} },
    // 规则查询桩：p1 一轮共受 14、p2 共受 5；伏星给 p1 必定 8、可能 4，p2 没有
    rules: {
      incoming: (s, pid) => (pid === 'p1' ? 14 : 5),
      trapGuard: (s, pid) => (pid === 'p1' ? { sure: 8, maybe: 4 } : { sure: 0, maybe: 0 }),
    },
    services: { tip: { show: (r, keys, o) => { shown = o; }, hide() {} } }, vm: () => null,
  };
  const st = {
    v: 1, seed: 1, turn: 1, phase: 'player', acting: null, players: { p1: P('p1', '露缇亚'), p2: P('p2', '菲尔') },
    enemies: [
      E('e1', 'jelly', { intent: { move: 'zap', label: '放电', kind: 'attack', dmg: 9, hits: 1, target: 'p1' } }),
      E('e2', 'spore', { intent: { move: 'spit', label: '喷吐', kind: 'attack', dmg: 3, hits: 1, target: 'both' } }),
    ],
  };
  const stg = createStage();
  stg.mount(ctx);
  stg.update({ state: st, local: 'p1', partner: 'p2', mode: 'hotseat', scene: SC1, prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 1, rev: 1 });
  inspect({ kind: 'intent', ref: 'e1' });
  const line = (o) => (o && o.lines || []).find((l) => l.name === '将受合计');
  assert.ok(line(shown), '有"将受合计"');
  assert.equal(line(shown).text, '露缇亚 4（伏星 +8 已计 · +4 可能）', '点名 p1：14 − 格挡 2 − 伏星必定 8 = 4');
  inspect(null);
  inspect({ kind: 'intent', ref: 'e2' });
  assert.equal(line(shown).text, '露缇亚 4（伏星 +8 已计 · +4 可能）；菲尔 3', '横扫：两人都列');
  stg.destroy && stg.destroy();
});
