/* 敌人站位 · 名字 / 血条 / 状态行 / 意图牌不被遮挡（战斗视觉岗 2026-11-21，制作人反馈 #5）
 * 运行：node tools/run.mjs enemy_layout；W=1600 H=900 node tools/run.mjs enemy_layout（一个浏览器，约 2 分钟）
 * 做法：按全部遭遇逐个走局内入口 __run.quickBattle(enc)（开战后演出速度 0），停在玩家回合、鼠标移开（手牌静止），
 *   enemyUiAudit：每只活着的敌人的名字牌（悬停时）、血条、状态行、意图牌，和界面层常驻元素（手牌、结束回合、搭档面板、星位盘面板、顶栏…）不相交、不出画面。
 *   拖牌瞄准（按住手牌往上拖 60 px）时每只敌人的命中区上都找得到 elementFromPoint 落在它身上的点；整轮不请求 backgrounds/ 生图背景。
 * 截图：work/shots/enemy_layout_<尺寸>_<遭遇>.png（几场代表性的）。 */
import { ENCOUNTERS } from '../../src/core/index.js';
import { check, summary, watchConsole, checkErrors, idle, park } from './battle_lib.mjs';
import { enemyUiAudit, auditLine, dragHitAudit, chargeAudit } from './enemy_ui_lib.mjs';

const SHOTS = ['H2', 'L1', 'B1', 'B2', 'B2c', 'HB3', 'LB3', 'B3', 'B4', 'G4b'];

export default async function (page, c) {
  watchConsole(page);
  const aiReq = new Set();
  const record = (url) => {
    if (/\/backgrounds\/|\/assets\/maps\/act1\.webp/.test(url)) aiReq.add(url);
  };
  page.on('request', (request) => record(request.url()));
  for (const url of await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name))) record(url);
  const SZ = `${page.viewportSize().width}x${page.viewportSize().height}`;
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  const encs = (process.env.ENCS ? process.env.ENCS.split(',') : Object.keys(ENCOUNTERS));
  const bad = [], dragBad = [];
  let n = 0;
  for (const enc of encs) {
    // 局内入口开战（和真实流程同一套 HUD：局内信息条 / 设置钮都在）；首领 / 守关走首领登场，精英 / 异变按各自的类
    const kind = /^(B|G)/.test(enc) ? 'boss' : /^L/.test(enc) ? 'elite' : 'fight';
    await page.evaluate(([enc, kind]) => window.__run.quickBattle(enc, { kind, seed: 3 }), [enc, kind]);
    const got = await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 }).then(() => true, () => false);
    if (!got) { bad.push(`${enc}: 没开起来`); continue; }
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page, 30000);
    await park(page);
    await page.waitForTimeout(120);
    const ph = await page.evaluate(() => { const s = window.__ts.state(); return s && s.phase; });
    if (ph !== 'player') { bad.push(`${enc}: 未到玩家回合（${ph}）`); continue; }
    const a = await enemyUiAudit(page);
    if (!a.enemies.length) { bad.push(`${enc}: 没量到存活敌人`); continue; }
    n++;
    c.log(`  ${enc}：${auditLine(a)}`);
    if (a.bad.length) bad.push(`${enc}: ${a.bad.map((o) => o.key + '[' + (o.hits.map((h) => h.part + '×' + h.by).join(',') || '名字没出来') + ']').join(' ')}`);
    { const ca = await chargeAudit(page); if (ca.bad.length) bad.push(`${enc}: 蓄力 ${ca.bad.join(' ')}`); }
    if (SHOTS.includes(enc)) await c.shot(`${SZ}_${enc}`);
    // 拖牌瞄准时每只敌人的落点点得到（联机 autoplay"拖拽目标 e1 点不到"）
    const dh = await dragHitAudit(page);
    if (!dh.ok || dh.dispatched) dragBad.push(`${enc}: ${dh.miss.map((m) => m.key + '←' + m.by).join(' ')}${dh.dispatched ? ' 误出牌 ' + dh.dispatched : ''}`);
    await park(page);
  }
  // 低画质回退（画质 low：世界层不画，名字 / 意图牌走 DOM 版）：同一套断言再查三场（普通三敌、首领、渊幕 + 光点部件）
  const lowBad = [];
  if (!process.env.ENCS) {
    await page.evaluate(() => window.__tsStage && window.__tsStage.setQuality('low'));
    for (const enc of ['H2', 'B2c', 'LB3']) {
      const kind = /^B/.test(enc) ? 'boss' : /^L/.test(enc) ? 'elite' : 'fight';
      await page.evaluate(([enc, kind]) => window.__run.quickBattle(enc, { kind, seed: 3 }), [enc, kind]);
      await page.waitForFunction((enc) => window.__ts && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 }).catch(() => {});
      await page.evaluate(() => window.__ts.speed(0));
      await idle(page, 30000); await park(page); await page.waitForTimeout(150);
      const a = await enemyUiAudit(page);
      c.log(`  低画质 ${enc}（world ${a.world}）：${auditLine(a)}`);
      if (a.world || a.bad.length || !a.enemies.length) lowBad.push(`${enc}: ${a.world ? '世界层还在画' : ''}${a.bad.map((o) => o.key + '[' + (o.hits.map((h) => h.part + '×' + h.by).join(',') || '名字没出来') + ']').join(' ')}`);
      if (enc === 'H2') await c.shot(`${SZ}_low_${enc}`);
    }
    await page.evaluate(() => window.__tsStage && window.__tsStage.setQuality('auto'));
  }
  check(`${SZ} 低画质 DOM 回退：头顶名字 / 意图牌照样在、不被挡、不互压`, lowBad.length === 0, lowBad);
  if (!process.env.ENCS || process.env.ENCS.includes('L1')) await chargeChecks(page, c, SZ);
  check(`${SZ} 敌人站位：量了 ${n}/${encs.length} 场遭遇`, n > 0 && n === encs.length, n);
  check(`${SZ} 敌人名字 / 血条 / 状态行 / 意图牌不被手牌、HUD 挡住，也不出画面`, bad.length === 0, bad.slice(0, 20));
  check(`${SZ} 拖牌瞄准：每只敌人的落点都点得到（命中区不被手牌 / HUD / 别的敌人挡），且不误出牌`, dragBad.length === 0, dragBad.slice(0, 20));
  // 网络：整轮（含首领登场、全部遭遇）不请求生图背景（战斗视觉岗 2026-11-21，制作人反馈 #12）
  check(`${SZ} 网络：没有请求 backgrounds/ 或 maps/act1.webp 生图背景`, aiReq.size === 0, [...aiReq].slice(0, 5));
  await checkErrors(page, `${SZ} enemy_layout`);
  summary('enemy_layout');
}

/* 蓄力技（战斗视觉岗 2026-11-22，制作人"蓄力技突出：什么时候放、打多少打谁、什么时候 / 怎么打断"）：
 * 失控哨兵（L1）按规则推进到"核心光炮 2 轮后"→"这一轮"：意图牌蓄力样式（世界层 chgN / DOM data-charge）、出手轮目标连线常驻、
 * 悬停浮窗写明释放时机 / 伤害目标 / 打断条件与"还差多少"，打一张牌后进度跟着变；头顶一列照样不被挡。截图 enemy_layout_<尺寸>_charge_*.png。 */
async function chargeChecks(page, c, SZ) {
  await page.evaluate(() => window.__tsStage && window.__tsStage.setQuality('auto'));
  await page.evaluate(() => window.__run.quickBattle('L1', { kind: 'elite', seed: 3 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'L1', null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page, 30000);
  const sen = () => page.evaluate(() => { const s = window.__ts.state(), e = s.enemies.find((x) => x.key === 'sentinel'); return e ? { id: e.id, move: e.intentId, phase: s.phase } : null; });
  const intentOf = (id) => page.evaluate((id) => {
    const wd = window.__tsStage && window.__tsStage.world;
    const it = wd && wd.active() ? wd.debugList().find((o) => o.type === 'intent' && o.ref === id && o.visible) : null;
    const dom = document.querySelector(`[data-ts="intent"][data-ref="${id}"]`);
    const gz = document.querySelector(`[data-ts="gaze"][data-ref="${id}"]`);
    return { chgN: it ? it.chgN : 0, chgFill: it ? it.chgFill : -1, domCharge: dom ? dom.getAttribute('data-charge') : null, lines: !!(gz && gz.hasAttribute('data-show')) };
  }, id);
  const tipOf = (id) => page.evaluate(async (id) => {
    const { inspect } = await import('/src/battle/inspect.js');
    inspect({ kind: 'intent', ref: id });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const t = document.querySelector('.ts-hud-tip');
    const txt = t ? t.textContent.replace(/\s+/g, ' ') : '';
    inspect(null);
    return txt;
  }, id);
  let s = await sen(), seen2 = null, seen1 = null;
  for (let r = 0; r < 4 && s; r++) {
    const iv = await intentOf(s.id);
    if (iv.chgN === 2 && !seen2) { seen2 = { iv, tip: await tipOf(s.id) }; await park(page); await c.shot(`${SZ}_charge_2`); }
    if (iv.chgN === 1) { seen1 = { iv, tip: await tipOf(s.id) }; break; }
    await page.evaluate(async () => { for (const pid of ['p1', 'p2']) { window.__ts.dispatch({ type: 'endTurn', pid }); await window.__ts.idle(); } });
    await idle(page, 30000);
    s = await sen();
  }
  check(`${SZ} 蓄力：提前一轮"蓄力中"（倒计时 2、两格蓄力条）`, !!seen2 && seen2.iv.chgN === 2 && seen2.iv.chgFill === -1 && seen2.iv.domCharge === '2', seen2);
  check(`${SZ} 蓄力：浮窗写"还要蓄力 1 回合"`, !!seen2 && /还要蓄力 1 回合/.test(seen2.tip), seen2 && seen2.tip.slice(0, 200));
  check(`${SZ} 蓄力：出手轮——倒计时 1、打断进度条从 0 起、DOM 代理同步`, !!seen1 && seen1.iv.chgN === 1 && seen1.iv.chgFill === 0 && seen1.iv.domCharge === '1', seen1 && seen1.iv);
  check(`${SZ} 蓄力：出手轮目标连线常驻（不用悬停）`, !!seen1 && seen1.iv.lines, seen1 && seen1.iv);
  check(`${SZ} 蓄力：浮窗写明释放时机 / 伤害→目标 / 打断条件 / 还差多少`, !!seen1 && /这一轮敌方回合出手/.test(seen1.tip) && /伤害/.test(seen1.tip) && /≥ 30 伤害/.test(seen1.tip) && /再造成 30 伤害即可打断/.test(seen1.tip), seen1 && seen1.tip.slice(0, 300));
  if (seen1) {
    await park(page);
    await c.shot(`${SZ}_charge_1`);
    const a = await enemyUiAudit(page);
    check(`${SZ} 蓄力：出手轮头顶一列（名字 / 意图牌 / 蓄力条）不被挡、不互压`, a.bad.length === 0, auditLine(a));
    // 打一张攻击牌在哨兵身上：打断进度跟着走
    const played = await page.evaluate(async (id) => {
      const st = window.__ts.state();
      for (const pid of ['p1', 'p2']) {
        const p = st.players[pid];
        for (const h of p.hand) { const r = window.__ts.dispatch({ type: 'playCard', pid, uid: h.uid, target: id }); await window.__ts.idle(); if (r && r.ok !== false && r.ok !== null) return { pid, card: h.id }; }
      }
      return null;
    }, s.id);
    const after = await intentOf(s.id), tip2 = await tipOf(s.id);
    const cd = await page.evaluate((id) => window.__ts.state().enemies.find((x) => x.id === id).chargeDmg | 0, s.id);
    check(`${SZ} 蓄力：打了一张牌后打断进度 = 已受伤害 / 30，浮窗"还差"同步`, !!played && cd > 0 && (cd >= 30 ? true : Math.abs(after.chgFill - cd / 30) < 0.01 && tip2.includes(`再造成 ${30 - cd} 伤害即可打断`)), { played, cd, after, tip: tip2.slice(0, 160) });
  }
}
