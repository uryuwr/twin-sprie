/* 战斗默认待机 CPU 拆账（图形程序 2026-11-21，主管派：battle_idle_perf I 段超线查因）
 * 运行：node tools/run.mjs idle_split（缺省 1280×720；一个浏览器，约 3 分钟）。跑之前先确认机器上没有别的浏览器（槽位锁只管排队）。
 * 做法：H1 seed 2 调试战斗，开局演出播完、静置 4 秒；每一项"关掉 X"与"全开"同会话交替 3 轮，每段 3 秒，量
 *   主线程（CDP TaskDuration）、全进程（SystemInfo cpuTime，单核 %）、rAF / 秒、舞台每帧 JS（stats().cpuMs）。
 * 关掉的手段：舞台 debugLayer(id, true)（整层不推进 / 不画 / 不算忙）、debugWui、debugVfx；"只剩环境"= 全部世界层关掉。
 * 产出：work/wui/idle_split_<W>x<H>.json（每项：off / on 中位、增量）。 */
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
  const MS = Number(process.env.SEG || 3000);
  async function measure() {
    const r0 = await page.evaluate(() => window.__probe.raf), a0 = await allCpu(), t0 = await td();
    await page.waitForTimeout(MS);
    const t1 = await td(), a1 = await allCpu();
    const r1 = await page.evaluate(() => ({ raf: window.__probe.raf, ms: window.__tsStage.stats().cpuMs }));
    const sec = MS / 1000;
    return { main: +((t1 - t0) / sec * 100).toFixed(2), all: +((a1 - a0) / sec * 100).toFixed(2), raf: +((r1.raf - r0) / sec).toFixed(1), jsMs: r1.ms };
  }
  await open(page, 'enc=H1&seed=2&speed=1');
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await park(page);
  await idle(page, 30000);
  await page.waitForTimeout(4000);
  const layers = await page.evaluate(() => window.__tsStage.stats().layers);
  c.log('[layers]', JSON.stringify(layers));
  const set = (what, off) => page.evaluate(([what, off]) => {
    const g = window.__tsStage;
    if (what === 'wui') return g.debugWui(off);
    if (what === 'vfx') { g.debugVfx(off); for (const id of ['vfx-under', 'vfx-over']) g.debugLayer(id, off); return; }
    if (what === 'all') { for (const id of g.stats().layers) g.debugLayer(id, off); g.debugWui(off); return; }
    for (const id of what.split('+')) g.debugLayer(id, off);
  }, [what, off]);
  const items = ['wui', 'vfx', 'actors', 'fill2-under+fill-particles+fill2-over', 'intentLines+constBoard', 'all'].filter((x) => x === 'wui' || x === 'vfx' || x === 'all' || x.split('+').some((id) => layers.indexOf(id) >= 0));
  const out = { viewport: page.viewportSize(), seg: MS, layers, items: {} };
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
  for (const it of items) {
    const rs = [];
    for (let r = 0; r < 3; r++) {
      await set(it, false); await page.waitForTimeout(400); const on = await measure();
      await set(it, true); await page.waitForTimeout(400); const off = await measure();
      rs.push({ on, off });
    }
    await set(it, false);
    const row = {
      on: { main: med(rs.map((x) => x.on.main)), all: med(rs.map((x) => x.on.all)), jsMs: med(rs.map((x) => x.on.jsMs)), raf: med(rs.map((x) => x.on.raf)) },
      off: { main: med(rs.map((x) => x.off.main)), all: med(rs.map((x) => x.off.all)), jsMs: med(rs.map((x) => x.off.jsMs)), raf: med(rs.map((x) => x.off.raf)) },
      rounds: rs,
    };
    row.cost = { main: +(row.on.main - row.off.main).toFixed(2), all: +(row.on.all - row.off.all).toFixed(2), jsMs: +(row.on.jsMs - row.off.jsMs).toFixed(3) };
    out.items[it] = row;
    c.log(`[split] ${it}: 全开 主线程 ${row.on.main}% 全进程 ${row.on.all}% JS ${row.on.jsMs}ms rAF ${row.on.raf} | 关掉 ${row.off.main}% / ${row.off.all}% / ${row.off.jsMs}ms / ${row.off.raf} | 这一项 ${row.cost.main} / ${row.cost.all} / ${row.cost.jsMs}`);
  }
  // 省电静帧（参照：舞台只画静帧）
  await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(true)));
  await page.waitForTimeout(1200);
  out.powersave = await measure();
  await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(false)));
  c.log('[split] 省电', JSON.stringify(out.powersave));
  const vp = page.viewportSize();
  fs.writeFileSync(path.join(OUT, `idle_split_${vp.width}x${vp.height}.json`), JSON.stringify(out, null, 1));
  check('拆账跑完', Object.keys(out.items).length >= 3, Object.keys(out.items));
  await checkErrors(page, 'idle_split');
  summary('idle_split');
}
