/* 临时：结算画面逐情况体检（局内 UI / 流程岗 2026-11-22，用完删）
 * node tools/run.mjs tmp_result_audit（W/H 改尺寸）；MODE=lan 跑局域网两端。 */
import { check, warn, summary, checkErrors, idle, clickSel } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (p) => p.evaluate(() => window.__run && window.__run.screen());
async function waitScreen(p, name, ms = 15000) { try { await p.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; } }
async function waitFn(p, fn, arg, ms = 10000) { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { return false; } }
const meta = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('ts_run_meta_v1') || 'null'));

/** 版面：不滚动、在舞台内、按钮点得到、面板互不压、文字不被裁。 */
async function layout(p, label) {
  const r = await p.evaluate(() => {
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect(), k = S.width / 1600;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const nm = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName) + (e.dataset && e.dataset.act ? `[${e.dataset.act}]` : '');
    const out = [], miss = [], clip = [];
    for (const e of st.querySelectorAll('#rn-scr *')) {
      if (e.closest('svg') && e.tagName !== 'svg') continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.left < S.left - 1 || b.top < S.top - 1 || b.right > S.right + 1 || b.bottom > S.bottom + 1) out.push(nm(e));
      const cs = getComputedStyle(e);
      if (e.children.length === 0 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2) && cs.display !== 'inline' && cs.overflow !== 'visible') clip.push({ el: nm(e), t: e.textContent.trim().slice(0, 20), sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight });
    }
    for (const e of st.querySelectorAll('#rn-scr [data-act]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || !vis(e)) continue;
      const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!(t && (t === e || e.contains(t)))) miss.push({ el: nm(e), by: t ? nm(t) : null });
    }
    const R = (s) => { const e = document.querySelector(s); if (!e) return null; const q = e.getBoundingClientRect(); return { l: Math.round((q.left - S.left) / k), t: Math.round((q.top - S.top) / k), r: Math.round((q.right - S.left) / k), b: Math.round((q.bottom - S.top) / k) }; };
    const hit = (a, c) => !!(a && c && a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b);
    const boxes = [...document.querySelectorAll('.pv-res-r > .rn-res-box')].map((e, i) => { e.dataset.tmpi = i; return R(`.pv-res-r > [data-tmpi="${i}"]`); });
    const foot = R('.pv-res-f'), hdr = R('.pv-res-hdr'), L = R('.pv-res-l'), panels = [...document.querySelectorAll('.pv-res-p')].map((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
    const lastP = [...document.querySelectorAll('.pv-res-p')].pop(), lpb = lastP ? Math.round((lastP.getBoundingClientRect().bottom - S.top) / k) : 0;
    const collide = [];
    boxes.forEach((b, i) => { if (hit(b, foot)) collide.push('右栏第' + i + '块压页脚'); if (hit(b, hdr)) collide.push('右栏压标题'); });
    if (hit(L, foot)) collide.push('左栏压页脚');
    if (foot && foot.b > 880) collide.push('页脚太靠下 ' + foot.b);
    panels.forEach((q, i) => { if (q.sh > q.ch + 1) collide.push('玩家面板' + i + '内容超高 ' + q.sh + '/' + q.ch); });
    const de = document.documentElement;
    const inner = [...document.querySelectorAll('#rn-stage *')].filter((e) => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1); }).map(nm);
    return { scroll: de.scrollWidth > innerWidth || de.scrollHeight > innerHeight, inner, out: out.slice(0, 6), miss: miss.slice(0, 6), clip: clip.slice(0, 6), collide, boxes, foot, lpb };
  });
  check(`${TAG} ${label}：不滚动、无内部滚动条`, !r.scroll && !r.inner.length, r.inner);
  check(`${TAG} ${label}：都在舞台内`, !r.out.length, r.out);
  check(`${TAG} ${label}：按钮都点得到`, !r.miss.length, r.miss);
  check(`${TAG} ${label}：面板不互压、不超高`, !r.collide.length, { c: r.collide, boxes: r.boxes, foot: r.foot });
  if (r.clip.length) warn(`${TAG} ${label}：文字被裁`, r.clip);
  return r;
}
/** 动画结束后零动画帧：1 秒里 DOM rAF 次数、全局舞台帧数、running 动画。 */
async function still(p, label) {
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => new Promise((res) => {
    let n = 0; const o = window.requestAnimationFrame;
    window.requestAnimationFrame = (f) => { n++; return o.call(window, f); };
    const g = window.__tsStage, f0 = g ? g.stats().frames : 0;
    setTimeout(() => { window.requestAnimationFrame = o; res({ raf: n, stage: g ? g.stats().frames - f0 : 0, running: g ? g.stats().running : null, anim: document.getAnimations().filter((a) => a.playState === 'running').map((a) => String((a.effect && a.effect.target && a.effect.target.className) || '?').slice(0, 40)).slice(0, 5) }); }, 1000);
  }));
  check(`${TAG} ${label}：静止零动画帧`, r.raf === 0 && r.stage === 0 && !r.anim.length, r);
}
/** 数据：页面上的数字 = run / 局外进度。 */
async function data(p, label, m0, expect) {
  const r = await p.evaluate(async () => {
    const M = await import('/src/run/meta.js');
    const run = window.__run.app.run, R = run.result;
    const rows = [...document.querySelectorAll('[data-ts="runAccount"] .rn-stat > span')].map((s) => [s.textContent.trim(), (s.nextElementSibling || {}).textContent]);
    const per = [...document.querySelectorAll('.pv-res-p')].map((e) => ({ reach: (e.querySelector('.pv-res-id i') || {}).textContent, stats: [...e.querySelectorAll('.pv-rstat')].map((s) => [s.querySelector('i').textContent, s.querySelector('b').textContent]) }));
    const floors = (run.acts || []).reduce((t, a) => t + a.floors, 0) + Math.max(0, run.path.length - 1);
    return {
      R: { win: R.win, act: R.act, floor: R.floor, floors: R.floors, pts: R.pts, cleared: R.cleared, allClear: R.allClear, asc: R.asc, meta: R.meta },
      floors, elites: run.st.elites, rows, per, title: document.querySelector('.pv-res-hdr h2').textContent, sub: document.querySelector('.pv-res-hdr p').textContent,
      news: (document.querySelector('[data-ts="runNews"]') || {}).textContent || '',
      P: ['p1', 'p2'].map((q) => ({ hp: run.P[q].hp, maxHp: run.P[q].maxHp, deck: run.P[q].deck.length, relics: run.P[q].relics.length, downs: run.st.downs[q] })),
      pts2: M.pointsOf({ floors, elites: run.st.elites, cleared: R.cleared, firstSegs: R.firstSegs, allClear: R.allClear }, R.asc).total,
      again: (document.querySelector('[data-act="again"]') || {}).getAttribute ? document.querySelector('[data-act="again"]').getAttribute('data-off') : null,
    };
  });
  const m1 = await meta(p);
  c0.log(`[${label}]`, JSON.stringify({ title: r.title, sub: r.sub, rows: r.rows, per: r.per, P: r.P, news: r.news }));
  check(`${TAG} ${label}：层数 = 各幕之和`, r.R.floors === r.floors, [r.R.floors, r.floors]);
  check(`${TAG} ${label}：星图点按公式`, r.R.pts === r.pts2, [r.R.pts, r.pts2]);
  const num = (s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
  const tot = num(r.rows[r.rows.length - 1][1]);
  const sum = r.rows.slice(0, -1).reduce((t, [, v]) => t + num(v), 0);
  check(`${TAG} ${label}：账面各行加起来 = 本局星图点`, tot === r.R.pts && sum === tot, { sum, tot, pts: r.R.pts, rows: r.rows });
  r.per.forEach((q, i) => {
    const P = r.P[i], st = Object.fromEntries(q.stats);
    check(`${TAG} ${label}：${i ? '2P' : '1P'} 读数 = run`, num(st['生命']) === Number(`${P.hp}${P.maxHp}`) && num(st['牌组']) === P.deck && num(st['遗物']) === P.relics && num(st['倒下']) === P.downs, { st, P });
  });
  if (m0) check(`${TAG} ${label}：局外进度只记一次（pts +${r.R.pts}，runs +1）`, m1 && m1.pts - (m0.pts || 0) === r.R.pts && m1.runs - (m0.runs || 0) === 1, { before: m0 && [m0.pts, m0.runs], after: m1 && [m1.pts, m1.runs] });
  if (expect) expect(r, m1);
  return r;
}
let c0 = null;

/** 单人：真打一场输掉（两人 2 血、只结束回合）→ 点"查看结算"。 */
async function loseBattle(p) {
  check(`${TAG} 进战斗`, await waitFn(p, () => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, 40000));
  await p.evaluate(() => window.__ts.speed(0));
  for (let i = 0; i < 30; i++) {
    const ph = await p.evaluate(() => window.__ts.state().phase);
    if (ph === 'lost' || ph === 'won') break;
    if (ph === 'player') await p.evaluate(() => { for (const q of ['p1', 'p2']) window.__ts.dispatch({ type: 'endTurn', pid: q }); });
    await idle(p).catch(() => {});
    await p.waitForTimeout(100);
  }
  check(`${TAG} 战斗输了`, (await p.evaluate(() => window.__ts.state().phase)) === 'lost');
  const pan = await waitFn(p, () => { const b = document.querySelector('[data-act="bendGo"]'); return b && b.offsetParent; }, null, 8000);
  const panTxt = await p.evaluate(() => (document.querySelector('[data-act="bendGo"]') || {}).parentElement ? document.querySelector('[data-act="bendGo"]').parentElement.textContent : '');
  check(`${TAG} 战败面板不写"战后复活"`, pan && !/复活/.test(panTxt), panTxt);
  await clickSel(p, '[data-act="bendGo"]');
  return waitScreen(p, 'result', 8000);
}
/** 造一局：先走完 acts-1 幕（每幕走 n 层、各 1 个精英），停在第 acts 幕第 floor 层。 */
async function build(p, o) {
  return p.evaluate((o) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(o.seed || 11, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: o.asc || 0 });
    const walk = (n) => { for (let col = 1; col <= n; col++) { const k = run.map.nodes.find((x) => +String(x).split(',')[0] === col); if (k) { run.path.push(k); run.pos = k; run.floor = col; } } };
    for (let a = 1; a < (o.act || 1); a++) { walk(o.per || 6); run.path.push('B'); run.st.elites++; run.elitesDone++; flow.nextAct(run); if (run.step) { run.step = null; run.steps = []; } }
    walk(o.floor || 0);
    if (o.fat) for (const q of ['p1', 'p2']) {   // 满数据：长牌组、长遗物名
      const P = run.P[q];
      for (let i = 0; i < 18; i++) P.deck.push({ u: run.uid++, id: P.deck[i % 5].id, up: i % 2 === 0 });
      P.hpLog = Array.from({ length: 40 }, (_, i) => 20 + (i * 7) % 60);
    }
    if (o.hp) { run.P.p1.hp = o.hp; run.P.p2.hp = o.hp; }
    run.steps = []; run.step = null;
    A.startRun(run);
    if (o.node) {
      const k = o.node === 'F' ? run.map.nodes.find((x) => run.map.type[x] === 'F' && +String(x).split(',')[0] > run.floor) || run.map.nodes.find((x) => run.map.type[x] === 'F') : o.node;
      if (k) flow.enterNode(run, k, A);
      else { run.path.push('x'); run.floor++; run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' }; }
      A.render();
    }
    return { act: run.act, floor: run.floor, scr: A.screenName(), path: run.path.length };
  }, o);
}

async function single(page, c) {
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts_run_meta_v1'); localStorage.setItem('ts.story', 'skip'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 1 第一幕首领战败（真打） */
  let m0 = await meta(page) || { pts: 0, runs: 0 };
  let b = await build(page, { act: 1, floor: 14, node: 'B', hp: 2 });
  c.log('首领战造局', JSON.stringify(b));
  check(`${TAG} 第一幕首领战败 → 结算`, await loseBattle(page), await scr(page));
  await page.waitForTimeout(500);
  await data(page, '第一幕首领战败', m0, (r) => {
    check(`${TAG} 首领战败：生命显示 0（团灭）`, r.P.every((q) => q.hp === 0), r.P);
    check(`${TAG} 首领战败：标题写旅程中断`, /旅程中断/.test(r.title), r.title);
  });
  await layout(page, '第一幕首领战败');
  await still(page, '第一幕首领战败');
  await c.shot(`${TAG}_lose_boss1`);
  await checkErrors(page, `${TAG} 第一幕首领战败`);

  /* 重复渲染 / 刷新不重复记 */
  const mA = await meta(page);
  await page.evaluate(() => { const A = window.__run.app; A.render(); A.render(); });
  await clickSel(page, '#rn-scr [data-act="deck"]'); await page.waitForTimeout(300);
  check(`${TAG} 结算页"查看行囊"能打开`, await page.evaluate(() => !!(window.__run.app.ov && window.__run.app.ov.t === 'deck')));
  await c.shot(`${TAG}_lose_boss1_bag`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check(`${TAG} 重复渲染不重复记`, JSON.stringify(await meta(page)) === JSON.stringify(mA));
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const rl = await page.evaluate(() => ({ scr: window.__run.screen(), save: localStorage.getItem('ts_run_save_v1'), live: sessionStorage.getItem('ts.runLive'), cont: (document.querySelector('[data-ts="runMenu"][data-k="cont"]') || {}).outerHTML || '' }));
  check(`${TAG} 结算后刷新：回主菜单、没有存档、继续旅程不可用`, rl.scr === 'title' && !rl.save && !rl.live && (!rl.cont || /data-off|is-off/.test(rl.cont)), rl);
  check(`${TAG} 刷新后不重复记`, JSON.stringify(await meta(page)) === JSON.stringify(mA));

  /* 2 第一幕中途团灭（第 1 层普通战：保底 3 点） */
  m0 = await meta(page);
  b = await build(page, { act: 1, floor: 0, node: 'F', hp: 2 });
  check(`${TAG} 第一幕中途团灭 → 结算`, await loseBattle(page), await scr(page));
  await page.waitForTimeout(500);
  await data(page, '第一幕第1层团灭', m0);
  await layout(page, '第一幕第1层团灭');
  await c.shot(`${TAG}_lose_f1`);
  // 结算 → 主菜单 → 新的旅程 → 单人 → 出发
  await clickSel(page, '[data-act="toTitle"]');
  check(`${TAG} 结算 → 主菜单`, await waitScreen(page, 'title', 5000), await scr(page));
  check(`${TAG} 结算 → 主菜单：主页人物上台`, await waitFn(page, () => window.__homeLayout && window.__homeLayout.ready, null, 8000), await page.evaluate(() => window.__homeLayout && { ready: window.__homeLayout.ready }));
  await c.shot(`${TAG}_title_after_result`);
  await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
  check(`${TAG} 主菜单 → 新的旅程`, await waitScreen(page, 'mode', 5000), await scr(page));
  await clickSel(page, '[data-act="mode"][data-arg="single"]');
  check(`${TAG} → 选角`, await waitScreen(page, 'select', 5000), await scr(page));
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]'); await page.waitForTimeout(150);
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]'); await page.waitForTimeout(150);
  await c.shot(`${TAG}_newrun_select`);
  await clickSel(page, '.sl-go');
  const nr = await waitFn(page, () => { const s = window.__run.screen(); return s === 'box' || s === 'story'; }, null, 8000);
  const nrs = await page.evaluate(() => { const r = window.__run.app.run; return r && { result: r.result, act: r.act, floor: r.floor, path: r.path.length, hp: [r.P.p1.hp, r.P.p1.maxHp], scr: window.__run.screen() }; });
  check(`${TAG} 再开新局：新的一局干净（无结算、第一幕、满血）`, nr && nrs && !nrs.result && nrs.act === 1 && nrs.hp[0] === nrs.hp[1], nrs);
  await checkErrors(page, `${TAG} 回主页再开新局`);

  /* 3 第二幕 / 第三幕 / 终幕中途团灭（满数据 + 进阶） */
  for (const [act, asc] of [[2, 0], [3, 2], [4, 5]]) {
    m0 = await meta(page);
    b = await build(page, { act, floor: 3, node: 'F', hp: 2, fat: act === 4, asc });
    c.log('造局', JSON.stringify(b));
    check(`${TAG} 第${act}幕团灭 → 结算`, await loseBattle(page), await scr(page));
    await page.waitForTimeout(500);
    await data(page, `第${act}幕团灭`, m0, (r) => check(`${TAG} 第${act}幕团灭：到达第${act}幕`, r.R.act === act && r.R.cleared === act - 1, r.R));
    await layout(page, `第${act}幕团灭`);
    await c.shot(`${TAG}_lose_act${act}`);
    await checkErrors(page, `${TAG} 第${act}幕团灭`);
  }

  /* 4 通关：终幕虫洞 → 结局投票 → 走出虫洞 → 结算（新档：解锁 / 点亮 / 开放进阶全出） */
  for (const [label, fresh, asc] of [['通关（新档）', true, 0], ['通关（进阶 3）', false, 3]]) {
    if (fresh) await page.evaluate(() => localStorage.removeItem('ts_run_meta_v1'));
    m0 = (await meta(page)) || { pts: 0, runs: 0 };
    await page.evaluate(async (asc) => {
      const G = await import('/src/story/gate.js');
      const R = window.__run, A = R.app, flow = R.flow;
      const run = G.initStory(flow.newRun(23, { p1: 'lutia', p2: 'gunner' }, 'single', { asc }));
      const walk = (n) => { for (let col = 1; col <= n; col++) { const k = run.map.nodes.find((x) => +String(x).split(',')[0] === col); if (k) { run.path.push(k); run.pos = k; run.floor = col; } } };
      for (let a = 1; a < 4; a++) { walk(8); run.path.push('B'); run.st.elites += 2; flow.nextAct(run); run.step = null; run.steps = []; }
      walk(9); run.path.push('B');
      for (const q of ['p1', 'p2']) { const P = run.P[q]; for (let i = 0; i < 20; i++) P.deck.push({ u: run.uid++, id: P.deck[i % 5].id, up: true }); }
      run.story.seen = ['a1.open'];
      run.step = { t: 'worm' }; run.steps = [];
      A.startRun(run);
    }, asc);
    check(`${TAG} ${label}：终幕虫洞先放结局剧情`, await waitScreen(page, 'story', 5000), await scr(page));
    for (let i = 0; i < 80; i++) {
      const s = await page.evaluate(() => window.__story.active());
      if (!s) break;
      if (s.waiting === 'ending') { await clickSel(page, '[data-ts="storyEnd"][data-pid="p1"][data-k="stay"]'); await page.waitForTimeout(150); await clickSel(page, '[data-ts="storyEnd"][data-pid="p2"][data-k="home"]'); await page.waitForTimeout(300); const n = await page.$('.st-eres [data-ts="storyNext"]'); if (n) await clickSel(page, '.st-eres [data-ts="storyNext"]'); continue; }
      await page.keyboard.press('Space'); await page.waitForTimeout(60);
    }
    check(`${TAG} ${label}：片尾后回虫洞页`, await waitScreen(page, 'worm', 8000), await scr(page));
    await clickSel(page, '[data-act="wormGo"]');
    check(`${TAG} ${label}：走出虫洞 → 结算`, await waitScreen(page, 'result', 8000), await scr(page));
    await page.waitForTimeout(600);
    await data(page, label, m0, (r, m1) => {
      check(`${TAG} ${label}：标题通关、副标题写结局`, /通关/.test(r.title) && /结局/.test(r.sub), [r.title, r.sub]);
      check(`${TAG} ${label}：开放下一级进阶`, m1.ascMax === asc + 1 && r.R.meta.ascOpened === asc + 1, [m1.ascMax, r.R.meta]);
      check(`${TAG} ${label}：wins +1`, m1.wins - (m0.wins || 0) === 1, [m0.wins, m1.wins]);
    });
    await layout(page, label);
    await still(page, label);
    await c.shot(`${TAG}_clear_${asc}`);
    await checkErrors(page, `${TAG} ${label}`);
    // 再来一局（同角色进选角）→ 出发
    await clickSel(page, '[data-act="again"]');
    check(`${TAG} ${label}：再来一局 → 选角（带上一局的角色）`, (await waitScreen(page, 'select', 5000)) && (await page.evaluate(() => { const m = window.__run.app.menu; return m.chars && m.chars.p1 === 'lutia' && m.chars.p2 === 'gunner'; })), await scr(page));
  }
  /* 结算 → 归途星图 */
  await build(page, { act: 1, floor: 2 });
  await page.evaluate(() => { const A = window.__run.app; A.run.path.push('x'); window.__run.flow.finishRun(A.run, false); A.render(); });
  await clickSel(page, '[data-act="toMeta"]');
  check(`${TAG} 结算 → 归途星图`, await waitScreen(page, 'meta', 5000), await scr(page));
  await c.shot(`${TAG}_to_meta`);
  await checkErrors(page, `${TAG} 归途星图`);
}

/* ---------------- 局域网两端 ---------------- */
async function lan(page, c) {
  const W = VW, H = VH;
  await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts_run_save_lan_v1', 'ts_run_save_lan_copy_v1', 'ts_lan_recent_v1', 'ts_run_meta_v1']) localStorage.removeItem(k); localStorage.setItem('ts.story', 'skip'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const ctxB = await page.context().browser().newContext({ viewport: { width: W, height: H } });
  await ctxB.addInitScript(() => { try { localStorage.setItem('ts.story', 'skip'); } catch (e) { /* */ } });
  const pb = await ctxB.newPage();
  const logsB = [];
  pb.on('pageerror', (e) => logsB.push('[pageerror] ' + String(e && e.message || e)));
  await pb.routeWebSocket(/./, (ws) => { if (ws.url().includes('/lan-ws')) ws.connectToServer(); });
  const base = new URL(page.url()).origin + '/';
  const shotB = async (n) => { const f = `work/shots/tmp_result_audit_${n}.png`; await pb.screenshot({ path: f }); console.log('shot', f); };
  async function room() {
    await clickSel(page, '[data-ts="runMenu"][data-k="new"]'); await waitScreen(page, 'mode');
    await clickSel(page, '[data-act="mode"][data-arg="host"]'); await waitScreen(page, 'lobbyHost');
    await clickSel(page, '[data-act="lanOpen"]');
    await waitFn(page, () => /^[2-9A-HJ-NP-Z]{4}$/.test((document.querySelector('[data-ts="lanCode"]') || {}).textContent || ''));
    const code = await page.evaluate(() => (document.querySelector('[data-ts="lanCode"]') || {}).textContent || '');
    await pb.goto(base + '?join=' + code);
    await pb.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
    const ok = await waitScreen(pb, 'lanSelect', 15000);
    c0.log('room join', code, ok, await scr(pb), JSON.stringify(await pb.evaluate(() => window.__run.net())));
    await waitFn(page, () => /已加入/.test((document.querySelector('[data-ts="lanSeat2"]') || {}).textContent || ''));
    await clickSel(page, '[data-act="lanToSelect"]'); await waitScreen(page, 'lanSelect');
    await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
    await waitFn(pb, () => !!document.querySelector('.sl-card.is-by.ts-p1[data-ch="lutia"]'));
    await clickSel(pb, '[data-ts="runChar"][data-ch="gunner"]');
    await waitFn(page, () => !!document.querySelector('.sl-card.is-by.ts-p2[data-ch="gunner"]'));
    await clickSel(page, '.sl-go');
    const inn = (await waitFn(page, () => ['box', 'story'].includes(window.__run.screen()))) && (await waitFn(pb, () => ['box', 'story'].includes(window.__run.screen())));
    check(`${TAG} 局域网开局`, ok && inn, [await scr(page), await scr(pb)]);
    return code;
  }
  await room();
  const ends = async (label, shot) => {
    for (const [p, who] of [[page, 'host'], [pb, 'client']]) {
      await data(p, `${label} · ${who}`, null, (r) => check(`${TAG} ${label} · ${who}：再来一局 主机可点 / 客户端挂 data-off`, who === 'host' ? !r.again : !!r.again, r.again));
      await layout(p, `${label} · ${who}`);
    }
    await still(page, `${label} · host`);
    await c.shot(`${TAG}_${shot}_host`); await shotB(`${TAG}_${shot}_client`);
  };

  /* L1 通关：主机造终幕虫洞并下发快照 → 两人都点走出虫洞 */
  let m0 = [await meta(page), await meta(pb)];
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    const walk = (n) => { for (let col = 1; col <= n; col++) { const k = run.map.nodes.find((x) => +String(x).split(',')[0] === col); if (k) { run.path.push(k); run.pos = k; run.floor = col; } } };
    for (let a = 1; a < 4; a++) { walk(8); run.path.push('B'); run.st.elites++; flow.nextAct(run); run.step = null; run.steps = []; }
    walk(9); run.path.push('B');
    run.lanes = null; run.mv = null;
    if (run.story) { run.story.seen = ['a1.open', 'a4.end', 'a4.bossPost']; run.story.ending = { end: 'pact', stay: 'p1' }; }
    run.step = { t: 'worm' }; run.steps = [];
    A.render(); A.net.resync();
  });
  check(`${TAG} 局域网：两端进虫洞`, (await waitScreen(page, 'worm')) && (await waitScreen(pb, 'worm')), [await scr(page), await scr(pb)]);
  await clickSel(page, '[data-act="wormGo"]');
  await page.waitForTimeout(300);
  await clickSel(pb, '[data-act="wormGo"]');
  check(`${TAG} 局域网通关：两端进结算`, (await waitScreen(page, 'result')) && (await waitScreen(pb, 'result')), [await scr(page), await scr(pb)]);
  await page.waitForTimeout(600);
  const m1 = [await meta(page), await meta(pb)];
  check(`${TAG} 局域网通关：两端各自记一次`, m1.every((m, i) => m && m.runs === ((m0[i] && m0[i].runs) || 0) + 1 && m.wins === 1), m1.map((m) => m && [m.pts, m.runs, m.wins]));
  await ends('局域网通关', 'lan_clear');

  /* L2 第二幕团灭：主机改成第二幕的一场战斗 → 两端进战斗 → 都结束回合到输 */
  m0 = [await meta(page), await meta(pb)];
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow, run = A.run;
    run.result = null; run.act = 2; run.acts = run.acts.slice(0, 1); run.path = ['S', run.map.nodes[0]];
    run.P.p1.hp = 2; run.P.p2.hp = 2;
    run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' }; run.steps = [];
    A.render(); A.net.resync();
  });
  const inB = (await waitFn(page, () => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, 30000)) && (await waitFn(pb, () => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, 30000));
  check(`${TAG} 局域网：两端进战斗`, inB);
  for (let i = 0; i < 30; i++) {
    const ph = await page.evaluate(() => window.__ts.state().phase);
    if (ph === 'lost' || ph === 'won') break;
    await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }));
    await pb.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }));
    await page.waitForTimeout(1500);
  }
  check(`${TAG} 局域网：输了`, (await page.evaluate(() => window.__ts.state().phase)) === 'lost');
  for (const [p, who] of [[page, 'host'], [pb, 'client']]) {
    const vis = await waitFn(p, () => { const b = document.querySelector('[data-act="bendGo"]'); return b && b.offsetParent; }, null, 10000);
    await p.waitForFunction(() => !document.querySelector('[data-ts="runBattleEnd"]').getAnimations({ subtree: true }).some((a) => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(300);
    const dbg = await p.evaluate(() => { const b = document.querySelector('[data-act="bendGo"]'); if (!b) return null; const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const path = []; for (let n = t; n && n.nodeType === 1 && path.length < 6; n = n.parentElement) path.push((n.id ? '#' + n.id : '') + '.' + String(n.className || n.tagName).slice(0, 30)); return { r: [r.x, r.y, r.width, r.height].map(Math.round), top: path, n: document.querySelectorAll('[data-act="bendGo"]').length }; });
    await p.evaluate(() => { const A = window.__run.app; window.__dbg = { bd: 0, hide: 0, clicks: [] }; window.addEventListener('click', (e) => window.__dbg.clicks.push('cap:' + String(e.target.className).slice(0, 30)), true); document.querySelector('[data-ts="runBattleEnd"]').addEventListener('click', (e) => window.__dbg.clicks.push('panel:' + String(e.target.className).slice(0, 30)), true); window.addEventListener('mousedown', (e) => window.__dbg.clicks.push('down:' + String(e.target.className).slice(0, 30)), true); const bd = A.battleDone; A.battleDone = (...a) => { window.__dbg.bd++; return bd.apply(A, a); }; const hd = A.battle.hide; A.battle.hide = (...a) => { window.__dbg.hide++; return hd.apply(A.battle, a); }; });
    const hp = await clickSel(p, '[data-act="bendGo"]');
    await p.waitForTimeout(300);
    c0.log(who, 'after bendGo', JSON.stringify(await p.evaluate(() => { const A = window.__run.app; return { dbg: window.__dbg, step: A.run && A.run.step && A.run.step.t, netBattle: A.net.battle, waitEnd: A.net.waitEnd, role: A.net.role, panelHidden: document.querySelector('[data-ts="runBattleEnd"]').hidden, tsVis: document.getElementById('ts-stage').style.visibility, rnVis: document.getElementById('rn-stage').style.visibility, errs: window.__errors }; })));
    check(`${TAG} 局域网 ${who}：战败面板"查看结算"可见且点得到`, vis && !!hp, dbg);
    if (!hp) await p.evaluate(() => document.querySelector('[data-act="bendGo"]').click());
    await p.waitForTimeout(400);
    check(`${TAG} 局域网 ${who}：点完收起战斗、显示结算页`, await p.evaluate(() => getComputedStyle(document.getElementById('rn-stage')).visibility !== 'hidden' && !!document.querySelector('#rn-scr [data-ts="runResult"]')));
  }
  check(`${TAG} 局域网团灭：两端进结算`, (await waitScreen(page, 'result')) && (await waitScreen(pb, 'result')), [await scr(page), await scr(pb)]);
  await page.waitForTimeout(600);
  const m2 = [await meta(page), await meta(pb)];
  check(`${TAG} 局域网团灭：两端各自记一次`, m2.every((m, i) => m && m.runs === m0[i].runs + 1), m2.map((m) => m && [m.pts, m.runs]));
  await ends('局域网团灭', 'lan_lose');
  const hpz = await pb.evaluate(() => [window.__run.app.run.P.p1.hp, window.__run.app.run.P.p2.hp]);
  check(`${TAG} 局域网团灭：客户端生命 0`, hpz[0] === 0 && hpz[1] === 0, hpz);

  /* L3 结算 → 主菜单 → 重新建房 → 再开新局 */
  await clickSel(pb, '[data-act="toTitle"]');
  await clickSel(page, '[data-act="toTitle"]');
  check(`${TAG} 局域网：两端回主菜单`, (await waitScreen(page, 'title')) && (await waitScreen(pb, 'title')), [await scr(page), await scr(pb)]);
  await page.waitForTimeout(800);
  check(`${TAG} 局域网：回主菜单后不被拉回结算`, (await scr(page)) === 'title' && (await scr(pb)) === 'title', [await scr(page), await scr(pb)]);
  for (const [p, who] of [[page, 'host'], [pb, 'client']]) check(`${TAG} 局域网 ${who}：回主菜单后主页人物上台`, await waitFn(p, () => window.__homeLayout && window.__homeLayout.ready, null, 8000), await p.evaluate(() => window.__homeLayout && { ready: window.__homeLayout.ready }));
  await c.shot(`${TAG}_lan_title_host`); await shotB(`${TAG}_lan_title_client`);
  // 同一个房间再开一局：主机 新的旅程 → 局域网 · 建房（房间还在、2P 已加入）→ 进入选角色；客户端在主菜单自动进选角
  await clickSel(page, '[data-ts="runMenu"][data-k="new"]'); await waitScreen(page, 'mode');
  await clickSel(page, '[data-act="mode"][data-arg="host"]');
  check(`${TAG} 局域网：建房页显示原房间、2P 已加入`, (await waitScreen(page, 'lobbyHost')) && (await waitFn(page, () => /已加入/.test((document.querySelector('[data-ts="lanSeat2"]') || {}).textContent || ''), null, 4000)), await page.evaluate(() => (document.querySelector('[data-ts="runLobby"]') || {}).textContent));
  await c.shot(`${TAG}_lan_lobby_again`);
  await clickSel(page, '[data-act="lanToSelect"]');
  check(`${TAG} 局域网：两端进选角`, (await waitScreen(page, 'lanSelect')) && (await waitScreen(pb, 'lanSelect')), [await scr(page), await scr(pb)]);
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  await waitFn(pb, () => !!document.querySelector('.sl-card.is-by.ts-p1[data-ch="lutia"]'));
  await clickSel(pb, '[data-ts="runChar"][data-ch="gunner"]');
  await waitFn(page, () => !!document.querySelector('.sl-card.is-by.ts-p2[data-ch="gunner"]'));
  await clickSel(page, '.sl-go');
  check(`${TAG} 局域网：同房间再开一局`, (await waitFn(page, () => ['box', 'story'].includes(window.__run.screen()))) && (await waitFn(pb, () => ['box', 'story'].includes(window.__run.screen()))), [await scr(page), await scr(pb)]);
  /* L4 结算页上主机点"再来一局"→ 同一个房间进选角，客户端跟进；客户端的"再来一局"只提示 */
  await page.evaluate(() => { const A = window.__run.app, run = A.run; run.act = 4; run.lanes = null; run.mv = null; if (run.story) { run.story.seen = ['a1.open', 'a4.end', 'a4.bossPost']; run.story.ending = { end: 'home' }; } run.step = { t: 'worm' }; run.steps = []; A.render(); A.net.resync(); });
  await waitScreen(page, 'worm'); await waitScreen(pb, 'worm');
  await clickSel(page, '[data-act="wormGo"]'); await page.waitForTimeout(300); await clickSel(pb, '[data-act="wormGo"]');
  check(`${TAG} 局域网 L4：两端结算`, (await waitScreen(page, 'result')) && (await waitScreen(pb, 'result')), [await scr(page), await scr(pb)]);
  await page.waitForTimeout(500);
  await clickSel(pb, '[data-act="again"]'); await pb.waitForTimeout(300);
  const tb = await pb.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || '');
  check(`${TAG} 局域网 L4：客户端"再来一局"只提示、不动`, (await scr(pb)) === 'result' && /等主机/.test(tb), [await scr(pb), tb]);
  await clickSel(page, '[data-act="again"]');
  check(`${TAG} 局域网 L4：主机"再来一局"→ 两端进选角`, (await waitScreen(page, 'lanSelect', 5000)) && (await waitScreen(pb, 'lanSelect', 5000)), [await scr(page), await scr(pb)]);
  await c.shot(`${TAG}_lan_again_host`); await shotB(`${TAG}_lan_again_client`);
  await clickSel(pb, '[data-ts="runChar"][data-ch="lutia"]'); await pb.waitForTimeout(200);
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]'); await page.waitForTimeout(200);
  await clickSel(pb, '[data-ts="runChar"][data-ch="lutia"]');
  await waitFn(page, () => !!document.querySelector('.sl-card.is-by.ts-p2[data-ch="lutia"]'), null, 4000);
  await clickSel(page, '.sl-go');
  check(`${TAG} 局域网 L4：再开一局`, (await waitFn(page, () => ['box', 'story'].includes(window.__run.screen()))) && (await waitFn(pb, () => ['box', 'story'].includes(window.__run.screen()))), [await scr(page), await scr(pb)]);
  const nr = await pb.evaluate(() => { const r = window.__run.app.run; return r && { result: r.result, act: r.act, hp: r.P.p1.hp, ch: [r.P.p1.ch, r.P.p2.ch] }; });
  c0.log('L4 新局角色', JSON.stringify(nr));
  check(`${TAG} 局域网：再开新局干净`, nr && !nr.result && nr.act === 1 && nr.hp > 0, nr);
  await checkErrors(page, `${TAG} 局域网 host`);
  const eB = await pb.evaluate(() => window.__errors || []);
  check(`${TAG} 局域网 client __errors 为空`, !eB.length && !logsB.length, { eB, logsB });
  await ctxB.close();
}

export default async function (page, c) {
  c0 = c;
  if (process.env.MODE === 'lan') await lan(page, c);
  else await single(page, c);
  summary('tmp_result_audit ' + TAG);
}
