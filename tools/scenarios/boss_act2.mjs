/* 第二幕三位首领（第二幕首领岗 2026-11-21）：衡 B2 / 环暮 B2b / 千灯 B2c 各打到阶段切换和合体技。
 * 运行：node tools/run.mjs boss_act2（再 W=1600 H=900 跑一次）。一个浏览器，约 2–3 分钟。
 * 做法（同 boss_constellation，玩法系统/范例 #14）：局内入口 __run.quickBattle(enc, {kind:'boss'}) 开战（首领登场切入），
 *   重开成大生命（只为让规划的指令一定走得到阶段二），node 侧用同一份 core 规划指令（tools/integ/boss_plan.mjs），浏览器 __ts.dispatch 逐条回放；
 *   转阶段那条、合体技那一下 speed 1 真播并截图；合体按钮用真鼠标点（热座一键替两人按下）。
 * 每位都查：首领登场切入出现、阶段一 / 阶段二首领是骨骼演员（程序占位，data-skel）而不是灰盒、转阶段后星位盘开盘、合体技切入 + comboFire（阶段二最大生命 22%）、
 *   浏览器校验和 = node 重算、回放校验一致、__errors 为空。
 * 专属检查：环暮 —— 头像状态行有「昼面」圆点（颜色 = 朝昼面的角色）、昼面的人瞄准时预览算式带「昼鳞」、敌方回合后星位盘标签顺时针转了一格；
 *           千灯 —— 状态行灯数 = 规则灯数、意图数字随灯数（灯火拳 = 招式表基础 + 灯数）、阶段二灯数 4。 */
import * as core from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { enemyUiAudit, auditLine, dragHitAudit, chargeAudit } from './enemy_ui_lib.mjs';
import { check, summary, watchConsole, checkErrors, idle, state, events, hitPoint, park, waitCond, clickSel, hoverSel, cardSel, hitSel, worldPoint } from './battle_lib.mjs';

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
    mode: btn ? btn.getAttribute('data-mode') : null, title: p ? (p.querySelector('.ts-const-title') || {}).textContent : '',
  };
});
/** 敌人的演员：骨骼演员挂 data-skel（程序占位 / 生图），灰盒没有。 */
const actorOf = (page, ref) => page.evaluate((ref) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${ref}"]`); return a ? { skel: a.getAttribute('data-skel') } : null; }, ref);
/** 某敌人状态行里某个状态键的小标：{text, dot: 'p1'|'p2'|null}。 */
const chipOf = (page, ref, key) => page.evaluate(([ref, key]) => {
  // 世界层（GPU）在画时：状态小标画在舞台上，读渲染器清单（世界层迁 GPU 2026-11-21）
  const wd = window.__tsStage && window.__tsStage.world;
  if (wd && wd.active()) { const o = wd.debugList().find((x) => x.type === 'chip' && x.ref === ref && x.key === key && x.visible); return o ? { text: o.text, dot: o.dot } : null; }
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
  { enc: 'B2', name: '守门者·衡', body: 'hengUnion', combo: '天平归零' },
  { enc: 'B2b', name: '守门者·环暮', body: 'huanmu', combo: '晨昏归位' },
  { enc: 'B2c', name: '守门者·千灯', body: 'qiandeng', combo: '万家灯火' },
];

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
    if (T === 'B2b') {
      const e = S.enemies.find((x) => x.key === 'huanmu');
      const ch = await chipOf(page, e.id, 'day');
      check('环暮：状态行「昼面」圆点 = 朝昼面的角色', ch && ch.dot === e.day, { chip: ch, day: e.day });
      // 昼面的人瞄准环暮：预览算式带「昼鳞」
      const p = S.players[e.day], atk = p.hand.find((x) => { const d = core.CARDS[x.id]; return d && d.dmg && !d.aoe && d.cost <= p.energy; });
      if (atk) {
        await page.evaluate((pid) => window.__ts.switchTo(pid), e.day);   // 先切到昼面的人（切换可能延后，等空闲后本机才是他）
        await idle(page);
        await page.evaluate(() => window.__ts.speed(1));
        await clickSel(page, cardSel(e.day, atk.uid));   // 真鼠标：点牌 → 指向环暮（预估标签只在拖 / 选中瞄准时贴出来）
        await page.waitForTimeout(150);
        await hoverSel(page, hitSel(e.id), 10);
        await page.waitForTimeout(250);
        const v = await page.evaluate(() => window.__ts.vm());
        const pv = v.aim && v.aim.preview && v.aim.preview[e.id];
        const calc = await page.evaluate(() => { const t = document.querySelector('.ts-card-tag'); const el = t && t.querySelector('.ts-card-calc'); return t && getComputedStyle(t).display !== 'none' && el ? el.textContent : ''; });
        check('环暮：昼面的人瞄准时 core 预览带「昼鳞」项（Σ 分解 = 伤害）', pv && pv.parts && pv.parts.some((x) => x.k === 'dayScale') && pv.parts.reduce((s, x) => s + x.v, 0) === pv.dmg, pv);
        check('环暮：预估标签的算式写出「昼鳞」（与 core 一致）', calc.includes('昼鳞') && calc === (pv && pv.calc), { calc, core: pv && pv.calc });
        await page.evaluate(() => window.__ts.speed(1));
        await c.shot(`${T}_02_dayscale_preview`);
        await page.keyboard.press('Escape');   // 取消选中
        await park(page);
        await page.evaluate(() => window.__ts.speed(0));
        await idle(page);
      }
      // 环暮第一阶段的第四招是日落之咬。走完前三轮，实测玩家悬停时看到的本回合加成。
      const endTurns = ['p1', 'p2', 'p1', 'p2', 'p1', 'p2'].map(pid => ({ type: 'endTurn', pid }));
      const rejected = await replay(page, endTurns);
      const sunset = (await state(page)).enemies.find(x => x.id === e.id);
      check('环暮：双方结束前三轮后进入日落之咬检定', !rejected && sunset?.intent?.move === 'sunset', sunset?.intent);
      const point = await worldPoint(page, 'intent', e.id);
      check('环暮：日落之咬的意图牌可被指针命中', !!point, point);
      if (point) {
        await page.mouse.move(point.x, point.y, { steps: 6 });
        const tip = page.locator('.ts-hud-tip:visible').filter({ hasText: '锻星引爆' });
        const shown = await tip.waitFor({ timeout: 4000 }).then(() => true, () => false);
        const detail = shown ? await tip.innerText() : '';
        check('环暮：悬停日落之咬显示锻星引爆每层额外造成 6 点首段伤害', detail.includes('每层额外造成 6 点首段伤害'), detail);
        await c.shot('B2b_sunset_forge');
        await park(page);
      }
    }
    if (T === 'B2c') {
      const e = S.enemies.find((x) => x.key === 'qiandeng');
      const ch = await chipOf(page, e.id, 'lamps');
      check('千灯：状态行灯数 = 规则灯数', ch && ch.text === String(e.lamps), { chip: ch, lamps: e.lamps });
      const fb = core.ENEMIES.qiandeng.moves.fist.dmg;
      check(`千灯：灯火拳意图 = ${fb} + 灯数`, e.intent && e.intent.move === 'fist' && e.intent.dmg === fb + e.lamps, e.intent);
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
    if (T === 'B2c') check('千灯：灯落后灯数 4', body.lamps === 4, body.lamps);
    await c.shot(`${T}_04_board`);
    // 战斗视觉岗 2026-11-21（制作人反馈 #5）：阶段二开盘后（星位盘面板在右上）敌人名字 / 血条 / 状态行 / 意图牌不被手牌、HUD、面板挡住；拖牌时每只敌人的落点点得到
    { const ua = await enemyUiAudit(page); check(`${T}：阶段二开盘后敌人信息不被挡`, ua.bad.length === 0, auditLine(ua)); const dh = await dragHitAudit(page); check(`${T}：阶段二拖牌落点点得到、不误出牌`, dh.ok && !dh.dispatched, dh); const ca = await chargeAudit(page); check(`${T}：蓄力技意图牌 / 浮窗一致（倒计时、打断条件、星锁）`, ca.bad.length === 0, ca.list.length ? ca : '（这一刻没有蓄力窗口）'); await park(page); }
    // 环暮：敌方回合后标签顺时针转一格（规划里第一次敌方回合之后看）
    await page.evaluate(() => window.__ts.speed(0));
    const restUnlock = P.cmds.slice(P.at.open, P.at.fire - 2);   // 合体指令（两条）之前
    if (T === 'B2b') {
      const lb0 = info.labels.slice();
      const k = restUnlock.findIndex((x, i) => x.type === 'endTurn' && restUnlock.slice(0, i).some((y) => y.type === 'endTurn' && y.pid !== x.pid));
      if (k >= 0) {
        bad = await replay(page, restUnlock.slice(0, k + 1));
        await park(page);
        const S1 = await state(page);
        info = await boardInfo(page);
        const want = core.selectors.constellationView(S1).slots.map((s) => s.label);
        check('环暮：敌方回合后星位盘标签 = 规则（顺时针转一格）', S1.const.rot >= 1 && info.labels.join('') === want.join('') && info.labels.join('') !== lb0.join(''), { before: lb0, after: info.labels, rot: S1.const.rot });
        await c.shot(`${T}_05_rotated`);
        bad = await replay(page, restUnlock.slice(k + 1));
      } else bad = await replay(page, restUnlock);
    } else bad = await replay(page, restUnlock);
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
    // 星锁 = 打断（战斗视觉岗 2026-11-22）：点之前开始盯世界层的"打断！"浮签
    const breakSeen = page.evaluate(() => new Promise((res) => { const t0 = performance.now(); const f = () => { const wd = window.__tsStage && window.__tsStage.world; if (wd && wd.debugList().some((o) => o.type === 'num' && o.text === '打断！')) return res(true); if (performance.now() - t0 > 6000) return res(false); setTimeout(f, 40); }; f(); }));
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
    check(`${T}：comboFire「${B.combo}」= 阶段二最大生命 × RULES.comboPct[2] × 招式倍率（v1.8）`, fire && fire.name === B.combo && fire.dmg === Math.floor(boss0.maxHp * core.RULES.comboPct[2] * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { fire, maxHp: boss0.maxHp });
    const boss2 = S2.enemies.find((e) => e.id === boss0.id);
    check(`${T}：首领掉合体技伤害（或被打倒）`, !boss2.alive || boss0.hp - boss2.hp === Math.floor(boss0.maxHp * core.RULES.comboPct[2] * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { before: boss0.hp, after: boss2.hp });
    if (T === 'B2c') check('千灯：万家灯火熄灭全部灯', !boss2.alive || boss2.lamps === 0, boss2.lamps);
    if (fire && fire.kind === 'lock' && boss2.alive) {
      check(`${T}：星锁打断——"打断！"浮签出现`, await breakSeen);
      check(`${T}：星锁打断——首领失衡、意图显示「失衡」`, !!boss2.dazed && !!(boss2.intent && boss2.intent.dazed), { dazed: boss2.dazed, intent: boss2.intent });
    } else await breakSeen;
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
  summary('boss_act2');
}
