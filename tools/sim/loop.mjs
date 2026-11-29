// 闭环 v1.2 模拟（火枪少女 + 露缇亚，真卡表、真遗物、真奖励）：机器人按"预演一步"估值出牌，整幕按 v1.2 地图口径串联。
// 和 engine.mjs 的旧机器人分开：旧的只认占位卡字段（compare.sh 基线靠它逐字不变）；这里的机器人对任何牌都 clone + apply 预演，
// 读结算前后的差（敌人掉血 / 击杀 / 打断、两人"格挡后预计受伤"的变化、星痕、灼烧、转轮、抽牌、能量、力量、反击），新牌不用另写估值。
// 用法见 run.mjs 头部（--loop）。规则全部来自 src/core；本文件只放机器人、地图近似、拿牌与营地的决策。
import { createBattle, apply, selectors, battleConfig, rollCardReward, relicPoolIds, CARDS, CARDS_UP, RELICS, CHARACTERS, RULES as CORE_RULES, ENCOUNTERS as CORE_ENC, ENEMIES as CORE_EN, rollSubs } from "../../src/core/index.js";
import * as CORE_ALL from "../../src/core/index.js";
import { breakAtOf } from "../../src/core/engine.js";
/* v1.8 星露：core 有 ITEMS 就开（旧代码树里自动关）；NO_ITEMS=1 关掉做对照。机器人用法 = 同出牌一样预演估值，超过门槛才用（普通战省着、精英 / 首领放开）。 */
const ITEMS = CORE_ALL.ITEMS || null, ITEM_DROP = CORE_ALL.ITEM_DROP || null, ITEM_SLOTS = CORE_ALL.ITEM_SLOTS || 2;
const ITEMS_ON = !!ITEMS && !(typeof process !== "undefined" && process.env.NO_ITEMS === "1");
const ITEM_T = { normal: 14, elite: 7, boss: 4 };   // 用星露的估值门槛（按战斗档）
import { tryCombo } from "./engine.mjs";
import { ACTS, ACT_SUPPLIES } from "../../src/run/acts.js";
import { ECON, SUPPLIES, LEGACY_SUPPLIES } from "../../src/run/data/run_data.js";
import { ascMods, ascBattleRules } from "../../src/run/ascension.js";   // 进阶（局外成长岗 2026-11-21）：opts.asc；asc 0 / 不传时逐位不变
import {
  rngNext, alivePlayers, aliveEnemies, otherOf, partner, cardOf, moveOf, mainsDead, incoming, intentTotal, targetsOf, enemyDef, hurtEnemy, touch,
} from "../../src/core/simapi.js";

// 旧的星座近似（2026-11-21 前）：两人本回合各打出 ≥ 2 张牌时 60% 连成星座、第 2 个时合体技 22%。只在 --approx 时用（前后对比），
// 此时 core 不开星座盘（rules.noConst）。默认走 core 的真星座盘 + 机器人估值（score 里的星座项）+ tryCombo。
export const LOOP_RULES = { constellationP: 0.6, comboPct: 0.22 };
// 星座估值（机器人）：点亮一颗还能连成的星位 / 连成一个星座 / 解锁合体技（合体技本身的伤害由预演的掉血直接算进来）
const STAR_V = { light: 1.2, form: 3, suppress: 6, unlock: 10 };
if (typeof process !== "undefined" && process.env.STAR_V) Object.assign(STAR_V, JSON.parse(process.env.STAR_V));   // 诊断：改机器人的星座估值

/** 身前"被攻击时"伏星这回合能挡多少（一次攻击行动只翻一张）。 */
function trapCover(S, p) {
  const blocks = [];
  for (const t of p.traps) if (t) { const d = cardOf(S, t); if (d && d.trap && d.trap.when === "attacked") blocks.push(d.trap.block || d.trap.blockBoth || 0); }
  if (!blocks.length) return 0;
  let atk = 0;
  for (const e of aliveEnemies(S)) { const m = moveOf(e); if (m && (m.dmg || m.dmgFn) && targetsOf(S, e, m, false).includes(p)) atk++; }
  blocks.sort((a, b) => b - a);
  let n = 0;
  for (let i = 0; i < Math.min(atk, blocks.length); i++) n += blocks[i];
  return n;
}
const need = (S, u) => (u.down ? 0 : Math.max(0, incoming(S, u) - u.block - (u.armor || 0) - trapCover(S, u)));
const atkOn = (S, u) => { let n = 0; for (const e of aliveEnemies(S)) { const m = moveOf(e); if (m && (m.dmg || m.dmgFn) && targetsOf(S, e, m, false).includes(u)) n++; } return n; };
const hpLeftAll = (S) => aliveEnemies(S).reduce((s, e) => {
  const d = enemyDef(e);
  if (!(d.phase2 && e.phase === 1)) return s + e.hp;
  const coef = d.part ? 1 : (e.hpCoef || CORE_ALL.hpCoefOf(S.rules, S.act || 1, S.tier, e.key));
  return s + e.hp + Math.round(d.phase2.hp * (d.part ? 1 : S.rules.hpMult * coef));
}, 0);

// 预演只复制战斗的可变部分。规则、遗物清单和自定义牌表在一场内只读。
function cloneValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneValue);
  const copy = {};
  for (const key of Object.keys(value)) copy[key] = cloneValue(value[key]);
  return copy;
}
function cloneForBot(state) {
  const copy = {};
  for (const key of Object.keys(state)) {
    copy[key] = key === 'rules' || key === 'cardDefs' || key === 'relics' ? state[key] : cloneValue(state[key]);
  }
  return copy;
}

/** 搭档手里能打出的引爆牌的每层加成（刻印估值用）。 */
function partnerDetPer(S, q) {
  if (!q || q.down) return 0;
  let best = 0;
  for (const c of q.hand) { const d = cardOf(S, c); if (!d) continue; const per = (d.det || 0) + (d.detBurn ? d.detBurn * 1.3 : 0) + (d.detAoe ? d.detAoe * 1.5 : 0); if (per > best && (d.x || d.cost <= q.energy)) best = per; }
  return best;
}

/** 预演一条指令，返回估值（越大越好）。 */
function score(S, X, cmd, prof, paid) {
  const bw = prof.bw;
  const p0 = S.players[cmd.pid], p1 = X.players[cmd.pid];
  const q0 = otherOf(S, p0);
  let v = 0;
  const detPer = partnerDetPer(S, partner(S, p0));
  const markVal = detPer ? Math.min(4, detPer) * 0.9 : 1.6;
  for (const e0 of S.enemies) {
    if (!e0.alive) continue;
    const e1 = X.enemies.find((x) => x.id === e0.id);
    let lost = e0.hp - Math.max(0, e1.hp);
    if (e1.phase > e0.phase) lost = e0.hp + (e1.maxHp - e1.hp);
    v += lost;
    if (!e1.alive) v += enemyDef(e0).botKill != null ? enemyDef(e0).botKill : e0.part ? 3 : 4 + (e0.key === "rock" ? 6 : 0);   // botKill：敌人表里给机器人的击杀价值（孢囊 = 每回合 3 血 + ✦ −4）
    if (e0.block > e1.block) v += 0.3 * (e0.block - e1.block);
    const m0 = moveOf(e0), bk0 = m0 ? breakAtOf(S, e0, m0) : 0;   // v1.8 统一打断：伤害阈值 → 失衡
    if (bk0 && e1.dazed && !e0.dazed) v += bw * intentTotal(S, e0);
    else if (m0 && m0.breakAt && e1.intentId !== e0.intentId) v += bw * intentTotal(S, e0);
    if (bk0 && e1.alive && !e1.dazed) v += 0.4 * bw * intentTotal(S, e0) * Math.min(1, ((e1.chargeDmg || 0) - (e0.chargeDmg || 0)) / bk0);
    if ((e0.ward || 0) > (e1.ward || 0) && e1.alive) v += 0.6 * ((e0.ward || 0) - (e1.ward || 0));   // 削星障
    if (e1.shieldBroken && !e0.shieldBroken) v += bw * intentTotal(S, e0) / 2;
    if (!e1.alive) continue;
    const dm = (e1.marks[p0.id] || 0) - (e0.marks[p0.id] || 0);
    if (dm > 0) v += dm * markVal;
    const db = (e1.burn || 0) - (e0.burn || 0);
    v += db > 0 ? db * 1.3 : db * 0.6;
    const df = (e1.frost || 0) - (e0.frost || 0);
    if (df !== 0) v += df > 0 ? df * 1.1 : df * 0.5;
    if (e1.frozen && !e0.frozen) v += bw * intentTotal(S, e0) * 0.9 + 4;
    if (e1.vuln > e0.vuln) v += (e0.vuln === 0 ? 0.5 * Math.min(e1.hp, 15) : 0) + 1.5 * (e1.vuln - e0.vuln - (e0.vuln === 0 ? 1 : 0));
  }
  for (const u0 of [p0, q0]) {
    const u1 = X.players[u0.id];
    if (u0.down) continue;
    v += bw * (need(S, u0) - need(X, u1));
    if (u1.block > u0.block) v += 0.05 * (u1.block - u0.block);
    const drawn = u1.hand.length - u0.hand.length + (u0 === p0 && cmd.type !== "endTurn" && cmd.type !== "useItem" ? 1 : 0);
    if (u1.hp > u0.hp) v += (u1.hp - u0.hp) * (u0.hp < u0.maxHp * 0.5 ? 1.0 : 0.3);   // v1.8 星露回复
    if (drawn > 0) v += 2.5 * drawn;
    const de = u1.energy - u0.energy + (u0 === p0 ? paid : 0);
    if (de > 0) v += 4 * de;
    if (u1.str > u0.str) v += (u1.str - u0.str) * 1.5 * Math.min(8, Math.max(1, Math.ceil(hpLeftAll(X) / 25)));
    if ((u1.thorns || 0) > (u0.thorns || 0)) v += ((u1.thorns || 0) - (u0.thorns || 0)) * atkOn(X, u1) * 0.9;
    v += ((u1.ammo || 0) - (u0.ammo || 0)) * 2.2;
    v += ((u1.edge || 0) - (u0.edge || 0)) * 2.6;
    if ((u1.armor || 0) > (u0.armor || 0)) v += ((u1.armor || 0) - (u0.armor || 0)) * 0.6;
    if ((u1.detBoost || 0) > (u0.detBoost || 0)) v += ((u1.detBoost || 0) - (u0.detBoost || 0)) * 1.5;
    if (u1.powers.length > u0.powers.length) v += 8 * Math.min(1, hpLeftAll(X) / 90);
    // 非"被攻击时"伏星（出手后 / 回合开始时 / 敌方回合开始时）：按小定值；v2 菲尔的进攻向伏星按效果折算（出手后 × 0.9 = 保留期内身前角色会出手的概率）
    for (let i = 0; i < u1.traps.length; i++) if (u1.traps[i] && !u0.traps[i]) {
      const d = cardOf(X, u1.traps[i]), T = d.trap;
      if (T.dawn) { const D = T.dawn; v += 0.8 * (2.5 * ((D.draw || 0) + 2 * (D.drawBoth || 0)) + 4 * (D.energy || 0) + 0.5 * ((D.block || 0) + 2 * (D.blockBoth || 0)) + 1.0 * (D.thorns || 0) * Math.max(1, atkOn(X, u1)) + 2.2 * (D.load || 0) + 1.5 * ((D.ammoCapUp || 0) + (D.burnCapUp || 0) + (D.markCapUp || 0)) + 1.5 * (D.detBoost || 0) + 3 * (D.keepBlock || 0)); }   // v1.9 伏星开局兑现
      if (T.when === "never") continue;
      if (T.when !== "attacked" && (T.shot || T.shotBurn || T.snipe)) v += ((T.shot || 0) + (T.snipe || 0) + (T.shotBurn || 0) * 1.3 + (T.load || 0) * 2.2) * (T.when === "holderAttack" ? 0.9 : 1);
      else if (T.when !== "attacked") v += 5;
      // v1.4.1：进攻向"被攻击时"伏星（警戒射击、焰幕、火线换弹、星棘）的价值不在格挡里：按"这回合会不会被打"折算伤害 / 灼烧 / 装填 / 刻印
      else if (T.dmg || T.burn || T.load || T.mark) v += ((T.dmg || 0) + (T.burn || 0) * 1.3 + (T.load || 0) * 2.2 + (T.mark || 0) * markVal) * (atkOn(X, u1) > 0 ? 1 : 0.35);
    }
  }
  // 首领星座盘：点亮能连成的星位、连成星座、解锁合体技（压制只在当前意图不是被压的那招时另加：是的话 need 已经变小）
  const c0 = S.const, c1 = X.const;
  if (c0 && c1) {
    const df = c1.formed - c0.formed;
    if (df > 0) {
      v += df * STAR_V.form;
      const b0 = S.enemies.find((e) => e.id === c0.eid), b1 = X.enemies.find((e) => e.id === c0.eid);
      if (b0 && b1 && (b1.suppressed || 0) > (b0.suppressed || 0) && !(moveOf(b0) && moveOf(b0).halveIfSuppressed)) v += STAR_V.suppress * ((b1.suppressed || 0) - (b0.suppressed || 0));
    }
    const lit = (c) => c.lit.filter(Boolean).length;
    if (!df && lit(c1) > lit(c0)) v += STAR_V.light * (lit(c1) - lit(c0));
    if (!c0.unlocked && c1.unlocked) v += STAR_V.unlock;
  }
  if (p1.tc && p1.tc.pdb) v += 2;
  if ((p1.tc && p1.tc.replay || 0) > (p0.tc && p0.tc.replay || 0)) v += 6;   // 回溯星光：按"下一张攻击再来一次"的小定值
  return v;
}

/** 选弃牌（星径跃迁）：先弃这回合打不出的（费用 > 剩余能量），再弃起始的打击 / 防御，最后弃品级最低的。 */
function pickDiscardUid(S, p) {
  let best = null, bs = Infinity;
  for (const inst of p.hand) {
    const c = cardOf(S, inst);
    const s = (!c.x && c.cost > p.energy ? 0 : 10) + (c.starter && (inst.id === "strike" || inst.id === "defend") ? 1 : 5) + ({ common: 0, uncommon: 1, rare: 2 })[c.rarity || "common"];
    if (s < bs) { bs = s; best = inst.uid; }
  }
  return best;
}

/** v1.8 这名玩家现在最值得用的一瓶星露（null = 不用）：每瓶每个合法目标预演一次，估值 ≥ 门槛（按战斗档）才用。 */
function bestItem(S, prof, p) {
  if (!ITEMS_ON || !p.items || p.down) return null;
  let best = null;
  const T = ITEM_T[S.tier] != null ? ITEM_T[S.tier] : ITEM_T.normal;
  p.items.forEach((id, slot) => {
    if (!id) return;
    for (const t of selectors.itemTargets(S, p.id, slot)) {
      if (!t.ok) continue;
      const cmd = { type: "useItem", pid: p.id, slot, target: t.ref };
      const X = cloneForBot(S);
      if (!apply(X, cmd).ok) continue;
      const v = score(S, X, cmd, prof, 0);
      if (v >= T && (!best || v > best.v)) best = { cmd, v };
    }
  });
  return best;
}

/** 一名玩家这一步的最佳行动（null = 不出了）。同 id、同升级、同目标的牌只预演一次。 */
function bestAction(S, prof, p) {
  let best = null;
  const seen = new Set();
  for (const inst of p.hand) {
    if (!selectors.canPlay(S, p.id, inst.uid).ok) continue;
    const c = cardOf(S, inst);
    const t = selectors.cardTargets(S, p.id, inst.uid);
    const cmds = [];
    if (t.kind === "trapOwner") for (const o of t.refs) cmds.push({ type: "setTrap", pid: p.id, uid: inst.uid, owner: o });
    else if (t.kind === "enemy" || t.kind === "player") for (const ref of t.refs) cmds.push({ type: "playCard", pid: p.id, uid: inst.uid, target: ref });
    else cmds.push({ type: "playCard", pid: p.id, uid: inst.uid, target: null });
    for (const cmd of cmds) {
      const key = inst.id + "|" + (inst.up || 0) + "|" + (cmd.target || cmd.owner || "");
      if (seen.has(key)) continue;
      seen.add(key);
      const paid = c.x ? p.energy : c.cost;
      if (c.x && paid < 2) continue;
      const X = cloneForBot(S);
      const r = apply(X, cmd);
      if (!r.ok) continue;
      const v = score(S, X, cmd, prof, paid);
      const sc = v / Math.max(paid, 0.5);
      if (!best || sc > best.sc) best = { cmd, v, sc };
    }
  }
  return best && best.v >= 0.5 ? best : null;
}

/** 诊断钩子（v1.4）：每条成功指令的事件流交给 fn(events, S)；不改随机流、不改结果（work/core_v14/tune.mjs 统计"配合时刻"用）。 */
let EV_HOOK = null, HOOK_S = null;
export function setEventHook(fn) { EV_HOOK = fn; }
const must = (r, what) => { if (!r.ok) throw new Error(`模拟指令被拒：${what} → ${r.reason}`); if (EV_HOOK && !PREVIEWING) EV_HOOK(r.events, HOOK_S); return r; };
/* v1.8 合体技择时（COMBO_BOT=smart，缺省）：合体技解锁、还能攒的回合开始，把"现在放"和"攒一回合、下回合放"各预演两轮（同一个机器人打完两个己方回合 + 敌方回合），
 * 比首领掉血 − 1.2 × 两人掉血 − 40 × 倒下，取好的那个。预演在状态副本上进行（战斗随机流在状态里，一起复制，不动真流），不触发诊断钩子。
 * COMBO_BOT=eager：一解锁就放（v1.7 及以前的机器人）。 */
const COMBO_BOT = (typeof process !== "undefined" && process.env.COMBO_BOT) || "smart";
let PREVIEWING = false;
function comboScore(S0, S) {
  const b0 = S0.enemies.reduce((a, e) => a + Math.max(0, e.hp), 0), b1 = S.enemies.reduce((a, e) => a + Math.max(0, e.hp), 0);
  const h0 = S0.players.p1.hp + S0.players.p2.hp, h1 = Math.max(0, S.players.p1.hp) + Math.max(0, S.players.p2.hp);
  const dn = (S.players.p1.down ? 1 : 0) + (S.players.p2.down ? 1 : 0) - (S0.players.p1.down ? 1 : 0) - (S0.players.p2.down ? 1 : 0);
  return (b0 - b1) + (S.phase === "won" ? 1000 : 0) - (S.phase === "lost" ? 1000 : 0) - 1.2 * (h0 - h1) - 40 * dn;
}
function comboDecide(S, prof) {
  const st = S.const;
  if (!st || !st.unlocked || st.used) return false;
  const w = S.rules.ward;
  if (!w || !st.tally || (st.hold || 0) >= w.hold) return true;   // 再不放就散了
  const v = selectors.comboView(S, "p1"), boss = S.enemies.find((e) => e.id === st.eid);
  if (v && boss && v.dmg != null && v.dmg >= boss.hp) return true;   // 能斩杀
  const run = (first, second) => { const X = cloneForBot(S); const was = PREVIEWING; PREVIEWING = true;
    try { botTurn(X, prof, { combo: first }); if (X.phase === "player") botTurn(X, prof, { combo: second }); } finally { PREVIEWING = was; }
    return comboScore(S, X); };
  return run("now", "never") >= run("never", "now");
}

function botTurn(S, prof, ctl) {
  const cm = ctl ? ctl.combo : (COMBO_BOT === "smart" ? (comboDecide(S, prof) ? "now" : "never") : "now");   // now / never（smart 每回合开始定一次）
  const ps = [S.players.p1, S.players.p2];
  const down = ps.find((p) => p.down), up = ps.find((p) => !p.down);
  if (down && up) {
    must(apply(S, { type: "soulAid", pid: down.id, kind: "guard", target: null }), "星魂之助");
    if (!S.flags.revived && up.energy >= S.rules.reviveCost) must(apply(S, { type: "revive", pid: up.id }), "唤醒");
  }
  let any = true, guard = 0;
  while (any && !mainsDead(S) && S.phase === "player" && guard++ < 60) {
    any = false;
    if (!APPROX && !NO_COMBO && cm === "now" && tryCombo(S, must)) any = true;   // 合体技：解锁且两人都付得起就放（每场 1 次）；smart 在回合开始已经决定放不放
    for (const p of alivePlayers(S)) {
      if (mainsDead(S) || S.phase !== "player") break;
      while (p.pickDiscard > 0) must(apply(S, { type: "discard", pid: p.id, uid: pickDiscardUid(S, p) }), "选弃牌");
      const it = bestItem(S, prof, p);   // v1.8 星露
      if (it) { must(apply(S, it.cmd), JSON.stringify(it.cmd)); any = true; continue; }
      const b = bestAction(S, prof, p);
      if (b) { must(apply(S, b.cmd), JSON.stringify(b.cmd)); any = true; }
    }
  }
  if (S.phase !== "player") return;
  if (APPROX) for (const e of aliveEnemies(S)) {   // 旧近似（--approx 对照）
    if (!enemyDef(e).constellation || e.phase !== 2 || e.transition) continue;
    if (ps.every((p) => !p.down && p.played >= 2) && rngNext(S.rng) < LOOP_RULES.constellationP) {
      e.suppressed = 1; e.stars = (e.stars || 0) + 1; S.stats.constellations++;
      if (e.stars >= 2 && !e.comboUsed) { e.comboUsed = true; S.stats.combo = 1; hurtEnemy(S, e, Math.floor(e.maxHp * LOOP_RULES.comboPct)); }
    }
  } else if (!NO_COMBO && cm === "now") tryCombo(S, must);
  touch(S);
  if (S.phase !== "player") return;
  for (const p of ps) { while (p.pickDiscard > 0) must(apply(S, { type: "discard", pid: p.id, uid: pickDiscardUid(S, p) }), "选弃牌"); }
  for (const p of ps) if (!p.ready) must(apply(S, { type: "endTurn", pid: p.id }), "结束回合");
}

/**
 * 一场（真卡表）。opts：{ rng: {s}, prof: {bw, noCoop}, chars, decks?, hp?, relics?, firstBattle?, rules? }
 * 返回与 engine.fight 同形的结果（A = p1、B = p2）。
 */
let APPROX = false;
const NO_COMBO = typeof process !== "undefined" && process.env.NO_COMBO === "1";   // 诊断：机器人从不按合体技
const NO_CST = typeof process !== "undefined" && process.env.NO_CST === "1";
// v1.8 起"不配合"组 = 各玩各的（rules.indie：两人照常刻印 / 引爆，但谁都不引爆搭档的星痕，只能独奏；对敌人的负面照常互相受益）。
// SIM_NOCOOP_OLD=1 换回 v1.7 及以前的"完全不配合"（rules.noCoop：两人不刻印、不引爆）做对照。
const SIM_INDIE = !(typeof process !== "undefined" && process.env.SIM_NOCOOP_OLD === "1");
/** --approx：用旧的星座近似（core 不开星座盘），给"模拟前后对比"用。 */
export function setApprox(on) { APPROX = !!on; }
export function fightLoop(encId, opts) {
  const cfg = battleConfig({ enc: encId, seed: 0, chars: opts.chars, decks: opts.decks, hp: opts.hp, relics: opts.relics, firstBattle: opts.firstBattle, subs: opts.subs, echo: opts.echo, noCst: NO_CST || opts.noCst });   // NO_CST=1：不带星座加护（v1.7 对照组）   // subs：敌人亚种（runActLoop 用 rollSubs 掷）；echo：终幕·织机守卫的回响（没给就不写）
  if (opts.maxHp) cfg.maxHp = { ...opts.maxHp };
  for (const group of ['p1', 'p2', 'shared']) {
    cfg.relics[group] = cfg.relics[group].filter(id => !RELICS[id]?.once);
  }
  cfg.rng = opts.rng;
  cfg.rules = { ...cfg.rules, ...(opts.prof.noCoop && SIM_INDIE ? { indie: true } : { noCoop: !!opts.prof.noCoop }), maxTurns: 40, ...(APPROX ? { noConst: true } : {}), ...(opts.rules || {}) };
  if (ITEMS_ON && opts.items) cfg.items = { p1: opts.items.p1.slice(), p2: opts.items.p2.slice() };   // v1.8 星露
  const { state: S } = createBattle(cfg);
  if (cfg.items && !Array.isArray(S.players.p1.items)) throw new Error("模拟：开战配置带了星露，战斗状态里却没有瓶位");   // v1.8：口径和游戏一致的断言
  HOOK_S = S;
  if (EV_HOOK) EV_HOOK([{ type: "fightStart", enc: encId }], S);
  while (S.phase === "player") botTurn(S, opts.prof);
  const st = S.stats, p1 = S.players.p1, p2 = S.players.p2;
  return {
    result: S.phase === "won" ? "win" : S.phase === "lost" ? "wipe" : "timeout",
    rounds: S.turn, downs: st.downs, peak: st.peak, capBreaches: st.capBreaches, redirects: st.redirects || 0,
    constellations: st.constellations, combo: st.combo || 0,
    dmgBy: { A: st.dmgBy.p1 + st.burnDmg.p1, B: st.dmgBy.p2 + st.burnDmg.p2 }, loss: { A: st.loss.p1, B: st.loss.p2 },
    hpEnd: { A: Math.max(p1.hp, 0), B: Math.max(p2.hp, 0) }, downEnd: { A: p1.down, B: p2.down },
    items: p1.items ? { p1: p1.items.slice(), p2: p2.items.slice() } : null,
  };
}

/* ======================================================================
 * 整幕（v1.2 地图口径，design/局内流程_v1.md §1.2 / §1.5）
 * ====================================================================== */
const ENC_BY_POOL = (pool) => Object.values(CORE_ENC).filter((e) => e.pool === pool).map((e) => e.id);
const pickFrom = (rng, a) => a[Math.floor(rngNext(rng) * a.length)];

/** 一条随机路线：普通战 4 或 5 场（均值 4.5）、精英 0 / 1 / 2（25 / 50 / 25%，均值 1.0）；第 1 场固定 E1、前 3 场简单池；
 *  精英只在第 3 场普通战之后；中途营地 0 / 1 个（50%）；商店 70%（删 1 打击、买 1 张）；门前营地固定（回 30% 或锻星）。 */
const elitesOf = (x, M) => { if (!M || !M.simElites) return x < 0.25 ? 0 : x < 0.75 ? 1 : 2; const w = M.simElites, t = w.reduce((a, b) => a + b, 0); let s = x * t; for (let i = 0; i < w.length; i++) { s -= w[i]; if (s < 0) return i; } return w.length - 1; };   // 进阶 1：真生成器实测的精英数分布
function makeRoute(rng, noRelic, M) {
  const normals = rngNext(rng) < 0.5 ? 4 : 5;
  const x = rngNext(rng), elites = elitesOf(x, M);
  const ec = 3;   // 第一幕前 3 场简单池（进阶 6 只从第二幕起少 1 场）
  const late = [];
  for (let i = ec; i < normals; i++) late.push("H");
  for (let i = 0; i < elites; i++) late.push("L");
  if (rngNext(rng) < 0.5) late.push("rest");
  for (let i = late.length - 1; i > 0; i--) { const j = Math.floor(rngNext(rng) * (i + 1)); const t = late[i]; late[i] = late[j]; late[j] = t; }
  const route = ["E1", "E", "E"].slice(0, ec);
  if (!noRelic) route.push("chest");   // 第 6 列宝箱（每条路线必经；v1.3 起模拟遗物）
  if (rngNext(rng) < 0.7) route.push("shop");
  route.push(...late, "gate", "B");
  return route;
}

/* ---------- 遗物（v1.3：第一幕遗物全部在战斗里生效，整幕模拟跟着拿）---------- */
const RORD = ["common", "uncommon", "rare"];
/** 星匣：3 件个人遗物（品级 w），两人各取一件（先挑的人轮换），15% 另附一件共鸣遗物（两人都得）。局内流程 §2.3。 */
function relicBox(rng, chars, relics, w, firstPick, lock, act, grantRelic) {
  const owned = new Set([...relics.p1, ...relics.p2, ...relics.shared]);
  const all = relicPoolIds([chars.p1, chars.p2], { act: act || 1 }).filter((id) => !owned.has(id) && !(lock && lock.has(id)));   // act：fromAct 更晚的遗物不进池（第三幕起的遗物）   // lock：局外未解锁的遗物（opts.lock.relics）
  const personal = all.filter((id) => !RELICS[id].shared), shared = all.filter((id) => RELICS[id].shared);
  const roll = (pool, taken) => {
    const x = rngNext(rng) * (w[0] + w[1] + w[2]);
    const ri = x < w[0] ? 0 : x < w[0] + w[1] ? 1 : 2;
    for (const order of [[ri, ri - 1, ri - 2], [ri + 1, ri + 2]]) for (const r of order) {
      if (r < 0 || r > 2) continue;
      const c = pool.filter((id) => RELICS[id].rarity === RORD[r] && !taken.includes(id));
      if (c.length) return c[Math.floor(rngNext(rng) * c.length)];
    }
    return null;
  };
  const box = [];
  for (let i = 0; i < 3; i++) { const id = roll(personal, box); if (id) box.push(id); }
  // 机器人：品级高的先拿，同品级随机（角色专属遗物优先给本人）
  const order = firstPick === "p1" ? ["p1", "p2"] : ["p2", "p1"];
  for (const pid of order) {
    let best = null, bs = -1;
    for (const id of box) { const r = RELICS[id]; const s = RORD.indexOf(r.rarity) * 2 + (r.char === chars[pid] ? 3 : r.char ? -5 : 0) + rngNext(rng); if (s > bs) { bs = s; best = id; } }
    if (best) { grantRelic(pid, best); box.splice(box.indexOf(best), 1); }   // v1.7 一次性补给：拿到即结算
  }
  if (rngNext(rng) < 0.15) { const id = roll(shared, []); if (id) grantRelic(firstPick, id); }
}
/** 开局物资（首局：每人从自己的 2 件里挑 1 件）：遗物优先，其次删 1 张打击；一次性物资在本局立即结算。 */
const SUPPLY = ["shieldCore", "energyJar", "beacon", "log", "crate", "armor"];
function openingSupply(rng, st, extra) {
  const SUP = extra && extra.length ? SUPPLY.concat(extra) : SUPPLY;   // extra：局外解锁的开局物资（opts.lock.supplies，只在对照里用）
  for (const pid of ["p1", "p2"]) {
    const a = Math.floor(rngNext(rng) * SUP.length);
    let b = Math.floor(rngNext(rng) * (SUP.length - 1)); if (b >= a) b++;
    const two = [SUP[a], SUP[b]];
    const owned = new Set([...st.relics.p1, ...st.relics.p2, ...st.relics.shared]);
    const available = two.filter(k => !owned.has(k));
    const pick = available.find(k => RELICS[k]) || available.find(k => k === "log") || available[0];
    if (RELICS[pick]) st.grantRelic(pid, pick);
    else if (pick === "log") {
      const i = st.decks[pid].indexOf("strike");
      if (i >= 0) st.decks[pid].splice(i, 1);
    } else if (pick === "crate") {
      st.gold[pid] += SUPPLIES.concat(LEGACY_SUPPLIES).find(s => s.key === pick).n;
    } else if (pick === "armor") {
      const gain = SUPPLIES.concat(LEGACY_SUPPLIES).find(s => s.key === pick).n;
      st.maxHp[pid] += gain;
      st.hp[pid] += gain;
    }
  }
}

/** 机器人拿牌：品级 + 联动 + 是否核心件（偏置给的）+ 少量随机；不跳过。
 *  诊断钩子 setPickHook(fn)（构筑成长诊断 v1，卡牌与数值岗 2026-11-21）：fn(rng, offer, ctx{pid, char, deck, act, kind}) 返回选中的那一项；不设时逐位不变。 */
let PICK_HOOK = null;
export function setPickHook(fn) { PICK_HOOK = fn; }
function pickReward(rng, offer, ctx) {
  if (PICK_HOOK && ctx) return PICK_HOOK(rng, offer, ctx);
  let best = null, bs = -1;
  for (const o of offer) {
    const c = CARDS[o.id];
    const s = ({ common: 1, uncommon: 2, rare: 3 })[c.rarity] + (c.linked ? 0.5 : 0) + (o.biased ? 0.5 : 0) + (c.type === "attack" ? 0.3 : 0) + rngNext(rng) * 0.8;
    if (s > bs) { bs = s; best = o; }
  }
  return best;
}
/** 锻星：升级第一张没升级的非起始牌，否则升级一张打击。诊断钩子 setUpgradeHook(fn)：fn(deck, ctx{pid, char, act}) 返回要升级的下标（-1 = 按缺省）；不设时逐位不变。 */
let UPG_HOOK = null;
const NO_UPG = process.env.NO_UPG === "1";
/** v1.9 机器人"跳过换升级"：这次的卡不是稀有、也不是自己流派的核心件（偏置给的），且牌组里有值得升的（有质变的非起始牌）→ 跳过换升级。 */
const skipForUp = (o, deck) => { const c = CARDS[o.id]; if (c.rarity === "rare" || o.biased) return false; return deck.some((it) => typeof it === "string" && upScore(it) >= 11); };   // v1.9 对照组：完全不升级（锻星 / 已升级奖励 / 随机升级都关），量"升级关键牌 vs 不升级"的差
/** v1.9 机器人锻星优先级：有质变的非起始牌（品级高的先）> 起始牌里有质变的 > 打击 / 防御。 */
const upScore = (id) => { const a = CARDS[id], b = CARDS_UP[id]; if (!a || !a.up || !b) return -99; const big = b.cost < a.cost || (b.hits || 1) > (a.hits || 1) || (b.target === "allEnemies" && a.target !== "allEnemies") || (b.trap && b.trap.both) || b.onDet && !a.onDet || b.keepHalf || (b.thorns && !a.thorns); return (big ? 10 : 0) + ({ common: 1, uncommon: 2, rare: 3 })[a.rarity] + (a.starter ? -4 : 0) + (id === "strike" || id === "defend" ? -8 : 0); };
export function setUpgradeHook(fn) { UPG_HOOK = fn; }
function upgradeOne(deck, ctx) {
  if (UPG_HOOK && ctx) { const k = UPG_HOOK(deck, ctx); if (k >= 0) { deck[k] = { id: deck[k], up: 1 }; return; } }
  if (NO_UPG) return;
  let i = -1, bs = -50;
  deck.forEach((it, k) => { if (typeof it !== "string") return; const v = upScore(it); if (v > bs) { bs = v; i = k; } });
  if (i >= 0) deck[i] = { id: deck[i], up: 1 };
}

/* ---------- 模拟链（卡牌与数值主笔 2026-11-21，数值框架 §8.7 第 1 步）----------
 * 第 N 幕（N ≥ 2）从上一幕的幕末快照开局：过幕回满 → 上一幕首领奖励（稀有卡三选一、首领遗物 4 选、首领金币）→ 着陆物资 → 本幕路线。
 * 每幕的规则数据只读 src/run/acts.js（ACTS[N]：遭遇池、前几场简单池、第一个精英禁抽、星匣品级、已升级奖励概率）与
 * src/run/data/run_data.js（ECON：金币、价格），不在模拟里另写一份。第一幕（无快照）的随机消耗与改造前逐位一致。 */
const goldMid = (k) => { const g = ECON.gold[k]; return Math.round((g[0] + g[1]) / 2); };   // 金币按区间中点记账（不耗随机数）
const SUPPLY_PREF = ["relic", "upRand", "strike", "maxhp", "gold"];                          // 机器人着陆物资偏好
const supplyDefOf = (k) => ACT_SUPPLIES.find((s) => s.key === k) || (RELICS[k] ? { key: k, kind: "relic" } : null);

/** 第 N 幕路线：前 easyCount 场简单池（firstEnc 有值时第 1 场固定），普通战总数 4 或 5、精英 0 / 1 / 2（25 / 50 / 25%）、
 *  中途营地 50%、商店 70%、第 6 列宝箱、门前营地、首领——与第一幕同一口径（第二幕_v1 §2.1：随机路线 普通 4.3 + 精英 1.0）。
 *  没有困难池的幕（终幕）：精英 1 + 营地 + 商店 + 门前营地 + 首领（数值框架 §8.6"只有 1 精英 + 首领，两次营地 + 商店"）。 */
function makeRouteN(rng, A, noRelic, M) {
  // 终幕（acts.js line：单线 营地 → 商店 → 守关首领 → 门前营地 → 经纬）：不耗随机数；回响事件不模拟（同前三幕：？事件都不进模拟，真人局略强）
  if (A.line) return A.line.map((t, i) => (t === "C" ? (i === A.line.length - 1 ? "gate" : "rest") : t === "S" ? "shop" : t === "G" ? "G" : t)).concat(["B"]);
  if (!A.pools.hard || !A.pools.hard.length) return ["L", "rest", "shop", "gate", "B"];
  const normals = rngNext(rng) < 0.5 ? 4 : 5;
  const x = rngNext(rng), elites = elitesOf(x, M);
  const ec = M && M.easyMinus ? Math.max(1, (A.easyCount || 0) - M.easyMinus) : A.easyCount || 0;
  const late = [];
  for (let i = ec; i < normals; i++) late.push("H");
  for (let i = 0; i < elites; i++) late.push("L");
  if (rngNext(rng) < 0.5) late.push("rest");
  for (let i = late.length - 1; i > 0; i--) { const j = Math.floor(rngNext(rng) * (i + 1)); const t = late[i]; late[i] = late[j]; late[j] = t; }
  const route = [];
  for (let i = 0; i < ec; i++) route.push(i === 0 && A.firstEnc ? A.firstEnc : "E");
  if (!noRelic) route.push("chest");
  if (rngNext(rng) < 0.7) route.push("shop");
  route.push(...late, "gate", "B");
  return route;
}

/** 洗牌取前 n 个（不放回）。 */
function shuffleTake(rng, arr, n) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rngNext(rng) * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a.slice(0, n);
}

/** 过幕：上一幕首领奖励 + 本幕着陆物资（局内流程 §4.1、flow.bossDone / nextAct / landingSteps 的口径）。st 原地修改。 */
function actTransition(rng, st, chars, A, prevAct, firstPick) {
  const P = ACTS[prevAct] || {};
  for (const pid of ["p1", "p2"]) st.gold[pid] += goldMid("boss");
  // 首领卡牌奖励：稀有三选一（上一幕的品级曲线 / 已升级概率）
  for (const pid of ["p1", "p2"]) {
    const r = rollCardReward({ char: chars[pid], deck: st.decks[pid], battleNo: st.battleNo, eliteCleared: true, kind: "boss", rarePity: st.pity[pid], act: prevAct }, rng, st.rwOpts);
    st.pity[pid] = r.rarePity;
    const pick = pickReward(rng, r.cards, { pid, char: chars[pid], deck: st.decks[pid], act: prevAct, kind: "boss" });
    if (pick) st.decks[pid].push(P.upReward && rngNext(rng) < P.upReward && CARDS[pick.id].up ? { id: pick.id, up: 1 } : pick.id);
  }
  // 首领遗物：累积池抽 4 件（排除两人已有），按星匣规则各取 1 件（同名不能各拿）
  const owned = new Set([...st.relics.p1, ...st.relics.p2, ...st.relics.shared]);
  const four = shuffleTake(rng, relicPoolIds([chars.p1, chars.p2], { boss: true, act: prevAct }).filter((id) => !owned.has(id)), 4);
  for (const pid of firstPick === "p1" ? ["p1", "p2"] : ["p2", "p1"]) {
    if (!four.length) break;
    const i = Math.floor(rngNext(rng) * four.length);
    st.grantRelic(pid, four[i]); four.splice(i, 1);
  }
  for (const pid of ["p1", "p2"]) {
    const factor = st.relics[pid].reduce((m, id) => m * (RELICS[id]?.wormholeHeal || 1), st.wormPct ?? 1);
    st.hp[pid] += Math.floor((st.maxHp[pid] - st.hp[pid]) * factor);
  }
  // 着陆物资：本幕物资池去掉已有遗物，抽 4 件，两人各拿 1 件（机器人偏好：遗物 > 随机升级 > 删打击 > 最大生命 > 金币）
  const L = A.landing;
  if (L) {
    const own2 = new Set([...st.relics.p1, ...st.relics.p2, ...st.relics.shared]);
    const items = shuffleTake(rng, L.supplies.filter((k) => { const d = supplyDefOf(k); return d && !(d.kind === "relic" && own2.has(k)); }), 4);
    for (const pid of firstPick === "p1" ? ["p2", "p1"] : ["p1", "p2"]) {
      let best = -1, bs = 99;
      items.forEach((k, i) => { const s = SUPPLY_PREF.indexOf(supplyDefOf(k).kind); if (s >= 0 && s < bs) { bs = s; best = i; } });
      if (best < 0) continue;
      const k = items.splice(best, 1)[0], d = supplyDefOf(k);
      if (d.kind === "relic") st.grantRelic(pid, k);
      else if (d.kind === "gold") st.gold[pid] += d.n;
      else if (d.kind === "maxhp") { st.maxHp[pid] += d.n; st.hp[pid] += d.n; }
      else if (d.kind === "strike") { const i = st.decks[pid].indexOf("strike"); if (i >= 0) st.decks[pid].splice(i, 1); }
      else if (d.kind === "upRand") {
        for (let n = 0; n < d.n; n++) {
          const cand = st.decks[pid].map((it, i) => [it, i]).filter(([it]) => typeof it === "string" && CARDS[it].up);
          if (!cand.length) break;
          const [it, i] = cand[Math.floor(rngNext(rng) * cand.length)];
          st.decks[pid][i] = { id: it, up: 1 };
        }
      }
    }
  }
}

/**
 * 整幕一局。返回 {clear, deathAt, deathKind, hpAtBoss: [A, B], fights, log, decks, relics, end}；end = 幕末快照（通关时）。
 * opts：{ rng, prof, chars: {p1, p2}, rules?, noRelic?, act? = 1, start? = 上一幕的幕末快照（act ≥ 2 必须给）, boss? = 固定首领遭遇 id }
 */
export function runActLoop(opts) {
  const { prof, chars } = opts;
  const rng = opts.rng.state || opts.rng;   // {s}：与 core 共用一条流
  const act = opts.act || 1, A = ACTS[act];
  if (!A) throw new Error(`第 ${act} 幕的数据还没进 src/run/acts.js（ACTS[${act}]），模拟链接不上`);
  if (act > 1 && !opts.start) throw new Error(`第 ${act} 幕要从上一幕的幕末快照开局（--from <文件>）`);
  const S0 = opts.start;
  const asc = opts.asc | 0, M = asc ? ascMods(asc, opts.ascOnly) : null;   // ascOnly：只开第 asc 级这一条（诊断）   // 进阶修正（src/run/ascension.js，与游戏同一份）
  const LK = opts.lock || null, lockRel = LK && LK.relics && LK.relics.length ? new Set(LK.relics) : null;
  const route = act === 1 ? makeRoute(rng, opts.noRelic, M) : makeRouteN(rng, A, opts.noRelic, M);
  const cp = (o) => JSON.parse(JSON.stringify(o));
  const decks = S0 ? cp(S0.decks) : { p1: CHARACTERS[chars.p1].deck.slice(), p2: CHARACTERS[chars.p2].deck.slice() };
  const relics = S0 ? cp(S0.relics) : { p1: [CHARACTERS[chars.p1].relic], p2: [CHARACTERS[chars.p2].relic], shared: [] };
  const coreMax = CORE_RULES.maxHp;
  const maxHp = S0 ? { ...S0.maxHp } : { p1: coreMax, p2: coreMax };
  let hp = S0 ? { ...S0.hp } : { p1: coreMax, p2: coreMax };
  const gold = S0 ? { ...S0.gold } : { p1: ECON.startGold, p2: ECON.startGold };
  const removes = S0 ? { ...(S0.removes || { p1: 0, p2: 0 }) } : { p1: 0, p2: 0 };
  const items = S0 && S0.items ? cp(S0.items) : { p1: new Array(ITEM_SLOTS).fill(null), p2: new Array(ITEM_SLOTS).fill(null) };   // v1.8 星露瓶位
  let itemP = S0 && S0.itemP != null ? S0.itemP : ITEM_DROP ? ITEM_DROP.base : 0;
  const rollItemId = () => { const W = ITEM_DROP.rarityW, tot = W.reduce((a, w) => a + w[1], 0); let x = rngNext(rng) * tot, rar = W[0][0]; for (const [k, w] of W) { if (x < w) { rar = k; break; } x -= w; }
    const ids = Object.keys(ITEMS).filter((id) => ITEMS[id].rarity === rar); return ids[Math.floor(rngNext(rng) * ids.length)]; };
  const putItem = (pid, id) => { if (process.env.NO_ITEM_GAIN === "1") return; const at = items[pid].indexOf(null); if (at >= 0) items[pid][at] = id; };   // 满了就不要（机器人不做替换）
  let battleNo = S0 ? S0.battleNo : 0, eliteCleared = !!S0, pity = S0 ? { ...S0.pity } : { p1: 0, p2: 0 }, last = null;
  let nNormal = 0;   // 本幕第几场普通战（亚种进池按它算，局内同口径：fightsDone − actStart.fights）
  // 亚种分布（亚种分布岗 2026-11-21，src/core/data/sub_dist.js）：本局见过的亚种（同族两个亚种时没见过的优先）、本幕打过的遭遇（acts.js noRepeat：不重复抽）、
  // 进阶挂钩（ascMods 的 subMore / subStrong；opts.subOpts 覆盖 = 诊断单条）、异变遭遇（opts.anomaly：'node' = 星蚀之夜换掉宝箱后第一场困难战，'lite' = 宝箱后多一场蚀光裂隙）
  const subSeen = [], encUsed = new Set();
  const SO = opts.subOpts || { more: !!(M && M.subMore), strong: (M && M.subStrong) || 0 };
  if (opts.anomaly === "node") { const ci = route.indexOf("chest"), hi = route.findIndex((x, i) => x === "H" && i > ci); if (hi >= 0) route[hi] = "V"; }
  else if (opts.anomaly === "lite") { const ci = route.indexOf("chest"); route.splice(ci + 1, 0, "Vl"); }
  const eliteOrder = [];
  const rules = opts.rules || {};
  const rwOpts = opts.noT3 ? { exclude: Object.keys(CARDS).filter((id) => CARDS[id].pool === "T3") } : {};
  if (LK && LK.cards && LK.cards.length) rwOpts.exclude = [...new Set((rwOpts.exclude || []).concat(LK.cards))];   // 局外未解锁的卡（opts.lock.cards）
  const out = { act, clear: false, deathAt: null, deathKind: null, hpAtBoss: null, fights: 0, rewards: 0, biased: 0, redirects: 0, log: [], relics, decks, end: null };
  const useRelics = !opts.noRelic;
  // 拾取记录参与后续去重；一次性遗物在 fightLoop 生成战斗配置时过滤。
  function grantRelic(pid, id) {
    const r = RELICS[id];
    relics[r.shared ? "shared" : pid].push(id);
    const o = r.once;
    if (!o) return;
    const who = r.shared ? ["p1", "p2"] : [pid];
    for (const q of who) {
      if (o.maxHp) { maxHp[q] += o.maxHp; hp[q] += o.maxHp; }
      if (o.heal) hp[q] = Math.min(maxHp[q], hp[q] + o.heal);
      if (o.gold) gold[q] += o.gold;
      for (let n = 0; n < (o.upRand || 0); n++) {
        const cand = decks[q].map((it, i) => [it, i]).filter(([it]) => typeof it === 'string' && CARDS[it].up);
        if (!cand.length) break;
        const [it, i] = cand[Math.floor(rngNext(rng) * cand.length)];
        decks[q][i] = { id: it, up: 1 };
      }
    }
  }
  let firstPick = useRelics && rngNext(rng) < 0.5 ? "p1" : "p2";
  if (!S0) { if (useRelics) openingSupply(rng, { relics, decks, hp, maxHp, gold, grantRelic }, LK && LK.supplies); }
  else {
    const st = { decks, relics, hp, maxHp, gold, pity, battleNo, rwOpts, grantRelic, wormPct: M ? M.wormPct : 1 };
    actTransition(rng, st, chars, A, S0.act || act - 1, firstPick);
    if (act === 2 && M && M.curse) { const who = rngNext(rng) < 0.5 ? "p1" : "p2"; for (let k = 0; k < M.curse; k++) decks[who].push("curse1"); }   // 进阶 13：第二幕着陆时随机一人带诅咒（与 flow.nextAct 同口径）
    hp = st.hp;
  }
  const upR = NO_UPG ? 0 : A.upReward || 0;
  // --noT3（对照组）：奖励里不出 v1.5 扩充卡（T3），看扩池前后的差   // 战斗奖励卡是已升级版的概率（第一幕没有这个键 = 0，不耗随机数）
  const pool = (k) => (act === 1 ? ENC_BY_POOL(k) : A.pools[k].filter((id) => CORE_ENC[id]));   // core 里还没有的遭遇 id 跳过（首领轮换陆续进表）
  const ban = act === 1 ? "L1" : A.firstEliteBan;
  for (const step of route) {
    if (step === "chest") {
      relicBox(rng, chars, relics, act === 1 ? [40, 45, 15] : A.relicW.chest.slice(), firstPick, lockRel, act, grantRelic);
      firstPick = firstPick === "p1" ? "p2" : "p1";
      for (const pid of ["p1", "p2"]) gold[pid] += goldMid("chest");
      continue;
    }
    if (step === "shop") {
      for (const pid of ["p1", "p2"]) {
        const ci = M && M.curse ? decks[pid].indexOf("curse1") : -1;   // 进阶 13：理性玩家先删诅咒
        const i = ci >= 0 ? ci : decks[pid].indexOf("strike");
        const removePrice = ECON.removeBase + ECON.removeStep * removes[pid];
        if (i >= 0 && gold[pid] >= removePrice) {
          decks[pid].splice(i, 1);
          gold[pid] -= removePrice;
          removes[pid]++;
        }
        if (ITEMS_ON && items[pid].includes(null)) {   // v1.8 星露货架：有空瓶位、钱够就买一瓶（先买星露再买牌）
          const id = rollItemId(), price = ITEM_DROP.price[ITEMS[id].rarity];
          if (gold[pid] >= price + 50) { putItem(pid, id); gold[pid] -= price; }
        }
        const r = rollCardReward({ char: chars[pid], deck: decks[pid], battleNo: battleNo + 1, eliteCleared, rarePity: 0, act }, rng, rwOpts);
        const affordable = r.cards.filter(o => ECON.cardPrice[CARDS[o.id].rarity] <= gold[pid]);
        if (affordable.length) {
          const pick = pickReward(rng, affordable, { pid, char: chars[pid], deck: decks[pid], act, kind: "shop" });
          if (pick) {
            decks[pid].push(pick.id);
            gold[pid] -= ECON.cardPrice[CARDS[pick.id].rarity];
          }
        }
      }
      continue;
    }
    if (step === "rest" || step === "gate") {
      for (const pid of ["p1", "p2"]) {
        if (hp[pid] <= maxHp[pid] * 0.6 && !relics[pid].some(id => RELICS[id]?.noRest)) hp[pid] = Math.min(maxHp[pid], hp[pid] + Math.floor(maxHp[pid] * (M ? M.restPct : ECON.restPct)));   // 进阶 3：休憩 22%
        else upgradeOne(decks[pid], { pid, char: chars[pid], act });
      }
      continue;
    }
    let enc, kind = "normal", echo;
    const fresh = (c) => { if (!(opts.noRepeat != null ? opts.noRepeat : A.noRepeat)) return c; const f = c.filter((k) => !encUsed.has(k)); return f.length ? f : c; };   // 本幕不重复（只换候选，随机消耗次数不变）
    if (step === "E") { const c = fresh(pool("easy").filter((k) => k !== last)); enc = pickFrom(rng, c); }
    else if (step === "H") { const c = fresh(pool("hard").filter((k) => k !== last)); enc = pickFrom(rng, c); }
    else if (step === "V" || step === "Vl") { kind = "anomaly"; enc = pickFrom(rng, ENC_BY_POOL(step === "V" ? "anomaly" : "anomalyLite")); }
    else if (step === "L") {
      kind = "elite";
      // 本幕第一个精英不抽最难读的那只（第一幕哨兵 + 维护机、第二幕拽阶巨偶）；三种精英先各出一次再重复
      let c = pool("elite").filter((k) => !eliteOrder.includes(k));
      if (!eliteOrder.length) c = c.filter((k) => k !== ban);
      enc = pickFrom(rng, c.length ? c : pool("elite"));
      eliteOrder.push(enc);
    } else if (step === "G") {
      kind = "guard";   // 终幕守关首领（三选一；opts.guard 固定）
      const gp = pool("guard");
      enc = opts.guard || (gp.length === 1 ? gp[0] : pickFrom(rng, gp));
      if (enc === "G4a") echo = opts.echo || pickFrom(rng, ["B1", "B1b", "B1c"]);   // 织机守卫·回响：回响第一幕首领（模拟里第一幕固定伊瑟，这里按局内三选一轮换近似；opts.echo 固定）
    } else if (step === "B") {
      kind = "boss"; out.hpAtBoss = [hp.p1, hp.p2];
      const bp = pool("boss");
      enc = opts.boss || (act === 1 ? "B1" : bp.length === 1 ? bp[0] : pickFrom(rng, bp));
    } else enc = step;   // 固定遭遇（第一幕 E1）
    battleNo++;
    // 敌人亚种（敌人变体 v1）：与局内同一个 rollSubs（本幕第几场普通战 + 哈希）；哈希取当前随机流的状态（只读，不消耗随机数）。opts.noSub = 对照组
    if (kind === "normal" || kind === "anomaly") { nNormal++; encUsed.add(enc); }
    const subs = opts.noSub || kind !== "normal" ? null : rollSubs(CORE_ENC[enc], ((rng.s >>> 0) ^ Math.imul(battleNo, 0x9e3779b1) ^ Math.imul(act, 0x85ebca6b)) >>> 0, Object.assign({}, SO, { battleNo: nNormal, EN: CORE_EN, seen: subSeen }));
    if (subs) { out.subs = (out.subs || 0) + 1; for (const k of Object.values(subs)) { subSeen.push(k); if (CORE_EN[k].strong) out.strong = (out.strong || 0) + 1; } }
    const passed = { p1: Math.min(hp.p1, maxHp.p1), p2: Math.min(hp.p2, maxHp.p2) };
    const ar = asc ? ascBattleRules(asc, kind === "anomaly" ? "normal" : kind === "guard" ? "boss" : kind, act, battleNo, opts.ascOnly) : null;   // 进阶：敌人生命 / 伏星位 / 唤醒 / 合体技 / 横扫·凝视改写（终幕守关与局内 core_adapter 同按 tier='boss' 口径）
    const f = fightLoop(enc, { rng: rng, prof, chars, decks, hp: passed, maxHp, relics, firstBattle: battleNo === 1, rules: ar ? Object.assign({}, rules, ar) : rules, subs, echo, items });
    if (f.items) { items.p1 = f.items.p1; items.p2 = f.items.p2; }
    out.fights++; out.redirects += f.redirects;
    out.log.push({ kind, enc, sub: subs ? Object.values(subs)[0] : null, subs, hpIn: [passed.p1, passed.p2], rounds: f.rounds, loss: [f.loss.A, f.loss.B], win: f.result === "win", dmg: [f.dmgBy.A, f.dmgBy.B], cons: f.constellations, combo: f.combo });
    if (f.result !== "win") { out.deathAt = enc; out.deathKind = kind; return out; }
    last = enc;
    // 胜利后星魂以 20% 最大生命复活（局内流程 §2.1）
    hp = {
      p1: f.downEnd.A ? Math.round(maxHp.p1 * (M ? M.reviveHpPct : 0.2)) : Math.max(1, Math.min(hp.p1, f.hpEnd.A)),   // 进阶 8：战后复活 10%
      p2: f.downEnd.B ? Math.round(maxHp.p2 * (M ? M.reviveHpPct : 0.2)) : Math.max(1, Math.min(hp.p2, f.hpEnd.B)),
    };
    if (kind === "guard") {   // 守关首领胜利（finale.guardDone 同口径）：星匣（守关品级）+ 精英金币 + 卡牌三选一（REWARD.byAct[4].guard，已升级 upReward）
      if (useRelics) { relicBox(rng, chars, relics, A.relicW.guard.slice(), firstPick, lockRel, act, grantRelic); firstPick = firstPick === "p1" ? "p2" : "p1"; }
    }
    if (kind === "elite") { eliteCleared = true; if (useRelics) { relicBox(rng, chars, relics, act === 1 ? [55, 35, 10] : A.relicW.elite.slice(), firstPick, lockRel, act, grantRelic); firstPick = firstPick === "p1" ? "p2" : "p1"; } }
    if (ITEMS_ON && kind !== "boss" && kind !== "guard") {   // v1.8 星露掉落（flow.rollItemDrop 同口径）：按 itemP，精英 / 星蚀之夜 +elite，没掉 +10%、掉了 −10%
      const big = kind === "elite" || (kind === "anomaly" && step === "V");
      const hit = rngNext(rng) < Math.min(1, itemP + (big ? ITEM_DROP.elite || 0 : 0));
      itemP = Math.round(Math.max(0, Math.min(1, itemP + (hit ? -ITEM_DROP.step : ITEM_DROP.step))) * 100) / 100;
      if (hit) for (const pid of ["p1", "p2"]) putItem(pid, rollItemId());
      for (const pid of ["p1", "p2"]) {   // 战后血少：喝回光星露（战斗外能喝的只有它）
        const i = items[pid].indexOf("lightDew");
        if (i >= 0 && hp[pid] <= maxHp[pid] * 0.35) { hp[pid] = Math.min(maxHp[pid], hp[pid] + ITEMS.lightDew.fx.heal); items[pid][i] = null; }
      }
    }
    if (kind === "boss") {
      out.clear = true;
      out.end = { v: 1, act, chars: { ...chars }, decks: cp(decks), relics: cp(relics), hp: { ...hp }, maxHp: { ...maxHp }, gold: { ...gold }, pity: { ...pity }, removes: { ...removes }, battleNo, items: cp(items), itemP };
      return out;
    }
    // 异变遭遇的奖励（flow.battleWon 同口径）：星蚀之夜 = 精英金币 + 星匣（精英品级）+ 稀有卡三选一；蚀光裂隙 = 普通金币 + 稀有卡三选一
    const ARW = opts.anomRw || "full";   // 诊断：星蚀之夜奖励口径 full（星匣 + 稀有）/ relic（星匣 + 精英品级卡）/ rare（只稀有，无星匣）
    if (kind === "anomaly" && step === "V" && useRelics && ARW !== "rare") { relicBox(rng, chars, relics, act === 1 ? [55, 35, 10] : A.relicW.elite.slice(), firstPick, lockRel, act, grantRelic); firstPick = firstPick === "p1" ? "p2" : "p1"; }
    for (const pid of ["p1", "p2"]) gold[pid] += goldMid(kind === "elite" || kind === "guard" || (kind === "anomaly" && step === "V") ? "elite" : "fight");
    for (const pid of ["p1", "p2"]) {
      const r = rollCardReward({ char: chars[pid], deck: decks[pid], battleNo, eliteCleared: eliteCleared || kind === "anomaly", kind: kind === "anomaly" ? (step === "V" && ARW === "relic" ? "elite" : "boss") : kind, rarePity: pity[pid], act }, rng, rwOpts);   // 异变战：稀有三选一（局内走事件口径，不受分层限制；这里开 T2 近似）
      pity[pid] = r.rarePity;
      const pick = pickReward(rng, r.cards, { pid, char: chars[pid], deck: decks[pid], act, kind });
      if (pick && !NO_UPG && ECON.skipUp && ECON.skipUp[kind === "normal" ? "fight" : kind] && skipForUp(pick, decks[pid])) { upgradeOne(decks[pid], { pid, char: chars[pid], act }); out.skipUps = (out.skipUps || 0) + 1; continue; }   // v1.9 锻星：跳过选牌 = 升级一张
      if (pick) {
        decks[pid].push(upR && rngNext(rng) < upR && CARDS[pick.id].up ? { id: pick.id, up: 1 } : pick.id);
        out.rewards++; if (pick.biased) out.biased++;
      }
    }
  }
  return out;
}

/** 木桩（数值框架 §8.7 第 3 步）：用快照牌组 + 遗物打 6 回合不还手的木桩，返回全队每回合平均伤害。 */
export function dummyLoop(opts) {
  const cfg = battleConfig({ enc: "B1", seed: 0, chars: opts.chars, decks: opts.decks, relics: opts.relics });
  cfg.encDef = { tier: "boss", list: [["dummy", 0]] };
  cfg.rng = opts.rng;
  cfg.rules = { noCoop: !!opts.prof.noCoop, maxTurns: opts.turns || 6 };
  const { state: S } = createBattle(cfg);
  while (S.phase === "player") botTurn(S, opts.prof);
  const e = S.enemies[0];
  return (e.maxHp - e.hp) / Math.max(1, S.turn);
}

/* 自动通关测试（tools/scenarios/autoplay.mjs，测试开发岗 2026-11-21）复用同一个机器人做决策：只导出，不改任何行为。 */
export { bestAction as botBestAction, pickDiscardUid as botPickDiscard, bestItem as botBestItem };
