/* 首领转阶段程序粒子（boss_fx.js，技术美术 2026-11-21）：孢冠喷孢子、别的首领不喷、没有舞台不喷；画质缩量；颜色是淡品红 / 淡紫；一次性（不常驻）。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bossPhaseFx } from '../boss_fx.js';
import { K } from '../../../render/vfx.js';

function fakeGs(quality) {
  const list = [];
  let kicks = 0;
  return { list, get kicks() { return kicks; }, quality, vfx: { spawn(p) { list.push(p); return list.length - 1; } }, kick() { kicks++; } };
}
const anchor = (part, out) => { if (part === 'foot') { out.x = 1200; out.y = 606; } else { out.x = 1200; out.y = 180; } return out; };

test('孢冠转阶段：喷一团孢子 + 一圈孢雾环，粒子在伞褶附近、延迟和伞盖展开对上', () => {
  const gs = fakeGs('high');
  const n = bossPhaseFx(gs, 'sporeQueen', anchor);
  assert.equal(n, gs.list.length);
  assert.ok(n >= 50 && n <= 60, '粒子数 ' + n);
  const dots = gs.list.filter((p) => p.k === K.DOT), rings = gs.list.filter((p) => p.k === K.RING);
  assert.equal(rings.length, 1);
  for (const p of dots) {
    assert.ok(p.life <= 0.9 && p.add <= 0.45, '亮底口径：life ≤ 0.9、add ≤ 0.45');
    assert.ok(p.delay >= 0.2 && p.delay <= 0.52, 'delay 对上伞盖展开 ' + p.delay);
    assert.ok(Math.abs(p.x - 1200) < 200 && p.y > 300 && p.y < 500, '从伞褶附近发出 ' + p.x + ',' + p.y);
    assert.ok(p.c[0] > p.c[1] && p.c[2] > p.c[1], '淡品红 / 淡紫（R、B 高于 G）');
  }
  assert.equal(gs.kicks, 1, '发完叫醒舞台一次（之后由特效池 busy 决定帧率）');
});

test('画质缩量、别的首领 / 没有舞台不喷、同一首领每次一样（截图可复现）', () => {
  const lo = fakeGs('low'); bossPhaseFx(lo, 'sporeQueen', anchor);
  const hi = fakeGs('high'); bossPhaseFx(hi, 'sporeQueen', anchor);
  assert.ok(lo.list.length < hi.list.length * 0.55);
  assert.equal(bossPhaseFx(fakeGs('high'), 'skywing', anchor), 0);
  assert.equal(bossPhaseFx(null, 'sporeQueen', anchor), 0);
  assert.equal(bossPhaseFx(fakeGs('high'), 'sporeQueen', () => null), 0);
  const again = fakeGs('high'); bossPhaseFx(again, 'sporeQueen', anchor);
  assert.deepEqual(again.list, hi.list);
});
