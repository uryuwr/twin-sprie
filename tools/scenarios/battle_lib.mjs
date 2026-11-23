/* 战斗原型 v1 · 浏览器场景共用工具（测试岗 2026-11-20）
 * 不是场景本身：battle_smoke / battle_play / battle_soul / battle_idle_perf 都 import 它。
 * 约定：
 *   - 检查项一律 console.log('PASS …') / console.log('FAIL …')（run.mjs 按 FAIL 计退出码）；只提示不判失败的写 'WARN …'。
 *   - 场景自己导航（open），每次离开页面前先查一次 window.__errors（run.mjs 只看最后一页的 __errors）。
 *   - 指针一律用真鼠标（page.mouse），落点先用 elementFromPoint 核对"确实点得到"，免得点到压在上面的邻居。
 *   - page.evaluate 里的函数会被序列化，不能引用 node 侧变量：要用的值走第二个参数。
 */

export const ENCS = ['E1', 'E2', 'E3', 'H1', 'H2', 'H3', 'H4'];
export const DW = 1600, DH = 900;

let nPass = 0, nFail = 0;
const fmt = (d) => (d === undefined ? '' : ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)));
/** 检查项：打印条件值，方便看懂为什么过 / 不过（UI设计/坑.md #51）。 */
export function check(name, ok, detail) {
  if (ok) nPass++; else nFail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + fmt(detail));
  return !!ok;
}
export function warn(name, detail) { console.log('WARN ' + name + fmt(detail)); }
export function summary(tag) { console.log(`[${tag}] 小计：PASS ${nPass}，FAIL ${nFail}`); }

/** 性能工程的整帧预算适用于 1600×900、UHD 630、中档。保留原始精度判定边界。 */
export function checkMidFrameBudget({ gpu, quality, viewport }, frames, limitMs) {
  if (!process.env.IGPU || process.env.Q !== 'mid' || viewport.width !== DW || viewport.height !== DH) return;
  const baseline = /\bUHD(?:\(TM\))?(?:\s+Graphics)?\s+630\b/i.test(gpu) && quality === 'mid';
  if (!check('集显整帧采样使用 UHD 630 和中档画质', baseline, { gpu, quality })) return;
  for (const [name, ms] of Object.entries(frames)) {
    check(`${name}整帧 ≤ ${limitMs} ms`, Number.isFinite(ms) && ms > 0 && ms <= limitMs, ms ?? '缺少采样');
  }
}

/** 收集控制台里的节拍超时告警与报错（run.mjs 只打印前 40 条，这里单独计数）。 */
export function watchConsole(page) {
  const box = { beat: [], warn: [], error: [] };
  page.on('console', (m) => {
    const t = m.text();
    if (/节拍超过/.test(t)) box.beat.push(t);
    else if (m.type() === 'warning') box.warn.push(t);
    else if (m.type() === 'error') box.error.push(t);
  });
  page.on('pageerror', (e) => box.error.push('[pageerror] ' + String(e && e.message || e)));
  return box;
}

/** 当前页的 window.__errors 必须为空（离开页面前调用）。 */
export async function checkErrors(page, label) {
  const errs = await page.evaluate(() => (window.__errors || []).slice(0, 8)).catch(() => ['页面失联']);
  return check(`${label}：__errors 为空`, errs.length === 0, errs.length ? errs : undefined);
}

/** 打开 /?query，等 __ready（或 __fatal），再等开局演出播完。返回启动耗时（ms）。 */
export async function open(page, query, opts = {}) {
  const u = new URL(page.url());
  if (process.env.STAGELOOK && !/(?:^|&)stagelook=/.test(query || '')) query = (query ? query + '&' : '') + 'stagelook=' + process.env.STAGELOOK;   // 战场精修开关（STAGELOOK=v2 时各战斗场景一律带上）
  const url = u.origin + u.pathname + (query ? '?' + query : '');
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const fatal = await page.evaluate(() => window.__fatal || null);
  if (fatal) throw new Error('启动失败：' + fatal);
  if (opts.noIdle !== true) await idle(page);
  return Date.now() - t0;
}

/** 等控制器空闲（队列播完 + 延后输入执行完 + 特效尾巴 + 仍在跑的 DOM 动画）。超时返回 false。 */
export async function idle(page, ms = 20000) {
  return page.evaluate((ms) => Promise.race([
    window.__ts.idle().then(() => true),
    new Promise((r) => setTimeout(() => r(false), ms)),
  ]), ms);
}

export const state = (page) => page.evaluate(() => window.__ts.state());
export const vmOf = (page) => page.evaluate(() => window.__ts.vm());
export const events = (page) => page.evaluate(() => window.__ts.events());
export const evCount = (page) => page.evaluate(() => window.__ts.events().length);

/** 发一条指令并等空闲；返回 dispatch 的结果。 */
export async function send(page, cmd) {
  const r = await page.evaluate((c) => window.__ts.dispatch(c), cmd);
  await idle(page);
  return r;
}

/** 元素矩形（屏幕像素）。 */
export async function rectOf(page, sel) {
  return page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, sel);
}

/** 元素是否显示（自己与祖先都没有 display:none / visibility:hidden，且有尺寸）。 */
export async function visible(page, sel) {
  return page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e || !e.isConnected) return false;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }, sel);
}

/** 在元素上找一个确实点得到它的点（elementFromPoint 落在它或它的后代上）。 */
export async function hitPoint(page, sel) {
  return page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const fr = [[0.5, 0.5], [0.5, 0.35], [0.5, 0.65], [0.35, 0.5], [0.65, 0.5], [0.5, 0.2], [0.5, 0.8], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.15, 0.5], [0.85, 0.5]];
    for (const [fx, fy] of fr) {
      const x = r.x + r.width * fx, y = r.y + r.height * fy;
      const t = document.elementFromPoint(x, y);
      if (t && (t === e || e.contains(t))) return { x, y };
    }
    return null;
  }, sel);
}

export async function hoverSel(page, sel, steps = 6) {
  const p = await hitPoint(page, sel);
  if (!p) return null;
  await page.mouse.move(p.x, p.y, { steps });
  return p;
}
export async function clickSel(page, sel, opts = {}) {
  const p = await hitPoint(page, sel);
  if (!p) return null;
  await page.mouse.move(p.x, p.y, { steps: opts.steps || 6 });
  await page.mouse.down({ button: opts.button || 'left' });
  await page.mouse.up({ button: opts.button || 'left' });
  return p;
}

/** 设计坐标 → 屏幕坐标（按 #ts-stage 的实际矩形算，含缩放与留黑）。 */
export async function d2c(page, x, y) {
  return page.evaluate(([x, y]) => {
    const r = document.getElementById('ts-stage').getBoundingClientRect();
    const k = r.width / 1600;
    return { x: r.x + x * k, y: r.y + y * k, k };
  }, [x, y]);
}

/** 把鼠标停到战场上方的空地（不压任何可悬停元素），截图前用。 */
export async function park(page) {
  const p = await d2c(page, 800, 200);
  await page.mouse.move(p.x, p.y, { steps: 3 });
}

export const cardSel = (pid, uid) => `[data-ts="card"][data-pid="${pid}"][data-uid="${uid}"]`;
export const hitSel = (ref) => `.ts-stg-hit[data-hit="${ref}"]`;
export const trapSel = (ref) => `[data-ts="trap"][data-ref="${ref}"]`;

/** 某名玩家手里第一张 id 为 cardId 的牌的 uid。 */
export async function uidOf(page, pid, cardId) {
  const S = await state(page);
  const c = S.players[pid].hand.find((h) => h.id === cardId);
  return c ? c.uid : null;
}

/** 采样器：每 25ms 记录特效元素的最大可见数、震屏、横幅文字、出手白框、？揭晓等（只在演出窗口里开，结束就停）。 */
export async function sampStart(page) {
  await page.evaluate(() => {
    const S = (window.__samp = { max: {}, banners: [], hl: [], reveal: [], down: [], n: 0, id: 0, stageT: [] });
    const sels = {
      num: '.ts-fx-num', slash: '.ts-fx-slash', impact: '.ts-fx-impact', ring: '.ts-fx-ring',
      glint: '.ts-fx-glint', beam: '.ts-fx-beam', flip: '.ts-fx-flip', shield: '.ts-fx-shield',
    };
    const shown = (el) => el.isConnected && getComputedStyle(el).display !== 'none';
    // GPU 特效层（统一渲染在时，斩光 / 冲击 / 光束 / 伏星翻开都画在舞台画布里，没有 DOM 元素）：按种类数生成次数的增量
    const gv = () => (window.__tsStage && window.__tsStage.vfx ? window.__tsStage.vfx.spawned() : null);
    const g0 = gv();
    const tick = () => {
      S.n++;
      const g1 = g0 && gv();
      if (g1) {
        const d = (k) => (g1[k] || 0) - (g0[k] || 0);
        S.max.gpuHit = d('ARC') + d('FLASH') + d('BEAM') + d('SPARK');   // 出牌命中：剑弧 / 闪光 / 弹道 / 火花
        S.max.gpuDet = d('SHARD') + d('STAR');                            // 引爆碎芒 / 星芒
        S.max.gpuFlip = d('SIGIL');                                       // 伏星翻开 / 刻印符
      }
      for (const k in sels) {
        let c = 0;
        for (const el of document.querySelectorAll(sels[k])) if (shown(el)) c++;
        if (c > (S.max[k] || 0)) S.max[k] = c;
      }
      // 世界层（GPU）在画时：跳字 / 浮签画在舞台读数批里，没有 .ts-fx-num —— 按 world.debugList 的 num 数（同一口径：同时可见的最大数）
      const wd = window.__tsStage && window.__tsStage.world;
      if (wd && wd.active()) {
        let c = 0;
        for (const o of wd.debugList()) if (o.type === 'num' && o.visible) c++;
        if (c > (S.max.num || 0)) S.max.num = c;
      }
      const w = document.getElementById('ts-world');
      if (w && w.getAnimations().length) S.max.shake = (S.max.shake || 0) + 1;
      const st = document.getElementById('ts-stage');
      if (st && S.stageT.indexOf(st.style.transform) < 0) S.stageT.push(st.style.transform);
      const b = document.querySelector('[data-ts="banner"]');
      if (b && shown(b)) { const t = b.textContent.trim(); if (S.banners.indexOf(t) < 0) S.banners.push(t); }
      for (const a of document.querySelectorAll('[data-ts="actor"][data-hl]')) {
        const k = a.getAttribute('data-ref') + ':' + a.getAttribute('data-hl');
        if (S.hl.indexOf(k) < 0) S.hl.push(k);
      }
      for (const g of document.querySelectorAll('[data-ts="gaze"][data-target]')) {
        const k = g.getAttribute('data-ref') + ':' + g.getAttribute('data-target');
        if (S.reveal.indexOf(k) < 0) S.reveal.push(k);
      }
      for (const a of document.querySelectorAll('[data-ts="actor"][data-down]')) {
        const k = a.getAttribute('data-ref');
        if (S.down.indexOf(k) < 0) S.down.push(k);
      }
    };
    tick();
    S.id = setInterval(tick, 25);
  });
}
export async function sampStop(page) {
  return page.evaluate(() => { const S = window.__samp; if (!S) return null; clearInterval(S.id); return S; });
}

/** 在页面里等某个条件成立（每 20ms 查一次），超时返回 false。cond 是函数源码字符串，参数 arg。 */
export async function waitCond(page, cond, arg, ms = 8000) {
  return page.evaluate(([src, arg, ms]) => new Promise((res) => {
    const f = new Function('arg', 'return (' + src + ')(arg);');
    const t0 = performance.now();
    const loop = () => {
      let ok = false;
      try { ok = !!f(arg); } catch (e) { ok = false; }
      if (ok) return res(true);
      if (performance.now() - t0 > ms) return res(false);
      setTimeout(loop, 20);
    };
    loop();
  }), [String(cond), arg === undefined ? null : arg, ms]);
}

/** 文字溢出体检：#ts-stage 内有直接文字的可见元素，scrollWidth / scrollHeight 超出自身 2px 以上就记一条。 */
export async function textOverflow(page, rootSel = '#ts-stage') {
  return page.evaluate((rootSel) => {
    const root = document.querySelector(rootSel);
    const out = [];
    if (!root) return out;
    const vis = (e) => {
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      }
      return true;
    };
    const pathOf = (el) => {
      const path = [];
      for (let n = el; n && n !== root && path.length < 3; n = n.parentElement) path.unshift((n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/)[0] : n.tagName.toLowerCase()) + (n.getAttribute('data-ts') ? `[${n.getAttribute('data-ts')}]` : ''));
      return path.join(' > ');
    };
    const seen = new Set();
    for (const el of root.querySelectorAll('*')) {
      let txt = '';
      for (const n of el.childNodes) if (n.nodeType === 3) txt += n.textContent;
      txt = txt.trim();
      if (!txt || el.closest('svg')) continue;
      if (!vis(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'inline') {
        // 行内文字（卡面说明的 <span> 之类）：clientWidth 恒为 0，改为和最近的块级容器比边界
        let box = el.parentElement;
        while (box && box !== root && /^(inline|contents)$/.test(getComputedStyle(box).display)) box = box.parentElement;
        if (!box || seen.has(box)) continue;
        const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
        if (!r.width || !b.width) continue;
        const k = document.getElementById('ts-stage').getBoundingClientRect().width / 1600 || 1;
        const up = (b.top - r.top) / k, dn = (r.bottom - b.bottom) / k, lf = (b.left - r.left) / k, rt = (r.right - b.right) / k;
        if (up > 2 || dn > 2 || lf > 2 || rt > 2) {
          seen.add(box);
          const bcs = getComputedStyle(box);
          const host = el.closest('[data-ts="card"],[data-ts="cardView"]');
          out.push({ card: host ? (host.getAttribute('data-id') || host.getAttribute('data-uid')) : null, txt: txt.slice(0, 24), up: Math.round(up), dn: Math.round(dn), lf: Math.round(lf), rt: Math.round(rt), ov: bcs.overflow, ell: false, kind: 'inline', path: pathOf(el) });
        }
        continue;
      }
      if (el.clientWidth === 0 && el.clientHeight === 0) continue;
      const ox = el.scrollWidth - el.clientWidth, oy = el.scrollHeight - el.clientHeight;
      if (ox > 2 || oy > 2) out.push({ txt: txt.slice(0, 24), ox, oy, ov: cs.overflow, ell: cs.textOverflow === 'ellipsis', kind: 'block', path: pathOf(el) });
      // 文流里的块（flex 子项会被"块化"，display 变成 block）：自身没溢出，但整块撑出了父元素（卡面说明压到名字行 / 出卡底）
      const par = el.parentElement;
      if (par && par !== root && !/absolute|fixed/.test(cs.position) && !seen.has(par)) {
        const r = el.getBoundingClientRect(), b = par.getBoundingClientRect();
        const k = document.getElementById('ts-stage').getBoundingClientRect().width / 1600 || 1;
        const up = (b.top - r.top) / k, dn = (r.bottom - b.bottom) / k, lf = (b.left - r.left) / k, rt = (r.right - b.right) / k;
        if (r.width && b.width && (up > 2 || dn > 2 || lf > 2 || rt > 2)) {
          seen.add(par);
          const host = el.closest('[data-ts="card"],[data-ts="cardView"]');
          out.push({ card: host ? (host.getAttribute('data-id') || host.getAttribute('data-uid')) : null, txt: txt.slice(0, 24), up: Math.round(up), dn: Math.round(dn), lf: Math.round(lf), rt: Math.round(rt), ov: getComputedStyle(par).overflow, ell: false, kind: 'spill', path: pathOf(el) });
        }
      }
    }
    return out;
  }, rootSel);
}

/** 本机手牌：每张牌的说明区中心点有没有被别的牌盖住（elementFromPoint 落在别的牌上）。 */
export async function handDescCovered(page, pid) {
  return page.evaluate((pid) => {
    const out = [];
    const cards = [...document.querySelectorAll(`[data-ts="card"][data-pid="${pid}"]`)];
    for (const c of cards) {
      const d = c.querySelector('.ts-card-desc');
      if (!d) continue;
      const r = d.getBoundingClientRect();
      if (!r.width) continue;
      let bad = 0, n = 0;
      for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.3, 0.7]) {
        n++;
        const t = document.elementFromPoint(r.x + r.width * fx, r.y + r.height * fy);
        const host = t && t.closest('[data-ts="card"]');
        if (host !== c) bad++;
      }
      if (bad) out.push({ uid: c.getAttribute('data-uid'), covered: bad + '/' + n, text: d.textContent.trim().slice(0, 16) });
    }
    return { n: cards.length, covered: out };
  }, pid);
}

/** 两个矩形是否相交（屏幕像素）。 */
export function overlap(a, b) {
  if (!a || !b) return false;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 凝视线穿牌体检（修复第 1 轮 #10 / #24）：每条显示中的 [data-ts=gaze] path 用 getPointAtLength 采样，
 *  不能落进别的敌人的 [data-ts=intent] 矩形（自己的意图牌除外；比较在设计坐标里做）。返回违例列表。 */
export async function gazeHits(page, n = 48) {
  return page.evaluate((n) => {
    const st = document.getElementById('ts-stage').getBoundingClientRect();
    const k = st.width / 1600 || 1;
    const shown = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
    const wd = window.__tsStage && window.__tsStage.world;
    // 世界层（GPU）在画时意图牌的矩形以渲染器为准（DOM 只剩不可见代理）
    const cards = wd && wd.active() ? wd.debugList().filter((o) => o.type === 'intent' && o.visible).map((o) => ({ ref: o.ref, x: o.x, y: o.y, w: o.w, h: o.h })) : [...document.querySelectorAll('[data-ts="intent"]')].filter(shown).map((e) => {
      const r = e.getBoundingClientRect();
      return { ref: e.getAttribute('data-ref'), x: (r.left - st.left) / k, y: (r.top - st.top) / k, w: r.width / k, h: r.height / k };
    });
    const out = [];
    for (const g of document.querySelectorAll('[data-ts="gaze"]')) {
      const ref = g.getAttribute('data-ref');
      for (const p of g.querySelectorAll('path')) {
        if (!shown(p) || !p.getAttribute('d')) continue;
        const L = p.getTotalLength();
        for (let i = 0; i <= n; i++) {
          const q = p.getPointAtLength(L * i / n);
          const hit = cards.find((c) => c.ref !== ref && q.x > c.x && q.x < c.x + c.w && q.y > c.y && q.y < c.y + c.h);
          if (hit) { out.push({ gaze: ref, cls: p.getAttribute('class'), card: hit.ref, at: [Math.round(q.x), Math.round(q.y)] }); break; }
        }
      }
    }
    return out;
  }, n);
}

/* ===================== 世界层（统一渲染器画在 GPU 上的血条 / 意图牌 / 伏星位 / 星痕 / 状态小标 / 跳字 / 刻环）=====================
 * 世界层迁 GPU 之后这些元素没有可见的 DOM（只留不可见的代理给无障碍与旧画面），测试改读渲染器的 world.debugList()：
 *   [{ id, type: 'hp'|'block'|'chip'|'passive'|'intent'|'marks'|'trap'|'ring'|'num', ref, key, x, y, w, h（设计坐标）, text, visible, alpha, size（字号，设计 px）, textW, … }]
 * 没有全局舞台（?render=legacy / 低画质 / 无 WebGL）时世界层不画，这些函数退回 DOM 口径。 */

/** 世界层元素清单（没有世界层时返回 null）。 */
export async function worldItems(page) {
  return page.evaluate(() => { const g = window.__tsStage; return g && g.world && g.world.active() ? g.world.debugList() : null; });
}
/** 世界层是否在画（GPU 口径）。 */
export async function worldOn(page) {
  return page.evaluate(() => { const g = window.__tsStage; return !!(g && g.world && g.world.active()); });
}
/** 世界层元素上一个"确实点得到它"的屏幕点：渲染器命中测试（world.hitTest）落在它上面，且该点没有被界面层（#ts-ui）的东西盖住。
 *  没有世界层时退回 DOM：[data-ts=type][data-ref=ref] 的 hitPoint。返回 { x, y, via: 'gpu' | 'dom' } 或 null。 */
export async function worldPoint(page, type, ref, key) {
  const p = await page.evaluate(([type, ref, key]) => {
    const g = window.__tsStage, wd = g && g.world;
    if (!wd || !wd.active()) return { dom: true };
    const it = wd.debugList().find((o) => o.type === type && o.ref === ref && (key == null || o.key === key) && o.visible);
    if (!it) return null;
    const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    const fr = [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.2, 0.5], [0.8, 0.5]];
    for (const [fx, fy] of fr) {
      const dx = it.x + it.w * fx, dy = it.y + it.h * fy;
      const h = wd.hitTest(dx, dy);
      if (!h || h.type !== type || h.ref !== ref) continue;
      const sx = st.x + dx * k, sy = st.y + dy * k;
      const t = document.elementFromPoint(sx, sy);
      if (t && t.closest && t.closest('#ts-ui') && !t.closest('[data-ts="cardFly"]')) continue;   // 被界面层盖住
      return { x: sx, y: sy, via: 'gpu', dx, dy };
    }
    return null;
  }, [type, ref, key == null ? null : key]);
  if (p && p.dom) {
    const q = await hitPoint(page, `[data-ts="${type}"][data-ref="${ref}"]`);
    return q ? Object.assign(q, { via: 'dom' }) : null;
  }
  return p;
}
/** 世界层元素的屏幕矩形（像素）；没有世界层时退回 DOM 矩形。 */
export async function worldRect(page, type, ref) {
  const r = await page.evaluate(([type, ref]) => {
    const g = window.__tsStage, wd = g && g.world;
    if (!wd || !wd.active()) return { dom: true };
    const it = wd.debugList().find((o) => o.type === type && o.ref === ref && o.visible);
    if (!it) return null;
    const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    return { x: st.x + it.x * k, y: st.y + it.y * k, w: it.w * k, h: it.h * k };
  }, [type, ref]);
  return r && r.dom ? rectOf(page, `[data-ts="${type}"][data-ref="${ref}"]`) : r;
}
/** 某一类世界层元素的屏幕矩形清单（像素，{ref, key, x, y, w, h, text}）；世界层不在画时返回 null（调用方退回 DOM 选择器）。 */
export async function worldRects(page, type) {
  return page.evaluate((type) => {
    const g = window.__tsStage, wd = g && g.world;
    if (!wd || !wd.active()) return null;
    const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    return wd.debugList().filter((o) => o.type === type && o.visible).map((o) => ({ ref: o.ref, key: o.key, x: st.x + o.x * k, y: st.y + o.y * k, w: o.w * k, h: o.h * k, text: o.text }));
  }, type);
}
/** 世界层的文字 / 字号体检（DOM 版的 textOverflow + fontAudit 在 GPU 口径下的等价）：
 *  over = 文字宽超出自己的框（意图牌 / 血条 / 星痕牌 / 伏星立牌）；fonts = 每段文字的"字号 × 舞台缩放 k"（kind：num / body）。 */
export async function worldAudit(page) {
  return page.evaluate(() => {
    const g = window.__tsStage, wd = g && g.world;
    if (!wd || !wd.active()) return null;
    const k = document.getElementById('ts-stage').getBoundingClientRect().width / 1600 || 1;
    const list = wd.debugList().filter((o) => o.visible);
    const over = [], fonts = [];
    for (const o of list) {
      if (o.boxed && o.textW > o.w + 2) over.push({ type: o.type, ref: o.ref, text: o.text, textW: Math.round(o.textW), w: o.w });
      for (const s of o.texts || []) fonts.push({ type: o.type, ref: o.ref, txt: s.t, size: s.size, eff: Math.round(s.size * k * 10) / 10, kind: /[㐀-鿿]/.test(s.t) ? 'body' : 'num' });
    }
    return { k, n: list.length, over, fonts };
  });
}

/** 星光连线静止时不可见（制作人定：只在刻印 / 引爆 / 回响时亮）：返回 {opacity, anims}。 */
export async function linkIdle(page) {
  return page.evaluate(() => {
    const g = document.querySelector('[data-ts="link"]');
    if (!g) return null;
    return { opacity: getComputedStyle(g).opacity, anims: g.getAnimations().length };
  });
}

/** 字号体检（修复第 1 轮 #13 / #24）：#ts-stage 里每个有直接文字、显示中的元素，算"computed font-size × 舞台缩放 k"。
 *  kind：num = 只有数字 / 符号；body = 含中文。scope：card = 卡面里（[data-ts=card] / [data-ts=cardView] 内）、trap = 伏星立牌、ui = 其余（决策信息）。 */
export async function fontAudit(page) {
  return page.evaluate(() => {
    const root = document.getElementById('ts-stage');
    const k = root.getBoundingClientRect().width / 1600 || 1;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const out = [];
    for (const el of root.querySelectorAll('*')) {
      let txt = '';
      for (const c of el.childNodes) if (c.nodeType === 3) txt += c.textContent;
      txt = txt.trim();
      if (!txt || el.closest('[data-ts="debug"]') || el.closest('.ts-fx')) continue;
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      const kind = /[㐀-鿿]/.test(txt) ? 'body' : 'num';
      const scope = el.closest('[data-ts="card"],[data-ts="cardView"]') ? 'card' : el.closest('[data-ts="trap"]') ? 'trap' : 'ui';
      const cls = (el.className && typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '')).split(/\s+/)[0];
      out.push({ txt: txt.slice(0, 16), px, eff: Math.round(px * k * 10) / 10, kind, scope, cls });
    }
    return { k, items: out };
  });
}

/** 局内战斗左上的遗物排体检（局内 UI 岗 2026-11-21）：遭遇眉题已去掉；遗物排可见、两人两组、幕 · 层小签；
 *  不压搭档面板 / 回合数 / 星位盘面板 / 右上行囊与设置，在舞台内；字号 ≥ 15、文字不出自己的框。返回 {ok, …明细}。 */
export async function battleBarAudit(page) {
  return page.evaluate(() => {
    const st = document.getElementById('ts-stage'), sr = st.getBoundingClientRect(), k = sr.width / 1600;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
    const R = (e) => { if (!e || !vis(e)) return null; const b = e.getBoundingClientRect(); return { l: (b.left - sr.left) / k, t: (b.top - sr.top) / k, r: (b.right - sr.left) / k, b: (b.bottom - sr.top) / k }; };
    const hit = (a, c) => !!(a && c && a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5);
    const bar = document.querySelector('[data-ts="runBattleBar"]'), br = R(bar);
    const groups = bar ? [...bar.querySelectorAll('[data-ts="relicBar"]')].map((g) => ({ pid: g.dataset.pid, n: +g.dataset.n, shown: g.querySelectorAll('[data-ts="relicBarItem"]').length, more: (g.querySelector('[data-ts="relicBarMore"]') || {}).textContent || '' })) : [];
    const floorLabel = document.querySelector('.ts-hud-floor'), fl = document.querySelector('[data-ts="battleFloor"]');
    const others = { partner: R(document.querySelector('[data-ts="partner"]')), round: R(document.querySelector('.ts-hud-round')), constPanel: R(document.querySelector('[data-ts="constPanel"]')), bag: R(document.querySelector('[data-ts="runBattleBag"]')), menu: R(document.querySelector('[data-ts="runBattleMenu"]')) };
    const hits = Object.keys(others).filter((x) => hit(br, others[x]));
    const small = bar ? [...bar.querySelectorAll('*')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 15).map((e) => e.textContent) : [];
    const spill = bar ? [...bar.querySelectorAll('span, b, i, button')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.className + ':' + e.textContent) : [];   // 只量自己带字的（章按钮的 64 命中区 ::after 会撑 scrollWidth，坑 #2）
    const inStage = !!br && br.l >= 0 && br.t >= 0 && br.r <= 1600 && br.b <= 64;
    return { ok: !!br && (!floorLabel || !vis(floorLabel)) && groups.length === 2 && !!fl && /第 \d+ 层/.test(fl.textContent) && !hits.length && !small.length && !spill.length && inStage,
      bar: br, groups, floorHidden: !floorLabel || !vis(floorLabel), floorTag: fl && fl.textContent, hits, small, spill, inStage };
  });
}
