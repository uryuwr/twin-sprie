/* 战斗原型 v1 · 待机与演出期间的主线程占用、rAF、页面隐藏、?fx=0（测试岗 2026-11-20）
 * 运行：node tools/run.mjs battle_idle_perf
 * 量法：CDP Performance.getMetrics 的 TaskDuration 差量 ÷ 窗口时长 = 主线程占用（同 tools/sketch_check.mjs）；
 *       addInitScript 在页面脚本之前包住 requestAnimationFrame / setTimeout / setInterval 计数（连模块里缓存的引用也算得到）；
 *       MutationObserver 数 #app 下的 DOM 变动；__ts.writes() 是四个模块自报的写入计数。
 * 窗口：A 开局后静止 5 秒；B 指针停在手牌上（悬停放大）3 秒；C 选中攻击牌瞄准敌人 3 秒；D 牌堆查看打开 2 秒；
 *       E 敌方回合（只记录）→ 播完后静止 2 秒；F 敌方回合中途页面隐藏 1.5 秒（应暂停）→ 恢复后正常播完；G ?fx=0 出牌与敌方回合无特效；
 *       H ?fx=0 + 敌方回合中途隐藏（修复第 1 轮 #25：暂停由控制器统一做，不再依赖"恰好碰到 fx 节拍"）：隐藏期间 vm.rev 不涨、没有计时器。
 * 判定：静止窗口主线程占用 < 1%、rAF 0 次、计时器 0 次、写入 0、DOM 变动 0、没有在跑的动画、没有 infinite 动画。
 * 第一幕闭环（测试岗 2026-11-20）：骨骼演员的待机动作现在默认开（流畅模式：待机 30fps），A–H 的"零动画帧"一律带 ?powersave=1（静止待机）跑；
 *   I 段量默认待机（不带 powersave）：预算 = 主线程 ≤ 3%、全进程 ≤ IDLE_ALL_MAX（单核 %）、DOM 零写入、rAF 在跑（待机确实在动）；
 *   再在同一页 setPowerSave(true) 切到省电，量"切过去后"是否回到 rAF 0、全进程 < 3%。
 */
import {
  check, warn, summary, watchConsole, checkErrors, open, idle, state, vmOf, send, clickSel, hoverSel, park,
  cardSel, hitSel, uidOf, sampStart, sampStop, waitCond,
} from './battle_lib.mjs';

const CPU_MAX = 1.0;   // 静止时主线程占用上限（%）
const ALL_MAX = 3.0;   // 静止时全进程（浏览器 + GPU + 渲染）合计上限（% 单核）：只看主线程会低估约 5 倍（性能工程/坑.md #41）
const IDLE_CPU_MAX = 3.0;    // 默认待机（骨骼演员呼吸 30fps）主线程上限（%）
const IDLE_ALL_MAX = 15.0;   // 默认待机全进程上限（% 单核）：演示页流畅模式实测约 8.9%，战斗多了 DOM 层合成（测试岗 2026-11-20 定）

// 对齐两次 CDP 快照的 PID。进程在窗口中途退出时，没有终点 CPU 读数。
function processDetail(sample, ms) {
  const previous = new Map(sample.processStart.map((p) => [p.id, p]));
  const parts = [`主线程 ${sample.cpu}%`];
  for (const p of sample.processEnd) {
    const start = previous.get(p.id);
    previous.delete(p.id);
    const pct = (p.cpuTime - (start?.cpuTime ?? 0)) / (ms / 1000) * 100;
    if (!start || Math.abs(pct) >= 0.005) parts.push(`${p.type}#${p.id}${start ? '' : '(新建)'} ${pct.toFixed(2)}%`);
  }
  for (const p of previous.values()) parts.push(`${p.type}#${p.id}(退出)`);
  return parts.join(', ');
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.addInitScript(() => {
    const W = window;
    const C = (W.__probe = { raf: 0, to: 0, iv: 0, mo: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W), si = W.setInterval.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
    W.setInterval = (f, ms, ...a) => { C.iv++; return si(f, ms, ...a); };
    W.__probeMO = () => {
      if (W.__mo) return;
      W.__mo = new MutationObserver((l) => { C.mo += l.length; });
      W.__mo.observe(document.getElementById('app'), { subtree: true, attributes: true, childList: true, characterData: true });
    };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  // 全进程 CPU：浏览器级 CDP 的 SystemInfo.getProcessInfo，cpuTime（秒）求和取差量
  let bcdp = null;
  try { bcdp = await page.context().browser().newBrowserCDPSession(); } catch (e) { warn('拿不到浏览器级 CDP，跳过全进程 CPU', String(e && e.message || e)); }
  const processes = async () => (bcdp ? (await bcdp.send('SystemInfo.getProcessInfo')).processInfo : []);
  const totalCpu = (list) => list.reduce((sum, p) => sum + p.cpuTime, 0);
  const allCpu = async () => totalCpu(await processes());
  const probe = () => page.evaluate(() => ({ ...window.__probe, writes: window.__ts.writes() }));
  const anims = () => page.evaluate(() => {
    const a = document.getAnimations();
    return {
      all: a.length, running: a.filter((x) => x.playState === 'running').length,
      infinite: a.filter((x) => { try { return x.effect.getComputedTiming().iterations === Infinity; } catch (e) { return false; } }).length,
      sample: a.slice(0, 4).map((x) => (x.animationName || x.constructor.name) + ':' + x.playState + ':' + (x.effect && x.effect.target && (x.effect.target.className || x.effect.target.id))),
    };
  });

  /** 量一个静止窗口：返回占用与各计数的差量。 */
  /** 量一次：返回占用与各计数的差量。 */
  async function measure(ms) {
    await page.evaluate(() => window.__probeMO());
    const p0 = await probe();
    const processStart = await processes();
    const t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td();
    const processEnd = await processes();
    const p1 = await probe();
    const an = await anims();
    return {
      cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), all: +(((totalCpu(processEnd) - totalCpu(processStart)) / (ms / 1000)) * 100).toFixed(2),
      processStart, processEnd,
      raf: p1.raf - p0.raf, timers: (p1.to - p0.to) + (p1.iv - p0.iv), writes: p1.writes - p0.writes, mutations: p1.mo - p0.mo,
      running: an.running, infinite: an.infinite, held: an.all - an.running, an,
    };
  }
  const line = (name, ms, r) => `[${name}] ${ms}ms：主线程 ${r.cpu}%  全进程 ${r.all}%  rAF ${r.raf}  计时器 ${r.timers}  写入 ${r.writes}  DOM 变动 ${r.mutations}  动画 running ${r.running} / 其余 ${r.held}`;

  /** 静止窗口：计数类（rAF / 计时器 / 写入 / DOM 变动 / 动画）一次就判；占用超线时复测一次再判（性能工程/坑.md #21：单次尖峰不归因）。 */
  async function quiet(name, ms, opt = {}) {
    // 音效 / 配乐的离线预渲染是启动后空闲期的一次性工作（真实玩家进战斗时早就渲染完了）：量窗口前等渲染队列空（音效补完岗 2026-11-21）
    // 配乐岗按曲目串行地往音效队列里排（一首渲完、处理完循环段才排下一首），队列会短暂变空：两边都空才算完
    const aw = await page.evaluate(async () => {
      const t0 = performance.now();
      const musicBusy = () => { const m = window.__music && window.__music.state ? window.__music.state() : null; return !!(m && (m.rendering || (Array.isArray(m.queued) ? m.queued.length : m.queued))); };
      for (let i = 0; i < 600; i++) {
        if (window.__audio && window.__audio.idle) await window.__audio.idle();
        if (!musicBusy()) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      return Math.round(performance.now() - t0);
    });
    if (aw > 50) c.log(`[${name}] 等音频预渲染 ${aw} ms`);
    let r = await measure(ms);
    c.log(line(name, ms, r));
    const over = (x) => x.cpu >= CPU_MAX || (bcdp && opt.all !== false && x.all >= ALL_MAX);
    const first = r;
    if (over(r)) {
      warn(`${name}：占用超线（主线程 ${r.cpu}% / 全进程 ${r.all}%），同条件复测一次`);
      r = await measure(ms);
      c.log(line(name + '·复测', ms, r));
    }
    check(`${name}：主线程占用 < ${CPU_MAX}%`, r.cpu < CPU_MAX, r === first ? r.cpu + '%' : `首测 ${first.cpu}% → 复测 ${r.cpu}%`);
    if (bcdp && opt.all !== false) {
      let detail = r === first ? r.all + '%' : `首测 ${first.all}% → 复测 ${r.all}%`;
      if (opt.processDetail && r.all >= ALL_MAX) {
        detail += `（首测 ${processDetail(first, ms)} / 复测 ${processDetail(r, ms)}）`;
      }
      check(`${name}：全进程合计 < ${ALL_MAX}%`, r.all < ALL_MAX, detail);
    }
    else if (bcdp && r.all >= ALL_MAX) warn(`${name}：全进程合计 ${r.all}%（只记录，下一段复测）`);
    const z = (k) => first[k] + r[k];
    check(`${name}：没有 rAF 循环、没有计时器`, z('raf') === 0 && z('timers') === 0, { raf: z('raf'), timers: z('timers') });
    check(`${name}：DOM 零写入（模块计数 + MutationObserver）`, z('writes') === 0 && z('mutations') === 0, { writes: z('writes'), mutations: z('mutations') });
    check(`${name}：没有在跑的动画、没有 infinite 动画`, r.running === 0 && r.infinite === 0 && first.running === 0 && first.infinite === 0, r.an);
    return r;
  }

  /* ---------------- A 开局静止 ---------------- */
  await open(page, 'enc=H1&seed=2&speed=1&powersave=1' + (process.env.XQ ? '&' + process.env.XQ : ''));   // XQ：拆账开关（如 music=0 / audio=0）
  await park(page);
  await idle(page);
  await page.waitForTimeout(500);
  // 开局后头几秒有一次性的启动开销（GPU 首次栅格、字体等，主线程不忙）：第一段只记录全进程，第二段复测再判（性能工程/坑.md #21 单次尖峰不归因）
  const A = await quiet('A 开局静止 0–5 秒', 5000, { all: false });
  await quiet('A2 开局静止 5–10 秒', 5000);
  if (A.held) warn('A：document.getAnimations() 里还有已结束但被保持的动画', await anims());

  /* ---------------- B 悬停手牌 ---------------- */
  const uStr = await uidOf(page, 'p1', 'strike');
  await hoverSel(page, cardSel('p1', uStr));
  await page.waitForTimeout(200);
  await idle(page);
  await page.waitForTimeout(300);
  await quiet('B 指针停在手牌上', 3000);

  /* ---------------- C 选中 + 瞄准 ---------------- */
  const uStar = await uidOf(page, 'p1', 'starMark');
  await clickSel(page, cardSel('p1', uStar));
  await hoverSel(page, hitSel('e1'), 8);
  await page.waitForTimeout(200);
  await idle(page);
  await page.waitForTimeout(300);
  const v = await vmOf(page);
  check('C 前提：正在瞄准 e1', v.aim && v.aim.target === 'e1', v.aim && v.aim.target);
  await quiet('C 选中攻击牌瞄准敌人', 3000);
  await page.keyboard.press('Escape');
  await park(page);

  /* ---------------- D 牌堆查看 ---------------- */
  c.log('[卡图后台烘焙·D 前]', JSON.stringify(await page.evaluate(() => window.__cardArt && window.__cardArt.late)));
  await clickSel(page, '[data-ts="pile"][data-pile="draw"]');
  await page.waitForTimeout(300);
  await idle(page);
  await page.waitForTimeout(200);
  await quiet('D 牌堆查看打开', 2000, { processDetail: true });
  await page.keyboard.press('Escape');
  await park(page);
  await idle(page);

  /* ---------------- E 敌方回合（只记录）→ 播完后静止 ---------------- */
  // 先出一张牌量"出一张牌"的占用与时长
  {
    const p0 = await probe(); const t0 = await td(); const w0 = Date.now();
    await send(page, { type: 'playCard', pid: 'p1', uid: uStar, target: 'e1' });
    const t1 = await td(); const p1 = await probe(); const dt = Date.now() - w0;
    c.log(`[出一张牌] ${dt}ms：主线程 ${(((t1 - t0) / (dt / 1000)) * 100).toFixed(1)}%  rAF ${p1.raf - p0.raf}  写入 ${p1.writes - p0.writes}`);
  }
  await page.keyboard.press('e');
  await idle(page);
  {
    const p0 = await probe(); const a0 = await allCpu(); const t0 = await td(); const w0 = Date.now();
    await page.keyboard.press('e');
    const ok = await idle(page, 30000);
    const t1 = await td(); const a1 = await allCpu(); const p1 = await probe(); const dt = Date.now() - w0;
    const cpu = (((t1 - t0) / (dt / 1000)) * 100).toFixed(1);
    c.log(`[敌方回合 3 只敌人] ${dt}ms：主线程 ${cpu}%  全进程 ${(((a1 - a0) / (dt / 1000)) * 100).toFixed(1)}%  rAF ${p1.raf - p0.raf}  写入 ${p1.writes - p0.writes}`);
    check('E 敌方回合播完', ok);
    // 契约 §7：三只敌人的敌方回合合计 ≤ 3.5s（不含两条横幅的显示与 idle 等尾巴；这里量的是从按 E 到完全静止）
    if (dt > 5000) warn('E 敌方回合从按 E 到完全静止超过 5 秒', dt + 'ms');
  }
  await park(page);
  await page.waitForTimeout(300);
  await quiet('E 敌方回合播完后静止', 2000);
  const heldAfter = await anims();
  c.log('敌方回合后 getAnimations：', JSON.stringify(heldAfter));

  /* ---------------- F 敌方回合中途页面隐藏 ---------------- */
  let S = await state(page);
  const turn0 = S.turn;
  await send(page, { type: 'endTurn', pid: S.players.p1.ready ? 'p2' : 'p1' });
  S = await state(page);
  const last = ['p1', 'p2'].find((pid) => !S.players[pid].ready);
  await page.evaluate((pid) => window.__ts.dispatch({ type: 'endTurn', pid }), last);
  await page.waitForTimeout(450);
  // 先试真的隐藏（同一浏览器开第二个标签页并切到前台）；无头模式下不生效就退回假隐藏（改 document.hidden 并派发 visibilitychange）
  let other = null, how = 'fake';
  try {
    other = await page.context().newPage();
    await other.goto('about:blank');
    await other.bringToFront();
    await page.waitForTimeout(100);
    if ((await page.evaluate(() => document.visibilityState)) === 'hidden') how = 'real';
  } catch (e) { /* 开不了第二页就用假隐藏 */ }
  if (how === 'fake') {
    if (other) { await other.close().catch(() => {}); other = null; }
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  c.log('F 隐藏方式：', how === 'real' ? '真隐藏（第二个标签页到前台）' : '假隐藏（改 document.hidden）');
  // 隐藏后先等 1.2 秒：不归特效时钟管的节拍（stage 的前冲 WAAPI、没有节拍的 intent 等）还会推进几步，队列停在下一个由特效时钟计时的节拍上
  await page.waitForTimeout(1200);
  const hid = await page.evaluate(() => { const v = window.__ts.vm(); return { busy: v.busy, rev: v.rev }; });
  const ph0 = await probe(); const ah0 = await allCpu(); const th0 = await td();
  await page.waitForTimeout(1500);
  const th1 = await td(); const ah1 = await allCpu(); const ph1 = await probe();
  const hid2 = await page.evaluate(() => { const v = window.__ts.vm(); return { busy: v.busy, rev: v.rev }; });
  const hcpu = +(((th1 - th0) / 1.5) * 100).toFixed(2);
  c.log(`[F 隐藏 1.5s] 主线程 ${hcpu}%  全进程 ${(((ah1 - ah0) / 1.5) * 100).toFixed(2)}%  rAF ${ph1.raf - ph0.raf}  vm.rev ${hid.rev}→${hid2.rev}  busy ${hid2.busy}`);
  check('F 隐藏时：敌方回合还没播完（busy）', hid.busy === true, hid);
  check('F 隐藏期间：演出暂停（vm.rev 不变、仍 busy）', hid2.busy === true && hid2.rev === hid.rev, { before: hid, after: hid2 });
  check('F 隐藏期间：没有 rAF', ph1.raf - ph0.raf === 0, ph1.raf - ph0.raf);
  check(`F 隐藏期间：主线程占用 < ${CPU_MAX}%`, hcpu < CPU_MAX, hcpu + '%');
  if (how === 'real') {
    await page.bringToFront();
    await other.close().catch(() => {});
  } else {
    await page.evaluate(() => {
      delete document.hidden; delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  const okF = await idle(page, 30000);
  S = await state(page);
  check('F 恢复显示后敌方回合正常播完', okF && (S.turn === turn0 + 1 || S.phase !== 'player'), { ok: okF, turn: [turn0, S.turn], phase: S.phase });
  const rcF = await page.evaluate(() => window.__ts.replayCheck());
  check('F 回放校验一致', rcF.ok, rcF);
  await park(page);
  await page.waitForTimeout(300);
  await quiet('F 恢复后静止', 2000);
  await checkErrors(page, 'A–F');

  /* ---------------- G ?fx=0 ---------------- */
  await open(page, 'enc=H1&seed=2&speed=1&fx=0&powersave=1');
  await park(page);
  await idle(page);
  const u2 = await uidOf(page, 'p1', 'starMark');
  await sampStart(page);
  const pg0 = await probe();
  await page.evaluate((u) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: 'e1' }), u2);
  await idle(page);
  await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }));
  await idle(page);
  const w0 = Date.now();
  await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }));
  const okG = await idle(page, 30000);
  const gdt = Date.now() - w0;
  const pg1 = await probe();
  const smp = await sampStop(page);
  const fxSeen = Object.entries(smp.max).filter(([k, n]) => k !== 'shake' && n > 0);
  check('G ?fx=0：出牌与敌方回合都没有特效元素', fxSeen.length === 0, smp.max);
  check('G ?fx=0：没有震屏（#ts-world 无动画）', !(smp.max.shake > 0), smp.max.shake);
  check('G ?fx=0：演出照常推进到下一回合', okG && (await state(page)).turn === 2, { ok: okG, ms: gdt });
  c.log(`[G ?fx=0] 敌方回合 ${gdt}ms，rAF ${pg1.raf - pg0.raf}`);
  await park(page);
  await page.waitForTimeout(300);
  await quiet('G ?fx=0 静止', 2000);
  await checkErrors(page, 'G');

  /* ---------------- H ?fx=0 + 敌方回合中途页面隐藏 ---------------- */
  await open(page, 'enc=H1&seed=2&speed=1&fx=0&powersave=1');
  await park(page);
  await idle(page);
  let SH = await state(page);
  const turnH = SH.turn;
  await send(page, { type: 'endTurn', pid: 'p1' });
  await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }));
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // 正在播的那一拍（stage / hud 的 WAAPI，≤ 约 400ms）播完后，控制器在推进下一个事件之前就停住
  await page.waitForTimeout(500);
  const hH = await page.evaluate(() => { const v = window.__ts.vm(); return { busy: v.busy, rev: v.rev }; });
  const pH0 = await probe(); const tH0 = await td();
  await page.waitForTimeout(1500);
  const tH1 = await td(); const pH1 = await probe();
  const hH2 = await page.evaluate(() => { const v = window.__ts.vm(); return { busy: v.busy, rev: v.rev }; });
  const hcpuH = +(((tH1 - tH0) / 1.5) * 100).toFixed(2);
  c.log(`[H ?fx=0 隐藏 1.5s] 主线程 ${hcpuH}%  rAF ${pH1.raf - pH0.raf}  计时器 ${(pH1.to - pH0.to) + (pH1.iv - pH0.iv)}  vm.rev ${hH.rev}→${hH2.rev}  busy ${hH2.busy}`);
  check('H ?fx=0 隐藏：敌方回合还没播完（busy）', hH.busy === true, hH);
  check('H ?fx=0 隐藏期间：控制器不推进事件（vm.rev 不变）', hH2.busy === true && hH2.rev === hH.rev, { before: hH, after: hH2 });
  check('H ?fx=0 隐藏期间：没有 rAF、没有计时器（兜底计时器隐藏时清掉，不周期重挂）', pH1.raf - pH0.raf === 0 && (pH1.to - pH0.to) + (pH1.iv - pH0.iv) === 0, { raf: pH1.raf - pH0.raf, timers: (pH1.to - pH0.to) + (pH1.iv - pH0.iv) });
  await page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  const okH = await idle(page, 30000);
  SH = await state(page);
  check('H 恢复显示后敌方回合正常播完', okH && (SH.turn === turnH + 1 || SH.phase !== 'player'), { ok: okH, turn: [turnH, SH.turn] });
  const rcH = await page.evaluate(() => window.__ts.replayCheck());
  check('H 回放校验一致', rcH.ok, rcH);
  await checkErrors(page, 'H');

  /* ---------------- I 默认待机（骨骼演员呼吸动作开着）→ 同页切省电 ---------------- */
  await open(page, 'enc=H1&seed=2&speed=1');
  await park(page);
  await idle(page);
  const actorsOn = await page.evaluate(() => { const cv = document.querySelector('canvas.ts-stg-actors'); const l3 = cv && cv.parentElement; return { canvas: !!cv, loading: l3 ? l3.getAttribute('data-actors') : null }; });
  check('I 前提：骨骼演员画布在（WebGL2 可用）', actorsOn.canvas, actorsOn);
  await page.waitForFunction(() => { const cv = document.querySelector('canvas.ts-stg-actors'); return !cv || cv.parentElement.getAttribute('data-actors') !== 'loading'; }, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(3000);   // 预热（纹理上传、首次栅格）不计
  const I = [];
  for (let k = 0; k < 2; k++) { const r = await measure(5000); c.log(line('I 默认待机 #' + (k + 1), 5000, r)); I.push(r); }
  const iCpu = Math.min(I[0].cpu, I[1].cpu), iAll = Math.min(I[0].all, I[1].all);
  c.log(`[I 默认待机] 两段取低：主线程 ${iCpu}%  全进程 ${iAll}%  rAF/5s ${I[0].raf}, ${I[1].raf}`);
  check(`I 默认待机：主线程 ≤ ${IDLE_CPU_MAX}%`, iCpu <= IDLE_CPU_MAX, I.map((r) => r.cpu + '%').join(' / '));
  if (bcdp) check(`I 默认待机：全进程 ≤ ${IDLE_ALL_MAX}%（单核）`, iAll <= IDLE_ALL_MAX, I.map((r) => r.all + '%').join(' / '));
  check('I 默认待机：待机动作在跑（rAF > 0）', I[0].raf > 0 && I[1].raf > 0, I.map((r) => r.raf));
  check('I 默认待机：DOM 零写入（只画画布）', I.every((r) => r.writes === 0 && r.mutations === 0), I.map((r) => ({ w: r.writes, m: r.mutations })));
  // 同一页切到省电模式（设置面板调的就是这个函数）：等最多 1 秒的收尾，再量
  await page.evaluate(() => import('/src/battle/stage/cast.js').then((m) => m.setPowerSave(true)));
  await page.waitForTimeout(1200);
  const J = await measure(3000);
  c.log(line('I→省电', 3000, J));
  c.log('I→省电 渲染器：', JSON.stringify(await page.evaluate(() => { const r = globalThis.__tsActorRenderer; return r ? { mode: r.idleMode, active: r.active, st: r.stats(), busy: r.actors.map((x) => x.id + ':' + (x._busy && x._busy()) + ':' + x.action) } : null; })));
  check('I 切到省电后：rAF 0、计时器 0', J.raf === 0 && J.timers === 0, { raf: J.raf, timers: J.timers });
  check(`I 切到省电后：主线程 < ${CPU_MAX}%`, J.cpu < CPU_MAX, J.cpu + '%');
  if (bcdp) { if (J.all < ALL_MAX) check(`I 切到省电后：全进程 < ${ALL_MAX}%`, true, J.all + '%'); else { const J2 = await measure(3000); c.log(line('I→省电·复测', 3000, J2)); check(`I 切到省电后：全进程 < ${ALL_MAX}%`, J2.all < ALL_MAX, `首测 ${J.all}% → 复测 ${J2.all}%`); } }
  await page.evaluate(() => import('/src/battle/stage/cast.js').then((m) => m.setPowerSave(false)));
  await checkErrors(page, 'I');

  check('全程没有节拍超时告警', con.beat.length === 0, con.beat.slice(0, 3));
  if (con.warn.length) warn(`控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 5));
  summary('battle_idle_perf');
}
