/* 自动通关机器人 · 页面操作与体检（测试开发岗 2026-11-21）。
 * 只做两类事：① 读（状态、可点清单、排版、性能计数）；② 用 page.mouse / page.keyboard 真操作。
 * 每次点击前用 elementFromPoint 核对"点到的是目标本身"（按钮没被挡）；世界层（GPU）元素用渲染器命中测试（battle_lib.worldPoint）。 */
import { hitPoint, worldPoint, textOverflow, worldAudit } from '../scenarios/battle_lib.mjs';

/** 页面加载前注入：长任务计数（> 50 ms）、未处理的 Promise 拒绝进 __errors（游戏自己只收 error）。 */
export function initProbe() {
  const W = window;
  const P = (W.__ap = { long: 0, longMax: 0, longTotal: 0, rej: 0, list: [] });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { P.long++; P.longTotal += e.duration; if (e.duration > P.longMax) P.longMax = e.duration; P.list.push([Math.round(e.startTime), Math.round(e.duration)]); if (P.list.length > 200) P.list.shift(); } }).observe({ type: 'longtask', buffered: true });
  } catch (e) { /* 不支持 */ }
  W.addEventListener('unhandledrejection', (e) => {
    P.rej++;
    const msg = '[unhandledrejection] ' + String((e.reason && (e.reason.stack || e.reason.message)) || e.reason).slice(0, 300);
    if (!Array.isArray(W.__errors)) W.__errors = [];
    W.__errors.push(msg);
  });
}

/** 局内界面的可点清单 + 额外读数（一次 evaluate）。 */
export async function inventory(page) {
  return page.evaluate(() => {
    const root = document.getElementById('rn-stage');
    const vis = (e) => {
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
      }
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const inv = [];
    if (root && root.style.visibility !== 'hidden') {
      for (const e of root.querySelectorAll('[data-act]')) inv.push({ act: e.dataset.act, arg: e.dataset.arg == null ? null : e.dataset.arg, off: !!e.dataset.off, vis: vis(e), ts: e.dataset.ts || null });
    }
    const A = window.__run && window.__run.app;
    const by = {};
    for (const p of ['p1', 'p2']) { const c = document.querySelector(`.sl-card.is-by.ts-${p}`); by[p] = c ? c.dataset.ch : null; }
    const mapEl = document.querySelector('.sm-map');
    const codeEl = document.querySelector('[data-ts="lanCode"]');
    const code = codeEl ? codeEl.textContent.trim() : '';
    const dom = {
      menu: A && A.menu ? JSON.parse(JSON.stringify(A.menu)) : null,
      by,
      lanCode: /^[2-9A-HJ-NP-Z]{4}$/.test(code) ? code : '',
      lanJoined: !!document.querySelector('[data-ts="lanJoined"]'),
      codeIn: (document.querySelector('[data-ts="lanCodeIn"]') || {}).value || '',
      planMode: !!(mapEl && mapEl.classList.contains('is-plan')),
      mapBusy: !!(A && A.mapCtl && A.mapCtl.alive && A.mapCtl.busy) || !!(A && A.mapGo),
      pins: document.querySelectorAll('.sm-pin').length,
      chipOn: !!document.querySelector('.sm-chip.is-on'),
      teamOpen: !!document.querySelector('.sm-team.is-on'),
      ov: A && A.ov ? A.ov.t : null,
      op: A && A.run ? A.run.op || 'p1' : null,
    };
    return { inv, dom };
  });
}

/** 局内"有没有变化"的签名：界面 + 本端步骤 + 位置 + 计划 + 覆盖层 + 付钱的人 + 投票。 */
export async function runSig(page) {
  return page.evaluate(() => {
    const A = window.__run && window.__run.app;
    if (!A) return 'noapp';
    const st = A.step ? A.step() : null, r = A.run;
    return JSON.stringify([A.screenName(), st, r && r.pos, r && r.plans, r && r.op, r && r.mv, A.ov && A.ov.t, A.menu, A.mapUi && [A.mapUi.chip, A.mapUi.planMode, A.mapUi.open], document.querySelectorAll('.sm-pin').length,
      (document.querySelector('[data-ts="lanCode"]') || {}).textContent || '', !!document.querySelector('[data-ts="lanJoined"]'), (document.querySelector('[data-ts="lanCodeIn"]') || {}).value || '']);
  });
}

/** 元素描述（日志 / 遮挡报告用）。 */
const DESC = `(e) => { if (!e) return null; const c = typeof e.className === 'string' ? e.className : (e.getAttribute && e.getAttribute('class')) || ''; return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (c ? '.' + c.trim().split(/\\s+/).slice(0, 2).join('.') : '') + (e.dataset && e.dataset.ts ? '[ts=' + e.dataset.ts + ']' : '') + (e.dataset && e.dataset.act ? '[act=' + e.dataset.act + ']' : ''); }`;

/** 找一个"确实点得到"的点：返回 {x, y} 或 {err: 'missing'|'hidden'|'covered', by}。 */
export async function pointOf(page, sel) {
  return page.evaluate(([sel, DESC]) => {
    const desc = new Function('return ' + DESC)();
    const vis = (e) => {
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; }
      const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0;
    };
    const all = [...document.querySelectorAll(sel)];
    if (!all.length) return { err: 'missing' };
    const e = all.find(vis);
    if (!e) return { err: 'hidden' };
    const r = e.getBoundingClientRect();
    const fr = [[0.5, 0.5], [0.5, 0.35], [0.5, 0.65], [0.35, 0.5], [0.65, 0.5], [0.5, 0.2], [0.5, 0.8], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.15, 0.5], [0.85, 0.5]];
    for (const [fx, fy] of fr) {
      const x = r.x + r.width * fx, y = r.y + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const t = document.elementFromPoint(x, y);
      if (t && (t === e || e.contains(t))) return { x, y, w: r.width, h: r.height };
    }
    const cx = Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2));
    return { err: 'covered', by: desc(document.elementFromPoint(cx, cy)), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
  }, [sel, DESC]);
}

/**
 * 真鼠标点一个元素：先核对落点（被挡 / 藏着就等一会儿再试；给了 hover 就先悬停那个祖先，让"悬停才出现"的按钮出来）。
 * 返回 {ok, x, y} 或 {ok: false, err, by}。
 */
export async function clickEl(page, sel, o = {}) {
  let last = null;
  for (let i = 0; i < (o.tries || 4); i++) {
    let p = await pointOf(page, sel);
    if (p.err && o.hover) {
      const h = await pointOf(page, o.hover);
      if (!h.err) { await page.mouse.move(h.x, h.y, { steps: 4 }); await page.waitForTimeout(160); p = await pointOf(page, sel); }
    }
    if (!p.err) {
      await page.mouse.move(p.x, p.y, { steps: o.steps || 5 });
      if (o.dwell) await page.waitForTimeout(o.dwell);
      // 移动后再核对一次（悬停会让卡牌放大 / 浮签出现，可能换了顶层元素）
      const ok = await page.evaluate(([sel, x, y]) => { const t = document.elementFromPoint(x, y); return !!t && [...document.querySelectorAll(sel)].some((e) => e === t || e.contains(t)); }, [sel, p.x, p.y]);
      if (!ok) { last = { err: 'covered-after-hover', at: [Math.round(p.x), Math.round(p.y)] }; await page.waitForTimeout(200); continue; }
      await page.mouse.down();
      await page.mouse.up();
      return { ok: true, x: p.x, y: p.y };
    }
    last = p;
    await page.waitForTimeout(o.gap || 250);
  }
  return Object.assign({ ok: false }, last);
}

/** 输入框里打字（真键盘）：点它 → 全选 → 打字。 */
export async function typeInto(page, sel, text) {
  const r = await clickEl(page, sel);
  if (!r.ok) return r;
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text, { delay: 30 });
  return { ok: true };
}

/* ---------------- 战斗 ---------------- */
export const cardSel = (pid, uid) => `[data-ts="card"][data-pid="${pid}"][data-uid="${uid}"]`;
/** 战场目标的屏幕点：单位走 DOM 命中层 [data-hit]；伏星位在世界层迁 GPU 后走渲染器命中测试（battle_lib.worldPoint 两种口径都认）。 */
export async function targetPoint(page, ref) {
  if (/#t\d$/.test(ref)) { const p = await worldPoint(page, 'trap', ref); if (p) return p; }
  const p = await hitPoint(page, `[data-hit="${ref}"]`);
  return p ? Object.assign(p, { via: 'dom' }) : null;
}
/** 战斗是否空闲（ms 内等到 __ts.idle()）。 */
export async function battleIdle(page, ms = 1500) {
  return page.evaluate((ms) => Promise.race([window.__ts.idle().then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]), ms).catch(() => false);
}

/* ---------------- 新手提示 / 剧情（通过界面推进） ---------------- */
/** 现在屏幕上有没有挡路的提示 / 对话 / 剧情，有就返回要点的东西。 */
export async function overlayInfo(page) {
  return page.evaluate(() => {
    const vis = (e) => { if (!e) return false; for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const out = {};
    const story = document.querySelector('[data-ts="story"]');
    const sa = window.__story && typeof window.__story.active === 'function' ? window.__story.active() : null;
    if (!vis(story) && sa) out.storyWait = true;   // 播放器在但看不见（跳过档 / 已看完等搭档）：不点，等
    if (vis(story)) {
      out.story = { id: (story && story.dataset.id) || (sa && sa.id) || '?', kind: (story && story.dataset.kind) || (sa && sa.kind) || '', done: !!(sa && sa.done), sig: JSON.stringify(sa) };
      const opts = [...document.querySelectorAll('[data-ts="storyOpt"]')].filter(vis).map((e) => e.dataset.k);
      // 结局投票：已经投过的那一栏（有 is-on）和点不了的（data-off）不再给，单人双控两栏都要投（终幕关卡岗 2026-11-21：之前一直点 1P 的"回家"卡住）
      const endEls = [...document.querySelectorAll('[data-ts="storyEnd"]')].filter(vis), voted = new Set(endEls.filter((e) => e.classList.contains('is-on')).map((e) => e.dataset.pid));
      const ends = endEls.filter((e) => !voted.has(e.dataset.pid) && !e.hasAttribute('data-off')).map((e) => e.dataset.pid + ':' + e.dataset.k);
      out.story.opts = opts; out.story.ends = ends;
      out.story.next = [...story.querySelectorAll('[data-ts="storyNext"]')].some(vis);
    }
    const dlg = document.querySelector('[data-ts="tutorDialog"]');
    if (vis(dlg)) out.dialog = { next: vis(document.querySelector('[data-ts="tutorNext"]')), sel: '[data-ts="tutorNext"]' };
    // 剧情演出岗的对话框组件（新手教学的星魂现场教学优先用它）：点框内任意处 / 空格 = 下一页
    const sd = [...document.querySelectorAll('[data-ts="storyDialog"]')].find(vis);
    if (sd && !out.dialog) out.dialog = { next: true, sel: '[data-ts="storyDialog"] [data-ts="storyBox"]', story: true };
    for (const layer of document.querySelectorAll('[data-ts="tutor"]')) {
      const x = layer.querySelector('[data-ts="tutorClose"]');
      if (layer.dataset.tip && vis(x)) { out.tip = { id: layer.dataset.tip, inRun: !!layer.closest('#rn-stage') }; break; }
    }
    return out;
  }).catch(() => ({}));
}

/* ---------------- 排版体检 ---------------- */
/** 局内页：不滚动、文字不溢出（battle_lib.textOverflow）、没有被裁切的文字、按钮点得到（星录场景的同一套口径，只取硬性几条）。 */
export async function auditRun(page) {
  const r = await page.evaluate(([DESC]) => {
    const desc = new Function('return ' + DESC)();
    const R = document.getElementById('rn-stage');
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
    const inner = [], clip = [], miss = [];
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('svg') || !vis(e)) continue;
      const cs = getComputedStyle(e);
      if ((/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1)) inner.push(desc(e));
      if (e.closest('.ts-card') || cs.display === 'inline' || cs.display === 'contents') continue;
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const clipping = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
      if (!ownText || !clipping) continue;
      if (e.matches('.rn-cw, .cx-port, .cx-art, .rn-bust, .cx-cell')) continue;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) clip.push(desc(e) + ' 「' + e.textContent.trim().slice(0, 12) + '」');
    }
    for (const e of R.querySelectorAll('button[data-act], [data-act][role="button"]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.right < 0 || b.bottom < 0 || b.left > innerWidth || b.top > innerHeight) continue;
      let ok = false;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5]]) {
        const t = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (t && (t === e || e.contains(t))) { ok = true; break; }
      }
      if (!ok) { const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (t && t.closest('[data-ts="tutor"]')) continue; miss.push(desc(e) + (e.dataset.arg ? '=' + e.dataset.arg : '') + ' ← ' + desc(t)); }
    }
    return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight, inner: inner.slice(0, 4), clip: clip.slice(0, 4), miss: miss.slice(0, 4) };
  }, [DESC]);
  const over = await textOverflow(page, '#rn-stage').catch((e) => [{ err: String(e) }]);
  return {
    scroll: r.sw > r.w || r.sh > r.h || r.inner.length > 0 ? { sw: r.sw, sh: r.sh, inner: r.inner } : null,
    clip: r.clip.length ? r.clip : null,
    miss: r.miss.length ? r.miss : null,
    overflow: over && over.length ? over.slice(0, 4).map((x) => `${x.path || ''}「${x.txt}」${x.kind}`) : null,
  };
}
/** 战斗页：不滚动、文字溢出（DOM）+ 世界层文字超框（GPU）。 */
export async function auditBattle(page) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  const over = await textOverflow(page, '#ts-stage').catch((e) => [{ err: String(e) }]);
  const wa = await worldAudit(page).catch(() => null);
  return {
    scroll: r.sw > r.w || r.sh > r.h ? r : null,
    overflow: over && over.length ? over.slice(0, 4).map((x) => `${x.card ? '卡 ' + x.card + ' ' : ''}${x.path || ''}「${x.txt}」${x.kind}`) : null,
    world: wa && wa.over && wa.over.length ? wa.over.slice(0, 4) : null,
  };
}

/* ---------------- 状态快照 / 性能 ---------------- */
export async function snapshot(page) {
  return page.evaluate(() => {
    const safe = (f) => { try { return f(); } catch (e) { return { err: String(e && e.message || e) }; } };
    const A = window.__run && window.__run.app;
    return {
      screen: safe(() => window.__run.screen()),
      view: safe(() => (A && A.step ? JSON.parse(JSON.stringify(A.step())) : null)),
      run: safe(() => window.__run.state()),
      net: safe(() => window.__run.net()),
      battle: safe(() => (window.__ts && window.__ts.state() ? { state: window.__ts.state(), vm: (() => { const v = window.__ts.vm(); delete v.state; return v; })(), log: window.__ts.log(), config: window.__ts.config(), checksum: window.__ts.checksum() } : null)),
      tutor: safe(() => ({ battle: window.__tutor && window.__tutor.battle(), run: window.__tutor && window.__tutor.run() })),
      errors: (window.__errors || []).slice(0, 30),
      probe: window.__ap || null,
      url: location.href,
    };
  }).catch((e) => ({ err: String(e) }));
}
export async function perfRead(page) {
  return page.evaluate(() => ({ long: (window.__ap || {}).long || 0, longMax: Math.round((window.__ap || {}).longMax || 0), longTotal: Math.round((window.__ap || {}).longTotal || 0), heap: performance.memory ? performance.memory.usedJSHeapSize : 0 })).catch(() => null);
}
