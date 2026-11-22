/* 自动通关测试（总验收，测试开发岗 2026-11-21）：机器人只用真鼠标 / 键盘，从主菜单一路打到第一幕首领（ACTS=2 再打到第二幕首领）。
 * 运行（工程根目录，一个浏览器，走槽位锁）：
 *   node tools/run.mjs autoplay                         默认 3 个种子（1,2,3）、单人双控、第一幕、演出 3 倍速
 *   SEED=7 ACTS=2 node tools/run.mjs autoplay           指定种子、打到第二幕首领
 *   MODE=lan SEED=1 node tools/run.mjs autoplay         局域网：同一个浏览器两个 context（主机 + 客户端），两端各控一名角色
 *   SPEED=1 node tools/run.mjs autoplay                 慢速（原速演出）
 *   FIRST=0 …                                           第一个种子也关掉剧情 / 新手提示（默认第一个种子按真实首局：清空局外存档、剧情完整、提示开）
 *   W=1600 H=900 …                                      视口
 * 做法：决策在 node 侧（tools/autoplay/brain.mjs：战斗复用模拟机器人 tools/sim/loop.mjs，局内按界面策略 + 选路轮换），
 *       页面操作在 tools/autoplay/ui.mjs（点击前 elementFromPoint / 渲染器命中测试核对没被挡）。只读状态，不调任何推进流程的后门。
 * 每一步：无 __errors / 未处理拒绝；超时内出现可交互的下一个目标（否则判"卡死"，存截图 + 状态 + 最近 20 步到 work/autoplay/<种子>/）；
 *         每种界面第一次出现做排版体检（不滚动 / 文字不溢出 / 不裁切 / 按钮点得到）；战斗每条指令后 node 侧用同一份 core 重放比对校验和，
 *         战斗结束后核对局内生命 = 规则折回；联机两端局内与战斗校验和一致。
 * 输出：每步一行日志；结束打印汇总（通关 / 失败、层数、用时、覆盖、事件 id、平均每层耗时、长任务、内存峰值、战斗待机 CPU）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as core from '../../src/core/index.js';
import { ECON } from '../../src/run/data/run_data.js';
import { eventById } from '../../src/run/events.js';
import * as B from '../autoplay/brain.mjs';
import * as U from '../autoplay/ui.mjs';
import { check, warn } from './battle_lib.mjs';

const ENV = process.env;
const MODE = ENV.MODE === 'lan' ? 'lan' : 'hotseat';
// 缺省 1,2,17：决策空跑（tools/autoplay/dryrun.mjs）里这一组把 9 种节点和事件的 4 种结构都走到
const SEEDS = (ENV.SEED || (MODE === 'lan' ? '1' : '1,2,17')).split(/[,\s]+/).filter(Boolean).map((s) => Number(s) >>> 0).filter((n) => n > 0);
const ACTS = Math.max(1, Math.min(4, Number(ENV.ACTS || 1)));
const SPEED = Number(ENV.SPEED || 3) > 0 ? Number(ENV.SPEED || 3) : 3;
const FIRST = ENV.FIRST !== '0';
const VW = Number(ENV.W || 1280), VH = Number(ENV.H || 720);
const STALL_MS = Number(ENV.STALL_MS || 40000);           // 这么久没有任何进展 = 卡死
const SEED_MS = Number(ENV.SEED_MS || 40 * 60000 * ACTS);  // 单个种子的总时限（每幕 40 分钟）
// IDX0=k：本次第一个种子按"第 k 个种子"跑（选路偏好轮换、角色左右、商店 / 营地策略都按序号）。逐个种子分开跑、跑完让出槽位时用：
//   SEED=1 → FIRST=0 IDX0=1 SEED=2 → IDX0=2 SEED=17，与一次跑 SEED=1,2,17 的路线同源（IDX0 > 0 时自动不是真实首局）
const IDX0 = Math.max(0, Number(ENV.IDX0 || 0) | 0);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'work', 'autoplay');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

/* 整轮覆盖统计（多个种子共享：选路优先没走过的节点类型） */
const COV = { types: new Set(), typesAct: new Set(), evAct: new Set(), events: new Set(), evSt: new Set(), tags: new Set(), screens: new Set(), bosses: new Set(), encs: new Set(), campN: 0 };
const REQUIRED = ['选角', '开局物资', '地图投票', '推荐路线', '钉计划', '普通战', '精英', '首领', '星位盘点亮', '合体技', '事件·共同决定', '事件·一人付出', '事件·暗选', '事件·各选各的',
  '商店·买卡', '商店·买遗物', '商店·删卡', '商店·代付', '营地·休憩', '营地·锻星', '营地·守夜', '营地·共修', '宝箱', '分头行动', '奖励·选卡', '奖励·跳过', '奖励·赠予', '碎片', '虫洞', '结算'];

/* ============================== 每个种子的记录 ============================== */
function newRec(seed, idx, mode) {
  const dir = path.join(OUT, String(seed) + (mode === 'lan' ? '_lan' : ''));
  fs.mkdirSync(dir, { recursive: true });
  return { seed, idx, mode, dir, t0: now(), steps: [], n: 0, fails: [], warns: [], outcome: null, why: '', floors: 0, act: 1, nodes: [], nodesAct: {}, bossAct: {}, events: [], tags: new Set(), audited: new Set(),
    perf: { long: 0, longMax: 0, heapPeak: 0, idle: [] }, floorT: [], lastFloorAt: now(), lastProgress: now(), battles: 0, dumps: 0, cutErrs: 0 };
}
function stepLog(R, side, where, what, ms) {
  R.n++;
  const line = `[${R.seed}${R.mode === 'lan' ? '/' + side : ''}] #${R.n} 第${R.act}幕 第${R.floors}层 ${where} | ${what} | ${ms}ms`;
  R.steps.push(line);
  if (R.steps.length > 400) R.steps.splice(0, R.steps.length - 400);
  console.log(line);
}
function fail(R, what, detail) {
  R.fails.push(what + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''));
  check(`[${R.seed}${R.mode === 'lan' ? ' 联机' : ''}] ${what}`, false, detail);
}
function warnR(R, what, detail) { R.warns.push(what); warn(`[${R.seed}] ${what}`, detail); }
async function dump(R, sides, tag) {
  R.dumps++;
  if (R.dumps > 6) return;
  const base = path.join(R.dir, `${String(R.dumps).padStart(2, '0')}_${tag}`);
  for (const s of sides) {
    try { await s.page.screenshot({ path: `${base}_${s.name}.png` }); } catch (e) { /* 页面失联 */ }
    try { fs.writeFileSync(`${base}_${s.name}_state.json`, JSON.stringify(await U.snapshot(s.page), null, 1)); } catch (e) { /* */ }
  }
  fs.writeFileSync(`${base}_steps.log`, R.steps.slice(-20).join('\n') + '\n');
  console.log(`[dump] ${base}_*`);
}
function tag(R, t) { if (!R.tags.has(t)) { R.tags.add(t); COV.tags.add(t); } }

/* ============================== 共用：页面准备 ============================== */
/** 控制台里的告警（节拍兜底、缺图标键、Web Audio 等）：记下发生在哪一步，汇总里单列（不判失败，交给对应岗位看）。 */
function watchWarn(side) {
  if (side.watching) return;
  side.watching = true;
  side.page.on('console', (m) => {
    if (m.type() !== 'warning' && m.type() !== 'error') return;
    const t = m.text();
    if (/\[vite\]|X3595|Program Info Log|favicon/.test(t)) return;
    const cur = side.R;
    if (!cur) return;
    cur.consoleWarn = cur.consoleWarn || [];
    if (cur.consoleWarn.length < 60) cur.consoleWarn.push(`${t.slice(0, 160)} @ ${(cur.steps[cur.steps.length - 1] || '').replace(/^\[[^\]]*\] /, '').slice(0, 90)}`);
  });
}
async function prepPage(page, origin, seed, first, role) {
  await page.evaluate(({ first }) => {
    for (const k of ['ts_run_save_v1', 'ts_run_save_lan_v1', 'ts_run_save_lan_copy_v1', 'ts_lan_recent_v1', 'ts.actors.powerSave']) localStorage.removeItem(k);
    if (first) { localStorage.removeItem('ts_run_meta_v1'); localStorage.removeItem('ts.story'); }
    else {
      // 非首局：局外进度固定成"玩过 1 局、什么都没解锁、没有最近事件 / 首领"，同一个种子单独跑也能复现
      localStorage.setItem('ts_run_meta_v1', JSON.stringify({ pts: 0, segs: 0, runs: 1, best: 0, recentEv: [], recentBoss: [], tut: { v: 1, seen: {}, mode: 'off' } }));
      localStorage.setItem('ts.story', 'skip');
    }
  }, { first });
  const q = `runseed=${seed}&speed=${SPEED}&tips=${first ? 1 : 0}&story=${first ? 'full' : 'skip'}`;
  await page.goto(origin + '/?' + q);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 120000 });
  const fatal = await page.evaluate(() => window.__fatal || null);
  if (fatal) throw new Error(`${role} 启动失败：${fatal}`);
}
async function newErrors(side) {
  const e = await side.page.evaluate(() => (window.__errors || []).slice()).catch(() => ['页面失联']);
  const fresh = e.slice(side.errSeen || 0);
  side.errSeen = e.length;
  return fresh;
}

/* ============================== 局内一步 ============================== */
async function runStep(R, side, ctx) {
  const page = side.page;
  // ① 挡路的新手提示 / 剧情：通过界面推进
  const ov = await U.overlayInfo(page);
  if (ov.storyWait || (ov.story && ov.story.done)) { side.waitWhy = '剧情 · 已看完 / 跳过档，等搭档或播放器收尾'; return 'wait'; }
  if (ov.story || ov.dialog || ov.tip) return overlayStep(R, side, ov);
  const screen = await page.evaluate(() => window.__run && window.__run.screen());
  if (screen !== side.screen) await onScreen(R, side, screen, ctx);
  if (screen === 'battle') return 'battle';
  const [{ inv, dom }, run, view] = await Promise.all([U.inventory(page), page.evaluate(() => window.__run.state()), page.evaluate(() => { const A = window.__run.app; return A.run && A.step ? JSON.parse(JSON.stringify(A.step())) : null; })]);
  if (run) { R.act = run.act || 1; R.floors = (run.acts || []).reduce((t, a) => t + (a.floors || 0), 0) + Math.max(0, (run.path || []).length - 1); }
  // 目标达成：第 ACTS 幕首领倒下并穿过虫洞（落到下一幕着陆 / 结算）
  if (run && !run.result && (run.act || 1) > ACTS && !R.outcome) { R.outcome = 'clear'; R.why = `第 ${ACTS} 幕首领已倒下`; return 'goal'; }
  if (screen === 'result') {
    const res = run && run.result;
    tag(R, '结算');
    if (!R.outcome) { R.outcome = res && res.win ? 'clear' : 'defeat'; R.why = res && res.win ? '通关结算' : `旅程中断（第 ${res ? res.act : '?'} 幕 第 ${res ? res.floor : '?'} 层）`; }
    return 'done';
  }
  // 点不到的按钮（被挡 / 找不到）记一次失败后，本界面里换别的选项继续（真玩家也会换一个点），免得一个 bug 挡住整局的其余检查
  if (side.avoidScr !== screen) { side.avoidScr = screen; side.avoid = new Set(); }
  const invOk = side.avoid.size ? inv.filter((e) => !side.avoid.has(e.act + '|' + e.arg)) : inv;
  const a = B.runDecide({ screen, run, view, inv: invOk, dom, seats: side.seats, lan: R.mode === 'lan', me: side.pid, role: side.role, seedIdx: R.idx, chars: ctx.chars, cov: COV, mem: side.mem, lanCode: ctx.lanCode });
  if (a.kind === 'wait') { side.waitWhy = a.why; return 'wait'; }
  if (a.kind === 'done') return 'done';
  const t0 = now(), sig0 = await U.runSig(page);
  let r;
  if (a.kind === 'click') r = await U.clickEl(page, a.sel, { hover: a.hover, dwell: a.vote ? 60 : 0 });
  else if (a.kind === 'key') { await page.keyboard.press(a.key); r = { ok: true }; }
  else if (a.kind === 'type') r = await U.typeInto(page, a.sel, a.text);
  if (!r.ok) {
    side.clickFails = (side.clickFails || 0) + 1;
    const key = screen + '|' + a.sel;
    R.badClicks = R.badClicks || new Set();
    if (!R.badClicks.has(key)) {
      R.badClicks.add(key);
      if (r.err === 'covered' || r.err === 'covered-after-hover') fail(R, `按钮被挡：${screen} · ${a.why}`, { sel: a.sel, by: r.by, rect: r.rect, at: r.at });
      else fail(R, `找不到要点的目标：${screen} · ${a.why}`, { sel: a.sel, err: r.err });
      await dump(R, [side], 'click');
    }
    if (a.act) { side.avoid.add(a.act + '|' + a.arg); stepLog(R, side.name, screen, `${a.why}（点不到，换别的选项）`, now() - t0); return 'retry'; }
    return 'stuck-click';
  }
  // ② 等进展：签名变化（地图投票后还有 0.45 秒才出发，跃迁转场另算）
  const ok = await waitFor(async () => (await U.runSig(page)) !== sig0, a.vote ? 4000 : 6000);
  const ms = now() - t0;
  stepLog(R, side.name, screen, a.why + (ok ? '' : '（没有反应）'), ms);
  noteTags(R, screen, a, view, run);
  if (!ok) { side.noReact = (side.noReact || 0) + 1; if (side.noReact >= 3) { fail(R, `点了没有反应：${screen} · ${a.why}`, a.sel); await dump(R, [side], 'noreact'); side.noReact = 0; return 'stuck-click'; } return 'retry'; }
  side.noReact = 0;
  return 'acted';
}
/** 新出现的长任务（> 50 ms）：记到日志里，方便看是哪一步卡的。 */
async function longCheck(R, side, where) {
  const p = await side.page.evaluate(() => { const P = window.__ap || {}; const L = P.list || []; return { n: P.long || 0, recent: L.slice(-8) }; }).catch(() => null);
  if (!p) return;
  const before = side.longN || 0;
  if (p.n > before) {
    const k = p.n - before, mx = Math.max(...p.recent.slice(-k).map((x) => x[1]), 0);
    R.longAt = R.longAt || [];
    R.longAt.push({ where, n: k, max: Math.round(mx) });
    console.log(`[${R.seed}${R.mode === 'lan' ? '/' + side.name : ''}] 长任务 +${k}（最长 ${Math.round(mx)} ms）@ ${where}`);
  }
  side.longN = p.n;
}
async function waitFor(fn, ms, gap = 80) { const t = now(); while (now() - t < ms) { try { if (await fn()) return true; } catch (e) { /* */ } await sleep(gap); } return false; }

async function overlayStep(R, side, ov) {
  const page = side.page, t0 = now();
  let r, what;
  if (ov.dialog) {
    side.dlgN = (side.dlgN || 0) + 1;
    if (ov.dialog.story && side.dlgN % 3 === 0) { await page.keyboard.press('Space'); r = { ok: true }; what = '对话框 · 空格下一页'; }
    else { r = await U.clickEl(page, ov.dialog.sel || '[data-ts="tutorNext"]'); what = '对话框 · 下一页'; }
    tag(R, '新手教学对话');
  }
  else if (ov.story) {
    tag(R, '剧情'); R.storyIds = R.storyIds || new Set(); R.storyIds.add(ov.story.id);
    if (ov.story.opts && ov.story.opts.length) { r = await U.clickEl(page, `[data-ts="storyOpt"][data-k="${ov.story.opts[R.idx % ov.story.opts.length]}"]`); what = `剧情 ${ov.story.id} · 选择支`; }
    else if (ov.story.ends && ov.story.ends.length) { const e = ov.story.ends.find((x) => side.seats.includes(x.split(':')[0])) || ov.story.ends[0]; const [p, k] = e.split(':'); r = await U.clickEl(page, `[data-ts="storyEnd"][data-pid="${p}"][data-k="${k}"]`); what = `剧情 ${ov.story.id} · 结局投票 ${e}`; }
    else if (ov.story.next) { r = await U.clickEl(page, '[data-ts="storyNext"]'); what = `剧情 ${ov.story.id} · 下一句`; }
    else { r = await U.clickEl(page, '[data-ts="story"]'); what = `剧情 ${ov.story.id} · 点一下继续`; }
  } else { r = await U.clickEl(page, '[data-ts="tutor"] [data-ts="tutorClose"]'); what = `新手提示 ${ov.tip.id} · 知道了`; tag(R, '新手提示'); R.tips = R.tips || new Set(); R.tips.add(ov.tip.id); }
  if (!r.ok) { fail(R, `提示 / 剧情推进不了：${what}`, r); await dump(R, [side], 'overlay'); return 'stuck-click'; }
  await sleep(180);
  if (ov.story) {   // 点了剧情要有变化（换句 / 换页 / 收起）；连续 6 次没变 = 剧情卡住
    const changed = await waitFor(async () => { const o2 = await U.overlayInfo(page); return !o2.story || o2.story.sig !== ov.story.sig; }, 1500, 100);
    side.storyStuck = changed ? 0 : (side.storyStuck || 0) + 1;
    if (side.storyStuck >= 6) { fail(R, `剧情点了没有反应：${what}`); await dump(R, [side], 'story'); side.storyStuck = 0; return 'stuck-click'; }
  }
  stepLog(R, side.name, '提示', what, now() - t0);
  return 'acted';
}

/** 进入一个新界面：覆盖统计、节点类型、排版体检（每种界面每个种子一次）。 */
async function onScreen(R, side, screen, ctx) {
  const prev = side.screen;
  side.screen = screen;
  COV.screens.add(screen);
  R.lastProgress = now();
  if (screen === 'map') { side.mem.mapArr = (side.mem.mapArr || 0) + 1; side.mem.mapN = side.mem.mapArr - 1; }
  const run = await side.page.evaluate(() => window.__run.state()).catch(() => null);
  if (run && run.pos && run.map && run.pos !== side.lastPos) {
    if (side.lastPos !== undefined && run.pos !== 'S') {
      const t = run.map.type[run.pos];
      if (t && side.name !== 'client') { COV.types.add(t); R.nodes.push(t); const ak = run.act || 1; (R.nodesAct[ak] = R.nodesAct[ak] || []).push(t); COV.typesAct.add(ak + t); }   // 局域网两端都会进同一个节点：只按主机记一次
      if (side.name !== 'client') { R.floorT.push(now() - R.lastFloorAt); R.lastFloorAt = now(); }
      const tg = { F: '普通战', E: '精英', B: '首领', T: '宝箱', D: '分头行动', V: '星蚀之夜' }[t]; if (tg) tag(R, tg);
    }
    side.lastPos = run.pos;
  }
  if (screen === 'event' && run && run.step) { const ev = eventById(run.step.ev); if (ev && side.name !== 'client') { COV.events.add(ev.id); R.events.push(ev.id); COV.evSt.add(ev.st); COV.evAct.add((run.act || 1) + ':' + ev.st + ':' + ev.id); } }
  if (screen === 'box' && run && run.step && run.step.supply) tag(R, run.step.landing ? `第${run.act}幕着陆物资` : '开局物资');
  if (screen === 'select' || screen === 'lanSelect') tag(R, '选角');
  if (screen === 'frag') tag(R, '碎片');
  if (screen === 'worm') tag(R, '虫洞');
  if (screen === 'battle' || R.audited.has(screen)) return;
  R.audited.add(screen);
  await sleep(450);   // 换屏的星丝帘 / 淡入播完再量
  const a = await U.auditRun(side.page).catch((e) => ({ err: String(e) }));
  const where = `排版 · ${screen}`;
  if (a.err) return warnR(R, where + ' 体检出错', a.err);
  if (a.scroll) fail(R, `${where}：出现滚动条`, a.scroll);
  if (a.clip) fail(R, `${where}：文字被裁切`, a.clip);
  if (a.overflow) fail(R, `${where}：文字溢出`, a.overflow);
  if (a.miss) fail(R, `${where}：按钮被挡`, a.miss);
  if (!a.scroll && !a.clip && !a.overflow && !a.miss) check(`[${R.seed}] ${where}：不滚动、文字不溢出、按钮点得到`, true);
  void prev; void ctx;
}

/** 从动作推出覆盖标签。 */
function noteTags(R, screen, a, view, run) {
  const w = a.why || '';
  if (screen === 'map') { if (a.vote) tag(R, '地图投票'); if (a.act === 'mapAdopt') tag(R, '推荐路线'); if (/钉进计划/.test(w) && a.node) tag(R, '钉计划'); }
  if (screen === 'shop' && a.act === 'buy') { const s = String(a.arg || ''); if (/^cr:/.test(s)) tag(R, '商店·买遗物'); else if (/^sh(p\d):\d+:\1:\1$/.test(s)) tag(R, '商店·买卡'); else if (/^sh/.test(s)) tag(R, '商店·代付'); else if (/^cc:/.test(s)) tag(R, '商店·送给搭档'); }
  if (screen === 'shop' && a.act === 'rm') tag(R, '商店·删卡');
  if (screen === 'shop' && a.act === 'cobuy') tag(R, '商店·合购');
  if (screen === 'camp') { const k = String(a.arg || '').split(':'); if (a.act === 'camp') tag(R, '营地·' + { rest: '休憩', smith: '锻星', watch: '守夜', cotrain: '共修' }[k[1]]); if (a.act === 'two') { tag(R, '营地·被守夜两件事'); tag(R, '营地·' + { rest: '休憩', smith: '锻星' }[k[2]]); } if (a.act === 'talk') tag(R, '营地·篝火夜谈'); }
  if (screen === 'split' && a.act === 'splitCamp') tag(R, '分头·营地');
  if (screen === 'reward') { if (a.act === 'rpick') tag(R, String(a.arg).endsWith(':r') ? '奖励·收下赠予' : '奖励·选卡'); if (a.act === 'rskip') tag(R, '奖励·跳过'); if (a.act === 'rgift') tag(R, '奖励·赠予'); }
  if (screen === 'event' && view) {
    const ev = eventById(view.ev);
    const nm = { joint: '事件·共同决定', claim: '事件·一人付出', secret: '事件·暗选', each: '事件·各选各的' }[ev && ev.st];
    if (nm && /^ev(Pick|Secret|Each)$/.test(a.act)) tag(R, nm);
    if (a.act === 'offerYes' || a.act === 'offerNo') tag(R, '事件·收下 / 婉拒');
  }
  if (screen === 'pick' && a.act === 'pkGo' && view) tag(R, '选牌·' + view.mode);
  if (screen === 'chest' && a.act === 'unlock') tag(R, '宝箱');
  void run;
}

/* ============================== 战斗 ============================== */
async function battleWaitReady(R, side) {
  const page = side.page;
  const ok = await waitFor(async () => {
    const ov = await U.overlayInfo(page);
    if (ov.dialog || ov.story) { await overlayStep(R, side, ov); return false; }
    return page.evaluate((prev) => {
      const s = window.__ts && window.__ts.state(), c = window.__ts && window.__ts.config();
      const st = document.getElementById('ts-stage');
      if (prev != null && c && c.seed === prev) return false;   // 还是上一场（等新一场开局；局域网客户端等主机的 bstart）
      return !!(s && (s.phase === 'player' || s.phase === 'won' || s.phase === 'lost') && st && getComputedStyle(st).visibility !== 'hidden' && !st.getAnimations().some((a) => a.playState === 'running') && !(window.__cutin && window.__cutin.busy()));
    }, side.lastSeed == null ? null : side.lastSeed);
  }, 45000, 150);
  if (ok) await settle(R, side, 30000);
  return ok;
}
/** 等战斗空闲；期间出现星魂教学对话 / 剧情就通过界面推进。 */
async function settle(R, side, ms = 30000) {
  const t = now();
  while (now() - t < ms) {
    if (await U.battleIdle(side.page, 1200)) { if (!(await side.page.evaluate(() => !!(window.__cutin && window.__cutin.busy())))) return true; }
    const ov = await U.overlayInfo(side.page);
    if (ov.dialog || ov.story) await overlayStep(R, side, ov);
  }
  return false;
}
function mirrorOf(cfg) { return { S: core.createBattle(JSON.parse(JSON.stringify(cfg))).state, n: 0, bad: false }; }
async function mirrorCheck(R, side, B0, where) {
  if (!B0.mirror || B0.mirror.bad || B0.verSkip) return true;
  const [log, sum] = await Promise.all([side.page.evaluate(() => window.__ts.log()), side.page.evaluate(() => window.__ts.checksum())]);
  const M = B0.mirror;
  for (; M.n < log.length; M.n++) { const r = core.apply(M.S, JSON.parse(JSON.stringify(log[M.n]))); if (!r.ok) { M.bad = true; fail(R, `战斗校验：node 侧重放第 ${M.n + 1} 条指令被拒（${where}）`, { cmd: log[M.n], reason: r.reason }); return false; } }
  const mine = core.checksum(M.S);
  if (mine !== sum) { M.bad = true; fail(R, `战斗校验和不一致（${where}）：node 侧用同一份 core 重放 ≠ 浏览器`, { node: mine, browser: sum, cmds: log.length }); await dump(R, [side], 'checksum'); return false; }
  return true;
}

/** 量一次战斗待机 CPU（主线程 TaskDuration + 全进程 cpuTime，2 秒窗口）。 */
async function idleCpu(R, side, label) {
  try {
    if (!side.cdp) { side.cdp = await side.page.context().newCDPSession(side.page); await side.cdp.send('Performance.enable'); }
    if (!side.bcdp) side.bcdp = await side.page.context().browser().newBrowserCDPSession();
    const td = async () => (await side.cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
    const pc = async () => (await side.bcdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((s, p) => s + p.cpuTime, 0);
    await side.page.mouse.move(VW * 0.5, VH * 0.12);
    await sleep(800);
    const [t0, c0, w0] = [await td(), await pc(), now()];
    await sleep(2000);
    const [t1, c1, w1] = [await td(), await pc(), now()];
    const sec = (w1 - w0) / 1000, r = { label, main: +(((t1 - t0) / sec) * 100).toFixed(2), proc: +(((c1 - c0) / sec) * 100).toFixed(1) };
    R.perf.idle.push(r);
    const k2 = R.mode === 'lan' ? 2 : 1;   // 局域网：同一个浏览器里两个页面都在战斗，全进程按两倍预算看
    r.pages = k2;
    if (r.main > 3 || r.proc > 15 * k2) warnR(R, `战斗待机 CPU 超过预算（${label}：主线程 ${r.main}%、全进程 ${r.proc}% 单核；预算 3% / 15%）`);
    return r;
  } catch (e) { warnR(R, '战斗待机 CPU 没量成', String(e && e.message || e)); return null; }
}

/** 把一条战斗指令换成界面操作（真鼠标 / 键盘）。返回 {ok, how} 或 {ok:false, err}。 */
async function doBattle(R, side, S, d, mem) {
  const page = side.page, c = d.cmd;
  const vm = await page.evaluate(() => { const v = window.__ts.vm(); delete v.state; return v; });
  if (c.type === 'combo') { const r = await U.clickEl(page, '[data-ts="comboBtn"]'); return r.ok ? { ok: true, how: '点合体按钮' } : r; }
  if (c.type === 'useItem') {   // v1.8 星露：点顶栏这一瓶 → 点目标签（敌人 / 角色 id；星位盘 = board，两人 = both）
    const r1 = await U.clickEl(page, `[data-ts="itemSlot"][data-pid="${c.pid}"][data-slot="${c.slot}"]`);
    if (!r1.ok) return Object.assign({ err: '星露瓶位点不到' }, r1);
    await sleep(120);
    const P = S.players[c.pid], id = P && P.items ? P.items[c.slot] : null, kind = id && core.ITEMS[id] ? core.ITEMS[id].target : null;
    const ref = c.target != null ? c.target : kind === 'board' ? 'board' : 'both';
    const r2 = await U.clickEl(page, `[data-ts="itemTarget"][data-ref="${ref}"]`);
    if (r2.ok) tag(R, '战斗·星露');
    return r2.ok ? { ok: true, how: `点星露 → ${ref}` } : Object.assign({ err: '星露目标签点不到' }, r2);
  }
  // 热座：先切到要操作的角色（Tab；每 4 次换成点切换页签）
  if (R.mode !== 'lan' && vm.local !== c.pid) {
    mem.sw = (mem.sw || 0) + 1;
    let how = 'Tab';
    if (mem.sw % 4 === 0) { const r = await U.clickEl(page, `[data-ts="switch"][data-pid="${c.pid}"]`, { tries: 1 }); if (r.ok) how = '点切换页签'; else await page.keyboard.press('Tab'); }
    else await page.keyboard.press('Tab');
    await settle(R, side, 8000);
    const l2 = await page.evaluate(() => window.__ts.vm().local);
    if (l2 !== c.pid) return { ok: false, err: `切换角色没生效（${how}，当前 ${l2}）` };
    tag(R, '战斗·切换角色');
  }
  if (c.type === 'endTurn') {
    mem.end = (mem.end || 0) + 1;
    if (mem.end % 2) { await page.keyboard.press('e'); return { ok: true, how: 'E 键' }; }
    const r = await U.clickEl(page, '[data-ts="endTurn"]'); return r.ok ? { ok: true, how: '点结束回合' } : r;
  }
  if (c.type === 'soulAid') { const r = await U.clickEl(page, `[data-ts="soulOpt"][data-kind="${c.kind}"]`); if (r.ok) tag(R, '战斗·星魂之助'); return r.ok ? { ok: true, how: '点星魂之助' } : r; }
  if (c.type === 'revive') { const r = await U.clickEl(page, '[data-ts="revive"]'); if (r.ok) tag(R, '战斗·唤醒'); return r.ok ? { ok: true, how: '点唤醒' } : r; }
  const cs = U.cardSel(c.pid, c.uid);
  if (c.type === 'discard') { const r = await U.clickEl(page, cs); return r.ok ? { ok: true, how: '点牌弃掉' } : r; }
  // 出牌 / 伏星
  const kind = core.selectors.cardTargets(S, c.pid, c.uid).kind;
  const target = c.type === 'setTrap' ? c.owner : c.target;
  mem.plays = (mem.plays || 0) + 1;
  const useDrag = (kind === 'enemy' || kind === 'player') && mem.plays % 3 === 0;
  if (useDrag) {
    const a = await U.pointOf(page, cs);
    if (a.err) return { ok: false, err: '手牌点不到：' + a.err, by: a.by };
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await page.mouse.down();
    await page.mouse.move(a.x, a.y - 60, { steps: 4 });
    // 和点目标一样给 3 次机会（局域网里搭档的出招演出会短暂盖住目标；第二幕验收联机种子 1 第一场出现过一次）；还点不到就记下是谁挡的
    let t = null;
    for (let i = 0; i < 3 && !t; i++) { t = await U.targetPoint(page, target); if (!t) await sleep(200); }
    if (!t) {
      const cov = /#t\d$/.test(target) ? null : await U.pointOf(page, `[data-hit="${target}"]`);
      await page.mouse.up(); await page.keyboard.press('Escape');
      return { ok: false, err: `拖拽目标 ${target} 点不到`, by: cov && (cov.by || cov.err) ? `${cov.err || ''} ← ${cov.by || ''} ${JSON.stringify(cov.rect || {})}` : undefined };
    }
    await page.mouse.move(t.x, t.y, { steps: 10 });
    await sleep(60);
    await page.mouse.up();
    tag(R, '战斗·拖拽出牌');
    return { ok: true, how: `拖到 ${target}` };
  }
  const r1 = await U.clickEl(page, cs, { dwell: 40 });
  if (!r1.ok) return Object.assign({ err: '手牌点不到' }, r1);
  const sel = await waitFor(() => page.evaluate((c) => { const v = window.__ts.vm(); return !!(v.prep && v.prep[c.pid] && v.prep[c.pid].uid === c.uid); }, c), 1500, 50);
  if (!sel) {
    // 也可能已经打出去了（某些牌第一下就打出）：交给调用方按日志判断
    return { ok: true, how: '点牌（未见选中）' };
  }
  if (kind === 'none' || kind === 'allEnemies' || !target) {
    await sleep(80);
    const r2 = await U.clickEl(page, cs, { dwell: 30 });
    return r2.ok ? { ok: true, how: '点两下打出' } : Object.assign({ err: '再点一下打出失败' }, r2);
  }
  // 点目标：单位 = DOM 命中层；伏星位 = 世界层命中测试；每隔一次伏星改点伏星位
  let ref = target;
  if (c.type === 'setTrap') { mem.trap = (mem.trap || 0) + 1; if (mem.trap % 2 === 0) { const P = S.players[c.owner]; const i = P.traps.findIndex((x) => !x); if (i >= 0) ref = `${c.owner}#t${i}`; } }
  for (let i = 0; i < 3; i++) {
    let t = await U.targetPoint(page, ref);
    if (!t && ref !== target) { ref = target; t = await U.targetPoint(page, ref); }
    if (!t) { await sleep(200); continue; }
    await page.mouse.move(t.x, t.y, { steps: 8 });
    await sleep(50);
    await page.mouse.down(); await page.mouse.up();
    if (/#t/.test(ref)) tag(R, '战斗·点伏星位');
    return { ok: true, how: `点 ${ref}（${t.via}）` };
  }
  await page.keyboard.press('Escape');
  return { ok: false, err: `目标 ${ref} 点不到（被挡或不在屏幕上）` };
}

/** 一场战斗（单人：一端；局域网：两端各打自己的座位，同时进行）。 */
async function battle(R, sides) {
  const tB = now();
  R.battles++;
  const B0 = { mirror: null, verSkip: false };
  for (const s of sides) {
    const ok = await battleWaitReady(R, s);
    if (!ok) {
      const info = await s.page.evaluate(() => ({ phase: window.__ts && window.__ts.state() && window.__ts.state().phase, enc: window.__ts && window.__ts.config() && window.__ts.config().enc, seed: window.__ts && window.__ts.config() && window.__ts.config().seed, scr: window.__run.screen() }));
      fail(R, `${s.name} 进战斗后迟迟不能操作（45 秒）${info.seed === s.lastSeed ? '：开的还是上一场战斗' : ''}`, info);
      await dump(R, sides, 'battle_enter'); return 'stuck';
    }
  }
  const host = sides[0];
  const cfg = await host.page.evaluate(() => window.__ts.config());
  if (sides.length === 2) {   // 联机：两端开的必须是同一场（遭遇 + 种子）
    const c2 = await sides[1].page.evaluate(() => window.__ts.config());
    if (!c2 || c2.enc !== cfg.enc || c2.seed !== cfg.seed) { fail(R, `联机：两端开的不是同一场战斗（主机 ${cfg.enc}/${cfg.seed}，客户端 ${c2 && c2.enc}/${c2 && c2.seed}）`); await dump(R, sides, 'lan_battle'); return 'stuck'; }
  }
  const run0 = await host.page.evaluate(() => window.__run.state());
  const st0 = run0 && run0.step;
  const kind = (st0 && st0.kind) || 'fight';
  if (run0) { R.act = run0.act || 1; R.floors = (run0.acts || []).reduce((t, a) => t + (a.floors || 0), 0) + Math.max(0, (run0.path || []).length - 1); }
  COV.encs.add(cfg.enc); if (kind === 'boss') { COV.bosses.add(cfg.enc); R.bossAct[R.act] = cfg.enc; }
  const bver = await host.page.evaluate(() => window.__ts.version());
  if (bver !== core.VERSION) { B0.verSkip = true; warnR(R, `规则核心版本漂移：浏览器 ${bver} ≠ node ${core.VERSION}（并行岗位改了数据；本场跳过 node 重放比对）`); }
  else B0.mirror = mirrorOf(cfg);
  stepLog(R, host.name, 'battle', `开战 ${cfg.enc}（${{ fight: '普通战', elite: '精英', boss: '首领' }[kind] || kind}）生命 ${cfg.hp ? cfg.hp.p1 + '/' + cfg.hp.p2 : ''}`, now() - tB);
  if (!R.idleDone) R.idleDone = {};
  const audKey = 'battle:' + kind;
  if (!R.audited.has(audKey)) {
    R.audited.add(audKey);
    const a = await U.auditBattle(host.page);
    if (a.scroll) fail(R, `排版 · 战斗（${kind}）：出现滚动条`, a.scroll);
    if (a.overflow) fail(R, `排版 · 战斗（${kind}）：文字溢出`, a.overflow);
    if (a.world) fail(R, `排版 · 战斗（${kind}）：世界层文字超框`, a.world);
    if (!a.scroll && !a.overflow && !a.world) check(`[${R.seed}] 排版 · 战斗（${kind}）：不滚动、文字不溢出`, true);
  }
  let constSeen = false;
  const sideLoop = async (s) => {
    const mem = { next: 'p1' };
    let lastLogN = -1, lastMove = now(), fails = 0;
    for (;;) {
      if (now() - R.t0 > SEED_MS) return 'timeout';
      const ready = await settle(R, s, 30000);
      if (!ready) { fail(R, '战斗演出 30 秒没播完（卡死）'); await dump(R, [s], 'battle_busy'); return 'stuck'; }
      const ov = await U.overlayInfo(s.page);
      if (ov.tip || ov.dialog || ov.story) { await overlayStep(R, s, ov); continue; }
      const S = await s.page.evaluate(() => window.__ts.state());
      if (!S) return 'stuck';
      if (S.phase === 'won' || S.phase === 'lost') return S.phase;
      if (S.const && !constSeen) { constSeen = true; }
      if (S.const && S.const.lit && S.const.lit.some(Boolean)) tag(R, '星位盘点亮');
      if (s === host && !(await mirrorCheck(R, s, B0, `第 ${S.turn} 回合`))) { /* 已记失败，继续打 */ }
      // 战斗待机 CPU：每种战斗量一次，放在第 2 回合开头（避开开场预热的尾巴，性能工程/坑.md #43）
      // 每一幕各量一次（第二幕起是新敌人 / 新首领 / 新背景）
      if (s === host && S.turn >= 2 && !R.idleDone[R.act + kind]) { R.idleDone[R.act + kind] = 1; await sleep(2500); await idleCpu(R, host, `第${R.act}幕 ${kind} ${cfg.enc} 第 ${S.turn} 回合`); }
      const d = B.battleDecide(S, s.seats, mem);
      const logN = (await s.page.evaluate(() => window.__ts.log().length));
      if (logN !== lastLogN) { lastLogN = logN; lastMove = now(); }
      if (!d) { if (now() - lastMove > STALL_MS) { fail(R, `战斗 ${STALL_MS / 1000} 秒没有进展（等搭档？）`); await dump(R, sides, 'battle_stall'); return 'stuck'; } await sleep(200); continue; }
      const t0 = now();
      const r = await doBattle(R, s, S, d, mem);
      const ok = r.ok && await waitFor(async () => {
        const l = await s.page.evaluate(() => window.__ts.log());
        return l.slice(logN).some((x) => B.sameCmd(x, d.cmd));
      }, 6000, 60);
      await longCheck(R, s, `战斗 ${cfg.enc} T${S.turn}`);
      const line = `${B.cmdText(S, d.cmd)} · ${r.how || r.err || ''}${ok ? '' : '（没有生效）'}`;
      stepLog(R, s.name, 'battle', `T${S.turn} ${line} [${d.why}]`, now() - t0);
      if (d.combo && ok) tag(R, '合体技');
      if (!ok) {
        fails++;
        await s.page.keyboard.press('Escape');
        // 局域网两端同时出牌：目标可能刚被搭档打死、牌可能已经打出去了——局面变了就不算界面问题
        const S3 = await s.page.evaluate(() => window.__ts.state());
        const gone = !!S3 && ((d.cmd.target && /^e/.test(d.cmd.target) && !(S3.enemies.find((x) => x.id === d.cmd.target) || {}).alive) || (d.cmd.uid != null && !S3.players[d.cmd.pid].hand.some((h) => h.uid === d.cmd.uid)) || S3.phase !== 'player');
        if (gone) { stepLog(R, s.name, 'battle', '局面已经变了（目标倒下 / 牌已打出 / 回合结束），重新决定', 0); fails = 0; await settle(R, s, 8000); continue; }
        if (r.err && /挡|点不到/.test(r.err)) { fail(R, `战斗 · 目标被挡 / 点不到：${line}`, r.by || r.err); await dump(R, sides, 'battle_block'); }
        if (fails >= 3) { fail(R, `战斗 · 连续 3 次操作没生效：${line}`); await dump(R, [s], 'battle_cmd'); return 'stuck'; }
        await settle(R, s, 8000);
        continue;
      }
      fails = 0;
      if (d.cmd.type === 'endTurn') { const S2 = await s.page.evaluate(() => window.__ts.state()); if (S2 && S2.turn > S.turn) { await settle(R, s, 60000); await mirrorCheck(R, s, B0, `第 ${S.turn} 回合敌方回合后`); } }
    }
  };
  const res = await Promise.all(sides.map((s) => sideLoop(s)));
  for (const s of sides) s.lastSeed = cfg.seed;
  const end = res.find((x) => x === 'won' || x === 'lost');
  if (!end) return res.find((x) => x !== 'won' && x !== 'lost') || 'stuck';
  // 战斗结束：同一份 core 从配置 + 全部指令重算 = 浏览器校验和；回放校验
  await settle(R, host, 30000);
  await mirrorCheck(R, host, B0, '战斗结束');
  if (B0.verSkip) {   // 场景进程里的 core 是旧版本：开一个新 node 进程按磁盘上现在的 core 重放
    try {
      const [log, sum, ver] = await Promise.all([host.page.evaluate(() => window.__ts.log()), host.page.evaluate(() => window.__ts.checksum()), host.page.evaluate(() => window.__ts.version())]);
      const out = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'tools', 'autoplay', 'replay.mjs')], { input: JSON.stringify({ config: cfg, log }), cwd: ROOT, maxBuffer: 1 << 24 }).toString());
      if (out.version !== ver) warnR(R, `战斗结束重放：磁盘上的 core 又变了（${out.version} ≠ 浏览器 ${ver}），跳过比对`);
      else if (out.bad || out.checksum !== sum) fail(R, `战斗校验和不一致（${cfg.enc} 结束，新进程重放）`, { node: out.checksum, browser: sum, bad: out.bad });
      else check(`[${R.seed}] ${cfg.enc} 结束：新进程按同一份 core 重放，校验和一致`, true);
    } catch (e) { warnR(R, '战斗结束重放子进程失败', String(e && e.message || e).slice(0, 200)); }
  }
  const rc = await host.page.evaluate(() => window.__ts.replayCheck());
  if (!rc.ok) fail(R, `战斗回放校验不一致（${cfg.enc}）`, rc);
  if (sides.length === 2) {
    const [a, b] = await Promise.all(sides.map((s) => s.page.evaluate(() => window.__ts.checksum())));
    if (a !== b) fail(R, `联机：战斗结束时两端校验和不一致（${cfg.enc}）`, { host: a, client: b }); else check(`[${R.seed}] 联机：${cfg.enc} 结束时两端战斗校验和一致`, true);
  }
  const S = await host.page.evaluate(() => window.__ts.state());
  stepLog(R, host.name, 'battle', `${end === 'won' ? '胜利' : '失败'} ${cfg.enc} · ${S.turn} 回合 · 生命 ${S.players.p1.hp}/${S.players.p2.hp} · 用时 ${((now() - tB) / 1000).toFixed(0)}s`, now() - tB);
  // 点"领取奖励 / 查看结算"
  for (const s of sides) {
    const okP = await waitFor(() => s.page.evaluate(() => { const e = document.querySelector('[data-ts="runBattleEnd"]'); return !!e && !e.hidden; }), 15000);
    if (!okP) { fail(R, '战斗结束面板 15 秒没出现'); await dump(R, [s], 'bend'); return 'stuck'; }
    const r = await U.clickEl(s.page, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
    if (!r.ok) { fail(R, '战斗结束面板的按钮点不到', r); await dump(R, [s], 'bend'); return 'stuck'; }
  }
  // 局内生命 = 规则折回（flow.battleWon：倒下回 20% 最大生命，否则扣"交给 core 的生命 − 结束生命"）
  if (end === 'won') {
    const ok = await waitFor(() => host.page.evaluate(() => window.__run.screen() !== 'battle'), 8000);
    const run1 = await host.page.evaluate(() => window.__run.state());
    if (ok && run1) {
      const bad = [];
      for (const p of B.PIDS) {
        const P0 = run0.P[p], P1 = run1.P[p], fin = S.players[p], passed = (cfg.hp || {})[p];
        const want = fin.down || fin.hp <= 0 ? Math.max(1, Math.round(P0.maxHp * ECON.reviveHpPct)) : Math.max(1, Math.min(P0.maxHp, P0.hp - Math.max(0, passed - fin.hp)));
        if (P1.hp !== want) bad.push({ p, before: P0.hp, passed, end: fin.hp, down: fin.down, want, got: P1.hp });
      }
      if (bad.length) fail(R, `战后局内生命 ≠ 规则折回（${cfg.enc}）`, bad); else check(`[${R.seed}] 战后局内生命 = 规则折回（${cfg.enc}）`, true);
      if (sides.length === 2) await lanRunSum(R, sides, '战斗结束回到局内');
    }
  }
  return end;
}

/* ============================== 局域网：局内校验和 ============================== */
async function lanRunSum(R, sides, where) {
  const ok = await waitFor(async () => { const [a, b] = await Promise.all(sides.map((s) => s.page.evaluate(() => window.__run.net()))); return a && b && a.seq === b.seq && a.sum === b.sum; }, 4000, 120);
  if (!ok) {
    const [a, b] = await Promise.all(sides.map((s) => s.page.evaluate(() => window.__run.net())));
    if (a && b && a.seq === b.seq) { fail(R, `联机：局内校验和不一致（${where}）`, { host: a.sum, client: b.sum, seq: a.seq }); await dump(R, sides, 'lan_sum'); }
    return false;
  }
  R.lanSums = (R.lanSums || 0) + 1;
  return true;
}

/* ============================== 一个种子 ============================== */
async function finishSeed(R, sides) {
  for (const s of sides) {
    const p = await U.perfRead(s.page);
    if (p) { R.perf.long += p.long; R.perf.longMax = Math.max(R.perf.longMax, p.longMax); R.perf.heapPeak = Math.max(R.perf.heapPeak, p.heap); }
  }
  R.ms = now() - R.t0;
  for (const s of sides) { const e = await newErrors(s); if (e.length) fail(R, `${s.name} 页面有运行错误`, e.slice(0, 5)); }
}
/** 达成目标后：设置 → 本局 → 放弃本局 → 结算（覆盖设置覆盖层与结算页；单人）。 */
async function toResult(R, side) {
  const page = side.page;
  const tryClick = async (sel, why) => { const t0 = now(); const r = await U.clickEl(page, sel); stepLog(R, side.name, 'result', why + (r.ok ? '' : '（点不到）'), now() - t0); await sleep(250); return r.ok; };
  if ((await page.evaluate(() => window.__run.screen())) === 'result') { tag(R, '结算'); return; }   // 打通终幕已在通关结算页，不必再放弃本局（终幕关卡岗 2026-11-22）
  // 先回到能点设置的界面（着陆物资页没有设置钮时，先收下物资到地图）
  for (let i = 0; i < 12; i++) {
    const scr = await page.evaluate(() => window.__run.screen());
    if (scr === 'map') break;
    const r = await runStep(R, side, { chars: side.chars });
    if (r === 'battle' || r === 'done') break;
  }
  if ((await page.evaluate(() => window.__run.screen())) !== 'map') return warnR(R, '没能回到地图，结算页没走到');
  if (!(await tryClick('#rn-stage .sm-set[data-act="settings"]', '设置'))) return;
  await tryClick('#rn-stage [data-act="setTab"][data-arg="run"]', '设置 · 本局');
  if (!(await tryClick('#rn-stage [data-act="abandon"]', '放弃本局'))) return;
  if (!(await tryClick('#rn-stage [data-act="abandonYes"]', '确认放弃'))) return;
  const ok = await waitFor(() => page.evaluate(() => window.__run.screen() === 'result'), 5000);
  if (!ok) return fail(R, '放弃本局后没有进结算');
  await onScreen(R, side, 'result', {});
  tag(R, '结算');
}

async function playSeed(page, origin, seed, idx, c) {
  const R = newRec(seed, idx, MODE);
  const first = FIRST && idx === 0 && MODE !== 'lan';   // 局域网：剧情 / 提示两端都关（剧情的两人屏障另测）
  const chars = idx % 2 ? { p1: 'gunner', p2: 'lutia' } : { p1: 'lutia', p2: 'gunner' };
  console.log(`\n==== 种子 ${seed}（${MODE === 'lan' ? '局域网' : '单人双控'}，第 ${ACTS} 幕为止，演出 ${SPEED} 倍速${first ? '，真实首局：剧情完整 + 新手提示' : '，剧情 / 提示关'}）1P ${chars.p1} / 2P ${chars.p2} ====`);
  const sides = [];
  let ctxB = null;
  try {
    await prepPage(page, origin, seed, first, '主机');
    sides.push({ page, name: MODE === 'lan' ? 'host' : 'solo', role: MODE === 'lan' ? 'host' : null, pid: MODE === 'lan' ? 'p1' : null, seats: MODE === 'lan' ? ['p1'] : ['p1', 'p2'], mem: {}, chars });
    PAGE_SIDE.R = R; watchWarn(PAGE_SIDE);   // 主页面的监听只挂一次（多个种子共用一个 page），R 指向当前种子
    if (MODE === 'lan') {
      ctxB = await page.context().browser().newContext({ viewport: { width: VW, height: VH } });
      await ctxB.addInitScript(U.initProbe);
      const pb = await ctxB.newPage();
      await pb.routeWebSocket(/./, (ws) => { if (ws.url().includes('/lan-ws')) ws.connectToServer(); });
      pb.on('pageerror', (e) => console.log('[client pageerror]', String(e && e.message || e).slice(0, 300)));
      await pb.goto(origin + '/');
      await prepPage(pb, origin, seed, false, '客户端');
      sides.push({ page: pb, name: 'client', role: 'client', pid: 'p2', seats: ['p2'], mem: {}, chars, R });
      watchWarn(sides[1]);
    }
    const ctx = { chars, lanCode: '' };
    let stallAt = now(), lastErrCheck = 0;
    for (;;) {
      if (now() - R.t0 > SEED_MS) { R.outcome = 'timeout'; R.why = `超过单种子时限 ${SEED_MS / 60000} 分钟`; await dump(R, sides, 'timeout'); break; }
      // 运行错误（每步都查）
      if (now() - lastErrCheck > 300) {
        lastErrCheck = now();
        for (const s of sides) { const e = await newErrors(s); if (e.length) { fail(R, `${s.name} 出现运行错误 / 未处理拒绝`, e.slice(0, 4)); await dump(R, [s], 'error'); } }
      }
      if (MODE === 'lan' && !ctx.lanCode) { const code = await page.evaluate(() => (document.querySelector('[data-ts="lanCode"]') || {}).textContent || ''); if (/^[2-9A-HJ-NP-Z]{4}$/.test(code.trim())) ctx.lanCode = code.trim(); }
      // 战斗：所有端都进了战斗才开打
      const scrs = await Promise.all(sides.map((s) => s.page.evaluate(() => window.__run && window.__run.screen())));
      if (scrs.every((x) => x === 'battle')) {
        for (const s of sides) if (s.screen !== 'battle') await onScreen(R, s, 'battle', ctx);
        const r = await battle(R, sides);
        stallAt = now();
        if (r === 'lost') { /* 结算页由 runStep 收尾 */ }
        else if (r !== 'won') { R.outcome = r === 'timeout' ? 'timeout' : 'stuck'; R.why = R.why || '战斗卡住'; break; }
        continue;
      }
      let acted = false, done = false, stuck = false;
      for (const s of sides) {
        if (scrs[sides.indexOf(s)] === 'battle') continue;   // 先进战斗的一端等另一端
        const r = await runStep(R, s, ctx);
        await longCheck(R, s, s.screen || '?');
        if (r === 'acted' || r === 'retry') acted = true;
        if (r === 'goal' || r === 'done') done = true;
        if (r === 'stuck-click') { s.stuckN = (s.stuckN || 0) + 1; if (s.stuckN >= 3) stuck = true; } else if (r === 'acted') s.stuckN = 0;
      }
      if (done) break;
      if (stuck) { R.outcome = 'stuck'; R.why = '同一处连续点不到 / 没反应'; break; }
      if (acted) { stallAt = now(); if (MODE === 'lan' && sides.every((s) => s.screen && s.screen !== 'battle' && !/^(title|mode|lobby|lanSelect)/.test(s.screen))) await lanRunSum(R, sides, sides[0].screen); continue; }
      if (now() - stallAt > STALL_MS) {
        R.outcome = 'stuck'; R.why = `卡死：${STALL_MS / 1000} 秒没有可交互的下一步（${sides.map((s) => `${s.name}@${s.screen}：${s.waitWhy || ''}`).join('；')}）`;
        fail(R, R.why); await dump(R, sides, 'stall'); break;
      }
      await sleep(250);
    }
    if (R.outcome === 'clear' && MODE !== 'lan') await toResult(R, sides[0]);
    if (MODE === 'lan' && R.outcome === 'clear') {
      const [a, b] = await Promise.all(sides.map((s) => s.page.evaluate(() => window.__run.net())));
      if (a.desyncs || b.desyncs) fail(R, '联机：发生过对账失败（desyncs > 0）', { host: a.desyncs, client: b.desyncs }); else check(`[${R.seed}] 联机：全程没有对账失败`, true);
    }
  } catch (e) {
    R.outcome = 'error'; R.why = String(e && e.stack || e).slice(0, 600);
    fail(R, '场景异常', R.why);
    await dump(R, sides.length ? sides : [{ page, name: 'solo' }], 'exception');
  }
  await finishSeed(R, sides);
  if (ctxB) await ctxB.close().catch(() => {});
  if (R.outcome === 'clear') check(`[${seed}] 打到第 ${ACTS} 幕首领并通过（${R.floors} 层，${(R.ms / 60000).toFixed(1)} 分钟）`, true);
  else if (R.outcome === 'defeat') warnR(R, `机器人打输了：${R.why}（流程本身没有卡死 / 报错才算通过；输了不判失败）`);
  else if (R.outcome !== 'clear') fail(R, `没有通关：${R.outcome} · ${R.why}`);
  fs.writeFileSync(path.join(R.dir, 'steps.log'), R.steps.join('\n') + '\n');
  return R;
}

/* ============================== 汇总 ============================== */
function summary(list) {
  const pct = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length / 100) / 10 : 0);
  console.log('\n================ 自动通关汇总 ================');
  console.log(`模式 ${MODE === 'lan' ? '局域网（两个 context）' : '单人双控'} · 目标第 ${ACTS} 幕首领 · 演出 ${SPEED} 倍速 · 视口 ${VW}×${VH}`);
  for (const R of list) {
    const types = [...new Set(R.nodes)].map((t) => B.NODE_NAME[t] || t).join(' ');
    console.log(`种子 ${R.seed}${R.mode === 'lan' ? '（联机）' : ''}：${{ clear: '通关', defeat: '打输', stuck: '卡死', error: '异常', timeout: '超时' }[R.outcome] || R.outcome} · ${R.why}`);
    console.log(`  层数 ${R.floors} · 用时 ${(R.ms / 60000).toFixed(1)} 分钟 · 平均每层 ${pct(R.floorT)} 秒 · 战斗 ${R.battles} 场 · 步数 ${R.n} · 失败项 ${R.fails.length} · 提示 ${R.warns.length}`);
    console.log(`  走过的节点：${R.nodes.join('')}（${types}）· 事件 id：${R.events.join(', ') || '无'}${R.storyIds ? ' · 剧情：' + [...R.storyIds].join(', ') : ''}${R.tips ? ' · 新手提示：' + [...R.tips].join(', ') : ''}`);
    if (ACTS > 1) console.log(`  分幕：${Object.keys(R.nodesAct).map((k) => `第${k}幕 ${R.nodesAct[k].join('')}${R.bossAct[k] ? ' 首领 ' + R.bossAct[k] : ''}`).join(' · ')}`);
    console.log(`  覆盖：${[...R.tags].join('、')}`);
    console.log(`  性能：长任务（> 50 ms）${R.perf.long} 次（最长 ${R.perf.longMax} ms）· JS 堆峰值 ${(R.perf.heapPeak / 1048576).toFixed(1)} MB · 战斗待机 ${R.perf.idle.map((x) => `${x.label} 主线程 ${x.main}% / 全进程 ${x.proc}%`).join('；') || '未量'}`);
    if (R.fails.length) console.log('  失败：\n    ' + R.fails.slice(0, 12).join('\n    '));
    if (R.consoleWarn && R.consoleWarn.length) { const uniq = [...new Set(R.consoleWarn.map((x) => x.split(' @ ')[0]))]; console.log(`  控制台告警 ${R.consoleWarn.length} 条（${uniq.length} 种）：\n    ` + uniq.slice(0, 8).map((u) => R.consoleWarn.find((x) => x.startsWith(u))).join('\n    ')); }
  }
  const miss = REQUIRED.filter((t) => !COV.tags.has(t));
  console.log(`全部种子合计覆盖：节点类型 ${[...COV.types].map((t) => B.NODE_NAME[t] || t).join(' ')} · 事件 ${[...COV.events].join(', ')}（结构 ${[...COV.evSt].join(' / ')}）· 首领 ${[...COV.bosses].join(' ')} · 遭遇 ${COV.encs.size} 种 · 界面 ${[...COV.screens].join(' ')}`);
  for (let a = 1; a <= ACTS; a++) { const ts = [...COV.typesAct].filter((x) => x[0] === String(a)).map((x) => x.slice(1)); const es = [...COV.evAct].filter((x) => x.startsWith(a + ':')).map((x) => x.slice(2)); console.log(`第 ${a} 幕：节点 ${ts.map((t) => B.NODE_NAME[t] || t).join(' ')} · 事件（结构:id）${es.join(' ')}`); }
  console.log(miss.length ? `没覆盖到：${miss.join('、')}` : '要求的节点 / 操作全部覆盖到了');
  if (miss.length && list.length >= 3) warn('覆盖不全', miss);
  fs.mkdirSync(OUT, { recursive: true });
  const sumJson = JSON.stringify({ at: new Date().toISOString(), mode: MODE, acts: ACTS, speed: SPEED, viewport: [VW, VH], idx0: IDX0,
    seeds: list.map((R) => ({ seed: R.seed, nodesAct: R.nodesAct, bossAct: R.bossAct, outcome: R.outcome, why: R.why, floors: R.floors, minutes: +(R.ms / 60000).toFixed(2), perFloorSec: pct(R.floorT), battles: R.battles, steps: R.n, nodes: R.nodes.join(''), events: R.events, tags: [...R.tags], fails: R.fails, warns: R.warns, consoleWarn: R.consoleWarn || [], longAt: R.longAt || [], perf: R.perf, story: R.storyIds ? [...R.storyIds] : [], tips: R.tips ? [...R.tips] : [] })),
    coverage: { types: [...COV.types], typesAct: [...COV.typesAct], evAct: [...COV.evAct], events: [...COV.events], evSt: [...COV.evSt], bosses: [...COV.bosses], encs: [...COV.encs], screens: [...COV.screens], tags: [...COV.tags], missing: miss } }, null, 1);
  fs.writeFileSync(path.join(OUT, `summary_${MODE}.json`), sumJson);
  // 逐个种子分开跑时各留一份（不被下一次覆盖）
  fs.writeFileSync(path.join(OUT, `summary_${MODE}_a${ACTS}_s${list.map((R) => R.seed).join('-')}.json`), sumJson);
  console.log(`汇总已写 ${path.join(OUT, `summary_${MODE}.json`)}`);
}

const PAGE_SIDE = { page: null, R: null };
export default async function (page, c) {
  PAGE_SIDE.page = page;
  await page.context().addInitScript(U.initProbe);
  const origin = new URL(page.url()).origin;
  const list = [];
  for (let i = 0; i < SEEDS.length; i++) list.push(await playSeed(page, origin, SEEDS[i], IDX0 + i, c));
  summary(list);
  // run.mjs 末尾只看最后一页的 __errors：各种子已自己查过，这里清掉旧页的记录，免得重复判
}
