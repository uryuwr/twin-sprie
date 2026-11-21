/* 第二幕美术接入的浏览器体检 + 截图（第二幕技术美术 2026-11-21）：node tools/run.mjs act2_art（W=1600 H=900；1280×720 也能跑）
 * ① 第二幕普通 / 精英战（EA2 EA3 HA2 LA1 LA2 LA3）：敌人挂的是生图演员（data-skel = 资产 id，不是灰盒 / 程序剪影），截战斗画面；
 * ② 三位首领（B2 衡 / B2b 环暮 / B2c 千灯）：首领演员 data-skel 对、千灯 data-level = 灯数 8、衡两半 data-level 有值；截图；
 *    千灯打掉一盏灯后 data-level 跟着降（stage bossLevel → 演员 react('level')）；
 * ③ 第二幕事件页 6 张插画（201 / 203 / 204 / 206 / 207 / 210）：<img> 加载成功、在页面里不溢出；截图；
 * ④ 剧情：第二幕门前营地（守阶祭司玛赫 + 索伦）对话立绘是烘焙图；幕末开门 a2.worm 的过场插画页显示插画；截图。
 * 只截图、不评审美（审美归制作人）；__errors 为空、控制台没有 error。 */
import { check, summary, watchConsole, checkErrors, idle, clickSel } from './battle_lib.mjs';

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
const info = (page) => page.evaluate(() => (window.__story && window.__story.active()) || null);
async function waitScreen(page, name, ms = 8000) { try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; } }
async function actors(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-ts="actor"][data-kind="enemy"]')].map((a) => ({ ref: a.getAttribute('data-ref'), skel: a.getAttribute('data-skel'), level: a.getAttribute('data-level') })));
}
async function battle(page, enc, opts) {
  await page.evaluate(([enc, o]) => window.__run.quickBattle(enc, Object.assign({ seed: 3, chars: { p1: 'lutia', p2: 'gunner' } }, o)), [enc, opts || {}]);
  await page.waitForFunction((enc) => window.__ts && window.__ts.state && window.__ts.state() && window.__ts.state().enc === enc, enc, { timeout: 30000 });
  await page.waitForFunction(() => window.__ts.state().phase === 'player', null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 15000 }).catch(() => {});
  await idle(page, 30000).catch(() => {});
  await page.waitForTimeout(900);   // 待机动作走一会儿（截图不在第 0 帧）
}
/** 造一局（带剧情）停在某一步（同 story 场景的 jump）。 */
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
  await page.waitForTimeout(300);
}
async function advanceUntil(page, test, max = 60) {
  for (let i = 0; i < max; i++) {
    const s = await info(page);
    if (!s) return null;
    if (await page.evaluate(test)) return s;
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
  }
  return info(page);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* ① 普通 / 精英 */
  const WANT = { EA2: ['stepLizard'], EA3: ['wardenPuppet', 'lampAcolyte'], HA2: ['wardenPuppet', 'stepLizard', 'lanternSprite'], LA1: ['dawnHerald', 'heraldLantern'], LA2: ['bellTower'], LA3: ['haulGolem'] };
  for (const [enc, want] of Object.entries(WANT)) {
    await battle(page, enc);
    const a = await actors(page);
    check(`${enc}：敌人演员 = ${want.join(' / ')}`, want.every((w) => a.some((x) => x.skel === w)) && a.every((x) => !!x.skel), a);
    await c.shot('battle_' + enc);
    await checkErrors(page, enc);
  }
  // 灼烧附着贴着新剪影烧（特效美术总监岗的状态着色，换装后验证）：菲儿的牌往拽阶巨偶身上打，有灼烧层就截图
  {
    const r = await page.evaluate(async () => {
      const cfg = window.__ts.config();   // 菲儿的牌组塞 10 张曳光弹（带灼烧），保证起手有灼烧牌
      await window.__ts.restart({ seed: 5, decks: { p1: cfg.decks.p1, p2: [...Array(10).fill('tracer'), ...cfg.decks.p2] } });
      await window.__ts.idle();
      const S = window.__ts.state(), e = S.enemies.find((x) => x.key === 'haulGolem');
      window.__ts.speed(0);
      for (const card of S.players.p2.hand) {
        window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: card.uid, target: e.id });
        await window.__ts.idle();
        if ((window.__ts.state().enemies.find((x) => x.id === e.id).burn | 0) > 0) break;
      }
      window.__ts.speed(1);
      return { burn: window.__ts.state().enemies.find((x) => x.id === e.id).burn | 0 };
    });
    if (r.burn > 0) { await page.waitForTimeout(1500); await c.shot('burn_LA3'); check('灼烧附着：拽阶巨偶身上有灼烧层（截图看火舌贴剪影）', true, r); }
    else check('灼烧附着：起手牌里没有灼烧牌（只记录，不判）', true, r);
    await checkErrors(page, '灼烧');
  }

  /* ② 首领 */
  for (const [enc, ids] of [['B2', ['hengSun', 'hengMoon']], ['B2b', ['huanmu']], ['B2c', ['qiandeng']]]) {
    await battle(page, enc, { kind: 'boss' });
    const a = await actors(page);
    check(`${enc}：首领演员 = ${ids.join(' / ')}`, ids.every((w) => a.some((x) => x.skel === w)), a);
    if (enc === 'B2') check('衡：两半都收到秤倾读数（data-level）', a.filter((x) => /^heng/.test(x.skel)).every((x) => x.level !== null), a);
    if (enc === 'B2c') check('千灯：开场灯数 8 → 演员 data-level 8', a.some((x) => x.skel === 'qiandeng' && x.level === '8'), a);
    await c.shot('boss_' + enc);
    await checkErrors(page, enc);
  }
  // 千灯：打掉一盏灯（≥ 10 点的一次攻击）→ data-level 7（stage bossLevel → react('level')）
  {
    const r = await page.evaluate(async () => {
      const S = window.__ts.state(), q = S.enemies.find((e) => e.key === 'qiandeng');
      window.__ts.speed(0);
      const cmds = [];
      for (const pid of ['p1', 'p2']) for (const card of S.players[pid].hand) cmds.push([pid, card]);
      for (const [pid, card] of cmds) {
        const r = window.__ts.dispatch({ type: 'playCard', pid, uid: card.uid, target: q.id });
        if (r && r.ok) { await window.__ts.idle(); if (window.__ts.state().enemies.find((e) => e.id === q.id).lamps < 8) break; }
      }
      await window.__ts.idle();
      const lamps = window.__ts.state().enemies.find((e) => e.id === q.id).lamps;
      const el = document.querySelector('[data-ts="actor"][data-skel="qiandeng"]');
      return { lamps, level: el && el.getAttribute('data-level') };
    });
    if (r.lamps < 8) check('千灯：熄了灯 → 演员 data-level 跟着降', String(r.lamps) === r.level, r);
    else check('千灯：起手牌没打出 ≥ 10 的一下（只记录，不判）', true, r);
    await page.evaluate(() => window.__ts.speed(1));
    await page.waitForTimeout(1200);
    await c.shot('boss_B2c_lamps');
  }

  /* ③ 第二幕事件插画。先整页刷新：上面的战斗没经过结束面板，战斗舞台和 HUD 还盖在局内界面上（同 act2_flow） */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  for (const id of [201, 203, 204, 206, 207, 210]) {
    await jump(page, `run.steps = []; run.step = null; flow.nextAct(run); run.story.seen.push('a2.land', 'ev.${id}'); run.steps = []; run.step = { t: 'event', ev: ${id}, phase: 'choose', res: [], each: { p1: null, p2: null }, offer: null, after: null };`);   // 事件 NPC 对话标成看过，直接看事件页
    const r = await page.evaluate(async () => {
      const img = document.querySelector('[data-ts="runEvArt"] img');
      if (img && !img.complete) await new Promise((res) => { img.onload = img.onerror = res; });
      const b = img && img.getBoundingClientRect(), st = (document.getElementById('rn-stage') || document.body).getBoundingClientRect();
      return { scr: window.__run.screen(), has: !!img, ok: !!(img && img.naturalWidth > 0), src: img && img.getAttribute('src'), inside: !!(b && b.left >= st.left - 1 && b.right <= st.right + 1 && b.top >= st.top - 1 && b.bottom <= st.bottom + 1) };
    });
    check(`事件 ${id}：插画加载成功、不出舞台`, r.has && r.ok && r.inside, r);
    await c.shot('event_' + id);
    await checkErrors(page, '事件 ' + id);
  }

  /* ④ 剧情：门前营地（玛赫 + 索伦）、幕末开门过场 */
  await jump(page, `run.steps = []; run.step = null; flow.nextAct(run); run.story.seen.push('a2.land'); run.met = (run.met || []).concat(['soren']); run.steps = []; run.step = flow.mkCamp ? flow.mkCamp(true) : { t: 'camp', fire: true, ch: { p1: null, p2: null }, two: { p1: [], p2: [] }, talked: false };`);
  check('门前营地进剧情 a2.camp', await waitScreen(page, 'story'), await scr(page));
  // 一句一句往下走，记下每个说话人出现时的立绘；第一次看到玛赫 / 索伦各截一张；遇到选择支点第一个选项
  const seen = { mahe: null, soren: null };
  for (let i = 0; i < 120 && (!seen.mahe || !seen.soren); i++) {
    const s = await info(page);
    if (!s) break;
    if (s.waiting === 'choice') { await clickSel(page, '[data-ts="storyOpt"]'); await page.waitForTimeout(150); continue; }
    const r = await page.evaluate(() => { const imgs = [...document.querySelectorAll('[data-ts="story"] img')].filter((i) => i.complete && i.naturalWidth > 0).map((i) => i.getAttribute('src') || ''); return { name: (document.querySelector('.st-name') || {}).textContent || '', imgs }; });
    for (const [who, nm] of [['mahe', '玛赫'], ['soren', '索伦']]) {
      if (!seen[who] && r.name.includes(nm)) {
        await page.waitForTimeout(500);
        const r2 = await page.evaluate(() => [...document.querySelectorAll('[data-ts="story"] img')].filter((i) => i.complete && i.naturalWidth > 0).map((i) => i.getAttribute('src') || ''));
        seen[who] = { name: r.name, imgs: r2 };
        await c.shot('story_' + who);
      }
    }
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
  }
  check('营地对话：守阶祭司·玛赫 的立绘是烘焙图', !!(seen.mahe && seen.mahe.imgs.some((x) => x.includes('npc_mahe'))), seen.mahe);
  check('营地对话：索伦 的立绘是烘焙图（见过索伦）', !!(seen.soren && seen.soren.imgs.some((x) => x.includes('npc_soren'))), seen.soren);
  await jump(page, `run.steps = []; run.step = null; flow.nextAct(run); run.story.seen.push('a2.land'); run.steps = []; run.step = { t: 'worm' };`);
  check('幕末开门进剧情 a2.worm', await waitScreen(page, 'story'), await scr(page));
  const sw = await advanceUntil(page, () => { const s = window.__story.active(); return !!(s && s.kind === 'cut'); }, 60);
  await page.waitForTimeout(700);
  const cut = await page.evaluate(() => { const i = document.querySelector('.st-cutin img'); return { kind: (window.__story.active() || {}).kind, ok: !!(i && i.complete && i.naturalWidth > 0), src: i && i.getAttribute('src') }; });
  check('幕末开门：过场插画页显示静日门亮起插画', sw && cut.ok && /a2_cut_gateOpen/.test(cut.src || ''), cut);
  await c.shot('story_gateOpen');
  await checkErrors(page, '剧情');

  check('控制台没有 error', con.error.length === 0, con.error.slice(0, 5));
  summary('act2_art');
  void clickSel;
}
