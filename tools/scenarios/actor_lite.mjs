/* 演员整体着色免状态变体（FS_ACTOR_LITE，stage.js litActor，图形程序 2026-11-22）：同会话开 / 关（debugFlags({ fullActorFs })）对照。
 * 运行：W=1600 H=900 node tools/run.mjs actor_lite                     逐像素对照（第二幕千灯 B2c + 第一幕 H1，定格）+ 帧耗 A/B
 *       IGPU=1 Q=mid W=1600 H=900 BENCH_ONLY=1 node tools/run.mjs actor_lite   只量集显帧耗
 * 判定：开 / 关两张定格逐像素 max ≤ 2/255（同 env_shot）；同设置重拍噪声为 0。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../png.mjs';
import { check, summary, watchConsole, checkErrors, idle, park } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const Q = process.env.Q || '', BO = !!process.env.BENCH_ONLY;
const FLAGS = (process.env.FLAG || 'fullActorFs').split(',');   // 关掉哪些优化做对照（debugFlags 的键，true = 回到优化前）

export default async function (page, c) {
  watchConsole(page);
  const vp = page.viewportSize(), TAG = `${vp.width}x${vp.height}`;
  const u = new URL(page.url());
  await page.goto(u.origin + '/?speed=1' + (Q ? '&quality=' + Q : ''));
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });

  async function battle(enc, act, kind) {
    await page.evaluate(([enc, act, kind]) => {
      const R = window.__run, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.act = act; run.steps = []; run.step = { t: 'battle', kind, enc, tag: '' };
      R.app.startRun(run);
    }, [enc, act, kind]);
    await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc && window.__ts.state().phase === 'player', enc, { timeout: 30000 }).catch(() => {});
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
    await idle(page, 30000); await park(page); await page.waitForTimeout(1500);
  }
  const cmp = (fa, fb) => {
    const A = readPng(fa), B = readPng(fb);
    let mx = 0, n2 = 0;
    for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d > mx) mx = d; if (d > 2) n2++; }
    return { mx, n2, same: A.w === B.w && A.h === B.h };
  };
  async function pixelAB(name, prep) {
    await page.evaluate((prep) => {
      const r = globalThis.__tsActorRenderer, g = window.__tsStage;
      r.setSpeed(0);
      if (prep === 'soul') { const a = r.actors.find((x) => x.id === 'gunner'); if (a) a.setState && a.setState('down'); }
      g.setActive(false); g.debugWui(true);
      g.debug({ t: 3, still: true }); g.debug({ t: 3, still: true });
    }, prep || '');
    const files = {};
    for (const k of ['on', 'off', 'on2']) {
      await page.evaluate(([off, F]) => { const g = window.__tsStage; const o = {}; for (const f of F) o[f] = off; g.debugFlags(o); g.debug({ t: 3, still: true }); }, [k === 'off', FLAGS]);
      await page.waitForTimeout(150);
      files[k] = path.join(SHOTS, `actor_lite_${TAG}_${name}_${k}.png`);
      await page.locator('canvas.ts-gstage').screenshot({ path: files[k] });
    }
        await page.evaluate((F) => { const g = window.__tsStage; const o = {}; for (const f of F) o[f] = false; g.debugFlags(o); g.debugWui(false); globalThis.__tsActorRenderer.setSpeed(1); g.setActive(true); }, FLAGS);
    const r = cmp(files.on, files.off), noise = cmp(files.on, files.on2);
    c.log(`[pixel] ${name}：优化开 vs 关 max ${r.mx}/255，>2 的 ${r.n2}；重拍噪声 max ${noise.mx}`);
    check(`${TAG} ${name}：优化开关逐像素一致（max ${r.mx}/255）`, r.same && r.mx <= 2 && noise.mx <= 2, { r, noise });   // 星魂态有逐帧微光，重拍本身有 ≤ 1/255 的抖动
  }
  const benchAB = (name) => page.evaluate((F) => {
    const set = (v) => { const o = {}; for (const f of F) o[f] = v; window.__tsStage.debugFlags(o); };
    const g = window.__tsStage, m5 = () => { const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; };
    g.bench(30); g.bench(30);
    const rounds = [];
    for (let r = 0; r < 3; r++) { set(true); const off = m5(); set(false); const on = m5(); rounds.push({ off: +off.toFixed(3), on: +on.toFixed(3) }); }
    const s = (k) => rounds.map((x) => x[k]).sort((a, b) => a - b)[1];
    return { rounds, off: s('off'), on: s('on'), quality: g.stats().quality };
  }, FLAGS).then((b) => { c.log(`[bench] ${name} 优化关 ${b.off} ms → 开 ${b.on} ms（${b.quality}）rounds ${JSON.stringify(b.rounds)}`); return b; });

  await battle('B2c', 2, 'boss');
  if (!BO) await pixelAB('B2c');
  await park(page); await page.waitForTimeout(500);
  await benchAB('B2c');
  await battle('H1', 1, 'fight');
  if (!BO) { await pixelAB('H1'); await pixelAB('H1_soul', 'soul'); }
  await park(page); await page.waitForTimeout(500);
  await benchAB('H1');
  await checkErrors(page, TAG);
  summary('actor_lite ' + TAG);
}
