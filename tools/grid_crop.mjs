// 用法: node tools/grid_crop.mjs <in.png> <out.png> x y w h [scale=1] [step=25]
// 裁切 + 灰棋盘底 + 每 step px 一条横线(每 100 px 红色粗线)、竖线同理，便于读坐标
import { readPng, writePng, resize } from "./png.mjs";
const [inp, out, X, Y, W, H, S = "1", ST = "25"] = process.argv.slice(2);
const x0 = +X, y0 = +Y, w = +W, h = +H, s = +S, st = +ST;
const img = readPng(inp);
const c = { w, h, data: new Uint8Array(w * h * 4) };
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const sx = x0 + x, sy = y0 + y, o = (y * w + x) * 4;
  const bg = ((x >> 4) + (y >> 4)) & 1 ? 70 : 90;
  let r = bg, g = bg, b = bg;
  if (sx >= 0 && sy >= 0 && sx < img.w && sy < img.h) {
    const i = (sy * img.w + sx) * 4, a = img.data[i + 3] / 255;
    r = img.data[i] * a + bg * (1 - a); g = img.data[i + 1] * a + bg * (1 - a); b = img.data[i + 2] * a + bg * (1 - a);
  }
  c.data[o] = r; c.data[o + 1] = g; c.data[o + 2] = b; c.data[o + 3] = 255;
}
const line = (horiz, v) => {
  const big = v % 100 === 0;
  const col = big ? [255, 40, 40] : [0, 255, 255];
  const n = horiz ? w : h;
  for (let k = 0; k < n; k++) {
    if (!big && k % 4 > 1) continue;
    const xx = horiz ? k : v - x0, yy = horiz ? v - y0 : k;
    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
    const o = (yy * w + xx) * 4; c.data[o] = col[0]; c.data[o + 1] = col[1]; c.data[o + 2] = col[2];
  }
};
for (let v = Math.ceil(y0 / st) * st; v < y0 + h; v += st) line(true, v);
for (let v = Math.ceil(x0 / st) * st; v < x0 + w; v += st) line(false, v);
writePng(out, s === 1 ? c : resize(c, Math.round(w * s), Math.round(h * s)));
console.log("ok", out);
