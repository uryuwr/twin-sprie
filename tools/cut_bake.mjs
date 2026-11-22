// 过场插画烘焙（第二幕技术美术 2026-11-21）：16:9 不透明过场图（doc/twin-spire/art）→ assets/story/cut/<键>.webp。
// 用法（工程根目录）：node tools/cut_bake.mjs [键…]（不给键 = 全部）
// 尺寸：剧情演出的过场插画页按 cover 铺满 1600×900 设计像素、6.4 秒轻推镜（src/story/assets.js ART，fit: 'cover'），
//   推镜到 1.06 倍时 1600×1.06 ≈ 1700 设计像素宽；高分屏 DPR 1.25 下约 2100 设备像素 → 统一出 1920×1080（源图本来就是 1920×1080，只做等比 cover 裁切 + 重编码）。
// 编码：webp q0.82（本机没有 webp 编码器，走 tools/slot.mjs 槽位锁 + 无头 Chromium 的 canvas.toBlob，同 story_bake / events_bake）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ART = path.resolve(ROOT, "..", "doc", "twin-spire", "art");
const OUT = path.join(ROOT, "assets", "story", "cut");
fs.mkdirSync(OUT, { recursive: true });

const W = 1920, H = 1080, Q = 0.82;
/** 键 = src/story/assets.js 的 ART 键（剧本 CUT('<键>')）。 */
const JOBS = [
  { out: "a2_cut_landing", file: "第二幕_v1/a2_cut_landing.png" },    // 第二幕着陆（剧本 a2.land）
  { out: "a2_cut_gateOpen", file: "第二幕_v1/a2_cut_gateOpen.png" },  // 幕末开门（剧本 a2.worm）
  { out: "a1_cut_pathCrash", file: "第一幕_v1/a1_cut_pathCrash.png" },   // 第一幕开场坠落（剧本 a1.open 的 a1_crash；剧情美术接入岗 2026-11-21）
  { out: "a1_cut_skyEyeOpen", file: "第一幕_v1/a1_cut_skyEyeOpen.png" }, // 幕末天眼睁开（剧本 a1.worm 的 a1_skyEye）
  { out: "a3_cut_landing", file: "第三幕_v1/a3_cut_landing.png" },    // 第三幕着陆：冰面上的信标（剧本 a3.land；第三幕技术美术接入 2026-11-22）
  { out: "a3_cut_breakIce", file: "第三幕_v1/a3_cut_breakIce.png" },  // 合体技破冰、光照进暗海（剧本 a3.worm）
  { out: "a4_end_homeward", file: "终幕_v1/a4_end_homeward_skyfill.png" },   // 结局「归途」（生图天空是透明的，work/final_art/skyfill.mjs 垫了程序晨空；终幕技术美术接入 2026-11-22）
  { out: "a4_end_twinThread", file: "终幕_v1/a4_end_twinThread.png" },        // 结局「双股」
  { out: "a4_end_promise", file: "终幕_v1/a4_end_promise.png" },              // 结局「约定」
  { out: "a4_end_ensemble", file: "终幕_v1/a4_end_ensemble_v2.png" },         // 片尾群像（v2 节点 node_5tz0t80c7p；终幕技术美术 2026-11-22）
];
const want = process.argv.slice(2);
const jobs = want.length ? JOBS.filter((j) => want.includes(j.out)) : JOBS;
if (!jobs.length) { console.error("没有匹配的键：" + want.join(" ")); process.exit(2); }

const { acquireSlot, chromeExe } = await import(pathToFileURL(path.join(ROOT, "tools", "slot.mjs")).href);
const { chromium } = await import("playwright-core");
await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
const page = await browser.newPage();
await page.route("http://bake.local/**", (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>bake</title>" });
  const f = path.join(ART, decodeURIComponent(u.pathname.slice(1)));
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ contentType: "image/png", body: fs.readFileSync(f) });
});
await page.goto("http://bake.local/");
for (const j of jobs) {
  if (!fs.existsSync(path.join(ART, j.file))) { console.log("缺源图，跳过", j.file); continue; }
  const r = await page.evaluate(async ({ j, W, H, Q }) => {
    const im = new Image(); im.src = "/" + j.file.split("/").map(encodeURIComponent).join("/"); await im.decode();
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { alpha: false }); g.imageSmoothingQuality = "high";
    const k = Math.max(W / im.naturalWidth, H / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
    g.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const blob = await new Promise((res) => c.toBlob(res, "image/webp", Q));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { b64: btoa(s), sw: im.naturalWidth, sh: im.naturalHeight };
  }, { j, W, H, Q });
  const buf = Buffer.from(r.b64, "base64");
  fs.writeFileSync(path.join(OUT, j.out + ".webp"), buf);
  console.log(`baked cut/${j.out}.webp ${W}×${H}（源 ${r.sw}×${r.sh}）${(buf.length / 1024).toFixed(0)} KB`);
}
await browser.close();
process.exit(0);
