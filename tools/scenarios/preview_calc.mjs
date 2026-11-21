/* 预览来源分解（v1.4.1 卡牌与数值岗）：瞄准时目标胸口的预估标签多一行算式（core selectors.preview 的 calc），常显、不靠悬停。
 * 运行：node tools/run.mjs preview_calc
 * 局面：H1 seed 2、speed 0。1P 用星落斩给 e1 刻 2 层（__ts.dispatch），切到 2P，选定位射击、悬停 e1：
 *   预估 −9，算式"3 + 引爆 2 层 × 3（6） = 9"（3 基础 + 引爆 2 层 × 每层 3）。再选防御看格挡（单一来源时不显示算式）。 */
import { check, summary, watchConsole, checkErrors, open, idle, state, vmOf, clickSel, hoverSel, park, cardSel, hitSel, uidOf } from './battle_lib.mjs';

export default async function (page, c) {
  const con = watchConsole(page);
  await open(page, 'enc=H1&seed=2&speed=0');
  await park(page);
  const uStar = await uidOf(page, 'p1', 'starMark');
  const r1 = await page.evaluate((u) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: 'e1' }), uStar);
  await idle(page);
  const S = await state(page);
  check('1P 星落斩给 e1 刻下 2 层', r1 && r1.ok !== false && S.enemies[0].marks.p1 === 2, S.enemies[0].marks);
  await page.keyboard.press('Tab');
  await idle(page);
  const uPin = await uidOf(page, 'p2', 'pinShot');
  await clickSel(page, cardSel('p2', uPin));
  await page.waitForTimeout(150);
  await hoverSel(page, hitSel('e1'), 10);
  await page.waitForTimeout(250);
  const v = await vmOf(page);
  const pv = v.aim && v.aim.preview && v.aim.preview.e1;
  const dom = await page.evaluate(() => {
    const t = document.querySelector('.ts-card-tag');
    const calc = t && t.querySelector('.ts-card-calc');
    const r = calc && calc.getBoundingClientRect();
    return { shown: !!t && getComputedStyle(t).display !== 'none', main: t ? (t.querySelector('b') || {}).textContent : '', calc: calc ? calc.textContent : '', w: r ? r.width : 0, h: r ? r.height : 0 };
  });
  check('core 预览带算式：3 + 引爆 2 层 × 3（6） = 9', pv && pv.hpLoss === 9 && pv.calc === '3 + 引爆 2 层 × 3（6） = 9', pv && pv.calc);
  check('预估标签显示 −9 和算式（与 core 一致）', dom.shown && dom.main === '−9' && dom.calc === (pv && pv.calc) && dom.w > 0 && dom.h > 0, dom);
  await c.shot('01_pin_det_calc');
  // 卡面文案规范 v1.4.1 把估宽上限放宽到 TEXT_MAX（4 行）：把全部卡（含升级版）按手牌尺寸真排一遍，说明文字不能出说明区
  const fit = await page.evaluate(async () => {
    const core = await import('/src/core/index.js');
    const card = await import('/src/battle/cards/card.js');
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:0;top:0;opacity:0;pointer-events:none;';
    (document.querySelector('#ts-stage') || document.body).appendChild(host);
    const STUB = { rules: core.RULES, players: {}, enemies: [] };
    const bad = []; let n = 0, maxLines = 0, tallest = null;
    for (const id of Object.keys(core.CARDS)) for (const up of [0, 1]) {
      if (up && !core.CARDS[id].up) continue;
      const view = core.selectors.cardView(STUB, 'p1', up ? { id, up: 1 } : id);
      const parts = card.buildCard(document, view, { size: 'hand', pid: 'p1' }, { RARITY: core.RARITY, CARD_TYPES: core.CARD_TYPES, CARDS: core.CARDS }); const root = parts.root;
      host.appendChild(root);
      const box = parts.descBox.getBoundingClientRect(), sp = parts.desc.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(parts.desc).lineHeight) || 18;
      const k = box.height / (parts.descBox.offsetHeight || box.height);   // 舞台整体缩放（1280 下 0.8）
      const lines = Math.round(sp.height / (lh * k));
      maxLines = Math.max(maxLines, lines); n++;
      if (!tallest || sp.height > tallest.h) tallest = { id: id + (up ? '+' : ''), h: Math.round(sp.height), box: Math.round(box.height), w: Math.round(box.width), lh };
      if (sp.bottom > box.bottom + 0.5 || sp.top < box.top - 0.5 || sp.width > box.width + 0.5) bad.push(`${id}${up ? '+' : ''}（${lines} 行）`);
      root.remove();
    }
    host.remove();
    return { n, bad, maxLines, tallest };
  });
  check(`全部 ${fit.n} 张卡面（含升级版）说明文字都在说明区内（最多 ${fit.maxLines} 行）`, fit.n > 150 && fit.bad.length === 0, fit.bad.length ? fit.bad : fit.tallest);
  await checkErrors(page, 'preview_calc');
  summary('preview_calc');
}
