/* 亚种分布与星蚀强化（亚种分布岗 · 数值 + 关卡主笔，2026-11-21；第一幕试点）。
 * 设计：doc/twin-spire/design/亚种分布与强化_v1.md。亚种本身（外观 + 一个小机制）在 subspecies.js（敌人变体岗），本文件只管"哪一场、哪个槽、换成什么"。
 *
 * 三件事：
 *   ① 常规分布（SUB_PLAN[幕]，有表的幕走"编排"；没有表的幕回落 subspecies.js 的 SUB_RULES 概率口径，第二、三幕逐位不变）：
 *      - 第一幕前 3 场（简单池）不换：前 3 场的概念预算只给 4 个新词 + 每场 ≤ 1 个敌人词，亚种的机制会多出一个词；同种多只靠个体微差错开。
 *      - 第 4 场起每场普通战"混编"1 只亚种：换遭遇里**重复那一族的第二只**（掠食者×2 → 一只本种 + 一只亚种），同一场里不再有两只一模一样的怪，
 *        也让玩家并排看到本种和亚种的差别。同族有两个亚种时，本局没见过的优先，都没见过按哈希挑（权重 w）。
 *   ② 星蚀强化亚种（档 2）：亚种 + 一档数值（生命 ×STRONG.hp，被动「星蚀」）+ 档 2 外观（敌人变体岗 specs.js TIERS[2]：更大、装饰更多、发光更强、头顶星蚀环）。
 *      数据由 deriveStrong 从亚种派生（键 = 亚种键 + '_ex'，vtier: 2）；不加伤害——第一幕困难池的最坏单回合已经顶在上限 14。
 *      出现在：进阶「星蚀」（opts.strong）、异变遭遇「星蚀之夜」/「蚀光裂隙」（遭遇表直接写 _ex 键）。
 *   ③ 进阶挂钩（opts，ascension.js 的 ascMods 给字段）：more = 异种增多（第 2 场起也混编；困难遭遇混编 2 只）；strong = 星蚀档（1 / 2）。
 *
 * 纯数据 + 纯函数：不消耗任何随机流（只用传进来的哈希）；不 import enemies.js（enemies.js 末尾调 deriveStrong）。
 */
import { SUBSPECIES, SUB_BY_BASE, SUB_BY_KEY, rollSubs as rollSubsLegacy } from './subspecies.js';

/** 星蚀强化（档 2）的数值：亚种 + 一档。hp = 生命倍率（乘在亚种的生命区间上，之后照常乘 RULES.hpMult）。
 *  bases = 本轮派生强化亚种的基础种（第一幕试点；第二幕起铺开时把基础种加进来，见设计文档 §7）。 */
export const STRONG = Object.freeze({
  hp: 1.6, suffix: '_ex', prefix: '星蚀·', vtier: 2,   // 1.35 → 1.6：模拟 1.35 时星蚀之夜（必走）对第一幕通关率 +0（奖励完全抵掉风险，变成"必拿"）、进阶·星蚀单条 −0.7；1.6 时 −3 / −3（配合），见设计文档 §5.3
  bases: Object.freeze(['stalker', 'crystal', 'spore', 'jelly', 'drone']),
});
export const strongKeyOf = (subKey) => subKey + STRONG.suffix;
/** 强化亚种键 → 亚种键（不是强化的原样返回）。 */
export const subKeyOf = (key) => (key && key.endsWith(STRONG.suffix) && SUB_BY_KEY[key.slice(0, -STRONG.suffix.length)] ? key.slice(0, -STRONG.suffix.length) : key);

/** 由亚种派生星蚀强化亚种（enemies.js 在亚种并进 ENEMIES 之后调用）。 */
export function deriveStrong(EN) {
  const out = {};
  for (const s of SUBSPECIES) {
    if (!STRONG.bases.includes(s.base)) continue;
    const d0 = EN[s.key];
    if (!d0) continue;
    const moves = {};
    for (const k in d0.moves || {}) moves[k] = Object.assign({}, d0.moves[k]);
    const d = Object.assign({}, d0, { moves, passives: (d0.passives || []).concat('eclipsed'), loop: (d0.loop || []).slice() });
    d.key = strongKeyOf(s.key); d.name = STRONG.prefix + s.name; d.base = s.base; d.look = s.look; d.sub = true;
    d.vtier = STRONG.vtier; d.strong = true; d.subKey = s.key;
    d.hp = [Math.round(d0.hp[0] * STRONG.hp), Math.round(d0.hp[1] * STRONG.hp)];
    out[d.key] = d;
  }
  return out;
}

/** 常规编排表（按幕）。from = 本幕第几场普通战起混编；mix = 每场混编几只；more / strong = 进阶档的覆盖。
 *  strong[档] = { from, n（每场几只星蚀）, nHard?（困难遭遇几只；缺省 = n）}。 */
export const SUB_PLAN = Object.freeze({
  1: Object.freeze({
    from: 4, mix: 1,
    more: Object.freeze({ from: 2, mix: 1, mixHard: 2 }),
    strong: Object.freeze({ 1: Object.freeze({ from: 4, n: 1 }), 2: Object.freeze({ from: 2, n: 1, nHard: 2 }) }),
  }),
});

function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const famOf = (EN, k) => (EN && EN[k] && EN[k].base) || k;

/** 混编槽的顺序：先"重复那一族"的第 2、3…只，再其余各族的第 1 只（按遭遇表顺序）；只收有亚种的族。 */
export function mixSlots(enc, EN) {
  const fam = enc.list.map(([k]) => famOf(EN, k));
  const cnt = {};
  fam.forEach((f) => { cnt[f] = (cnt[f] || 0) + 1; });
  const has = (f) => (SUB_BY_BASE[f] || []).some((s) => !EN || EN[s.key]);
  const dupFam = Object.keys(cnt).filter((f) => cnt[f] > 1 && has(f)).sort((a, b) => cnt[b] - cnt[a] || fam.indexOf(a) - fam.indexOf(b))[0];
  const out = [], seenFam = {};
  if (dupFam) fam.forEach((f, i) => { if (f === dupFam) { if (seenFam[f]) out.push(i); seenFam[f] = 1; } });
  const firstOf = {};
  fam.forEach((f, i) => { if (f !== dupFam && has(f) && firstOf[f] == null) { firstOf[f] = i; out.push(i); } });
  return out;
}

/**
 * 开战前决定换哪几只（局内 flow 建战斗步骤时、模拟 loop.runActLoop 每场普通战共用）。
 * @param {object} enc  遭遇定义（ENCOUNTERS[id]）
 * @param {number} h    32 位哈希（不消耗任何随机流）
 * @param {object} o    { battleNo（本幕第几场普通战，从 1 起）, EN（ENEMIES）, more（进阶·异种增多）, strong（进阶·星蚀档 0/1/2）,
 *                        seen（本局已经见过的亚种键数组：同族两个亚种时没见过的优先） }
 * @returns {object|null} { 槽位下标: 亚种键 或 星蚀强化亚种键 }
 */
export function rollSubs(enc, h, o = {}) {
  if (!enc || enc.tier !== 'normal' || (enc.pool && enc.pool.startsWith('anomaly'))) return null;
  const P = SUB_PLAN[enc.act || 1];
  if (!P || o.legacy) return rollSubsLegacy(enc, h, o);   // 没有编排表的幕：概率口径（第二、三幕逐位不变）；legacy = 诊断对照（第一幕旧口径 30%）
  const no = o.battleNo || 1, EN = o.EN;
  const M = o.more ? P.more : P;
  const hard = enc.pool === 'hard';
  let nMix = no >= M.from ? (hard && M.mixHard ? M.mixHard : M.mix) : 0;
  const S = o.strong && P.strong[o.strong];
  const nStrong = S && no >= S.from ? (hard && S.nHard ? S.nHard : S.n) : 0;
  const n = Math.max(nMix, nStrong);
  if (!n) return null;
  const slots = mixSlots(enc, EN).slice(0, n);
  if (!slots.length) return null;
  const rng = mulberry32((h ^ 0x2f6b1d3c) >>> 0);
  const seen = new Set((o.seen || []).map(subKeyOf));
  const used = new Set(), out = {};
  slots.forEach((i, j) => {
    const base = famOf(EN, enc.list[i][0]);
    let c = (SUB_BY_BASE[base] || []).filter((s) => (!EN || EN[s.key]) && !used.has(s.key));
    const fresh = c.filter((s) => !seen.has(s.key));
    if (fresh.length) c = fresh;
    if (!c.length) return;
    let x = rng() * c.reduce((t, s) => t + (s.w || 1), 0), pick = c[c.length - 1];
    for (const s of c) { x -= s.w || 1; if (x <= 0) { pick = s; break; } }
    used.add(pick.key);
    const sk = strongKeyOf(pick.key);
    out[i] = j < nStrong && (!EN || EN[sk]) ? sk : pick.key;
  });
  return Object.keys(out).length ? out : null;
}

/** 一场遭遇（含换入的亚种）里每只的外观键：'stalker' / 'stalker~night' / 'stalker~night^2'（重复度统计、星录打点用）。 */
export function looksOf(enc, subs, EN) {
  return enc.list.map(([k], i) => {
    const key = (subs && subs[i]) || k, d = EN && EN[key];
    if (!d || !d.sub) return famOf(EN, key);
    return d.base + '~' + d.look + (d.vtier > 1 ? '^' + d.vtier : '');
  });
}
