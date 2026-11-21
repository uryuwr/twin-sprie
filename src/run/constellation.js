/* 流派星座 · 局内的纯函数（UI 设计 + 玩法系统前端 2026-11-21；设计 doc/twin-spire/design/流派星座_v1.md【暂定·待制作人确认】）。
 * 星座 = 流派；星 = 该流派的核心件（core CORE_PIECES，单一来源）；拥有就点亮；点亮数 ≥ REWARD.formedAt（4）= 成型（与隐性偏置同一口径）。
 *   constellationProgress(deck, char)   某角色三个星座的点亮情况（牌组里同一张卡多份只算一颗星；升级版同本体）
 *   cstProgress(deck, code)             单个星座（送来的别人角色的卡也能算：按卡所属星座算，不按牌组主人）
 *   pickPreview(deck, id)               选这张卡会点亮哪颗星 / 会不会因此成型
 *   cstPartner(code)                    "最顺"的搭档星座（构筑总览 GRID 里标"最顺"的两组：L1×G3、L2×G2）
 *   cstRemindOn() / setCstRemind(on)    设置"星座成型提醒"（localStorage ts.cst，默认开；局内随时生效：写 <html data-cst>）
 * 名字取星录文案 codex_text 的 flows（同一份）。本文件不碰 DOM（setCstRemind 只写一个属性）。 */
import { KEYSTONES, REWARD } from '../core/run_api.js';
import { cstStars, cstCodes, cstCodesOf, cardCst } from '../ui/constellations.js';
import { CODEX_CHARS } from './data/codex_text.js';

export const FORM_AT = REWARD.formedAt;
export const ROLE_NAME = Object.freeze({ core: '主星', fin: '终星', sup: '辅星' });

const NAMES = {};
for (const ch of Object.values(CODEX_CHARS)) for (const f of ch.flows || []) NAMES[f[0]] = f[1];
/** 流派名（"流星连斩"）；没有文案时回退"星座"（不把代号给玩家，UI设计/坑.md #43）。 */
export const cstName = (code) => NAMES[code] || '星座';

/** 最顺的配对（design/构筑总览_v1/routes.mjs GRID 里 fit = 最顺；单测对照）。双人卡不另设"配对星座"，星座盘里把这两组连起来显示。 */
export const CST_PAIRS = Object.freeze([['L1', 'G3'], ['L2', 'G2']]);
export function cstPartner(code) {
  for (const [a, b] of CST_PAIRS) { if (a === code) return b; if (b === code) return a; }
  return null;
}

const idOf = (c) => (c && typeof c === 'object' ? c.id : c);
const ownedSet = (deck) => new Set((deck || []).map(idOf));

/** 单个星座的点亮情况。 */
export function cstProgress(deck, code) {
  const have = ownedSet(deck), stars = cstStars(code);
  const lit = stars.map((s) => have.has(s.id));
  const n = lit.filter(Boolean).length;
  const roles = {};
  for (const r of ['core', 'fin', 'sup']) {
    const idx = stars.map((s, i) => (s.role === r ? i : -1)).filter((i) => i >= 0);
    roles[r] = { have: idx.filter((i) => lit[i]).length, total: idx.length };
  }
  const hasKey = (KEYSTONES[code] || []).some(id => have.has(id));
  const formed = n >= FORM_AT && hasKey;
  return { code, name: cstName(code), stars, lit, have: n, total: stars.length, hasKey, formed, near: !formed && n >= FORM_AT - 1, roles };
}

/** 某角色全部星座的点亮情况（顺序 L1–L3 / G1–G3）。 */
export function constellationProgress(deck, char) {
  return cstCodesOf(char).map((code) => Object.assign({ char }, cstProgress(deck, code)));
}

/**
 * 选这张卡会怎样：每个所属星座一条 {code, name, star, role, already, have, total, after, formsNow, formed, near}。
 * already = 牌组里已经有这张（星已亮，再拿不加星）；formsNow = 拿了它这个星座正好成型。不属于任何流派 → []。
 */
export function pickPreview(deck, id) {
  return cardCst(id).map((c) => {
    const P = cstProgress(deck, c.code), already = P.lit[c.star], after = P.have + (already ? 0 : 1);
    return { code: c.code, char: c.char, name: P.name, star: c.star, role: c.role, already, have: P.have, total: P.total, after, formsNow: !already && !P.formed && after >= FORM_AT && (P.hasKey || KEYSTONES[c.code].includes(id)), formed: P.formed, near: P.near, lit: P.lit };
  });
}

/** 全部流派（星录筛选、文档用）：[{code, char, name, total}]。 */
export const cstAll = () => cstCodes().map(({ code, char }) => ({ code, char, name: cstName(code), total: cstStars(code).length }));

/* ---------- 设置：星座成型提醒（默认开） ---------- */
const KEY = 'ts.cst';
let mem = null;   // localStorage 不可用（隐私模式 / node）时，本次会话记在这里
function store() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }
/** 星座成型提醒开着吗（读 localStorage，缺省开）。 */
export function cstRemindOn() {
  if (mem != null) return mem;
  const s = store();
  try { return !s || s.getItem(KEY) !== 'off'; } catch (e) { return true; }
}
/** 写 <html data-cst="on|off">：卡面徽章、选卡徽章、快成型提示都由 CSS 按它藏起（不用重画、不清卡面缓存）。 */
export function applyCstAttr(doc) {
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (d && d.documentElement) d.documentElement.setAttribute('data-cst', cstRemindOn() ? 'on' : 'off');
}
/** 开关提醒：存 localStorage，立即写属性（局内随时生效）。 */
export function setCstRemind(on, doc) {
  const s = store();
  on = !!on;
  try { if (s) { s.setItem(KEY, on ? 'on' : 'off'); mem = null; } else mem = on; } catch (e) { mem = on; }   // 写不进就只改本次
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (d && d.documentElement) d.documentElement.setAttribute('data-cst', on ? 'on' : 'off');
}
