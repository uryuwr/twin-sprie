/* 动作模块登记表（A 运行时岗）。固定 import 三个模块（B 火枪少女 / C 露缇亚 / D 敌人单图档），按 MotionDef.id（= rig.json 的 motion）查。
 * 模块文件导出 default MotionDef（contracts.js §3）；也兼容同名具名导出。测试 / 演示可以用 registerMotion 临时登记别的模块。
 */
import * as gunnerMod from './gunner.js';
import * as lutiaMod from './lutia.js';
import * as beastMod from './beast.js';

const REG = new Map();

function pick(mod, name) {
  const d = (mod && mod.default) || (mod && mod[name]);
  return d && typeof d === 'object' ? d : null;
}

/** 登记一个动作模块（同 id 覆盖）。def 至少要有 id 与 idle；actions 缺省为空表。 */
export function registerMotion(def) {
  if (!def || typeof def.id !== 'string' || !def.id) throw new Error('registerMotion：MotionDef 缺 id');
  if (typeof def.idle !== 'function') throw new Error('registerMotion：' + def.id + ' 缺 idle(P, t, c)');
  REG.set(def.id, def);
  return def;
}

/** 按名字取动作模块；没有时返回 null（调用方决定抛错还是退化）。 */
export function getMotion(id) { return REG.get(id) || null; }

/** 已登记的模块名（调试用）。 */
export function motionIds() { return Array.from(REG.keys()); }

for (const [mod, name] of [[gunnerMod, 'gunner'], [lutiaMod, 'lutia'], [beastMod, 'beast']]) {
  const d = pick(mod, name);
  if (d && typeof d.idle === 'function') REG.set(d.id || name, d);
}
