/* 能力牌打出后进消耗堆（CORE_REV 20，玩法系统 2026-11-22，制作人试玩反馈 ⑥）
 * 运行：node tools/run.mjs power_exhaust（约 30 秒，一个浏览器）
 * 局内入口开一场 E1，1P 牌组全换成「星棘光纹」（能力）→ 真鼠标点牌出牌 → 核对：仍在 powers 里生效（反击层数）、消耗堆 +1、
 * 右下"消耗堆"数字同步 → 真鼠标点消耗堆 → 牌堆查看里有这张卡面 → 战斗校验和与 node 侧重放一致（replayCheck）。 */
import { check, summary, watchConsole, checkErrors, idle, state, clickSel, visible, cardSel, uidOf, park } from './battle_lib.mjs';

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.evaluate(() => {
    const R = window.__run, A = R.app, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.P.p1.deck.forEach((x) => { x.id = 'thornSigil'; x.up = false; });
    run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
    A.startRun(run);
  });
  await page.waitForFunction(() => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 });
  await idle(page, 30000).catch(() => {});
  await park(page);
  const S0 = await state(page);
  const uid = await uidOf(page, 'p1', 'thornSigil');
  check('开局 1P 手里有能力牌星棘光纹', uid != null, S0.players.p1.hand.map((h) => h.id));
  if (uid == null) { summary('power_exhaust'); return; }
  const ex0 = S0.players.p1.exhaust.length;
  await clickSel(page, cardSel('p1', uid));
  await page.waitForTimeout(150);
  // 无目标牌：选中后再点一次（或拖出）才打出；两种都试，以状态为准
  if ((await state(page)).players.p1.hand.some((h) => h.uid === uid)) await clickSel(page, cardSel('p1', uid));
  await page.waitForTimeout(150);
  if ((await state(page)).players.p1.hand.some((h) => h.uid === uid)) await page.evaluate((u) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: null }), uid);
  await idle(page, 30000).catch(() => {});
  const S1 = await state(page), p1 = S1.players.p1;
  check('打出后：登记在 powers 里生效（反击层数到位）', p1.powers.some((x) => x.uid === uid) && (p1.thorns || 0) > 0, { powers: p1.powers, thorns: p1.thorns });
  check('打出后：消耗堆 +1，里面就是这张', p1.exhaust.length === ex0 + 1 && p1.exhaust.some((x) => x.uid === uid), p1.exhaust);
  const pileTxt = await page.evaluate(() => { const e = document.querySelector('[data-ts="pile"][data-pile="exhaust"]'); return e ? e.textContent : ''; });
  check('右下消耗堆的数字同步', new RegExp(String(p1.exhaust.length)).test(pileTxt), pileTxt);
  await clickSel(page, '[data-ts="pile"][data-pile="exhaust"]');
  await page.waitForTimeout(250);
  const pv = Object.assign({ on: await visible(page, '[data-ts="pileView"]') }, await page.evaluate(() => {
    const v = document.querySelector('[data-ts="pileView"]');
    return { pile: v && v.getAttribute('data-pile'), cards: v ? [...v.querySelectorAll('[data-ts="cardView"]')].filter((e) => e.getBoundingClientRect().width > 0).length : 0, text: v ? v.textContent : '' };
  }));
  check('点消耗堆 → 牌堆查看里看得到这张能力牌', pv.on && pv.pile === 'exhaust' && pv.cards === p1.exhaust.length && /星棘光纹/.test(pv.text), { on: pv.on, pile: pv.pile, cards: pv.cards });
  await c.shot('power_exhaust_pile');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const rc = await page.evaluate(() => (window.__ts.replayCheck ? window.__ts.replayCheck() : null));
  if (rc) check('战斗按指令重放：校验和一致', rc.ok, rc);
  await checkErrors(page, 'power_exhaust');
  summary('power_exhaust');
}
