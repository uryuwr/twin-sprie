/* 啾比气泡：新手提示的唯一显示组件（战斗 #ts-ui 与局内 #rn-stage 共用；新手教学岗 2026-11-21）。
 * 一层 .tu-layer（absolute inset 0，pointer-events: none）里放：指向高亮环 .tu-ring + 气泡 .tu-bub（啾比头像 + 一句话 + 关闭钮）。
 * - 不打断：整层不吃指针，只有关闭钮吃（命中区 64）；气泡摆在目标旁边、不压目标（先上、再下、再右、再左，放得下就放）。
 * - 坐标：宿主是 1600×900 设计坐标的舞台；目标矩形由调用方给（inspect.locate / A.rectOf，已是设计坐标）。
 * - 动效：出现时一次性 WAAPI（气泡淡入上浮、头像晃一下、高亮环收一下），不写 fill；减少动态时不播。没有 rAF、没有常驻计时器
 *   （自动收起只挂一个一次性 setTimeout，收起即清）。
 * - 只在值变化时写 DOM（位置、文字、显隐各自缓存；坑 #52 的写入计数在 stats.writes）。 */
import { MO, EASE4 } from '../battle/shared.js';
import { avoidPick } from '../ui/avoid.js';

const W = 1600, H = 900, PAD = 16, GAP = 14, TOP = 56;
export const CHUBI_S = new URL('../../assets/ui/tutorial/chubi_s.webp', import.meta.url).href;
export const CHUBI_L = new URL('../../assets/ui/tutorial/chubi_l.webp', import.meta.url).href;

/** 摆放：返回气泡左上角 {x, y, side}。纯函数（node 单测）。r = 目标矩形，w / h = 气泡尺寸；
 *  order = 先试哪一侧（缺省 上 → 下 → 右 → 左；战场上的敌人先试左边，免得压住头顶的意图牌）；
 *  avoid = 保护区（首领战的星位盘 + 首领 + 意图牌，合体技引导 v2 · Q3）：气泡不进，四面都碰就贴着保护区外侧摆，箭头照样指向目标。 */
export function placeBubble(r, w, h, area, order, avoid) {
  const A = area || { x0: PAD, y0: TOP, x1: W - PAD, y1: H - PAD };
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const clampX = (x) => Math.max(A.x0, Math.min(A.x1 - w, x));
  const clampY = (y) => Math.max(A.y0, Math.min(A.y1 - h, y));
  const cand = [
    { side: 'top', x: clampX(cx - w / 2), y: r.y - GAP - h, ok: r.y - GAP - h >= A.y0 },
    { side: 'bottom', x: clampX(cx - w / 2), y: Math.max(A.y0, r.y + r.h + GAP), ok: Math.max(A.y0, r.y + r.h + GAP) + h <= A.y1 },
    { side: 'right', x: r.x + r.w + GAP, y: clampY(cy - h / 2), ok: r.x + r.w + GAP + w <= A.x1 },
    { side: 'left', x: r.x - GAP - w, y: clampY(cy - h / 2), ok: r.x - GAP - w >= A.x0 },
  ];
  if (order) cand.sort((a, b) => order.indexOf(a.side) - order.indexOf(b.side));
  const av = avoidPick(cand, w, h, avoid, A, r, GAP);
  if (av) return { x: Math.round(av.x), y: Math.round(av.y), side: av.side };
  const c = cand.find((k) => k.ok) || { side: 'top', x: clampX(cx - w / 2), y: clampY(r.y - GAP - h) };
  return { x: Math.round(c.x), y: Math.round(c.y), side: c.side };
}

/**
 * @param {Object} o
 * @param {HTMLElement} o.host     挂载容器（1600×900 设计坐标）
 * @param {Function}  [o.onClose]  点了关闭钮 (id) => void
 * @param {string}    [o.cls]      额外类名（战斗 / 局内微调）
 */
export function createBubble(o) {
  const host = o.host, doc = host.ownerDocument, win = doc.defaultView;
  const stats = { writes: 0, shows: 0 };
  const mk = (tag, cls, parent) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const layer = mk('div', 'tu-layer' + (o.cls ? ' ' + o.cls : ''));
  layer.setAttribute('data-ts', 'tutor');
  // 逐个 createElement（不用 innerHTML：node 的 DOM 桩不解析 HTML，单测要能查到子元素）
  const ring = mk('div', 'tu-ring', layer); ring.hidden = true;
  const bub = mk('div', 'tu-bub', layer); bub.hidden = true; bub.setAttribute('role', 'status'); bub.setAttribute('aria-live', 'polite');
  const av = mk('img', 'tu-av', bub); av.setAttribute('src', CHUBI_S); av.setAttribute('alt', '啾比'); av.setAttribute('draggable', 'false');
  const txt = mk('p', 'tu-t', bub);
  const xb = mk('button', 'tu-x', bub); xb.setAttribute('type', 'button'); xb.setAttribute('data-ts', 'tutorClose'); xb.setAttribute('title', '知道了（关闭这条提示）'); xb.setAttribute('aria-label', '关闭提示');
  mk('span', '', xb).textContent = '×';
  host.appendChild(layer);
  let cur = null, hideT = 0, last = { t: '', bx: NaN, by: NaN, side: '', rx: NaN, ry: NaN, rw: NaN, rh: NaN };
  const reduced = () => { try { return !!(win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };
  xb.addEventListener('pointerdown', (e) => { e.stopPropagation(); }, true);
  xb.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  xb.addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault();
    const id = cur && cur.id;
    hide();
    if (id && typeof o.onClose === 'function') o.onClose(id);
  });

  let order = null, avoid = null;
  function setPos(r) {
    const w = bub.offsetWidth || 360, h = bub.offsetHeight || 80;
    const p = placeBubble(r, w, h, null, order, typeof avoid === 'function' ? avoid() : avoid);
    if (p.x !== last.bx || p.y !== last.by) { bub.style.transform = `translate(${p.x}px,${p.y}px)`; last.bx = p.x; last.by = p.y; stats.writes++; }
    if (p.side !== last.side) { bub.setAttribute('data-side', p.side); last.side = p.side; stats.writes++; }
    // 箭头指向目标中心（相对气泡的位置，夹在气泡边内）
    const ax = Math.max(18, Math.min(w - 18, r.x + r.w / 2 - p.x)), ay = Math.max(18, Math.min(h - 18, r.y + r.h / 2 - p.y));
    bub.style.setProperty('--tu-ax', Math.round(ax) + 'px'); bub.style.setProperty('--tu-ay', Math.round(ay) + 'px');
    const rx = Math.round(r.x - 6), ry = Math.round(r.y - 6), rw = Math.round(r.w + 12), rh = Math.round(r.h + 12);
    if (rx !== last.rx || ry !== last.ry || rw !== last.rw || rh !== last.rh) {
      ring.style.transform = `translate(${rx}px,${ry}px)`; ring.style.width = rw + 'px'; ring.style.height = rh + 'px';
      last.rx = rx; last.ry = ry; last.rw = rw; last.rh = rh; stats.writes++;
    }
  }

  /** 显示一条：spec = { id, text, rect, ms?（自动收起，0 = 不自动收）, ring?（默认 true）, order?（先试哪一侧）, avoid?（保护区数组或返回它的函数） }。 */
  function show(spec) {
    if (!spec || !spec.rect) return;
    order = spec.order || null;
    avoid = spec.avoid || o.avoid || null;
    const same = cur && cur.id === spec.id;
    cur = { id: spec.id, ms: spec.ms };
    if (spec.text !== last.t) { txt.textContent = spec.text; last.t = spec.text; stats.writes++; }
    layer.setAttribute('data-tip', spec.id);
    ring.hidden = spec.ring === false;
    bub.hidden = false;
    setPos(spec.rect);
    clearTimeout(hideT); hideT = 0;
    if (spec.ms) hideT = setTimeout(() => { hideT = 0; const id = cur && cur.id; hide(); if (id && typeof o.onTimeout === 'function') o.onTimeout(id); }, spec.ms);
    if (same) return;
    stats.shows++;
    if (reduced() || typeof bub.animate !== 'function') return;
    bub.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: MO.t3, easing: EASE4.enter });
    av.animate([{ transform: 'rotate(0deg) scale(.7)' }, { transform: 'rotate(-10deg) scale(1.08)', offset: 0.45 }, { transform: 'rotate(6deg) scale(1)', offset: 0.75 }, { transform: 'rotate(0deg) scale(1)' }], { duration: MO.t5, easing: EASE4.enter });
    if (!ring.hidden) ring.animate([{ opacity: 0, transform: ring.style.transform + ' scale(1.12)' }, { opacity: 1, transform: ring.style.transform + ' scale(1)' }], { duration: MO.t4, easing: EASE4.enter });
  }
  /** 目标挪了（手牌重排、意图牌换位）：只改位置。 */
  function move(rect) { if (cur && rect) setPos(rect); }
  function hide() {
    clearTimeout(hideT); hideT = 0;
    if (!cur) return;
    cur = null;
    bub.hidden = true; ring.hidden = true;
    layer.removeAttribute('data-tip');
    stats.writes++;
  }
  function destroy() { hide(); if (layer.parentNode) layer.parentNode.removeChild(layer); }
  return { show, move, hide, destroy, stats, current: () => (cur ? cur.id : null), el: layer };
}
