/* 敌人变体单测（技术美术 · 敌人变体 v1，2026-11-21）：node src/actors/test/variant.test.mjs（纯 node、假 GL，约 2 秒）
 * ① 个体微差确定性：同一组输入逐位相同；同族不同序号一定错开（分层）；幅度在 JITTER 内
 * ② 同 seed 两端一致：两个独立渲染器（各自假 GL）按同样的 vseed / vslot / vn 生成实例，体型 / 节奏 / 着色参数逐位相同
 * ③ 遮罩覆盖率：生图敌人的离线遮罩 ≥ 80% 不透明像素被某个区域认领；对 body.png 现算一遍和 mask_body.png 一致（防止换图没重跑工具）
 * ④ 外观编译：每条 LOOKS 的色板引用都能解析、花纹 / 装饰种类都认识、装饰挂点在规格里；亚种表的每个亚种都有外观
 * ⑤ 花纹图集确定性；加载源：亚种 rig 带遮罩文件、node 里不加装饰部件（没有画布）
 * SELFCHECK=1：故意让一条失败，确认测试有效。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createActorRenderer } from '../index.js';
import {
  jitterOf, JITTER, LOOKS, SPECS, specOf, compileLook, resolveColor, variantSource, MASK_META, bakePatternTex, PATTERN_KINDS, DECO_KINDS, regionMask, maskCoverage, hashSeed,
  amplifyLook, TIERS, tierOf, NO_LOOK,
} from '../variant/index.js';
import { PALETTE } from '../../render/palette_data.js';
import { SUBSPECIES } from '../../core/data/subspecies.js';
import { fakeGL, fakeCanvas, fakeEnv } from './fakes.mjs';
import { readPng } from '../../../tools/png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
let pass = 0, fail = 0;
const ok = (c, msg, v) => { if (c) pass++; else { fail++; console.log('FAIL ' + msg + (v !== undefined ? '  → ' + JSON.stringify(v) : '')); } };

/* ① 个体微差 */
{
  const a = jitterOf(123456, 0, 3), b = jitterOf(123456, 0, 3);
  ok(JSON.stringify(a) === JSON.stringify(b), '微差：同一组输入逐位相同');
  for (const n of [2, 3]) for (let s = 0; s < 40; s++) {
    const seed = hashSeed('t', s, n);
    const js = Array.from({ length: n }, (_, i) => jitterOf(seed, i, n));
    let minD = 9;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) minD = Math.min(minD, Math.abs(js[i].size - js[j].size));
    ok(minD >= JITTER.size * 0.4, `微差：${n} 只同族的体型至少错开 0.4 × 幅度（种子 ${s}）`, minD);
    for (const j of js) ok(Math.abs(j.size - 1) <= JITTER.size + 1e-9 && Math.abs(j.hue) <= JITTER.hue * Math.PI / 180 + 1e-9 && Math.abs(j.tempo - 1) <= JITTER.tempo + 1e-9, '微差：幅度不超过 JITTER', j);
  }
}

/* ② 两端一致：两个独立的渲染器 */
{
  const disk = {
    kind: 'disk',
    async rig(id) { return JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', id, 'rig.json'), 'utf8')); },
    async image(id, f) { const p = readPng(path.join(ROOT, 'assets/actors', id, f)); return { width: p.w, height: p.h, data: p.data }; },
  };
  const snap = async () => {
    const r = createActorRenderer(fakeCanvas(fakeGL()), { source: variantSource(disk, { palette: PALETTE }), env: fakeEnv() });
    const ids = ['stalker', 'stalker~night', 'crystal~thorn', 'spore~ring'];
    await r.preload(ids);
    const out = [];
    for (const id of ids) for (let i = 0; i < 2; i++) {
      const a = r.spawn(id, { ref: 'e' + i, vseed: hashSeed(20261121, id.split('~')[0]), vslot: i, vn: 2 });
      a.place({ x: 900 + i * 200, y: 600, s: 1, face: -1, figH: 200 });
      const v = a.variant;
      out.push([id, i, v.k, v.t, Array.from(v.U.RA), Array.from(v.U.RB), Array.from(v.U.P)]);
    }
    r.dispose();
    return out;
  };
  const A = await snap(), B = await snap();
  ok(JSON.stringify(A) === JSON.stringify(B), '两端一致：同 vseed / vslot / vn → 体型、节奏、着色参数逐位相同');
  ok(A[0][2] !== A[1][2], '两端一致：同族两只的整体缩放不同', [A[0][2], A[1][2]]);
  ok(A.every((x) => x[2] >= 0.85 && x[2] <= 1.15), '整体缩放夹在 0.85–1.15', A.map((x) => x[2]));
  const night = A.find((x) => x[0] === 'stalker~night');
  ok(night && night[6][0] === PATTERN_KINDS.stripes, '夜纹掠食者带条纹花纹', night && night[6][0]);
}

/* ③ 遮罩覆盖率 + 与离线图一致 */
for (const id of Object.keys(MASK_META)) {
  ok(MASK_META[id].cov >= 0.8, `遮罩 ${id}：覆盖率 ≥ 80%`, MASK_META[id].cov);
  const im = readPng(path.join(ROOT, 'assets/actors', id, 'body.png'));
  const m = regionMask(im.data, im.w, im.h, specOf(id).mask);
  const disk = readPng(path.join(ROOT, 'assets/actors', id, 'mask_body.png'));
  let diff = 0;
  for (let i = 0; i < m.data.length; i++) diff = Math.max(diff, Math.abs(m.data[i] - disk.data[i]));
  ok(disk.w === m.w && disk.h === m.h && diff <= 1, `遮罩 ${id}：mask_body.png 与现算一致（换图后要重跑 node tools/variant_masks.mjs）`, { diff, w: disk.w, mw: m.w });
  ok(Math.abs(maskCoverage(m, im.data, im.w, im.h) - MASK_META[id].cov) < 0.002, `遮罩 ${id}：mask_meta.js 的覆盖率与现算一致`);
}

/* ④ 外观表 */
const sockOk = (base, at) => !!(specOf(base).sock[at]);
for (const [id, L] of Object.entries(LOOKS)) {
  const base = id.split('~')[0];
  const refs = [];
  for (const r of Object.values(L.region || {})) if (r.to) refs.push(r.to);
  if (L.pat) refs.push(L.pat.color);
  for (const d of L.deco || []) { refs.push(d.color); if (d.color2) refs.push(d.color2); }
  for (const ref of refs) ok(!!resolveColor(ref, PALETTE), `外观 ${id}：色板引用 ${ref} 能解析`);
  if (L.pat) ok(PATTERN_KINDS[L.pat.kind] > 0, `外观 ${id}：花纹种类 ${L.pat.kind}`);
  for (const d of L.deco || []) { ok(!!DECO_KINDS[d.kind], `外观 ${id}：装饰种类 ${d.kind}`); ok(sockOk(base, d.at), `外观 ${id}：装饰挂点 ${d.at} 在 ${SPECS[base] ? base : '通用'} 规格里`); }
  const c = compileLook(L, { stats: MASK_META[base] ? MASK_META[base].stats : null, palette: PALETTE, aspect: 1.3, spec: specOf(base) });
  ok([...c.RA, ...c.RB, ...c.P].every(Number.isFinite), `外观 ${id}：编译结果全是有限数`);
  ok(c.tempo >= 0.8 && c.tempo <= 1.2 && c.shape.scale >= 0.85 && c.shape.scale <= 1.15, `外观 ${id}：节奏 0.8–1.2、整体缩放 0.85–1.15`, [c.tempo, c.shape.scale]);
}
for (const s of SUBSPECIES) ok(!!LOOKS[s.base + '~' + s.look], `亚种 ${s.key}：有外观 LOOKS['${s.base}~${s.look}']`);

/* ④b 外观强度档（档 2 = 强化亚种） */
{
  ok(tierOf('stalker') === 0 && tierOf('stalker~night') === 1 && tierOf('stalker~night^2') === 2 && tierOf('stalker^2') === 2, '强度档：演员 id 解析');
  for (const [id, L] of Object.entries(LOOKS).concat([['stalker', NO_LOOK]])) {
    const base = id.split('~')[0], spec = specOf(base);
    const A = amplifyLook(L, 2, spec), B = amplifyLook(L, 2, spec);
    ok(JSON.stringify(A) === JSON.stringify(B), `强度档 ${id}：确定性`);
    ok(A.shape.scale > (L.shape && L.shape.scale || 1) - 1e-9 && A.shape.scale <= 1.15 + 1e-9, `强度档 ${id}：整体更大（≤ 1.15）`, A.shape.scale);
    ok(A.deco.length === (L.deco || []).length + 1 && A.deco[A.deco.length - 1].kind === 'halo' && A.deco[A.deco.length - 1].keepLow, `强度档 ${id}：多一圈头顶光环（低画质也画）`);
    ok(sockOk(base, A.deco[A.deco.length - 1].at), `强度档 ${id}：光环挂点 ${A.deco[A.deco.length - 1].at} 在规格里`);
    ok(!!resolveColor(A.deco[A.deco.length - 1].color, PALETTE), `强度档 ${id}：光环颜色能解析`);
    ok(A.pat && A.pat.strength >= ((L.pat && L.pat.strength) || 0), `强度档 ${id}：花纹更显（没有的补荧光纹）`);
    ok(A.tempo < (L.tempo || 1), `强度档 ${id}：动作更沉`);
    ok(amplifyLook(L, 1, spec) === L, `强度档 ${id}：档 1 原样`);
    const c = compileLook(A, { stats: MASK_META[base] ? MASK_META[base].stats : null, palette: PALETTE, aspect: 1.3, spec });
    ok([...c.RA, ...c.RB, ...c.P].every(Number.isFinite), `强度档 ${id}：编译结果全是有限数`);
  }
  ok(!!TIERS[2], '强度档表有档 2');
}

/* ⑤ 花纹图集 / 加载源 */
{
  const a = bakePatternTex(64), b = bakePatternTex(64);
  ok(a.data.length === 64 * 64 * 4 && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0, '花纹图集：同种子逐字节相同');
  let rune = 0; for (let i = 2; i < a.data.length; i += 4) if (a.data[i] > 128) rune++;
  ok(rune > 50, '花纹图集：符文通道有内容', rune);
  const src = variantSource({ async rig(id) { return JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', id, 'rig.json'), 'utf8')); }, async image() { return { width: 1, height: 1, data: new Uint8Array(4) }; } }, { palette: PALETTE });
  const r = await src.rig('crystal~thorn');
  ok(r.id === 'crystal~thorn' && r.variant && r.variant.files.includes('mask_body.png'), '加载源：亚种 rig 带遮罩文件', r.variant);
  ok(!r.parts.some((p) => p.deco), '加载源：node 里没有画布 → 不加装饰部件（照样有换色 / 体型）');
  const r2 = await src.rig('crystal~thorn^2');
  ok(r2.variant && r2.variant.tier === 2 && r2.id === 'crystal~thorn^2', '加载源：强化亚种 rig 带强度档', r2.variant);
  const v2 = await src.variant('crystal~thorn^2', r2, null);
  ok(v2 && v2.tier === 2 && v2.compiled.shape.scale > 1.02, '加载源：强化亚种的模板级参数更大', v2 && v2.compiled.shape);
  const v = await src.variant('crystal~thorn', r, null);
  ok(v && v.compiled && v.compiled.P[0] === PATTERN_KINDS.cracks, '加载源：模板级参数（晶刺甲兽 = 裂纹花纹）', v && v.compiled.P[0]);
}

if (process.env.SELFCHECK === '1') ok(false, 'SELFCHECK：故意失败一条');
console.log(`${fail ? 'FAIL' : 'PASS'} variant.test：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
