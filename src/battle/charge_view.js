/* 敌人蓄力技的显示口径（战斗视觉岗 2026-11-22，制作人"蓄力技要突出：什么时候放、打多少打谁、什么时候能打断、怎么打断"）。
 * 只读，规则单一来源 = core 的 selectors.interruptInfo（主数值岗 v1.8 统一打断）：
 *   - 所有 ✦ 蓄力招都能被"伤害阈值"打断：阈值 = 招式写的 breakAt，没写的 = 当前阶段最大生命 × RULES.chargeBreak[档]（首领 15% / 精英 30% / 普通 50%，向上取整）；
 *     只算这一招作为当前意图的那个玩家回合里的攻击、引爆、反击、伏星伤害（被格挡的也算）；打断 = 这一招作废、敌人失衡（不出手，循环前进一步）。
 *   - 合体技「星锁」是特殊打断，对所有招式都有效（首领有星位盘、合体技已解锁、配色偏星锁时）。
 *   - 原有的减半条件照旧（星盾、伏星、两半各受、标记、计数、连星压制、冰甲 / 雪牙…）。
 *   - 不做多回合读条："下一招"预告取 interruptInfo.next（有条件换招的敌人为 null → 不预告）。
 * 规则缺口与界面说明：doc/twin-spire/dev/蓄力技界面_v1.md。 */
import { ENEMIES, KEYWORDS } from '../core/index.js';
import { comboKindOf, comboAtOf } from '../core/constellation.js';
import { breakAtOf } from '../core/engine.js';   // 打断阈值单一来源（只读）："下一招"预告时用它算阈值，出手轮取 interruptInfo

/** 招式算不算"蓄力技"（意图上带 ✦ 的那一类；和 core intentView 的 charged 同口径，没有 interruptInfo 时兜底用）。 */
export const isCharge = (m) => !!(m && (m.charged || m.breakAt || m.halveIfShieldBroken || m.halveIfBothHit));
/** 预告窗口：最多提前几轮敌方回合显示"蓄力中"（= interruptInfo.next.in）。 */
export const CHARGE_AHEAD = 2;

/**
 * 某只敌人的蓄力信息；没有在窗口里的蓄力技（或已失衡）返回 null。
 * @param rules  控制器的 rules（selectors）；要有 interruptInfo
 * @returns {{ n, move, label, dmg, hits, target, cands, est, conds: Array<{kind:'break'|'daze'|'halve', text, cur?, need?, ok, prog?, when?}>, can, ii }}
 *   n = 几轮敌方回合后出手（1 = 这一轮；2 = 下一招）；dmg / target 在 n = 1 时是意图上现算的数（含力量 / 虚弱 / 易伤），n = 2 时为招式表基础值（est）。
 */
export function chargeOf(S, e, rules) {
  if (!S || !e || !e.alive) return null;
  const d = ENEMIES[e.key];
  if (!d || !d.moves) return null;
  const ii = rules && typeof rules.interruptInfo === 'function' ? rules.interruptInfo(S, e.id) : null;
  if (e.intent?.frozen || ii?.dazed) return null;
  const iv = e.intent;
  let n = 0, id = null;
  if (ii) {
    if (ii.charged && e.intentId) { n = 1; id = e.intentId; }
    else if (ii.next && ii.next.charged) { n = ii.next.in || 2; id = ii.next.move; }
  } else if (iv && iv.charged && d.moves[iv.move]) { n = 1; id = iv.move; }   // 没有 interruptInfo（旧接口 / 单测桩）：只认当前意图
  if (!n || !d.moves[id]) return null;
  const m = d.moves[id], now = n === 1;
  const out = { n, move: id, label: m.label || '', dmg: 0, hits: 1, target: null, cands: null, est: !now, conds: [], can: false, ii };
  if (now && iv) { out.dmg = iv.dmg | 0; out.hits = iv.hits || 1; out.target = iv.target || null; out.cands = iv.cands || null; }
  else {
    out.dmg = (m.dmg | 0) + (m.dmg ? e.str | 0 : 0); out.hits = m.hits || 1;
    // 提前一轮：横扫 = 两人；锁定类 = 已锁定 / 这一轮要锁定的那个人（哨兵：锁定射击 → 核心光炮）；其余出手前才定
    out.target = m.target === 'all' ? 'both' : m.target === 'locked' ? (e.lock || (iv && (iv.target === 'p1' || iv.target === 'p2') ? iv.target : null)) : null;
  }
  const way = (k) => (now && ii && ii.ways ? ii.ways.find((w) => w.kind === k) : null);
  // —— 打断 ①：伤害阈值（所有蓄力招）——
  const wd = way('damage'), need = wd ? wd.need : breakAtOf(S, e, m);
  if (need > 0) {
    const cur = wd ? Math.min(wd.progress | 0, need) : 0;
    out.conds.push({ kind: 'break', text: `一个玩家回合里对它造成 ≥ ${need} 伤害（攻击、引爆、反击、伏星，被格挡的也算）→ 打断：这一招作废、它失衡`, cur, need, ok: cur >= need, now, when: now ? '本回合' : '它蓄力出手的那一回合' });
    if (now) out.can = true;
  }
  // —— 打断 ②：合体技「星锁」（特殊打断，对所有招式有效）——
  const st = S.const;
  if (st && st.eid === e.id && S.rules && S.rules.comboKinds && S.rules.comboKinds.lock && S.rules.comboKinds.lock.daze && d.constellation && d.constellation.combo) {
    const kind = comboKindOf(S, st), lockName = S.rules.comboKinds.lock.name || '星锁';
    const needC = comboAtOf(S, d.constellation), state = way('lock') ? 'ready' : st.used ? 'used' : !st.unlocked ? 'locked' : kind === 'lock' && !ii ? 'ready' : 'lean';
    const L = S.rules.comboLean || {}, seat = Object.keys(L).find((k) => L[k] === 'lock'), who = seat && S.players[seat] ? S.players[seat].name : '';
    const prog = state === 'ready' ? `合体技已就绪、偏向「${lockName}」：现在两人按下就能打断`
      : state === 'lean' ? `合体技已解锁，但现在按下放的不是「${lockName}」：本场连星里${who ? who + '那一色' : '偏向它的那一色'}要多 ${S.rules.ward ? S.rules.ward.lean : 2} 颗以上`
        : state === 'used' ? '本场合体技已用过' : `连星 ${st.formed | 0}/${needC}，解锁合体技后可用`;
    out.conds.push({ kind: 'daze', text: `合体技「${lockName}」必定打断（这一招作废、它失衡）`, ok: state === 'ready', cur: Math.min(st.formed | 0, needC), need: needC, state, prog, when: now ? '本回合' : '它出手前' });
    if (now) out.can = true;
  }
  // —— 减半（不是打断）——
  if (m.halveIfShieldBroken) { const ws = way('shield'); out.conds.push({ kind: 'halve', text: '先把它的格挡打光（击破星盾）→ 这一招伤害减半', ok: !!(ws ? ws.broken : e.shieldBroken), left: ws ? ws.need : e.block | 0 }); }
  if (m.halveIfBothHit) {
    const sib = S.enemies.find((x) => x.alive && x.key === d.pairWith), a = e.tdmg | 0, b = sib ? sib.tdmg | 0 : m.halveIfBothHit;
    out.conds.push({ kind: 'halve', text: `本回合两半各受到 ≥ ${m.halveIfBothHit} 伤害 → 减半`, cur: Math.min(a, b), need: m.halveIfBothHit, ok: a >= m.halveIfBothHit && b >= m.halveIfBothHit });
  }
  if (m.halveIfAtLeast) { const c = e[m.halveIfAtLeast.key] | 0; out.conds.push({ kind: 'halve', text: kwText(m.extra) || `达成 ${m.halveIfAtLeast.n} 次 → 减半`, cur: Math.min(c, m.halveIfAtLeast.n), need: m.halveIfAtLeast.n, ok: c >= m.halveIfAtLeast.n }); }
  if (m.halveIfFlag) out.conds.push({ kind: 'halve', text: kwText(m.extra) || '达成条件 → 减半', ok: !!e[m.halveIfFlag] });
  if (m.halveIfTrapped) out.conds.push({ kind: 'halve', text: '被打的人身前盖着伏星 → 减半', ok: now && (out.target === 'p1' || out.target === 'p2') && trapped(S.players[out.target]) });
  if (m.halveIfSuppressed) out.conds.push({ kind: 'halve', text: '星位盘连成连星（压制）→ 减半', ok: (e.suppressed | 0) > 0 });
  for (const k of m.extra || []) if (/^(armorHalf|fangHalf|examNod)$/.test(k) && KEYWORDS[k]) out.conds.push({ kind: 'halve', text: KEYWORDS[k].text, ok: false, kw: k });
  return out;
}

function kwText(extra) {
  for (const k of extra || []) { const w = KEYWORDS[k]; if (w && /减半|取消|打断/.test(w.text)) return w.text; }
  return '';
}
const trapped = (p) => !!(p && p.traps && p.traps.some((t) => t));

/** 浮窗 / 意图牌用的一句话进度："再造成 12 伤害即可打断"之类；没有可量化进度返回 ''。 */
export function condProgress(c) {
  if (c.kind === 'break') return c.ok ? '已打断' : c.now === false ? `到时候一个回合里打出 ${c.need} 伤害` : `再造成 ${c.need - c.cur} 伤害即可打断`;
  if (c.kind === 'daze') return c.prog || '';
  if (c.left != null && !c.ok) return c.left > 0 ? `还剩 ${c.left} 格挡` : '格挡已空';
  if (c.need != null) return c.ok ? '已减半' : `${c.cur}/${c.need}`;
  return c.ok ? '已减半' : '';
}
