// 敌人亚种单测（敌人变体 v1，2026-11-21）：node tools/test_subspecies.mjs（纯 node，约 3 秒）
// ① 表完整：每个亚种的基础种在 ENEMIES；亚种并进了 ENEMIES（带 base / look / sub）；被动 / 意图附带效果的关键词都有说明
// ② rollSubs：确定性；精英 / 首领 / 部件不换；第一幕第 4 场之前、第二三幕第 2 场之前不换；每场至多 1 只；进池频率 ≈ SUB_RULES.p
// ③ createBattle：config.subs 换入同族亚种；不是同族的拒绝；换不换不改变战斗随机流（两人的抽牌堆逐位相同）
// ④ 红线 2：每个普通遭遇 × 每个槽 × 每个亚种，静态检查（玩家不出牌、成长按封顶、"？"同时打两人、24 回合）单回合单人 ≤ 本幕上限
//    + 掠食者"同伴已死 +2 力量"：亚种在任一槽、打死任一只，另一只狂怒的最坏单回合 ≤ 上限
// ⑤ 机制点检：棱刺（晶刺甲兽）第 2 段起反伤；伞护 / 紫孢爆 / 苔衣 / 过热 / 协防 的结算
// SELFCHECK=1：故意失败一条。
import { createBattle, apply, ENEMIES, ENCOUNTERS, KEYWORDS, RULES, STARTER_DECK, SUBSPECIES, SUB_BY_BASE, SUB_RULES, SUB_PLAN, rollSubs, familyOf } from "../src/core/index.js";
import { capsOf } from "../src/core/engine.js";
import { hurtEnemy } from "../src/core/simapi.js";

let pass = 0, fail = 0;
const ok = (c, msg, v) => { if (c) pass++; else { fail++; console.log("FAIL " + msg + (v !== undefined ? "  → " + JSON.stringify(v) : "")); } };
const endBoth = (S) => { for (const pid of ["p1", "p2"]) if (S.phase === "player" && !S.players[pid].ready) apply(S, { type: "endTurn", pid }); };

/* ① 表 */
for (const s of SUBSPECIES) {
  const d = ENEMIES[s.key];
  ok(!!ENEMIES[s.base], `亚种 ${s.key}：基础种 ${s.base} 在表里`);
  ok(d && d.base === s.base && d.look === s.look && d.sub === true && d.name === s.name, `亚种 ${s.key}：并进 ENEMIES（base / look / sub / name）`);
  ok(familyOf(ENEMIES, s.key) === s.base, `亚种 ${s.key}：同族 = ${s.base}`);
  ok(!d.elite && !d.boss && !d.part, `亚种 ${s.key}：只给普通敌人`);
  for (const k of d.passives || []) ok(!!KEYWORDS[k], `亚种 ${s.key}：被动 ${k} 有关键词说明`);
  for (const m of Object.values(d.moves)) for (const k of m.extra || []) ok(!!KEYWORDS[k], `亚种 ${s.key}：意图附带 ${k} 有关键词说明`);
  ok(typeof s.looks === "string" && s.looks.length > 8 && typeof s.mech === "string" && s.mech.length > 8, `亚种 ${s.key}：外形一句 + 机制一句`);
}
// 机制一句里的数字都能从数据推出（本种 / 亚种的招式数值，或亚种钩子里的常数）——防止改了数值忘了改文案（卡牌与数值 v1.4.1 硬规则的敌人版）
const HOOK_NUMS = { stalker_moss: [4], crystal_thorn: [1, 2, 3], crystal_moss: [4], spore_violet: [1], spore_ring: [6], drone_mend: [4], drone_over: [3], emberMoth_ash: [4], lanternSprite_bell: [], sandRay_glass: [2], stepLizard_scale: [1, 2], ballista_rune: [1], jelly_spark: [1], lampAcolyte_veil: [], abyssEel_glow: [1], colonyBot_rust: [12, 24], glintFish_dark: [3, 4], frostHarpooner_white: [2], spikeCrab_frost: [], lampAngler_twin: [1] };
for (const s of SUBSPECIES) {
  const nums = new Set(HOOK_NUMS[s.key] || []);
  for (const d of [ENEMIES[s.base], ENEMIES[s.key]]) for (const m of Object.values(d.moves)) for (const f of ["dmg", "hits", "block", "weakT", "clogT", "str"]) if (typeof m[f] === "number") nums.add(m[f]);
  const used = (s.mech.match(/\d+/g) || []).map(Number);
  const bad = used.filter((n) => !nums.has(n));
  ok(!bad.length, `亚种 ${s.key}：机制一句里的数字都能从数据推出`, { bad, mech: s.mech });
}
const bases = new Set(SUBSPECIES.map((s) => s.base));
for (const b of ["stalker", "crystal", "spore", "jelly", "drone"]) ok((SUB_BY_BASE[b] || []).length >= 2, `第一幕普通 ${b}：至少 2 个亚种`);
for (const e of Object.values(ENCOUNTERS)) if ((e.act || 1) >= 2 && e.tier === "normal") for (const [k] of e.list) ok(bases.has(k), `第 ${e.act} 幕普通 ${k}：至少 1 个亚种`);

/* ② rollSubs */
{
  const E = ENCOUNTERS.H3;
  ok(JSON.stringify(rollSubs(E, 12345, { battleNo: 5, EN: ENEMIES })) === JSON.stringify(rollSubs(E, 12345, { battleNo: 5, EN: ENEMIES })), "rollSubs：确定性");
  for (const id of ["L1", "L2", "B1", "LA1", "B2"]) ok(rollSubs(ENCOUNTERS[id], 777, { battleNo: 9, EN: ENEMIES }) === null, `rollSubs：${id}（精英 / 首领）不换`);
  for (const [id, bn] of [["E1", 1], ["E2", 3], ["H1", 3]]) { let any = 0; for (let h = 0; h < 500; h++) if (rollSubs(ENCOUNTERS[id], h * 2654435761, { battleNo: bn, EN: ENEMIES })) any++; ok(any === 0, `rollSubs：第一幕第 ${bn} 场（${id}）不换`, any); }
  for (const [id, act] of [["H3", 1], ["HA2", 2], ["HB4", 3]]) {
    let n = 0, multi = 0;
    const N = 4000;
    for (let h = 0; h < N; h++) { const r = rollSubs(ENCOUNTERS[id], (h * 2654435761) >>> 0, { battleNo: 6, EN: ENEMIES }); if (r) { n++; if (Object.keys(r).length > 1) multi++; for (const [i, k] of Object.entries(r)) ok(ENEMIES[k].base === ENCOUNTERS[id].list[i][0], `rollSubs：${id} 换入的是同族亚种`); } }
    // 有编排表的幕（第一幕，亚种分布岗 2026-11-21 src/core/data/sub_dist.js）：第 4 场起每场普通战固定混编 1 只（进阶档另见 tools/test_sub_dist.mjs）；其余幕仍按 SUB_RULES 概率
    if (SUB_PLAN[act]) ok(n === N, `rollSubs：${id} 第一幕第 6 场固定混编 1 只亚种`, n / N);
    else ok(Math.abs(n / N - SUB_RULES[act].p) < 0.03, `rollSubs：${id} 进池频率 ≈ ${SUB_RULES[act].p}`, n / N);
    ok(multi === 0, `rollSubs：${id} 每场至多换 1 只`);
  }
}

/* ③ createBattle */
{
  const base = createBattle({ seed: 3, enc: "H3", decks: STARTER_DECK, rng: { s: 99 } }).state;
  const sub = createBattle({ seed: 3, enc: "H3", decks: STARTER_DECK, rng: { s: 99 }, subs: { 1: "stalker_night" } }).state;
  ok(sub.enemies[1].key === "stalker_night" && sub.enemies[1].name === "夜纹掠食者", "createBattle：subs 换入亚种", sub.enemies.map((e) => e.key));
  ok(JSON.stringify(base.players.p1.draw) === JSON.stringify(sub.players.p1.draw) && JSON.stringify(base.players.p2.hand) === JSON.stringify(sub.players.p2.hand), "createBattle：换不换亚种不改变战斗随机流");
  ok(sub.enemies[0].lock !== sub.enemies[1].lock, "createBattle：亚种和本种按族分 slot，成对锁定各锁一人", sub.enemies.map((e) => e.lock));
  let threw = false; try { createBattle({ seed: 3, enc: "H3", decks: STARTER_DECK, subs: { 1: "spore_violet" } }); } catch (e) { threw = true; }
  ok(threw, "createBattle：不是同族的亚种拒绝");
}

/* ④ 红线 2 */
const worst = (list, act, tier, opts = {}) => {
  const { state: S } = createBattle({ seed: 0, encDef: { tier, act, list }, decks: STARTER_DECK, rng: { s: 1 }, hp: { p1: 1e9, p2: 1e9 }, rules: { maxTurns: 24, revealBoth: true }, sim: { worstStr: true } });
  if (opts.kill != null) { hurtEnemy(S, S.enemies[opts.kill], 9999); }
  let g = 0; while (S.phase === "player" && g++ < 100) endBoth(S);
  return S.stats;
};
let cases = 0;
for (const e of Object.values(ENCOUNTERS)) {
  if (e.tier !== "normal") continue;
  const act = e.act || 1, cap = capsOf(RULES, act, false)[e.tier];
  e.list.forEach(([k], i) => {
    for (const s of SUB_BY_BASE[k] || []) {
      const list = e.list.map((x, j) => (j === i ? [s.key, x[1]] : x));
      const st = worst(list, act, e.tier);
      cases++;
      ok(st.capBreaches === 0 && st.peak <= cap, `红线 2：${e.id}[${i}→${s.key}] 最坏单回合单人 ${st.peak} ≤ ${cap}`, st.peak);
      // 掠食者狂怒（同伴已死 +2）
      if (familyOf(ENEMIES, k) === "stalker") for (let kill = 0; kill < e.list.length; kill++) {
        if (familyOf(ENEMIES, list[kill][0]) !== "stalker") continue;
        const st2 = worst(list, act, e.tier, { kill });
        ok(st2.capBreaches === 0 && st2.peak <= cap, `红线 2：${e.id}[${i}→${s.key}] 打死第 ${kill} 只后狂怒 ${st2.peak} ≤ ${cap}`, st2.peak);
      }
    }
  });
}
ok(cases >= 60, "红线 2：亚种组合数", cases);

/* ⑤ 机制点检 */
{
  // 棱刺：两段牌打晶刺甲兽，第 2 段起反伤 1
  const thorn = (key, card) => {
    const { state: S } = createBattle({ seed: 1, encDef: { tier: "normal", list: [[key, 0]] }, decks: { p1: Array(10).fill(card), p2: Array(10).fill("strike") }, rng: { s: 5 }, hp: { p1: 60, p2: 60 } });
    const c = S.players.p1.hand.find((x) => x.id === card), hp0 = S.players.p1.hp, bl0 = S.players.p1.block;
    const r = apply(S, { type: "playCard", pid: "p1", uid: c.uid, target: S.enemies[0].id });
    return { ok: r.ok, loss: hp0 - S.players.p1.hp + (bl0 - S.players.p1.block), reason: r.reason };
  };
  const t2 = thorn("crystal_thorn", "meteorSlash"), t1 = thorn("crystal_thorn", "strike"), t0 = thorn("crystal", "meteorSlash");
  ok(ENEMIES.crystal_thorn.passives.includes("iceSpikes") && ENEMIES.crystal_thorn.passives.includes("plating"), "晶刺甲兽：棱刺 + 晶簇");
  ok(t2.ok && t2.loss === 1, "晶刺甲兽：两段牌第 2 段反伤 1", t2);
  ok(t1.ok && t1.loss === 0, "晶刺甲兽：单段打击不吃反伤（R4）", t1);
  ok(t0.ok && t0.loss === 0, "本种晶背甲兽：没有棱刺", t0);
  // 伞护：伞盾孢子菇死亡 → 其他敌人 +6 格挡
  const B = createBattle({ seed: 1, encDef: { tier: "normal", list: [["spore_ring", 0], ["spore", 1]] }, decks: STARTER_DECK, rng: { s: 5 } }).state;
  const b0 = B.enemies[1].block;
  hurtEnemy(B, B.enemies[0], 999);
  ok(B.enemies[1].block === b0 + 6, "伞盾孢子菇：死亡时其他敌人 +6 格挡", [b0, B.enemies[1].block]);
  ok(B.players.p1.weakNext === 0, "伞盾孢子菇：不再孢爆");
  // 紫孢爆：死亡 → 两人少抽 1
  const V = createBattle({ seed: 1, encDef: { tier: "normal", list: [["spore_violet", 0], ["spore", 1]] }, decks: STARTER_DECK, rng: { s: 5 } }).state;
  hurtEnemy(V, V.enemies[0], 999);
  ok(V.players.p1.clog === 1 && V.players.p2.clog === 1 && V.players.p1.weakNext === 0, "紫荧孢子菇：死亡时两人少抽 1（不是虚弱）", [V.players.p1.clog, V.players.p1.weakNext]);
  // 苔衣：苔背掠食者每个敌方回合结束 +4 格挡（结束时就有）
  const M = createBattle({ seed: 1, encDef: { tier: "normal", list: [["stalker_moss", 1]] }, decks: STARTER_DECK, rng: { s: 5 }, hp: { p1: 1e9, p2: 1e9 } }).state;
  endBoth(M);
  ok(M.enemies[0].block >= 4, "苔背掠食者：敌方回合结束 +4 格挡", M.enemies[0].block);
}

if (process.env.SELFCHECK === "1") ok(false, "SELFCHECK：故意失败一条");
console.log(`${fail ? "FAIL" : "PASS"} test_subspecies：${pass} 通过，${fail} 失败（红线组合 ${cases} 个）`);
process.exit(fail ? 1 : 0);
