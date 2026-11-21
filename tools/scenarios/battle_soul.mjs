/* 战斗原型 v1 · 星魂、唤醒、伏星离场与兜底（测试岗 2026-11-20）
 * 运行：node tools/run.mjs battle_soul
 * 做法：指令序列在 node 侧用同一份 src/core 现算（结果确定），浏览器里按 __ts.dispatch 逐条回放，
 *       顺带核对"node 算出的校验和 = 浏览器里的校验和"（局域网对账的前提）。
 * 覆盖：
 *   ① H2 seed 2（v1.4 敌人重标后由 seed 10 改来，卡牌与数值岗 2026-11-21；种子用 work/core_v14/find_soul_seed.mjs 找）：1P 什么都不打（两人的护星都盖给 1P），2P 只打防御 → 1P 在敌方回合倒下，
 *      倒下时身前还有一张没翻开的护星 → 立即离场（trapClear + cardMove 进盖牌人弃牌堆，不翻开、不兜底）。
 *      倒下那次敌方回合用 speed 1 真播，截"倒下瞬间"；之后：切到星魂 → 没有手牌、星魂之助三选一 → 星印选敌 → 再点星魂之助被拒（已经用过）
 *      → 切到 2P → 唤醒（2 能量，回 15 生命）→ 被唤醒者当回合没有手牌、也要准备 → 下回合正常抽 5。
 *   ② E3 seed 2：护星盖给没被点名的人 → 两个敌方回合都没触发 → 第 3 回合开始兜底翻开（cause fallback，+3 格挡）。
 */
import * as core from '../../src/core/index.js';
import { REJECT_TEXT } from '../../src/battle/contracts.js';
import {
  check, warn, summary, watchConsole, checkErrors, open, idle, state, vmOf, events, evCount, send, rectOf, visible,
  hitPoint, hoverSel, clickSel, park, hitSel, trapSel, sampStart, sampStop, waitCond,
} from './battle_lib.mjs';

const decks = () => ({ p1: core.STARTER_DECK.p1.slice(), p2: core.STARTER_DECK.p2.slice() });
// 调试入口（?enc=）开战时带角色名（1P 露缇亚 / 2P 菲儿，从 CHARACTERS 取；UI 动效统一落地 2026-11-21 修诊断 #11）：node 侧同一份配置，校验和才对得上
const names = () => ({ p1: core.CHARACTERS.lutia.name, p2: core.CHARACTERS.gunner.name });

/** ① 的指令序列：返回 {cmds, fatal（让 1P 倒下的那条指令下标）, sumBefore, sumAfter}。 */
function planSoul(enc, seed) {
  const S = core.createBattle({ seed, enc, decks: decks(), names: names() }).state;
  const cmds = [];
  let fatal = -1, sumBefore = null, sumAfter = null;
  const tryCmd = (c) => {
    const before = core.checksum(S);
    const r = core.apply(S, c);
    if (r.ok) {
      cmds.push(c);
      if (fatal < 0 && S.players.p1.down) { fatal = cmds.length - 1; sumBefore = before; sumAfter = core.checksum(S); }
    }
    return r;
  };
  for (let t = 0; t < 60 && S.phase === 'player' && fatal < 0; t++) {
    for (const pid of ['p1', 'p2']) {
      const P = S.players[pid];
      if (P.down) continue;
      let progress = true;
      while (progress && S.phase === 'player') {
        progress = false;
        for (const c of P.hand.slice()) {
          let r = null;
          if (c.id === 'guardStar' && !S.players.p1.down) r = tryCmd({ type: 'setTrap', pid, uid: c.uid, owner: 'p1' });
          else if (pid === 'p2' && c.id === 'defend') r = tryCmd({ type: 'playCard', pid, uid: c.uid, target: null });
          if (r && r.ok) { progress = true; break; }
        }
      }
    }
    for (const pid of ['p1', 'p2']) if (fatal < 0 && S.phase === 'player' && !S.players[pid].ready) tryCmd({ type: 'endTurn', pid });
  }
  return { cmds, fatal, sumBefore, sumAfter, p2alive: !S.players.p2.down };
}

/** ② 的指令序列：护星盖给没被点名的人，直到出现兜底翻开。 */
function planFallback(enc, seed) {
  const S = core.createBattle({ seed, enc, decks: decks(), names: names() }).state;
  const cmds = [];
  let hit = -1;
  const tgtOf = () => { const t = { p1: 0, p2: 0 }; for (const e of S.enemies) if (e.alive && e.intent && e.intent.dmg > 0) { const x = e.intent.target; if (x === 'p1' || x === 'p2') t[x]++; else { t.p1++; t.p2++; } } return t; };
  const tryCmd = (c) => { const r = core.apply(S, c); if (r.ok) { cmds.push(c); if (hit < 0 && r.events.some((e) => e.type === 'trapFlip' && e.cause === 'fallback')) hit = cmds.length - 1; } return r; };
  for (let t = 0; t < 8 && S.phase === 'player' && hit < 0; t++) {
    const tg = tgtOf(); const safe = tg.p1 <= tg.p2 ? 'p1' : 'p2';
    for (const pid of ['p1', 'p2']) for (const c of S.players[pid].hand.slice()) if (c.id === 'guardStar' && !tg[safe]) tryCmd({ type: 'setTrap', pid, uid: c.uid, owner: safe });
    for (const pid of ['p1', 'p2']) if (hit < 0 && S.phase === 'player' && !S.players[pid].ready) tryCmd({ type: 'endTurn', pid });
  }
  return { cmds, hit };
}

/** 浏览器里逐条回放（每条等空闲）；返回第一条被拒的指令。 */
async function replay(page, cmds) {
  return page.evaluate(async (cmds) => {
    for (let i = 0; i < cmds.length; i++) {
      const r = window.__ts.dispatch(cmds[i]);
      await window.__ts.idle();
      if (!r || r.ok === false) return { i, cmd: cmds[i], r };
    }
    return null;
  }, cmds);
}

export default async function (page, c) {
  const con = watchConsole(page);

  /* ---------------- ① 倒下、星魂、唤醒 ---------------- */
  const P = planSoul('H2', 2);
  check('node 侧规划：H2 seed 2 有 1P 倒下且 2P 存活', P.fatal > 0 && P.p2alive, { cmds: P.cmds.length, fatal: P.fatal });
  await open(page, 'enc=H2&seed=2&speed=0');
  const bad = await replay(page, P.cmds.slice(0, P.fatal));
  check(`浏览器回放前 ${P.fatal} 条指令全部被接受`, !bad, bad);
  const sum0 = await page.evaluate(() => window.__ts.checksum());
  check('倒下前：浏览器校验和 = node 校验和（同一份 core、同一序列）', sum0 === P.sumBefore, { browser: sum0, node: P.sumBefore });
  let S = await state(page);
  const trapsBefore = S.players.p1.traps.filter(Boolean);
  check('倒下前 1P 身前有伏星', trapsBefore.length >= 1, trapsBefore);
  await park(page);
  await c.shot('01_before_down');

  await page.evaluate(() => window.__ts.speed(1));
  const n0 = await evCount(page);
  await sampStart(page);
  await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[P.fatal]);
  const okDown = await waitCond(page, () => !!document.querySelector('[data-ts="actor"][data-ref="p1"][data-down]'), null, 8000);
  await page.waitForTimeout(120);
  await c.shot('02_down_moment');
  check('敌方回合中 1P 变成星魂（actor data-down）', okDown);
  const done = await idle(page, 30000);
  const smp = await sampStop(page);
  check('倒下那次敌方回合播完', done);
  const sum1 = await page.evaluate(() => window.__ts.checksum());
  check('倒下后：浏览器校验和 = node 校验和', sum1 === P.sumAfter, { browser: sum1, node: P.sumAfter });
  S = await state(page);
  const evs = (await events(page)).slice(n0);
  const di = evs.findIndex((e) => e.type === 'down' && e.pid === 'p1');
  const afterDown = evs.slice(di + 1);
  const clr = afterDown.filter((e) => e.type === 'trapClear' && e.owner === 'p1');
  const flipAfter = afterDown.filter((e) => e.type === 'trapFlip' && e.owner === 'p1');
  const mv = afterDown.filter((e) => e.type === 'cardMove' && e.from && e.from.startsWith('p1#t'));
  check('down 之后 1P 的伏星离场（trapClear），没有翻开', di >= 0 && clr.length >= 1 && flipAfter.length === 0, { clear: clr.map((e) => e.slot + '/' + e.by), flip: flipAfter.length });
  check('离场的伏星进盖牌人的弃牌堆（cardMove from p1#t?）', mv.length === clr.length && mv.every((m, i) => m.to === 'discard' && m.pid === clr[i].by), mv);
  check('1P 星魂、2P 存活、1P 身前伏星位全空', S.players.p1.down && !S.players.p2.down && S.players.p1.traps.every((t) => !t), { p1: S.players.p1.down, p2: S.players.p2.down, traps: S.players.p1.traps });
  const tdom = await page.evaluate(() => [...document.querySelectorAll('[data-ts="trap"][data-ref^="p1#"]')].map((e) => e.getAttribute('data-card')));
  check('1P 的伏星立牌 DOM 也清空', tdom.every((x) => !x), tdom);
  const ivAfter = afterDown.filter((e) => e.type === 'intent' && e.intent && e.intent.dmg > 0);
  check('倒下后补发意图（×0.7 / 改指向）', ivAfter.length >= 1, ivAfter.slice(0, 3).map((e) => e.eid + ':' + e.intent.dmg + '>' + e.intent.target));
  check('采样到 1P 的星魂姿态', smp.down.includes('p1'), smp.down);

  // 切到星魂（点切换页签）
  await park(page);
  await clickSel(page, '[data-ts="switch"][data-pid="p1"]');
  await idle(page);
  let v = await vmOf(page);
  check('点切换页签 → 当前操作 1P（星魂）', v.local === 'p1', v.local);
  S = await state(page);
  const soulUI = await page.evaluate(() => ({
    hand: document.querySelectorAll('[data-ts="card"][data-pid="p1"]').length,
    opts: [...document.querySelectorAll('[data-ts="soulOpt"][data-kind]')].filter((b) => b.getBoundingClientRect().width > 0 && getComputedStyle(b).visibility !== 'hidden').map((b) => b.getAttribute('data-kind')),
    actorLift: (() => { const a = document.querySelector('[data-ts="actor"][data-ref="p1"]'); return a && a.getAttribute('data-pose'); })(),
  }));
  check('星魂没有手牌', S.players.p1.hand.length === 0 && soulUI.hand === 0, { state: S.players.p1.hand.length, dom: soulUI.hand });
  check('星魂之助三选一（guard / draw / mark）', ['guard', 'draw', 'mark'].every((k) => soulUI.opts.includes(k)), soulUI.opts);
  // 修复第 1 轮 #1 / #20：倒下时能量清零（规则与呈现两边），星盘显示"—"
  const enTxt = await page.evaluate(() => { const e = document.querySelector('[data-ts="energy"]'); return e ? e.textContent.replace(/\s+/g, '') : null; });
  const shownEn = await page.evaluate(() => window.__ts.shown().players.p1.energy);
  check('倒下后 1P 能量 = 0（规则与呈现状态）', S.players.p1.energy === 0 && shownEn === 0, { state: S.players.p1.energy, shown: shownEn });
  check('星魂的星盘能量显示"—"', enTxt != null && /—/.test(enTxt) && !/\d\/\d/.test(enTxt), enTxt);
  await c.shot('03_soul_view');

  // 星印：点 mark → 点敌人
  const enemy = S.enemies.find((e) => e.alive && !e.part);
  const m0 = enemy.marks.p1;
  const nM = await evCount(page);
  await clickSel(page, '[data-ts="soulOpt"][data-kind="mark"]');
  await page.waitForTimeout(150);
  const hlPick = await page.evaluate(() => [...document.querySelectorAll('[data-ts="actor"][data-hl]')].map((a) => a.getAttribute('data-ref') + ':' + a.getAttribute('data-hl')));
  check('星印选敌期间敌人有"可选"高亮', hlPick.some((h) => /targetable/.test(h)), hlPick);
  // 修复第 1 轮 #22：星印选敌放进 vm.aim（kind soulMark），悬停敌人 → aim.target
  let va = await vmOf(page);
  check('点星印 → vm.aim.kind = soulMark、合法目标 = 存活敌人', va.aim && va.aim.kind === 'soulMark' && va.aim.pid === 'p1' && va.aim.legal.length === S.enemies.filter((e) => e.alive).length, va.aim);
  await hoverSel(page, hitSel(enemy.id));
  await page.waitForTimeout(100);
  va = await vmOf(page);
  const hlAim = await page.evaluate((id) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${id}"]`); return a && a.getAttribute('data-hl'); }, enemy.id);
  check(`星印选敌悬停 ${enemy.id} → vm.aim.target = ${enemy.id}、该敌人 data-hl = targeted`, va.aim && va.aim.target === enemy.id && hlAim === 'targeted', { aim: va.aim && va.aim.target, hl: hlAim });
  await c.shot('04_soul_mark_pick');
  await clickSel(page, hitSel(enemy.id));
  await idle(page);
  S = await state(page);
  const mev = (await events(page)).slice(nM).find((e) => e.type === 'mark' && e.cause === 'soul');
  check(`星印：${enemy.id} 青色星痕 +1，cause soul`, mev && mev.target === enemy.id && mev.color === 'p1' && S.enemies.find((e) => e.id === enemy.id).marks.p1 === m0 + 1, { ev: mev, before: m0 });
  check('星魂之助已用（soulAidUsed）', S.players.p1.soulAidUsed === true);
  va = await vmOf(page);
  check('星印落下后退出选敌（vm.aim 清空）', !va.aim, va.aim);
  // 再点一次星魂之助：被拒，提示"已经用过了"
  await clickSel(page, '[data-ts="soulOpt"][data-kind="guard"]');
  await page.waitForTimeout(200);
  const hint = await page.evaluate((txt) => [...document.querySelectorAll('#ts-ui *')].some((e) => e.childElementCount === 0 && e.textContent.includes(txt) && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'), REJECT_TEXT.used);
  const S2 = await state(page);
  check(`再点星魂之助 → 不生效，按钮上方提示"${REJECT_TEXT.used}"`, hint && S2.players.p2.block === S.players.p2.block, { hint, block: [S.players.p2.block, S2.players.p2.block] });
  await c.shot('05_soul_used_hint');

  // 切到 2P → 唤醒
  await page.keyboard.press('Tab');
  await idle(page);
  v = await vmOf(page);
  const rv = await visible(page, '[data-ts="revive"]');
  check('Tab → 2P；1P 脚下出"唤醒"按钮', v.local === 'p2' && rv, { local: v.local, revive: rv });
  await park(page);
  await c.shot('06_revive_button');
  const e2 = S2.players.p2.energy;
  const nR = await evCount(page);
  await clickSel(page, '[data-ts="revive"]');
  await idle(page);
  S = await state(page);
  const rev = (await events(page)).slice(nR);
  check('点唤醒 → revive 事件，1P 回到 15 生命', rev.some((e) => e.type === 'revive') && !S.players.p1.down && S.players.p1.hp === 15, { down: S.players.p1.down, hp: S.players.p1.hp });
  check('唤醒花 2 能量', S.players.p2.energy === e2 - 2, { before: e2, after: S.players.p2.energy });
  const after = await page.evaluate(() => ({
    revive: (() => { const b = document.querySelector('[data-ts="revive"]'); return !!b && b.getBoundingClientRect().width > 0 && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden'; })(),
    down: !!document.querySelector('[data-ts="actor"][data-ref="p1"][data-down]'),
  }));
  check('唤醒后：按钮消失、1P 不再是星魂姿态', !after.revive && !after.down, after);
  await park(page);
  await c.shot('07_revived');
  check('被唤醒者当回合没有手牌、未准备', S.players.p1.hand.length === 0 && !S.players.p1.ready, { hand: S.players.p1.hand.length, ready: S.players.p1.ready });
  check('被唤醒者当回合能量 = 0（修复第 1 轮 #1）', S.players.p1.energy === 0, S.players.p1.energy);
  // 结束回合：E（2P 准备 → 自动切到 1P）→ E（1P 准备）→ 敌方回合 → 下回合 1P 正常抽 5
  await page.keyboard.press('e');
  await idle(page);
  v = await vmOf(page);
  check('E：2P 准备并切到被唤醒的 1P', v.local === 'p1', v.local);
  await page.keyboard.press('e');
  await idle(page, 30000);
  S = await state(page);
  if (S.phase === 'player') check('下个己方回合 1P 抽 5 张', S.players.p1.hand.length === 5 && !S.players.p1.down, { hand: S.players.p1.hand.length, hp: S.players.p1.hp, turn: S.turn });
  else warn('唤醒后的敌方回合结束了战斗', { phase: S.phase });
  const rc = await page.evaluate(() => window.__ts.replayCheck());
  check('① 回放校验一致', rc.ok, rc);
  await checkErrors(page, '① 星魂');

  /* ---------------- ② 伏星兜底翻开 ---------------- */
  const F = planFallback('E3', 2);
  check('node 侧规划：E3 seed 2 出现兜底翻开', F.hit > 0, { cmds: F.cmds.length, hit: F.hit });
  await open(page, 'enc=E3&seed=2&speed=0');
  const bad2 = await replay(page, F.cmds.slice(0, F.hit));
  check(`浏览器回放前 ${F.hit} 条指令全部被接受`, !bad2, bad2);
  S = await state(page);
  const pending = ['p1', 'p2'].map((pid) => S.players[pid].traps.map((t, i) => t && { owner: pid, slot: i, age: t.age, by: t.by })).flat().filter(Boolean);
  check('兜底前：有一张已经熬过一个敌方回合的护星（age 1）', pending.some((t) => t.age === 1), pending);
  await park(page);
  await c.shot('08_before_fallback');
  await page.evaluate(() => window.__ts.speed(1));
  const nF = await evCount(page);
  const turnF = (await state(page)).turn;   // 发指令之前读：之后真状态已经算到下一回合
  await sampStart(page);
  await page.evaluate(() => { const v = window.__tsStage && window.__tsStage.vfx; window.__sigil0 = v ? v.spawned().SIGIL : 0; });
  await page.evaluate((cmd) => window.__ts.dispatch(cmd), F.cmds[F.hit]);
  // 同一次敌方回合里可能先有"被攻击时"的翻开：等到新回合（呈现状态 turn 变了）之后的那次翻开才是兜底
  // 翻开特效：旧路径是 DOM .ts-fx-flip；统一渲染在时画在舞台画布里（GPU 特效层，按生成的刻印符计数）
  const okFlip = await waitCond(page, (t) => window.__ts.vm().state.turn > t && ([...document.querySelectorAll('.ts-fx-flip')].some((e) => getComputedStyle(e).display !== 'none')
    || (window.__tsStage && window.__tsStage.vfx && window.__tsStage.vfx.spawned().SIGIL > window.__sigil0)), turnF, 12000);
  if (okFlip) await c.shot('09_fallback_flip');
  const done2 = await idle(page, 30000);
  const smp2 = await sampStop(page);
  S = await state(page);
  const fe = (await events(page)).slice(nF);
  const fb = fe.find((e) => e.type === 'trapFlip' && e.cause === 'fallback');
  const fbBlk = fb && fe.find((e, i) => e.type === 'block' && e.cause === 'trap' && e.target === fb.owner && i > fe.indexOf(fb));
  check('第 3 回合开始兜底翻开（trapFlip cause fallback）', !!fb && done2, fb);
  check('兜底效果：+3 格挡（卡表 trap.fallback）', fbBlk && fbBlk.delta === 3, fbBlk);
  check('兜底翻开有特效（.ts-fx-flip 或 GPU 特效层）', okFlip && ((smp2.max.flip || 0) + (smp2.max.gpuFlip || 0)) >= 1, smp2.max);
  check('兜底的牌进盖牌人的弃牌堆', fe.some((e) => e.type === 'cardMove' && fb && e.from === fb.owner + '#t' + fb.slot && e.pid === fb.by && e.to === 'discard'));
  await park(page);
  await c.shot('10_after_fallback');
  const rc2 = await page.evaluate(() => window.__ts.replayCheck());
  check('② 回放校验一致', rc2.ok, rc2);
  await checkErrors(page, '② 兜底');

  check('全程没有节拍超时告警', con.beat.length === 0, con.beat.slice(0, 3));
  if (con.warn.length) warn(`控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 5));
  summary('battle_soul');
}
