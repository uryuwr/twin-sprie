// 草图自检：用 Playwright 打开 file:// 草图，收集报错、截图（1600×900 与 1280×720），测待机 CPU。
// 用法：node tools/sketch_check.mjs <草图目录或 index.html> [...更多]
// 截图保存在 work/shots/sketch_<目录名>_<尺寸>.png。占用与墨途共用的浏览器槽位（全机最多两个浏览器）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe as exe } from "./slot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(ROOT, "work", "shots");
fs.mkdirSync(shots, { recursive: true });

await acquireSlot();

const targets = process.argv.slice(2).map((p) => (p.endsWith(".html") ? p : path.join(p, "index.html")));
const browser = await chromium.launch({ executablePath: exe, headless: true });
let bad = 0;
for (const file of targets) {
  const name = path.basename(path.dirname(file));
  for (const [w, h] of [[1600, 900], [1280, 720]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    page.on("pageerror", (e) => errs.push("[pageerror] " + e.message));
    page.on("console", (m) => m.type() === "error" && errs.push("[console] " + m.text()));
    page.on("requestfailed", (r) => errs.push("[request] " + r.url()));
    await page.goto(pathToFileURL(path.resolve(file)).href);
    await page.waitForTimeout(1500);
    const f = path.join(shots, `sketch_${name}_${w}x${h}.png`);
    await page.screenshot({ path: f });
    let cpu = "";
    if (w === 1600) {
      // 待机 CPU：3 秒内主线程任务耗时占比
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Performance.enable");
      const td = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value;
      const t0 = await td();
      await page.waitForTimeout(3000);
      cpu = ` 待机主线程占用 ${(((await td()) - t0) / 3 * 100).toFixed(1)}%`;
    }
    const scroll = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 2 || document.documentElement.scrollWidth > innerWidth + 2);
    console.log(`${errs.length ? "FAIL" : "PASS"} ${name} ${w}x${h}${cpu}${scroll ? " 有滚动条!" : ""} → ${f}`);
    errs.slice(0, 8).forEach((e) => console.log("   ", e.slice(0, 300)));
    if (errs.length) bad++;
    await page.close();
  }
}
await browser.close();
process.exit(bad ? 1 : 0);
