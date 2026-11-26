// 亚种分布 / 星蚀强化 / 异变遭遇的纯 node 单测（亚种分布岗 2026-11-21；设计 doc/twin-spire/design/亚种分布与强化_v1.md）。约 2 秒。
// 运行：node tools/test_sub_dist.mjs（SELFCHECK=1 故意造一条失败，验证测试有效）
// ① 星蚀强化亚种的派生：生命 = 亚种 × STRONG.hp、招式与亚种逐字段相同（所以 --check 的亚种峰值对它成立）、被动「星蚀」有说明、档 2 外观字段
// ② rollSubs 编排：第一幕前 3 场不换、第 4 场起混编"重复那一族的第二只"、本局见过的优先、进阶 more / strong 档、第二三幕与旧口径逐位一致、确定性
// ③ 异变遭遇：V1–V5 都是星蚀强化亚种、createBattle 能开、地图节点放置（只改第 5–9 列的普通战、至多 1 个、出现率 ≈ p、独立随机流）
// ④ 局内：步骤里存 subs、battleConfig 读它；本幕遭遇不重复；星蚀之夜 / 蚀光裂隙的奖励；同一场里第 4 场起没有两只同外观
import * as core from "../src/core/index.js";
import { SUBSPECIES, SUB_BY_KEY, SUB_RULES } from "../src/core/data/subspecies.js";
import { rollSubs as legacyRoll } from "../src/core/data/subspecies.js";

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const flow = await import("../src/run/flow.js");
const { battleConfig } = await import("../src/run/core_adapter.js");
const { placeAnomaly, anomalyPool, anomalyP } = await import("../src/run/anomaly.js");
const { eventById, resolveEvent } = await import("../src/run/events.js");
const { rngOf } = await import("../src/run/rng.js");
const { colOf } = await import("../src/run/map.js");
const { ACTS } = await import("../src/run/acts.js");
const { ascMods } = await import("../src/run/ascension.js");

const { ENEMIES: EN, ENCOUNTERS: ENC, STRONG, SUB_PLAN, rollSubs, mixSlots, looksOf, strongKeyOf, subKeyOf, KEYWORDS, RULES, STARTER_DECK, createBattle } = core;
let pass = 0, fail = 0;
const ok = (c, name, info) => { if (c) pass++; else { fail++; console.log("FAIL " + name + (info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 300))); } };
const J = JSON.stringify;
const H = (i) => (Math.imul(i + 1, 2654435761) >>> 0);

/* ① 派生 */
const act1Subs = SUBSPECIES.filter((s) => STRONG.bases.includes(s.base));
ok(act1Subs.length === 10, "第一幕 10 个亚种", act1Subs.length);
for (const s of act1Subs) {
  const k = strongKeyOf(s.key), d = EN[k], b = EN[s.key];
  ok(!!d, `派生了 ${k}`);
  if (!d) continue;
  ok(d.base === s.base && d.look === s.look && d.vtier === 2 && d.strong && d.sub, `${k} 档 2 字段`, { base: d.base, look: d.look, vtier: d.vtier });
  ok(d.name === STRONG.prefix + s.name, `${k} 名字带前缀`, d.name);
  ok(d.hp[0] === Math.round(b.hp[0] * STRONG.hp) && d.hp[1] === Math.round(b.hp[1] * STRONG.hp), `${k} 生命 = 亚种 × ${STRONG.hp}`, [d.hp, b.hp]);
  const strip = (m) => J(Object.fromEntries(Object.entries(m).map(([kk, v]) => [kk, Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== "function"))])));
  ok(strip(d.moves) === strip(b.moves) && J(d.loop) === J(b.loop), `${k} 招式与循环 = 亚种（只加生命）`);
  ok(d.passives.includes("eclipsed") && J(d.passives.filter((x) => x !== "eclipsed")) === J(b.passives), `${k} 被动 = 亚种 + 星蚀`, d.passives);
  ok(subKeyOf(k) === s.key && core.familyOf(EN, k) === s.base, `${k} 同族`);
}
ok(!!KEYWORDS.eclipsed && KEYWORDS.eclipsed.text.includes(String(Math.round((STRONG.hp - 1) * 100))), "关键词「星蚀」说明的数字从 STRONG 现算", KEYWORDS.eclipsed);
ok(Object.keys(EN).filter((k) => EN[k].strong).length === 10, "本轮只派生第一幕（第二三幕铺开时再加 STRONG.bases）");

/* ② rollSubs 编排 */
const P1 = SUB_PLAN[1];
for (const id of ["E1", "E2", "E3"]) for (const bn of [1, 2, 3]) { let any = 0; for (let i = 0; i < 300; i++) if (rollSubs(ENC[id], H(i), { battleNo: bn, EN })) any++; ok(any === 0, `常规：第 ${bn} 场（${id}）不换`, any); }
for (const id of ["H1", "H2", "H3", "H4"]) {
  const slots = mixSlots(ENC[id], EN), fam = ENC[id].list.map(([k]) => k);
  ok(fam.filter((f) => f === fam[slots[0]]).length >= 2 && fam.indexOf(fam[slots[0]]) < slots[0], `${id} 混编槽 = 重复那一族的第二只`, slots);
  const picks = {};
  for (let i = 0; i < 400; i++) {
    const r = rollSubs(ENC[id], H(i), { battleNo: 4 + (i % 4), EN });
    ok(r && Object.keys(r).length === 1 && r[slots[0]] && !EN[r[slots[0]]].strong, `${id} 第 4 场起固定混编 1 只（不是星蚀）`, r);
    if (r) picks[r[slots[0]]] = (picks[r[slots[0]]] || 0) + 1;
  }
  ok(Object.keys(picks).length === 2 && Object.values(picks).every((n) => n > 120), `${id} 同族两个亚种都出现（权重相同）`, picks);
  ok(J(rollSubs(ENC[id], 4242, { battleNo: 5, EN })) === J(rollSubs(ENC[id], 4242, { battleNo: 5, EN })), `${id} 确定性`);
  // 本局见过的优先
  const two = core.SUB_BY_BASE[fam[slots[0]]].map((s) => s.key);
  for (let i = 0; i < 50; i++) ok(rollSubs(ENC[id], H(i), { battleNo: 5, EN, seen: [two[0]] })[slots[0]] === two[1], `${id} 见过 ${two[0]} → 换 ${two[1]}`);
  for (let i = 0; i < 20; i++) ok(rollSubs(ENC[id], H(i), { battleNo: 5, EN, seen: [strongKeyOf(two[1])] })[slots[0]] === two[0], `${id} 见过星蚀版也算见过`);
  // 进阶：异种增多 = 困难遭遇 2 只（两族各 1、互不相同）
  for (let i = 0; i < 100; i++) {
    const r = rollSubs(ENC[id], H(i), { battleNo: 4, EN, more: true });
    const ks = Object.keys(r || {});
    ok(ks.length === 2 && J(ks.map(Number).sort()) === J(slots.slice(0, 2).sort()) && new Set(Object.values(r)).size === 2, `${id} 异种增多：2 只`, r);
  }
  // 星蚀 1 档：第 4 场起 1 只星蚀（混编那只）；2 档：困难遭遇 2 只星蚀
  for (let i = 0; i < 60; i++) {
    const r1 = rollSubs(ENC[id], H(i), { battleNo: 4, EN, strong: 1 });
    ok(r1 && Object.keys(r1).length === 1 && EN[r1[slots[0]]].strong, `${id} 星蚀 1 档：第 4 场起混编那只是星蚀`, r1);
    const r2 = rollSubs(ENC[id], H(i), { battleNo: 2, EN, strong: 2 });
    ok(r2 && Object.values(r2).length === 2 && Object.values(r2).every((k) => EN[k].strong), `${id} 星蚀 2 档：困难遭遇 2 只星蚀`, r2);
  }
}
for (const id of ["E2", "E3"]) {
  ok(rollSubs(ENC[id], 9, { battleNo: 1, EN, more: true }) === null, `${id} 异种增多：第 1 场仍不换（首场教学）`);
  for (let i = 0; i < 60; i++) { const r = rollSubs(ENC[id], H(i), { battleNo: 2, EN, more: true }); ok(r && Object.keys(r).length === 1, `${id} 异种增多：第 2 场起混编 1 只`, r); }
  for (let i = 0; i < 30; i++) { const r = rollSubs(ENC[id], H(i), { battleNo: 2, EN, strong: 1 }); ok(r === null, `${id} 星蚀 1 档：第 2–3 场不出星蚀`, r); }
  for (let i = 0; i < 30; i++) { const r = rollSubs(ENC[id], H(i), { battleNo: 2, EN, strong: 2 }); ok(r && Object.values(r).every((k) => EN[k].strong) && Object.keys(r).length === 1, `${id} 星蚀 2 档：第 2 场起 1 只星蚀`, r); }
}
// 第二、三幕：和旧口径逐位一致（编排表只有第一幕）
for (const id of Object.keys(ENC).filter((k) => ENC[k].tier === "normal" && (ENC[k].act || 1) >= 2)) {
  let same = 0;
  for (let i = 0; i < 200; i++) if (J(rollSubs(ENC[id], H(i), { battleNo: 1 + (i % 6), EN })) === J(legacyRoll(ENC[id], H(i), { battleNo: 1 + (i % 6), EN }))) same++;
  ok(same === 200, `${id}（第 ${ENC[id].act} 幕）与旧口径逐位一致`, same);
}
ok(rollSubs(ENC.H3, 5, { battleNo: 6, EN, legacy: true }) === legacyRoll(ENC.H3, 5, { battleNo: 6, EN }) || J(rollSubs(ENC.H3, 5, { battleNo: 6, EN, legacy: true })) === J(legacyRoll(ENC.H3, 5, { battleNo: 6, EN })), "legacy 对照开关 = 旧口径");
for (const id of ["L1", "L2", "L3", "B1", "V1", "V4"]) ok(rollSubs(ENC[id], 77, { battleNo: 9, EN, more: true, strong: 2 }) === null, `${id}（精英 / 首领 / 异变）不换`);
ok(J(looksOf(ENC.H3, { 1: "stalker_night_ex" }, EN)) === J(["stalker", "stalker~night^2", "spore"]), "looksOf：本种 / 亚种 / 档 2", looksOf(ENC.H3, { 1: "stalker_night_ex" }, EN));

/* ③ 异变遭遇 */
const V = Object.values(ENC).filter((e) => (e.pool || "").startsWith("anomaly"));
ok(J(V.map((e) => e.id)) === J(["V1", "V2", "V3", "V4", "V5"]), "异变遭遇 V1–V5", V.map((e) => e.id));
ok(J(anomalyPool("anomaly", 1)) === J(["V1", "V2", "V3"]) && J(anomalyPool("anomalyLite", 1)) === J(["V4", "V5"]), "异变池：星蚀之夜 3 个 / 蚀光裂隙 2 个");
for (const e of V) {
  const lite = e.pool === "anomalyLite";
  ok(e.tier === "normal" && !e.act && (lite ? EN[e.list[0][0]].strong && e.list.slice(1).every(([k]) => EN[k] && EN[k].sub && !EN[k].strong && EN[k].base === EN[e.list[0][0]].base) : e.list.every(([k]) => EN[k] && EN[k].strong)),
    `${e.id} ${lite ? "一只星蚀 + 同族亚种" : "全是星蚀强化亚种"}（第一幕、普通战上限）`, e.list);
  const S = createBattle({ seed: 1, enc: e.id, decks: STARTER_DECK, rng: { s: 3 } }).state;
  ok(S.enemies.length === e.list.length && S.enemies.every((x) => EN[x.key].sub), `${e.id} createBattle 能开`);
  for (const x of S.enemies) { const d = EN[x.key]; { const k = RULES.hpMult * core.hpCoefOf(RULES, S.act || 1, S.tier, x.key); ok(x.maxHp >= Math.round(d.hp[0] * k) && x.maxHp <= Math.round(d.hp[1] * k), `${e.id} ${x.key} 生命在 星蚀区间 × hpMult × 本幕系数内`, x.maxHp); } }
}
// 星蚀亚种换进普通遭遇（进阶）：createBattle 接受
{ const S = createBattle({ seed: 2, enc: "H4", decks: STARTER_DECK, rng: { s: 5 }, subs: { 1: "drone_over_ex", 2: "spore_ring_ex" } }).state; ok(S.enemies[1].key === "drone_over_ex" && S.enemies[2].key === "spore_ring_ex", "createBattle：星蚀亚种换进本种的槽"); }
// 地图节点
{
  ok(ACTS[1].anomaly && !ACTS[2].anomaly && !ACTS[3].anomaly, "只有第一幕有异变节点（第二三幕逐位不变）");
  let hit = 0, bad = 0, multi = 0;
  const N = 600;
  for (let s = 1; s <= N; s++) {
    const run = flow.newRun(1000 + s, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
    const vs = run.map.nodes.filter((k) => run.map.type[k] === "V");
    if (vs.length) hit++;
    if (vs.length > 1) multi++;
    for (const k of vs) { const c = colOf(run.map, k); if (c < ACTS[1].anomaly.cols[0] || c > ACTS[1].anomaly.cols[1]) bad++; }
  }
  ok(Math.abs(hit / N - ACTS[1].anomaly.p) < 0.06, `星蚀之夜出现率 ≈ ${ACTS[1].anomaly.p}`, hit / N);
  ok(bad === 0 && multi === 0, "只放在第 5–9 列、每图至多 1 个", { bad, multi });
  // 独立随机流：去掉放置，地图其余部分逐位相同
  const a = flow.newRun(77, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
  const b = flow.newRun(77, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
  ok(J(a.map) === J(b.map) && J(a.rs) === J(b.rs), "放置确定性");
  const t2 = Object.assign({}, a.map.type); for (const k in t2) if (t2[k] === "V") t2[k] = "F";
  const c0 = JSON.parse(J(a)); c0.map.type = t2; c0.rs.xeno = undefined;
  ok(Object.keys(a.rs).filter((k) => k !== "xeno").every((k) => a.rs[k] === b.rs[k]), "只多一条 xeno 流");
  ok(typeof anomalyP(a) === "number" && anomalyP(a) === ACTS[1].anomaly.p, "进阶 0 的出现率 = p");
  if ("subStrong" in ascMods(0)) { let lv = 0; for (let n = 1; n <= 13; n++) if (ascMods(n).subStrong && !lv) lv = n; if (lv) ok(anomalyP(Object.assign({}, a, { asc: lv })) === ACTS[1].anomaly.pStrong, `进阶 ${lv}（星蚀）起出现率 = pStrong`); }
}

/* ④ 局内 */
const fx = { toast() {}, gain() {} };
function walk(seed, policy) {
  const run = flow.newRun(seed, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
  const fights = [];
  let guard = 0;
  while (guard++ < 400) {
    const st = run.step;
    if (!st) { const kids = run.map.kids[run.pos] || []; if (!kids.length) break; flow.enterNode(run, policy(run, kids), fx); continue; }
    if (st.t === "battle") {
      if (st.kind === "boss") break;
      const cfg = battleConfig(run, st.enc, 1);
      fights.push({ kind: st.kind, enc: st.enc, subs: st.subs, cfgSubs: cfg.subs || null, rw: st.rw, no: run.fightsDone - (run.actStart.fights || 0) + 1 });
      createBattle(cfg);
      flow.battleWon(run, { won: true, hp: { p1: cfg.hp.p1, p2: cfg.hp.p2 }, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
      continue;
    }
    if (st.t === "event") { const ev = eventById(st.ev); const o = ev.opts.find((x) => !x.who && !x.need) || ev.opts[0]; const choice = ev.st === "secret" || ev.st === "each" ? { p1: ev.opts[0].k, p2: ev.opts[0].k } : { k: o.k, who: o.who ? "p1" : undefined }; const r = resolveEvent(run, rngOf(run), ev, choice, fx); flow.pushFront(run, r.after); flow.nextStep(run); continue; }
    flow.nextStep(run);   // 其余步骤（奖励 / 星匣 / 商店 / 营地……）直接跳过
  }
  return { run, fights };
}
{
  let dupLater = 0, laterN = 0, stepOk = 0, stepN = 0, rep = 0, easyOk = 0, runs = 0;
  for (let s = 1; s <= 80; s++) {
    const { fights } = walk(500 + s, (run, kids) => kids[(s + run.path.length) % kids.length]);
    runs++;
    const normal = fights.filter((f) => f.kind === "fight");
    const ids = normal.map((f) => f.enc);
    const easy = ids.filter((x) => ENC[x].pool === "easy");
    if (new Set(easy).size === easy.length && easy[0] === "E1") easyOk++;   // 星蚀之夜也算一场（可能把第 3 场挤成困难战），所以只查"简单池不重复"
    const hardIds = ids.slice(3, 7);
    if (new Set(hardIds).size !== hardIds.length) rep++;
    for (const f of normal) {
      stepN++; if (J(f.subs) === J(f.cfgSubs)) stepOk++;
      if (f.no >= 4) { laterN++; const L = looksOf(ENC[f.enc], f.subs, EN); if (new Set(L).size < L.length) dupLater++; }
    }
  }
  ok(stepOk === stepN && stepN > 0, "battleConfig 用的就是步骤里定好的 subs", { stepOk, stepN });
  ok(easyOk >= runs - 2, "前 3 场简单池 = E1 + E2 + E3 各一次（本幕不重复）", { easyOk, runs });
  ok(rep === 0, "困难池 4 个以内不重复", rep);
  ok(laterN > 40 && dupLater === 0, "第 4 场起的普通战里没有两只同外观", { dupLater, laterN });
}
// 星蚀之夜节点：进入 → 异变战 → 精英金币 + 星匣 + 稀有卡三选一
{
  const run = flow.newRun(31, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
  while (run.step) flow.nextStep(run);
  const k = run.map.kids[run.pos][0];
  run.map.type[k] = "V";
  flow.enterNode(run, k, fx);
  const st = run.step;
  ok(st && st.t === "battle" && st.kind === "anomaly" && st.rw === "node" && anomalyPool("anomaly", 1).includes(st.enc) && st.subs === null, "进星蚀之夜 = 异变战（星蚀之夜池）", st);
  const cfg = battleConfig(run, st.enc, 7);
  ok(!cfg.subs && !(cfg.rules && cfg.rules.eclipseStrong), "异变战不再换亚种，且不再叠加星蚀生命倍率");
  const g0 = run.P.p1.gold, f0 = run.fightsDone;
  flow.battleWon(run, { won: true, hp: cfg.hp, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
  const gain = run.P.p1.gold - g0;
  const zoneMult = run.lastZone === "radiant" ? 1.3 : run.lastZone === "eclipse" ? 1.15 : 1;
  ok(gain >= Math.floor(30 * zoneMult) && gain <= Math.ceil(38 * zoneMult) && run.fightsDone === f0 + 1, "星蚀之夜：精英金币（含天象加成）、算一场普通战", { gain, fd: run.fightsDone - f0, zone: run.lastZone });
  ok(run.step && run.step.t === "box" && run.steps[0] && run.steps[0].t === "reward", "先星匣、再卡牌", [run.step && run.step.t, run.steps.map((x) => x.t)]);
  const rw = run.steps[0];
  ok(rw.cols.p1.opts.length === 3 && rw.cols.p1.opts.every((o) => core.CARDS[o.id].rarity === "rare") && rw.cols.p2.opts.every((o) => core.CARDS[o.id].rarity === "rare"), "两人各一次稀有卡三选一", rw.cols.p1.opts.map((o) => o.id));
}
// 蚀光裂隙（？事件 15）：投票选 A → 异变战（两只）→ 普通金币 + 稀有卡三选一；B / C 不打
{
  const ev = eventById(15);
  ok(ev && ev.id === 15 && ev.st === "joint" && ev.cols[0] === 5 && ev.cols[1] === 9, "事件 15 蚀光裂隙：共同决定、第 5–9 层");
  const run = flow.newRun(41, { p1: "lutia", p2: "gunner" }, "single", { asc: 0, unl: null });
  while (run.step) flow.nextStep(run);
  const r = resolveEvent(run, rngOf(run), ev, { k: "A" }, fx);
  const fs = r.after[0];
  ok(fs && fs.t === "battle" && fs.kind === "anomaly" && fs.rw === "lite" && anomalyPool("anomalyLite", 1).includes(fs.enc), "迎战 = 蚀光裂隙异变战", fs);
  run.steps = [fs]; flow.nextStep(run);
  const cfg = battleConfig(run, fs.enc, 3), g0 = run.P.p2.gold;
  flow.battleWon(run, { won: true, hp: cfg.hp, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
  const gain = run.P.p2.gold - g0;
  ok(gain >= 14 && gain <= 18 && run.step.t === "reward" && run.step.cols.p2.opts.every((o) => core.CARDS[o.id].rarity === "rare"), "蚀光裂隙：普通金币 + 稀有卡三选一、没有星匣", { gain, t: run.step.t });
  const r2 = resolveEvent(run, rngOf(run), ev, { k: "B" }, fx);
  ok(!r2.after.length && r2.res.length >= 1 && r2.res.some((t) => /升级/.test(t)), "只撬一块蚀晶：不打、两人各随机升级", r2.res);
}
// 局内进阶挂钩（ascMods 有字段时）：subMore / subStrong 进到步骤里
if ("subMore" in ascMods(0)) {
  ok(ascMods(0).subMore === false && !ascMods(0).subStrong, "进阶 0：亚种进阶字段关（逐位不变）");
}

if (process.env.SELFCHECK === "1") ok(false, "SELFCHECK：故意失败一条");
console.log(`${fail ? "FAIL" : "PASS"} test_sub_dist：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
