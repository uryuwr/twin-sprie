/* 局内 · 地图路线规划（纯函数；页面落地 v1，美术策划 2026-11-21，算法来自 doc/twin-spire/ui/页面重设计_v2/src/plan.js）。
 * 推荐 = 节点图（有向无环：列 c → c+1）上的动态规划：
 *   每类推荐是一组"按字典序比较的线性指标"（主 → 次 → 再次），节点贡献只看类型 → 整条路的指标 = 各节点之和，
 *   best(k) = 贡献(k) + max_lex best(子)，从首领倒推一遍 O(节点 + 边)。
 *   主指标打平的路线沿"最优子节点"展开（≤ 200 条），再按两人当前状态模拟血量，取"途中最低血量最高"的那条（状态感知的最后一道平局）。
 * 血量模拟只用于排序与提示（不是数值定稿）：普通战每人 −7、精英 −15、未知 −1.5（伏击期望）、营地每人回 30% 上限、
 *   分头行动 = 血少的那位回 30%、商店 / 宝箱 0；途中最低 < 25% 标"血线紧"。分头行动（D）对营地 / 商店推荐各算 0.5。
 * 手动计划 = 从当前位置出发的节点序列（不含起点），两人各一条，存进 run.plans（随存档）。
 * 节点类型：S0 坠落点 / F 普通战 / Q 未知 / E 精英 / S 商店 / C 营地 / T 宝箱 / D 分头行动 / B 首领。
 * 单测：node tools/run/test_plan.mjs（DP 与暴力枚举对拍、钉 / 截 / 改道、存档往返）。 */
  let CATS = [
  { k: 'elite', n: '精英多', ic: 'n-elite', lead: ['E', 'C'], key: [{ E: 1 }, { C: 1, D: 0.5 }, { F: -1 }], why: '精英最多；平局时营地多、普通战少' },
  { k: 'fight', n: '战斗多', ic: 'n-fight', lead: ['F', 'E'], key: [{ F: 1 }, { E: -1 }, { C: 1, D: 0.5 }], why: '普通战最多（卡牌与金币最稳）；平局时精英少' },
  { k: 'camp', n: '营地多', ic: 'n-camp', lead: ['C', 'E'], key: [{ C: 1, D: 0.5 }, { E: -1 }, { S: 1, D: 0.5 }], why: '营地最多；平局时精英少、商店多' },
  { k: 'shop', n: '商店多', ic: 'n-shop', lead: ['S', 'E'], key: [{ S: 1, D: 0.5 }, { E: -1 }, { C: 1, D: 0.5 }], why: '商店最多；平局时精英少' },
  { k: 'loot', n: '宝箱·未知多', ic: 'n-chest', lead: ['T', 'Q'], key: [{ T: 1, Q: 1 }, { T: 1 }, { E: -1 }], why: '宝箱 + 未知最多；平局时宝箱优先' },
  { k: 'safe', n: '稳健', ic: 'steady', lead: ['E', 'C'], key: [{ E: -1 }, { C: 1, D: 0.5 }, { F: -1 }], why: '精英最少；平局时营地多、普通战少' },
];
let ORDER = ['E', 'F', 'C', 'S', 'T', 'Q', 'D'];
let NAME = { E: '精英', F: '战斗', C: '营地', S: '商店', T: '宝箱', Q: '未知', D: '分头' };
let EPS = 1e-6;

function vecOf(cat, t) { return cat.key.map(function (term) { return term[t] || 0; }); }
function add(a, b) { return a.map(function (v, i) { return v + b[i]; }); }
function cmp(a, b) { for (let i = 0; i < a.length; i++) { if (a[i] > b[i] + EPS) return 1; if (a[i] < b[i] - EPS) return -1; } return 0; }

/** DP：best[k] = 从 k（含 k 自己，起点 from 不计）走到首领的最优指标向量；opt[k] = 达到最优的子节点集合。 */
function dp(m, cat, from) {
  let best = {}, opt = {};
  function go(k) {
    if (best[k]) return best[k];
    let own = k === from ? cat.key.map(function () { return 0; }) : vecOf(cat, m.type[k]);
    let kids = m.kids[k] || [];
    if (!kids.length) { best[k] = own; opt[k] = []; return own; }
    let top = null, set = [];
    kids.forEach(function (c) { let v = go(c); let r = top ? cmp(v, top) : 1; if (r > 0) { top = v; set = [c]; } else if (r === 0) set.push(c); });
    best[k] = add(own, top); opt[k] = set;
    return best[k];
  }
  go(from);
  return { best: best, opt: opt };
}
/** 沿最优子节点展开所有并列最优路线（不含起点；上限 limit 条）。 */
function optimalPaths(m, d, from, limit) {
  let out = [];
  (function walk(k, acc) {
    if (out.length >= limit) return;
    let ks = d.opt[k];
    if (!ks || !ks.length) { out.push(acc); return; }
    ks.forEach(function (c) { walk(c, acc.concat([c])); });
  })(from, []);
  return out;
}

/** 血量模拟：team = { p1: {hp, maxHp, gold}, p2: {...} }；返回 { minPct, endPct, warn } */
function simulate(m, path, team) {
  let h = [team.p1.hp, team.p2.hp], mx = [team.p1.maxHp, team.p2.maxHp], minP = Math.min(h[0] / mx[0], h[1] / mx[1]);
  path.forEach(function (k) {
    let t = m.type[k], i;
    if (t === 'F') for (i = 0; i < 2; i++) h[i] -= 7;
    else if (t === 'E' || t === 'V') for (i = 0; i < 2; i++) h[i] -= 15;
    else if (t === 'G') for (i = 0; i < 2; i++) h[i] -= 20;   // 终幕守关首领：按首领档估   // V = 异变战「星蚀之夜」：掉血按精英估（亚种分布岗 2026-11-21，模拟两人合计 p50 见设计文档 §5）
    else if (t === 'Q') for (i = 0; i < 2; i++) h[i] -= 1.5;
    else if (t === 'C') for (i = 0; i < 2; i++) h[i] = Math.min(mx[i], h[i] + mx[i] * 0.3);
    else if (t === 'D') { i = h[0] / mx[0] <= h[1] / mx[1] ? 0 : 1; h[i] = Math.min(mx[i], h[i] + mx[i] * 0.3); }
    minP = Math.min(minP, h[0] / mx[0], h[1] / mx[1]);
  });
  return { minPct: Math.max(0, minP), endPct: Math.max(0, Math.min(h[0] / mx[0], h[1] / mx[1])), warn: minP < 0.25 };
}
function counts(m, path) {
  let c = { E: 0, F: 0, C: 0, S: 0, T: 0, Q: 0, D: 0 };
  path.forEach(function (k) { let t = m.type[k]; if (c[t] != null) c[t]++; });
  return c;
}
/** 统计摘要：lead（这类推荐关心的类型）排在最前、为 0 也列出；其余只列非零项，按 精英 · 战斗 · 营地 · 商店 · 宝箱 · 未知 · 分头；最多 n 项。
 *  compact = 芯片里用的紧凑写法（"精英2·营地1"）。分头行动在营地 / 商店推荐里另列"分头"。 */
function summary(m, path, n, lead, compact) {
  let c = counts(m, path), out = [], seen = {};
  (lead || []).forEach(function (t) { seen[t] = 1; out.push([t, c[t]]); });
  ORDER.forEach(function (t) { if (!seen[t] && c[t]) out.push([t, c[t]]); });
  return out.slice(0, n || 4).map(function (x) { return NAME[x[0]] + (compact ? '' : ' ') + x[1]; }).join(compact ? '·' : ' · ') || '—';
}

/** 一类推荐：返回 { cat, path（不含起点）, counts, sum, sim, ties } */
function recommend(m, from, catKey, team) {
  let cat = CATS.filter(function (c) { return c.k === catKey; })[0];
  let d = dp(m, cat, from), paths = optimalPaths(m, d, from, 200);
  let best = null, bs = null;
  paths.forEach(function (p) {
    let s = simulate(m, p, team);
    if (!best || s.minPct > bs.minPct + EPS || (Math.abs(s.minPct - bs.minPct) <= EPS && s.endPct > bs.endPct + EPS)) { best = p; bs = s; }
  });
  best = best || [];
  return { cat: cat, path: best, counts: counts(m, best), sum: summary(m, best, 4, cat.lead), chip: summary(m, best, 3, cat.lead, true), sim: bs || simulate(m, best, team), ties: paths.length, score: d.best[from] };
}
function recommendAll(m, from, team) { let o = {}; CATS.forEach(function (c) { o[c.k] = recommend(m, from, c.k, team); }); return o; }

/** 按两人现状挑"适合现在"的一类：最低血量 < 45% → 稳健；人均金币 ≥ 150 → 商店多；最低血量 ≥ 80% → 精英多；否则 宝箱·未知多。 */
function suggest(team) {
  let minP = Math.min(team.p1.hp / team.p1.maxHp, team.p2.hp / team.p2.maxHp), gold = (team.p1.gold + team.p2.gold) / 2;
  if (minP < 0.45) return { k: 'safe', why: '两人里最低血量 ' + Math.round(minP * 100) + '%' };
  if (gold >= 150) return { k: 'shop', why: '人均金币 ' + Math.round(gold) };
  if (minP >= 0.8) return { k: 'elite', why: '两人血量都在 80% 以上' };
  return { k: 'loot', why: '血量一般、金币不多' };
}

// ---------- 手动计划（一条从当前位置出发的路线；不含起点）----------
function bfs(m, from, target) {
  let prev = {}, q = [from]; prev[from] = null;
  while (q.length) { let k = q.shift(); if (k === target) break; (m.kids[k] || []).forEach(function (n) { if (!(n in prev)) { prev[n] = k; q.push(n); } }); }
  if (!(target in prev)) return null;
  let path = []; for (let x = target; x !== from; x = prev[x]) path.unshift(x);
  return path;
}
/** 点一个节点：在计划里 → 截到它（再点最后一个 = 移出）；能从计划末端走到 → 接上；只能从当前位置走到 → 改走经过它的路；走不到 → 不变。 */
function pinToggle(m, pos, plan, k) {
  let i = plan.indexOf(k);
  if (i >= 0) return { plan: i === plan.length - 1 ? plan.slice(0, i) : plan.slice(0, i + 1), how: i === plan.length - 1 ? 'remove' : 'trim' };
  let tail = plan.length ? plan[plan.length - 1] : pos;
  let ext = bfs(m, tail, k);
  if (ext) return { plan: plan.concat(ext), how: 'extend' };
  let fresh = bfs(m, pos, k);
  if (fresh) return { plan: fresh, how: 'reroute' };
  return { plan: plan, how: 'none' };
}
/** 走了一步（到 pos）之后整理计划：pos 在计划里 → 去掉它和之前的；否则找计划里第一个还能走到的节点重新接上；都走不到 → 清空。 */
function afterMove(m, pos, plan) {
  let i = plan.indexOf(pos);
  if (i >= 0) return { plan: plan.slice(i + 1), how: 'keep' };
  for (let j = 0; j < plan.length; j++) { let r = bfs(m, pos, plan[j]); if (r) return { plan: r.concat(plan.slice(j + 1)), how: 'rejoin' }; }
  return { plan: [], how: plan.length ? 'lost' : 'none' };
}
/** 两条计划共有的边（"a>b" 集合），用来画双色交织。 */
function sharedEdges(pos, a, b) {
  function edges(p) { let o = {}, prev = pos; p.forEach(function (k) { o[prev + '>' + k] = 1; prev = k; }); return o; }
  let ea = edges(a), eb = edges(b), out = {};
  for (let e in ea) if (eb[e]) out[e] = 1;
  return out;
}


export { CATS, NAME, dp, recommend, recommendAll, suggest, simulate, counts, summary, pinToggle, afterMove, sharedEdges, bfs };
