/* 战场精修小样（场景 / 渲染美术 2026-11-23）：四幕代表战场 × 两种尺寸的定格截图 + 战斗中（命中点光峰值）截图 + 集显帧耗开 / 关交替。
 * 运行（在 twin-spire 下，占一个浏览器槽位）：
 *   node tools/run.mjs stage_look                         现状 + 精修各拍一遍（LOOKS=v1 只拍现状；LOOKS=v2 只拍精修）
 *   SL_OUT=<目录> node tools/run.mjs stage_look           截图另存一份 jpg 到该目录（小样页用）
 *   IGPU=1 SL_MODE=bench W=1600 H=900 node tools/run.mjs stage_look   只量帧耗：同一页 setLook v1 / v2 交替 5 轮，报中位数（mid 档，Q= 可改）
 * 产出：work/shots/stagelook/<look>_<战场>_<宽>.png、<look>_fight_1600.png；bench → work/stagelook/bench_<gpu>_<宽>x<高>_<档>.json。
 * 战场：第一幕 H1（普通）/ 第二幕 HA2（普通）/ 第三幕 HB1（普通）/ 终幕 B4（首领 经纬）。定格：星潮时间 t = 3.0、舞台 setActive(false)。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, summary, watchConsole, checkErrors, idle, park, state } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots', 'stagelook');
const OUT = path.join(ROOT, 'work', 'stagelook');
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const EXT = process.env.SL_OUT || '';
if (EXT) fs.mkdirSync(EXT, { recursive: true });

export const FIELDS = [
  { key: 'a1', act: 1, enc: 'H1', kind: 'fight', name: '第一幕 · 翠澜星 · 普通（晶背甲兽 + 孢子菇）' },
  { key: 'a2', act: 2, enc: 'HA2', kind: 'fight', name: '第二幕 · 暮阶星 · 普通（守阶偶 + 阶蜥 + 灯灵）' },
  { key: 'a3', act: 3, enc: 'HB1', kind: 'fight', name: '第三幕 · 渊冰星 · 普通（灯鮟鱇 + 荧鳞鱼 + 冰魄）' },
  { key: 'a4', act: 4, enc: 'B4', kind: 'boss', name: '终幕 · 织星者核心 · 首领（经纬）' },
];
const SIZES = [[1600, 900], [1280, 720]];

async function battle(page, f, look) {
  await page.evaluate(([f, look]) => {
    const R = window.__run, A = R.app;
    const run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.act = f.act; run.steps = []; run.step = { t: 'battle', kind: f.kind, enc: f.enc, tag: '' };
    if (window.__tsStage && window.__tsStage.setLook) window.__tsStage.setLook(look);
    A.startRun(run);
  }, [f, look]);
  await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, f.enc, { timeout: 30000 });
  await page.waitForFunction(() => window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().warp === 1, null, { timeout: 20000 }).catch(() => {});
  await idle(page, 30000).catch(() => {});
  // 首领登场切入：跳过
  await page.evaluate(() => { try { if (window.__cutin && window.__cutin.busy()) window.__cutin.skip(); } catch (e) { /* */ } });
  if (look === 'v2') await page.waitForFunction(() => window.__tsStage.lookStats().on, null, { timeout: 30000 }).catch(() => {});   // v2 程序并行编译完
  await idle(page, 30000).catch(() => {});
  // quickBattle 不经地图跃迁（局内是 battle_bridge.warpIn 带 cfg.act 切色板）：这里按同一口径补一次本幕色板
  await page.evaluate((n) => { const g = window.__tsStage; if (g.params.act !== String(n)) g.setParams({ act: n }); }, f.act);
  await park(page);
  await page.waitForTimeout(1200);
}
async function freeze(page) {
  await page.evaluate(() => { const g = window.__tsStage; g.setActive(true); g.debug({ t: 3.0 }); g.setActive(false); g.debug({ t: 3.0 }); });
  await page.waitForTimeout(150);
}
async function unfreeze(page) { await page.evaluate(() => window.__tsStage.setActive(true)); }
async function snap(page, c, name) {
  const f = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: f });
  if (EXT) await page.screenshot({ path: path.join(EXT, name + '.jpg'), type: 'jpeg', quality: 86 });
  if (process.env.SL_CANVAS) await page.locator('canvas.ts-gstage').screenshot({ path: path.join(SHOTS, name + '_c.png') });   // 只要舞台画布（不带 DOM 界面），调背景用
  c.log('shot', f);
}

/** 命中点光峰值定格（同 battle_unified ③）。 */
const holdOnLight = (page, minLv) => page.evaluate((minLv) => new Promise((res) => {
  const g = window.__tsStage, t0 = performance.now();
  let seen = -1, peak = 0;
  const f = () => {
    let lv = 0; for (let i = 0; i < 4; i++) lv = Math.max(lv, g.lights.pos[i * 4 + 3]);
    if (lv > peak) peak = lv;
    const fr = g.stats().frames;
    if (seen < 0 && lv >= minLv) seen = fr;
    if (seen >= 0 && fr > seen + 1) { g.setActive(false); return res({ lv: +lv.toFixed(2), peak: +peak.toFixed(2) }); }
    if (performance.now() - t0 > 9000) return res(null);
    requestAnimationFrame(f);
  };
  f();
}), minLv);

async function fight(page, c, look) {
  const S0 = await state(page);
  const card = S0.players.p1.hand.find((h) => h.id === 'starMark') || S0.players.p1.hand.find((h) => h.id === 'strike') || S0.players.p1.hand[0];
  const foe = S0.enemies.find((e) => e.alive);
  const lp = holdOnLight(page, 0.45);
  await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: t }), [card.uid, foe.id]);
  const L = await lp;
  check(`[${look}] 战斗中：命中点光亮起`, !!L, L);
  await snap(page, c, `${look}_fight_1600`);
  await unfreeze(page);
  await idle(page, 30000).catch(() => {});
}

async function bench(page, c) {
  const q = process.env.Q || 'mid';
  const list = process.env.SL_FIELD != null ? [FIELDS[+process.env.SL_FIELD] || FIELDS[0]] : FIELDS;
  await page.evaluate((q) => window.__tsStage.setQuality(q), q);
  const all = {};
  for (const f of list) {
    await battle(page, f, 'v2');   // 先让 v2 程序编好（battle() 里等 lookStats().on）
    const r = await page.evaluate(async () => {
      const g = window.__tsStage, out = { v1: [], v2: [], v2env: [] };   // v2env = v2 但前景 / 粒子两层关掉（拆账：只剩环境里的差别）
      const gl = g.gl, e = gl.getExtension('WEBGL_debug_renderer_info');
      g.setLook('v1'); g.bench(30); g.bench(30); g.bench(30);
      for (let i = 0; i < 5; i++) for (const L of ['v1', 'v2', 'v2env']) {   // 开 / 关交替，各取 5 次中位
        const off = L === 'v2env';
        g.debugLayer('look2-far', off); g.debugLayer('look2-near', off);
        g.setLook(L === 'v1' ? 'v1' : 'v2'); g.renderNow(); g.bench(10);
        out[L].push(g.bench(30));
      }
      g.debugLayer('look2-far', false); g.debugLayer('look2-near', false);
      // 烘焙一次的真耗时（GPU 同步到 readPixels）：换幕键失效后背靠背画一帧
      const px = new Uint8Array(4);
      g.setLook('v2'); g.renderNow(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now(); g.setStageTag({ boss: !g.lookStats().boss }); g.renderNow(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const bakeMs = performance.now() - t0;
      g.setStageTag({ boss: !g.lookStats().boss }); g.renderNow();
      const med = (a) => a.slice().sort((x, y) => x - y)[2];
      g.setLook('v1');
      return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '', quality: g.stats().quality, canvas: g.stats().canvas, v1: med(out.v1), v2: med(out.v2), v2env: med(out.v2env), bakeFrameMs: +bakeMs.toFixed(2), runs: out };
    });
    r.delta = +(r.v2 - r.v1).toFixed(3);
    c.log('[bench]', f.key, JSON.stringify({ v1: r.v1, v2: r.v2, v2env: r.v2env, delta: r.delta, bakeFrameMs: r.bakeFrameMs, gpu: r.gpu, q: r.quality }));
    all[f.key] = r;
  }
  const vp = page.viewportSize();
  fs.writeFileSync(path.join(OUT, `bench_${process.env.IGPU ? 'igpu' : 'dgpu'}_${vp.width}x${vp.height}_${q}.json`), JSON.stringify(all, null, 1));
}

export default async function (page, c) {
  watchConsole(page);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  if (process.env.SL_MODE === 'bench') { await bench(page, c); summary('stage_look'); return; }
  const looks = (process.env.LOOKS || 'v1,v2').split(',');
  const only = process.env.SL_ONLY ? process.env.SL_ONLY.split(',') : null;
  for (const look of looks) {
    for (const f of FIELDS) {
      if (only && only.indexOf(f.key) < 0) continue;
      await page.setViewportSize({ width: 1600, height: 900 });
      await battle(page, f, look);
      for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(500);
        await park(page);
        await freeze(page);
        await snap(page, c, `${look}_${f.key}_${w}`);
        await unfreeze(page);
      }
      await page.setViewportSize({ width: 1600, height: 900 });
      await page.waitForTimeout(400);
      if (f.key === 'a1') await fight(page, c, look);
      const st = await page.evaluate(() => Object.assign(window.__tsStage.stats(), { look: window.__tsStage.lookStats ? window.__tsStage.lookStats() : null }));
      c.log('[stage]', look, f.key, JSON.stringify({ act: st.act, scene: st.scene, quality: st.quality, look: st.look }));
    }
  }
  // 回退：低画质一律现状（v2 不生效、旧填充层照常）
  const low = await page.evaluate(async () => { const g = window.__tsStage, q0 = g.quality; g.setLook('v2'); g.setQuality('low'); g.renderNow(); const r = { look: g.look, on: g.lookStats().on }; g.setQuality(q0); g.renderNow(); return Object.assign(r, { back: g.look }); });
  check('低画质回退现状（要了 v2 也是 v1）', low.look === 'v1' && low.on === false, low);
  await checkErrors(page, 'stage_look');
  summary('stage_look');
}
