/* 页面巡检（UI 美术 + 前端 2026-11-21）：每一页都实际打开、截图，并逐页断言
 *   ① 背景 = 全局舞台的程序场景（page / home / astro），DOM 里没有生图背景（大面积 img / background-image、assets/maps、L0 远景）；
 *   ② 没有方框占位图标：旧版 rn-ic 线稿、空 SVG、拿文字符号当图标（◀ ▶ ✓ ✕ ✦ → …）、系统默认样式的表单控件（Win98 感）；
 *   ③ 文字不溢出 / 不重叠 / 不被裁切，正文字号 ≥ 15 设计像素；看得见的元素都在舞台内、按钮点得到；
 *   ④ 静止时 CPU 回到 0：入场动画播完后 2 秒内主线程 < 1%、rAF 0、计时器 0（联机等待页允许 5 秒心跳 1 次）。
 * 运行：node tools/run.mjs page_audit（W / H 指定尺寸，缺省 1280×720；再跑一次 W=1600 H=900）。截图 work/shots/page_audit_<尺寸>_<页>.png。
 * 页面：模式、选角（空 / 满 + 展开起始信息）、建房（未开 / 等待）、加入、归途星图、开局物资、地图（推进 / 总览 / 节点浮签 / 头像小卡）、
 *       牌组、设置（显示 / 声音 / 剧情 / 操作 / 本局）、确认框、商店、营地、宝箱、分头行动、事件、选牌器、星匣、奖励、碎片、虫洞、结算（胜 / 负 / 通关）、
 *       存档提示（保存并回主菜单 → 主菜单提示）。星录只截图、不断言（星录岗在改）。 */
import { check, warn, summary, watchConsole, checkErrors, hitPoint } from './battle_lib.mjs';
import { installProbe, cpuIdle, bgAudit, iconAudit, textAudit, layoutAudit } from './page_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const PROG = ['page', 'home', 'homestill', 'astro'];
const rows = [];   // 盘点表：页 → 指标

export default async function (page, c) {
  const con = watchConsole(page);
  await installProbe(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts.actors.powerSave'); localStorage.removeItem('ts.render.quality'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  // 声音模块的首轮预渲染会落进 CPU 窗口（坑 PL6）：先等它空闲
  await page.evaluate(() => Promise.race([window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(), new Promise((r) => setTimeout(r, 30000))]));

  const ev = (fn, arg) => page.evaluate(fn, arg);
  /** 体检一页。o.root = 文字体检的根（缺省 #rn-scr；覆盖层用 #rn-ovl）；o.lobby = 联机页（允许心跳计时器）；o.cx = 星录（只截图）。 */
  async function audit(key, label, o = {}) {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(o.wait || 1300);   // 星丝帘 t3 + 淡入 t4 + 场景淡入 0.5 s
    await page.waitForFunction(() => [...document.querySelectorAll('#rn-stage img')].every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
    const shot = await c.shot(`${TAG}_${key}`);
    if (o.cx) { rows.push({ key, label, cx: true }); return; }
    const root = o.root || '#rn-scr';
    const bg = await bgAudit(page);
    const ic = await iconAudit(page, o.iconRoot || '#rn-stage');
    const tx = await textAudit(page, root);
    const lo = await layoutAudit(page, o.layoutRoot || '#rn-stage');
    // 静止 CPU：先等声音模块把这一页触发的渲染排完（切幕会渲染下一幕配乐，坑 PL6 / 性能 约定"量待机前等音频队列清空"），
    // 再量 2 秒；超线时隔 2 秒复测一次取低值（界面操作之后几秒的渲染进程突发，性能坑 #90）
    await page.evaluate(() => Promise.race([window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(), new Promise((r) => setTimeout(r, 20000))]));
    let cp = await cpuIdle(page, cdp, 2000);
    const lim = o.lobby ? 2 : 1;
    if (!(cp.cpu < lim && cp.raf === 0)) { await page.waitForTimeout(2000); const c2 = await cpuIdle(page, cdp, 2000); if (c2.cpu < cp.cpu) cp = Object.assign(c2, { first: cp.cpu }); }
    rows.push({ key, label, scene: bg.scene, bigBg: bg.big.length + bg.refs.length, legacy: ic.legacy.length, empty: ic.empty.length, glyph: ic.glyph.length, native: ic.native.length, inset: ic.nInset,
      overlap: tx.nOverlap, spill: tx.nSpill, clip: tx.nClip, small: tx.nSmall, out: lo.nOut, miss: lo.nMiss, cpu: cp.cpu, raf: cp.raf, timers: cp.timers });
    check(`${TAG} ${label}：背景是程序场景（${bg.scene}），没有生图背景`, PROG.includes(bg.scene) && !bg.big.length && !bg.refs.length, { scene: bg.scene, big: bg.big.slice(0, 3), refs: bg.refs.slice(0, 3) });
    check(`${TAG} ${label}：没有方框 / 空图标、没有文字符号充当图标`, !ic.legacy.length && !ic.empty.length && !ic.glyph.length, { legacy: ic.legacy.slice(0, 4), empty: ic.empty.slice(0, 3), glyph: ic.glyph.slice(0, 5) });
    check(`${TAG} ${label}：没有系统默认样式的表单控件`, !ic.native.length, ic.native.slice(0, 3));
    if (ic.nInset) warn(`${TAG} ${label}：inset 内圈 ${ic.nInset} 处（框中框）`, ic.inset.slice(0, 5));
    check(`${TAG} ${label}：文字两两不相交（${tx.n} 段）`, !tx.missing && tx.nOverlap === 0, tx.overlap);
    check(`${TAG} ${label}：文字不超出所属容器、不被裁切`, tx.nSpill === 0 && tx.nClip === 0, { spill: tx.spill, clip: tx.clip });
    check(`${TAG} ${label}：正文字号 ≥ 15 设计像素`, tx.nSmall === 0, tx.small);
    check(`${TAG} ${label}：看得见的元素都在舞台内、按钮点得到`, lo.nOut === 0 && lo.nMiss === 0, { out: lo.out, miss: lo.miss });
    const timersOk = o.lobby ? cp.timers <= 1 : cp.timers === 0;
    check(`${TAG} ${label}：静止 CPU 回到 0（主线程 < ${lim}%、rAF 0、计时器 0${o.lobby ? '（联机心跳 ≤ 1）' : ''}）`, cp.cpu < lim && cp.raf === 0 && timersOk, cp);
    await checkErrors(page, `${TAG} ${label}`);
    return shot;
  }

  /* ---------- 局外 ---------- */
  await ev(() => window.__run.app.go('mode'));
  await audit('mode', '模式选择');
  await ev(() => window.__run.app.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }));
  await audit('select_empty', '选角（空）');
  await ev(() => window.__run.app.go('select', { chars: { p1: 'lutia', p2: 'gunner' }, seat: 'p2', info: 'p1' }));
  await audit('select_full', '选角（两人选好 + 起始信息）');
  await ev(() => window.__run.app.go('lobbyHost'));
  await audit('lobby_host', '局域网 · 建房（未开房）');
  await ev(() => { const A = window.__run.app; A.net.host(); A.render(); });
  await page.waitForFunction(() => { const n = window.__run.net(); return n && n.code; }, null, { timeout: 8000 }).catch(() => {});
  await ev(() => window.__run.app.render());
  await audit('lobby_wait', '局域网 · 建房（等待搭档）', { lobby: true });
  await ev(() => { const A = window.__run.app; A.net.leave(); A.go('lobbyJoin', { addr: '' }); });
  await audit('lobby_join', '局域网 · 加入');
  await ev(() => window.__run.app.go('meta'));
  await audit('meta', '归途星图');
  await ev(() => window.__run.app.go('codex'));
  await audit('codex', '星录（只盘点）', { cx: true });

  /* ---------- 局内 ---------- */
  const jump = (o) => ev(({ type, seed, final, gold }) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    if (gold) { run.P.p1.gold = gold; run.P.p2.gold = gold; }
    if (!type) { flow.toMap(run); A.startRun(run); return { screen: A.screenName() }; }
    const ks = run.map.nodes.filter((n) => run.map.type[n] === type);
    if (!ks.length) { A.startRun(run); return { screen: A.screenName(), k: null }; }
    const colOf = (k) => +String(k).split(',')[0];
    const k = final ? ks.slice().sort((a, b) => colOf(b) - colOf(a))[0] : ks[0];
    A.startRun(run); flow.enterNode(run, k, A); A.render();
    return { screen: A.screenName(), k };
  }, Object.assign({ seed: 3, final: false, gold: 0, type: null }, o));

  await ev(() => window.__run.newRun({ p1: 'lutia', p2: 'gunner' }, 2));
  await audit('box_supply', '开局物资（坠毁的星舟）');

  // 地图 + 地图上的浮层
  await jump({});
  await audit('map_overview', '地图 · 星图总览');
  if (await page.evaluate(() => !!document.querySelector('.sm-map.is-plan'))) { const p = await hitPoint(page, '[data-ts="mapGo"]'); if (p) await page.mouse.click(p.x, p.y); await page.waitForTimeout(900); }
  await audit('map_advance', '地图 · 推进视图');
  {
    const p = await hitPoint(page, '#rn-nodes .sn.is-reach .hit');
    if (p) { await page.mouse.move(p.x, p.y, { steps: 4 }); await page.waitForTimeout(500); }
    await c.shot(`${TAG}_map_tip`);
    const t = await textAudit(page, '#sm-tip');
    check(`${TAG} 地图 · 节点浮签：文字不相交 / 不溢出`, !t.missing && t.nOverlap === 0 && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    const ic = await iconAudit(page, '#sm-tip');
    check(`${TAG} 地图 · 节点浮签：没有方框 / 符号图标`, !ic.legacy.length && !ic.empty.length && !ic.glyph.length, ic);
    await page.mouse.move(2, 2);
  }
  {
    const p = await hitPoint(page, '.sm-badge[data-team="p1"]');
    if (p) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(500); }
    await c.shot(`${TAG}_map_team`);
    const t = await textAudit(page, '.sm-team.is-on');
    check(`${TAG} 地图 · 头像小卡：文字不相交 / 不溢出`, !t.missing && t.nOverlap === 0 && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    if (p) await page.mouse.click(p.x, p.y);
  }
  for (const [tab, label] of [['show', '显示'], ['gfx', '画质'], ['sound', '声音'], ['story', '剧情'], ['ctl', '操作'], ['run', '本局']]) {
    await ev((tab) => { const A = window.__run.app; A.ov = { t: 'set', tab }; A.renderOv(); }, tab);
    await audit('set_' + tab, '设置 · ' + label, { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  }
  /* 设置 → 画质：高 / 中 / 低三档，点了立即生效（全局舞台 quality）、存 localStorage；低档世界层停用（战场读数退回 DOM）；回到"高"再恢复 */
  {
    await ev(() => { const A = window.__run.app; A.ov = { t: 'set', tab: 'gfx' }; A.renderOv(); });
    const q = () => ev(() => ({ q: window.__tsStage.quality, ls: localStorage.getItem('ts.render.quality'), wui: window.__tsStage.world ? window.__tsStage.world.active() : null, on: [...document.querySelectorAll('#rn-ovl [data-arg^="quality:"].is-on')].map((b) => b.dataset.arg) }));
    for (const [lab, key] of [['低', 'low'], ['中', 'mid'], ['高', 'high']]) {
      const p = await hitPoint(page, `#rn-ovl [data-act="setVal"][data-arg="quality:${lab}"]`);
      if (p) await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(250);
      const r = await q();
      check(`${TAG} 设置 · 画质点「${lab}」：立即生效、存本机${key === 'low' ? '、世界层退回 DOM' : ''}`, !!p && r.q === key && r.ls === key && r.on.join() === `quality:${lab}` && (key !== 'low' || r.wui === false), r);
      if (key === 'low') await c.shot(`${TAG}_set_gfx_low`);
    }
    const r2 = await q();
    check(`${TAG} 设置 · 画质：回到"高"后世界层重新启用`, r2.wui === true || r2.wui === null, r2);
    await ev(() => localStorage.removeItem('ts.render.quality'));
  }
  await ev(() => { const A = window.__run.app; A.ov = { t: 'deck', pid: 'p1', tab: 'cards', page: 0, sort: 'get' }; A.renderOv(); });
  await audit('deck', '牌组查看', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  await ev(() => { const A = window.__run.app; A.ov = { t: 'cf', text: '放弃本局？这一局按已到达的层数结算成星图点，不能撤销。', yes: 'abandonYes', yesLabel: '放弃本局' }; A.renderOv(); });
  await audit('confirm', '确认框', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  await ev(() => { const A = window.__run.app; A.ov = null; A.renderOv(); });

  let j = await jump({ type: 'S', gold: 400 });
  check(`${TAG} 进商店`, j.screen === 'shop', j);
  await audit('shop', '商店');
  j = await jump({ type: 'C' });
  check(`${TAG} 进营地`, j.screen === 'camp', j);
  await audit('camp', '营地');
  // 营地选锻星 → 结算 → 选牌器
  await ev(() => { const A = window.__run.app; A.cmd({ t: 'camp', pid: 'p1', who: 'p1', k: 'smith' }); A.cmd({ t: 'camp', pid: 'p2', who: 'p2', k: 'rest' }); A.cmd({ t: 'campGo', pid: 'p1' }); });
  if ((await ev(() => window.__run.screen())) === 'pick') {
    await ev(() => { const A = window.__run.app, st = A.run.step; A.cmd({ t: 'pkSel', pid: st.by || st.pid, u: A.run.P[st.pid].deck[0].u }); });
    await audit('pick', '选牌器（锻星）');
  } else warn(`${TAG} 营地锻星没进选牌器`, await ev(() => window.__run.screen()));
  j = await jump({ type: 'T' });
  check(`${TAG} 进宝箱`, j.screen === 'chest', j);
  await audit('chest', '宝箱');
  j = await jump({ type: 'D' });
  for (let s = 4; s < 30 && !j.k; s++) j = await jump({ type: 'D', seed: s });
  check(`${TAG} 进分头行动`, j.screen === 'split', j);
  await audit('split', '分头行动');
  await ev(() => { const A = window.__run.app; A.cmd({ t: 'splitAssign', pid: 'p1', who: 'p1' }); });
  await audit('split_go', '分头行动（商店 + 营地）');
  const evSeen = new Set();
  for (let s = 1; s < 40 && evSeen.size < 2; s++) {
    j = await jump({ type: 'Q', seed: s });
    if (j.screen !== 'event') continue;
    const id = await ev(() => window.__run.app.run.step.ev);
    if (evSeen.has(id)) continue;
    evSeen.add(id);
    await audit('event_' + id, '事件 ' + id);
  }
  // 精英胜利：星匣 → 奖励
  await ev(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'elite', enc: 'L1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 5 }, A);
    A.startRun(run);
  });
  await audit('elite_box', '星匣（精英）');
  await ev(() => window.__run.app.next());
  await audit('reward', '奖励');
  // 首领胜利：奖励 → 首领遗物 → 碎片 → 虫洞
  await ev(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(6, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 50 }, down: { p1: false, p2: true }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
    A.startRun(run);
  });
  for (let i = 0; i < 4; i++) {
    const n = await ev(() => window.__run.screen());
    if (n === 'frag' || n === 'worm') await audit(n, n === 'frag' ? '归途星图碎片' : '幕间虫洞');
    await ev(() => window.__run.app.next());
  }
  // 结算：胜 / 负 / 通关
  for (const kind of ['win', 'lose', 'clear']) {
    await ev((kind) => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.path = ['S', ...run.map.nodes.slice(0, 6)];
      if (kind === 'clear') { run.act = 3; run.acts = [{ floors: 12, boss: 'B1' }, { floors: 12, boss: 'B2' }]; }
      A.startRun(run);
      flow.finishRun(run, kind !== 'lose');
      A.render();
    }, kind);
    await audit('result_' + kind, '结算（' + { win: '胜', lose: '负', clear: '通关' }[kind] + '）');
  }
  // 存档提示：地图上 设置 → 本局 → 保存并回主菜单 → 主菜单（"继续旅程"亮起 + 提示条）
  await jump({});
  await ev(() => { const A = window.__run.app; A.ov = { t: 'set', tab: 'run' }; A.renderOv(); });
  { const p = await hitPoint(page, '[data-act="saveQuit"]'); if (p) await page.mouse.click(p.x, p.y); }
  await page.waitForTimeout(500);
  await c.shot(`${TAG}_save_toast`);
  const sv = await ev(() => ({ screen: window.__run.screen(), toast: document.getElementById('rn-toast').textContent, on: document.getElementById('rn-toast').classList.contains('is-on'), save: !!localStorage.getItem('ts_run_save_v1') }));
  check(`${TAG} 存档提示：回到主菜单、提示条说明"继续旅程"`, sv.screen === 'title' && sv.on && /继续旅程/.test(sv.toast) && sv.save, sv);
  {
    const t = await textAudit(page, '#rn-toast');
    check(`${TAG} 存档提示条：文字不溢出`, !t.missing && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    const ic = await iconAudit(page, '#rn-toast');
    check(`${TAG} 存档提示条：没有符号图标`, !ic.glyph.length && !ic.legacy.length, ic.glyph);
  }

  /* ---------- 盘点表 ---------- */
  c.log(`[page_audit ${TAG}] 盘点：页 | 场景 | 生图底 | 旧图标 | 空图标 | 符号图标 | 系统控件 | inset 内圈 | 重叠 | 出框 | 裁切 | 小字 | 越界 | 点不到 | CPU% | rAF | 计时器`);
  for (const r of rows) {
    if (r.cx) { c.log(`  ${r.label} | （只截图）`); continue; }
    c.log(`  ${r.label} | ${r.scene} | ${r.bigBg} | ${r.legacy} | ${r.empty} | ${r.glyph} | ${r.native} | ${r.inset} | ${r.overlap} | ${r.spill} | ${r.clip} | ${r.small} | ${r.out} | ${r.miss} | ${r.cpu} | ${r.raf} | ${r.timers}`);
  }
  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  summary('page_audit ' + TAG);
}
