/* twin-spire · 流派星座图形（UI 设计 + 玩法系统前端 2026-11-21；设计 doc/twin-spire/design/流派星座_v1.md【暂定·待制作人确认】）。
 * 一个流派 = 一个星座；星点数 = 该流派在 core CORE_PIECES 里的核心件数，每颗星对应一张核心件（拥有就点亮）。
 * 本文件只管"图"与"哪张卡是哪颗星"：
 *   - CST_SHAPES：六个星座的骨架（关键星 + 连线笔画）。辨识第一靠形状（拓扑各不相同，见下表），第二靠颜色（tokens.css § cst）。
 *   - CST_ROLES：每个流派的主星 / 终星 / 辅星分组（= design/构筑总览_v1/routes.mjs 的 core / finisher / support；单测对照）。
 *   - cstStars(code)：按"主星 → 终星 → 辅星"排好的卡 id；第 i 张卡 = 第 i 颗星。
 *   - cstLayout(code, n)：n 颗星的坐标与连线（关键星不够就删末尾，多了就在最长的一段中点加星；弧线笔画加在弧上）。
 *   - cstSVG(code, opts)：静态 SVG 串（徽章 / 进度 / 预览三种画法）；颜色只走 CSS 类（.cst-<代号> → --cst），SVG 属性里不写 var()（UI设计/坑.md #62）。
 * 名称、进度、成型判定在 src/run/constellation.js（局内用）；本文件只依赖 core 的 CORE_PIECES，战斗卡面也能用。
 * 性能：结果按参数缓存成字符串；没有动画、没有 filter、没有 rAF。 */
import { CORE_PIECES } from '../core/run_api.js';

/* ---------- 分组（主星 core / 终星 fin / 辅星 sup） ---------- */
// 依据 design/卡池与构筑_v1.md §2.1、卡池_火枪少女_v1.md §3；与 design/构筑总览_v1/routes.mjs 的分组一一对应（单测 src/ui/test/constellations.test.mjs 对照）。
// CORE_PIECES 里有、这里没写到的新件一律算辅星（排在最后）；这里写了、CORE_PIECES 里已删掉的件直接忽略。
export const CST_ROLES = Object.freeze({
  // v1.5（卡池扩充岗 2026-11-21，第二幕 T3 件）：每个流派 +2，"规则改写 / 收尾"的那张进终星，引擎件进辅星
  // v1.7（构筑成长，卡牌与数值岗）：破限 / 质变件——星海无垠、焚天炉心、连锁引信进终星；星辰烙印、添薪进辅星
  // v1.8（构筑改版，卡牌与数值岗）：高光终结技星盾裁决、星陨连斩与迎击质变件枪林进终星；星垣、炽心弹、速装、连爆引信进辅星
  R1: { core: ['frostFlurry', 'rimeTide', 'iceLock'], fin: ['thousandFrost', 'glacierFall', 'whiteSilence'], sup: ['rimeCut', 'coldWake', 'shatter', 'glacierBlade', 'frostVine', 'rimeSight', 'frostHeart', 'winterComing'] },
  R2: { core: ['stillBreath', 'sunderPeak', 'chargeSlash'], fin: ['winterSever', 'snowHorizon'], sup: ['swordRest', 'fullArc', 'crescent', 'whetEdge', 'drawBlade', 'stillWater', 'moonReservoir'] },
  R3: { core: ['frostPlate', 'guardPartner', 'rimeShell'], fin: ['armorBloom', 'mirrorWall'], sup: ['iceParry', 'iceVest', 'frostSpike', 'shedShard', 'frostCounter', 'iceRampart', 'whiteFortress'] },
  L1: { core: ['meteorSlash', 'starDance', 'starChase'], fin: ['fullMoon', 'starKeep', 'starSea'], sup: ['multiply', 'galaxyArray', 'starRing', 'starGrant', 'starBrand'] },
  L2: { core: ['stepUp', 'watchOath', 'morningOath'], fin: ['shieldBash', 'oathCrown', 'shieldVerdict'], sup: ['haloCounter', 'thornAura', 'oathHalo', 'starThorn', 'thornSigil', 'starBastion', 'shieldBurst', 'toothForTooth', 'starOath'] },
  L3: { core: ['riftPierce', 'fallingStar', 'dawnStrike'], fin: ['auroraPierce', 'meteorRain', 'heavenFall', 'meteorFall'], sup: ['swordMomentum', 'gatherStar', 'dawnCombo'] },
  G1: { core: ['twinBurst', 'roseRapid', 'sparkSpray'], fin: ['burnOut', 'wildfire', 'sunWind', 'furnaceHeart'], sup: ['heatWave', 'ember', 'flameRounds', 'eternalFlame', 'stoke', 'forgeShot'] },
  G2: { core: ['reloadCover', 'fireLine', 'ammoBelt'], fin: ['fullBarrage', 'roseBloom', 'crossFire', 'gunForest'], sup: ['openingShot', 'coBurn', 'starShells', 'volley', 'ammoNest', 'quickLoad'] },
  G3: { core: ['ignite', 'blastShell', 'flowBarrage'], fin: ['heartBlast', 'flareEcho', 'chainFuse'], sup: ['starSpark', 'steadyAim', 'beaconShell', 'fuseShell', 'chainBlast'] },
});
export const ROLE_ORDER = Object.freeze(['core', 'fin', 'sup']);

/* ---------- 星座骨架 ----------
 * 坐标是单位方框 [0,1]²（y 向下）。pts = 关键星；order = 关键星的排位（第 i 位给第 i 张卡：先 3 颗主星、再终星、再辅星）；
 * strokes = 连线笔画（按点名串起来，closed = 首尾相连；arc = [cx, cy, r] 时这一笔是圆弧，加星时落在弧上）。
 * 拓扑（加星只在边上插度数为 2 的点，下面这些量不随星数变；单测逐一核对）：
 *   代号  形                        连通块  环  端点  最大度
 *   L1   流星划过 + 一道斜斩（十字）   1      0    4     4
 *   L2   盾（五边形，尖朝下）         1      1    0     2
 *   L3   地平线 + 升起的日弧（破晓）   2      0    4     2
 *   G1   火舌（斜倚的开口泪滴）       1      0    2     2
 *   G2   转轮（六孔环）+ 枪管         1      1    1     3
 *   G3   爆点（五道放射）             1      0    5     5          */
const ring6 = (cx, cy, r) => [0, 60, 120, 180, 240, 300].map((a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]);
const G2R = ring6(0.36, 0.52, 0.3);
const ray = (deg, r) => [0.5 + r * Math.cos(((deg - 90) * Math.PI) / 180), 0.52 + r * Math.sin(((deg - 90) * Math.PI) / 180)];
export const CST_SHAPES = Object.freeze({
  R1: { pts: { c: [0.5, 0.5], a: ray(0, 0.45), b: ray(60, 0.34), d: ray(120, 0.42), e: ray(180, 0.45), f: ray(240, 0.34), g: ray(300, 0.42) },
    order: ['c', 'a', 'e', 'b', 'd', 'f', 'g'], strokes: [{ p: ['a', 'c', 'e'] }, { p: ['b', 'c', 'f'] }, { p: ['d', 'c', 'g'] }, { p: ['b', 'd', 'e'] }] },
  R2: { pts: { h: [0.12, 0.93], guard: [0.36, 0.66], l: [0.12, 0.43], r: [0.61, 0.9], tip: [0.91, 0.06], back: [0.81, 0.55] },
    order: ['guard', 'tip', 'h', 'back', 'l', 'r'], strokes: [{ p: ['h', 'guard', 'tip', 'back', 'guard'] }, { p: ['l', 'guard', 'r'] }] },
  R3: { pts: { top: [0.5, 0.06], l: [0.30, 0.28], r: [0.70, 0.28], lb: [0.35, 0.73], rb: [0.65, 0.73], end: [0.5, 0.95] },
    order: ['top', 'end', 'l', 'r', 'lb', 'rb'], strokes: [{ p: ['top', 'l', 'lb', 'end', 'rb', 'r'], closed: true }, { p: ['top', 'end'] }] },
  L1: { pts: { X: [0.6, 0.58], A: [0.08, 0.1], D: [0.92, 0.9], E: [0.36, 0.88], F: [0.86, 0.3] },
    order: ['X', 'A', 'F', 'D', 'E'], strokes: [{ p: ['A', 'X', 'D'] }, { p: ['E', 'X', 'F'] }] },
  L2: { pts: { TL: [0.14, 0.1], TR: [0.86, 0.1], R: [0.88, 0.5], B: [0.5, 0.94], L: [0.12, 0.5] },
    order: ['TL', 'TR', 'L', 'B', 'R'], strokes: [{ p: ['TL', 'TR', 'R', 'B', 'L'], closed: true }] },
  L3: { pts: { AL: [0.18, 0.66], S: [0.5, 0.34], AR: [0.82, 0.66], HL: [0.03, 0.86], HR: [0.97, 0.86] },
    order: ['AL', 'AR', 'HL', 'S', 'HR'], strokes: [{ p: ['HL', 'HR'] }, { p: ['AL', 'S', 'AR'], arc: [0.5, 0.66, 0.32] }] },
  G1: { pts: { P0: [0.38, 0.94], P1: [0.12, 0.64], P2: [0.28, 0.36], T: [0.5, 0.04], P4: [0.66, 0.34], P5: [0.88, 0.6], P6: [0.68, 0.94] },
    order: ['P0', 'P6', 'P1', 'T', 'P5', 'P2', 'P4'], strokes: [{ p: ['P0', 'P1', 'P2', 'T', 'P4', 'P5', 'P6'] }] },
  G2: { pts: { r0: G2R[0], r1: G2R[1], r2: G2R[2], r3: G2R[3], r4: G2R[4], r5: G2R[5], B1: [0.98, 0.52] },
    order: ['r5', 'r3', 'r1', 'B1', 'r0', 'r4', 'r2'], strokes: [{ p: ['r0', 'r1', 'r2', 'r3', 'r4', 'r5'], closed: true, arc: [0.36, 0.52, 0.3] }, { p: ['r0', 'B1'] }] },
  G3: { pts: { C: [0.5, 0.52], t0: ray(0, 0.46), t1: ray(72, 0.34), t2: ray(144, 0.46), t3: ray(216, 0.34), t4: ray(288, 0.46) },
    order: ['t0', 't2', 't4', 'C', 't1', 't3'], strokes: [{ p: ['C', 't0'] }, { p: ['C', 't1'] }, { p: ['C', 't2'] }, { p: ['C', 't3'] }, { p: ['C', 't4'] }] },
});
/** 没有专属骨架的新流派（例如以后的诺瓦 N1–N3）：先用一个通用环，单测会报"缺骨架"提醒补画。 */
const FALLBACK = { pts: { a: [0.5, 0.08], b: [0.92, 0.5], c: [0.5, 0.92], d: [0.08, 0.5] }, order: ['a', 'b', 'c', 'd'], strokes: [{ p: ['a', 'b', 'c', 'd'], closed: true, arc: [0.5, 0.5, 0.42] }] };

/* ---------- 数据：流派代号 / 角色 / 星位 ---------- */
/** 全部流派：[{code, char}]，顺序 = CORE_PIECES 的书写顺序（露缇亚 L1–L3、菲尔 G1–G3）。 */
export function cstCodes() {
  const out = [];
  for (const [char, routes] of Object.entries(CORE_PIECES)) for (const code of Object.keys(routes)) out.push({ code, char });
  return out;
}
/** 某角色的流派代号。 */
export const cstCodesOf = (char) => Object.keys(CORE_PIECES[char] || {});
const charOfCode = (code) => { for (const [ch, r] of Object.entries(CORE_PIECES)) if (r[code]) return ch; return null; };
const piecesOf = (code) => { const ch = charOfCode(code); return ch ? CORE_PIECES[ch][code] : []; };

const starsCache = new Map();
/** 某星座按星位排好的卡：[{id, role}]（主星 → 终星 → 辅星；CORE_PIECES 里没写进分组的件当辅星排最后）。 */
export function cstStars(code) {
  if (starsCache.has(code)) return starsCache.get(code);
  const list = piecesOf(code), R = CST_ROLES[code] || {}, out = [];
  for (const role of ROLE_ORDER) for (const id of R[role] || []) if (list.includes(id) && !out.some((s) => s.id === id)) out.push({ id, role });
  for (const id of list) if (!out.some((s) => s.id === id)) out.push({ id, role: 'sup' });
  const fr = Object.freeze(out.map((s) => Object.freeze(s)));
  starsCache.set(code, fr);
  return fr;
}
let cardIdx = null;
/** 这张卡属于哪些星座：[{code, char, star, role}]（按 主星 > 终星 > 辅星 排；现有数据里一张卡最多属于一个流派）。升级版同本体。 */
export function cardCst(id) {
  if (!cardIdx) {
    cardIdx = new Map();
    for (const { code, char } of cstCodes()) cstStars(code).forEach((s, i) => {
      const a = cardIdx.get(s.id) || [];
      a.push(Object.freeze({ code, char, star: i, role: s.role }));
      cardIdx.set(s.id, a);
    });
    for (const a of cardIdx.values()) a.sort((x, y) => ROLE_ORDER.indexOf(x.role) - ROLE_ORDER.indexOf(y.role));
  }
  const key = id && typeof id === 'object' ? id.id : id;
  return cardIdx.get(key) || [];
}

/* ---------- 布局 ---------- */
const layoutCache = new Map();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angOf = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const normAng = (d) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
/** 弧上两点之间的弧中点（取劣弧）。 */
function arcMid(arc, a, b) {
  const c = [arc[0], arc[1]], r = arc[2];
  const a0 = angOf(c, a), m = a0 + normAng(angOf(c, b) - a0) / 2;
  return [c[0] + r * Math.cos(m), c[1] + r * Math.sin(m)];
}
const segLen = (arc, a, b) => {
  if (!arc) return dist(a, b);
  const c = [arc[0], arc[1]];
  return Math.abs(normAng(angOf(c, b) - angOf(c, a))) * arc[2];
};
/**
 * n 颗星的布局：{ pts: [[x, y]…]（第 i 颗 = 第 i 张卡）, edges: [[i, j, arc?]…], key: 关键星个数 }。
 * 关键星比 n 多 → 按 order 从后往前删（笔画跳过被删的点）；比 n 少 → 反复在"最长的一段"中点插星（弧线笔画插在弧上；等长取先出现的）。
 */
export function cstLayout(code, n) {
  const ck = code + '#' + n;
  if (layoutCache.has(ck)) return layoutCache.get(ck);
  const S = CST_SHAPES[code] || FALLBACK;
  n = Math.max(1, n | 0);
  const keep = S.order.slice(0, Math.min(n, S.order.length));
  const pts = keep.map((k) => S.pts[k].slice());
  // 笔画 → 点序号序列（被删的点跳过）
  let strokes = S.strokes.map((s) => ({ seq: s.p.filter((k) => keep.includes(k)).map((k) => keep.indexOf(k)), closed: !!s.closed, arc: s.arc || null }))
    .filter((s) => s.seq.length >= 2).map((s) => (s.closed && s.seq.length < 3 ? Object.assign(s, { closed: false }) : s));
  while (pts.length < n) {
    let best = null;
    strokes.forEach((s, si) => {
      const m = s.seq.length, segs = s.closed ? m : m - 1;
      for (let j = 0; j < segs; j++) {
        const a = s.seq[j], b = s.seq[(j + 1) % m], L = segLen(s.arc, pts[a], pts[b]);
        if (!best || L > best.L + 1e-9) best = { L, si, j, a, b };
      }
    });
    if (!best) { pts.push([0.5, 0.5]); continue; }      // 只有一颗关键星时（不会发生在现有数据上）
    const s = strokes[best.si];
    const mid = s.arc ? arcMid(s.arc, pts[best.a], pts[best.b]) : [(pts[best.a][0] + pts[best.b][0]) / 2, (pts[best.a][1] + pts[best.b][1]) / 2];
    pts.push(mid);
    s.seq.splice(best.j + 1, 0, pts.length - 1);
  }
  const edges = [];
  for (const s of strokes) {
    const m = s.seq.length, segs = s.closed ? m : m - 1;
    for (let j = 0; j < segs; j++) edges.push([s.seq[j], s.seq[(j + 1) % m], s.arc]);
  }
  const out = Object.freeze({ pts: Object.freeze(pts.map((p) => Object.freeze(p))), edges: Object.freeze(edges), key: keep.length });
  layoutCache.set(ck, out);
  return out;
}

/** 图的拓扑量（单测与设计文档用）：{comps, cycles, leaves, maxDeg, aspect}。 */
export function cstTopology(code, n) {
  const L = cstLayout(code, n), V = L.pts.length, deg = new Array(V).fill(0), par = [...Array(V).keys()];
  const find = (x) => (par[x] === x ? x : (par[x] = find(par[x])));
  for (const [a, b] of L.edges) { deg[a]++; deg[b]++; par[find(a)] = find(b); }
  const comps = new Set([...Array(V).keys()].map(find)).size;
  const xs = L.pts.map((p) => p[0]), ys = L.pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  return { comps, cycles: L.edges.length - V + comps, leaves: deg.filter((d) => d === 1).length, maxDeg: Math.max(...deg), aspect: Math.round((w / h) * 100) / 100 };
}

/* ---------- SVG ---------- */
const r2 = (v) => Math.round(v * 100) / 100;
const PAD = 2.6, BOX = 24 - 2 * PAD;          // 24 网格，四周留 2.6（星点半径 + 光晕）
const P = (p) => [PAD + p[0] * BOX, PAD + p[1] * BOX];
const svgCache = new Map();
/**
 * 星座 SVG 串。
 * @param {string} code  流派代号（L1…G3）
 * @param {Object} [o]
 * @param {number} [o.size=24]       显示尺寸（px；线宽与星点按尺寸做光学补偿：小图加粗保剪影）
 * @param {boolean[]} [o.lit]       每颗星点没点亮（进度画法）；缺省 = 徽章画法（全部星都亮，形状 + 颜色就是身份）
 * @param {number} [o.mark]         强调哪颗星（卡面徽章：这张卡是哪颗星；其余星压淡）
 * @param {number} [o.pv]           预览：选这张卡会点亮的星（金色聚焦环 + 半亮；金色是界面的"可交互 / 聚焦"色，不是流派色）
 * @param {boolean} [o.formed]      已成型：亮线加粗一档
 * @param {boolean} [o.disc]        画靛釉圆底（语义色只落在靛底上：织星白瓷规则 2）
 * @param {string} [o.cls]          额外类名；@param {string} [o.title]  无障碍名
 */
export function cstSVG(code, o) {
  o = o || {};
  const size = o.size || 24;
  const ck = [code, size, o.lit ? o.lit.map((b) => (b ? 1 : 0)).join('') : '-', o.mark, o.pv, o.formed ? 1 : 0, o.disc ? 1 : 0, o.cls || '', o.title || ''].join('|');
  const hit = svgCache.get(ck);
  if (hit) return hit;
  const n = cstStars(code).length || CST_SHAPES[code]?.order.length || 4;
  const L = cstLayout(code, n), k = size / 24;                       // 1 网格单位 = k px
  const lw = Math.min(2.4, Math.max(1.3, size / 50)) / k;           // 线宽（光学补偿）：≤ 65px 时 1.3px，104px 约 2.1px，封顶 2.4px（折回网格单位）
  const rc = Math.min(5.5, Math.max(1.7, size * 0.034)) / k;        // 主星 / 终星半径：小图至少 1.7px（卡面 24px 徽章也看得出星点）
  const rs = rc * 0.68;                                              // 辅星半径
  const stars = cstStars(code);
  const role = (i) => (stars[i] ? stars[i].role : 'sup');
  const mark = !o.lit && o.mark != null;
  const lit = (i) => (o.lit ? !!o.lit[i] : true);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let s = `<svg class="cst cst-${code}${o.lit ? ' is-prog' : mark ? ' is-mark' : ' is-id'}${o.formed ? ' is-formed' : ''}${o.cls ? ' ' + o.cls : ''}" viewBox="0 0 24 24" width="${size}" height="${size}" data-cst="${code}"${o.title ? ` role="img" aria-label="${esc(o.title)}"` : ' aria-hidden="true"'} style="--cst-lw:${r2(lw)}">`;
  if (o.disc) s += '<circle class="cst-bg" cx="12" cy="12" r="11.6"/>';
  // 连线：两端都亮 = 亮线；否则暗线（实线，不用虚线：虚线在本项目只表示"未定"）
  for (const [a, b, arc] of L.edges) {
    const [x1, y1] = P(L.pts[a]), [x2, y2] = P(L.pts[b]), on = lit(a) && lit(b);
    let d;
    if (arc) {
      const R = arc[2] * BOX, c = [arc[0], arc[1]];
      d = `M${r2(x1)} ${r2(y1)}A${r2(R)} ${r2(R)} 0 0 ${normAng(angOf(c, L.pts[b]) - angOf(c, L.pts[a])) > 0 ? 1 : 0} ${r2(x2)} ${r2(y2)}`;
    } else d = `M${r2(x1)} ${r2(y1)}L${r2(x2)} ${r2(y2)}`;
    s += `<path class="cst-ln${on ? ' on' : ''}" d="${d}"/>`;
  }
  // 星点：亮 = 实心 + 淡晕；暗（进度画法里没点亮）= 空心细圈；强调画法里其余星 = 实心压淡；
  // 主星 / 终星大、辅星小；终星在大图上多一枚四角星芒（和图标体系的星芒同形）
  L.pts.forEach((p, i) => {
    const [x, y] = P(p), big = role(i) !== 'sup', r = big ? rc : rs, on = lit(i), me = mark && o.mark === i;
    const st = mark ? (me ? ' on me' : ' dim') : on ? ' on' : '';
    if (on && (!mark || me)) s += `<circle class="cst-halo${me ? ' me' : ''}" cx="${r2(x)}" cy="${r2(y)}" r="${r2(r * (me ? 2.4 : 2))}"/>`;
    if (o.pv === i) s += `<circle class="cst-pv" cx="${r2(x)}" cy="${r2(y)}" r="${r2(r * 2.2)}"/>`;
    s += `<circle class="cst-st ${role(i)}${st}${o.pv === i ? ' pv' : ''}" cx="${r2(x)}" cy="${r2(y)}" r="${r2(me ? r * 1.35 : on || mark ? r : r * 0.9)}" data-i="${i}"/>`;
    if (role(i) === 'fin' && on && !mark && size >= 40) {
      const R = r * 2.6, w = R * 0.28 * Math.SQRT1_2;
      s += `<path class="cst-spk" d="M${r2(x)} ${r2(y - R)}L${r2(x + w)} ${r2(y - w)}L${r2(x + R)} ${r2(y)}L${r2(x + w)} ${r2(y + w)}L${r2(x)} ${r2(y + R)}L${r2(x - w)} ${r2(y + w)}L${r2(x - R)} ${r2(y)}L${r2(x - w)} ${r2(y - w)}Z"/>`;
    }
  });
  s += '</svg>';
  svgCache.set(ck, s);
  return s;
}

/** 卡面徽章的位置（卡面 168×236 坐标）：卡窗左下角、类型图标正上方，圆心与费用章同一竖线 x 21。
 *  候选对比见 design/流派星座_v1.md §4：右下角会压住 6 / 46 张人物卡的枪口 / 持剑手，卡框下沿在瓷面上且压 4 行说明，顶沿会撞出框的剑光。
 *  这块在人物卡图"左 / 下渐隐"的区域里，46 张人物图的关键部位都不在这里（单测核对）；它也是卡面禁区（art/frame.js keepOut "星座徽"）。 */
export const CST_FACE = Object.freeze({ cx: 21, cy: 99, d: 24 });

/** 卡面徽章（card.js 调）：这张卡属于的第一个星座，强调它自己那颗星；不属于任何流派 → 空串。 */
export function cardBadgeSVG(id, size) {
  const c = cardCst(id)[0];
  if (!c) return '';
  return cstSVG(c.code, { size: size || CST_FACE.d, mark: c.star, disc: true, cls: 'cst-face' });
}
