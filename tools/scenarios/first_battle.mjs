/* 第一场战斗开场的长任务（世界层迁 GPU 收尾 2026-11-21，主管派：autoplay 报首战开场 475–522 ms）。
 * 运行：node tools/run.mjs first_battle（1280×720；一个浏览器，约 40 秒）。主菜单 → __run.quickBattle('H1') → 进战斗后 6 秒，
 * 记录 PerformanceObserver('longtask') 的每一条（距点进战斗的毫秒、时长），以及舞台 stats（世界层 / 填充程序有没有在战斗首帧编译）。 */
import { check, watchConsole, checkErrors, summary } from './battle_lib.mjs';

export default async function (page, c) {
  watchConsole(page);
  await page.addInitScript(() => {
    const L = (window.__lt = []);
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) L.push({ t: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* 不支持 */ }
  });
  const runs = [];
  for (let r = 0; r < 2; r++) {
    await page.goto(new URL(page.url()).origin + '/');
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
    await page.waitForTimeout(4000);   // 主页落定（字体、舞台着色器、空闲时预热）
    const t0 = await page.evaluate(() => performance.now());
    await page.evaluate(() => window.__run.quickBattle('H1'));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 });
    await page.waitForTimeout(6000);
    const res = await page.evaluate((t0) => ({ lt: window.__lt.filter((e) => e.t >= t0 - 50).map((e) => ({ at: e.t - Math.round(t0), d: e.d })), stage: window.__tsStage && window.__tsStage.stats(), wui: window.__tsStage && window.__tsStage.world && window.__tsStage.world.stats() }), t0);
    const max = res.lt.reduce((m, e) => Math.max(m, e.d), 0);
    c.log(`[first_battle #${r}] 最长 ${max} ms；长任务 ${JSON.stringify(res.lt.slice(0, 12))}；世界层 ${JSON.stringify(res.wui)}`);
    runs.push({ max, lt: res.lt });
    await checkErrors(page, 'first_battle #' + r);
  }
  check('首场开战的最长任务 < 475 ms（autoplay 报的旧值 475–522）', runs.every((x) => x.max < 475), runs.map((x) => x.max));
  summary('first_battle');
}
