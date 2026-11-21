// 敌人"单张图 + 网格变形"档的入库与自检工具（演员系统 v1，D 岗）。规格：D:\workspace\html\doc\twin-spire\dev\演员系统_v1.md §2–§3。
//
// 1) 入库：单图 → 裁 α 包围盒 + 边 → 按体型预缩 → body.png + rig.json 骨架
//    node tools/actor_enemy.mjs build <源图.png> --id <id> --cls S|M|L|B [--name 中文名] [--out assets/actors/<id>]
//                                   [--foot x,y] [--top y] [--k 1] [--pad 8] [--range melee|ranged] [--scale 0.57]
//    rig.json 的字段归属：本工具每次重算 v / id / kind / cls / ref / refSize / scale / motion / parts[0] 的 x,y,w,h
//    （mesh 的 cols / rows 缺了才按体型补）；其余（fit、bones、anchors、faces、shadow、range、actions、faceDrawn、name）
//    只在 rig.json 还没有时按启发式写一份建议值，之后一律手写、重跑不覆盖（同 rig_parts.mjs 的口径，坑 G1）。
//    --foot / --top / --k 显式给了就覆盖 fit。scale = TEX_TARGET[cls].texH / (fit.foot.y − fit.top)，取两位小数。
//
// 2) 自检（纯 node，不开浏览器）：字段校验 + 部件尺寸 + 纹理上限 + 每个动作逐帧蒙皮（三角形翻面 / 最小面积比 / 脚底漂移 / 包围盒）
//    node tools/actor_enemy.mjs check <演员目录>... [--sheet <out.png>] [--zoom 1] [--weights <out.png>] [--fps 60]
//    --sheet：CPU 软光栅把每个动作按 8 个时刻画成一排（设计坐标 × --zoom，缺省 1；脚底线为白线、命中帧格子红框），给测试岗 / 制作人看；
//    --weights：自动权重图（红 = body、绿 = front、蓝 = back，叠在原图灰度上）。退出码：有错误 = 1。
//    分离肢体档（多部件、骨骼名自定，如 ise 与第二幕首领程序演员；技术美术 2026-11-21 加）：rig 有多个部件时自动走多部件校验与软光栅
//    （每个部件一张 PNG、挂自己的骨骼，刚体 1×1 格；带 mesh.auto 的部件按非 root 骨骼线段自动权重），--weights 对它不出图。
//    显式权重部件（mesh.weights，程序生成的连续网格，苍翼 / 孢冠 2026-11-21）同样走这里；rig 写了 idle.p.modes 时另按姿态到位（modeK 1）再走一遍待机与攻击 / 受击。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readPng, writePng, resize, alphaBox } from "./png.mjs";
import { TEX_TARGET, TEX_LIMIT, REQUIRED_ACTIONS, REQUIRED_ANCHORS, ANCHOR, BEAST_BONES, RIG_VERSION } from "../src/actors/contracts.js";
import { decodeWeights } from "../src/actors/rig.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
const FIGH = { S: 120, M: 200, L: 280, B: 450 };            // = src/battle/layout.js ECLS[cls].figH（工具不 import battle，数值抄在这里，改了要同步）
const NOTE = "敌人单图档（tools/actor_enemy.mjs build 生成骨架）。重跑 build 只改 v / id / kind / cls / ref / refSize / scale / motion / parts[0].x,y,w,h；" +
  "其余字段手写：fit（脚底锚点 + 头顶 y + k 体型微调）、bones（root 不进权重；body / front / back 的关节 → 末端线段 = 自动权重）、anchors、shadow、actions（动作模块 beast 解释，见 src/actors/motions/beast.js 文件头）。坐标一律是 ref 像素。";

const crop = (img, b) => { const o = new Uint8Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(img.data.subarray(((b.y + y) * img.w + b.x) * 4, ((b.y + y) * img.w + b.x + b.w) * 4), y * b.w * 4); return { w: b.w, h: b.h, data: o }; };
const rg = (img, nw, nh) => { while (img.w > nw * 2 && img.h > nh * 2) img = resize(img, Math.ceil(img.w / 2), Math.ceil(img.h / 2)); return resize(img, Math.max(1, nw), Math.max(1, nh)); };
const r2 = (v) => Math.round(v * 100) / 100;

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const k = a.slice(2), v = argv[i + 1]; if (v === undefined || v.startsWith("--")) o[k] = true; else { o[k] = v; i++; } }
    else o._.push(a);
  }
  return o;
}

// ───────── 量脚底与头顶 ─────────
/** 着地中点：每列最低的实心像素（α > 128），取离最低点 6% 身高以内的接触簇，x = 最前、最后两簇中心的中点，y = 各簇最低点的均值。 */
export function measureFit(img) {
  const { w, h, data } = img, low = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) if (data[(y * w + x) * 4 + 3] > 128) { low[x] = y; break; }
  let top = -1;
  for (let y = 0; y < h && top < 0; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) { top = y; break; }
  const maxY = Math.max(...low), band = Math.max(8, Math.round((maxY - top) * 0.06)), cl = [];
  for (let x = 0; x < w; x++) {
    if (low[x] < maxY - band) continue;
    const last = cl[cl.length - 1];
    if (last && x <= last[1] + 6) { last[1] = x; last[2] = Math.max(last[2], low[x]); } else cl.push([x, x, low[x]]);
  }
  for (let i = cl.length - 1; i >= 0; i--) if (cl[i][1] - cl[i][0] < 10) cl.splice(i, 1);
  const c0 = cl[0], c1 = cl[cl.length - 1];
  const fx = Math.round(((c0[0] + c0[1]) / 2 + (c1[0] + c1[1]) / 2) / 2), fy = Math.round(cl.reduce((a, c) => a + c[2], 0) / cl.length);
  return { foot: [fx, fy], top, clusters: cl };
}

// ───────── 建议骨骼 / 锚点 / 动作（只在 rig.json 还没有时写）─────────
function suggest(img, fit, faceDrawn) {
  const { w, h, data } = img, H = fit.foot[1] - fit.top;
  let sx = 0, n = 0, x0 = w, x1 = 0;
  for (let y = fit.top; y <= fit.foot[1]; y += 4) for (let x = 0; x < w; x += 4) if (data[(y * w + x) * 4 + 3] > 128) { sx += x; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
  const cx = Math.round(sx / Math.max(1, n)), F = faceDrawn, midY = Math.round(fit.top + H * 0.5);
  const frontX = F < 0 ? x0 : x1, backX = F < 0 ? x1 : x0;
  const bones = [
    { name: "root", parent: null, x: fit.foot[0], y: fit.foot[1], tx: fit.foot[0], ty: fit.foot[1] - Math.round(H * 0.3) },
    { name: "body", parent: "root", x: cx, y: Math.round(fit.foot[1] - H * 0.15), tx: cx, ty: Math.round(fit.top + H * 0.35) },
    { name: "front", parent: "body", x: Math.round(cx + F * (cx - frontX) * -0.45), y: midY, tx: Math.round(frontX - F * 40), ty: midY },
    { name: "back", parent: "body", x: Math.round(cx + (backX - cx) * 0.45), y: midY, tx: Math.round(backX + F * 40), ty: midY },
  ];
  const chest = { bone: "body", x: cx, y: Math.round(fit.top + H * 0.5) };
  return {
    bones,
    anchors: { foot: { bone: "root", x: fit.foot[0], y: fit.foot[1] }, chest, head: { bone: "body", x: cx, y: Math.round(fit.top - H * 0.06) }, hit: { ...chest } },
    shadow: { w: Math.round((x1 - x0) * 0.7), a: 1 },
  };
}

// 通用动作模板（新怪的起点；三只第一幕怪各自在 rig.json 里改过）
const TEMPLATE_ACTIONS = {
  idle: { dur: 2.8, p: { waves: [{ bone: "body", ch: "sy", amp: 0.025, period: 2.8 }, { bone: "body", ch: "sx", amp: -0.01, period: 2.8 }, { bone: "front", ch: "rot", amp: 0.02, period: 2.8, phase: -0.8 }, { bone: "back", ch: "rot", amp: 0.04, period: 2.8, phase: -1.4 }] } },
  attack: { dur: 0.8, hit: 0.36, stop: 0.067, p: { keys: { root: [[0, 0, 0, 0], [0.22, 0, -30, 0, 1.04, 0.94, "io"], [0.36, 0, 120, 0, 0.96, 1.04, "out3"], [0.5, 0, 110, 0, 1.04, 0.96, "out"], [0.8, 0, 0, 0, 1, 1, "io"]], body: [[0, 0], [0.22, -0.08, 0, 0, 1, 1, "io"], [0.36, 0.08, 0, 0, 1, 1, "out3"], [0.8, 0, 0, 0, 1, 1, "io"]] } } },
  hit: { dur: 0.4, p: { heavy: 1.5, blocked: 0.45, keys: { root: [[0, 0, 0, 0], [0.05, 0, -40, 0, 1, 1, "out"], [0.4, 0, 0, 0, 1, 1, "io"]], body: [[0, 0], [0.05, -0.07, 0, 0, 1, 1, "out"], [0.4, 0, 0, 0, 1, 1, "io"]] }, osc: [{ bone: "body", ch: "sx", amp: 0.06, period: 0.24, decay: 9, phase: 1.5708 }, { bone: "body", ch: "sy", amp: -0.08, period: 0.24, decay: 9, phase: 1.5708 }], out: { flash: [[0, 0.75], [0.05, 0.75], [0.12, 0, "in"]] } } },
  cast: { dur: 0.6, hit: 0.3, p: { keys: { root: [[0, 0, 0, 0], [0.25, 0, 0, 0, 0.95, 1.08, "io"], [0.32, 0, 0, 0, 1.06, 0.94, "out"], [0.6, 0, 0, 0, 1, 1, "io"]] } } },
  down: { dur: 0.6, end: "down", p: { out: { air: [[0, 0], [0.6, 60, "io"]], alpha: [[0, 1], [0.6, 0.55, "io"]] } } },
  revive: { dur: 0.5, p: { out: { air: [[0, 60], [0.5, 0, "io"]], alpha: [[0, 0.55], [0.5, 1, "io"]] } } },
  death: { dur: 0.7, end: "dead", p: { keys: { root: [[0, 0, 0, 0], [0.1, 0, 0, 0, 1.06, 0.94, "out"], [0.7, 0, 0, 0, 1.25, 0.2, "in"]] }, out: { flash: [[0, 0.9], [0.12, 0.9], [0.3, 0, "in"]], alpha: [[0, 1], [0.25, 1], [0.7, 0, "in"]] } } },
  move: { dur: 0.4, p: { out: { air: [[0, 0], [0.1, 24, "out"], [0.2, 0, "in"], [0.3, 16, "out"], [0.4, 0, "in"]] } } },
};

// ───────── rig.json 排版：短的写一行，长的展开；bones / parts 每项一行 ─────────
const ORDER = ["_说明", "v", "id", "name", "kind", "cls", "ref", "refSize", "scale", "faceDrawn", "fit", "range", "motion", "bones", "parts", "anchors", "faces", "shadow", "actions"];
function pretty(v, ind, max) {
  const one = JSON.stringify(v);
  if (v === null || typeof v !== "object" || one.length <= max) return one;
  const i2 = ind + "  ", sub = max === 0 ? 1e9 : max;
  if (Array.isArray(v)) return "[\n" + v.map((e) => i2 + pretty(e, i2, sub)).join(",\n") + "\n" + ind + "]";
  return "{\n" + Object.entries(v).filter(([, e]) => e !== undefined).map(([k, e]) => i2 + JSON.stringify(k) + ": " + pretty(e, i2, sub)).join(",\n") + "\n" + ind + "}";
}
export function writeRig(file, rig) {
  rig._说明 = NOTE;
  const keys = [...ORDER.filter((k) => k in rig), ...Object.keys(rig).filter((k) => !ORDER.includes(k))];
  const body = keys.map((k) => `  ${JSON.stringify(k)}: ${pretty(rig[k], "  ", k === "bones" || k === "parts" ? 0 : 110)}`);
  fs.writeFileSync(file, "{\n" + body.join(",\n") + "\n}\n");
}

// ───────── build ─────────
function build(o) {
  const srcFile = o._[1], id = o.id;
  if (!srcFile || !id) throw new Error("用法：node tools/actor_enemy.mjs build <源图.png> --id <id> --cls S|M|L|B [--name 名] [--out 目录] [--foot x,y] [--top y] [--k 1] [--pad 8]");
  const out = path.resolve(o.out || path.join(ROOT, "assets/actors", id)), rigFile = path.join(out, "rig.json");
  fs.mkdirSync(out, { recursive: true });
  const old = fs.existsSync(rigFile) ? JSON.parse(fs.readFileSync(rigFile, "utf8")) : null;
  const src = readPng(srcFile), cls = o.cls || (old && old.cls) || "M";
  if (!TEX_TARGET[cls]) throw new Error("--cls 只能是 S / M / L / B");
  const m = measureFit(src);
  const fit = old && old.fit ? { ...old.fit } : { foot: m.foot, top: m.top, k: 1 };
  if (o.foot) fit.foot = String(o.foot).split(",").map(Number);
  if (o.top) fit.top = +o.top;
  if (o.k) fit.k = +o.k;
  console.log(`实测：脚底 ${m.foot}（接触簇 ${m.clusters.map((c) => `${c[0]}–${c[1]}@${c[2]}`).join(" ")}）头顶 ${m.top}；采用 fit = ${JSON.stringify(fit)}`);
  const pad = +(o.pad ?? 8), ab = alphaBox(src, 8);
  const box = { x: Math.max(0, ab.x - pad), y: Math.max(0, ab.y - pad) };
  box.w = Math.min(src.w, ab.x + ab.w + pad) - box.x; box.h = Math.min(src.h, ab.y + ab.h + pad) - box.y;
  // --scale 显式给定时用它（又宽又矮的怪：按 texH 定的 scale 会让宽度超 1024；配合 fit.k < 1 缩小显示尺寸，纹理随之缩小不损清晰度）
  const T = TEX_TARGET[cls], scale = o.scale ? +o.scale : r2(T.texH / (fit.foot[1] - fit.top));
  const tw = Math.round(box.w * scale), th = Math.round(box.h * scale);
  if (Math.max(tw, th) > TEX_LIMIT.side || tw * th > TEX_LIMIT.totalPx) throw new Error(`纹理 ${tw}×${th} 超上限（边 ≤ ${TEX_LIMIT.side}、总 ≤ ${TEX_LIMIT.totalPx}）`);
  writePng(path.join(out, "body.png"), rg(crop(src, box), tw, th));
  const F = old && old.faceDrawn ? old.faceDrawn : -1, sg = suggest(src, fit, F);
  const op = (old && old.parts && old.parts.find((p) => p.name === "body")) || {};
  const part = { ...op, name: "body", x: box.x, y: box.y, w: box.w, h: box.h, z: op.z ?? 10, bone: "body", mesh: { cols: T.cols, rows: T.rows, ...(op.mesh || {}), auto: true } };
  const rig = {
    ...(old || {}),
    v: RIG_VERSION, id, name: o.name || (old && old.name) || id, kind: "enemy", cls,
    ref: path.basename(srcFile), refSize: [src.w, src.h], scale, faceDrawn: F, fit,
    range: o.range || (old && old.range) || "melee", motion: "beast",
    bones: (old && old.bones) || sg.bones, parts: [part], anchors: (old && old.anchors) || sg.anchors,
    faces: (old && old.faces) || { part: "body", blink: null, items: {} },
    shadow: (old && old.shadow) || sg.shadow, actions: (old && old.actions) || TEMPLATE_ACTIONS,
  };
  writeRig(rigFile, rig);
  console.log(`→ ${path.relative(ROOT, out)}：body.png ${tw}×${th}（scale ${scale}，裁切框 ${box.x},${box.y} ${box.w}×${box.h}）${old ? "；手写字段保留" : "；首次生成：骨骼 / 锚点 / 动作是建议值，手调后再跑 check"}`);
}

// ───────── check ─────────
async function loadMeshRig() {
  const own = path.join(ROOT, "src/actors/mesh_rig.js");
  const f = fs.existsSync(own) ? own : path.resolve(ROOT, "../doc/twin-spire/art/骨骼试水_v1/mesh_rig.js");   // A 岗的副本还没落地时读骨骼试水（只读）
  return import(pathToFileURL(f).href);
}

/** 分离肢体档（多部件）？ */
const isMulti = (rig) => Array.isArray(rig.parts) && (rig.parts.length > 1 || (rig.parts[0] && (rig.parts[0].name !== "body" || !!(rig.parts[0].mesh && rig.parts[0].mesh.weights))));   // 显式权重的单图 body（第二幕生图敌人，骨骼名自定）也走这里

/** 分离肢体档的校验：骨骼名不限 BEAST_BONES、每个部件一张 PNG（尺寸 = round(w·scale)×round(h·scale)）、纹理合计 ≤ 上限；其余同单图档。 */
function validateMultiRig(rig, dir, bad, warn, need) {
  const names = new Map();
  (rig.bones || []).forEach((b, i) => {
    if (names.has(b.name)) bad.push(`骨骼名重复 ${b.name}`);
    if (b.parent !== null && !names.has(b.parent)) bad.push(`骨骼 ${b.name} 的父 ${b.parent} 不存在或排在后面`);
    for (const k of ["x", "y", "tx", "ty"]) if (typeof b[k] !== "number") bad.push(`骨骼 ${b.name} 缺 ${k}`);
    names.set(b.name, i);
  });
  need(rig.bones && rig.bones[0] && rig.bones[0].name === "root" && rig.bones[0].parent === null, "root 应为第一根、无父");
  let total = 0;
  const seen = new Set();
  for (const p of rig.parts || []) {
    if (seen.has(p.name)) bad.push(`部件名重复 ${p.name}`);
    seen.add(p.name);
    need(names.has(p.bone), `部件 ${p.name} 挂的骨骼 ${p.bone} 不存在`);
    if (p.mesh) need(p.mesh.cols > 0 && p.mesh.rows > 0, `部件 ${p.name} 的 mesh 缺 cols / rows`);
    const f = path.join(dir, p.name + ".png");
    if (!fs.existsSync(f)) { bad.push(`缺 ${p.name}.png`); continue; }
    const im = readPng(f), ew = Math.round(p.w * rig.scale), eh = Math.round(p.h * rig.scale);
    need(im.w === ew && im.h === eh, `${p.name}.png ${im.w}×${im.h} ≠ round(w·scale)×round(h·scale) = ${ew}×${eh}`);
    need(Math.max(im.w, im.h) <= TEX_LIMIT.side, `${p.name}.png 边长 ${im.w}×${im.h} 超上限`);
    total += im.w * im.h;
  }
  need(total <= TEX_LIMIT.totalPx, `纹理合计 ${total} 超上限 ${TEX_LIMIT.totalPx}`);
  const T = TEX_TARGET[rig.cls];
  if (T && rig.fit) { const texH = (rig.fit.foot[1] - rig.fit.top) * rig.scale, want = T.texH * (rig.fit.k || 1); if (Math.abs(texH - want) > want * 0.15) warn.push(`纹理身高 ${texH.toFixed(0)} 与目标 ${want.toFixed(0)}（texH × k）差 > 15%`); }
  if ((rig.parts || []).length > 24) warn.push(`部件 ${rig.parts.length} 个（每个部件一次 draw；首领参考 ise 16 个）`);
  return names;
}

export function validateEnemyRig(rig, dir) {
  const bad = [], warn = [];
  const need = (c, msg) => { if (!c) bad.push(msg); };
  if (isMulti(rig)) {
    need(rig.v === RIG_VERSION, `v 应为 ${RIG_VERSION}`);
    need(typeof rig.id === "string" && path.basename(dir) === rig.id, `id ${rig.id} 与目录名 ${path.basename(dir)} 不一致`);
    need(rig.kind === "enemy", "kind 应为 enemy");
    need(["S", "M", "L", "B"].includes(rig.cls), "cls 应为 S / M / L / B");
    need(rig.faceDrawn === -1 || rig.faceDrawn === 1, "faceDrawn 应为 ±1");
    need(rig.motion === "beast", "motion 应为 beast");
    need(rig.range === "melee" || rig.range === "ranged", "range 应为 melee / ranged");
    need(rig.fit && Array.isArray(rig.fit.foot) && typeof rig.fit.top === "number" && rig.fit.foot[1] > rig.fit.top, "fit.foot / fit.top");
    need(rig.shadow && rig.shadow.w > 0, "shadow.w");
    need(rig.faces && rig.faces.part && rig.faces.items, "faces（part / blink / items）");
    const names = validateMultiRig(rig, dir, bad, warn, need);
    const okA = new Set(Object.values(ANCHOR));
    for (const k of REQUIRED_ANCHORS) need(rig.anchors && rig.anchors[k], `缺必备锚点 ${k}`);
    for (const [k, a] of Object.entries(rig.anchors || {})) { if (!okA.has(k)) bad.push(`锚点名 ${k} 不在 ANCHOR`); if (!names.has(a.bone)) bad.push(`锚点 ${k} 挂的骨骼 ${a.bone} 不存在`); }
    if (rig.anchors && rig.anchors.foot && rig.anchors.foot.bone !== "root") bad.push("锚点 foot 应挂 root");
    for (const k of REQUIRED_ACTIONS) need(rig.actions && rig.actions[k], `缺必备动作 ${k}`);
    for (const [k, a] of Object.entries(rig.actions || {})) {
      if (!(a.dur > 0)) bad.push(`动作 ${k} 缺 dur`);
      if (a.hit !== undefined && !(a.hit >= 0 && a.hit <= a.dur)) bad.push(`动作 ${k} 的 hit 不在 [0, dur]`);
      if (a.stop !== undefined && !(a.stop >= 0 && a.hit !== undefined)) bad.push(`动作 ${k} 有 stop 却没有 hit`);
      if (a.end !== undefined && !["idle", "down", "dead"].includes(a.end)) bad.push(`动作 ${k} 的 end 只能是 idle / down / dead`);
      const kb = a.p && a.p.keys ? Object.keys(a.p.keys).filter((n) => !names.has(n)) : [];
      if (kb.length) warn.push(`动作 ${k} 的关键帧写了不存在的骨骼 ${kb.join(" / ")}（beast 会丢掉）`);
    }
    if (rig.actions) {
      if (rig.actions.down && rig.actions.down.end !== "down") bad.push("down 的 end 应为 down");
      if (rig.actions.death && rig.actions.death.end !== "dead") bad.push("death 的 end 应为 dead");
      for (const k of ["attack", "cast"]) if (rig.actions[k] && rig.actions[k].hit === undefined) bad.push(`${k} 应有命中 / 释放帧 hit`);
    }
    return { bad, warn };
  }
  need(rig.v === RIG_VERSION, `v 应为 ${RIG_VERSION}`);
  need(typeof rig.id === "string" && path.basename(dir) === rig.id, `id ${rig.id} 与目录名 ${path.basename(dir)} 不一致`);
  need(rig.kind === "enemy", "kind 应为 enemy");
  need(["S", "M", "L", "B"].includes(rig.cls), "cls 应为 S / M / L / B");
  need(rig.faceDrawn === -1 || rig.faceDrawn === 1, "faceDrawn 应为 ±1");
  need(rig.motion === "beast", "motion 应为 beast");
  need(rig.range === "melee" || rig.range === "ranged", "range 应为 melee / ranged");
  need(Array.isArray(rig.refSize) && rig.refSize.length === 2, "refSize");
  need(rig.fit && Array.isArray(rig.fit.foot) && typeof rig.fit.top === "number" && rig.fit.foot[1] > rig.fit.top, "fit.foot / fit.top");
  need(rig.shadow && rig.shadow.w > 0, "shadow.w");
  need(rig.faces && rig.faces.part && rig.faces.items, "faces（part / blink / items）");
  const names = new Map();
  (rig.bones || []).forEach((b, i) => {
    if (!BEAST_BONES.includes(b.name)) bad.push(`骨骼名 ${b.name} 不在 BEAST_BONES（${BEAST_BONES.join(" / ")}）`);
    if (names.has(b.name)) bad.push(`骨骼名重复 ${b.name}`);
    if (b.parent !== null && !names.has(b.parent)) bad.push(`骨骼 ${b.name} 的父 ${b.parent} 不存在或排在后面`);
    for (const k of ["x", "y", "tx", "ty"]) if (typeof b[k] !== "number") bad.push(`骨骼 ${b.name} 缺 ${k}`);
    names.set(b.name, i);
  });
  need(names.has("root") && names.has("body"), "缺必备骨骼 root / body");
  need(rig.bones && rig.bones.length >= 2 && rig.bones.length <= 4, "骨骼 2–4 根");
  need(rig.bones && rig.bones[0] && rig.bones[0].name === "root" && rig.bones[0].parent === null, "root 应为第一根、无父");
  need(rig.parts && rig.parts.length === 1 && rig.parts[0].name === "body", "单图档只有一个部件 body");
  const p = rig.parts && rig.parts[0];
  if (p) {
    need(names.has(p.bone), `部件 body 挂的骨骼 ${p.bone} 不存在`);
    need(p.mesh && p.mesh.auto === true && p.mesh.cols > 0 && p.mesh.rows > 0, "body.mesh 应为 { cols, rows, auto: true }");
    const T = TEX_TARGET[rig.cls];
    if (T && p.mesh && (p.mesh.cols !== T.cols || p.mesh.rows !== T.rows)) warn.push(`网格 ${p.mesh.cols}×${p.mesh.rows} 与体型 ${rig.cls} 的建议 ${T.cols}×${T.rows} 不同`);
    const f = path.join(dir, "body.png");
    if (!fs.existsSync(f)) bad.push("缺 body.png");
    else {
      const im = readPng(f), ew = Math.round(p.w * rig.scale), eh = Math.round(p.h * rig.scale);
      need(im.w === ew && im.h === eh, `body.png ${im.w}×${im.h} ≠ round(w·scale)×round(h·scale) = ${ew}×${eh}`);
      need(Math.max(im.w, im.h) <= TEX_LIMIT.side && im.w * im.h <= TEX_LIMIT.totalPx, `纹理 ${im.w}×${im.h} 超上限`);
      if (T) { const texH = (rig.fit.foot[1] - rig.fit.top) * rig.scale; if (Math.abs(texH - T.texH) > T.texH * 0.03) warn.push(`纹理身高 ${texH.toFixed(0)} 与目标 ${T.texH} 差 > 3%`); }
    }
  }
  const okA = new Set(Object.values(ANCHOR));
  for (const k of REQUIRED_ANCHORS) need(rig.anchors && rig.anchors[k], `缺必备锚点 ${k}`);
  for (const [k, a] of Object.entries(rig.anchors || {})) {
    if (!okA.has(k)) bad.push(`锚点名 ${k} 不在 ANCHOR`);
    if (!names.has(a.bone)) bad.push(`锚点 ${k} 挂的骨骼 ${a.bone} 不存在`);
  }
  if (rig.anchors && rig.anchors.foot && rig.anchors.foot.bone !== "root") bad.push("锚点 foot 应挂 root");
  for (const k of REQUIRED_ACTIONS) need(rig.actions && rig.actions[k], `缺必备动作 ${k}`);
  for (const [k, a] of Object.entries(rig.actions || {})) {
    if (!(a.dur > 0)) bad.push(`动作 ${k} 缺 dur`);
    if (a.hit !== undefined && !(a.hit >= 0 && a.hit <= a.dur)) bad.push(`动作 ${k} 的 hit 不在 [0, dur]`);
    if (a.stop !== undefined && !(a.stop >= 0 && a.hit !== undefined)) bad.push(`动作 ${k} 有 stop 却没有 hit`);
    if (a.end !== undefined && !["idle", "down", "dead"].includes(a.end)) bad.push(`动作 ${k} 的 end 只能是 idle / down / dead`);
  }
  if (rig.actions) {
    if (rig.actions.down && rig.actions.down.end !== "down") bad.push("down 的 end 应为 down");
    if (rig.actions.death && rig.actions.death.end !== "dead") bad.push("death 的 end 应为 dead");
    for (const k of ["attack", "cast"]) if (rig.actions[k] && rig.actions[k].hit === undefined) bad.push(`${k} 应有命中 / 释放帧 hit`);
  }
  return { bad, warn };
}

/** 分离肢体档的模板：每个部件一张网格（刚体 1×1 格挂自己的骨骼；mesh.auto 按非 root 骨骼线段自动权重），按 z 排序。 */
function makeTemplateMulti(MR, rig, dir) {
  const skel = MR.createSkeleton(rig.bones), B = skel.index;
  const parts = rig.parts.map((p, i) => ({ p, i })).sort((a, b) => a.p.z - b.p.z || a.i - b.i).map(({ p }) => {
    const tex = readPng(path.join(dir, p.name + ".png"));
    let mesh;
    if (!p.mesh) mesh = MR.createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: 1, rows: 1, bones: [B[p.bone]] });
    else if (p.mesh.weights) {
      // 显式权重（程序生成，苍翼 / 孢冠 2026-11-21）：与运行时 rig.js 同一份解码
      const idx = p.mesh.weights.bones.map((n) => B[n]), D = decodeWeights(p.mesh.weights.data), C1 = p.mesh.cols + 1, nb = idx.length;
      const thumbS = Math.min(1, 256 / Math.max(tex.w, tex.h)), thumb = thumbS < 1 ? rg(tex, Math.round(tex.w * thumbS), Math.round(tex.h * thumbS)) : tex;
      mesh = MR.createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: p.mesh.cols, rows: p.mesh.rows, bones: idx,
        weight: (x, y, out) => { const v = (Math.round(((y - p.y) / p.h) * p.mesh.rows) * C1 + Math.round(((x - p.x) / p.w) * p.mesh.cols)) * nb; for (let k = 0; k < nb; k++) out[k] = D[v + k]; },
        keep: MR.cellsFromAlpha(thumb, p.mesh.cols, p.mesh.rows) });
    } else {
      const mb = rig.bones.filter((b) => b.name !== "root"), idx = mb.map((b) => B[b.name]);
      const thumbS = Math.min(1, 128 / Math.max(tex.w, tex.h)), thumb = thumbS < 1 ? rg(tex, Math.round(tex.w * thumbS), Math.round(tex.h * thumbS)) : tex;
      mesh = MR.createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: p.mesh.cols, rows: p.mesh.rows, bones: idx.length ? idx : [B[p.bone]],
        weight: idx.length > 1 ? MR.segmentWeights(mb.map((b) => [b.x, b.y, b.tx, b.ty]), p.mesh.falloff ?? 0.12 * Math.min(p.w, p.h), p.mesh.power ?? 4) : undefined, keep: MR.cellsFromAlpha(thumb, p.mesh.cols, p.mesh.rows) });
    }
    return { p, tex, mesh, inst: MR.createInstance(mesh), alpha: p.alpha ?? 1, flash: p.flash !== false };
  });
  const box = { x: Math.min(...rig.parts.map((p) => p.x)), y: Math.min(...rig.parts.map((p) => p.y)) };
  box.w = Math.max(...rig.parts.map((p) => p.x + p.w)) - box.x; box.h = Math.max(...rig.parts.map((p) => p.y + p.h)) - box.y;
  return { multi: true, skel, B, parts, box, mesh: null, tex: null, mb: [], falloff: 0, power: 0 };
}

/** 模板：骨骼、网格（自动权重 + α 剔格）、纹理。check / sheet / weights 共用。 */
function makeTemplate(MR, rig, dir) {
  if (isMulti(rig)) return makeTemplateMulti(MR, rig, dir);
  const skel = MR.createSkeleton(rig.bones), B = skel.index, p = rig.parts[0], tex = readPng(path.join(dir, "body.png"));
  const mb = rig.bones.filter((b) => b.name !== "root");
  const segs = mb.map((b) => [b.x, b.y, b.tx, b.ty]), idx = mb.map((b) => B[b.name]);
  const falloff = p.mesh.falloff ?? 0.12 * Math.min(p.w, p.h), power = p.mesh.power ?? 4;
  const thumbS = Math.min(1, 128 / Math.max(tex.w, tex.h)), thumb = thumbS < 1 ? rg(tex, Math.round(tex.w * thumbS), Math.round(tex.h * thumbS)) : tex;
  const mesh = MR.createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: p.mesh.cols, rows: p.mesh.rows, bones: idx,
    weight: idx.length > 1 ? MR.segmentWeights(segs, falloff, power) : undefined, keep: MR.cellsFromAlpha(thumb, p.mesh.cols, p.mesh.rows) });
  return { skel, B, mesh, tex, mb, falloff, power };
}

function newCtx(rig, B, K) {
  return { rig, B, K, phase: 0, dx: 0, dy: 0, aimX: NaN, aimY: NaN, heavy: false, blocked: false, state: "idle", out: { air: 0, flash: 0, alpha: 1, ghost0: 0, ghost1: 0 } };
}
function resetOut(c) { const o = c.out; o.air = 0; o.flash = 0; o.alpha = 1; o.ghost0 = 0; o.ghost1 = 0; }

/** 一个时刻的姿势 → W（含 out.air 抬高 root）。actName 为空 = 只有待机。 */
function poseAt(MR, T, motion, c, P, W, actName, t, idleT) {
  MR.resetPose(P); resetOut(c);
  motion.idle(P, idleT, c);
  if (actName) (motion.actions[actName] || motion.action(actName))(P, t, c);
  P[T.B.root * 5 + 2] -= c.out.air;
  MR.poseToSkin(T.skel, P, W);
}

function triStats(mesh, pos) {
  const idx = mesh.idx, R = mesh.rest;
  let minR = Infinity, flips = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 2, b = idx[i + 1] * 2, d = idx[i + 2] * 2;
    const A0 = (R[b] - R[a]) * (R[d + 1] - R[a + 1]) - (R[d] - R[a]) * (R[b + 1] - R[a + 1]);
    const A1 = (pos[b] - pos[a]) * (pos[d + 1] - pos[a + 1]) - (pos[d] - pos[a]) * (pos[b + 1] - pos[a + 1]);
    const r = A1 / A0; if (r < minR) minR = r; if (r <= 0) flips++;
  }
  return { minR, flips };
}

async function check(o) {
  const MR = await loadMeshRig(), motion = (await import(pathToFileURL(path.join(ROOT, "src/actors/motions/beast.js")).href)).default;
  const fps = +(o.fps || 60), sheets = [];
  let errors = 0;
  for (const d of o._.slice(1)) {
    const dir = path.resolve(d), rig = JSON.parse(fs.readFileSync(path.join(dir, "rig.json"), "utf8"));
    const { bad, warn } = validateEnemyRig(rig, dir);
    console.log(`\n== ${rig.id}（${rig.name}，${rig.cls}，${rig.range}）`);
    for (const w of warn) console.log("  ⚠ " + w);
    if (bad.length) { errors += bad.length; for (const b of bad) console.log("  ✗ " + b); continue; }
    const T = makeTemplate(MR, rig, dir), K = motion.setup(rig, T.B), c = newCtx(rig, T.B, K);
    const n = T.skel.n, P = new Float32Array(n * 5), W = new Float32Array(n * 6), inst = T.multi ? null : MR.createInstance(T.mesh);
    const H = rig.fit.foot[1] - rig.fit.top, u = FIGH[rig.cls] * (rig.fit.k || 1) / H;
    const p = T.multi ? T.box : rig.parts[0];
    if (T.multi) console.log(`  分离肢体档：${T.parts.length} 部件 / ${n} 骨骼，纹理合计 ${(T.parts.reduce((a, q) => a + q.tex.w * q.tex.h, 0) / 1e6).toFixed(3)} MP；` +
      `设计尺寸（s=1）${(p.w * u).toFixed(0)}×${(p.h * u).toFixed(0)}，身高 ${(H * u).toFixed(0)}，脚底到包围盒左 ${((rig.fit.foot[0] - p.x) * u).toFixed(0)} / 右 ${((p.x + p.w - rig.fit.foot[0]) * u).toFixed(0)}`);
    else console.log(`  纹理 body.png ${Math.round(p.w * rig.scale)}×${Math.round(p.h * rig.scale)}；网格 ${T.mesh.cols}×${T.mesh.rows} 留 ${T.mesh.nt} 三角形；权重 falloff ${T.falloff.toFixed(0)} power ${T.power}；` +
      `设计尺寸（s=1）${(p.w * u).toFixed(0)}×${(p.h * u).toFixed(0)}，身高 ${(H * u).toFixed(0)}，脚底到包围盒左 ${((rig.fit.foot[0] - p.x) * u).toFixed(0)} / 右 ${((p.x + p.w - rig.fit.foot[0]) * u).toFixed(0)}`);
    console.log(`  自带前移 reach：${Object.entries(K.reach).filter(([, v]) => v).map(([k, v]) => `${k} ${v.toFixed(0)} ref = ${(v * u).toFixed(0)} 设计px`).join("，") || "无"}`);
    const fx = rig.fit.foot[0], fy = rig.fit.foot[1];
    const runs = [["idle", null, 0], ["idle(down)", null, 0], ...Object.keys(rig.actions).filter((k) => k !== "idle").map((k) => [k, k, 0])];
    runs.push(["hit(heavy)", "hit", 1], ["hit(blocked)", "hit", 2]);
    // 持续姿态（idle.p.modes，例 苍翼 high）：姿态到位（modeK 1）时待机和各攻击 / 受击动作再走一遍
    for (const m of Object.keys((rig.actions.idle.p && rig.actions.idle.p.modes) || {})) {
      runs.push([`idle(${m})`, null, 0, m]);
      for (const k of Object.keys(rig.actions)) if (k === "hit" || k === "cast" || k.startsWith("attack")) runs.push([`${k}(${m})`, k, 0, m]);
    }
    const lr = rig.actions.idle.p && rig.actions.idle.p.levelRange;   // 连续量（第二幕 2026-11-21）：取最大档（灯全亮）走一遍
    c.level = Array.isArray(lr) && lr.length ? Math.max(...lr) : 0;
    for (const [label, act, variant, mode] of runs) {
      c.heavy = variant === 1; c.blocked = variant === 2; c.state = label === "idle(down)" ? "down" : "idle";
      c.mode = mode || null; c.modeK = mode ? 1 : 0;
      const dur = act ? rig.actions[act].dur : Math.max(rig.actions.idle.dur || 3, 3) * 2;
      let minR = Infinity, flips = 0, slide = 0, sink = 0, maxFlash = 0, endAlpha = 1, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, pure = true;
      for (let i = 0; i <= Math.ceil(dur * fps); i++) {
        const t = Math.min(dur, i / fps);
        poseAt(MR, T, motion, c, P, W, act, t, t);
        const W1 = Float32Array.from(W);
        poseAt(MR, T, motion, c, P, W, act, t, t);
        for (let k = 0; k < W.length; k++) if (W[k] !== W1[k]) pure = false;
        // 最小面积比按 root 的整体缩放归一（死亡压扁、挤压回弹是整体缩放，不算网格变形）
        const r = T.B.root * 6, det = Math.abs(W[r] * W[r + 3] - W[r + 1] * W[r + 2]) || 1;
        if (T.multi) {
          for (const q of T.parts) {
            MR.skinMesh(q.inst, W, null);
            if (q.inst.box[2] - q.inst.box[0] < 1e-3 || q.inst.box[3] - q.inst.box[1] < 1e-3) continue;   // 被连续量缩到 0 的件（千灯熄掉的灯晕，idle.p.levels）= 藏起来，不算翻面
            const s = triStats(q.mesh, q.inst.pos); if (s.minR / det < minR) minR = s.minR / det; flips += s.flips;
            x0 = Math.min(x0, q.inst.box[0]); y0 = Math.min(y0, q.inst.box[1]); x1 = Math.max(x1, q.inst.box[2]); y1 = Math.max(y1, q.inst.box[3]);
          }
        } else {
          MR.skinMesh(inst, W, null);
          const s = triStats(T.mesh, inst.pos); if (s.minR / det < minR) minR = s.minR / det; flips += s.flips;
          x0 = Math.min(x0, inst.box[0]); y0 = Math.min(y0, inst.box[1]); x1 = Math.max(x1, inst.box[2]); y1 = Math.max(y1, inst.box[3]);
        }
        // 脚底：root 世界矩阵作用在 fit.foot 上（相对绑定位置的漂移；前冲 / 击退本来就会有）
        const wx = W[r] * fx + W[r + 2] * fy + W[r + 4], wy = W[r + 1] * fx + W[r + 3] * fy + W[r + 5];
        slide = Math.max(slide, Math.abs(wx - fx)); sink = Math.max(sink, wy - fy);
        maxFlash = Math.max(maxFlash, c.out.flash); endAlpha = c.out.alpha;
      }
      const a = act && rig.actions[act];
      const flag = flips ? " ✗翻面" : minR < 0.35 ? " ⚠压缩过度" : "";
      if (flips || !pure) errors++;
      console.log(`  ${label.padEnd(13)} dur ${dur.toFixed(2)}${a && a.hit !== undefined ? ` hit ${a.hit}` : ""}${a && a.stop ? ` stop ${a.stop}` : ""}${a && a.end ? ` end ${a.end}` : ""}` +
        `｜最小面积比 ${minR.toFixed(2)} 翻面 ${flips}${flag}｜脚底水平漂移 ${(slide * u).toFixed(1)} 下陷 ${(Math.max(0, sink) * u).toFixed(1)} 设计px` +
        `｜包围盒 ${((fx - x0) * u).toFixed(0)}←脚→${((x1 - fx) * u).toFixed(0)} 高 ${((fy - y0) * u).toFixed(0)}｜闪白峰 ${maxFlash.toFixed(2)} 末帧α ${endAlpha.toFixed(2)}${pure ? "" : " ✗不是时间的纯函数"}`);
    }
    c.heavy = c.blocked = false; c.state = "idle"; c.mode = null; c.modeK = 0;
    const rc = await runtimeCheck(rig, dir, motion, T);
    for (const nn of rc.notes) console.log("  · " + nn);
    for (const e of rc.errs) console.log("  ✗ 联调：" + e);
    errors += rc.errs.length;
    if (o.sheet) sheets.push(renderStrips(MR, T, motion, c, rig, u * (+o.zoom || 1)));
    if (o.weights) { if (T.multi) console.log("  · 分离肢体档没有自动权重图（--weights 跳过）"); else writePng(path.resolve(String(o.weights).replace(/(\.png)?$/, `_${rig.id}.png`)), renderWeights(MR, T, rig)); }
  }
  if (o.sheet && sheets.length) {
    const Wd = Math.max(...sheets.map((s) => s.w)), Hd = sheets.reduce((a, s) => a + s.h, 0);
    const img = { w: Wd, h: Hd, data: new Uint8Array(Wd * Hd * 4) };
    let y = 0;
    for (const s of sheets) { for (let r = 0; r < s.h; r++) img.data.set(s.data.subarray(r * s.w * 4, (r + 1) * s.w * 4), ((y + r) * Wd) * 4); y += s.h; }
    for (let i = 3; i < img.data.length; i += 4) if (!img.data[i]) { img.data[i - 3] = 30; img.data[i - 2] = 32; img.data[i - 1] = 40; img.data[i] = 255; }
    writePng(path.resolve(o.sheet), img);
    console.log(`\n→ 动作条 ${o.sheet}（${Wd}×${Hd}）`);
  }
  console.log(errors ? `\n✗ ${errors} 个问题` : "\n✓ 通过");
  process.exitCode = errors ? 1 : 0;
}

// ───────── 运行时联调（A 岗的 src/actors/rig.js + actor.js 在 node 里跑：假 host，不开浏览器）─────────
async function runtimeCheck(rig, dir, motion, T) {
  const rt = path.join(ROOT, "src/actors"), errs = [], notes = [];
  if (!fs.existsSync(path.join(rt, "actor.js")) || !fs.existsSync(path.join(rt, "rig.js"))) return { errs, notes: ["运行时还没落地，跳过联调"] };
  const R = await import(pathToFileURL(path.join(rt, "rig.js")).href), AC = await import(pathToFileURL(path.join(rt, "actor.js")).href);
  try { R.validateRig(rig); } catch (e) { errs.push("validateRig：" + e.message); return { errs, notes }; }
  const thumbOf = (tex) => { const s = Math.min(1, 128 / Math.max(tex.w, tex.h)); return s < 1 ? rg(tex, Math.round(tex.w * s), Math.round(tex.h * s)) : tex; };
  let tpl;
  if (T.multi) {
    const sizes = {}, thumbs = {};
    for (const q of T.parts) { sizes[q.p.name + ".png"] = { w: q.tex.w, h: q.tex.h }; thumbs[q.p.name] = q.p.mesh ? thumbOf(q.tex) : null; }
    for (const q of R.checkTextures(rig, sizes)) errs.push("checkTextures：" + q);
    tpl = R.buildTemplate(rig, motion, (name) => thumbs[name] || null);
  } else {
    const tex = T.tex, tq = R.checkTextures(rig, { "body.png": { w: tex.w, h: tex.h } });
    for (const q of tq) errs.push("checkTextures：" + q);
    const thumb = thumbOf(tex);
    tpl = R.buildTemplate(rig, motion, () => thumb);
  }
  const warns = [];
  let simMs = 0;   // 运行时按 host.now() 算动作首帧的时间（actor.js S.startAt），这里给一个跟着 _update 走的假时钟
  const host = { now: () => simMs, speed: () => 1, live: () => true, kick() {}, remove() {}, report(e) { errs.push("运行时报错：" + (e && e.message)); }, warn(m) { warns.push(m); }, view: { pk: 1, rx: 0, ry: 0 }, shadowMesh: null };
  const figH = FIGH[rig.cls], X0 = 960, Y0 = 606, DT = 1 / 60, pt = { x: 0, y: 0 };
  const mk = (ref) => { const a = AC.createActor(host, tpl, { ref }); a.place({ x: X0, y: Y0, s: 1, face: -1, figH }); return a; };
  const a = mk("e1");
  const run = async (name, opts, maxT = 3) => {
    let res = null, tHit = -1, t = 0, atHit = null;
    a.playAction(name, opts).then((v) => { res = v; });
    for (; t < maxT && (a.action === name || res === null); t += DT) {
      simMs += DT * 1000; a._update(DT); await null;
      if (res !== null && tHit < 0) { tHit = t; atHit = { ...a.getAnchor("foot", pt) }; }
    }
    return { res, tHit, atHit, end: { ...a.getAnchor("foot", pt) }, state: a.state };
  };
  // 待机锚点（绑定姿势附近）
  a._update(DT);
  const foot = { ...a.getAnchor("foot", pt) }, head = { ...a.getAnchor("head", pt) }, chest = { ...a.getAnchor("chest", pt) }, hit = { ...a.getAnchor("hit", pt) };
  const u = (figH * (rig.fit.k || 1)) / (rig.fit.foot[1] - rig.fit.top);
  if (Math.hypot(foot.x - X0, foot.y - Y0) > 1.5) errs.push(`待机 foot 锚点 (${foot.x.toFixed(1)}, ${foot.y.toFixed(1)}) 不在站位 (${X0}, ${Y0})`);
  const headWant = Y0 - figH * (rig.fit.k || 1) - 12;
  if (Math.abs(head.y - headWant) > 6) errs.push(`head 锚点 y ${head.y.toFixed(0)}，应约为身高上方 12px（${headWant.toFixed(0)}）`);
  if (!(chest.y < Y0 && chest.y > head.y)) errs.push("chest 锚点不在脚底与头顶之间");
  notes.push(`锚点（E1 槽，s=1）：foot ${foot.x.toFixed(0)},${foot.y.toFixed(0)}  chest ${chest.x.toFixed(0)},${chest.y.toFixed(0)}  hit ${hit.x.toFixed(0)},${hit.y.toFixed(0)}  head ${head.x.toFixed(0)},${head.y.toFixed(0)}`);
  // 两只同种怪待机不同步
  const b = mk("e3"); a._update(DT); b._update(DT);
  let same = true; const W1 = a._dbg.W, W2 = b._dbg.W; for (let k = 0; k < W1.length; k++) if (Math.abs(W1[k] - W2[k]) > 1e-4) same = false;
  if (same) errs.push("两只同种怪（e1 / e3）待机姿势完全相同（相位没错开）");
  b.destroy();
  // 攻击：前冲到 dx（近战命中帧到位）→ move 回位
  const A = rig.actions.attack, dx = -430, dy = -6;
  const r1 = await run("attack", { dx, dy });
  if (r1.res !== "hit") errs.push(`attack 的 Promise 兑现为 ${r1.res}（应为 'hit'）`);
  else if (Math.abs(r1.tHit - A.hit) > 2 * DT) errs.push(`attack 命中兑现在 ${r1.tHit.toFixed(3)}s，数据 hit = ${A.hit}`);
  if (rig.range === "melee") {
    const err = r1.atHit.x - (X0 + dx);
    if (Math.abs(err) > 4) errs.push(`近战命中帧脚底 x = ${r1.atHit.x.toFixed(1)}，目标 ${X0 + dx}（差 ${err.toFixed(1)}）`);
    if (!a.lunged) errs.push("attack 结束后没有停在前冲位置（lunged = false）");
    const r2 = await run("move", {});
    if (Math.abs(r2.end.x - X0) > 1.5 || a.lunged) errs.push(`move 后没回到原位（脚底 x ${r2.end.x.toFixed(1)}）`);
    notes.push(`近战：命中帧脚底 x ${r1.atHit.x.toFixed(1)}（目标 ${X0 + dx}），${A.hit + (A.stop || 0)}s 后停在 ${r1.end.x.toFixed(1)}，move ${rig.actions.move.dur}s 回到 ${r2.end.x.toFixed(1)}`);
  } else {
    if (a.lunged || Math.abs(r1.end.x - X0) > 1.5) errs.push(`远程 attack 不该前冲（结束脚底 x ${r1.end.x.toFixed(1)}）`);
    notes.push(`远程：原地开火，命中帧脚底 x ${r1.atHit.x.toFixed(1)}`);
  }
  for (const [name, o, want, st] of [["hit", { heavy: true }, "end", "idle"], ["cast", {}, "hit", "idle"], ["down", {}, "end", "down"], ["revive", {}, "end", "idle"], ["death", {}, "end", "dead"]]) {
    const r = await run(name, o);
    if (r.res !== want) errs.push(`${name} 的 Promise 兑现为 ${r.res}（应为 '${want}'）`);
    if (r.state !== st) errs.push(`${name} 结束后状态 ${r.state}（应为 ${st}）`);
  }
  // 打断：attack 进行中再播 hit → 前一个以 'cut' 兑现
  a.setState("idle");
  let cutV = null; a.playAction("attack", { dx }).then((v) => { cutV = v; }); a._update(DT); a._update(DT);
  a.playAction("hit", {}); await null; await null;
  if (cutV !== "cut") errs.push(`attack 被 hit 打断时兑现为 ${cutV}（应为 'cut'）`);
  a.destroy();
  for (const w of warns) notes.push("运行时提示：" + w);
  return { errs, notes };
}

// ───────── CPU 软光栅（只给自检图用）─────────
function rasterTri(img, tex, ax, ay, bx, by, cx, cy, ua, va, ub, vb, uc, vc, flash, alpha) {
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(img.w - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(img.h - 1, Math.ceil(Math.max(ay, by, cy)));
  const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(den) < 1e-9) return;
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const px = x + 0.5, py = y + 0.5;
    const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const U = (l1 * ua + l2 * ub + l3 * uc) * (tex.w - 1), V = (l1 * va + l2 * vb + l3 * vc) * (tex.h - 1);
    const sx = Math.min(tex.w - 1, Math.max(0, Math.round(U))), sy = Math.min(tex.h - 1, Math.max(0, Math.round(V))), s = (sy * tex.w + sx) * 4;
    const a = (tex.data[s + 3] / 255) * alpha;
    if (a <= 0) continue;
    const o = (y * img.w + x) * 4, ia = img.data[o + 3] / 255, oa = a + ia * (1 - a);
    for (let k = 0; k < 3; k++) {
      const col = tex.data[s + k] + (255 - tex.data[s + k]) * flash;
      img.data[o + k] = (col * a + img.data[o + k] * ia * (1 - a)) / oa;
    }
    img.data[o + 3] = oa * 255;
  }
}

function drawMesh(img, T, pos, uv, flash, alpha) {
  const idx = T.mesh.idx;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], d = idx[i + 2];
    rasterTri(img, T.tex, pos[a * 2], pos[a * 2 + 1], pos[b * 2], pos[b * 2 + 1], pos[d * 2], pos[d * 2 + 1], uv[a * 2], uv[a * 2 + 1], uv[b * 2], uv[b * 2 + 1], uv[d * 2], uv[d * 2 + 1], flash, alpha);
  }
}

function hline(img, y, x0, x1, col) { if (y < 0 || y >= img.h) return; for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) { const o = (y * img.w + x) * 4; img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255; } }
function vline(img, x, y0, y1, col) { if (x < 0 || x >= img.w) return; for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) { const o = (y * img.w + x) * 4; img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255; } }

/** 每个动作一排、8 个时刻（含命中帧）；格子 = 设计坐标 × zoom，脚底白线。 */
function renderStrips(MR, T, motion, c, rig, k) {
  const p = T.multi ? T.box : rig.parts[0], fx = rig.fit.foot[0], fy = rig.fit.foot[1];
  const padL = 0.45 * p.w, padR = 0.45 * p.w, padT = 0.25 * p.h;
  const cw = Math.round((p.w + padL + padR) * k), chh = Math.round((Math.max(fy, p.y + p.h) - p.y + padT + 0.08 * p.h) * k), N = 8;
  const extra = Object.keys(rig.actions).filter((a) => !["idle", "attack", "hit", "cast", "death", "move", "down", "revive"].includes(a));
  const rows = ["idle", "attack", ...extra, "hit", "cast", "death", "move", "down", "revive"].filter((a) => a === "idle" || rig.actions[a]);
  const img = { w: cw * N, h: chh * rows.length, data: new Uint8Array(cw * N * chh * rows.length * 4) };
  const P = new Float32Array(T.skel.n * 5), W = new Float32Array(T.skel.n * 6), inst = T.multi ? null : MR.createInstance(T.mesh);
  const ox = (col) => col * cw + (fx - p.x + padL) * k, oy = (row) => row * chh + (fy - p.y + padT) * k;
  rows.forEach((name, row) => {
    const a = rig.actions[name], dur = name === "idle" ? (a.dur || 2.8) : a.dur;
    const ts = []; for (let i = 0; i < N; i++) ts.push((dur * i) / (N - 1));
    if (a.hit !== undefined && name !== "idle") { let j = 1, best = 1e9; for (let i = 1; i < N - 1; i++) if (Math.abs(ts[i] - a.hit) < best) { best = Math.abs(ts[i] - a.hit); j = i; } ts[j] = a.hit; }
    ts.forEach((t, col) => {
      c.state = name === "revive" ? "down" : "idle";
      poseAt(MR, T, motion, c, P, W, name === "idle" ? null : name, t, t);
      const view = [k, 0, 0, k, ox(col) - fx * k, oy(row) - fy * k];
      const shadowW = Math.round(rig.shadow.w * k * 0.5);
      hline(img, Math.round(oy(row)), Math.round(ox(col) - shadowW), Math.round(ox(col) + shadowW), [200, 200, 210]);
      const fl = Math.min(1, c.out.flash), al = Math.max(0, Math.min(1, c.out.alpha));
      if (T.multi) for (const q of T.parts) { MR.skinMesh(q.inst, W, view); drawMesh(img, q, q.inst.pos, q.mesh.uv, q.flash ? fl : 0, al * q.alpha); }
      else { MR.skinMesh(inst, W, view); drawMesh(img, T, inst.pos, T.mesh.uv, fl, al); }
      if (a.hit !== undefined && name !== "idle" && Math.abs(t - a.hit) < 1e-6) { const x0 = col * cw, y0 = row * chh; hline(img, y0 + 1, x0, x0 + cw, [230, 60, 60]); hline(img, y0 + chh - 2, x0, x0 + cw, [230, 60, 60]); vline(img, x0 + 1, y0, y0 + chh, [230, 60, 60]); vline(img, x0 + cw - 2, y0, y0 + chh, [230, 60, 60]); }
    });
    hline(img, (row + 1) * chh - 1, 0, img.w, [70, 70, 80]);
  });
  c.state = "idle";
  return img;
}

/** 自动权重图：红 body、绿 front、蓝 back，按原图 α 叠灰度；骨骼线段画白。 */
function renderWeights(MR, T, rig) {
  const p = rig.parts[0], k = Math.min(1, 900 / p.w), w = Math.round(p.w * k), h = Math.round(p.h * k);
  const img = { w, h, data: new Uint8Array(w * h * 4) };
  const col = { body: [255, 70, 70], front: [70, 255, 70], back: [80, 120, 255] };
  const segs = T.mb.map((b) => [b.x, b.y, b.tx, b.ty]), wf = T.mb.length > 1 ? MR.segmentWeights(segs, T.falloff, T.power) : null, tmp = new Float64Array(T.mb.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const rx = p.x + x / k, ry = p.y + y / k, tx = Math.min(T.tex.w - 1, Math.floor((x / w) * T.tex.w)), ty = Math.min(T.tex.h - 1, Math.floor((y / h) * T.tex.h)), s = (ty * T.tex.w + tx) * 4;
    const a = T.tex.data[s + 3] / 255, lum = (T.tex.data[s] * 0.3 + T.tex.data[s + 1] * 0.59 + T.tex.data[s + 2] * 0.11) / 255;
    let r = 0, g = 0, b = 0;
    if (wf) { wf(rx, ry, tmp); let sum = 0; for (const v of tmp) sum += v; T.mb.forEach((bn, i) => { const c = col[bn.name] || [200, 200, 200], f = tmp[i] / sum; r += c[0] * f; g += c[1] * f; b += c[2] * f; }); }
    else { r = 255; g = 70; b = 70; }
    const o = (y * w + x) * 4, m = 0.35 + 0.65 * lum;
    img.data[o] = r * m * a + 30 * (1 - a); img.data[o + 1] = g * m * a + 32 * (1 - a); img.data[o + 2] = b * m * a + 40 * (1 - a); img.data[o + 3] = 255;
  }
  for (const b of rig.bones) {
    const n = Math.ceil(Math.hypot(b.tx - b.x, b.ty - b.y) * k) + 1;
    for (let i = 0; i <= n; i++) { const X = Math.round(((b.x + (b.tx - b.x) * i / n) - p.x) * k), Y = Math.round(((b.y + (b.ty - b.y) * i / n) - p.y) * k); for (let d = -1; d <= 1; d++) { hline(img, Y + d, X - 1, X + 2, b.name === "root" ? [255, 255, 0] : [255, 255, 255]); } }
    hline(img, Math.round((b.y - p.y) * k), Math.round((b.x - p.x) * k) - 6, Math.round((b.x - p.x) * k) + 7, [0, 0, 0]);
    vline(img, Math.round((b.x - p.x) * k), Math.round((b.y - p.y) * k) - 6, Math.round((b.y - p.y) * k) + 7, [0, 0, 0]);
  }
  return img;
}

// ───────── CLI ─────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2));
  const cmd = o._[0];
  try {
    if (cmd === "build") build(o);
    else if (cmd === "check") await check(o);
    else { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).slice(0, 14).join("\n")); process.exitCode = 1; }
  } catch (e) { console.error("✗ " + e.message); process.exitCode = 2; }
}
