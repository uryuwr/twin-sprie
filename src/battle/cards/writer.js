/* cards 模块 · DOM 写入缓存（值不变不碰 DOM；性能工程/范例.md #1、UI设计/坑.md #52）。
 * 每个元素自带三张缓存表（属性 / 样式 / 文本），键 = 属性名或样式名，一个写入点一个键，不会撞名。
 * 所有写入都计入 stats.writes（契约 §8：静止 2 秒不增长）。
 * 约定：同一个元素的同一个属性只经这里写；别处改过（例如 WAAPI 以外的直接赋值）就会和缓存对不上。 */

/** @param {{writes: number}} stats */
export function createWriter(stats) {
  /** 属性：v 为 null / undefined 时移除。 */
  function attr(el, name, v) {
    const c = el.__twa || (el.__twa = {});
    if (v === undefined) v = null;
    const old = c[name];
    if (old === v) return false;
    // 第一次写 null：元素本来就没有这个属性（模块自建的元素），不必写
    if (old === undefined && v === null) { c[name] = null; return false; }
    c[name] = v;
    if (v === null) el.removeAttribute(name);
    else el.setAttribute(name, v);
    stats.writes++;
    return true;
  }
  /** 样式：prop 用驼峰名（transform、zIndex、display）；以 -- 开头的走 setProperty。 */
  function style(el, prop, v) {
    const c = el.__tws || (el.__tws = {});
    if (c[prop] === v) return false;
    c[prop] = v;
    if (prop.charCodeAt(0) === 45) el.style.setProperty(prop, v);
    else el.style[prop] = v;
    stats.writes++;
    return true;
  }
  /** 纯文本。 */
  function text(el, v) {
    if (el.__twt === v) return false;
    el.__twt = v;
    el.textContent = v;
    stats.writes++;
    return true;
  }
  /** 富文本（只给 core 产出的卡牌说明 / 关键词说明用，可信数据）。 */
  function html(el, v) {
    if (el.__twh === v) return false;
    el.__twh = v;
    el.innerHTML = v;
    stats.writes++;
    return true;
  }
  /** 挂上 / 摘下：parent 为 null 时摘下。返回是否有变化。 */
  function place(el, parent) {
    const cur = el.parentNode || null;
    if (parent) {
      if (cur === parent) return false;
      parent.appendChild(el);
    } else {
      if (!cur) return false;
      cur.removeChild(el);
    }
    stats.writes++;
    return true;
  }
  return { attr, style, text, html, place };
}
