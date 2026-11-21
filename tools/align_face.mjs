// 表情图对齐：把即梦"同图编辑"出的新表情头（被裁切、缩放、可能没有透明底）对齐回骨骼小人的部件（默认头部 head.png），
// 输出与该部件同尺寸、逐像素对齐的透明 PNG，直接放进 parts\，并登记到 manifest.json 的 faces.items（同时重新生成 rig.js）。
//
// 方法（同 tools/align_layers.mjs 的"颜色鲁棒内点率 + 梯度加权采样 + 金字塔"，这里搜索的是"head.png 在新图里的缩放与位置"）：
//   1. 初值：新图的前景框（有透明就用 alpha 框；没有就用"与四边背景色差 > 40"的框）↔ head.png 的 alpha 框；被画框切掉的那一边不参与。
//   2. 搜索：粗级（头部约 90px）缩放 ±25%、位置 ±15% 全搜 → 中级前 6 名精搜 → 原分辨率终搜（含 x / y 缩放各自 ±2%，防模型轻微拉伸）。
//      被改了的五官采样点贡献 0，不会把位置拉偏（同一部件，对齐应很稳）。
//   3. 重采样：先把新图按 1/缩放逐级减半缩到 head.png 的分辨率，再双线性取样 → 不锯齿。
//   4. 调色：用"没被改的区域"的逐通道中位差把新图整体色调拉回 head.png（即梦会整体漂一点色）。
//   5. 合并（默认开，--no-merge 关）：只在"和 head.png 明显不同"的区域（膨胀 2px + 羽化）用新图，其余保留 head.png 原像素
//      → 换表情时头发、发饰、轮廓逐像素不动，眨眼不会整头闪一下。
//      --region eyes：再把合并区域限制在 manifest faces.regions.eyes 的框里（框外羽化 6px）——闭眼图连嘴、腮红也被
//      即梦细微重画时用，嘴和腮红保留 head.png 原样，眨眼时嘴不会跟着闪。也可直接给框：--region x,y,w,h[;x,y,w,h]（原图坐标）。
//   6. 透明：--alpha auto（默认：新图自带透明就用自己的，否则用 head.png 的）| ref | own。用 head.png 的 alpha 时，
//      轮廓上半透明的像素取 head.png 的颜色，免得把即梦的白底 / 黑底带进发梢（坑.md #59、Q3）。
//   7. 误差：在没改动、有纹理的 16px 小块里，各自在 ±1.5px 内找最佳亚像素偏移，报中位数 / P90（parts 像素与原图像素）。
//   8. 验收：得分 < 0.35 或改动面积 > 40% 时不覆盖正式文件，只写 <base>_<表情名>_candidate.png、不登记；看过预览确认没问题再加 --force。
//      --force 覆盖已有文件前，旧文件备份到 work/face_backup/。
//
// 用法（在 D:\workspace\html\twin-spire 下）：
//   node tools/align_face.mjs <parts目录> <表情名> <新表情图.png> [--base head] [--alpha auto|ref|own] [--no-merge] [--region eyes]
//        [--out 输出.png] [--check 预览.png] [--no-manifest] [--note "用途说明"] [--hint 缩放,x,y] [--force]
//     --hint：人工给初值（head 在新图里的缩放、左上角 x, y），新图里多了脖子 / 身体、前景框推不准时用
//     → <parts>/<base>_<表情名>.png（例 head_attack.png）、manifest.json faces.items.<表情名>（part = base）、rig.js、
//       预览 work/shots/face_<角色id>_<表情名>_check.png
//   node tools/align_face.mjs <parts目录> --init    在 manifest.json 建 faces 字段（attack / hurt / blink / blink_half 占位 + 眨眼参数）并生成 rig.js
//   node tools/align_face.mjs <parts目录> --sync    只按 manifest.json 重新生成 rig.js（手改了 dx / dy / s 之后；同 node tools/rig_manifest.mjs）
// 新表情图必须是 8 位 PNG（即梦给 JPEG / WebP / 16 位 PNG 时先转换）。单进程、单线程，2048² 的新图约 5–10 秒；不开浏览器。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPng, writePng, resize, alphaBox } from "./png.mjs";
import { readManifest as readMan, writeManifest as writeMan, writeRigJs } from "./rig_manifest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const valued = new Set(["--base", "--alpha", "--out", "--check", "--note", "--use", "--hint", "--region"]);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const pos = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1]));
const partsDir = pos[0];
if (!partsDir) usage();
const manPath = path.join(partsDir, "manifest.json");
const base = opt("--base", "head");

const DEFAULT_FACES = {
  attack: "喊招式（攻击 蓄力 → 挥砍 → 随势）",
  hurt: "吃痛（受击）",
  blink: "闭眼（眨眼 / 换表情时的过渡）",
  blink_half: "半闭（眨眼的第 1、4 帧）",
};
const FACES_NOTE = "表情图 = 部件（part，默认 head）的同尺寸替换图（透明 PNG，与 <part>.png 逐像素对齐），由 tools/align_face.mjs 生成并登记到 items。" +
  "页面画法：图片铺在该部件的框里，绕框中心再缩放 s、平移 (dx, dy)（原图像素），对齐脚本产出的图三者保持 0 / 0 / 1，只在人工微调时改，改完跑 --sync。" +
  "placeholder = true 表示还是占位图。align = 对齐记录。blink = 待机眨眼：每 min + range·随机 秒一次；有 frames 里的全部图时按 frames 播" +
  "（[表情, 帧数]，帧按 fps 计），否则只用 items.blink 闭 dur 秒；double = 双眨概率，gap = 双眨两次的起始间隔（秒）。" +
  "regions = 局部合并框（原图坐标，align_face --region <名字> 用）。攻击 / 受击用哪张、什么时候换回，由动作数据的 face 轨道决定。";
const DEFAULT_BLINK = { min: 3, range: 2, dur: 0.1, fps: 30, frames: [["blink_half", 1], ["blink", 2], ["blink_half", 1]], double: 0.2, gap: 0.25 };

// faces 的结构：{ _说明, part, blink, regions, items: { <表情>: { file, part, note, dx, dy, s, placeholder, src?, align? } } }
// 旧结构（表情条目和 part / _说明 混在同一层）读到时就地迁移
function facesOf(man) {
  const f = (man.faces ||= {});
  if (!f.items) {
    f.items = {};
    for (const [k, v] of Object.entries(f)) if (v && typeof v === "object" && v.file) { const { use, ...rest } = v; f.items[k] = { part: f.part || base, note: use, ...rest }; delete f[k]; }
  }
  f._说明 = FACES_NOTE; f.part ||= base; f.blink ||= { ...DEFAULT_BLINK }; f.regions ||= {};
  return f;
}

if (argv.includes("--init") || argv.includes("--sync")) {
  const man = readManifest();
  if (argv.includes("--init")) {
    const f = facesOf(man);
    for (const [k, note] of Object.entries(DEFAULT_FACES)) f.items[k] ||= { file: `${f.part}_${k}.png`, part: f.part, note, dx: 0, dy: 0, s: 1, placeholder: true };
    writeManifest(man);
  }
  writeRigJs(partsDir, man);
  process.exit(0);
}

const name = pos[1], input = pos[2];
if (!name || !input || !/^[a-z][a-z0-9_]*$/i.test(name)) usage();

// ───────── 读图 ─────────
// 先看文件头：即梦有时给 JPEG / WebP，或 16 位 PNG，readPng 的报错看不出原因
function checkPng(file, who) {
  if (!fs.existsSync(file)) { console.error(`${who}不存在：${file}`); process.exit(2); }
  const b = Buffer.alloc(33), fd = fs.openSync(file, "r"); fs.readSync(fd, b, 0, 33, 0); fs.closeSync(fd);
  if (b.readUInt32BE(0) !== 0x89504e47) {
    const kind = b[0] === 0xff && b[1] === 0xd8 ? "JPEG" : b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" ? "WebP" : "不是 PNG";
    console.error(`${who} ${path.basename(file)} 是 ${kind}：先转成 8 位 RGBA PNG（例如在画图软件里另存为 PNG，或 ffmpeg -i in.webp -pix_fmt rgba out.png），再对齐。`);
    process.exit(2);
  }
  const depth = b[24], ctype = b[25], inter = b[28];
  if (depth !== 8 || inter || ![0, 2, 4, 6].includes(ctype)) {
    console.error(`${who} ${path.basename(file)} 是 ${depth} 位${inter ? "、隔行扫描" : ""}${[0, 2, 4, 6].includes(ctype) ? "" : "、调色板"} PNG：先转成 8 位 RGBA、非隔行的 PNG 再对齐（例：ffmpeg -i in.png -pix_fmt rgba out.png）。`);
    process.exit(2);
  }
}
const refFile = path.join(partsDir, base + ".png");
checkPng(refFile, "参考部件"); checkPng(input, "新表情图");
const ref = readPng(refFile), neu = readPng(input);
const RW = ref.w, RH = ref.h;
const INTERIOR = new Uint8Array(RW * RH);
for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
  let ok = 1;
  for (let yy = y - 2; yy <= y + 2 && ok; yy++) for (let xx = x - 2; xx <= x + 2; xx++) if (xx < 0 || yy < 0 || xx >= RW || yy >= RH || ref.data[(yy * RW + xx) * 4 + 3] <= 230) { ok = 0; break; }
  INTERIOR[y * RW + x] = ok;
}
console.log(`参考 ${path.basename(refFile)} ${RW}×${RH}；新图 ${path.basename(input)} ${neu.w}×${neu.h}`);

// ───────── 小工具（同 align_layers.mjs）─────────
const lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
function resizeGood(img, nw, nh) {
  nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh));
  while (img.w > nw * 2 && img.h > nh * 2) img = resize(img, Math.ceil(img.w / 2), Math.ceil(img.h / 2));
  return resize(img, nw, nh);
}
function gradMag(img) {
  const { w, h, data } = img, L = new Float32Array(w * h), G = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = lum(data, i * 4) * (data[i * 4 + 3] / 255);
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
// head.png 的"内部"：半径 2 像素内全是 α > 230。采样只取内部 → 轮廓上和即梦底色（白 / 黑）混过的像素不参与比对，不会把位置拉偏
function samples(img, n) {     // α > 230 且在 head 内部的像素，按梯度加权；[u, v, r, g, b]
  const G = gradMag(img), out = [];
  let gmax = 1; for (let i = 0; i < G.length; i++) if (G[i] > gmax) gmax = G[i];
  const gref = Math.min(gmax, 160);
  for (let t = 0; out.length < n * 5 && t < n * 400; t++) {
    const x = Math.floor(rnd() * img.w), y = Math.floor(rnd() * img.h), i = y * img.w + x;
    if (img.data[i * 4 + 3] < 230) continue;
    if (INTERIOR && !INTERIOR[Math.min(RH - 1, Math.floor(((y + 0.5) / img.h) * RH)) * RW + Math.min(RW - 1, Math.floor(((x + 0.5) / img.w) * RW))]) continue;
    if (rnd() > 0.25 + 0.75 * Math.min(1, G[i] / gref)) continue;
    out.push((x + 0.5) / img.w, (y + 0.5) / img.h, img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  }
  return new Float32Array(out);
}
// 颜色鲁棒内点率：参考图左上角在 (X, Y)、尺寸 pw × ph（该级坐标）
function score(Rl, S, X, Y, pw, ph, T) {
  const Rw = Rl.w, Rh = Rl.h, D = Rl.data;
  let acc = 0;
  for (let k = 0; k < S.length; k += 5) {
    const px = Math.floor(X + S[k] * pw), py = Math.floor(Y + S[k + 1] * ph);
    if (px < 0 || py < 0 || px >= Rw || py >= Rh) continue;
    const i = (py * Rw + px) * 4;
    if (D[i + 3] < 40) continue;
    const d = Math.abs(S[k + 2] - D[i]) + Math.abs(S[k + 3] - D[i + 1]) + Math.abs(S[k + 4] - D[i + 2]);
    if (d < T) acc += 1 - d / T;
  }
  return acc / (S.length / 5);
}
function bilinear(img, x, y, out, o) {     // 像素中心约定：(x, y) = 像素 (i + 0.5) 的中心；预乘取样后反预乘
  const { w, h, data } = img;
  x -= 0.5; y -= 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  let r = 0, g = 0, b = 0, a = 0;
  for (let k = 0; k < 4; k++) {
    const xx = x0 + (k & 1), yy = y0 + (k >> 1), wt = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy);
    if (xx < 0 || yy < 0 || xx >= w || yy >= h || wt === 0) continue;
    const i = (yy * w + xx) * 4, al = data[i + 3] * wt;
    r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al;
  }
  out[o] = a > 0 ? r / a : 0; out[o + 1] = a > 0 ? g / a : 0; out[o + 2] = a > 0 ? b / a : 0; out[o + 3] = a;
}

// ───────── 1. 初值 ─────────
let nTrans = 0; for (let i = 3; i < neu.data.length; i += 4) if (neu.data[i] < 128) nTrans++;
const hasAlpha = nTrans / (neu.w * neu.h) > 0.03;
let fg, bgCol = null;
if (hasAlpha) fg = alphaBox(neu, 20);
else {
  const edge = [];
  for (let x = 0; x < neu.w; x += 2) edge.push((0 * neu.w + x) * 4, ((neu.h - 1) * neu.w + x) * 4);
  for (let y = 0; y < neu.h; y += 2) edge.push((y * neu.w) * 4, (y * neu.w + neu.w - 1) * 4);
  bgCol = [0, 1, 2].map((c) => { const v = edge.map((i) => neu.data[i + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const cols = new Int32Array(neu.w), rows = new Int32Array(neu.h);
  for (let y = 0; y < neu.h; y++) for (let x = 0; x < neu.w; x++) {
    const i = (y * neu.w + x) * 4;
    if (Math.abs(neu.data[i] - bgCol[0]) + Math.abs(neu.data[i + 1] - bgCol[1]) + Math.abs(neu.data[i + 2] - bgCol[2]) > 40) { cols[x]++; rows[y]++; }
  }
  const first = (A, n) => { for (let i = 0; i < n; i++) if (A[i] > 2) return i; return 0; };
  const last = (A, n) => { for (let i = n - 1; i >= 0; i--) if (A[i] > 2) return i; return n - 1; };
  const x0 = first(cols, neu.w), x1 = last(cols, neu.w), y0 = first(rows, neu.h), y1 = last(rows, neu.h);
  fg = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
if (!fg) { console.error("新图里找不到前景"); process.exit(2); }
const rb = alphaBox(ref, 20);
const cutL = fg.x <= 1, cutR = fg.x + fg.w >= neu.w - 1, cutT = fg.y <= 1, cutB = fg.y + fg.h >= neu.h - 1;
const sxr = cutL || cutR ? 0 : fg.w / rb.w, syr = cutT || cutB ? 0 : fg.h / rb.h;
// 缩放初值：两个方向都没被裁 → 取几何平均（模型可能轻微拉伸）；只有一个方向可用就用它
let s0 = sxr && syr ? Math.sqrt(sxr * syr) : sxr || syr || Math.max(fg.w / rb.w, fg.h / rb.h);
// 位置初值：没被裁的方向按前景框中心对中心（不偏向某一边）；只裁了一边就贴没裁的那边；两边都裁就对中心
const anchor = (c0, c1, f0, fw, r0, rw) => (!c0 && !c1 ? f0 + fw / 2 - s0 * (r0 + rw / 2) : !c0 ? f0 - s0 * r0 : !c1 ? f0 + fw - s0 * (r0 + rw) : f0 + fw / 2 - s0 * (r0 + rw / 2));
let tx0 = anchor(cutL, cutR, fg.x, fg.w, rb.x, rb.w);
let ty0 = anchor(cutT, cutB, fg.y, fg.h, rb.y, rb.h);
if (opt("--hint")) [s0, tx0, ty0] = opt("--hint").split(",").map(Number);   // 人工初值：缩放, head 左上角在新图的 x, y（新图加了脖子 / 身体等多余内容时用）
console.log(`前景框 ${fg.x},${fg.y} ${fg.w}×${fg.h}${hasAlpha ? "（alpha）" : `（背景色 ${bgCol.join(",")}）`}${cutL || cutR || cutT || cutB ? " 贴边：" + [cutL && "左", cutR && "右", cutT && "上", cutB && "下"].filter(Boolean).join("") : ""}；初值 缩放 ${s0.toFixed(4)} 位置 (${tx0.toFixed(1)}, ${ty0.toFixed(1)})`);

// ───────── 2. 金字塔搜索（参数：缩放 s、参考图左上角在新图里的位置 tx, ty）─────────
const k0 = Math.min(1, 90 / (RW * s0)), k1 = Math.min(1, 2 * k0);
const levels = [...new Set([k0, k1, 1])];
const LV = levels.map((k) => ({ k, R: k === 1 ? neu : resizeGood(neu, neu.w * k, neu.h * k) }));
const SM = LV.map((L, li) => samples(resizeGood(ref, RW * s0 * L.k, RH * s0 * L.k), [700, 1500, 3000][Math.min(li, 2)]));
const TL = [110, 90, 75];
// 粗搜
const L0 = LV[0], cands = [];
const span = 0.15 * RW * s0 * L0.k;
for (let s = s0 * 0.8; s <= s0 * 1.25; s *= 1.012) {
  const pw = RW * s * L0.k, ph = RH * s * L0.k;
  const cx = (tx0 + (RW * s0) / 2) * L0.k, cy = (ty0 + (RH * s0) / 2) * L0.k;    // 保持初值的中心
  for (let dy = -span; dy <= span; dy += 1) for (let dx = -span; dx <= span; dx += 1) {
    const X = cx + dx - pw / 2, Y = cy + dy - ph / 2;
    cands.push([score(L0.R, SM[0], X, Y, pw, ph, TL[0]), s, X / L0.k, Y / L0.k]);
  }
}
cands.sort((a, b) => b[0] - a[0]);
const top = [];
for (const c of cands) {
  if (top.every((t) => Math.hypot(t[2] - c[2], t[3] - c[3]) > 6 / L0.k || Math.abs(Math.log(t[1] / c[1])) > 0.03)) top.push(c);
  if (top.length >= 6) break;
}
let best = top[0].slice();
if (LV.length > 2) {          // 中级
  const L1 = LV[1]; let mid = [-1];
  for (const [, cs, cx, cy] of top)
    for (let s = cs * 0.97; s <= cs * 1.0301; s *= 1.004) {
      const pw = RW * s * L1.k, ph = RH * s * L1.k;
      // 保持中心不变地变缩放
      const ccx = cx + (RW * cs) / 2, ccy = cy + (RH * cs) / 2;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const X = (ccx - (RW * s) / 2) * L1.k + dx, Y = (ccy - (RH * s) / 2) * L1.k + dy;
        const v = score(L1.R, SM[1], X, Y, pw, ph, TL[1]);
        if (v > mid[0]) mid = [v, s, X / L1.k, Y / L1.k];
      }
    }
  best = mid;
}
// 终搜（原分辨率；x / y 缩放各自 ±2%）
const LF = LV[LV.length - 1], SF = SM[LV.length - 1];
// 以上一轮最优为中心重复，直到不再移动（最多 4 轮）——x / y 缩放和位置互相牵连，一轮可能停在半路
let fin = [-1, best[1], best[1], best[2], best[3]];
for (let round = 0; round < 4; round++) {
  const [, bsx, bsy, bx, by] = fin, ccx = bx + (RW * bsx) / 2, ccy = by + (RH * bsy) / 2, prev = fin.slice();
  for (let fx = 0.98; fx <= 1.0201; fx += 0.0025) for (let fy = 0.98; fy <= 1.0201; fy += 0.0025) {
    const sx = bsx * fx, sy = bsy * fy, pw = RW * sx, ph = RH * sy;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const X = ccx - pw / 2 + dx, Y = ccy - ph / 2 + dy;
      const v = score(LF.R, SF, X, Y, pw, ph, TL[2]);
      if (v > fin[0]) fin = [v, sx, sy, X, Y];
    }
  }
  if (fin[1] === prev[1] && fin[2] === prev[2] && fin[3] === prev[3] && fin[4] === prev[4]) break;
}
// 亚像素：在 ±1 新图像素内按 0.25 步长再找一次（双线性取样比颜色）。
// （试过"缩到 head 分辨率上连续优化四个参数"，模拟图上反而偏 1–2 新图像素：重采样的模糊和底色混边会把最优点拉走，放弃。）
const scoreF = fin[0];
{
  const [, sx, sy, X0, Y0] = fin, tmp = new Float32Array(4);
  const pts = []; for (let k = 0; k < SF.length; k += 5) pts.push(SF[k] * RW * sx, SF[k + 1] * RH * sy, SF[k + 2], SF[k + 3], SF[k + 4]);
  let b2 = [-1];
  for (let dy = -1; dy <= 1.001; dy += 0.25) for (let dx = -1; dx <= 1.001; dx += 0.25) {
    let acc = 0;
    for (let k = 0; k < pts.length; k += 5) {
      bilinear(neu, X0 + dx + pts[k], Y0 + dy + pts[k + 1], tmp, 0);
      if (tmp[3] < 40) continue;
      const d = Math.abs(pts[k + 2] - tmp[0]) + Math.abs(pts[k + 3] - tmp[1]) + Math.abs(pts[k + 4] - tmp[2]);
      if (d < 75) acc += 1 - d / 75;
    }
    acc /= pts.length / 5;
    if (acc > b2[0]) b2 = [acc, dx, dy];
  }
  fin[3] += b2[1]; fin[4] += b2[2];
}
const [, SX, SY, TX, TY] = fin;
console.log(`对齐：缩放 x ${SX.toFixed(4)} / y ${SY.toFixed(4)}（初值偏 ${((SX / s0 - 1) * 100).toFixed(1)}%），head 左上角在新图 (${TX.toFixed(2)}, ${TY.toFixed(2)})，得分 ${scoreF.toFixed(3)}`);

// ───────── 3. 重采样到 head.png 的网格 ─────────
const dw = Math.max(1, Math.round(neu.w / SX)), dh = Math.max(1, Math.round(neu.h / SY));
const D = resizeGood(neu, dw, dh), ex = neu.w / dw, ey = neu.h / dh;
const N = RW * RH, AL = new Float32Array(N * 4);        // 对齐后的新图（非预乘 RGB + α 0..255）
const VALID = new Uint8Array(N);                         // 1 = 取样点落在新图画布内；被画框切掉的部分 = 0 → 一律保留 head.png
let nInvalid = 0;
{
  const t = new Float32Array(4);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    const nx = SX * (x + 0.5) + TX, ny = SY * (y + 0.5) + TY;           // 新图坐标（像素中心约定）
    bilinear(D, nx / ex, ny / ey, t, 0);
    const o = (y * RW + x) * 4; AL[o] = t[0]; AL[o + 1] = t[1]; AL[o + 2] = t[2]; AL[o + 3] = t[3];
    const ok = nx >= 1 && ny >= 1 && nx <= neu.w - 1 && ny <= neu.h - 1;
    VALID[y * RW + x] = ok ? 1 : 0; if (!ok && ref.data[o + 3] > 0) nInvalid++;
  }
}
if (nInvalid) console.log(`头部有 ${nInvalid} 个像素（${((nInvalid / N) * 100).toFixed(1)}%）在新图画布外（被裁掉），这些位置保留 head.png`);
const alphaMode = opt("--alpha", "auto") === "auto" ? (hasAlpha ? "own" : "ref") : opt("--alpha");
if (!["own", "ref"].includes(alphaMode)) usage();
// 无透明底时，α 视为 255（背景也是"不透明内容"），轮廓和外面都靠 head.png 的 α
if (!hasAlpha) for (let i = 0; i < N; i++) AL[i * 4 + 3] = 255;

// ───────── 4. 调色：未改动区域的逐通道中位差 ─────────
const R = ref.data;
const diffAt = (i, off) => Math.abs(AL[i * 4] - off[0] - R[i * 4]) + Math.abs(AL[i * 4 + 1] - off[1] - R[i * 4 + 1]) + Math.abs(AL[i * 4 + 2] - off[2] - R[i * 4 + 2]);
let off = [0, 0, 0];
for (let pass = 0; pass < 2; pass++) {
  const dc = [[], [], []];
  for (let i = 0; i < N; i++) {
    if (!VALID[i] || R[i * 4 + 3] < 250 || AL[i * 4 + 3] < 250) continue;
    if (diffAt(i, off) > (pass ? 45 : 90)) continue;
    for (let c = 0; c < 3; c++) dc[c].push(AL[i * 4 + c] - R[i * 4 + c]);
  }
  if (dc[0].length < 200) break;
  off = dc.map((v) => { v.sort((a, b) => a - b); return Math.max(-40, Math.min(40, v[v.length >> 1])); });
}
for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) AL[i * 4 + c] = Math.max(0, Math.min(255, AL[i * 4 + c] - off[c]));

// ───────── 5. 改动区域（3×3 均值后比，阈值 54 = 每通道约 18）→ 膨胀 2px → 羽化 ─────────
const box3 = (src, ch) => {
  const out = new Float32Array(N);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    let s = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(RH - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(RW - 1, x + 1); xx++) { s += src(yy * RW + xx, ch); n++; }
    out[y * RW + x] = s / n;
  }
  return out;
};
const refC = [0, 1, 2].map((c) => box3((i, ch) => R[i * 4 + ch], c)), newC = [0, 1, 2].map((c) => box3((i, ch) => AL[i * 4 + ch], c));
const merge = !argv.includes("--no-merge");
let M = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const ra = R[i * 4 + 3], na = AL[i * 4 + 3];
  if (!VALID[i]) continue;                                                           // 画框外：保留 head.png
  if (!merge) { M[i] = 1; continue; }
  if (alphaMode === "own" && Math.abs(ra - na) > 96) { M[i] = 1; continue; }        // 轮廓变了（新增的汗滴、泪花）
  if (ra < 128) continue;
  if (alphaMode === "ref" && !INTERIOR[i]) continue;                                // 新图没有透明底：轮廓 2px 内混了即梦的底色，不算改动
  const d = Math.abs(newC[0][i] - refC[0][i]) + Math.abs(newC[1][i] - refC[1][i]) + Math.abs(newC[2][i] - refC[2][i]);
  if (d > 54) M[i] = 1;
}
if (merge) {
  const dil = (A, r) => { const o = new Float32Array(N); for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { let m = 0; for (let yy = Math.max(0, y - r); yy <= Math.min(RH - 1, y + r) && !m; yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(RW - 1, x + r); xx++) if (A[yy * RW + xx] > m) m = A[yy * RW + xx]; o[y * RW + x] = m; } return o; };
  const blur = (A, r) => { const o = new Float32Array(N); for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { let s = 0, n = 0; for (let yy = Math.max(0, y - r); yy <= Math.min(RH - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(RW - 1, x + r); xx++) { s += A[yy * RW + xx]; n++; } o[y * RW + x] = s / n; } return o; };
  // 先去掉孤立的小噪点（3×3 里改动像素 < 3 个的不算），再膨胀、羽化
  const cnt = blur(M, 1); for (let i = 0; i < N; i++) if (cnt[i] < 3 / 9) M[i] = 0;
  M = blur(blur(dil(M, 2), 1), 1);
  for (let i = 0; i < N; i++) if (!VALID[i]) M[i] = 0;
}
// --region：合并只发生在给定框里（原图坐标 → base 部件像素），框外 6px 羽化到 0
const man0 = fs.existsSync(manPath) ? readManifest() : null;
const regionArg = opt("--region");
let regionBoxes = null;
if (regionArg) {
  const part = man0 && (man0.parts || []).find((p) => p.name === base);
  if (!part) { console.error(`--region 要用 manifest 里 ${base} 的部件框换算坐标，但 manifest 里没有这个部件`); process.exit(2); }
  const boxes = /^[\d.,;\s-]+$/.test(regionArg)
    ? regionArg.split(";").map((s) => s.split(",").map(Number))
    : man0.faces && man0.faces.regions && man0.faces.regions[regionArg];
  if (!boxes || !boxes.length || boxes.some((b) => b.length !== 4 || b.some((v) => !Number.isFinite(v)))) {
    console.error(`--region ${regionArg}：manifest faces.regions 里没有这个名字，也不是 x,y,w,h[;x,y,w,h]（原图坐标）`); process.exit(2);
  }
  const kx = RW / part.w, ky = RH / part.h, FEATHER = 6;
  regionBoxes = boxes.map(([x, y, w, h]) => [(x - part.x) * kx, (y - part.y) * ky, w * kx, h * ky]);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    let r = 0;
    for (const [bx, by, bw, bh] of regionBoxes) {
      const dx = Math.max(bx - (x + 0.5), 0, x + 0.5 - (bx + bw)), dy = Math.max(by - (y + 0.5), 0, y + 0.5 - (by + bh));
      r = Math.max(r, 1 - Math.hypot(dx, dy) / FEATHER);
    }
    M[y * RW + x] *= Math.max(0, r);
  }
  console.log(`合并区域限制在 ${regionArg}：${regionBoxes.map((b) => b.map((v) => Math.round(v)).join(",")).join(" / ")}（${base}.png 像素，外扩羽化 ${FEATHER}px）`);
}

// ───────── 6. 输出 ─────────
const out = { w: RW, h: RH, data: new Uint8Array(N * 4) };
let changed = 0, cx0 = RW, cy0 = RH, cx1 = -1, cy1 = -1;
for (let i = 0; i < N; i++) {
  const m = M[i], ra = R[i * 4 + 3] / 255;
  if (m > 0.5) { changed++; const x = i % RW, y = (i / RW) | 0; if (x < cx0) cx0 = x; if (x > cx1) cx1 = x; if (y < cy0) cy0 = y; if (y > cy1) cy1 = y; }
  if (alphaMode === "ref") {
    const e = Math.min(1, Math.max(0, (R[i * 4 + 3] - 160) / 90));           // 轮廓的半透明像素用 head.png 的颜色
    const w = m * e;
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = Math.round(R[i * 4 + c] * (1 - w) + AL[i * 4 + c] * w);
    out.data[i * 4 + 3] = R[i * 4 + 3];
  } else {
    const na = AL[i * 4 + 3] / 255, a = ra * (1 - m) + na * m;
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = a > 0 ? Math.round((R[i * 4 + c] * ra * (1 - m) + AL[i * 4 + c] * na * m) / a) : 0;
    out.data[i * 4 + 3] = Math.round(a * 255);
  }
}
const frac = changed / N;
// 验收：得分低或改动面积过大 → 只写候选图、不登记，--force 才覆盖正式文件（覆盖前备份旧文件）
const passScore = scoreF >= 0.35, passArea = !merge || frac <= 0.4, force = argv.includes("--force");
const accepted = (passScore && passArea) || force;
const finalFile = opt("--out", path.join(partsDir, `${base}_${name}.png`));
const outFile = accepted ? finalFile : finalFile.replace(/\.png$/i, "") + "_candidate.png";
const man = man0;
const charId = (man && man.id) || path.basename(path.resolve(partsDir, ".."));
const prevItem = man && man.faces && man.faces.items && man.faces.items[name];
if (accepted && fs.existsSync(outFile) && (!(passScore && passArea) || (prevItem && prevItem.placeholder === false))) {   // 覆盖正式图（非占位）或强制覆盖前先备份
  const bak = path.join(ROOT, "work", "face_backup", `${charId}_${path.basename(outFile, ".png")}_${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}.png`);
  fs.mkdirSync(path.dirname(bak), { recursive: true }); fs.copyFileSync(outFile, bak);
  console.log("覆盖前已备份旧文件 →", bak);
}
writePng(outFile, out);

// ───────── 7. 误差：有纹理的 16px 小块各自在 ±1.5px 内找亚像素偏移（全部块 / 只算没改动的块）─────────
const err = (() => {
  const B = 16, G = gradMag(ref), all = [], kept = [], t = new Float32Array(4);
  const alImg = { w: RW, h: RH, data: Uint8ClampedArray.from(AL) };
  for (let by = 0; by + B <= RH; by += B) for (let bx = 0; bx + B <= RW; bx += B) {
    let g = 0, opaque = true, touched = false;
    for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
      const i = y * RW + x; if (!VALID[i] || R[i * 4 + 3] < 250 || AL[i * 4 + 3] < 250) opaque = false; if (M[i] > 0.05) touched = true; g += G[i];
    }
    if (!opaque || g / (B * B) < 25) continue;
    let best = [Infinity, 0, 0];
    for (let dy = -1.5; dy <= 1.501; dy += 0.25) for (let dx = -1.5; dx <= 1.501; dx += 0.25) {
      let e = 0;
      for (let y = by; y < by + B; y += 2) for (let x = bx; x < bx + B; x += 2) {
        bilinear(alImg, x + 0.5 + dx, y + 0.5 + dy, t, 0); const i = (y * RW + x) * 4;
        e += Math.abs(t[0] - R[i]) + Math.abs(t[1] - R[i + 1]) + Math.abs(t[2] - R[i + 2]);
      }
      if (e < best[0]) best = [e, dx, dy];
    }
    const v = Math.hypot(best[1], best[2]); all.push(v); if (!touched) kept.push(v);
  }
  const st = (a) => { if (!a.length) return { patches: 0 }; a.sort((p, q) => p - q); return { patches: a.length, median: +a[a.length >> 1].toFixed(2), p90: +a[Math.floor(a.length * 0.9)].toFixed(2) }; };
  return { all: st(all), unchanged: st(kept) };
})();
const scaleToOrig = man?.scale ? 1 / man.scale : 1;
console.log(`调色偏移 RGB ${off.map((v) => v.toFixed(0)).join(" / ")}；透明 = ${alphaMode === "own" ? "新图自带" : "沿用 head.png"}；${merge ? `改动区域 ${(frac * 100).toFixed(1)}%（框 ${cx0},${cy0}–${cx1},${cy1}）` : "不合并（整张用新图）"}`);
const fmtE = (e) => (e.patches ? `中位 ${e.median} / P90 ${e.p90} parts 像素 = ${(e.median * scaleToOrig).toFixed(1)} / ${(e.p90 * scaleToOrig).toFixed(1)} 原图像素（${e.patches} 块）` : "无可比的块");
console.log(`误差（16px 小块独立找偏移）：全部纹理块 ${fmtE(err.all)}；没改动的块 ${fmtE(err.unchanged)}`);
if (!passScore) console.warn(`⚠ 得分 ${scoreF.toFixed(3)} < 0.35：可能对错了位置（新图被重画太多 / 不是同一张头）。`);
if (!passArea) console.warn("⚠ 改动区域超过 40%：即梦可能重画了整个头，或者对齐有误。闭眼图可试 --region eyes。");
if (!accepted) console.warn(`⚠ 没达到验收线：只写了候选图（正式文件 ${path.basename(finalFile)} 没动，manifest 没登记）。看过预览确认没问题，再加 --force 重跑。`);
console.log("→", outFile);

// ───────── 预览：head.png | 对齐后的新图 | 改动区域 | 输出（深底，2×）；文件名带角色 id，不同角色不互相覆盖 ─────────
const checkFile = opt("--check", path.join(ROOT, "work", "shots", `face_${charId}_${name}_check.png`));
{
  const S = 2, PW = RW * S, PH = RH * S, gap = 6, W = PW * 4 + gap * 3;
  const img = { w: W, h: PH, data: new Uint8Array(W * PH * 4) };
  const bg = [32, 36, 48];
  const put = (k, fn) => {
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      const i = ((y / S) | 0) * RW + ((x / S) | 0), [r, g, b, a] = fn(i), o = (y * W + k * (PW + gap) + x) * 4, al = a / 255;
      img.data[o] = r * al + bg[0] * (1 - al); img.data[o + 1] = g * al + bg[1] * (1 - al); img.data[o + 2] = b * al + bg[2] * (1 - al); img.data[o + 3] = 255;
    }
  };
  put(0, (i) => [R[i * 4], R[i * 4 + 1], R[i * 4 + 2], R[i * 4 + 3]]);
  put(1, (i) => [AL[i * 4], AL[i * 4 + 1], AL[i * 4 + 2], hasAlpha ? AL[i * 4 + 3] : 255]);
  put(2, (i) => { const g = lum(R, i * 4) * 0.5, m = M[i]; return [g * (1 - m) + 255 * m, g * (1 - m) + 70 * m, g * (1 - m) + 90 * m, Math.max(R[i * 4 + 3], m * 255)]; });
  put(3, (i) => [out.data[i * 4], out.data[i * 4 + 1], out.data[i * 4 + 2], out.data[i * 4 + 3]]);
  fs.mkdirSync(path.dirname(checkFile), { recursive: true });
  writePng(checkFile, img);
  console.log("预览（head.png | 对齐后的新图 | 改动区域 | 输出）→", checkFile);
}

// ───────── 登记（每个表情条目记自己的 part = --base，页面按它的框画）─────────
if (!argv.includes("--no-manifest") && accepted) {
  if (!man) { console.warn("没有 manifest.json，跳过登记"); process.exit(0); }
  const f = facesOf(man), prev = f.items[name] || {};
  f.items[name] = {
    file: path.basename(outFile), part: base, note: opt("--note", opt("--use", prev.note || DEFAULT_FACES[name] || "")), dx: 0, dy: 0, s: 1, placeholder: false,
    src: path.basename(input),
    align: { scale: [+SX.toFixed(4), +SY.toFixed(4)], at: [+TX.toFixed(2), +TY.toFixed(2)], score: +scoreF.toFixed(3), err, colorOffset: off.map((v) => +v.toFixed(1)), alpha: alphaMode, merge, region: regionArg || undefined, changed: +frac.toFixed(3), forced: (passScore && passArea) ? undefined : true, date: new Date().toISOString().slice(0, 10) },
  };
  writeManifest(man);
  writeRigJs(partsDir, man);
}

// ───────── manifest（读写走 tools/rig_manifest.mjs：只改 faces，其余字段原样保留）─────────
function readManifest() {
  const m = readMan(partsDir);
  if (!m) { console.error("没有 " + manPath); process.exit(2); }
  return m;
}
function writeManifest(m) { writeMan(partsDir, m); console.log("manifest.json faces.items →", Object.keys(m.faces.items).join(", ")); }
function usage() {
  console.log("用法：node tools/align_face.mjs <parts目录> <表情名> <新表情图.png> [--base head] [--alpha auto|ref|own] [--no-merge] [--region eyes|x,y,w,h;…] [--out 文件] [--check 预览.png] [--no-manifest] [--note 说明] [--hint 缩放,x,y] [--force]\n" +
    "      node tools/align_face.mjs <parts目录> --init | --sync");
  process.exit(1);
}
