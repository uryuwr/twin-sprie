/* GPU 特效层验收（VFX 岗 2026-11-21；规范 doc/twin-spire/art/特效规范_v1.md §7）
 * 运行：node tools/run.mjs battle_vfx（W=1600 H=900 推荐；IGPU=1 走集显量帧耗，Q=mid 指定画质档）
 * 做什么：调试战斗（H1）换成特效测试牌组 → 露缇亚 星落斩 / 满月斩（稀有）、菲尔 玫瑰连发（罕见）/ 焰心爆破（稀有）逐张打出，
 *   在特效峰值定格截图（舞台 setActive(false)，画布保留最后一帧）；查：两个特效世界层挂上、出牌时有粒子、稀有收尾出现推镜 / 屏幕闪光、
 *   灼烧层数上来后敌人的常驻附着（边缘火）在、演完回到待机（≤ 30fps）、省电模式 rAF 0、模拟隐藏 rAF 0、没有运行错误；
 *   背靠背帧耗：待机 vs 特效峰值（同会话交替两轮，取中位）。
 * 产出：work/shots/vfx_game_*.png、work/vfx_sketch/game_perf_<igpu|dgpu>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, checkMidFrameBudget, warn, watchConsole, checkErrors, open, idle, park, state } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const OUT = path.join(ROOT, 'work', 'vfx_sketch');
fs.mkdirSync(OUT, { recursive: true });
const TAG = 'VFX';

export default async function (page, c) {
  watchConsole(page);
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0 });
    const raf = W.requestAnimationFrame.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  async function measure(ms) {
    const r0 = await page.evaluate(() => window.__probe.raf), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), r1 = await page.evaluate(() => window.__probe.raf);
    return { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), rafPerS: +((r1 - r0) / (ms / 1000)).toFixed(1) };
  }
  const report = { when: new Date().toISOString(), viewport: page.viewportSize(), shots: [], bench: {} };
  /* ⑩ 稀有牌切入 × 出招动作（制作人看宣传片：满月斩"先呆站、后出特效、没有出招动作"，2026-11-22）：
   *   真实游戏 speed 1（和 3 倍速、?cutin=off 对照）打出满月斩，逐帧记：切入开始 / 结束（__cutin.busy）、露缇亚的动作切换（演员 action）、
   *   特效 card / hit / land cue、演员速度分段（导演时钟：顿帧 0.02 / 慢放 0.35）。opts.waitOff = 回退开关（__tsCutinWaitOff：切入期间就开始出招 = 改前）。 */
  async function rareProbe(o) {
    await page.evaluate((o) => { window.__tsCutinWaitOff = !!o.waitOff; return import('/src/render/cutin/settings.js').then((m) => m.setCutinMode(o.mode)); }, o);
    await page.evaluate(() => window.__ts.restart({ run: false, enc: 'H1', seed: 2, decks: { p1: ['fullMoon', 'strike', 'strike', 'strike', 'strike'], p2: ['twinShot', 'twinShot', 'twinShot', 'twinShot', 'twinShot'] } }));
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
    await idle(page, 30000);
    await page.evaluate((sp) => window.__ts.speed(sp), o.speed);
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__ts.switchTo('p1'));
    await page.waitForTimeout(200);
    const S = await state(page), card = S.players.p1.hand.find((h) => h.id === 'fullMoon'), foe = S.enemies.find((e) => e.alive);
    if (!card || !foe) return { missing: true };
    const T = await page.evaluate(([u, t]) => new Promise((res) => {
      const R = window.__tsActorRenderer, v = window.__tsStage.vfx, t0 = performance.now(), L = [];
      const ms = () => Math.round(performance.now() - t0);
      const actor = () => R.actors.find((a) => a.ref === 'p1');
      let cb = false, act = null, sp = 1;
      const off = v.onCue((c) => { if (c && (c.type === 'card' || c.type === 'hit' || c.type === 'land')) L.push([ms(), 'cue:' + c.type + (c.ev && c.ev.hits > 1 ? ':' + c.ev.hit : '')]); });
      const tick = setInterval(() => {
        const b = !!(window.__cutin && window.__cutin.busy()); if (b !== cb) { cb = b; L.push([ms(), b ? 'cutin:start' : 'cutin:end']); }
        const a = actor(), an = a ? a.action : null; if (an !== act) { act = an; L.push([ms(), 'act:' + an]); }
        const s2 = Math.round(R.speedNow * 100) / 100; if (s2 !== sp) { sp = s2; L.push([ms(), 'speed:' + s2]); }
      }, 4);
      window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: t });
      L.push([0, 'playCard']);
      setTimeout(() => { clearInterval(tick); off(); res(L); }, 6000);
    }), [card.uid, foe.id]);
    await idle(page, 20000);
    await page.evaluate(() => window.__ts.speed(1));
    const first = (k) => { const x = T.find((e) => e[1] === k || e[1].indexOf(k) === 0); return x ? x[0] : null; };
    const r = { o, cutStart: first('cutin:start'), cutEnd: first('cutin:end'), attack: first('act:attack'), firstHit: first('cue:hit'), firstLand: first('cue:land'), actions: T.filter((e) => e[1].indexOf('act:') === 0).map((e) => e[0] + ' ' + e[1]), speeds: T.filter((e) => e[1].indexOf('speed:') === 0).map((e) => e[0] + ' ' + e[1]) };
    r.timeline = T;
    c.log('[rare] ' + JSON.stringify({ o: r.o, cutStart: r.cutStart, cutEnd: r.cutEnd, attack: r.attack, firstHit: r.firstHit, actions: r.actions, speeds: r.speeds }));
    return r;
  }
  async function rareSection() {
    report.rare = {};
    const runs = [['before', { speed: 1, mode: 'all', waitOff: true }], ['after', { speed: 1, mode: 'all', waitOff: false }], ['after3x', { speed: 3, mode: 'all', waitOff: false }], ['cutinOff', { speed: 1, mode: 'off', waitOff: false }]];
    for (const [k, o] of runs) report.rare[k] = await rareProbe(o);
    await page.evaluate(() => { window.__tsCutinWaitOff = false; return import('/src/render/cutin/settings.js').then((m) => m.setCutinMode('all')); });
    const A = report.rare.after, A3 = report.rare.after3x, OFF = report.rare.cutinOff, B = report.rare.before;
    const ok1 = (r, sp) => r && !r.missing && r.attack != null && r.firstHit != null && (r.cutEnd == null || r.attack >= r.cutEnd - 40) && r.firstHit - r.attack >= 100 / sp && r.firstHit - r.attack <= 1100 / sp;
    check(`${TAG} 稀有牌切入（满月斩，1×）：切入结束后才出招（演员进入 attack），出招到第一段落点 0.1–1.1 s`, ok1(A, 1) && A.cutStart != null, { cutStart: A.cutStart, cutEnd: A.cutEnd, attack: A.attack, firstHit: A.firstHit });
    check(`${TAG} 稀有牌切入（满月斩，3×）：同上（时间 ÷ 3）`, ok1(A3, 3), { cutStart: A3.cutStart, cutEnd: A3.cutEnd, attack: A3.attack, firstHit: A3.firstHit });
    check(`${TAG} 关掉切入（满月斩）：出牌即出招，出招到第一段落点 0.1–1.1 s`, OFF && OFF.attack != null && OFF.attack < 300 && OFF.firstHit - OFF.attack >= 100 && OFF.firstHit - OFF.attack <= 1100, { attack: OFF.attack, firstHit: OFF.firstHit });
    check(`${TAG} 稀有牌切入：演员速度不会卡在顿帧（落点后都回到这一轮的演出倍率）`, [A, A3, OFF].every((r) => r && r.speeds.length && Math.abs(parseFloat(r.speeds[r.speeds.length - 1].split('speed:')[1]) - r.o.speed) < 0.01), [A, A3, OFF].map((r) => r && r.speeds));
    c.log(`[rare] 改前：出招 ${B.attack} ms、切入 ${B.cutStart}–${B.cutEnd} ms、第一段落点 ${B.firstHit} ms（出招${B.attack != null && B.cutEnd != null && B.attack < B.cutEnd ? '在切入期间、被盖住' : ''}）；改后：切入 ${A.cutStart}–${A.cutEnd} ms、出招 ${A.attack} ms、第一段落点 ${A.firstHit} ms`);
    await checkErrors(page, `${TAG} 稀有牌切入`);
  }


  await open(page, 'enc=H1&seed=2&speed=1' + (process.env.Q ? '&quality=' + process.env.Q : ''));
  const ready = await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready && window.__tsStage.vfx, null, { timeout: 20000 }).then(() => true, () => false);
  check(`${TAG} 全局舞台与特效引擎就绪`, ready);
  // 特效测试牌组：露缇亚（1P）/ 菲尔（2P），起手 5 张全在手里
  await page.evaluate(() => window.__ts.restart({ seed: 2, enc: 'H1', decks: {
    p1: ['starMark', 'fullMoon', 'breakStar', 'meteorSlash', 'starDance'],
    p2: ['roseRapid', 'heartBlast', 'twinShot', 'tracer', 'roseRapid'],
  } }));
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
  await park(page);
  await idle(page, 30000);
  await page.waitForTimeout(800);
  const st0 = await page.evaluate(() => window.__tsStage.stats());
  report.quality = st0.quality;
  report.gpu = await page.evaluate(() => { const gl = window.__tsStage.gl, e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; });
  c.log('[stage]', JSON.stringify({ layers: st0.layers, quality: st0.quality, gpu: report.gpu }));
  check(`${TAG} 特效世界层挂上（vfx-under / vfx-over）`, st0.layers.indexOf('vfx-under') >= 0 && st0.layers.indexOf('vfx-over') >= 0, st0.layers);
  if (process.env.ONLY === 'rare') { await rareSection(); fs.writeFileSync(path.join(OUT, 'rare_cutin_' + (page.viewportSize().width) + '.json'), JSON.stringify(report.rare, null, 1)); return; }   // 只跑 ⑩（复现 / 调试用）

  /** 出一张牌，按条件在特效峰值定格（cond 在页面里跑：返回 true 就停舞台），截图，再恢复。 */
  async function playAndHold(pid, cardId, cond, shot, clip) {
    await page.evaluate((p) => window.__ts.switchTo(p), pid);
    await page.waitForTimeout(250);
    const S = await state(page);
    const card = S.players[pid].hand.find((h) => h.id === cardId);
    if (!card) { warn(`${TAG} 手里没有 ${cardId}`, S.players[pid].hand.map((h) => h.id)); return null; }
    const foe = S.enemies.find((e) => e.alive);
    const holdP = page.evaluate((condSrc) => new Promise((res) => {
      const g = window.__tsStage, f0 = performance.now(), cond = new Function('g', 'v', 'return (' + condSrc + ');');
      let peak = 0, zk = 1, fk = 0;
      const f = () => {
        const v = g.vfx, n = v.counts.live;
        if (n > peak) peak = n;
        const sf = v.screenFx; if (sf.zk > zk) zk = sf.zk; if (sf.fk > fk) fk = sf.fk;
        if (cond(g, v)) { g.setActive(false); return res({ live: n, peak, zk: +zk.toFixed(3), fk: +fk.toFixed(3), t: Math.round(performance.now() - f0) }); }
        if (performance.now() - f0 > 6000) return res({ timeout: true, peak, zk, fk });
        requestAnimationFrame(f);
      };
      f();
    }), cond);
    const r = await page.evaluate(([p, u, t]) => window.__ts.dispatch({ type: 'playCard', pid: p, uid: u, target: t }), [pid, card.uid, foe.id]);
    const H = await holdP;
    const file = path.join(SHOTS, shot + '.png');
    await page.screenshot({ path: file, clip: clip || undefined });
    c.log('shot', file, JSON.stringify(H), JSON.stringify(r));
    report.shots.push({ shot, card: cardId, hold: H });
    // 定格时量一次特效峰值帧的背靠背帧耗（舞台停着，bench 只画不推进）
    // 同一帧交替 3 轮：画 / 不画特效层（性能坑 #23 同会话交替、#58 先空跑），中位数之差 = 特效层增量
    if (!H.timeout) report.bench[cardId] = await page.evaluate(() => {
      const g = window.__tsStage, on = [], off = [];
      g.bench(20); g.debugVfx(true); g.bench(20); g.debugVfx(false);
      for (let i = 0; i < 3; i++) { on.push(g.bench(30)); g.debugVfx(true); off.push(g.bench(30)); g.debugVfx(false); }
      const med = (a) => a.sort((x, y) => x - y)[1];
      return { ms: med(on), noVfx: med(off), vfx: med(on) - med(off), live: g.vfx.counts.live, inst: g.vfx.counts.under + g.vfx.counts.over };
    });
    await page.evaluate(() => window.__tsStage.setActive(true));
    await idle(page, 30000);
    await page.waitForTimeout(300);
    return H;
  }
  const W = page.viewportSize().width, Hh = page.viewportSize().height;
  const right = { x: Math.round(W * 0.45), y: Math.round(Hh * 0.12), width: Math.round(W * 0.55), height: Math.round(Hh * 0.62) };

  // ① 露缇亚 星落斩（普通）：剑弧 + 星落刻印
  const a1 = await playAndHold('p1', 'starMark', 'v.counts.live + v.counts.strips >= 4', 'vfx_game_starMark');   // v2：剑弧是条带（counts.strips），不是粒子
  check(`${TAG} 星落斩：出牌时有粒子`, a1 && !a1.timeout && a1.peak > 0, a1);
  // ② 菲尔 玫瑰连发（罕见）：枪口焰 + 焰尾子弹 + 每段灼烧
  const a2 = await playAndHold('p2', 'roseRapid', 'v.counts.live >= 40', 'vfx_game_roseRapid');   // v2：A 风格少而精（每发约 20–25 个元素），峰值门槛 60 → 40
  check(`${TAG} 玫瑰连发：罕见档粒子峰值 > 普通档星落斩`, a2 && a1 && a2.peak > a1.peak, { rose: a2 && a2.peak, star: a1 && a1.peak });
  // ③ 灼烧附着：玫瑰连发之后敌人身上有灼烧 → 常驻边缘火（静止画面截一张）
  const burn = await page.evaluate(() => { const S = window.__ts.shown(); const e = S.enemies.find((x) => x.alive && x.burn > 0); const f = e ? window.__tsStage.vfx.unitFx(e.id) : null; return e ? { id: e.id, burn: e.burn, fx: f && { burn: f.burn } } : null; });
  check(`${TAG} 灼烧附着：有灼烧的敌人 → 着色器拿到边缘火强度`, burn && burn.fx && burn.fx.burn > 0, burn);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'vfx_game_burn.png'), clip: right });
  report.shots.push({ shot: 'vfx_game_burn', burn });
  // ③b 火焰配色 A / B / C（制作人 2026-11-21：橙黄 → 粉红渐变；待选）：同一画面切方案各截一张灼烧附着
  if (burn) {
    const crop = { x: Math.round(W * 0.48), y: Math.round(Hh * 0.36), width: Math.round(W * 0.2), height: Math.round(Hh * 0.36) };
    for (const k of ['A', 'B', 'C']) {
      await page.evaluate((k) => window.__tsStage.setFireScheme(k), k);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SHOTS, 'vfx_game_fire_' + k + '.png'), clip: crop });
    }
    await page.evaluate(() => window.__tsStage.setFireScheme(null));
    report.shots.push({ shot: 'vfx_game_fire_A|B|C' });
  }
  // ③c 子弹读法（制作人 2026-11-21：像子弹不像激光）：双枪点射，在第一发子弹飞到半路时定格——拖尾短（< 90 设计 px）、弹头在枪口与目标之间
  const BULLET = `(function(){ const P = v.probe(); for (const e of P) { if (e.cell === 'strip:BEAM') { const L = Math.hypot(e.x - e.tx, e.y - e.ty); if (L > 20 && L < 90 && e.x > 600 && e.x < 900) return true; } } return false; })()`;   // v2：子弹焰尾是条带（probe 给头 x,y 与尾 tx,ty）
  const a2b = await playAndHold('p2', 'twinShot', BULLET, 'vfx_game_bullet');
  check(`${TAG} 子弹：飞行中能定格到"弹头 + 短拖尾"（拖尾 < 90 设计 px，不是全长光线）`, a2b && !a2b.timeout, a2b);
  // ④ 露缇亚 满月斩（稀有，X 费）：收尾满月 + 推镜 / 屏幕闪光
  const a3 = await playAndHold('p1', 'fullMoon', 'v.screenFx.zk > 1.02', 'vfx_game_fullMoon');
  check(`${TAG} 满月斩（稀有）：收尾出现推镜 / 屏幕闪光`, a3 && !a3.timeout && a3.zk > 1.02 && a3.fk > 0, a3);
  // 推镜（0.42 s + 0.3 hold）在最后一击后才播完；战斗 idle 只等规则层，先等特效层不忙再看（集显慢帧时 300 ms 内还在收尾，读到 1.005）
  await page.waitForFunction(() => !window.__tsStage.vfx.busy(), null, { timeout: 6000 }).catch(() => {});
  const zoomDom = await page.evaluate(() => { const el = document.querySelector('#ts-world'); return el ? el.style.scale || '' : 'none'; });
  check(`${TAG} 推镜收尾后 #ts-world 的缩放复原`, zoomDom === '' || zoomDom === '1', zoomDom);
  // ⑤ 回合结束 → 敌人回合 → 菲尔 焰心爆破（稀有）
  await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); });
  await page.waitForTimeout(150);
  await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); });
  await idle(page, 40000);
  await page.waitForTimeout(600);
  const a4 = await playAndHold('p2', 'heartBlast', 'v.screenFx.fk > 0.2', 'vfx_game_heartBlast');
  check(`${TAG} 焰心爆破（稀有）：屏幕级光效出现`, a4 && !a4.timeout, a4);
  await checkErrors(page, `${TAG} 出牌演出`);

  // ⑥ 待机：特效演完后回到待机帧率；省电 rAF 0；模拟隐藏 rAF 0
  await page.waitForTimeout(1500);
  const busy = await page.evaluate(() => window.__tsStage.vfx.busy());
  check(`${TAG} 演完后特效层不忙（不让舞台停在动作帧率）`, busy === false, busy);
  await page.waitForTimeout(2000);
  const Ia = await measure(5000), Ib = await measure(5000);
  const I1 = { cpu: Math.min(Ia.cpu, Ib.cpu), rafPerS: Math.max(Ia.rafPerS, Ib.rafPerS) };   // 同 battle_unified：两段 5 秒取低（单段尖峰不归因，性能坑 #21）
  report.idle = I1;
  check(`${TAG} 默认待机（敌人身上有灼烧 / 星痕常驻附着）：rAF ≤ 34/s、主线程 ≤ 3%`, I1.rafPerS <= 34 && I1.cpu <= 3, [Ia, Ib]);
  await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(true)));
  await page.waitForTimeout(1500);
  const PS = await measure(3000);
  report.powersave = PS;
  check(`${TAG} 省电：rAF 0（常驻附着定格不动）`, PS.rafPerS === 0, PS);
  await page.evaluate(() => import('/src/render/power.js').then((m) => m.setPowerSave(false)));
  await page.waitForTimeout(600);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  const HID = await measure(2000);
  report.hidden = HID;
  check(`${TAG} 模拟隐藏：rAF 0`, HID.rafPerS === 0, HID);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });

  // ⑦ 背靠背帧耗：待机（同会话交替两轮）
  const idleMs = await page.evaluate(() => { const g = window.__tsStage; g.bench(30); const a = [g.bench(30), g.bench(30), g.bench(30)].sort((x, y) => x - y); return a[1]; });
  report.bench.idle = { ms: idleMs };
  checkMidFrameBudget(report, {
    '满月斩收尾': report.bench.fullMoon?.ms,
    '焰心爆破收尾': report.bench.heartBlast?.ms,
  }, 6);
  c.log('[bench]', JSON.stringify(report.bench));
  for (const k of ['starMark', 'roseRapid', 'fullMoon', 'heartBlast']) if (report.bench[k]) { const b = report.bench[k]; c.log(`[bench] ${k} 峰值帧 ${b.ms.toFixed(2)} ms（同一帧不画特效层 ${b.noVfx.toFixed(2)}，特效层 +${b.vfx.toFixed(2)}；粒子 ${b.live}）`); }
  if (process.env.IGPU && report.bench.heartBlast) check(`${TAG} 集显：稀有峰值帧的特效层增量 ≤ 1.2 ms`, report.bench.heartBlast.vfx <= 1.2, report.bench.heartBlast);
  // ⑧ 敌人 / 首领出招专属母题（特效美术 2026-11-21；vfx_enemy.js）
  //   a) 真实链路：失控哨兵 + 维护机（L1）两人结束回合 → 敌人回合真出招：fx 在 ENEMY_ACT 放预兆、每段 damage 出手 → 落点（cue 'foe' tell / hit / land 都出现）；
  //   b) 首领大招帧（伊瑟 · 星核射线 / 千灯 · 灯焰 / 缄 · 渊寒 / 终幕经 · 断经）：在真实首领战的演员挂点上逐招放（独立播放器挂同一个特效引擎），特效最多那一帧定格，
  //      同一帧画 / 不画特效层交替 3 轮取中位 → 整帧 ms（集显中档 ≤ 6 ms）；落点慢放期间演员渲染器速度 < 1（导演时钟：演员跟着慢）。
  {
    await page.evaluate(() => window.__ts.restart({ run: true, enc: 'L1', seed: 5 }));
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
    await idle(page, 30000);
    await page.waitForTimeout(500);
    await page.evaluate(() => { const C = (window.__foeCues = { tell: 0, hit: 0, land: 0, keys: [] }); window.__tsStage.vfx.onCue((c) => { if (c && c.type === 'foe') { C[c.phase] = (C[c.phase] || 0) + 1; if (c.recipe && C.keys.indexOf(c.recipe.key + '.' + c.recipe.move) < 0) C.keys.push(c.recipe.key + '.' + c.recipe.move); } }); });
    await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); });
    await page.waitForTimeout(150);
    await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); });
    await idle(page, 40000);
    await page.waitForTimeout(600);
    const cues = await page.evaluate(() => window.__foeCues);
    report.foeChain = cues;
    check(`${TAG} 敌人回合（L1）：精英出招走专属母题（预兆 + 出手 + 落点 cue 都有）`, cues.tell > 0 && cues.hit > 0 && cues.land > 0 && cues.keys.some((k) => k.indexOf('sentinel.') === 0), cues);
    await checkErrors(page, `${TAG} 敌人回合`);

    const ULTS = [['B1', 'ise', 'beam'], ['B2c', 'qiandeng', 'blaze'], ['B3', 'jian', 'abyssCold'], ['B4', 'warpLoom', 'snapWarp']];
    report.foeUlt = {};
    for (const [enc, key, move] of ULTS) {
      await page.evaluate((enc) => window.__ts.restart({ run: true, enc, seed: 5 }), enc);
      await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
      await idle(page, 30000);
      await page.waitForTimeout(800);
      // 先放一遍只看导演时钟：落点之后演员速度依次 = 0.02（顿帧）→ 0.55（慢放）→ 1（墙钟轮询，不定格）
      const clock = await page.evaluate(async ([key, move]) => {
        const { createVfxPlayer } = await import('/src/battle/fx/vfx_play.js');
        const g = window.__tsStage, v = g.vfx, S = window.__ts.shown(), e = S.enemies.find((x) => x.alive && x.key === key), R = window.__tsActorRenderer;
        if (!e || !R) return { missing: true };
        const host = { anchor: (r, p, o) => v.anchor(r, p, o), scale: (r) => v.scaleOf(r), face: (r) => (r === 'p1' || r === 'p2' ? 1 : -1), cardDef: () => null, charOf: () => 'lutia',
          foes: () => [e.id], allies: () => ['p1', 'p2'], light() {}, shake() {}, hitStop: (t) => [0, 40, 80, 120][t] || 0, stageLights: true, unitKey: () => key, intentOf: () => ({ target: 'p1' }), report() {} };
        const pl = createVfxPlayer(v, host), seq = [];
        pl.enemyAct({ eid: e.id, move, kind: 'attack' });
        await new Promise((r) => setTimeout(r, 420));
        const ev = { src: e.id, target: 'p1', kind: 'attack', amount: 26, hpLoss: 26, blocked: 0, hit: 1, hits: 1, hp: 30 };
        pl.hit(ev, pl.stopFloor(ev));
        const t0 = performance.now();
        while (performance.now() - t0 < 900) { const sp = Math.round(R.speedNow * 100) / 100; if (!seq.length || seq[seq.length - 1] !== sp) seq.push(sp); await new Promise((r) => setTimeout(r, 8)); }
        pl.enemyEnd({ eid: e.id });
        return { seq };
      }, [key, move]);
      await page.waitForFunction(() => !window.__tsStage.vfx.busy(), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(300);
      const H = await page.evaluate(async ([key, move]) => {
        const { createVfxPlayer } = await import('/src/battle/fx/vfx_play.js');
        const g = window.__tsStage, v = g.vfx, S = window.__ts.shown(), e = S.enemies.find((x) => x.alive && x.key === key);
        if (!e) return { missing: true };
        const host = { anchor: (r, p, o) => v.anchor(r, p, o), scale: (r) => v.scaleOf(r), face: (r) => (r === 'p1' || r === 'p2' ? 1 : -1), cardDef: () => null, charOf: (p) => (p === 'p1' ? 'lutia' : 'gunner'),
          foes: () => [e.id], allies: () => ['p1', 'p2'], light: (o) => g.light && g.light(o), shake() {}, hitStop: (t) => [0, 40, 80, 120][t] || 0, stageLights: true,
          unitKey: () => key, intentOf: () => ({ target: 'p1' }), report: (err) => (window.__errors = window.__errors || []).push('foe ult: ' + (err && err.message || err)) };
        const pl = createVfxPlayer(v, host), R = window.__tsActorRenderer;
        let peak = 0, slowSpeed = 1; const speeds = new Set();
        const f0 = performance.now();
        pl.enemyAct({ eid: e.id, move, kind: 'attack' });
        g.kick && g.kick();
        await new Promise((r) => setTimeout(r, 420));
        const ev = { src: e.id, target: 'p1', kind: 'attack', amount: 26, hpLoss: 26, blocked: 0, hit: 1, hits: 1, hp: 30 };
        pl.hit(ev, pl.stopFloor(ev));
        return await new Promise((res) => {
          let at = performance.now();
          const tick = () => {
            const n = v.counts.live + v.counts.stripVerts / 60;
            if (R && (v.timeScale < 1 || v.frozen)) { speeds.add(Math.round(R.speedNow * 100) / 100); if (R.speedNow < slowSpeed) slowSpeed = R.speedNow; }
            if (n > peak) { peak = n; at = performance.now(); }
            if (peak > 0 && performance.now() - at > 90) { g.setActive(false); return res({ peak: Math.round(peak), t: Math.round(performance.now() - f0), slowSpeed, speeds: [...speeds].sort(), zk: v.screenFx.zk }); }
            if (performance.now() - f0 > 6000) { g.setActive(false); return res({ timeout: true, peak, slowSpeed }); }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      }, [key, move]);
      const shot = path.join(SHOTS, `vfx_game_foe_${key}_${move}.png`);
      await page.screenshot({ path: shot });
      if (!H.missing && !H.timeout) H.bench = await page.evaluate(() => {
        const g = window.__tsStage, on = [], off = [];
        g.bench(20); g.debugVfx(true); g.bench(20); g.debugVfx(false);
        for (let i = 0; i < 3; i++) { on.push(g.bench(30)); g.debugVfx(true); off.push(g.bench(30)); g.debugVfx(false); }
        const med = (a) => a.sort((x, y) => x - y)[1];
        return { ms: med(on), noVfx: med(off), vfx: med(on) - med(off), live: g.vfx.counts.live };
      });
      await page.evaluate(() => window.__tsStage.setActive(true));
      await page.waitForFunction(() => !window.__tsStage.vfx.busy(), null, { timeout: 8000 }).catch(() => {});
      report.foeUlt[key + '.' + move] = H;
      c.log(`[bench] 敌人大招 ${key}.${move} 峰值帧 ${H.bench ? H.bench.ms.toFixed(2) : '—'} ms（特效层 +${H.bench ? H.bench.vfx.toFixed(2) : '—'}；元素 ${H.peak}；落点后演员速度 ${JSON.stringify(clock.seq)}）`);
      check(`${TAG} 敌人大招 ${key}.${move}：在真实首领战里放得出来（峰值 > 0）`, !H.missing && !H.timeout && H.peak > 0, H);
      H.clock = clock;
      check(`${TAG} 敌人大招 ${key}.${move}：导演时钟——落点后演员速度 0.02（顿帧）→ 0.55（慢放）→ 1`, !!(clock.seq && clock.seq.indexOf(0.02) >= 0 && clock.seq.some((x) => x > 0.4 && x < 0.7) && clock.seq[clock.seq.length - 1] === 1 && clock.seq.indexOf(0.02) < clock.seq.findIndex((x) => x > 0.4 && x < 0.7)), clock);
      if (process.env.IGPU && H.bench) check(`${TAG} 集显：敌人大招峰值帧整帧 ≤ 6 ms（${key}.${move}）`, H.bench.ms <= 6, H.bench);
    }
    await checkErrors(page, `${TAG} 敌人大招`);
  }

  // ⑨ 远程命中对齐落点（主管派单 2026-11-21）：同一会话 改前（__tsHitLeadOff = true，受击 / 顿帧在出手帧）vs 改后（等 fx 的弹道飞行时间），
  //    量"演员顿帧开始（演员渲染器速度掉到 0.02）− 特效落点 cue"的时间差，以及每次落点顿帧开始的次数（不能重复顿帧）。
  //    菲尔：H1 双枪点射（子弹 lead 0.07–0.16 s）；敌人：L1 失控哨兵 扫射（光束 lead 0.05 s）走真敌人回合。
  {
    const REC = `(() => { const v = window.__tsStage.vfx, R = window.__tsActorRenderer; window.__align = { lands: [], hits: [], fz: [], on: false };
      if (!window.__alignOff) { let last = 1; window.__alignOff = v.onCue((c) => { const A = window.__align; if (!A.on) return; const t = performance.now();
        if (c.type === 'land' || (c.type === 'foe' && c.phase === 'land')) A.lands.push({ t, lead: c.lead, src: c.ev && c.ev.src });
        if (c.type === 'hit' || (c.type === 'foe' && c.phase === 'hit')) A.hits.push({ t, lead: c.lead }); });
        setInterval(() => { const A = window.__align, sp = R ? R.speedNow : 1; if (A.on && sp < 0.05 && last >= 0.05) A.fz.push(performance.now()); last = sp; }, 3); }
      window.__align.on = true; })()`;
    const summarize = () => page.evaluate(() => {
      const A = window.__align; A.on = false;
      const out = [];
      A.lands.forEach((L, i) => {
        // 这一段：出手帧（hit cue）前 30 ms 到落点后 250 ms；多段攻击两段落点只隔一百来毫秒时，以相邻两个落点的中点分界
        // （原来用"下一段落点前 10 ms"，而顿帧开始本身就允许比落点早 ≤ 34 ms，下一段的顿帧会被算进这一段，误报"顿了两次"）
        const h = A.hits[i], pv = A.lands[i - 1], nx = A.lands[i + 1];
        const t0 = Math.max(h ? h.t - 30 : L.t - 300, pv ? (pv.t + L.t) / 2 : -Infinity);
        const near = A.fz.filter((f) => f > t0 && f < Math.min(L.t + 250, nx ? (L.t + nx.t) / 2 : Infinity));
        if (!near.length) return;
        out.push({ lead: Math.round((L.lead || 0) * 1000), d: Math.round(near[0] - L.t), starts: near.length, src: L.src });   // 第一次顿帧开始 − 落点
      });
      return out;
    });
    const run = async (off, who) => {
      await page.evaluate((off) => { window.__tsHitLeadOff = off; }, off);
      if (who === 'p2') {
        await page.evaluate(() => window.__ts.restart({ run: false, enc: 'H1', seed: 2, decks: { p1: ['strike', 'strike', 'strike', 'strike', 'strike'], p2: ['twinShot', 'twinShot', 'twinShot', 'twinShot', 'twinShot'] } }));
      } else await page.evaluate(() => window.__ts.restart({ run: true, enc: 'L1', seed: 5 }));
      await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 20000 }).catch(() => {});
      await idle(page, 30000); await page.waitForTimeout(500);
      await page.evaluate(REC);
      if (who === 'p2') {
        for (let i = 0; i < 2; i++) {
          await page.evaluate(() => window.__ts.switchTo('p2')); await page.waitForTimeout(200);
          const S = await state(page), card = S.players.p2.hand.find((h) => h.id === 'twinShot'), foe = S.enemies.find((e) => e.alive);
          if (card && foe) await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: u, target: t }), [card.uid, foe.id]);
          await idle(page, 20000); await page.waitForTimeout(300);
        }
      } else {
        await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); });
        await page.waitForTimeout(150);
        await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); });
        await idle(page, 40000); await page.waitForTimeout(500);
      }
      return summarize();
    };
    const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
    report.align = {};
    for (const who of ['p2', 'foe']) {
      const before = await run(true, who), after = await run(false, who);
      const B = before.filter((x) => x.lead > 0), A2 = after.filter((x) => x.lead > 0);
      report.align[who] = { before, after, beforeMed: med(B.map((x) => x.d)), afterMed: med(A2.map((x) => x.d)) };
      c.log(`[align] ${who === 'p2' ? '菲尔子弹' : '敌人远程（哨兵扫射）'}：演员顿帧开始 − 特效落点 改前中位 ${report.align[who].beforeMed} ms → 改后 ${report.align[who].afterMed} ms（lead ${JSON.stringify(A2.map((x) => x.lead))}；改后每次落点顿帧开始次数 ${JSON.stringify(A2.map((x) => x.starts))}）`);
      check(`${TAG} 远程命中对齐（${who}）：改后演员顿帧与特效落点同帧（|Δ| ≤ 34 ms），每个落点只顿一次`, A2.length > 0 && A2.every((x) => Math.abs(x.d) <= 34 && x.starts === 1), A2);
      check(`${TAG} 远程命中对齐（${who}）：改前演员先于落点顿帧（Δ ≈ −lead，对照组）`, B.length > 0 && med(B.map((x) => x.d)) < -20, B);
      c.log(`[align] ${who} 改前每次落点顿帧开始次数 ${JSON.stringify(B.map((x) => x.starts))}`);
    }
    await page.evaluate(() => { window.__tsHitLeadOff = false; });
    await checkErrors(page, `${TAG} 远程命中对齐`);
  }

  await rareSection();
  await checkErrors(page, `${TAG} 结束`);
  fs.writeFileSync(path.join(OUT, `game_perf_${process.env.IGPU ? 'igpu' : 'dgpu'}${process.env.Q ? '_' + process.env.Q : ''}.json`), JSON.stringify(report, null, 1));
}
