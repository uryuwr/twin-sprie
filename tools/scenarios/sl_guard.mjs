/* 存档与防 SL v1 · 进度保护（玩法系统 2026-11-21；设计 doc/twin-spire/design/存档与防SL_v1.md）
 * 运行：node tools/run.mjs sl_guard（1280×720）；W=1600 H=900 node tools/run.mjs sl_guard 再跑一次。一个浏览器，约 2–3 分钟。
 *   缺省随机局种子；RUNSEED=N 固定（RUNSEED=5：首战掉星露，多一步奖励；RUNSEED=6：不掉）。
 * 路线（主菜单 / 选角 / 物资 / 地图 / 出牌 / 设置都用真鼠标或键盘；规则结果从 __run / __ts 核对）：
 *   A 主菜单 → 新的旅程 → 单人双控 → 露缇亚 + 菲尔 → 出发；首局物资（每人从自己面前 2 件里挑）刷新后还是同一批、意向还在 → 收下
 *   B 地图点第 1 层 → 战斗：真鼠标打一张牌、E 结束两人的回合 → 敌方回合；页面隐藏时演出暂停、状态照常存（visibilitychange）
 *     → 局内拦 F5 / Ctrl+R / Ctrl+W（主菜单不拦）、beforeunload 弹浏览器确认（?guard=1）→ 刷新 → 继续旅程
 *     → 同一场、刷新前那一刻：手牌 / 敌人生命 / 回合 / 校验和逐值一致；地图上该节点已锁定（还在这一步、路径不变）
 *   B2 回到主页（战斗中）：战斗右上角"设置"→ 浮层盖在战斗上（Esc 只关浮层）→ 本局：回到主页是普通次按钮、重打 / 放弃在战斗中置灰
 *      → 回到主页 → 主菜单 + 提示"进度已自动保存"、防误触解除 → 继续旅程 → 同一场、离开前那一刻
 *   C 打完：胜负一出来就结算存档（面板还没点）→ 刷新 → 继续 → 奖励页，奖励内容与刷新前一致；领完奖励链（可能多一步星露）→ 地图
 *   D 设置 → 本局 → 重打本局 → 二次确认文案 → 回到第一幕开头：同一张星图 / 同一批物资；局外进度（星图点、局数）不动
 *   E 自动接着走：?resume=1 刷新 → 不经主菜单直接回到当前这一步（标签页被回收后重新打开同一路径）
 *   F 事件：进一个事件 → 刷新 → 同一事件、同样的选项；点一个选项结算 → 刷新 → 还是结算后的结果、不能重选
 *   G 商店：真鼠标买一张 → 刷新 → 同样的货架、已买的保持已买、金币已扣
 *   H 全屏游玩：主菜单入口 / 设置 · 画质的开关（headless 下 Fullscreen API 可能被拒，进不去只记 WARN）；退出全屏后"回到全屏"提示几秒淡出
 *   每段查 __errors；截图 work/shots/sl_guard_<尺寸>_*.png */
import * as core from '../../src/core/index.js';
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, hitPoint, cardSel, hitSel } from './battle_lib.mjs';
import { finishRewards } from './reward_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const RUNSEED = /^\d{1,9}$/.test(process.env.RUNSEED || '') ? process.env.RUNSEED : '';   // 缺省随机种子（同真玩家）
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
const runState = (page) => page.evaluate(() => window.__run && window.__run.state());
const saved = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('ts_run_save_v1') || 'null'); } catch (e) { return null; } });
async function waitScreen(page, name, ms = 15000) {
  try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; }
}
async function waitFn(page, fn, arg, ms = 10000) { try { await page.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { return false; } }
const J = (x) => JSON.stringify(x);

export default async function (page, c) {
  const con = watchConsole(page);
  const base = new URL(page.url()).origin + '/';
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.type()); d.accept().catch(() => {}); });   // beforeunload：接受（真的离开）
  /** 刷新并等就绪（query 换成给定的）。 */
  async function reload(query) {
    if (RUNSEED) query = (query ? query + '&' : '') + 'runseed=' + RUNSEED;   // RUNSEED=N：固定局种子复现（src/run/test_seed.js）
    await page.goto(base + (query ? '?' + query : ''));
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  }
  /** 主菜单 → 继续旅程。 */
  async function cont() {
    check(`${TAG} 刷新后在主菜单`, await waitScreen(page, 'title', 8000), await scr(page));
    await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
    await page.waitForFunction(() => window.__run.screen() !== 'title', null, { timeout: 8000 }).catch(() => {});
  }
  const snapB = () => page.evaluate(() => { const S = window.__ts.state(); return S ? { hand1: S.players.p1.hand.map((x) => x.uid + ':' + x.id), hand2: S.players.p2.hand.map((x) => x.uid + ':' + x.id), foes: S.enemies.map((e) => e.id + ':' + e.hp + ':' + e.alive), turn: S.turn, phase: S.phase, sum: window.__ts.checksum(), log: window.__ts.log().length, enc: window.__ts.config().enc, seed: window.__ts.config().seed } : null; });

  await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts_run_meta_v1', 'ts.fullscreen', 'ts.actors.powerSave']) localStorage.removeItem(k); localStorage.setItem('ts.story', 'skip'); sessionStorage.removeItem('ts.runLive'); });
  await reload('guard=1');

  /* A 开局：首局物资 */
  check(`${TAG} 主菜单：防误触不拦（不在局内）`, await page.evaluate(() => { const e = new KeyboardEvent('keydown', { key: 'F5', cancelable: true }); window.dispatchEvent(e); return !e.defaultPrevented && window.__session.inRun() === false; }));
  await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
  await waitScreen(page, 'mode');
  await clickSel(page, '[data-act="mode"][data-arg="host"]');
  await waitScreen(page, 'lobbyHost');
  await clickSel(page, '[data-act="single"]');
  await waitScreen(page, 'select');
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]');
  await clickSel(page, '[data-act="startRun"]');
  check(`${TAG} 出发 → 物资`, await waitScreen(page, 'box'));
  const R0 = await runState(page);
  check(`${TAG} 开局就有存档（进物资页那一刻）`, !!(await saved(page)) && (await saved(page)).step.t === 'box');
  const mine = R0.step.mine || null;
  const g1 = mine ? mine.p1[0] : 0, g2 = mine ? mine.p2[0] : 1;
  await clickSel(page, `[data-act="boxGive"][data-arg="p1:${g1}"]`);
  await reload('guard=1');
  await cont();
  const R0b = await runState(page);
  check(`${TAG} 物资页刷新：同一批物资（首局挑遗物）、已放的意向还在`, (await scr(page)) === 'box' && J(R0b.step.items) === J(R0.step.items) && R0b.step.own.p1 === g1 && J(R0b.rs) === J(R0.rs), { own: R0b.step.own });
  await clickSel(page, `[data-act="boxGive"][data-arg="p2:${g2}"]`);
  await clickSel(page, '[data-act="boxTake"]');
  check(`${TAG} 收下 → 地图`, await waitScreen(page, 'map'));

  /* B 第 1 层战斗：真鼠标出牌 → 结束回合 → 刷新 → 回到刷新前那一刻 */
  if (await page.evaluate(() => !!document.querySelector('.sm-map.is-plan'))) { await clickSel(page, '[data-ts="mapGo"]'); await c.wait(1000); }
  const np = await hitPoint(page, '#rn-nodes .sn.is-reach .hit');
  check(`${TAG} 可达节点点得到`, !!np);
  if (np) { await page.mouse.move(np.x, np.y, { steps: 4 }); await page.mouse.down(); await page.mouse.up(); }
  check(`${TAG} 第 1 层普通战：进战斗`, await waitScreen(page, 'battle', 8000));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  await idle(page);
  const runB = await runState(page);
  const node = runB.pos;
  const B0 = await snapB();
  // 真鼠标：1P 打第一张能打的攻击牌（点牌 → 点敌人）
  const S0 = await page.evaluate(() => window.__ts.state());
  const atk = S0.players.p1.hand.find((h) => ['strike', 'starMark', 'breakStar', 'twinShot', 'rapidFire'].includes(h.id));
  const foe = S0.enemies.find((e) => e.alive);
  if (atk && foe) {
    await clickSel(page, cardSel('p1', atk.uid));
    await c.wait(200);
    await clickSel(page, hitSel(foe.id), { steps: 6 });
    await idle(page);
  }
  const B1 = await snapB();
  check(`${TAG} 真鼠标打出一张牌（指令日志 +1）`, !!atk && B1.log === B0.log + 1, { atk: atk && atk.id, log: [B0.log, B1.log] });
  check(`${TAG} 每条战斗指令都追加进存档（step.blog）`, ((await saved(page)).step.blog || []).length === B1.log, { blog: ((await saved(page)).step.blog || []).length, log: B1.log });
  // 1P 按 E 准备（自动切到 2P）；页面隐藏后 2P 按 E：规则照常结算（敌方回合）并存档，演出停在原处；再显示时接着播
  await page.keyboard.press('e');
  await idle(page);
  await page.evaluate(() => { window.__hid = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!window.__hid }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (window.__hid ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.keyboard.press('e');
  await c.wait(900);
  const hid = await page.evaluate(() => ({ busy: window.__ts.vm().busy, shownTurn: (window.__ts.shown() || {}).turn, turn: window.__ts.state().turn, log: window.__ts.log().length, blog: (JSON.parse(localStorage.getItem('ts_run_save_v1')).step.blog || []).length }));
  check(`${TAG} 页面隐藏：规则照常结算并存档、演出停在原处（不推进呈现状态）`, hid.turn > B1.turn && hid.shownTurn === B1.turn && hid.blog === hid.log, hid);
  await page.evaluate(() => { window.__hid = false; document.dispatchEvent(new Event('visibilitychange')); });
  await idle(page);
  const B2 = await snapB();
  check(`${TAG} 再显示：接着播完，进入下一回合`, B2.turn > B1.turn && B2.phase === 'player' && (await page.evaluate(() => window.__ts.shown().turn)) === B2.turn, { turn: B2.turn });
  // 防误触：局内拦 F5 / Ctrl+R / Ctrl+W
  const blocked = await page.evaluate(() => ['F5', 'r', 'w'].map((k) => { const e = new KeyboardEvent('keydown', { key: k, ctrlKey: k !== 'F5', cancelable: true, bubbles: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
  check(`${TAG} 局内：F5 / Ctrl+R / Ctrl+W 被拦下`, blocked.every(Boolean) && (await page.evaluate(() => window.__session.stats.blocked)) >= 3, blocked);
  check(`${TAG} 局内：beforeunload 已挂（?guard=1）`, await page.evaluate(() => window.__session.guardOn && window.__session.inRun()));
  await c.shot(`${TAG}_battle_before`);
  await reload('guard=1');
  if (dialogs.includes('beforeunload')) check(`${TAG} 刷新时浏览器弹出"确定离开？"（beforeunload）`, true);
  else warn(`${TAG} 刷新时没看到 beforeunload 确认框（headless 可能不弹：需要页面有过用户激活）`, dialogs);
  await cont();
  check(`${TAG} 继续旅程：回到战斗（不是地图）`, (await scr(page)) === 'battle', await scr(page));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  await idle(page);
  const B3 = await snapB();
  check(`${TAG} 刷新后回到刷新前那一刻：同遭遇、同种子`, B3.enc === B2.enc && B3.seed === B2.seed, [B3.enc, B2.enc, B3.seed, B2.seed]);
  check(`${TAG} 刷新后：手牌、敌人生命、回合逐值一致`, J(B3.hand1) === J(B2.hand1) && J(B3.hand2) === J(B2.hand2) && J(B3.foes) === J(B2.foes) && B3.turn === B2.turn, { before: B2, after: B3 });
  check(`${TAG} 刷新后：战斗校验和、指令条数一致`, B3.sum === B2.sum && B3.log === B2.log, [B3.sum, B2.sum, B3.log, B2.log]);
  { const cfg = await page.evaluate(() => window.__ts.config()); const S = core.createBattle(cfg).state; check(`${TAG} 读档的开战配置开出来的起手牌 = 第一次进这场时的起手牌（同一场）`, J(S.players.p1.hand.map((x) => x.uid + ':' + x.id)) === J(B0.hand1) && J(S.players.p2.hand.map((x) => x.uid + ':' + x.id)) === J(B0.hand2), { now: S.players.p1.hand.map((x) => x.id), first: B0.hand1 }); }
  const runB2 = await runState(page);
  check(`${TAG} 地图上该节点已锁定：还在这一步、路径不变（不能回地图改路线）`, runB2.step.t === 'battle' && runB2.pos === node && J(runB2.path) === J(runB.path) && runB2.st.nodes === runB.st.nodes);
  check(`${TAG} 回放自查（同配置 + 同指令 = 同状态）`, await page.evaluate(() => window.__ts.replayCheck().ok));
  await c.shot(`${TAG}_battle_after`);
  await checkErrors(page, `${TAG} 战斗读档`);

  /* B2 回到主页（战斗中） */
  const toastText = () => page.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || '');
  check(`${TAG} 战斗右上角有"设置"、点得到`, !!(await hitPoint(page, '[data-ts="runBattleMenu"]')));
  await clickSel(page, '[data-ts="runBattleMenu"]');
  await c.wait(300);
  const ovB = await page.evaluate(() => { const p = document.querySelector('[data-ts="runSettings"]'); if (!p) return null; const r = p.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + 30); return { vis: getComputedStyle(p).visibility, onTop: !!t && p.contains(t), home: !!document.querySelector('[data-act="saveQuit"]:not(.is-danger):not([data-off])'), rstOff: !!document.querySelector('[data-act="restart"][data-off]'), abOff: !!document.querySelector('[data-act="abandon"][data-off]'), homeTxt: (document.querySelector('[data-act="saveQuit"]') || {}).textContent }; });
  check(`${TAG} 战斗里打开设置：浮层盖在战斗上、点得到`, !!ovB && ovB.vis === 'visible' && ovB.onTop, ovB);
  check(`${TAG} 设置 · 本局：「回到主页」是普通次按钮；重打 / 放弃在战斗中置灰`, !!ovB && ovB.home && /回到主页/.test(ovB.homeTxt) && ovB.rstOff && ovB.abOff, ovB);
  await c.shot(`${TAG}_battle_settings`);
  const tB = (await snapB()).turn;
  await page.keyboard.press('Escape');
  await c.wait(200);
  check(`${TAG} 战斗里 Esc 只关设置浮层（战斗没动）`, !(await page.evaluate(() => !!document.querySelector('[data-ts="runSettings"]'))) && (await snapB()).turn === tB && (await scr(page)) === 'battle');
  const BH = await snapB();
  await clickSel(page, '[data-ts="runBattleMenu"]');
  await c.wait(250);
  await clickSel(page, '[data-act="saveQuit"]');
  check(`${TAG} 战斗中回到主页 → 主菜单`, await waitScreen(page, 'title', 5000), await scr(page));
  check(`${TAG} 回到主页的提示："进度已自动保存，可在主菜单「继续旅程」回来"`, /进度已自动保存/.test(await toastText()) && /继续旅程/.test(await toastText()), await toastText());
  check(`${TAG} 回到主页后防误触解除（主菜单不拦 F5、不在局内）`, await page.evaluate(() => { const e = new KeyboardEvent('keydown', { key: 'F5', cancelable: true }); window.dispatchEvent(e); return !e.defaultPrevented && !window.__session.inRun() && sessionStorage.getItem('ts.runLive') === null; }));
  check(`${TAG} 战斗画面已收起`, await page.evaluate(() => getComputedStyle(document.getElementById('ts-stage')).visibility === 'hidden'));
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  check(`${TAG} 继续旅程：回到这一场战斗`, await waitScreen(page, 'battle', 8000), await scr(page));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  await idle(page);
  const BH2 = await snapB();
  check(`${TAG} 回到主页再继续：同一场、离开前那一刻（手牌 / 敌人生命 / 回合 / 校验和）`, BH2.enc === BH.enc && BH2.seed === BH.seed && J(BH2.hand1) === J(BH.hand1) && J(BH2.foes) === J(BH.foes) && BH2.turn === BH.turn && BH2.sum === BH.sum, { BH, BH2 });
  check(`${TAG} 继续后防误触重新生效`, await page.evaluate(() => window.__session.inRun()));
  await checkErrors(page, `${TAG} 战斗中回到主页`);

  /* C 打完：胜负一出来就结算存档 → 刷新 → 奖励页一致 */
  await page.evaluate(() => window.__ts.speed(0));
  for (let round = 0; round < 40; round++) {
    const st = await page.evaluate(() => window.__ts.state());
    if (!st || st.phase !== 'player') break;
    for (const pid of ['p1', 'p2']) {
      for (let k = 0; k < 8; k++) {
        const s2 = await page.evaluate(() => window.__ts.state());
        if (s2.phase !== 'player') break;
        const P = s2.players[pid], f = s2.enemies.find((e) => e.alive);
        if (!f || P.down) break;
        const card = P.hand.find((h) => ['strike', 'twinShot', 'rapidFire', 'starMark', 'breakStar'].includes(h.id));
        if (!card) break;
        const r = await page.evaluate((cmd) => window.__ts.dispatch(cmd), { type: 'playCard', pid, uid: card.uid, target: f.id });
        await idle(page);
        if (!r || r.ok === false) break;
      }
    }
    for (const pid of ['p1', 'p2']) { await page.evaluate((p) => window.__ts.dispatch({ type: 'endTurn', pid: p }), pid); await idle(page); }
  }
  const end = await page.evaluate(() => window.__ts.state().phase);
  await page.waitForSelector('[data-ts="runBattleEnd"]:not([hidden])', { timeout: 6000 }).catch(() => {});
  if (end !== 'won') {
    check(`${TAG} 输了：胜负出来那一刻就结算（存档已清，刷新不能重打）`, end === 'lost' && !(await saved(page)), end);
    warn(`${TAG} 贪心出牌输了这一场：C–G 段跳过`);
    await checkErrors(page, `${TAG} 失败`);
    summary('sl_guard ' + TAG);
    return;
  }
  const svWon = await saved(page);
  check(`${TAG} 胜利面板还没点：存档里已经是奖励页（胜负出来就结算）`, !!svWon && svWon.step && svWon.step.t === 'reward' && svWon.battlesDone === runB.battlesDone + 1, svWon && svWon.step && svWon.step.t);
  await reload('guard=1');
  await cont();
  check(`${TAG} 胜利后刷新：回到奖励页（不能重打这一场）`, (await scr(page)) === 'reward', await scr(page));
  const rw = await runState(page);
  check(`${TAG} 奖励页刷新：奖励内容、金币、随机流和刷新前一致`, J(rw.step.cols) === J(svWon.step.cols) && rw.P.p1.gold === svWon.P.p1.gold && J(rw.rs) === J(svWon.rs));
  await clickSel(page, '[data-act="rpick"][data-arg="p1:0"]');
  await reload('guard=1');
  await cont();
  const rw2 = await runState(page);
  check(`${TAG} 奖励页选了一张再刷新：选择还在、选项不变`, (await scr(page)) === 'reward' && rw2.step.cols.p1.pick === rw.step.cols.p1.opts[0].id && J(rw2.step.cols.p2.opts) === J(rw.step.cols.p2.opts));
  await clickSel(page, '[data-act="rpick"][data-arg="p2:0"]');
  // 卡牌奖励之后可能还有「星露 · 战利品」（普通战 20% 起）/ 跳过选牌 · 锻星（精英）：一律交给公用件领完（reward_lib.finishRewards）
  const fin = await finishRewards(page);
  console.log(`  ${TAG} 战后奖励链：${fin.steps.join(' → ')} → ${fin.screen}`);
  check(`${TAG} 奖励 → 地图`, fin.ok && (await waitScreen(page, 'map')), fin);
  // 地图上回到主页 → 继续旅程回到地图同一位置
  { const pos = (await runState(page)).pos;
    await clickSel(page, '#rn-stage .sm-set[data-act="settings"]');
    await clickSel(page, '[data-act="setTab"][data-arg="run"]');
    await clickSel(page, '[data-act="saveQuit"]');
    check(`${TAG} 地图上回到主页 → 主菜单`, await waitScreen(page, 'title', 5000));
    await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
    check(`${TAG} 继续旅程回到地图同一位置`, (await waitScreen(page, 'map', 5000)) && (await runState(page)).pos === pos); }
  await c.shot(`${TAG}_reward_done`);

  /* D 重打本局（设置 → 本局） */
  const metaBefore = await page.evaluate(() => localStorage.getItem('ts_run_meta_v1'));
  await clickSel(page, '#rn-stage .sm-set[data-act="settings"]');
  await clickSel(page, '[data-act="setTab"][data-arg="run"]');
  await c.shot(`${TAG}_settings_run`);
  await clickSel(page, '[data-act="restart"]');
  const cf = await page.evaluate(() => (document.querySelector('[data-ts="runConfirm"]') || {}).textContent || '');
  check(`${TAG} 重打本局：二次确认写清"进度丢失、第一幕开头、同一张星图、不结算"`, /当前进度会丢失/.test(cf) && /第一幕开头/.test(cf) && /同一张星图/.test(cf) && /不结算星图点/.test(cf), cf);
  await c.shot(`${TAG}_restart_confirm`);
  await clickSel(page, '[data-ts="runConfirm"] [data-act="restartYes"]');
  check(`${TAG} 重打本局：回到第一幕开头的物资页`, await waitScreen(page, 'box', 8000), await scr(page));
  const RR = await runState(page);
  check(`${TAG} 重打本局：同一种子、同一张星图、同一批物资、同一份随机流`, RR.seed === R0.seed && J(RR.map) === J(R0.map) && J(RR.step.items) === J(R0.step.items) && J(RR.rs) === J(R0.rs) && RR.path.length === 1 && RR.asc === R0.asc && RR.bossId === R0.bossId);
  check(`${TAG} 重打本局：局外进度不结算`, (await page.evaluate(() => localStorage.getItem('ts_run_meta_v1'))) === metaBefore);
  check(`${TAG} 重打本局：存档换成新开局`, (await saved(page)).path.length === 1 && (await saved(page)).step.t === 'box');

  /* E 自动接着走（?resume=1：webdriver 下缺省不接） */
  await reload('guard=1&resume=1');
  check(`${TAG} ?resume=1 刷新：不经主菜单，直接回到当前这一步`, await waitScreen(page, 'box', 8000), await scr(page));
  await page.evaluate(() => { window.__run.app.go('title'); });
  await reload('guard=1&resume=1');
  check(`${TAG} 回过主菜单再刷新：不自动进局（标签页不在局里）`, await waitScreen(page, 'title', 8000), await scr(page));

  /* F 事件：同一事件同样的选项；结算后不能撤销 */
  const ev = await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    for (let s = 1; s < 80; s++) {
      const run = flow.newRun(300 + s, { p1: 'lutia', p2: 'gunner' }, 'single'); run.steps = []; run.step = null;
      const ks = run.map.nodes.filter((k) => run.map.type[k] === 'Q');
      for (const k of ks) { const r2 = JSON.parse(JSON.stringify(run)); flow.enterNode(r2, k, A); if (r2.step && r2.step.t === 'event') { A.startRun(r2); return { id: r2.step.ev, seed: 300 + s }; } }
    }
    return null;
  });
  check(`${TAG} 进了一个事件`, !!ev && (await scr(page)) === 'event', ev);
  if (ev) {
    const e0 = await runState(page);
    const opts0 = await page.evaluate(() => [...document.querySelectorAll('#rn-scr [data-act^="ev"]')].map((e) => e.dataset.act + '=' + (e.dataset.arg || '')));
    await reload('guard=1'); await cont();
    const e1 = await runState(page);
    const opts1 = await page.evaluate(() => [...document.querySelectorAll('#rn-scr [data-act^="ev"]')].map((e) => e.dataset.act + '=' + (e.dataset.arg || '')));
    check(`${TAG} 事件刷新：同一事件、同样的选项、随机流不动`, (await scr(page)) === 'event' && e1.step.ev === e0.step.ev && J(opts1) === J(opts0) && J(e1.rs) === J(e0.rs), { ev: e1.step.ev, opts0, opts1 });
    // 点一个选项结算（共同决定 / 认领 / 暗选：第一个能点的；各自选择：两人各点第一个，再点"一起结算"）
    const pickEv = async () => {
      for (const sel of ['[data-act="evPick"]:not([data-off])', '[data-act="evSecret"]:not([data-off])']) if (await clickSel(page, sel)) return true;
      const a = await clickSel(page, '[data-act="evEach"][data-arg^="p1:"]:not([data-off])'), b = await clickSel(page, '[data-act="evEach"][data-arg^="p2:"]:not([data-off])');
      if (a && b) return !!(await clickSel(page, '[data-act="evEachGo"]'));
      return false;
    };
    const did = await pickEv();
    await c.wait(300);
    const e2 = await runState(page);
    if (did && e2.step && e2.step.t === 'event' && e2.step.phase === 'done') {
      await reload('guard=1'); await cont();
      const e3 = await runState(page);
      check(`${TAG} 事件结算后刷新：还是结算后的结果（不能重选）`, e3.step.t === 'event' && e3.step.phase === 'done' && J(e3.step.res) === J(e2.step.res) && J(e3.P) === J(e2.P));
      await c.shot(`${TAG}_event_done`);
    } else warn(`${TAG} 事件选项没点成或直接进了下一步（${e2.step ? e2.step.t : 'map'}）：只验了选择前`, { did });
  }
  await checkErrors(page, `${TAG} 事件`);

  /* G 商店：已买的保持已买 */
  const sh = await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(41, { p1: 'lutia', p2: 'gunner' }, 'single'); run.steps = []; run.step = null;
    run.P.p1.gold = 400; run.P.p2.gold = 400;
    const k = run.map.nodes.find((x) => run.map.type[x] === 'S');
    if (!k) return null;
    flow.enterNode(run, k, A); A.startRun(run);
    return k;
  });
  check(`${TAG} 进商店`, !!sh && (await waitScreen(page, 'shop', 5000)), await scr(page));
  if (sh) {
    const s0 = await runState(page);
    const b = await clickSel(page, '[data-act="buy"][data-arg^="shp1:0:p1"]:not([data-off])') || await clickSel(page, '[data-act="buy"]:not([data-off])');
    await c.wait(250);
    const s1 = await runState(page);
    const bought = s1.P.p1.gold + s1.P.p2.gold < s0.P.p1.gold + s0.P.p2.gold;
    check(`${TAG} 商店：真鼠标买了一件`, !!b && bought, { gold: [s0.P.p1.gold, s1.P.p1.gold] });
    await reload('guard=1'); await cont();
    const s2 = await runState(page);
    check(`${TAG} 商店刷新：同样的货架、已买的保持已买、金币已扣`, (await scr(page)) === 'shop' && J(s2.step.shelf) === J(s1.step.shelf) && J(s2.step.cr) === J(s1.step.cr) && s2.P.p1.gold === s1.P.p1.gold && s2.P.p2.gold === s1.P.p2.gold && J(s2.rs) === J(s1.rs));
    await c.shot(`${TAG}_shop_after`);
  }
  await checkErrors(page, `${TAG} 商店`);

  /* H 全屏游玩 */
  await page.evaluate(() => { window.__run.app.go('title'); });
  await waitScreen(page, 'title');
  const fsBtn = await page.evaluate(() => !!document.querySelector('[data-ts="fsEnter"]'));
  check(`${TAG} 主菜单有"全屏游玩"入口`, fsBtn);
  if (fsBtn) {
    await clickSel(page, '[data-ts="fsEnter"]');
    await c.wait(600);
    check(`${TAG} 全屏游玩：偏好记成开`, await page.evaluate(() => localStorage.getItem('ts.fullscreen') === 'on'));
    const inFs = await page.evaluate(() => !!document.fullscreenElement);
    if (inFs) check(`${TAG} 全屏游玩：进入全屏`, true); else warn(`${TAG} headless 下 Fullscreen API 没进入全屏（浏览器限制），只验偏好与提示`);
    if (inFs) await page.evaluate(() => document.exitFullscreen()).catch(() => {});
    const hint = inFs ? await waitFn(page, () => window.__session.hintShown(), null, 3000) : await page.evaluate(() => window.__session.simulateFsExit());
    check(`${TAG} 退出全屏后右上角出"回到全屏"提示`, hint && (await page.evaluate(() => { const e = document.querySelector('[data-ts="fsHint"]'); if (!e) return false; const r = e.getBoundingClientRect(); return r.right > innerWidth - 40 && r.top < 60; })));
    await c.shot(`${TAG}_fs_hint`);
    check(`${TAG} "回到全屏"几秒后自动淡出`, await waitFn(page, () => !window.__session.hintShown(), null, 7000));
    // 设置 · 画质里的开关
    await clickSel(page, '[data-ts="runMenu"][data-k="set"]');
    await clickSel(page, '[data-act="setTab"][data-arg="gfx"]');
    check(`${TAG} 设置 · 画质：有"全屏游玩"开关、当前为开`, await page.evaluate(() => /全屏游玩/.test(document.querySelector('[data-ts="runSettings"]').textContent) && !!document.querySelector('[data-act="setVal"][data-arg="fs:开"].is-on')));
    await clickSel(page, '[data-act="setVal"][data-arg="fs:关"]');
    check(`${TAG} 设置关掉全屏：偏好清掉`, await page.evaluate(() => localStorage.getItem('ts.fullscreen') === null));
    await page.keyboard.press('Escape');
  }
  await checkErrors(page, `${TAG} 全屏`);
  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  summary('sl_guard ' + TAG);
}
