/* 星魂现场教学的对话框：优先用剧情演出岗的 src/story/dialog.js（showDialog），不在就用这里的同签名小组件（新手教学岗 2026-11-21）。
 * openDialog(opts) → Promise<handle>，handle = { done: Promise<'end'|'skip'|'close'>, next(), skip(), close(), el }。
 *   opts 与 story 的 showDialog 一致：{ host, pages: [{text, speaker?, hl?}], speaker, who: 'chubi', portrait?, modal, keys, pos }。
 * 探测用 import.meta.glob：文件不存在时得到空表、不报错（直接写 import('../story/dialog.js') 在文件缺席时 Vite 转换就失败）。
 * node 里没有 import.meta.glob（调用即抛错）→ 走兜底。 */
import { CHUBI_L } from './bubble.js';
import { MO, EASE4 } from '../battle/shared.js';

let STORY = {};
try { STORY = import.meta.glob('../story/dialog.js'); } catch (e) { STORY = {}; }
let forceFallback = false;
/** 测试用：强制走兜底组件。 */
export function useFallbackDialog(on) { forceFallback = !!on; }

export async function openDialog(opts) {
  const load = !forceFallback && STORY['../story/dialog.js'];
  if (load) {
    try {
      const m = await load();
      if (m && typeof m.showDialog === 'function') {
        const p = m.showDialog(Object.assign({ who: 'chubi', speaker: '啾比', modal: true, keys: 'advance', pos: 'top' }, opts));
        // p 是 thenable：包一层再返回，免得 async 函数把它展开
        return { done: Promise.resolve(p).then((r) => r || 'end'), next: () => p.next && p.next(), skip: () => p.skip && p.skip(), close: () => p.close && p.close(), el: p.el || null, story: true };
      }
    } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[tutor] 剧情对话框加载失败，改用兜底：' + ((e && e.message) || e)); }
  }
  return fallbackDialog(opts);
}

/** 兜底：同签名的最小对话框（逐页；点任意处 / 空格 / Enter / → 下一页；Esc 交给调用方的弹层栈，keys = 'all' 时自己管）。 */
export function fallbackDialog(opts) {
  const host = opts.host, doc = host.ownerDocument, win = doc.defaultView;
  const pages = (opts.pages || opts.lines || []).map((p) => (typeof p === 'string' ? { text: p } : p));
  const mk = (tag, cls, parent) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  // 逐个 createElement（node 的 DOM 桩不解析 innerHTML，单测要能查到子元素）
  const layer = mk('div', 'tu-dlg-layer' + (opts.pos === 'top' ? ' is-top' : ''));
  layer.setAttribute('data-ts', 'tutorDialog');
  const box = mk('div', 'tu-dlg ui-p1', layer); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const av = mk('img', 'tu-dlg-av', box); av.setAttribute('src', opts.portrait || CHUBI_L); av.setAttribute('alt', ''); av.setAttribute('draggable', 'false');
  const body = mk('div', 'tu-dlg-b', box);
  const nEl = mk('b', 'tu-dlg-n', body), tEl = mk('p', 'tu-dlg-t', body);
  const foot = mk('div', 'tu-dlg-f', box);
  const iEl = mk('span', 'tu-dlg-i', foot);
  const gb = mk('button', 'ui-b2 tu-dlg-go', foot); gb.setAttribute('type', 'button'); gb.setAttribute('data-ts', 'tutorNext');
  const go = mk('span', '', gb);
  host.appendChild(layer);
  let i = -1, res = null, finished = false;
  const done = new Promise((r) => { res = r; });
  function page(k) {
    i = k;
    const p = pages[i];
    nEl.textContent = p.speaker || opts.speaker || '啾比';
    tEl.textContent = p.text || '';
    iEl.textContent = `${i + 1} / ${pages.length}`;
    go.textContent = i + 1 < pages.length ? '继续' : '知道了';
    if (typeof opts.onPage === 'function') { try { opts.onPage(i, p); } catch (e) { /* 忽略 */ } }
    if (typeof tEl.animate === 'function') tEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, easing: EASE4.enter });
  }
  function end(why) {
    if (finished) return;
    finished = true;
    win.removeEventListener('keydown', onKey, true);
    if (layer.parentNode) layer.parentNode.removeChild(layer);
    res(why);
  }
  function next() { if (finished) return; if (i + 1 < pages.length) page(i + 1); else end('end'); }
  function onKey(e) {
    const k = e.key;
    if (k === ' ' || k === 'Enter' || k === 'ArrowRight') { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); if (!e.repeat) next(); return; }
    if (k === 'Escape' && opts.keys === 'all') { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); end('skip'); }
  }
  if (opts.keys !== 'none') win.addEventListener('keydown', onKey, true);
  layer.addEventListener('mousedown', (e) => { e.preventDefault(); });
  layer.addEventListener('click', (e) => { e.stopPropagation(); next(); });
  layer.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
  if (pages.length) page(0); else end('end');
  if (!finished && typeof layer.animate === 'function') layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, easing: EASE4.enter });
  return { done, next, skip: () => end('skip'), close: () => end('close'), el: layer, story: false };
}
