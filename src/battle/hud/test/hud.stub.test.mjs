// hud 模块 DOM 桩空跑（node src/battle/hud/test/hud.stub.test.mjs）：不开浏览器、不起 Vite。
// 覆盖：mount / 各种局面的 update（幂等：同一 vm 再 update 写入为 0）/ 按钮发的指令 / DENY / 星魂之助选敌 / 唤醒预检 /
//       横幅节拍 / 结算 600ms 锁 / 牌堆分页 / 浮窗 / destroy 清理；外加 hud.css 与 JS 的静态规则检查。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { makeDoc, El } from './domstub.mjs';
import { createHud } from '../index.js';
import { UI, CMD, EV, PIDS } from '../../contracts.js';
import { scene, PLAN, PLANS, enemyFig, HUD } from '../../layout.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('PASS', name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const warns = [];
console.warn = (...a) => warns.push(a.join(' '));

/* ---------- 假数据（形状照契约 contracts.js §4）---------- */
const CARDS = {
  strike: { name: '打击' }, defend: { name: '防御' }, starfall: { name: '星落斩' }, aimshot: { name: '定位射击' }, guardstar: { name: '护星' },
};
const IDS = Object.keys(CARDS);
const cards = (pfx, k) => Array.from({ length: k }, (_, i) => ({ uid: pfx + i, id: IDS[i % IDS.length] }));
function player(id, name) {
  return { id, name, hp: 75, maxHp: 75, block: 0, energy: 3, maxEnergy: 3, hand: cards(id + 'h', 5), draw: cards(id + 'd', 5), discard: [], exhaust: [], powers: [],
    traps: [null, null], down: false, ready: false, revealed: false, soulAidUsed: false, str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0 };
}
function enemy(id, key, name, hp) {
  return { id, key, name, hp, maxHp: hp, block: 0, alive: true, marks: { p1: 0, p2: 0 }, intent: null, str: 0, weak: 0, vuln: 0, plating: 0, lock: null };
}
function mkState() {
  return { v: 1, seed: 1, enc: 'E1', turn: 1, phase: 'player', acting: null, nextUid: 100,
    players: { p1: player('p1', '露缇亚'), p2: player('p2', '诺瓦') },
    enemies: [enemy('e1', 'jelly', '浮游水母', 36), enemy('e2', 'jelly', '浮游水母', 34)], flags: { revived: false } };
}
function mkVm(s, local) {
  local = local || 'p1';
  return { state: s, local, partner: local === 'p1' ? 'p2' : 'p1', mode: 'hotseat', scene: scene(PLAN, local === 'p1' ? '1P' : '2P'),
    prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 1, rev: 0 };
}

/* ---------- 假 selectors（只读显示字段）---------- */
const LABEL = { str: '力量', weak: '虚弱', weakNext: '虚弱（下回合）', vuln: '易伤', clog: '少抽', plating: '晶簇', lock: '锁定' };
const BUFF = { str: 1, plating: 1 };
function unitOf(s, ref) { return s.players[ref] || s.enemies.find((e) => e.id === ref); }
const rules = {
  statusList(s, ref) {
    const u = unitOf(s, ref); const out = [];
    for (const k of ['str', 'weak', 'weakNext', 'vuln', 'clog', 'plating', 'lock']) {
      const v = u[k];
      if (v) out.push({ key: k, value: v, label: LABEL[k], kind: BUFF[k] ? 'buff' : 'debuff' });
    }
    return out;
  },
  canRevive(s, pid) {
    const me = s.players[pid], mate = s.players[pid === 'p1' ? 'p2' : 'p1'];
    if (s.phase !== 'player') return { ok: false, reason: 'phase', cost: 2 };
    if (me.down) return { ok: false, reason: 'down', cost: 2 };
    if (!mate.down) return { ok: false, reason: 'noSoul', cost: 2 };
    if (s.flags.revived) return { ok: false, reason: 'used', cost: 2 };
    if (me.energy < 2) return { ok: false, reason: 'energy', cost: 2 };
    return { ok: true, cost: 2 };
  },
  soulOptions() {
    return [{ kind: 'guard', label: '护佑', amount: 3, needTarget: false }, { kind: 'draw', label: '星引', amount: 1, needTarget: false },
      { kind: 'mark', label: '星印', amount: 1, needTarget: true }];
  },
  pile(s, pid, which) { const ids = s.players[pid][which].map((c) => c.id); if (which === 'draw') ids.sort(); return ids; },
  cardView(s, pid, id) { return { id, name: CARDS[id].name }; },
  keyword(id) { return LABEL[id] ? { name: LABEL[id], text: LABEL[id] + '的<b>说明</b>' } : { name: '说明', text: '' }; },
  /** 桩：星魂之助的校验顺序同 core（badCmd → phase → notSoul → ready → used → target）。 */
  check(s, cmd) {
    if (cmd.type !== CMD.SOUL_AID) return { ok: true };
    const me = s.players[cmd.pid];
    if (s.phase !== 'player') return { ok: false, reason: 'phase' };
    if (!me.down) return { ok: false, reason: 'notSoul' };
    if (me.ready) return { ok: false, reason: 'ready' };
    if (me.soulAidUsed) return { ok: false, reason: 'used' };
    if (cmd.kind === 'mark' && !cmd.target) return { ok: false, reason: 'target' };
    return { ok: true };
  },
  incoming(s, pid) { return s.players[pid].__inc || 0; },
  passives(s, ref) { const e = s.enemies.find((x) => x.id === ref); return e && e.key === 'spore' ? [{ key: 'sporeBurst', name: '孢爆', text: '死亡时两人下回合虚弱' }] : []; },
};

/* ---------- 假上下文 ---------- */
const doc = makeDoc({ '--dur-banner': '900ms', '--dur-m': '260ms', '--dur-l': '0.42s', '--ease-out': 'ease-out' });
const stage = doc.createElement('div'), world = doc.createElement('div'), ui = doc.createElement('div');
stage.appendChild(world); stage.appendChild(ui);
const dispatched = [], emitted = [], handlers = Object.create(null);
const layerStack = [];
let curVm = null;
const renderCalls = [];
const endTurnCalls = [];
const services = {
  /** 桩：控制器的 services.endTurn（E 键与结束回合按钮共用的那一份）——准备 / 取消准备，搭档没准备就切过去。 */
  endTurn() {
    endTurnCalls.push(curVm.local);
    const vm = curVm, me = vm.state.players[vm.local], mate = vm.state.players[vm.partner];
    if (!me.ready) { ctx.dispatch({ type: CMD.END_TURN, pid: vm.local }); if (vm.mode !== 'lan' && !mate.ready) ctx.emit(UI.SWITCH, { pid: vm.partner }); }
    else ctx.dispatch({ type: CMD.UNREADY, pid: vm.local });
  },
  figOf(ref) {
    const sc = curVm.scene;
    if (sc.players[ref]) return sc.players[ref];
    const i = curVm.state.enemies.findIndex((e) => e.id === ref);
    return i >= 0 ? enemyFig(PLANS.A.eslots[i * 2], 'S') : null;
  },
  toDesign(x, y) { return { x: x / 0.8, y: y / 0.8 }; },
  layers: { push(el, onClose) { layerStack.push({ el, onClose }); }, pop(el) { const i = layerStack.findIndex((l) => l.el === el); if (i >= 0) layerStack.splice(i, 1); } },
  renderCard(id, opts) { renderCalls.push([id, opts && opts.size]); const e = doc.createElement('div'); e.setAttribute('data-ts', 'cardView'); e.setAttribute('data-id', id); return e; },
};
const ctx = {
  dom: { stage, world, ui },
  dispatch(cmd) { dispatched.push(cmd); },
  emit(type, p) {
    emitted.push([type, p]);
    for (const f of (handlers[type] || []).slice()) f(p);
    // 迷你控制器：星印选敌写进 vm.aim（kind 'soulMark'），再 update
    if (type === UI.SOUL_AIM && curVm) {
      curVm.aim = p.on ? { pid: p.pid, uid: null, id: null, kind: 'soulMark', target: null, legal: curVm.state.enemies.filter((e) => e.alive).map((e) => e.id), preview: null } : null;
      curVm.rev++; hud.update(curVm);
    }
  },
  on(type, f) { (handlers[type] || (handlers[type] = [])).push(f); return () => { handlers[type] = handlers[type].filter((x) => x !== f); }; },
  rules, data: { CARDS, ENCOUNTERS: { E1: { name: '浮游水母×2' }, 'H2 维护机+水母×2': {} } }, services,
  vm: () => curVm,
};
ui.ownerDocument = doc;

const hud = createHud();
const q = (sel) => stage.querySelector(sel);
const qa = (sel) => stage.querySelectorAll(sel);
function upd(vm) { curVm = vm; vm.rev++; hud.update(vm); }
/** 同一 vm 再 update 一次：写入必须为 0（契约 §8 "update 幂等、只写变化值"）。 */
function idem(vm, label) { const w = hud.stats.writes; hud.update(vm); assert.equal(hud.stats.writes - w, 0, '幂等失败：' + label); }
const last = (type) => { for (let i = emitted.length - 1; i >= 0; i--) if (emitted[i][0] === type) return emitted[i][1]; return null; };

/* =================== 用例 =================== */
await t('mount：三层建在正确的父节点，服务挂上', () => {
  hud.mount(ctx);
  assert.equal(world.children.length, 1);
  assert.ok(world.children[0].classList.contains('ts-unit'));
  assert.ok(ui.children.some((e) => e.classList.contains('ts-hud')) && ui.children.some((e) => e.classList.contains('ts-over')));
  assert.equal(typeof services.icon, 'function');
  assert.equal(typeof services.tip.show, 'function');
  const ic = services.icon('attack', { size: 24 });
  assert.equal(ic.getAttribute('class'), 'ts-hud-ic ts-hud-ic-attack');
  assert.equal(ic.style.width, '24px');
  services.icon('noSuchKey'); services.icon('noSuchKey');
  assert.equal(warns.filter((w) => w.includes('noSuchKey')).length, 1, '缺键只 warn 一次');
});

const s0 = mkState();
const vm0 = mkVm(s0);
await t('换遭遇复用 e1 时更换敌人被动', () => {
  const state = mkState();
  state.enemies[0] = enemy('e1', 'spore', '孢子菇', 30);
  upd(mkVm(state));
  assert.ok(q('[data-passive="sporeBurst"]'));
  upd(mkVm(mkState()));
  assert.equal(q('[data-passive="sporeBurst"]'), null);
});
await t('初始 update：稳定选择器齐全、数值正确、再 update 写入为 0', () => {
  upd(vm0);
  assert.ok(hud.stats.writes > 0);
  for (const sel of ['[data-ts="energy"]', '[data-ts="endTurn"]', '[data-ts="switch"][data-pid="p1"]', '[data-ts="switch"][data-pid="p2"]',
    '[data-ts="pile"][data-pile="draw"]', '[data-ts="pile"][data-pile="discard"]', '[data-ts="pile"][data-pile="exhaust"]', '[data-ts="reveal"]',
    '[data-ts="partner"]', '[data-ts="hp"][data-ref="p1"]', '[data-ts="hp"][data-ref="p2"]', '[data-ts="hp"][data-ref="e1"]', '[data-ts="hp"][data-ref="e2"]',
    '[data-ts="banner"]', '[data-ts="revive"]', '[data-ts="revealStrip"]', '[data-ts="result"]']) {
    assert.equal(qa(sel).length, 1, '应恰好 1 个：' + sel);
  }
  assert.equal(qa('[data-ts="soulOpt"]').length, 3);
  const en = q('[data-ts="energy"]');
  assert.equal(en.getAttribute('data-value'), '3');
  assert.ok(en.textContent.includes('3') && en.textContent.includes('/3'));
  assert.ok(en.classList.contains('ts-p1'));
  assert.equal(q('[data-ts="endTurn"]').getAttribute('data-mode'), 'end');
  assert.ok(q('[data-ts="endTurn"]').textContent.includes('露缇亚'));
  assert.ok(q('[data-ts="switch"][data-pid="p1"]').classList.contains('is-active'));
  assert.ok(!q('[data-ts="switch"][data-pid="p2"]').classList.contains('is-active'));
  assert.equal(q('[data-ts="pile"][data-pile="draw"]').textContent.includes('5'), true);
  assert.equal(q('[data-ts="partner"]').getAttribute('data-pid'), 'p2');
  assert.ok(q('[data-ts="partner"]').textContent.includes('诺瓦'));
  assert.equal(q('[data-ts="revealStrip"]').shown, false);
  assert.equal(q('[data-ts="result"]').shown, false);
  assert.equal(q('[data-ts="revive"]').shown, false);
  assert.ok(q('[data-ts="hp"][data-ref="e1"]').textContent.includes('36/36'));
  // 顶栏遭遇名来自 data.ENCOUNTERS
  assert.ok(stage.textContent.includes('浮游水母×2'));
  idem(vm0, '初始');
});

await t('结束回合：按钮走控制器的 services.endTurn（与 E 键同一份）；准备 → 搭档未准备时 SWITCH；取消准备', () => {
  dispatched.length = 0;
  endTurnCalls.length = 0;
  q('[data-ts="endTurn"]').click();
  assert.equal(endTurnCalls.length, 1, '按钮只调 services.endTurn，不自己拼指令');
  assert.deepEqual(dispatched[0], { type: CMD.END_TURN, pid: 'p1' });
  assert.deepEqual(last(UI.SWITCH), { pid: 'p2' });
  s0.players.p1.ready = true;
  upd(vm0);
  assert.equal(q('[data-ts="endTurn"]').getAttribute('data-mode'), 'cancel');
  assert.ok(q('[data-ts="switch"][data-pid="p1"]').textContent.includes('已准备'));
  q('[data-ts="endTurn"]').click();
  assert.deepEqual(dispatched[1], { type: CMD.UNREADY, pid: 'p1' });
  idem(vm0, '已准备');
  s0.players.p1.ready = false;
});

await t('按钮 mousedown 不拿焦点', () => {
  const b = q('[data-ts="endTurn"]');
  const layer = b.parentNode;
  const ev = { target: b, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  for (const f of layer.listeners.mousedown) f(ev);
  assert.ok(ev.defaultPrevented);
});

await t('切换角色：能量 / 牌堆 / 页签 / 搭档面板换人，位置重排', () => {
  const vm = mkVm(s0, 'p2');
  s0.players.p2.energy = 1;
  s0.players.p2.draw = cards('x', 9);
  const p1hp = q('[data-ts="hp"][data-ref="p1"]').parentNode;
  const before = p1hp.style.transform;
  upd(vm);
  const en = q('[data-ts="energy"]');
  assert.equal(en.getAttribute('data-pid'), 'p2');
  assert.equal(en.getAttribute('data-value'), '1');
  assert.ok(en.classList.contains('ts-p2') && !en.classList.contains('ts-p1'));
  assert.ok(q('[data-ts="pile"][data-pile="draw"]').textContent.includes('9'));
  assert.ok(q('[data-ts="switch"][data-pid="p2"]').classList.contains('is-active'));
  assert.equal(q('[data-ts="partner"]').getAttribute('data-pid'), 'p1');
  assert.notEqual(p1hp.style.transform, before, 'p1 换到后排，血条要跟着挪');
  // 点搭档面板 = 切回 p1
  q('[data-ts="partner"]').click();
  assert.deepEqual(last(UI.SWITCH), { pid: 'p1' });
  // 点页签
  q('[data-ts="switch"][data-pid="p1"]').click();
  assert.deepEqual(last(UI.SWITCH), { pid: 'p1' });
  idem(vm, '切到 p2');
  // 联机：页签隐藏、点搭档面板不切换
  const lan = Object.assign(mkVm(s0, 'p2'), { mode: 'lan' });
  upd(lan);
  assert.equal(q('[data-ts="switch"][data-pid="p1"]').shown, false);
  const k = emitted.length;
  q('[data-ts="partner"]').click();
  assert.equal(emitted.length, k);
  idem(lan, '联机');
});

await t('搭档亮牌：亮牌条出现、mini 卡走 renderCard、悬停放大；亮牌按钮发 revealHand', () => {
  const vm = mkVm(s0, 'p2');
  s0.players.p1.revealed = true;
  renderCalls.length = 0;
  upd(vm);
  const strip = q('[data-ts="revealStrip"]');
  assert.equal(strip.shown, true);
  assert.equal(strip.getAttribute('data-pid'), 'p1');
  assert.equal(strip.querySelectorAll('[data-ts="cardView"]').length, 5);
  assert.ok(renderCalls.every((c) => c[1] === 'mini'));
  assert.ok(q('[data-ts="partner"]').textContent.includes('已亮牌'));
  idem(vm, '亮牌条');
  const mini = strip.querySelectorAll('.ts-hud-mini')[0];
  mini.fire('pointerenter');
  assert.equal(renderCalls[renderCalls.length - 1][1], 'hand');
  mini.fire('pointerleave');
  // 10 张也不出条
  s0.players.p1.hand = cards('z', 10);
  upd(vm);
  const minis = strip.querySelectorAll('.ts-hud-mini');
  assert.equal(minis.length, 10);
  const lastLeft = parseFloat(minis[9].style.left);
  assert.ok(lastLeft + HUD.miniCard.w <= HUD.revealL.w - 20 + 0.5, '最后一张不出条：' + lastLeft);
  idem(vm, '亮牌 10 张');
  s0.players.p1.hand = cards('p1h', 5);
  // 本机亮牌按钮
  dispatched.length = 0;
  q('[data-ts="reveal"]').click();
  assert.deepEqual(dispatched[0], { type: CMD.REVEAL_HAND, pid: 'p2', on: true });
  s0.players.p1.revealed = false;
  upd(vm);
  assert.equal(strip.shown, false);
});

await t('预备中：搭档面板写牌名与目标', () => {
  const vm = mkVm(s0, 'p1');
  vm.prep.p2 = { uid: 'p2h0', id: 'strike', target: 'e2' };
  upd(vm);
  const txt = q('[data-ts="partner"]').textContent;
  assert.ok(txt.includes('预备') && txt.includes('打击') && txt.includes('浮游水母'), txt);
  idem(vm, '预备中');
  s0.players.p2.ready = true;   // 准备了就不显示
  upd(vm);
  assert.ok(!q('[data-ts="partner"]').textContent.includes('打击'));
  s0.players.p2.ready = false;
});

await t('瞄准预览：敌人血条画"预计扣掉"段，致死标红；格挡预估', () => {
  const vm = mkVm(s0, 'p1');
  vm.aim = { pid: 'p1', uid: 'p1h0', id: 'strike', target: 'e1', legal: ['e1', 'e2'], preview: { e1: { dmg: 6, blocked: 0, hpLoss: 6, lethal: false, blockGain: 0 }, p1: { blockGain: 5 } } };
  upd(vm);
  const bar = q('[data-ts="hp"][data-ref="e1"]');
  const pv = bar.querySelector('.ts-hud-hp-pv');
  assert.equal(pv.shown, true);
  assert.equal(pv.style.transform, 'translateX(83.3%) scaleX(0.167)');
  assert.equal(bar.hasAttribute('data-lethal'), false);
  const bpv = q('[data-ts="hp"][data-ref="p1"]').parentNode.querySelector('.ts-hud-blk-pv');
  assert.equal(bpv.shown, true);
  assert.equal(bpv.textContent, '+5');
  idem(vm, '瞄准');
  vm.aim.preview.e1.lethal = true;
  upd(vm);
  assert.equal(bar.hasAttribute('data-lethal'), true);
  vm.aim = null;
  upd(vm);
  assert.equal(pv.shown, false);
  assert.equal(bpv.shown, false);
});

await t('伤害 / 格挡 / 状态行：值变才写；锁定画识别色点；悬停出关键词浮窗', () => {
  const vm = mkVm(s0, 'p1');
  s0.enemies[0].hp = 18; s0.enemies[0].block = 4; s0.enemies[0].vuln = 2; s0.enemies[0].lock = 'p2';
  upd(vm);
  const unit = q('[data-ts="hp"][data-ref="e1"]').parentNode;
  assert.ok(unit.textContent.includes('18/36'));
  assert.equal(unit.querySelector('.ts-hud-hp-fill').style.transform, 'scaleX(0.5)');
  assert.equal(unit.querySelector('.ts-hud-blk').shown, true);
  const chips = unit.querySelectorAll('.ts-hud-chip').filter((c) => c.shown);
  assert.deepEqual(chips.map((c) => c.getAttribute('data-key')), ['vuln', 'lock']);
  const dot = chips[1].querySelector('.ts-hud-chip-dot');
  assert.ok(dot.shown && dot.classList.contains('ts-p2'));
  idem(vm, '状态');
  // 悬停 → 浮窗（rect 走 toDesign 换算）
  chips[0].fire('pointerenter');
  const tipEl = stage.querySelector('.ts-hud-tip');
  assert.equal(tipEl.shown, true);
  assert.ok(tipEl.textContent.includes('易伤'));
  assert.ok(!/vuln/.test(tipEl.textContent), '不把键名给玩家');
  chips[0].fire('pointerleave');
  assert.equal(tipEl.shown, false);
  // 状态消失 → 芯片隐藏
  s0.enemies[0].vuln = 0; s0.enemies[0].lock = null;
  upd(vm);
  assert.equal(unit.querySelectorAll('.ts-hud-chip').filter((c) => c.shown).length, 0);
  // 敌人死亡 → 整组隐藏
  s0.enemies[1].alive = false; s0.enemies[1].hp = 0;
  upd(vm);
  assert.equal(q('[data-ts="hp"][data-ref="e2"]').shown, false);
  idem(vm, '敌人死亡');
});

await t('DENY：能量不足闪星盘；hud 自己的按钮被拒时原因字贴在按钮上方', () => {
  const vm = mkVm(s0, 'p1');
  upd(vm);
  const a0 = doc._anims.length;
  ctx.emit(UI.DENY, { cmd: { type: CMD.PLAY_CARD, pid: 'p1', uid: 'p1h0', target: 'e1' }, pid: 'p1', uid: 'p1h0', reason: 'energy' });
  const anims = doc._anims.slice(a0);
  assert.ok(anims.some((a) => a.el === q('[data-ts="energy"]')), '星盘抖');
  assert.equal(stage.querySelector('.ts-hud-hint').shown, false, '出牌类的原因字由 cards 贴，不归 hud');
  ctx.emit(UI.DENY, { cmd: { type: CMD.END_TURN, pid: 'p1' }, pid: 'p1', reason: 'phase' });
  const hint = stage.querySelector('.ts-hud-hint');
  assert.equal(hint.shown, true);
  assert.equal(hint.textContent, '现在不能行动');
  // 搭档（非本机）的能量拒绝不闪本机星盘
  const a1 = doc._anims.length;
  ctx.emit(UI.DENY, { cmd: null, pid: 'p2', reason: 'energy' });
  assert.ok(!doc._anims.slice(a1).some((a) => a.el === q('[data-ts="energy"]')));
});

await t('本机是星魂：星魂之助三选一；护佑直接发；星印进入选敌，点敌人发；右键 / Esc 取消', () => {
  const s = mkState();
  s.players.p1.down = true; s.players.p1.hp = 0; s.players.p1.hand = []; s.players.p1.energy = 0;
  const vm = mkVm(s, 'p1');
  upd(vm);
  const opts = qa('[data-ts="soulOpt"]');
  assert.ok(opts.every((o) => o.shown));
  assert.deepEqual(opts.map((o) => o.getAttribute('data-kind')), ['guard', 'draw', 'mark']);
  assert.ok(opts[0].textContent.includes('诺瓦 +3 格挡'));
  assert.equal(q('[data-ts="reveal"]').shown, false, '星魂没有手牌，不显示亮牌');
  assert.ok(q('[data-ts="energy"]').classList.contains('is-soul'));
  assert.equal(q('[data-ts="hp"][data-ref="p1"]').shown, false, '星魂的血条换成星魂标');
  assert.equal(q('[data-ts="hp"][data-ref="p1"]').parentNode.querySelector('.ts-hud-soultag').shown, true);
  idem(vm, '星魂');
  dispatched.length = 0;
  opts[0].click();
  assert.deepEqual(dispatched[0], { type: CMD.SOUL_AID, pid: 'p1', kind: 'guard', target: null });
  opts[2].click();
  assert.equal(dispatched.length, 1, '星印先选敌，不立刻发');
  assert.ok(opts[2].classList.contains('is-picking'));
  ctx.emit(UI.PICK, { ref: 'p2', button: 0 });       // 点到玩家：不算
  assert.equal(dispatched.length, 1);
  ctx.emit(UI.PICK, { ref: 'e1', button: 0 });
  assert.deepEqual(dispatched[1], { type: CMD.SOUL_AID, pid: 'p1', kind: 'mark', target: 'e1' });
  assert.ok(!opts[2].classList.contains('is-picking'));
  opts[2].click();
  ctx.emit(UI.PICK, { ref: 'e1', button: 2 });       // 右键取消
  assert.equal(dispatched.length, 2);
  opts[2].click();
  ctx.emit(UI.HOTKEY, { key: 'cancel' });            // Esc 取消
  ctx.emit(UI.PICK, { ref: 'e1', button: 0 });
  assert.equal(dispatched.length, 2);
  // 已用：按钮灰，点星印直接发（由 core 拒绝 used，原因字贴回来）
  s.players.p1.soulAidUsed = true;
  upd(vm);
  assert.ok(opts.every((o) => o.getAttribute('data-off') === 'used'));
  opts[2].click();
  assert.deepEqual(dispatched[2], { type: CMD.SOUL_AID, pid: 'p1', kind: 'mark', target: null });
  ctx.emit(UI.DENY, { cmd: dispatched[2], pid: 'p1', reason: 'used' });
  assert.equal(stage.querySelector('.ts-hud-hint').textContent, '已经用过了');
  idem(vm, '星魂已用');
});

await t('搭档是星魂：唤醒按钮挂在搭档脚下；能量不够按 canRevive 原因发 DENY；已用换文案', () => {
  const s = mkState();
  s.players.p1.down = true; s.players.p1.hp = 0; s.players.p1.hand = [];
  const vm = mkVm(s, 'p2');
  upd(vm);
  const rv = q('[data-ts="revive"]');
  assert.equal(rv.shown, true);
  const fig = vm.scene.players.p1;
  assert.equal(rv.style.transform, 'translate(' + (fig.x + HUD.revive.dx) + 'px,' + (fig.y + HUD.revive.dy) + 'px)');
  assert.ok(rv.textContent.includes('唤醒（2 能量）'));
  assert.equal(rv.hasAttribute('data-off'), false);
  assert.equal(q('[data-ts="hp"][data-ref="p1"]').parentNode.querySelector('.ts-hud-soultag').shown, false, '星魂标让位给唤醒按钮');
  assert.ok(q('[data-ts="partner"]').textContent.includes('星魂'));
  idem(vm, '唤醒可用');
  dispatched.length = 0;
  rv.click();
  assert.deepEqual(dispatched[0], { type: CMD.REVIVE, pid: 'p2' });
  s.players.p2.energy = 1;
  upd(vm);
  assert.equal(rv.getAttribute('data-off'), 'energy');
  const k = dispatched.length;
  rv.click();
  assert.equal(dispatched.length, k, '打不出不 dispatch');
  assert.equal(last(UI.DENY).reason, 'energy');
  assert.equal(stage.querySelector('.ts-hud-hint').textContent, '能量不足');
  s.flags.revived = true;
  upd(vm);
  assert.ok(rv.textContent.includes('唤醒已用过'));
  idem(vm, '唤醒已用');
  // 敌方回合不显示唤醒
  s.phase = 'enemy';
  upd(vm);
  assert.equal(rv.shown, false);
});

await t('敌方回合：结束回合禁用、点了不发；横幅 play 返回节拍、speed 0 不放', async () => {
  const s = mkState();
  s.phase = 'enemy'; s.players.p1.ready = true; s.players.p2.ready = true;
  const vm = mkVm(s, 'p1');
  upd(vm);
  const end = q('[data-ts="endTurn"]');
  assert.equal(end.getAttribute('data-mode'), 'enemy');
  assert.ok(end.hasAttribute('data-off'));
  const k = dispatched.length;
  end.click();
  assert.equal(dispatched.length, k);
  idem(vm, '敌方回合');
  const banner = q('[data-ts="banner"]');
  const p = hud.play({ type: EV.PHASE, phase: 'enemy' }, vm);
  assert.ok(p && typeof p.then === 'function');
  assert.equal(banner.shown, true);
  assert.equal(banner.getAttribute('data-kind'), 'enemy');
  const t0 = Date.now();
  await p;
  assert.ok(Date.now() - t0 <= 520, '节拍 ≤ 500ms');
  await sleep(0);
  assert.equal(banner.shown, false, '横幅播完自己消失');
  const slow = Object.assign(mkVm(s, 'p1'), { speed: 0 });
  assert.equal(hud.play({ type: EV.TURN_START, turn: 2 }, slow), undefined);
  assert.equal(hud.play({ type: EV.DAMAGE, target: 'e1' }, vm), undefined);
  // 计数跳动 / 能量弹 / 格挡弹都只用 transform / opacity（domstub 会拦其它属性），无 fill
  hud.play({ type: EV.DRAW, pid: 'p1', cards: [], drawN: 0, discardN: 0 }, vm);
  hud.play({ type: EV.ENERGY, pid: 'p1', value: 2, max: 3 }, vm);
  hud.play({ type: EV.BLOCK, target: 'p1', delta: 5, value: 5 }, vm);
  assert.equal(doc._fills.length, 0, '反复播放的动画不写 fill（UI设计/坑.md #28）');
});

await t('胜利：结算面板 f(vm) 显示；600ms 内不响应重开；之后再来 / 下一场 / 切换遭遇', async () => {
  const s = mkState();
  s.phase = 'won'; s.turn = 4;
  const vm = mkVm(s, 'p1');
  const p = hud.play({ type: EV.VICTORY, turn: 4 }, vm);
  upd(vm);
  await p;
  const res = q('[data-ts="result"]');
  assert.equal(res.shown, true);
  assert.equal(res.getAttribute('data-outcome'), 'won');
  assert.ok(res.textContent.includes('胜利') && res.textContent.includes('第 4 回合'));
  assert.equal(q('[data-ts="endTurn"]').getAttribute('data-mode'), 'over');
  assert.ok(qa('[data-ts="enc"]').find((b) => b.getAttribute('data-enc') === 'E1').classList.contains('is-cur'));
  idem(vm, '胜利');
  const k = emitted.filter((e) => e[0] === UI.RESTART).length;
  res.querySelector('[data-ts="again"]').click();
  q('[data-ts="sysNext"]').click();
  assert.equal(emitted.filter((e) => e[0] === UI.RESTART).length, k, '600ms 内不响应');
  await sleep(650);
  res.querySelector('[data-ts="again"]').click();
  assert.deepEqual(last(UI.RESTART), { next: false });
  res.querySelector('[data-ts="next"]').click();
  assert.deepEqual(last(UI.RESTART), { next: true });
  qa('[data-ts="enc"]').find((b) => b.getAttribute('data-enc') === 'H2').click();
  assert.deepEqual(last(UI.RESTART), { next: false, enc: 'H2' });
  // 遭遇名：模拟器式键名也认
  assert.ok(qa('[data-ts="enc"]').find((b) => b.getAttribute('data-enc') === 'H2').textContent.includes('维护机+水母×2'));
  // 失败
  s.phase = 'lost';
  upd(vm);
  assert.equal(res.getAttribute('data-outcome'), 'lost');
  // 新一场：面板收起
  upd(mkVm(mkState(), 'p1'));
  assert.equal(res.shown, false);
});

await t('牌堆查看：分页 6×2、不滚动、进弹层栈；翻页到头不越界；切走角色自动关', () => {
  const s = mkState();
  s.players.p1.discard = cards('dd', 30);
  const vm = mkVm(s, 'p1');
  upd(vm);
  q('[data-ts="pile"][data-pile="discard"]').click();
  const viewer = q('[data-ts="pileView"]');
  assert.equal(viewer.shown, true);
  assert.equal(layerStack.length, 1);
  const cellsOf = () => viewer.querySelectorAll('.ts-hud-vcell').length;
  assert.equal(cellsOf(), 12);
  assert.ok(viewer.textContent.includes('第 1 / 3 页'));
  assert.ok(viewer.textContent.includes('弃牌堆（30 张）'));
  const next = viewer.querySelector('[data-ts="pileNext"]'), prev = viewer.querySelector('[data-ts="pilePrev"]');
  assert.ok(prev.hasAttribute('data-off'));
  next.click(); next.click(); next.click();
  assert.equal(cellsOf(), 6);
  assert.ok(viewer.textContent.includes('第 3 / 3 页'));
  assert.ok(next.hasAttribute('data-off'));
  idem(vm, '牌堆查看');
  // 牌堆内容变了 → 重画（页码夹紧）
  s.players.p1.discard = cards('dd', 13);
  upd(vm);
  assert.ok(viewer.textContent.includes('第 2 / 2 页'));
  assert.equal(cellsOf(), 1);
  // Esc：控制器调 onClose（已出栈）
  layerStack[0].onClose();
  layerStack.length = 0;
  assert.equal(viewer.shown, false);
  // 抽牌堆：提示不代表顺序；✕ 关闭时自己出栈
  q('[data-ts="pile"][data-pile="draw"]').click();
  assert.ok(viewer.textContent.includes('不代表抽牌顺序'));
  assert.equal(layerStack.length, 1);
  viewer.querySelector('[data-ts="pileClose"]').click();
  assert.equal(layerStack.length, 0);
  assert.equal(viewer.shown, false);
  // 空堆
  q('[data-ts="pile"][data-pile="exhaust"]').click();
  assert.ok(viewer.textContent.includes('这里还没有牌'));
  // 切走角色 → 关
  upd(mkVm(s, 'p2'));
  assert.equal(viewer.shown, false);
  assert.equal(layerStack.length, 0);
  // 2P 的消耗堆已有 13 张，翻页后仍显示 2P 消耗的那张牌。
  s.players.p2.exhaust = cards('ex', 13);
  const mateVm = mkVm(s, 'p2');
  upd(mateVm);
  q('[data-ts="pile"][data-pile="exhaust"]').click();
  assert.ok(viewer.textContent.includes('诺瓦的消耗堆（13 张）'));
  assert.equal(cellsOf(), 12);
  next.click();
  assert.equal(cellsOf(), 1);
  assert.equal(viewer.querySelector('[data-ts="cardView"]').getAttribute('data-id'), s.players.p2.exhaust[12].id);
  idem(mateVm, '消耗堆第二页');
  viewer.querySelector('[data-ts="pileClose"]').click();
  // 点遮罩关闭
  q('[data-ts="pile"][data-pile="draw"]').click();
  viewer.fire('click');
  assert.equal(viewer.shown, false);
});

await t('tip 服务：右侧放不下换左侧；缺词不露键名', () => {
  services.tip.show({ x: 1500, y: 100, w: 20, h: 20 }, ['str', 'zzz']);
  const tipEl = stage.querySelector('.ts-hud-tip');
  assert.equal(tipEl.getAttribute('data-side'), 'left');
  assert.ok(tipEl.textContent.includes('力量'));
  assert.ok(!tipEl.textContent.includes('zzz'));
  services.tip.show({ x: 10, y: 10, w: 10, h: 10 }, [], { title: '能量', lines: [{ name: '能量', text: '出牌要花的点数' }] });
  assert.equal(tipEl.getAttribute('data-side'), 'right');
  services.tip.hide();
  assert.equal(tipEl.shown, false);
});

await t('battleStart：收起临时界面（选敌、牌堆查看、浮窗）', () => {
  const s = mkState();
  s.players.p1.down = true; s.players.p1.hand = [];
  const vm = mkVm(s, 'p1');
  upd(vm);
  qa('[data-ts="soulOpt"]')[2].click();
  q('[data-ts="pile"][data-pile="draw"]').click();
  hud.play({ type: EV.BATTLE_START, snapshot: s }, Object.assign(vm, { speed: 0 }));
  assert.equal(q('[data-ts="pileView"]').shown, false);
  assert.equal(layerStack.length, 0);
  const k = dispatched.length;
  ctx.emit(UI.PICK, { ref: 'e1', button: 0 });
  assert.equal(dispatched.length, k, '选敌已取消');
});

await t('静止：反复 update 同一 vm 写入为 0（多局面）', () => {
  const states = [];
  const a = mkState(); states.push(mkVm(a, 'p1'));
  const b = mkState(); b.players.p2.revealed = true; states.push(mkVm(b, 'p1'));
  const c = mkState(); c.players.p2.down = true; c.players.p2.hand = []; states.push(mkVm(c, 'p1'));
  const d = mkState(); d.phase = 'lost'; states.push(mkVm(d, 'p2'));
  for (const v of states) { upd(v); idem(v, '多局面'); }
});

await t('destroy：撤层、撤服务、取消订阅、放行未到点的节拍', async () => {
  const s = mkState();
  const vm = mkVm(s, 'p1');
  upd(vm);
  const beat = hud.play({ type: EV.TURN_START, turn: 2 }, vm);
  hud.destroy();
  await beat;   // 不放行会卡死在这里
  assert.equal(world.children.length, 0);
  assert.equal(ui.children.length, 0);
  assert.equal(services.icon, undefined);
  assert.equal(services.tip, undefined);
  for (const k in handlers) assert.equal(handlers[k].length, 0, '没退订：' + k);
  hud.update(vm); hud.play({ type: EV.TURN_START, turn: 3 }, vm);   // destroy 之后调用不抛
});

/* =================== 静态规则检查 =================== */
await t('hud.css：只用令牌、无 infinite、无 backdrop-filter、类名 / 关键帧带前缀', () => {
  const css = fs.readFileSync(path.join(HERE, '..', 'hud.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), '不写十六进制色值');
  assert.ok(!/\brgba?\(|\bhsla?\(/.test(css), '不写 rgb / hsl 色值');
  assert.ok(!/infinite/.test(css), '无 infinite');
  assert.ok(!/backdrop-filter/.test(css), '无 backdrop-filter');
  const kf = css.match(/@keyframes\s+([\w-]+)/g) || [];
  for (const k of kf) assert.ok(/@keyframes\s+ts-hud-/.test(k), k);
  const trans = css.match(/transition:[^;]+;/g) || [];
  for (const tr of trans) assert.ok(/^transition:\s*(transform|opacity)\b/.test(tr) && !/,\s*(?!var|calc)[a-z-]+\s/.test(tr.replace(/calc\([^)]*\)|var\([^)]*\)|cubic-bezier\([^)]*\)/g, '')), '过渡只动 transform / opacity：' + tr);
  const cls = new Set((css.match(/\.[a-zA-Z][\w-]*/g) || []).map((c) => c.slice(1)));
  for (const c of cls) assert.ok(/^ts-hud-/.test(c) || ['ts-unit', 'ts-hud', 'ts-over', 'is-player', 'is-local', 'is-buff', 'is-debuff', 'is-active', 'is-small', 'is-empty', 'is-on', 'is-soul', 'is-lan', 'is-down', 'is-rv', 'is-picking', 'is-cur', 'is-mini', 'is-passive', 'is-power', 'is-more'].includes(c), '类名没前缀：' + c);
});

await t('JS：无 rAF、无 Math.random、不 import CSS、不调 apply', () => {
  for (const f of ['index.js', 'logic.js', 'dom.js', 'icons.js', 'units.js', 'panels.js', 'overlay.js']) {
    const src = fs.readFileSync(path.join(HERE, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.ok(!/requestAnimationFrame/.test(src), f + ' 有 rAF');
    assert.ok(!/Math\.random/.test(src), f + ' 有 Math.random');
    assert.ok(!/import\s+['"][^'"]+\.css['"]/.test(src), f + ' import 了 CSS');
    assert.ok(!/\.apply\s*\(\s*(state|s|vm)/.test(src), f + ' 调了 apply');
    assert.ok(!/querySelector/.test(src), f + ' 用了 querySelector');
    assert.ok(!/iterations\s*:\s*Infinity/.test(src), f + ' 无限动画');
  }
});

console.log(`\nhud stub: ${n} 组全部通过；warn ${warns.length} 条`);
process.exit(0);
