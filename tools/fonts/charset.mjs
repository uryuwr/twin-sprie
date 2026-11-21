// 字表收集（UI 视觉系统 v2 · 随包字体子集用）：扫 src 下 .js / .mjs / .json / .css / .html 与根 index.html，
// 去掉块注释和行注释后，收集汉字、全角标点与常用符号；再并上 ASCII 与固定补充表。
// 用法：node tools/fonts/charset.mjs [--write]   （--write 时写 src/ui/fonts/charset.txt，供 build.py 子集化）
// 也被 tools/fonts/check.mjs 引用，两边口径一致。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = /[\\/](node_modules|_test|test|fonts)[\\/]?/;
// 汉字 + CJK 标点 + 全角形式 + 常用符号（引号、破折号、省略号、间隔号、箭头、乘号、勾叉、圆圈）
const RE = /[　-〿一-鿿＀-￯—‘’“”…·–←-↓×÷−✓✕◎≤≥∥]/g;
// 固定补充：运行时拼出来、源码里不一定以字面出现的字（数字中文、常见量词与提示词）
export const EXTRA = '零一二三四五六七八九十百千万第层张次点回合个人份' + '，。、；：？！“”‘’（）《》【】—…·～　％＋－×÷→←↑↓∥✓';
export const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.test(p + path.sep)) walk(p, out); }
    else if (/\.(m?js|json|css|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
export function collect() {
  const files = walk(path.join(ROOT, 'src'), [path.join(ROOT, 'index.html')]);
  const set = new Set();
  for (const f of files) {
    let s = fs.readFileSync(f, 'utf8');
    s = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
    if (!/\.json$/.test(f)) s = s.replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');   // 行注释（不碰 "http://"）
    for (const m of s.match(RE) || []) set.add(m);
  }
  for (const c of EXTRA + ASCII) set.add(c);
  return { files: files.length, chars: [...set].sort().join('') };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = collect();
  const han = [...r.chars].filter((c) => c >= '一' && c <= '鿿').length;
  console.log(`${r.files} 个文件 · ${r.chars.length} 字形（汉字 ${han}）`);
  if (process.argv.includes('--write')) {
    const out = path.join(ROOT, 'src', 'ui', 'fonts', 'charset.txt');
    fs.writeFileSync(out, r.chars, 'utf8');
    console.log('→', path.relative(ROOT, out));
  }
}
