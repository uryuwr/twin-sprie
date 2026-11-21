/* 最小 DOM 桩（只给 stage 的 node 单测用；不是通用实现）。
 * 做法沿用 UI设计/范例.md #14：setAttribute / style 遇到 NaN、undefined、Infinity 直接抛错，空跑就能抓到坐标算错。
 */
const BAD = /NaN|undefined|Infinity/;

function check(k, v) {
  const s = String(v);
  if (v === undefined || BAD.test(s)) throw new Error('非法写入 ' + k + ' = ' + s);
  return s;
}

class Style {
  constructor() { this._p = new Map(); }
  setProperty(k, v) { this._p.set(k, check('style.' + k, v)); }
  removeProperty(k) { this._p.delete(k); }
  getPropertyValue(k) { return this._p.get(k) || ''; }
}

export class El {
  constructor(doc, tag, ns) {
    this.ownerDocument = doc;
    this.tagName = tag;
    this.namespaceURI = ns || null;
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.style = new Style();
    this.listeners = new Map();
    this._text = '';
    this.innerHTMLSet = '';
  }
  setAttribute(k, v) { this.attrs.set(k, check(k, v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
  replaceChildren(...cs) { for (const c of this.children) c.parentNode = null; this.children = []; for (const c of cs) this.appendChild(c); }
  remove() { if (!this.parentNode) return; const p = this.parentNode; p.children = p.children.filter((c) => c !== this); this.parentNode = null; }
  set textContent(v) { this.replaceChildren(); this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { if (BAD.test(v)) throw new Error('innerHTML 里有非法值'); this.replaceChildren(); this.innerHTMLSet = v; }
  get innerHTML() { return this.innerHTMLSet; }
  addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(f); }
  removeEventListener(t, f) { const s = this.listeners.get(t); if (s) s.delete(f); }
  /** 只支持 '[attr]' 形式的选择器（stage 只用这一种）。 */
  closest(sel) {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    if (!m) throw new Error('桩不支持的选择器 ' + sel);
    for (let e = this; e; e = e.parentNode) if (e.attrs && e.attrs.has(m[1])) return e;
    return null;
  }
  animate(kf, o) {
    for (const f of kf) for (const k in f) if (k !== 'easing' && k !== 'composite') check('keyframe.' + k, f[k]);
    if (!(o.duration >= 0)) throw new Error('动画时长非法 ' + o.duration);
    const rec = { el: this, kf, o, cancelled: false };
    this.ownerDocument.anims.push(rec);
    return { finished: Promise.resolve(), cancel() { rec.cancelled = true; } };
  }
}

export function makeDoc() {
  const doc = { anims: [] };
  doc.createElement = (t) => new El(doc, t);
  doc.createElementNS = (ns, t) => new El(doc, t, ns);
  doc.documentElement = new El(doc, 'html');
  return doc;
}

/** 深度优先找全部满足条件的元素。 */
export function findAll(root, pred, out = []) {
  for (const c of root.children) { if (pred(c)) out.push(c); findAll(c, pred, out); }
  return out;
}
export const byAttr = (root, k, v) => findAll(root, (e) => e.getAttribute(k) === (v === undefined ? e.getAttribute(k) : v) && e.hasAttribute(k));
export const one = (root, k, v) => { const r = byAttr(root, k, v); if (r.length !== 1) throw new Error('期望 1 个 [' + k + '=' + v + ']，实际 ' + r.length); return r[0]; };
