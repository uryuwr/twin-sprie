// 敌人变体 · 离线区域遮罩（技术美术 · 敌人变体 v1，2026-11-21）
// 用法（工程根目录）：node tools/variant_masks.mjs [id…]   缺省 = 全部"生图敌人"（stalker crystal spore rock hawk）
//   对 assets/actors/<id>/body.png 跑 src/actors/variant/mask.js 的 regionMask（规则在 src/actors/variant/specs.js），写：
//   ① assets/actors/<id>/mask_body.png（遮罩，纹理的一半分辨率；RGBA = 主色 / 次色 / 晶体发光 / 眼睛 的权重）
//   ② src/actors/variant/mask_meta.js（生成文件，勿手改：每个演员各区域的 YIQ 均值、色相角、色度、覆盖率 + 遮罩覆盖率）
//   ③ work/shots/variant_mask_<id>.png（自检：原图 | 区域着色，看完即可）
// 纯 node、单进程、< 3 秒，不开浏览器。程序演员（水母 / 维护机 / 第二幕代码画敌人）不在这里：它们的纹理在加载时现画，遮罩在加载时现算（同一个函数）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPng, writePng } from "./png.mjs";
import { regionMask, maskCoverage } from "../src/actors/variant/mask.js";
import { specOf } from "../src/actors/variant/specs.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_IDS = ["stalker", "crystal", "spore", "rock", "hawk", "lampAcolyte", "stepLizard", "wardenPuppet", "frostHarpooner", "abyssEel", "lampAngler", "spikeCrab"];   // 第二幕三种 + 第三幕四种生图普通敌人（第二 / 第三幕技术美术 2026-11-21 / 22）
const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const list = ids.length ? ids : DEFAULT_IDS;
const META_FILE = path.join(ROOT, "src", "actors", "variant", "mask_meta.js");

// 已有的 meta（只传了部分 id 时保留其余）
let meta = {};
if (fs.existsSync(META_FILE)) {
  const m = /export const MASK_META = (\{[\s\S]*\});/.exec(fs.readFileSync(META_FILE, "utf8"));
  if (m) meta = JSON.parse(m[1]);
}
const COL = [[235, 70, 60], [70, 200, 90], [70, 120, 245], [250, 220, 40]];
for (const id of list) {
  const dir = path.join(ROOT, "assets", "actors", id);
  const src = path.join(dir, "body.png");
  if (!fs.existsSync(src)) { console.log(`跳过 ${id}：没有 body.png`); continue; }
  const im = readPng(src);
  const spec = specOf(id).mask;
  const m = regionMask(im.data, im.w, im.h, spec);
  writePng(path.join(dir, "mask_body.png"), { w: m.w, h: m.h, data: m.data });
  const cov = maskCoverage(m, im.data, im.w, im.h);
  meta[id] = { w: m.w, h: m.h, cov: +cov.toFixed(4), stats: m.stats };
  // 自检图：左原图（缩到遮罩尺寸），右区域着色
  const W = m.w * 2, H = m.h, out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < m.w; x++) {
    const sx = Math.min(im.w - 1, Math.floor((x / m.w) * im.w)), sy = Math.min(im.h - 1, Math.floor((y / m.h) * im.h)), s = (sy * im.w + sx) * 4;
    const a = im.data[s + 3] / 255, bg = ((x >> 3) + (y >> 3)) & 1 ? 60 : 80;
    const o = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = im.data[s + c] * a + bg * (1 - a);
    out[o + 3] = 255;
    const p = (y * m.w + x) * 4, o2 = (y * W + m.w + x) * 4;
    let r = 0, g = 0, b = 0;
    for (let k = 0; k < 4; k++) { const w = m.data[p + k] / 255; r += COL[k][0] * w; g += COL[k][1] * w; b += COL[k][2] * w; }
    const ww = (m.data[p] + m.data[p + 1] + m.data[p + 2] + m.data[p + 3]) / 255;
    out[o2] = Math.min(255, r + bg * (1 - Math.min(1, ww)) * a * 0.4 + 20 * (1 - a)); out[o2 + 1] = Math.min(255, g + 20 * (1 - a)); out[o2 + 2] = Math.min(255, b + 20 * (1 - a)); out[o2 + 3] = 255;
  }
  fs.mkdirSync(path.join(ROOT, "work", "shots"), { recursive: true });
  writePng(path.join(ROOT, "work", "shots", `variant_mask_${id}.png`), { w: W, h: H, data: out });
  const cl = m.clusters.map((c) => `${c.region}(L${c.L} C${c.C} h${c.h} ${(c.cov * 100).toFixed(0)}%)`).join(" ");
  console.log(`${id}: 遮罩 ${m.w}×${m.h}  覆盖率 ${(cov * 100).toFixed(1)}%  区域占比 ` + ["main", "second", "accent", "eye"].map((k) => `${k} ${(m.stats[k].cov * 100).toFixed(1)}%`).join(" "));
  console.log(`    簇：${cl}`);
}
const head = "/* 生成文件，勿手改：node tools/variant_masks.mjs（来源 assets/actors/<id>/body.png + src/actors/variant/specs.js 的 mask 规则）。\n" +
  " * 每个生图敌人的区域统计：y / i / q = 区域 YIQ 均值，ang = 色相角（atan2(q, i)），chroma = |iq| / y，cov = 区域占不透明像素的比例；cov（外层）= 遮罩覆盖率。 */\n";
fs.writeFileSync(META_FILE, head + "export const MASK_META = " + JSON.stringify(meta, null, 1) + ";\n");
console.log("写入 " + path.relative(ROOT, META_FILE));
