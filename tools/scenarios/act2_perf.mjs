/* 第二幕性能核对（测试岗 2026-11-21，第二幕整体验收）：一个浏览器，约 3–5 分钟。
 *   node tools/run.mjs act2_perf                              独显 1280×720：帧耗 + 待机 CPU + 首领阶段切换长任务
 *   IGPU=1 Q=mid W=1600 H=900 node tools/run.mjs act2_perf    集显中档（预算口径：底座整帧 ≤ 4.8 ms，性能工程/本项目约定「集显帧账」）
 *   ONLY=bench|idle|phase                                     只跑其中一段
 * 做法：局内入口按第二幕开战（newRun 后 run.act = 2，背景 / 色板 / 生命缩放都是第二幕，同 __run.quickBattle 的写法），不走 ?enc= 调试入口。
 *  ① 帧耗：第二幕 11 个普通 / 精英遭遇 + 三位首领（阶段一 / 阶段二）各开一场，演员加载完、空闲后 __tsStage.bench(30)：热机 2 次后取 5 次中位数
 *     （bench = 每帧都按"环境到点重画"的最坏底座帧；同 battle_unified BENCH_ONLY 口径）。
 *  ② 战斗待机 CPU：三位首领 + 三只精英 + EA1（灯烬蛾 ×3）+ HA4（三敌）：鼠标停到空地，等 3 秒后量 2 秒，主线程 TaskDuration + 全进程 cpuTime。
 *     预算主线程 ≤ 3%、全进程 ≤ 15% 单核；另一个槽位同时有浏览器在跑时偏高（性能工程/坑.md #89），所以超线只记 WARN，回归时空闲复核。
 *  ③ 首领阶段切换长任务：大生命重开 → node 侧同一份 core 规划到转阶段（tools/integ/boss_plan.mjs）→ speed 0 回放到前一条 →
 *     speed 1 真播转阶段那条（衡：两半倒下合体；环暮 / 千灯：阶段二），PerformanceObserver('longtask') 记这一段的长任务。
 *     判定：切换段没有 > 200 ms 的长任务（首场开战之外的战斗内口径：自动通关里其余长任务 ≤ 150–300 ms，性能工程/坑.md #80）；50–200 ms 列出。
 * 结果写 work/act2_perf/<igpu|dgpu>_<宽>x<高>_<档>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planBoss } from '../integ/boss_plan.mjs';
import { check, warn, summary, watchConsole, checkErrors, idle, park } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'work', 'act2_perf');
const TAG = 'A2P';
const ONLY = process.env.ONLY || '';
const Q = process.env.Q || '';
const ENCS = ['EA1', 'EA2', 'EA3', 'HA1', 'HA2', 'HA3', 'HA4', 'HA5', 'LA1', 'LA2', 'LA3'];
const BOSSES = ['B2', 'B2b', 'B2c'];
const BASE_MS = process.env.IGPU ? 4.8 : 6;   // 集显中档底座 4.8 ms；独显只作参考（同一条线放宽到整帧 6 ms 也远够）
const LONG_MS = 200;
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

export default async function (page, c) {
  const con = watchConsole(page);
  void con;
  await page.addInitScript(() => {
    const P = (window.__a2p = { list: [] });
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.list.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* 不支持 */ }
  });
  const u = new URL(page.url());
  await page.goto(u.origin + '/?speed=1' + (Q ? '&quality=' + Q : '') + (process.env.MUSIC === '0' ? '&music=0' : ''));   // MUSIC=0：关配乐对照（拆账）
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  let bcdp = null;
  try { bcdp = await page.context().browser().newBrowserCDPSession(); } catch (e) { warn(`${TAG} 拿不到浏览器级 CDP，跳过全进程 CPU`); }
  const allCpu = async () => (bcdp ? (await bcdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((a, p) => a + p.cpuTime, 0) : 0);

  /** 按第二幕开一场（局内入口）：等进战斗、玩家回合、演员加载完、舞台就绪、空闲。 */
  async function act2Battle(enc, kind) {
    await page.evaluate(([enc, kind]) => {
      const R = window.__run, A = R.app;
      const run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.act = 2; run.steps = []; run.step = { t: 'battle', kind, enc, tag: '' };
      A.startRun(run);
    }, [enc, kind]);
    await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 });
    await page.waitForFunction(() => window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
    await idle(page, 30000);
    await park(page);
  }
  const bench = () => page.evaluate(() => {
    const g = window.__tsStage; g.bench(30); g.bench(30);
    const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30));
    const r = globalThis.__tsActorRenderer, st = r && r.stats ? r.stats() : {};
    return { runs: a.map((x) => +x.toFixed(3)), quality: g.stats().quality, actors: st.actors, draws: st.draws };
  });
  const gpu = await page.evaluate(() => { const g = window.__tsStage, gl = g && g.gl, e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; }).catch(() => '');
  const res = { when: new Date().toISOString(), viewport: page.viewportSize(), igpu: !!process.env.IGPU, q: Q || 'auto', gpu, bench: {}, idle: {}, phase: {} };

  /* ---------- ① 帧耗 ---------- */
  if (!ONLY || ONLY === 'bench') {
    for (const enc of [...ENCS, ...BOSSES]) {
      await act2Battle(enc, BOSSES.includes(enc) ? 'boss' : /^LA/.test(enc) ? 'elite' : 'fight');
      await page.waitForTimeout(1200);
      const b = await bench();
      b.ms = med(b.runs);
      res.bench[enc] = b;
      c.log(`[bench] ${enc} ${b.ms.toFixed(2)} ms（${b.quality}，演员 ${b.actors}，draw ${b.draws}）runs ${b.runs.join(' / ')}`);
    }
    const worst = Object.entries(res.bench).sort((a, b) => b[1].ms - a[1].ms)[0];
    check(`${TAG} 第二幕各遭遇底座整帧 ≤ ${BASE_MS} ms（最重 ${worst[0]} ${worst[1].ms.toFixed(2)} ms，${worst[1].quality}）`, worst[1].ms <= BASE_MS, Object.fromEntries(Object.entries(res.bench).map(([k, v]) => [k, +v.ms.toFixed(2)])));
  }

  /* ---------- ② 待机 CPU ---------- */
  if (!ONLY || ONLY === 'idle') {
    for (const enc of ['EA1', 'HA4', 'LA1', 'LA2', 'LA3', ...BOSSES]) {
      await act2Battle(enc, BOSSES.includes(enc) ? 'boss' : /^LA/.test(enc) ? 'elite' : 'fight');
      await page.waitForTimeout(3000);
      // 连量 3 个 2 秒窗（开战后 3–5 / 5–7 / 7–9 秒）：看是稳态还是开战后的尾巴（配乐首次渲染、纹理上传、性能工程/坑.md #90 的非主线程突发）；判定取最低一窗
      const wins = [];
      for (let k = 0; k < 3; k++) {
        const t0 = await td(), a0 = await allCpu(), w0 = Date.now();
        await page.waitForTimeout(2000);
        const t1 = await td(), a1 = await allCpu(), sec = (Date.now() - w0) / 1000;
        wins.push({ main: +(((t1 - t0) / sec) * 100).toFixed(2), proc: +(((a1 - a0) / sec) * 100).toFixed(1) });
      }
      const best = wins.slice().sort((a, b) => a.proc - b.proc)[0];
      const r = { main: best.main, proc: best.proc, wins };
      res.idle[enc] = r;
      c.log(`[idle] ${enc} 主线程 ${r.main}% · 全进程 ${r.proc}% 单核（三窗 ${wins.map((w) => w.main + '/' + w.proc).join('  ')}）`);
      if (r.main > 3 || r.proc > 15) warn(`${TAG} 战斗待机超默认预算（${enc}：主线程 ${r.main}% / 全进程 ${r.proc}%；预算 3% / 15%，并发时偏高，空闲时复核）`);
      else check(`${TAG} 战斗待机 ${enc}：主线程 ${r.main}% ≤ 3%、全进程 ${r.proc}% ≤ 15%`, true);
    }
  }

  /* ---------- ③ 首领阶段切换长任务 ---------- */
  if (!ONLY || ONLY === 'phase') {
    for (const enc of BOSSES) {
      await act2Battle(enc, 'boss');
      await page.evaluate(() => window.__ts.speed(0));
      const cfg0 = await page.evaluate(() => window.__ts.config());
      const plus = ['starBrand', 'dawnStrike', 'starBrand'];
      await page.evaluate((decks) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 5, decks }), { p1: [...cfg0.decks.p1, ...plus], p2: [...cfg0.decks.p2, ...plus] });
      await idle(page, 30000);
      const cfg = await page.evaluate(() => window.__ts.config());
      const P = planBoss(cfg, { until: 'unlock', max: 900 });
      if (!(P.at.open > 0)) { check(`${TAG} ${enc}：node 侧规划走到转阶段`, false, P.at); continue; }
      const bad = await page.evaluate(async (cmds) => {
        for (let i = 0; i < cmds.length; i++) { const r = window.__ts.dispatch(cmds[i]); await window.__ts.idle(); if (!r || r.ok === false) return { i, r }; }
        return null;
      }, P.cmds.slice(0, P.at.open - 1));
      if (bad) { check(`${TAG} ${enc}：回放到转阶段前全部被接受`, false, bad); continue; }
      await page.waitForTimeout(1500);   // 回放的尾巴（speed 0 也有空闲期的分批工作）落定
      const mark = await page.evaluate(() => { window.__ts.speed(1); return performance.now(); });
      const t0 = await td(), w0 = Date.now();
      await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[P.at.open - 1]);
      await idle(page, 30000);
      await page.waitForTimeout(1500);
      const t1 = await td(), sec = (Date.now() - w0) / 1000;
      const lt = await page.evaluate((m) => window.__a2p.list.filter((x) => x[0] >= m), mark);
      const S = await page.evaluate(() => window.__ts.state());
      const body = S.enemies.filter((e) => e.alive).map((e) => `${e.key}${e.phase ? '·' + e.phase : ''}`).join(',');
      const max = lt.reduce((m, x) => Math.max(m, x[1]), 0);
      res.phase[enc] = { long: lt, max, sec: +sec.toFixed(1), mainPct: +(((t1 - t0) / sec) * 100).toFixed(1), after: body };
      c.log(`[phase] ${enc} 转阶段段 ${sec.toFixed(1)} s · 长任务 ${lt.length} 次 · 最长 ${max} ms（${lt.map((x) => x[1]).join(', ') || '无'}）· 主线程 ${res.phase[enc].mainPct}% · 之后 ${body}`);
      check(`${TAG} ${enc}：首领阶段切换没有 > ${LONG_MS} ms 的长任务（最长 ${max} ms）`, max <= LONG_MS, lt);
      // 阶段二（合衡 / 衔尾环 / 灯芯 + 星位盘开盘）的底座帧：同 ① 的口径
      await park(page);
      const b2 = await bench();
      b2.ms = med(b2.runs);
      res.bench[enc + ':p2'] = b2;
      c.log(`[bench] ${enc} 阶段二 ${b2.ms.toFixed(2)} ms（${b2.quality}，演员 ${b2.actors}，draw ${b2.draws}）runs ${b2.runs.join(' / ')}`);
      check(`${TAG} ${enc} 阶段二底座整帧 ≤ ${BASE_MS} ms（${b2.ms.toFixed(2)} ms，${b2.quality}）`, b2.ms <= BASE_MS, b2);
    }
  }

  fs.mkdirSync(OUT, { recursive: true });
  const vp = page.viewportSize();
  const f = path.join(OUT, `${process.env.IGPU ? 'igpu' : 'dgpu'}_${vp.width}x${vp.height}_${Q || 'auto'}${ONLY ? '_' + ONLY : ''}.json`);
  fs.writeFileSync(f, JSON.stringify(res, null, 1));
  c.log(`[act2_perf] 写 ${f}`);
  await checkErrors(page, TAG);
  summary(TAG);
}
