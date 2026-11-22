/* 千灯灯件合批（图形程序 2026-11-22）：同一会话里合批开 / 关（globalThis.__tsPartBatchOff）对照。
 * 运行：W=1600 H=900 node tools/run.mjs lamp_batch                 逐像素对照（灯数 8 / 4.5（灭到一半）/ 2，阶段一 + 阶段二）+ draw 数 + 帧耗 A/B
 *       IGPU=1 Q=mid W=1600 H=900 BENCH_ONLY=1 node tools/run.mjs lamp_batch   只量集显中档帧耗（不截图）
 * 截图 work/shots/lamp_batch_<尺寸>_<阶段>_<灯数>_{on,off}.png；结果 work/act2_perf/lamp_batch_<igpu|dgpu>_<尺寸>_<档>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planBoss } from '../integ/boss_plan.mjs';
import { readPng } from '../png.mjs';
import { check, summary, watchConsole, checkErrors, idle, park } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots'), OUT = path.join(ROOT, 'work', 'act2_perf');
const Q = process.env.Q || '', BO = !!process.env.BENCH_ONLY;

export default async function (page, c) {
  watchConsole(page);
  const vp = page.viewportSize(), TAG = `${vp.width}x${vp.height}`;
  const u = new URL(page.url());
  await page.goto(u.origin + '/?speed=1' + (Q ? '&quality=' + Q : ''));
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
  await page.evaluate(() => {
    const R = window.__run, A = R.app;
    const run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.act = 2; run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B2c', tag: '' };
    A.startRun(run);
  });
  await page.waitForFunction(() => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === 'B2c', null, { timeout: 30000 });
  await page.waitForFunction(() => window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
  await idle(page, 30000); await park(page); await page.waitForTimeout(1200);
  const res = { when: new Date().toISOString(), viewport: vp, igpu: !!process.env.IGPU, q: Q || 'auto', p1: {}, p2: {} };
  res.gpu = await page.evaluate(() => {
    const gl = window.__tsStage.gl;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  const budgetRun = BO && res.igpu && Q === 'mid' && TAG === '1600x900';
  // 项目帧账的对照机为 UHD 630。Chromium 的低功耗启动参数只表达偏好。
  const budgetAdapter = /\bUHD(?:\(TM\))?(?:\s+Graphics)?\s+630\b/i.test(res.gpu);
  if (budgetRun) check('4.5 ms 帧账使用基线显卡 UHD 630', budgetAdapter, res.gpu);

  const drawsAB = () => page.evaluate(async () => {
    const r = globalThis.__tsActorRenderer, g = window.__tsStage, out = {};
    for (const off of [true, false]) { globalThis.__tsPartBatchOff = off; g.bench(2); out[off ? 'off' : 'on'] = r.stats().draws; }
    globalThis.__tsPartBatchOff = false;
    return out;
  });
  const benchAB = () => page.evaluate(() => {
    const g = window.__tsStage, m5 = () => { const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; };
    g.bench(30); g.bench(30);
    const rounds = [];
    // 改前 / 改后整体对照：灯件合批（__tsPartBatchOff）+ 无附着演员的免状态着色（debugFlags fullActorFs）一起开关；另记只关合批的一列
    const set = (off, lampOnly) => { globalThis.__tsPartBatchOff = off; g.debugFlags({ fullActorFs: off && !lampOnly }); };
    for (let r = 0; r < 3; r++) { set(true); const off = m5(); set(true, true); const lampOff = m5(); set(false); const on = m5(); rounds.push({ off: +off.toFixed(3), lampOff: +lampOff.toFixed(3), on: +on.toFixed(3) }); }
    set(false);
    const s = (k) => rounds.map((x) => x[k]).sort((a, b) => a - b)[1];
    return { rounds, off: s('off'), lampOff: s('lampOff'), on: s('on'), quality: g.stats().quality };
  });
  /** 定格：演员速度 0、舞台停循环，按 t 画一帧；灯数 v（snap）；合批开 / 关各截一张舞台画布，逐像素比。 */
  async function pixelAB(phase, body, v) {
    const name = `${phase}_${String(v).replace('.', '_')}`;
    const previous = await page.evaluate(([body, v]) => {
      const r = globalThis.__tsActorRenderer, g = window.__tsStage;
      const previous = { speed: r.speedNow, still: g.still };
      r.setSpeed(0);
      const a = r.actors.find((x) => x.id === body);
      if (!a) throw new Error('缺少演员 ' + body);
      a.react('level', { v, snap: true });
      r.layer.update(0);   // debug() 只绘制，必须先将灯数写入本帧的骨骼矩阵。
      g.setActive(false);
      for (const id of g.stats().layers) if (id !== 'actors') g.debugLayer(id, true);   // 只留环境 + 演员（世界层 UI、特效、粒子不画）
      g.debugWui(true);
      g.debug({ t: 3, still: true }); g.debug({ t: 3, still: true });   // 先空画两帧（定格落稳）
      return previous;
    }, [body, v]);
    const files = {};
    for (const k of ['on', 'off', 'on2']) {
      await page.evaluate((off) => { globalThis.__tsPartBatchOff = off; window.__tsStage.debug({ t: 3, still: true }); }, k === 'off');
      await page.waitForTimeout(150);
      const f = path.join(SHOTS, `lamp_batch_${TAG}_${name}_${k}.png`);
      await page.locator('canvas.ts-gstage').screenshot({ path: f });
      files[k] = f;
    }
    await page.evaluate((previous) => {
      globalThis.__tsPartBatchOff = false; const g = window.__tsStage;
      for (const id of g.stats().layers) g.debugLayer(id, false);
      g.debugWui(false); g.debug({ still: previous.still });
      globalThis.__tsActorRenderer.setSpeed(previous.speed); g.setActive(true);
    }, previous);
    const cmp = (fa, fb) => {
      const A = readPng(fa), B = readPng(fb);
      if (A.w !== B.w || A.h !== B.h) throw new Error(`定格图尺寸不同：${A.w}×${A.h} / ${B.w}×${B.h}`);
      let mx = 0, n2 = 0, n8 = 0;
      for (let i = 0; i < A.data.length; i += 4) {
        const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]));
        if (d > mx) mx = d; if (d > 2) n2++; if (d > 8) n8++;
      }
      return { mx, n2, n8 };
    };
    const r = cmp(files.on, files.off), noise = cmp(files.on, files.on2);
    c.log(`[pixel] ${phase} 灯数 ${v}：合批开 vs 关 max ${r.mx}/255，>2 的像素 ${r.n2}，>8 的 ${r.n8}；同设置两帧噪声 max ${noise.mx}，>2 的 ${noise.n2}`);
    return Object.assign(r, { noise });
  }

  async function measure(phase, body) {
    const d = await drawsAB();
    c.log(`[draws] ${phase} 合批关 ${d.off} → 开 ${d.on}`);
    res[phase].draws = d;
    const saved = phase === 'p1' ? 16 : 8;
    check(`${TAG} ${phase}：每帧省 ${saved} 次演员 draw（${d.off} → ${d.on}）`, d.off - d.on === saved, d);
    await park(page);
    await page.waitForTimeout(600);
    const b = await benchAB();
    res[phase].bench = b;
    c.log(`[bench] ${res.gpu} ${phase} 改前（合批关 + 全量着色）${b.off} ms · 只关合批 ${b.lampOff} ms → 改后 ${b.on} ms（${b.quality}）rounds ${JSON.stringify(b.rounds)}`);
    if (budgetRun && budgetAdapter) {
      check(`${phase} 集显中档底座 ≤ 4.5 ms`, b.on > 0 && b.on <= 4.5 && b.quality === 'mid', b);
    }
    if (!BO) {
      for (const v of phase === 'p1' ? [8, 4.5, 2] : [4, 2.5, 1]) {
        const px = await pixelAB(phase, body, v);
        res[phase]['px_' + v] = px;
        check(`${TAG} ${phase} 灯数 ${v}：定格重拍一致且差值在容差内（max ${px.mx}/255，>2 的 ${px.n2} 个）`, px.noise.n2 === 0 && px.mx <= 2, px);
      }
    }
  }

  await measure('p1', 'qiandeng');

  /* —— 阶段二：node 侧规划到转阶段，回放过去（同 act2_perf ③）—— */
  await page.evaluate(() => window.__ts.speed(0));
  const cfg0 = await page.evaluate(() => window.__ts.config());
  const plus = ['starBrand', 'dawnStrike', 'starBrand'];
  await page.evaluate((decks) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 5, decks }), { p1: [...cfg0.decks.p1, ...plus], p2: [...cfg0.decks.p2, ...plus] });
  await idle(page, 30000);
  const cfg = await page.evaluate(() => window.__ts.config());
  const P = planBoss(cfg, { until: 'unlock', max: 900 });
  if (P.at.open > 0) {
    const bad = await page.evaluate(async (cmds) => { for (let i = 0; i < cmds.length; i++) { const r = window.__ts.dispatch(cmds[i]); await window.__ts.idle(); if (!r || r.ok === false) return { i, r }; } return null; }, P.cmds.slice(0, P.at.open));
    await page.evaluate(() => window.__ts.speed(1));
    await idle(page, 30000); await page.waitForTimeout(2500); await park(page);
    const ids = await page.evaluate(() => globalThis.__tsActorRenderer.actors.map((a) => a.id));
    c.log('阶段二演员：', ids.join(' '), bad ? JSON.stringify(bad) : '');
    const reached = check(`${TAG} 转阶段指令全部接受且灯芯 qiandeng2 上场`, !bad && ids.includes('qiandeng2'), { bad, ids });
    if (reached) await measure('p2', 'qiandeng2');
  } else check(`${TAG} node 侧规划走到转阶段`, false, P.at);

  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, `lamp_batch_${process.env.IGPU ? 'igpu' : 'dgpu'}_${TAG}_${Q || 'auto'}${BO ? '_bench' : ''}.json`);
  fs.writeFileSync(f, JSON.stringify(res, null, 1));
  c.log('[lamp_batch] 写', f);
  await checkErrors(page, TAG);
  summary('lamp_batch ' + TAG);
}
