// 去白边：拆层部件的半透明边缘常带浅色光晕（抠图时混进了浅底），放到深色战场上是一圈亮线。
// 把 0 < α < 250 的像素 RGB 换成半径 R 内不透明像素（α ≥ 250）的平均色，α 不动。
// 用法：node tools/defringe.mjs <png...> [--r 3]   （原地改写；先量：work 里 joints.mjs 的"边缘亮度 − 内侧亮度" > 40 才需要）
import { readPng, writePng } from "./png.mjs";
const argv = process.argv.slice(2), ri = argv.indexOf("--r"), R = ri >= 0 ? +argv[ri + 1] : 3;
for (const f of argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--r")) {
  const img = readPng(f), { w, h, data } = img, src = data.slice(); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, a = src[i + 3]; if (a === 0 || a >= 250) continue;
    let r = 0, g = 0, b = 0, c = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h || dx * dx + dy * dy > R * R) continue;
      const j = (yy * w + xx) * 4; if (src[j + 3] >= 250) { r += src[j]; g += src[j + 1]; b += src[j + 2]; c++; } }
    if (c) { data[i] = r / c; data[i + 1] = g / c; data[i + 2] = b / c; n++; } }
  writePng(f, img); console.log(`${f}: 改了 ${n} 个半透明边缘像素`);
}
