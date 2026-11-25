/* 卡面 C v2 · 笔（技术美术 2026-11-22）。和 v1 的笔接口兼容（main / sub / hi / fill / dot / star / push / pop），v1 的部件库可以直接拿来画；
 * v2 在三处加了层次：
 *   ① 主线（main）= 角色色辉光衬底（细、贴线，不是光团）→ 品级色主线 → 内描线（线芯，罕见以上是瓷白 / 浅金，普通是角色亮色）；
 *   ② 填色（fill）= 左上亮 → 右下暗的角色色渐变（按光照规则），透明度克制；
 *   ③ 新工具：taper（两头收笔的笔触，粗细有层次）、spark（星芒高光点）、halo（小范围径向柔光）、dust（星尘三档）。
 * 品级只认 RARITY.order：线宽、金 / 白配比、辉光强度按档递进；颜色取 --r-<品级>-1..4。 */
import { rgba, star4 } from './draw.js';

export function makeInk(x, tok, rk, order, up, tone, accent, sc) {
  sc = sc || 3;   // 卡窗单位 → 画布像素（shadowBlur 不随变换缩放，要自己乘）
  const lv = Math.max(0, Math.min(2, order | 0));
  const R = (n) => tok('--r-' + rk + '-' + n);
  const white = tok('--text-on-indigo') || '#f3eee3';
  const C = [
    { main: white, inner: tone.light, sub: R(3), subA: 0.8, hi: R(1), w: 1.35, glowA: 0.5, glowB: 2.5 },
    { main: R(3), inner: white, sub: white, subA: 0.75, hi: R(1), w: 1.5, glowA: 0.6, glowB: 3.5 },
    { main: R(3), inner: R(1), sub: R(3), subA: 0.88, hi: R(1), w: 1.65, glowA: 0.75, glowB: 5 },
  ][lv];
  const P = {
    x, lv, up: !!up, k: 1, stack: [], col: C, white, tone, acc: accent, tok,
    main(wk) {
      const w = (wk || 1) * C.w / P.k;
      x.save(); x.shadowColor = rgba(tone.glow, C.glowA); x.shadowBlur = C.glowB * sc; x.lineWidth = w * 2.1; x.strokeStyle = rgba(tone.main, 0.42); x.stroke(); x.restore();
      x.lineWidth = w; x.strokeStyle = C.main; x.stroke();
      x.lineWidth = w * 0.36; x.strokeStyle = rgba(C.inner, 0.92); x.stroke();
    },
    sub(a, wk) { x.lineWidth = (wk || 1) * 0.68 / P.k; x.strokeStyle = rgba(C.sub, (a == null ? 1 : a) * C.subA); x.stroke(); },
    hi(a, wk) { x.lineWidth = (wk || 1) * 0.45 / P.k; x.strokeStyle = rgba(C.hi, a == null ? 0.85 : a); x.stroke(); },
    /** 填色：角色色渐变（局部坐标 −1..1，光从左上）。a = 整体透明度。 */
    fill(a, c0, c1) {
      const g = x.createLinearGradient(-1, -1, 1, 1);
      g.addColorStop(0, rgba(c0 || tone.light, (a == null ? 0.34 : a))); g.addColorStop(0.55, rgba(c1 || tone.main, (a == null ? 0.34 : a) * 0.85)); g.addColorStop(1, rgba(tone.deep, (a == null ? 0.34 : a) * 0.7));
      x.fillStyle = g; x.fill();
    },
    /** 卡窗坐标下的填色（不在局部坐标里时用）：bx = [x0, y0, x1, y1]。 */
    fillBox(bx, a, c0, c1) {
      const g = x.createLinearGradient(bx[0], bx[1], bx[2], bx[3]);
      g.addColorStop(0, rgba(c0 || tone.light, a)); g.addColorStop(0.55, rgba(c1 || tone.main, a * 0.85)); g.addColorStop(1, rgba(tone.deep, a * 0.65));
      x.fillStyle = g; x.fill();
    },
    dot(cx, cy, r, a) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = rgba(C.hi, a == null ? 0.95 : a); x.fill(); },
    star(cx, cy, r, a, k) { star4(x, cx, cy, r, k); x.fillStyle = rgba(C.hi, a == null ? 0.95 : a); x.fill(); },
    /** 两头收笔的笔触：pts = [[x, y], …]，w0 / wm / w1 = 起 / 中 / 收的半宽；col / a = 颜色 / 透明度。 */
    taper(pts, w0, wm, w1, col, a) {
      const n = pts.length; if (n < 2) return;
      const L = [], Rr = [];
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)];
        let dx = q[0] - o[0], dy = q[1] - o[1]; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
        const t = i / (n - 1), w = t < 0.5 ? w0 + (wm - w0) * (t / 0.5) : wm + (w1 - wm) * ((t - 0.5) / 0.5);
        L.push([p[0] - dy * w, p[1] + dx * w]); Rr.push([p[0] + dy * w, p[1] - dx * w]);
      }
      x.beginPath(); x.moveTo(L[0][0], L[0][1]); for (let i = 1; i < n; i++) x.lineTo(L[i][0], L[i][1]); for (let i = n - 1; i >= 0; i--) x.lineTo(Rr[i][0], Rr[i][1]); x.closePath();
      x.fillStyle = rgba(col || C.main, a == null ? 1 : a); x.fill();
    },
    /** 收笔弧：圆心 cx cy、半径 rx ry、旋转 rot、角度 a0 → a1；主色笔触 + 线芯。 */
    arcStroke(cx, cy, rx, ry, rot, a0, a1, wm, col, a) {
      const pts = [], n = 28, c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * i / n, ex = Math.cos(t) * rx, ey = Math.sin(t) * ry; pts.push([cx + ex * c - ey * s, cy + ex * s + ey * c]); }
      x.save(); x.shadowColor = rgba(tone.glow, C.glowA * 0.8); x.shadowBlur = C.glowB * sc; P.taper(pts, 0.1, wm * 1.9, 0.2, tone.main, 0.38); x.restore();
      P.taper(pts, 0.05, wm, 0.1, col || C.main, a == null ? 1 : a);
      P.taper(pts, 0.02, wm * 0.32, 0.04, C.inner, 0.9);
      return pts;
    },
    /** 直线笔触（两头收）：同 arcStroke。 */
    lineStroke(x0, y0, x1, y1, wm, col, a) {
      const pts = []; for (let i = 0; i <= 12; i++) pts.push([x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12]);
      x.save(); x.shadowColor = rgba(tone.glow, C.glowA * 0.8); x.shadowBlur = C.glowB * sc; P.taper(pts, 0.1, wm * 1.9, 0.2, tone.main, 0.36); x.restore();
      P.taper(pts, 0.05, wm, 0.1, col || C.main, a == null ? 1 : a);
      P.taper(pts, 0.02, wm * 0.32, 0.04, C.inner, 0.9);
    },
    /** 星芒高光点：十字长芒 + 斜短芒 + 白芯。 */
    spark(cx, cy, r, a) {
      a = a == null ? 1 : a;
      x.save(); x.shadowColor = rgba(tone.glow, 0.8); x.shadowBlur = r * 1.2 * sc;
      star4(x, cx, cy, r, 0.14); x.fillStyle = rgba(C.hi, 0.95 * a); x.fill(); x.restore();
      x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); star4(x, 0, 0, r * 0.5, 0.2); x.fillStyle = rgba(C.hi, 0.7 * a); x.fill(); x.restore();
      x.beginPath(); x.arc(cx, cy, r * 0.16, 0, Math.PI * 2); x.fillStyle = rgba(white, a); x.fill();
    },
    /** 小范围径向柔光（主体背后、核心）：半径受控，透明度 ≤ 0.3。 */
    halo(cx, cy, r, col, a) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, rgba(col || tone.glow, Math.min(0.3, a == null ? 0.22 : a))); g.addColorStop(1, rgba(col || tone.glow, 0)); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); },
    /** 星尘三档：rng、数量、范围 [x0, y0, x1, y1]。 */
    dust(R, n, bx) {
      for (let i = 0; i < n; i++) {
        const px = bx[0] + R() * (bx[2] - bx[0]), py = bx[1] + R() * (bx[3] - bx[1]), t = R();
        if (t > 0.9) P.spark(px, py, 2.2, 0.8);
        else { x.beginPath(); x.arc(px, py, t > 0.6 ? 0.7 : 0.4, 0, Math.PI * 2); x.fillStyle = rgba(t > 0.6 ? tone.light : white, 0.3 + R() * 0.5); x.fill(); }
      }
    },
    push(tx, ty, ang, s, flip) { x.save(); x.translate(tx, ty); if (ang) x.rotate(ang); x.scale(s, flip ? -s : s); P.stack.push(P.k); P.k *= s; },
    pop() { x.restore(); P.k = P.stack.pop(); },
  };
  return P;
}
