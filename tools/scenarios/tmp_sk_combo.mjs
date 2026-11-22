/* 临时：合体技引导 v2 草图逐页实拍 + 溢出 / 保护区自检（局内 UI 岗 2026-11-22，用完即删）。W=1600 H=900 node tools/run.mjs tmp_sk_combo */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const F = 'D:/workspace/html/doc/twin-spire/ui/合体技引导_v2/index.html';
export default async function (page, c) {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('requestfailed', (r) => errs.push('[req] ' + r.url()));
  await page.goto(pathToFileURL(F).href);
  await page.waitForFunction(() => window.__ready === true);
  await page.waitForTimeout(500);
  const qs = await page.evaluate(() => [...document.querySelectorAll('#tabs button')].length);
  let bad = 0;
  for (let qi = 0; qi < qs; qi++) {
    await page.evaluate((qi) => document.querySelectorAll('#tabs button')[qi].click(), qi);
    const states = await page.evaluate(() => [...document.querySelectorAll('#states button')].map((b) => b.dataset.s));
    for (const st of (states.length ? states : [null])) {
      if (st) await page.evaluate((st) => document.querySelector(`#states button[data-s="${st}"]`).click(), st);
      await page.waitForTimeout(150);
      const scroll = await page.evaluate(() => { const o = document.getElementById('opts'), n = document.getElementById('note'); return { opts: o.scrollHeight > o.clientHeight + 2, note: n.scrollHeight > n.clientHeight + 2 }; });
      if (scroll.opts || scroll.note) { bad++; c.log('CLIP', qi, st, JSON.stringify(scroll)); }
      const nb = await page.evaluate(() => document.querySelectorAll('#opts .stagebox').length);
      for (let k = 0; k < nb; k++) {
        const r = await page.evaluate((k) => {
          const b = document.querySelectorAll('#opts .stagebox')[k]; b.click();
          const zs = document.querySelector('#zb .stage'); const sc = zs.getBoundingClientRect().width / 1600, o = zs.getBoundingClientRect();
          const dz = (el) => { const q = el.getBoundingClientRect(); return [Math.round((q.left - o.left) / sc), Math.round((q.top - o.top) / sc), Math.round((q.right - o.left) / sc), Math.round((q.bottom - o.top) / sc)]; };
          const over = [];
          zs.querySelectorAll('*').forEach((el) => { const cs = getComputedStyle(el); if (el.closest('svg') || el.tagName === 'IMG') return; if ((cs.whiteSpace === 'nowrap' || cs.overflow === 'hidden') && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) over.push(el.className + ':' + el.textContent.slice(0, 30)); });
          const boxes = {}; zs.querySelectorAll('.rc,.tb,.cp,.sheet,.tip,.bub,.ptip,.bdg').forEach((el) => { boxes[el.className] = dz(el); });
          const kids = {}; zs.querySelectorAll('.rc,.tb,.cp,.sheet,.tip,.bub,.ptip,.chips').forEach((root) => { const p = root.getBoundingClientRect(); root.querySelectorAll('*').forEach((el, i) => { if (el.closest('svg') && el.tagName !== 'svg') return; const q = el.getBoundingClientRect(); if (q.width && (q.right > p.right + 1 || q.bottom > p.bottom + 1 || q.left < p.left - 1)) kids[root.className + '/' + i] = el.className + ':' + el.textContent.slice(0, 16); }); });
          return { over, boxes, kids };
        }, k);
        await page.waitForTimeout(120);
        const name = `cv2_q${qi}_${st || 'x'}_${k}`;
        await page.locator('#zb').screenshot({ path: path.join('work', 'shots', name + '.png') });
        const zone = [1028, 72, 1444, 602];
        const hit = Object.entries(r.boxes).filter(([n, b]) => !/^cp$/.test(n) && b[0] < zone[2] && b[2] > zone[0] && b[1] < zone[3] && b[3] > zone[1]);
        const msg = `${name} boxes=${JSON.stringify(r.boxes)}${r.over.length ? ' OVER=' + JSON.stringify(r.over) : ''}${Object.keys(r.kids).length ? ' KIDS=' + JSON.stringify(r.kids) : ''}${hit.length ? ' ZONE=' + JSON.stringify(hit) : ''}`;
        if (r.over.length || Object.keys(r.kids).length || hit.length) bad++;
        c.log(msg);
        await page.evaluate(() => document.getElementById('zoom').click());
      }
    }
  }
  c.log('errors', JSON.stringify(errs), 'bad', bad);
}
