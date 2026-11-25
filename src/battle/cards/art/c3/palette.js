/* 卡面 C v2 · 色板与光照（技术美术 2026-11-22）。全部 138 张卡共用这一套；颜色一律从设计令牌读，生成器里不写色值。
 * 色板分三层：
 *   1. 角色主色调（tone：light 亮 / main 主 / deep 暗）——取自角色配色：露缇亚 = 银白 + 星蓝（--ch-lutia-cloth-*）；菲尔 = 绯红 + 火橙（--ch-gunner-cloth-* / --ch-gunner-2）；
 *      诺瓦 = 黄铜 + 夜蓝；中性 = 瓷白 + 星光金白；状态 = 瓷白灰；诅咒 = 星蚀紫。用在线描的填色、线下的辉光、主体背后的光。
 *   2. 关键词点缀色（acc）：灼烧橙、刻印蓝、格挡青、引爆金、荆棘绿、易伤红、输送 / 连携星光白——只点在命中点、核心、小面积填色上。
 *   3. 品级仍然只认 RARITY：主线的金 / 白配比在 ink.js 的笔里（--r-<品级>-*），色板不碰品级。
 * 光照规则：光从左上来（LIGHT）；填色是左上亮 → 右下暗的线性渐变；主体背后一团角色色的径向柔光（半径有上限、透明度 ≤ 0.3，不做成光团）；
 *   高光点（星芒）只落在主体的左上缘和命中点；星尘用角色亮色，大小三档。
 * 新角色：在 TONES 里加一行（三个令牌名）。 */
import { rgbOf } from './draw.js';

export const TONES = {
  rin: { light: '--ch-rin-hair-1', main: '--ch-rin-cloth-1', deep: '--ch-rin-cloth-3', glow: '--ch-rin-hair-2' },
  lutia: { light: '--ch-lutia-cloth-1', main: '--ch-lutia-cloth-2', deep: '--ch-lutia-cloth-3', glow: '--c-p1' },
  gunner: { light: '--ch-gunner-cloth-1', main: '--ch-gunner-cloth-2', deep: '--ch-gunner-cloth-3', glow: '--ch-gunner-2' },
  nova: { light: '--gold-bright', main: '--gold', deep: '--ch-nova-cloth-2', glow: '--ch-nova-cloth-1' },
  neutral: { light: '--link', main: '--text-on-indigo-dim', deep: '--indigo-3', glow: '--link' },
  duo: { light: '--ch-lutia-cloth-1', main: '--ch-lutia-cloth-2', deep: '--ch-gunner-cloth-2', glow: '--c-p2', second: 'gunner' },
  status: { light: '--text-on-indigo', main: '--text-on-indigo-dim', deep: '--indigo-3', glow: '--text-on-indigo-dim' },
  curse: { light: '--eclipse', main: '--eclipse', deep: '--indigo-3', glow: '--eclipse' },
};
/** 关键词 → 点缀色令牌（顺序 = 优先级）。 */
export const ACCENTS = [
  ['burn', '--ch-gunner-2', '灼烧橙'], ['mark', '--c-p1', '刻印蓝'], ['block', '--block', '格挡青'], ['det', '--energy', '引爆金'],
  ['thorns', '--buff', '荆棘绿'], ['vuln', '--debuff', '易伤红'], ['transfer', '--link', '输送白'], ['link', '--link', '连携白'], ['load', '--gold-bright', '装填金'],
];
export const LIGHT = [-0.6, -0.8];

export function makePalette(tok) {
  const col = (n) => tok(n) || '#ffffff';
  const tones = {};
  for (const [k, t] of Object.entries(TONES)) tones[k] = { light: col(t.light), main: col(t.main), deep: col(t.deep), glow: col(t.glow), second: t.second || null };
  const acc = {}; for (const [k, n, label] of ACCENTS) acc[k] = { c: col(n), label, token: n };
  return {
    tones, acc,
    toneOf(kitKey, c) { return c && c.type === 'curse' ? tones.curse : tones[kitKey] || tones.neutral; },
    /** 这张卡的点缀色：按关键词优先级取第一个；没有就用角色辉光色。 */
    accentOf(c, tone) { for (const [k] of ACCENTS) if ((c.kw || []).includes(k)) return acc[k].c; return tone.glow; },
    mix(a, b, t) { const A = rgbOf(a), B = rgbOf(b); const h = (v) => ('0' + Math.round(v).toString(16)).slice(-2); return '#' + h(A[0] + (B[0] - A[0]) * t) + h(A[1] + (B[1] - A[1]) * t) + h(A[2] + (B[2] - A[2]) * t); },
  };
}
