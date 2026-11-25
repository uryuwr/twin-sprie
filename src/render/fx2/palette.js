/* fx2 · 渐变条配色（游戏版）：每行 0 = 描边 / 暗托色（有色相的深色，不是纯黑）… 1 = 芯白。
 * 颜色只从 vfx 色板来（色板由令牌现算：stage.js paletteFromTokens），行号是母题与着色器的固定契约。 */
export const R = Object.freeze({ star: 0, gold: 1, fire: 2, rose: 3, block: 4, thread: 5, smoke: 6, smokeWarm: 7, p1: 8, p2: 9, vuln: 10, moon: 11, ink: 12, ember: 13, slash: 14, weak: 15,
  // 敌人 / 首领出招的色系（特效 v2 · 敌人母题，2026-11-21）：都和 1P 青、2P 琥珀拉开色相 ≥ 40°（vfx.test 核对），颜色只来自令牌 --fx-foe-*
  foeWarn: 16, foeVoid: 17, foeFrost: 18, foeFlame: 19, foeEarth: 20, foeSun: 21, foeSpore: 22, foeWind: 23, foeAbyss: 24,
  // 凛的冰（特效美术 2026-11-23）：ice / iceLt 走 --ice-*（冰蓝）。plate（27）是霜甲，走 --plate-*，不跟冰蓝。
  ice: 25, iceLt: 26, plate: 27 });
/** 敌人色系键（vfx 色板键）→ 渐变条行。 */
export const FOE_ROWS = Object.freeze({ foeWarn: R.foeWarn, foeVoid: R.foeVoid, foeFrost: R.foeFrost, foeFlame: R.foeFlame, foeEarth: R.foeEarth, foeSun: R.foeSun, foeSpore: R.foeSpore, foeWind: R.foeWind, foeAbyss: R.foeAbyss });

const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const W = [1, 1, 1];
/** 深一档（同 vfx.js deepen）：离灰度拉开 1.35 倍、亮度 × 0.8。 */
const deep = (c) => { const g = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114; return c.map((v) => Math.max(0, Math.min(1, (g + (v - g) * 1.35) * 0.8))); };
/** 深色描边色：往深空靛拉、保留色相（A 风格"彩色描边"）。 */
const line = (c, ink, k) => mix(mix(c, [0, 0, 0], 0.55), ink, k == null ? 0.35 : k);

/** P = vfx 色板（defaultPalette / paletteFromTokens 的结果）→ 16 行 stops。 */
export function rowsFromPalette(P) {
  const ink = P.ink || [0.114, 0.133, 0.271];
  const c1 = P.star0, glow = P.star2, sdeep = P.starDeep, lgold = P.starGold;
  const f1 = P.fire1, f2 = P.fire2, f3 = P.fire3, f4 = P.fire4 || P.fire3;
  const gold = P.neutral || [0.69, 0.54, 0.25];
  const rows = [];
  rows[R.star] = [[0, line(sdeep, ink, 0.4)], [0.2, mix(ink, sdeep, 0.6)], [0.42, sdeep], [0.66, mix(sdeep, glow, 0.75)], [0.84, mix(glow, c1, 0.5)], [1, c1]];
  rows[R.gold] = [[0, line(gold, ink, 0.3)], [0.25, mix(gold, [0.45, 0.32, 0.12], 0.4)], [0.55, gold], [0.8, mix(gold, [1, 0.93, 0.7], 0.6)], [1, mix([1, 0.97, 0.88], W, 0.4)]];
  rows[R.fire] = [[0, line(f4, [0.3, 0.04, 0.12], 0.3)], [0.18, f4], [0.4, f3], [0.64, f2], [0.84, mix(f2, f1, 0.6)], [1, f1]];
  rows[R.rose] = [[0, line(f4, ink, 0.25)], [0.25, mix(f4, f3, 0.55)], [0.55, f3], [0.8, mix(f3, f1, 0.55)], [1, mix(f1, W, 0.4)]];
  rows[R.block] = [[0, line(P.blockD || P.block, ink, 0.35)], [0.3, P.blockD || P.block], [0.62, P.block], [0.85, mix(P.block, W, 0.55)], [1, mix(P.block, W, 0.85)]];
  rows[R.thread] = [[0, line(gold, ink, 0.4)], [0.3, mix(gold, [0.45, 0.32, 0.12], 0.3)], [0.6, mix(gold, [1, 0.9, 0.6], 0.6)], [0.85, mix([1, 0.93, 0.72], c1, 0.6)], [1, c1]];
  rows[R.smoke] = [[0, mix(ink, sdeep, 0.15)], [0.35, mix(ink, [0.62, 0.66, 0.78], 0.55)], [0.7, [0.74, 0.78, 0.88]], [1, [0.92, 0.94, 0.98]]];
  rows[R.smokeWarm] = [[0, line(f4, ink, 0.4)], [0.35, mix(f4, [0.52, 0.42, 0.48], 0.5)], [0.7, [0.7, 0.58, 0.58]], [1, [0.9, 0.82, 0.78]]];
  rows[R.p1] = [[0, line(P.p1, ink, 0.45)], [0.3, P.p1D || P.p1], [0.6, P.p1], [1, mix(P.p1, W, 0.7)]];
  rows[R.p2] = [[0, line(P.p2, ink, 0.3)], [0.3, P.p2D || P.p2], [0.6, P.p2], [1, mix(P.p2, W, 0.7)]];
  rows[R.vuln] = [[0, line(P.vuln, ink, 0.35)], [0.3, P.vulnD || P.vuln], [0.6, P.vuln], [1, mix(P.vuln, W, 0.7)]];
  rows[R.moon] = [[0, line(sdeep, ink, 0.45)], [0.25, [0.47, 0.56, 0.82]], [0.46, [0.76, 0.79, 0.9]], [0.68, mix(lgold, c1, 0.55)], [1, c1]];
  rows[R.ink] = [[0, mix(ink, [0, 0, 0], 0.3)], [1, ink]];
  rows[R.ember] = [[0, line(f4, ink, 0.3)], [0.4, f3], [0.75, f2], [1, f1]];
  rows[R.slash] = [[0, line(P.slashD || P.slash, ink, 0.35)], [0.3, P.slashD || P.slash], [0.6, P.slash], [0.85, mix(P.slash, P.hit, 0.6)], [1, P.hit]];
  rows[R.weak] = [[0, line(P.weak, ink, 0.4)], [0.4, mix(P.weak, ink, 0.25)], [0.7, P.weak], [1, mix(P.weak, W, 0.6)]];
  // 雪花：薄处和受光面近白，厚处 / 暗边才是冰川蓝。不掺墨。0 描边、0.22 暗面、0.30 起进入雪面。霜甲 plate 仍是钢灰。
  const i2 = P.ice2 || [0.494, 0.714, 0.902], i3 = P.ice3 || [0.290, 0.565, 0.784];
  const pale = [0.831, 0.922, 0.973]; // #d4ebf8 臂身
  const face = [0.957, 0.976, 0.992]; // #f4f9fd 受光雪面
  rows[R.ice] = [[0, i3], [0.22, i2], [0.30, pale], [0.48, face], [0.78, face], [1, W]];
  rows[R.iceLt] = [[0, mix(i3, i2, 0.45)], [0.22, mix(i2, pale, 0.55)], [0.46, face], [1, W]];
  const a1 = P.plate1 || [0.894, 0.914, 0.937], a2 = P.plate2 || [0.545, 0.592, 0.651], a3 = P.plate3 || [0.290, 0.333, 0.392];
  rows[R.plate] = [[0, line(a3, ink, 0.35)], [0.22, mix(a3, ink, 0.15)], [0.46, a3], [0.70, a2], [0.88, mix(a2, a1, 0.45)], [1, a1]];
  // 敌人色系：描边 = 深一档往靛拉；三阶取 .337 / .57 / .80 落在 深 / 主 / 亮；芯近白（只在热处出现）
  for (const k in FOE_ROWS) {
    const c = P[k] || P.slash, d = deep(c);
    rows[FOE_ROWS[k]] = [[0, line(d, ink, 0.38)], [0.22, mix(d, ink, 0.22)], [0.45, d], [0.68, c], [0.86, mix(c, W, 0.55)], [1, mix(c, W, 0.88)]];
  }
  return rows;
}
