// 「星途」第一幕宣传片 · 镜头表（录制脚本：node tools/trailer/record.mjs [镜头]）。分镜见 doc/twin-spire/宣传片/分镜_v1.md。
// 每个镜头一个独立浏览器上下文：localStorage 清空（首局）、画质 high、切入"全部"；URL ?tips=0&story=skip&resume=0（关新手提示 / 剧情；自动化环境本来也缺省关）。
// 布置场景只用测试接口（__run.app.startRun 读一份 node 侧建好的局、__ts.dispatch 快进不录的回合），画面里的每一步都是真鼠标 / 键盘。
import * as flow from "../../src/run/flow.js";
import { colOf } from "../../src/run/map.js";
import * as core from "../../src/core/index.js";
import { inventory, pointOf } from "../autoplay/ui.mjs";
import { runDecide } from "../autoplay/brain.mjs";
import { makeRun, configOf, simulate, search, cmdLine } from "./plan.mjs";
import { waitF, settle, battleIdle, doCmd, park, BATTLE_IDLE } from "./game.mjs";

const Q = "tips=0&story=skip&resume=0&guard=0";
const CHARS = { p1: "lutia", p2: "gunner" };
const clone = (x) => JSON.parse(JSON.stringify(x));
const log = (...a) => console.log("[shot]", ...a);
const COV = { types: new Set(), typesAct: new Set(), evAct: new Set(), events: new Set(), evSt: new Set(), tags: new Set(), screens: new Set(), bosses: new Set(), encs: new Set(), campN: 0 };

/** 开页面 → 在空白处真点一下（首次交互：建 AudioContext + 预渲染音效）→ 等声音就绪（实时模式） */
async function boot(R) {
  await R.go(Q);
  await R.real(300);
  await R.page.mouse.move(1380, 860);
  await R.page.mouse.down();
  await R.page.mouse.up();
  await R.page.waitForFunction(() => window.__audio && window.__audio.state().started, null, { timeout: 15000 }).catch(() => log("⚠ 声音没起来"));
  await R.page.evaluate(() => Promise.race([window.__audio.allReady(), new Promise((r) => setTimeout(r, 15000))]));
  R.mouse = { x: 1380, y: 860 };
}
/** 局内一步：交给自动通关机器人的决策，执行改成缓动真鼠标。返回决策（kind = wait / done 时不动）。 */
async function runStep(R, mem, o = {}) {
  const page = R.page;
  const [{ inv, dom }, run, view, screen] = await Promise.all([inventory(page), R.ev(() => window.__run.state()), R.ev(() => { const A = window.__run.app; return A.run && A.step ? JSON.parse(JSON.stringify(A.step())) : null; }), R.ev(() => window.__run.screen())]);
  const a = runDecide({ screen, run, view, inv, dom, seats: ["p1", "p2"], lan: !1, me: "p1", role: null, seedIdx: o.seedIdx || 0, chars: CHARS, cov: COV, mem });
  if (a.kind === "click") {
    if (a.hover) { const h = await pointOf(page, a.hover); if (!h.err) { await R.mouseTo(h.x, h.y, 14); await R.frames(8); } }
    const p = await pointOf(page, a.sel);
    if (p.err) return { ...a, err: p.err };
    await R.click(p.x, p.y, { move: o.move || 18, dwell: o.dwell || 8 });
  } else if (a.kind === "key") await R.key(a.key === "m" ? "m" : a.key, 3);
  return { ...a, screen };
}
/** 等局内界面换到 want（或任意变化），并等它的进场动画放完。 */
async function toScreen(R, want, max = 600) {
  const ok = await waitF(R, (w) => { const s = window.__run.screen(); return Array.isArray(w) ? w.includes(s) : s === w; }, { max, arg: want });
  return ok;
}
async function clickNode(R, k, o = {}) {
  const p = await pointOf(R.page, `#rn-nodes [data-node="${k}"] .hit`);
  if (p.err) throw new Error(`星图节点 ${k} 点不到：${p.err} ${p.by || ""}`);
  await R.mouseTo(p.x, p.y, o.move || 26);
  await R.frames(o.dwell || 18); // 悬停：节点信息浮出
  await R.click(null, null, { dwell: 0, hold: 3 });
  // 单人双控：点节点 = 钉进计划，再点「开始推进」才出发
  await R.frames(o.afterPin || 30);
  const go = await pointOf(R.page, '#rn-stage [data-act="mapGo"]');
  if (!go.err) {
    await R.mouseTo(go.x, go.y, 24);
    await R.frames(10);
    await R.click(null, null, { dwell: 0, hold: 3 });
  } else log("⚠ 没找到「开始推进」", go.err);
}
/** 胜利小面板（战斗层上的「胜利 · 领取奖励 →」）：等它弹出、停一下，真鼠标点按钮回局内 */
async function claimWin(R) {
  const ok = await waitF(R, () => { const b = document.querySelector('[data-act="bendGo"]'); if (!b) return !1; const r = b.getBoundingClientRect(); return r.width > 0 && getComputedStyle(b).visibility !== "hidden"; }, { max: 900 });
  if (!ok) { log("⚠ 没等到胜利面板"); return; }
  await settle(R, ".rn-bend", { min: 0.5, max: 3 });
  R.mark("won");
  await R.frames(50);
  const p = await pointOf(R.page, '[data-act="bendGo"]');
  if (p.err) { log("⚠ 领取奖励点不到", p.err); return; }
  await R.mouseTo(p.x, p.y, 26);
  await R.frames(10);
  await R.click(null, null, { dwell: 0, hold: 3 });
}
/** 按计划逐条真鼠标出牌；hook(i, c, tag) 在出手前调用（打标记、慢放…），after(i) 在指令进日志后调用 */
async function playPlan(R, cmds, tags, o = {}) {
  for (let i = o.from || 0; i < (o.to ?? cmds.length); i++) {
    const c = cmds[i];
    const n = await R.ev(() => window.__ts.log().length);
    if (n > i) continue; // 热座合体技一键两条：第二条已经进日志
    await battleIdle(R, { max: 2400 });
    if (o.gap) await R.frames(typeof o.gap === "function" ? o.gap(c, tags[i]) : o.gap);
    if (o.hook) await o.hook(i, c, tags[i] || "");
    const r = await doCmd(R, c, o.cmdOpt ? o.cmdOpt(c, tags[i]) : {});
    if (!r.ok) throw new Error(`第 ${i} 条指令失败：${r.why}（${JSON.stringify(c)}）`);
    const got = await R.ev((i) => window.__ts.log()[i], i);
    const same = got && got.type === c.type && (c.type === "combo" || (got.pid === c.pid && (got.uid || null) === (c.uid || null) && (got.target || got.owner || null) === (c.target || c.owner || null)));
    if (!same) throw new Error(`第 ${i} 条指令和计划不一致：计划 ${JSON.stringify(c)}，实际 ${JSON.stringify(got)}`);
    if (o.after) await o.after(i, c, tags[i] || "");
  }
}

// ============ c02 展示战：牌组与秀点 ============
export const FIGHT = {
  enc: process.env.FIGHT_ENC || "E3",
  seed: Number(process.env.FIGHT_SEED || 63),
  decks: { p1: ["starMark", "fullMoon", "strike", "defend", "crossDet", "meteorSlash", "strike"], p2: ["ignite", "overwatch", "heartBlast", "twinShot", "defend", "roseRapid", "strike"] },
  plan: {
    beats: [
      { pid: "p1", id: "starMark", tgt: "high", turn: 1 },
      { pid: "p2", id: "ignite", tgt: "marked", turn: 1 },
      { pid: "p2", id: "overwatch", owner: "p1", turn: 1 },
      { pid: "p1", id: "crossDet", tgt: "marked", turn: 1 },
    ],
    finisher: ["fullMoon", "heartBlast"],
    maxTurns: 5,
  },
};
export const fightRun = (seed = FIGHT.seed) => makeRun({ seed, decks: FIGHT.decks, hp: { p1: 68, p2: 64 }, step: { t: "battle", kind: "fight", enc: FIGHT.enc, tag: "" } });

// ============ c04 首领战：中后期牌组（真实生命），星位盘 / 合体技 / 稀有收尾 ============
export const BOSS = {
  seed: Number(process.env.BOSS_SEED || 150),
  decks: {
    p1: ["starMark+", "fullMoon+", "breakStar+", "meteorSlash", "starDance+", "auroraPierce", "crossDet", "strike", "strike", "defend", "defend+", "vowShield", "astroGuard"],
    p2: ["heartBlast+", "roseRapid+", "ignite", "overwatch+", "twinShot+", "rapidFire", "flare", "concert", "strike", "defend", "defend", "chamber"],
  },
  hp: { p1: 72, p2: 70 },
  plan: { beats: [], finisher: ["fullMoon", "heartBlast", "auroraPierce"], maxTurns: 14, holdKill: !0 },
};
/** 首领前一层的局：pos = 某个连到首领的节点；首领固定伊瑟（B1，阶段二开星位盘） */
export function bossRun(seed) {
  const run = makeRun({ seed, decks: BOSS.decks, hp: BOSS.hp, battlesDone: 9, fightsDone: 6, gold: 87 });
  run.bossId = "B1";
  const M = run.map, last = M.cols;
  const pre = Object.keys(M.kids).filter((k) => colOf(M, k) === last && (M.kids[k] || []).includes("B"));
  const pos = pre[Math.floor(pre.length / 2)] || pre[0];
  // 走过的路：从起点沿第一条能到 pos 的路线（星图上点亮的轨迹）
  const pathTo = (from, to) => { if (from === to) return [to]; for (const k of M.kids[from] || []) { const p = pathTo(k, to); if (p) return [from, ...p]; } return null; };
  run.path = pathTo("S", pos) || ["S", pos];
  run.pos = pos;
  run.floor = colOf(M, pos);
  run.elitesDone = 1; run.st.elites = 1; run.st.nodes = run.path.length - 1;
  run.evUsed = [];
  return run;
}
export function bossPlanFor(seed) {
  const run = bossRun(seed), r2 = clone(run);
  flow.enterNode(r2, "B", null);
  const config = configOf(r2);
  return { run, config, res: simulate(config, BOSS.plan) };
}

export const SHOTS = [
  // ------------------------------------------------------------------ 主菜单 → 选角 → 物资 → 星图 → 第一个节点
  {
    name: "c01_menu",
    timeout: 900,
    open: { storage: { "ts.home.logo": "b" } },   // 新 Logo B「途中双星」（改名岗 2026-11-22 定稿，缺省也是 b，这里写死防回退）
    async run(R) {
      await boot(R);
      await R.begin();
      R.clip("c01_menu");
      await R.mouseTo(1250, 760, 30);
      await settle(R, "#rn-stage", { min: 1.0 });
      R.mark("title");
      // 悬停菜单：星盘指针随之转向（继续旅程 → 新的旅程）
      for (const k of ["meta", "codex", "new"]) {
        const p = await pointOf(R.page, `#rn-stage [data-ts="runMenu"][data-k="${k}"]`);
        if (!p.err) { await R.mouseTo(p.x, p.y, 40); await R.frames(50); }
      }
      R.mark("hoverNew");
      const mem = {};
      // 新的旅程 → 单人双控 → 选角（两人）→ 出发
      for (let i = 0; i < 30; i++) {
        const scr = await R.ev(() => window.__run.screen());
        if (scr === "box") break;
        if (scr === "select" && !R.marks.select) { await settle(R, "#rn-stage", { min: 0.6 }); R.mark("select"); await R.frames(40); }
        const a = await runStep(R, mem, { move: 22, dwell: 12 });
        if (a.kind === "click" && a.sel && a.sel.includes("startRun")) R.mark("depart");
        if (a.kind === "click" && a.sel && a.sel.includes("runChar")) await R.frames(36); // 选中后让立绘 / 小人亮一下
        if (a.kind === "wait" || a.err) await R.frames(10);
        else await settle(R, "#rn-stage", { min: 0.35, max: 4 });
      }
      // 坠毁的星舟：两人各拿一件物资 → 收下
      await settle(R, "#rn-stage", { min: 0.8 });
      R.mark("box");
      for (let i = 0; i < 12; i++) {
        const scr = await R.ev(() => window.__run.screen());
        if (scr === "map") break;
        const a = await runStep(R, mem, { move: 20, dwell: 10 });
        await R.frames(a.kind === "click" ? 30 : 10);
      }
      await toScreen(R, "map");
      await settle(R, "#rn-stage", { min: 1.2, max: 6 });
      R.mark("map");
      await R.frames(60);
      // 第一次进星图：总览里点推荐路线 → 采用（钉进计划）→ 开始推进 → 推进视图里点第一个节点 → 跃迁进战斗（决策交给自动通关机器人）
      for (let i = 0; i < 14; i++) {
        const scr = await R.ev(() => window.__run.screen());
        if (scr === "battle") break;
        const a = await runStep(R, mem, { move: 26, dwell: 16 });
        if (a.kind === "click" && /mapChip/.test(a.sel || "")) R.mark("chip");
        if (a.kind === "click" && /mapGo/.test(a.sel || "")) R.mark("go");
        if (a.kind === "click" && a.node) R.mark("node");
        await R.frames(a.kind === "click" ? 36 : 12);
      }
      await toScreen(R, "battle", 900);
      R.mark("warp");
      await battleIdle(R, { max: 1800 });
      R.mark("battle");
      await R.frames(90);
      await R.cut();
    },
  },
  // ------------------------------------------------------------------ 展示战：刻印 → 引爆 → 伏星 → 双人卡（准星翻开）→ … → 稀有收尾 → 奖励
  {
    name: "c02_fight",
    timeout: 1500,
    async run(R) {
      await boot(R);
      const run = fightRun();
      // 预热：先开一次同一场（演员贴图 / 切入立绘 / 战斗曲都载好），再用 restart 从头开（同配置 → 同一局面）
      await R.ev((run) => window.__run.app.startRun(run), run);
      await R.page.waitForFunction(() => window.__run.screen() === "battle" && window.__ts.state() && window.__ts.state().phase === "player", null, { timeout: 60000 });
      await R.page.waitForFunction((src) => new Function("return (" + src + ")()")(), BATTLE_IDLE.toString(), { timeout: 60000 });
      await R.real(1500);
      const cfg = await R.ev(() => window.__ts.config());
      const plan = simulate(cfg, FIGHT.plan);
      log("展示战计划", plan.beats.join(" "), "回合", plan.turn, "指令", plan.cmds.length, "收尾", plan.finIdx, "胜", plan.won);
      if (!plan.won) throw new Error("计划打不赢（换 FIGHT_SEED）");
      await R.begin();
      R.clip("c02_fight");
      await R.ev(() => { window.__ts.restart({}); });   // 不返回 Promise：逐帧模式下页面里的等待不会自己走完
      R.mark("start");
      await battleIdle(R, { max: 1800 });
      R.mark("ready");
      await park(R);
      await R.frames(30);
      const TAGMARK = { "beat:starMark": "mark", "beat:ignite": "det", "beat:overwatch": "trap", "beat:crossDet": "duo" };
      let endTurns = 0;
      await playPlan(R, plan.cmds, plan.tags, {
        gap: (c) => (c.type === "endTurn" ? 6 : 14),
        hook: async (i, c, tag) => {
          R.mark("c" + i);
          if (TAGMARK[tag]) R.mark(TAGMARK[tag]);
          if (tag.startsWith("finisher:")) R.mark("rare");
          if (c.type === "endTurn" && ++endTurns % 2 === 0) R.mark("enemy" + endTurns / 2);
        },
        cmdOpt: (c, tag) => ({ slowAim: tag ? 16 : 10 }),
        after: async (i, c, tag) => {
          R.mark("d" + i);
          if (tag.startsWith("finisher:")) {
            // 收尾：等到推镜 / 闪光峰值，慢放再定格
            await waitF(R, () => { const g = window.__tsStage; return !!(g && g.vfx && g.vfx.screenFx && g.vfx.screenFx.zk > 1.03); }, { max: 360 });
            R.mark("rarePeak");
            await R.slow(0.9, 0.35);
            R.mark("freeze");
            await R.hold(24);
          }
        },
      });
      R.mark("kill");
      await claimWin(R);
      await toScreen(R, ["reward", "box"], 1200);
      await settle(R, "#rn-stage", { min: 1.0, max: 6 });
      R.mark("reward");
      await R.frames(150);
      await R.cut();
    },
  },
  // ------------------------------------------------------------------ 旅途快切：星图推进 → 事件；商店
  {
    name: "c03_trip",
    timeout: 900,
    async run(R) {
      await boot(R);
      const T = tripRuns();
      // 事件：星图上点一个"？"节点 → 事件页 → 两人选
      await R.ev((run) => window.__run.app.startRun(run), T.ev);
      await R.page.waitForFunction(() => window.__run.screen() === "map", null, { timeout: 30000 });
      await R.real(1200);
      await R.begin();
      R.clip("c03_event");
      await settle(R, "#rn-stage", { min: 0.8 });
      R.mark("map");
      await R.frames(40);
      await clickNode(R, T.evNode);
      R.mark("node");
      await toScreen(R, "event", 600);
      await settle(R, "#rn-stage", { min: 1.0, max: 6 });
      R.mark("event");
      await R.frames(60);
      const mem = {};
      for (let i = 0; i < 6; i++) {
        const st = await R.ev(() => window.__run.app.step && window.__run.app.step());
        if (!st || st.t !== "event" || st.phase === "done") break;
        const a = await runStep(R, mem, { move: 24, dwell: 14 });
        if (a.kind === "click") R.mark("pick" + i);
        await R.frames(a.kind === "click" ? 40 : 12);
      }
      await settle(R, "#rn-stage", { min: 0.6, max: 4 });
      R.mark("result");
      await R.frames(120);
      await R.cut();
      // 商店
      await R.ev(() => window.__vt.end());
      await R.ev((run) => window.__run.app.startRun(run), T.shop);
      await R.page.waitForFunction(() => window.__run.screen() === "shop", null, { timeout: 30000 });
      await R.real(1200);
      await R.begin();
      R.clip("c03_shop");
      await settle(R, "#rn-stage", { min: 0.8 });
      R.mark("shop");
      await R.frames(40);
      const mem2 = {};
      for (let i = 0; i < 2; i++) {
        const a = await runStep(R, mem2, { move: 26, dwell: 16 });
        if (a.kind === "click") R.mark("buy" + i);
        await R.frames(60);
      }
      await R.frames(60);
      await R.cut();
    },
  },
  // ------------------------------------------------------------------ 首领：星图 → 首领节点 → 登场切入；阶段一快进（不录）；阶段二：开盘 → 点亮 → 连星 → 合体技 → 稀有收尾 → 胜利 → 奖励 → 虫洞
  {
    name: "c04_boss",
    timeout: 2400,
    async run(R) {
      await boot(R);
      const seed = BOSS.seed || bestBossSeed();
      const { run, res } = bossPlanFor(seed);
      log("首领战（node 预演）种子", seed, "回合", res.turn, "胜", res.won, "合体技", res.evs.flat().some((e) => e.type === "comboFire"), "收尾", res.tags[res.finIdx], "生命", JSON.stringify(res.hp));
      await R.ev((run) => window.__run.app.startRun(run), run);
      await R.page.waitForFunction(() => window.__run.screen() === "map", null, { timeout: 30000 });
      await R.real(1500);
      await R.begin();
      R.clip("c04_bossin");
      await settle(R, "#rn-stage", { min: 0.8 });
      R.mark("map");
      await R.frames(30);
      await clickNode(R, "B", { move: 34, dwell: 30 });
      R.mark("node");
      await toScreen(R, "battle", 900);
      R.mark("warp");
      await waitF(R, () => !!(window.__cutin && window.__cutin.busy()), { max: 600 });
      R.mark("cutin");
      await battleIdle(R, { max: 2400 });
      R.mark("ready");
      await R.frames(60);
      await R.cut();
      // 按浏览器里的真实配置重算计划（与 node 预演应一致）
      const cfg = await R.ev(() => window.__ts.config());
      const P = simulate(cfg, BOSS.plan);
      const fire = P.evs.findIndex((e) => e.some((x) => x.type === "comboFire"));
      const open = P.evs.findIndex((e) => e.some((x) => x.type === "constOpen"));
      log("首领计划：指令", P.cmds.length, "开盘@", open, "合体技@", fire, "收尾@", P.finIdx, "胜", P.won);
      if (!P.won || open < 0 || fire < 0) throw new Error("首领计划不理想（换 BOSS_SEED）");
      // 阶段一快进：演出倍率 0，测试接口逐条执行（不录；规则核心与真打一致），停在开盘那一回合的开头
      let from = open;
      while (from > 0 && !(P.cmds[from - 1].type === "endTurn" && P.cmds[from - 2] && P.cmds[from - 2].type === "endTurn")) from--;
      await R.ev(() => window.__vt.end());
      await R.ev(() => window.__ts.speed(0));
      const bad = await R.ev(async (cmds) => { for (let i = 0; i < cmds.length; i++) { const r = window.__ts.dispatch(cmds[i]); await window.__ts.idle(); if (!r || r.ok === !1) return { i, r }; } return null; }, P.cmds.slice(0, from));
      if (bad) throw new Error("快进失败 " + JSON.stringify(bad));
      await R.ev(() => window.__ts.speed(1));
      await R.page.waitForFunction((src) => new Function("return (" + src + ")()")(), BATTLE_IDLE.toString(), { timeout: 60000 });
      await R.real(800);
      await R.begin();
      R.clip("c04_boss");
      await park(R, 2);
      await R.frames(40);
      R.mark("p2turn");
      await playPlan(R, P.cmds, P.tags, {
        from,
        gap: (c) => (c.type === "endTurn" ? 6 : 12),
        hook: async (i, c, tag) => {
          R.mark("c" + i);
          if (i === open) R.mark("open");
          if (c.type === "combo") R.mark("combo");
          if (tag.startsWith("finisher:")) R.mark("rare");
        },
        cmdOpt: (c, tag) => ({ slowAim: c.type === "combo" ? 30 : tag ? 16 : 12 }),
        after: async (i, c, tag) => {
          R.mark("d" + i);
          const ev = P.evs[i] || [];
          if (ev.some((e) => e.type === "constForm")) R.mark("form" + i);
          if (c.type === "combo") {
            await waitF(R, () => !!(window.__cutin && window.__cutin.busy()), { max: 300 });
            R.mark("comboCut");
          }
          if (tag.startsWith("finisher:")) {
            await waitF(R, () => { const g = window.__tsStage; return !!(g && g.vfx && g.vfx.screenFx && g.vfx.screenFx.zk > 1.03); }, { max: 360 });
            R.mark("rarePeak");
            await R.slow(1.0, 0.3);
            R.mark("freeze");
            await R.hold(30);
          }
        },
      });
      R.mark("kill");
      await claimWin(R);
      await toScreen(R, ["reward", "box", "story"], 1800);
      await settle(R, "#rn-stage", { min: 1.0, max: 8 });
      R.mark("reward");
      await R.frames(150);
      // 继续：选卡 / 首领遗物 / 碎片 → 虫洞
      const mem = {};
      for (let i = 0; i < 24; i++) {
        const scr = await R.ev(() => window.__run.screen());
        if (scr === "worm") break;
        const a = await runStep(R, mem, { move: 18, dwell: 8 });
        await R.frames(a.kind === "click" ? 24 : 10);
      }
      await toScreen(R, "worm", 600);
      R.mark("worm");
      await settle(R, "#rn-stage", { min: 2.5, max: 8 });
      await R.frames(120);
      await R.cut();
    },
  },
];

/** 事件 / 商店用的局：第一幕中段（第 4–5 层），node 侧预走一遍 enterNode 找一个会出事件（不是伏击）的"？"节点 */
export function tripRuns() {
  for (let seed = Number(process.env.TRIP_SEED || 11); seed < 400; seed++) {
    const run = makeRun({ seed, decks: { p1: ["strike", "strike", "strike", "defend", "defend", "starMark", "breakStar", "astroGuard", "meteorSlash", "vowShield"], p2: ["strike", "strike", "defend", "defend", "overwatch", "twinShot", "flare", "chamber", "ignite", "rapidFire"] }, hp: { p1: 63, p2: 58 }, gold: 164, battlesDone: 3, fightsDone: 3 });
    const M = run.map;
    const pathTo = (from, to) => { if (from === to) return [to]; for (const k of M.kids[from] || []) { const p = pathTo(k, to); if (p) return [from, ...p]; } return null; };
    const cands = Object.keys(M.type).filter((k) => M.type[k] === "Q" && colOf(M, k) >= 4 && colOf(M, k) <= 6);
    for (const q of cands) {
      const pre = Object.keys(M.kids).find((k) => (M.kids[k] || []).includes(q) && pathTo("S", k));
      if (!pre) continue;
      const ev = clone(run);
      ev.path = pathTo("S", pre); ev.pos = pre; ev.floor = colOf(M, pre); ev.st.nodes = ev.path.length - 1;
      const probe = clone(ev);
      flow.enterNode(probe, q, null);
      if (!probe.step || probe.step.t !== "event") continue;
      // 商店：同一局再找一个商店节点，直接建好商店步骤
      const sK = Object.keys(M.type).find((k) => M.type[k] === "S" && pathTo("S", k));
      if (!sK) continue;
      const shop = clone(run);
      const sp = pathTo("S", sK);
      shop.path = sp.slice(0, -1); shop.pos = sp[sp.length - 2]; shop.floor = colOf(M, shop.pos);
      flow.enterNode(shop, sK, null);
      if (!shop.step || shop.step.t !== "shop") continue;
      log("旅途局 种子", seed, "事件节点", q, "事件", probe.step.ev, "商店", sK);
      return { ev, evNode: q, shop, seed };
    }
  }
  throw new Error("找不到合适的事件局");
}
/** 首领战挑种子：赢、开盘、合体技、稀有收尾最后一击、两人不倒、回合少 */
export function bestBossSeed() {
  let best = null;
  for (let s = 1; s <= Number(process.env.BOSS_SEEDS || 200); s++) {
    let r;
    try { r = bossPlanFor(s).res; } catch { continue; }
    const fire = r.evs.flat().some((e) => e.type === "comboFire");
    const sc = (r.won ? 50 : -99) + (fire ? 30 : 0) + (r.finIdx === r.cmds.length - 1 ? 25 : 0) - r.turn * 2 + Math.min(r.hp.p1, r.hp.p2) / 5;
    if (!best || sc > best.sc) best = { s, sc, turn: r.turn, fire, fin: r.tags[r.finIdx], hp: r.hp };
  }
  log("首领种子", JSON.stringify(best));
  return best.s;
}
