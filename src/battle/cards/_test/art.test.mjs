/* cards 模块 · 卡图（卡面接入 v1）单测：node src/battle/cards/_test/art.test.mjs（工程根目录，< 1 秒，不开浏览器）。
 * 查：每张人物图都烘焙过且对得上卡表；取景让关键部位全部可见、不落进禁区；图层矩形是有限数；卡窗 / 出框区几何；
 *     程序卡图的图形键都有画法；卡图种类选择（人物 / 双人 / 程序 / 纹章兜底）；卡框分档与品级档位一致。
 * SELFCHECK=1 时故意造一条失败（UI设计/坑.md #51）。 */
import * as core from '../../../core/index.js';
import { existsSync } from 'node:fs';
import { FIGURES, keySamples } from '../art/figures.js';
import { BAKED } from '../art/figures_baked.js';
import { checkFit, checkFitSoft, isSoftKey } from '../art/fit.js';
import { winPoly, popPoly, popClip, SEAM, inPoly, keepOut, inZone, POP_TOP, frameLower, frameUp, frameTop, WIN } from '../art/frame.js';
import { artOf, figBox, winArtHTML, popArtHTML, charOfState, setArtHooks, artFlush } from '../art/index.js';
import { GLYPH, glyphsOf, PAINT } from '../art/glyphs.js';
import { skinOn, setSkinPrefs, skinRev, SKIN_IDS } from '../art/skins.js';
import { GEN_STYLES, setGenStyle, verbsOf, sceneOf } from '../art/gen.js';
import { ELEMENTS } from '../art/elements.js';
import { WEAPON, STRIKE_FX, EMBLEM, HAIR, GARMENT, MARK, PARTICLE, ORNAMENT } from '../art/gen_parts.js';
const WEAPON_OK = (e) => WEAPON[e.weapon] && STRIKE_FX[e.strikeFx] && EMBLEM[e.emblem] && HAIR[e.hair] && GARMENT[e.garment] && MARK[e.mark] && PARTICLE[e.particle] && ORNAMENT[e.ornament];
import { ILLUST, lastBoxes } from '../art/illust.js';

let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) pass++; else { fail++; console.log('FAIL ' + m + (d !== undefined ? ' — ' + JSON.stringify(d) : '')); } };

/* 1. 人物图：烘焙、卡表、取景 */
for (const [id, a] of Object.entries(FIGURES)) {
  const c = core.CARDS[id], b = BAKED[id];
  ok(!!c, `人物图 ${id} 对得上卡表`);
  ok(!!b && b.w > 0 && b.h > 0 && b.kb > 0 && b.fit && b.fit.k > 0, `人物图 ${id} 烘焙过（figures_baked.js）`, b);
  if (!c || !b) continue;
  ok(a.chin > a.eye[1], `${id} 下巴在两眼下面`);
  // 硬关键部位（脸、手、武器）整块可见；招式效果（剑光、枪口火…）允许被侧边裁掉一部分但中心点可见（fit.js checkFitSoft，单张调大取景用）
  ok(checkFitSoft(a, b.fit, c.type, !!c.duo).ok, `${id} 关键部位都可见、都不压在禁区下`, checkFit(a, b.fit, c.type, !!c.duo).filter((r) => !r.ok));
  ok((a.keys || []).some((k) => k.n === '脸') && ((a.keys || []).length >= 3 || (a.note && (a.keys || []).length >= 2)), `${id} 至少标了脸 + 两处关键部位（标记过的图至少脸 + 一处）`);
  const r = figBox(id);
  ok(r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 100, `${id} 图层矩形有限`, r);
  const art = artOf({ id, type: c.type, duo: c.duo }, c.char, 'fig');
  ok(art.kind === 'fig', `${id} 强制星绘卡面时用人物卡图`);
  ok(artOf({ id, type: c.type, duo: c.duo }, c.char).kind === 'c3', `${id} 默认用 C v3 程序卡面（人物卡图降为局外收藏）`);
  ok(popArtHTML({ id }, art).includes(`data-k="${id}"`) && winArtHTML({ id, type: c.type }, art, 2, '').includes('ts-card-figl'), `${id} 卡窗层 + 出框层都有人物`);
}
ok(isSoftKey('剑光') && isSoftKey('枪口火') && !isSoftKey('剑尖') && !isSoftKey('枪口') && !isSoftKey('持剑的手') && !isSoftKey('脸'), '软关键部位只含招式效果，不含人和武器');
for (const id of Object.keys(BAKED)) ok(!!FIGURES[id], `figures_baked.js 的 ${id} 在 figures.js 里有读数`);

/* 2. 卡窗 / 出框区几何 */
for (const T of Object.keys(WIN)) {
  const w = winPoly(T), p = popPoly(T);
  ok(inPoly(w, 84, 80) && !inPoly(w, 84, 130) && !inPoly(w, 2, 60), `${T} 卡窗多边形`);
  ok(inPoly(p, 84, POP_TOP + 10) && !inPoly(p, 84, 80) && !inPoly(p, 2, 0), `${T} 出框区在卡窗上沿以上`);
  // 接缝：卡窗上沿上下各 0.5 像素分别落在两边
  const top = p[Math.floor(p.length / 4)];
  ok(inPoly(p, top[0], top[1] - 0.6) !== inPoly(p, top[0], top[1] + 0.6) || inPoly(w, top[0], top[1] + 0.6), `${T} 出框区与卡窗共用上沿`);
  // 渲染裁切：上沿以下 SEAM 内的窄带也归出框层（盖住窗沿描线），再往下仍归卡窗
  const c = popClip(T), mid = p.slice(0, -2)[Math.floor((p.length - 2) / 2)];
  ok(inPoly(c, mid[0], mid[1] + SEAM - 1) && !inPoly(c, mid[0], mid[1] + SEAM + 2) && inPoly(c, 84, POP_TOP + 10), `${T} 出框渲染裁切盖住上沿描线`);
  ok(keepOut(T, false).some((z) => z.n === '费用章') && keepOut(T, false).some((z) => z.n === '标题条'), `${T} 禁区含费用章与标题条`);
}
ok(keepOut('trap', true).some((z) => z.n === '封印钮') && keepOut('attack', true).some((z) => z.n === '双人徽'), '伏星封印钮 / 双人徽是禁区');

/* 3. 卡框分档（结构按 RARITY 的 order） */
const tiers = Object.values(core.RARITY).map((r) => r.order).sort();
ok(tiers.join() === '0,1,2', 'RARITY 三档 order = 0 / 1 / 2', tiers);
const L = tiers.map((t) => frameLower('attack', t).length);
ok(L[0] < L[1] && L[1] < L[2], '下层卡框随档位递进', L);
ok(frameUp('attack', 2).includes('ts-card-ffi') && !frameUp('attack', 1).includes('ts-card-ffi'), '稀有才有顶钮');
ok(frameTop('trap', false).includes('ts-card-sb') && frameTop('attack', true).includes('ts-card-dp'), '顶层：封印钮 / 双人徽');
for (const s of [frameLower('power', 2), frameUp('trap', 1), frameTop('skill', true)]) ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(s), '卡框 SVG 无字面色值');

/* 4. 程序卡图与卡图种类 */
for (const id of Object.keys(GLYPH)) {
  ok(!!core.CARDS[id], `图形键 ${id} 对得上卡表`);
  for (const g of glyphsOf(id)) ok(typeof PAINT[g] === 'function', `图形 ${g} 有画法`);
}
{
  const lutia = artOf({ id: 'strike' }, 'lutia'), gunner = artOf({ id: 'strike' }, 'gunner'), nova = artOf({ id: 'strike' }, 'nova'), none = artOf({ id: 'strike' }, null), up = artOf({ id: 'strike', upgraded: true }, 'lutia');
  ok(lutia.kind === 'c3' && lutia.key === 'c3:strike@lutia:0' && gunner.key === 'c3:strike@gunner:0' && nova.key === 'c3:strike@nova:0' && none.key === 'c3:strike@lutia:0' && up.key === 'c3:strike@lutia:1', '三人共有的打击按出牌人出 C v3，升级单独成键');
}
// 星绘卡面偏好（art/skins.js）：拥有 + 默认使用 → 人物图；逐张关掉 / force 'prog' → 程序卡面；没设偏好时一律程序
{
  ok(!skinOn('fullMoon'), '没设偏好时不用星绘卡面');
  setSkinPrefs({ own: ['fullMoon', 'notACard'], use: { heartBlast: true }, auto: true });
  ok(artOf({ id: 'fullMoon', type: 'attack' }, 'lutia').kind === 'fig' && artOf({ id: 'heartBlast', type: 'attack' }, 'gunner').kind === 'c3', '拥有才能用：已拥有的默认用星绘，没拥有的不受逐张选择影响');
  ok(artOf({ id: 'fullMoon', type: 'attack' }, 'lutia', 'prog').key === 'c3:fullMoon@:0', "force 'prog' 强制 C v3 程序卡面");
  const r0 = skinRev(); setSkinPrefs({ own: ['fullMoon'], use: { fullMoon: false }, auto: true });
  ok(artOf({ id: 'fullMoon', type: 'attack' }, 'lutia').kind === 'c3' && skinRev() > r0, '逐张关掉后回到 C v3 程序卡面，版本号前进（缓存失效）');
  setSkinPrefs({ own: [], use: {}, auto: true });
  ok(SKIN_IDS.length === Object.keys(BAKED).filter((id) => FIGURES[id]).length && SKIN_IDS.every((id) => core.CARDS[id]), '星绘卡面 = 全部烘焙人物图，都对得上卡表', SKIN_IDS.length);
}
// 生成器：每张非手绘、非双人的卡都有生成画法；在桩上下文里跑一遍（三层、主体重心、禁区），三个风格都能画
{
  const NOOP = new Set(['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'globalCompositeOperation', 'lineJoin', 'lineCap', 'filter']);
  const stub = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : typeof k === 'string' && /^[a-z]/.test(k) && !NOOP.has(k) ? () => {} : t[k]), set: (t, k, v) => ((t[k] = v), true) });
  let seed = 11; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const genIds = Object.keys(core.CARDS).filter((id) => !ILLUST[id] && !core.CARDS[id].duo && core.CARDS[id].char !== 'rin');
  ok(genIds.every((id) => glyphsOf(id).every((g) => g.startsWith('gen:'))), `非手绘、非双人的 ${genIds.length} 张卡都由生成器出图`);
  const scenes = new Set();
  for (const style of Object.keys(GEN_STYLES)) {
    setGenStyle(style);
    for (const id of genIds) {
      const c = core.CARDS[id];
      for (const g of glyphsOf(id)) {
        let u = null, err = null;
        try { u = PAINT[g](stub, R, core.RARITY[c.rarity].order); } catch (e) { err = String((e && e.message) || e); }
        const bx = lastBoxes();
        if (style !== 'element') { ok(!err, `生成 ${g}（${style}）不抛错`, err); continue; }
        scenes.add(sceneOf(c, verbsOf(c)));
        ok(!err && u && u.bg > 0 && u.main >= 2 && u.fg > 0, `生成 ${g} 有背景光效 / 主体 / 前景三层`, err || u);
        let sx = 0, sy = 0, sw = 0; const bad = [];
        const zs = keepOut(c.type, false).filter((z) => z.n !== '说明区');
        for (const b of bx) { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = Math.max(1, (b[2] - b[0]) * (b[3] - b[1])); sx += cx * w; sy += cy * w; sw += w; for (const z of zs) if (inZone(z, cx, cy)) bad.push(z.n); }
        ok(sx / sw > 44 && sx / sw < 128 && sy / sw > 34 && sy / sw < 92 && bad.length === 0, `生成 ${g} 主体在卡窗安全区、不压禁区`, [Math.round(sx / sw), Math.round(sy / sw), bad]);
      }
    }
  }
  setGenStyle('element');
  ok(scenes.size >= 6, '生成器覆盖多种场景', [...scenes]);
  ok(Object.values(ELEMENTS).every((e) => WEAPON_OK(e)), '角色元素表的部件都在词表里');
}
ok(artOf({ id: 'crossDet', duo: true }).key === 'c3:crossDet@:0', '双人卡用 C v3 徽记');
for (const [id, card] of Object.entries(core.CARDS).filter(([, c]) => c.char === 'rin' || c.char === 'any')) {
  for (const upgraded of [false, true]) {
    const view = { id, upgraded };
    const art = artOf(view, 'rin');
    const file = id + (upgraded ? '_up' : '') + '.webp';
    ok(art.kind === 'c3' && art.url.endsWith('/rin_c3/' + file) && existsSync(new URL(art.url)), '凛 C v3 卡窗文件 ' + file);
    ok(winArtHTML(view, art, 0, '').includes('data-style="c3"'), '凛 C v3 图层 ' + file);
    if (card.char === 'rin') ok(artOf(view, 'gunner').url === art.url, '赠予后保留职业卡图 ' + file);
    else ok(artOf(view, 'gunner').key === 'c3:' + id + '@gunner:' + (upgraded ? '1' : '0'), '搭档持有共享牌时使用本角色 C v3 ' + file);
  }
}
// 纹章兜底只留给"卡表里新加、还没配图"的卡：用一个不存在的 id 测兜底路径（全卡池都已有新卡图，见第 5 节）
const noArt = '__noArtCard';
ok(artOf({ id: noArt, type: 'skill' }).kind === 'emblem', '没出图的卡回落纹章', noArt);
ok(winArtHTML({ id: noArt, type: 'skill' }, { kind: 'emblem' }, 0, '<svg></svg>').includes('ts-card-em'), '纹章兜底画在程序背景上');

// 分批烘焙的钩子：建程序卡图时报 demand(键)；artFlush 调到注册的 flush；没注册时都是空操作（node 下纯函数不变）
{
  const got = [], fl = [];
  setArtHooks({ demand: (k) => got.push(k), flush: () => fl.push(1) });
  winArtHTML({ id: 'astroGuard', type: 'skill' }, artOf({ id: 'astroGuard', type: 'skill' }), 0, '');
  winArtHTML({ id: 'fullMoon', type: 'attack' }, artOf({ id: 'fullMoon', type: 'attack' }, null, 'fig'), 0, '');
  artFlush();
  ok(got.length === 1 && got[0] === 'c3:astroGuard@:0' && fl.length === 1, 'C v3 建卡时报 demand、人物卡不报；artFlush 调到 flush', { got, fl });
  setArtHooks(null); artFlush();
  ok(fl.length === 1, '钩子清掉后 artFlush 是空操作');
}

/* 5. 全卡池都有新卡图：星绘强制之外，默认都是 C v3（凛 webp 或运行时徽记）；新卡缺配置时在这里报出卡 id */
const missing = Object.entries(core.CARDS).filter(([id, c]) => artOf({ id, duo: c.duo, type: c.type }, c.char === 'gunner' ? 'gunner' : 'lutia').kind === 'emblem').map(([id]) => id);
ok(missing.length === 0, `所有卡都有新卡图（人物 / 程序 / 双人底图三者之一）；缺图的卡：${missing.join(', ') || '无'}`, missing);
for (const id of Object.keys(ILLUST)) ok(!!core.CARDS[id] && !FIGURES[id] && !core.CARDS[id].duo, `程序插画 ${id} 对得上卡表、不和人物图 / 双人底图重复`);
// 每幅插画在 node 里用桩上下文跑一遍：不抛错；有背景光效 / 主体 / 前景三层；主体剪影的重心在卡窗安全区、主体不压禁区中心
{
  const NOOP = new Set(['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'globalCompositeOperation', 'lineJoin', 'lineCap', 'filter']);
  const stub = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : typeof k === 'string' && /^[a-z]/.test(k) && !NOOP.has(k) ? () => {} : t[k]), set: (t, k, v) => ((t[k] = v), true) });
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const id of Object.keys(ILLUST)) {
    const c = core.CARDS[id]; if (!c) continue;
    let u = null, err = null;
    try { u = PAINT[ILLUST[id]](stub, R, core.RARITY[c.rarity].order); } catch (e) { err = String(e && e.message || e); }
    ok(!err && u && u.bg > 0 && u.main >= 2 && u.fg > 0, `插画 ${id} 有背景光效 / 主体 / 前景三层`, err || u);
    const bx = lastBoxes();
    let sx = 0, sy = 0, sw = 0; const bad = [];
    const zs = keepOut(c.type, !!c.duo).filter((z) => z.n !== '说明区');
    for (const b of bx) { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = Math.max(1, (b[2] - b[0]) * (b[3] - b[1])); sx += cx * w; sy += cy * w; sw += w; for (const z of zs) if (inZone(z, cx, cy)) bad.push(z.n); }
    const gx = sx / sw, gy = sy / sw;
    ok(gx > 44 && gx < 128 && gy > 34 && gy < 92, `插画 ${id} 主体重心在卡窗安全区`, [Math.round(gx), Math.round(gy)]);
    ok(bad.length === 0, `插画 ${id} 主体不压费用章 / 星座徽 / 封印钮 / 标题条`, bad);
  }
}
/* 6. C v3 画家：每张非凛牌的基础版 / 升级版都能画完（桩画布，不光栅化）。凛走离线 webp，不进画家。 */
{
  const { createPainter3, KITS } = await import('../art/c3/index.js');
  const { CARDS_UP } = await import('../../../core/data/cards.js');
  const NOOP = new Set(['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'globalCompositeOperation', 'lineJoin', 'lineCap', 'filter']);
  const ctx = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'canvas' ? { width: 168, height: 140 } : typeof k === 'string' && /^[a-z]/.test(k) && !NOOP.has(k) ? () => {} : t[k]), set: (t, k, v) => ((t[k] = v), true) });
  const doc = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  const tok = (n) => (n === '--indigo' ? '#1d2245' : n === '--indigo-2' ? '#2b3163' : '#f3eee3');
  const painter = createPainter3({ doc, tok, RARITY: core.RARITY, KITS });
  const bad = [];
  for (const [id, c] of Object.entries(core.CARDS)) {
    if (c.char === 'rin') continue;
    const asses = c.char === 'any' ? ['lutia', 'gunner', 'nova'] : [''];
    const ups = c.up ? [false, true] : [false];
    for (const as of asses) for (const up of ups) {
      try { painter.paint(up ? CARDS_UP[id] : c, { as: as || undefined, up, W: 32, H: 28 }); }
      catch (e) { bad.push(id + (as ? '@' + as : '') + (up ? '+' : '') + ' ' + ((e && e.message) || e)); }
    }
  }
  ok(bad.length === 0, 'C v3 画家能画完全部非凛牌', bad.slice(0, 8));
}
ok(charOfState({ players: { p1: { name: core.CHARACTERS.gunner.name } } }, 'p1') === 'gunner' && charOfState(null, 'p1') === null, '按角色名认归属角色');
// 关键部位采样
ok(keySamples({ box: [0, 0, 100, 100] }).length === 5 && keySamples({ pts: [[1, 2]] }).length === 1, '关键部位采样');

if (process.env.SELFCHECK === '1') ok(false, '自检：故意失败');
console.log(`卡图单测：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
