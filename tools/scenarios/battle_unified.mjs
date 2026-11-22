/* 统一渲染 v1 · 战斗场景验收（图形程序 / 技术美术 2026-11-20）
 * 运行：node tools/run.mjs battle_unified        （IGPU=1 走集显；BENCH_ONLY=1 只量背靠背帧耗）
 * 产出：work/shots/unified_D.png（D 档默认战斗）、unified_light.png（出招点光瞬间）、unified_hit.png（受击）、unified_warp_22 / 26 / 30.png（跃迁三个时刻）、unified_warp.png（真实流程跃迁中间帧）；
 *       work/unified_render/game_quant.json（人物头部 ROI 明度 / 饱和度：A 现状 vs D 统一渲染）、game_perf.json（待机 CPU、每帧耗时、省电、隐藏）。
 * 判定：
 *   - 全局舞台在、场景 = battle、演员托管在舞台上、没有运行错误；
 *   - 人物（两名主角）头部饱和度 ≥ A 档的 90%；头部 L* 与背后背景差：后排 ≥ 15、前排 ≥ 10；
 *   - 默认待机 rAF ≈ 30/s 以内、主线程 ≤ 3%、全进程 ≤ 15% 单核；省电 rAF 0；模拟隐藏 rAF 0；
 *   - 点光：出招时舞台有亮着的点光；受击时目标闪白；跃迁中间帧画出来（不报错）；
 *   - 网络：整个场景没有请求 assets/backgrounds/ 或 assets/maps/act1.webp（生图背景，战斗视觉岗 2026-11-21）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, checkMidFrameBudget, warn, watchConsole, checkErrors, open, idle, state, park, d2c } from './battle_lib.mjs';
import { probe } from '../render_probe.mjs';
import { readPng } from '../png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const OUT = path.join(ROOT, 'work', 'unified_render');
fs.mkdirSync(OUT, { recursive: true });
const TAG = 'U';

export default async function (page, c) {
  const con = watchConsole(page);
  void con;
  // 战斗视觉岗 2026-11-21：运行时任何路径都不许再请求生图背景（assets/backgrounds/ 的 L0 / L1、assets/maps/act1.webp 生图地表）——整个场景（含 ?render=legacy 一段）盯着网络
  const aiReq = [];
  const AI_BG = /\/assets\/backgrounds\/|\/backgrounds\/|\/assets\/maps\/act1\.webp/;
  page.on('request', (r) => { if (AI_BG.test(r.url())) aiReq.push(r.url()); });
  aiReq.push(...(await page.evaluate((src) => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => new RegExp(src).test(u)), AI_BG.source)));
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0 });
    const raf = W.requestAnimationFrame.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  let bcdp = null;
  try { bcdp = await page.context().browser().newBrowserCDPSession(); } catch (e) { warn('拿不到浏览器级 CDP，跳过全进程 CPU'); }
  const allCpu = async () => (bcdp ? (await bcdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((a, p) => a + p.cpuTime, 0) : 0);
  async function measure(ms) {
    const r0 = await page.evaluate(() => window.__probe.raf), a0 = await allCpu(), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), a1 = await allCpu(), r1 = await page.evaluate(() => window.__probe.raf);
    const st = await page.evaluate(() => (window.__tsStage ? window.__tsStage.stats() : null));
    return { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), all: +(((a1 - a0) / (ms / 1000)) * 100).toFixed(2), rafPerS: +((r1 - r0) / (ms / 1000)).toFixed(1), stage: st };
  }
  const loaded = () => page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).then(() => true, () => false);
  const stageReady = () => page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).then(() => true, () => false);
  const perf = { when: new Date().toISOString(), viewport: page.viewportSize(), gpu: null };

  /* ---------- BENCH_ONLY：只量背靠背帧耗（集显用） ---------- */
  if (process.env.BENCH_ONLY) {
    await open(page, 'enc=H1&seed=2&speed=1' + (process.env.Q ? '&quality=' + process.env.Q : ''));
    if (!await loaded() || !await stageReady()) throw new Error('底座采样前演员或舞台尚未就绪');
    await page.waitForTimeout(1500);
    const b = await page.evaluate(() => { const g = window.__tsStage; g.bench(30); const warm2 = g.bench(30); g.bench(30); const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y);   // 集显首几次在升频：旧口径（第 2 次）偏高且抖，改报热机后 5 次中位数，旧口径留作 warm2
      return { ms: a[2], warm2, runs: a, stats: g.stats(), gpu: (() => { const gl = g.gl, e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })() }; });
    c.log('[bench]', JSON.stringify(b));
    const vp = page.viewportSize();
    checkMidFrameBudget({ gpu: b.gpu, quality: b.stats.quality, viewport: vp }, { 'H1 战斗底座': b.ms }, 4.8);
    fs.writeFileSync(path.join(OUT, `game_bench_${process.env.IGPU ? 'igpu' : 'dgpu'}_${vp.width}x${vp.height}_${process.env.Q || 'auto'}.json`), JSON.stringify(b, null, 1));
    return;
  }

  /* ---------- ① 默认战斗（D 档 = 统一渲染）：舞台、场景、演员托管 ---------- */
  await open(page, 'enc=H1&seed=2&speed=1');
  check(`${TAG} 骨骼演员加载完`, await loaded());
  check(`${TAG} 全局舞台着色器就绪`, await stageReady());
  await park(page);
  await idle(page);
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    const g = window.__tsStage, r = globalThis.__tsActorRenderer;
    const gl = g && g.gl, e = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return {
      stage: g ? g.stats() : null, hosted: r ? r.hosted : null, actors: r ? r.actors.length : 0,
      gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '',
      appAttr: document.getElementById('app').getAttribute('data-gstage'),
      l0vis: getComputedStyle(document.querySelector('.ts-l0')).visibility,
      errors: window.__errors.slice(0, 5),
    };
  });
  perf.gpu = info.gpu;
  c.log('[stage]', JSON.stringify(info));
  check(`${TAG} 场景 = battle，#app[data-gstage=battle]`, info.stage && info.stage.scene === 'battle' && info.appAttr === 'battle', info.stage && info.stage.scene);
  check(`${TAG} 演员托管在全局舞台上（演员层已挂）`, info.hosted === true && info.stage.layers.indexOf('actors') >= 0, info.stage && info.stage.layers);
  check(`${TAG} DOM 背景层让出（L0 visibility hidden）`, info.l0vis === 'hidden', info.l0vis);
  check(`${TAG} 没有运行错误`, info.errors.length === 0, info.errors);
  await page.screenshot({ path: path.join(SHOTS, 'unified_D.png') });
  c.log('shot', path.join(SHOTS, 'unified_D.png'));

  /* ---------- ② 性能：默认待机（D）→ 背靠背帧耗 → 省电 → 模拟隐藏 ---------- */
  await page.waitForTimeout(2000);
  const D1 = await measure(5000), D2 = await measure(5000);
  const dIdle = { cpu: Math.min(D1.cpu, D2.cpu), all: Math.min(D1.all, D2.all), rafPerS: [D1.rafPerS, D2.rafPerS], cpuMsPerFrame: D2.stage && D2.stage.cpuMs, fps: D2.stage && D2.stage.fps, canvas: D2.stage && D2.stage.canvas, quality: D2.stage && D2.stage.quality };
  c.log('[D 默认待机]', JSON.stringify(dIdle));
  perf.idleD = dIdle;
  check(`${TAG} 默认待机：主线程 ≤ 3%`, dIdle.cpu <= 3, dIdle.cpu);
  if (bcdp) check(`${TAG} 默认待机：全进程 ≤ 15% 单核`, dIdle.all <= 15, dIdle.all);
  check(`${TAG} 默认待机：≤ 30fps（rAF ≤ 34/s）且在动`, D2.rafPerS > 5 && D2.rafPerS <= 34, dIdle.rafPerS);
  perf.benchD = await page.evaluate(() => { const g = window.__tsStage; g.bench(30); return g.bench(30); });
  c.log('[D 背靠背 30 帧] ms/帧', perf.benchD);
  // 省电（同页切）：只画静帧
  await page.evaluate(() => window.__ts && import('/src/render/power.js').then((m) => m.setPowerSave(true)));
  await page.waitForTimeout(1500);
  const PS = await measure(3000);
  perf.powersave = PS;
  c.log('[省电]', JSON.stringify(PS));
  check(`${TAG} 省电：rAF 0`, PS.rafPerS === 0, PS.rafPerS);
  await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(false)));
  await page.waitForTimeout(800);
  // 模拟隐藏（无头里做不出真隐藏，性能工程/坑.md #42）
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  const HID = await measure(2000);
  perf.hidden = HID;
  check(`${TAG} 模拟隐藏：rAF 0`, HID.rafPerS === 0, HID.rafPerS);
  await page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(800);
  const back = await page.evaluate(() => window.__tsStage.stats());
  check(`${TAG} 恢复可见后循环回来`, back.running, back);

  /* ---------- ③ 出招点光瞬间：露缇亚星落斩打 e1，点光到峰值时定格 ---------- */
  const holdOnLight = (minLv) => page.evaluate((minLv) => new Promise((res) => {
    const g = window.__tsStage, t0 = performance.now();
    let seen = -1, peak = 0;
    const f = () => {
      let lv = 0; for (let i = 0; i < 4; i++) lv = Math.max(lv, g.lights.pos[i * 4 + 3]);
      if (lv > peak) peak = lv;
      const fr = g.stats().frames;
      if (seen < 0 && lv >= minLv) seen = fr;
      if (seen >= 0 && fr > seen) { g.setActive(false); return res({ lv: +lv.toFixed(2), peak: +peak.toFixed(2), frames: fr }); }
      if (performance.now() - t0 > 9000) return res(null);
      requestAnimationFrame(f);
    };
    f();
  }), minLv);
  const S0 = await state(page);
  const card = S0.players.p1.hand.find((h) => h.id === 'starMark' || h.id === 'strike');
  const foe = S0.enemies.find((e) => e.alive);
  // 普通攻击牌自己不追加点光（vfx_recipes TIER.common.lights = 0），亮的是导演 1 档命中光 k 0.8：起亮 30 ms、按 (1 − u)² 衰减，
  // ≥ 0.7 只有约 20 ms，无头 rAF 16–31 ms 一帧会时有时无（特效美术 2026-11-22 核实）→ 按采样峰值 ≥ 0.5（约 50 ms 窗口）判
  const lightP = holdOnLight(0.5);
  await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: t }), [card.uid, foe.id]);
  const L1 = await lightP;
  check(`${TAG} 出招：命中点光亮起（导演 1 档 k 0.8，采样峰值 ≥ 0.5）`, !!L1 && L1.peak >= 0.5, L1);
  await page.screenshot({ path: path.join(SHOTS, 'unified_light.png') });
  c.log('shot', path.join(SHOTS, 'unified_light.png'));
  await page.evaluate(() => window.__tsStage.setActive(true));
  await idle(page);

  /* ---------- ④ 受击：结束回合，敌人打到主角时（点光峰值 + 闪白）定格 ---------- */
  const hitP = page.evaluate(() => new Promise((res) => {
    const g = window.__tsStage, R = globalThis.__tsActorRenderer, t0 = performance.now();
    const f = () => {
      const hero = R.actors.find((a) => (a.ref === 'p1' || a.ref === 'p2') && a.action === 'hit');
      if (hero) {
        const S = hero._dbg.S;
        if (S.flT >= 0 || S.oFlash > 0.2) { g.setActive(false); return res({ ref: hero.ref, flash: S.oFlash, lights: g.stats().lights }); }
      }
      if (performance.now() - t0 > 15000) return res(null);
      requestAnimationFrame(f);
    };
    f();
  }));
  await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); });
  await page.waitForTimeout(150);
  await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); });
  const H1 = await hitP;
  if (H1) {
    await page.screenshot({ path: path.join(SHOTS, 'unified_hit.png') });
    c.log('shot', path.join(SHOTS, 'unified_hit.png'), JSON.stringify(H1));
  }
  check(`${TAG} 受击：主角被打中时闪白 / 点光`, !!H1, H1);
  await page.evaluate(() => window.__tsStage.setActive(true));
  await idle(page, 30000);
  await checkErrors(page, `${TAG} 出招与受击`);

  /* ---------- ⑤ 跃迁中间帧（舞台当前画面快照 → 战斗；与局内 battle_bridge 同一接口；战斗视觉岗 2026-11-21：不再用 assets/maps/act1.webp 生图地表）
   * 三个时刻（0.22 洞口刚撕开 / 0.26 / 0.3 快照收尽）各截一张。快照始终铺满全屏、没有矩形边由着色器保证（mapLayer 采样点只往节点收）；这里查进度与无报错，画面看截图。 ---------- */
  for (const wv of [0.22, 0.26, 0.3]) {
    const warpInfo = await page.evaluate(async (wv) => {
      const g = window.__tsStage;
      g.setActive(true);
      g.setScene('astro', { act: 1 }); await new Promise((r) => setTimeout(r, 400));   // 起点 = 地图 A 的程序星球地表（同局内）
      // 回放旧接口参数。场景末尾的网络断言会捕获任一旧资源请求。
      g.setParams({ winTex: '/assets/backgrounds/act1_L0.png' });
      g.setScene('battle', { act: 1 }, { transition: 'warp', dur: 1.8, from: { src: '/assets/maps/act1.webp', gate: { x: 520, y: 430 } } });
      for (let i = 0; i < 100 && !(g.stats().warp < 1); i++) await new Promise((r) => setTimeout(r, 30));
      g.setActive(false);
      return g.debug({ warp: wv });
    }, wv);
    c.log('[warp]', wv, JSON.stringify({ warp: warpInfo.warp, scene: warpInfo.scene }));
    await page.screenshot({ path: path.join(SHOTS, `unified_warp_${Math.round(wv * 100)}.png`) });
    c.log('shot', path.join(SHOTS, `unified_warp_${Math.round(wv * 100)}.png`));
    check(`${TAG} 跃迁 ${wv}：快照起跃迁、中间帧画出`, warpInfo && warpInfo.warp > 0 && warpInfo.warp < 1, warpInfo && warpInfo.warp);
  }
  await page.evaluate(() => { const g = window.__tsStage; g.debug({ warp: 1 }); g.setActive(true); });
  await checkErrors(page, `${TAG} 跃迁`);

  /* ---------- ⑤a 真实流程的跃迁：主菜单 → 开局 → 地图点节点 → 战斗（battle_bridge 交给舞台），中段定格截图 ---------- */
  {
    await open(page, '', { noIdle: true });
    await page.evaluate(() => window.__run.newRun({ p1: 'lutia', p2: 'gunner' }, 1));
    await page.waitForFunction(() => window.__run.screen() === 'box', null, { timeout: 8000 }).catch(() => {});
    for (const sel of ['[data-act="boxGive"][data-arg="p1:0"]', '[data-act="boxGive"][data-arg="p2:1"]', '[data-act="boxTake"]']) {
      const q = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
      if (q) { await page.mouse.click(q.x, q.y); await page.waitForTimeout(150); }
    }
    const onMap = await page.waitForFunction(() => window.__run.screen() === 'map', null, { timeout: 8000 }).then(() => true, () => false);
    // 地图 A（页面落地 v1）：开局进来是星图总览，先"开始推进"回推进视图；跃迁从星图的当前画面快照起
    if (onMap && await page.evaluate(() => !!document.querySelector('.sm-map.is-plan'))) {
      const g0 = await page.evaluate(() => { const e = document.querySelector('[data-ts="mapGo"]'); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.click(g0.x, g0.y); await page.waitForTimeout(1000);
    }
    const node = onMap ? await page.evaluate(() => { const e = document.querySelector('#rn-nodes .sn.is-reach .hit'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }) : null;
    if (node) {
      const samp = page.evaluate(() => new Promise((res) => {
        const ws = [], t0 = performance.now();
        const f = () => {
          const g = window.__tsStage, w = g ? g.stats().warp : 1;
          ws.push(+(+w).toFixed(2));
          if (g && w >= 0.4 && w < 1 && !window.__warpShot) { window.__warpShot = true; g.setActive(false); return res({ ws, held: true }); }
          if (performance.now() - t0 > 6000) return res({ ws, held: false });
          setTimeout(f, 50);
        };
        f();
      }));
      await page.mouse.click(node.x, node.y);
      const W = await samp;
      c.log('[跃迁·真实流程]', JSON.stringify({ held: W.held, first: W.ws.slice(0, 6), last: W.ws.slice(-3), n: W.ws.length }));
      if (W.held) { await page.screenshot({ path: path.join(SHOTS, 'unified_warp.png') }); c.log('shot', path.join(SHOTS, 'unified_warp.png'), '（真实流程）'); }
      await page.evaluate(() => window.__tsStage && window.__tsStage.setActive(true));
      check(`${TAG} 地图点节点进战斗：放了跃迁（进度从 < 0.3 走到 ≥ 0.4）`, W.held && Math.min(...W.ws) < 0.3, { held: W.held, ws: W.ws.slice(0, 12) });
      const end = await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().warp === 1 && window.__tsStage.scene === 'battle', null, { timeout: 6000 }).then(() => true, () => false);
      check(`${TAG} 跃迁结束停在战斗场景`, end);
      await checkErrors(page, `${TAG} 真实流程跃迁`);
    } else warn(`${TAG} 没走到地图节点（跳过真实流程跃迁）`, { onMap });
  }

  /* ---------- ⑤b 场景过渡（全局舞台接口）：battle → fold（淡出平台）→ battle ---------- */
  const fold = await page.evaluate(async () => {
    const g = window.__tsStage, w = (ms) => new Promise((r) => setTimeout(r, ms));
    g.setScene('fold', {}, { transition: 'fade', dur: 0.3 }); await w(150);
    const mid = g.params.platA; await w(400);
    const f = { scene: g.scene, platA: g.params.platA, attr: document.getElementById('app').getAttribute('data-gstage') };
    g.setScene('battle', {}, { transition: 'fade', dur: 0.3 }); await w(500);
    return { mid, fold: f, back: { scene: g.scene, platA: g.params.platA } };
  });
  c.log('[fold]', JSON.stringify(fold));
  check(`${TAG} 场景过渡：battle → fold 平台淡出、再回 battle`, fold.mid > 0.02 && fold.mid < 0.98 && fold.fold.scene === 'fold' && fold.fold.platA < 0.02 && fold.back.scene === 'battle' && fold.back.platA > 0.98, fold);

  /* ---------- ⑥ 人物明度 / 饱和度：A（现状 ?render=legacy）vs D（统一渲染），都用省电静帧 ---------- */
  const rois = () => page.evaluate(() => {
    const R = globalThis.__tsActorRenderer, st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    const h = { x: 0, y: 0 }, cc = { x: 0, y: 0 }, out = [];
    for (const a of R.actors) {
      if (!a.getAnchor('head', h) || !a.getAnchor('chest', cc)) continue;
      const L = a._look, cx = h.x + (cc.x - h.x) * 0.3, cy = h.y + (cc.y - h.y) * 0.3;
      out.push({ ref: a.ref, id: a.id, row: L.y < 560 ? 'back' : 'front', cx: st.x + cx * k, cy: st.y + cy * k, r: 0.13 * L.figH * L.s * k });
    }
    return out;
  });
  const quant = {};
  for (const mode of ['A', 'D']) {
    await open(page, 'enc=H1&seed=2&speed=1&powersave=1' + (mode === 'A' ? '&render=legacy' : ''));
    await loaded(); if (mode === 'D') await stageReady();
    await park(page); await idle(page); await page.waitForTimeout(900);
    const R = await rois();
    const fWith = path.join(OUT, `q_${mode}_with.png`), fBg = path.join(OUT, `q_${mode}_bg.png`);
    await page.screenshot({ path: fWith });
    if (mode === 'A') await page.evaluate(() => { document.querySelector('canvas.ts-stg-actors').style.visibility = 'hidden'; });
    else await page.evaluate(() => window.__tsStage.debug({ layers: false }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: fBg });
    if (mode === 'D') await page.evaluate(() => window.__tsStage.debug({ layers: true }));
    quant[mode] = probe(readPng(fWith), readPng(fBg), R);
    c.log(`[头部 ${mode}]`, JSON.stringify(quant[mode]));
  }
  const rows = [];
  for (const d of quant.D) {
    const a = quant.A.find((x) => x.ref === d.ref);
    if (!a || d.L == null || a.L == null) continue;
    rows.push({ ref: d.ref, row: d.row, L_A: a.L, L_D: d.L, C_A: a.C, C_D: d.C, S_A: a.S, S_D: d.S, satRatio: +(d.S / a.S).toFixed(3), chromaRatio: +(d.C / a.C).toFixed(3), dL_A: a.dL, dL_D: d.dL, bg_D: d.Lbg });
  }
  fs.writeFileSync(path.join(OUT, 'game_quant.json'), JSON.stringify({ when: perf.when, rows, A: quant.A, D: quant.D }, null, 1));
  for (const r of rows.filter((x) => x.ref === 'p1' || x.ref === 'p2')) {
    const need = r.row === 'back' ? 15 : 10;
    check(`${TAG} ${r.ref}（${r.row === 'back' ? '后排' : '前排'}）头部饱和度 D / A ≥ 0.90`, r.satRatio >= 0.9, r);
    check(`${TAG} ${r.ref}（${r.row === 'back' ? '后排' : '前排'}）头部 L* 与背景差 ≥ ${need}`, r.dL_D >= need, { L: r.L_D, bg: r.bg_D, dL: r.dL_D });
  }
  for (const r of rows.filter((x) => x.ref !== 'p1' && x.ref !== 'p2')) if (r.satRatio < 0.9) warn(`${TAG} 敌人 ${r.ref} 头部饱和度 D / A = ${r.satRatio}（只记录）`);

  /* ---------- ⑦ A 档默认待机（同会话对照） ---------- */
  await open(page, 'enc=H1&seed=2&speed=1&render=legacy');
  await loaded(); await park(page); await idle(page); await page.waitForTimeout(2500);
  const A1 = await measure(5000), A2 = await measure(5000);
  perf.idleA = { cpu: Math.min(A1.cpu, A2.cpu), all: Math.min(A1.all, A2.all), rafPerS: [A1.rafPerS, A2.rafPerS] };
  c.log('[A 默认待机]', JSON.stringify(perf.idleA));
  try { perf.prototype = JSON.parse(fs.readFileSync(path.join(OUT, 'perf.json'), 'utf8')); } catch (e) { /* 小样数据缺 */ }
  fs.writeFileSync(path.join(OUT, 'game_perf.json'), JSON.stringify(perf, null, 1));
  await checkErrors(page, `${TAG} 收尾`);
  check(`${TAG} 网络：整个场景（统一渲染 + 跃迁 + 真实流程 + ?render=legacy）没有请求 backgrounds/ 或 maps/act1.webp 生图背景`, aiReq.length === 0, aiReq.slice(0, 5));
  void d2c;
}
