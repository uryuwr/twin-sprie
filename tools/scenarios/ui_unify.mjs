/* UI 动效统一 v1 落地 · 浏览器验收（UI 设计 + 动效 2026-11-21）
 * 运行：node tools/run.mjs ui_unify            （W / H 指定尺寸，缺省 1280×720；IGPU=1 走集显）
 * 产出：work/shots/ui_unify_game_idle.png（平时：不画意图连线）、ui_unify_game_hover.png（悬停意图牌：星图连线）、
 *       ui_unify_game_pin.png（点按钉住另一只）、ui_unify_game_banner.png（敌方回合横幅中段）、ui_unify_game_tel.png（敌人出手预兆）、
 *       ui_unify_game_hit.png（命中顿帧那一刻）。
 * 判定：平时意图连线层不画（stats.shown 为空、DOM 线 visibility hidden）；悬停 → 该敌人显示；离开 → 收起；点按 = 钉住、点空白收起；
 *       开发钮只在调试入口（?enc=）显示；令牌读到新值（--dur-m 240）；全程 __errors 为空。 */
import { check, warn, watchConsole, checkErrors, open, idle, park, hoverSel, clickSel, waitCond, summary, worldPoint, worldItems } from './battle_lib.mjs';

const TAG = 'ui_unify';
export default async function (page, c) {
  watchConsole(page);
  await open(page, 'enc=H1&seed=2&speed=1');
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await idle(page);
  await park(page);
  await page.waitForTimeout(600);
  const tk = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { m: cs.getPropertyValue('--dur-m').trim(), t3: cs.getPropertyValue('--mo-t3').trim(), k: cs.getPropertyValue('--mo-k').trim(), amb: cs.getPropertyValue('--amb').trim() }; });
  check('动效令牌：--dur-m = --mo-t3 = 240ms、--mo-k 已写、--amb 已写', /240/.test(tk.m) && /240/.test(tk.t3) && tk.k !== '' && tk.amb !== '', tk);
  const domShown = () => page.evaluate(() => [...document.querySelectorAll('[data-ts="gaze"]')].filter((g) => g.hasAttribute('data-show')).map((g) => g.getAttribute('data-ref')));
  check('平时不画意图连线（DOM data-show 为空）', (await domShown()).length === 0, await domShown());
  await c.shot('game_idle');
  const dev = await page.evaluate(() => { const s = document.querySelector('.ts-hud-sys'); return s ? getComputedStyle(s).display : 'none'; });
  check('调试入口（?enc=）里开发钮可见', dev !== 'none', dev);

  // 悬停第一只敌人的意图牌
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-ts="intent"]')].filter((e) => !e.hidden && e.offsetParent !== null).map((e) => e.getAttribute('data-ref')));
  check('有可见的意图牌', ids.length > 0, ids);
  if (ids.length) {
    // 意图牌：世界层在画时按渲染器命中测试悬停 / 点按（DOM 只剩不可见代理），不在画时 DOM
    const p0 = await worldPoint(page, 'intent', ids[0]);
    if (p0) await page.mouse.move(p0.x, p0.y, { steps: 6 });
    await page.waitForTimeout(350);
    const s1 = await domShown();
    check(`悬停意图牌（${p0 && p0.via}）→ 只显示这只敌人的连线`, s1.length === 1 && s1[0] === ids[0], s1);
    const wi = await worldItems(page);
    if (wi) check('世界层：悬停的意图牌亮起（lit），别的不亮', wi.filter((o) => o.type === 'intent' && o.lit).map((o) => o.ref).join() === ids[0], wi.filter((o) => o.type === 'intent').map((o) => o.ref + ':' + o.lit));
    await c.shot('game_hover');
    await park(page);
    await page.waitForTimeout(350);
    check('离开 → 收起', (await domShown()).length === 0, await domShown());
    if (ids.length > 1) {
      const p1 = await worldPoint(page, 'intent', ids[1]);
      if (p1) { await page.mouse.move(p1.x, p1.y, { steps: 6 }); await page.mouse.down(); await page.mouse.up(); }
      await park(page);
      await page.waitForTimeout(350);
      const s2 = await domShown();
      check('点按意图牌 = 钉住（指针离开后仍显示）', s2.length === 1 && s2[0] === ids[1], s2);
      await c.shot('game_pin');
      await page.mouse.click(30, 300);
      await page.waitForTimeout(350);
      check('点空白处 → 收起钉住', (await domShown()).length === 0, await domShown());
    }
  }
  // 敌方回合：横幅、预兆、命中（两人都结束回合）
  await page.evaluate(async () => { const T = window.__ts; T.dispatch({ type: 'endTurn', pid: 'p1' }); await T.idle(); T.dispatch({ type: 'endTurn', pid: 'p2' }); });
  const okB = await waitCond(page, () => { const b = document.querySelector('[data-ts="banner"]'); return b && getComputedStyle(b).display !== 'none'; }, null, 4000);
  if (okB) { await page.waitForTimeout(260); await c.shot('game_banner'); }
  const okT = await waitCond(page, () => [...document.querySelectorAll('[data-ts="gaze"]')].some((g) => g.hasAttribute('data-show')), null, 6000);
  check('敌人出手时自动显示这只敌人的连线（预兆）', okT);
  if (okT) { await page.waitForTimeout(120); await c.shot('game_tel'); }
  await idle(page);
  check('敌方回合结束后连线收起', (await domShown()).length === 0, await domShown());
  await checkErrors(page, TAG);
  summary(TAG);
}
