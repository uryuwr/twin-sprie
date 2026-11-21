/* 多幕框架 · 第二幕流程场景（玩法系统 2026-11-21；dev/多幕框架_落地_v1.md §6）
 * 运行：node tools/run.mjs act2_flow（1280×720）；W=1600 H=900 node tools/run.mjs act2_flow 再跑一次。
 * 走：第一幕首领胜利 → 首领奖励 / 首领遗物 / 碎片 2 种显示 → 虫洞过场（点"跳过过场"= 真按钮，走 wormGo 指令 → flow.leaveWorm）
 *   → 第二幕着陆「灯匠驿站」→ 第二幕地图（顶部眉题 Ⅱ 暮阶星、首领名、分区）→ 第二幕普通战（敌人是第二幕的、演员有正式形象、全局舞台按第二幕）
 *   → 第二幕事件（id ≥ 201，按"当前这一对"的台词）→ 第二幕宝箱（铜衣客的旧仓）→ 存档 → 整页刷新 → 继续旅程回到第二幕
 *   → 第二幕首领胜利 → 碎片 2 / 4 → 虫洞 → 第三幕着陆（MAX_ACT = 3 起；第三幕之后的流程见 act3_flow）。每屏查：不滚动、元素在舞台内、按钮点得到、__errors 为空；截图 work/shots/act2_flow_<尺寸>_*.png。 */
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
    const S = st.getBoundingClientRect(), miss = [];
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || cs.pointerEvents === 'none') return false; } return true; };
    for (const e of st.querySelectorAll('button[data-act]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!(t && (t === e || e.contains(t)))) miss.push(e.dataset.act);
    }
    return { sw: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight, miss: miss.slice(0, 6), S: [S.width, S.height] };
  });
  check(`${TAG} ${label}：整页不滚动`, r.sw !== false, r);
  check(`${TAG} ${label}：按钮都点得到`, !r.miss || r.miss.length === 0, r.miss);
  await c.shot(`act2_flow_${TAG}_${name}`);
  await checkErrors(page, `${TAG} ${label}`);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 1. 第一幕首领胜利 → 奖励 → 首领遗物 → 碎片 → 虫洞 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(21, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 30, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
    // 首领奖励 / 首领遗物直接分掉（这两屏 run_screens 已体检），停在碎片
    for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; c.pick = c.opts[0].id; c.done = true; flow.addCard(run, p, c.pick); }
    flow.nextStep(run);
    const bx = run.step; flow.addRelic(run, 'p1', flow.relicItem(bx.items[0].id), A); flow.addRelic(run, 'p2', flow.relicItem(bx.items[1].id), A);
    flow.nextStep(run);
    A.startRun(run);
  });
  check(`${TAG} 第一幕首领后到碎片`, (await scr(page)) === 'frag', await scr(page));
  await shot(page, c, '碎片 1 / 4', 'frag1');
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  check(`${TAG} 碎片之后是虫洞过场`, (await scr(page)) === 'worm', await scr(page));
  check(`${TAG} 碎片记为 1`, await page.evaluate(() => window.__run.app.run.frags === 1));
  const wormTxt = await page.evaluate(() => (document.querySelector('.rn-worm') || {}).textContent || '');
  check(`${TAG} 虫洞过场写明前往第 2 幕、两人回血数`, /第 2 幕/.test(wormTxt) && /\+\d+/.test(wormTxt), wormTxt.slice(0, 120));
  await shot(page, c, '虫洞过场', 'worm');

  /* 2. 跳过过场 = 真按钮 → 第二幕着陆（两人按虫洞规则回血：默认回满，持伊瑟之心回已损失的 50%） */
  const expHp = await page.evaluate(() => { const R = window.__run, run = R.app.run; return ['p1', 'p2'].map((p) => run.P[p].hp + R.flow.wormholeHealOf(run, p)); });
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 2, null, { timeout: 8000 }).catch(() => {});
  const land = await page.evaluate(() => { const r = window.__run.app.run; return { act: r.act, mapAct: r.map.act, scr: window.__run.screen(), step: r.step && r.step.t, landing: r.step && r.step.landing, hp: [r.P.p1.hp, r.P.p1.maxHp, r.P.p2.hp, r.P.p2.maxHp], acts: r.acts.length }; });
  check(`${TAG} 进入第二幕：幕号 2、地图第二幕、履历 1 段`, land.act === 2 && land.mapAct === 2 && land.acts === 1, land);
  check(`${TAG} 第二幕着陆事件（灯匠驿站）`, land.scr === 'box' && land.landing === 2, land);
  check(`${TAG} 穿越虫洞按规则回血（回满 / 伊瑟之心 50%）`, land.hp[0] === expHp[0] && land.hp[2] === expHp[1], { hp: land.hp, expHp });
  const top = await page.evaluate(() => { const t = document.querySelector('.pg-top, .sm-top'); return t ? t.textContent : ''; });
  check(`${TAG} 顶部眉题是 Ⅱ 暮阶星`, /Ⅱ/.test(top) && /暮阶星/.test(top), top);
  await shot(page, c, '第二幕着陆 · 灯匠驿站', 'landing');
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run, st = run.step;
    for (const [p, i] of [['p1', 0], ['p2', 1]]) { const it = st.items[i]; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), A); }
    flow.nextStep(run); A.render();
  });
  check(`${TAG} 着陆后回到地图`, (await scr(page)) === 'map', await scr(page));
  const mp = await page.evaluate(() => ({ nm: (document.querySelector('.sm-top .nm') || {}).textContent, fl: (document.querySelector('.sm-top .fl') || {}).textContent }));
  check(`${TAG} 第二幕地图：星球名暮阶星`, mp.nm === '暮阶星', mp);
  await shot(page, c, '第二幕地图（总览）', 'map');

  /* 3. 第二幕普通战：敌人是第二幕的、演员有正式形象 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    const k = run.map.kids.S[0];
    flow.enterNode(run, k, A); A.render();
  });
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  await idle(page).catch(() => {});
  const b = await page.evaluate(() => {
    const S = window.__ts.state(), cfg = window.__ts.config ? window.__ts.config() : null;
    const skel = [...document.querySelectorAll('[data-ts="actor"]')].map((a) => [a.getAttribute('data-ref'), a.getAttribute('data-skel') || a.getAttribute('data-kind') || '']);
    return { enc: S.enc, keys: S.enemies.map((e) => e.key), act: S.act, cfgAct: cfg && cfg.act, skel, rules: S.rules.actCaps ? 1 : 0, hud: (document.querySelector('#ts-ui') || document.body).textContent.includes('第二幕') };
  });
  const ACT2 = ['emberMoth', 'lanternSprite', 'lampAcolyte', 'sandRay', 'stepLizard', 'ballista', 'wardenPuppet'];
  check(`${TAG} 第二幕普通战：遭遇 EA*、敌人都是第二幕的`, /^EA/.test(b.enc) && b.keys.length && b.keys.every((k) => ACT2.includes(k)), b);
  check(`${TAG} 战斗状态记第二幕（红线上限按幕）`, b.act === 2, b);
  check(`${TAG} 战斗顶栏写"第二幕"`, b.hud, b);
  check(`${TAG} 敌人演员都有正式形象（不是灰色占位）`, b.skel.filter(([r]) => /^e/.test(r || '')).every(([, k]) => k && k !== 'placeholder'), b.skel);
  await c.shot(`act2_flow_${TAG}_battle`);
  await checkErrors(page, `${TAG} 第二幕战斗`);
  await page.evaluate(() => {   // 不打完：按胜利结算回到局内
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 4 }, A);
    A.startRun(run);
  });
  check(`${TAG} 第二幕战后奖励`, (await scr(page)) === 'reward', await scr(page));
  await shot(page, c, '第二幕奖励', 'reward');

  /* 4. 第二幕事件（换种子找一个？节点）。先整页刷新：上一步没有经过战斗结束面板，战斗舞台还亮着 */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  let evId = 0;
  for (let s = 1; s < 40 && !evId; s++) {
    evId = await page.evaluate((s) => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = flow.newRun(100 + s, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; run.step = null;
      const q = run.map.nodes.find((k) => run.map.type[k] === 'Q');
      if (!q) return 0;
      A.startRun(run); flow.enterNode(run, q, A); A.render();
      return run.step && run.step.t === 'event' ? run.step.ev : 0;
    }, s);
  }
  check(`${TAG} 第二幕事件（id ≥ 201）`, evId >= 201, evId);
  const ev = await page.evaluate(() => (document.querySelector('[data-ts="runEvent"]') || {}).textContent || '');
  check(`${TAG} 事件有菲儿 / 露缇亚的台词`, /菲儿/.test(ev) && /露缇亚/.test(ev), ev.slice(0, 160));
  await shot(page, c, '第二幕事件 ' + evId, 'event_' + evId);

  /* 5. 第二幕宝箱（铜衣客的旧仓） */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; run.step = null;
    A.startRun(run); flow.enterNode(run, run.map.nodes.find((k) => run.map.type[k] === 'T'), A); A.render();
  });
  check(`${TAG} 第二幕宝箱`, (await scr(page)) === 'chest', await scr(page));
  await shot(page, c, '第二幕宝箱', 'chest');

  /* 6. 存档 → 整页刷新 → 继续旅程回到第二幕 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(41, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; flow.nextAct(run); run.steps = []; flow.toMap(run);
    A.startRun(run);
  });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  await page.waitForFunction(() => window.__run.screen() === 'map', null, { timeout: 5000 }).catch(() => {});
  const rl = await page.evaluate(() => ({ act: window.__run.app.run && window.__run.app.run.act, nm: (document.querySelector('.sm-top .nm') || {}).textContent }));
  check(`${TAG} 刷新后继续旅程回到第二幕`, rl.act === 2 && rl.nm === '暮阶星', rl);

  /* 7. 第二幕首领胜利 → 碎片 2 / 4 → 虫洞 → 第三幕着陆（MAX_ACT = 3；通关结算在 act3_flow） */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B2', tag: '' };
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 10 }, A);
    for (const p of ['p1', 'p2']) { const c = run.step.cols[p]; c.pick = c.opts[0].id; c.done = true; }
    flow.nextStep(run); flow.nextStep(run); A.startRun(run);
  });
  check(`${TAG} 第二幕首领后到碎片`, (await scr(page)) === 'frag', await scr(page));
  const fr = await page.evaluate(() => document.querySelector('.rn-hdr h2') && document.querySelector('.rn-hdr h2').textContent);
  check(`${TAG} 碎片显示 2 / 4`, /2 \/ 4/.test(fr || ''), fr);
  await shot(page, c, '碎片 2 / 4', 'frag2');
  await clickSel(page, '[data-act="fragGo"]');
  await page.waitForFunction(() => window.__run.screen() === 'worm', null, { timeout: 5000 }).catch(() => {});
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForFunction(() => window.__run.app.run && window.__run.app.run.act === 3, null, { timeout: 8000 }).catch(() => {});
  const res = await page.evaluate(() => ({ s: window.__run.screen(), act: window.__run.app.run && window.__run.app.run.act, landing: window.__run.app.run && window.__run.app.run.step && window.__run.app.run.step.landing }));
  check(`${TAG} 第二幕首领后穿越虫洞进第三幕着陆`, res.s === 'box' && res.act === 3 && res.landing === 3, res);
  await shot(page, c, '第三幕着陆', 'to_act3');

  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 6));
  summary('act2_flow ' + TAG);
}
