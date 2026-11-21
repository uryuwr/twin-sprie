// 拆层补洞：原图可见、却没有任何部件覆盖的区域（例如即梦只拆了衣服、漏掉露出的肚子 / 脖子 / 腰封），
// 从原图取像素补进指定部件的身份名文件（按 layout 的 srcBox / scale / x / y 反算到部件分辨率，双线性取样）。
// 用法：node tools/patch_holes.mjs <图层目录> <部件名> x,y,w,h [x,y,w,h ...] [--dilate 2]
//   只补框内的"洞"像素（原图 α>128 且所有部件 α≤128），向外膨胀 dilate px 盖住接缝；只写部件里 α<250 的像素。
//   结果记进 layout.json 该部件的 patched 字段。注意：align_layers.mjs --rename 会从 _raw 重写身份名文件，重跑后要再补一次。
//   rot 已烘焙进身份名文件，带 rot 的部件同样适用。
//   --all：框内凡原图 α>128、且没有被 z 更高的部件挡住的像素都从原图拷（用于部件里有、但画的内容不对的地方，例如腿上少画了枪套吊带）。
import fs from "node:fs";
import path from "node:path";
import { readPng, writePng, resize } from "./png.mjs";
const argv = process.argv.slice(2);
const di = argv.indexOf("--dilate"), DIL = di >= 0 ? +argv[di + 1] : 2, ALL = argv.includes("--all");
const pos = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--dilate");
const [dir, name, ...boxes] = pos;
const lf = path.join(dir, "layout.json"), lay = JSON.parse(fs.readFileSync(lf, "utf8"));
const ref = readPng(path.resolve(dir, "..", lay.ref)), W = ref.w, H = ref.h;
const T = lay.parts.find((p) => p.name === name);
if (!T) { console.log("找不到部件"); process.exit(1); }
const crop = (img, b) => { const o = new Uint8Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(img.data.subarray(((b.y + y) * img.w + b.x) * 4, ((b.y + y) * img.w + b.x + b.w) * 4), y * b.w * 4); return { w: b.w, h: b.h, data: o }; };
const rs = (img, nw, nh) => { while (img.w > nw * 2 && img.h > nh * 2) img = resize(img, Math.ceil(img.w / 2), Math.ceil(img.h / 2)); return resize(img, nw, nh); };
const any = new Uint8Array(W * H);
for (const L of lay.parts) { if (ALL && L.z <= T.z) continue; const p = rs(crop(readPng(path.join(dir, L.file)), L.srcBox), L.w, L.h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const X = L.x + x, Y = L.y + y; if (X >= 0 && Y >= 0 && X < W && Y < H && p.data[(y * p.w + x) * 4 + 3] > 128) any[Y * W + X] = 1; } }
let mask = new Uint8Array(W * H), n0 = 0;
for (const b of boxes) { const [bx, by, bw, bh] = b.split(",").map(Number);
  for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) { const o = y * W + x; if (ref.data[o * 4 + 3] > 128 && !any[o]) { mask[o] = 1; n0++; } } }
for (let k = 0; k < DIL; k++) { const m2 = mask.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const o = y * W + x; if (!mask[o] && (mask[o - 1] || mask[o + 1] || mask[o - W] || mask[o + W]) && ref.data[o * 4 + 3] > 0) m2[o] = 1; } mask = m2; }
const img = readPng(path.join(dir, T.file)), sb = T.srcBox, s = T.scale;
const samp = (fx, fy) => { const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0, out = [0, 0, 0, 0];
  for (const [xx, yy, w] of [[x0, y0, (1 - ax) * (1 - ay)], [x0 + 1, y0, ax * (1 - ay)], [x0, y0 + 1, (1 - ax) * ay], [x0 + 1, y0 + 1, ax * ay]]) {
    const o = (Math.min(H - 1, Math.max(0, yy)) * W + Math.min(W - 1, Math.max(0, xx))) * 4, a = ref.data[o + 3] * w;
    out[0] += ref.data[o] * a; out[1] += ref.data[o + 1] * a; out[2] += ref.data[o + 2] * a; out[3] += a; }
  return out[3] > 0 ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3]] : [0, 0, 0, 0]; };
let n = 0;
// 部件分辨率下遍历：原图坐标 X = T.x + (u - sb.x + 0.5)·s − 0.5（u 可超出 srcBox，补洞可以长出原包围盒，但不出画布）
for (let v = 0; v < img.h; v++) for (let u = 0; u < img.w; u++) {
  const fx = T.x + (u - sb.x + 0.5) * s - 0.5, fy = T.y + (v - sb.y + 0.5) * s - 0.5, X = Math.round(fx), Y = Math.round(fy);
  if (X < 0 || Y < 0 || X >= W || Y >= H || !mask[Y * W + X]) continue;
  const i = (v * img.w + u) * 4; if (img.data[i + 3] >= 250 && !ALL) continue; if (ALL) img.data[i + 3] = 0;
  const c = samp(fx, fy), a0 = img.data[i + 3] / 255, a1 = c[3] / 255, ao = a0 + a1 * (1 - a0);
  if (ao <= 0) continue;
  for (let k = 0; k < 3; k++) img.data[i + k] = Math.round((img.data[i + k] * a0 + c[k] * a1 * (1 - a0)) / ao);
  img.data[i + 3] = Math.round(ao * 255); n++;
}
writePng(path.join(dir, T.file), img);
// 补出包围盒之外的话，srcBox 不变会裁掉补丁：重算 srcBox 并同步 layout 的 x / y / w / h
let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
const nb = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
if (nb.x !== sb.x || nb.y !== sb.y || nb.w !== sb.w || nb.h !== sb.h) {
  T.x = Math.round(T.x + (nb.x - sb.x) * s); T.y = Math.round(T.y + (nb.y - sb.y) * s); T.w = Math.round(nb.w * s); T.h = Math.round(nb.h * s); T.srcBox = nb;
}
T.patched = [...(T.patched || []), { boxes, all: ALL, dilate: DIL, holePx: n0, wrotePx: n, from: lay.ref }];
fs.writeFileSync(lf, JSON.stringify(lay, null, 1));
console.log(`${name}: 洞 ${n0} 原图 px，写入部件 ${n} px；srcBox ${JSON.stringify(nb)}`);
