// 用法: node tools/hue_box.mjs <png> x,y,w,h [...]：区域内 a>200 且 C*>15 像素的 Lab 色相分布（30° 桶）与 h 40–75（橙黄）占比
import { readPng } from "./png.mjs";
const [f, ...boxes] = process.argv.slice(2); const im = readPng(f);
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lab = (r, g, b) => { r = lin(r); g = lin(g); b = lin(b);
  let X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const F = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; X = F(X); Y = F(Y); Z = F(Z); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
for (const bx of boxes) {
  const [x0, y0, w, h] = bx.split(",").map(Number); const bins = new Array(12).fill(0); let n = 0, orange = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * im.w + x) * 4; if (im.data[i + 3] < 200) continue;
    const [L, a, b] = lab(im.data[i], im.data[i + 1], im.data[i + 2]); const C = Math.hypot(a, b); if (C < 15) continue;
    let hh = Math.atan2(b, a) * 180 / Math.PI; if (hh < 0) hh += 360; bins[Math.floor(hh / 30)]++; n++; if (hh > 40 && hh < 75) orange++; }
  console.log(bx, `n=${n}`, bins.map((v, k) => `${k * 30}:${(100 * v / Math.max(1, n)).toFixed(0)}%`).join(" "), `| h40-75(橙黄)=${(100 * orange / Math.max(1, n)).toFixed(1)}%`);
}
