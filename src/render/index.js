/* 统一渲染 v1 · 入口（应用级全局舞台）。接口说明：doc/twin-spire/dev/统一渲染_接入_v1.md §2。
 *
 *   import { ensureGlobalStage, registerScene } from '../render/index.js';
 *   const gs = ensureGlobalStage(document);        // 没有 WebGL2 / ?render=legacy → null（页面保持自己的底色）
 *   gs.setScene('fold');                            // 页面背景场景（通用折隙）；'none' = 不画、零循环
 *   gs.setScene('battle', { act: 2 }, { transition: 'warp', from: { gate } });   // 跃迁起点 = 舞台当前画面快照（不接受图片 url）
 *   gs.setParams({ dim: 0.3 }, { dur: 0.4 });       // 参数过渡（platA / winA / tide / post / dim）
 *   gs.light({ x, y, color, k, r, dur });           // 瞬时点光（设计坐标）
 *   gs.setDecal('ring', { kind: 'ring', x, y, rx, ry, color });   // 世界贴花
 *   gs.addLayer({ id, scenes: ['battle'], update(dt), draw(pass), wantFps(), busy() });   // 世界层（演员就是一个世界层）
 *   getTide().subscribe((T) => …)                   // 星潮相位（手牌高光等 DOM 读它）
 */
export { createGlobalStage, ensureGlobalStage, getGlobalStage, registerScene, sceneDef, unifiedWanted, QUALITY, QUALITY_KEY } from './stage.js';
export { getTide, foldDist, tideRadius, TIDE } from './tide.js';
export { createLights, MAX_LIGHTS } from './lights.js';
export { getPowerSave, setPowerSave, onPowerSave, POWER_SAVE_KEY } from './power.js';
export { actRig, actKey, parseColor } from './palette.js';
export { attachHandSheen } from './hand_sheen.js';
