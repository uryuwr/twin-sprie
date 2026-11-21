/* cards 模块 · 程序卡图插画注册表（技术美术 · 卡面程序插画 v1，2026-11-21）。
 * 卡 id → 插画画法。glyphs.js 把 ILLUST 并进 GLYPH、把 ILLUST_PAINT 并进 PAINT，之后走程序卡图的同一条烘焙路线（bake.js：程序背景 + 一次性画上去 → webp blob）。
 * 画法签名 (ctx, rng, tier)：ctx 已按 BG_PX 缩放到卡图盒 168×140；tier = RARITY 的 order（越高越精致，和卡框三档对应）。
 * 新卡缺图时 art.test.mjs 会报"没有新卡图"（人物 / 程序 / 双人底图三者之一）。 */
import { LUTIA } from './illust_lutia.js';
import { GUNNER } from './illust_gunner.js';
import { MISC } from './illust_misc.js';
import { resetUse, getUse, setIllustRows, BOXES } from './illust_kit.js';

export { setIllustRows };
const ALL = Object.freeze({ ...LUTIA, ...GUNNER, ...MISC });

/** 卡 id → 插画键（键 = 卡 id；表里只登记程序插画的卡）。 */
export const ILLUST = Object.freeze(Object.fromEntries(Object.keys(ALL).map((id) => [id, id])));
/** 插画键 → 画法（包一层：每次绘制前清零三层计数）。 */
export const ILLUST_PAINT = Object.freeze(Object.fromEntries(Object.entries(ALL).map(([k, fn]) => [k, (x, R, tier) => { resetUse(); fn(x, R, tier == null ? 0 : tier); return getUse(); }])));
/** 插画的中文名（图鉴 / 预览用）。 */
export const ILLUST_NOTE = 'A 风格化二次元：硬边剪影 + 三阶色 + 彩色描边（特效 v2 同口径）';
/** 单测用：最近一次绘制里主体剪影的包围盒（卡图盒坐标）。 */
export function lastBoxes() { const b = BOXES.slice(); BOXES.length = 0; return b; }
