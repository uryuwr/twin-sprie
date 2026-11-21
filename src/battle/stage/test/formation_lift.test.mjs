/* 敌人整体上移 + 地面槽满时小型悬到部件位（战斗视觉岗 2026-11-21，制作人反馈 #5；浏览器断言见 tools/scenarios/enemy_layout.mjs）。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { scene, PLANS, PLAN, UNIT } from '../../layout.js';
import { formation, enemyLift, HAND_TOP, HUD_CLEAR } from '../formation.js';
import { ENCOUNTERS } from '../../../core/index.js';

const SC = scene(PLAN, 'p1');

test('上移量从手牌 / 单位条常量现算：每个敌人位脚下一整块的底边都在手牌最高顶边之上', () => {
  const k = enemyLift(SC);
  assert.ok(k > 0 && k < 60, '上移量 ' + k);
  for (const enc of Object.keys(ENCOUNTERS)) {
    const list = ENCOUNTERS[enc].list.map(([key], i) => ({ id: 'e' + (i + 1), key, alive: true }));
    const F = formation(list, SC, null);
    for (const [id, o] of F) {
      if (o.slot === 'HOST') continue;
      assert.ok(o.fig.y + UNIT.stDy + UNIT.stH <= HAND_TOP - HUD_CLEAR + 0.01, `${enc} ${id}(${o.key}) 状态行底边 ${o.fig.y + UNIT.stDy + UNIT.stH} > ${HAND_TOP - HUD_CLEAR}`);
    }
  }
  assert.equal(PLANS[PLAN].eslots[0].y, 606, 'layout 原数据不改（深冻结）');
});

test('渊幕 + 4 个光点：没有叠在同一处的（第 4 个光点悬到部件位）', () => {
  const list = [{ id: 'e1', key: 'abyssVeil' }, { id: 'e2', key: 'veilMote' }, { id: 'e3', key: 'veilMote' }, { id: 'e4', key: 'veilMote' }, { id: 'e5', key: 'veilMote' }];
  const F = formation(list, SC, null);
  const at = [...F.values()].map((o) => o.slot);
  assert.ok(!at.includes('X'), '没有溢出：' + at.join(' '));
  assert.equal(new Set([...F.values()].map((o) => o.fig.x + ',' + o.fig.y)).size, 5, '五个位置各不相同');
  assert.equal(formation(list, SC, F).get('e5').slot, F.get('e5').slot, '名单不变时重算钉在原位');
});
