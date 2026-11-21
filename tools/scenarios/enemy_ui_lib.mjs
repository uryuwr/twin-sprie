/* 敌人头顶 / 脚下信息不被遮挡（战斗视觉岗 2026-11-21，制作人反馈 #5"怪物整体上移，名字被手牌 / HUD 挡"）。
 * enemyUiAudit(page) → { k, enemies: [{ ref, key, parts: { name, hp, chips, intent }, hits: [{ part, by, area }] }], blockers, bad }
 *   部件矩形（设计坐标）：名字牌 = DOM .ts-hud-ename（悬停时出现；这里临时发 hover 量一次）、血条 / 状态行 / 意图牌 = 世界层 debugList（没有世界层时退回 DOM 代理）。
 *   挡板 = 界面层上常驻的东西：静止手牌、结束回合 / 搭档准备行、搭档面板、星位盘面板 / 合体按钮、顶栏回合 / 遭遇名、热座页签、能量 / 牌堆 / 亮牌、局内信息条 / 设置。
 *   任何部件和任何挡板相交（> 1 设计 px²）或出了画面 = 被挡。调用前先把鼠标移开（park），手牌回到静止位置。 */
const BLOCKERS = [
  ['card', '[data-ts="card"]'], ['endTurn', '[data-ts="endTurn"]'], ['ready', '.ts-hud-ready'], ['partner', '[data-ts="partner"]'],
  ['constPanel', '[data-ts="constPanel"]'], ['combo', '[data-ts="comboBtn"]'], ['round', '.ts-hud-round'], ['switch', '[data-ts="switch"]'],
  ['energy', '[data-ts="energy"]'], ['pile', '[data-ts="pile"]'], ['reveal', '[data-ts="reveal"]'], ['revealStrip', '[data-ts="revealStrip"]'],
  ['binfo', '.rn-binfo'], ['menu', '.rn-bmenu'], ['sys', '.ts-hud-sys'],
];

export async function enemyUiAudit(page) {
  return page.evaluate(async (BLOCKERS) => {
    const stage = document.getElementById('ts-stage'), sr = stage.getBoundingClientRect(), k = sr.width / 1600;
    const toD = (r) => ({ x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k });
    // 祖先只看 display / visibility / opacity（定位容器常常是 0 高的，不能按尺寸判）；元素自己要有尺寸
    const styleOn = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity >= 0.05; };
    const vis = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); if (!(r.width > 1 && r.height > 1)) return false; for (let p = el; p && p !== document.body; p = p.parentElement) if (!styleOn(p)) return false; return true; };
    const blockers = [];
    for (const [name, sel] of BLOCKERS) for (const el of document.querySelectorAll(sel)) if (vis(el)) blockers.push({ name, r: toD(el.getBoundingClientRect()) });
    const S = window.__ts.shown(), wd = window.__tsStage && window.__tsStage.world, wOn = !!(wd && wd.active());
    const list = wOn ? wd.debugList().filter((o) => o.visible) : [];
    const union = (rs) => { if (!rs.length) return null; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of rs) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
    const out = [];
    for (const e of S.enemies) {
      if (!e.alive) continue;
      const parts = {};
      if (wOn) {
        const of = (t) => list.filter((o) => o.ref === e.id && (Array.isArray(t) ? t.includes(o.type) : o.type === t)).map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
        parts.hp = union(of('hp'));
        parts.chips = union(of(['chip', 'passive']));
        parts.intent = union(of('intent'));
      } else {
        const q = (sel) => { const el = document.querySelector(sel); return el && vis(el) ? toD(el.getBoundingClientRect()) : null; };
        parts.hp = q(`[data-ts="hp"][data-ref="${e.id}"]`);
        parts.intent = q(`[data-ts="intent"][data-ref="${e.id}"]`);
        parts.chips = union([...document.querySelectorAll(`.ts-hud-unit[data-ref="${e.id}"] .ts-hud-chip`)].filter(vis).map((el) => toD(el.getBoundingClientRect())));
      }
      // 名字牌：发一次 hover 让它出来，量完收起
      window.__ts.emit('hover', { ref: e.id });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const label = document.querySelector(`.ts-hud-unit[data-ref="${e.id}"] .ts-hud-ename`);
      const nm = vis(label) && label.textContent.trim() === e.name ? label : null;
      parts.name = nm ? toD(nm.getBoundingClientRect()) : null;
      window.__ts.emit('hover', { ref: null });
      const hits = [];
      if (!parts.hp) hits.push({ part: 'hp', by: '未显示', area: 0 });
      if (e.intent && !parts.intent) hits.push({ part: 'intent', by: '未显示', area: 0 });
      for (const [part, r] of Object.entries(parts)) {
        if (!r) continue;
        if (r.y < -0.5 || r.x < -0.5 || r.x + r.w > 1600.5 || r.y + r.h > 900.5) hits.push({ part, by: 'offscreen', area: 0 });
        for (const b of blockers) {
          const ix = Math.min(r.x + r.w, b.r.x + b.r.w) - Math.max(r.x, b.r.x), iy = Math.min(r.y + r.h, b.r.y + b.r.h) - Math.max(r.y, b.r.y);
          if (ix > 0 && iy > 0 && ix * iy > 1) hits.push({ part, by: b.name, area: Math.round(ix * iy) });
        }
      }
      out.push({ ref: e.id, key: e.key, parts, hits, nameShown: !!nm });
    }
    await new Promise((r) => requestAnimationFrame(r));
    return { k, world: wOn, enemies: out, blockers: blockers.map((b) => b.name), bad: out.filter((o) => o.hits.length || !o.nameShown) };
  }, BLOCKERS);
}

/** 一行摘要（日志用）。 */
export function auditLine(a) {
  return a.enemies.map((o) => `${o.key}${o.hits.length ? '✘' + o.hits.map((h) => h.part + '×' + h.by).join(',') : ''}${o.nameShown ? '' : '（名字没出来）'} 脚下 ${o.parts.chips ? Math.round(o.parts.chips.y + o.parts.chips.h) : o.parts.hp ? Math.round(o.parts.hp.y + o.parts.hp.h) : '?'} 头顶 ${o.parts.intent ? Math.round(o.parts.intent.y) : '?'}`).join(' | ');
}

/** 拖牌瞄准时每只敌人的落点点得到（协调岗 2026-11-21：联机 autoplay"拖拽目标 e1 点不到"）：
 *  按住本机第一张手牌往上拖 60 px（同 autoplay doBattle 的拖法），对每只活着的敌人找 [data-hit=ref] 上一个 elementFromPoint 落在它身上的点；
 *  量完 Esc + 回到原处松手（不出牌，指令日志长度不变）。返回 { ok, miss: [{ ref, key, by }], dispatched }。 */
export async function dragHitAudit(page) {
  const card = await page.evaluate(() => {
    const v = window.__ts.vm(), e = document.querySelector(`[data-ts="card"][data-pid="${v.local}"]`);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height * 0.6, n: window.__ts.log().length };
  });
  if (!card) return { ok: false, miss: [{ ref: '-', key: '没有手牌', by: '' }], dispatched: 0 };
  await page.mouse.move(card.x, card.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(card.x, card.y - 60, { steps: 4 });
  await page.waitForTimeout(80);
  const miss = await page.evaluate(() => {
    const S = window.__ts.shown(), out = [];
    for (const e of S.enemies) {
      if (!e.alive) continue;
      const el = document.querySelector(`[data-hit="${e.id}"]`);
      if (!el) { out.push({ ref: e.id, key: e.key, by: '没有命中区' }); continue; }
      const r = el.getBoundingClientRect();
      const fr = [[0.5, 0.5], [0.5, 0.35], [0.5, 0.65], [0.35, 0.5], [0.65, 0.5], [0.5, 0.2], [0.5, 0.8], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
      let ok = false, by = '';
      for (const [fx, fy] of fr) {
        const t = document.elementFromPoint(r.x + r.width * fx, r.y + r.height * fy);
        if (t && (t === el || el.contains(t))) { ok = true; break; }
        if (!by && t) by = (t.getAttribute('data-ts') || t.className && String(t.className.baseVal != null ? t.className.baseVal : t.className) || t.tagName).slice(0, 60);
      }
      if (!ok) out.push({ ref: e.id, key: e.key, by, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
    }
    return out;
  });
  await page.keyboard.press('Escape');
  await page.mouse.move(card.x, card.y, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(60);
  const n1 = await page.evaluate(() => window.__ts.log().length);
  return { ok: miss.length === 0, miss, dispatched: n1 - card.n };
}
