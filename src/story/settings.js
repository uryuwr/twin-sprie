/* 剧情演出 · 设置档（剧情演出岗 2026-11-21）：设置 → 显示 → "剧情"：完整 / 精简 / 跳过。
 *   full  完整（缺省）：全部台词、插画页、舞台演出
 *   brief 精简：只留关键句（数据里的 K / NK）、带 k 的插画页、标题卡、选择支与结局投票；没有关键句的段落直接算看完
 *   skip  跳过：不放剧情（结局投票照常出现：它是两人的决定，不是演出）
 * 存 localStorage 'ts.story'；URL ?story=full|brief|skip 临时覆盖（同 render/cutin/settings.js 的写法）。只影响本机怎么看，不进 run（联机两端各看各的档）。 */
export const STORY_KEY = 'ts.story';
export const STORY_META = 'ts_story_meta_v1';   // 本机：达成过的结局 { endings: ['home'|'stay'|'pact'] }（局外解锁尾声 / 插画用；不进 run）
export const STORY_MODES = Object.freeze(['full', 'brief', 'skip']);
export const STORY_MODE_LABEL = Object.freeze({ full: '完整', brief: '精简', skip: '跳过' });
const subs = new Set();
let override = null;

function store() { try { return globalThis.localStorage || null; } catch (e) { return null; } }
export function getStoryMode() {
  if (override == null) {
    override = '';
    try { const m = /(?:^|[?&])story=(full|brief|skip)(?:&|$)/.exec(String((globalThis.location && globalThis.location.search) || '').slice(1)); if (m) override = m[1]; } catch (e) { /* */ }
  }
  if (override) return override;
  const s = store(), v = s ? s.getItem(STORY_KEY) : null;
  return STORY_MODES.includes(v) ? v : 'full';
}
export function setStoryMode(m) {
  if (!STORY_MODES.includes(m)) return getStoryMode();
  override = '';
  const s = store(); if (s) { try { s.setItem(STORY_KEY, m); } catch (e) { /* */ } }
  for (const fn of subs) { try { fn(m); } catch (e) { /* */ } }
  return m;
}
export function onStoryMode(fn) { subs.add(fn); return () => subs.delete(fn); }
/** 测试用：清掉 URL 覆盖的缓存（node 单测换 location 时）。 */
export function _resetStoryOverride() { override = null; }

/* 文字出现方式：逐字（缺省）/ 整句。存 localStorage 'ts.story.type'。 */
export const STORY_TYPE_KEY = 'ts.story.type';
export const STORY_TYPES = Object.freeze(['char', 'line']);
export const STORY_TYPE_LABEL = Object.freeze({ char: '逐字', line: '整句' });
export function getStoryTyping() { const s = store(), v = s ? s.getItem(STORY_TYPE_KEY) : null; return STORY_TYPES.includes(v) ? v : 'char'; }
export function setStoryTyping(m) { if (!STORY_TYPES.includes(m)) return getStoryTyping(); const s = store(); if (s) { try { s.setItem(STORY_TYPE_KEY, m); } catch (e) { /* */ } } return m; }
