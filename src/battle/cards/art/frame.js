/* cards 模块 · 卡框与卡窗几何（织星白瓷，卡面合成 v1.1 定稿：doc/twin-spire/ui/卡面合成_v1/）。纯函数，返回 SVG 字符串 / 多边形，node 可测。
 * - 类型通道 = 卡窗形状（攻击尖拱 / 技能切角 / 能力圆穹 / 伏星凹角封签）；品级通道 = 卡框结构，按 RARITY 的 order 分档（不按键名写死）：
 *     0 普通：素瓷 + 一根细线；1 罕见：珍珠釉 + 双线口沿 + 三角角花 + 双线窗沿；2 稀有：描金浮雕 + 四角浮雕角花 + 腰刻 + 顶钮 + 金色边光 + 悬停一次性星屑。
 *   颜色一律走 CSS 类（cards.css 的 .ts-card-f*，取 .ts-r-<键> 映射出的 --rc1..4 / --rl 与渐变 url(#ts-card-rg-<键>)）；SVG 属性里不写颜色（UI设计/坑.md #62）。
 * - 层级表（下 → 上）：下层（瓷身 / 口沿 / 角花 / 靛窗）→ 卡窗层（背景 + 人物）→ 窗沿层（窗沿 / 顶钮 / 封签）→ 出框层（人物探出卡窗上沿的部分）
 *     → 顶层（标题条 / 类型图标 / 费用章 / 封印钮 / 双人徽 = 禁区）→ 文字。出框部位压在卡框和窗沿之上；顶层压在人物之上。
 * 坐标全部是卡面 168×236。 */

import { CST_FACE } from '../../../ui/constellations.js';

const f1 = (n) => Math.round(n * 10) / 10;

/** 卡窗形状（卡面坐标）。 */
export const WIN = Object.freeze({
  attack: 'M12,112V44C12,28 52,18 84,12C116,18 156,28 156,44V112Z',
  skill: 'M24,12H144L156,24V112H12V24Z',
  power: 'M12,112V64A72,52 0 0 1 156,64V112Z',
  trap: 'M22,12H146A10,10 0 0 0 156,22V102A10,10 0 0 0 146,112H22A10,10 0 0 0 12,102V22A10,10 0 0 0 22,12Z',
});
const SEAL = 'M26.1,17H141.9A15,15 0 0 0 151,26.1V97.9A15,15 0 0 0 141.9,107H26.1A15,15 0 0 0 17,97.9V26.1A15,15 0 0 0 26.1,17Z';
/** 出框区的上沿（人物探出卡窗时最多到这里；手牌放大后仍在舞台内）。 */
export const POP_TOP = -64;

/* ---------- 卡窗的上沿折线（采样）：出框区 = 上沿以上；卡窗多边形 = 上沿 + 两侧 + 底边 ---------- */
function cubic(p0, p1, p2, p3, n) {
  const o = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    o.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return o;
}
function arcPts(cx, cy, r, a0, a1, n) { const o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; }
const TOP = {
  attack: () => [[12, 44]].concat(cubic([12, 44], [12, 28], [52, 18], [84, 12], 16), cubic([84, 12], [116, 18], [156, 28], [156, 44], 16)),
  skill: () => [[12, 24], [24, 12], [144, 12], [156, 24]],
  power: () => { const o = []; for (let i = 0; i <= 32; i++) { const a = Math.PI * (1 - i / 32); o.push([84 + 72 * Math.cos(a), 64 - 52 * Math.sin(a)]); } return o; },
  trap: () => arcPts(12, 12, 10, 90, 0, 6).concat(arcPts(156, 12, 10, 180, 90, 6)),
};
const BOTTOM = {
  attack: [[156, 112], [12, 112]], skill: [[156, 112], [12, 112]], power: [[156, 112], [12, 112]],
  trap: () => arcPts(156, 112, 10, 270, 180, 6).concat(arcPts(12, 112, 10, 0, -90, 6)),
};
const memo = new Map();
const once = (k, fn) => { if (!memo.has(k)) memo.set(k, Object.freeze(fn())); return memo.get(k); };
/** 卡窗多边形（判定"在窗内"用）。 */
export function winPoly(T) {
  T = TOP[T] ? T : 'skill';
  return once('w' + T, () => { const b = BOTTOM[T]; return TOP[T]().concat(typeof b === 'function' ? b() : b); });
}
/** 出框区多边形：卡窗上沿以上、两侧对齐卡窗竖边，一直到 POP_TOP。接缝正好是卡窗上沿，人物在两层之间没有重叠也没有缝。 */
export function popPoly(T) {
  T = TOP[T] ? T : 'skill';
  return once('p' + T, () => { const t = TOP[T](); return t.concat([[156, POP_TOP], [12, POP_TOP]]); });
}
/** 出框层的渲染裁切：上沿向卡窗内收 SEAM，比 popPoly 多出一条窄带。人物在这条带里两层像素相同，出框层盖住窗沿描线
 *  和两层裁切的抗锯齿接缝（否则人物身上会横着一道靛蓝 / 描金细线）。fit / 取景判定仍用 popPoly。 */
export const SEAM = 4;
export function popClip(T) {
  T = TOP[T] ? T : 'skill';
  return once('c' + T, () => TOP[T]().map((p) => [p[0], p[1] + SEAM]).concat([[156, POP_TOP], [12, POP_TOP]]));   // 竖直下移：凹角封签的折线也不会自交
}
export const polyPath = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + f1(p[0]) + ',' + f1(p[1])).join('') + 'Z';

/** 点在多边形内（射线法）。 */
export function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** 禁区（层级在人物之上的信息部件）：人物关键部位不许落进来。 */
export function keepOut(T, duo) {
  const z = [{ n: '费用章', c: [21, 21, 17.5] }, { n: '标题条', r: [5, 113, 158, 25] }, { n: '说明区', r: [7.5, 138, 153, 98] }];
  if (T === 'trap') z.push({ n: '封印钮', c: [147, 21, 10.5] });
  if (duo) z.push({ n: '双人徽', r: [66.5, 12, 35, 14] });
  z.push({ n: '星座徽', c: [CST_FACE.cx, CST_FACE.cy, CST_FACE.d / 2 + 1.5] });   // 流派星座徽章（src/ui/constellations.js CST_FACE；没有流派的卡也留着，取景统一）
  return z;
}
export const inZone = (z, x, y) => (z.c ? Math.hypot(x - z.c[0], y - z.c[1]) < z.c[2] : x > z.r[0] && x < z.r[0] + z.r[2] && y > z.r[1] && y < z.r[1] + z.r[3]);

/* ---------- 卡框 SVG ---------- */
const S4 = (cx, cy, s) => { const k = s * 0.26; return `M${f1(cx)},${f1(cy - s)}L${f1(cx + k)},${f1(cy - k)}L${f1(cx + s)},${f1(cy)}L${f1(cx + k)},${f1(cy + k)}L${f1(cx)},${f1(cy + s)}L${f1(cx - k)},${f1(cy + k)}L${f1(cx - s)},${f1(cy)}L${f1(cx - k)},${f1(cy - k)}Z`; };
function dialTicks(cx, cy, r, n, cls) {
  let d = '';
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, L = i % 4 === 0 ? 3.4 : 1.8; d += `M${f1(cx + (r - L) * Math.cos(a))},${f1(cy + (r - L) * Math.sin(a))}L${f1(cx + r * Math.cos(a))},${f1(cy + r * Math.sin(a))}`; }
  return `<path class="${cls}" d="${d}"/>`;
}
/** 类型图标（线稿，颜色 = --tc）。 */
export const TYPE_ICON = Object.freeze({
  attack: '<path class="f" d="M19.6 4.4L19.3 8.3L10.7 16.9L7.1 13.3L15.7 4.7Z"/><path d="M5.8 12L12 18.2M8.5 15.5L4.4 19.6"/>',
  skill: '<path d="M12 3.4L19.2 12L12 20.6L4.8 12Z"/><path class="f" d="M12 8L15.3 12L12 16L8.7 12Z" opacity=".7"/>',
  power: '<circle cx="12" cy="12" r="7.8"/><circle class="f" cx="12" cy="12" r="3.2"/>',
  trap: '<circle cx="12" cy="12" r="8.2"/><path d="M7.6 9H16.4L12 16.6Z"/>',
  curse: '<path d="M12 3.8A8.2 8.2 0 1 0 19.6 9"/><path d="M14.5 4.6L12.6 9.4L15.6 11.6L13 16.4"/>',   // 诅咒（v1.4）：缺口环 + 裂纹
});
/** 没有专属卡窗的类型（诅咒等）用切角窗：类型靠图标和类型字区分。 */
export const winType = (t) => (WIN[t] ? t : 'skill');
const CORNERS = [[164, 4, -1, 1], [4, 232, 1, -1], [164, 232, -1, -1], [4, 4, 1, 1]];   // 右上、左下、右下、左上（左上在费用章下面，只有稀有画）
function cornerOrn(tier) {
  if (tier === 1) return '<path class="ts-card-fo1" d="M3,21V7Q3,3 7,3H21"/><path class="ts-card-fo2" d="M8,24Q8,8 24,8"/><path class="ts-card-fof" d="M7,4.2L9.8,7L7,9.8L4.2,7Z"/>';
  if (tier >= 2) return '<path class="ts-card-fo1 ts-card-fow" d="M2.6,26V7Q2.6,2.6 7,2.6H26"/><path class="ts-card-foh" d="M3.5,22V7.6Q3.5,3.5 7.6,3.5H22"/>' +
    '<path class="ts-card-fo2" d="M8.5,28Q8.5,8.5 28,8.5"/><path class="ts-card-fo2" d="M12.5,23q0,-10.5 10.5,-10.5"/>' +
    `<path class="ts-card-fof2" d="${S4(8, 8, 4.6)}"/><circle class="ts-card-fc" cx="8" cy="8" r="1.1"/>`;
  return '';
}
const RIM = (cls, i, r) => `<rect class="${cls}" x="${i}" y="${i}" width="${168 - 2 * i}" height="${236 - 2 * i}" rx="${r}"/>`;

/** 下层：瓷身、釉光、说明底、口沿（分档）、角花、靛窗。 */
export function frameLower(T, tier) {
  T = WIN[T] ? T : 'skill';
  let s = '<rect class="ts-card-fb" x=".5" y=".5" width="167" height="235" rx="9"/>';
  if (tier >= 1) s += '<rect class="ts-card-fsh" x=".5" y=".5" width="167" height="235" rx="9"/>';
  s += '<rect class="ts-card-fd" x="7.5" y="140" width="153" height="88" rx="3"/>' + RIM('ts-card-fg', 1.6, 8);
  if (tier <= 0) s += RIM('ts-card-fr', 4, 6.5);
  else s += RIM('ts-card-fr ts-card-frw', 4, 6.5) + RIM('ts-card-frg', 4, 6.5);
  if (tier >= 2) s += RIM('ts-card-frh', 2.1, 7.8) + RIM('ts-card-frl', 5.9, 5.2) + RIM('ts-card-fr2', 8.2, 4) + '<path class="ts-card-fn" d="M4,96V112M164,96V112M4,150V166M164,150V166"/>';
  if (tier >= 1) CORNERS.forEach(([x, y, sx, sy], i) => { if (i < 3 || tier >= 2) s += `<g transform="translate(${x},${y}) scale(${sx},${sy})">${cornerOrn(tier)}</g>`; });
  return s + `<path class="ts-card-fw" d="${WIN[T]}"/>`;
}
/** 窗沿层：伏星虚线封签、窗沿（分档）、稀有顶钮、底菱。压在卡窗里的人物之上，在出框部位之下。 */
export function frameUp(T, tier) {
  T = WIN[T] ? T : 'skill';
  let s = T === 'trap' ? `<path class="ts-card-fse" d="${SEAL}"/>` : '';
  s += `<path class="ts-card-fwr${tier > 0 ? ' ts-card-fwrw' : ''}" d="${WIN[T]}"/>` + (tier > 0 ? `<path class="ts-card-fwrg" d="${WIN[T]}"/>` : '');
  if (tier >= 2) s += '<path class="ts-card-ffi" d="M84,.8L90,5L84,9.2L78,5Z"/><circle class="ts-card-fc" cx="84" cy="5" r="1.5"/>';
  return s + '<path class="ts-card-fft" d="M79,232.4L84,229.2L89,232.4L84,235.6Z"/>';
}
/** 顶层：标题条、类型图标、费用章、封印钮、双人徽（= 禁区，压在人物之上）。 */
export function frameTop(T, duo) {
  const icon = TYPE_ICON[T] || TYPE_ICON.skill;
  T = winType(T);
  let s = '<path class="ts-card-frb" d="M5,113H163L158.5,125.5L163,138H5L9.5,125.5Z"/><path class="ts-card-frbl" d="M11,115.8H157M11,135.2H157"/>';
  s += `<g class="ts-card-ic ts-card-tic" transform="translate(13.4,118.3) scale(.6)">${icon}</g>`;
  s += `<circle class="ts-card-mo" cx="21" cy="21" r="16.5"/>${dialTicks(21, 21, 15.4, 24, 'ts-card-mt')}<circle class="ts-card-mi" cx="21" cy="21" r="11.4"/>`;
  if (T === 'trap') s += `<circle class="ts-card-sb" cx="147" cy="21" r="9.5"/><g class="ts-card-ic ts-card-sic" transform="translate(140.6,14.6) scale(.533)">${TYPE_ICON.trap}</g>`;
  if (duo) s += '<rect class="ts-card-dp" x="66.5" y="12" width="35" height="14" rx="7"/><circle class="ts-card-d1" cx="80.5" cy="19" r="4.4"/><circle class="ts-card-d2" cx="87.5" cy="19" r="4.4"/><path class="ts-card-d1" d="M84.8,20.1A4.4,4.4 0 0 1 82.7,22.8"/>';
  return s;
}
/** 稀有星屑（沿口沿 7 颗小星，平时透明；悬停时 CSS 一次性动画）。 */
export const DUST_SVG = '<svg class="ts-card-dust" viewBox="0 0 168 236" width="168" height="236" aria-hidden="true">' +
  [[30, 4], [118, 4], [164, 62], [164, 176], [96, 232], [4, 196], [4, 70]].map(([x, y], i) => `<path style="animation-delay:${i * 70}ms" d="${S4(x, y, 5.5)}"/>`).join('') + '</svg>';

/** 兼容旧接口：整张卡框（下层 + 窗沿层 + 顶层）。key 只用于测试 / 外部预览（颜色由 .ts-r-<key> 类给）。 */
export function frameSVG(key, tier, trap) {
  const T = trap ? 'trap' : 'attack';
  return `<svg viewBox="0 0 168 236" aria-hidden="true" data-rk="${key}">${frameLower(T, tier)}${frameUp(T, tier)}${frameTop(T, false)}</svg>`;
}
