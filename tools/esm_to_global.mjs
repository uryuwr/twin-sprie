// 把"不 import 别的文件、末尾一句 export { … }"的 ES 模块转成经典脚本：整段包进 IIFE，导出挂到 globalThis[全局名]。
// 为什么要：file:// 双击打开的演示页不能 import ES 模块（Chrome / Firefox 对 file:// 的模块脚本按跨域拦掉），
//   演示页改用生成的经典脚本 <script src="xxx.global.js">；游戏工程（Vite）照常 import 原模块。两份内容一致，只改原模块。
// 用法：node tools/esm_to_global.mjs <模块.js> <输出.js> <全局名>
//   例：node tools/esm_to_global.mjs "../doc/twin-spire/art/骨骼试水_v1/mesh_rig.js" "../doc/twin-spire/art/骨骼试水_v1/mesh_rig.global.js" MeshRig
import fs from "node:fs";
import path from "node:path";

const [src, out, name] = process.argv.slice(2);
if (!src || !out || !/^[A-Za-z_$][\w$]*$/.test(name || "")) {
  console.log("用法：node tools/esm_to_global.mjs <模块.js> <输出.js> <全局名>");
  process.exit(1);
}
const code = fs.readFileSync(src, "utf8");
if (/^\s*import[\s{*]/m.test(code)) throw new Error("模块里有 import：本工具只处理独立模块");
const m = code.match(/\nexport\s*\{([^}]*)\}\s*;?\s*$/);
if (!m) throw new Error("模块末尾没有 `export { … };`：请把导出集中写在文件最后一句");
const body = code.slice(0, m.index);
if (/^\s*export\s/m.test(body)) throw new Error("除了末尾那句，模块里还有别的 export");
const names = m[1].split(",").map((s) => s.trim()).filter(Boolean);
for (const n of names) if (!/^[A-Za-z_$][\w$]*$/.test(n)) throw new Error("不支持的导出写法：" + n + "（只支持 export { a, b }）");
const header = `// 由 tools/esm_to_global.mjs 从 ${path.basename(src)} 生成，勿手改；改原模块后重新运行：\n// node tools/esm_to_global.mjs <${path.basename(src)}> <${path.basename(out)}> ${name}\n`;
fs.writeFileSync(out, `${header}(function () {\n'use strict';\n${body}\nglobalThis.${name} = Object.freeze({ ${names.join(", ")} });\n})();\n`);
console.log(`${out} ← ${src}：导出 ${names.join(", ")} → globalThis.${name}`);
