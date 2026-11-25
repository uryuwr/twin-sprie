// 第二幕首领单测（纯 node，不开浏览器、不占槽位，约 2 秒）：node tools/test_boss_act2.mjs
// 第二幕首领岗 2026-11-21。覆盖：
//   守门者·环暮（B2b）：昼夜两面（开场公平点名、敌方回合末互换、目标 day / night、朝向者倒下打存活者）、昼鳞（朝昼面的人攻击每段 −50%、
//     星痕照常、引爆加成一起减、预览分解带「昼鳞 ×0.5」、预览 = 结算）、✦ 日落之咬（夜面的人 ≥ 3 层引爆才减半：边界 2 / 3 层、昼面的人引爆不算、
//     下一回合清零）、晨昏线（本回合昼鳞失效、回合末恢复）、星位盘「晨昏环」轮转（rot、标签顺时针挪一格、点亮按轮转后的标签、constReset 带 rot、回放一致）、
//     合体技「晨昏归位」（未解锁 / 没能量拒绝、付 1 能量、取消退回、55 伤害、清格挡与力量）。
//   守门者·千灯（B2c）：灯数（开场 8、招式随灯数加伤、敌方回合末 +1 封顶）、熄灯（单次 ≥ 灯火阈值 LAMP_AT，边界是阈值 − 1 / 阈值、多段同一张牌只熄 1 盏、
//     引爆并在第一段算一次、反击 / 灼烧不算、预览 douse）、添灯 +2 封顶、灯落（阶段二灯数 4、上限 4）、灯阵盘（灯笼熄 1 + 压制、灯芯添油熄 2）、
//     合体技「万家灯火」（熄全部灯 + 55）、✦ 万灯齐明 = 基础 + 2 × 灯数。
//   两位都跑随机合法指令对局（阶段一 / 直接阶段二）：同 seed 同指令逐位一致、load(serialize) 接着跑、applyEvent 回放（含首领专属字段与星位盘）、
//     逐事件增量自洽、预览 = 结算、两版 incoming 一致、拒绝不改状态。
//   首领池：boss2 = B2 / B2b / B2c，各带 hint、act 2；三位阶段二合体技都是 55（= 251 × 22% 向下取整）、第二幕起各付 1 能量。
// 输出：每条 FAIL，最后一行汇总；有 FAIL 时退出码 1。SELFCHECK=1 故意造一条失败。
import { PIDS } from "../src/battle/contracts.js";
import { createBattle, apply, applyEvent, serialize, load, checksum, selectors, STARTER_DECK, ENCOUNTERS, ENEMIES, CARDS, RULES, hpCoefOf } from "../src/core/index.js";
import { incomingRule, intentView } from "../src/core/engine.js";
import { touch, rngNext } from "../src/core/simapi.js";
import { LAMP_CAP, ENEMIES as EN0 } from "../src/core/data/enemies.js";
const LA = EN0.qiandeng.lampAt;   // 熄灯阈值（数据）
import { slotAt, comboKindOf } from "../src/core/constellation.js";
const kmul = (S) => { const k = comboKindOf(S, S.const); return k ? RULES.comboKinds[k].mul : 1; };   // v1.8：合体技伤害 × 按连星配色定的招式倍率


let pass = 0, fail = 0;
const ok = (cond, name, info) => { if (cond) pass++; else { fail++; console.log("FAIL " + name + (info !== undefined ? "  " + (typeof info === "string" ? info : JSON.stringify(info)) : "")); } };
const section = (n) => console.log("— " + n);
const J = (o) => JSON.stringify(o);

/* ---------- 测试卡（cardDefs；id 不与游戏卡重名）---------- */
const TC = {
  t12:  { name: "测·阈值", cost: 1, dmg: LA },
  t11:  { name: "测·阈值减一", cost: 1, dmg: LA - 1 },
  t6:   { name: "测·六", cost: 1, dmg: 6 },
  t12x2: { name: "测·双阈值", cost: 1, dmg: LA, hits: 2 },
  t2c:  { name: "测·二费", cost: 2, dmg: 4 },
  tSk1: { name: "测·一费技", cost: 1, block: 3 },
  tSk2: { name: "测·二费技", cost: 2, block: 3 },
  tAtk0: { name: "测·零费攻", cost: 0, dmg: 1 },
  tThorn: { name: "测·反击", cost: 0, thorns: 20 },
  tDet: { name: "测·小引爆", cost: 1, dmg: 1, det: 1 },   // 1 + 引爆 1 层 = 2，低于熄灯线，只让灯芯的形状熄灯
};
const DECK = STARTER_DECK.p1;

function mk(enc, seed = 1, extra = {}) {
  return createBattle({ seed, enc, decks: { p1: DECK, p2: DECK }, cardDefs: TC, ...extra });
}
function giveHand(S, pid, ids) {
  const p = S.players[pid];
  const add = ids.map((id) => ({ uid: "c" + S.nextUid++, id }));
  p.hand.push(...add);
  return add.map((c) => c.uid);
}
const boss = (S, key) => S.enemies.find((e) => e.key === key);
const HM = ENEMIES.huanmu.moves, QM = ENEMIES.qiandeng.moves, SUN = HM.sunset.dmg;
const endBoth = (S) => { const out = []; for (const pid of PIDS) if (!S.players[pid].ready) out.push(...apply(S, { type: "endTurn", pid }).events); return out; };
const other = (pid) => (pid === "p1" ? "p2" : "p1");
const dmgOn = (evs, eid) => evs.filter((e) => e.type === "damage" && e.target === eid).reduce((s, e) => s + e.amount, 0);
const play = (S, pid, uid, target) => apply(S, { type: "playCard", pid, uid, target });
/** 把某敌人的意图强制成某招（规则内部字段）并刷新显示。 */
function force(S, e, move) { e.intentId = move; e.tgt = null; e.acted = false; e.chargeDmg = 0; touch(S); }
/** 直接把一个首领推到阶段二（经规则：生命清零 → 转阶段 → 开盘），并跳过喘息回合。 */
const p2State = (enc, seed = 1, extra = {}) => mk(enc, seed, { sim: { startPhase2: true }, ...extra }).state;
/** 让星位盘解锁（测合体技用：直接改状态，不走连星）。 */
function unlock(S) { S.const.formed = 2; S.const.unlocked = true; }

/* ======================================================================
 * 首领池与共用口径
 * ====================================================================== */
section("首领池：boss2 = 衡 / 环暮 / 千灯");
{
  const ids = Object.keys(ENCOUNTERS).filter((k) => ENCOUNTERS[k].pool === "boss2").sort();
  ok(J(ids) === J(["B2", "B2b", "B2c"]), "boss2 池三位", ids);
  for (const id of ids) {
    const E = ENCOUNTERS[id];
    ok(E.tier === "boss" && E.act === 2 && typeof E.hint === "string" && E.hint.length > 6, `${id} tier boss / act 2 / 有考点一句话`, E);
  }
  // 三位同档：阶段一总生命 300（× hpMult 1.4）、阶段二 250、合体技 = 250 × 22% = 55、第二幕起各付 1 能量
  for (const [id, body] of [["B2b", "huanmu"], ["B2c", "qiandeng"]]) {
    const S = mk(id).state, e = boss(S, body);
    ok(e.maxHp === Math.round(ENEMIES[body].hp[0] * RULES.hpMult * hpCoefOf(RULES, 2, "boss", body)), `${id} 阶段一生命 = 基础 × hpMult 1.4 × 这只的系数`, e.maxHp);
    const S2 = p2State(id), e2 = boss(S2, body);
    ok(e2.maxHp === Math.round(ENEMIES[body].phase2.hp * RULES.hpMult * hpCoefOf(RULES, 2, "boss", body)) && e2.phase === 2, `${id} 阶段二生命 = 基础 × 1.4 × 这只的系数`, [e2.maxHp, e2.phase]);
    const c = ENEMIES[body].constellation.combo;
    ok(c.pct == null && RULES.comboPct[2] > 0 && RULES.comboPct[2] <= 0.25 && c.cost === 1, `${id} 合体技比例按幕取（RULES.comboPct[2] = ${RULES.comboPct[2]}，≤ 25%）、各付 1 能量`, c);   // 星位盘岗 2026-11-21：比例改按幕参数
    ok(S2.const && S2.const.src === body, `${id} 阶段二开星位盘`, S2.const && S2.const.src);
  }
  const hu = mk("B2").state;
  const uni = createBattle({ seed: 1, encDef: { tier: "boss", act: 2, list: [["hengUnion", 0]] }, decks: { p1: DECK, p2: DECK } }).state;
  const tot = hu.enemies.reduce((s, e) => s + e.maxHp, 0) + uni.enemies[0].maxHp;
  { const k = hpCoefOf(RULES, 2, "boss", "hengSun"); ok(tot >= 500 * k && tot <= 600 * k, "衡总生命在同档 550 ± 10% 内（× 衡自己的系数；三位同档靠条件通过率，生命按机制节奏各自校准）", tot); }
  // 关键词：被动 / 意图附带 / 状态键都有说明
  for (const k of ["dayNight", "dayScale", "day", "dayFace", "nightFace", "sunsetHalf", "nightDet", "dayOff", "lamps", "douse", "kindle"]) {
    const kw = selectors.keyword(k);
    ok(kw.name !== "效果", `关键词 ${k} 有说明`, kw);
  }
  ok(selectors.keyword("douse").text.includes(String(LA)), "熄灯说明里的阈值从数据现取");
}

/* ======================================================================
 * 守门者·环暮
 * ====================================================================== */
section("环暮：昼夜两面 / 昼鳞 / 日落之咬");
{
  const S = mk("B2b", 3).state, e = boss(S, "huanmu");
  ok(e.day === "p1" || e.day === "p2", "开场就有昼面朝向", e.day);
  ok(S.const === null, "阶段一没有星位盘");
  ok(J(selectors.passives(S, e.id).map((x) => x.key)) === J(["dayNight", "dayScale"]), "被动：昼夜两面、昼鳞");
  const st = selectors.statusList(S, e.id).find((x) => x.key === "day");
  ok(st && st.value === e.day, "状态行显示昼面（value = 角色）", st);
  ok(e.intent.move === "dayBite" && e.intent.target === e.day && e.intent.dmg === HM.dayBite.dmg, `第 1 拍昼噬 ${HM.dayBite.dmg} 打朝昼面的人`, e.intent);

  // 昼鳞：昼面的人打 6 → ⌊6 × dayScale%⌋；夜面的人打 6 → 6；预览带分解项且 = 结算
  const DS = ENEMIES.huanmu.dayScale, cut = (n) => Math.floor(n * DS / 100);
  const D = e.day, N = other(D);
  const [u1] = giveHand(S, D, ["t6"]); const [u2] = giveHand(S, N, ["t6"]);
  const pv = selectors.preview(S, { type: "playCard", pid: D, uid: u1, target: e.id });
  ok(pv[e.id].dmg === cut(6) && pv[e.id].parts.some((x) => x.k === "dayScale" && x.v === cut(6) - 6), `预览：昼面 6 → ${cut(6)}，分解里有「昼鳞」`, pv[e.id]);
  ok(pv[e.id].calc.includes("昼鳞"), "预览算式写出昼鳞", pv[e.id].calc);
  const r1 = play(S, D, u1, e.id);
  ok(dmgOn(r1.events, e.id) === cut(6), `昼面的人攻击每段 −${100 - DS}%`, dmgOn(r1.events, e.id));
  const r2 = play(S, N, u2, e.id);
  ok(dmgOn(r2.events, e.id) === 6, "夜面的人攻击照常", dmgOn(r2.events, e.id));
  // 刻印照常：昼面的人打星落斩（5 → 2，刻 2 层）
  const [u3] = giveHand(S, D, ["starMark"]);
  const r3 = play(S, D, u3, e.id);
  ok(dmgOn(r3.events, e.id) === cut(5) && e.marks[D] === 2, "昼面：星落斩伤害打折、星痕 2 层照常", [dmgOn(r3.events, e.id), e.marks[D]]);
  // 夜面的人引爆（定位射击 3 + 2 层 × 3 = 9，满额）
  const [u4] = giveHand(S, N, ["pinShot"]);
  const r4 = play(S, N, u4, e.id);
  ok(dmgOn(r4.events, e.id) === 9 && e.nightDet === 0, "夜面引爆 2 层：满额 9、不足 3 层不压日落", [dmgOn(r4.events, e.id), e.nightDet]);

  // 敌方回合末互换
  const day0 = e.day;
  const evs = endBoth(S);
  ok(e.day === other(day0), "敌方回合结束：昼夜互换", [day0, e.day]);
  ok(evs.some((x) => x.type === "status" && x.target === e.id && x.key === "day" && x.value === e.day), "互换发 status{day}");
  ok(e.intent.move === "nightCoil" && e.intent.target === other(e.day), "第 2 拍夜缠打朝夜面的人（按新朝向）", e.intent);
}
{
  // 日落之咬：夜面的人 ≥ 3 层引爆 → 当回合意图减半；边界 2 层不算；昼面的人的引爆不算；下个回合清零
  const S = mk("B2b", 5).state, e = boss(S, "huanmu");
  force(S, e, "sunset");
  const D = e.day, N = other(D);
  ok(e.intent.dmg === SUN && e.intent.charged && e.intent.target === D, `✦ 日落之咬 ${SUN} 打昼面、带蓄力标`, e.intent);
  // 昼面的人引爆 4 层：不算
  e.marks[N] = 4; touch(S);
  const [a] = giveHand(S, D, ["pinShot"]);
  play(S, D, a, e.id);
  ok(!e.nightDet && e.intent.dmg === SUN, "昼面的人引爆不压日落之咬", [e.nightDet, e.intent.dmg]);
  // 夜面的人引爆 2 层：不算（边界）
  e.marks[D] = 2; e.detCount = 0; touch(S);
  const [b] = giveHand(S, N, ["pinShot"]);
  play(S, N, b, e.id);
  ok(!e.nightDet && e.intent.dmg === SUN, "夜面 2 层引爆：不减半（边界）", [e.nightDet, e.intent.dmg]);
  // 夜面的人引爆 3 层：减半，意图当场变 13
  e.marks[D] = 3; touch(S);
  const [c] = giveHand(S, N, ["pinShot"]);
  const r = play(S, N, c, e.id);
  ok(e.nightDet === 1 && e.intent.dmg === Math.floor(SUN / 2), `夜面 3 层引爆：日落之咬减半到 ${Math.floor(SUN / 2)}`, [e.nightDet, e.intent.dmg]);
  ok(r.events.some((x) => x.type === "status" && x.key === "nightDet" && x.value === 1) && r.events.some((x) => x.type === "intent" && x.eid === e.id), "发 status{nightDet} 并补发意图");
  const hp0 = S.players[D].hp + S.players[D].block;
  endBoth(S);
  ok(hp0 - (S.players[D].hp + S.players[D].block) <= Math.floor(SUN / 2), "真出手也是减半后的数（含格挡）", hp0 - (S.players[D].hp + S.players[D].block));
  ok(!e.nightDet, "下个回合日落被压清零", e.nightDet);
}
{
  // 朝向的人倒下：day / night 招式都打存活者；昼鳞只在昼面的人自己出手时生效
  const S = mk("B2b", 7).state, e = boss(S, "huanmu");
  const D = e.day, N = other(D);
  S.players[D].hp = 0; S.players[D].down = true; touch(S);
  ok(e.intent.target === N, "昼面的人倒下：昼噬改打存活者", e.intent);
  force(S, e, "nightCoil");
  ok(e.intent.target === N, "夜缠打存活者", e.intent);
}

section("环暮：阶段二「晨昏环」轮转 / 晨昏线 / 合体技");
{
  const S = p2State("B2b", 2), e = boss(S, "huanmu"), C = ENEMIES.huanmu.constellation;
  ok(S.const.rot === 0 && e.phase === 2, "开盘 rot = 0", S.const.rot);
  const v0 = selectors.constellationView(S);
  ok(J(v0.slots.map((s) => s.label)) === J(["1", "2", "攻", "1", "2", "技", "爆"]) && v0.rotates, "初始标签 1 / 2 / 攻 / 1 / 2 / 技 / 爆", v0.slots.map((s) => s.label));
  const evs = endBoth(S);
  ok(S.const.rot === 1, "一个敌方回合后 rot = 1", S.const.rot);
  const rs = evs.find((x) => x.type === "constReset");
  ok(rs && rs.rot === 1, "constReset 载荷带 rot", rs);
  const v1 = selectors.constellationView(S);
  ok(J(v1.slots.map((s) => s.label)) === J(["技", "1", "2", "攻", "1", "2", "爆"]), "标签顺时针挪一格，中心不动", v1.slots.map((s) => s.label));
  ok(J(v1.shapes.map((s) => s.slots)) === J(C.shapes.map((sh) => sh.slots.map((id) => C.slots.findIndex((x) => x.id === id)))), "连星图形位置不动");
  // 点亮按轮转后的标签：rot 1 时 o1 = 技，打一张技能牌点亮 o1（下标 0）
  const D = S.players.p1.down ? "p2" : "p1";
  const [u] = giveHand(S, D, ["tSk1"]);
  const hint = selectors.starHint(S, D, u);
  const r = play(S, D, u, null);
  const lit = r.events.filter((x) => x.type === "constLight").map((x) => x.slot);
  ok(hint && J([hint.slot]) === J(lit), "starHint = 真点亮（轮转后）", [hint, lit]);
  ok(lit.length === 1 && slotAt(C, S.const, lit[0]).match.notType === "attack", "技能牌点亮的是轮转后标着「技」的那颗", lit);
  // 回放：rot 进呈现状态
  let shown = null;
  const all = mk("B2b", 2, { sim: { startPhase2: true } });
  for (const x of all.events) shown = applyEvent(shown, x);
  for (const x of endBoth(all.state)) shown = applyEvent(shown, x);
  ok(J(shown.const) === J(all.state.const) && shown.const.rot === 1, "applyEvent 回放 rot 与真状态一致", [shown.const, all.state.const]);
  // 6 个敌方回合转回原位
  const S6 = p2State("B2b", 4);
  for (let i = 0; i < 6 && S6.phase === "player"; i++) { S6.players.p1.hp = 999; S6.players.p2.hp = 999; endBoth(S6); }
  ok(S6.phase !== "player" || S6.const.rot === 0, "转 6 格回到原位", S6.const.rot);
}
{
  // 晨昏线：本回合昼鳞失效，敌方回合末恢复
  const S = p2State("B2b", 6), e = boss(S, "huanmu");
  const D = e.day, N = other(D);
  // 让晨昏线成立：o1（1 费）、c（引爆）、o4（1 费），两种颜色都有
  S.const.lit[0] = { by: D, age: 0 }; S.const.lit[3] = { by: N, age: 0 };
  e.marks[D] = 2; touch(S);
  const [u] = giveHand(S, N, ["pinShot"]);   // 0 费引爆：点亮中心
  const r = play(S, N, u, e.id);
  ok(r.events.some((x) => x.type === "constForm" && x.shape === "duskLine"), "晨昏线成立", r.events.filter((x) => x.type.startsWith("const")));
  ok(e.dayOff === 1, "晨昏线 → 本回合昼鳞失效（dayOff）", e.dayOff);
  const [w] = giveHand(S, D, ["t6"]);
  ok(dmgOn(play(S, D, w, e.id).events, e.id) === Math.floor(6 * (100 - (e.ward || 0)) / 100), "失效时昼面的人打满 6（v1.8：只剩星障的折扣）");
  endBoth(S);
  ok(!e.dayOff, "敌方回合末恢复昼鳞", e.dayOff);
}
{
  // 合体技「晨昏归位」：未解锁拒绝、没能量拒绝、付 1 能量 / 取消退回、发动 55 + 清格挡与力量
  const S = p2State("B2b", 8), e = boss(S, "huanmu");
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "comboLocked", "未解锁：拒绝 comboLocked");
  unlock(S);
  S.players.p1.energy = 0;
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "energy", "没能量：拒绝 energy");
  S.players.p1.energy = 3;
  apply(S, { type: "combo", pid: "p1", on: true });
  ok(S.players.p1.energy === 2 && S.const.ready.p1, "按下付 1 能量");
  apply(S, { type: "combo", pid: "p1", on: false });
  ok(S.players.p1.energy === 3 && !S.const.ready.p1, "取消退回 1 能量");
  e.block = 9; e.str = 2;
  const hp0 = e.hp;
  apply(S, { type: "combo", pid: "p1", on: true });
  const r = apply(S, { type: "combo", pid: "p2", on: true });
  const fire = r.events.find((x) => x.type === "comboFire");
  const want = Math.floor(e.maxHp * RULES.comboPct[2] * kmul(S));
  ok(fire && fire.dmg === want && fire.name === "晨昏归位", `发动：晨昏归位 = 阶段二最大生命 22%（${want}）`, fire);
  ok(hp0 - e.hp === want && e.block === 0 && e.str === 0, "清格挡与力量后直接伤害", [hp0 - e.hp, e.block, e.str]);
  ok(apply(S, { type: "combo", pid: "p1", on: true }).reason === "used", "每场 1 次：再按拒绝 used");
}

/* ======================================================================
 * 守门者·千灯
 * ====================================================================== */
section("千灯：灯数 / 熄灯 / 添灯 / 万灯齐明");
{
  const S = mk("B2c", 3).state, e = boss(S, "qiandeng");
  ok(e.lamps === LAMP_CAP[1] && e.lamps === 8, "开场 8 盏", e.lamps);
  ok(e.intent.move === "fist" && e.intent.dmg === QM.fist.dmg + 8, `灯火拳 ${QM.fist.dmg} + 8 盏（意图已算灯数）`, e.intent);
  ok(selectors.statusList(S, e.id).some((x) => x.key === "lamps" && x.value === 8), "状态行显示灯数 8");
  // 边界：阈值 − 1 不熄、阈值熄
  const [a, b] = giveHand(S, "p1", ["t11", "t12"]);
  play(S, "p1", a, e.id);
  ok(e.lamps === 8, `单次 ${LA - 1}：不熄`, e.lamps);
  const pv = selectors.preview(S, { type: "playCard", pid: "p1", uid: b, target: e.id });
  ok(pv[e.id].douse === 1, "预览：这张牌熄灭 1 盏（douse）", pv[e.id]);
  const r = play(S, "p1", b, e.id);
  ok(e.lamps === 7 && r.events.some((x) => x.type === "status" && x.key === "lamps" && x.delta === -1), `单次 ${LA}：熄 1 盏（status lamps −1）`, e.lamps);
  ok(e.intent.dmg === QM.fist.dmg + 7, "意图当场跟着降 1", e.intent.dmg);
  // 同一张牌两段都过阈值：只熄 1 盏
  const [c] = giveHand(S, "p2", ["t12x2"]);
  play(S, "p2", c, e.id);
  ok(e.lamps === 6, "两段都过阈值的一张牌只熄 1 盏", e.lamps);
  // 引爆并在第一段：定位射击 3 + 3 层 × 3 = 12 → 熄
  e.marks.p2 = 3; touch(S);
  const [d] = giveHand(S, "p1", ["pinShot"]);
  const rd = play(S, "p1", d, e.id);
  ok(dmgOn(rd.events, e.id) === 12 && e.lamps === 5, "引爆连同牌面 12：熄 1 盏", [dmgOn(rd.events, e.id), e.lamps]);
  // 敌方回合末 +1；万灯齐明 = 基础 + 2 × 灯数
  const n0 = e.lamps;
  endBoth(S);
  ok(e.lamps === n0 + 1, "敌方回合末自点 1 盏", [n0, e.lamps]);
  force(S, e, "bright");
  ok(e.intent.dmg === QM.bright.dmg + 2 * e.lamps && e.intent.charged, "✦ 万灯齐明 = 基础 + 2 × 灯数、带蓄力标", e.intent);
  // 添灯 +2，不超过上限
  force(S, e, "kindle");
  e.lamps = 7; touch(S);
  S.players.p1.hp = 999; S.players.p2.hp = 999;
  endBoth(S);
  ok(e.lamps === 8, "添灯 +2 + 回合末 +1 都不超过上限 8", e.lamps);
}
{
  // 反击 / 灼烧不算熄灯（只认攻击）
  const S = mk("B2c", 4).state, e = boss(S, "qiandeng");
  const [t] = giveHand(S, "p1", ["tThorn"]);
  play(S, "p1", t, null);
  e.burn = 6;
  force(S, e, "fist"); e.tgt = "p1"; touch(S);
  const n0 = e.lamps;
  endBoth(S);
  ok(e.lamps === Math.min(LAMP_CAP[1], n0 + 1), "反击 20、灼烧 6 都不熄灯（只有自点 +1）", [n0, e.lamps]);
}
section("千灯：灯落 / 灯阵盘 / 万家灯火");
{
  const S = p2State("B2c", 2), e = boss(S, "qiandeng");
  ok(e.phase === 2 && e.lamps === LAMP_CAP[2], "灯落：阶段二灯数 4", e.lamps);
  S.players.p1.hp = 999; S.players.p2.hp = 999;
  endBoth(S);
  ok(e.lamps === 4, "阶段二上限 4（满了不再自点）", e.lamps);
  ok(e.intent.move === "coreStab" && e.intent.dmg === QM.coreStab.dmg + 2 && e.intent.hits === 2, "灯芯刺 (基础 + ⌈4/2⌉) × 2", e.intent);
  // 灯笼（o1 o2 o3）：熄 1 + 压制
  S.const.lit[0] = { by: "p1", age: 0 }; S.const.lit[1] = { by: "p2", age: 0 };
  const [u] = giveHand(S, "p1", ["t6"]);
  const r = play(S, "p1", u, e.id);
  ok(r.events.some((x) => x.type === "constForm" && x.shape === "lantern") && e.lamps === 3 && e.suppressed === 1, "灯笼：熄 1 盏 + 下一次焰潮减半", [e.lamps, e.suppressed]);
}
{
  const S = p2State("B2c", 5), e = boss(S, "qiandeng");
  // 灯芯（o2 c o5）：添油熄 2
  S.const.lit[1] = { by: "p1", age: 0 }; S.const.lit[4] = { by: "p1", age: 0 };
  e.marks.p1 = 1; touch(S);
  const [u] = giveHand(S, "p2", ["tDet"]);
  const r = play(S, "p2", u, e.id);
  ok(r.events.some((x) => x.type === "constForm" && x.shape === "wick") && e.lamps === 2, "灯芯（经过引爆位）：熄 2 盏（攻击 2 点，低于熄灯线，不另熄）", e.lamps);
  // 万家灯火：熄全部 + 55
  unlock(S);
  const hp0 = e.hp;
  apply(S, { type: "combo", pid: "p1", on: true });
  const rc = apply(S, { type: "combo", pid: "p2", on: true });
  const want = Math.floor(e.maxHp * RULES.comboPct[2] * kmul(S));
  ok(rc.events.some((x) => x.type === "comboFire" && x.dmg === want) && e.lamps === 0 && hp0 - e.hp === want, `万家灯火：熄全部灯 + 阶段二最大生命 22%（${want}）`, [e.lamps, hp0 - e.hp]);
  // 灯 0 时状态行不显示灯数（没有灯）
  ok(!selectors.statusList(S, e.id).some((x) => x.key === "lamps"), "灯 0：状态行不显示");
}

/* ======================================================================
 * 随机合法指令对局（回放 / 增量 / 预览 / incoming / 拒绝）
 * ====================================================================== */
const EF = ["hp", "maxHp", "block", "alive", "marks", "intent", "str", "weak", "vuln", "burn", "suppressed", "phase", "day", "dayOff", "nightDet", "lamps"];
const PF = ["hp", "block", "energy", "hand", "draw", "discard", "traps", "down", "ready", "str", "weak", "weakNext", "clog"];
function diff(shown, S) {
  const errs = [];
  for (const k of ["turn", "phase"]) if (shown[k] !== S[k]) errs.push(k);
  if (J(shown.const) !== J(S.const)) errs.push(`const ${J(shown.const)} ≠ ${J(S.const)}`);
  for (const pid of PIDS) for (const k of PF) if (J(shown.players[pid][k]) !== J(S.players[pid][k])) errs.push(`${pid}.${k}`);
  S.enemies.forEach((e, i) => {
    const se = shown.enemies[i];
    if (!se) { errs.push("enemy " + i); return; }
    for (const k of EF) if (J(se[k]) !== J(e[k])) errs.push(`${e.id}.${k}: ${J(se[k])} ≠ ${J(e[k])}`);
    if (J(e.intent) !== J(intentView(S, e))) errs.push(`${e.id}.intent 未补发`);
  });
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
    if (rngNext(r) < 0.1) {   // 改坏：拒绝不改状态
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
      for (const ev of res.events) if (ev.type === "damage") { const o = act[ev.target] || (act[ev.target] = { dmg: 0, hpLoss: 0, douse: 0 }); o.dmg += ev.amount; o.hpLoss += ev.hpLoss; }
      for (const ev of res.events) if (ev.type === "status" && ev.key === "lamps" && ev.delta < 0) { const o = act[ev.target] || (act[ev.target] = { dmg: 0, hpLoss: 0, douse: 0 }); o.douse -= ev.delta; }
      for (const k of Object.keys(act)) { const p = pv[k] || {}; if ((p.dmg || 0) !== act[k].dmg || (p.hpLoss || 0) !== act[k].hpLoss || (p.douse || 0) !== act[k].douse) err = `预览 ≠ 结算 ${J(cmd)} ${k} ${J(p)} vs ${J(act[k])}`; }
      for (const k of Object.keys(pv)) if (pv[k].parts && pv[k].parts.reduce((s, x) => s + x.v, 0) !== pv[k].dmg) err = `分解求和 ≠ 伤害 ${k}`;
    }
    for (const ev of res.events) step(ev);
    const d = diff(shown, S);
    if (d.length && !err) err = `回放 ${J(cmd)}：${d.slice(0, 3).join("；")}`;
  }
  return { S, log, err, mid };
}
section("衡：影缚的目标在宣告时锁定（日芒被挺身 / 援护改向也不换人，意图 = 结算）");
{
  // 规则 bug 岗报、测试岗修（2026-11-22）：以前影缚出手时按"日衡此刻点名的另一人"现算，日芒被改向后 e.tgt 变成改向后的人，影缚就换去打被护住的那位（或再吃一次挺身）
  for (const taunt of [1, 2]) {
    const S = mk("B2", 5).state, sun = boss(S, "hengSun"), moon = boss(S, "hengMoon");
    ok(sun.intentId === "glare" && moon.intentId === "bind", "第 1 拍：日芒 ‖ 影缚", [sun.intentId, moon.intentId]);
    const X = sun.intent.target, Y = other(X);
    ok(moon.intent.target === Y && moon.otherTo === Y, "影缚宣告时就锁定日芒点名的另一人", [X, moon.intent, moon.otherTo]);
    // Y 挺身（taunt 层数 = 本回合能替搭档挨几下单体攻击）：日芒改打 Y；影缚本来就打 Y，不需要也不该再吃一次挺身
    S.players[Y].taunt = taunt;
    touch(S);
    ok(sun.intent.target === Y && sun.intent.redir === "taunt" && sun.intent.from === X, `挺身 ${taunt} 层：日芒意图显示改向到 ${Y}`, sun.intent);
    ok(moon.intent.target === Y, `挺身 ${taunt} 层：影缚意图仍是 ${Y}`, moon.intent);
    const shown = moon.intent.target, r0 = S.stats.redirects || 0;
    const evs = endBoth(S);
    const hitBy = (eid) => [...new Set(evs.filter((e) => e.type === "damage" && e.src === eid && e.kind === "attack").map((e) => e.target))];
    ok(J(hitBy(sun.id)) === J([Y]), `挺身 ${taunt} 层：日芒实际打 ${Y}`, hitBy(sun.id));
    ok(J(hitBy(moon.id)) === J([shown]), `挺身 ${taunt} 层：影缚实际打的人 = 意图上显示的 ${shown}（不跟着改向换人）`, hitBy(moon.id));
    ok((S.stats.redirects || 0) - r0 === 1, `挺身 ${taunt} 层：只改向 1 次（影缚没有再触发一次改向）`, (S.stats.redirects || 0) - r0);
    const clogTo = evs.filter((e) => e.type === "status" && e.key === "clog" && e.src === moon.id && e.delta > 0).map((e) => e.target);
    ok(J(clogTo) === J([shown]), "少抽落在影缚实际打到的人身上", clogTo);
  }
  // 日衡先倒下（孤秤）：影缚仍按宣告时锁定的人打（新一轮再按夜衡自己的公平点名）
  {
    const S = mk("B2", 6).state, sun = boss(S, "hengSun"), moon = boss(S, "hengMoon");
    const Y = moon.otherTo;
    sun.hp = 0; sun.alive = false; touch(S);
    ok(moon.intent && moon.intent.target === Y, "日衡在玩家回合倒下：影缚意图不变", [moon.intent, Y]);
    const evs = endBoth(S);
    const t = [...new Set(evs.filter((e) => e.type === "damage" && e.src === moon.id && e.kind === "attack").map((e) => e.target))];
    ok(J(t) === J([Y]), "日衡倒下后影缚仍打宣告时的人", t);
  }
}
section("随机合法指令对局：环暮 / 千灯（阶段一开局、阶段二开局）");
{
  let n = 0, cmds = 0, fires = 0, rots = 0, douses = 0;
  for (const enc of ["B2b", "B2c", "B2"]) for (const [seed, p2] of [[11, false], [12, false], [13, true], [14, true], [15, false]]) {
    const big = seed % 2 === 0;
    const config = { seed, enc, decks: big ? { p1: [...DECK, "t12", "t6", "tSk1", "tSk2", "t2c", "t12x2"], p2: [...DECK, "t11", "tSk1", "t2c", "tAtk0", "t12"] } : { p1: DECK, p2: DECK }, cardDefs: TC, ...(p2 ? { sim: { startPhase2: true } } : {}) };
    const f = fuzz(config, seed * 7919 + enc.length);
    n++; cmds += f.log.length; fires += f.S.stats.combo || 0;
    rots += f.S.const && f.S.const.rot ? 1 : 0;
    const q = f.S.enemies.find((x) => x.key === "qiandeng"); if (q && q.lamps < 8) douses++;
    const tag = `${enc}/seed${seed}${p2 ? "/阶段二" : ""}`;
    ok(!f.err, `随机对局 ${tag}：回放 / 增量 / 预览 / incoming / 拒绝`, f.err);
    // 同 seed 同指令序列：事件流与校验和逐位一致
    const a = createBattle(JSON.parse(JSON.stringify(config))); const b = createBattle(JSON.parse(JSON.stringify(config)));
    const ea = [...a.events], eb = [...b.events];
    for (const c of f.log) { ea.push(...apply(a.state, c).events); eb.push(...apply(b.state, c).events); }
    ok(J(ea) === J(eb) && checksum(a.state) === checksum(f.S), `确定性 ${tag}`, [checksum(a.state), checksum(f.S)]);
    // 中途 load(serialize) 接着跑
    if (f.mid) {
      const L = load(f.mid.json);
      for (const c of f.log.slice(f.mid.at)) apply(L, c);
      ok(checksum(L) === checksum(f.S), `load(serialize) 接着跑 ${tag}`);
    }
  }
  console.log(`  随机对局 ${n} 场、指令 ${cmds} 条、合体技发动 ${fires} 场、轮转过的盘 ${rots} 场、熄过灯 ${douses} 场`);
  ok(cmds > 1000, "随机对局覆盖足够多的指令", cmds);
}

if (process.env.SELFCHECK === "1") ok(false, "SELFCHECK：故意失败一条");
console.log(`${fail ? "FAIL" : "PASS"} 第二幕首领单测：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
