// 取坐标用：源图缩到 ≤ 900 宽，铺灰底，每 100 源像素一条细线（每 500 一条红线）。node tools/event_compose/grid.mjs <png> <out>
import { readPng, writePng, resize } from '../png.mjs';
const [, , src, out] = process.argv;
const im = readPng(src);
const k = Math.min(1, 900 / im.w), w = Math.round(im.w * k), h = Math.round(im.h * k);
const r = resize(im, w, h), d = r.data;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = (y * w + x) * 4, a = d[i + 3] / 255, bg = ((x >> 4) + (y >> 4)) & 1 ? 150 : 120;
  for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * a + bg * (1 - a));
  d[i + 3] = 255;
  const sx = x / k, sy = y / k, gx = Math.round(sx / 100) * 100, gy = Math.round(sy / 100) * 100;
  const onX = Math.abs(sx - gx) < 0.6 / k, onY = Math.abs(sy - gy) < 0.6 / k;
  if (onX || onY) { const red = (onX && gx % 500 === 0) || (onY && gy % 500 === 0); d[i] = red ? 255 : 40; d[i + 1] = red ? 40 : 40; d[i + 2] = red ? 40 : 200; }
}
writePng(out, { w, h, data: d });
console.log(out, im.w, im.h, '→', w, h);
