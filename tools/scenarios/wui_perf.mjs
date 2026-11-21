/* 世界层迁 GPU · 待机 CPU 拆账（图形程序 2026-11-21）：同一会话里"世界层 UI 开 / 关"交替 4 轮，每轮 4 秒。
 * 运行：node tools/run.mjs wui_perf（缺省 1280×720；W / H 改尺寸）。一个浏览器，约 1 分钟。
 * 量：主线程（CDP TaskDuration）、全进程（SystemInfo cpuTime，单核 %）、rAF / 秒、舞台每帧 JS（stats().cpuMs）、世界层重建次数 / 秒。
 * 判定：开着时待机不重建（builds/s = 0）、rAF 不变；主线程增量取各轮中位数报出来（集显 / 独显都只报不判，噪声大）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, checkErrors, open, idle, park, summary } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'work', 'wui');
fs.mkdirSync(OUT, { recursive: true });

export default async function (page, c) {
  watchConsole(page);
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0 });
    const raf = W.requestAnimationFrame.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  let bcdp = null;
  try { bcdp = await page.context().browser().newBrowserCDPSession(); } catch (e) { /* 没有就不量全进程 */ }
  const allCpu = async () => (bcdp ? (await bcdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((a, p) => a + p.cpuTime, 0) : 0);
  async function measure(ms) {
    const s0 = await page.evaluate(() => ({ raf: window.__probe.raf, b: window.__tsStage.world.stats().builds }));
    const a0 = await allCpu(), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), a1 = await allCpu();
    const s1 = await page.evaluate(() => ({ raf: window.__probe.raf, b: window.__tsStage.world.stats().builds, cpuMs: window.__tsStage.stats().cpuMs }));
    const sec = ms / 1000;
    return { main: +((t1 - t0) / sec * 100).toFixed(2), all: +((a1 - a0) / sec * 100).toFixed(2), raf: +((s1.raf - s0.raf) / sec).toFixed(1), jsMs: s1.cpuMs, builds: +((s1.b - s0.b) / sec).toFixed(1) };
  }
  await open(page, 'enc=H1&seed=2&speed=1');
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await park(page);
  await idle(page, 30000);
  await page.waitForTimeout(4000);
  const rounds = [];
  for (let r = 0; r < 4; r++) {
    await page.evaluate(() => window.__tsStage.debugWui(true)); await page.waitForTimeout(600); const off = await measure(4000);
    await page.evaluate(() => window.__tsStage.debugWui(false)); await page.waitForTimeout(600); const on = await measure(4000);
    rounds.push({ off, on });
    c.log(`[round ${r}]`, JSON.stringify({ off, on }));
  }
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
  const out = {
    viewport: page.viewportSize(), rounds,
    main: { off: med(rounds.map((x) => x.off.main)), on: med(rounds.map((x) => x.on.main)), delta: med(rounds.map((x) => x.on.main - x.off.main)) },
    all: { off: med(rounds.map((x) => x.off.all)), on: med(rounds.map((x) => x.on.all)), delta: med(rounds.map((x) => x.on.all - x.off.all)) },
    jsMs: { off: med(rounds.map((x) => x.off.jsMs)), on: med(rounds.map((x) => x.on.jsMs)) },
  };
  c.log('[wui_perf]', JSON.stringify({ main: out.main, all: out.all, jsMs: out.jsMs }));
  check('待机：世界层开着时不重建（builds/s = 0）', rounds.every((x) => x.on.builds === 0), rounds.map((x) => x.on.builds));
  check('待机：世界层不加循环（rAF/s 开关相同 ±2）', rounds.every((x) => Math.abs(x.on.raf - x.off.raf) <= 2), rounds.map((x) => [x.off.raf, x.on.raf]));
  const vp = page.viewportSize();
  fs.writeFileSync(path.join(OUT, `idle_ab_${process.env.IGPU ? 'igpu' : 'dgpu'}_${vp.width}x${vp.height}.json`), JSON.stringify(out, null, 1));
  await checkErrors(page, 'wui_perf');
  summary('wui_perf');
}
