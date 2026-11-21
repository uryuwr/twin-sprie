// 统一渲染的人物明度 / 饱和度量化（纯 node，不开浏览器；由场景 battle_unified 截图后调用，也可单独跑）。
// 量什么：每个角色头部 ROI（头顶锚点 → 胸口锚点 30% 处为圆心，半径 0.13 × 身高）里"属于人物"的像素
//   （有人物截图 vs 只有背景截图，任一通道差 > 6 的才算）→ 平均 L*（CIELAB）、平均 C*、平均 HSV 饱和度；
//   同一批像素在"只有背景"截图里的平均 L* = 头部背后的背景明度；对比 = |L*头 − L*背景|。
// 用法：node tools/render_probe.mjs <有人物.png> <只有背景.png> <rois.json>
//   rois.json = [{ ref, row: 'front'|'back', cx, cy, r }]（截图像素）
import fs from 'node:fs';
import { readPng } from './png.mjs';

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const LIN = new Float64Array(256); for (let i = 0; i < 256; i++) LIN[i] = lin(i);
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
export function lab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const hsvS = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };

/** with / bg = readPng 结果；rois = [{ ref, row, cx, cy, r }]。返回每个 ROI 的统计。 */
export function probe(withImg, bgImg, rois) {
  const W = withImg.w, H = withImg.h, A = withImg.data, B = bgImg.data;
  const out = [];
  for (const q of rois) {
    let n = 0, L = 0, C = 0, S = 0, Lb = 0, tot = 0;
    const x0 = Math.max(0, Math.floor(q.cx - q.r)), x1 = Math.min(W - 1, Math.ceil(q.cx + q.r));
    const y0 = Math.max(0, Math.floor(q.cy - q.r)), y1 = Math.min(H - 1, Math.ceil(q.cy + q.r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if ((x - q.cx) ** 2 + (y - q.cy) ** 2 > q.r * q.r) continue;
      tot++;
      const i = (y * W + x) * 4;
      const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
      if (d <= 6) continue;
      const la = lab(A[i], A[i + 1], A[i + 2]), lb = lab(B[i], B[i + 1], B[i + 2]);
      n++; L += la[0]; C += Math.hypot(la[1], la[2]); S += hsvS(A[i], A[i + 1], A[i + 2]); Lb += lb[0];
    }
    out.push({
      ref: q.ref, row: q.row, px: n, cover: tot ? +(n / tot).toFixed(2) : 0,
      L: n ? +(L / n).toFixed(1) : null, C: n ? +(C / n).toFixed(1) : null, S: n ? +(S / n).toFixed(3) : null,
      Lbg: n ? +(Lb / n).toFixed(1) : null, dL: n ? +Math.abs(L / n - Lb / n).toFixed(1) : null,
    });
  }
  return out;
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/render_probe.mjs');
if (isMain) {
  const [a, b, r] = process.argv.slice(2);
  if (!a || !b || !r) { console.log('用法：node tools/render_probe.mjs <有人物.png> <只有背景.png> <rois.json>'); process.exit(2); }
  console.log(JSON.stringify(probe(readPng(a), readPng(b), JSON.parse(fs.readFileSync(r, 'utf8'))), null, 1));
}
