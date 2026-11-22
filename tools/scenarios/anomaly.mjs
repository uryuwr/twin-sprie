/* 异变遭遇（星蚀之夜 / 蚀光裂隙）· 浏览器验收（亚种分布岗 2026-11-21；设计 doc/twin-spire/design/亚种分布与强化_v1.md §5）
 * 运行：node tools/run.mjs anomaly（1280×720）；W=1600 H=900 node tools/run.mjs anomaly 再跑一次。约 1–2 分钟、一个浏览器。
 * 覆盖：
 *   ① 预告：node 侧找一个开局就放了「星蚀之夜」节点的局种子 → 浏览器同种子开局 → 地图上有 .sn.is-V 节点、图标 n-eclipse；
 *      星图总览里悬停它 → 浮签写"星蚀之夜 / 星蚀强化亚种 / 星匣 / 稀有卡三选一 / 绕路"
 *   ② 进入：走到它（flow.enterNode）→ 战斗屏、左上信息条"异变战"、顶栏遭遇名"星蚀之夜·…"、三只敌人都是星蚀强化亚种（_ex，名字带"星蚀·"）、
 *      骨骼演员 id 带 '^2'（档 2 外观）
 *   ③ 战斗：node 侧用自动通关的同一个决策（tools/autoplay/brain.mjs battleDecide）逐条 dispatch 打到结束（speed 0）；
 *      打输了就改走 flow.battleWon 的假战果继续查奖励（只验界面，不验难度）
 *   ④ 奖励：先星匣（标题"星匣 · 星蚀之夜"）→ 再卡牌（标题"星蚀之夜胜利 · 稀有卡三选一"，两人的选项都是稀有）
 *   ⑤ ？事件「蚀光裂隙」：事件插画加载、三个选项按钮点得到、整页不滚动
 *   ⑥ 全程 __errors 为空
 * 截图：work/shots/anomaly_<W>x<H>_*.png（看完即可）。 */
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, hoverSel, hitPoint } from './battle_lib.mjs';
import { battleDecide } from '../autoplay/brain.mjs';

globalThis.localStorage = globalThis.localStorage || { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const flowN = await import('../../src/run/flow.js');

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `${VW}x${VH}`;
const CH = { p1: 'lutia', p2: 'gunner' };
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
async function waitScreen(page, name, ms = 15000) {
  try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; }
}
async function noScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  check(`${TAG} ${label}：整页不滚动`, r.sw <= r.w && r.sh <= r.h, r);
}

export default async function (page, c) {
  watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* ① 预告：node 侧找种子（地图 / 放置只走 map、xeno 两条流，和局外进度无关） */
  let seed = 0, vk = null;
  for (let s = 1; s < 400 && !vk; s++) {
    const r = flowN.newRun(s, CH, 'single', { asc: 0, unl: null });
    const k = r.map.nodes.find((n) => r.map.type[n] === 'V');
    if (k) { seed = s; vk = k; }
  }
  check(`${TAG} node 侧找到放了星蚀之夜的局种子`, !!vk, { seed, vk });
  const o = await page.evaluate(({ seed }) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 0, unl: null });
    run.steps = []; run.step = null;
    A.startRun(run); A.render();
    return { k: run.map.nodes.find((n) => run.map.type[n] === 'V') || null, screen: R.screen() };
  }, { seed });
  check(`${TAG} 浏览器同种子开局：同一个星蚀之夜节点`, o.k === vk, o);
  check(`${TAG} 开局在地图`, await waitScreen(page, 'map'), await scr(page));
  await page.waitForTimeout(600);
  const sel = `#rn-nodes [data-node="${vk}"]`;
  const nodeInfo = await page.evaluate((sel) => { const g = document.querySelector(sel); return g ? { cls: g.getAttribute('class'), ico: !!g.querySelector('.si-n-eclipse, [class*="n-eclipse"]'), html: g.innerHTML.length } : null; }, sel);
  check(`${TAG} 地图上有星蚀之夜节点（is-V）`, !!nodeInfo && /\bis-V\b/.test(nodeInfo.cls), nodeInfo);
  // 星图总览：所有节点都显示图标，悬停看浮签
  await page.keyboard.press('m');
  await page.waitForTimeout(900);
  const ico = await page.evaluate(async (sel) => { const I = await import('/src/ui/icons.js'); const g = document.querySelector(sel); const s = g && g.querySelector('.si'); const t = document.createElementNS('http://www.w3.org/2000/svg', 'g'); t.innerHTML = I.inner('n-eclipse');   // 同样经浏览器序列化再比
    return s ? { same: s.innerHTML === t.innerHTML, color: getComputedStyle(s).color, eclipse: getComputedStyle(document.documentElement).getPropertyValue('--eclipse').trim() } : null; }, sel);
  check(`${TAG} 星蚀之夜节点画的是星蚀图标、冷紫色（--eclipse）`, !!ico && ico.same && ico.color.replace(/ /g, '') === 'rgb(199,185,255)', ico);
  const hp = await hoverSel(page, `${sel} .hit`);
  if (!hp) await hoverSel(page, sel);
  await page.waitForTimeout(450);
  const tipEl = await page.evaluate(() => { const t = document.querySelector('.sm-tip'); return t ? { txt: t.textContent, ico: !!t.querySelector('.si-n-eclipse') } : { txt: '', ico: false }; });
  const tip = tipEl.txt;
  check(`${TAG} 浮签标题带星蚀图标`, tipEl.ico, tipEl);
  check(`${TAG} 悬停浮签写清：星蚀之夜 / 星蚀强化亚种 / 星匣 / 稀有卡 / 可以绕路`, /星蚀之夜/.test(tip) && /星蚀强化亚种/.test(tip) && /星匣/.test(tip) && /稀有卡/.test(tip) && /绕路/.test(tip), tip);
  await c.shot(`${TAG}_map_preview`);
  await checkErrors(page, `${TAG} 预告`);

  /* ② 进入 */
  await page.evaluate((k) => { const R = window.__run, A = R.app; R.flow.enterNode(A.run, k, A); A.render(); }, vk);
  check(`${TAG} 进星蚀之夜 → 战斗`, await waitScreen(page, 'battle', 8000), await scr(page));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  const B0 = await page.evaluate(() => { const S = window.__ts.state(); return { enc: S.enc, en: S.enemies.map((e) => ({ key: e.key, name: e.name })) }; });
  check(`${TAG} 异变战：三只都是星蚀强化亚种`, /^V[123]$/.test(B0.enc) && B0.en.length === 3 && B0.en.every((e) => /_ex$/.test(e.key) && /^星蚀·/.test(e.name)), B0);
  const infoTxt = await page.evaluate(() => (document.querySelector('.rn-binfo') || {}).textContent || '');
  check(`${TAG} 信息条写"异变战"`, /^异变战/.test(infoTxt.trim()), infoTxt);
  const encTitle = await page.evaluate(() => document.body.textContent.includes('星蚀之夜·'));
  check(`${TAG} 战斗顶栏有遭遇名"星蚀之夜·…"`, encTitle);
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return !l3 || !l3.hasAttribute('data-actors'); }, null, { timeout: 30000 }).catch(() => {});
  const actors = await page.evaluate(() => { const r = globalThis.__tsActorRenderer; return r ? r.actors.filter((a) => a.ref && /^e\d/.test(a.ref)).map((a) => a.id) : null; });
  if (actors) check(`${TAG} 敌人演员用档 2 外观（id 带 ^2）`, actors.length === 3 && actors.every((id) => /\^2$/.test(id)), actors);
  else warn(`${TAG} 没拿到演员渲染器（低画质 / 灰盒？）`);
  await page.waitForTimeout(2500);   // 等跃迁转场播完再截图（看档 2 外观）
  await c.shot(`${TAG}_battle`);

  /* ③ 战斗：同一个决策，逐条 dispatch（speed 0） */
  await page.evaluate(() => window.__ts.speed(0));
  const mem = { next: 'p1' };
  let guard = 0;
  while (guard++ < 600) {
    const S = await page.evaluate(() => window.__ts.state());
    if (!S || S.phase !== 'player') break;
    const d = battleDecide(S, ['p1', 'p2'], mem);
    if (!d) break;
    const r = await page.evaluate((cmd) => window.__ts.dispatch(cmd), d.cmd);
    await idle(page);
    if (r && r.ok === false) { await page.evaluate((pid) => window.__ts.dispatch({ type: 'endTurn', pid }), d.cmd.pid); await idle(page); }
  }
  const end = await page.evaluate(() => window.__ts.state().phase);
  check(`${TAG} 异变战打完`, end === 'won' || end === 'lost', end);
  if (end === 'won') {
    await page.waitForSelector('[data-ts="runBattleEnd"]:not([hidden])', { timeout: 5000 }).catch(() => {});
    await clickSel(page, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
  } else {
    warn(`${TAG} 机器人打输了异变战（${end}）：改用假战果继续查奖励界面`);
    await page.evaluate(() => { const R = window.__run, A = R.app; const st = A.run.step; R.flow.battleWon(A.run, { won: true, hp: { p1: 30, p2: 30 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, A); A.render(); });
  }

  /* ④ 奖励：星匣 → 稀有卡三选一 */
  check(`${TAG} 胜利：先星匣`, await waitScreen(page, 'box', 8000), await scr(page));
  const box = await page.evaluate(() => ({ title: window.__run.state().step && window.__run.state().step.title, n: window.__run.state().step && window.__run.state().step.items.length }));
  check(`${TAG} 星匣标题"星匣 · 星蚀之夜"、3 件`, /星蚀之夜/.test(box.title) && box.n === 3, box);
  await noScroll(page, '星蚀之夜 · 星匣');
  await c.shot(`${TAG}_box`);
  await page.evaluate(() => { const R = window.__run, A = R.app, run = A.run, st = run.step; st.own.p1 = 0; st.own.p2 = 1; for (const p of ['p1', 'p2']) R.flow.addRelic(run, p, R.flow.relicItem(st.items[st.own[p]].id), A); R.flow.nextStep(run); A.render(); });
  check(`${TAG} 再选卡`, await waitScreen(page, 'reward', 8000), await scr(page));
  const rw = await page.evaluate(async () => { const core = await import('/src/core/index.js'); const st = window.__run.state().step; return { title: st.title, rare: ['p1', 'p2'].every((p) => st.cols[p].opts.length === 3 && st.cols[p].opts.every((o) => core.CARDS[o.id].rarity === 'rare')) }; });
  check(`${TAG} 卡牌奖励 = 星蚀之夜胜利 · 稀有卡三选一（两人都是稀有）`, /星蚀之夜胜利/.test(rw.title) && rw.rare, rw);
  await noScroll(page, '星蚀之夜 · 稀有卡');
  await c.shot(`${TAG}_reward`);
  await checkErrors(page, `${TAG} 星蚀之夜`);

  /* ⑤ ？事件「蚀光裂隙」 */
  await page.evaluate(async () => {
    const R = window.__run, A = R.app, flow = R.flow;
    const ev = (await import('/src/run/events.js')).eventById(15);
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 0, unl: null });
    run.steps = []; run.step = flow.mkEvent(ev);
    A.startRun(run); A.render();
  });
  check(`${TAG} 蚀光裂隙：事件屏`, await waitScreen(page, 'event', 8000), await scr(page));
  await page.waitForTimeout(450);
  const ev = await page.evaluate(async () => {
    const img = document.querySelector('[data-ts="runEvArt"] img');
    const { eventArt } = await import('/src/run/ui/event_art.js');
    if (img) await img.decode();
    return {
      art: !!img && img.naturalWidth > 0 && img.src === new URL(eventArt(15), document.baseURI).href,
      txt: (document.getElementById('rn-scr') || document.body).textContent,
    };
  });
  check(`${TAG} 蚀光裂隙：已加载对应的事件插画`, ev.art, ev.art);
  check(`${TAG} 蚀光裂隙：三个选项写清（挑战 / 撬蚀晶 / 离开）`, /下去挑战/.test(ev.txt) && /只撬一块蚀晶/.test(ev.txt) && /离开/.test(ev.txt) && /稀有卡三选一/.test(ev.txt), ev.txt.slice(0, 200));
  const btns = await page.evaluate(() => [...document.querySelectorAll('#rn-scr [data-act]')].filter((b) => /^(A|B|C)$/.test(b.dataset.arg || '') || /evOpt|evPick|evVote/.test(b.dataset.act)).map((b) => `[data-act="${b.dataset.act}"][data-arg="${b.dataset.arg}"]`));
  let reach = 0;
  for (const s of btns.slice(0, 6)) if (await hitPoint(page, s)) reach++;
  check(`${TAG} 蚀光裂隙：选项按钮点得到`, btns.length >= 3 && reach >= 3, { btns, reach });
  await noScroll(page, '蚀光裂隙');
  await c.shot(`${TAG}_event`);
  await checkErrors(page, `${TAG} 蚀光裂隙`);
  summary('anomaly');
}
