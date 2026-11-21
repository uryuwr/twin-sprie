// 透明底检查：node tools/png_check.mjs <png...> → 尺寸、colortype、四边 4px 一圈 α 统计、全图 α 分布、半透明像素平均亮度（判黑边/白边）、四条外边上的不透明像素数、alpha 包围盒
import fs from "node:fs";
import path from "node:path";
import { readPng, alphaBox } from "./png.mjs";
const files = process.argv.slice(2);
for (const f of files) {
  const b = fs.readFileSync(f);
  const sig = b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], ctype = b[25], inter = b[28];
  let line = `${path.basename(f)}  sig=${sig} ${w}x${h} depth=${depth} ctype=${ctype} interlace=${inter}`;
  try {
    const img = readPng(f), d = img.data;
    // edge stats: 4 borders, width 4 px
    let n = 0, a0 = 0, aLow = 0, aSum = 0, rgbSum = 0, opaqueN = 0;
    const edge = (x, y) => { const i = (y * w + x) * 4, a = d[i + 3]; n++; aSum += a; if (a === 0) a0++; if (a <= 8) aLow++; if (a > 128) { opaqueN++; rgbSum += (d[i] + d[i + 1] + d[i + 2]) / 3; } };
    for (let k = 0; k < 4; k++) { for (let x = 0; x < w; x++) { edge(x, k); edge(x, h - 1 - k); } for (let y = 4; y < h - 4; y++) { edge(k, y); edge(w - 1 - k, y); } }
    // whole-image alpha histogram
    let tot = w * h, t0 = 0, tFull = 0, tSemi = 0;
    for (let i = 0; i < tot; i++) { const a = d[i * 4 + 3]; if (a === 0) t0++; else if (a === 255) tFull++; else tSemi++; }
    // per-edge: fraction of opaque pixels on outermost row/col (detects subject cut by frame)
    const side = { top: 0, bottom: 0, left: 0, right: 0 };
    for (let x = 0; x < w; x++) { if (d[x * 4 + 3] > 128) side.top++; if (d[((h - 1) * w + x) * 4 + 3] > 128) side.bottom++; }
    for (let y = 0; y < h; y++) { if (d[(y * w) * 4 + 3] > 128) side.left++; if (d[(y * w + w - 1) * 4 + 3] > 128) side.right++; }
    // dark fringe: semi-transparent pixels' mean luminance
    let fr = 0, fN = 0; for (let i = 0; i < tot; i++) { const a = d[i * 4 + 3]; if (a > 16 && a < 200) { fr += (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3; fN++; } }
    const box = alphaBox(img);
    line += `\n   edge(4px ring): n=${n} a==0 ${(a0 / n * 100).toFixed(1)}%  a<=8 ${(aLow / n * 100).toFixed(1)}%  meanA=${(aSum / n).toFixed(1)}  opaque=${opaqueN}${opaqueN ? ` meanRGB=${(rgbSum / opaqueN).toFixed(0)}` : ""}`;
    line += `\n   whole: a=0 ${(t0 / tot * 100).toFixed(1)}%  a=255 ${(tFull / tot * 100).toFixed(1)}%  semi ${(tSemi / tot * 100).toFixed(1)}%  semiMeanLum=${fN ? (fr / fN).toFixed(0) : "-"}`;
    line += `\n   opaque px on outer edge: top=${side.top} bottom=${side.bottom} left=${side.left} right=${side.right}  alphaBox=${box ? `${box.x},${box.y} ${box.w}x${box.h}` : "none"}`;
  } catch (e) { line += `\n   readPng error: ${e.message}`; }
  console.log(line);
}
