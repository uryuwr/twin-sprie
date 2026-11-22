/* 事件插画合成 · 程序底图采集（内容 / 美术接入岗 2026-11-22）：W=1600 H=900 node tools/run.mjs event_compose_bg
 * 用游戏自己的全局舞台（src/render/stage.js + shaders_pages.js，含后期 LUT / 暗角）把各幕程序场景画出来，隐藏所有 DOM，只截画布：
 *   astro<幕>_<pan>.png：地图 A 星球地表（地台的地面材质：草原 / 浮岩、暖砂岩 + 干河床、冰原、白瓷织机）
 *   page<幕>.png：局内页面底「隙光帷幕」（事件页的真实底色，样本页拿它当衬底）
 *   sky.png：主页深空（静帧），fold<幕>.png：折隙 + 远端的窗（抒情场景的星空底）
 * 输出 work/event_compose/bg/；之后 tools/event_compose.mjs 只读这些 png，不再开游戏。静帧场景，每张截完即走。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, summary } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'work', 'event_compose', 'bg');

export default async function (page) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.addStyleTag({ content: 'body *{visibility:hidden!important;animation:none!important;transition:none!important} canvas.ts-gstage{visibility:visible!important}' });
  const ok = await page.evaluate(() => !!(window.__tsStage && window.__tsStage.ok));
  check('全局舞台可用', ok);
  if (!ok) return summary('event_compose_bg');
  const shot = async (name, scene, params) => {
    await page.evaluate(([s, p]) => { const g = window.__tsStage; g.setScene(s, p); g.renderNow(); }, [scene, params]);
    await page.waitForTimeout(350);
    await page.evaluate(() => window.__tsStage.renderNow());
    await page.waitForTimeout(120);
    const f = path.join(OUT, name + '.png');
    await page.screenshot({ path: f });
    check(`采到 ${name}`, fs.statSync(f).size > 20000);
  };
  const OFF = { curP: [-9999, -9999], gateP: [-9999, -9999], sweepR: 0, sweepK: 0, plan: 0, zoom: 1, focusX: 800 };
  for (const act of [1, 2, 3, 4]) {
    for (const pan of [0, 900, 1800]) await shot(`astro${act}_${pan}`, 'astro', Object.assign({ act, pan }, OFF));
    await shot(`page${act}`, 'page', { act });
    await shot(`fold${act}`, 'fold', { act });
  }
  await shot('sky', 'homestill', { act: 1 });
  summary('event_compose_bg');
}
