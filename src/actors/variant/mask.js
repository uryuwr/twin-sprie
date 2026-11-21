/* 敌人变体 · 区域遮罩（技术美术 · 敌人变体 v1，2026-11-21）。
 * 每个部件一张遮罩图，四个通道 = 四个区域的权重（软边，和 ≤ 1）：
 *   R main   主色（毛色 / 甲壳 / 伞盖 / 机身）
 *   G second 次色（腹毛 / 皮肤 / 菌柄 / 内衬）
 *   B accent 晶体 / 发光 / 点缀（晶簇、荧光点、尾尖光）
 *   A eye    眼睛与眼光
 * 线稿、描边、极暗的阴影不归任何区域（权重 0 → 换色时原样保留，线条不跟着变色）。
 * 做法（"按颜色聚类"）：遮罩分辨率下取不透明像素 → Lab 里 k-means（k-means++，固定种子）→ 每个簇按规则贴区域标签
 *   → 逐像素按到各簇中心的距离做软分配（区域权重 = 同标签簇的权重和）→ 眼睛用纹理 UV 里的椭圆覆盖 → 向透明处外扩 2 px（线性采样不吃到 0）
 *   → 3×3 模糊一次。区域统计（YIQ 均值、色相角、色度、覆盖率）给换色算"转到目标色相要转多少"。
 * 纯函数，node / 浏览器共用：离线工具 tools/variant_masks.mjs 给生图敌人出 mask_body.png；程序演员在加载时对现画的纹理跑同一个函数。
 */
import { mulberry32 } from './pattern.js';

export const REGIONS = Object.freeze(['main', 'second', 'accent', 'eye']);
export const REGION_NAMES = Object.freeze({ main: '主色', second: '次色', accent: '晶体 / 发光', eye: '眼睛' });

/* —— 颜色换算 —— */
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function rgbToLab(r, g, b, out) {
  const R = lin(r), G = lin(g), B = lin(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  out[0] = 116 * y - 16; out[1] = 500 * (x - y); out[2] = 200 * (y - z);
  return out;
}
/** YIQ（着色器里换色用同一套系数）。 */
export function rgbToYiq(r, g, b) {
  return [0.299 * r + 0.587 * g + 0.114 * b, 0.596 * r - 0.274 * g - 0.322 * b, 0.211 * r - 0.523 * g + 0.312 * b];
}
export function yiqToRgb(y, i, q) {
  return [y + 0.956 * i + 0.621 * q, y - 0.272 * i - 0.647 * q, y - 1.106 * i + 1.703 * q];
}

/** 按簇特征匹配规则：rule = { region, L:[a,b], C:[a,b], h:[a,b]（度，可跨 360）, cov:[a,b], u:[a,b], v:[a,b] }，缺省不限。 */
function inRange(x, r) { return !r || (x >= r[0] && x <= r[1]); }
function hueIn(h, r) { if (!r) return true; return r[0] <= r[1] ? h >= r[0] && h <= r[1] : h >= r[0] || h <= r[1]; }
function matchRule(c, rule) {
  return inRange(c.L, rule.L) && inRange(c.C, rule.C) && hueIn(c.h, rule.h) && inRange(c.cov, rule.cov) && inRange(c.u, rule.u) && inRange(c.v, rule.v);
}

/** 盒式缩小（预乘平均，再还原直通 alpha）。src = RGBA 直通 alpha。 */
export function downsample(src, w, h, nw, nh) {
  if (nw === w && nh === h) return src;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const x0 = Math.floor((x * w) / nw), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / nw));
    const y0 = Math.floor((y * h) / nh), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / nh));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const o = (yy * w + xx) * 4, al = src[o + 3];
      r += src[o] * al; g += src[o + 1] * al; b += src[o + 2] * al; a += al; n++;
    }
    const o = (y * nw + x) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
    out[o + 3] = Math.round(a / n);
  }
  return out;
}

/**
 * 算一张部件图的区域遮罩。
 * @param {Uint8Array|Uint8ClampedArray} rgba  直通 alpha 的 RGBA（部件纹理原尺寸）
 * @param {number} w, h
 * @param {object} spec  { k = 8, scale = 0.5, rules: [规则…]（按顺序第一个命中的生效；未命中的簇按 rest 处理）, rest = 'main',
 *                         eyes: [{ u, v, ru, rv }]（纹理 UV 里的椭圆）, sigma = 9（软分配的 Lab 距离尺度）, seed }
 * @returns {{ w, h, data: Uint8Array, stats: { main|second|accent|eye: { y, i, q, ang, chroma, cov } }, clusters: [...] }}
 */
export function regionMask(rgba, w, h, spec = {}) {
  const sc = spec.scale || 0.5;
  const mw = Math.max(4, Math.round(w * sc)), mh = Math.max(4, Math.round(h * sc));
  const img = downsample(rgba, w, h, mw, mh);
  const N = mw * mh;
  const lab = new Float32Array(N * 3), op = new Uint8Array(N);
  const t = [0, 0, 0];
  const idx = [];
  for (let p = 0; p < N; p++) {
    const o = p * 4;
    if (img[o + 3] < 128) continue;
    op[p] = 1;
    rgbToLab(img[o] / 255, img[o + 1] / 255, img[o + 2] / 255, t);
    lab[p * 3] = t[0]; lab[p * 3 + 1] = t[1]; lab[p * 3 + 2] = t[2];
    idx.push(p);
  }
  const K = Math.min(spec.k || 8, Math.max(1, idx.length));
  const rng = mulberry32(spec.seed || 0x6a5e);
  // —— k-means++ 初始化（抽样最多 6000 点）——
  const step = Math.max(1, Math.floor(idx.length / 6000));
  const S = [];
  for (let i = 0; i < idx.length; i += step) S.push(idx[i]);
  const C = new Float32Array(K * 3);
  const d2 = new Float32Array(S.length).fill(Infinity);
  let first = S[Math.floor(rng() * S.length)] || 0;
  C[0] = lab[first * 3]; C[1] = lab[first * 3 + 1]; C[2] = lab[first * 3 + 2];
  for (let k = 1; k < K; k++) {
    let sum = 0;
    for (let i = 0; i < S.length; i++) {
      const p = S[i], dx = lab[p * 3] - C[(k - 1) * 3], dy = lab[p * 3 + 1] - C[(k - 1) * 3 + 1], dz = lab[p * 3 + 2] - C[(k - 1) * 3 + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < d2[i]) d2[i] = d;
      sum += d2[i];
    }
    let r = rng() * sum, pick = S[S.length - 1];
    for (let i = 0; i < S.length; i++) { r -= d2[i]; if (r <= 0) { pick = S[i]; break; } }
    C[k * 3] = lab[pick * 3]; C[k * 3 + 1] = lab[pick * 3 + 1]; C[k * 3 + 2] = lab[pick * 3 + 2];
  }
  // —— Lloyd 迭代（全部不透明像素）——
  const asg = new Int8Array(N).fill(-1), acc = new Float64Array(K * 4);
  for (let it = 0; it < 14; it++) {
    acc.fill(0);
    for (const p of idx) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < K; k++) {
        const dx = lab[p * 3] - C[k * 3], dy = lab[p * 3 + 1] - C[k * 3 + 1], dz = lab[p * 3 + 2] - C[k * 3 + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = k; }
      }
      asg[p] = best;
      acc[best * 4] += lab[p * 3]; acc[best * 4 + 1] += lab[p * 3 + 1]; acc[best * 4 + 2] += lab[p * 3 + 2]; acc[best * 4 + 3]++;
    }
    for (let k = 0; k < K; k++) if (acc[k * 4 + 3] > 0) { C[k * 3] = acc[k * 4] / acc[k * 4 + 3]; C[k * 3 + 1] = acc[k * 4 + 1] / acc[k * 4 + 3]; C[k * 3 + 2] = acc[k * 4 + 2] / acc[k * 4 + 3]; }
  }
  // —— 簇特征 + 标签 ——
  const cu = new Float64Array(K), cv = new Float64Array(K);
  for (const p of idx) { const k = asg[p]; cu[k] += (p % mw) / mw; cv[k] += Math.floor(p / mw) / mh; }
  const clusters = [];
  for (let k = 0; k < K; k++) {
    const n = acc[k * 4 + 3] || 0, L = C[k * 3], a = C[k * 3 + 1], b = C[k * 3 + 2];
    let h = (Math.atan2(b, a) * 180) / Math.PI; if (h < 0) h += 360;
    const c = { k, L, a, b, C: Math.hypot(a, b), h, cov: n / Math.max(1, idx.length), u: n ? cu[k] / n : 0, v: n ? cv[k] / n : 0, region: null };
    for (const rule of spec.rules || []) if (matchRule(c, rule)) { c.region = rule.region; break; }
    if (!c.region) c.region = c.L < 20 ? 'none' : spec.rest || 'main';
    clusters.push(c);
  }
  const RI = { main: 0, second: 1, accent: 2, eye: 3 };
  // —— 逐像素软分配 ——
  const wgt = new Float32Array(N * 4);
  const sig2 = 2 * Math.pow(spec.sigma || 9, 2);
  const ew = new Float64Array(K);
  for (const p of idx) {
    let s = 0;
    for (let k = 0; k < K; k++) {
      const dx = lab[p * 3] - C[k * 3], dy = lab[p * 3 + 1] - C[k * 3 + 1], dz = lab[p * 3 + 2] - C[k * 3 + 2];
      ew[k] = Math.exp(-(dx * dx + dy * dy + dz * dz) / sig2); s += ew[k];
    }
    if (!(s > 1e-12)) { const r = RI[clusters[asg[p]].region]; if (r !== undefined) wgt[p * 4 + r] = 1; continue; }
    for (let k = 0; k < K; k++) { const r = RI[clusters[k].region]; if (r !== undefined) wgt[p * 4 + r] += ew[k] / s; }
  }
  // —— 眼睛：UV 椭圆里、不是线稿的像素 → 眼 ——
  for (const e of spec.eyes || []) {
    const x0 = Math.max(0, Math.floor((e.u - e.ru) * mw)), x1 = Math.min(mw - 1, Math.ceil((e.u + e.ru) * mw));
    const y0 = Math.max(0, Math.floor((e.v - e.rv) * mh)), y1 = Math.min(mh - 1, Math.ceil((e.v + e.rv) * mh));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const p = y * mw + x;
      if (!op[p]) continue;
      const q = Math.hypot(((x + 0.5) / mw - e.u) / e.ru, ((y + 0.5) / mh - e.v) / e.rv);
      if (q > 1 || lab[p * 3] < (e.minL != null ? e.minL : 22)) continue;
      const k = Math.min(1, (1 - q) / 0.25);
      for (let r = 0; r < 3; r++) wgt[p * 4 + r] *= 1 - k;
      wgt[p * 4 + 3] = Math.max(wgt[p * 4 + 3], k);
    }
  }
  // —— 向透明处外扩 2 px（线性采样时边缘不被 0 拉淡）——
  for (let pass = 0; pass < 2; pass++) {
    const src = wgt.slice(), has = op.slice();
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      const p = y * mw + x;
      if (has[p]) continue;
      let n = 0, a0 = 0, a1 = 0, a2 = 0, a3 = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= mw || yy >= mh) continue;
        const q = yy * mw + xx;
        if (!has[q]) continue;
        a0 += src[q * 4]; a1 += src[q * 4 + 1]; a2 += src[q * 4 + 2]; a3 += src[q * 4 + 3]; n++;
      }
      if (n) { wgt[p * 4] = a0 / n; wgt[p * 4 + 1] = a1 / n; wgt[p * 4 + 2] = a2 / n; wgt[p * 4 + 3] = a3 / n; op[p] = 1; }
    }
  }
  // —— 3×3 模糊一次 ——
  const blur = new Float32Array(N * 4);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    let n = 0; const o = (y * mw + x) * 4;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(mw - 1, Math.max(0, x + dx)), yy = Math.min(mh - 1, Math.max(0, y + dy)), q = (yy * mw + xx) * 4;
      for (let r = 0; r < 4; r++) blur[o + r] += wgt[q + r];
      n++;
    }
    for (let r = 0; r < 4; r++) blur[o + r] /= n;
  }
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N * 4; i++) data[i] = Math.round(Math.max(0, Math.min(1, blur[i])) * 255);
  // —— 区域统计（原图颜色，按权重 × alpha）——
  const st = {};
  const sums = REGIONS.map(() => [0, 0, 0, 0]);
  let tot = 0;
  for (let p = 0; p < N; p++) {
    const o = p * 4, al = img[o + 3] / 255;
    if (al < 0.5) continue;
    tot += al;
    const yiq = rgbToYiq(img[o] / 255, img[o + 1] / 255, img[o + 2] / 255);
    for (let r = 0; r < 4; r++) { const ww = (data[o + r] / 255) * al; if (!ww) continue; const s = sums[r]; s[0] += yiq[0] * ww; s[1] += yiq[1] * ww; s[2] += yiq[2] * ww; s[3] += ww; }
  }
  REGIONS.forEach((name, r) => {
    const s = sums[r], n = s[3] || 1e-9, y = s[0] / n, i = s[1] / n, q = s[2] / n;
    st[name] = { y: +y.toFixed(4), i: +i.toFixed(4), q: +q.toFixed(4), ang: +Math.atan2(q, i).toFixed(4), chroma: +(Math.hypot(i, q) / Math.max(0.05, y)).toFixed(4), cov: +(s[3] / Math.max(1e-9, tot)).toFixed(4) };
  });
  return { w: mw, h: mh, data, stats: st, clusters: clusters.map((c) => ({ k: c.k, region: c.region, L: +c.L.toFixed(1), C: +c.C.toFixed(1), h: +c.h.toFixed(0), cov: +c.cov.toFixed(3), u: +c.u.toFixed(2), v: +c.v.toFixed(2) })) };
}

/** 遮罩覆盖率（单测用）：不透明像素里有多少被某个区域认领（权重和 ≥ 0.5）。 */
export function maskCoverage(mask, rgba, w, h) {
  const img = downsample(rgba, w, h, mask.w, mask.h);
  let op = 0, claimed = 0;
  for (let p = 0; p < mask.w * mask.h; p++) {
    if (img[p * 4 + 3] < 128) continue;
    op++;
    const s = mask.data[p * 4] + mask.data[p * 4 + 1] + mask.data[p * 4 + 2] + mask.data[p * 4 + 3];
    if (s >= 128) claimed++;
  }
  return op ? claimed / op : 0;
}
