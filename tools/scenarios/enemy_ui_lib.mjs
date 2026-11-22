/* 敌人头顶 / 脚下信息不被遮挡（战斗视觉岗 2026-11-21，制作人反馈 #5"怪物整体上移，名字被手牌 / HUD 挡"）。
 * enemyUiAudit(page) → { k, enemies: [{ ref, key, parts: { name, hp, chips, intent }, hits: [{ part, by, area }] }], blockers, bad }
 *   部件矩形（设计坐标）：头顶名字 / 血条 / 状态行 / 意图牌 = 世界层 debugList（ename / hp / chip / intent；没有世界层时退回 DOM 代理 [data-ts=ename] 等）；部件敌人的名字悬停才出现，量前发一次 hover。
 *   另查：名字以敌人名开头、字号 × 舞台缩放 ≥ 13px（界面中文口径）、名字不压自己的意图牌、不同敌人的名字 / 意图牌两两不相交。
 *   挡板 = 界面层上常驻的东西：静止手牌、结束回合 / 搭档准备行、搭档面板、星位盘面板 / 合体按钮、顶栏回合 / 遭遇名、热座页签、能量 / 牌堆 / 亮牌、局内信息条 / 设置。
 *   任何部件和任何挡板相交（> 1 设计 px²）或出了画面 = 被挡。调用前先把鼠标移开（park），手牌回到静止位置。 */
const BLOCKERS = [
  ['card', '[data-ts="card"]'], ['endTurn', '[data-ts="endTurn"]'], ['ready', '.ts-hud-ready'], ['partner', '[data-ts="partner"]'],
  ['constPanel', '[data-ts="constPanel"]'], ['combo', '[data-ts="comboBtn"]'], ['round', '.ts-hud-round'], ['switch', '[data-ts="switch"]'],
  ['energy', '[data-ts="energy"]'], ['pile', '[data-ts="pile"]'], ['reveal', '[data-ts="reveal"]'], ['revealStrip', '[data-ts="revealStrip"]'],
  ['binfo', '.rn-binfo'], ['menu', '.rn-bmenu'], ['sys', '.ts-hud-sys'],
  ['relicBar', '.rn-bbar[data-ts="runBattleBar"]'], ['floor', '.ts-hud-floor'],   // 战斗顶栏遗物排（局内 UI 岗 2026-11-22）；遭遇眉题已 display:none，留着防回潮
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
      // 头顶名字（2026-11-22 起常驻在头顶；部件敌人只在指着它时出现 → 部件先发一次 hover 再量）：世界层 debugList 的 ename，没有世界层读 DOM [data-ts=ename]
      if (e.part) { window.__ts.emit('hover', { ref: e.id }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
      let nmText = '', nmSize = 0;
      if (wOn) {
        const L2 = wd.debugList().find((o) => o.type === 'ename' && o.ref === e.id && o.visible);
        if (L2) { parts.name = { x: L2.x, y: L2.y, w: L2.w, h: L2.h }; nmText = L2.text; nmSize = L2.texts && L2.texts[0] ? L2.texts[0].size : 0; }
      } else {
        const el = document.querySelector(`[data-ts="ename"][data-ref="${e.id}"]`);
        if (vis(el)) { parts.name = toD(el.getBoundingClientRect()); nmText = el.textContent.trim(); nmSize = parseFloat(getComputedStyle(el).fontSize) / k; }
      }
      if (e.part) window.__ts.emit('hover', { ref: null });
      const nm = !!parts.name && nmText.indexOf(e.name) === 0;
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
      // 名字可读：1280×720 下字号 ≥ 12px（设计字号 × 舞台缩放）；名字和自己的意图牌不相交
      if (nm && nmSize * k < 12.95) hits.push({ part: 'name', by: '字号 ' + (Math.round(nmSize * k * 10) / 10) + 'px', area: 0 });
      const ovl = (r, q) => !!(r && q) && Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 0.5 && Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y) > 0.5;
      if (ovl(parts.name, parts.intent)) hits.push({ part: 'name', by: '自己的意图牌', area: 0 });
      out.push({ ref: e.id, key: e.key, part: !!e.part, parts, hits, nameShown: nm, nameText: nmText });
    }
    // 头顶一列互不相压：不同敌人的名字 / 意图牌两两不相交（部件的名字只在悬停时出现，不参与）
    const ovl2 = (r, q) => !!(r && q) && Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 0.5 && Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y) > 0.5;
    for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      const A = out[i], Bq = out[j];
      for (const pa of ['name', 'intent']) for (const pb of ['name', 'intent']) {
        if ((pa === 'name' && A.part) || (pb === 'name' && Bq.part) || (i > j && pa === pb)) continue;
        if (ovl2(A.parts[pa], Bq.parts[pb])) A.hits.push({ part: pa, by: Bq.key + '的' + (pb === 'name' ? '名字' : '意图牌'), area: 0 });
      }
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

/** 蓄力技一致性（战斗视觉岗 2026-11-22）：场上每只"在蓄力窗口里"的敌人（charge_view.chargeOf）——世界层意图牌 chgN = n（低画质读 DOM data-charge）、
 *  浮窗第一行是"蓄力"、有打断条件就写"打断"并带进度、首领有「星锁」路子就写出来。返回 { list: [{ ref, key, n, chgN, tip }], bad: [...] }。 */
export async function chargeAudit(page) {
  return page.evaluate(async () => {
    const { chargeOf } = await import('/src/battle/charge_view.js');
    const { selectors } = await import('/src/core/index.js');
    const { inspect } = await import('/src/battle/inspect.js');
    const S = window.__ts.state(), wd = window.__tsStage && window.__tsStage.world, wOn = !!(wd && wd.active());
    const list = [], bad = [];
    for (const e of S.enemies) {
      const ch = chargeOf(S, e, selectors);
      if (!ch) continue;
      const it = wOn ? wd.debugList().find((o) => o.type === 'intent' && o.ref === e.id && o.visible) : null;
      const dom = document.querySelector(`[data-ts="intent"][data-ref="${e.id}"]`);
      const chgN = wOn ? (it ? it.chgN : 0) : +(dom && dom.getAttribute('data-charge') || 0);
      inspect({ kind: 'intent', ref: e.id });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const t = document.querySelector('.ts-hud-tip'), rows = t ? [...t.querySelectorAll('*')].map((x) => x.textContent) : [], tip = t ? t.textContent.replace(/\s+/g, ' ') : '';
      inspect(null);
      const o = { ref: e.id, key: e.key, n: ch.n, chgN, tip: tip.slice(0, 240) };
      list.push(o);
      const why = [];
      if (chgN !== ch.n) why.push(`意图牌倒计时 ${chgN} ≠ ${ch.n}`);
      if (!/蓄力/.test(tip)) why.push('浮窗没写蓄力');
      if (ch.conds.some((c) => c.kind !== 'halve') && !/打断/.test(tip)) why.push('浮窗没写打断条件');
      if (ch.conds.some((c) => c.kind === 'daze') && !/星锁/.test(tip)) why.push('浮窗没写星锁');
      if (why.length) bad.push(e.key + '：' + why.join('、'));
      void rows;
    }
    return { list, bad };
  });
}
