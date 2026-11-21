/* 演员资源表（只在浏览器里由 cast.js 动态 import；node 单测不加载本文件——import.meta.glob 只有 Vite 认识）。
 * 开发时值 = 原路径（/assets/actors/<id>/<文件>）；vite build 时把每个 rig.json / PNG 作为资源产出（带哈希、自动带部署基础路径），
 * 所以构建产物不用另外拷贝 assets/actors。新增演员目录无需改这里。 */
export const ACTOR_URLS = import.meta.glob('/assets/actors/*/*.{json,png}', { query: '?url', import: 'default', eager: true });
