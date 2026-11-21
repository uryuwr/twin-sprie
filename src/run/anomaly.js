/* 异变遭遇（亚种分布岗 2026-11-21；设计 doc/twin-spire/design/亚种分布与强化_v1.md §5）。
 *   ① 地图节点「星蚀之夜」（类型 'V'）：开幕生成地图后，按 acts.js 的 anomaly {p, cols, pStrong} 掷一次，命中就从第 cols 列范围内的普通战节点里挑 1 个改成 'V'。
 *      地图上一直看得见（独有图标 n-eclipse + 浮签写清敌人和奖励），走不走由地图投票决定（不想打就绕路）。
 *      进入 = 打一场 pool 'anomaly' 的遭遇（三只星蚀强化亚种）；胜利 = 精英金币 + 星匣（精英品级）+ 两人各一次稀有卡三选一（flow.battleWon kind 'anomaly'）。
 *   ② ？事件「蚀光裂隙」（events.js id 15）：共同决定，迎战 = pool 'anomalyLite'（一只星蚀强化掠食者，独猎），胜利 = 普通金币 + 稀有卡三选一。
 * 随机只走独立的分流 'xeno'（不动 map / enc 流：没有异变节点的幕、旧存档逐位不变）。纯数据 + 纯函数，不碰 DOM。 */
import { rngOf } from './rng.js';
import { actOf } from './acts.js';
import { ascMods } from './ascension.js';
import { colOf } from './map.js';
import * as core from '../core/index.js';

/** 节点类型。 */
export const ANOM_T = 'V';
/** 本幕出现率：进阶·星蚀档（ascMods.subStrong ≥ 1）用 pStrong，否则 p；本幕没有 anomaly 键 = 0。 */
export function anomalyP(run) {
  const A = actOf(run.act).anomaly;
  if (!A) return 0;
  const m = ascMods(run.asc || 0);
  return m && m.subStrong ? (A.pStrong != null ? A.pStrong : A.p) : A.p;
}
/** 生成地图后调用（flow.newRun / nextAct）：至多改 1 个节点。返回改成 'V' 的节点键或 null。 */
export function placeAnomaly(run) {
  const A = actOf(run.act).anomaly;
  if (!A || !run.map) return null;
  const R = rngOf(run), p = anomalyP(run);
  if (!(R.rnd('xeno') < p)) return null;
  const [c0, c1] = A.cols;
  const cands = run.map.nodes.filter((k) => run.map.type[k] === 'F' && colOf(run.map, k) >= c0 && colOf(run.map, k) <= c1);
  if (!cands.length) return null;
  const k = R.pick('xeno', cands);
  run.map.type[k] = ANOM_T;
  return k;
}
/** 遭遇池：'anomaly'（星蚀之夜）/ 'anomalyLite'（蚀光裂隙）。只收第 act 幕的（异变遭遇不写 act = 第一幕）。 */
export const anomalyPool = (pool, act) => Object.values(core.ENCOUNTERS).filter((e) => e.pool === pool && (e.act || 1) === (act || 1)).map((e) => e.id);

/** 浮签 / 预告用的敌人名单（"星蚀·夜纹掠食者、星蚀·苔背掠食者……"）。 */
export const anomalyNames = (encId) => { const e = core.ENCOUNTERS[encId]; return e ? e.list.map(([k]) => (core.ENEMIES[k] ? core.ENEMIES[k].name : k)) : []; };
