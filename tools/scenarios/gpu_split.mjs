/* 舞台底座 GPU 帧账拆分（图形程序 2026-11-21，第一幕门槛：集显中档 1600×900 整帧 ≤ 6 ms / 底座 ≤ 4.8 ms）。
 * 运行：IGPU=1 Q=mid W=1600 H=900 node tools/run.mjs gpu_split（一个浏览器，约 3 分钟）。
 * 每一项"全开 / 关掉 X"同会话交替 3 轮，每次背靠背 30 帧 + readPixels（热机后 5 次取中位）。
 * 关掉的手段：debugLayer(id)（整层不画）、debugWui、debugFlags({ envHold })（环境层不重画 = 复用上一张）、debugFlags({ noBloom })（后期不做泛光 mip）。
 * 产出：work/wui/gpu_split_<igpu|dgpu>_<W>x<H>_<Q>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, checkErrors, open, idle, park, summary } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'work', 'wui');
fs.mkdirSync(OUT, { recursive: true });

export default async function (page, c) {
  watchConsole(page);
  // BOSS=B2c（等）：按第二幕局内入口开这场首领战（同 act2_perf / lamp_batch），拆它的底座帧；另加逐个演员关掉的项
  const BOSS = process.env.BOSS || '';
  if (BOSS) {
    const u = new URL(page.url());
    await page.goto(u.origin + '/?speed=1' + (process.env.Q ? '&quality=' + process.env.Q : ''));
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
    await page.evaluate((enc) => {
      const R = window.__run, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.act = 2; run.steps = []; run.step = { t: 'battle', kind: 'boss', enc, tag: '' };
      R.app.startRun(run);
    }, BOSS);
    await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, BOSS, { timeout: 30000 });
  } else await open(page, 'enc=H1&seed=2&speed=1' + (process.env.Q ? '&quality=' + process.env.Q : ''));
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
  await park(page); await idle(page, 30000); await page.waitForTimeout(2000);
  const info = await page.evaluate(() => { const g = window.__tsStage, gl = g.gl, e = gl.getExtension('WEBGL_debug_renderer_info'); return { layers: g.stats().layers, quality: g.quality, canvas: g.stats().canvas, gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '' }; });
  c.log('[info]', JSON.stringify(info));
  const bench = () => page.evaluate(() => { const g = window.__tsStage; const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; });
  await page.evaluate(() => { const g = window.__tsStage; g.bench(30); g.bench(30); g.bench(30); });
  const set = (what, off) => page.evaluate(([what, off]) => {
    const g = window.__tsStage;
    if (what === 'env') return g.debugFlags({ envHold: off });
    if (what === 'bloom') return g.debugFlags({ noBloom: off });
    if (what === 'wui') return g.debugWui(off);
    if (what.startsWith('actor:')) { const a = globalThis.__tsActorRenderer.actors.find((x) => x.id === what.slice(6)); if (a) a.setAlpha(off ? 0 : 1); return; }
    if (what === 'vfx') { g.debugVfx(off); for (const id of ['vfx-under', 'vfx-over']) g.debugLayer(id, off); return; }
    for (const id of what.split('+')) g.debugLayer(id, off);
  }, [what, off]);
  const items = ['env', 'bloom', 'actors', 'vfx', 'wui', 'fill-particles', 'fill2-under+fill2-over', 'intentLines+constBoard'];
  if (BOSS) { for (const id of await page.evaluate(() => globalThis.__tsActorRenderer.actors.map((a) => a.id))) items.push('actor:' + id); for (const id of info.layers) if (!items.some((x) => x.split('+').includes(id))) items.push(id); }
  const out = { info, items: {} };
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[(s.length - 1) >> 1]; };
  out.full = await bench();
  for (const it of items) {
    const on = [], off = [];
    for (let r = 0; r < 3; r++) { await set(it, false); on.push(await bench()); await set(it, true); off.push(await bench()); }
    await set(it, false);
    const row = { on: +med(on).toFixed(3), off: +med(off).toFixed(3) };
    row.cost = +(row.on - row.off).toFixed(3);
    out.items[it] = row;
    c.log(`[gpu] ${it}: 全开 ${row.on} ms / 关掉 ${row.off} ms → 这一项 ${row.cost} ms`);
  }
  // 只剩"环境复制 + 后期"：全部层关 + 环境不重画 + 无泛光
  await page.evaluate(() => { const g = window.__tsStage; for (const id of g.stats().layers) g.debugLayer(id, true); g.debugWui(true); g.debugVfx(true); g.debugFlags({ envHold: true, noBloom: true }); });
  out.floor = +(await bench()).toFixed(3);
  await page.evaluate(() => { const g = window.__tsStage; for (const id of g.stats().layers) g.debugLayer(id, false); g.debugWui(false); g.debugVfx(false); g.debugFlags({ envHold: false, noBloom: false }); });
  out.full2 = +(await bench()).toFixed(3);
  c.log(`[gpu] 全开 ${out.full.toFixed(3)} / ${out.full2} ms；只剩复制 + 后期 ${out.floor} ms`);
  const vp = page.viewportSize();
  fs.writeFileSync(path.join(OUT, `gpu_split_${BOSS ? BOSS + '_' : ''}${process.env.IGPU ? 'igpu' : 'dgpu'}_${vp.width}x${vp.height}_${process.env.Q || 'auto'}.json`), JSON.stringify(out, null, 1));
  check('拆账跑完', Object.keys(out.items).length === items.length);
  await checkErrors(page, 'gpu_split');
  summary('gpu_split');
}
