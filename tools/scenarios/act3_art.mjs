/* 第三幕美术接入的浏览器体检 + 截图（第三幕技术美术 2026-11-22）：node tools/run.mjs act3_art（W=1600 H=900；1280×720 也能跑）
 * ① 第三幕普通 / 精英战（EB2 EB3 HB1 LB1 LB2）：敌人挂的是生图演员（data-skel = 资产 id，不是灰盒 / 程序剪影），截战斗画面；灼烧附着贴新剪影烧（截图）；
 * ② 三位首领（B3 缄 + 3 片冰甲 / B3b 千须 / B3c 霍克 + 雪牙）：首领演员 data-skel 对、缄 data-level = 冰甲数 3，打碎一片冰甲后跟着降；千须 / 霍克 data-level 有值；截图；
 * ③ 第三幕事件页 6 张插画（301 / 302 / 304 / 305 / 307 / 309）：<img> 加载成功、在页面里不溢出；截图；
 * ④ 剧情：第三幕篝火（澜 + 伊格）对话立绘是烘焙图；截图。
 * ⑤ 终幕（终幕技术美术接入 2026-11-22）：守关 G4a 织机守卫 / G4c 梭长、最终首领 B4 经 是生图演员（梭长 data-level 有值）；事件 401 / 404 / 409 / 410 插画加载成功。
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
/** 造一局（带剧情）推到第三幕、停在某一步（同 act2_art 的 jump）。 */
async function jump(page, setup, act = 3) {
  await page.evaluate(async ([src, act]) => {
    const G = await import('/src/story/gate.js');
    const R = window.__run, A = R.app, flow = R.flow;
    const run = G.initStory(flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single'));
    run.story.seen.push('a1.open');
    for (let a = 1; a < act; a++) { run.steps = []; run.step = null; flow.nextAct(run); }
    run.story.seen.push('a2.land', 'a3.land', 'a4.land');
    // eslint-disable-next-line no-new-func
    new Function('run', 'flow', src)(run, flow);
    A.ov = null;
    A.startRun(run);
  }, [setup, act]);
  await page.waitForTimeout(300);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* ① 普通 / 精英 */
  const WANT = { EB2: ['abyssEel'], EB3: ['frostHarpooner', 'spikeCrab'], HB1: ['lampAngler'], LB1: ['songWhale'], LB2: ['anchor7'] };
  for (const [enc, want] of Object.entries(WANT)) {
    await battle(page, enc);
    const a = await actors(page);
    check(`${enc}：敌人演员 = ${want.join(' / ')}`, want.every((w) => a.some((x) => x.skel === w)) && a.every((x) => !!x.skel), a);
    await c.shot('battle_' + enc);
    await checkErrors(page, enc);
  }
  // 灼烧附着贴着新剪影烧：菲尔的牌往沉歌巨鲸身上打，有灼烧层就截图
  {
    await battle(page, 'LB1');
    const r = await page.evaluate(async () => {
      const cfg = window.__ts.config();   // 菲尔的牌组塞 10 张曳光弹（带灼烧），保证起手有灼烧牌
      await window.__ts.restart({ seed: 5, decks: { p1: cfg.decks.p1, p2: [...Array(10).fill('tracer'), ...cfg.decks.p2] } });
      await window.__ts.idle();
      const S = window.__ts.state(), e = S.enemies.find((x) => x.key === 'songWhale');
      window.__ts.speed(0);
      for (const card of S.players.p2.hand) {
        window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: card.uid, target: e.id });
        await window.__ts.idle();
        if ((window.__ts.state().enemies.find((x) => x.id === e.id).burn | 0) > 0) break;
      }
      window.__ts.speed(1);
      return { burn: window.__ts.state().enemies.find((x) => x.id === e.id).burn | 0 };
    });
    if (r.burn > 0) { await page.waitForTimeout(1500); await c.shot('burn_LB1'); check('灼烧附着：沉歌巨鲸身上有灼烧层（截图看火舌贴剪影）', true, r); }
    else check('灼烧附着：起手牌里没有灼烧牌（只记录，不判）', true, r);
    await checkErrors(page, '灼烧');
  }

  /* ② 首领 */
  for (const [enc, ids] of [['B3', ['jian', 'iceArmor']], ['B3b', ['qianxu']], ['B3c', ['hawk3', 'snowfang']]]) {
    await battle(page, enc, { kind: 'boss' });
    const a = await actors(page);
    check(`${enc}：首领演员 = ${ids.join(' / ')}`, ids.every((w) => a.some((x) => x.skel === w)), a);
    if (enc === 'B3') check('缄：开场 3 片冰甲 → 演员 data-level 3', a.some((x) => x.skel === 'jian' && x.level === '3'), a);
    if (enc === 'B3b') check('千须：拖拽读数（data-level）有值', a.some((x) => x.skel === 'qianxu' && x.level !== null), a);
    if (enc === 'B3c') check('霍克：霜痕读数（data-level）有值', a.some((x) => x.skel === 'hawk3' && x.level !== null), a);
    await c.shot('boss_' + enc);
    await checkErrors(page, enc);
  }
  // 缄：打碎一片冰甲 → data-level 跟着降（stage bossLevel → 演员 react('level')）
  {
    await battle(page, 'B3', { kind: 'boss' });
    const r = await page.evaluate(async () => {
      const S = window.__ts.state(), arm = S.enemies.find((e) => e.key === 'iceArmor' && e.alive);
      window.__ts.speed(0);
      const cmds = [];
      for (const pid of ['p1', 'p2']) for (const card of S.players[pid].hand) cmds.push([pid, card]);
      for (const [pid, card] of cmds) {
        const r = window.__ts.dispatch({ type: 'playCard', pid, uid: card.uid, target: arm.id });
        if (r && r.ok) { await window.__ts.idle(); if (!window.__ts.state().enemies.find((e) => e.id === arm.id).alive) break; }
      }
      await window.__ts.idle();
      const n = window.__ts.state().enemies.filter((e) => e.key === 'iceArmor' && e.alive).length;
      const el = document.querySelector('[data-ts="actor"][data-skel="jian"]');
      return { armors: n, level: el && el.getAttribute('data-level') };
    });
    if (r.armors < 3) check('缄：碎了冰甲 → 演员 data-level 跟着降', String(r.armors) === r.level, r);
    else check('缄：起手牌没打碎冰甲（只记录，不判）', true, r);
    await page.evaluate(() => window.__ts.speed(1));
    await page.waitForTimeout(1200);
    await c.shot('boss_B3_armor');
    await checkErrors(page, '缄 冰甲');
  }

  /* ③ 第三幕事件插画。先整页刷新：上面的战斗没经过结束面板，战斗舞台和 HUD 还盖在局内界面上（同 act2_art） */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  for (const id of [301, 302, 304, 305, 307, 309]) {
    await jump(page, `run.story.seen.push('ev.${id}'); run.met = (run.met || []).concat(['lan']); run.steps = []; run.step = { t: 'event', ev: ${id}, phase: 'choose', res: [], each: { p1: null, p2: null }, offer: null, after: null };`);   // 事件 NPC 对话标成看过，直接看事件页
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

  /* ④ 剧情：第三幕篝火（澜 + 伊格） */
  await jump(page, `run.met = (run.met || []).concat(['lan']); run.steps = []; run.step = flow.mkCamp ? flow.mkCamp(true) : { t: 'camp', fire: true, ch: { p1: null, p2: null }, two: { p1: [], p2: [] }, talked: false };`);
  check('第三幕篝火进剧情 a3.camp', await waitScreen(page, 'story'), await scr(page));
  const seen = { lan: null, ige: null };
  for (let i = 0; i < 120 && (!seen.lan || !seen.ige); i++) {
    const s = await info(page);
    if (!s) break;
    if (s.waiting === 'choice') { await clickSel(page, '[data-ts="storyOpt"]'); await page.waitForTimeout(150); continue; }
    const name = await page.evaluate(() => (document.querySelector('.st-name') || {}).textContent || '');
    for (const [who, nm] of [['lan', '澜'], ['ige', '伊格']]) {
      if (!seen[who] && name.includes(nm)) {
        await page.waitForTimeout(500);
        const imgs = await page.evaluate(() => [...document.querySelectorAll('[data-ts="story"] img')].filter((i) => i.complete && i.naturalWidth > 0).map((i) => i.getAttribute('src') || ''));
        seen[who] = { name, imgs };
        await c.shot('story_' + who);
      }
    }
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
  }
  check('篝火：澜的立绘是烘焙图（npc_lan*.webp）', !!(seen.lan && seen.lan.imgs.some((s) => /npc_lan/.test(s))), seen.lan);
  check('篝火：伊格的立绘是烘焙图（npc_ige.webp）', !!(seen.ige && seen.ige.imgs.some((s) => /npc_ige/.test(s))), seen.ige);
  await checkErrors(page, '篝火剧情');

  /* ⑤ 终幕 */
  for (const [enc, ids] of [['G4a', ['loomGuard']], ['G4c', ['shuttleLord']], ['B4', ['warpLoom']]]) {
    await battle(page, enc, { kind: 'boss' });
    const a = await actors(page);
    check(`${enc}：首领演员 = ${ids.join(' / ')}`, ids.every((w) => a.some((x) => x.skel === w)), a);
    if (enc === 'G4c') check('梭长：考题读数（data-level）有值', a.some((x) => x.skel === 'shuttleLord' && x.level !== null), a);
    await c.shot('boss_' + enc);
    await checkErrors(page, enc);
  }
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  for (const id of [401, 404, 409, 410]) {
    await jump(page, `run.story.seen.push('ev.${id}'); run.steps = []; run.step = { t: 'event', ev: ${id}, phase: 'choose', res: [], each: { p1: null, p2: null }, offer: null, after: null };`, 4);
    const r = await page.evaluate(async () => {
      const img = document.querySelector('[data-ts="runEvArt"] img');
      if (img && !img.complete) await new Promise((res) => { img.onload = img.onerror = res; });
      return { scr: window.__run.screen(), has: !!img, ok: !!(img && img.naturalWidth > 0), src: img && img.getAttribute('src') };
    });
    check(`终幕事件 ${id}：插画加载成功`, r.has && r.ok, r);
    await c.shot('event_' + id);
    await checkErrors(page, '事件 ' + id);
  }

  check('控制台没有 error', con.error.length === 0, con.error.slice(0, 5));
  summary('act3_art');
}
