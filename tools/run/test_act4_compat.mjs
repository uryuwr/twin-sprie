// 终幕接入的"第一到第三幕逐位不变"回归（纯 Node，约 20 秒）：node tools/run/test_act4_compat.mjs [局数=6]
// 做法：把当前 src/ 与 tools/sim/ 复制一份影子树（work/act4/compat_shadow/），只把影子里的 acts.js 改回 MAX_ACT = 3（= 终幕接入前的口径），
// 两棵树用同样的种子、同样的自动走法（与 test_acts 同口径：战斗用假结果，奖励拿第一张，事件选第一项）各走三幕，逐步比较：
//   ① 局内状态（net/protocol.js 的 stableStringify，去掉界面键）每一步都逐字相同，直到第三幕虫洞；之后影子进通关结算、当前进终幕着陆（这是唯一允许的分歧）；
//   ② 每步存读档（saveRun → loadSave）后的对象两棵树相同；v1 / v2 旧存档经 migrateRun 迁移后相同；
//   ③ 模拟链 runActLoop 第一幕（无快照）→ 第二幕 → 第三幕（快照接力）两棵树逐字相同（激进配合 / 不配合各 n 局）；
//   ④ 开战配置（core_adapter.battleConfig）第一到第三幕每场相同。
// 联机（两端校验和）另由 node tools/net/test_net.mjs 覆盖（它驱动第一幕压缩版）。SELFCHECK=1：故意在影子里改坏一处，验证本测试能报出来。
import { cpSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const N = Number(process.argv[2] || 6);
const ROOT = process.cwd(), SH = path.join(ROOT, 'work/act4/compat_shadow');
if (existsSync(SH)) rmSync(SH, { recursive: true, force: true });
mkdirSync(path.join(SH, 'tools'), { recursive: true });
cpSync(path.join(ROOT, 'src'), path.join(SH, 'src'), { recursive: true });
cpSync(path.join(ROOT, 'tools/sim'), path.join(SH, 'tools/sim'), { recursive: true });
{
  const f = path.join(SH, 'src/run/acts.js'), s = readFileSync(f, 'utf8');
  if (!/export const MAX_ACT = 4;/.test(s)) throw new Error('当前 acts.js 不是 MAX_ACT = 4（本测试只在终幕接入后有意义）');
  writeFileSync(f, s.replace('export const MAX_ACT = 4;', 'export const MAX_ACT = 3;'));
  if (process.env.SELFCHECK === '1') {   // 故意改坏：影子里第二幕已升级奖励概率 0.1 → 0.11
    const g = path.join(SH, 'src/run/acts.js'); writeFileSync(g, readFileSync(g, 'utf8').replace('upReward: 0.1,', 'upReward: 0.11,'));
  }
}
globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const imp = (root, rel) => import(pathToFileURL(path.join(root, rel)).href);
const load = async (root) => ({
  flow: await imp(root, 'src/run/flow.js'), rng: await imp(root, 'src/run/rng.js'), events: await imp(root, 'src/run/events.js'),
  adapter: await imp(root, 'src/run/core_adapter.js'), core: await imp(root, 'src/core/index.js'), proto: await imp(root, 'src/net/protocol.js'),
  loop: await imp(root, 'tools/sim/loop.mjs'), simEngine: await imp(root, 'tools/sim/engine.mjs'),
});
const CUR = await load(ROOT), OLD = await load(SH);

let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 40) console.log('FAIL ' + name, info === undefined ? '' : String(JSON.stringify(info)).slice(0, 300)); } return !!ok; };
const fx = { toast() {}, gain() {} };
const PIDS = ['p1', 'p2'];
const digest = (L, run) => L.proto.stableStringify(run);

/** 自动走一步（test_acts 同口径）。返回 false = 停（到第三幕虫洞 / 结算）。 */
function autoStep(L, run, log) {
  const st = run.step, { flow, events, adapter, core } = L;
  if (st.t === 'worm' && run.act === 3) return false;
  if (st.t === 'result') return false;
  if (st.t === 'box') { st.own.p1 = 0; st.own.p2 = st.items.length > 1 ? 1 : 0; for (const p of PIDS) { const it = st.items[st.own[p]]; if (!it) continue; if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), fx); else flow.addRelic(run, p, flow.relicItem(it.id), fx); } flow.nextStep(run); return true; }
  if (st.t === 'battle') {
    const cfg = adapter.battleConfig(run, st.enc, 7);
    log.push('cfg:' + JSON.stringify(cfg));
    const r = core.createBattle(cfg);
    log.push('sum:' + core.checksum(r.state));
    flow.battleWon(run, { won: true, hp: { p1: Math.max(0, cfg.hp.p1 - 9), p2: Math.max(0, cfg.hp.p2 - 14) }, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
    return true;
  }
  if (st.t === 'reward') {
    for (const p of PIDS) { const c = st.cols[p]; if (!c.none) { c.pick = c.opts[0].id; c.done = true; } }
    for (const p of PIDS) { const c = st.cols[p]; if (c.none || !c.pick) continue; if (st.kind === 'card') flow.addCard(run, p, c.pick, flow.rewardUp(st, p, c.pick)); else flow.addRelic(run, p, flow.relicItem(c.pick), fx); }
    flow.nextStep(run); return true;
  }
  if (st.t === 'event') {
    const ev = events.eventById(st.ev);
    const ch = ev.st === 'joint' || ev.st === 'claim' ? { k: ev.opts[0].k, who: ev.opts[0].who ? 'p1' : null } : { p1: ev.opts[0].k, p2: ev.opts[0].k };
    const out = events.resolveEvent(run, L.rng.rngOf(run), ev, ch, fx);
    flow.nextStep(run); flow.pushFront(run, out.after); if (!run.step && run.steps.length) flow.nextStep(run);
    return true;
  }
  if (st.t === 'chest') { flow.pushFront(run, [flow.mkRelicBox(run, L.rng.rngOf(run), 't', 's', flow.relicW(run, 'chest'))]); flow.nextStep(run); return true; }
  if (st.t === 'pick') { const c = run.P[st.pid].deck.find((x) => !x.up && adapter.cardDef(x.id) && !adapter.cardDef(x.id).starter); if (c && st.mode !== 'give') flow.applyPick(run, st, c); flow.nextStep(run); return true; }
  if (st.t === 'frag') { flow.takeFrag(run); flow.nextStep(run); return true; }
  if (st.t === 'worm') { flow.leaveWorm(run); return true; }
  flow.nextStep(run); return true;
}
/** 一局：走到第三幕虫洞为止，返回每步的状态摘要（含存读档结果、开战配置、战斗初始校验和）。 */
function drive(L, seed, pick) {
  globalThis.localStorage._m = {};
  const run = L.flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 0, unl: null });
  const log = [];
  for (let g = 0; g < 2000; g++) {
    if (run.step) { log.push(digest(L, run)); if (!autoStep(L, run, log)) break; continue; }
    const kids = run.map.kids[run.pos] || [];
    const k = kids[pick % kids.length];
    L.flow.enterNode(run, k, fx);
    if (!run.step) { L.flow.saveRun(run); const l = L.flow.loadSave(); log.push('save:' + (l ? digest(L, l) : 'null')); }
  }
  return { run, log };
}

// ① ② ④ 局内三幕逐步一致
for (let s = 1; s <= N; s++) {
  const a = drive(CUR, 1000 + s, s), b = drive(OLD, 1000 + s, s);
  check(`种子 ${1000 + s}：两棵树都走到第三幕虫洞`, a.run.act === 3 && b.run.act === 3 && a.run.step && a.run.step.t === 'worm' && b.run.step && b.run.step.t === 'worm', [a.run.act, b.run.act]);
  let diff = -1;
  for (let i = 0; i < Math.max(a.log.length, b.log.length); i++) if (a.log[i] !== b.log[i]) { diff = i; break; }
  check(`种子 ${1000 + s}：第一到第三幕 ${a.log.length} 步（状态 / 存读档 / 开战配置 / 战斗校验和）逐字相同`, diff < 0, diff >= 0 ? { step: diff, cur: (a.log[diff] || '').slice(0, 160), old: (b.log[diff] || '').slice(0, 160) } : null);
  // 第三幕虫洞之后：影子 = 通关结算（终幕接入前），当前 = 终幕着陆
  CUR.flow.leaveWorm(a.run); OLD.flow.leaveWorm(b.run);
  check(`种子 ${1000 + s}：第三幕虫洞后 当前进终幕着陆 / 影子进通关结算`, a.run.act === 4 && a.run.step && a.run.step.t === 'box' && a.run.step.landing === 4 && b.run.step && b.run.step.t === 'result', [a.run.act, a.run.step && a.run.step.t, b.run.step && b.run.step.t]);
}
// ② 旧存档迁移
{
  const v1 = { v: 1, seed: 5, map: { cols: 10, nodes: [], kids: {}, type: {} }, P: { p1: {}, p2: {} }, steps: [], step: null };
  const v2 = { v: 2, act: 3, seed: 9, map: { act: 3, cols: 9, nodes: [], kids: {}, type: {} }, P: { p1: {}, p2: {} }, acts: [{ act: 1 }, { act: 2 }], bossId: 'B3b', asc: 2, unl: null };
  for (const [tag, o] of [['v1', v1], ['v2 第三幕', v2]]) {
    const x = CUR.flow.migrateRun(JSON.parse(JSON.stringify(o))), y = OLD.flow.migrateRun(JSON.parse(JSON.stringify(o)));
    check(`旧存档迁移（${tag}）两棵树相同`, JSON.stringify(x) === JSON.stringify(y), [x, y]);
  }
}
// ③ 模拟链第一到第三幕逐字一致
{
  const n = Number(process.env.SIM_N || 6);
  const chain = (L) => {
    const out = [];
    let snaps = null;
    for (const act of [1, 2, 3]) {
      const next = [];
      for (const coop of [true, false]) {
        const r = L.simEngine.mulberry32(act * 7919 + (coop ? 0 : 17) + 104729);
        for (let i = 0; i < n; i++) {
          const start = snaps ? snaps[(i + (coop ? 0 : 1)) % snaps.length] : null;
          if (act > 1 && !start) break;
          const o = L.loop.runActLoop({ rng: r.state, prof: { bw: 0.8, noCoop: !coop }, chars: { p1: 'lutia', p2: 'gunner' }, act, start });
          out.push(JSON.stringify({ act, coop, clear: o.clear, deathAt: o.deathAt, log: o.log, end: o.end }));
          if (o.end) next.push(o.end);
        }
      }
      snaps = next;
    }
    return out;
  };
  const a = chain(CUR), b = chain(OLD);
  let diff = -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { diff = i; break; }
  check(`模拟链第一到第三幕 ${a.length} 局逐字相同`, diff < 0 && a.length === b.length, diff >= 0 ? { i: diff, cur: (a[diff] || '').slice(0, 200), old: (b[diff] || '').slice(0, 200) } : null);
}
console.log(`${fails ? 'FAIL' : 'PASS'} 终幕接入 · 第一到第三幕逐位不变：通过 ${passes}，失败 ${fails}`);
process.exitCode = fails ? 1 : 0;
