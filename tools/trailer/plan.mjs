// 「星途」宣传片 · 战斗编排（纯 node，同一份规则核心；不碰页面）。
// 录制时页面里每条指令都用真鼠标 / 键盘打出；打什么、打给谁由这里事先算好，并按"秀点"挑种子：
//   ① 想要的出牌顺序（beats：刻印 → 引爆 → 双人卡 → 伏星 → …）尽量按顺序在同一场里出现；
//   ② 收尾一击是稀有牌（切入 + 推镜），最后一个敌人死在它手里；③ 两人都不倒、回合数少。
// 其余时候用自动通关机器人的决策（tools/autoplay/brain.mjs battleDecide：模拟机器人估值 + 合体技 + 选弃牌），只是不准它提前打掉预留的牌。
import * as core from "../../src/core/index.js";
import * as flow from "../../src/run/flow.js";
import { battleConfig } from "../../src/run/core_adapter.js";
import { battleDecide } from "../autoplay/brain.mjs";

const { apply, createBattle, selectors: sel } = core;
const clone = (x) => JSON.parse(JSON.stringify(x));
const other = (p) => (p === "p1" ? "p2" : "p1");
export const isRare = (id) => (core.CARDS[id] || {}).rarity === "rare";

/** 局（node 侧建，整份 JSON 交给页面 __run.app.startRun）。o = { seed, decks: {p1: [id|'id+']...}, hp, maxHp, relics, gold, battlesDone, fightsDone, step }。 */
export function makeRun(o) {
  const run = flow.newRun(o.seed, { p1: "lutia", p2: "gunner" }, "single");
  let u = 1000;
  for (const p of ["p1", "p2"]) {
    const P = run.P[p];
    if (o.decks && o.decks[p]) P.deck = o.decks[p].map((s) => ({ u: u++, id: s.replace(/\+$/, ""), up: s.endsWith("+") }));
    if (o.hp && o.hp[p] != null) P.hp = o.hp[p];
    if (o.maxHp && o.maxHp[p] != null) P.maxHp = o.maxHp[p];
    if (o.relics && o.relics[p]) for (const id of o.relics[p]) { const r = flow.relicItem(id); if (r) flow.addRelic(run, p, r); }
    if (o.gold != null) P.gold = o.gold;
  }
  run.uid = u;
  run.battlesDone = o.battlesDone ?? 3;   // 不是本局第一战（首战首手固定起始引爆牌）
  run.fightsDone = o.fightsDone ?? 2;
  run.firstRun = false;
  run.steps = [];
  run.step = o.step === undefined ? null : o.step;
  return run;
}
export function configOf(run) {
  const st = run.step;
  return battleConfig(run, st.enc, flow.battleSeed(run));
}

/** 一条指令会不会杀掉最后一个敌人（预演）。 */
function killsLast(S, cmd) {
  const X = clone(S);
  const r = apply(X, cmd);
  return r.ok && X.enemies.every((e) => !e.alive || e.part) && S.enemies.some((e) => e.alive && !e.part);
}
/** 这张牌所有合法的指令。 */
function cmdsFor(S, pid, inst) {
  if (!sel.canPlay(S, pid, inst.uid).ok) return [];
  const t = sel.cardTargets(S, pid, inst.uid), out = [];
  if (t.kind === "trapOwner") for (const o of t.refs) out.push({ type: "setTrap", pid, uid: inst.uid, owner: o });
  else if (t.kind === "enemy" || t.kind === "player") for (const r of t.refs) out.push({ type: "playCard", pid, uid: inst.uid, target: r });
  else out.push({ type: "playCard", pid, uid: inst.uid, target: null });
  return out;
}
/** beat 的目标偏好 → 具体指令。 */
function beatCmd(S, b) {
  const p = S.players[b.pid];
  if (!p || p.down || p.ready) return null;
  const inst = p.hand.find((h) => h.id === b.id);
  if (!inst) return null;
  let cs = cmdsFor(S, b.pid, inst);
  if (!cs.length) return null;
  if (b.owner) cs = cs.filter((c) => c.owner === b.owner);
  if (b.tgt === "marked") { const q = other(b.pid); cs.sort((a, c) => ((S.enemies.find((e) => e.id === c.target) || {}).marks?.[q] || 0) - ((S.enemies.find((e) => e.id === a.target) || {}).marks?.[q] || 0)); }
  if (b.tgt === "low") cs.sort((a, c) => ((S.enemies.find((e) => e.id === a.target) || {}).hp || 0) - ((S.enemies.find((e) => e.id === c.target) || {}).hp || 0));
  if (b.tgt === "high") cs.sort((a, c) => ((S.enemies.find((e) => e.id === c.target) || {}).hp || 0) - ((S.enemies.find((e) => e.id === a.target) || {}).hp || 0));
  if (b.kill) cs = cs.filter((c) => killsLast(S, c));
  for (const c of cs) { const X = clone(S); if (apply(X, c).ok) return c; }
  return null;
}

/**
 * 跑一场（node 侧），返回指令序列 + 每条指令的事件 + 评分。
 * plan = { beats: [{pid, id, tgt?, owner?, turn?}], finisher: [稀有牌 id…], combo: true, maxTurns, holdRare: true }
 */
export function simulate(config, plan = {}) {
  const S = createBattle(clone(config)).state;
  const beats = (plan.beats || []).map((b) => ({ ...b, done: !1 }));
  const fin = new Set(plan.finisher || []);
  const mem = { next: "p1" };
  const cmds = [], evs = [];
  const tags = []; // 每条指令的秀点
  const run = (cmd, tag) => {
    const r = apply(S, cmd);
    if (!r.ok) return !1;
    cmds.push(cmd);
    evs.push(r.events);
    tags.push(tag || "");
    return !0;
  };
  let guard = 0;
  while (S.phase === "player" && guard++ < 400 && S.turn <= (plan.maxTurns || 12)) {
    // ① 秀点：按顺序，下一个没做的 beat 能做就做（beat.turn 限定回合）
    const nb = beats.find((b) => !b.done && (!b.turn || b.turn === S.turn));
    if (nb) {
      const c = beatCmd(S, nb);
      if (c && run(c, "beat:" + nb.id)) { nb.done = !0; continue; }
    }
    // ② 收尾：只剩最后一个敌人、手里有稀有能一击带走 → 打它
    if (fin.size) {
      let done = !1;
      for (const pid of ["p1", "p2"]) {
        const p = S.players[pid];
        if (p.down || p.ready) continue;
        for (const inst of p.hand) {
          if (!fin.has(inst.id)) continue;
          for (const c of cmdsFor(S, pid, inst)) if (killsLast(S, c) && run(c, "finisher:" + inst.id)) { done = !0; break; }
          if (done) break;
        }
        if (done) break;
      }
      if (done) continue;
    }
    // ③ 其余交给机器人；预留牌（后面的 beat、收尾稀有）不让它打；会提前杀掉最后一个敌人的普通牌也不打（留给稀有收尾）
    const reserved = new Set(beats.filter((b) => !b.done).map((b) => b.pid + ":" + b.id));
    const d = battleDecide(clone(S), ["p1", "p2"], mem);
    if (!d) break;
    const c = d.cmd;
    const inst = c.uid && S.players[c.pid] ? S.players[c.pid].hand.find((h) => h.uid === c.uid) : null;
    const blocked = inst && (c.type === "playCard" || c.type === "setTrap") && (reserved.has(c.pid + ":" + inst.id) || fin.has(inst.id) || (fin.size && plan.holdKill !== !1 && killsLast(S, c)));
    if (blocked) {
      // 这名玩家改打别的（不预留、不抢收尾的），没有就结束回合
      const p = S.players[c.pid];
      let alt = null;
      for (const h of p.hand) {
        if (reserved.has(c.pid + ":" + h.id) || fin.has(h.id)) continue;
        for (const cc of cmdsFor(S, c.pid, h)) if (!(fin.size && killsLast(S, cc))) { alt = cc; break; }
        if (alt) break;
      }
      if (alt && run(alt)) continue;
      if (!p.ready && run({ type: "endTurn", pid: c.pid })) continue;
      break;
    }
    if (!run(c, d.combo ? "combo" : "")) break;
  }
  // 评分
  const flat = evs.flat();
  const lastDmg = (() => { for (let i = cmds.length - 1; i >= 0; i--) if (evs[i].some((e) => e.type === "death" || (e.type === "damage" && e.target && e.target[0] === "e"))) return i; return -1; })();
  const won = S.phase === "won" || (S.enemies.every((e) => !e.alive || e.part));
  const finIdx = tags.findIndex((t) => t.startsWith("finisher:"));
  const score = beats.filter((b) => b.done).length * 10 + (won ? 20 : -50) + (finIdx >= 0 && finIdx === cmds.length - 1 ? 25 : 0) + (flat.some((e) => e.type === "comboFire") ? 15 : 0) - S.turn * 3 - ["p1", "p2"].filter((p) => S.players[p].down).length * 30 + Math.min(S.players.p1.hp, S.players.p2.hp) / 10;
  return { cmds, evs, tags, S, won, turn: S.turn, score: +score.toFixed(1), beats: beats.map((b) => b.id + (b.done ? "✓" : "✗")), finIdx, lastDmg, hp: { p1: S.players.p1.hp, p2: S.players.p2.hp } };
}

/** 换种子找最好的一场。mk(seed) → run；返回 { seed, run, config, res }。 */
export function search(mk, plan, seeds) {
  let best = null;
  for (const s of seeds) {
    const run = mk(s);
    const config = configOf(run);
    let res;
    try {
      res = simulate(config, plan);
    } catch (e) {
      continue;
    }
    if (!best || res.score > best.res.score) best = { seed: s, run, config, res };
  }
  return best;
}

/** 一条指令的说明（日志用）。 */
export function cmdLine(S, c) {
  const nm = (pid, uid) => { const h = S && S.players[pid] && [...S.players[pid].hand, ...S.players[pid].draw, ...S.players[pid].discard].find((x) => x.uid === uid); return h ? (core.CARDS[h.id] || {}).name || h.id : uid; };
  if (c.type === "playCard") return `${c.pid} ${nm(c.pid, c.uid)}${c.target ? "→" + c.target : ""}`;
  if (c.type === "setTrap") return `${c.pid} 伏星 ${nm(c.pid, c.uid)}→${c.owner}`;
  return `${c.pid || ""} ${c.type}`;
}
