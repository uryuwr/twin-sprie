/* 剧情演出（剧情演出岗 2026-11-21；dev/剧情演出_落地_v1.md §6）
 * 运行：node tools/run.mjs story（1280×720）；W=1600 H=900 node tools/run.mjs story 再跑一次。约 1.5 分钟、一个浏览器。
 * 走（真鼠标 / 键盘推进，进度从 window.__run.state().story 与 window.__story.active() 核对）：
 *   ① 新的旅程（主菜单 → 单人双控 → 选角 → 出发）→ 开场剧情 a1.open：标题卡 → 过场插画页 → 台词（逐字、立绘站位、表情）→ 选择支（真点选项）→ 回看 → 看完进坠毁的星舟
 *   ② 第二幕着陆 a2.land（没有插画 → 程序舞台代替）→ 两步跳过（第一次变"确认跳过"）
 *   ③ 首领战前 a1.bossPre（伊瑟开场白）→ 看完进战斗；④ 首领战后 a1.bossPost → 奖励；⑤ 幕末虫洞 a1.worm → 虫洞页
 *   ⑥ 终幕结局 a4.end：回家 / 留下 两人各投 → 揭晓"约定" → 结局分支台词 → 片尾群像插画（a4_end_ensemble，已加载、cover）→ 虫洞页；本机记下达成的结局、设置 → 剧情页签显示 ✓
 *   ⑦ 设置"剧情：跳过"后，新开局直接进坠毁的星舟（不出剧情界面）；⑧ showDialog（教学复用的对话框）：空格翻页、Esc 跳过、Promise 结果
 *   每屏：文字不溢出、按钮点得到、整页不滚动、__errors 为空；剧情结束后静止 2 秒 rAF 0；截图 work/shots/story_<尺寸>_*.png。 */
import { check, warn, summary, watchConsole, checkErrors, clickSel, textOverflow } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
const info = (page) => page.evaluate(() => (window.__story && window.__story.active()) || null);
async function waitScreen(page, name, ms = 8000) { try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; } }

async function look(page, c, label, name) {
  await page.waitForTimeout(450);
  const o = await textOverflow(page, '#rn-stage').catch(() => []);
  if (o && o.length) warn(`${TAG} ${label}：文字溢出 ${o.length} 处`, o.slice(0, 4));
  const r = await page.evaluate(() => {
    const st = document.getElementById('rn-stage'), miss = [];
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || cs.pointerEvents === 'none') return false; } return true; };
    for (const e of st.querySelectorAll('.st-layer button[data-act]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!(t && (t === e || e.contains(t)))) miss.push(e.dataset.act);
    }
    const S = st.getBoundingClientRect(), k = S.width / 1600, out = [];
    for (const e of st.querySelectorAll('.st-box, .st-panel:not([hidden]), .st-ctrl, .st-log:not([hidden])')) { const b = e.getBoundingClientRect(); if (b.width && (b.left < S.left - 1 || b.right > S.right + 1 || b.top < S.top - 1 || b.bottom > S.bottom + 1)) out.push(e.className); }
    return { sw: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight, miss: miss.slice(0, 6), out, k };
  });
  check(`${TAG} ${label}：整页不滚动`, r.sw, r);
  check(`${TAG} ${label}：剧情层按钮都点得到`, r.miss.length === 0, r.miss);
  check(`${TAG} ${label}：对话框 / 面板不出舞台`, r.out.length === 0, r.out);
  await c.shot(`${TAG}_${name}`);
  await checkErrors(page, `${TAG} ${label}`);
}
/** 点"继续"直到出现 kind（或剧情结束）。每次点之前等这句显示完（逐字的跳过另测）。 */
async function advanceUntil(page, want, max = 80) {
  for (let i = 0; i < max; i++) {
    const s = await info(page);
    if (!s) return null;
    if (want && s.kind === want) return s;
    if (s.waiting === 'choice' || s.waiting === 'ending') return s;
    await page.keyboard.press('Space');
    await page.waitForTimeout(60);
  }
  return info(page);
}
/** 造一局（带剧情）停在某一步；opts.seen = 已看过的门。 */
async function jump(page, setup) {
  await page.evaluate(async (src) => {
    const G = await import('/src/story/gate.js');
    const R = window.__run, A = R.app, flow = R.flow;
    const run = G.initStory(flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single'));
    run.story.seen.push('a1.open');
    // eslint-disable-next-line no-new-func
    new Function('run', 'flow', src)(run, flow);
    A.ov = null;
    A.startRun(run);
  }, setup);
  await page.waitForTimeout(200);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts.story', 'ts.story.type', 'ts_story_meta_v1']) localStorage.removeItem(k); });
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0 });
    const raf = W.requestAnimationFrame.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
  });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* ① 新的旅程 → 开场剧情 */
  await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
  await waitScreen(page, 'mode');
  await clickSel(page, '[data-act="mode"][data-arg="host"]');
  await waitScreen(page, 'lobbyHost');
  await clickSel(page, '[data-act="single"]');
  await waitScreen(page, 'select');
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]');
  await clickSel(page, '[data-act="startRun"]');
  check(`${TAG} 出发后先放开场剧情（坠毁的星舟之前）`, await waitScreen(page, 'story'), await scr(page));
  let s = await info(page);
  check(`${TAG} 开场：门 a1.open、标题卡`, s && s.id === 'a1.open' && s.kind === 'title', s);
  const lay = await page.evaluate(() => { const e = document.querySelector('[data-ts="story"]'); return e && { id: e.dataset.id, kind: e.dataset.kind, title: (e.querySelector('.st-title b') || {}).textContent }; });
  check(`${TAG} 开场：根元素 data-ts=story / data-id / data-kind`, lay && lay.id === 'a1.open' && lay.kind === 'title' && /第一幕/.test(lay.title || ''), lay);
  await look(page, c, '开场标题卡', 'open_title');
  await clickSel(page, '[data-ts="storyNext"]');   // 标题卡 → 插画页（点"继续"按钮；标题卡时对话框收着，按钮在框里 → 改点根元素空白处）
  s = await info(page);
  if (s && s.kind === 'title') { await page.mouse.click(VW / 2, VH / 3); s = await info(page); }
  check(`${TAG} 开场：过场插画页（没有插画 → 程序舞台）`, s && s.kind === 'cut', s);
  await look(page, c, '开场过场插画页', 'open_cut');
  for (let i = 0; i < 10; i++) {   // 第二张插画（坠毁的星舟：事件插画借来当过场主体）
    if (await page.evaluate(() => !!document.querySelector('.st-cutin img'))) break;
    await page.keyboard.press('Space'); await page.waitForTimeout(80);
  }
  await page.waitForTimeout(300);
  const cutImg = await page.evaluate(() => { const i = document.querySelector('.st-cutin img'); return i ? { ok: i.complete && i.naturalWidth > 0 } : null; });
  check(`${TAG} 开场：坠毁的星舟插画已加载`, cutImg && cutImg.ok, cutImg);
  await look(page, c, '开场插画页（坠毁的星舟）', 'open_cut2');
  for (let i = 0; i < 10; i++) { s = await info(page); if (s && s.kind === 'line') break; await page.keyboard.press('Space'); await page.waitForTimeout(80); }
  s = await info(page);
  check(`${TAG} 开场：进台词`, s && s.kind === 'line', s);
  check(`${TAG} 逐字：刚出来时还没显示完`, await page.evaluate(() => !document.querySelector('.st-box').classList.contains('is-done')));
  // 逐字：刚出来时没显示完，按一下空格只补全不翻页
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  const typed = await page.evaluate(() => ({ done: document.querySelector('.st-box').classList.contains('is-done'), page: window.__story.active().page }));
  check(`${TAG} 逐字：第一下空格补全本句、不翻页`, typed.done && typed.page === s.page, [typed, s.page]);
  s = await advanceUntil(page, null, 3);
  const cast = await page.evaluate(() => [...document.querySelectorAll('.st-actor.is-in')].map((e) => ({ slot: e.dataset.slot, who: e.dataset.who, img: (() => { const i = e.querySelector('img'); return i ? i.complete && i.naturalWidth > 0 : false; })(), on: e.classList.contains('is-on') })));
  check(`${TAG} 立绘站位：1P 露缇亚在左、2P 菲尔在右，立绘已加载`, cast.some((x) => x.slot === 'L' && x.who === 'lutia' && x.img) && cast.some((x) => x.slot === 'R' && x.who === 'gunner' && x.img), cast);
  const nameTag = await page.evaluate(() => { const n = document.querySelector('.st-name'); return n && { t: n.textContent, cls: n.className }; });
  check(`${TAG} 名字牌：说话人名字 + 识别色嵌片`, nameTag && nameTag.t.length > 0, nameTag);
  await look(page, c, '开场台词（双人立绘）', 'open_line');
  // 回看
  await page.keyboard.press('l');
  const log = await page.evaluate(() => { const l = document.querySelector('.st-log'); return l && !l.hidden ? l.querySelectorAll('.st-log-rows p').length : 0; });
  check(`${TAG} 回看：L 打开，最近的台词在里面`, log >= 2, log);
  await look(page, c, '回看', 'log');
  await page.keyboard.press('Escape');
  check(`${TAG} 回看：Esc 只关回看、不跳过剧情`, await page.evaluate(() => document.querySelector('.st-log').hidden && window.__run.screen() === 'story'));
  // 选择支
  s = await advanceUntil(page, 'choice');
  check(`${TAG} 选择支出现`, s && s.waiting === 'choice', s);
  await look(page, c, '选择支', 'choice');
  await clickSel(page, '[data-ts="storyOpt"][data-k="disk"]');
  await page.waitForTimeout(150);
  const pick = await page.evaluate(() => window.__run.state().story.picks);
  check(`${TAG} 选择支：真点选项 → run.story.picks 记下`, pick['a1.open#first'] === 'disk', pick);
  s = await advanceUntil(page, null, 60);
  check(`${TAG} 开场看完 → 坠毁的星舟`, await waitScreen(page, 'box'), await scr(page));
  check(`${TAG} 剧情层已拆掉`, await page.evaluate(() => !document.querySelector('[data-ts="story"]') && window.__story.active() === null));
  check(`${TAG} 记为看过`, await page.evaluate(() => window.__run.state().story.seen.includes('a1.open')));
  // 剧情结束后静止 2 秒：rAF 0（page 场景静帧）
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  const r0 = await page.evaluate(() => window.__probe.raf); await page.waitForTimeout(2000); const r1 = await page.evaluate(() => window.__probe.raf);
  check(`${TAG} 剧情结束后静止 2 秒 rAF 0`, r1 - r0 === 0, r1 - r0);

  /* ② 第二幕着陆 + 两步跳过 */
  await jump(page, `run.steps = []; run.step = null; flow.nextAct(run);`);
  s = await info(page);
  check(`${TAG} 第二幕着陆剧情 a2.land`, s && s.id === 'a2.land', s);
  s = await advanceUntil(page, 'cut');
  await page.waitForTimeout(400);
  const cutKind = await page.evaluate(() => { const ci = document.querySelector('.st-cutin'); const i = ci && ci.querySelector('img'); return { set: !!(ci && ci.classList.contains('is-set') && ci.querySelector('svg.st-set')), art: !!(i && i.complete && i.naturalWidth > 0), hasImg: !!i }; });
  check(`${TAG} 着陆过场：插画到位就显示插画、没到位用程序舞台代替`, s && s.kind === 'cut' && (cutKind.hasImg ? cutKind.art : cutKind.set), cutKind);
  await look(page, c, '着陆过场（程序舞台）', 'land_cut');
  await clickSel(page, '[data-ts="storySkip"]');
  const armed = await page.evaluate(() => (document.querySelector('[data-ts="storySkip"] span') || {}).textContent);
  check(`${TAG} 跳过：第一下变"确认跳过"、不跳`, armed === '确认跳过' && (await scr(page)) === 'story', armed);
  await clickSel(page, '[data-ts="storySkip"]');
  check(`${TAG} 跳过：第二下跳完整段 → 着陆物资`, await waitScreen(page, 'box'), await scr(page));

  /* ③ 首领战前 → 战斗 */
  await jump(page, `run.steps = []; run.bossId = 'B1'; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };`);
  s = await info(page);
  check(`${TAG} 首领战前 a1.bossPre`, s && s.id === 'a1.bossPre', s);
  await page.keyboard.press('Space'); await page.waitForTimeout(60);
  s = await advanceUntil(page, 'line');
  const bossLine = await page.evaluate(() => ({ name: (document.querySelector('.st-name') || {}).textContent, boss: document.querySelector('.st-name').classList.contains('is-boss') }));
  check(`${TAG} 首领开场白：名字牌是首领、警示细线`, /伊瑟/.test(bossLine.name || '') && bossLine.boss, bossLine);
  await look(page, c, '首领开场白', 'boss_pre');
  s = await advanceUntil(page, null, 30);
  check(`${TAG} 首领战前剧情看完 → 开战`, await waitScreen(page, 'battle', 10000), await scr(page));
  await page.waitForTimeout(600);

  /* ④ 首领战后 → 奖励（整页刷新：战斗舞台不会被假战果收起，玩法系统/坑.md #116） */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await jump(page, `run.bossId = 'B1'; run.story.seen.push('a1.bossPre'); run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
    flow.battleWon(run, { won: true, hp: { p1: 30, p2: 50 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 9 }, { toast() {}, gain() {} });`);
  s = await info(page);
  check(`${TAG} 首领战后 a1.bossPost（奖励之前）`, s && s.id === 'a1.bossPost', s);
  s = await advanceUntil(page, null, 30);
  check(`${TAG} 首领战后剧情看完 → 首领奖励`, await waitScreen(page, 'reward'), await scr(page));

  /* ⑤ 幕末虫洞过场 */
  await jump(page, `run.steps = []; run.bossId = 'B1'; run.step = { t: 'worm' };`);
  s = await info(page);
  check(`${TAG} 幕末虫洞 a1.worm：插画页起`, s && s.id === 'a1.worm' && s.kind === 'cut', s);
  await look(page, c, '虫洞过场', 'worm_cut');
  s = await advanceUntil(page, null, 30);
  check(`${TAG} 虫洞过场看完 → 虫洞页（回血 / 前往下一幕）`, await waitScreen(page, 'worm'), await scr(page));

  /* ⑥ 终幕结局投票 */
  await jump(page, `run.act = 4; run.steps = []; run.step = { t: 'worm' };`);
  s = await info(page);
  check(`${TAG} 终幕结局 a4.end`, s && s.id === 'a4.end', s);
  s = await advanceUntil(page, 'ending');
  check(`${TAG} 结局投票出现`, s && s.waiting === 'ending', s);
  await look(page, c, '结局投票', 'ending_vote');
  await clickSel(page, '[data-ts="storyEnd"][data-pid="p1"][data-k="stay"]');
  await page.waitForTimeout(120);
  check(`${TAG} 结局：只投了一人，还没揭晓`, await page.evaluate(() => !window.__run.state().story.ending));
  await clickSel(page, '[data-ts="storyEnd"][data-pid="p2"][data-k="home"]');
  await page.waitForTimeout(200);
  const end = await page.evaluate(() => window.__run.state().story.ending);
  check(`${TAG} 结局：一人留下一人回家 = 约定（1P 留下）`, end && end.end === 'pact' && end.stay === 'p1', end);
  const res = await page.evaluate(() => (document.querySelector('.st-eres b') || {}).textContent);
  check(`${TAG} 揭晓：结局 · 约定`, /约定/.test(res || ''), res);
  await look(page, c, '结局揭晓', 'ending_reveal');
  await clickSel(page, '.st-eres [data-ts="storyNext"]');
  await page.waitForTimeout(120);
  s = await info(page);
  check(`${TAG} 揭晓后进结局分支（标题卡）`, s && s.kind === 'title', s);
  await look(page, c, '结局标题卡', 'ending_title');
  // 片尾群像（a4_end_ensemble，结局分支之后、所有结局共用的最后一张插画；终幕技术美术 2026-11-22）
  let ens = null;
  for (let i = 0; i < 40 && !ens; i++) {
    s = await info(page);
    if (!s) break;
    ens = await page.evaluate(async () => { const i = document.querySelector('.st-cutin img'); if (!i || !/a4_end_ensemble/.test(i.src)) return null; try { await i.decode(); } catch (e) { /* 下面按 naturalWidth 判 */ } return { ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth, h: i.naturalHeight, fit: [...i.parentElement.classList].join(' ') }; });
    if (!ens) { await page.keyboard.press('Space'); await page.waitForTimeout(60); }
  }
  check(`${TAG} 片尾群像插画已加载（cover）`, !!(ens && ens.ok && /is-cover/.test(ens.fit)), ens);
  if (ens) { await page.waitForTimeout(1200); await look(page, c, '片尾群像', 'ending_ensemble'); }
  s = await advanceUntil(page, null, 40);
  check(`${TAG} 结局看完 → 虫洞页`, await waitScreen(page, 'worm'), await scr(page));
  const meta = await page.evaluate(() => JSON.parse(localStorage.getItem('ts_story_meta_v1') || 'null'));
  check(`${TAG} 本机记下达成的结局`, meta && meta.endings.includes('pact'), meta);
  await clickSel(page, '[data-act="settings"]');
  await page.waitForTimeout(200);
  await clickSel(page, '[data-act="setTab"][data-arg="story"]');
  await page.waitForTimeout(200);
  const setTxt = await page.evaluate(() => (document.querySelector('[data-ts="runSettings"]') || {}).textContent || '');
  // 已达成的结局 = 亮起的标签 + v2 勾图标（UI 美术 2026-11-21：文字里的"✓"符号换成图标）
  const endOn = await page.evaluate(() => [...document.querySelectorAll('[data-ts="runSettings"] .rn-chip.is-ind')].filter((e) => e.querySelector('svg.si-check')).map((e) => e.textContent.trim()));
  check(`${TAG} 设置 → 剧情：三档、文字、已达成结局 ✓`, /完整/.test(setTxt) && /精简/.test(setTxt) && /跳过/.test(setTxt) && endOn.includes('约定'), { endOn, txt: setTxt.slice(0, 200) });
  await look(page, c, '设置 · 剧情', 'settings');

  /* ⑦ 剧情：跳过 → 新开局直接进坠毁的星舟 */
  await clickSel(page, '[data-act="setVal"][data-arg="story:跳过"]');
  check(`${TAG} 设置写进 localStorage ts.story`, await page.evaluate(() => localStorage.getItem('ts.story') === 'skip'));
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { const G = await import('/src/story/gate.js'); const R = window.__run; R.app.startRun(G.initStory(R.flow.newRun(77, { p1: 'gunner', p2: 'lutia' }, 'single'))); });
  check(`${TAG} 跳过档：开局直接是坠毁的星舟（不出剧情界面）`, (await scr(page)) === 'box' && (await page.evaluate(() => window.__run.state().story.seen.includes('a1.open'))), await scr(page));
  // 结局投票不受"跳过"影响
  await jump(page, `run.act = 4; run.steps = []; run.step = { t: 'worm' };`);
  s = await info(page);
  check(`${TAG} 跳过档：结局投票照常出现`, s && s.id === 'a4.end' && s.waiting === 'ending', s);
  await page.evaluate(() => localStorage.setItem('ts.story', 'full'));

  /* ⑧ showDialog（新手教学复用的对话框） */
  await page.evaluate(() => { window.__run.app.go('title'); });
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    const D = await import('/src/story/dialog.js');
    window.__dlg = { r: null };
    const p = D.showDialog({ host: document.getElementById('rn-stage'), who: 'chubi', pages: [{ text: '第一页：啾比来教你。' }, { text: '第二页。', hl: '[data-ts="runMenu"][data-k="new"]' }, { text: '第三页。' }] });
    window.__dlg.p = p; p.then((r) => { window.__dlg.r = r; });
  });
  await page.waitForTimeout(250);
  const d0 = await page.evaluate(() => ({ layer: !!document.querySelector('[data-ts="storyDialog"]'), name: (document.querySelector('.st-dlg-layer .st-name') || {}).textContent, bust: !!document.querySelector('.st-dlg-layer .st-bust img') }));
  check(`${TAG} showDialog：挂进容器、名字 = 啾比、胸像`, d0.layer && /啾比/.test(d0.name || '') && d0.bust, d0);
  await page.keyboard.press('Space'); await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  const d1 = await page.evaluate(() => ({ t: (document.querySelector('.st-dlg-layer .st-text') || {}).textContent, hl: !document.querySelector('.st-dlg-layer .st-hl').hidden }));
  check(`${TAG} showDialog：空格翻页、hl 高亮环`, /第二页/.test(d1.t || '') && d1.hl, d1);
  await look(page, c, 'showDialog（教学复用）', 'dialog');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check(`${TAG} showDialog：Esc 跳过 → Promise 'skip'、层撤掉`, await page.evaluate(() => window.__dlg.r === 'skip' && !document.querySelector('[data-ts="storyDialog"]')));

  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 6));
  summary('story ' + TAG);
}
