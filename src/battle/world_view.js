/* 世界层（GPU）在战斗这边的接线（世界层迁 GPU，图形程序 2026-11-21）：
 *   - worldOf()：全局舞台的世界层 UI（src/render/world_ui.js）；没有舞台 / 已释放时 null。画不画看 world.active()（画质 low / 无 WebGL / 上下文丢失 → 回退 DOM 版）。
 *   - 图标：世界层图集的图标键 'u:<键>'（src/ui/icons.js，v2 线描）/ 'h:<键>'（hud/icons.js 旧路径，缺键时回退）/ 'g:trap'（伏星纹章）；
 *     状态键 / 意图主类 → 图集键 + 颜色令牌（颜色与 DOM 版 hud.css 的 :where(.ts-hud-ic-*) 同一张表）。
 *   - 指针：世界层元素没有可点的 DOM，命中测试由渲染器（world.hitTest）给；createWorldPointer 在 #ts-stage 上统一接指针，
 *     按命中的类型交给登记过的处理者（stage：意图牌 / 伏星位；hud：状态小标 / 被动），悬停 / 点按 / 长按（触屏，t4）都走这里。
 *     判"被盖住"：指针下最上层的 DOM 是界面层（#ts-ui）或别的可点元素（唤醒钮、转轮…）时，不算命中世界层（与 DOM 版的层叠一致）。
 * 本文件只在浏览器里起作用；node 单测里 worldOf() 为 null，模块照常走 DOM 版。
 */
import { inner, ICONS } from '../ui/icons.js';
import { ICON_PATHS, ICON_OL } from './hud/icons.js';
import { TRAP_GLYPH } from './stage/shapes.js';
import { partsFromSvg, partsFromHud } from '../render/glyph_atlas.js';
import { MO } from './shared.js';

/** 全局舞台的世界层 UI（可能还没 active）。 */
export function worldOf() {
  const g = globalThis.__tsStage;
  return g && !g.disposed && g.ok && g.world ? g.world : null;
}

/* ───────── 图标 ───────── */
/** 图标默认色（= hud.css 的 :where(.ts-hud-ic-<键>) 表；没有的跟宿主文字色）。 */
export const ICON_COL = Object.freeze({
  attack: '--danger', defend: '--block', block: '--block', guard: '--block', plating: '--block',
  buff: '--buff', str: '--buff', ready: '--buff', debuff: '--debuff', weak: '--debuff', weakNext: '--debuff', vuln: '--debuff', clog: '--debuff',
  special: '--gold-bright', mark: '--gold-bright', energy: '--energy', none: '--text-on-indigo-dim', unknown: '--text-on-indigo-dim',
  burn: '--danger', fixedAim: '--danger', taunt: '--buff', thorns: '--buff', ammo: '--gold-bright', transfer: '--gold-bright',
  frostWound: '--ice-light', frozen: '--ice-light', armor: '--ice-light', rinUnseal: '--ice-light', iceCrack: '--buff', edge: '--gold-bright', detBoost: '--gold-bright', pickDiscard: '--gold-bright',   // 凛的冰系：亮线（--ice-light）+ 深描边（ICON_OL：--ice-deep）
  suppressed: '--gold-bright', ward: '--block', dazed: '--debuff', rage: '--danger', intercept: '--buff', constHalf: '--gold-bright', constBoard: '--gold-bright', bothHit: '--danger',
  balance: '--buff', lonely: '--buff', high: '--buff', highWind: '--buff', grounded: '--gold-bright', featherFall: '--gold-bright',
  sporePod: '--debuff', sporeOcc: '--debuff',
  soul: '--text-on-indigo-dim', lock: '--text-on-indigo-dim', reveal: '--text-on-indigo-dim', hand: '--text-on-indigo-dim', draw: '--text-on-indigo-dim', discard: '--text-on-indigo-dim', exhaust: '--text-on-indigo-dim',
});
/** 带深色硬描边的图标键 → 描边色令牌（= hud.css 的 --hud-ic-ol 表；世界层用 glyph_atlas 的 ico 风格画）。 */
export { ICON_OL };
/** 意图主类 → v2 图标键。 */
const INTENT_ICON = Object.freeze({ attack: 'i-attack', defend: 'i-defend', buff: 'i-buff', debuff: 'i-debuff', special: 'i-special', none: 'i-unknown' });

/** 状态 / 附带效果键 → 图集键（v2 有就用 v2，否则 hud 旧路径，再没有用通用圆点）。 */
export function statusIconKey(key) {
  if (ICONS[key] && ICONS[key].g !== 'relic' && ICONS[key].g !== 'supply' && ICONS[key].g !== 'node') return 'u:' + key;
  if (ICON_PATHS[key]) return 'h:' + key;
  return 'h:unknown';
}
/** 意图图标：多段攻击用"多段"图标（v2 有），其余按主类。 */
export function intentIconKey(kind, hits) {
  if (kind === 'attack' && (hits | 0) >= 2 && ICONS['i-multi']) return 'u:i-multi';
  const k = INTENT_ICON[kind];
  return k && ICONS[k] ? 'u:' + k : statusIconKey(kind || 'none');
}
/** 图集取路径：键 → 部件表（部件表的 vb = 视框边长）。 */
const partsCache = new Map();
export function iconParts(k) {
  if (partsCache.has(k)) return partsCache.get(k);
  let p = null;
  if (k === 'g:trap') { p = [{ d: TRAP_GLYPH, fill: true }]; p.vb = 20; }
  else if (k.indexOf('u:') === 0) { const key = k.slice(2); p = ICONS[key] ? partsFromSvg(inner(key)) : null; }
  else if (k.indexOf('h:') === 0) p = partsFromHud(ICON_PATHS[k.slice(2)] || ICON_PATHS.unknown);
  if (p && !p.length) p = null;
  partsCache.set(k, p);
  return p;
}
/** hud 旧路径的线宽（24 网格 1.7）；v2 图标按显示尺寸走光学线宽（0 = 自动）。 */
export const iconLw = (k) => (k.indexOf('h:') === 0 ? 1.7 : 0);

/** cubic-bezier(...) 串 → 缓动函数（世界层的跳字 / 浮签与 DOM 版同一条缓动）。 */
export function easeOf(str) {
  const m = /cubic-bezier\(([^)]+)\)/.exec(String(str || ''));
  const p = m ? m[1].split(',').map(Number) : [0.16, 0.84, 0.3, 1];
  const cx = 3 * p[0], bx = 3 * (p[2] - p[0]) - cx, ax = 1 - cx - bx, cy = 3 * p[1], by = 3 * (p[3] - p[1]) - cy, ay = 1 - cy - by;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 18; i++) { const v = ((ax * t + bx) * t + cx) * t; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return ((ay * t + by) * t + cy) * t;
  };
}

/** 世界层第一次接上时：给图集装图标路径（只装一次）。 */
const wired = new WeakSet();
export function wireWorld(w) {
  if (!w || wired.has(w)) return w;
  wired.add(w);
  w.setIcons(iconParts);
  return w;
}

/* ───────── 指针：渲染器命中测试 → 登记的处理者 ───────── */
const handlers = new Map();   // type → { enter(t, e), leave(t), click(t, e), context(t, e) }
/** 模块登记"某类世界层元素被悬停 / 点按时做什么"。返回解绑函数。 */
export function registerWorldHandler(type, h) { handlers.set(type, h); return () => { if (handlers.get(type) === h) handlers.delete(type); }; }

const touchy = (e) => !!e && (e.pointerType === 'touch' || e.pointerType === 'pen');
const same = (a, b) => (!a && !b) || (!!a && !!b && a.type === b.type && a.ref === b.ref && a.key === b.key);

/**
 * 在舞台元素上统一接指针（只在 world.active() 时起作用；DOM 版照旧由各元素自己的监听处理）。
 * o = { stageEl, uiEl, worldEl, toDesign(clientX, clientY) → {x, y}, onUnitHover(ref|null), unitRef(e) → ref|null, report }
 * 返回 { hit(e) → 世界层命中或 null, current(), destroy() }。
 */
export function createWorldPointer(o) {
  const el = o.stageEl;
  if (!el || typeof el.addEventListener !== 'function') return { hit: () => null, current: () => null, destroy() {} };
  let cur = null, pinned = null, lp = 0, last = null;
  const occluded = (t) => {
    if (!t || t === el || t === o.worldEl) return false;
    if (o.uiEl && o.uiEl.contains(t)) return true;
    if (t.closest && t.closest('[data-hit]')) return false;            // 单位命中区：世界层元素压在它上面（DOM 版里意图牌 / 伏星位在 L3 之上）
    if (t.closest && t.closest('.ts-gstage')) return false;
    return !!(t.closest && t.closest('button, [data-ts="ammo"], [data-ts="revive"]'));
  };
  function hit(e) {
    const w = worldOf();
    if (!w || !w.active() || occluded(e.target)) return null;
    const p = o.toDesign(e.clientX, e.clientY);
    return p ? w.hitTest(p.x, p.y) : null;
  }
  function call(t, fn, a, b) { const h = t && handlers.get(t.type); if (h && h[fn]) { try { h[fn](a, b); } catch (err) { if (o.report) o.report(err); } } }
  function setCur(t, e) {
    if (same(t, cur)) return;
    if (cur && !same(cur, pinned)) call(cur, 'leave', cur);
    cur = t;
    if (t) call(t, 'enter', t, e);
  }
  const onMove = (e) => {
    const w = worldOf();
    if (!w || !w.active()) { if (cur) setCur(null); return; }
    last = e;
    const t = hit(e);
    if (!touchy(e)) setCur(t, e);
    if (o.onUnitHover) o.onUnitHover(t ? (t.type === 'trap' ? t.ref : null) : (o.uiEl && o.uiEl.contains(e.target)) ? null : o.unitRef(e), true);
  };
  const onLeave = (e) => { if (!touchy(e)) setCur(null); if (o.onUnitHover) o.onUnitHover(null, true); };
  const onDown = (e) => {
    const t = hit(e);
    if (pinned && !same(t, pinned)) { const p = pinned; pinned = null; call(p, 'leave', p); }
    if (!touchy(e) || !t) return;
    clearTimeout(lp);
    lp = setTimeout(() => { lp = 0; pinned = t; call(t, 'enter', t, e); }, MO.t4);   // 触屏长按 t4 = 悬停（规范 §9）
  };
  const cancel = () => { if (lp) { clearTimeout(lp); lp = 0; } };
  const onClick = (e) => { const t = hit(e); if (!t) return; e.__wuiHit = t; call(t, 'click', t, e); };
  const onCtx = (e) => { const t = hit(e); if (!t) return; e.__wuiHit = t; call(t, 'context', t, e); };
  el.addEventListener('pointermove', onMove, { passive: true });
  el.addEventListener('pointerleave', onLeave, { passive: true });
  el.addEventListener('pointerdown', onDown, true);
  el.addEventListener('pointerup', cancel, true);
  el.addEventListener('pointercancel', cancel, true);
  el.addEventListener('click', onClick, true);
  el.addEventListener('contextmenu', onCtx, true);
  return {
    hit,
    current: () => cur,
    /** 世界层几何变了（站位 / 名单 / 意图收起）：按上一次指针位置重新判一次悬停。 */
    recheck() { if (last && !touchy(last)) { const t = hit(last); setCur(t, last); } },
    /** 世界层关了（回退 DOM）：收起悬停。 */
    reset() { if (cur) setCur(null); pinned = null; cancel(); },
    destroy() {
      cancel(); if (cur) setCur(null);
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerdown', onDown, true); el.removeEventListener('pointerup', cancel, true); el.removeEventListener('pointercancel', cancel, true);
      el.removeEventListener('click', onClick, true); el.removeEventListener('contextmenu', onCtx, true);
    },
  };
}
