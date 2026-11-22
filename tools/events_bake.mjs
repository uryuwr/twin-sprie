// 事件插画烘焙（选角与局内页背景 · 事件插画，美术策划 2026-11-21）
// 源图：doc/twin-spire/art/事件_v1/event_<key>_alpha.png（透明底主体，已验收）→ assets/events/<key>.webp（+ 星舟页横幅 crashedShip_banner.webp）。
// 用法（工程根目录）：node tools/events_bake.mjs
// 做什么（同 tools/cards_bake.mjs 的离线思路，按显示尺寸 × 2 出图）：
//   主体按 α 包围盒等比放进显示框（底边对齐、水平居中）→ 环境染色（白瓷 × 穹顶低 30%，与卡图同一口径）→ 朝光一侧（左上）轮廓光
//   → 只沿 α 外轮廓的深靛影晕 → 底部接触阴影（压扁的径向椭圆）。toBlob('image/webp', 0.86)；经 tools/slot.mjs 槽位锁开无头 Chromium。
// 颜色：tools/bg_palette.json（白瓷 / 穹顶母版低 / 边缘光）+ src/ui/tokens.css（--indigo），现读不手抄。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.resolve(ROOT, "..", "doc", "twin-spire", "art", "事件_v1");
const OUT = path.join(ROOT, "assets", "events");
fs.mkdirSync(OUT, { recursive: true });

const KEYS = ["windBeast", "sporeRing", "twinMoonTide", "meteorCrater", "lifePod", "echoCave", "brokenBridge", "skyEye", "behemothCore", "tokenExchange", "vendorBot", "lostChild", "chubiGlitch", "ambush", "crashedShip"];
const JOBS = KEYS.map((k) => ({ key: k, out: k, w: 520, h: 440 }));   // 事件页左侧主视觉框（设计像素）
JOBS.push({ key: "crashedShip", out: "crashedShip_banner", w: 380, h: 200 });   // 开局"坠毁的星舟"页顶部横幅
// 第二幕事件插画（第二幕技术美术 2026-11-21）：源图在 art/第二幕_v1/a2_event_<键>.png；灯烬雨先去掉残留的深靛夜空块（work/act2_art/dekey.mjs → work/act2_art/clean/）
const A2 = path.resolve(ROOT, "..", "doc", "twin-spire", "art", "第二幕_v1"), A2C = path.join(ROOT, "work", "act2_art", "clean");
for (const k of ["lanternRiddle", "oldDepot", "balanceCourt", "twinTowers", "dawnRecruit", "emberRain"]) {
  const c = path.join(A2C, `a2_event_${k}.png`);
  JOBS.push({ key: k, out: k, w: 520, h: 440, src: fs.existsSync(c) ? c : path.join(A2, `a2_event_${k}.png`) });
}
// 第三幕事件插画（第三幕技术美术接入 2026-11-22）：源图在 art/第三幕_v1/a3_event_<键>.png（透明底主体，验收干净，不用去底）
const A3 = path.resolve(ROOT, "..", "doc", "twin-spire", "art", "第三幕_v1");
for (const k of ["iceLight", "frozenPod", "caveDinner", "darkFishing", "vegaRecording", "lanDive"]) JOBS.push({ key: k, out: k, w: 520, h: 440, src: path.join(A3, `a3_event_${k}.png`) });
// 终幕事件插画（终幕技术美术接入 2026-11-22）：art/终幕_v1/a4_event_<键>.png（透明底主体）；事件页只用镜子，其余三张给剧情插画（subject 取景）
const A4 = path.resolve(ROOT, "..", "doc", "twin-spire", "art", "终幕_v1");
for (const k of ["pathEnd", "legacyVault", "lastNight", "mirror"]) JOBS.push({ key: k, out: k, w: 520, h: 440, src: path.join(A4, `a4_event_${k}.png`) });
// 兜底插画（内容 / 美术接入岗 2026-11-22）：还没生专属图的事件，先借同幕已验收的敌人 / NPC 生图主体，同一烘焙 → assets/events/fb_<键>.webp。
// 键与 src/run/ui/event_art.js 的 FB_* 一致；专属图生成后：源图加进上面各幕的列表、EVENT_ART_KEY 补 id、删掉 EVENT_ART_FALLBACK 里那条和不再用的 fb_ 文件（dist_assets_check 会报没引用的文件）。
// bust：半身像（下沿是裁断的身体）不画接触阴影，改成下沿 22% 渐隐。
const FB = {
  wardenPuppet: [A2, "a2_enemy_guard"], soren: [A2, "a2_npc_soren"], merchant2: [A2, "a2_npc_merchant", true], mahe: [A2, "a2_npc_mahe", true],
  hauler: [A2, "a2_elite_hauler"], apprentice: [A2, "a2_enemy_apprentice"],
  trader3: [A3, "a3_npc_trader", true], anchor7: [A3, "a3_elite_anchor7"], eel: [A3, "a3_enemy_eel"],
};
for (const [k, [dir, f, bust]] of Object.entries(FB)) JOBS.push({ key: "fb_" + k, out: "fb_" + k, w: 520, h: 440, src: path.join(dir, f + ".png"), bust: !!bust });
const X = 2;
// 只烘部分：node tools/events_bake.mjs <out 键…>（不给 = 全部）
const WANT = process.argv.slice(2);

const PAL = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "bg_palette.json"), "utf8"));
const tokens = fs.readFileSync(path.join(ROOT, "src", "ui", "tokens.css"), "utf8");
const tok = (n) => { const m = tokens.match(new RegExp(n.replace(/-/g, "\\-") + "\\s*:\\s*([^;]+);")); if (!m) throw new Error("tokens.css 里没有 " + n); return m[1].trim(); };
const COL = { porc: PAL.global["白瓷"], domeLow: PAL.global["穹顶母版低"], rim: PAL.global["边缘光"], ink: tok("--indigo") };

const { acquireSlot, chromeExe } = await import(pathToFileURL(path.join(ROOT, "tools", "slot.mjs")).href);
const { chromium } = await import("playwright-core");
await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
const page = await browser.newPage();
await page.route("http://bake.local/**", (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>bake</title>" });
  const jm = u.pathname.match(/^\/job\/(\d+)$/);   // 带绝对路径 src 的任务
  const f = jm ? JOBS[+jm[1]].src : path.join(SRC, decodeURIComponent(u.pathname.slice(1)));
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ contentType: "image/png", body: fs.readFileSync(f) });
});
await page.goto("http://bake.local/");
for (const [ji, j] of JOBS.entries()) {
  if (WANT.length && !WANT.includes(j.out)) continue;
  const file = j.src ? null : `event_${j.key}_alpha.png`;
  if (!fs.existsSync(j.src || path.join(SRC, file))) { console.log("缺源图，跳过", j.src || file); continue; }
  const url = j.src ? "/job/" + ji : "/" + encodeURIComponent(file);
  const r = await page.evaluate(async ({ j, url, X, COL }) => {
    const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
    const hx = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const im = new Image(); im.src = url; await im.decode();
    // α 包围盒
    const sw = im.naturalWidth, sh = im.naturalHeight, probe = mk(sw, sh), pc = probe.getContext("2d"); pc.drawImage(im, 0, 0);
    const a = pc.getImageData(0, 0, sw, sh).data; let x0 = sw, y0 = sh, x1 = 0, y1 = 0;
    for (let y = 0; y < sh; y += 2) for (let x = 0; x < sw; x += 2) if (a[(y * sw + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const W = j.w * X, H = j.h * X, PADX = 16 * X, SHH = 26 * X;            // 四周留边给影晕；底部留接触阴影
    const bw = x1 - x0, bh = y1 - y0, k = Math.min((W - PADX * 2) / bw, (H - PADX - SHH) / bh);
    const dw = bw * k, dh = bh * k, dx = (W - dw) / 2, dy = H - SHH - dh;
    const base = mk(W, H), b = base.getContext("2d"); b.imageSmoothingQuality = "high";
    b.drawImage(im, x0, y0, bw, bh, dx, dy, dw, dh);
    // 环境染色
    const p = hx(COL.porc), d = hx(COL.domeLow), amb = `rgb(${p.map((v, i) => Math.round(v + (d[i] - v) * 0.3)).join(",")})`;
    const t = mk(W, H), tc = t.getContext("2d");
    tc.drawImage(base, 0, 0); tc.globalCompositeOperation = "multiply"; tc.fillStyle = amb; tc.fillRect(0, 0, W, H);
    tc.globalCompositeOperation = "destination-in"; tc.drawImage(base, 0, 0);
    // 左上轮廓光
    const RW = 4 * X, rim = mk(W, H), rc = rim.getContext("2d");
    rc.drawImage(base, 0, 0); rc.globalCompositeOperation = "source-in"; rc.fillStyle = COL.rim; rc.fillRect(0, 0, W, H);
    rc.globalCompositeOperation = "destination-out"; rc.drawImage(base, 0.6 * RW, 0.8 * RW);
    tc.globalCompositeOperation = "source-atop"; tc.globalAlpha = 0.75; tc.filter = `blur(${1.2 * X}px)`; tc.drawImage(rim, 0, 0); tc.filter = "none"; tc.globalAlpha = 1;
    // 合成：接触阴影 → 深靛影晕 → 主体
    const sil = mk(W, H), sc = sil.getContext("2d");
    sc.drawImage(base, 0, 0); sc.globalCompositeOperation = "source-in"; sc.fillStyle = COL.ink; sc.fillRect(0, 0, W, H);
    const out = mk(W, H), o = out.getContext("2d");
    const cy = dy + dh - 6 * X, rx = dw * 0.46, ry = Math.max(10 * X, dh * 0.07);
    if (!j.bust) {
      o.save(); o.translate(W / 2, cy); o.scale(1, ry / rx);
      const g = o.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, "rgba(16,19,44,.55)"); g.addColorStop(0.6, "rgba(16,19,44,.28)"); g.addColorStop(1, "rgba(16,19,44,0)");
      o.fillStyle = g; o.beginPath(); o.arc(0, 0, rx, 0, Math.PI * 2); o.fill(); o.restore();
    }
    o.globalAlpha = 0.45; o.filter = `blur(${8 * X}px)`; o.drawImage(sil, 0, 3 * X); o.filter = "none";
    o.globalAlpha = 1; o.drawImage(t, 0, 0);
    if (j.bust) {   // 半身像：下沿裁断处渐隐，不留硬边
      const f0 = dy + dh * 0.78, fg = o.createLinearGradient(0, f0, 0, dy + dh);
      fg.addColorStop(0, "rgba(0,0,0,0)"); fg.addColorStop(1, "rgba(0,0,0,1)");
      o.globalCompositeOperation = "destination-out"; o.fillStyle = fg; o.fillRect(0, f0, W, H - f0); o.globalCompositeOperation = "source-over";
    }
    const blob = await new Promise((res) => out.toBlob(res, "image/webp", 0.86));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { w: W, h: H, b64: btoa(s) };
  }, { j, url, X, COL });
  const buf = Buffer.from(r.b64, "base64");
  fs.writeFileSync(path.join(OUT, j.out + ".webp"), buf);
  console.log(`baked ${j.out}.webp ${r.w}×${r.h} ${(buf.length / 1024).toFixed(0)} KB`);
}
await browser.close();
process.exit(0);
