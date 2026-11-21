// 流派星座总表页生成器：node tools/cst_gallery.mjs（工程根目录，< 1 秒，不开浏览器）。
// 现读游戏源（src/ui/constellations.js 的图形、tokens.css 的流派色与靛釉、src/run/constellation.js 的名字 / 分组），
// 写出单文件 doc/twin-spire/ui/流派星座_v1/index.html（file:// 直接打开，不引用游戏文件；改了源重跑即可）。
// 内容：六个星座 × 三种画法（身份徽章 / 进度 + 预览 / 大图全亮）× 三种尺寸，去饱和对照，拓扑与配色数据。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../src/ui/constellations.js';
import { cstName, ROLE_NAME, FORM_AT, CST_PAIRS } from '../src/run/constellation.js';
import { CARDS } from '../src/core/data/cards.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, '..', 'doc', 'twin-spire', 'ui', '流派星座_v1', 'index.html');
const tokens = fs.readFileSync(path.join(ROOT, 'src/ui/tokens.css'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/constellations.css'), 'utf8');
const tok = (n) => (tokens.match(new RegExp(`${n}\\s*:\\s*([^;]+);`)) || [])[1];
const vars = ['--indigo', '--indigo-2', '--gold-dim', '--gold-bright', '--gold-deep', '--text', '--text-dim', '--text-on-indigo', '--porcelain', '--porcelain-hi', '--c-p1', '--c-p2', '--r-common-2', '--r-uncommon-2', '--r-rare-2']
  .concat(C.cstCodes().map((c) => '--cst-' + c.code));
const root = vars.map((v) => `${v}: ${tok(v)};`).join(' ');
// 只取图形相关的规则（.cst-<代号> 映射 + svg.cst 的画法），不带页面布局
const cstRules = css.split('\n').filter((l) => /^\.cst-(L|G)\d|^svg\.cst|^\.cst[ .]/.test(l)).join('\n');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const rows = C.cstCodes().map(({ code, char }) => {
  const stars = C.cstStars(code), n = stars.length, t = C.cstTopology(code, n);
  const lit = stars.map((_, i) => i < 3);
  const cards = ['core', 'fin', 'sup'].map((r) => `<div><b>${ROLE_NAME[r]}</b> ${stars.map((s, i) => s.role === r ? `<span class="nm">${i + 1}. ${esc(CARDS[s.id] ? CARDS[s.id].name : s.id)}</span>` : '').join('')}</div>`).join('');
  return `<tr><td class="id"><span class="code">${code}</span><b>${esc(cstName(code))}</b><small>${char === 'lutia' ? '露缇亚' : '菲尔'} · ${n} 颗星</small><small class="hex">${esc(tok('--cst-' + code))}</small></td>
<td class="g">${C.cstSVG(code, { size: 24, disc: true })}${C.cstSVG(code, { size: 32, mark: 0, disc: true })}${C.cstSVG(code, { size: 48, disc: true })}</td>
<td class="g dark">${C.cstSVG(code, { size: 30, lit, pv: 3, disc: true })}<span class="cap">3 / ${n} · 金圈 = 选这张会点亮</span></td>
<td class="g dark big">${C.cstSVG(code, { size: 84, lit: stars.map(() => true), formed: true })}</td>
<td class="g dark big gray">${C.cstSVG(code, { size: 84, lit: stars.map(() => true) })}</td>
<td class="info"><div>拓扑：连通块 ${t.comps} · 环 ${t.cycles} · 端点 ${t.leaves} · 最大度 ${t.maxDeg} · 宽高比 ${t.aspect}</div>${cards}</td></tr>`;
}).join('\n');

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>流派星座 v1 · 总表</title>
<style>
:root { ${root} }
html, body { overflow: hidden; } body { margin: 0; padding: 16px 32px; background: #e9e4d8; color: var(--text); font: 15px/1.5 "Noto Sans SC", "Microsoft YaHei", sans-serif; }
h1 { font: 600 26px/1.3 "Noto Serif SC", serif; margin: 0 0 4px; }
p.sub { margin: 0 0 16px; color: var(--text-dim); }
table { border-collapse: separate; border-spacing: 0 6px; width: 100%; }
td { padding: 4px 12px; vertical-align: middle; background: var(--porcelain); }
td:first-child { border-radius: 12px 0 0 12px; } td:last-child { border-radius: 0 12px 12px 0; }
td.id { width: 130px; } td.id b { display: block; font-size: 18px; } td.id small { display: block; color: var(--text-dim); }
.code { font: 600 13px/1 monospace; color: var(--gold-deep); }
td.g { white-space: nowrap; } td.g svg { margin-right: 10px; }
td.dark { background: var(--indigo); color: var(--text-on-indigo); }
td.big { width: 120px; text-align: center; } td.gray svg { filter: grayscale(1); }
.cap { font-size: 13px; opacity: .8; margin-left: 6px; }
td.info { font-size: 13px; color: var(--text-dim); } td.info b { color: var(--text); margin-right: 4px; } .nm { margin-right: 8px; white-space: nowrap; }
th { text-align: left; font-weight: 500; color: var(--text-dim); font-size: 13px; padding: 0 12px; }
.note { margin-top: 12px; color: var(--text-dim); font-size: 13px; }
${cstRules}
</style></head><body>
<h1>流派星座 v1 · 形状与颜色总表</h1>
<p class="sub">由 <code>node tools/cst_gallery.mjs</code> 从游戏源现生成（${new Date().toISOString().slice(0, 10)}）。形状是第一辨识手段（看最右一列去饱和），颜色第二；成型 = 点亮 ${FORM_AT} 颗；最顺配对：${CST_PAIRS.map(([a, b]) => `${a} × ${b}`).join('、')}。</p>
<table><tr><th>流派</th><th>身份 24 / 卡面画法（强调第 1 颗）32 / 48</th><th>选卡徽章（进度 + 预览）</th><th>星座盘大图（已成型）</th><th>去饱和</th><th>拓扑与星位（星号 = 星位）</th></tr>
${rows}
</table>
<p class="note">颜色只画在星点和连线上、永远落在靛釉底上；金色只给"预览会点亮的那颗星"的聚焦环。设计说明：doc/twin-spire/design/流派星座_v1.md。</p>
<script>(function fit(){ document.body.style.zoom = ''; var k = Math.min(1, innerHeight / document.documentElement.scrollHeight, innerWidth / document.documentElement.scrollWidth); document.body.style.zoom = k; addEventListener('resize', function () { requestAnimationFrame(function () { document.body.style.zoom = ''; document.body.style.zoom = Math.min(1, innerHeight / document.documentElement.scrollHeight); }); }, { once: true }); })(); window.__ready = true;</script>
</body></html>`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log('→ ' + OUT + '（' + (html.length / 1024).toFixed(1) + ' KB）');
