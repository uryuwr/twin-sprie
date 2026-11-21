// 程序音效小样自检：在无头 Chromium 里真实点击开始，跑完三套音色的预渲染，记录耗时、每个缓冲的时长 / 峰值 / RMS / 短时响度，
// 检查削波（峰值 ≥ −1 dBFS）、静音缓冲、环境循环接缝、并发限制、待机 CPU 与 AudioContext 自动挂起。
// 用法：node tools/audio_check.mjs ../doc/twin-spire/audio/程序音效_v1 [--runs=2]
// 占一个浏览器槽位（全机最多两个浏览器）；--mute-audio：不会从扬声器出声。结果写 work/audio/audio_check.json，并打印 markdown 摘要。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe } from "./slot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2];
if (!dir) { console.log("用法：node tools/audio_check.mjs <小样目录> [--runs=2]"); process.exit(1); }
const runs = +((process.argv.find((a) => a.startsWith("--runs=")) || "--runs=2").split("=")[1]);
const url = pathToFileURL(path.resolve(dir, "index.html")).href + (process.env.QUERY ? "?" + process.env.QUERY : "");
const outDir = path.join(ROOT, "work", "audio");
fs.mkdirSync(outDir, { recursive: true });

await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
const result = { url, runs: [], errors: [] };
let fail = 0;
const FAIL = (m) => { fail++; console.log("FAIL " + m); };

for (let r = 0; r < runs; r++) {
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
  await page.click("#gate");                                     // 真实点击：满足自动播放限制
  await page.waitForFunction(() => window.__render, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__allThemes, null, { timeout: 60000 });
  const data = await page.evaluate(() => ({ first: window.__render, all: window.__allThemes, long: window.__long.slice() }));

  // 功能：连抽 5 张（同一同步调用里）→ 实际排程间隔；未知名字返回 null；三套连听用 theme 选项
  const fn = await page.evaluate(() => {
    const X = window.__sfx, now = X.context().currentTime;
    const v = [0, 1, 2, 3, 4].map(() => X.play("card.draw"));
    const whens = v.filter(Boolean).map((x) => +(x.when - now).toFixed(3));
    const bad = X.play("no.such.sound");
    const other = !!X.play("bt.detonate", { theme: "arcane" });
    return { drawScheduled: whens, drawDropped: v.filter((x) => !x).length, unknownIsNull: bad === null, crossTheme: other };
  });
  // 连播演示（只检查不报错）
  if (r === 0) await page.screenshot({ path: path.join(ROOT, "work", "shots", "audio_v1_1280x720.png") });
  await page.click("#demo");
  await page.waitForTimeout(13800);
  const demoText = await page.textContent("#last");
  // 关掉环境 → 等自动挂起 → 量待机主线程
  const idle = {};
  await page.evaluate(() => { const b = document.querySelector('[data-amb="fold"]'); if (b.getAttribute("aria-pressed") === "true") b.click(); });
  await page.waitForTimeout(4000);
  idle.state = await page.evaluate(() => window.__sfx.context().state);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const td = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value;
  const t0 = await td(); await page.waitForTimeout(3000);
  idle.mainPct = +((((await td()) - t0) / 3) * 100).toFixed(2);
  const scroll = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 2 || document.documentElement.scrollWidth > innerWidth + 2);
  result.runs.push({ run: r + 1, wallSfx: data.first.wallSfx, wallAll: data.first.wallAll, themes: data.all, longTasks: data.long, fn, idle, scroll, demoText });
  result.errors.push(...errs);
  await page.close();
}
await browser.close();

/* —— 判定与摘要 —— */
const R0 = result.runs[0];
const md = [];
md.push(`| 轮 | 首套音效可播（点击→可播） | 首套全部（含环境） | 长任务（ms） | 连抽 5 张排程（s） | 连播演示 | 待机主线程 | AudioContext | 滚动条 |`);
md.push(`|---|---|---|---|---|---|---|---|---|`);
for (const x of result.runs) md.push(`| ${x.run} | ${Math.round(x.wallSfx)} ms | ${Math.round(x.wallAll)} ms | ${x.longTasks.length ? x.longTasks.join(", ") : "无"} | ${x.fn.drawScheduled.join(" / ")}（丢 ${x.fn.drawDropped}） | ${x.demoText.replace(/^连播结束 · /, "")} | ${x.idle.mainPct}% | ${x.idle.state} | ${x.scroll ? "有!" : "无"} |`);
md.push("");
md.push(`| 音色 | 界面 / 卡牌可播 | 全部音效可播 | 全部完成（含环境） | 离线上下文数 | 主线程累计 / 最长一段 | 缓冲数 | 最高峰值 | 短时响度范围 | 削波 | 静音 |`);
md.push(`|---|---|---|---|---|---|---|---|---|---|---|`);
for (const t of R0.themes) {
  const all = t.items.concat(t.amb);
  const pk = Math.max(...all.map((s) => s.peakDb)), st = t.items.map((s) => s.stDb);
  const clip = all.filter((s) => s.peakDb >= -1), sil = all.filter((s) => s.silent || s.stDb < -60);
  if (clip.length) FAIL(`${t.theme} 削波：${clip.map((s) => s.key).join(", ")}`);
  if (sil.length) FAIL(`${t.theme} 静音：${sil.map((s) => s.key).join(", ")}`);
  const off = t.items.filter((s) => Math.abs(s.stDb - s.target) > 1.5);
  if (off.length) console.log(`NOTE ${t.theme} 未达目标响度（被峰值封顶）：${off.map((s) => `${s.key} ${s.stDb.toFixed(1)}/${s.target}`).join(", ")}`);
  md.push(`| ${t.theme} | ${Math.round(t.ms.early)} ms | ${Math.round(t.ms.sfx)} ms | ${Math.round(t.ms.total)} ms | ${t.ms.batches} | ${Math.round(t.main.total)} / ${t.main.max.toFixed(1)} ms | ${t.items.length} + ${t.amb.length} | ${pk.toFixed(1)} dBFS | ${Math.min(...st).toFixed(1)} … ${Math.max(...st).toFixed(1)} dBFS | ${clip.length} | ${sil.length} |`);
}
md.push("");
md.push(`响度表（${R0.themes.map((t) => t.theme).join(" / ")}；每格 = 时长 s · 峰值 · RMS · 短时，单位 dBFS）`);
md.push("");
md.push(`| 音效 | 目标短时 | ${R0.themes.map((t) => t.theme).join(" | ")} |`);
md.push(`|---|---|${R0.themes.map(() => "---").join("|")}|`);
const keys = R0.themes[0].items.map((s) => s.key).concat(R0.themes[0].amb.map((s) => s.key));
for (const k of keys) {
  const cells = R0.themes.map((t) => { const s = t.items.concat(t.amb).find((x) => x.key === k); return s ? `${s.dur.toFixed(2)} · ${s.peakDb.toFixed(1)} · ${s.rmsDb.toFixed(1)} · ${s.stDb.toFixed(1)}` : "—"; });
  const s0 = R0.themes[0].items.concat(R0.themes[0].amb).find((x) => x.key === k);
  md.push(`| ${s0.label}（${k}） | ${s0.target} | ${cells.join(" | ")} |`);
}
const seams = R0.themes.flatMap((t) => t.amb.map((a) => `${t.theme}/${a.key} ${a.seam.toFixed(2)}`));
md.push("");
md.push(`环境循环接缝（首尾样本跳变 ÷ 相邻样本差均值，≈1 = 与普通相邻样本无异）：${seams.join("，")}`);

for (const x of result.runs) {
  if (x.scroll) FAIL(`第 ${x.run} 轮有滚动条`);
  if (x.idle.state !== "suspended") FAIL(`第 ${x.run} 轮待机后 AudioContext 没有挂起（${x.idle.state}）`);
  if (x.idle.mainPct > 1) FAIL(`第 ${x.run} 轮待机主线程 ${x.idle.mainPct}%`);
  if (!x.fn.unknownIsNull || !x.fn.crossTheme) FAIL(`第 ${x.run} 轮接口检查 ${JSON.stringify(x.fn)}`);
}
if (result.errors.length) FAIL("页面报错：\n  " + result.errors.slice(0, 10).join("\n  "));
fs.writeFileSync(path.join(outDir, "audio_check.json"), JSON.stringify(result, null, 1));
fs.writeFileSync(path.join(outDir, "audio_check.md"), md.join("\n"));
console.log(md.join("\n"));
console.log(fail ? `\nFAIL ${fail} 项` : "\nPASS 全部通过");
process.exit(fail ? 1 : 0);
