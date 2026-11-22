/* 终幕首领（终幕首领规则程序岗 2026-11-21）：守关三选一 G4a（伊瑟 / 苍翼 / 孢冠三种回响各一次）/ G4b / G4c，与最终首领经纬 B4（三段）。
 * 运行：node tools/run.mjs boss_act4（再 W=1600 H=900 跑一次）。一个浏览器，约 4–5 分钟。只写不跑：浏览器由主 agent 统一串行跑。
 * 做法同 boss_act3（node 侧 tools/integ/boss_plan.mjs planBoss 规划、浏览器回放、转阶段与合体技 speed 1 真播、真鼠标点合体按钮）。
 * 开局：__run.quickBattle(遭遇) 开的是第一幕的局，但规则核心按遭遇的 act（ENCOUNTERS[enc].act = 4）取上限与合体技比例，不用造终幕的局；
 *       织机守卫的回响用 __ts.restart({ echo }) 换（控制器 normalize 已放行 echo）。
 * 每位都查：首领登场切入、阶段一首领是骨骼演员（data-skel，程序占位或生图）、规划走到开盘 → 合体技、开盘后星位盘面板 + 世界层、
 *   合体按钮点得到、合体技切入、comboFire = 规则（守关：阶段二最大生命 × 盘上 pct 22%；经纬：阶段三最大生命 × 20% / 四段全亮 25%）、
 *   浏览器校验和 = node 重算、回放校验一致、__errors 为空、控制台没有报错 / 没有"缺图标 / 缺关键词"警告。
 * 专属检查：织机守卫 —— 被动小标按回响给（星盾 / 乘风 + 落羽 / 孢丝）、孢冠回响种下的孢囊是骨骼演员；
 *           星潮 —— 状态行的潮汐小标（退潮 / 涨潮）= 规则；梭长 —— 状态行的考题小标（考题 n）= 规则题号、阶段二经纬盘只亮指定图形那一行；
 *           经纬 —— 经 → 纬·维迦 → 织 三段都是骨骼演员（spawn 换人）、维迦的独行者意图 = 基础 + 5（意图牌数字）、
 *           归途星图开盘、永久点亮的星（费用签 data-perm 数 = 规则 perm 数）、找回的段（面板 data-done 数 = 规则段数）、合体按钮下的两档文案 = comboView.note。 */
import * as core from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { check, summary, watchConsole, checkErrors, idle, state, events, hitPoint, park, waitCond, worldItems } from './battle_lib.mjs';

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
    perm: b ? b.querySelectorAll('.ts-const-lb[data-perm]').length : 0,
    closed: b ? b.querySelectorAll('.ts-const-lb[data-closed]').length : 0,
    done: p ? p.querySelectorAll('.ts-const-row[data-done]').length : 0,
    only: p ? [...p.querySelectorAll('.ts-const-row[data-only] .ts-const-sn')].map((x) => x.textContent) : [],
    prog: p ? (p.querySelector('.ts-const-prog') || {}).textContent || '' : '',
    sub: p ? (p.querySelector('.ts-const-sub') || {}).textContent || '' : '',
    mode: btn ? btn.getAttribute('data-mode') : null, title: p ? (p.querySelector('.ts-const-title') || {}).textContent : '',
  };
});
/** 敌人的演员：骨骼演员挂 data-skel（程序占位 / 生图），灰盒没有。 */
const actorOf = (page, ref) => page.evaluate((ref) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${ref}"]`); return a ? { skel: a.getAttribute('data-skel') } : null; }, ref);
/** 某单位状态行 / 被动小标的键（世界层优先，退回 DOM）。 */
async function chipKeys(page, ref) {
  const w = await worldItems(page);
  if (w) return w.filter((o) => (o.type === 'chip' || o.type === 'passive') && o.ref === ref && o.visible).map((o) => o.key);
  return page.evaluate((ref) => {
    const out = [];
    for (const r of document.querySelectorAll('[data-ref="' + ref + '"]')) for (const c of r.querySelectorAll('.ts-hud-chip')) if (getComputedStyle(c).display !== 'none') out.push(c.getAttribute('data-key') || c.getAttribute('data-passive'));
    return out;
  }, ref);
}
/** 某敌人意图牌上的文字（世界层优先，退回 DOM）。 */
async function intentText(page, ref) {
  const w = await worldItems(page);
  if (w) { const it = w.find((o) => o.type === 'intent' && o.ref === ref && o.visible); return it ? String(it.text || '') : null; }
  return page.evaluate((ref) => { const e = document.querySelector(`[data-ts="intent"][data-ref="${ref}"]`); return e ? e.textContent : null; }, ref);
}
async function intro(page, c, T, enc) {
  await page.evaluate((enc) => window.__run.quickBattle(enc, { kind: 'boss', seed: 3 }), enc);
  await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 });
  const saw = await waitCond(page, () => { const r = document.querySelector('.ts-ci'); return !!(r && !r.hidden && r.getBoundingClientRect().width > 0); }, null, 6000);
  await page.waitForTimeout(700);
  await c.shot(`${T}_01_intro`);
  check(`${T}：首领登场切入出现`, saw);
  await idle(page, 30000);
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
}
/** 大生命重开（每人加 3 张 2 费攻击：盘上的"2"星位才点得满），返回配置。 */
async function bigRestart(page, extra) {
  const cfg0 = await page.evaluate(() => window.__ts.config());
  const plus = ['starBrand', 'dawnStrike', 'starBrand'];
  const decks = { p1: [...cfg0.decks.p1, ...plus], p2: [...cfg0.decks.p2, ...plus] };
  await page.evaluate((o) => window.__ts.restart(o), Object.assign({ hp: { p1: 400, p2: 400 }, seed: 5, decks }, extra || {}));
  await idle(page);
  return page.evaluate(() => window.__ts.config());
}
async function clickCombo(page, c, T) {
  await page.evaluate(() => window.__ts.speed(1));
  const pt = await hitPoint(page, '[data-ts="comboBtn"]');
  check(`${T}：合体按钮点得到`, !!pt, pt);
  if (!pt) return;
  await page.mouse.click(pt.x, pt.y);
  const saw = await waitCond(page, () => { const r = document.querySelector('.ts-ci'); return !!(r && !r.hidden && r.getBoundingClientRect().width > 0); }, null, 3000);
  await page.waitForTimeout(600);
  await c.shot(`${T}_06_combo`);
  check(`${T}：合体技切入演出出现`, saw);
  await idle(page, 30000);
}
async function sums(page, cfg, T) {
  const log = await page.evaluate(() => window.__ts.log());
  const r = core.createBattle(JSON.parse(JSON.stringify(cfg)));
  for (const cmd of log) core.apply(r.state, cmd);
  const sumB = await page.evaluate(() => window.__ts.checksum());
  check(`${T}：浏览器校验和 = node 重算`, core.checksum(r.state) === sumB, { node: core.checksum(r.state), browser: sumB });
  const rc = await page.evaluate(() => window.__ts.replayCheck());
  check(`${T}：回放校验一致`, rc.ok, rc);
  await checkErrors(page, `${T} 场景`);
}

const GUARDS = [
  { T: 'G4a_B1', enc: 'G4a', echo: 'B1', body: 'loomGuard', combo: '回响终章', passive: ['echoShield'] },
  { T: 'G4a_B1b', enc: 'G4a', echo: 'B1b', body: 'loomGuard', combo: '回响终章', passive: ['echoWind', 'echoFeather'] },
  { T: 'G4a_B1c', enc: 'G4a', echo: 'B1c', body: 'loomGuard', combo: '回响终章', passive: ['echoSpore'] },
  { T: 'G4b', enc: 'G4b', body: 'starTide', combo: '定潮' },
  { T: 'G4c', enc: 'G4c', body: 'shuttleLord', combo: '两股线' },
];

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* ======================= 守关首领 ======================= */
  for (const B of GUARDS) {
    const T = B.T;
    await intro(page, c, T, B.enc);
    const cfg = await bigRestart(page, B.echo ? { echo: B.echo } : null);
    let S = await state(page);
    const e0 = S.enemies.find((e) => e.alive && e.key === B.body);
    const a1 = e0 ? await actorOf(page, e0.id) : null;
    check(`${T}：阶段一首领是骨骼演员`, !!(a1 && a1.skel), a1);
    check(`${T}：阶段一没有星位盘`, !(await boardInfo(page)).board);
    if (B.echo) {
      check(`${T}：配置带 echo、织机守卫按它回响`, cfg.echo === B.echo && e0 && e0.echo === B.echo, { cfg: cfg.echo, e: e0 && e0.echo });
      const keys = await chipKeys(page, e0.id);
      check(`${T}：被动小标按回响给（${B.passive.join(' / ')}）`, B.passive.every((k) => keys.includes(k)), keys);
    }
    if (B.enc === 'G4b') {
      const keys = await chipKeys(page, e0.id), want = e0.tide === 'flood' ? 'tideFlood' : 'tideEbb';
      check(`G4b：状态行的潮汐小标 = 规则（${want}）`, keys.includes(want), { keys, tide: e0.tide });
    }
    if (B.enc === 'G4c') {
      const keys = await chipKeys(page, e0.id);
      check(`G4c：状态行的考题小标 = 规则题号（exam${e0.exam}）`, keys.includes('exam' + e0.exam), { keys, exam: e0.exam });
    }
    const P = planBoss(cfg, { until: 'combo', max: 1200 });
    check(`${T}：node 侧规划走到转阶段开盘 → 合体技`, P.at.open > 0 && P.at.fire > P.at.open, P.at);
    if (!(P.at.open > 0 && P.at.fire > P.at.open)) continue;
    // 孢冠回响：规划途中种下孢囊的那一刻看孢囊演员
    if (B.echo === 'B1c') {
      const R = core.createBattle(JSON.parse(JSON.stringify(cfg)));
      let k = -1;
      for (let i = 0; i < P.at.open - 1; i++) { core.apply(R.state, P.cmds[i]); if (R.state.enemies.some((x) => x.alive && x.key === 'sporePod')) { k = i + 1; break; } }
      if (k > 0) {
        const bad0 = await replay(page, P.cmds.slice(0, k));
        check(`${T}：回放到孢囊出现全部被接受`, !bad0, bad0);
        S = await state(page);
        const pod = S.enemies.find((x) => x.alive && x.key === 'sporePod');
        if (pod) await waitCond(page, (ref) => { const a = document.querySelector(`[data-ts="actor"][data-ref="${ref}"]`); return !!(a && a.getAttribute('data-skel')); }, pod.id, 6000);   // 战斗中途生成的部件按需加载：先灰盒、载完原地换成骨骼演员
        const ap = pod ? await actorOf(page, pod.id) : null;
        check(`${T}：回响·孢丝种下的孢囊是骨骼演员`, !!(ap && ap.skel), ap);
        await c.shot(`${T}_02_pod`);
        const bad1 = await replay(page, P.cmds.slice(k, P.at.open - 1));
        check(`${T}：回放到转阶段前全部被接受`, !bad1, bad1);
      } else {
        check(`${T}：规划里出现过孢囊（回响·孢丝）`, false, { open: P.at.open });
        const bad1 = await replay(page, P.cmds.slice(0, P.at.open - 1));
        check(`${T}：回放到转阶段前全部被接受`, !bad1, bad1);
      }
    } else {
      const bad = await replay(page, P.cmds.slice(0, P.at.open - 1));
      check(`${T}：回放到转阶段前全部被接受`, !bad, bad);
    }
    await page.evaluate(() => window.__ts.speed(1));
    await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[P.at.open - 1]);
    await page.waitForTimeout(900);
    await c.shot(`${T}_03_phase`);
    await idle(page, 30000);
    await park(page);
    S = await state(page);
    const body = S.enemies.find((e) => e.key === B.body);
    let info = await boardInfo(page);
    check(`${T}：转阶段后星位盘开盘（面板 + 世界层）`, info.board && info.panel && body && body.phase === 2, info);
    const a2 = body ? await actorOf(page, body.id) : null;
    check(`${T}：阶段二首领是骨骼演员`, !!(a2 && a2.skel), a2);
    if (B.enc === 'G4b') {
      const v = core.selectors.constellationView(S);
      check('G4b：潮位盘关闭的费用签数 = 规则', info.closed === v.slots.filter((s) => s.closed).length, { dom: info.closed, rule: v.slots.filter((s) => s.closed).length });
    }
    if (B.enc === 'G4c') {
      const v = core.selectors.constellationView(S), name = v.shapes.find((s) => s.only).name;
      check(`G4c：经纬盘只亮本回合指定的图形（${name}）`, info.only.length === 1 && info.only[0] === name, info.only);
    }
    await c.shot(`${T}_04_board`);
    await page.evaluate(() => window.__ts.speed(0));
    const bad2 = await replay(page, P.cmds.slice(P.at.open, P.at.fire - 2));
    check(`${T}：回放到合体技前全部被接受`, !bad2, bad2);
    await park(page);
    S = await state(page);
    info = await boardInfo(page);
    check(`${T}：合体技已解锁、按钮可按`, S.const && S.const.unlocked && !S.const.used && info.mode === 'ready', { mode: info.mode });
    const boss0 = S.enemies.find((e) => e.id === S.const.eid);
    await clickCombo(page, c, T);
    const fire = (await events(page)).filter((e) => e.type === 'comboFire').pop();
    const pct = core.ENEMIES[B.body].constellation.combo.pct;
    check(`${T}：comboFire「${B.combo}」= 阶段二最大生命 × ${pct}`, fire && fire.name === B.combo && fire.dmg === Math.floor(boss0.maxHp * pct * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { fire, maxHp: boss0.maxHp });
    await sums(page, cfg, T);
  }

  /* ======================= 最终首领：经纬（三段）======================= */
  {
    const T = 'B4';
    await intro(page, c, T, 'B4');
    const cfg = await bigRestart(page);
    let S = await state(page);
    const w = S.enemies.find((e) => e.alive && e.key === 'warpLoom');
    const aw = w ? await actorOf(page, w.id) : null;
    check('B4：阶段一「经」是骨骼演员', !!(aw && aw.skel), aw);
    const P = planBoss(cfg, { until: 'combo', max: 2400 });
    // node 侧找关键指令：维迦生成 / 维迦意图带孤立的己方回合 / 经纬之心生成（= 开盘）
    const R = core.createBattle(JSON.parse(JSON.stringify(cfg)));
    let atVega = -1, atLoner = -1, atHeart = -1;
    for (let i = 0; i < P.cmds.length; i++) {
      const ev = core.apply(R.state, P.cmds[i]).events;
      if (atVega < 0 && ev.some((x) => x.type === 'spawn' && x.enemy.key === 'vegaWeft')) atVega = i + 1;
      if (atHeart < 0 && ev.some((x) => x.type === 'spawn' && x.enemy.key === 'loomHeart')) atHeart = i + 1;
      const v = R.state.enemies.find((x) => x.alive && x.key === 'vegaWeft');
      if (atVega > 0 && atLoner < 0 && v && v.intent && (v.intent.extra || []).includes('loner') && R.state.phase === 'player') atLoner = i + 1;
    }
    check('B4：node 侧规划走过三段（经 → 维迦 → 织）并发动合体技', atVega > 0 && atHeart > atVega && P.at.open === atHeart && P.at.fire > atHeart, { atVega, atLoner, atHeart, at: P.at });
    if (atVega > 0 && atHeart > atVega && P.at.fire > atHeart) {
      let bad = await replay(page, P.cmds.slice(0, atVega - 1));
      check('B4：回放到经倒下前全部被接受', !bad, bad);
      await page.evaluate(() => window.__ts.speed(1));
      await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[atVega - 1]);
      await page.waitForTimeout(900);
      await c.shot('B4_02_vega');
      await idle(page, 30000);
      await page.evaluate(() => window.__ts.speed(0));
      S = await state(page);
      const v = S.enemies.find((e) => e.alive && e.key === 'vegaWeft');
      const av = v ? await actorOf(page, v.id) : null;
      check('B4：经倒下 → 纬·维迦登场（spawn，骨骼演员，先喘息）', !!(v && av && av.skel) && v.intent && v.intent.move === 'awaken', { av, intent: v && v.intent });
      if (atLoner > atVega) {
        bad = await replay(page, P.cmds.slice(atVega, atLoner));
        check('B4：回放到维迦意图带孤立的回合全部被接受', !bad, bad);
        await park(page);
        S = await state(page);
        const v2 = S.enemies.find((e) => e.alive && e.key === 'vegaWeft');
        const m = v2 && core.ENEMIES.vegaWeft.moves[v2.intent.move];
        const txt = v2 ? await intentText(page, v2.id) : null;
        check('B4：维迦的独行者 —— 意图 = 基础 + 5、意图牌数字一致', !!(v2 && m && v2.intent.dmg >= (m.dmg || 0) + 5 && (v2.intent.extra || []).includes('loner') && txt && txt.includes(String(v2.intent.dmg))), { intent: v2 && v2.intent, txt });
        await c.shot('B4_03_loner');
      } else check('B4：规划里出现过带孤立的维迦意图', false, { atLoner });
      bad = await replay(page, P.cmds.slice(Math.max(atVega, atLoner), atHeart - 1));
      check('B4：回放到维迦倒下前全部被接受', !bad, bad);
      await page.evaluate(() => window.__ts.speed(1));
      await page.evaluate((cmd) => window.__ts.dispatch(cmd), P.cmds[atHeart - 1]);
      await page.waitForTimeout(900);
      await c.shot('B4_04_heart');
      await idle(page, 30000);
      await park(page);
      S = await state(page);
      const h = S.enemies.find((e) => e.alive && e.key === 'loomHeart');
      const ah = h ? await actorOf(page, h.id) : null;
      let info = await boardInfo(page);
      check('B4：维迦倒下 → 织·经纬之心登场（骨骼演员）、归途星图开盘', !!(h && ah && ah.skel) && info.board && info.panel && info.title === core.ENEMIES.loomHeart.constellation.name, { ah, info });
      await page.evaluate(() => window.__ts.speed(0));
      bad = await replay(page, P.cmds.slice(atHeart, P.at.fire - 2));
      check('B4：回放到合体技前全部被接受', !bad, bad);
      await park(page);
      S = await state(page);
      info = await boardInfo(page);
      const v3 = core.selectors.constellationView(S), cv = core.selectors.comboView(S, 'p1');
      check('B4：永久点亮的星 = 规则 perm 数（费用签 data-perm）', info.perm === S.const.perm.length && S.const.perm.length >= 3, { dom: info.perm, rule: S.const.perm });
      check('B4：找回的段 = 规则段数（面板 data-done、进度"归途 n / 4"）', info.done === v3.segs && info.prog === `归途 ${v3.segs} / ${v3.segMax}`, { done: info.done, prog: info.prog, segs: v3.segs });
      check('B4：合体按钮下的两档文案 = comboView.note', !!cv.note && info.sub.startsWith(cv.note), { sub: info.sub, note: cv.note });
      await c.shot('B4_05_map');
      const heart0 = S.enemies.find((e) => e.id === S.const.eid), pct = S.const.segs.length >= 4 ? 0.25 : 0.2;
      await clickCombo(page, c, T);
      const fire = (await events(page)).filter((e) => e.type === 'comboFire').pop();
      check(`B4：comboFire「归途星径」= 阶段三最大生命 × ${pct}（${S.const.segs.length} 段）`, fire && fire.name === '归途星径' && fire.dmg === Math.floor(heart0.maxHp * pct * (fire && fire.kind ? core.RULES.comboKinds[fire.kind].mul : 1)), { fire, maxHp: heart0.maxHp });
    }
    await sums(page, cfg, T);
  }
  check('控制台没有报错', con.error.length === 0, con.error.slice(0, 3));
  check('控制台没有缺图标 / 缺关键词警告', !con.warn.some((t) => /没有这个图标|缺少关键词|没有专属图标/.test(t)), con.warn.filter((t) => /图标|关键词/.test(t)).slice(0, 5));
  summary('boss_act4');
}
