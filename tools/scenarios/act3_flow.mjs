/* 第三幕流程场景（玩法系统 2026-11-21；dev/第三幕_落地_v1.md §7）
 * 运行：node tools/run.mjs act3_flow（1280×720）；W=1600 H=900 node tools/run.mjs act3_flow 再跑一次。
 * 走：第二幕首领胜利 → 碎片 2 / 4 → 虫洞过场（写明前往第 3 幕）→ 第三幕着陆「冰面上的信标」→ 第三幕地图（Ⅲ 渊冰星、暗域：远处节点是灰点、
 *   顶栏写明"暗域"）→ 第三幕普通战（敌人是第三幕的、演员有形象、顶栏第三幕、状态牌卡面能显示）→ 第三幕事件（id ≥ 301）
 *   → 第三幕宝箱（霜港殖民塔）→ 存档 → 整页刷新 → 继续旅程回到第三幕 → 第三幕首领胜利 → 碎片 3 / 4 → 虫洞 → 终幕着陆（MAX_ACT = 4 起；终幕流程见 act4_flow）。
 * 每屏查：不滚动、按钮点得到、__errors 为空；截图 work/shots/act3_flow_<尺寸>_*.png。 */
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, textOverflow } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());

async function shot(page, c, label, name) {
  await page.waitForTimeout(250);
  const o = await textOverflow(page, '#rn-stage').catch(() => []);
  if (o && o.length) warn(`${TAG} ${label}：文字溢出 ${o.length} 处`, o.slice(0, 4));
  const r = await page.evaluate(() => {
    const st = document.getElementById('rn-stage'); if (!st) return { ok: true };
    const miss = [];
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || cs.pointerEvents === 'none') return false; } return true; };
    for (const e of st.querySelectorAll('button[data-act]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!(t && (t === e || e.contains(t)))) miss.push(e.dataset.act);
    }
    return { sw: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight, miss: miss.slice(0, 6) };
  });
  check(`${TAG} ${label}：整页不滚动`, r.sw !== false, r);
  check(`${TAG} ${label}：按钮都点得到`, !r.miss || r.miss.length === 0, r.miss);
  await c.shot(`act3_flow_${TAG}_${name}`);
  await checkErrors(page, `${TAG} ${label}`);
}
/** 新开一局并直接推到第 n 幕地图（不经过着陆）。在页面里执行。 */
const TO_ACT = (seed, n) => `(() => { const R = window.__run, A = R.app, flow = R.flow;
  const run = flow.newRun(${seed}, { p1: 'lutia', p2: 'gunner' }, 'single');
  for (let a = 1; a < ${n}; a++) { run.steps = []; run.step = null; flow.nextAct(run); }
  run.steps = []; run.step = null; return run; })()`;

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 1. 第二幕首领胜利 → 碎片 2 / 4 → 虫洞（前往第 3 幕） */
  await page.evaluate((src) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = eval(src);
    run.step = { t: 'battle', kind: 'boss', enc: run.bossId, tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 30, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 10 }, A);
    for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; c.pick = c.opts[0].id; c.done = true; flow.addCard(run, p, c.pick); }
    flow.nextStep(run);
    const bx = run.step; flow.addRelic(run, 'p1', flow.relicItem(bx.items[0].id), A); flow.addRelic(run, 'p2', flow.relicItem(bx.items[1].id), A);
    flow.nextStep(run);
    A.startRun(run);
  }, TO_ACT(21, 2));
  check(`${TAG} 第二幕首领后到碎片`, (await scr(page)) === 'frag', await scr(page));
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  const wormTxt = await page.evaluate(() => (document.querySelector('.rn-worm') || {}).textContent || '');
  check(`${TAG} 虫洞过场写明前往第 3 幕`, /第 3 幕/.test(wormTxt), wormTxt.slice(0, 120));
  await shot(page, c, '虫洞过场（第二幕 → 第三幕）', 'worm23');

  /* 2. 跳过过场 → 第三幕着陆「冰面上的信标」 */
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 3, null, { timeout: 8000 }).catch(() => {});
  const land = await page.evaluate(() => { const r = window.__run.app.run; return { act: r.act, mapAct: r.map.act, cols: r.map.cols, scr: window.__run.screen(), landing: r.step && r.step.landing, title: r.step && r.step.title, acts: r.acts.length }; });
  check(`${TAG} 进入第三幕：幕号 3、9 层地图、履历 2 段`, land.act === 3 && land.mapAct === 3 && land.cols === 9 && land.acts === 2, land);
  check(`${TAG} 第三幕着陆事件（冰面上的信标）`, land.scr === 'box' && land.landing === 3 && /信标/.test(land.title || ''), land);
  const top = await page.evaluate(() => { const t = document.querySelector('.pg-top, .sm-top'); return t ? t.textContent : ''; });
  check(`${TAG} 顶部眉题是 Ⅲ 渊冰星`, /Ⅲ/.test(top) && /渊冰星/.test(top), top);
  await shot(page, c, '第三幕着陆 · 冰面上的信标', 'landing');
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run, st = run.step;
    for (const [p, i] of [['p1', 0], ['p2', 1]]) { const it = st.items[i]; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), A); }
    flow.nextStep(run); A.render();
  });

  /* 3. 第三幕地图：暗域 */
  check(`${TAG} 着陆后回到地图`, (await scr(page)) === 'map', await scr(page));
  const dk = await page.evaluate(() => {
    const run = window.__run.app.run, col = (k) => +k.split(',')[0];
    const nodes = [...document.querySelectorAll('.sm-nodes [data-node]')];
    const dark = nodes.filter((g) => g.classList.contains('is-X')).map((g) => g.getAttribute('data-node'));
    const litBad = dark.filter((k) => k !== 'S' && k !== 'B' && col(k) <= 4);
    const fixedHidden = nodes.filter((g) => { const k = g.getAttribute('data-node'); return k !== 'S' && k !== 'B' && (col(k) === 5 || col(k) === 9) && g.classList.contains('is-X'); }).length;
    return { nm: (document.querySelector('.sm-top .nm') || {}).textContent, label: (document.querySelector('.sm-top .dk') || {}).textContent || '', dark: dark.length, far: run.map.nodes.filter((k) => col(k) >= 6 && col(k) <= 8).length, litBad, fixedHidden };
  });
  check(`${TAG} 第三幕地图：星球名渊冰星`, dk.nm === '渊冰星', dk);
  check(`${TAG} 暗域：顶栏写明规则`, /暗域/.test(dk.label), dk.label);
  check(`${TAG} 暗域：第 6–8 列节点都是灰点、第 1–4 列看得见、宝箱 / 营地列始终可见`, dk.dark === dk.far && dk.litBad.length === 0 && dk.fixedHidden === 0, dk);
  await shot(page, c, '第三幕地图（暗域）', 'map');
  await clickSel(page, '[data-act="mapOv"]');
  await page.waitForTimeout(600);
  await shot(page, c, '第三幕星图总览（暗域）', 'map_ov');

  /* 4. 第三幕普通战：敌人是第三幕的、演员有形象、状态牌卡面 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    for (let i = 0; i < 6; i++) flow.addCard(run, 'p1', 'frostbite');   // 只为看状态牌卡面（局内牌组不会有状态牌；这里直接塞进去）
    const k = run.map.kids.S[0];
    flow.enterNode(run, k, A); A.render();
  });
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  await idle(page).catch(() => {});
  const b = await page.evaluate(() => {
    const S = window.__ts.state();
    const skel = [...document.querySelectorAll('[data-ts="actor"]')].map((a) => [a.getAttribute('data-ref'), a.getAttribute('data-skel') || a.getAttribute('data-kind') || '']);
    return { enc: S.enc, keys: S.enemies.map((e) => e.key), act: S.act, skel, hud: document.body.textContent.includes('第三幕'), st: S.players.p1.hand.filter((c) => c.id === 'frostbite').length, frost: document.body.textContent.includes('冻伤') };
  });
  const ACT3 = ['iceWisp', 'glintFish', 'frostHarpooner', 'colonyBot', 'abyssEel', 'lampAngler', 'spikeCrab'];
  check(`${TAG} 第三幕普通战：遭遇 EB*、敌人都是第三幕的`, /^EB/.test(b.enc) && b.keys.length && b.keys.every((k) => ACT3.includes(k)), b);
  check(`${TAG} 战斗状态记第三幕（红线上限按幕）`, b.act === 3, b);
  check(`${TAG} 战斗顶栏写"第三幕"`, b.hud, b);
  check(`${TAG} 敌人演员都有形象（不是灰色占位）`, b.skel.filter(([r]) => /^e/.test(r || '')).every(([, k]) => k && k !== 'placeholder'), b.skel);
  if (b.st) check(`${TAG} 状态牌「冻伤」在手里时卡面能显示`, b.frost, b);
  else warn(`${TAG} 起手没抽到状态牌（只影响卡面检查）`, b);
  await c.shot(`act3_flow_${TAG}_battle`);
  await checkErrors(page, `${TAG} 第三幕战斗`);
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 4 }, A);
    A.startRun(run);
  });
  check(`${TAG} 第三幕战后奖励`, (await scr(page)) === 'reward', await scr(page));
  await shot(page, c, '第三幕奖励', 'reward');

  /* 5. 第三幕事件（换种子找一个？节点；先整页刷新，战斗舞台还亮着） */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  let evId = 0;
  for (let s = 1; s < 40 && !evId; s++) {
    evId = await page.evaluate((src) => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = eval(src);
      const q = run.map.nodes.find((k) => run.map.type[k] === 'Q');
      if (!q) return 0;
      A.startRun(run); flow.enterNode(run, q, A); A.render();
      return run.step && run.step.t === 'event' ? run.step.ev : 0;
    }, TO_ACT(300 + s, 3));
  }
  check(`${TAG} 第三幕事件（id ≥ 301）`, evId >= 301, evId);
  const ev = await page.evaluate(() => (document.querySelector('[data-ts="runEvent"]') || {}).textContent || '');
  check(`${TAG} 事件有菲尔 / 露缇亚的台词`, /菲尔/.test(ev) && /露缇亚/.test(ev), ev.slice(0, 160));
  await shot(page, c, '第三幕事件 ' + evId, 'event_' + evId);

  /* 6. 第三幕宝箱（霜港殖民塔） */
  await page.evaluate((src) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = eval(src);
    A.startRun(run); flow.enterNode(run, run.map.nodes.find((k) => run.map.type[k] === 'T'), A); A.render();
  }, TO_ACT(31, 3));
  check(`${TAG} 第三幕宝箱`, (await scr(page)) === 'chest', await scr(page));
  await shot(page, c, '第三幕宝箱', 'chest');

  /* 7. 存档 → 整页刷新 → 继续旅程回到第三幕 */
  await page.evaluate((src) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = eval(src);
    flow.toMap(run); A.startRun(run);
  }, TO_ACT(41, 3));
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  await page.waitForFunction(() => window.__run.screen() === 'map', null, { timeout: 5000 }).catch(() => {});
  const rl = await page.evaluate(() => ({ act: window.__run.app.run && window.__run.app.run.act, nm: (document.querySelector('.sm-top .nm') || {}).textContent }));
  check(`${TAG} 刷新后继续旅程回到第三幕`, rl.act === 3 && rl.nm === '渊冰星', rl);

  /* 8. 第三幕首领胜利 → 碎片 3 / 4 → 虫洞 → 终幕着陆（终幕接入后；终幕的通关结算在 act4_flow） */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: run.bossId, tag: '' };
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 10 }, A);
    for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; c.pick = c.opts[0].id; c.done = true; }
    flow.nextStep(run); flow.nextStep(run); A.startRun(run);
  });
  check(`${TAG} 第三幕首领后到碎片`, (await scr(page)) === 'frag', await scr(page));
  const fr = await page.evaluate(() => (document.querySelector('[data-ts="runFrag"]') || document.querySelector('.rn-hdr h2') || {}).textContent || '');   // 页面重设计后碎片数在 runFrag 里（"3 / 4"）
  check(`${TAG} 碎片显示 3 / 4`, /3\s*\/\s*4/.test(fr || ''), fr);
  await shot(page, c, '碎片 3 / 4', 'frag3');
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  await shot(page, c, '虫洞过场（第三幕末）', 'worm3');
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 4, null, { timeout: 8000 }).catch(() => {});
  const res = await page.evaluate(() => { const r = window.__run.app.run; return { s: window.__run.screen(), act: r && r.act, landing: r && r.step && r.step.landing, acts: r && r.acts.length }; });
  check(`${TAG} 第三幕虫洞后进终幕着陆（星径终点）`, res.s === 'box' && res.act === 4 && res.landing === 4 && res.acts === 3, res);
  await shot(page, c, '终幕着陆（第三幕之后）', 'to_act4');

  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 6));
  summary('act3_flow ' + TAG);
}
