/* 菲尔 Q 版比例 · 战斗站位合照（技术美术 2026-11-21；比例方案 src/actors/reshape.js，开关 ?reshape=gunner:q）
 * 运行：node tools/run.mjs gunner_q_ratio        （1280×720；W=1600 H=900 另跑一次）
 * 做什么：调试战斗 H1（seed 2）分别以 原比例 / Q 比例 打开，待机定格截两张，裁出两位角色区域左右拼成一张
 *   work/shots/gunner_q_ratio_battle.png（左 = 原比例、右 = Q 比例）；Q 比例下再打一张双枪点射，子弹飞到半路定格
 *   （work/shots/gunner_q_ratio_shot.png），查子弹在"枪口 → 目标"连线上（弹道从枪口出）；主菜单左下的主页合照 work/shots/gunner_q_ratio_home.png。
 *   全程 __errors 为空；两种比例下脚底锚点相同（站位不变）。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, checkErrors, open, idle, park, state } from './battle_lib.mjs';
import { readPng, writePng } from '../png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'work', 'shots');
const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `QR ${VW}x${VH}`;
const SUF = VW === 1280 ? '' : '_' + VW;

const ANCH = () => {
  const r = globalThis.__tsActorRenderer, a = r && r.actors.find((x) => x.ref === 'p2'), b = r && r.actors.find((x) => x.ref === 'p1');
  if (!a) return null;
  const g = (act, n) => { const o = { x: 0, y: 0 }; return act.getAnchor(n, o) ? [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10] : null; };
  return { foot: g(a, 'foot'), head: g(a, 'head'), muzzle: g(a, 'muzzle'), muzzle2: g(a, 'muzzle2'), lutiaFoot: b && g(b, 'foot'), lutiaHead: b && g(b, 'head') };
};

export default async function (page, c) {
  watchConsole(page);
  const res = {};
  for (const mode of ['off', 'q']) {
    await open(page, 'enc=H1&seed=2&speed=1&gunnerSd=v2&reshape=gunner:' + mode);   // 比例方案 q 只对旧 4.4 头身图（gunner_v2）有效，2026-11-21 起缺省是 v4，要 ?gunnerSd=v2
    await page.evaluate(() => window.__ts.restart({ seed: 2, enc: 'H1', decks: { p1: ['starMark', 'starMark', 'starMark', 'starMark', 'starMark'], p2: ['twinShot', 'twinShot', 'twinShot', 'twinShot', 'twinShot'] } }));
    await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors') && document.querySelectorAll('[data-ts="actor"][data-skel]').length >= 2; }, null, { timeout: 20000 }).catch(() => {});
    await park(page);
    await idle(page, 30000);
    await page.waitForTimeout(900);
    res[mode] = await page.evaluate(ANCH);
    c.log('[anchors ' + mode + ']', JSON.stringify(res[mode]));
    const f = path.join(SHOTS, `_gq_battle_${mode}${SUF}.png`);
    await page.screenshot({ path: f });
    check(`${TAG} ${mode} 菲尔是骨骼演员、锚点可读`, !!(res[mode] && res[mode].foot && res[mode].muzzle), res[mode]);
    await checkErrors(page, `${TAG} ${mode} 待机`);
  }
  const o = res.off, q = res.q;
  check(`${TAG} 两种比例下脚底锚点相同（站位不变）`, o && q && Math.abs(o.foot[0] - q.foot[0]) < 0.6 && Math.abs(o.foot[1] - q.foot[1]) < 0.6, { off: o && o.foot, q: q && q.foot });
  check(`${TAG} Q 比例开关生效：举枪的枪口锚点位置变了（腿短、手臂短 → 枪口更低）`, o && q && q.muzzle[1] > o.muzzle[1] + 5, { off: o && o.muzzle, q: q && q.muzzle });
  // 拼图：两位角色区域（按露缇亚 / 菲尔的脚底与头顶锚点框出，设计坐标 = 视口像素 × 比例，这里直接用视口截图按比例裁）
  try {
    const A = readPng(path.join(SHOTS, `_gq_battle_off${SUF}.png`)), B = readPng(path.join(SHOTS, `_gq_battle_q${SUF}.png`));
    const k = await page.evaluate(() => { const el = document.querySelector('.ts-l3') || document.body, r = el.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.left, y: r.top }; });
    void k;
    const x0 = 0, y0 = Math.round(A.h * 0.18), w = Math.round(A.w * 0.5), h = Math.round(A.h * 0.62);
    const out = { w: w * 2 + 8, h, data: new Uint8Array((w * 2 + 8) * h * 4) };
    for (let y = 0; y < h; y++) for (let x = 0; x < out.w; x++) {
      const d = (y * out.w + x) * 4;
      if (x >= w && x < w + 8) { out.data.set([240, 200, 120, 255], d); continue; }
      const S = x < w ? A : B, sx = x0 + (x < w ? x : x - w - 8), s = ((y0 + y) * S.w + sx) * 4;
      out.data.set(S.data.subarray(s, s + 4), d); out.data[d + 3] = 255;
    }
    writePng(path.join(SHOTS, `gunner_q_ratio_battle${SUF}.png`), out);
    c.log('shot', path.join(SHOTS, `gunner_q_ratio_battle${SUF}.png`), '（左 原比例 / 右 Q 比例）');
  } catch (e) { check(`${TAG} 拼图`, false, String(e)); }

  // Q 比例下开一枪：子弹飞到半路定格，查子弹在"枪口 → 目标"连线上
  await page.evaluate(() => window.__ts.switchTo('p2'));
  await page.waitForTimeout(250);
  const S = await state(page);
  const card = S.players.p2.hand.find((hh) => hh.id === 'twinShot'), foe = S.enemies.find((e) => e.alive);
  if (card && foe) {
    const holdP = page.evaluate(() => new Promise((resolve) => {
      const g = window.__tsStage, f0 = performance.now();
      const f = () => {
        const P = g.vfx.probe ? g.vfx.probe() : [];
        for (const e of P) if (e.cell === 'strip:BEAM') { const L = Math.hypot(e.x - e.tx, e.y - e.ty); if (L > 20 && L < 90 && e.x > 600 && e.x < 900) { g.setActive(false); const r = globalThis.__tsActorRenderer, a = r.actors.find((x) => x.ref === 'p2'), m = { x: 0, y: 0 }; a.getAnchor('muzzle', m); return resolve({ head: [e.x, e.y], tail: [e.tx, e.ty], muzzle: [m.x, m.y] }); } }
        if (performance.now() - f0 > 6000) return resolve({ timeout: true });
        requestAnimationFrame(f);
      };
      f();
    }));
    await page.evaluate(([u, t]) => window.__ts.dispatch({ type: 'playCard', pid: 'p2', uid: u, target: t }), [card.uid, foe.id]);
    const H = await holdP;
    await page.screenshot({ path: path.join(SHOTS, `gunner_q_ratio_shot${SUF}.png`) });
    c.log('[shot]', JSON.stringify(H));
    if (!H.timeout) {
      // 子弹头、尾都应在过枪口的同一条直线上（枪口在运行时就是 muzzle 锚点；弹道从这里出）：尾 → 头方向反推回枪口的横向偏差
      const dx = H.head[0] - H.tail[0], dy = H.head[1] - H.tail[1], L = Math.hypot(dx, dy) || 1;
      const off = Math.abs((H.muzzle[0] - H.tail[0]) * dy - (H.muzzle[1] - H.tail[1]) * dx) / L;
      check(`${TAG} 子弹在"枪口 → 目标"连线上（横向偏差 < 14 设计 px）`, off < 14, { off: +off.toFixed(1), ...H });
    } else check(`${TAG} 子弹飞行中能定格`, false, H);
    await page.evaluate(() => window.__tsStage.setActive(true));
    await idle(page, 30000);
  } else check(`${TAG} 手里有双枪点射`, false);
  await checkErrors(page, `${TAG} 开枪后`);

  // 主页合照（Q 比例）：主菜单左下两位
  await open(page, 'gunnerSd=v2&reshape=gunner:q', { noIdle: true });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOTS, `gunner_q_ratio_home${SUF}.png`) });
  await checkErrors(page, `${TAG} 主页`);
}
