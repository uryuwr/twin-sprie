/* 新手教学 · 浏览器场景（新手教学岗 2026-11-21）
 * 运行（工程根目录，一个浏览器、约 2–3 分钟）：node tools/run.mjs tutorial      （可再跑 W=1600 H=900）
 * 自动化环境（navigator.webdriver）里提示缺省关；本场景用 ?tips=1 单独打开，并用全新的局外存档（新存档第一局）。
 * 走一遍：
 *   A 地图：开局总览 → 「推荐路线」提示；开始推进 → 「投票」提示；提示显示时真鼠标点节点照样进战斗（不挡点击）。
 *   B 第一场（每局第一战，首手固定引爆牌）：先讲星痕 → 引导"换到菲尔"（Tab）→ 引导高亮她的引爆牌 → 引爆后引导结束；
 *     之后逐条关掉，收集到引爆 / 回响 / 点名或横扫 / 伏星 / 同时出牌 / 亮牌等提示；node 侧用同一份 core 算贪心指令打赢。
 *   C 奖励：「赠予」→（星座徽章）→ 搭档送来一张 →「收到赠予」；商店：「代付」。
 *   D 首领（伊瑟阶段二）：node 侧 planBoss 规划到合体技解锁，回放 →「星位盘」「连星」「合体技」。
 *   B' 出牌顺序提示（只在教学关卡）：手牌上方"起手 / 收尾"标签、引导那张引爆牌外缘发亮 +"现在出最划算"；标签不压血条、不压卡面；首领战 / 之后的战斗里没有。
 *   E 星魂：热座第一次有人倒下 → 事件泵暂停（vm.busy 保持、事件数不动）+ 啾比对话框逐页讲；空格翻页、Esc 跳过 → 继续播；
 *     之后切到星魂 →「星魂之助」，切到搭档 →「唤醒」。
 * 每段都查：气泡不出舞台、高亮环套住目标、提示层不吃指针（elementFromPoint 落在目标上，不是气泡）、关闭钮命中区 ≥ 64、__errors 为空。 */
import * as core from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { check, warn, summary, watchConsole, checkErrors, idle, hitPoint, clickSel, park, waitCond } from './battle_lib.mjs';

const TAG = 'tutorial';
const tipSel = (id) => `[data-ts="tutor"][data-tip="${id}"]`;
const curTip = (page) => page.evaluate(() => { for (const l of document.querySelectorAll('[data-ts="tutor"]')) { const t = l.getAttribute('data-tip'); if (t) return t; } return null; });
const waitTip = (page, id, ms) => waitCond(page, (s) => !!document.querySelector(s), tipSel(id), ms || 8000);
const sleep = (page, ms) => page.waitForTimeout(ms);

/** 气泡体检：在舞台内、不压目标（放得下时）、层不吃指针、关闭钮可点且命中区 ≥ 64、目标中心点得到的是目标而不是气泡。 */
async function audit(page, id, anchorSel) {
  await page.waitForTimeout(800);   // 等出现动画（气泡上浮 t3、高亮环收拢 t4）播完再量
  const r = await page.evaluate(([id, sel]) => {
    const L = document.querySelector(`[data-ts="tutor"][data-tip="${id}"]`);
    if (!L) return { missing: true };
    const host = L.closest('#ts-stage') || L.closest('#rn-stage');
    const hr = host.getBoundingClientRect(), k = hr.width / 1600;
    const bub = L.querySelector('.tu-bub').getBoundingClientRect(), ring = L.querySelector('.tu-ring').getBoundingClientRect();
    const x = L.querySelector('[data-ts="tutorClose"]'), xr = x.getBoundingClientRect(), xa = getComputedStyle(x, '::after');
    const inside = bub.left >= hr.left - 1 && bub.top >= hr.top - 1 && bub.right <= hr.right + 1 && bub.bottom <= hr.bottom + 1;
    const ov = !(bub.right <= ring.left || bub.left >= ring.right || bub.bottom <= ring.top || bub.top >= ring.bottom);
    let hitOk = null;
    if (sel) {
      const a = document.querySelector(sel);
      if (a) { const ar = a.getBoundingClientRect(); const t = document.elementFromPoint(ar.left + ar.width / 2, ar.top + ar.height / 2); hitOk = !!t && !L.contains(t); }
    }
    const xHit = Math.min(parseFloat(xa.width) || 0, parseFloat(xa.height) || 0);
    const pe = getComputedStyle(L).pointerEvents, bpe = getComputedStyle(L.querySelector('.tu-bub')).pointerEvents;
    return { inside, ov, hitOk, xHit, pe, bpe, text: L.querySelector('.tu-t').textContent, k, xVis: xr.width > 0 };
  }, [id, anchorSel || null]);
  if (r.missing) return check(`${TAG} 气泡在：${id}`, false, r);
  check(`${TAG} ${id} 气泡在舞台内`, r.inside, r);
  check(`${TAG} ${id} 气泡不压高亮的目标`, !r.ov, r);
  check(`${TAG} ${id} 提示层不吃指针（只有关闭钮吃）`, r.pe === 'none' && r.bpe === 'none', { pe: r.pe, bpe: r.bpe });
  check(`${TAG} ${id} 关闭钮命中区 ≥ 64`, r.xVis && r.xHit >= 64, r.xHit);
  check(`${TAG} ${id} 文案无键名 / 占位`, !!r.text && !/[{}]/.test(r.text) && !/[A-Za-z]{3,}/.test(r.text.replace(/Tab/g, '')), r.text);
  if (anchorSel) check(`${TAG} ${id} 目标中心点得到目标（提示不挡点击）`, r.hitOk === true, r);
  return true;
}
async function closeTip(page) {
  const p = await clickSel(page, '[data-ts="tutor"][data-tip] [data-ts="tutorClose"]');
  return !!p;
}
/** 关掉当前提示，再等下一条（最多 n 条），收集 id。 */
async function drain(page, n, seen) {
  for (let i = 0; i < n; i++) {
    const t = await curTip(page);
    if (t) { seen.add(t); await closeTip(page); }
    await sleep(page, 950);
    if (!(await curTip(page))) { await sleep(page, 400); if (!(await curTip(page))) break; }
  }
  return seen;
}
async function replay(page, cmds) {
  return page.evaluate(async (cmds) => {
    for (let i = 0; i < cmds.length; i++) {
      const r = window.__ts.dispatch(cmds[i]);
      await window.__ts.idle();
      if (!r || r.ok === false) return { i, cmd: cmds[i], r };
    }
    return null;
  }, cmds);
}

/** node 侧贪心：能打的攻击打第一个活着的敌人（优先有搭档星痕的），技能 / 伏星给自己，打不动就结束回合。 */
function greedyWin(cfg, log, max = 500) {
  const { state: S } = core.createBattle(JSON.parse(JSON.stringify(cfg)));
  for (const c of log) core.apply(S, c);
  const out = [], sel = core.selectors;
  const tryC = (c) => { const r = core.apply(S, c); if (r.ok) out.push(c); return r.ok; };
  while (S.phase === 'player' && out.length < max) {
    let did = false;
    for (const pid of ['p1', 'p2']) {
      const p = S.players[pid];
      if (p.down || p.ready) continue;
      if (p.pickDiscard && p.hand.length) { if (tryC({ type: 'discard', pid, uid: p.hand[0].uid })) { did = true; break; } }
      for (const c of p.hand.slice()) {
        if (!sel.canPlay(S, pid, c.uid).ok) continue;
        const t = sel.cardTargets(S, pid, c.uid);
        let cmd = null;
        if (t.kind === 'trapOwner') { if (t.refs.length) cmd = { type: 'setTrap', pid, uid: c.uid, owner: t.refs.includes(pid) ? pid : t.refs[0] }; }
        else if (t.kind === 'enemy') { const q = pid === 'p1' ? 'p2' : 'p1'; const m = t.refs.find((r) => { const e = S.enemies.find((x) => x.id === r); return e && e.marks[q] > 0; }); cmd = { type: 'playCard', pid, uid: c.uid, target: m || t.refs[0] }; }
        else if (t.kind === 'player') cmd = { type: 'playCard', pid, uid: c.uid, target: t.refs.includes(pid) ? pid : t.refs[0] };
        else cmd = { type: 'playCard', pid, uid: c.uid, target: null };
        if (cmd && cmd.target !== undefined && tryC(cmd)) { did = true; break; }
      }
      if (did) break;
    }
    if (!did) for (const pid of ['p1', 'p2']) if (S.phase === 'player' && !S.players[pid].ready && !S.players[pid].down) tryC({ type: 'endTurn', pid });
  }
  return { cmds: out, phase: S.phase };
}

/** node 侧：1P 什么都不打（护星都盖给 1P），2P 只打防御，直到 1P 倒下、2P 还站着（同 battle_soul 的 planSoul）。 */
function planSoul(cfg) {
  const { state: S } = core.createBattle(JSON.parse(JSON.stringify(cfg)));
  const cmds = [];
  let fatal = -1;
  const tryC = (c) => { const r = core.apply(S, c); if (r.ok) { cmds.push(c); if (fatal < 0 && S.players.p1.down) fatal = cmds.length - 1; } return r.ok; };
  for (let t = 0; t < 40 && S.phase === 'player' && fatal < 0; t++) {
    for (const c of S.players.p2.hand.slice()) {
      const d = core.CARDS[c.id];
      if (d && d.type === 'trap' && !S.players.p1.down) tryC({ type: 'setTrap', pid: 'p2', uid: c.uid, owner: 'p2' });
      else if (c.id === 'defend') tryC({ type: 'playCard', pid: 'p2', uid: c.uid, target: null });
    }
    for (const pid of ['p1', 'p2']) if (fatal < 0 && S.phase === 'player' && !S.players[pid].ready) tryC({ type: 'endTurn', pid });
  }
  return { cmds, fatal, ok: fatal >= 0 && !S.players.p2.down };
}

export default async function (page, c) {
  const con = watchConsole(page);
  // 全新局外存档 + ?tips=1（测试环境缺省关）
  const u = new URL(page.url());
  await page.goto(u.origin + u.pathname + '?tips=1');
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const env = await page.evaluate(() => ({ wd: !!navigator.webdriver, on: window.__tutor.store.tipsOn(), seen: window.__tutor.store.seenCount() }));
  check(`${TAG} 自动化环境 + ?tips=1 → 提示开、新存档没弹过任何提示`, env.wd && env.on && env.seen === 0, env);

  /* ===== A 地图 ===== */
  await page.evaluate(() => { const R = window.__run, run = R.flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single'); run.steps = []; run.step = null; R.app.startRun(run); });
  let ok = await waitTip(page, 'r.plan', 6000);
  check(`${TAG} 开局星图总览：推荐路线提示`, ok, await curTip(page));
  if (ok) { await audit(page, 'r.plan', '.sm-chips .sm-chip'); await c.shot('map_plan'); }
  await clickSel(page, '[data-ts="mapGo"]');
  ok = await waitTip(page, 'r.voteSolo', 6000);
  check(`${TAG} 推进视图：投票提示（单人双控）`, ok, await curTip(page));
  if (ok) { await audit(page, 'r.voteSolo', '.sn.is-reach .hit'); await c.shot('map_vote'); }
  // 提示显示时真鼠标点节点 → 照常出发进战斗
  await clickSel(page, '.sn.is-reach .hit');
  ok = await page.waitForFunction(() => window.__run.screen() === 'battle' && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).then(() => true, () => false);
  check(`${TAG} 提示不挡点击：点节点照常进第一场战斗`, ok, await page.evaluate(() => window.__run.screen()));
  await checkErrors(page, `${TAG} 地图`);

  /* ===== B 第一场：引导 ===== */
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  const cfg = await page.evaluate(() => window.__ts.config());
  check(`${TAG} 每局第一战带 firstHand（引导的前提）`, !!(cfg && cfg.firstHand), cfg && cfg.firstHand);
  ok = await waitTip(page, 'b.mark', 6000);
  check(`${TAG} 第一场：先讲星痕`, ok, await page.evaluate(() => window.__tutor.battle()));
  if (ok) { await audit(page, 'b.mark'); await park(page); await c.shot('b_mark'); await closeTip(page); }
  ok = await waitTip(page, 'b.guide.switch', 5000);
  check(`${TAG} 引导：换到菲尔（切换页签高亮）`, ok, await page.evaluate(() => window.__tutor.battle()));
  if (ok) { await audit(page, 'b.guide.switch', '[data-ts="switch"][data-pid="p2"]'); await c.shot('b_guide_switch'); }
  await page.keyboard.press('Tab');
  await idle(page);
  ok = await waitTip(page, 'b.guide.det', 5000);
  const gt = await page.evaluate(() => window.__tutor.battle());
  check(`${TAG} 引导：高亮菲尔的引爆牌`, ok && gt.at && gt.at.kind === 'card', gt);
  if (ok && gt.at) {
    const cs = `[data-ts="card"][data-uid="${gt.at.ref}"]`;
    const inRing = await page.evaluate((cs) => { const a = document.querySelector(cs), r = document.querySelector('[data-ts="tutor"][data-tip] .tu-ring'); if (!a || !r) return null; const A = a.getBoundingClientRect(), R = r.getBoundingClientRect(); return A.left >= R.left - 2 && A.top >= R.top - 2 && A.right <= R.right + 2 && A.bottom <= R.bottom + 2; }, cs);
    check(`${TAG} 高亮环套住那张牌`, inRing === true, inRing);
    await park(page);
    await sleep(page, 500);
    const oh = await page.evaluate((uid) => {
      const tags = [...document.querySelectorAll('[data-ts="orderTag"]')].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0);
      const R = (e) => e.getBoundingClientRect();
      const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
      const hps = [...document.querySelectorAll('[data-ts="hp"]')].map(R).filter((r) => r.width > 0);
      const k = document.getElementById('ts-stage').getBoundingClientRect().width / 1600;
      let onHp = 0, intoFace = 0;
      for (const t of tags) {
        const tr = R(t);
        if (hps.some((h) => hit(tr, h))) onHp++;
        const card = document.querySelector(`[data-ts="card"][data-uid="${t.getAttribute('data-uid')}"]`);
        if (card && tr.bottom > R(card).top + 6 * k) intoFace++;
      }
      const g = document.querySelector(`[data-ts="orderGlow"][data-uid="${uid}"]`), gt = document.querySelector(`[data-ts="orderTag"][data-uid="${uid}"]`);
      return { n: tags.length, texts: tags.map((t) => t.textContent), onHp, intoFace, glow: !!g && !g.hidden && g.getBoundingClientRect().width > 0, glowText: gt ? gt.textContent : null, pe: tags.length ? getComputedStyle(tags[0]).pointerEvents : null };
    }, gt.at.ref);
    check(`${TAG} 教学关卡：手牌上有出牌顺序标签（起手 / 收尾）`, oh.n >= 2 && oh.texts.some((t) => t === '起手' || t === '收尾'), oh);
    check(`${TAG} 引导的引爆牌：外缘发亮 +"现在出最划算"（规则预览里有搭档星痕加成）`, oh.glow && oh.glowText === '现在出最划算', oh);
    check(`${TAG} 出牌顺序标签不压血条、只压卡牌口沿（不进卡面禁区）`, oh.onHp === 0 && oh.intoFace === 0, oh);
    check(`${TAG} 出牌顺序标签不吃指针`, oh.pe === 'none', oh.pe);
    await c.shot('b_guide_det');
    const r = await page.evaluate((a) => window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: a.ref, target: a.target }), gt.at);
    check(`${TAG} 按引导出牌被规则接受（引导不改规则）`, r && r.ok !== false, r);
    await idle(page);
  }
  const g2 = await page.evaluate(() => ({ t: window.__tutor.battle(), seen: window.__tutor.store.seen('b.guide') }));
  check(`${TAG} 第一次引爆 → 引导结束并记下`, g2.t.guide === false && g2.seen, g2);
  const seen = new Set();
  await drain(page, 6, seen);
  // 第 2 回合：两人结束回合 → 敌方回合 → 新回合（同时出牌 / 亮牌 / 意图）
  await page.evaluate(async () => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); await window.__ts.idle(); window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); await window.__ts.idle(); });
  await idle(page);
  await drain(page, 6, seen);
  const shownB = await page.evaluate(() => window.__tutor.battle().shown);
  for (const s of shownB) seen.add(s);
  check(`${TAG} 第一场讲到了引爆 / 回响`, seen.has('b.det') && seen.has('b.echo'), [...seen]);
  check(`${TAG} 第一场讲到了意图（点名 / 横扫 / 凝视：？至少一种）`, ['b.gaze', 'b.sweep', 'b.unknown'].some((k) => seen.has(k)), [...seen]);
  check(`${TAG} 第一场讲到了伏星 / 同时出牌 / 亮牌`, seen.has('b.trap') && seen.has('b.prep') && seen.has('b.reveal'), [...seen]);
  check(`${TAG} 第一场讲了一句出牌顺序标签`, seen.has('b.order'), [...seen]);
  await park(page); await sleep(page, 600);   // 悬停收起后标签在 t3 后重摆（一次性计时器）
  const oh2 = await page.evaluate(() => ({ n: [...document.querySelectorAll('[data-ts="orderTag"]')].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0).length, t: window.__tutor.battle().tutorBattle }));
  check(`${TAG} 引导结束后（第 2 回合）出牌顺序提示仍在、看得见（整场教学关卡有效）`, oh2.t === true && oh2.n > 0, oh2);
  await c.shot('b_order_turn2');
  const tipsShown = await page.evaluate(() => window.__tutor.store.seenCount());
  check(`${TAG} 弹过的提示都记进局外存档`, tipsShown >= seen.size, { tipsShown, seen: seen.size });
  // 打赢（node 侧同一份 core 的贪心指令）
  const log = await page.evaluate(() => window.__ts.log());
  const G = greedyWin(cfg, log);
  const bad = await replay(page, G.cmds);
  check(`${TAG} 打完第一场的指令全部被接受`, !bad, bad);
  await idle(page);
  const won = await page.evaluate(() => window.__ts.state().phase);
  if (won !== 'won') warn(`${TAG} 贪心没打赢第一场（${won}），奖励段改用跳转`);
  await checkErrors(page, `${TAG} 第一场`);

  /* ===== C 奖励 / 商店 ===== */
  if (won === 'won') {
    await waitCond(page, () => { const b = document.querySelector('[data-act="bendGo"]'); return !!b && b.offsetParent !== null; }, null, 8000);
    await clickSel(page, '[data-act="bendGo"]');
  } else {
    await page.evaluate(() => { const R = window.__run, run = R.flow.newRun(8, { p1: 'lutia', p2: 'gunner' }, 'single'); run.steps = []; run.step = null; R.app.startRun(run); R.flow.battleWon(run, { won: true, hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 3 }, R.app); R.app.render(); });
  }
  ok = await page.waitForFunction(() => window.__run.screen() === 'reward', null, { timeout: 10000 }).then(() => true, () => false);
  check(`${TAG} 进奖励`, ok, await page.evaluate(() => window.__run.screen()));
  ok = await waitTip(page, 'r.gift', 6000);
  check(`${TAG} 奖励：赠予提示`, ok, await curTip(page));
  if (ok) { await audit(page, 'r.gift', '[data-ts="rewardCol"][data-pid="p1"] [data-ts="rewardSlot"] .rn-slot-c'); await c.shot('reward_gift'); await closeTip(page); }
  await sleep(page, 1000);
  if ((await curTip(page)) === 'r.cst') { await audit(page, 'r.cst', '[data-ts="cstChip"]'); await c.shot('reward_cst'); await closeTip(page); }
  // 菲尔送给露缇亚一张 → 露缇亚栏出现第 4 格 →「收到赠予」
  await page.evaluate(() => window.__run.app.cmd({ t: 'rgift', pid: 'p2', who: 'p2', i: 0 }));
  ok = await waitTip(page, 'r.giftRecv', 6000);
  check(`${TAG} 奖励：收到赠予提示`, ok, await curTip(page));
  if (ok) { await audit(page, 'r.giftRecv'); await c.shot('reward_recv'); }
  // 商店
  await page.evaluate(() => {
    const R = window.__run, A = R.app, run = R.flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; run.P.p1.gold = 400; run.P.p2.gold = 400;
    const k = run.map.nodes.find((n) => run.map.type[n] === 'S');
    A.startRun(run); if (k) { R.flow.enterNode(run, k, A); A.render(); }
  });
  ok = await waitTip(page, 'r.shop', 6000);
  check(`${TAG} 商店：代付提示`, ok, { screen: await page.evaluate(() => window.__run.screen()), tip: await curTip(page) });
  if (ok) { await audit(page, 'r.shop'); await c.shot('shop'); }
  // 设置里的开 / 关 / 重置
  await page.evaluate(() => { window.__run.app.ov = { t: 'set', tab: 'ctl' }; window.__run.app.renderOv(); });
  const setRow = await page.evaluate(() => { const ov = document.querySelector('[data-ts="runSettings"]'); return ov ? { txt: ov.textContent.includes('新手提示'), reset: !!ov.querySelector('[data-act="tipsReset"]'), seg: !!ov.querySelector('[data-arg="tips:关"]') } : null; });
  check(`${TAG} 设置"操作"页有新手提示：开 / 关 / 重置`, setRow && setRow.txt && setRow.reset && setRow.seg, setRow);
  await c.shot('settings');
  await page.evaluate(() => { window.__run.app.ov = null; window.__run.app.renderOv(); });
  await checkErrors(page, `${TAG} 奖励与商店`);

  /* ===== D 首领星位盘 ===== */
  await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 1 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'B1', null, { timeout: 30000 });
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  const cfg0 = await page.evaluate(() => window.__ts.config());
  let seed = 5;
  for (let s = 5; s < 60; s++) { const q = planBoss(Object.assign({}, cfg0, { seed: s, hp: { p1: 400, p2: 400 } }), { until: 'unlock' }); if (q.at.open > 0 && q.at.unlock > q.at.open) { seed = s; break; } }
  await page.evaluate((seed) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed }), seed);
  await idle(page);
  const P = planBoss(await page.evaluate(() => window.__ts.config()), { until: 'unlock' });
  check(`${TAG} node 侧规划到合体技解锁`, P.at.open > 0 && P.at.unlock > P.at.open, P.at);
  const bossSeen = new Set();
  const cut = [P.at.open, P.at.unlock];
  let from = 0;
  for (const upto of cut) {
    const b = await replay(page, P.cmds.slice(from, upto));
    check(`${TAG} 回放首领指令 ${from}–${upto}`, !b, b);
    from = upto;
    await idle(page);
    await sleep(page, 300);
    await drain(page, 4, bossSeen);
  }
  for (const s of await page.evaluate(() => window.__tutor.battle().shown)) bossSeen.add(s);
  const ohBoss = await page.evaluate(() => ({ n: document.querySelectorAll('[data-ts="orderTag"]').length, t: window.__tutor.battle().tutorBattle }));
  check(`${TAG} 教学关卡之后（首领战）：没有出牌顺序提示`, ohBoss.n === 0 && ohBoss.t === false, ohBoss);
  check(`${TAG} 首领：星位盘 / 连星 / 合体技都讲到`, bossSeen.has('b.const') && bossSeen.has('b.link') && bossSeen.has('b.combo'), [...bossSeen]);
  // 合体技说明（局内查看岗 2026-11-21，制作人 #16）：悬停盘名 = 三步图示 + 星位盘 / 合体技两条短说明；按钮下一句写具体伤害
  {
    await page.evaluate(() => { for (const b of document.querySelectorAll('[data-ts="tutor"] [data-ts="tutorClose"]')) b.click(); });   // 先收掉还开着的提示气泡（它会盖住盘名）
    const hp = await hitPoint(page, '[data-ts="constPanel"] .ts-const-head');
    if (hp) { await page.mouse.move(hp.x, hp.y, { steps: 3 }); await sleep(page, 300); }
    const tip = await page.evaluate(() => { const t = document.querySelector('.ts-hud-tip'); const sub = document.querySelector('[data-ts="constPanel"] .ts-const-sub'); return { on: !!t && getComputedStyle(t).display !== 'none', svg: !!(t && t.querySelector('.ts-const-help')), text: t ? t.textContent : '', sub: sub ? sub.textContent : '' }; });
    check(`${TAG} 星位盘：悬停盘名 = 三步图示 + 星位盘 / 合体技说明（不再出现"星座盘"）`, !!hp && tip.on && tip.svg && /星位盘/.test(tip.text) && /合体技/.test(tip.text) && !/星座盘|星座技/.test(tip.text), tip);
    check(`${TAG} 合体技按钮下：写具体伤害`, /伤害 \d+/.test(tip.sub), tip.sub);
    await c.shot('const_tip');
    await page.mouse.move(2, 2);
  }
  await checkErrors(page, `${TAG} 首领`);

  /* ===== E 星魂（热座：暂停 + 对话框） ===== */
  await page.evaluate(() => window.__run.quickBattle('H2', { seed: 2 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'H2', null, { timeout: 30000 });
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  const base = await page.evaluate(() => window.__ts.config());
  let SP = null, sseed = 1;
  for (let s = 1; s < 80 && !SP; s++) { const q = planSoul(Object.assign({}, base, { seed: s, hp: { p1: 14, p2: 75 } })); if (q.ok) { SP = q; sseed = s; } }
  check(`${TAG} node 侧找到"1P 倒下、2P 还站着"的局面`, !!SP, sseed);
  if (SP) {
    await page.evaluate((s) => window.__ts.restart({ seed: s, hp: { p1: 14, p2: 75 } }), sseed);
    await idle(page);
    const again = planSoul(await page.evaluate(() => window.__ts.config()));
    check(`${TAG} 浏览器配置下规划一致`, again.ok && again.cmds.length === SP.cmds.length, { a: again.cmds.length, b: SP.cmds.length });
    const b = await replay(page, again.cmds.slice(0, again.fatal));
    check(`${TAG} 倒下之前的指令全部被接受`, !b, b);
    await page.evaluate(() => window.__ts.speed(1));
    await page.evaluate((cmd) => { window.__ts.dispatch(cmd); }, again.cmds[again.fatal]);
    ok = await waitCond(page, () => !!document.querySelector('[data-ts="tutorDialog"], .st-dlg-layer'), null, 20000);
    check(`${TAG} 第一次倒下：啾比对话框出现`, ok);
    if (ok) {
      await sleep(page, 600);
      const p0 = await page.evaluate(() => ({ busy: window.__ts.vm().busy, n: window.__ts.events().length, shown: JSON.stringify(window.__ts.shown().players.p2.hp) + window.__ts.shown().phase }));
      await sleep(page, 1500);
      const p1 = await page.evaluate(() => ({ busy: window.__ts.vm().busy, shown: JSON.stringify(window.__ts.shown().players.p2.hp) + window.__ts.shown().phase, soul: window.__tutor.battle().soul, down: window.__ts.shown().players.p1.down }));
      check(`${TAG} 讲解期间事件泵暂停（busy 保持、呈现状态不动）`, p0.busy && p1.busy && p0.shown === p1.shown && p1.soul, { p0, p1 });
      check(`${TAG} 讲解时 1P 已是星魂`, p1.down === true, p1);
      await c.shot('soul_dialog');
      const t0 = await page.evaluate(() => (document.querySelector('[data-ts="tutorDialog"], .st-dlg-layer') || {}).textContent || '');
      await page.keyboard.press('Space');
      await sleep(page, 700);
      await page.keyboard.press('Space');
      await sleep(page, 400);
      const t1 = await page.evaluate(() => (document.querySelector('[data-ts="tutorDialog"], .st-dlg-layer') || {}).textContent || '');
      check(`${TAG} 空格翻页`, t1 !== t0 && /星魂之助|唤醒|复活/.test(t1), { t0: t0.slice(0, 40), t1: t1.slice(0, 60) });
      await c.shot('soul_dialog_p2');
      await page.keyboard.press('Escape');
      ok = await waitCond(page, () => !document.querySelector('[data-ts="tutorDialog"], .st-dlg-layer'), null, 4000);
      check(`${TAG} Esc 跳过：对话框撤掉`, ok);
      const fin = await idle(page, 30000);
      const after = await page.evaluate(() => ({ busy: window.__ts.vm().busy, seen: window.__tutor.store.seen('b.soul'), soul: window.__tutor.battle().soul, phase: window.__ts.state().phase }));
      check(`${TAG} 讲完继续播（泵恢复、记下只讲一次）`, fin && !after.busy && after.seen && !after.soul, after);
      // 星魂之助：切到星魂（1P）
      if (after.phase === 'player') {
        await page.evaluate(() => window.__ts.switchTo('p1'));
        await idle(page);
        ok = await waitTip(page, 'b.soulAid', 5000);
        check(`${TAG} 切到星魂：星魂之助提示`, ok, await page.evaluate(() => window.__tutor.battle()));
        if (ok) { await audit(page, 'b.soulAid', '[data-ts="soulOpt"]'); await park(page); await c.shot('soul_aid'); await closeTip(page); }
        await page.evaluate(() => window.__ts.switchTo('p2'));
        await idle(page);
        ok = await waitTip(page, 'b.revive', 5000);
        check(`${TAG} 切到搭档：唤醒提示`, ok, await page.evaluate(() => window.__tutor.battle()));
        if (ok) { await audit(page, 'b.revive', '[data-ts="revive"]'); await park(page); await c.shot('soul_revive'); }
      } else warn(`${TAG} 倒下后战斗已结束（${after.phase}），跳过星魂之助 / 唤醒`);
    }
  }
  await checkErrors(page, `${TAG} 星魂`);
  // 关掉后不再弹：设置关 → 新战斗里什么都不弹
  await page.evaluate(() => window.__tutor.store.resetTips());
  await page.evaluate(() => { window.__tutor.store.setTipsMode(false); });
  const u2 = new URL(page.url());
  await page.goto(u2.origin + u2.pathname);   // 去掉 ?tips=1：设置关 + 测试环境 → 关
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => window.__run.quickBattle('E1', { seed: 4 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 });
  await idle(page);
  await sleep(page, 1200);
  check(`${TAG} 提示关：第一场什么都不弹（也不引导）`, !(await curTip(page)) && !(await page.evaluate(() => window.__tutor.battle().guide)), await page.evaluate(() => window.__tutor.battle()));
  await checkErrors(page, `${TAG} 收尾`);
  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  check(`${TAG} 没有节拍兜底超时（星魂讲解的暂停不走节拍兜底）`, con.beat.length === 0, con.beat.slice(0, 3));
  summary(TAG);
}
