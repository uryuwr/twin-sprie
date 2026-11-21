// Q 版同身高对照：node tools/sd_trio_sheet.mjs <config.json> <out.png>
// config: { figs:[{file,name,crown,chin,sole,notes:[..],ok}], alts:[同上] }
// 第 1 组彩色、第 2 组灰度（按头顶→鞋底同高 H=600），第 3 组 210px 实际战场尺寸（L*≈62 头胸带底色），第 4 组火枪少女同批备选（H=300）
// 辅助线：白 = 头顶，青 = 下巴实测，绿 = 4.0 / 4.5 头身应有的下巴位置（青线落在两条绿线之间 = 4–4.5 头身）
import fs from "node:fs";
import { readPng, writePng, resize } from "./png.mjs";
const src = fs.readFileSync(new URL("./contact_sheet.mjs", import.meta.url), "utf8");
const G = eval("(" + src.slice(src.indexOf("const G = {") + 10, src.indexOf("};", src.indexOf("const G = {")) + 1) + ")");
const [cfgFile, outFile] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
const shrinkTo = (img, tw, th) => { while (img.w / 2 >= tw && img.h / 2 >= th) img = resize(img, Math.round(img.w / 2), Math.round(img.h / 2)); return resize(img, tw, th); };
function prep(f) {
  const im = readPng(f.file); let hasA = false;
  for (let i = 3; i < im.data.length; i += 4) if (im.data[i] < 250) { hasA = true; break; }
  let x0 = im.w, y0 = im.h, x1 = 0, y1 = 0;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const i = (y * im.w + x) * 4;
    const on = hasA ? im.data[i + 3] > 40 : Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) < 235;
    if (on) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(im.w - 1, x1 + 4); y1 = Math.min(im.h - 1, y1 + 4);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, c = { w, h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) c.data.set(im.data.subarray(((y0 + y) * im.w + x0) * 4, ((y0 + y) * im.w + x1 + 1) * 4), y * w * 4);
  return { ...f, crop: c, x0, y0, hasA };
}
const figs = cfg.figs.map(prep), alts = (cfg.alts || []).map(prep);
// 版面
const PAD = 24, GAP = 36, LBL = 130;
const scaled = (f, H) => { const s = H / (f.sole - f.crown); return { s, w: Math.round(f.crop.w * s), h: Math.round(f.crop.h * s), top: Math.round((f.y0 - f.crown) * s) }; };
const rowW = (list, H) => list.reduce((a, f) => a + Math.max(scaled(f, H).w, 380) + GAP, PAD * 2 - GAP);
const H1 = 600, H3 = 210, H4 = 300;
const over1 = Math.max(...figs.map((f) => -scaled(f, H1).top), 0), over4 = Math.max(...alts.map((f) => -scaled(f, H4).top), 0);
const W = Math.max(rowW(figs, H1), alts.length ? rowW(alts, H4) : 0);
const TITLE = 40, HD = 30, R1 = HD + over1 + H1 + 30 + LBL, R3 = HD + H3 + 60 + LBL, R4 = alts.length ? HD + 40 + over4 + H4 + 30 + LBL : 0;
const HH = PAD + TITLE + R1 * 2 + 40 + R3 + R4 + PAD;
const out = { w: W, h: HH, data: new Uint8Array(W * HH * 4) };
const put = (x, y, r, g, b, a = 255) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= HH) return; const o = (y * W + x) * 4, k = a / 255;
  out.data[o] = out.data[o] * (1 - k) + r * k; out.data[o + 1] = out.data[o + 1] * (1 - k) + g * k; out.data[o + 2] = out.data[o + 2] * (1 - k) + b * k; out.data[o + 3] = 255; };
for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) put(x, y, 34, 34, 40);
const text = (s, x, y, sc, col) => { for (const ch of s.toUpperCase()) { const g = (G[ch] || G[" "]).split(","); for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === "1") for (let dy = 0; dy < sc; dy++) for (let dx = 0; dx < sc; dx++) put(x + c * sc + dx, y + r * sc + dy, ...col); x += 6 * sc; } };
const hline = (x0, x1, y, col, dash = 0) => { for (let x = x0; x < x1; x++) if (!dash || (x % (dash * 2)) < dash) put(x, y, ...col); };
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const enc = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
function drawFig(f, H, ox, baseY, mode, cellW, bg) {
  const m = scaled(f, H), im = shrinkTo(f.crop, m.w, m.h), oy = baseY - H + m.top, cx = ox + ((cellW - m.w) >> 1);
  if (bg === "checker") for (let y = baseY - H - Math.max(-m.top, 0) - 12; y < baseY + 16; y++) for (let x = ox; x < ox + cellW; x++) { const v = ((x >> 4) + (y >> 4)) & 1 ? 150 : 118; put(x, y, v, v, v); }
  if (bg === "band") for (let y = baseY - H - 30; y < baseY + 12; y++) for (let x = ox; x < ox + cellW; x++) put(x, y, 142, 148, 168); // L*≈61 冷灰蓝（头胸带 58–72）
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const j = (y * m.w + x) * 4; let r = im.data[j], g = im.data[j + 1], b = im.data[j + 2];
    if (mode === "gray") { const Y = enc(0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)); r = g = b = Y; }
    put(cx + x, oy + y, r, g, b, im.data[j + 3]); }
  if (mode !== "plain") { const top = baseY - H, ch = Math.round(top + (f.chin - f.crown) * m.s);
    hline(ox, ox + cellW, top, [255, 255, 255], 6); hline(ox, ox + cellW, baseY, [255, 255, 255], 6);
    hline(ox, ox + cellW, Math.round(top + H / 4), [60, 230, 90]); hline(ox, ox + cellW, Math.round(top + H / 4.5), [60, 230, 90]);
    hline(ox, ox + cellW, ch, [0, 230, 255]); hline(ox, ox + cellW, ch + 1, [0, 230, 255]); }
}
function label(f, x, y, sc = 2) {
  const r = (f.sole - f.crown) / (f.chin - f.crown);
  text(f.name, x, y, sc, [235, 235, 235]);
  text(`${r.toFixed(2)} HEADS ${f.ok ? "OK" : "FAIL"}`, x, y + 20, sc, f.ok ? [140, 220, 140] : [240, 120, 90]);
  (f.notes || []).slice(0, 3).forEach((ln, k) => text(ln, x, y + 40 + k * 18, sc, f.ok && !/!/.test(ln) ? [170, 210, 170] : [240, 170, 90]));
}
let Y = PAD;
text("Q SD TRIO 2026-11-20  SAME HEIGHT (CROWN TO SOLE)", PAD, Y, 3, [235, 235, 235]);
text("WHITE CROWN/SOLE  CYAN CHIN  GREEN 4.0/4.5 HEAD", PAD + 940, Y + 4, 2, [150, 220, 150]); Y += TITLE;
for (const mode of ["color", "gray"]) {
  let x = PAD; const base = Y + HD + over1 + H1 + 10;
  text(mode === "color" ? "1 COLOR" : "2 GRAYSCALE", PAD, Y, 2, [200, 200, 200]);
  for (const f of figs) { const cw = Math.max(scaled(f, H1).w, 380); drawFig(f, H1, x, base, mode, cw, "checker"); label(f, x, base + 22); x += cw + GAP; }
  Y += R1;
}
Y += 10; text("3 ACTUAL BATTLE SIZE 210PX (BG L 61)", PAD, Y, 2, [200, 200, 200]);
{ let x = PAD; const base = Y + HD + 40 + H3; for (const f of figs) { const cw = Math.max(scaled(f, H3).w + 40, 380); drawFig(f, H3, x, base, "plain", cw, "band"); label(f, x, base + 20); x += cw + GAP; } Y += R3 + 30; }
if (alts.length) { text("4 GUNNER SAME BATCH ALTERNATIVES (H 300)", PAD, Y, 2, [200, 200, 200]);
  let x = PAD; const base = Y + HD + 40 + over4 + H4; for (const f of alts) { const cw = Math.max(scaled(f, H4).w, 380); drawFig(f, H4, x, base, "color", cw, "checker"); label(f, x, base + 22); x += cw + GAP; } }
writePng(outFile, out); console.log("wrote", outFile, W + "x" + HH);
