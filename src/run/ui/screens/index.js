/* 局内与菜单界面注册表（界面名 = 局内步骤类型 step.t，或菜单的 A.menu.screen）。战斗由 app.js 直接交给 battle_bridge。 */
import { MENU_SCREENS } from '../../../menu/screens.js';
import { mapScreen } from './map.js';
import { box, reward, chest, pick, frag, worm, result } from './steps.js';
import { shop, split } from './shop.js';
import { camp, event } from './camp_event.js';
import { codexScreen } from '../../../menu/codex.js';
import { LAN_SCREENS } from '../../../net/lobby_screens.js';   // 局域网建房 / 加入 / 选角（覆盖菜单里的占位，联机岗 2026-11-21）
import { STORY_SCREEN } from '../../../story/screen.js';        // 剧情演出（剧情门挡在步骤前面时，app.screenName() = 'story'；剧情演出岗 2026-11-21）

export const SCREENS = Object.assign({}, MENU_SCREENS, LAN_SCREENS, { map: mapScreen, box, reward, chest, pick, frag, worm, result, shop, split, camp, event, codex: codexScreen, story: STORY_SCREEN });
