/* 卡面 C v3 入口。部件库沿用样本的 kits；色板、笔、主题、构图在同目录。凛不走这里（她用离线 webp）。 */
import lutia from './kits/lutia.js';
import gunner from './kits/gunner.js';
import nova from './kits/nova.js';
import neutral from './kits/neutral.js';
import duo from './kits/duo.js';
import status from './kits/status.js';
export { createPainter3 } from './compose.js';
export { readTokens } from './draw.js';
export const KITS = { lutia, gunner, nova, neutral, duo, status };
