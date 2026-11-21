/* 世界层迁 GPU（图形程序 + 技术美术 2026-11-21）：前后对比截图 + 帧耗 + 世界层断言。
 * 运行：W=1600 H=900 node tools/run.mjs battle_wui            （截图 + 断言）
 *       IGPU=1 Q=mid W=1600 H=900 node tools/run.mjs battle_wui（加集显帧耗：世界层 UI 画 / 不画同会话交替 3 轮）
 *       WUI_PHASE=before …                                     （迁移前的基线：只截图 + 量帧耗，不做世界层断言）
 * 截图：work/shots/wui_<phase>_<W>x<H>_{idle,aim,intent,num,trap}.png；帧耗：work/wui/bench_<phase>_<igpu|dgpu>_<W>x<H>_<Q>.json。
 * 断言（after）：world.debugList 里有血条 / 意图牌 / 星痕 / 伏星位 / 状态小标；悬停意图牌（渲染器命中测试 → 鼠标）出浮窗与连线；
 *   跳字进读数批；省电 rAF 0；低画质回退 DOM（data-wui 去掉、DOM 血条可见）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, warn, watchConsole, checkErrors, open, idle, state, park, d2c, hitPoint, hitSel, cardSel, uidOf, worldItems, worldPoint, summary } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const OUT = path.join(ROOT, 'work', 'wui');
fs.mkdirSync(OUT, { recursive: true });
const PHASE = process.env.WUI_PHASE || 'after';
const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${PHASE}_${VW}x${VH}`;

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
  async function measure(ms) {
    const r0 = await page.evaluate(() => window.__probe.raf), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), r1 = await page.evaluate(() => window.__probe.raf);
    return { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), rafPerS: +((r1 - r0) / (ms / 1000)).toFixed(1) };
  }
  const shot = async (name) => { const f = path.join(SHOTS, `wui_${TAG}_${name}.png`); await page.screenshot({ path: f }); c.log('shot', f); };
  const report = { when: new Date().toISOString(), phase: PHASE, viewport: page.viewportSize(), q: process.env.Q || 'auto' };
  const hasWui = () => page.evaluate(() => !!(window.__tsStage && window.__tsStage.world));

  await open(page, 'enc=H1&seed=2&speed=1' + (process.env.Q ? '&quality=' + process.env.Q : ''));
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
  await park(page);
  await idle(page, 30000);
  await page.waitForTimeout(900);
  const gpuW = await hasWui();
  report.gpu = await page.evaluate(() => { const g = window.__tsStage; const gl = g && g.gl, e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; });
  c.log('[wui]', JSON.stringify({ phase: PHASE, gpuWorld: gpuW, gpu: report.gpu }));
  await shot('idle');

  /* ---------- 断言（迁移后） ---------- */
  if (PHASE !== 'before') {
    check(`${TAG} 世界层 UI 挂上（__tsStage.world）`, gpuW);
    const items = await worldItems(page);
    const S = await state(page);
    const alive = S.enemies.filter((e) => e.alive);
    const by = (t) => items.filter((o) => o.type === t && o.visible);
    c.log('[debugList]', JSON.stringify(items.slice(0, 6)));
    check(`${TAG} 血条：2 人 + 存活敌人`, by('hp').length === 2 + alive.length, by('hp').map((o) => o.ref + ':' + o.text));
    check(`${TAG} 血条文字 = 当前血量`, alive.every((e) => by('hp').some((o) => o.ref === e.id && o.text === e.hp + '/' + e.maxHp)), by('hp').map((o) => o.text));
    check(`${TAG} 意图牌 = 有意图的存活敌人`, by('intent').length === alive.filter((e) => e.intent).length, by('intent').map((o) => o.ref + ':' + o.text));
    check(`${TAG} 星痕层数牌 = 存活敌人`, by('marks').length === alive.length, by('marks').map((o) => o.ref + ':' + o.text));
    check(`${TAG} 伏星位 4 个`, items.filter((o) => o.type === 'trap').length === 4, items.filter((o) => o.type === 'trap').map((o) => o.ref + ':' + o.state));
    const dom = await page.evaluate(() => ({ attr: document.getElementById('ts-stage').hasAttribute('data-wui'), op: getComputedStyle(document.querySelector('[data-ts="intent"]')).opacity }));
    check(`${TAG} DOM 版退成不可见代理（#ts-stage[data-wui]，意图牌 opacity 0）`, dom.attr && dom.op === '0', dom);
  }

  /* ---------- 选牌瞄准：聚焦圈 / 合法目标 / 预计扣血 ---------- */
  const S0 = await state(page);
  const e1 = S0.enemies.find((e) => e.alive).id;
  const uid = await uidOf(page, 'p1', 'strike');
  if (uid) {
    await page.evaluate(() => { const g = window.__tsStage; if (g) g.setActive(true); });
    const cp = await hitPoint(page, cardSel('p1', uid));
    if (cp) { await page.mouse.move(cp.x, cp.y, { steps: 4 }); await page.mouse.down(); await page.mouse.up(); }
    await page.waitForTimeout(150);
    const tp = await hitPoint(page, hitSel(e1));
    if (tp) await page.mouse.move(tp.x, tp.y + 20, { steps: 8 });
    await page.waitForTimeout(450);
    if (PHASE !== 'before') {
      const items = await worldItems(page);
      const ring = items.find((o) => o.type === 'ring' && o.ref === e1 && o.visible);
      const hp = items.find((o) => o.type === 'hp' && o.ref === e1);
      check(`${TAG} 瞄准：目标脚下刻环（${ring && ring.state}）`, !!ring && /aim|targeted/.test(ring.state), items.filter((o) => o.type === 'ring').map((o) => o.ref + ':' + o.state));
      check(`${TAG} 瞄准：血条画出预计扣血段`, !!hp && hp.preview > 0, hp);
    }
    await shot('aim');
    await page.keyboard.press('Escape');
    await park(page);
    await page.waitForTimeout(200);
  }

  /* ---------- 悬停意图牌：浮窗 + 连线 ---------- */
  const ip = await worldPoint(page, 'intent', e1);
  if (ip) {
    await page.mouse.move(ip.x, ip.y, { steps: 6 });
    await page.waitForTimeout(400);
    const tip = await page.evaluate(() => { const t = document.querySelector('.ts-hud-tip'); return !!t && getComputedStyle(t).display !== 'none' && getComputedStyle(t).visibility !== 'hidden' && Number(getComputedStyle(t).opacity) > 0; });
    check(`${TAG} 悬停意图牌（${ip.via}）→ 浮窗`, tip, ip);
    if (PHASE !== 'before') {
      const lines = await page.evaluate(() => { const g = window.__tsStage; const L = g && g.stats().layers; return L; });
      const on = await page.evaluate(() => window.__tsStage.world.debugList().find((o) => o.type === 'intent' && o.lit));
      check(`${TAG} 悬停意图牌 → 意图牌亮起（连线显示）`, !!on, lines);
    }
    await shot('intent');
    await park(page);
    await page.waitForTimeout(300);
  } else warn(`${TAG} 找不到意图牌的落点`);

  /* ---------- 出牌：跳字 ---------- */
  if (uid) {
    const holdP = page.evaluate(() => new Promise((res) => {
      const t0 = performance.now();
      const f = () => {
        const g = window.__tsStage;
        let ok = false;
        if (g && g.world) ok = g.world.debugList().some((o) => o.type === 'num' && o.visible && o.alpha > 0.85 && /^\d+$/.test(o.text));
        else ok = [...document.querySelectorAll('.ts-fx-num')].some((e) => getComputedStyle(e).display !== 'none' && Number(getComputedStyle(e).opacity) > 0.85 && /^\d+$/.test(e.textContent.trim()));
        if (ok) { if (g && g.world) g.setActive(false); return res({ t: Math.round(performance.now() - t0) }); }
        if (performance.now() - t0 > 6000) return res({ timeout: true });
        requestAnimationFrame(f);
      };
      f();
    }));
    await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: t }), [uid, e1]);
    const H = await holdP;
    c.log('[num]', JSON.stringify(H));
    check(`${TAG} 出牌后跳字出现`, !H.timeout, H);
    await shot('num');
    await page.evaluate(() => { const g = window.__tsStage; if (g) g.setActive(true); });
    await idle(page, 20000);
  }

  /* ---------- 伏星：盖一张 ---------- */
  const g1 = await uidOf(page, 'p1', 'guardStar');
  if (g1) {
    await page.evaluate((u) => window.__ts.dispatch({ type: 'setTrap', pid: 'p1', uid: u, owner: 'p1' }), g1);
    await idle(page, 20000);
    await page.waitForTimeout(400);
    if (PHASE !== 'before') {
      const t = (await worldItems(page)).find((o) => o.type === 'trap' && o.ref === 'p1#t0');
      check(`${TAG} 伏星立牌：p1#t0 盖着（${t && t.state} / ${t && t.text}）`, !!t && t.state === 'down' && t.visible, t);
    }
  }
  await park(page);
  await page.waitForTimeout(500);
  await shot('trap');

  /* ---------- 待机 / 省电（迁移后断言：世界层不加常驻循环）---------- */
  await page.waitForTimeout(800);
  report.idle = await measure(3000);
  if (PHASE !== 'before') {
    await page.evaluate(() => { const m = document.querySelector('[data-ts]'); void m; window.__ts && 0; });
    await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(true)));
    await page.waitForTimeout(1200);
    report.powersave = await measure(2500);
    check(`${TAG} 省电：rAF 0`, report.powersave.rafPerS === 0, report.powersave);
    await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(false)));
    await page.waitForTimeout(600);
  }
  // 同会话 A/B：世界层 UI 整个关掉（不画、不推进）vs 开着，各 3 秒交替两轮（主线程占用 + rAF）
  if (PHASE !== 'before') {
    const ab = [];
    for (let r = 0; r < 2; r++) {
      await page.evaluate(() => window.__tsStage.debugWui(true)); await page.waitForTimeout(500); const off = await measure(3000);
      await page.evaluate(() => window.__tsStage.debugWui(false)); await page.waitForTimeout(500); const on = await measure(3000);
      ab.push({ off, on });
    }
    report.idleAB = ab;
    const dOn = ab.map((x) => x.on.cpu - x.off.cpu);
    check(`${TAG} 待机：世界层 UI 不加常驻循环（rAF 不变）、主线程增量 < 0.5 个百分点`, ab.every((x) => Math.abs(x.on.rafPerS - x.off.rafPerS) <= 2) && Math.min(...dOn) < 0.5, ab);
  }
  c.log('[idle]', JSON.stringify(report));

  /* ---------- 帧耗：背靠背 30 帧（热机 3 次后 5 次中位）；世界层画 / 不画同会话交替 ---------- */
  const bench = await page.evaluate(() => {
    const g = window.__tsStage;
    if (!g) return null;
    const med = () => { const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; };
    g.bench(30); g.bench(30); g.bench(30);
    const out = { base: med(), rounds: [] };
    if (g.debugWui) {
      for (let r = 0; r < 3; r++) { g.debugWui(true); const off = med(); g.debugWui(false); const on = med(); out.rounds.push({ off, on }); }
      const offs = out.rounds.map((x) => x.off).sort((a, b) => a - b), ons = out.rounds.map((x) => x.on).sort((a, b) => a - b);
      out.off = offs[1]; out.on = ons[1]; out.delta = +(out.on - out.off).toFixed(3);
    }
    return out;
  });
  report.bench = bench;
  c.log('[bench]', JSON.stringify(bench));
  if (bench && bench.delta != null && process.env.IGPU) check(`${TAG} 集显：世界层 UI 增量 ≤ 0.5 ms、整帧 ≤ 6 ms（${process.env.Q || 'auto'}）`, bench.delta <= 0.5 && bench.on <= 6, bench);

  /* ---------- 低画质回退 DOM ---------- */
  if (PHASE !== 'before') {
    await page.evaluate(() => window.__tsStage.setQuality('low'));
    await page.waitForTimeout(400);
    const fb = await page.evaluate(() => ({ attr: document.getElementById('ts-stage').hasAttribute('data-wui'), op: getComputedStyle(document.querySelector('[data-ts="hp"]')).opacity, n: window.__tsStage.world.debugList().filter((o) => o.visible).length }));
    check(`${TAG} 低画质 → 回退 DOM 版（data-wui 去掉、DOM 血条可见、世界层不画）`, !fb.attr && fb.op === '1' && fb.n === 0, fb);
    await shot('low');
    await page.evaluate(() => window.__tsStage.setQuality('high'));
    await page.waitForTimeout(400);
    const back = await page.evaluate(() => document.getElementById('ts-stage').hasAttribute('data-wui'));
    check(`${TAG} 画质切回 high → 世界层 UI 回来`, back);
    await page.evaluate(() => { try { localStorage.removeItem('ts.render.quality'); } catch (e) { /* */ } });
  }
  const file = path.join(OUT, `bench_${PHASE}_${process.env.IGPU ? 'igpu' : 'dgpu'}_${VW}x${VH}_${process.env.Q || 'auto'}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  c.log('report', file);
  await checkErrors(page, TAG);
  summary('battle_wui ' + TAG);
}
