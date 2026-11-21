/* 剧情演出 · 对话框（可复用组件）。两种用法：
 *   1) showDialog(opts)：独立弹出一串对话页（新手教学 / 任何模块），挂进调用方给的 1600×900 容器，返回 Promise。签名见下方与 dev/剧情演出_落地_v1.md §2。
 *   2) createBox(doc, o)：剧情播放器（player.js）内部用的对话框本体（名字牌 + 胸像 + 逐字台词）。
 * 动效全部一次性：逐字 = 每个字一段有限时长的 CSS opacity 动画（animation-delay 排队），每句一个 setTimeout 记"显示完"；没有 rAF、没有常驻计时器。
 * 减少动态（prefers-reduced-motion）时整句直接出现。 */
import { portraitOf, speakerName, isChar, NPC } from './assets.js';
import { getStoryMode, getStoryTyping } from './settings.js';
import { silSVG } from './sets.js';
import { story as sound } from '../audio/index.js';   // 剧情声音（音效补完岗 2026-11-21）：open / close 压音乐、逐字 type(ch)、整句 line()；首次交互前 / 静音时空操作

export const CH_MS = 28;          // 逐字：每个字的间隔（约 35 字 / 秒）
const LINE_MS = 160;              // 整句淡入（= --mo-t2）

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function reducedMotion(win) { try { return !!(win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }

/** 说话人的胸像 HTML（立绘 > 程序剪影 > 无）。cls 加在外层。 */
export function bustInner(who, face, portrait) {
  const src = portrait || portraitOf(who, face);
  if (src) return `<img src="${esc(src)}" alt="" draggable="false">`;
  const n = NPC[who];
  if (n && n.sil && n.sil !== 'voice') return silSVG(n.sil);
  return '';
}

/**
 * 对话框本体。o = { pos: 'bottom'|'top', bust: true（框内左侧胸像）, typing: 'auto'|'char'|'line' }
 * 返回 { el, show(page) → Promise（这句显示完）, complete() → 补全本句（返回是否原本没显示完）, typing(), destroy() }
 * page = { name, who, face, portrait, text, boss, seat: 'p1'|'p2'|null, narr }
 */
export function createBox(doc, o) {
  o = o || {};
  const win = doc.defaultView;
  const el = doc.createElement('div');
  el.className = 'st-box ui-p1' + (o.pos === 'top' ? ' is-top' : '') + (o.bust ? ' has-bust' : '');
  el.setAttribute('data-ts', 'storyBox');
  el.innerHTML = `<div class="st-bust" aria-hidden="true"></div><div class="st-name"><span></span></div><div class="st-text" aria-live="polite"></div><div class="st-more" aria-hidden="true"></div>`;
  const bust = el.querySelector('.st-bust'), nameEl = el.querySelector('.st-name'), nameTx = nameEl.firstChild, textEl = el.querySelector('.st-text');
  // 逐字音：每个字的 CSS 动画开始时（animationstart 冒泡）出一声，不另挂计时器；引擎自己隔字、限 30 ms
  textEl.addEventListener('animationstart', (e) => { const t = e.target; if (t && t.classList && t.classList.contains('st-ch')) { try { sound.type(t.textContent); } catch (err) { /* 声音不拦对话 */ } } });
  let timer = 0, done = true, resolve = null, gen = 0, lastBust = '';
  function mode() {
    if (reducedMotion(win)) return 'line';
    const t = o.typing || 'auto';
    if (t !== 'auto') return t;
    return getStoryMode() === 'brief' || getStoryTyping() === 'line' ? 'line' : 'char';
  }
  function finish() {
    clearTimeout(timer); timer = 0;
    if (done) return;
    done = true;
    textEl.classList.add('is-all');
    el.classList.add('is-done');
    if (resolve) { const r = resolve; resolve = null; r(); }
  }
  const api = {
    el,
    /** 显示一句。返回 Promise：整句显示完（或被 complete 补全）时 resolve。 */
    show(p) {
      gen++;
      clearTimeout(timer);
      if (resolve) { const r = resolve; resolve = null; r(); }
      const narr = !!p.narr || !p.name;
      el.classList.toggle('is-narr', narr);
      el.classList.toggle('is-boss', !!p.boss);
      nameEl.className = 'st-name' + (p.seat ? ' ui-p3 is-pc ts-' + p.seat : p.boss ? ' is-boss' : ' ui-p3') + (narr ? ' is-hidden' : '');
      nameTx.textContent = p.name || '';
      if (o.bust) {
        const key = (p.portrait || '') + '|' + (p.who || '') + '|' + (p.face || '');
        if (key !== lastBust) { lastBust = key; bust.innerHTML = narr || p.boss ? '' : bustInner(p.who, p.face, p.portrait); bust.classList.toggle('is-empty', !bust.innerHTML); }
      }
      const text = String(p.text || '');
      const m = mode();
      done = false;
      el.classList.remove('is-done');
      textEl.classList.remove('is-all', 'is-line');
      if (m === 'char') {
        const chars = Array.from(text);
        let html = '';
        chars.forEach((ch, i) => { html += ch === '\n' ? '<br>' : `<span class="st-ch" style="animation-delay:${i * CH_MS}ms">${esc(ch)}</span>`; });
        textEl.innerHTML = html;
        timer = setTimeout(finish, chars.length * CH_MS + LINE_MS);
      } else {
        textEl.innerHTML = esc(text).replace(/\n/g, '<br>');
        textEl.classList.add('is-line');
        if (text) { try { sound.line(); } catch (err) { /* */ } }
        timer = setTimeout(finish, LINE_MS);
      }
      return new Promise((r) => { resolve = r; });
    },
    /** 补全本句。返回 true = 本来还没显示完（这一下只补全，不翻页）。 */
    complete() { const was = !done; finish(); return was; },
    typing: () => !done,
    destroy() { clearTimeout(timer); timer = 0; if (resolve) { const r = resolve; resolve = null; r(); } el.remove(); },
  };
  return api;
}

/* ======================================================================
 * showDialog：独立对话（新手教学等）。
 * ====================================================================== */
/**
 * @param {Object} opts
 *   host       必填：挂载容器（1600×900 设计坐标）；组件在里面建一层 .st-dlg-layer（absolute inset 0）
 *   pages      [{ text, speaker?, who?, face?, portrait?, hl? }]（lines 作别名）
 *   speaker / who / face / portrait   缺省说话人
 *   modal      缺省 true：透明拦截层吃指针，点任意处 = 下一页
 *   keys       'all'（缺省：空格 / Enter / → 下一页，Esc 跳过全部，L 回看）| 'advance'（只管 空格 / Enter / →）| 'none'
 *   pos        'bottom' | 'top'
 *   typing     'auto' | 'char' | 'line'
 *   onPage(i, page)
 * @returns Promise<'end'|'skip'|'close'>，另挂 next() / skip() / close() / el
 */
export function showDialog(opts) {
  opts = opts || {};
  const host = opts.host;
  if (!host || !host.ownerDocument) return Object.assign(Promise.resolve('close'), { next() {}, skip() {}, close() {}, el: null });
  const doc = host.ownerDocument, win = doc.defaultView;
  const pages = (opts.pages || opts.lines || []).filter(Boolean);
  const layer = doc.createElement('div');
  layer.className = 'st-dlg-layer' + (opts.modal === false ? ' is-pass' : '');
  layer.setAttribute('data-ts', 'storyDialog');
  const box = createBox(doc, { pos: opts.pos, bust: true, typing: opts.typing });
  const hint = doc.createElement('div');
  hint.className = 'st-dlg-hint';
  const ring = doc.createElement('div');
  ring.className = 'st-hl';
  ring.hidden = true;
  layer.appendChild(ring);
  layer.appendChild(box.el);
  box.el.appendChild(hint);
  host.appendChild(layer);
  try { sound.open(); } catch (e) { /* */ }
  try { layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'cubic-bezier(0.16, 0.84, 0.3, 1)' }); } catch (e) { /* 桩环境 */ }
  let i = -1, settled = false, resolveP = null;
  const keys = opts.keys || 'all';
  function pageOf(k) {
    const p = pages[k] || {};
    const who = p.who || opts.who || null;
    const name = p.speaker != null ? p.speaker : opts.speaker != null ? opts.speaker : speakerName(who);
    return { name, who, face: p.face || opts.face || null, portrait: p.portrait || opts.portrait || null, text: p.text || '', seat: null, hl: p.hl || null };
  }
  function place(sel) {
    ring.hidden = true;
    if (!sel) return;
    let t = null;
    try { t = doc.querySelector(sel); } catch (e) { t = null; }
    if (!t || !t.getBoundingClientRect) return;
    const hr = host.getBoundingClientRect(), k = host.offsetWidth ? hr.width / host.offsetWidth : 1, r = t.getBoundingClientRect();
    if (!k || !r.width) return;
    const x = (r.left - hr.left) / k, y = (r.top - hr.top) / k, w = r.width / k, h = r.height / k;
    ring.style.left = Math.round(x - 6) + 'px'; ring.style.top = Math.round(y - 6) + 'px';
    ring.style.width = Math.round(w + 12) + 'px'; ring.style.height = Math.round(h + 12) + 'px';
    ring.hidden = false;
  }
  function go(k) {
    if (settled) return;
    if (k >= pages.length) { end('end'); return; }
    i = k;
    const p = pageOf(i);
    hint.textContent = `${i + 1} / ${pages.length} · 点击 / 空格 继续${keys === 'all' ? ' · Esc 跳过' : ''}`;
    box.show(p);
    place(p.hl);
    if (typeof opts.onPage === 'function') { try { opts.onPage(i, pages[i]); } catch (e) { /* 调用方的错不拦对话 */ } }
  }
  function next() { if (settled) return; if (box.complete()) return; go(i + 1); }
  function end(why) {
    if (settled) return;
    settled = true;
    win.removeEventListener('keydown', onKey, true);
    box.destroy();
    layer.remove();
    try { sound.close(); } catch (e) { /* */ }
    if (resolveP) resolveP(why);
  }
  function onKey(e) {
    if (settled || keys === 'none') return;
    const k = e.key;
    if (k === 'Escape') { if (keys === 'all') { e.preventDefault(); e.stopImmediatePropagation(); end('skip'); } return; }
    if (k === ' ' || k === 'Enter' || k === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) next(); }
  }
  layer.addEventListener('click', (e) => { e.stopPropagation(); next(); });
  if (keys !== 'none') win.addEventListener('keydown', onKey, true);
  const p = new Promise((r) => { resolveP = r; });
  go(0);
  return Object.assign(p, { next, skip: () => end('skip'), close: () => end('close'), el: layer });
}

export { isChar };
