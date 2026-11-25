/* 卡面 C「徽记线描」· 笔与几何（技术美术 2026-11-22）
 * 笔 = 品级的线条语言。品级键名与顺序只认 src/core 的 RARITY（order 0 / 1 / 2…），颜色只从设计令牌读：
 *   --r-<品级键>-1..4（口沿材质四色标）、--text-on-indigo（瓷白线）、--indigo / --indigo-2（靛釉卡窗）、--t-<卡种>（卡种色，只做底光）。
 * 线条层次（"金 / 白配比"）：
 *   order 0（普通）：瓷白单线 + 锡银细线，没有金；
 *   order 1（罕见）：泥金主线 + 线芯一道瓷白发丝（双层线），辅线瓷白；金白约各半；
 *   order 2（稀有）：赤金主线带一圈金晕 + 浅金线芯，辅线也是金；金占大头。
 * 所有部件都在"局部坐标"里画（朝 +x 的长条部件长度 = 1；圆形部件半径 = 1），模板用 push(x, y, 角度, 尺寸) 摆放；
 * 线宽按当前累计缩放换算，摆多大线都一样粗。卡窗坐标 168×140（露出来的是 x 12–156、y 12–112）。 */

export function readTokens(doc) {
  const cs = doc.defaultView.getComputedStyle(doc.documentElement);
  return (name) => cs.getPropertyValue(name).trim();
}

/** 颜色串 → [r, g, b]（只认 #rrggbb / #rgb；令牌里都是这两种）。 */
export function rgbOf(c) {
  c = String(c || '').trim();
  if (c[0] !== '#') return [255, 255, 255];
  if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
const FN = 'rgba' + '(';
export const rgba = (c, a) => { const [r, g, b] = rgbOf(c); return FN + r + ',' + g + ',' + b + ',' + a + ')'; };

/**
 * 建一支笔。tok = 令牌读取函数；rk = 品级键（RARITY 的键）；order = RARITY[rk].order。
 * @returns 笔对象：main / sub / hi / fill / dot / star / push / pop；lv = 品级档（0..2，超出按 2）；up = 是否升级版
 */
export function makePen(x, tok, rk, order, up) {
  const lv = Math.max(0, Math.min(2, order | 0));
  const R = (n) => tok('--r-' + rk + '-' + n);
  const white = tok('--text-on-indigo') || '#f3eee3';
  const C = [
    { main: white, inner: null, glow: null, sub: R(3), subA: 0.75, hi: R(1), fillA: 0.07, w: 1.15 },
    { main: R(3), inner: white, glow: null, sub: white, subA: 0.7, hi: R(1), fillA: 0.11, w: 1.3 },
    { main: R(3), inner: R(1), glow: R(2), sub: R(3), subA: 0.85, hi: R(1), fillA: 0.16, w: 1.45 },
  ][lv];
  const P = {
    x, lv, up: !!up, k: 1, stack: [], col: C, white,
    /** 主线：部件轮廓。 */
    main(wk) {
      const w = (wk || 1) * C.w / P.k;
      x.save();
      if (C.glow) { x.shadowColor = rgba(C.glow, 0.85); x.shadowBlur = 5; }
      x.lineWidth = w; x.strokeStyle = C.main; x.stroke();
      x.restore();
      if (C.inner) { x.lineWidth = w * 0.34; x.strokeStyle = rgba(C.inner, 0.9); x.stroke(); }
    },
    /** 辅线：动势线、环、星座连线。 */
    sub(a, wk) { x.lineWidth = (wk || 1) * 0.62 / P.k; x.strokeStyle = rgba(C.sub, (a == null ? 1 : a) * C.subA); x.stroke(); },
    /** 细节发丝线（刃脊、弹膛纹）。 */
    hi(a, wk) { x.lineWidth = (wk || 1) * 0.42 / P.k; x.strokeStyle = rgba(C.hi, a == null ? 0.8 : a); x.stroke(); },
    /** 面：极淡的主色填充（让剪影立住，但还是线描）。 */
    fill(a) { x.fillStyle = rgba(C.main, a == null ? C.fillA : a); x.fill(); },
    /** 实心小点（星座节点）。 */
    dot(cx, cy, r, a) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = rgba(C.hi, a == null ? 0.95 : a); x.fill(); },
    /** 四芒星（实心）。 */
    star(cx, cy, r, a, k) { star4(x, cx, cy, r, k); x.fillStyle = rgba(C.hi, a == null ? 0.95 : a); x.fill(); },
    push(tx, ty, ang, s, flip) { x.save(); x.translate(tx, ty); if (ang) x.rotate(ang); x.scale(s, flip ? -s : s); P.stack.push(P.k); P.k *= s; },
    pop() { x.restore(); P.k = P.stack.pop(); },
  };
  return P;
}

/* ───────── 几何 ───────── */
export function star4(x, cx, cy, r, k) { const q = r * (k || 0.28); x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + q, cy - q); x.lineTo(cx + r, cy); x.lineTo(cx + q, cy + q); x.lineTo(cx, cy + r); x.lineTo(cx - q, cy + q); x.lineTo(cx - r, cy); x.lineTo(cx - q, cy - q); x.closePath(); }
export function circle(x, cx, cy, r) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); }
export function line(x, x0, y0, x1, y1) { x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); }
/** 卡 id → 32 位种子（同一张卡永远同一个构图细节）。 */
export function seedOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
