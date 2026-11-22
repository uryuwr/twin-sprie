/* cards 模块 · 选目标的判定与文案（纯函数，不碰 DOM；node 单测见 _test/cards.test.mjs）。
 * 能不能打、目标合不合法一律以 selectors（canPlay / cardTargets / check）为准，这里只做"界面上点了什么 → 该发什么指令"的映射，
 * 不在界面里另算一套规则（UI设计/坑.md #44、#45）：拒绝原因由调用方传进来的 deny(target) 给（= selectors.check 拼好的指令），
 * 预估标签只格式化 selectors.preview 的结果。拒绝文案只用 contracts.REJECT_TEXT；本文件只放操作提示文案。 */

import { CMD, REJECT } from '../contracts.js';
import { refOwner, isTrapRef, other } from '../shared.js';

/** 界面提示文案（唯一一份；{name} {n} 为占位）。 */
export const TEXT = Object.freeze({
  hintEnemy: '点敌人出牌 · 再点此牌打{name}',
  hintPlayer: '点角色出牌 · 再点此牌给自己',
  hintNone: '再点此牌或拖进战场打出',
  hintAll: '再点此牌或拖进战场打出 · 全体敌人',
  trapSelf: '盖给自己',
  trapMate: '盖给{name}',
  tagLethal: '击败',
  tagBlocked: '格挡 {n}',
  tagMark: '星痕 +{n}',
  tagDouse: '熄灭 {n} 盏灯',   // 千灯（第二幕首领岗 2026-11-21）：preview.douse
  tagPull: '拉回 {n} 层拖拽',   // 千须（第三幕首领岗 2026-11-21）：preview.pull
  tagDet: '引爆 {n} 层',
  tagBlockGain: '+{n} 格挡',
  tagTrap: '盖在{name}身前',
  trapLeft: '还能等 {n} 个敌方回合 · 之后兜底翻开',
  trapLast: '下个己方回合开始时兜底翻开',
  trapEnemyTurn: '这个敌方回合开始时翻开',
  // v1.9 开局兑现（CORE_REV 25：trapView.dawnShort / both / fired 接进悬停卡上方这一行）
  trapDawn: '没被触发 → 下回合开局：{fx}',
  trapDawnOnly: '下回合开局兑现：{fx}',
  trapBoth: '兼得 · 触发了也在下回合开局：{fx}',
  trapFired: '已触发 · 下回合开局还有：{fx}',   // 「敌方回合开始时」类伏星（菲尔 v2 预判射击）：必定触发、没有兜底
  prep: '预备中',
  cancel: '取消',   // 屏幕上的"取消"按钮（= Esc；选中牌 / 瞄准 / 选伏星位 / 星魂之助选敌时出现，零碎交互岗 2026-11-21）
  starter: '起始牌',
  duo: '双人卡',
});

/** 需要点目标的牌型（cardTargets.kind）。 */
const TARGETED = { enemy: 1, player: 1, trapOwner: 1 };

export function isTargeted(kind) { return TARGETED[kind] === 1; }

/** 伏星悬停卡上方那一行（selectors.trapView 的结果 → 文案）。纯函数：只读 tv，不另算。
 *  开局兑现类（tv.dawn）：已触发的兼得 → 只等开局；兼得 → 触发了也兑现；二选一 → 没被触发才兑现；when 'dawn'（架势）→ 只在开局兑现。 */
export function trapNoteText(tv) {
  if (!tv) return '';
  const fx = tv.dawnShort || tv.dawn || '';
  if (tv.dawn && tv.fired) return fmt(TEXT.trapFired, { fx });
  if (tv.dawn && (tv.when === 'dawn' || tv.when === 'never')) return fmt(TEXT.trapDawnOnly, { fx });   // 架势 / 破晓星约：不会被触发，只在开局兑现
  if (tv.dawn && tv.both) return (tv.when === 'enemyTurn' ? TEXT.trapEnemyTurn + ' · ' : '') + fmt(TEXT.trapBoth, { fx });
  if (tv.dawn) return fmt(TEXT.trapDawn, { fx });
  return tv.when === 'enemyTurn' ? TEXT.trapEnemyTurn : tv.left > 0 ? fmt(TEXT.trapLeft, { n: tv.left }) : TEXT.trapLast;
}

export function fmt(t, v) {
  return t.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? String(v[k]) : ''));
}

/* refOwner / isTrapRef / 搭档：共用工具（src/battle/shared.js，唯一一份），这里转出去保持旧的导入路径 */
export const partnerOf = other;
export { refOwner, isTrapRef };

/** 把指针下的东西换成这类牌的目标：伏星位当作它所在的角色（盖伏星 / 任选一名角色都接受点立牌）。 */
export function mapRef(kind, ref) {
  if (ref == null) return null;
  if (kind === 'player' || kind === 'trapOwner') return refOwner(ref) || ref;
  return ref;
}

/** 合法就返回换算后的目标，否则 null。 */
export function legalRef(kind, ref, refs) {
  const m = mapRef(kind, ref);
  if (m == null || !refs) return null;
  return refs.indexOf(m) >= 0 ? m : null;
}

/**
 * "再点同一张牌"的默认目标。
 *   enemy：按生成顺序第一个活着的合法敌人；player / trapOwner：自己优先，不行再搭档；其余（无目标）：null。
 * 需要目标却没有合法目标时返回 undefined。
 */
export function defaultTarget(state, pid, kind, refs) {
  if (!isTargeted(kind)) return null;
  refs = refs || [];
  if (kind === 'enemy') {
    const es = state && state.enemies ? state.enemies : [];
    for (let i = 0; i < es.length; i++) if (es[i].alive && refs.indexOf(es[i].id) >= 0) return es[i].id;
    return refs.length ? refs[0] : undefined;
  }
  if (refs.indexOf(pid) >= 0) return pid;
  return refs.length ? refs[0] : undefined;
}

/** 拒绝原因：调用方给的 deny(target)（= selectors.check 拼好的指令的真原因）；没给时只能说"目标无效"。 */
function denyOf(o, target) {
  const r = typeof o.deny === 'function' ? o.deny(target) : null;
  return r || REJECT.TARGET;
}

/** 组指令：伏星牌 setTrap{owner}，其余 playCard{target}（不需要目标时 target 必须是 null，契约 §5.2）。 */
export function buildCmd(pid, uid, kind, target) {
  if (kind === 'trapOwner') return { type: CMD.SET_TRAP, pid: pid, uid: uid, owner: target };
  return { type: CMD.PLAY_CARD, pid: pid, uid: uid, target: isTargeted(kind) ? target : null };
}

/**
 * 点了手里的一张牌（没有拖动）。
 * @param {Object} o  { selected: 这张是否已选中, pending: 这张是否在等回包 / 排队, can: canPlay 结果, kind, refs, state, pid,
 *                      deny?: (target) => 拒绝原因（selectors.check 的真原因）}
 * @returns {{act: 'ignore'|'deny'|'select'|'play', reason?: string, target?: string|null}}
 */
export function decideClick(o) {
  if (o.pending) return { act: 'ignore' };
  if (!o.can || !o.can.ok) return { act: 'deny', reason: (o.can && o.can.reason) || REJECT.BAD_CMD };
  if (!o.selected) return { act: 'select' };
  const t = defaultTarget(o.state, o.pid, o.kind, o.refs);
  // 没有合法目标：拿"本来会打谁"去问 core（伏星问自己：位满了 → trapFull，自己是星魂 → target）
  if (t === undefined) return { act: 'deny', reason: denyOf(o, o.kind === 'trapOwner' || o.kind === 'player' ? o.pid : null) };
  return { act: 'play', target: t };
}

/**
 * 有选中牌时点了战场上的东西（stage 的 UI.PICK）。
 * @param {Object} o  { kind, refs, ref, button, state, deny?: (target) => 拒绝原因 }
 */
export function decidePick(o) {
  if (o.button === 2) return { act: 'cancel' };
  if (!isTargeted(o.kind)) return { act: 'play', target: null };   // 无目标牌：点战场任意处 = 打出
  if (o.ref == null) return { act: 'ignore' };
  const t = legalRef(o.kind, o.ref, o.refs);
  if (t != null) return { act: 'play', target: t };
  return { act: 'deny', reason: denyOf(o, mapRef(o.kind, o.ref)) };
}

/** 选中后牌上方的提示。 */
export function hintText(kind, state, pid, refs) {
  if (kind === 'enemy') {
    const t = defaultTarget(state, pid, kind, refs);
    let name = '';
    if (t && state && state.enemies) for (let i = 0; i < state.enemies.length; i++) if (state.enemies[i].id === t) name = state.enemies[i].name || '';
    return fmt(TEXT.hintEnemy, { name: name });
  }
  if (kind === 'player') return TEXT.hintPlayer;
  if (kind === 'allEnemies') return TEXT.hintAll;
  return TEXT.hintNone;
}

/**
 * 瞄准时贴在目标上的效果预估：main 是大字（预计扣血 / 获得格挡），sub 是小字（击败、被格挡、引爆层数、星痕层数）。
 * 全部来自 vm.aim.preview（core 用 clone + apply 算，预览 = 结算；det / markGain 由 core 汇总），这里只格式化，
 * 不按卡定义和星痕层数另算（上限、每回合引爆 4 次、不配合组都由 core 决定）。busy 时 preview 为 null → 只剩空标签。
 * @param {Object} o  { kind, target, pv, state }
 */
export function previewTag(o) {
  const out = { main: '', sub: '', calc: '' };   // calc：core 给的来源算式（v1.4.1，preview.calc / blockCalc），这里只透传
  if (!o.target) return out;
  const p = o.pv ? o.pv[o.target] : null;
  const parts = [];
  if (o.kind === 'enemy') {
    if (p) {
      out.main = p.hpLoss > 0 ? '−' + p.hpLoss : '0';
      if (p.calc) out.calc = p.calc;
      if (p.lethal) parts.push(TEXT.tagLethal);
      if (p.blocked > 0) parts.push(fmt(TEXT.tagBlocked, { n: p.blocked }));
      if (p.det > 0) parts.push(fmt(TEXT.tagDet, { n: p.det }));
      if (p.markGain > 0) parts.push(fmt(TEXT.tagMark, { n: p.markGain }));
      if (p.douse > 0) parts.push(fmt(TEXT.tagDouse, { n: p.douse }));
    }
  } else if (o.kind === 'player') {
    if (p && p.blockGain > 0) { out.main = fmt(TEXT.tagBlockGain, { n: p.blockGain }); if (p.blockCalc) out.calc = p.blockCalc; }
    if (p && p.pull > 0) parts.push(fmt(TEXT.tagPull, { n: p.pull }));
  } else if (o.kind === 'trapOwner') {
    const P = o.state && o.state.players ? o.state.players[o.target] : null;
    parts.push(fmt(TEXT.tagTrap, { name: P ? P.name || '' : '' }));
  }
  out.sub = parts.join(' · ');
  return out;
}

/**
 * 群攻牌（cardTargets.kind = allEnemies）的逐个敌人预估：preview 里每个活着、真的受到影响（伤害 / 引爆 / 刻印 / 击败 / 熄灯）的敌人各一枚，
 * 格式与单体完全相同（previewTag kind 'enemy'：扣血大字 + 击败 / 格挡 / 引爆 / 星痕小字 + core 的算式，含易伤、格挡、刻印加成）。
 * 顺序 = 生成顺序。只格式化 o.pv（= selectors.preview），不另算。
 * @param {Object} o  { pv, state }
 * @returns {{ref: string, main: string, sub: string, calc: string}[]}
 */
export function aoeTags(o) {
  const out = [];
  const es = o && o.pv && o.state ? o.state.enemies : null;
  if (!es) return out;
  for (const e of es) {
    const p = e && e.alive ? o.pv[e.id] : null;
    if (!p || !(p.dmg > 0 || p.det > 0 || p.markGain > 0 || p.lethal || p.douse > 0)) continue;
    const t = previewTag({ kind: 'enemy', target: e.id, pv: o.pv, state: o.state });
    if (t.main || t.sub) out.push({ ref: e.id, main: t.main, sub: t.sub, calc: t.calc });
  }
  return out;
}
