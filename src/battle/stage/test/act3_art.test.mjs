// 第三幕美术接入（第三幕技术美术 2026-11-22）：首领机制提示（stage bossLevel）+ 第三幕生图演员的资产口径。纯 node。
// 运行：node --test src/battle/stage/test/act3_art.test.mjs（随 src/battle/stage/test/*.test.mjs 一起跑）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bossLevel, ENEMY_ACTORS } from '../index.js';
import { ENEMY_ACTORS_P2 } from '../cast.js';
import { isProcActor, buildTemplate, getMotion } from '../../../actors/index.js';
import { resetPose } from '../../../actors/mesh_rig.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rigOf = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', id, 'rig.json'), 'utf8'));
const ACT3_ENEMIES = ['frostHarpooner', 'abyssEel', 'lampAngler', 'spikeCrab', 'songWhale', 'anchor7', 'snowfang'];
const ACT3_BOSSES = ['jian', 'jian2', 'qianxu', 'qianxu2', 'hawk3', 'hawk32'];
const idleAt = (id, level, bone) => {
  const tpl = buildTemplate(rigOf(id), getMotion('beast'), null), mo = getMotion('beast');
  const P = resetPose(new Float32Array(tpl.nb * 5));
  mo.idle(P, 0, { K: tpl.K, out: { air: 0, flash: 0, alpha: 1 }, state: 'idle', phase: 0, level });
  return Array.from(P.slice(tpl.B[bone] * 5, tpl.B[bone] * 5 + 5));
};

test('bossLevel：缄 = 存活冰甲数；千须 = 两人最重的拖拽；霜冠 = 两人最重的霜痕（倒地的人不算）；倒下 = 0', () => {
  const jian = { id: 'e1', key: 'jian', alive: true };
  const arm = (i, alive = true, owner = 'e1') => ({ id: 'a' + i, key: 'iceArmor', alive, owner });
  assert.equal(bossLevel(jian, { enemies: [jian, arm(1), arm(2), arm(3)] }), 3);
  assert.equal(bossLevel(jian, { enemies: [jian, arm(1), arm(2, false), arm(3, true, 'e9')] }), 1, '碎了的、别人的冰甲不算');
  assert.equal(bossLevel({ ...jian, alive: false }, { enemies: [arm(1)] }), 0);
  const pl = (a, b, downB = false) => ({ p1: { drag: a, frost: a }, p2: { drag: b, frost: b, down: downB } });
  const q = { key: 'qianxu', alive: true }, h = { key: 'hawk3', alive: true };
  assert.equal(bossLevel(q, { enemies: [q], players: pl(1, 3) }), 3);
  assert.equal(bossLevel(q, { enemies: [q], players: pl(1, 3, true) }), 1, '倒地的人不算');
  assert.equal(bossLevel(h, { enemies: [h], players: pl(2, 0) }), 2);
  assert.equal(bossLevel({ ...h, alive: false }, { enemies: [], players: pl(2, 2) }), 0);
  assert.equal(bossLevel({ key: 'snowfang', alive: true }, { enemies: [] }), null);
});

test('第三幕六种普通 / 精英 + 雪牙 + 六个首领演员：资产来自第三幕生图（单张连续网格 body + 逐顶点权重），六个剪影不再被程序演员截走', () => {
  for (const id of ACT3_ENEMIES.filter((x) => x !== 'snowfang')) { assert.equal(ENEMY_ACTORS[id], id, id); assert.ok(!isProcActor(id), id + ' 仍被程序演员截走'); }
  for (const id of [...ACT3_ENEMIES, ...ACT3_BOSSES]) {
    const r = rigOf(id);
    assert.match(r.ref, /^第三幕_v1\/a3_/, id);
    assert.equal(r.parts[0].name, 'body', id + '：网格件叫 body（敌人变体遮罩只挂 body）');
    assert.ok(r.parts[0].mesh && r.parts[0].mesh.weights, id + '：显式逐顶点权重');
    for (const p of r.parts) assert.ok(fs.existsSync(path.join(ROOT, 'assets/actors', id, p.name + '.png')), id + '/' + p.name);
    for (const a of ['foot', 'chest', 'head', 'hit', 'hand']) assert.ok(r.anchors[a], id + ' 缺锚点 ' + a + '（敌人专属特效按 hand / head / chest 挂）');
  }
  assert.equal(rigOf('snowfang').range, 'melee');
  assert.equal(ENEMY_ACTORS_P2.jian, 'jian2');
  assert.equal(ENEMY_ACTORS_P2.qianxu, 'qianxu2');
  assert.equal(ENEMY_ACTORS_P2.hawk3, 'hawk32');
  for (const id of ['jian2', 'qianxu2', 'hawk32']) assert.ok(rigOf(id).actions.transform, id + '：阶段切换的一次性过渡');
  for (const n of ['crownL', 'crownM', 'crownR']) assert.ok(rigOf('hawk32').parts.some((p) => p.name === n), '冰冠解冻：冰冠碎块 ' + n);
});

test('首领机制画在演员上：缄的心随冰甲变少变大；千须满拖拽时喙口张开；深喉喉光随拖拽胀；霍克枪刃冷光随霜痕变亮', () => {
  assert.ok(idleAt('jian', 0, 'heart')[3] > idleAt('jian', 3, 'heart')[3] + 0.8, '缄：冰甲 0 的心比冰甲 3 大');
  assert.ok(idleAt('qianxu', 3, 'mouth')[3] > idleAt('qianxu', 0, 'mouth')[3] + 0.1, '千须：拖拽满 3 喙口张开');
  const fwd = rigOf('qianxu').actions.idle.p.levels.filter((L) => /^r\d$/.test(L.bone));
  assert.ok(fwd.length >= 2 && fwd.every((L) => L.pose[1] > 0), '千须：朝玩家那半圈触须往前（fx > 0）够');
  assert.ok(idleAt('qianxu2', 3, 'throat')[3] > idleAt('qianxu2', 0, 'throat')[3] + 0.5, '深喉：喉光随拖拽胀');
  for (const id of ['hawk3', 'hawk32']) assert.ok(idleAt(id, 3, 'spearG')[3] > idleAt(id, 0, 'spearG')[3] + 0.5, id + '：枪刃冷光随霜痕变亮');
});
