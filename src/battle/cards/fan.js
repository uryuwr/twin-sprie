/* cards 模块 · 手牌扇形布局与几何（纯函数，不碰 DOM；node 单测见 _test/cards.test.mjs）。
 * 坐标一律是 1600×900 设计坐标；位置来源是 layout.js 的 HUD.hand / HUD.card / HUD.hover。
 *
 * 扇形的硬约束（制作人：卡与卡不能遮住说明文字）：
 *   - 相邻两张牌的重叠宽度 ≤ 说明文字的左右留白（FAN.textPad × 缩放），后一张只压住前一张说明区的空白边。
 *   - 放不下时先把整手牌等比缩小（不低于 FAN.minScale）；缩到下限仍放不下（9–10 张）才允许压住文字边缘，
 *     这时悬停那张会放大到最上层、两侧的牌让开，仍然读得到。
 *   - 悬停 / 选中的牌放大 1.3×（尺寸 = HUD.hover），底边停在 HUD.hover 底、顶边不高于 HUD.hover.y（y 540）；
 *     它不横移（指针不会因此滑出它），两侧的牌按"放大牌只压住邻牌留白"让开。
 *   - 扇形只有很轻的弧度与旋转：旋转绕底边中点，相邻牌在说明区高度上的横向偏差 < 2px（已含在 textPad 的余量里）。
 */

/** 扇形参数（不是坐标；坐标在 layout.js）。 */
export const FAN = Object.freeze({
  gap: 4,          // 放得下时相邻两张之间的空隙
  textPad: 10,     // 说明文字左右留白（cards.css 说明区左右内边距 12，留 2px 给旋转）
  minScale: 0.82,  // 手牌太多时整体缩小的下限（再小正文就低于 12px）
  rotStep: 1.4,    // 每偏离中心一张转多少度
  rotMax: 6,
  arc: 0.6,        // 弧度：偏离中心 k 张，底边下沉 arc·k²
  arcMax: 12,
  bottomPad: 2,    // 静止的牌底边距屏幕底的距离（再加弧度下沉 arcMax，最外侧也不出屏）
  raise: 30,       // 选中后进入"瞄准"（缩回原位）时抬高多少
});

const f1 = (n) => Math.round(n * 10) / 10;
const f3 = (n) => Math.round(n * 1000) / 1000;

/**
 * 牌的 transform（transform-origin 为底边中点）。
 * @param {number} x   底边中点 x
 * @param {number} by  底边 y
 */
export function slotTf(x, by, rot, sc, cw, ch) {
  return 'translate(' + f1(x - cw / 2) + 'px,' + f1(by - ch) + 'px) rotate(' + f1(rot) + 'deg) scale(' + f3(sc) + ')';
}

/** 静止扇形的缩放与间距。 */
export function fanMetrics(n, aw, cw) {
  const P = FAN;
  if (n <= 1) return { s: 1, step: 0 };
  let s = 1;
  let step = Math.min((aw - cw) / (n - 1), cw + P.gap);
  if (cw - step > P.textPad) {
    // 放不下：等比缩小到"重叠 = 留白"为止
    s = aw / (n * cw - (n - 1) * P.textPad);
    if (s > 1) s = 1;
    if (s < P.minScale) s = P.minScale;
    step = Math.min((aw - cw * s) / (n - 1), cw * s + P.gap);
  }
  return { s: s, step: step };
}

/**
 * 计算整手牌的位置。out 是调用方持有、反复复用的数组（热路径不 new）；out[i] 会被补成 {x, by, rot, sc, z, big, raised}。
 * @param {number} n
 * @param {Object} o
 *   o.ax, o.aw            手牌区（HUD.hand）横向范围
 *   o.cw, o.ch            牌的原始尺寸（HUD.card）
 *   o.bottom              静止牌底边（未下沉）
 *   o.bigScale, o.bigBottom   放大牌的缩放（HUD.hover.w / cw）与底边（HUD.hover.y + h）
 *   o.hoverIdx            悬停的下标（-1 无）
 *   o.selIdx              选中的下标（-1 无）
 *   o.selMode             'big' 选中放大 | 'raised' 瞄准中（缩回原位、略抬高）| null
 * @returns {{s: number, step: number}}
 */
export function fanLayout(n, o, out) {
  const P = FAN;
  const m = fanMetrics(n, o.aw, o.cw);
  const s = m.s, step = m.step;
  const cx0 = o.ax + o.aw / 2;
  for (let i = 0; i < n; i++) {
    let it = out[i];
    if (!it) it = out[i] = { x: 0, by: 0, rot: 0, sc: 1, z: 1, big: false, raised: false };
    const off = i - (n - 1) / 2;
    let rot = off * P.rotStep;
    if (rot > P.rotMax) rot = P.rotMax; else if (rot < -P.rotMax) rot = -P.rotMax;
    let arc = P.arc * off * off;
    if (arc > P.arcMax) arc = P.arcMax;
    it.x = cx0 + off * step;
    it.by = o.bottom + arc;
    it.rot = rot;
    it.sc = s;
    it.z = i + 1;
    it.big = false;
    it.raised = false;
  }
  const sel = o.selIdx >= 0 && o.selIdx < n ? o.selIdx : -1;
  const hov = o.hoverIdx >= 0 && o.hoverIdx < n ? o.hoverIdx : -1;
  if (sel >= 0 && o.selMode === 'big') bigify(out[sel], o, 90);
  if (sel >= 0 && o.selMode === 'raised') {
    const it = out[sel];
    it.by -= P.raise; it.rot = 0; it.raised = true; it.z = 90;
  }
  if (hov >= 0) bigify(out[hov], o, 100);
  // 让位：以悬停那张为锚（没有悬停时以放大的选中牌为锚），锚不动，向两侧逐张推开
  const a = hov >= 0 ? hov : (sel >= 0 && o.selMode === 'big' ? sel : -1);
  if (a >= 0 && n > 1) {
    const pad = P.textPad * s;
    for (let i = a + 1; i < n; i++) out[i].x = out[i - 1].x + need(out[i - 1], out[i], o.cw, s, step, pad);
    for (let i = a - 1; i >= 0; i--) out[i].x = out[i + 1].x - need(out[i], out[i + 1], o.cw, s, step, pad);
  }
  return m;
}

function bigify(it, o, z) {
  it.big = true;
  it.raised = false;
  it.sc = o.bigScale;
  it.by = o.bigBottom;
  it.rot = 0;
  it.z = z;
}

/* 相邻两张中心距：其中一张放大时，保证放大牌只压住邻牌说明区的留白。 */
function need(a, b, cw, s, step, pad) {
  if (!a.big && !b.big) return step;
  const wa = cw * a.sc, wb = cw * b.sc;
  const d = (wa + wb) / 2 - pad;
  return d > step ? d : step;
}

/** 某张牌（按布局结果）的设计坐标矩形（不含旋转，用于提示、箭头起点、命中保留区）。 */
export function slotRect(it, cw, ch) {
  const w = cw * it.sc, h = ch * it.sc;
  return { x: it.x - w / 2, y: it.by - h, w: w, h: h };
}

/**
 * 瞄准箭头：二次贝塞尔，从牌顶到目标；控制点在两端中点上方 lift 处。
 * 返回路径与箭头三角形（都已按 0.1 取整，字符串稳定，便于写入缓存比较）。
 */
export function arrowGeom(x0, y0, x1, y1, lift) {
  const cx = (x0 + x1) / 2, cy = Math.min(y0, y1) - lift;
  // 末端切线方向 = 终点 − 控制点
  let dx = x1 - cx, dy = y1 - cy;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  dx /= len; dy /= len;
  const L = 16, Wd = 8;                // 箭头长、半宽
  const bx = x1 - dx * L, by = y1 - dy * L;   // 箭头底边中点（线停在这里，不穿出箭头尖）
  const px = -dy * Wd, py = dx * Wd;
  return {
    d: 'M' + f1(x0) + ' ' + f1(y0) + ' Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(bx) + ' ' + f1(by),
    head: f1(x1) + ',' + f1(y1) + ' ' + f1(bx + px) + ',' + f1(by + py) + ' ' + f1(bx - px) + ',' + f1(by - py),
  };
}

/** 搭档"预备中"的虚线：从迷你牌到目标，略向上拱（不做流动动画）。 */
export function prepLineD(x0, y0, x1, y1) {
  const cx = (x0 + x1) / 2, cy = Math.min(y0, y1) - 40;
  return 'M' + f1(x0) + ' ' + f1(y0) + ' Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(x1) + ' ' + f1(y1);
}

/** 点是否落在矩形里（可带向外扩的边距）。 */
export function inRect(x, y, r, pad) {
  pad = pad || 0;
  return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}
