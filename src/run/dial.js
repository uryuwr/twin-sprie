/* 星环拨转（v2 纯规则层）：纯函数、纯 JSON、零 DOM 依赖、零随机数消耗。
 * 映射：兼容 10/9 层 × 6 道（lane = 0..5）的 run.map 拓扑；第 4 幕 / 单线地图不支持拨转（dial = null）。
 * 角度口径（与 UI 100% 严格对齐）：
 *   第 c 层（1 ≤ c ≤ map.cols）的物理槽位 phys = (lane + (rot[c] || 0)) mod 6；
 *   奇数层基准角 phys * 60 + 30（0,1 落 [15°,135°] 星辉盛区，3,4 落 [195°,315°] 星蚀暗区）；
 *   偶数层基准角 phys * 60（1,2 落 [15°,135°] 星辉盛区，4,5 落 [195°,315°] 星蚀暗区）。 */
import { colOf, laneOf } from './map.js';
import { actOf } from './acts.js';
import * as PL from './plan.js';

export const DIAL_MAX_CHARGES = 3;
export const DIAL_SONAR_COST = 20;
export const DIAL_ELITE_CAP = 3;
export const DIAL_CAMP_CAP = 3;
export const DIAL_HOP_DEG = 65;

export const mod = (n, m) => ((n % m) + m) % m;

/** 初始化本幕星盘状态；第 4 幕或单线地图返回 null。不消耗任何随机数。 */
export function initDial(act) {
  const a = actOf(act || 1);
  if ((act | 0) >= 4 || a.line) return null;
  return { charges: DIAL_MAX_CHARGES, maxCharges: DIAL_MAX_CHARGES, rot: {}, sonar: false };
}

/** 节点 k 在当前拨转下的物理槽位（0..5；'S' 和 'B' 返回 0）。 */
export function physOf(map, dial, k) {
  if (k === 'S' || k === 'B') return 0;
  const lane = laneOf(k);
  if (!dial || !map || map.line) return lane;
  const c = colOf(map, k);
  return mod(lane + ((dial.rot && dial.rot[c]) || 0), 6);
}

/** 物理槽位在第 c 层的天球角度（deg，0° = 正上方，顺时针）。 */
export function angleOfSlot(col, phys) {
  if (col <= 0) return 180;
  return col % 2 === 1 ? phys * 60 + 30 : phys * 60;
}

/** 节点 k 在当前拨转下的天球角度（deg）。 */
export function angleOfNode(map, dial, k) {
  if (k === 'S') return 180;
  if (k === 'B') return 0;
  const c = colOf(map, k);
  return angleOfSlot(c, physOf(map, dial, k));
}

/** 根据天球连续角度判定扇区（供拖动过程中的实时变色与规则统一）。 */
export function zoneByDeg(deg) {
  const a = mod(deg, 360);
  if (a >= 15 && a <= 135) return 'radiant';
  if (a >= 195 && a <= 315) return 'eclipse';
  return 'neutral';
}

/** 节点 k 当前所在天象扇区：'radiant' | 'eclipse' | 'neutral'。 */
export function zoneOf(map, dial, k) {
  if (!dial || !map || map.line) return 'neutral';
  const c = colOf(map, k);
  if (c < 1 || c > map.cols) return 'neutral';
  const p = physOf(map, dial, k);
  if (c % 2 === 1) {
    if (p === 0 || p === 1) return 'radiant';
    if (p === 3 || p === 4) return 'eclipse';
    return 'neutral';
  }
  if (p === 1 || p === 2) return 'radiant';
  if (p === 4 || p === 5) return 'eclipse';
  return 'neutral';
}

/** 单环最短净格数（mod 6 取最短弧 0..3）。 */
export function netStepDiff(fromStep, toStep) {
  const d = mod(toStep - fromStep, 6);
  return d <= 3 ? d : 6 - d;
}

/** 计算 deltas = { [col]: deltaInt } 的总校准费用。 */
export function dialCost(dial, deltas) {
  if (!deltas || typeof deltas !== 'object') return 0;
  let cost = 0;
  for (const v of Object.values(deltas)) {
    if (!Number.isInteger(v)) continue;
    cost += netStepDiff(0, v);
  }
  return cost;
}

const circDist = (p1, p2) => netStepDiff(p1, p2);
const angDist = (a, b) => {
  const d = mod(a - b, 360);
  return d <= 180 ? d : 360 - d;
};

/**
 * 纯函数重算受拨转影响层边界的 kids 连通性（返回新的 kids 映射，不修改原 map）。
 * - changedCols: 发生净旋转的列集合（Iterable<number>）。
 * - 不修改 col < posCol 的已走过边。
 * - 当 leftCol === 0（起点 'S' → 第 1 层）：连向当前最接近 180°（phys 2, 3）的 2–3 个第 1 层节点。
 * - 当 1 <= leftCol < map.cols：先按物理邻近角（≤ 45°，即 ±30° 径向相邻槽位）重连；
 *   若无出度则落回 circDist ≤ 1 或最近节点；若 rightCol 有节点无入度，从 leftCol 最近节点补连。
 * - 最终反向可达校验确保 pos 出发的每个下游节点必可达 'B'，杜绝死路。
 */
export function recomputeKids(map, dial, pos, changedCols) {
  const kids = {};
  for (const [k, arr] of Object.entries(map.kids || {})) kids[k] = arr.slice();
  if (!dial || map.line) return kids;

  const posCol = colOf(map, pos || 'S');
  const leftCols = new Set();
  for (const c of changedCols) {
    if (c - 1 >= posCol) leftCols.add(c - 1);
    if (c >= posCol && c < map.cols) leftCols.add(c);
  }
  if (!leftCols.size) return kids;

  const byCol = {};
  for (let c = 1; c <= map.cols; c++) {
    byCol[c] = map.nodes.filter((k) => colOf(map, k) === c)
      .sort((a, b) => physOf(map, dial, a) - physOf(map, dial, b));
  }

  const sortedLeft = [...leftCols].sort((a, b) => a - b);
  for (const lc of sortedLeft) {
    const rc = lc + 1;
    const rNodes = byCol[rc] || [];
    if (!rNodes.length) continue;

    if (lc === 0) {
      const scored = rNodes.map((k) => {
        const p = physOf(map, dial, k);
        const ad = angDist(angleOfSlot(1, p), 180);
        return { k, p, ad, cd: Math.min(circDist(p, 2), circDist(p, 3)) };
      }).sort((x, y) => x.ad - y.ad || x.cd - y.cd || x.p - y.p);
      const bottom = scored.filter((x) => x.p === 2 || x.p === 3);
      let picked;
      if (bottom.length >= 2) {
        picked = bottom.map((x) => x.k);
      } else {
        const take = Math.min(2, scored.length);
        const cutoff = scored[take - 1].ad;
        picked = scored.filter((x, i) => i < take || (i < 3 && x.ad === cutoff)).map((x) => x.k);
      }
      kids.S = picked;
      continue;
    }

    const lNodes = byCol[lc] || [];
    if (!lNodes.length) continue;

    const inDeg = new Map(rNodes.map((k) => [k, 0]));
    for (const a of lNodes) {
      const pa = physOf(map, dial, a);
      const aa = angleOfSlot(lc, pa);
      let out = rNodes.filter((b) => angDist(aa, angleOfSlot(rc, physOf(map, dial, b))) <= 45);
      if (!out.length) {
        out = rNodes.filter((b) => circDist(pa, physOf(map, dial, b)) <= 1);
      }
      if (!out.length) {
        const best = rNodes.slice().sort((x, y) => {
          const px = physOf(map, dial, x), py = physOf(map, dial, y);
          return angDist(aa, angleOfSlot(rc, px)) - angDist(aa, angleOfSlot(rc, py)) || circDist(pa, px) - circDist(pa, py);
        })[0];
        if (best) out = [best];
      }
      kids[a] = out;
      for (const b of out) inDeg.set(b, (inDeg.get(b) || 0) + 1);
    }

    // 补入度：保证 rightCol 中每个节点至少有一条来自 leftCol 的连线，维持全图无孤立点
    for (const b of rNodes) {
      if ((inDeg.get(b) || 0) > 0) continue;
      const pb = physOf(map, dial, b);
      const ab = angleOfSlot(rc, pb);
      const bestA = lNodes.slice().sort((x, y) => {
        const px = physOf(map, dial, x), py = physOf(map, dial, y);
        return angDist(ab, angleOfSlot(lc, px)) - angDist(ab, angleOfSlot(lc, py)) || circDist(pb, px) - circDist(pb, py);
      })[0];
      if (bestA) {
        if (!kids[bestA].includes(b)) kids[bestA].push(b);
        inDeg.set(b, 1);
      }
    }
  }

  // 反向可达校验：确保 pos 出发的每个下游节点必可达 'B'
  const canReachB = new Set(['B']);
  for (let c = map.cols; c >= Math.max(1, posCol); c--) {
    const colNodes = byCol[c] || [];
    for (const a of colNodes) {
      if ((kids[a] || []).some((b) => canReachB.has(b))) canReachB.add(a);
    }
    if (c < map.cols) {
      const nextReach = (byCol[c + 1] || []).filter((b) => canReachB.has(b));
      if (nextReach.length) {
        for (const a of colNodes) {
          if (canReachB.has(a)) continue;
          const pa = physOf(map, dial, a);
          const aa = angleOfSlot(c, pa);
          const best = nextReach.slice().sort((x, y) => {
            const px = physOf(map, dial, x), py = physOf(map, dial, y);
            return angDist(aa, angleOfSlot(c + 1, px)) - angDist(aa, angleOfSlot(c + 1, py));
          })[0];
          if (best) {
            kids[a] = (kids[a] || []).concat(best);
            canReachB.add(a);
          }
        }
      }
    }
  }

  return kids;
}

/**
 * 执行拨转（原地更新 run.dial / run.map.kids / run.plans / run.mv）。
 * @param {Object} run
 * @param {Object} deltas  { [col]: deltaStepsInt }（相对当前 rot[col] 的增量）
 * @returns {{ok: boolean, reason: string, cost?: number}}
 */
export function applyDial(run, deltas) {
  if (!run || !run.map || !run.dial || run.map.line) return { ok: false, reason: '当前星图不支持拨转' };
  if (!deltas || typeof deltas !== 'object' || Array.isArray(deltas)) return { ok: false, reason: '拨转参数格式不对' };

  const posCol = colOf(run.map, run.pos || 'S');
  const entries = [];
  for (const [k, v] of Object.entries(deltas)) {
    const col = Number(k);
    if (!Number.isInteger(col) || col <= posCol || col > run.map.cols) {
      return { ok: false, reason: '只能拨转当前前方未走过的星环' };
    }
    if (!Number.isInteger(v)) return { ok: false, reason: '拨转格数必须是整数' };
    if (netStepDiff(0, v) > 0) entries.push([col, v]);
  }

  if (!entries.length) return { ok: false, reason: '没有需要拨转的星环' };

  const cost = entries.reduce((sum, [, v]) => sum + netStepDiff(0, v), 0);
  if (cost > run.dial.charges) {
    return { ok: false, reason: `校准充能不足：需要 ${cost}，当前仅余 ${run.dial.charges}` };
  }

  const nextRot = Object.assign({}, run.dial.rot);
  const changedCols = [];
  for (const [col, v] of entries) {
    const nv = mod((nextRot[col] || 0) + v, 6);
    if (nv === 0) delete nextRot[col];
    else nextRot[col] = nv;
    changedCols.push(col);
  }

  run.dial.rot = nextRot;
  run.dial.charges -= cost;
  run.map.kids = recomputeKids(run.map, run.dial, run.pos, changedCols);

  if (run.plans) {
    for (const p of ['p1', 'p2']) {
      if (Array.isArray(run.plans[p]) && run.plans[p].length) {
        run.plans[p] = PL.afterMove(run.map, run.pos, run.plans[p]).plan;
      }
    }
  }
  run.mv = null;

  return { ok: true, reason: '', cost };
}

/** 第三幕暗域声呐探测是否可用。 */
export function canSonar(run) {
  return !!(run && run.act === 3 && run.dial && !run.map?.line && !run.dial.sonar && (run.P.p1.gold + run.P.p2.gold >= DIAL_SONAR_COST));
}

/**
 * 第三幕暗域声呐探测（原地扣除共 20 金并置 run.dial.sonar = true）。
 * 按各扣 10 金、不足由另一人补足的口径扣减。
 */
export function applySonar(run) {
  if (!run || !run.dial || run.act !== 3 || run.map?.line) return { ok: false, reason: '当前星域不需要声呐探测' };
  if (run.dial.sonar) return { ok: false, reason: '暗域星点已全部探明' };
  const total = run.P.p1.gold + run.P.p2.gold;
  if (total < DIAL_SONAR_COST) return { ok: false, reason: `两人合计星币不足 ${DIAL_SONAR_COST}（当前 ${total}）` };

  let take1 = Math.min(10, run.P.p1.gold);
  let take2 = Math.min(10, run.P.p2.gold);
  if (take1 + take2 < DIAL_SONAR_COST) {
    const rem = DIAL_SONAR_COST - (take1 + take2);
    if (take1 < 10) take2 += rem;
    else take1 += rem;
  }
  run.P.p1.gold -= take1;
  run.P.p2.gold -= take2;
  run.dial.sonar = true;

  return { ok: true, reason: '', paid: { p1: take1, p2: take2 } };
}

/** 统计本幕已踏入过某类节点的次数（从 run.path 与 map.type 实时推算，不占额外存档字段）。 */
export function actNodeCount(run, type) {
  if (!run || !run.map || !run.map.type) return 0;
  let n = 0;
  for (const k of run.path || []) {
    if (k !== 'S' && k !== 'B' && run.map.type[k] === type) n++;
  }
  return n;
}

/** 若节点 k 因本幕数量上限或不可连走同类而被禁用，返回原因文案，否则返回空串。 */
function capReasonFor(m, k, col, eUsed, cUsed, prevType, freeCampMax) {
  if (!m || !k || k === 'S' || k === 'B') return '';
  const t = m.type[k];
  if (t === 'E') {
    if (eUsed >= DIAL_ELITE_CAP) return `本幕精英已达上限（${DIAL_ELITE_CAP}/${DIAL_ELITE_CAP}）`;
    if (prevType === 'E') return '不可连续挑战精英';
  }
  if (t === 'C' && col < m.cols) {
    if (cUsed >= freeCampMax) {
      return freeCampMax < DIAL_CAMP_CAP
        ? `自由空间补给站已达上限（门前必经第 ${DIAL_CAMP_CAP} 次补给）`
        : `本幕空间补给站已达上限（${DIAL_CAMP_CAP}/${DIAL_CAMP_CAP}）`;
    }
    if (prevType === 'C') return '不可连续进入空间补给站';
  }
  if (t === 'S' && prevType === 'S') return '不可连续进入星际行商';
  return '';
}

export function dialCapReason(run, k) {
  if (!run || !run.map || !k || k === 'S' || k === 'B') return '';
  const hasFinalCamp = !!(run.map.cols && run.map.nodes.some((n) => colOf(run.map, n) === run.map.cols && run.map.type[n] === 'C'));
  const prevType = run.pos && run.pos !== 'S' ? run.map.type[run.pos] : null;
  const freeCampMax = hasFinalCamp ? DIAL_CAMP_CAP - 1 : DIAL_CAMP_CAP;
  return capReasonFor(run.map, k, colOf(run.map, k), actNodeCount(run, 'E'), actNodeCount(run, 'C'), prevType, freeCampMax);
}

/**
 * 纯角度邻近跃迁（去连线规则）：
 * 当前站位前方下一环中，角度差 ≤ DIAL_HOP_DEG（不足 2 个时补最近 2 个）的星位可直接跃迁。
 */
export function dialFacingNodes(map, dial, pos) {
  if (!map || !dial || map.line) return (map && map.kids && map.kids[pos]) ? map.kids[pos].slice() : [];
  const p = pos || 'S', posCol = colOf(map, p);
  if (posCol >= map.cols) return ['B'];
  const nextCol = posCol + 1;
  const nextNodes = map.nodes.filter((k) => colOf(map, k) === nextCol);
  if (!nextNodes.length) return ['B'];
  const curDeg = posCol === 0 ? 180 : angleOfNode(map, dial, p);
  const scored = nextNodes.map((k) => {
    const ph = physOf(map, dial, k);
    return { k, ph, ad: angDist(curDeg, angleOfSlot(nextCol, ph)) };
  }).sort((x, y) => x.ad - y.ad || x.ph - y.ph);
  const within = scored.filter((x) => x.ad <= DIAL_HOP_DEG).map((x) => x.k);
  if (within.length >= 2 || scored.length <= 2) return within.length ? within : scored.map((x) => x.k);
  return scored.slice(0, 2).map((x) => x.k);
}

/**
 * 统一可达规则（与 dialReachSet / dialRoutePlan / dialRecommendAll 共用）：
 * 1) 下一环角度内若有未超限的合法点，仅可走其中合法点；
 * 2) 角度内全部超限、但同环仍有合法点时，把角度最近的那个合法点放进可走集合（不消耗充能）；
 * 3) 整环都没有合法点时，维持放行 facing，允许打破上限。
 */
function stepReachNodes(m, dial, pos, st) {
  const facing = dialFacingNodes(m, dial, pos);
  if (!facing.length || !m || !dial || m.line) return facing;
  const posCol = colOf(m, pos || 'S');
  if (posCol >= m.cols) return facing;
  const nextCol = posCol + 1;
  const ok = (k) => !capReasonFor(m, k, nextCol, st.e, st.c, st.prevType, st.freeCampMax);
  const allowed = facing.filter(ok);
  if (allowed.length) return allowed;
  const nextNodes = m.nodes.filter((k) => colOf(m, k) === nextCol);
  const legal = nextNodes.filter(ok);
  if (legal.length) {
    const curDeg = posCol === 0 ? 180 : angleOfNode(m, dial, pos);
    legal.sort((a, b) => {
      const pa = physOf(m, dial, a), pb = physOf(m, dial, b);
      return angDist(curDeg, angleOfSlot(nextCol, pa)) - angDist(curDeg, angleOfSlot(nextCol, pb)) || (pa - pb);
    });
    return [legal[0]];
  }
  return facing;
}

/** 当前站位在纯角度邻近 + 单幕硬上限下实际可进入的星位集合（同环最近合法点兜底 -> 整环无合法点破限放行）。 */
export function dialReachSet(run, dialOverride) {
  if (!run || !run.map) return [];
  const dial = dialOverride || run.dial;
  if (!dial || run.map.line) return (run.map.kids && run.map.kids[run.pos]) ? run.map.kids[run.pos].slice() : [];
  const hasFinalCamp = !!(run.map.cols && run.map.nodes.some((n) => colOf(run.map, n) === run.map.cols && run.map.type[n] === 'C'));
  return stepReachNodes(run.map, dial, run.pos, {
    e: actNodeCount(run, 'E'),
    c: actNodeCount(run, 'C'),
    prevType: run.pos && run.pos !== 'S' ? run.map.type[run.pos] : null,
    freeCampMax: hasFinalCamp ? DIAL_CAMP_CAP - 1 : DIAL_CAMP_CAP,
  });
}

const RING_NAMES = ['外环', '次环', '中环', '内环'];

/**
 * 给定一条完整路线 path（不含起点，以 'B' 结尾），计算在纯角度邻近规则下需要的最小拨环次数与可见环说明。
 */
export function dialRoutePlan(run, path, mapOverride) {
  const m = mapOverride || (run && run.map);
  if (!run || !m || !run.dial || m.line || !Array.isArray(path) || !path.length) {
    return { totalCost: 0, visCost: 0, visDeltas: {}, allDeltas: {}, visDesc: [] };
  }
  const pos = run.pos || 'S';
  const posCol = colOf(m, pos);
  let prevNode = pos;
  let prevDeg = posCol === 0 ? 180 : angleOfNode(m, run.dial, pos);
  const rot = Object.assign({}, run.dial.rot || {});
  const hasFinalCamp = !!(m.cols && m.nodes.some((n) => colOf(m, n) === m.cols && m.type[n] === 'C'));
  let eUsed = actNodeCount(run, 'E');
  let cUsed = actNodeCount(run, 'C');
  let prevType = pos !== 'S' ? m.type[pos] : null;
  const freeCampMax = hasFinalCamp ? DIAL_CAMP_CAP - 1 : DIAL_CAMP_CAP;
  const allDeltas = {}, visDeltas = {}, visDesc = [];
  let totalCost = 0, visCost = 0;

  for (const k of path) {
    if (k === 'B') break;
    const c = colOf(m, k);
    if (c <= posCol || c > m.cols) continue;
    const baseLane = laneOf(k);
    const curRot = rot[c] || 0;
    const curPhys = mod(baseLane + curRot, 6);

    // 优先检查不拨转（d = 0）时是否已在 stepReachNodes（含同环最近合法点兜底）内
    let bestD = null;
    for (const d of [0, 1, -1, 2, -2, 3]) {
      const nextRot = Object.assign({}, rot);
      if (d !== 0) nextRot[c] = mod(curRot + d, 6);
      const nextDial = { rot: nextRot };
      const reach = stepReachNodes(m, nextDial, prevNode, { e: eUsed, c: cUsed, prevType, freeCampMax });
      if (reach.includes(k)) { bestD = d; break; }
    }
    if (bestD === null) {
      let minAd = 999;
      for (const d of [0, 1, -1, 2, -2, 3]) {
        const ph = mod(curPhys + d, 6);
        const ad = angDist(prevDeg, angleOfSlot(c, ph));
        if (ad < minAd) { minAd = ad; bestD = d; }
      }
      bestD = bestD || 0;
    }

    if (bestD !== 0) {
      const stepCost = netStepDiff(0, bestD);
      allDeltas[c] = bestD;
      totalCost += stepCost;
      rot[c] = mod(curRot + bestD, 6);
      if (c <= posCol + 4) {
        visDeltas[c] = bestD;
        visCost += stepCost;
        const ringIdx = c - posCol - 1;
        const rn = RING_NAMES[ringIdx] || `${c}环`;
        visDesc.push(bestD > 0 ? `${rn}顺转${bestD}格` : `${rn}逆转${-bestD}格`);
      }
    }
    const nt = m.type[k];
    if (nt === 'E') eUsed++;
    if (nt === 'C' && c < m.cols) cUsed++;
    prevType = nt;
    prevNode = k;
    prevDeg = angleOfSlot(c, mod(baseLane + (rot[c] || 0), 6));
  }
  return { totalCost, visCost, visDeltas, allDeltas, visDesc };
}

/**
 * 为 1–3 幕星环拨转星盘计算 6 类全幕推荐航线（综合考虑去连线纯角度跃迁、每幕精英/补给 ≤3 上限与最少拨环次数）。
 * 返回与 PL.recommendAll 同键结构：{ [catKey]: { cat, path, counts, sim, plan } }。
 */
export function dialRecommendAll(run, team, mapOverride) {
  const m = mapOverride || (run && run.map);
  const out = {};
  if (!run || !m || !run.dial || m.line) {
    return PL.recommendAll(m, (run && run.pos) || 'S', team);
  }
  const pos = run.pos || 'S';
  const posCol = colOf(m, pos);
  if (posCol >= m.cols) {
    for (const cat of PL.CATS) {
      out[cat.k] = {
        cat, path: ['B'], counts: PL.counts(m, ['B']),
        sim: PL.simulate(m, ['B'], team),
        plan: { totalCost: 0, visCost: 0, visDeltas: {}, allDeltas: {}, visDesc: [] },
      };
    }
    return out;
  }

  const byCol = {};
  for (let c = posCol + 1; c <= m.cols; c++) {
    byCol[c] = m.nodes.filter((k) => colOf(m, k) === c).map((k) => ({
      k, t: m.type[k], basePhys: physOf(m, run.dial, k),
    }));
  }

  const hasFinalCamp = !!(m.cols && m.nodes.some((n) => colOf(m, n) === m.cols && m.type[n] === 'C'));
  const startE = Math.min(DIAL_ELITE_CAP, actNodeCount(run, 'E'));
  const startC = Math.min(DIAL_CAMP_CAP, actNodeCount(run, 'C'));
  const freeCampMax = hasFinalCamp ? DIAL_CAMP_CAP - 1 : DIAL_CAMP_CAP;
  const startType = pos !== 'S' ? m.type[pos] : null;
  const startDeg = posCol === 0 ? 180 : angleOfNode(m, run.dial, pos);
  const EPS = 1e-6;

  const cmpLex = (a, b) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] > b[i] + EPS) return 1;
      if (a[i] < b[i] - EPS) return -1;
    }
    return 0;
  };
  const catVec = (cat, t) => cat.key.map((term) => term[t] || 0);
  const addVec = (a, b) => a.map((v, i) => v + b[i]);

  for (const cat of PL.CATS) {
    // states: Map<stateKey, { deg, t, e, c, score: number[], rotCost: number, path: string[] }>
    let states = [{ k: pos, deg: startDeg, t: startType, e: startE, c: startC, vec: cat.key.map(() => 0), rotCost: 0, path: [] }];

    for (let col = posCol + 1; col <= m.cols; col++) {
      const colNodes = byCol[col] || [];
      if (!colNodes.length) continue;
      const nextMap = new Map();
      const canRelaxConsec = colNodes.every((n) => (n.t === 'E' || n.t === 'C' || n.t === 'S'));

      for (const st of states) {
        let addedForSt = false;
        const pushState = (node, ph, ndeg, dCost) => {
          const eNext = st.e + (node.t === 'E' ? 1 : 0);
          const cNext = st.c + (node.t === 'C' && col < m.cols ? 1 : 0);
          const nRot = st.rotCost + dCost;
          const nVec = addVec(st.vec, catVec(cat, node.t));
          const nKey = `${node.k}|${ph}|${eNext}|${cNext}`;
          const cur = nextMap.get(nKey);
          const cRes = cur ? cmpLex(nVec, cur.vec) : 1;
          if (!cur || cRes > 0 || (cRes === 0 && nRot < cur.rotCost)) {
            nextMap.set(nKey, { k: node.k, deg: ndeg, t: node.t, e: eNext, c: cNext, vec: nVec, rotCost: nRot, path: st.path.concat([node.k]) });
          }
          addedForSt = true;
        };

        for (const node of colNodes) {
          if (capReasonFor(m, node.k, col, st.e, st.c, st.t, freeCampMax)) continue;
          // 在保持 ≤65° 可跃迁的前提下，考察 d=0 及旋转拨转；若该层 ≤2 个或无需拨转即可到达，d=0
          const deg0 = angleOfSlot(col, node.basePhys);
          const d0ok = angDist(st.deg, deg0) <= DIAL_HOP_DEG || colNodes.length <= 2;
          const candidateDeltas = d0ok ? [0] : [1, -1, 2, -2, 3];
          for (const d of candidateDeltas) {
            const ph = mod(node.basePhys + d, 6);
            const ndeg = angleOfSlot(col, ph);
            if (!d0ok && angDist(st.deg, ndeg) > DIAL_HOP_DEG && candidateDeltas.indexOf(d) < 4) continue;
            pushState(node, ph, ndeg, netStepDiff(0, d));
            if (angDist(st.deg, ndeg) <= DIAL_HOP_DEG) break;
          }
        }

        // 统一可达规则兜底（同 stepReachNodes）：
        // 若不拨转时（d = 0）角度内全部超限，则把同环最近的合法点放入（0 消耗）；整环都无合法点时放行角度内节点打破上限
        const facing0 = colNodes.slice().sort((a, b) => angDist(st.deg, angleOfSlot(col, a.basePhys)) - angDist(st.deg, angleOfSlot(col, b.basePhys)) || (a.basePhys - b.basePhys));
        const within0 = facing0.filter((n) => angDist(st.deg, angleOfSlot(col, n.basePhys)) <= DIAL_HOP_DEG);
        const d0Facing = (within0.length >= 2 || facing0.length <= 2) ? (within0.length ? within0 : facing0) : facing0.slice(0, 2);
        const legalCol = facing0.filter((n) => !capReasonFor(m, n.k, col, st.e, st.c, st.t, freeCampMax));
        if (legalCol.length && d0Facing.every((n) => capReasonFor(m, n.k, col, st.e, st.c, st.t, freeCampMax))) {
          const near = legalCol[0];
          pushState(near, near.basePhys, angleOfSlot(col, near.basePhys), 0);
        } else if (!addedForSt && !legalCol.length) {
          for (const node of d0Facing) pushState(node, node.basePhys, angleOfSlot(col, node.basePhys), 0);
        }
      }

      // 每层保留同主指标前 140 个状态，兼顾血量与极速计算
      states = [...nextMap.values()];
      if (states.length > 140) {
        states.sort((a, b) => cmpLex(b.vec, a.vec) || (a.rotCost - b.rotCost));
        states.length = 140;
      }
    }

    // 选最终最优路径：指标第一 -> 拨环次数第二 -> 血量模拟第三
    let bestPath = null, bestVec = null, bestPlan = null, bestSim = null;
    for (const st of states) {
      const candPath = st.path.concat(['B']);
      const cRes = bestVec ? cmpLex(st.vec, bestVec) : 1;
      if (cRes < 0) continue;
      const plan = dialRoutePlan(run, candPath, m);
      const sim = PL.simulate(m, candPath, team);
      if (
        !bestPath
        || cRes > 0
        || plan.totalCost < bestPlan.totalCost
        || (plan.totalCost === bestPlan.totalCost && (sim.minPct > bestSim.minPct + EPS || (Math.abs(sim.minPct - bestSim.minPct) <= EPS && sim.endPct > bestSim.endPct + EPS)))
      ) {
        bestPath = candPath; bestVec = st.vec; bestPlan = plan; bestSim = sim;
      }
    }
    out[cat.k] = {
      cat,
      path: bestPath,
      counts: PL.counts(m, bestPath),
      sim: bestSim,
      plan: bestPlan,
    };
  }
  return out;
}
