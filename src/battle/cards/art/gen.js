/* cards 模块 · 程序卡面生成器：卡表效果字段 → 招式场景，卡名关键词 → 画面母题，角色元素（elements.js）→ 部件与色板（gen_parts.js），按品级加细节。技术美术 2026-11-22。
 * 默认卡面 = 程序插画：手绘的程序插画（illust*.js）优先，其余每张卡都由这里生成（含原先的人物卡、基础牌、以后新加的卡）。
 * 一张卡 = 背景光效（角色光 + 暗托）→ 背景母题（月 / 晨光 / 极光 / 银河…）→ 身上元素层（风格 element：发束 / 裙摆 / 外套下摆…）
 *          → 招式主体（场景 × 构图变体：武器 + 出手母题 / 标志物 / 晶簇目标）→ 前景母题（流星 / 荆棘 / 锁链 / 玫瑰 / 准星…）
 *          → 次要效果点缀（印记 / 火 / 弹 / 牌 / 盾…）→ 前景粒子 → 角色边角装饰（同一角色所有牌一致，一眼认出是谁的牌）。
 * 同角色的牌靠三样拉开：效果场景（15 种）、卡名母题（20 余种关键词）、按卡 id 播种的构图变体（每种场景 2–3 个）。
 * 风格三方向（doc/twin-spire/ui/程序卡面_角色元素_v1/ 对比页）：motif 招式特写 / element 角色元素构图（默认）/ crest 纹章徽记。
 * 新卡不用登记：卡表里出现就按效果字段 + 卡名自动出图；新角色在 elements.js 加一项即可。 */
import { CARDS, isDetCard } from '../../../core/data/cards.js';
import { ROW, TAU, Pth, cel, flat, bloom, shade, streak, quad, shape, groundSigil, blade, taperStroke, named, ringBand, resetUse, getUse } from './illust_kit.js';
import { ELEMENTS, elementKey } from './elements.js';
import { WEAPON, STRIKE_FX, EMBLEM, HAIR, GARMENT, MARK, PARTICLE, ORNAMENT, target, gem, RW } from './gen_parts.js';
import { glintAt, star4At } from './illust_lutia.js';
import { flameAt, shell } from './illust_gunner.js';

export const GEN_STYLES = Object.freeze({ motif: '招式特写', element: '角色元素构图', crest: '纹章徽记' });
let STYLE = 'element';
/** 切换生成风格（对比页用；游戏里固定为 element）。 */
export function setGenStyle(s) { if (GEN_STYLES[s]) STYLE = s; return STYLE; }
export const genStyle = () => STYLE;

/* ======================= 卡表效果 → 动词 ======================= */
/** 一张卡的效果动词（只读卡表字段；新字段没认出来时按类型兜底）。 */
export function verbsOf(c) {
  const v = new Set(), t = c.trap || {};
  if (c.dmg || c.fire || c.dmgPlusBlock || t.dmg) v.add('hit');
  if (c.aoe || c.detAoe || c.detAoeBurn || c.burnAll || (c.fire && c.fire.aoe) || c.markAll) v.add('aoe');
  if ((c.hits && (c.hits === 'X' || c.hits > 1)) || c.linkHits || c.plusHitIfMarked || c.xPlus) v.add('multi');
  if (c.mark || c.markHit || c.markAll || c.markIfOwn || c.markIfBurn || c.multiply || c.firstMarkPlus || c.thornsMark || c.oath || t.mark || t.markBoth || t.markTarget) v.add('mark');
  if (isDetCard(c) || c.detBoost || c.allyDetBoost || c.echoAll || c.onBigDet) v.add('det');
  if (c.block || c.blockAny || c.blockAlly || c.blockAllyHi || c.blockBoth || c.linkBlock || t.block || t.blockBoth || (c.energyOver && c.energyOver.block)) v.add('block');
  if (c.taunt || c.onRedirect || c.oath || t.redirect || c.tauntDouble) v.add('taunt');
  if (c.thorns || c.turnThorns || c.thornsMark) v.add('thorn');
  if (c.burn || c.burnHit || c.burnAll || c.burnMarked || c.consumeBurn || c.spreadBurn || c.detBurn || c.detAoeBurn || c.ember || c.burnNoDecay || c.hitBurnMarked || t.burn || (c.fire && c.fire.burn)) v.add('burn');
  if (c.load || c.linkLoad || c.turnLoad || c.refill || c.shellBonus || t.load || c.fire) v.add('load');
  if (c.draw || c.drawAlly || c.purgeDraw || c.drawTarget || c.bothDetDraw || t.draw || c.onEcho) v.add('draw');
  if (c.energy || c.energyAlly || c.nextEnergyBoth || c.partnerDetBonus || t.energy) v.add('energy');
  if (c.str) v.add('rise');
  if (c.vuln || c.weak) v.add('debuff');
  if (c.cleanse || c.cleanseBoth || c.purge) v.add('purify');
  return v;
}
/** 主场景：类型定大方向，动词定具体构图。 */
export function sceneOf(c, v) {
  if (c.type === 'power') return 'sigil';
  if (c.type === 'trap') return 'trap';
  if (c.type === 'attack' || v.has('hit')) {
    if (v.has('aoe')) return 'sweep';
    if (v.has('det') && !v.has('multi')) return 'detonate';
    if (v.has('multi')) return 'barrage';
    return 'strike';
  }
  if (v.has('block') || v.has('taunt')) return 'guard';
  if (v.has('burn')) return 'blaze';
  if (v.has('load')) return 'reload';
  if (v.has('mark') || v.has('det')) return 'mark';
  if (v.has('draw')) return 'draw';
  if (v.has('energy')) return 'energy';
  if (v.has('purify')) return 'purify';
  if (v.has('debuff')) return 'debuff';
  return 'charm';
}

/* ======================= 卡名 → 画面母题 ======================= */
/** 关键词表（按优先级；一张卡最多取两个）。通用的中文意象词，新角色的卡同样适用。 */
export const FLAVORS = Object.freeze([
  ['fall', /落|坠|陨|流星/], ['aurora', /极光/], ['moon', /月/], ['dawn', /晨|晓|曦|阳|日/], ['galaxy', /银河|星河|星图|星潮|星海/],
  ['rose', /玫瑰|蔷薇/], ['flare', /信号|曳光|照明/], ['belt', /弹链|弹巢|全弹|弹幕/], ['twin', /双枪|交叉|交错/], ['heart', /心|炉/],
  ['thorn', /棘|荆/], ['chain', /链|缆|锁/], ['ring', /环|回旋|旋/], ['pierce', /刺|穿|贯|突|追/], ['crack', /裂|破|碎/],
  ['scope', /瞄|准|标定|定位|预判|牵制/], ['crown', /冠|万星|誓/], ['echo', /呼应|回响|回声|共鸣/], ['rain', /雨|满天|乱舞|散射|无垠|连点/],
  ['blast', /爆|焚/], ['wind', /风|速|疾|跃迁/], ['fire', /焰|火|薪|烬|热|灼|燎|燃/], ['brand', /烙印|印/],
]);
export function flavorsOf(c) {
  const out = [], n = (c && c.name) || '';
  for (const [k, re] of FLAVORS) { if (re.test(n)) out.push(k); if (out.length >= 2) break; }
  return out;
}
/** 会替换"出手母题"的母题（攻击类场景里用它们代替武器默认的剑光 / 枪弹）。 */
const FX_FLAVOR = new Set(['fall', 'pierce', 'ring', 'flare', 'rain', 'blast']);
const BACK_FLAVOR = new Set(['moon', 'dawn', 'aurora', 'galaxy', 'wind']);

/** 画面母题画法（S = 上下文，T / C = 主体位置，from = 出手点）。 */
const FL = {
  /* —— 背景 —— */
  moon(x) { bloom(x, 118, 34, 34, ROW.moon, 0.35); cel(x, shape(118, 34, 18, 0, named('moon')), ROW.moon, { layer: 'bg', d: 1.4, h: 0.7, a: 0.9 }); },
  dawn(x) {
    bloom(x, 88, 112, 80, ROW.gold, 0.4, 0.8, 0.55);
    cel(x, shape(88, 118, 70, -Math.PI / 2, (p) => { for (let i = 0; i < 9; i++) blade(p, (i - 4) * 0.2, 0.3, i % 2 ? 0.86 : 1.2, 0.025, 0.3); }), ROW.gold, { layer: 'bg', a: 0.5, d: 0.3, h: 0.3, lw: 0.3 });
  },
  aurora(x, S) {
    for (const [row, y0, a] of [[ROW.moon, 28, 0.7], [S.rw('main'), 38, 0.55]]) {
      const top = [], bot = [];
      for (let i = 0; i <= 10; i++) { const u = i / 10, xx = 14 + u * 140, yy = y0 + Math.sin(u * 5 + y0) * 6; top.push([xx, yy]); bot.push([xx, yy + 7 + Math.sin(u * 7) * 2]); }
      const p = new Pth(); p.moveTo(top[0][0], top[0][1]); for (let i = 1; i < top.length; i++) { const q = top[i - 1], c = top[i]; p.quadraticCurveTo(q[0], q[1], (q[0] + c[0]) / 2, (q[1] + c[1]) / 2); }
      p.lineTo(bot[10][0], bot[10][1]); for (let i = 9; i >= 0; i--) { const q = bot[i + 1], c = bot[i]; p.quadraticCurveTo(q[0], q[1], (q[0] + c[0]) / 2, (q[1] + c[1]) / 2); } p.closePath();
      cel(x, p, row, { layer: 'bg', a, d: 0.8, h: 0.5, lw: 0.4 });
    }
  },
  galaxy(x, S) {
    for (let arm = 0; arm < 2; arm++) {
      const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, a = arm * Math.PI + t * 3.2, r = 6 + t * 56; pts.push([88 + Math.cos(a) * r, 56 + Math.sin(a) * r * 0.45]); }
      streak(x, pts, ROW.moon, 1.3, 0.55);
    }
    PARTICLE.dust(x, S, 14, [30, 26, 116, 64]);
  },
  wind(x, S) { cel(x, shape(88, 60, 58, 0.1, named('speedFan')), S.rw('main'), { layer: 'bg', a: 0.45, d: 0.3, h: 0.3, lw: 0.3 }); },
  /* —— 出手（攻击类场景里替代默认出手母题）—— */
  fall(x, S, T) {
    const n = 2 + Math.min(2, S.tier);
    for (let i = n - 1; i >= 0; i--) {
      const hx = T[0] - 10 + i * 14, hy = T[1] - 4 - i * 8, L = 38 - i * 6, tx = hx - L * 0.6, ty = hy - L * 0.8;
      cel(x, shape(0, 0, 1, 0, (p) => taperStroke(p, hx, hy, (hx + tx) / 2 + 2, (hy + ty) / 2 - 2, tx, ty, 5 - i)), S.rw('main'), { d: 0.7, h: 0.4, a: 1 - i * 0.2 });
      cel(x, shape(hx, hy, 9 - i * 1.5, Math.atan2(hy - ty, hx - tx), named('tear')), S.rw('accent'), { d: 0.4, h: 0.3, a: 1 - i * 0.2 });
    }
    cel(x, shape(T[0], T[1] + 6, 14, -Math.PI / 2, named('burstDir')), S.rw('main'), { d: 0.6, h: 0.4 });
  },
  pierce(x, S, T, from) {
    const f = from || [40, T[1] + 6], ang = Math.atan2(T[1] - f[1], T[0] - f[0]), L = Math.hypot(T[0] - f[0], T[1] - f[1]) + 12;
    cel(x, shape(f[0], f[1], L, ang, (p) => blade(p, 0, 0, 1, 0.07, 0.15)), S.rw('main'), { d: 0.6, h: 0.4, core: shape(f[0], f[1], L, ang, (p) => blade(p, 0, 0.1, 0.96, 0.02, 0.1)) });
    for (let i = 0; i < 4; i++) streak(x, [[f[0] + 6, f[1] + (i - 1.5) * 7], [T[0] - 18, T[1] + (i - 1.5) * 4]], S.rw('glow'), 0.5, 0.5);
    cel(x, shape(T[0], T[1], 13, ang + Math.PI, named('burstDir')), S.rw('main'), { d: 0.5, h: 0.4 });
  },
  ring(x, S, T) {
    bloom(x, T[0], T[1], 30, S.rw('glow'), 0.35);
    cel(x, shape(T[0], T[1], 26, S.R() * TAU, named('brushRing')), S.rw('main'), { d: 0.8, h: 0.5 });
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; MARK[S.el.mark](x, S, T[0] + Math.cos(a) * 26, T[1] + Math.sin(a) * 22, 4.5); }
  },
  flare(x) {
    streak(x, quad([60, 104], [64, 60], [96, 30], 14), ROW.fire, 1.2, 0.85);
    shell(x, 96, 30, -0.9, 6, 0, 1);
    bloom(x, 102, 28, 22, ROW.fire, 0.45);
    cel(x, shape(104, 28, 14, 0.2, named('burst8')), ROW.fire, { d: 0.6, h: 0.4, core: shape(104, 28, 6, 0.2, named('burst8')) });
  },
  rain(x, S, T) {
    const R = S.R;
    for (let i = 0; i < 7 + S.tier * 3; i++) { const px = T[0] - 34 + R() * 60, py = T[1] - 30 + R() * 50; MARK[S.el.mark](x, S, px, py, 3 + R() * 3); }
  },
  blast(x, S, T) {
    bloom(x, T[0], T[1], 36, ROW.fire, 0.5);
    cel(x, shape(T[0], T[1], 24 + S.tier * 3, S.R() * 2, named('blast')), S.el.key === 'gunner' ? ROW.fire : S.rw('main'), { d: 1.4, h: 0.7, core: shape(T[0] - 3, T[1] - 3, 10, 0, named('blast')) });
  },
  /* —— 前景 —— */
  thorn(x, S, C) {
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + 0.2, r = 30; cel(x, shape(C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r * 0.85, 1, 0, (p) => blade(p, a, 0, 12 + (i % 2) * 6, 2.4, 0.4, 0.5)), S.rw('metal'), { d: 0.4, h: 0.3, lw: 0.4 }); }
  },
  chain(x, S, C) {
    const a = [C[0] - 44, C[1] + 26], b = [C[0] + 40, C[1] - 24];
    for (let i = 0; i <= 7; i++) { const t = i / 7, px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * -8; cel(x, shape(px, py, 5, Math.atan2(b[1] - a[1], b[0] - a[0]) + (i % 2 ? Math.PI / 2 : 0), (p) => ringBand(p, 1, 0.22, 0, 0.55)), S.rw('metal'), { d: 0.3, h: 0.3, lw: 0.35 }); }
  },
  crack(x, S, T) {
    cel(x, shape(T[0], T[1], 16, S.R() * 2, named('crack')), S.rw('main'), { d: 0.3, h: 0.3, t: [0.6, 0.8, 0.95] });
    for (let i = 0; i < 5; i++) { const a = -2.4 + i * 0.9, r = 20 + S.R() * 8; cel(x, shape(T[0] + Math.cos(a) * r, T[1] + Math.sin(a) * r, 4, a, named('shard' + (i % 3))), ROW.vuln, { d: 0.3, h: 0.2, lw: 0.3, t: [0.12, 0.24, 0.42] }); }
  },
  rose(x, S, C) {
    [[C[0] + 26, C[1] - 22, 9], [C[0] - 30, C[1] + 18, 7], [C[0] + 34, C[1] + 22, 6]].slice(0, 1 + S.tier).forEach(([px, py, r]) => cel(x, shape(px, py, r, S.R() * 2, named('rose')), ROW.rose, { d: 0.5, h: 0.4 }));
  },
  belt(x, S, C) {
    const pts = quad([C[0] - 48, C[1] + 30], [C[0] - 6, C[1] + 46], [C[0] + 46, C[1] + 22], 8);
    pts.forEach(([px, py], i) => { if (i < pts.length - 1) shell(x, px, py, -1.4, 5, 0, 0.95); });
  },
  twin(x, S, C) {
    if (S.el.weapon === 'none') return;
    WEAPON[S.el.weapon](x, S, C[0] - 6, C[1] + 26, S.el.weapon === 'revolver' ? 32 : 40, -0.12, 0.85);
  },
  heart(x, S, C) { cel(x, shape(C[0], C[1] - 2, 12 + S.tier * 2, 0, named('heart')), S.el.key === 'gunner' ? ROW.fire : S.rw('main'), { d: 0.8, h: 0.5, core: shape(C[0], C[1], 6, 0, named('heart')) }); },
  scope(x, S, T) { cel(x, shape(T[0], T[1], 20, 0.3, named('scope')), S.rw('metal'), { d: 0.5, h: 0.4 }); },
  crown(x, S, C) { for (let i = 0; i < 5; i++) { const a = Math.PI + 0.35 + i * 0.6; star4At(x, C[0] + Math.cos(a) * 34, C[1] - 6 + Math.sin(a) * 22, i === 2 ? 7 : 5, S.rw('metal')); } },
  echo(x, S, C) { [20, 30, 40].forEach((r, i) => cel(x, shape(C[0], C[1], r, 0, (p) => { p.arc(0, 0, 1, -0.7, 0.7); p.arc(0, 0, 1 - 0.08, 0.7, -0.7, true); p.closePath(); }), S.rw('glow'), { d: 0.3, h: 0.3, lw: 0.3, a: 0.9 - i * 0.25 })); },
  fire(x, S, C) { const R = S.R, n = 1 + Math.min(2, S.tier); for (let i = 0; i < n; i++) { const a = -2.6 + i * 1.7 + R() * 0.8, r = 22 + R() * 10; flameAt(x, Math.max(48, Math.min(146, C[0] + Math.cos(a) * r * 1.2)), Math.max(30, Math.min(94, C[1] + Math.sin(a) * r)), 9 + R() * 5, { k: i % 2 ? 'flame1' : 'flame0', rot: (R() - 0.5) * 0.4 }); } },
  brand(x, S, T) { cel(x, shape(T[0], T[1], 14, 0, (p) => ringBand(p, 1, 0.12, 4, 1, 0.25)), S.rw('main'), { d: 0.4, h: 0.3 }); MARK[S.el.mark](x, S, T[0], T[1], 8); },
};

/* ======================= 场景（每种 2–3 个构图变体，按卡 id 播种挑）======================= */
const FOCUS = [88, 60];
/** 武器朝某点出手：o.k 大小、o.base 根部、o.ang 朝向；返回 [尖端 / 枪口]，S.base = 根部（剑光从根部一带扫向目标）。 */
function wield(x, S, to, o) {
  o = o || {};
  const W = S.el.weapon, R = S.R;
  if (W === 'none') { S.base = [to[0] - 60, to[1] + 20]; return [to[0] - 52, to[1] + 18]; }
  const base = o.base || (W === 'sword' ? [66 + R() * 6, 72 + R() * 5] : W === 'revolver' ? [54 + R() * 6, 66 + R() * 6] : [54 + R() * 4, 72 + R() * 4]);
  const ang = o.ang != null ? o.ang : Math.atan2(to[1] - base[1], to[0] - base[0]) + (W === 'sword' ? -0.35 : 0);
  const len = W === 'sword' ? 50 : W === 'revolver' ? 40 : 32;
  S.base = base;
  return WEAPON[W](x, S, base[0], base[1], len * (o.k || 1), ang);
}
function fx(x, S, from, to, k) {
  const f = S.fl.find((q) => FX_FLAVOR.has(q));
  if (f && !S.fxUsed) { S.fxUsed = true; FL[f](x, S, to, from); return; }
  (STRIKE_FX[S.el.strikeFx] || STRIKE_FX.burst)(x, S, from, to, k);
}
const pick = (S, n) => Math.floor(S.R2 * n) % n;
const SCENE = {
  strike(x, S) {
    const R = S.R, v = pick(S, 3);
    if (v === 1) {   // 平刺：武器水平朝右，目标在正右方
      const T = [128, 60 + R() * 6]; target(x, S, T[0], T[1], 15 + S.tier * 2);
      fx(x, S, wield(x, S, T, { base: [54, 64], ang: -0.05 }), T, 1 + S.tier * 0.25); return T;
    }
    if (v === 2 && S.el.weapon === 'revolver') {   // 特写：放大的手铳斜向上开火，目标在远处
      const T = [134, 40]; target(x, S, T[0], T[1], 12 + S.tier * 2);
      fx(x, S, wield(x, S, T, { base: [64, 78], ang: -0.42, k: 1.25 }), T, 1.2 + S.tier * 0.25); return T;
    }
    if (v === 2) {   // 下劈：武器从左上往右下
      const T = [116, 76]; target(x, S, T[0], T[1], 15 + S.tier * 2);
      fx(x, S, wield(x, S, T, { base: [60, 46], ang: 0.5 }), T, 1 + S.tier * 0.25); return T;
    }
    const T = [120 + R() * 10, 48 + R() * 14];
    target(x, S, T[0], T[1], 15 + S.tier * 2);
    fx(x, S, wield(x, S, T), T, 1 + S.tier * 0.25);
    return T;
  },
  barrage(x, S) {
    const R = S.R, T = [122 + R() * 8, 52 + R() * 10], n = 3 + Math.min(1, S.tier), v = pick(S, 2);
    target(x, S, T[0], T[1], 15 + S.tier * 2);
    const tip = wield(x, S, T, v ? (S.el.weapon === 'revolver' ? { base: [64, 76], ang: -0.3, k: 1.15 } : { base: [56, 50], ang: 0.15 }) : {});
    for (let i = n - 1; i >= 0; i--) { const off = (i - (n - 1) / 2) * 11; fx(x, S, [tip[0], tip[1] + off * 0.3], [T[0] - i * 3, T[1] + off], i === 0 ? 1 : 0.55); }
    return T;
  },
  sweep(x, S) {
    const R = S.R, v = pick(S, 2);
    const TS = v ? [[104, 66], [126, 50 + R() * 6], [146, 72]] : [[110, 40 + R() * 6], [134, 58 + R() * 6], [114, 84 + R() * 4]];
    TS.forEach(([tx, ty], i) => target(x, S, tx, ty, 11 - i));
    const tip = wield(x, S, TS[1]);
    const f = S.fl.find((q) => FX_FLAVOR.has(q));
    if (f) { S.fxUsed = true; TS.forEach((t) => FL[f](x, S, t, tip)); }
    else if (S.el.strikeFx === 'slash') {
      bloom(x, 112, 62, 54, S.rw('glow'), 0.3);
      cel(x, shape(96, 62, 50, v ? 0.2 : -0.15, named('slashFan')), S.rw('main'), { d: 1.2, h: 0.6, core: shape(98, 60, 40, v ? 0.2 : -0.15, named('crescent')) });
      TS.forEach(([tx, ty]) => glintAt(x, tx, ty, 5, S.rw('main')));
    } else TS.forEach((t, i) => fx(x, S, tip, t, i === 1 ? 1 : 0.6));
    return TS[1];
  },
  detonate(x, S) {
    const R = S.R, T = [108 + R() * 8, 56 + R() * 8];
    target(x, S, T[0], T[1], 17);
    bloom(x, T[0], T[1], 40, S.rw('glow'), 0.45);
    cel(x, shape(T[0], T[1], 30 + S.tier * 4, 0.2 + R(), named(pick(S, 2) ? 'burst8' : 'burstDir')), S.rw('main'), { d: 1, h: 0.6, a: 0.95, core: shape(T[0], T[1], 14, 0.2, named('burst8')) });
    for (let i = 0; i < 3 + S.tier; i++) { const a = -0.5 + i * 1.3, r = 26 + R() * 6; MARK[S.el.mark](x, S, T[0] + Math.cos(a) * r, T[1] + Math.sin(a) * r * 0.8, 6); }
    wield(x, S, T, { k: 0.75 });
    return T;
  },
  guard(x, S) {
    const v = pick(S, 3), C = [88 + (S.R() - 0.5) * 6, 58];
    bloom(x, C[0], C[1], 46, ROW.block, 0.26);
    if (v === 1) {   // 穹顶护罩 + 标志物
      cel(x, shape(C[0], C[1] + 8, 46, 0, (p) => { p.arc(0, 0, 1, Math.PI, 0); p.arc(0, 0, 0.9, 0, Math.PI, true); p.closePath(); }), ROW.block, { d: 1, h: 0.6, a: 0.85 });
      EMBLEM[S.el.emblem](x, S, C[0], C[1] + 4, 20 + S.tier * 2);
    } else if (v === 2) {   // 三块护壁 + 小标志物
      for (const [dx, h] of [[-26, 50], [26, 50], [0, 62]]) cel(x, shape(C[0] + dx, C[1] + 34, 1, 0, (p) => { p.moveTo(-12, 0); p.lineTo(-12, -h * 0.6); p.quadraticCurveTo(-12, -h, 0, -h); p.quadraticCurveTo(12, -h, 12, -h * 0.6); p.lineTo(12, 0); p.closePath(); }), ROW.block, { d: 1.2, h: 0.6, a: dx ? 0.75 : 0.9 });
      EMBLEM[S.el.emblem](x, S, C[0], C[1] - 2, 13 + S.tier);
    } else {
      EMBLEM[S.el.emblem](x, S, C[0], C[1], 26 + S.tier * 2);
      cel(x, shape(C[0] + 10, C[1], 40, 0, (p) => { p.arc(0, 0, 1, -0.95, 0.95); p.arc(-0.12, 0, 0.92, 0.9, -0.9, true); p.closePath(); }), ROW.block, { d: 1, h: 0.6, a: 0.9 });
    }
    if (S.v.has('taunt')) { glintAt(x, 44, 52, 6, ROW.block); streak(x, quad([50, 52], [62, 40], [C[0] - 20, C[1] - 8], 10), ROW.block, 0.6, 0.7); }
    return C;
  },
  blaze(x, S) {
    const R = S.R, TS = S.v.has('aoe') ? [[104, 70], [128, 62], [146, 76]] : [[120 + R() * 6, 60]];
    TS.forEach(([tx, ty], i) => { target(x, S, tx, ty, i ? 10 : 14); flameAt(x, tx, ty - 6, i ? 13 : 18, { k: i % 2 ? 'flame0' : 'flame1' }); });
    const tip = wield(x, S, TS[0], { k: 0.85 });
    streak(x, quad(tip, [(tip[0] + TS[0][0]) / 2, tip[1] - 18], TS[0], 10), ROW.fire, 0.8, 0.7);
    return TS[0];
  },
  reload(x, S) {
    const C = [80, 58];
    EMBLEM.cylinder(x, S, C[0], C[1], 20 + S.tier * 2);
    for (let i = 0; i < 3 + S.tier; i++) { const a = -2.6 + i * 0.7, r = 40, hx = C[0] + Math.cos(a) * r * 1.2, hy = C[1] + Math.sin(a) * r * 0.7 + 8; streak(x, quad([hx, hy], [(hx + C[0]) / 2, hy - 12], [C[0], C[1]], 8), ROW.fire, 0.6, 0.6); shell(x, hx, hy, Math.atan2(C[1] - hy, C[0] - hx), 5, 0, 0.95); }
    return C;
  },
  mark(x, S) {
    const R = S.R, T = [118 + R() * 8, 56 + R() * 8];
    target(x, S, T[0], T[1], 16);
    const tip = wield(x, S, T, { k: 0.8 });
    streak(x, [tip, [(tip[0] + T[0]) / 2, (tip[1] + T[1]) / 2 - 8], T], S.rw('main'), 0.8, 0.8);
    for (let i = 0; i < 2 + S.tier; i++) MARK[S.el.mark](x, S, T[0] + (i - 1) * 12, T[1] - 10 + (i % 2) * 18, 7);
    return T;
  },
  draw(x, S) {
    const C = [90, 58];
    for (let i = 0; i < 3; i++) {
      const a = -0.35 + i * 0.35, cx = C[0] - 22 + i * 22, cy = C[1] + Math.abs(i - 1) * 6;
      cel(x, shape(cx, cy, 1, a, (p) => { p.moveTo(-11, -16); p.lineTo(11, -16); p.quadraticCurveTo(13, -16, 13, -14); p.lineTo(13, 14); p.quadraticCurveTo(13, 16, 11, 16); p.lineTo(-11, 16); p.quadraticCurveTo(-13, 16, -13, 14); p.lineTo(-13, -14); p.quadraticCurveTo(-13, -16, -11, -16); p.closePath(); }), ROW.ink, { lrow: S.rw('metal'), tl: 0.6, t: [0.6, 0.9, 1], d: 1, h: 0.4 });
      star4At(x, cx, cy, 6, S.rw('main'), { rot: a });
    }
    streak(x, quad([44, 96], [56, 30], [C[0] + 30, C[1] - 24], 16), S.rw('main'), 0.8, 0.7);
    return C;
  },
  energy(x, S) {
    const C = [88, 58];
    bloom(x, C[0], C[1], 40, S.rw('metal'), 0.45);
    cel(x, shape(C[0], C[1], 34, 0.2, (p) => ringBand(p, 1, 0.05, 6, 1, 0.14)), S.rw('metal'), { d: 0.4, h: 0.3 });
    cel(x, shape(C[0], C[1], 18 + S.tier * 2, 0.3, gem), S.rw('metal'), { d: 1.2, h: 0.7, t: [0.55, 0.78, 0.95], core: shape(C[0], C[1], 7, 0.3, gem) });
    return C;
  },
  purify(x, S) {
    const C = [88, 58];
    bloom(x, C[0], C[1], 46, S.rw('main'), 0.4);
    cel(x, shape(C[0], C[1], 40, -0.6, named('brushRing')), ROW.moon, { d: 0.6, h: 0.4 });
    star4At(x, C[0], C[1], 24, S.rw('main'));
    return C;
  },
  debuff(x, S) {
    const C = [100, 60];
    target(x, S, C[0], C[1], 22);
    cel(x, shape(C[0], C[1], 14, 0.5, named('crack')), ROW.vuln, { d: 0.3, h: 0.3, t: [0.6, 0.8, 0.95] });
    cel(x, shape(C[0], C[1], 26, 0.2, named('scope')), S.rw('metal'), { d: 0.5, h: 0.4 });
    return C;
  },
  charm(x, S) {
    const C = [88, 58];
    EMBLEM[S.el.emblem](x, S, C[0], C[1], 22);
    return C;
  },
  sigil(x, S) {
    const C = [86, 62], r = 26 + S.tier * 3, v = pick(S, 3);
    bloom(x, C[0], C[1], 56, S.rw('glow'), 0.4);
    if (v === 1) {   // 星图连线：标志物 + 一张连起来的星网
      const n = 6 + Math.min(2, S.tier), pts = [];
      for (let i = 0; i < n; i++) { const a = i / n * TAU + S.R() * 0.4, rr = r + 12 + S.R() * 10; pts.push([C[0] + Math.cos(a) * rr * 1.15, C[1] + Math.sin(a) * rr * 0.72]); }
      const p = new Pth(); pts.forEach((q, i) => { const m = pts[(i + 1) % n]; taperStroke(p, q[0], q[1], (q[0] + m[0]) / 2, (q[1] + m[1]) / 2, m[0], m[1], 0.5, 0.5); });
      flat(x, p, S.rw('accent'), 0.85, 0.8, { layer: 'main' });
      EMBLEM[S.el.emblem](x, S, C[0], C[1], r);
      pts.forEach(([px, py], i) => MARK[S.el.mark](x, S, px, py, i % 2 ? 4 : 5.5));
    } else if (v === 2) {   // 轨道：标志物外一圈倾斜轨道，印记沿轨道排开
      cel(x, shape(C[0], C[1], r + 22, -0.2, (p) => ringBand(p, 1, 0.03, 0, 0.38)), S.rw('metal'), { d: 0.3, h: 0.3, lw: 0.3 });
      EMBLEM[S.el.emblem](x, S, C[0], C[1], r);
      for (let i = 0; i < 4 + S.tier; i++) { const a = i / (4 + S.tier) * TAU, ex = Math.cos(a) * (r + 22), ey = Math.sin(a) * (r + 22) * 0.38; MARK[S.el.mark](x, S, C[0] + ex * Math.cos(-0.2) - ey * Math.sin(-0.2), C[1] + ex * Math.sin(-0.2) + ey * Math.cos(-0.2), 5); }
    } else {
      cel(x, shape(C[0], C[1], r * 1.7, 0.1, (p) => { for (let i = 0; i < 12; i++) blade(p, i * Math.PI / 6 + 0.13, 0.42, i % 2 ? 0.7 : 1, 0.028, 0.3); }), S.rw('metal'), { a: 0.5 + 0.15 * S.tier, d: 0.3, h: 0.3, lw: 0.3 });
      EMBLEM[S.el.emblem](x, S, C[0], C[1], r);
      const n = 5 + S.tier * 2;
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 - Math.PI / 2, rr = r + 14; MARK[S.el.mark](x, S, C[0] + Math.cos(a) * rr * 1.15, C[1] + Math.sin(a) * rr * 0.8, 4 + (i % 2)); }
    }
    return C;
  },
  trap(x, S) {
    const C = [86, 60];
    bloom(x, C[0], 96, 50, S.rw('glow'), 0.32, 0.8, 0.4);
    groundSigil(x, C[0], 98, 48, 0.24, S.rw('main'), 0.85);
    streak(x, [[C[0] - 22, 96], [C[0] - 24, 70], [C[0] - 20, 40]], S.rw('main'), 0.8, 0.45);
    streak(x, [[C[0] + 22, 96], [C[0] + 24, 70], [C[0] + 20, 40]], S.rw('main'), 0.8, 0.45);
    if (S.v.has('block') || S.v.has('taunt')) EMBLEM[S.el.emblem](x, S, C[0], C[1] - 4, 22);
    else if (S.v.has('burn')) { [[-26, 14], [0, 20], [26, 14]].forEach(([dx, s]) => flameAt(x, C[0] + dx, 82, s, { k: dx ? 'flame0' : 'flame1' })); }
    else if (S.v.has('load')) { EMBLEM.cylinder(x, S, C[0], C[1] - 6, 16); }
    else if (S.v.has('hit') || S.v.has('thorn')) { const T = [132, 48]; target(x, S, T[0], T[1], 12); fx(x, S, [C[0], 84], T, 0.9); }
    else MARK[S.el.mark](x, S, C[0], C[1] - 4, 18);
    return C;
  },
};
/* ======================= 高光级专属构图（v1.8 主数值岗标的"高光"牌，档位 +1）======================= */
/** 卡 id → 专属构图（仍用角色元素部件与色板，替代通用场景）。新的高光牌在这里加一行；没有专属构图的高光牌可在卡表写 highlight: true 只提档。 */
export const HIGHLIGHT = Object.freeze({
  // 星盾裁决（露缇亚）：以盾为剑——放大的星盘光环盾斜举，盾沿甩出一道月牙裁决光砍向目标
  shieldVerdict(x, S) {
    const T = [126, 50]; target(x, S, T[0], T[1], 16);
    bloom(x, 70, 66, 46, ROW.block, 0.3);
    EMBLEM[S.el.emblem](x, S, 70, 66, 26);
    cel(x, shape(66, 66, 34, 0, (p) => { p.arc(0, 0, 1, -1.0, 1.0); p.arc(-0.12, 0, 0.9, 0.95, -0.95, true); p.closePath(); }), ROW.block, { d: 1, h: 0.6 });
    S.base = [80, 70];
    STRIKE_FX.slash(x, S, [96, 58], T, 1.6);
    FL.crown(x, S, [92, 56]);
    return T;
  },
  // 星陨连斩（露缇亚）：三段星陨从天而降砸在目标上，细剑在前景下劈
  meteorFall(x, S) {
    const T = [118, 72]; target(x, S, T[0], T[1], 17);
    FL.moon(x, S);
    FL.fall(x, Object.assign({}, S, { tier: 3 }), T);
    wield(x, S, T, { base: [62, 46], ang: 0.55 });
    return T;
  },
  // 枪林（菲尔）：转轮弹巢居中，五把魔导手铳扇形排开、枪口朝外各自喷焰
  gunForest(x, S) {
    const C = [86, 64];
    bloom(x, C[0], C[1], 56, ROW.fire, 0.4);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.55, bx = C[0] + Math.cos(a) * 14, by = C[1] + Math.sin(a) * 14;
      const tip = WEAPON.revolver(x, S, bx, by, 30, a, 0.95);
      cel(x, shape(tip[0], tip[1], 8, a, named('muzzle')), ROW.fire, { d: 0.4, h: 0.3, core: shape(tip[0], tip[1], 4, a, named('muzzle')) });
    }
    EMBLEM.cylinder(x, S, C[0], C[1] + 4, 15);
    return C;
  },
});

const ACCENT_ORDER = ['mark', 'burn', 'load', 'draw', 'block', 'energy', 'det', 'thorn', 'debuff', 'rise'];
const SCENE_COVERS = { strike: ['hit'], barrage: ['hit', 'multi'], sweep: ['hit', 'aoe'], detonate: ['hit', 'det', 'mark'], guard: ['block', 'taunt'], blaze: ['burn'], reload: ['load'], mark: ['mark', 'det'], draw: ['draw'], energy: ['energy'], purify: ['purify'], debuff: ['debuff'], sigil: [], trap: [], charm: [] };
/** 次要效果点缀（主场景、母题都没覆盖到的动词，摆在主体旁边；有前景母题时最多一个）。 */
function accents(x, S, at) {
  const cov = new Set(SCENE_COVERS[S.scene] || []);
  if (S.fl.includes('fire')) cov.add('burn');
  if (S.fl.includes('thorn')) cov.add('thorn');
  if (S.fl.includes('belt')) cov.add('load');
  const max = 2 - Math.min(1, S.fl.filter((f) => !BACK_FLAVOR.has(f)).length);
  const list = ACCENT_ORDER.filter((k) => S.v.has(k) && !cov.has(k)).slice(0, max);
  const spots = [[at[0] + 22, at[1] - 26], [at[0] - 30, at[1] - 30]];
  list.forEach((k, i) => {
    let [px, py] = spots[i];
    px = Math.max(48, Math.min(146, px)); py = Math.max(30, Math.min(92, py));
    if (k === 'mark') MARK[S.el.mark](x, S, px, py, 6);
    else if (k === 'burn') flameAt(x, px, py, 9, { k: 'flame0' });
    else if (k === 'load') shell(x, px, py, -0.4, 5, 10, 0.95);
    else if (k === 'draw') { cel(x, shape(px, py, 1, -0.2, (p) => { p.moveTo(-6, -9); p.lineTo(6, -9); p.lineTo(6, 9); p.lineTo(-6, 9); p.closePath(); }), ROW.ink, { lrow: S.rw('metal'), tl: 0.6, t: [0.6, 0.9, 1], d: 0.6, h: 0.3 }); star4At(x, px, py, 3.4, S.rw('main')); }
    else if (k === 'block') cel(x, shape(px, py, 9, 0, (p) => { p.arc(0, 0, 1, -1.1, 1.1); p.arc(-0.2, 0, 0.86, 1.0, -1.0, true); p.closePath(); }), ROW.block, { d: 0.4, h: 0.3 });
    else if (k === 'energy') cel(x, shape(px, py, 7, 0.3, gem), S.rw('metal'), { d: 0.5, h: 0.4, t: [0.55, 0.78, 0.95] });
    else if (k === 'det') cel(x, shape(px, py, 8, 0.2, named('burst8')), S.rw('main'), { d: 0.4, h: 0.3 });
    else if (k === 'thorn') cel(x, shape(px, py, 8, -0.8, named('thorn')), S.rw('metal'), { d: 0.3, h: 0.3 });
    else if (k === 'debuff') cel(x, shape(px, py, 7, 0, named('crack')), ROW.vuln, { d: 0.3, h: 0.3 });
    else if (k === 'rise') cel(x, shape(px, py, 8, -Math.PI / 2, (p) => blade(p, 0, -0.6, 0.9, 0.3, 0.3)), S.rw('metal'), { d: 0.4, h: 0.3 });
  });
}
/** 身上元素层（风格 element）：按场景挑发 / 服装（只画剪影与局部）。 */
function elementLayer(x, S) {
  const sc = S.scene, el = S.el;
  const useGarment = sc === 'guard' || sc === 'sigil' || sc === 'trap' || sc === 'reload' || sc === 'energy' || sc === 'blaze' || ((S.R2 * 7) % 1 > 0.62);   // 攻击类也有约四成画服装，免得同角色的攻击牌全是发束
  if (useGarment && el.garment !== 'none') GARMENT[el.garment](x, S, { y: sc === 'trap' ? 108 : 100, side: 1, a: 0.9 });
  else if (el.hair !== 'none') HAIR[el.hair](x, S, { side: 1, a: 0.82 });
  else if (el.garment !== 'none') GARMENT[el.garment](x, S, { a: 0.9 });
}

/* ======================= 画一张 ======================= */
function hashStr(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0) / 4294967296; }
/** 生成上下文：角色元素 + 行名解析 + 档位 + 场景 + 母题 + 构图种子（R2 按卡 id 定，构图变体不随画的先后变）。 */
function ctxOf(id, elKey, R, tier) {
  const c = CARDS[id] || { type: 'skill' }, el = ELEMENTS[elKey] || ELEMENTS.colorless;
  const v = verbsOf(c), scene = sceneOf(c, v);
  return { c, el, R, R2: hashStr(id + ':' + elKey), tier: Math.min(3, Math.max(0, Math.min(2, tier | 0)) + (c.highlight || HIGHLIGHT[id] ? 1 : 0)), v, scene, fl: flavorsOf(c), fxUsed: false, rw: (role) => RW(el.rows[role], ROW.thread) };
}
/** 角色边角装饰（同一角色所有程序卡面都画）。 */
export function ornamentFor(x, elKey, tier, R) {
  const el = ELEMENTS[elKey] || ELEMENTS.colorless;
  const S = { el, R: R || (() => 0.5), tier: Math.min(2, tier | 0), rw: (role) => RW(el.rows[role], ROW.thread) };
  (ORNAMENT[el.ornament] || ORNAMENT.thread)(x, S, S.tier);
}
/** 生成一张程序卡面（x 已按 BG_PX 缩放到卡图盒；在已有背景上画）。返回三层计数。 */
export function paintGen(id, elKey, x, R, tier) {
  resetUse();
  const S = ctxOf(id, elKey, R, tier);
  shade(x, FOCUS[0], FOCUS[1], 66, 0.5);
  bloom(x, FOCUS[0] + 8, FOCUS[1] - 4, 58, S.rw('glow'), 0.3);
  for (const f of S.fl) if (BACK_FLAVOR.has(f)) FL[f](x, S);
  if (STYLE === 'crest') EMBLEM[S.el.emblem](x, Object.assign({}, S, { tier: 0 }), FOCUS[0], FOCUS[1], 46);
  if (STYLE === 'element') elementLayer(x, S);
  const at = (HIGHLIGHT[id] ? HIGHLIGHT[id] : (SCENE[S.scene] || SCENE.charm))(x, S) || FOCUS;
  const around = S.scene === 'guard' || S.scene === 'sigil' || S.scene === 'trap' ? at : FOCUS;
  if (!HIGHLIGHT[id]) for (const f of S.fl) if (!BACK_FLAVOR.has(f) && !(FX_FLAVOR.has(f) && S.fxUsed)) FL[f](x, S, FX_FLAVOR.has(f) ? at : around);   // 高光牌的专属构图已经包含母题
  accents(x, S, at);
  (PARTICLE[S.el.particle] || PARTICLE.dust)(x, S, 8 + S.tier * 5, [40, 22, 116, 80]);
  ornamentFor(x, S.el.key, S.tier, R);
  return getUse();
}
/** 手绘程序插画外面包一层：画完补角色边角装饰。 */
export function withOrnament(id, fn) {
  const c = CARDS[id] || {};
  const key = elementKey(c.char, null);
  return (x, R, tier) => { const u = fn(x, R, tier); ornamentFor(x, key, tier, R); return u; };
}

/* ======================= 注册表（卡 id → 图形键；键 → 画法）======================= */
const OWNERS = Object.freeze(['lutia', 'gunner', 'nova']);
/** skip(id, c) 为真的卡不生成（手绘插画、双人卡）。三人共有的牌按出牌人分三张。 */
export function genTables(skip) {
  const glyph = {}, paint = {};
  for (const [id, c] of Object.entries(CARDS)) {
    if (skip(id, c)) continue;
    if (c.char === 'any') {
      const o = {};
      for (const ow of OWNERS) { const k = 'gen:' + id + '@' + ow; o[ow] = k; paint[k] = (x, R, tier) => paintGen(id, ow, x, R, tier); }
      o._ = o.lutia;
      glyph[id] = Object.freeze(o);
    } else {
      const k = 'gen:' + id, ek = elementKey(c.char, null);
      glyph[id] = k; paint[k] = (x, R, tier) => paintGen(id, ek, x, R, tier);
    }
  }
  return { glyph, paint };
}
