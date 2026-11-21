// 骨骼小人部件导出：按 layout.json 把每个部件裁好、缩到"原图坐标 × SCALE"，写进演示页的 parts/ 目录。
// 裙子拆两层：skirt_back = 白色裙摆下缘以下的藏青里衬（画在腿后面），skirt_front = 其余（画在腿前面）。
// 原图里腿是从白裙摆下面伸出来、压在藏青里衬上的，单层裙子做不出这个前后关系。
// 用法：node tools/rig_parts.mjs <图层目录> <输出 parts 目录> [SCALE=0.5] [--id 角色id]
// 输出：<name>.png + manifest.json（每个部件在原图坐标里的 x, y, w, h，与 layout.json 一致；图片像素 = w×h×SCALE）+ rig.js
// manifest.json 是角色绑定的唯一来源，多个工具共写（字段归属见 tools/rig_manifest.mjs 的 NOTE）：本工具只改 scale、ref
// 和每个部件的 name / x / y / w / h / z；部件上手写的 bone / alpha / mesh 等字段、以及 faces / bones 等其余顶层字段原样保留。
import fs from "node:fs";
import path from "node:path";
import { readPng, writePng, resize } from "./png.mjs";
import { readManifest, writeManifest, writeRigJs } from "./rig_manifest.mjs";

const argv = process.argv.slice(2), idAt = argv.indexOf("--id"), ID = idAt >= 0 ? argv[idAt + 1] : null;
const [dir, out, S = "0.5"] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--id");
const SCALE = +S;
fs.mkdirSync(out, { recursive: true });
const lay = JSON.parse(fs.readFileSync(path.join(dir, "layout.json"), "utf8"));
const raw = (f) => (fs.existsSync(path.join(dir, "_raw", f)) ? path.join(dir, "_raw", f) : path.join(dir, f));
const crop = (img, b) => { const o = new Uint8Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(img.data.subarray(((b.y + y) * img.w + b.x) * 4, ((b.y + y) * img.w + b.x + b.w) * 4), y * b.w * 4); return { w: b.w, h: b.h, data: o }; };
const rg = (img, nw, nh) => { while (img.w > nw * 2 && img.h > nh * 2) img = resize(img, Math.ceil(img.w / 2), Math.ceil(img.h / 2)); return resize(img, Math.max(1, nw), Math.max(1, nh)); };

function splitSkirt(p) {
  const { w, h, data } = p, hem = new Int32Array(w).fill(-1);
  const lum = (i) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) {
    const i = (y * w + x) * 4; if (data[i + 3] < 128) continue;
    const L = lum(i), white = L > 165 && data[i + 2] - data[i] < 40, gold = data[i] - data[i + 2] > 30 && L > 110;
    if (white || gold) { hem[x] = y; break; }
  }
  // 下缘线取 ±10px 窗口最大值（白裙摆的下包络），两层分界不出锯齿
  const hs = Int32Array.from(hem, (_, x) => { let m = -1; for (let k = -10; k <= 10; k++) if (hem[x + k] !== undefined) m = Math.max(m, hem[x + k]); return m; });
  const back = { w, h, data: new Uint8Array(data.length) }, front = { w, h, data: new Uint8Array(data) };
  let nb = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (y <= hs[x] + 1) continue;
    const i = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) { back.data[i + c] = data[i + c]; front.data[i + c] = 0; }
    if (data[i + 3]) nb++;
  }
  return { back, front, nb };
}

const manifest = [];
for (const L of lay.parts) {
  const p = rg(crop(readPng(raw(L.raw)), L.srcBox), Math.round(L.w * SCALE), Math.round(L.h * SCALE));
  const rec = { name: L.name, x: L.x, y: L.y, w: L.w, h: L.h, z: L.z };
  if (L.name === "skirt") {
    const { back, front, nb } = splitSkirt(p);
    writePng(path.join(out, "skirt_back.png"), back);
    writePng(path.join(out, "skirt_front.png"), front);
    manifest.push({ ...rec, name: "skirt_back", z: 35 }, { ...rec, name: "skirt_front" });
    console.log(`skirt → skirt_back（${nb} px）+ skirt_front`);
  } else {
    writePng(path.join(out, L.name + ".png"), p);
    manifest.push(rec);
  }
}
manifest.sort((a, b) => a.z - b.z);
// 合并进已有的 manifest：只替换本工具负责的字段（以前整份重写，faces 和手写字段会被冲掉，见 美术风格/坑.md G1）
const man = readManifest(out) || {};
const prev = new Map((man.parts || []).map((p) => [p.name, p]));
const gone = [...prev.keys()].filter((n) => !manifest.some((m) => m.name === n));
if (gone.length) console.warn(`⚠ 这次没导出、已从 manifest 去掉的部件：${gone.join("、")}（原记录：${gone.map((n) => JSON.stringify(prev.get(n))).join("；")}）`);
const fresh = manifest.filter((m) => !prev.has(m.name)).map((m) => m.name);
if (fresh.length) console.warn(`⚠ 新部件 ${fresh.join("、")} 还没有 bone / alpha 等手写字段：补上后运行 node tools/rig_manifest.mjs ${out}`);
man.scale = SCALE; man.ref = lay.ref;
if (ID) man.id = ID;
man.parts = manifest.map((m) => ({ ...(prev.get(m.name) || {}), ...m }));
writeManifest(out, man);
writeRigJs(out, man);
console.log(manifest.map((m) => `${m.name}:${m.x},${m.y},${m.w},${m.h},z${m.z}`).join("\n"));
