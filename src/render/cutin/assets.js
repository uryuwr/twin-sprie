/* 切入演出 · 立绘 URL（只在浏览器里由 main.js import；node 单测不加载本文件——import.meta.glob 只有 Vite 认识）。 */
export const CUTIN_URLS = import.meta.glob('/assets/cutin/*.webp', { query: '?url', import: 'default', eager: true });
/** 立绘键 → URL；表里没有时退回开发路径。 */
export const cutinUrl = (key) => (key ? CUTIN_URLS['/assets/cutin/' + key + '.webp'] || '/assets/cutin/' + key + '.webp' : null);
