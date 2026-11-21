// 局部裁切拼排：node tools/crop_strip.mjs out.png H "file|x,y,w,h" ...（每块缩放到高 H，铺在深色棋盘上）
import { readPng, writePng, resize } from "./png.mjs";
const [out, Hs, ...specs] = process.argv.slice(2); const H = +Hs;
const tiles = specs.map((s) => { const [f, r] = s.split("|"); const [x, y, w, h] = r.split(",").map(Number); const src = readPng(f);
  const c = { w, h, data: new Uint8Array(w * h * 4) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const si = ((y + j) * src.w + (x + i)) * 4, di = (j * w + i) * 4; for (let k = 0; k < 4; k++) c.data[di + k] = src.data[si + k]; }
  return resize(c, Math.round(w * H / h), H); });
const W = tiles.reduce((a, t) => a + t.w + 8, 8), HH = H + 16, o = new Uint8Array(W * HH * 4);
for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) { const v = ((x >> 4) + (y >> 4)) & 1 ? 70 : 40, i = (y * W + x) * 4; o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255; }
let ox = 8; for (const t of tiles) { for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const s = (y * t.w + x) * 4, d = ((y + 8) * W + ox + x) * 4, a = t.data[s + 3] / 255; for (let k = 0; k < 3; k++) o[d + k] = o[d + k] * (1 - a) + t.data[s + k] * a; } ox += t.w + 8; }
writePng(out, { w: W, h: HH, data: o }); console.log("wrote", out, W + "x" + HH);
