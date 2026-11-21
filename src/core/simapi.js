/* 【仅模拟】tools/sim 用的规则查询与改状态接口。视图不得 import 本文件（契约 contracts.js §5）。
 * 规则单一来源：模拟机器人估值要用的 incoming / intentTotal / perHitOf / detExtra … 都从这里拿，tools/sim 不留副本。
 * 随机：rngNext(rng) 推进同一个 {s} 对象（模拟里的 r()、整幕选遭遇、伊瑟星座近似都用它，与 core 共用一条流）。 */
export { rngNext, makeRng, shuffled } from './rng.js';
export {
  playersOf, alivePlayers, aliveEnemies, otherOf, partnerOf as partner, defOf, enemyDef, enemyById, moveOf, mainsDead,
  targetsOf, intentHit, incomingRule as incoming, intentTotal, isSingleTarget, perHitOf, detExtra, targetKind,
  simHurt as hurtEnemy, simTouch as touch,
  cardOf, detLayers, redirectPlan, powerSum, relicsOf, validate,
} from './engine.js';
