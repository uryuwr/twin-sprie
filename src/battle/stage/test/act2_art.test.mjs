// 第二幕美术接入（第二幕技术美术 2026-11-21）：首领机制提示（stage bossLevel）+ 第二幕生图演员的资产口径。纯 node。
// 运行：node --test src/battle/stage/test/act2_art.test.mjs（随 src/battle/stage/test/*.test.mjs 一起跑）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bossLevel, ENEMY_ACTORS } from '../index.js';
import { ENEMY_ACTORS_P2 } from '../cast.js';
import { isProcActor, buildTemplate, getMotion } from '../../../actors/index.js';
import { resetPose, poseToSkin } from '../../../actors/mesh_rig.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rigOf = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', id, 'rig.json'), 'utf8'));
const ACT2_ENEMIES = ['lampAcolyte', 'stepLizard', 'wardenPuppet', 'dawnHerald', 'bellTower', 'haulGolem'];
const ACT2_BOSSES = ['hengSun', 'hengMoon', 'hengUnion', 'huanmu', 'huanmu2', 'qiandeng', 'qiandeng2'];

test('bossLevel：千灯 = 灯数；衡 = 秤倾（带倾斜的一端 +1、另一端 −1、孤秤 +1）；别的敌人 null', () => {
  const st = (a, b) => ({ enemies: [a, b].filter(Boolean) });
  const q = { key: 'qiandeng', alive: true, lamps: 6 };
  assert.equal(bossLevel(q, st(q)), 6);
  assert.equal(bossLevel({ ...q, alive: false }, st(q)), 0);
  const sun = { key: 'hengSun', alive: true, nextPlus: 0 }, moon = { key: 'hengMoon', alive: true, nextPlus: 3 };
  assert.equal(bossLevel(sun, st(sun, moon)), -1);
  assert.equal(bossLevel(moon, st(sun, moon)), 1);
  assert.equal(bossLevel({ ...sun, nextPlus: 3 }, st({ ...sun, nextPlus: 3 }, moon)), 0, '两半都有倾斜 = 平');
  assert.equal(bossLevel(sun, st(sun, { ...moon, alive: false })), 1, '孤秤：剩下这一端沉下去');
  assert.equal(bossLevel({ key: 'huanmu', alive: true }, st()), null);
  assert.equal(bossLevel({ key: 'stalker', alive: true }, st()), null);
});

test('第二幕六种敌人 / 七个首领演员：不再是程序演员，资产在 assets/actors/<id>/ 且来自第二幕生图', () => {
  for (const id of ACT2_ENEMIES) {
    assert.equal(ENEMY_ACTORS[id], id, id);
    assert.ok(!isProcActor(id), id + ' 仍被程序演员截走');
  }
  for (const id of [...ACT2_ENEMIES, ...ACT2_BOSSES]) {
    const r = rigOf(id);
    assert.match(r.ref, /^第二幕_v1\/a2_/, id);
    assert.equal(r.parts[0].name, 'body', id + '：网格件叫 body（敌人变体遮罩只挂 body）');
    assert.ok(r.parts[0].mesh && r.parts[0].mesh.weights, id + '：显式逐顶点权重');
    for (const p of r.parts) assert.ok(fs.existsSync(path.join(ROOT, 'assets/actors', id, p.name + '.png')), id + '/' + p.name);
  }
  assert.equal(ENEMY_ACTORS_P2.huanmu, 'huanmu2');
  assert.equal(ENEMY_ACTORS_P2.qiandeng, 'qiandeng2');
});

test('阶段切换的一次性过渡：衔尾环 / 灯芯 / 合衡都有 transform；钟摆、缆绳、秤杆是附加件', () => {
  for (const id of ['huanmu2', 'qiandeng2', 'hengUnion']) assert.ok(rigOf(id).actions.transform, id);
  const has = (id, n) => rigOf(id).parts.some((p) => p.name === n);
  assert.ok(has('bellTower', 'pend') && has('haulGolem', 'cable') && has('hengUnion', 'beam'));
  // 日衡 / 夜衡的半段秤杆去掉了（制作人 2026-11-21：两半在场时身后那条白色横杠不要；战斗视觉岗）
  assert.ok(!has('hengSun', 'beam') && !has('hengMoon', 'beam'), '日衡 / 夜衡不再画半段秤杆');
});

test('千灯的灯数：level 8 时 8 盏灯晕都在、熄灭罩都缩没；level 0 反过来；灯芯 4 盏', () => {
  for (const [id, n] of [['qiandeng', 8], ['qiandeng2', 4]]) {
    const rig = rigOf(id), tpl = buildTemplate(rig, getMotion('beast'), null), mo = getMotion('beast');
    const at = (level) => { const P = resetPose(new Float32Array(tpl.nb * 5)); mo.idle(P, 0.5, { K: tpl.K, out: { air: 0, flash: 0, alpha: 1 }, state: 'idle', phase: 0, level }); return P; };
    const full = at(n), none = at(0);
    for (let i = 1; i <= n; i++) {
      const g = tpl.B['lampG' + i] * 5, c = tpl.B['lampC' + i] * 5;
      assert.ok(full[g + 3] > 0.5 && full[c + 3] < 1e-6, `${id} 第 ${i} 盏亮着`);
      assert.ok(none[g + 3] < 1e-6 && none[c + 3] > 0.5, `${id} 第 ${i} 盏熄了`);
    }
    assert.deepEqual(rig.actions.idle.p.levelRange.slice(-1), [n]);
  }
});

test('衡的秤倾：level +1 这一端（挂钩）沉下去、−1 抬起来；两半同一个方向转（一根秤杆）', () => {
  for (const id of ['hengSun', 'hengMoon']) {
    const rig = rigOf(id), tpl = buildTemplate(rig, getMotion('beast'), null), mo = getMotion('beast');
    const hook = rig.fit.foot[0], beam = rig.bones.find((b) => b.name === 'beam'), bi = tpl.B.beam;
    const yAt = (level) => {
      const P = resetPose(new Float32Array(tpl.nb * 5)), W = new Float32Array(tpl.nb * 6);
      mo.idle(P, 0, { K: tpl.K, out: { air: 0, flash: 0, alpha: 1 }, state: 'idle', phase: 0, level });
      poseToSkin(tpl.skel, P, W);
      const o = bi * 6; return W[o + 1] * hook + W[o + 3] * beam.y + W[o + 5];
    };
    assert.ok(yAt(1) > yAt(0) + 20 && yAt(-1) < yAt(0) - 20, `${id}：+1 挂钩下沉、−1 抬起 ${[yAt(-1), yAt(0), yAt(1)].map((v) => v.toFixed(0))}`);
  }
});
