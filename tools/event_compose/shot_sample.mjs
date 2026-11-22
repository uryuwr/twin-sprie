// 样本页自检截图（占槽位，跑完即关）：node tools/event_compose/shot_sample.mjs（工程根目录）
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const ROOT = path.resolve('.');
const { acquireSlot, chromeExe } = await import(pathToFileURL(path.join(ROOT, 'tools', 'slot.mjs')).href);
const { chromium } = await import('playwright-core');
await acquireSlot();
const b = await chromium.launch({ executablePath: chromeExe, headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto(pathToFileURL(path.resolve(ROOT, '..', 'doc', 'twin-spire', 'art', '事件插画合成_v1', 'index.html')).href);
await p.waitForTimeout(800);
await p.screenshot({ path: 'work/shots/_sample_top.png' });
const r = await p.evaluate(() => ({ imgs: document.images.length, broken: [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.getAttribute('src')), sx: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
console.log(JSON.stringify(r));
await p.evaluate(() => document.getElementById('e306').scrollIntoView());
await p.waitForTimeout(300);
await p.screenshot({ path: 'work/shots/_sample_mid.png' });
await b.close(); process.exit(0);
