/* 战场几何（纯函数，不碰 DOM，node 可直接测）：凝视线 / "？"分叉 / 横扫、聚焦圈、命中矩形、意图文字、前冲落点。
 * 坐标一律 1600×900 设计坐标；站位只来自 vm.scene 与编队结果（layout.fig 的产物）。
 */
import { PIDS } from '../contracts.js';
import { r1 } from './dom.js';

/** 二次贝塞尔的控制点：两端中点，再比较高的一端高出 lift（打后排的线拱过前排的头，UI设计/坑.md #69）。 */
export function bend(a, b, lift) {
  return { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift };
}
export function qPath(a, c, b) {
  return 'M' + r1(a.x) + ' ' + r1(a.y) + ' Q' + r1(c.x) + ' ' + r1(c.y) + ' ' + r1(b.x) + ' ' + r1(b.y);
}
export function linePath(a, b) {
  return 'M' + r1(a.x) + ' ' + r1(a.y) + ' L' + r1(b.x) + ' ' + r1(b.y);
}
/** 星光连线（scene.link 的二次贝塞尔）的 path。 */
export function linkPath(l) {
  return 'M' + r1(l.x0) + ' ' + r1(l.y0) + ' Q' + r1(l.cx) + ' ' + r1(l.cy) + ' ' + r1(l.x1) + ' ' + r1(l.y1);
}

/** 横扫：存活者脚下的斜线椭圆。 */
export function sweepRing(f) { return { cx: r1(f.x), cy: r1(f.y), rx: r1(96 * f.s), ry: r1(26 * f.s) }; }
/** 瞄准目标脚下的聚焦圈（骨架 drawL4 同款尺寸）。 */
export function focusRing(f) { return { cx: r1(f.x), cy: r1(f.y), rx: r1(f.box.w * 0.42), ry: r1(12 * f.s + 4) }; }
/** 本机脚下的识别色光圈。 */
export function localRing(f) { return { cx: r1(f.x), cy: r1(f.y), rx: r1(78 * f.s), ry: r1(19 * f.s) }; }

const NONE = Object.freeze({ kind: 'none' });
const EMPTY = Object.freeze([]);

/* —— 避让：凝视线不能穿过别的敌人的意图牌（意图层在 L4 之上，线被牌盖住后看起来像从那只敌人的牌底下"长出来"）——
 * 控制点横坐标恒为两端中点，因此 x(t) 线性。只需在每个障碍覆盖的区间检查 y(t) 的极值，窄角也不会漏掉。 */
export const GAZE_PAD = 8, GAZE_STEP = 12, GAZE_MAX = 360;

function hits(a, c, b, obs) {
  const dx = b.x - a.x, slope = 2 * (c.y - a.y), curve = b.y - 2 * c.y + a.y;
  const yAt = t => a.y + t * (slope + curve * t);
  const vertex = curve ? -slope / (2 * curve) : -1;
  for (const r of obs) {
    const left = r.x - GAZE_PAD, right = r.x + r.w + GAZE_PAD;
    let lo = 0, hi = 1;
    if (dx) {
      const t1 = (left - a.x) / dx, t2 = (right - a.x) / dx;
      lo = Math.max(0, Math.min(t1, t2));
      hi = Math.min(1, Math.max(t1, t2));
      if (lo > hi) continue;
    } else if (a.x < left || a.x > right) continue;
    const y0 = yAt(lo), y1 = yAt(hi);
    const extreme = vertex > lo && vertex < hi ? yAt(vertex) : y0;
    if (Math.max(y0, y1, extreme) >= r.y - GAZE_PAD &&
        Math.min(y0, y1, extreme) <= r.y + r.h + GAZE_PAD) return true;
  }
  return false;
}
/** 从 base 起抬高，直到 a → b 的曲线避开全部障碍；ctrl(lift) 给出控制点。返回 {c, lift}。 */
export function clearCtrl(a, b, base, obs, ctrl) {
  let lift = base, c = ctrl(lift);
  if (!obs || !obs.length) return { c, lift };
  while (lift < GAZE_MAX && hits(a, c, b, obs)) { lift += GAZE_STEP; c = ctrl(lift); }
  return { c, lift };
}
/** 直线类（横扫、分叉主干）的控制点：两端中点再抬 lift（lift 0 = 直线）。 */
const midCtrl = (a, b) => (lift) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - lift });
/** 点名类的控制点：bend（打后排的线拱过前排的头）。 */
const bendCtrl = (a, b) => (lift) => bend(a, b, lift);
/** 先直线，挡到了再改成抬高的曲线（没障碍时 path 写法与旧版一致：M … L …）。 */
function straight(a, b, obs) {
  const r = clearCtrl(a, b, 0, obs, midCtrl(a, b));
  return r.lift > 0 ? qPath(a, r.c, b) : linePath(a, b);
}

/**
 * 一只敌人的凝视线几何。
 * iv = IntentView（null = 不画）；from = 起点（意图牌顶边中点）；players = scene.players（fig + slot）；
 * lift = scene.P.gazeLift（front / back）；alive(pid) → 该玩家是否存活（横扫、分叉只画存活者）；
 * obs = 要避开的矩形（别的存活敌人的意图牌，设计坐标 {x, y, w, h}），可省。
 * 返回：
 *   { kind: 'line', target, revealed, d }            点名（revealed：由"？"揭晓而来，画成实线）
 *   { kind: 'fork', stem, fork:{x,y}, branches:[{pid,d}] }   凝视：？（白色虚线分叉，分叉点画"？"）
 *   { kind: 'sweep', links:[{pid,d}], pids:[…] }      横扫（椭圆由调用方按 pids 合并画，避免两只横扫怪叠两层）
 *   { kind: 'none' }
 */
export function gazePlan(iv, from, players, lift, alive, obs) {
  const t = iv && iv.target;
  if (!t || !from) return NONE;
  obs = obs || EMPTY;
  if (t === 'p1' || t === 'p2') {
    const tp = players[t];
    if (!tp) return NONE;
    const r = clearCtrl(from, tp.chest, lift[tp.slot] || 0, obs, bendCtrl(from, tp.chest));
    return { kind: 'line', target: t, revealed: !!(iv.cands && iv.cands.length > 1), d: qPath(from, r.c, tp.chest) };
  }
  if (t === '?') {
    const a = players.p1.chest, b = players.p2.chest;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const F = { x: r1(from.x + (mid.x - from.x) * 0.42), y: r1(from.y + (mid.y - from.y) * 0.42 - 34) };
    // 分叉点上的"？"圈（半径 13）不能压在别的意图牌上：落进去就抬到那张牌的顶边之上
    for (let k = 0; k < obs.length; k++) {
      const o = obs[k];
      if (F.x >= o.x - 13 - GAZE_PAD && F.x <= o.x + o.w + 13 + GAZE_PAD && F.y >= o.y - 13 - GAZE_PAD && F.y <= o.y + o.h + 13 + GAZE_PAD) F.y = r1(o.y - 13 - GAZE_PAD - 2);
    }
    const ids = (iv.cands && iv.cands.length ? iv.cands : PIDS).filter((pid) => players[pid] && alive(pid));
    const branches = ids.map((pid) => {
      const tp = players[pid];
      const r = clearCtrl(F, tp.chest, (lift[tp.slot] || 0) * 0.6, obs, bendCtrl(F, tp.chest));
      return { pid, d: qPath(F, r.c, tp.chest) };
    });
    return { kind: 'fork', stem: straight(from, F, obs), fork: F, branches };
  }
  if (t === 'both') {
    const pids = PIDS.filter((pid) => players[pid] && alive(pid));
    const links = pids.map((pid) => ({ pid, d: straight(from, { x: players[pid].x, y: players[pid].y - 6 }, obs) }));
    return { kind: 'sweep', links, pids };
  }
  return NONE;
}

/** 常规攻击显示每段伤害。冰系减伤按人结算整招，横扫 / 未揭晓目标的两种结果依照 1P、2P 顺序显示。 */
export function intentNumber(iv) {
  if (!iv) return '';
  if (iv.iceDamage?.length) {
    const [first, second] = iv.iceDamage;
    return second == null || first === second ? String(first) : first + '/' + second;
  }
  if (iv.kind === 'attack' && iv.dmg === 0) return iv.hits > 1 ? '0×' + iv.hits : '0';
  if (iv.dmg > 0) return iv.hits > 1 ? iv.dmg + '×' + iv.hits : String(iv.dmg);
  if (iv.block > 0) return String(iv.block);
  return '';
}

/** 意图的显示键：内容不变就不重写意图牌（只含画面会用到的字段）。 */
export function intentKey(iv, hasIcon) {
  if (!iv) return '';
  return [iv.kind, iv.dmg | 0, iv.hits | 0, iv.block | 0, iv.target || '', iv.charged ? 1 : 0, iv.frozen ? 1 : 0, (iv.iceDamage || []).join('/'), (iv.extra || []).join('.'), hasIcon ? 1 : 0].join('|');
}

/**
 * 单位的命中矩形（hitTest / 指针命中区）：身体宽 ≈ 框宽 × 0.72（框里含武器余量，UI设计/坑.md #70），整框高；lift = 星魂上浮量。
 * out 复用调用方的对象（不在每次 update 里 new）。
 */
export function bodyRect(f, lift, out) {
  out.x = f.x - f.box.w * 0.36;
  out.y = f.box.y - lift;
  out.w = f.box.w * 0.72;
  out.h = f.box.h;
  return out;
}
export function inRect(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/**
 * 前冲落点（骨架 §5.1 ②：目标框外侧 50px，脚底高度）。self / tgt 都是 fig；返回相对自身脚底的位移 {dx, dy}。
 * 玩家在左打右边的敌人 → 停在目标框左侧；敌人在右打左边的玩家 → 停在目标框右侧。
 */
export function lungeOffset(self, tgt) {
  const toRight = tgt.x > self.x;
  const x = toRight ? tgt.box.x - 50 : tgt.box.x + tgt.box.w + 50;
  return { dx: r1(x - self.x), dy: r1(tgt.y - self.y) };
}

/** 两个 fig 的"中间站位"（横扫 / 未揭晓时前冲的目标），只取 x / y / box，够 lungeOffset 用。 */
export function midFig(a, b) {
  if (!b) return a;
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, w = (a.box.w + b.box.w) / 2, h = (a.box.h + b.box.h) / 2;
  return { x, y, box: { x: x - w / 2, y: y - h, w, h } };
}
