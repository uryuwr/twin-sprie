/* 终幕流程场景（终幕关卡岗 2026-11-21；dev/终幕_落地_v1.md §8）
 * 运行：node tools/run.mjs act4_flow（1280×720）；W=1600 H=900 node tools/run.mjs act4_flow 再跑一次。
 * 走：第三幕首领胜利 → 碎片 3 / 4 → 虫洞过场（写明前往第 4 幕）→ 终幕着陆「星径终点」→ 终幕地图（Ⅳ 织星者核心、单线 4 层、守关首领预告）
 *   → 第 1 层：回响事件 → 营地「星界宽台」→ 第 2 层：回响事件 → 商店「遗赠库」→ 第 3 层：守关首领战（敌人是终幕守关、演员有形象、顶栏写守关首领）
 *   → 星匣 + 卡牌三选一 → 存档 → 整页刷新 → 继续旅程回到终幕 → 第 4 层：回响事件 → 篝火「最后一夜」→ 经纬（阶段一演员有形象）
 *   → 胜利 → 碎片 4 / 4 → 虫洞 → 通关结算（4 幕、4 个首领）。
 * 每屏查：不滚动、按钮点得到、__errors 为空；截图 work/shots/act4_flow_<尺寸>_*.png。 */
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, textOverflow } from './battle_lib.mjs';
import { overlayInfo } from '../autoplay/ui.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());

/** 空格也能推进没有对话框的标题卡。遇到待投票或剧情结束时停下。 */
async function playStory(page) {
  for (let i = 0; i < 100; i++) {
    const state = await page.evaluate(() => window.__story.active());
    if (!state || state.waiting) return;
    await page.keyboard.press('Space');
    await page.waitForTimeout(60);
  }
  throw new Error('剧情翻页未到达下一个选择或段末：' + JSON.stringify(await page.evaluate(() => window.__story.active())));
}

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
  await c.shot(`act4_flow_${TAG}_${name}`);
  await checkErrors(page, `${TAG} ${label}`);
}
/** 新开一局并直接推到第 n 幕（停在着陆之后的地图）。在页面里执行；first = 第一幕首领（守关「回响」用）。 */
const TO_ACT = (seed, n, first) => `(() => { const R = window.__run, A = R.app, flow = R.flow;
  const run = flow.newRun(${seed}, { p1: 'lutia', p2: 'gunner' }, 'single');
  ${first ? `run.bossId = '${first}';` : ''}
  for (let a = 1; a < ${n}; a++) { run.steps = []; run.step = null; flow.nextAct(run); }
  run.steps = []; run.step = null; return run; })()`;
/** 在页面里把当前步骤的事件按第一个选项结算掉，接着走后面的步骤。 */
const PASS_EVENT = () => {
  const R = window.__run, A = R.app, flow = R.flow, run = A.run, st = run.step;
  return import('/src/run/events.js').then((E) => import('/src/run/rng.js').then((G) => {
    const ev = E.eventById(st.ev);
    const ch = ev.st === 'joint' || ev.st === 'claim' ? { k: ev.opts[ev.opts.length - 1].k, who: ev.opts[ev.opts.length - 1].who ? 'p1' : null } : { p1: ev.opts[0].k, p2: ev.opts[0].k };
    const out = E.resolveEvent(run, G.rngOf(run), ev, ch, A);
    flow.nextStep(run); flow.pushFront(run, out.after); if (!run.step && run.steps.length) flow.nextStep(run);
    while (run.step && (run.step.t === 'pick' || run.step.t === 'reward')) {
      if (run.step.t === 'reward') { for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; if (!c.none) flow.addCard(run, p, c.opts[0].id); } }
      flow.nextStep(run);
    }
    A.render();
    return ev.id;
  }));
};

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 1. 第三幕首领胜利 → 碎片 3 / 4 → 虫洞（前往第 4 幕） */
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
  }, TO_ACT(41, 3, 'B1b'));
  check(`${TAG} 第三幕首领后到碎片`, (await scr(page)) === 'frag', await scr(page));
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  const wormTxt = await page.evaluate(() => (document.querySelector('.rn-worm') || {}).textContent || '');
  check(`${TAG} 虫洞过场写明前往第 4 幕`, /第 4 幕/.test(wormTxt), wormTxt.slice(0, 120));
  await shot(page, c, '虫洞过场（第三幕 → 终幕）', 'worm34');

  /* 2. 跳过过场 → 终幕着陆「星径终点」 */
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 4, null, { timeout: 8000 }).catch(() => {});
  const land = await page.evaluate(() => { const r = window.__run.app.run; return { act: r.act, mapAct: r.map.act, cols: r.map.cols, line: !!r.map.line, scr: window.__run.screen(), landing: r.step && r.step.landing, title: r.step && r.step.title, acts: r.acts.length, guard: r.guardId, boss: r.bossId }; });
  check(`${TAG} 进入终幕：幕号 4、单线 4 层、履历 3 段`, land.act === 4 && land.mapAct === 4 && land.cols === 4 && land.line && land.acts === 3, land);
  check(`${TAG} 终幕着陆（星径终点）`, land.scr === 'box' && land.landing === 4 && /星径终点/.test(land.title || ''), land);
  check(`${TAG} 终幕开幕抽好守关首领、最终首领是经纬`, /^G4[abc]$/.test(land.guard || '') && land.boss === 'B4', land);
  await shot(page, c, '终幕着陆 · 星径终点', 'landing');
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run, st = run.step;
    for (const [p, i] of [['p1', 0], ['p2', 1]]) { const it = st.items[i]; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply) || { key: it.supply, kind: 'relic' }, A); }
    flow.nextStep(run); A.render();
  });

  /* 3. 终幕地图：单线 + 守关首领预告 */
  check(`${TAG} 着陆后回到地图`, (await scr(page)) === 'map', await scr(page));
  const mp = await page.evaluate(() => {
    const run = window.__run.app.run;
    const nodes = [...document.querySelectorAll('.sm-nodes [data-node]')].map((g) => g.getAttribute('data-node'));
    return { nm: (document.querySelector('.sm-top .nm') || {}).textContent, act: (document.querySelector('.sm-top .act') || {}).textContent, nodes, types: run.map.nodes.map((k) => run.map.type[k]) };
  });
  check(`${TAG} 终幕地图：Ⅳ 织星者核心`, mp.nm === '织星者核心' && /Ⅳ/.test(mp.act || ''), mp);
  check(`${TAG} 终幕地图：起点 + 4 层 + 首领，类型 营地 / 商店 / 守关 / 营地`, mp.nodes.length === 6 && JSON.stringify(mp.types) === JSON.stringify(['C', 'S', 'G', 'C']), mp);
  await shot(page, c, '终幕地图', 'map');
  await clickSel(page, '[data-act="mapOv"]');
  await page.waitForTimeout(600);
  await shot(page, c, '终幕星图总览', 'map_ov');

  /* 4. 第 1 层：回响事件 → 营地「星界宽台」 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; flow.enterNode(run, run.map.kids.S[0], A); A.render(); });
  const e1 = await page.evaluate(() => ({ s: window.__run.screen(), ev: window.__run.app.run.step && window.__run.app.run.step.ev }));
  check(`${TAG} 第 1 层先来一个回响事件（id 401–411）`, e1.s === 'event' && e1.ev >= 401 && e1.ev <= 411, e1);
  const evTxt = await page.evaluate(() => (document.querySelector('[data-ts="runEvent"]') || {}).textContent || '');
  check(`${TAG} 回响事件有菲尔 / 露缇亚的台词`, /菲尔/.test(evTxt) && /露缇亚/.test(evTxt), evTxt.slice(0, 160));
  await shot(page, c, '回响事件 ' + e1.ev, 'echo1');
  await page.evaluate(PASS_EVENT);
  check(`${TAG} 第 1 层营地`, (await scr(page)) === 'camp', await scr(page));
  await shot(page, c, '营地 · 星界宽台', 'camp1');

  /* 5. 第 2 层：回响事件 → 商店「遗赠库」 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; run.steps = []; run.step = null; flow.toMap(run); flow.enterNode(run, run.map.kids[run.pos][0], A); A.render(); });
  const e2 = await page.evaluate(() => ({ s: window.__run.screen(), ev: window.__run.app.run.step && window.__run.app.run.step.ev }));
  check(`${TAG} 第 2 层先来一个回响事件`, e2.s === 'event' && e2.ev >= 401 && e2.ev <= 411 && e2.ev !== e1.ev, [e1, e2]);
  await page.evaluate(PASS_EVENT);
  check(`${TAG} 第 2 层商店`, (await scr(page)) === 'shop', await scr(page));
  await shot(page, c, '商店 · 遗赠库', 'shop');

  /* 6. 第 3 层：守关首领战 → 星匣 + 卡牌 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; run.steps = []; run.step = null; flow.toMap(run); flow.enterNode(run, run.map.kids[run.pos][0], A); A.render(); });
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await idle(page, 30000).catch(() => {});
  const gb = await page.evaluate(() => {
    const S = window.__ts.state(), run = window.__run.app.run;
    const skel = [...document.querySelectorAll('[data-ts="actor"]')].map((a) => [a.getAttribute('data-ref'), a.getAttribute('data-skel') || '']);
    return { enc: S.enc, guard: run.guardId, act: S.act, keys: S.enemies.filter((e) => e.alive).map((e) => e.key), skel, info: document.body.textContent.includes('守关首领'), kind: run.step && run.step.kind };
  });
  check(`${TAG} 守关首领战：遭遇 = 开幕抽好的那位、kind guard`, gb.enc === gb.guard && gb.kind === 'guard', gb);
  check(`${TAG} 守关首领战：战斗状态记终幕`, gb.act === 4, gb);
  check(`${TAG} 守关首领战：信息条写"守关首领"`, gb.info, gb);
  check(`${TAG} 守关首领演员有形象（骨骼演员，不是灰盒）`, gb.skel.filter(([r]) => /^e/.test(r || '')).length > 0 && gb.skel.filter(([r]) => /^e/.test(r || '')).every(([, k]) => !!k), gb.skel);
  await c.shot(`act4_flow_${TAG}_guard`);
  await checkErrors(page, `${TAG} 守关首领战`);
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    flow.battleWon(run, { won: true, hp: { p1: 50, p2: 45 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
    A.startRun(run);
  });
  check(`${TAG} 守关胜利：先分星匣`, (await scr(page)) === 'box', await scr(page));
  await shot(page, c, '守关星匣', 'guard_box');
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run, bx = run.step; flow.addRelic(run, 'p1', flow.relicItem(bx.items[0].id), A); flow.addRelic(run, 'p2', flow.relicItem(bx.items[1].id), A); flow.nextStep(run); A.render(); });
  const rw = await page.evaluate(() => { const st = window.__run.app.run.step; return { s: window.__run.screen(), title: st && st.title, rar: st && st.cols ? ['p1', 'p2'].map((p) => st.cols[p].opts.length) : null }; });
  check(`${TAG} 守关胜利：卡牌三选一`, rw.s === 'reward' && /守关首领胜利/.test(rw.title || '') && rw.rar && rw.rar.every((n) => n === 3), rw);
  await shot(page, c, '守关卡牌奖励', 'guard_reward');

  /* 7. 存档 → 整页刷新 → 继续旅程回到终幕 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; if (!c.none) flow.addCard(run, p, c.opts[0].id); } run.steps = []; run.step = null; flow.toMap(run); flow.saveRun(run); A.render(); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  await page.waitForFunction(() => window.__run.screen() === 'map', null, { timeout: 8000 }).catch(() => {});
  const rl = await page.evaluate(() => ({ act: window.__run.app.run && window.__run.app.run.act, nm: (document.querySelector('.sm-top .nm') || {}).textContent, floor: window.__run.app.run && window.__run.app.run.floor }));
  check(`${TAG} 刷新后继续旅程回到终幕第 3 层`, rl.act === 4 && rl.nm === '织星者核心' && rl.floor === 3, rl);

  /* 8. 第 4 层：回响事件 → 篝火「最后一夜」 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; flow.enterNode(run, run.map.kids[run.pos][0], A); A.render(); });
  const e4 = await page.evaluate(() => ({ s: window.__run.screen(), ev: window.__run.app.run.step && window.__run.app.run.step.ev }));
  check(`${TAG} 第 4 层先来一个回响事件`, e4.s === 'event' && e4.ev >= 401 && e4.ev <= 411, e4);
  await page.evaluate(PASS_EVENT);
  const cp = await page.evaluate(() => ({ s: window.__run.screen(), fire: window.__run.app.run.step && window.__run.app.run.step.fire }));
  check(`${TAG} 第 4 层篝火营地（最后一夜）`, cp.s === 'camp' && cp.fire, cp);
  await shot(page, c, '篝火 · 最后一夜', 'camp4');

  /* 9. 经纬：阶段一演员 → 胜利 → 碎片 4 / 4 → 虫洞 → 通关结算 */
  await page.evaluate(() => { const R = window.__run, A = R.app, flow = R.flow, run = A.run; run.steps = []; run.step = null; flow.toMap(run); localStorage.setItem('act4_flow_tmp', JSON.stringify(run)); flow.enterNode(run, 'B', A); A.render(); });   // 先把首领节点前的局记下来：战斗界面开着时直接改局内状态，舞台不会退出战斗
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player' && window.__ts.state().enc === 'B4', null, { timeout: 30000 }).catch(() => {});
  await idle(page, 30000).catch(() => {});
  const fb = await page.evaluate(() => {
    const S = window.__ts.state();
    const skel = [...document.querySelectorAll('[data-ts="actor"]')].map((a) => [a.getAttribute('data-ref'), a.getAttribute('data-skel') || '']);
    return { enc: S.enc, act: S.act, keys: S.enemies.filter((e) => e.alive).map((e) => e.key), skel };
  });
  check(`${TAG} 最终首领：经纬阶段一（经）`, fb.enc === 'B4' && fb.keys.includes('warpLoom') && fb.act === 4, fb);
  check(`${TAG} 经的演员有形象`, fb.skel.filter(([r]) => /^e/.test(r || '')).every(([, k]) => !!k), fb.skel);
  await c.shot(`act4_flow_${TAG}_final`);
  await checkErrors(page, `${TAG} 经纬`);
  // 胜负由规则核心结算、这里只验局内流程：整页刷新退出战斗，按记下的局在首领战步骤上直接判胜（同 act3_flow 第 1 步的做法）
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = JSON.parse(localStorage.getItem('act4_flow_tmp'));
    localStorage.removeItem('act4_flow_tmp'); localStorage.setItem('act4_flow_end', JSON.stringify(run));   // 第 10 步（带剧情的结局投票）再用一次
    run.pos = 'B'; run.path.push('B'); run.floor = run.map.cols + 1; run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: run.bossId, tag: '', bonus: 0 };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 35 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 12 }, A);
    A.startRun(run);
  });
  check(`${TAG} 经纬胜利：不发奖励，直接到碎片`, (await scr(page)) === 'frag', await scr(page));
  const fr = await page.evaluate(() => document.body.textContent);
  check(`${TAG} 碎片显示 4 / 4`, /4\s*\/\s*4/.test(fr || ''), (fr || '').slice(0, 80));
  await shot(page, c, '碎片 4 / 4', 'frag4');
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  await shot(page, c, '虫洞过场（终幕末）', 'worm4');
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'result', null, { timeout: 8000 }).catch(() => {});
  const res = await page.evaluate(() => ({ s: window.__run.screen(), r: window.__run.app.run && window.__run.app.run.result, h: (document.querySelector('.rn-hdr h2, [data-ts="runResult"]') || {}).textContent }));
  check(`${TAG} 终幕通关结算：4 幕、4 个首领、allClear`, res.s === 'result' && res.r && res.r.act === 4 && res.r.cleared === 4 && res.r.allClear, res);
  await shot(page, c, '通关结算', 'result');

  /* 10. 带剧情（真入口开局才有 run.story）：经纬胜利 → 碎片页剧情 a4.bossPost → 虫洞剧情 a4.end 结局投票（单人双控：替两人各选一项）→ 结算写结局名 */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => import('/src/story/gate.js').then((G) => {
    const R = window.__run, A = R.app, flow = R.flow, run = G.initStory(JSON.parse(localStorage.getItem('act4_flow_end')));
    localStorage.removeItem('act4_flow_end');
    run.pos = 'B'; run.path.push('B'); run.floor = run.map.cols + 1; run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: run.bossId, tag: '', bonus: 0 };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 35 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 12 }, A);
    A.startRun(run);
  }));
  await page.locator('[data-ts="story"][data-id="a4.bossPost"]').waitFor();
  await playStory(page);
  await page.locator('[data-act="fragGo"]').click();
  await page.locator('[data-ts="story"][data-id="a4.end"]').waitFor();
  await playStory(page);

  await page.locator('[data-ts="storyEnd"][data-pid="p1"][data-k="home"]').click();
  const remaining = (await overlayInfo(page)).story.ends;
  check(`${TAG} 第一票后机器人只可投第二位玩家`, remaining.length === 2 && remaining.includes('p2:home') && remaining.includes('p2:stay'), remaining);
  await page.locator('[data-ts="storyEnd"][data-pid="p2"][data-k="stay"]').click();
  const reveal = (await overlayInfo(page)).story;
  check(`${TAG} 揭晓后机器人可继续、没有待投票`, reveal.next && reveal.ends.length === 0, reveal);
  const ending = await page.evaluate(() => window.__run.state().story.ending);
  check(`${TAG} 结局投票：p1 回家 + p2 留下 → 约定`, ending?.end === 'pact' && ending.stay === 'p2', ending);
  await shot(page, c, '结局投票揭晓', 'ending_vote');
  await page.locator('.st-eres [data-ts="storyNext"]').click();
  await page.locator('[data-ts="story"][data-kind="title"]').waitFor();
  await playStory(page);
  await page.locator('[data-act="wormGo"]').click();
  await page.locator('[data-ts="runResult"]').waitFor();
  const subtitle = await page.locator('.rn-hdr p').innerText();
  check(`${TAG} 结算页写"结局 · 约定"`, (await scr(page)) === 'result' && subtitle.includes('结局 · 约定'), subtitle);
  await shot(page, c, '带结局的通关结算', 'result_ending');

  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 6));
  summary('act4_flow ' + TAG);
}
