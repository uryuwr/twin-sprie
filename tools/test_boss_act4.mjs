// 终幕首领单测（纯 node，不开浏览器、不占槽位，约 3 秒）：node tools/test_boss_act4.mjs
// 终幕首领规则程序岗 2026-11-21。数值一律从 ENEMIES / ACT4 / EXAMS / RULES / RELICS 现取，只把规则写死。覆盖：
//   遭遇与配置：guard4 = G4a / G4b / G4c、boss4 = B4（act 4、hint、生命 = 基础 × 1.4、合体技 22% / 各付 1）；battleConfig / createBattle 只在给了 echo 时才写（前三幕逐位不变）。
//   织机守卫·回响（G4a）：伊瑟回响（星盾 18、打穿 → ✦ 断经减半）/ 苍翼回响（经线扫后升空、单体减半、卷风后落地、✦ 断经落羽减半）/
//     孢冠回响（种孢囊 + 10 格挡、✦ 断经 20 + 4 / 孢囊）/ 被动按回响给 / 转阶段孢囊枯萎、落地 / 回响盘三连星压制 / 回响终章 22%。
//   星潮·无昼（G4b）：潮汐（第 1 回合退潮、每个敌方回合结束翻转）/ 退潮不减半、涨潮照常减半 / 涨潮引爆 ×1.5（预览分解）/
//     ✦ 吞没：涨潮里引爆层数合计 5 不减半、6 减半、退潮里的不算 / 潮位盘中心退潮关闭、涨潮开放（constGate、回放一致）。
//   梭长·考线者（G4c）：每回合亮题（1 → 6 → 1）/ 六道题各自正例与反例（一个人做全套不算）/ 合格锁定（之后条件变假也不撤）/
//     阶段一合格 → 颔首（不攻击、8 格挡、✦ 断线也取消）/ 阶段二合格 → 减半 / 有人倒下按存活者口径 / 经纬盘每回合只许指定图形。
//   经纬（B4）：经的双色刻印（各 2 层 → 断经减半；只刻一色 / 不是断经那一轮不算；回响也算；一人倒下只看存活者）→ 倒下生成纬·维迦（喘息、溢出结转）
//     → 独行者（+5 逐人显示，搭档给格挡 / 盖伏星 / 输送 / 引爆 / 挺身 立刻撤掉；自己给自己不算；有人倒下 / 霍克的口信不生效）、回忆两人各塞旧日回响、旧日回响牌
//     → 倒下生成织·经纬之心（喘息、结转、生成即开归途星图）→ 永久点亮 / 段效果（失去格挡、回 6、抽 2、+1 能量）/ 一次点亮成立多段 / 每段一生一次 /
//     经纬收束每段 −4 / 第 3 段解锁合体技 20%、四段全亮 25%（comboView 文案"现在放 N、等第 4 段放 M"）。
//   遗物：双股星丝 / 织星者的梭 / 经纬罗盘 / 老啾的齿轮 / 星径终点的信标；临时增益 星图碎屑 / 霍克的口信；fromAct 4 进池口径；REWARD 'guard'。
//   随机合法指令对局（三种回响、星潮、梭长、经纬三段、带全部终幕遗物）：回放（含新字段与星位盘）、增量自洽、预览 = 结算、incoming 两版一致、
//     R1（玩家回合里意图只会变好）、拒绝不改状态、确定性、load(serialize) 接着跑。
// 输出：每条 FAIL，最后一行汇总；有 FAIL 时退出码 1。SELFCHECK=1 故意造一条失败。
import { PIDS } from "../src/battle/contracts.js";
import { createBattle, apply, applyEvent, serialize, load, checksum, selectors, battleConfig, rollCardReward, relicPoolIds, relicAllowed, REWARD,
  STARTER_DECK, ENCOUNTERS, ENEMIES, RULES, RELICS, CARDS, KEYWORDS, hpCoefOf } from "../src/core/index.js";
import { incomingRule, intentView } from "../src/core/engine.js";
import { touch, rngNext, hurtEnemy } from "../src/core/simapi.js";
import { ACT4, EXAMS, HELP } from "../src/core/data/enemies_act4.js";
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
  tM1: { name: "测·刻一", cost: 1, dmg: 1, mark: 1 },
  tFeed: { name: "测·输送", cost: 1, energyAlly: 1 },
  tDraw: { name: "测·输抽", cost: 1, drawAlly: 1 },
  tTaunt: { name: "测·挺身", cost: 1, taunt: 1 },
};
const DECK = STARTER_DECK.p1;
const mk = (enc, seed = 1, extra = {}) => createBattle({ seed, enc, decks: { p1: DECK, p2: DECK }, cardDefs: TC, ...extra });
const mkList = (list, seed = 1, extra = {}) => createBattle({ seed, encDef: { tier: "boss", act: 4, list }, decks: { p1: DECK, p2: DECK }, cardDefs: TC, ...extra });
const p2State = (enc, seed = 1, extra = {}) => mk(enc, seed, { sim: { startPhase2: true }, ...extra }).state;
function giveHand(S, pid, ids) { const p = S.players[pid]; const add = ids.map((id) => ({ uid: "c" + S.nextUid++, id })); p.hand.push(...add); return add.map((c) => c.uid); }
const boss = (S, key) => S.enemies.find((e) => e.key === key && e.alive) || S.enemies.find((e) => e.key === key);
const endBoth = (S) => { const out = []; for (const pid of PIDS) if (S.phase === "player" && !S.players[pid].ready) out.push(...apply(S, { type: "endTurn", pid }).events); return out; };
const play = (S, pid, uid, target) => apply(S, { type: "playCard", pid, uid, target });
function force(S, e, move, tgt = null) { e.intentId = move; e.tgt = tgt; e.acted = false; e.chargeDmg = 0; touch(S); }
const sidx = (key, id) => ENEMIES[key].constellation.slots.findIndex((s) => s.id === id);
const tough = (S) => { for (const pid of PIDS) { S.players[pid].hp = 999; S.players[pid].maxHp = 999; } };
const energy = (S, n = 9) => { for (const pid of PIDS) S.players[pid].energy = n; };
const downP = (S, pid) => { const p = S.players[pid]; p.hp = 0; p.down = true; touch(S); };
const replayOk = (R, extraEvents) => { let sh = null; for (const x of R.events) sh = applyEvent(sh, x); for (const x of extraEvents) sh = applyEvent(sh, x); return sh; };

/* ======================================================================
 * 遭遇 / 配置
 * ====================================================================== */
section("遭遇：guard4 = 织机守卫 / 星潮 / 梭长，boss4 = 经纬；配置的 echo 只在给了才写");
{
  const g = Object.keys(ENCOUNTERS).filter((k) => ENCOUNTERS[k].pool === "guard4").sort();
  const b = Object.keys(ENCOUNTERS).filter((k) => ENCOUNTERS[k].pool === "boss4");
  ok(J(g) === J(["G4a", "G4b", "G4c"]) && J(b) === J(["B4"]), "guard4 / boss4 池", { g, b });
  for (const id of [...g, ...b]) { const E = ENCOUNTERS[id]; ok(E.tier === "boss" && E.act === 4 && E.hint && E.hint.length > 8 && !/undefined|NaN/.test(E.hint), `${id} act 4 / 有考点一句话`, E.hint); }
  for (const [id, key] of [["G4a", "loomGuard"], ["G4b", "starTide"], ["G4c", "shuttleLord"]]) {
    const d = ENEMIES[key], S = mk(id).state, e = boss(S, key);
    ok(e.maxHp === Math.round(d.hp[0] * RULES.hpMult * hpCoefOf(RULES, 4, "boss", key)) && d.hp[0] > 0 && d.phase2.hp > 0 && d.strCap === 2 && S.act === 4, `${id} 生命 ${d.hp[0]} / ${d.phase2.hp}（× ${RULES.hpMult} × 守关系数）、力量封顶 2、第 4 幕`, [e.maxHp, d.phase2.hp]);
    const c = d.constellation;
    ok(c.phase === 2 && c.combo.pct === 0.22 && c.combo.cost === 1 && c.shapes.some((sh) => !sh.slots.includes("c")), `${id} 阶段二星位盘：合体技 22%、各付 1、至少一个不过引爆位的连星`);
    const S2 = p2State(id), e2 = boss(S2, key);
    ok(S2.const && S2.const.src === key && e2.maxHp === Math.round(d.phase2.hp * RULES.hpMult * hpCoefOf(RULES, 4, "boss", key)), `${id} 阶段二开盘`, S2.const && S2.const.id);
  }
  ok(ENEMIES.warpLoom.hp[0] === 222 && ENEMIES.vegaWeft.hp[0] === 207 && ENEMIES.loomHeart.hp[0] === 222 && ENEMIES.loomHeart.strCap === 3, "经纬：经 222 / 维迦 207 / 织 222、织的力量封顶 3");
  ok(ENEMIES.warpLoom.moves.snapWarp.dmg === 30 && ENEMIES.warpLoom.moves.snapWarp.dmgFn({}, { rules: {} }) === 30 && ENEMIES.warpLoom.moves.snapWarp.dmgFn({}, { rules: { asc: { act4Snap: 4 } } }) === 34, "断经基础 30；终幕高进阶 dmgFn +4");
  ok(J(ENCOUNTERS.B4.phase2List) === J([["vegaWeft", 0]]) && J(ENCOUNTERS.B4.phase3List) === J([["loomHeart", 0]]) && J(ENCOUNTERS.G4a.echoes) === J(["B1", "B1b", "B1c"]), "B4 phase2List / phase3List、G4a echoes（静态检查扫三段 / 三变体）");
  // 配置：前三幕不写 echo
  const chars = { p1: "lutia", p2: "gunner" };
  const c0 = battleConfig({ enc: "B1", seed: 3, chars }), c1 = battleConfig({ enc: "G4a", seed: 3, chars, echo: "B1c" });
  ok(!("echo" in c0) && c1.echo === "B1c", "battleConfig：没给 echo 就没有这个键；给了就带上", [Object.keys(c0), c1.echo]);
  const S0 = createBattle(c0).state, S1 = createBattle(c1).state;
  ok(!("echo" in S0) && S1.echo === "B1c" && boss(S1, "loomGuard").echo === "B1c", "createBattle：没给 echo 状态里没有这个键（前三幕校验和逐位不变）；给了存进状态、织机守卫按它回响");
  ok(boss(mk("G4a").state, "loomGuard").echo === "B1", "缺省回响伊瑟（B1）");
  const keys = ["loomEcho", "echoShield", "echoWind", "echoFeather", "echoSpore", "tides", "tideEbb", "tideFlood", "tideDet", "tideSwallow", "examRule", "examOk", "examNod", "examHalf",
    "dualMark", "turnMarks", "dualHalf", "lonerRule", "loner", "pastEcho", "homeMap", "segs", "segMinus", "hp", ...EXAMS.map((x) => "exam" + x.n)];
  for (const k of keys) ok(KEYWORDS[k] && selectors.keyword(k).name !== "效果", `关键词 ${k} 有说明`);
}

/* ======================================================================
 * 织机守卫·回响
 * ====================================================================== */
section("织机守卫：伊瑟回响（星盾 → 断经减半）");
{
  const S = mk("G4a", 2).state, e = boss(S, "loomGuard");
  tough(S);
  ok(e.intent && e.intent.move === "warpSweep" && e.intent.target === "both", "回响伊瑟：第一招经线扫（全体）", e.intent);
  ok(J(selectors.passives(S, e.id).map((x) => x.key)) === J(["loomEcho", "echoShield"]), "被动：织机回响 + 星盾回响");
  force(S, e, "echoIse", "p1");
  endBoth(S);
  ok(e.block === ENEMIES.loomGuard.moves.echoIse.block && e.shieldUp && !e.shieldBroken, "回响·星盾：18 格挡、星盾立起", [e.block, e.shieldUp]);
  force(S, e, "snapIse", "p2");
  const full = ENEMIES.loomGuard.moves.snapIse.dmg;
  ok(e.intent.dmg === full && e.intent.charged, `✦ 断经 ${full}`, e.intent);
  const [u] = giveHand(S, "p1", ["tBig"]);
  play(S, "p1", u, e.id);
  ok(e.shieldBroken && e.intent.dmg === Math.floor(full / 2), "星盾被打穿：断经减半（意图当场变）", e.intent.dmg);
}
section("织机守卫：苍翼回响（经线扫后升空 / 单体减半 / 卷风后落地 / 断经落羽）");
{
  const R = mk("G4a", 3, { echo: "B1b" }), S = R.state, e = boss(S, "loomGuard");
  tough(S);
  ok(e.intentId === "warpSweepWing" && e.high === 0, "第一招换成乘风版经线扫", e.intentId);
  ok(J(selectors.passives(S, e.id).map((x) => x.key)) === J(["loomEcho", "echoWind", "echoFeather"]), "被动：乘风 / 落羽回响");
  endBoth(S);
  ok(e.high === 1 && e.intentId === "shuttle", "经线扫之后高空，下一招梭击", [e.high, e.intentId]);
  const [u] = giveHand(S, "p1", ["tBig"]);
  const r = play(S, "p1", u, e.id);
  const d = r.events.filter((x) => x.type === "damage" && x.target === e.id).reduce((s, x) => s + x.amount, 0);
  ok(d === Math.floor(TC.tBig.dmg / 2), "高空：单体攻击牌每段减半", d);
  endBoth(S);
  ok(e.intentId === "echoWing", "第三招回响·卷风", e.intentId);
  endBoth(S);
  ok(e.high === 0 && e.intentId === "snapWing" && e.intent.charged, "卷风后落地；✦ 断经（落羽版）", [e.high, e.intentId]);
  const t = e.intent.target, full = ENEMIES.loomGuard.moves.snapWing.dmg;
  ok(e.intent.dmg === full, "身前没有伏星：全额", e.intent.dmg);
  const other = t === "p1" ? "p2" : "p1";
  const [g] = giveHand(S, other, ["guardStar"]);
  apply(S, { type: "setTrap", pid: other, uid: g, owner: t });
  ok(e.intent.dmg === Math.floor(full / 2), "给被点名的人盖伏星：断经减半（落羽）", e.intent.dmg);
}
section("织机守卫：孢冠回响（种孢囊 / 断经 20 + 4 每孢囊 / 转阶段枯萎）");
{
  const S = mk("G4a", 4, { echo: "B1c" }).state, e = boss(S, "loomGuard");
  tough(S);
  S.players.p2.hp = 500;   // 生命比例：1P 999/999 > 2P → 种给 1P
  force(S, e, "echoSpore");
  const ev = endBoth(S);
  const pods = S.enemies.filter((x) => x.alive && x.key === "sporePod");
  ok(pods.length === 1 && pods[0].owner === e.id && pods[0].host === "p1" && ev.some((x) => x.type === "spawn" && x.enemy.key === "sporePod"), "回响·孢丝：给生命比例高的 1P 种孢囊", pods.map((x) => x.host));
  ok(e.block >= ENEMIES.loomGuard.moves.echoSpore.block, "回响·孢丝 + 10 格挡", e.block);
  force(S, e, "snapSpore", "p1");
  const M = ENEMIES.loomGuard.moves.snapSpore;
  ok(e.intent.dmg === M.dmg + M.per && e.intent.charged, `✦ 断经 ${M.dmg} + ${M.per} × 1 孢囊`, e.intent.dmg);
  hurtEnemy(S, pods[0], 999);
  ok(e.intent.dmg === M.dmg, "打掉孢囊：断经降回 20（意图当场变）", e.intent.dmg);
  // 两个孢囊 → 封顶 28
  force(S, e, "echoSpore"); endBoth(S); force(S, e, "echoSpore"); endBoth(S);
  force(S, e, "snapSpore", "p1");
  ok(S.enemies.filter((x) => x.alive && x.key === "sporePod").length === 2 && e.intent.dmg === Math.min(M.cap, M.dmg + 2 * M.per), "两个孢囊：28（封顶）", e.intent.dmg);
  hurtEnemy(S, e, e.hp + 3);
  ok(e.phase === 2 && !S.enemies.some((x) => x.alive && x.key === "sporePod") && S.const && S.const.id === "echoBoard", "转阶段：孢囊枯萎、开回响盘");
}
section("织机守卫：回响盘三连星 / 回响终章");
{
  const S = p2State("G4a", 5), e = boss(S, "loomGuard"), L = S.const.lit, I = (id) => sidx("loomGuard", id);
  L[I("o1")] = { by: "p1", age: 0 }; L[I("o2")] = { by: "p2", age: 0 };
  const [u] = giveHand(S, "p1", ["tA1"]);
  const r = play(S, "p1", u, e.id);
  ok(r.events.some((x) => x.type === "constForm" && x.shape === "echoCuilan") && e.suppressed === 1, "翠澜回响：下一次织潮减半", e.suppressed);
  force(S, e, "weaveTide");
  ok(e.intent.dmg === Math.floor(ENEMIES.loomGuard.moves.weaveTide.dmg / 2), "织潮被压：减半", e.intent.dmg);
  S.const.formed = RULES.comboAt[4]; S.const.unlocked = true;
  const hp0 = e.hp;
  apply(S, { type: "combo", pid: "p1", on: true });
  const rc = apply(S, { type: "combo", pid: "p2", on: true });
  const fire = rc.events.find((x) => x.type === "comboFire");
  ok(fire && fire.name === "回响终章" && fire.dmg === Math.floor(e.maxHp * 0.22 * kmul(S)) && hp0 - e.hp === fire.dmg, "回响终章 = 阶段二最大生命 22%", fire);
}

/* ======================================================================
 * 星潮·无昼
 * ====================================================================== */
section("星潮：潮汐翻转 / 退潮不减半 / 涨潮 ×1.5 / 吞没");
{
  const S = mk("G4b", 2).state, e = boss(S, "starTide");
  tough(S);
  ok(e.tide === "ebb" && selectors.statusList(S, e.id).some((x) => x.key === "tideEbb"), "第 1 个己方回合退潮（状态行显示退潮）");
  ok(e.intentId === "tideBlade", "退潮之后出潮刃", e.intentId);
  e.marks.p1 = 4; e.marks.p2 = 3; touch(S);
  endBoth(S);
  ok(e.tide === "flood" && e.marks.p1 === 4 && e.marks.p2 === 3, "退潮回合：星痕在敌人出手前不减半；之后翻成涨潮", [e.tide, e.marks]);
  ok(e.intentId === "waveSlam", "涨潮之后浪拍", e.intentId);
  endBoth(S);
  ok(e.tide === "ebb" && e.marks.p1 === 2 && e.marks.p2 === 1, "涨潮回合：照常减半", [e.tide, e.marks]);
  endBoth(S);
  ok(e.tide === "flood" && e.intentId === "swallow" && e.intent.charged && e.intent.dmg === ENEMIES.starTide.moves.swallow.dmg, "第 4 个敌方回合（涨潮之后）：✦ 潮汐吞没", [e.tide, e.intentId]);
}
{
  // 涨潮 ×1.5（预览分解）vs 退潮
  const det = (tide) => {
    const S = mk("G4b", 6).state, e = boss(S, "starTide");
    e.tide = tide; e.marks.p2 = 4; touch(S);
    const [u] = giveHand(S, "p1", ["pinShot"]);
    const pv = selectors.preview(S, { type: "playCard", pid: "p1", uid: u, target: e.id })[e.id];
    const r = play(S, "p1", u, e.id);
    return { pv, amt: r.events.filter((x) => x.type === "damage" && x.target === e.id).reduce((s, x) => s + x.amount, 0) };
  };
  const a = det("ebb"), b = det("flood"), base = CARDS.pinShot.dmg, per = CARDS.pinShot.det;
  ok(a.amt === base + 4 * per && b.amt === base + Math.floor(4 * per * ACT4.floodPct / 100), `引爆 4 层：退潮 ${base + 4 * per}、涨潮 ${base + Math.floor(4 * per * 1.5)}`, [a.amt, b.amt]);
  ok(b.pv.dmg === b.amt && b.pv.parts.some((x) => x.k === "detPct" && /涨潮 ×1.5/.test(x.label)) && b.pv.parts.reduce((s, x) => s + x.v, 0) === b.pv.dmg, "预览 = 结算，分解里有「涨潮 ×1.5」且求和一致", b.pv.parts);
}
{
  // 吞没：涨潮里引爆层数合计 5 不减半、6 减半；退潮里的不算
  const S = mk("G4b", 7).state, e = boss(S, "starTide");
  tough(S);
  e.tide = "flood"; force(S, e, "swallow", "p1");
  const full = ENEMIES.starTide.moves.swallow.dmg;
  e.marks.p2 = 5; touch(S);
  const [u1, u2] = giveHand(S, "p1", ["pinShot", "pinShot"]);
  play(S, "p1", u1, e.id);
  ok(e.tideDet === 5 && e.intent.dmg === full, "涨潮里引爆 5 层：不减半（边界）", [e.tideDet, e.intent.dmg]);
  e.marks.p2 = 1; touch(S);
  play(S, "p1", u2, e.id);
  ok(e.tideDet === ACT4.swallowAt && e.intent.dmg === Math.floor(full / 2), `合计 ${ACT4.swallowAt} 层：吞没减半（意图当场变）`, [e.tideDet, e.intent.dmg]);
  const S2 = mk("G4b", 8).state, e2 = boss(S2, "starTide");
  e2.tide = "ebb"; force(S2, e2, "swallow", "p1");
  e2.marks.p2 = 6; touch(S2);
  const [u3] = giveHand(S2, "p1", ["pinShot"]);
  play(S2, "p1", u3, e2.id);
  ok(!e2.tideDet && e2.intent.dmg === full, "退潮里的引爆不算吞没进度", [e2.tideDet, e2.intent.dmg]);
}
section("星潮：潮位盘（中心只在涨潮开放）");
{
  const R = mk("G4b", 9, { sim: { startPhase2: true } }), S = R.state, e = boss(S, "starTide"), ci = sidx("starTide", "c");
  tough(S);
  ok(e.tide === "ebb" && J(S.const.closed) === J([ci]), "退潮：中心关闭", S.const.closed);
  const v = selectors.constellationView(S);
  ok(v.gate && v.slots[ci].closed === true && v.slots[0].closed === false, "视图：closed 逐颗给出");
  e.marks.p2 = 2; touch(S);
  const [u] = giveHand(S, "p1", ["pinShot"]);
  const r = play(S, "p1", u, e.id);
  ok(!r.events.some((x) => x.type === "constLight" && x.slot === ci), "退潮里引爆也点不亮中心");
  const ev = endBoth(S);
  ok(e.tide === "flood" && J(S.const.closed) === J([]) && ev.some((x) => x.type === "constGate" && J(x.closed) === "[]"), "涨潮：中心开放（constGate 全量）", S.const.closed);
  e.marks.p2 = 2; touch(S);
  const [u2] = giveHand(S, "p1", ["pinShot"]);
  const r2 = play(S, "p1", u2, e.id);
  ok(r2.events.some((x) => x.type === "constLight" && x.slot === ci), "涨潮里引爆点亮中心");
  const sh = replayOk(R, [...r.events, ...ev, ...r2.events]);
  ok(J(sh.const) === J(S.const), "applyEvent 回放：closed / lit 与真状态一致", [sh.const, S.const]);
}

/* ======================================================================
 * 梭长·考线者
 * ====================================================================== */
section("梭长：亮题轮换 / 六道题正反例 / 锁定 / 颔首");
{
  const S = mk("G4c", 2).state, e = boss(S, "shuttleLord");
  tough(S);
  ok(e.exam === 1 && !e.examOk && selectors.statusList(S, e.id).some((x) => x.key === "exam1"), "第 1 个己方回合亮第 1 题（状态行 exam1）");
  for (let i = 0; i < 6; i++) endBoth(S);
  ok(e.exam === 1, "6 题轮换一圈回到第 1 题", e.exam);
}
const examCase = (n, act, seed = 3) => {
  const S = mk("G4c", seed).state, e = boss(S, "shuttleLord");
  tough(S); energy(S);
  e.exam = n; e.examOk = 0; force(S, e, "warpLine", "p1");
  const before = e.intent.dmg;
  const res = act(S, e);
  return { S, e, before, res };
};
{
  // ① 两人都引爆过对方的星痕
  const c1 = examCase(1, (S, e) => {
    e.marks.p1 = 2; e.marks.p2 = 2; touch(S);
    const [a] = giveHand(S, "p1", ["pinShot"]); play(S, "p1", a, e.id);
    const mid = e.examOk;
    const [b] = giveHand(S, "p2", ["pinShot"]); play(S, "p2", b, e.id);
    return mid;
  });
  ok(!c1.res && c1.e.examOk === 1, "题①：只有一人引爆不算，两人都引爆才合格");
  ok(c1.e.intent.move === "nod" && !c1.e.intent.dmg && c1.e.intent.block === ACT4.nodBlock && c1.before > 0, "阶段一合格：这一轮改成颔首（不攻击、8 格挡；R1 只会变好）", c1.e.intent);
  // 一个人做全套不算（1P 自己引爆两次）
  const c1b = examCase(1, (S, e) => { e.marks.p2 = 2; touch(S); const [a, b] = giveHand(S, "p1", ["pinShot", "pinShot"]); play(S, "p1", a, e.id); e.marks.p2 = 2; touch(S); play(S, "p1", b, e.id); return 0; });
  ok(!c1b.e.examOk, "题①反例：同一个人引爆两次不算");
  // ② 两人都给对方盖过伏星或给过格挡
  const c2 = examCase(2, (S) => { const [a] = giveHand(S, "p1", ["tAny"]); play(S, "p1", a, "p2"); const [g] = giveHand(S, "p2", ["guardStar"]); apply(S, { type: "setTrap", pid: "p2", uid: g, owner: "p1" }); return 0; });
  ok(c2.e.examOk === 1, "题②：一人给格挡、一人给盖伏星 → 合格");
  const c2b = examCase(2, (S) => { const [a] = giveHand(S, "p1", ["tAny"]); play(S, "p1", a, "p2"); const [b] = giveHand(S, "p2", ["tAny"]); play(S, "p2", b, "p2"); return 0; });
  ok(!c2b.e.examOk, "题②反例：2P 给自己格挡不算");
  // ③ 它身上两色星痕各 ≥ 2
  const c3 = examCase(3, (S, e) => { const [a] = giveHand(S, "p1", ["starMark"]); play(S, "p1", a, e.id); const m = e.examOk; const [b] = giveHand(S, "p2", ["starMark"]); play(S, "p2", b, e.id); return m; });
  ok(!c3.res && c3.e.examOk === 1, `题③：只有一色不算，两色各 ≥ ${ACT4.examMarks} 合格`);
  // ④ 两人打出的牌数相同（各 ≥ 2）+ 锁定
  const c4 = examCase(4, (S) => {
    const [a, b, c] = giveHand(S, "p1", ["tS1", "tS1", "tS1"]); const [d, f] = giveHand(S, "p2", ["tS1", "tS1"]);
    play(S, "p1", a, null); play(S, "p2", d, null);
    const m1 = S.enemies.find((x) => x.key === "shuttleLord").examOk;   // 各 1 张：不够 2 张
    play(S, "p1", b, null); const m2 = S.enemies.find((x) => x.key === "shuttleLord").examOk;   // 2 : 1
    play(S, "p2", f, null); const m3 = S.enemies.find((x) => x.key === "shuttleLord").examOk;   // 2 : 2 → 合格
    play(S, "p1", c, null);   // 3 : 2：条件变假
    return [m1, m2, m3];
  });
  ok(J(c4.res) === J([0, 0, 1]) && c4.e.examOk === 1, "题④：1:1 / 2:1 不算，2:2 合格；之后 3:2 也不撤（锁定）", c4.res);
  // ⑤ 两人都打出过攻击牌
  const c5 = examCase(5, (S, e) => { const [a] = giveHand(S, "p1", ["tA1"]); play(S, "p1", a, e.id); const m = e.examOk; const [b] = giveHand(S, "p2", ["tA1"]); play(S, "p2", b, e.id); return m; });
  ok(!c5.res && c5.e.examOk === 1, "题⑤：两人都打出攻击牌才合格");
  // ⑥ 两人打出的牌费用合计 ≥ 8
  const c6 = examCase(6, (S) => {
    const ps = giveHand(S, "p1", ["tS2", "tS2"]), qs = giveHand(S, "p2", ["tS2", "tS1", "tS1"]);
    for (const u of ps) play(S, "p1", u, null);
    play(S, "p2", qs[0], null); play(S, "p2", qs[1], null);
    const m = S.enemies.find((x) => x.key === "shuttleLord").examOk;   // 4 + 3 = 7
    play(S, "p2", qs[2], null);   // 8
    return m;
  });
  ok(!c6.res && c6.e.examOk === 1, `题⑥：合计 7 不算、${ACT4.examSpent} 合格`);
  // 合格后的颔首真的出手：不攻击、+8 格挡
  const S = c5.S, e = c5.e, hp0 = S.players.p1.hp;
  const ev = endBoth(S);
  ok(!ev.some((x) => x.type === "damage" && x.src === e.id) && e.block === ACT4.nodBlock && S.players.p1.hp === hp0, "颔首：没有伤害，获得 8 格挡", e.block);
  ok(e.exam === 6 && !e.examOk, "新回合：亮下一题、合格清零", [e.exam, e.examOk]);
}
{
  // ✦ 断线也取消
  const S = mk("G4c", 4).state, e = boss(S, "shuttleLord");
  tough(S); energy(S);
  e.exam = 5; force(S, e, "breakLine", "p2");
  ok(e.intent.charged && e.intent.dmg === ENEMIES.shuttleLord.moves.breakLine.dmg, "✦ 断线");
  const [a] = giveHand(S, "p1", ["tA1"]), [b] = giveHand(S, "p2", ["tA1"]);
  play(S, "p1", a, e.id); play(S, "p2", b, e.id);
  ok(e.intent.move === "nod" && !e.intent.charged, "合格：✦ 断线也换成颔首");
}
{
  // 有人倒下：存活者自己满足即可
  const S = mk("G4c", 5).state, e = boss(S, "shuttleLord");
  tough(S); energy(S);
  downP(S, "p2");
  e.exam = 5; force(S, e, "warpLine", "p1");
  const [a] = giveHand(S, "p1", ["tA1"]); play(S, "p1", a, e.id);
  ok(e.examOk === 1, "2P 倒下：题⑤ 1P 自己打出攻击牌就合格（R8②）");
  const S2 = mk("G4c", 6).state, e2 = boss(S2, "shuttleLord");
  tough(S2); energy(S2); downP(S2, "p1");
  e2.exam = 3; force(S2, e2, "warpLine", "p2");
  const [b] = giveHand(S2, "p2", ["starMark"]); play(S2, "p2", b, e2.id);
  ok(e2.examOk === 1, "1P 倒下：题③ 只看存活者那一色");
  const S3 = mk("G4c", 7).state, e3 = boss(S3, "shuttleLord");
  tough(S3); energy(S3); downP(S3, "p2");
  e3.exam = 6; force(S3, e3, "warpLine", "p1");
  const us = giveHand(S3, "p1", ["tS2", "tS1"]);
  play(S3, "p1", us[0], null); const m = e3.examOk; play(S3, "p1", us[1], null);
  ok(!m && e3.examOk === 1, `2P 倒下：题⑥ 存活者自己实付 ≥ ${ACT4.examSpentSolo}`);
}
section("梭长：阶段二合格减半 / 经纬盘指定图形轮换");
{
  const R = mk("G4c", 8, { sim: { startPhase2: true } }), S = R.state, e = boss(S, "shuttleLord");
  tough(S); energy(S);
  e.exam = 5; force(S, e, "finalExam", "p1");
  const full = ENEMIES.shuttleLord.moves.finalExam.dmg;
  ok(e.intent.dmg === full, "阶段二终考全额");
  const [a] = giveHand(S, "p1", ["tA1"]), [b] = giveHand(S, "p2", ["tA1"]);
  play(S, "p1", a, e.id); play(S, "p2", b, e.id);
  ok(e.examOk === 1 && e.intent.move === "finalExam" && e.intent.dmg === Math.floor(full / 2), "阶段二合格：这一轮出招减半（不换招）", e.intent);
  ok(S.const.only === "warp", "经纬盘开盘：本回合只许「经」", S.const.only);
  const v = selectors.constellationView(S);
  ok(v.only === "warp" && v.shapes.find((x) => x.id === "warp").only && !v.shapes.find((x) => x.id === "weft").only, "视图：指定图形");
  // 指定经时，纬补满也不成立
  S.const.lit = S.const.lit.map(() => null);
  const L = S.const.lit, I = (id) => sidx("shuttleLord", id);
  L[I("o2")] = { by: "p2", age: 0 }; L[I("o4")] = { by: "p1", age: 0 }; L[I("o5")] = { by: "p2", age: 0 };   // 2 费星位只剩 o6
  const [c] = giveHand(S, "p1", ["tA2"]);
  const pv = selectors.starPreview(S, { type: "playCard", pid: "p1", uid: c, target: e.id });
  const r = play(S, "p1", c, e.id);
  ok(!r.events.some((x) => x.type === "constForm") && pv && !pv.forms.length, "指定的是经：纬补满也不成立（预览一致）", r.events.filter((x) => x.type.startsWith("const")));
  const ev1 = endBoth(S);
  ok(S.const.only === "weft" && ev1.some((x) => x.type === "constGate" && x.only === "weft"), "下一回合：纬", S.const.only);
  const ev2 = endBoth(S);
  ok(S.const.only === "knot", "再下一回合：结", S.const.only);
  const ev3 = endBoth(S);
  ok(S.const.only === "warp", "轮回经");
  const sh = replayOk(R, [...r.events, ...ev1, ...ev2, ...ev3]);
  ok(sh.const.only === S.const.only && sh.const.cyc === S.const.cyc, "applyEvent 回放：only / cyc 与真状态一致", [sh.const, S.const]);
}

/* ======================================================================
 * 经纬：经 → 纬·维迦 → 织·经纬之心
 * ====================================================================== */
section("经：双色刻印减半");
{
  const S = mk("B4", 2).state, e = boss(S, "warpLoom");
  tough(S); energy(S);
  force(S, e, "snapWarp", "p1");
  const full = ENEMIES.warpLoom.moves.snapWarp.dmg;
  ok(e.intent.dmg === full && e.intent.charged, `✦ 断经 ${full}`);
  const [a] = giveHand(S, "p1", ["starMark"]); play(S, "p1", a, e.id);
  ok(e.turnMarks === 1 && !e.dualHalf && e.intent.dmg === full, "只刻一色：不减半（进度 1）", [e.turnMarks, e.intent.dmg]);
  const [b] = giveHand(S, "p2", ["tM1"]); play(S, "p2", b, e.id);
  ok(e.turnMarks === 1 && e.intent.dmg === full, "另一色只刻 1 层：不减半（边界）");
  const [c] = giveHand(S, "p2", ["tM1"]); play(S, "p2", c, e.id);
  ok(e.turnMarks === 2 && e.dualHalf === 1 && e.intent.dmg === Math.floor(full / 2), "两色各 ≥ 2：断经减半（意图当场变）", e.intent.dmg);
  endBoth(S);
  ok(!e.dualHalf && !e.turnMarks && e.tmk.p1 === 0, "敌方回合结束清零");
  // 不是断经那一轮不算
  force(S, e, "warpSweep");
  const [d, f] = [giveHand(S, "p1", ["starMark"])[0], giveHand(S, "p2", ["starMark"])[0]];
  play(S, "p1", d, e.id); play(S, "p2", f, e.id);
  ok(!e.turnMarks && !e.dualHalf, "这一轮不是断经：不计", e.turnMarks);
}
{
  // 回响也算刻下；一人倒下只看存活者
  const S = mk("B4", 3).state, e = boss(S, "warpLoom");
  tough(S); energy(S);
  force(S, e, "snapWarp", "p1");
  e.marks.p2 = 1; touch(S);
  const [a] = giveHand(S, "p1", ["pinShot"]); play(S, "p1", a, e.id);
  ok(e.tmk.p1 === RULES.echo, "引爆留下的回响也算 1P 刻下", e.tmk);
  const S2 = mk("B4", 4).state, e2 = boss(S2, "warpLoom");
  tough(S2); energy(S2); downP(S2, "p2");
  force(S2, e2, "snapWarp", "p1");
  const [b] = giveHand(S2, "p1", ["starMark"]); play(S2, "p1", b, e2.id);
  ok(e2.dualHalf === 1 && e2.intent.dmg === Math.floor(Math.floor(ENEMIES.warpLoom.moves.snapWarp.dmg * RULES.downMult) / 2) || (e2.dualHalf === 1 && e2.intent.dmg < ENEMIES.warpLoom.moves.snapWarp.dmg * RULES.downMult), "2P 倒下：只看 1P 那一色（各 2 层即减半）", [e2.dualHalf, e2.intent.dmg]);
}
section("经纬三段：倒下生成下一段（喘息、溢出结转、归途星图开盘）");
{
  const R = mk("B4", 5), S = R.state, w = boss(S, "warpLoom");
  const ev1 = hurtEnemy(S, w, w.hp + 10);
  const v = boss(S, "vegaWeft");
  ok(!w.alive && v && v.alive && v.hp === v.maxHp - 10 && v.intentId === "awaken" && v.transition && S.phase === "player", "经倒下：生成纬·维迦（溢出 10 结转、喘息）", [v && v.hp, v && v.maxHp, v && v.intentId]);
  ok(v.intent && v.intent.move === "awaken" && !v.intent.dmg, "维迦登场先喘息（不攻击，R7）");
  const ev2 = hurtEnemy(S, v, v.hp + 7);
  const h = boss(S, "loomHeart");
  ok(!v.alive && h && h.hp === h.maxHp - 7 && h.intentId === "awaken" && S.const && S.const.id === "homeMap" && S.const.eid === h.id, "维迦倒下：生成织·经纬之心（结转 7、喘息、生成即开归途星图）", [h && h.hp, S.const && S.const.id]);
  ok(J(S.const.perm) === "[]" && J(S.const.segs) === "[]", "归途星图：perm / segs 占位");
  const sh = replayOk(R, [...ev1, ...ev2]);
  ok(J(sh.const) === J(S.const) && sh.enemies.length === S.enemies.length, "applyEvent 回放：三段生成与开盘一致");
  tough(S);
  endBoth(S);
  ok(h.intentId === "converge" && !h.transition, "喘息一回合后进入循环（经纬收束）", h.intentId);
}
section("纬·维迦：独行者 / 回忆 / 旧日回响");
{
  const lone = (setup, relics) => {
    const S = mkList([["vegaWeft", 0]], 2, relics ? { relics } : {}).state, e = boss(S, "vegaWeft");
    tough(S); energy(S);
    force(S, e, "starSword", "p1");
    const before = { dmg: e.intent.dmg, extra: (e.intent.extra || []).slice() };
    if (setup) setup(S, e);
    return { S, e, before, after: e.intent };
  };
  const base = ENEMIES.vegaWeft.moves.starSword.dmg;
  const a = lone(null);
  ok(a.before.dmg === base + ACT4.lonerPlus && a.before.extra.includes("loner"), `没人帮：星剑 ${base} + 孤立 ${ACT4.lonerPlus}（意图附带 loner）`, a.before);
  ok(incomingRule(a.S, a.S.players.p1) === base + ACT4.lonerPlus, "规则版预计受伤同口径");
  const cases = [
    ["给格挡", (S) => { const [u] = giveHand(S, "p2", ["tAny"]); play(S, "p2", u, "p1"); }, HELP.block],
    ["盖伏星", (S) => { const [u] = giveHand(S, "p2", ["guardStar"]); apply(S, { type: "setTrap", pid: "p2", uid: u, owner: "p1" }); }, HELP.trap],
    ["输送能量", (S) => { const [u] = giveHand(S, "p2", ["tFeed"]); play(S, "p2", u, null); }, HELP.feed],
    ["输送抽牌", (S) => { const [u] = giveHand(S, "p2", ["tDraw"]); play(S, "p2", u, null); }, HELP.feed],
    ["引爆他的星痕", (S, e) => { e.marks.p1 = 2; touch(S); const [u] = giveHand(S, "p2", ["pinShot"]); play(S, "p2", u, e.id); }, HELP.det],
  ];
  for (const [n, f, bit] of cases) {
    const c = lone(f);
    ok(c.after.dmg === base && !(c.after.extra || []).includes("loner") && (c.S.players.p1.tc.helped & bit), `搭档${n}：孤立立刻撤掉（意图降回 ${base}）`, c.after);
  }
  const t = lone((S) => { const [u] = giveHand(S, "p2", ["tTaunt"]); play(S, "p2", u, null); });
  ok((t.S.players.p1.tc.helped & HELP.taunt) && t.after.target === "p2" && t.after.redir === "taunt", "搭档挺身：算帮了 1P（这一击改打 2P，2P 自己没被帮仍吃孤立）", t.after);
  const self = lone((S) => { const [u] = giveHand(S, "p1", ["defend"]); play(S, "p1", u, null); });
  ok(self.after.dmg === base + ACT4.lonerPlus, "自己给自己格挡不算帮助", self.after.dmg);
  const dn = lone((S) => downP(S, "p2"));
  ok(dn.after.dmg === Math.floor(base * RULES.downMult) && !(dn.after.extra || []).includes("loner"), "有人倒下：孤立不生效（倒地不雪崩）", dn.after);
  const hw = lone(null, { p2: ["hawkWord"] });
  ok(hw.before.dmg === base && !hw.before.extra.includes("loner"), "霍克的口信（临时增益 noLoner）：对两人都不生效", hw.before);
  // 出手 = 意图
  const S = a.S, e = a.e, hp0 = S.players.p1.hp;
  const ev = endBoth(S);
  ok(hp0 - S.players.p1.hp === base + ACT4.lonerPlus && ev.some((x) => x.type === "damage" && x.src === e.id && x.amount === base + ACT4.lonerPlus), "出手 = 意图（21）");
  ok(!(S.players.p1.tc.helped), "新回合：帮助记录清零");
}
{
  const S = mkList([["vegaWeft", 0]], 3).state, e = boss(S, "vegaWeft");
  tough(S);
  force(S, e, "memory");
  ok(e.intent.target === "both" && (e.intent.extra || []).includes("pastEcho") && e.intent.block === ENEMIES.vegaWeft.moves.memory.block, "回忆：两人、16 格挡、塞旧日回响", e.intent);
  const ev = endBoth(S);
  const mv = ev.filter((x) => x.type === "cardMove" && x.id === "pastEcho" && x.to === "discard");
  ok(mv.length === 2 && J(mv.map((x) => x.pid).sort()) === J(["p1", "p2"]), "两人各塞 1 张旧日回响", mv.map((x) => x.pid));
  // 旧日回响：0 费、抽 1、消耗；回合结束仍在手失去 1 生命（不致死）
  const [u] = giveHand(S, "p1", ["pastEcho"]);
  const h0 = S.players.p1.hand.length;
  const r = play(S, "p1", u, null);
  ok(r.ok && S.players.p1.hand.length === h0 && S.players.p1.exhaust.some((c) => c.uid === u), "打出：抽 1、消耗", [S.players.p1.hand.length, h0]);
  giveHand(S, "p2", ["pastEcho"]);
  const hp2 = S.players.p2.hp;
  force(S, e, "memory");
  endBoth(S);
  ok(hp2 - S.players.p2.hp === CARDS.pastEcho.endInHandHp, "回合结束还在手：失去 1 生命", hp2 - S.players.p2.hp);
}
section("织·经纬之心：归途星图（永久 / 段效果 / 一次成立多段 / 合体技两档）");
{
  const R = mkList([["loomHeart", 0]], 2), S = R.state, e = boss(S, "loomHeart"), I = (id) => sidx("loomHeart", id);
  tough(S); energy(S);
  ok(S.const && S.const.id === "homeMap" && S.const.unlocked === false, "生成即开盘");
  force(S, e, "converge");
  const C0 = ENEMIES.loomHeart.moves.converge.dmg;
  ok(e.intent.dmg === C0, "经纬收束 16（0 段）", e.intent.dmg);
  const L = S.const.lit;
  L[I("o1")] = { by: "p1", age: 0 }; L[I("o2")] = { by: "p2", age: 0 };
  e.block = 20;
  const [u] = giveHand(S, "p1", ["tA1"]);
  const r1 = play(S, "p1", u, e.id);
  const f1 = r1.events.find((x) => x.type === "constForm");
  ok(f1 && f1.shape === "mujie" && J(f1.cleared) === "[]" && J(S.const.perm) === J([I("o1"), I("o2"), I("o3")]) && J(S.const.segs) === J(["mujie"]), "暮阶成立：星位永久点亮（不清掉）、记段", f1);
  ok(e.block === 0 && r1.events.some((x) => x.type === "blockReset" && x.targets.includes(e.id)), "暮阶：经纬之心失去全部格挡");
  ok(e.segs === 1 && e.intent.dmg === C0 - ACT4.segMinus, "每点亮 1 段：经纬收束 −4", [e.segs, e.intent.dmg]);
  // 永久星不熄；普通星照常熄
  L[I("o4")] = { by: "p1", age: 0 };
  const ev1 = endBoth(S);
  ok([I("o1"), I("o2"), I("o3")].every((i) => S.const.lit[i]) && !S.const.lit[I("o4")], "敌方回合开始：永久星保留，普通星熄灭", S.const.lit);
  ok([I("o1"), I("o2"), I("o3")].every((i) => S.const.lit[i].age === 0), "永久星不计龄");
  // 一次点亮成立多段（模拟链定稿 v1 的图形：翠澜 o3-o4-o5、渊冰 o5-o6-o1、织星 o2-中心-o5 都经过 o5）：1P 用 1 费牌点亮最后一颗 o5
  energy(S);
  L[I("o4")] = { by: "p2", age: 0 }; L[I("o6")] = { by: "p2", age: 0 }; L[I("c")] = { by: "p2", age: 0 };
  S.players.p1.hp = 500; S.players.p2.hp = 500;
  const h1 = S.players.p1.hand.length, h2 = S.players.p2.hand.length, en1 = S.players.p1.energy, en2 = S.players.p2.energy;
  const [d] = giveHand(S, "p1", ["tA1"]);
  const r2 = play(S, "p1", d, e.id);
  const forms = r2.events.filter((x) => x.type === "constForm").map((x) => x.shape);
  ok(forms.includes("cuilan") && forms.includes("yuanbing") && forms.includes("zhixing"), "一颗 o5 同时补满翠澜 / 渊冰 / 织星（共用永久星，不受每回合 1 个限制）", forms);
  ok(S.players.p1.hp === 500 + 6 && S.players.p2.hp === 500 + 6 && r2.events.some((x) => x.type === "status" && x.key === "hp" && x.target === "p1" && x.delta === 6), "翠澜：两人各回 6 生命（status hp）", [S.players.p1.hp, S.players.p2.hp]);
  ok(S.players.p1.hand.length === h1 + 1 - 1 + 2 && S.players.p2.hand.length === h2 + 2, "渊冰：两人各抽 2", [S.players.p1.hand.length - h1, S.players.p2.hand.length - h2]);
  ok(S.players.p1.energy === en1 - 1 + 1 && S.players.p2.energy === en2 + 1, "织星：两人本回合各 +1 能量", [S.players.p1.energy, S.players.p2.energy]);
  // 不配合也连得满三段：外圈三段弧都不经过中心（引爆位）
  ok(["mujie", "cuilan", "yuanbing"].every((id) => !ENEMIES.loomHeart.constellation.shapes.find((s) => s.id === id).slots.includes("c")) && ENEMIES.loomHeart.constellation.shapes.find((s) => s.id === "zhixing").slots.includes("c"), "归途星图：前三段走外圈（不配合也能连满三段放合体技），只有织星穿过中心");
  force(S, e, "converge");
  ok(S.const.segs.length === 4 && S.const.unlocked && e.segs === 4 && e.intent.dmg === Math.max(0, C0 - 4 * ACT4.segMinus), "四段全亮：合体技已解锁、经纬收束降到 0", [S.const.segs, e.intent.dmg]);
  // 每段一生一次：再补满也不重复
  const [x2] = giveHand(S, "p1", ["tA1"]);
  const r3 = play(S, "p1", x2, e.id);
  ok(!r3.events.some((x) => x.type === "constForm"), "已成立的段不再成立");
  const sh = replayOk(R, [...r1.events, ...ev1, ...r2.events, ...r3.events]);
  ok(J(sh.const.perm) === J(S.const.perm) && J(sh.const.segs) === J(S.const.segs) && sh.const.formed === S.const.formed && sh.const.unlocked === S.const.unlocked, "applyEvent 回放：perm / segs / formed 与真状态一致（亮星有单测直接写的，不比）", [sh.const, S.const]);
  // 合体技 25%
  const cv = selectors.comboView(S, "p1");
  ok(cv.full && cv.dmg === Math.floor(e.maxHp * 0.25 * kmul(S)) && /四段全亮/.test(cv.note), "comboView：四段全亮 → 25%", cv);
  const hp0 = e.hp;
  apply(S, { type: "combo", pid: "p1", on: true });
  const fire = apply(S, { type: "combo", pid: "p2", on: true }).events.find((x) => x.type === "comboFire");
  ok(fire && fire.name === "归途星径" && fire.dmg === Math.floor(e.maxHp * ENEMIES.loomHeart.constellation.combo.pctFull * kmul(S)) && hp0 - e.hp === fire.dmg, "归途星径（四段）= 阶段三最大生命 25%", fire);
}
{
  // 第 3 段：20%，按钮文案"现在放 N、等第 4 段放 M"
  const S = mkList([["loomHeart", 0]], 3).state, e = boss(S, "loomHeart");
  tough(S); energy(S);
  const cv0 = selectors.comboView(S, "p1");
  ok(!cv0.unlocked && cv0.need === 3 && cv0.dmg === Math.floor(e.maxHp * 0.2 * kmul(S)) && cv0.dmgFull === Math.floor(e.maxHp * 0.25 * kmul(S)), "未解锁：第 3 段解锁，两档伤害都给出", cv0);
  S.const.segs = ["mujie", "cuilan", "yuanbing"]; S.const.formed = 3; S.const.unlocked = true;
  const cv = selectors.comboView(S, "p1");
  ok(cv.unlocked && !cv.full && cv.note === `现在放 ${Math.floor(e.maxHp * 0.2 * kmul(S))}，等第 4 段放 ${Math.floor(e.maxHp * 0.25 * kmul(S))}`, "第 3 段：comboView 文案说清两档", cv.note);
  const v = selectors.constellationView(S);
  ok(v.permanent && v.segs === 3 && v.segMax === 4 && v.combo.dmgNow === cv.dmg && v.combo.dmgFull === cv.dmgFull && v.shapes.filter((x) => x.done).length === 3, "视图：段数 / 已找回的段 / 两档伤害", v.combo);
  const hp0 = e.hp;
  apply(S, { type: "combo", pid: "p1", on: true });
  const fire = apply(S, { type: "combo", pid: "p2", on: true }).events.find((x) => x.type === "comboFire");
  ok(fire && fire.dmg === Math.floor(e.maxHp * 0.2 * kmul(S)) && hp0 - e.hp === fire.dmg, "第 3 段就放：20%", fire);
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "used", "每场 1 次");
}

/* ======================================================================
 * 遗物
 * ====================================================================== */
section("终幕遗物：双股星丝 / 织星者的梭 / 经纬罗盘 / 老啾的齿轮 / 星径终点的信标；临时增益 星图碎屑");
{
  // 双股星丝：一人倒下 → 另一人自己最大生命 20% 格挡 + 抽 2；每场一次
  const S = mk("G4b", 2, { relics: { shared: ["twinThread"] } }).state, e = boss(S, "starTide");
  const q = S.players.p2;
  S.players.p1.hp = 5; force(S, e, "undertow", "p1");
  const hq = q.hand.length;
  const ev = endBoth(S);
  const blk = ev.filter((x) => x.type === "block" && x.target === "p2" && x.cause === "passive").reduce((s, x) => s + x.delta, 0);
  ok(S.players.p1.down && blk === Math.floor(q.maxHp * RELICS.twinThread.downAid.pct) && S.stats.downs === 1, "1P 倒下：2P 立即获得自己最大生命 20% 的格挡", blk);
  ok(ev.some((x) => x.type === "draw" && x.pid === "p2" && x.cards.length === RELICS.twinThread.downAid.draw), "并抽 2");
  ok(S.rc.thread === 1, "每场一次（state.rc 计数）");
  void hq;
}
{
  // v1.7 的梭改为拾取升级（test_act4 覆盖）；旧局即便带着它进战斗，伏星也按牌面的兜底值结算。
  const fb = (relics, owner) => {
    const S = mk("E1", 2, { relics }).state;
    tough(S);
    const [g] = giveHand(S, "p1", ["guardStar"]);
    apply(S, { type: "setTrap", pid: "p1", uid: g, owner });
    for (const x of S.enemies) force(S, x, "drift");
    const ev = endBoth(S);
    return ev.filter((x) => x.type === "block" && x.cause === "trap" && x.target === owner).reduce((s, x) => s + x.delta, 0);
  };
  const f0 = CARDS.guardStar.trap.dawn.block;
  ok(fb({ p1: ["weaverShuttle"] }, "p2") === f0 && fb({ p1: [] }, "p2") === f0 && fb({ p1: ["weaverShuttle"] }, "p1") === f0, `织星者的梭：盖给搭档或自己均按牌面在下回合开局获得格挡 ${f0}`);
}
{
  // 经纬罗盘：开盘时中心已点亮为两人中生命较低者的颜色
  const S = mk("G4a", 3, { relics: { shared: ["warpCompass"] }, sim: { startPhase2: true }, hp: { p1: 70, p2: 40 } }).state, ci = sidx("loomGuard", "c");
  ok(S.const.lit[ci] && S.const.lit[ci].by === "p2", "中心预亮 = 生命较低的 2P", S.const.lit[ci]);
  const S0 = p2State("G4a", 3);
  ok(!S0.const.lit.some(Boolean), "没有罗盘：开盘全暗");
  // 星图碎屑：持有者颜色按 o1 → o6 预亮第一颗空位
  const S2 = mk("G4b", 4, { relics: { p2: ["vegaShard"], shared: ["warpCompass"] }, sim: { startPhase2: true } }).state;
  ok(S2.const.lit[sidx("starTide", "o1")] && S2.const.lit[sidx("starTide", "o1")].by === "p2" && S2.const.lit.filter(Boolean).length === 2, "星图碎屑：2P 预亮 o1（罗盘另亮中心）", S2.const.lit);
}
{
  // 老啾的齿轮：每场开始把「啾比的助攻」放进手牌（只给持有者）
  const R = mk("E1", 5, { relics: { p1: ["oldGear"] } }), S = R.state;
  const has = S.players.p1.hand.filter((c) => c.id === "chubiAssist");
  ok(has.length === 1 && !S.players.p2.hand.some((c) => c.id === "chubiAssist") && S.players.p1.hand.length === RULES.handDraw + 1, "第 1 回合：1P 手里多一张啾比的助攻", S.players.p1.hand.map((c) => c.id));
  ok(R.events.some((x) => x.type === "draw" && x.from === "relic" && x.cards[0].id === "chubiAssist"), "事件 draw{from: 'relic'}（不从抽牌堆来）");
  const sh = replayOk(R, []);
  ok(J(sh.players.p1.hand) === J(S.players.p1.hand), "回放：手牌一致");
  const h0 = S.players.p1.hand.length;
  play(S, "p1", has[0].uid, null);
  ok(S.players.p1.hand.length === h0 && S.players.p1.exhaust.some((c) => c.id === "chubiAssist") && S.players.p1.energy === RULES.energy, "0 费、抽 1、消耗");
}
{
  // 星径终点的信标：首领战每个阶段开始时两人各 +5（含经纬三段）
  const n = RELICS.pathBeacon.phaseBlockBoth;
  const S = mk("B4", 6, { relics: { shared: ["pathBeacon"] } }).state;
  ok(S.players.p1.block === n && S.players.p2.block === n, "阶段一（第 1 回合）：两人各 +5", [S.players.p1.block, S.players.p2.block]);
  tough(S);
  endBoth(S);
  ok(S.players.p1.block === 0, "同一阶段不再给", S.players.p1.block);
  hurtEnemy(S, boss(S, "warpLoom"), 9999);
  endBoth(S);   // 维迦喘息的敌方回合
  ok(S.players.p1.block === n && S.players.p2.block === n, "第二段（维迦）开始后的己方回合：再 +5");
  hurtEnemy(S, boss(S, "vegaWeft"), 9999);
  endBoth(S);
  ok(S.players.p1.block === n, "第三段（经纬之心）：再 +5");
  const N = mk("E1", 6, { relics: { shared: ["pathBeacon"] } }).state;
  ok(N.players.p1.block === 0, "不是首领战：不给");
  const G = mk("G4c", 7, { relics: { shared: ["pathBeacon"] } }).state;
  tough(G); hurtEnemy(G, boss(G, "shuttleLord"), 9999); endBoth(G);
  ok(G.players.p1.block === n, "守关首领转阶段后：再 +5");
}
section("遗物进池口径 / 奖励");
{
  const team = ["lutia", "gunner"];
  const a3 = relicPoolIds(team, { act: 3 }), a4 = relicPoolIds(team, { act: 4 });
  ok(!["twinThread", "weaverShuttle", "warpCompass"].some((id) => a3.includes(id)) && ["twinThread", "weaverShuttle", "warpCompass"].every((id) => a4.includes(id)), "池 · 终幕三件：第 4 幕才进星匣 / 商店池");
  ok(J(a3) === J(a4.filter((id) => !RELICS[id].fromAct || RELICS[id].fromAct < 4)), "第 4 幕的池子 = 第三幕的池子 + 表尾追加（顺序不变）");
  ok(relicPoolIds(team, { shop: true, act: 4 }).includes("oldGear") && !relicPoolIds(team, { shop: true, act: 3 }).includes("oldGear") && !a4.includes("oldGear"), "老啾的齿轮：商店专属、第 4 幕");
  ok(!relicAllowed("pathBeacon", team, { act: 4 }) && !relicAllowed("vegaShard", team, { act: 4 }) && !relicAllowed("hawkWord", team, { act: 4, shop: true }) && !relicAllowed("hawkWord", team, { act: 4, boss: true }), "信标（物资）/ 临时增益不进任何池");
  for (const id of ["twinThread", "weaverShuttle", "warpCompass", "oldGear", "pathBeacon", "vegaShard", "hawkWord"]) {
    const v = selectors.relicView(id);
    ok(v && v.text.length > 6 && !/undefined|NaN/.test(v.text), `relicView 文案：${id}`, v && v.text);
  }
  ok(J(REWARD.byAct[4].guard) === J([0, 50, 50]) && J(REWARD.byAct[4].normal) === J([30, 45, 25]), "REWARD.byAct[4]：守关 0 / 50 / 50");
  const rng = { s: 77 };
  let common = 0, rare = 0, n = 0;
  for (let i = 0; i < 120; i++) for (const ch of team) {
    const r = rollCardReward({ char: ch, deck: [], battleNo: 20, eliteCleared: true, kind: "guard", act: 4, rarePity: 0, seen: Object.keys(KEYWORDS) }, rng);   // 终幕时关键词都见过（不受新词预算回落）
    for (const c of r.cards) { n++; if (c.rarity === "common") common++; if (c.rarity === "rare") rare++; }
  }
  ok(common === 0 && rare / n > 0.35, `rollCardReward kind 'guard'：不出普通、稀有约一半（${rare}/${n}）`, { common, rare, n });
}

/* ======================================================================
 * 随机合法指令对局
 * ====================================================================== */
const EF = ["hp", "maxHp", "block", "alive", "marks", "intent", "str", "weak", "vuln", "burn", "suppressed", "phase", "lock", "high", "tide", "tideDet", "exam", "examOk", "turnMarks", "dualHalf", "segs"];
const PF = ["hp", "block", "energy", "hand", "draw", "discard", "exhaust", "traps", "down", "ready", "str", "weak", "weakNext", "clog"];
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
/** 意图快照（R1 用）：每个活着的敌人 {phase, move, target, total}。 */
const snap = (S) => Object.fromEntries(S.enemies.filter((e) => e.alive && e.intent).map((e) => [e.id, { phase: e.phase, tr: e.transition, target: e.intent.target, total: (e.intent.dmg || 0) * (e.intent.hits || 1) }]));
function fuzz(config, seed, maxCmds = 500) {
  const r = { s: seed >>> 0 };
  const { state: S, events: ev0 } = createBattle(JSON.parse(JSON.stringify(config)));
  let shown = null, err = null, mid = null, r1 = 0;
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
    const before = snap(S), turn0 = S.turn;
    const res = apply(S, cmd);
    log.push(cmd);
    if (!res.ok) { err = `合法指令被拒 ${J(cmd)} ${res.reason}`; break; }
    // R1：同一个己方回合里（不含唤醒——撤掉倒地 ×0.7），同一敌人、同一阶段、同一目标的意图总伤害只会变小
    if (S.phase === "player" && S.turn === turn0 && cmd.type !== "revive") {
      const after = snap(S);
      for (const id of Object.keys(after)) {
        const b = before[id], a = after[id];
        if (!b || b.phase !== a.phase || b.tr !== a.tr || b.target !== a.target) continue;
        r1++;
        if (a.total > b.total) err = `R1：${id} 意图 ${b.total} → ${a.total}（${J(cmd)}）`;
      }
    }
    if (pv) {
      const act = {};
      const g = (k) => act[k] || (act[k] = { dmg: 0, hpLoss: 0 });
      for (const ev of res.events) if (ev.type === "damage") { const o = g(ev.target); o.dmg += ev.amount; o.hpLoss += ev.hpLoss; }
      for (const k of Object.keys(act)) { const p = pv[k] || {}; if ((p.dmg || 0) !== act[k].dmg || (p.hpLoss || 0) !== act[k].hpLoss) err = `预览 ≠ 结算 ${J(cmd)} ${k} ${J(p)} vs ${J(act[k])}`; }
      for (const k of Object.keys(pv)) if (pv[k].parts && pv[k].parts.reduce((s, x) => s + x.v, 0) !== pv[k].dmg) err = `分解求和 ≠ 伤害 ${k}`;
    }
    for (const ev of res.events) step(ev);
    const d = diff(shown, S);
    if (d.length && !err) err = `回放 ${J(cmd)}：${d.slice(0, 3).join("；")}`;
  }
  return { S, log, err, mid, r1 };
}
section("随机合法指令对局：三种回响 / 星潮 / 梭长 / 经纬三段（阶段一 / 阶段二 / 直接从后两段开局，部分带全部终幕遗物）");
{
  let n = 0, cmds = 0, fires = 0, r1 = 0, forms = 0, spawns = 0;
  const ALL = { p1: ["weaverShuttle", "oldGear", "vegaShard"], p2: [], shared: ["twinThread", "warpCompass", "pathBeacon"] };
  const BIG1 = [...DECK, "tA1", "tA2", "tS1", "tS2", "tAny", "tBig", "tM1", "pinShot", "starMark", "tFeed", "tTaunt"];
  const BIG2 = [...DECK, "tA2", "tS2", "tAny", "tAny", "tA1", "tM1", "pinShot", "starMark", "tDraw"];
  const cfgs = [];
  for (const [seed, echo, p2, relic] of [[11, "B1", false, false], [12, "B1b", false, true], [13, "B1c", false, false], [14, "B1c", true, true], [15, "B1b", true, false]]) cfgs.push(["G4a/" + echo, { enc: "G4a", echo }, seed, p2, relic]);
  for (const [seed, p2, relic] of [[21, false, false], [22, true, true], [23, false, true]]) { cfgs.push(["G4b", { enc: "G4b" }, seed, p2, relic]); cfgs.push(["G4c", { enc: "G4c" }, seed + 10, p2, relic]); }
  for (const [seed, relic] of [[41, false], [42, true], [43, false]]) cfgs.push(["B4", { enc: "B4" }, seed, false, relic]);
  for (const [seed, relic] of [[51, false], [52, true]]) cfgs.push(["B4/维迦", { encDef: { tier: "boss", act: 4, list: [["vegaWeft", 0]] } }, seed, false, relic]);
  for (const [seed, relic] of [[61, false], [62, true], [63, false]]) cfgs.push(["B4/经纬之心", { encDef: { tier: "boss", act: 4, list: [["loomHeart", 0]] } }, seed, false, relic]);
  for (const [tag0, base, seed, p2, relic] of cfgs) {
    const big = seed % 2 === 0;
    const config = { seed, ...base, decks: big ? { p1: BIG1, p2: BIG2 } : { p1: DECK, p2: [...DECK, "pinShot", "starMark"] }, cardDefs: TC, ...(p2 ? { sim: { startPhase2: true } } : {}), ...(relic ? { relics: ALL } : {}) };
    const f = fuzz(config, seed * 7919 + tag0.length);
    n++; cmds += f.log.length; fires += f.S.stats.combo || 0; r1 += f.r1; forms += f.S.stats.constellations; spawns += f.S.enemies.length - 1;
    const tag = `${tag0}/seed${seed}${p2 ? "/阶段二" : ""}${relic ? "/遗物" : ""}`;
    ok(!f.err, `随机对局 ${tag}：回放 / 增量 / 预览 / incoming / R1 / 拒绝`, f.err);
    const a = createBattle(JSON.parse(JSON.stringify(config))), b = createBattle(JSON.parse(JSON.stringify(config)));
    const ea = [...a.events], eb = [...b.events];
    for (const c of f.log) { ea.push(...apply(a.state, c).events); eb.push(...apply(b.state, c).events); }
    ok(J(ea) === J(eb) && checksum(a.state) === checksum(f.S), `确定性 ${tag}`);
    if (f.mid) { const L = load(f.mid.json); for (const c of f.log.slice(f.mid.at)) apply(L, c); ok(checksum(L) === checksum(f.S), `load(serialize) 接着跑 ${tag}`); }
  }
  console.log(`  随机对局 ${n} 场、指令 ${cmds} 条、R1 比对 ${r1} 次、连星 ${forms} 个、合体技发动 ${fires} 场、生成的敌人 ${spawns} 个`);
  ok(cmds > 2400 && r1 > 1000, "随机对局覆盖足够多的指令", { cmds, r1 });   // 定稿后首领生命变高、随机对局多半打不完：门槛 3000 → 2400
}

if (process.env.SELFCHECK === "1") ok(false, "SELFCHECK：故意失败一条");
console.log(`${fail ? "FAIL" : "PASS"} 终幕首领单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
