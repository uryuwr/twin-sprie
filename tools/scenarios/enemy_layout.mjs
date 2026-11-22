/* 敌人站位 · 名字 / 血条 / 状态行 / 意图牌不被遮挡（战斗视觉岗 2026-11-21，制作人反馈 #5）
 * 运行：node tools/run.mjs enemy_layout；W=1600 H=900 node tools/run.mjs enemy_layout（一个浏览器，约 2 分钟）
 * 做法：按全部遭遇逐个走局内入口 __run.quickBattle(enc)（开战后演出速度 0），停在玩家回合、鼠标移开（手牌静止），
 *   enemyUiAudit：每只活着的敌人的名字牌（悬停时）、血条、状态行、意图牌，和界面层常驻元素（手牌、结束回合、搭档面板、星位盘面板、顶栏…）不相交、不出画面。
 *   拖牌瞄准（按住手牌往上拖 60 px）时每只敌人的命中区上都找得到 elementFromPoint 落在它身上的点；整轮不请求 backgrounds/ 生图背景。
 * 截图：work/shots/enemy_layout_<尺寸>_<遭遇>.png（几场代表性的）。 */
import { ENCOUNTERS } from '../../src/core/index.js';
import { check, summary, watchConsole, checkErrors, idle, park } from './battle_lib.mjs';
import { enemyUiAudit, auditLine, dragHitAudit } from './enemy_ui_lib.mjs';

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
  check(`${SZ} 敌人站位：量了 ${n}/${encs.length} 场遭遇`, n > 0 && n === encs.length, n);
  check(`${SZ} 敌人名字 / 血条 / 状态行 / 意图牌不被手牌、HUD 挡住，也不出画面`, bad.length === 0, bad.slice(0, 20));
  check(`${SZ} 拖牌瞄准：每只敌人的落点都点得到（命中区不被手牌 / HUD / 别的敌人挡），且不误出牌`, dragBad.length === 0, dragBad.slice(0, 20));
  // 网络：整轮（含首领登场、全部遭遇）不请求生图背景（战斗视觉岗 2026-11-21，制作人反馈 #12）
  check(`${SZ} 网络：没有请求 backgrounds/ 或 maps/act1.webp 生图背景`, aiReq.size === 0, [...aiReq].slice(0, 5));
  await checkErrors(page, `${SZ} enemy_layout`);
  summary('enemy_layout');
}
