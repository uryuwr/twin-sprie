// 人物卡取景"饱满度"体检与单张调大（制作人 2026-11-21：有人物立绘的部分卡偏小、卡窗留空多）。纯 node，不开浏览器。
// 用法（工程根目录）：
//   node tools/cards_fill.mjs                 量全部人物卡：卡窗内人物覆盖率、出框量、人物在窗内的高度，排序打印 + 判定"偏小 / 留空多"
//   node tools/cards_fill.mjs --propose       对判定出来的卡求一个更大的取景（关键部位仍全部可见、不入禁区），出改前 / 改后对比图
//   node tools/cards_fill.mjs --write         把建议写进 src/battle/cards/art/figures_fit.js（cards_bake.mjs 优先用它），之后重烘焙
// 指标（卡面坐标，1 卡面像素采样）：
//   cov  = 卡窗内被人物（源图 α > 0.5，含招式效果）覆盖的比例；
//   pop  = 出框区（卡窗上沿以上、POP_TOP 以下）里被覆盖的卡面像素数；
//   hgt  = 人物在卡窗内的竖向覆盖（有人物的行 / 卡窗总行数）。
// 判定（阈值按 46 张首批量出的分布定）：cov < COV_MIN 或 hgt < HGT_MIN → 偏小 / 留空多。
// 调大：k 从当前值 × K_UP 往上搜（≤ K_MAX），ex / ey 网格；先满足关键部位（fit.js checkFit），再让 cov 达到 COV_TARGET，k 越小越好（保持同角色大小接近）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { FIGURES, FIG_SRC_DIR, keySamples } = await imp("src/battle/cards/art/figures.js");
const { BAKED } = await imp("src/battle/cards/art/figures_baked.js");
const { checkFitSoft } = await imp("src/battle/cards/art/fit.js");
const { winPoly, popPoly, inPoly, POP_TOP } = await imp("src/battle/cards/art/frame.js");
const { readPng, writePng } = await imp("tools/png.mjs");
const core = await imp("src/core/index.js");

export const COV_MIN = 0.42, HGT_MIN = 0.8, COV_TARGET = 0.58, K_UP = 1.13, K_MAX = 17;   // K_UP：被调的卡人物至少放大 13%（制作人说"偏小"，只挪位置不够）
const args = process.argv.slice(2), PROPOSE = args.includes("--propose") || args.includes("--write"), WRITE = args.includes("--write");
const only = args.filter((a) => !a.startsWith("--"));
const srcDir = path.resolve(ROOT, FIG_SRC_DIR);

// 卡窗 / 出框区的采样点（每种类型一份）
const grids = {};
function grid(T) {
  if (grids[T]) return grids[T];
  const w = winPoly(T), p = popPoly(T), win = [], pop = [];
  for (let y = 0.5; y < 140; y += 1) for (let x = 0.5; x < 168; x += 1) {
    if (inPoly(w, x, y)) win.push([x, y]);
    else if (y > POP_TOP && inPoly(p, x, y)) pop.push([x, y]);
  }
  return (grids[T] = { win, pop });
}
// 源图 α（缩到 1/2 存，够用）
const alphaCache = {};
function alpha(id) {
  if (alphaCache[id]) return alphaCache[id];
  const img = readPng(path.join(srcDir, FIGURES[id].file)), w = img.w >> 1, h = img.h >> 1, a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = img.data[((y * 2) * img.w + x * 2) * 4 + 3];
  return (alphaCache[id] = { w, h, a, img });
}
function measure(id, fit) {
  const f = FIGURES[id], T = core.CARDS[id].type, A = alpha(id), g = grid(T), s = fit.k / (f.chin - f.eye[1]);
  const on = (x, y) => { const sx = (f.eye[0] + (x - fit.ex) / s) / 2, sy = (f.eye[1] + (y - fit.ey) / s) / 2; if (sx < 0 || sy < 0 || sx >= A.w || sy >= A.h) return false; return A.a[(sy | 0) * A.w + (sx | 0)] > 128; };
  let c = 0; const rows = new Set(), allRows = new Set();
  for (const [x, y] of g.win) { allRows.add(y); if (on(x, y)) { c++; rows.add(y); } }
  let p = 0; for (const [x, y] of g.pop) if (on(x, y)) p++;
  return { cov: c / g.win.length, pop: p, hgt: rows.size / allRows.size };
}

// —— 1. 体检 ——
const ids = (only.length ? only : Object.keys(BAKED)).filter((id) => FIGURES[id] && BAKED[id]);
const rows = ids.map((id) => ({ id, name: core.CARDS[id].name, char: FIGURES[id].file.includes('gunner') ? '菲儿' : '露缇亚', type: core.CARDS[id].type, fit: BAKED[id].fit, ...measure(id, BAKED[id].fit) }));
rows.sort((a, b) => a.cov - b.cov);
const flag = (r) => r.cov < COV_MIN || r.hgt < HGT_MIN;
console.log(`阈值：覆盖率 < ${COV_MIN * 100}% 或 竖向覆盖 < ${HGT_MIN * 100}% → 偏小 / 留空多（共 ${rows.length} 张）`);
console.log('覆盖率  竖向  出框px  k     卡');
for (const r of rows) console.log(`${(r.cov * 100).toFixed(0).padStart(4)}%  ${(r.hgt * 100).toFixed(0).padStart(3)}%  ${String(r.pop).padStart(5)}  ${String(r.fit.k).padEnd(5)} ${flag(r) ? '★ ' : '  '}${r.name}（${r.id}，${r.char}，${r.type}）`);
const cand = rows.filter(flag);
console.log(`判定偏小 / 留空多：${cand.length} 张 — ${cand.map((r) => r.name).join('、')}`);
fs.mkdirSync(path.join(ROOT, 'work', 'fill'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'work', 'fill', 'report.json'), JSON.stringify(rows, null, 1));

// —— 2. 建议取景（制作人 2026-11-21 第二轮："移动完记得居中，蓝色背景框最好能少一点，看起来卡图更饱满"）——
// 对象：已单张调过的卡（figures_fit.js）+ 低于中位数、靠近阈值的卡（cov < NEAR）+ 判定偏小的卡。
// 规则：① 水平居中：人物 + 招式效果的横向范围（卡窗可见行里列覆盖量 4%–96% 分位，并上关键部位采样点）中点落在卡窗中线 x = 84；
//       武器尖 / 枪口这类硬关键部位够不着时，从正中往两边找最近的可行位置（偏离 ≤ OFF_MAX），打印"中点"给人看；
//       ② 覆盖率 70–80%（COV_LO / COV_HI，取最小够用的 k，再取最接近 75% 的 ey）；两侧可以裁；
//       ③ 硬关键部位（脸、手、剑身 / 剑尖 / 枪口 / 枪管 等武器）照旧全部可见且不入禁区；软关键部位（剑光、枪口火、星光等效果）允许被侧边裁掉一部分，但中心点要可见。
//       ④ 露底 = 1 − 覆盖率（卡窗里露出的靛蓝底）。
export const OFF_MAX = 60, NEAR = 0.5, COV_LO = 0.7, COV_HI = 0.8, COV_AIM = 0.75, MID_X = 84;
const fitOk = (id, fit) => checkFitSoft(FIGURES[id], fit, core.CARDS[id].type, !!core.CARDS[id].duo).ok;
// 人物 + 效果在卡窗可见行（y 12..112）里的横向范围中点（卡面 x），ex = 0 时
function centerAt(id, k, ey) {
  const f = FIGURES[id], A = alpha(id), s = k / (f.chin - f.eye[1]), col = new Float64Array(400);
  for (let y = 12.5; y < 112; y += 1) {
    const sy = ((f.eye[1] + (y - ey) / s) / 2) | 0; if (sy < 0 || sy >= A.h) continue;
    for (let xi = 0; xi < 400; xi++) {
      const sx = ((f.eye[0] + (xi - 200 - 0) / s) / 2) | 0; if (sx < 0 || sx >= A.w) continue;
      if (A.a[sy * A.w + sx] > 128) col[xi]++;
    }
  }
  let tot = 0; for (const v of col) tot += v; if (!tot) return 0;
  let acc = 0, lo = 0, hi = 399;
  for (let i = 0; i < 400; i++) { acc += col[i]; if (acc >= tot * 0.04) { lo = i; break; } }
  acc = 0; for (let i = 399; i >= 0; i--) { acc += col[i]; if (acc >= tot * 0.04) { hi = i; break; } }
  // 并上关键部位（脸、手、武器尖、招式效果点）的横向范围：细长的剑 / 光束覆盖量少，分位数会把它截掉
  let kl = Infinity, kh = -Infinity;
  for (const key of f.keys || []) for (const sp of keySamples(key)) { const x = (sp[0] - f.eye[0]) * s + 200; kl = Math.min(kl, x); kh = Math.max(kh, x); }
  return (Math.min(lo, kl) + Math.max(hi, kh)) / 2 - 200;   // ex = 0 时的中点；实际中点 = ex + 这个值
}
const cmpList = [];
if (PROPOSE) {
  const out = {};
  let prevOvr = {};
  try { prevOvr = (await imp('src/battle/cards/art/figures_fit.js')).FIT_OVERRIDE || {}; } catch (e) { prevOvr = {}; }
  const targets = rows.filter((r) => prevOvr[r.id] || r.cov < NEAR || flag(r));
  console.log(`
调整对象 ${targets.length} 张（已单张调过 + 覆盖率 < ${NEAR * 100}% + 判定偏小）`);
  console.log('卡                 k 旧→新        覆盖率 旧→新   露底 旧→新   中点 旧→新   出框px');
  for (const r of targets) {
    const f = FIGURES[r.id], ctr0 = r.fit.ex + centerAt(r.id, r.fit.k, r.fit.ey);
    let best = null;
    const aim = Math.min(Math.max(r.cov, COV_AIM), 0.85);   // 已经很满的卡（晨星誓约 85%）只居中，不往回缩
    for (let k = Math.max(11.5, r.fit.k); k <= K_MAX + 1e-6; k += 0.25) {
      let bk = null;
      for (let ey = 8; ey <= 100; ey += 2) {
        const ex0 = Math.round(MID_X - centerAt(r.id, k, ey));
        // 居中优先：从正中往两边找第一个关键部位都通过的位置（偏离 ≤ OFF_MAX）
        for (let d = 0; d <= OFF_MAX; d += 2) {
          let hit = false;
          for (const sg of d ? [1, -1] : [1]) {
            const fit = { k, ex: ex0 + sg * d, ey };
            if (!fitOk(r.id, fit)) continue;
            const m = measure(r.id, fit);
            if (m.hgt < Math.min(0.95, r.hgt) || m.cov < r.cov - 0.005) continue;   // 不许比现在更空
            hit = true;
            const score = Math.abs(m.cov - aim) + d * 0.01 - Math.min(m.pop, 1500) / 1500 * 0.01;
            if (!bk || score < bk.score) bk = { fit, m, score, d };
          }
          if (hit) break;
        }
      }
      if (bk && (!best || bk.score < best.score)) best = bk;
      if (bk && bk.m.cov >= COV_LO && bk.d <= 8) { best = bk; break; }   // 最小够用的 k
    }
    if (!best) { console.log(`✗ ${r.name}：找不到居中且关键部位可见的取景，保持不变`); continue; }
    const fit = { k: Math.round(best.fit.k * 100) / 100, ex: best.fit.ex, ey: best.fit.ey };
    out[r.id] = fit;
    const ctr1 = fit.ex + centerAt(r.id, fit.k, fit.ey);
    const pc = (v) => (v * 100).toFixed(0).padStart(3) + '%';
    console.log(`${(r.name + '（' + r.id + '）').padEnd(18)} ${String(r.fit.k).padStart(5)} → ${String(fit.k).padEnd(6)} ${pc(r.cov)} → ${pc(best.m.cov)}   ${pc(1 - r.cov)} → ${pc(1 - best.m.cov)}   ${ctr0.toFixed(0).padStart(4)} → ${ctr1.toFixed(0).padStart(3)}   ${r.pop} → ${best.m.pop}` + (best.m.cov < COV_LO ? '  （关键部位限制，够不到 70%）' : ''));
    cmpList.push({ id: r.id, name: r.name, a: r.fit, b: fit, cov0: r.cov, cov1: best.m.cov, ctr0, ctr1 });
    compare(r.id, r.fit, fit);
  }
  if (cmpList.length) {
    const n = cmpList.length, c0 = cmpList.reduce((s, x) => s + x.cov0, 0) / n, c1 = cmpList.reduce((s, x) => s + x.cov1, 0) / n;
    console.log(`平均：覆盖率 ${(c0 * 100).toFixed(1)}% → ${(c1 * 100).toFixed(1)}%，露底 ${((1 - c0) * 100).toFixed(1)}% → ${((1 - c1) * 100).toFixed(1)}%`);
    sheet();
  }
  fs.writeFileSync(path.join(ROOT, 'work', 'fill', 'proposal.json'), JSON.stringify({ out, list: cmpList }, null, 1));
  if (WRITE) {
    const gen = path.join(ROOT, 'src', 'battle', 'cards', 'art', 'figures_fit.js');
    const all = Object.assign({}, prevOvr, out);
    fs.writeFileSync(gen, '/* 人物卡取景的单张覆盖（tools/cards_fill.mjs --write 写入；cards_bake.mjs 优先用它，再用 fit.js 自动求解）。\n' +
      ' * 用途：自动求解偏保守、卡窗留空多的卡单张调大并水平居中（制作人 2026-11-21）。只记偏离自动求解的卡；可以手改，改完重跑 cards_bake.mjs。\n' +
      ' * 检查口径：fit.js checkFitSoft（硬关键部位整块可见；剑光、枪口火等效果允许侧边裁掉一部分，中心点要可见）。 */\n' +
      'export const FIT_OVERRIDE = Object.freeze(' + JSON.stringify(all, null, 1) + ');\n');
    console.log('写入', path.relative(ROOT, gen), Object.keys(all).length, '张');
  }
}

// --gallery：全部人物卡按当前 figures_baked.js 的取景 + 新色调（火焰调色 + vivid + 环境染色 白 × 穹顶低 12%）合成卡窗，拼一张总图
// work/shots/cards_fill_gallery_after.png（node 近似，不含描边 / 轮廓光；浏览器真图鉴见 tools/scenarios/cards_art.mjs）。
if (args.includes('--gallery')) {
  const { vivid, ambOf } = await imp('tools/cards_tone.mjs');
  const { recolorFlame } = await imp('tools/cards_flame.mjs');
  const PAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'bg_palette.json'), 'utf8'));
  const amb = ambOf(PAL.global['白瓷'], PAL.global['穹顶母版低'], false);
  const S = 1.5, cols = 8, gap = 10, list = ids.slice().sort();
  let cw = 0, ch = 0; const panes = [];
  for (const id of list) {
    const sv = path.join(srcDir, FIGURES[id].file.replace(/\.png$/i, '_silver.png'));   // 和 cards_bake.mjs 一样优先用染色版源图
    const img = readPng(fs.existsSync(sv) ? sv : path.join(srcDir, FIGURES[id].file));
    if (BAKED[id].flame) recolorFlame(img.data, img.w, img.h);
    if (BAKED[id].tone) { vivid(img.data, img.w, img.h); for (let i = 0; i < img.data.length; i += 4) { img.data[i] = img.data[i] * amb[0] / 255; img.data[i + 1] = img.data[i + 1] * amb[1] / 255; img.data[i + 2] = img.data[i + 2] * amb[2] / 255; } }
    const pn = compare(id, BAKED[id].fit, null, img, S); cw = pn.w; ch = pn.h; panes.push(pn); delete alphaCache[id];
  }
  const rowsN = Math.ceil(panes.length / cols), W = cols * cw + (cols + 1) * gap, H = rowsN * ch + (rowsN + 1) * gap, out = { w: W, h: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < W * H; i++) out.data.set([14, 16, 30, 255], i * 4);
  panes.forEach((pn, n) => { const ox = gap + (n % cols) * (cw + gap), oy = gap + Math.floor(n / cols) * (ch + gap); for (let y = 0; y < ch; y++) out.data.set(pn.data.subarray(y * cw * 4, (y + 1) * cw * 4), ((oy + y) * W + ox) * 4); });
  writePng(path.join(ROOT, 'work', 'shots', 'cards_fill_gallery_after.png'), out);
  console.log('全量图鉴（node 近似）work/shots/cards_fill_gallery_after.png，' + panes.length + ' 张，按 id 字母序：' + list.join(' '));
}

// 改前 / 改后对比（卡面 168×236 的上半部 0..140，3 倍；深靛底 + 卡窗轮廓 + 出框区，人物按取景合成）
function compare(id, a, b, imgOvr, S = 3) {
  const W = 168 * S, H = 160 * S, top = 20 * S, A = alpha(id), img = imgOvr || A.img, f = FIGURES[id], T = core.CARDS[id].type, wp = winPoly(T), pp = popPoly(T);
  const pane = (fit) => {
    const d = new Uint8Array(W * H * 4), s = fit.k / (f.chin - f.eye[1]);
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const x = px / S, y = (py - top) / S, o = (py * W + px) * 4;
      const inW = inPoly(wp, x, y), inP = !inW && y > POP_TOP && inPoly(pp, x, y);
      let r = 40, g = 44, bl = 70; if (inW) { r = 29; g = 34; bl = 69; } else if (y >= 0 && y < 236 && x >= 0 && x < 168) { r = 236; g = 230; bl = 218; }
      if (inW || inP) {
        const sx = Math.round(f.eye[0] + (x - fit.ex) / s), sy = Math.round(f.eye[1] + (y - fit.ey) / s);
        if (sx >= 0 && sy >= 0 && sx < img.w && sy < img.h) { const si = (sy * img.w + sx) * 4, al = img.data[si + 3] / 255; r = r * (1 - al) + img.data[si] * al; g = g * (1 - al) + img.data[si + 1] * al; bl = bl * (1 - al) + img.data[si + 2] * al; }
      }
      if (y >= 113 && y < 138 && x >= 5 && x < 163) { r = 29; g = 34; bl = 69; }   // 标题条
      if (Math.abs(x - MID_X) < 0.5 && ((y >= 0 && y < 10) || (y >= 113 && y < 120))) { r = 214; g = 170; bl = 80; }   // 卡窗中线刻度（金）
      d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = 255;
    }
    return d;
  };
  if (!b) return { w: W, h: H, data: pane(a) };
  const L = pane(a), R = pane(b), out = { w: W * 2 + 12, h: H, data: new Uint8Array((W * 2 + 12) * H * 4).fill(20) };
  for (let y = 0; y < H; y++) { out.data.set(L.subarray(y * W * 4, (y + 1) * W * 4), (y * out.w) * 4); out.data.set(R.subarray(y * W * 4, (y + 1) * W * 4), (y * out.w + W + 12) * 4); }
  writePng(path.join(ROOT, 'work', 'fill', 'cmp_' + id + '.png'), out);
}
// 拼一张总表：每行 2 组（改前 | 改后），work/fill/cmp_sheet.png
function sheet() {
  const imgs = cmpList.map((c) => readPng(path.join(ROOT, 'work', 'fill', 'cmp_' + c.id + '.png')));
  const sc = 0.5, cw = Math.round(imgs[0].w * sc), ch = Math.round(imgs[0].h * sc), cols = 3, gap = 16, rowsN = Math.ceil(imgs.length / cols);
  const W = cols * cw + (cols + 1) * gap, H = rowsN * ch + (rowsN + 1) * gap, out = { w: W, h: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < W * H; i++) { out.data[i * 4] = 14; out.data[i * 4 + 1] = 16; out.data[i * 4 + 2] = 30; out.data[i * 4 + 3] = 255; }
  imgs.forEach((im, n) => {
    const ox = gap + (n % cols) * (cw + gap), oy = gap + Math.floor(n / cols) * (ch + gap);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const si = ((Math.floor(y / sc)) * im.w + Math.floor(x / sc)) * 4, di = ((oy + y) * W + ox + x) * 4;
      out.data[di] = im.data[si]; out.data[di + 1] = im.data[si + 1]; out.data[di + 2] = im.data[si + 2];
    }
  });
  writePng(path.join(ROOT, 'work', 'fill', 'cmp_sheet.png'), out);
  console.log('对比总表 work/fill/cmp_sheet.png（每格 左 = 改前 / 右 = 改后，金刻度 = 卡窗中线）顺序：' + cmpList.map((c) => c.name).join('、'));
}
