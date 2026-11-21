/* 出牌顺序提示（只在教学关卡：新存档首局的引导战；新手教学岗 2026-11-21，制作人需求）。
 * - 手牌上方一枚小标签："起手"（布置：刻印 / 盖伏星 / 挺身）或"收尾"（兑现：引爆 / 回响 / 吃搭档星痕加成）。
 * - 搭档已经在目标身上留了星痕、这张牌现在打出去能吃到加成 → 牌外缘一圈柔光 + 标签"现在出最划算"。
 *   判定只读规则核心的预览分解（selectors.preview 的 det / parts：引爆、群体引爆、"目标有搭档星痕"加成），不另写结算逻辑。
 * - 起手 / 收尾的归类读卡表的关键词（core 现算的 kw：mark / det / echo / trap / taunt）与"读搭档星痕"字段，不手写卡名。
 * - 标签放在卡牌上沿之外（卡面禁区一个都不压：费用章、双人徽、封印钮、星座徽都在卡面内），被悬停 / 选中放大的那张收起标签。
 * - 一次性动画（出现时淡入一次），不常驻；联机只算本机座位的手牌。 */
import * as core from '../core/index.js';

const GLOW_K = new Set(['det', 'detAoe', 'pmark']);   // 预览分解里"吃搭档星痕"的几项（engine 的 bd parts：引爆 / 群体引爆 / 目标有搭档星痕）
const CARD_W = 168;

/** 一张牌归哪类：'finish'（兑现）/ 'setup'（布置）/ null。只读卡表字段（core 现算的 kw）。 */
export function orderKind(id) {
  const c = core.CARDS[id];
  if (!c) return null;
  const kw = Array.isArray(c.kw) ? c.kw : [];
  if (kw.includes('det') || kw.includes('echo') || c.plusIfPartnerMark || c.plusHitIfMarked) return 'finish';
  if (c.trap || c.taunt || kw.includes('taunt') || kw.includes('mark')) return 'setup';
  return null;
}

/** 这张牌现在打出去能不能吃到搭档星痕的加成：在每个合法敌人目标上跑一次规则预览，看分解里有没有引爆 / 搭档星痕加成。
 *  返回 { glow, target, gain }。rules = core.selectors（同一套结算）。 */
export function cashNow(S, pid, uid, rules) {
  const R = rules || core.selectors;
  if (!R.canPlay(S, pid, uid).ok) return { glow: false, target: null, gain: 0 };
  const t = R.cardTargets(S, pid, uid);
  const refs = t.kind === 'enemy' ? t.refs : t.kind === 'allEnemies' ? [null] : [];
  let best = { glow: false, target: null, gain: 0 };
  for (const ref of refs) {
    const pv = R.preview(S, { type: 'playCard', pid, uid, target: ref });
    for (const k of Object.keys(pv || {})) {
      const o = pv[k];
      if (!o || k === 'p1' || k === 'p2') continue;
      let gain = 0;
      for (const p of o.parts || []) if (GLOW_K.has(p.k)) gain += p.v;
      if (!gain && o.det > 0) gain = o.det;
      if (gain > best.gain) best = { glow: true, target: ref || k, gain };
    }
  }
  return best;
}

/** 整手牌的提示：[{uid, id, kind, glow, target}]。 */
export function classifyHand(S, pid, rules) {
  const P = S && S.players && S.players[pid];
  if (!P || P.down) return [];
  return (P.hand || []).map((c) => {
    const kind = orderKind(c.id);
    const cash = kind || core.CARDS[c.id] ? cashNow(S, pid, c.uid, rules) : { glow: false };
    return { uid: c.uid, id: c.id, kind: cash.glow ? 'finish' : kind, glow: !!cash.glow, target: cash.target || null };
  });
}

/** 显示层：挂在教学层里，按 uid 复用元素；只在值变化时写。 */
export function createOrderHints(layer, doc) {
  const els = new Map();   // uid → {tag, glow, key}
  const stats = { writes: 0 };
  const box = doc.createElement('div');
  box.className = 'tu-order';
  box.setAttribute('data-ts', 'orderHints');
  layer.appendChild(box);
  function mk(uid) {
    const tag = doc.createElement('div'); tag.className = 'tu-otag'; tag.setAttribute('data-ts', 'orderTag'); tag.setAttribute('data-uid', uid);
    const glow = doc.createElement('div'); glow.className = 'tu-oglow'; glow.setAttribute('data-ts', 'orderGlow'); glow.setAttribute('data-uid', uid); glow.hidden = true;
    box.appendChild(glow); box.appendChild(tag);
    const rec = { tag, glow, key: '', pos: '', gpos: '' };
    els.set(uid, rec);
    if (typeof tag.animate === 'function') tag.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
    return rec;
  }
  /** list = classifyHand 的结果；rectOf(uid) → 卡牌矩形（设计坐标）或 null；hot(uid) = 这张正被悬停 / 选中放大。 */
  function paint(list, rectOf, hot) {
    const keep = new Set();
    for (const h of list) {
      if (!h.kind) continue;
      const r = rectOf(h.uid);
      if (!r) continue;
      keep.add(h.uid);
      const rec = els.get(h.uid) || mk(h.uid);
      const key = h.kind + (h.glow ? '!' : '');
      if (rec.key !== key) {
        rec.key = key;
        rec.tag.textContent = h.glow ? '现在出最划算' : h.kind === 'finish' ? '收尾' : '起手';
        rec.tag.setAttribute('data-k', h.kind); rec.tag.toggleAttribute ? rec.tag.toggleAttribute('data-glow', !!h.glow) : (h.glow ? rec.tag.setAttribute('data-glow', '') : rec.tag.removeAttribute('data-glow'));
        rec.glow.hidden = !h.glow;
        if (h.glow && typeof rec.glow.animate === 'function') rec.glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
        stats.writes++;
      }
      const isHot = !!(hot && hot(h.uid));
      // 标签：居中贴在卡牌上沿，底边只压进口沿 4px（卡面禁区——费用章、双人徽、封印钮、星座徽——都在 12px 以下）；
      // 不再往上抬：上方 ≈ 20px 处是前排血条与敌人血条（坑：手牌上方那条缝很窄）
      const top = Math.round(r.y + 4 * (r.w / CARD_W));
      const pos = isHot ? 'hide' : `${Math.round(r.x + r.w * 0.5)},${top}`;
      if (pos !== rec.pos) {
        rec.pos = pos;
        rec.tag.hidden = isHot;
        if (!isHot) rec.tag.style.transform = `translate(${Math.round(r.x + r.w * 0.5)}px,${top}px) translate(-50%,-100%)`;
        stats.writes++;
      }
      const gpos = isHot || !h.glow ? 'hide' : `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`;
      if (gpos !== rec.gpos) {
        rec.gpos = gpos;
        rec.glow.hidden = gpos === 'hide';
        if (gpos !== 'hide') { rec.glow.style.transform = `translate(${Math.round(r.x - 3)}px,${Math.round(r.y - 3)}px)`; rec.glow.style.width = Math.round(r.w + 6) + 'px'; rec.glow.style.height = Math.round(r.h + 6) + 'px'; }
        stats.writes++;
      }
    }
    for (const [uid, rec] of els) if (!keep.has(uid)) { rec.tag.remove ? rec.tag.remove() : box.removeChild(rec.tag); rec.glow.remove ? rec.glow.remove() : box.removeChild(rec.glow); els.delete(uid); stats.writes++; }
  }
  function show(on) { if (box.hidden === !on) return; box.hidden = !on; stats.writes++; }
  function clear() { for (const [, rec] of els) { if (rec.tag.parentNode) rec.tag.parentNode.removeChild(rec.tag); if (rec.glow.parentNode) rec.glow.parentNode.removeChild(rec.glow); } els.clear(); }
  return { paint, show, clear, stats, count: () => els.size, el: box };
}
