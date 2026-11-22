// 剧情立绘烘焙（剧情演出岗 2026-11-21）：源图（doc/twin-spire/art，透明底 PNG）→ assets/story/*.webp。
// 用法（工程根目录）：node tools/story_bake.mjs [键…]（不给键 = 全部）
// 取景只认"眼—下巴"（UI 方法论 §14，同 tools/select_bake.mjs）：每张源图记两眼中点 eye = [x, y]、下巴 chin（源图像素，grid_crop 网格图读数，±10px），
//   缩放 s = K / (chin − eye.y)，两眼中点落在立绘框的 (eyeX, eyeY)。同一角色的几张表情 K / 落点相同 → 换表情时头一样大、眼睛同高。
// 立绘框 = src/story/assets.js FRAME（400×480 设计像素，烘焙 ×2）。没有脸的（啾比）按 alpha 包围盒等比放进框（fit）。
// 出图走 tools/slot.mjs 槽位锁 + 无头 Chromium 的 canvas.toBlob('image/webp')（本机没有 webp 编码器；同 select_bake / cards_bake）。
// 染色版源图（露缇亚银白发，tools/hair_recolor.mjs，2026-11-21）：源图同目录有 <原名>_silver.png 就用它（同 cards_bake 的接法）；
//   --no-silver 一律用原图（回退金发：node tools/story_bake.mjs --no-silver lutia_happy …）。取景读数对原图和 _silver 通用（染色不动 α 和尺寸）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ART = path.resolve(ROOT, "..", "doc", "twin-spire", "art");
const OUT = path.join(ROOT, "assets", "story");
fs.mkdirSync(OUT, { recursive: true });

const FRAME = { w: 400, h: 480, ax: 200, ay: 170, K: 90 };   // 与 src/story/assets.js FRAME 一致（单测核对）
const X = 2;
/* 源图读数（2026-11-21，work/story/w_*.png 网格图读的：两眼中点、下巴最低点） */
const JOBS = [
  { out: "rin_calm", file: "角色_凛_v1/expressions/calm.png", eye: [855, 552], chin: 750 },
  { out: "rin_resolute", file: "角色_凛_v1/expressions/resolute.png", eye: [661, 477], chin: 692 },
  { out: "rin_happy", file: "角色_凛_v1/expressions/happy.png", eye: [813, 483], chin: 714 },
  { out: "rin_hurt", file: "角色_凛_v1/expressions/hurt.png", eye: [822, 485], chin: 710 },
  { out: "rin_surprised", file: "角色_凛_v1/expressions/surprised.png", eye: [853, 485], chin: 710 },
  { out: "rin_worried", file: "角色_凛_v1/expressions/worried.png", eye: [660, 537], chin: 752 },
  { out: "lutia_happy", file: "角色_v1/lutia/lutia_face_happy.png", eye: [768, 493], chin: 707 },        // v2 定稿
  { out: "lutia_resolute", file: "角色_v1/lutia/lutia_face_resolute.png", eye: [693, 518], chin: 721 },  // v2 定稿
  { out: "lutia_surprised", file: "角色_v1/lutia/lutia_face_surprised.png", eye: [777, 560], chin: 836 },
  { out: "lutia_hurt", file: "角色_v1/lutia/lutia_face_hurt.png", eye: [814, 553], chin: 793 },
  { out: "gunner_smug", file: "角色_v1/gunner/gunner_face_smug.png", eye: [764, 650], chin: 829 },
  { out: "gunner_tsundere", file: "角色_v1/gunner/gunner_face_tsundere.png", eye: [657, 604], chin: 757 },
  { out: "gunner_surprised", file: "角色_v1/gunner/gunner_face_surprised.png", eye: [686, 718], chin: 921 },
  { out: "gunner_hurt", file: "角色_v1/gunner/gunner_face_hurt.png", eye: [743, 604], chin: 771 },
  { out: "nova_calm", file: "角色_v1/nova/nova_full_01.png", eye: [687, 166], chin: 238 },               // 只有全身立绘：从全身图裁胸像（放大约 3.8 倍，偏软；表情图到位后替换）
  { out: "chubi", file: "事件_v1/event_chubiGlitch_alpha.png", fit: { box: [135, 291, 1419, 1229], w: 330, cx: 200, cy: 260 } },
  { out: "npc_windChild", file: "事件_v1/event_lostChild_alpha.png", eye: [843, 371], chin: 437, K: 74 },   // 牧风人孩子（事件插画借来当占位立绘；孩子的头小一号）
  // 第二幕 NPC（第二幕技术美术 2026-11-21，work/act2_art/shots/f_*.png 网格图读数）
  { out: "npc_soren", file: "第二幕_v1/a2_npc_soren.png", eye: [561, 226], chin: 306 },               // 全身立绘裁胸像（放大约 2.3 倍）
  { out: "npc_soren_happy", file: "第二幕_v1/a2_npc_soren_happy.png", eye: [719, 556], chin: 850 },   // 表情图比立绘近约 3.7 倍，按同一 K 归一
  { out: "npc_soren_worried", file: "第二幕_v1/a2_npc_soren_worried.png", eye: [694, 614], chin: 862 },
  { out: "npc_mahe", file: "第二幕_v1/a2_npc_mahe.png", eye: [610, 436], chin: 614 },
  { out: "npc_merchant2", file: "第二幕_v1/a2_npc_merchant.png", eye: [683, 478], chin: 645 },        // 下巴取下颌线（胡子再往下约 5 px）
  { out: "npc_lampbearer", file: "第二幕_v1/a2_npc_lampbearer_bust.png", eye: [551, 674], chin: 827 },
  // 第一幕剧情美术（剧情美术接入岗 2026-11-21，work/pull_a1story/grid/*.png 网格图读数）
  { out: "lutia_calm", file: "角色_v1/lutia/lutia_face_calm.png", eye: [768, 493], chin: 707 },       // 与开心 v2 身体逐像素重合（平移 0,0）→ 直接用开心的取景，换表情时身体不动
  { out: "lutia_worried", file: "角色_v1/lutia/lutia_face_worried.png", eye: [727, 510], chin: 726 },  // 重摆了姿势（头右倾），单独读数
  { out: "gunner_happy", file: "角色_v1/gunner/gunner_face_happy.png", eye: [764, 650], chin: 829 },   // 菲尔三张与得意身体逐像素重合 → 全用得意的取景
  { out: "gunner_resolute", file: "角色_v1/gunner/gunner_face_resolute.png", eye: [764, 650], chin: 829 },   // 节点 a1_face_gunner_firm（坚定）
  { out: "gunner_worried", file: "角色_v1/gunner/gunner_face_worried.png", eye: [764, 650], chin: 829 },
  { out: "npc_windElder", file: "第一幕_v1/a1_npc_elder.png", eye: [681, 375], chin: 578 },           // 牧风人长老
  { out: "npc_windTrader", file: "第一幕_v1/a1_npc_chimeMerchant.png", eye: [588, 502], chin: 655 },  // 风铃商人（头左倾，下巴取最低点）
  // 第三幕 NPC（第三幕技术美术接入 2026-11-22，work/act3_art/shots/g_*.png 网格图读数）
  { out: "npc_lan", file: "第三幕_v1/a3_npc_lan.png", eye: [650, 301], chin: 375 },                   // 全身立绘裁胸像（放大约 2.4 倍，偏软；开心 / 惊讶是近景表情图）
  { out: "npc_lan_happy", file: "第三幕_v1/a3_npc_lan_happy.png", eye: [704, 534], chin: 760 },       // 闭眼笑：眼取闭合的睫毛线
  { out: "npc_lan_surprised", file: "第三幕_v1/a3_npc_lan_surprised.png", eye: [646, 514], chin: 736 },
  { out: "npc_ige", file: "第三幕_v1/a3_npc_ige.png", eye: [658, 436], chin: 562 },                   // 下巴取胡子里的下颌（胡子再往下约 40 px）
  { out: "npc_trader3", file: "第三幕_v1/a3_npc_trader.png", eye: [488, 536], chin: 690 },
  { out: "npc_vegaRec", file: "第三幕_v1/a3_npc_vega_holo.png", eye: [656, 338], chin: 490 },          // 全息感由剧情播放器叠扫描线（NPC.holo）
  { out: "npc_hawk", file: "第三幕_v1/a3_npc_hawk_bust.png", eye: [600, 346], chin: 510 },            // 剧情用半身（战斗里的霍克是首领演员）
  { out: "npc_frostHunter", file: "第三幕_v1/a3_enemy_hunter.png", eye: [735, 372], chin: 465 },      // 敌人生图裁胸像（放大约 1.9 倍）
  // 终幕 NPC（终幕技术美术接入 2026-11-22，work/final_art/shots/g_vega*.png 网格图读数）
  { out: "npc_vega", file: "终幕_v1/a4_npc_vega.png", eye: [610, 456], chin: 660 },                   // 恢复后半身（第三幕录音是 npc_vegaRec，同一外观）
  { out: "npc_vega_smile", file: "终幕_v1/a4_npc_vega_smile.png", eye: [716, 516], chin: 750 },       // 释然微笑
  { out: "npc_vega_surprised", file: "终幕_v1/a4_npc_vega_surprised.png", eye: [764, 600], chin: 900 },
];
const args = process.argv.slice(2);
const NO_SILVER = args.includes("--no-silver");
const want = args.filter((a) => !a.startsWith("--"));
const jobs = (want.length ? JOBS.filter((j) => want.includes(j.out)) : JOBS).map((j) => {
  const sv = j.file.replace(/\.png$/i, "_silver.png");
  return !NO_SILVER && fs.existsSync(path.join(ART, sv)) ? { ...j, file: sv } : j;
});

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
  const r = await page.evaluate(async ({ j, F, X }) => {
    const im = new Image(); im.src = "/" + j.file.split("/").map(encodeURIComponent).join("/"); await im.decode();
    const W = F.w * X, H = F.h * X;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    let k, dx, dy;
    if (j.fit) {
      const [x0, y0, x1, y1] = j.fit.box;
      k = (j.fit.w / (x1 - x0)) * X;
      dx = j.fit.cx * X - ((x0 + x1) / 2) * k; dy = j.fit.cy * X - ((y0 + y1) / 2) * k;
    } else {
      k = ((j.K || F.K) / (j.chin - j.eye[1])) * X;
      dx = F.ax * X - j.eye[0] * k; dy = F.ay * X - j.eye[1] * k;
    }
    g.drawImage(im, dx, dy, im.naturalWidth * k, im.naturalHeight * k);
    // 底边渐隐：半身图被框的下沿（或源图自己的下沿）切开，渐隐后叠在对话框上不露硬边
    const end = Math.min(H, dy + im.naturalHeight * k), st = end - H * 0.14;
    g.globalCompositeOperation = "destination-out";
    const gr = g.createLinearGradient(0, st, 0, end);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,1)");
    g.fillStyle = gr; g.fillRect(0, st, W, H - st);
    // 左右 / 上沿渐隐：长发、双马尾会被框的竖边切出一条直线（舞台上读成"一张方形贴图"），渐隐成柔边
    const fx = W * 0.14, fy = H * 0.06;
    const gl = g.createLinearGradient(0, 0, fx, 0); gl.addColorStop(0, "rgba(0,0,0,1)"); gl.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gl; g.fillRect(0, 0, fx, H);
    const grr = g.createLinearGradient(W - fx, 0, W, 0); grr.addColorStop(0, "rgba(0,0,0,0)"); grr.addColorStop(1, "rgba(0,0,0,1)"); g.fillStyle = grr; g.fillRect(W - fx, 0, fx, H);
    const gt = g.createLinearGradient(0, 0, 0, fy); gt.addColorStop(0, "rgba(0,0,0,1)"); gt.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gt; g.fillRect(0, 0, W, fy);
    const blob = await new Promise((res) => c.toBlob(res, "image/webp", 0.86));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let str = ""; for (let i = 0; i < buf.length; i += 0x8000) str += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { w: W, h: H, b64: btoa(str), k: +(k / X).toFixed(3) };
  }, { j, F: FRAME, X });
  const buf = Buffer.from(r.b64, "base64");
  fs.writeFileSync(path.join(OUT, j.out + ".webp"), buf);
  console.log(`baked ${j.out}.webp ${r.w}×${r.h} ${(buf.length / 1024).toFixed(0)} KB（源图缩放 ${r.k}）${j.file.endsWith("_silver.png") ? " ← 染色版 " + path.basename(j.file) : ""}`);
}
await browser.close();
process.exit(0);
