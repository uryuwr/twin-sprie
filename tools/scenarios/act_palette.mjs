/* 进战斗时的本幕色板（战斗视觉岗 2026-11-23；坑_背景与统一渲染 SV2 / AP1）
 * 运行：node tools/run.mjs act_palette（缺省 1280×720；v1 / v2 两种观感各走一遍，约 2 分钟）。
 * 查：不经地图跃迁进第二幕到终幕的战斗时，全局舞台的幕（stats().act、色板 rig、v2 烘焙键）和面板环境光 --amb 都是本局 run.act 那一幕：
 *   A quickBattle 直进第三幕（HB1）       B quickBattle 直进终幕首领（B4）        C 回到第一幕（不残留上一场的幕）
 *   D 读档：第二幕战斗中 ?resume=1 刷新自动接着走；再刷新 → 主菜单「继续旅程」
 *   E 第二幕开局第一场：第一幕首领 → 碎片 → 虫洞 → 着陆 → 第二幕地图 → 进节点（有跃迁）
 * 局域网客户端（加入 / 重连拿到的开战配置）由 node tools/run/test_act_palette.mjs 覆盖。 */
import { check, summary, watchConsole, checkErrors, idle, clickSel } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
async function waitScreen(page, name, ms = 15000) {
  try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; }
}

/** 战斗开场演出播完、舞台至少画过一帧（v2 时等程序编译完并烘过）。 */
async function settle(page, look) {
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().warp === 1, null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => { try { if (window.__cutin && window.__cutin.busy()) window.__cutin.skip(); } catch (e) { /* */ } });
  if (look === 'v2') await page.waitForFunction(() => window.__tsStage.lookStats().on && window.__tsStage.lookStats().bakes > 0, null, { timeout: 30000 }).catch(() => {});
  await idle(page, 20000).catch(() => {});
  await page.waitForTimeout(300);
}

/** 读当前的幕：run / 战斗配置 / 舞台 / 色板 / v2 烘焙键 / 面板环境光（按 director.ambOf 算期望值）。 */
async function probe(page) {
  return page.evaluate(async () => {
    const { ambOf } = await import('/src/battle/director.js');
    const g = window.__tsStage, st = g ? g.stats() : null, ls = g && g.lookStats ? g.lookStats() : null;
    const run = window.__run.app.run, cfg = window.__ts.config ? window.__ts.config() : null;
    const n = run ? run.act || 1 : 1;
    const amb = getComputedStyle(document.documentElement).getPropertyValue('--amb').trim();
    return {
      runAct: n, cfgAct: cfg ? cfg.act : null, scene: st && st.scene, act: st && st.act, rig: st && st.rig, look: g && g.look,
      l2Act: ls && ls.l2Key ? ls.l2Key.split('|')[4] : null, l2On: !!(ls && ls.on),
      amb, ambWant: ambOf(n).amb, enc: window.__ts.state() && window.__ts.state().enc,
    };
  });
}
function judge(label, p, look) {
  const want = String(p.runAct);
  check(`${TAG} ${look} ${label}：舞台在战斗场景、幕号 = run.act ${want}`, p.scene === 'battle' && p.act === want, p);
  check(`${TAG} ${look} ${label}：色板（rig）是第 ${want} 幕`, p.rig === want, p);
  check(`${TAG} ${look} ${label}：面板环境光 --amb 是第 ${want} 幕`, p.amb.replace(/\s/g, '') === p.ambWant.replace(/\s/g, ''), p);
  check(`${TAG} ${look} ${label}：战斗配置带幕号`, p.cfgAct === p.runAct, p);
  if (look === 'v2') check(`${TAG} ${look} ${label}：v2 远中景按第 ${want} 幕烘焙`, p.l2On && p.l2Act === want, p);
}

export default async function (page, c) {
  const con = watchConsole(page);
  const base = new URL(page.url()).origin + '/';
  async function go(query) {
    await page.goto(base + (query ? '?' + query : ''));
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  }
  const quick = (enc, o) => page.evaluate(([enc, o]) => window.__run.quickBattle(enc, o), [enc, o]);

  for (const look of ['v1', 'v2']) {
    const lq = look === 'v2' ? 'stagelook=v2' : '';
    await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts.actors.powerSave']) localStorage.removeItem(k); localStorage.setItem('ts.story', 'skip'); sessionStorage.removeItem('ts.runLive'); });
    await go(lq);

    /* A / B / C：quickBattle 直进（不经地图跃迁） */
    await quick('HB1', { act: 3 }); await settle(page, look);
    judge('A quickBattle 直进第三幕', await probe(page), look);
    await c.shot(`act_palette_${look}_${TAG}_a3`);
    await quick('B4', { act: 4, kind: 'boss' }); await settle(page, look);
    judge('B quickBattle 直进终幕首领', await probe(page), look);
    await quick('H1', { act: 1 }); await settle(page, look);
    judge('C 回到第一幕（不残留上一场的幕）', await probe(page), look);
    await checkErrors(page, `${TAG} ${look} quickBattle`);

    /* D：读档回到第二幕战斗 */
    await quick('HA2', { act: 2 }); await settle(page, look);
    judge('D0 quickBattle 直进第二幕', await probe(page), look);
    check(`${TAG} ${look} D 存档停在第二幕战斗`, await page.evaluate(() => { try { const s = JSON.parse(localStorage.getItem('ts_run_save_v1') || 'null'); const r = s && (s.run || s); return !!r && r.act === 2 && r.step && r.step.t === 'battle'; } catch (e) { return false; } }));
    await go((lq ? lq + '&' : '') + 'resume=1');
    check(`${TAG} ${look} D1 ?resume=1 刷新直接回到战斗`, await waitScreen(page, 'battle', 15000), await scr(page));
    await settle(page, look);
    judge('D1 刷新自动接着走（第二幕战斗）', await probe(page), look);
    await c.shot(`act_palette_${look}_${TAG}_resume`);
    await go(lq);
    check(`${TAG} ${look} D2 刷新后在主菜单`, await waitScreen(page, 'title', 8000), await scr(page));
    await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
    check(`${TAG} ${look} D2 继续旅程回到战斗`, await waitScreen(page, 'battle', 15000), await scr(page));
    await settle(page, look);
    judge('D2 主菜单继续旅程（第二幕战斗）', await probe(page), look);
    await checkErrors(page, `${TAG} ${look} 读档`);

    /* E：第二幕开局第一场（第一幕首领 → 碎片 → 虫洞 → 着陆 → 第二幕地图 → 进节点，有跃迁） */
    await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); sessionStorage.removeItem('ts.runLive'); });
    await go(lq);
    await page.evaluate(() => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = flow.newRun(21, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
      A.run = run;
      flow.battleWon(run, { won: true, hp: { p1: 30, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
      for (const p of ['p1', 'p2']) { const cc = run.step.cols[p]; cc.pick = cc.opts[0].id; cc.done = true; flow.addCard(run, p, cc.pick); }
      flow.nextStep(run);
      const bx = run.step; flow.addRelic(run, 'p1', flow.relicItem(bx.items[0].id), A); flow.addRelic(run, 'p2', flow.relicItem(bx.items[1].id), A);
      flow.nextStep(run);
      A.startRun(run);
    });
    await clickSel(page, '[data-act="fragGo"]');
    await waitScreen(page, 'worm', 5000);
    await clickSel(page, '[data-act="wormGo"]');
    await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 2, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => {
      const R = window.__run, A = R.app, flow = R.flow, run = A.run, st = run.step;
      for (const [p, i] of [['p1', 0], ['p2', 1]]) { const it = st.items && st.items[i]; if (it && it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), A); }
      flow.nextStep(run); A.render();
    });
    check(`${TAG} ${look} E 着陆后在第二幕地图`, (await waitScreen(page, 'map', 8000)) && (await page.evaluate(() => window.__run.app.run.act)) === 2, await scr(page));
    await page.waitForTimeout(600);
    const warped = page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().warp < 1, null, { timeout: 8000 }).then(() => true).catch(() => false);
    await page.evaluate(() => { const R = window.__run, A = R.app, run = A.run; R.flow.enterNode(run, run.map.kids.S[0], A); A.render(); });
    check(`${TAG} ${look} E 从地图进节点放了跃迁`, await warped);
    await settle(page, look);
    judge('E 第二幕开局第一场（地图跃迁）', await probe(page), look);
    await checkErrors(page, `${TAG} ${look} 第二幕开局`);
  }
  void con;
  summary('act_palette ' + TAG);
}
