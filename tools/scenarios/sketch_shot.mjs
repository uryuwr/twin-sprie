/* 设计草图实拍（卡牌与数值岗 2026-11-22）：SKETCH=<html 绝对路径> [TAB=<页签 id>] [CLICKS=a,b,c] node tools/run.mjs sketch_shot
 * 打开本地 HTML 草图（file://），切到指定页签，依次点 data-a 按钮，截整页到 work/shots/sketch_<页签>.png，并收集页面报错。 */
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export default async function (page, c) {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const f = process.env.SKETCH;
  if (!f) throw new Error('缺 SKETCH');
  const tab = process.env.TAB || '';
  await page.goto(pathToFileURL(f).href + (tab ? '#' + tab : ''));
  await page.waitForTimeout(400);
  for (const a of (process.env.CLICKS || '').split(',').filter(Boolean)) { await page.click(`[data-a="${a}"]`); await page.waitForTimeout(120); }
  const out = path.join(ROOT, 'work', 'shots', `sketch_${tab || 'top'}.png`);
  await page.screenshot({ path: out, fullPage: false });
  c.log('shot', out);
  if (errs.length) throw new Error('草图页面报错：' + errs.join(' | '));
  c.log('PASS 草图页面无报错');
}
