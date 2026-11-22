/* 诊断：battle_idle_perf D 段（牌堆查看打开、静止）全进程超线的来源（性能岗 2026-11-22，临时诊断场景）。
 * 运行：node tools/run.mjs pile_diag（1280×720）。
 * 用与 D 段相同的手牌与瞄准操作激活页面，分别观察首次打开、重开和关闭后的逐秒 CPU。
 * PILE_CONTROL=1 在对应时间保持牌堆关闭。XQ=audio=0 可复用正式场景的无音频对照。
 * TRACE=1 单独记录全浏览器线程，pile-diag-start 标记本页的 renderer 和本轮操作起点。 */
import fs from 'node:fs';
import path from 'node:path';
import { watchConsole, open, idle, park, clickSel, hoverSel, cardSel, hitSel, uidOf } from './battle_lib.mjs';

export default async function (page, c) {
  watchConsole(page);
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, to: 0, ric: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
    if (W.requestIdleCallback) { const ric = W.requestIdleCallback.bind(W); W.requestIdleCallback = (f, o) => { C.ric++; return ric(f, o); }; }
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const browser = page.context().browser();
  const bcdp = await browser.newBrowserCDPSession();
  const procs = async () => (await bcdp.send('SystemInfo.getProcessInfo')).processInfo;
  const snapshot = () => page.evaluate(() => {
    const audio = window.__audio?.state();
    const music = window.__music?.state();
    return {
      ...window.__probe,
      frames: window.__tsStage?.stats().frames ?? null,
      audioContext: audio?.ctx ?? 'none',
      musicRendering: music?.rendering ?? false,
      musicQueued: music?.queued?.length ?? 0,
      bakeLeft: window.__cardArt?.late?.left ?? null,
    };
  });
  async function measure(ms) {
    const s0 = await snapshot();
    const p0 = await procs(), start = performance.now(), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), p1 = await procs(), seconds = (performance.now() - start) / 1000;
    const s1 = await snapshot();
    const by = {}; let all = 0;
    for (const p of p1) {
      const q = p0.find((x) => x.id === p.id);
      const v = (p.cpuTime - (q ? q.cpuTime : 0)) / seconds * 100;
      all += v;
      if (Math.abs(v) >= 0.05) by[p.type + '#' + p.id + (q ? '' : '(新)')] = +v.toFixed(2);
    }
    const exited = p0.filter(p => !p1.some(q => q.id === p.id)).map(p => p.type + '#' + p.id);
    return {
      main: +((t1 - t0) / seconds * 100).toFixed(2), observedCpu: +all.toFixed(2), exited, by,
      raf: s1.raf - s0.raf, to: s1.to - s0.to, ric: s1.ric - s0.ric,
      frames: s0.frames === null || s1.frames === null ? null : s1.frames - s0.frames,
      audioContext: [s0.audioContext, s1.audioContext], musicRendering: s1.musicRendering,
      musicQueued: s1.musicQueued, bakeLeft: [s0.bakeLeft, s1.bakeLeft],
    };
  }
  // quiet() 在 A、C 计时前都等音频渲染就绪；首次真实点击可能才会启动配乐。
  const audioReady = () => page.evaluate(async () => {
    const start = performance.now();
    do {
      await window.__audio?.idle?.();
      const music = window.__music?.state?.();
      if (!music?.rendering && !music?.queued?.length) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (performance.now() - start < 60000);
    throw new Error('音频队列仍在渲染，无法对齐 D 段前置条件');
  });
  const query = 'enc=H1&seed=2&speed=1&powersave=1' + (process.env.XQ ? '&' + process.env.XQ : '');
  await open(page, query);
  await park(page);
  await audioReady();
  await page.waitForTimeout(10000);
  await hoverSel(page, cardSel('p1', await uidOf(page, 'p1', 'strike')));
  await page.waitForTimeout(3500);
  await clickSel(page, cardSel('p1', await uidOf(page, 'p1', 'starMark')));
  await hoverSel(page, hitSel('e1'), 8);
  await page.waitForTimeout(500);
  await audioReady();
  await page.waitForTimeout(3000);
  if (!(await page.evaluate(() => window.__ts.vm().aim?.target === 'e1'))) throw new Error('未进入 D 段前的瞄准状态');
  await page.keyboard.press('Escape');
  await park(page);
  c.log('[cardArt]', JSON.stringify(await page.evaluate(() => window.__cardArt)));
  // PRE_WAIT=毫秒：打开前先逐秒量这么久（看尖峰是跟着'打开'走，还是跟着浏览器启动后的固定时刻走）；up = node 进程运行秒数（≈ 浏览器启动后 +1 秒）
  for (let k = 0; k < Math.round(Number(process.env.PRE_WAIT || 0) / 1000); k++) { const r = await measure(1000); c.log('[pre +' + k + 's up ' + process.uptime().toFixed(1) + ']', JSON.stringify(r)); }
  const control = process.env.PILE_CONTROL === '1';
  const label = control ? 'closed control' : 'open';
  const traceOn = process.env.TRACE === '1';
  const audioOff = new URLSearchParams(query).get('audio') === '0';
  const traceName = (control ? 'pile_control' : 'pile_diag') + (audioOff ? '_audio0' : '') + '_trace.json';
  const tracePath = path.resolve('work', 'perf', traceName);
  if (traceOn) fs.mkdirSync(path.dirname(tracePath), { recursive: true });
  for (let round = 0; round < 2; round++) {
    if (traceOn && round === 0) {
      await browser.startTracing(undefined, {
        path: tracePath,
        categories: ['-*', 'toplevel', 'cc', 'gpu', 'blink', 'blink.user_timing', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'viz', 'v8', 'audio', 'media'],
      });
      await page.evaluate(() => performance.mark('pile-diag-start'));
    }
    const tOpen = Date.now();
    if (!control) await clickSel(page, '[data-ts="pile"][data-pile="draw"]');
    const info = await page.evaluate(() => {
      const v = document.querySelector('[data-ts="pileView"]');
      const cards = [...v.querySelectorAll('[data-ts="cardView"]')].map(e => ({ id: e.dataset.id, art: e.dataset.art }));
      return { visible: v.getClientRects().length > 0, cards, figureKeys: [...new Set([...v.querySelectorAll('.ts-card-figl')].map(e => e.dataset.k))], bake: window.__cardArt?.late };
    });
    c.log('[' + label + ' #' + round + ']', JSON.stringify(info));
    if (info.visible !== !control || (!control && !info.cards.length)) throw new Error('抽牌堆显示状态或卡片数量异常');
    for (let k = 0; k < (round ? 6 : 8); k++) {
      const r = await measure(1000);
      c.log(`[${label} #${round} +${((Date.now() - tOpen) / 1000).toFixed(1)}s up ${process.uptime().toFixed(1)}]`, JSON.stringify(r));
    }
    if (traceOn && round === 0) { await browser.stopTracing(); c.log('[trace] ' + tracePath); }
    if (!control) await page.keyboard.press('Escape');
    await park(page); await idle(page); await page.waitForTimeout(1500);
    c.log('[closed #' + round + ']', JSON.stringify(await measure(2000)));
  }
}
