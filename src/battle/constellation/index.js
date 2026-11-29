/* 首领星位盘 + 合体技 · 方案 A「天穹织星弧」（规则在 src/core/constellation.js）
 * createConstView(opts?) → ViewModule { mount, update, play, destroy, stats }，排在 fx 之后、cutin 之前。
 *   世界层：星位依天穹弧投影跨于战场远景天穹（SKY_ARC：x 620..980, y 144..216），由全局舞台 'over' 层画（board_layer.js）；
 *           无 WebGL2 / node 桩时 SVG 兜底；费用/类型标签（.ts-const-lb）挂在世界层 #ts-world 随震屏。
 *   天穹星冕（[data-ts="constPanel"]）：顶部中路 x=644, y=64 展示盘名、进度与紧凑图形徽章（悬停看三步图示与详述）。
 *   双星日晷核（[data-ts="comboBtn"]）：嵌在虫洞之窗 x=800, y=298 正中，上方进度星点、下方简明伤效/配色提示。
 *   配方入口（[data-ts="comboRecipeDock"]）：右上角 x=1336, y=56，合体技配方与「星障 %」并作一条胶囊，悬停向下展开。
 *   预览：支持手牌选中（prep）与直接悬停手牌（card:hover）双通道预览；全部走令牌与缓存写，待机零动画、零写入。 */
import { EV_EXTRA } from '../../core/index.js';
import { REJECT_TEXT } from '../contracts.js';
import { getGlobalStage } from '../../render/index.js';
import { createBoardLayer } from './board_layer.js';
import { createRecipeCard } from './recipe_card.js';

const NS = 'http://www.w3.org/2000/svg';
/** 天穹星冕（顶部中路、回合数之下；x 644..956 与左列亮牌条 revealL x≤640、右列首领意图 x≥1150 零碰撞）。 */
export const PANEL = Object.freeze({ x: 644, y: 64, w: 312, h: 52 });
/** 天穹织星弧投影（跨在远景虫洞窗上方开阔天穹）。 */
export const SKY_ARC = Object.freeze({ cx: 800, cy: 192, rx: 180, ry: 54, archLift: 12 });
/** 双星日晷核（嵌在虫洞之窗上方中央，零遮挡人物与首领）。 */
export const SUNDIAL = Object.freeze({ x: 800, y: 298 });
/** 星露「星核碎片」挂靠点。 */
export const BOARD_ANCHOR = Object.freeze({ x: 800, y: 298 });
/** 兼容旧引用保留。 */
export const RING_R = 175;
/** 保护区矩形：包住天穹星冕 + 天穹星弧 + 双星日晷，不包首领本体。 */
const GUARD_RECT = Object.freeze({ x: 576, y: 60, w: 448, h: 356 });
/** 右上角极简配方 + 星障入口条（悬停向下右对齐展开）。 */
const RECIPE_DOCK = Object.freeze({ x: 1336, y: 56, w: 240, flyW: 460, flyH: 400 });

/** 文案：机制名唯一一处。 */
export const TERM = Object.freeze({ board: '星位盘', form: '连星', combo: '合体技' });
const star4 = (x, y, r) => { const k = r * 0.3; return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`; };
const chev = (x, y) => `M${x} ${y - 6}L${x + 6} ${y}L${x} ${y + 6}`;
export const HELP_SVG = `<svg class="ts-const-help" viewBox="0 0 268 84" width="268" height="84" role="img" aria-label="出牌点星，两色连满一组，攒够连星按合体技">`
  + `<rect class="ts-const-hg-bg" x="0" y="0" width="268" height="84" rx="10"/>`
  + `<path class="ts-const-hg-p1" d="${star4(24, 30, 10)}"/><path class="ts-const-hg-off" d="${star4(52, 30, 8)}"/>`
  + `<path class="ts-const-hg-arr" d="${chev(80, 30)}"/>`
  + `<path class="ts-const-hg-ln" d="M108 38L130 20L152 38"/><path class="ts-const-hg-p1" d="${star4(108, 38, 9)}"/><path class="ts-const-hg-p2" d="${star4(130, 20, 9)}"/><path class="ts-const-hg-p1" d="${star4(152, 38, 9)}"/>`
  + `<path class="ts-const-hg-arr" d="${chev(176, 30)}"/>`
  + `<rect class="ts-const-hg-btn" x="194" y="16" width="66" height="26" rx="6"/><text class="ts-const-hg-bt" x="227" y="34" text-anchor="middle">合体技</text>`
  + `<circle class="ts-const-hg-d1" cx="212" cy="50" r="4"/><circle class="ts-const-hg-d2" cx="242" cy="50" r="4"/>`
  + `<text class="ts-const-hg-t" x="38" y="76" text-anchor="middle">出牌点亮</text><text class="ts-const-hg-t" x="130" y="76" text-anchor="middle">两色连满</text><text class="ts-const-hg-t" x="227" y="76" text-anchor="middle">按合体技</text></svg>`;

function hexRgb(s, d) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(s || '').trim());
  if (!m) return d;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function createConstView(opts) {
  let ctx = null, doc = null, gs = null, layer = null, mounted = false;
  let world = null, svg = null, gArch = null, gEdges = null, gStars = null;
  let edgeLines = [], edgeCases = [], starNodes = [], starPaths = [], labels = [];
  let panel = null, pTitle = null, pProg = null, pList = null;
  let dialWrap = null, pPips = null, pBtn = null, pBtnTx = null, pSub = null, pKind = null;
  let kTally = null, kNow = null, kAlt = null; const kName = {}, kPips = {};
  const stats = { writes: 0 };
  const cache = new Map();
  const put = (el, k, v, fn) => { const key = k; const m = cache.get(el) || {}; if (m[key] === v) return; m[key] = v; cache.set(el, m); stats.writes++; fn(v); };
  const setText = (el, v) => put(el, 'tx', v, () => { el.textContent = v; });
  const setAttr = (el, a, v) => put(el, '@' + a, v, () => { if (v == null) el.removeAttribute(a); else el.setAttribute(a, v); });
  const setStyle = (el, p, v) => put(el, 's' + p, v, () => { el.style[p] = v; });
  let boardK = '', geoK = '', pvK = '', geo = null, view = null, lastVm = null;
  let hoverCard = { pid: null, uid: null };
  let recipe, recipeState = null, recipeData = null, recipeDirty = true, recipeSeat = '', offLunge, offHover;
  let cols = { p1: [0.5, 0.88, 0.94], p2: [0.94, 0.7, 0.35], gold: [0.91, 0.79, 0.5], dim: [0.85, 0.86, 0.9], blk: [0.78, 0.5, 0.82] };

  function el(tag, cls, parent) { const e = doc.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function sv(tag, attrs, parent) { const e = doc.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }

  function mount(c) {
    ctx = c; doc = c.dom.stage.ownerDocument; mounted = true;
    try {
      const tk = c.tokens && c.tokens.colors ? c.tokens.colors : null;
      const css = doc.defaultView && doc.defaultView.getComputedStyle ? doc.defaultView.getComputedStyle(doc.documentElement) : null;
      const rd = (k, d) => hexRgb(tk && tk[k] ? tk[k] : css ? css.getPropertyValue(k) : '', d);
      cols = { p1: rd('--c-p1', cols.p1), p2: rd('--c-p2', cols.p2), gold: rd('--gold-bright', cols.gold), dim: rd('--text-on-indigo', cols.dim), blk: rd('--debuff', cols.blk) };
    } catch (e) { /* 令牌读不到就用兜底色 */ }

    world = el('div', 'ts-const', c.dom.world);
    world.setAttribute('data-ts', 'constBoard');
    world.style.display = 'none';
    svg = sv('svg', { class: 'ts-const-svg', viewBox: '0 0 1600 900', width: '1600', height: '900' }, world);
    gArch = sv('g', { class: 'ts-const-arch-g' }, svg);
    sv('path', { class: 'ts-const-arch-case', d: 'M598 206 Q800 110 1002 206' }, gArch);
    sv('path', { class: 'ts-const-arch', d: 'M598 206 Q800 110 1002 206' }, gArch);
    gEdges = sv('g', {}, svg);
    gStars = sv('g', {}, svg);

    // 1. 顶部中路「天穹星冕」：只留盘名、进度与紧凑图形状态徽章
    panel = el('div', 'ts-const-panel', c.dom.ui);
    panel.setAttribute('data-ts', 'constPanel');
    panel.style.left = PANEL.x + 'px'; panel.style.top = PANEL.y + 'px'; panel.style.width = PANEL.w + 'px';
    panel.style.display = 'none';
    const head = el('div', 'ts-const-head', panel);
    pTitle = el('span', 'ts-const-title', head);
    pProg = el('span', 'ts-const-prog', head);
    pList = el('div', 'ts-const-list', panel);
    head.addEventListener('pointerenter', () => { const t = ctx.services && ctx.services.tip; if (t) t.show({ x: PANEL.x, y: PANEL.y, w: PANEL.w, h: 48 }, null, { lines: helpLines() }); });
    head.addEventListener('pointerleave', () => { const t = ctx.services && ctx.services.tip; if (t) t.hide(); });

    // 2. 虫洞之窗中「双星日晷核」：进度点 + 居中日晷触发按钮 + 招式/伤害状态说明
    dialWrap = el('div', 'ts-const-dial', c.dom.ui);
    dialWrap.style.left = SUNDIAL.x + 'px';
    dialWrap.style.top = (SUNDIAL.y - 46) + 'px';
    dialWrap.style.display = 'none';
    pPips = el('div', 'ts-const-dial-pips', dialWrap);
    pBtn = el('button', 'ts-const-btn ts-const-dial-btn', dialWrap);
    pBtn.type = 'button';
    pBtn.setAttribute('data-ts', 'comboBtn');
    const dSvg = sv('svg', { class: 'ts-const-dial-svg', viewBox: '-34 -34 68 68', width: '58', height: '58', 'aria-hidden': 'true' }, pBtn);
    sv('circle', { class: 'ts-const-dial-halo', r: '29' }, dSvg);
    sv('circle', { class: 'ts-const-dial-core', r: '21' }, dSvg);
    sv('path', { class: 'ts-const-dial-star', d: star4(0, 0, 11) }, dSvg);
    pBtnTx = el('span', 'ts-const-btn-tx', pBtn);
    pBtn.addEventListener('click', onCombo);
    pSub = el('div', 'ts-const-sub', dialWrap);
    pKind = el('div', 'ts-const-kind', dialWrap);
    pKind.setAttribute('data-ts', 'comboKind');
    kTally = el('div', 'ts-const-tally', pKind);
    for (const q of ['p1', 'p2']) { const w = el('span', 'ts-const-tw ts-' + q, kTally); kName[q] = el('b', '', w); kPips[q] = el('span', 'ts-const-pips', w); kPips[q].setAttribute('data-ts', 'comboTally'); kPips[q].setAttribute('data-pid', q); }
    kNow = el('div', 'ts-const-now', pKind);
    kAlt = el('div', 'ts-const-alt', pKind);

    // 3. 右上角「合体技配方 + 星障」极简入口条
    recipe = createRecipeCard(panel);
    offLunge = c.on?.('stage:lunge', fadeForLunge);
    offHover = c.on?.('card:hover', onCardHover);

    try { gs = getGlobalStage ? getGlobalStage() : null; } catch (e) { gs = null; }
    if (gs && gs.addLayer) {
      try { layer = createBoardLayer(gs); svg.setAttribute('data-gpu', ''); } catch (e) { report(e); layer = null; }
    }
  }
  function report(e) { if (ctx && ctx.report) ctx.report('constellation', e); }
  /** 星位盘的悬停说明同时保留每种连星的效果和本回合限制。 */
  function helpLines() {
    const kw = (k) => { const f = ctx.rules && ctx.rules.keyword; const r = typeof f === 'function' ? f(k) : null; return { name: r && r.name ? r.name : TERM.board, text: r && r.text ? r.text : '' }; };
    const shapes = (view?.shapes || []).map(sh => ({ name: sh.name + (sh.done ? ' · 已连成' : view.only != null && sh.only ? ' · 本回合指定' : ''), text: sh.text || '' }));
    return [{ name: '', text: HELP_SVG }, kw('constBoard'), kw('combo'), ...shapes];
  }

  function fadeForLunge({ box, dx, dy, dur }) {
    const dock = recipe && recipe.dock;
    if (!recipeData || !dock || dock.hidden || !dock.animate || !dur) return;
    const open = dock.hasAttribute('data-open');
    const x = open ? RECIPE_DOCK.x + RECIPE_DOCK.w - RECIPE_DOCK.flyW : RECIPE_DOCK.x;
    const y = RECIPE_DOCK.y;
    const w = open ? RECIPE_DOCK.flyW : (dock.offsetWidth || RECIPE_DOCK.w);
    const h = open ? RECIPE_DOCK.flyH + 40 : (dock.offsetHeight || 36);
    if (box.x + Math.max(0, dx) + box.w <= x || box.x + Math.min(0, dx) >= x + w ||
        box.y + Math.max(0, dy) + box.h <= y || box.y + Math.min(0, dy) >= y + h) return;
    dock.animate([{ opacity: 1 }, { opacity: 0.35, offset: 0.2 }, { opacity: 0.35, offset: 0.8 }, { opacity: 1 }], { duration: dur * 2, easing: 'ease-in-out' });
  }

  function onCardHover(p) {
    const pid = p && p.pid ? p.pid : null, uid = p && p.uid ? p.uid : null;
    if (hoverCard.pid === pid && hoverCard.uid === uid) return;
    hoverCard = { pid, uid };
    if (mounted && view && lastVm) syncPreview(lastVm, view);
  }

  /** 合体按钮：热座替两人按下（另一人已倒下 / 已按下的跳过）；局域网只按本机。再点 = 取消（只取消本机）。 */
  function onCombo() {
    const vm = ctx.vm(); if (!vm || !vm.state) return;
    const R = ctx.rules, me = vm.local, mate = me === 'p1' ? 'p2' : 'p1';
    const cv = R.comboView(vm.state, me);
    if (!cv || cv.used) return;
    if (!cv.unlocked) { ctx.dispatch({ type: 'combo', pid: me, on: true }); return; }   // 规则拒绝（comboLocked），控制器照常贴原因
    if (cv.on) { ctx.dispatch({ type: 'combo', pid: me, on: false }); return; }
    ctx.dispatch({ type: 'combo', pid: me, on: true });
    if (vm.mode !== 'lan') {
      const p = vm.state.players[mate];
      if (p && !p.down && !(vm.state.const && vm.state.const.ready[mate])) ctx.dispatch({ type: 'combo', pid: mate, on: true });
    }
  }

  /** 几何：将任意首领星位 (s.x, s.y) ∈ [-1, 1] 投影到远景天穹织星弧（SKY_ARC）。 */
  function geometry(vm, v) {
    const stars = v.slots.map((s) => ({
      x: Math.round(SKY_ARC.cx + s.x * SKY_ARC.rx),
      y: Math.round(SKY_ARC.cy + s.y * SKY_ARC.ry - (1 - s.x * s.x) * SKY_ARC.archLift),
      lit: s.lit, blocked: !!s.blocked || !!s.closed, closed: !!s.closed, perm: !!s.perm, hidden: !!s.hidden && !s.lit,
    }));
    const edges = [], shapes = [];
    v.shapes.forEach((sh, k) => {
      shapes.push(sh.slots);
      for (let i = 0; i < sh.slots.length - 1; i++) edges.push({ a: sh.slots[i], b: sh.slots[i + 1], shape: k });
    });
    return { stars, edges, shapes, center: { x: SKY_ARC.cx, y: SKY_ARC.cy, r: SKY_ARC.rx }, cols };
  }

  /** 保护区：覆盖顶部天穹星冕 + 天穹星弧 + 双星日晷，不覆盖首领与队友站位。 */
  let zoneOn = false;
  function guardZone(g) {
    const gd = ctx.services && ctx.services.guard;
    if (!gd) return;
    if (!g) { if (zoneOn) { zoneOn = false; gd.set('constBoard', null); } return; }
    if (zoneOn && gd.has('constBoard')) return;
    zoneOn = true;
    gd.set('constBoard', GUARD_RECT);
  }

  function rebuildDom(v) {
    while (gEdges.firstChild) gEdges.removeChild(gEdges.firstChild);
    while (gStars.firstChild) gStars.removeChild(gStars.firstChild);
    for (const l of labels) l.remove();
    edgeLines = []; edgeCases = []; starNodes = []; starPaths = []; labels = [];
    for (const e of geo.edges) {
      const A = geo.stars[e.a], B = geo.stars[e.b];
      edgeCases.push(sv('line', { class: 'ts-const-edge-case', x1: A.x, y1: A.y, x2: B.x, y2: B.y }, gEdges));
      edgeLines.push(sv('line', { class: 'ts-const-edge', x1: A.x, y1: A.y, x2: B.x, y2: B.y, 'data-shape': e.shape }, gEdges));
    }
    geo.stars.forEach((s, i) => {
      const g = sv('g', { class: 'ts-const-snode', transform: `translate(${s.x} ${s.y})`, 'data-i': i }, gStars);
      sv('circle', { class: 'ts-const-pvring', r: '20' }, g);
      sv('circle', { class: 'ts-const-disc', r: '15' }, g);
      const sp = sv('path', { class: 'ts-const-star', d: star4(0, 0, 10), 'data-i': i }, g);
      starNodes.push(g);
      starPaths.push(sp);
      const lb = el('span', 'ts-const-lb', world);
      lb.textContent = v.slots[i].label;
      lb.style.left = s.x + 'px'; lb.style.top = (s.y + 18) + 'px';
      lb.setAttribute('data-i', i);
      labels.push(lb);
    });
    while (pList.firstChild) pList.removeChild(pList.firstChild);
    for (const sh of v.shapes) {
      const row = el('div', 'ts-const-row', pList);
      el('b', 'ts-const-sn', row).textContent = sh.name;
      el('span', 'ts-const-st', row).textContent = sh.text || '';
    }
  }

  /** 本机选中（prep）或悬停手牌（hoverCard）会点亮哪些星位（静态）。 */
  function previewOf(vm, v) {
    const st = vm.state, me = vm.local, prep = vm.prep && vm.prep[me];
    if (st.phase !== 'player' || vm.busy) return null;
    const R = ctx.rules;
    const p = st.players[me];
    const uid = (prep && prep.uid) || (hoverCard.pid === me ? hoverCard.uid : null);
    if (!uid) return null;
    const c = p && p.hand.find((x) => x.uid === uid);
    if (!c) return null;
    const card = ctx.data && ctx.data.CARDS ? ctx.data.CARDS[c.id] : null;
    let res = null;
    if (prep && prep.uid === uid && prep.target != null) {
      const cmd = card && card.trap ? { type: 'setTrap', pid: me, uid, owner: prep.target } : { type: 'playCard', pid: me, uid, target: prep.target };
      const sp = R.starPreview(st, cmd);
      if (sp) res = { slots: sp.lights.map((l) => l.slot), forms: sp.forms.map((f) => v.shapes.findIndex((s) => s.id === f.shape)).filter((i) => i >= 0) };
    }
    if (!res) {
      const h = R.starHint(st, me, uid);
      if (h) {
        const slots = [];
        if (h.slot >= 0) slots.push(h.slot);
        if (h.detSlot >= 0 && !slots.includes(h.detSlot)) slots.push(h.detSlot);
        res = { slots, forms: (h.forms || []).map((id) => v.shapes.findIndex((s) => s.id === id)).filter((i) => i >= 0) };
      }
    }
    if (!res || (!res.slots.length && !res.forms.length)) return null;
    res.col = cols[me];
    res.pid = me;
    return res;
  }

  function syncPreview(vm, v) {
    if (!geo) return;
    const pv = previewOf(vm, v);
    const pk = pv ? pv.pid + ':' + pv.slots.join(',') + '/' + pv.forms.join(',') : '';
    if (pk === pvK) return;
    pvK = pk;
    if (layer) layer.preview(pv);
    labels.forEach((lb, i) => setAttr(lb, 'data-pv', pv && pv.slots.includes(i) ? pv.pid : null));
    starNodes.forEach((g, i) => setAttr(g, 'data-pv', pv && pv.slots.includes(i) ? pv.pid : null));
    edgeLines.forEach((line, k) => setAttr(line, 'data-pv', pv && pv.forms.includes(geo.edges[k].shape) ? '' : null));
  }

  function update(vm) {
    if (!mounted || !vm || !vm.state) return;
    lastVm = vm;
    const v = ctx.rules.constellationView ? ctx.rules.constellationView(vm.state) : null;
    view = v;
    if (!v || v.used) {
      if (v && v.used && pBtn) { setAttr(pBtn, 'data-mode', 'used'); setAttr(pBtn, 'aria-disabled', 'true'); setText(pSub, '本场已发动'); }
      if (boardK || world.style.display !== 'none' || panel.style.display !== 'none' || dialWrap.style.display !== 'none') {
        boardK = ''; geoK = ''; pvK = '';
        setStyle(world, 'display', 'none'); setStyle(panel, 'display', 'none'); setStyle(dialWrap, 'display', 'none');
        if (layer) layer.set(null);
        recipe.reset(); recipeState = recipeData = null; recipeDirty = true;
      }
      guardZone(null);
      return;
    }
    setStyle(world, 'display', '');
    setStyle(panel, 'display', '');
    setStyle(dialWrap, 'display', '');
    const g = geometry(vm, v);
    const gk = v.id + '|' + g.stars.map((s) => s.x + ',' + s.y).join(';');
    const lk = gk + '|' + g.stars.map((s) => (s.hidden ? 'h' : s.blocked ? 'x' : s.lit || '-') + (s.perm ? '*' : '')).join('');
    if (gk !== geoK) { geo = g; geoK = gk; rebuildDom(v); }
    guardZone(g);
    const seat = vm.local + '/' + vm.mode;
    if (recipeState !== vm.state || recipeDirty || recipeSeat !== seat) {
      recipeState = vm.state; recipeDirty = false; recipeSeat = seat;
      recipeData = ctx.rules.comboRecipes?.(vm.state) || null;
      recipe.update(recipeData, v, vm);
    }
    if (recipeData && recipe.dock) {
      setStyle(recipe.dock, 'left', RECIPE_DOCK.x + 'px');
      setStyle(recipe.dock, 'top', RECIPE_DOCK.y + 'px');
    }
    if (lk !== boardK) { boardK = lk; geo = g; if (layer) layer.set(g); }
    // DOM 兜底（以及费用字）：亮灭
    g.stars.forEach((s, i) => {
      const node = starNodes[i], path = starPaths[i], lb = labels[i];
      if (node) {
        setStyle(node, 'display', s.hidden ? 'none' : '');
        setAttr(node, 'data-lit', s.lit || null);
        setAttr(node, 'data-blocked', s.blocked && !s.closed ? '' : null);
        setAttr(node, 'data-closed', s.closed ? '' : null);
        setAttr(node, 'data-perm', s.perm ? '' : null);
      }
      if (path) { setAttr(path, 'data-lit', s.lit || null); setAttr(path, 'data-perm', s.perm ? '' : null); }
      if (lb) {
        setStyle(lb, 'display', s.hidden ? 'none' : '');
        setAttr(lb, 'data-lit', s.lit || null);
        setAttr(lb, 'data-blocked', s.blocked && !s.closed ? '' : null);
        setText(lb, v.slots[i].label);
        setAttr(lb, 'data-closed', s.closed ? '' : null);
        setAttr(lb, 'data-perm', s.perm ? '' : null);
      }
    });
    edgeLines.forEach((line, k) => {
      const a = geo.edges[k], cs = edgeCases[k];
      if (!a) return;
      const hid = g.stars[a.a].hidden || g.stars[a.b].hidden;
      setAttr(line, 'data-lit', g.stars[a.a].lit && g.stars[a.b].lit ? '' : null);
      setStyle(line, 'display', hid ? 'none' : '');
      if (cs) setStyle(cs, 'display', hid ? 'none' : '');
    });
    // 预览（选中或悬停手牌）
    syncPreview(vm, v);

    // 顶部中路「天穹星冕」
    setText(pTitle, v.name);
    setText(pProg, v.permanent ? `归途 ${v.segs} / ${v.segMax}` : `${TERM.form} ${Math.min(v.formed, v.comboAt)} / ${v.comboAt}`);
    const rows = pList.childNodes;
    v.shapes.forEach((sh, i) => {
      if (!rows[i]) return;
      setAttr(rows[i], 'data-now', sh.formedThisTurn ? '' : null);
      setAttr(rows[i], 'data-only', v.only != null && sh.only ? '' : null);
      setAttr(rows[i], 'data-off', v.only != null && !sh.only ? '' : null);
      setAttr(rows[i], 'data-done', sh.done ? '' : null);
    });

    // 日晷核进度点
    const pipTotal = Math.max(1, v.permanent ? v.segMax : v.comboAt);
    const pipCur = v.permanent ? v.segs : Math.min(v.formed, pipTotal);
    put(pPips, 'pip', pipCur + '/' + pipTotal, () => {
      let h = '';
      for (let i = 0; i < pipTotal; i++) h += i < pipCur ? '<i data-on=""></i>' : '<i></i>';
      pPips.innerHTML = h;
    });

    // 合体技按钮状态与说明
    const cv = ctx.rules.comboView(vm.state, vm.local);
    const dmgTx = cv && cv.dmg != null && !cv.note ? ` · 伤害 ${cv.dmg}` : '';
    let mode = 'locked', label = `${TERM.combo} · ${v.combo ? v.combo.name : ''}`, sub = `再连 ${Math.max(1, v.comboAt - v.formed)} 个${TERM.form}解锁${dmgTx}`;
    if (cv) {
      if (cv.used) { mode = 'used'; sub = '本场已发动'; }
      else if (!cv.unlocked) { mode = 'locked'; }
      else if (cv.on) { mode = 'on'; sub = cv.partnerOn ? '发动中…' : '已按下，等搭档按（再点取消）'; }
      else if (!cv.ok) { mode = 'off'; sub = REJECT_TEXT[cv.reason] || '现在不能发动'; }
      else if (cv.partnerOn) { mode = 'partner'; sub = `点此发动${cv.cost ? ` · 付 ${cv.cost} 能量` : ''}${dmgTx}`; }
      else {
        mode = 'ready';
        const action = vm.mode === 'lan' ? '两人各按' : '点此合体';
        sub = action + (cv.cost ? ` · 各付 ${cv.cost} 能量` : '') + dmgTx;
      }
      if (cv.note && cv.unlocked && !cv.used) sub = `${cv.note}\n${sub}`;
      else if (cv.dmgFull != null && !cv.unlocked) sub = `第 ${cv.need} 段解锁 · 伤害 ${cv.dmg}\n四段全亮 · 伤害 ${cv.dmgFull}`;
    }
    if (cv && cv.kind) {
      const nm = (pid) => (vm.state.players[pid] && vm.state.players[pid].name) || pid;
      for (const q of ['p1', 'p2']) {
        const n = (cv.tally && cv.tally[q]) || 0;
        setText(kName[q], nm(q));
        put(kPips[q], 'n', n, () => { kPips[q].innerHTML = '<i></i>'.repeat(Math.min(n, 6)) + (n > 6 ? `<em>+${n - 6}</em>` : '') + (n ? '' : '<em>0</em>'); });
      }
      setText(kNow, `现在会放 · ${cv.kindName}`);
      const alt = !cv.used && cv.alt && cv.alt.length ? '换招：' + cv.alt.map((a) => `${nm(a.pid)}再点 1 颗 → ${a.name}`).join(' · ') : '';
      setText(kAlt, alt);
      setStyle(kAlt, 'display', alt ? '' : 'none');
      setAttr(pKind, 'data-kind', cv.kind);
      setStyle(pKind, 'display', cv.used ? 'none' : '');
      if (cv.unlocked && !cv.used && cv.holdLeft != null) sub += `\n可保留 ${cv.holdLeft} 回合 · 星障每回合 +${ctx.rules.RULES && ctx.rules.RULES.ward ? ctx.rules.RULES.ward.regrow : 10}%`;
    } else setStyle(pKind, 'display', 'none');
    setAttr(pBtn, 'data-mode', mode);
    setText(pBtnTx, label);
    setText(pSub, sub);
    setAttr(pBtn, 'aria-disabled', mode === 'ready' || mode === 'on' || mode === 'partner' ? null : 'true');
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function play(ev, vm) {
    recipeDirty = true;
    if (ev.type === 'battleStart' && recipe) recipe.reset();
    if (!mounted || !vm || vm.speed === 0) return;
    const k = 1 / (vm.speed || 1);
    switch (ev.type) {
      case EV_EXTRA.CONST_OPEN:
        if (layer) layer.burst(cols.gold);
        if (panel.animate) panel.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 400 * k, easing: 'ease-out' });
        if (dialWrap.animate) dialWrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 * k, easing: 'ease-out' });
        return sleep(300 * k);
      case EV_EXTRA.CONST_LIGHT: {
        if (layer) layer.pop(ev.slot);
        const lb = labels[ev.slot];
        if (lb && lb.animate) lb.animate([{ transform: 'translate(-50%, 0) scale(1.6)' }, { transform: 'translate(-50%, 0) scale(1)' }], { duration: 260 * k, easing: 'ease-out' });
        if (gs && geo && geo.stars[ev.slot]) { const s = geo.stars[ev.slot]; try { gs.light({ x: s.x, y: s.y, color: gs.colors[ev.by], k: 0.5, r: 140, dur: 240 }); } catch (e) { /* 点光可选 */ } }
        return sleep(120 * k);
      }
      case EV_EXTRA.CONST_FORM: {
        const si = view ? view.shapes.findIndex((s) => s.id === ev.shape) : -1;
        if (layer && si >= 0) layer.flash(si);
        if (gs && geo) { try { gs.light({ x: SKY_ARC.cx, y: SKY_ARC.cy, color: gs.colors.slash || gs.colors.hit, k: 1.2, r: 320, dur: 500 }); } catch (e) { /* 点光可选 */ } }
        floatText(`${TERM.form} · ${ev.name}`, ev.unlocked && view && view.formed === view.comboAt ? `${TERM.combo}已解锁` : '', k);
        return sleep(380 * k);
      }
      case EV_EXTRA.COMBO_READY:
        if (pBtn.animate) pBtn.animate([{ transform: 'scale(1.06)' }, { transform: 'none' }], { duration: 220 * k, easing: 'ease-out' });
        return;
      case EV_EXTRA.CONST_BLOCK:
        return sleep(160 * k);
      case EV_EXTRA.COMBO_FIRE:
        if (layer) layer.burst(cols.gold);
        if (gs) { try { gs.light({ x: SUNDIAL.x, y: SUNDIAL.y, color: gs.colors.slash || gs.colors.hit, k: 1.4, r: 360, dur: 600 }); } catch (e) { /* 点光可选 */ } }
        return sleep(160 * k);
    }
  }
  function floatText(a, b, k) {
    if (!geo) return;
    const t = el('div', 'ts-const-float', world);
    t.textContent = a;
    if (b) { const s = el('small', '', t); s.textContent = b; }
    t.style.left = SKY_ARC.cx + 'px'; t.style.top = '226px';
    const fin = () => t.remove();
    if (t.animate) {
      const an = t.animate([{ opacity: 0, transform: 'translate(-50%, 6px)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.2 }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.75 }, { opacity: 0, transform: 'translate(-50%, -6px)' }], { duration: 1400 * k, easing: 'ease-out' });
      an.finished.then(fin, fin);
    } else setTimeout(fin, 1400 * k);
  }

  function destroy() {
    mounted = false;
    if (typeof offLunge === 'function') offLunge();
    if (typeof offHover === 'function') offHover();
    if (layer) layer.destroy();
    layer = null;
    if (world) world.remove();
    if (recipe && recipe.destroy) recipe.destroy();
    if (dialWrap) dialWrap.remove();
    if (panel) panel.remove();
  }

  return {
    mount, update, play, destroy, stats,
    /** 测试用：当前星位几何与预览。 */
    debug() { return { geo, view, pv: pvK, layer: layer ? layer.stats() : null }; },
  };
}
