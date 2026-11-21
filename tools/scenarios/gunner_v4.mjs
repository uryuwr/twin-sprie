/* 菲尔 v4 骨骼演员 · 浏览器自检（程序演员岗 2026-11-21；资产 assets/actors/gunner = v4，回退 ?gunnerSd=v2 = assets/actors/gunner_v2）
 * 运行：node tools/run.mjs gunner_v4        （1280×720；W=1600 H=900 另跑一次）
 * 覆盖：
 *   ① 调试战斗 H1（seed 2）缺省加载 v4：菲尔是骨骼演员、模板身高 = v4（figRef 1313）、锚点可读；?gunnerSd=v2 回旧版（figRef 1405）；两版脚底锚点相同（站位不变）；
 *      两版待机截图裁出两位角色左右拼 work/shots/gunner_v4_battle[_1600].png（左 v4 / 右 v2）。
 *   ② v4 下菲尔逐个演 attack / cast / hit / hit 重击 / down / revive：Promise 兑现、__errors 为空。
 *   ③ v4 下打一张双枪点射，子弹飞到半路定格，查子弹在"muzzle 锚点 → 目标"连线上（特效只认锚点，弹道从主枪口出）→ gunner_v4_shot[_1600].png。
 *   ④ 主页（缺省 v4）：两位主角都是骨骼演员、菲尔 muzzle 在视口内 → gunner_v4_home[_1600].png（枪有没有被星盘仪挡住看图，站位归主页岗）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, checkErrors, open, idle, park, state } from './battle_lib.mjs';
import { readPng, writePng } from '../png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `V4 ${VW}x${VH}`;
const SUF = VW === 1280 ? '' : '_' + VW;

const ANCH = (ref) => {
  const r = globalThis.__tsActorRenderer, a = r && r.actors.find((x) => x.ref === ref);
  if (!a) return null;
  const g = (n) => { const o = { x: 0, y: 0 }; return a.getAnchor(n, o) ? [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10] : null; };
  const t = a._dbg && a._dbg.tpl;
  return { foot: g('foot'), head: g('head'), muzzle: g('muzzle'), muzzle2: g('muzzle2'), figRef: t ? Math.round(t.figRef) : null };
};
async function battle(page, q) {
  await open(page, 'enc=H1&seed=2&speed=1' + q);
  await page.evaluate(() => window.__ts.restart({ seed: 2, enc: 'H1', decks: { p1: ['starMark', 'starMark', 'starMark', 'starMark', 'starMark'], p2: ['twinShot', 'twinShot', 'twinShot', 'twinShot', 'twinShot'] } }));
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors') && document.querySelectorAll('[data-ts="actor"][data-skel]').length >= 2; }, null, { timeout: 20000 }).catch(() => {});
  await park(page);
  await idle(page, 30000);
  await page.waitForTimeout(900);
  return page.evaluate(ANCH, 'p2');
}

export default async function (page, c) {
  watchConsole(page);
  if (process.env.HOME_ONLY === '1') return home(page, c);   // HOME_ONLY=1：只跑 ④ 主页
  /* ① 两版 */
  const res = {};
  for (const [k, q] of [['v4', ''], ['v2', '&gunnerSd=v2']]) {
    res[k] = await battle(page, q);
    c.log('[anchors ' + k + ']', JSON.stringify(res[k]));
    await page.screenshot({ path: path.join(SHOTS, `_g4_battle_${k}${SUF}.png`) });
    check(`${TAG} ${k}：菲尔是骨骼演员、锚点可读`, !!(res[k] && res[k].foot && res[k].muzzle && res[k].muzzle2), res[k]);
    await checkErrors(page, `${TAG} ${k} 待机`);
  }
  check(`${TAG} 缺省是 v4（模板身高 1313 ref px）`, res.v4 && Math.abs(res.v4.figRef - 1313) <= 2, res.v4 && res.v4.figRef);
  check(`${TAG} ?gunnerSd=v2 回旧 4.4 头身（模板身高 1405）`, res.v2 && Math.abs(res.v2.figRef - 1405) <= 2, res.v2 && res.v2.figRef);
  check(`${TAG} 两版脚底锚点相同（站位不变）`, res.v4 && res.v2 && Math.abs(res.v4.foot[0] - res.v2.foot[0]) < 0.6 && Math.abs(res.v4.foot[1] - res.v2.foot[1]) < 0.6, { v4: res.v4 && res.v4.foot, v2: res.v2 && res.v2.foot });
  check(`${TAG} v4 主枪口在身前上方、副枪口在身前下方`, res.v4 && res.v4.muzzle[0] > res.v4.foot[0] + 20 && res.v4.muzzle[1] < res.v4.muzzle2[1], res.v4);
  try {
    const A = readPng(path.join(SHOTS, `_g4_battle_v4${SUF}.png`)), B = readPng(path.join(SHOTS, `_g4_battle_v2${SUF}.png`));
    const y0 = Math.round(A.h * 0.18), w = Math.round(A.w * 0.5), h = Math.round(A.h * 0.62), out = { w: w * 2 + 8, h, data: new Uint8Array((w * 2 + 8) * h * 4) };
    for (let y = 0; y < h; y++) for (let x = 0; x < out.w; x++) {
      const d = (y * out.w + x) * 4;
      if (x >= w && x < w + 8) { out.data.set([240, 200, 120, 255], d); continue; }
      const S = x < w ? A : B, sx = x < w ? x : x - w - 8, s = ((y0 + y) * S.w + sx) * 4;
      out.data.set(S.data.subarray(s, s + 4), d); out.data[d + 3] = 255;
    }
    writePng(path.join(SHOTS, `gunner_v4_battle${SUF}.png`), out);
    c.log('shot', path.join(SHOTS, `gunner_v4_battle${SUF}.png`), '（左 v4 / 右 旧 4.4）');
  } catch (e) { check(`${TAG} 拼图`, false, String(e)); }

  /* ② v4 逐个演动作 */
  await battle(page, '');
  const acts = await page.evaluate(async () => {
    const r = globalThis.__tsActorRenderer, a = r.actors.find((x) => x.ref === 'p2'), out = {};
    for (const [n, o] of [['attack', { aim: { x: 1300, y: 420 } }], ['cast', { aim: { x: 1300, y: 420 } }], ['hit', {}], ['hit', { heavy: true }], ['down', {}], ['revive', {}]]) {
      const t0 = performance.now();
      const v = await Promise.race([a.playAction(n, o), new Promise((res) => setTimeout(() => res('timeout'), 4000))]);
      out[n + (o.heavy ? '_heavy' : '')] = { v: String(v), ms: Math.round(performance.now() - t0) };
    }
    return out;
  });
  c.log('[actions]', JSON.stringify(acts));
  check(`${TAG} v4 动作都兑现（不超时）`, Object.values(acts).every((x) => x.v !== 'timeout'), acts);
  await checkErrors(page, `${TAG} v4 动作`);

  /* ③ 开枪：子弹在枪口 → 目标连线上 */
  await battle(page, '');
  await page.evaluate(() => window.__ts.switchTo('p2'));
  await page.waitForTimeout(250);
  const S = await state(page);
  const card = S.players.p2.hand.find((hh) => hh.id === 'twinShot'), foe = S.enemies.find((e) => e.alive);
  if (card && foe) {
    const holdP = page.evaluate(() => new Promise((resolve) => {
      const g = window.__tsStage, f0 = performance.now();
      const f = () => {
        const P = g.vfx.probe ? g.vfx.probe() : [];
        for (const e of P) if (e.cell === 'strip:BEAM') { const L = Math.hypot(e.x - e.tx, e.y - e.ty); if (L > 20 && L < 90 && e.x > 600 && e.x < 900) { g.setActive(false); const r = globalThis.__tsActorRenderer, a = r.actors.find((x) => x.ref === 'p2'), m = { x: 0, y: 0 }; a.getAnchor('muzzle', m); return resolve({ head: [e.x, e.y], tail: [e.tx, e.ty], muzzle: [m.x, m.y] }); } }
        if (performance.now() - f0 > 6000) return resolve({ timeout: true });
        requestAnimationFrame(f);
      };
      f();
    }));
    await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: u, target: t }), [card.uid, foe.id]);
    const H = await holdP;
    await page.screenshot({ path: path.join(SHOTS, `gunner_v4_shot${SUF}.png`) });
    c.log('[shot]', JSON.stringify(H));
    if (!H.timeout) {
      const dx = H.head[0] - H.tail[0], dy = H.head[1] - H.tail[1], L = Math.hypot(dx, dy) || 1;
      const off = Math.abs((H.muzzle[0] - H.tail[0]) * dy - (H.muzzle[1] - H.tail[1]) * dx) / L;
      check(`${TAG} 子弹在"枪口 → 目标"连线上（横向偏差 < 14 设计 px）`, off < 14, { off: +off.toFixed(1), ...H });
    } else check(`${TAG} 子弹飞行中能定格`, false, H);
    await page.evaluate(() => window.__tsStage.setActive(true));
    await idle(page, 30000);
  } else check(`${TAG} 手里有双枪点射`, false);
  await checkErrors(page, `${TAG} 开枪后`);

  await home(page, c);
}

/* ④ 主页：自动排版（src/menu/home_actors.js，__homeLayout）给出的整组缩放 k 与离星盘仪外圈的空隙 */
async function home(page, c) {
  await open(page, '', { noIdle: true });
  await page.waitForFunction(() => { const r = globalThis.__tsActorRenderer; return r && r.actors.some((x) => x.ref === 'home_p2'); }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => globalThis.__homeLayout && globalThis.__homeLayout.ready, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
  const lay = await page.evaluate(() => { const h = globalThis.__homeLayout; return h ? { L: h.L, gap: h.gap, tight: h.tight, muzzle: h.muzzle, dial: h.dial } : null; });
  c.log('[homeLayout]', JSON.stringify(lay));
  check(`${TAG} 主页自动排版：离星盘仪外圈 ≥ 24px`, lay && lay.gap >= 24 - 0.5, lay);
  const home = await page.evaluate(ANCH, 'home_p2');
  c.log('[home]', JSON.stringify(home));
  check(`${TAG} 主页菲尔是 v4 骨骼演员`, home && Math.abs(home.figRef - 1313) <= 2, home);
  check(`${TAG} 主页菲尔主枪口在设计画面内`, home && home.muzzle && home.muzzle[0] > 0 && home.muzzle[0] < 1600 && home.muzzle[1] > 0 && home.muzzle[1] < 900, home && home.muzzle);
  await page.screenshot({ path: path.join(SHOTS, `gunner_v4_home${SUF}.png`) });
  await checkErrors(page, `${TAG} 主页`);
  // 主页待机主线程占用 A/B（同一次运行、同样的机器负载下比 v4 与旧版，判断 map_plan 的"主页待机 ≤ 3%"是不是换资产引起的）
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const cpu = async () => { const t0 = await td(); await page.waitForTimeout(3000); return +((((await td()) - t0) / 3) * 100).toFixed(2); };
  const ab = {};
  for (const [k, q] of [['v4', ''], ['v2', 'gunnerSd=v2'], ['v4b', '']]) {
    await open(page, q, { noIdle: true });
    await page.waitForFunction(() => globalThis.__homeLayout && globalThis.__homeLayout.ready, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    ab[k] = await cpu();
  }
  c.log('[home cpu %]', JSON.stringify(ab));
  check(`${TAG} 主页待机主线程：v4 不比旧版高出 1 个百分点以上`, Math.min(ab.v4, ab.v4b) <= ab.v2 + 1, ab);
}
