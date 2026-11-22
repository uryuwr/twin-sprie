/* 战斗原型 v1 · 修复第 1 轮的界面改动回归（测试岗第 2 轮 2026-11-20）
 * 运行：node tools/run.mjs battle_r2
 * 覆盖（编号 = 修复说明里的条目）：
 *   A #17 "将受 N" = selectors.incoming − 当前格挡（两名玩家；≤ 0 时灰显）
 *   B #12 / #10 悬停意图牌：浮窗"敌人名 · 招式名"、不发 HOVER（vm.hover 不变）、其它敌人的凝视线压暗；移开后恢复
 *   C #12 / #10 悬停敌人：名字出现、其它凝视线压暗；被动小标 = selectors.passives
 *   D #11 Tab 热座切换："操作：XX"提示出现，且不被手牌盖住（elementFromPoint）
 *   E #14 演出期间连点：打 A → 打 B → 按 E，排队期间 vm.queued 有值、牌压暗（data-pending），日志顺序 A → B → 结束回合
 *   F #18 伏星立牌剩余回合点 data-left = selectors.trapView().left
 *   G #20 已准备后点牌 → 提示"已准备（按 E 取消）"
 *   H #19 / #15 敌方回合：同时显示的跳字互不重叠；"？"揭晓时问号圈（.ts-stg-qg）出现并移动
 *   I #20 "换种子重开"要点两下：第一下只变"确认重开？"、2.5 秒后复原；两下才换种子
 *   J #2 引爆致死：回响事件带 lethal，星光连线只亮一次（对照：不致死的引爆亮两次）
 */
import * as core from '../../src/core/index.js';
import {
  check, warn, summary, watchConsole, checkErrors, open, idle, state, vmOf, events, evCount, send, rectOf, visible,
  hitPoint, hoverSel, clickSel, park, cardSel, hitSel, trapSel, uidOf, overlap, worldPoint, worldRect, worldItems,
} from './battle_lib.mjs';

const decks = () => ({ p1: core.STARTER_DECK.p1.slice(), p2: core.STARTER_DECK.p2.slice() });

/** 在 node 侧用同一份 core 找一条"引爆致死"的指令序列（结果确定）：p2 / p1 的定位射击只在能致死引爆时出。 */
function planLethal(enc, seed) {
  const S = core.createBattle({ seed, enc, decks: decks() }).state;
  const cmds = [];
  for (let step = 0; step < 400 && S.phase === 'player'; step++) {
    let acted = false;
    for (const pid of ['p1', 'p2']) {
      const P = S.players[pid];
      if (P.down || P.ready) continue;
      const alive = S.enemies.filter((e) => e.alive).sort((a, b) => a.hp - b.hp);
      for (const h of P.hand) {
        const cands = [];
        if (h.id === 'pinShot') { for (const e of alive) if ((e.marks[pid === 'p1' ? 'p2' : 'p1'] | 0) > 0) cands.push({ uid: h.uid, target: e.id, pin: true }); }
        else if (h.id === 'starMark' || h.id === 'strike') { for (const e of alive) cands.push({ uid: h.uid, target: e.id }); }
        else if (h.id === 'defend') cands.push({ uid: h.uid, target: null });
        for (const c of cands) {
          const cmd = { type: 'playCard', pid, uid: c.uid, target: c.target };
          const T = core.clone(S);
          const r = core.apply(T, cmd);
          if (!r.ok) continue;
          const lethal = r.events.some((e) => e.type === 'mark' && e.cause === 'echo' && e.lethal);
          if (c.pin && !lethal) continue;
          core.apply(S, cmd); cmds.push(cmd);
          if (lethal) return cmds;
          acted = true; break;
        }
        if (acted) break;
      }
      if (acted) break;
    }
    if (!acted) for (const pid of ['p1', 'p2']) if (!S.players[pid].ready && !S.players[pid].down) { const c = { type: 'endTurn', pid }; if (core.apply(S, c).ok) cmds.push(c); }
  }
  return null;
}

/** 开始记录 [data-ts=link] 上出现过的动画（每个 Animation 对象算一次"亮"）。 */
const linkWatchStart = (page) => page.evaluate(() => {
  const W = (window.__lw = { seen: new Set(), n: 0, id: 0 });
  const g = document.querySelector('[data-ts="link"]');
  const tick = () => { if (!g) return; for (const a of g.getAnimations()) if (!W.seen.has(a)) { W.seen.add(a); W.n++; } };
  tick();
  W.id = setInterval(tick, 10);
});
const linkWatchStop = (page) => page.evaluate(() => { const W = window.__lw; clearInterval(W.id); return W.n; });

/** 页面里任何显示中的叶子元素含有这段文字。 */
const textShown = (page, txt) => page.evaluate((txt) => [...document.querySelectorAll('#app *')].some((e) => {
  if (e.childElementCount !== 0 || !e.textContent.includes(txt)) return false;
  for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; }
  return e.getBoundingClientRect().width > 0;
}), txt);

export default async function (page, c) {
  const con = watchConsole(page);
  await open(page, 'enc=H1&seed=2&speed=1');
  await park(page);
  let S = await state(page);

  /* ---------------- A 将受 N ---------------- */
  const incDom = await page.evaluate(() => {
    const o = {};
    for (const u of document.querySelectorAll('.ts-hud-unit.is-player')) {
      const i = u.querySelector('.ts-hud-inc');
      const shown = i && getComputedStyle(i).display !== 'none' && i.getBoundingClientRect().width > 0;
      o[u.getAttribute('data-ref')] = { txt: shown ? i.textContent.trim() : null, zero: i && i.hasAttribute('data-zero') };
    }
    return o;
  });
  for (const pid of ['p1', 'p2']) {
    const block = S.players[pid].block;
    const lo = Math.max(0, core.selectors.incoming(S, pid, false) - block);
    const hi = Math.max(0, core.selectors.incoming(S, pid) - block);
    const want = lo === hi ? String(lo) : lo + '–' + hi;
    const got = incDom[pid] && incDom[pid].txt;
    check(`A ${pid} 将受 ${want}（取决于「？」点名）`, lo < hi && got === '将受 ' + want, { dom: incDom[pid], lo, hi, block });
  }

  /* ---------------- B 悬停意图牌 ---------------- */
  const e1 = S.enemies[0];
  const hov0 = (await vmOf(page)).hover;
  // 意图牌：世界层在画时按渲染器命中测试悬停（DOM 只剩不可见代理）；不在画时 DOM
  { const ip = await worldPoint(page, 'intent', e1.id); check(`B 意图牌 ${e1.id} 找得到落点（${ip && ip.via}）`, !!ip, ip); if (ip) await page.mouse.move(ip.x, ip.y, { steps: 6 }); }
  await page.waitForTimeout(260);
  const tipB = await page.evaluate(() => {
    const t = document.querySelector('.ts-hud-tip');
    if (!t || getComputedStyle(t).display === 'none' || getComputedStyle(t).visibility === 'hidden' || Number(getComputedStyle(t).opacity) === 0) return null;
    const r = t.getBoundingClientRect();
    return { txt: t.textContent.trim().slice(0, 80), x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const dimB = await page.evaluate(() => [...document.querySelectorAll('[data-ts="gaze"]')].map((g) => g.getAttribute('data-ref') + (g.hasAttribute('data-dim') ? ':dim' : '')));
  const vB = await vmOf(page);
  check(`B 悬停 ${e1.id} 意图牌 → 浮窗含"${e1.name} · ${e1.intent.label}"`, tipB && tipB.txt.includes(e1.name) && tipB.txt.includes(e1.intent.label), tipB);
  check('B 悬停意图牌不发 HOVER（vm.hover 不变）', vB.hover === hov0, { before: hov0, after: vB.hover });
  check(`B 悬停意图牌 → 其它敌人的凝视线压暗、${e1.id} 的不压`, dimB.includes(e1.id) && dimB.filter((x) => x.endsWith(':dim')).length === S.enemies.filter((e) => e.alive).length - 1, dimB);
  const tipRect = tipB, itR = await worldRect(page, 'intent', e1.id);
  check('B 意图浮窗不压住意图牌本身', tipRect && !overlap(tipRect, itR), { tip: tipRect, intent: itR });
  await c.shot('01_intent_tip');
  await park(page);
  await page.waitForTimeout(200);
  const dimB2 = await page.evaluate(() => document.querySelectorAll('[data-ts="gaze"][data-dim]').length);
  const tipB2 = await page.evaluate(() => { const t = document.querySelector('.ts-hud-tip'); return !!t && getComputedStyle(t).display !== 'none' && getComputedStyle(t).visibility !== 'hidden' && Number(getComputedStyle(t).opacity) > 0; });
  check('B 移开后浮窗收起、凝视线恢复', !tipB2 && dimB2 === 0, { tip: tipB2, dim: dimB2 });

  /* ---------------- C 悬停敌人：名字、压暗；被动小标 ---------------- */
  const e2 = S.enemies[1];
  await hoverSel(page, hitSel(e2.id));
  await page.waitForTimeout(150);
  // 敌人名字（2026-11-22 起常驻在头顶，世界层 ename / 低画质 DOM [data-ts=ename]；战斗视觉岗）：悬停时照常在、内容对、不压血条
  const nameOf = (id) => page.evaluate((id) => {
    const wd = window.__tsStage && window.__tsStage.world;
    if (wd && wd.active()) { const o = wd.debugList().find((x) => x.type === 'ename' && x.ref === id && x.visible); const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600; return o ? { shown: true, txt: o.text, rect: { x: st.x + o.x * k, y: st.y + o.y * k, w: o.w * k, h: o.h * k } } : null; }
    const u = document.querySelector(`[data-ts="ename"][data-ref="${id}"]`);
    if (!u) return null; const r = u.getBoundingClientRect();
    return { shown: getComputedStyle(u).display !== 'none' && r.width > 0, txt: u.textContent.trim(), rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
  }, id);
  const nmC = await nameOf(e2.id);
  const dimC = await page.evaluate(() => [...document.querySelectorAll('[data-ts="gaze"][data-dim]')].map((g) => g.getAttribute('data-ref')));
  check(`C 悬停 ${e2.id} → 头顶名字"${e2.name}"在`, nmC && nmC.shown && nmC.txt.includes(e2.name), nmC);
  const nameRect = nmC && nmC.rect;
  const hpRect = await worldRect(page, 'hp', e2.id);
  check('C 敌人名字完整避开血条', !overlap(nameRect, hpRect), { nameRect, hpRect });
  check(`C 悬停 ${e2.id} → 其它敌人的凝视线压暗`, !dimC.includes(e2.id) && dimC.length === S.enemies.filter((e) => e.alive).length - 1, dimC);
  await c.shot('02_enemy_hover');
  await park(page);
  await page.waitForTimeout(150);
  const nmC2 = await nameOf(e2.id);
  check(`C 移开后 ${e2.id} 头顶名字照常在（常驻，不只悬停时）`, !!(nmC2 && nmC2.shown), nmC2);
  for (const e of S.enemies) {
    // 和状态同名的被动（晶背甲兽的晶簇 plating）状态行里已有就不重复显示（hud/units.js 约定）
    const stKeys = core.selectors.statusList(S, e.id).map((x) => x.key);
    const want = core.selectors.passives(S, e.id).map((p) => p.key).filter((k) => !stKeys.includes(k));
    const got = await page.evaluate((id) => [...document.querySelectorAll(`.ts-hud-unit[data-ref="${id}"] [data-passive]`)].filter((x) => x.getBoundingClientRect().width > 0).map((x) => x.getAttribute('data-passive')), e.id);
    check(`C ${e.id}（${e.name}）被动小标 = selectors.passives − 状态行已有`, got.every((k) => want.includes(k)) && want.every((k) => got.includes(k)), { want, got, status: stKeys });
    const wItems = await worldItems(page);
    if (wItems) {
      const wp = wItems.filter((o) => o.type === 'passive' && o.ref === e.id && o.visible).map((o) => o.key);
      check(`C 世界层：${e.id} 被动小标 = selectors.passives − 状态行已有`, wp.every((k) => want.includes(k)) && want.every((k) => wp.includes(k)), { want, got: wp });
    }
  }

  /* ---------------- D 热座切换提示 ---------------- */
  await page.keyboard.press('Tab');
  await page.waitForTimeout(180);
  const toastD = await page.evaluate(() => {
    const t = document.querySelector('.ts-hud-swtoast');
    if (!t || getComputedStyle(t).display === 'none') return null;
    const s = t.querySelector('span');
    const r = s.getBoundingClientRect();
    // 提示对玩家的鼠标透明。仅在这里打开命中，以 elementFromPoint 测视觉遮挡；当次采样结束即还原。
    s.style.pointerEvents = 'auto';
    const pts = [[0.2, 0.5], [0.5, 0.5], [0.8, 0.5]].map(([fx, fy]) => { const e = document.elementFromPoint(r.x + r.width * fx, r.y + r.height * fy); return !!e && (e === s || t.contains(e)); });
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const host = top && top.closest('[data-ts]');
    s.style.removeProperty('pointer-events');
    return { txt: s.textContent, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, onTop: pts, topIs: host ? host.getAttribute('data-ts') : (top && top.className) };
  });
  check('D Tab → "操作：诺瓦"提示出现', toastD && /操作：/.test(toastD.txt), toastD);
  check('D 切换提示不被手牌 / 别的元素盖住（三个采样点都在最上层）', toastD && toastD.onTop.every(Boolean), toastD);
  await c.shot('03_switch_toast');
  await idle(page);
  await page.keyboard.press('Tab');
  await idle(page);
  await page.waitForTimeout(700);

  /* ---------------- E 演出期间连点排队 ---------------- */
  S = await state(page);
  const strikes = S.players.p1.hand.filter((h) => h.id === 'strike').map((h) => h.uid);
  const nLog0 = (await page.evaluate(() => window.__ts.log())).length;
  const tA = S.enemies[1].id, tB = S.enemies[2].id;
  await clickSel(page, cardSel('p1', strikes[0]));
  await page.waitForTimeout(80);
  await clickSel(page, hitSel(tA));
  // 等手牌重排落定（第一张飞出后其余牌会挪位；太早取点会点到挪过来的邻居），出牌演出仍在播
  await page.waitForTimeout(300);
  const busyE = (await vmOf(page)).busy;
  await clickSel(page, cardSel('p1', strikes[1]), { steps: 2 });
  await page.waitForTimeout(60);
  await clickSel(page, hitSel(tB), { steps: 2 });
  await page.waitForTimeout(20);
  const vE = await vmOf(page);
  const pendE = await page.evaluate((s) => { const e = document.querySelector(s); return e && e.hasAttribute('data-pending'); }, cardSel('p1', strikes[1]));
  await page.keyboard.press('e');
  await page.waitForTimeout(20);
  const vE2 = await vmOf(page);
  check('E 第一张出牌后控制器在演出（busy）', busyE === true, busyE);
  check('E 演出期间第二张进 vm.queued、牌压暗（data-pending）', vE.queued.some((q) => q.uid === strikes[1]) && pendE, { queued: vE.queued, pending: pendE });
  check('E 再按 E：结束回合也排进队列', vE2.queued.length >= 1, vE2.queued);
  await idle(page, 30000);
  const logE = (await page.evaluate(() => window.__ts.log())).slice(nLog0);
  const sig = logE.map((x) => x.type + (x.uid ? ':' + x.uid : '') + (x.target ? '>' + x.target : '') + ':' + x.pid);
  check('E 日志顺序 = 打 A → 打 B → 1P 结束回合', sig.length === 3 && sig[0] === `playCard:${strikes[0]}>${tA}:p1` && sig[1] === `playCard:${strikes[1]}>${tB}:p1` && sig[2] === 'endTurn:p1', sig);
  const vE3 = await vmOf(page);
  check('E 排队清空、1P 已准备并自动切到 2P', vE3.queued.length === 0 && (await state(page)).players.p1.ready && vE3.local === 'p2', { queued: vE3.queued, local: vE3.local });

  /* ---------------- F 伏星剩余回合点 ---------------- */
  const g2 = await uidOf(page, 'p2', 'guardStar');
  const rF = await send(page, { type: 'setTrap', pid: 'p2', uid: g2, owner: 'p2' });
  S = await state(page);
  const slotF = S.players.p2.traps.findIndex((t) => t && t.uid === g2);
  const refF = 'p2#t' + slotF;
  const tvF = core.selectors.trapView(S, refF);
  const leftF = await page.evaluate((s) => { const e = document.querySelector(s); return e && e.getAttribute('data-left'); }, trapSel(refF));
  check(`F 2P 护星盖给自己（${refF}）→ 立牌 data-left = min(2, trapView.left) = ${tvF && Math.min(2, tvF.left)}`, rF.ok && tvF && leftF === String(Math.min(2, tvF.left)), { ok: rF.ok, left: leftF, tv: tvF });
  await park(page);
  const wF = await worldItems(page);
  if (wF) { const it = wF.find((o) => o.type === 'trap' && o.ref === refF); check(`F 世界层：${refF} 剩余回合点 = ${tvF && Math.min(2, tvF.left)}`, !!it && it.left === Math.min(2, tvF.left), it); }
  { const tp = await worldPoint(page, 'trap', refF); if (tp) await page.mouse.move(tp.x, tp.y, { steps: 6 }); }
  await page.waitForTimeout(260);
  await c.shot('04_trap_dots_hover');
  await park(page);

  /* ---------------- G 已准备后点牌 ---------------- */
  await page.keyboard.press('Tab');
  await idle(page);
  const vG = await vmOf(page);
  const uG = (await state(page)).players.p1.hand[0];
  if (vG.local === 'p1' && uG) {
    await clickSel(page, cardSel('p1', uG.uid));
    await page.waitForTimeout(120);
    const hintG = await textShown(page, '已准备（按 E 取消）');
    check('G 1P 已准备后点牌 → 提示"已准备（按 E 取消）"', hintG, hintG);
    await c.shot('05_ready_hint');
  } else check('G 切回 1P 且有手牌', false, { local: vG.local, hand: !!uG });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await idle(page);

  /* ---------------- H 敌方回合：跳字不重叠、？揭晓 ---------------- */
  await page.evaluate(() => {
    const H = (window.__h = { pairs: [], maxNum: 0, qg: [], id: 0, t0: performance.now() });
    const shown = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return Number(getComputedStyle(el).opacity) > 0.15; };
    H.id = setInterval(() => {
      let nums = [...document.querySelectorAll('.ts-fx-num')].filter(shown).map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height }; }).filter((r) => r.w > 0);
      const wd = window.__tsStage && window.__tsStage.world;
      if (wd && wd.active()) {   // 世界层（GPU）跳字：按渲染器清单的矩形（设计坐标 → 屏幕）
        const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
        nums = nums.concat(wd.debugList().filter((o) => o.type === 'num' && o.visible && o.alpha > 0.15).map((o) => ({ t: o.text, x: st.x + o.x * k, y: st.y + o.y * k, w: o.w * k, h: o.h * k })));
      }
      H.maxNum = Math.max(H.maxNum, nums.length);
      for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) {
        const a = nums[i], b = nums[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 2 && oy > 2) { const k = a.t + ' × ' + b.t; if (!H.pairs.some((p) => p.k === k) && H.pairs.length < 12) H.pairs.push({ k, t: Math.round(performance.now() - H.t0), ov: [Math.round(ox), Math.round(oy)], a: [a.x, a.y, a.w, a.h].map(Math.round), b: [b.x, b.y, b.w, b.h].map(Math.round) }); }
      }
      for (const q of document.querySelectorAll('.ts-stg-qg')) {
        if (q.getAttribute('display') === 'none' || getComputedStyle(q).display === 'none') continue;
        const r = q.getBoundingClientRect();
        const k = Math.round(r.x) + ',' + Math.round(r.y) + '@' + Number(getComputedStyle(q).opacity).toFixed(1);
        if (H.qg.indexOf(k) < 0) H.qg.push(k);
      }
    }, 20);
  });
  const nH = await evCount(page);
  await page.keyboard.press('e');
  // 第一次出现跳字重叠时截一张（轮询到演出结束为止）
  for (let i = 0, shot = false; i < 300 && !shot; i++) {
    const st = await page.evaluate(() => ({ ov: window.__h.pairs.length > 0, busy: window.__ts.vm().busy }));
    if (st.ov) { await c.shot('08_num_overlap'); shot = true; }
    if (!st.busy && i > 5) break;
    await page.waitForTimeout(30);
  }
  await idle(page, 30000);
  const H = await page.evaluate(() => { clearInterval(window.__h.id); return window.__h; });
  const evH = (await events(page)).slice(nH);
  const reveals = evH.filter((e) => e.type === 'targetReveal');
  c.log('H 敌方回合：跳字最多同屏', H.maxNum, '揭晓', reveals.length, '问号圈采样', H.qg.slice(0, 8));
  check('H 敌方回合同时显示的跳字互不重叠', H.pairs.length === 0, H.pairs);
  if (reveals.length) check('H "？"揭晓：问号圈出现并移动（位置采样 ≥ 3 个不同值）', H.qg.length >= 3, H.qg.slice(0, 10));
  else warn('H 这次敌方回合没有"？"揭晓，跳过问号圈检查');
  await checkErrors(page, 'A–H');

  /* ---------------- I 换种子重开要点两下 ---------------- */
  const cfg0 = await page.evaluate(() => window.__ts.config());
  const label0 = await page.evaluate(() => document.querySelector('[data-ts="sysRestart"]').textContent.trim());
  await clickSel(page, '[data-ts="sysRestart"]');
  await page.waitForTimeout(150);
  const label1 = await page.evaluate(() => document.querySelector('[data-ts="sysRestart"]').textContent.trim());
  const cfg1 = await page.evaluate(() => window.__ts.config());
  check('I 第一下：按钮变"确认重开？"，没有重开', /确认/.test(label1) && cfg1.seed === cfg0.seed, { label0, label1, seed: [cfg0.seed, cfg1.seed] });
  await c.shot('06_restart_armed');
  await page.waitForTimeout(2800);
  const label2 = await page.evaluate(() => document.querySelector('[data-ts="sysRestart"]').textContent.trim());
  check('I 2.5 秒不点 → 文字复原、仍没重开', label2 === label0 && (await page.evaluate(() => window.__ts.config())).seed === cfg0.seed, label2);
  await clickSel(page, '[data-ts="sysRestart"]');
  await page.waitForTimeout(200);
  await clickSel(page, '[data-ts="sysRestart"]');
  await idle(page);
  const cfg3 = await page.evaluate(() => window.__ts.config());
  check('I 连点两下 → 换种子重开（同遭遇）', cfg3.seed !== cfg0.seed && cfg3.enc === cfg0.enc && (await state(page)).turn === 1, { before: cfg0.seed, after: cfg3.seed });
  await checkErrors(page, 'I');

  /* ---------------- J 引爆致死不再亮连线 ---------------- */
  // 对照：H1 seed 2，1P 星落斩 → e1，2P 定位射击 → e1（不致死）：detonate + echo 各亮一次
  await open(page, 'enc=H1&seed=2&speed=1');
  S = await state(page);
  await send(page, { type: 'playCard', pid: 'p1', uid: S.players.p1.hand.find((h) => h.id === 'starMark').uid, target: 'e1' });
  await page.waitForTimeout(800);
  await linkWatchStart(page);
  const nJ0 = await evCount(page);
  await send(page, { type: 'playCard', pid: 'p2', uid: S.players.p2.hand.find((h) => h.id === 'pinShot').uid, target: 'e1' });
  const nLink0 = await linkWatchStop(page);
  const echo0 = (await events(page)).slice(nJ0).find((e) => e.type === 'mark' && e.cause === 'echo');
  check('J 对照（不致死）：回响没有 lethal，星光连线亮 2 次（引爆 + 回响）', echo0 && !echo0.lethal && nLink0 === 2, { echo: echo0, link: nLink0 });
  // 致死：node 侧现找一条序列
  let plan = null, pe = null;
  for (const [enc, seed] of [['E2', 2], ['E2', 6], ['E1', 6], ['E1', 5]]) { plan = planLethal(enc, seed); if (plan) { pe = { enc, seed }; break; } }
  check('J node 侧找到"引爆致死"序列', !!plan, pe);
  if (plan) {
    await open(page, `enc=${pe.enc}&seed=${pe.seed}&speed=0`);
    let okAll = true;
    for (const cmd of plan.slice(0, -1)) { const r = await send(page, cmd); if (!r || !r.ok) okAll = false; }
    check(`J 浏览器回放前 ${plan.length - 1} 条指令全部被接受`, okAll);
    await page.evaluate(() => window.__ts.speed(1));
    await page.waitForTimeout(100);
    await linkWatchStart(page);
    const nJ = await evCount(page);
    const last = plan[plan.length - 1];
    await page.evaluate((c) => window.__ts.dispatch(c), last);
    await page.waitForTimeout(450);
    await c.shot('07_lethal_detonate');
    await idle(page);
    const nLink = await linkWatchStop(page);
    const evJ = (await events(page)).slice(nJ);
    const det = evJ.find((e) => e.type === 'detonate');
    const echo = evJ.find((e) => e.type === 'mark' && e.cause === 'echo');
    const death = evJ.find((e) => e.type === 'death' && det && e.target === det.target);
    check('J 致死：detonate → death，回响事件带 lethal: true', det && death && echo && echo.lethal === true, { det, echo, death: !!death });
    check('J 致死：星光连线只亮 1 次（引爆），回响不再亮', nLink === 1, nLink);
    const deadMarks = (await state(page)).enemies.find((e) => det && e.id === det.target);
    check('J 死亡的敌人星痕清零（#2）', deadMarks && !deadMarks.alive && (deadMarks.marks.p1 | 0) === 0 && (deadMarks.marks.p2 | 0) === 0, deadMarks && deadMarks.marks);
    const rc = await page.evaluate(() => window.__ts.replayCheck());
    check('J 回放校验一致', rc.ok, rc);
  }
  await checkErrors(page, 'J');
  check('全程没有节拍超时告警', con.beat.length === 0, con.beat.slice(0, 3));
  if (con.warn.length) warn(`控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 5));
  summary('battle_r2');
}
