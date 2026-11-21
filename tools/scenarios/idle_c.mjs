/* 拆账：battle_idle_perf C 段（省电 + 选中攻击牌瞄准敌人，静止 3 秒）全进程 4% 的来源（图形程序 2026-11-21，临时诊断场景）。
 * 运行：node tools/run.mjs idle_c（1280×720）。同一瞄准状态下交替：世界层开（high）/ 世界层关（low = DOM 回退），各 3 秒 × 3 轮。 */
import { check, watchConsole, open, idle, park, uidOf, clickSel, hoverSel, cardSel, hitSel, vmOf, summary } from './battle_lib.mjs';

export default async function (page, c) {
  watchConsole(page);
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, ric: 0 });
    const raf = W.requestAnimationFrame.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    if (W.requestIdleCallback) { const ric = W.requestIdleCallback.bind(W); W.requestIdleCallback = (f, o) => { C.ric++; return ric(f, o); }; }
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const bcdp = await page.context().browser().newBrowserCDPSession();
  const procs = async () => (await bcdp.send('SystemInfo.getProcessInfo')).processInfo;
  async function measure(ms) {
    const p0 = await procs(), t0 = await td(), s0 = await page.evaluate(() => ({ raf: window.__probe.raf, ric: window.__probe.ric, fr: window.__tsStage.stats().frames }));
    await page.waitForTimeout(ms);
    const p1 = await procs(), t1 = await td(), s1 = await page.evaluate(() => ({ raf: window.__probe.raf, ric: window.__probe.ric, fr: window.__tsStage.stats().frames }));
    const by = {};
    for (const p of p1) { const q = p0.find((x) => x.id === p.id); if (q) by[p.type] = +((by[p.type] || 0) + (p.cpuTime - q.cpuTime) / (ms / 1000) * 100).toFixed(2); }
    return { main: +((t1 - t0) / (ms / 1000) * 100).toFixed(2), by, raf: s1.raf - s0.raf, ric: s1.ric - s0.ric, frames: s1.fr - s0.fr };
  }
  const LOW0 = process.env.LOW0 === '1';   // 1 = 一开始就用低画质（DOM 版）瞄准，先量关、再量开
  if (LOW0) await page.addInitScript(() => { try { localStorage.setItem('ts.render.quality', 'low'); } catch (e) { /* */ } });
  await open(page, 'enc=H1&seed=2&speed=1&powersave=1');
  await park(page); await idle(page); await page.waitForTimeout(3000);
  c.log('[park]', JSON.stringify(await measure(3000)));
  const u = await uidOf(page, 'p1', 'starMark');
  await clickSel(page, cardSel('p1', u));
  await hoverSel(page, hitSel('e1'), 8);
  await page.waitForTimeout(200); await idle(page); await page.waitForTimeout(300);
  check('前提：瞄准 e1', ((await vmOf(page)).aim || {}).target === 'e1');
  for (let r = 0; r < 4; r++) c.log('[aim ' + (LOW0 ? 'low' : 'on') + ' #' + r + ']', JSON.stringify(await measure(3000)));
  await page.evaluate(() => { try { localStorage.removeItem('ts.render.quality'); } catch (e) { /* */ } });
  summary('idle_c');
}
