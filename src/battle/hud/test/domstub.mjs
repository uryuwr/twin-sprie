// 最小 DOM 桩（UI设计/范例.md #14 的做法）：够 hud 模块 mount / update / play / destroy 空跑；不开浏览器。
// 写入守卫：setAttribute / style / textContent 里出现 NaN、undefined、Infinity 直接抛错（把"静默写坏"变成测试失败）。
const BAD = /NaN|undefined|Infinity/;

function guard(what, v) {
  const s = String(v);
  if (v === undefined || BAD.test(s)) throw new Error('[domstub] 坏值写进 ' + what + '：' + s);
  return s;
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
    set(_, k, v) { store[k] = guard('style ' + String(k), v); return true; },
    get(_, k) { return k in api ? api[k] : (store[k] !== undefined ? store[k] : ''); },
  });
}

export class El {
  constructor(tag, ns, doc) {
    this.tagName = String(tag).toUpperCase();
    this.namespaceURI = ns || 'http://www.w3.org/1999/xhtml';
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.style = makeStyle();
    this.listeners = Object.create(null);
    this._text = '';
    const self = this;
    this.classList = {
      _get() { return (self.attrs.get('class') || '').split(/\s+/).filter(Boolean); },
      _set(a) { self.attrs.set('class', a.join(' ')); },
      add(...n) { const a = this._get(); for (const x of n) if (!a.includes(x)) a.push(x); this._set(a); },
      remove(...n) { this._set(this._get().filter((x) => !n.includes(x))); },
      contains(n) { return this._get().includes(n); },
      toggle(n, force) { const on = force === undefined ? !this.contains(n) : !!force; if (on) this.add(n); else this.remove(n); return on; },
    };
  }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', guard('className', v)); }
  setAttribute(k, v) { this.attrs.set(k, guard('attr ' + k, v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  _rm(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; }
  appendChild(c) { if (c.parentNode) c.parentNode._rm(c); c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  remove() { if (this.parentNode) this.parentNode._rm(this); }
  replaceChildren(...cs) { for (const c of [...this.children]) this._rm(c); for (const c of cs) this.appendChild(c); }
  set textContent(v) { for (const c of [...this.children]) this._rm(c); this._text = guard('textContent', v); this._html = undefined; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { for (const c of [...this.children]) this._rm(c); this._html = guard('innerHTML', v); this._text = String(v).replace(/<[^>]+>/g, ''); }
  get innerHTML() { return this._html || ''; }
  addEventListener(t, f) { (this.listeners[t] || (this.listeners[t] = [])).push(f); }
  removeEventListener(t, f) { const a = this.listeners[t]; if (a) this.listeners[t] = a.filter((x) => x !== f); }
  fire(t, extra) {
    const ev = Object.assign({ type: t, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, extra || {});
    for (const f of (this.listeners[t] || []).slice()) f(ev);
    return ev;
  }
  click() { return this.fire('click'); }
  animate(kf, opt) {
    const d = typeof opt === 'number' ? opt : opt && opt.duration;
    if (!(d >= 0) || !Number.isFinite(d)) throw new Error('[domstub] animate 时长无效：' + d);
    if (opt && opt.iterations === Infinity) throw new Error('[domstub] 不许无限动画');
    if (opt && opt.fill && opt.fill !== 'none') this.ownerDocument._fills.push(this);
    for (const k of kf) for (const p in k) if (p !== 'offset' && p !== 'easing' && p !== 'composite' && p !== 'transform' && p !== 'opacity') throw new Error('[domstub] 动画只许 transform / opacity：' + p);
    const a = { el: this, kf, opt, cancelled: false, cancel() { this.cancelled = true; }, finished: Promise.resolve() };
    this.ownerDocument._anims.push(a);
    return a;
  }
  cloneNode(deep) {
    const c = new El(this.tagName.toLowerCase(), this.namespaceURI, this.ownerDocument);
    for (const [k, v] of this.attrs) c.attrs.set(k, v);
    for (const k in this.style._store) c.style.setProperty(k, this.style._store[k]);
    c._text = this._text;
    if (deep) for (const ch of this.children) c.appendChild(ch.cloneNode(true));
    return c;
  }
  closest(sel) {
    const tag = sel.toUpperCase();
    for (let e = this; e; e = e.parentNode) if (e.tagName === tag) return e;
    return null;
  }
  getBoundingClientRect() { return { left: 100, top: 200, right: 140, bottom: 216, width: 40, height: 16 }; }
  get offsetWidth() { return 260; }
  get offsetHeight() { return 72; }
  // —— 测试查询：只支持 [a] / [a="v"] 的组合 ——
  _match(sel) {
    const re = /\[([\w-]+)(?:="([^"]*)")?\]/g;
    let m, any = false;
    while ((m = re.exec(sel))) { any = true; if (!this.attrs.has(m[1])) return false; if (m[2] !== undefined && this.attrs.get(m[1]) !== m[2]) return false; }
    if (!any) { const cls = sel.replace(/^\./, ''); return this.classList.contains(cls); }
    return true;
  }
  querySelectorAll(sel) { const out = []; const walk = (e) => { for (const c of e.children) { if (c._match(sel)) out.push(c); walk(c); } }; walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  /** 自己与祖先都没被 display:none 藏起来。 */
  get shown() { for (let e = this; e; e = e.parentNode) if (e.style._store.display === 'none') return false; return true; }
}

export function makeDoc(tokens) {
  const doc = { _anims: [], _fills: [] };
  doc.createElement = (t) => new El(t, null, doc);
  doc.createElementNS = (ns, t) => new El(t, ns, doc);
  doc.documentElement = new El('html', null, doc);
  doc.defaultView = { getComputedStyle: () => ({ getPropertyValue: (k) => (tokens && tokens[k]) || '' }) };
  return doc;
}
