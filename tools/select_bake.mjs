// 选角 / 头像资源烘焙（页面落地 v1 · 选角与局内页背景，美术策划 2026-11-21）
// 源图（doc/twin-spire/art，透明底 PNG）→ assets/ui/select/*.webp（按显示尺寸 × 2 烘焙，取景已经做好，界面直接按原尺寸贴）。
// 用法（工程根目录）：node tools/select_bake.mjs
// 取景只认"眼—下巴"（UI 方法论 §14，同卡面 figures.js）：每张源图记两眼中点 eye = [x, y]、下巴 chin（源图像素），
//   缩放 s = K / (chin − eye.y)，两眼中点落在 (ax, ay)。同一用途的几张图 K / ax / ay 相同 → 换人时头一样大、眼睛同高。
// 出图走 tools/slot.mjs 槽位锁 + 无头 Chromium 的 canvas.toBlob('image/webp')（本机没有 webp 编码器；同 tools/cards_bake.mjs）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ART = path.resolve(ROOT, "..", "doc", "twin-spire", "art");
const OUT = path.join(ROOT, "assets", "ui", "select");
fs.mkdirSync(OUT, { recursive: true });

/* 源图读数（源图像素；2026-11-21 用 Pillow 网格图读，误差约 ±5px） */
const SRC = {
  lutiaFull: { file: "锚点_v1/anchor_lutia_01_alpha_silver.png", eye: [701, 313], chin: 387 },
  gunnerFull: { file: "角色_v1/gunner/gunner_final.png", eye: [672, 326], chin: 406 },   // 定稿（红短外套）；不用 gunner_final_01_a 旧版
  rinFull: { file: "角色_凛_v1/rin_final.png", eye: [820, 291], chin: 373 },
  rinFace: { file: "角色_凛_v1/expressions/calm.png", eye: [855, 552], chin: 750 },
  novaFull: { file: "角色_v1/nova/nova_full_01.png", eye: [687, 166], chin: 238 },
  lutiaFace: { file: "角色_v1/lutia/lutia_face_happy_silver.png", eye: [800, 468], chin: 705 },   // v2 定稿
  gunnerFace: { file: "角色_v1/gunner/gunner_face_smug.png", eye: [740, 652], chin: 840 },
};
/* 产物：显示尺寸 w×h（设计像素），烘焙 ×2；K = 眼—下巴（显示像素），(ax, ay) = 两眼中点落点（显示像素）。
 * card：选角卡 320×470 的全身取景（头到大腿）；bust：圆形胸像 128×128（选中区 112、地图 / 局内头像徽章 68 都用它缩）。
 * dark：锁定态压暗剪影（只留一点轮廓光）。 */
const CARD = { w: 320, h: 470, K: 30, ax: 160, ay: 92 };
const BUST = { w: 128, h: 128, K: 34, ax: 64, ay: 56 };
const JOBS = [
  { out: "lutia_card", src: "lutiaFull", ...CARD },
  { out: "gunner_card", src: "gunnerFull", ...CARD },
  { out: "rin_card", src: "rinFull", ...CARD },
  { out: "rin_bust", src: "rinFace", ...BUST },
  { out: "nova_card", src: "novaFull", ...CARD, dark: true },
  { out: "lutia_bust", src: "lutiaFace", ...BUST },
  { out: "gunner_bust", src: "gunnerFace", ...BUST },
];
const X = 2;   // 烘焙倍率（DPR 2 / 1600 宽满屏）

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
const meta = {};
for (const j of JOBS) {
  const s = SRC[j.src];
  const r = await page.evaluate(async ({ j, s, X }) => {
    const im = new Image(); im.src = "/" + s.file.split("/").map(encodeURIComponent).join("/"); await im.decode();
    const k = (j.K / (s.chin - s.eye[1])) * X, W = j.w * X, H = j.h * X;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    const dx = j.ax * X - s.eye[0] * k, dy = j.ay * X - s.eye[1] * k;
    g.drawImage(im, dx, dy, im.naturalWidth * k, im.naturalHeight * k);
    if (j.dark) {
      // 压暗剪影：整体压到深靛（留 12% 原色看得出是个人），再沿轮廓加一圈冷白微光
      const sil = document.createElement("canvas"); sil.width = W; sil.height = H;
      const sc = sil.getContext("2d"); sc.drawImage(c, 0, 0); sc.globalCompositeOperation = "source-in"; sc.fillStyle = "#1b2046"; sc.fillRect(0, 0, W, H);
      const rim = document.createElement("canvas"); rim.width = W; rim.height = H;
      const rc = rim.getContext("2d"); rc.drawImage(c, 0, 0); rc.globalCompositeOperation = "source-in"; rc.fillStyle = "#c9d4f2"; rc.fillRect(0, 0, W, H);
      rc.globalCompositeOperation = "destination-out"; rc.drawImage(c, -3, 3);
      g.globalAlpha = 0.88; g.drawImage(sil, 0, 0); g.globalAlpha = 0.55; g.drawImage(rim, 0, 0); g.globalAlpha = 1;
    }
    const blob = await new Promise((res) => c.toBlob(res, "image/webp", 0.86));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let str = ""; for (let i = 0; i < buf.length; i += 0x8000) str += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { w: W, h: H, b64: btoa(str) };
  }, { j, s, X });
  const buf = Buffer.from(r.b64, "base64");
  fs.writeFileSync(path.join(OUT, j.out + ".webp"), buf);
  meta[j.out] = { w: j.w, h: j.h };
  console.log(`baked ${j.out}.webp ${r.w}×${r.h} ${(buf.length / 1024).toFixed(0)} KB`);
}
await browser.close();
process.exit(0);
