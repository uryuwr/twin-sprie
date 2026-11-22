/* 第三幕三位首领（第三幕首领岗 2026-11-21）：缄 B3 / 千须 B3b / 霜冠 B3c 各打到阶段切换和合体技。
 * 运行：node tools/run.mjs boss_act3（再 W=1600 H=900 跑一次）。一个浏览器，约 2–3 分钟。做法同 boss_act2（node 侧 boss_plan 规划、浏览器回放、
 *   转阶段与合体技 speed 1 真播、真鼠标点合体按钮）。
 * 每位都查：首领登场切入、阶段一 / 阶段二首领是骨骼演员（程序占位 data-skel，不是灰盒）、转阶段后星位盘开盘、合体技切入 + comboFire
 *   = 阶段二最大生命 × RULES.comboPct[3]、浏览器校验和 = node 重算、回放校验一致、__errors 为空。
 * 专属检查：缄 —— 开场 3 片冰甲是骨骼演员、暗星盘开盘时只有中心显形（6 个费用字是 '?'）、点亮后显形的费用字 = 规则；
 *           千须 —— 玩家头像状态行的「拖拽」小标 = 规则拖拽层数；霜冠 —— 雪牙是骨骼演员、玩家「霜痕」小标 = 规则层数。 */
import * as core from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { enemyUiAudit, auditLine, dragHitAudit, chargeAudit } from './enemy_ui_lib.mjs';
import { check, summary, watchConsole, checkErrors, idle, state, events, hitPoint, park, waitCond, clickSel, hoverSel, cardSel, hitSel } from './battle_lib.mjs';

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
    board: vis(b), panel: vis(p),
    labels: b ? [...b.querySelectorAll('.ts-const-lb')].map((x) => x.textContent) : [],
    visLabels: b ? [...b.querySelectorAll('.ts-const-lb')].filter((x) => getComputedStyle(x).display !== 'none' && getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().width > 0).length : 0,
    mode: btn ? btn.getAttribute('data-mode') : null, title: p ? (p.querySelector('.ts-const-title') || {}).textContent : '',
  };
});
/** 敌人的演员：骨骼演员挂 data-skel（程序占位 / 生图），灰盒没有。 */
const actorOf = (page, ref) => page.evaluate((ref) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${ref}"]`); return a ? { skel: a.getAttribute('data-skel') } : null; }, ref);
/** 某敌人状态行里某个状态键的小标：{text, dot: 'p1'|'p2'|null}。 */
const chipOf = (page, ref, key) => page.evaluate(([ref, key]) => {
  const roots = [...document.querySelectorAll('[data-ref]')].filter((x) => x.getAttribute('data-ref') === ref);
  for (const r of roots) {
    const c = r.querySelector(`.ts-hud-chip[data-key="${key}"]`);
    if (!c || c.style.display === 'none' || getComputedStyle(c).display === 'none') continue;
    const d = c.querySelector('.ts-hud-chip-dot');
    const dv = d && getComputedStyle(d).display !== 'none' ? (d.classList.contains('ts-p1') ? 'p1' : d.classList.contains('ts-p2') ? 'p2' : '') : null;
    return { text: (c.querySelector('.ts-hud-chip-v') || {}).textContent || '', dot: dv };
  }
  return null;
}, [ref, key]);

const BOSSES = [
  { enc: 'B3', name: '守门者·缄', body: 'jian', combo: '破冰' },
  { enc: 'B3b', name: '守门者·千须', body: 'qianxu', combo: '断须' },
  { enc: 'B3c', name: '守门者·霜冠', body: 'hawk3', combo: '旧日誓约' },
];
/** 玩家头像状态行的某个小标（拖拽 / 霜痕）：没有就 null。 */
const pchip = (page, pid, key) => page.evaluate(([pid, key]) => {
  for (const r of document.querySelectorAll('[data-ref="' + pid + '"]')) {
    const c = r.querySelector('.ts-hud-chip[data-key="' + key + '"]');
    if (c && getComputedStyle(c).display !== 'none') return (c.querySelector('.ts-hud-chip-v') || {}).textContent || '';
  }
  return null;
}, [pid, key]);

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  for (const B of BOSSES) {
    const T = B.enc;
    // ① 首领登场（speed 1：切入演出岗的 boss 切入）
    await page.evaluate((enc) => window.__run.quickBattle(enc, { kind: 'boss', seed: 3 }), B.enc);
    await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, B.enc, { timeout: 30000 });
    const sawIntro = await waitCond(page, () => { const r = document.querySelector('.ts-ci'); return !!(r && !r.hidden && r.getBoundingClientRect().width > 0); }, null, 6000);
    await page.waitForTimeout(700);
    await c.shot(`${T}_01_intro`);
    check(`${T}：首领登场切入出现`, sawIntro);
    await idle(page, 30000);
    await page.evaluate(() => window.__ts.speed(0));
    await idle(page);
    let S = await state(page);
    const first = S.enemies.find((e) => e.alive && !e.part);
    const a1 = await actorOf(page, first.id);
    check(`${T}：阶段一首领是骨骼演员（程序占位，不是灰盒）`, !!(a1 && a1.skel), a1);
    check(`${T}：阶段一没有星位盘`, !(await boardInfo(page)).board);
    if (T === 'B3') {
      const arms = S.enemies.filter((x) => x.alive && x.key === 'iceArmor');
      const sk = await Promise.all(arms.map((a) => actorOf(page, a.id)));
      check('缄：开场 3 片冰甲都是骨骼演员', arms.length === 3 && sk.every((x) => x && x.skel), sk);
    }
    if (T === 'B3c') {
      const f = S.enemies.find((x) => x.alive && x.key === 'snowfang');
      const a = f ? await actorOf(page, f.id) : null;
      check('霜冠：雪牙在场、是骨骼演员', !!(f && a && a.skel), a);
    }
    // ② 大生命重开 → node 侧规划到合体技
    // 起始牌组没有 2 费牌，千灯 / 伊瑟式的盘连不出"2 费"星位：重开时每人加 3 张 2 费攻击（坠星烙印 ×2、破晓一击）
    const cfg0 = await page.evaluate(() => window.__ts.config());
    const plus = ['starBrand', 'dawnStrike', 'starBrand'];
    const decks = { p1: [...cfg0.decks.p1, ...plus], p2: [...cfg0.decks.p2, ...plus] };
    await page.evaluate((decks) => window.__ts.restart({ hp: { p1: 400, p2: 400 }, seed: 5, decks }), decks);
    await idle(page);
    const cfg = await page.evaluate(() => window.__ts.config());
    const P = planBoss(cfg, { until: 'combo', max: 900 });
    check(`${T}：node 侧规划走到转阶段开盘 → 合体技`, P.at.open > 0 && P.at.fire > P.at.open, P.at);
    if (!(P.at.open > 0 && P.at.fire > P.at.open)) continue;
    // ③ 回放到转阶段那条之前；那条 speed 1 真播（衡：两半都倒下 → 合衡；环暮 / 千灯：生命清零 → 阶段二）
    let bad = await replay(page, P.cmds.slice(0, P.at.open - 1));
    check(`${T}：回放到转阶段前全部被接受`, !bad, bad);
    await page.evaluate(() => window.__ts.speed(1));
    await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[P.at.open - 1]);
    await page.waitForTimeout(900);
    await c.shot(`${T}_03_phase`);
    await idle(page, 30000);
    await park(page);
    S = await state(page);
    const body = S.enemies.find((e) => e.key === B.body);
    let info = await boardInfo(page);
    check(`${T}：转阶段后星位盘开盘（面板 + 世界层）`, info.board && info.panel && body && (body.phase === 2 || B.body === 'hengUnion'), info);
    const a2 = body ? await actorOf(page, body.id) : null;
    check(`${T}：阶段二首领是骨骼演员`, !!(a2 && a2.skel), a2);
    if (T === 'B3') {
      const v = core.selectors.constellationView(S), shown = v.slots.filter((s) => !s.hidden).length;
      // 显形 = 开局可见（中心）∪ 亮星 ∪ 亮星的相邻星位（星光灭了重新变暗）
      const C = core.ENEMIES.jian.constellation, idx = (id) => C.slots.findIndex((s) => s.id === id), want = new Set([idx('c')]);
      S.const.lit.forEach((l, i) => { if (l) { want.add(i); for (const id of C.dark.adj[C.slots[i].id]) want.add(idx(id)); } });
      check('缄：暗星盘只显形星光附近的星位（可见费用签数 = 显形数 = 按亮星重算）', info.visLabels === shown && shown === want.size && JSON.stringify(S.const.seen) === JSON.stringify([...want].sort((x, y) => x - y)), { vis: info.visLabels, shown, seen: S.const.seen, lit: S.const.lit.map(Boolean) });
    }
    if (T === 'B3b' || T === 'B3c') {
      const key = T === 'B3b' ? 'drag' : 'frost';
      for (const pid of ['p1', 'p2']) {
        const v = S.players[pid][key] || 0, ch = await pchip(page, pid, key);
        check(`${T}：${pid} 的「${key === 'drag' ? '拖拽' : '霜痕'}」小标 = 规则（${v}）`, v ? ch === String(v) : ch === null, { chip: ch, v });
      }
    }
    await c.shot(`${T}_04_board`);
    // 战斗视觉岗 2026-11-21（制作人反馈 #5）：阶段二开盘后（星位盘面板在右上）敌人名字 / 血条 / 状态行 / 意图牌不被手牌、HUD、面板挡住；拖牌时每只敌人的落点点得到
    { const ua = await enemyUiAudit(page); check(`${T}：阶段二开盘后敌人信息不被挡`, ua.bad.length === 0, auditLine(ua)); const dh = await dragHitAudit(page); check(`${T}：阶段二拖牌落点点得到、不误出牌`, dh.ok && !dh.dispatched, dh); const ca = await chargeAudit(page); check(`${T}：蓄力技意图牌 / 浮窗一致（倒计时、打断条件、星锁）`, ca.bad.length === 0, ca.list.length ? ca : '（这一刻没有蓄力窗口）'); await park(page); }
    // 环暮：敌方回合后标签顺时针转一格（规划里第一次敌方回合之后看）
    await page.evaluate(() => window.__ts.speed(0));
    const restUnlock = P.cmds.slice(P.at.open, P.at.fire - 2);   // 合体指令（两条）之前
    bad = await replay(page, restUnlock);
    check(`${T}：回放到合体技前全部被接受`, !bad, bad);
    await park(page);
    S = await state(page);
    info = await boardInfo(page);
    check(`${T}：合体技已解锁、按钮可按`, S.const && S.const.unlocked && !S.const.used && info.mode === 'ready', { mode: info.mode, c: S.const && { u: S.const.unlocked, used: S.const.used } });
    // ④ 真鼠标点合体按钮（speed 1：合体技切入）
    const boss0 = S.enemies.find((e) => e.id === S.const.eid);
    await page.evaluate(() => window.__ts.speed(1));
    const pt = await hitPoint(page, '[data-ts="comboBtn"]');
    check(`${T}：合体按钮点得到`, !!pt, pt);
    if (pt) {
      await page.mouse.click(pt.x, pt.y);
      const sawCutin = await waitCond(page, () => { const r = document.querySelector('.ts-ci'); return !!(r && !r.hidden && r.getBoundingClientRect().width > 0); }, null, 3000);
      await page.waitForTimeout(600);
      await c.shot(`${T}_06_combo`);
      check(`${T}：合体技切入演出出现`, sawCutin);
      await idle(page, 30000);
    }
    const S2 = await state(page);
    const evs = await events(page);
    const fire = evs.filter((e) => e.type === 'comboFire').pop();
    check(`${T}：comboFire「${B.combo}」= 阶段二最大生命 × RULES.comboPct[3] × 招式倍率（v1.8）`, fire && fire.name === B.combo && fire.dmg === Math.floor(boss0.maxHp * core.RULES.comboPct[3] * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { fire, maxHp: boss0.maxHp });
    const boss2 = S2.enemies.find((e) => e.id === boss0.id);
    check(`${T}：首领掉合体技伤害（或被打倒）`, !boss2.alive || boss0.hp - boss2.hp === Math.floor(boss0.maxHp * core.RULES.comboPct[3] * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { before: boss0.hp, after: boss2.hp });
    if (T === 'B3b') check('千须：断须后两人拖拽清零', ['p1', 'p2'].every((pid) => !S2.players[pid].drag), S2.players);
    // ⑤ 校验和 / 回放
    const log = await page.evaluate(() => window.__ts.log());
    const r = core.createBattle(JSON.parse(JSON.stringify(cfg)));
    for (const cmd of log) core.apply(r.state, cmd);
    const sumB = await page.evaluate(() => window.__ts.checksum());
    check(`${T}：浏览器校验和 = node 重算`, core.checksum(r.state) === sumB, { node: core.checksum(r.state), browser: sumB });
    const rc = await page.evaluate(() => window.__ts.replayCheck());
    check(`${T}：回放校验一致`, rc.ok, rc);
    await checkErrors(page, `${T} 场景`);
  }
  check('控制台没有报错', con.error.length === 0, con.error.slice(0, 3));
  summary('boss_act3');
}
