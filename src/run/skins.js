/* 星绘卡面（局外收藏）：掉落规则、确定性掷骰、领取与补偿。纯数据 + 纯函数，不碰 DOM、不碰 localStorage（存档读写在 flow.loadMeta / saveMeta）。
 * 设计 doc/twin-spire/design/星绘卡面_v1.md（技术美术 + 玩法系统 2026-11-22）。
 *
 * 是什么：已经生图的 62 张人物卡图（src/battle/cards/art/figures_baked.js）不再是默认卡面（默认全部是程序卡面），
 *   改成局外收藏「星绘卡面」：击败精英 / 首领时有概率掉落一张，收进星录「卡面收藏」，可以给对应的卡换上。
 * 规则（数值在 SKIN_RULES，单测与模拟都读这一处）：
 *   - 掉落时机：精英、首领、终幕守关首领（kind elite / boss / guard）胜利后，每台机器各掷一次（单人双控 = 一次；局域网 = 各自给自己的座位掷）。
 *   - 概率：精英 25%、首领 60%，每级进阶 +2% / +3%（封顶 +20%）；保底：连续 PITY 场精英 / 首领都没掉，下一场必掉。
 *   - 品级（= 对应卡的 RARITY 键）：普通 62 / 罕见 28 / 稀有 10，每级进阶把 2 份普通挪给罕见 1、稀有 1；稀有保底：连续 RARE_PITY 次掉落没出稀有，下一次是稀有。
 *   - 选哪张：同品级里本局角色的卡权重 ×2；没收齐时 70% 抽"还没有的"、30% 在全部里抽（会重复）；连续 2 次重复后下一次必是新卡。
 *   - 重复：转成星图点（普通 5 / 罕见 10 / 稀有 20），不空奖。
 * 随机：不碰局内随机流（局域网校验和、存档重放都不受影响）。flow.battleWon 只在 run 上记一笔 run.skinDrop = { k, n }（n = 第几场胜利），
 *   领取时用 hash(run.seed, n, 座位) 现算均匀数；同一种子重打本局 = 同一把钥匙，已经领过的不再领（防刷）。
 * 领取：本机的界面（奖励页）调 claimSkinDrop(meta, run, pid)：按本机局外进度（保底计数、已拥有）算结果，写进 meta.skins，返回结果给演出。 */
import * as core from '../core/index.js';
import { SKIN_IDS } from '../battle/cards/art/skins.js';

export const SKIN_NAME = '星绘卡面';
export const SKIN_TAB = '卡面收藏';
export const SKIN_RULES = Object.freeze({
  chance: Object.freeze({ elite: 0.25, boss: 0.6, guard: 0.6 }),
  ascChance: Object.freeze({ elite: 0.02, boss: 0.03, guard: 0.03 }), ascChanceCap: 0.2,
  weight: Object.freeze({ common: 62, uncommon: 28, rare: 10 }), ascShift: 1,   // 每级进阶：普通 −2，罕见 +1，稀有 +1
  pity: 4, rarePity: 10,
  newBias: 0.7, dupStreakForce: 2, charBias: 2,
  dupPts: Object.freeze({ common: 5, uncommon: 10, rare: 20 }),
  logMax: 40,
});
export const SKIN_KINDS = Object.freeze(['elite', 'boss', 'guard']);
/** 收藏开关（制作人 2026-11-22：程序卡面质感不达标，先换回生图卡面）。false = 62 张生图卡面全部默认显示、精英 / 首领不再掉卡面；新程序卡面样本确认后再打开。 */
export let SKIN_COLLECT = false;
/** 单测用：临时打开 / 关闭收藏（掉落规则的单测要在打开状态下跑）。 */
export function setSkinCollect(on) { SKIN_COLLECT = !!on; }
/** meta.skins 的缺省（migrateMeta 补）。own 已拥有；use 逐张选择；auto 一键默认；dry 连续没掉的场数；noRare 连续没出稀有的掉落数；dup 连续重复数；log 领取记录（防重领 + 演出）。 */
export const SKINS_DEF = Object.freeze({ own: [], use: {}, auto: true, dry: 0, noRare: 0, dup: 0, got: 0, pts: 0, log: [] });

const rarOf = (id) => (core.CARDS[id] && core.CARDS[id].rarity) || 'common';
const charOf = (id) => (core.CARDS[id] && core.CARDS[id].char) || '';
/** 全部星绘卡面（卡 id），按品级分组。 */
export const SKINS_BY_RARITY = Object.freeze(Object.fromEntries(core.RARITY_ORDER.map((r) => [r, Object.freeze(SKIN_IDS.filter((id) => rarOf(id) === r))])));
export const skinRarity = rarOf;

/** 把存档里的 skins 段补齐（不改别的字段）。 */
export function migrateSkins(s) {
  const o = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  for (const k of Object.keys(SKINS_DEF)) if (o[k] == null) o[k] = JSON.parse(JSON.stringify(SKINS_DEF[k]));
  if (!Array.isArray(o.own)) o.own = [];
  o.own = [...new Set(o.own.filter((id) => SKIN_IDS.includes(id)))];
  if (typeof o.use !== 'object' || Array.isArray(o.use)) o.use = {};
  if (!Array.isArray(o.log)) o.log = [];
  o.auto = o.auto !== false;
  for (const k of ['dry', 'noRare', 'dup', 'got', 'pts']) o[k] = Math.max(0, o[k] | 0);
  return o;
}

/* ---------- 确定性随机（不动局内随机流） ---------- */
function h32(a, b, c) {
  let h = (Math.imul((a | 0) ^ 0x2545f491, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b) ^ Math.imul((c | 0) + 0x5bd1e995, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
/** 一串 [0,1) 均匀数（mulberry32，种子 = run 种子 × 第几场胜利 × 座位）。 */
export function skinRng(seed, n, pid) {
  let a = h32(seed, n, pid === 'p2' ? 2 : 1);
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 领取钥匙（一局里第几场胜利 + 座位）。 */
export const dropKey = (seed, n, pid) => (seed >>> 0) + ':' + (n | 0) + ':' + (pid || 'p1');

/** 本场掉率（kind、进阶、保底）。 */
export function dropChance(kind, asc, dry) {
  const R = SKIN_RULES;
  if (!R.chance[kind]) return 0;
  if ((dry | 0) >= R.pity) return 1;
  return Math.min(1, R.chance[kind] + Math.min(R.ascChanceCap, (R.ascChance[kind] || 0) * Math.max(0, asc | 0)));
}
/** 品级权重（进阶越高稀有越多）。 */
export function rarityWeights(asc) {
  const R = SKIN_RULES, a = Math.max(0, asc | 0) * R.ascShift;
  return { common: Math.max(30, R.weight.common - 2 * a), uncommon: R.weight.uncommon + a, rare: R.weight.rare + a };
}
function pickW(rnd, items, wOf) {
  let tot = 0; for (const x of items) tot += wOf(x);
  let u = rnd() * tot;
  for (const x of items) { u -= wOf(x); if (u < 0) return x; }
  return items[items.length - 1];
}

/**
 * 掷一次（不改 sk）。rnd = skinRng(...)；o = { kind, asc, chars: [本局角色键] }；sk = meta.skins。
 * 返回 { drop: false } 或 { drop: true, id, rarity, dup, pts, pity: 保底触发, rarePity }。
 */
export function rollSkin(rnd, o, sk) {
  const R = SKIN_RULES, s = migrateSkins(sk ? JSON.parse(JSON.stringify(sk)) : {}), own = new Set(s.own);
  const ch = dropChance(o.kind, o.asc, s.dry), u = rnd();
  if (u >= ch) return { drop: false };
  const W = rarityWeights(o.asc);
  const rarePity = s.noRare >= R.rarePity - 1 && SKINS_BY_RARITY.rare.length > 0;
  const rar = rarePity ? 'rare' : pickW(rnd, core.RARITY_ORDER.filter((r) => SKINS_BY_RARITY[r] && SKINS_BY_RARITY[r].length), (r) => W[r] || 0);
  const all = SKINS_BY_RARITY[rar], fresh = all.filter((id) => !own.has(id));
  const chars = new Set(o.chars || []);
  const wOf = (id) => (chars.has(charOf(id)) ? R.charBias : 1);
  const nb = rnd();
  const pool = fresh.length && (s.dup >= R.dupStreakForce || nb < R.newBias) ? fresh : all;
  const id = pickW(rnd, pool, wOf), dup = own.has(id);
  return { drop: true, id, rarity: rar, dup, pts: dup ? R.dupPts[rar] || 0 : 0, pity: ch === 1 && s.dry >= R.pity, rarePity };
}
/** 把一次掷骰结果记进 sk（原地改）。返回结果（带 key）。 */
export function applySkin(sk, res, key) {
  const R = SKIN_RULES;
  if (!res.drop) { sk.dry++; }
  else {
    sk.dry = 0; sk.got++;
    sk.noRare = res.rarity === 'rare' ? 0 : sk.noRare + 1;
    if (res.dup) { sk.dup++; sk.pts += res.pts; } else { sk.dup = 0; sk.own.push(res.id); }
  }
  const rec = Object.assign({ key }, res);
  sk.log.push(rec);
  if (sk.log.length > R.logMax) sk.log.splice(0, sk.log.length - R.logMax);
  return rec;
}
/** 这一把钥匙领过没有（领过返回那条记录）。 */
export const claimed = (sk, key) => (sk && Array.isArray(sk.log) ? sk.log.find((x) => x.key === key) || null : null);

/** 本局里 pid 这台机器该领的那一场：run.skinDrop = { k, n }（flow.battleWon 记；n 必须是当前第几场胜利，过期的不领）。 */
export function pendingDrop(run) {
  if (!SKIN_COLLECT) return null;
  const d = run && run.skinDrop;
  if (!d || !SKIN_KINDS.includes(d.k) || (d.n | 0) !== (run.battlesDone | 0)) return null;
  return d;
}
/**
 * 领取（原地改 meta：meta.skins，重复的补偿加到 meta.pts）。pid = 本机座位（单人双控 = 'p1'）。
 * 返回 { key, drop, id, rarity, dup, pts, fresh: 这次才领的 } 或 null（这一场没有可领的）。
 */
export function claimSkinDrop(meta, run, pid) {
  const d = pendingDrop(run);
  if (!d || !meta) return null;
  meta.skins = migrateSkins(meta.skins);
  const key = dropKey(run.seed, d.n, pid), old = claimed(meta.skins, key);
  if (old) return Object.assign({}, old, { fresh: false });
  const chars = run.P ? ['p1', 'p2'].map((p) => run.P[p] && run.P[p].ch).filter(Boolean) : [];
  const res = rollSkin(skinRng(run.seed, d.n, pid), { kind: d.k, asc: run.asc | 0, chars }, meta.skins);
  const rec = applySkin(meta.skins, res, key);
  if (rec.drop && rec.dup && rec.pts) meta.pts = (meta.pts | 0) + rec.pts;
  return Object.assign({}, rec, { fresh: true });
}

/* ---------- 收藏查询 / 偏好 ---------- */
/** 收藏进度 { got, total, by: { 品级: {got, total} } }。 */
export function skinProgress(sk) {
  const own = new Set((sk && sk.own) || []), by = {};
  let got = 0;
  for (const r of core.RARITY_ORDER) { const all = SKINS_BY_RARITY[r] || []; const g = all.filter((id) => own.has(id)).length; by[r] = { got: g, total: all.length }; got += g; }
  return { got, total: SKIN_IDS.length, by };
}
/** 调试 / 测试开关 ?skins=all：全部星绘卡面视为已拥有并默认使用（只读网址，不写存档；同 ?codex=all）。 */
export function skinsAllFlag() {
  try { return typeof location !== 'undefined' && new URLSearchParams(location.search).get('skins') === 'all'; } catch (e) { return false; }
}
/** 给 art/skins.js setSkinPrefs 的偏好（?skins=all 时 = 全部拥有 + 默认使用）。 */
export function skinPrefs(meta) {
  if (skinsAllFlag() || !SKIN_COLLECT) return { own: SKIN_IDS.slice(), use: {}, auto: true };
  const s = migrateSkins(meta && meta.skins ? JSON.parse(JSON.stringify(meta.skins)) : {});
  return { own: s.own, use: s.use, auto: s.auto };
}
/** 这张卡现在用不用星绘卡面（同 art/skins.skinOn 的口径，纯函数版）。 */
export function skinInUse(sk, id) {
  if (!sk || !Array.isArray(sk.own) || !sk.own.includes(id)) return false;
  return sk.use && sk.use[id] != null ? !!sk.use[id] : sk.auto !== false;
}
/** 切换一张（原地改 sk）：用 / 不用星绘卡面。没拥有的不改。 */
export function toggleSkin(sk, id, on) {
  if (!sk || !sk.own.includes(id)) return false;
  const want = on == null ? !skinInUse(sk, id) : !!on;
  if (want === (sk.auto !== false)) delete sk.use[id]; else sk.use[id] = want;   // 和一键默认一致的不单独记
  return want;
}
/** 一键默认（原地改 sk）：auto = 默认用星绘卡面；同时清掉逐张选择，让所有已拥有的卡面跟着默认走。 */
export function setSkinAuto(sk, auto) { sk.auto = !!auto; sk.use = {}; return sk.auto; }

/* ---------- 估算：几局集齐（node 模拟与设计文档用；不在游戏里跑） ---------- */
/** 一局遇到的精英 / 首领（按局外典型走法抽一种结局）。 */
export const RUN_PROFILE = Object.freeze([
  // [概率, 精英场数, 首领场数]（单机：两人一起打，一局一份）
  [0.30, 1, 0],   // 第一幕首领前倒下
  [0.25, 2, 1],   // 打倒第一幕首领、第二幕早段倒下
  [0.20, 4, 2],   // 走到第三幕
  [0.15, 6, 3],   // 走到终幕
  [0.10, 7, 4],   // 通关（含守关首领）
]);
/** 模拟 runs 局，返回每局后的收藏数；或者 until = 'all' 时返回集齐用的局数。 */
export function simulateCollect(seed, opt) {
  opt = opt || {};
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const sk = migrateSkins({}), asc = opt.asc | 0, maxRuns = opt.max || 1000;
  for (let r = 1; r <= maxRuns; r++) {
    let u = rnd(), prof = RUN_PROFILE[RUN_PROFILE.length - 1];
    for (const p of RUN_PROFILE) { if (u < p[0]) { prof = p; break; } u -= p[0]; }
    const fights = [];
    for (let i = 0; i < prof[1]; i++) fights.push('elite');
    for (let i = 0; i < prof[2]; i++) fights.push('boss');
    for (const k of fights) applySkin(sk, rollSkin(rnd, { kind: k, asc, chars: ['lutia', 'gunner'] }, sk), '');
    sk.log.length = 0;
    if (sk.own.length >= SKIN_IDS.length) return { runs: r, drops: sk.got, pts: sk.pts };
  }
  return { runs: Infinity, drops: sk.got, pts: sk.pts };
}
