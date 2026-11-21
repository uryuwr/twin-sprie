/* 切入演出（src/render/cutin/）· 入口。方案与接口：doc/twin-spire/art/切入演出方案_v1.md §5。
 * 浏览器里另由 main.js import './render/cutin/assets.js' 拿立绘 URL（import.meta.glob，node 不加载）。 */
export { createCutinView, playComboCutin } from './view.js';
export { createCutin, cutinDuration, KINDS } from './cutin.js';
export { PORTRAITS, portraitKeyOf, bossPortraitOf, BAKE_K } from './portraits.js';
export { getCutinMode, setCutinMode, onCutinMode, decideCutin, CUTIN_MODES, CUTIN_MODE_LABEL, CUTIN_KEY } from './settings.js';
