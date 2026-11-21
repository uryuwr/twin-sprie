/* hud · DOM 小工具
 * 1. h / sv：建 HTML / SVG 元素。只在 mount、整块重建（数据变了）、用户操作时调用，不在 update 的常规路径里建。
 * 2. place：把元素钉到设计坐标矩形（mount 时一次性写；坐标来源一律 layout.js）。
 * 3. makeWriter：带缓存的写入。每个元素自己记着上次写进去的值（挂在元素上，等于"每个写入点一个唯一键"，UI设计/坑.md #52），
 *    值不变就不碰 DOM；每真写一次 stats.writes + 1（契约 §8：静止 2 秒不增长）。数字先比数值再拼字符串，没变就不分配。
 */
export const SVGNS = 'http://www.w3.org/2000/svg';

/** 建 HTML 元素：类名、父节点、文字都可省。 */
export function h(doc, tag, cls, parent, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  if (parent) parent.appendChild(el);
  return el;
}

/** 建 SVG 元素：attrs 是 {名: 值}（颜色不写在属性里，属性里 var() 无效，UI设计/坑.md #62；颜色走 class）。 */
export function sv(doc, tag, attrs, parent) {
  const el = doc.createElementNS(SVGNS, tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(el);
  return el;
}

/** 钉到设计坐标矩形（left / top / width / height，px）。 */
export function place(el, r) {
  const st = el.style;
  st.left = r.x + 'px';
  st.top = r.y + 'px';
  if (r.w != null) st.width = r.w + 'px';
  if (r.h != null) st.height = r.h + 'px';
}

/** 不拿焦点：按钮 mousedown 时 preventDefault（UI设计/坑.md #35；键盘只由控制器在 window 捕获阶段监听）。 */
export function noFocus(e) {
  const t = e && e.target;
  if (t && typeof t.closest === 'function' && t.closest('button')) e.preventDefault();
}

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** 带缓存的写入器。所有方法返回"这次真写了没有"。 */
export function makeWriter(stats) {
  return {
    text(el, v) {
      const t = v == null ? '' : '' + v;
      if (el._wt === t) return false;
      el._wt = t; el.textContent = t; stats.writes++;
      return true;
    },
    /** 只给 core 生成的富文本（带 <b> 的说明）用。 */
    html(el, v) {
      const t = v == null ? '' : '' + v;
      if (el._wh === t) return false;
      el._wh = t; el.innerHTML = t; stats.writes++;
      return true;
    },
    /** v 为 null / undefined / false 时移除属性；true 时写空串。 */
    attr(el, name, v) {
      const c = el._wa || (el._wa = Object.create(null));
      const t = v == null || v === false ? null : v === true ? '' : '' + v;
      if (c[name] === t) return false;
      c[name] = t;
      if (t === null) el.removeAttribute(name); else el.setAttribute(name, t);
      stats.writes++;
      return true;
    },
    cls(el, name, on) {
      const c = el._wc || (el._wc = Object.create(null));
      const b = !!on;
      if (c[name] === b) return false;
      c[name] = b; el.classList.toggle(name, b); stats.writes++;
      return true;
    },
    /** 显隐：display none / ''（CSS 里给的 display 生效）。 */
    show(el, on) {
      const b = !!on;
      if (el._ws === b) return false;
      el._ws = b; el.style.display = b ? '' : 'none'; stats.writes++;
      return true;
    },
    /** 任意样式（含自定义属性 --x）；值按字符串比较。 */
    style(el, prop, v) {
      const c = el._wy || (el._wy = Object.create(null));
      const t = '' + v;
      if (c[prop] === t) return false;
      c[prop] = t; el.style.setProperty(prop, t); stats.writes++;
      return true;
    },
    /** 数值像素样式（left / top / width / height），先比数值。 */
    px(el, prop, n) {
      const c = el._wp || (el._wp = Object.create(null));
      const v = r1(n);
      if (c[prop] === v) return false;
      c[prop] = v; el.style.setProperty(prop, v + 'px'); stats.writes++;
      return true;
    },
    /** 定位：transform translate（设计坐标）。 */
    xy(el, x, y) {
      const a = r1(x), b = r1(y);
      if (el._wx === a && el._wyy === b) return false;
      el._wx = a; el._wyy = b;
      el.style.setProperty('transform', 'translate(' + a + 'px,' + b + 'px)'); stats.writes++;
      return true;
    },
    /** 条形填充：transform scaleX（0..1，配 transform-origin 左）。 */
    sx(el, f) {
      const v = r3(f);
      if (el._wf === v) return false;
      el._wf = v; el.style.setProperty('transform', 'scaleX(' + v + ')'); stats.writes++;
      return true;
    },
    /** 条上的一段：从 x 起、宽 w（都是 0..1，相对条宽）；translateX 的百分比相对元素自身宽 = 条宽。 */
    seg(el, x, w) {
      const a = r3(x), b = r3(w);
      if (el._wgx === a && el._wgw === b) return false;
      el._wgx = a; el._wgw = b;
      el.style.setProperty('transform', 'translateX(' + Math.round(a * 1000) / 10 + '%) scaleX(' + b + ')'); stats.writes++;
      return true;
    },
    /** 元素被整块重建时，丢掉它身上的缓存（UI设计/坑.md #39：重建要清缓存，否则"值没变就不写"跳过首次写入）。 */
    forget(el) {
      el._wt = el._wh = el._wa = el._wc = el._ws = el._wy = el._wp = undefined;
      el._wx = el._wyy = el._wf = el._wgx = el._wgw = undefined;
    },
  };
}

/** 屏幕矩形 → 设计坐标矩形（有 toDesign 服务就换算；没有就按 1:1）。只在悬停 / 点击时调用，不在热路径。 */
export function rectToDesign(el, toDesign) {
  const b = el.getBoundingClientRect();
  if (typeof toDesign !== 'function') return { x: b.left, y: b.top, w: b.width, h: b.height };
  const a = toDesign(b.left, b.top), c = toDesign(b.right, b.bottom);
  return { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y };
}
