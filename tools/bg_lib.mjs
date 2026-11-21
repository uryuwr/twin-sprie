// 背景工具共用库：色彩换算、读 layout.js / tokens.css / bg_palette.json、简易光栅（多边形 / 线 / 椭圆）、按 layout 叠合成图。
// 只依赖 node 内置模块与 tools/png.mjs；单线程，不开浏览器。被 bg_tone_check.mjs、bg_fold.mjs 引用。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readPng, resize } from "./png.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..");
export const W = 1600, H = 900;

// ================= 色彩换算（sRGB D65 ↔ CIELab） =================
export const LIN = new Float32Array(256).map((_, c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const ff = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const fi = (t) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);
export function labLin(R, G, B) {
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  return [116 * ff(Y) - 16, 500 * (ff(X) - ff(Y)), 200 * (ff(Y) - ff(Z))];
}
export const lab8 = (r, g, b) => labLin(LIN[r], LIN[g], LIN[b]);
export const labF = (r, g, b) => labLin(lin(r), lin(g), lin(b));
export function rgbF(L, a, b) { // → sRGB 0–1（夹到色域内）
  const fy = (L + 16) / 116, X = fi(fy + a / 500) * 0.95047, Y = fi(fy), Z = fi(fy - b / 200) * 1.08883;
  return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, v))))));
}
export const hexOf = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
export const rgbOfHex = (hex) => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
export const hexLab = (hex) => { const n = parseInt(hex.slice(1, 7), 16); return lab8(n >> 16, (n >> 8) & 255, n & 255); };
export const hueOf = (a, b) => { let h = Math.atan2(b, a) * 180 / Math.PI; return h < 0 ? h + 360 : h; };
export const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
export const lchOf = (hex) => { const [L, a, b] = hexLab(hex); return { L, C: Math.hypot(a, b), h: hueOf(a, b), a, b }; };
export const hexOfLab = (L, a, b) => { const v = rgbF(L, a, b); return hexOf(v[0] * 255, v[1] * 255, v[2] * 255); };
export const r1 = (v) => Math.round(v * 10) / 10;
export const q = (s, p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] : NaN);
export const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ================= 保护色（每次从 src/ui/tokens.css 读） =================
export const TOKENS = path.join(ROOT, "src/ui/tokens.css");
export const PROTECTED = { "c-p1": "1P 青", "c-p2": "2P 琥珀", gold: "UI 金", "r-uncommon-2": "罕见金", "r-rare-2": "稀有金", danger: "警示红", "hp-player": "我方血", block: "格挡蓝", energy: "能量黄", buff: "增益绿", debuff: "减益红", "t-attack": "攻击橙", "t-skill": "技能蓝", "t-power": "能力紫", "t-trap": "伏星青绿" };
export const BATTLE_CMAX = 24, SENS_CMAX = 16; // 战斗带 C p95 上限；"敏感色相窗"（0.6·Cp < 24 的保护色 ±15°）内的 C 上限
export function loadProtected(quiet = false) {
  const css = fs.existsSync(TOKENS) ? fs.readFileSync(TOKENS, "utf8") : "";
  const out = [];
  for (const [k, name] of Object.entries(PROTECTED)) {
    const m = css.match(new RegExp(`--${k}:\\s*(#[0-9a-fA-F]{6})`));
    if (!m) { if (!quiet) console.warn(`  [提示] tokens.css 里没找到 --${k}，跳过`); continue; }
    const v = lchOf(m[1]); out.push({ k, name, hex: m[1], L: v.L, C: v.C, h: v.h, sens: 0.6 * v.C < BATTLE_CMAX });
  }
  return out;
}
// 敏感色相窗：保护色冲突阈值 0.6·Cp 低于战斗带饱和上限 24 的那几个（现为 1P 青、伏星青绿、技能蓝、UI 金），±15° 内 C ≤ 16
export const sensWindows = (prot) => prot.filter((p) => p.sens).map((p) => ({ name: p.name, h: p.h }));
export const inSens = (h, wins) => wins.some((w) => hueDist(h, w.h) < 15);

// ================= 色板与折隙参数（tools/bg_palette.json） =================
export const PALETTE_FILE = path.join(HERE, "bg_palette.json");
export function loadPalette() { return JSON.parse(fs.readFileSync(PALETTE_FILE, "utf8")); }
// 幕号解析："2" → 制作人未拍板前按 choice（推荐项）；"3b" 这类色板变体共用第 3 幕的包络
export function resolveAct(act, pal = loadPalette()) {
  const a = String(act).replace(/^act/, "");
  const palKey = pal.choice?.[a] || a;
  const envKey = palKey === "3b" ? "3" : palKey;
  return { input: a, palKey, envKey, num: Number(palKey[0]) };
}

// ================= 布局（坐标唯一来源：src/battle/layout.js；背景专用字段 PLANS.A.bg 缺失时用 bg_palette.json 的兜底） =================
export const LAYOUT_FILE = path.join(ROOT, "src/battle/layout.js");
let layoutCache = null;
export async function loadLayout() {
  if (layoutCache) return layoutCache;
  const L = await import(pathToFileURL(LAYOUT_FILE).href);
  const P = L.PLANS[L.PLAN || "A"], HUD = L.HUD, C = L.CHIBI, B = L.ECLS.B, S = L.ECLS.S, U = L.UNIT || { hpDy: 8, hpH: 14, stDy: 26, stH: 16 };
  const pal = loadPalette();
  const bg = P.bg || pal.layoutBgDefault, bgSource = P.bg ? "layout.js" : "bg_palette.json 兜底（layout.js 尚无 PLANS.A.bg）";
  // 头部区：脚底 − 身高·s 往下一个头径（头顶留 0.1 头径）；宽 1.3 头径
  const headBox = (slot) => { const s = slot.s, d = C.headD * s, top = slot.y - C.figH * s - 0.1 * d; return { x: slot.x - 0.65 * d, y: top, w: 1.3 * d, h: d }; };
  const back = P.pslots.back, front = P.pslots.front;
  const backAnchor = { x: back.x, y: back.y - C.headDy * back.s };
  const prep = { x: backAnchor.x - HUD.prepCard.w / 2, y: backAnchor.y - (HUD.prepCard.gap ?? 4) - HUD.prepCard.h, w: HUD.prepCard.w, h: HUD.prepCard.h };
  const boss = P.boss, bossChest = { x: boss.x, y: boss.y - B.chestDy * boss.s };
  const bossHead = { x: boss.x, y: boss.y - B.headDy * boss.s };
  const intentH = HUD.intent.h, intentGap = HUD.intent.gap ?? 2;
  // UI 部件矩形（门环断口、HUD 小部件底色检查用）
  const unitBars = (foot, hpW) => ({ x: foot.x - hpW / 2, y: foot.y + U.hpDy, w: hpW, h: (U.stDy + U.stH) - U.hpDy + 0 });
  const bossWidgets = [
    { name: "首领意图", x: bossHead.x - HUD.intent.bossW / 2, y: bossHead.y - intentGap - intentH, w: HUD.intent.bossW, h: intentH },
    { name: "首领血条与状态", ...unitBars(boss, B.hpW * boss.s) },
    ...P.limbs.flatMap((l) => { const hd = { x: l.x, y: l.y - S.headDy }; return [
      { name: `${l.id}意图`, x: hd.x - HUD.intent.w / 2, y: hd.y - intentGap - intentH, w: HUD.intent.w, h: intentH },
      { name: `${l.id}血条与状态`, ...unitBars(l, S.hpW) }]; }),
  ];
  const e = HUD.energy;
  const hudWidgets = [
    { name: "能量", x: e.cx - e.r, y: e.cy - e.r, w: 2 * e.r, h: 2 * e.r },
    ...["draw", "reveal", "ready", "endTurn", "exhaust", "discard"].filter((k) => HUD[k]).map((k) => ({ name: k, ...HUD[k] })),
    ...(HUD.switch ? [{ name: "switch", ...HUD.switch }] : []),
  ];
  const hudMask = [{ name: "顶栏", ...HUD.topbar }, { name: "搭档面板", ...HUD.partnerL }]; // 常驻遮挡（A 布局搭档永远在左）
  const hudMaskCond = [{ name: "亮牌条", ...HUD.revealL }]; // 搭档亮牌时才出现
  layoutCache = { L, P, HUD, bg, bgSource, backHead: headBox(back), frontHead: headBox(front), prep, bossChest,
    bossCore: { x: bossChest.x - 120, y: bossChest.y - 115, w: 240, h: 240 }, bossWidgets, hudWidgets, hudMask, hudMaskCond,
    platform: P.platform.poly, fg: P.fg.map((f) => f.poly), horizonY: P.horizonY };
  return layoutCache;
}

// ================= 简易光栅：float RGBA（sRGB 0–1，直通 alpha） =================
export const layer = (w = W, h = H) => ({ w, h, data: new Float32Array(w * h * 4) });
export function fillAll(ly, rgb, a = 1) { for (let i = 0; i < ly.w * ly.h; i++) { const o = i * 4; ly.data[o] = rgb[0]; ly.data[o + 1] = rgb[1]; ly.data[o + 2] = rgb[2]; ly.data[o + 3] = a; } }
// 把颜色 rgb 以覆盖率 cov·alpha 叠到 ly 上（over）
export function blendPx(ly, i, rgb, a) {
  if (a <= 0) return; const o = i * 4, d = ly.data, da = d[o + 3], oa = a + da * (1 - a);
  if (oa <= 0) return;
  for (let c = 0; c < 3; c++) d[o + c] = (rgb[c] * a + d[o + c] * da * (1 - a)) / oa;
  d[o + 3] = oa;
}
// 多边形（2×2 超采样）；shade(x, y) 可返回 [rgb, a] 逐像素着色
const pip = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
export function fillPoly(ly, pts, rgb, a = 1, shade = null, sc = 1) {
  const P = pts.map(([x, y]) => [x * sc, y * sc]);
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(ly.w - 1, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(ly.h - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let cov = 0; for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) if (pip(P, x + dx, y + dy)) cov++;
    if (!cov) continue;
    if (shade) { const [c, sa] = shade(x / sc, y / sc); blendPx(ly, y * ly.w + x, c, sa * cov / 4); } else blendPx(ly, y * ly.w + x, rgb, a * cov / 4);
  }
}
// 折线描边（抗锯齿，按到线段的距离算覆盖率）；alphaAt(x, y) 可逐点调 α（例如星丝出区即隐）
// 先在覆盖率图里取最大（相邻线段重叠处不叠深），再一次性叠色
export function strokePolyline(ly, pts, rgb, a, width = 1.5, alphaAt = null, sc = 1) {
  const hw = width * sc / 2, cov = new Map();
  for (let s = 1; s < pts.length; s++) {
    const [ax, ay] = [pts[s - 1][0] * sc, pts[s - 1][1] * sc], [bx, by] = [pts[s][0] * sc, pts[s][1] * sc];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw - 1)), x1 = Math.min(ly.w - 1, Math.ceil(Math.max(ax, bx) + hw + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - hw - 1)), y1 = Math.min(ly.h - 1, Math.ceil(Math.max(ay, by) + hw + 1));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const c = Math.max(0, Math.min(1, hw + 0.5 - Math.hypot(px - ax - t * dx, py - ay - t * dy)));
      if (!c) continue; const i = y * ly.w + x; if ((cov.get(i) || 0) < c) cov.set(i, c);
    }
  }
  for (const [i, c] of cov) { const x = i % ly.w, y = (i / ly.w) | 0, k = alphaAt ? alphaAt((x + 0.5) / sc, (y + 0.5) / sc) : 1; if (k > 0) blendPx(ly, i, rgb, a * c * k); }
}
export const quadPts = (x0, y0, cx, cy, x1, y1, n = 48) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]; });
export const ellipsePts = (cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 180) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + (a1 - a0) * i / n; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
// 每像素着色（整层或设计坐标矩形内），fn(x, y) → [rgb, a] 或 null
export function shadeAll(ly, fn, sc = 1, rect = null) {
  const [x0, y0, x1, y1] = rect ? [Math.max(0, Math.floor(rect[0] * sc)), Math.max(0, Math.floor(rect[1] * sc)), Math.min(ly.w, Math.ceil(rect[2] * sc)), Math.min(ly.h, Math.ceil(rect[3] * sc))] : [0, 0, ly.w, ly.h];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const r = fn((x + 0.5) / sc, (y + 0.5) / sc); if (r) blendPx(ly, y * ly.w + x, r[0], r[1]); }
}
// 圆点（只扫包围盒）
export const dot = (ly, x, y, r, rgb, a, sc = 1) => shadeAll(ly, (px, py) => { const d = Math.hypot(px - x, py - y); return d < r + 0.6 ? [rgb, a * Math.min(1, r + 0.6 - d)] : null; }, sc, [x - r - 2, y - r - 2, x + r + 2, y + r + 2]);
// float 层 → 8 位 RGBA（png.mjs 用）
export function toImg(ly) { const out = new Uint8Array(ly.w * ly.h * 4); for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, ly.data[i])) * 255); return { w: ly.w, h: ly.h, data: out }; }
export function fromImg(img) { const ly = layer(img.w, img.h); for (let i = 0; i < img.data.length; i++) ly.data[i] = img.data[i] / 255; return ly; }
// 把 src（float 层）按 (x, y, w, h) 缩放叠到 dst（同为 float 层，最近邻 + 2×2 平均）上
export function drawLayer(dst, src, x = 0, y = 0, w = src.w, h = src.h, alpha = 1) {
  const sx = src.w / w, sy = src.h / h;
  for (let Y = Math.max(0, Math.floor(y)); Y < Math.min(dst.h, Math.ceil(y + h)); Y++) for (let X = Math.max(0, Math.floor(x)); X < Math.min(dst.w, Math.ceil(x + w)); X++) {
    const u = Math.min(src.w - 1, Math.max(0, Math.floor((X - x + 0.5) * sx))), v = Math.min(src.h - 1, Math.max(0, Math.floor((Y - y + 0.5) * sy))), o = (v * src.w + u) * 4;
    const a = src.data[o + 3] * alpha; if (a <= 0) continue;
    blendPx(dst, Y * dst.w + X, [src.data[o], src.data[o + 1], src.data[o + 2]], a);
  }
}
export function loadLayer(file) { let img = readPng(file); if (img.w > 2400) img = resize(img, 2400, Math.round(img.h * 2400 / img.w)); return fromImg(img); }

// ================= 运行时静态层（与游戏 L1.5 雾 / 左上光层 / 手牌带压暗 / 首领门同参数） =================
// opts: { act（palKey）, runtime（palette.acts[x].runtime）, pal, bg, boss: "boss"|"boss2"|null, layout }
export function runtimeLayers(dst, { act, pal = loadPalette(), boss = null, layout }) {
  const A = pal.acts[act], R = A.runtime, bg = layout.bg, G = pal.global;
  // L1.5 雾带：平台远沿上下，α ≤ .24
  const fog = rgbOfHex(A.pal["雾"]), fy0 = bg.fogBand.y0, fy1 = bg.fogBand.y1, fm = (fy0 + fy1) / 2;
  for (let y = Math.floor(fy0); y < Math.ceil(fy1); y++) { const a = Math.min(0.24, R.fogAlpha) * (1 - Math.abs(y - fm) / ((fy1 - fy0) / 2)); for (let x = 0; x < dst.w; x++) blendPx(dst, y * dst.w + x, fog, a); }
  // 左上淡金白径向光层：圆心 = 隙口，半径 lightLayer.r（止于 y≈250，不到后排头部区）
  const lc = bg.lightLayer, lrgb = rgbOfHex(G["主光"]);
  for (let y = 0; y < Math.min(dst.h, lc.cy + lc.r + 1); y++) for (let x = 0; x < Math.min(dst.w, lc.cx + lc.r + 1); x++) { const d = Math.hypot(x + 0.5 - lc.cx, y + 0.5 - lc.cy) / lc.r; if (d < 1) blendPx(dst, y * dst.w + x, lrgb, R.lightAlpha * (1 - d) * (1 - d)); }
  // 手牌带下沿深靛压暗（线性，y0 → y1 从 0 到 handDark）
  const drgb = rgbOfHex(G["深空靛影"]), hd = bg.handDark;
  for (let y = Math.floor(hd.y0); y < dst.h; y++) { const a = R.handDark * Math.min(1, (y - hd.y0) / (hd.y1 - hd.y0)); for (let x = 0; x < dst.w; x++) blendPx(dst, y * dst.w + x, drgb, a); }
  if (boss) gateLayer(dst, { pal, layout, phase: boss });
}
// 首领门（代码画在 L0 之上）：门内深靛（统一一个值，L* ≈ 30）+ 白瓷细环，环在 UI 部件处断开；阶段二 = 内部换成烘焙的漩涡（这里用径向渐变示意，环内 L* ≤ 45）
export function gateRing(layout) {
  const g = layout.bg.gateRing, pad = g.gapPad ?? 12, pts = ellipsePts(g.cx, g.cy, g.rx, g.ry, 0, Math.PI * 2, 720);
  const hit = (x, y) => layout.bossWidgets.some((r) => x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad);
  const segs = []; let cur = [];
  for (const p of pts) { if (hit(p[0], p[1])) { if (cur.length > 1) segs.push(cur); cur = []; } else cur.push(p); }
  if (cur.length > 1) segs.push(cur);
  return { segs, gaps: layout.bossWidgets.filter((r) => pts.some((p) => p[0] > r.x - pad && p[0] < r.x + r.w + pad && p[1] > r.y - pad && p[1] < r.y + r.h + pad)).map((r) => r.name) };
}
export function gateLayer(dst, { pal, layout, phase = "boss" }) {
  const g = layout.bg.gateRing, inner = hexLab(pal.global["门内深靛"]);
  for (let y = Math.max(0, Math.floor(g.cy - g.ry - 2)); y < Math.min(dst.h, g.cy + g.ry + 2); y++) for (let x = Math.max(0, Math.floor(g.cx - g.rx - 2)); x < Math.min(dst.w, g.cx + g.rx + 2); x++) {
    const e = Math.hypot((x + 0.5 - g.cx) / g.rx, (y + 0.5 - g.cy) / g.ry); if (e > 1) continue;
    const edge = Math.min(1, (1 - e) * Math.min(g.rx, g.ry) / 6); // 6px 羽化
    let L = inner[0], a = inner[1], b = inner[2];
    if (phase === "boss2") { const t = 1 - e; L = inner[0] + 14 * (1 - t) ** 2 * 1 + 4 * Math.cos(e * 18 + Math.atan2(y - g.cy, x - g.cx) * 3) * (1 - t); a *= 1.2; b *= 1.2; } // 漩涡：中心暗、外缘亮，峰值 ≤ 45
    blendPx(dst, y * dst.w + x, rgbF(L, a, b), edge);
  }
  const ring = gateRing(layout), ringRgb = rgbOfHex(pal.global["门环白瓷线"]);
  for (const s of ring.segs) strokePolyline(dst, s, ringRgb, phase === "boss2" ? 0.5 : 0.3, 1.5);
}

// 合成：L0（任意 16:9）+ 透明层（L1 / L2 / L5，按 1600×900 或给定摆位）+ 运行时静态层 → 1600×900 的 8 位图
export async function composite({ l0, l1 = [], l2 = null, l5 = [], act, boss = null, pal = loadPalette() }) {
  const layout = await loadLayout(), out = layer(W, H);
  const base = typeof l0 === "string" ? loadLayer(l0) : l0; drawLayer(out, base, 0, 0, W, H);
  for (const it of l1) drawLayer(out, typeof it === "string" ? loadLayer(it) : it, 0, 0, W, H);
  if (l2) { const ly = typeof l2 === "string" ? loadLayer(l2) : l2; if (Math.abs(ly.w / ly.h - 16 / 9) < 0.05) drawLayer(out, ly, 0, 0, W, H); else { const p = layout.P.platImg || { x: -50, y: 330, w: 1700 }; drawLayer(out, ly, p.x, p.y, p.w, p.w * ly.h / ly.w); } }
  // L5：16:9 透明图整张叠；21:9 按宽 1600 贴底
  for (const it of l5) { const ly = typeof it === "string" ? loadLayer(it) : it; if (Math.abs(ly.w / ly.h - 16 / 9) < 0.05) drawLayer(out, ly, 0, 0, W, H); else drawLayer(out, ly, 0, H - W * ly.h / ly.w, W, W * ly.h / ly.w); }
  runtimeLayers(out, { act, pal, boss, layout });
  return toImg(out);
}
