// 把若干 PNG 写成一个经典脚本，按角色 id 登记：window[全局名][角色id] = { 文件名（不含扩展名）: 'data:image/png;base64,…' }
// 为什么要：file:// 双击打开的页面里，WebGL 不能拿 file:// 图片当纹理（texImage2D 抛 SecurityError，图片算跨域）；
//   data: URL 的图片不受限。只给要进 WebGL 的少数部件用（Canvas2D 画 file:// 图片没问题）。
// 按角色登记（window.RIG_TEX = window.RIG_TEX || {}），同一页放几个角色（角色对比页）互不覆盖。
// 用法：node tools/datauri_js.mjs <输出.js> <全局名> <角色id> <png...>
//   例：node tools/datauri_js.mjs <parts>/mesh_tex.js RIG_TEX lutia <parts>/leg_l.png <parts>/leg_r.png
// PNG 换了要重新运行：work/rig_mesh/_smoke_vm.mjs 会逐字节比对 data: URL 与 parts/*.png，过期就报错。
import fs from "node:fs";
import path from "node:path";

const [out, name, id, ...files] = process.argv.slice(2);
const ident = /^[A-Za-z_$][\w$]*$/;
if (!out || !ident.test(name || "") || !/^[a-z][a-z0-9_]*$/i.test(id || "") || !files.length) {
  console.log("用法：node tools/datauri_js.mjs <输出.js> <全局名> <角色id> <png...>");
  process.exit(1);
}
const lines = [];
let total = 0;
for (const f of files) {
  const b = fs.readFileSync(f);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(f + " 不是 PNG");
  const key = path.basename(f).replace(/\.png$/i, "");
  lines.push(`  ${JSON.stringify(key)}: 'data:image/png;base64,${b.toString("base64")}', // ${b.length} 字节`);
  total += b.length;
}
fs.writeFileSync(out, `// 由 tools/datauri_js.mjs 生成，勿手改（角色 ${id}；源：${files.map((f) => path.basename(f)).join("、")}）\n` +
  `window.${name} = window.${name} || {};\nwindow.${name}[${JSON.stringify(id)}] = {\n${lines.join("\n")}\n};\n`);
console.log(`${out}：${id} ${files.length} 张，${(total / 1024).toFixed(1)} KB → base64 约 ${((total * 4) / 3 / 1024).toFixed(1)} KB`);
