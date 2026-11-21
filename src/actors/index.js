/* 演员系统 v1 · 入口（A 运行时岗）。规格：doc/twin-spire/dev/演员系统_v1.md；契约：contracts.js。
 * 独立 ES 模块包：不 import src/battle 或其他目录；可被 esbuild 打成 IIFE（tools/bundle_actors.mjs → 全局 TSActors）。
 *
 *   const r = createActorRenderer(canvas, { source: urlSource('/assets/actors/') });
 *   await r.preload(['lutia', 'gunner', 'spore']);
 *   const a = r.spawn('lutia', { ref: 'p1' }); a.place({ x: 430, y: 600, s: 1, face: 1, figH: 210 });
 *   await a.playAction('attack', { dx: 400, dy: 6, onHit: () => enemy.playAction('hit') });   // 命中帧兑现
 *   createStage({ actorFactory: createSkeletalActorFactory(r, { heroes: { p1: 'lutia', p2: 'gunner' }, fallback: createGreyActor }) });
 */
export { createActorRenderer, loadActor, getActorRenderer } from './renderer.js';
export { urlSource, globalSource, defaultSource, mapSource } from './loader.js';
export { validateRig, rigFiles, checkTextures, buildTemplate } from './rig.js';
export { reshapeRig, parseReshapeOverride, reshapeOverrides, withReshape } from './reshape.js';
export { resolveAlt, parseAltOverride, altOverrides } from './alt.js';   // 资产版本切换（菲尔 v4 缺省 / ?gunnerSd=v2 回旧 4.4 头身，程序演员岗 2026-11-21）   // 比例重绑定（菲尔 Q 版比例开关，技术美术 2026-11-21）
export { createSkeletalActorFactory, actorIdOf } from './stage_adapter.js';
export { registerMotion, getMotion, motionIds } from './motions/index.js';
export { procSource, procRig, paintActor, isProcActor, PROC_ACTORS } from './proc/index.js';   // 程序演员（代码画的敌人 / 生图到位前的剪影；多幕框架 2026-11-21）
export * as kit from './motions/kit.js';
export * as MeshRig from './mesh_rig.js';
export {
  ACTOR_IDS, ACTION, REQUIRED_ACTIONS, STATE, ANCHOR, REQUIRED_ANCHORS, BEAST_BONES, TEX_TARGET, TEX_LIMIT,
  LOOP, DEFAULT_VIEW_RECT, GLOBALS, ASSET_ROOT, RIG_FILE, RIG_VERSION,
} from './contracts.js';
