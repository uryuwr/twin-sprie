// 骨骼小人逐帧审查：把若干截图的同一区域裁出来、缩放后拼成网格
// 用法：node tools/rig_tile.mjs <输出.png> <x> <y> <w> <h> <缩放> <列数> <png...>（配合 rig_shots.mjs --clip 的逐帧截图拼联系表）
import { readPng, writePng, resize } from "./png.mjs";
const [out, X, Y, W, H, S, cols, ...files] = process.argv.slice(2);
const x0 = +X, y0 = +Y, w = +W, h = +H, s = +S, C = +cols, tw = Math.round(w * s), th = Math.round(h * s), R = Math.ceil(files.length / C);
const T = { w: tw * C + (C - 1) * 4, h: th * R + (R - 1) * 4, data: new Uint8Array((tw * C + (C - 1) * 4) * (th * R + (R - 1) * 4) * 4).fill(255) };
files.forEach((f, k) => {
  const im = readPng(f), c = { w, h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) c.data.set(im.data.subarray(((y0 + y) * im.w + x0) * 4, ((y0 + y) * im.w + x0 + w) * 4), y * w * 4);
  const r = resize(c, tw, th), ox = (k % C) * (tw + 4), oy = Math.floor(k / C) * (th + 4);
  for (let y = 0; y < th; y++) T.data.set(r.data.subarray(y * tw * 4, (y + 1) * tw * 4), ((oy + y) * T.w + ox) * 4);
});
writePng(out, T);
