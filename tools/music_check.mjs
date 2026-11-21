// 程序配乐自检：无头 Chromium（--mute-audio，不出声）打开试听页 doc/twin-spire/audio/程序配乐_v1/，
// 逐首离线渲染全部曲目（与游戏同一份 music_bank），检查：削波（峰值 ≥ −1 dBFS）、静音、循环接缝（music_bank.loopSeam / loopStep：循环段末样本与预卷末样本之差 ÷ 相邻样本差均值 ≤ 1，或这一步台阶 ≤ −60 dBFS）、
// 响度落在目标附近（RMS −20 dBFS ± 3，短乐句只查峰值）、主线程最长一段 ≤ 60 ms、长任务、页面报错；再量停止后 3 秒的待机主线程。
// 用法（工程根目录）：node tools/music_check.mjs [../doc/twin-spire/audio/程序配乐_v1]
// 占一个浏览器槽位；约 1–2 分钟（渲染在音频线程上，一次一首）。结果：work/audio/music_check.json / .md。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe } from "./slot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2] || path.join(ROOT, "..", "doc", "twin-spire", "audio", "程序配乐_v1");
const url = pathToFileURL(path.resolve(dir, "index.html")).href;
const outDir = path.join(ROOT, "work", "audio");
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.join(ROOT, "work", "shots"), { recursive: true });

await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
let fail = 0, pass = 0;
const FAIL = (m) => { fail++; console.log("FAIL " + m); };
const OK = (cond, m) => { if (cond) pass++; else FAIL(m); };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push("[pageerror] " + e.message));
  page.on("console", (m) => m.type() === "error" && errs.push("[console] " + m.text()));
  await page.addInitScript(() => {
    window.__long = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch (e) { /* 不支持 */ }
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true);
  await page.click("#all");   // 真实点击：建 AudioContext 并开始逐首渲染
  await page.waitForFunction(() => document.querySelector("#status").textContent === "自检完成", null, { timeout: 300000, polling: 1000 });
  const rows = await page.evaluate(() => window.__musicCheck());
  const long = await page.evaluate(() => window.__long.slice());
  // 播放一首循环 → 停止 → 3 秒待机主线程
  await page.click('[data-play="battle"]');
  await page.waitForTimeout(1500);
  await page.click("#stop");
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const m0 = (await cdp.send("Performance.getMetrics")).metrics.find((x) => x.name === "TaskDuration").value;
  await page.waitForTimeout(3000);
  const m1 = (await cdp.send("Performance.getMetrics")).metrics.find((x) => x.name === "TaskDuration").value;
  const idlePct = ((m1 - m0) / 3) * 100;
  await page.screenshot({ path: path.join(ROOT, "work", "shots", "music_v1_1280x720.png") });

  const md = ["| 曲目 | 层 | 时长 s | 渲染 ms | 峰值 dBFS | RMS dBFS | 接缝误差 | 接缝台阶 dBFS | 首尾跳变比（参考）| 增益 dB | 主线程最长 ms |", "|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const r of rows) {
    md.push(`| ${r.name} | ${r.layer} | ${r.len} | ${r.ms} | ${r.peakDb} | ${r.rmsDb} | ${typeof r.seam === "number" ? +r.seam.toFixed(3) : r.seam} | ${r.stepDb} | ${r.step} | ${r.gainDb} | ${r.mainMax} |`);
    OK(!r.silent, `${r.id}/${r.layer} 静音`);
    OK(r.peakDb < -1, `${r.id}/${r.layer} 削波：峰值 ${r.peakDb} dBFS ≥ −1`);
    const oneShot = r.id === "win" || r.id === "lose";
    if (!oneShot) OK(r.seam <= 1 || r.stepDb <= -60, `${r.id}/${r.layer} 循环接缝：误差比 ${r.seam} > 1 且台阶 ${r.stepDb} dBFS > −60（接回开头可能咔哒）`);
    if (!oneShot && r.layer === "base") OK(Math.abs(r.rmsDb + 20) <= 3 || r.peakDb > -1.6, `${r.id} 响度 ${r.rmsDb} dBFS 偏离目标 −20 ± 3（且没被峰值封顶）`);
    OK(r.mainMax <= 60, `${r.id}/${r.layer} 主线程一段 ${r.mainMax} ms > 60`);
  }
  OK(rows.length >= 15, `曲目数 ${rows.length} < 15`);
  OK(idlePct < 1, `停止后待机主线程 ${idlePct.toFixed(2)}% ≥ 1%`);
  OK(!errs.length, "页面报错：" + errs.join(" / "));
  const summary = { url, rows, longTasks: long, idlePct: +idlePct.toFixed(3), errors: errs };
  fs.writeFileSync(path.join(outDir, "music_check.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(outDir, "music_check.md"), md.join("\n") + `\n\n长任务（≥ 50 ms）：${long.length ? long.join(", ") + " ms" : "无"}；停止后 3 秒待机主线程 ${idlePct.toFixed(2)}%\n`);
  console.log(md.join("\n"));
  console.log(`长任务：${long.length ? long.join(", ") + " ms" : "无"}；待机主线程 ${idlePct.toFixed(2)}%`);
} finally {
  await browser.close();
}
console.log(`${fail ? "FAIL" : "PASS"} 程序配乐自检：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
