/* 页面巡检公共件（UI 美术 + 前端 2026-11-21）：page_audit 场景用。
 * 一页一份体检：
 *   bgAudit   背景：全局舞台在画程序场景（page / home / astro）；DOM 里没有生图背景（大面积 <img> / background-image url、assets/maps、L0 远景）
 *   iconAudit 图标：没有旧版 rn-ic 方框线稿、没有空 SVG 占位、没有拿文字符号当图标（◀ ▶ ✓ ✕ ✦ → …）、没有系统默认样式的表单控件（Win98 感）
 *   textAudit 文字：两两不相交、不超出所属容器、不被裁切、正文字号 ≥ 15 设计像素（口径同 codex 场景）
 *   cpuIdle   静止：主线程 CPU、rAF 次数、计时器次数（要先装 installProbe）
 * 只读 DOM，不改游戏状态。 */

/** 装 rAF / 计时器计数探针（page.addInitScript，之后 reload 生效）。 */
export async function installProbe(page) {
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, to: 0, iv: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W), si = W.setInterval.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
    W.setInterval = (f, ms, ...a) => { C.iv++; return si(f, ms, ...a); };
  });
}

/** 静止 CPU：ms 毫秒内主线程占用（%）、rAF 次数、新挂的计时器次数、全局舞台画了几帧。 */
export async function cpuIdle(page, cdp, ms = 2000) {
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const fr = () => page.evaluate(() => { const g = window.__tsStage; try { return g ? g.stats().loop.frames : 0; } catch (e) { return 0; } });
  const p0 = await page.evaluate(() => ({ ...window.__probe })), f0 = await fr(), t0 = await td();
  await page.waitForTimeout(ms);
  const t1 = await td(), p1 = await page.evaluate(() => ({ ...window.__probe })), f1 = await fr();
  return { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), raf: p1.raf - p0.raf, timers: p1.to - p0.to + p1.iv - p0.iv, frames: f1 - f0 };
}

/** 背景体检。root = 要查的容器（缺省整个 #rn-stage）。 */
export async function bgAudit(page, root = '#rn-stage') {
  return page.evaluate((root) => {
    const R = document.querySelector(root) || document.getElementById('rn-stage');
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect(), area = S.width * S.height;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
    const nm = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());
    const big = [], refs = [];
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('.ts-card, .rn-cw, svg')) continue;   // 卡面的卡图层是卡图，不是页面背景
      if (!vis(e)) continue;
      const b = e.getBoundingClientRect();
      const frac = (b.width * b.height) / area;
      const bgi = getComputedStyle(e).backgroundImage || '';
      const url = /url\(/.test(bgi) && !/url\("?data:image\/svg/.test(bgi) ? bgi : '';
      const src = e.tagName === 'IMG' ? e.currentSrc || e.src : '';
      if ((url || src) && frac >= 0.3) big.push(`${nm(e)} ${(frac * 100).toFixed(0)}% ${(url || src).slice(-48)}`);
      const s = url + ' ' + src;
      if (/assets\/maps\/|assets\/bg\/|\/L0|_bg\.|background\.(png|webp|jpg)/i.test(s)) refs.push(`${nm(e)} ${s.slice(-60)}`);
    }
    const g = window.__tsStage;
    return { scene: g ? g.scene : null, quality: g ? g.quality : null, big, refs };
  }, root);
}

/** 图标与控件体检。 */
export async function iconAudit(page, root = '#rn-stage') {
  return page.evaluate((root) => {
    const R = document.querySelector(root) || document.getElementById('rn-stage');
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
    const nm = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : (e.className && e.className.baseVal ? '.' + e.className.baseVal.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase()));
    const legacy = [], empty = [], glyph = [], native = [], inset = [];
    for (const s of R.querySelectorAll('svg')) {
      if (s.closest('.ts-card') || s.parentElement.closest('svg') || !vis(s)) continue;
      const b = s.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      if (s.classList.contains('rn-ic')) legacy.push(nm(s.parentElement) + ' > svg.rn-ic');
      if (!s.querySelector('path, circle, ellipse, rect, polygon, polyline, line, use, image, text, g')) empty.push(nm(s.parentElement) + ' > ' + nm(s));
    }
    // 拿文字符号当图标：箭头、三角、勾叉、星形、方块圆点出现在一段字的开头 / 结尾，或整段只有符号（"继续 →""✓ 已选""◀ 上一页"）。
    // 句中的箭头是排版（"75 → 90""4 → 5"）不算；卡面里的字归卡面组件管。
    const G = '[◀▶◁▷▲▼△▽←→↑↓⇐⇒✓✔✕✖✗✘✦✧★☆■□▪▫●○◆◇]';
    const GLYPH = new RegExp('^[ \t\n]*' + G + '|' + G + '[ \t\n]*$');
    const tw = document.createTreeWalker(R, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      const el = t.parentElement;
      if (!el || el.closest('svg, .ts-card, input, textarea, kbd, .rn-key') || !GLYPH.test(t.textContent) || !vis(el)) continue;   // 键帽里的 ← → 是键名，不是图标
      glyph.push(`${t.textContent.trim().slice(0, 16)}（${nm(el)}）`);
    }
    for (const e of R.querySelectorAll('input, select, textarea, progress, meter')) {
      if (!vis(e) || e.type === 'hidden') continue;
      const cs = getComputedStyle(e);
      const sys = e.type === 'range' || e.type === 'checkbox' || e.type === 'radio' || e.tagName !== 'INPUT' ? cs.appearance !== 'none' : /inset|outset/.test(cs.borderTopStyle) || cs.borderTopLeftRadius === '0px';
      if (sys) native.push(`${e.tagName.toLowerCase()}[${e.type || ''}] ${nm(e)} appearance=${cs.appearance} border=${cs.borderTopStyle}`);
    }
    // Win98 感指标（只计数）：元素自带"inset 环"阴影 = 框中框的一道内圈（坑 VS1）
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('.ts-card, svg') || !vis(e)) continue;
      const bs = getComputedStyle(e).boxShadow;   // 只数"内圈"（0 0 0 Npx inset 的扩散环）；v2 配方里 0 1px 0 的顶边高光不算
      if (bs && bs !== 'none' && /0px 0px 0px [1-9][\d.]*px inset/.test(bs)) inset.push(nm(e));
    }
    return { legacy, empty, glyph, native, inset: [...new Set(inset)], nInset: inset.length };
  }, root);
}

/** 文字排版体检（口径同 tools/scenarios/codex.mjs 的 textAudit）：重叠 / 超出容器 / 裁切 / 字号。 */
export async function textAudit(page, root = '#rn-scr') {
  return page.evaluate((root) => {
    const R = document.querySelector(root);
    if (!R) return { missing: true };
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect(), k = S.width / 1600;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
    const nm = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());
    const CARD = '.ts-card, .rn-cw';
    const CONT = '.ui-p1, .ui-p2, .ui-p3, .ui-tag, button, .rn-btn, .rn-panel, .rn-chip, .rn-cw, .sm-team, .rn-tip, .rn-toast, .cx-relic, .cx-tabs, .cx-pager';
    const items = [], blocks = [];
    for (const c of R.querySelectorAll('.rn-cw')) { if (!vis(c)) continue; const b = c.getBoundingClientRect(); if (b.width > 1) blocks.push({ el: c, b }); }
    const tw = document.createTreeWalker(R, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (!t.textContent.trim()) continue;
      const el = t.parentElement;
      if (!el || el.closest('svg') || !vis(el)) continue;
      const rg = document.createRange(); rg.selectNodeContents(t);
      const rects = [...rg.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      items.push({ el, rects, card: el.closest(CARD), t: t.textContent.trim().slice(0, 14) });
    }
    const hit = (a, b, tol) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;
    const overlap = [], spill = [], clip = [], small = [];
    const tol = 1.5 * k;
    // 浮在上面的弹出块（选角的起始信息、头像小卡、浮签）盖住的字本来就看不见：不算"重叠"
    const POP = '.sl-info, .sm-team.is-on, .rn-tip.is-on';
    const popOf = (el) => el.closest(POP);
    // 钉在卡沿上的小签（半价、星座徽章）是卡的一部分：不算"压在卡上"
    const PIN = '.rn-half, .cst-chips, .rn-want';
    for (let i = 0; i < items.length; i++) {
      const A = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const B = items[j];
        if (A.card && A.card === B.card) continue;
        if (A.el === B.el) continue;
        if (!!popOf(A.el) !== !!popOf(B.el)) continue;
        if (A.rects.some((ra) => B.rects.some((rb) => hit(ra, rb, tol)))) overlap.push(`${A.t}（${nm(A.el)}）× ${B.t}（${nm(B.el)}）`);
      }
      for (const C of blocks) if (A.card !== C.el && !C.el.contains(A.el) && !A.el.closest(PIN) && !popOf(A.el) && A.rects.some((r) => hit(r, C.b, tol))) overlap.push(`${A.t}（${nm(A.el)}）压在卡上`);
      if (!A.card) {
        const box = A.el.closest(CONT);
        const B = box && R.contains(box) ? box.getBoundingClientRect() : S;
        if (A.rects.some((r) => r.left < B.left - tol || r.right > B.right + tol || r.top < B.top - tol || r.bottom > B.bottom + tol)) spill.push(`${A.t}（${nm(A.el)} → ${box ? nm(box) : '舞台'}）`);
        const fs = parseFloat(getComputedStyle(A.el).fontSize);
        if (fs < 15 - 0.01) small.push(`${A.t} ${fs}px`);
      }
    }
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('svg') || !vis(e) || e.closest('.ts-card')) continue;
      const cs = getComputedStyle(e);
      if (cs.display === 'inline' || cs.display === 'contents') continue;
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const clipping = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
      if (!ownText && !clipping) continue;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) {
        if (clipping && e.matches('.rn-cw, .cx-port, .cx-art, .rn-bust, .cx-cell, .sl-card, .bx-banner, .rn-ev-art')) continue;   // 卡 / 立绘 / 胸像 / 插画按框裁图
        if (!ownText && clipping && !e.textContent.trim()) continue;
        clip.push(`${nm(e)} sw${e.scrollWidth}/${e.clientWidth} sh${e.scrollHeight}/${e.clientHeight}${ownText ? ' 「' + e.textContent.trim().slice(0, 10) + '」' : ''}`);
      }
    }
    return { n: items.length, overlap: [...new Set(overlap)].slice(0, 8), nOverlap: overlap.length, spill: spill.slice(0, 8), nSpill: spill.length, clip: clip.slice(0, 8), nClip: clip.length, small: small.slice(0, 6), nSmall: small.length };
  }, root);
}

/** 越界 + 按钮点得到（口径同 run_screens.layout）。 */
export async function layoutAudit(page, root = '#rn-stage') {
  return page.evaluate((root) => {
    const R = document.querySelector(root) || document.getElementById('rn-stage');
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect();
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const name = (e) => (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName) + (e.dataset && e.dataset.act ? `[${e.dataset.act}${e.dataset.arg ? '=' + e.dataset.arg : ''}]` : '');
    const out = [], miss = [];
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('#rn-mview, #rn-toast, #rn-gain, #rn-tip, .sm-world, .sm-scroll') || (e.closest('svg') && e.tagName !== 'svg') || (e.parentElement && e.parentElement.closest('.ts-card'))) continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.left < S.left - 1 || b.top < S.top - 1 || b.right > S.right + 1 || b.bottom > S.bottom + 1) out.push({ el: name(e), l: Math.round(b.left - S.left), t: Math.round(b.top - S.top), r: Math.round(S.right - b.right), b: Math.round(S.bottom - b.bottom) });
    }
    for (const e of R.querySelectorAll('button[data-act], [data-act][role="button"]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      let ok = false;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5]]) {
        const t = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (t && (t === e || e.contains(t))) { ok = true; break; }
      }
      if (!ok) { const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); miss.push({ el: name(e), by: t ? name(t) : null }); }
    }
    return { out: out.slice(0, 6), nOut: out.length, miss: miss.slice(0, 6), nMiss: miss.length };
  }, root);
}
