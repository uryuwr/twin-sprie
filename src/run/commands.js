/* 局内指令层：一切"改 run 状态"的操作都是一条带 pid 的纯 JSON 指令，由这里一处校验、一处执行。
 * 单人双控（热座）、局域网主机、局域网客户端三种输入源走同一个接口（界面只调 A.cmd(指令)）：
 *   单人：app.js 的 A.cmd 直接 applyRunCmd 并重绘；
 *   局域网：客户端把指令发给主机 → 主机 applyRunCmd（校验 pid = 连接绑定的座位）→ 编号广播 → 客户端同序 applyRunCmd，对校验和（src/net/session.js）。
 * 所以本文件里的执行只能用 rngOf(run) 的分流随机、只读 run 与规则表：不用 Math.random / Date / localStorage 去影响 run。
 * 设计文档：doc/twin-spire/design/局域网联机_v1.md §4（指令表与"两人都要"的屏障）。
 *
 * 局域网与单人的差别都在这里按 run.mode === 'net' 分支：
 *   - 屏障（继续 / 收下 / 结算 / 离开…）：单人一次点击即走；局域网每人点一次，两人都点了才走（st.bar），改了自己的选择 = 取消准备。
 *   - 星匣：单人直接分配（不能重复）；局域网各放意向，都确认后揭晓，撞车时持优先星的一方先拿、优先星交给对方。
 *   - 买给搭档 / 合购：单人直接成交；局域网变成"待对方收下"的报价（st.offers），对方收下才扣钱入组。
 *   - 地图投票 / 事件共同决定：单人直接走；局域网两人投票，一致即走，不一致由主机 5 秒后发 mapWheel / evWheel（星盘，补偿与 run.vb 共用）。
 *   - 默契暗选：单人只选一次视为默契；局域网两人各自暗选，都选了才翻开。
 * 加新指令：在 H 里加一项 {step, owner, run}；界面 act 里调 A.cmd({t, pid, …})；actOwner() 里登记 act → 谁能点（局域网给搭档的按钮挂 data-off）。 */
import * as flow from './flow.js';
import { seeItems } from './codex.js';   // 星录：星露获得记录（只写本机局外进度）
import { rngOf } from './rng.js';
import * as SH from './shop.js';
import { removePrice } from './rules_local.js';
import { cardName, plainText, transferWhy, forWhy, isCurse, isLinked } from './core_adapter.js';
import { eventById, resolveEvent, resolveVotes, resolveClaims, needWhy } from './events.js';
import { ECON } from './data/run_data.js';
import * as core from '../core/index.js';   // v1.8 星露数据（ITEMS / ITEM_SLOTS）
import { actOf } from './acts.js';
import { applyDial, applySonar, dialFacingNodes, dialReachSet, dialCapReason } from './dial.js';
import { STORY_CMDS, storySplit } from '../story/cmds.js';
import { initStory } from '../story/gate.js';   // 剧情演出：storyDone / storyForce / storyVote / storyWheel / storyEnd（剧情演出岗 2026-11-21）

/** 局内指令修订号：指令语义变了就 +1（进联机版本串，两端不一致不能入座）。
 *  2：每人自己的当前步骤（viewOf / run.lanes / 先去地图投票 / rtake，零碎交互岗 2026-11-21）。
 *  3：剧情演出指令 story*（run.story：看过的段落、选择支、结局投票；剧情演出岗 2026-11-21）。
 *  4：重打本局 rstAsk / rstAns / rstCancel（run.rst 待确认的请求；玩法系统 · 防 SL v1 2026-11-21）。
 *  5：首局第 0 层 step.mine（每人只能挑自己面前的 2 件）、共享柜台"意向 + 优先星"want / 撞车交接（st.want、run.prioOn；玩法系统兼联机岗 2026-11-21）。
 *  6：局域网"替搭档付删卡"改成报价（offers kind rm：对方收下才成交、自己挑删哪张；两人都离店前不回应 = 婉拒；玩法系统兼联机岗 2026-11-21）。
 *  7：星露（v1.8，卡牌与数值岗 2026-11-22）：itemTake / itemDrop / itemUseOut；奖励 kind 'item'；商店星露货架 buy where 'it' + pid（可带 replace）。
 *  8：删卡"先付钱、后挑牌"（玩法系统 2026-11-22）：分头行动 splitRemove 点下就扣钱、记删卡次数，汇合后必须挑一张（不再扣钱）；
 *     局域网替搭档付删卡在"收下"时扣钱；车道里还有一张没挑完的商店删卡时，同一副牌组不能再删。 */
export const RUN_REV = 12;   // 12：星环拨转 v2（dial / dialSonar）；11：审核 1123。
// 10：v1.9 锻星：精英战跳过选牌可升级一张已有的牌（skipUp），已升级奖励卡的概率见各幕 upReward。

const { other, PIDS } = flow;
const isPid = (p) => p === 'p1' || p === 'p2';
const nm = (run, p) => flow.nameOf(run, p);
const NOFX = { toast() {}, gain() {} };
const ok = (extra) => Object.assign({ ok: true, reason: '' }, extra || {});
const no = (reason) => ({ ok: false, reason });
const net = (run) => run.mode === 'net';

/* ---------- 屏障（局域网：两人都点才走） ---------- */
function bar(st) { if (!st.bar) st.bar = { p1: false, p2: false }; return st.bar; }
/** 改了自己的选择 = 取消准备（局域网）。 */
function unbar(run, st, p) { if (net(run) && st && st.bar && isPid(p)) st.bar[p] = false; }
/** 屏障：单人直接 done()；局域网记 pid 已准备，两人都准备了才 done()。返回是否已经走了。 */
function barrier(run, st, pid, done) {
  if (!net(run)) { done(); return true; }
  const b = bar(st);
  b[pid] = true;
  if (b.p1 && b.p2) { done(); return true; }
  return false;
}

/* ---------- 每人自己的当前步骤（局域网；零碎交互岗 2026-11-21，设计 局域网联机_v1.md §4.1） ----------
 * 共享步骤队列 run.step / run.steps 不变：两人都要到的屏障、主机权威、校验和、快照都照旧。在它之上加两件事：
 *   ① 个人步骤（选牌器：只有操作者 by 能点）在局域网里不排进共享队列，而是挪进操作者自己的车道 run.lanes[by]，
 *      两人可以同时挑（营地两人都锻星 / 共修、分头行动汇合后、事件里各删一张）；共享步骤照常往下走（商店删卡时搭档继续逛店）。
 *   ② 先完成的人先走：在屏障步骤（奖励 / 物资 / 离开商队 / 事件结束）点了"继续"、而后面没有别的步骤时，他的界面就是地图，
 *      可以先投票、看计划；出发仍要两人都在地图上、票一致（vote 只收"界面是地图"的人的票）。点"取消"回到原页面改选。
 *   战斗不等人旁观：车道里还有人在挑牌时战斗步骤先不进，没挑的人看搭档挑牌，两人车道都空了一起开战。
 * 每人当前看到的步骤 = viewOf(run, pid)；指令按发令人的 viewOf 判断"在不在这一步"（shared 指令看共享步骤 run.step）。 */
const lanesOf = (run) => run.lanes || (run.lanes = { p1: [], p2: [] });
const laneBusy = (run, p) => !!(run.lanes && run.lanes[p] && run.lanes[p].length);
const anyLane = (run) => laneBusy(run, 'p1') || laneBusy(run, 'p2');
const personal = (s) => !!s && s.t === 'pick' && isPid(s.by || s.pid);
/** = flow.nextStep；局域网时先把队列最前面的个人步骤挪进各自的车道。 */
function advance(run) {
  if (net(run)) { const L = lanesOf(run); while (run.steps.length && personal(run.steps[0])) { const s = run.steps.shift(); L[s.by || s.pid].push(s); } }
  flow.nextStep(run);
}
/** 选牌步骤做完：在车道里就出车道（不动共享队列），否则照旧下一步。 */
function donePick(run, st) {
  const L = run.lanes && run.lanes[st.by || st.pid];
  if (L && L[0] === st) { L.shift(); return; }
  flow.nextStep(run);
}
/** 点了"继续"之后可以先去地图的步骤（结算不会再给这个人塞步骤）。 */
const AHEAD = {
  reward: (run, st, p) => !(st.skipUp && st.cols && st.cols[p] && st.cols[p].pick === 'skip' && !st.cols[p].rerolled),
  box: () => true,
  shop: (run, st, p) => !!(st.left && st.left[p]),
  event: (run, st) => st.phase === 'done' && !(st.after && st.after.length) && !st.offer,
};
/** p 是不是"已经点了继续、先到地图上了"（屏障还在等搭档）。 */
export function aheadOf(run, p) {
  const st = run && run.step;
  if (!st || !net(run) || !isPid(p) || laneBusy(run, p)) return false;
  if (!st.bar || !st.bar[p] || st.bar[other(p)]) return false;
  if (run.steps && run.steps.length) return false;
  const f = AHEAD[st.t];
  return !!(f && f(run, st, p));
}
/** p 现在看到的步骤（null = 地图）。单人双控 = 共享步骤。 */
export function viewOf(run, p) {
  if (!run) return null;
  if (!net(run) || !isPid(p)) return run.step;
  if (laneBusy(run, p)) return run.lanes[p][0];
  const st = run.step;
  if (!st) return null;
  if (st.t === 'battle' && anyLane(run)) return run.lanes[other(p)][0];   // 搭档还在挑牌：先看他挑，挑完一起开战
  if (aheadOf(run, p)) return null;
  return st;
}
/** 两人都在地图上（共享步骤走完、车道都空）：只有这时才出发、才存档。 */
export const onMap = (run) => !!run && !run.step && !anyLane(run);
/** p 的车道里还有几步（界面"X 在挑牌"用）。 */
export const laneOf = (run, p) => (run && run.lanes && run.lanes[p]) || [];
/** 转为单人双控：车道里的步骤按 1P → 2P 排回共享队列最前面（战斗在车道清空前不会开始，所以这里不会打断战斗）。 */
export function unlane(run) {
  if (!run || !run.lanes) return run;
  const q = (run.lanes.p1 || []).concat(run.lanes.p2 || []);
  delete run.lanes;
  if (q.length) { run.steps = q.concat(run.step ? [run.step] : [], run.steps || []); run.step = null; flow.nextStep(run); }
  return run;
}

/* ---------- 单人双控的共修：两栏选牌器（主流程 §5 灰盒未做项；局域网里两张选牌各进各的车道，不走这里） ---------- */
/** st 是"替搭档升级联动牌"的选牌、队列下一张正好是搭档替自己挑的那张 → 返回那一张（第二栏），否则 null。只在单人双控成立。 */
export function pickPair(run, st) {
  if (!run || net(run) || !st || st.t !== 'pick' || st.mode !== 'upgrade' || !st.linked || !isPid(st.by)) return null;
  const n = run.steps && run.steps[0];
  return n && n.t === 'pick' && n.mode === 'upgrade' && n.linked && n.by === other(st.by) && n.pid === other(st.pid) ? n : null;
}
/** 共修那一栏有没有能升级的联动牌（没有就不要求选）。 */
export const pairCan = (run, s) => run.P[s.pid].deck.some((x) => !x.up && !isCurse(x.id) && isLinked(x.id));

/* ---------- 收货（商店 / 报价共用） ---------- */
function deliver(run, w, payer, to, isRelic, fx, replace, drinkTarget) {
  if (w.item) { putItem(run, to, w.id, replace, fx, drinkTarget); return; }   // v1.8 星露（商店货架）
  if (isRelic) flow.addRelic(run, to, flow.relicItem(w.id), fx);
  else { flow.addCard(run, to, w.id); fx.gain(to, payer === to ? '卡牌' : `${nm(run, payer)}付钱的卡牌`, cardName(w.id), plainText(w.id)); }
}
const nameFn = (run) => (q) => nm(run, q);

/* ---------- v1.8 星露：拿进瓶位 ---------- */
const slotsOf = (P) => (Array.isArray(P.items) ? P.items : (P.items = new Array(core.ITEM_SLOTS).fill(null)));
const okReplace = (r) => r == null || r === -1 || (Number.isInteger(r) && r >= 0 && r < core.ITEM_SLOTS);
/** 11.27 #9：回血星露在非战斗丢弃/替换/放弃时可顺手喝掉（自己或搭档 +50%）。 */
function drinkOutHeal(run, p, id, target, fx) {
  if (!isPid(target) || (run.step && run.step.t === 'battle')) return false;
  const it = id ? core.ITEMS[id] : null;
  if (!it || !it.outOfBattle || !it.fx || !it.fx.heal) return false;
  const fxv = core.itemFx(id, target !== p), T = run.P[target];
  if (!fxv || !fxv.heal || !T) return false;
  const h = Math.max(0, Math.min(fxv.heal, T.maxHp - T.hp));
  T.hp += h; T.hpLog.push(T.hp);
  fx.toast(`${nm(run, p)}喝掉了「${it.name}」：${nm(run, target)}回复 ${h} 生命`);
  return true;
}
/** 放一瓶进 p 的瓶位：replace = 下标（替换那一瓶）/ null（放进第一个空位，满了进待处理 itemOffer）/ -1（放弃）。 */
function putItem(run, p, id, replace, fx, drinkTarget) {
  if (replace === -1) {
    if (drinkTarget && drinkOutHeal(run, p, id, drinkTarget, fx)) return;
    fx.toast(`${nm(run, p)}放弃了星露「${core.ITEMS[id].name}」`);
    return;
  }
  if (replace == null) { flow.gainItem(run, p, id, fx); return; }
  const P = run.P[p], old = slotsOf(P)[replace];
  const drankOld = !!(old && drinkTarget && drinkOutHeal(run, p, old, drinkTarget, fx));
  P.items[replace] = id;
  seeItems([id]);   // 星录获得记录（只写本机局外进度，不碰 run、不耗随机数）
  if (!drankOld) fx.toast(`${nm(run, p)}拿到星露「${core.ITEMS[id].name}」${old ? `（换掉了「${core.ITEMS[old].name}」）` : ''}`);
}

/* ---------- 事件结算 ---------- */
function resolveEv(run, st, choice, fx) {
  const out = resolveEvent(run, rngOf(run), eventById(st.ev), choice, fx);
  st.res = out.res; st.after = out.after; st.relics = out.relics; st.phase = 'done';
  if (out.items && out.items.length) st.items = out.items;   // v1.8 星露（事件结果字段 items: [id]）
  st.votes = null; st.secret = null;
}
const voteKey = (k, who) => (who ? k + ':' + who : k);
const parseKey = (key) => { const [k, who] = String(key).split(':'); return { k, who: who || null }; };

/** 局域网：共同决定 / 认领的两张票都到了 → 一致就结算，否则标记分歧（主机 5 秒后发 evWheel）。 */
function settleEvVotes(run, st, ev, fx) {
  const v = st.votes;
  if (!v || !v.p1 || !v.p2) return;
  const a = parseKey(v.p1), b = parseKey(v.p2);
  if (v.p1 === v.p2) { resolveEv(run, st, { k: a.k, who: a.who }, fx); return; }
  const o = ev.opts.find((x) => x.k === a.k);
  // 同一个"谁来"的选项，两人都说"我来"：生命比例高的出面（同比例看优先星）
  if (a.k === b.k && o && o.who && a.who === 'p1' && b.who === 'p2') { resolveEv(run, st, { k: a.k, who: resolveClaims(run, { p1: true, p2: true }) }, fx); return; }
  st.split = true;
}

/* ---------- 地图投票（局域网） ---------- */
function mapVotes(run) {
  if (!run.mv || run.mv.at !== run.pos) run.mv = { at: run.pos, p1: null, p2: null, split: false };
  return run.mv;
}
function goNode(run, k, fx) { run.mv = null; flow.enterNode(run, k, fx); }

/* ---------- 重打本局（防 SL v1；设计 doc/twin-spire/design/存档与防SL_v1.md §5） ----------
 * 同一种子、同一对角色、同一进阶、同一份开局局外快照，从第一幕开头重来（flow.restartRun）；不结算星图点、不写局外进度（等同放弃不结算）。
 * 单人双控：rstAsk 直接执行（界面先弹二次确认）。局域网：rstAsk 挂一份待确认的请求 run.rst = {by}，搭档 rstAns 同意才执行；
 * 拒绝 / 发起人撤回 / 主机 RST_MS 内没等到回应（主机发 rstCancel{why: 'timeout'}）就取消。执行 = 原地换掉 run 的全部字段（两端同序，校验和一致）。 */
export const RST_MS = 30000;
const RST_WHY = (run) => (run.result ? '这一局已经结算了' : run.step && run.step.t === 'battle' ? '战斗中不能重打本局：打完这一场再说' : '');
function doRestart(run, fx) {
  const fresh = flow.restartRun(run);
  if (run.story) initStory(fresh);   // 原局带剧情（真入口开局）→ 新局也带，从开场重新放（看过的不记，重打 = 从头来）
  for (const k of Object.keys(run)) delete run[k];
  Object.assign(run, fresh);
  fx.toast('重打本局：从第一幕开头、同一张星图重新开始');
}
/** 局域网：现在有没有待确认的重打请求（主机据此挂超时）。 */
export const pendingRestart = (run) => (run && run.mode === 'net' && run.rst ? run.rst : null);

/* ======================================================================
 * 指令表：t → { step: 步骤类型（'map' = 在地图上）, owner(run, c, st) → 'p1'|'p2'|'any'|'host', run(run, c, st, fx) → {ok, reason} }
 * owner 只在局域网生效（主机校验 cmd.pid）；单人双控一人可以替两个角色下指令。
 * ====================================================================== */
const H = {
  /* —— 开局物资 / 星匣（共享桌面） —— */
  boxGive: {
    step: 'box', owner: (run, c) => c.who,
    run(run, c, st) {
      if (!isPid(c.who) || !Number.isInteger(c.i) || !st.items[c.i]) return no('没有这件');
      const o = other(c.who);
      const it = st.items[c.i], r = it.supply ? null : flow.relicItem(it.id);
      if (r && r.char && !r.res && r.char !== run.P[c.who].ch) return no(`「${r.name}」仅${core.CHARACTERS[r.char] ? core.CHARACTERS[r.char].name : r.char}可用`);
      if (st.mine && !(st.mine[c.who] || []).includes(c.i)) return no(`这件在${nm(run, o)}面前：每人从自己的 2 件里挑 1 件`);   // 首局第 0 层
      if (!net(run) && st.own[o] === c.i) return no(`这件已经给了${nm(run, o)}`);
      st.own[c.who] = st.own[c.who] === c.i ? null : c.i;
      unbar(run, st, c.who);
      return ok();
    },
  },
  boxTake: {
    step: 'box', owner: () => 'any',
    run(run, c, st, fx) {
      const take = () => {
        for (const p of PIDS) {
          const it = st.items[st.own[p]];
          if (it.supply) flow.applySupply(run, p, flow.supplyDef(it.supply), fx);
          else flow.addRelic(run, p, flow.relicItem(it.id), fx);
        }
        if (st.bonus) flow.addRelic(run, 'p1', flow.relicItem(st.bonus), fx);
        flow.nextStep(run);
      };
      if (!net(run)) {
        if (st.own.p1 == null || st.own.p2 == null) return no('两个人各要指定一件');
        if (st.own.p1 === st.own.p2) return no('两人不能拿同一件');
        take();
        return ok();
      }
      if (st.own[c.pid] == null) return no('先在一件上放意向');
      const b = bar(st);
      b[c.pid] = true;
      if (!(b.p1 && b.p2)) return ok();
      if (st.own.p1 === st.own.p2) {
        // 撞车：持优先星的一方先拿；另一方从剩下的里再选，优先星随即交给他
        const win = run.prio || 'p1', lose = other(win), name = (flow.relicItem(st.items[st.own[win]].id) || flow.supplyDef(st.items[st.own[win]].supply) || {}).name || '这件';
        st.own[lose] = null; b[lose] = false; run.prio = lose; run.prioOn = true; st.clash = (st.clash || 0) + 1;   // prioOn：第一次真撞车后优先星才常驻头像徽章（局内流程 §2.3）
        fx.toast(`撞车：${nm(run, win)}持优先星，先拿「${name}」；优先星交给${nm(run, lose)}，${nm(run, lose)}从剩下的里再选`);
        return ok();
      }
      take();
      return ok();
    },
  },

  /* —— 战后奖励（各自三选一 + 赠予；选择到屏障前都能改） —— */
  rpick: {
    step: 'reward', owner: (run, c) => c.who,
    run(run, c, st) {
      const col = st.cols[c.who];
      if (!col || col.locked) return no('这一栏已经锁定');
      let id;
      if (c.ref === 'r') { if (!col.recv) return no('没有送来的选项'); id = col.recv.id; } else { const x = col.opts[c.ref]; if (!x || x.gave) return no('这个选项已经送出去了'); id = x.id; }
      if (col.pick === id) { col.pick = null; col.done = false; } else { col.pick = id; col.done = true; }
      unbar(run, st, c.who);
      return ok();
    },
  },
  rskip: {
    step: 'reward', owner: (run, c) => c.who,
    run(run, c, st) {
      const col = st.cols[c.who];
      if (!col || col.locked || col.none) return no('这一栏不能跳过');
      if (col.pick === 'skip') { col.pick = null; col.done = false; } else { col.pick = 'skip'; col.done = true; }
      unbar(run, st, c.who);
      return ok();
    },
  },
  // 11.27 额外需求 #1：精英 / 首领奖励支持刷新 1 张牌（与跳过锻星互斥：刷新后跳过不再触发锻星）
  rreroll: {
    step: 'reward', owner: (run, c) => c.who,
    run(run, c, st, fx) {
      const p = c.who, col = st.cols[p];
      if (st.kind !== 'card' || !st.reroll) return no('本次奖励不支持刷新卡牌');
      if (!col || col.locked || col.none) return no('这一栏不能刷新');
      if (col.rerolled) return no('本次奖励已经刷新过 1 张牌');
      if (col.pick === 'skip') return no('已选择跳过锻星，取消跳过后才能刷新卡牌');
      const x = Number.isInteger(c.i) ? col.opts[c.i] : null;
      if (!x) return no('没有这个选项');
      if (x.gave) return no('送出的卡牌不能刷新：先撤回');
      const excl = col.opts.map((o) => o.id).concat(col.recv ? [col.recv.id] : []);
      const fresh = flow.rollOneFor(run, p, st.rollKind || 'elite', excl);
      if (!fresh) return no('卡池里没有可替换的新牌了');
      const oldId = x.id;
      col.opts[c.i] = { id: fresh.id, gave: false, up: !!fresh.up };
      if (col.pick === oldId) { col.pick = null; col.done = false; }
      col.rerolled = true;
      unbar(run, st, p);
      fx.toast(`${nm(run, p)}刷新了「${cardName(oldId)}」→「${cardName(fresh.id)}${fresh.up ? '+' : ''}」（本次跳过不再锻星）`);
      return ok();
    },
  },
  rgift: {
    step: 'reward', owner: (run, c) => c.who,
    run(run, c, st, fx) {
      const p = c.who, col = st.cols[p], o = other(p), c2 = st.cols[o], L = st.kind === 'card', x = col && col.opts[c.i];
      if (!x) return no('没有这个选项');
      if (L && transferWhy(x.id, 'gift', run.P[o].ch)) return no(transferWhy(x.id, 'gift', run.P[o].ch));   // 第三参：收牌人角色（卡的 notFor：援护不能送给菲尔）
      if (c2.none) return no(`${nm(run, o)}这次没有奖励，不能送`);
      if (col.opts.some((y) => y.gave)) return no('每次奖励每人最多送 1 个');
      if (col.pick === x.id) return no(`这${L ? '张' : '件'}你自己选了`);
      x.gave = true; c2.recv = { id: x.id, from: p }; st.withdrawn[o] = false; run.st.gifts[p]++;
      fx.toast(`${nm(run, p)}送给${nm(run, o)}：成为对方的第 4 个选项${c2.done ? '（对方已选完，可以换成这张）' : ''}`);
      return ok();
    },
  },
  ungift: {
    step: 'reward', owner: (run, c) => c.who,
    run(run, c, st) {
      const p = c.who, col = st.cols[p], o = other(p), c2 = st.cols[o];
      if (!c2.recv) return no('没有送出的选项');
      if (c2.pick === c2.recv.id) return no(`${nm(run, o)}已经选了它，撤回不了`);
      col.opts.forEach((x) => { x.gave = false; }); c2.recv = null; st.withdrawn[o] = true; run.st.gifts[p]--;
      return ok();
    },
  },
  // 先到地图上的人收到迟到的赠予："换成这张？"→ 换（不取消准备；出发前不回应 = 不换，局内流程 §2.2）
  rtake: {
    step: 'reward', shared: true, owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const col = st.cols[c.pid];
      if (!col || col.locked || !col.recv) return no('没有送来的选项');
      if (col.pick === col.recv.id) return no('已经换成这张了');
      col.pick = col.recv.id; col.done = true;
      const name = st.kind === 'card' ? cardName(col.recv.id) : st.kind === 'item' ? (core.ITEMS[col.recv.id] || {}).name || '' : (flow.relicItem(col.recv.id) || {}).name || '';
      fx.toast(`${nm(run, c.pid)}换成了${nm(run, col.recv.from)}送来的「${name}」`);
      return ok();
    },
  },
  rnext: {
    step: 'reward', owner: () => 'any',
    run(run, c, st, fx) {
      const done = (p) => st.cols[p].done || st.cols[p].none;
      const commit = () => {
        const upAfter = [];   // v1.9 锻星：跳过选牌、改为升级一张的人
        for (const p of PIDS) {
          const col = st.cols[p];
          if (col.locked) continue;
          col.locked = true;
          if (col.pick === 'skip' && st.skipUp && !col.rerolled && !col.none && run.P[p].deck.some((x) => flow.upgradable(run, x))) upAfter.push(p);
          if (col.none || !col.pick || col.pick === 'skip') continue;
          if (col.recv && col.pick === col.recv.id) run.st.giftTaken[p]++;
          if (st.kind === 'card') { flow.addCard(run, p, col.pick, flow.rewardUp(st, p, col.pick)); fx.gain(p, col.recv && col.pick === col.recv.id ? `${nm(run, other(p))}送的卡牌` : '卡牌', cardName(col.pick), plainText(col.pick)); }
          else if (st.kind === 'item') flow.gainItem(run, p, col.pick, fx);   // v1.8 星露（满了进待处理，界面再弹替换）
          else flow.addRelic(run, p, flow.relicItem(col.pick), fx);
        }
        if (upAfter.length) flow.pushFront(run, upAfter.map((p) => flow.mkPickStep({ mode: 'upgrade', pid: p, by: p, optional: false, title: `跳过选牌 · 锻星：${nm(run, p)}升级自己的 1 张牌`, sub: '升级前 / 升级后并排比较' })));
        advance(run);   // 11.27 #8：局域网各自进车道并行升级，无需互等
      };
      if (!net(run)) {
        const wait = PIDS.filter((p) => !done(p)).map((p) => nm(run, p));
        if (wait.length) return no(`${wait.join('、')}还没选：选一${st.kind === 'card' ? '张' : '件'}或跳过`);
        commit();
        return ok();
      }
      if (!done(c.pid)) return no(`先选一${st.kind === 'card' ? '张' : '件'}或跳过`);
      barrier(run, st, c.pid, () => { if (PIDS.every(done)) commit(); else bar(st)[c.pid] = false; });
      return ok();
    },
  },

  /* —— 宝箱：两把锁 —— */
  unlock: {
    step: 'chest', owner: (run, c) => (c.who === 'both' ? 'any' : c.who),
    run(run, c, st) {
      if (c.who === 'both') { if (net(run)) return no('局域网：两人各开自己那把锁'); st.locks.p1 = st.locks.p2 = true; }
      else if (isPid(c.who)) st.locks[c.who] = true;
      else return no('没有这把锁');
      if (st.locks.p1 && st.locks.p2 && !st.gold) {
        let g = rngOf(run).ri('misc', ECON.gold.chest[0], ECON.gold.chest[1]);
        if (st.zone === 'radiant') g += Math.round(g * 0.3);
        st.gold = g;
        PIDS.forEach((q) => { run.P[q].gold += g; });
      }
      return ok();
    },
  },
  chestGo: {
    step: 'chest', owner: () => 'any',
    run(run, c, st) {
      if (!(st.locks.p1 && st.locks.p2)) return no('两把锁都打开才能开星匣');
      const w = flow.relicW(run, 'chest');
      flow.pushFront(run, [flow.mkRelicBox(run, rngOf(run), '星匣 · ' + actOf(run.act).chest, `3 件遗物各取一件（宝箱品级更好：${w.join(' / ')}）`, w)]);
      flow.nextStep(run);
      return ok();
    },
  },

  /* —— 选牌器（升级 / 删卡 / 交换）：操作者 = st.by（缺省 = 牌组主人） ——
   * 单人双控的共修：两张"替对方升级联动牌"的选牌连在一起（pickPair）时两栏同屏：c.k = 1 指第二栏（队列里那一张），pkGo / pkSkip 带 both 一次结算两栏。 */
  pkSel: {
    step: 'pick', owner: (run, c, st) => st.by || st.pid,
    run(run, c, st) {
      const tg = c.k === 1 ? pickPair(run, st) : st;
      if (!tg) return no('没有第二栏');
      if (!run.P[tg.pid].deck.some((x) => x.u === c.u)) return no('牌组里没有这张');
      tg.sel = c.u;
      return ok();
    },
  },
  pkPage: {
    step: 'pick', owner: (run, c, st) => st.by || st.pid,
    run(run, c, st) {
      const tg = c.k === 1 ? pickPair(run, st) : st;
      if (!tg) return no('没有第二栏');
      if (c.d !== 1 && c.d !== -1) return no('翻页方向不对');
      tg.page = (tg.page || 0) + c.d; tg.sel = null;
      return ok();
    },
  },
  pkGo: {
    step: 'pick', owner: (run, c, st) => st.by || st.pid,
    run(run, c, st, fx) {
      if (c.both) {
        const pr = pickPair(run, st);
        if (!pr) return no('没有第二栏');
        for (const s of [st, pr]) if (!run.P[s.pid].deck.some((x) => x.u === s.sel) && pairCan(run, s)) return no(`${nm(run, s.by)}那一栏还没选（替${nm(run, s.pid)}升哪张）`);
        for (const s of [st, pr]) {
          const card = run.P[s.pid].deck.find((x) => x.u === s.sel);
          const msg = card ? flow.applyPick(run, s, card) : '';
          if (msg) fx.toast(msg.replace(/^!/, ''), msg[0] === '!');
        }
        donePick(run, st); donePick(run, pr);
        return ok();
      }
      const card = run.P[st.pid].deck.find((x) => x.u === st.sel);
      if (!card) return no('先在左边选一张');
      // 车道里的商店删卡：商店还是共享步骤 run.step（不在 run.steps 里），交给 applyPick 记"删过 / 替搭档付过"
      if (st.shopRef === true && run.step && run.step.t === 'shop' && !run.steps.some((x) => x.t === 'shop')) st.shopRef = run.step;
      const msg = flow.applyPick(run, st, card);
      if (msg) fx.toast(msg.replace(/^!/, ''), msg[0] === '!');
      donePick(run, st);
      return ok();
    },
  },
  pkSkip: {
    step: 'pick', owner: (run, c, st) => st.by || st.pid,
    run(run, c, st) {
      if (!st.optional) return no('这一步要选一张');
      if (c.both) { const pr = pickPair(run, st); if (!pr) return no('没有第二栏'); donePick(run, st); donePick(run, pr); return ok(); }
      donePick(run, st);
      return ok();
    },
  },

  /* —— 归途星图碎片 / 虫洞（同步：两人都看完或跳过才走） —— */
  fragGo: { step: 'frag', owner: () => 'any', run(run, c, st) { barrier(run, st, c.pid, () => { flow.takeFrag(run); flow.nextStep(run); }); return ok(); } },
  // 虫洞：回血 → 还有下一幕就着陆新星球，否则通关结算（flow.leaveWorm，多幕框架 2026-11-21）
  wormGo: { step: 'worm', owner: () => 'any', run(run, c, st) { barrier(run, st, c.pid, () => { flow.leaveWorm(run); }); return ok(); } },

  /* —— 商店 —— */
  buy: {
    step: 'shop', owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const payer = c.pid, to = c.to;
      if (!isPid(to)) return no('收货人不对');
      if (net(run) && st.left && st.left[payer]) return no('你已经离开商队了');
      const why = SH.buyWhy(run, st, c.where, c.i, payer, to, nameFn(run));
      if (why) return no(why);
      if (net(run) && to !== payer) {
        // 局域网：买给搭档 = 报价，对方点"收下"才扣钱入组（局内流程 §3.1）
        const w = SH.payPrice(run, (c.where === 'cc' ? st.cc : c.where === 'cr' ? st.cr : SH.isItemWhere(c.where) ? st.items[c.where.slice(2)] : st.shelf[c.where.slice(2)])[c.i], payer);
        offer(st, { kind: 'buy', where: c.where, i: c.i, from: payer, to, price: w });
        fx.toast(`${nm(run, payer)}想送给${nm(run, to)}一件商品（${w}）：等对方收下`);
        return ok();
      }
      if (SH.isItemWhere(c.where) && !okReplace(c.replace)) return no('瓶位不对');
      const r = SH.buy(run, st, c.where, c.i, payer, to, nameFn(run));
      if (!r.ok) return no(r.why);
      deliver(run, r.w, payer, to, r.isRelic, fx, c.replace, c.drinkTarget);
      if (r.clash) fx.toast(`撞车：两人都想买，${nm(run, payer)}持优先星先买下；优先星交给${nm(run, other(payer))}`);
      return ok();
    },
  },
  // 共享柜台"想买"（意向，局内流程 §3.1）：切换；搭档看得见；撞同一件时看优先星（规则在 shop.js clashWhy / buy）
  want: {
    step: 'shop', owner: (run, c) => c.pid,
    run(run, c, st) {
      if (!isPid(c.pid) || !Number.isInteger(c.i)) return no('没有这件商品');
      const why = SH.wantWhy(run, st, c.where, c.i, c.pid);
      if (why) return no(why);
      SH.toggleWant(st, c.where, c.i, c.pid);
      return ok();
    },
  },
  cobuy: {
    step: 'shop', owner: () => 'any',
    run(run, c, st, fx) {
      const why = SH.coBuyWhy(run, st, c.i, nameFn(run));
      if (why) return no(why);
      if (net(run)) {
        offer(st, { kind: 'cobuy', i: c.i, from: c.pid, to: other(c.pid), price: Math.ceil(st.cr[c.i].price / 2) });
        fx.toast(`${nm(run, c.pid)}发起合购：等${nm(run, other(c.pid))}确认`);
        return ok();
      }
      const r = SH.coBuy(run, st, c.i, nameFn(run));
      if (!r.ok) return no(r.why);
      flow.addRelic(run, isPid(c.pid) ? c.pid : 'p1', flow.relicItem(r.w.id), fx);
      return ok();
    },
  },
  offerAns: {
    step: 'shop', shared: true, owner: (run, c, st) => { const o = (st.offers || []).find((x) => x.id === c.id); return o ? o.to : 'any'; },
    run(run, c, st, fx) {
      const list = st.offers || [], o = list.find((x) => x.id === c.id);
      if (!o) return no('这份报价已经失效了');
      st.offers = list.filter((x) => x !== o);
      if (!c.yes) { fx.toast(`${nm(run, o.to)}婉拒了${o.kind === 'cobuy' ? '合购' : o.kind === 'rm' ? `${nm(run, o.from)}替他付的删卡` : `${nm(run, o.from)}送的东西`}`); return ok(); }
      if (o.kind === 'rm') {
        // 收下替搭档付的删卡：先占掉"每店每副牌组 1 次"与"替搭档付钱 1 件"，选牌进牌组主人自己的车道（必须挑一张）。
        // 收下时就扣付钱人的钱、记删卡次数（RUN_REV 8）：之前挑完才扣，付钱的人还在店里，搭档挑牌期间把钱花掉 → "金币不够，删卡取消"、名额白占
        const why = SH.removeWhy(run, st, o.from, o.to, nameFn(run));
        if (why) { fx.toast('删卡没成：' + why, true); return ok(); }
        const price = removePrice(run, o.to, o.from);
        run.P[o.from].gold -= price; run.P[o.to].removes++;
        st.rm[o.to] = true; st.gave[o.from] = (st.gave[o.from] || 0) + 1; run.st.buyFor[o.from]++;
        lanesOf(run)[o.to].push(flow.mkPickStep({ mode: 'remove', pid: o.to, by: o.to, payer: o.from, price: 0, paid: price, optional: false, title: `删卡：从${nm(run, o.to)}的牌组移除 1 张`, sub: `${nm(run, o.from)}已付 ${price} 金币（替搭档付钱的 1 件）` }));
        return ok();
      }
      if (o.kind === 'cobuy') {
        const r = SH.coBuy(run, st, o.i, nameFn(run));
        if (!r.ok) { fx.toast('合购没成：' + r.why, true); return ok(); }
        flow.addRelic(run, o.from, flow.relicItem(r.w.id), fx);
        return ok();
      }
      const r = SH.buy(run, st, o.where, o.i, o.from, o.to, nameFn(run));
      if (!r.ok) { fx.toast('没买成：' + r.why, true); return ok(); }
      deliver(run, r.w, o.from, o.to, r.isRelic, fx);
      return ok();
    },
  },
  shopRefresh: {
    step: 'shop', owner: (run, c) => c.who,
    run(run, c, st, fx) {
      const r = SH.refresh(run, rngOf(run), st, c.who, nameFn(run));
      if (!r.ok) return no(r.why);
      fx.toast(`${nm(run, c.who)}的货架换了一批新货`);
      return ok();
    },
  },
  rm: {
    step: 'shop', owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const payer = c.pid, deckOf = c.who === 'self' ? payer : other(payer), price = removePrice(run, deckOf, payer);
      if (!isPid(payer)) return no('付钱的人不对');
      if (net(run) && st.left && st.left[payer]) return no('你已经离开商队了');
      const why = SH.removeWhy(run, st, payer, deckOf, nameFn(run));
      if (why) return no(why);
      if (net(run) && deckOf !== payer) {
        // 局域网：替搭档付删卡 = 报价（同买给搭档，局内流程 §3.1）：对方"收下"才成交、由牌组主人自己挑删哪张；两人都离店前不回应 = 婉拒，不扣钱
        offer(st, { kind: 'rm', from: payer, to: deckOf, price });
        fx.toast(`${nm(run, payer)}想替${nm(run, deckOf)}付删卡（${price}）：等对方收下`);
        return ok();
      }
      flow.pushFront(run, [flow.mkPickStep({ mode: 'remove', pid: deckOf, by: payer, payer, price, shopRef: true, title: `删卡：从${nm(run, deckOf)}的牌组移除 1 张`, sub: `${nm(run, payer)}付 ${price} 金币${payer !== deckOf ? '（算替搭档付钱的 1 件）' : ''}` }), st]);
      advance(run);   // 局域网：删卡的选牌进付钱人的车道，搭档继续逛店
      return ok();
    },
  },
  leaveShop: {
    step: 'shop', owner: () => 'any',
    run(run, c, st) {
      if (!net(run)) { flow.nextStep(run); return ok(); }
      st.left = st.left || { p1: false, p2: false };
      st.left[c.pid] = true;
      SH.dropWants(st, c.pid);   // 离店 = 自己在柜台上的"想买"作废（局内流程 §3.1 对照表）
      barrier(run, st, c.pid, () => flow.nextStep(run));
      return ok();
    },
  },

  /* —— 分头行动（店∥营） —— */
  splitAssign: {
    step: 'split', owner: () => 'any',
    run(run, c, st) {
      if (st.shopPid) return no('已经分好工了');
      if (!isPid(c.who)) return no('没有这个人');
      st.shopPid = c.who; st.shop = flow.mkShop(run, rngOf(run), run.lastZone === 'radiant' ? 0.85 : 1); st.gave = false; st.after = [];
      (run.splitBy || (run.splitBy = {}))[run.pos] = c.who;   // 地图立牌：分头之后谁站商店一边（只给界面用，地图位置 v1）
      return ok();
    },
  },
  splitBuy: {
    step: 'split', owner: (run, c, st) => st.shopPid || 'any',
    run(run, c, st, fx) {
      const buyer = st.shopPid, to = c.to, w = buyer && st.shop.shelf[buyer][c.i];
      if (!w || w.sold) return no('已售出');
      if (st.done[buyer]) return no('已经离店了');
      const price = SH.payPrice(run, w, buyer);
      if (run.P[buyer].gold < price) return no(`${nm(run, buyer)}的金币不够：还差 ${price - run.P[buyer].gold}`);
      if (forWhy(w.id, run.P[to].ch)) return no(forWhy(w.id, run.P[to].ch));   // 卡的 notFor
      if (to !== buyer && (st.gave || transferWhy(w.id, 'buy'))) return no(transferWhy(w.id, 'buy') || '这次只能替搭档付 1 件');
      run.P[buyer].gold -= price; w.sold = true; w.to = to;
      flow.addCard(run, to, w.id);
      fx.gain(to, to === buyer ? '卡牌' : `${nm(run, buyer)}付钱的卡牌`, cardName(w.id), plainText(w.id));
      if (to !== buyer) { st.gave = true; run.st.buyFor[buyer]++; }
      return ok();
    },
  },
  splitRemove: {
    step: 'split', owner: (run, c, st) => st.shopPid || 'any',
    run(run, c, st) {
      const buyer = st.shopPid;
      if (!buyer || st.done[buyer]) return no('已经离店了');
      if (st.rm) return no('已经删过了');
      const price = removePrice(run, buyer);
      if (run.P[buyer].gold < price) return no(`${nm(run, buyer)}的金币不够：还差 ${price - run.P[buyer].gold}`);
      // 当场付钱、记删卡次数，汇合后只挑删哪张（必须挑、不再扣钱）。之前是挑牌时才扣：逛店时把这笔钱花掉，汇合后"金币不够，删卡取消"，
      // 这家店的删卡机会也白占了；界面钱包也一直不变（RUN_REV 8，玩法系统 2026-11-22）
      run.P[buyer].gold -= price; run.P[buyer].removes++;
      st.rm = price;
      st.after.push(flow.mkPickStep({ mode: 'remove', pid: buyer, by: buyer, payer: buyer, price: 0, paid: price, optional: false, title: `删卡：从${nm(run, buyer)}的牌组移除 1 张`, sub: `${nm(run, buyer)}已在商队付 ${price} 金币` }));
      st.note = '汇合后挑要删的那张';
      return ok();
    },
  },
  splitLeave: { step: 'split', owner: (run, c, st) => st.shopPid || 'any', run(run, c, st) { if (!st.shopPid) return no('还没分工'); st.done[st.shopPid] = true; return ok(); } },
  splitCamp: {
    step: 'split', owner: (run, c, st) => (st.shopPid ? other(st.shopPid) : 'any'),
    run(run, c, st, fx) {
      if (!st.shopPid) return no('还没分工');
      const camper = other(st.shopPid);
      if (st.done[camper]) return no('已经完成营地行动');
      if (!['rest', 'smith', 'watch'].includes(c.k)) return no('没有这个选项');
      const target = c.k === 'watch' ? st.shopPid : camper;
      if (c.k !== 'smith') {
        const why = flow.restWhy(run, target);
        if (why) fx.toast(why, true);
        else { const h = flow.healOf(run.P[target], flow.restPctOf(run)); run.P[target].hp += h; fx.toast(`${nm(run, target)}休憩：+${h} 生命`); }
      }
      if (c.k !== 'rest') st.after.push(flow.mkPickStep({ mode: 'upgrade', pid: target, by: target, title: `锻星：${nm(run, target)}升级自己的 1 张牌`, sub: c.k === 'watch' ? `${nm(run, camper)}守夜：${nm(run, target)}休憩并锻星` : '升级前 / 升级后并排比较' }));
      if (c.k === 'watch') run.st.watch++;
      st.camp = c.k; st.done[camper] = true;
      return ok();
    },
  },
  splitJoin: {
    step: 'split', owner: () => 'any',
    run(run, c, st) {
      if (!(st.done.p1 && st.done.p2)) return no('两边都完成后才能汇合（商店点"离店"，营地选一项）');
      PIDS.forEach((p) => run.P[p].hpLog.push(run.P[p].hp));
      flow.pushFront(run, st.after || []);
      advance(run);   // 局域网：删卡 / 锻星的选牌各进各的车道，两人同时挑
      return ok();
    },
  },

  /* —— 营地 —— */
  camp: {
    step: 'camp', owner: (run, c) => c.who,
    run(run, c, st) {
      const p = c.who, o = other(p);
      if (!isPid(p) || !['rest', 'smith', 'watch', 'cotrain'].includes(c.k)) return no('没有这个选项');
      if (st.ch[o] === 'watch') return no(`${nm(run, o)}在为你守夜：在下面选两件事`);
      const why = flow.campWhy(run, st, p, c.k);
      if (why) return no(why);
      st.ch[p] = st.ch[p] === c.k ? null : c.k; st.two[p] = [];
      if (st.ch[p] === 'watch') { st.ch[o] = null; st.two[o] = []; unbar(run, st, o); }
      unbar(run, st, p);
      return ok();
    },
  },
  two: {
    step: 'camp', owner: (run, c) => c.who,
    run(run, c, st) {
      if (!isPid(c.who) || (c.j !== 0 && c.j !== 1) || !['rest', 'smith'].includes(c.k)) return no('没有这个选项');
      if (st.ch[other(c.who)] !== 'watch') return no('搭档没有为你守夜');
      if (c.k === 'rest' && flow.restWhy(run, c.who)) return no(flow.restWhy(run, c.who));
      st.two[c.who][c.j] = c.k;
      unbar(run, st, c.who);
      return ok();
    },
  },
  talk: {
    step: 'camp', owner: () => 'any',
    run(run, c, st, fx) { st.talked = true; fx.toast(`篝火夜谈：${nm(run, 'p1')}和${nm(run, 'p2')}聊起了艾瑟拉的星空`); return ok(); },   // 带剧情的局里篝火夜谈由剧情门（src/story，aN.camp）现场播，这个按钮不出现
  },
  campGo: {
    step: 'camp', owner: () => 'any',
    run(run, c, st, fx) {
      const resolve = () => {
        const out = flow.resolveCamp(run, st);
        out.lines.forEach((t) => fx.toast(t));
        flow.pushFront(run, out.picks);
        advance(run);   // 局域网：两人都锻星 / 共修时各进各的车道、同时挑；不挑的人直接回地图
      };
      if (!net(run)) { if (!flow.campReady(st)) return no('两人都要选好（被守夜的一方要选好两件事）'); resolve(); return ok(); }
      const p = c.pid, mineOk = st.ch[other(p)] === 'watch' ? st.two[p].filter(Boolean).length === 2 : !!st.ch[p];
      if (!mineOk) return no(st.ch[other(p)] === 'watch' ? '先选好两件事' : '先选一项');
      barrier(run, st, p, () => { if (flow.campReady(st)) resolve(); else bar(st)[p] = false; });
      return ok();
    },
  },

  /* —— ？事件（四种双人结构） —— */
  evPick: {
    step: 'event', owner: () => 'any',
    run(run, c, st, fx) {
      const ev = eventById(st.ev), o = ev.opts.find((x) => x.k === c.k);
      if (st.phase !== 'choose' || (ev.st !== 'joint' && ev.st !== 'claim')) return no('现在不能选');
      if (!o) return no('没有这个选项');
      if (o.who && !isPid(c.who)) return no('要指定谁来');
      const need = needWhy(run, o);
      if (need) return no(need);
      if (!net(run)) { resolveEv(run, st, { k: c.k, who: o.who ? c.who : null }, fx); return ok(); }
      st.votes = st.votes || { p1: null, p2: null };
      st.votes[c.pid] = voteKey(c.k, o.who ? c.who : null); st.split = false;
      settleEvVotes(run, st, ev, fx);
      return ok();
    },
  },
  evFollow: {
    step: 'event', owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const v = st.votes, o = other(c.pid);
      if (!net(run) || st.phase !== 'choose' || !v || !v[o]) return no('搭档还没选');
      v[c.pid] = v[o]; st.split = false;
      settleEvVotes(run, st, eventById(st.ev), fx);
      return ok();
    },
  },
  evWheel: {
    step: 'event', owner: () => 'host',
    run(run, c, st, fx) {
      const v = st.votes;
      if (st.phase !== 'choose' || !v || !v.p1 || !v.p2 || v.p1 === v.p2) return no('没有分歧');
      const r = resolveVotes(run, { p1: v.p1, p2: v.p2 }, rngOf(run));
      const key = parseKey(r.k), ev = eventById(st.ev), o = ev.opts.find((x) => x.k === key.k);
      fx.toast(`星盘选了${nm(run, r.winner)}的选择（${Math.round(r.winner === 'p1' ? r.w1 : 100 - r.w1)}%）`);
      resolveEv(run, st, { k: key.k, who: o && o.who ? key.who || r.winner : null }, fx);
      return ok();
    },
  },
  evSecret: {
    step: 'event', owner: () => 'any',
    run(run, c, st, fx) {
      const ev = eventById(st.ev);
      if (st.phase !== 'choose' || ev.st !== 'secret') return no('现在不能选');
      if (!ev.opts.some((x) => x.k === c.k)) return no('没有这个选项');
      if (!net(run)) { resolveEv(run, st, { single: true, k: c.k }, fx); return ok(); }
      st.secret = st.secret || { p1: null, p2: null };
      st.secret[c.pid] = c.k;
      if (st.secret.p1 && st.secret.p2) resolveEv(run, st, { p1: st.secret.p1, p2: st.secret.p2 }, fx);
      return ok();
    },
  },
  evEach: {
    step: 'event', owner: (run, c) => c.who,
    run(run, c, st) {
      const ev = eventById(st.ev), o = ev.opts.find((x) => x.k === c.k);
      if (st.phase !== 'choose' || ev.st !== 'each' || !isPid(c.who)) return no('现在不能选');
      if (!o) return no('没有这个选项');
      const need = needWhy(run, o, c.who);
      if (need) return no(need);
      st.each[c.who] = c.k;
      unbar(run, st, c.who);
      return ok();
    },
  },
  evEachGo: {
    step: 'event', owner: () => 'any',
    run(run, c, st, fx) {
      if (st.phase !== 'choose' || eventById(st.ev).st !== 'each') return no('现在不能结算');
      const go = () => resolveEv(run, st, { p1: st.each.p1, p2: st.each.p2 }, fx);
      if (!net(run)) { if (!st.each.p1 || !st.each.p2) return no('两人都要选好'); go(); return ok(); }
      if (!st.each[c.pid]) return no('先选一项');
      barrier(run, st, c.pid, () => { if (st.each.p1 && st.each.p2) { go(); st.bar = null; } });
      return ok();
    },
  },
  offerYes: { step: 'event', owner: () => 'any', run(run, c, st) { st.offer = null; return ok(); } },
  offerNo: { step: 'event', owner: () => 'any', run(run, c, st) { st.offer = null; return ok(); } },
  evNext: {
    step: 'event', owner: () => 'any',
    run(run, c, st) {
      if (st.phase !== 'done') return no('先做选择');
      if (st.offer) return no('先决定收下还是婉拒');
      barrier(run, st, c.pid, () => { if (st.after && st.after.length) flow.pushFront(run, st.after); advance(run); });
      return ok();
    },
  },

  /* —— 地图 —— */
  vote: {
    step: 'map', owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      if (run.dial && !run.map.line) {
        const facing = dialFacingNodes(run.map, run.dial, run.pos);
        if (!facing.includes(c.node)) return no('不在前方跃迁弧内，请先拨转星环');
        const reach = dialReachSet(run);
        if (!reach.includes(c.node)) return no(dialCapReason(run, c.node) || '当前无法进入该星位');
      } else if (!(run.map.kids[run.pos] || []).includes(c.node)) {
        return no('从这里走不到');
      }
      if (!net(run)) { goNode(run, c.node, fx); return ok(); }
      const v = mapVotes(run);
      v[c.pid] = c.node; v.split = false;
      if (v.p1 && v.p2 && onMap(run)) { if (v.p1 === v.p2) { fx.toast('一致 · 出发'); goNode(run, v.p1, fx); } else v.split = true; }
      return ok();
    },
  },
  mapFollow: {
    step: 'map', owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const v = mapVotes(run), o = other(c.pid);
      if (!v[o]) return no('搭档还没投');
      if (!onMap(run)) return no('等搭档也回到地图再一起出发');
      v[c.pid] = v[o];
      fx.toast(`${nm(run, c.pid)}跟${nm(run, o)}走`);
      goNode(run, v[o], fx);
      return ok();
    },
  },
  mapWheel: {
    step: 'map', owner: () => 'host',
    run(run, c, st, fx) {
      const v = mapVotes(run);
      if (!v.p1 || !v.p2 || v.p1 === v.p2 || !onMap(run)) return no('没有分歧');
      const r = resolveVotes(run, { p1: v.p1, p2: v.p2 }, rngOf(run));
      fx.toast(`星盘选了${nm(run, r.winner)}投的节点（${Math.round(r.winner === 'p1' ? r.w1 : 100 - r.w1)}%）`);
      goNode(run, r.k, fx);
      return ok();
    },
  },
  plan: {
    step: 'map', owner: (run, c) => c.who,
    run(run, c) {
      if (!isPid(c.who) || !Array.isArray(c.plan) || c.plan.length > 40) return no('计划不对');
      const known = new Set(['B', ...run.map.nodes]);
      if (!c.plan.every((k) => typeof k === 'string' && known.has(k))) return no('计划里有不存在的节点');
      run.plans = run.plans || { p1: [], p2: [] };
      run.plans[c.who] = c.plan.slice();
      return ok();
    },
  },
  dial: {
    step: 'map', owner: () => 'any',
    run(run, c, st, fx) {
      const r = applyDial(run, c.deltas);
      if (!r.ok) return r;
      fx.toast(`✦ 星环拨转生效（−${r.cost} 校准）`);
      return ok();
    },
  },
  dialSonar: {
    step: 'map', owner: () => 'any',
    run(run, c, st, fx) {
      const r = applySonar(run);
      if (!r.ok) return r;
      fx.toast('◎ 声呐脉冲扫过暗域，节点已全部显露！');
      return ok();
    },
  },

  /* —— 战斗结束（局域网：主机按自己的战斗状态填 res 后执行；单人由 app.js 直接调 flow） —— */
  battleEnd: {
    step: 'battle', owner: () => 'host',
    run(run, c, st, fx) {
      const r = c.res;
      if (!r || typeof r.won !== 'boolean' || !r.hp || !r.down || !r.passed) return no('战果不完整');
      if (r.won) flow.battleWon(run, r, fx); else flow.finishRun(run, false, r);
      return ok();
    },
  },

  /* —— v1.8 星露（任何步骤都能发；局域网只能给自己的瓶位下指令） —— */
  // 拿星露：当前奖励（kind 'item'）里自己这一栏的选项 / 送来的，或待处理的（拿到时瓶位满）。replace = 下标替换 / 省略 = 放进空位 / -1 = 放弃
  itemTake: {
    step: '*', shared: true, owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const p = c.pid;
      if (!isPid(p) || typeof c.id !== 'string' || !core.ITEMS[c.id]) return no('没有这瓶星露');
      if (!okReplace(c.replace)) return no('瓶位不对');
      const P = run.P[p], items = slotsOf(P);
      let src = null;
      if (st && st.t === 'reward' && st.kind === 'item') {
        const col = st.cols[p];
        if (col && !col.locked && (col.opts.some((x) => x.id === c.id && !x.gave) || (col.recv && col.recv.id === c.id))) src = 'reward';
      }
      if (!src && (P.itemOffer || []).includes(c.id)) src = 'offer';
      if (!src) return no('没有待拿的这瓶星露');
      if (c.replace == null && !items.includes(null)) return no('瓶位满了：选一瓶替换，或放弃');
      putItem(run, p, c.id, c.replace == null ? items.indexOf(null) : c.replace, fx, c.drinkTarget);
      if (src === 'reward') {
        const col = st.cols[p];
        if (col.recv && col.recv.id === c.id && c.replace !== -1) run.st.giftTaken[p]++;
        col.pick = c.replace === -1 ? 'skip' : c.id; col.done = true; col.locked = true;
        unbar(run, st, p);
      } else P.itemOffer.splice(P.itemOffer.indexOf(c.id), 1);
      return ok();
    },
  },
  itemDrop: {
    step: '*', shared: true, owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const p = c.pid;
      if (!isPid(p) || !Number.isInteger(c.slot)) return no('瓶位不对');
      if (run.step && run.step.t === 'battle') return no('战斗中的星露在战斗里丢不了：打完这一场再说');
      const items = slotsOf(run.P[p]), id = items[c.slot];
      if (!id) return no('这个瓶位是空的');
      items[c.slot] = null;
      if (!(c.drinkTarget && drinkOutHeal(run, p, id, c.drinkTarget, fx))) {
        fx.toast(`${nm(run, p)}丢掉了星露「${core.ITEMS[id].name}」`);
      }
      return ok();
    },
  },
  // 战斗外用星露：只能用 outOfBattle 的（回光星露）；target = 自己或搭档（投给搭档 +50%）
  itemUseOut: {
    step: '*', shared: true, owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const p = c.pid;
      if (!isPid(p) || !Number.isInteger(c.slot)) return no('瓶位不对');
      if (run.step && run.step.t === 'battle') return no('战斗中请在战斗里用');
      const items = slotsOf(run.P[p]), id = items[c.slot], it = id ? core.ITEMS[id] : null;
      if (!it) return no('这个瓶位是空的');
      if (!it.outOfBattle) return no('这瓶星露只能在战斗里用');
      if (!isPid(c.target)) return no('选自己或搭档');
      const fxv = core.itemFx(id, c.target !== p), T = run.P[c.target];
      items[c.slot] = null;
      if (fxv.heal) { const h = Math.max(0, Math.min(fxv.heal, T.maxHp - T.hp)); T.hp += h; T.hpLog.push(T.hp); fx.toast(`${nm(run, p)}用了「${it.name}」：${nm(run, c.target)}回复 ${h} 生命`); }
      return ok();
    },
  },

  /* —— 局域网：取消准备（屏障里点了"继续"又想改主意） —— */
  unbar: {
    step: '*', shared: true, owner: (run, c) => c.pid,
    run(run, c, st) {
      if (st && st.bar) st.bar[c.pid] = false;
      if (st && st.t === 'shop' && st.left && st.left[c.pid]) st.left[c.pid] = false;   // 先到地图的人"回商店"：回来接着逛（离店才不能买）
      return ok();
    },
  },

  /* —— 重打本局（单人直接执行；局域网要搭档确认） —— */
  rstAsk: {
    step: '*', shared: true, owner: (run, c) => c.pid,
    run(run, c, st, fx) {
      const why = RST_WHY(run);
      if (why) return no(why);
      if (!net(run)) { doRestart(run, fx); return ok(); }
      if (run.rst && run.rst.by === c.pid) return no('已经发起了：等搭档确认');
      if (run.rst) { doRestart(run, fx); return ok(); }   // 两人先后都点了"重打"= 同意
      run.rst = { by: c.pid };
      fx.toast(`${nm(run, c.pid)}想重打本局：等${nm(run, other(c.pid))}确认（${RST_MS / 1000} 秒内不回应就取消）`);
      return ok();
    },
  },
  rstAns: {
    step: '*', shared: true, owner: (run) => (run.rst ? other(run.rst.by) : 'any'),
    run(run, c, st, fx) {
      if (!run.rst) return no('没有待确认的重打请求');
      if (c.pid === run.rst.by) return no('要由搭档来确认');
      if (!c.yes) { const by = run.rst.by; run.rst = null; fx.toast(`${nm(run, other(by))}没有同意重打：继续这一局`); return ok(); }
      const why = RST_WHY(run);
      if (why) { run.rst = null; return no(why); }
      doRestart(run, fx);
      return ok();
    },
  },
  rstCancel: {
    step: '*', shared: true, owner: (run) => (run.rst ? run.rst.by : 'any'),
    run(run, c, st, fx) {
      if (!run.rst) return no('没有待确认的重打请求');
      const by = run.rst.by;
      run.rst = null;
      fx.toast(c.why === 'timeout' ? `${nm(run, other(by))}没有回应：重打本局已取消` : `${nm(run, by)}撤回了重打请求`);
      return ok();
    },
  },

  /* —— 剧情演出（src/story/cmds.js；剧情门按共享步骤现算，看过的记在 run.story） —— */
  ...STORY_CMDS,
};

/** 报价（局域网的买给搭档 / 合购）：同一人对同一件只挂一份。 */
function offer(st, o) {
  st.offers = (st.offers || []).filter((x) => !(x.from === o.from && x.kind === o.kind && x.where === o.where && x.i === o.i));
  st.offerSeq = (st.offerSeq || 0) + 1;
  st.offers.push(Object.assign({ id: st.offerSeq }, o));
}

/* ======================================================================
 * 对外
 * ====================================================================== */
export const RUN_CMDS = Object.freeze(Object.keys(H));
/** 这条指令看的是哪一步：shared / 主机指令看共享步骤 run.step，其余看发令人自己的当前步骤（viewOf）。 */
const stepFor = (run, h, cmd) => (h.shared || !isPid(cmd.pid) ? run.step : viewOf(run, cmd.pid));
const nameOfStep = (st) => (st ? st.t : 'map');

/** 局域网里这条指令该由谁下（'p1' | 'p2' | 'any' | 'host'）；不认识 / 不在对的步骤返回 null。 */
export function cmdOwner(run, cmd) {
  const h = cmd && H[cmd.t];
  if (!h || !run) return null;
  const st = stepFor(run, h, cmd);
  if (h.step !== '*' && h.step !== nameOfStep(st)) return null;
  try { return h.owner(run, cmd, st) || null; } catch (e) { return null; }
}

/**
 * 执行一条局内指令。返回 {ok, reason}（reason 是给玩家看的一句话）。拒绝时 run 不变。
 * 局域网：按发令人自己的当前步骤判断（viewOf：车道里的选牌 / 先到地图），shared 指令按共享步骤。
 * @param {Object} run    局内状态（原地修改）
 * @param {Object} cmd    {t, pid, …}
 * @param {Object} [fx]   {toast(msg, warn), gain(p, kind, name, text, res, item)}：界面反馈（两端各自显示）
 * @param {Object} [o]    {by: 'p1'|'p2'|'host'}：局域网主机校验用（指令来源的座位）；单人不传
 */
export function applyRunCmd(run, cmd, fx, o) {
  fx = fx || NOFX;
  if (!run || !cmd || typeof cmd.t !== 'string') return no('指令格式不对');
  const h = H[cmd.t];
  if (!h) return no('不认识的指令：' + cmd.t);
  if (!isPid(cmd.pid) && cmd.pid !== 'host') return no('指令缺少 pid');
  const st = stepFor(run, h, cmd);
  if (h.step !== '*' && h.step !== nameOfStep(st)) return no('现在不在这一步');
  if (o && o.by) {
    const own = h.owner(run, cmd, st);
    if (own === 'host' && o.by !== 'host') return no('只有主机能发这条');
    if (o.by !== 'host' && cmd.pid !== o.by) return no('不能替搭档下指令');
    if (own !== 'any' && own !== 'host' && o.by !== 'host' && own !== o.by) return no('这是搭档的操作');
  }
  return h.run(run, cmd, st, fx);
}

/**
 * 界面按钮（data-act / data-arg）在局域网里归谁：返回 'p1' | 'p2' | null（null = 谁都能点 / 只是本机界面操作）。
 * app.js 在局域网渲染后据此给搭档的按钮挂 data-off（点了说原因，不发指令）。viewer = 本机座位（选牌器看本机当前看到的那一步）。
 */
export function actOwner(run, screen, act, arg, viewer) {
  const a = String(arg == null ? '' : arg), first = a.split(':')[0];
  const st = run && (isPid(viewer) ? viewOf(run, viewer) : run.step);
  switch (screen + '.' + act) {
    case 'box.boxGive': case 'reward.rpick': case 'reward.rgift': case 'reward.rreroll': case 'camp.camp': case 'camp.two': case 'event.evEach': return isPid(first) ? first : null;
    case 'reward.rskip': case 'reward.ungift': case 'chest.unlock': case 'shop.shopRefresh': case 'shop.op': case 'map.mapWho': return isPid(a) ? a : null;
    case 'shop.buy': case 'shop.want': { const parts = a.split(':'); return isPid(parts[2]) ? parts[2] : null; }
    case 'pick.pkSel': case 'pick.pkPage': case 'pick.pkGo': case 'pick.pkSkip': return st ? st.by || st.pid : null;
    case 'split.splitBuy': case 'split.splitRemove': case 'split.splitLeave': return st && st.shopPid ? st.shopPid : null;
    case 'split.splitCamp': return st && st.shopPid ? other(st.shopPid) : null;
    default: return null;
  }
}

/** 局域网：当前步骤里"谁已经点了继续"（屏障）——给状态胶囊显示"等待搭档"。 */
export function barState(run) {
  const st = run && run.step;
  return st && st.bar ? { p1: !!st.bar.p1, p2: !!st.bar.p2 } : { p1: false, p2: false };
}

/** 局域网：现在有没有需要主机计时裁决的分歧（地图 / 事件 / 剧情选择支）。返回 'map' | 'event' | 'story' | null。 */
export function pendingSplit(run) {
  if (!run || run.mode !== 'net') return null;
  if (storySplit(run)) return 'story';
  if (onMap(run) && run.mv && run.mv.at === run.pos && run.mv.split) return 'map';   // 分歧只在两人都回到地图后计时（坑 #65）
  if (run.step && run.step.t === 'event' && run.step.phase === 'choose' && run.step.split) return 'event';
  return null;
}

/** 局域网：发给 to 的、还没回应的报价。 */
export function offersFor(run, to) {
  const st = run && run.step;
  return st && st.offers ? st.offers.filter((o) => o.to === to) : [];
}


