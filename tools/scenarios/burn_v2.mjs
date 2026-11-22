/* 灼烧 v2（余烬热染）+ 易伤 v2 实拍与帧账（战斗视觉岗 2026-11-22；制作人选 B，并同意一起优化易伤）
 * 运行：W=1280 H=720 node tools/run.mjs burn_v2（一个浏览器，约 1 分钟；IGPU=1 Q=mid W=1600 H=900 量集显帧耗；BURN_SKETCH=<目录> 另存 jpg）
 * 调试战斗（?enc=E1&quality=mid），藏起场上演员、世界层 UI 和 DOM，在同一块战斗地面上摆 4 只不同体型的敌人：孢子菇（S）/ 草原掠食者（M）/ 日衡（L，白瓷）/ 纬·维迦（B，人形首领），
 *   镜头：灼烧 1 / 3 / 6 层、易伤 1 / 3 / 5 层、灼烧 3 + 易伤 2 叠加、首领三种近看、状态并列（虚弱 / 易伤 / 星痕 / 灼烧）、无状态底图。
 *   帧耗：4 只全部灼烧 6 层 / 全部易伤 / 不带状态，同会话交替 4 轮、每轮 5×bench(30) 取中位。
 * 断言：无运行错误；灼烧 / 易伤都真的画了世界层精灵（余烬 / 碎晶，图集已就绪）。
 * 产出：work/shots/burn_v2/<尺寸及显卡标记>/<镜头>.png、work/burn_v2/report_<尺寸及显卡标记>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, open, summary } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const archive = process.env.BURN_CAPTURE_DIR ? path.resolve(process.env.BURN_CAPTURE_DIR) : null;
const OUTD = archive || path.join(ROOT, 'work', 'burn_v2');
const SHOTS = archive ? path.join(archive, 'shots') : path.join(ROOT, 'work', 'shots', 'burn_v2');
const SKETCH = process.env.BURN_SKETCH ? path.resolve(process.env.BURN_SKETCH) : null;
const CAST = [
  { ref: 'bv0', id: 'spore', cls: 'S', x: 175 },
  { ref: 'bv1', id: 'stalker', cls: 'M', x: 455 },
  { ref: 'bv2', id: 'hengSun', cls: 'L', x: 830 },
  { ref: 'bv3', id: 'vegaWeft', cls: 'B', x: 1270 },
];
const FOOT_Y = 640;

export default async function (page) {
  watchConsole(page);
  const vp = page.viewportSize(), k = vp.width / 1600;
  const sample = `${vp.width}x${vp.height}${process.env.IGPU ? '_igpu' : ''}`;
  const shotDir = path.join(SHOTS, sample);
  for (const d of [OUTD, shotDir, SKETCH]) if (d) fs.mkdirSync(d, { recursive: true });
  const report = { when: new Date().toISOString(), viewport: vp, igpu: !!process.env.IGPU, shots: [], sprites: {} };
  await open(page, 'enc=E1&seed=1&quality=mid');
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready && globalThis.__tsActorRenderer, null, { timeout: 30000 });
  // 只留全局舞台的画布：body 整体 visibility:hidden，最大那张画布单独 visible（手牌、HUD、"将受"预告等 DOM 都藏起来）
  await page.evaluate(() => {
    const cs = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height);
    document.body.style.visibility = 'hidden'; if (cs[0]) cs[0].style.visibility = 'visible';
  });
  report.info = await page.evaluate(async ({ CAST, FOOT_Y }) => {
    const r = globalThis.__tsActorRenderer, gs = window.__tsStage, vfx = gs.vfx;
    const Lay = await import('/src/battle/layout.js');
    for (const a of r.actors) a.setVisible(false);
    gs.debugWui(true);
    const atlasReadyAtStart = vfx.atlasReady;
    vfx.atlasData();   // 自建场景一开始就摆状态：先把空闲分片的图集补完（游戏里由 onAtlasReady 补画，见 atlas_probe）
    const A = {};
    for (const c of CAST) {
      const a = await r.loadActor(c.id, { ref: c.ref });
      a.place({ x: c.x, y: FOOT_Y, s: 1, face: -1, figH: Lay.ECLS[c.cls].figH });
      A[c.ref] = a;
    }
    // 世界层附着按挂点画：这几只不在战斗的单位表里，挂点直接问演员；战斗的特效视图第一次更新时会把挂点函数换回自己的（ensureGpu），每次摆状态前重设
    const anchor = () => { vfx.setAnchor((ref, part, out) => { const a = A[ref]; return !!(a && a.getAnchor(part, out)); }); vfx.setScale(() => 1); };
    anchor();
    const mine = new Set(Object.values(A));
    window.__bv = {
      A,
      units: (m) => { anchor(); for (const c of CAST) vfx.setUnit(c.ref, m[c.ref] || null); gs.kick(); },
      hide: () => { for (const a of r.actors) if (!mine.has(a)) a.setVisible(false); },
      settle: () => new Promise((f) => { anchor(); gs.kick(); requestAnimationFrame(() => requestAnimationFrame(() => f())); }),
      sprites: () => { const c = vfx.counts; return c.over + c.under; },
    };
    const gl = gs.actorHost().mesh.gl;
    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = rendererInfo ? gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL) : null;
    return { gpu, quality: gs.stats().quality || null, atlasReadyAtStart };
  }, { CAST, FOOT_Y });
  const all = (st) => Object.fromEntries(CAST.map((c) => [c.ref, st]));
  const wideClip = { x: 0, y: Math.round(150 * k), width: vp.width, height: Math.round(560 * k) };
  const bossClip = { x: Math.round(1020 * k), y: Math.round(150 * k), width: Math.round(520 * k), height: Math.round(560 * k) };
  const shot = async (name, units, clip = wideClip) => {
    await page.evaluate((u) => { window.__bv.hide(); window.__bv.units({}); window.__bv.units(u); }, units);
    await page.waitForTimeout(900);   // 引燃脉冲 0.45 s 衰减完
    await page.evaluate(() => window.__bv.settle());
    const file = path.join(shotDir, `${name}.png`);
    await page.screenshot({ path: file, clip });
    if (SKETCH) await page.screenshot({ path: path.join(SKETCH, `v2_${name}.jpg`), type: 'jpeg', quality: 86, clip });
    report.shots.push(file);
    report.sprites[name] = await page.evaluate(() => window.__bv.sprites());
    if (process.env.DEBUG) console.log('[burn_v2] dbg ' + name + ' ' + JSON.stringify(await page.evaluate(() => { const g = window.__tsStage, v = g.vfx, pk = v.pack(), I = v.inst, F = v.stride; return { ar: v.atlasReady, st: g.stats().still, fr: g.stats().frames, layers: g.stats().layers, n: [pk.nUnder, pk.nLow, pk.nHigh], sp0: pk.nUnder + pk.nLow + pk.nHigh ? [0, 1, 2, 3, 5, 11].map((k) => +I[k].toFixed(1)) : null, tm: v.tagMask, q: v.quality }; })));
  };
  await shot('base', {});
  await shot('burn1', all({ burn: 1 }));
  await shot('burn3', all({ burn: 3 }));
  await shot('burn6', all({ burn: 6 }));
  await shot('vuln1', all({ vuln: 1 }));
  await shot('vuln3', all({ vuln: 3 }));
  await shot('vuln5', all({ vuln: 5 }));
  await shot('both', all({ burn: 3, vuln: 2 }));
  await shot('boss_burn', { bv3: { burn: 4 } }, bossClip);
  await shot('boss_vuln', { bv3: { vuln: 2 } }, bossClip);
  await shot('boss_both', { bv3: { burn: 4, vuln: 2 } }, bossClip);
  await shot('mix', { bv0: { weak: 1 }, bv1: { vuln: 2 }, bv2: { p1: 2, p2: 1 }, bv3: { burn: 3 } });
  check('灼烧画了余烬精灵（4 只 × 3 层）', report.sprites.burn3 >= 4 * 7, report.sprites);
  check('易伤画了脚下环 + 层数碎晶（4 只 × 3 层 = 4 × 4 个）', report.sprites.vuln3 >= 16 && report.sprites.vuln1 >= 8 && report.sprites.vuln3 > report.sprites.vuln1, report.sprites);
  report.bench = await page.evaluate(() => {
    const g = window.__tsStage, bv = window.__bv;
    const set = (st) => bv.units(st ? { bv0: st, bv1: st, bv2: st, bv3: st } : {});
    const med = () => { const a = []; for (let i = 0; i < 5; i++) a.push(g.bench(30)); a.sort((x, y) => x - y); return a[2]; };
    set({ burn: 6 }); g.bench(30); g.bench(30); g.bench(30);
    const rows = [];
    for (let i = 0; i < 4; i++) { set({ burn: 6 }); const b = med(); set({ vuln: 3 }); const v = med(); set(null); const o = med(); rows.push([b, v, o]); }
    const m = (j) => { const a = rows.map((x) => x[j]).sort((x, y) => x - y); return +((a[1] + a[2]) / 2).toFixed(3); };
    const md = (j) => { const a = rows.map((x) => x[j] - x[2]).sort((x, y) => x - y); return +((a[1] + a[2]) / 2).toFixed(3); };
    return { burn: m(0), vuln: m(1), off: m(2), dBurn: md(0), dVuln: md(1), rows: rows.map((x) => x.map((v) => +v.toFixed(3))) };
  });
  console.log(`[burn_v2] 帧耗（${report.info.gpu || '?'}，${report.info.quality}）：不带状态 ${report.bench.off} ms；灼烧 6 层 ${report.bench.burn}（+${report.bench.dBurn}）；易伤 ${report.bench.vuln}（+${report.bench.dVuln}）`);
  const errs = await page.evaluate(() => (window.__errors || []).slice());
  check('无运行错误', errs.length === 0, errs.slice(0, 3));
  fs.writeFileSync(path.join(OUTD, `report_${sample}.json`), JSON.stringify(report, null, 1));
  summary('burn_v2');
}
