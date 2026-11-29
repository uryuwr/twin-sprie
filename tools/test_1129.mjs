// 11.29 最新试玩反馈 9 项专项回归测试（纯 Node：核心规则 + 选择器 + 局内事件 + 战斗 UI 桩）
// 覆盖：
//   #1 速装（转轮已满时仍 +1 能量，每回合 1 次）
//   #2 首领合体技释放后关闭星座盘、停止点星并清除手牌星位提示
//   #3 凛解封/松开一环明确列出冻伤/霜铠/凝锋三项资源及其原上限→新上限
//   #4 菲尔「枪林」打出即获得迎击且每回合开始自动补充
//   #5 凛解封副作用（封星环/三环尽解）在 buff 栏清晰显示，开战掉血弹明确提示条
//   #6 「本回合下一次引爆效果+2」（detBoost）在 buff 栏显示图标，且严格只在当回合生效不跨回合
//   #7 选弃牌（星径跃迁）在手牌区上方给出醒目提示「请选择一张牌丢弃」并高亮可选手牌
//   #8 修复同心炉霜+高灼烧把首领攻击力压成 0 的 bug（织机守卫·回响场景）
//   #9 冻结线提升至 8、去除初始卡/初始遗物/非冻伤拔鞘的额外冻伤、首领被冻结仍可攻击（-40% 伤）、精英/首领 48-60 高伤可破解机制
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as core from '../src/core/index.js';
import { intentHit, intentView } from '../src/core/engine.js';
import * as flow from '../src/run/flow.js';
import { rngOf } from '../src/run/rng.js';
import { RIN_EVENTS } from '../src/run/rin_events.js';
import { eventText, optDesc, resolveEvent } from '../src/run/events.js';
import { createController } from '../src/battle/controller.js';
import { createStage } from '../src/battle/stage/index.js';
import { createHud } from '../src/battle/hud/index.js';
import { createCards } from '../src/battle/cards/index.js';
import { createFx } from '../src/battle/fx/index.js';
import { createConstView } from '../src/battle/constellation/index.js';
import { CMD } from '../src/battle/contracts.js';
import { makeDom, readTokens } from './integ/domstub.mjs';
import { planBoss } from './integ/boss_plan.mjs';
import { ICON_KEYS } from '../src/battle/hud/icons.js';
import { ICON_COL } from '../src/battle/world_view.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = readTokens(join(ROOT, 'src/ui/tokens.css'));

let pass = 0, fail = 0;
const ok = (c, msg, extra) => {
  if (c) { pass++; return; }
  fail++;
  console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + String(JSON.stringify(extra)).slice(0, 320) : ''));
};
const endBoth = (S) => {
  const ev = [];
  for (const pid of ['p1', 'p2']) ev.push(...core.apply(S, { type: 'endTurn', pid }).events);
  return ev;
};
const playCard = (S, pid, id, target = null, up = false) => {
  const p = S.players[pid];
  const uid = 'c' + S.nextUid++;
  p.hand.push({ uid, id, ...(up ? { up: 1 } : {}) });
  p.energy = Math.max(p.energy, 5);
  return core.apply(S, { type: core.CARDS[id].trap ? 'setTrap' : 'playCard', pid, uid, ...(core.CARDS[id].trap ? { owner: target } : { target }) });
};
const bootBattle = (cfg, speed = 25) => {
  const { doc, win } = makeDom({ tokens: TOKENS });
  const root = doc.createElement('div');
  root.id = 'app';
  doc.body.appendChild(root);
  const fxEnv = {
    doc, win, now: () => performance.now(),
    raf: (f) => setTimeout(() => f(performance.now()), 16), caf: (t) => clearTimeout(t),
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
  };
  const views = [createStage(), createHud(), createCards(), createFx({ env: fxEnv }), createConstView()];
  const ctrl = createController({ core, views, root, doc, win, mode: 'hotseat', speed });
  ctrl.start(cfg);
  return { doc, win, root, ctrl, api: ctrl.testApi() };
};

// #1 速装：转轮已满时也能触发 +1 能量（每回合 1 次）
{
  const S = core.createBattle({ seed: 1, enc: 'E1', decks: core.STARTER_DECK }).state;
  const p = S.players.p2;
  p.ammo = core.RULES.ammoCap; // 打出前就已经满膛（5/5）
  p.energy = 3;
  const uid1 = 'c' + S.nextUid++;
  p.hand.push({ uid: uid1, id: 'quickLoad' });
  const r1 = core.apply(S, { type: 'playCard', pid: 'p2', uid: uid1, target: null });
  ok(r1.ok && p.ammo === core.RULES.ammoCap && p.energy === 3, '#1 速装：转轮已满时打出（1费返1费）净耗 0 能量', { ammo: p.ammo, energy: p.energy });
  const uid2 = 'c' + S.nextUid++;
  p.hand.push({ uid: uid2, id: 'quickLoad' });
  const r2 = core.apply(S, { type: 'playCard', pid: 'p2', uid: uid2, target: null });
  ok(r2.ok && p.energy === 2, '#1 速装：同回合第二次打出不再返能（每回合 1 次）', p.energy);
}

// #2 合体技释放后关闭星座盘、停止点星，且手牌星座徽章全部清除
{
  const cfg = { enc: 'B1', seed: 5, run: true, hp: { p1: 400, p2: 400 }, chars: { p1: 'lutia', p2: 'gunner' }, names: { p1: '露缇亚', p2: '菲尔' },
    decks: { p1: core.CHARACTERS.lutia.deck.slice(), p2: core.CHARACTERS.gunner.deck.slice() } };
  const T = bootBattle(cfg, 0);
  await T.api.idle();
  const plan = planBoss(T.api.config(), { until: 'unlock' });
  for (const cmd of plan.cmds) { T.ctrl.ctx.dispatch(cmd); await T.api.idle(); }
  const S = T.api.state(), boss = S.enemies.find((e) => e.id === S.const.eid);
  boss.hp = boss.maxHp = 9999; // 保证合体技后首领仍存活，才能检查盘是否真正关闭
  ok(T.root.querySelector('[data-ts="constBoard"]').style.display !== 'none', '#2 合体技释放前星座盘处于开启状态');
  T.root.querySelector('[data-ts="comboBtn"]').dispatch('click', {});
  await T.api.idle();
  const S2 = T.ctrl.vm().state;
  ok(S2.const.used === true, '#2 合体技已发动');
  ok(core.selectors.starHint(S2, 'p1', S2.players.p1.hand[0]?.uid) === null, '#2 合体技后 starHint 返回 null');
  const board = T.root.querySelector('[data-ts="constBoard"]');
  const panel = T.root.querySelector('[data-ts="constPanel"]');
  const dial = T.root.querySelector('[data-ts="comboBtn"]').parentNode;
  ok(board.style.display === 'none' && panel.style.display === 'none' && dial.style.display === 'none', '#2 合体技发动后星座盘、面板与日晷按钮全部关闭隐藏', { b: board.style.display, p: panel.style.display, d: dial.style.display });
  ok(T.root.querySelectorAll('.ts-card-slot[data-star]').length === 0, '#2 合体技发动后手牌不再显示点星/连星提示');
  // 继续出牌不再发出 constLight
  const e0 = T.api.events().length;
  playCard(T.api.state(), 'p1', 'strike', boss.id);
  ok(!T.api.events().slice(e0).some((ev) => ev.type === 'constLight'), '#2 合体技后继续出牌不再点亮星座盘');
  T.ctrl.destroy();
}

// #3 解封 / 松开一环明确列出冻伤/霜铠/凝锋及原上限→新上限
{
  const run = flow.newRun(7, { p1: 'rin', p2: 'gunner' }, 'single');
  run.flags.rinRings = 1;
  const txt = eventText(run, RIN_EVENTS.ring);
  const descOpen = optDesc(run, RIN_EVENTS.ring.opts[0]);
  const descKeep = optDesc(run, RIN_EVENTS.ring.opts[1]);
  ok(txt.includes('冻伤上限 9→10') && txt.includes('霜铠上限 7→8') && txt.includes('凝锋上限 7→8'), '#3 松开一环正文写明三种资源原上限→新上限', txt);
  ok(descOpen.includes('9→10') && descOpen.includes('7→8') && descOpen.includes('2→4'), '#3 同意松环选项写明上下限与开战反噬变化', descOpen);
  ok(descKeep.includes('冻伤 9 / 霜铠 7 / 凝锋 7'), '#3 维持现状选项写明当前三种上限', descKeep);
  const res = resolveEvent(run, rngOf(run), RIN_EVENTS.ring, { p1: 'open', p2: 'open' }, { toast() {}, gain() {} });
  ok(res.res.some((line) => line.includes('冻伤上限 9→10') && line.includes('霜铠上限 7→8') && line.includes('凝锋上限 7→8')), '#3 松开一环结算结果明确写出三项新旧上限', res.res);
  // 卡面文本（战斗内外均写明三项与原→新）
  const S = core.createBattle(core.battleConfig({ enc: 'E1', seed: 1, chars: { p1: 'rin', p2: 'gunner' }, rinRings: 1 })).state;
  const u1 = core.selectors.cardView(S, 'p1', 'unsealOne').text;
  const u3 = core.selectors.cardView(S, 'p1', 'threeRings').text;
  ok(u1.includes('冻伤') && u1.includes('9→10') && u1.includes('霜铠') && u1.includes('7→8') && u1.includes('凝锋'), '#3 一环解封卡面动态展示三种资源与原→新上限', u1);
  ok(u3.includes('冻伤') && u3.includes('9→12') && u3.includes('霜铠') && u3.includes('7→10') && u3.includes('凝锋'), '#3 三环尽解卡面动态展示三种资源与原→新上限', u3);
}

// #4 枪林：打出立即添加迎击且每回合开始稳定补充
{
  const S = core.createBattle({ seed: 2, enc: 'E1', decks: core.STARTER_DECK }).state;
  const p = S.players.p2, want = core.CARDS.gunForest.interceptTurn;
  p.ammo = 0; // 哪怕当前转轮为 0，打出枪林也立刻清晰加上迎击层数
  playCard(S, 'p2', 'gunForest', null);
  ok(p.intercept === want, '#4 枪林：打出后立刻获得迎击', [p.intercept, want]);
  ok(core.selectors.statusList(S, 'p2').some((x) => x.key === 'intercept' && x.value === want && x.kind === 'buff'), '#4 枪林：迎击立即出现在玩家状态栏', core.selectors.statusList(S, 'p2'));
  p.intercept = 1;
  endBoth(S);
  ok(p.intercept === want, '#4 枪林：下回合开始刷新迎击层数', [p.intercept, want]);
}

// #5 凛解封副作用在 buff 栏显示 + 开战扣血给出顶部明确提示
{
  const cfg = { ...core.battleConfig({ enc: 'E1', seed: 3, chars: { p1: 'rin', p2: 'gunner' }, rinRings: 2 }), run: true, chars: { p1: 'rin', p2: 'gunner' } };
  const T = bootBattle(cfg, 25);
  await T.api.idle();
  const S = T.ctrl.vm().state;
  const st = core.selectors.statusList(S, 'p1');
  const chip = st.find((x) => x.key === 'rinUnseal');
  ok(chip && chip.show === '2环' && chip.lines[0].text.includes('失去 4 生命') && chip.lines[0].text.includes('冻伤上限 10'), '#5 凛 buff 栏显示封星环解封芯片与副作用说明', chip);
  ok(ICON_KEYS.includes('rinUnseal') && !!ICON_COL.rinUnseal, '#5 rinUnseal 图标与世界层配色已注册');
  const notice = T.root.querySelector('[data-ts="notice"]');
  ok(notice && notice.style.display !== 'none' && notice.textContent.includes('封星环解封') && notice.textContent.includes('失去 4 生命'), '#5 开战因解封掉血时顶部提示条清晰告知原因', notice?.textContent);
  // 三环尽解能力牌在 powerList 也清晰写出每回合扣血副作用
  const S3 = core.createBattle(core.battleConfig({ enc: 'E1', seed: 3, chars: { p1: 'rin', p2: 'gunner' } })).state;
  playCard(S3, 'p1', 'threeRings', null);
  const pw = core.selectors.powerList(S3, 'p1').find((x) => x.id === 'threeRings');
  ok(pw && pw.text.includes('副作用：每回合开始失去') && pw.text.includes('冻伤、霜铠、凝锋'), '#5 三环尽解能力标清晰说明上限加成与每回合扣血副作用', pw?.text);
  T.ctrl.destroy();
}

// #6 「本回合下一次引爆效果+2」(detBoost)：buff 栏有图标，且严格只在当前回合生效不跨回合
{
  const S = core.createBattle({ seed: 4, enc: 'E1', decks: core.STARTER_DECK }).state;
  const p1 = S.players.p1, p2 = S.players.p2;
  const r = playCard(S, 'p1', 'gatherStar', null, true); // 星辉蓄势+：自己与搭档本回合下一次引爆各 +2
  ok(r.events.some((ev) => ev.type === 'status' && ev.target === 'p1' && ev.key === 'detBoost' && ev.value === 2)
    && r.events.some((ev) => ev.type === 'status' && ev.target === 'p2' && ev.key === 'detBoost' && ev.value === 2), '#6 detBoost 通过 status 事件同步给呈现层');
  const chip = core.selectors.statusList(S, 'p2').find((x) => x.key === 'detBoost');
  ok(chip && chip.show === '+2' && chip.kind === 'buff', '#6 detBoost 在玩家 buff 栏显示增益图标与 +2 数值', chip);
  ok(ICON_KEYS.includes('detBoost') && !!ICON_COL.detBoost, '#6 detBoost 图标与世界层配色已注册');
  // 不消耗直接结束回合 → 敌方回合开始就必须清零，下回合不得残留
  const endEvs = endBoth(S);
  ok((p1.detBoost || 0) === 0 && (p2.detBoost || 0) === 0
    && endEvs.some((ev) => ev.type === 'status' && ev.target === 'p2' && ev.key === 'detBoost' && ev.value === 0), '#6 未使用的 detBoost 在回合结束立刻清零，绝不跨回合残留', [p1.detBoost, p2.detBoost]);
  ok(!core.selectors.statusList(S, 'p2').some((x) => x.key === 'detBoost'), '#6 下回合 buff 栏不再残留 detBoost');
  // 消耗后也通过 status 事件清零
  playCard(S, 'p1', 'gatherStar', null, true);
  const e = S.enemies[0]; e.hp = 200; e.marks.p1 = 2;
  const rDet = playCard(S, 'p2', 'twinShot', e.id);
  ok((p2.detBoost || 0) === 0 && rDet.events.some((ev) => ev.type === 'status' && ev.target === 'p2' && ev.key === 'detBoost' && ev.value === 0), '#6 引爆消耗 detBoost 后立刻同步清零');
}

// #7 选弃牌提示（星径跃迁）：手牌区上方醒目提示「请选择一张牌丢弃」并高亮可选手牌
{
  const cfg = { seed: 6, enc: 'E1', decks: { p1: ['starPath', ...core.STARTER_DECK.p1], p2: core.STARTER_DECK.p2 }, firstHand: { p1: 'starPath' }, run: true };
  const T = bootBattle(cfg, 0);
  await T.api.idle();
  const c = T.ctrl.vm().state.players.p1.hand.find((x) => x.id === 'starPath');
  T.ctrl.ctx.dispatch({ type: CMD.PLAY_CARD, pid: 'p1', uid: c.uid, target: null });
  await T.api.idle();
  const prompt = T.root.querySelector('[data-ts="discardPrompt"]');
  const hand = T.root.querySelector('.ts-card-hand[data-pid="p1"]');
  ok(prompt && prompt.style.display !== 'none' && prompt.textContent.trim() === '请选择一张牌丢弃', '#7 选弃牌时手牌区上方显示「请选择一张牌丢弃」', prompt?.textContent);
  ok(hand && hand.hasAttribute('data-discard-pick'), '#7 选弃牌时手牌容器挂载 data-discard-pick 高亮可选牌');
  // 弃掉一张手牌后提示自动消失
  const dropUid = T.ctrl.vm().state.players.p1.hand[0].uid;
  T.ctrl.ctx.dispatch({ type: CMD.DISCARD, pid: 'p1', uid: dropUid });
  await T.api.idle();
  ok(prompt.style.display === 'none' && !hand.hasAttribute('data-discard-pick'), '#7 选完弃牌后提示条与高亮自动关闭');
  T.ctrl.destroy();
}

// #8 Boss 攻击力变 0 的 Bug：同心炉霜 + 高层灼烧不再把织机守卫·回响攻击力压成 0
{
  const cfg = { ...core.battleConfig({ enc: 'G4a', seed: 1, chars: { p1: 'rin', p2: 'gunner' }, rinBond: 'mended', relics: { shared: ['sharedEmberFrost'] } }), sim: { startPhase2: true } };
  const S = core.createBattle(cfg).state;
  const boss = S.enemies[0];
  boss.frost = 3;
  boss.burn = 25;
  boss.weak = 1;
  boss.intentId = 'weaveTide'; // 20 伤（截图同款场景）
  const d = intentHit(S, boss, core.ENEMIES.loomGuard.moves.weaveTide);
  const iv = intentView(S, boss);
  ok(d === Math.floor((20 - 3) * 0.75) && d === 12 && iv.dmg === 12, '#8 同心炉霜 + 25 层灼烧 + 3 层冻伤 + 虚弱：织机守卫·回响攻击力仍为 12（不再归零）', { d, iv });
  // 同心炉霜在焚尽/碎冰技能上依然正常共用冰火层数
  boss.hp = 500; boss.block = 0; boss.ward = 0;
  playCard(S, 'p2', 'burnOut', boss.id);
  ok(boss.burn === 0 && boss.frost === 0, '#8 同心炉霜在焚尽结算时仍正常共用并消耗灼烧+冻伤');
}

// #9 冻结线 8 + 初始卡/初始遗物/非冻伤拔鞘不带额外冻伤 + Boss 冻结仍攻击(-40%) + 高额可破解大招
{
  // 9a. 初始卡与初始遗物不附带冻伤
  ok(!core.RELICS.sealRing.startFrostAll, '#9a 封星环不再带开局全体冻伤');
  ok(!core.CARDS_UP.coldEdge.frost && !core.CARDS_UP.iceCleave.detFrost, '#9a 寒锋+ 与 断冰+ 均不带冻伤');
  // 9b. 霜剑鞘：非冻伤牌拔鞘 0 冻伤，冻伤牌拔鞘正常附加冻伤
  const S = core.createBattle(core.battleConfig({ enc: 'E1', seed: 9, chars: { p1: 'rin', p2: 'gunner' } })).state;
  const p1 = S.players.p1, e0 = S.enemies[0];
  e0.hp = 200; e0.frost = 0;
  const nonFrost = { uid: 'c' + S.nextUid++, id: 'coldEdge' };
  p1.hand.push(nonFrost);
  core.apply(S, { type: CMD.SHEATH, pid: 'p1', uid: nonFrost.uid });
  p1.sheath.charge = 2;
  ok(core.selectors.sheathView(S, 'p1').extraFrost === 0, '#9b 非冻伤牌（寒锋）在霜剑鞘满层时 extraFrost = 0');
  core.apply(S, { type: CMD.UNSHEATH, pid: 'p1', target: e0.id });
  ok((e0.frost || 0) === 0, '#9b 非冻伤牌拔鞘后敌人冻伤仍为 0');

  endBoth(S);
  e0.frost = 0;
  const frostCard = { uid: 'c' + S.nextUid++, id: 'rimeCut' }; // 雪切（R1，本身冻伤 2）
  p1.hand.push(frostCard);
  core.apply(S, { type: CMD.SHEATH, pid: 'p1', uid: frostCard.uid });
  p1.sheath.charge = 2;
  ok(core.selectors.sheathView(S, 'p1').extraFrost === 2, '#9b 冻伤路线牌（雪切）在霜剑鞘满层时 extraFrost = 2');
  core.apply(S, { type: CMD.UNSHEATH, pid: 'p1', target: e0.id });
  ok(e0.frost === 4, '#9b 冻伤路线牌拔鞘正常附加 2 层额外冻伤（2 + 2 = 4）', e0.frost);

  // 9c. 冻结线 8 + Boss 冻结仍可攻击（-40%）+ 高额机制招可破盾减半（第一幕伊瑟 46 / 终幕织机守卫 58）
  const Sb = core.createBattle(core.battleConfig({ enc: 'B1', seed: 1, chars: { p1: 'rin', p2: 'gunner' } })).state;
  const ise = Sb.enemies[0];
  ise.intentId = 'beam'; ise.tgt = 'p1'; ise.frost = 0; ise.shieldUp = true; ise.shieldBroken = false;
  const rawBeam = intentView(Sb, ise).dmg;
  ok(rawBeam === 46, '#9c 伊瑟星核射线高额攻击为 46（终幕首领最高 58–61）', rawBeam);
  ise.shieldBroken = true;
  ok(intentView(Sb, ise).dmg === 23, '#9c 击破星盾后星核射线立刻减半为 23', intentView(Sb, ise).dmg);
  ise.shieldBroken = false;
  // 施加 8 层冻伤冻结伊瑟（冻结后冻伤减半至 4，首领仍出手但伤害 (46 - 4) * 0.6 = 25）
  ise.frost = 5;
  playCard(Sb, 'p1', 'coldWake', ise.id); // +3 -> 8 冻结 -> 冻伤 4
  const ivF = core.selectors.intentOf(Sb, ise.id);
  ok(ise.frozen === 1 && ivF.frozenBoss === true && ivF.dmg === Math.floor((46 - 4) * 0.6), '#9c 首领冻结后仍保留攻击意图，伤害降至 25', { frozen: ise.frozen, ivF });
  Sb.players.p1.block = 0; Sb.players.p1.armor = 0;
  const hp0 = Sb.players.p1.hp;
  endBoth(Sb);
  ok(hp0 - Sb.players.p1.hp === ivF.dmg && ise.frozen === 0 && ise.iceCrack === 1, '#9c 首领冻结回合照常攻击扣血 25，随后解冻进入冰裂', { loss: hp0 - Sb.players.p1.hp, frozen: ise.frozen, iceCrack: ise.iceCrack });
}

console.log(`${fail ? 'FAIL' : 'PASS'} 11.29 反馈专项回归：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
