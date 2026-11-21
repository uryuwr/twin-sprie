/* cards 模块 · 人物出框取景：检查与求解（纯函数，node 可测；烘焙工具离线调用，运行时只读结果）。
 * fit = { k: 眼—下巴的卡面像素, ex, ey: 两眼中点在卡面上的落点 }。
 * 规则（卡面合成 v1.1）：每个关键部位的采样点必须"可见"（在卡窗里，或在卡窗上沿以上的出框区里且不高于 POP_TOP）并且"不落进禁区"。 */
import { winPoly, popPoly, keepOut, inPoly, inZone, POP_TOP } from './frame.js';
import { keySamples } from './figures.js';

export const FIT_TARGET = Object.freeze({ k: 11.5, kMin: 9.5, kMax: 14, face: [98, 60] });

/** 源图像素 → 卡面坐标。 */
export function toCard(fig, fit) {
  const s = fit.k / (fig.chin - fig.eye[1]);
  return (p) => [fit.ex + (p[0] - fig.eye[0]) * s, fit.ey + (p[1] - fig.eye[1]) * s];
}

/** 每个关键部位：{ n, ok, why[] }。 */
export function checkFit(fig, fit, T, duo) {
  const win = winPoly(T), pop = popPoly(T), zones = keepOut(T, duo), tc = toCard(fig, fit);
  return (fig.keys || []).map((k) => {
    const why = new Set();
    for (const sp of keySamples(k)) {
      const [x, y] = tc(sp);
      if (!(inPoly(win, x, y) || (inPoly(pop, x, y) && y > POP_TOP + 4))) why.add('被裁掉');
      for (const z of zones) if (inZone(z, x, y)) why.add('压在' + z.n + '下');
    }
    return { n: k.n, ok: why.size === 0, why: [...why] };
  });
}

/* 软关键部位：招式效果（剑光、枪口火、星光、焰环…）。单张调大取景（tools/cards_fill.mjs）时允许被卡窗两侧裁掉一部分，但中心点必须可见、不入禁区；
 * 人和武器（脸、手、剑身 / 剑尖、枪口 / 枪管、盾…）是硬关键部位，照旧整块可见。 */
const SOFT = /光|火|焰|星芒|星屑|星环|弹链|弹壳/, HARD = /手|剑身|剑尖|剑柄|剑格|枪|盾|转轮|星盘/;
export function isSoftKey(n) { return n === '枪口火' || (SOFT.test(n) && !HARD.test(n)); }
/** 宽松检查：硬关键部位全部通过；软关键部位只要中心点通过。返回 { ok, soft: [被部分裁掉的软部位名] }。 */
export function checkFitSoft(fig, fit, T, duo) {
  const rep = checkFit(fig, fit, T, duo), soft = [];
  for (const r of rep) {
    if (r.ok) continue;
    if (!isSoftKey(r.n)) return { ok: false, soft };
    const key = fig.keys.find((k) => k.n === r.n), c0 = keySamples(key)[0];
    if (!checkFit({ ...fig, keys: [{ n: r.n, pts: [c0] }] }, fit, T, duo)[0].ok) return { ok: false, soft };
    soft.push(r.n);
  }
  return { ok: true, soft };
}

/** 网格搜索一个取景：先保证关键部位全部通过，再让 k 接近目标、脸接近目标落点。返回 { fit, report, bad }。 */
export function solveFit(fig, T, duo, target) {
  const G = Object.assign({}, FIT_TARGET, target || {});
  const face = (fig.keys || []).find((k) => k.n === '脸');
  const fc = face && face.box ? [(face.box[0] + face.box[2]) / 2, (face.box[1] + face.box[3]) / 2] : fig.eye;
  let best = null;
  for (let k = G.kMin; k <= G.kMax + 1e-6; k += 0.25) {
    for (let ex = 40; ex <= 140; ex += 2) {
      for (let ey = 24; ey <= 90; ey += 2) {
        const fit = { k, ex, ey };
        const rep = checkFit(fig, fit, T, duo);
        const bad = rep.filter((r) => !r.ok).length;
        if (best && bad > best.bad) continue;
        const p = toCard(fig, fit)(fc);
        const score = bad * 1000 + Math.abs(k - G.k) * 6 + Math.hypot(p[0] - G.face[0], p[1] - G.face[1]) / 3;
        if (!best || score < best.score) best = { fit, report: rep, bad, score };
      }
    }
  }
  best.fit = { k: Math.round(best.fit.k * 100) / 100, ex: best.fit.ex, ey: best.fit.ey };
  return best;
}
