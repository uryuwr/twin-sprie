// 规则核心单测（纯 node，不开浏览器、不占槽位，约 2–5 秒）：node tools/test_core.mjs
// 覆盖：契约 §5.3 的确定性自测 ①–④（同 seed 同指令序列逐位一致 / 中途 load(serialize) 接着跑 / applyEvent 回放与真状态一致 /
//       开局 battleStart 回放）；星痕对拍；伏星盖放 / 触发 / 兜底 / 持有者倒下离场；点名（公平分配、倒下改指向、凝视：？、横扫）；
//       星魂之助与唤醒；红线上限（静态检查与模拟基线一致）；校验顺序与拒绝不改状态；预览 = 结算；手牌上限。
//       闭环 v1.2：数据表对账、起始配置与首手、灼烧、装填射出、挺身 / 直取 / 改向一次 / 反击、输送上限与替代、保留、X 费、引爆变体、呼应、
//       三人牌组与全卡池的随机对局（回放 / 增量 / 预览 / incoming 一致）、奖励 / 偏置 / 流通。
//       首领星位盘 + 合体技（2026-11-21）：点亮规则（最后一颗只能缺的颜色点）、连星与每回合上限 / 摆平、熄灭、合体技（解锁 / 拒绝 / 付费 / 取消退回 /
//       星魂视为按下 / 发动）、星位预览 = 结算、随机对局（伊瑟阶段二 / 合衡开局）回放与校验和、衡的天平 / 孤秤 / 合衡结转 / 影缚 / 日夜交错。
// 输出：每条 PASS / FAIL，最后一行汇总；有 FAIL 时退出码 1。
import { PIDS } from "../src/battle/contracts.js";
import {
  createBattle, apply, applyEvent, clone, serialize, load, checksum, selectors,
  STARTER_DECK, ENCOUNTERS, PROTO_ENCOUNTERS, CARDS, ENEMIES, RULES, RARITY, KEYWORDS, VERSION,
  CARDS_UP, CHARACTERS, RELICS, RELIC_ICONS, battleConfig, starterConfig, rollCardReward, missingCore, blockedOffers, canTransfer, isNewWordCard, relicPoolIds, cardPool, openTiers,
  CORE_PIECES, CST_BONUS, cstBonusOf, buildTierOf, hpCoefOf,
} from "../src/core/index.js";
import { markCapOf, checkOf, breakAtOf, actHpOf } from "../src/core/engine.js";
import { CHECKS } from "../src/core/index.js";
import { comboKindOf } from "../src/core/constellation.js";
import { intentView, incomingRule, defOf, redirectPlan, mkCtx } from "../src/core/engine.js";
import { touch, rngNext, hurtEnemy } from "../src/core/simapi.js";
import { TRAP } from "../src/battle/layout.js";
import { TEXT_MAX } from "../src/core/selectors.js";

let pass = 0, fail = 0;
const ok = (cond, name, info) => {
  if (cond) { pass++; } else { fail++; console.log("FAIL " + name + (info !== undefined ? "  " + (typeof info === "string" ? info : JSON.stringify(info)) : "")); }
};
const section = (name) => console.log("— " + name);
const J = (o) => JSON.stringify(o);
const types = (evs) => evs.map((e) => e.type);
/** 纯 JSON 检查：只有 null / 布尔 / 有限数 / 字符串 / 数组 / 普通对象，没有 undefined、函数、NaN、Infinity。 */
function pureJson(o) {
  if (o === null || typeof o === "string" || typeof o === "boolean") return true;
  if (typeof o === "number") return Number.isFinite(o);
  if (Array.isArray(o)) return o.every(pureJson);
  if (typeof o === "object" && Object.getPrototypeOf(o) === Object.prototype) return Object.values(o).every(pureJson);
  return false;
}

/* ======================================================================
 * 工具
 * ====================================================================== */

const TEST_CARDS = {   // 额外测试卡（经 cardDefs 传入，覆盖全体 / 抽牌 / 力量 / 给搭档 / 任选一人 / 易伤 / 虚弱 / 消耗 / 能力）
  tAoe:  { name: "测·横斩", cost: 1, dmg: 4, aoe: true },
  tDraw: { name: "测·抽", cost: 0, draw: 2, block: 2 },
  tStr:  { name: "测·力量", cost: 1, str: 1, power: true },
  tAlly: { name: "测·守望", cost: 1, blockAlly: 5, blockAllyHi: 8 },
  tAny:  { name: "测·援护", cost: 1, blockAny: 6 },
  tVuln: { name: "测·破甲", cost: 1, dmg: 3, vuln: 2 },
  tWeak: { name: "测·双刺", cost: 1, dmg: 2, hits: 2, weak: 1 },
  tEx:   { name: "测·一次盾", cost: 0, block: 4, exhaust: true },
};
const BIG_DECK = [...STARTER_DECK.p1, "tAoe", "tDraw", "tStr", "tAlly", "tAny", "tVuln", "tWeak", "tEx"];

function mk(enc = "E1", seed = 1, extra = {}) {
  return createBattle({ seed, enc, decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 }, ...extra });
}
/** 直接把指定的牌放进手里（单测布置局面用；新 uid 接着 nextUid 递增）。 */
function giveHand(S, pid, ids) {
  const p = S.players[pid];
  const add = ids.map((id) => ({ uid: "c" + S.nextUid++, id }));
  p.hand.push(...add);
  return add.map((c) => c.uid);
}
/** 强制某敌人的意图（规则内部字段）并刷新显示字段。 */
function force(S, eid, move, tgt = null) {
  const e = S.enemies.find((x) => x.id === eid);
  e.intentId = move; e.tgt = tgt; e.acted = false; e.chargeDmg = 0;
  touch(S);
}
const endBoth = (S) => { const out = []; for (const pid of PIDS) if (!S.players[pid].ready) { const r = apply(S, { type: "endTurn", pid }); out.push(...r.events); } return out; };

/* 契约 §4 的显示字段 */
const PF = ["hp", "maxHp", "block", "energy", "maxEnergy", "hand", "draw", "discard", "exhaust", "powers", "traps", "down", "ready", "revealed", "soulAidUsed", "str", "weak", "weakNext", "vuln", "clog", "ammo", "taunt", "thorns", "pickDiscard"];
const EF = ["hp", "maxHp", "block", "alive", "marks", "intent", "str", "weak", "vuln", "plating", "lock", "burn", "suppressed"];
function displayDiff(shown, S) {
  const errs = [];
  for (const k of ["turn", "phase", "acting"]) if (shown[k] !== S[k]) errs.push(`${k}: ${shown[k]} ≠ ${S[k]}`);
  if (J(shown.const) !== J(S.const)) errs.push(`const（星位盘）: ${J(shown.const)} ≠ ${J(S.const)}`);
  for (const pid of PIDS) for (const k of PF) if (J(shown.players[pid][k]) !== J(S.players[pid][k])) errs.push(`${pid}.${k}: ${J(shown.players[pid][k])} ≠ ${J(S.players[pid][k])}`);
  if (shown.enemies.length !== S.enemies.length) errs.push("enemies.length");
  S.enemies.forEach((e, i) => {
    const se = shown.enemies[i];
    if (!se) return;
    for (const k of EF) if (J(se[k]) !== J(e[k])) errs.push(`${e.id}.${k}: ${J(se[k])} ≠ ${J(e[k])}`);
    if (J(e.intent) !== J(intentView(S, e))) errs.push(`${e.id}.intent 未随规则补发：${J(e.intent)} ≠ ${J(intentView(S, e))}`);
  });
  return errs;
}

/* ---------- 随机合法指令（测试自己的随机流，与战斗的 rng 无关）---------- */
function legalCmds(S) {
  const out = [];
  for (const pid of PIDS) {
    const p = S.players[pid];
    if (p.ready) { out.push([0.15, { type: "unready", pid }]); continue; }
    if (p.pickDiscard > 0) { for (const c of p.hand) out.push([2, { type: "discard", pid, uid: c.uid }]); out.push([0.3, { type: "revealHand", pid, on: !p.revealed }]); continue; }
    for (const c of p.hand) {
      if (!selectors.canPlay(S, pid, c.uid).ok) continue;
      const t = selectors.cardTargets(S, pid, c.uid);
      if (t.kind === "trapOwner") for (const o of t.refs) out.push([3, { type: "setTrap", pid, uid: c.uid, owner: o }]);
      else if (t.kind === "enemy" || t.kind === "player") for (const ref of t.refs) out.push([6 / t.refs.length, { type: "playCard", pid, uid: c.uid, target: ref }]);
      else out.push([6, { type: "playCard", pid, uid: c.uid, target: null }]);
    }
    if (p.down && !p.soulAidUsed) {
      out.push([2, { type: "soulAid", pid, kind: "guard", target: null }]);
      out.push([2, { type: "soulAid", pid, kind: "draw", target: null }]);
      for (const e of S.enemies) if (e.alive) out.push([1, { type: "soulAid", pid, kind: "mark", target: e.id }]);
    }
    if (selectors.canRevive(S, pid).ok) out.push([4, { type: "revive", pid }]);
    { const cv = selectors.comboView(S, pid); if (cv && cv.ok) out.push([cv.on ? 0.4 : 3, { type: "combo", pid, on: !cv.on }]); }
    out.push([0.3, { type: "revealHand", pid, on: !p.revealed }]);
    out.push([1.2, { type: "endTurn", pid }]);
  }
  return out;
}
function pickW(list, r) {
  let tot = 0; for (const [w] of list) tot += w;
  let x = rngNext(r) * tot;
  for (const [w, c] of list) { x -= w; if (x < 0) return c; }
  return list[list.length - 1][1];
}
/** 把合法指令改坏（拒绝路径也要逐位一致、不改状态）。 */
function corrupt(cmd, r) {
  const k = Math.floor(rngNext(r) * 5);
  if (k === 0) return { ...cmd, extra: 1 };
  if (k === 1) return { ...cmd, pid: "p3" };
  if (k === 2 && cmd.uid) return { ...cmd, uid: "c9999" };
  if (k === 3 && cmd.type === "playCard") return { ...cmd, target: cmd.target ? null : "e1" };
  return { type: "nope", pid: cmd.pid };
}

/** 逐事件的增量自洽：载荷里的 delta / blocked / hpLoss 必须与呈现状态的旧值对得上（中途漏发事件会在这里暴露，而不只看指令结束时）。 */
function deltaCheck(shown, ev) {
  if (!shown) return null;
  const u = (ref) => (ref === "p1" || ref === "p2" ? shown.players[ref] : shown.enemies.find((e) => e.id === ref));
  if (ev.type === "status" && typeof ev.value === "number") {
    const x = u(ev.target); if (x && x[ev.key] + ev.delta !== ev.value) return `status ${ev.target}.${ev.key}: ${x[ev.key]} + ${ev.delta} ≠ ${ev.value}`;
  } else if (ev.type === "block") {
    const x = u(ev.target); if (x && x.block + ev.delta !== ev.value) return `block ${ev.target}: ${x.block} + ${ev.delta} ≠ ${ev.value}`;
  } else if (ev.type === "mark") {
    const x = u(ev.target); if (x && x.marks[ev.color] + ev.delta !== ev.value) return `mark ${ev.target}.${ev.color}: ${x.marks[ev.color]} + ${ev.delta} ≠ ${ev.value}`;
  } else if (ev.type === "damage") {
    const x = u(ev.target);
    if (x && (x.block - ev.blocked !== ev.block || x.hp - ev.hpLoss !== ev.hp)) return `damage ${ev.target}: 格挡 ${x.block}-${ev.blocked}→${ev.block}，生命 ${x.hp}-${ev.hpLoss}→${ev.hp}`;
  } else if (ev.type === "draw") {
    const p = shown.players[ev.pid];
    if (!ev.from) for (const c of ev.cards) if (!p.draw.some((d) => d.uid === c.uid)) return `draw ${ev.pid}: ${c.uid} 不在呈现状态的抽牌堆`;   // from = 伏星位（双生星位：伏星回到手牌）
  } else if (ev.type === "cardPlay") {
    if (!shown.players[ev.pid].hand.some((c) => c.uid === ev.uid)) return `cardPlay ${ev.uid} 不在呈现状态的手牌`;
  }
  return null;
}

/** 一整场随机对局：每条指令后检查回放一致（③④）、预览 = 结算、两版 incoming 一致；返回配置与指令日志。 */
function fuzzBattle(config, policySeed, maxCmds = 600) {
  const r = { s: policySeed >>> 0 };
  const { state: S, events: ev0 } = createBattle(config);
  const allEvents = [...ev0];
  let shown = null;
  let deltaErr = null;
  const step = (ev) => { if (!deltaErr) deltaErr = deltaCheck(shown, ev); shown = applyEvent(shown, ev); };
  for (const ev of ev0) step(ev);
  const log = [];
  let replayErr = null, previewErr = null, incErr = null, rejectErr = null, mid = null;
  const checkShown = (tag) => { if (replayErr) return; const d = displayDiff(shown, S); if (d.length) replayErr = `${tag}: ${d.slice(0, 3).join("；")}`; };
  checkShown("开局");
  for (let n = 0; n < maxCmds && S.phase === "player"; n++) {
    if (n === 40) mid = { at: log.length, json: serialize(S) };
    // 两版 incoming（显示类读 IntentView / 规则版读招式表）在空闲时必须一致
    for (const pid of PIDS) {
      const p = S.players[pid];
      if (!incErr && selectors.incoming(S, pid) !== (p.down ? 0 : incomingRule(S, p))) incErr = `${pid} ${selectors.incoming(S, pid)} ≠ ${incomingRule(S, p)}`;
    }
    const legal = legalCmds(S);
    let cmd = pickW(legal, r);
    if (rngNext(r) < 0.12) {
      const bad = corrupt(cmd, r);
      const sum0 = checksum(S);
      const res = apply(S, bad);
      log.push(bad);
      if (!rejectErr && (res.ok || res.events.length || checksum(S) !== sum0)) rejectErr = `坏指令被接受或改了状态：${J(bad)} → ${J(res)}`;
      if (!rejectErr && selectors.check(S, bad).reason !== res.reason) rejectErr = `check 与 apply 原因不一致：${J(bad)}`;
      continue;
    }
    const chk = selectors.check(S, cmd);
    if (!chk.ok) { rejectErr = rejectErr || `合法指令 check 不通过：${J(cmd)} ${chk.reason}`; break; }
    const pv = cmd.type === "playCard" || cmd.type === "setTrap" || cmd.type === "soulAid" ? selectors.preview(S, cmd) : null;
    const res = apply(S, cmd);
    log.push(cmd);
    if (!res.ok) { rejectErr = rejectErr || `合法指令被拒：${J(cmd)} ${res.reason}`; break; }
    if (pv && !previewErr) {
      const act = {};
      const get = (ref) => act[ref] || (act[ref] = { dmg: 0, blocked: 0, hpLoss: 0, lethal: false, blockGain: 0, det: 0, markGain: 0 });
      for (const ev of res.events) {
        if (ev.type === "damage") { const o = get(ev.target); o.dmg += ev.amount; o.blocked += ev.blocked; o.hpLoss += ev.hpLoss; }
        else if (ev.type === "death") get(ev.target).lethal = true;
        else if (ev.type === "down") get(ev.pid).lethal = true;
        else if (ev.type === "block" && ev.delta > 0) get(ev.target).blockGain += ev.delta;
        else if (ev.type === "detonate") get(ev.target).det += ev.layers;
        else if (ev.type === "mark" && ev.cause === "card" && ev.delta > 0) get(ev.target).markGain += ev.delta;
        else if (ev.type === "status" && ev.key === "lamps" && ev.delta < 0) get(ev.target);   // 千灯熄灯（第二幕首领岗）：预览为它建条目（douse），这里同样建，比较时只比 7 个结算字段
      }
      // v1.4.1：预览多了来源分解（parts / calc / blockParts …），这里只比 7 个结算字段；分解本身的恒等式另在 tools/fuzz_preview.mjs
      const base = {};
      for (const k of Object.keys(pv)) { const o = pv[k]; base[k] = { dmg: o.dmg, blocked: o.blocked, hpLoss: o.hpLoss, lethal: o.lethal, blockGain: o.blockGain, det: o.det, markGain: o.markGain }; }
      if (J(act) !== J(base)) previewErr = `${J(cmd)} 预览 ${J(base)} ≠ 结算 ${J(act)}`;
      for (const k of Object.keys(pv)) { const o = pv[k]; if (o.parts && o.parts.reduce((s, x) => s + x.v, 0) !== o.dmg) previewErr = `${J(cmd)} ${k} 分解求和 ≠ 伤害：${o.calc}`; }
    }
    for (const ev of res.events) { step(ev); allEvents.push(ev); }
    checkShown(J(cmd));
  }
  return { S, log, allEvents, replayErr, deltaErr, previewErr, incErr, rejectErr, mid };
}
function replay(config, log) {
  const { state: S, events } = createBattle(config);
  const all = [...events];
  for (const cmd of log) all.push(...apply(S, cmd).events);
  return { S, all };
}

/* ======================================================================
 * ①–④ 确定性与回放
 * ====================================================================== */
section("确定性：同 seed 同指令序列 / load(serialize) / applyEvent 回放");
{
  const encs = Object.keys(ENCOUNTERS);
  let battles = 0, cmds = 0, won = 0, lost = 0;
  // seed 42 的牌组里有带 up（升级等实例信息）的牌：抽 / 打 / 弃 / 盖伏星 / 翻开回弃牌堆的全程，呈现状态都不能丢掉 up（displayDiff 比对整份实例）
  const UP_DECK = STARTER_DECK.p1.map((id, i) => (i % 3 === 0 ? { id, up: 1 } : id));
  for (const enc of encs) for (const seed of [1, 7, 42]) {
    const big = seed === 7;
    const config = big
      ? { seed, enc, decks: { p1: BIG_DECK, p2: BIG_DECK }, cardDefs: TEST_CARDS }
      : seed === 42 ? { seed, enc, decks: { p1: UP_DECK, p2: UP_DECK } }
      : { seed, enc, decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 } };
    const f = fuzzBattle(config, seed * 977 + enc.charCodeAt(0));
    battles++; cmds += f.log.length; if (f.S.phase === "won") won++; if (f.S.phase === "lost") lost++;
    const tag = `${enc}/seed${seed}`;
    ok(!f.replayErr, `③④ 回放一致 ${tag}`, f.replayErr);
    ok(!f.deltaErr, `③ 逐事件增量自洽（中途不漏发）${tag}`, f.deltaErr);
    ok(!f.previewErr, `预览 = 结算 ${tag}`, f.previewErr);
    ok(!f.incErr, `incoming 显示版 = 规则版 ${tag}`, f.incErr);
    ok(!f.rejectErr, `拒绝不改状态、check 与 apply 同因 ${tag}`, f.rejectErr);
    const r2 = replay(config, f.log);
    ok(J(r2.all) === J(f.allEvents), `① 同指令序列事件流全等 ${tag}`);
    ok(checksum(r2.S) === checksum(f.S), `① 同指令序列 checksum 全等 ${tag}`);
    if (f.mid) {
      const S2 = load(f.mid.json);
      const evs = [];
      for (const cmd of f.log.slice(f.mid.at)) evs.push(...apply(S2, cmd).events);
      const tail = f.allEvents.slice(f.allEvents.length - evs.length);
      ok(checksum(S2) === checksum(f.S) && J(evs) === J(tail), `② 中途 load(serialize) 后接着跑结果不变 ${tag}`);
    }
  }
  console.log(`  随机对局 ${battles} 场、指令 ${cmds} 条（胜 ${won} / 负 ${lost}）`);
  const a = mk("H1", 5), b = mk("H1", 5), c = mk("H1", 6);
  ok(checksum(a.state) === checksum(b.state) && checksum(a.state) !== checksum(c.state), "同 seed 开局相同、不同 seed 不同");
  ok(J(a.events) === J(b.events), "开局事件流相同");
  ok(J(types(a.events).slice(0, 3)) === J(["battleStart", "phase", "turnStart"]), "开局序列 battleStart → phase → turnStart", types(a.events).slice(0, 5));
  ok(J(applyEvent(null, a.events[0])) === J(a.events[0].snapshot) && a.events[0].snapshot.turn === 0, "applyEvent(null, battleStart) = 快照（第 1 回合开始前）");
  ok(a.state.players.p1.hand.length === 5 && a.state.players.p2.hand.length === 5, "开场双方各抽 5");
  ok(pureJson(a.state) && serialize(load(serialize(a.state))) === serialize(a.state), "状态纯 JSON（无函数 / undefined / 非有限数，load 往返不变）");
  ok(typeof VERSION === "string" && VERSION.startsWith("core"), "VERSION 可用于局域网 hello", VERSION);
  // 同一份状态 clone 后预览不推进真随机流
  const s0 = a.state.rng.s;
  const p1 = a.state.players.p1;
  const u = p1.hand.find((x) => !defOf(a.state, x.id).trap && defOf(a.state, x.id).target !== "enemy");
  if (u) selectors.preview(a.state, { type: "playCard", pid: "p1", uid: u.uid, target: null });
  ok(a.state.rng.s === s0, "preview 不推进真状态的随机流");
  // 实例信息（up）随牌走：开局带 up 的牌在抽牌堆 / 手牌里都还在
  const U = createBattle({ seed: 3, enc: "E1", decks: { p1: [{ id: "strike", up: 2 }, ...STARTER_DECK.p1.slice(1)], p2: STARTER_DECK.p2 } });
  const upInst = [...U.state.players.p1.hand, ...U.state.players.p1.draw].find((c) => c.uid === "c1");
  ok(upInst && upInst.up === 2 && upInst.id === "strike", "牌组项 {id, up}：实例带 up", upInst);
  const dr = U.events.find((e) => e.type === "draw" && e.pid === "p1");
  const inHand = U.state.players.p1.hand.some((c) => c.uid === "c1");
  ok(!inHand || dr.cards.some((c) => c.uid === "c1" && c.up === 2), "draw 载荷带 up", dr.cards);
}

/* ======================================================================
 * 星痕对拍
 * ====================================================================== */
section("星痕对拍：刻印 / 引爆 / 回响 / 上限 / 每回合引爆次数 / 衰减");
{
  const { state: S } = mk("E1", 1);
  const e1 = S.enemies[0], e2 = S.enemies[1];
  force(S, "e1", "drift"); force(S, "e2", "drift");
  const [m1] = giveHand(S, "p1", ["starMark"]);
  let r = apply(S, { type: "playCard", pid: "p1", uid: m1, target: "e1" });
  const mk1 = r.events.find((e) => e.type === "mark");
  ok(e1.marks.p1 === 2 && mk1 && mk1.cause === "card" && mk1.by === "p1" && mk1.value === 2, "星落斩：伤害后刻 2 层自己颜色", mk1);
  ok(types(r.events).indexOf("damage") < types(r.events).indexOf("mark"), "刻印在伤害之后");
  const hp0 = e1.hp;
  const [d2] = giveHand(S, "p2", ["pinShot"]);
  r = apply(S, { type: "playCard", pid: "p2", uid: d2, target: "e1" });
  const t = types(r.events);
  ok(J(t.slice(0, 5)) === J(["cardPlay", "detonate", "mark", "mark", "damage"]) && t.includes("cardMove") && !t.includes("energy"),
    "引爆序列 cardPlay → detonate → mark(consume) → mark(echo) → damage（0 费不发 energy）", t);
  const det = r.events.find((e) => e.type === "detonate");
  const [cons, echo] = r.events.filter((e) => e.type === "mark");
  ok(det.layers === 2 && det.bonus === 6 && det.color === "p1" && det.by === "p2", "引爆加成 = 层数 × 3", det);
  ok(cons.cause === "consume" && cons.value === 0 && echo.cause === "echo" && echo.color === "p2" && echo.value === 1, "consume 清零搭档色、echo 留 1 层引爆者颜色", [cons, echo]);
  ok(hp0 - e1.hp === 9, "定位射击 3 + 引爆 6 并入第一段 = 9", hp0 - e1.hp);
  const [d1] = giveHand(S, "p1", ["pinShot"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: d1, target: "e1" });
  ok(r.events.some((e) => e.type === "detonate" && e.layers === 1 && e.color === "p2") && e1.marks.p1 === 1 && e1.marks.p2 === 0, "对拍：p1 引爆 p2 的回响，又留下 p1 的回响", e1.marks);
  ok(e1.detCount === 2, "每次引爆计次", e1.detCount);
  // v1.8 独奏引爆：只有自己的星痕时按一半层数兑现（向上取整），不消耗、不留回响、不计次
  e2.marks.p1 = 3;
  const dc0 = e2.detCount || 0;
  const [d1b] = giveHand(S, "p1", ["pinShot"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: d1b, target: "e2" });
  { const sd = r.events.find((e) => e.type === "detonate");
    ok(sd && sd.self && sd.color === "p1" && sd.layers === Math.ceil(3 * RULES.selfDet.pct / 100) && e2.marks.p1 === 3 && (e2.detCount || 0) === dc0, "独奏引爆：自己的 3 层按一半兑现 2 层，不清零、无回响、不计次", { sd, m: e2.marks, dc: e2.detCount }); }
  // 本回合已被引爆 4 次：不算引爆
  e1.marks.p1 = 4; e1.detCount = RULES.detPerTurn;
  const hpA = e1.hp;
  const [d2b] = giveHand(S, "p2", ["pinShot"]);
  r = apply(S, { type: "playCard", pid: "p2", uid: d2b, target: "e1" });
  ok(!r.events.some((e) => e.type === "detonate") && e1.marks.p1 === 4 && hpA - e1.hp === 3 && e1.detCount === 4, "每目标每回合最多引爆 4 次：第 5 次只打基础伤害");
  // 上限 6
  e1.marks.p1 = 5;
  const [m1b] = giveHand(S, "p1", ["starMark"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: m1b, target: "e1" });
  ok(e1.marks.p1 === 6 && r.events.find((e) => e.type === "mark").delta === 1, "每色上限 6 层", e1.marks);
  // 衰减：两人都准备、敌人出手前每色减半（向下取整，卡池 P1）；新回合引爆次数清零
  e2.marks.p2 = 1;
  const evs = endBoth(S);
  ok(e1.marks.p1 === 3 && e2.marks.p1 === 1 && e2.marks.p2 === 0, "敌方回合星痕减半：6→3、3→1、1→0", [e1.marks, e2.marks]);
  ok(evs.filter((e) => e.type === "mark").every((e) => e.cause === "decay" && e.delta < 0), "衰减只发 decay、0 层变化不发");
  const tv = types(evs), lastDecay = tv.lastIndexOf("mark"), firstAct = tv.indexOf("enemyAct");
  ok(lastDecay > tv.indexOf("phase") && lastDecay < firstAct, "衰减在 phase{enemy} 之后、第一个敌人出手之前", tv.slice(0, firstAct + 1));
  ok(e1.detCount === 0, "新回合引爆次数清零");
  // 预览汇总引爆层数与刻印层数（界面的"引爆 N 层 / 星痕 +N"只读它们）
  {
    const { state: P } = mk("E1", 1);
    force(P, "e1", "drift"); force(P, "e2", "drift");
    P.enemies[0].marks.p1 = 4; P.enemies[0].marks.p2 = 5;
    const [pd] = giveHand(P, "p2", ["pinShot"]), [pm] = giveHand(P, "p2", ["starMark"]);
    let pv = selectors.preview(P, { type: "playCard", pid: "p2", uid: pd, target: "e1" });
    ok(pv.e1 && pv.e1.det === 4 && pv.e1.markGain === 0, "preview：引爆 4 层（搭档色），无刻印", pv.e1);
    pv = selectors.preview(P, { type: "playCard", pid: "p2", uid: pm, target: "e1" });
    ok(pv.e1 && pv.e1.det === 0 && pv.e1.markGain === 1, "preview：刻印到上限 6 只算 +1", pv.e1);
    P.enemies[0].detCount = RULES.detPerTurn;
    pv = selectors.preview(P, { type: "playCard", pid: "p2", uid: pd, target: "e1" });
    ok(pv.e1 && pv.e1.det === 0 && pv.e1.dmg === 3, "preview：本回合已被引爆满 4 次 → det 0、只打基础伤害", pv.e1);
  }
  // 引爆致死：死者星痕全为 0；回响事件带 lethal
  {
    const { state: K } = mk("E1", 1);
    force(K, "e1", "drift"); force(K, "e2", "drift");
    const e = K.enemies[0];
    e.marks.p1 = 6; e.hp = 5; e.block = 0;
    const [kd] = giveHand(K, "p2", ["pinShot"]);
    const r = apply(K, { type: "playCard", pid: "p2", uid: kd, target: "e1" });
    const echo = r.events.find((x) => x.type === "mark" && x.cause === "echo");
    ok(!e.alive && e.marks.p1 === 0 && e.marks.p2 === 0, "致死引爆后死者 marks 全为 0（不留幽灵星痕）", e.marks);
    ok(echo && echo.lethal === true, "致死引爆的回响事件带 lethal（视图不放回响飞行）", echo);
    const sh = applyEvent(null, createBattle({ seed: 1, enc: "E1", decks: STARTER_DECK }).events[0]);
    sh.enemies[0].marks.p1 = 3;
    applyEvent(sh, { type: "death", target: "e1" });
    ok(sh.enemies[0].marks.p1 === 0, "applyEvent(death) 同样清零星痕");
    const { state: K2 } = mk("E1", 1);
    force(K2, "e1", "drift"); force(K2, "e2", "drift");
    K2.enemies[0].marks.p1 = 2;
    const [kd2] = giveHand(K2, "p2", ["pinShot"]);
    const r2 = apply(K2, { type: "playCard", pid: "p2", uid: kd2, target: "e1" });
    ok(!("lethal" in r2.events.find((x) => x.type === "mark" && x.cause === "echo")), "没打死时回响事件不带 lethal");
  }
  // 不配合对照组
  const { state: N } = mk("E1", 1, { rules: { noCoop: true } });
  N.enemies[0].marks.p1 = 3;
  const [nm] = giveHand(N, "p1", ["starMark"]), [nd] = giveHand(N, "p2", ["pinShot"]);
  apply(N, { type: "playCard", pid: "p1", uid: nm, target: "e1" });
  r = apply(N, { type: "playCard", pid: "p2", uid: nd, target: "e1" });
  ok(N.enemies[0].marks.p1 === 3 && !r.events.some((e) => e.type === "detonate"), "noCoop：不刻印、不引爆");
}

/* ======================================================================
 * 伏星
 * ====================================================================== */
section("伏星：盖放 / 被攻击时触发 / 一次攻击只翻一张 / 兜底 / 持有者倒下离场");
{
  const { state: S } = mk("E1", 1);
  force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
  const p1 = S.players.p1, p2 = S.players.p2;
  p1.block = 0; p2.block = 0;
  const [g2] = giveHand(S, "p2", ["guardStar"]);
  const e2before = p2.energy;
  let r = apply(S, { type: "setTrap", pid: "p2", uid: g2, owner: "p1" });
  ok(r.ok && J(types(r.events)) === J(["cardPlay", "energy", "trapSet", "cardMove"]), "盖伏星序列 cardPlay → energy → trapSet → cardMove{to:trap}", types(r.events));
  ok(r.events[0].slot === 0 && r.events[0].target === "p1" && p2.energy === e2before - 1, "费用由盖牌人付，cardPlay 带 slot");
  ok(J(p1.traps[0]) === J({ uid: g2, id: "guardStar", by: "p2", age: 0 }), "伏星位记录盖牌人与 age", p1.traps[0]);
  ok(r.events[3].to === "trap" && r.events[3].pid === "p2", "cardMove 的 pid = 盖牌人");
  const [g1] = giveHand(S, "p1", ["starCharm"]);   // v1.9：护星改成"下回合开局兑现"，兜底生命周期改用没有开局兑现的衍生伏星「星辉护符」（兜底 4）
  apply(S, { type: "setTrap", pid: "p1", uid: g1, owner: "p1" });
  const [g2b] = giveHand(S, "p2", ["guardStar"]);
  ok(apply(S, { type: "setTrap", pid: "p2", uid: g2b, owner: "p1" }).reason === "trapFull", "两个位满了：trapFull");
  const [s2] = giveHand(S, "p2", ["strike"]);
  ok(apply(S, { type: "setTrap", pid: "p2", uid: s2, owner: "p2" }).reason === "wrongKind", "非伏星牌 setTrap：wrongKind");
  ok(apply(S, { type: "playCard", pid: "p2", uid: g2b, target: null }).reason === "wrongKind", "伏星牌 playCard：wrongKind");
  ok(J(selectors.cardTargets(S, "p2", g2b)) === J({ kind: "trapOwner", refs: ["p2"], slots: { p2: 0 } }), "cardTargets：伏星只列存活且有空位的角色，slots = 将占的伏星位", selectors.cardTargets(S, "p2", g2b));
  ok(J(selectors.trapView(S, "p1#t0")) === J({ id: "guardStar", by: "p2", age: 0, left: 1, when: "attacked", dawn: selectors.trapView(S, "p1#t0").dawn, dawnShort: selectors.trapView(S, "p1#t0").dawnShort, both: false, fired: false }) && /抽/.test(selectors.trapView(S, "p1#t0").dawn) && selectors.trapView(S, "p2#t1") === null, "trapView：剩余可触发的敌方回合数 + 开局兑现预告（v1.9 dawn / both / fired）", selectors.trapView(S, "p1#t0"));
  const hp0 = p1.hp;
  const evs = endBoth(S);
  const i = types(evs).indexOf("trapFlip");
  ok(i > 0 && J(types(evs).slice(i, i + 5)) === J(["trapFlip", "block", "trapClear", "cardMove", "damage"]), "被攻击时：trapFlip → block → trapClear → cardMove → damage", types(evs).slice(i, i + 5));
  const flip = evs[i], blk = evs[i + 1], mv = evs[i + 3], dmg = evs[i + 4];
  ok(flip.slot === 0 && flip.by === "p2" && flip.cause === "trigger" && flip.src === "e1", "同龄先翻 slot 小的；src = 触发它的敌人", flip);
  ok(blk.target === "p1" && blk.delta === 8 && blk.cause === "trap", "格挡给伏星位所在的角色，在第一段伤害前到账", blk);
  ok(mv.from === "p1#t0" && mv.pid === "p2" && mv.to === "discard" && p2.discard.some((c) => c.uid === g2), "翻开后进盖牌人的弃牌堆", mv);
  ok(dmg.blocked === 8 && hp0 - p1.hp === ENEMIES.jelly.moves.zap.dmg - 8, `${ENEMIES.jelly.moves.zap.dmg} 伤害被 8 格挡挡住，掉 ${ENEMIES.jelly.moves.zap.dmg - 8}`, dmg);
  ok(evs.filter((e) => e.type === "trapFlip").length === 1 && p1.traps[1] && p1.traps[1].age === 1, "一次攻击只翻一张；没翻的 age + 1", p1.traps);
  ok(selectors.trapView(S, "p1#t1").left === RULES.trapKeep, "trapView：过了一个敌方回合，剩余 −1", selectors.trapView(S, "p1#t1"));
  // 第 2 个敌方回合不被攻击 → age 2；第 3 回合开始（清格挡之后）兜底翻开
  force(S, "e1", "drift"); force(S, "e2", "drift");
  const evs2 = endBoth(S);
  const ages = evs2.filter((e) => e.type === "trapAge");
  ok(ages.length === 1 && ages[0].slot === 1 && ages[0].age === 2 && ages[0].owner === "p1", "没触发的伏星保留：age 1 → 2", ages);
  const ts2 = types(evs2).indexOf("turnStart"), fi2 = types(evs2).indexOf("trapFlip");
  ok(fi2 > ts2 && evs2[fi2].cause === "fallback" && evs2[fi2].slot === 1 && S.turn === 3, "第 N 回合盖下，第 N+2 回合开始兜底翻开", types(evs2).slice(ts2));
  ok(!p1.traps[1] && p1.block === 4 && evs2[fi2 + 1].type === "block" && evs2[fi2 + 1].delta === 4 && evs2[fi2 + 2].type === "trapClear" && !p1.discard.some((c) => c.uid === g1),
    "兜底 4 格挡（清格挡之后到账）；衍生伏星翻开后直接消失、不进弃牌堆", types(evs2).slice(fi2, fi2 + 5));
  // 持有者倒下：身前伏星离场，不兑现
  const { state: T } = mk("E1", 1);
  force(T, "e1", "zap", "p1"); force(T, "e2", "zap", "p1");
  const q1 = T.players.p1;
  q1.hp = 1; q1.block = 0;
  const [a] = giveHand(T, "p2", ["guardStar"]), [b] = giveHand(T, "p1", ["guardStar"]);
  apply(T, { type: "setTrap", pid: "p2", uid: a, owner: "p1" });
  apply(T, { type: "setTrap", pid: "p1", uid: b, owner: "p1" });
  const ev2 = endBoth(T);
  const tt = types(ev2);
  const di = tt.indexOf("down");
  ok(di > 0 && q1.down && q1.hp === 0, "一张伏星挡不住 → 倒下", tt);
  ok(tt.filter((x) => x === "trapFlip").length === 1 && ev2[di + 1].type === "trapClear" && ev2[di + 1].slot === 1 && ev2[di + 2].type === "cardMove" && ev2[di + 2].from === "p1#t1",
    "持有者倒下：剩下的伏星 trapClear 离场（不翻开、不兜底）", tt.slice(di, di + 4));
  ok(q1.traps.every((x) => !x) && q1.discard.some((c) => c.uid === b), "离场的牌回盖牌人弃牌堆");
  ok(apply(T, { type: "setTrap", pid: "p2", uid: giveHand(T, "p2", ["guardStar"])[0], owner: "p1" }).reason === "target", "不能盖给星魂：target");
}

/* ======================================================================
 * 点名
 * ====================================================================== */
section("点名：公平分配 / 倒下改指向 ×0.7 / 凝视：？ / 横扫");
{
  const { state: S } = mk("E1", 1);
  const [i1, i2] = S.enemies.map((e) => e.intent);
  ok(i1.target === "p1" && i2.target === "p2", "两只水母的单体放电分给两人（平局按序号轮换，第二只避开已被点的人）", [i1, i2]);
  ok(i1.dmg === ENEMIES.jelly.moves.zap.dmg && i1.kind === "attack" && i1.hits === 1, "意图显示最终数值", i1);
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { state: E } = mk("E2", seed);
    const tg = E.enemies.map((e) => e.intent.target);
    ok(new Set(tg).size === 2, `孢子菇群不会三只全点同一人 seed${seed}`, tg);
  }
  // 倒下 → 指向他的单体意图改指向存活者、×0.7，并补发 intent
  const { state: T } = mk("E1", 1);
  force(T, "e1", "zap", "p1"); force(T, "e2", "zap", "p1");
  T.players.p1.hp = 3; T.players.p1.block = 0;
  const evs = endBoth(T);
  const di = types(evs).indexOf("down");
  const after = evs.slice(di, types(evs).indexOf("enemyActEnd", di));
  const ie = after.find((e) => e.type === "intent" && e.eid === "e2");
  const zap07 = Math.floor(ENEMIES.jelly.moves.zap.dmg * 0.7);
  ok(ie && ie.intent.target === "p2" && ie.intent.dmg === zap07, "倒下后补发 intent：改指向存活者、×0.7", ie);
  const hit2 = evs.filter((e) => e.type === "damage" && e.src === "e2");
  ok(hit2.length === 1 && hit2[0].target === "p2" && hit2[0].amount === zap07, `第二只按改后的意图打存活者 ${zap07}`, hit2);
  ok(evs.filter((e) => e.type === "intent" && e.intent === null).length === 2, "每个敌人出手完意图置空");
  // 凝视：？（晶背甲兽冲撞）
  let found = false;
  for (let seed = 1; seed < 40 && !found; seed++) {
    const { state: H } = mk("H1", seed);
    const cr = H.enemies[0];
    if (cr.intent.move !== "ram") continue;
    found = true;
    ok(cr.intent.target === "?" && J(cr.intent.cands) === J(["p1", "p2"]), "凝视：？ 两人都活着时显示 ?（含候选）", cr.intent);
    ok(selectors.incoming(H, "p1") >= cr.intent.dmg && selectors.incoming(H, "p2") >= cr.intent.dmg, "？ 两边都算进预计受伤");
    const s0 = H.rng.s;
    const ev = endBoth(H);
    const rv = ev.find((e) => e.type === "targetReveal");
    ok(rv && rv.eid === cr.id && PIDS.includes(rv.target), "出手时 targetReveal 揭晓", rv);
    const ai = types(ev).indexOf("enemyAct"), ri = types(ev).indexOf("targetReveal");
    ok(ri === ai + 1, "targetReveal 紧跟 enemyAct");
    ok(ev.some((e) => e.type === "damage" && e.src === cr.id && e.target === rv.target), "冲撞打揭晓的那位");
    ok(H.rng.s !== s0, "揭晓消耗随机数");
  }
  ok(found, "找到冲撞开局的种子");
  {
    const { state: H } = mk("H1", 1);
    force(H, "e1", "ram"); force(H, "e2", "bump", "p2"); force(H, "e3", "bump", "p2");
    H.players.p2.down = true; H.players.p2.hp = 0; touch(H);
    ok(H.enemies[0].intent.target === "p1" && !H.enemies[0].intent.cands, "只剩一人时 ？ 直接显示为他", H.enemies[0].intent);
    const ev = endBoth(H);
    ok(ev.some((e) => e.type === "targetReveal" && e.target === "p1"), "只剩一人也照常揭晓（照模拟掷随机数）");
  }
  // 横扫
  const { state: W } = mk("E1", 1);
  force(W, "e1", "surge"); force(W, "e2", "drift");
  ok(W.enemies[0].intent.target === "both", "横扫显示 both");
  const ev = endBoth(W);
  ok(J(ev.filter((e) => e.type === "damage" && e.src === "e1").map((e) => e.target)) === J(["p1", "p2"]), "横扫打两人");
}

/* ======================================================================
 * 星魂与唤醒
 * ====================================================================== */
section("星魂：倒下 / 星魂之助 / 唤醒 / 准备 / 失败");
{
  const { state: S } = mk("E1", 1);
  force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
  const p1 = S.players.p1, p2 = S.players.p2;
  p1.hp = 2; p1.block = 0;
  p1.energy = 3;   // 留着能量准备（倒下要清零：星魂当回合坐着不动）
  p1.weakNext = 1; p1.clog = 1;
  const dv = endBoth(S);
  ok(p1.down && p1.hp === 0 && p1.hand.length === 0, "倒下进入星魂：hp 0、没有手牌（星魂不抽牌）");
  ok(p1.energy === 0, "倒下后能量清零（新回合也不回能量：星魂不行动）", p1.energy);
  ok(p1.weak === 1 && p1.weakNext === 0 && p1.clog === 0, "星魂也在下个己方回合消耗延迟虚弱与少抽");
  {
    const di0 = dv.findIndex((e) => e.type === "down");
    const sh = clone(S); sh.players.p1.down = false; sh.players.p1.energy = 2;
    applyEvent(sh, dv[di0]);
    ok(sh.players.p1.energy === 0, "applyEvent(down) 同样清零能量");
  }
  const atk = () => S.enemies.filter((e) => e.intent && e.intent.dmg != null);
  const base = (e) => ENEMIES[e.key].moves[e.intent.move].dmg;
  ok(atk().length > 0 && atk().every((e) => e.intent.dmg === Math.floor(base(e) * 0.7)), "有人倒下：新回合意图 ×0.7", S.enemies.map((e) => e.intent));
  const [st] = giveHand(S, "p1", ["strike"]);
  ok(apply(S, { type: "playCard", pid: "p1", uid: st, target: "e1" }).reason === "down", "星魂不能出牌：down");
  p1.hand = [];
  ok(J(selectors.soulOptions(S, "p1").map((o) => o.kind)) === J(["guard", "draw", "mark"]) && selectors.soulOptions(S, "p2").length === 0, "星魂之助三选一只给星魂本人");
  ok(apply(S, { type: "soulAid", pid: "p2", kind: "guard", target: null }).reason === "notSoul", "存活者用星魂之助：notSoul");
  const b0 = p2.block;
  let r = apply(S, { type: "soulAid", pid: "p1", kind: "guard", target: null });
  ok(r.ok && J(types(r.events).slice(0, 2)) === J(["soulAid", "block"]) && p2.block === b0 + 3 && r.events[1].cause === "soul", "护佑：搭档 +3 格挡", r.events);
  ok(apply(S, { type: "soulAid", pid: "p1", kind: "draw", target: null }).reason === "used", "星魂之助每回合一次：used");
  ok(apply(S, { type: "revive", pid: "p1" }).reason === "down", "星魂不能唤醒别人：down");
  // 星魂也要准备：只有存活者准备不会开始敌方回合
  r = apply(S, { type: "endTurn", pid: "p2" });
  ok(S.phase === "player" && !r.events.some((e) => e.type === "phase"), "星魂没准备，敌方回合不开始");
  ok(apply(S, { type: "revive", pid: "p2" }).reason === "ready", "已准备时唤醒：ready（先取消准备）");
  apply(S, { type: "unready", pid: "p2" });
  const en = p2.energy;
  r = apply(S, { type: "revive", pid: "p2" });
  const rt = types(r.events);
  ok(r.ok && rt[0] === "energy" && rt[1] === "revive" && p2.energy === en - 2, "唤醒：energy(付费者) → revive", rt);
  ok(!p1.down && p1.hp === Math.round(75 * 0.2) && p1.hand.length === 0, "唤醒回 20% 最大生命（15），当回合没有手牌", p1.hp);
  ok(p1.energy === 0, "被唤醒者当回合能量为 0（坐着不动）", p1.energy);
  ok(r.events.some((e) => e.type === "intent") && atk().every((e) => e.intent.dmg === base(e)), "唤醒后撤掉 ×0.7（补发 intent）", r.events.filter((e) => e.type === "intent"));
  ok(apply(S, { type: "revive", pid: "p2" }).reason === "noSoul", "搭档不在星魂状态：noSoul");
  ok(!selectors.canRevive(S, "p2").ok, "canRevive 同步");
  // 每场一次
  p1.down = true; p1.hp = 0; touch(S);
  ok(apply(S, { type: "revive", pid: "p2" }).reason === "used", "唤醒每场一次：used");
  // 星印：刻星魂自己的颜色，存活的搭档能引爆
  const { state: M } = mk("E1", 2);
  force(M, "e1", "drift"); force(M, "e2", "drift");
  M.players.p1.down = true; M.players.p1.hp = 0; M.players.p1.hand = []; touch(M);
  ok(apply(M, { type: "soulAid", pid: "p1", kind: "mark", target: null }).reason === "target", "星印要指定敌人：target");
  r = apply(M, { type: "soulAid", pid: "p1", kind: "mark", target: "e1" });
  ok(r.ok && M.enemies[0].marks.p1 === 1 && r.events.find((e) => e.type === "mark").cause === "soul", "星印：刻 1 层星魂自己的颜色");
  const [pd] = giveHand(M, "p2", ["pinShot"]);
  r = apply(M, { type: "playCard", pid: "p2", uid: pd, target: "e1" });
  ok(r.events.some((e) => e.type === "detonate" && e.color === "p1"), "存活的搭档照常引爆星魂的星痕");
  // 星引：搭档抽 1
  const { state: D } = mk("E1", 3);
  D.players.p1.down = true; D.players.p1.hp = 0; D.players.p1.hand = []; touch(D);
  const h0 = D.players.p2.hand.length;
  r = apply(D, { type: "soulAid", pid: "p1", kind: "draw", target: "p2" });
  ok(r.ok && D.players.p2.hand.length === h0 + 1 && r.events[1].type === "draw", "星引：搭档抽 1");
  // 两人都倒下 = 失败（敌方回合末判定），之后拒绝一切指令
  const { state: F } = mk("E1", 1);
  force(F, "e1", "surge"); force(F, "e2", "drift");
  F.players.p1.hp = 1; F.players.p2.hp = 1; F.players.p1.block = 0; F.players.p2.block = 0;
  const fe = endBoth(F);
  ok(F.phase === "lost" && fe[fe.length - 1].type === "defeat", "两人都倒下 = 失败，序列以 defeat 结束", types(fe).slice(-3));
  ok(apply(F, { type: "endTurn", pid: "p1" }).reason === "phase", "结束后拒绝指令：phase");
}

/* ======================================================================
 * 胜利、手牌上限、校验顺序、其它
 * ====================================================================== */
section("胜利判定 / 手牌上限 / 校验顺序 / 选择器");
{
  // 致死那张牌的剩余效果照常结算后才判胜
  const { state: S } = mk("E1", 1, { decks: { p1: ["tDraw", "strike", "strike", "strike", "strike", "strike"], p2: STARTER_DECK.p2 }, cardDefs: { tKill: { name: "测·收尾", cost: 0, dmg: 99, aoe: true, draw: 1 }, tDraw: TEST_CARDS.tDraw } });
  const [k] = giveHand(S, "p1", ["tKill"]);
  const r = apply(S, { type: "playCard", pid: "p1", uid: k, target: null });
  const t = types(r.events);
  ok(S.phase === "won" && t[t.length - 1] === "victory" && t.indexOf("draw") < t.indexOf("victory") && t.lastIndexOf("cardMove") < t.indexOf("victory"), "致死牌的抽牌照常结算，cardMove 之后才 victory", t);
  ok(apply(S, { type: "endTurn", pid: "p2" }).reason === "phase", "判胜后不再接受指令");
  // 手牌上限 10：停止抽牌，不洗牌
  const { state: H } = mk("E1", 1, { cardDefs: { tDraw3: { name: "测·抽三", cost: 0, draw: 3 } } });
  const p = H.players.p1;
  giveHand(H, "p1", ["strike", "strike", "strike", "strike"]);
  const [d3] = giveHand(H, "p1", ["tDraw3"]);   // 手牌 10 张
  p.discard = p.draw.splice(0, p.draw.length - 1);   // 抽牌堆只剩 1 张：抽 1 张后手牌满、抽牌堆空，弃牌堆不能洗回
  const s0 = H.rng.s;
  const r2 = apply(H, { type: "playCard", pid: "p1", uid: d3, target: null });
  ok(p.hand.length === 10 && !r2.events.some((e) => e.type === "shuffle") && H.rng.s === s0 && p.draw.length === 0 && p.discard.length > 0, "手牌满 10 张停止抽牌：不洗牌、不耗随机数", { hand: p.hand.length, draw: p.draw.length });
  // 校验顺序
  const { state: V } = mk("E1", 1);
  const v1 = V.players.p1;
  const strike = v1.hand.find((c) => c.id === "strike") || { uid: giveHand(V, "p1", ["strike"])[0] };
  ok(apply(V, { type: "playCard", pid: "p1", uid: strike.uid, target: "e1", extra: 1 }).reason === "badCmd", "多余字段：badCmd");
  ok(apply(V, { type: "playCard", pid: "p3", uid: strike.uid, target: "e1" }).reason === "badCmd", "未知玩家：badCmd");
  ok(apply(V, { type: "playCard", pid: "p1", uid: strike.uid, target: null }).reason === "target", "需要目标却给 null：target");
  const [df] = giveHand(V, "p1", ["defend"]);
  ok(apply(V, { type: "playCard", pid: "p1", uid: df, target: "e1" }).reason === "target", "不需要目标却给了：target");
  apply(V, { type: "endTurn", pid: "p1" });
  ok(apply(V, { type: "playCard", pid: "p1", uid: "c9999", target: "e1" }).reason === "ready", "ready 先于 notInHand");
  ok(apply(V, { type: "endTurn", pid: "p1" }).reason === "badCmd", "重复准备：badCmd");
  apply(V, { type: "unready", pid: "p1" });
  ok(apply(V, { type: "unready", pid: "p1" }).reason === "badCmd", "没准备却取消：badCmd");
  v1.energy = 0;
  ok(apply(V, { type: "playCard", pid: "p1", uid: strike.uid, target: "e99" }).reason === "energy", "energy 先于 target");
  ok(selectors.canPlay(V, "p1", strike.uid).reason === "energy", "canPlay 原因 = apply 原因");
  const sum = checksum(V);
  apply(V, { type: "playCard", pid: "p1", uid: strike.uid, target: "e1" });
  ok(checksum(V) === sum, "拒绝时状态不变");
  // 亮牌：每回合开始自动收起
  ok(apply(V, { type: "revealHand", pid: "p2", on: true }).events[0].type === "reveal" && V.players.p2.revealed, "亮牌");
  ok(apply(V, { type: "revealHand", pid: "p2", on: true }).events.length === 0, "重复亮牌：不发事件");
  endBoth(V);
  ok(!V.players.p2.revealed, "己方回合开始自动收起亮牌");
  // 选择器
  const cv = selectors.cardView(V, "p1", "pinShot");
  ok(cv && cv.type === "attack" && cv.rarity === "common" && cv.starter && /<b>3<\/b>/.test(cv.text) && J(cv.kw) === J(["det", "echo"]), "cardView：文案从效果字段生成", cv);
  V.players.p1.str = 2;
  ok(/class="up">8</.test(selectors.cardView(V, "p1", "strike").text), "cardView：力量修正后的数字加 class up");
  V.players.p1.str = 0; V.players.p1.weak = 1;
  ok(/class="down">4</.test(selectors.cardView(V, "p1", "strike").text), "cardView：虚弱修正后的数字加 class down", selectors.cardView(V, "p1", "strike").text);
  V.players.p1.str = 2;
  ok(selectors.cardView(V, "p1", "guardStar").type === "trap" && /下回合开局：.*<b>4<\/b>/.test(selectors.cardView(V, "p1", "guardStar").text), "cardView：伏星写明下回合开局兑现（v1.9）", selectors.cardView(V, "p1", "guardStar").text);
  ok(/兜底：.*<b>4<\/b>/.test(selectors.cardView(V, "p1", "starCharm").text), "cardView：没有开局兑现的伏星仍写兜底", selectors.cardView(V, "p1", "starCharm").text);
  // 卡面只写短句：说明区 144 × 86px、15px 字、长文案行距 1.22 → 4 行（每行约 9.6 个汉字宽）；按"汉字 1、半角 0.55"估宽，≤ TEXT_MAX（34）才稳放得下（v1.4.1 由 26 放宽，归属和量词不许省）。
  // 规则解释（保留几回合、只认搭档色、回响）交给关键词浮窗；真正的排版还要跑 battle_smoke 的溢出体检（UI设计/坑.md T2）
  for (const id of Object.keys(CARDS)) {
    const t = selectors.cardView(V, "p1", id).text.replace(/<[^>]+>/g, "");
    let u = 0; for (const ch of t) u += ch.charCodeAt(0) > 255 ? 1 : 0.55;
    ok(u <= TEXT_MAX, `cardView：${id} 卡面估宽 ${u.toFixed(1)} ≤ ${TEXT_MAX} 个汉字宽`, t);
  }
  ok(!selectors.cardView(V, "p1", "guardStar").duo, "护星不挂双人徽记（卡池 P6）");
  ok(KEYWORDS.clog.name === "少抽", "clog 显示名 = 少抽（卡池 P7，不与回响混）");
  ok(selectors.cardView(V, "p1", "pinShot").fx === "shot" && selectors.cardView(V, "p1", "defend").fx === "cast" && selectors.cardView(V, "p1", "strike").fx === "slash", "cardView.fx：演出类型");
  // 被动（常驻显示）
  {
    const { state: PS } = mk("H1", 1);
    const sp = PS.enemies.find((e) => e.key === "spore");
    const pl = selectors.passives(PS, sp.id);
    ok(pl.length === 1 && pl[0].key === "sporeBurst" && pl[0].name === KEYWORDS.sporeBurst.name, "passives：孢子菇 → 孢爆", pl);
    ok(J(selectors.passives(PS, "p1")) === "[]", "passives：玩家没有被动");
  }
  const sl = selectors.statusList(V, "p1");
  ok(sl.some((x) => x.key === "str" && x.kind === "buff" && x.label === "力量") && sl.some((x) => x.key === "weak" && x.kind === "debuff"), "statusList", sl);
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  const kw = selectors.keyword("noSuchKey");
  console.warn = warn;
  ok(kw.name !== "noSuchKey" && warned === 1, "keyword 缺词：通用词 + 警告，不把键名给玩家");
  for (const c of Object.values(CARDS)) for (const k of c.kw) ok(!!KEYWORDS[k], `卡牌关键词有说明 ${c.id}.${k}`);
  ok(Object.values(CARDS).every((c) => RARITY[c.rarity]), "卡牌品级只用 RARITY 的键");
  for (const d of Object.values(ENEMIES)) {
    for (const k of d.passives) ok(!!KEYWORDS[k], `敌人被动有说明 ${d.key}.${k}`);
    for (const [mid, m] of Object.entries(d.moves)) for (const k of m.extra || []) ok(!!KEYWORDS[k], `意图附带效果有说明 ${d.key}.${mid}.${k}`);
  }
  for (const k of ["str", "weak", "weakNext", "vuln", "clog", "plating", "lock"]) ok(!!KEYWORDS[k], `状态键有说明 ${k}`);
  // 关键词显示名不能"只差一个字"（残响 / 回响：卡牌与数值/坑.md）：两字名之间末字相同、首字不同的成对出现就报
  {
    const names = [...new Set(Object.values(KEYWORDS).map((k) => k.name))].filter((n) => n.length === 2);
    const near = [];
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const a = names[i], b = names[j];
      if (a[1] === b[1] && a[1] === "响") near.push(a + "/" + b);
    }
    ok(near.length === 0, '关键词没有和"回响"只差一个字的', near);
  }
  ok(TRAP.dx.length === RULES.trapSlots, "伏星位数：layout TRAP.dx 的长度 = RULES.trapSlots（stage 按前者建立牌位，core 按后者分配）", { dx: TRAP.dx.length, slots: RULES.trapSlots });
  ok(J(selectors.pile(V, "p1", "draw").map((c) => c.id)) === J(V.players.p1.draw.map((c) => c.id).sort()), "牌堆查看：抽牌堆按 id 排序");
  ok(J(selectors.pile({ players: { p1: { discard: [{ id: "strike", uid: "c3", up: 1 }, { id: "defend", uid: "c4" }] } } }, "p1", "discard")) === J([{ id: "strike", up: true, uid: "c3" }, { id: "defend", up: false, uid: "c4" }]), "牌堆查看：弃牌堆保留每张的强化");
  ok(J(PROTO_ENCOUNTERS) === J(["E1", "E2", "E3", "H1", "H2", "H3", "H4"]), "原型开放 E1–H4");
}

/* ======================================================================
 * 红线上限（与模拟 --check 同口径：玩家不出牌、成长按封顶、跑满 24 回合）
 * ====================================================================== */
section("红线上限：单回合单人受伤 ≤ 上限（与模拟基线一致）");
{
  const EXPECT = { E1: 10, E2: 10, E3: 12, H1: 14, H2: 14, H3: 14, H4: 13, L1: 25, L2: 22, L3: 21, B1: 26, "B1·阶段二": 19, B1b: 26, "B1b·阶段二": 19, B1c: 26, "B1c·阶段二": 20, B2: 20, "B2·阶段二": 22,   // B2 = 第二幕衡（11.27 方案 B 精英提压）
    B2b: 26, "B2b·阶段二": 23, B2c: 26, "B2c·阶段二": 26,
    B3: 30, "B3·阶段二": 26, B3b: 30, "B3b·阶段二": 32, B3c: 28, "B3c·阶段二": 26,
    EA1: 9, EA2: 10, EA3: 14, HA1: 14, HA2: 14, HA3: 14, HA4: 14, HA5: 14, LA1: 30, LA2: 21, LA3: 26,
    EB1: 10, EB2: 15, EB3: 11, HB1: 16, HB2: 14, HB3: 14, HB4: 15, HB5: 15, LB1: 34, LB2: 22, LB3: 29,
    V1: 14, V2: 14, V3: 14, V4: 12, V5: 12,
    // 终幕（终幕首领规则程序岗 2026-11-21；上限首领 28、蓄力 36）：G4a 28 = ✦ 断经（伊瑟 / 苍翼回响），孢冠回响 31 = ✦ 断经 20 + 4 × 2 孢囊 + 孢囊敌方回合开始 3；
    // 阶段二各 24 = 双梭 / 漩涡 (10 + 2) × 2；G4b 26 = ✦ 吞没；G4c 28 = ✦ 断线；B4 30 = ✦ 断经、阶段二 26 = 归途之斩 21 + 孤立 5、阶段三 27 = 织命 24 + 力量 3
    G4a: 34, "G4a·阶段二": 28, "G4a·回响B1b": 34, "G4a·回响B1c": 35, G4b: 28, "G4b·阶段二": 28, G4c: 34, "G4c·阶段二": 28, B4: 30, "B4·阶段二": 26, "B4·阶段三": 27 };   // 第一幕异变遭遇（星蚀强化亚种只加生命：峰值 = 对应的 H3 / H4 / H1 / E3 / E1 组合；亚种分布岗 2026-11-21）   // 第三幕（上限 RULES.actCaps[3]：普通 17 / 精英 24，蓄力 28；玩法系统 2026-11-21，work/act3_tune/check.mjs；超额塞状态牌的 3 伤计入）   // 第二幕（上限 RULES.actCaps[2]：普通 17 / 精英 23，蓄力 27；玩法系统 2026-11-21，work/act2_tune/check.mjs）   // v1.4 重标（= tools/sim/run.mjs --check）；v1.3 是 9 / 9 / 11 / 14 / 14 / 12 / 12 / 22 / 18 / 18 / 26 / 20
  // 终幕：经纬第三段（phase3List）另开一场"阶段三"；织机守卫的回响变体（echoes）阶段一逐个扫
  const cases = Object.keys(ENCOUNTERS).flatMap((id) => {
    const E0 = ENCOUNTERS[id];
    if (E0.tier !== "boss") return [[id, false]];
    return [[id, false], [id, true], ...(E0.phase3List ? [[id, 3]] : []), ...(E0.echoes || []).slice(1).map((ec) => [id, false, ec])];
  });
  for (const [id, p2, echo] of cases) {
    const E0 = ENCOUNTERS[id], lst = p2 === 3 ? E0.phase3List : p2 && E0.phase2List;   // 衡：两半倒下才生成合衡，静态检查直接从合衡开局（经纬同理）
    const { state: S } = createBattle({
      seed: 0, enc: lst ? undefined : id, encDef: lst ? { tier: E0.tier, act: E0.act, list: lst } : undefined, decks: STARTER_DECK, rng: { s: 1 }, hp: { p1: 1e9, p2: 1e9 },
      rules: { maxTurns: 24, revealBoth: true }, sim: { worstStr: true, startPhase2: !!p2 }, ...(echo ? { echo } : {}),
    });
    let guard = 0;
    while (S.phase === "player" && guard++ < 100) endBoth(S);
    const tier = ENCOUNTERS[id].tier, key = echo ? id + "·回响" + echo : p2 === 3 ? id + "·阶段三" : p2 ? id + "·阶段二" : id;
    ok(S.stats.capBreaches === 0, `红线 2：${key} 无超限回合（上限 ${RULES.caps[tier]}，蓄力 ${RULES.chargedCaps[tier]}）`, S.stats.peak);
    ok(S.stats.peak === EXPECT[key], `红线 2：${key} 最坏单回合单人 ${EXPECT[key]}（= 模拟基线）`, S.stats.peak);
  }
  // 掠食者"同伴已死 +2 力量"不是 growth（worstStr 查不到）：手动打死一只，另一只带 +2 力量跑满 24 回合
  for (const id of ["E3", "H3"]) for (const kill of [0, 1]) {
    const { state: S } = createBattle({
      seed: 0, enc: id, decks: STARTER_DECK, rng: { s: 1 }, hp: { p1: 1e9, p2: 1e9 }, rules: { maxTurns: 24, revealBoth: true },
    });
    const st = S.enemies.filter((e) => e.key === "stalker");
    hurtEnemy(S, st[kill], 9999);
    ok(st[1 - kill].str === 2, `${id} 打死一只掠食者，另一只 +2 力量`, st.map((e) => e.str));
    let guard = 0;
    while (S.phase === "player" && guard++ < 100) endBoth(S);
    ok(S.stats.capBreaches === 0 && S.stats.peak <= RULES.caps.normal, `红线 2：${id} 掠食者狂怒（同伴已死）最坏单回合单人 ${S.stats.peak} ≤ ${RULES.caps.normal}`, S.stats.peak);
  }
  // 数据表扫描（数值框架 R1′、§3.4③）：按遭遇、按一个完整意图循环（各敌人循环长度的最小公倍数）统计
  {
    const EB = 10;   // 第一幕每人每回合期望有效格挡（数值框架 §3.6）
    const EB_ACT = { 1: 10, 2: 15, 3: 20, 4: 24 };   // 数值框架 §8.2：各幕 EB；"？"招按敌人出现的最早一幕取
    const actOfEnemy = {};
    for (const enc of Object.values(ENCOUNTERS)) for (const [k] of enc.list) actOfEnemy[k] = Math.min(actOfEnemy[k] || 9, enc.act || 1);
    const SINGLE = new Set(["one", "locked", "marked", "unlocked", "unmarked", "reveal"]);
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    for (const d of Object.values(ENEMIES)) for (const [mid, m] of Object.entries(d.moves)) {
      if (m.target !== "reveal") continue;
      const eb = EB_ACT[actOfEnemy[d.key] || 1] || EB;
      ok((m.dmg || 0) <= eb && !m.dmgFn, `R1′ ${d.key}.${mid}："？"招数值 ${m.dmg} ≤ 1.0 × EB（${eb}）`);
      ok(!m.breakAt && !m.halveIfShieldBroken, `R1′ ${d.key}.${mid}："？"不能用在 ✦ 蓄力招上`);
    }
    for (const enc of Object.values(ENCOUNTERS)) {
      const phases = enc.list.some(([k]) => ENEMIES[k].phase2) ? [1, 2] : [1];
      for (const ph of phases) {
        const mem = enc.list.map(([k, off]) => ({ d: ENEMIES[k], off, loop: ph === 2 && ENEMIES[k].phase2 ? ENEMIES[k].phase2.loop : ENEMIES[k].loop })).filter((m) => m.loop.length);
        let L = 1; for (const m of mem) L = L / gcd(L, m.loop.length) * m.loop.length;
        let atk = 0, sweep = 0, single = 0, reveal = 0, dmgAll = 0, dmgSweep = 0, maxRv = 0;
        for (let t = 0; t < L; t++) {
          let rv = 0;
          for (const m of mem) {
            const mv = m.d.moves[m.loop[(m.off + t) % m.loop.length]];
            if (!mv.dmg) continue;
            atk++;
            const tot = mv.dmg * (mv.hits || 1);
            if (mv.target === "all") { sweep++; dmgSweep += tot * 2; dmgAll += tot * 2; } else dmgAll += tot;
            if (SINGLE.has(mv.target)) single++;
            if (mv.target === "reveal") { reveal++; rv++; }
          }
          if (rv > maxRv) maxRv = rv;
        }
        const tag = enc.id + (phases.length > 1 ? "·阶段" + ph : "");
        ok(sweep * 3 <= atk, `§3.4③ ${tag}：横扫 ${sweep} ≤ 攻击行动 ${atk} 的 1/3`);
        ok(dmgSweep * 2 <= dmgAll, `§3.4③ ${tag}：横扫伤害 ${dmgSweep} ≤ 全队受伤 ${dmgAll} 的 50%`);
        ok(maxRv <= 1, `R1′ ${tag}：每个敌方回合最多 1 个"？"（${maxRv}）`);
        ok(reveal * 4 <= single, `R1′ ${tag}："？" ${reveal} ≤ 单体攻击 ${single} 的 25%`);
        if (reveal) ok(enc.pool !== "easy", `R1′ ${tag}：前 3 场（简单池）不出现"？"`, enc.pool);
      }
    }
  }
  // 正常难度下意图显示的单人合计不超过上限（开局）
  for (const id of PROTO_ENCOUNTERS) for (const seed of [1, 2, 3]) {
    const { state: S } = mk(id, seed);
    const worst = Math.max(...PIDS.map((pid) => selectors.incoming(S, pid)));
    ok(worst <= RULES.caps.normal, `开局预计受伤 ≤ 上限 ${id}/seed${seed}`, worst);
  }
}


/* ======================================================================
 * 闭环 v1.2（dev/闭环实现_规则变更_v1.md）：灼烧 / 装填射出 / 输送 / 挺身与直取 / 反击 / 保留 / X 费 / 引爆变体 / 遗物 / 起始配置 / 奖励
 * ====================================================================== */
section("闭环 v1.2：数据表对账");
{
  const byChar = (ch) => Object.values(CARDS).filter((c) => c.char === ch && !c.starter && !c.eventOnly);   // eventOnly：事件放进牌组的本局临时牌（灯烬），不进池
  const cnt = (list) => ["common", "uncommon", "rare"].map((r) => list.filter((c) => c.rarity === r).length).join("/");
  ok(byChar("lutia").length === 48 && cnt(byChar("lutia")) === "18/19/11", "露缇亚卡池 48 张（v1.8 +星律 / 星垣 / 星盾裁决 / 星陨连斩；v1.9 +磐石之心（普通）/ 盾爆 / 以牙还牙 / 星垣誓约 / 星刻之刃（罕见）：普通 18 / 罕见 19 / 稀有 11）", cnt(byChar("lutia")));
  ok(byChar("gunner").length === 47 && cnt(byChar("gunner")) === "19/18/10", "菲尔卡池 47 张（v1.8 +炽心弹 / 交锋射击 / 以攻代守 / 速装 / 火控标定 / 连爆引信 / 枪林；v1.9 +标定弹膛（罕见）：普通 19 / 罕见 18 / 稀有 10）", cnt(byChar("gunner")));
  ok(byChar("colorless").length === 10, "通用 10 张（v1.5 +拂尘、v1.7 +星潮共鸣、v1.9 +破晓星约）", byChar("colorless").length);
  ok(byChar("duo").length === 12, "双人 12 张（v1.5 +同缆星链、双星加冕；v1.7 +星引双轨）", byChar("duo").length);
  // v1.5：扩充卡全部在 T3（第二幕起进池）；T3 只在 act ≥ 2 时开放
  const t3 = Object.values(CARDS).filter((c) => c.pool === "T3" && c.char !== "rin").map((c) => c.id);
  ok(t3.length === 23, "v1.5 扩充 23 张都在 T3", t3.length);
  ok(!openTiers(9, true).includes("T3") && !openTiers(9, true, 1).includes("T3") && openTiers(1, false, 2).includes("T3"), "T3 只在第二幕起开放", openTiers(1, false, 2));
  for (const [id, c] of Object.entries(CARDS)) {
    for (const k of c.kw) ok(!!KEYWORDS[k], `关键词说明齐全：${id}.${k}`);
    ok(c.starter || c.token || c.eventOnly || c.char === "curse" || ["T0", "T1a", "T1b", "T2", "T3"].includes(c.pool), `非起始牌都有奖励分层：${id}`, c.pool);
    ok(RARITY[c.rarity], `品级只用 RARITY：${id}`);
    if (c.up) ok(!!CARDS_UP[id] && CARDS_UP[id].upgraded, `升级版存在：${id}`);
  }
  for (const [k, ch] of Object.entries(CHARACTERS)) {
    ok(ch.deck.length === 10 && ch.deck.every((id) => CARDS[id] && CARDS[id].starter), `${ch.name} 起始牌组 10 张、都是起始牌`, ch.deck);
    ok(ch.deck.includes(ch.firstDet) && (CARDS[ch.firstDet].det || CARDS[ch.firstDet].detBurn), `${ch.name} 首手引爆牌在起始牌组里`, ch.firstDet);
    ok(!!RELICS[ch.relic] && RELICS[ch.relic].starter, `${ch.name} 起始遗物存在`, ch.relic);
    const def = ch.deck.filter((id) => CARDS[id].block || CARDS[id].blockAny || CARDS[id].trap).length;
    ok(def >= 4, `${ch.name} 起始防守类 ≥ 4 张（知识库坑：起始防守张数极敏感）`, def);
    for (const id of ch.signature) if (CARDS[id]) ok(CARDS[id].signature && (CARDS[id].char === k), `标志牌对账：${ch.name}·${CARDS[id].name}`);
  }
  for (const [id, c] of Object.entries(CARDS)) if (c.signature) ok(CHARACTERS[c.char] && CHARACTERS[c.char].signature.includes(id), `卡上标的标志牌在角色表里：${id}`);
  ok(KEYWORDS.taunt.text.includes("本回合下一次单体攻击改打你"), "挺身统一措辞：本回合下一次单体攻击改打你");
  ok(!KEYWORDS.pierce && KEYWORDS.fixedAim.name === "直取", "原「穿透」改名「直取」（不和穿透格挡撞词）");
  ok(ENEMIES.crystal.moves.ram.fixed && ENEMIES.sentinel.moves.cannon.fixed, "困难池甲兽冲撞、精英哨兵核心光炮标直取");
  ok(CARDS.stepUp.taunt === 1 && CARDS.astroGuard.taunt === 1 && CARDS.stepUp.signature, "挺身 / 星盘守护：下一次改向，标志牌");
  // 卡面估宽（升级版也查）
  const { state: V } = mk("E1", 1);
  for (const id of Object.keys(CARDS)) for (const up of [0, 1]) {
    if (up && !CARDS[id].up) continue;
    const t = selectors.cardView(V, "p1", up ? { id, up: 1 } : id).text.replace(/<[^>]+>/g, "");
    let u = 0; for (const ch of t) u += ch.charCodeAt(0) > 255 ? 1 : 0.55;
    ok(u <= TEXT_MAX, `cardView：${id}${up ? "+" : ""} 卡面估宽 ${u.toFixed(1)} ≤ ${TEXT_MAX}`, t);
  }
  ok(selectors.cardView(V, "p1", { id: "fullMoon" }).cost === "X", "X 费卡面显示 X");
  ok(selectors.cardView(V, "p1", { id: "strike", up: 1 }).name === "打击+" && /<b>9<\/b>/.test(selectors.cardView(V, "p1", { id: "strike", up: 1 }).text), "升级实例按升级版生成文案");
  ok(CARDS.meteorSlash.linked && !CARDS.strike.linked && CARDS.stepUp.linked && CARDS.inspire.linked, "linked 由效果字段现算");
}

/** 闭环用的一场：p1 露缇亚、p2 火枪少女（起始遗物、首手固定）。 */
function mkLoop(enc = "E1", seed = 1, extra = {}) {
  return createBattle({ ...battleConfig({ enc, seed, chars: { p1: "lutia", p2: "gunner" }, firstBattle: true }), ...extra });
}

section("闭环 v1.2：起始配置 / 开场遗物 / 首手固定（P13）");
{
  for (const seed of [1, 2, 3, 4, 5]) {
    const { state: S } = mkLoop("E1", seed);
    ok(S.players.p1.hand.some((c) => c.id === "breakStar") && S.players.p2.hand.some((c) => c.id === "twinShot"), `首手固定：露缇亚破星斩、火枪少女双枪点射 seed${seed}`);
    ok(S.enemies.every((e) => e.marks.p1 === 2), `星形发饰：开场所有敌人刻 2（露缇亚颜色）seed${seed}`, S.enemies.map((e) => e.marks));
    ok(S.players.p1.name === "露缇亚" && S.players.p2.name === "菲尔", "名字从角色表来");
  }
  const st = starterConfig("gunner");
  ok(st.deck.length === 10 && st.relics[0] === "tracerWheel" && st.firstDet === "twinShot", "starterConfig：火枪少女", st);
  // 曳光转轮：开局装填 2 + 首次射出对主目标刻印 2
  const { state: S } = mkLoop("E1", 3);
  ok(S.players.p2.ammo === 2, "曳光转轮：开局装填 2 发", S.players.p2.ammo);
  const e = S.enemies[0];
  const [u] = giveHand(S, "p2", ["rapidFire"]);
  apply(S, { type: "playCard", pid: "p2", uid: u, target: e.id });
  ok((e.marks.p2 || 0) === 2, "曳光转轮：首次射出对主目标刻印 2", e.marks);
  S.players.p2.ammo = 1;
  const [u2] = giveHand(S, "p2", ["rapidFire"]);
  apply(S, { type: "playCard", pid: "p2", uid: u2, target: e.id });
  ok((e.marks.p2 || 0) === 2, "曳光转轮每场只管第一次射出", e.marks.p2);
}

section("闭环 v1.2：灼烧（P14：先烧、有星痕保层、无视格挡、计入打断、致死）");
{
  const { state: S } = mk("E1", 2);
  const [a, b] = S.enemies;
  a.burn = 4; b.burn = 5; b.marks.p2 = 1; a.block = 0;
  force(S, a.id, "drift"); force(S, b.id, "drift");
  const hpA = a.hp, hpB = b.hp;
  const evs = endBoth(S);
  const burnEvs = evs.filter((x) => x.type === "damage" && x.cause === "burn");
  ok(burnEvs.length === 2 && burnEvs.every((x) => x.blocked === 0 && x.kind === "direct"), "灼烧伤害：direct、无视格挡", burnEvs);
  ok(hpA - a.hp === 4 && a.burn === 2, "无星痕：烧 4 后减半为 2", { d: hpA - a.hp, burn: a.burn });
  ok(hpB - b.hp === 5 && b.burn === 5 && b.marks.p2 === 0, "有星痕：烧 5 后保层（随后星痕 1 → 0 减半）", { d: hpB - b.hp, burn: b.burn, m: b.marks });
  const iBurn = evs.findIndex((x) => x.cause === "burn"), iDecay = evs.findIndex((x) => x.type === "mark" && x.cause === "decay"), iAct = evs.findIndex((x) => x.type === "enemyAct");
  ok(iBurn >= 0 && iBurn < iDecay && iDecay < iAct, "顺序：灼烧 → 星痕减半 → 敌人出手", { iBurn, iDecay, iAct });
  // 上限 6
  const { state: S2 } = mkLoop("E1", 2);
  const [u] = giveHand(S2, "p2", ["sparkSpray"]);
  S2.enemies[0].burn = 5;
  apply(S2, { type: "playCard", pid: "p2", uid: u, target: null });
  ok(S2.enemies[0].burn === 6, "灼烧每敌最多 6 层", S2.enemies[0].burn);
  // 灼烧致死：不再出手；全灭 = 胜利
  const { state: S3 } = mk("E1", 4);
  for (const e of S3.enemies) { e.hp = 3; e.burn = 3; }
  const ev3 = endBoth(S3);
  ok(S3.phase === "won" && !ev3.some((x) => x.type === "enemyAct"), "灼烧烧死全部敌人：直接胜利、敌人不出手");
  // v1.8 打断口径统一：敌方回合开始的灼烧结算不再计入打断（只看玩家回合的攻击 / 引爆 / 反击伤害）
  const { state: S4 } = createBattle({ seed: 1, enc: "L1", decks: STARTER_DECK });
  const sen = S4.enemies.find((e) => e.key === "sentinel");
  force(S4, sen.id, "cannon"); sen.lock = "p1"; sen.chargeDmg = 30; sen.burn = 6;
  const ev4 = endBoth(S4);
  ok(!ev4.some((x) => x.type === "intentBroken" && x.eid === sen.id), "v1.8：灼烧结算不再计入 ✦ 打断");
}

section("闭环 v1.2 / 11.27：装填 / 射出（5 发、跨回合、溢出舍弃、每发是追加段、硬封顶 8）");
{
  const { state: S } = mkLoop("E1", 5);
  const p2 = S.players.p2;
  const [c1, c2, c3, c4] = giveHand(S, "p2", ["chamber", "chamber", "chamber", "chamber"]);
  S.players.p2.energy = 9;
  for (const u of [c1, c2, c3, c4]) apply(S, { type: "playCard", pid: "p2", uid: u, target: null });
  ok(p2.ammo === RULES.ammoCap, "装填封顶 5 发，溢出舍弃无惩罚", p2.ammo);
  endBoth(S);
  ok(p2.ammo === RULES.ammoCap, "转轮跨回合保留", p2.ammo);
  const e = S.enemies.find((x) => x.alive);
  e.block = 0; e.vuln = 0;
  const [r] = giveHand(S, "p2", ["rapidFire"]);
  S.players.p2.bc.firstAttack = 1;
  const r1 = apply(S, { type: "playCard", pid: "p2", uid: r, target: e.id });
  const segs = r1.events.filter((x) => x.type === "damage" && x.target === e.id);
  ok(segs.length === 1 + RULES.ammoCap && segs[0].amount === CARDS.rapidFire.dmg && segs.slice(1).every((x) => x.amount === CARDS.rapidFire.fire.dmg) && p2.ammo === 0, "转轮速射：本体 5 + 每发 3，打空转轮", segs.map((x) => x.amount));
  ok(segs.every((x) => x.hits === 1 + RULES.ammoCap), "射出段计入这张攻击的段数（hits = 1 + 5）", segs.map((x) => x.hits));
  p2.bc.ammoCapUp = 10;
  ok(selectors.ammoView(S, "p2").cap === RULES.ammoCapMax, "转轮上限硬封顶 8 发", selectors.ammoView(S, "p2").cap);
}

section("闭环 v1.2：挺身 / 直取 / 改向只一次（P9）/ 反击");
{
  const { state: S } = mk("E1", 1);
  const [j1, j2] = S.enemies;
  force(S, j1.id, "zap", "p2"); force(S, j2.id, "zap", "p2");
  const [t] = giveHand(S, "p1", ["stepUp"]);
  apply(S, { type: "playCard", pid: "p1", uid: t, target: null });
  ok(S.players.p1.taunt === 1, "挺身：taunt 1");
  ok(j1.intent.target === "p1" && j1.intent.redir === "taunt" && j1.intent.from === "p2" && j2.intent.target === "p2", "意图立即改指向：只拉下一次（第一只打搭档的）", [j1.intent, j2.intent]);
  ok(selectors.incoming(S, "p1") === incomingRule(S, S.players.p1) && selectors.incoming(S, "p1") === ENEMIES.jelly.moves.zap.dmg, "预计受伤含改向（显示版 = 规则版）");
  const ev = endBoth(S);
  const hitP1 = ev.filter((x) => x.type === "damage" && x.target === "p1" && x.src === j1.id).length;
  const hitP2 = ev.filter((x) => x.type === "damage" && x.target === "p2" && x.src === j2.id).length;
  ok(hitP1 === 1 && hitP2 === 1, "敌方回合：第一只改打挺身者，第二只照打搭档", { hitP1, hitP2 });
  ok(S.players.p1.taunt === 0, "挺身用后消耗 / 敌方回合结束过期");
  // 直取：不受挺身影响，也不消耗
  const { state: H } = createBattle({ seed: 2, enc: "L1", decks: STARTER_DECK });
  const sen = H.enemies.find((e) => e.key === "sentinel");
  sen.lock = "p2"; force(H, sen.id, "cannon");
  const [t2] = giveHand(H, "p1", ["stepUp"]);
  apply(H, { type: "playCard", pid: "p1", uid: t2, target: null });
  ok(sen.intent.target === "p2" && !sen.intent.redir && sen.intent.extra.includes("fixedAim"), "核心光炮直取：挺身拉不走，意图带直取", sen.intent);
  // 多段整体改一次
  const { state: M } = mk("E3", 3);
  const st = M.enemies[0];
  st.lock = "p2"; force(M, st.id, "rend");
  for (const e of M.enemies.slice(1)) force(M, e.id, "stalk");
  const [t3] = giveHand(M, "p1", ["stepUp"]);
  apply(M, { type: "playCard", pid: "p1", uid: t3, target: null });
  const evm = endBoth(M);
  ok(evm.filter((x) => x.type === "damage" && x.src === st.id && x.target === "p1").length === 2, "多段攻击整体改向一次（两段都打挺身者）");
  // 反击：每次攻击行动一次
  const { state: T } = mk("E1", 1);
  const [k1, k2] = T.enemies;
  force(T, k1.id, "zap", "p1"); force(T, k2.id, "drift");
  const [hc] = giveHand(T, "p1", ["haloCounter"]);
  apply(T, { type: "playCard", pid: "p1", uid: hc, target: null });
  const hp0 = k1.hp;
  const evt = endBoth(T);
  ok(evt.some((x) => x.type === "damage" && x.kind === "thorns" && x.target === k1.id && x.amount === 3) && hp0 - k1.hp === 3, "光环反击：被攻击时对攻击者 3（thorns）");
  ok(T.players.p1.thorns === 0, "反击在己方回合开始清零");
  // 援护 × 挺身：只改一次
  const { state: C } = mk("E1", 1);
  const [c1, c2] = C.enemies;
  force(C, c1.id, "zap", "p2"); force(C, c2.id, "drift");
  const [cv] = giveHand(C, "p1", ["cover"]);
  const [sp] = giveHand(C, "p1", ["stepUp"]);
  ok(apply(C, { type: "setTrap", pid: "p1", uid: cv, owner: "p1" }).reason === "target", "援护只能盖给搭档");
  apply(C, { type: "setTrap", pid: "p1", uid: cv, owner: "p2" });
  apply(C, { type: "playCard", pid: "p1", uid: sp, target: null });
  ok(c1.intent.redir === "cover" && c1.intent.target === "p1", "援护先于挺身生效", c1.intent);
  endBoth(C);
  ok(C.players.p1.taunt === 0 && C.stats.redirects === 1, "一次攻击只改向一次（挺身未被消耗，随敌方回合结束过期）", C.stats.redirects);
}

section("闭环 v1.2：输送上限（P3）与替代效果、保留、X 费、引爆变体、呼应");
{
  const { state: S } = mk("E1", 1);
  const [g1, g2, g3] = giveHand(S, "p1", ["starGift", "starGift", "inspire"]);
  S.players.p1.energy = 5;
  apply(S, { type: "playCard", pid: "p1", uid: g1, target: null });
  ok(S.players.p2.energy === 4 && S.players.p2.recvE === 1, "星辉转赠：搭档 +1 能量");
  ok(selectors.transferView(S, "p2").energyLeft === 0 && selectors.transferHint(S, "p1", g2).over, "输送提示：搭档本回合已收满", selectors.transferHint(S, "p1", g2));
  const b0 = S.players.p2.block;
  apply(S, { type: "playCard", pid: "p1", uid: g2, target: null });
  ok(S.players.p2.energy === 4 && S.players.p2.block === b0 + 5, "超上限：不给能量，改给 5 格挡（替代效果）");
  const h0 = S.players.p2.hand.length;
  apply(S, { type: "playCard", pid: "p1", uid: g3, target: null });
  ok(S.players.p2.hand.length === h0 + 1, "星辉鼓舞：搭档抽 1");
  const [g4] = giveHand(S, "p1", ["syncDraw"]);
  S.players.p1.energy = 1;
  const h1 = S.players.p2.hand.length;
  apply(S, { type: "playCard", pid: "p1", uid: g4, target: null });
  ok(S.players.p2.hand.length === h1 + 1 && S.players.p2.recvD === 2, "额外抽牌每回合 ≤ 2（第二张牌只补到上限）", S.players.p2.recvD);
  // 晨星预兆、星潮涌动：超额替代（审核问题 5）
  ok(CARDS.dawnOmen.trap.over.block === 5 && CARDS.starTide.energyOver.block === 5, "晨星预兆 / 星潮涌动有超额替代效果（5 格挡）");
  // 保留
  const { state: R } = mkLoop("E1", 2);
  const [bm] = giveHand(R, "p1", ["boomerang"]);
  endBoth(R);
  ok(R.players.p1.hand.some((c) => c.uid === bm), "回旋星刃：保留到下回合");
  // X 费
  const { state: X } = mkLoop("E1", 2);
  const [fm] = giveHand(X, "p1", ["fullMoon"]);
  X.players.p1.energy = 4;
  const ex = X.enemies[0];
  ex.block = 0;
  const rx = apply(X, { type: "playCard", pid: "p1", uid: fm, target: ex.id });
  const dm = rx.events.filter((x) => x.type === "damage" && x.target === ex.id);
  ok(X.players.p1.energy === 0 && dm.length === 4 && dm[3].amount === CARDS.fullMoon.dmg + CARDS.fullMoon.xBigLast && ex.marks.p1 >= 4, "满月斩：实付 X=4，4 段刻印，末段叠加大额支付奖励", dm.map((x) => x.amount));
  // 引燃弹 / 爆燃弹 / 星辉蓄势
  const { state: D } = mkLoop("E2", 3);
  const [e1, e2, e3] = D.enemies;
  e1.marks.p1 = 3;
  const [ig, gs] = [giveHand(D, "p2", ["ignite"])[0], giveHand(D, "p1", ["gatherStar"])[0]];
  D.players.p2.bc.firstAttack = 1;
  apply(D, { type: "playCard", pid: "p2", uid: ig, target: e1.id });
  ok(e1.burn === 6 && e1.marks.p1 === 0 && e1.marks.p2 === 1, "引燃弹：引爆 3 层 → 灼烧 6（封顶），留回响", { burn: e1.burn, m: e1.marks });
  e2.marks.p1 = 2;
  const hp2 = [e1.hp, e2.hp, e3.hp];
  const [bs] = giveHand(D, "p2", ["blastShell"]);
  apply(D, { type: "playCard", pid: "p2", uid: bs, target: e2.id });
  ok(hp2[2] - e3.hp === 4 && hp2[0] - e1.hp === 4, "爆燃弹：引爆 2 层 → 每个敌人 4", [hp2[0] - e1.hp, hp2[1] - e2.hp, hp2[2] - e3.hp]);
  apply(D, { type: "playCard", pid: "p1", uid: gs, target: null });
  ok(D.players.p1.detBoost === 2, "星辉蓄势：下一次引爆每层 +2");
  e3.marks.p2 = 2; e3.block = 0;
  const [rp] = giveHand(D, "p1", ["breakStar"]);   // v1.7：裂星突刺改成回响 +1，这里换用起始破星斩（伤害 + 引爆，数字从卡表读）
  D.players.p1.energy = 3;
  const hp3 = e3.hp;
  apply(D, { type: "playCard", pid: "p1", uid: rp, target: e3.id });
  ok(hp3 - e3.hp === CARDS.breakStar.dmg + 2 * (CARDS.breakStar.det + 2) && D.players.p1.detBoost === 0, "下一次引爆每层 +2，用后清零", hp3 - e3.hp);
  // 呼应：搭档引爆你的星痕时
  const { state: E } = mkLoop("E1", 4);
  const [ec] = giveHand(E, "p2", ["coBurn"]);
  apply(E, { type: "playCard", pid: "p2", uid: ec, target: null });
  E.enemies[0].marks.p2 = 2;
  const a0 = E.players.p2.ammo;
  const [rp2] = giveHand(E, "p1", ["riftPierce"]);
  E.players.p1.energy = 3;
  apply(E, { type: "playCard", pid: "p1", uid: rp2, target: E.enemies[0].id });
  ok(E.players.p2.ammo === a0 + 1, "共燃（呼应）：露缇亚引爆火枪少女的星痕 → 装填 +1", [a0, E.players.p2.ammo]);
}

section("闭环 v1.2：随机对局（三人起始牌、全卡池、遗物、升级实例）");
{
  const loopCards = Object.values(CARDS).filter((c) => ["lutia", "gunner", "colorless", "duo"].includes(c.char) && !c.starter).map((c) => c.id);
  const rr = { s: 99 };
  const pickDeck = (base) => { const d = base.slice(); for (let i = 0; i < 12; i++) { const id = loopCards[Math.floor(rngNext(rr) * loopCards.length)]; d.push(rngNext(rr) < 0.3 ? { id, up: 1 } : id); } return d; };
  let n = 0, cmds = 0;
  for (const enc of Object.keys(ENCOUNTERS)) for (const seed of [11, 12]) {
    const big = seed === 12;
    const base = battleConfig({ enc, seed, chars: { p1: "lutia", p2: "gunner" }, firstBattle: !big,
      relics: big ? { p1: ["starHairpin"], p2: ["tracerWheel", "spareMag", "flameHairpin"], shared: ["twinFlameOath"] } : undefined });
    const config = big ? { ...base, decks: { p1: pickDeck(CHARACTERS.lutia.deck), p2: pickDeck(CHARACTERS.gunner.deck) } } : base;
    const f = fuzzBattle(config, seed * 131 + enc.charCodeAt(0));
    n++; cmds += f.log.length;
    const tag = `${enc}/seed${seed}`;
    ok(!f.replayErr, `v1.2 回放一致 ${tag}`, f.replayErr);
    ok(!f.deltaErr, `v1.2 逐事件增量自洽 ${tag}`, f.deltaErr);
    ok(!f.previewErr, `v1.2 预览 = 结算 ${tag}`, f.previewErr);
    ok(!f.incErr, `v1.2 incoming 显示版 = 规则版 ${tag}`, f.incErr);
    ok(!f.rejectErr, `v1.2 拒绝不改状态 ${tag}`, f.rejectErr);
    const r2 = replay(config, f.log);
    ok(checksum(r2.S) === checksum(f.S), `v1.2 同指令序列 checksum 全等 ${tag}`);
    ok(pureJson(f.S), `v1.2 状态纯 JSON ${tag}`);
  }
  console.log(`  v1.2 随机对局 ${n} 场、指令 ${cmds} 条`);
}

section("闭环 v1.2：奖励 / 偏置 / 流通（给流程岗的纯函数）");
{
  const deck = CHARACTERS.gunner.deck.slice();
  const roll = (run, s, opts) => rollCardReward(run, { s }, opts);
  const a = roll({ char: "gunner", deck, battleNo: 1 }, 7), b = roll({ char: "gunner", deck, battleNo: 1 }, 7);
  ok(J(a) === J(b) && a.cards.length === 3, "rollCardReward：同种子同结果，三选一", a);
  let t1a = 0, dup = 0, words = 0, rare = 0, nova = 0, biased = 0;
  for (let s = 1; s <= 400; s++) {
    const r = roll({ char: "gunner", deck, battleNo: 1 + (s % 3) }, s);
    if (r.cards.some((c) => CARDS[c.id].pool !== "T0")) t1a++;
    if (new Set(r.cards.map((c) => c.id)).size !== r.cards.length) dup++;
    if (r.cards.filter((c) => isNewWordCard(c.id, [...new Set(deck.flatMap((id) => CARDS[id].kw))])).length > 1) words++;
    if (r.cards.some((c) => c.rarity === "rare")) rare++;
    const rn = roll({ char: "nova", deck: CHARACTERS.nova.deck, battleNo: 5 }, s);
    if (rn.cards.some((c) => CARDS[c.id].char === "nova")) nova++;
    const rb = roll({ char: "gunner", deck: [...deck, "ignite"], battleNo: 5, eliteCleared: true }, s, { bias: 1 });
    if (rb.cards.some((c) => c.biased)) biased++;
  }
  ok(t1a === 0, "前 3 场只出 T0", t1a);
  ok(dup === 0, "同屏不重复", dup);
  ok(words === 0, "每屏最多 1 张新词牌", words);
  ok(rare === 0, "T0 阶段掷出稀有改罕见", rare);
  ok(nova === 0, "诺瓦卡池未进闭环：不出诺瓦牌（通用 / 双人补位）", nova);
  ok(biased > 300, "偏置（bias = 1）：已起步的流派优先给缺件", biased);
  const boss = roll({ char: "lutia", deck: CHARACTERS.lutia.deck, battleNo: 9, eliteCleared: true, kind: "boss" }, 3);
  ok(boss.cards.every((c) => c.rarity === "rare"), "首领：全稀有", boss.cards);
  const r0 = roll({ char: "lutia", deck: CHARACTERS.lutia.deck, battleNo: 2, rarePity: 4 }, 3);
  ok(r0.rarePity === 5, "软保底：没出稀有 +1", r0.rarePity);
  ok(missingCore(CHARACTERS.gunner.deck, "gunner").length === 0, "没起步（只有起始牌）：不偏置");
  ok(missingCore([...deck, "ignite"], "gunner").includes("blastShell"), "起步后缺件：引燃弹 → 爆燃弹等 G3 核心件");
  {
    const two = [...deck, "ignite", "blastShell"];
    const blk = blockedOffers(two, "gunner", 1);
    ok(blk.has("flowBarrage") && !blk.has("chainFuse") && !blk.has("fuseShell"), "第一幕两件核心后：非质变核心离开奖励，质变件仍在", [...blk]);
    ok(missingCore(two, "gunner", 1).length === 0, "第一幕到小成就停偏置");
    ok(!blockedOffers(["ignite"], "gunner", 2).has("chainFuse"), "第二幕还没有质变件：第一张质变件不封");
    const keyed = ["ignite", "chainFuse"];
    ok(blockedOffers(keyed, "gunner", 2).has("fuseShell") && !blockedOffers(keyed, "gunner", 2).has("blastShell"), "第二幕已有质变件、未中成：再出的质变件封掉，核心件仍在");
    const mid = ["ignite", "blastShell", "flowBarrage", "heartBlast", "chainFuse"];
    ok(buildTierOf(mid, "gunner", "G3") >= 2 && blockedOffers(mid, "gunner", 2).has("starSpark") && missingCore(mid, "gunner", 2).length === 0, "第二幕中成：这一路核心全封、偏置停");
    ok(missingCore(["ignite"], "gunner", 4).length === 0 && blockedOffers(["ignite", "blastShell"], "gunner", 3).size === 0, "第三幕不硬封，第四幕不偏置");
    ok(!cardPool("rin", { tiers: ["T3"], act: 2 }).includes("threeRings") && !cardPool("rin", { tiers: ["T3"] }).includes("threeRings") && cardPool("rin", { tiers: ["T3"], act: 3 }).includes("threeRings"), "上限层三环尽解只在第三幕进池");
    ok(!cardPool("gunner", { tiers: ["T3"], act: 2 }).includes("eternalFlame") && cardPool("gunner", { tiers: ["T3"], act: 3 }).includes("eternalFlame"), "上限层永燃星核只在第三幕进池");
    ok(hpCoefOf(RULES, 1, "boss", "ise") === RULES.actTierHp[1].boss && hpCoefOf(RULES, 2, "boss", "qiandeng") === RULES.enemyHpCoef.qiandeng && hpCoefOf(RULES, 2, "boss", "hengSun") === RULES.enemyHpCoef.hengSun && hpCoefOf(RULES, 4, "boss", "loomGuard") === RULES.enemyHpCoef.loomGuard && hpCoefOf(RULES, 3, "elite", "songWhale") === RULES.actTierHp[3].elite, "生命系数：幕档表，具名身体盖过战斗档");
  }
  ok(!canTransfer("twinShot", "gift").ok && !canTransfer("stepUp", "buy").ok && !canTransfer("strike", "trade").ok, "标志牌禁赠予 / 代买，起始牌禁交换");
  ok(canTransfer("ignite", "gift").ok && canTransfer("riftPierce", "trade").ok, "其它职业牌可流通");
}


section("v1.3：星径跃迁（选弃牌指令）/ 回溯星光（重放）/ 星芒追刺 / 标定弹");
{
  // —— 星径跃迁 ——
  const { state: S } = mk("E1", 3);
  const p1 = S.players.p1;
  const [u] = giveHand(S, "p1", ["starPath"]);
  const h0 = p1.hand.length;
  let r = apply(S, { type: "playCard", pid: "p1", uid: u, target: null });
  ok(r.ok && p1.hand.length === h0 - 1 + 2 && p1.pickDiscard === 1, "星径跃迁：0 费抽 2，待弃 1", { n: p1.hand.length, pd: p1.pickDiscard });
  ok(r.events.some((e) => e.type === "status" && e.target === "p1" && e.key === "pickDiscard" && e.value === 1), "待弃数走 status 事件（applyEvent 照常推进）");
  ok(selectors.statusList(S, "p1").some((x) => x.key === "pickDiscard" && x.label === "弃牌"), "状态行显示「弃牌」", selectors.statusList(S, "p1"));
  const other = p1.hand[0].uid;
  ok(apply(S, { type: "playCard", pid: "p1", uid: other, target: "e1" }).reason === "pickDiscard", "待弃时出牌：pickDiscard");
  ok(selectors.canPlay(S, "p1", other).reason === "pickDiscard", "canPlay 同因：pickDiscard");
  ok(apply(S, { type: "endTurn", pid: "p1" }).reason === "pickDiscard", "待弃时结束回合：pickDiscard");
  ok(apply(S, { type: "discard", pid: "p1", uid: "c9999" }).reason === "notInHand", "弃不在手里的牌：notInHand");
  ok(apply(S, { type: "discard", pid: "p2", uid: S.players.p2.hand[0].uid }).reason === "badCmd", "没有待弃时 discard：badCmd");
  ok(apply(S, { type: "discard", pid: "p1", uid: other, target: null }).reason === "badCmd", "discard 带多余字段：badCmd");
  const d0 = p1.discard.length, sum0 = checksum(S);
  const pv = selectors.check(S, { type: "discard", pid: "p1", uid: other });
  ok(pv.ok && checksum(S) === sum0, "check(discard) 不改状态");
  r = apply(S, { type: "discard", pid: "p1", uid: other });
  ok(r.ok && J(types(r.events)) === J(["discardHand", "status"]) && p1.pickDiscard === 0 && p1.discard.length === d0 + 1 && !p1.hand.some((c) => c.uid === other),
    "discard：discardHand → status，牌进弃牌堆、待弃清零", types(r.events));
  ok(apply(S, { type: "discard", pid: "p1", uid: p1.hand[0].uid }).reason === "badCmd", "弃完再 discard：badCmd");
  ok(apply(S, { type: "endTurn", pid: "p1" }).ok, "弃完可以结束回合");
  // 升级：抽 3 弃 2；同 seed 同指令结果确定
  const run = () => {
    const { state: T } = mk("E1", 9);
    const [v] = giveHand(T, "p2", ["starPath"]);
    T.players.p2.hand[T.players.p2.hand.length - 1].up = 1;
    apply(T, { type: "playCard", pid: "p2", uid: v, target: null });
    const pd = T.players.p2.pickDiscard;
    apply(T, { type: "discard", pid: "p2", uid: T.players.p2.hand[0].uid });
    apply(T, { type: "discard", pid: "p2", uid: T.players.p2.hand[0].uid });
    return { pd, T };
  };
  const a = run(), b = run();
  ok(a.pd === 2 && a.T.players.p2.pickDiscard === 0 && a.T.players.p2.hand.length === 5 - 2 + 3 + 0, "星径跃迁+：抽 3 弃 2", { pd: a.pd, n: a.T.players.p2.hand.length });
  ok(checksum(a.T) === checksum(b.T), "选弃牌结果确定（同 seed 同指令序列 checksum 全等）");
  // 手牌不够：只待弃手里有的张数
  const { state: U } = mk("E1", 4);
  const pu = U.players.p1;
  pu.draw = []; pu.discard = [];
  pu.hand = [];
  const [w] = giveHand(U, "p1", ["starPath"]);
  apply(U, { type: "playCard", pid: "p1", uid: w, target: null });
  ok(pu.hand.length === 0 && pu.pickDiscard === 0, "抽不到牌、手里没牌：不进入待弃", { h: pu.hand.length, pd: pu.pickDiscard });
}
{
  // —— 回溯星光 ——
  const { state: S } = mk("E1", 5);
  const e = S.enemies[0];
  const [rw, s1, s2] = giveHand(S, "p1", ["rewind", "strike", "strike"]);
  apply(S, { type: "playCard", pid: "p1", uid: rw, target: null });
  let hp0 = e.hp;
  const r = apply(S, { type: "playCard", pid: "p1", uid: s1, target: e.id });
  ok(hp0 - e.hp === 12 && r.events.filter((x) => x.type === "damage" && x.src === "p1").length === 2, "回溯星光：下一张打击再结算一次（6 + 6）", hp0 - e.hp);
  ok(r.events.filter((x) => x.type === "cardPlay").length === 1 && S.players.p1.attacks === 1, "重放不是再打出一张：cardPlay 1 条、攻击张数不变");
  hp0 = e.hp;
  apply(S, { type: "playCard", pid: "p1", uid: s2, target: e.id });
  ok(hp0 - e.hp === 6, "只重放一张", hp0 - e.hp);
  // 引爆牌：重放的那次不引爆，照常刻印
  const { state: T } = mk("E1", 5);
  const f = T.enemies[0];
  f.marks.p2 = 2;
  const [rw2, rp] = giveHand(T, "p1", ["rewind", "breakStar"]);
  apply(T, { type: "playCard", pid: "p1", uid: rw2, target: null });
  const hp1 = f.hp;
  const r2 = apply(T, { type: "playCard", pid: "p1", uid: rp, target: f.id });
  const bk = CARDS.breakStar;
  ok(r2.events.filter((x) => x.type === "detonate").length === 1 && hp1 - f.hp === (bk.dmg + 2 * bk.det) + bk.dmg, `破星斩：第一次引爆 2 层（${bk.dmg} + ${2 * bk.det}），重放只打 ${bk.dmg}、不引爆`, { d: hp1 - f.hp });
  const { state: M } = mk("E1", 5);
  const g = M.enemies[0];
  const [rw3, sm] = giveHand(M, "p1", ["rewind", "starMark"]);
  apply(M, { type: "playCard", pid: "p1", uid: rw3, target: null });
  apply(M, { type: "playCard", pid: "p1", uid: sm, target: g.id });
  ok(g.marks.p1 === 4, "星落斩被重放：刻印照常（2 + 2）", g.marks);
  // 超过 2 费的攻击不重放，重放留给下一张合格的
  const { state: Q } = mk("E1", 5);
  const [rw4, mr, st] = giveHand(Q, "p1", ["rewind", "meteorRain", "strike"]);
  Q.players.p1.energy = 5;
  apply(Q, { type: "playCard", pid: "p1", uid: rw4, target: null });
  const dmg = (rr) => rr.events.filter((x) => x.type === "damage" && x.src === "p1").length;
  const a1 = apply(Q, { type: "playCard", pid: "p1", uid: mr, target: null });
  ok(dmg(a1) === Q.enemies.length, "流星雨（3 费）不重放", dmg(a1));
  const a2 = apply(Q, { type: "playCard", pid: "p1", uid: st, target: Q.enemies.find((x) => x.alive).id });
  ok(dmg(a2) === 2, "重放留给下一张 ≤ 2 费攻击", dmg(a2));
  // 射出牌：重放时转轮已空，只结算本体（P15）
  const { state: G } = mk("E1", 5);
  const ge = G.enemies[0];
  G.players.p2.ammo = 3;
  const [rw5, rf] = giveHand(G, "p2", ["rewind", "rapidFire"]);
  apply(G, { type: "playCard", pid: "p2", uid: rw5, target: null });
  const hp2 = ge.hp;
  apply(G, { type: "playCard", pid: "p2", uid: rf, target: ge.id });
  ok(hp2 - ge.hp === CARDS.rapidFire.dmg + 3 * CARDS.rapidFire.fire.dmg + CARDS.rapidFire.dmg && G.players.p2.ammo === 0, "转轮速射被重放：射出 3 发只在第一次（5 + 9），重放只打本体 5", hp2 - ge.hp);
}
{
  const { state: S } = mk("E1", 6);
  const [e1, e2] = S.enemies;
  e2.marks.p1 = 1;
  const [a, b] = giveHand(S, "p1", ["starChase", "starChase"]);
  apply(S, { type: "playCard", pid: "p1", uid: a, target: e1.id });
  apply(S, { type: "playCard", pid: "p1", uid: b, target: e2.id });
  ok(e1.marks.p1 === 1 && e2.marks.p1 === 4, "星芒追刺：没有你的星痕刻 1；已有则再刻 2", [e1.marks, e2.marks]);
  const { state: T } = mk("E1", 6);
  const [f1, f2] = T.enemies;
  f2.burn = 2;
  const [c, d] = giveHand(T, "p2", ["beaconShell", "beaconShell"]);
  apply(T, { type: "playCard", pid: "p2", uid: c, target: f1.id });
  apply(T, { type: "playCard", pid: "p2", uid: d, target: f2.id });
  ok(f1.marks.p2 === 2 && f2.marks.p2 === 3, "标定弹：刻印 2；目标在灼烧时再刻 1", [f1.marks, f2.marks]);
  ok(CARDS.beaconShell.linked && CARDS.starChase.linked && CARDS.roseRapid.linked && CARDS.ember.linked && CARDS.starShells.linked, "读星痕的牌算联动（v1.3）");
}

section("v1.3：遗物进战斗（星匣 / 商店 / 首领 / 开局物资 / 事件）");
{
  const R = (p1, p2, shared, enc = "E1", seed = 2) => mk(enc, seed, { relics: { p1: p1 || [], p2: p2 || [], shared: shared || [] } }).state;
  const blockEv = (evs, t, cause) => evs.filter((e) => e.type === "block" && e.target === t && (!cause || e.cause === cause));
  // 文案与池
  for (const id of Object.keys(RELICS)) {
    const v = selectors.relicView(id);
    ok(v && v.text.length > 2 && !/undefined|NaN/.test(v.text), `relicView 文案：${id}`, v && v.text);
  }
  const pool = relicPoolIds(["lutia", "gunner"]), boss = relicPoolIds(["lutia", "gunner"], { boss: true });
  ok(pool.length === 26 && !pool.some((id) => RELICS[id].starter || RELICS[id].source !== "pool"), "第一幕星匣 / 商店池 26 件（v1.4 23 件 + v1.7 引线星盘 + v1.8 轻装星囊 + v1.9 荆棘王冠；爆燃火种第二幕起；不含起始、首领、物资、事件、商店专属）", pool.length);
  ok(boss.length === 5 && boss.every((id) => RELICS[id].source === "boss" && RELICS[id].rarity === "rare"), "首领遗物池 5 件（稀有）", boss);
  ok(!relicPoolIds(["lutia", "nova"]).includes("twinFlameOath") && !relicPoolIds(["lutia", "nova"]).includes("spareMag"), "火枪少女的遗物只在队伍里有她时进池");

  // 浮岩护符：回合结束没格挡 → 搭档 +3（v1.4：4 → 3）
  let S = R(["floatAmulet"]);
  let ev = endBoth(S);
  ok(blockEv(ev, "p2", "passive").some((e) => e.delta === 3 && e.src === "p1"), "浮岩护符：回合结束时没有格挡 → 搭档 +3");
  // 牧风人风铃：前 2 张伏星免费
  S = R(["windBell"]);
  const gs = giveHand(S, "p1", ["guardStar", "guardStar", "guardStar"]);
  ok(selectors.cardView(S, "p1", gs[0]).cost === 0, "牧风人风铃：卡面费用显示 0");
  const e0 = S.players.p1.energy;
  apply(S, { type: "setTrap", pid: "p1", uid: gs[0], owner: "p1" });
  apply(S, { type: "setTrap", pid: "p1", uid: gs[1], owner: "p2" });
  ok(S.players.p1.energy === e0 && selectors.cardView(S, "p1", gs[2]).cost === 1, "牧风人风铃：前 2 张不耗能量，第 3 张照常", S.players.p1.energy);
  // 牧风人羽饰：第 1 回合两人各多抽 N（v1.7：1 → 2，数字读数据）
  S = R(["windFeather"]);
  { const k = RELICS.windFeather.firstTurnDrawBoth;
    ok(S.players.p1.hand.length === RULES.handDraw + k && S.players.p2.hand.length === RULES.handDraw + k && S.players.p2.recvD === k, `牧风人羽饰：第 1 回合两人各 ${RULES.handDraw + k} 张（搭档那份计入输送）`); }
  // 荧光菌囊
  S = R(["sporeSac"]);
  const big = S.enemies.slice().sort((a, b) => b.hp - a.hp)[0];
  ok(big.weak === 2, "荧光菌囊：生命最高的敌人虚弱 2", S.enemies.map((e) => [e.hp, e.weak]));
  big.marks.p1 = 2;
  const [ps] = giveHand(S, "p2", ["pinShot"]);
  apply(S, { type: "playCard", pid: "p2", uid: ps, target: big.id });
  ok(big.weak === 4, "荧光菌囊：搭档第一次引爆你的星痕 → 再虚弱 2", big.weak);
  // 回响音叉：前 3 张引爆牌回响 +1
  S = R(null, ["echoFork"]);
  const tgt = S.enemies[0];
  const echoes = [];
  for (let i = 0; i < 4; i++) {
    tgt.marks.p1 = 2; tgt.marks.p2 = 0; tgt.detCount = 0;
    const [x] = giveHand(S, "p2", ["pinShot"]);
    const rr = apply(S, { type: "playCard", pid: "p2", uid: x, target: tgt.id });
    echoes.push(tgt.alive ? tgt.marks.p2 : -1);
  }
  { const cap = RELICS.echoFork.echoPlus.cap, n = RELICS.echoFork.echoPlus.n; ok(J(echoes) === J([0, 1, 2, 3].map((i) => (i < cap ? 1 + n : 1))), `回响音叉：前 ${cap} 次引爆回响 ${1 + n}，之后 1`, echoes); }   // 数字从 RELICS 读（v1.6 cap 3 → 2）
  // 双月吊坠（共鸣）：被引爆星痕的主人 +5，整场 3 次
  S = R(null, null, ["twinMoon"]);
  const tm = S.enemies[0];
  let got = 0;
  for (let i = 0; i < 4; i++) {
    tm.marks.p1 = 1; tm.detCount = 0;
    const [x] = giveHand(S, "p2", ["pinShot"]);
    const rr = apply(S, { type: "playCard", pid: "p2", uid: x, target: tm.id });
    got += blockEv(rr.events, "p1", "passive").filter((e) => e.delta === RELICS.twinMoon.detOwnerBlock.block).length;
  }
  ok(got === RELICS.twinMoon.detOwnerBlock.cap, `双月吊坠：被爆星痕的主人 +${RELICS.twinMoon.detOwnerBlock.block}，整场 ${RELICS.twinMoon.detOwnerBlock.cap} 次`, got);
  // 同心绳结（共鸣）：第 1 回合各 5；唤醒 −1；倒下时另一人 +12
  S = R(null, null, ["heartKnot"]);
  ok(S.players.p1.block === 5 && S.players.p2.block === 5, "同心绳结：第 1 回合两人各 5 格挡（在回合开始清格挡之后）", [S.players.p1.block, S.players.p2.block]);
  S.players.p1.hp = 1; S.players.p1.block = 0;
  force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
  S.players.p2.block = 0;
  ev = endBoth(S);
  ok(S.players.p1.down && ev.some((e) => e.type === "block" && e.target === "p2" && e.delta === 12), "同心绳结：一人倒下，另一人立刻 +12");
  ok(selectors.canRevive(S, "p2").cost === RULES.reviveCost - 1, "同心绳结：唤醒费用 −1", selectors.canRevive(S, "p2"));
  // 星尘沙漏：偶数回合开始时，上回合搭档爆过你的星痕 → +1 能量、抽 1
  S = R(["hourglass"]);
  S.enemies[0].marks.p1 = 2;
  const [hx] = giveHand(S, "p2", ["pinShot"]);
  apply(S, { type: "playCard", pid: "p2", uid: hx, target: S.enemies[0].id });
  force(S, "e1", "drift"); force(S, "e2", "drift");
  endBoth(S);
  { const hgR = RELICS.hourglass, hg = hgR.evenTurnEcho || {}; ok(S.turn === 2 && S.players.p1.energy === RULES.energy + (hg.energy || 0) && S.players.p1.hand.length === 5 + (hgR.evenTurnDraw || 0) + (hg.draw || 0), `星尘沙漏：第 2 回合 +${hg.energy || 0} 能量、多抽 ${(hgR.evenTurnDraw || 0) + (hg.draw || 0)}（搭档爆过）`, { e: S.players.p1.energy, h: S.players.p1.hand.length }); }
  // 星尘沙漏 v1.6：搭档没爆过时只有单打兜底的抽牌
  S = R(["hourglass"]);
  force(S, "e1", "drift"); force(S, "e2", "drift");
  endBoth(S);
  ok(S.turn === 2 && S.players.p1.energy === RULES.energy && S.players.p1.hand.length === 5 + (RELICS.hourglass.evenTurnDraw || 0), "星尘沙漏：搭档没爆过 → 只多抽兜底的那张、不加能量", { e: S.players.p1.energy, h: S.players.p1.hand.length });
  // 晶簇护腕：每回合第一次获得格挡 +3
  S = R(["crystalBracer"]);
  const [d1, d2] = giveHand(S, "p1", ["defend", "defend"]);
  apply(S, { type: "playCard", pid: "p1", uid: d1, target: null });
  apply(S, { type: "playCard", pid: "p1", uid: d2, target: null });
  ok(S.players.p1.block === CARDS.defend.block * 2 + RELICS.crystalBracer.firstBlockPlus, "晶簇护腕：两次防御只触发一次额外格挡", S.players.p1.block);
  // 星芒戒指：每回合第一次单次刻印 ≥ 2 → 抽 1
  S = R(["glintRing"]);
  const [g1, g2] = giveHand(S, "p1", ["starMark", "starMark"]);
  const hn = S.players.p1.hand.length;
  apply(S, { type: "playCard", pid: "p1", uid: g1, target: "e1" });
  apply(S, { type: "playCard", pid: "p1", uid: g2, target: "e1" });
  ok(S.players.p1.hand.length === hn - 2 + RELICS.glintRing.bigMarkDraw.draw, "星芒戒指：每回合第一次刻 ≥ 2 层抽 N（只一次）", S.players.p1.hand.length - hn);
  // 星辉碎片（罕见）：先打无伤引爆「护持星环」只触发 +1 能、保留 +6 增伤；之后「破星斩」仍吃到 +6 伤，且引信 / 坠星剑穗也吃得到 +6 伤
  S = R(["starShard"]);
  S.enemies[0].marks.p2 = 1; S.enemies[1].marks.p2 = 2;
  const [shGr, shBk2] = giveHand(S, "p1", ["guardRing", "breakStar"]);
  const shE0 = S.players.p1.energy;
  apply(S, { type: "playCard", pid: "p1", uid: shGr, target: S.enemies[0].id });
  ok(S.players.p1.energy === shE0 && selectors.relicCounters(S, "p1").starShard.used === 0, "星辉碎片：无伤引爆先回 1 能并保留 +6 增伤名额", { en: S.players.p1.energy - shE0, rc: selectors.relicCounters(S, "p1").starShard });
  const shHp2 = S.enemies[1].hp;
  apply(S, { type: "playCard", pid: "p1", uid: shBk2, target: S.enemies[1].id });
  ok(S.enemies[1].hp === shHp2 - (5 + 2 * 4 + 6) && selectors.relicCounters(S, "p1").starShard.used === 1, "星辉碎片：后续破星斩正常吃到 +6 伤且计数 1/1", shHp2 - S.enemies[1].hp);
  // 星辉碎片 + 破星斩+（引信）：搭档刻印触发引信时也能吃到 +6 伤，且预览与实发一致
  S = R(["starShard"]);
  S.enemies[0].marks.p2 = 0; S.enemies[0].hp = S.enemies[0].maxHp = 200;
  const fuseCard = { uid: "c" + S.nextUid++, id: "breakStar", up: 1 };
  S.players.p1.hand.push(fuseCard);
  apply(S, { type: "playCard", pid: "p1", uid: fuseCard.uid, target: S.enemies[0].id });
  const [gBs] = giveHand(S, "p2", ["beaconShell"]);
  const pvFuse = selectors.preview(S, { type: "playCard", pid: "p2", uid: gBs, target: S.enemies[0].id });
  const fHp0 = S.enemies[0].hp;
  apply(S, { type: "playCard", pid: "p2", uid: gBs, target: S.enemies[0].id });
  ok(fHp0 - S.enemies[0].hp === 5 + 2 * 4 + 6 && pvFuse[S.enemies[0].id].dmg === fHp0 - S.enemies[0].hp, "星辉碎片+引信：触发时正常 +6 伤且预览=实发", { actual: fHp0 - S.enemies[0].hp, pv: pvFuse[S.enemies[0].id].dmg });
  // 星辉碎片 + 坠星剑穗（末段引爆）：多段末段触发引爆时也吃到 +6 伤且预览=实发
  S = R(["starShard", "fallingTassel"]);
  S.enemies[0].marks.p2 = 2; S.enemies[0].hp = S.enemies[0].maxHp = 200;
  const [ftMs] = giveHand(S, "p1", ["meteorSlash"]);
  const pvTas = selectors.preview(S, { type: "playCard", pid: "p1", uid: ftMs, target: S.enemies[0].id });
  const tHp0 = S.enemies[0].hp;
  apply(S, { type: "playCard", pid: "p1", uid: ftMs, target: S.enemies[0].id });
  ok(tHp0 - S.enemies[0].hp === 3 + (3 + 2 * RELICS.fallingTassel.lastHitDet + 6) && pvTas[S.enemies[0].id].dmg === tHp0 - S.enemies[0].hp, "星辉碎片+坠星剑穗：末段引爆 +6 伤且预览=实发", { actual: tHp0 - S.enemies[0].hp, pv: pvTas[S.enemies[0].id].dmg });
  // 星辉碎片 + 黄铜星盘一件一记
  S = R(["starShard", "brassAstrolabe"]);
  S.enemies[0].marks.p2 = 2;
  const [shBk] = giveHand(S, "p1", ["breakStar"]);
  const shHp0 = S.enemies[0].hp;
  const shEn0 = S.players.p1.energy;
  apply(S, { type: "playCard", pid: "p1", uid: shBk, target: S.enemies[0].id });
  ok(S.enemies[0].hp === shHp0 - (5 + 2 * 4 + 6) && S.players.p1.energy === shEn0 - 1 + 2, "星辉碎片：首次引爆+6伤并各自回1能（一件一记 +2 能）", { d: shHp0 - S.enemies[0].hp, en: S.players.p1.energy - shEn0 });
  // 双拍怀表：第 2 回合不抽，第 3 回合开始多抽 2 张且计次 1/1（与星尘沙漏错开）
  S = R(["tideWatch"]);
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  endBoth(S);
  ok(S.turn === 2 && S.players.p1.hand.length === RULES.handDraw && selectors.relicCounters(S, "p1").tideWatch.used === 0, "双拍怀表：第 2 回合不触发");
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  endBoth(S);
  ok(S.turn === 3 && S.players.p1.hand.length === RULES.handDraw + 2 && selectors.relicCounters(S, "p1").tideWatch.used === 1, "双拍怀表：第 3 回合多抽 2 张且计次 1/1", S.players.p1.hand.length);
  // 折光星镜：单带 +3 伤 +2 刻，且曳光转轮开局装填 2、首次射出对主目标/全体最高血敌人刻印 2
  S = R(null, ["prismLens", "tracerWheel"]);
  ok(S.players.p2.ammo === 2, "曳光转轮：开局装填 2 发", S.players.p2.ammo);
  const [plSt] = giveHand(S, "p2", ["strike"]);
  const plHp0 = S.enemies[0].hp;
  apply(S, { type: "playCard", pid: "p2", uid: plSt, target: S.enemies[0].id });
  ok(S.enemies[0].hp === plHp0 - (6 + 3) && (S.enemies[0].marks.p2 || 0) === 2, "折光星镜：首击伤害+3、刻印+2封顶", { d: plHp0 - S.enemies[0].hp, m: S.enemies[0].marks.p2 });
  // 曳光转轮：单体首次射出对主目标刻印 2（一件一记），第二次射出不再触发
  const [twShot1, twShot2] = giveHand(S, "p2", ["rapidFire", "rapidFire"]);
  S.players.p2.energy = 5;
  apply(S, { type: "playCard", pid: "p2", uid: twShot1, target: S.enemies[1].id });
  ok((S.enemies[1].marks.p2 || 0) === 2 && selectors.relicCounters(S, "p2").tracerWheel.used === 1, "曳光转轮：首次射出对主目标刻印 2 且计次 1/1", { m: S.enemies[1].marks.p2, cnt: selectors.relicCounters(S, "p2").tracerWheel });
  S.players.p2.ammo = 1;
  apply(S, { type: "playCard", pid: "p2", uid: twShot2, target: S.enemies[1].id });
  ok((S.enemies[1].marks.p2 || 0) === 2, "曳光转轮：每场只触发一次", S.enemies[1].marks.p2);
  // 曳光转轮：全体射出（玫瑰绽放）对生命最高敌人刻印 2
  S = R(null, ["tracerWheel"]);
  S.enemies[0].hp = 20; S.enemies[1].hp = 45;
  const [rbFire] = giveHand(S, "p2", ["roseBloom"]);
  S.players.p2.energy = 5;
  apply(S, { type: "playCard", pid: "p2", uid: rbFire, target: null });
  ok((S.enemies[1].marks.p2 || 0) === 2 && (S.enemies[0].marks.p2 || 0) === 0, "曳光转轮：全体射出对生命最高敌人刻印 2", S.enemies.map((e) => e.marks.p2 || 0));
  // 同频星扣：第 4 回合两人各 +1 能量；双星信标：首次引爆各抽 1 且引爆者+4 格挡
  S = R(null, null, ["twinPulse", "beacon"]);
  S.enemies[0].marks.p2 = 1;
  const [bcBk] = giveHand(S, "p1", ["breakStar"]);
  const bcH1 = S.players.p1.hand.length, bcH2 = S.players.p2.hand.length;
  apply(S, { type: "playCard", pid: "p1", uid: bcBk, target: S.enemies[0].id });
  ok(S.players.p1.block === 4 && S.players.p1.hand.length === bcH1 - 1 + 1 && S.players.p2.hand.length === bcH2 + 1, "双星信标：首次引爆各抽 1 且引爆者+4 格挡");
  for (let i = 0; i < 3; i++) { force(S, "e1", "drift"); force(S, "e2", "drift"); endBoth(S); }
  ok(S.turn === 4 && S.players.p1.energy === RULES.energy + 1 && S.players.p2.energy === RULES.energy + 1, "同频星扣：第 4 回合两人各 +1 能量");
  // 护星徽记（共鸣）：每回合第一次把伏星盖给搭档 → 被盖者 +6
  S = R(null, null, ["guardCrest"]);
  const gc = giveHand(S, "p1", ["guardStar", "guardStar"]);
  const b0 = S.players.p2.block;
  apply(S, { type: "setTrap", pid: "p1", uid: gc[0], owner: "p2" });
  apply(S, { type: "setTrap", pid: "p1", uid: gc[1], owner: "p2" });
  ok(S.players.p2.block === b0 + 6, "护星徽记：每回合第一次盖给搭档 +6", S.players.p2.block - b0);
  // 织星者棱镜（v1.7 规则改写换成「连锁」）：单体引爆牌引爆主目标的同时，其余有搭档星痕的敌人也各引爆一次
  S = R(["weaverPrism"]);
  for (const e of S.enemies) e.marks.p2 = 1;
  const [mr] = giveHand(S, "p1", ["breakStar"]);
  { const rp = apply(S, { type: "playCard", pid: "p1", uid: mr, target: S.enemies[0].id });
    ok(rp.events.filter((e) => e.type === "detonate").length === S.enemies.length, "织星者棱镜：破星斩引爆 e1，e2 也被连锁引爆", rp.events.filter((e) => e.type === "detonate").length); }
  // 坠星剑穗：多段攻击最后一段改为引爆
  S = R(["fallingTassel"]);
  const ft = S.enemies[0];
  ft.marks.p2 = 2;
  const [ms] = giveHand(S, "p1", ["meteorSlash"]);
  const fh = ft.hp;
  const rr = apply(S, { type: "playCard", pid: "p1", uid: ms, target: ft.id });
  const dt = rr.events.find((e) => e.type === "detonate");
  ok(dt && dt.layers === 2 && fh - ft.hp === 3 + 3 + 2 * RELICS.fallingTassel.lastHitDet && ft.marks.p2 === 0 && ft.marks.p1 === 2 + 1, "坠星剑穗：流星连斩第 2 段引爆 2 层（每层读数据），留回响", { d: fh - ft.hp, m: ft.marks });
  // 共鸣星核（共鸣）：本回合两人都引爆过 → 回合结束各 +4
  S = R(null, null, ["resonCore"]);
  const rc = S.enemies[0];
  rc.marks.p1 = 1; rc.marks.p2 = 1;
  const [rc1] = giveHand(S, "p1", ["breakStar"]);
  const [rc2] = giveHand(S, "p2", ["pinShot"]);
  apply(S, { type: "playCard", pid: "p1", uid: rc1, target: rc.id });
  apply(S, { type: "playCard", pid: "p2", uid: rc2, target: rc.id });
  ev = endBoth(S);
  ok(blockEv(ev, "p1", "passive").some((e) => e.delta === 4) && blockEv(ev, "p2", "passive").some((e) => e.delta === 4), "共鸣星核：两人都引爆过 → 各 +4");
  // 虫洞罗盘（共鸣）：开局两人身前各一枚星辉护符；被攻击时 12 格挡 + 抽 1，翻开后消失
  S = R(null, null, ["wormCompass"]);
  ok(S.players.p1.traps[0] && S.players.p1.traps[0].id === "starCharm" && S.players.p2.traps[0].id === "starCharm", "虫洞罗盘：开局两人各一枚星辉护符", S.players.p1.traps);
  force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
  const disc0 = S.players.p1.discard.length + S.players.p1.exhaust.length;
  ev = endBoth(S);
  const fl = ev.find((e) => e.type === "trapFlip" && e.owner === "p1");
  ok(fl && ev.some((e) => e.type === "block" && e.target === "p1" && e.delta === 12) && !ev.some((e) => e.type === "cardMove" && e.id === "starCharm"), "星辉护符：被攻击时 +12，翻开后不进任何牌堆");
  ok(S.players.p1.hand.length === 6, "星辉护符：持有者抽 1（敌方回合里抽到的留到下回合）", S.players.p1.hand.length);
  // 伊瑟之心：每回合 +1 能量
  S = R(["iseHeart"]);
  ok(S.players.p1.maxEnergy === 4 && S.players.p1.energy === 4, "伊瑟之心：每回合 4 能量");
  // 恒星余烬：星痕不减半、上限 4
  S = R(["stellarEmber"]);
  const se = S.enemies[0];
  const [sm1, sm2] = giveHand(S, "p1", ["starMark", "starMark"]);
  apply(S, { type: "playCard", pid: "p1", uid: sm1, target: se.id });
  apply(S, { type: "playCard", pid: "p1", uid: sm2, target: se.id });
  ok(se.marks.p1 === 4, "恒星余烬：你的星痕上限 4", se.marks);
  force(S, "e1", "drift"); force(S, "e2", "drift");
  endBoth(S);
  ok(se.marks.p1 === 4, "恒星余烬：你的星痕不减半", se.marks);
  // 双生星位：只能盖给搭档；被触发后回到手牌
  S = R(["twinSlots"]);
  const [ts1] = giveHand(S, "p1", ["guardStar"]);
  ok(apply(S, { type: "setTrap", pid: "p1", uid: ts1, owner: "p1" }).reason === "target", "双生星位：盖给自己 → target");
  ok(J(selectors.cardTargets(S, "p1", ts1).refs) === J(["p2"]), "cardTargets 只列搭档");
  apply(S, { type: "setTrap", pid: "p1", uid: ts1, owner: "p2" });
  force(S, "e1", "zap", "p2"); force(S, "e2", "drift");
  ev = endBoth(S);
  ok(ev.some((e) => e.type === "draw" && e.pid === "p1" && e.from === "p2#t0" && e.cards[0].uid === ts1) && S.players.p1.hand.some((c) => c.uid === ts1), "双生星位：伏星被触发后回到盖牌人手牌");
  // 半月棱镜：只消耗一半（向上取整）
  S = R(null, ["halfMoon"]);
  const hm = S.enemies[0];
  hm.marks.p1 = 5;
  const [hx2] = giveHand(S, "p2", ["pinShot"]);
  const hr = apply(S, { type: "playCard", pid: "p2", uid: hx2, target: hm.id });
  ok(hr.events.find((e) => e.type === "detonate").layers === 3 && hm.marks.p1 === 2, "半月棱镜：5 层只爆 3 层，剩 2", hm.marks);
  ok(selectors.preview(R(null, ["halfMoon"]), { type: "playCard", pid: "p2", uid: "c1", target: "e1" }) !== null, "preview 可用");
  // 星盘守望（v1.7：保留 2 张、不再少抽，数字读数据）
  S = R(["starWatch"]);
  ok(S.players.p1.hand.length === RULES.handDraw - (RELICS.starWatch.drawMinus || 0), "星盘守望：每回合照常抽牌（v1.7 去掉了少抽）", S.players.p1.hand.length);
  S.players.p1.hand = [];
  const kw = giveHand(S, "p1", ["strike", "fallingStar", "defend", "starBrand", "pinShot"]);
  force(S, "e1", "drift"); force(S, "e2", "drift");
  endBoth(S);
  ok(S.players.p1.hand.filter((c) => c.id === "fallingStar" || c.id === "starBrand").length === 2 && S.players.p1.hand.length === RELICS.starWatch.keepHand + RULES.handDraw - (RELICS.starWatch.drawMinus || 0),
    "星盘守望：回合结束自动保留费用最高的 N 张（含坠星重斩、星辰烙印），新回合照常抽", S.players.p1.hand.map((c) => c.id));
  // 开局物资与事件遗物
  S = R(["shieldCore", "energyJar"]);
  ok(S.players.p1.block === 8 && S.players.p1.energy === RULES.energy + 1, "应急护盾核 / 星辉储能瓶：第 1 回合 8 格挡、+1 能量");
  // 一次性遗物只校验仍带 once 的条目
  for (const r of Object.values(RELICS).filter((x) => x.once)) {
    const keys = Object.keys(r).filter((k) => !["id", "name", "rarity", "starter", "shared", "char", "onlyWith", "source", "fromAct", "once"].includes(k) && r[k] != null);
    ok(r.once && keys.length === 0 && /一次性/.test(selectors.relicView(r.id).text), "一次性补给：" + r.name + " 只有 once、没有战斗字段", keys);
  }
  S = R(null, null, ["fawnBell"]);
  force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
  ev = endBoth(S);
  ok(ev.some((e) => e.type === "block" && e.target === "p2" && e.delta === 4 && e.cause === "passive"), "风铃兽的羽铃：第一次有人被点名攻击，另一人 +4");
  // 全部遗物同时在场的随机对局：回放 / 增量 / 预览 / 拒绝一致
  const all = Object.keys(RELICS).filter((id) => !RELICS[id].starter);
  const mine = all.filter((id) => !RELICS[id].shared);
  const shared = all.filter((id) => RELICS[id].shared);
  const loopCards = Object.values(CARDS).filter((c) => ["lutia", "gunner", "colorless", "duo"].includes(c.char) && !c.starter).map((c) => c.id);
  const rr2 = { s: 4242 };
  const pickDeck = (base) => { const d = base.slice(); for (let i = 0; i < 14; i++) { const id = loopCards[Math.floor(rngNext(rr2) * loopCards.length)]; d.push(rngNext(rr2) < 0.3 ? { id, up: 1 } : id); } return d; };
  let n = 0, cmds = 0;
  for (const enc of ["E1", "E2", "H1", "L1", "L2", "L3", "B1"]) for (const k of [0, 1]) {
    // 两组：p1 拿前一半个人遗物 + p2 后一半；交换一次。两组都带全部共鸣遗物
    const half = Math.ceil(mine.length / 2);
    const relics = k ? { p1: mine.slice(half), p2: mine.slice(0, half), shared } : { p1: mine.slice(0, half), p2: mine.slice(half), shared };
    const base = battleConfig({ enc, seed: 70 + k, chars: { p1: "lutia", p2: "gunner" }, relics });
    const config = { ...base, decks: { p1: pickDeck(CHARACTERS.lutia.deck), p2: pickDeck(CHARACTERS.gunner.deck) } };
    const f = fuzzBattle(config, 5000 + k * 17 + enc.charCodeAt(0));
    n++; cmds += f.log.length;
    const tag = `${enc}/全遗物${k}`;
    ok(!f.replayErr, `v1.3 回放一致 ${tag}`, f.replayErr);
    ok(!f.deltaErr, `v1.3 逐事件增量自洽 ${tag}`, f.deltaErr);
    ok(!f.previewErr, `v1.3 预览 = 结算 ${tag}`, f.previewErr);
    ok(!f.incErr, `v1.3 incoming 显示版 = 规则版 ${tag}`, f.incErr);
    ok(!f.rejectErr, `v1.3 拒绝不改状态 ${tag}`, f.rejectErr);
    const r2 = replay(config, f.log);
    ok(checksum(r2.S) === checksum(f.S), `v1.3 同指令序列 checksum 全等 ${tag}`);
    ok(pureJson(f.S), `v1.3 状态纯 JSON ${tag}`);
  }
  console.log(`  v1.3 全遗物随机对局 ${n} 场、指令 ${cmds} 条`);
}

section("v1.4：新遗物（破晓剑镡 / 满膛誓约 / 双星和弦 / 双子星轨 / 信笛 / 潮汐月石 / 星图拓本 / 会员证）与奖励小池子");
{
  const R = (p1, p2, shared, enc = "E1", seed = 2, extra = {}) => mk(enc, seed, { relics: { p1: p1 || [], p2: p2 || [], shared: shared || [] }, ...extra }).state;
  const blockEv = (evs, t, cause) => evs.filter((e) => e.type === "block" && e.target === t && (!cause || e.cause === cause));
  const detEv = (evs) => evs.find((e) => e.type === "detonate");
  // 破晓剑镡：每回合第一次引爆 ≥ 3 层，每层 +3；< 3 层不触发、也不占掉本回合的那一次
  let S = R(["dawnHilt"]);
  S.enemies[0].marks.p2 = 2; S.enemies[1].marks.p2 = 4;
  let [a1, a2, a3] = giveHand(S, "p1", ["breakStar", "breakStar", "breakStar"]);   // v1.7：裂星突刺改了，用起始破星斩（每层 4）
  S.players.p1.energy = 3;
  let r = apply(S, { type: "playCard", pid: "p1", uid: a1, target: "e1" });
  ok(detEv(r.events).bonus === 2 * 4, "破晓剑镡：2 层不触发（每层 4）", detEv(r.events));
  r = apply(S, { type: "playCard", pid: "p1", uid: a2, target: "e2" });
  ok(detEv(r.events).bonus === 4 * (4 + RELICS.dawnHilt.bigDetPlus.per), `破晓剑镡：本回合第一次 ≥ 3 层 → 每层 4 + ${RELICS.dawnHilt.bigDetPlus.per}`, detEv(r.events));
  S.enemies[0].marks.p2 = 3;
  r = apply(S, { type: "playCard", pid: "p1", uid: a3, target: "e1" });
  ok(detEv(r.events).bonus === 3 * 4, "破晓剑镡：同回合第二次不再加成", detEv(r.events));
  // 满膛誓约：射出 ≥ 3 发 → 搭档 发数 × 2 格挡，目标刻印 2；2 发不触发
  S = R(null, ["fullChamber"]);
  S.players.p2.ammo = 5;
  let [f1, f2] = giveHand(S, "p2", ["rapidFire", "rapidFire"]);
  const m0 = S.enemies[0].marks.p2 || 0;
  r = apply(S, { type: "playCard", pid: "p2", uid: f1, target: "e1" });
  ok(blockEv(r.events, "p1", "passive").some((e) => e.delta === 10 && e.src === "p2") && S.enemies[0].marks.p2 === m0 + 2, "满膛誓约：射出 5 发 → 搭档 +10 格挡、目标刻印 2", [S.players.p1.block, S.enemies[0].marks]);
  S.players.p2.ammo = 2;
  r = apply(S, { type: "playCard", pid: "p2", uid: f2, target: "e2" });
  ok(!blockEv(r.events, "p1", "passive").length, "满膛誓约：2 发不触发（门槛 3）");
  // 双星和弦：每回合第一次引爆 ≥ 3 层搭档星痕 → 两人各 +3 格挡、各抽 1
  S = R(null, null, ["resonChord"]);
  S.enemies[0].marks.p1 = 3; S.enemies[1].marks.p1 = 3;
  let [p1a, p1b] = giveHand(S, "p2", ["pinShot", "pinShot"]);
  let h1 = S.players.p1.hand.length, h2 = S.players.p2.hand.length;
  r = apply(S, { type: "playCard", pid: "p2", uid: p1a, target: "e1" });
  { const ch = RELICS.resonChord.bigDetBoth, cd = ch.draw || 0; ok(blockEv(r.events, "p1", "passive").some((e) => e.delta === ch.block) && blockEv(r.events, "p2", "passive").some((e) => e.delta === ch.block)
    && S.players.p1.hand.length === h1 + cd && S.players.p2.hand.length === h2 - 1 + cd, `双星和弦：大爆 → 两人各 +${ch.block} 格挡、各抽 ${cd}`); }
  h1 = S.players.p1.hand.length;
  r = apply(S, { type: "playCard", pid: "p2", uid: p1b, target: "e2" });
  ok(!blockEv(r.events, "p1", "passive").length && S.players.p1.hand.length === h1, "双星和弦：同回合第二次不触发");
  S = R(null, null, ["resonChord"]);
  S.enemies[0].marks.p1 = 2;
  [p1a] = giveHand(S, "p2", ["pinShot"]);
  r = apply(S, { type: "playCard", pid: "p2", uid: p1a, target: "e1" });
  ok(!blockEv(r.events, "p1", "passive").length, "双星和弦：2 层不触发");
  // 双子星轨：每回合第一次对拍，回响 = 被引爆的层数；第二次回响照常 1
  S = R(null, null, ["twinOrbit"]);
  S.enemies[0].marks.p1 = 4; S.enemies[1].marks.p1 = 2;
  [p1a, p1b] = giveHand(S, "p2", ["pinShot", "pinShot"]);
  apply(S, { type: "playCard", pid: "p2", uid: p1a, target: "e1" });
  ok(S.enemies[0].marks.p2 === 4 && !S.enemies[0].marks.p1, "双子星轨：第一次对拍，回响 4 层（= 被引爆的层数）", S.enemies[0].marks);
  apply(S, { type: "playCard", pid: "p2", uid: p1b, target: "e2" });
  ok(S.enemies[1].marks.p2 === 1, "双子星轨：同回合第二次回响照常 1 层", S.enemies[1].marks);
  let ev;   // 牧风人的信笛 v1.7 改成一次性补给（见上），这里不再测伏星翻开多抽
  // 潮汐月石：第 3 个己方回合两人各 +1 能量、各抽 1
  S = R(null, null, ["tideStone"]);
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  endBoth(S);
  ok(S.turn === 2 && S.players.p1.energy === RULES.energy && S.players.p1.hand.length === RULES.handDraw, "潮汐月石：第 2 回合不触发");
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  endBoth(S);
  ok(S.turn === 3 && S.players.p1.energy === RULES.energy + 1 && S.players.p2.energy === RULES.energy + 1 && S.players.p1.hand.length === RULES.handDraw + 1 && S.players.p2.recvE === 0,
    "潮汐月石：第 3 回合两人各 +1 能量、各抽 1（不计输送）", [S.players.p1.energy, S.players.p1.hand.length]);
  // 星图拓本：联动牌置顶 + 首回合多抽 1
  {
    const base = battleConfig({ enc: "E1", seed: 3, chars: { p1: "lutia", p2: "gunner" }, firstBattle: true, relics: { p1: ["starHairpin", "starAtlas"], p2: ["tracerWheel"] } });
    const base0 = battleConfig({ enc: "E1", seed: 3, chars: { p1: "lutia", p2: "gunner" }, firstBattle: true, relics: { p1: ["starHairpin"], p2: ["tracerWheel"] } });
    ok(createBattle(base).state.players.p1.hand.length === createBattle(base0).state.players.p1.hand.length + 1, "星图拓本：首回合多抽 1 张");
  }
  // 商店专属池 / 事件遗物不进随机池；会员证只是局内字段
  const shop = relicPoolIds(["lutia", "gunner"], { shop: true });
  const pool = relicPoolIds(["lutia", "gunner"]);
  ok(J(shop) === J(["starAtlas", "memberCard"]) && !pool.includes("starAtlas") && !pool.includes("windFlute") && !pool.includes("tideStone"), "商店专属池只有星图拓本、会员证；事件遗物不进随机池", shop);
  ok(pool.includes("dawnHilt") && !relicPoolIds(["gunner", "nova"]).includes("dawnHilt") && !relicPoolIds(["lutia", "nova"]).includes("fullChamber"), "角色专属：破晓剑镡只给有露缇亚的队伍，满膛誓约只给有菲尔的队伍");
  ok(/−20%/.test(selectors.relicView("memberCard").text), "会员证文案", selectors.relicView("memberCard").text);
  // 奖励：通用 / 双人小池子（< 3 张）也能出稀有 / 罕见（v1.4 前永远回落）
  const seenIds = new Set();
  const rr = { s: 99 };
  for (let i = 0; i < 400; i++) for (const c of rollCardReward({ char: "lutia", deck: CHARACTERS.lutia.deck, battleNo: 8, eliteCleared: true, kind: "elite", rarePity: 10 }, rr, { sources: { char: 0, colorless: 50, duo: 50 } }).cards) seenIds.add(c.id);
  ok(["rewind", "coreOverload", "crossDet", "twinBarrier", "purify"].every((id) => seenIds.has(id)), "通用稀有、双人稀有、净化星辉能出现在奖励里", [...seenIds]);
  // 诅咒 curse1：不能打出（拒绝 unplayable、状态不动）；回合结束在手失去 1 生命，不会因此倒下；不进任何池
  S = R();
  const [cu] = giveHand(S, "p1", ["curse1"]);
  const before = checksum(S);
  r = apply(S, { type: "playCard", pid: "p1", uid: cu, target: null });
  ok(!r.ok && r.reason === "unplayable" && checksum(S) === before && !selectors.canPlay(S, "p1", cu).ok, "诅咒：不能打出，拒绝不改状态", r.reason);
  ok(/不能打出/.test(selectors.cardView(S, "p1", cu).text) && CARDS.curse1.kw.includes("unplayable") && KEYWORDS.unplayable, "诅咒：卡面与关键词", selectors.cardView(S, "p1", cu).text);
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  const hp0 = S.players.p1.hp;
  ev = endBoth(S);
  ok(S.players.p1.hp === hp0 - 1 && ev.some((x) => x.type === "damage" && x.target === "p1" && x.cause === "curse" && x.hpLoss === 1), "诅咒：回合结束在手失去 1 生命", [hp0, S.players.p1.hp]);
  S = R();
  giveHand(S, "p1", ["curse1"]);
  S.players.p1.hp = 1;
  for (const k of ["e1", "e2"]) force(S, k, "drift");
  endBoth(S);
  ok(S.players.p1.hp === 1 && !S.players.p1.down, "诅咒：生命 1 时不会因此倒下");
  ok(!["lutia", "gunner", "colorless", "duo"].some((k) => cardPool(k).includes("curse1")), "诅咒不进任何奖励池");
  // 预览分解（v1.4.1，制作人截图：玫瑰连发）：3 × 5 段（目标有任意星痕 +1 段）+ 折光星镜 3 = 18
  S = R(null, ["prismLens"]);
  S.enemies[0].marks.p1 = 1; S.enemies[0].block = 0;
  const [rz] = giveHand(S, "p2", ["roseRapid"]); S.players.p2.energy = 3;
  const pz = selectors.preview(S, { type: "playCard", pid: "p2", uid: rz, target: "e1" }).e1;
  const rose = CARDS.roseRapid, roseHits = rose.hits + rose.plusHitIfMarked;
  const roseTotal = rose.dmg * roseHits + 3;
  ok(pz.hpLoss === roseTotal && pz.calc === `${rose.dmg} × ${roseHits} 段（目标有任意星痕 +1 段） + 折光星镜 3 = ${roseTotal}` && pz.parts.reduce((s, x) => s + x.v, 0) === roseTotal, "玫瑰连发预览分解与实际卡表的每段面板、标记加段和折光星镜一致", pz.calc);
  S.players.p2.str = 2; S.players.p2.weak = 1; S.enemies[0].vuln = 1; S.enemies[0].block = 5;
  const pz2 = selectors.preview(S, { type: "playCard", pid: "p2", uid: rz, target: "e1" }).e1;
  ok(pz2.parts.reduce((s, x) => s + x.v, 0) === pz2.dmg && pz2.dmg - pz2.blocked - pz2.overkill === pz2.hpLoss && /力量/.test(pz2.calc) && /虚弱/.test(pz2.calc) && /易伤/.test(pz2.calc) && /格挡挡掉 5/.test(pz2.calc), "预览分解：力量 / 虚弱 / 易伤 / 格挡逐项列出且求和", pz2.calc);
  S = R(["crystalBracer"]);
  const [hg] = giveHand(S, "p1", ["haloGuard"]);
  const pb = selectors.preview(S, { type: "playCard", pid: "p1", uid: hg, target: "p1" }).p1;
  const hgB = CARDS.haloGuard.blockAny, brB = RELICS.crystalBracer.firstBlockPlus;   // v1.7：数字从卡表 / 遗物表读（身前没有伏星时不加）
  ok(pb.blockGain === hgB + brB && pb.blockCalc === `星盘光环 ${hgB} + 晶簇护腕 ${brB} = ${hgB + brB} 格挡`, "预览分解：格挡来源（卡 + 晶簇护腕）", pb.blockCalc);
  // 遗物图标键：每件遗物都有，且都是页面重设计 icons.js 里已有的键（新键先写进图标需求清单，不在这里乱填）
  const ICON_KEYS = ["energy", "coin", "deck", "draw", "discard", "exhaust", "relic", "hp", "frag", "hand", "mark", "engrave", "det", "trap", "block", "burn", "echo", "soul", "revive",
    "ammo", "load", "fire", "retain", "transfer", "link", "taunt", "thorns", "fixedAim", "str", "weak", "vuln", "clog", "plating", "lock", "resonance"];
  // v1.4.1 起始伏星按角色分开：露缇亚 誓约星盾（守护 + 给攻击者刻印）、菲尔 火力掩护（v2：搭档出手后跟射同一目标 + 装填，不等谁挨打）
  ok(CHARACTERS.lutia.deck.includes("vowShield") && CHARACTERS.gunner.deck.includes("overwatch") && !CHARACTERS.lutia.deck.includes("guardStar") && !CHARACTERS.gunner.deck.includes("guardStar"), "起始伏星：露缇亚誓约星盾、菲尔火力掩护");
  {
    // v2（制作人 2026-11-21 第二次："菲尔怎么还是替人格挡"）：菲尔的全部伏星（起始 + 卡池，含升级版）——触发条件不是"被攻击"，效果里没有格挡 / 改向
    const fil = Object.keys(CARDS).filter((id) => CARDS[id].char === "gunner" && CARDS[id].type === "trap");
    const bad = fil.filter((id) => [CARDS[id], CARDS_UP[id]].some((c) => { const T = c.trap, f = T.fallback; return /^attacked/.test(T.when) || T.block || T.blockBoth || T.byBlock || T.redirect || (f && (typeof f === "number" || f.block || f.blockBoth || f.byBlock)); }));
    ok(fil.length >= 4 && bad.length === 0, `菲尔的伏星（${fil.length} 张）不靠"被攻击"触发、不给格挡、不改向`, bad);
  }
  ok(["lutia", "gunner"].every((k) => CHARACTERS[k].deck.filter((id) => CARDS[id].block || CARDS[id].blockAny || (CARDS[id].trap && CARDS[id].trap.block)).length >= 4), "起始牌组至少 4 张防御类（知识库：防御张数极敏感）");
  // Q11：第一场不出现火——两人起始牌组与起始遗物都不带灼烧
  ok(["lutia", "gunner"].every((k) => CHARACTERS[k].deck.every((id) => !CARDS[id].kw.includes("burn")) && !Object.keys(RELICS[CHARACTERS[k].relic]).some((f) => /burn/i.test(f))), "Q11：起始牌组与起始遗物都不带灼烧");
  {
    let burned = 0;
    const T = CARDS.overwatch.trap;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const B = createBattle(battleConfig({ enc: "E1", seed, chars: { p1: "lutia", p2: "gunner" }, firstBattle: true })).state;
      const [ow] = giveHand(B, "p2", ["overwatch"]);
      const [st] = giveHand(B, "p1", ["strike"]);
      apply(B, { type: "setTrap", pid: "p2", uid: ow, owner: "p1" });
      const a0 = B.players.p2.ammo, hp0 = B.enemies[0].hp;
      const pv = selectors.preview(B, { type: "playCard", pid: "p1", uid: st, target: "e1" });
      const ev = apply(B, { type: "playCard", pid: "p1", uid: st, target: "e1" }).events;
      if (ev.some((x) => x.type === "status" && x.key === "burn")) burned++;
      const fl = ev.find((x) => x.type === "trapFlip" && x.id === "overwatch");
      const shot = ev.find((x) => x.type === "damage" && x.target === "e1" && x.kind === "thorns" && x.src === "p2");
      ok(fl && fl.cause === "trigger" && fl.owner === "p1" && fl.src === "e1" && shot && shot.amount === T.shot && B.players.p2.ammo === a0 + T.load && !ev.some((x) => x.type === "block"),
        `火力掩护：盖给搭档，搭档出手后菲尔朝同一目标补 ${T.shot}、装填 ${T.load}、没有格挡 seed${seed}`, [hp0, B.enemies[0].hp, a0, B.players.p2.ammo]);
      ok(pv && pv.e1 && pv.e1.hpLoss === hp0 - B.enemies[0].hp && pv.e1.dmg >= T.shot + CARDS.strike.dmg, `火力掩护：出手预览里已含跟射的伤害 seed${seed}`, [pv && pv.e1, hp0 - B.enemies[0].hp]);
    }
    ok(burned === 0, "第一场火力掩护不产生灼烧", burned);
    // 盖给自己：自己下一张攻击牌后跟射；敌方回合挨打不会翻开（不再是"被攻击时"）
    const B = createBattle(battleConfig({ enc: "E1", seed: 3, chars: { p1: "lutia", p2: "gunner" } })).state;
    const [ow] = giveHand(B, "p2", ["overwatch"]);
    apply(B, { type: "setTrap", pid: "p2", uid: ow, owner: "p2" });
    force(B, "e1", "zap", "p2"); force(B, "e2", "zap", "p2");
    const evE = endBoth(B);
    const D = CARDS.overwatch.trap.dawn;
    ok(!evE.some((x) => x.type === "trapFlip" && x.id === "overwatch" && x.cause !== "dawn"), "火力掩护：身前角色挨打时不翻开", evE.filter((x) => x.type === "trapFlip"));
    ok(evE.some((x) => x.type === "trapFlip" && x.id === "overwatch" && x.cause === "dawn") && !B.players.p2.traps.some((t) => t && t.id === "overwatch") && B.players.p2.ammo >= D.load,
      `v1.9 火力掩护：这回合没出手 → 下回合开局兑现（装填 ${D.load}、抽 ${D.draw}）`, evE.filter((x) => x.type === "trapFlip"));
    const [r2] = giveHand(B, "p2", ["strike"]);
    const tg = B.enemies.find((e) => e.alive).id;
    const ev2 = apply(B, { type: "playCard", pid: "p2", uid: r2, target: tg }).events;
    ok(!ev2.some((x) => x.type === "trapFlip" && x.id === "overwatch"), "火力掩护：开局兑现过了，之后出手不再跟射（二选一）");
  }
  {
    // 焰弹追射：同一目标受伤 + 灼烧（v2）
    const B = createBattle(battleConfig({ enc: "E1", seed: 2, chars: { p1: "lutia", p2: "gunner" } })).state;
    const [fc] = giveHand(B, "p2", ["flameCurtain"]);
    const [st] = giveHand(B, "p1", ["strike"]);
    apply(B, { type: "setTrap", pid: "p2", uid: fc, owner: "p1" });
    const ev = apply(B, { type: "playCard", pid: "p1", uid: st, target: "e2" }).events;
    const T = CARDS.flameCurtain.trap;
    ok(ev.some((x) => x.type === "damage" && x.target === "e2" && x.kind === "thorns" && x.amount === T.shot) && B.enemies[1].burn === T.shotBurn, `焰弹追射：搭档出手后同一目标受 ${T.shot}、灼烧 ${T.shotBurn}`, [B.enemies[1].burn]);
  }
  {
    // 预判射击：敌方回合开始时（敌人出手前、灼烧之前）朝意图伤害最高的敌人开一枪，装填 1；盖在谁身前都一样
    const B = createBattle(battleConfig({ enc: "E1", seed: 4, chars: { p1: "lutia", p2: "gunner" } })).state;
    const [sf] = giveHand(B, "p2", ["sideFire"]);
    apply(B, { type: "setTrap", pid: "p2", uid: sf, owner: "p1" });
    force(B, "e1", "drift"); force(B, "e2", "zap", "p1");
    const a0 = B.players.p2.ammo, T = CARDS.sideFire.trap;
    const ev = endBoth(B);
    const iF = ev.findIndex((x) => x.type === "trapFlip" && x.id === "sideFire"), iS = ev.findIndex((x) => x.type === "damage" && x.kind === "thorns" && x.src === "p2");
    const iAtk = ev.findIndex((x) => x.type === "enemyAct");
    ok(iF >= 0 && ev[iF].src === "e2" && iS > iF && ev[iS].target === "e2" && ev[iS].amount === T.snipe && (iAtk < 0 || iS < iAtk) && !T.load && a0 >= 0,
      `预判射击：敌人出手前打意图伤害最高的敌人 ${T.snipe}（v1.9 不再装填）`, ev.slice(Math.max(0, iF - 1), iF + 4).map((x) => x.type + ":" + (x.target || x.id || "")));
    ok(!ev.some((x) => x.type === "trapFlip" && x.id === "sideFire" && x.cause === "fallback"), "预判射击：必定触发，没有兜底");
  }
  {
    // 援护 notFor ['gunner']（主管 2026-11-21）：菲尔的奖励池不出、不能送 / 买 / 交给她；露缇亚照常
    const all = { tiers: ["T0", "T1a", "T1b", "T2", "T3"] };
    ok(!cardPool("duo", { ...all, for: "gunner" }).includes("cover") && cardPool("duo", { ...all, for: "lutia" }).includes("cover") && cardPool("duo", all).includes("cover"), "援护：菲尔的双人池里没有，露缇亚有（不传 for 逐位不变）");
    ok(!canTransfer("cover", "gift", "gunner").ok && !canTransfer("cover", "buy", "gunner").ok && canTransfer("cover", "gift", "lutia").ok && canTransfer("cover", "gift").ok, "援护：不能送 / 代买给菲尔，给露缇亚可以", canTransfer("cover", "gift", "gunner"));
    let hitG = 0, hitL = 0;
    for (let i = 0; i < 3000; i++) for (const ch of ["gunner", "lutia"]) {
      const r = rollCardReward({ char: ch, deck: [], battleNo: 9, eliteCleared: true, kind: "elite", seen: Object.keys(KEYWORDS) }, { s: 7919 * (i + 1) + (ch === "gunner" ? 1 : 2) });
      if (r.cards.some((c) => c.id === "cover")) { if (ch === "gunner") hitG++; else hitL++; }
    }
    ok(hitG === 0 && hitL > 0, `援护：菲尔 3000 屏奖励出现 0 次，露缇亚 ${hitL} 次`, [hitG, hitL]);
  }
  ok(Object.keys(RELICS).every((id) => ICON_KEYS.includes(RELIC_ICONS[id])) && Object.keys(RELIC_ICONS).every((id) => RELICS[id]), "遗物图标：每件都有、键都在 icons.js 里", Object.keys(RELICS).filter((id) => !ICON_KEYS.includes(RELIC_ICONS[id])));
}

/* ======================================================================
 * 首领星位盘 + 合体技（src/core/constellation.js；design/星座与合体技_v1.md）
 * ====================================================================== */
section("星位盘：点亮规则 / 连星 / 每回合上限 / 熄灭 / 合体技 / 预览 / 回放");
{
  const B1 = (seed = 1) => createBattle({ seed, enc: "B1", decks: STARTER_DECK, sim: { startPhase2: true } }).state;
  const ix = (S, id) => ENEMIES[S.const.src].constellation.slots.findIndex((s) => s.id === id);
  const litOf = (S) => S.const.lit.map((l) => (l ? l.by : "-")).join("");
  const boss = (S) => S.enemies.find((e) => e.id === S.const.eid);
  let S = B1();
  ok(S.const && S.const.id === "iseMoons" && S.const.lit.every((l) => l === null) && pureJson(S.const), "伊瑟阶段二开盘：双月盘全暗、纯 JSON", S.const);
  ok(createBattle({ seed: 1, enc: "B1", decks: STARTER_DECK }).state.const === null, "伊瑟阶段一没有星位盘（state.const = null）");
  ok(mk("E1").state.const === null, "普通战没有星位盘");
  // 点亮：1 费牌 → 同费用的未亮星位，成出牌者颜色
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  const [a1, a2, a3] = giveHand(S, "p1", ["strike", "strike", "fallingStar"]);
  let r = apply(S, { type: "playCard", pid: "p1", uid: a1, target: "e1" });
  const L1 = r.events.find((e) => e.type === "constLight");
  ok(L1 && L1.slot === ix(S, "o1") && L1.by === "p1" && L1.cause === "card", "打 1 费牌点亮 o1（所在连星最接近成立、星位顺序靠前）", L1);
  apply(S, { type: "playCard", pid: "p1", uid: a2, target: "e1" });
  ok(S.const.lit[ix(S, "o2")] && S.const.lit[ix(S, "o2")].by === "p1", "第二张 1 费牌点亮 o2（同一连星还缺的星位）", litOf(S));
  // 一个人连不出：上弦最后一颗（o3，2 费）不能由 p1 点亮 → 改点 o6
  r = apply(S, { type: "playCard", pid: "p1", uid: a3, target: "e1" });
  const L3 = r.events.find((e) => e.type === "constLight");
  ok(L3 && L3.slot === ix(S, "o6") && !S.const.lit[ix(S, "o3")], "最后一颗只能由缺的颜色点亮：p1 的 2 费牌跳过 o3、点亮 o6", { L3, lit: litOf(S) });
  // 搭档补上 → 上弦成立：压制 1 层、上弦熄灭、计数 +1
  S.enemies[0].block = 0;
  const [b1] = giveHand(S, "p2", ["fallingStar"]);
  const hint = selectors.starHint(S, "p2", b1);
  ok(hint && hint.slot === ix(S, "o3") && hint.forms.includes("waxing"), "starHint：p2 的 2 费牌会点亮 o3 并连成上弦", hint);
  const sp = selectors.starPreview(S, { type: "playCard", pid: "p2", uid: b1, target: "e1" });
  r = apply(S, { type: "playCard", pid: "p2", uid: b1, target: "e1" });
  const F = r.events.find((e) => e.type === "constForm");
  ok(F && F.shape === "waxing" && J(F.by) === J(["p1", "p2"]) && F.formed === 1 && !F.unlocked, "两色补齐 → 连星「上弦」成立", F);
  ok(sp && J(sp.lights.map((l) => l.slot)) === J(r.events.filter((e) => e.type === "constLight").map((e) => e.slot)) && sp.forms.length === 1, "starPreview = 结算（点亮的星位与连星）", sp);
  ok(boss(S).suppressed === 1 && r.events.some((e) => e.type === "status" && e.key === "suppressed" && e.value === 1), "连星效果：压制 1 层（发 status）");
  ok(!S.const.lit[ix(S, "o1")] && !S.const.lit[ix(S, "o2")] && !S.const.lit[ix(S, "o3")] && S.const.lit[ix(S, "o6")], "成立的连星熄灭，其余亮星保留", litOf(S));
  // 压制让门扉冲击减半（意图显示即时变化），出手后压制清零
  force(S, "e1", "gate");
  ok(boss(S).intent.dmg === Math.floor(ENEMIES.ise.moves.gate.dmg / 2) && boss(S).intent.extra.includes("constHalf"), "门扉冲击意图减半（星座减半）", boss(S).intent);
  // 每回合上限：同回合再补满下弦也不成立（亮着留到熄灭）
  S.const.lit[ix(S, "o4")] = { by: "p2", age: 0 }; S.const.lit[ix(S, "o5")] = { by: "p2", age: 0 };
  const [b2] = giveHand(S, "p1", ["fallingStar"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: b2, target: "e1" });
  ok(!r.events.some((e) => e.type === "constForm") && S.const.formed === 1, "每回合至多 1 个连星：第二个补满了也不成立", litOf(S));
  // 敌方回合开始：亮星熄灭、本回合计数清零；门扉冲击打完压制清零
  const evE = endBoth(S);
  ok(evE.some((e) => e.type === "constReset") && S.const.lit.every((l) => !l) && S.const.turn.length === 0, "敌方回合开始全盘熄灭", litOf(S));
  ok(boss(S).suppressed === 0, "被压的那一招出手后压制清零");
  // 合体技：解锁前拒绝；第 2 个连星解锁
  S = B1(2);
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "comboLocked", "合体技没解锁：拒绝 comboLocked");
  ok(selectors.check(S, { type: "combo", pid: "p1", on: true }).reason === "comboLocked", "check 与 apply 同因");
  ok(apply(S, { type: "combo", pid: "p1" }).reason === "badCmd" && apply(S, { type: "combo", pid: "p1", on: true, x: 1 }).reason === "badCmd", "合体指令缺 on / 多余字段 = badCmd");
  S.const.formed = 1;
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  S.const.lit[ix(S, "o1")] = { by: "p1", age: 0 }; S.const.lit[ix(S, "o4")] = { by: "p2", age: 0 };
  S.enemies[0].marks.p2 = 2;
  const [d1] = giveHand(S, "p1", ["breakStar"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: d1, target: "e1" });
  const Fu = r.events.find((e) => e.type === "constForm");
  ok(r.events.some((e) => e.type === "constLight" && e.cause === "det" && e.slot === ix(S, "c")), "引爆点亮中心「爆」位（同一张牌的费用星位另算）", r.events.filter((e) => e.type === "constLight"));
  ok(Fu && Fu.shape === "full" && Fu.formed === 2 && Fu.unlocked && S.const.unlocked, "第 2 个连星（满月）→ 合体技解锁", Fu);
  ok(boss(S).ward <= RULES.ward.pct - RULES.ward.step && boss(S).ward >= RULES.ward.min && S.const.tally && S.const.tally.p1 + S.const.tally.p2 > 0, "v1.8：连星削了星障（至少一档、不低于最低档），配色记了账", { ward: boss(S).ward, tally: S.const.tally });
  // 伊瑟（第一幕）：不耗能量；一人按下等搭档；取消；两人按下发动
  const e0 = S.players.p1.energy;
  r = apply(S, { type: "combo", pid: "p1", on: true });
  ok(r.ok && S.const.ready.p1 && !S.const.used && S.players.p1.energy === e0 && r.events.some((e) => e.type === "comboReady"), "一人按下：记下、等搭档（第一幕不耗能量）");
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "badCmd", "重复按下 = badCmd");
  ok(apply(S, { type: "combo", pid: "p1", on: false }).ok && !S.const.ready.p1, "取消按下");
  apply(S, { type: "combo", pid: "p1", on: true });
  const KD0 = RULES.comboKinds[comboKindOf(S, S.const)];   // v1.8：按本场连星配色换招（倍率 × 幕比例）
  const hp0 = boss(S).hp, want = Math.floor(boss(S).maxHp * RULES.comboPct[1] * KD0.mul);   // 合体技比例按幕取（RULES.comboPct）
  r = apply(S, { type: "combo", pid: "p2", on: true });
  const fire = r.events.find((e) => e.type === "comboFire"), dmg = r.events.find((e) => e.type === "damage" && e.cause === "combo");
  ok(fire && J(fire.by) === J(["p1", "p2"]) && fire.name === "双星启门" && fire.dmg === want, "两人都按下 → 合体技发动（comboFire 带 by / name / dmg）", fire);
  ok(dmg && dmg.amount === want && boss(S).hp === hp0 - want && S.const.used && S.stats.combo === 1, `合体技伤害 = 阶段二最大生命 × 22% × 招式倍率（${want}）`, { hp0, hp: boss(S).hp });
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "used", "合体技每场 1 次：再按 = used");
  // 星魂视为已按下
  S = B1(3);
  Object.assign(S.const, { formed: 2, unlocked: true });
  S.players.p2.down = true; S.players.p2.hp = 0;
  r = apply(S, { type: "combo", pid: "p1", on: true });
  ok(r.events.some((e) => e.type === "comboFire") && J(r.events.find((e) => e.type === "comboFire").by) === J(["p1"]), "搭档是星魂：存活的一方按下就发动");
  ok(apply(B1(3), { type: "combo", pid: "p2", on: true }).reason === "comboLocked", "星魂 / 没解锁一律先报 comboLocked（校验顺序）");
  // 第二幕（衡）：付 1 能量、取消退回、能量不够拒绝；清格挡与力量
  const U = () => createBattle({ seed: 1, encDef: { tier: "boss", act: 2, list: [["hengUnion", 0]] }, decks: STARTER_DECK }).state;
  S = U();
  ok(S.const && S.const.id === "hengScale" && S.act === 2, "合衡生成即开天秤盘；遭遇 act 2", { id: S.const && S.const.id, act: S.act });
  Object.assign(S.const, { formed: 2, unlocked: true });
  const en0 = S.players.p1.energy;
  apply(S, { type: "combo", pid: "p1", on: true });
  ok(S.players.p1.energy === en0 - 1, "第二幕合体技：按下付 1 能量");
  apply(S, { type: "combo", pid: "p1", on: false });
  ok(S.players.p1.energy === en0, "取消退回能量");
  S.players.p2.energy = 0;
  ok(apply(S, { type: "combo", pid: "p2", on: true }).reason === "energy", "能量不够：拒绝 energy");
  S.players.p2.energy = 3;
  boss(S).block = 12; boss(S).str = 2;
  apply(S, { type: "combo", pid: "p1", on: true });
  const wantU = Math.floor(boss(S).maxHp * RULES.comboPct[2] * RULES.comboKinds[comboKindOf(S, S.const)].mul);
  r = apply(S, { type: "combo", pid: "p2", on: true });
  ok(boss(S).block === 0 && boss(S).str === 0 && r.events.some((e) => e.type === "blockReset") && boss(S).hp === boss(S).maxHp - wantU, `天平归零：清格挡、清力量、${wantU} 伤害`, { blk: boss(S).block, str: boss(S).str, hp: boss(S).hp });
  // 天秤盘：按类型点亮；摆平（同回合两盘都成立）不受每回合上限，压制叠 2 层 → 倾覆 ×0.25
  S = U();
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  const iy = (id) => ix(S, id);
  S.const.lit[iy("l0")] = { by: "p1", age: 0 }; S.const.lit[iy("l1")] = { by: "p2", age: 0 };
  S.const.lit[iy("r1")] = { by: "p1", age: 0 }; S.const.lit[iy("r2")] = { by: "p2", age: 0 };
  const [h1] = giveHand(S, "p1", ["strike"]), [h2] = giveHand(S, "p2", ["defend"]);
  const rA = apply(S, { type: "playCard", pid: "p1", uid: h1, target: S.const.eid });
  ok(rA.events.some((e) => e.type === "constLight" && e.slot === iy("l2")) && rA.events.some((e) => e.type === "constForm" && e.shape === "left"), "攻击牌点亮左盘「日」→ 左盘成立", rA.events.filter((e) => /const/.test(e.type)));
  const rB = apply(S, { type: "playCard", pid: "p2", uid: h2, target: null });
  const fB = rB.events.find((e) => e.type === "constForm");
  ok(fB && fB.shape === "right" && fB.twin && boss(S).suppressed === 2 && S.const.formed === 2 && S.const.unlocked === (2 >= RULES.comboAt[2]), "非攻击牌补齐右盘「夜」→ 摆平：不受每回合 1 次限制、压制 2 层、算 2 个连星（第二幕第 RULES.comboAt[2] 个才解锁）", fB);
  ok(selectors.constellationView(S).comboAt === RULES.comboAt[2] && RULES.comboAt[1] === 2, "合体技解锁数按幕取（第一幕 2、第二幕 RULES.comboAt[2]）", RULES.comboAt);
  force(S, S.const.eid, "topple");
  ok(boss(S).intent.dmg === 4, "压制 2 层：天平倾覆 16 × 0.25 = 4", boss(S).intent);
  // 衡（阶段一）：影缚打日衡没点的那一人；天平；日夜交错减半；孤秤；两半倒下 → 合衡（溢出结转、喘息）
  S = createBattle({ seed: 4, enc: "B2", decks: STARTER_DECK }).state;
  const sun = S.enemies[0], moon = S.enemies[1];
  ok(sun.key === "hengSun" && moon.key === "hengMoon" && S.const === null, "B2 开局：日衡 + 夜衡、没有星位盘");
  ok(sun.intent.target && moon.intent.target && sun.intent.target !== moon.intent.target, "影缚打日衡这回合没点名的那一人", [sun.intent, moon.intent]);
  sun.tdmg = 30; moon.tdmg = 0;
  const evT = endBoth(S);
  const BAL = ENEMIES.hengSun.balance;   // 数值从数据读（第二幕首领岗校准过：gap 25、倾斜 +2）
  ok(evT.some((e) => e.type === "status" && e.target === moon.id && e.key === "nextPlus" && e.value === BAL.plus) && evT.some((e) => e.type === "block" && e.target === moon.id && e.delta === BAL.block), `天平：一半受伤 ≥ 另一半 ${BAL.ratio} 倍且多 ${BAL.gap} → 另一半 ${BAL.block} 格挡 + 倾斜（下一招 +${BAL.plus}）`);
  S = createBattle({ seed: 4, enc: "B2", decks: STARTER_DECK }).state;
  force(S, "e1", "cross", "p1");
  const CR = ENEMIES.hengSun.moves.cross;
  ok(S.enemies[0].intent.dmg === CR.dmg && S.enemies[0].intent.charged, `日夜交错 ${CR.dmg}（蓄力）`);
  S.enemies[0].tdmg = CR.halveIfBothHit - 1; S.enemies[1].tdmg = CR.halveIfBothHit; touch(S);
  ok(S.enemies[0].intent.dmg === CR.dmg, "两半有一半差 1 点没到线 → 不减半（边界）", S.enemies[0].intent);
  S.enemies[0].tdmg = CR.halveIfBothHit; touch(S);
  ok(S.enemies[0].intent.dmg === Math.floor(CR.dmg / 2), `两半各受 ≥ ${CR.halveIfBothHit} → 日夜交错减半`, S.enemies[0].intent);
  hurtEnemy(S, S.enemies[0], 999);
  ok(!S.enemies[0].alive && S.enemies[1].str === 3 && S.phase === "player", "孤秤：一半先倒下，另一半 +3 力量");
  hurtEnemy(S, S.enemies[1], S.enemies[1].hp + 30);
  const un = S.enemies.find((e) => e.key === "hengUnion");
  ok(un && un.alive && un.hp === un.maxHp - 30 && un.intent && un.intent.move === "awaken" && S.phase === "player", "两半都倒下 → 合衡（溢出 30 结转，先喘息一回合）", un && { hp: un.hp, max: un.maxHp, it: un.intent });
  ok(S.const && S.const.id === "hengScale" && S.const.eid === un.id, "合衡带天秤盘开盘");
  const evW = endBoth(S);
  ok(!evW.some((e) => e.type === "damage" && (e.target === "p1" || e.target === "p2") && e.kind === "attack"), "喘息回合不攻击（R7）");
  // 孤秤的最坏单回合（条件成长，worstStr 查不到）：打死一半、另一半 +3 力量跑满 24 回合 ≤ 第二幕首领上限
  for (const kill of [0, 1]) {
    const { state: Sx } = createBattle({ seed: 0, enc: "B2", decks: STARTER_DECK, rng: { s: 1 }, hp: { p1: 1e9, p2: 1e9 }, rules: { maxTurns: 24, revealBoth: true } });
    hurtEnemy(Sx, Sx.enemies[kill], 9999);
    let g = 0; while (Sx.phase === "player" && g++ < 100) endBoth(Sx);
    ok(Sx.stats.capBreaches === 0 && Sx.stats.peak <= RULES.actChargedCaps[2].boss, `红线 2：B2 孤秤（${kill ? "夜衡" : "日衡"}先倒）最坏单回合单人 ${Sx.stats.peak} ≤ 蓄力上限 ${RULES.actChargedCaps[2].boss}`, Sx.stats.peak);
  }
  // 随机对局：伊瑟阶段二 / 合衡开局（随机合法指令含合体按钮）；回放 / 增量 / 预览 / 拒绝 / 校验和 / load 中途接着跑
  let n = 0, cmds = 0, fired = 0;
  for (const [tag, base] of [["B1·阶段二", { enc: "B1", sim: { startPhase2: true } }], ["合衡", { encDef: { tier: "boss", act: 2, list: [["hengUnion", 0]] } }]]) for (const seed of [21, 22, 23]) {
    const config = { seed, decks: { p1: BIG_DECK, p2: BIG_DECK }, cardDefs: TEST_CARDS, hp: { p1: 300, p2: 300 }, ...base };
    const f = fuzzBattle(config, seed * 313 + 7);
    n++; cmds += f.log.length; if (f.S.stats.combo) fired++;
    const tg = `${tag}/seed${seed}`;
    ok(!f.replayErr, `星位盘 回放一致 ${tg}`, f.replayErr);
    ok(!f.deltaErr, `星位盘 逐事件增量自洽 ${tg}`, f.deltaErr);
    ok(!f.previewErr, `星位盘 预览 = 结算 ${tg}`, f.previewErr);
    ok(!f.rejectErr, `星位盘 拒绝不改状态、check 与 apply 同因 ${tg}`, f.rejectErr);
    const r2 = replay(config, f.log);
    ok(J(r2.all) === J(f.allEvents) && checksum(r2.S) === checksum(f.S), `星位盘 同指令序列事件流 / 校验和全等 ${tg}`);
    if (f.mid) {
      const S2 = load(f.mid.json); for (const c of f.log.slice(f.mid.at)) apply(S2, c);
      ok(checksum(S2) === checksum(f.S), `星位盘 中途 load(serialize) 接着跑不变 ${tg}`);
    }
    ok(pureJson(f.S), `星位盘 状态纯 JSON ${tg}`);
  }
  ok(fired > 0, "随机对局里合体技至少发动过一次", { fired, n });
  console.log(`  星位盘随机对局 ${n} 场、指令 ${cmds} 条、合体技发动 ${fired} 场`);
  // 关键词：新被动 / 意图附带 / 状态都有说明
  for (const k of ["constBoard", "combo", "constHalf", "suppressed", "balance", "lonely", "bothHit", "highWind", "high", "grounded", "featherFall", "sporePod", "sporeOcc"]) ok(!!KEYWORDS[k], `关键词说明：${k}`);
}

section("第一幕轮换首领：天穹圣兽·苍翼（乘风 / 落羽 / 双翼盘）、菌林之母·孢冠（寄生孢囊 / 菌环盘孢子占位）");
{
  const W = (seed = 1, extra = {}) => createBattle({ seed, enc: "B1b", decks: STARTER_DECK, ...extra }).state;
  // 乘风：翼风之后高空；单体攻击每段减半，引爆加成不减；全体攻击不减；卷风之后低空
  let S = W();
  const wing = S.enemies[0];
  ok(wing.high === 0 && wing.grounded === 0 && wing.intent.move === "gust", "苍翼开局：低空，第一招翼风", wing.intent);
  endBoth(S);
  ok(wing.high === 1 && selectors.statusList(S, wing.id).some((x) => x.key === "high"), "翼风之后升到高空（状态行显示）");
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  wing.block = 0;
  const [s1] = giveHand(S, "p1", ["strike"]);
  const hp0 = wing.hp;
  let r = apply(S, { type: "playCard", pid: "p1", uid: s1, target: wing.id });
  const dmg = r.events.find((e) => e.type === "damage" && e.target === wing.id);
  ok(dmg && dmg.amount === Math.floor(CARDS.strike.dmg / 2) && wing.hp === hp0 - dmg.amount, "高空：单体攻击每段减半", dmg);
  const pv = selectors.preview(S, { type: "playCard", pid: "p1", uid: giveHand(S, "p1", ["strike"])[0], target: wing.id });
  ok(pv[wing.id] && pv[wing.id].parts.some((x) => x.k === "air") && pv[wing.id].parts.reduce((a, x) => a + x.v, 0) === pv[wing.id].dmg, "预览分解有「乘风 ×0.5」且求和 = 伤害", pv[wing.id] && pv[wing.id].calc);
  wing.marks.p2 = 3; wing.block = 0;
  const [d1] = giveHand(S, "p1", ["breakStar"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: d1, target: wing.id });
  const dd = r.events.find((e) => e.type === "damage" && e.target === wing.id), lay = r.events.find((e) => e.type === "detonate");
  const per = CARDS.breakStar.det, base = CARDS.breakStar.dmg;
  ok(lay && dd.amount === Math.floor(base / 2) + lay.layers * per, "高空：引爆的每层加成不减半，只减牌面基础", { amount: dd.amount, base, layers: lay && lay.layers, per });
  // 卷风之后低空；俯冲（✦）打到身前有伏星的人减半（意图即时显示、伏星先翻开）
  S = W(2);
  force(S, "e1", "whirl", "p1");
  endBoth(S);
  ok(S.enemies[0].high === 0, "卷风之后在低空");
  S = W(3);
  force(S, "e1", "dive", "p1");
  const full = S.enemies[0].intent.dmg;
  const [g1] = giveHand(S, "p1", ["guardStar"]); S.players.p1.energy = 3;
  apply(S, { type: "setTrap", pid: "p1", uid: g1, owner: "p1" });
  ok(S.enemies[0].intent.dmg === Math.floor(full / 2) && S.enemies[0].intent.charged, "落羽：目标身前盖了伏星 → 俯冲意图立刻减半（✦）", [full, S.enemies[0].intent]);
  const evD = endBoth(S);
  const iFlip = evD.findIndex((e) => e.type === "trapFlip"), iHit = evD.findIndex((e) => e.type === "damage" && e.target === "p1" && e.kind === "attack");
  ok(iFlip >= 0 && iHit > iFlip && evD[iHit].amount === Math.floor(full / 2), "落羽：伏星先翻开，俯冲减半", { iFlip, iHit, amount: evD[iHit] && evD[iHit].amount });
  // 阶段二：双翼盘；天眼 → 落地；合体技「逆风之翼」→ 落地 + 下一次起飞作废；转阶段回到低空
  S = W(4, { sim: { startPhase2: true } });
  ok(S.const && S.const.id === "wingBoard" && S.enemies[0].high === 0, "苍翼阶段二：开双翼盘、在低空");
  S.enemies[0].high = 1;
  Object.assign(S.const, { formed: 2, unlocked: true });
  apply(S, { type: "combo", pid: "p1", on: true });
  r = apply(S, { type: "combo", pid: "p2", on: true });
  ok(r.events.some((e) => e.type === "comboFire" && e.name === "逆风之翼") && S.enemies[0].high === 0 && S.enemies[0].grounded === 1, "逆风之翼：落地 + 压地（下一次起飞作废）");
  force(S, "e1", "storm");
  endBoth(S);
  ok(S.enemies[0].high === 0 && S.enemies[0].grounded === 0, "压地：风暴旋之后没有起飞，压地用掉");
  S = W(5, { sim: { startPhase2: true } });
  S.enemies[0].high = 1;
  const iy = (id) => ENEMIES.skywing.constellation.slots.findIndex((s) => s.id === id);
  S.const.lit[iy("o2")] = { by: "p1", age: 0 }; S.const.lit[iy("o5")] = { by: "p2", age: 0 };
  S.enemies[0].marks.p2 = 2;
  const [d2] = giveHand(S, "p1", ["breakStar"]); S.players.p1.energy = 3;
  r = apply(S, { type: "playCard", pid: "p1", uid: d2, target: "e1" });
  ok(r.events.some((e) => e.type === "constForm" && e.shape === "eye") && S.enemies[0].high === 0, "天眼（中心 + o2 + o5）：苍翼立刻落到低空");

  // 孢冠：生长种孢囊（生命比例高的人先）、孢囊每个敌方回合开始打宿主 3（可格挡）、绽放 +4 / 个、转阶段孢囊枯萎
  const Q = (seed = 1, extra = {}) => createBattle({ seed, enc: "B1c", decks: STARTER_DECK, ...extra }).state;
  S = Q();
  const queen = S.enemies[0];
  S.players.p2.hp = 40;
  force(S, "e1", "grow");
  let ev = endBoth(S);
  const pod1 = S.enemies.find((e) => e.key === "sporePod");
  ok(pod1 && pod1.host === "p1" && pod1.part && pod1.owner === queen.id && ev.some((e) => e.type === "spawn"), "生长：在生命比例较高的人（p1）身前种孢囊（部件）", pod1 && { host: pod1.host });
  force(S, "e1", "grow");
  S.players.p1.block = 0;
  const p1hp = S.players.p1.hp;
  ev = endBoth(S);
  const pods = S.enemies.filter((e) => e.alive && e.key === "sporePod");
  ok(pods.length === 2 && pods.some((x) => x.host === "p2"), "第二次生长：他已有 → 种给另一人", pods.map((x) => x.host));
  const sp3 = ev.find((e) => e.type === "damage" && e.target === "p1" && e.cause === "spore");
  ok(sp3 && sp3.amount === 3 && sp3.kind === "direct", "孢囊：敌方回合开始对宿主 3（不是攻击）", sp3);
  force(S, "e1", "bloom", "p1");
  ok(S.enemies[0].intent.dmg === 15 + 4 * 2 && S.enemies[0].intent.charged, "孢冠绽放 15 + 每个孢囊 4（意图显示当前数值、✦）", S.enemies[0].intent);
  hurtEnemy(S, pods[0], 99);
  ok(S.enemies[0].intent.dmg === 15 + 4, "打掉一个孢囊，绽放立刻 −4", S.enemies[0].intent);
  force(S, "e1", "grow");
  const blk0 = S.enemies[0].block;
  S.players.p1.hp = 75; S.players.p2.hp = 75;
  // 两人都有孢囊 → +6 格挡（加上生长本身 10）
  S.enemies.filter((e) => e.key === "sporePod" && !e.alive).forEach(() => {});
  hurtEnemy(S, S.enemies[0], S.enemies[0].hp + 5);
  ok(S.enemies[0].phase === 2 && S.enemies.filter((e) => e.key === "sporePod" && e.alive).length === 0 && S.const && S.const.id === "sporeRing", "转阶段：孢囊全部枯萎、开菌环盘");
  // 菌环盘：孢子占位（每个敌方回合开始盖 1 颗、至多 2）、引爆清 1 颗、星光清全部 + 两人各 4 格挡、被占的星位不能点亮
  S = Q(2, { sim: { startPhase2: true } });
  const jy = (id) => ENEMIES.sporeQueen.constellation.slots.findIndex((s) => s.id === id);
  ok(J(S.const.blocked) === "[]", "菌环盘开盘：没有孢子");
  endBoth(S);
  ok(J(S.const.blocked) === J([jy("o1")]), "敌方回合开始：孢子盖住 o1", S.const.blocked);
  endBoth(S); endBoth(S);
  ok(J(S.const.blocked) === J([jy("o1"), jy("o2")]), "同时至多 2 颗孢子（o1、o2）", S.const.blocked);
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  const [c1] = giveHand(S, "p1", ["strike"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: c1, target: "e1" });
  const lt = r.events.find((e) => e.type === "constLight");
  ok(lt && lt.slot !== jy("o1"), "被孢子盖住的 o1 不能点亮（1 费牌改点别的 1 费星位）", lt);
  S.enemies[0].marks.p2 = 2;
  const [c2] = giveHand(S, "p1", ["breakStar"]);
  r = apply(S, { type: "playCard", pid: "p1", uid: c2, target: "e1" });
  ok(r.events.some((e) => e.type === "constBlock" && e.cause === "det") && J(S.const.blocked) === J([jy("o2")]), "引爆先清掉编号最小的一颗孢子", S.const.blocked);
  S = Q(3, { sim: { startPhase2: true } });
  S.const.blocked = [jy("o2"), jy("o3")];
  S.const.lit[jy("o1")] = { by: "p2", age: 0 }; S.const.lit[jy("c")] = { by: "p2", age: 0 };
  for (const p of [S.players.p1, S.players.p2]) { p.energy = 10; p.block = 0; }
  const [c3] = giveHand(S, "p1", ["fallingStar"]);
  S.enemies[0].marks.p2 = 0;
  r = apply(S, { type: "playCard", pid: "p1", uid: c3, target: "e1" });
  ok(r.events.some((e) => e.type === "constForm" && e.shape === "starlight") && J(S.const.blocked) === "[]" && S.players.p1.block >= 4 && S.players.p2.block === 4, "星光：清掉全部孢子 + 两人各 4 格挡", { blocked: S.const.blocked, b1: S.players.p1.block, b2: S.players.p2.block });
  // 破晓菌林：清孢子与力量
  S = Q(4, { sim: { startPhase2: true } });
  S.const.blocked = [jy("o1")]; S.enemies[0].str = 2;
  Object.assign(S.const, { formed: 2, unlocked: true });
  apply(S, { type: "combo", pid: "p1", on: true });
  r = apply(S, { type: "combo", pid: "p2", on: true });
  ok(r.events.some((e) => e.type === "comboFire" && e.name === "破晓菌林") && J(S.const.blocked) === "[]" && S.enemies[0].str === 0, "破晓菌林：清孢子与力量");
  // 随机对局：两位新首领的阶段一（大生命，打到阶段二）与阶段二开局；回放 / 增量 / 预览 / 校验和
  let n = 0, cmds = 0;
  for (const enc of ["B1b", "B1c"]) for (const [seed, p2] of [[31, false], [32, true], [33, true]]) {
    const config = { seed, enc, decks: { p1: BIG_DECK, p2: BIG_DECK }, cardDefs: TEST_CARDS, hp: { p1: 300, p2: 300 }, sim: { startPhase2: p2 } };
    const f = fuzzBattle(config, seed * 911 + 3);
    n++; cmds += f.log.length;
    const tg = `${enc}${p2 ? "·阶段二" : ""}/seed${seed}`;
    ok(!f.replayErr, `轮换首领 回放一致 ${tg}`, f.replayErr);
    ok(!f.deltaErr, `轮换首领 逐事件增量自洽 ${tg}`, f.deltaErr);
    ok(!f.previewErr, `轮换首领 预览 = 结算 ${tg}`, f.previewErr);
    ok(!f.incErr, `轮换首领 incoming 显示版 = 规则版 ${tg}`, f.incErr);
    ok(!f.rejectErr, `轮换首领 拒绝不改状态 ${tg}`, f.rejectErr);
    const r2 = replay(config, f.log);
    ok(checksum(r2.S) === checksum(f.S), `轮换首领 同指令序列校验和全等 ${tg}`);
  }
  console.log(`  轮换首领随机对局 ${n} 场、指令 ${cmds} 条`);
}

section("v1.5 卡池扩充：拂除 / 给搭档的引爆加成 / 星河不息 / 回响 = 层数 / 反击刻印 / 连环弹巢 / 永燃星核 / 挺身 ×2 / 全体连携刻印 / 全体消耗灼烧");
{
  const E1 = (S) => S.enemies[0];
  // —— 拂除（净尘斩 / 清膛 / 拂尘）：只拂除状态牌 / 诅咒，每拂除一张抽 1；事件 cardMove{fromHand} 让呈现状态同步 ——
  {
    const { state: S } = mk("E1", 5);
    const p = S.players.p1;
    const shown = clone(S);
    const [u, c1, c2] = giveHand(S, "p1", ["purgeSlash", "curse1", "curse1"]);
    shown.players.p1.hand = clone(S).players.p1.hand;   // 布置的手牌同步进呈现状态
    const h0 = p.hand.length, ex0 = p.exhaust.length;
    const r = apply(S, { type: "playCard", pid: "p1", uid: u, target: "e1" });
    const moved = r.events.filter((e) => e.type === "cardMove" && e.fromHand);
    ok(r.ok && moved.length === 1 && moved[0].to === "exhaust" && p.exhaust.some((c) => c.id === "curse1"), "净尘斩：拂除 1 张诅咒进消耗堆（cardMove fromHand）", moved);
    ok(p.hand.filter((c) => c.id === "curse1").length === 1 && p.hand.length === h0 - 1 - 1 + 1, "只拂除至多 1 张，拂除了就抽 1", p.hand.length);
    let sh = shown; for (const ev of r.events) sh = applyEvent(sh, ev);
    ok(J(sh.players.p1.hand.map((c) => c.uid).sort()) === J(p.hand.map((c) => c.uid).sort()) && sh.players.p1.exhaust.length === ex0 + 1 && J(sh.players.p1.exhaust) === J(p.exhaust),
      "applyEvent 回放：拂除的牌离开手牌、进消耗堆（含打出的那张不消耗：进弃牌堆）", { shown: sh.players.p1.hand.length, real: p.hand.length });
    // 没有状态牌 / 诅咒：不抽
    const { state: T } = mk("E1", 5);
    const [v] = giveHand(T, "p1", ["purgeSlash"]);
    const n0 = T.players.p1.hand.length;
    apply(T, { type: "playCard", pid: "p1", uid: v, target: "e1" });
    ok(T.players.p1.hand.length === n0 - 1 && T.players.p1.exhaust.length === 0, "手里没有状态牌 / 诅咒：拂除不生效、不抽", T.players.p1.hand.length);
    // 拂尘+：拂除至多 2 张；先抽 1 再拂除
    const { state: U } = mk("E1", 5);
    const [w] = giveHand(U, "p2", ["dustOff", "curse1", "curse1", "dawnBrand"]);
    U.players.p2.hand.find((c) => c.uid === w).up = 1;
    const m0 = U.players.p2.hand.length;
    apply(U, { type: "playCard", pid: "p2", uid: w, target: null });
    const left = U.players.p2.hand.filter((c) => CARDS[c.id].type === "curse").length;
    ok(left === 1 && U.players.p2.exhaust.length === 2 && U.players.p2.hand.length === m0 - 1 + 1 - 2 + 2, "拂尘+：抽 1，再拂除至多 2 张（每张抽 1）", { left, n: U.players.p2.hand.length });
    // 清膛：格挡 + 装填 + 拂除
    const { state: W } = mk("E1", 5);
    const [x] = giveHand(W, "p2", ["clearChamber", "curse1"]);
    apply(W, { type: "playCard", pid: "p2", uid: x, target: null });
    ok(W.players.p2.block === 6 && W.players.p2.ammo === 1 && W.players.p2.exhaust.length === 1, "清膛：6 格挡、装填 1、拂除 1 张诅咒", { b: W.players.p2.block, a: W.players.p2.ammo });
  }
  // —— 给搭档的引爆加成（星辉授予 / 星火引信 / 双星加冕）——
  {
    const { state: S } = mk("E1", 2);   // 不带遗物（曳光转轮的"第一张攻击 +2"会混进伤害）
    S.players.p1.energy = 9; S.players.p2.energy = 9;
    const e = E1(S); e.marks.p1 = 0; e.marks.p2 = 0;
    const [g] = giveHand(S, "p1", ["starGrant"]);
    apply(S, { type: "playCard", pid: "p1", uid: g, target: e.id });
    const SG = CARDS.starGrant;
    ok(S.players.p2.detBoost === SG.allyDetBoost && e.marks.p1 === SG.mark && S.players.p1.block === SG.block, "星辉授予：格挡、对目标刻印、搭档下一次引爆每层 +N（数值读卡表）", { boost: S.players.p2.detBoost, m: e.marks.p1 });
    const [t] = giveHand(S, "p2", ["riftPierce"]);   // 每层 +4（露缇亚的牌给菲尔用：测规则，不测归属）
    const hp0 = e.hp + e.block;
    const pv = selectors.preview(S, { type: "playCard", pid: "p2", uid: t, target: e.id });
    apply(S, { type: "playCard", pid: "p2", uid: t, target: e.id });
    ok(hp0 - (e.hp + e.block) === CARDS.riftPierce.dmg + SG.mark * (CARDS.riftPierce.det + SG.allyDetBoost) && S.players.p2.detBoost === 0, "搭档引爆：每层 (det + N)，用后清零", hp0 - (e.hp + e.block));
    ok(pv[e.id].parts.some((x) => x.k === "detBoost" && x.v === SG.mark * SG.allyDetBoost), "预览分解列出\"下次引爆加成 层数 × N\"", pv[e.id].calc);
    // 双星加冕：两人都 +2（自己的 detBoost 与搭档的 allyDetBoost 同时）
    const { state: T } = mkLoop("E1", 2);
    const [k] = giveHand(T, "p1", ["twinCrown"]);
    apply(T, { type: "playCard", pid: "p1", uid: k, target: null });
    ok(T.players.p1.detBoost === 2 && T.players.p2.detBoost === 2, "双星加冕：你和搭档下一次引爆每层各 +2", [T.players.p1.detBoost, T.players.p2.detBoost]);
  }
  // —— 星河不息（markKeep）：搭档引爆你的星痕后留 2 层；不足 2 层则不消耗 ——
  {
    const { state: S } = mkLoop("E1", 3);
    S.players.p1.energy = 9; S.players.p2.energy = 9;
    const [kp] = giveHand(S, "p1", ["starKeep"]);
    apply(S, { type: "playCard", pid: "p1", uid: kp, target: null });
    const e = E1(S); e.marks.p1 = 5;
    const [d1, d2] = giveHand(S, "p2", ["twinShot", "twinShot"]);
    const r = apply(S, { type: "playCard", pid: "p2", uid: d1, target: e.id });
    const det = r.events.find((x) => x.type === "detonate");
    ok(det && det.layers === 5 && e.marks.p1 === 2, "星河不息：引爆 5 层，露缇亚的星痕留 2 层", { layers: det && det.layers, left: e.marks.p1 });
    e.marks.p1 = 1;
    apply(S, { type: "playCard", pid: "p2", uid: d2, target: e.id });
    ok(e.marks.p1 === 1, "不足 2 层：引爆照算 1 层，星痕不消耗", e.marks.p1);
  }
  // —— 回响 = 被引爆的层数（回天星陨 / 星火回响）——
  {
    const { state: S } = mkLoop("E1", 4);
    S.players.p1.energy = 9;
    const e = E1(S); e.marks.p1 = 0; e.marks.p2 = 4; e.block = 0;
    const [h] = giveHand(S, "p1", ["heavenFall"]);
    const hp0 = e.hp;
    apply(S, { type: "playCard", pid: "p1", uid: h, target: e.id });
    ok(e.marks.p2 === 0 && (e.alive ? e.marks.p1 === 4 : true), "回天星陨：引爆 4 层，回响 = 4 层（露缇亚颜色）", e.marks);
    ok(Math.min(hp0, 18 + 4 * 6) === hp0 - Math.max(e.hp, 0), "回天星陨：18 + 4 × 6", hp0 - e.hp);
    const { state: T } = mk("E1", 4);
    T.players.p2.energy = 9;
    const f = E1(T); f.marks.p1 = 3; f.marks.p2 = 0;
    const [fe] = giveHand(T, "p2", ["flareEcho"]);
    apply(T, { type: "playCard", pid: "p2", uid: fe, target: f.id });
    ok(!f.alive || (f.marks.p2 === 3 && f.marks.p1 === 0), "星火回响：引爆 3 层，回响 = 3 层（菲尔颜色）", f.marks);
  }
  // —— 星棘光纹（thornsMark）：反击触发时再对攻击者刻印 1 ——
  {
    const { state: S } = mk("E1", 6);
    // 能力牌进消耗堆（CORE_REV 20，制作人试玩反馈）：生效照旧（powers），另一份进消耗堆；事件 to: 'exhaust', power: true；回放 / 读档一致
    const ex0 = S.players.p1.exhaust.length;
    const [pw] = giveHand(S, "p1", ["thornSigil"]);
    const shp = clone(S);
    const rp = apply(S, { type: "playCard", pid: "p1", uid: pw, target: null });
    const mv = rp.events.filter((e) => e.type === "cardMove" && e.uid === pw);
    ok(rp.ok && mv.length === 1 && mv[0].to === "exhaust" && mv[0].power === true, "能力牌：打出后 cardMove 进消耗堆（power: true）", mv);
    ok(S.players.p1.powers.some((c) => c.uid === pw) && S.players.p1.exhaust.length === ex0 + 1 && S.players.p1.exhaust.some((c) => c.uid === pw) && !S.players.p1.discard.some((c) => c.uid === pw),
      "能力牌：仍登记在 powers 里生效，同时出现在消耗堆", { ex: S.players.p1.exhaust, pw: S.players.p1.powers });
    ok(S.players.p1.exhaust.find((c) => c.uid === pw) !== S.players.p1.powers.find((c) => c.uid === pw), "能力牌：消耗堆里是副本（读档前后对象关系一致）");
    ok(selectors.pile(S, "p1", "exhaust").some((c) => c.id === "thornSigil"), "能力牌：牌堆查看（消耗堆）列得出来", selectors.pile(S, "p1", "exhaust"));
    let shw = shp; for (const e of rp.events) shw = applyEvent(shw, e);
    ok(J(shw.players.p1.exhaust) === J(S.players.p1.exhaust) && J(shw.players.p1.powers) === J(S.players.p1.powers), "能力牌：applyEvent 回放后消耗堆 / powers 与真状态一致", { shown: shw.players.p1.exhaust, live: S.players.p1.exhaust });
    ok(checksum(load(serialize(S))) === checksum(S), "能力牌：读档后校验和不变");
  }
  {
    const { state: S } = mk("E1", 6);
    const [s] = giveHand(S, "p1", ["thornSigil"]);
    apply(S, { type: "playCard", pid: "p1", uid: s, target: null });
    ok(S.players.p1.thorns === CARDS.thornSigil.thorns && S.players.p1.block === CARDS.thornSigil.block && S.players.p1.powers.some((c) => c.id === "thornSigil"), "星棘光纹：格挡 + 反击，能力常驻（数值读卡表）", S.players.p1.thorns);
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    const m0 = E1(S).marks.p1 || 0;
    endBoth(S);
    ok(!E1(S).alive || (E1(S).marks.p1 || 0) >= m0 + 1, "放电打露缇亚 → 反击 2 并刻印 1", E1(S).marks);
  }
  // —— 连环弹巢（refill）：每回合第一次射出后装填 1 ——
  {
    const { state: S } = mk("E1", 7);
    const p = S.players.p2; p.energy = 9;
    const [n, f1, f2] = giveHand(S, "p2", ["ammoNest", "rapidFire", "rapidFire"]);
    apply(S, { type: "playCard", pid: "p2", uid: n, target: null });
    p.ammo = 3;
    apply(S, { type: "playCard", pid: "p2", uid: f1, target: "e1" });
    ok(p.ammo === CARDS.ammoNest.refill, "第一次射出 3 发后装填 1", p.ammo);
    apply(S, { type: "playCard", pid: "p2", uid: f2, target: E1(S).alive ? "e1" : "e2" });
    ok(p.ammo === 0, "同回合第二次射出不再装填", p.ammo);
  }
  // —— 永燃星核（burnNoDecay）：灼烧结算后不减半 ——
  {
    const { state: S } = mk("E1", 8);
    const [f] = giveHand(S, "p2", ["eternalFlame"]);
    apply(S, { type: "playCard", pid: "p2", uid: f, target: null });
    const EF = CARDS.eternalFlame;
    ok(S.enemies.every((e) => e.burn === EF.burnAll), "永燃星核：所有敌人各灼烧 N", S.enemies.map((e) => e.burn));
    for (const e of S.enemies) { e.marks.p1 = 0; e.marks.p2 = 0; }
    force(S, "e1", "drift"); force(S, "e2", "drift");
    endBoth(S);
    ok(S.enemies.filter((e) => e.alive).every((e) => e.burn === EF.burnAll), "没有星痕的敌人：灼烧结算后不减半", S.enemies.map((e) => e.burn));
  }
  // —— 万星守誓：挺身 2 次 ——
  {
    const { state: S } = mk("E1", 9);
    S.players.p1.energy = 9;
    const [o] = giveHand(S, "p1", ["oathCrown"]);
    apply(S, { type: "playCard", pid: "p1", uid: o, target: null });
    force(S, "e1", "zap", "p2"); force(S, "e2", "zap", "p2");
    const plan = redirectPlan(S);
    const OC = CARDS.oathCrown;
    ok(S.players.p1.taunt === OC.taunt && S.players.p1.block === OC.block && S.players.p1.thorns === OC.thorns && Object.keys(plan).length === 2, "万星守誓：格挡、反击、挺身 2 次（两只水母打菲尔都改打露缇亚）", plan);
  }
  // —— 星图满天：全体攻击的连携"各再刻印"；烈阳焚风：先消耗各目标灼烧再各灼烧 2 ——
  {
    const { state: S } = mk("E1", 10);
    S.players.p1.energy = 9;
    S.players.p2.attacks = 1;   // 连携：本回合搭档已结算过攻击牌
    for (const e of S.enemies) { e.marks.p1 = 0; e.block = 0; }
    const [sk] = giveHand(S, "p1", ["starSky"]);
    apply(S, { type: "playCard", pid: "p1", uid: sk, target: null });
    ok(S.enemies.filter((e) => e.alive).every((e) => e.marks.p1 === 3), "星图满天：各刻印 2 + 连携各再刻印 1", S.enemies.map((e) => e.marks.p1));
    const { state: T } = mk("E1", 10);
    T.players.p2.energy = 9;
    for (const e of T.enemies) { e.burn = 3; e.block = 0; }
    const hp = T.enemies.map((e) => e.hp);
    const [sw] = giveHand(T, "p2", ["sunWind"]);
    apply(T, { type: "playCard", pid: "p2", uid: sw, target: null });
    const SW = CARDS.sunWind;
    ok(T.enemies.every((e, i) => hp[i] - Math.max(e.hp, 0) === Math.min(hp[i], SW.dmg + 3 * SW.consumeBurn)) && T.enemies.filter((e) => e.alive).every((e) => e.burn === SW.burn),
      "烈阳焚风：各 dmg + 3 层 × N，之后各灼烧（数值读卡表）", T.enemies.map((e, i) => [hp[i] - e.hp, e.burn]));
  }
  // —— 随机对局：第二幕遭遇 × 扩充卡 + 诅咒（拂除）× 升级实例：回放一致、预览 = 结算、拒绝不改状态 ——
  {
    const t3 = (ch) => Object.values(CARDS).filter((c) => c.pool === "T3" && (c.char === ch || c.char === "duo" || c.char === "colorless")).map((c) => c.id);
    const rr = { s: 1505 };
    const deck = (base, ch) => { const d = base.slice(); for (const id of t3(ch)) d.push(rngNext(rr) < 0.4 ? { id, up: 1 } : id); d.push("curse1", "dawnBrand"); return d; };
    let n = 0, cmds = 0;
    for (const enc of Object.keys(ENCOUNTERS).filter((k) => ENCOUNTERS[k].act === 2 || ["E1", "H1", "L2"].includes(k))) for (const seed of [21, 22]) {
      const base = battleConfig({ enc, seed, chars: { p1: "lutia", p2: "gunner" } });
      const config = { ...base, decks: { p1: deck(CHARACTERS.lutia.deck, "lutia"), p2: deck(CHARACTERS.gunner.deck, "gunner") } };
      const f = fuzzBattle(config, seed * 151 + enc.charCodeAt(0) + enc.length);
      n++; cmds += f.log.length;
      const tag = `${enc}/seed${seed}`;
      ok(!f.replayErr, `v1.5 回放一致 ${tag}`, f.replayErr);
      ok(!f.deltaErr, `v1.5 逐事件增量自洽 ${tag}`, f.deltaErr);
      ok(!f.previewErr, `v1.5 预览 = 结算 ${tag}`, f.previewErr);
      ok(!f.rejectErr, `v1.5 拒绝不改状态 ${tag}`, f.rejectErr);
    }
    console.log(`  v1.5 扩充卡随机对局 ${n} 场、指令 ${cmds} 条`);
  }
}

section("第三幕状态牌（R5）：塞进弃牌堆 / 每人每敌方回合 ≤ 1 / 超出 3 伤 / 回合末消耗 / 回声 / 拂除 / 起手非状态牌 ≥ 4");
{
  const jellyIdle = (S) => { for (const e of S.enemies) if (e.alive) force(S, e.id, "drift"); };
  // —— 接口：H.addStatusCard ——
  {
    const { state: S } = mk("E1", 5);
    const shown = clone(S);
    const p = S.players.p1, X = mkCtx(S);
    X.stc = { p1: 0, p2: 0 }; X.turnInAct = { p1: 0, p2: 0 };
    const d0 = p.discard.length, hp0 = p.hp, u0 = S.nextUid;
    ok(X.H.addStatusCard(p, "frostbite", "e1") === true && p.discard.length === d0 + 1 && p.discard[d0].id === "frostbite" && p.discard[d0].uid === "c" + u0 && S.nextUid === u0 + 1,
      "塞冻伤：进弃牌堆，新实例 uid 接着 nextUid", p.discard.slice(d0));
    const mv = X.ev.find((e) => e.type === "cardMove");
    ok(mv && mv.to === "discard" && mv.from === "e1" && mv.cause === "status" && mv.pid === "p1", "事件 cardMove{to: discard, from: 敌人, cause: status}", mv);
    ok(X.H.addStatusCard(p, "dazzle", "e1") === false && p.discard.length === d0 + 1 && p.hp === hp0 - 3 && X.turnInAct.p1 === 3,
      "同一敌方回合第二张：不塞，改 3 点直接伤害（计入本回合单人受伤）", { hp: p.hp, ti: X.turnInAct });
    ok(X.H.addStatusCard(S.players.p2, "dazzle", "e2") === true, "另一人的计数独立");
    p.block = 10; p.hp = 2;
    X.H.addStatusCard(p, "dazzle", "e1");
    ok(p.hp === 1 && !p.down && p.block === 10, "超额伤害不可格挡、不致死", { hp: p.hp, block: p.block });
    let sh = shown; for (const ev of X.ev) sh = applyEvent(sh, ev);
    ok(J(sh.players.p1.discard) === J(p.discard) && J(sh.players.p2.discard) === J(S.players.p2.discard) && sh.players.p1.hp === p.hp, "applyEvent 回放：塞进的状态牌与超额伤害同步进呈现状态");
    ok(!X.H.addStatusCard(p, "nope", "e1") && p.discard.length === d0 + 1, "不认识的牌 id：不塞");
  }
  // —— 冻伤：1 费、打出消耗、无效果；炫目：不能打出 ——
  {
    const { state: S } = mk("E1", 6);
    const p = S.players.p1;
    const [f, z] = giveHand(S, "p1", ["frostbite", "dazzle"]);
    const e0 = p.energy, hp = S.enemies.map((e) => e.hp);
    const r = apply(S, { type: "playCard", pid: "p1", uid: f, target: null });
    ok(r.ok && p.energy === e0 - 1 && p.exhaust.some((c) => c.uid === f) && S.enemies.every((e, i) => e.hp === hp[i]), "冻伤：花 1 能量打掉，进消耗堆，没有效果");
    const r2 = apply(S, { type: "playCard", pid: "p1", uid: z, target: null });
    ok(!r2.ok && r2.reason === "unplayable", "炫目：不能打出", r2.reason);
    ok(/无效果/.test(selectors.cardView(S, "p1", f).text) && /回合结束时在手：消耗/.test(selectors.cardView(S, "p1", z).text), "卡面：冻伤 无效果 / 炫目 回合结束消耗",
      [selectors.cardView(S, "p1", f).text, selectors.cardView(S, "p1", z).text]);
    ok(["frostbite", "dazzle", "echoCard"].every((id) => CARDS[id].type === "status" && CARDS[id].kw.includes("statusCard") && CARDS[id].token) && KEYWORDS.statusCard,
      "状态牌：type status、关键词 statusCard、token（不进星录）");
    ok(!["lutia", "gunner", "nova", "colorless", "duo"].some((k) => ["frostbite", "dazzle", "echoCard"].some((id) => cardPool(k).includes(id))), "状态牌不进任何奖励池");
  }
  // —— 回合结束：冻伤 / 炫目在手 → 消耗；回声在手 → 失去 1 生命、留在牌组循环 ——
  {
    const { state: S } = mk("E1", 7);
    const shown = clone(S);
    const p = S.players.p1;
    giveHand(S, "p1", ["frostbite", "dazzle", "echoCard"]);
    shown.players.p1.hand = clone(S).players.p1.hand;
    jellyIdle(S);
    const hp0 = p.hp;
    const ev = endBoth(S);
    const ex = ev.filter((e) => e.type === "cardMove" && e.fromHand && e.to === "exhaust" && e.pid === "p1").map((e) => e.id).sort();
    ok(J(ex) === J(["dazzle", "frostbite"]) && p.exhaust.filter((c) => c.id === "frostbite" || c.id === "dazzle").length === 2, "冻伤 / 炫目回合结束在手：消耗", ex);
    ok(p.hp === hp0 - 1 && ev.some((e) => e.type === "damage" && e.target === "p1" && e.cause === "curse" && e.hpLoss === 1), "回声回合结束在手：失去 1 生命", [hp0, p.hp]);
    ok([...p.hand, ...p.draw, ...p.discard].some((c) => c.id === "echoCard"), "回声没被消耗：进弃牌堆照常循环");
    let sh = shown; for (const x of ev) sh = applyEvent(sh, x);
    ok(J(sh.players.p1.exhaust) === J(p.exhaust) && J(sh.players.p1.hand.map((c) => c.uid).sort()) === J(p.hand.map((c) => c.uid).sort()), "applyEvent 回放：回合末消耗同步");
    const T = mk("E1", 7).state;
    T.players.p1.hp = 1; giveHand(T, "p1", ["echoCard"]); jellyIdle(T); endBoth(T);
    ok(T.players.p1.hp === 1 && !T.players.p1.down, "回声：生命 1 时不会因此倒下");
  }
  // —— 回声：0 费，打出 = 搭档 +3 格挡、消耗 ——
  {
    const { state: S } = mk("E1", 8);
    const [u] = giveHand(S, "p1", ["echoCard"]);
    const e0 = S.players.p1.energy, b0 = S.players.p2.block;
    const r = apply(S, { type: "playCard", pid: "p1", uid: u, target: null });
    ok(r.ok && S.players.p1.energy === e0 && S.players.p2.block === b0 + 3 && S.players.p1.exhaust.some((c) => c.uid === u), "回声：0 费，搭档 +3 格挡，消耗", S.players.p2.block);
  }
  // —— 拂除认状态牌 ——
  {
    const { state: S } = mk("E1", 9);
    const [u] = giveHand(S, "p1", ["purgeSlash", "dazzle"]);
    const r = apply(S, { type: "playCard", pid: "p1", uid: u, target: "e1" });
    ok(r.ok && S.players.p1.exhaust.some((c) => c.id === "dazzle") && !S.players.p1.hand.some((c) => c.id === "dazzle"), "净尘斩：拂除状态牌（炫目）进消耗堆");
  }
  // —— 起手：非状态牌不足 4 张就补抽（少抽 3 时也一样）；没有状态牌时不多抽 ——
  {
    const { state: S } = mk("E1", 10);
    const p = S.players.p1;
    const pile = [...p.hand, ...p.draw, ...p.discard].filter((c) => CARDS[c.id].type !== "status");
    p.hand = []; p.discard = [];
    const stA = { uid: "c" + S.nextUid++, id: "dazzle" }, stB = { uid: "c" + S.nextUid++, id: "frostbite" };
    p.draw = [...pile, stA, stB];   // 末尾先抽：先抽到两张状态牌
    p.clog = 3;
    jellyIdle(S);
    endBoth(S);
    const nonSt = p.hand.filter((c) => CARDS[c.id].type !== "status").length, st = p.hand.length - nonSt;
    ok(nonSt === 4 && st === 2, "少抽 3 + 抽到 2 张状态牌：补抽到 4 张非状态牌", { nonSt, st });
    const { state: T } = mk("E1", 10);
    const q = T.players.p1;
    const pl = [...q.hand, ...q.draw, ...q.discard];
    q.hand = []; q.discard = []; q.draw = [...pl, { uid: "c" + T.nextUid++, id: "dazzle" }];
    jellyIdle(T); endBoth(T);
    ok(q.hand.length === 5 && q.hand.filter((c) => CARDS[c.id].type === "status").length === 1, "只抽到 1 张状态牌：照常 5 张（占一个手牌位）", q.hand.map((c) => c.id));
  }
}

section("第三幕遗物 / 敌人机制：暖炉 / 暗星罗盘 / 冰棱护符 / 同温层 / 贝灯 / 冻结时刻 / 缄之心 / 两颗星的画 / 鱼群 / 围猎 / 缠绕 / 棱刺 / 镜像协议");
{
  const RL = (p1, p2, shared, enc = "E1", seed = 3) => mk(enc, seed, { relics: { p1: p1 || [], p2: p2 || [], shared: shared || [] } }).state;
  const idle = (S) => { for (const e of S.enemies) if (e.alive && ENEMIES[e.key].moves.drift) force(S, e.id, "drift"); };
  // 霜港的暖炉：每场第一次被塞状态牌 → 抽 1、3 格挡；第二次不再给
  {
    const S = RL(["frostStove"]), p = S.players.p1, X = mkCtx(S);
    const h0 = p.hand.length, b0 = p.block;
    X.H.addStatusCard(p, "frostbite", "e1");
    const W = RELICS.frostStove.statusWarm;
    ok(p.hand.length === h0 + W.draw && p.block === b0 + W.block, "暖炉：第一次被塞 → 抽 N、+N 格挡（读数据）", { h: p.hand.length - h0, b: p.block - b0 });
    X.stc = { p1: 0, p2: 0 }; X.H.addStatusCard(p, "frostbite", "e1");
    ok(p.hand.length === h0 + W.draw && p.block === b0 + W.block, "暖炉：每场只一次");
  }
  // 暗星罗盘：减半前两色都有 → 各至少留 1
  {
    const S = RL([], [], ["darkCompass"]), e = S.enemies[0];
    e.marks.p1 = 1; e.marks.p2 = 1; S.enemies[1].marks.p1 = 1;
    idle(S); endBoth(S);
    ok(e.marks.p1 === 1 && e.marks.p2 === 1 && S.enemies[1].marks.p1 === 0, "暗星罗盘：两色都有的敌人各留 1；只有一色的照常减半", [e.marks, S.enemies[1].marks]);
  }
  // 冰棱护符：攻击牌第一个"有格挡"的目标第一段 +3，预览 = 结算
  {
    const S = RL(["iceCharm"]), e = S.enemies[0];
    e.block = 5;
    const [u] = giveHand(S, "p1", ["strike"]);
    const pv = selectors.preview(S, { type: "playCard", pid: "p1", uid: u, target: e.id })[e.id];
    const hp0 = e.hp;
    apply(S, { type: "playCard", pid: "p1", uid: u, target: e.id });
    ok(hp0 - e.hp === 6 + 3 - 5 && pv.hpLoss === hp0 - e.hp && pv.parts.some((x) => x.label === "冰棱护符"), "冰棱护符：有格挡的目标 +3（预览分解列出、= 结算）", { loss: hp0 - e.hp, pv });
    const T2 = RL(["iceCharm"]); T2.enemies[0].block = 0;
    const [v] = giveHand(T2, "p1", ["strike"]); const t0 = T2.enemies[0].hp;
    apply(T2, { type: "playCard", pid: "p1", uid: v, target: T2.enemies[0].id });
    ok(t0 - T2.enemies[0].hp === 6, "冰棱护符：没有格挡不加", t0 - T2.enemies[0].hp);
  }
  // 同温层：一人被攻击且格挡不足 → 搭档剩余格挡的一半补缺口（每个敌方回合一次）
  {
    const S = RL([], [], ["isotherm"]);
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    S.players.p1.block = 2; S.players.p2.block = 10;
    const hp0 = S.players.p1.hp;
    endBoth(S);
    ok(hp0 - S.players.p1.hp === 10 - 2 - 5, "同温层：缺口 8，搭档 10 格挡的一半 5 补上 → 只掉 3", hp0 - S.players.p1.hp);
  }
  // 澜的贝灯 v1.7 改成一次性补给（两人各回 15 生命），这里只留"诱光一击塞炫目"的检查
  {
    const S = RL([], [], [], "HB1", 4);
    for (const e of S.enemies) if (e.key !== "lampAngler") force(S, e.id, e.key === "glintFish" ? "school" : "rime");
    const ang = S.enemies.find((e) => e.key === "lampAngler"); force(S, ang.id, "lure");
    const hd = { p1: S.players.p1.hand.length, p2: S.players.p2.hand.length };
    const ev = endBoth(S);
    const rv = ev.find((x) => x.type === "targetReveal");
    const other = rv && (rv.target === "p1" ? "p2" : "p1");
    ok(rv && other, "凝视：？揭晓", rv);
    ok(ev.some((x) => x.type === "cardMove" && x.cause === "status" && x.id === "dazzle" && x.pid === rv.target), "诱光一击：给被揭晓者塞炫目");
  }
  // 冻结时刻：伏星触发后留在原位，再保留一个敌方回合（可再触发一次），到期离场不兜底
  {
    const S = RL(["frozenMoment"]);
    const [g] = giveHand(S, "p1", ["guardStar"]);
    apply(S, { type: "setTrap", pid: "p1", uid: g, owner: "p1" });
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    endBoth(S);
    ok(S.players.p1.traps.some((t) => t && t.uid === g), "冻结时刻：被触发后留在原位", S.players.p1.traps);
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    const ev2 = endBoth(S);
    ok(ev2.filter((x) => x.type === "trapFlip" && x.uid === g).length === 1 && !S.players.p1.traps.some((t) => t && t.uid === g), "冻结时刻：下一个敌方回合可再触发一次，之后离场", S.players.p1.traps);
    const T3 = RL(["frozenMoment"]);
    const [h] = giveHand(T3, "p1", ["guardStar"]);
    apply(T3, { type: "setTrap", pid: "p1", uid: h, owner: "p1" });
    force(T3, "e1", "zap", "p1"); force(T3, "e2", "drift"); endBoth(T3);
    idle(T3); const ev3 = endBoth(T3);
    ok(!T3.players.p1.traps.some((t) => t && t.uid === h) && !ev3.some((x) => x.type === "trapFlip" && x.uid === h && x.cause === "fallback"), "冻结时刻：没再触发也到期离场、不兜底");
  }
  // 缄之心：+1 能量；第 1 回合不能盖伏星（校验与 canPlay 同口径），第 2 回合可以
  {
    const S = RL(["jianHeart"]);
    ok(S.players.p1.energy === RULES.energy + RELICS.jianHeart.firstTurnEnergy && S.players.p1.maxEnergy === RULES.energy, "缄之心：首回合获得额外能量，后续回合回到基础上限");
    const [g] = giveHand(S, "p1", ["guardStar"]);
    const r = apply(S, { type: "setTrap", pid: "p1", uid: g, owner: "p1" });
    ok(!r.ok && r.reason === "trapLocked" && selectors.canPlay(S, "p1", g).reason === "trapLocked", "缄之心：第 1 回合盖伏星被拒", r.reason);
    idle(S); endBoth(S);
    const [g2] = giveHand(S, "p1", ["guardStar"]);
    ok(apply(S, { type: "setTrap", pid: "p1", uid: g2, owner: "p1" }).ok, "缄之心：第 2 回合可以盖");
  }
  // 两颗星的画（临时增益）：第 1 回合你和搭档各 +4
  {
    const S = RL(["starDrawing"]);
    ok(S.players.p1.block >= 4 && S.players.p2.block >= 4, "两颗星的画：第 1 回合两人各 +4", [S.players.p1.block, S.players.p2.block]);
  }
  // 鱼群：段数随剩余生命变
  {
    const { state: S } = mk("EB1", 5);
    const f = S.enemies[0]; force(S, f.id, "peck");
    ok(intentView(S, f).hits === 5, "鱼群：满血 5 段", intentView(S, f));
    hurtEnemy(S, f, Math.ceil(f.maxHp * 0.45));
    ok(intentView(S, f).hits === 3, "鱼群：掉 45% 剩 3 段（意图实时变）", intentView(S, f));
  }
  // 围猎 / 缠绕：按目标加伤，意图上的数已算好；给目标盖伏星，缠绕意图立刻降回
  {
    const { state: S } = mk("HB3", 6);
    const eel = S.enemies.find((e) => e.key === "abyssEel");
    force(S, eel.id, "strangle", "p1");
    const v0 = intentView(S, eel).dmg;
    ok(v0 === 9 + 3 + 2, "渊鳗绞杀打被猎手锁定、身前没有伏星的人：9 + 缠绕 3 + 围猎 2", v0);
    const [g] = giveHand(S, "p2", ["guardStar"]);
    apply(S, { type: "setTrap", pid: "p2", uid: g, owner: "p1" });
    ok(S.enemies.find((e) => e.key === "abyssEel").intent.dmg === 9 + 2, "搭档给他盖伏星：缠绕 +3 立刻消失（意图降回）", S.enemies.find((e) => e.key === "abyssEel").intent);
  }
  // 棱刺：同一张牌第 2 段起每段 1（可格挡，每张牌至多 3）
  {
    const { state: S } = mk("EB3", 7, { cardDefs: { tMulti: { name: "测·五连", cost: 0, dmg: 1, hits: 5 } } });
    const crab = S.enemies.find((e) => e.key === "spikeCrab"); crab.block = 0;
    const p = S.players.p1; p.block = 0;
    const [u] = giveHand(S, "p1", ["tMulti"]);
    const hp0 = p.hp;
    apply(S, { type: "playCard", pid: "p1", uid: u, target: crab.id });
    ok(hp0 - p.hp === 3, "棱刺：5 段牌 → 第 2–4 段各 1（每张牌至多 3）", hp0 - p.hp);
  }
  // 镜像协议：记录最高单次伤害 × 65%，下一轮仿击直取那个人
  {
    const { state: S } = mk("LB2", 8, { cardDefs: { tBig: { name: "测·重击", cost: 0, dmg: 30 } } });
    const a = S.enemies[0]; a.block = 0;
    const [u] = giveHand(S, "p2", ["tBig"]);
    apply(S, { type: "playCard", pid: "p2", uid: u, target: a.id });
    endBoth(S);
    ok(a.mimic === Math.floor(30 * 0.65) && a.lock === "p2", "镜像协议：30 × 65% = 19，锁定打出它的人", [a.mimic, a.lock]);
  }
}

section("修 bug 岗 2026-11-21：攻击每段至少 1（鱼群·回旋）/ 每人最大生命 / 牧风人风铃用完后卡面费用 / 伏星格挡预估");
{
  // 荧鳞鱼群「回旋」1 × 条数：虚弱 ×0.75、有人倒下 ×0.7 曾把整招打成 0（意图也写 0 × 5）→ 每段至少 1
  for (const [nm, setup] of [["虚弱", (S, e) => { e.weak = 1; }], ["搭档倒下", (S) => { S.players.p2.down = true; S.players.p2.hp = 0; }]]) {
    const { state: S } = mk("EB1", 3);
    const e = S.enemies[0];
    for (const p of Object.values(S.players)) { p.hp = 999; p.maxHp = 999; }
    S.enemies[1].intentId = null; S.enemies[1].intent = null;
    setup(S, e);
    force(S, e.id, "swirl");
    const iv = intentView(S, e);
    const evs = [];
    for (const pid of PIDS) { const r = apply(S, { type: "endTurn", pid }); evs.push(...(r.events || [])); }
    const hits = evs.filter((x) => x.type === "damage" && x.src === e.id && x.kind === "attack");
    ok(iv.dmg === 1 && hits.length > 0 && hits.every((x) => x.amount === 1), `鱼群·回旋（${nm}）：意图 1 × 条数，实际每段 1`, [iv.dmg, iv.hits, hits.map((x) => x.amount)]);
  }
  // 全部敌人（含亚种）的伤害招式：虚弱 + 有人倒下时，意图写了伤害就一定结算出伤害（work/bugfix/scan_zero_dmg.mjs 的同一口径）
  {
    const bad = [];
    for (const [encId, enc] of Object.entries(ENCOUNTERS)) enc.list.forEach(([key], idx) => {
      const m0 = ENEMIES[key];
      for (const [mid, m] of Object.entries(m0.moves)) {
        if (!(m.dmg > 0)) continue;
        let S;
        try { S = createBattle({ seed: 1, enc: encId, decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p1 } }).state; } catch (err) { continue; }
        const e = S.enemies[idx];
        if (!e || e.key !== key) continue;
        for (const x of S.enemies) if (x !== e) { x.intentId = null; x.intent = null; }
        e.weak = 1; e.str = 0;
        const q = S.players.p2; q.down = true; q.hp = 0;
        e.intentId = mid; e.tgt = "p1"; e.acted = false; e.chargeDmg = 0; e.lock = e.lock || "p1"; e.day = e.day || "p1";
        touch(S);
        const iv = intentView(S, e);
        if (iv && iv.dmg === 0) bad.push(key + "." + mid);
      }
    });
    ok(!bad.length, "所有敌人：虚弱 + 有人倒下时伤害招式的意图每段 ≥ 1", bad.slice(0, 8));
  }
  // 每人最大生命：config.maxHp 进战斗；生命不给时 = 最大生命；回复不超过它
  {
    const S = createBattle({ seed: 2, enc: "E1", decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 }, maxHp: { p1: 83, p2: 75 } }).state;
    ok(S.players.p1.maxHp === 83 && S.players.p1.hp === 83 && S.players.p2.maxHp === 75, "config.maxHp：1P 最大生命 83、生命满", [S.players.p1.hp, S.players.p1.maxHp]);
    const S2 = createBattle({ seed: 2, enc: "E1", decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 }, maxHp: { p1: 83, p2: 75 }, hp: { p1: 80, p2: 70 } }).state;
    ok(S2.players.p1.hp === 80 && S2.players.p1.maxHp === 83, "config.hp 高于 75 不再被截断", S2.players.p1.hp);
    ok(load(serialize(S2)) && checksum(load(serialize(S2))) === checksum(S2), "带每人最大生命的状态 load(serialize) 校验和不变");
    const S3 = createBattle({ seed: 2, enc: "E1", decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 }, maxHp: { p1: 0, p2: "x" } }).state;
    ok(S3.players.p1.maxHp === RULES.maxHp && S3.players.p2.maxHp === RULES.maxHp, "maxHp 不是正整数时退回 RULES.maxHp");
  }
  // 牧风人风铃（前 2 张伏星 0 费）：用完以后，手里剩下的伏星卡面费用回到 1，和实际扣费一致
  {
    const { state: S } = mk("E1", 4, { relics: { p1: ["windBell"], p2: [], shared: [] } });
    const us = giveHand(S, "p1", ["guardStar", "guardStar", "guardStar"]);
    S.players.p1.energy = 3;
    const cost = (u) => selectors.cardView(S, "p1", u).cost;
    ok(cost(us[0]) === 0 && cost(us[2]) === 0, "风铃：开场伏星卡面 0 费", [cost(us[0]), cost(us[2])]);
    const r1 = apply(S, { type: "setTrap", pid: "p1", uid: us[0], owner: "p1" });
    const r2 = apply(S, { type: "setTrap", pid: "p1", uid: us[1], owner: "p2" });
    const paid = [r1, r2].map((r) => r.events.find((x) => x.type === "cardPlay").cost);
    ok(J(paid) === "[0,0]" && S.players.p1.energy === 3, "风铃：前 2 张实付 0", [paid, S.players.p1.energy]);
    ok(cost(us[2]) === 1, "风铃用完：第 3 张卡面显示 1 费", cost(us[2]));
    S.players.p1.traps[0] = null;
    const r3 = apply(S, { type: "setTrap", pid: "p1", uid: us[2], owner: "p1" });
    const c3 = r3.events.find((x) => x.type === "cardPlay");
    ok(c3 && c3.cost === 1 && S.players.p1.energy === 2, "风铃用完：第 3 张实扣 1 费（与卡面一致）", [c3 && c3.cost, S.players.p1.energy]);
  }
  // 伏星格挡预估（HUD"将受 N"）：点名到持有者 → 必定；"？" → 可能；不在己方回合 → 0
  {
    const { state: S } = mk("E1", 5);
    for (const p of Object.values(S.players)) { p.hp = 999; p.maxHp = 999; }
    S.players.p1.traps[0] = { uid: "c" + S.nextUid++, id: "guardStar", by: "p2", age: 0 };
    const e = S.enemies[0];
    for (const x of S.enemies) if (x !== e) { x.intentId = null; x.intent = null; }
    const atk = Object.keys(ENEMIES[e.key].moves).find((k) => ENEMIES[e.key].moves[k].dmg > 0 && ENEMIES[e.key].moves[k].target === "one");
    force(S, e.id, atk, "p1");
    const blk = CARDS.guardStar.trap.block;
    ok(J(selectors.trapGuard(S, "p1")) === J({ sure: blk, maybe: 0 }) && J(selectors.trapGuard(S, "p2")) === J({ sure: 0, maybe: 0 }), "伏星：点名到持有者 → 必定 +" + blk, [selectors.trapGuard(S, "p1"), selectors.trapGuard(S, "p2")]);
    force(S, e.id, atk, "p2");
    ok(selectors.trapGuard(S, "p1").sure === 0, "伏星：没人打持有者 → 0");
    e.intent = Object.assign({}, e.intent, { target: "?", cands: ["p1", "p2"] });
    ok(J(selectors.trapGuard(S, "p1")) === J({ sure: 0, maybe: blk }), "伏星：凝视：？ → 可能 +" + blk, selectors.trapGuard(S, "p1"));
    S.phase = "enemy";
    ok(J(selectors.trapGuard(S, "p1")) === J({ sure: 0, maybe: 0 }), "伏星：敌方回合里不预估");
  }
}

section("v1.7 构筑成长：破限（星痕 / 灼烧 / 转轮上限）、满溢、转刻、连锁、大爆返还、回响 +N、格挡翻倍、伏星反击、爆燃火种、星座加护");
{
  const big = (S) => { for (const e of S.enemies) { e.hp = 999; e.maxHp = 999; e.block = 0; } };
  const spillDmg = (evs, t) => evs.filter((x) => x.type === "damage" && x.cause === "spill" && (!t || x.target === t)).reduce((s, x) => s + x.amount, 0);
  // 星辰烙印：本场你的星痕上限 +1（累计），这张牌自己的刻印就按新上限算
  {
    const { state: S } = mk("E2", 3); big(S);
    const e = S.enemies[0]; e.marks.p1 = RULES.markCap;
    const [b1, b2] = giveHand(S, "p1", ["starBrand", "starBrand"]); S.players.p1.energy = 9;
    apply(S, { type: "playCard", pid: "p1", uid: b1, target: e.id });
    ok(e.marks.p1 === RULES.markCap + CARDS.starBrand.markCapUp, "星辰烙印：星痕上限 +1，这张自己的刻印叠到 7", e.marks.p1);
    apply(S, { type: "playCard", pid: "p1", uid: b2, target: e.id });
    ok(e.marks.p1 === RULES.markCap + 2 * CARDS.starBrand.markCapUp && S.players.p1.bc.markCapUp === 2, "星辰烙印：两张累计 +2", [e.marks.p1, S.players.p1.bc.markCapUp]);
    ok(S.enemies[1].marks.p2 === 0 && e.marks.p2 === 0, "星辰烙印：只提高你自己颜色的上限");
    // 搭档引爆超过 6 层：按实际层数兑现
    e.marks.p1 = 8;
    const [bk] = giveHand(S, "p2", ["breakStar"]); S.players.p2.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p2", uid: bk, target: e.id });
    const d = r.events.find((x) => x.type === "detonate");
    ok(d && d.layers === 8 && d.bonus === 8 * CARDS.breakStar.det, "破限后引爆 8 层：按 8 层兑现", d);
  }
  // 星辉乱舞：满溢——叠满后每段多刻的每层改为 3 伤害（直接伤害，无视格挡）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0]; e.marks.p1 = RULES.markCap - 1; e.block = 50;
    const [sd] = giveHand(S, "p1", ["starDance"]); S.players.p1.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p1", uid: sd, target: e.id });
    ok(spillDmg(r.events, e.id) === 2 * CARDS.starDance.spill && e.marks.p1 === RULES.markCap, "星辉乱舞：3 段刻印、只差 1 层 → 满溢 2 层 × 3", spillDmg(r.events, e.id));
    S.players.p1.energy = 3;
    const p = selectors.preview(S, { type: "playCard", pid: "p1", uid: giveHand(S, "p1", ["starDance"])[0], target: e.id });
    ok(p && p[e.id] && p[e.id].parts.some((x) => x.k === "spill"), "预览分解：满溢单独列一项", p && p[e.id] && p[e.id].parts);
  }
  // 星海无垠（能力）：你的星痕上限 +4、满溢 2；只管你自己的颜色
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0];
    const [ss, mk2] = giveHand(S, "p1", ["starSea", "starBrand"]); S.players.p1.energy = 9;
    apply(S, { type: "playCard", pid: "p1", uid: ss, target: null });
    e.marks.p1 = RULES.markCap + CARDS.starSea.markCapPlus;
    const r = apply(S, { type: "playCard", pid: "p1", uid: mk2, target: e.id });
    const capNow = RULES.markCap + CARDS.starSea.markCapPlus + CARDS.starBrand.markCapUp;
    ok(e.marks.p1 === capNow && spillDmg(r.events, e.id) === (CARDS.starBrand.mark - CARDS.starBrand.markCapUp) * CARDS.starSea.markSpill, "星海无垠：上限 6 + 4（+ 烙印 1），多刻的每层满溢 2", [e.marks.p1, spillDmg(r.events, e.id)]);
  }
  // 灼烧：焚天炉心（灼烧上限 +4、满溢 2）、添薪（本场 +2，两人共享）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0];
    const [fh, st] = giveHand(S, "p2", ["furnaceHeart", "stoke"]); S.players.p2.energy = 9;
    apply(S, { type: "playCard", pid: "p2", uid: fh, target: null });
    e.burn = RULES.burnCap + CARDS.furnaceHeart.burnCapPlus - 1;
    const r = apply(S, { type: "playCard", pid: "p2", uid: st, target: null });
    const cap = RULES.burnCap + CARDS.furnaceHeart.burnCapPlus + CARDS.stoke.burnCapUp;
    ok(e.burn === RULES.burnCap + CARDS.furnaceHeart.burnCapPlus - 1 + CARDS.stoke.burnAll && spillDmg(r.events, e.id) === 0, "添薪：先 +2 上限、再灼烧 2：不溢出", [e.burn, cap]);
    e.burn = cap;
    const [st2] = giveHand(S, "p2", ["stoke"]);
    const r2 = apply(S, { type: "playCard", pid: "p2", uid: st2, target: null });
    ok(e.burn === cap + CARDS.stoke.burnCapUp && spillDmg(r2.events, e.id) === 0, "第二张添薪：上限再 +2，刚好装下", e.burn);
    const [tb] = giveHand(S, "p2", ["twinBurst"]); S.players.p2.energy = 3;
    const r3 = apply(S, { type: "playCard", pid: "p2", uid: tb, target: e.id });
    ok(spillDmg(r3.events, e.id) === 2 * CARDS.furnaceHeart.burnSpill, "焚天炉心：双枪连射每段灼烧 1 已满 → 满溢 2 × 2", spillDmg(r3.events, e.id));
  }
  // 全弹发射：打空转轮后本场转轮上限 +2；火线换弹：转轮满了多装的每发改为打同一目标 5
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0], p2 = S.players.p2;
    p2.ammo = RULES.ammoCap;
    const [fb] = giveHand(S, "p2", ["fullBarrage"]); p2.energy = 3;
    apply(S, { type: "playCard", pid: "p2", uid: fb, target: e.id });
    ok(p2.ammo === 0 && selectors.ammoView(S, "p2").cap === RULES.ammoCap + CARDS.fullBarrage.ammoCapUp, "全弹发射：射出后转轮上限 8", selectors.ammoView(S, "p2"));
    const { state: T } = mk("E1", 3); big(T);
    const f = T.enemies[0], q = T.players.p2;
    q.ammo = 0;
    const [fl] = giveHand(T, "p2", ["fireLine"]); q.energy = 3;
    apply(T, { type: "setTrap", pid: "p2", uid: fl, owner: "p1" });
    const [sk] = giveHand(T, "p1", ["strike"]); T.players.p1.energy = 3;
    const r = apply(T, { type: "playCard", pid: "p1", uid: sk, target: f.id });
    ok(spillDmg(r.events, f.id) === 0 && q.ammo === CARDS.fireLine.trap.load && !CARDS.fireLine.trap.spill, `v1.9 火线换弹：搭档出手 → 装填 ${CARDS.fireLine.trap.load}（去掉满溢）`, [q.ammo, spillDmg(r.events, f.id)]);
    ok(!r.events.some((x) => x.type === "damage" && x.kind === "thorns"), "火线换弹：不再有「同一目标伤害」（和火力掩护分开）");
  }
  // 连锁引信：主目标之外，身上有搭档星痕的敌人也各引爆一次（只算引爆加成）
  {
    const { state: S } = mk("E2", 3); big(S);
    const [a, b, c] = S.enemies;
    a.marks.p1 = 2; b.marks.p1 = 3; c.marks.p1 = 0;
    const [cf] = giveHand(S, "p2", ["chainFuse"]); S.players.p2.energy = 3;
    const hb = b.hp, hc = c.hp;
    const r = apply(S, { type: "playCard", pid: "p2", uid: cf, target: a.id });
    const dets = r.events.filter((x) => x.type === "detonate");
    ok(dets.length === 2 && hb - b.hp === 3 * CARDS.chainFuse.det && hc === c.hp && b.marks.p1 === 0 && b.marks.p2 === RULES.echo, "连锁引信：e1 引爆 2 层、e2 也引爆 3 层（只算加成）、e3 没星痕不动", [dets.length, hb - b.hp, hc - c.hp]);
  }
  // 坠星重斩：引爆并击杀 → 被引爆的层数转刻到生命最低的敌人（仍是搭档颜色）
  {
    const { state: S } = mk("E2", 3); big(S);
    const [a, b, c] = S.enemies;
    a.hp = 5; a.marks.p2 = 3; b.hp = 40; c.hp = 60;
    const [fs] = giveHand(S, "p1", ["fallingStar"]); S.players.p1.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: fs, target: a.id });
    ok(!a.alive && b.marks.p2 === 3 && c.marks.p2 === 0, "坠星重斩：击杀后 3 层搭档星痕转刻到生命最低的 e2", [a.alive, b.marks, c.marks]);
    const { state: T } = mk("E2", 3); big(T);
    T.enemies[0].marks.p2 = 3;
    const [fs2] = giveHand(T, "p1", ["fallingStar"]); T.players.p1.energy = 3;
    apply(T, { type: "playCard", pid: "p1", uid: fs2, target: T.enemies[0].id });
    ok(T.enemies[1].marks.p2 === 0 && T.enemies[2].marks.p2 === 0, "坠星重斩：没击杀不转刻");
  }
  // 破晓连锋：引爆 ≥ 4 层 → +1 能量、抽 1；3 层不返
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0], p = S.players.p1;
    e.marks.p2 = 4;
    const [dc] = giveHand(S, "p1", ["dawnCombo"]); p.energy = 3;
    const h0 = p.hand.length;
    apply(S, { type: "playCard", pid: "p1", uid: dc, target: e.id });
    ok(p.energy === 3 - 2 + CARDS.dawnCombo.detRefund.energy && p.hand.length === h0 - 1 + CARDS.dawnCombo.detRefund.draw, "破晓连锋：4 层 → 返 1 能量、抽 1", [p.energy, p.hand.length - h0]);
    e.marks.p2 = 3;
    const [dc2] = giveHand(S, "p1", ["dawnCombo"]); p.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: dc2, target: e.id });
    ok(p.energy === 1, "破晓连锋：3 层不返", p.energy);
  }
  // 裂星突刺：回响 +1（共 2 层）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0]; e.marks.p2 = 2;
    const [rp] = giveHand(S, "p1", ["riftPierce"]); S.players.p1.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: rp, target: e.id });
    ok(e.marks.p1 === RULES.echo + CARDS.riftPierce.echoUp, "裂星突刺：回响 1 + 1 = 2 层", e.marks.p1);
  }
  // 挺身：格挡翻倍（至多 +12）；星盘光环：身前每张伏星 +3
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p1; p.block = 5;
    const [su] = giveHand(S, "p1", ["stepUp"]); p.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: su, target: null });
    ok(p.block === 10 && p.taunt === 1, "挺身：5 格挡翻倍成 10，挺身 1", [p.block, p.taunt]);
    p.block = 20;
    const [su2] = giveHand(S, "p1", ["stepUp"]);
    apply(S, { type: "playCard", pid: "p1", uid: su2, target: null });
    ok(p.block === 20 + CARDS.stepUp.blockDouble, "挺身：翻倍至多 +12", p.block);
    S.players.p2.traps[0] = { uid: "c" + S.nextUid++, id: "guardStar", by: "p1", age: 0 };
    const b0 = S.players.p2.block;
    const [hg] = giveHand(S, "p1", ["haloGuard"]);
    apply(S, { type: "playCard", pid: "p1", uid: hg, target: "p2" });
    ok(S.players.p2.block - b0 === CARDS.haloGuard.blockAny + CARDS.haloGuard.blockPerTrap, "星盘光环：身前 1 张伏星 → 7 + 3", S.players.p2.block - b0);
  }
  // 守誓光环：被攻击时 +11 格挡、本回合反击 +4（这次攻击就反击）
  {
    const { state: S } = mk("E1", 5);
    for (const p of Object.values(S.players)) { p.hp = 999; p.maxHp = 999; }
    const e = S.enemies[0]; e.hp = 500;
    for (const x of S.enemies) if (x !== e) { x.intentId = null; x.intent = null; x.alive = false; }
    const [oh] = giveHand(S, "p1", ["oathHalo"]); S.players.p1.energy = 3;
    apply(S, { type: "setTrap", pid: "p1", uid: oh, owner: "p1" });
    const atk = Object.keys(ENEMIES[e.key].moves).find((k) => ENEMIES[e.key].moves[k].dmg > 0 && ENEMIES[e.key].moves[k].target === "one");
    force(S, e.id, atk, "p1");
    const evs = endBoth(S);
    ok(evs.some((x) => x.type === "damage" && x.kind === "thorns" && x.target === e.id && x.amount === CARDS.oathHalo.trap.thorns), "守誓光环：翻开当场反击 4", evs.filter((x) => x.type === "damage" && x.target === e.id));
  }
  // 爆燃火种（11.27 #7 重做：第二幕起、菲尔专属）：带灼烧敌人死亡时剩余灼烧转移给生命最低的存活敌人
  {
    const R = (p1, p2, shared) => mk("E1", 3, { relics: { p1: p1 || [], p2: p2 || [], shared: shared || [] } }).state;
    const S = R([], ["blastSeed"]); big(S);
    const [e1, e2] = S.enemies; e1.hp = 5; e1.block = 0; e1.burn = 4; e2.burn = 1;
    const [m] = giveHand(S, "p2", ["strike"]); S.players.p2.energy = 3;
    apply(S, { type: "playCard", pid: "p2", uid: m, target: e1.id });
    ok(!e1.alive && e2.burn === 5, "爆燃火种：带 4 灼烧的敌人死亡时，灼烧转移给生命最低的存活敌人（1 + 4 = 5）", [e1.alive, e2.burn]);
    ok(RELICS.blastSeed.char === "gunner", "爆燃火种：显式标明菲尔专属");
    ok(relicPoolIds(["lutia", "gunner"], { act: 2 }).includes("blastSeed") && !relicPoolIds(["lutia", "gunner"]).includes("blastSeed") && !relicPoolIds(["lutia", "nova"], { act: 3 }).includes("blastSeed"), "爆燃火种：第二幕起、队伍里有菲尔才进池");
    ok(relicPoolIds(["lutia", "gunner"]).includes("markTutor"), "引线星盘：第一幕就在池里（对轴从第一幕起就要有解）");
    // 星座加护：L1 凑齐 4 张不同核心件 = 成型（cstL1a），6 张 = 圆满（再加 cstL1b）；不进任何遗物池
    const L1 = CORE_PIECES.lutia.L1;
    const deck4 = ["strike", "defend", ...L1.slice(0, 4)], deck6 = ["strike", ...L1.slice(0, 6)];
    const cfg4 = battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, decks: { p1: deck4 } });
    const cfg6 = battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, decks: { p1: deck6 } });
    const cfg3 = battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, decks: { p1: ["strike", ...L1.slice(0, 3)] } });
    ok(cfg4.relics.p1.includes(CST_BONUS.L1[0]) && !cfg4.relics.p1.includes(CST_BONUS.L1[1]) && cfg6.relics.p1.includes(CST_BONUS.L1[1]) && !cfg3.relics.p1.some((x) => x.startsWith("cst")), "星座加护：4 张成型、6 张圆满、3 张没有", [cfg3.relics.p1, cfg4.relics.p1, cfg6.relics.p1]);
    ok(!cstBonusOf(["meteorSlash", "starDance", "multiply", "galaxyArray"], "gunner").length, "星座加护：只认本角色的星座");
    ok(!cstBonusOf(["meteorSlash", "starDance", "starChase", "starRing", "starBrand"], "lutia").length && cstBonusOf(["meteorSlash", "starDance", "starChase", "starSea"], "lutia").length === 1, "星座加护：没有质变件不给（数值派凑满星座拿不到）");
    ok(Object.values(CST_BONUS).flat().every((id) => RELICS[id] && RELICS[id].source === "cst" && !relicPoolIds(["lutia", "gunner"], { act: 4 }).includes(id) && !relicPoolIds(["lutia", "gunner"], { act: 4, boss: true }).includes(id)), "星座加护：不进任何遗物池");
    const T = createBattle(cfg6).state;
    const mixed = [...deck6, ...CORE_PIECES.lutia.L2.slice(0, 5)];
    ok(cstBonusOf(mixed, "lutia").join() === CST_BONUS.L1.slice(0, 2).join(), "圆满流派压过成型流派，同角色只开启一个星座（圆满 = 前两件）");
    { const g = [...CORE_PIECES.lutia.L3, "strike"]; ok(cstBonusOf(g, "lutia").join() === CST_BONUS.L3.join() && buildTierOf(g, "lutia", "L3") === 3, "v1.8 大成（核心件 ≥ 8、质变件 ≥ 3、破限件 ≥ 1）：三件加护全开", cstBonusOf(g, "lutia")); }
    const sameCard = [...deck4, ...Array(10).fill("strike"), { id: "multiply", up: 1 }];
    for (const seed of [1, 4, 7, 11]) {
      const opts = { enc: "E1", seed, chars: { p1: "lutia", p2: "gunner" }, decks: { p1: sameCard }, relics: { p1: ["starAtlas"] } };
      const hand = createBattle(battleConfig(opts)).state.players.p1.hand;
      ok(hand[0].id === "multiply" && hand[0].up === 1, "已成型时锁定升级副本，未升级同名牌和拓本均不挤占首位", seed);
      ok(!battleConfig({ ...opts, noCst: true }).firstHand, "关闭加护的对照组无首手奖励", seed);
    }
    ok(markCapOf(T, "p1") === RULES.markCap + RELICS[CST_BONUS.L1[0]].markCapPlus + RELICS[CST_BONUS.L1[1]].markCapPlus, "星座圆满·流星连斩：你的星痕上限 6 + 2 + 2", markCapOf(T, "p1"));
    const G3 = CORE_PIECES.gunner.G3, cg = battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, decks: { p2: ["strike", ...G3.slice(0, 3), "chainFuse"] } });
    const U = createBattle(cg).state; big(U);
    const t = U.enemies[0]; t.marks.p1 = 3;
    const [bs] = giveHand(U, "p2", ["twinShot"]); U.players.p2.energy = 3;
    apply(U, { type: "playCard", pid: "p2", uid: bs, target: t.id });
    ok(t.burn === 3 * RELICS.cstG3a.detBurnPer, "星座加护·引爆火：引爆 3 层 → 目标灼烧 3", t.burn);
  }

  // —— 对轴（制作人：有引爆时没刻印 / 有刻印时没引爆）——
  {
    // 引信：破星斩+ 打在没有搭档星痕的目标上 → 留引信；搭档本回合刻印后立刻替你引爆
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0];
    const inst = { uid: "c" + S.nextUid++, id: "breakStar", up: 1 };
    S.players.p1.hand.push(inst); S.players.p1.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: inst.uid, target: e.id });
    ok(S.players.p1.tc.fuse && S.players.p1.tc.fuse.e === e.id, "引信：没球 → 留引信", S.players.p1.tc.fuse);
    const [fl] = giveHand(S, "p2", ["flare"]); S.players.p2.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p2", uid: fl, target: e.id });
    const d = r.events.find((x) => x.type === "detonate");
    ok(d && d.by === "p1" && d.layers === CARDS.flare.mark && d.bonus === CARDS.flare.mark * CARDS_UP.breakStar.det && !S.players.p1.tc.fuse, "引信：搭档刻印 1 层 → 立刻替破星斩引爆（1 × 4）", d);
    const { state: T } = mk("E1", 3); big(T);
    const i2 = { uid: "c" + T.nextUid++, id: "breakStar", up: 1 };
    T.players.p1.hand.push(i2); T.players.p1.energy = 3;
    apply(T, { type: "playCard", pid: "p1", uid: i2.uid, target: T.enemies[0].id });
    endBoth(T);
    ok(!T.players.p1.tc.fuse, "引信：敌方回合开始前没用掉就熄灭");
  }
  {
    // 星引双轨：你检索刻印牌、搭档检索引爆牌（从抽牌堆顶往下找）
    const { state: S } = mk("E1", 3); big(S);
    const p1 = S.players.p1, p2 = S.players.p2;
    p1.draw.push({ uid: "c" + S.nextUid++, id: "starMark" }, { uid: "c" + S.nextUid++, id: "strike" });
    p2.draw.push({ uid: "c" + S.nextUid++, id: "twinShot" }, { uid: "c" + S.nextUid++, id: "defend" });
    const h1 = p1.hand.length, h2 = p2.hand.length;
    const [ss] = giveHand(S, "p1", ["syncStar"]); p1.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: ss, target: null });
    ok(p1.hand.length === h1 + 1 && p1.hand.some((c) => c.id === "starMark") && p2.hand.length === h2 + 1 && p2.hand[p2.hand.length - 1].id === "twinShot" && p2.recvD === 1, "星引双轨：你抽到星落斩、搭档抽到双枪点射（计输送抽牌）", [p1.hand.map((c) => c.id), p2.hand.map((c) => c.id)]);
    // 11.28：引爆牌在弃牌堆时也能检索取回；若抽牌堆与弃牌堆都无引爆牌（如已在手）则兜底抽 1 张
    {
      const { state: S2 } = mk("E1", 3); big(S2);
      const q1 = S2.players.p1, q2 = S2.players.p2;
      q2.draw = [{ uid: "c" + S2.nextUid++, id: "defend" }];
      q2.discard = [{ uid: "c" + S2.nextUid++, id: "twinShot" }];
      const h2a = q2.hand.length;
      const [ss2] = giveHand(S2, "p1", ["syncStar"]); q1.energy = 3;
      const r2 = apply(S2, { type: "playCard", pid: "p1", uid: ss2, target: null });
      ok(q2.hand.length === h2a + 1 && q2.hand[q2.hand.length - 1].id === "twinShot" && q2.discard.length === 0 && r2.events.some((ev) => ev.type === "draw" && ev.pid === "p2" && ev.from === "discard"), "星引双轨：搭档引爆牌在弃牌堆时可正常检索取回", q2.hand.map((c) => c.id));
      // 再次打出（此时抽牌堆与弃牌堆均无引爆牌）→ 兜底抽 1 张 defend
      const [ss3] = giveHand(S2, "p1", ["syncStar"]); q1.energy = 3;
      const h2b = q2.hand.length;
      apply(S2, { type: "playCard", pid: "p1", uid: ss3, target: null });
      ok(q2.hand.length === h2b + 1 && q2.hand[q2.hand.length - 1].id === "defend" && q2.recvD === 2, "星引双轨：搭档牌堆无引爆牌时兜底抽 1 张，不空过", q2.hand.map((c) => c.id));
      ok(!!selectors.transferHint(S2, "p1", "syncStar")?.drawOver, "星引双轨：搭档收牌达上限时 transferHint 提示抽牌已满");
    }
    // 11.28：灼烧状态标展示 cur/cap，燎原扩散不触发满溢直伤，升级减费卡 cardView.costDown 为 true
    {
      const { state: S3 } = mk("E1", 3); big(S3);
      const [e1, e2] = S3.enemies;
      const [fh] = giveHand(S3, "p2", ["furnaceHeart"]); S3.players.p2.energy = 9;
      apply(S3, { type: "playCard", pid: "p2", uid: fh, target: null });
      e1.burn = 10; e2.burn = 10;
      const burnChip = selectors.statusList(S3, e1.id).find((x) => x.key === "burn");
      ok(burnChip && burnChip.show === "10/10" && burnChip.lines?.[0]?.text.includes("10 / 上限 10"), "灼烧标显示当前层数与上限 10/10", burnChip);
      const [wf] = giveHand(S3, "p2", ["wildfire"]);
      const rWf = apply(S3, { type: "playCard", pid: "p2", uid: wf, target: e1.id });
      ok(spillDmg(rWf.events, e2.id) === 0, "燎原扩散灼烧到满层敌人不触发满溢核爆", spillDmg(rWf.events, e2.id));
      const upView = selectors.cardView(S3, "p1", { id: "starSea", up: 1 });
      ok(upView && upView.cost === 0 && upView.costDown === true, "升级减费卡 cardView.costDown 为 true", upView);
    }
  }
  {
    // 引线星盘：你刻印后，搭档手里没有引爆牌 → 检索 1 张
    const { state: S } = mk("E1", 3, { relics: { p1: ["markTutor"], p2: [], shared: [] } }); big(S);
    const p2 = S.players.p2;
    p2.hand = p2.hand.filter((c) => !["pinShot", "twinShot", "breakStar"].includes(c.id));
    p2.draw.unshift({ uid: "c" + S.nextUid++, id: "twinShot" });
    const [m] = giveHand(S, "p1", ["starMark"]); S.players.p1.energy = 3;
    apply(S, { type: "playCard", pid: "p1", uid: m, target: S.enemies[0].id });
    ok(p2.hand.some((c) => ["pinShot", "twinShot"].includes(c.id)) && p2.recvD === 1, "引线星盘：搭档从抽牌堆检索到一张引爆牌（算输送抽牌）", p2.hand.map((c) => c.id));
  }
  // 没有破限 / 满溢时一切照旧（上限 6、多出的作废、不发 spill 伤害）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0]; e.marks.p1 = RULES.markCap; e.burn = RULES.burnCap;
    const [m, t] = giveHand(S, "p1", ["starMark", "strike"]); S.players.p1.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p1", uid: m, target: e.id });
    ok(e.marks.p1 === RULES.markCap && spillDmg(r.events) === 0, "无破限：星痕停在 6、不满溢");
  }
}

section("v1.9 锻星引爆的双色收益");
{
  const cases = [
    { own: 0, partner: 3, up: false, bonus: 12 },
    { own: 0, partner: 3, up: true, bonus: 15 },
    { own: 5, partner: 0, up: true, bonus: 12 },
    { own: 5, partner: 3, up: true, half: true, bonus: 14 },
  ];
  for (const row of cases) {
    const S = mk("E1", 3, { relics: { p1: row.half ? ["halfMoon"] : [], p2: [], shared: [] } }).state;
    const e = S.enemies[0];
    e.marks = { p1: row.own, p2: row.partner };
    const [uid] = giveHand(S, "p1", ["breakStar"]);
    S.players.p1.hand.find(i => i.uid === uid).up = row.up;
    const cmd = { type: "playCard", pid: "p1", uid, target: e.id };
    const pv = selectors.preview(S, cmd)[e.id];
    const result = apply(S, cmd);
    const det = result.events.find(x => x.type === "detonate");
    ok(det?.bonus === row.bonus, "锻星只按已兑现的搭档层数加伤", { row, det });
    ok(pv.parts.reduce((n, part) => n + part.v, 0) === pv.dmg, "预览分解与锻星引爆伤害一致", pv);
  }
}

section("中后幕检定招的锻星引爆");
{
  const cases = [
    { move: "sunset", up: true, own: 0, partner: 3, exposed: true },
    { move: "sunset", up: false, own: 0, partner: 3, exposed: true },
    { move: "sunset", up: true, own: 5, partner: 0, exposed: true },
    { move: "sunset", up: true, own: 0, partner: 3, exposed: true, half: true },
    { move: "sunset", up: true, own: 0, partner: 3, exposed: false, stunned: true },
  ];
  for (const row of cases) {
    const S = mk("B2b", 3, { relics: { p1: row.half ? ["halfMoon"] : [], p2: [], shared: [] } }).state;
    const e = S.enemies.find(x => x.key === "huanmu");
    force(S, e.id, row.move, "p1");
    e.dazed = row.stunned ? 1 : 0;
    e.marks = { p1: row.own, p2: row.partner };
    const [uid] = giveHand(S, "p1", ["breakStar"]);
    S.players.p1.hand.find(i => i.uid === uid).up = row.up;
    const cmd = { type: "playCard", pid: "p1", uid, target: e.id };
    const per = checkOf(e.key).forgeDetPer;
    const paid = row.half ? Math.ceil(row.partner / 2) : row.partner;
    const layers = paid || Math.ceil(row.own * RULES.selfDet.pct / 100);
    const expect = layers * (4 + (row.half ? 2 : 0)) + (row.up ? paid * (RULES.forgeDetPer + (row.exposed ? per : 0)) : 0);
    const ii = selectors.interruptInfo(S, e.id), pv = selectors.preview(S, cmd)[e.id];
    const result = apply(S, cmd), det = result.events.find(x => x.type === "detonate");
    ok(per > 0 && (ii.forgeDetPer || 0) === (row.exposed ? per : 0), "意图显示当前检定窗口的每层加成", { row, ii });
    ok(det?.bonus === expect, "兑现搭档层数只在锻星与检定窗口叠加", { row, det, expect });
    ok(pv.parts.reduce((n, part) => n + part.v, 0) === pv.dmg, "检定锻星预览逐项合计", pv);
  }
}

section("v1.8 各玩各的 + 底层配合：独奏引爆、各玩各的对照组、首领星障 / 连星削障 / 攒住 / 三种合体技 / 打断、按角色定招式");
{
  const W = RULES.ward, KS = RULES.comboKinds;
  const Bx = (seed = 1, rules) => createBattle({ seed, enc: "B1", decks: STARTER_DECK, sim: { startPhase2: true }, ...(rules ? { rules } : {}) }).state;
  const bossOf = (S) => S.enemies.find((e) => e.id === S.const.eid);
  // 星障：开盘即展开；打它的攻击 −30%（预览分解求和 = 伤害）
  {
    const S = Bx(2), b = bossOf(S);
    ok(b.ward === W.pct, "星障：开盘展开 30%", b.ward);
    b.block = 0; const hp0 = b.hp;
    const [st] = giveHand(S, "p1", ["strike"]); S.players.p1.energy = 3;
    const pv = apply(structuredClone(S), { type: "playCard", pid: "p1", uid: st, target: b.id }, true);
    const r = apply(S, { type: "playCard", pid: "p1", uid: st, target: b.id });
    const dm = r.events.find((e) => e.type === "damage" && e.target === b.id);
    const base = CARDS.strike.dmg;
    ok(dm && dm.amount === Math.floor(base * (100 - W.pct) / 100) && hp0 - b.hp === dm.amount, "星障：打击 6 → 4", dm);
    ok(pv && pv.bd && pv.bd.some((x) => x.t === "dmg" && x.parts.some((p) => p.k === "ward") && x.parts.reduce((a, p) => a + p.v, 0) === x.amount), "星障：预览分解有「星障」一项、求和 = 伤害", pv && pv.bd);
  }
  // 三种招式：配色相差 ≥ 2 → 偏多那一方（1P 星锁 / 2P 焚星），否则双星合击
  const fire = (tally, seed = 3) => {
    const S = Bx(seed), b = bossOf(S);
    Object.assign(S.const, { formed: 2, unlocked: true, tally });
    const hp0 = b.hp, kind = comboKindOf(S, S.const);
    apply(S, { type: "combo", pid: "p1", on: true });
    const r = apply(S, { type: "combo", pid: "p2", on: true });
    return { S, b, r, kind, hp0, want: Math.floor(b.maxHp * RULES.comboPct[1] * KS[kind].mul) };
  };
  {
    const L = fire({ p1: 4, p2: 1 });
    const ev = L.r.events.find((e) => e.type === "comboFire"), gb = L.r.events.find((e) => e.type === "guardBreak");
    ok(L.kind === "lock" && ev.kind === "lock" && ev.dmg === L.want && L.b.ward === 0 && L.b.dazed === 1 && L.b.weak >= KS.lock.weak && gb && gb.daze === 1, "星锁（露缇亚偏多）：× 0.75、击碎星障、打断、虚弱 2", { ev, gb, ward: L.b.ward, dz: L.b.dazed });
    ok(L.b.intent && L.b.intent.dazed && L.b.intent.label === "失衡" && !L.b.intent.dmg, "星锁：首领意图显示「失衡」、没有伤害", L.b.intent);
    const step0 = L.b.step, h1 = L.S.players.p1.hp, h2 = L.S.players.p2.hp;
    const ee = endBoth(L.S);
    ok(ee.some((e) => e.type === "dazed" && e.eid === L.b.id) && !ee.some((e) => e.type === "enemyAct" && e.eid === L.b.id) && L.b.dazed === 0 && L.b.step === step0 + 1, "星锁：敌方回合首领不出手、失衡清掉、循环跳过这一招", { step0, step: L.b.step });
    ok(L.S.players.p1.hp === h1 && L.S.players.p2.hp === h2, "星锁：这回合首领没打到人");
    const B = fire({ p1: 1, p2: 4 });
    ok(B.kind === "burst" && B.b.vuln >= KS.burst.vuln && B.b.ward === 0 && B.hp0 - B.b.hp === B.want, "焚星（菲尔偏多）：× 0.75、击碎星障、易伤 3", { v: B.b.vuln, d: B.hp0 - B.b.hp, want: B.want });
    const D = fire({ p1: 3, p2: 3 });
    ok(D.kind === "duo" && D.hp0 - D.b.hp === D.want && D.want === Math.floor(D.b.maxHp * RULES.comboPct[1] * 1.25) && !D.b.vuln && !D.b.dazed, "双星合击（均衡）：× 1.25 大伤害、击碎星障", { d: D.hp0 - D.b.hp, want: D.want });
  }
  // 攒住：解锁后不放，每个敌方回合 +1，首领重聚星障 +10%；第 hold + 1 个敌方回合开始星光散去
  {
    const S = Bx(4), b = bossOf(S);
    Object.assign(S.const, { formed: 2, unlocked: true, tally: { p1: 2, p2: 1 } });
    b.ward = W.min;
    let seen = [];
    for (let i = 1; i <= W.hold; i++) { const ev = endBoth(S); seen.push([S.const.hold, b.ward, S.const.unlocked]); ok(ev.some((e) => e.type === "comboHold" && e.hold === i && !e.fade), `攒住：第 ${i} 个敌方回合记一次`, ev.filter((e) => e.type === "comboHold")); if (!b.alive || S.phase !== "player") break; }
    ok(b.ward === Math.min(W.pct, W.min + W.hold * W.regrow) && S.const.unlocked, "攒住：每回合首领重聚星障 +10%（不超过 30%）", seen);
    const ev = endBoth(S);
    ok(ev.some((e) => e.type === "comboHold" && e.fade) && !S.const.unlocked && S.const.formed === 1, "攒太久：星光散去，重新上锁、差 1 个连星", { u: S.const.unlocked, f: S.const.formed });
  }
  // 独奏引爆 vs 各玩各的：rules.indie 时谁都不引爆搭档的星痕，只能独奏
  {
    const { state: S } = mk("E1", 3, { rules: { indie: true } });
    const e = S.enemies[0]; e.hp = e.maxHp = 999; e.marks.p1 = 4; e.marks.p2 = 0;
    const [d] = giveHand(S, "p2", ["pinShot"]); S.players.p2.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p2", uid: d, target: e.id });
    ok(!r.events.some((x) => x.type === "detonate") && e.marks.p1 === 4, "各玩各的：不引爆搭档的星痕", r.events.filter((x) => x.type === "detonate"));
    e.marks.p2 = 2;
    const [d2] = giveHand(S, "p2", ["pinShot"]);
    const r2 = apply(S, { type: "playCard", pid: "p2", uid: d2, target: e.id });
    ok(r2.events.some((x) => x.type === "detonate" && x.self && x.color === "p2") && e.marks.p1 === 4 && e.marks.p2 === 2, "各玩各的：只独奏自己的星痕", r2.events.filter((x) => x.type === "detonate"));
  }
  // 按角色定招式：1P 菲尔、2P 露缇亚 → 1P 偏多 = 焚星
  {
    const cfg = battleConfig({ enc: "B1", seed: 1, chars: { p1: "gunner", p2: "lutia" } });
    ok(cfg.rules && cfg.rules.comboLean && cfg.rules.comboLean.p1 === "burst" && cfg.rules.comboLean.p2 === "lock", "battleConfig：座位招式按角色（菲尔 = 焚星、露缇亚 = 星锁）", cfg.rules);
    const cfg0 = battleConfig({ enc: "B1", seed: 1, chars: { p1: "lutia", p2: "gunner" } });
    ok(!cfg0.rules, "缺省座位（1P 露缇亚、2P 菲尔）不写 rules（配置逐位不变）", cfg0.rules);
  }
  // 普通战没有星障 / 失衡字段（状态逐位不变）
  {
    const { state: S } = mk("E1", 3);
    ok(S.enemies.every((e) => !("ward" in e) && !("dazed" in e)), "普通战敌人没有 ward / dazed 字段");
  }
}

section("v1.8 新卡：星律 / 星垣 / 星盾裁决 / 星陨连斩 / 炽心弹 / 速装 / 火控标定 / 连爆引信 / 迎击（交锋射击 / 以攻代守 / 枪林）/ 轻装星囊 / 统一负面");
{
  const big = (S) => { for (const e of S.enemies) { e.hp = 999; e.maxHp = 999; e.block = 0; } };
  const play = (S, pid, id, target) => { const [u] = giveHand(S, pid, [id]); S.players[pid].energy = Math.max(S.players[pid].energy, 5); return apply(S, { type: "playCard", pid, uid: u, target }); };
  // 星律：每回合第一次把你的星痕刻到上限 +1 能量
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p1, e = S.enemies[0];
    play(S, "p1", "starRule", null);
    e.marks.p1 = RULES.markCap - 1; p.energy = 1;
    play(S, "p1", "starMark", e.id);
    ok(e.marks.p1 === RULES.markCap && p.energy === 5 - 1 + 1, "星律：刻到上限 +1 能量", p.energy);
    const en = p.energy; e.marks.p1 = RULES.markCap - 1;
    play(S, "p1", "starMark", e.id);
    ok(p.energy === Math.max(en, 5) - 1, "星律：每回合只一次", p.energy);
  }
  // 星垣：回合开始格挡至多保留 12
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p1;
    play(S, "p1", "starBastion", null);
    p.block = 20; force(S, "e1", "zap", "p2"); force(S, "e2", "drift");
    endBoth(S);
    ok(p.block === CARDS.starBastion.keepBlock, "星垣：下回合格挡保留 12（20 → 12）", p.block);
  }
  // 星盾裁决：伤害 = 4 + 较高格挡；有嘲讽 2 段
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p1, e = S.enemies[0]; p.block = 10;
    let hp0 = e.hp; play(S, "p1", "shieldVerdict", e.id);
    ok(hp0 - e.hp === CARDS.shieldVerdict.dmg + 10, "星盾裁决：没嘲讽 1 段 = 4 + 10", hp0 - e.hp);
    p.taunt = 1; p.block = 10; hp0 = e.hp; play(S, "p1", "shieldVerdict", e.id);
    ok(hp0 - e.hp === 2 * (CARDS.shieldVerdict.dmg + 10), "星盾裁决：有嘲讽 2 段", hp0 - e.hp);
  }
  // 星陨连斩 / 连爆引信：本场引爆次数上限 +1（至多 +2）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0];
    play(S, "p1", "meteorFall", e.id);
    ok(S.players.p1.bc.detCapUp === 1, "星陨连斩：本场引爆次数上限 +1", S.players.p1.bc.detCapUp);
    e.marks.p2 = 3; e.detCount = RULES.detPerTurn;
    const r = play(S, "p1", "pinShot", e.id);
    ok(r.events.some((x) => x.type === "detonate" && !x.self), "星陨连斩：本回合已被引爆满 2 次，还能再引爆一次", e.detCount);
    play(S, "p1", "meteorFall", e.id); play(S, "p1", "meteorFall", e.id);
    ok(S.players.p1.bc.detCapUp === 3 && S.rules.detPerTurn + Math.min(RULES.detCapMax, 3) === RULES.detPerTurn + 2, "破限上限：至多 +2", S.players.p1.bc.detCapUp);
    const { state: T } = mk("E1", 3); big(T);
    play(T, "p2", "chainBlast", T.enemies[0].id);
    ok(T.players.p2.bc.detCapUp === 1, "连爆引信：菲尔的同一个破限", T.players.p2.bc.detCapUp);
  }
  // 炽心弹：每打出一次本场 +2（至多 +10）
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0], d = [];
    for (let i = 0; i < 7; i++) { const hp0 = e.hp; play(S, "p2", "forgeShot", e.id); d.push(hp0 - e.hp); }
    ok(J(d) === J([6, 8, 10, 12, 14, 16, 16]), "炽心弹：6 → 8 → … → 16 封顶", d);
  }
  // 速装（11.27 #1）：装填 2，仅从未满装满时 +1 能量（每回合 1 次；已满再打不再白嫖）
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p2; p.ammo = 3;
    const e1 = p.energy;
    play(S, "p2", "quickLoad", null);
    ok(p.ammo === RULES.ammoCap && p.energy === Math.max(e1, 5) - 1 + 1, "速装：从未满(3)装满(5)时 +1 能量", [p.ammo, p.energy]);
    const e2 = p.energy;
    play(S, "p2", "quickLoad", null);
    ok(p.energy === Math.max(e2, 5) - 1, "速装：每回合只一次且已满不返能", p.energy);
    const { state: S2 } = mk("E1", 3); big(S2);
    const p2 = S2.players.p2; p2.ammo = RULES.ammoCap;
    const e3 = p2.energy;
    play(S2, "p2", "quickLoad", null);
    ok(p2.energy === Math.max(e3, 5) - 1, "速装：出牌前已满膛不触发返能", p2.energy);
  }
  // 火控标定：每回合第一次引爆后抽 1
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p2, e = S.enemies[0];
    play(S, "p2", "fireControl", null);
    e.marks.p1 = 2; const h0 = p.hand.length;
    play(S, "p2", "pinShot", e.id);
    ok(p.hand.length === h0 + 1, "火控标定：引爆后抽 1（放进 1、打出 1、抽 1）", [h0, p.hand.length]);
  }
  // 迎击：以攻代守 2 层 + 焰弹 → 敌人打你时对冲（伤害 −5、敌人受 5、焰弹 −1）；只护自己；CORE_REV 27 回合结束不清零
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p2; p.ammo = 3;
    play(S, "p2", "standGround", null);
    ok(p.intercept === CARDS.standGround.intercept, "以攻代守：迎击 2", p.intercept);
    const a0 = p.ammo;
    force(S, "e1", "zap", "p2"); force(S, "e2", "drift");
    const hpE = S.enemies[0].hp, hp0 = p.hp, b0 = p.block;
    const ev = endBoth(S);
    const ic = ev.find((x) => x.type === "intercept");
    ok(ic && ic.pid === "p2" && ic.dmg === RULES.interceptDmg && hpE - S.enemies[0].hp >= RULES.interceptDmg && p.ammo === a0 - 1, "迎击：对冲 1 发（敌人受 5、焰弹 −1）", { ic, ammo: p.ammo });
    ok(p.intercept === 0, "迎击：11.27 #10 下个己方回合开始清零（不跨回合留存）", p.intercept);
    ok(S.players.p2.bc.intercepts === 1, "迎击：本场计数 +1");
    const hp1 = S.enemies[0].hp; play(S, "p2", "counterShot", S.enemies[0].id);
    ok(hp1 - S.enemies[0].hp === CARDS.counterShot.dmg + 1, "交锋射击：本场迎击 1 次 → +1 伤害", hp1 - S.enemies[0].hp);
  }
  // 枪林：敌方回合开始按焰弹数获得迎击（至多 3）
  {
    const { state: S } = mk("E1", 3); big(S);
    const p = S.players.p2; p.ammo = 5;
    play(S, "p2", "gunForest", null);
    force(S, "e1", "drift"); force(S, "e2", "drift");
    const ev = endBoth(S);
    ok(ev.some((x) => x.type === "status" && x.target === "p2" && x.key === "intercept" && x.value === CARDS.gunForest.interceptTurn), "枪林：敌方回合开始迎击 3", ev.filter((x) => x.key === "intercept"));
  }
  // 轻装星囊：牌组 ≤ 20 张时第一回合 +1 能量
  {
    const cfg = battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, relics: { p1: ["starHairpin", "lightPack"], p2: ["tracerWheel"] } });
    const T = createBattle(cfg).state;
    ok(T.players.p1.energy === T.players.p1.maxEnergy + 1 && T.players.p2.energy === T.players.p2.maxEnergy, "轻装星囊：起始牌组 10 张 → 第一回合 +1 能量", [T.players.p1.energy, T.players.p2.energy]);
    const big21 = Array.from({ length: 21 }, () => "strike");
    const T2 = createBattle(battleConfig({ enc: "E1", seed: 1, chars: { p1: "lutia", p2: "gunner" }, decks: { p1: big21 }, relics: { p1: ["starHairpin", "lightPack"], p2: ["tracerWheel"] } })).state;
    ok(T2.players.p1.energy === T2.players.p1.maxEnergy, "轻装星囊：21 张不触发", T2.players.p1.energy);
  }
  // 统一负面：星爆「对有负面的敌人 +N」——只有易伤（没有星痕）也吃到
  {
    const { state: S } = mk("E1", 3); big(S);
    const e = S.enemies[0]; e.vuln = 1; e.marks.p1 = 0; e.marks.p2 = 0;
    const hp0 = e.hp; play(S, "p1", "starBurst", null);
    ok(hp0 - e.hp === Math.floor((CARDS.starBurst.dmg + CARDS.starBurst.plusIfPartnerMark) * 1.5), "统一负面：只有易伤也算（星爆 +N）", hp0 - e.hp);
  }
}

section("v1.8 星露：useItem（每种效果、投给搭档 +50%、拒绝原因、回放 / 增量自洽）、itemView / itemTargets");
{
  const { ITEMS, ITEM_IDS, ITEM_SLOTS, itemFx } = await import("../src/core/index.js");
  const { boardCfg, comboAtOf } = await import("../src/core/constellation.js");
  const W = (items, enc = "E1", seed = 3, extra = {}) => createBattle({ seed, enc, decks: { p1: STARTER_DECK.p1, p2: STARTER_DECK.p2 }, items, ...extra }).state;
  const use = (S, pid, slot, target) => apply(S, { type: "useItem", pid, slot, target });
  /** 指令前后：逐事件增量自洽 + 呈现状态（含瓶位）与真状态一致 */
  const replayed = (S0, cmd) => {
    let shown = applyEvent(null, { type: "battleStart", snapshot: JSON.parse(JSON.stringify(S0)) });
    const r = apply(S0, cmd);
    let bad = null;
    for (const ev of r.events) { bad = bad || deltaCheck(shown, ev); shown = applyEvent(shown, ev); }
    const errs = displayDiff(shown, S0);
    if (J(shown.players.p1.items) !== J(S0.players.p1.items) || J(shown.players.p2.items) !== J(S0.players.p2.items)) errs.push("items");
    return { r, bad, errs };
  };
  ok(ITEM_IDS.length === 19 && ITEM_SLOTS === 2 && ITEM_IDS.every((id) => ITEMS[id].id === id && ["common", "uncommon", "rare"].includes(ITEMS[id].rarity)), "星露表：19 种、2 个瓶位、品级复用卡牌三档", ITEM_IDS);
  // 没给 items：战斗状态没有这个字段（旧状态逐位不变）
  ok(!("items" in createBattle({ seed: 1, enc: "E1", decks: STARTER_DECK }).state.players.p1), "没给 items 时玩家状态没有 items 字段");
  // 回光：自己 12 / 投给搭档 18（不超过上限）
  {
    const S = W({ p1: ["lightDew", "lightDew"], p2: [null, null] });
    S.players.p1.hp = 30; S.players.p2.hp = 30;
    const a = replayed(S, { type: "useItem", pid: "p1", slot: 0, target: "p1" });
    ok(a.r.ok && S.players.p1.hp === 42 && S.players.p1.items[0] === null && !a.bad && !a.errs.length, "回光星露：自己回 12、瓶位清空、增量自洽", [S.players.p1.hp, a.bad, a.errs]);
    const ev = a.r.events[0];
    ok(ev.type === "itemUse" && ev.pid === "p1" && ev.slot === 0 && ev.id === "lightDew" && ev.target === "p1" && ev.ally === false, "事件 itemUse{pid, slot, id, target, ally}", ev);
    const b = replayed(S, { type: "useItem", pid: "p1", slot: 1, target: "p2" });
    ok(S.players.p2.hp === 48 && b.r.events[0].ally === true && !b.errs.length, "回光星露：投给搭档 +50% → 18", S.players.p2.hp);
  }
  // 磐 / 迅 / 炽 / 满膛（投给搭档）
  {
    const S = W({ p1: ["stoneDew", "swiftDew"], p2: ["blazeDew", "chamberDew"] });
    const b0 = S.players.p2.block, h0 = S.players.p2.hand.length;
    use(S, "p1", 0, "p2"); use(S, "p1", 1, "p2");
    ok(S.players.p2.block === b0 + Math.floor(ITEMS.stoneDew.fx.block * 1.5) && S.players.p2.hand.length === h0 + Math.floor(ITEMS.swiftDew.fx.draw * 1.5), "磐星露 / 迅星露投给搭档：21 格挡、抽 4", [S.players.p2.block - b0, S.players.p2.hand.length - h0]);
    const e0 = S.players.p1.energy;
    use(S, "p2", 0, "p1");
    ok(S.players.p1.energy === e0 + 3, "炽星露投给搭档：+3 能量（不计输送上限）", S.players.p1.energy - e0);
    const a = replayed(S, { type: "useItem", pid: "p2", slot: 1, target: "p2" });
    ok(S.players.p2.ammo === ITEMS.chamberDew.fx.load && S.players.p2.bc.ammoCapUp === ITEMS.chamberDew.fx.ammoCapUp && !a.bad && !a.errs.length, "满膛星露（自己）：装填 3、本场转轮上限 +1", [S.players.p2.ammo, S.players.p2.bc.ammoCapUp]);
  }
  // 敌人类：刻 / 焚 / 碎障 / 缚（不吃 +50%）
  {
    const S = W({ p1: ["markDew", "burnDew"], p2: ["shatterDew", "bindDew"] });
    const e = S.enemies[0];
    const a = replayed(S, { type: "useItem", pid: "p1", slot: 0, target: e.id });
    ok(e.marks.p1 === ITEMS.markDew.fx.mark && !a.bad && !a.errs.length, "刻星露：刻使用者颜色 4 层", e.marks);
    use(S, "p1", 1, e.id);
    ok(e.burn === ITEMS.burnDew.fx.burn, "焚星露：本场灼烧上限 +2 并灼烧 8", e.burn);
    use(S, "p2", 0, e.id); use(S, "p2", 1, e.id);
    ok(e.vuln === ITEMS.shatterDew.fx.vuln && e.weak === ITEMS.bindDew.fx.weak, "碎障 / 缚星露：易伤 3、虚弱 3", [e.vuln, e.weak]);
  }
  // 11.27 新增星露：裂星露 / 星爆露 / 战星露 / 星盾凝露 / 溯光露 / 极寒星露 / 镜星露 / 虚空星露（含回放增量自洽）
  {
    const S = W({ p1: ["strikeDew", "novaDew"], p2: ["mightDew", "aegisDew"] });
    const [e1, e2] = S.enemies; e1.hp = 80; e2.hp = 80; e1.block = 0; e2.block = 0;
    const r1 = replayed(S, { type: "useItem", pid: "p1", slot: 0, target: e1.id });
    ok(r1.r.ok && e1.hp === 60 && !r1.bad && !r1.errs.length, "裂星露：单体 20 伤且回放自洽", [e1.hp, r1.bad, r1.errs]);
    const r2 = replayed(S, { type: "useItem", pid: "p1", slot: 1, target: null });
    ok(r2.r.ok && e1.hp === 48 && e2.hp === 68 && !r2.bad && !r2.errs.length, "星爆露：全体 12 伤且回放自洽", [e1.hp, e2.hp, r2.errs]);
    const r3 = replayed(S, { type: "useItem", pid: "p2", slot: 0, target: "p1" });
    ok(r3.r.ok && S.players.p1.str === 3 && !r3.bad && !r3.errs.length, "战星露投给搭档：本场 +3 力量", [S.players.p1.str, r3.errs]);
    const r4 = replayed(S, { type: "useItem", pid: "p2", slot: 1, target: "p2" });
    ok(r4.r.ok && S.players.p2.bc.endBlock === 4 && !r4.bad && !r4.errs.length, "星盾凝露：本场回合末 +4 格挡", [S.players.p2.bc.endBlock, r4.errs]);
  }
  {
    const S = W({ p1: ["recallDew", "frostDew"], p2: ["mirrorDew", "voidDew"] });
    const p1 = S.players.p1, p2 = S.players.p2;
    const highC = { uid: "c999", id: "meteorRain" };
    p1.discard.push({ uid: "c998", id: "strike" }, highC);
    const e0 = p1.energy;
    const r1 = replayed(S, { type: "useItem", pid: "p1", slot: 0, target: "p1" });
    ok(r1.r.ok && p1.hand.some((c) => c.uid === "c999") && !p1.discard.some((c) => c.uid === "c999") && p1.energy === e0 + 1 && !r1.bad && !r1.errs.length, "溯光露：从弃牌堆取回最高费牌 + 1 能量，且回放自洽", [r1.bad, r1.errs]);
    const e = S.enemies[0]; e.frost = 0;
    const r2 = replayed(S, { type: "useItem", pid: "p1", slot: 1, target: e.id });
    ok(r2.r.ok && e.frost === 4 && p1.edge === 2 && p1.armor === 2 && !r2.bad && !r2.errs.length, "极寒星露：目标冻伤 4 + 自己凝锋 2 / 霜铠 2", [e.frost, p1.edge, p1.armor, r2.errs]);
    const r3 = replayed(S, { type: "useItem", pid: "p2", slot: 0, target: "p2" });
    const [dCard] = giveHand(S, "p2", ["defend"]); p2.energy = 3; const b0 = p2.block;
    apply(S, { type: "playCard", pid: "p2", uid: dCard, target: null });
    ok(r3.r.ok && p2.block === b0 + CARDS.defend.block * 2 && !r3.errs.length, "镜星露：下一张技能/攻击牌重放 1 次", [p2.block - b0, r3.errs]);
    const r4 = replayed(S, { type: "useItem", pid: "p2", slot: 1, target: "p2" });
    p2.block = 0; p2.armor = 0; S.enemies[0].frost = 0; const hp0 = p2.hp;
    force(S, "e1", "zap", "p2"); force(S, "e2", "drift");
    endBoth(S);
    ok(r4.r.ok && hp0 - p2.hp === Math.floor(ENEMIES.jelly.moves.zap.dmg / 2), "虚空星露：本回合受击伤害减半", hp0 - p2.hp);
  }
  // 碎障星露打首领：星障 −15%
  {
    const S = createBattle({ seed: 2, enc: "B1", decks: STARTER_DECK, sim: { startPhase2: true }, items: { p1: ["shatterDew", "coreShard"], p2: ["resonDew", null] } }).state;
    const b = S.enemies.find((x) => x.id === S.const.eid), w0 = b.ward;
    use(S, "p1", 0, b.id);
    ok(b.ward === Math.max(0, w0 - ITEMS.shatterDew.fx.wardCut), "碎障星露：首领星障 −15%", [w0, b.ward]);
    const f0 = S.const.formed;
    const a = replayed(S, { type: "useItem", pid: "p1", slot: 1, target: null });
    ok(S.const.formed === f0 + 1 && !a.bad && !a.errs.length, "星核碎片：连星进度 +1（显示态同步）", [S.const.formed, a.errs]);
    ok(S.const.unlocked === (S.const.formed >= comboAtOf(S, boardCfg(ENEMIES, S.const))), "星核碎片：够了就解锁");
    const h1 = S.players.p1.hand.length, h2 = S.players.p2.hand.length, e1 = S.players.p1.energy, e2 = S.players.p2.energy;
    use(S, "p2", 0, null);
    ok(S.players.p1.hand.length === h1 + ITEMS.resonDew.fx.draw && S.players.p2.hand.length === h2 + ITEMS.resonDew.fx.draw && S.players.p1.energy === e1 + ITEMS.resonDew.fx.energy && S.players.p2.energy === e2 + ITEMS.resonDew.fx.energy, "共鸣星露：两人各抽 2、各 +2 能量（不吃 +50%）");
  }
  // 拒绝原因
  {
    const S = W({ p1: ["lightDew", null], p2: ["markDew", "coreShard"] });
    ok(use(S, "p1", 1, "p1").reason === "empty", "空瓶位 → empty");
    ok(use(S, "p1", 0, "e1").reason === "badTarget", "回光不能对敌人 → badTarget");
    ok(use(S, "p2", 0, "p1").reason === "badTarget", "刻星露不能对角色 → badTarget");
    ok(use(S, "p2", 1, null).reason === "badTarget", "没有星位盘：星核碎片 → badTarget");
    ok(apply(S, { type: "useItem", pid: "p1", slot: "0", target: "p1" }).reason === "badCmd", "slot 不是整数 → badCmd");
    S.players.p2.down = true;
    ok(use(S, "p1", 0, "p2").reason === "badTarget", "倒下的搭档不能投 → badTarget");
    ok(use(S, "p2", 0, "e1").reason === "down", "星魂不能用星露 → down");
    S.players.p2.down = false;
    apply(S, { type: "endTurn", pid: "p1" });
    ok(use(S, "p1", 0, "p1").reason === "ready", "已准备 → ready");
    const T = W({ p1: ["lightDew", null], p2: [null, null] }); T.phase = "enemy";
    ok(use(T, "p1", 0, "p1").reason === "phase", "不在己方回合 → phase");
  }
  // 选择器
  {
    const v = selectors.itemView("lightDew");
    ok(v && v.name === "回光星露" && v.target === "ally" && v.outOfBattle && /12/.test(v.text) && /18/.test(v.allyText), "itemView：{id, name, rarity, target, text, allyText, outOfBattle}", v);
    ok(selectors.itemView("markDew").allyText === null && ITEM_IDS.every((id) => selectors.itemView(id).text.length > 0), "itemView：敌人类 allyText = null；每种都有文案");
    const S = W({ p1: ["lightDew", "markDew"], p2: [null, null] });
    const t0 = selectors.itemTargets(S, "p1", 0), t1 = selectors.itemTargets(S, "p1", 1);
    ok(J(t0.map((x) => [x.ref, x.ok, x.ally])) === J([["p1", true, false], ["p2", true, true]]), "itemTargets：回光 = 自己 / 搭档（搭档 ally）", t0);
    ok(t1.length === S.enemies.filter((e) => e.alive).length && t1.every((x) => x.ok && !x.ally), "itemTargets：刻星露 = 存活敌人", t1);
    ok(selectors.itemTargets(S, "p2", 0).length === 0, "itemTargets：空瓶位 → []");
    ok(itemFx("swiftDew", true).draw === 4 && itemFx("markDew", true).mark === ITEMS.markDew.fx.mark, "itemFx：投给搭档只对自己 / 搭档类 +50%");
  }
}

section("v1.8 打断口径统一：伤害阈值（写了 breakAt 用它，没写按 chargeBreak × 当前阶段生命）/ 结果统一 = 失衡 / interruptInfo");
{
  // 精英哨兵·核心光炮（breakAt 34）：玩家回合累计 ≥ 34 → 失衡，敌方回合不出手
  {
    const { state: S } = createBattle({ seed: 1, enc: "L1", decks: STARTER_DECK });
    const sen = S.enemies.find((e) => e.key === "sentinel");
    force(S, sen.id, "cannon"); sen.lock = "p1"; touch(S);
    const info0 = selectors.interruptInfo(S, sen.id);
    const wantBk = ENEMIES.sentinel.moves.cannon.breakAt;
    ok(info0 && info0.canInterrupt && info0.charged && info0.ways[0].kind === "damage" && info0.need === wantBk && info0.progress === 0, `interruptInfo：核心光炮 = 伤害阈值 ${wantBk}`, info0);
    sen.hp = 999; sen.block = 0; sen.chargeDmg = wantBk - 5;
    const [u] = giveHand(S, "p1", ["strike"]); S.players.p1.energy = 3;
    const r = apply(S, { type: "playCard", pid: "p1", uid: u, target: sen.id });
    const ib = r.events.find((x) => x.type === "intentBroken");
    ok(ib && ib.to === "daze" && ib.by === "damage" && sen.dazed === 1 && sen.intent && sen.intent.dazed, "打断：失衡（to: daze, by: damage），意图显示失衡", { ib, intent: sen.intent });
    const ev = endBoth(S);
    ok(ev.some((x) => x.type === "dazed" && x.eid === sen.id) && !ev.some((x) => x.type === "enemyAct" && x.eid === sen.id), "打断：敌方回合核心光炮作废、哨兵不出手");
  }
  // 首领的 ✦（伊瑟·星核射线，没写 breakAt）：阈值 = ceil(当前阶段最大生命 × 15%)
  {
    const S = createBattle({ seed: 2, enc: "B1", decks: STARTER_DECK }).state;
    const b = S.enemies.find((e) => e.key === "ise");
    force(S, b.id, "beam", "p1"); touch(S);
    const info = selectors.interruptInfo(S, b.id);
    ok(info && info.canInterrupt && info.need === Math.ceil(b.maxHp / actHpOf(S, b.key) * RULES.chargeBreak.boss), "首领 ✦ 没写 breakAt：阈值 = 当前阶段最大生命（乘本幕倍率前）× chargeBreak.boss", { need: info && info.need, hp: b.maxHp });
    ok(info.next === null || (typeof info.next.label === "string" && info.next.in === 2), "interruptInfo：下一招预告（读条）", info.next);
  }
}

section("CORE_REV 20：能力牌进消耗堆、同名能力叠加口径、能力小标 powerList");
{
  const play = (S, pid, id, target = null) => { const [u] = giveHand(S, pid, [id]); S.players[pid].energy = 9; const r = apply(S, { type: "playCard", pid, uid: u, target }); return { u, r }; };
  const giveUp = (S, pid, id) => { const [u] = giveHand(S, pid, [id]); const c = S.players[pid].hand.find((x) => x.uid === u); c.up = 1; S.players[pid].energy = 9; return apply(S, { type: "playCard", pid, uid: u, target: null }); };
  // 呼应（星辉呼应）：两张 = 每次呼应抽 2、每回合至多 4（之前共用计数，上限仍 2）
  {
    const { state: S } = mkLoop("E1", 4);
    play(S, "p1", "echoCall"); play(S, "p1", "echoCall");
    const e = S.enemies[0], draws = [];
    for (let i = 0; i < 3; i++) {
      e.marks.p1 = 2; e.block = 0; e.hp = 999;
      const h0 = S.players.p1.hand.length + S.players.p1.draw.length > 0 ? S.players.p1.hand.length : 0;
      play(S, "p2", "pinShot", e.id);
      draws.push(S.players.p1.hand.length - h0);
    }
    ok(J(draws) === J([2, 2, 0]), "两张星辉呼应：每次呼应抽 2，每回合至多 4（上限相加）", draws);
  }
  // 星辉剑势：两张 = 一次大引爆 +2 力量，每场至多 +4
  {
    const { state: S } = mkLoop("E1", 4);
    play(S, "p2", "swordMomentum"); play(S, "p2", "swordMomentum");
    const str0 = S.players.p2.str, e = S.enemies[0], got = [];
    for (let i = 0; i < 3; i++) { e.marks.p1 = 3; e.block = 0; e.hp = 999; const s0 = S.players.p2.str; play(S, "p2", "pinShot", e.id); got.push(S.players.p2.str - s0); }
    ok(J(got) === J([2, 2, 0]) && S.players.p2.str === str0 + 4, "两张星辉剑势：每次大引爆 +2 力量，每场至多 +4", { got, str0, str: S.players.p2.str });
  }
  // 晨星誓约：两张 = 每个敌方回合改向 2 次，每次刻印 2（不是每次刻 4）
  {
    const { state: S } = mk("E1", 6);
    play(S, "p1", "morningOath"); play(S, "p1", "morningOath");
    force(S, "e1", "zap", "p2"); force(S, "e2", "zap", "p2");
    const m0 = S.enemies.map((e) => e.marks.p1 || 0);
    const ev = endBoth(S);
    const rd = ev.filter((x) => x.type === "damage" && x.src && x.src.startsWith && x.src.startsWith("e") && x.target === "p1").length;
    const dm = S.enemies.map((e, i) => (e.marks.p1 || 0) - m0[i]);
    ok(rd >= 2 && dm.every((d) => d === 2), "两张晨星誓约：两次单体攻击都改打露缇亚，每个攻击者刻印 2", { rd, dm });
  }
  // 荆棘光环：反击叠加，挺身翻倍不叠加（×2 不是 ×4）
  {
    const { state: S } = mk("E1", 6);
    play(S, "p1", "thornAura"); play(S, "p1", "thornAura");
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    endBoth(S);
    ok(S.players.p1.thorns === CARDS.thornAura.turnThorns * 2, "两张荆棘光环：每回合反击相加", S.players.p1.thorns);
    ok(CARDS.thornAura.kw.includes("noStack") && CARDS.eternalFlame.kw.includes("noStack") && /不可叠加/.test(selectors.cardView(null, null, { id: "thornAura" }).text) && /不可叠加/.test(selectors.cardView(null, null, { id: "eternalFlame" }).text) && KEYWORDS.noStack,
      "开关项（挺身翻倍 / 灼烧不减半）卡面写\"不可叠加\"并有关键词浮窗");
    ok(!isNewWordCard("thornAura", ["thorns"]) && !isNewWordCard("eternalFlame", ["burn"]), "\"不可叠加\"不算新词（概念预算 / 奖励抽取不变）");
  }
  // powerList：同名合成一项、张数 / 升级数、合计文案、来源卡
  {
    const { state: S } = mk("E1", 6);
    play(S, "p1", "thornSigil"); giveUp(S, "p1", "thornSigil"); play(S, "p1", "thornAura");
    const L = selectors.powerList(S, "p1");
    const ts = L.find((x) => x.id === "thornSigil"), ta = L.find((x) => x.id === "thornAura");
    ok(L.length === 2 && L[0].id === "thornSigil" && ts.n === 2 && ts.up === 1 && ts.stack && ts.vals.thornsMark === 2 * CARDS.thornSigil.thornsMark && ts.src.length === 2 && /刻印/.test(ts.text) && ta && !ta.stack,
      "powerList：同名合成（×2、1 张升级）、数值相加、来源卡、开关项 stack false", L);
    ok(J(selectors.powerList(S, "p2")) === "[]", "powerList：没有能力 → []");
    const sh = clone(S);
    ok(J(selectors.powerList(sh, "p1")) === J(L), "powerList：对呈现状态也能调（只读显示字段）");
    ok(S.players.p1.exhaust.filter((c) => c.id === "thornSigil").length === 2 && S.players.p1.exhaust.some((c) => c.id === "thornAura"), "三张能力都在消耗堆里");
  }
}

section("v1.9 压力检定 / 守势破限 / 伏星开局兑现 / 星刻之刃");
{
  const play = (S, pid, id, target = null) => { const [u] = giveHand(S, pid, [id]); S.players[pid].energy = 9; return apply(S, { type: "playCard", pid, uid: u, target }); };
  const trap = (S, pid, id, owner) => { const [u] = giveHand(S, pid, [id]); S.players[pid].energy = 9; return apply(S, { type: "setTrap", pid, uid: u, owner }); };
  const RL = (p1, extra = {}) => mk("E1", 3, { relics: { p1: p1 || [], p2: [], shared: [] }, ...extra }).state;
  const calm = (S) => { force(S, "e1", "drift"); force(S, "e2", "drift"); };

  // —— 压力检定 ——
  {
    // 伊瑟·星核射线：检定招（失败 = 护盾）；没被打断、出手后发 checkFail
    const S = createBattle({ seed: 2, enc: "B1", decks: STARTER_DECK }).state;
    const b = S.enemies.find((e) => e.key === "ise");
    force(S, b.id, "beam", "p1");
    const f = CHECKS.ise.fail, n = Math.ceil(b.maxHp * f.block);
    const info = selectors.interruptInfo(S, b.id);
    ok(info && info.charged && info.fail && info.fail.kind === "block" && info.fail.n === n && /格挡/.test(info.fail.text) && b.intent && b.intent.check, "interruptInfo.fail：伊瑟检定失败 = 护盾（kind / n / text），意图带 check", info && info.fail);
    b.block = 0;
    const ev = endBoth(S);
    const cf = ev.find((x) => x.type === "checkFail" && x.eid === b.id);
    ok(cf && cf.move === "beam" && cf.fx.block === n && b.block >= n, "检定没被打断 → 出手后 checkFail，fx 与 CHECKS 一致（护盾到账）", { cf, block: b.block });
  }
  {
    // 打断了就没有失败后果
    const S = createBattle({ seed: 2, enc: "B1", decks: STARTER_DECK }).state;
    const b = S.enemies.find((e) => e.key === "ise");
    force(S, b.id, "beam", "p1");
    const need = selectors.interruptInfo(S, b.id).need;
    b.chargeDmg = need - 1; b.block = 0;
    const r = play(S, "p1", "strike", b.id);
    const ev = endBoth(S);
    ok(r.events.some((x) => x.type === "intentBroken" && x.eid === b.id) && !ev.some((x) => x.type === "checkFail"), "检定被打断：失衡，不结算失败后果");
  }
  {
    // 苍翼：失败 = 狂暴 +1；每层让之后的检定打断值 + 当前阶段生命 × rageStep
    const S = createBattle({ seed: 2, enc: "B1b", decks: STARTER_DECK }).state;
    const w = S.enemies.find((e) => e.key === "skywing");
    const mv = CHECKS.skywing.moves[0];
    force(S, w.id, mv, "p1");
    const need0 = selectors.interruptInfo(S, w.id).need;
    ok(need0 === Math.ceil(w.maxHp / actHpOf(S, w.key) * RULES.chargeBreak.boss) && (w.rage || 0) === 0, "苍翼检定：打断值 = 当前阶段生命（乘本幕倍率前）× chargeBreak.boss", need0);
    const ev = endBoth(S);
    ok(ev.some((x) => x.type === "checkFail" && x.eid === w.id && x.fx.rage === 1) && w.rage === 1, "苍翼检定失败：狂暴 +1", ev.filter((x) => x.type === "checkFail"));
    force(S, w.id, mv, "p1");
    const need1 = selectors.interruptInfo(S, w.id).need;
    ok(need1 === Math.ceil(w.maxHp / actHpOf(S, w.key) * (RULES.chargeBreak.boss + RULES.rageStep)) && need1 > need0 && breakAtOf(S, w, ENEMIES.skywing.moves[mv]) === need1, "狂暴 1 层：打断值 + maxHp × rageStep", { need0, need1 });
    ok(selectors.interruptInfo(S, w.id).fail.kind === "rage", "interruptInfo.fail：狂暴");
  }
  {
    // 星蚀强化亚种（没登记检定）：最重的一招自动成为检定招，失败狂暴 +1
    const key = Object.keys(ENEMIES).find((k) => ENEMIES[k].strong && !CHECKS[k] && !CHECKS[ENEMIES[k].base]);
    const d = ENEMIES[key], c = checkOf(key);
    const tot = (m) => (m.dmg || 0) * (typeof m.hits === "number" ? m.hits : 1) * (m.target === "all" ? 2 : 1);
    const max = Math.max(...Object.values(d.moves).filter((m) => m.dmg).map(tot));
    ok(c && c.moves.length === 1 && tot(d.moves[c.moves[0]]) === max && c.fail.rage === 1, `星蚀强化亚种 ${key}：最重一招 = 检定招，失败狂暴 +1`, c);
    ok(checkOf("strike_not_enemy") === null && checkOf(Object.keys(ENEMIES).find((k) => !ENEMIES[k].strong && !CHECKS[k] && !CHECKS[ENEMIES[k].base])) === null, "普通敌人没有检定");
  }

  // —— 守势破限 ——
  {
    const keep = (rel) => { const S = RL(rel); calm(S); const p = S.players.p1; p.block = 20; p.thorns = 6; endBoth(S); return [p.block, p.thorns]; };
    ok(J(keep([])) === J([0, 0]), "没有守势破限：回合开始格挡 / 反击清零", keep([]));
    ok(J(keep(["cstL2a"])) === J([10, 3]), "星座加护·星盾守誓（中成）：格挡 / 反击回合开始只减半", keep(["cstL2a"]));
    ok(J(keep(["cstL2c"])) === J([20, 6]), "星座大成·星盾守誓：格挡 / 反击回合开始不消失", keep(["cstL2c"]));
    ok(J(keep(["thornCrown"])) === J([0, 6]), "荆棘王冠：反击不消失（格挡照常清零）", keep(["thornCrown"]));
    ok(J(selectors.keepInfo(RL(["cstL2a"]), "p1")) === J({ block: 50, thorns: 50 }) && J(selectors.keepInfo(RL(["thornCrown"]), "p1")) === J({ block: 0, thorns: 100 }), "keepInfo：保留比例");
  }
  {
    // 反击回刺：thornsHit 事件；星棘光纹回刺时给格挡
    const S = RL([]); force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    const p = S.players.p1; p.thorns = 3; p.block = 0;
    const ev = endBoth(S);
    const i = ev.findIndex((x) => x.type === "thornsHit");
    ok(i >= 0 && ev[i].pid === "p1" && ev[i].eid === "e1" && ev[i].dmg === 3 && ev.slice(i).some((x) => x.type === "damage" && x.target === "e1" && x.kind === "thorns"), "反击回刺：thornsHit {pid, eid, dmg} 在回刺伤害之前", ev[i]);
    const T = RL([]); force(T, "e1", "zap", "p1"); force(T, "e2", "drift");
    play(T, "p1", "thornSigil");
    const ev2 = endBoth(T);
    const j = ev2.findIndex((x) => x.type === "thornsHit");
    ok(j >= 0 && ev2.slice(j).some((x) => x.type === "block" && x.target === "p1" && x.delta === CARDS.thornSigil.thornsBlock), "星棘光纹：回刺时获得格挡", ev2.slice(j, j + 4).map((x) => x.type));
  }
  {
    const S = RL([]); const p = S.players.p1; p.thorns = 0;
    play(S, "p1", "haloCounter"); const t1 = p.thorns;
    play(S, "p1", "haloCounter");
    ok(t1 === CARDS.haloCounter.thorns && p.thorns === t1 + CARDS.haloCounter.thorns + CARDS.haloCounter.thornsIfThorns, "光环反击：已有反击时再 +3", [t1, p.thorns]);
    p.thorns = 12; p.block = 15; const tz = p.taunt || 0;
    play(S, "p1", "toothForTooth");
    ok(p.thorns === 12 + CARDS.toothForTooth.thornsDouble && p.taunt === tz + 1, "以牙还牙：反击翻倍至多 +10；格挡 ≥ 15 时嘲讽", [p.thorns, p.taunt]);
    p.thorns = 4; play(S, "p1", "toothForTooth");
    ok(p.thorns === 8, "以牙还牙：反击少时就是翻倍", p.thorns);
    p.block = 12; const h0 = p.hand.length;
    play(S, "p1", "rockHeart");
    ok(p.block === 20 && p.hand.length === h0 + 1, "磐石之心：格挡到 20 → 抽 1", [p.block, p.hand.length, h0]);
    p.block = 0; const h1 = p.hand.length;
    play(S, "p1", "rockHeart");
    ok(p.block === CARDS.rockHeart.block && p.hand.length === h1, "磐石之心：格挡不到 20 不抽", [p.block, p.hand.length, h1]);
  }
  {
    const S = RL([]); const p = S.players.p1; p.block = 40;
    const al = S.enemies.filter((e) => e.alive); al.forEach((e) => { e.block = 0; e.vuln = 0; });
    const hp0 = al.map((e) => e.hp), n = Math.floor(40 * CARDS.shieldBurst.blockBurst / 100);
    play(S, "p1", "shieldBurst");
    ok(p.block === 40 - n && al.every((e, i) => (hp0[i] - n <= 0 ? !e.alive : e.hp === hp0[i] - n)), `盾爆：消耗 ${n} 格挡，对所有敌人各造成 ${n}`, [p.block, al.map((e) => e.hp), hp0]);
  }

  // —— 伏星开局兑现 ——
  {
    const S = RL([]); calm(S);
    const p1 = S.players.p1, p2 = S.players.p2, D = CARDS.guardStar.trap.dawn;
    trap(S, "p1", "guardStar", "p1");
    const ev = endBoth(S);
    const ts = types(ev).indexOf("turnStart"), fi = ev.findIndex((x) => x.type === "trapFlip" && x.cause === "dawn");
    ok(fi > ts && ts >= 0 && ev[fi].id === "guardStar" && p1.block === D.block && !p1.traps.some(Boolean) && p1.hand.length === p2.hand.length + D.draw,
      "护星没被打：下回合开局兑现（trapFlip cause dawn、格挡 4、起手多抽 1）", { block: p1.block, h1: p1.hand.length, h2: p2.hand.length });
    const T = RL([]); force(T, "e1", "zap", "p1"); force(T, "e2", "drift");
    trap(T, "p1", "guardStar", "p1");
    const ev2 = endBoth(T);
    ok(ev2.filter((x) => x.type === "trapFlip").length === 1 && ev2.find((x) => x.type === "trapFlip").cause === "trigger" && T.players.p1.block === 0 && T.players.p1.hand.length === T.players.p2.hand.length,
      "护星被打了：只结算触发效果，不再开局兑现（二选一）", ev2.filter((x) => x.type === "trapFlip"));
  }
  {
    const S = RL([]); calm(S);
    const p1 = S.players.p1, p2 = S.players.p2;
    trap(S, "p1", "dawnPact", "p1"); trap(S, "p2", "dawnPact", "p1");
    const ev = endBoth(S);
    ok(ev.filter((x) => x.type === "trapFlip" && x.cause === "dawn").length === 2 && p1.energy === p1.maxEnergy + 1 && p1.block === 5 && p1.hand.length === p2.hand.length + 2 * CARDS.dawnPact.trap.dawn.draw,
      "两张破晓星约给同一人：伏星能量每回合至多 1，多的换 5 格挡；抽牌照给", { e: p1.energy, max: p1.maxEnergy, block: p1.block, h1: p1.hand.length, h2: p2.hand.length });
  }
  {
    const S = RL([]); calm(S);
    const p1 = S.players.p1;
    trap(S, "p1", "starOath", "p1");
    endBoth(S);
    ok(p1.block === CARDS.starOath.trap.dawn.block, "星垣誓约开局兑现：格挡", p1.block);
    p1.block = 20; calm(S);
    endBoth(S);
    ok(p1.block === 10, "星垣誓约：开局兑现的那回合结束，格挡只减半（下回合开始 20 → 10）", p1.block);
  }

  // —— 星刻之刃 / 引爆的机制加成 ——
  {
    const S = RL([]); const e = S.enemies[0];
    play(S, "p1", "starEdge");
    play(S, "p1", "strike", e.id);
    ok((e.marks.p1 || 0) === 1, "星刻之刃：攻击命中后刻 1", e.marks);
    const T = RL([]); const f = T.enemies[0];
    play(T, "p1", "starEdge"); play(T, "p1", "starEdge");
    play(T, "p1", "strike", f.id);
    ok((f.marks.p1 || 0) === 2, "两张星刻之刃：数值相加，刻 2", f.marks);
    const U = RL([]); const g = U.enemies[0];
    play(U, "p1", "starEdge");
    play(U, "p1", "dustPoke", g.id);
    ok((g.marks.p1 || 0) === 1, "星刻之刃：多段攻击每个目标只刻一次", g.marks);
    const N = RL([], { rules: { noCoop: true } }); const h = N.enemies[0];
    play(N, "p1", "starEdge"); play(N, "p1", "strike", h.id);
    ok(!(h.marks.p1 > 0), "noCoop：星刻之刃不刻", h.marks);
    ok(/刻印/.test(selectors.cardView(null, null, { id: "starEdge" }).text) && /刻印/.test(selectors.cardView(null, null, { id: "markChamber" }).text), "星刻之刃 / 标定弹膛 卡面写明刻印");
  }
  {
    // 破晓一击：引爆了抽 1
    const S = RL([]); const e = S.enemies[0], p1 = S.players.p1;
    e.marks.p2 = 3; const h0 = p1.hand.length;
    const r = play(S, "p1", "dawnStrike", e.id);
    ok(r.events.some((x) => x.type === "detonate") && p1.hand.length === h0 + 1, "破晓一击：引爆了 → 抽 1", [h0, p1.hand.length]);
    // 引燃弹：引爆了本场灼烧上限 +1
    const T = RL([]); const f = T.enemies[0], p2 = T.players.p2;
    f.marks.p1 = 2; const bc0 = (p2.bc && p2.bc.burnCapUp) || 0;
    const r2 = play(T, "p2", "ignite", f.id);
    ok(r2.events.some((x) => x.type === "detonate") && p2.bc.burnCapUp === bc0 + 1, "引燃弹：引爆了 → 本场灼烧上限 +1", p2.bc);
    // 爆燃弹：引爆了装填 1
    const U = RL([]); const g = U.enemies[0], q2 = U.players.p2;
    g.marks.p1 = 2; q2.ammo = 0;
    const r3 = play(U, "p2", "blastShell", g.id);
    ok(r3.events.some((x) => x.type === "detonate") && q2.ammo === 1, "爆燃弹：引爆了 → 装填 1", q2.ammo);
    // 没引爆就没有机制加成
    const V = RL([]); const k = V.enemies[0], v1 = V.players.p1;
    const hv = v1.hand.length;
    play(V, "p1", "dawnStrike", k.id);
    ok(v1.hand.length === hv, "破晓一击：没引爆 → 不抽", [hv, v1.hand.length]);
    ok(/引爆了/.test(selectors.cardView(null, null, { id: "dawnStrike" }).text), "卡面写「引爆了：…」");
  }
}

section("v1.9 锻星：兼得 / 留存 / 清场检定 / 升级对照");
{
  const setUp = (S, pid, id, owner) => { const [u] = giveHand(S, pid, [id]); S.players[pid].hand.find((x) => x.uid === u).up = 1; S.players[pid].energy = 9; return apply(S, { type: "setTrap", pid, uid: u, owner }); };
  const playUp = (S, pid, id, target = null) => { const [u] = giveHand(S, pid, [id]); S.players[pid].hand.find((x) => x.uid === u).up = 1; S.players[pid].energy = 9; return apply(S, { type: "playCard", pid, uid: u, target }); };
  // 兼得：星棘+ 被打触发后不离场，下回合开局照样兑现，然后离场
  {
    const { state: S } = mk("E1", 3);
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift");
    const p1 = S.players.p1;
    setUp(S, "p1", "starThorn", "p1");
    const slot = p1.traps.findIndex((t) => t && t.id === "starThorn");
    const T = CARDS_UP.starThorn.trap;
    const ev = endBoth(S);
    const flips = ev.filter((x) => x.type === "trapFlip" && x.id === "starThorn");
    ok(flips.length === 2 && flips[0].cause === "trigger" && flips[1].cause === "dawn", "兼得：先被打触发，再在下回合开局兑现", flips.map((x) => x.cause));
    ok(!p1.traps[slot] && p1.thorns >= T.dawn.thorns, "兼得：开局兑现后离场，反击到账", { traps: p1.traps, thorns: p1.thorns });
    ok(!ev.some((x) => x.type === "trapClear" && x.slot === slot && ev.indexOf(x) < ev.indexOf(flips[1])), "兼得：触发后没有离场（直到开局兑现）");
  }
  {
    // 兼得在触发后、开局前：trapView.fired = true，且同一回合第二次攻击不会再触发它
    const { state: S } = mk("E1", 3);
    const p1 = S.players.p1;
    setUp(S, "p1", "starThorn", "p1");
    const slot = p1.traps.findIndex((t) => t && t.id === "starThorn");
    force(S, "e1", "zap", "p1"); force(S, "e2", "zap", "p1");
    const seen = [];
    for (const pid of ["p1", "p2"]) { const r = apply(S, { type: "endTurn", pid }); seen.push(...r.events); }
    const trig = seen.filter((x) => x.type === "trapFlip" && x.id === "starThorn" && x.cause === "trigger");
    ok(trig.length === 1, "兼得：已触发的不会被第二次攻击再翻", trig.length);
    ok(CARDS_UP.starThorn.trap.both && !CARDS.starThorn.trap.both, "星棘升级版 = 兼得，本体不是");
    ok(selectors.upgradeDiff("starThorn").tags.some((t) => t.k === "both"), "upgradeDiff：星棘 → 兼得");
    void slot;
  }
  {
    // 预判射击：敌方回合开始必定触发 → 本体就是兼得，下回合开局引爆加成照样到账
    const { state: S } = mk("E1", 3);
    const p2 = S.players.p2;
    const [u] = giveHand(S, "p2", ["sideFire"]); p2.energy = 9;
    apply(S, { type: "setTrap", pid: "p2", uid: u, owner: "p2" });
    force(S, "e1", "drift"); force(S, "e2", "drift");
    const ev = endBoth(S);
    const fl = ev.filter((x) => x.type === "trapFlip" && x.id === "sideFire").map((x) => x.cause);
    ok(J(fl) === J(["trigger", "dawn"]) && p2.detBoost === CARDS.sideFire.trap.dawn.detBoost, "预判射击：狙击后下回合开局下一次引爆每层 +2", { fl, detBoost: p2.detBoost });
  }
  // 留存：磐石之心+ 这回合结束格挡只减半
  {
    const { state: S } = mk("E1", 3);
    force(S, "e1", "drift"); force(S, "e2", "drift");
    const p1 = S.players.p1;
    playUp(S, "p1", "rockHeart");
    const b0 = p1.block;
    endBoth(S);
    ok(b0 === CARDS_UP.rockHeart.block && p1.block === Math.floor(b0 / 2), "留存：磐石之心+ 回合开始格挡只减半", { b0, now: p1.block });
    ok(/只减半/.test(selectors.cardView(null, null, { id: "rockHeart", up: 1 }).text), "留存的卡面文案");
  }
  // 清场检定：浮岩巨兽·碾压那回合把浮岩全清掉 = 打断（失衡）；没清完不算
  {
    const S = createBattle({ seed: 2, enc: "L2", decks: STARTER_DECK }).state;
    const b = S.enemies.find((e) => e.key === "behemoth");
    force(S, b.id, "crush", "p1");
    const rocks = () => S.enemies.filter((x) => x.alive && x.key === "rock" && x.owner === b.id);
    const info = selectors.interruptInfo(S, b.id);
    const way = info.ways.find((w) => w.kind === "clear");
    ok(way && way.need === rocks().length && way.adds === "rock" && way.name, "interruptInfo：清场检定（还剩几块浮岩）", info.ways);
    const rs = rocks();
    for (const r of rs.slice(0, -1)) { const [u] = giveHand(S, "p1", ["strike"]); S.players.p1.energy = 9; r.hp = 1; apply(S, { type: "playCard", pid: "p1", uid: u, target: r.id }); }
    ok(!b.dazed && rocks().length === 1, "还剩 1 块：没打断");
    const last = rocks()[0]; last.hp = 1;
    const [u2] = giveHand(S, "p1", ["strike"]); S.players.p1.energy = 9;
    const r2 = apply(S, { type: "playCard", pid: "p1", uid: u2, target: last.id });
    ok(b.dazed && r2.events.some((x) => x.type === "intentBroken" && x.eid === b.id && x.by === "clear"), "清光浮岩：打断（intentBroken by clear）", r2.events.filter((x) => x.type === "intentBroken"));
    const ev = endBoth(S);
    ok(!ev.some((x) => x.type === "checkFail" && x.eid === b.id), "清场打断：没有失败后果");
  }
  {
    // 狂暴对写死打断值（哨兵·核心光炮 breakAt）也生效
    const key = Object.keys(ENEMIES).find((k) => CHECKS[k] && CHECKS[k].fail.rage && CHECKS[k].moves.some((m) => ENEMIES[k].moves[m] && ENEMIES[k].moves[m].breakAt));
    if (key) {
      const mv = CHECKS[key].moves.find((m) => ENEMIES[key].moves[m].breakAt), m = ENEMIES[key].moves[mv];
      const e = { key, maxHp: 100, rage: 2, intentId: mv };
      ok(breakAtOf({ rules: { ...RULES, actHp: null, actTierHp: null, enemyHpCoef: null }, tier: "elite" }, e, m) === m.breakAt + Math.ceil(100 * 2 * RULES.rageStep), "狂暴：写死的打断值也 + maxHp × rageStep / 层", key);
    } else ok(true, "（没有写死打断值的狂暴检定）");
  }
  // upgradeDiff：质变标签 / 数值变化 / 起始打击防御只有 +3
  {
    const d1 = selectors.upgradeDiff("starRing"), d2 = selectors.upgradeDiff("meteorRain"), d3 = selectors.upgradeDiff("strike"), d4 = selectors.upgradeDiff("flare");
    ok(d1 && d1.big && d1.tags[0].k === "hits" && d1.aoe, "upgradeDiff：星环斩+ 多段（全体）", d1);
    ok(d2 && d2.tags.some((t) => t.k === "cost") && d2.after.cost === d2.before.cost - 1, "upgradeDiff：流星雨+ 费用 −1", d2);
    ok(d3 && !d3.big && d3.basic && d3.nums[0].k === "dmg" && d3.nums[0].to === 9, "upgradeDiff：打击 = 只有 +3（取舍里的最差选项）", d3);
    ok(d4 && d4.tags.some((t) => t.k === "aoe"), "upgradeDiff：信号弹+ 变全体", d4);
    ok(selectors.upgradeDiff("curse1") === null, "没有升级版 → null");
    const noBig = Object.keys(CARDS).filter((id) => CARDS[id].up && !["strike", "defend"].includes(id) && !selectors.upgradeDiff(id).big);   // CORE_REV 25：凛也纳入（原来排除了凛，纳剑 / 折霜 / 寒光 / 星落霜庭的升级版没有质变）
    ok(noBig.length === 0, "v1.9 牌组除了打击 / 防御，所有升级版都有质变（含凛的 52 张）", noBig);
    ok(Object.keys(CARDS).filter((id) => CARDS[id].char === "rin" && CARDS[id].up).length === 52, "凛 52 张有升级版，全部过质变检查");
  }
}

section("v1.9 合体技配方 comboRecipes");
{
  // 草图字段：ward / ready / cur / byKind；每种 dmg / fx / cond / when / slots / orderCode / plan / alt
  const S = createBattle({ seed: 1, enc: "B1", decks: STARTER_DECK, sim: { startPhase2: true } }).state;
  const r = selectors.comboRecipes(S);
  ok(!!r, "comboRecipes：伊瑟阶段二开盘");
  if (r) {
    ok("ward" in r && "ready" in r && r.cur === r.now && r.byKind && Object.values(r.byKind).every((k) => r.kinds.includes(k)), "comboRecipes：顶层 ward / ready / cur / byKind", Object.keys(r));
    ok(r.kinds.every((k) => Array.isArray(k.fx) && typeof k.cond === "string" && (k.when === "now" || k.when === "next") && k.slots && ["free", "lastBy", "each2", "alt"].includes(k.orderCode) && Array.isArray(k.plan) && "alt" in k && (k.dmg == null || k.dmg >= 0)), "comboRecipes：每种招式带草图字段", r.kinds[0]);
    ok(r.kinds.every((k) => !k.plan.length || (k.plan[0].shape === k.shape.id && k.plan[0].by === k.perPlayer)), "comboRecipes：plan[0] = 建议的下一个连星");
  }
}
{
  const B1 = (seed = 1) => createBattle({ seed, enc: "B1", decks: STARTER_DECK, sim: { startPhase2: true } }).state;
  ok(selectors.comboRecipes(mk("E1").state) === null && selectors.comboRecipes(createBattle({ seed: 1, enc: "B1", decks: STARTER_DECK }).state) === null, "comboRecipes：普通战 / 没开盘 → null");
  const S = B1();
  const r0 = selectors.comboRecipes(S);
  const K0 = r0 ? Object.fromEntries(r0.kinds.map((k) => [k.kind, k])) : {};
  ok(r0 && r0.formed === 0 && r0.comboAt === RULES.comboAt[1] && r0.more === RULES.comboAt[1] && r0.kinds.length === 3 && K0.duo && K0.lock && K0.burst && K0.duo.by === null && K0.lock.by === "p1" && K0.burst.by === "p2" && K0.duo.now && !K0.duo.ready,
    "comboRecipes：开盘三种招式（双星合击 / 星锁偏 1P / 焚星偏 2P），现在的配色 = 双星合击、没解锁不能按", r0);
  const sumN = (k, pid) => k.perPlayer[pid].reduce((a, x) => a + x.n, 0);
  ok(r0.kinds.every((k) => k.progress.lit === 0 && k.progress.need === 3 && sumN(k, "p1") + sumN(k, "p2") === 3 && sumN(k, "p1") > 0 && sumN(k, "p2") > 0 && /两人都要点/.test(k.order)),
    "comboRecipes：每种都挑 3 颗的图形，两人都要点、最后一颗由缺的颜色点", r0.kinds.map((k) => [k.kind, k.perPlayer, k.order]));
  ok(sumN(K0.lock, "p1") === 2 && sumN(K0.burst, "p2") === 2 && K0.lock.shapes === 2 && K0.duo.shapes === 2 && K0.lock.reachable,
    "comboRecipes：偏向的一方在图形里多点 1 颗，每个连星推进 1 → 星锁要连 2 个", { lock: K0.lock, burst: K0.burst });
  ok(r0.kinds.every((k) => k.perPlayer.p1.concat(k.perPlayer.p2).every((x) => typeof x.label === "string" && x.label && Number.isInteger(x.have))), "comboRecipes：每项都有条件文字与手牌可点张数");
  for (const p of [S.players.p1, S.players.p2]) p.energy = 10;
  const [a1] = giveHand(S, "p1", ["strike"]);
  apply(S, { type: "playCard", pid: "p1", uid: a1, target: "e1" });
  const r1 = selectors.comboRecipes(S);
  const K1 = Object.fromEntries(r1.kinds.map((k) => [k.kind, k]));
  ok(K1.lock.progress.lit === 1 && K1.duo.progress.lit === 1 && sumN(K1.lock, "p1") + sumN(K1.lock, "p2") === 2 && sumN(K1.lock, "p2") >= 1 && /要先点|都由/.test(K1.lock.order),
    "comboRecipes：点亮 1 颗后同一图形 progress 1/3、剩下 2 颗里搭档至少 1 颗", K1.lock);
  ok(J(selectors.comboRecipes(clone(S))) === J(r1), "comboRecipes：对 clone 的呈现状态结果一致");
  S.const.tally = { p1: 3, p2: 0 }; S.const.formed = 2; S.const.unlocked = true;
  const r2 = selectors.comboRecipes(S);
  const K2 = Object.fromEntries(r2.kinds.map((k) => [k.kind, k]));
  ok(r2.now === "lock" && K2.lock.ready && K2.lock.shapes === 0 && !K2.duo.ready && K2.duo.shapes >= 1 && /追平/.test(K2.duo.hint) && r2.holdLeft === RULES.ward.hold,
    "comboRecipes：配色偏 1P 3:0 且已解锁 → 现在就能按星锁；双星合击要 2P 追平", r2);
}

section("CORE_REV 25：审核 1123 规则修复（锻星扣层 / 连锁副目标 / onDet 统一结算 / 双星结界座次 / 零段刻印 / 兼得已触发同步）");
{
  const giveUp = (S, pid, id, up) => { const [u] = giveHand(S, pid, [id]); const c = S.players[pid].hand.find((x) => x.uid === u); if (up) c.up = 1; S.players[pid].energy = 9; return u; };
  const sumParts = (pv) => pv.parts.reduce((n, x) => n + x.v, 0);
  // —— 锻星分项 = 这次实际扣掉的搭档星痕（终幕检定窗口每层 1 + 20 = 21）——
  // 原问题：极光贯星+ 遇搭档 5 层只扣 3 层（留半），加成按 5 层算，多 42；星河不息保留 2 层（扣 0）时也多 42。
  const loomCase = (row) => {
    const S = mk("G4a", 5, { relics: { p1: row.half ? ["halfMoon"] : [], p2: [], shared: [] } }).state;
    const e = S.enemies.find((x) => x.key === "loomGuard");
    force(S, e.id, "snapIse", "p1");
    e.marks = { p1: row.own || 0, p2: row.partner };
    if (row.keep) { const k = giveUp(S, "p2", "starKeep", false); apply(S, { type: "playCard", pid: "p2", uid: k, target: null }); }
    const uid = giveUp(S, "p1", row.card, true);
    const cmd = { type: "playCard", pid: "p1", uid, target: e.id };
    const pv = selectors.preview(S, cmd)[e.id];
    const before = e.marks.p2;
    const r = apply(S, cmd);
    const det = r.events.find((x) => x.type === "detonate");
    const cons = r.events.find((x) => x.type === "mark" && x.cause === "consume" && x.color === "p2");
    return { S, e, det, used: before - e.marks.p2, consDelta: cons ? -cons.delta : null, pv };
  };
  const per = RULES.forgeDetPer + CHECKS.loomGuard.forgeDetPer;
  {
    const r = loomCase({ card: "auroraPierce", partner: 5 });
    ok(r.used === 3 && r.consDelta === 3 && r.det && r.det.bonus === 5 * CARDS_UP.auroraPierce.det + 3 * per, "极光贯星+ 遇 5 层（留半扣 3）：锻星分项按 3 层 × 21（原来按 5 层，多 42）", { used: r.used, bonus: r.det && r.det.bonus, expect: 5 * CARDS_UP.auroraPierce.det + 3 * per });
    ok(sumParts(r.pv) === r.pv.dmg && r.pv.parts.some((x) => x.k === "forge" && x.v === 3 * per), "极光贯星+ 预览分解的锻星项 = 3 × 21", r.pv.parts);
  }
  {
    const r = loomCase({ card: "breakStar", partner: 2, keep: true });
    ok(r.used === 0 && r.det && r.det.bonus === 2 * CARDS_UP.breakStar.det, "星河不息保留全部 2 层（扣 0）：没有锻星分项（原来多 42）", { used: r.used, bonus: r.det && r.det.bonus });
    ok(!r.pv.parts.some((x) => x.k === "forge"), "星河不息全保留：预览也没有锻星项", r.pv.parts);
  }
  {
    const r = loomCase({ card: "breakStar", partner: 5, keep: true });
    ok(r.used === 3 && r.det.bonus === 5 * CARDS_UP.breakStar.det + 3 * per, "星河不息部分保留（5 层留 2 扣 3）：锻星分项按 3 层", { used: r.used, bonus: r.det.bonus });
  }
  {
    const r = loomCase({ card: "breakStar", partner: 5, half: true });
    ok(r.used === 3 && r.det.bonus === 3 * (CARDS_UP.breakStar.det + 2) + 3 * per, "半月棱镜（5 层扣一半 3）：锻星分项按 3 层", { used: r.used, bonus: r.det.bonus });
  }
  {
    const r = loomCase({ card: "breakStar", partner: 3 });
    ok(r.used === 3 && r.det.bonus === 3 * CARDS_UP.breakStar.det + 3 * per && sumParts(r.pv) === r.pv.dmg, "普通消耗（3 层全扣）：锻星分项 3 层（不变）", { used: r.used, bonus: r.det.bonus });
  }
  // —— 连锁引信+：两个目标都在检定窗口，各算各的扣层和窗口 ——
  // 原问题：第二幕衡两半都在检定招，主目标引爆加成 30、副目标 9（少 21）。
  for (const swap of [false, true]) {
    const S = mk("B2", 4).state;
    const sun = S.enemies.find((x) => x.key === "hengSun"), moon = S.enemies.find((x) => x.key === "hengMoon");
    force(S, sun.id, "cross", "p1"); force(S, moon.id, "blade", "p1");
    for (const e of [sun, moon]) { e.marks = { p1: 0, p2: 3 }; e.block = 0; e.vuln = 0; }
    const [main, sub] = swap ? [moon, sun] : [sun, moon];
    const uid = giveUp(S, "p1", "chainFuse", true);
    const cmd = { type: "playCard", pid: "p1", uid, target: main.id };
    const pv = selectors.preview(S, cmd);
    const r = apply(S, cmd);
    const dets = r.events.filter((x) => x.type === "detonate");
    const want = 3 * CARDS.chainFuse.det + 3 * (RULES.forgeDetPer + 6);
    const dm = dets.find((x) => x.target === main.id), ds = dets.find((x) => x.target === sub.id);
    ok(dm && ds && dm.bonus === want && ds.bonus === want, `连锁引信+${swap ? "（主副互换）" : ""}：主、副目标引爆加成都 = 3 层 × (3 + 1 + 6) = ${want}`, { main: dm && dm.bonus, sub: ds && ds.bonus });
    ok(sumParts(pv[sub.id]) === pv[sub.id].dmg && pv[sub.id].parts.some((x) => x.k === "forge" && x.v === 3 * (RULES.forgeDetPer + 6)), "连锁副目标的预览带锻星项", pv[sub.id].parts);
    const subDmg = r.events.filter((x) => x.type === "damage" && x.target === sub.id).reduce((n, x) => n + x.amount, 0);
    ok(subDmg === pv[sub.id].dmg, "连锁副目标：预览伤害 = 实发伤害", { subDmg, pv: pv[sub.id].dmg });
  }
  // —— 织星者棱镜 + 破晓一击：星痕只在副目标时也抽 1（整张牌统一结算一次）——
  for (const where of ["sub", "main", "both"]) {
    const S = mk("E1", 3, { relics: { p1: ["weaverPrism"], p2: [], shared: [] } }).state;
    const [a, b] = S.enemies.filter((x) => x.alive);
    a.marks = { p1: 0, p2: where === "sub" ? 0 : 3 }; b.marks = { p1: 0, p2: where === "main" ? 0 : 3 };
    a.hp = a.maxHp = 200; b.hp = b.maxHp = 200;
    const uid = giveUp(S, "p1", "dawnStrike", false);
    const h0 = S.players.p1.hand.length - 1;
    const r = apply(S, { type: "playCard", pid: "p1", uid, target: a.id });
    const n = r.events.filter((x) => x.type === "detonate").length;
    ok(n === (where === "both" ? 2 : 1) && S.players.p1.hand.length === h0 + 1, `织星者棱镜 + 破晓一击（星痕在${{ sub: "副目标", main: "主目标", both: "两个目标" }[where]}）：引爆 ${n} 次，引爆了 → 抽 1（整张牌一次）`, { n, h0, now: S.players.p1.hand.length });
  }
  // —— 双星结界+：两种座次、两条兑现路径，两人起手都是 5 + 2 ——
  for (const owner of ["p1", "p2"]) for (const hit of [false, true]) {
    const S = mk("E1", 3).state;
    force(S, "e1", hit ? "zap" : "drift", hit ? owner : null); force(S, "e2", "drift");
    const [u] = giveHand(S, "p1", ["twinBarrier"]); S.players.p1.hand.find((x) => x.uid === u).up = 1; S.players.p1.energy = 9;
    ok(apply(S, { type: "setTrap", pid: "p1", uid: u, owner }).ok, "盖下双星结界+");
    for (const p of PIDS) { const P = S.players[p]; P.discard.push(...P.hand.splice(0)); }
    const ev = endBoth(S);
    const fl = ev.filter((x) => x.type === "trapFlip" && x.id === "twinBarrier").map((x) => x.cause);
    const D = CARDS_UP.twinBarrier.trap.dawn.drawBoth;
    ok(J(fl) === J(hit ? ["trigger", "dawn"] : ["dawn"]) && S.players.p1.hand.length === RULES.handDraw + D && S.players.p2.hand.length === RULES.handDraw + D,
      `双星结界+ 盖在 ${owner} 身前${hit ? "（先被触发）" : "（没被触发）"}：两人起手都 ${RULES.handDraw + D} 张`, { fl, h1: S.players.p1.hand.length, h2: S.players.p2.hand.length });
  }
  // —— 星刻之刃 + 满月斩：0 能量 0 段不刻；有段数（被格挡也算）照刻 ——
  {
    const S = mk("E1", 3).state; const e = S.enemies[0];
    const [se] = giveHand(S, "p1", ["starEdge"]); S.players.p1.energy = 9; apply(S, { type: "playCard", pid: "p1", uid: se, target: null });
    const [fm] = giveHand(S, "p1", ["fullMoon"]); S.players.p1.energy = 0;
    const r = apply(S, { type: "playCard", pid: "p1", uid: fm, target: e.id });
    ok(r.ok && !r.events.some((x) => x.type === "damage") && !(e.marks.p1 > 0), "满月斩 0 能量：没有本体攻击段 → 星刻之刃不刻（原来刻 1）", { marks: e.marks, ok: r.ok });
    e.block = 99;
    const [fm2] = giveHand(S, "p1", ["fullMoon"]); S.players.p1.energy = 1;
    apply(S, { type: "playCard", pid: "p1", uid: fm2, target: e.id });
    ok(e.marks.p1 === 1 + CARDS.fullMoon.markHit, "满月斩 1 能量全被格挡：一段本体出手 → 星刻之刃照刻（+ 每段刻印 1）", e.marks);
  }
  // —— 兼得已触发：呈现状态跟着事件同步 fired（原来 21 条呈现事件里一直是 false）；开局兑现的伏星只等 1 个敌方回合 ——
  {
    const { state: S, events: ev0 } = mk("E1", 3);
    let shown = null; for (const x of ev0) shown = applyEvent(shown, x);
    const p1 = S.players.p1;
    const [u] = giveHand(S, "p1", ["starThorn"]); p1.hand.find((x) => x.uid === u).up = 1; p1.energy = 9;
    shown = clone(S);
    for (const x of apply(S, { type: "setTrap", pid: "p1", uid: u, owner: "p1" }).events) shown = applyEvent(shown, x);
    const ref = "p1#t" + p1.traps.findIndex((t) => t && t.id === "starThorn");
    ok(selectors.trapView(shown, ref).left === 1 && selectors.trapView(shown, ref).both && !selectors.trapView(shown, ref).fired, "开局兑现的伏星：left = 1（下回合开局就兑现，不走兜底）", selectors.trapView(shown, ref));
    force(S, "e1", "zap", "p1"); force(S, "e2", "drift"); shown = clone(S);
    const seen = [];
    for (const pid of PIDS) for (const x of apply(S, { type: "endTurn", pid }).events) {
      shown = applyEvent(shown, x);
      if (x.type === "trapFlip" && x.id === "starThorn") seen.push([x.cause, !!(selectors.trapView(shown, ref) || {}).fired]);
      else if (seen.length === 1 && x.type === "damage") seen.push(["dmg", !!(selectors.trapView(shown, ref) || {}).fired]);
    }
    ok(J(seen.slice(0, 2)) === J([["trigger", true], ["dmg", true]]) && seen.some((x) => x[0] === "dawn" && !x[1]), "兼得：触发那条事件起呈现状态 fired = true，开局兑现时清掉", seen);
  }
  // —— upgradeDiff 数值项都有显示名（升级比较页逐项显示）——
  {
    const keys = new Set();
    for (const id of Object.keys(CARDS)) { const d = selectors.upgradeDiff(id); if (d) for (const n of d.nums) keys.add(n.k); }
    const { UP_NUM_NAME } = await import("../src/run/core_adapter.js");
    const miss = [...keys].filter((k) => !UP_NUM_NAME[k]);
    ok(miss.length === 0, "upgradeDiff.nums 的每个键在升级比较页都有显示名", miss);
  }
}

section("CORE_REV 26：审核 1123「制作人保留的三项」（0 费抽牌循环探针 / 冷热冲击的直接伤害来源）");
{
  // —— 全卡表循环探针（"不做无限、回能 / 抽牌循环要有上限"）：同一张牌 2 / 3 份，起手 = 全在手里 / 只 1 张在手其余在弃牌堆，
  //    能量只够打一次，牌堆里没有别的牌；打出次数超过张数 = 靠自己抽回自己无限出。
  //    原来命中 10 项：一环解封 / 一环解封+（1 生命时解封不扣血，三项上限无限叠）、凝冰锁+（配凛冬将至满溢 0 能量打穿首领）+ 下面 7 项。
  //    KNOWN 是其他职业 / 无色里**还没处理**的已知项（审核报告「修复记录 · 保留三项」待确认 ①）：它们循环时没有无上限的资源
  //    （星芒倍增受星痕上限封顶、净化 / 拂尘 / 星径跃迁只换牌、弱点解析+ 只叠易伤回合数），改它们会动到露缇亚 + 菲尔的正式链标定，留给主策定。
  //    新增的牌进了这张表就是 FAIL；处理掉一项后把它从 KNOWN 里删掉（表与实测必须逐项相等，白名单不许多留）。
  const KNOWN = ["dustOff", "dustOff+", "multiply+", "purify", "purify+", "starPath", "weakSpot+"];
  const spam = (id, up, n, inHand) => {
    const d = up ? CARDS_UP[id] : CARDS[id];
    const ch = ["lutia", "gunner", "rin"].includes(d.char) ? d.char : "lutia";
    const S = createBattle(battleConfig({ enc: "E1", seed: 702, chars: ch === "gunner" ? { p1: "gunner", p2: "lutia" } : { p1: ch, p2: "gunner" }, firstBattle: true })).state, p = S.players.p1;
    for (const e of S.enemies) e.hp = e.maxHp = 9999;
    const cs = Array.from({ length: n }, (_, i) => ({ id, uid: "lp" + i, up: up ? 1 : 0 }));
    p.hand = cs.slice(0, inHand); p.draw = []; p.discard = cs.slice(inHand); p.energy = d.cost > 0 ? d.cost : 0;
    let k = 0;
    for (; k < 40; k++) {
      const c = p.hand.find((h) => h.id === id), e = S.enemies.find((x) => x.alive);
      if (!c || !e || d.trap) break;
      let r = null;
      try { r = apply(S, { type: "playCard", pid: "p1", uid: c.uid, target: d.target === "enemy" ? e.id : d.target === "player" ? "p1" : null }); } catch (err) { r = null; }
      if (!r || !r.ok) break;
      while (p.pickDiscard > 0 && p.hand.length) if (!apply(S, { type: "discard", pid: "p1", uid: p.hand[0].uid }).ok) break;
    }
    return k;
  };
  const found = [];
  for (const c of Object.values(CARDS)) for (const up of [false, true]) {
    const d = up ? CARDS_UP[c.id] : c;
    if (!d || d.power) continue;
    if ([2, 3].some((n) => [n, 1].some((h) => spam(c.id, up, n, h) > n))) found.push(c.id + (up ? "+" : ""));
  }
  found.sort();
  ok(!found.some((k) => CARDS[k.replace("+", "")].char === "rin"), "循环探针：凛的牌没有靠同名互抽无限出的（原来一环解封 / 一环解封+ / 凝冰锁+）", found);
  ok(J(found) === J(KNOWN), "循环探针：全卡表命中项 = 已知待处理清单（新牌不许进表，处理掉的要从清单删掉）", { found, KNOWN });
  ok(CARDS.unsealOne.exhaust === true && CARDS_UP.unsealOne.exhaust === true && CARDS.unsealOne.kw.includes("exhaust"), "一环解封：消耗（基础 / 升级），卡面带「消耗」词");
  ok(CARDS.iceLock.draw === 1 && CARDS.iceLock.cost === 1 && CARDS_UP.iceLock.cost === 0 && !CARDS_UP.iceLock.draw, "凝冰锁：基础 1 费抽 1，升级 0 费不抽");
  { const d = selectors.upgradeDiff("iceLock"); ok(d.big && d.tags.some((t) => t.k === "cost") && d.nums.some((n) => n.k === "draw" && n.from === 1 && n.to === 0), "凝冰锁升级对照：费用 −1 是质变，同时如实写出抽牌 1 → 0", d); }

  // —— 冷热冲击的直接伤害：带来源、计入伤害统计、星障下每次至少 1；其它直接伤害（合体技 / 满溢 / 融化 / 敌人钩子）照旧没有来源 ——
  for (const rin of PIDS) {
    const fire = rin === "p1" ? "p2" : "p1";
    const cfg = battleConfig({ enc: "B1", seed: 1, chars: rin === "p1" ? { p1: "rin", p2: "gunner" } : { p1: "gunner", p2: "rin" }, rinBond: "rift" });
    const S = createBattle({ ...cfg, sim: { startPhase2: true } }).state, b = S.enemies.find((e) => e.id === S.const.eid);
    b.burn = 1; b.burnBy = { p1: 0, p2: 0, [fire]: 1 };
    const f0 = b.frost || 0;
    const [u] = giveHand(S, rin, ["coldWake"]); S.players[rin].energy = 3;
    const hp0 = b.hp, by0 = S.stats.dmgBy[rin], S0 = clone(S);
    const r = apply(S, { type: "playCard", pid: rin, uid: u, target: b.id });
    const sh = r.events.filter((e) => e.type === "damage" && e.cause === "thermalShock");
    ok(b.ward === RULES.ward.pct && sh.length === 0 && (b.burn || 0) === 1 && (b.frost || 0) === f0 + 3 && b.hp === hp0 && S.stats.dmgBy[rin] === by0,
      `未和解（凛在 ${rin}）：寒流不再浇灭灼烧，两层并存，没有冷热冲击`, { burn: b.burn, frost: b.frost, hp: b.hp });
    const r2 = apply(S0, { type: "playCard", pid: rin, uid: u, target: b.id });
    ok(checksum(S0) === checksum(S) && J(r2.events) === J(r.events) && J(load(serialize(S))) === J(S), `未和解共存（凛在 ${rin}）：重放 / 存读档一致`);
  }
}

console.log(`${fail ? "FAIL" : "PASS"} 规则核心单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
