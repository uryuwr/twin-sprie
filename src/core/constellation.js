/* 首领星座盘 + 合体技（design/星座与合体技_v1.md；制作人已定"合体技 + 星座只在首领战"）。
 * 通用机制，按首领配置（敌人定义的 constellation 字段，见 data/enemies.js 的 ise / hengUnion）：
 *   星座盘由若干星位组成；两人打出的牌按规则点亮星位（成出牌者颜色）；某个图形的星位全亮且两种颜色都有 → 星座成立：
 *   触发星座技、图形熄灭；累计 comboAt 个星座 → 合体技解锁，两人都按下（各付代价）→ 结算一次大效果（每场 1 次）。
 * 全部走指令与事件：状态 S.const 纯 JSON（只放动态数据；静态配置按 S.const.src 回查敌人表），结果确定、可回放、进校验和。
 * 本文件不 import engine（避免循环）：改状态 / 发事件的函数由 engine 以 K 传入（K = {emit, setStatus, addBlock, hurtEnemy, drawN}）。
 *
 * 配置（ENEMIES[key].constellation）：
 *   id, name            盘名
 *   phase               本体到第几阶段才开盘（缺省 = 本体生成即开）
 *   slots: [{id, label, match, x, y}]   match：{cost: n}（实付费用 = n）| {costMin, costMax} | {type: 'attack'|'skill'|'power'|'trap'} | {notType} | {any: true}
 *                                        —— 以上是"牌的属性"类，一张牌最多点亮其中 1 颗；
 *                                        {det: true}（这张牌引爆过）| {mark: true}（这张牌刻印过）—— "动作"类，每种动作每张牌最多 1 颗
 *                       x, y：显示位置（以首领星座环中心为原点、环半径为 1 的单位坐标；只给界面用）
 *   shapes: [{id, name, slots: [星位 id], fx: {suppress?, blockBoth?, drawBoth?, dmg?}}]
 *   perTurn             每个己方回合至多成立几个星座（缺省 1）
 *   twins               [[图形 id, 图形 id]]：同一回合内两者都成立时，第二个不受 perTurn 限制（第二幕"摆平"）
 *   suppressCap         压制层数上限（每层 = 下一次 halveIfSuppressed 的招式再减半；缺省 1）
 *   keep                亮星保留几个敌方回合（缺省 1 = 下一个敌方回合开始时熄灭；第三幕"暗星座"可设 2）
 *   spores: {order: [星位 id], max, perTurn}   占位（孢冠的孢子）：每个敌方回合开始按 order 盖住 perTurn 颗没被盖的星位（同时至多 max 颗），
 *                       被盖的不能点亮；每张引爆过的牌先清掉 1 颗（下标最小的）。动态状态 blocked（只在配置了 spores 时有）
 *   shape.fx            suppress（压制层数）| blockBoth | drawBoth | dmg | land（首领落地：high = 0）| clearBlocked（清掉全部占位）
 *   dark: {start, adj}  暗星盘（缄，第二幕首领岗 2026-11-21）：动态 seen（显形的星位）= start ∪ 亮着的星 ∪ 它们 adj 里的相邻星位，
 *                       亮星变化（点亮 / 连星清掉 / 到期熄灭）后重算，有变化才发 constSeen 全量（"只看得见星光附近的星位"，星光灭了重新变暗）；
 *                       只影响显示（boardView 没显形的给 label '?'、hidden），规则照常能点亮
 *   dust（动态，只在有人带「维迦的星屑」时创建）：{p1, p2} 每人这场第一颗星是否已带出相邻星（constLight 带 dustUsed 时置 1）
 *   shape.mode          图形模式：缺省 = 两色都有；'each2' = 两色各 ≥ 2 颗（千须）；'alt' = 3 颗一线中间异色两端同色（霜冠）；判断只在 shapeOk 一处
 *   rotate: [星位 id]   轮转（环暮「晨昏环」，第二幕首领岗 2026-11-21）：按顺时针排好的环；每个敌方回合开始（清盘时）环上的标签 / match
 *                       顺时针挪一格，图形位置不动。动态状态 rot（只在配置了 rotate 时有，constReset 载荷同带 rot）；生效配置一律经 slotAt(cfg, st, i)
 *   首领钩子（敌人定义上，可选）：onConstForm(owner, shape, H) 连星成立、内置效果之后；onCombo(owner, H) 合体技清格挡 / 力量之后、伤害之前
 *   comboAt             第几个星座解锁合体技（缺省按幕取 RULES.comboAt[act]，见 comboAtOf；写了才覆盖）
 *   combo: {id, name, pct? | dmg, cost, clearBlock, clearStr}   合体技：对本体造成 floor(当前阶段最大生命 × 比例)（或固定 dmg）直接伤害；
 *                       比例缺省按幕取 RULES.comboPct[act]（comboPctOf），写了 pct 才覆盖；文案里的 {pct} 现填百分数；
 *                       两人各付 cost 能量（按下时付，取消时退回）；clearBlock / clearStr 先清本体格挡 / 力量
 *
 * 点亮规则（同一套给规则、预览、模拟）：
 *   候选 = 未亮、且 match 命中的星位；排除"会把某个图形补满但图形只有一种颜色"的星位（图形的最后一颗星只能由缺的那种颜色点亮，
 *   一个人永远连不出星座，也堵不死搭档）；在剩下的里取：①能让某图形当场成立的 ②所在图形剩余空位最少的 ③所在图形还缺你这种颜色的
 *   ④星位顺序靠前的。点亮不能覆盖已亮的星位。 */

export const CONST_EV = Object.freeze({
  OPEN: 'constOpen',       // { board }                                  开盘（board = S.const 完整快照）；首领转阶段 / 本体生成时
  LIGHT: 'constLight',     // { slot, by, cause: 'card'|'det'|'mark' }  点亮一颗星位（slot = 下标，by = 颜色 = 出牌者）
  FORM: 'constForm',       // { shape, name, by: [颜色], formed, unlocked, cleared: [下标], twin }   星座成立（随后是星座技的效果事件）
  RESET: 'constReset',     // { lit, ready }                             敌方回合开始：亮星按 keep 熄灭 / 计龄，本回合成立计数与合体按钮清零
  COMBO_READY: 'comboReady', // { pid, on, ready: {p1, p2} }            某人按下 / 取消合体按钮（按下时已付能量，见紧随的 energy）
  COMBO_FIRE: 'comboFire', // { eid, id, name, by: [pid], dmg }          合体技发动（随后是清格挡 / 清力量 / damage{cause: 'combo'}）
  BLOCK: 'constBlock',      // { blocked: [下标], cause: 'spore'|'det'|'form'|'combo' }   占位变化（孢冠的孢子）：之后的 blocked 全量
  SEEN: 'constSeen',        // { seen: [下标] }                            暗星盘（缄）：显形的星位全量（= 开局可见 ∪ 亮星 ∪ 亮星的相邻星位，亮星变化后重算）
});

const PIDS = ['p1', 'p2'];

/** 静态配置（敌人表里的 constellation）。 */
export function boardCfg(ENEMIES, st) { return st && ENEMIES[st.src] ? ENEMIES[st.src].constellation : null; }

/** 新开一张盘的动态状态。 */
export function newBoard(cfg, e) {
  return {
    src: e.key, eid: e.id, id: cfg.id,
    lit: cfg.slots.map(() => null),   // 每颗：null | {by, age}
    formed: 0, turn: [], unlocked: false, used: false,
    ready: { p1: false, p2: false },
    ...(cfg.spores ? { blocked: [] } : {}),
    ...(cfg.rotate ? { rot: 0 } : {}),
    ...(cfg.dark ? { seen: (cfg.dark.start || []).map((id) => idxOf(cfg, id)).filter((i) => i >= 0).sort((a, b) => a - b) } : {}),
  };
}
const isBlocked = (st, i) => !!(st.blocked && st.blocked.includes(i));
/** 暗星盘：第 i 颗还没显形（亮着的一律显形）。 */
export const isHidden = (cfg, st, i) => !!(cfg && cfg.dark && st && st.seen && !st.seen.includes(i) && !(st.lit && st.lit[i]));

const idxOf = (cfg, id) => cfg.slots.findIndex((s) => s.id === id);
const shapeIdx = (cfg, sh) => sh.slots.map((id) => idxOf(cfg, id));

/** 第 i 颗星位当前生效的配置（label / match）。轮转盘（cfg.rotate = 顺时针排好的星位 id）：每转一格，环上每颗星位换成它逆时针
 *  上一颗的原标签（= 标签顺时针挪一格）；不在环上的星位（中心）和不轮转的盘 = 原配置。规则、预览、模拟、视图都走这一个函数。 */
export function slotAt(cfg, st, i) {
  const r = cfg.rotate;
  if (!r || !st || !st.rot) return cfg.slots[i];
  const k = r.indexOf(cfg.slots[i].id);
  if (k < 0) return cfg.slots[i];
  const n = r.length;
  return cfg.slots[idxOf(cfg, r[(((k - st.rot) % n) + n) % n])];
}
const slotMatch = (cfg, st, i) => slotAt(cfg, st, i).match;

/** 牌的属性类匹配。 */
function matchCard(m, info) {
  if (m.any) return true;
  if (m.cost != null) return info.paid === m.cost;
  if (m.costMin != null || m.costMax != null) return info.paid >= (m.costMin ?? 0) && info.paid <= (m.costMax ?? 99);
  if (m.type) return info.type === m.type;
  if (m.notType) return info.type !== m.notType;
  return false;
}
const isAction = (m) => !!(m.det || m.mark);

/** 某图形里已亮星位的颜色集合（可额外加一颗 [i, pid]）。 */
function colorsOf(st, idx, plus) {
  const c = new Set();
  for (const i of idx) if (st.lit[i]) c.add(st.lit[i].by);
  if (plus) c.add(plus);
  return c;
}

/** 图形模式（第三幕首领，第二幕首领岗 2026-11-21）。cols = 按 shape.slots 顺序每颗星的颜色（null = 没亮）。
 *  shapeOk(sh, cols, done)：done = true 问"全亮且成立"，false 问"剩下的空位还补得成吗"（chooseSlot 用它判"这颗会不会堵死图形"）。
 *  缺省模式：两种颜色都有（与原口径逐位相同：只有补满时才判）；'each2'：两种颜色各至少 2 颗（千须·潮汐盘）；
 *  'alt'：3 颗一线，中间和两端颜色不同、两端同色（霜冠·誓约盘）。 */
export function shapeOk(sh, cols, done) {
  const free = cols.filter((c) => !c).length;
  if (done && free) return false;
  const m = sh.mode;
  if (m === 'each2') {
    const n1 = cols.filter((c) => c === 'p1').length, n2 = cols.filter((c) => c === 'p2').length;
    return Math.max(0, 2 - n1) + Math.max(0, 2 - n2) <= free;
  }
  if (m === 'alt') {
    const [a, b, c] = cols;
    if (a && c && a !== c) return false;
    if (b && (b === a || b === c)) return false;
    return true;
  }
  return free > 0 || new Set(cols).size >= 2;
}
const colsOf = (st, idx, i, pid) => idx.map((j) => (j === i ? pid : st.lit[j] ? st.lit[j].by : null));
const complete = (st, sh, idx) => shapeOk(sh, colsOf(st, idx, -1, null), true);

/** 这个图形本回合还能不能成立（perTurn / twins）。 */
export function canForm(cfg, st, sh) {
  if (st.turn.length < (cfg.perTurn || 1)) return true;
  for (const [a, b] of cfg.twins || []) {
    if (a === sh.id && st.turn.includes(b) && !st.turn.includes(a)) return true;
    if (b === sh.id && st.turn.includes(a) && !st.turn.includes(b)) return true;
  }
  return false;
}

/** 在候选星位里按点亮规则选一颗（pred(slot) 决定候选）。返回下标或 -1。纯函数。 */
export function chooseSlot(cfg, st, pid, pred, allow) {
  let best = -1, bk = null;
  for (let i = 0; i < cfg.slots.length; i++) {
    if (st.lit[i] || isBlocked(st, i)) continue;
    if (allow ? !allow.includes(i) : !pred(slotMatch(cfg, st, i))) continue;
    let blocked = false, key = [3, 99, 1, i];
    for (const sh of cfg.shapes) {
      const idx = shapeIdx(cfg, sh);
      if (!idx.includes(i)) continue;
      const left = idx.filter((j) => j !== i && !st.lit[j]).length;
      if (!shapeOk(sh, colsOf(st, idx, i, pid), false)) { blocked = true; break; }   // 点了这颗图形就补不成了（缺省 = 最后一颗只能由缺的颜色点）
      const forms = left === 0 && canForm(cfg, st, sh) ? 0 : left === 0 ? 2 : 1;
      const needs = colorsOf(st, idx).has(pid) ? 1 : 0;
      const k = [forms, left, needs, i];
      if (cmpKey(k, key) < 0) key = k;
    }
    if (blocked) continue;
    if (!bk || cmpKey(key, bk) < 0) { bk = key; best = i; }
  }
  return best;
}
function cmpKey(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }

/** 一张牌会点亮哪些星位（纯函数，不改状态）：info = {paid, type, det, mark}。返回 [{slot, cause}]（按结算顺序，模拟逐颗点亮）。 */
export function planLights(cfg, st, pid, info) {
  const s = { lit: st.lit.slice(), turn: st.turn.slice(), blocked: st.blocked ? st.blocked.slice() : null, rot: st.rot || 0 };
  const out = [];
  if (info.det && s.blocked && s.blocked.length) s.blocked.shift();   // 引爆先清 1 颗占位
  const tryOne = (pred, cause) => {
    const i = chooseSlot(cfg, s, pid, pred);
    if (i < 0) return;
    s.lit[i] = { by: pid, age: 0 };
    out.push({ slot: i, cause });
    const dust = info.dust && !s.dustDone;
    if (dust) s.dustDone = true;
    // 预演成立（熄灭图形，后面的点亮可以再用这些星位）
    for (const sh of cfg.shapes) {
      const idx = shapeIdx(cfg, sh);
      if (!idx.includes(i) || !complete(s, sh, idx) || !canForm(cfg, s, sh)) continue;
      s.turn.push(sh.id);
      for (const j of idx) s.lit[j] = null;
      out[out.length - 1].forms = (out[out.length - 1].forms || []).concat(sh.id);
      break;
    }
    if (dust) {
      const j = chooseSlot(cfg, s, pid, null, adjOf(cfg, i));
      if (j >= 0) {
        s.lit[j] = { by: pid, age: 0 };
        out.push({ slot: j, cause: 'dust' });
        for (const sh of cfg.shapes) {
          const idx = shapeIdx(cfg, sh);
          if (!idx.includes(j) || !complete(s, sh, idx) || !canForm(cfg, s, sh)) continue;
          s.turn.push(sh.id);
          for (const k of idx) s.lit[k] = null;
          out[out.length - 1].forms = [sh.id];
          break;
        }
      }
    }
  };
  tryOne((m) => !isAction(m) && matchCard(m, info), 'card');
  if (info.det) tryOne((m) => !!m.det, 'det');
  if (info.mark) tryOne((m) => !!m.mark, 'mark');
  return out;
}

/* ======================================================================
 * 结算（engine 调用；X = 结算上下文，K = 改状态 / 发事件的函数）
 * ====================================================================== */

/** 开盘（不重复开）。 */
export function openBoard(X, K, ENEMIES, e) {
  ENEMIES_REF.d = ENEMIES;
  const S = X.S, cfg = ENEMIES[e.key].constellation;
  if (!cfg || S.const || S.rules.noConst) return;
  S.const = newBoard(cfg, e);
  if (K.relicNum && PIDS.some((pid) => K.relicNum(S, S.players[pid], 'starDust'))) S.const.dust = { p1: 0, p2: 0 };   // 维迦的星屑：每人每场一次
  K.emit(X, CONST_EV.OPEN, { board: JSON.parse(JSON.stringify(S.const)) });
}

/** 一张牌结算完：按规则点亮星位、判星座、给星座技。info = {paid, type, det, mark}。 */
export function onCard(X, K, ENEMIES, p, info) {
  ENEMIES_REF.d = ENEMIES;
  const S = X.S, st = S.const;
  if (!st || p.down) return;
  const cfg = boardCfg(ENEMIES, st);
  const owner = S.enemies.find((x) => x.id === st.eid);
  if (!cfg || !owner || !owner.alive) return;
  const formAt = (i) => {
    for (const sh of cfg.shapes) {
      const idx = shapeIdx(cfg, sh);
      if (!idx.includes(i) || !complete(st, sh, idx) || !canForm(cfg, st, sh)) continue;
      form(X, K, cfg, st, owner, sh, idx);
      break;
    }
  };
  const light = (pred, cause) => {
    const i = chooseSlot(cfg, st, p.id, pred);
    if (i < 0) return;
    // 维迦的星屑（第三幕事件遗物）：这场你点亮的第一颗星，额外点亮一颗相邻的星位（同为你的颜色；按点亮规则挑，不看标签）
    const dust = st.dust && !st.dust[p.id] && K.relicNum && K.relicNum(S, p, 'starDust') > 0;
    if (dust) st.dust[p.id] = 1;
    st.lit[i] = { by: p.id, age: 0 };
    K.emit(X, CONST_EV.LIGHT, dust ? { slot: i, by: p.id, cause, dustUsed: true } : { slot: i, by: p.id, cause });
    syncSeen(X, K, cfg, st);
    const adj = dust ? adjOf(cfg, i) : null;
    formAt(i);
    if (dust) {
      const j = chooseSlot(cfg, st, p.id, null, adj);
      if (j >= 0) {
        st.lit[j] = { by: p.id, age: 0 };
        K.emit(X, CONST_EV.LIGHT, { slot: j, by: p.id, cause: 'dust' });
        syncSeen(X, K, cfg, st);
        formAt(j);
      }
    }
  };
  if (info.det && st.blocked && st.blocked.length) { st.blocked.shift(); K.emit(X, CONST_EV.BLOCK, { blocked: st.blocked.slice(), cause: 'det' }); }
  light((m) => !isAction(m) && matchCard(m, info), 'card');
  if (info.det) light((m) => !!m.det, 'det');
  if (info.mark) light((m) => !!m.mark, 'mark');
}

/** 第 i 颗的相邻星位（下标）：暗星盘按 dark.adj，其余按显示坐标最近的 2 颗（同距按下标）。纯函数。 */
export function adjOf(cfg, i) {
  if (cfg.dark && cfg.dark.adj && cfg.dark.adj[cfg.slots[i].id]) return cfg.dark.adj[cfg.slots[i].id].map((id) => idxOf(cfg, id)).filter((j) => j >= 0);
  const s = cfg.slots[i];
  return cfg.slots.map((t, j) => ({ j, d: (t.x - s.x) * (t.x - s.x) + (t.y - s.y) * (t.y - s.y) })).filter((o) => o.j !== i).sort((a, b) => (a.d - b.d) || (a.j - b.j)).slice(0, 2).map((o) => o.j);
}

/** 暗星盘：显形 = 开局可见 ∪ 亮着的星 ∪ 它们的相邻星位（只影响显示）；亮星变化后调用，有变化才发 constSeen 全量。 */
function syncSeen(X, K, cfg, st) {
  if (!cfg.dark || !st.seen) return;
  const set = new Set((cfg.dark.start || []).map((id) => idxOf(cfg, id)).filter((j) => j >= 0));
  for (let i = 0; i < st.lit.length; i++) if (st.lit[i]) { set.add(i); for (const j of adjOf(cfg, i)) set.add(j); }
  const seen = [...set].sort((a, b) => a - b);
  if (seen.length === st.seen.length && seen.every((v, k) => v === st.seen[k])) return;
  st.seen = seen;
  K.emit(X, CONST_EV.SEEN, { seen: seen.slice() });
}

function form(X, K, cfg, st, owner, sh, idx) {
  const S = X.S;
  const twin = st.turn.length >= (cfg.perTurn || 1);
  const by = [...colorsOf(st, idx)].sort();
  st.turn.push(sh.id);
  st.formed++;
  S.stats.constellations++;
  for (const j of idx) st.lit[j] = null;
  const unlock = !st.unlocked && st.formed >= comboAtOf(S, cfg);
  if (unlock) st.unlocked = true;
  K.emit(X, CONST_EV.FORM, { shape: sh.id, name: sh.name, by, formed: st.formed, unlocked: st.unlocked, cleared: idx.slice(), twin });
  syncSeen(X, K, cfg, st);   // 暗星盘：连成的星清掉，附近重新变暗
  const fx = sh.fx || {};
  if (fx.suppress && owner.alive) {
    const v = Math.min((owner.suppressed || 0) + fx.suppress, cfg.suppressCap || 1);
    K.setStatus(X, owner, 'suppressed', v, null);
  }
  if (fx.blockBoth) for (const pid of PIDS) { const q = S.players[pid]; if (!q.down) K.addBlock(X, q, fx.blockBoth, null, 'passive', X.bd ? [{ k: 'const', label: '星座 · ' + sh.name, v: fx.blockBoth }] : null); }
  if (fx.drawBoth) for (const pid of PIDS) { const q = S.players[pid]; if (!q.down) K.drawN(X, q, fx.drawBoth); }
  if (fx.dmg && owner.alive) K.hurtEnemy(X, owner, fx.dmg);
  if (fx.land && owner.alive && owner.high) K.setStatus(X, owner, 'high', 0, null);
  if (fx.clearBlocked && st.blocked && st.blocked.length) { st.blocked = []; K.emit(X, CONST_EV.BLOCK, { blocked: [], cause: 'form' }); }
  const def = ENEMIES_REF.d && ENEMIES_REF.d[owner.key];
  if (def && def.onConstForm && owner.alive) def.onConstForm(owner, sh, X.H);
}
/** 敌人表（钩子用；engine 在第一次调用时登记，免得本文件 import 数据表）。 */
const ENEMIES_REF = { d: null };

/** 敌方回合开始：亮星计龄、到期熄灭；本回合成立计数、合体按钮清零（按下时付的能量不退：下个回合能量本来就回满）。 */
export function onEnemyTurn(X, K, ENEMIES) {
  ENEMIES_REF.d = ENEMIES;
  const S = X.S, st = S.const;
  if (!st) return;
  const cfg = boardCfg(ENEMIES, st);
  // 霜裔的星图（第三幕首领遗物，字段 constKeep）：有人带它，亮星多保留 constKeep 个敌方回合（两人带不叠加，取大的）
  const extra = K.relicNum ? Math.max(...PIDS.map((pid) => K.relicNum(S, S.players[pid], 'constKeep'))) : 0;
  const keep = ((cfg && cfg.keep) || 1) + Math.max(0, extra);
  let changed = st.turn.length > 0 || st.ready.p1 || st.ready.p2;
  for (let i = 0; i < st.lit.length; i++) {
    const l = st.lit[i];
    if (!l) continue;
    changed = true;
    if (l.age + 1 >= keep) st.lit[i] = null; else st.lit[i] = { by: l.by, age: l.age + 1 };
  }
  st.turn = [];
  st.ready = { p1: false, p2: false };
  // 轮转（环暮「晨昏环」）：清盘的同时环上标签顺时针挪一格（盘主活着才转）
  const owner = S.enemies.find((x) => x.id === st.eid);
  const rotN = cfg && cfg.rotate ? cfg.rotate.length : 0;
  if (rotN && owner && owner.alive) { st.rot = ((st.rot || 0) + 1) % rotN; changed = true; }
  if (changed) K.emit(X, CONST_EV.RESET, { lit: JSON.parse(JSON.stringify(st.lit)), ready: { p1: false, p2: false }, ...(rotN ? { rot: st.rot } : {}) });
  if (cfg) syncSeen(X, K, cfg, st);   // 暗星盘：熄灭的星附近重新变暗
  // 占位（孢子）：按顺序盖住没被盖的星位
  const sp = cfg && cfg.spores;
  if (sp && st.blocked && owner && owner.alive) {
    let add = sp.perTurn || 1, ch = false;
    for (const id of sp.order) {
      if (!add || st.blocked.length >= (sp.max || 2)) break;
      const i = idxOf(cfg, id);
      if (i < 0 || st.blocked.includes(i)) continue;
      st.blocked.push(i); add--; ch = true;
    }
    if (ch) { st.blocked.sort((a, b) => a - b); K.emit(X, CONST_EV.BLOCK, { blocked: st.blocked.slice(), cause: 'spore' }); }
  }
}

/** 合体技指令的校验（validate 调用；返回拒绝原因键或 null）。R = REJECT 表。 */
export function checkCombo(S, ENEMIES, cmd, R) {
  if (typeof cmd.on !== 'boolean') return R.BAD_CMD;
  if (S.phase !== 'player') return R.PHASE;
  const st = S.const, cfg = boardCfg(ENEMIES, st);
  if (!st || !cfg || !cfg.combo || !st.unlocked) return R.COMBO_LOCKED;
  if (st.used) return R.USED;
  const p = S.players[cmd.pid];
  if (p.down) return R.DOWN;
  if (p.ready) return R.READY;
  if (p.pickDiscard > 0) return R.PICK;
  if (st.ready[cmd.pid] === cmd.on) return R.BAD_CMD;    // 重复按下 / 没按却取消
  if (cmd.on && p.energy < (cfg.combo.cost || 0)) return R.ENERGY;
  return null;
}

/** 合体技指令：按下（付能量）/ 取消（退能量）；两人都按下（倒下的一方视为已按下）→ 立即发动。 */
export function doCombo(X, K, ENEMIES, p, on, EVN) {
  ENEMIES_REF.d = ENEMIES;
  const S = X.S, st = S.const, cfg = boardCfg(ENEMIES, st), cost = cfg.combo.cost || 0;
  if (cost) {
    p.energy += on ? -cost : cost;
    K.emit(X, EVN.ENERGY, { pid: p.id, value: p.energy, max: p.maxEnergy });
  }
  st.ready[p.id] = on;
  K.emit(X, CONST_EV.COMBO_READY, { pid: p.id, on, ready: { p1: st.ready.p1, p2: st.ready.p2 } });
  if (!on) return;
  const both = PIDS.every((pid) => st.ready[pid] || S.players[pid].down);
  if (!both) return;
  const owner = S.enemies.find((x) => x.id === st.eid);
  const c = cfg.combo;
  const dmg = c.dmg != null ? c.dmg : Math.floor(owner.maxHp * comboPctOf(S, c));
  st.used = true;
  st.ready = { p1: false, p2: false };
  S.stats.combo = (S.stats.combo || 0) + 1;
  K.emit(X, CONST_EV.COMBO_FIRE, { eid: owner.id, id: c.id, name: c.name, by: PIDS.filter((pid) => !S.players[pid].down), dmg });
  if (c.clearBlock && owner.block) { owner.block = 0; K.emit(X, EVN.BLOCK_RESET, { targets: [owner.id] }); }
  if (c.clearStr && owner.str) K.setStatus(X, owner, 'str', 0, null);
  if (c.clearBlocked && st.blocked && st.blocked.length) { st.blocked = []; K.emit(X, CONST_EV.BLOCK, { blocked: [], cause: 'combo' }); }
  const def = ENEMIES[owner.key];
  if (def.onCombo) def.onCombo(owner, X.H);
  K.hurtEnemy(X, owner, dmg, 'combo');
}

/** 第几个连星解锁合体技：首领星位盘写了 comboAt 就用它，否则按幕取 RULES.comboAt（缺省 2）。 */
export function comboAtOf(S, cfg) {
  if (cfg && cfg.comboAt != null) return cfg.comboAt;
  const t = S.rules && S.rules.comboAt;
  return t && t[S.act || 1] != null ? t[S.act || 1] : 2;
}

/** 合体技伤害比例：首领定义写了 pct 就用它，否则按幕取 RULES.comboPct（缺省 0.22）。 */
export function comboPctOf(S, c) {
  if (c && c.pct != null) return c.pct;
  const t = S.rules && S.rules.comboPct;
  return t && t[S.act || 1] != null ? t[S.act || 1] : 0.22;
}

/** 显示用：盘的完整视图（静态 + 动态），给 selectors.constellationView。 */
export function boardView(ENEMIES, S) {
  const st = S.const, cfg = boardCfg(ENEMIES, st);
  if (!st || !cfg) return null;
  return {
    id: cfg.id, name: cfg.name, eid: st.eid,
    slots: cfg.slots.map((s, i) => {
      const a = slotAt(cfg, st, i), hid = isHidden(cfg, st, i);   // 暗星盘：没显形的星位只给位置，标签 '?'、不给 match
      return { i, id: s.id, label: hid ? '?' : a.label, x: s.x, y: s.y, match: hid ? null : a.match, lit: st.lit[i] ? st.lit[i].by : null, blocked: isBlocked(st, i), ...(cfg.dark ? { hidden: hid } : {}) };
    }),
    shapes: cfg.shapes.map((sh) => ({ id: sh.id, name: sh.name, slots: shapeIdx(cfg, sh), text: sh.text || '', formedThisTurn: st.turn.includes(sh.id) })),
    formed: st.formed, comboAt: comboAtOf(S, cfg), unlocked: st.unlocked, used: st.used,
    ready: { p1: st.ready.p1, p2: st.ready.p2 },
    combo: cfg.combo ? { id: cfg.combo.id, name: cfg.combo.name, cost: cfg.combo.cost || 0, pct: comboPctOf(S, cfg.combo),
      text: (cfg.combo.text || '').replace('{pct}', Math.round(comboPctOf(S, cfg.combo) * 100) + '%') } : null,
    perTurn: cfg.perTurn || 1, turnFormed: st.turn.length,
    rotates: !!cfg.rotate, rot: st.rot || 0,
    dark: !!cfg.dark, modes: cfg.shapes.some((sh) => sh.mode) ? cfg.shapes.map((sh) => sh.mode || 'two') : null,
  };
}
