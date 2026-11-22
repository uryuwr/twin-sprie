import '../src/battle/styles.js';
import * as core from '../src/core/index.js';
import { intentView } from '../src/core/engine.js';
import { createController, createLocalChannel } from '../src/battle/controller.js';
import { createStage } from '../src/battle/stage/index.js';
import { createHud } from '../src/battle/hud/index.js';
import { createCards } from '../src/battle/cards/index.js';
import { createFx } from '../src/battle/fx/index.js';
import { artOf } from '../src/battle/cards/art/index.js';

const $ = id => document.getElementById(id);
const fields = ['skill', 'upgrade', 'branch', 'rate', 'play'].map($);
const groups = new Map();
for (const card of Object.values(core.CARDS).filter(c => c.char === 'rin')) {
  const name = card.starter ? '起始' : ({ R1:'冻伤', R2:'凝锋', R3:'霜铠' }[card.route] || '共用与解封');
  if (!groups.has(name)) {
    const el = document.createElement('optgroup');
    el.label = name;
    groups.set(name, el);
    $('skill').append(el);
  }
  groups.get(name).append(new Option(card.name, card.id));
}
const fromHash = new URLSearchParams(location.hash.slice(1)).get('card');
$('skill').value = core.CARDS[fromHash]?.char === 'rin' ? fromHash : 'iai';
const chars = { p1: 'rin', p2: 'gunner' };
const config = core.battleConfig({ chars, enc: 'H1', seed: 2, rinBond: 'mended' });
const channel = createLocalChannel(core);
const syncListeners = [];
const ctrl = createController({ core, channel: { ...channel, onSync(fn) { syncListeners.push(fn); channel.onSync(fn); } },
  root: $('app'), views: [createStage({ actors:{ heroes:chars } }),createHud(),createCards(),createFx()], mode: 'hotseat', speed:1 });
const api = ctrl.testApi();
let sleepTimer;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function idle() {
  const start = performance.now();
  do {
    await delay(65);
    if (!ctrl.vm().busy && !window.__tsStage?.vfx?.busy()) return;
  } while (performance.now() - start < 45000);
  throw Error('演出尚未回到待机');
}

function prepare(card, up) {
  const s = channel.state(), p = s.players.p1;
  p.energy = 5;
  if (card.heavy || card.trap?.dawn?.heavy) p.edge = 3;
  if (card.armorBurst) p.armor = 4;
  if (card.shatter || card.spreadFrost) s.enemies[0].frost = 3;
  if (card.det || card.linkFrost || card.plusIfPartnerMark) {
    s.enemies[0].marks.p2 = 3;
    s.players.p2.attacks = 1;
  }
  const inst = { id:card.id, uid:'c'+s.nextUid++, up };
  if (p.hand.length >= s.rules.handMax) p.discard.push(p.hand.pop());
  p.hand.push(inst);
  if (card.trap) {
    // 由敌方真实行动触发。晶背蜷缩，前排孢子菇是唯一会攻击持牌人的敌人。
    const holderTarget = $('branch').value === 'dawn' ? 'p1' : 'p2';
    for (const e of s.enemies) {
      if (e.key === 'crystal') e.intentId = 'curl';
      else { e.intentId = 'bump'; e.tgt = e === s.enemies[1] ? holderTarget : 'p1'; }
      e.ovr = null;
      e.intent = intentView(s, e);
    }
  }
  for (const fn of syncListeners) fn(channel.seq(), s);
  return inst;
}

function send(cmd) {
  const result = api.dispatch(cmd);
  if (result?.ok === false) throw Error(result.reason);
}

async function play() {
  clearTimeout(sleepTimer);
  for (const el of fields) el.disabled = true;
  try {
    const up = $('upgrade').checked, id = $('skill').value;
    const card = (up ? core.CARDS_UP : core.CARDS)[id];
    $('branchLabel').hidden = card.trap?.when !== 'attacked';
    window.__tsStage?.setActive(true);
    ctrl.start({ ...config, chars, run:true });
    ctrl.setSpeed(Number($('rate').value));
    await idle();
    const inst = prepare(card, up);
    const view = core.selectors.cardView(channel.state(), 'p1', inst);
    $('name').textContent = view.name;
    $('text').innerHTML = view.text;
    $('art').src = artOf(view, 'rin').url;
    $('status').textContent = '播放中';
    await delay(180);
    if (card.trap) {
      send({ type:'setTrap', pid:'p1', uid:inst.uid, owner:'p2' });
      await idle();
      send({ type:'endTurn', pid:'p1' });
      await idle();
      send({ type:'endTurn', pid:'p2' });
    } else {
      const target = card.target === 'enemy' ? channel.state().enemies[0].id : null;
      send({ type:'playCard', pid:'p1', uid:inst.uid, target });
    }
    await idle();
    $('status').textContent = '播放完毕';
    sleepTimer = setTimeout(() => window.__tsStage?.setActive(false), 5000);
  } catch (e) {
    $('status').textContent = '播放失败 · ' + e.message;
    console.error(e);
  } finally {
    for (const el of fields) el.disabled = false;
  }
}
for (const el of fields) el.addEventListener(el.id === 'play' ? 'click' : 'change', play);
// 浏览器回归从实际提交的事件检查受击者和翻牌原因。
window.__rinFx = { events:api.events, state:channel.state };
// 实拍场景（tools/scenarios/rin_vfx_fix.mjs）：合招需要先把星位盘摆到可发动，正式指令之外只给场景用。
Object.assign(window.__rinFx, {
  core, ctrl, channel, idle, send,
  sync() { for (const fn of syncListeners) fn(channel.seq(), channel.state()); },
  async start(cfg) { clearTimeout(sleepTimer); window.__tsStage?.setActive(true); ctrl.start(cfg); await idle(); },
});
play();
