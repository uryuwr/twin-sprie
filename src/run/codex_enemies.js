/* 星录 · 敌人页的数据（UI 设计 + 前端 2026-11-21）：纯数据 + 纯函数，不碰 DOM（界面在 src/menu/codex_enemy.js）。
 * 数据来源全部现算，不另写文案：
 *   - 幕 / 档位：从 core.ENCOUNTERS 反查（遭遇的 act，缺省第一幕；敌人定义的 elite / boss 标记）；部件（part）、调试木桩、异变遭遇不单列；
 *   - 首领按"遭遇"成条：一条 = 首领遭遇（守门者·衡 = 日衡 + 夜衡，阶段二合衡），阶段二 = 遭遇的 phase2List 或敌人的 phase2；
 *   - 招式意图摘要 = 招式表 + 意图循环（loop / phase2.loop）逐条生成"招式名 数字"；被动 = core.KEYWORDS；
 *   - 亚种 = core.SUB_BY_BASE（名字 / 外观差异 looks / 机制 mech，敌人变体岗写在 subspecies.js），星蚀强化亚种 = 亚种键 + STRONG.suffix（sub_dist.js）。
 * 解锁与击败次数在 src/run/codex.js（seenEnemies / enemyKills），本文件只按传进来的"见过的键"算。 */
import * as core from '../core/index.js';

/** 有哪几幕：从遭遇表现算（不含异变遭遇）；终幕（第 4 幕）只有首领。 */
export const CX_ACTS = Object.freeze([...new Set(Object.values(core.ENCOUNTERS).filter((E) => E && !(E.pool && String(E.pool).startsWith('anomaly'))).map((E) => E.act || 1))].sort((a, b) => a - b));
export const ACT_NAME = Object.freeze({ 1: '第一幕', 2: '第二幕', 3: '第三幕', 4: '终幕' });
export const TIER_NAME = Object.freeze({ normal: '普通', elite: '精英', boss: '首领' });
export const TIER_ORDER = Object.freeze(['normal', 'elite', 'boss']);

const TGT = Object.freeze({ all: '全体', reveal: '凝视', other: '另一人' });
/** 一条招式 → "招式名 数字"（意图摘要）。只用招式表里的字段，不另写文案。 */
export function moveText(m) {
  if (!m) return '';
  const out = [];
  if (m.charged) out.push('蓄力');
  if (typeof m.dmg === 'number') {
    const hits = m.hitsFn ? 'N' : m.hits > 1 ? m.hits : 0;
    out.push(hits ? `${m.dmg}×${hits}` : String(m.dmg));
    if (TGT[m.target]) out.push(TGT[m.target]);
  }
  if (typeof m.block === 'number' || m.blockFn) out.push(`格挡 ${typeof m.block === 'number' ? m.block : 'N'}${m.blockTo === 'lowest' ? '（给友方）' : ''}`);
  if (m.str) out.push(`力量 +${m.str}`);
  if (m.weakT) out.push('虚弱');
  if (m.clogT) out.push('少抽 1');
  if (m.statusTo && core.CARDS[m.statusTo]) out.push(`塞「${core.CARDS[m.statusTo].name}」`);
  return [m.label || ''].concat(out).join(' ').trim();
}
/** 一条意图循环 → 不重复的招式摘要（按出招顺序）。没有循环的敌人列全部招式。 */
export function loopText(d, loop) {
  if (!d) return [];
  const ids = (loop && loop.length ? loop : Object.keys(d.moves || {})).filter((id, i, a) => a.indexOf(id) === i && d.moves[id]);
  return ids.map((id) => moveText(d.moves[id])).filter(Boolean);
}
/** 被动关键词 → [{ name, text }]（来自 core.KEYWORDS，缺词跳过，不把键名给玩家）。 */
export function passivesOf(d) {
  return ((d && d.passives) || []).filter((k, i, a) => a.indexOf(k) === i && core.KEYWORDS[k]).map((k) => ({ key: k, name: core.KEYWORDS[k].name, text: core.KEYWORDS[k].text }));
}

/** 敌人键 → 第几幕（出现在的第一个非异变遭遇；缺省第一幕）。 */
function actMap() {
  const m = {};
  for (const id in core.ENCOUNTERS) {
    const E = core.ENCOUNTERS[id];
    if (!E || (E.pool && String(E.pool).startsWith('anomaly'))) continue;
    const a = E.act || 1;
    for (const [k] of (E.list || []).concat(E.phase2List || [], E.phase3List || [])) if (m[k] == null || a < m[k]) m[k] = a;
  }
  return m;
}

/** 出现在哪些遭遇：[{ id, name, keys（同场敌人键，按站位顺序，不含部件）}]，按表顺序；不含异变遭遇与首领战。 */
function encsOf(k) {
  const out = [];
  for (const id in core.ENCOUNTERS) {
    const E = core.ENCOUNTERS[id];
    if (!E || E.tier === 'boss' || (E.pool && String(E.pool).startsWith('anomaly'))) continue;
    if (E.list.some(([x]) => x === k)) out.push({ id, name: E.name, keys: E.list.map(([x]) => x).filter((x) => core.ENEMIES[x] && !core.ENEMIES[x].part) });
  }
  return out;
}

let BOOK = null;
/**
 * 全部敌人条目（缓存；数据是常量）。返回 { entries: [条目…], byId, byAct: { 1: { normal: [], elite: [], boss: [] }, … } }。
 * 条目 = { id, act, tier, name, keys（算"见过 / 击败"的敌人键）, art（立像键）, moves: [摘要…], passives,
 *          phases（首领：[{ n, name, keys, art, arts, moves, note }]；阶段二换造型的立像键 = <键>_p2，没有这张图时界面退回阶段一）,
 *          subs: [{ key, name, looks, mech, strong: { key, name } | null }], hint（首领遭遇的一句提示）, encs（出没的遭遇 [{ id, name, keys }]） }
 */
export function enemyBook() {
  if (BOOK) return BOOK;
  const EN = core.ENEMIES, acts = actMap(), entries = [];
  // 普通 / 精英：每个敌人键一条（不是亚种、不是部件、出现在某个遭遇里）
  for (const k in EN) {
    const d = EN[k];
    if (!d || d.sub || d.part || d.boss || acts[k] == null) continue;
    const subs = (core.SUB_BY_BASE[k] || []).filter((s) => EN[s.key]).map((s) => {
      const sk = core.strongKeyOf(s.key);
      return { key: s.key, name: s.name, looks: s.looks, mech: s.mech, strong: EN[sk] ? { key: sk, name: EN[sk].name } : null };
    });
    entries.push({ id: k, act: acts[k], tier: d.elite ? 'elite' : 'normal', name: d.name, keys: [k], art: k, moves: loopText(d, d.loop), passives: passivesOf(d), phases: null, subs, hint: '', encs: encsOf(k) });
  }
  // 首领：每个首领遭遇一条
  for (const id in core.ENCOUNTERS) {
    const E = core.ENCOUNTERS[id];
    if (!E || E.tier !== 'boss') continue;
    const keys = E.list.map(([k]) => k).filter((k) => EN[k] && !EN[k].part);
    if (!keys.length) continue;
    const d0 = EN[keys[0]];
    const p1moves = keys.length > 1 ? keys.flatMap((k) => loopText(EN[k], EN[k].loop).map((t) => `${EN[k].name}：${t}`)) : loopText(d0, d0.loop);
    const p1pass = keys.flatMap((k) => passivesOf(EN[k])).filter((p, i, a) => a.findIndex((x) => x.key === p.key) === i);
    const phases = [{ n: 1, name: keys.map((k) => EN[k].name).join(' · '), keys, art: keys[0], arts: keys.slice(), moves: p1moves, note: '' }];
    // 后续阶段：遭遇的 phase2List / phase3List（换一个敌人，如合衡、纬·维迦、经纬之心），否则同一个敌人的 phase2（换招式表；换造型的立像键 = <键>_p2）
    for (const n of [2, 3]) {
      const pk = (E['phase' + n + 'List'] || []).map(([k]) => k).filter((k) => EN[k]);
      if (pk.length) {
        const dn = EN[pk[0]];
        phases.push({ n, name: dn.name, keys: pk, art: pk[0], arts: pk.slice(), moves: loopText(dn, dn.loop), note: boardNote(dn), passives: passivesOf(dn) });
      } else if (n === 2 && d0.phase2) {
        phases.push({ n: 2, name: d0.name, keys: [keys[0]], art: keys[0] + '_p2', arts: [keys[0] + '_p2'], moves: loopText(d0, d0.phase2.loop), note: boardNote(d0) });
      }
    }
    entries.push({ id: 'boss:' + id, act: E.act || 1, tier: 'boss', name: E.name, keys, art: keys[0], moves: phases[0].moves, passives: p1pass, phases, subs: [], hint: E.hint || '', encs: [] });
  }
  const byId = {}, byAct = {};
  for (const a of CX_ACTS) byAct[a] = { normal: [], elite: [], boss: [] };
  for (const e of entries) { byId[e.id] = e; if (byAct[e.act]) byAct[e.act][e.tier].push(e); }
  BOOK = Object.freeze({ entries: Object.freeze(entries), byId: Object.freeze(byId), byAct: Object.freeze(byAct) });
  return BOOK;
}
/** 首领阶段二的星位盘一句话（星座盘名 + 合体技名，来自敌人定义的 constellation）。 */
function boardNote(d) {
  const c = d && d.constellation;
  if (!c) return '';
  return `星位盘「${c.name}」${c.combo ? `：攒够连星放合体技「${c.combo.name}」` : ''}`;   // 用词统一 星位盘 / 连星 / 合体技（局内查看岗 2026-11-21）
}

/** 某幕的条目，按 普通 → 精英 → 首领 排（目录条与翻页的顺序）。 */
export function actEntries(act) {
  const g = enemyBook().byAct[act];
  return g ? TIER_ORDER.flatMap((t) => g[t]) : [];
}
/** 条目里一共有几个可录入的敌人（本种 / 首领 1 + 亚种 + 星蚀强化亚种）。 */
export function slotsOf(e) {
  const out = [e.keys[0]];
  for (const s of e.subs) { out.push(s.key); if (s.strong) out.push(s.strong.key); }
  return out;
}
/** 进度：{ got, total }（seen = 见过的敌人键 Set；all = 全解锁预览）。act 缺省 = 全部三幕。 */
export function enemyProgress(seen, act, all) {
  let got = 0, total = 0;
  for (const e of enemyBook().entries) {
    if (act && e.act !== act) continue;
    for (const k of slotsOf(e)) { total++; if (all || seen.has(k)) got++; }
  }
  return { got, total };
}
/** 条目本身（本种 / 首领）见过没有：首领遭遇任何一个成员见过就算。 */
export const entrySeen = (e, seen, all) => !!(all || e.keys.some((k) => seen.has(k)));
/** 击败次数：本种 / 首领取第一个成员（守门者·衡 = 日衡）的次数。kills = { 键: 次数 }。见过但旧存档没有次数时按 1 算。 */
export function killsOf(key, kills, seen) {
  const n = kills && kills[key] > 0 ? kills[key] | 0 : 0;
  return n || (seen && seen.has(key) ? 1 : 0);
}
/** 亚种进遭遇的一句话（编排表 SUB_PLAN 优先，没有表的幕用 SUB_RULES 的概率口径）：星录亚种一节的小字。 */
export function subNote(act) {
  const P = core.SUB_PLAN[act];
  if (P) return `本幕第 ${P.from} 场普通战起，每场混编 ${P.mix} 只亚种`;
  const R = core.SUB_RULES[act];
  return R ? `本幕第 ${R.from} 场普通战起，每场约 ${Math.round(R.p * 100)}% 换入一只亚种` : '';
}
/** 星蚀强化亚种的一句话（数值从 core.STRONG 现算）。 */
export function strongNote() { return `星蚀强化：生命 +${Math.round((core.STRONG.hp - 1) * 100)}%，头顶星蚀环；出现在星蚀之夜、蚀光裂隙与进阶「星蚀」`; }
