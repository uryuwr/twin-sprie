/* 星绘卡面（局外收藏）· 浏览器场景（2026-11-22）：掉落 → 奖励页获得演出 → 星录「卡面收藏」里切换 → 战斗卡面跟着变。
 * 运行：W=1600 H=900 node tools/run.mjs card_skins（及 1280×720；经槽位锁、一个浏览器，约 40 秒）。
 * 截图 work/shots/card_skins_<尺寸>_*.png：drop（演出中途）、drop_end（静止）、codex（卡面收藏页）、battle_fig / battle_prog（同一张卡两种卡面）。
 * 检查：领取写进局外进度且幂等、演出一次性（静止后没有运行中的动画、重绘不重播）、版式不压继续按钮 / 头像徽章、字号 ≥ 15、
 *   星录页签与进度、点卡切换写进度、战斗手牌按偏好显示星绘 / 程序卡面、__errors 为空。 */
import { check, summary, checkErrors, idle } from './battle_lib.mjs';

export default async function (page, c) {
  const VW = page.viewportSize().width, VH = page.viewportSize().height, TAG = `${VW}x${VH}`;
  // 1) 空收藏 + 找一把"首领胜利会掉新卡"的种子（同一套规则：skins.js）
  const pick = await page.evaluate(async () => {
    const SK = await import('/src/run/skins.js'), flow = window.__run.flow;
    const m = flow.loadMeta(); m.skins = SK.migrateSkins({}); flow.saveMeta(m);
    for (let s = 1; s < 400; s++) {
      const r = SK.rollSkin(SK.skinRng(s, 1, 'p1'), { kind: 'boss', asc: 0, chars: ['lutia', 'gunner'] }, m.skins);
      if (r.drop && !r.dup) return { seed: s, id: r.id, rarity: r.rarity };
    }
    return null;
  });
  check(`${TAG} 找到会掉卡面的种子`, !!pick, pick);
  if (!pick) { summary('card_skins'); return; }
  // 2) 打赢第一幕首领 → 奖励页（首领胜利：稀有卡三选一在前）
  await page.evaluate((seed) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: run.bossId, tag: '' };
    const hp = { p1: run.P.p1.hp, p2: run.P.p2.hp };
    flow.battleWon(run, { hp, down: { p1: false, p2: false }, passed: hp }, null);
    A.startRun(run);
  }, pick.seed);
  await page.waitForTimeout(350);
  const mid = await page.evaluate(() => ({ scr: window.__run.screen(), running: document.getAnimations().filter((a) => a.playState === 'running').length, box: !!document.querySelector('[data-ts="skinDrop"]') }));
  check(`${TAG} 首领胜利 → 奖励页 + 星绘卡面获得演出在播`, mid.scr === 'reward' && mid.box && mid.running > 0, mid);
  await c.shot(`${TAG}_drop`);
  await page.waitForTimeout(1500);
  const end = await page.evaluate((id) => {
    const box = document.querySelector('[data-ts="skinDrop"]'), meta = window.__run.flow.loadMeta();
    const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const bx = rect(box), go = rect(document.querySelector('[data-act="rnext"]'));
    const badges = [...document.querySelectorAll('.sm-badge, [data-ts="teamBadge"], .tm-badge')].map(rect);
    const small = [...box.querySelectorAll('.sk-dtx *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((px) => px < 15 - 0.01);   // 计算值是设计像素（舞台整体缩放在外层）
    return {
      id: box && box.dataset.id, dup: box && box.dataset.dup, own: meta.skins.own.slice(), log: meta.skins.log.length,
      running: document.getAnimations().filter((a) => a.playState === 'running').length,
      inStage: bx && bx.l >= 0 && bx.t >= 0 && bx.r <= innerWidth && bx.b <= innerHeight, overGo: hit(bx, go), overBadge: badges.some((b) => hit(bx, b)), small: small.length,
    };
  }, pick.id);
  check(`${TAG} 掉的是预期那张、是新卡、写进局外进度`, end.id === pick.id && end.dup === '0' && end.own.includes(pick.id) && end.log === 1, end);
  check(`${TAG} 演出一次性：静止后没有运行中的动画`, end.running === 0, end.running);
  check(`${TAG} 版式：在舞台内、不压继续按钮和头像徽章`, end.inStage && !end.overGo && !end.overBadge, end);
  check(`${TAG} 字号：演出里的字 ≥ 15 设计像素`, end.small === 0, end.small);
  await c.shot(`${TAG}_drop_end`);
  // 重绘不重播、不重领
  const again = await page.evaluate(() => { window.__run.app.render(); return { running: document.getAnimations().filter((a) => a.playState === 'running').length, log: window.__run.flow.loadMeta().skins.log.length }; });
  check(`${TAG} 重绘：不重播演出、不重复领取`, again.running === 0 && again.log === 1, again);

  // 3) 星录「卡面收藏」：已获得的显示使用中，点一下切成程序卡面
  await page.evaluate(async () => { const O = await import('/src/run/ui/overlays.js'); const A = window.__run.app; O.overlayAct(A, 'codex', 'p1'); O.overlayAct(A, 'cxTab', 'skins'); });
  await page.waitForTimeout(400);
  const cx = await page.evaluate((id) => {
    const cell = document.querySelector(`#rn-ovl [data-ts="skinCell"][data-id="${id}"]`), sum = document.querySelector('#rn-ovl [data-ts="codexSum"]');
    const sc = document.documentElement.scrollHeight > innerHeight + 1;
    return { tab: document.querySelector('#rn-ovl [data-ts="codex"]') && document.querySelector('#rn-ovl [data-ts="codex"]').dataset.tab, on: cell && cell.dataset.on, own: cell && cell.dataset.own, got: sum && +sum.dataset.got, total: sum && +sum.dataset.total, scroll: sc, cells: document.querySelectorAll('#rn-ovl [data-ts="skinCell"]').length };
  }, pick.id);
  check(`${TAG} 星录卡面收藏：1 / 62、这张使用中、一页 14 格`, cx.tab === 'skins' && cx.got === 1 && cx.total === 62 && cx.own === '1' && cx.on === '1' && cx.cells === 14 && !cx.scroll, cx);
  await c.shot(`${TAG}_codex`);
  await page.click(`#rn-ovl [data-ts="skinCell"][data-id="${pick.id}"]`);
  await page.waitForTimeout(300);
  const cx2 = await page.evaluate((id) => { const cell = document.querySelector(`#rn-ovl [data-ts="skinCell"][data-id="${id}"]`); return { on: cell && cell.dataset.on, use: window.__run.flow.loadMeta().skins.use[id] }; }, pick.id);
  check(`${TAG} 点卡面：切成程序卡面并写进进度`, cx2.on === '0' && cx2.use === false, cx2);
  await page.click(`#rn-ovl [data-ts="skinCell"][data-id="${pick.id}"]`);
  await page.waitForTimeout(300);
  check(`${TAG} 再点：换回星绘卡面`, (await page.evaluate((id) => document.querySelector(`#rn-ovl [data-ts="skinCell"][data-id="${id}"]`).dataset.on, pick.id)) === '1');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // 3b) 行囊（牌组页）：有星绘卡面的卡下方挂"星绘 / 程序"开关，点一下切换
  const bag = await page.evaluate(async (id) => {
    const A = window.__run.app, C = (await import('/src/core/index.js')).CARDS, own = C[id].char === 'gunner' ? 'p2' : 'p1';
    A.run.P[own].deck.unshift({ u: A.run.uid++, id, up: false });
    A.ov = { t: 'deck', pid: own, tab: 'cards', page: 0, sort: 'get' }; A.renderOv();
    await new Promise((r) => setTimeout(r, 200));
    const chip = document.querySelector(`#rn-ovl [data-ts="skinChip"][data-id="${id}"]`), others = [...document.querySelectorAll('#rn-ovl [data-ts="skinChip"]')].filter((e) => e.dataset.id !== id).length;
    return { chip: !!chip, on: chip && chip.getAttribute('aria-pressed'), others };   // 同名卡（起始牌组里本来就有）每张都挂，别的卡不挂
  }, pick.id);
  check(`${TAG} 行囊：只有这张卡（含同名）挂开关、当前是星绘`, bag.chip && bag.on === 'true' && bag.others === 0, bag);
  await c.shot(`${TAG}_bag`);
  await page.click(`#rn-ovl [data-ts="skinChip"][data-id="${pick.id}"]`);
  await page.waitForTimeout(250);
  const bag2 = await page.evaluate((id) => { const chip = document.querySelector(`#rn-ovl [data-ts="skinChip"][data-id="${id}"]`); const card = chip && chip.parentElement.querySelector('.ts-card'); return { on: chip && chip.getAttribute('aria-pressed'), art: card && card.dataset.art, use: window.__run.flow.loadMeta().skins.use[id] }; }, pick.id);
  check(`${TAG} 行囊开关：切成程序卡面（卡面立即换、写进度）`, bag2.on === 'false' && bag2.art !== 'fig' && bag2.use === false, bag2);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // 4) 战斗手牌：同一张卡按偏好显示星绘 / 程序卡面
  const battleArt = async (useSkin, shot) => {
    await page.evaluate(async ([id, on]) => {
      const R = window.__run, A = R.app, flow = R.flow, SK = await import('/src/run/skins.js');
      const m = flow.loadMeta(); m.skins = SK.migrateSkins(m.skins); SK.toggleSkin(m.skins, id, on); flow.saveMeta(m);
      const own = (await import('/src/core/index.js')).CARDS[id].char === 'gunner' ? 'p2' : 'p1';
      const run = flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
      const mk = (ids) => ids.map((x) => ({ u: run.uid++, id: x, up: false }));
      run.P[own].deck = mk([id, 'strike', 'strike', 'defend', 'defend']);
      run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
      A.startRun(run);
    }, [pick.id, useSkin]);
    await page.waitForFunction(() => window.__ts && window.__ts.vm && window.__ts.vm() && window.__ts.vm().state, null, { timeout: 20000 });
    await idle(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate((id) => { const e = document.querySelector(`#ts-stage .ts-card[data-id="${id}"][data-size="hand"]`); const fig = e && e.querySelector('.ts-card-figl'); return { art: e && e.dataset.art, figImg: fig ? /url\(/.test(getComputedStyle(fig).backgroundImage) : false }; }, pick.id);
    await c.shot(shot);
    return r;
  };
  const bFig = await battleArt(true, `${TAG}_battle_fig`);
  check(`${TAG} 战斗手牌：用星绘卡面（人物卡图有图）`, bFig.art === 'fig' && bFig.figImg, bFig);
  const bProg = await battleArt(false, `${TAG}_battle_prog`);
  check(`${TAG} 战斗手牌：切回程序卡面`, bProg.art && bProg.art !== 'fig' && bProg.art !== 'emblem', bProg);
  // 收尾：清掉这次写的收藏（不影响别的场景）
  await page.evaluate(async () => { const SK = await import('/src/run/skins.js'); const flow = window.__run.flow; const m = flow.loadMeta(); m.skins = SK.migrateSkins({}); flow.saveMeta(m); });
  await checkErrors(page, `${TAG} card_skins`);
  summary('card_skins');
}
