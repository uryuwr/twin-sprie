// 构建产物资源核对（主 agent 2026-11-21）：node tools/dist_assets_check.mjs [dist 目录，缺省 dist]
// 起因：new URL('…/' + f + '.webp', import.meta.url) 这种字符串拼接 Vite 分析不了，资源不会进构建产物（开发服务器下照常能看到，所以只在打包后发现：选角立绘、头像、剧情立绘全丢）。
// 做法：assets/ 下每个文件在 dist/assets 里找 <原名>-<hash>.<扩展名>；运行时不用的目录 / 文件列在 UNUSED 里豁免。缺了就退出码 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.resolve(ROOT, process.argv[2] || 'dist');
// 运行时不加载：AI 背景图 / 生图地图地表（统一渲染后改程序场景，只留作取色来源 palette_data.js）、占位文件
const UNUSED = [/^assets\/backgrounds\//, /^assets\/maps\//, /\.gitkeep$/];   // maps/act1.webp：生图地表，2026-11-22 战斗视觉岗改为全局舞台程序地表后不再加载

const built = new Set(fs.readdirSync(path.join(dist, 'assets')));
const has = (name, ext) => [...built].some((f) => f.startsWith(name + '-') && f.endsWith('.' + ext) && f.length === name.length + 1 + 8 + 1 + ext.length);
const missing = [];
let n = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const rel = d + '/' + e.name;
    if (e.isDirectory()) { walk(rel); continue; }
    if (UNUSED.some((r) => r.test(rel))) continue;
    n++;
    const ext = path.extname(e.name).slice(1), name = path.basename(e.name, '.' + ext);
    if (!has(name, ext)) missing.push(rel);
  }
};
walk('assets');
if (missing.length) {
  console.log(`FAIL 构建产物缺 ${missing.length} / ${n} 个资源（多半是 new URL 里用了字符串拼接，改成模板字符串或 import.meta.glob）：`);
  for (const m of missing) console.log('  ' + m);
  process.exit(1);
}
console.log(`PASS 构建产物资源齐全：${n} 个（${path.relative(ROOT, dist)}）`);
