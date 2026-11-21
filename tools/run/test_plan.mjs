// 地图路线规划纯 Node 自测（不开浏览器，约 1 秒）：node tools/run/test_plan.mjs [张数=40]
// 检查：① 六类推荐的 DP 主指标 = 暴力枚举的最优值（对拍）；② 推荐路线是图上真实可走、走到首领的路；③ 并列最优按血量挑（不比别的并列路线差）；
//       ④ 状态感知："适合现在"随血量 / 金币变；⑤ 手动计划钉 / 截 / 移出 / 改道 / 走一步后接回；⑥ 计划存进 run 后 JSON 往返不丢；⑦ 共有边。
import * as plan from '../../src/run/plan.js';
import * as flow from '../../src/run/flow.js';
import { genMap } from '../../src/run/map.js';
import { rngOf, seedStreams } from '../../src/run/rng.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } };
const N = Number(process.argv[2] || 40);
const TEAM = { p1: { hp: 62, maxHp: 75, gold: 92 }, p2: { hp: 70, maxHp: 75, gold: 92 } };

function mapOf(seed) { const run = { seed, rs: seedStreams(seed) }; return genMap(rngOf(run)); }
function allPaths(m, from) {
  const out = [];
  (function walk(k, acc) { const ks = m.kids[k] || []; if (!ks.length) { out.push(acc); return; } for (const c of ks) walk(c, acc.concat([c])); })(from, []);
  return out;
}
const score = (m, cat, path) => cat.key.map((term) => path.reduce((s, k) => s + (term[m.type[k]] || 0), 0));
const lexMax = (vs) => vs.reduce((a, b) => { for (let i = 0; i < a.length; i++) { if (b[i] > a[i] + 1e-6) return b; if (b[i] < a[i] - 1e-6) return a; } return a; });
const eq = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

for (let s = 1; s <= N; s++) {
  const m = mapOf(1000 + s * 17);
  for (const from of ['S', m.nodes[Math.floor(m.nodes.length / 3)]]) {
    const paths = allPaths(m, from);
    for (const cat of plan.CATS) {
      const r = plan.recommend(m, from, cat.k, TEAM);
      const best = lexMax(paths.map((p) => score(m, cat, p)));
      check(`#${s} ${cat.n} 从 ${from}：DP 主指标 = 暴力最优`, eq(score(m, cat, r.path), best), { got: score(m, cat, r.path), best });
      // 路线真实可走
      let ok = r.path.length > 0 && r.path[r.path.length - 1] === 'B', prev = from;
      for (const k of r.path) { if (!(m.kids[prev] || []).includes(k)) ok = false; prev = k; }
      check(`#${s} ${cat.n}：推荐路线沿边走到首领`, ok, r.path);
      // 并列最优里按血量挑：不比任何并列最优的路线差
      const ties = paths.filter((p) => eq(score(m, cat, p), best));
      const mine = plan.simulate(m, r.path, TEAM).minPct;
      check(`#${s} ${cat.n}：并列最优里途中最低血量最高`, ties.every((p) => plan.simulate(m, p, TEAM).minPct <= mine + 1e-9), { mine, ties: ties.length });
      check(`#${s} ${cat.n}：摘要以关心的类型开头`, r.sum.startsWith(plan.NAME[cat.lead[0]]), r.sum);
    }
  }
}

// ④ 状态感知
check('最低血量 < 45% → 稳健', plan.suggest({ p1: { hp: 20, maxHp: 75, gold: 50 }, p2: { hp: 70, maxHp: 75, gold: 50 } }).k === 'safe');
check('人均金币 ≥ 150 → 商店多', plan.suggest({ p1: { hp: 60, maxHp: 75, gold: 200 }, p2: { hp: 60, maxHp: 75, gold: 150 } }).k === 'shop');
check('都在 80% 以上 → 精英多', plan.suggest({ p1: { hp: 70, maxHp: 75, gold: 50 }, p2: { hp: 75, maxHp: 75, gold: 50 } }).k === 'elite');
check('其余 → 宝箱·未知多', plan.suggest({ p1: { hp: 50, maxHp: 75, gold: 92 }, p2: { hp: 70, maxHp: 75, gold: 92 } }).k === 'loot');
{
  const m = mapOf(4242), r = plan.recommend(m, 'S', 'elite', { p1: { hp: 10, maxHp: 75, gold: 0 }, p2: { hp: 10, maxHp: 75, gold: 0 } });
  check('残血走精英多：标"血线紧"', r.sim.warn === true, r.sim);
}

// ⑤ 手动计划
{
  const m = mapOf(77), c3 = m.nodes.find((k) => k.startsWith('3,')), B = 'B';
  let r = plan.pinToggle(m, 'S', [], c3);
  check('空计划钉第 3 层：从起点改走经过它的路', r.how === 'extend' && r.plan.length === 3 && r.plan[2] === c3, r);
  r = plan.pinToggle(m, 'S', r.plan, B);
  check('再钉首领：接上', r.how === 'extend' && r.plan[r.plan.length - 1] === 'B', r.how);
  const full = r.plan;
  r = plan.pinToggle(m, 'S', full, full[1]);
  check('点计划中间的星：截到它', r.how === 'trim' && r.plan.length === 2, r);
  r = plan.pinToggle(m, 'S', r.plan, r.plan[1]);
  check('点计划末端：移出', r.how === 'remove' && r.plan.length === 1, r);
  const mv = plan.afterMove(m, full[0], full);
  check('沿计划走一步：去掉走过的', mv.how === 'keep' && mv.plan.length === full.length - 1, mv);
  const off = (m.kids.S || []).find((k) => k !== full[0]);
  if (off) {
    const mv2 = plan.afterMove(m, off, full);
    check('走偏：能接回就改道、接不回就清空', mv2.how === 'rejoin' || mv2.how === 'lost', mv2.how);
    if (mv2.how === 'rejoin') check('改道后的路从新位置可走', (m.kids[off] || []).includes(mv2.plan[0]), mv2.plan);
  }
  // ⑦ 共有边
  const sh = plan.sharedEdges('S', full, full.slice(0, 2));
  check('两条计划共有前两段', Object.keys(sh).length === 2, sh);
}

// ⑥ 计划随存档
{
  const run = flow.newRun(9, { p1: 'lutia', p2: 'gunner' }, 'single');
  run.plans = { p1: plan.recommend(run.map, run.pos, 'safe', { p1: run.P.p1, p2: run.P.p2 }).path, p2: [] };
  flow.toMap(run);
  const sv = flow.loadSave();
  check('计划存进存档、读档一致', sv && sv.plans && JSON.stringify(sv.plans) === JSON.stringify(run.plans), sv && sv.plans);
}

console.log(`test_plan: ${passes} 通过, ${fails} 失败`);
process.exit(fails ? 1 : 0);
