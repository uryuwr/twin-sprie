// 双人爬塔卡牌 · 战斗模拟（纯 Node，不碰 DOM，不开浏览器）
// 规则全部来自规则核心 src/core（同一套 createBattle / apply，规则单一来源，契约 §5.4）；这里只留：
//   - 机器人估值与出牌（贪心："价值 / 费用"，bw = 格挡权重，画像旋钮），出牌一律发指令驱动 core；
//   - 星魂近似（星魂每回合用"护佑"给搭档 3 格挡，搭档有 2 能量就当场唤醒）；
//   - 首领星座盘与合体技由 core 真结算（src/core/constellation.js）；机器人在两人都付得起时按下合体技（tryCombo）；
//   - fight() 的输入输出格式（run.mjs 不用改）。
//   - 画像 realTrap（--realtrap）：护星不换成"任一人 8 格挡"的近似版，机器人真的发 setTrap（盖在未挡伤害最大的人身前）；
//     被攻击时触发、保留、兜底 3、持有者倒下离场都由 core 结算。默认仍用近似版（保住改造前的基线）。
// 用法见 run.mjs 头部注释。规则口径见 doc/twin-spire/design/数值框架_v1.md §5。
import { createBattle, apply, selectors, RULES as CORE_RULES } from "../../src/core/index.js";
import {
  rngNext, alivePlayers, aliveEnemies, partner, defOf, enemyDef, moveOf, mainsDead,
  incoming, intentTotal, isSingleTarget, perHitOf, detExtra, hurtEnemy, touch, targetsOf,
} from "../../src/core/simapi.js";
import { SIM_CARDS, simDeck } from "./cards.mjs";

/** 随机流：返回 r()，r.state 是与 core 共用的 {s} 对象（createBattle 的 config.rng 直接引用它，同一条流）。 */
export function mulberry32(seed) {
  const state = { s: seed >>> 0 };
  const r = () => rngNext(state);
  r.state = state;
  return r;
}

// —— 全局规则参数 = core 的 RULES（星座近似已删：2026-11-21 星座盘真规则进 core）——
export const RULES = { ...CORE_RULES };

/** 合体技：解锁且两名存活玩家都付得起（comboView.ok）时依次按下（第二个按下的那条当场发动）。不耗随机数。 */
export function tryCombo(S, must) {
  const st = S.const;
  if (!st || !st.unlocked || st.used || S.phase !== "player") return false;
  const ps = alivePlayers(S).filter((p) => !st.ready[p.id]);
  if (!ps.length || !ps.every((p) => { const v = selectors.comboView(S, p.id); return v && v.ok; })) return false;
  for (const p of ps) must(apply(S, { type: "combo", pid: p.id, on: true }), "合体技");
  return true;
}

const must = (r, what) => { if (!r.ok) throw new Error(`模拟指令被拒：${what} → ${r.reason}`); return r; };
const handDefs = (S, p) => p.hand.map((x) => defOf(S, x.id));
/** 身前盖着的"被攻击时"伏星这回合能挡多少：一次攻击行动只翻一张，所以最多翻 min(伏星数, 打他的攻击行动数) 张（取格挡大的）。
 *  默认画像里没有真伏星，恒为 0（基线不变）。 */
function trapCover(S, p) {
  const blocks = [];
  for (const t of p.traps) if (t) { const d = defOf(S, t.id); if (d && d.trap && d.trap.when === "attacked") blocks.push(d.trap.block || 0); }
  if (!blocks.length) return 0;
  let atk = 0;
  for (const e of aliveEnemies(S)) {
    const m = moveOf(e);
    if (m && (m.dmg || m.dmgFn) && targetsOf(S, e, m, false).includes(p)) atk++;
  }
  blocks.sort((a, b) => b - a);
  let n = 0;
  for (let i = 0; i < Math.min(atk, blocks.length); i++) n += blocks[i];
  return n;
}
const hasFreeSlot = (S, p) => { for (let i = 0; i < S.rules.trapSlots; i++) if (!p.traps[i]) return true; return false; };

// —— 玩家 AI（贪心：按"价值 / 费用"出牌；bw = 格挡权重，画像旋钮） ——
// 刻印的估值：搭档手里有能打出的引爆牌 → 按其每层兑现 ×0.9；否则按储值 2（会衰减、要等下回合）
function markValue(S, prof, p, c, e) {
  if (!c.mark || prof.noCoop) return 0;
  const room = Math.max(0, RULES.markCap - (e.marks[p.id] || 0));
  const n = Math.min(c.mark, room);
  const q = partner(S, p);
  const det = q ? handDefs(S, q).filter((x) => x.det && x.cost <= q.energy).reduce((m, x) => Math.max(m, x.det), 0) : 0;
  return n * (det ? det * 0.9 : 2);
}
function handAtkSum(S) {
  let s = 0;
  for (const p of alivePlayers(S)) for (const c of handDefs(S, p)) if (c.dmg) s += c.dmg * (c.hits || 1);
  return s;
}
function attackValue(S, prof, p, c, t) {
  const bw = prof.bw;
  const list = t ? [t] : aliveEnemies(S);
  let val = 0;
  for (const e of list) {
    const ph0 = perHitOf(S, p, c, detExtra(S, p, c, e)), ph = perHitOf(S, p, c);
    let hp = e.hp, blk = e.block, dealt = 0, total = 0, removed = 0;
    for (let h = 0; h < (c.hits || 1); h++) {
      const d = Math.floor((h === 0 ? ph0 : ph) * (e.vuln > 0 ? 1.5 : 1)); total += d;
      const b = Math.min(blk, d); blk -= b; removed += b;
      const u = d - b; dealt += Math.min(u, Math.max(hp, 0)); hp -= u;
      if (hp <= 0) break;
    }
    val += dealt + 0.3 * removed;
    if (hp <= 0 && e.hp > 0) {
      val += bw * intentTotal(S, e) + (e.part ? 3 : 4);
      if (e.key === "rock") val += 6;
    }
    const m = moveOf(e);
    if (m?.breakAt) {
      const rem = m.breakAt - e.chargeDmg;
      if (rem > 0) val += total >= rem ? bw * intentTotal(S, e) : 0.4 * bw * intentTotal(S, e) * (total / m.breakAt);
    }
    if (m?.halveIfShieldBroken && e.shieldUp && !e.shieldBroken) {
      const half = intentTotal(S, e) / 2;
      val += removed * (half / 20) * bw + (blk === 0 ? 2 : 0);
    }
    if (hp > 0 && c.mark) val += markValue(S, prof, p, c, e);
    if (hp > 0 && c.vuln && e.vuln === 0) val += 0.5 * Math.min(hp, handAtkSum(S) + (c.vuln >= 2 ? 12 : 0));
    if (hp > 0 && c.weak) val += 0.25 * intentTotal(S, e) * bw + (c.weak - 1) * 2;
  }
  return val;
}
function evalCard(S, prof, p, c) {
  const bw = prof.bw, q = partner(S, p);
  const needS = Math.max(0, incoming(S, p) - p.block - trapCover(S, p));
  const needQ = q ? Math.max(0, incoming(S, q) - q.block - trapCover(S, q)) : 0;
  const ev = { v: 0 };
  if (c.trap) {
    // 真伏星：盖在未挡伤害最大的人身前（同分盖自己）；"？"两边都算进预计受伤，第二张会自然盖到另一人身前
    const cands = [p, q].filter((o) => o && hasFreeSlot(S, o));
    if (!cands.length) return null;
    ev.owner = cands.reduce((a, b) => ((b === q ? needQ : needS) > (a === q ? needQ : needS) ? b : a));
    const need = ev.owner === q ? needQ : needS;
    ev.v += Math.min(c.trap.block || 0, need) * bw + 0.05 * (c.trap.fallback || 0);
    return ev;
  }
  if (c.block) ev.v += Math.min(c.block, needS) * bw + 0.05 * c.block;
  if (c.blockAny) {
    ev.bt = q && needQ > needS ? q : p;
    ev.v += Math.min(c.blockAny, ev.bt === p ? needS : needQ) * bw + 0.05 * c.blockAny;
  }
  if (c.blockAlly && q) {
    ev.amt = isSingleTarget(S, q) ? c.blockAllyHi : c.blockAlly;
    ev.v += Math.min(ev.amt, needQ) * bw + 0.05 * ev.amt;
  }
  if (c.draw) ev.v += c.draw * 3;
  if (c.str) {
    const hpLeft = aliveEnemies(S).reduce((s, e) => { const d = enemyDef(e); return s + e.hp + (d.phase2 && e.phase === 1 ? d.phase2.hp : 0); }, 0);
    ev.v += c.str * 1.5 * Math.min(8, Math.max(1, Math.ceil(hpLeft / 25)));
  }
  if (c.dmg) {
    if (c.aoe) ev.v += attackValue(S, prof, p, c, null);
    else {
      let best = -1;
      for (const e of aliveEnemies(S)) { const v = attackValue(S, prof, p, c, e); if (v > best) { best = v; ev.t = e; } }
      if (!ev.t) return null;
      ev.v += best;
    }
  }
  return ev;
}
/** 挑一张最划算的牌，发 playCard 指令（目标：任选一名角色的格挡给 ev.bt，单体攻击给 ev.t）。 */
function playBest(S, prof, p) {
  let best = null;
  for (let i = 0; i < p.hand.length; i++) {
    const c = defOf(S, p.hand[i].id); if (c.cost > p.energy) continue;
    const ev = evalCard(S, prof, p, c); if (!ev) continue;
    const score = ev.v / Math.max(c.cost, 0.5);
    if (!best || score > best.score) best = { i, c, ev, score };
  }
  if (!best || best.ev.v < 0.5) return false;
  const c = best.c;
  if (c.trap) {
    must(apply(S, { type: "setTrap", pid: p.id, uid: p.hand[best.i].uid, owner: best.ev.owner.id }), `${p.id} 盖下 ${c.name}`);
    return true;
  }
  const target = c.blockAny ? best.ev.bt.id : c.dmg && !c.aoe ? best.ev.t.id : null;
  must(apply(S, { type: "playCard", pid: p.id, uid: p.hand[best.i].uid, target }), `${p.id} 打出 ${c.name}`);
  return true;
}

/** 机器人的一个己方回合（core 已经做完回合开始：清格挡、能量、抽牌）。 */
function botTurn(S, prof, passive) {
  const ps = [S.players.p1, S.players.p2];
  // 星魂：倒地者用"护佑"给搭档 3 格挡；搭档能付 2 能量就当场唤醒（被唤醒者本回合没有手牌，下回合起正常行动）
  const down = ps.find((p) => p.down), up = ps.find((p) => !p.down);
  if (down && up && !passive) {
    must(apply(S, { type: "soulAid", pid: down.id, kind: "guard", target: null }), "星魂之助");
    if (!S.flags.revived && up.energy >= RULES.reviveCost) must(apply(S, { type: "revive", pid: up.id }), "唤醒");
  }
  if (!passive) tryCombo(S, must);   // 回合开始就付得起：先放合体技
  // 两人交替出牌（近似"同时出牌、可互相等待"）
  let any = !passive;
  while (any && !mainsDead(S)) {
    any = false;
    for (const p of alivePlayers(S)) { if (mainsDead(S)) break; if (playBest(S, prof, p)) any = true; }
  }
  if (S.phase !== "player") return;
  // 首领星座盘：真规则在 core；解锁后两人都付得起就按下合体技
  if (!passive) tryCombo(S, must);
  touch(S);
  if (S.phase !== "player") return;
  for (const p of ps) if (!p.ready) must(apply(S, { type: "endTurn", pid: p.id }), "结束回合");
}

const AB = (o) => ({ A: o.p1, B: o.p2 });

// —— 一场战斗 ——
// enc：act1.mjs 的遭遇（带 id）或临时遭遇 {tier, list}（--dummy 木桩）；opts：{ r, profile, decks: {A, B}, hp?: {A, B}, passive, worstStr, startPhase2, debug }
export function fight(enc, opts) {
  const prof = opts.profile, passive = !!opts.passive;
  const hp = passive ? { p1: 1e9, p2: 1e9 } : opts.hp ? { p1: opts.hp.A, p2: opts.hp.B } : undefined;
  const { state: S } = createBattle({
    seed: 0,
    enc: enc.id,
    encDef: enc.id ? undefined : { tier: enc.tier, list: enc.list, act: enc.act },
    decks: { p1: simDeck(opts.decks.A, prof.realTrap), p2: simDeck(opts.decks.B, prof.realTrap) },
    hp,
    rng: opts.r.state,
    cardDefs: SIM_CARDS,
    // revealBoth：静态检查（passive）把"凝视：？"按同时打两人计入上限（数值框架 §4.4；照常掷随机数，随机流不变）
    rules: { noCoop: !!prof.noCoop, maxTurns: enc.maxRounds || 40, trace: !!opts.debug, revealBoth: passive, ...(opts.rules || {}) },   // opts.rules：进阶的规则覆盖（run.mjs --check --asc N）
    // 静态检查（--check）：成长型敌人按力量封顶计（伊瑟只在阶段二成长）；可直接从首领阶段二开始
    sim: { worstStr: !!opts.worstStr, startPhase2: !!opts.startPhase2 },
    ...(opts.echo ? { echo: opts.echo } : {}),   // 终幕·织机守卫的回响变体（--check 逐个扫；没给就不写，旧遭遇配置逐位不变）
  });
  while (S.phase === "player") botTurn(S, prof, passive);
  const st = S.stats, p1 = S.players.p1, p2 = S.players.p2;
  return {
    result: S.phase === "won" ? "win" : S.phase === "lost" ? "wipe" : "timeout",
    rounds: S.turn,
    breaks: st.breaks, downs: st.downs, revives: st.revives, constellations: st.constellations, combo: st.combo || 0, peak: st.peak,
    capBreaches: st.capBreaches, overflow: st.overflow, dmgBy: AB(st.dmgBy), tgtDmg: AB(st.tgtDmg), dets: st.dets,
    ...(st.trace ? { trace: st.trace } : {}),
    dummyDmg: S.enemies[0].maxHp - S.enemies[0].hp,
    loss: AB(st.loss),
    hpEnd: { A: Math.max(p1.hp, 0), B: Math.max(p2.hp, 0) },
  };
}
