/* 星球地图（多幕：参数按幕取，src/run/acts.js mapOpts；第一幕缺省）：生成（局内流程 §1.4 M1–M6 + v1.2 分头行动）与几何（手绘地表上的坐标、星丝路线）。
 * 生成移植自主流程灰盒 v1.2（work/flow_sim/map_econ.mjs --v12 同一套约束）：6 次随机游走、相邻列道差 ≤ 1 且不交叉；
 *   固定列 1 普通战 / 6 宝箱 / 10 门前营地；自由节点按权重 F30 Q18 E26 C14 S18（v1.3：C 12 → 14）；精英 / 商店 / 营地不连同类、同父兄弟不同类；
 *   精英第 3 列起，营地、商店第 2 列起（倒数第 2 列不放营地）；店∥营双节点（D）每图尝试三次（v1.3：原两次）、每次 80%、第 3 至倒数第 3 列、父子兄弟不相邻同类；
 *   校验：商店 ≥ 2 且第 3–6 列至少一家；存在精英 ≤ 1 和 ≥ 2 的路线；每条路线普通战 ≥ 3。
 * 节点键："c,l"（第 c 层、上数第 l+1 道）；坠落点 'S'、首领 'B'。状态纯 JSON（存档直接存）。 */
import { ACT1_MAP, MAP_K } from './data/act1_map.js';

export const COLS = 10, LANES = 6;
export const MAP_DEFAULTS = Object.freeze({ get wt() { return WT; } });
const WALKS = 6, FIXED = { 1: 'F', 6: 'T', 10: 'C' }, WT = { F: 30, Q: 18, E: 26, C: 14, S: 18 }, NO_REP = ['E', 'S', 'C'];
function allowedT(t, c, O) { if (t === 'E' && c < 3) return false; if (t === 'C' && (c < 2 || c === O.cols - 1)) return false; if (t === 'S' && c < 2) return false; return true; }

function genStructure(R, O) {
  const COLS = O.cols;
  const edges = new Set(), has = Array.from({ length: COLS + 2 }, () => new Array(LANES).fill(false));
  let first = -1;
  for (let w = 0; w < WALKS; w++) {
    let lane = Math.floor(R.rnd('map') * LANES);
    if (w === 1) while (lane === first) lane = Math.floor(R.rnd('map') * LANES);
    if (w === 0) first = lane;
    has[1][lane] = true;
    for (let c = 1; c < COLS; c++) {
      let cand = [lane - 1, lane, lane + 1].filter((n) => n >= 0 && n < LANES);
      cand = cand.filter((n) => {
        for (const e of edges) {
          const [a, b] = e.split('>'); const [ca, la] = a.split(',').map(Number); const lb = +b.split(',')[1];
          if (ca !== c) continue;
          if ((lane < la && n > lb) || (lane > la && n < lb)) return false;
        }
        return true;
      });
      if (!cand.length) cand = [lane];
      const n = cand[Math.floor(R.rnd('map') * cand.length)];
      edges.add(`${c},${lane}>${c + 1},${n}`); has[c + 1][n] = true; lane = n;
    }
  }
  const nodes = [];
  for (let c = 1; c <= COLS; c++) for (let l = 0; l < LANES; l++) if (has[c][l]) nodes.push(`${c},${l}`);
  const kids = {}, pars = {};
  for (const e of edges) {
    const [a, b] = e.split('>');
    (kids[a] = kids[a] || []).includes(b) || kids[a].push(b);
    (pars[b] = pars[b] || []).includes(a) || pars[b].push(a);
  }
  return { nodes, kids, pars };
}

function assignTypes(m, R, O) {
  const type = {};
  const byCol = {};
  for (const k of m.nodes) {
    const c = +k.split(',')[0];
    (byCol[c] = byCol[c] || []).push(k);
  }
  const ringDist = (l1, l2) => {
    const d = Math.abs(l1 - l2);
    return Math.min(d, LANES - d);
  };
  for (const k of m.nodes) {
    const [c, lane] = k.split(',').map(Number);
    if (O.fixed[c]) { type[k] = O.fixed[c]; continue; }
    const parT = (m.pars[k] || []).map((p) => type[p]);
    const sib = new Set();
    for (const p of m.pars[k] || []) for (const s of m.kids[p] || []) if (s !== k && type[s]) sib.add(type[s]);
    // 同环去重约束（11.27 #2）：同一星环同类节点最多 2 个；非普通战节点尽量不重复（避免转盘失去意义）
    const ringNodes = byCol[c] || [];
    const ringSize = ringNodes.length;
    const colCnt = {};
    const colLanes = {};
    for (const rk of ringNodes) {
      const rt = type[rk];
      if (!rt) continue;
      colCnt[rt] = (colCnt[rt] || 0) + 1;
      (colLanes[rt] = colLanes[rt] || []).push(+rk.split(',')[1]);
    }
    const baseOpts = Object.entries(O.wt).filter(([t]) => allowedT(t, c, O) && !(NO_REP.includes(t) && parT.includes(t)) && !sib.has(t));
    const nonFAt2 = Object.entries(colCnt).filter(([t, n]) => t !== 'F' && n >= 2).length;
    // 第一档严格：非 F 节点在环大小 <= 4 时上限 1，>= 5 时全环最多允许 1 种非 F 节点到 2；F 上限 2（保证每条路仍能满足普通战 >= 3）
    let opts = baseOpts.filter(([t]) => {
      const n = colCnt[t] || 0;
      if (n >= 2) return false;
      if (t !== 'F' && n >= 1 && (ringSize <= 4 || nonFAt2 >= 1)) return false;
      return true;
    });
    // 若环内已有同类节点，优先选未在同环出现过、或与已有同类槽位距离 >= 2 的类型
    const spaced = opts.filter(([t]) => !(colLanes[t] || []).some((l0) => ringDist(lane, l0) < 2));
    if (spaced.length) opts = spaced;
    // 第二档回退：任意类型在同环至多 2 个
    if (!opts.length) opts = baseOpts.filter(([t]) => (colCnt[t] || 0) < 2);
    // 第三档兜底：若连兄弟去重都卡住，放宽 sib 但仍守同环上限 2
    if (!opts.length) {
      opts = Object.entries(O.wt).filter(([t]) => allowedT(t, c, O) && !(NO_REP.includes(t) && parT.includes(t)) && (colCnt[t] || 0) < 2);
    }
    type[k] = R.wpick('map', opts.length ? opts : [['F', 1]]);
  }
  for (let attempt = 0; attempt < O.splitTries; attempt++) {
    if (R.rnd('map') >= O.splitP) continue;
    const shopCamp = (node) => ['S', 'C', 'D'].includes(type[node]);
    const cands = m.nodes.filter((k) => {
      const c = Number(k.split(',')[0]);
      if (!['S', 'C'].includes(type[k]) || O.fixed[c] || c < 3 || c > O.cols - 2) return false;
      const parents = m.pars[k] || [];
      const siblings = parents.flatMap((p) => m.kids[p]).filter((n) => n !== k);
      return ![...parents, ...siblings, ...(m.kids[k] || [])].some(shopCamp);
    });
    if (cands.length) type[R.pick('map', cands)] = 'D';
  }
  return type;
}
function allPaths(m, type) {
  const res = [];
  const dfs = (k, acc) => { const t = acc.concat(type[k]); const ks = m.kids[k]; if (!ks || !ks.length) { res.push(t); return; } for (const n of ks) dfs(n, t); };
  m.nodes.filter((k) => k.startsWith('1,')).forEach((s) => dfs(s, []));
  return res;
}
const cntT = (p, t) => p.filter((x) => x === t).length;
function validMap(m, type, ps, O) {
  const shops = m.nodes.filter((k) => type[k] === 'S');
  const chestCol = +(Object.keys(O.fixed).find((c) => O.fixed[c] === 'T') || 6);   // 商店保底窗口 = 第 3 列到宝箱列
  if (shops.length < 2 || !shops.some((k) => { const c = +k.split(',')[0]; return c >= 3 && c <= chestCol; })) return false;
  if (!ps.some((p) => cntT(p, 'E') <= 1) || !ps.some((p) => cntT(p, 'E') >= 2)) return false;
  if (ps.some((p) => cntT(p, 'F') < 3)) return false;
  // 同环多样性校验（11.27 #2）：每个自由环同类节点不得 >= 3；3 节点环至少 2 种类型、>= 4 节点环至少 3 种不同类型
  for (let c = 1; c <= O.cols; c++) {
    if (O.fixed[c]) continue;
    const ks = m.nodes.filter((k) => +k.split(',')[0] === c);
    if (ks.length < 3) continue;
    const cnt = {};
    for (const k of ks) cnt[type[k]] = (cnt[type[k]] || 0) + 1;
    if (Math.max(...Object.values(cnt)) >= 3) return false;
    const minKinds = ks.length >= 4 ? 3 : 2;
    if (Object.keys(cnt).length < minKinds) return false;
  }
  return true;
}

/** 生成一张地图（随机只走 run.rs.map）。opts = acts.mapOpts(幕)：{act, cols, fixed, wt, splitTries, splitP}；缺省 = 第一幕。 */
export function genMap(R, opts) {
  const O = Object.assign({ act: 1, cols: COLS, fixed: FIXED, wt: WT, splitTries: 3, splitP: 0.8 }, opts || {});   // v1.3：营地 12 → 14、分头行动尝试 2 → 3 次（局内流程 v1.3 §1.5）
  if (O.line) return lineMap(O);   // 终幕：单线不分叉（不耗随机数）
  for (let tries = 0; tries < 200; tries++) {
    const m = genStructure(R, O);
    for (let k = 0; k < 20; k++) {
      const type = assignTypes(m, R, O), ps = allPaths(m, type);
      if (validMap(m, type, ps, O)) {
        const kids = Object.assign({}, m.kids);
        kids.S = m.nodes.filter((x) => x.startsWith('1,'));
        m.nodes.filter((x) => x.startsWith(O.cols + ',')).forEach((x) => { kids[x] = ['B']; });
        type.S = 'S0'; type.B = 'B';
        return { act: O.act, cols: O.cols, nodes: m.nodes, kids, type, routes: ps.length };
      }
    }
  }
  throw new Error('地图生成失败');
}

/** 单线地图（终幕_v1 §2.1）：每层一个节点、都在第 lane 道，类型按 O.line；起点 → 第 1 层 → … → 最后一层 → 首领。不耗随机数。 */
function lineMap(O) {
  const lane = O.lane == null ? 2 : O.lane, nodes = O.line.map((t, i) => `${i + 1},${lane}`), kids = { S: [nodes[0]] }, type = { S: 'S0', B: 'B' };
  nodes.forEach((k, i) => { kids[k] = [nodes[i + 1] || 'B']; type[k] = O.line[i]; });
  return { act: O.act, cols: O.line.length, nodes, kids, type, routes: 1, line: true };
}

export const colOf = (map, k) => (k === 'S' ? 0 : k === 'B' ? map.cols + 1 : +k.split(',')[0]);
export const laneOf = (k) => (k === 'S' || k === 'B' ? -1 : +k.split(',')[1]);

/** 节点在地图层（显示坐标，原点 = 底图左上角）上的位置。 */
export function nodeXY(k) {
  let p;
  if (k === 'S') p = ACT1_MAP.start;
  else if (k === 'B') p = ACT1_MAP.boss;
  else { const [c, l] = k.split(',').map(Number); p = (ACT1_MAP.slots[c] || [])[l] || [0, 0]; }
  return [Math.round(p[0] * MAP_K), Math.round(p[1] * MAP_K)];
}
export function regionOf(k) {
  const x = k === 'S' ? ACT1_MAP.start[0] : k === 'B' ? ACT1_MAP.boss[0] : (ACT1_MAP.slots[+k.split(',')[0]] || [])[+k.split(',')[1]]?.[0] || 0;
  const r = ACT1_MAP.regions.find(([a, b]) => x >= a && x < b);
  return r ? r[2] : '';
}

/** 从 from 到 target 的一条路线（BFS），没有返回 null。 */
export function routeTo(map, from, target) {
  const prev = { [from]: null }, q = [from];
  while (q.length) {
    const k = q.shift();
    if (k === target) break;
    for (const n of map.kids[k] || []) if (!(n in prev)) { prev[n] = k; q.push(n); }
  }
  if (!(target in prev)) return null;
  const path = [];
  for (let k = target; k; k = prev[k]) path.unshift(k);
  return path;
}
/** 暗域（第三幕_v1 §2.3）：只照亮"当前列 + 前方 lit 列"的节点类型，更远的类型改成 'X'（界面画成没有图标的灰点）；
 *  起点、首领、固定列里的宝箱 / 营地始终可见。返回遮罩后的地图副本（只换 type，结构共享；lit 为空时原样返回）。
 *  只给界面和推荐用（推荐、计划摘要只看得见亮区）；规则层（flow.enterNode 等）照旧读 run.map。 */
export function darkView(map, pos, lit, fixed) {
  if (!lit || !map) return map;
  const pc = colOf(map, pos || 'S'), type = {};
  for (const k of Object.keys(map.type)) {
    const c = colOf(map, k), fx = fixed && (fixed[c] === 'T' || fixed[c] === 'C');
    type[k] = k === 'S' || k === 'B' || c <= pc + lit || fx ? map.type[k] : 'X';
  }
  return Object.assign({}, map, { type, dark: lit });
}
/** 从 from 出发能到的全部节点。 */
export function reachSet(map, from) {
  const out = new Set(), q = [from];
  while (q.length) { const k = q.shift(); for (const n of map.kids[k] || []) if (!out.has(n)) { out.add(n); q.push(n); } }
  return out;
}

/** 星丝：两点之间一段二次贝塞尔（向上拱；跨峡谷的拱得更高）。返回 {d, cx, cy}。r0 / r1 = 两端让开的半径。 */
export function threadPath(a, b, r0, r1) {
  const [x0, y0] = nodeXY(a), [x1, y1] = nodeXY(b);
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const sx = x0 + ux * r0, sy = y0 + uy * r0, ex = x1 - ux * r1, ey = y1 - uy * r1;
  const midImgX = (x0 + x1) / 2 / MAP_K;
  const crossing = midImgX > ACT1_MAP.canyon[0] && midImgX < ACT1_MAP.canyon[1];
  const lift = Math.min(70, L * (crossing ? 0.16 : 0.06));
  // 法线朝上（屏幕 y 负方向）
  let nx = -uy, ny = ux; if (ny > 0) { nx = -nx; ny = -ny; }
  const cx = (sx + ex) / 2 + nx * lift, cy = (sy + ey) / 2 + ny * lift;
  const f = (v) => Math.round(v * 10) / 10;
  return { d: `M${f(sx)},${f(sy)}Q${f(cx)},${f(cy)} ${f(ex)},${f(ey)}`, crossing };
}
