// 视觉风格 v1 三方向截图：每个方向 × 三页签（bare 模式 1600×900）+ 战斗页悬停一张手牌，再拼三方向同页签对比图。
// 用法：node tools/uistyle_shots.mjs [方向...]（默认 astrolabe porcelain starthread）
// 输出：work/shots/uistyle_<方向>_<页签>.png、uistyle_<方向>_battle_hover.png、uistyle_compare_<页签>.png
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { acquireSlot, chromeExe as exe } from "./slot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.resolve(ROOT, "..", "doc", "twin-spire", "ui", "视觉风格_v1");
const shots = path.join(ROOT, "work", "shots");
fs.mkdirSync(shots, { recursive: true });

const TABS = ["battle", "map", "reward"];
// 各方向的"只留画面"网址 hash 与手牌选择器
const STYLES = {
  astrolabe: { hash: (t) => `#t=${t}&g=0&hv=-1&ui=0`, card: "#scr-battle .hc" },
  porcelain: { hash: (t) => `#tab=${t}&bare=1`, card: "#scr-battle .pc-slot" },
  starthread: { hash: (t) => `#v=${t}&bare=1`, card: "#stage .cd" },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(STYLES);

await acquireSlot();
const browser = await chromium.launch({ executablePath: exe, headless: true });
let bad = 0;
for (const name of names) {
  const st = STYLES[name], url = pathToFileURL(path.join(DIR, name, "index.html")).href;
  for (const t of TABS.concat("battle_hover")) {
    const tab = t === "battle_hover" ? "battle" : t;
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errs = [];
    page.on("pageerror", (e) => errs.push("[pageerror] " + e.message));
    page.on("console", (m) => m.type() === "error" && errs.push("[console] " + m.text()));
    page.on("requestfailed", (r) => errs.push("[request] " + r.url()));
    await page.goto(url + st.hash(tab));
    await page.waitForTimeout(1200);
    let note = "";
    if (t === "battle_hover") {
      const cards = page.locator(st.card);
      const n = await cards.count();
      if (!n) { note = " 找不到手牌!"; bad++; }
      else { // 用真实鼠标移动（locator.hover 会把元素滚进视口，带出 overflow:hidden 容器的滚动偏移）
        const bb = await cards.nth(1).boundingBox();
        await page.mouse.move(bb.x + bb.width / 2, Math.min(bb.y + bb.height / 2, 880));
        await page.waitForTimeout(700); note = ` 悬停第 2/${n} 张`;
        const off = await page.evaluate(() => [...document.querySelectorAll("*")].some((e) => e.scrollTop || e.scrollLeft) || scrollY);
        if (off) { note += " 有滚动偏移!"; bad++; }
      }
    }
    // 图片加载检查：已完成但宽度为 0 的 <img>/<image>
    const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getBoundingClientRect().width).map((i) => i.src.slice(-80)));
    const scroll = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 2 || document.documentElement.scrollWidth > innerWidth + 2);
    const f = path.join(shots, `uistyle_${name}_${t}.png`);
    await page.screenshot({ path: f });
    const ok = !errs.length && !broken.length && !scroll;
    if (!ok) bad++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name} ${t}${note}${scroll ? " 有滚动条!" : ""} → ${f}`);
    errs.concat(broken.map((b) => "[img broken] " + b)).slice(0, 8).forEach((e) => console.log("   ", e.slice(0, 300)));
    await page.close();
  }
}
// 三方向同页签并排对比图（各缩到 800×450）
if (names.length === 3) {
  const page = await browser.newPage({ viewport: { width: 2400, height: 480 } });
  for (const t of TABS) {
    const cells = names.map((n) => `<figure><img src="${pathToFileURL(path.join(shots, `uistyle_${n}_${t}.png`)).href}?${Date.now()}"><figcaption>${n} · ${t}</figcaption></figure>`).join("");
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#111;}body{display:flex}figure{margin:0;width:800px}img{display:block;width:800px;height:450px}figcaption{height:30px;line-height:30px;color:#ddd;font:15px sans-serif;text-align:center}</style>${cells}`;
    const tmp = path.join(shots, `_compare_tmp.html`);
    fs.writeFileSync(tmp, html);
    await page.goto(pathToFileURL(tmp).href);
    await page.waitForTimeout(400);
    const f = path.join(shots, `uistyle_compare_${t}.png`);
    await page.screenshot({ path: f });
    fs.rmSync(tmp, { force: true });
    console.log(`COMPARE ${t} → ${f}`);
  }
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
