// 菲儿（火枪少女）卡图的火焰调色（可选步骤；cards_bake.mjs 用同一个函数，也可单独出前后对比图）。
// 定稿口径（制作人 2026-11-21）：特效火焰 = 橙黄 + 粉红边缘渐变。只动火焰像素：核心保持亮黄，外缘往粉红偏，强度克制。
// 遮罩（纯像素，不用模型）：
//   候选 = 高饱和、明亮的橙到黄（h 16–64°、s ≥ 0.45、v ≥ 0.72）；
//   只保留"含亮黄白火芯"的连通块（芯 = h 36–66°、v ≥ 0.95、s 0.12–0.75，块内芯像素 ≥ 12）：头发发尾、外套、枪身黄铜配件没有这种芯，整块被排除；
//   遮罩权重按 s / v 平滑过渡（无硬边），再做一次 3×3 均值羽化。
// 映射：外缘度 t = 越橙越暗越接近 1、越黄越白越接近 0；色相往粉红转 −t·SHIFT（最多 48°），饱和度 ×(1 − 0.3t)，明度 +0.06t。
// 用法：node tools/cards_flame.mjs <源图…>   → work/shots/flame_cmp_<名>.png（原图 | 遮罩 | 调色后，裁到火焰最多的区域）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FLAME = Object.freeze({ hMin: 16, hMax: 64, sMin: 0.45, vMin: 0.72, coreHMin: 36, coreHMax: 66, coreV: 0.95, coreSMin: 0.12, coreSMax: 0.75, coreMin: 12, shift: 48, desat: 0.3, lift: 0.06, strength: 1 });

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx / 255];
}
function rgb(h, s, v) {
  h = ((h % 360) + 360) % 360; const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 火焰遮罩（0..1，长度 w·h）。data = RGBA Uint8 数组。 */
export function flameMask(data, w, h, P = FLAME) {
  const n = w * h, cand = new Uint8Array(n), wgt = new Float32Array(n), core = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3]; if (a < 24) continue;
    const [hh, s, v] = hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    if (hh >= P.hMin && hh <= P.hMax && s >= P.sMin && v >= P.vMin) {
      cand[i] = 1;
      wgt[i] = ss(P.sMin, P.sMin + 0.15, s) * ss(P.vMin, P.vMin + 0.12, v) * Math.min(ss(P.hMin, P.hMin + 6, hh), 1 - ss(P.hMax - 6, P.hMax, hh));
    }
    if (hh >= P.coreHMin && hh <= P.coreHMax && v >= P.coreV && s >= P.coreSMin && s <= P.coreSMax) { core[i] = 1; cand[i] = 1; wgt[i] = Math.max(wgt[i], 0.6); }
  }
  // 连通块（8 邻接），只留含足够火芯的块
  const lab = new Int32Array(n).fill(-1), keep = [];
  const stack = new Int32Array(n);
  let L = 0;
  for (let i = 0; i < n; i++) {
    if (!cand[i] || lab[i] >= 0) continue;
    let sp = 0, cores = 0; stack[sp++] = i; lab[i] = L;
    while (sp) {
      const j = stack[--sp]; if (core[j]) cores++;
      const x = j % w, y = (j / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx; if (cand[k] && lab[k] < 0) { lab[k] = L; stack[sp++] = k; }
      }
    }
    keep[L++] = cores >= P.coreMin;
  }
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) if (lab[i] >= 0 && keep[lab[i]]) m[i] = wgt[i];
  // 3×3 均值羽化
  const o = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; s += m[yy * w + xx]; c++; }
    o[y * w + x] = Math.min(m[y * w + x] > 0 ? 1 : 0.5, s / c);
  }
  return o;
}

/** 就地调色：火焰外缘偏粉红、核心保持亮黄。返回改动的像素数。 */
export function recolorFlame(data, w, h, P = FLAME) {
  const m = flameMask(data, w, h, P);
  let changed = 0;
  for (let i = 0; i < w * h; i++) {
    const k = m[i] * P.strength; if (k <= 0.01) continue;
    const [hh, s, v] = hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const orange = 1 - ss(30, 52, hh), dark = 1 - ss(0.85, 1, v), white = ss(0.1, 0.4, s);
    const t = Math.min(1, orange * 0.75 + dark * 0.45) * white;      // 外缘度：越橙越暗 → 1；越黄越白 → 0
    const nh = hh - t * P.shift * k, ns = s * (1 - P.desat * t * k), nv = Math.min(1, v + P.lift * t * k);   // 外缘：转向粉红、略降饱和、略提亮（粉红 = 亮而不艳）
    const [r, g, b] = rgb(nh, ns, nv);
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b;
    changed++;
  }
  return changed;
}

// —— 命令行：前后对比图 ——
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const { readPng, writePng, resize } = await import("./png.mjs");
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  for (const f of process.argv.slice(2)) {
    const src = readPng(f), w = src.w, h = src.h;
    const mask = flameMask(src.data, w, h), after = { w, h, data: new Uint8Array(src.data) };
    const n = recolorFlame(after.data, w, h);
    // 裁到遮罩包围盒（外扩 120），三联：原图 | 遮罩（品红叠在去色原图上）| 调色后
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < w * h; i++) if (mask[i] > 0.2) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    if (x1 < x0) { console.log(path.basename(f), "没有火焰像素"); continue; }
    x0 = Math.max(0, x0 - 120); y0 = Math.max(0, y0 - 120); x1 = Math.min(w - 1, x1 + 120); y1 = Math.min(h - 1, y1 + 120);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = { w: cw * 3 + 16, h: ch, data: new Uint8Array((cw * 3 + 16) * ch * 4) };
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const si = ((y0 + y) * w + x0 + x) * 4, a = src.data[si + 3] / 255, bg = ((x >> 4) + (y >> 4)) & 1 ? 60 : 40;
      const put = (ox, r, g, b) => { const di = (y * out.w + ox + x) * 4; out.data[di] = r; out.data[di + 1] = g; out.data[di + 2] = b; out.data[di + 3] = 255; };
      const mix = (c) => Math.round(c * a + bg * (1 - a));
      put(0, mix(src.data[si]), mix(src.data[si + 1]), mix(src.data[si + 2]));
      const gy = mix((src.data[si] + src.data[si + 1] + src.data[si + 2]) / 3), mk = mask[(y0 + y) * w + x0 + x];
      put(cw + 8, Math.round(gy * (1 - mk) + 255 * mk), Math.round(gy * (1 - mk)), Math.round(gy * (1 - mk) + 255 * mk));
      put(cw * 2 + 16, mix(after.data[si]), mix(after.data[si + 1]), mix(after.data[si + 2]));
    }
    const k = Math.min(1, 1500 / out.w), r = k < 1 ? resize(out, Math.round(out.w * k), Math.round(out.h * k)) : out;
    const o = path.join(ROOT, "work", "shots", "flame_cmp_" + path.basename(f).replace(/_alpha\.png$|\.png$/, "") + ".png");
    writePng(o, r);
    console.log(path.basename(f), "火焰像素", n, "→", o);
  }
}
