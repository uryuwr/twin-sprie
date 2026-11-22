/* 浮层避让（局内 UI 岗 2026-11-22，合体技引导 v2 · Q3，制作人定 B）：浮签 / 关键词说明 / 啾比气泡不进"保护区"。
 * 保护区 = 首领战里星位盘 + 首领 + 意图牌一块（由星位盘视图登记到 services.guard，见 src/battle/hud/guard.js）。
 * 纯函数（node 单测）：调用方先按自己的习惯排好候选位置，这里挑第一个"放得下且不碰保护区"的；都不行就贴着保护区外侧另找（左 → 右 → 下 → 上）。 */

/** 矩形相交（边贴边不算）。 */
export const hits = (x, y, w, h, z) => x < z.x + z.w && x + w > z.x && y < z.y + z.h && y + h > z.y;
export const hitsAny = (x, y, w, h, list) => { if (!list) return false; for (let i = 0; i < list.length; i++) if (hits(x, y, w, h, list[i])) return true; return false; };

/**
 * @param {Array<{x, y, ok, side}>} cands  调用方的候选（按优先级排好；ok = 放得进可用区域）
 * @param {number} w  @param {number} h   浮层尺寸
 * @param {Array<{x,y,w,h}>|null} avoid    保护区
 * @param {{x0, y0, x1, y1}} area          可用区域
 * @param {{x,y,w,h}} r                    锚点矩形（贴保护区外侧时用它的高度 / 中线对齐）
 * @param {number} gap
 * @returns {{x, y, side}|null}  null = 没有保护区或没有合适位置（调用方用自己的老规则）
 */
export function avoidPick(cands, w, h, avoid, area, r, gap) {
  if (!avoid || !avoid.length) return null;
  for (const c of cands) if (c.ok && !hitsAny(c.x, c.y, w, h, avoid)) return { x: c.x, y: c.y, side: c.side };
  const cx = (x) => Math.max(area.x0, Math.min(area.x1 - w, x));
  const cy = (y) => Math.max(area.y0, Math.min(area.y1 - h, y));
  for (const z of avoid) {
    const more = [
      { side: 'left', x: z.x - gap - w, y: cy(r.y), ok: z.x - gap - w >= area.x0 },
      { side: 'right', x: z.x + z.w + gap, y: cy(r.y), ok: z.x + z.w + gap + w <= area.x1 },
      { side: 'below', x: cx(r.x + r.w / 2 - w / 2), y: z.y + z.h + gap, ok: z.y + z.h + gap + h <= area.y1 },
      { side: 'above', x: cx(r.x + r.w / 2 - w / 2), y: z.y - gap - h, ok: z.y - gap - h >= area.y0 },
    ];
    for (const c of more) if (c.ok && !hitsAny(c.x, c.y, w, h, avoid)) return { x: c.x, y: c.y, side: c.side };
  }
  return null;
}
