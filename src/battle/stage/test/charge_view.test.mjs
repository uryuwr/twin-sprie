/* 蓄力技显示口径（战斗视觉岗 2026-11-22）：用真 core 开战、按规则推进，核对 chargeOf 的倒计时 / 伤害目标 / 打断与减半条件和进度。
 * 运行：node --test src/battle/stage/test/charge_view.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../../core/index.js';
import { chargeOf, condProgress, isCharge } from '../../charge_view.js';

const start = (list, extra) => core.createBattle(Object.assign({ seed: 3, decks: core.STARTER_DECK, encDef: { tier: 'elite', act: 1, list } }, extra || {})).state;
const endRound = (S) => { for (const pid of ['p1', 'p2']) { const r = core.apply(S, { type: 'endTurn', pid }); assert.ok(r.ok !== false, JSON.stringify(r)); } };

test('失控哨兵·核心光炮：提前一轮"蓄力中"，出手轮显示伤害 / 目标与"还差多少打断"', () => {
  const S = start([['sentinel', 0]]);
  const e = () => S.enemies[0];
  const seen = [];
  for (let round = 0; round < 4; round++) {
    const c = chargeOf(S, e(), core.selectors);
    seen.push(c ? c.n : 0);
    if (c && c.n === 1) {
      assert.equal(c.move, 'cannon');
      assert.equal(c.dmg, e().intent.dmg, '出手轮的伤害 = 意图上现算的数');
      assert.ok(c.target === 'p1' || c.target === 'p2', '锁定的那个人');
      const b = c.conds.find((x) => x.kind === 'break');
      assert.ok(b && b.need === 30 && b.cur === 0 && !b.ok, JSON.stringify(b));
      assert.equal(condProgress(b), '再造成 30 伤害即可打断');
      const ii = core.selectors.interruptInfo(S, e().id);
      assert.ok(ii && ii.ways[0].kind === 'damage' && ii.ways[0].need === b.need && ii.ways[0].progress === b.cur, '和 selectors.interruptInfo 同口径');
      assert.ok(c.can, '本回合能打断');
      const frozenIntent = { ...e(), intent: { ...e().intent, frozen: true } };
      assert.equal(chargeOf(S, frozenIntent, core.selectors), null, '冻结顺延期间收起原定充能招');
      break;
    }
    endRound(S);
  }
  assert.deepEqual(seen.slice(-2), [2, 1], '先"2 轮后"再"这一轮"：' + seen);
});

test('首领蓄力（环暮·日落之咬）：有星位盘的首领列出「星锁」打断 + 减半条件；普通招不算蓄力', () => {
  assert.ok(isCharge(core.ENEMIES.huanmu.moves.sunset));
  assert.ok(!isCharge(core.ENEMIES.huanmu.moves.dayBite));
  const S = core.createBattle({ seed: 3, decks: core.STARTER_DECK, enc: 'B2b' }).state;
  let c = null;
  for (let i = 0; i < 6 && !(c && c.n === 1); i++) { c = chargeOf(S, S.enemies[0], core.selectors); if (!(c && c.n === 1)) endRound(S); if (S.phase !== 'player') break; }
  assert.ok(c && c.n === 1 && c.move === 'sunset', JSON.stringify(c));
  assert.ok(c.conds.some((x) => x.kind === 'halve'), '日落之咬有减半条件');
  // v1.9 打断阈值按乘本幕倍率前的生命计算。
  const b = c.conds.find((x) => x.kind === 'break'), e = S.enemies[0];
  assert.ok(b && b.need === Math.ceil(e.maxHp / core.hpCoefOf(S.rules, S.act, S.tier, e.key) * S.rules.chargeBreak.boss), JSON.stringify(b));
  assert.ok(/失衡/.test(b.text) && !/过载/.test(b.text));
  const ii = core.selectors.interruptInfo(S, e.id);
  assert.equal(ii.ways.find((w) => w.kind === 'damage').to, 'daze');
});
