/* 战斗原型整合测试（纯 node，不开浏览器、不占槽位）：node tools/test_battle.mjs
 * 用 tools/integ/domstub.mjs 的 DOM 桩，把真的 stage / hud / cards / fx 四个模块挂到真的控制器上，按 UI 消息与键盘走完整流程：
 *   ① E1–H4 × 2 个种子，speed 0：随机"玩家"经 SELECT / AIM / dispatch / Tab / E 打到分出胜负（或回合上限），
 *      每步空闲时断言：模块没有报错；呈现状态 = 真状态；预备中的牌都在手里；静止时再 update 一遍 DOM 写入为 0；
 *      本机手牌元素数 = 手牌数；意图牌数 = 有意图的存活敌人数；结束后按 config + log 回放校验和一致。
 *   ② 同种子同决策跑两遍：事件流与校验和全等（界面路径不引入不确定性）。
 *   ③ speed 25 实际播演出：busy 期间切换延后、指令按顺序排队（FIFO，E 不吞掉排队的出牌）、重开延后且作废旧链、空闲后没有残留动画。
 *   ⑤ 页面隐藏：控制器不推进事件（fx 开 / 关两种），可见后接着播完；星印选敌进 vm.aim（stage 画可选框）。
 *   ④ 键盘与弹层栈：Esc 只关栈顶 / 栈空发 HOTKEY、死层被清掉、Tab 切换（弹层打开时不响应）、E 结束回合并自动切到搭档、
 *      胜负后 E 无效；右键空白 = 取消、右键单位不重复取消。
 *   ⑥ 首领星位盘（伊瑟 B1 / 衡 B2）：node 侧用同一份 core 规划指令（tools/integ/boss_plan.mjs），界面侧逐条回放到合体技解锁；
 *      开盘后星位盘层 / 费用字 / 面板都在、选中牌有星位预览、点合体按钮（热座替两人按下）当场发动；每步空闲不变量 + 回放校验和；speed 25 再播一遍演出不报错。
 * 输出逐条 FAIL，最后一行 PASS|FAIL 汇总，有失败退出码 1。SELFCHECK=1 故意造一条失败（确认断言真的在查）。 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as core from '../src/core/index.js';
import { createController } from '../src/battle/controller.js';
import { createStage } from '../src/battle/stage/index.js';
import { createHud } from '../src/battle/hud/index.js';
import { createCards } from '../src/battle/cards/index.js';
import { createFx } from '../src/battle/fx/index.js';
import { createConstView } from '../src/battle/constellation/index.js';
import { iconParts, statusIconKey } from '../src/battle/world_view.js';
import { recipeFor } from '../src/battle/fx/vfx_recipes.js';
import { planBoss } from './integ/boss_plan.mjs';
import { UI, CMD } from '../src/battle/contracts.js';
import { makeDom, readTokens, key } from './integ/domstub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = readTokens(join(ROOT, 'src/ui/tokens.css'));
const R = core.selectors;

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + String(JSON.stringify(extra)).slice(0, 400) : ''));
  return false;
}
if (process.env.SELFCHECK) ok(false, '故意失败（自检）');

/** mulberry32：测试自己的随机流（决定"玩家"怎么点），与规则随机流无关。 */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];

/** 起一套：DOM 桩 + 四个真模块 + 控制器。 */
function boot(opt = {}) {
  const fxOn = opt.fx !== false;
  const dom = makeDom({ tokens: TOKENS, timeScale: opt.timeScale == null ? 1 : opt.timeScale });
  const app = dom.doc.createElement('div');
  app.id = 'app';
  dom.doc.body.appendChild(app);
  const errors = [];
  const fxEnv = {
    doc: dom.doc, win: dom.win, now: () => performance.now(),
    raf: (f) => setTimeout(() => f(performance.now()), 16), caf: (t) => clearTimeout(t),
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
  };
  const views = [createStage(), createHud(), createCards(), createFx({ env: fxEnv, enabled: fxOn }), createConstView()];
  const ctrl = createController({
    core, root: app, doc: dom.doc, win: dom.win, views, mode: 'hotseat', speed: opt.speed == null ? 0 : opt.speed,
    report: (where, e) => errors.push(where + ': ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e)),
  });
  // 控制台告警也收集（模块缺词 / 缺服务时会 warn）
  ctrl.start(opt.cfg || { enc: opt.enc || 'E1', seed: opt.seed == null ? 1 : opt.seed });
  return { dom, app, ctrl, api: ctrl.testApi(), errors, views };
}

/** 以界面的方式做一步：选牌（SELECT + AIM）→ 指向目标（AIM）→ 出牌（dispatch），或切换 / 结束回合 / 星魂之助 / 唤醒 / 亮牌。 */
function act(T, rnd, stats) {
  const { ctrl, dom } = T;
  const vm = ctrl.vm(), S = vm.state;
  const me = vm.local, p = S.players[me];
  if (p.down) {
    if (!p.soulAidUsed && rnd() < 0.7) {
      const kind = pick(rnd, ['guard', 'draw', 'mark']);
      const foes = S.enemies.filter((e) => e.alive).map((e) => e.id);
      ctrl.ctx.dispatch({ type: CMD.SOUL_AID, pid: me, kind, target: kind === 'mark' ? pick(rnd, foes) : null });
      stats.soul++;
    } else key(dom, 'e');
    return;
  }
  const playable = p.hand.filter((c) => R.canPlay(S, me, c.uid).ok);
  const r = rnd();
  if (playable.length && r < 0.72) {
    const c = pick(rnd, playable);
    const tg = R.cardTargets(S, me, c.uid);
    ctrl.emit(UI.SELECT, { pid: me, uid: c.uid });
    ctrl.emit(UI.AIM, { pid: me, uid: c.uid, target: null });
    ok(vm.prep[me] && vm.prep[me].uid === c.uid, 'SELECT 写进 vm.prep');
    ok(vm.aim && vm.aim.uid === c.uid && Array.isArray(vm.aim.legal), 'AIM 写进 vm.aim（含合法目标）');
    let target = null;
    if (tg.kind === 'enemy' || tg.kind === 'player' || tg.kind === 'trapOwner') {
      if (!tg.refs.length) return;
      target = pick(rnd, tg.refs);
      ctrl.emit(UI.AIM, { pid: me, uid: c.uid, target });
      ok(vm.prep[me].target === target, 'AIM 同时更新 vm.prep[pid].target');
      if (tg.kind === 'enemy' && core.CARDS[c.id].dmg) {
        const pv = vm.aim.preview && vm.aim.preview[target];
        ok(pv && pv.dmg > 0, '空闲时瞄准敌人有伤害预览', { id: c.id, pv: vm.aim.preview });
        stats.previews++;
      }
    }
    const cmd = tg.kind === 'trapOwner'
      ? { type: CMD.SET_TRAP, pid: me, uid: c.uid, owner: target }
      : { type: CMD.PLAY_CARD, pid: me, uid: c.uid, target: tg.kind === 'enemy' || tg.kind === 'player' ? target : null };
    ctrl.ctx.dispatch(cmd);
    stats.cards++;
    return;
  }
  if (r < 0.78) { const before = vm.local; key(dom, 'Tab'); ok(vm.busy || vm.local !== before, 'Tab 切换角色'); stats.tabs++; return; }
  if (r < 0.81) { const rv = R.canRevive(S, me); if (rv.ok) { ctrl.ctx.dispatch({ type: CMD.REVIVE, pid: me }); stats.revives++; return; } }
  if (r < 0.84) { ctrl.ctx.dispatch({ type: CMD.REVEAL_HAND, pid: me, on: !p.revealed }); stats.reveals++; return; }
  // 结束回合：E 键（准备 → 搭档没准备就自动切过去）
  const mateReady = S.players[vm.partner].ready;
  key(dom, 'e');
  stats.ends++;
  if (!mateReady && S.phase === 'player') ok(vm.busy || vm.local === other(me), 'E 结束回合后自动切到还没准备的搭档');
}
const other = (pid) => (pid === 'p1' ? 'p2' : 'p1');

/** 空闲时的不变量。 */
function checkIdle(T, tag) {
  const { ctrl, api, dom, errors } = T;
  const vm = ctrl.vm();
  ok(!vm.busy, tag + ' 空闲时 busy = false');
  ok(vm.pending == null, tag + ' 空闲时没有 pending', vm.pending);
  ok(Array.isArray(vm.queued) && vm.queued.length === 0, tag + ' 空闲时没有排队的指令', vm.queued);
  ok(errors.length === 0, tag + ' 模块没有报错', errors.slice(0, 3));
  const a = JSON.stringify(api.shown()), b = JSON.stringify(api.state());
  ok(a === b, tag + ' 呈现状态 = 真状态');
  const S = vm.state;
  for (const pid of ['p1', 'p2']) {
    const pp = vm.prep[pid];
    if (pp) ok(S.players[pid].hand.some((c) => c.uid === pp.uid) && !S.players[pid].ready && !S.players[pid].down, tag + ' 预备中的牌在手里且该角色没准备 / 没倒下', pp);
  }
  // 静止时再 update 一遍：DOM 写入为 0（契约 §8 update 幂等）
  const w0 = ctrl.writes(), d0 = dom.doc._writes;
  ctrl.setSpeed(vm.speed);
  const w1 = ctrl.writes(), d1 = dom.doc._writes;
  ok(w1 === w0, tag + ' 静止时重复 update 不写 DOM（stats.writes）', { w0, w1, per: ctrl.views.map((v) => v.stats && v.stats.writes) });
  ok(d1 === d0, tag + ' 静止时重复 update 不写 DOM（桩计数）', { d0, d1 });
  // 本机手牌元素 = 手牌数；意图牌 = 有意图的存活敌人
  const hand = S.players[vm.local].hand;
  const cards = T.app.querySelectorAll('[data-ts="card"][data-pid="' + vm.local + '"]');
  ok(cards.length === hand.length, tag + ' 本机手牌元素数 = 手牌数', { dom: cards.length, hand: hand.length });
  const shownIntents = T.app.querySelectorAll('[data-ts="intent"]').filter((el) => !el.hasAttribute('hidden'));
  const want = S.enemies.filter((e) => e.alive && e.intent).length;
  ok(shownIntents.length === want, tag + ' 显示的意图牌数 = 有意图的存活敌人数', { dom: shownIntents.length, want });
}

async function playBattle(T, seed, tag, maxSteps = 400) {
  const rnd = rng(seed);
  const stats = { cards: 0, ends: 0, tabs: 0, soul: 0, revives: 0, reveals: 0, previews: 0, steps: 0 };
  await T.api.idle();
  checkIdle(T, tag + ' 开局');
  for (let i = 0; i < maxSteps; i++) {
    const S = T.ctrl.vm().state;
    if (S.phase !== 'player' || S.turn > 30) break;
    act(T, rnd, stats);
    stats.steps++;
    await T.api.idle();
    checkIdle(T, tag + ' 第' + i + '步');
    if (fail > 40) break;
  }
  return stats;
}

/* ======================= ① 全部开放遭遇 × 2 种子，speed 0 ======================= */
let wins = 0, losses = 0, totalCmds = 0;
for (const enc of core.PROTO_ENCOUNTERS) {
  for (const seed of [1, 7]) {
    const T = boot({ enc, seed, speed: 0 });
    const tag = enc + '/s' + seed;
    const st = await playBattle(T, seed * 31 + enc.charCodeAt(1), tag);
    const S = T.ctrl.vm().state;
    if (S.phase === 'won') wins++; else if (S.phase === 'lost') losses++;
    ok(st.cards > 3 && st.ends > 0, tag + ' 随机玩家真的出过牌、结束过回合', st);
    const rc = T.api.replayCheck();
    ok(rc.ok, tag + ' 按 config + log 回放校验和一致', rc);
    totalCmds += rc.cmds;
    // 胜负后 E 无效（玩法系统/坑.md #9）
    if (S.phase === 'won' || S.phase === 'lost') {
      const n = T.api.log().length;
      key(T.dom, 'e');
      await T.api.idle();
      ok(T.api.log().length === n, tag + ' 胜负后按 E 不发指令');
      ok(T.app.querySelector('[data-ts="result"]') && T.app.querySelector('[data-ts="result"]').getAttribute('data-outcome') === S.phase, tag + ' 结算面板 data-outcome = phase');
    }
    T.ctrl.destroy();
  }
}
ok(wins + losses > 0, '至少有几场分出了胜负', { wins, losses });
console.log('① 14 场：胜 ' + wins + ' / 负 ' + losses + ' / 共 ' + totalCmds + ' 条指令');

/* ======================= ② 同种子同决策两遍：事件流与校验和全等 ======================= */
{
  const runs = [];
  for (let k = 0; k < 2; k++) {
    const T = boot({ enc: 'H3', seed: 99, speed: 0 });
    await playBattle(T, 4242, '确定性#' + k, 120);
    runs.push({ sum: T.api.checksum(), ev: JSON.stringify(T.api.events()), log: JSON.stringify(T.api.log()) });
    T.ctrl.destroy();
  }
  ok(runs[0].sum === runs[1].sum && runs[0].ev === runs[1].ev && runs[0].log === runs[1].log, '同种子同决策：事件流 / 指令 / 校验和全等');
}

/* ======================= ③ 实际播演出（speed 25）：延后、缓冲、重开 ======================= */
{
  const T = boot({ enc: 'E2', seed: 3, speed: 25 });
  const { ctrl, api } = T;
  ok(ctrl.vm().busy, '开局演出期间 busy = true');
  await api.idle();
  checkIdle(T, 'speed25 开局');
  const left = T.dom.doc.getAnimations().map((a) => a.el.className + ' ' + (a.el.getAttribute('data-uid') || ''));
  await new Promise((r) => setTimeout(r, 300));   // 不占节拍的尾巴（手牌入场 / 重排）在 speed 25 下 ≤ 几十毫秒
  ok(T.dom.doc.getAnimations().length === 0, '空闲 300ms 后没有残留的动画（getAnimations 为空）', { atIdle: left, after: T.dom.doc.getAnimations().map((a) => a.el.className) });
  if (left.length) console.log('  （空闲那一刻仍在播的尾巴：' + left.join(', ') + '）');
  // busy 期间切换延后
  const vm = ctrl.vm();
  const S = vm.state;
  const strikes = S.players.p1.hand.filter((c) => c.id === 'strike' || c.id === 'starMark' || c.id === 'pinShot');
  const foe = S.enemies.find((e) => e.alive).id;
  if (strikes.length >= 1) {
    ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: strikes[0].uid, target: foe });
    ok(vm.busy, '出牌后进入演出（busy）');
    ctrl.emit(UI.SWITCH, { pid: 'p2' });
    ok(vm.local === 'p1', 'busy 时切换延后');
    await api.idle();
    ok(vm.local === 'p2', '播完后执行延后的切换');
    checkIdle(T, 'speed25 切换后');
  }
  // 演出期间的指令按顺序排队（FIFO）：打 A → 打 B → 按 E，B 不会被 E 吞掉（审查 #14）
  ctrl.switchTo('p1');
  await api.idle();
  const h1 = vm.state.players.p1.hand.filter((c) => R.canPlay(vm.state, 'p1', c.uid).ok && core.CARDS[c.id].target === 'enemy');
  const foe2 = vm.state.enemies.find((e) => e.alive).id;
  if (h1.length >= 2) {
    const n0 = api.log().length;
    ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: h1[0].uid, target: foe2 });
    ok(vm.busy, '出 A 后进入演出');
    const r2 = api.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: h1[1].uid, target: foe2 });
    ok(r2.buffered === true && vm.queued.length === 1 && vm.queued[0].uid === h1[1].uid, 'busy 时 B 进队列（vm.queued）', { r2, q: vm.queued });
    const r2b = api.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: h1[1].uid, target: foe2 });
    ok(r2b.buffered === true && vm.queued.length === 1, '完全相同的指令不重复排队', vm.queued);
    const bEl = T.app.querySelector('[data-ts="card"][data-uid="' + h1[1].uid + '"]');
    ok(bEl && bEl.hasAttribute('data-pending'), '排队中的牌压暗（data-pending）');
    key(T.dom, 'e');                                   // E：准备排在 B 后面
    await api.idle();
    const lg = api.log().slice(n0).map((c) => c.type + ':' + (c.uid || c.pid));
    ok(lg.length === 3 && lg[0] === 'playCard:' + h1[0].uid && lg[1] === 'playCard:' + h1[1].uid && lg[2] === 'endTurn:p1', '先进先出：A → B → endTurn（B 没被 E 吞掉）', lg);
    ok(vm.state.players.p1.ready && vm.local === 'p2', 'E 照常准备并自动切到搭档');
    checkIdle(T, 'speed25 排队后');
  } else ok(false, '（手牌里能打敌人的牌不到 2 张，排队用例没跑到：换种子）', h1.map((c) => c.id));
  // 重开：busy 时延后；开新一场后旧链作废
  const enc0 = api.config().enc, seed0 = api.config().seed;
  key(T.dom, 'e');                                 // p1 准备 → 自动切到 p2
  await api.idle();
  key(T.dom, 'e');                                 // p2 准备 → 敌方回合（演出）
  ok(vm.busy, '两人都准备后敌方回合在播');
  ctrl.emit(UI.RESTART, { next: true });
  ok(api.config().enc === enc0, 'busy 时重开延后');
  await api.idle();
  const c1 = api.config();
  ok(c1.enc === core.PROTO_ENCOUNTERS[(core.PROTO_ENCOUNTERS.indexOf(enc0) + 1) % core.PROTO_ENCOUNTERS.length] && c1.seed === seed0 + 1, '下一场 = 下一个遭遇、种子 +1', c1);
  ok(api.log().length === 0 && vm.state.turn === 1 && vm.local === 'p1', '新一场从第 1 回合、1P 开始，指令日志清空');
  checkIdle(T, 'speed25 重开后');
  // 切换遭遇（hud 结算面板的 enc 字段）
  await api.restart({ enc: 'H4', seed: 5 });
  ok(api.config().enc === 'H4' && api.config().seed === 5, '__ts.restart 指定遭遇与种子');
  checkIdle(T, 'speed25 指定遭遇');
  ctrl.emit(UI.RESTART, { next: false, enc: 'E3' });
  await api.idle();
  ok(api.config().enc === 'E3', 'RESTART.enc 切换遭遇');
  // speed 25 打几回合，覆盖全部演出路径
  const st = await playBattle(T, 77, 'speed25 对局', 60);
  ok(st.cards > 0, 'speed25 对局出过牌', st);
  await api.idle();
  await new Promise((r) => setTimeout(r, 300));
  ok(T.dom.doc.getAnimations().length === 0, 'speed25 对局后 300ms 没有残留的动画', T.dom.doc.getAnimations().map((a) => a.el.className));
  T.ctrl.destroy();
}

/* ======================= ④ 键盘、弹层栈、右键 ======================= */
{
  const T = boot({ enc: 'E1', seed: 2, speed: 0 });
  const { ctrl, api, dom } = T;
  await api.idle();
  const hot = [];
  ctrl.on(UI.HOTKEY, (p) => hot.push(p && p.key));
  const layers = ctrl.ctx.services.layers;
  // Esc 只关栈顶
  const a = dom.doc.createElement('div'), b = dom.doc.createElement('div');
  T.app.appendChild(a); T.app.appendChild(b);
  const closed = [];
  layers.push(a, () => closed.push('a'));
  layers.push(b, () => closed.push('b'));
  key(dom, 'Escape');
  ok(closed.join() === 'b' && hot.length === 0, 'Esc 只关栈顶，不发 HOTKEY', { closed, hot });
  // 弹层打开时 Tab 不切换
  const loc0 = ctrl.vm().local;
  key(dom, 'Tab');
  ok(ctrl.vm().local === loc0, '弹层打开时 Tab 不切换');
  layers.pop(a);
  key(dom, 'Escape');
  ok(closed.join() === 'b' && hot.join() === 'cancel', '栈空时 Esc 发 HOTKEY cancel；pop(el) 不调 onClose', { closed, hot });
  // 死层：只删 DOM 不出栈
  const c = dom.doc.createElement('div');
  T.app.appendChild(c);
  layers.push(c, () => closed.push('c'));
  c.remove();
  key(dom, 'Escape');
  ok(!closed.includes('c') && hot.length === 2, '已离开 DOM 的死层被清掉，Esc 照常发 HOTKEY', { closed, hot });
  // Tab 切换
  key(dom, 'Tab');
  ok(ctrl.vm().local === other(loc0), 'Tab 切换到搭档');
  key(dom, 'Tab');
  ok(ctrl.vm().local === loc0, '再按 Tab 切回来');
  // 输入框里按键不触发游戏快捷键
  const inp = dom.doc.createElement('input');
  T.app.appendChild(inp);
  inp.focus();
  key(dom, 'Tab');
  ok(ctrl.vm().local === loc0, '焦点在输入框时 Tab 不切换');
  inp.blur();
  // 右键空白 = 取消；右键单位（stage 已处理并 preventDefault）不重复取消
  const h0 = hot.length;
  dom.doc.body.dispatch('contextmenu', { button: 2 });
  ok(hot.length === h0 + 1, '右键空白发 HOTKEY cancel');
  const actor = T.app.querySelector('[data-hit="e1"]');
  const picks = [];
  ctrl.on(UI.PICK, (p) => picks.push(p));
  if (actor) {
    actor.dispatch('contextmenu', { button: 2 });
    ok(hot.length === h0 + 1 && picks.length === 1 && picks[0].button === 2, '右键单位：stage 发 PICK{button:2}，控制器不重复取消', { hot: hot.length, picks });
  } else ok(false, '找到敌人 e1 的命中区');
  // 选中后取消：SELECT 清 prep 与 aim
  const S = ctrl.vm().state, me = ctrl.vm().local;
  const card = S.players[me].hand[0];
  ctrl.emit(UI.SELECT, { pid: me, uid: card.uid });
  ctrl.emit(UI.AIM, { pid: me, uid: card.uid, target: null });
  ok(ctrl.vm().prep[me] && ctrl.vm().aim, '选中后有 prep 与 aim');
  key(dom, 'Tab');
  ok(ctrl.vm().prep[me] && ctrl.vm().prep[me].uid === card.uid && !ctrl.vm().aim, '切走后选中保留为"预备中"，aim 清掉');
  key(dom, 'Tab');
  ok(ctrl.vm().aim && ctrl.vm().aim.uid === card.uid, '切回来恢复自己的瞄准');
  ctrl.emit(UI.SELECT, { pid: me, uid: null });
  ok(!ctrl.vm().prep[me] && !ctrl.vm().aim, 'SELECT uid:null 清掉 prep 与 aim');
  // 拒绝：DENY 带原指令
  const denies = [];
  ctrl.on(UI.DENY, (p) => denies.push(p));
  const r = api.dispatch({ type: CMD.PLAY_CARD, pid: me, uid: 'c999', target: null });
  ok(r.ok === false && denies.length === 1 && denies[0].cmd && denies[0].reason === r.reason && ctrl.vm().pending == null, '被拒的指令广播 DENY{cmd, reason}，pending 清掉', { r, denies });
  // E：准备并切到搭档；搭档再 E → 敌方回合 → 新回合
  const turn0 = ctrl.vm().state.turn;
  key(dom, 'e');
  await api.idle();
  ok(ctrl.vm().state.players[me].ready && ctrl.vm().local === other(me), 'E：准备并自动切到搭档');
  key(dom, 'e');
  await api.idle();
  ok(ctrl.vm().state.turn === turn0 + 1 && ctrl.vm().state.phase === 'player', '两人都 E 后进入下一回合');
  checkIdle(T, '键盘用例后');
  T.ctrl.destroy();
  ok(dom.win.listenerCount('keydown') === 0 && dom.win.listenerCount('contextmenu') === 0 && dom.win.listenerCount('resize') === 0, 'destroy 撤掉 window 上的监听');
}

/* ======================= ⑥ 首领星位盘 + 合体技（伊瑟 B1 / 衡 B2）======================= */
for (const [enc, seed, speed] of [['B1', 5, 0], ['B2', 3, 0], ['B1', 5, 25]]) {
  const cfg = { enc, seed, run: true, hp: { p1: 400, p2: 400 }, chars: { p1: 'lutia', p2: 'gunner' }, names: { p1: '露缇亚', p2: '菲尔' },
    decks: { p1: core.CHARACTERS.lutia.deck.slice(), p2: core.CHARACTERS.gunner.deck.slice() } };
  const T = boot({ cfg, speed });
  const { ctrl, api, app } = T;
  const tag = `星位盘 ${enc}/s${seed}/speed${speed}`;
  await api.idle();
  const plan = planBoss(api.config(), { until: 'unlock' });
  ok(plan.at.open > 0 && plan.at.unlock > 0, tag + '：规划到合体技解锁', plan.at);
  const board = () => app.querySelector('[data-ts="constBoard"]'), panel = () => app.querySelector('[data-ts="constPanel"]'), btn = () => app.querySelector('[data-ts="comboBtn"]');
  ok(board() && board().style.display === 'none' && panel().style.display === 'none', tag + '：开盘前星位盘与面板都藏着');
  let n = 0, sawPreview = false, sawHoverPreview = false, sawStarBadge = false;
  for (const cmd of plan.cmds) {
    // 悬停 / 选中这张牌（预览）→ 出牌
    if (cmd.uid && ctrl.vm().state.const && cmd.pid === ctrl.vm().local && speed === 0) {
      if (app.querySelectorAll('.ts-card-slot[data-star]').length && [...app.querySelectorAll('.ts-card-spip')].some((el) => /✦ (?:点亮|连星)「/.test(el.textContent))) sawStarBadge = true;
      ctrl.emit('card:hover', { pid: cmd.pid, uid: cmd.uid });
      if (app.querySelectorAll('.ts-const-lb[data-pv]').length) sawHoverPreview = true;
      ctrl.emit('card:hover', { pid: null, uid: null });
      ctrl.emit(UI.SELECT, { pid: cmd.pid, uid: cmd.uid });
      ctrl.emit(UI.AIM, { pid: cmd.pid, uid: cmd.uid, target: cmd.target ?? cmd.owner ?? null });
      if (app.querySelectorAll('.ts-const-lb[data-pv]').length) sawPreview = true;
    }
    const r = api.dispatch(cmd);
    if (r && r.ok === false) { ok(false, tag + '：规划的指令被拒', { cmd, r }); break; }
    await api.idle();
    if (++n % 10 === 0 || n === plan.at.open || n === plan.cmds.length) checkIdle(T, tag + ' #' + n);
    if (n === plan.at.open) {
      const v = R.constellationView(ctrl.vm().state);
      ok(v && board().style.display !== 'none' && panel().style.display !== 'none', tag + '：开盘后星位盘层与面板显示', { v: !!v });
      ok(app.querySelectorAll('.ts-const-lb').length === v.slots.length && app.querySelectorAll('.ts-const-star').length === v.slots.length, tag + '：费用字 / 星位数 = 盘上星位数', { lb: app.querySelectorAll('.ts-const-lb').length, n: v.slots.length });
      ok(btn().getAttribute('data-mode') === 'locked', tag + '：解锁前合体按钮锁着', btn().getAttribute('data-mode'));
    }
  }
  if (speed === 0) ok(sawPreview && sawHoverPreview && sawStarBadge, tag + '：手牌带星位徽章，悬停与选中牌时费用字有星位预览（data-pv）');
  const S = ctrl.vm().state;
  ok(S.const && S.const.unlocked && !S.const.used, tag + '：回放后合体技已解锁、未发动');
  const lit = S.const.lit.filter(Boolean).length, litDom = app.querySelectorAll('.ts-const-lb[data-lit]').length;
  ok(lit === litDom, tag + '：亮着的费用字 = 规则状态里的亮星', { lit, litDom });
  ok(btn().getAttribute('data-mode') === 'ready' || btn().getAttribute('data-mode') === 'off', tag + '：解锁后按钮可按（或付不起时说明原因）', btn().getAttribute('data-mode'));
  if (btn().getAttribute('data-mode') === 'ready') {
    const hp0 = S.enemies.find((e) => e.id === S.const.eid).hp;
    btn().dispatch('click', {});
    await api.idle();
    const S2 = ctrl.vm().state, boss = S2.enemies.find((e) => e.id === S2.const.eid);
    ok(S2.const.used && S2.stats.combo === 1, tag + '：热座点一下合体按钮 = 两人都按下、当场发动', { used: S2.const.used, combo: S2.stats.combo });
    ok(boss.hp < hp0 || !boss.alive, tag + '：合体技打掉首领生命', { hp0, hp: boss.hp });
    ok(btn().getAttribute('data-mode') === 'used', tag + '：发动后按钮显示已发动', btn().getAttribute('data-mode'));
    ok(board().style.display === 'none' && panel().style.display === 'none', tag + '：合体技发动后自动关闭星位盘与面板');
    ok(app.querySelectorAll('.ts-card-slot[data-star]').length === 0, tag + '：合体技发动后清除手牌星位提示');
    ok(api.events().some((e) => e.type === 'comboFire' && e.by.length >= 1 && e.name), tag + '：comboFire 事件带 by / name（切入演出读它）');
  }
  checkIdle(T, tag + ' 结束');
  ok(api.replayCheck().ok, tag + '：按 config + log 回放校验和一致');
  T.ctrl.destroy();
  ok(!app.querySelector('[data-ts="constPanel"]'), tag + '：destroy 撤掉星位盘面板');
}

// 归途星图同时有两档伤害和按钮状态，搭档确认与能量不足都要在面板上可见。
{
  const { doc } = makeDom({ tokens: TOKENS });
  const { state } = core.createBattle({ seed: 3, decks: core.STARTER_DECK, encDef: { tier: 'boss', act: 4, list: [['loomHeart', 0]] } });
  state.const.segs = core.ENEMIES.loomHeart.constellation.shapes.slice(0, 3).map((shape) => shape.id);
  state.const.formed = state.const.segs.length;
  state.const.unlocked = true;
  const vm = { state, local: 'p1', mode: 'hotseat' };
  const view = createConstView();
  view.mount({ dom: { stage: doc.body, ui: doc.body, world: doc.body }, rules: R });
  const forecast = R.comboView(state, vm.local).note;
  function checkHint(action) {
    view.update(vm);
    const hint = doc.body.querySelector('.ts-const-sub').textContent;
    ok(hint.includes(forecast) && hint.includes(action), '归途星径同时显示两档伤害和' + action, hint);
  }
  checkHint('点此合体');
  vm.mode = 'lan';
  checkHint('两人各按');
  const energy = state.players.p1.energy;
  state.players.p1.energy = 0;
  checkHint('能量不足');
  state.players.p1.energy = energy;
  core.apply(state, { type: 'combo', pid: 'p1', on: true });
  checkHint('等搭档按');
  vm.local = 'p2';
  checkHint('点此发动');
  const writes = view.stats.writes;
  view.update(vm);
  ok(view.stats.writes === writes, '归途星径提示静止时零写入');
  view.destroy();
}

// 凛与菲尔的配方页按关系阶段换招。联机可看公开的牌类需求，亮牌后才显示搭档的实际缺口。
{
  const { doc } = makeDom({ tokens: TOKENS });
  const rin = core.CHARACTERS.rin, gunner = core.CHARACTERS.gunner;
  const config = {
    seed: 3, names: { p1: rin.name, p2: gunner.name }, decks: { p1: rin.deck, p2: gunner.deck },
    encDef: { tier: 'boss', act: 4, list: [['loomHeart', 0]] },
    rules: { rinBond: 'rift', comboLean: { p1: 'rimeSeal', p2: 'burst' } },
  };
  const view = createConstView();
  let lunge;
  view.mount({ dom: { stage: doc.body, ui: doc.body, world: doc.body }, rules: R,
    on(type, listener) { if (type === 'stage:lunge') lunge = listener; } });
  const vm = { state: core.createBattle(config).state, local: 'p1', mode: 'lan', speed: 0 };
  const recipe = doc.body.querySelector('[data-ts="comboRecipe"]');
  view.update(vm);
  const tab = kind => recipe.querySelector('[data-kind="' + kind + '"]');
  ok(tab('duo') && tab('rimeSeal') && tab('burst') && !tab('iceFire'), '凛与菲尔裂隙时，三招为双星合击 / 霜封 / 焚星');
  config.rules.rinBond = 'mended';
  vm.state = core.createBattle(config).state;
  view.update(vm);
  ok(tab('iceFire') && !tab('duo') && tab('iceFire').getAttribute('aria-pressed') === 'true', '和解后均衡页替换成冰火交织');
  ok(recipe.textContent.includes('每对额外受到 4 伤害'), '冰火交织展示消耗冰火后每对的追加伤害');
  tab('rimeSeal').dispatch('click', {});
  ok(recipe.textContent.includes('伤害降低 40%') && recipe.textContent.includes('冻伤补至上限'), '霜封配方页展示首领冻结降伤 40% 与冻伤上限');
  const row = pid => recipe.querySelector('.ts-recipe-player[data-pid="' + pid + '"]');
  ok(row('p1').querySelector('.ts-recipe-hand') && row('p2').querySelector('.ts-recipe-chip') && !row('p2').querySelector('.ts-recipe-hand'), '联机未亮牌时只显示自己的手牌缺口');
  vm.state.players.p2.revealed = true;
  view.play({ type: 'reveal', pid: 'p2' }, vm); view.update(vm);
  ok(row('p2').querySelector('.ts-recipe-hand'), '搭档亮牌后可查看其实际手牌缺口');
  const panel = doc.body.querySelector('[data-ts="constPanel"]');
  ok(panel.style.left === '644px' && parseFloat(panel.style.width) === 312, '天穹星冕位于顶部中路');
  const dock = doc.body.querySelector('[data-ts="comboRecipeDock"]');
  const peek = dock && dock.querySelector('[data-ts="comboRecipePeek"]');
  ok(peek && peek.textContent.includes('悬停展开') && !dock.hasAttribute('data-open'), '收起时有醒目的「悬停展开」');
  dock.dispatch('pointerenter', {});
  ok(dock.hasAttribute('data-open') && peek.textContent.includes('移开收起'), '悬停后配方展开，并改口提示移开收起');
  dock.dispatch('pointerleave', {});
  ok(!dock.hasAttribute('data-open') && peek.textContent.includes('悬停展开'), '移开后配方收起');
  dock.dispatch('pointerenter', {});
  let alpha = 1, count = 0;
  dock.animate = frames => { count++; alpha = Math.min(...frames.map(f => f.opacity)); };
  lunge({ box: { x: 0, y: 300, w: 100, h: 100 }, dx: 0, dy: 0, dur: 180 });
  lunge({ box: { x: 1050, y: 150, w: 100, h: 100 }, dx: 200, dy: 0, dur: 180 });
  ok(count === 1 && alpha === 0.35, '展开的配方被近战穿过时淡到 35%，没有经过时保留原色');
  const target = vm.state.enemies[0];
  Object.assign(target, { frost: 3, frozen: 1, iceCrack: 2 });
  Object.assign(vm.state.players.p1, { frost: 1, armor: 4, edge: 5 });
  const states = [...R.statusList(vm.state, target.id), ...R.statusList(vm.state, 'p1')];
  for (const [key, label, value] of [['frostWound','冻伤',3], ['frozen','冻结',1], ['iceCrack','冰裂',2], ['armor','霜铠',4], ['edge','凝锋',5], ['frost','霜痕',1]]) {
    const icon = statusIconKey(key);
    ok(states.some(s => s.key === key && s.label === label && s.value === value) && icon !== 'h:unknown' && iconParts(icon)?.length, label + '在状态行有正确词条、层数和图集路径');
  }
  const cards = Object.values(core.CARDS).filter(c => c.char === 'rin');
  ok(cards.length === 52 && cards.every(c => { const r = recipeFor(c, 'rin'); return r.has && r.theme === 'ice'; }), '凛的 52 张职业牌各有已注册的冰色特效配方');
  view.destroy();
}

/* ======================= ⑤ 页面隐藏：控制器整体暂停（fx 开 / 关都成立），可见后接着播 ======================= */
for (const fxOn of [true, false]) {
  const T = boot({ enc: 'E1', seed: 2, speed: 1, fx: fxOn });
  const { ctrl, api, dom } = T;
  const tag = '隐藏暂停（fx ' + (fxOn ? '开' : '关') + '）';
  await api.idle();
  key(dom, 'e');                                     // 1P 准备 → 切到 2P
  await api.idle();
  dom.doc.hidden = true; dom.doc.visibilityState = 'hidden';
  dom.doc._fire({ type: 'visibilitychange' }, 'bub');
  key(dom, 'e');                                     // 2P 准备 → 敌方回合入队
  const rev0 = ctrl.vm().rev, phase0 = ctrl.vm().state.phase, ev0 = ctrl.vm().state.turn;
  await new Promise((r) => setTimeout(r, 400));
  ok(ctrl.vm().busy && ctrl.vm().rev === rev0 && ctrl.vm().state.phase === phase0, tag + '：隐藏期间不推进事件（rev 不涨、阶段不变）', { rev0, rev: ctrl.vm().rev, phase: ctrl.vm().state.phase });
  dom.doc.hidden = false; dom.doc.visibilityState = 'visible';
  dom.doc._fire({ type: 'visibilitychange' }, 'bub');
  await api.idle();
  ok(ctrl.vm().state.turn === ev0 + 1 && ctrl.vm().state.phase === 'player', tag + '：可见后接着播完，进入下一回合', { turn: ctrl.vm().state.turn });
  checkIdle(T, tag);
  ok(api.replayCheck().ok, tag + '：回放校验一致');
  T.ctrl.destroy();
}
/* 星印选敌进 vm.aim（kind 'soulMark'）：stage 照常画可选框与聚焦圈（审查 #22） */
{
  const T = boot({ enc: 'E1', seed: 2, speed: 0 });
  const { ctrl, api } = T;
  await api.idle();
  const vm = ctrl.vm();
  vm.state.players.p1.down = true;                   // 只改呈现状态，模拟"本机是星魂"
  ctrl.emit(UI.SOUL_AIM, { pid: 'p1', on: true });
  ok(vm.aim && vm.aim.kind === 'soulMark' && vm.aim.legal.length === 2, 'SOUL_AIM on → vm.aim = soulMark，合法目标 = 存活敌人', vm.aim);
  ctrl.emit(UI.HOVER, { ref: 'e1' });
  ok(vm.aim && vm.aim.target === 'e1', '指着敌人 = 瞄准它', vm.aim);
  const a1 = T.app.querySelector('[data-ts="actor"][data-ref="e1"]'), a2 = T.app.querySelector('[data-ts="actor"][data-ref="e2"]');
  ok(a1.getAttribute('data-hl') === 'targeted' && a2.getAttribute('data-hl') === 'targetable', 'stage：正选的敌人实框、其余可选虚框（与出牌选敌一致）', [a1.getAttribute('data-hl'), a2.getAttribute('data-hl')]);
  ctrl.emit(UI.SOUL_AIM, { pid: 'p1', on: false });
  ok(vm.aim === null && !a2.getAttribute('data-hl'), 'SOUL_AIM off → 退出选敌、高亮撤掉');
  vm.state.players.p1.down = false;
  T.ctrl.destroy();
}

/* CORE_REV 25（审核 1123）：伏星悬停卡上方那一行读 trapView 的开局收益 / 兼得 / 已触发（原来只写"还能等 2 个敌方回合 · 之后兜底翻开"，开局兑现类其实只等 1 个）
 * ——起一场 1P 牌组全是星棘+ 的战斗，盖给自己 → 悬停伏星位 → 文字写兼得与开局收益（已触发的 fired 同步在 test_core「CORE_REV 25」段测）。 */
{
  const deck = Array.from({ length: 10 }, () => ({ id: 'starThorn', up: 1 }));
  const T = boot({ cfg: { enc: 'E1', seed: 3, decks: { p1: deck, p2: core.STARTER_DECK.p2 } }, speed: 0 });
  const { ctrl, api } = T;
  await api.idle();
  const S0 = ctrl.vm().state, c = S0.players.p1.hand.find((x) => x.id === 'starThorn');
  ctrl.ctx.dispatch({ type: CMD.SET_TRAP, pid: 'p1', uid: c.uid, owner: 'p1' });
  await api.idle();
  const ref = 'p1#t' + ctrl.vm().state.players.p1.traps.findIndex((t) => t && t.id === 'starThorn');
  const note = () => { const el = T.app.querySelector('.ts-card-trapnote'); return el && !el.hasAttribute('hidden') ? String(el.textContent || '') : ''; };
  ctrl.emit(UI.HOVER, { ref });
  await api.idle();
  const t0 = note(), tv0 = R.trapView(ctrl.vm().state, ref);
  ok(/兼得/.test(t0) && /开局/.test(t0) && t0.includes(String(core.CARDS_UP.starThorn.trap.dawn.thorns)) && !/兜底/.test(t0) && tv0.left === 1, '伏星悬停：兼得伏星写开局收益（不再写"之后兜底翻开"），trapView.left = 1', { t0, tv0 });
  ctrl.emit(UI.HOVER, { ref: null });
  checkIdle(T, '伏星悬停（开局兑现）');
  T.ctrl.destroy();
}

/* CORE_REV 26（审核 1123「制作人保留的三项」）走界面路径（真控制器 + 四个真模块）：
 * ① 一环解封：凛的牌组只有两张一环解封、开战 1 生命。原来两张互相抽回来、同回合无限出（三项上限跟着无限叠）；现在各打一次就进消耗堆。
 *    旧修订的战斗档（指令日志里有第三次、第四次出牌）读档接着打：停在第一条不再合法的指令，不报错、呈现状态 = 真状态。
 * ② 冷热冲击：菲尔点火、凛浇灭，伤害事件的来源是凛（原来为空），事件照常演完、重放校验一致。 */
{
  const chars = { p1: 'rin', p2: 'gunner' };
  const base = core.battleConfig({ enc: 'E1', seed: 5, chars, firstBattle: true, decks: { p1: [{ id: 'unsealOne' }, { id: 'unsealOne' }] } });
  const cfg = { ...base, run: true, chars, hp: { p1: 1, p2: 60 } };
  const T = boot({ cfg, speed: 0 });
  const { ctrl, api } = T;
  await api.idle();
  let n = 0;
  for (; n < 12; n++) {
    const c = ctrl.vm().state.players.p1.hand.find((x) => x.id === 'unsealOne');
    if (!c || !R.canPlay(ctrl.vm().state, 'p1', c.uid).ok) break;
    ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: c.uid, target: null });
    await api.idle();
  }
  const p = api.state().players.p1;
  ok(n === 2 && p.exhaust.filter((c) => c.id === 'unsealOne').length === 2 && p.hand.length === 0 && p.bc.frostCap === 2 && p.bc.edgeCap === 2 && p.bc.armorCap === 2 && p.hp === 1,
    '一环解封（界面路径）：1 生命时两张各打一次就进消耗堆，上限各 +2（原来同回合无限出）', { n, bc: p.bc, hand: p.hand.length, exhaust: p.exhaust.length });
  checkIdle(T, '一环解封消耗');
  ok(api.replayCheck().ok, '一环解封消耗：回放校验一致');
  // 旧档：改前的日志里同一回合还有第三、四次出牌（两张互相抽回来）——新规则下只接到第二条
  const log = api.log(), plays = log.filter((c) => c.type === CMD.PLAY_CARD);
  const old = log.concat(plays.map((c) => ({ ...c })), [{ type: CMD.END_TURN, pid: 'p1' }]);
  const kept = ctrl.resume(cfg, old);
  await api.idle();
  ok(kept === log.length && api.log().length === log.length && T.errors.length === 0, '旧修订的战斗档读档：停在第一条不再合法的指令（第三次出牌），不报错', { kept, want: log.length, errors: T.errors.slice(0, 2) });
  checkIdle(T, '旧档接着打');
  T.ctrl.destroy();
}
for (const speed of [0, 25]) {
  const chars = { p1: 'rin', p2: 'gunner' };
  const deck = (id) => Array.from({ length: 10 }, () => ({ id }));
  const base = core.battleConfig({ enc: 'E1', seed: 6, chars, firstBattle: true, rinBond: 'rift', decks: { p1: deck('coldWake'), p2: deck('snapShot') } });
  const T = boot({ cfg: { ...base, run: true, chars }, speed });
  const { ctrl, api } = T;
  await api.idle();
  const S0 = ctrl.vm().state, e = S0.enemies.find((x) => x.alive), f0 = e.frost | 0;
  ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p2', uid: S0.players.p2.hand.find((c) => c.id === 'snapShot').uid, target: e.id });
  await api.idle();
  ok((api.state().enemies.find((x) => x.id === e.id).burn | 0) === 1, '冷热冲击（界面路径，speed ' + speed + '）：菲尔先点 1 层火');
  const n0 = api.events().length;
  ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: ctrl.vm().state.players.p1.hand.find((c) => c.id === 'coldWake').uid, target: e.id });
  await api.idle();
  const sh = api.events().slice(n0).filter((x) => x.type === 'damage' && x.cause === 'thermalShock');
  const e1 = api.state().enemies.find((x) => x.id === e.id);
  ok(sh.length === 0 && (e1.burn | 0) === 1 && f0 === 0 && (e1.frost | 0) === 3 && (api.state().stats.dmgBy.p1 || 0) === 0,
    '未和解（界面路径，speed ' + speed + '）：寒流不再浇灭灼烧，两层并存（开局 0 冻伤 + 3 = 3），没有冷热冲击', { sh, burn: e1.burn, f0, frost: e1.frost, dmgBy: api.state().stats.dmgBy });
  checkIdle(T, '冰火共存 speed ' + speed);
  ok(api.replayCheck().ok, '冰火共存 speed ' + speed + '：回放校验一致');
  T.ctrl.destroy();
}

console.log((fail ? 'FAIL' : 'PASS') + ' 战斗整合测试：通过 ' + pass + '，失败 ' + fail);
process.exit(fail ? 1 : 0);
