// 图层对齐 v2：即梦【图层分离】网页版下载的部件被各自裁切、缩放，丢了在原图里的位置。
// v1 在全图上盲搜，小部件常被匹配到错误的小尺度位置；v2 改为"人工粗估 + 限域精搜"：
//   hints.json 给每个部件一个粗略包围盒 box=[x,y,w,h]（原图坐标，含被遮挡、被补全的部分），
//   脚本只在 box 推出的缩放 ±range（默认 25%）、中心 ±px（默认 60px）内搜索。
// 打分：按"颜色鲁棒内点率"——部件采样点与原图同位置的颜色差 d（RGB 绝对差之和），贡献 max(0, 1 − d/T)，
//   被别的部件挡住的点贡献 0、不会把位置拉偏；采样点按部件自身的亮度梯度加权（多取线条和边缘），定位更锐。
// 金字塔：1/4 分辨率全域粗搜 → 1/2 精搜前 6 个候选 → 原分辨率 1px / 0.2% 步长终搜。
// 误差估计：把部件按结果摆好，切成 40px 小块，每块在 ±6px 内独立找最佳偏移；有纹理的块的偏移中位数 / P90 就是对齐误差。
// 产出：<层目录>/layout.json；<预览目录>/_rebuild.png（按 z 叠的复原图）、_compare.png（原图 | 复原 | 差异）、_edges.png（红 = 原图边缘，青 = 复原边缘，重合为白）。
// 用法：node tools/align_layers.mjs <图层目录> [--hints 文件] [--out 预览目录] [--only 名字,名字] [--rename]
//   hints 可选 rot（度，屏幕坐标，正 = 顺时针）：部件被重画时歪了，先把原件旋转再对齐（band_shift 诊断见 美术风格/工具.md）。
//   --rename：原始文件移到 <图层目录>/_raw/，另存一份身份名（hints 里的 name）.png；再次运行时自动从 _raw 读。
// 单进程，整组 12 个部件约 1 分钟，只占一个核。
import fs from "node:fs";
import path from "node:path";
import { readPng, writePng, resize, alphaBox } from "./png.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const valued = new Set(["--hints", "--out", "--only"]);
const dir = argv.find((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1]));
if (!dir) { console.log("用法：node tools/align_layers.mjs <图层目录> [--hints 文件] [--out 预览目录] [--only a,b] [--rename]"); process.exit(1); }
const hintsFile = opt("--hints", path.join(dir, "hints.json"));
const hints = JSON.parse(fs.readFileSync(hintsFile, "utf8"));
const outDir = opt("--out", dir);
const only = opt("--only", "") ? new Set(opt("--only").split(",")) : null;
const doRename = argv.includes("--rename");
fs.mkdirSync(outDir, { recursive: true });

const refFile = path.resolve(path.dirname(hintsFile), hints.ref);
const ref = readPng(refFile);
const rawPath = (f) => (fs.existsSync(path.join(dir, f)) ? path.join(dir, f) : path.join(dir, "_raw", f));

// ---------- 图像小工具 ----------
// 旋转（hints 的 rot，度，屏幕坐标，正 = 顺时针）：部件被重画时整体歪了 1–2°（火枪少女两腿、垂手前臂），
// 只靠缩放 + 平移对不齐，偏移会沿部件长度线性漂移。整张原件绕画布中心旋转（预乘 α 双线性，画布扩大到能装下），
// 再照常裁 α 包围盒对齐；--rename 时身份名文件写旋转后的结果（_raw 仍是原件）。
function rotateImg(img, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const W = Math.ceil(Math.abs(img.w * c) + Math.abs(img.h * s)), H = Math.ceil(Math.abs(img.w * s) + Math.abs(img.h * c));
  const out = new Uint8Array(W * H * 4), sx0 = img.w / 2, sy0 = img.h / 2, dx0 = W / 2, dy0 = H / 2, D = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x + 0.5 - dx0, v = y + 0.5 - dy0, fx = c * u + s * v + sx0 - 0.5, fy = -s * u + c * v + sy0 - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (const [xx, yy, wgt] of [[x0, y0, (1 - ax) * (1 - ay)], [x0 + 1, y0, ax * (1 - ay)], [x0, y0 + 1, (1 - ax) * ay], [x0 + 1, y0 + 1, ax * ay]]) {
      if (xx < 0 || yy < 0 || xx >= img.w || yy >= img.h || !wgt) continue;
      const i = (yy * img.w + xx) * 4, al = D[i + 3] * wgt;
      r += D[i] * al; g += D[i + 1] * al; b += D[i + 2] * al; a += al;
    }
    const o = (y * W + x) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = Math.round(a); }
  }
  return { w: W, h: H, data: out };
}
const loadPart = (raw, rot) => (rot ? rotateImg(readPng(rawPath(raw)), rot) : readPng(rawPath(raw)));
function crop(img, b) {
  const out = new Uint8Array(b.w * b.h * 4);
  for (let y = 0; y < b.h; y++) out.set(img.data.subarray(((b.y + y) * img.w + b.x) * 4, ((b.y + y) * img.w + b.x + b.w) * 4), y * b.w * 4);
  return { w: b.w, h: b.h, data: out };
}
// 大比例缩小先逐级减半（等于 2×2 盒式平均），避免双线性直接缩 4 倍时的锯齿
function resizeGood(img, nw, nh) {
  while (img.w > nw * 2 && img.h > nh * 2) img = resize(img, Math.ceil(img.w / 2), Math.ceil(img.h / 2));
  return resize(img, Math.max(1, nw), Math.max(1, nh));
}
function gradMag(img) {
  const { w, h, data } = img, L = new Float32Array(w * h), G = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) * (data[i * 4 + 3] / 255);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = L[i + 1 - w] + 2 * L[i + 1] + L[i + 1 + w] - L[i - 1 - w] - 2 * L[i - 1] - L[i - 1 + w];
    const gy = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
    G[i] = Math.sqrt(gx * gx + gy * gy);
  }
  return G;
}
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
// 采样点：α > 230 的像素，按梯度加权（拒绝采样），存成平铺数组 [u, v, r, g, b, ...]
function samples(img, n) {
  const G = gradMag(img), out = [];
  let gmax = 1; for (let i = 0; i < G.length; i++) if (G[i] > gmax) gmax = G[i];
  const gref = Math.min(gmax, 160);
  for (let t = 0; out.length < n * 5 && t < n * 400; t++) {
    const x = Math.floor(rnd() * img.w), y = Math.floor(rnd() * img.h), i = y * img.w + x;
    if (img.data[i * 4 + 3] < 230) continue;
    if (rnd() > 0.25 + 0.75 * Math.min(1, G[i] / gref)) continue;
    out.push((x + 0.5) / img.w, (y + 0.5) / img.h, img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  }
  return new Float32Array(out);
}
// 颜色鲁棒内点率。R = 某一级原图；(cx, cy) 为部件中心（该级坐标），pw × ph 为部件在该级的尺寸
function scoreC(R, S, cx, cy, pw, ph, T) {
  const X = cx - pw / 2, Y = cy - ph / 2, n = S.length / 5, Rw = R.w, Rh = R.h, D = R.data;
  let acc = 0;
  for (let k = 0; k < S.length; k += 5) {
    const px = Math.floor(X + S[k] * pw), py = Math.floor(Y + S[k + 1] * ph);
    if (px < 0 || py < 0 || px >= Rw || py >= Rh) continue;
    const i = (py * Rw + px) * 4;
    if (D[i + 3] < 40) continue;
    const d = Math.abs(S[k + 2] - D[i]) + Math.abs(S[k + 3] - D[i + 1]) + Math.abs(S[k + 4] - D[i + 2]);
    if (d < T) acc += 1 - d / T;
  }
  return acc / n;
}

// 边缘模式（mode: "edge" / "mix"）：部件被重画过、颜色和原图对不上时（例如即梦把手套画成偏紫灰），
// 改比"梯度方向"：部件边缘点的法向 n 与原图同位置梯度 g 的 |n·g| / max(|g|, G0)。与颜色无关，对亮暗反相也不敏感。
const G0 = 40;
function sobel(img) {
  const { w, h, data } = img, L = new Float32Array(w * h), gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const a = data[i * 4 + 3] / 255; L[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) * a + 128 * (1 - a); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    gx[i] = L[i + 1 - w] + 2 * L[i + 1] + L[i + 1 + w] - L[i - 1 - w] - 2 * L[i - 1] - L[i - 1 + w];
    gy[i] = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
  }
  return { gx, gy };
}
function edgeSamples(img, n) {
  const { gx, gy } = sobel(img), out = [];
  for (let t = 0; out.length < n * 4 && t < n * 600; t++) {
    const x = 1 + Math.floor(rnd() * (img.w - 2)), y = 1 + Math.floor(rnd() * (img.h - 2)), i = y * img.w + x;
    if (img.data[i * 4 + 3] < 20) continue;
    const m = Math.hypot(gx[i], gy[i]);
    if (m < G0 || rnd() > Math.min(1, m / 400)) continue;
    out.push((x + 0.5) / img.w, (y + 0.5) / img.h, gx[i] / m, gy[i] / m);
  }
  return new Float32Array(out);
}
function edgeScore(Lv, E, cx, cy, pw, ph) {
  const X = cx - pw / 2, Y = cy - ph / 2, Rw = Lv.R.w, Rh = Lv.R.h, gx = Lv.gx, gy = Lv.gy;
  let acc = 0;
  for (let k = 0; k < E.length; k += 4) {
    const px = Math.floor(X + E[k] * pw), py = Math.floor(Y + E[k + 1] * ph);
    if (px < 1 || py < 1 || px >= Rw - 1 || py >= Rh - 1) continue;
    const i = py * Rw + px, gX = gx[i], gY = gy[i];
    acc += Math.abs(E[k + 2] * gX + E[k + 3] * gY) / Math.max(Math.hypot(gX, gY), G0);
  }
  return acc / (E.length / 4);
}

// ---------- 金字塔 ----------
const LV = [0.25, 0.5, 1].map((k) => ({ k, R: k === 1 ? ref : resizeGood(ref, Math.round(ref.w * k), Math.round(ref.h * k)) }));
for (const L of LV) Object.assign(L, sobel(L.R));

function alignPart(P, h) {
  const [bx, by, bw, bh] = h.box, range = h.range ?? 0.25, PX = h.px ?? 60;
  const s0 = Math.sqrt((bw * bh) / (P.w * P.h)), c0x = bx + bw / 2, c0y = by + bh / 2;
  const mode = h.mode ?? "color", wE = mode === "edge" ? 1 : mode === "mix" ? 0.5 : 0;
  const PL = LV.map(({ k }) => resizeGood(P, Math.round(P.w * s0 * k), Math.round(P.h * s0 * k)));
  const S = PL.map((p, li) => samples(p, [700, 1500, 3000][li]));
  const E = wE ? PL.map((p, li) => edgeSamples(p, [500, 1000, 2000][li])) : null;
  const score = (R, Si, cx, cy, pw, ph, T) => {
    const li = R === LV[0].R ? 0 : R === LV[1].R ? 1 : 2;
    return (wE < 1 ? (1 - wE) * scoreC(R, Si, cx, cy, pw, ph, T) : 0) + (wE ? wE * edgeScore(LV[li], E[li], cx, cy, pw, ph) : 0);
  };
  if (h.lock) { // 人工定位：[x, y, scale]（部件几乎全被挡住、无法比对时用）
    const [lx, ly, ls] = h.lock;
    return { scale: ls, x: lx, y: ly, w: Math.round(P.w * ls), h: Math.round(P.h * ls), score: +score(ref, S[2], lx + (P.w * ls) / 2, ly + (P.h * ls) / 2, P.w * ls, P.h * ls, 75).toFixed(3), hintScale: +s0.toFixed(4), hintDelta: null, edgeOfRange: false, locked: true };
  }
  // 1) 1/4 粗搜
  const L0 = LV[0], cands = [];
  for (let s = s0 * (1 - range); s <= s0 * (1 + range); s *= 1.012) {
    const pw = P.w * s * L0.k, ph = P.h * s * L0.k;
    for (let dy = -PX; dy <= PX; dy += 4) for (let dx = -PX; dx <= PX; dx += 4) {
      const v = score(L0.R, S[0], (c0x + dx) * L0.k, (c0y + dy) * L0.k, pw, ph, 110);
      cands.push([v, s, c0x + dx, c0y + dy]);
    }
  }
  cands.sort((a, b) => b[0] - a[0]);
  const top = [];
  for (const c of cands) {
    if (top.every((t) => Math.hypot(t[2] - c[2], t[3] - c[3]) > 14 || Math.abs(Math.log(t[1] / c[1])) > 0.04)) top.push(c);
    if (top.length >= 6) break;
  }
  // 2) 1/2 精搜
  const L1 = LV[1];
  let mid = [-1];
  for (const [, cs, cx, cy] of top)
    for (let s = cs * 0.97; s <= cs * 1.0301; s *= 1.004) {
      const pw = P.w * s * L1.k, ph = P.h * s * L1.k;
      for (let dy = -8; dy <= 8; dy += 2) for (let dx = -8; dx <= 8; dx += 2) {
        const v = score(L1.R, S[1], (cx + dx) * L1.k, (cy + dy) * L1.k, pw, ph, 90);
        if (v > mid[0]) mid = [v, s, cx + dx, cy + dy];
      }
    }
  // 3) 原分辨率终搜
  let fin = [-1];
  for (let s = mid[1] * 0.99; s <= mid[1] * 1.0101; s *= 1.002) {
    const pw = P.w * s, ph = P.h * s;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const v = score(ref, S[2], mid[2] + dx, mid[3] + dy, pw, ph, 75);
      if (v > fin[0]) fin = [v, s, mid[2] + dx, mid[3] + dy];
    }
  }
  const [sc, cx, cy] = fin.slice(1), w = Math.round(P.w * sc), hh = Math.round(P.h * sc);
  return {
    mode, scale: +sc.toFixed(4), x: Math.round(cx - (P.w * sc) / 2), y: Math.round(cy - (P.h * sc) / 2), w, h: hh, score: +fin[0].toFixed(3),
    hintScale: +s0.toFixed(4), hintDelta: [Math.round(cx - c0x), Math.round(cy - c0y), +((sc / s0 - 1) * 100).toFixed(1)],
    edgeOfRange: Math.abs(cx - c0x) > PX - 6 || Math.abs(cy - c0y) > PX - 6 || Math.abs(Math.log(sc / s0)) > Math.log(1 + range) - 0.02,
  };
}

// 误差估计：40px 小块各自在 ±6px 内找最佳偏移
function residual(Ps, X0, Y0, mode = "color") {
  const B = 40, shifts = [];
  if (mode !== "color") { // 边缘版：块内部件边缘点的 |n·g| 在 ±6px 内找最佳偏移
    const { gx, gy } = sobel(Ps), R = LV[2];
    for (let py = 0; py + B <= Ps.h; py += B) for (let px = 0; px + B <= Ps.w; px += B) {
      const pts = [];
      for (let y = Math.max(1, py); y < Math.min(Ps.h - 1, py + B); y++) for (let x = Math.max(1, px); x < Math.min(Ps.w - 1, px + B); x++) {
        const i = y * Ps.w + x, m = Math.hypot(gx[i], gy[i]); if (m > G0 * 1.5 && Ps.data[i * 4 + 3] > 20) pts.push(x, y, gx[i] / m, gy[i] / m);
      }
      if (pts.length < 160) continue;
      let best = [-1], sum = 0, cnt = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        let acc = 0;
        for (let k = 0; k < pts.length; k += 4) {
          const X = X0 + pts[k] + dx, Y = Y0 + pts[k + 1] + dy; if (X < 1 || Y < 1 || X >= ref.w - 1 || Y >= ref.h - 1) continue;
          const o = Y * ref.w + X; acc += Math.abs(pts[k + 2] * R.gx[o] + pts[k + 3] * R.gy[o]) / Math.max(Math.hypot(R.gx[o], R.gy[o]), G0);
        }
        acc /= pts.length / 4; sum += acc; cnt++; if (acc > best[0]) best = [acc, dx, dy];
      }
      if (best[0] > 0.45 && best[0] - sum / cnt > 0.1) shifts.push([best[1], best[2]]);
    }
  } else
  for (let py = 0; py + B <= Ps.h; py += B) for (let px = 0; px + B <= Ps.w; px += B) {
    let cnt = 0;
    for (let y = py; y < py + B; y += 2) for (let x = px; x < px + B; x += 2) if (Ps.data[(y * Ps.w + x) * 4 + 3] > 230) cnt++;
    if (cnt < 300) continue;
    const at = (dx, dy) => {
      let acc = 0, n = 0;
      for (let y = py; y < py + B; y += 2) for (let x = px; x < px + B; x += 2) {
        const i = (y * Ps.w + x) * 4; if (Ps.data[i + 3] <= 230) continue;
        const X = X0 + x + dx, Y = Y0 + y + dy; n++;
        if (X < 0 || Y < 0 || X >= ref.w || Y >= ref.h) continue;
        const o = (Y * ref.w + X) * 4; if (ref.data[o + 3] < 40) continue;
        const d = Math.abs(Ps.data[i] - ref.data[o]) + Math.abs(Ps.data[i + 1] - ref.data[o + 1]) + Math.abs(Ps.data[i + 2] - ref.data[o + 2]);
        if (d < 60) acc += 1 - d / 60;
      }
      return acc / n;
    };
    let best = [-1], sum = 0, m = 0;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const v = at(dx, dy); sum += v; m++; if (v > best[0]) best = [v, dx, dy]; }
    if (best[0] > 0.55 && best[0] - sum / m > 0.12) shifts.push([best[1], best[2]]);
  }
  if (!shifts.length) return { patches: 0 };
  const mags = shifts.map(([a, b]) => Math.hypot(a, b)).sort((a, b) => a - b);
  const mean = shifts.reduce((a, [x, y]) => [a[0] + x / shifts.length, a[1] + y / shifts.length], [0, 0]);
  return { patches: shifts.length, median: +mags[mags.length >> 1].toFixed(1), p90: +mags[Math.floor(mags.length * 0.9)].toFixed(1), meanShift: mean.map((v) => +v.toFixed(1)) };
}

// ---------- 主流程 ----------
const prev = fs.existsSync(path.join(dir, "layout.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "layout.json"), "utf8")) : null;
const layout = [];
for (const h of hints.parts) {
  const old = prev?.parts.find((p) => p.raw === h.raw);
  if (only && !only.has(h.name) && old && (old.rot ?? 0) === (h.rot ?? 0)) { layout.push({ ...old, z: h.z }); continue; }
  const t0 = Date.now();
  const img = loadPart(h.raw, h.rot), srcBox = alphaBox(img, 20), P = crop(img, srcBox);
  const r = alignPart(P, h);
  const Ps = resizeGood(P, r.w, r.h);
  const err = residual(Ps, r.x, r.y, h.mode ?? "color");
  const rec = { name: h.name, file: h.name + ".png", raw: h.raw, ...(h.rot ? { rot: h.rot } : {}), z: h.z, srcBox, ...r, err };
  layout.push(rec);
  console.log(`${h.name.padEnd(12)} 缩放 ${r.scale}  位置 (${r.x},${r.y})  尺寸 ${r.w}×${r.h}  得分 ${r.score}  偏离提示 ${JSON.stringify(r.hintDelta)}${r.edgeOfRange ? " ⚠贴搜索边界" : ""}  误差 ${JSON.stringify(err)}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
layout.sort((a, b) => a.z - b.z);
fs.writeFileSync(path.join(dir, "layout.json"), JSON.stringify({
  _说明: "每个部件：file = 身份名文件（与 _raw/<raw> 像素相同；有 rot 的部件是原件绕画布中心顺时针旋转 rot 度、画布扩大后的结果，已烘焙进 file）；srcBox = 部件在文件里的 α 包围盒；把 srcBox 裁出来缩放 scale 倍（得 w×h），左上角放在原图坐标 (x, y)。z 越大越靠前。err = 40px 小块独立找偏移的统计（px），patches = 有纹理可比的块数。",
  ref: path.basename(refFile), refSize: [ref.w, ref.h], parts: layout,
}, null, 1));

// 复原图（按 z 叠）+ 对比图
const comp = { w: ref.w, h: ref.h, data: new Uint8Array(ref.w * ref.h * 4) };
for (const L of layout) {
  const p = resizeGood(crop(loadPart(L.raw, L.rot), L.srcBox), L.w, L.h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const X = L.x + x, Y = L.y + y; if (X < 0 || Y < 0 || X >= ref.w || Y >= ref.h) continue;
    const i = (y * p.w + x) * 4, o = (Y * ref.w + X) * 4, a = p.data[i + 3] / 255, ab = comp.data[o + 3] / 255, ao = a + ab * (1 - a);
    if (ao > 0) for (let c = 0; c < 3; c++) comp.data[o + c] = (p.data[i + c] * a + comp.data[o + c] * ab * (1 - a)) / ao;
    comp.data[o + 3] = Math.round(ao * 255);
  }
}
writePng(path.join(outDir, "_rebuild.png"), comp);
const flat = (img, bg = 128) => { const o = new Uint8Array(img.w * img.h * 3); for (let i = 0; i < img.w * img.h; i++) { const a = img.data[i * 4 + 3] / 255; for (let c = 0; c < 3; c++) o[i * 3 + c] = img.data[i * 4 + c] * a + bg * (1 - a); } return o; };
const F0 = flat(ref), F1 = flat(comp), W = ref.w, H = ref.h;
const half = (rgb) => { const o = { w: W, h: H, data: new Uint8Array(W * H * 4) }; for (let i = 0; i < W * H; i++) { o.data[i * 4] = rgb[i * 3]; o.data[i * 4 + 1] = rgb[i * 3 + 1]; o.data[i * 4 + 2] = rgb[i * 3 + 2]; o.data[i * 4 + 3] = 255; } return resizeGood(o, W / 2, H / 2); };
const diff = new Uint8Array(W * H * 3);
for (let i = 0; i < W * H; i++) { const d = Math.min(255, (Math.abs(F0[i * 3] - F1[i * 3]) + Math.abs(F0[i * 3 + 1] - F1[i * 3 + 1]) + Math.abs(F0[i * 3 + 2] - F1[i * 3 + 2])) * 1.5); diff[i * 3] = d; diff[i * 3 + 1] = d * 0.6; diff[i * 3 + 2] = 30; }
const panels = [half(F0), half(F1), half(diff)], CW = W / 2, cmp = { w: CW * 3, h: H / 2, data: new Uint8Array(CW * 3 * (H / 2) * 4) };
panels.forEach((p, k) => { for (let y = 0; y < p.h; y++) cmp.data.set(p.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), (y * cmp.w + k * CW) * 4); });
writePng(path.join(outDir, "_compare.png"), cmp);
// 边缘叠图：红 = 原图边缘，青 = 复原边缘
const edge = (rgb) => { const im = { w: W, h: H, data: new Uint8Array(W * H * 4) }; for (let i = 0; i < W * H; i++) { im.data[i * 4] = rgb[i * 3]; im.data[i * 4 + 1] = rgb[i * 3 + 1]; im.data[i * 4 + 2] = rgb[i * 3 + 2]; im.data[i * 4 + 3] = 255; } return gradMag(im); };
const E0 = edge(F0), E1 = edge(F1), eimg = { w: W, h: H, data: new Uint8Array(W * H * 4) };
for (let i = 0; i < W * H; i++) { const a = Math.min(255, E0[i] * 1.2), b = Math.min(255, E1[i] * 1.2); eimg.data[i * 4] = a; eimg.data[i * 4 + 1] = b; eimg.data[i * 4 + 2] = b; eimg.data[i * 4 + 3] = 255; }
writePng(path.join(outDir, "_edges.png"), eimg);

if (doRename) {
  fs.mkdirSync(path.join(dir, "_raw"), { recursive: true });
  for (const L of layout) {
    const src = path.join(dir, L.raw), dst = path.join(dir, "_raw", L.raw);
    if (fs.existsSync(src)) fs.renameSync(src, dst);
    if (L.rot) writePng(path.join(dir, L.file), loadPart(L.raw, L.rot));
    else fs.copyFileSync(dst, path.join(dir, L.file));
  }
  console.log("原始文件已移到 _raw/，身份名副本已写入");
}
console.log("→ layout.json 写入", dir, "；_rebuild.png / _compare.png / _edges.png 写入", outDir);
