// 人物卡图烘焙：源图（doc/twin-spire/art/卡图_v1，1296×1728 透明底）→ assets/cards/<卡 id>.webp + src/battle/cards/art/figures_baked.js。
// 用法（工程根目录）：node tools/cards_bake.mjs [卡 id …]      不给 id = 全部；只想重算取景不重新出图：--fit-only
// 做什么：
//   1. 取景：src/battle/cards/art/fit.js 按"关键部位全部可见、不落进禁区"网格求解（纯 node，约 3 秒）；
//   2. 出图：经 tools/slot.mjs 槽位锁开一个无头 Chromium（本机没有 webp 编码器），在同源页面里一次性处理：
//      （node 预处理：火焰调色 + 色调 vivid）左 / 下边缘渐隐 → 环境染色（白 × 穹顶低 12%）→ 朝光一侧轮廓光 → 只沿 α 外轮廓的深靛描边（α .7）与影晕（α .35），
//      缩到"详情 1.8 倍 × DPR 2"够用的尺寸（源图 × 0.42），toBlob('image/webp', 0.86) 回传写盘。约 15 秒，跑完即关。
// 颜色：bg_palette.json（穹顶母版低 / 白瓷 / 边缘光）+ src/ui/tokens.css（--indigo），都现读，不手抄。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { FIGURES, FIG_SRC_DIR } = await imp("src/battle/cards/art/figures.js");
const { solveFit, checkFit, checkFitSoft } = await imp("src/battle/cards/art/fit.js");
let OVR = {};
try { OVR = (await imp("src/battle/cards/art/figures_fit.js")).FIT_OVERRIDE || {}; } catch (e) { OVR = {}; }
const core = await imp("src/core/index.js");

const args = process.argv.slice(2);
const FIT_ONLY = args.includes("--fit-only");
// 火焰调色（tools/cards_flame.mjs，制作人 2026-11-21 定：特效火焰 = 橙黄 + 粉红边缘渐变）：默认只对第一幕能抽到的菲尔卡（起始牌 + T0–T2 池）启用；
// --no-flame 全关；--flame-all 菲尔的卡全开（第二幕 T3 也调）。烘焙结果在 figures_baked.js 记 flame: true。
const NO_FLAME = args.includes("--no-flame"), FLAME_ALL = args.includes("--flame-all");
// 色调（tools/cards_tone.mjs，制作人 2026-11-21："人物颜色有点暗淡、透明，增加一点饱和度"）：默认开；--no-tone 回旧链（对比用）。
const TONE_ON = !args.includes("--no-tone");
const { vivid, ambOf } = await imp("tools/cards_tone.mjs");
const FLAME_POOLS = new Set(["T0", "T1a", "T1b", "T2"]);
const ids = args.filter((a) => !a.startsWith("--"));
const flameOn = (id) => { const c = core.CARDS[id]; return !NO_FLAME && !!c && c.char === "gunner" && (FLAME_ALL || c.starter || FLAME_POOLS.has(c.pool)); };
const want = ids.length ? ids : Object.keys(FIGURES);
for (const id of want) if (!FIGURES[id]) throw new Error("figures.js 里没有 " + id);
for (const id of Object.keys(FIGURES)) if (!core.CARDS[id]) throw new Error("卡表里没有 " + id + "（figures.js 的键必须是 cards.js 的卡 id）");

const OUT_DIR = path.join(ROOT, "assets", "cards");
const GEN = path.join(ROOT, "src", "battle", "cards", "art", "figures_baked.js");
fs.mkdirSync(OUT_DIR, { recursive: true });
const WK = 0.42;                                   // 源图 → 烘焙图（卡面上 1 源像素 ≈ 0.115 卡面像素；详情 1.8 倍 × DPR 2 ≈ 0.41）
const PAD = Math.round(26 * WK / 0.5);             // 描边 / 影晕要画到图外

// 旧的生成结果（只重烘一部分时保留其余）
let old = {};
try { old = (await import(pathToFileURL(GEN).href + "?t=" + Date.now())).BAKED || {}; } catch (e) { old = {}; }

// —— 1. 取景 ——
const fits = {};
for (const id of Object.keys(FIGURES)) {
  const c = core.CARDS[id];
  let r = solveFit(FIGURES[id], c.type, !!c.duo);
  if (OVR[id]) {   // 单张覆盖（tools/cards_fill.mjs --write；卡窗留空多的卡调大），关键部位照样要全部通过
    const rep = checkFit(FIGURES[id], OVR[id], c.type, !!c.duo), soft = checkFitSoft(FIGURES[id], OVR[id], c.type, !!c.duo);
    if (soft.ok) { r = { fit: OVR[id], report: rep.map((x) => (soft.soft.includes(x.n) ? { ...x, ok: true } : x)) }; if (soft.soft.length) console.log(`note ${id} 效果部位侧边裁掉一部分（允许）：` + soft.soft.join('、')); }
    else console.log(`WARN ${id} 的取景覆盖让关键部位被挡，忽略覆盖：` + rep.filter((x) => !x.ok).map((x) => x.n).join('、'));
  }
  fits[id] = r.fit;
  const bad = r.report.filter((x) => !x.ok);
  console.log(`${bad.length ? "WARN" : "ok  "} ${id.padEnd(13)} ${c.type.padEnd(6)} fit k=${r.fit.k} ex=${r.fit.ex} ey=${r.fit.ey}` + (bad.length ? "  被挡：" + bad.map((x) => x.n + "（" + x.why.join("、") + "）").join("；") : ""));
}

// —— 2. 出图 ——
const baked = {};
if (!FIT_ONLY) {
  const PAL = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "bg_palette.json"), "utf8"));
  const tokens = fs.readFileSync(path.join(ROOT, "src", "ui", "tokens.css"), "utf8");
  const tok = (n) => { const m = tokens.match(new RegExp(n.replace(/-/g, "\\-") + "\\s*:\\s*([^;]+);")); if (!m) throw new Error("tokens.css 里没有 " + n); return m[1].trim(); };
  const COL = { porc: PAL.global["白瓷"], domeLow: PAL.global["穹顶母版低"], rim: PAL.global["边缘光"], ink: tok("--indigo") };
  // 环境染色：新链 = 白 × 穹顶低 12%（旧链白瓷 × 30% 会把人物整体压暗约 12%、偏冷，制作人 2026-11-21 嫌暗淡）
  COL.amb = "rgb(" + ambOf(COL.porc, COL.domeLow, !TONE_ON).join(",") + ")";
  COL.halo = TONE_ON ? 0.35 : 0.6; COL.line = TONE_ON ? 0.7 : 0.85;
  const { acquireSlot, chromeExe } = await imp("tools/slot.mjs");
  const { chromium } = await import("playwright-core");
  await acquireSlot();
  const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
  const page = await browser.newPage();
  const srcDir = path.resolve(ROOT, FIG_SRC_DIR);
  // 染色版源图（露缇亚银白发，染色岗 2026-11-21）：同目录下有 <原名>_silver.png 就用它（--no-silver 用原图）。之后的火焰 / 色调 / 烘焙参数不变。
  const NO_SILVER = args.includes("--no-silver");
  const srcOf = (file) => { const sv = path.join(srcDir, file.replace(/\.png$/i, "_silver.png")); return !NO_SILVER && fs.existsSync(sv) ? sv : path.join(srcDir, file); };
  // node 预处理：火焰调色（只第一幕菲尔卡）→ 色调 vivid（全部，tools/cards_tone.mjs：vibrance + 中间调略提亮、肤色保护），
  // 存到 work/tmp/flame/，烘焙页面取这份。--no-tone 跳过色调（对比用）。
  const flamed = new Map();
  const { readPng, writePng } = await imp("tools/png.mjs");
  const { recolorFlame } = await imp("tools/cards_flame.mjs");
  const tmpDir = path.join(ROOT, "work", "tmp", "flame");
  for (const id of want) {
    if (!flameOn(id) && !TONE_ON && srcOf(FIGURES[id].file) === path.join(srcDir, FIGURES[id].file)) continue;
    fs.mkdirSync(tmpDir, { recursive: true });
    const src = srcOf(FIGURES[id].file), img = readPng(src);
    if (src.endsWith("_silver.png")) console.log(`染色版源图 ${id}：${path.basename(src)}`);
    const n = flameOn(id) ? recolorFlame(img.data, img.w, img.h) : 0;
    if (TONE_ON) vivid(img.data, img.w, img.h);
    const out = path.join(tmpDir, FIGURES[id].file);
    writePng(out, img); flamed.set(FIGURES[id].file, out);
    console.log(`预处理 ${id}：` + (n ? `火焰 ${n} 像素 ` : "") + (TONE_ON ? "色调" : ""));
  }
  await page.route("http://bake.local/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>bake</title>" });
    const name = decodeURIComponent(u.pathname.slice(1)), f = path.join(srcDir, name);
    if (flamed.has(name)) return route.fulfill({ contentType: "image/png", body: fs.readFileSync(flamed.get(name)) });
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: "image/png", body: fs.readFileSync(f) });
  });
  await page.goto("http://bake.local/");
  for (const id of want) {
    const a = FIGURES[id];
    const r = await page.evaluate(async ({ a, WK, PAD, COL }) => {
      const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
      const im = new Image(); im.src = "/" + encodeURIComponent(a.file); await im.decode();
      const w = Math.round(im.naturalWidth * WK), h = Math.round(im.naturalHeight * WK), k = WK / 0.5;
      const base = mk(w, h), b = base.getContext("2d");
      b.imageSmoothingQuality = "high"; b.drawImage(im, 0, 0, w, h);
      b.globalCompositeOperation = "destination-out";
      if (a.fade.left) { const g = b.createLinearGradient(0, 0, w * a.fade.left, 0); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)"); b.fillStyle = g; b.fillRect(0, 0, w * a.fade.left, h); }
      if (a.fade.bottom) { const y0 = h * (1 - a.fade.bottom), g = b.createLinearGradient(0, y0, 0, h); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,1)"); b.fillStyle = g; b.fillRect(0, y0, w, h - y0); }
      b.globalCompositeOperation = "source-over";
      const amb = COL.amb;
      const t = mk(w, h), tc = t.getContext("2d");
      tc.drawImage(base, 0, 0); tc.globalCompositeOperation = "multiply"; tc.fillStyle = amb; tc.fillRect(0, 0, w, h);
      tc.globalCompositeOperation = "destination-in"; tc.drawImage(base, 0, 0);
      const RW = 9 * k, rim = mk(w, h), rc = rim.getContext("2d");
      rc.drawImage(base, 0, 0); rc.globalCompositeOperation = "source-in"; rc.fillStyle = COL.rim; rc.fillRect(0, 0, w, h);
      rc.globalCompositeOperation = "destination-out"; rc.drawImage(base, -a.light[0] * RW, -a.light[1] * RW);
      tc.globalCompositeOperation = "source-atop"; tc.globalAlpha = 0.9; tc.filter = `blur(${1.5 * k}px)`; tc.drawImage(rim, 0, 0); tc.filter = "none"; tc.globalAlpha = 1;
      const sil = mk(w, h), sc = sil.getContext("2d");
      sc.drawImage(base, 0, 0); sc.globalCompositeOperation = "source-in"; sc.fillStyle = COL.ink; sc.fillRect(0, 0, w, h);
      const out = mk(w + PAD * 2, h + PAD * 2), o = out.getContext("2d");
      o.globalAlpha = COL.halo; o.filter = `blur(${10 * k}px)`; o.drawImage(sil, PAD, PAD + 3 * k); o.filter = "none";
      o.globalAlpha = COL.line; for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4; o.drawImage(sil, PAD + Math.cos(an) * 3.2 * k, PAD + Math.sin(an) * 3.2 * k); }
      o.globalAlpha = 1; o.drawImage(t, PAD, PAD);
      const blob = await new Promise((res) => out.toBlob(res, "image/webp", 0.86));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { w: out.width, h: out.height, b64: btoa(s) };
    }, { a, WK, PAD, COL });
    const buf = Buffer.from(r.b64, "base64");
    fs.writeFileSync(path.join(OUT_DIR, id + ".webp"), buf);
    baked[id] = { file: id + ".webp", w: r.w, h: r.h, kb: WK, pad: PAD, flame: flameOn(id), tone: TONE_ON };
    console.log(`baked ${id}.webp ${r.w}×${r.h} ${(buf.length / 1024).toFixed(0)} KB`);
  }
  await browser.close();
}

// —— 3. 生成 figures_baked.js（取景 + 烘焙图尺寸）——
const all = {};
for (const id of Object.keys(FIGURES)) {
  const b = baked[id] || old[id];
  if (!b) { console.log("跳过 " + id + "（还没烘焙过）"); continue; }
  all[id] = { file: b.file, w: b.w, h: b.h, kb: b.kb, pad: b.pad, fit: fits[id] };
  if (b.flame) all[id].flame = true;
  if (b.tone) all[id].tone = true;
}
fs.writeFileSync(GEN, "/* 生成文件，勿手改：node tools/cards_bake.mjs（读 figures.js 的取景读数 + 源图，出 assets/cards/<id>.webp）。\n" +
  " * w / h = 烘焙图像素；kb = 烘焙图 / 源图；pad = 四周透明边（烘焙图像素）；fit = 出框取景 {k 眼—下巴卡面像素, ex, ey 两眼中点落点}。 */\n" +
  "export const BAKED = Object.freeze(" + JSON.stringify(all, null, 1) + ");\n");
console.log("写入", path.relative(ROOT, GEN), Object.keys(all).length, "张");
process.exit(0);
