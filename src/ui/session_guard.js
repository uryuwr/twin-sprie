/* 进度保护（玩法系统 · 防 SL v1 同批，2026-11-21；文案与开关【暂定·待制作人确认】，设计 doc/twin-spire/design/存档与防SL_v1.md §6）：
 *   ① 全屏游玩：主菜单入口 + 设置开关（默认关，localStorage 'ts.fullscreen'）；Fullscreen API 只在用户手势里调；
 *      全屏后尽量 navigator.keyboard.lock()（只有 Chrome / Edge 有，没有就静默跳过：Esc 单按交给游戏，长按才退出全屏）；
 *      偏好是"开"时，每次打开游戏第一次点击就进入全屏；退出全屏后右上角出一个"回到全屏"小按钮，约 4 秒淡出（一次性 CSS 动画）。
 *   ② 防误触刷新 / 关闭：局内（有进行中的一局、不在结算页）拦 F5 / Ctrl+R / Ctrl+W（能 preventDefault 的拦下，提示一句），
 *      同时挂 beforeunload 让浏览器弹自带的"确定离开？"。主菜单、结算页不拦。自动化环境（navigator.webdriver）缺省不挂
 *      beforeunload（否则测试里的 reload / goto 会被浏览器确认框卡住），?guard=1 强制打开、?guard=0 强制关。
 *   ③ 刷新 / 标签页被浏览器回收后：main.js 看 sessionStorage 'ts.runLive'（app.js persist 维护）自动"继续旅程"。
 * 没有常驻计时器、没有 rAF；只在事件里做事。不 import CSS（node 单测也会 import 本文件）：样式在 session_guard.css，由 main.js 引入。 */

const FS_KEY = 'ts.fullscreen';
export const LIVE_KEY = 'ts.runLive';

const ls = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
const docOf = (d) => d || (typeof document !== 'undefined' ? document : null);

/** 浏览器支不支持全屏。 */
export function fsSupported(doc) {
  const d = docOf(doc);
  return !!(d && d.documentElement && typeof d.documentElement.requestFullscreen === 'function' && d.fullscreenEnabled !== false);
}
/** 全屏偏好（默认关）。 */
export function fsPref() { try { const s = ls(); return !!s && s.getItem(FS_KEY) === 'on'; } catch (e) { return false; } }
/** 现在是不是全屏。 */
export const isFs = (doc) => { const d = docOf(doc); return !!(d && d.fullscreenElement); };

function lockKeys() {
  try { const k = globalThis.navigator && globalThis.navigator.keyboard; if (k && typeof k.lock === 'function') k.lock().catch(() => {}); } catch (e) { /* 不支持：静默跳过 */ }
}
function unlockKeys() {
  try { const k = globalThis.navigator && globalThis.navigator.keyboard; if (k && typeof k.unlock === 'function') k.unlock(); } catch (e) { /* 忽略 */ }
}
/** 进入全屏（必须在用户手势里调）。返回 Promise<boolean>。 */
export function enterFs(doc) {
  const d = docOf(doc);
  if (!fsSupported(d)) return Promise.resolve(false);
  if (d.fullscreenElement) { lockKeys(); return Promise.resolve(true); }
  try {
    return Promise.resolve(d.documentElement.requestFullscreen({ navigationUI: 'hide' })).then(() => { lockKeys(); return true; }, () => false);
  } catch (e) { return Promise.resolve(false); }
}
/** 退出全屏。 */
export function exitFs(doc) {
  const d = docOf(doc);
  unlockKeys();
  if (!d || !d.fullscreenElement || typeof d.exitFullscreen !== 'function') return Promise.resolve(true);
  try { return Promise.resolve(d.exitFullscreen()).then(() => true, () => false); } catch (e) { return Promise.resolve(false); }
}
/** 设置开关：写偏好，并在这次点击里当场进入 / 退出。 */
export function setFsPref(on, doc) {
  try { const s = ls(); if (s) { if (on) s.setItem(FS_KEY, 'on'); else s.removeItem(FS_KEY); } } catch (e) { /* 存储被禁用 */ }
  return on ? enterFs(doc) : exitFs(doc);
}
/** 主菜单"全屏游玩"：不在全屏 → 进入并记偏好；已经全屏 → 退出并关掉偏好。 */
export function toggleFs(doc) { return setFsPref(!isFs(doc), doc); }

/**
 * 挂到游戏上（main.js 正式入口调一次）。
 * @param {Object} o
 * @param {Object} o.A     局内外壳（createRunApp 的返回：run / screenName / toast）
 * @param {Window} o.win
 * @param {URLSearchParams} o.q   地址栏参数（?guard=1 / 0）
 */
export function attachSessionGuard(o) {
  const A = o.A, win = o.win, doc = win.document, q = o.q;
  const nav = win.navigator || {};
  const guardOn = q.get('guard') === '1' || (q.get('guard') !== '0' && !nav.webdriver);
  const stats = { blocked: 0, unload: 0, hints: 0, autoFs: 0 };

  /** 局内：有进行中的一局、不在结算页。 */
  const inRun = () => !!(A.run && !A.run.result && A.screenName() !== 'result');

  /* —— ② 防误触刷新 / 关闭 —— */
  function onKey(e) {
    if (!inRun()) return;
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    const hit = k === 'F5' || (mod && (k === 'r' || k === 'R' || k === 'w' || k === 'W' || e.code === 'KeyR' || e.code === 'KeyW'));
    if (!hit) return;
    e.preventDefault();   // F5 / Ctrl+R 在多数浏览器能拦下；Ctrl+W 只有全屏 + keyboard.lock 时拦得住，拦不住时靠 beforeunload 的确认框
    stats.blocked++;
    if (!e.repeat && A.toast) A.toast('局内已拦下刷新 / 关闭：每一步都自动存档；要离开请用 设置 → 本局 → 回到主页', true);
  }
  function onBeforeUnload(e) {
    if (!guardOn || !inRun()) return undefined;
    stats.unload++;
    e.preventDefault();
    e.returnValue = '';   // 浏览器只显示自带的"确定离开？"，自定义文字不会显示
    return '';
  }
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('beforeunload', onBeforeUnload);

  /* —— ① 全屏：偏好开 → 第一次点击进入；退出后"回到全屏"提示 —— */
  let wasFs = isFs(doc), hint = null;
  function onFirstPointer() {
    doc.removeEventListener('pointerdown', onFirstPointer, true);
    if (fsPref() && !isFs(doc)) { stats.autoFs++; enterFs(doc); }
  }
  doc.addEventListener('pointerdown', onFirstPointer, true);
  function showHint() {
    if (!hint) {
      hint = doc.createElement('button');
      hint.type = 'button';
      hint.className = 'ui-b2 ui-on-dark ts-fs-hint';
      hint.setAttribute('data-ts', 'fsHint');
      hint.innerHTML = '<span>回到全屏</span>';
      hint.addEventListener('click', () => { hideHint(); enterFs(doc); });
      hint.addEventListener('mousedown', (e) => e.preventDefault());
      hint.addEventListener('animationend', hideHint);
      doc.body.appendChild(hint);
    }
    stats.hints++;
    hint.hidden = false;
    hint.classList.remove('is-on');
    void hint.offsetWidth;   // 重新播放一次性淡出动画
    hint.classList.add('is-on');
  }
  function hideHint() { if (hint) { hint.classList.remove('is-on'); hint.hidden = true; } }
  function onFsChange() {
    const now = isFs(doc);
    if (now) { lockKeys(); hideHint(); }
    else { unlockKeys(); if (wasFs && fsPref()) showHint(); }
    wasFs = now;
  }
  doc.addEventListener('fullscreenchange', onFsChange);

  const api = {
    guardOn, inRun, stats,
    hintShown: () => !!(hint && !hint.hidden),
    /** 测试：headless 里全屏可能进不去，直接走"刚退出全屏"的分支。 */
    simulateFsExit: () => { wasFs = true; onFsChange(); return api.hintShown(); },
  };
  win.__session = api;
  return api;
}
