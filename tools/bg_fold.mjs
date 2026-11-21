// 折隙穹顶工具（世界美术主基调 v1.1）：构图草稿 + 贴回遮罩、本幕穹顶底板合成、色板合成图回验。单线程，不开浏览器，零积分。
// 规范：D:\workspace\html\doc\twin-spire\art\世界美术主基调_v1.md §2.1、§2.5、§6.1；参数：tools/bg_palette.json；坐标：src/battle/layout.js（PLANS.A.bg 缺失时用 bg_palette.json 兜底）。
// 用法（在 D:\workspace\html\twin-spire 下运行）：
//   node tools/bg_fold.mjs template [--out <目录>]           出 fold_template.png（1920×1080，穹顶母版 i2i 的图1）、paste_mask.png（贴回遮罩）、template_hud.png（叠 HUD / 预备牌 / 首领部件的检查图），并打印几何检查
//   node tools/bg_fold.mjs dome --act N --master <母版.png> [--out <o.png>]   本幕穹顶底板（§6.1 第 4 步公式）
//   node tools/bg_fold.mjs mock --act N [--variant boss|boss2] [--master <母版.png>] [--out <目录>]   按色板画 L0 / L1 / L2 / L5 示意并合成，用于回验色板
//   node tools/bg_fold.mjs verify [--out <目录>] [--json]    四幕（含第 2 / 3 幕备选）普通 + 首领全部 mock，跑 bg_tone_check 的 L0 / 合成两套包络与跨幕检查；有 FAIL 退出码 1
import fs from "node:fs";
import path from "node:path";
import { writePng } from "./png.mjs";
import { fileURLToPath } from "node:url";
import { W, H, ROOT, dot, layer, fillAll, blendPx, fillPoly, strokePolyline, quadPts, ellipsePts, shadeAll, toImg, loadLayer, drawLayer,
  hexLab, rgbOfHex, rgbF, sstep, r1, loadPalette, resolveAct, loadLayout, composite, gateRing, labF } from "./bg_lib.mjs";

const lerp3 = (p, q2, t) => [p[0] + (q2[0] - p[0]) * t, p[1] + (q2[1] - p[1]) * t, p[2] + (q2[2] - p[2]) * t];

// ================= 几何（设计坐标；sc = 输出像素 / 设计像素） =================
// 双股星丝：从画框上边、右边、左边弯向隙口；两股弯度略不同，互相交绕
export function threadPaths(bg) {
  const m = bg.mouth, starts = [];
  for (let i = 0; i < 9; i++) starts.push([560 + i * 130, 0]);
  for (let i = 0; i < 5; i++) starts.push([1600, 40 + i * 46]);
  for (let i = 0; i < 3; i++) starts.push([0, 120 + i * 60]);
  const out = [];
  starts.forEach(([x, y], i) => {
    const mx = (x + m.x) / 2, my = (y + m.y) / 2, dx = m.x - x, dy = m.y - y, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    for (const tw of [-1, 1]) {
      const bend = (0.22 + 0.04 * tw) * len, k = x === 0 ? -0.6 : 1;
      out.push({ pts: quadPts(x + tw * 5, y, mx + nx * bend * k, my + ny * bend * k + 40, m.x, m.y, 64), strong: (i + (tw > 0 ? 1 : 0)) % 2 });
    }
  });
  return out;
}
// 星丝只许出现在 y ≤ 230 和两侧壁条带（x < 170 / x > 1430，到 y 330）；首领清空区内 α ×0.35
export function threadZone(bg, x, y) {
  const z = bg.threadZone, inWall = (x < z.wallX0 || x > z.wallX1) ? 1 - sstep(z.wallY - 10, z.wallY, y) : 0;
  const k = Math.max(1 - sstep(z.maxY - 10, z.maxY, y), inWall);
  const bc = bg.bossClear, inBoss = x > bc.x && x < bc.x + bc.w && y > bc.y && y < bc.y + bc.h;
  return k * (inBoss ? 0.35 : 1);
}
export const latticePts = (bg) => ellipsePts(bg.latticeRing.cx, bg.latticeRing.cy, bg.latticeRing.rx, bg.latticeRing.ry, 0, Math.PI, 360);
const wallCurls = (bg) => { const m = bg.mouth, out = []; for (let k = 0; k < 4; k++) { out.push(quadPts(18 + k * 26, 340, 60 + k * 40, 90, m.x, m.y, 48)); out.push(quadPts(1582 - k * 26, 340, 1560 - k * 50, 40, m.x, m.y, 64)); } return out; };
// 壁条带遮罩（x < 170 / x > 1430，y ≤ 330，内侧羽化）
export function wallMask(bg, x, y) {
  const d = bg.domePaste, f = d.wallFeather, mx = Math.max(1 - sstep(d.wallX0 - f, d.wallX0, x), sstep(d.wallX1, d.wallX1 + f, x));
  return mx * (1 - sstep(d.wallY - 8, d.wallY, y));
}
// 贴回遮罩：y < hardY 硬贴，hardY–featherY 羽化；两侧壁条带一直包到 wallY
export const pasteMask = (bg, x, y) => Math.max(1 - sstep(bg.domePaste.hardY, bg.domePaste.featherY, y), wallMask(bg, x, y));

// ================= 构图草稿（= 穹顶母版的结构；mock 里也拿它当"母版替身"） =================
export function drawTemplate(pal, bg, sc = 1, { below = "#808080" } = {}) {
  const w = Math.round(W * sc), h = Math.round(H * sc), ly = layer(w, h), G = pal.global;
  const top = hexLab(G["穹顶母版顶"]), low = hexLab(G["穹顶母版低"]), gray = rgbOfHex(below), hz = bg.horizonY;
  for (let y = 0; y < h; y++) { const yd = (y + 0.5) / sc; const c = yd < hz ? rgbF(...lerp3(top, low, Math.min(1, yd / hz))) : gray; for (let x = 0; x < w; x++) blendPx(ly, y * w + x, c, 1); }
  // 隙口倾泻下来的光（结构的一部分：左上亮）
  const core = rgbOfHex(G["隙口核"]), m = bg.mouth;
  shadeAll(ly, (x, y) => { if (y > hz) return null; const d = Math.hypot(x - m.x, y - m.y) / 560; return d < 1 ? [core, 0.42 * (1 - d) ** 2] : null; }, sc);
  // 两侧虫洞壁：压暗 + 卷边弧线
  const wallC = rgbF(top[0] - 10, top[1], top[2]);
  shadeAll(ly, (x, y) => { const k = wallMask(bg, x, y); return k > 0 ? [wallC, 0.55 * k] : null; }, sc);
  const thread = rgbOfHex(G["星丝"]);
  for (const c of wallCurls(bg)) strokePolyline(ly, c, thread, 0.42, 1.2, (x, y) => threadZone(bg, x, y), sc);
  // 稀疏星点（避开首领清空区与本星天象区）
  let s = 977; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const bc = bg.bossClear, ce = bg.celestial;
  for (let i = 0; i < 46; i++) { const x = rnd() * W, y = 56 + rnd() * 170; if ((x > bc.x && x < bc.x + bc.w && y > bc.y) || (x > ce.x && x < ce.x + ce.w && y > ce.y && y < ce.y + ce.h)) continue; dot(ly, x, y, 1 + rnd() * 0.8, thread, 0.55, sc); }
  // 双股星丝
  for (const t of threadPaths(bg)) strokePolyline(ly, t.pts, thread, t.strong ? 0.55 : 0.38, 1.6, (x, y) => threadZone(bg, x, y), sc);
  // 织星经纬环（透视椭圆弧 + 刻度）
  const lp = latticePts(bg), gold = rgbOfHex(G["织星淡金线"]);
  strokePolyline(ly, lp, gold, 0.5, 1.2, null, sc);
  const L = bg.latticeRing;
  for (let a = 0; a <= 180; a += 6) { const t = a * Math.PI / 180, x = L.cx + L.rx * Math.cos(t), y = L.cy + L.ry * Math.sin(t), nx = Math.cos(t) / L.rx, ny = Math.sin(t) / L.ry, nl = Math.hypot(nx, ny); strokePolyline(ly, [[x, y], [x + nx / nl * 6, y + ny / nl * 6]], gold, 0.45, 1, null, sc); }
  return ly;
}

// ================= 本幕穹顶底板（§6.1 第 4 步） =================
// 明暗 = 本幕穹顶色（veilTop = 天空顶 @ y56 → veilHorizon = 天空近地 @ y230，Lab 插值）——前明后暗只由这两个色值决定，可升可降；
// 母版只贡献"结构"（减去每行中段的截尾均值后的残差：星丝、穹壁纹理、隙口光的左亮右暗），结构增益 g = 1 − 0.6·bleed（天光最多冲淡六成虫洞纹理）；
// 穹壁 = 结构叠完后按壁条带遮罩向 innerTint 插值 wallAlpha（壁厚：薄 .25 → 半 .40 → 厚 .55 → 终幕 .50 且壁内满星）。
export function domeCompose(master, A, bg, sc) {
  const { w, h, data } = master, n = w * h, Lm = new Float32Array(n), Am = new Float32Array(n), Bm = new Float32Array(n);
  for (let i = 0; i < n; i++) { const o = i * 4, v = labF(data[o], data[o + 1], data[o + 2]); Lm[i] = v[0]; Am[i] = v[1]; Bm[i] = v[2]; }
  const ref = new Float32Array(h * 3), x0 = Math.round((bg.domePaste.wallX0 + 40) * sc), x1 = Math.round((bg.domePaste.wallX1 - 40) * sc);
  for (let y = 0; y < h; y++) { const row = []; for (let x = x0; x < x1; x++) row.push(y * w + x); const Ls = row.map((i) => Lm[i]).sort((a, b) => a - b), lo = Ls[Math.floor(Ls.length * 0.25)], hi = Ls[Math.floor(Ls.length * 0.75)]; let sl = 0, sa = 0, sb = 0, c = 0; for (const i of row) if (Lm[i] >= lo && Lm[i] <= hi) { sl += Lm[i]; sa += Am[i]; sb += Bm[i]; c++; } ref[y * 3] = sl / c; ref[y * 3 + 1] = sa / c; ref[y * 3 + 2] = sb / c; }
  const top = hexLab(A.pal["天空顶"]), hor = hexLab(A.pal["天空近地"]), tint = hexLab(A.fold.innerTint), g = 1 - 0.6 * A.fold.bleed, wa = A.fold.wallAlpha;
  const out = layer(w, h);
  for (let y = 0; y < h; y++) {
    const yd = (y + 0.5) / sc, V = lerp3(top, hor, Math.min(1, Math.max(0, (yd - 56) / (bg.landTopY - 56))));
    for (let x = 0; x < w; x++) {
      const i = y * w + x; let v = [V[0] + g * (Lm[i] - ref[y * 3]), V[1] + g * (Am[i] - ref[y * 3 + 1]), V[2] + g * (Bm[i] - ref[y * 3 + 2])];
      const k = wa * wallMask(bg, (x + 0.5) / sc, yd); if (k > 0) v = lerp3(v, tint, k);
      blendPx(out, i, rgbF(v[0], v[1], v[2]), 1);
    }
  }
  return out;
}

// ================= 色板合成图（示意，不是成品；只为回验色板与包络） =================
function rng(seed) { let s = seed; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
const hill = (x, a) => a.reduce((s, [amp, per, ph]) => s + amp * Math.sin(x / per + ph), 0);
function locBand(ly, A, num, bg, boss, key) {
  const P = A.pal, band = rgbOfHex(P["地点带"]), mist = rgbOfHex(P["地点雾"]), acc = rgbOfHex(P["点缀"]), G = loadPalette().global;
  const xr = boss ? 940 : W; // 首领房：门前广场（右三分之一平坦开阔，代码的门会盖住）
  // 地形顶线：全部 ≤ 270（y 270–330 连续、不露亮天），只有尖顶 / 塔 / 环升到 230
  let sil;
  if (num === 1) sil = (x) => 252 + hill(x, [[9, 170, 0], [6, 71, 1], [3, 33, 2]]);
  else if (num === 2) sil = (x) => [262, 252, 240, 258, 246, 266, 266, 248, 236, 250, 260][Math.min(10, Math.floor(x / 150))];
  else if (num === 3) sil = (x) => { const p = (x % 110) / 110; return 268 - 34 * Math.max(0, 1 - Math.abs(p - 0.5) * 2) ** 1.6 * (0.6 + 0.4 * Math.sin(x / 300) ** 2); };
  else sil = (x) => (x % 400 < 200 ? 262 : 268);
  const silB = (x) => (boss && x > xr ? 268 : sil(x));
  const sh = hexLab(A.pal["阴影"]), b0 = hexLab(P["地点带"]);
  shadeAll(ly, (x, y) => (y >= 230 && y < 330 && y > silB(x) ? [rgbF(...lerp3(b0, sh, 0.3 * Math.min(1, (y - silB(x)) / 40))), 1] : null), 1, [0, 230, W, 330]); // 地形背光面向深空靛收
  // 朝左上的亮边（主光）
  strokePolyline(ly, Array.from({ length: 161 }, (_, i) => [i * 10, silB(i * 10)]), rgbOfHex(A.pal["主光"]), 0.85, 2.4);
  // 第三幕 / 终幕：地形比雾暗、雾比穹顶亮——雾带在地形前面、靠近地平线
  shadeAll(ly, (x, y) => (y >= 286 && y < 336 ? [mist, 0.5 * sstep(286, 316, y) * (1 - sstep(330, 336, y))] : null), 1, [0, 286, W, 336]);
  const r = rng(num * 31);
  if (num === 2) for (let i = 0; i < 7; i++) { const x = 140 + r() * 1300; if (boss && x > xr) continue; dot(ly, x, sil(x) + 6, 2.4, acc, 0.9); } // 灯火 ≤ 6 px
  if (num === 3) { for (const [x, hh] of [[330, 58], [1250, 64]]) { if (boss && x > xr) continue; fillPoly(ly, [[x - 7, 300], [x - 7, 300 - hh], [x + 7, 300 - hh - 6], [x + 7, 300]], rgbOfHex("#5a5f6b"), 0.9); fillPoly(ly, [[x - 9, 300 - hh + 2], [x + 9, 300 - hh - 4], [x + 9, 300 - hh], [x - 9, 300 - hh + 6]], rgbOfHex("#8a7d62"), 0.8); }
    if (key === "3b") for (let i = 0; i < 24; i++) { const x = 60 + r() * 1480, y = 304 + r() * 22; if (boss && x > xr) continue; dot(ly, x, y, 2, acc, 0.7); } } // 点状生物荧光（3b）：只在地点带、面积 ≤ 3%
  if (num === 4) { const pc = rgbOfHex(G["白瓷"]); for (const [rx, ry, a] of [[700, 46, 0.32], [520, 34, 0.26], [900, 58, 0.22]]) strokePolyline(ly, ellipsePts(800, 330, rx, ry, Math.PI, Math.PI * 2, 200), pc, a, 1.4, (x) => (boss && x > xr ? 0 : 1)); }
}
function ground(ly, A, num, bg) {
  const P = A.pal, g0 = hexLab(P["地面"]), g1 = hexLab(P["地面暗部"]), g2 = hexLab(P["手牌带"]), gL = P["地面左"] ? hexLab(P["地面左"]) : null;
  for (let y = 330; y < H; y++) { const v = y < 440 ? g0 : y < 640 ? lerp3(g0, g1, (y - 440) / 200) : lerp3(g1, g2, Math.min(1, (y - 640) / 200)); const c = rgbF(...v);
    for (let x = 0; x < W; x++) { if (gL && y < 460) { const t = sstep(500, 1000, x), vv = lerp3(lerp3(gL, g0, t), v, Math.max(0, (y - 440) / 20)); blendPx(ly, y * W + x, rgbF(...vv), 1); } else blendPx(ly, y * W + x, c, 1); } }
  // 本幕只在 y 330–440 起作用的材质母题（低对比）
  const lt = rgbF(g0[0] + 4, g0[1] * 0.8, g0[2] * 0.8), dk = rgbF(g0[0] - 4, g0[1], g0[2]);
  if (num === 1) for (let k = 0; k < 4; k++) { const y = 350 + k * 22; strokePolyline(ly, Array.from({ length: 81 }, (_, i) => [i * 20, y + 2 * Math.sin(i / 3 + k)]), lt, 0.5, 2); }
  if (num === 2) for (let k = 0; k < 9; k++) fillPoly(ly, [[k * 190 - 20, 360], [k * 190 + 150, 360], [k * 190 + 170, 430], [k * 190 - 10, 430]], k % 2 ? lt : dk, 0.35);
  if (num === 3) for (const [cx, cy, rx, ry] of [[360, 372, 180, 14], [980, 390, 260, 18], [1400, 360, 140, 10]]) shadeAll(ly, (x, y) => { const e = Math.hypot((x - cx) / rx, (y - cy) / ry); return e < 1 ? [lt, 0.55 * (1 - e)] : null; });
  if (num === 4) for (const rx of [500, 760, 1020]) strokePolyline(ly, ellipsePts(800, 330, rx, rx * 0.11, 0, Math.PI, 240), lt, 0.55, 1.2);
  // 碎地边缘：x < 120 / x > 1480 向 innerTint 收、化作星屑
  const tint = rgbOfHex(A.fold.innerTint), gb = bg.groundBreak;
  shadeAll(ly, (x, y) => { if (y < 330) return null; const k = Math.max(1 - sstep(gb.x0 - 60, gb.x0, x), sstep(gb.x1, gb.x1 + 60, x)); return k > 0 ? [tint, 0.22 * k] : null; }); // 碎地边缘：C、ΔL 都低
}
function celestial(ly, A, num, bg) {
  const c = bg.celestial, P = A.pal, white = rgbOfHex("#e8ecf2");
  const disc = (x, y, r, col, a) => dot(ly, x, y, r, col, a);
  if (num === 1) { disc(1300, 122, 18, white, 0.35); disc(1352, 98, 9, white, 0.3); } // 两轮淡月（一个天象 = 两个小团）
  if (num === 2) { disc(1330, 150, 30, rgbOfHex(P["天空近地"]), 0.55); strokePolyline(ly, ellipsePts(1330, 154, 62, 9, 0, Math.PI * 2, 120), rgbOfHex("#e6d6c8"), 0.4, 1); } // 宽 ≤ 8%（128）
  if (num === 3) { disc(1360, 112, 14, rgbOfHex("#dfe7ee"), 0.12); disc(1360, 112, 4, rgbOfHex("#eef3f6"), 0.7); }
}
function fragments(A, num, bg, boss) {
  const ly = layer(), P = A.pal, rim = rgbOfHex(loadPalette().global["边缘光"]), body = rgbF(...lerp3(hexLab(P["地点带"]), hexLab(P["阴影"]), 0.45)); // 背光：本地色向深空靛收一半
  const rimA = num >= 3 ? 0.18 : 0.35; // 暗幕轮廓光 α 减半
  const piece = (x, y, s) => { const pts = [[x - 34 * s, y], [x + 34 * s, y - 4 * s], [x + 20 * s, y + 22 * s], [x - 14 * s, y + 20 * s]]; fillPoly(ly, pts, body, 0.92); strokePolyline(ly, [pts[0], pts[1]], rim, rimA, 1.4); for (let k = 0; k < 4; k++) dot(ly, x - 8 + k * 7, y + 26 * s + k * 5, 1.4, rim, 0.4); };
  for (const z of bg.l1Zones) { if (z.use === "normal" && boss) continue; piece(z.x + z.w * 0.35, z.y + z.h * 0.55, 1); piece(z.x + z.w * 0.78, z.y + z.h * 0.3, 0.7); }
  return ly;
}
function platformLayer(A, num, layout) {
  const ly = layer(), P = A.pal, G = loadPalette().global, poly = layout.platform, top = hexLab(P["台面"]);
  const sh = hexLab(P["阴影"]); fillPoly(ly, poly, null, 1, (x, y) => [rgbF(...lerp3([top[0] + 2, top[1], top[2]], sh, 0.22 * Math.min(1, Math.max(0, (y - 440) / 236)))), 1]);
  fillPoly(ly, [[0, 676], [1600, 676], [1600, 700], [0, 700]], rgbOfHex(G["台前沿"]), 1);
  strokePolyline(ly, [[0, 676], [1600, 676]], rgbOfHex(A.pal["主光"]), 0.75, 2); // 白瓷前沿细边受主光
  const tl = layout.bg.trapLines, line = rgbF(top[0] + 5, top[1], top[2]);
  for (const rx of tl.rx) strokePolyline(ly, ellipsePts(tl.cx, tl.cy, rx, rx * tl.ryK, Math.PI, Math.PI * 2, 120), num === 4 ? rgbOfHex(G["织星淡金线"]) : line, num === 4 ? 0.22 : 0.9, 1.2);
  const wrap = rgbOfHex(P["台面包裹"]);
  if (num === 1) for (const [x0, x1] of [[60, 330], [1250, 1540]]) fillPoly(ly, [[x0 + 20, 520], [x1, 500], [x1 + 30, 660], [x0, 668]], wrap, 0.55); // 灰绿苔草，比台面暗、L ≤ 62
  if (num === 2) { fillPoly(ly, [[0, 650], [1600, 650], [1600, 676], [0, 676]], wrap, 0.5); fillPoly(ly, [[60, 380], [66, 380], [66, 442], [60, 442]], rgbOfHex("#5a5560"), 0.9); } // 砖只在台前沿；灯杆在 x < 120、不亮
  if (num === 3) { fillPoly(ly, [[150, 450], [560, 446], [420, 560], [90, 566]], wrap, 0.3); for (const x of [120, 170, 220, 1360, 1420, 1480]) fillPoly(ly, [[x, 700], [x + 8, 690 - 2], [x + 16, 700]], wrap, 0.5); } // 冰凌只在两端、下端 ≤ 690（画在台沿上方）
  if (num === 4) fillPoly(ly, poly, wrap, 0.18);
  return ly;
}
function foregroundLayer(A, num, layout) {
  const ly = layer(), P = A.pal, rim = rgbOfHex(loadPalette().global["边缘光"]), v = hexLab(P["阴影"]), Lt = [38, 34, 30, 30][num - 1];
  const fill = rgbF(Lt, v[1] * 0.45, v[2] * 0.45);
  for (const poly of layout.fg) { fillPoly(ly, poly, fill, 1); strokePolyline(ly, poly.slice(0, 3), rim, 0.3, 1.2); }
  return ly;
}
export async function mockAct(actIn, { variant = "normal", master = null, pal = loadPalette() } = {}) {
  const layout = await loadLayout(), bg = layout.bg, ra = resolveAct(actIn, pal), A = pal.acts[ra.palKey], num = ra.num, boss = variant === "boss" || variant === "boss2";
  const tpl = master ? loadLayer(master) : drawTemplate(pal, bg, 1);
  const dome = domeCompose(tpl.w === W ? tpl : (() => { const t = layer(); drawLayer(t, tpl, 0, 0, W, H); return t; })(), A, bg, 1);
  const L0 = layer(); drawLayer(L0, dome);
  // 地平线以下（i2i 重画的部分）：地点带 + 地面 + 碎地
  shadeAll(L0, (x, y) => { if (y < 230) return null; const t = Math.min(1, (y - 230) / 70); return [rgbF(...lerp3(hexLab(A.pal["天空近地"]), hexLab(A.pal["地点雾"]), t)), 1 - wallMask(bg, x, y)]; });
  locBand(L0, A, num, bg, boss, ra.palKey); ground(L0, A, num, bg);
  if (!boss) celestial(L0, A, num, bg);
  // 贴回：穹顶 + 两侧壁条带（到 y 330）
  shadeAll(L0, (x, y) => { const k = pasteMask(bg, x, y); if (k <= 0) return null; const o = (Math.min(H - 1, Math.floor(y)) * W + Math.min(W - 1, Math.floor(x))) * 4; return [[dome.data[o], dome.data[o + 1], dome.data[o + 2]], k]; });
  const L1 = fragments(A, num, bg, boss), L2 = platformLayer(A, num, layout), L5 = foregroundLayer(A, num, layout);
  const comp = await composite({ l0: L0, l1: [L1], l2: L2, l5: [L5], act: ra.palKey, boss: boss ? variant : null, pal });
  return { act: ra, L0: toImg(L0), L1: toImg(L1), L2: toImg(L2), L5: toImg(L5), comp };
}

// ================= 几何检查（构图草稿 vs HUD / 预备牌 / 首领部件） =================
export async function geometryCheck() {
  const layout = await loadLayout(), bg = layout.bg, inR = (p, r, pad = 0) => p[0] > r.x - pad && p[0] < r.x + r.w + pad && p[1] > r.y - pad && p[1] < r.y + r.h + pad;
  const lp = latticePts(bg).filter((p) => p[0] >= 0 && p[0] <= W && p[1] >= 0);
  const segLen = (pts, pred) => { let s = 0; for (let i = 1; i < pts.length; i++) if (pred(pts[i])) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const onScreen = segLen(lp, (p) => !inR(p, layout.HUD.topbar));
  const always = segLen(lp, (p) => !layout.hudMask.some((r) => inR(p, r)));
  const noReveal = always, withReveal = segLen(lp, (p) => !layout.hudMask.some((r) => inR(p, r)) && !layout.hudMaskCond.some((r) => inR(p, r)));
  const maxY = Math.max(...lp.map((p) => p[1]));
  const prepHit = lp.filter((p) => inR(p, layout.prep, 0)).length, prepGap = Math.min(...lp.filter((p) => p[0] > layout.prep.x && p[0] < layout.prep.x + layout.prep.w).map((p) => layout.prep.y - p[1]));
  let threadOut = 0; for (const t of threadPaths(bg)) for (const p of t.pts) if (threadZone(bg, p[0], p[1]) > 0.01 && p[1] > bg.threadZone.maxY + 10 && p[0] > bg.threadZone.wallX0 && p[0] < bg.threadZone.wallX1) threadOut++;
  const ring = gateRing(layout);
  return { bgSource: layout.bgSource, lattice: { maxY: r1(maxY), hardY: bg.domePaste.hardY, prepHit, prepGap: r1(prepGap), visibleNoReveal: r1(noReveal / onScreen * 100), visibleWithReveal: r1(withReveal / onScreen * 100) },
    threadsOutsideZone: threadOut, prep: layout.prep, gateGaps: ring.gaps, gateSegs: ring.segs.length };
}

// ================= CLI =================
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cmd = argv[0], outDir = path.resolve(opt("--out", path.join(ROOT, "work", "fold")));
  fs.mkdirSync(outDir, { recursive: true });
  const pal = loadPalette();
  if (cmd === "template") {
    const layout = await loadLayout(), bg = layout.bg, sc = 1920 / W;
    const t = drawTemplate(pal, bg, sc); writePng(path.join(outDir, "fold_template.png"), toImg(t));
    const m = layer(1920, 1080); shadeAll(m, (x, y) => { const k = pasteMask(bg, x, y); return [[k, k, k], 1]; }, sc); writePng(path.join(outDir, "paste_mask.png"), toImg(m));
    const v = drawTemplate(pal, bg, 1), red = [1, 0.3, 0.3], cyan = [0.4, 0.9, 1];
    for (const r of [...layout.hudMask, ...layout.hudMaskCond]) fillPoly(v, [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]], [0.04, 0.06, 0.13], 0.72);
    const box = (r, c) => strokePolyline(v, [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h], [r.x, r.y]], c, 0.9, 1.5);
    box(layout.prep, red); for (const r of layout.bossWidgets) box(r, cyan); box(layout.backHead, red); box(layout.frontHead, red);
    strokePolyline(v, [[0, bg.domePaste.hardY], [W, bg.domePaste.hardY]], [1, 1, 0.4], 0.6, 1); strokePolyline(v, [[0, bg.domePaste.featherY], [W, bg.domePaste.featherY]], [1, 1, 0.4], 0.35, 1);
    for (const s of gateRing(layout).segs) strokePolyline(v, s, [0.9, 0.92, 0.96], 0.6, 1.5);
    writePng(path.join(outDir, "template_hud.png"), toImg(v));
    const g = await geometryCheck();
    console.log(`构图草稿 → ${outDir}（fold_template.png 1920×1080 / paste_mask.png / template_hud.png）；背景几何来源：${g.bgSource}`);
    console.log(`  经纬环：最低点 y ${g.lattice.maxY}（硬贴区 < ${g.lattice.hardY}）｜压预备牌 ${g.lattice.prepHit} 点、离预备牌上沿 ${g.lattice.prepGap} px｜可见比例 ${g.lattice.visibleNoReveal}%（亮牌条出现时 ${g.lattice.visibleWithReveal}%）`);
    console.log(`  星丝出区点数 ${g.threadsOutsideZone}（应为 0）｜门环断口：${g.gateGaps.join("、") || "无"}（${g.gateSegs} 段）`);
    const bad = g.lattice.maxY >= g.lattice.hardY || g.lattice.prepHit > 0 || g.threadsOutsideZone > 0 || g.lattice.visibleNoReveal < 70;
    console.log(`  结论：${bad ? "FAIL（改 bg 几何后重出，别拿去生成母版）" : "PASS"}`); process.exitCode = bad ? 1 : 0;
  } else if (cmd === "dome") {
    const layout = await loadLayout(), ra = resolveAct(opt("--act", ""), pal); if (!pal.acts[ra.palKey]) { console.error(`--act ${ra.input} 不在 bg_palette.json 里`); process.exit(2); }
    const master = loadLayer(opt("--master")), sc = master.w / W, out = domeCompose(master, pal.acts[ra.palKey], layout.bg, sc);
    const file = path.resolve(opt("--out", path.join(outDir, `dome_act${ra.palKey}.png`))); writePng(file, toImg(out)); console.log(`本幕穹顶底板 → ${file}`);
  } else if (cmd === "mock") {
    const variant = opt("--variant", "normal"), r = await mockAct(opt("--act", "1"), { variant, master: opt("--master", null), pal }), tag = `act${r.act.palKey}${variant === "normal" ? "" : "_" + variant}`;
    for (const k of ["L0", "L1", "L2", "L5"]) writePng(path.join(outDir, `mock_${tag}_${k}.png`), r[k]);
    writePng(path.join(outDir, `mock_${tag}_comp.png`), r.comp); console.log(`色板合成图 → ${outDir}\\mock_${tag}_{L0,L1,L2,L5,comp}.png`);
  } else if (cmd === "verify") {
    const { verifyAll } = await import("./bg_tone_check.mjs");
    const res = await verifyAll({ outDir, json: argv.includes("--json"), mockAct }); process.exitCode = res.worst === "FAIL" ? 1 : 0;
  } else console.log("用法：template [--out 目录] | dome --act N --master 母版.png [--out o.png] | mock --act N [--variant boss|boss2] [--master 母版.png] [--out 目录] | verify [--out 目录] [--json]");
}
