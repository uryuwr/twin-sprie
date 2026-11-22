/* 临时：合体技引导 v2 草图底图（局内 UI 岗 2026-11-22，用完即删）。W=1600 H=900 node tools/run.mjs tmp_combo_bg
 * 伊瑟阶段二开盘后，藏掉星位盘面板，截一张干净的首领战底图；打印星位标签的设计坐标。 */
import { planBoss } from '../integ/boss_plan.mjs';
import { idle, park } from './battle_lib.mjs';

async function replay(page, cmds) {
  return page.evaluate(async (cmds) => {
    for (const c of cmds) { const r = window.__ts.dispatch(c); await window.__ts.idle(); if (!r || r.ok === false) return c; }
    return null;
  }, cmds);
}
export default async function (page, c) {
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 1 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === 'B1', null, { timeout: 30000 });
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  const cfg0 = await page.evaluate(() => window.__ts.config());
  let seed = 5;
  for (let s = 5; s < 60; s++) {
    const q = planBoss(Object.assign({}, cfg0, { seed: s, hp: { p1: 400, p2: 400 } }), { until: 'unlock' });
    if (q.at.open > 0 && q.at.unlock > q.at.open) { seed = s; break; }
  }
  await page.evaluate((seed) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed }), seed);
  await idle(page);
  const cfg = await page.evaluate(() => window.__ts.config());
  const P = planBoss(cfg, { until: 'unlock' });
  const bad = await replay(page, P.cmds.slice(0, P.at.open));
  c.log('replay', bad ? JSON.stringify(bad) : 'ok');
  await idle(page, 30000);
  await park(page);
  const info = await page.evaluate(() => {
    const labs = [...document.querySelectorAll('.ts-const-lb')].map((l) => { const r = l.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2), l.textContent]; });
    const p = document.querySelector('[data-ts="constPanel"]'); const pr = p ? p.getBoundingClientRect() : null;
    return { labs, panel: pr && [pr.x, pr.y, pr.width, pr.height], round: window.__ts.state().round };
  });
  c.log('INFO', JSON.stringify(info));
  await page.addStyleTag({ content: '[data-ts="constPanel"]{visibility:hidden!important}' });
  await page.waitForTimeout(300);
  await c.shot('combo_bg');
}
