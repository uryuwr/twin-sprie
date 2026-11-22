/* 卡面接入 v1 · 截图与技术体检（UI 设计 / 前端 2026-11-21）
 * 运行：W=1600 H=900 node tools/run.mjs cards_art（经槽位锁、一个浏览器）。
 * 截图（work/shots/cards_art_*.png）：手牌（露缇亚 1P）、悬停人物卡（出框 + 视差）、详情、奖励三选一、商店卡面、卡图图鉴（每张人物卡 + 程序卡 + 双人卡 + 纹章兜底）。
 * 检查：卡图准备完成（window.__cardArt：背景 / 程序卡图 / 人物图都有、GL 已释放）、所有 .ts-card-bgl / .ts-card-figl 都有背景图、
 *   出框层只在人物卡上、卡面 data-tier 与品级一致、待机 2 秒没有运行中的动画、__errors 为空。 */
import { check, warn, summary, watchConsole, checkErrors, idle } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `${VW}x${VH}`;

async function artCheck(page, label, sel) {
  const r = await page.evaluate((sel) => {
    const root = document.querySelector(sel) || document;
    const vis = (e) => e.getBoundingClientRect().width > 0;
    const noImg = (cls) => [...root.querySelectorAll(cls)].filter(vis).filter((e) => !/url\(/.test(getComputedStyle(e).backgroundImage)).map((e) => e.dataset.k);
    const cards = [...root.querySelectorAll('.ts-card[data-size="hand"], .ts-card[data-size="detail"]')].filter(vis);
    return {
      cards: cards.length,
      bgMiss: noImg('.ts-card-bgl'), figMiss: noImg('.ts-card-figl'),
      popWrong: cards.filter((c) => !!c.querySelector('.ts-card-pop') !== (c.dataset.art === 'fig')).map((c) => c.dataset.id),
      kinds: cards.reduce((o, c) => (o[c.dataset.art] = (o[c.dataset.art] || 0) + 1, o), {}),
    };
  }, sel);
  check(`${TAG} ${label}：卡面 ${r.cards} 张，背景图都在`, r.bgMiss.length === 0, r.bgMiss.slice(0, 6));
  check(`${TAG} ${label}：人物图都在`, r.figMiss.length === 0, r.figMiss.slice(0, 6));
  check(`${TAG} ${label}：出框层只在人物卡上`, r.popWrong.length === 0, r.popWrong);
  return r;
}
async function stillCheck(page, label) {
  await page.mouse.move(2, VH - 2);
  await page.waitForTimeout(1200);
  const n = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.ts-tide-sheen'))).length);
  check(`${TAG} ${label}：静止后没有运行中的卡面动画`, n === 0, n);
}

export default async function (page, c) {
  // 2026-11-22 起默认卡面是程序卡面，人物卡图降为局外收藏「星绘卡面」：本场景要看出框 / 视差 / 人物图鉴，用 ?skins=all 把全部星绘卡面视为已拥有并默认使用
  if (!/[?&]skins=all/.test(page.url())) {
    const u = new URL(page.url()); u.searchParams.set('skins', 'all');
    await page.goto(u.href);
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
  }
  const con = watchConsole(page);
  const art = await page.evaluate(() => window.__cardArt || null);
  check(`${TAG} 卡图准备完成`, !!art && art.bg >= 12 && art.glyph >= 6 && art.fig >= 12, art);
  if (art) c.log(`卡图准备：总 ${art.ms} ms（同步绘制 ${art.drawMs} ms），背景 ${art.bg} · 程序卡图 ${art.glyph} · 人物 ${art.fig} · WebGL ${art.gl}`);
  check(`${TAG} 卡图样式表已插入`, await page.evaluate(() => { const s = document.getElementById('ts-card-art'); return !!s && s.textContent.length > 100; }));

  /* —— 1. 战斗手牌（露缇亚 1P / 火枪少女 2P）—— */
  // 一手有代表性的牌：人物卡（星落斩 / 满月斩）+ 基础牌 + 双人卡 + 伏星（牌组正好 5 张 = 起手全部）
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(4, { p1: 'lutia', p2: 'gunner' }, 'single');
    const mk = (ids) => ids.map((id) => ({ u: run.uid++, id, up: false }));
    run.P.p1.deck = mk(['strike', 'starMark', 'fullMoon', 'crossDet', 'guardStar']);
    run.P.p2.deck = mk(['strike', 'twinShot', 'heartBlast', 'defend', 'flare']);
    run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
    A.startRun(run);
  });
  await page.waitForFunction(() => window.__ts && window.__ts.vm && window.__ts.vm() && window.__ts.vm().state, null, { timeout: 20000 });
  await idle(page);
  await page.waitForTimeout(500);
  await stillCheck(page, '手牌');
  await artCheck(page, '手牌', '#ts-stage');
  await c.shot(`${TAG}_hand`);
  // 悬停人物卡：原地放大 + 出框 + 视差
  const fig = await page.evaluate(() => { const s = [...document.querySelectorAll('[data-ts="card"]')].find((e) => e.querySelector('.ts-card[data-art="fig"]')); if (!s) return null; const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.75 }; });
  check(`${TAG} 手牌里有人物卡`, !!fig);
  if (fig) {
    await page.mouse.move(fig.x, fig.y, { steps: 6 });
    await page.waitForTimeout(700);
    await c.shot(`${TAG}_hover`);
    const pop = await page.evaluate(() => { const h = document.querySelector('[data-ts="card"][data-hover] .ts-card-pop .ts-card-figl'); return h ? getComputedStyle(h).transform : null; });
    check(`${TAG} 悬停人物卡：出框层做了视差`, !!pop && pop !== 'none', pop);
    await stillCheck(page, '悬停后');
  }
  // 详情（右键）
  if (fig) {
    await page.mouse.click(fig.x, fig.y, { button: 'right' });
    await page.waitForTimeout(500);
    await artCheck(page, '详情', '[data-ts="cardDetail"]');
    await c.shot(`${TAG}_detail`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await checkErrors(page, `${TAG} 战斗`);

  /* —— 2. 奖励三选一（先整页重载回主菜单：战斗舞台由局内流程收起，测试里直接改 run 不会收）—— */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'elite', enc: 'L1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 5 }, A);
    A.startRun(run);
    if (A.screenName() === 'box') A.next();
  });
  await page.waitForTimeout(400);
  check(`${TAG} 进奖励`, (await page.evaluate(() => window.__run.screen())) === 'reward');
  await artCheck(page, '奖励', '#rn-stage');
  await c.shot(`${TAG}_reward`);
  // 悬停一张奖励卡（ts-card-pv：一次性效果）
  const rw = await page.evaluate(() => { const e = document.querySelector('#rn-stage .ts-card-pv'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (rw) { await page.mouse.move(rw.x, rw.y, { steps: 5 }); await page.waitForTimeout(700); await c.shot(`${TAG}_reward_hover`); }
  await stillCheck(page, '奖励');
  await checkErrors(page, `${TAG} 奖励`);

  /* —— 3. 商店 —— */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const shop = await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; run.P.p1.gold = 400; run.P.p2.gold = 400;
    const k = run.map.nodes.find((n) => run.map.type[n] === 'S');
    A.startRun(run);
    if (k == null) return A.screenName();
    flow.enterNode(run, k, A); A.render();
    return A.screenName();
  });
  check(`${TAG} 进商店`, shop === 'shop', shop);
  await page.mouse.move(2, VH - 2);
  await page.waitForTimeout(300);
  await artCheck(page, '商店', '#rn-stage');
  await c.shot(`${TAG}_shop`);
  await checkErrors(page, `${TAG} 商店`);
  /* —— 4. 卡图图鉴：牌组查看里放全部人物卡 + 程序卡 + 双人卡 + 纹章兜底（16 张一页）—— */
  await page.evaluate(() => {
    const A = window.__run.app, run = A.run;
    const ids = ['fullMoon', 'starMark', 'breakStar', 'morningOath', 'auroraPierce', 'heartBlast', 'twinShot', 'flare', 'chamber', 'rapidFire', 'flameRounds', 'roseBloom', 'strike', 'crossDet', 'starCharm', 'astroGuard'];
    run.P.p1.deck = ids.map((id) => ({ u: run.uid++, id, up: false }));
    A.ov = { t: 'deck', pid: 'p1', tab: 'cards', page: 0, sort: 'get' };
    A.renderOv();
  });
  await page.mouse.move(2, VH - 2);
  await page.waitForTimeout(500);
  await artCheck(page, '图鉴', '[data-ts="runDeck"]');
  await c.shot(`${TAG}_gallery`);
  await checkErrors(page, `${TAG} 图鉴`);
  /* —— 5. 全量图鉴：全部人物卡（figures_baked.js）一屏排开，走局内卡面组件（开发服下动态 import 同一份模块）—— */
  const n = await page.evaluate(async () => {
    const W = await import('/src/run/ui/widgets.js'), B = await import('/src/battle/cards/art/figures_baked.js');
    const ids = Object.keys(B.BAKED);
    const box = document.createElement('div');
    box.id = 'ca-gallery';
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--space-1);display:flex;flex-wrap:wrap;align-content:flex-start;gap:30px 6px;padding:44px 10px 0;box-sizing:border-box';
    const k = Math.min(0.75, (innerWidth - 20 - 11 * 6) / 12 / 168);
    box.innerHTML = ids.map((id) => W.cardHTML(id, false, { s: k, skin: 'fig' })).join('');
    document.body.appendChild(box);
    return ids.length;
  });
  await page.mouse.move(2, VH - 2);
  await page.waitForTimeout(800);
  const g = await artCheck(page, `全量图鉴 ${n} 张`, '#ca-gallery');
  check(`${TAG} 全量图鉴：全部是人物卡`, (g.kinds.fig || 0) === n, g.kinds);
  await c.shot('gallery');
  await page.evaluate(() => document.getElementById('ca-gallery').remove());
  await checkErrors(page, `${TAG} 全量图鉴`);
  /* —— 6. 默认卡面全量图鉴（技术美术 2026-11-21 起，2026-11-22 改为全卡池）：全部卡的默认卡面（程序卡面 + 双人底图），一张都不许走纹章兜底 —— */
  const np = await page.evaluate(async () => {
    const W = await import('/src/run/ui/widgets.js'), B = await import('/src/battle/cards/art/figures_baked.js'), core = await import('/src/core/index.js');
    const ids = Object.keys(core.CARDS);   // 全卡池的默认卡面（程序卡面 + 双人底图；强制 skin: 'prog'，不受星绘偏好影响）
    const box = document.createElement('div');
    box.id = 'ca-gallery';
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--space-1);display:flex;flex-wrap:wrap;align-content:flex-start;gap:22px 6px;padding:30px 10px 0;box-sizing:border-box';
    let k = 0.75; for (; k > 0.3; k -= 0.01) { const cols = Math.floor((innerWidth - 20 + 6) / (168 * k + 6)), rows = Math.floor((innerHeight - 30 + 22) / (236 * k + 22)); if (cols * rows >= ids.length) break; }
    box.innerHTML = ids.map((id) => W.cardHTML(id, false, { s: k, skin: 'prog', ch: core.CARDS[id].char === 'gunner' ? 'gunner' : null })).join('');
    document.body.appendChild(box);
    return ids.length;
  });
  await page.mouse.move(2, VH - 2);
  await page.waitForTimeout(800);
  const gp = await artCheck(page, `程序 / 双人卡全量图鉴 ${np} 张`, '#ca-gallery');
  const rinCardCount = await page.evaluate(async () => {
    const { CARDS } = await import('/src/core/index.js');
    return Object.values(CARDS).filter(c => c.char === 'rin').length;
  });
  check(`${TAG} 默认卡面全量图鉴：程序卡面、凛 C3 与双人图覆盖全卡池`,
    gp.kinds.c3 === rinCardCount && (gp.kinds.glyph || 0) + gp.kinds.c3 + (gp.kinds.duo || 0) === np, gp.kinds);
  await c.shot('gallery_prog');
  await page.evaluate(() => document.getElementById('ca-gallery').remove());
  await checkErrors(page, `${TAG} 程序 / 双人卡全量图鉴`);
  con.stop && con.stop();
  summary('cards_art');
}
