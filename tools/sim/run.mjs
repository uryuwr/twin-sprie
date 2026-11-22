// 第一幕数值自检：标准牌组 vs 第一幕遭遇
// 运行（单进程、单线程，默认样本 < 1 秒）：
//   node tools/sim/run.mjs              每个遭遇 × 两种画像 × 200 场
//   node tools/sim/run.mjs --n 1000     加样本（先确认没有别的模拟在跑）
//   node tools/sim/run.mjs --act        串联整幕（血量继承、营火回 30%），看到首领时的剩余血量与整幕通过率
//   node tools/sim/run.mjs --seed 7     换种子
//   node tools/sim/run.mjs --deck D0    所有遭遇改用指定牌组（弱牌组敏感度）
//   node tools/sim/run.mjs --dummy      木桩：量各牌组全队每回合全力输出
//   node tools/sim/run.mjs --star       改用星痕对拍版牌组；再加 --nocoop 得到"不配合"对照组
//   node tools/sim/run.mjs --star --realtrap   护星用真伏星（机器人发 setTrap，被攻击时触发 / 保留 / 兜底由 core 结算）；
//                                       默认是"任一人 8 格挡"的近似版（基线按它标定）
//   node tools/sim/run.mjs --check      红线 2/3/6 静态检查：玩家不出牌、成长型敌人（growth）按力量封顶，"凝视：？"按同时打两人，
//                                       每个遭遇按列表里写的意图起点各跑一场、满 24 回合，单回合单人伤害不得超过上限。
//                                       只覆盖遭遇表里的起点组合，不是"所有意图错位组合"；条件成长（掠食者同伴已死 +2）、
//                                       R1′ / §3.4③ 的数据表扫描在 tools/test_core.mjs 的红线一节
//   node tools/sim/run.mjs --loop       闭环 v1.2（露缇亚 p1 + 火枪少女 p2）：真卡表、三人差异化起始牌、起始遗物，机器人预演估值（tools/sim/loop.mjs）；
//                                       每个遭遇 × 两种画像（默认 N = 60）
//   node tools/sim/run.mjs --act --loop 整幕（v1.2 地图口径：普通战 4.5 + 精英 1.0、第 1 场首手固定、战后星魂 20% 复活、真奖励 + 隐性偏置、
//                                       商店删 1 打击、营地回 30% 或锻星），配合 / 不配合两组 + 中点（默认 N = 150，约 1 分钟）
//                                       --hpmult 1.1 临时改全局生命倍率（只看方向；定稿改 src/core/rules.js）
//                                       v1.3 起默认按局内流程拿遗物（开局物资、第 6 列宝箱星匣、精英星匣，15% 附赠共鸣遗物）；
//                                       --norelic 不拿遗物（v1.2 口径，对照用）
//                                       --approx 首领星座用 2026-11-21 前的近似（两人各 ≥ 2 张牌 60% 连成），core 不开星座盘：前后对比用
//   —— 模拟链（数值框架 §8.7；2026-11-21）：上一幕的幕末快照喂给下一幕 ——
//   node tools/sim/run.mjs --act --loop --n 300 --dump work/sim_chain/a1.jsonl          第一幕整幕，通关局的幕末状态写成 JSONL
//   node tools/sim/run.mjs --act 2 --loop --from work/sim_chain/a1.jsonl [--dump a2.jsonl] [--boss B2]
//                                       第二幕条件通过率（按组别抽快照 → 过幕回满 → 首领奖励 → 着陆物资 → 第二幕路线）；第三幕、终幕同理
//   node tools/sim/run.mjs --dummy --from work/sim_chain/a1.jsonl                       快照牌组的全队全力输出（回填 §8.2）
// 输出：回合数 p50/p90、每人掉血 p50/p90、倒地率、团灭率、单回合单人峰值伤害 vs 红线上限、打断次数。
// 目标带见 doc/twin-spire/design/数值框架_v1.md §5.2。
import { fight, mulberry32, RULES } from "./engine.mjs";
import { ENCOUNTERS } from "./act1.mjs";
import { DECKS as BASE_DECKS, STAR_DECKS } from "./cards.mjs";
import { fightLoop, runActLoop, dummyLoop, setApprox } from "./loop.mjs";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { capsOf } from "../../src/core/engine.js";
import { ENCOUNTERS as CORE_ENC, ENEMIES as CORE_ENEMIES, SUB_BY_BASE, SUB_PLAN, mixSlots } from "../../src/core/index.js";
import { ascBattleRules } from "../../src/run/ascension.js";
import { lockedForSim } from "../../src/run/meta.js";

const args = process.argv.slice(2);
// --asc N（局外成长岗 2026-11-21）：进阶 N 的全部修正（src/run/ascension.js；--check 也按它改写）；--lock all|<星图点>：局外解锁对照（all = 新玩家全锁）
const ASC_ONLY = args.includes("--asc-only");   // --asc-only N：只开第 N 级这一条（诊断单条修正的影响）
const ASC = (() => { const i = args.indexOf("--asc") >= 0 ? args.indexOf("--asc") : args.indexOf("--asc-only"); return i >= 0 ? Number(args[i + 1]) | 0 : 0; })();
const LOCK = (() => { const i = args.indexOf("--lock"); return i >= 0 ? lockedForSim(args[i + 1]) : null; })();
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const N = arg("--n", 200), SEED = arg("--seed", 1);
// --star：改用星痕对拍版牌组（D0→S0…）；--nocoop：两人不引爆、不刻印（"各打各的"对照组）
const STAR = args.includes("--star"), NOCOOP = args.includes("--nocoop"), REALTRAP = args.includes("--realtrap");
const DECKS = STAR ? { ...BASE_DECKS, D0: STAR_DECKS.S0, D1: STAR_DECKS.S1, D2: STAR_DECKS.S2 } : BASE_DECKS;
const DECK_OVERRIDE = (() => { const i = args.indexOf("--deck"); return i >= 0 ? args[i + 1] : null; })(); // 例：--deck D0 看弱牌组敏感度
const PROFILES = { 谨慎: { bw: 1.3, noCoop: NOCOOP, realTrap: REALTRAP }, 激进: { bw: 0.8, noCoop: NOCOOP, realTrap: REALTRAP } };

// 目标带（p50）：[回合下限, 回合上限, 每人掉血下限, 每人掉血上限]
const BANDS = {
  E: [2, 4, 1, 7], H: [3, 5, 2, 10], L: [5, 8, 10, 22], B: [8, 11, 15, 32], // 偏硬核（制作人 2026-11-20）
};
const q = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
const pct = (x) => (100 * x).toFixed(0) + "%";

function runEncounters() {
  const t0 = Date.now();
  console.log(`N=${N} seed=${SEED}  上限(普通/精英/首领)=${RULES.caps.normal}/${RULES.caps.elite}/${RULES.caps.boss}  蓄力上限 精英/首领=${RULES.chargedCaps.elite}/${RULES.chargedCaps.boss}`);
  console.log("遭遇 | 画像 | 回合 p50/p90 | 每人掉血 p50/p90 | 倒地 | 团灭 | 峰值/上限 | 超限场 | 打断/场 | 点名占比p90 | 输出占比p90 | 带内");
  for (const [name, enc] of Object.entries(ENCOUNTERS)) {
    for (const [pn, profile] of Object.entries(PROFILES)) {
      const r = mulberry32(SEED * 7919 + name.length * 131 + pn.length);
      const rounds = [], loss = [], peaks = [], tshare = [], dshare = [];
      const share = (o) => { const t = o.A + o.B; return t > 0 ? Math.max(o.A, o.B) / t : 0.5; };
      let downs = 0, wipes = 0, breaches = 0, breaks = 0;
      for (let i = 0; i < N; i++) {
        const f = fight(enc, { r, profile, decks: DECKS[DECK_OVERRIDE || enc.deck] });
        rounds.push(f.rounds); loss.push(f.loss.A, f.loss.B); peaks.push(f.peak);
        tshare.push(share(f.tgtDmg)); dshare.push(share(f.dmgBy));
        if (f.downs) downs++; if (f.result === "wipe") wipes++; if (f.capBreaches) breaches++; breaks += f.breaks;
      }
      const cap = Math.max(RULES.caps[enc.tier], RULES.chargedCaps[enc.tier]);
      const band = BANDS[name[0]];
      const r50 = q(rounds, 0.5), l50 = q(loss, 0.5);
      const ok = r50 >= band[0] && r50 <= band[1] && l50 >= band[2] && l50 <= band[3];
      console.log(`${name} | ${pn} | ${r50}/${q(rounds, 0.9)} | ${l50}/${q(loss, 0.9)} | ${pct(downs / N)} | ${pct(wipes / N)} | ${Math.max(...peaks)}/${cap} | ${pct(breaches / N)} | ${(breaks / N).toFixed(2)} | ${pct(q(tshare, 0.9))} | ${pct(q(dshare, 0.9))} | ${ok ? "是" : "否"}`);
    }
  }
  console.log(`耗时 ${Date.now() - t0} ms`);
}

// 整幕串联：E E E H L H 营火(升级,不回血) H L 营火(回 30%) B；胜利后倒地者以 1 血复活
function runAct() {
  const t0 = Date.now();
  const pick = (r, prefix) => { const ks = Object.keys(ENCOUNTERS).filter((k) => k.startsWith(prefix)); return ks[Math.floor(r() * ks.length)]; };
  const path = ["E", "E", "E", "H", "L", "H", "smith", "H", "L", "rest", "B"];
  for (const [pn, profile] of Object.entries(PROFILES)) {
    const r = mulberry32(SEED * 104729 + pn.length);
    const hpAtBoss = [], deathAt = {}; let clears = 0, reachBoss = 0;
    for (let i = 0; i < N; i++) {
      let hp = { A: RULES.maxHp, B: RULES.maxHp }, dead = false;
      for (const step of path) {
        if (step === "smith") continue; // 升级已折算进 D2 牌组
        if (step === "rest") { for (const k of ["A", "B"]) hp[k] = Math.min(RULES.maxHp, hp[k] + Math.round(RULES.maxHp * 0.3)); continue; }
        if (step === "B") { reachBoss++; hpAtBoss.push(hp.A, hp.B); }
        const name = pick(r, step), enc = ENCOUNTERS[name];
        const f = fight(enc, { r, profile, decks: DECKS[enc.deck], hp });
        if (f.result !== "win") { dead = true; deathAt[name] = (deathAt[name] || 0) + 1; break; }
        hp = { A: Math.max(1, f.hpEnd.A), B: Math.max(1, f.hpEnd.B) };
      }
      if (!dead) clears++;
    }
    const deaths = Object.entries(deathAt).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(" ");
    console.log(`[整幕 ${pn}] 通关 ${pct(clears / N)}  到首领 ${pct(reachBoss / N)}  到首领时每人血量 p10/p50 = ${q(hpAtBoss, 0.1)}/${q(hpAtBoss, 0.5)}  止步于: ${deaths || "无"}`);
  }
  console.log(`耗时 ${Date.now() - t0} ms`);
}

// 木桩：不攻击、不加格挡，量"全力输出"——每回合全队伤害（前 6 回合平均）
function runDummy() {
  for (const dk of ["D0", "D1", "D2"]) {
    const r = mulberry32(SEED + dk.length * 31 + dk.charCodeAt(1));
    const per = [];
    for (let i = 0; i < N; i++) {
      const f = fight({ tier: "boss", list: [["dummy", 0]], maxRounds: 6 }, { r, profile: PROFILES.谨慎, decks: DECKS[dk] });
      per.push(f.dummyDmg / 6);
    }
    console.log(`[木桩 ${dk}] 全队每回合全力输出 p10/p50/p90 = ${q(per, 0.1).toFixed(1)}/${q(per, 0.5).toFixed(1)}/${q(per, 0.9).toFixed(1)}`);
  }
}

// 静态检查：每个遭遇（首领另查阶段二）× 每个起点 —— 玩家不出牌，敌人跑满 24 回合
function runCheck() {
  let fails = 0;
  // 遍历 core 的全部遭遇（第二幕起的也查；act1.mjs 的 ENCOUNTERS 只收第一幕，给整幕路径用）
  const all = Object.values(CORE_ENC).map((e) => [`${e.id} ${e.name}`, { id: e.id, tier: e.tier, list: e.list }]);
  // 终幕（终幕首领规则程序岗 2026-11-21）：phase3List（经纬第三段：经纬之心）另跑一场"阶段三"；echoes（织机守卫的三个回响变体）阶段一逐个扫（含孢冠回响的孢囊）
  const cases = all.flatMap(([n, e]) => {
    const ce = CORE_ENC[e.id] || {};
    if (e.tier !== "boss") return [[n, e, false]];
    const out = [[n + "·阶段一", e, false], [n + "·阶段二", e, true]];
    if (ce.phase3List) out.push([n + "·阶段三", e, 3]);
    for (const ec of (ce.echoes || []).slice(1)) out.push([n + "·阶段一·回响" + ec, e, false, ec]);
    return out;
  });
  for (const [name, enc, p2, echo] of cases) {
    const r = mulberry32(1);
    const core = CORE_ENC[enc.id] || {};
    // 阶段二由"生成新本体"进入的首领（衡：两半都倒下 → 合衡）：用遭遇表的 phase2List 直接开一场；阶段三（经纬之心）同理用 phase3List
    const e2 = p2 === 3 ? { tier: enc.tier, list: core.phase3List, act: core.act, maxRounds: 24 } : p2 && core.phase2List ? { tier: enc.tier, list: core.phase2List, act: core.act, maxRounds: 24 } : { ...enc, maxRounds: 24 };
    const ar = ASC ? ascBattleRules(ASC, enc.tier, core.act || 1, 99) : null;   // 进阶：按最坏口径（第 4 场后，凝视改写开）
    const f = fight(e2, { r, profile: PROFILES.谨慎, decks: DECKS.D0, passive: true, worstStr: true, startPhase2: !!p2, rules: ar || undefined, ...(echo ? { echo } : {}) });
    const ok = f.capBreaches === 0;
    if (!ok) fails++;
    const act = core.act || 1;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}  最坏单回合单人 ${f.peak}  上限 ${capsOf(RULES, act, false)[enc.tier]}（蓄力 ${capsOf(RULES, act, true)[enc.tier]}）  超限回合 ${f.capBreaches}`);
  }
  // 敌人亚种（敌人变体 v1，2026-11-21）：每个普通遭遇 × 每个可换的槽 × 每个亚种（局内 rollSubs 每场至多换 1 只，所以单换覆盖全部情况）
  for (const e of Object.values(CORE_ENC)) {
    if (e.tier !== "normal") continue;
    e.list.forEach(([k], i) => {
      for (const s of SUB_BY_BASE[k] || []) {
        if (!CORE_ENEMIES[s.key]) continue;
        const list = e.list.map((x, j) => (j === i ? [s.key, x[1]] : x));
        const f = fight({ tier: e.tier, list, act: e.act, maxRounds: 24 }, { r: mulberry32(1), profile: PROFILES.谨慎, decks: DECKS.D0, passive: true, worstStr: true, startPhase2: false });
        const ok = f.capBreaches === 0;
        if (!ok) fails++;
        console.log(`${ok ? "PASS" : "FAIL"} 亚种 ${e.id}[${i}→${s.key}] ${s.name}  最坏单回合单人 ${f.peak}  上限 ${capsOf(RULES, e.act || 1, false)[e.tier]}  超限回合 ${f.capBreaches}`);
      }
    });
  }
  // 亚种编排（亚种分布岗 2026-11-21）：有编排表（SUB_PLAN）的幕，一场可能换 2 只（进阶·异种增多 / 星蚀 2 档）——按 mixSlots 取最多会换的槽，
  // 枚举每个槽的全部亚种组合（同一场不会换成同一个亚种）；星蚀强化亚种只加生命、招式与亚种相同，峰值与对应亚种组合一致（tools/test_sub_dist.mjs 守住）
  for (const e of Object.values(CORE_ENC)) {
    const P = SUB_PLAN[e.act || 1];
    if (e.tier !== "normal" || !P || (e.pool || "").startsWith("anomaly")) continue;
    const hard = e.pool === "hard";
    const nMax = Math.max(P.mix, (hard && P.more.mixHard) || P.more.mix, ...Object.values(P.strong).map((x) => (hard && x.nHard) || x.n));
    const slots = mixSlots(e, CORE_ENEMIES).slice(0, nMax);
    if (slots.length < 2) continue;
    const opts = slots.map((i) => (SUB_BY_BASE[e.list[i][0]] || []).filter((x) => CORE_ENEMIES[x.key]).map((x) => x.key));
    const walk = (j, pick) => {
      if (j === slots.length) {
        if (new Set(pick).size < pick.length) return;
        const list = e.list.map((x, i) => (slots.includes(i) ? [pick[slots.indexOf(i)], x[1]] : x));
        const ar = ASC ? ascBattleRules(ASC, e.tier, e.act || 1, 99) : null;   // --check --asc N：编排组合也按进阶最坏口径（横扫 / 凝视改写）查
        const f = fight({ tier: e.tier, list, act: e.act, maxRounds: 24 }, { r: mulberry32(1), profile: PROFILES.谨慎, decks: DECKS.D0, passive: true, worstStr: true, startPhase2: false, rules: ar || undefined });
        const ok = f.capBreaches === 0;
        if (!ok) fails++;
        console.log(`${ok ? "PASS" : "FAIL"} 编排 ${e.id}[${slots.map((i, k) => i + "→" + pick[k]).join(",")}]  最坏单回合单人 ${f.peak}  上限 ${capsOf(RULES, e.act || 1, false)[e.tier]}  超限回合 ${f.capBreaches}`);
        return;
      }
      for (const k of opts[j]) walk(j + 1, pick.concat(k));
    };
    walk(0, []);
  }
  console.log(fails ? `红线 2 静态检查：${fails} 项不通过` : "红线 2 静态检查：全部通过");
}

// —— 闭环 v1.2：露缇亚 + 火枪少女（真卡表）——
const LOOP = args.includes("--loop");
const HPM = (() => { const i = args.indexOf("--hpmult"); return i >= 0 ? Number(args[i + 1]) : null; })();
const LOOP_CHARS = { p1: "lutia", p2: "gunner" };
const CPCT = (() => { const i = args.indexOf("--combopct"); return i >= 0 ? Number(args[i + 1]) : null; })();   // --combopct 0.15：临时改本幕合体技比例（只看方向；定稿改 src/core/rules.js comboPct）
// --comboat 3：【诊断】本幕首领星位盘的合体技解锁数临时改 N（改内存里的敌人表，不改文件）
const CAT = (() => { const i = args.indexOf("--comboat"); return i >= 0 ? Number(args[i + 1]) : null; })();
if (CAT != null) for (const e of Object.values(CORE_ENC)) if ((e.act || 1) === (Number((args[args.indexOf("--act") + 1]) || 1))) for (const [k] of e.list.concat(e.phase2List || [])) { const d = CORE_ENEMIES[k]; if (d && d.constellation) d.constellation.comboAt = CAT; }
const loopRules = () => Object.assign(HPM ? { hpMult: HPM } : {}, CPCT != null ? { comboPct: Object.assign({}, RULES.comboPct, { [ACT_N]: CPCT }) } : {});
const NORELIC = args.includes("--norelic");
const APPROX = args.includes("--approx");
setApprox(APPROX);   // v1.3：整幕默认按局内流程拿遗物（开局物资、宝箱、精英星匣）；--norelic 回到 v1.2 口径对照
function runLoopEncounters() {
  const t0 = Date.now(), n = args.includes("--n") ? N : 60;
  console.log(`[闭环 v1.2 露缇亚 + 火枪少女，起始牌组] N=${n} seed=${SEED}${HPM ? " hpMult=" + HPM : ""}`);
  console.log("遭遇 | 画像 | 回合 p50/p90 | 每人掉血 p50/p90 | 倒地 | 团灭 | 峰值/上限 | 改向/场 | 带内");
  for (const [name, enc] of Object.entries(ENCOUNTERS)) {
    for (const [pn, profile] of Object.entries(PROFILES)) {
      const r = mulberry32(SEED * 7919 + name.length * 131 + pn.length);
      const rounds = [], loss = [], peaks = [];
      let downs = 0, wipes = 0, red = 0;
      for (let i = 0; i < n; i++) {
        const f = fightLoop(enc.id, { rng: r.state, prof: profile, chars: LOOP_CHARS, firstBattle: enc.id === "E1", rules: loopRules() });
        rounds.push(f.rounds); loss.push(f.loss.A, f.loss.B); peaks.push(f.peak); red += f.redirects;
        if (f.downs) downs++; if (f.result === "wipe") wipes++;
      }
      const cap = Math.max(RULES.caps[enc.tier], RULES.chargedCaps[enc.tier]);
      const band = BANDS[name[0]];
      const r50 = q(rounds, 0.5), l50 = q(loss, 0.5);
      const ok = r50 >= band[0] && r50 <= band[1] && l50 >= band[2] && l50 <= band[3];
      console.log(`${name} | ${pn} | ${r50}/${q(rounds, 0.9)} | ${l50}/${q(loss, 0.9)} | ${pct(downs / n)} | ${pct(wipes / n)} | ${Math.max(...peaks)}/${cap} | ${(red / n).toFixed(2)} | ${ok ? "是" : "否"}`);
    }
  }
  console.log(`耗时 ${Date.now() - t0} ms`);
}
// —— 模拟链（数值框架 §8.7 第 1 步；卡牌与数值主笔 2026-11-21）——
//   --act N（N 缺省 1）--dump <文件>：每局"过了本幕"的幕末状态写一行 JSONL（组别、种子、局号、两人牌组含升级、遗物、生命 / 最大生命、金币、
//       稀有软保底、删卡次数、已打场数）；先写 <文件>.tmp 再改名（卡牌与数值/坑 #23）。
//   --act N --from <文件>：第 N 幕（N ≥ 2）按组别从上一幕快照开局（第 i 局用该组第 i % 张数 份快照）→ 过幕回满 → 上一幕首领奖励 → 着陆物资 → 本幕路线；
//       输出条件通过率（Wilson 95% 区间）、每档回合 / 掉血、死因分布、到首领血量、合体技发动率、中点与差，对照数值框架 §8.6 的目标带。
//   --boss <遭遇 id>：固定本幕首领（同幕三首领各跑一遍，通过率相差 ≤ 5 个百分点）。
//   --aggressive-only：只跑参与中点和配合差计算的两个激进组，各组种子与完整四组一致。
//   --dummy --from <文件>：快照牌组打 6 回合木桩，量全队每回合全力输出（§8.7 第 3 步：回填 §8.2 的输出假设）。
const optStr = (k) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : null; };
const ACT_N = (() => { const v = Number(optStr("--act")); return Number.isFinite(v) && v >= 1 ? v : 1; })();
const DUMP = optStr("--dump"), FROM = optStr("--from"), BOSS = optStr("--boss"), NOT3 = args.includes("--noT3");
const GUARD = optStr("--guard");   // --guard <G4a|G4b|G4c>：固定终幕守关首领（三位各跑一遍比同档）
const ANOM = optStr("--anomaly");   // --anomaly node|lite：每局都走一次异变遭遇（node = 星蚀之夜换掉宝箱后第一场困难战；lite = 宝箱后多一场蚀光裂隙）（亚种分布岗 2026-11-21）
const ARW = optStr("--anom-rw");   // --anom-rw full|relic|rare：星蚀之夜奖励口径（诊断）
const SUBO = (() => { const s = optStr("--subopts"); return s ? JSON.parse(s) : null; })();   // --subopts '{"more":true,"strong":1}'：亚种进阶档单条诊断（覆盖 ascMods 的 subMore / subStrong）
const NOSUB = args.includes("--nosub");   // --nosub：不换入敌人亚种（对照组；敌人变体 v1）   // --noT3：奖励不出 v1.5 扩充卡（对照组）
// 各幕目标（数值框架 §8.6；中点 = 激进配合与激进不配合的平均）
const ACT_BANDS = {
  // v1.8（卡牌与数值岗 2026-11-22）："不配合"组 = 各玩各的（SIM_NOCOOP_OLD=1 才是旧的完全不配合）；中点不变，配合差目标 15–20（配合是加成、不是前提），配合 / 各玩各的两带由中点 ± 差的一半推出
  1: { mid: 70, coop: [77, 80], nocoop: [60, 63], gap: 20, note: "v1.8 第一幕" },
  2: { mid: 60, coop: [67, 70], nocoop: [50, 53], gap: 20, note: "v1.8 第二幕" },
  3: { mid: 55, coop: [62, 65], nocoop: [45, 48], gap: 20, note: "v1.8 第三幕" },
  4: { mid: 80, coop: [87, 90], nocoop: [70, 73], gap: 20, note: "v1.8 终幕" },
};
const wilson = (k, n) => { if (!n) return [0, 0]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - w) / d, (c + w) / d]; };
/** 读快照（JSONL），按组别分组。 */
function loadSnaps(file) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((s) => s.trim());
  const by = {};
  for (const s of lines) { const o = JSON.parse(s); (by[o.group] || (by[o.group] = [])).push(o); }
  return by;
}
function runLoopAct() {
  const t0 = Date.now(), n = args.includes("--n") ? N : 150, act = ACT_N;
  const snaps = FROM ? loadSnaps(FROM) : null;
  if (act > 1 && !snaps) throw new Error(`--act ${act} 要从上一幕快照开局：先跑 --act ${act - 1} --loop --dump <文件>，再加 --from <文件>`);
  console.log(`[闭环 整幕 第 ${act} 幕 露缇亚 + 菲尔] N=${n} seed=${SEED}${ASC ? (ASC_ONLY ? " 只开进阶第 " + ASC + " 级" : " 进阶 " + ASC) : ""}${LOCK ? " 局外锁 " + LOCK.tag : ""}${HPM ? " hpMult=" + HPM : ""}${BOSS ? " 首领=" + BOSS : ""}${NOT3 ? " 不出 T3 扩充卡（对照）" : ""}（普通战 4.5 / 精英 1.0、战后 20% 复活、真奖励 + 偏置${NORELIC ? "、不拿遗物（v1.2 口径）" : act === 1 ? "、开局物资 + 宝箱 / 精英星匣遗物" : "、过幕回满 + 首领奖励 + 着陆物资 + 宝箱 / 精英星匣遗物"}）`);
  if (snaps) console.log(`快照 ${FROM}：` + Object.entries(snaps).map(([g, a]) => `${g} ${a.length} 份（第 ${a[0].act} 幕末）`).join("、"));
  const res = {}, dumpLines = [], deathKinds = {};
  for (const coop of [true, false]) for (const [pn, base] of Object.entries(PROFILES)) {
    if (args.includes("--aggressive-only") && pn !== "激进") continue;
    const profile = { ...base, noCoop: !coop };
    const tag = `${coop ? "配合" : "不配合"}·${pn}`;
    // 第一幕的种子公式不变（基线逐位一致）；第 N 幕另加偏移，和上一幕的随机流不重合
    const r = mulberry32(SEED * 104729 + pn.length + (coop ? 0 : 17) + (act > 1 ? act * 7919 : 0));
    const pool = snaps ? snaps[tag] || [] : null;
    if (snaps && !pool.length) { console.log(`[${tag}] 快照里没有这一组（上一幕全部失败？），跳过`); res[tag] = null; continue; }
    let clears = 0, reach = 0, fights = 0, rewards = 0, biased = 0, red = 0, subFights = 0, strongN = 0, anomN = 0, anomWin = 0;
    const hpAtBoss = [], deathAt = {}, dk = { normal: 0, elite: 0, boss: 0, anomaly: 0, guard: 0 }, tier = { normal: { r: [], l: [] }, elite: { r: [], l: [] }, boss: { r: [], l: [] }, anomaly: { r: [], l: [] }, guard: { r: [], l: [] } }, share = [];   // guard：终幕守关首领
    let bossFights = 0, bossCons = 0, bossCombo = 0;
    for (let i = 0; i < n; i++) {
      const start = pool ? pool[i % pool.length] : null;
      const o = runActLoop({ rng: r.state, prof: profile, chars: LOOP_CHARS, rules: loopRules(), noRelic: NORELIC, act, start, boss: BOSS, guard: GUARD, noT3: NOT3, asc: ASC, ascOnly: ASC_ONLY, lock: LOCK, noSub: NOSUB, anomaly: ANOM, subOpts: SUBO, anomRw: ARW });
      subFights += o.subs || 0; strongN += o.strong || 0;
      for (const f of o.log) if (f.kind === "anomaly") { anomN++; if (f.win) anomWin++; }
      for (const f of o.log) {
        tier[f.kind].r.push(f.rounds); tier[f.kind].l.push(...f.loss); const t = f.dmg[0] + f.dmg[1]; if (t > 0) share.push(f.dmg[1] / t);
        if (f.kind === "boss") { bossFights++; bossCons += f.cons || 0; if (f.combo) bossCombo++; }
      }
      fights += o.fights; rewards += o.rewards; biased += o.biased; red += o.redirects;
      if (o.hpAtBoss) { reach++; hpAtBoss.push(...o.hpAtBoss); }
      if (o.clear) { clears++; if (DUMP) dumpLines.push(JSON.stringify({ group: tag, coop, prof: pn, seed: SEED, idx: i, from: start ? start.idx : null, ...o.end, ...(ASC ? { asc: ASC } : {}) })); }
      else { deathAt[o.deathAt] = (deathAt[o.deathAt] || 0) + 1; dk[o.deathKind]++; }
    }
    res[tag] = clears / n;
    deathKinds[tag] = dk;
    const [lo, hi] = wilson(clears, n);
    const deaths = Object.entries(deathAt).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(" ");
    const nd = n - clears;
    console.log(`[${tag}] ${act > 1 ? "条件通过" : "通关"} ${pct(clears / n)}（95% ${pct(lo)}–${pct(hi)}）  到首领 ${pct(reach / n)}  到首领时每人血量 p10/p50 = ${hpAtBoss.length ? q(hpAtBoss, 0.1) + "/" + q(hpAtBoss, 0.5) : "-"}  ` +
      `场均战斗 ${(fights / n).toFixed(1)}${NOSUB ? "" : `  亚种 ${(subFights / n).toFixed(2)} 场 / 局${strongN ? `（星蚀 ${(strongN / n).toFixed(2)} 只 / 局）` : ""}`}${anomN ? `  异变战 ${anomN} 场 胜 ${pct(anomWin / anomN)}` : ""}  偏置拿到 ${(biased / Math.max(1, rewards) * 100).toFixed(0)}%  改向/局 ${(red / n).toFixed(1)}  止步于: ${deaths || "无"}`);
    const tl = (k) => tier[k].r.length ? `${q(tier[k].r, 0.5)}回合/掉血${q(tier[k].l, 0.5)}` : "-";
    console.log(`    p50 普通 ${tl("normal")}  精英 ${tl("elite")}${tier.guard.r.length ? `  守关 ${tl("guard")}` : ""}  首领 ${tl("boss")}${anomN ? `  异变 ${tl("anomaly")}` : ""}  火枪少女输出占比 p10/p50/p90 = ${pct(q(share, 0.1))}/${pct(q(share, 0.5))}/${pct(q(share, 0.9))}`);
    console.log(`    死因 普通 / 精英 / 首领 = ${nd ? `${pct(dk.normal / nd)} / ${pct(dk.elite / nd)} / ${pct(dk.boss / nd)}${dk.guard ? `（守关 ${pct(dk.guard / nd)}）` : ""}` : "-"}  首领战 ${bossFights} 场：连星 ${(bossCons / Math.max(1, bossFights)).toFixed(2)} 个 / 场、合体技发动率 ${pct(bossCombo / Math.max(1, bossFights))}${APPROX ? "（旧近似）" : ""}`);
  }
  const B = ACT_BANDS[act] || ACT_BANDS[1];
  const a = res["配合·激进"], b = res["不配合·激进"];
  if (a != null && b != null) {
    const mid = (a + b) / 2, gap = (a - b) * 100;
    const inb = (x, [l, h]) => x * 100 >= l && x * 100 <= h;
    console.log(`真人估计（激进配合与激进不配合的中点）：${pct(mid)}  差 ${gap.toFixed(0)} 个百分点  ` +
      `目标（${B.note}）：中点 ${B.mid}%（±3）、激进配合 ${B.coop.join("–")}%、各玩各的 ${B.nocoop.join("–")}%、差 ≤ ${B.gap}（目标 15–20）  → ` +
      `中点${Math.abs(mid * 100 - B.mid) <= 3 ? "在带内" : "出带"}、配合${inb(a, B.coop) ? "在带内" : "出带"}、不配合${inb(b, B.nocoop) ? "在带内" : "出带"}、差${gap <= B.gap ? "在带内" : "超"}`);
    if (act > 1) console.log(`死因分布目标（激进·不配合）：首领 50–60%、精英 25–35%、普通 10–15%（§8.6）`);
  }
  if (DUMP) {
    writeFileSync(DUMP + ".tmp", dumpLines.join("\n") + "\n");
    renameSync(DUMP + ".tmp", DUMP);
    console.log(`幕末快照 ${dumpLines.length} 份 → ${DUMP}（下一幕：node tools/sim/run.mjs --act ${act + 1} --loop --from ${DUMP}）`);
  }
  console.log(`耗时 ${Date.now() - t0} ms`);
}
/** --dummy --from：快照牌组的全队全力输出（6 回合木桩，激进画像，配合 / 不配合各自用自己组的快照）。 */
function runLoopDummy() {
  const snaps = loadSnaps(FROM), n = args.includes("--n") ? N : 60;
  console.log(`[木桩 · 快照牌组] ${FROM}  每组至多 ${n} 份、6 回合`);
  for (const [tag, pool] of Object.entries(snaps)) {
    const coop = tag.startsWith("配合"), pn = tag.split("·")[1];
    const r = mulberry32(SEED * 7 + tag.length);
    const per = [];
    for (let i = 0; i < Math.min(n, pool.length); i++) per.push(dummyLoop({ rng: r.state, prof: { ...PROFILES[pn], noCoop: !coop }, chars: LOOP_CHARS, decks: pool[i].decks, relics: pool[i].relics }));
    const deck = pool.reduce((t, s) => t + s.decks.p1.length + s.decks.p2.length, 0) / pool.length / 2;
    const ups = pool.reduce((t, s) => t + [...s.decks.p1, ...s.decks.p2].filter((x) => typeof x === "object").length, 0) / pool.length / 2;
    const rel = pool.reduce((t, s) => t + s.relics.p1.length + s.relics.p2.length + s.relics.shared.length, 0) / pool.length / 2;
    const mhp = pool.map((s) => [s.maxHp.p1, s.maxHp.p2]).flat();
    console.log(`[${tag}] 快照 ${pool.length} 份：牌组 ${deck.toFixed(1)} 张 / 人、已升级 ${ups.toFixed(1)}、遗物 ${rel.toFixed(1)} 件 / 人（共鸣按 0.5 计）、最大生命 p50 ${q(mhp, 0.5)}  ` +
      `全队每回合全力输出 p10/p50/p90 = ${q(per, 0.1).toFixed(1)}/${q(per, 0.5).toFixed(1)}/${q(per, 0.9).toFixed(1)}`);
  }
}

if (FROM && args.includes("--dummy")) runLoopDummy();
else if ((LOOP || FROM) && args.includes("--act")) runLoopAct(); else if (LOOP) runLoopEncounters();
else if (args.includes("--check")) runCheck(); else if (args.includes("--act")) runAct(); else if (args.includes("--dummy")) runDummy(); else runEncounters();
