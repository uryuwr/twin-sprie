/* 终幕 · 织星者核心：局内流程里只属于终幕的部分（设计 doc/twin-spire/design/终幕_v1.md §2、§4、§5.2；落地 doc/twin-spire/dev/终幕_落地_v1.md）。
 * flow.js 只在几个接入点调这里（局部改动，其余幕一步不走、不耗随机数，第一到第三幕逐位不变）：
 *   pickGuard(run, R)          开幕抽守关首领：ACTS[n].pools.guard 里 core 已有的遭遇，用 run.rs.map 抽 1（上一局见过的 ×0.5）；没有这个池的幕返回 null、不耗随机数
 *   guardOf(run)               本局守关首领 id（旧档 / 测试局没抽过 → 池里第一位，不耗随机数）
 *   echoBefore(run, R, col, s) 进第 col 层节点前抽 1 个回响事件，插在节点步骤前（ACTS[n].echo；没有 echo 的幕原样返回）
 *   guardDone(run, R)          守关首领胜利：金币（精英档）+ 星匣（ACTS[n].relicW.guard）+ 卡牌三选一（core REWARD.byAct[n].guard，已升级 ACTS[n].upReward）；不给首领遗物
 *   finalDone(run)             最终首领（经纬）胜利：不发奖励（终幕首领结束即通关），直接 碎片 4 / 4 → 虫洞（剧情门：碎片 = a4.bossPost、虫洞 = a4.end 结局投票）→ 通关结算
 *   isFinalAct(run)            这一幕是单线终幕（ACTS[n].line）
 * 随机只走 run.rs 的分流（map / event / misc / reward / relic），联机两端同序。 */
import * as core from '../core/index.js';
import { actOf } from './acts.js';
import { ECON } from './data/run_data.js';
import { encName } from './core_adapter.js';
import { pickEcho } from './events.js';
import * as flow from './flow.js';

const PIDS = ['p1', 'p2'];

/** 这一幕是单线终幕（acts.js line）。 */
export const isFinalAct = (run) => !!actOf(run && run.act).line;

/** 开幕抽守关首领（同 flow.pickActBoss 的口径：core 里还没有的遭遇跳过；只有一位时不耗随机数）。没有守关池的幕返回 null。 */
export function pickGuard(run, R) {
  const A = actOf(run.act);
  if (!A.pools.guard || !A.pools.guard.length) return null;
  const pool = A.pools.guard.filter((id) => core.ENCOUNTERS[id]);
  if (pool.length <= 1) return pool[0] || A.pools.guard[0];
  const recent = run.bossRecent || [];
  return R.wpick('map', pool.map((id) => [id, recent.includes(id) ? 0.5 : 1]));
}
/** 本局守关首领 id。 */
export function guardOf(run) {
  const A = actOf(run.act);
  return run.guardId || (A.pools.guard && A.pools.guard[0]) || null;
}
/** 守关首领的显示名 / 考点一句话（地图预告）。 */
export const guardName = (run) => { const id = guardOf(run); return id && core.ENCOUNTERS[id] ? core.ENCOUNTERS[id].name : '守关首领'; };
export const guardHint = (run) => { const id = guardOf(run); return (id && core.ENCOUNTERS[id] && core.ENCOUNTERS[id].hint) || ''; };

/** 进第 col 层节点前的回响事件（终幕_v1 §4）：ACTS[n].echo.cols 里的层、本局回响事件还没到 max 个、有满足条件的事件 → 插在节点步骤前。 */
export function echoBefore(run, R, col, steps) {
  const E = actOf(run.act).echo;
  if (!E || !E.cols.includes(col)) return steps;
  const used = (run.evUsed || []).filter((id) => id >= 400 && id < 500).length;
  if (used >= E.max) return steps;
  const ev = pickEcho(run, R, col);
  if (!ev) return steps;
  run.evUsed.push(ev.id);
  return [flow.mkEvent(ev)].concat(steps);
}

/** 守关首领战斗步骤（kind 'guard'：story/gate.js 的守关剧情门认它；battle_bridge 信息条"守关首领"）。 */
export const guardStep = (run) => ({ t: 'battle', kind: 'guard', enc: guardOf(run), tag: '', bonus: 0 });

/** 守关首领胜利（终幕_v1 §2.1 / §5.2）：每人金币按精英档（两人同额，一次掷）+ 星匣（守关品级，先分遗物）+ 两人各卡牌三选一（0 / 50 / 50，已升级 25%）。 */
export function guardDone(run, R) {
  const st = run.step, g = ECON.gold.elite, gold = R.ri('misc', g[0], g[1]);
  PIDS.forEach((p) => { run.P[p].gold += gold; });
  const cardRw = flow.mkReward(`守关首领胜利 · ${encName(st.enc)}`, 'card', gold, { p1: flow.rollFor(run, 'p1', 'guard'), p2: flow.rollFor(run, 'p2', 'guard') });
  if (ECON.skipUp && ECON.skipUp.guard) cardRw.skipUp = true;
  cardRw.reroll = true;
  cardRw.rollKind = 'guard';
  const list = [
    flow.mkRelicBox(run, R, '星匣 · 守关首领', '战斗刚结束、两人都在：先分遗物，再各自选卡', flow.relicW(run, 'guard')),
    cardRw,
  ];
  run.steps = list.concat(run.steps);
  flow.nextStep(run);
}

/** 最终首领胜利：不发奖励，碎片 4 / 4 → 虫洞（结局投票）→ 通关结算（flow.leaveWorm）。 */
export function finalDone(run) {
  run.steps = [{ t: 'frag' }, { t: 'worm' }];
  flow.nextStep(run);
}
