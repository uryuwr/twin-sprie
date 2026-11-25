/* 首领星位盘 + 合体技 · 视图模块（星座与合体技岗 2026-11-21；规则在 src/core/constellation.js，设计 doc/twin-spire/design/星座与合体技_v1.md）
 * createConstView(opts?) → ViewModule { mount, update, play, destroy, stats }，排在 fx 之后、cutin 之前（cutin 自己认 comboFire 放双人切入）。
 *   世界层：统一渲染时由全局舞台的 'over' 世界层画星位与连线（board_layer.js）；没有全局舞台（?render=legacy / 无 WebGL2 / node 桩）时
 *           用同一份几何画一层 SVG 兜底。星位下方的费用字（1 / 2 / 攻 / 技 / 爆）是 DOM（世界层 #ts-world 里，随震屏）。
 *   界面层：星位盘留在右上角。合体配方不常驻，战场上方一条醒目入口，悬停才在它上方展开，移开收起。按钮沿用双人确认。
 *   预览：本机选中的牌 → 静态虚线环标出会点亮的星位；已指向目标时用精确预览（selectors.starPreview，空闲时才算），
 *         没指向时用不看目标的提示（selectors.starHint）；这张牌会连成的连星，连线变成金色虚线。
 * 发出：ctx.dispatch({type:'combo', pid, on})。热座（一人操控两名角色）点一下替两人都按下；局域网只按本机，另一人的按下状态从规则状态读。
 * 性能：update 只写变化值；play 只用 WAAPI / 世界层的定时动画，没有常驻 rAF；没有星位盘时整个模块零 DOM 写入。 */
import { EV_EXTRA } from '../../core/index.js';
import { REJECT_TEXT } from '../contracts.js';
import { getGlobalStage } from '../../render/index.js';
import { createBoardLayer } from './board_layer.js';
import { createRecipeCard } from './recipe_card.js';

const NS = 'http://www.w3.org/2000/svg';
/** 面板位置（设计坐标；A 布局搭档面板永远在左上，右上空着）。 */
export const PANEL = Object.freeze({ x: 1296, y: 58, w: 280, h: 128 });
/** 盘的半径（设计 px）：以首领胸口为中心。 */
export const RING_R = 175;   // 星露「星核碎片」选星位时同一算法定位（src/battle/items）
const ZONE_PAD = 30;      // 保护区：星位外扩（费用字 + 亮星光晕）
const ZONE_INTENT = 64;   // 保护区：首领头顶往上留给意图牌 + 名字
/** 配方入口贴在旧配方卡的下沿（角色头顶大约 y 376，入口从 448 起，收起时不挡头）。展开的卡片浮在入口上方。 */
const RECIPE_CHIP_TOP = 448;
const RECIPE_FLY_W = 504;
const RECIPE_FLY_H = 420;
/** 文案：机制名唯一一处（主策划 2026-11-21 定名：星位盘 / 连星 / 合体技）。 */
export const TERM = Object.freeze({ board: '星位盘', form: '连星', combo: '合体技' });
/** 星位盘三步图示（悬停盘名时的浮签第一行；靛嵌片里画识别色，瓷面上不放语义色）：① 出牌点亮 → ② 两色连满一组 = 连星 → ③ 两人都按 = 合体技。
 *  只用类名上色（.ts-const-hg-*，constellation.css），字号 15，宽 268（浮签内宽）。 */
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
  let world = null, svg = null, gEdges = null, gStars = null, labels = [], panel = null, pTitle = null, pProg = null, pList = null, pBtn = null, pSub = null, pKind = null;
  let kTally = null, kNow = null, kAlt = null; const kName = {}, kPips = {};
  const stats = { writes: 0 };
  const cache = new Map();
  const put = (el, k, v, fn) => { const key = k; const m = cache.get(el) || {}; if (m[key] === v) return; m[key] = v; cache.set(el, m); stats.writes++; fn(v); };
  const setText = (el, v) => put(el, 'tx', v, () => { el.textContent = v; });
  const setAttr = (el, a, v) => put(el, '@' + a, v, () => { if (v == null) el.removeAttribute(a); else el.setAttribute(a, v); });
  const setStyle = (el, p, v) => put(el, 's' + p, v, () => { el.style[p] = v; });
  let boardK = '', geoK = '', pvK = '', geo = null, view = null, lastVm = null;
  let recipe, recipeState = null, recipeData = null, recipeDirty = true, recipeSeat = '', recipeX = 510, offLunge;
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
    gEdges = sv('g', {}, svg); gStars = sv('g', {}, svg);
    panel = el('div', 'ts-const-panel', c.dom.ui);
    panel.setAttribute('data-ts', 'constPanel');
    panel.style.left = PANEL.x + 'px'; panel.style.top = PANEL.y + 'px'; panel.style.width = PANEL.w + 'px';
    panel.style.display = 'none';
    const head = el('div', 'ts-const-head', panel);
    pTitle = el('span', 'ts-const-title', head);
    pProg = el('span', 'ts-const-prog', head);
    pList = el('div', 'ts-const-list', panel);
    recipe = createRecipeCard(panel);
    offLunge = c.on?.('stage:lunge', fadeForLunge);
    pKind = el('div', 'ts-const-kind', panel);   // v1.8：配色条 + 现在会放的招式 + 换招提示
    pKind.setAttribute('data-ts', 'comboKind');
    // 配色条（局内 UI 岗 2026-11-22 按 v2 重排）：两人各一段 = 名字（识别色）+ 识别色星点（不用字符当图标）；下面一行"现在会放 · 招式名"，再一行换招提示
    kTally = el('div', 'ts-const-tally', pKind);
    for (const q of ['p1', 'p2']) { const w = el('span', 'ts-const-tw ts-' + q, kTally); kName[q] = el('b', '', w); kPips[q] = el('span', 'ts-const-pips', w); kPips[q].setAttribute('data-ts', 'comboTally'); kPips[q].setAttribute('data-pid', q); }
    kNow = el('div', 'ts-const-now', pKind);
    kAlt = el('div', 'ts-const-alt', pKind);
    pBtn = el('button', 'ts-const-btn', panel);
    pBtn.type = 'button';
    pBtn.setAttribute('data-ts', 'comboBtn');
    pSub = el('div', 'ts-const-sub', panel);
    pBtn.addEventListener('click', onCombo);
    // 悬停盘名：先一张三步图示（出牌点亮 → 连成连星 → 两人都按），再两条关键词（局内查看岗 2026-11-21，制作人 #16）
    head.addEventListener('pointerenter', () => { const t = ctx.services && ctx.services.tip; if (t) t.show({ x: PANEL.x, y: PANEL.y, w: PANEL.w, h: 30 }, null, { lines: helpLines() }); });
    head.addEventListener('pointerleave', () => { const t = ctx.services && ctx.services.tip; if (t) t.hide(); });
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
    const x = recipeX, y = open ? RECIPE_CHIP_TOP - RECIPE_FLY_H : RECIPE_CHIP_TOP;
    const w = open ? RECIPE_FLY_W : (dock.offsetWidth || 240);
    const h = open ? RECIPE_FLY_H + 40 : (dock.offsetHeight || 36);
    if (box.x + Math.max(0, dx) + box.w <= x || box.x + Math.min(0, dx) >= x + w ||
        box.y + Math.max(0, dy) + box.h <= y || box.y + Math.min(0, dy) >= y + h) return;
    dock.animate([{ opacity: 1 }, { opacity: 0.35, offset: 0.2 }, { opacity: 0.35, offset: 0.8 }, { opacity: 1 }], { duration: dur * 2, easing: 'ease-in-out' });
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

  /** 几何：星位按首领胸口为中心、RING_R 为半径摆；没有站位时用布局的星座环。 */
  function geometry(vm, v) {
    const f = ctx.services && ctx.services.figOf ? ctx.services.figOf(v.eid) : null;
    const ring = vm.scene && vm.scene.ring;
    const cx = f && f.chest ? f.chest.x : ring ? ring.cx : 1230, cy = f && f.chest ? f.chest.y - 30 : ring ? ring.cy : 365;
    // 暗星盘：没显形、也没亮的星位不画。终幕：closed（潮位盘这一回合关闭的星位，世界层按"被占位"画暗环）、perm（归途星图永久点亮的星）
    const stars = v.slots.map((s) => ({ x: Math.round(cx + s.x * RING_R), y: Math.round(cy + s.y * RING_R), lit: s.lit, blocked: !!s.blocked || !!s.closed, closed: !!s.closed, perm: !!s.perm, hidden: !!s.hidden && !s.lit }));
    const edges = [], shapes = [];
    v.shapes.forEach((sh, k) => {
      shapes.push(sh.slots);
      for (let i = 0; i < sh.slots.length - 1; i++) edges.push({ a: sh.slots[i], b: sh.slots[i + 1], shape: k });   // 按星位顺序连成折线
    });
    return { stars, edges, shapes, center: { x: cx, y: cy, r: RING_R }, cols };
  }

  /** 保护区（合体技引导 v2 · Q3）：星位盘（含费用字）+ 首领框 + 头顶意图牌一块，登记给 services.guard；浮窗 / 啾比气泡都不进。值没变不重登。 */
  let zoneK = '', bossLeft = null;
  function guardZone(g, v) {
    const gd = ctx.services && ctx.services.guard;
    if (!g) { bossLeft = null; if (zoneK) { zoneK = ''; gd?.set('constBoard', null); } return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (ax, ay, bx, by) => { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by); };
    for (const st of g.stars) add(st.x - ZONE_PAD, st.y - ZONE_PAD, st.x + ZONE_PAD, st.y + ZONE_PAD);
    const f = ctx.services?.figOf ? ctx.services.figOf(v.eid) : null;
    if (f && f.box) add(f.box.x, Math.min(f.box.y, f.head ? f.head.y - ZONE_INTENT : f.box.y), f.box.x + f.box.w, f.y + 4);
    const k = [x0, y0, x1, y1].map(Math.round).join(',');
    bossLeft = x0;
    if (!gd) return;
    if (k === zoneK && gd.has('constBoard')) return;
    zoneK = k;
    gd.set('constBoard', { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) });
  }

  function rebuildDom(v) {
    while (gEdges.firstChild) gEdges.removeChild(gEdges.firstChild);
    while (gStars.firstChild) gStars.removeChild(gStars.firstChild);
    for (const l of labels) l.remove();
    labels = [];
    for (const e of geo.edges) { const A = geo.stars[e.a], B = geo.stars[e.b]; sv('line', { class: 'ts-const-edge', x1: A.x, y1: A.y, x2: B.x, y2: B.y, 'data-shape': e.shape }, gEdges); }
    geo.stars.forEach((s, i) => {
      sv('path', { class: 'ts-const-star', d: starPath(s.x, s.y, 9), 'data-i': i }, gStars);
      const lb = el('span', 'ts-const-lb', world);
      lb.textContent = v.slots[i].label;
      lb.style.left = s.x + 'px'; lb.style.top = (s.y + 14) + 'px';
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
  function starPath(x, y, r) {
    const k = r * 0.28;
    return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`;
  }

  /** 本机选中的牌会点亮哪些星位（静态）。 */
  function previewOf(vm, v) {
    const st = vm.state, me = vm.local, prep = vm.prep && vm.prep[me];
    if (!prep || !prep.uid || st.phase !== 'player' || vm.busy) return null;
    const R = ctx.rules;
    const p = st.players[me];
    const c = p && p.hand.find((x) => x.uid === prep.uid);
    if (!c) return null;
    const card = ctx.data && ctx.data.CARDS ? ctx.data.CARDS[c.id] : null;
    let res = null;
    if (prep.target != null) {
      const cmd = card && card.trap ? { type: 'setTrap', pid: me, uid: prep.uid, owner: prep.target } : { type: 'playCard', pid: me, uid: prep.uid, target: prep.target };
      const sp = R.starPreview(st, cmd);
      if (sp) res = { slots: sp.lights.map((l) => l.slot), forms: sp.forms.map((f) => v.shapes.findIndex((s) => s.id === f.shape)).filter((i) => i >= 0) };
    }
    if (!res) {
      const h = R.starHint(st, me, prep.uid);
      if (h) res = { slots: h.slot >= 0 ? [h.slot] : [], forms: (h.forms || []).map((id) => v.shapes.findIndex((s) => s.id === id)).filter((i) => i >= 0) };
    }
    if (!res || (!res.slots.length && !res.forms.length)) return null;
    res.col = cols[me];
    res.pid = me;
    return res;
  }

  function update(vm) {
    if (!mounted || !vm || !vm.state) return;
    lastVm = vm;
    const v = ctx.rules.constellationView ? ctx.rules.constellationView(vm.state) : null;
    view = v;
    if (!v) {
      if (boardK) { boardK = ''; geoK = ''; setStyle(world, 'display', 'none'); setStyle(panel, 'display', 'none'); if (layer) layer.set(null); recipe.reset(); recipeState = recipeData = null; recipeDirty = true; }
      guardZone(null);
      return;
    }
    setStyle(world, 'display', '');
    setStyle(panel, 'display', '');
    const g = geometry(vm, v);
    const gk = v.id + '|' + g.stars.map((s) => s.x + ',' + s.y).join(';');
    const lk = gk + '|' + g.stars.map((s) => (s.hidden ? 'h' : s.blocked ? 'x' : s.lit || '-') + (s.perm ? '*' : '')).join('');
    if (gk !== geoK) { geo = g; geoK = gk; rebuildDom(v); }
    guardZone(g, v);
    const seat = vm.local + '/' + vm.mode;
    if (recipeState !== vm.state || recipeDirty || recipeSeat !== seat) {
      recipeState = vm.state; recipeDirty = false; recipeSeat = seat;
      recipeData = ctx.rules.comboRecipes?.(vm.state) || null;
      recipe.update(recipeData, v, vm);
    }
    if (recipeData && recipe.dock) {
      recipeX = Math.min(510, (bossLeft ?? 1030) - 516);
      setStyle(recipe.dock, 'left', recipeX + 'px');
      setStyle(recipe.dock, 'top', RECIPE_CHIP_TOP + 'px');
    }
    if (lk !== boardK) { boardK = lk; geo = g; if (layer) layer.set(g); }
    // DOM 兜底（以及费用字）：亮灭
    g.stars.forEach((s, i) => {
      const path = gStars.childNodes[i], lb = labels[i];
      if (path) setAttr(path, 'data-lit', s.lit || null);
      if (lb) { setStyle(lb, 'display', s.hidden ? 'none' : ''); if (path) setStyle(path, 'display', s.hidden ? 'none' : '');
        setAttr(lb, 'data-lit', s.lit || null); setAttr(lb, 'data-blocked', s.blocked && !s.closed ? '' : null); setText(lb, v.slots[i].label);   // 标签每次按视图写（轮转盘会变），不变不写
        setAttr(lb, 'data-closed', s.closed ? '' : null); setAttr(lb, 'data-perm', s.perm ? '' : null); if (path) setAttr(path, 'data-perm', s.perm ? '' : null); }   // 终幕：关闭的星位 / 永久点亮的星
    });
    for (const line of gEdges.childNodes) {
      const a = geo.edges[[...gEdges.childNodes].indexOf(line)];
      if (!a) continue;
      setAttr(line, 'data-lit', g.stars[a.a].lit && g.stars[a.b].lit ? '' : null);
      setStyle(line, 'display', g.stars[a.a].hidden || g.stars[a.b].hidden ? 'none' : '');
    }
    // 预览
    const pv = previewOf(vm, v);
    const pk = pv ? pv.pid + ':' + pv.slots.join(',') + '/' + pv.forms.join(',') : '';
    if (pk !== pvK) {
      pvK = pk;
      if (layer) layer.preview(pv);
      labels.forEach((lb, i) => setAttr(lb, 'data-pv', pv && pv.slots.includes(i) ? pv.pid : null));
      for (const [k, line] of [...gEdges.childNodes].entries()) setAttr(line, 'data-pv', pv && pv.forms.includes(geo.edges[k].shape) ? '' : null);
    }
    // 面板
    setText(pTitle, v.name);
    // 归途星图（永久盘）：进度写"段"；经纬盘：本回合指定的图形亮、其余压暗；潮位盘：标题后注明本回合潮汐
    setText(pProg, v.permanent ? `归途 ${v.segs} / ${v.segMax}` : `${TERM.form} ${Math.min(v.formed, v.comboAt)} / ${v.comboAt}`);
    const rows = pList.childNodes;
    v.shapes.forEach((sh, i) => {
      if (!rows[i]) return;
      setAttr(rows[i], 'data-now', sh.formedThisTurn ? '' : null);
      setAttr(rows[i], 'data-only', v.only != null && sh.only ? '' : null);
      setAttr(rows[i], 'data-off', v.only != null && !sh.only ? '' : null);
      setAttr(rows[i], 'data-done', sh.done ? '' : null);
    });
    const cv = ctx.rules.comboView(vm.state, vm.local);
    // 按钮下一句话（局内查看岗 2026-11-21）：先说"还差什么 / 现在该做什么"，再给具体伤害数；面板 280 宽、15px 一行约 16 字，不写长句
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
      // 归途星径：伤害预告和当前按钮状态各占一行。
      if (cv.note && cv.unlocked && !cv.used) sub = `${cv.note}\n${sub}`;
      else if (cv.dmgFull != null && !cv.unlocked) sub = `第 ${cv.need} 段解锁 · 伤害 ${cv.dmg}\n四段全亮 · 伤害 ${cv.dmgFull}`;
    }
    // v1.8：配色条（两人各点了几颗）、现在会放出的招式和效果、"再由谁多点 1 颗就换招"、攒着时剩余回合
    if (cv && cv.kind) {
      const nm = (pid) => (vm.state.players[pid] && vm.state.players[pid].name) || pid;
      for (const q of ['p1', 'p2']) {
        const n = (cv.tally && cv.tally[q]) || 0;
        setText(kName[q], nm(q));
        put(kPips[q], 'n', n, () => { kPips[q].innerHTML = '<i></i>'.repeat(Math.min(n, 6)) + (n > 6 ? `<em>+${n - 6}</em>` : '') + (n ? '' : '<em>0</em>'); });   // 星点 = 识别色小圆（CSS），超过 6 颗写 +N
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
    setText(pBtn, label);
    setText(pSub, sub);
    setAttr(pBtn, 'aria-disabled', mode === 'ready' || mode === 'on' || mode === 'partner' ? null : 'true');
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function play(ev, vm) {
    recipeDirty = true;  // applyEvent 原地改呈现状态。指针移动触发的 update 则复用上次计算。
    if (ev.type === 'battleStart' && recipe) recipe.reset();
    if (!mounted || !vm || vm.speed === 0) return;
    const k = 1 / (vm.speed || 1);
    switch (ev.type) {
      case EV_EXTRA.CONST_OPEN:
        if (layer) layer.burst(cols.gold);
        if (panel.animate) panel.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 400 * k, easing: 'ease-out' });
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
        if (gs && geo) { try { gs.light({ x: geo.center.x, y: geo.center.y, color: gs.colors.slash || gs.colors.hit, k: 1.2, r: 320, dur: 500 }); } catch (e) { /* 点光可选 */ } }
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
        return sleep(160 * k);
    }
  }
  function floatText(a, b, k) {
    if (!geo) return;
    const t = el('div', 'ts-const-float', world);
    t.textContent = a;
    if (b) { const s = el('small', '', t); s.textContent = b; }
    t.style.left = geo.center.x + 'px'; t.style.top = (geo.center.y + RING_R * 0.78) + 'px';   // 盘心下方（上方是意图牌）
    const fin = () => t.remove();
    if (t.animate) {
      const an = t.animate([{ opacity: 0, transform: 'translate(-50%, 6px)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.2 }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.75 }, { opacity: 0, transform: 'translate(-50%, -6px)' }], { duration: 1400 * k, easing: 'ease-out' });
      an.finished.then(fin, fin);
    } else setTimeout(fin, 1400 * k);
  }

  function destroy() {
    mounted = false;
    if (typeof offLunge === 'function') offLunge();
    if (layer) layer.destroy();
    layer = null;
    if (world) world.remove();
    if (recipe && recipe.destroy) recipe.destroy();
    if (panel) panel.remove();
  }

  return {
    mount, update, play, destroy, stats,
    /** 测试用：当前星位几何与预览。 */
    debug() { return { geo, view, pv: pvK, layer: layer ? layer.stats() : null }; },
  };
}
