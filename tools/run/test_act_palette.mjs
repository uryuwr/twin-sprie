/* 进战斗时的本幕（色板 / 面板环境光）· node 单测（战斗视觉岗 2026-11-23；坑_背景与统一渲染 SV2 / AP1）
 * 运行（工程根目录）：node tools/run/test_act_palette.mjs（不开浏览器，约 1 秒）
 * 根因：控制器 normalize 的白名单漏了 act → stage 在 battleStart 读不到幕号 → 不经地图跃迁进战斗时全局舞台停在第一幕、面板环境光所有局内战斗停在第一幕。
 * 查：
 *   ① 局内配置（core_adapter.battleConfig）经控制器 start / resume 后 config().act 还在（第二、三、终幕）；
 *   ② 局域网：主机战斗通道存的配置带 act（重连时 sendWorld 补发的 bstart 用的就是它）；客户端用这份配置开局后 config().act 一致；
 *   ③ 战斗舞台视图：battleStart 按 config().act 写面板环境光 --amb；页面隐藏时读档（battleStart 被重放作废、只 update）也补上本幕。
 * 浏览器全链路（全局舞台 stats().act / 色板 / v2 烘焙键）：node tools/run.mjs act_palette。 */
import * as core from '../../src/core/index.js';
import { createController } from '../../src/battle/controller.js';
import { createHostBattle, createClientBattle } from '../../src/net/battle_channel.js';
import { battleConfig } from '../../src/run/core_adapter.js';
import * as flow from '../../src/run/flow.js';
import { createStage } from '../../src/battle/stage/index.js';
import { ambOf } from '../../src/battle/director.js';
import { EV } from '../../src/battle/contracts.js';
import { scene, PLAN } from '../../src/battle/layout.js';
import { createActorRenderer, getActorRenderer } from '../../src/actors/index.js';
import { fakeGL, fakeCanvas, fakeEnv, fakeSource, heroRig } from '../../src/actors/test/fakes.mjs';
import { makeDom } from '../integ/domstub.mjs';
import { makeDoc } from '../../src/battle/stage/test/domstub.mjs';

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('PASS ' + msg); return true; }
  fail++; console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + String(JSON.stringify(extra)).slice(0, 300) : ''));
  return false;
}

/** 一局停在某一幕的战斗步骤（和 __run.quickBattle(enc, { act }) 同口径）。 */
function runAt(act, enc) {
  const run = flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
  run.act = act; run.steps = []; run.step = { t: 'battle', kind: 'fight', enc, tag: '' };
  return battleConfig(run, enc, 7);
}
function ctrlWith(channel) {
  const dom = makeDom({});
  const app = dom.doc.createElement('div'); app.id = 'app'; dom.doc.body.appendChild(app);
  const errors = [];
  const ctrl = createController({ core, root: app, doc: dom.doc, win: dom.win, views: [], channel, mode: channel ? 'lan' : 'hotseat', speed: 0,
    report: (w, e) => errors.push(w + ': ' + ((e && e.message) || e)) });
  return { ctrl, api: ctrl.testApi(), errors };
}

/* ① 局内配置经控制器保留幕号 */
for (const [act, enc] of [[2, 'HA2'], [3, 'HB1'], [4, 'B4']]) {
  const cfg = runAt(act, enc);
  ok(cfg.act === act, `battleConfig 写了第 ${act} 幕`, cfg.act);
  const T = ctrlWith(null);
  T.ctrl.start(cfg);
  ok(T.api.config().act === act, `控制器 start 后 config().act = ${act}（${enc}）`, T.api.config().act);
  T.ctrl.resume(cfg, []);
  ok(T.api.config().act === act, `控制器 resume（读档接着打）后 config().act = ${act}`, T.api.config().act);
  ok(T.errors.length === 0, `控制器无报错（${enc}）`, T.errors);
}
{
  const T = ctrlWith(null);
  T.ctrl.start({ enc: 'H1', seed: 1 });
  ok(!('act' in T.api.config()), '调试入口（非局内）配置不多出 act 字段（?enc= 仍按 ?act= / 第一幕）', T.api.config());
}

/* ② 局域网主机 / 客户端 */
{
  const cfg = runAt(3, 'HB1');
  const sent = [];
  const hb = createHostBattle({ core, bid: 1, pid: 'p1', send: (m) => sent.push(m) });
  const H = ctrlWith(hb);
  H.ctrl.start(cfg);
  ok(hb.config() && hb.config().act === 3, '主机战斗通道存的配置带 act（重连补发 bstart 用它）', hb.config() && hb.config().act);
  const cb = createClientBattle({ core, bid: 1, pid: 'p2', send: () => {} });
  const C = ctrlWith(cb);
  C.ctrl.start(JSON.parse(JSON.stringify(hb.config())));   // 客户端：takeBattle 拿到的就是 bstart.config
  ok(C.api.config().act === 3, '客户端（加入 / 重连）用主机配置开局后 config().act = 3', C.api.config().act);
  ok(core.checksum(hb.state()) === core.checksum(cb.state()), '带 act 的配置两端校验和一致（core 不读 act）');
  ok(H.errors.length === 0 && C.errors.length === 0, '联机两端控制器无报错', H.errors.concat(C.errors));
}

/* ③ 战斗舞台视图：battleStart / 页面隐藏时读档都写本幕的面板环境光 */
{
  const old = getActorRenderer(); if (old) old.dispose();
  const r = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource({ lutia: heroRig(), gunner: heroRig() }), env: fakeEnv(), idleMode: 'still' });
  const doc = makeDoc();
  let cfg = { act: 3 };
  const errors = [];
  const ctx = {
    dom: { stage: doc.createElement('div'), world: doc.createElement('div'), ui: doc.createElement('div') },
    dispatch() {}, emit() {}, on: () => () => {}, report: (w, e) => errors.push(w + ': ' + ((e && e.message) || e)),
    rules: {}, data: { CARDS: {} }, services: {}, vm: () => null, config: () => JSON.parse(JSON.stringify(cfg)),
  };
  const P = (id) => ({ id, name: id, hp: 75, maxHp: 75, block: 0, energy: 3, maxEnergy: 3, hand: [], draw: [], discard: [], exhaust: [], powers: [],
    traps: [null, null], down: false, ready: false, revealed: false, soulAidUsed: false, str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0 });
  const st = (enc, seed) => ({ v: 1, enc, seed, turn: 1, phase: 'player', acting: null, players: { p1: P('p1'), p2: P('p2') }, enemies: [] });
  const vm = (state) => ({ state, local: 'p1', partner: 'p2', mode: 'hotseat', scene: scene(PLAN, '1P'), prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 1, rev: 1 });
  const amb = () => doc.documentElement.style.getPropertyValue('--amb');
  const stg = createStage({ actors: { renderer: r, powerSave: true } });
  stg.mount(ctx);
  stg.play({ type: EV.BATTLE_START, snapshot: st('HB1', 1) }, vm(st('HB1', 1)));
  stg.update(vm(st('HB1', 1)));
  ok(amb() === ambOf(3).amb, 'battleStart 按 config().act 写第三幕面板环境光', { got: amb(), want: ambOf(3).amb });
  cfg = { act: 2 };
  stg.update(vm(st('HA2', 5)));   // 新的一场但 battleStart 没演（页面隐藏时 resumeBattle 作废了开局演出，只 updateAll）
  ok(amb() === ambOf(2).amb, '没演 battleStart 的新一场（隐藏页读档）也补上第二幕', { got: amb(), want: ambOf(2).amb });
  cfg = { act: 4 };
  stg.update(vm(st('HA2', 5)));
  ok(amb() === ambOf(2).amb, '同一场的普通 update 不重读配置');
  ok(errors.length === 0, '舞台视图无报错', errors);
  stg.destroy(); r.dispose();
}

console.log(`${fail ? 'FAIL' : 'PASS'} test_act_palette：PASS ${pass}，FAIL ${fail}`);
process.exit(fail ? 1 : 0);
