// 第一幕翠澜星 · 遭遇（模拟视角）。敌人定义与遭遇表已搬进规则核心 src/core/data/enemies.js（单一来源），这里只做两件事：
//   1. 按模拟原来的键名（"E1 浮游水母×2"……）重建 ENCOUNTERS —— 键名长度参与 run.mjs 的种子，顺序决定遍历与整幕选遭遇，都不能变；
//   2. 记下各遭遇配的模拟牌组（D0 简单池 / D1 困难池与精英 / D2 首领）。
// 新敌人 / 新遭遇进表前必须跑 `node tools/sim/run.mjs --check`（红线 2/3/6），FAIL 不得合入。
import { ENEMIES, ENCOUNTERS as CORE_ENCOUNTERS } from "../../src/core/index.js";

export { ENEMIES };

const SIM_DECK = { easy: "D0", hard: "D1", elite: "D1", boss: "D2" };

export const ENCOUNTERS = {};
for (const enc of Object.values(CORE_ENCOUNTERS)) {
  if (enc.act && enc.act !== 1) continue;
  if (enc.pool && enc.pool.startsWith("anomaly")) continue;   // 异变遭遇（星蚀之夜 / 蚀光裂隙，亚种分布岗 2026-11-21）不进旧模拟的遭遇遍历与整幕路径（compare.sh 基线不动）   // 只收第一幕（第二幕起的遭遇带 act 字段：EA* / HA* / LA* / B2；多幕框架 2026-11-21）——整幕路径按键名首字母抽遭遇，混进来会改第一幕基线
  ENCOUNTERS[`${enc.id} ${enc.name}`] = { id: enc.id, tier: enc.tier, deck: SIM_DECK[enc.pool], list: enc.list };
}
