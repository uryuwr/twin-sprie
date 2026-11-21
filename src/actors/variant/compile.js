/* 敌人变体 · 编译（技术美术 · 敌人变体 v1，2026-11-21）：外观（LOOKS 一条）+ 区域统计 + 色板 → 着色器参数；种子 → 个体微差。
 * 纯函数，node 可测（变体确定性、同 seed 两端一致都测这里）。帧里不调：模板建好时编一次外观，spawn 时按种子出一份个体参数。
 *
 * 着色器参数（mesh_rig 的 FS，四个区域各一组）：
 *   RA[r] = (cos θ, sin θ, 饱和倍率, 明度倍率)   θ = 色度在 YIQ 的 IQ 平面里转多少（转到目标色板颜色的色相 + 个体微差）
 *   RB[r] = (tintI, tintQ, tint 量, 0)          给近灰区域补色度（灰甲壳要"染绿"时只转色相没用）
 *   P     = [种类, 密度, 角度(弧度), 强度, r, g, b, 发光, 主色权重, 次色权重, 点缀权重, 眼权重, 宽高比, u 偏移, v 偏移, 线宽]
 */
import { REGIONS, rgbToYiq } from './mask.js';
import { PATTERN_KINDS, mulberry32 } from './pattern.js';
import { JITTER, TIERS } from './specs.js';

const DEG = Math.PI / 180;

/** 色板引用 → [r, g, b]（0..1）。'a1.shadow' = 第一幕 pal.shadow（'a1.fogColor' 取幕级字段），'g.deep' = 全局。认不出返回 null。 */
export function resolveColor(ref, palette) {
  if (!ref || !palette) return null;
  const m = /^(a([1-4])|g)\.(\w+)$/.exec(String(ref));
  if (!m) return null;
  let hex = null;
  if (m[1] === 'g') hex = palette.global && palette.global[m[3]];
  else { const A = palette.acts && palette.acts[m[2]]; hex = A && ((A.pal && A.pal[m[3]]) || A[m[3]]); }
  const h = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!h) return null;
  const n = parseInt(h[1], 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

/** 色板里可选的颜色（小样的色块按钮用）：[{ ref, rgb }]。 */
export function paletteSwatches(palette) {
  const out = [];
  if (!palette) return out;
  for (const k of Object.keys(palette.global || {})) out.push({ ref: 'g.' + k, rgb: resolveColor('g.' + k, palette) });
  for (const a of ['1', '2', '3', '4']) {
    const A = palette.acts && palette.acts[a];
    if (!A) continue;
    for (const k of Object.keys(A.pal || {})) out.push({ ref: 'a' + a + '.' + k, rgb: resolveColor('a' + a + '.' + k, palette) });
  }
  return out.filter((s) => s.rgb);
}

/**
 * 外观 → 模板级参数（不含个体微差）。
 * @param {object} look   LOOKS 的一条（或 NO_LOOK）
 * @param {object} ctx    { stats（mask 的区域统计，可缺）, palette, aspect（部件宽 / 高）, spec（SPECS 的一条） }
 * @returns {{ RA: Float32Array, RB: Float32Array, P: Float32Array, shape: {scale, bulk, head, tail}, tempo, hasPat, regionRot: Float32Array }}
 */
export function compileLook(look, ctx) {
  const L = look || {};
  const stats = ctx.stats || null, pal = ctx.palette || null, spec = ctx.spec || {};
  const RA = new Float32Array(16), RB = new Float32Array(16), rot = new Float32Array(4);
  REGIONS.forEach((name, r) => {
    const g = (L.region && L.region[name]) || {};
    const st = stats && stats[name];
    let th = 0, tI = 0, tQ = 0, tA = 0;
    const T = g.to ? resolveColor(g.to, pal) : null;
    if (T) {
      const [ty, ti, tq] = rgbToYiq(T[0], T[1], T[2]);
      const tang = Math.atan2(tq, ti), tn = Math.hypot(ti, tq) || 1;
      if (st && st.chroma >= 0.06) th = tang - st.ang;          // 有色区域：转到目标色相
      const tint = g.tint != null ? g.tint : st && st.chroma < 0.06 ? 0.16 : 0;   // 近灰区域：补一点目标色度
      if (tint > 0) { tI = (ti / tn); tQ = (tq / tn); tA = tint; }
    }
    if (g.rot) th += g.rot * DEG;
    rot[r] = th;
    RA[r * 4] = Math.cos(th); RA[r * 4 + 1] = Math.sin(th); RA[r * 4 + 2] = g.sat != null ? g.sat : 1; RA[r * 4 + 3] = g.val != null ? g.val : 1;
    RB[r * 4] = tI; RB[r * 4 + 1] = tQ; RB[r * 4 + 2] = tA; RB[r * 4 + 3] = 0;
  });
  const P = new Float32Array(16);
  const pt = L.pat;
  let hasPat = false;
  if (pt && PATTERN_KINDS[pt.kind]) {
    hasPat = true;
    const c = resolveColor(pt.color, pal) || [0.2, 0.22, 0.35];
    const on = pt.on || { main: 1 };
    const ang = pt.angle != null ? pt.angle : spec.pat && spec.pat.angle != null ? spec.pat.angle : 0;
    const ctr = (spec.pat && spec.pat.center) || [0.5, 0.5];
    P[0] = PATTERN_KINDS[pt.kind]; P[1] = pt.density || 4; P[2] = ang * DEG; P[3] = pt.strength != null ? pt.strength : 0.6;
    P[4] = c[0]; P[5] = c[1]; P[6] = c[2]; P[7] = pt.glow ? 1 : 0;
    P[8] = on.main || 0; P[9] = on.second || 0; P[10] = on.accent || 0; P[11] = on.eye || 0;
    P[12] = ctx.aspect || 1;
    P[13] = pt.kind === 'rings' ? ctr[0] : 0; P[14] = pt.kind === 'rings' ? ctr[1] : 0;
    P[15] = pt.width != null ? pt.width : 0.3;
  }
  const sh = L.shape || {};
  return {
    RA, RB, P, regionRot: rot, hasPat,
    shape: { scale: sh.scale || 1, bulk: sh.bulk || 0, head: sh.head || 0, tail: sh.tail || 0 },
    tempo: L.tempo || 1,
  };
}

/** 32 位哈希（FNV-1a）把若干字段混成种子。 */
export function hashSeed(...parts) {
  let h = 2166136261;
  for (const p of parts) { const s = String(p); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= 0x9e; h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * 个体微差：同遭遇里同族敌人（n 只，第 slot 只）分层错开——先把 [-1, 1] 均分成 n 档，再按种子打乱档位、加一点抖动，
 * 保证两只同种怪一定不一样（纯随机可能撞在一起）。vseed = 战斗种子 + 敌人 id 的哈希（联机两端相同）。
 * @returns {{ size, bulk, hue（弧度）, val, sat, tempo, deco, offU, offV }}
 */
export function jitterOf(vseed, slot = 0, n = 1, amp = JITTER) {
  const rng = mulberry32(hashSeed('jit', vseed >>> 0, n, slot | 0));
  // 每个通道一套"档位排列"：同一族 n 只共用 vseed（stage 传的是"战斗种子 + 族名"的哈希），按 slot 取不同的档
  const pick = (ch) => {
    const r = mulberry32(hashSeed('perm', vseed >>> 0, ch, n));
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
    const k = order[Math.min(n - 1, Math.max(0, slot | 0))];
    const base = n > 1 ? (2 * k) / (n - 1) - 1 : 0;
    return Math.max(-1, Math.min(1, base * 0.85 + (rng() - 0.5) * (n > 1 ? 0.3 : 1.2)));
  };
  return {
    size: 1 + amp.size * pick('size'),
    bulk: amp.bulk * pick('bulk'),
    hue: amp.hue * DEG * pick('hue'),
    val: 1 + amp.val * pick('val'),
    sat: 1 + amp.sat * pick('sat'),
    tempo: 1 + amp.tempo * pick('tempo'),
    deco: 1 + amp.deco * pick('deco'),
    offU: rng(), offV: rng(),
  };
}

/** 没有个体微差（首领 / 主角 / 小样关掉微差）。 */
export const NO_JITTER = Object.freeze({ size: 1, bulk: 0, hue: 0, val: 1, sat: 1, tempo: 1, deco: 1, offU: 0, offV: 0 });

/**
 * 模板参数 + 个体微差 → 这一只的着色器参数（写进 out，out = { RA, RB, P }，各 Float32Array(16)）。
 * 微差只动主色 / 次色的色相、饱和、明度（点缀和眼睛不动，免得"荧光眼"被抖没）；花纹偏移按个体错开（斑点不重合）。
 */
export function instanceUniforms(base, j, out) {
  out.RA.set(base.RA); out.RB.set(base.RB); out.P.set(base.P);
  for (const r of [0, 1]) {
    const th = base.regionRot[r] + j.hue;
    out.RA[r * 4] = Math.cos(th); out.RA[r * 4 + 1] = Math.sin(th);
    out.RA[r * 4 + 2] *= j.sat; out.RA[r * 4 + 3] *= j.val;
  }
  if (base.hasPat && out.P[0] !== PATTERN_KINDS.rings) { out.P[13] = j.offU; out.P[14] = j.offV; }
  return out;
}

/**
 * 体型 → 每根骨骼的缩放（[sx, sy] × nb，乘到姿势上）+ 整体缩放。spec.shape 把三个旋钮映射到骨骼：
 *   bulk：body sx × (1 + 0.12·b)、sy × (1 − 0.05·b)；head：front 等比 × (1 + 0.18·h)；tail：back（或 spec 指定的骨）沿轴 × (1 + 0.3·t)。
 * @param {object} B  骨骼名 → 下标（模板的 tpl.B）
 * @returns {{ bs: Float32Array(nb * 2), scale }}
 */
export function shapeScales(base, j, spec, B, nb) {
  const bs = new Float32Array(nb * 2).fill(1);
  const sh = base.shape, map = (spec && spec.shape) || {};
  const mul = (name, sx, sy) => { const i = B[name]; if (i === undefined) return; bs[i * 2] *= sx; bs[i * 2 + 1] *= sy; };
  const b = sh.bulk + j.bulk;
  if (map.bulk) mul(map.bulk, 1 + 0.12 * b, 1 - 0.05 * b);
  if (map.head && sh.head) mul(map.head, 1 + 0.18 * sh.head, 1 + 0.18 * sh.head);
  if (map.tail && sh.tail) { const t = map.tail; const k = 1 + 0.3 * sh.tail; mul(t.bone, t.axis === 'x' ? k : 1, t.axis === 'y' ? k : 1); }
  return { bs, scale: sh.scale * j.size };
}

/**
 * 外观强度档（specs.js TIERS）：在档 1 外观上放大成"强化亚种"。纯函数、确定性；tier ≤ 1 原样返回。
 * 体型更大更壮（整体缩放封顶 1.15）、节奏更沉、点缀与眼睛更亮、花纹更显（没有花纹的补一层荧光纹）、
 * 装饰更大更多，再加一圈头顶星蚀环（halo，keepLow：低画质也画；颜色全档统一 TIERS.haloColor / haloDark）。没有花纹的补一层荧光纹（同色）。
 */
export function amplifyLook(look, tier, spec) {
  const T = TIERS[tier];
  if (!T) return look;
  const L = JSON.parse(JSON.stringify(look || {}));
  const sh = L.shape = Object.assign({ scale: 1, bulk: 0, head: 0, tail: 0 }, L.shape || {});
  sh.scale = Math.min(1.15, sh.scale * T.scale);
  sh.bulk = Math.min(1.4, sh.bulk + T.bulk); sh.head = Math.min(1.2, sh.head + T.head); sh.tail = Math.min(1.4, sh.tail + T.tail);
  L.tempo = (L.tempo || 1) * T.tempo;
  const R = L.region = L.region || {};
  const reg = (k) => (R[k] = R[k] || {});
  reg('main').sat = (R.main.sat != null ? R.main.sat : 1) * T.sat;
  for (const k of ['accent', 'eye']) { const g = reg(k); g.val = (g.val != null ? g.val : 1) * T.glow; g.sat = (g.sat != null ? g.sat : 1) * T.sat; }
  const haloCol = T.haloColor || 'a2.skyTop';   // 星蚀环：全部档 2 同一组颜色（不跟亚种色走）
  if (L.pat) { L.pat.strength = Math.min(1, (L.pat.strength != null ? L.pat.strength : 0.6) * T.pat); L.pat.width = (L.pat.width || 0.3) * 1.1; }
  else L.pat = { kind: 'veins', density: 3, width: 0.14, strength: 0.5, color: haloCol, glow: true, on: { second: 1, accent: 1 } };
  L.deco = (L.deco || []).map((d) => Object.assign({}, d, { s: Math.min(0.6, (d.s || 0.22) * T.decoS), n: (d.n || 3) + T.decoN }));
  const cr = (spec && spec.crown) || { at: 'top', dv: -0.12 };
  L.deco.push({ kind: 'halo', at: cr.at, dv: cr.dv, s: T.halo, z: 1, color: haloCol, color2: T.haloDark || 'g.deep', keepLow: true });
  L.tier = tier;
  return L;
}
