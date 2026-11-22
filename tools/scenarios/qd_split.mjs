/* 千灯（B2c）演员帧耗细拆（图形程序 2026-11-22）：同会话交替，包一层演员的 _draw 换掉 R（只滤掉某些部件的 draw），看各段的 GPU 帧耗。
 * 运行：IGPU=1 Q=mid W=1600 H=900 node tools/run.mjs qd_split
 * 项：lamps = 不画灯件合批那一次；body = 不画身体网格；parts = 什么部件都不画（整体着色那一遍照样按包围盒跑，只剩它 + scratch 清）；
 *     actor = 整个千灯不画（setAlpha 0）。 */
import { check, summary, watchConsole, idle, park } from './battle_lib.mjs';

export default async function (page, c) {
  watchConsole(page);
  const Q = process.env.Q || '';
  const u = new URL(page.url());
  await page.goto(u.origin + '/?speed=1' + (Q ? '&quality=' + Q : ''));
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
  await page.evaluate((enc) => {
    const R = window.__run, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.act = 2; run.steps = []; run.step = { t: 'battle', kind: 'boss', enc, tag: '' };
    R.app.startRun(run);
  }, process.env.BOSS || 'B2c');
  await page.waitForFunction(() => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
  await idle(page, 30000); await park(page); await page.waitForTimeout(2000);
  const info = await page.evaluate((id) => {
    const r = globalThis.__tsActorRenderer, a = r.actors.find((x) => x.id === id);
    const orig = a._draw;
    globalThis.__qdMode = '';
    a._draw = function (R, V) {
      const m = globalThis.__qdMode;
      if (!m) return orig(R, V);
      const W = Object.create(R);
      W.draw = function (inst, img, ...rest) {
        const isLamp = !!(img && img.mipCopies), isBody = !isLamp && inst.mesh && inst.mesh.nv > 100;
        if (m.startsWith('parts') || (m === 'lamps' && isLamp) || (m === 'body' && isBody)) return;
        return R.draw(inst, img, ...rest);
      };
      return orig(W, V);
    };
    const ob = a._box;
    a._box = function (out) { const r = ob(out); const m = globalThis.__qdMode || ''; if (m.includes('tiny')) { const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2; r[0] = cx; r[2] = cx + 2; r[1] = cy; r[3] = cy + 2; } return r; };
    const b = new Float32Array(4); a._box(b);
    return { box: Array.from(b).map((x) => Math.round(x)) };
  }, process.env.BODY || 'qiandeng');
  c.log('[box]', JSON.stringify(info));
  const bench = () => page.evaluate(() => { const g = window.__tsStage; const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; });
  await page.evaluate(() => { const g = window.__tsStage; g.bench(30); g.bench(30); });
  const set = (m) => page.evaluate(([m, id]) => {
    const a = globalThis.__tsActorRenderer.actors.find((x) => x.id === id);
    if (m === 'actor') { globalThis.__qdMode = ''; a.setAlpha(0); } else { a.setAlpha(1); globalThis.__qdMode = m; }
  }, [m, process.env.BODY || 'qiandeng']);
  const med = (a) => a.slice().sort((x, y) => x - y)[1];
  for (const m of (process.env.MODES || 'lamps,body,parts,tiny,parts+tiny,actor').split(',')) {
    const on = [], off = [];
    for (let r = 0; r < 3; r++) { await set(''); on.push(await bench()); await set(m); off.push(await bench()); }
    await set('');
    c.log(`[qd] ${m}: 全开 ${med(on).toFixed(3)} / 去掉 ${med(off).toFixed(3)} → ${(med(on) - med(off)).toFixed(3)} ms`);
  }
  check('拆完', true);
  summary('qd_split');
}
