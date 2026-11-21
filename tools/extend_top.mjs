// 部件顶边向上延伸（关节重叠不够时，把被遮挡的根部补长）：node tools/extend_top.mjs <图层目录> <部件名> <延伸像素（原图坐标）> [--cover 名字,名字]
// 每列取顶边往下 sample 行（默认 4 行，避开抗锯齿边）的像素向上平铺 E/scale 行；画布不够就向上扩。
// --band B：只延伸顶边在最高点以下 B 部件像素内的列（默认 30，只延平切口，不把斜着的侧边也往上拉）。
// 结果写回身份名文件，更新 layout 的 srcBox / x / y / w / h，并记 extended 字段。
// 检查：延伸出来的像素里，在静止姿势下没有被 --cover 列出的部件挡住的个数（应接近 0，否则会露出来）。
import fs from "node:fs";
import path from "node:path";
import { readPng, writePng, resize } from "./png.mjs";
const argv = process.argv.slice(2);
const ci = argv.indexOf("--cover"), cover = ci >= 0 ? argv[ci + 1].split(",") : [];
const bi = argv.indexOf("--band"), BAND = bi >= 0 ? +argv[bi + 1] : 30;
const [dir, name, eS] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--cover" && argv[i - 1] !== "--band");
const lf = path.join(dir, "layout.json"), lay = JSON.parse(fs.readFileSync(lf, "utf8"));
const T = lay.parts.find((p) => p.name === name), s = T.scale, E = Math.round(+eS / s), SAMPLE = 4;
const src = readPng(path.join(dir, T.file)), sb = T.srcBox;
const pad = Math.max(0, E - sb.y + 2);
const img = { w: src.w, h: src.h + pad, data: new Uint8Array(src.w * (src.h + pad) * 4) };
img.data.set(src.data, pad * src.w * 4);
const top = new Int32Array(img.w).fill(-1);
for (let x = 0; x < img.w; x++) for (let y = 0; y < img.h; y++) if (img.data[(y * img.w + x) * 4 + 3] > 200) { top[x] = y; break; }
let minTop = 1e9; for (let x = 0; x < img.w; x++) if (top[x] >= 0 && top[x] < minTop) minTop = top[x];
const added = [];
for (let x = 0; x < img.w; x++) { if (top[x] < 0 || top[x] - minTop > BAND) continue; const sy = Math.min(img.h - 1, top[x] + SAMPLE), si = (sy * img.w + x) * 4;
  for (let y = Math.max(0, top[x] - E); y < top[x] + SAMPLE; y++) { const i = (y * img.w + x) * 4; if (img.data[i + 3] >= 250 && y >= top[x]) continue;
    if (img.data[i + 3] < 250) added.push(x, y); img.data[i] = img.data[si]; img.data[i + 1] = img.data[si + 1]; img.data[i + 2] = img.data[si + 2]; img.data[i + 3] = 255; } }
writePng(path.join(dir, T.file), img);
let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
const nb = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, osb = { ...sb, y: sb.y + pad };
T.x = Math.round(T.x + (nb.x - osb.x) * s); T.y = Math.round(T.y + (nb.y - osb.y) * s); T.w = Math.round(nb.w * s); T.h = Math.round(nb.h * s); T.srcBox = nb;
// 露出检查
const crop = (im, b) => { const o = new Uint8Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(im.data.subarray(((b.y + y) * im.w + b.x) * 4, ((b.y + y) * im.w + b.x + b.w) * 4), y * b.w * 4); return { w: b.w, h: b.h, data: o }; };
const rs = (im, nw, nh) => { while (im.w > nw * 2 && im.h > nh * 2) im = resize(im, Math.ceil(im.w / 2), Math.ceil(im.h / 2)); return resize(im, nw, nh); };
const C = cover.map((n) => { const L = lay.parts.find((p) => p.name === n); return { L, p: rs(crop(readPng(path.join(dir, L.file)), L.srcBox), L.w, L.h) }; });
const seen = new Set(); let vis = 0, tot = 0;
for (let k = 0; k < added.length; k += 2) { const X = Math.round(T.x + (added[k] - nb.x + 0.5) * s), Y = Math.round(T.y + (added[k + 1] - nb.y + 0.5) * s), key = Y * 4096 + X; if (seen.has(key)) continue; seen.add(key); tot++;
  if (!C.some(({ L, p }) => { const x = X - L.x, y = Y - L.y; return x >= 0 && y >= 0 && x < p.w && y < p.h && p.data[(y * p.w + x) * 4 + 3] > 200; })) vis++; }
T.extended = [...(T.extended || []), { top: +eS, coveredBy: cover, exposedPx: vis, addedPx: tot }];
fs.writeFileSync(lf, JSON.stringify(lay, null, 1));
console.log(`${name}: 顶边上延 ${eS} 原图 px（部件 ${E} px），新增 ${tot} 原图 px，静止姿势下露出 ${vis} px；srcBox ${JSON.stringify(nb)}`);
