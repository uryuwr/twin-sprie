/* 新手提示的记录与开关（新手教学岗 2026-11-21；设计 doc/twin-spire/design/新手教学_v1.md §4）。
 * 纯数据、不碰 DOM，node 里可单测（setTutorStorage / setTutorEnv 注入）。
 * 持久化：和星录、归途星图同一份局外存档 localStorage 'ts_run_meta_v1'，字段 tut = { v: 1, seen: { 提示 id: 1 }, mode: 'on' | 'off' }。
 *   每条提示只弹一次：显示时 markSeen 写一次（一局里最多二十来次，不在高频路径上）；读走内存缓存，refresh() 重新读
 *   （局内外壳每次整屏渲染、战斗每场开局时调一次，"清空局外进度"之后立刻生效）。
 * 开关优先级：网址 ?tips=1 / ?tips=0（测试与调试）＞ 自动化测试环境（navigator.webdriver）默认关 ＞ 设置里的开 / 关（缺省开）。
 *   测试环境默认关：现有自动化场景里提示不能挡住点击；单独测开启时用 ?tips=1（tools/scenarios/tutorial.mjs）。 */
export const META_KEY = 'ts_run_meta_v1';

let storage = null, env = null, cache = null;
/** 测试注入存储（{getItem, setItem}）；null = 用 globalThis.localStorage。 */
export function setTutorStorage(s) { storage = s || null; cache = null; }
/** 测试注入环境 { url: '?tips=1', webdriver: bool }；null = 读真的 location / navigator。 */
export function setTutorEnv(e) { env = e || null; }
function store() {
  if (storage) return storage;
  try { return globalThis.localStorage || null; } catch (e) { return null; }
}
function readMeta() {
  const s = store();
  if (!s) return null;
  try { return JSON.parse(s.getItem(META_KEY) || 'null') || { pts: 0, segs: 0, runs: 0, best: 0 }; } catch (e) { return { pts: 0, segs: 0, runs: 0, best: 0 }; }
}
function writeTut(t) {
  const s = store(), m = readMeta();
  if (!s || !m) return;
  m.tut = t;
  try { s.setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 存储被禁用：只在本次运行里记 */ }
}
function norm(t) {
  const seen = {};
  if (t && t.seen && typeof t.seen === 'object') for (const k of Object.keys(t.seen)) if (t.seen[k]) seen[k] = 1;
  return { v: 1, seen, mode: t && t.mode === 'off' ? 'off' : 'on' };
}
function tut() {
  if (!cache) { const m = readMeta(); cache = norm(m && m.tut); }
  return cache;
}
/** 重新从存档读（局外进度可能被别处清空 / 改写）。 */
export function refresh() { cache = null; return tut(); }

function urlFlag() {
  try {
    const q = env ? env.url : (typeof location !== 'undefined' ? location.search : '');
    const v = new URLSearchParams(q || '').get('tips');
    return v === '1' ? true : v === '0' ? false : null;
  } catch (e) { return null; }
}
function automated() {
  if (env) return !!env.webdriver;
  try { return !!(typeof navigator !== 'undefined' && navigator.webdriver); } catch (e) { return false; }
}

/** 现在要不要显示新手提示。 */
export function tipsOn() {
  const u = urlFlag();
  if (u != null) return u;
  if (automated()) return false;
  return tut().mode !== 'off';
}
/** 设置里的"开 / 关"（存档值，不看网址 / 测试环境）。 */
export function tipsMode() { return tut().mode; }
export function setTipsMode(on) { const t = tut(); t.mode = on ? 'on' : 'off'; writeTut(t); }
/** 这条提示弹过没有。 */
export function seen(id) { return !!tut().seen[id]; }
/** 记下"弹过了"（只写一次）。 */
export function markSeen(id) {
  const t = tut();
  if (t.seen[id]) return false;
  t.seen[id] = 1;
  writeTut(t);
  return true;
}
/** 重置：全部提示重新弹（不改开关）。 */
export function resetTips() { const t = tut(); t.seen = {}; writeTut(t); }
/** 弹过的条数（设置页显示用）。 */
export function seenCount() { return Object.keys(tut().seen).length; }
/** 该不该弹：开着、没弹过。 */
export function want(id) { return tipsOn() && !seen(id); }
