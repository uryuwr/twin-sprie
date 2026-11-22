/* 流派星座图形单测：node src/ui/test/constellations.test.mjs（工程根目录，< 1 秒，不开浏览器）。
 * 查：①每个流派都有骨架、颜色令牌、分组；分组与 core CORE_PIECES 一致，并对照设计稿 routes.mjs（core / support / finisher）；
 *     ②六个形状两两可区分：拓扑签名（连通块 / 环 / 端点 / 最大度）两两不同，且归一化后的点集 Hausdorff 距离 ≥ 0.2；星数 6–14 都成立（CORE_PIECES 增删件不会撞形）；
 *     ③颜色：对靛釉 ≥ 4.5:1；与 1P / 2P 识别色、品级色 ΔE2000 ≥ 15；六色两两 ≥ 20；
 *     ④布局：星数 = 核心件数、坐标都在方框里、没有重合的星；SVG 无 NaN / undefined、颜色不写字面值；
 *     ⑤卡面徽章位置：不压现有禁区，46 张人物卡图的关键部位都不在徽章下，且已登记成禁区。
 * SELFCHECK=1 时故意造一条失败（UI设计/坑.md #51）。 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { CORE_PIECES } from '../../core/run_api.js';
import * as C from '../constellations.js';
import { FIGURES, keySamples } from '../../battle/cards/art/figures.js';
import { BAKED } from '../../battle/cards/art/figures_baked.js';
import { toCard } from '../../battle/cards/art/fit.js';
import { keepOut, inZone } from '../../battle/cards/art/frame.js';

const HERE = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) pass++; else { fail++; console.log('FAIL ' + m + (d !== undefined ? ' — ' + JSON.stringify(d) : '')); } };
if (process.env.SELFCHECK) ok(false, '自检：故意失败的一条');

const codes = C.cstCodes();
ok(codes.length === 9 && codes.map((c) => c.code).join() === 'L1,L2,L3,G1,G2,G3,R1,R2,R3', '九个流派（露缇亚 L1–L3、菲尔 G1–G3、凛 R1–R3）', codes);
console.log('  星数：' + codes.map(({ code }) => code + ' ' + C.cstStars(code).length).join('，'));

/* ① 骨架 / 令牌 / 分组 */
const tokens = readFileSync(resolve(HERE, '../tokens.css'), 'utf8');
const css = readFileSync(resolve(HERE, '../constellations.css'), 'utf8');
const tok = (name) => { const m = tokens.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`)); return m ? m[1].toLowerCase() : null; };
for (const { code, char } of codes) {
  ok(!!C.CST_SHAPES[code], `${code} 有专属骨架`);
  ok(!!tok('--cst-' + code), `${code} 有颜色令牌 --cst-${code}`);
  ok(css.includes(`.cst-${code} { --cst: var(--cst-${code}); }`), `${code} 有颜色映射类`);
  const list = CORE_PIECES[char][code], stars = C.cstStars(code);
  ok(stars.length === list.length && list.every((id) => stars.some((s) => s.id === id)), `${code} 星 = 核心件（${list.length} 颗）`);
  const R = C.CST_ROLES[code];
  const all = [...R.core, ...R.fin, ...R.sup];
  ok(all.every((id) => list.includes(id)), `${code} 分组里的件都在 CORE_PIECES`, all.filter((id) => !list.includes(id)));
  ok(list.every((id) => all.includes(id)), `${code} CORE_PIECES 的件都写进了分组（漏写会被当成辅星）`, list.filter((id) => !all.includes(id)));
  ok(stars.slice(0, R.core.length).every((s) => s.role === 'core'), `${code} 星位：主星在前`);
  for (const [i, s] of stars.entries()) ok(C.cardCst(s.id).some((x) => x.code === code && x.star === i && x.role === s.role), `${code} cardCst(${s.id}) 回查到第 ${i} 颗`);
}
ok(C.cardCst('strike').length === 0 && C.cardCst('concert').length === 0, '起始牌 / 双人卡不属于任何流派');
ok(C.cardCst({ id: 'meteorSlash', up: true })[0]?.code === 'L1', '升级版同本体');
// 对照设计稿的分组（文档目录在工程外；不在就跳过并提示）
const ROUTES = resolve(HERE, '../../../../doc/twin-spire/design/构筑总览_v1/routes.mjs');
if (existsSync(ROUTES)) {
  const { ROUTES: RT, GRID } = await import(pathToFileURL(ROUTES).href);
  for (const r of RT) {
    const R = C.CST_ROLES[r.code];
    const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    ok(R && same(R.core, r.core) && same(R.fin, r.finisher) && same(R.sup, r.support), `${r.code} 主星 / 终星 / 辅星 = routes.mjs 的 core / finisher / support`, { R, r: { core: r.core, fin: r.finisher, sup: r.support } });
  }
  const best = [];
  for (const [l, row] of Object.entries(GRID)) for (const [g, v] of Object.entries(row)) if (v.fit === '最顺') best.push([l, g]);
  const RUN = await import('../../run/constellation.js');
  ok(best.length === RUN.CST_PAIRS.length && best.every(([l, g]) => RUN.cstPartner(l) === g && RUN.cstPartner(g) === l), '最顺配对 = routes.mjs GRID 的"最顺"', best);
} else console.log('（跳过：没找到 doc 的 routes.mjs）');

/* ② 形状可区分 */
const sig = (code, n) => { const t = C.cstTopology(code, n); return `${t.comps}/${t.cycles}/${t.leaves}/${t.maxDeg}`; };
function norm(code, n) {
  const P = C.cstLayout(code, n).pts, xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), s = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  const cx = (Math.max(...xs) + x0) / 2, cy = (Math.max(...ys) + y0) / 2;
  return P.map((p) => [(p[0] - cx) / s, (p[1] - cy) / s]);
}
// 沿连线采样（剪影 = 线 + 点），比只比星点更接近"看起来像不像"
function trace(code, n) {
  const L = C.cstLayout(code, n), P = norm(code, n), out = [];
  for (const [a, b] of L.edges) for (let k = 0; k <= 8; k++) out.push([P[a][0] + (P[b][0] - P[a][0]) * k / 8, P[a][1] + (P[b][1] - P[a][1]) * k / 8]);
  return out.length ? out : P;
}
const hd = (A, B) => { const d = (X, Y) => Math.max(...X.map((p) => Math.min(...Y.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))))); return Math.max(d(A, B), d(B, A)); };
// 星数下限 = 关键星个数（爆点 G3 要 6 颗：少一道放射就和 L1 的十字同拓扑）；CORE_PIECES 删到低于这个数时这里会报
for (const { code } of codes) ok(C.cstStars(code).length >= C.CST_SHAPES[code].order.length, `${code} 星数 ≥ 关键星 ${C.CST_SHAPES[code].order.length}（剪影完整）`);
for (let n = 6; n <= 14; n++) {
  const sigs = codes.map(({ code }) => sig(code, n));
  ok(new Set(sigs).size === codes.length, `星数 ${n}：九个拓扑签名两两不同`, sigs);
}
const cur = codes.map(({ code }) => ({ code, n: C.cstStars(code).length }));
let minH = 9;
for (let i = 0; i < cur.length; i++) for (let j = i + 1; j < cur.length; j++) {
  const h = hd(trace(cur[i].code, cur[i].n), trace(cur[j].code, cur[j].n));
  minH = Math.min(minH, h);
  ok(h >= 0.2, `${cur[i].code} vs ${cur[j].code}：归一化剪影 Hausdorff ≥ 0.2`, h.toFixed(3));
}
console.log(`  剪影最小 Hausdorff = ${minH.toFixed(3)}；拓扑：${cur.map(({ code, n }) => code + ' ' + sig(code, n) + ' 宽高比 ' + C.cstTopology(code, n).aspect).join('，')}`);
// 加星不改变拓扑（只在边上插点）
for (const { code } of codes) ok(sig(code, C.CST_SHAPES[code].order.length) === sig(code, 14), `${code} 加星前后拓扑不变`);

/* ③ 颜色 */
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function lab(h) {
  const [r, g, b] = hex(h).map(lin);
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
function de00(h1, h2) {   // CIEDE2000（Sharma 2005）
  const [L1, a1, b1] = lab(h1), [L2, a2, b2] = lab(h2), rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2, Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hp = (b, a) => { const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const hp1 = hp(b1, ap1), hp2 = hp(b2, ap2);
  let dh = hp2 - hp1; if (Cp1 * Cp2 === 0) dh = 0; else if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * rad / 2), Lb = (L1 + L2) / 2, Cpb = (Cp1 + Cp2) / 2;
  let hb = hp1 + hp2; if (Cp1 * Cp2 !== 0) { if (Math.abs(hp1 - hp2) > 180) hb += hb < 360 ? 360 : -360; hb /= 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cpb, SH = 1 + 0.015 * Cpb * T;
  const RT = -2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad);
  return Math.sqrt(((L2 - L1) / SL) ** 2 + ((Cp2 - Cp1) / SC) ** 2 + (dH / SH) ** 2 + RT * ((Cp2 - Cp1) / SC) * (dH / SH));
}
ok(Math.abs(de00('#ff0000', '#ff0000')) < 1e-9 && de00('#000000', '#ffffff') > 99, 'ΔE2000 自检（同色 0、黑白 100）');
const indigo = tok('--indigo');
const prot = ['--c-p1', '--c-p2', '--r-common-2', '--r-common-3', '--r-uncommon-1', '--r-uncommon-2', '--r-uncommon-3', '--r-rare-1', '--r-rare-2', '--r-rare-3', '--gold-bright'].map((k) => [k, tok(k)]);
ok(indigo && prot.every(([, v]) => v), '读到靛釉与保护色令牌', prot);
const col = codes.map(({ code }) => [code, tok('--cst-' + code)]);
for (const [code, c] of col) {
  ok(cr(c, indigo) >= 4.5, `${code} ${c} 在靛釉上对比 ≥ 4.5:1`, cr(c, indigo).toFixed(2));
  for (const [k, v] of prot) ok(de00(c, v) >= 15, `${code} 与 ${k} 拉得开（ΔE2000 ≥ 15）`, de00(c, v).toFixed(1));
}
for (let i = 0; i < col.length; i++) for (let j = i + 1; j < col.length; j++) ok(de00(col[i][1], col[j][1]) >= 20, `${col[i][0]} 与 ${col[j][0]} 两两拉得开（ΔE2000 ≥ 20）`, de00(col[i][1], col[j][1]).toFixed(1));
// 冷暖：露缇亚的星座在冷色相（OKLab b < a 的偏蓝 / 绿 / 紫），菲尔的在暖色相（红 / 橙 / 粉）
const hue = (h) => { const [, a, b] = lab(h); const d = Math.atan2(b, a) * 180 / Math.PI; return d < 0 ? d + 360 : d; };
for (const [code, c] of col) {
  const hh = hue(c), warm = hh < 75 || hh > 330;
  ok(code[0] === 'G' ? warm : !warm, `${code} ${code[0] === 'G' ? '暖' : '冷'}色相（Lab h = ${hh.toFixed(0)}°）`);
}

/* ④ 布局 / SVG */
for (const { code } of codes) {
  const n = C.cstStars(code).length, L = C.cstLayout(code, n);
  ok(L.pts.length === n, `${code} 布局 ${n} 颗星`);
  ok(L.pts.every((p) => p.every((v) => Number.isFinite(v) && v >= -0.01 && v <= 1.01)), `${code} 坐标都在方框里`);
  let md = 9; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) md = Math.min(md, Math.hypot(L.pts[i][0] - L.pts[j][0], L.pts[i][1] - L.pts[j][1]));
  ok(md >= 0.12, `${code} 星与星不挤在一起（最近 ${md.toFixed(2)} ≥ 0.12）`);
  for (const o of [{ size: 22, mark: 0, disc: true }, { size: 30, lit: Array.from({ length: n }, (_, i) => i < 2), pv: 3, disc: true }, { size: 104, lit: Array(n).fill(true), formed: true }, { size: 36 }]) {
    const s = C.cstSVG(code, o);
    ok(s.startsWith('<svg') && !/NaN|undefined|Infinity/.test(s), `${code} SVG 无 NaN（${JSON.stringify(o).slice(0, 40)}）`);
    ok(!/#[0-9a-fA-F]{3,6}\b|rgb\(|var\(--cst-/.test(s.replace(/style="--cst-lw:[^"]*"/, '')), `${code} SVG 不写字面色值`);
    ok((s.match(/class="cst-st /g) || []).length === n, `${code} SVG 画出 ${n} 颗星`);
  }
  ok(C.cstSVG(code, { size: 30 }) === C.cstSVG(code, { size: 30 }), `${code} SVG 有缓存、结果确定`);
}

/* ⑤ 卡面徽章位置 */
const F = C.CST_FACE, Z = [F.cx, F.cy, F.d / 2 + 1.5];
const zones = keepOut('attack', true).filter((z) => z.n !== '星座徽');
ok(keepOut('trap', false).some((z) => z.n === '星座徽' && z.c[0] === F.cx && z.c[1] === F.cy), '星座徽已登记为卡面禁区（keepOut）');
for (const z of zones) {
  const bad = [[F.cx, F.cy - F.d / 2], [F.cx, F.cy + F.d / 2], [F.cx - F.d / 2, F.cy], [F.cx + F.d / 2, F.cy], [F.cx, F.cy]].some(([x, y]) => inZone(z, x, y));
  ok(!bad, `徽章不压在${z.n}上`);
}
const hits = [];
for (const [id, f] of Object.entries(FIGURES)) {
  const b = BAKED[id]; if (!b) continue;
  const tc = toCard(f, b.fit);
  for (const k of f.keys || []) for (const sp of keySamples(k)) { const [x, y] = tc(sp); if (Math.hypot(x - Z[0], y - Z[1]) < Z[2]) hits.push(id + ':' + k.n); }
}
ok(hits.length === 0, `人物卡图（${Object.keys(FIGURES).length} 张）的关键部位都不在徽章下`, [...new Set(hits)]);
ok(C.cardBadgeSVG('fullMoon').includes('is-mark') && C.cardBadgeSVG('fullMoon').includes(' me'), '卡面徽章强调这张卡自己那颗星');
ok(C.cardBadgeSVG('strike') === '', '不属于流派的卡没有卡面徽章');

console.log(`流派星座图形单测：${pass} 通过，${fail} 失败`);
if (fail) process.exit(1);
