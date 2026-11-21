// 抠图：把纯色底的生图立绘变成透明底 PNG（在无头 Chromium 的 canvas 里处理，不依赖额外库）。
// 用法：node tools/cutout.mjs <输入.png> <输出.png> [--flip] [--t1=14] [--t2=40] [--band=6]
//   底色取图片四边像素的中位数；从四边做漫水填充（与底色差 < t1 → 全透明），
//   再在透明区外侧 band 像素内按色差做柔边（t1..t2 线性过渡），并去掉边缘混进来的底色。
//   --flip 水平翻转（立绘统一朝右）。
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe } from "./slot.mjs";

const args = process.argv.slice(2);
const [src, dst] = args.filter((a) => !a.startsWith("--"));
const opt = Object.fromEntries(args.filter((a) => a.startsWith("--")).map((a) => { const [k, v] = a.slice(2).split("="); return [k, v === undefined ? true : Number(v)]; }));
const t1 = opt.t1 ?? 14, t2 = opt.t2 ?? 40, band = opt.band ?? 6, flip = !!opt.flip;

await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
const page = await browser.newPage();
const b64 = fs.readFileSync(src).toString("base64");
const out = await page.evaluate(async ({ b64, t1, t2, band, flip }) => {
  const img = new Image();
  img.src = "data:image/png;base64," + b64;
  await img.decode();
  const w = img.width, h = img.height;
  const cv = new OffscreenCanvas(w, h), cx = cv.getContext("2d");
  if (flip) { cx.translate(w, 0); cx.scale(-1, 1); }
  cx.drawImage(img, 0, 0);
  const id = cx.getImageData(0, 0, w, h), d = id.data, n = w * h;
  // 底色：四边像素各通道中位数
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const med = (c) => { const a = border.map((i) => d[i * 4 + c]).sort((p, q) => p - q); return a[a.length >> 1]; };
  const bg = [med(0), med(1), med(2)];
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = Math.max(Math.abs(d[i * 4] - bg[0]), Math.abs(d[i * 4 + 1] - bg[1]), Math.abs(d[i * 4 + 2] - bg[2]));
  // 漫水填充
  const state = new Uint8Array(n); // 1 = 底
  const q = new Int32Array(n); let qh = 0, qt = 0;
  for (const i of border) if (!state[i] && dist[i] < t1) { state[i] = 1; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
      if (j >= 0 && !state[j] && dist[j] < t1) { state[j] = 1; q[qt++] = j; }
  }
  // 到底区的距离（band 以内）
  const near = new Uint8Array(n).fill(255);
  qh = 0; qt = 0;
  for (let i = 0; i < n; i++) if (state[i]) { near[i] = 0; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i / w) | 0, nd = near[i] + 1;
    if (nd > band) continue;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
      if (j >= 0 && near[j] > nd) { near[j] = nd; q[qt++] = j; }
  }
  let kept = 0;
  for (let i = 0; i < n; i++) {
    let a = 1;
    if (state[i]) a = 0;
    else if (near[i] <= band) a = Math.min(1, Math.max(0, (dist[i] - t1) / (t2 - t1)));
    if (a > 0 && a < 1) for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.min(255, Math.max(0, (d[i * 4 + c] - (1 - a) * bg[c]) / a));
    d[i * 4 + 3] = Math.round(a * 255);
    if (a > 0) kept++;
  }
  cx.putImageData(id, 0, 0);
  const blob = await cv.convertToBlob({ type: "image/png" });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { png: btoa(s), bg, w, h, kept: kept / n };
}, { b64, t1, t2, band, flip });
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, Buffer.from(out.png, "base64"));
console.log(`底色 rgb(${out.bg}) 尺寸 ${out.w}×${out.h} 保留 ${(out.kept * 100).toFixed(1)}% → ${dst}`);
await browser.close();
