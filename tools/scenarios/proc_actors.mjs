/* 程序演员体检（玩法系统 2026-11-21）：node tools/run.mjs proc_actors
 * ①把每个程序演员的纹理现画出来排成一张总览图（深色底 + 浅色底各一份），截图 work/shots/proc_actors_sheet_*.png；
 * ②进几场有程序演员的战斗（第一幕 E1 水母 / H2 维护机、第二幕 EA1 / HA2 / HA4 / LA1 / LA2 / LA3），截图看世界层里的样子：
 *   演员挂上了骨骼（data-skel）、不是灰盒；__errors 为空。只截图、不评审美（审美归制作人）。 */
import { check, summary, watchConsole, checkErrors, idle } from './battle_lib.mjs';

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const sheet = await page.evaluate(async () => {
    const P = await import('/src/actors/proc/index.js');
    const out = [];
    const wrap = document.createElement('div');
    wrap.id = 'proc-sheet';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#1b1d2c;display:flex;flex-wrap:wrap;gap:10px;padding:10px;overflow:hidden';
    document.body.appendChild(wrap);
    for (const id of Object.keys(P.PROC_ACTORS)) {
      const tpl = await (await fetch('/assets/actors/' + P.PROC_ACTORS[id].tpl + '/rig.json')).json();
      const rig = P.procRig(id, tpl), p = rig.parts[0], w = Math.round(p.w * rig.scale), h = Math.round(p.h * rig.scale);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      let err = null;
      try { P.paintActor(id, cv); } catch (e) { err = String(e); }
      const box = document.createElement('div');
      box.style.cssText = 'display:flex;flex-direction:column;align-items:center;color:#ddd;font:12px sans-serif';
      cv.style.cssText = 'max-height:170px;max-width:240px;outline:1px dashed #444';
      box.appendChild(cv); box.appendChild(document.createTextNode(id + ' ' + w + '×' + h));
      wrap.appendChild(box);
      const d = cv.getContext('2d').getImageData(0, 0, w, h).data;
      let ink = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 20) ink++;
      out.push({ id, w, h, err, ink: ink / (d.length / 16) });
    }
    return out;
  });
  for (const s of sheet) check(`程序演员 ${s.id}：画得出来（不抛错、有内容 ≥ 8%）`, !s.err && s.ink >= 0.08, s);
  await c.shot('proc_actors_sheet_dark');
  await page.evaluate(() => { document.getElementById('proc-sheet').style.background = '#efe9dc'; });
  await c.shot('proc_actors_sheet_light');
  await page.evaluate(() => document.getElementById('proc-sheet').remove());

  for (const enc of ['E1', 'H2', 'EA1', 'HA2', 'HA4', 'LA1', 'LA2', 'LA3']) {
    await page.evaluate((enc) => window.__run.quickBattle(enc, { seed: 3, chars: { p1: 'lutia', p2: 'gunner' } }), enc);
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 15000 }).catch(() => {});
    await idle(page).catch(() => {});
    const a = await page.evaluate(() => {
      const S = window.__ts.state();
      const sk = {};
      for (const el of document.querySelectorAll('[data-ts="actor"]')) sk[el.getAttribute('data-ref')] = el.getAttribute('data-skel');
      return { keys: S.enemies.map((e) => [e.id, e.key]), sk };
    });
    check(`${enc}：敌人都挂上了演员（不是灰盒）`, a.keys.every(([id]) => !!a.sk[id]), a);
    await c.shot('proc_actors_battle_' + enc);
    await checkErrors(page, enc);
  }
  check('控制台没有 error', con.error.length === 0, con.error.slice(0, 5));
  summary('proc_actors');
}
