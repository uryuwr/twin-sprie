/* 环境层逐像素对照（图形程序 2026-11-21）：优化 FS_ENV 前后各截一张"只画环境 + 后期"的定格帧，比较最大像素差。
 * 运行：W=1600 H=900 [Q=mid] ENV_TAG=before|after node tools/run.mjs env_shot；after 时自动和 before 比（max diff ≤ 2/255 视为不变）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, open, idle, park, summary } from './battle_lib.mjs';
import { readPng } from '../png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');

export default async function (page, c) {
  watchConsole(page);
  const tag = process.env.ENV_TAG || 'after', q = process.env.Q || 'high';
  await open(page, 'enc=H1&seed=2&speed=1&quality=' + q);
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 20000 }).catch(() => {});
  await park(page); await idle(page, 30000); await page.waitForTimeout(1500);
  const files = [];
  for (const [name, t] of [['a', 3.0], ['b', 4.4]]) {   // 两个星潮时刻（b 时环正扫过台面）
    await page.evaluate((t) => { const g = window.__tsStage; for (const id of g.stats().layers) g.debugLayer(id, true); g.debugWui(true); g.debug({ t, still: true }); g.setActive(false); g.debug({ t, still: true }); }, t);
    await page.waitForTimeout(200);
    const f = path.join(SHOTS, `env_${q}_${tag}_${name}.png`);
    await page.locator('canvas.ts-gstage').screenshot({ path: f });
    files.push(f);
    await page.evaluate(() => { const g = window.__tsStage; g.setActive(true); for (const id of g.stats().layers) g.debugLayer(id, false); g.debugWui(false); });
  }
  c.log('shots', files.join(' '));
  if (tag === 'after') {
    for (const name of ['a', 'b']) {
      const fa = path.join(SHOTS, `env_${q}_before_${name}.png`), fb = path.join(SHOTS, `env_${q}_after_${name}.png`);
      if (!fs.existsSync(fa)) { c.log('没有 before 图', fa); continue; }
      const A = readPng(fa), B = readPng(fb);
      let mx = 0, n = 0;
      for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d > mx) mx = d; if (d > 2) n++; }
      check(`环境层 ${q} ${name}：优化前后逐像素一致（max diff ${mx}/255，>2 的像素 ${n} 个）`, A.w === B.w && mx <= 2, { mx, n, size: [A.w, A.h, B.w, B.h] });
    }
  }
  summary('env_shot');
}
