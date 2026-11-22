/* 战斗原型 v1 · 一回合完整流程（测试岗 2026-11-20）
 * 运行：node tools/run.mjs battle_play
 * 局面：H1（晶背甲兽 + 孢子菇 ×2）seed=2、speed=1（真演出）。开局：
 *   1P 手牌 护星 / 打击 / 星落斩 / 打击 / 防御；2P 手牌 打击 / 护星 / 定位射击 / 打击 / 防御；
 *   e1 晶背甲兽"冲撞"凝视：？，e2 孢子菇 → 2P，e3 孢子菇 → 1P。
 * 流程（全部用真鼠标 / 键盘，规则结果从 __ts 核对）：
 *   A 选星落斩 → 悬停 e1（瞄准：聚焦 / 合法目标高亮 / 预览）→ Tab 切到 2P（1P 的"预备中"浮在头顶 + 虚线指向 e1）→ Tab 切回 → 点 e1 出牌（刻印 2 层青）
 *   B 1P 护星盖给 2P；切到 2P：定位射击打 e1 → 引爆（加成 = 2 × 3）、回响（e1 留 1 层琥珀）；2P 护星盖给 1P；悬停伏星位看明牌
 *   C E：2P 准备并自动切到 1P；再 E：敌方回合（横幅、出手白框、？揭晓、伏星翻开 ×2、跳字、震屏）；敌方回合中按 Tab 延后到播完
 *   D 弹层：右键牌 = 详情（Tab / E 无效，Esc 只关它）；牌堆查看（Esc 关）；右键空白取消选择；右键别的牌不取消选择
 *   E 亮牌：2P 亮牌 → 切到 1P 看到亮牌条 → 下个己方回合自动收起
 *   F 胜负：speed 0 自动打到胜利 → 结算面板、600ms 内点"下一场"无效、之后有效（H2、seed+1、地址栏更新）；
 *     H2 只结束回合直到失败 → 失败面板 → "再来一场"（同遭遇、seed+1）
 */
import { planBoss } from '../integ/boss_plan.mjs';
import {
  check, warn, summary, watchConsole, checkErrors, open, idle, state, vmOf, events, evCount, send, rectOf, visible,
  hitPoint, hoverSel, clickSel, d2c, park, cardSel, hitSel, trapSel, uidOf, sampStart, sampStop, waitCond, worldItems, worldPoint, battleBarAudit,
} from './battle_lib.mjs';

const CARD_NAME = { starMark: '星落斩', pinShot: '定位射击', guardStar: '护星' };

export default async function (page, c) {
  const con = watchConsole(page);
  await open(page, 'enc=H1&seed=2&speed=1');
  await park(page);
  const S0 = await state(page);
  const hand1 = S0.players.p1.hand.map((h) => h.id).join(','), hand2 = S0.players.p2.hand.map((h) => h.id).join(',');
  check('开局手牌与预期一致（种子固定）', hand1 === 'guardStar,strike,starMark,strike,defend' && hand2 === 'strike,guardStar,pinShot,strike,defend', { hand1, hand2 });
  check('e1 意图为"凝视：？"', S0.enemies[0].intent && S0.enemies[0].intent.target === '?', S0.enemies[0].intent);
  const gz0 = await page.evaluate(() => [...document.querySelectorAll('[data-ts="gaze"]')].map((g) => g.getAttribute('data-ref') + ':' + g.getAttribute('data-target')));
  check('凝视线：e1 = ？，e2 → p2，e3 → p1', gz0.includes('e1:?') && gz0.includes('e2:p2') && gz0.includes('e3:p1'), gz0);
  await c.shot('01_start');

  /* ---------------- A 选牌、瞄准、预备中、出牌 ---------------- */
  const uStar = await uidOf(page, 'p1', 'starMark');
  await clickSel(page, cardSel('p1', uStar));
  await page.waitForTimeout(120);
  let v = await vmOf(page);
  const selAttr = await page.evaluate((s) => { const e = document.querySelector(s); return e && e.getAttribute('data-sel'); }, cardSel('p1', uStar));
  check('点星落斩 → 选中（vm.prep.p1）', v.prep.p1 && v.prep.p1.uid === uStar, { prep: v.prep.p1, dataSel: selAttr });
  await hoverSel(page, hitSel('e1'), 10);
  await page.waitForTimeout(150);
  v = await vmOf(page);
  const hl = await page.evaluate(() => [...document.querySelectorAll('[data-ts="actor"][data-hl]')].map((a) => a.getAttribute('data-ref') + ':' + a.getAttribute('data-hl')));
  check('悬停 e1 → vm.aim.target = e1，合法目标含三只敌人', v.aim && v.aim.target === 'e1' && ['e1', 'e2', 'e3'].every((r) => v.aim.legal.includes(r)), v.aim && { target: v.aim.target, legal: v.aim.legal });
  check('瞄准预览已算（空闲时）', !!(v.aim && v.aim.preview), v.aim && v.aim.preview);
  check('e1 高亮 targeted，其余敌人 targetable', hl.includes('e1:targeted') && hl.includes('e2:targetable') && hl.includes('e3:targetable'), hl);
  await c.shot('02_aim_e1');

  await page.keyboard.press('Tab');
  await page.waitForTimeout(220);
  v = await vmOf(page);
  const prepInfo = await page.evaluate(() => {
    const p = document.querySelector('[data-ts="prep"][data-pid="p1"]');
    const line = document.querySelector('.ts-card-prepline');
    const pr = p && p.getBoundingClientRect();
    return {
      prep: !!p && getComputedStyle(p).display !== 'none' && pr.width > 0, rect: pr && { x: pr.x, y: pr.y, w: pr.width, h: pr.height },
      line: !!line && getComputedStyle(line).display !== 'none' && !!line.getAttribute('d'),
      dash: line && getComputedStyle(line).strokeDasharray,
      partner: (document.querySelector('[data-ts="partner"]') || {}).textContent || '',
    };
  });
  check('Tab → 当前操作 2P', v.local === 'p2' && v.partner === 'p1', { local: v.local });
  check('1P 的"预备中"牌浮在 1P 头顶', prepInfo.prep, prepInfo.rect);
  check('预备中虚线指向 e1（有路径且是虚线）', prepInfo.line && prepInfo.dash && prepInfo.dash !== 'none', { line: prepInfo.line, dash: prepInfo.dash });
  check('搭档面板显示预备中的牌名"星落斩"', prepInfo.partner.includes('星落斩'), prepInfo.partner.slice(0, 60));
  const front = await page.evaluate(() => {
    const a = (r) => document.querySelector(`[data-ts="actor"][data-ref="${r}"]`).getBoundingClientRect();
    return { p1: a('p1').x, p2: a('p2').x };
  });
  check('切换后 2P 站前排（x 更靠右）', front.p2 > front.p1, front);
  await park(page);
  await c.shot('03_prep_on_partner');

  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  v = await vmOf(page);
  check('再 Tab → 回到 1P，选中状态保留（瞄准 e1）', v.local === 'p1' && v.prep.p1 && v.prep.p1.uid === uStar && v.aim && v.aim.target === 'e1', { local: v.local, aim: v.aim && v.aim.target });

  let n0 = await evCount(page);
  const e1hp0 = (await state(page)).enemies[0].hp;
  await sampStart(page);
  await clickSel(page, hitSel('e1'), { steps: 6 });
  await page.waitForTimeout(110);
  await c.shot('04_starMark_flying');
  await idle(page);
  let smp = await sampStop(page);
  let S = await state(page);
  let evs = (await events(page)).slice(n0);
  const dmg1 = evs.filter((e) => e.type === 'damage' && e.target === 'e1');
  const mk1 = evs.find((e) => e.type === 'mark' && e.target === 'e1' && e.cause === 'card');
  check('点 e1 → 星落斩打出：e1 掉血 = 伤害事件 hpLoss 之和', S.enemies[0].hp < e1hp0 && e1hp0 - S.enemies[0].hp === dmg1.reduce((a, d) => a + d.hpLoss, 0), { hp0: e1hp0, hp1: S.enemies[0].hp, dmg: dmg1.map((d) => d.amount + '/' + d.hpLoss) });
  check('星落斩刻印：e1 青色星痕 2 层', S.enemies[0].marks.p1 === 2 && mk1 && mk1.value === 2, { marks: S.enemies[0].marks, ev: mk1 });
  const mkDom = await page.evaluate(() => { const e = document.querySelector('[data-ts="marks"][data-ref="e1"]'); return e && { p1: e.getAttribute('data-p1'), p2: e.getAttribute('data-p2') }; });
  check('星痕层数牌 data-p1 = 2', mkDom && mkDom.p1 === '2', mkDom);
  const wMk = (await worldItems(page) || []).find((o) => o.type === 'marks' && o.ref === 'e1');
  if (await worldItems(page)) check('世界层：星痕层数牌 e1 = ✦2 ✦0', !!wMk && wMk.visible && wMk.p1 === 2 && wMk.p2 === 0 && wMk.text === '✦2 ✦0', wMk);
  check('出牌演出：跳字 + 斩击 / 冲击出现过（DOM 或 GPU 特效层）', (smp.max.num || 0) >= 1 && ((smp.max.slash || 0) + (smp.max.impact || 0) + (smp.max.gpuHit || 0)) >= 1, smp.max);
  check('出牌后能量 3 → 2', S.players.p1.energy === 2, S.players.p1.energy);

  /* ---------------- B 伏星给搭档、引爆、回响 ---------------- */
  const uG1 = await uidOf(page, 'p1', 'guardStar');
  await clickSel(page, cardSel('p1', uG1));
  await page.waitForTimeout(100);
  await clickSel(page, hitSel('p2'));
  await idle(page);
  S = await state(page);
  const t2 = S.players.p2.traps.find(Boolean);
  check('1P 护星盖给 2P（点 2P 身体）', t2 && t2.id === 'guardStar' && t2.by === 'p1', S.players.p2.traps);
  const td2 = await page.evaluate(() => [...document.querySelectorAll('[data-ts="trap"][data-ref^="p2#"]')].map((e) => ({ ref: e.getAttribute('data-ref'), card: e.getAttribute('data-card'), by: e.getAttribute('data-by') })));
  check('2P 的伏星立牌显示盖牌人 1P', td2.some((t) => t.card === 'guardStar' && t.by === 'p1'), td2);
  const wT2 = await worldItems(page);
  if (wT2) check('世界层：2P 的伏星立牌盖着、口沿 = 1P、牌名 = 护星', wT2.some((o) => o.type === 'trap' && /^p2#/.test(o.ref) && o.state === 'down' && o.by === 'p1' && o.card === 'guardStar' && o.text === '护星' && o.visible), wT2.filter((o) => o.type === 'trap'));

  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  const uPin = await uidOf(page, 'p2', 'pinShot');
  await clickSel(page, cardSel('p2', uPin));
  await page.waitForTimeout(100);
  n0 = await evCount(page);
  const hpB = (await state(page)).enemies[0].hp;
  await sampStart(page);
  await clickSel(page, hitSel('e1'), { steps: 6 });
  await page.waitForTimeout(200);
  await c.shot('05_detonate');
  await page.waitForTimeout(160);
  await c.shot('06_detonate_echo');
  await idle(page);
  smp = await sampStop(page);
  S = await state(page);
  evs = (await events(page)).slice(n0);
  const det = evs.find((e) => e.type === 'detonate');
  const d2 = evs.filter((e) => e.type === 'damage' && e.target === 'e1');
  const echo = evs.find((e) => e.type === 'mark' && e.cause === 'echo');
  check('定位射击引爆 e1 的青色星痕：by p2、2 层、加成 6', det && det.by === 'p2' && det.color === 'p1' && det.layers === 2 && det.bonus === 6, det);
  check('引爆伤害 = 3 + 6 = 9（并入第一段）', d2.length >= 1 && d2[0].amount === 9, d2.map((d) => ({ amount: d.amount, hpLoss: d.hpLoss })));
  check('e1 掉血与事件一致', hpB - S.enemies[0].hp === d2.reduce((a, d) => a + d.hpLoss, 0), { hpB, hp: S.enemies[0].hp });
  check('回响：e1 青色清零、留 1 层琥珀', S.enemies[0].marks.p1 === 0 && S.enemies[0].marks.p2 === 1 && echo && echo.color === 'p2', { marks: S.enemies[0].marks, echo });
  const mkDom2 = await page.evaluate(() => { const e = document.querySelector('[data-ts="marks"][data-ref="e1"]'); return e && { p1: e.getAttribute('data-p1'), p2: e.getAttribute('data-p2') }; });
  check('星痕层数牌 p1 = 0、p2 = 1', mkDom2 && mkDom2.p1 === '0' && mkDom2.p2 === '1', mkDom2);
  const wMk2 = (await worldItems(page) || []).find((o) => o.type === 'marks' && o.ref === 'e1');
  if (await worldItems(page)) check('世界层：星痕层数牌 e1 = ✦0 ✦1', !!wMk2 && wMk2.p1 === 0 && wMk2.p2 === 1, wMk2);
  check('引爆演出：星芒 / 光束 / 跳字出现过（DOM 或 GPU 特效层）', ((smp.max.glint || 0) + (smp.max.beam || 0) + (smp.max.gpuDet || 0)) >= 1 && (smp.max.num || 0) >= 1, smp.max);

  const uG2 = await uidOf(page, 'p2', 'guardStar');
  await clickSel(page, cardSel('p2', uG2));
  await page.waitForTimeout(100);
  { const tp = await worldPoint(page, 'trap', 'p1#t0'); if (tp) { await page.mouse.move(tp.x, tp.y, { steps: 6 }); await page.mouse.down(); await page.mouse.up(); } }   // 伏星位：世界层在画时按渲染器命中测试点（DOM 只剩不可见代理）
  await idle(page);
  S = await state(page);
  const t1 = S.players.p1.traps[0];
  check('2P 护星盖给 1P（点 1P 的伏星位）', t1 && t1.id === 'guardStar' && t1.by === 'p2', S.players.p1.traps);
  { const tp = await worldPoint(page, 'trap', 'p1#t0'); if (tp) await page.mouse.move(tp.x, tp.y, { steps: 6 }); }
  await page.waitForTimeout(200);
  const face = await page.evaluate(() => [...document.querySelectorAll('[data-ts="cardView"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 60 && getComputedStyle(e).visibility !== 'hidden' && e.closest('[style*="display: none"]') == null; }).map((e) => e.getAttribute('data-id')));
  check('悬停伏星位 → 显示那张牌的完整卡面（明牌）', face.includes('guardStar'), face);
  await c.shot('07_trap_hover');
  await park(page);

  /* ---------------- C 结束回合与敌方回合 ---------------- */
  await page.keyboard.press('e');
  await idle(page);
  S = await state(page);
  v = await vmOf(page);
  check('E：2P 准备，并自动切到还没准备的 1P', S.players.p2.ready && !S.players.p1.ready && v.local === 'p1', { p2: S.players.p2.ready, local: v.local });
  const endTxt = await page.evaluate(() => (document.querySelector('[data-ts="endTurn"]') || {}).textContent);
  check('结束回合按钮（1P）文字', /结束回合/.test(endTxt || ''), endTxt);
  await c.shot('08_p2_ready');

  n0 = await evCount(page);
  const hpP = { p1: S.players.p1.hp, p2: S.players.p2.hp };
  await sampStart(page);
  await page.keyboard.press('e');
  const okBanner = await waitCond(page, () => { const b = document.querySelector('[data-ts="banner"]'); return b && getComputedStyle(b).display !== 'none' && /敌/.test(b.textContent); }, null, 3000);
  check('两人都准备 → 横幅"敌方回合"', okBanner);
  await c.shot('09_enemy_banner');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(30);
  v = await vmOf(page);
  check('敌方回合中按 Tab：busy，暂不切换', v.busy && v.local === 'p1', { busy: v.busy, local: v.local });
  const okAct = await waitCond(page, () => !!document.querySelector('[data-ts="actor"][data-hl="acting"]'), null, 4000);
  await c.shot('10_enemy_acting');
  check('出手的敌人有白框（data-hl=acting）', okAct);
  const okRev = await waitCond(page, () => { const g = document.querySelector('[data-ts="gaze"][data-ref="e1"]'); const t = g && g.getAttribute('data-target'); return t === 'p1' || t === 'p2'; }, null, 4000);
  if (okRev) await c.shot('11_reveal_solid');
  check('"？"揭晓：e1 凝视线 data-target 变成被打者', okRev);
  const done = await idle(page, 30000);
  smp = await sampStop(page);
  S = await state(page);
  v = await vmOf(page);
  evs = (await events(page)).slice(n0);
  const flips = evs.filter((e) => e.type === 'trapFlip');
  const trapBlk = evs.filter((e) => e.type === 'block' && e.cause === 'trap');
  const rev = evs.find((e) => e.type === 'targetReveal');
  check('敌方回合播完（idle）', done);
  check('事件：targetReveal（e1 → 某人）', rev && rev.eid === 'e1' && (rev.target === 'p1' || rev.target === 'p2'), rev);
  check('伏星翻开 2 次（被攻击时），各 +8 格挡', flips.length === 2 && flips.every((f) => f.cause === 'trigger') && trapBlk.length === 2 && trapBlk.every((b) => b.delta === 8), { flips: flips.map((f) => f.owner + '/' + f.by + '/' + f.cause), blk: trapBlk.map((b) => b.target + '+' + b.delta) });
  check('伏星立牌翻开后清空', S.players.p1.traps.every((t) => !t) && S.players.p2.traps.every((t) => !t), { p1: S.players.p1.traps, p2: S.players.p2.traps });
  check('横幅依次出现"敌方回合"与"第 2 回合"', smp.banners.some((t) => /敌/.test(t)) && smp.banners.some((t) => /2/.test(t)), smp.banners);
  check('采样到出手白框、？分叉与揭晓后的实线', smp.hl.some((h) => /acting/.test(h)) && smp.reveal.includes('e1:?') && (smp.reveal.includes('e1:p1') || smp.reveal.includes('e1:p2')), { hl: smp.hl, gaze: smp.reveal });
  check('敌方回合有跳字 / 伏星翻开光效（DOM 或 GPU 特效层）', (smp.max.num || 0) >= 1 && ((smp.max.flip || 0) + (smp.max.gpuFlip || 0)) >= 1, smp.max);
  const tookDmg = evs.some((e) => e.type === 'damage' && (e.target === 'p1' || e.target === 'p2') && e.hpLoss > 0);
  check('有人掉血时出现震屏（#ts-world 有动画），舞台缩放不受影响', !tookDmg || ((smp.max.shake || 0) > 0 && smp.stageT.length === 1), { tookDmg, shake: smp.max.shake, stageT: smp.stageT, hp: hpP, hpNow: { p1: S.players.p1.hp, p2: S.players.p2.hp } });
  check('第 2 回合、己方阶段', S.turn === 2 && S.phase === 'player', { turn: S.turn, phase: S.phase });
  check('敌方回合中按的 Tab 在播完后生效 → 当前 2P', v.local === 'p2', v.local);
  const rc = await page.evaluate(() => window.__ts.replayCheck());
  check('回放校验一致', rc.ok, rc);
  await park(page);
  await c.shot('12_turn2');

  /* ---------------- D 弹层 ---------------- */
  S = await state(page);
  const h2 = S.players.p2.hand;
  await clickSel(page, cardSel('p2', h2[0].uid), { button: 'right' });
  await page.waitForTimeout(150);
  let det1 = await visible(page, '[data-ts="cardDetail"]');
  check('右键手牌 → 卡牌详情', det1);
  await c.shot('13_card_detail');
  await page.keyboard.press('Tab');
  await page.keyboard.press('e');
  await page.waitForTimeout(120);
  S = await state(page); v = await vmOf(page);
  check('详情打开时 Tab / E 不响应', v.local === 'p2' && !S.players.p2.ready, { local: v.local, ready: S.players.p2.ready });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('Esc 关掉详情', !(await visible(page, '[data-ts="cardDetail"]')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);

  // 第 2 回合 2P 的抽牌堆正好是 0 张（10 张牌组抽了两手），看弃牌堆（5 张）
  S = await state(page);
  const pileWhich = S.players.p2.draw.length ? 'draw' : 'discard';
  const pileN = S.players.p2[pileWhich].length;
  await clickSel(page, `[data-ts="pile"][data-pile="${pileWhich}"]`);
  await page.waitForTimeout(200);
  check(`点${pileWhich === 'draw' ? '抽' : '弃'}牌堆 → 牌堆查看`, await visible(page, '[data-ts="pileView"]'));
  const pv = await page.evaluate(() => ({ cards: [...document.querySelectorAll('[data-ts="pileView"] [data-ts="cardView"]')].filter((e) => e.getBoundingClientRect().width > 0).length, scroll: [...document.querySelectorAll('[data-ts="pileView"] *')].some((e) => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) }));
  check(`牌堆查看：卡面数 = ${pileN}、无内部滚动条`, pv.cards === pileN && pileN > 0 && !pv.scroll, pv);
  await c.shot('14_pile_view');
  await page.keyboard.press('e');
  await page.waitForTimeout(80);
  S = await state(page);
  check('牌堆查看打开时 E 不响应', !S.players.p2.ready);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('Esc 关掉牌堆查看', !(await visible(page, '[data-ts="pileView"]')));

  // 消耗堆（局内查看岗 2026-11-21，制作人 #18）：和抽牌堆 / 弃牌堆同一个入口样式（同尺寸、带"消耗堆"字），点开同一个牌堆查看
  {
    const sz = await page.evaluate(() => {
      const r = (w) => { const e = document.querySelector(`[data-ts="pile"][data-pile="${w}"]`); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), t: e.textContent }; };
      return { ex: r('exhaust'), dis: r('discard'), draw: r('draw') };
    });
    check('消耗堆入口和弃牌堆同尺寸、写着"消耗堆"', sz.ex && sz.dis && sz.ex.w === sz.dis.w && sz.ex.h === sz.dis.h && /消耗堆/.test(sz.ex.t), sz);
    await clickSel(page, '[data-ts="pile"][data-pile="exhaust"]');
    await page.waitForTimeout(200);
    const pvx = Object.assign({ on: await visible(page, '[data-ts="pileView"]') }, await page.evaluate(() => { const v = document.querySelector('[data-ts="pileView"]'); return { pile: v && v.getAttribute('data-pile'), text: v ? v.textContent.slice(0, 40) : '' }; }));
    check('点消耗堆 → 牌堆查看（消耗堆）', pvx.on && pvx.pile === 'exhaust' && /消耗堆/.test(pvx.text), pvx);
    await c.shot('14b_exhaust_view');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('Esc 关掉消耗堆查看', !(await visible(page, '[data-ts="pileView"]')));
  }

  // 右键别的牌不取消选择；右键空白取消
  await clickSel(page, cardSel('p2', h2[0].uid));
  await page.waitForTimeout(100);
  v = await vmOf(page);
  const selOk = v.prep.p2 && v.prep.p2.uid === h2[0].uid;
  await clickSel(page, cardSel('p2', h2[h2.length - 1].uid), { button: 'right' });
  await page.waitForTimeout(150);
  v = await vmOf(page);
  check('选中一张后右键另一张：开详情、选择保留', selOk && v.prep.p2 && v.prep.p2.uid === h2[0].uid && (await visible(page, '[data-ts="cardDetail"]')), { prep: v.prep.p2 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  v = await vmOf(page);
  check('Esc 只关详情，选择仍在', !(await visible(page, '[data-ts="cardDetail"]')) && v.prep.p2 && v.prep.p2.uid === h2[0].uid, { prep: v.prep.p2 });
  const blank = await d2c(page, 800, 170);
  await page.mouse.click(blank.x, blank.y, { button: 'right' });
  await page.waitForTimeout(120);
  v = await vmOf(page);
  check('右键空白 → 取消选择', !v.prep.p2, v.prep.p2);

  /* ---------------- E 亮牌 ---------------- */
  await clickSel(page, '[data-ts="reveal"]');
  await idle(page);
  S = await state(page);
  check('2P 点亮牌 → revealed', S.players.p2.revealed === true, S.players.p2.revealed);
  await page.keyboard.press('Tab');
  await idle(page);
  const strip = await page.evaluate(() => {
    const s = document.querySelector('[data-ts="revealStrip"][data-pid="p2"]');
    if (!s || getComputedStyle(s).display === 'none') return null;
    return { n: [...s.querySelectorAll('[data-ts="cardView"]')].length };
  });
  check('切到 1P：顶部亮牌条显示 2P 的手牌', strip && strip.n === S.players.p2.hand.length, { strip, hand: S.players.p2.hand.length });
  await park(page);
  await c.shot('15_reveal_strip');

  /* ---------------- F 胜负 ---------------- */
  await page.evaluate(() => window.__ts.speed(0));
  await send(page, { type: 'endTurn', pid: 'p1' });
  await send(page, { type: 'endTurn', pid: 'p2' });
  S = await state(page);
  const stripGone = await page.evaluate(() => { const s = document.querySelector('[data-ts="revealStrip"][data-pid="p2"]'); return !s || getComputedStyle(s).display === 'none'; });
  check('新的己方回合：亮牌自动收起', S.players.p2.revealed === false && stripGone, { revealed: S.players.p2.revealed, stripGone });

  const win = await page.evaluate(async () => {
    const T = window.__ts;
    const ATK = { strike: 1, starMark: 1, pinShot: 1 };
    let won = null;
    for (let g = 0; g < 600 && !won; g++) {
      const S = T.state();
      if (S.phase !== 'player') break;
      let acted = false;
      for (const pid of ['p1', 'p2']) {
        const P = S.players[pid];
        if (P.down || P.ready) continue;
        for (const h of P.hand) {
          if (!ATK[h.id]) continue;
          const e = S.enemies.find((x) => x.alive && !x.part);
          if (!e) break;
          const r = T.dispatch({ type: 'playCard', pid, uid: h.uid, target: e.id });
          if (T.state().phase === 'won') { won = performance.now(); break; }
          await T.idle();
          if (r.ok) { acted = true; break; }
        }
        if (acted || won) break;
      }
      if (won) break;
      if (!acted) for (const pid of ['p1', 'p2']) { const s2 = T.state(); if (s2.phase === 'player' && !s2.players[pid].ready) { T.dispatch({ type: 'endTurn', pid }); await T.idle(); } }
    }
    if (!won) return { won: false, phase: T.state().phase };
    // 结算面板出现后立刻点"下一场"（应在 600ms 锁内被忽略）
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      const r = document.querySelector('[data-ts="result"]');
      if (r && getComputedStyle(r).display !== 'none' && r.getBoundingClientRect().width > 0) break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const seen = performance.now();
    document.querySelector('[data-ts="next"]').click();
    const clickedAt = performance.now() - seen;
    await new Promise((r) => setTimeout(r, 60));
    return { won: true, phase: T.state().phase, cfg: T.config(), clickedAt: Math.round(clickedAt), outcome: document.querySelector('[data-ts="result"]').getAttribute('data-outcome'), turn: T.state().turn };
  });
  check('自动打到胜利', win.won && win.phase === 'won', win);
  check('结算面板 data-outcome = won', win.outcome === 'won', win.outcome);
  check('结算面板出现后 600ms 内点"下一场"无效', win.cfg && win.cfg.enc === 'H1' && win.cfg.seed === 2, { cfg: win.cfg, clickedAfterMs: win.clickedAt });
  await page.keyboard.press('e');
  await page.waitForTimeout(40);
  await park(page);
  await c.shot('16_result_won');
  const resBtns = await page.evaluate(() => ({ again: !!document.querySelector('[data-ts="again"]'), next: !!document.querySelector('[data-ts="next"]'), enc: [...document.querySelectorAll('[data-ts="enc"][data-enc]')].map((b) => b.getAttribute('data-enc')) }));
  check('结算面板按钮：再来一场 / 下一场 / 切换遭遇 E1–H4', resBtns.again && resBtns.next && resBtns.enc.join(',') === 'E1,E2,E3,H1,H2,H3,H4', resBtns);
  await page.waitForTimeout(700);
  await clickSel(page, '[data-ts="next"]');
  await idle(page);
  const after = await page.evaluate(() => ({ cfg: window.__ts.config(), search: location.search, phase: window.__ts.state().phase, res: (() => { const r = document.querySelector('[data-ts="result"]'); return r && getComputedStyle(r).display !== 'none' && r.getBoundingClientRect().width > 0; })() }));
  check('600ms 后点"下一场" → H2、seed 3，结算面板收起', after.cfg.enc === 'H2' && after.cfg.seed === 3 && after.phase === 'player' && !after.res, after);
  check('地址栏写回 enc=H2&seed=3', after.search.includes('enc=H2') && after.search.includes('seed=3'), after.search);

  const lose = await page.evaluate(async () => {
    const T = window.__ts;
    for (let g = 0; g < 300; g++) {
      const S = T.state();
      if (S.phase !== 'player') break;
      for (const pid of ['p1', 'p2']) { const s2 = T.state(); if (s2.phase === 'player' && !s2.players[pid].ready) { T.dispatch({ type: 'endTurn', pid }); await T.idle(); } }
    }
    const r = document.querySelector('[data-ts="result"]');
    return { phase: T.state().phase, turn: T.state().turn, outcome: r && r.getAttribute('data-outcome') };
  });
  check('只结束回合 → 失败，结算面板 data-outcome = lost', lose.phase === 'lost' && lose.outcome === 'lost', lose);
  await page.waitForTimeout(700);
  await park(page);
  await c.shot('17_result_lost');
  await clickSel(page, '[data-ts="again"]');
  await idle(page);
  const again = await page.evaluate(() => ({ cfg: window.__ts.config(), search: location.search }));
  check('"再来一场" → 同遭遇 H2、seed 4', again.cfg.enc === 'H2' && again.cfg.seed === 4 && again.search.includes('seed=4'), again);
  if (lose.turn) c.log(`失败用了 ${lose.turn} 回合（只结束回合、不出牌）`);

  /* ---------------- G 左上：遭遇眉题去掉；局内战斗的顶栏遗物排（局内 UI 岗 2026-11-21）---------------- */
  {
    const fl0 = await page.evaluate(() => { const e = document.querySelector('.ts-hud-floor'); return !e || getComputedStyle(e).display === 'none'; });
    check('左上的遭遇眉题已去掉（调试战斗也不画）', fl0);
    await open(page, '');
    await page.evaluate(() => window.__run.quickBattle('E1', { seed: 3 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'E1', null, { timeout: 30000 });
    await idle(page);
    await page.waitForTimeout(600);
    const a = await battleBarAudit(page);
    check('局内战斗左上：幕 · 层小签 + 两人遗物排；不压搭档面板 / 回合数 / 星位盘 / 右上按钮；字号 ≥ 15、不溢出', a.ok, a);
    // 悬停菲尔的遗物章（起始的曳光转轮：每场第一张攻击牌）→ hud 浮签：名字 · 品级 · 效果全文 · 本场计数
    const hp = await hitPoint(page, '[data-ts="runBattleBar"] [data-ts="relicBarItem"][data-for="p2"]');
    if (hp) { await page.mouse.move(hp.x, hp.y, { steps: 3 }); await page.waitForTimeout(250); }
    const tip = await page.evaluate(() => { const t = document.querySelector('.ts-hud-tip'); return { on: !!t && getComputedStyle(t).display !== 'none', text: t ? t.textContent : '' }; });
    check('悬停遗物章 → 浮签：名字 · 品级 · 效果全文 · 本场计数', !!hp && tip.on && /普通|罕见|稀有/.test(tip.text) && /本场/.test(tip.text), tip);
    await c.shot('18_relic_bar');
    await page.mouse.move(2, 2);
    await page.waitForTimeout(150);
    if (hp) { await page.mouse.click(hp.x, hp.y); await page.waitForTimeout(300); }
    const ov = await page.evaluate(() => { const o = window.__run.app.ov; return o && { t: o.t, pid: o.pid, tab: o.tab }; });
    check('点遗物章 → 行囊（那个人的遗物页）', !!ov && ov.t === 'deck' && ov.pid === 'p2' && ov.tab === 'relic', ov);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  /* ---------------- H 首领星位盘面板（v1.8 配色条 / 现在会放的招式 / 换招 / 可保留回合；局内 UI 岗按 v2 重排）+ 星露瓶位 ---------------- */
  {
    await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 1 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'B1', null, { timeout: 30000 });
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    const cfg0 = await page.evaluate(() => window.__ts.config());
    let seed = 5, P = null;
    for (let s = 5; s < 60; s++) { const q = planBoss(Object.assign({}, cfg0, { seed: s, hp: { p1: 400, p2: 400 } }), { until: 'unlock' }); if (q.at.open > 0 && q.at.unlock > q.at.open) { seed = s; break; } }
    await page.evaluate((seed) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed }), seed);
    await idle(page);
    P = planBoss(await page.evaluate(() => window.__ts.config()), { until: 'unlock' });
    const bad = await page.evaluate(async (cmds) => { for (let i = 0; i < cmds.length; i++) { const r = window.__ts.dispatch(cmds[i]); await window.__ts.idle(); if (!r || r.ok === false) return { i, r }; } return null; }, P.cmds.slice(0, P.at.unlock));
    check('首领：回放到合体技解锁', !bad && P.at.unlock > P.at.open, { bad, at: P.at });
    await page.evaluate(() => window.__ts.speed(1));
    await idle(page);
    await page.waitForTimeout(400);
    const k = await page.evaluate(() => {
      const st = document.getElementById('ts-stage').getBoundingClientRect(), z = st.width / 1600;
      const R = (e) => { const r = e.getBoundingClientRect(); return { l: (r.left - st.left) / z, t: (r.top - st.top) / z, r: (r.right - st.left) / z, b: (r.bottom - st.top) / z }; };
      const pn = document.querySelector('[data-ts="constPanel"]'), kd = document.querySelector('[data-ts="comboKind"]');
      const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
      const spill = pn ? [...pn.querySelectorAll('*')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && (e.scrollWidth > e.clientWidth + 1 || R(e).r > R(pn).r + 0.5)).map((e) => e.className + ':' + e.textContent.slice(0, 20)) : ['no panel'];
      const small = pn ? [...pn.querySelectorAll('*')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 15).map((e) => e.textContent.slice(0, 12)) : [];
      const glyph = pn ? /[●○◆◇■□]/.test(pn.textContent) : true;
      return { panel: pn && vis(pn) ? R(pn) : null, kind: vis(kd), pips: [...document.querySelectorAll('[data-ts="comboTally"]')].map((e) => e.dataset.pid + ':' + e.querySelectorAll('i').length + (e.textContent || '')), now: (document.querySelector('.ts-const-now') || {}).textContent || '', spill, small, glyph };
    });
    check('星位盘面板：配色条（两人各一段识别色星点）+ "现在会放 · 招式"，不用字符当图标', k.kind && k.pips.length === 2 && /现在会放/.test(k.now) && !k.glyph, k);
    check('星位盘面板：文字不出面板、字号 ≥ 15、面板在舞台内且不压到手牌（底 ≤ 560）', !!k.panel && !k.spill.length && !k.small.length && k.panel.r <= 1600 && k.panel.b <= 560, k);
    await c.shot('19_const_panel');
    const sl = await page.evaluate(() => [...document.querySelectorAll('[data-ts="runBattleBar"] [data-ts="itemSlots"]')].map((g) => g.querySelectorAll('[data-ts="itemSlot"]').length));
    check('首领战顶栏：两人各 2 个星露瓶位', sl.join() === '2,2', sl);
    // 合体技引导 v2 · Q3（制作人定 B）：保护区 = 星位盘 + 首领 + 意图牌，浮窗 / 新手气泡不进；首领演出期间浮窗不弹、正在显示的新手提示收成"啾比有话 N"
    const tipBox = () => page.evaluate(() => {
      const t = document.querySelector('.ts-hud-tip'); if (!t || getComputedStyle(t).display === 'none') return null;
      const st = document.getElementById('ts-stage').getBoundingClientRect(), z = st.width / 1600, r = t.getBoundingClientRect();
      return { x: (r.left - st.left) / z, y: (r.top - st.top) / z, w: r.width / z, h: r.height / z };
    });
    const inZ = (b, zs) => !!b && zs.some((z) => b.x < z.x + z.w - 1 && b.x + b.w > z.x + 1 && b.y < z.y + z.h - 1 && b.y + b.h > z.y + 1);
    const gz = await page.evaluate(() => {
      const g = window.__tsGuard && window.__tsGuard();
      const st = document.getElementById('ts-stage').getBoundingClientRect(), z = st.width / 1600;
      const labs = [...document.querySelectorAll('.ts-const-lb')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => { const r = e.getBoundingClientRect(); return [((r.left + r.right) / 2 - st.left) / z, ((r.top + r.bottom) / 2 - st.top) / z]; });
      return { g, labs };
    });
    const zs = gz.g ? gz.g.zones : [];
    check('保护区：首领开盘后登记，罩住全部星位', zs.length > 0 && gz.labs.length > 0 && gz.labs.every(([x, y]) => zs.some((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h)), gz);
    const hd = await hitPoint(page, '.ts-const-head');
    if (hd) { await page.mouse.move(hd.x, hd.y, { steps: 3 }); await page.waitForTimeout(250); }
    const t1 = await tipBox();
    check('悬停星位盘盘名：说明浮窗出现，且不进保护区', !!t1 && !inZ(t1, zs), { t1, zs });
    const S9 = await state(page);
    const ip = S9.const ? await worldPoint(page, 'intent', S9.const.eid) : null;
    if (ip) {
      await page.mouse.move(ip.x, ip.y, { steps: 3 }); await page.waitForTimeout(250);
      const t2 = await tipBox();
      check('悬停首领意图牌：浮窗不进保护区', !!t2 && !inZ(t2, zs), { t2, zs });
    } else warn('首领意图牌没取到命中点，跳过意图浮窗检查');
    await park(page);
    // 新手提示：本段临时用 ?tips=1 打开（自动化环境缺省关），切一下人让教学视图重算候选
    await page.evaluate(() => { window.__tutor.store.resetTips(); history.replaceState(null, '', location.pathname + '?tips=1'); });
    await page.keyboard.press('Tab'); await idle(page); await page.keyboard.press('Tab'); await idle(page);
    await waitCond(page, () => !!window.__tutor.battle().current, null, 2500);
    const tu0 = await page.evaluate(() => window.__tutor.battle());
    const bp = await hitPoint(page, '[data-ts="comboBtn"]');
    check('合体按钮点得到', !!bp, bp);
    if (bp) {
      await page.mouse.click(bp.x, bp.y);
      const sawPerf = await waitCond(page, () => { const g = window.__tsGuard(); return !!(g && g.perf); }, null, 3000);
      if (hd) { await page.mouse.move(hd.x, hd.y, { steps: 2 }); await page.waitForTimeout(150); }
      const during = await page.evaluate(() => { const b = document.querySelector('[data-ts="tutorBadge"]'); return { perf: window.__tsGuard().perf, tu: window.__tutor.battle(), badge: !!b && !b.hidden && b.getBoundingClientRect().width > 0, n: b ? b.textContent : '' }; });
      const tipD = await tipBox();
      check('合体技演出期间：演出开关打开、悬停不弹浮窗', sawPerf && during.perf && !tipD, { sawPerf, during, tipD });
      if (tu0.current) check('演出开始时正在显示的新手提示收进左上"啾比有话 N"小签', during.badge && !during.tu.current && during.tu.parked.includes(tu0.current), { tu0, during });
      else warn('这一刻没有新手提示在显示，跳过"收成小签"检查', tu0);
      await c.shot('20_combo_perf');
      await idle(page, 30000);
      await page.waitForTimeout(200);
      const after = await page.evaluate(() => { const b = document.querySelector('[data-ts="tutorBadge"]'); return { perf: window.__tsGuard().perf, badge: !!b && !b.hidden, tu: window.__tutor.battle() }; });
      check('演出播完：开关关上', !after.perf, after);
      if (tu0.current && after.badge) {
        const bb = await hitPoint(page, '[data-ts="tutorBadge"]');
        if (bb) await page.mouse.click(bb.x, bb.y);
        await page.waitForTimeout(200);
        const op = await page.evaluate(() => { const b = document.querySelector('[data-ts="tutorBadge"]'); return { badge: !!b && !b.hidden, tu: window.__tutor.battle(), zones: (window.__tsGuard() || {}).zones || [] }; });
        const bub = await page.evaluate(() => { const e = document.querySelector('.tu-bub'); if (!e || e.hidden) return null; const st = document.getElementById('ts-stage').getBoundingClientRect(), z = st.width / 1600, r = e.getBoundingClientRect(); return { x: (r.left - st.left) / z, y: (r.top - st.top) / z, w: r.width / z, h: r.height / z }; });
        check('点"啾比有话"：收起的提示重新出来、小签收起、气泡不进保护区', op.tu.current === tu0.current && !op.badge && !!bub && !inZ(bub, op.zones), { op, bub });
        await c.shot('21_tutor_badge_open');
      }
    }
    await page.evaluate(() => { window.__tutor.store.resetTips(); history.replaceState(null, '', location.pathname); });
  }

  /* ---------------- I 能力牌脚下小标（合体技引导 v2 · Q4，局内 UI 岗 2026-11-22；数据 selectors.powerList） ---------------- */
  {
    await page.evaluate(() => window.__run.quickBattle('H1', { seed: 3 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'H1', null, { timeout: 30000 });
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    const d0 = await page.evaluate(() => window.__ts.config().decks);
    await page.evaluate((d0) => window.__ts.restart({ seed: 3, decks: { p1: ['swordMomentum', 'swordMomentum', 'starRule', d0.p1[0], d0.p1[1]], p2: ['ammoBelt', 'flameRounds', d0.p2[0], d0.p2[1], d0.p2[2]] } }), d0);
    await idle(page);
    const plays = await page.evaluate(async () => {
      const S = window.__ts.state(), out = [];
      for (const pid of ['p1', 'p2']) for (const c of S.players[pid].hand) if (['swordMomentum', 'starRule', 'ammoBelt', 'flameRounds'].includes(c.id)) { const r = window.__ts.dispatch({ type: 'playCard', pid, uid: c.uid, target: null }); await window.__ts.idle(); out.push(c.id + ':' + (r && r.ok !== false)); }
      return out;
    });
    check('能力牌打出（2 张星辉剑势 + 星律 / 弹链 + 烈焰弹头）', plays.length === 5 && plays.every((x) => /:true$/.test(x)), plays);
    await page.evaluate(() => window.__ts.speed(1));
    await idle(page); await park(page); await page.waitForTimeout(300);
    const wi = await worldItems(page);
    const pw = wi ? wi.filter((o) => o.type === 'chip' && /^pw/.test(o.key) && o.visible).map((o) => ({ ref: o.ref, key: o.key, text: o.text, x: o.x, y: o.y, w: o.w, h: o.h }))
      : await page.evaluate(() => [...document.querySelectorAll('.ts-hud-chip.is-power')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => ({ ref: e.closest('[data-ref]').dataset.ref, key: 'pw:' + e.dataset.power, text: e.textContent })));
    const sw = pw.find((o) => o.ref === 'p1' && o.key === 'pw:swordMomentum');
    check('能力小标：并进打出者脚下状态行（世界层同一套），同名合成一枚、层数 2', !!sw && sw.text === '2' && pw.filter((o) => o.ref === 'p1').length === 2 && pw.filter((o) => o.ref === 'p2').length === 2, pw);
    check('能力小标在手牌上沿之上、舞台之内', pw.every((o) => o.y == null || (o.y + o.h <= 676 && o.x >= 0 && o.x + o.w <= 1600)), pw);
    const sp = await worldPoint(page, 'chip', 'p1', 'pw:swordMomentum');
    if (sp && !sp.dom) {
      await page.mouse.move(sp.x, sp.y, { steps: 3 }); await page.waitForTimeout(250);
      const tx = await page.evaluate(() => { const t = document.querySelector('.ts-hud-tip'); return t && getComputedStyle(t).display !== 'none' ? t.textContent : ''; });
      check('悬停能力小标：名字 ×层数 + 合计效果 + 整场有效', /星辉剑势 ×2/.test(tx) && /整场有效/.test(tx), tx);
    } else warn('能力小标没取到世界层命中点（DOM 回落），跳过悬停检查', sp);
    await c.shot('22_power_chips');
    await park(page);
  }

  await checkErrors(page, 'battle_play');
  check('全程没有节拍超时告警', con.beat.length === 0, con.beat.slice(0, 3));
  if (con.warn.length) warn(`控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 5));
  summary('battle_play');
}
