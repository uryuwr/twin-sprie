/* 诊断：牌堆查看铺开 12 张生图卡面（figures_baked）时的首次解码尾巴与静止占用（性能岗 2026-11-22，临时诊断场景）。
 * 运行：node tools/run.mjs pile_fig_diag（1280×720）。调试战斗的牌堆只有起始牌（程序卡面），这里把手里那张生图卡（starMark）克隆 12 份塞进牌堆查看，
 * 每份换成不同的人物图键：第 1 轮 = 12 张都是第一次显示；第 2 轮 = 同一批再开一次；第 3 轮 = 另外 12 张。逐秒按进程拆 cpuTime。
 * 先等过浏览器启动后约 30 秒的一次性后台任务（指标初始化 + UtilWin + 各渲染进程的减内存 GC），免得混进来。 */
import { watchConsole, open, idle, park, clickSel } from './battle_lib.mjs';

export default async function (page, c) {
  watchConsole(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const bcdp = await page.context().browser().newBrowserCDPSession();
  const procs = async () => (await bcdp.send('SystemInfo.getProcessInfo')).processInfo;
  async function measure(ms) {
    const p0 = await procs(), t0 = await td(), w0 = Date.now();
    await page.waitForTimeout(ms);
    const t1 = await td(), p1 = await procs(), s = (Date.now() - w0) / 1000;
    let all = 0; const by = {};
    for (const p of p1) { const q = p0.find((x) => x.id === p.id); const v = (p.cpuTime - (q ? q.cpuTime : 0)) / s * 100; all += v; if (Math.abs(v) >= 0.1) by[p.type] = +((by[p.type] || 0) + v).toFixed(2); }
    return { main: +((t1 - t0) / s * 100).toFixed(2), all: +all.toFixed(2), by };
  }
  await open(page, 'enc=H1&seed=2&speed=1&powersave=1');
  await park(page); await idle(page);
  while (process.uptime() < 48) await page.waitForTimeout(1000);
  c.log('[base]', JSON.stringify(await measure(2000)));
  const ids = await page.evaluate(() => [...document.styleSheets].flatMap((sh) => { try { return [...sh.cssRules]; } catch (e) { return []; } })
    .map((r) => /\.ts-card-figl\[data-k="(\w+)"\]/.exec(r.selectorText || '')).filter(Boolean).map((m) => m[1]));
  c.log('[fig keys]', ids.length);
  for (const [round, set] of [[1, ids.slice(0, 12)], [2, ids.slice(0, 12)], [3, ids.slice(12, 24)]]) {
    await clickSel(page, '[data-ts="pile"][data-pile="draw"]');
    const n = await page.evaluate((set) => {
      const src = document.querySelector('[data-ts="hand"] .ts-card-figl, .ts-card-figl')?.closest('[data-ts="cardView"]');
      const grid = document.querySelector('[data-ts="pileView"] .ts-hud-vgrid');
      if (!src || !grid) return -1;
      grid.replaceChildren();
      for (const k of set) {
        const cell = document.createElement('div'); cell.className = 'ts-hud-vcell';
        const cl = src.cloneNode(true);
        for (const f of cl.querySelectorAll('.ts-card-figl')) f.setAttribute('data-k', k);
        cell.appendChild(cl); grid.appendChild(cell);
      }
      return grid.querySelectorAll('.ts-card-figl').length;
    }, set);
    c.log(`[round ${round}] figl ${n}`);
    for (let k = 0; k < 5; k++) c.log(`[round ${round} +${k + 1}s]`, JSON.stringify(await measure(1000)));
    if (round === 1) await c.shot('fig12');
    await page.keyboard.press('Escape'); await park(page); await idle(page); await page.waitForTimeout(1500);
  }
}
