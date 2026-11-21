/* cards 模块 · 人物卡图资源表（只在浏览器里由 main.js 动态 import；node 单测不加载本文件——import.meta.glob 只有 Vite 认识）。
 * 开发时 URL 就是工程内路径，构建后是带哈希的产物路径（同 src/battle/stage/cast_assets.js 的做法）。 */
export const CARD_URLS = import.meta.glob('/assets/cards/*.webp', { query: '?url', import: 'default', eager: true });
/** 烘焙图文件名 → URL；表里没有时退回开发路径。 */
export const figureUrl = (file) => CARD_URLS['/assets/cards/' + file] || '/assets/cards/' + file;
