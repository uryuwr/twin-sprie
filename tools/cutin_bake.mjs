// 切入演出立绘烘焙：src/render/cutin/portraits.js 的源图 → assets/cutin/<key>.webp + src/render/cutin/rigs_data.js（局部形变权重网格）。
// 用法（工程根目录）：node tools/cutin_bake.mjs [key …] [--rig-only] [--sheet]
//   --rig-only  只重算权重（纯 node，单线程，每张约 1 秒），不开浏览器
//   --sheet     另出 work/shots/cutin_rig_<key>.png（权重热力图叠在立绘上，自检用）
// 权重怎么来（"程序自动遮罩"，不需要图层分离件）：
//   1. α 下采样 4 倍 → 实心区 → 到透明区的距离（欧氏 EDT）= 厚度；edge = 1 − smoothstep(8, sway.edge, 厚度)：离轮廓近的才摆（发束、下摆、飘带；半透明的纱、烟一律摆）；
//   2. far = smoothstep(near·F, far·F, 到头心距离)（F = 眼到下巴一张脸高，头心 = 眼下 0.35F）：离头越远摆得越多，发根不动、发梢摆满；
//   3. protect 区（脸、持武器的手、武器、光弧、腿）按 40 px 羽化压到 0；透明处沿用最近像素的权重，再 48 px 盒式模糊防撕裂；
//   4. 在 cell × cell 的网格顶点上取样（w 0–255、相位用 d 归一 0–255），每格记一位"有没有像素"（occ）。
// webp：经 tools/slot.mjs 槽位锁开一个无头 Chromium（本机没有 webp 编码器），缩到源图 × BAKE_K，toBlob('image/webp', 0.88)。约 10 秒，跑完即关。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { PORTRAITS, CUTIN_SRC_DIR, BAKE_K } = await imp("src/render/cutin/portraits.js");
const { readPng, writePng } = await imp("tools/png.mjs");

const args = process.argv.slice(2);
const RIG_ONLY = args.includes("--rig-only"), SHEET = args.includes("--sheet");
const keys = args.filter((a) => !a.startsWith("--"));
const want = keys.length ? keys : Object.keys(PORTRAITS);
for (const k of want) if (!PORTRAITS[k]) throw new Error("portraits.js 里没有 " + k);
const SRC = path.resolve(ROOT, CUTIN_SRC_DIR);
const GEN = path.join(ROOT, "src", "render", "cutin", "rigs_data.js");
const OUT = path.join(ROOT, "assets", "cutin");
fs.mkdirSync(OUT, { recursive: true });
const CELL = 72, DS = 4;

/** 1D 平方距离变换（Felzenszwalb & Huttenlocher 2012）。 */
function edt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    while (true) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break; }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
}
/** 2D 欧氏距离：seed 为真的像素距离 0，其余 = 到最近 seed 的距离（像素）。 */
function edt(seed, W, H) {
  const INF = 1e12, g = new Float64Array(W * H), n = Math.max(W, H);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < W * H; i++) g[i] = seed[i] ? 0 : INF;
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = g[y * W + x]; edt1(f, H, d, v, z); for (let y = 0; y < H; y++) g[y * W + x] = d[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = g[y * W + x]; edt1(f, W, d, v, z); for (let x = 0; x < W; x++) g[y * W + x] = Math.sqrt(d[x]); }
  return g;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function segDist(px, py, [x0, y0, x1, y1, r]) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy)) - r;
}
function boxDist(px, py, [x, y, w, h]) {
  const dx = Math.max(x - px, 0, px - (x + w)), dy = Math.max(y - py, 0, py - (y + h));
  return dx || dy ? Math.hypot(dx, dy) : -Math.min(px - x, x + w - px, py - y, y + h - py);
}

function buildRig(P) {
  const img = readPng(path.join(SRC, P.file));
  if (img.w !== P.w || img.h !== P.h) throw new Error(`${P.key}: 源图尺寸 ${img.w}×${img.h} ≠ 表里 ${P.w}×${P.h}`);
  const W = Math.ceil(img.w / DS), H = Math.ceil(img.h / DS);
  const solid = new Uint8Array(W * H), anyA = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0, mx = 0;
    for (let yy = y * DS; yy < Math.min(img.h, y * DS + DS); yy++) for (let xx = x * DS; xx < Math.min(img.w, x * DS + DS); xx++) { const a = img.data[(yy * img.w + xx) * 4 + 3]; s += a; n++; if (a > mx) mx = a; }
    solid[y * W + x] = s / n > 110 ? 1 : 0; anyA[y * W + x] = mx > 16 ? 1 : 0;
  }
  const notSolid = solid.map((v) => 1 - v);
  const din = edt(notSolid, W, H);                       // 到透明区的距离（实心区内部厚度，下采样像素）
  // 头心：眼—下巴往下 0.35 张脸；F = 一张脸高（眼到下巴）
  const F = P.chin - P.eye[1], hx = P.eye[0], hy = P.eye[1] + 0.35 * F;
  const S = P.sway, r0 = S.near * F, r1 = S.far * F;
  const raw = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, sx = x * DS + DS / 2, sy = y * DS + DS / 2;
    if (!anyA[i]) { raw[i] = -1; continue; }
    const edge = solid[i] ? 1 - sstep(8, S.edge, din[i] * DS) : 1;          // 离轮廓近（发束、下摆、飘带）才摆；厚实的内部不动
    const far = sstep(r0, r1, Math.hypot(sx - hx, sy - hy));                 // 离头越远摆得越多（发梢 > 发根）
    let pd = Infinity;
    for (const b of P.protect.box) pd = Math.min(pd, boxDist(sx, sy, b));
    for (const s of P.protect.seg) pd = Math.min(pd, segDist(sx, sy, s));
    raw[i] = edge * far * sstep(0, 40, pd);
  }
  // 透明区沿用最近像素的权重（顶点落在透明处时不突变），再做一次 48 px 盒式模糊防撕裂
  const fill = new Float32Array(W * H);
  { const seed = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) seed[i] = raw[i] >= 0 ? 1 : 0;
    // 最近像素：按行列各扫一遍（近似即可）
    for (let i = 0; i < W * H; i++) fill[i] = raw[i] >= 0 ? raw[i] : -1;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) { let last = -1; for (let x = 0; x < W; x++) { const i = y * W + x; if (fill[i] >= 0) last = fill[i]; else if (last >= 0) fill[i] = last; } last = -1; for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (fill[i] >= 0 && seed[i]) last = fill[i]; else if (fill[i] < 0 && last >= 0) fill[i] = last; } }
      for (let x = 0; x < W; x++) { let last = -1; for (let y = 0; y < H; y++) { const i = y * W + x; if (fill[i] >= 0) last = fill[i]; else if (last >= 0) fill[i] = last; } last = -1; for (let y = H - 1; y >= 0; y--) { const i = y * W + x; if (fill[i] >= 0) last = fill[i]; else if (last >= 0) fill[i] = last; } }
    }
    for (let i = 0; i < W * H; i++) if (fill[i] < 0) fill[i] = 0; }
  const BR = Math.round(48 / DS), tmp = new Float32Array(W * H), wmap = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let acc = 0; for (let x = -BR; x < W + BR; x++) { const a = fill[y * W + Math.min(W - 1, Math.max(0, x + BR))], b = fill[y * W + Math.min(W - 1, Math.max(0, x - BR - 1))]; acc += a - (x - BR - 1 >= -BR ? b : 0); if (x >= 0 && x < W) tmp[y * W + x] = acc / (2 * BR + 1); } }
  for (let x = 0; x < W; x++) { let acc = 0; for (let y = -BR; y < H + BR; y++) { const a = tmp[Math.min(H - 1, Math.max(0, y + BR)) * W + x], b = tmp[Math.min(H - 1, Math.max(0, y - BR - 1)) * W + x]; acc += a - (y - BR - 1 >= -BR ? b : 0); if (y >= 0 && y < H) wmap[y * W + x] = acc / (2 * BR + 1); } }
  const wAt = (sx, sy) => {
    const x = Math.min(W - 1, Math.max(0, Math.round(sx / DS))), y = Math.min(H - 1, Math.max(0, Math.round(sy / DS)));
    let pd = Infinity;
    for (const b of P.protect.box) pd = Math.min(pd, boxDist(sx, sy, b));
    for (const s of P.protect.seg) pd = Math.min(pd, segDist(sx, sy, s));
    return { w: Math.min(1, wmap[y * W + x] * 1.25) * sstep(0, 24, pd), d: Math.hypot(sx - hx, sy - hy) };
  };
  const cols = Math.ceil(img.w / CELL), rows = Math.ceil(img.h / CELL);
  const w = [], ph = [], occ = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const r = wAt(Math.min(img.w, i * CELL), Math.min(img.h, j * CELL));
    w.push(Math.round(r.w * 255)); ph.push(Math.round(Math.min(1, r.d / (P.sway.far * (P.chin - P.eye[1]) * 1.4)) * 255));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let o = 0;
    for (let y = Math.floor(j * CELL / DS); y < Math.min(H, Math.ceil((j + 1) * CELL / DS)) && !o; y++)
      for (let x = Math.floor(i * CELL / DS); x < Math.min(W, Math.ceil((i + 1) * CELL / DS)); x++) if (anyA[y * W + x]) { o = 1; break; }
    occ.push(o);
  }
  let moving = 0, stat = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!occ[j * cols + i]) continue;
    const v = (a, b) => w[b * (cols + 1) + a];
    if (Math.max(v(i, j), v(i + 1, j), v(i, j + 1), v(i + 1, j + 1)) > 2) moving++; else stat++;
  }
  const rig = { cell: CELL, cols, rows, w, ph, occ };
  if (SHEET) {
    const out = { w: img.w, h: img.h, data: new Uint8ClampedArray(img.w * img.h * 4) };
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const i = (y * img.w + x) * 4, a = img.data[i + 3] / 255;
      const lum = (img.data[i] * 0.3 + img.data[i + 1] * 0.59 + img.data[i + 2] * 0.11) * a;
      const r = wAt(x, y).w;
      out.data[i] = lum * 0.45 + 255 * r * 0.8;
      out.data[i + 1] = lum * 0.45 + 40 * r;
      out.data[i + 2] = lum * 0.45 + 60 * (1 - r) * a;
      out.data[i + 3] = 255;
      if (x % CELL === 0 || y % CELL === 0) { out.data[i] = 70; out.data[i + 1] = 70; out.data[i + 2] = 70; }
    }
    const f = path.join(ROOT, "work", "shots", `cutin_rig_${P.key}.png`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    writePng(f, out);
    console.log("     热力图 → " + path.relative(ROOT, f));
  }
  return { rig, moving, stat };
}

// —— 1. 权重 ——
let old = {};
try { old = (await import(pathToFileURL(GEN).href + "?t=" + Date.now())).CUTIN_RIGS || {}; } catch (e) { old = {}; }
const rigs = {};
for (const k of Object.keys(PORTRAITS)) if (old[k] && PORTRAITS[k].sway) rigs[k] = old[k];
for (const k of want) {
  const P = PORTRAITS[k];
  if (!P.sway) { delete rigs[k]; console.log(`skip ${k}（sway: null，不做局部形变）`); continue; }
  const t0 = Date.now(), r = buildRig(P);
  rigs[k] = r.rig;
  console.log(`ok   ${k.padEnd(7)} 网格 ${r.rig.cols}×${r.rig.rows}（格 ${CELL}px）摆动格 ${r.moving} · 静止格 ${r.stat} · ${Date.now() - t0} ms`);
}
const ser = (o) => "Object.freeze(" + JSON.stringify(o) + ")";
fs.writeFileSync(GEN, `/* 生成文件，勿手改：node tools/cutin_bake.mjs [--rig-only]（来源 src/render/cutin/portraits.js + 源图 α）。
 * 每个立绘一张局部形变网格：cell 源图像素一格，cols × rows 格；w / ph 是 (cols+1)×(rows+1) 个顶点的权重与相位（0–255），occ 是每格有没有像素。 */
export const CUTIN_RIGS = Object.freeze({
${Object.keys(rigs).sort().map((k) => ` ${k}: ${ser(rigs[k])},`).join("\n")}
});
`);
console.log("写入 " + path.relative(ROOT, GEN));

// —— 2. webp ——
if (!RIG_ONLY) {
  const { acquireSlot, chromeExe } = await imp("tools/slot.mjs");
  const { chromium } = await import("playwright-core");
  await acquireSlot();
  const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
  try {
    const page = await browser.newPage();
    await page.route("http://bake.local/**", (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>bake</title>" });
      const f = path.join(SRC, decodeURIComponent(u.pathname.slice(1)));
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ contentType: "image/png", body: fs.readFileSync(f) });
    });
    await page.goto("http://bake.local/");
    for (const k of want) {
      const P = PORTRAITS[k];
      const b64 = await page.evaluate(async ({ file, K }) => {
        const im = new Image(); im.src = "/" + file.split("/").map(encodeURIComponent).join("/"); await im.decode();
        // 逐级减半再缩到目标（避免一次大比例缩小的锯齿）
        let src = im, w = im.naturalWidth, h = im.naturalHeight;
        const tw = Math.round(w * K), th = Math.round(h * K);
        while (w / 2 >= tw) { const c = document.createElement("canvas"); c.width = Math.round(w / 2); c.height = Math.round(h / 2); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, c.width, c.height); src = c; w = c.width; h = c.height; }
        const c = document.createElement("canvas"); c.width = tw; c.height = th;
        const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, tw, th);
        const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.88));
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return btoa(s);
      }, { file: P.file, K: BAKE_K });
      const f = path.join(OUT, k + ".webp");
      fs.writeFileSync(f, Buffer.from(b64, "base64"));
      console.log(`ok   ${k.padEnd(7)} → assets/cutin/${k}.webp ${Math.round(P.w * BAKE_K)}×${Math.round(P.h * BAKE_K)} ${(fs.statSync(f).size / 1024).toFixed(0)} KB`);
    }
  } finally { await browser.close(); }
}
