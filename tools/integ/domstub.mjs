/* 通用最小 DOM 桩（整合岗）：让 stage / hud / cards / fx 四个真模块 + 控制器在纯 node 里空跑（UI设计/范例.md #14 的做法，不开浏览器）。
 * 不是完整实现，只覆盖这五份代码用到的 API：元素树、属性、style、classList、事件（捕获 → 目标 → 冒泡）、简单选择器、
 * WAAPI animate（finished 按时长 setTimeout resolve）、canvas 2d（全部空操作）、getComputedStyle（从 src/ui/tokens.css 读真令牌）。
 * 写入守卫：setAttribute / style / textContent / innerHTML 里出现 NaN、undefined、Infinity 直接抛错（把"静默写坏"变成测试失败）。 */
import { readFileSync } from 'node:fs';

const BAD = /NaN|undefined|Infinity/;
const HTML_NS = 'http://www.w3.org/1999/xhtml';

function guard(what, v) {
  const s = String(v);
  if (v === undefined || BAD.test(s)) throw new Error('[domstub] 坏值写进 ' + what + '：' + s);
  return s;
}

/** 从 tokens.css 解析 :root 里的全部自定义属性（含模块追加区）。 */
export function readTokens(file) {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out = {};
  const re = /(--[\w-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = re.exec(css))) out[m[1]] = m[2].trim();
  return out;
}

/* ---------- 事件 ---------- */
class Ev {
  constructor(type, init) {
    Object.assign(this, init || {});
    this.type = type;
    this.defaultPrevented = false;
    this._stop = false; this._stopNow = false;
    this.target = null; this.currentTarget = null;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = true; this._stopNow = true; }
}

class Target {
  constructor() { this._ls = new Map(); }
  addEventListener(t, f, opt) {
    const cap = opt === true || !!(opt && opt.capture);
    if (!this._ls.has(t)) this._ls.set(t, []);
    const a = this._ls.get(t);
    if (!a.some((x) => x.f === f && x.cap === cap)) a.push({ f, cap });
  }
  removeEventListener(t, f, opt) {
    const cap = opt === true || !!(opt && opt.capture);
    const a = this._ls.get(t);
    if (a) { const i = a.findIndex((x) => x.f === f && x.cap === cap); if (i >= 0) a.splice(i, 1); }
  }
  _fire(ev, phase) {
    const a = this._ls.get(ev.type);
    if (!a) return;
    ev.currentTarget = this;
    for (const l of a.slice()) {
      if (phase === 'cap' && !l.cap) continue;
      if (phase === 'bub' && l.cap) continue;
      l.f.call(this, ev);
      if (ev._stopNow) return;
    }
  }
  listenerCount(t) { const a = this._ls.get(t); return a ? a.length : 0; }
}

/* ---------- 选择器（只支持 tag / .cls / [a] / [a="v"] 的组合与逗号并列） ---------- */
function parseSel(sel) {
  return sel.split(',').map((s) => {
    s = s.trim();
    const tag = (/^[a-zA-Z][\w-]*/.exec(s) || [null])[0];
    const cls = []; const attrs = [];
    let m;
    const reC = /\.([\w-]+)/g; while ((m = reC.exec(s))) cls.push(m[1]);
    const reA = /\[([\w-]+)(?:="([^"]*)")?\]/g; while ((m = reA.exec(s))) attrs.push([m[1], m[2]]);
    return { tag: tag ? tag.toUpperCase() : null, cls, attrs };
  });
}
function matchOne(el, q) {
  if (!el || !el._attrs) return false;
  if (q.tag && el.tagName !== q.tag) return false;
  if (q.cls.length) { const c = el.classList._get(); for (const k of q.cls) if (!c.includes(k)) return false; }
  for (const [k, v] of q.attrs) { if (!el._attrs.has(k)) return false; if (v !== undefined && el._attrs.get(k) !== v) return false; }
  return true;
}

/* ---------- 动画 ---------- */
class Anim {
  constructor(el, kf, opt) {
    const d = typeof opt === 'number' ? opt : opt && opt.duration;
    if (!(d >= 0) || !Number.isFinite(d)) throw new Error('[domstub] animate 时长无效：' + d);
    if (opt && opt.iterations === Infinity) throw new Error('[domstub] 不许无限动画');
    for (const f of kf) for (const k in f) if (k !== 'easing' && k !== 'composite' && k !== 'offset') guard('keyframe.' + k, f[k]);
    this.el = el; this.playState = 'running'; this.playbackRate = 1; this.onfinish = null; this.oncancel = null;
    const doc = el.ownerDocument;
    doc._anims.add(this);
    let res, rej;
    this.finished = new Promise((a, b) => { res = a; rej = b; });
    this.finished.catch(() => {});   // 浏览器把 finished 标成"已处理"，取消时不报未处理拒绝
    const total = Math.max(0, d + ((opt && opt.delay) || 0)) * doc._timeScale;
    this._t = setTimeout(() => {
      if (this.playState !== 'running' && this.playState !== 'paused') return;
      this.playState = 'finished'; doc._anims.delete(this);
      if (this.onfinish) this.onfinish({});
      res(this);
    }, total);
    this._rej = rej;
  }
  pause() { if (this.playState === 'running') this.playState = 'paused'; }
  play() { if (this.playState === 'paused') this.playState = 'running'; }
  updatePlaybackRate(r) { this.playbackRate = r; }
  finish() { /* 不需要 */ }
  cancel() {
    if (this.playState === 'idle' || this.playState === 'finished') { this.playState = 'idle'; return; }
    this.playState = 'idle'; clearTimeout(this._t); this.el.ownerDocument._anims.delete(this);
    if (this.oncancel) this.oncancel({});
    const e = new Error('AbortError'); e.name = 'AbortError';
    this._rej(e);
  }
}

function ctx2d() {
  const grad = { addColorStop(o, c) { if (!(o >= 0 && o <= 1) || BAD.test(String(c))) throw new Error('[domstub] addColorStop ' + o + ' ' + c); } };
  const store = {};
  return new Proxy(store, {
    get(_, k) {
      if (k in store) return store[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return (...args) => { for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error('[domstub] canvas.' + String(k) + ' 参数非法'); };
    },
    set(_, k, v) { store[k] = v; return true; },
  });
}

function makeStyle() {
  const store = Object.create(null);
  const api = {
    setProperty(k, v) { store[k] = guard('style ' + k, v); },
    removeProperty(k) { delete store[k]; },
    getPropertyValue(k) { return store[k] || ''; },
    _store: store,
  };
  return new Proxy(api, {
    set(_, k, v) { store[k] = v === '' || v === null ? '' : guard('style ' + String(k), v); return true; },
    get(_, k) { return k in api ? api[k] : (store[k] !== undefined ? store[k] : ''); },
  });
}

export class El extends Target {
  constructor(doc, tag, ns) {
    super();
    this.ownerDocument = doc;
    this.tagName = String(tag).toUpperCase();
    this.localName = String(tag);
    this.namespaceURI = ns || HTML_NS;
    this.children = [];
    this.parentNode = null;
    this._attrs = new Map();
    this.style = makeStyle();
    this._text = ''; this._html = '';
    this.width = 0; this.height = 0;
    this.type = ''; this.value = ''; this.checked = false; this.title = '';
    const self = this;
    this.classList = {
      _get() { return (self._attrs.get('class') || '').split(/\s+/).filter(Boolean); },
      _set(a) { self._attrs.set('class', a.join(' ')); },
      add(...n) { const a = this._get(); for (const x of n) if (!a.includes(x)) a.push(x); this._set(a); },
      remove(...n) { this._set(this._get().filter((x) => !n.includes(x))); },
      contains(n) { return this._get().includes(n); },
      toggle(n, force) { const on = force === undefined ? !this.contains(n) : !!force; if (on) this.add(n); else this.remove(n); return on; },
    };
    doc._created++;
  }
  get id() { return this._attrs.get('id') || ''; }
  set id(v) { this._attrs.set('id', guard('id', v)); }
  get className() { return this._attrs.get('class') || ''; }
  set className(v) { this._attrs.set('class', guard('className', v)); }
  setAttribute(k, v) { this._attrs.set(k, guard('attr ' + k, v)); this.ownerDocument._writes++; }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  hasAttribute(k) { return this._attrs.has(k); }
  removeAttribute(k) { this._attrs.delete(k); }
  toggleAttribute(k, f) { const on = f === undefined ? !this._attrs.has(k) : !!f; if (on) this._attrs.set(k, ''); else this._attrs.delete(k); return on; }
  _rm(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; }
  appendChild(c) { if (c.parentNode) c.parentNode._rm(c); c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode._rm(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    c.parentNode = this;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    return c;
  }
  removeChild(c) { this._rm(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  prepend(...cs) { for (let i = cs.length - 1; i >= 0; i--) this.insertBefore(cs[i], this.children[0] || null); }
  remove() { if (this.parentNode) this.parentNode._rm(this); }
  replaceChildren(...cs) { for (const c of this.children.slice()) this._rm(c); for (const c of cs) this.appendChild(c); }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get firstElementChild() { return this.firstChild; }
  get childNodes() { return this.children; }
  get parentElement() { return this.parentNode instanceof El ? this.parentNode : null; }
  get nextSibling() { const p = this.parentNode; if (!p) return null; const i = p.children.indexOf(this); return p.children[i + 1] || null; }
  get isConnected() { for (let e = this; e; e = e.parentNode) if (e === this.ownerDocument.documentElement) return true; return false; }
  contains(o) { for (let e = o; e; e = e.parentNode) if (e === this) return true; return false; }
  set textContent(v) { for (const c of this.children.slice()) this._rm(c); this._text = guard('textContent', v); this._html = ''; this.ownerDocument._writes++; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { for (const c of this.children.slice()) this._rm(c); this._html = guard('innerHTML', v); this._text = String(v).replace(/<[^>]+>/g, ''); this.ownerDocument._writes++; }
  get innerHTML() { return this._html; }
  closest(sel) { const qs = parseSel(sel); for (let e = this; e && e._attrs; e = e.parentNode) if (qs.some((q) => matchOne(e, q))) return e; return null; }
  matches(sel) { return parseSel(sel).some((q) => matchOne(this, q)); }
  querySelectorAll(sel) {
    const qs = parseSel(sel), out = [];
    const walk = (e) => { for (const c of e.children) { if (qs.some((q) => matchOne(c, q))) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getBoundingClientRect() {
    if (this.id === 'app') { const w = this.ownerDocument.defaultView; return { left: 0, top: 0, width: w.innerWidth, height: w.innerHeight, right: w.innerWidth, bottom: w.innerHeight, x: 0, y: 0 }; }
    const n = (k, d) => { const v = parseFloat(this.style._store[k]); return Number.isFinite(v) ? v : d; };
    const left = n('left', 0), top = n('top', 0), width = n('width', this.tagName === 'CANVAS' ? 1600 : 100), height = n('height', this.tagName === 'CANVAS' ? 900 : 30);
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
  }
  get offsetWidth() { return this.getBoundingClientRect().width; }
  get offsetHeight() { return this.getBoundingClientRect().height; }
  animate(kf, opt) { return new Anim(this, kf, opt); }
  cloneNode(deep) {
    const c = new El(this.ownerDocument, this.localName, this.namespaceURI);
    for (const [k, v] of this._attrs) c._attrs.set(k, v);
    for (const k in this.style._store) c.style._store[k] = this.style._store[k];
    c._text = this._text; c._html = this._html;
    if (deep) for (const ch of this.children) c.appendChild(ch.cloneNode(true));
    return c;
  }
  getAnimations() { return [...this.ownerDocument._anims].filter((a) => a.el === this); }
  getContext(t) { return this.tagName === 'CANVAS' && t === '2d' ? (this._g || (this._g = ctx2d())) : null; }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
  click() { return this.dispatch('click', { button: 0 }); }
  get isContentEditable() { return false; }
  /** 派发事件：window → document → 祖先（捕获）→ 目标 → 祖先 → document → window（冒泡）。 */
  dispatch(type, init, bubbles = true) {
    const ev = new Ev(type, init);
    ev.target = this;
    const doc = this.ownerDocument, win = doc.defaultView;
    const path = [];
    for (let e = this; e; e = e.parentNode) path.unshift(e);
    const chain = [win, doc, ...path];
    for (let i = 0; i < chain.length - 1 && !ev._stop; i++) chain[i]._fire(ev, 'cap');
    if (!ev._stop) this._fire(ev, 'at');
    if (bubbles) for (let i = chain.length - 2; i >= 0 && !ev._stop; i--) chain[i]._fire(ev, 'bub');
    return ev;
  }
  _fire(ev, phase) {
    if (phase !== 'at') return super._fire(ev, phase);
    const a = this._ls.get(ev.type);
    if (!a) return;
    ev.currentTarget = this;
    for (const l of a.slice()) { l.f.call(this, ev); if (ev._stopNow) return; }
  }
}

/** 建一套 document + window。opts.tokens：令牌表（getComputedStyle(documentElement) 用）；opts.timeScale：动画时长倍率（< 1 加速）。 */
export function makeDom(opts = {}) {
  const tokens = opts.tokens || {};
  const doc = new Target();
  Object.assign(doc, { _anims: new Set(), _created: 0, _writes: 0, _timeScale: opts.timeScale == null ? 1 : opts.timeScale, hidden: false, visibilityState: 'visible', activeElement: null });
  doc.createElement = (t) => new El(doc, t);
  doc.createElementNS = (ns, t) => new El(doc, t, ns);
  doc.documentElement = new El(doc, 'html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.getElementById = (id) => doc.documentElement.querySelector('[id="' + id + '"]');
  doc.getAnimations = () => [...doc._anims];
  const win = new Target();
  Object.assign(win, {
    document: doc, innerWidth: opts.w || 1600, innerHeight: opts.h || 900, devicePixelRatio: 1,
    location: { search: opts.search || '', pathname: '/', hash: '' },
    navigator: {},
    performance: globalThis.performance,
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
    requestAnimationFrame: (f) => setTimeout(() => f(globalThis.performance.now()), 16),
    cancelAnimationFrame: (t) => clearTimeout(t),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: (k) => tokens[k] || '' }),
  });
  doc.defaultView = win;
  return { doc, win };
}

/** 派发键盘事件（从 window 捕获开始；target = document.activeElement 或 body）。 */
export function key(dom, k, extra) {
  const t = dom.doc.activeElement || dom.doc.body;
  return t.dispatch('keydown', Object.assign({ key: k, code: /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : k, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, extra || {}));
}
