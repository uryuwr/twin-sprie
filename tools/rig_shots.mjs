// 骨骼试水页截图自检：一个浏览器、串行；先占槽位锁（tools/slot.mjs，全机最多两个浏览器），跑完即关。
// 用法：node tools/rig_shots.mjs <index.html> <名字=hash>... [--size 1600x900] [--out 目录] [--clip x,y,w,h] [--cpu]
//   每个 名字=hash 截一张 work/shots/rig_<名字>.png；hash 例：tab=stage&act=1&t=0.22&bones=1（页面定格到该帧，不跑循环）
//   --cpu：不带 t 打开页面（循环在跑），用 CDP 量 3 秒主线程占用
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe } from "./slot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(ROOT, "work", "shots");
fs.mkdirSync(shots, { recursive: true });
const argv = process.argv.slice(2);
const file = path.resolve(argv[0]);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const sizeArg = opt("--size", "1600x900"), outDir = path.resolve(opt("--out", shots)), clipArg = opt("--clip", "");
const clip = clipArg ? Object.fromEntries(clipArg.split(",").map(Number).map((v, i) => [["x", "y", "width", "height"][i], v])) : undefined;
fs.mkdirSync(outDir, { recursive: true });
const [W, H] = sizeArg.split("x").map(Number);
const jobs = argv.slice(1).filter((a) => a.includes("=") && !a.startsWith("--") && a !== clipArg);

await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true, args: ["--allow-file-access-from-files"] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  page.on("pageerror", (e) => errs.push("[pageerror] " + e.message));
  page.on("console", (m) => m.type() === "error" && errs.push("[console] " + m.text()));
  page.on("requestfailed", (r) => errs.push("[request] " + r.url()));
  const url = pathToFileURL(file).href;
  for (const j of jobs) {
    const i = j.indexOf("="), name = j.slice(0, i), hash = j.slice(i + 1);
    await page.goto(url + "?r=" + Date.now() + "#" + hash);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
    await page.waitForTimeout(400);
    const pe = await page.evaluate(() => window.__errors);
    const out = path.join(outDir, `rig_${name}.png`);
    await page.screenshot({ path: out, clip });
    console.log(`${errs.length || pe.length ? "FAIL" : "PASS"} ${name} → ${out}`);
    [...errs, ...pe].slice(0, 6).forEach((e) => console.log("   ", String(e).slice(0, 300)));
    if (errs.length || pe.length) bad++;
    errs.length = 0;
  }
  if (argv.includes("--cpu")) {
    await page.goto(url + "?r=" + Date.now());
    await page.waitForFunction(() => window.__ready === true);
    await page.waitForTimeout(1500);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const td = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value;
    const t0 = await td(); await page.waitForTimeout(3000);
    const stat = await page.evaluate(() => document.getElementById("stat").textContent);
    console.log(`CPU 待机循环：主线程占用 ${(((await td()) - t0) / 3 * 100).toFixed(1)}%  页面统计：${stat}`);
    await page.evaluate(() => window.__demo.play(1)); const t1 = await td(); await page.waitForTimeout(720);
    console.log(`CPU 攻击 0.72s：主线程占用 ${(((await td()) - t1) / 0.72 * 100).toFixed(1)}%`);
  }
} finally {
  await browser.close();
}
process.exit(bad ? 1 : 0);
