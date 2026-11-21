// 骨骼小人 manifest.json 的读写、校验与 rig.js 生成（rig_parts.mjs / align_face.mjs / 手改之后共用）。
// manifest.json = 角色绑定的唯一来源（部件框、挂哪根骨骼、不透明度、网格参数、骨骼表、表情）；字段归属见 NOTE。
// rig.js = manifest 的经典脚本版（file:// 页面读不了 json）：按角色登记，同一页放几个角色互不覆盖：
//   window.RIG = window.RIG || {}; window.RIG["<id>"] = { …manifest… };
// 用法（手改 manifest 之后）：node tools/rig_manifest.mjs <parts目录>    → 校验 + 重新生成 <parts目录>/rig.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const NOTE =
  "角色绑定的唯一来源。字段归属：scale / ref / parts[].name,x,y,w,h,z ← tools/rig_parts.mjs（重新导出时只改这些，其余字段原样保留）；" +
  "faces.items.<表情> ← tools/align_face.mjs（对齐入库时写 file / part / align，--init 建占位）；" +
  "其余手写：id、anchor（脚底锚点 foot、头顶 y）、blade（剑的护手 → 剑尖）、bones（[name, parent, 关节 x, y, 末端 tx, ty]，" +
  "可选 spring = [刚度, 阻尼, 平移惯性增益, 角度上限]、contact = 鞋底接触点）、parts[].bone / alpha / afterimage / mesh" +
  "（{ cols, rows, chain: 骨骼名链, band, spread, limb }）、faces.part / blink / regions。坐标一律是原图（ref）像素。" +
  "手改后运行 node tools/rig_manifest.mjs <parts目录> 校验并重新生成 rig.js（rig_parts / align_face 会自动重新生成）。" +
  "表情什么时候换由动作数据的 face 轨道决定（演示页 ACTS），不写在这里。";

const ORDER = ["_说明", "id", "scale", "ref", "anchor", "blade", "bones", "parts", "faces"];

export function manifestPath(dir) { return path.join(dir, "manifest.json"); }
export function readManifest(dir) {
  const f = manifestPath(dir);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

// 写回：已知字段按固定顺序，其余顶层字段（以后新加的）原样排在后面；bones / parts 每项一行，方便 diff
export function writeManifest(dir, man) {
  man._说明 = NOTE;
  const keys = [...ORDER.filter((k) => k in man), ...Object.keys(man).filter((k) => !ORDER.includes(k))];
  const body = keys.map((k) => ` ${JSON.stringify(k)}: ${pretty(man[k], " ", k === "bones" || k === "parts" ? 0 : 100)}`);
  fs.writeFileSync(manifestPath(dir), "{\n" + body.join(",\n") + "\n}\n");
}
// 短的数组 / 对象写一行，长的逐项展开；bones / parts（max = 0）每项一行
function pretty(v, ind, max) {
  const one = JSON.stringify(v);
  if (v === null || typeof v !== "object" || one.length <= max) return one;
  const i2 = ind + " ", sub = max === 0 ? 1e9 : max;
  if (Array.isArray(v)) return "[\n" + v.map((e) => i2 + (e === undefined ? "null" : pretty(e, i2, sub))).join(",\n") + "\n" + ind + "]";
  return "{\n" + Object.entries(v).filter(([, e]) => e !== undefined && typeof e !== "function").map(([k, e]) => i2 + JSON.stringify(k) + ": " + pretty(e, i2, sub)).join(",\n") + "\n" + ind + "}";
}

/** 校验引用关系，返回问题列表（空 = 通过）。 */
export function validate(man) {
  const bad = [];
  if (!man.id || !/^[a-z][a-z0-9_]*$/i.test(man.id)) bad.push("缺 id（角色 id，字母开头，例如 lutia）");
  const bones = man.bones || [], names = new Map();
  bones.forEach((b, i) => {
    if (names.has(b.name)) bad.push(`骨骼名重复：${b.name}`);
    if (b.parent !== null && b.parent !== undefined && !(names.has(b.parent))) bad.push(`骨骼 ${b.name} 的父骨骼 ${b.parent} 不存在或排在它后面`);
    names.set(b.name, i);
  });
  for (const p of man.parts || []) {
    if (!p.bone) bad.push(`部件 ${p.name} 没有 bone`);
    else if (!names.has(p.bone)) bad.push(`部件 ${p.name} 挂的骨骼 ${p.bone} 不存在`);
    if (p.mesh) for (const c of p.mesh.chain || []) if (!names.has(c)) bad.push(`部件 ${p.name} 的网格骨骼链里 ${c} 不存在`);
  }
  const f = man.faces;
  if (f) {
    const partNames = new Set((man.parts || []).map((p) => p.name));
    if (f.part && !partNames.has(f.part)) bad.push(`faces.part = ${f.part} 不是部件名`);
    for (const [k, it] of Object.entries(f.items || {})) {
      if (!it.file) bad.push(`faces.items.${k} 缺 file`);
      if (it.part && !partNames.has(it.part)) bad.push(`faces.items.${k}.part = ${it.part} 不是部件名`);
    }
    for (const fr of (f.blink && f.blink.frames) || []) if (!(f.items || {})[fr[0]]) bad.push(`faces.blink.frames 引用了不存在的表情 ${fr[0]}`);
  }
  return bad;
}

export function writeRigJs(dir, man) {
  const bad = validate(man);
  if (bad.length) { console.warn("⚠ manifest 校验不通过：\n  " + bad.join("\n  ")); if (!man.id) return null; }
  const out = path.join(dir, "rig.js");
  fs.writeFileSync(out,
    `// 由 tools/rig_manifest.mjs 从 manifest.json 生成，勿手改（file:// 页面读不到 json，用这个经典脚本；按角色 id 登记，多角色同页不互相覆盖）\n` +
    `window.RIG = window.RIG || {};\nwindow.RIG[${JSON.stringify(man.id)}] = ${JSON.stringify(man)};\n`);
  console.log("→", out, bad.length ? `（${bad.length} 个问题）` : "（校验通过）");
  return out;
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.log("用法：node tools/rig_manifest.mjs <parts目录>   （校验 manifest.json 并重新生成 rig.js）"); process.exit(1); }
  const man = readManifest(dir);
  if (!man) { console.error("没有 " + manifestPath(dir)); process.exit(2); }
  const bad = validate(man);
  writeRigJs(dir, man);
  process.exit(bad.length ? 1 : 0);
}
