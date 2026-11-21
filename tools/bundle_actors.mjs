// 演示页打包（演员系统 v1 §6，A 运行时岗）：生成 file:// 可开的两份经典脚本，都是生成文件，勿手改。
//   ① actors.global.js：esbuild 把 src/actors/index.js 打成 IIFE，全局名 TSActors（不压缩、target es2020）；
//   ② actors_data.js：扫 assets/actors/*/rig.json，把 rig 和它用到的全部 PNG（data: URL；file:// 下 WebGL 不能用 file:// 图片）
//      写成 window.TS_ACTOR_DATA[id] = { rig, tex: { 文件名: dataURL } }。
// 用法：node tools/bundle_actors.mjs [--out <目录>] [--ids gunner,lutia]
//   缺省输出到 D:\workspace\html\doc\twin-spire\art\actors_v1\。只用 node + 项目已有的 esbuild（vite 的依赖），不开浏览器。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = path.resolve(opt("--out") || path.join(ROOT, "..", "doc", "twin-spire", "art", "actors_v1"));
const only = (opt("--ids") || "").split(",").filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });

// ① 运行时
const res = await build({
  entryPoints: [path.join(ROOT, "src", "actors", "index.js")],
  bundle: true, format: "iife", globalName: "TSActors", minify: false, target: "es2020", write: false,
  legalComments: "none", logLevel: "warning", charset: "utf8",
});
const head = "// 由 tools/bundle_actors.mjs 从 src/actors/index.js 生成（esbuild IIFE，全局 TSActors），勿手改；改源码后重新运行：\n// node tools/bundle_actors.mjs\n";
const js = head + res.outputFiles[0].text;
fs.writeFileSync(path.join(OUT, "actors.global.js"), js);
console.log(`actors.global.js  ${(js.length / 1024).toFixed(1)} KB`);

// ② 资产
const DIR = path.join(ROOT, "assets", "actors");
const ids = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((d) => fs.existsSync(path.join(DIR, d, "rig.json")) && (!only.length || only.includes(d))) : [];
let data = "// 由 tools/bundle_actors.mjs 从 assets/actors/*/ 生成（rig.json + PNG 的 data: URL），勿手改；资产变了重新运行：\n// node tools/bundle_actors.mjs\n";
data += "window.TS_ACTOR_DATA = window.TS_ACTOR_DATA || {};\n";
let bytes = 0;
for (const id of ids) {
  const rig = JSON.parse(fs.readFileSync(path.join(DIR, id, "rig.json"), "utf8"));
  const files = rig.parts.map((p) => p.name + ".png");
  for (const k in (rig.faces && rig.faces.items) || {}) { const f = rig.faces.items[k].file; if (f && !files.includes(f)) files.push(f); }
  const tex = {};
  const miss = [];
  for (const f of files) {
    const p = path.join(DIR, id, f);
    if (!fs.existsSync(p)) { miss.push(f); continue; }
    const b = fs.readFileSync(p);
    bytes += b.length;
    tex[f] = "data:image/png;base64," + b.toString("base64");
  }
  data += `window.TS_ACTOR_DATA[${JSON.stringify(id)}] = ${JSON.stringify({ rig, tex })};\n`;
  console.log(`  ${id}: ${Object.keys(tex).length} 张图${miss.length ? "，缺 " + miss.join(" ") : ""}`);
}
fs.writeFileSync(path.join(OUT, "actors_data.js"), data);
console.log(`actors_data.js  ${ids.length} 个演员，PNG 合计 ${(bytes / 1024).toFixed(0)} KB → ${(data.length / 1024).toFixed(0)} KB`);
console.log("输出：" + OUT);
