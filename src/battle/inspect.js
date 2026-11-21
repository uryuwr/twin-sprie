/* 触屏预留：悬停信息的统一入口（UI 动效统一 v1 落地 2026-11-21；规范 §9 第 1 条）
 * 规则：不允许只靠悬停才能拿到的信息。每个"悬停出说明"的元素都经 bindInspect 绑定：
 *   鼠标（pointerType = mouse，或测试 / 桩里没给）：pointerenter 显示、pointerleave 收起（同原来）；
 *   触屏 / 笔：按住 t4（400ms）= 显示并钉住；再按别处收起。
 * 代码里要"主动查看某样东西"时调 inspect({ kind, ref })，由登记过的模块负责显示（stage：'intent'；hud：'status'…）。
 * 只用 Pointer Events，不新增 mouse* 监听；不起循环，长按只挂一个一次性计时器。 */
import { MO } from './shared.js';

const inspectors = new Map();
/** 模块登记"怎么显示这一类东西"：fn(target) → 返回收起函数（可选）。 */
export function registerInspector(kind, fn) { inspectors.set(kind, fn); return () => { if (inspectors.get(kind) === fn) inspectors.delete(kind); }; }
/** 统一查看入口：悬停、长按、代码调用都走这里。target = { kind: 'intent' | 'status' | 'card' | …, ref, key? }。 */
export function inspect(target) {
  const fn = target && inspectors.get(target.kind);
  return fn ? fn(target) : null;
}

/* 定位（新手教学 2026-11-21）：教学气泡要"指着"某样东西，不管它是 DOM 还是统一渲染世界层（GPU）画的。
 * 模块登记"这一类东西在设计坐标里的矩形"：registerLocator(kind, fn)，fn(target) → {x, y, w, h}（1600×900 设计坐标）或 null（当前不可见）。
 * kind 与 inspect 的同名（'intent' / 'actor' / 'marks' / 'trap' / 'card' / 'reveal' …，对齐契约 TEST_ATTR 的 data-ts 名）；
 * '*' = 兜底定位器（教学视图登记"按 data-ts / data-ref 查 DOM"）。世界层元素迁到 GPU、DOM 撤掉后，由画它的模块登记同名定位器即可。 */
const locators = new Map();
export function registerLocator(kind, fn) { locators.set(kind, fn); return () => { if (locators.get(kind) === fn) locators.delete(kind); }; }
export function hasLocator(kind) { return locators.has(kind); }
/** 统一定位入口：target = { kind, ref?, key?, sel? } → 设计坐标矩形或 null。专属定位器优先，没有或返回 null 再问兜底。 */
export function locate(target) {
  if (!target) return null;
  const tryFn = (fn) => { try { const r = fn(target); return r && Number.isFinite(r.x) && Number.isFinite(r.y) && r.w >= 0 && r.h >= 0 ? r : null; } catch (e) { return null; } };
  const own = locators.get(target.kind);
  const r = own ? tryFn(own) : null;
  if (r) return r;
  const any = locators.get('*');
  return any && any !== own ? tryFn(any) : null;
}

const pinned = new Set();
const boundDocs = new WeakSet();
function bindDoc(doc) {
  if (!doc || boundDocs.has(doc) || typeof doc.addEventListener !== 'function') return;
  boundDocs.add(doc);
  doc.addEventListener('pointerdown', (e) => {
    for (const p of Array.from(pinned)) if (!p.el.contains(e.target)) { pinned.delete(p); p.hide(); }
  }, true);
}
const touchy = (e) => !!e && (e.pointerType === 'touch' || e.pointerType === 'pen');

/** 绑定一个可查看的元素：show() / hide() 由调用方给（原来 pointerenter / pointerleave 里做的事）。返回解绑函数。 */
export function bindInspect(el, show, hide) {
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  const rec = { el, hide }, doc = el.ownerDocument;
  let lp = 0;
  const enter = (e) => { if (!touchy(e)) show(); };
  const leave = (e) => { if (!touchy(e) && !pinned.has(rec)) hide(); };
  const down = (e) => {
    if (!touchy(e)) return;
    bindDoc(doc);
    clearTimeout(lp);
    lp = setTimeout(() => { lp = 0; pinned.add(rec); show(); }, MO.t4);
  };
  const cancel = () => { if (lp) { clearTimeout(lp); lp = 0; } };
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointerleave', leave);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  return () => {
    cancel(); pinned.delete(rec);
    el.removeEventListener('pointerenter', enter); el.removeEventListener('pointerleave', leave);
    el.removeEventListener('pointerdown', down); el.removeEventListener('pointerup', cancel); el.removeEventListener('pointercancel', cancel);
  };
}

/* 长按 = 右键（零碎交互岗 2026-11-21；规范 §9 第 2 条"R 重播 / 右键详情 = 长按卡牌"）。
 * 鼠标：右键（contextmenu）照旧触发；触屏 / 笔：按住 t4（400ms）不动 = 触发，手指移动超过 10px（拖牌）就作废。
 * 触发后吞掉随后的那次 click 和浏览器自己的长按菜单（Android 长按也会发 contextmenu），免得"长按看详情"又被当成点了一下。
 * fire(e) 由调用方给（通常是 inspect({kind, ref})）；返回解绑函数。只挂一个一次性计时器，不起循环。 */
const LP_MOVE = 10;
export function bindLongPress(el, fire) {
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  let lp = 0, x0 = 0, y0 = 0, firedAt = -1e9;
  const now = () => (globalThis.performance && performance.now ? performance.now() : Date.now());
  const cancel = () => { if (lp) { clearTimeout(lp); lp = 0; } };
  const menu = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();          // 右键牌 ≠ "右键空白 = 取消"
    if (now() - firedAt < 800) return;                         // 触屏长按已经触发过（浏览器又补发了 contextmenu）
    fire(e);
  };
  const down = (e) => {
    if (!touchy(e)) return;
    cancel();
    x0 = e.clientX || 0; y0 = e.clientY || 0;
    lp = setTimeout(() => { lp = 0; firedAt = now(); fire(e); }, MO.t4);
  };
  const move = (e) => { if (lp && touchy(e) && Math.hypot((e.clientX || 0) - x0, (e.clientY || 0) - y0) > LP_MOVE) cancel(); };
  const click = (e) => { if (now() - firedAt < 800) { if (e.preventDefault) e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); } };
  el.addEventListener('contextmenu', menu);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('click', click, true);
  return () => {
    cancel();
    el.removeEventListener('contextmenu', menu); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', cancel); el.removeEventListener('pointercancel', cancel); el.removeEventListener('click', click, true);
  };
}
