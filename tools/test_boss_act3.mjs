// 第三幕首领单测（纯 node，不开浏览器、不占槽位，约 2 秒）：node tools/test_boss_act3.mjs
// 第三幕首领岗 2026-11-21。数值一律从 ENEMIES / ACT3 / RULES 现取，只把规则写死。覆盖：
//   守门者·缄（B3）：冰甲 3 片 / 每片回合末 +5 格挡 / 重铸补甲（封顶）/ ✦ 渊寒碎甲减半（意图当场变）/ 霜环塞冻伤给被点名多的人 /
//     转阶段冰甲全碎 / 暗星盘（开局只显形中心、点亮后相邻显形 constSeen、starHint 不泄露没显形的落点、冻住的星保留到下下个敌方回合）/
//     冰棱压制、渊线 12 直接伤害、双鱼两人各抽 1 / 破冰（按幕比例、清力量）。
//   守门者·千须（B3b）：拖拽（缠须 +1、收须给拖拽最多的人 +1、封顶 3）/ 满 3 → 下一轮 ✦ 吞噬锁定他、吞噬后清零 /
//     拉回来（搭档给格挡 −1、自己给自己不算、每回合至多 −2、敌方回合结束重置；预览 pull）/ 潮汐盘各点两颗（3 + 1 不成立、2 + 2 成立、会堵死的星位不让点）/
//     漩涡、断须清拖拽。
//   守门者·霜冠（B3c）：雪牙开场在场 / 霜刃刻霜痕 +2（封顶 3）/ 霜痕在己方回合开始前减半 / 雪牙引爆：意图阶段锁定"预计霜痕最多"的人、
//     预计层数算上霍克还没出手的霜刃、出手不高于意图（R1）、不足 2 层改撕咬 / 霍克出 ✦ 那一轮雪牙嚎叫 / 雪牙不在 → 极夜减半 /
//     雪牙 3 个敌方回合后重新凝结 / 转阶段雪牙消散霜痕清零 / 誓约盘交替（中间同色不让点、A-B-A 才成立）/ 枪线清霍克格挡。
//   三位各 5 场随机合法指令对局（阶段一 / 直接阶段二）：回放（含首领与玩家的专属字段、星位盘）、增量自洽、预览 = 结算、incoming 两版一致、
//     拒绝不改状态、确定性、load(serialize) 接着跑。首领池 boss3 与关键词。
// 输出：每条 FAIL，最后一行汇总；有 FAIL 时退出码 1。SELFCHECK=1 故意造一条失败。
import { PIDS } from "../src/battle/contracts.js";
import { createBattle, apply, applyEvent, serialize, load, checksum, selectors, STARTER_DECK, ENCOUNTERS, ENEMIES, RULES, hpCoefOf } from "../src/core/index.js";
import { incomingRule, intentView } from "../src/core/engine.js";
import { touch, rngNext, hurtEnemy } from "../src/core/simapi.js";
import { ACT3 } from "../src/core/data/enemies.js";
import { comboKindOf } from "../src/core/constellation.js";
const kmul = (S) => { const k = comboKindOf(S, S.const); return k ? RULES.comboKinds[k].mul : 1; };   // v1.8：合体技伤害 × 按连星配色定的招式倍率


let pass = 0, fail = 0;
const ok = (cond, name, info) => { if (cond) pass++; else { fail++; console.log("FAIL " + name + (info !== undefined ? "  " + (typeof info === "string" ? info : JSON.stringify(info)) : "")); } };
const section = (n) => console.log("— " + n);
const J = (o) => JSON.stringify(o);

const TC = {
  tA1: { name: "测·一费攻", cost: 1, dmg: 3 },
  tA2: { name: "测·二费攻", cost: 2, dmg: 3 },
  tS1: { name: "测·一费技", cost: 1, block: 2 },
  tS2: { name: "测·二费技", cost: 2, block: 2 },
  tAny: { name: "测·援护", cost: 1, blockAny: 6 },
  tBig: { name: "测·重击", cost: 1, dmg: 60 },
};
const DECK = STARTER_DECK.p1;
const mk = (enc, seed = 1, extra = {}) => createBattle({ seed, enc, decks: { p1: DECK, p2: DECK }, cardDefs: TC, ...extra });
const p2State = (enc, seed = 1, extra = {}) => mk(enc, seed, { sim: { startPhase2: true }, ...extra }).state;
function giveHand(S, pid, ids) { const p = S.players[pid]; const add = ids.map((id) => ({ uid: "c" + S.nextUid++, id })); p.hand.push(...add); return add.map((c) => c.uid); }
const boss = (S, key) => S.enemies.find((e) => e.key === key);
const endBoth = (S) => { const out = []; for (const pid of PIDS) if (!S.players[pid].ready) out.push(...apply(S, { type: "endTurn", pid }).events); return out; };
const play = (S, pid, uid, target) => apply(S, { type: "playCard", pid, uid, target });
function force(S, e, move, tgt = null) { e.intentId = move; e.tgt = tgt; e.acted = false; e.chargeDmg = 0; touch(S); }
const sidx = (key, id) => ENEMIES[key].constellation.slots.findIndex((s) => s.id === id);
const tough = (S) => { S.players.p1.hp = 999; S.players.p2.hp = 999; S.players.p1.maxHp = 999; S.players.p2.maxHp = 999; };
const pct3 = RULES.comboPct[3], at3 = RULES.comboAt[3];

/* ======================================================================
 * 首领池
 * ====================================================================== */
section("首领池：boss3 = 缄 / 千须 / 霜冠");
{
  const ids = Object.keys(ENCOUNTERS).filter((k) => ENCOUNTERS[k].pool === "boss3").sort();
  ok(J(ids) === J(["B3", "B3b", "B3c"]), "boss3 池三位", ids);
  for (const id of ids) { const E = ENCOUNTERS[id]; ok(E.tier === "boss" && E.act === 3 && E.hint && E.hint.length > 6, `${id} act 3 / 有考点一句话`, E); }
  for (const [id, key] of [["B3", "jian"], ["B3b", "qianxu"], ["B3c", "hawk3"]]) {
    const S = mk(id).state, e = boss(S, key);
    ok(e.maxHp === Math.round(ENEMIES[key].hp[0] * RULES.hpMult * hpCoefOf(RULES, 3, "boss", key)) && S.act === 3, `${id} 阶段一生命 = 基础 × hpMult × 这只的系数、按第三幕取上限`, [e.maxHp, S.act]);
    const S2 = p2State(id), e2 = boss(S2, key);
    ok(e2.phase === 2 && S2.const && S2.const.src === key, `${id} 阶段二开星位盘`, S2.const && S2.const.id);
    ok(!ENEMIES[key].constellation.combo.pct && !ENEMIES[key].constellation.comboAt, `${id} 合体技比例 / 解锁数按幕取（盘上不写）`);
  }
  for (const k of ["iceArmor", "darkBoard", "frostbiteTo", "reforge", "armorHalf", "drag", "pullBack", "dragPlus", "devour", "frost", "frostMark", "fangPair", "frostPlus", "fangHalf", "frostBurst", "howl"]) {
    ok(selectors.keyword(k).name !== "效果", `关键词 ${k} 有说明`);
  }
}

/* ======================================================================
 * 守门者·缄
 * ====================================================================== */
section("缄：冰甲 / 渊寒 / 重铸 / 霜环");
{
  const S = mk("B3", 2).state, e = boss(S, "jian");
  const arm = () => S.enemies.filter((x) => x.alive && x.key === "iceArmor");
  ok(arm().length === ACT3.armorMax && arm().every((a) => a.part && a.owner === e.id), "开场 3 片冰甲（部件、归缄）");
  ok(!arm().some((a) => a.intent), "冰甲不出手（没有意图）");
  ok(S.const === null, "阶段一没有星位盘");
  tough(S);
  force(S, e, "glacier", "p1");
  endBoth(S);
  ok(e.block === ACT3.armorBlock * 3, `敌方回合末：每片冰甲 +${ACT3.armorBlock} 格挡`, e.block);
  ok(e.calls.p1 === 1, "冰川压记一次点名", e.calls);
  // 渊寒：冰甲全碎 → 减半（意图当场变）
  force(S, e, "abyssCold", "p2");
  const full = ENEMIES.jian.moves.abyssCold.dmg;
  ok(e.intent.dmg === full && e.intent.charged, `✦ 渊寒 ${full}（蓄力）`, e.intent);
  for (const a of arm().slice(0, 2)) hurtEnemy(S, a, 999);
  ok(e.intent.dmg === full, "还剩 1 片：不减半（边界）", e.intent.dmg);
  hurtEnemy(S, arm()[0], 999);
  ok(arm().length === 0 && e.intent.dmg === Math.floor(full / 2), "冰甲全碎：渊寒减半", e.intent.dmg);
  // 重铸补甲（封顶 3）
  force(S, e, "reforge", "p1");
  endBoth(S);
  ok(arm().length === 1, "重铸补回 1 片", arm().length);
  for (let i = 0; i < 3; i++) { force(S, e, "reforge", "p1"); endBoth(S); }
  ok(arm().length === ACT3.armorMax, "重铸不超过 3 片", arm().length);
}
{
  // 霜环：给被点名次数较多的人塞冻伤（状态牌进弃牌堆）
  const S = mk("B3", 3).state, e = boss(S, "jian");
  tough(S);
  e.calls = { p1: 0, p2: 2 };
  force(S, e, "frostRing");
  const evs = endBoth(S);
  const mv = evs.find((x) => x.type === "cardMove" && x.id === "frostbite");
  ok(mv && mv.pid === "p2" && mv.to === "discard", "霜环：被点名多的 2P 弃牌堆进 1 张冻伤", mv);
  ok(S.players.p2.discard.some((c) => c.id === "frostbite") || S.players.p2.draw.some((c) => c.id === "frostbite") || S.players.p2.hand.some((c) => c.id === "frostbite"), "冻伤在 2P 的牌堆里");
  ok(!S.players.p1.discard.concat(S.players.p1.hand, S.players.p1.draw).some((c) => c.id === "frostbite"), "1P 没被塞");
}
section("缄：转阶段 / 暗星盘 / 连星 / 破冰");
{
  const S = mk("B3", 4).state, e = boss(S, "jian");
  hurtEnemy(S, e, e.hp + 5);
  ok(e.phase === 2 && !S.enemies.some((x) => x.alive && x.key === "iceArmor"), "冰壳碎裂：冰甲一起碎");
  ok(e.intent && e.intent.move === "awaken", "转阶段先喘息");
  const C = S.const, ci = sidx("jian", "c");
  ok(C && J(C.seen) === J([ci]), "暗星盘开局只显形中心", C && C.seen);
  const v0 = selectors.constellationView(S);
  ok(v0.dark && v0.slots.filter((s) => s.hidden).length === 6 && v0.slots.filter((s) => s.hidden).every((s) => s.label === "?" && s.match === null), "没显形的星位：标签 '?'、不给 match", v0.slots.map((s) => s.label));
  // starHint 不泄露没显形的落点
  const [u1] = giveHand(S, "p1", ["tA1"]);
  ok(selectors.starHint(S, "p1", u1).slot === -1, "落点没显形：starHint 不给位置");
  const r = play(S, "p1", u1, e.id);
  const lit = r.events.find((x) => x.type === "constLight"), seen = r.events.find((x) => x.type === "constSeen");
  ok(lit && seen && seen.seen.includes(lit.slot), "点亮后发 constSeen，它自己显形", { lit, seen });
  const adj = ENEMIES.jian.constellation.dark.adj[ENEMIES.jian.constellation.slots[lit.slot].id].map((id) => sidx("jian", id));
  ok(adj.every((j) => S.const.seen.includes(j)), "相邻星位一起显形", { seen: S.const.seen, adj });
  // 冻住的星：保留到下下个敌方回合
  tough(S);
  endBoth(S);
  ok(S.const.lit[lit.slot] && S.const.lit[lit.slot].age === 1, "第一个敌方回合后还亮着（age 1）", S.const.lit[lit.slot]);
  endBoth(S);
  ok(!S.const.lit[lit.slot], "第二个敌方回合开始熄灭", S.const.lit[lit.slot]);
  ok(!S.const.lit.some(Boolean) ? J(S.const.seen) === J([ci]) : true, "星光灭了重新变暗：只剩中心显形", S.const.seen);
  // 中心亮起（引爆）→ 六颗全显形；连星把中心清掉后附近重新变暗
  {
    const T = p2State("B3", 13), et = boss(T, "jian"), tc = sidx("jian", "c");
    T.const.lit[sidx("jian", "o1")] = { by: "p1", age: 0 };
    et.marks.p1 = 2; touch(T);
    const [ud] = giveHand(T, "p2", ["pinShot"]);
    const rd = play(T, "p2", ud, et.id);
    const seens = rd.events.filter((x) => x.type === "constSeen").map((x) => x.seen.length);
    ok(seens.includes(7), "点亮中心：相邻六颗都显形", seens);
    const formed = rd.events.some((x) => x.type === "constForm");
    ok(formed || T.const.lit[tc], "（中心点亮或连成）", formed);
  }
  // 回放：seen 进呈现状态（开盘、点亮、显形都按事件推进）
  const R = mk("B3", 4), RS = R.state, rj = boss(RS, "jian");
  let shown = null; for (const x of R.events) shown = applyEvent(shown, x);
  for (const x of hurtEnemy(RS, rj, rj.hp + 5)) shown = applyEvent(shown, x);
  const [ru] = giveHand(RS, "p1", ["tA1"]);
  shown.players.p1.hand.push({ uid: ru, id: "tA1" });   // giveHand 是单测直接改状态，呈现状态同步补上
  for (const x of play(RS, "p1", ru, rj.id).events) shown = applyEvent(shown, x);
  ok(J(shown.const) === J(RS.const) && RS.const.seen.length > 1, "applyEvent 回放：seen 与真状态一致", [shown.const && shown.const.seen, RS.const.seen]);
}
{
  // 三个连星：冰棱（压制）/ 渊线（12 直接伤害）/ 双鱼（两人各抽 1）；破冰
  const S = p2State("B3", 5), e = boss(S, "jian"), L = S.const.lit, I = (id) => sidx("jian", id);
  L[I("o1")] = { by: "p1", age: 0 };
  e.marks.p1 = 2; touch(S);
  const [u] = giveHand(S, "p2", ["pinShot"]);   // 0 费引爆：点"爆"
  L[I("o2")] = { by: "p1", age: 0 };
  const r = play(S, "p2", u, e.id);
  ok(r.events.some((x) => x.type === "constForm" && x.shape === "icicle") && e.suppressed === 1, "冰棱：下一次深渊潮减半", e.suppressed);
  ok(!S.const.lit.some(Boolean) && J(S.const.seen) === J([I("c")]) && r.events.filter((x) => x.type === "constSeen").length >= 1, "冰棱连成清掉亮星 → 附近重新变暗（只剩中心）", S.const.seen);
  const S2 = p2State("B3", 6), e2 = boss(S2, "jian"), L2 = S2.const.lit, I2 = (id) => sidx("jian", id);
  L2[I2("o3")] = { by: "p1", age: 0 }; L2[I2("o6")] = { by: "p1", age: 0 };
  e2.marks.p1 = 2; touch(S2);
  const hp0 = e2.hp;
  const [u2] = giveHand(S2, "p2", ["pinShot"]);
  const r2 = play(S2, "p2", u2, e2.id);
  const fx = r2.events.filter((x) => x.type === "damage" && x.target === e2.id && x.kind === "direct");
  ok(r2.events.some((x) => x.type === "constForm" && x.shape === "abyssLine") && fx.some((x) => x.amount === 12), "渊线：渊心受 12 直接伤害", fx);
  const S3 = p2State("B3", 7), L3 = S3.const.lit, I3 = (id) => sidx("jian", id);
  L3[I3("o1")] = { by: "p1", age: 0 }; L3[I3("o2")] = { by: "p2", age: 0 }; L3[I3("o4")] = { by: "p1", age: 0 };
  const h1 = S3.players.p1.hand.length, h2 = S3.players.p2.hand.length;
  const [u3] = giveHand(S3, "p2", ["tA1"]);
  const r3 = play(S3, "p2", u3, boss(S3, "jian").id);
  ok(r3.events.some((x) => x.type === "constForm" && x.shape === "twinFish") && S3.players.p1.hand.length === h1 + 1 && S3.players.p2.hand.length === h2 + 1, "双鱼：两人各抽 1", [S3.players.p1.hand.length - h1, S3.players.p2.hand.length - h2]);
  // 破冰
  const S4 = p2State("B3", 8), e4 = boss(S4, "jian");
  ok(apply(S4, { type: "combo", pid: "p1", on: true }).reason === "comboLocked", "未解锁：拒绝");
  S4.const.formed = at3; S4.const.unlocked = true;
  e4.str = 2; const hp4 = e4.hp;
  apply(S4, { type: "combo", pid: "p1", on: true });
  const rc = apply(S4, { type: "combo", pid: "p2", on: true });
  const fire = rc.events.find((x) => x.type === "comboFire");
  ok(fire && fire.name === "破冰" && fire.dmg === Math.floor(e4.maxHp * pct3 * kmul(S4)) && e4.str === 0 && hp4 - e4.hp === fire.dmg, `破冰 = 阶段二最大生命 ${pct3 * 100}%、清力量`, fire);
}

/* ======================================================================
 * 守门者·千须
 * ====================================================================== */
section("千须：拖拽 / 吞噬 / 拉回来");
{
  const S = mk("B3b", 2).state, e = boss(S, "qianxu");
  ok(S.players.p1.drag === 0 && S.players.p2.drag === 0, "开场两人拖拽 0");
  tough(S);
  force(S, e, "tangle", "p1");
  endBoth(S);
  ok(S.players.p1.drag === 1, "缠须：命中的人拖拽 +1", S.players.p1.drag);
  force(S, e, "reel");
  endBoth(S);
  ok(S.players.p1.drag === 2, "收须：拖拽最多的人 +1", [S.players.p1.drag, S.players.p2.drag]);
  S.players.p1.drag = 3; touch(S);
  // 满 3：下一轮（敌方回合末定意图）换成吞噬并锁定
  force(S, e, "surge");
  endBoth(S);
  ok(e.intentId === "devour" && e.lock === "p1" && e.intent.charged && e.intent.target === "p1", "满 3 → 下一轮 ✦ 吞噬锁定他（提前一整回合可见）", e.intent);
  const dmg = e.intent.dmg;
  ok(dmg === ENEMIES.qianxu.moves.devour.dmg, "吞噬伤害 = 表里数", dmg);
  endBoth(S);
  ok(S.players.p1.drag === 0, "吞噬后清零", S.players.p1.drag);
  ok(e.intentId !== "devour" && !e.lock, "清零后回到循环、解除锁定", [e.intentId, e.lock]);
}
{
  // 拉回来：搭档给格挡 −1、自己给自己不算、每回合至多 −2；预览 pull
  const S = mk("B3b", 3).state;
  S.players.p1.drag = 3; touch(S);
  const [d1] = giveHand(S, "p1", ["defend"]);
  play(S, "p1", d1, null);
  ok(S.players.p1.drag === 3, "自己给自己格挡不算", S.players.p1.drag);
  const [a1, a2, a3] = giveHand(S, "p2", ["tAny", "tAny", "tAny"]);
  const pv = selectors.preview(S, { type: "playCard", pid: "p2", uid: a1, target: "p1" });
  ok(pv.p1 && pv.p1.pull === 1 && pv.p1.blockGain === 6, "预览：给搭档格挡 + 拉回 1 层（pull）", pv.p1);
  play(S, "p2", a1, "p1"); play(S, "p2", a2, "p1"); play(S, "p2", a3, "p1");
  ok(S.players.p1.drag === 3 - ACT3.pullCap, `每回合至多拉回 ${ACT3.pullCap} 层`, S.players.p1.drag);
  tough(S);
  force(S, boss(S, "qianxu"), "surge");   // 这一轮不加拖拽
  endBoth(S);
  const before = S.players.p1.drag;
  const [a4] = giveHand(S, "p2", ["tAny"]);
  S.players.p2.energy = 3;
  play(S, "p2", a4, "p1");
  ok(before === 3 - ACT3.pullCap && S.players.p1.drag === before - 1, "敌方回合结束重置：下一回合又能拉回", [before, S.players.p1.drag]);
  // 星魂之助（护佑）也算
  const S2 = mk("B3b", 4).state;
  S2.players.p2.drag = 2; S2.players.p1.hp = 0; S2.players.p1.down = true; touch(S2);
  apply(S2, { type: "soulAid", pid: "p1", kind: "guard", target: null });
  ok(S2.players.p2.drag === 1, "星魂之助的格挡也算拉回", S2.players.p2.drag);
}
section("千须：潮汐盘（各点两颗）/ 漩涡 / 断须");
{
  const S = p2State("B3b", 5), e = boss(S, "qianxu"), L = S.const.lit, I = (id) => sidx("qianxu", id);
  // 潮起 o1 o2 o3 + 中心：1P 点了 o1 o2，2P 点 o3 → 再由 1P 点中心就是 3 + 1，不让点（堵死）
  L[I("o1")] = { by: "p1", age: 0 }; L[I("o2")] = { by: "p1", age: 0 }; L[I("o3")] = { by: "p2", age: 0 };
  e.marks.p2 = 2; touch(S);
  const [u] = giveHand(S, "p1", ["pinShot"]);
  const r = play(S, "p1", u, e.id);
  ok(!r.events.some((x) => x.type === "constLight" && x.slot === I("c")), "3 + 1 会堵死：1P 不能点中心", r.events.filter((x) => x.type === "constLight"));
  e.marks.p1 = 2; e.detCount = 0; touch(S);
  const [u2] = giveHand(S, "p2", ["pinShot"]);
  const r2 = play(S, "p2", u2, e.id);
  ok(r2.events.some((x) => x.type === "constForm" && x.shape === "tideRise") && e.suppressed === 1, "2 + 2：潮起成立（压制）", r2.events.filter((x) => x.type.startsWith("const")).map((x) => x.type + (x.shape || x.slot)));
  // 漩涡 o1 o3 o4 o6 → 两人拖拽清零
  const S2 = p2State("B3b", 6), L2 = S2.const.lit, I2 = (id) => sidx("qianxu", id);
  S2.players.p1.drag = 2; S2.players.p2.drag = 1;
  L2[I2("o1")] = { by: "p1", age: 0 }; L2[I2("o3")] = { by: "p1", age: 0 }; L2[I2("o4")] = { by: "p2", age: 0 };
  const [u3] = giveHand(S2, "p2", ["tA2"]);
  const r3 = play(S2, "p2", u3, boss(S2, "qianxu").id);
  ok(r3.events.some((x) => x.type === "constForm" && x.shape === "whirl") && S2.players.p1.drag === 0 && S2.players.p2.drag === 0, "漩涡：两人拖拽清零", [S2.players.p1.drag, S2.players.p2.drag]);
  // 断须
  const S3 = p2State("B3b", 7), e3 = boss(S3, "qianxu");
  S3.players.p1.drag = 2; S3.const.formed = at3; S3.const.unlocked = true;
  const hp3 = e3.hp;
  apply(S3, { type: "combo", pid: "p1", on: true });
  const rc = apply(S3, { type: "combo", pid: "p2", on: true });
  const fire = rc.events.find((x) => x.type === "comboFire");
  ok(fire && fire.name === "断须" && S3.players.p1.drag === 0 && hp3 - e3.hp === Math.floor(e3.maxHp * pct3 * kmul(S3)), "断须：拖拽清零 + 按幕比例伤害", fire);
}

/* ======================================================================
 * 守门者·霜冠
 * ====================================================================== */
section("霜冠：霜痕 / 雪牙引爆 / 极夜 / 重新凝结");
{
  const S = mk("B3c", 2).state, hk = boss(S, "hawk3"), fang = () => S.enemies.find((x) => x.alive && x.key === "snowfang");
  ok(fang() && fang().part && fang().owner === hk.id, "开场雪牙在场（部件）");
  ok(S.players.p1.frost === 0 && S.players.p2.frost === 0, "开场霜痕 0");
  tough(S);
  force(S, hk, "frostBlade", "p1"); force(S, fang(), "bite", "p2");
  endBoth(S);
  const F = ENEMIES.hawk3.moves.frostBlade.frost;
  ok(S.players.p1.frost === Math.floor(F / 2), `霜刃刻 ${F}，到己方回合开始前减半`, S.players.p1.frost);
}
{
  // 自然流程（不手动定意图）：引擎定意图时霍克的 acted 还是上一轮的 true，雪牙也要把"霍克这一轮新定的霜刃"算进预计层数
  //（坑：只看 !acted 时引爆永远凑不够 2 层，模拟里 80 场 0 次引爆）
  const S = mk("B3c", 3).state;
  tough(S);
  let bursts = 0, okDmg = true;
  for (let t = 0; t < 12 && S.phase === "player"; t++) {
    const f = S.enemies.find((x) => x.alive && x.key === "snowfang");
    if (f && f.intentId === "burst") {
      bursts++;
      const want = ENEMIES.snowfang.moves.burst.dmgFn(f, S);
      if (!(f.intent && f.intent.dmg === want && want >= 4 * ACT3.frostBurstMin)) okDmg = false;
    }
    endBoth(S);
  }
  ok(bursts >= 1 && okDmg, "自然流程里雪牙会定引爆，意图 = 4 × 预计霜痕（≥ 2 层）", { bursts });
}
{
  // 引爆：意图阶段锁定预计最多的人；预计层数算上霍克还没出手的霜刃；出手不高于意图
  const S = mk("B3c", 3).state, hk = boss(S, "hawk3"), fg = S.enemies.find((x) => x.key === "snowfang");
  tough(S);
  S.players.p1.frost = 1;
  force(S, hk, "frostBlade", "p1");
  fg.step = ENEMIES.snowfang.loop.indexOf("burst"); fg.intentId = null;
  // 让雪牙按规则重定意图：走一次 pickMove（直接调定义，等价 planIntents 的那一步）
  const H = { S, players: () => [S.players.p1, S.players.p2], setStatus: (u, k, v) => { u[k] = v; } };
  const pm = ENEMIES.snowfang.pickMove(fg, H);
  fg.intentId = pm || ENEMIES.snowfang.loop[fg.step % 3]; fg.acted = false; touch(S);
  const proj = Math.min(ACT3.frostCap, 1 + ENEMIES.hawk3.moves.frostBlade.frost);
  ok(pm === "burst" && fg.lock === "p1" && fg.intent.dmg === ACT3.frostPer * proj, `引爆锁定 1P，预计 ${proj} 层（含霍克的霜刃）`, fg.intent);
  const shown = fg.intent.dmg, b0 = S.players.p1.hp + S.players.p1.block;
  const evs = endBoth(S);
  const hit = evs.filter((x) => x.type === "damage" && x.src === fg.id && x.target === "p1").reduce((s, x) => s + x.amount, 0);
  ok(hit === shown, "出手 = 意图（霍克的霜刃先刻上）", [hit, shown]);
  ok(S.players.p1.frost === 0, "引爆后清空霜痕", S.players.p1.frost);
  // 霍克的霜刃被挺身拉走：引爆只会更低（R1）
  const S2 = mk("B3c", 4).state, hk2 = boss(S2, "hawk3"), fg2 = S2.enemies.find((x) => x.key === "snowfang");
  tough(S2);
  S2.players.p1.frost = 1;
  force(S2, hk2, "frostBlade", "p1");
  fg2.step = 1; const H2 = { S: S2, players: () => [S2.players.p1, S2.players.p2], setStatus: (u, k, v) => { u[k] = v; } };
  fg2.intentId = ENEMIES.snowfang.pickMove(fg2, H2) || "bite"; fg2.acted = false; touch(S2);
  const shown2 = fg2.intent.dmg;
  S2.players.p2.taunt = 1; touch(S2);   // 2P 挺身：霜刃改打 2P
  const evs2 = endBoth(S2);
  const hit2 = evs2.filter((x) => x.type === "damage" && x.src === fg2.id).reduce((s, x) => s + x.amount, 0);
  ok(hit2 <= shown2, "霜刃被挺身拉走：引爆不高于意图（R1）", [hit2, shown2]);
  // 不足 2 层改撕咬
  const S3 = mk("B3c", 5).state, hk3 = boss(S3, "hawk3"), fg3 = S3.enemies.find((x) => x.key === "snowfang");
  force(S3, hk3, "iceShield");
  fg3.step = 1; const H3 = { S: S3, players: () => [S3.players.p1, S3.players.p2], setStatus: (u, k, v) => { u[k] = v; } };
  ok(ENEMIES.snowfang.pickMove(fg3, H3) === "bite", "预计不足 2 层：改撕咬");
  // 极夜那一轮雪牙嚎叫
  force(S3, hk3, "polarNight", "p1");
  ok(ENEMIES.snowfang.pickMove(fg3, H3) === "howl", "霍克出 ✦ 那一轮雪牙嚎叫");
  ok(hk3.intent.dmg === ENEMIES.hawk3.moves.polarNight.dmg, "雪牙在场：极夜全额", hk3.intent.dmg);
  hurtEnemy(S3, fg3, 999);
  ok(hk3.intent.dmg === Math.floor(ENEMIES.hawk3.moves.polarNight.dmg / 2), "雪牙不在：极夜减半（意图当场变）", hk3.intent.dmg);
  // 3 个敌方回合后重新凝结
  tough(S3);
  for (let i = 0; i < ACT3.fangRegrow - 1; i++) endBoth(S3);
  ok(!S3.enemies.some((x) => x.alive && x.key === "snowfang"), `${ACT3.fangRegrow - 1} 个敌方回合后还没回来`);
  const evR = endBoth(S3);
  ok(S3.enemies.some((x) => x.alive && x.key === "snowfang") && evR.some((x) => x.type === "spawn" && x.enemy.key === "snowfang"), `第 ${ACT3.fangRegrow} 个敌方回合重新凝结（spawn）`);
}
section("霜冠：转阶段 / 誓约盘（交替）/ 枪线 / 旧日誓约");
{
  const S = mk("B3c", 6).state, hk = boss(S, "hawk3");
  S.players.p1.frost = 2;
  hurtEnemy(S, hk, hk.hp + 3);
  ok(hk.phase === 2 && !S.enemies.some((x) => x.alive && x.key === "snowfang") && S.players.p1.frost === 0, "冰冠解冻：雪牙消散、霜痕清零");
  // 交替：冰弧 o1 — o2 — o3，1P 点了 o1 → 1P 不能点中间 o2
  const L = S.const.lit, I = (id) => sidx("hawk3", id);
  L[I("o1")] = { by: "p1", age: 0 };
  const [u] = giveHand(S, "p1", ["tA2"]);
  const r = play(S, "p1", u, hk.id);
  ok(!r.events.some((x) => x.type === "constLight" && x.slot === I("o2")), "中间和端点同色：不让点", r.events.filter((x) => x.type === "constLight"));
  S.const.lit = S.const.lit.map(() => null);
  S.const.lit[I("o1")] = { by: "p1", age: 0 }; S.const.lit[I("o2")] = { by: "p2", age: 0 };
  const [u2] = giveHand(S, "p1", ["tA1"]);
  const r2 = play(S, "p1", u2, hk.id);
  ok(r2.events.some((x) => x.type === "constForm" && x.shape === "iceArc") && hk.suppressed === 1, "A-B-A：冰弧成立（压制）", r2.events.filter((x) => x.type.startsWith("const")).map((x) => x.type));
  // 枪线 o2 — 中心 — o5：霍克失去全部格挡
  const S2 = p2State("B3c", 7), h2 = boss(S2, "hawk3"), L2 = S2.const.lit, I2 = (id) => sidx("hawk3", id);
  h2.block = 20; L2[I2("o2")] = { by: "p1", age: 0 }; L2[I2("o5")] = { by: "p1", age: 0 };
  h2.marks.p1 = 2; touch(S2);
  const [u3] = giveHand(S2, "p2", ["pinShot"]);
  const r3 = play(S2, "p2", u3, h2.id);
  ok(r3.events.some((x) => x.type === "constForm" && x.shape === "spearLine") && h2.block === 0 && r3.events.some((x) => x.type === "blockReset"), "枪线：霍克格挡清零（blockReset）", h2.block);
  // 旧日誓约
  const S3 = p2State("B3c", 8), h3 = boss(S3, "hawk3");
  S3.const.formed = at3; S3.const.unlocked = true; h3.str = 2;
  apply(S3, { type: "combo", pid: "p1", on: true });
  const rc = apply(S3, { type: "combo", pid: "p2", on: true });
  ok(rc.events.some((x) => x.type === "comboFire" && x.name === "旧日誓约") && h3.str === 0, "旧日誓约：清力量");
}

section("维迦的星屑（第三幕事件遗物，星位盘读）");
{
  const S0 = p2State("B3b", 9);
  ok(!("dust" in S0.const), "没人带星屑：盘上没有 dust 字段");
  const R = mk("B3b", 9, { sim: { startPhase2: true }, relics: { p1: ["vegaDust"] } });
  const S = R.state, e = boss(S, "qianxu");
  ok(S.const.dust && S.const.dust.p1 === 0 && S.const.dust.p2 === 0, "1P 带星屑：开盘建 dust 占位");
  let shown = null; for (const x of R.events) shown = applyEvent(shown, x);
  const [u1, u2] = giveHand(S, "p1", ["tA1", "tA1"]);
  shown.players.p1.hand.push({ uid: u1, id: "tA1" }, { uid: u2, id: "tA1" });
  const hint = selectors.starHint(S, "p1", u1);
  const r1 = play(S, "p1", u1, e.id);
  for (const x of r1.events) shown = applyEvent(shown, x);
  const L1 = r1.events.filter((x) => x.type === "constLight");
  ok(L1.length === 2 && L1[0].dustUsed && L1[1].cause === "dust" && L1[1].by === "p1", "第一颗星带出一颗相邻星（同色）", L1);
  ok(S.const.dust.p1 === 1, "用掉了（每人每场一次）", S.const.dust);
  const r2 = play(S, "p1", u2, e.id);
  for (const x of r2.events) shown = applyEvent(shown, x);
  ok(r2.events.filter((x) => x.type === "constLight").length <= 1, "第二张牌不再带", r2.events.filter((x) => x.type === "constLight"));
  ok(J(shown.const) === J(S.const), "回放：dust 与亮星一致", [shown.const, S.const]);
}

section("霜裔的星图（第三幕首领遗物 frostAtlas：constKeep 1，星位盘读）");
{
  // 霜冠誓约盘 keep 1：没遗物 → 第一个敌方回合就熄；带星图 → 多亮 1 个敌方回合
  ok(ENEMIES.hawk3.constellation.keep === 1 && ENEMIES.qianxu.constellation.keep === 2, "誓约盘 keep 1、潮汐盘 keep 2（潮水两拍）");
  const lightOne = (relics) => {
    const R = mk("B3c", 11, { sim: { startPhase2: true }, ...(relics ? { relics } : {}) });
    const S = R.state, e = boss(S, "hawk3");
    tough(S);
    const [u] = giveHand(S, "p1", ["tA1"]);
    const lit = play(S, "p1", u, e.id).events.find((x) => x.type === "constLight");
    return { S, R, slot: lit ? lit.slot : -1 };
  };
  const a = lightOne(null);
  endBoth(a.S);
  ok(a.slot >= 0 && !a.S.const.lit[a.slot], "没星图：第一个敌方回合熄灭", a.S.const.lit[a.slot]);
  const b = lightOne({ p2: ["frostAtlas"] });
  let shown = null; for (const x of b.R.events) shown = applyEvent(shown, x);
  const ev1 = endBoth(b.S);
  for (const x of ev1) shown = applyEvent(shown, x);
  ok(b.slot >= 0 && b.S.const.lit[b.slot] && b.S.const.lit[b.slot].age === 1, "2P 带星图（共享）：1P 点的星也多亮 1 个敌方回合", b.S.const.lit[b.slot]);
  endBoth(b.S);
  ok(!b.S.const.lit[b.slot], "第二个敌方回合熄灭", b.S.const.lit[b.slot]);
  // 缄的冻住的星（keep 2）+ 星图 → 3
  const S3 = p2State("B3", 12, { relics: { p1: ["frostAtlas"] } }), e3 = boss(S3, "jian");
  tough(S3);
  const [u3] = giveHand(S3, "p1", ["tA1"]);
  const l3 = play(S3, "p1", u3, e3.id).events.find((x) => x.type === "constLight");
  endBoth(S3); endBoth(S3);
  ok(l3 && S3.const.lit[l3.slot] && S3.const.lit[l3.slot].age === 2, "暗星盘 keep 2 + 星图 1：两个敌方回合后还亮着", l3 && S3.const.lit[l3.slot]);
  endBoth(S3);
  ok(l3 && !S3.const.lit[l3.slot], "第三个敌方回合熄灭");
}

/* ======================================================================
 * 随机合法指令对局
 * ====================================================================== */
const EF = ["hp", "maxHp", "block", "alive", "marks", "intent", "str", "weak", "vuln", "burn", "suppressed", "phase", "lock"];
const PF = ["hp", "block", "energy", "hand", "draw", "discard", "exhaust", "traps", "down", "ready", "str", "weak", "weakNext", "clog", "drag", "frost"];
function diff(shown, S) {
  const errs = [];
  for (const k of ["turn", "phase"]) if (shown[k] !== S[k]) errs.push(k);
  if (J(shown.const) !== J(S.const)) errs.push(`const ${J(shown.const)} ≠ ${J(S.const)}`);
  for (const pid of PIDS) for (const k of PF) if (J(shown.players[pid][k]) !== J(S.players[pid][k])) errs.push(`${pid}.${k}: ${J(shown.players[pid][k])} ≠ ${J(S.players[pid][k])}`);
  if (shown.enemies.length !== S.enemies.length) errs.push("enemies.length");
  S.enemies.forEach((e, i) => { const se = shown.enemies[i]; if (!se) return; for (const k of EF) if (J(se[k]) !== J(e[k])) errs.push(`${e.id}.${k}: ${J(se[k])} ≠ ${J(e[k])}`); if (J(e.intent) !== J(intentView(S, e))) errs.push(`${e.id}.intent 未补发`); });
  return errs;
}
function legal(S) {
  const out = [];
  for (const pid of PIDS) {
    const p = S.players[pid];
    if (p.ready) { out.push([0.15, { type: "unready", pid }]); continue; }
    for (const c of p.hand) {
      if (!selectors.canPlay(S, pid, c.uid).ok) continue;
      const t = selectors.cardTargets(S, pid, c.uid);
      if (t.kind === "trapOwner") for (const o of t.refs) out.push([3, { type: "setTrap", pid, uid: c.uid, owner: o }]);
      else if (t.kind === "enemy" || t.kind === "player") for (const ref of t.refs) out.push([6 / t.refs.length, { type: "playCard", pid, uid: c.uid, target: ref }]);
      else out.push([6, { type: "playCard", pid, uid: c.uid, target: null }]);
    }
    if (p.down && !p.soulAidUsed) out.push([2, { type: "soulAid", pid, kind: "guard", target: null }]);
    if (selectors.canRevive(S, pid).ok) out.push([4, { type: "revive", pid }]);
    { const cv = selectors.comboView(S, pid); if (cv && cv.ok) out.push([cv.on ? 0.4 : 3, { type: "combo", pid, on: !cv.on }]); }
    out.push([1.2, { type: "endTurn", pid }]);
  }
  return out;
}
const pickW = (list, r) => { let t = 0; for (const [w] of list) t += w; let x = rngNext(r) * t; for (const [w, c] of list) { x -= w; if (x < 0) return c; } return list[list.length - 1][1]; };
function fuzz(config, seed, maxCmds = 500) {
  const r = { s: seed >>> 0 };
  const { state: S, events: ev0 } = createBattle(JSON.parse(JSON.stringify(config)));
  let shown = null, err = null, mid = null;
  const step = (ev) => {
    if (!err && shown && ev.type === "status" && typeof ev.value === "number") {
      const u = ev.target === "p1" || ev.target === "p2" ? shown.players[ev.target] : shown.enemies.find((x) => x.id === ev.target);
      if (u && (u[ev.key] || 0) + ev.delta !== ev.value) err = `增量 ${ev.target}.${ev.key}: ${u[ev.key]} + ${ev.delta} ≠ ${ev.value}`;
    }
    shown = applyEvent(shown, ev);
  };
  for (const ev of ev0) step(ev);
  const log = [];
  for (let n = 0; n < maxCmds && S.phase === "player" && !err; n++) {
    if (n === 30) mid = { at: log.length, json: serialize(S) };
    for (const pid of PIDS) { const p = S.players[pid]; if (selectors.incoming(S, pid) !== (p.down ? 0 : incomingRule(S, p))) err = `incoming ${pid}`; }
    const cmd = pickW(legal(S), r);
    if (rngNext(r) < 0.1) {
      const bad = { ...cmd, pid: rngNext(r) < 0.5 ? "p3" : cmd.pid, uid: "c9999" };
      const s0 = checksum(S), res = apply(S, bad);
      log.push(bad);
      if (res.ok || checksum(S) !== s0) err = `坏指令改了状态 ${J(bad)}`;
      continue;
    }
    const pv = cmd.type === "playCard" ? selectors.preview(S, cmd) : null;
    const res = apply(S, cmd);
    log.push(cmd);
    if (!res.ok) { err = `合法指令被拒 ${J(cmd)} ${res.reason}`; break; }
    if (pv) {
      const act = {};
      const g = (k) => act[k] || (act[k] = { dmg: 0, hpLoss: 0, pull: 0 });
      for (const ev of res.events) {
        if (ev.type === "damage") { const o = g(ev.target); o.dmg += ev.amount; o.hpLoss += ev.hpLoss; }
        if (ev.type === "status" && ev.key === "drag" && ev.delta < 0 && (ev.target === "p1" || ev.target === "p2")) g(ev.target).pull -= ev.delta;
      }
      for (const k of Object.keys(act)) { const p = pv[k] || {}; if ((p.dmg || 0) !== act[k].dmg || (p.hpLoss || 0) !== act[k].hpLoss || (p.pull || 0) !== act[k].pull) err = `预览 ≠ 结算 ${J(cmd)} ${k} ${J(p)} vs ${J(act[k])}`; }
      for (const k of Object.keys(pv)) if (pv[k].parts && pv[k].parts.reduce((s, x) => s + x.v, 0) !== pv[k].dmg) err = `分解求和 ≠ 伤害 ${k}`;
    }
    for (const ev of res.events) step(ev);
    const d = diff(shown, S);
    if (d.length && !err) err = `回放 ${J(cmd)}：${d.slice(0, 3).join("；")}`;
  }
  return { S, log, err, mid };
}
section("随机合法指令对局：缄 / 千须 / 霜冠（阶段一开局、阶段二开局）");
{
  let n = 0, cmds = 0, fires = 0, seenCnt = 0;
  for (const enc of ["B3", "B3b", "B3c"]) for (const [seed, p2] of [[11, false], [12, false], [13, true], [14, true], [15, false]]) {
    const big = seed % 2 === 0;
    const config = { seed, enc, decks: big ? { p1: [...DECK, "tA1", "tA2", "tS1", "tS2", "tAny", "tBig"], p2: [...DECK, "tA2", "tS2", "tAny", "tAny", "tA1"] } : { p1: DECK, p2: DECK }, cardDefs: TC, ...(p2 ? { sim: { startPhase2: true } } : {}) };
    const f = fuzz(config, seed * 7919 + enc.length);
    n++; cmds += f.log.length; fires += f.S.stats.combo || 0; if (f.S.const && f.S.const.seen && f.S.const.seen.length > 1) seenCnt++;
    const tag = `${enc}/seed${seed}${p2 ? "/阶段二" : ""}`;
    ok(!f.err, `随机对局 ${tag}：回放 / 增量 / 预览 / incoming / 拒绝`, f.err);
    const a = createBattle(JSON.parse(JSON.stringify(config))), b = createBattle(JSON.parse(JSON.stringify(config)));
    const ea = [...a.events], eb = [...b.events];
    for (const c of f.log) { ea.push(...apply(a.state, c).events); eb.push(...apply(b.state, c).events); }
    ok(J(ea) === J(eb) && checksum(a.state) === checksum(f.S), `确定性 ${tag}`);
    if (f.mid) { const L = load(f.mid.json); for (const c of f.log.slice(f.mid.at)) apply(L, c); ok(checksum(L) === checksum(f.S), `load(serialize) 接着跑 ${tag}`); }
  }
  console.log(`  随机对局 ${n} 场、指令 ${cmds} 条、合体技发动 ${fires} 场、暗星盘显形过的 ${seenCnt} 场`);
  ok(cmds > 1500, "随机对局覆盖足够多的指令", cmds);
}

if (process.env.SELFCHECK === "1") ok(false, "SELFCHECK：故意失败一条");
console.log(`${fail ? "FAIL" : "PASS"} 第三幕首领单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
