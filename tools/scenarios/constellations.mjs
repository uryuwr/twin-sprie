/* 流派星座浏览器场景（UI 设计 + 玩法系统前端 2026-11-21）。
 * 运行：node tools/run.mjs constellations（1280×720）；W=1600 H=900 node tools/run.mjs constellations 再跑一次。
 * 查：奖励三选一的选卡徽章（点亮数 / "成型"小字 / 没流派的卡不画）→ 悬停徽章 = 星座盘（名字、点亮数、选这张会点亮哪颗、最顺搭档星座）
 *   → 点按钉住（触屏入口）、点别处收起 → 卡面徽章（卡窗左下角：在卡内、不压费用章 / 卡名 / 说明、强调自己那颗星）
 *   → 卡面徽章三个候选位置的对比截图（右下角 / 卡框下沿 / 选定的左下角）→ 商店货架与共享柜台也有徽章
 *   → 头像小卡的两人六枚星座 → 设置"星座成型提醒"关掉：徽章 / 卡面徽章 / 浮签星座行都藏起，存 localStorage，刷新后仍关；星录筛选照常 → 再打开
 *   → 星录（局内覆盖层）按星座筛选 → 战斗手牌的卡面徽章。
 * 每屏：不滚动、元素都在舞台内、按钮点得到、__errors 为空、静止 1 秒后没有运行中的动画。
 * 截图：work/shots/constellations_<尺寸>_<名>.png（reward / panel / pin / face / pos_a|b|c / shop / team / off / codex / hand）。 */
import { check, watchConsole, checkErrors, clickSel, hitPoint, textOverflow } from './battle_lib.mjs';
import { cstStars } from '../../src/ui/constellations.js';

const N = (code) => cstStars(code).length;   // 星数从 CORE_PIECES 现算（卡池扩充会改）

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());

/** 不滚动 / 越界 / 点不到 / 动画静止 / 无报错。 */
async function audit(page, label, o = {}) {
  await page.waitForTimeout(o.wait || 400);
  const r = await page.evaluate(() => {
    const st0 = document.getElementById('rn-stage'), S = st0.getBoundingClientRect();
    const ovl = document.querySelector('#rn-ovl .rn-ov'), st = ovl || st0;   // 有覆盖层时只查覆盖层（底下的页面本来就被盖住）
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const name = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName) + (e.dataset && e.dataset.act ? `[${e.dataset.act}=${e.dataset.arg || ''}]` : '');
    const out = [], miss = [];
    for (const e of st.querySelectorAll('*')) {
      if (e.closest('#rn-mview') || e.closest('#rn-toast') || e.closest('#rn-gain') || (e.closest('svg') && e.tagName !== 'svg')) continue;
      if (e.parentElement && e.parentElement.closest('.ts-card')) continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.left < S.left - 1 || b.top < S.top - 1 || b.right > S.right + 1 || b.bottom > S.bottom + 1) out.push({ el: name(e), l: Math.round(b.left - S.left), t: Math.round(b.top - S.top) });
    }
    for (const e of st.querySelectorAll('button[data-act], [data-act][role="button"]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      let ok = false;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5]]) {
        const t = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (t && (t === e || e.contains(t))) { ok = true; break; }
      }
      if (!ok) { const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); miss.push({ el: name(e), by: t ? name(t) : null }); }
    }
    const inner = [...st0.querySelectorAll('*')].filter((e) => { const cs = getComputedStyle(e); return (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1); }).length;
    return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight, inner, out: out.slice(0, 5), nOut: out.length, miss: miss.slice(0, 5), nMiss: miss.length };
  });
  check(`${TAG} ${label}：整页与面板都不滚动`, r.sw <= r.w && r.sh <= r.h && r.inner === 0, r);
  check(`${TAG} ${label}：看得见的元素都在舞台内`, r.nOut === 0, r.out);
  check(`${TAG} ${label}：按钮都点得到`, r.nMiss === 0, r.miss);
  if (!o.quick) {
    await page.waitForTimeout(900);
    const n = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    check(`${TAG} ${label}：静止后没有运行中的动画`, n === 0, n);
  }
  await checkErrors(page, `${TAG} ${label}`);
}
/** 舞台坐标的矩形（设计像素）。 */
const drect = (page, sel, i = 0) => page.evaluate(([sel, i]) => {
  const e = document.querySelectorAll(sel)[i]; if (!e) return null;
  const S = document.getElementById(e.closest('#ts-stage') ? 'ts-stage' : 'rn-stage').getBoundingClientRect(), k = S.width / 1600, b = e.getBoundingClientRect();
  return { x: (b.left - S.left) / k, y: (b.top - S.top) / k, w: b.width / k, h: b.height / k, sx: b.left, sy: b.top, sw: b.width, sh: b.height };
}, [sel, i]);
const shown = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return e.getBoundingClientRect().width > 0; }).length, sel);

/** 开一局，给露缇亚（1P）牌组放 L1 的三颗星，进一个奖励三选一（1P：L1 缺的第 3 颗 / 起始牌 / 双人卡；2P：G3 / G1 / 通用）。 */
async function setupReward(page) {
  return page.evaluate(() => {
    const { app: A, flow } = window.__run;
    const run = flow.newRun(11, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    for (const id of ['meteorSlash', 'starDance', 'multiply']) flow.addCard(run, 'p1', id);
    flow.addCard(run, 'p2', 'ignite');
    A.startRun(run);
    run.step = flow.mkReward('战斗胜利 · 测试', 'card', 15, { p1: ['starChase', 'strike', 'concert'], p2: ['blastShell', 'twinBurst', 'starWall'] });
    A.render();
    return A.screenName();
  });
}

export default async function (page, c) {
  watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts.cst'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  check(`${TAG} 默认开：<html data-cst="on">`, (await page.evaluate(() => document.documentElement.dataset.cst)) === 'on');

  /* 1. 奖励三选一：选卡徽章 */
  check(`${TAG} 进奖励`, (await setupReward(page)) === 'reward');
  await page.waitForTimeout(500);
  const chips = await page.evaluate(() => [...document.querySelectorAll('[data-ts="cstChip"]')].map((e) => ({ code: e.dataset.code, cid: e.dataset.cid, pid: e.closest('[data-for]').dataset.for, t: e.innerText.replace(/\s+/g, ''), forms: e.classList.contains('is-forms') })));
  check(`${TAG} 奖励：有流派的候选卡才有徽章（1P 一枚、2P 两枚）`, chips.length === 3 && chips.filter((x) => x.pid === 'p1').length === 1, chips);
  const L1chip = chips.find((x) => x.code === 'L1');
  check(`${TAG} 奖励：L1 徽章 3/${N('L1')} + "成型"（拿了第 4 颗就成型）`, L1chip && L1chip.t.startsWith(`3/${N('L1')}`) && L1chip.t.includes('成型') && L1chip.forms, L1chip);
  const g3 = chips.find((x) => x.code === 'G3');
  check(`${TAG} 奖励：2P 的 G3 徽章 1/${N('G3')}、不报成型`, g3 && g3.t.startsWith(`1/${N('G3')}`) && !g3.forms, g3);
  // 徽章在卡的右上角、压一点在卡外，不压费用章与伏星封印钮（卡面右上 147,21）
  const cr = await drect(page, '[data-ts="cstChip"][data-code="L1"]'), card = await drect(page, '.rn-slot-c[data-arg="p1:0"] .rn-cw');
  check(`${TAG} 奖励：徽章贴在卡的右上角`, cr && card && cr.x + cr.w > card.x + card.w - 4 && cr.x + cr.w <= card.x + card.w + 12 && cr.y < card.y && cr.y + cr.h < card.y + 24, { cr, card });
  await audit(page, '奖励（选卡徽章）');
  const ov = await textOverflow(page, '#rn-stage').catch((e) => [{ err: String(e) }]);
  check(`${TAG} 奖励：文字溢出体检为 0`, !ov || !ov.length, (ov || []).slice(0, 3));
  await c.shot(`${TAG}_reward`);

  /* 2. 悬停徽章 = 星座盘；点按钉住；点别处收起 */
  let h = await hitPoint(page, '[data-ts="cstChip"][data-code="L1"]');
  await page.mouse.move(h.x, h.y, { steps: 4 });
  await page.waitForTimeout(250);
  let tip = await page.evaluate(() => { const t = document.getElementById('rn-tip'); return { on: t.classList.contains('is-on'), cst: t.classList.contains('is-cst'), text: t.innerText, svg: !!t.querySelector('svg.cst.is-prog'), pv: !!t.querySelector('.cst-pv') }; });
  check(`${TAG} 悬停徽章 → 星座盘`, tip.on && tip.cst && tip.svg, tip);
  check(`${TAG} 星座盘：名字 / 点亮数 / 快成型 / 选这张点亮主星并成型 / 最顺搭档星座`, /流星连斩/.test(tip.text) && new RegExp(String.raw`3\s*/\s*` + N('L1')).test(tip.text) && /再点亮 1 颗就成型/.test(tip.text) && /选这张：点亮主星「星芒追刺」，星座成型/.test(tip.text) && /最顺的搭档星座/.test(tip.text) && /引爆火/.test(tip.text) && tip.pv, tip.text);
  const tr = await drect(page, '#rn-tip');
  check(`${TAG} 星座盘在舞台内`, tr && tr.x >= 0 && tr.y >= 0 && tr.x + tr.w <= 1600 && tr.y + tr.h <= 900, tr);
  await c.shot(`${TAG}_panel`);
  await page.mouse.click(h.x, h.y);
  await page.waitForTimeout(150);
  const pin = await page.evaluate(() => ({ pin: !!document.querySelector('[data-ts="cstChip"].is-pin'), on: document.getElementById('rn-tip').classList.contains('is-on'), sc: window.__run.screen(), pick: window.__run.app.run.step.cols.p1.pick }));
  check(`${TAG} 点按徽章 = 钉住星座盘（不会顺带选卡）`, pin.pin && pin.on && pin.sc === 'reward' && !pin.pick, pin);
  await page.mouse.move(h.x + 400, h.y + 300, { steps: 4 });
  await page.waitForTimeout(200);
  check(`${TAG} 钉住后移开指针，星座盘还在`, await page.evaluate(() => document.getElementById('rn-tip').classList.contains('is-on') && document.getElementById('rn-tip').classList.contains('is-cst')));
  await c.shot(`${TAG}_pin`);
  const blank = await page.evaluate(() => { const S = document.getElementById('rn-stage').getBoundingClientRect(), k = S.width / 1600; return { x: S.left + 800 * k, y: S.top + 760 * k }; });
  await page.mouse.click(blank.x, blank.y);
  await page.waitForTimeout(150);
  check(`${TAG} 点别处 = 收起星座盘`, await page.evaluate(() => !document.getElementById('rn-tip').classList.contains('is-on') && !document.querySelector('.is-pin')));
  // 悬停卡本身：浮签末尾有星座行
  h = await hitPoint(page, '.rn-slot-c[data-arg="p1:0"] .ts-card-desc');
  await page.mouse.move(h.x, h.y, { steps: 4 });
  await page.waitForTimeout(200);
  tip = await page.evaluate(() => document.getElementById('rn-tip').innerText);
  check(`${TAG} 悬停卡：浮签有"星座：流星连斩星座 3/${N('L1')}，拿了它就成型"`, tip.includes(`星座：流星连斩星座 3/${N('L1')}，拿了它就成型`), tip);
  await page.mouse.move(blank.x, blank.y);

  /* 3. 卡面徽章：卡窗左下角 */
  const face = await page.evaluate(() => {
    const cw = document.querySelector('.rn-slot-c[data-arg="p1:0"] .ts-card'), b = cw.querySelector('.ts-card-cst'), R = cw.getBoundingClientRect(), k = R.width / 168;
    const rel = (e) => { const r = e.getBoundingClientRect(); return { x: (r.left - R.left) / k, y: (r.top - R.top) / k, w: r.width / k, h: r.height / k }; };
    return b ? { b: rel(b), me: !!b.querySelector('.cst-st.me'), cost: rel(cw.querySelector('.ts-card-cost')), name: rel(cw.querySelector('.ts-card-name')), desc: rel(cw.querySelector('.ts-card-desc')), ok: getComputedStyle(b).display !== 'none' } : null;
  });
  const hitR = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
  check(`${TAG} 卡面徽章：在卡窗左下角（9..33, 87..111）`, face && face.ok && Math.abs(face.b.x - 9) < 1 && Math.abs(face.b.y - 87) < 1 && Math.abs(face.b.w - 24) < 1, face && face.b);
  check(`${TAG} 卡面徽章：不压费用章 / 卡名 / 说明`, face && !hitR(face.b, face.cost) && !hitR(face.b, face.name) && !hitR(face.b, face.desc), face);
  check(`${TAG} 卡面徽章：强调这张卡自己那颗星`, face && face.me);
  check(`${TAG} 起始牌 / 双人卡没有卡面徽章`, await page.evaluate(() => !document.querySelector('.rn-slot-c[data-arg="p1:1"] .ts-card-cst') && !document.querySelector('.rn-slot-c[data-arg="p1:2"] .ts-card-cst')));
  const cardR = await drect(page, '.rn-slot-c[data-arg="p1:0"] .rn-cw');
  const fclip = { x: cardR.sx - 14, y: cardR.sy - 18, width: cardR.sw + 28, height: cardR.sh + 26 };
  await c.shot(`${TAG}_face`, { clip: fclip });

  /* 3b. 卡面徽章位置对比（只为截图：临时样式把徽章挪到候选位置，截完撤掉；人物卡用枪口 / 持剑手在右下的几张） */
  await page.evaluate(() => {
    const { app: A, flow } = window.__run;
    A.run.step = flow.mkReward('卡面徽章位置对比', 'card', 0, { p1: ['watchOath', 'meteorRain', 'riftPierce'], p2: ['roseRapid', 'flowBarrage', 'burnOut'] });
    A.render();
  });
  await page.waitForTimeout(400);
  const colR = await page.evaluate(() => { const a = document.querySelector('.rn-rcol[data-pid="p1"] .rn-rslots').getBoundingClientRect(), b = document.querySelector('.rn-rcol[data-pid="p2"] .rn-rslots').getBoundingClientRect(); return { x: a.left - 12, y: a.top - 20, width: b.right - a.left + 24, height: a.height + 28 }; });
  const POS = { a: null, b: '.ts-card-face > .ts-card-cst { left: 136px !important; top: 88px !important; }', c: '.ts-card-face > .ts-card-cst { left: 73px !important; top: 220px !important; }' };
  for (const [k, css] of Object.entries(POS)) {
    await page.evaluate((css) => { let s = document.getElementById('cst-pos-test'); if (!s) { s = document.createElement('style'); s.id = 'cst-pos-test'; document.head.appendChild(s); } s.textContent = css || ''; }, css);
    await page.waitForTimeout(120);
    await c.shot(`${TAG}_pos_${k}`, { clip: colR });
  }
  await page.evaluate(() => { const s = document.getElementById('cst-pos-test'); if (s) s.remove(); });

  /* 4. 商店：货架与共享柜台 */
  const sj = await page.evaluate(() => {
    const { app: A, flow } = window.__run;
    const run = flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null; run.P.p1.gold = run.P.p2.gold = 400;
    for (const id of ['meteorSlash', 'stepUp', 'riftPierce']) flow.addCard(run, 'p1', id);
    const ks = run.map.nodes.filter((n) => run.map.type[n] === 'S');
    A.startRun(run);
    if (!ks.length) return { screen: A.screenName() };
    flow.enterNode(run, ks[0], A); A.render();
    return { screen: A.screenName() };
  });
  check(`${TAG} 进商店`, sj.screen === 'shop', sj);
  await page.waitForTimeout(400);
  const shopChips = await page.evaluate(() => {
    const all = [...document.querySelectorAll('.rn-ware .rn-cw')];
    const want = all.filter((cw) => cw.querySelector('.ts-card-cst')).length, got = all.filter((cw) => cw.querySelector('[data-ts="cstChip"]')).length;
    return { cards: all.length, want, got };
  });
  check(`${TAG} 商店：有流派的货（卡面带星座徽章的）都有选卡徽章`, shopChips.cards > 0 && shopChips.want > 0 && shopChips.want === shopChips.got, shopChips);
  const halfHit = await page.evaluate(() => [...document.querySelectorAll('.rn-ware')].filter((w) => w.querySelector('.rn-half') && w.querySelector('.cst-chip')).map((w) => {
    const a = w.querySelector('.rn-half').getBoundingClientRect(), b = w.querySelector('.cst-chip').getBoundingClientRect();
    return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * (Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) ? 1 : 0);
  }));
  check(`${TAG} 商店："半价"签不被星座徽章压住（≤ 6px）`, halfHit.every((x) => x <= 6), halfHit);
  await audit(page, '商店（选卡徽章）');
  await c.shot(`${TAG}_shop`);

  /* 5. 头像小卡：两人各三枚星座 */
  check(`${TAG} 回到奖励`, (await setupReward(page)) === 'reward');
  await page.waitForTimeout(300);
  await clickSel(page, '.sm-badge[data-team="p1"]');
  await page.waitForTimeout(450);
  const team = await page.evaluate(() => { const t = document.querySelector('.sm-team.is-on'); return t ? { minis: [...t.querySelectorAll('[data-ts="cstMini"]')].map((e) => e.dataset.code + ':' + e.innerText.replace(/\s+/g, '')) } : null; });
  check(`${TAG} 头像小卡：露缇亚的 L1–L3 与点亮数（L1 3/${N('L1')}）`, team && team.minis.length === 3 && team.minis[0].startsWith(`L1:3/${N('L1')}`), team);
  h = await hitPoint(page, '.sm-team.is-on [data-ts="cstMini"][data-code="L1"]');
  await page.mouse.move(h.x, h.y, { steps: 4 });
  await page.waitForTimeout(250);
  tip = await page.evaluate(() => { const t = document.getElementById('rn-tip'); return { on: t.classList.contains('is-on') && t.classList.contains('is-cst'), text: t.innerText }; });
  check(`${TAG} 小卡的星座：悬停 = 星座盘（不带"选这张"）`, tip.on && /流星连斩/.test(tip.text) && !/选这张/.test(tip.text), tip);
  await audit(page, '头像小卡（星座）', { quick: true });
  await c.shot(`${TAG}_team`);
  await page.mouse.move(blank.x, blank.y);
  await clickSel(page, '.sm-badge[data-team="p2"]');
  await page.waitForTimeout(450);
  const team2 = await page.evaluate(() => { const t = document.querySelector('.sm-team.is-on'); return t ? [...t.querySelectorAll('[data-ts="cstMini"]')].map((e) => e.dataset.code) : null; });
  check(`${TAG} 头像小卡：菲儿的 G1–G3`, team2 && team2.join() === 'G1,G2,G3', team2);
  await clickSel(page, '.sm-badge[data-team="p2"]');

  /* 5b. 地图的头像小卡（map.js 自己画徽章）也有三枚星座 */
  await page.evaluate(() => { const A = window.__run.app; A.run.steps = []; A.run.step = null; A.render(); });
  await page.waitForTimeout(800);
  if (await page.evaluate(() => !!document.querySelector('[data-ts="mapGo"]'))) { await clickSel(page, '[data-ts="mapGo"]'); await page.waitForTimeout(700); }
  await clickSel(page, '.sm-badge[data-team="p1"]');
  await page.waitForTimeout(450);
  const mt = await page.evaluate(() => { const t = document.querySelector('.sm-team.is-on'); return t ? [...t.querySelectorAll('[data-ts="cstMini"]')].map((e) => e.dataset.code + ':' + e.innerText.replace(/\s+/g, '')) : null; });
  check(`${TAG} 地图头像小卡：露缇亚 L1–L3（L1 3/${N('L1')}）`, mt && mt.length === 3 && mt[0].startsWith(`L1:3/${N('L1')}`), mt);
  await audit(page, '地图头像小卡（星座）', { quick: true });
  await c.shot(`${TAG}_map_team`);
  check(`${TAG} 回到奖励（地图之后）`, (await setupReward(page)) === 'reward');
  await page.waitForTimeout(300);

  /* 6. 设置关掉"星座成型提醒" */
  await clickSel(page, '[data-act="settings"]');
  await page.waitForTimeout(300);
  await clickSel(page, '[data-act="setTab"][data-arg="show"]');
  await page.waitForTimeout(200);
  check(`${TAG} 设置 → 显示：有"星座成型提醒"，当前开`, await page.evaluate(() => /星座成型提醒/.test(document.querySelector('[data-ts="runSettings"]').innerText) && !!document.querySelector('[data-act="setVal"][data-arg="cst:开"].is-on')));
  await audit(page, '设置 · 显示（多一行）', { quick: true });
  const sov = await textOverflow(page, '#rn-ovl').catch((e) => [{ err: String(e) }]);
  check(`${TAG} 设置 · 显示：文字溢出体检为 0`, !sov || !sov.length, (sov || []).slice(0, 3));
  await clickSel(page, '[data-act="setVal"][data-arg="cst:关"]');
  await page.waitForTimeout(150);
  await c.shot(`${TAG}_set`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  let off = await page.evaluate(() => ({ attr: document.documentElement.dataset.cst, ls: localStorage.getItem('ts.cst') }));
  check(`${TAG} 关掉：<html data-cst="off">、localStorage ts.cst = off`, off.attr === 'off' && off.ls === 'off', off);
  check(`${TAG} 关掉：选卡徽章、卡面徽章立即藏起（不用重进界面）`, (await shown(page, '[data-ts="cstChip"]')) === 0 && (await shown(page, '.ts-card-cst')) === 0);
  h = await hitPoint(page, '.rn-slot-c[data-arg="p1:0"] .ts-card-desc');
  await page.mouse.move(h.x, h.y, { steps: 4 });
  await page.waitForTimeout(200);
  check(`${TAG} 关掉：卡牌浮签里没有星座行`, await page.evaluate(() => { const t = document.getElementById('rn-tip'); return t.classList.contains('is-on') && !/星座：/.test(t.innerText); }));
  await page.mouse.move(blank.x, blank.y);
  await audit(page, '关掉提醒后的奖励', { quick: true });
  await c.shot(`${TAG}_off`);
  // 刷新后仍关（存在本机）
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await setupReward(page);
  await page.waitForTimeout(300);
  check(`${TAG} 刷新后仍关`, (await page.evaluate(() => document.documentElement.dataset.cst)) === 'off' && (await shown(page, '[data-ts="cstChip"]')) === 0);
  // 星录的星座筛选不受影响
  await clickSel(page, '.sm-badge[data-team="p1"]');
  await page.waitForTimeout(400);
  await clickSel(page, '.sm-team.is-on [data-ts="codexOpen"]');
  await page.waitForTimeout(400);
  check(`${TAG} 关掉提醒：星录的星座筛选照常在`, (await shown(page, '[data-ts="codexFlow"]')) === 3);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  // 再打开
  await clickSel(page, '[data-act="settings"]');
  await page.waitForTimeout(300);
  await clickSel(page, '[data-act="setTab"][data-arg="show"]');
  await clickSel(page, '[data-act="setVal"][data-arg="cst:开"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check(`${TAG} 再打开：徽章回来`, (await page.evaluate(() => document.documentElement.dataset.cst)) === 'on' && (await shown(page, '[data-ts="cstChip"]')) === 3);

  /* 7. 星录（局内覆盖层）按星座筛选 */
  if (!(await page.evaluate(() => !!document.querySelector('.sm-team.is-on[data-for="p1"]')))) await clickSel(page, '.sm-badge[data-team="p1"]');
  await page.waitForTimeout(400);
  await clickSel(page, '.sm-team.is-on [data-ts="codexOpen"]');
  await page.waitForTimeout(400);
  check(`${TAG} 星录：左栏三个星座按钮`, (await shown(page, '[data-ts="codexFlow"]')) === 3);
  await clickSel(page, '[data-ts="codexFlow"][data-code="L1"]');
  await page.waitForTimeout(250);
  const cx = await page.evaluate(() => ({ on: !!document.querySelector('[data-ts="codexFlow"][data-code="L1"].is-on'), cells: [...document.querySelectorAll('[data-ts="codexCard"]')].map((e) => ({ id: e.dataset.id, on: e.dataset.on === '1', b: !!e.querySelector('.ts-card-cst svg.cst-L1') })) }));
  check(`${TAG} 星录筛选 L1：只剩已录入的 L1 卡，卡面徽章都是 L1`, cx.on && cx.cells.length > 0 && cx.cells.every((x) => x.on && x.b), cx);
  await audit(page, '星录 · 星座筛选', { quick: true });
  const lt = await page.evaluate(() => { const L = document.querySelector('.cx-left'); return { sh: L.scrollHeight, ch: L.clientHeight }; });
  check(`${TAG} 星录左栏没被撑出（流派三行做成 64 高按钮后）`, lt.sh <= lt.ch + 1, lt);
  await c.shot(`${TAG}_codex`);
  await clickSel(page, '[data-ts="codexFlow"][data-code="L1"]');
  await page.waitForTimeout(200);
  check(`${TAG} 星录：再点取消筛选`, await page.evaluate(() => !document.querySelector('[data-ts="codexFlow"].is-on')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  /* 8. 战斗手牌：卡面徽章 */
  await page.evaluate(() => {
    const { app: A, flow } = window.__run;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = [];
    run.P.p1.deck = ['meteorSlash', 'starDance', 'stepUp', 'riftPierce', 'fallingStar', 'strike', 'defend'].map((id, i) => ({ u: 500 + i, id, up: false }));
    run.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
    A.startRun(run);
  });
  await page.waitForFunction(() => window.__ts && document.querySelectorAll('[data-ts="card"]').length >= 5, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const hand = await page.evaluate(() => [...document.querySelectorAll('[data-ts="card"][data-pid="p1"]')].map((e) => ({ id: e.querySelector('[data-ts="cardView"]').dataset.id, b: e.querySelector('.ts-card-cst svg') ? e.querySelector('.ts-card-cst svg').dataset.cst : null })));
  const want = { meteorSlash: 'L1', starDance: 'L1', stepUp: 'L2', riftPierce: 'L3', fallingStar: 'L3' };
  check(`${TAG} 战斗手牌：流派卡带对应星座徽章，起始牌没有`, hand.length > 0 && hand.every((x) => (want[x.id] || null) === x.b), hand);
  await c.shot(`${TAG}_hand`);
  await checkErrors(page, `${TAG} 战斗手牌`);
}
