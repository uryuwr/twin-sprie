// 存档与防 SL v1 的纯 Node 自测（不开浏览器，几秒）：node tools/run/test_save.mjs [局数=8]
// 覆盖（设计 doc/twin-spire/design/存档与防SL_v1.md）：
//   ① 每种步骤类型"中途存档 → 读档"逐位一致、随机流不前进；读档后接着做同一个操作，原局与读档局结果逐位一致（刷新改不了命运）；
//   ② 已经结算的不回滚：奖励内容、商店已售、事件结果、宝箱金币、营地结算多次读档都不变；
//   ③ 战斗中途存档：同一种子、同一配置，按 step.blog 重放回到刷新前那一刻（手牌 / 敌人生命 / 回合 / 校验和逐值一致）；没有日志 = 同一场的开头；
//   ④ 重打本局：和原局开局逐位一致（进阶、首局固定首领、开放内容都按原局），局外进度不结算、星录不动；战斗中 / 结算后拒绝；
//   ⑤ 旧档迁移：v1 / v2（只在地图存）→ v3 回到地图；坏档 / 认不出的返回 null。
// 输出逐条 FAIL，最后一行 PASS|FAIL；有失败退出码 1。SELFCHECK=1 故意造一条失败。
import * as dial from '../../src/run/dial.js';
import * as flow from '../../src/run/flow.js';
import { loadLanSave, loadLanCopy, clearLanCopy, LAN_SAVE, LAN_COPY } from '../../src/net/app_net.js';
import { applyRunCmd } from '../../src/run/commands.js';
import { battleConfig } from '../../src/run/core_adapter.js';
import { eventById, needWhy } from '../../src/run/events.js';
import { initStory } from '../../src/story/gate.js';
import { runUnlocks, migrateMeta } from '../../src/run/meta.js';
import * as core from '../../src/core/index.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
if (process.env.SELFCHECK === '1') check('自检：故意失败一条', false);
const J = (x) => JSON.stringify(x);
const NOFX = { toast() {}, gain() {} };
const N = Number(process.argv[2] || 8);
const PIDS = ['p1', 'p2'];
const seen = {};

/* ---------- 战斗机器人（与 tools/net/test_net.mjs 同一套贪心） ---------- */
function battleBot(S, pid) {
  const P = S.players[pid];
  if (S.phase !== 'player' || P.ready) return null;
  const sel = core.selectors;
  if (P.pickDiscard > 0 && P.hand.length) return { type: 'discard', pid, uid: P.hand[0].uid };
  if (P.down) {
    if (!P.soulAidUsed) { const c = { type: 'soulAid', pid, kind: 'guard' }; if (sel.check(S, c).ok) return c; }
    return { type: 'endTurn', pid };
  }
  const mate = S.players[pid === 'p1' ? 'p2' : 'p1'];
  if (mate.down) { const c = { type: 'revive', pid }; if (sel.check(S, c).ok) return c; }
  for (const inst of P.hand) {
    const tg = sel.cardTargets(S, pid, inst.uid);
    let c;
    if (tg.kind === 'trapOwner') { if (!tg.refs.length) continue; c = { type: 'setTrap', pid, uid: inst.uid, owner: tg.refs[tg.refs.length - 1] }; }
    else if (tg.kind === 'enemy' || tg.kind === 'player') { if (!tg.refs.length) continue; c = { type: 'playCard', pid, uid: inst.uid, target: tg.refs[0] }; }
    else c = { type: 'playCard', pid, uid: inst.uid, target: null };
    if (sel.check(S, c).ok) return c;
  }
  return { type: 'endTurn', pid };
}
const nextBattleCmd = (S) => battleBot(S, 'p1') || battleBot(S, 'p2');

/* ---------- 单人双控的"下一步操作"：按步骤类型给一串候选指令（第一条能执行、而且改了状态的就是这一步的操作） ---------- */
/** marks = 本局测试自己的簿记（这个节点买过 / 挂过意向没有；不写进 run，坑 #98）。 */
function candidates(run, marks) {
  const nodeKey = (k) => run.st.nodes + ':' + run.pos + ':' + k;
  const st = run.step, out = [];
  if (!st) {
    const kids = (run.dial && !run.map.line) ? dial.dialReachSet(run) : (run.map.kids[run.pos] || []);
    const pref = ['D', 'S', 'Q', 'C', 'E', 'T', 'F', 'V', 'B'], want = pref[(run.path.length + run.seed) % pref.length];
    const k = kids.find((x) => run.map.type[x] === want) || kids.find((x) => run.map.type[x] === 'D') || kids[(run.seed + run.path.length) % Math.max(1, kids.length)];
    if (k) out.push({ t: 'vote', pid: 'p1', node: k });
    return out;
  }
  switch (st.t) {
    case 'box': {
      for (const p of PIDS) if (st.own[p] == null) { const list = (st.mine && st.mine[p]) || st.items.map((_, i) => i); for (const i of list) out.push({ t: 'boxGive', pid: p, who: p, i }); }
      out.push({ t: 'boxTake', pid: 'p1' });
      break;
    }
    case 'reward':
      for (const p of PIDS) { const c = st.cols[p]; if (!c.done && !c.none) { out.push({ t: 'rpick', pid: p, who: p, ref: 0 }); out.push({ t: 'rskip', pid: p, who: p }); } }
      out.push({ t: 'rnext', pid: 'p1' });
      break;
    case 'shop':
      // 共享柜台"想买"意向（玩法系统兼联机岗 2026-11-21：st.want）：挂一次，读档后意向还在
      if (!marks.has(nodeKey('want'))) for (const p of PIDS) for (const where of ['cc', 'cr']) for (let i = 0; i < 3; i++) out.push({ t: 'want', pid: p, where, i });
      if (!marks.has(nodeKey('buy'))) for (const p of PIDS) for (let i = 0; i < 5; i++) out.push({ t: 'buy', pid: p, where: 'sh' + p, i, to: p });
      out.push({ t: 'leaveShop', pid: 'p1' });
      break;
    case 'event': {
      const ev = eventById(st.ev);
      if (st.phase === 'choose') {
        if (ev.st === 'joint' || ev.st === 'claim') for (const o of ev.opts) { if (!needWhy(run, o)) out.push({ t: 'evPick', pid: 'p1', k: o.k, who: o.who ? 'p1' : undefined }); }
        else if (ev.st === 'secret') for (const o of ev.opts) out.push({ t: 'evSecret', pid: 'p1', k: o.k });
        else { for (const p of PIDS) if (!st.each[p]) for (const o of ev.opts) if (!needWhy(run, o, p)) out.push({ t: 'evEach', pid: p, who: p, k: o.k }); out.push({ t: 'evEachGo', pid: 'p1' }); }
      } else { if (st.offer) out.push({ t: 'offerYes', pid: 'p1' }); out.push({ t: 'evNext', pid: 'p1' }); }
      break;
    }
    case 'camp':
      for (const p of PIDS) if (!st.ch[p] && st.ch[p === 'p1' ? 'p2' : 'p1'] !== 'watch') for (const k of (p === 'p1' ? ['rest', 'smith'] : ['smith', 'rest'])) out.push({ t: 'camp', pid: p, who: p, k });
      out.push({ t: 'campGo', pid: 'p1' });
      break;
    case 'pick': {
      if (st.sel == null) for (const c of run.P[st.pid].deck) if (st.mode !== 'upgrade' || flow.upgradable(run, c)) out.push({ t: 'pkSel', pid: st.by || st.pid, u: c.u });
      out.push({ t: 'pkGo', pid: st.by || st.pid }, { t: 'pkSkip', pid: st.by || st.pid });
      break;
    }
    case 'chest': out.push({ t: 'unlock', pid: 'p1', who: 'both' }, { t: 'chestGo', pid: 'p1' }); break;
    case 'split':
      if (!st.shopPid) out.push({ t: 'splitAssign', pid: 'p1', who: 'p1' });
      else { out.push({ t: 'splitLeave', pid: st.shopPid }); out.push({ t: 'splitCamp', pid: st.shopPid === 'p1' ? 'p2' : 'p1', k: 'rest' }); out.push({ t: 'splitJoin', pid: 'p1' }); }
      break;
    case 'frag': out.push({ t: 'fragGo', pid: 'p1' }); break;
    case 'worm': out.push({ t: 'wormGo', pid: 'p1' }); break;
    default: break;
  }
  return out;
}
/** 在 run 上执行候选里第一条"能执行且改了状态"的指令；返回这条指令（null = 没有）。 */
function pickCmd(run, marks) {
  for (const c of candidates(run, marks || new Set())) {
    const tryRun = JSON.parse(J(run)), before = J(tryRun);
    const r = applyRunCmd(tryRun, c, NOFX);
    if (r.ok && J(tryRun) !== before) return c;
  }
  return null;
}
/** 存档 → 读档：逐位一致、随机流一致（读档本身不消耗随机数）。返回读回来的 run。 */
function saveLoad(run, tag) {
  flow.saveRun(run);
  const L = flow.loadSave();
  check(`读档逐位一致：${tag}`, !!L && J(L) === J(run), tag);
  check(`读档不动随机流：${tag}`, !!L && J(L.rs) === J(run.rs), tag);
  return L;
}

/* ---------- ③ 战斗中途存档 → 读档重放 ---------- */
function battleMid(run, L, tag) {
  const st = run.step, seed = flow.battleSeed(run), cfg = battleConfig(run, st.enc, seed);
  check(`战斗种子只看规则字段（读档同一个）：${tag}`, flow.battleSeed(L) === seed, [flow.battleSeed(L), seed]);
  check(`读档后同一份开战配置（同遭遇 / 同亚种 / 同种子）：${tag}`, J(battleConfig(L, L.step.enc, flow.battleSeed(L))) === J(cfg));
  // 没有日志：读档 = 同一场的开头（同一手起手牌）
  const a = core.createBattle(cfg), b = core.createBattle(battleConfig(L, L.step.enc, flow.battleSeed(L)));
  check(`没有指令日志：回到同一场开头、起手牌一致：${tag}`, J(a.state.players.p1.hand.map((c) => c.id)) === J(b.state.players.p1.hand.map((c) => c.id)) && core.checksum(a.state) === core.checksum(b.state));
  // 打几步（含结束回合 → 敌方回合），每条指令追加进 step.blog 并存档；读档重放 → 和刷新前逐值一致
  const S = a.state;
  st.blog = [];
  const K = 6 + (run.battlesDone % 5) * 3;
  for (let i = 0; i < K; i++) { const c = nextBattleCmd(S); if (!c) break; const r = core.apply(S, c); if (r.ok) st.blog.push(c); if (S.phase === 'won' || S.phase === 'lost') break; }
  const L2 = saveLoad(run, tag + ' · 打了 ' + st.blog.length + ' 条指令');
  const R = core.createBattle(battleConfig(L2, L2.step.enc, flow.battleSeed(L2))).state;
  let ok = true;
  for (const c of L2.step.blog) { const r = core.apply(R, c); if (!r.ok) { ok = false; break; } }
  check(`重放存档里的指令全部被接受：${tag}`, ok);
  check(`战斗读档回到刷新前那一刻（校验和）：${tag}`, core.checksum(R) === core.checksum(S));
  check(`手牌 / 敌人生命 / 回合逐值一致：${tag}`, J(R.players.p1.hand) === J(S.players.p1.hand) && J(R.players.p2.hand) === J(S.players.p2.hand) && J(R.enemies.map((e) => e.hp)) === J(S.enemies.map((e) => e.hp)) && R.turn === S.turn, { turn: [R.turn, S.turn] });
  // 读档后接着打同一条指令：结果相同（刷新改不了命运）
  const c = nextBattleCmd(S);
  if (c) { const r1 = core.apply(S, JSON.parse(J(c))), r2 = core.apply(R, JSON.parse(J(c))); check(`读档后同一条指令结果相同：${tag}`, r1.ok === r2.ok && core.checksum(R) === core.checksum(S) && J(r1.events) === J(r2.events)); }
  delete st.blog;
  seen.battleMid = (seen.battleMid || 0) + 1;
}

/* ---------- ① ② 一整局：每一步都"存 → 读 → 两边做同一个操作 → 比对" ---------- */
function playOne(seed, chars, withStory) {
  localStorage._m = {};
  const mk = () => { const r = flow.newRun(seed, chars, 'single'); return withStory ? initStory(r) : r; };
  let run = mk();
  let guard = 0, battles = 0;
  const marks = new Set();
  while (guard++ < 600 && run.step && run.step.t !== 'result' || (guard < 600 && !run.step)) {
    const st = run.step, t = st ? st.t : 'map';
    seen[t] = (seen[t] || 0) + 1;
    if (st && st.t === 'box' && st.mine) seen.boxMine = (seen.boxMine || 0) + 1;
    if (st && st.t === 'shop' && st.want && (st.want.p1.length || st.want.p2.length)) seen.shopWant = (seen.shopWant || 0) + 1;
    let L = saveLoad(run, `${seed} · ${t}${st && st.t === 'event' ? ' ' + st.ev + ' ' + st.phase : ''}`);
    if (!L) break;
    if (t === 'battle') {
      if (battles < 3) battleMid(run, L, `${seed} 第 ${run.battlesDone + 1} 场 ${st.enc}`);
      // 假战果：两边同样结算（与 test_flow 同口径）
      const cfg = battleConfig(run, st.enc, flow.battleSeed(run));
      const res = { won: true, hp: { p1: Math.max(1, cfg.hp.p1 - 9), p2: Math.max(1, cfg.hp.p2 - 14) }, down: { p1: false, p2: false }, passed: cfg.hp };
      flow.battleWon(run, JSON.parse(J(res)), NOFX); flow.battleWon(L, JSON.parse(J(res)), NOFX);
      battles++;
      check(`战后两边一致（奖励内容 / 金币 / 随机流）：${seed} 第 ${battles} 场`, J(run) === J(L));
      // ② 奖励页刷新三次：奖励内容不变
      if (run.step && run.step.t === 'reward') {
        const opts = J(run.step.cols);
        let same = true;
        for (let i = 0; i < 3; i++) { const X = saveLoad(run, `${seed} 奖励页第 ${i + 1} 次刷新`); if (!X || J(X.step.cols) !== opts || J(X.rs) !== J(run.rs)) same = false; }
        check(`奖励页刷新改不了奖励：${seed} 第 ${battles} 场`, same);
      }
      if (run.act > 1) break;   // 只走第一幕（第二幕起由 test_acts 覆盖）
      continue;
    }
    const c = pickCmd(run, marks);
    if (!c) { check(`步骤 ${t} 有能走的操作`, false, st); break; }
    const r1 = applyRunCmd(run, JSON.parse(J(c)), NOFX), r2 = applyRunCmd(L, JSON.parse(J(c)), NOFX);
    if (st && st.t === 'shop' && (c.t === 'buy' || c.t === 'want')) marks.add(run.st.nodes + ':' + run.pos + ':' + c.t);
    check(`读档后同一个操作结果相同：${seed} · ${t} · ${c.t}`, r1.ok === r2.ok && J(run) === J(L), c);
    // ② 已经结算的不回滚（做完这一步立刻刷新）
    if (c.t === 'buy' && r1.ok) { const X = saveLoad(run, `${seed} 买完刷新`); check('商店：已买的保持已买、金币已扣', !!X && J(X.step.shelf) === J(run.step.shelf) && X.P.p1.gold === run.P.p1.gold && X.P.p2.gold === run.P.p2.gold); seen.shopBuy = (seen.shopBuy || 0) + 1; }
    if (st && st.t === 'event' && run.step === st && st.phase === 'done' && (c.t === 'evPick' || c.t === 'evSecret' || c.t === 'evEachGo')) { const X = saveLoad(run, `${seed} 事件结算后刷新`); check('事件：结算后刷新还是同一个结果、不能重选', !!X && X.step.phase === 'done' && J(X.step.res) === J(st.res) && J(X.P) === J(run.P)); seen.eventDone = (seen.eventDone || 0) + 1; }
    if (st && st.t === 'chest' && st.gold) { const X = saveLoad(run, `${seed} 宝箱开锁后刷新`); check('宝箱：金币已到账、不会再掷', !!X && (!X.step || X.step.t !== 'chest' || X.step.gold === st.gold) && X.P.p1.gold === run.P.p1.gold); }
    if (c.t === 'campGo' && r1.ok) seen.campDone = (seen.campDone || 0) + 1;
    if (c.t === 'want' && r1.ok) { const X = saveLoad(run, `${seed} 挂了想买后刷新`); check('商店：共享柜台的"想买"意向读档后还在', !!X && J(X.step.want) === J(run.step.want) && J(X.step.want) !== 'null'); }
    if (run.act > 1) break;
  }
  return run;
}

for (let g = 0; g < N; g++) {
  const chars = g % 2 ? { p1: 'gunner', p2: 'lutia' } : { p1: 'lutia', p2: 'gunner' };
  playOne(500 + g * 37, chars, g % 3 === 0);
}
for (const s of ['map', 'box', 'battle', 'reward', 'shop', 'event', 'camp', 'pick', 'chest', 'split', 'frag', 'worm', 'battleMid', 'shopBuy', 'shopWant', 'eventDone', 'boxMine']) check('步骤类型都走到过：' + s, !!seen[s], seen);
console.log('步骤覆盖：', JSON.stringify(seen));

/* ---------- ④ 重打本局 ---------- */
{
  // 首局（局外没玩过）：首局固定首领；记下开局快照
  localStorage._m = {};
  const metaBefore = J(flow.loadMeta());
  const run = initStory(flow.newRun(9001, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 0 }));
  const start = J(run);
  check('首局：firstRun = true', run.firstRun === true);
  // 走几步 + 局外进度在这期间变了（另一局结算过、看过的事件 / 首领变了）：重打仍按原局的快照
  for (let i = 0; i < 12 && run.step !== undefined; i++) { if (run.step && run.step.t === 'battle') { const cfg = battleConfig(run, run.step.enc, flow.battleSeed(run)); flow.battleWon(run, { won: true, hp: cfg.hp, down: { p1: false, p2: false }, passed: cfg.hp }, NOFX); continue; } const c = pickCmd(run); if (!c) break; applyRunCmd(run, c, NOFX); }
  check('走了几步（进度不是开局）', J(run) !== start);
  const other = flow.newRun(77, { p1: 'gunner', p2: 'lutia' }, 'single'); flow.finishRun(other, false);
  check('另一局结算后局外进度变了（runs / recentEv / recentBoss）', J(flow.loadMeta()) !== metaBefore);
  const metaMid = J(flow.loadMeta());
  const r = applyRunCmd(run, { t: 'rstAsk', pid: 'p1' }, NOFX);
  check('单人：重打本局直接执行', r.ok, r);
  check('重打本局 = 原局开局逐位一致（同种子 / 同角色 / 同地图 / 同物资 / 同剧情起点）', J(run) === start, [J(run).length, start.length]);
  check('重打不结算局外进度（星图点 / 局数 / 最近事件都不动）', J(flow.loadMeta()) === metaMid);
  check('首局固定首领：重打后仍是原局的首领', run.bossId === JSON.parse(start).bossId && run.firstRun === true);
  // 进阶局 + 指定开放内容：重打后进阶、开放内容逐位一致
  localStorage._m = {};
  const unl = runUnlocks(migrateMeta(null));
  const a = flow.newRun(4242, { p1: 'gunner', p2: 'lutia' }, 'single', { asc: 5, unl });
  const aStart = J(a);
  a.P.p1.gold += 99; a.floor = 3;
  flow.finishRun(flow.newRun(1, { p1: 'lutia', p2: 'gunner' }, 'single'), true);   // 局外进度变了
  applyRunCmd(a, { t: 'rstAsk', pid: 'p1' }, NOFX);
  check('进阶局重打：进阶 / 开放内容 / 开局逐位一致', J(a) === aStart && a.asc === 5);
  // 旧档（unl = null）重打：仍是 null（不退回读局外进度，坑 #139）
  const o = flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single'); o.unl = null;
  const re = flow.restartRun(o);
  check('旧档重打：开放内容保持 null（不锁不加）', re.unl === null);
  // 战斗中 / 结算后不能重打
  const bt = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single'); bt.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
  const rb = applyRunCmd(bt, { t: 'rstAsk', pid: 'p1' }, NOFX);
  check('战斗中不能重打本局', !rb.ok && /战斗中/.test(rb.reason), rb);
  const fin = flow.newRun(6, { p1: 'lutia', p2: 'gunner' }, 'single'); flow.finishRun(fin, false);
  const rf = applyRunCmd(fin, { t: 'rstAsk', pid: 'p1' }, NOFX);
  check('结算后不能重打本局', !rf.ok, rf);
  // 重打后存档 = 新局（旧进度不留在档里）
  flow.saveRun(run);
  check('重打后存档就是新的开局', J(flow.loadSave()) === start);
}

/* ---------- ⑤ 旧档迁移 ---------- */
{
  localStorage._m = {};
  const run = flow.newRun(12, { p1: 'lutia', p2: 'gunner' }, 'single');
  const v2 = JSON.parse(J(run)); v2.v = 2; v2.step = null; v2.steps = [];
  localStorage.setItem('ts_run_save_v1', J(v2));
  const m2 = flow.loadSave();
  check('v2 旧档（只在地图存）→ 当前版本、回到地图', !!m2 && m2.v === flow.RUN_V && m2.step === null && m2.steps.length === 0 && m2.map && m2.P);
  const v2b = JSON.parse(J(run)); v2b.v = 2;   // 万一 v2 档里带了步骤（不该有）：按旧口径回地图
  check('v2 档里带步骤：按旧口径回到地图', flow.migrateRun(v2b).step === null);
  const v1 = JSON.parse(J(run)); v1.v = 1; delete v1.act; delete v1.actStart; delete v1.acts; delete v1.map.act;
  const m1 = flow.migrateRun(v1);
  check('v1 旧档 → 当前版本第一幕、回到地图', !!m1 && m1.v === flow.RUN_V && m1.act === 1 && m1.step === null && m1.map.act === 1);
  check('认不出的档返回 null', flow.migrateRun({ v: 99, map: {}, P: {} }) === null && flow.migrateRun(null) === null && flow.migrateRun('x') === null);
  localStorage.setItem('ts_run_save_v1', '{坏档');
  check('坏档读不出来返回 null（不抛错）', flow.loadSave() === null);
  // v3：战斗步骤的渲染期字段 started 读档时清掉（否则重进战斗不开局）
  const b = flow.newRun(13, { p1: 'lutia', p2: 'gunner' }, 'single'); b.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '', started: true, blog: [{ type: 'endTurn', pid: 'p1' }] };
  flow.saveRun(b);
  const lb = flow.loadSave();
  check('读档清掉战斗步骤的 started、保留指令日志', !!lb && lb.step.started === undefined && lb.step.blog.length === 1);
  // 局域网 / 结算后不写单人存档
  localStorage._m = {};
  flow.saveRun(Object.assign(flow.newRun(14, { p1: 'lutia', p2: 'gunner' }, 'net')));
  check('局域网的局不写单人存档', localStorage.getItem('ts_run_save_v1') === null);
  const sv = flow.newRun(15, { p1: 'lutia', p2: 'gunner' }, 'single');
  const j1 = flow.saveRun(sv), j2 = flow.saveRun(sv, j1);
  check('内容没变不重复写（返回上一次的文本）', j1 && j2 === j1);
}

/* ---------- ⑥ 反馈 #1：无条件覆盖写 & 局域网主机/2P 副本读写迁移 ---------- */
{
  localStorage._m = {};
  const r1 = flow.newRun(101, { p1: 'lutia', p2: 'gunner' }, 'single');
  const j1 = flow.saveRun(r1);
  r1.floor = 4;
  const j2 = flow.saveRun(r1);
  check('saveRun 无 last 时强制覆盖写', !!j1 && j2 !== j1 && flow.loadSave().floor === 4);

  const lanRun = flow.newRun(202, { p1: 'rin', p2: 'gunner' }, 'net');
  lanRun.floor = 3;
  const v2Lan = JSON.parse(J(lanRun)); v2Lan.v = 2; v2Lan.step = null; v2Lan.steps = [];
  localStorage.setItem(LAN_SAVE, J({ run: v2Lan, code: 'ABCD', token: 'tk1', at: 12345 }));
  const loadedHost = loadLanSave();
  check('loadLanSave 迁移并读出未结算主机存档', !!loadedHost && loadedHost.code === 'ABCD' && loadedHost.run.v === flow.RUN_V);

  localStorage.setItem(LAN_COPY, J({ run: v2Lan, code: 'ABCD', addr: '192.168.1.9:5299', at: 12345 }));
  const loadedCopy = loadLanCopy();
  check('loadLanCopy 迁移并读出未结算 2P 副本含 addr', !!loadedCopy && loadedCopy.code === 'ABCD' && loadedCopy.addr === '192.168.1.9:5299' && loadedCopy.run.v === flow.RUN_V);

  const finLan = JSON.parse(J(lanRun));
  flow.finishRun(finLan, false);
  localStorage.setItem(LAN_COPY, J({ run: finLan, code: 'ABCD', addr: '192.168.1.9:5299', at: 12345 }));
  check('loadLanCopy 已结算存档返回 null', loadLanCopy() === null);

  localStorage.setItem(LAN_COPY, J({ run: v2Lan, code: 'ABCD', addr: '', at: 12345 }));
  clearLanCopy();
  check('clearLanCopy 清除 2P 副本', loadLanCopy() === null);
}

console.log(`${fails ? 'FAIL' : 'PASS'} test_save：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
