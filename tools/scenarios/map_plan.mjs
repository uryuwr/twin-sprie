/* 地图 A · 路线规划 + 主页② 星盘仪（页面落地 v1，美术策划 2026-11-21）
 * 运行：node tools/run.mjs map_plan（默认 1280×720）；W=1600 H=900 node tools/run.mjs map_plan
 * 路线（真鼠标；结果从 window.__run / window.__tsStage 核对）：
 *   A 主页：全局舞台在画 home 场景；四个菜单项都在、悬停转照准规（ali-r 的 transform 变）；无存档"继续旅程"点了说原因；待机主线程
 *   B 开一局（__run.newRun 跳过选角）→ 收下物资 → 地图：开局自动在星图总览；舞台 astro 场景、第一幕；六个推荐芯片带摘要；点"精英多"→ 推荐星丝；
 *     "采用推荐"→ 1P 计划 = 推荐路线、存档里有 run.plans；切到 2P 手动钉一颗星（点一下钉浮签、再点钉进计划）→ 2P 计划非空；两条计划有共有段时出现交织
 *   C "开始推进"→ 推进视图（远层淡星无图标）；待机 0 rAF；拖动卷动；点可达节点 → 两枚投票针 → 跃迁进战斗（舞台 battle、跃迁进行中）
 *   D 第二 / 三 / 终幕地表（?act= 预览）各截一张；地图静止时 CPU 回到 0
 * 截图：work/shots/map_plan_*.png */
import { check, warn, summary, watchConsole, checkErrors, clickSel, hoverSel, hitPoint } from './battle_lib.mjs';

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
const stage = (page) => page.evaluate(() => { const g = window.__tsStage; return g ? { scene: g.scene, act: g.params.act, warping: g.warping, stats: g.stats() } : null; });
async function waitScreen(page, name, ms = 15000) { try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; } }

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); });
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, to: 0, iv: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W), si = W.setInterval.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
    W.setInterval = (f, ms, ...a) => { C.iv++; return si(f, ms, ...a); };
  });
  // 主页人物 v2：从首帧起盯着——主页上任何时刻都不许出现静态立绘 / Q 版图（只认骨骼演员）
  await page.addInitScript(() => {
    const W = window; W.__homeStatic = []; W.__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) W.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* 不支持 */ }
    // 就绪时刻：在 __ready 上挂 setter（同 audio_lt.mjs），页面置 true 的那一刻记下 __readyAt（原来没人设 → 0，把就绪前的长任务也算进来了）
    let rdy = false;
    Object.defineProperty(W, '__ready', { configurable: true, get: () => rdy, set: (v) => { rdy = v; if (v && !W.__readyAt) W.__readyAt = Math.round(performance.now()); } });
    const look = () => { for (const im of document.querySelectorAll('.hv-page img, img[src*="_sd"], img[src*="assets/ui/home"]')) W.__homeStatic.push(im.getAttribute('src')); };
    const go = () => { look(); new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true }); };
    if (document.documentElement) go(); else document.addEventListener('DOMContentLoaded', go);
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  async function cpu(ms = 2500) {
    const p0 = await page.evaluate(() => ({ ...window.__probe })); const t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(); const p1 = await page.evaluate(() => ({ ...window.__probe }));
    return { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), raf: p1.raf - p0.raf, timers: p1.to - p0.to + p1.iv - p0.iv };
  }
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  c.log('就绪时刻 __readyAt', await page.evaluate(() => window.__readyAt || 0), 'ms');

  /* A 主页 */
  check('启动进主菜单', (await scr(page)) === 'title');
  await page.waitForTimeout(1600);
  let S = await stage(page);
  check('全局舞台在画主页场景（home）', S && S.scene === 'home', S && S.scene);
  // 主页人物 v2：骨骼演员就绪 → 两位站在台面上；就绪前没有任何静态立绘；部件不脱节（锚点距离稳定）
  const castReady = await page.waitForFunction(() => { const r = globalThis.__tsActorRenderer, HL = window.__homeLayout; if (!r || !HL || !HL.ready) return false; return r.actors.filter((a) => /^home_/.test(a.ref) && a._visible()).length === 2; }, null, { timeout: 15000 }).then(() => true, () => false);   // ready = 排版量完、上台补间结束
  check('主页：两位骨骼演员上台（home_p1 / home_p2）', castReady);
  check('主页：首帧到演员就绪之间没有渲染静态立绘', await page.evaluate(() => window.__homeStatic.length === 0), await page.evaluate(() => window.__homeStatic.slice(0, 3)));
  const joints = [];
  for (let i = 0; i < 6; i++) {
    joints.push(await page.evaluate(() => globalThis.__tsActorRenderer.actors.filter((a) => /^home_/.test(a.ref)).map((a) => {
      const P = {}; for (const n of ['foot', 'chest', 'head']) { const o = { x: 0, y: 0 }; P[n] = a.getAnchor(n, o) ? [o.x, o.y] : null; }
      const d = (u, v) => (u && v ? Math.hypot(u[0] - v[0], u[1] - v[1]) : NaN);
      return { ref: a.ref, footY: P.foot && P.foot[1], fc: d(P.foot, P.chest), ch: d(P.chest, P.head) };
    })));
    await page.waitForTimeout(330);
  }
  const jr = ['home_p1', 'home_p2'].map((ref) => {
    const L = joints.map((f) => f.find((x) => x.ref === ref)).filter(Boolean), med = (k) => { const v = L.map((x) => x[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const fc = med('fc'), ch = med('ch'), fy = med('footY');
    return { ref, n: L.length, fc: Math.round(fc), ch: Math.round(ch), fcDev: Math.max(...L.map((x) => Math.abs(x.fc - fc) / fc)), chDev: Math.max(...L.map((x) => Math.abs(x.ch - ch) / ch)), footDrift: Math.max(...L.map((x) => Math.abs(x.footY - fy))) };
  });
  check('主页演员部件不脱节：6 帧里 脚—胸 / 胸—头 关节距离偏差 ≤ 12%，脚底不漂（≤ 4px）', jr.every((x) => x.n === 6 && x.fcDev <= 0.12 && x.chDev <= 0.12 && x.footDrift <= 4), jr);
  const feet = await page.evaluate(() => { const g = window.__tsStage; const st = g.params.stand, f = g.params.feet; return { st, f, r: globalThis.__tsActorRenderer.actors.filter((a) => /^home_/.test(a.ref)).map((a) => { const o = { x: 0, y: 0 }; a.getAnchor('foot', o); return [Math.round(o.x), Math.round(o.y)]; }) }; });
  check('主页：两位脚底落在织星台顶面内、接触阴影对准脚底（≤ 6px）', feet.st && feet.r.every(([x, y], i) => Math.hypot((x - feet.st[0]) / feet.st[2], (y - feet.st[1]) / feet.st[3]) < 0.95 && Math.hypot(x - feet.f[i * 2], y - feet.f[i * 2 + 1]) <= 6), feet);
  // 星盘仪不裁人物：枪口点不在星盘仪圆内；两人实际不透明剪影（逐行左右端，含枪 / 剑 / 马尾，由舞台读 scratch 的 α，6 帧）离星盘仪外圈 ≥ 24px（取整容差 1）；排版空隙 ≥ 24px
  //（2026-11-21 程序演员岗：主页排版改按剪影 HOME_GAP_MODE 'shape'，断言同口径；包围盒的空角不算）
  const dg = [];
  for (let i = 0; i < 6; i++) {
    dg.push(await page.evaluate(() => new Promise((res) => {
      const g = window.__tsStage, r = globalThis.__tsActorRenderer, V = r.view, HL = window.__homeLayout, d = HL && HL.dial, o = { x: 0, y: 0 };
      if (!d || !g.measureActor) { res(null); return; }
      const hs = r.actors.filter((x) => /^home_/.test(x.ref)), out = {};
      let left = hs.length;
      const fin = () => {
        let gap = Infinity;
        for (const a of hs) { const R = out[a.ref]; if (!R) continue; for (const [y, a0, a1] of R) { const yy = y / V.pk + V.ry, x0 = a0 / V.pk + V.rx, x1 = a1 / V.pk + V.rx, cx = Math.max(x0, Math.min(d.x, x1)); gap = Math.min(gap, Math.hypot(d.x - cx, d.y - yy) - d.r); } }
        const p2 = hs.find((a) => a.ref === 'home_p2'), mz = p2 && p2.getAnchor('muzzle', o) ? Math.hypot(d.x - o.x, d.y - o.y) - d.r : null;
        res({ gap: Math.round(gap), mz: mz == null ? null : Math.round(mz), planned: Math.round(HL.gap), L: HL.L, n: Object.values(out).filter(Boolean).length });
      };
      for (const a of hs) g.measureActor(a, (b, R) => { out[a.ref] = b && R && R.length ? R : null; if (--left === 0) fin(); });
      setTimeout(() => { if (left > 0) { left = -1; fin(); } }, 1500);
    })));
    await page.waitForTimeout(250);
  }
  check('主页：枪口点不在星盘仪圆内、两人实际剪影离星盘仪外圈 ≥ 24px（6 帧）；排版空隙 ≥ 24px', dg.every((x) => x && x.n === 2 && x.gap >= 23 && x.mz != null && x.mz > 0) && dg[0].planned >= 24, dg.slice(0, 2));
  check('主菜单五项（含星录）', await page.evaluate(() => document.querySelectorAll('[data-ts="runMenu"]').length === 5));
  await c.shot('title');
  const t0 = await page.evaluate(() => document.querySelector('.ali-r').style.transform);
  await hoverSel(page, '[data-ts="runMenu"][data-k="frag"]');
  await page.waitForTimeout(500);
  const t1 = await page.evaluate(() => document.querySelector('.ali-r').style.transform);
  check('悬停"归途星图"：照准规转过去', t0 !== t1 && /rotate\(0deg\)/.test(t1), { t0, t1 });
  await c.shot('title_hover');
  // 待机要在第一次点击之前量：第一次点击会唤醒声音模块（建 AudioContext + 分片预渲染，约数秒的高占用，不属于主页）。
  // 另外 __ready 之后的空闲期会预渲染音效与配乐（OfflineAudioContext，串行）：真实玩家停在主页时早就渲完了 → 等音效队列空、配乐不在渲 / 不排队再量
  const aud = await page.evaluate(() => new Promise((res) => {
    const t0 = performance.now(), lim = 30000;
    const music = () => { const m = window.__music && window.__music.state ? window.__music.state() : null; return !m || (!m.rendering && !(m.queued && m.queued.length)); };
    const poll = () => { if (music() || performance.now() - t0 > lim) res({ ms: Math.round(performance.now() - t0), music: music() }); else setTimeout(poll, 200); };
    const a = window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(true);
    Promise.race([a, new Promise((r) => setTimeout(r, lim))]).then(poll);
  }));
  c.log('音频 / 配乐空闲', JSON.stringify(aud));
  const lt = await page.evaluate(() => { const rd = window.__readyAt || 0; const L = window.__lt.filter((x) => x[0] >= rd); return { n: L.length, max: L.reduce((m, x) => Math.max(m, x[1]), 0), sum: L.reduce((m, x) => m + x[1], 0) }; });
  c.log('__ready 之后到音频空闲的长任务（> 50ms）', JSON.stringify(lt));
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  const ct = await cpu();
  check('主页待机：主线程 ≤ 3%（舞台 30fps 星潮）', ct.cpu <= 3, ct);
  c.log('主页待机', JSON.stringify(ct), JSON.stringify((await stage(page)).stats));
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  check('无存档"继续旅程"说明原因', /存档/.test(await page.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || '')));

  /* B 开局 → 地图总览 → 推荐 → 计划 */
  await page.evaluate(() => window.__run.newRun({ p1: 'lutia', p2: 'gunner' }, 4242));
  await clickSel(page, '[data-act="boxGive"][data-arg="p1:0"]');
  await clickSel(page, '[data-act="boxGive"][data-arg="p2:1"]');
  await clickSel(page, '[data-act="boxTake"]');
  check('收下后进地图', await waitScreen(page, 'map'));
  await page.waitForTimeout(1200);
  S = await stage(page);
  check('舞台 astro 场景、第一幕', S && S.scene === 'astro' && String(S.act) === '1', S && [S.scene, S.act]);
  check('开局自动在星图总览', await page.evaluate(() => document.querySelector('.sm-map').classList.contains('is-plan')));
  const chips = await page.evaluate(() => [...document.querySelectorAll('[data-ts="mapChip"]')].map((b) => b.textContent.trim()));
  check('六个推荐芯片（各带摘要）', chips.length === 6 && chips.every((t) => /\d/.test(t)), chips);
  const nNodes = await page.evaluate(() => document.querySelectorAll('#rn-nodes [data-node]').length), st0 = await page.evaluate(() => window.__run.state());
  check('节点数 = 地图节点 + 坠落点 + 首领', nNodes === st0.map.nodes.length + 2, nNodes);
  check('总览里远层也显示图标', await page.evaluate(() => [...document.querySelectorAll('#rn-nodes .ico')].every((e) => +e.style.opacity >= 0.95)));
  await c.shot('overview');
  await clickSel(page, '[data-ts="mapChip"][data-arg="elite"]');
  await page.waitForTimeout(700);
  const recN = await page.evaluate(() => document.querySelectorAll('.sm-rec .rseg').length);
  check('点"精英多"：推荐星丝点亮（逐段）', recN >= 10, recN);
  await c.shot('overview_rec');
  await clickSel(page, '[data-act="mapAdopt"]');
  await page.waitForTimeout(500);
  let st = await page.evaluate(() => window.__run.state());
  check('采用推荐：1P 计划 = 一条走到首领的路', st.plans && st.plans.p1.length >= 10 && st.plans.p1[st.plans.p1.length - 1] === 'B', st.plans);
  check('计划随存档', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('ts_run_save_v1') || 'null'); return !!(s && s.plans && s.plans.p1.length); }));
  await clickSel(page, '[data-act="mapWho"][data-arg="p2"]');
  // 2P 钉第 1 层里 1P 计划之外的那一颗（点一下钉浮签，再点钉进计划）
  const target = await page.evaluate(() => { const s = window.__run.state(); return s.map.nodes.find((k) => k.startsWith('1,') && !s.plans.p1.includes(k)) || s.plans.p1[0]; });
  const sel = `#rn-nodes [data-node="${target}"] .hit`;
  await clickSel(page, sel); await page.waitForTimeout(500);
  st = await page.evaluate(() => window.__run.state());
  check('鼠标点一颗星：直接钉进 2P 计划', st.plans.p2.includes(target), st.plans.p2);
  // 2P 再接上首领（从计划末端走得到就接上）
  await clickSel(page, '#rn-nodes [data-node="B"] .hit'); await page.waitForTimeout(500);
  st = await page.evaluate(() => window.__run.state());
  check('2P 计划接到首领', st.plans.p2[st.plans.p2.length - 1] === 'B', st.plans.p2.length);
  const both = await page.evaluate(() => document.querySelectorAll('.sm-plans .pseg.is-both').length);
  if (both) check('两人共有的段双色交织', both > 0, both); else warn('这张图两条计划没有共有段（交织未出现）');
  await page.mouse.move(5, 5);
  await c.shot('plans');

  /* C 推进视图 → 投票 → 跃迁 */
  await clickSel(page, '[data-ts="mapGo"]');
  await page.waitForTimeout(1100);
  check('"开始推进"回到推进视图', await page.evaluate(() => !document.querySelector('.sm-map').classList.contains('is-plan')));
  check('推进视图：远层是无图标的淡星', await page.evaluate(() => [...document.querySelectorAll('#rn-nodes .ico')].some((e) => +e.style.opacity === 0)));
  check('下一步节点挂计划识别色环', await page.evaluate(() => !!document.querySelector('#rn-nodes .sn.is-goal1')));
  await page.mouse.move(5, 5);
  const cm = await cpu();
  check('地图静止：CPU 回到 0（主线程 < 1%、rAF 0、计时器 0）', cm.cpu < 1 && cm.raf === 0 && cm.timers === 0, cm);
  await c.shot('advance');
  // 地图位置 v1（UI 2026-11-21）：当前位置 = 两枚胸像立牌站在当前节点上（不是环、没有循环动画）
  const here0 = await page.evaluate(() => {
    const A = window.__run.app, g = document.querySelector('.sm-here'), n = document.querySelector(`#rn-nodes [data-node="${A.run.pos}"]`), hg = g && g.firstElementChild;
    return { pos: A.run.pos, at: g && g.getAttribute('data-pos'), toks: g ? g.querySelectorAll('.sm-tok').length : 0, imgs: g ? g.querySelectorAll('image').length : 0, gt: hg && hg.getAttribute('transform'), nt: n && n.getAttribute('transform'), rings: document.querySelectorAll('#rn-nodes .two1, #rn-nodes .two2').length };
  });
  check('当前位置：两枚胸像立牌站在当前节点上（与节点同一 transform）', here0.toks === 2 && here0.imgs === 2 && here0.at === here0.pos && !!here0.gt && here0.gt === here0.nt && here0.rings === 0, here0);
  const reach = await hitPoint(page, '#rn-nodes .sn.is-reach .hit');
  check('可达节点点得到', !!reach);
  const rk = await page.evaluate(() => document.querySelector('#rn-nodes .sn.is-reach').getAttribute('data-node'));
  if (reach) {
    // 触屏口径：第一下钉住浮签、第二下才投票（鼠标点一下就投，见 run_flow）
    await page.evaluate((k) => window.__run.app.mapCtl.onTap(k, 'touch'), rk);
    await page.waitForTimeout(250);
    check('触屏点一下：钉住浮签（推进视图）', await page.evaluate(() => document.getElementById('sm-tip').classList.contains('is-pin')));
    await page.evaluate((k) => window.__run.app.mapCtl.onTap(k, 'touch'), rk);
    await page.waitForTimeout(120);
    check('再点 = 投票：两枚投票针', (await page.evaluate(() => document.querySelectorAll('.sm-pin').length)) === 2);
    await page.waitForTimeout(600);
    const sc = await scr(page);
    if (sc === 'battle') {
      S = await stage(page);
      check('地图 → 战斗：跃迁（从当前画面快照起）', S && S.scene === 'battle' && S.warping, S && [S.scene, S.warping]);
      await page.waitForTimeout(500);
      await c.shot('warp');
    } else c.log('第 1 层不是战斗：', sc);
  }

  /* C2 走过的路 + 分头之后各站一边（地图位置 v1）：种子 3 走到第 4 层的店∥营节点，2P 逛店 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; run.path = ['S', '1,4', '2,4', '3,4', '4,3']; run.pos = '4,3'; run.floor = 4; run.splitBy = { '4,3': 'p2' };
    A.startRun(run); A.mapUi = null; A.render();
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__run.app.mapCtl.openPlan(false));
  await page.waitForTimeout(1100);
  const hw = await page.evaluate(() => {
    const A = window.__run.app, run = A.run, g = document.querySelector('.sm-here');
    const walk = [...document.querySelectorAll('#rn-edges .se.walk1, .sm-edges .se.walk1')].filter((e) => e.style.display !== 'none');
    const tok = (p) => { const t = g.querySelector(`.sm-tok[data-pid="${p}"]`); return t ? { tr: t.getAttribute('transform'), chip: !!t.querySelector('.tk-c') } : null; };
    return { type: run.map.type[run.pos], split: g.getAttribute('data-split'), p1: tok('p1'), p2: tok('p2'), walk: walk.length, twisted: walk.every((e) => (e.getAttribute('d').match(/L/g) || []).length >= 10),
      visited: document.querySelectorAll('#rn-nodes .sn.is-visited').length, stampOp: [...document.querySelectorAll('#rn-nodes .sn.is-visited .stamp')].map((e) => +getComputedStyle(e).opacity) };
  });
  check('走过的路：每段都是两色交织的实线星丝（4 段）', hw.walk === 4 && hw.twisted, hw);
  check('走过的节点盖瓷白印（4 个）', hw.visited === 4 && hw.stampOp.every((o) => o > 0.5), hw);
  check('分头之后：两人各站一边（逛店的 2P 在左上、1P 在右下），各挂商店 / 营地小章', hw.type === 'D' && hw.split === '1' && /-34,-7/.test(hw.p2 && hw.p2.tr) && /34,7/.test(hw.p1 && hw.p1.tr) && hw.p1.chip && hw.p2.chip, hw);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(900);
  check('立牌与走过的路是静态的：静止时没有运行中的动画', (await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)) === 0);
  await c.shot('here_split');

  /* D 四幕地表预览（?act=） */
  const base = page.url().split('?')[0];
  for (const act of [2, 3, 4]) {
    await page.goto(base + '?act=' + act);
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
    await page.evaluate((act) => { window.__run.newRun({ p1: 'lutia', p2: 'gunner' }, 99); const A = window.__run.app; A.run.act = act; A.run.steps = []; A.run.step = null; A.render(); }, act);   // run.act 已由 flow 维护（多幕框架），预览直接设 run.act
    await page.waitForTimeout(1500);
    S = await stage(page);
    check(`第 ${act} 幕地表：astro 场景、色板第 ${act} 幕`, S && S.scene === 'astro' && String(S.act) === String(act), S && [S.scene, S.act]);
    await page.mouse.move(5, 5);
    await c.shot('act' + act);
  }
  check('控制台没有报错', con.error.length === 0, con.error.slice(0, 4));
  await checkErrors(page, 'map_plan');
  summary('map_plan');
}
