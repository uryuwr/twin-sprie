/* 演员接入单测（纯 node，不开浏览器）：stage + 真的演员资产（assets/actors）+ 假 WebGL / 假时钟。
 * 运行（工程根目录）：node --test src/battle/stage/test/
 * 覆盖：资产映射表（每个 core 敌人都登记、非 null 的都有资产）；有资产的单位换成骨骼演员、没资产的留灰盒；
 *   加载中先藏灰盒、加载完原地换人；意图牌 / 星痕牌贴资产锚点；出牌近战 / 远程射击 / 敌人出手的节拍在命中帧兑现，
 *   aim = 目标胸口；回位不占节拍、回到槽位；受击 / 死亡 / 星魂 / 复苏映射；枪口锚点；速度同步；
 *   正式战斗静止待机：动作演完后零 rAF、零计时器；destroy 不 dispose 注入的渲染器。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scene, PLAN, PLANS, HUD, ECLS } from '../../layout.js';
import { enemyLift } from '../formation.js';
/** 敌人整体上移量（战斗视觉岗 2026-11-21：脚下血条 / 状态行露在手牌上面，量从常量现算）。 */
const LIFT = enemyLift(Object.assign({ P: PLANS[PLAN] }, PLANS[PLAN]));
import { EV } from '../../contracts.js';
import { ENEMIES } from '../../../core/index.js';
import { createStage, HERO_ACTORS, ENEMY_ACTORS, setPowerSave } from '../index.js';
import { isProcActor, PROC_ACTORS } from '../../../actors/index.js';
import { createActorRenderer, getActorRenderer } from '../../../actors/index.js';
import { variantSource } from '../../../actors/variant/index.js';   // 敌人亚种外观 'stalker~night' 从基础演员派生（敌人变体 v1）
import { PALETTE } from '../../../render/palette_data.js';
import { fakeGL, fakeCanvas, fakeEnv } from '../../../actors/test/fakes.mjs';
import { makeDoc, findAll, byAttr } from './domstub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const DIR = path.join(ROOT, 'assets', 'actors');
const SC1 = scene(PLAN, '1P');
const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => { for (let i = 0; i < 8; i++) await tick(); };

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
/** 读真资产的加载源（图片只给宽高；假 GL 不读像素）。 */
const SRC = {
  async rig(id) { return JSON.parse(fs.readFileSync(path.join(DIR, id, 'rig.json'), 'utf8')); },
  async image(id, f) { return pngSize(path.join(DIR, id, f)); },
};
async function mkRenderer(preload = true) {
  const old = getActorRenderer();
  if (old) old.dispose();            // 上一个用例断言失败没走到 dispose 时，别连累后面的用例
  const env = fakeEnv();
  const r = createActorRenderer(fakeCanvas(fakeGL()), { source: variantSource(SRC, { palette: PALETTE }), env, idleMode: 'still' });
  if (preload) await r.preload(['lutia', 'gunner', 'crystal', 'stalker', 'spore', 'sentinel', 'behemoth', 'rock', 'hunter', 'hawk', 'ise']);
  return { r, env };
}

const E = (id, key, extra) => Object.assign({ id, key, name: key, hp: 30, maxHp: 30, block: 0, alive: true, marks: { p1: 0, p2: 0 }, intent: null }, extra);
function mkState() {
  const P = (id) => ({ id, name: id, hp: 75, maxHp: 75, block: 0, energy: 3, maxEnergy: 3, hand: [], draw: [], discard: [], exhaust: [], powers: [],
    traps: [null, null], down: false, ready: false, revealed: false, soulAidUsed: false, str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0 });
  return {
    v: 1, seed: 1, turn: 1, phase: 'player', acting: null,
    players: { p1: P('p1'), p2: P('p2') },
    enemies: [
      E('e1', 'crystal', { intent: { move: 'ram', label: '冲撞', kind: 'attack', dmg: 8, hits: 1, target: 'p1' } }),
      E('e2', 'spore', { intent: { move: 'spit', label: '孢子喷吐', kind: 'attack', dmg: 3, hits: 1, target: 'both' } }),
      E('e3', 'jelly', { marks: { p1: 1, p2: 0 }, intent: { move: 'zap', label: '放电', kind: 'attack', dmg: 9, hits: 1, target: 'p2' } }),
    ],
  };
}
const mkVm = (state, extra) => Object.assign({ state, local: 'p1', partner: 'p2', mode: 'hotseat', scene: SC1,
  prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 1, rev: 1 }, extra);
function mkCtx(doc) {
  const world = doc.createElement('div');
  const errors = [];
  const ctx = {
    dom: { stage: doc.createElement('div'), world, ui: doc.createElement('div') },
    dispatch() {}, emit() {}, on: () => () => {}, report: (w, e) => errors.push(w + ': ' + ((e && e.message) || e)),
    rules: {}, data: { CARDS: { strike: { id: 'strike', name: '打击', type: 'attack', fx: 'slash' }, shot: { id: 'shot', name: '定位射击', type: 'attack', fx: 'shot' },
      defend: { id: 'defend', name: '防御', type: 'skill', fx: 'cast' } } },
    services: {}, vm: () => null,
  };
  return { ctx, world, errors };
}
const actorEl = (world, ref) => findAll(world, (e) => e.getAttribute('data-ts') === 'actor' && e.getAttribute('data-ref') === ref)[0];
const skelOf = (r, ref) => r.actors.find((a) => a.ref === ref);
const pt = (p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

/** 推进假时钟直到 Promise 兑现（最多 ms），返回兑现时经过的毫秒数；没兑现返回 -1。
 *  步长用整数毫秒：fakeEnv 的 vsync 按 1000/60 取整，步长也取 1000/60 时浮点累积会让每一步都停在 vsync 前一点、rAF 永远不触发。 */
async function runUntil(env, p, ms = 3000, step = 10) {
  let done = false;
  p.then(() => { done = true; });
  await flush();
  for (let t = 0; t <= ms; t += step) {
    if (done) return t;
    env.run(step);
    await flush();
  }
  return done ? ms : -1;
}

/* ---------------- 映射表 ---------------- */
test('映射表：core 的每种敌人都在 ENEMY_ACTORS 登记；非 null 的都有资产；两名角色都有资产', () => {
  for (const key of Object.keys(ENEMIES)) assert.ok(Object.prototype.hasOwnProperty.call(ENEMY_ACTORS, key), '缺少敌人 ' + key);
  // 非 null 的：生图资产（assets/actors/<id>/rig.json）或程序演员（src/actors/proc；多幕框架 2026-11-21：jelly / drone / dummy 与第二幕敌人）
  // 亚种外观 'stalker~night'（敌人变体 v1）按基础演员查资产
  const ids = [...new Set([...Object.values(HERO_ACTORS), ...Object.values(ENEMY_ACTORS).filter(Boolean).map((v) => v.split('~')[0])])];
  for (const id of ids) assert.ok(isProcActor(id) || fs.existsSync(path.join(DIR, id, 'rig.json')), id + ' 没有 assets/actors/' + id + '/rig.json，也不是程序演员');
  for (const id of ids.filter(isProcActor)) assert.ok(fs.existsSync(path.join(DIR, PROC_ACTORS[id].tpl, 'rig.json')), id + ' 借用的模板 ' + PROC_ACTORS[id].tpl + ' 没有资产');
  assert.deepEqual(Object.entries(ENEMY_ACTORS).map(([, v]) => v && v.split('~')[0]).filter((v) => v && !isProcActor(v)).filter((v, i, a) => a.indexOf(v) === i).sort(), ['abyssEel', 'anchor7', 'baoguan', 'behemoth', 'bellTower', 'cangyi', 'crystal', 'dawnHerald', 'frostHarpooner', 'haulGolem', 'hawk', 'hawk3', 'hengMoon', 'hengSun', 'hengUnion', 'huanmu', 'hunter', 'iceArmor', 'ise', 'jian', 'lampAcolyte', 'lampAngler', 'loomGuard', 'loomHeart', 'qiandeng', 'qianxu', 'rock', 'sentinel', 'shuttleLord', 'snowfang', 'songWhale', 'spikeCrab', 'spore', 'stalker', 'starTide', 'stepLizard', 'vegaWeft', 'wardenPuppet', 'warpLoom']);   // 第三幕首领程序占位（技术美术 2026-11-21）；终幕首领（终幕程序演员岗 同日）；第一幕苍翼 cangyi、孢冠 baoguan 生图入库（同日）；第二幕普通 / 精英 / 首领生图入库（第二幕技术美术 同日）；第三幕六种普通 / 精英生图入库（第三幕技术美术 2026-11-22）
  assert.deepEqual(Object.entries(ENEMY_ACTORS).filter(([, v]) => !v).map(([k]) => k).sort(), [], '每种敌人都有形象（生图或程序演员）');
  assert.deepEqual(HERO_ACTORS, { p1: 'lutia', p2: 'gunner' });
});

test('node 桩里没有 WebGL2：createStage() 自动退回灰盒，不建画布', () => {
  const doc = makeDoc();
  const { ctx, world } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  stg.update(mkVm(mkState()));
  assert.equal(findAll(world, (e) => e.getAttribute('class') === 'ts-stg-actors').length, 0);
  assert.equal(findAll(world, (e) => e.getAttribute('data-skel')).length, 0);
  stg.destroy();
});

/* ---------------- 换人与锚点 ---------------- */
test('有资产的换成骨骼演员、没有的留灰盒；意图牌 / 星痕牌贴资产锚点；枪口锚点', async () => {
  const { r } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  stg.update(mkVm(mkState()));
  assert.equal(byAttr(world, 'data-ts', 'actor').length, 5, '2 人 + 3 敌');
  const skel = (ref) => actorEl(world, ref).getAttribute('data-skel');
  assert.deepEqual(['p1', 'p2', 'e1', 'e2'].map(skel), ['lutia', 'gunner', 'crystal', 'spore']);
  assert.equal(skel('e3'), null, '浮游水母没有资产：灰盒');
  assert.equal(findAll(actorEl(world, 'e3'), (e) => e.tagName === 'svg').length, 1, '灰盒画 SVG');
  assert.equal(findAll(actorEl(world, 'e1'), (e) => e.tagName === 'svg').length, 0, '骨骼演员的 DOM 只有高亮框和命中区');
  assert.ok(findAll(actorEl(world, 'e1'), (e) => e.getAttribute('data-hit') === 'e1').length === 1, '命中区在演员根元素里');
  assert.equal(r.actors.length, 4, '渲染器里 4 个实例（两只孢子菇共用模板）');
  // 朝向：角色朝右、敌人朝左（站位 = 布局 A）
  assert.equal(skelOf(r, 'p1')._dbg.S.face, 1);
  assert.equal(skelOf(r, 'e1')._dbg.S.face, -1);
  assert.deepEqual(pt(ctx.services.anchor('e1', 'foot')), { x: 960, y: 606 - LIFT });
  // 意图牌：贴晶背甲兽资产的 head 锚点（不是灰盒 M 体型的 headDy）
  const it = findAll(world, (e) => e.getAttribute('data-ts') === 'intent' && e.getAttribute('data-ref') === 'e1')[0];
  const head = skelOf(r, 'e1').restAnchor('head', { x: 0, y: 0 });
  const top = parseFloat(it.style.getPropertyValue('top'));
  // 头顶一列（2026-11-22）：名字牌贴头顶锚点（底边 = 头顶 − 2，高 = 字号 17 + 8），意图牌在名字上方（再 − 2）
  const nm = findAll(world, (e) => e.getAttribute('data-ts') === 'ename' && e.getAttribute('data-ref') === 'e1')[0];
  const ntop = parseFloat(nm.style.getPropertyValue('top')), nh = parseFloat(nm.style.getPropertyValue('height'));
  assert.ok(Math.abs(ntop + nh - (head.y - 2)) < 0.6, '名字牌底边 = 资产头顶锚点 − 2：' + (ntop + nh) + ' / ' + head.y);
  assert.equal(nh, 25);
  assert.ok(Math.abs(top - (ntop - 2 - 8 - HUD.intent.h)) < 0.6, '意图牌在名字上方（中间留 8 给蓄力条）：' + top + ' / ' + ntop);
  assert.notEqual(Math.round(head.y), 606 - LIFT - ECLS.M.headDy, '与灰盒头顶不同（说明真用了资产锚点）');
  const itj = findAll(world, (e) => e.getAttribute('data-ts') === 'intent' && e.getAttribute('data-ref') === 'e3')[0];
  assert.equal(parseFloat(itj.style.getPropertyValue('top')), 606 - LIFT - ECLS.S.headDy * 1 - 2 - (16.5 + 8) - 2 - 8 - HUD.intent.h, '灰盒水母仍按 layout（小型名字 16.5 号）');
  // 星痕牌：贴胸口锚点
  const mk = findAll(world, (e) => e.getAttribute('data-ts') === 'marks' && e.getAttribute('data-ref') === 'e1')[0];
  const chest = skelOf(r, 'e1').restAnchor('chest', { x: 0, y: 0 });
  assert.ok(Math.abs(parseFloat(mk.style.getPropertyValue('top')) - (chest.y - 10)) < 0.6);
  // 枪口：火枪少女有，露缇亚 / 灰盒退回胸口；feet = foot
  const S = ctx.services;
  const mz = S.anchor('p2', 'muzzle'), c2 = S.anchor('p2', 'chest');
  assert.ok(mz.x > c2.x + 20, '枪口在胸口前方（朝右）：' + JSON.stringify([mz, c2]));
  assert.deepEqual(S.anchor('p1', 'muzzle'), S.anchor('p1', 'chest'));
  assert.deepEqual(S.anchor('e3', 'muzzle'), S.anchor('e3', 'chest'));
  assert.deepEqual(S.anchor('p1', 'feet'), S.anchor('p1', 'foot'));
  const bossState = mkState();
  bossState.enemies = [E('boss', 'ise', { intent: bossState.enemies[0].intent })];
  stg.update(mkVm(bossState));
  const boss = skelOf(r, 'boss');
  const bossHead = boss.restAnchor('head', { x: 0, y: 0 });
  assert.ok(boss.restTop < bossHead.y, '伊瑟的部件高过头部锚点');
  const bossIntent = findAll(world, (el) => el.getAttribute('data-ts') === 'intent' && el.getAttribute('data-ref') === 'boss')[0];
  const intentBottom = parseFloat(bossIntent.style.getPropertyValue('top')) + HUD.intent.h;
  assert.ok(intentBottom <= boss.restTop - HUD.intent.gap + 0.6, '伊瑟意图牌让出部件的实际高度');
  stg.destroy();
  assert.equal(r.actors.length, 0, 'destroy 释放实例');
  assert.equal(r.disposed, false, '注入的渲染器由调用方 dispose');
  assert.deepEqual(errors, []);
  r.dispose();
});

test('加载中：灰盒先藏（data-wait + L3 data-actors=loading），加载完原地换成骨骼演员', async () => {
  const { r } = await mkRenderer(false);
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  stg.update(mkVm(st, { aim: { pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', legal: ['e1', 'e2', 'e3'], preview: null } }));
  const l3 = world.children.find((c) => c.getAttribute('class') === 'ts-l3');
  assert.equal(l3.getAttribute('data-actors'), 'loading');
  assert.equal(actorEl(world, 'e1').getAttribute('data-wait'), '');
  assert.equal(actorEl(world, 'e3').getAttribute('data-wait'), null, '没有资产的不等');
  // 确定性等待（不靠轮询次数）：r.preload 拿到的是 cast 正在等的同一批 ensure Promise（渲染器按 id 去重）；
  // 它们都结束后，cast 的回调 → stage 原地换人 → 去掉 loading 全是微任务，一次 setImmediate 必然排干。
  // 机器有负载时，花纹图集的分片烘焙（node 里退回 setTimeout 分片）可能比固定轮数的 flush 慢，旧写法会偶发失败。
  await r.preload(['lutia', 'gunner', 'crystal', 'spore']);
  await tick();
  assert.equal(l3.getAttribute('data-actors'), null, '加载完去掉 loading');
  assert.equal(byAttr(world, 'data-ts', 'actor').length, 5);
  assert.equal(actorEl(world, 'e1').getAttribute('data-skel'), 'crystal');
  assert.equal(actorEl(world, 'p2').getAttribute('data-skel'), 'gunner');
  assert.equal(actorEl(world, 'e1').getAttribute('data-hl'), 'targeted', '换人后高亮照 vm 重画');
  assert.equal(findAll(world, (e) => e.getAttribute('data-hit') === 'e1').length, 1, '命中区只有一份');
  assert.equal(ctx.services.hitTest(960, 606 - 100), 'e1');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

/* ---------------- 事件流 ---------------- */
test('出牌近战：命中帧兑现节拍、aim 给到、回位不占节拍并回到槽位；受击 / 死亡映射', async () => {
  const { r, env } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  const vm = mkVm(st);
  stg.update(vm);
  env.run(1000);
  assert.equal(env.pending(), 0, '静止待机：零 rAF、零计时器');
  const p1 = skelOf(r, 'p1'), e1 = skelOf(r, 'e1');
  const home = pt(ctx.services.anchor('p1', 'foot'));
  // 1P 打击 → 晶背甲兽
  const beat = stg.play({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1' }, vm);
  assert.ok(beat && typeof beat.then === 'function', '近战出牌返回节拍');
  assert.equal(p1.action, 'attack');
  const tHit = await runUntil(env, beat);
  const hitAt = p1._dbg.tpl.actions.attack.hit * 1000;
  assert.ok(tHit >= hitAt - 40 && tHit <= hitAt + 60, '节拍在命中帧兑现：' + tHit + 'ms / hit ' + hitAt);
  const foot = ctx.services.anchor('p1', 'foot');
  assert.ok(foot.x > home.x + 200, '命中时已冲到敌人跟前：' + foot.x);
  // damage → 敌人受击
  stg.play({ type: EV.DAMAGE, target: 'e1', src: 'p1', amount: 6, hpLoss: 6 }, vm);
  await flush();   // 受击等一个微任务：读 fx 同一事件里发的弹道飞行时间（远程命中对齐落点）；近战 / 没有消息的近战出手者 = 0 延时
  assert.equal(e1.action, 'hit');
  // cardMove → 回位：等攻击收势完就兑现（不等走回去）
  const back = stg.play({ type: EV.CARD_MOVE, pid: 'p1', uid: 'c1', id: 'strike', to: 'discard' }, vm);
  assert.ok(back && typeof back.then === 'function');
  const tBack = await runUntil(env, back);
  const A = p1._dbg.tpl.actions.attack;
  assert.ok(tBack > 0 && tBack <= (A.dur + (A.stop || 0)) * 1000 - hitAt + 60, '回位节拍 = 攻击收势剩余：' + tBack);
  assert.equal(p1.action, 'move', '兑现时开始走回去');
  env.run(1500); await flush();
  assert.deepEqual(pt(ctx.services.anchor('p1', 'foot')), home, '回到槽位');
  // 死亡：play 在 update 之前（控制器顺序），update 的 setPose('dead') 不打断死亡动作
  stg.play({ type: EV.DEATH, target: 'e1' }, vm);
  st.enemies[0].alive = false; st.enemies[0].intent = null;
  stg.update(mkVm(st));
  assert.equal(e1.action, 'death', '死亡动作没被 setPose 打断');
  env.run(1500); await flush();
  assert.equal(e1.state, 'dead');
  env.run(1000);
  assert.equal(env.pending(), 0, '动作演完：循环停');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

test('火枪少女射击：原地开火（不前冲），节拍在开枪帧兑现，aim = 目标胸口', async () => {
  const { r, env } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const vm = mkVm(mkState());
  stg.update(vm);
  env.run(500);
  const p2 = skelOf(r, 'p2');
  const home = pt(ctx.services.anchor('p2', 'foot'));
  for (const id of ['shot', 'strike']) {
    const beat = stg.play({ type: EV.CARD_PLAY, pid: 'p2', uid: 'c' + id, id, target: 'e1' }, vm);
    assert.ok(beat && typeof beat.then === 'function', id + '：返回节拍');
    assert.equal(p2.action, 'attack', id + '：远程演员演原地开火');
    const chest = ctx.services.anchor('e1', 'chest');
    const c = p2._dbg.c, tpl = p2._dbg.tpl, S = p2._dbg.S;
    assert.ok(Math.abs(tpl.footX + (chest.x - S.fx) / (S.flip * S.u) - c.aimX) < 0.5, id + '：aim 指向目标胸口');
    const t = await runUntil(env, beat);
    const hit = tpl.actions.attack.hit * 1000;
    assert.ok(t >= hit - 40 && t <= hit + 60, id + '：开枪帧兑现 ' + t + ' / ' + hit);
    assert.deepEqual(pt(ctx.services.anchor('p2', 'foot')), home, id + '：不前冲');
    const back = stg.play({ type: EV.CARD_MOVE, pid: 'p2', uid: 'c' + id, id, to: 'discard' }, vm);
    assert.equal(back, undefined, id + '：没冲出去就不回位');
    env.run(1500); await flush();
  }
  // 技能牌：原地施放，不占节拍
  assert.equal(stg.play({ type: EV.CARD_PLAY, pid: 'p2', uid: 'cd', id: 'defend', target: null }, vm), undefined);
  assert.equal(p2.action, 'cast');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

test('敌人出手：近战冲向点名目标、孢子菇原地吐（远程）、横扫原地攻击；星魂 / 复苏；速度同步', async () => {
  const { r, env } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  st.enemies.push(E('e4', 'spore', { intent: { move: 'spit', label: '孢子喷吐', kind: 'attack', dmg: 3, hits: 1, target: 'p2' } }));
  st.phase = 'enemy';
  const vm = mkVm(st);
  stg.update(vm);
  env.run(500);
  const e1 = skelOf(r, 'e1'), e2 = skelOf(r, 'e2'), e4 = skelOf(r, 'e4');
  // 晶背甲兽冲 1P
  const h0 = pt(ctx.services.anchor('e1', 'foot'));
  let beat = stg.play({ type: EV.ENEMY_ACT, eid: 'e1', kind: 'attack' }, vm);
  assert.equal(e1.action, 'attack');
  let t = await runUntil(env, beat);
  assert.ok(Math.abs(t - e1._dbg.tpl.actions.attack.hit * 1000) <= 60, '命中帧兑现 ' + t);
  assert.ok(ctx.services.anchor('e1', 'foot').x < h0.x - 200, '冲向左边的 1P');
  const back = stg.play({ type: EV.ENEMY_ACT_END, eid: 'e1' }, vm);
  await runUntil(env, back);
  env.run(1500); await flush();
  assert.deepEqual(pt(ctx.services.anchor('e1', 'foot')), h0, '回到槽位');
  // 孢子菇（远程）点名 2P：原地
  const s0 = pt(ctx.services.anchor('e4', 'foot'));
  beat = stg.play({ type: EV.ENEMY_ACT, eid: 'e4', kind: 'attack' }, vm);
  assert.equal(e4.action, 'attack');
  t = await runUntil(env, beat);
  assert.ok(t > 0);
  assert.ok(Math.abs(ctx.services.anchor('e4', 'foot').x - s0.x) < 12, '孢子菇不前冲（只有动作自带的几 px 前扑）');
  // 横扫：原地攻击，命中帧兑现
  beat = stg.play({ type: EV.ENEMY_ACT, eid: 'e2', kind: 'attack' }, vm);
  assert.equal(e2.action, 'attack');
  assert.ok((await runUntil(env, beat)) > 0);
  // 1P 倒下成星魂 → 复苏
  const p1 = skelOf(r, 'p1');
  stg.play({ type: EV.DOWN, pid: 'p1' }, vm);
  st.players.p1.down = true;
  stg.update(mkVm(st));
  assert.equal(p1.action, 'down', '星魂动作没被 setPose 打断');
  env.run(1500); await flush();
  assert.equal(p1.state, 'down');
  stg.play({ type: EV.REVIVE, pid: 'p1', hp: 15 }, vm);
  st.players.p1.down = false;
  stg.update(mkVm(st));
  assert.equal(p1.action, 'revive');
  env.run(1500); await flush();
  assert.equal(p1.state, 'idle');
  // 速度：vm.speed → renderer；speed 0 时 stage 不演
  let sp = null;
  const orig = r.setSpeed;
  r.setSpeed = (s) => { sp = s; orig(s); };
  stg.update(mkVm(st, { speed: 2 }));
  assert.equal(sp, 2);
  stg.update(mkVm(st, { speed: 0 }));
  assert.equal(sp, 0);
  assert.equal(stg.play({ type: EV.ENEMY_ACT, eid: 'e1', kind: 'attack' }, mkVm(st, { speed: 0 })), undefined);
  r.setSpeed = orig;
  r.setSpeed(1);
  env.run(1000);
  assert.equal(env.pending(), 0, '静止待机零循环');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

/* ---------------- 待机动作（默认开）与省电模式 ---------------- */
test('待机动作默认开：循环按待机帧率跑、各实例相位不同；省电模式切到静止待机 → 零 rAF、零计时器；关掉省电又动起来', async () => {
  const { r, env } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r } });   // 不固定 powerSave：跟设置走（node 里没有 localStorage = 关）
  stg.mount(ctx);
  const st = mkState();
  st.enemies[2] = E('e3', 'spore');
  stg.update(mkVm(st));
  assert.equal(r.idleMode, 'breathe');
  env.run(1000);
  const f0 = r.stats().loop.frames;
  env.run(1000);
  const fr = r.stats().loop.frames - f0;
  assert.ok(fr >= 12 && fr <= 31, '待机在跑（假渲染器 15fps 口径；正式战斗 smoothPlayback 为 30）：' + fr);
  assert.ok(env.pending() > 0);
  const a = skelOf(r, 'e2')._dbg.W, b = skelOf(r, 'e3')._dbg.W;
  let same = true; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-4) same = false;
  assert.ok(!same, '两只孢子菇待机不同步');
  setPowerSave(true);
  assert.equal(r.idleMode, 'still');
  env.run(1500);
  assert.equal(env.pending(), 0, '省电：静止待机零循环');
  setPowerSave(false);
  assert.equal(r.idleMode, 'breathe');
  env.run(500);
  assert.ok(env.pending() > 0, '关掉省电：又动起来');
  // 页面隐藏 → 停
  env.setHidden(true);
  assert.equal(env.pending(), 0, '页面隐藏：零 rAF、零计时器');
  env.setHidden(false);
  stg.destroy();
  setPowerSave(true);
  assert.equal(r.idleMode, 'breathe', 'destroy 后不再跟设置（退订）');
  setPowerSave(false);
  assert.deepEqual(errors, []);
  r.dispose();
});

test('按角色认人：局内选角把火枪少女排在 1P 时 1P 演火枪少女；没有资产的角色（诺瓦）用席位缺省', async () => {
  const { r } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  st.players.p1.name = '菲尔'; st.players.p2.name = '露缇亚';
  stg.update(mkVm(st));
  assert.equal(actorEl(world, 'p1').getAttribute('data-skel'), 'gunner');
  assert.equal(actorEl(world, 'p2').getAttribute('data-skel'), 'lutia');
  assert.equal(byAttr(world, 'data-ts', 'actor').length, 5);
  assert.equal(findAll(world, (e) => e.getAttribute('data-hit') === 'p1').length, 1, '命中区跟着换');
  assert.deepEqual(pt(ctx.services.anchor('p1', 'foot')), { x: SC1.players.p1.x, y: SC1.players.p1.y }, '换人后摆回站位');
  st.players.p1.name = '露缇亚'; st.players.p2.name = '诺瓦';   // 调试战斗：2P 原型占位名 → 席位缺省火枪少女
  stg.update(mkVm(st));
  assert.equal(actorEl(world, 'p1').getAttribute('data-skel'), 'lutia');
  assert.equal(actorEl(world, 'p2').getAttribute('data-skel'), 'gunner');
  assert.equal(r.actors.length, 4, '换人不留旧实例（2 人 + 晶背甲兽 + 孢子菇；水母是灰盒）');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

test('按开战配置的 chars 选演员：1P 选火枪少女 → 1P 演火枪少女；没有 chars 时按角色名 / 席位缺省', async () => {
  const { r } = await mkRenderer();
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  let cfg = { enc: 'E1', seed: 1, chars: { p1: 'gunner', p2: 'lutia' } };
  ctx.config = () => JSON.parse(JSON.stringify(cfg));
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();   // 名字是 'p1' / 'p2'：认不出角色，只能靠 chars
  stg.update(mkVm(st));
  assert.equal(actorEl(world, 'p1').getAttribute('data-skel'), 'gunner');
  assert.equal(actorEl(world, 'p2').getAttribute('data-skel'), 'lutia');
  // 重开一场、换了配置（battleStart 时重读）；没有 chars → 席位缺省
  cfg = { enc: 'E1', seed: 2 };
  stg.play({ type: EV.BATTLE_START, snapshot: st }, mkVm(st));
  stg.update(mkVm(st));
  assert.equal(actorEl(world, 'p1').getAttribute('data-skel'), 'lutia');
  assert.equal(actorEl(world, 'p2').getAttribute('data-skel'), 'gunner');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

/* ---------------- 首领阶段二换造型（技术美术 2026-11-21）---------------- */
test('首领阶段二：e.phase 变成 2 的那一次原地换成阶段二演员（huanmu → huanmu2），值没变不再换；名单重建时已在阶段二直接用阶段二演员', async () => {
  const { r, env } = await mkRenderer(false);
  await r.preload(['lutia', 'gunner', 'huanmu', 'huanmu2', 'qiandeng', 'qiandeng2']);
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  st.enemies = [E('e1', 'huanmu', { hp: 300, maxHp: 300, phase: 1 })];
  stg.update(mkVm(st));
  const skel = () => actorEl(world, 'e1').getAttribute('data-skel');
  assert.equal(skel(), 'huanmu');
  const before = actorEl(world, 'e1');
  stg.update(mkVm(st, { rev: 2 }));
  assert.equal(actorEl(world, 'e1'), before, '阶段没变：不换');
  st.enemies[0].phase = 2;
  stg.update(mkVm(st, { rev: 3 }));
  assert.equal(skel(), 'huanmu2', '阶段二换成衔尾环');
  const after = actorEl(world, 'e1');
  assert.notEqual(after, before);
  assert.deepEqual(pt(ctx.services.anchor('e1', 'foot')), { x: 1230, y: 598 - LIFT }, '站在首领槽');
  stg.update(mkVm(st, { rev: 4 }));
  assert.equal(actorEl(world, 'e1'), after, '阶段二之后值没变：不再换');
  await runUntil(env, new Promise((res) => setTimeout(res, 0)), 1500);
  // 千灯同理
  st.enemies = [E('e2', 'qiandeng', { phase: 2 })];
  stg.update(mkVm(st, { rev: 5 }));
  assert.equal(actorEl(world, 'e2').getAttribute('data-skel'), 'qiandeng2', '名单重建时已在阶段二：直接用阶段二演员');
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

/* ---------------- 第三幕首领编队：冰甲浮在缄身前、雪牙站霍克身边（技术美术 2026-11-21）---------------- */
test('第三幕首领编队：缄 + 3 片冰甲 → 首领槽 + GUARD0–2（不溢出、脚底不低于首领）；霍克 + 雪牙 → 雪牙站首领身边的前排槽（中型）', async () => {
  const { formation } = await import('../index.js');
  const f1 = formation([E('b', 'jian'), E('a1', 'iceArmor'), E('a2', 'iceArmor'), E('a3', 'iceArmor')], SC1);
  assert.equal(f1.get('b').slot, 'BOSS');
  assert.deepEqual(['a1', 'a2', 'a3'].map((id) => f1.get(id).slot), ['GUARD0', 'GUARD1', 'GUARD2']);
  for (const id of ['a1', 'a2', 'a3']) { const g = f1.get(id).fig; assert.ok(g.x < SC1.boss.x - 150 && g.y <= SC1.boss.y + 0.5, id + ' 在首领身前（朝玩家一侧）且脚底不低于首领：' + g.x + ',' + g.y); }
  // 冰甲碎了一片、重铸长出新的：活着的不挪，新片接替空位
  const st = [E('b', 'jian'), E('a1', 'iceArmor'), E('a2', 'iceArmor', { alive: false }), E('a3', 'iceArmor'), E('a4', 'iceArmor')];
  const f2 = formation(st, SC1, f1);
  assert.equal(f2.get('a1').slot, 'GUARD0'); assert.equal(f2.get('a3').slot, 'GUARD2'); assert.equal(f2.get('a4').slot, 'GUARD1');
  const f3 = formation([E('h', 'hawk3'), E('w', 'snowfang')], SC1);
  assert.equal(f3.get('h').slot, 'BOSS');
  assert.equal(f3.get('w').slot, 'E1'); assert.equal(f3.get('w').cls, 'M');
  for (const m of [f1, f2, f3]) for (const [, v] of m) assert.notEqual(v.slot, 'X', '不溢出');
});

test('第三幕首领阶段二：缄 → 渊心、千须 → 深喉、霍克 → 冰冠解冻（原地换演员）', async () => {
  const { r } = await mkRenderer(false);
  await r.preload(['lutia', 'gunner', 'jian', 'jian2', 'iceArmor', 'qianxu', 'qianxu2', 'hawk3', 'hawk32', 'snowfang']);
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  for (const [key, p2] of [['jian', 'jian2'], ['qianxu', 'qianxu2'], ['hawk3', 'hawk32']]) {
    st.enemies = [E('e1', key, { phase: 1 }), ...(key === 'jian' ? [E('e2', 'iceArmor')] : key === 'hawk3' ? [E('e2', 'snowfang')] : [])];
    stg.update(mkVm(st, { rev: Math.random() }));
    assert.equal(actorEl(world, 'e1').getAttribute('data-skel'), key);
    if (st.enemies[1]) assert.equal(actorEl(world, 'e2').getAttribute('data-skel'), st.enemies[1].key);
    st.enemies[0].phase = 2;
    stg.update(mkVm(st, { rev: Math.random() }));
    assert.equal(actorEl(world, 'e1').getAttribute('data-skel'), p2);
  }
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

/* ---------------- 终幕首领（终幕程序演员岗 2026-11-21；dev/终幕首领_程序演员_v1.md）---------------- */
const ACT4_ACTORS = ['loomGuard', 'loomGuard2', 'starTide', 'starTide2', 'shuttleLord', 'shuttleLord2', 'warpLoom', 'vegaWeft', 'loomHeart'];
test('终幕首领映射：六个敌人 key 各有演员、三位守关有阶段二造型；资产是代码画（带程序占位标记 source: proc-act4）或终幕生图（ref 终幕_v1/）；登场 / 换造型的演员带 transform', async () => {
  const { ENEMY_LOOK } = await import('../index.js');
  const { ENEMY_ACTORS_P2 } = await import('../cast.js');
  const { ENEMY_GLYPH } = await import('../intent_lines.js');
  for (const k of ['loomGuard', 'starTide', 'shuttleLord', 'warpLoom', 'vegaWeft', 'loomHeart']) {
    assert.equal(ENEMY_ACTORS[k], k, k + ' 的演员'); assert.equal(ENEMY_LOOK[k].cls, 'B', k + ' 是首领体型'); assert.ok(ENEMY_GLYPH[k] && ENEMY_GLYPH[k] !== 'shard', k + ' 目标端符号（终幕不用晶芒）');
  }
  assert.deepEqual(['loomGuard', 'starTide', 'shuttleLord'].map((k) => ENEMY_ACTORS_P2[k]), ['loomGuard2', 'starTide2', 'shuttleLord2']);
  for (const id of ACT4_ACTORS) {
    const rig = JSON.parse(fs.readFileSync(path.join(DIR, id, 'rig.json'), 'utf8'));
    // 终幕技术美术接入 2026-11-22：守卫 / 梭长 / 经 / 纬·维迦换成生图网格演员（work/final_art/build.mjs，不带标记 → 占位脚本跳过）；星潮 / 经纬之心仍是代码画
    if (/^(starTide2?|loomHeart)$/.test(id)) assert.equal(rig.source, 'proc-act4', id + ' 程序占位标记（生成脚本据此不覆盖生图资产）');
    else { assert.match(rig.ref, /^终幕_v1\/a4_boss_/, id + ' 终幕生图'); assert.ok(!rig.source, id + ' 生图资产不带占位标记'); }
    assert.equal(rig.cls, 'B'); assert.equal(rig.range, 'ranged', id + ' 原地出手');
  }
  for (const id of ['loomGuard2', 'starTide2', 'shuttleLord2', 'vegaWeft', 'loomHeart']) assert.ok(JSON.parse(fs.readFileSync(path.join(DIR, id, 'rig.json'), 'utf8')).actions.transform, id + ' 有 transform');
});

test('终幕首领编队：守关 + 孢冠回响的寄生孢囊 → 首领槽 + 宿主身前（不溢出）；经 → 维迦 → 经纬之心依次占首领槽，倒下的上一段留在原位、不占部件位', async () => {
  const { formation } = await import('../index.js');
  const f1 = formation([E('b', 'loomGuard'), E('p', 'sporePod', { host: 'p1', owner: 'b' })], SC1);
  assert.equal(f1.get('b').slot, 'BOSS'); assert.equal(f1.get('p').slot, 'HOST');
  const g = f1.get('p').fig, pl = SC1.players.p1;
  assert.ok(Math.abs(g.x - (pl.x + 105 * (pl.face || 1))) < 1 && g.y < pl.y, '孢囊在宿主身前偏上：' + g.x + ',' + g.y);
  assert.ok(Math.abs(g.x - SC1.boss.x) > 300, '孢囊不压在首领身上');
  for (const k of ['starTide', 'shuttleLord']) assert.equal(formation([E('b', k)], SC1).get('b').slot, 'BOSS');
  // 经纬：三段是三个独立敌人（core spawn）；新的一段生成时旧的已倒下
  const s1 = formation([E('w', 'warpLoom')], SC1);
  const s2 = formation([E('w', 'warpLoom', { alive: false }), E('v', 'vegaWeft')], SC1, s1);
  assert.equal(s2.get('v').slot, 'BOSS'); assert.equal(s2.get('w').slot, 'BOSS', '倒下的经留在首领位放完死亡动作');
  assert.deepEqual(pt(s2.get('w').fig), pt(s1.get('w').fig)); assert.equal(s2.get('w').cls, 'B', '不缩成小型');
  const s3 = formation([E('w', 'warpLoom', { alive: false }), E('v', 'vegaWeft', { alive: false }), E('h', 'loomHeart')], SC1, s2);
  assert.equal(s3.get('h').slot, 'BOSS'); assert.equal(s3.get('v').slot, 'BOSS'); assert.equal(s3.get('h').fig.x, SC1.boss.x);
  // 没有上次编队（读档重建）：倒下的前两段也叠在首领位，不占部件位
  const s4 = formation([E('w', 'warpLoom', { alive: false }), E('v', 'vegaWeft', { alive: false }), E('h', 'loomHeart')], SC1);
  assert.deepEqual(['w', 'v', 'h'].map((id) => s4.get(id).slot), ['BOSS', 'BOSS', 'BOSS']);
  for (const m of [f1, s2, s3, s4]) for (const [, v] of m) assert.ok(v.slot !== 'X' && !/^LIMB/.test(v.slot), '不溢出、不占部件位：' + v.slot);
});

test('终幕首领阶段二：织机守卫 → 织网、星潮 → 大潮、梭长 → 终考（原地换演员）；经纬三段依次换演员', async () => {
  const { r } = await mkRenderer(false);
  await r.preload(['lutia', 'gunner', 'spore', ...ACT4_ACTORS]);
  const doc = makeDoc();
  const { ctx, world, errors } = mkCtx(doc);
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  const st = mkState();
  for (const [key, p2] of [['loomGuard', 'loomGuard2'], ['starTide', 'starTide2'], ['shuttleLord', 'shuttleLord2']]) {
    st.enemies = [E('e1', key, { phase: 1, tide: 'ebb' }), ...(key === 'loomGuard' ? [E('e2', 'sporePod', { host: 'p1', owner: 'e1' })] : [])];
    stg.update(mkVm(st, { rev: Math.random() }));
    assert.equal(actorEl(world, 'e1').getAttribute('data-skel'), key);
    if (st.enemies[1]) assert.equal(actorEl(world, 'e2').getAttribute('data-skel'), 'spore', '寄生孢囊复用孢子菇演员');
    st.enemies[0].phase = 2; st.enemies[0].tide = 'flood'; st.enemies[0].examOk = 1;
    stg.update(mkVm(st, { rev: Math.random() }));
    assert.equal(actorEl(world, 'e1').getAttribute('data-skel'), p2);
    assert.deepEqual(pt(ctx.services.anchor('e1', 'foot')), { x: 1230, y: 598 - LIFT }, '站在首领槽');
  }
  st.enemies = [E('w', 'warpLoom')];
  stg.update(mkVm(st, { rev: Math.random() }));
  assert.equal(actorEl(world, 'w').getAttribute('data-skel'), 'warpLoom');
  st.enemies = [E('w', 'warpLoom', { alive: false }), E('v', 'vegaWeft')];
  stg.update(mkVm(st, { rev: Math.random() }));
  assert.equal(actorEl(world, 'v').getAttribute('data-skel'), 'vegaWeft');
  st.enemies = [E('w', 'warpLoom', { alive: false }), E('v', 'vegaWeft', { alive: false }), E('h', 'loomHeart')];
  stg.update(mkVm(st, { rev: Math.random() }));
  assert.equal(actorEl(world, 'h').getAttribute('data-skel'), 'loomHeart');
  assert.deepEqual(pt(ctx.services.anchor('h', 'foot')), { x: 1230, y: 598 - LIFT });
  stg.destroy();
  assert.deepEqual(errors, []);
  r.dispose();
});

test('终幕机制提示 bossLevel：星潮涨潮 → 1、退潮 → 0；梭长考题合格 → 1；倒下 → 0（只读 core 状态）', async () => {
  const { bossLevel } = await import('../index.js');
  const st = { enemies: [] };
  assert.equal(bossLevel(E('t', 'starTide', { tide: 'flood' }), st), 1);
  assert.equal(bossLevel(E('t', 'starTide', { tide: 'ebb' }), st), 0);
  assert.equal(bossLevel(E('t', 'starTide', { tide: 'flood', alive: false }), st), 0);
  assert.equal(bossLevel(E('s', 'shuttleLord', { examOk: 1 }), st), 1);
  assert.equal(bossLevel(E('s', 'shuttleLord', { examOk: 0 }), st), 0);
  assert.equal(bossLevel(E('g', 'loomGuard'), st), null);
  for (const id of ['starTide', 'starTide2', 'shuttleLord', 'shuttleLord2']) assert.ok(JSON.parse(fs.readFileSync(path.join(DIR, id, 'rig.json'), 'utf8')).actions.idle.p.levels.length >= 2, id + ' 有 idle.p.levels');
});
