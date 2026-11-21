/* stage 的小工具：建元素、带缓存的 DOM 写入（值不变不碰 DOM）、WAAPI 包装。
 * 只在本目录内部使用；不放模块级可变状态（每个 createStage 自己建一份 writer）。
 */

export const SVGNS = 'http://www.w3.org/2000/svg';

/** 建 HTML 元素并挂到 parent（parent 可省略）。cls 是完整的 class 字符串。 */
export function hEl(doc, tag, cls, parent) {
  const el = doc.createElement(tag);
  if (cls) el.setAttribute('class', cls);
  if (parent) parent.appendChild(el);
  return el;
}

/** 建 SVG 元素；attrs 的值必须是字面量（SVG 属性里 var() 不生效，颜色一律走 class，UI设计/坑.md #62）。 */
export function sEl(doc, tag, attrs, parent) {
  const el = doc.createElementNS(SVGNS, tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(el);
  return el;
}

/** 保留一位小数（路径、坐标字符串用；避免 0.30000000000000004 这类长串让缓存键抖动）。 */
export const r1 = (n) => Math.round(n * 10) / 10;

/**
 * 带缓存的写入器：每个"元素 × 写入点"一个唯一缓存键（性能工程/坑.md #2），值不变直接返回；
 * 每次真写 stats.writes + 1（契约 §8：静止 2 秒 writes 不增长）。
 * null / undefined 表示"移除"（属性）或"清空"（样式）；初始未写过时等同于 null。
 */
export function makeWriter(stats) {
  const K = '__tsStg';
  const cache = (el) => el[K] || (el[K] = Object.create(null));
  const same = (a, b) => a === b || (a == null && b == null);
  return {
    attr(el, k, v) {
      const c = cache(el), ck = 'a:' + k;
      if (same(c[ck], v)) return false;
      c[ck] = v;
      if (v == null) el.removeAttribute(k); else el.setAttribute(k, String(v));
      stats.writes++;
      return true;
    },
    style(el, k, v) {
      const c = cache(el), ck = 's:' + k;
      if (same(c[ck], v)) return false;
      c[ck] = v;
      if (v == null) el.style.removeProperty(k); else el.style.setProperty(k, String(v));
      stats.writes++;
      return true;
    },
    text(el, v) {
      const c = cache(el);
      if (same(c.t, v)) return false;
      c.t = v;
      el.textContent = v == null ? '' : String(v);
      stats.writes++;
      return true;
    },
    /** 换掉 el 的全部子节点为 child（null = 清空）；child 是调用方缓存的同一个元素时不写。 */
    child(el, child) {
      const c = cache(el);
      if (c.ch === child || (c.ch == null && child == null)) return false;
      c.ch = child;
      if (child) el.replaceChildren(child); else el.replaceChildren();
      stats.writes++;
      return true;
    },
    /** 子节点换成一组缓存元素（意图牌的附带效果图标）；key 是这组的身份。 */
    children(el, key, list) {
      const c = cache(el);
      if (c.ck === key) return false;
      c.ck = key;
      el.replaceChildren(...list);
      stats.writes++;
      return true;
    },
  };
}

/** 播一段 WAAPI 动画；环境没有 animate（node 桩）时返回 null。live：调用方的在播集合（destroy 时统一 cancel）。 */
export function anim(el, kf, o, live) {
  if (!el || typeof el.animate !== 'function') return null;
  const a = el.animate(kf, o);
  if (live) {
    live.add(a);
    const off = () => live.delete(a);
    a.finished.then(off, off);
  }
  return a;
}

const noop = () => {};
/** 动画结束（被 cancel 也算结束）的 Promise；a 为 null 时立即完成。 */
export const fin = (a) => (a ? a.finished.then(noop, noop) : Promise.resolve());
/** 等 ms 毫秒（节拍用；不建循环）。 */
export const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
