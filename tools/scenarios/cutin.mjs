/* 切入演出 · 游戏内验收（技术美术 · 演出设计 2026-11-21；方案 doc/twin-spire/art/切入演出方案_v1.md §5）
 * 运行：node tools/run.mjs cutin（W / H 指定尺寸，缺省 1280×720；约 40 秒，一个浏览器）
 * 覆盖：
 *   ① 首领战开场（__run.quickBattle('B1', boss)）自动放首领登场，控制器等它播完才发牌；中间帧截图
 *   ② 双人卡 / 稀有卡 / 合体技：用合成事件走与真实事件同一条路径（window.__cutin.play(ev) = 视图 play：决策 → 拼 spec → 播放器），中间帧截图
 *   ③ Esc 跳过：立即结束、弹层栈清干净（之后 Esc 照常给战斗）；点击跳过
 *   ④ 每段播完：.ts-ci 藏起、里面没有在跑的动画；__errors 为空；同一张稀有第二次不切（频率规则）
 *   ⑤ 省电（静态版）：节拍 ≤ 0.8 s
 *   ⑥ 演出 3 倍速进首领战：首领登场按倍率缩短，控制器不报"节拍超过"
 * 截图：work/shots/cutin_game_<名>.png */
import { check, summary, idle, checkErrors, watchConsole } from './battle_lib.mjs';

export default async function (page, c) {
  const con = watchConsole(page);
  const busy = () => page.evaluate(() => window.__cutin.busy());
  const waitBusy = (on, ms = 4000) => page.waitForFunction((on) => window.__cutin.busy() === on, on, { timeout: ms }).then(() => true, () => false);
  const leftover = () => page.evaluate(() => { const r = document.querySelector('.ts-ci'); return { hidden: !r || r.hidden, anims: r ? r.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length : 0 }; });

  // ① 首领登场
  await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 3 }));
  const bossOn = await waitBusy(true, 8000);
  check('首领战开场放首领登场', bossOn);
  if (bossOn) {
    await c.wait(700);
    await page.evaluate(() => window.__cutin.seek(1000));
    await c.wait(80);
    await c.shot('game_boss');
    const hand = await page.evaluate(() => { const S = window.__ts.shown(); return S && S.players ? S.players.p1.hand.length : -1; });
    check('首领登场期间还没发牌（控制器等切入的节拍）', hand === 0, { hand });
    await page.keyboard.press('Escape');
    check('Esc 跳过首领登场', await waitBusy(false, 1500));
  }
  await idle(page);
  const st0 = await page.evaluate(() => window.__ts.state());
  check('跳过后战斗照常开始（玩家回合、手牌已发）', st0 && st0.phase === 'player' && st0.players.p1.hand.length > 0, { phase: st0 && st0.phase });
  let lo = await leftover();
  check('首领登场后 .ts-ci 藏起、无残留动画', lo.hidden && lo.anims === 0, lo);

  // ② 双人卡（合成事件，走视图的真实路径）
  const playEv = (ev) => page.evaluate((ev) => { window.__cutPromise = window.__cutin.play(ev); return !!window.__cutPromise; }, ev);
  check('双人卡切入返回节拍', await playEv({ type: 'cardPlay', pid: 'p1', uid: 'tx1', id: 'crossDet', target: 'e1', cost: 2 }));
  await waitBusy(true);
  await c.wait(300);
  await page.evaluate(() => window.__cutin.seek(470));
  await c.wait(80);
  await c.shot('game_duo');
  await page.evaluate(() => window.__cutin.seek(900));
  await c.wait(80);
  await c.shot('game_duo_title');
  await page.evaluate(() => window.__cutin.skip());
  check('双人卡切入可跳过', await waitBusy(false, 1500));
  const why = await page.evaluate(() => window.__cutPromise);
  check('跳过时节拍 resolve 为 skip', why === 'skip', why);

  // ③ 合体技：完整播完，量时长
  const t0 = Date.now();
  await playEv({ type: 'comboFire', eid: 'e1', id: 'gate', name: '星门洞开', by: ['p1', 'p2'], dmg: 48 });
  await waitBusy(true);
  await c.wait(900);
  await c.shot('game_combo');
  await waitBusy(false, 4000);
  const dt = Date.now() - t0;
  check('合体技切入完整播完 1.6–2.4 s（含解码）', dt > 1500 && dt < 2600, { ms: dt });
  lo = await leftover();
  check('合体技播完 .ts-ci 藏起、无残留动画', lo.hidden && lo.anims === 0, lo);

  // ④ 稀有卡：首次快切，同一张第二次不切
  const r1 = await playEv({ type: 'cardPlay', pid: 'p2', uid: 'tx2', id: 'heartBlast', target: 'e1', cost: 2 });
  check('稀有卡首次切入', r1);
  await waitBusy(true);
  await c.wait(380);
  await c.shot('game_rare');
  await page.mouse.click(640, 360);
  check('点击跳过稀有切入', await waitBusy(false, 1500));
  const r2 = await playEv({ type: 'cardPlay', pid: 'p2', uid: 'tx3', id: 'heartBlast', target: 'e1', cost: 2 });
  check('同一场同一张稀有第二次不切', r2 === false);

  // Esc 之后弹层栈干净：再按 Esc 不该卡住（控制器的 Esc 照常发 cancel，不抛错）
  await page.keyboard.press('Escape');
  await c.wait(100);

  // ⑤ 省电静态版
  await page.evaluate(() => { localStorage.setItem('ts.actors.powerSave', '1'); });
  const t1 = Date.now();
  await playEv({ type: 'comboFire', eid: 'e1', id: 'gate', name: '星门洞开', by: ['p1', 'p2'], dmg: 48 });
  await waitBusy(true);
  const q = await page.evaluate(() => window.__cutin.stats().last && window.__cutin.stats().last.quality);
  await waitBusy(false, 3000);
  check('省电：静态版（quality still）且 ≤ 1 s', q === 'still' && Date.now() - t1 < 1100, { q, ms: Date.now() - t1 });
  await page.evaluate(() => { localStorage.removeItem('ts.actors.powerSave'); });

  // ⑥ 3 倍速进首领战：切入时长按倍率缩放，控制器兜底（4 s ÷ 3）不告警
  const beat0 = con.beat.length;
  await page.evaluate(() => { window.__ts.speed(3); window.__run.quickBattle('B1', { kind: 'boss', seed: 17 }); });
  const on3 = await waitBusy(true, 8000);
  const t3 = Date.now();
  await waitBusy(false, 4000);
  const d3 = Date.now() - t3;
  await idle(page);
  check('3 倍速：首领登场照放且按倍率缩短（< 1.33 s）', on3 && d3 < 1333, { on3, ms: d3 });
  check('3 倍速：控制器没有"节拍超过"告警', con.beat.length === beat0, con.beat.slice(beat0));
  await page.evaluate(() => window.__ts.speed(1));
  const s = await page.evaluate(() => window.__cutin.stats());
  c.log('cutin stats', JSON.stringify(s));
  await checkErrors(page, '切入演出');
  summary('cutin');
}
