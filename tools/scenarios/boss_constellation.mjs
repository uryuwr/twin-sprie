/* 首领星位盘 + 合体技（星位盘岗 2026-11-21）
 * 运行：node tools/run.mjs boss_constellation（再 W=1600 H=900 跑一次）
 * 做法：用局内入口 __run.quickBattle('B1', {kind:'boss'}) 开伊瑟战，重开成大生命（只为让规划的指令一定走得到阶段二），
 *       指令序列在 node 侧用同一份 core 现算（tools/integ/boss_plan.mjs），浏览器里 __ts.dispatch 逐条回放；关键几步 speed 1 真播并截图；
 *       合体按钮用真鼠标点（热座一键替两人按下），切入演出播完后核对规则结果与 node 侧校验和。
 * 覆盖：开盘前没有星位盘 → 阶段二开盘（世界层 data-gpu / 面板 / 费用字数 = 星位数）→ 选中牌有星位预览（费用字 data-pv）
 *       → 点亮 / 连星（面板进度、亮星 = 规则状态）→ 解锁后按钮可按 → 点按钮 → comboFire、首领掉 22% 阶段二生命、按钮变"已发动"
 *       → 回放校验一致、浏览器校验和 = node 校验和、__errors 为空。 */
import * as core from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { check, summary, watchConsole, checkErrors, idle, state, vmOf, events, hitPoint, park, waitCond } from './battle_lib.mjs';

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
const boardInfo = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-ts="constBoard"]'), p = document.querySelector('[data-ts="constPanel"]'), btn = document.querySelector('[data-ts="comboBtn"]');
  const vis = (el) => !!el && el.style.display !== 'none' && el.getBoundingClientRect().width > 0;
  return {
    board: vis(b), panel: vis(p), gpu: !!(b && b.querySelector('svg[data-gpu]')),
    labels: b ? b.querySelectorAll('.ts-const-lb').length : 0, lit: b ? b.querySelectorAll('.ts-const-lb[data-lit]').length : 0,
    pv: b ? b.querySelectorAll('.ts-const-lb[data-pv]').length : 0,
    mode: btn ? btn.getAttribute('data-mode') : null, text: btn ? btn.textContent : '', prog: p ? (p.querySelector('.ts-const-prog') || {}).textContent : '',
  };
});

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 1 }));
  await page.waitForFunction(() => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === 'B1', null, { timeout: 30000 });
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  let info = await boardInfo(page);
  check('伊瑟阶段一：没有星位盘、面板藏着', !info.board && !info.panel, info);
  // 大生命重开（规划的指令一定走得到阶段二；其余配置原样）；node 侧先挑一个"打到解锁之前首领没死"的种子
  const cfg0 = await page.evaluate(() => window.__ts.config());
  let seed = 5, P = null;
  for (let s = 5; s < 60; s++) {
    const q = planBoss(Object.assign({}, cfg0, { seed: s, hp: { p1: 400, p2: 400 } }), { until: 'unlock' });
    if (q.at.open > 0 && q.at.unlock > q.at.open) { seed = s; break; }
  }
  await page.evaluate((seed) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed }), seed);
  await idle(page);
  const cfg = await page.evaluate(() => window.__ts.config());
  P = planBoss(cfg, { until: 'unlock' });
  check('node 侧规划：走到阶段二开盘、合体技解锁', P.at.open > 0 && P.at.unlock > P.at.open, P.at);
  // 回放到开盘那条之前，开盘那条 speed 1 真播
  let bad = await replay(page, P.cmds.slice(0, P.at.open - 1));
  check(`回放前 ${P.at.open - 1} 条指令全部被接受`, !bad, bad);
  await page.evaluate(() => window.__ts.speed(1));
  await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[P.at.open - 1]);
  await idle(page, 30000);
  await park(page);
  info = await boardInfo(page);
  const S0 = await state(page);
  check('阶段二开盘：星位盘层与面板显示、统一渲染世界层接管（svg data-gpu）', info.board && info.panel && info.gpu, info);
  check('费用字数 = 盘上星位数', S0.const && info.labels === S0.const.lit.length, { labels: info.labels, n: S0.const && S0.const.lit.length });
  check('解锁前合体按钮锁着', info.mode === 'locked', info);
  await c.shot('01_board_open');
  // 回放到解锁那条之前；选中下一条要打的牌看预览
  await page.evaluate(() => window.__ts.speed(0));
  bad = await replay(page, P.cmds.slice(P.at.open, P.at.unlock - 1));
  check('回放到解锁前全部被接受', !bad, bad);
  const last = P.cmds[P.at.unlock - 1] || {};
  if (last.uid) {
    await page.evaluate((cmd) => { window.__ts.switchTo(cmd.pid); }, last);
    await idle(page);
    await page.evaluate((cmd) => { window.__ts.emit('select', { pid: cmd.pid, uid: cmd.uid }); window.__ts.emit('aim', { pid: cmd.pid, uid: cmd.uid, target: cmd.target ?? cmd.owner ?? null }); }, last);
    await idle(page);
    info = await boardInfo(page);
    check('选中牌：费用字出现星位预览（data-pv）', info.pv >= 1, info);
    await c.shot('02_star_preview');
  }
  // 解锁那条 speed 1 真播（连星成立 → 合体技解锁）
  await page.evaluate(() => window.__ts.speed(1));
  await page.evaluate((cmd) => window.__ts.dispatch(cmd), last);
  await waitCond(page, () => !!document.querySelector('.ts-const-float'), null, 4000);
  await c.shot('03_form_flash');
  await idle(page, 30000);
  await park(page);
  info = await boardInfo(page);
  const S1 = await state(page);
  check('连星后：合体技解锁、按钮可按', S1.const.unlocked && !S1.const.used && info.mode === 'ready', info);
  check('亮着的费用字 = 规则状态里的亮星', info.lit === S1.const.lit.filter(Boolean).length, { dom: info.lit, rule: S1.const.lit.filter(Boolean).length });
  await c.shot('04_unlocked');
  // 真鼠标点合体按钮（热座：一键替两人按下）
  const boss0 = S1.enemies.find((e) => e.id === S1.const.eid);
  const pt = await hitPoint(page, '[data-ts="comboBtn"]');
  check('合体按钮点得到（elementFromPoint 落在按钮上）', !!pt, pt);
  if (pt) {
    await page.mouse.click(pt.x, pt.y);
    const sawCutin = await waitCond(page, () => { const r = document.querySelector('.ts-ci'); return !!(r && !r.hidden) || !!(window.__cutin && window.__cutin.busy()); }, null, 2500);
    await page.waitForTimeout(500);
    await c.shot('05_combo_cutin');
    check('合体技切入演出出现（切入演出岗的视图）', sawCutin);
    await idle(page, 30000);
  }
  const S2 = await state(page);
  const boss2 = S2.enemies.find((e) => e.id === S2.const.eid);
  const evs = await events(page);
  const fire = evs.find((e) => e.type === 'comboFire');
  const want = Math.floor(boss0.maxHp * core.RULES.comboPct[1] * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1));   // v1.8：× 按连星配色定的招式倍率
  check('comboFire：两人、名字「双星启门」', fire && fire.by.length === 2 && fire.name === '双星启门', fire);
  check(`合体技伤害 = 阶段二最大生命 22% × 招式倍率（${want}）`, !boss2.alive || boss0.hp - boss2.hp === want, { before: boss0.hp, after: boss2.hp });
  info = await boardInfo(page);
  check('发动后按钮显示已发动', info.mode === 'used', info);
  await c.shot('06_after_combo');
  // node 侧：同一序列 + 两条合体指令 → 校验和一致
  const log = await page.evaluate(() => window.__ts.log());
  const r = core.createBattle(JSON.parse(JSON.stringify(cfg)));
  for (const cmd of log) core.apply(r.state, cmd);
  const sumB = await page.evaluate(() => window.__ts.checksum());
  check('浏览器校验和 = node 按同一指令序列重算的校验和', core.checksum(r.state) === sumB, { node: core.checksum(r.state), browser: sumB });
  const rc = await page.evaluate(() => window.__ts.replayCheck());
  check('回放校验（config + log）一致', rc.ok, rc);
  await checkErrors(page, '星位盘场景');

  // 第一幕轮换首领：苍翼（翼风之后高空，状态行显示）/ 孢冠（三个敌方回合后长出孢囊，站在宿主身前）
  for (const [enc, turns, shot] of [['B1b', 1, '07_skywing_high'], ['B1c', 3, '08_spore_pod']]) {
    await page.evaluate((enc) => window.__run.quickBattle(enc, { kind: 'boss', seed: 2 }), enc);
    await page.waitForFunction((enc) => window.__ts && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 });
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    await page.evaluate(() => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 2 }));
    await idle(page);
    for (let t = 0; t < turns; t++) { await replay(page, [{ type: 'endTurn', pid: 'p1' }, { type: 'endTurn', pid: 'p2' }]); }
    await park(page);
    const St = await state(page);
    if (enc === 'B1b') {
      // 双口径：世界层（GPU）在画时看渲染器清单里的状态小标（key high），否则看 DOM 状态行的图标（世界层迁 GPU 2026-11-21，星位盘岗同意）
      const chip = await page.evaluate(() => { const wd = window.__tsStage && window.__tsStage.world; if (wd && wd.active()) return wd.debugList().some((o) => o.type === 'chip' && o.key === 'high' && o.visible); return [...document.querySelectorAll('.ts-hud-chip')].some((c) => /高空/.test(c.getAttribute('aria-label') || c.title || c.textContent || '') || c.querySelector('.ts-hud-ic-high')); });
      check('苍翼：翼风之后高空（规则状态 + 状态行图标）', St.enemies[0].high === 1 && chip, { high: St.enemies[0].high, chip });
    } else {
      const pod = St.enemies.find((e) => e.key === 'sporePod' && e.alive);
      const pos = pod ? await page.evaluate((id) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${id}"]`); const b = a && a.getBoundingClientRect(); return b ? { x: b.x + b.width / 2, y: b.y + b.height } : null; }, pod.id) : null;
      const host = pod ? await page.evaluate((pid) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${pid}"]`); const b = a && a.getBoundingClientRect(); return b ? { x: b.x + b.width / 2, y: b.y + b.height } : null; }, pod.host) : null;
      check('孢冠：生长后孢囊长在宿主身前（同一侧、在宿主右边不远处）', !!(pod && pos && host && pos.x > host.x && pos.x - host.x < 200), { pod: pod && pod.host, pos, host });
    }
    await c.shot(shot);
    await checkErrors(page, enc + ' 场景');
  }

  // 第一幕轮换首领的生图演员（技术美术 2026-11-21）：苍翼 cangyi（高空姿态、俯冲 attack_dive）、孢冠 baoguan → 阶段二 baoguan2（伞盖展开 + 孢子喷发）
  const actorInfo = (ref) => page.evaluate((ref) => {
    const r = globalThis.__tsActorRenderer, a = r && r.actors.find((x) => x.ref === ref);
    const el = document.querySelector(`[data-ts="actor"][data-ref="${ref}"]`);
    return a ? { id: a.id, action: a.action, mode: a._dbg.S.mode, modeK: a._dbg.S.modeK, skel: el && el.getAttribute('data-skel') } : { none: true, skel: el && el.getAttribute('data-skel') };
  }, ref);
  {
    await page.evaluate(() => window.__run.quickBattle('B1b', { kind: 'boss', seed: 2 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'B1b', null, { timeout: 30000 });
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    await page.evaluate(() => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 2 }));
    await idle(page);
    const e0 = (await state(page)).enemies[0];
    let ai = await actorInfo(e0.id);
    check('苍翼换成生图演员 cangyi（不再借猎鹰）', ai.id === 'cangyi' && ai.skel === 'cangyi', ai);
    check('苍翼开场在低空：姿态为空', !ai.mode, ai);
    // 翼风（速度 1 真播）→ 高空：演员姿态渐变到 high
    await page.evaluate(() => window.__ts.speed(1));
    await replay(page, [{ type: 'endTurn', pid: 'p1' }, { type: 'endTurn', pid: 'p2' }]);
    await idle(page, 30000);
    await page.waitForTimeout(600);
    ai = await actorInfo(e0.id);
    check('翼风之后高空：演员姿态 high 到位（modeK 1）', ai.mode === 'high' && ai.modeK === 1, ai);
    await park(page);
    await c.shot('09_cangyi_high');
    // 灼烧附着贴剪影：直接给特效引擎一个 6 层灼烧，看着色器拿到边缘火、截一张（高空姿态下）
    const burn = await page.evaluate(async (id) => {
      const v = window.__tsStage && window.__tsStage.vfx; if (!v || !v.setUnit) return { skip: true };
      v.setUnit(id, { burn: 6 }); if (window.__tsStage.kick) window.__tsStage.kick();
      await new Promise((r) => setTimeout(r, 500));
      const f = v.unitFx(id); return { burn: f && f.burn };
    }, e0.id);
    check('苍翼灼烧附着：着色器拿到边缘火强度（贴连续网格剪影）', burn.skip || burn.burn > 0, burn);
    await c.shot('09b_cangyi_burn');
    await page.evaluate((id) => { const v = window.__tsStage && window.__tsStage.vfx; if (v && v.setUnit) v.setUnit(id, null); }, e0.id);
    // 俯啄（高空）、卷风（落回低空）速度 0 跳过；第 4 招 ✦ 俯冲速度 1 真播，抓俯冲中间帧
    await page.evaluate(() => window.__ts.speed(0));
    await replay(page, [{ type: 'endTurn', pid: 'p1' }, { type: 'endTurn', pid: 'p2' }, { type: 'endTurn', pid: 'p1' }, { type: 'endTurn', pid: 'p2' }]);
    await idle(page);
    const iv = (await state(page)).enemies[0].intent;
    ai = await actorInfo(e0.id);
    check('卷风之后落回低空：姿态退回空', !ai.mode || ai.modeK === 0, ai);
    check('下一招是 ✦ 俯冲', iv && iv.move === 'dive', iv);
    await page.evaluate(() => window.__ts.speed(1));
    await page.evaluate(() => { window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }); });
    const saw = await waitCond(page, (ref) => { const a = globalThis.__tsActorRenderer.actors.find((x) => x.ref === ref); return !!(a && a.action === 'attack_dive' && a._dbg.S.pt > 0.55); }, e0.id, 12000);
    check('俯冲播的是 attack_dive（按招式选动作）', saw, saw);
    if (saw) await c.shot('10_cangyi_dive');
    await idle(page, 30000);
    await checkErrors(page, '苍翼演员');
  }
  {
    await page.evaluate(() => window.__run.quickBattle('B1c', { kind: 'boss', seed: 2 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enc === 'B1c', null, { timeout: 30000 });
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    await page.evaluate(() => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 2 }));
    await idle(page);
    // 速度 0 打到孢冠阶段一只剩 ≤ 40 生命（每回合两人把能打的牌都打在它身上，再结束回合）
    const pre = await page.evaluate(async () => {
      const bossOf = () => window.__ts.state().enemies.find((e) => e.key === 'sporeQueen');
      for (let turn = 0; turn < 30; turn++) {
        for (const pid of ['p1', 'p2']) {
          for (const h of window.__ts.state().players[pid].hand.slice()) {
            const b = bossOf();
            if (b.hp <= 10 || b.phase >= 2) break;
            window.__ts.dispatch({ type: 'playCard', pid, uid: h.uid, target: b.id });
            await window.__ts.idle();
          }
        }
        if (bossOf().hp <= 10 || bossOf().phase >= 2) break;
        window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); window.__ts.dispatch({ type: 'endTurn', pid: 'p2' });
        await window.__ts.idle();
      }
      const b = bossOf();
      return { hp: b.hp, phase: b.phase };
    });
    check('速度 0 把孢冠阶段一打到 ≤ 10 生命（还在阶段一）', pre.phase === 1 && pre.hp <= 10, pre);
    const S1 = await state(page), boss = S1.enemies.find((e) => e.key === 'sporeQueen');
    let ai = await actorInfo(boss.id);
    check('孢冠阶段一换成生图演员 baoguan（闭伞）', ai.id === 'baoguan', ai);
    await park(page);
    await c.shot('11_baoguan_closed');
    const before = await page.evaluate(() => { const v = window.__tsStage && window.__tsStage.vfx; return v ? v.spawned().DOT || 0 : -1; });
    await page.evaluate(() => window.__ts.speed(1));
    // 转阶段可能发生在敌方回合开始的灼烧结算里（v1.8 各幕生命倍率后更常见），变身动作会在 idle() 期间播完：先装一个只读观察器记下"播过 transform"
    await page.evaluate((bid) => { window.__bcTf = false; const t = setInterval(() => { const a = globalThis.__tsActorRenderer && globalThis.__tsActorRenderer.actors.find((x) => x.ref === bid); if (a && a.id === 'baoguan2' && a.action === 'transform' && a._dbg.S.pt > 0.3) { window.__bcTf = true; clearInterval(t); } }, 40); setTimeout(() => clearInterval(t), 60000); }, S1.enemies.find((e) => e.key === 'sporeQueen').id);
    const played = await page.evaluate(async (bid) => {
      const tried = [];
      for (let turn = 0; turn < 6; turn++) {
        for (const pid of ['p1', 'p2']) {
          for (const h of window.__ts.state().players[pid].hand.slice()) {
            const e = window.__ts.state().enemies.find((x) => x.id === bid);
            if (e.phase >= 2) return { pid, tried, hp: e.hp };
            const r = window.__ts.dispatch({ type: 'playCard', pid, uid: h.uid, target: bid });
            tried.push(h.id + ':' + (r && r.ok === false ? 'x' : 'ok'));
            if (r && r.ok !== false) await new Promise((res) => setTimeout(res, 120));   // 演出起头就换造型，不等整段播完
            if (window.__ts.state().enemies.find((x) => x.id === bid).phase >= 2) return { pid, id: h.id, tried };
          }
        }
        await window.__ts.idle();
        window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }); window.__ts.dispatch({ type: 'endTurn', pid: 'p2' });
        await window.__ts.idle();
        tried.push('|');
      }
      const e = window.__ts.state().enemies.find((x) => x.id === bid);
      return { fail: true, tried, hp: e.hp, maxHp: e.maxHp, phase: e.phase };
    }, boss.id);
    check('出攻击牌把孢冠打进阶段二', !!played && !played.fail, played);
    const swapped = await waitCond(page, (bid) => { const a = globalThis.__tsActorRenderer.actors.find((x) => x.ref === bid); return !!(window.__bcTf || (a && a.id === 'baoguan2' && a.action === 'transform' && a._dbg.S.pt > 0.3)); }, boss.id, 12000);
    check('阶段二换成 baoguan2 并播 transform（伞盖展开）', swapped, await actorInfo(boss.id));
    if (swapped) await c.shot('12_baoguan_bloom_transform');
    const after = await page.evaluate(() => { const v = window.__tsStage && window.__tsStage.vfx; return v ? v.spawned().DOT || 0 : -1; });
    check('转阶段喷出孢子粒子（GPU 特效池 DOT ≥ 30）', before < 0 || after - before >= 30, { before, after });
    await idle(page, 30000);
    await park(page);
    await c.shot('13_baoguan_bloom');
    await checkErrors(page, '孢冠演员');
  }
  check('控制台没有报错', con.error.length === 0, con.error.slice(0, 3));
  summary('boss_constellation');
}
