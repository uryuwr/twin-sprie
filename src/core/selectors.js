/* 只读查询（契约 contracts.js §5 Selectors）：纯函数，不改 state、不推进 rng。界面要"预览规则结果"一律调这里（UI设计/坑.md #44）。
 * 显示类（只读显示字段，任何时候都能对呈现状态 vm.state 调）：
 *   canPlay cardTargets cardView intentOf statusList incoming trapGuard soulOptions canRevive pile keyword passives trapView
 * 结算类（读规则内部数据，只在空闲时调，此时呈现状态 = 真状态）：check preview */
import { PIDS, REJECT } from '../battle/contracts.js';
import { apply, validate, checkCardBase, checkRevive, defOf, cardOf, targetKind, cardType, cardFx, costOf, sheathCostOf, checkSheath, checkUnsheathBase, reviveCostOf, trapSelfOk, relicNum, relicsOf, powerSum, actHpOf, burnCapOf, ammoCapOf, iceCap, isFrostRouteCard, isBossEnemy, breakAtOf, isCharged, checkOf, isCheckMove } from './engine.js';
import { clone } from './serial.js';
import { KEYWORDS } from './data/keywords.js';
import { ENEMIES } from './data/enemies.js';
import { RELICS } from './data/relics.js';
import { CARDS, CARDS_UP } from './data/cards.js';
import { RULES } from './rules.js';
import { boardView, boardCfg, planLights, chooseSlot, isHidden, comboKindOf, shapeOk, matchCard } from './constellation.js';
import { isDetCard } from './data/cards.js';
import { ITEMS, itemFx } from './data/items.js';   // v1.8 星露

const enemyOf = (s, id) => s.enemies.find((e) => e.id === id) || null;
const unitOf = (s, ref) => (ref === 'p1' || ref === 'p2' ? s.players[ref] : enemyOf(s, ref));
const findInst = (p, uid) => {
  for (const k of ['hand', 'draw', 'discard', 'exhaust', 'powers']) { const c = p[k].find((x) => x.uid === uid); if (c) return c; }
  for (const t of p.traps) if (t && t.uid === uid) return t;
  if (p.sheath && p.sheath.uid === uid) return p.sheath;
  return null;
};
/** uid 或卡 id → 卡定义（uid 在两人的所有牌堆与伏星位里找）。 */
function defByUidOrId(s, pid, uidOrId) {
  const d = defOf(s, uidOrId);
  if (d) return d;
  const order = pid === 'p2' ? ['p2', 'p1'] : ['p1', 'p2'];
  for (const k of order) { const c = findInst(s.players[k], uidOrId); if (c) return defOf(s, c.id); }
  for (const k of PIDS) for (const t of s.players[k].traps) if (t && t.uid === uidOrId) return defOf(s, t.id);
  return null;
}

/** 不看目标：badCmd → phase → down → ready → notInHand → energy（与 apply 同序）。 */
function canPlay(s, pid, uid) {
  const r = checkCardBase(s, pid, uid) || trapLocked(s, pid, uid);
  return r ? { ok: false, reason: r } : { ok: true };
}
/** 缄之心（第三幕首领遗物）：每场第 1 回合不能盖伏星（与 engine 校验同一条件）。 */
function trapLocked(s, pid, uid) {
  const p = s.players[pid], inst = p.hand.find((c) => c.uid === uid), c = inst ? cardOf(s, inst) : null;
  return c && c.trap && s.turn === 1 && relicNum(s, p, 'noTrapT1') ? REJECT.TRAP_LOCKED : null;
}

/** 可选目标：enemy / allEnemies → 存活敌人；player → 存活角色；self → 自己；
 *  伏星 → 'trapOwner'（存活且有空位的角色），另给 slots：{owner: 将占的伏星位}（= setTrap 的"第一个空位"，界面不另算）。 */
function cardTargets(s, pid, uid) {
  const p = s.players[pid];
  const inst = p ? p.hand.find((c) => c.uid === uid) : null;
  const c = inst ? cardOf(s, inst) : null;
  if (!c) return { kind: 'none', refs: [] };
  const alivePs = PIDS.filter((k) => !s.players[k].down);
  if (c.trap) {
    const n = s.rules.trapSlots, refs = [], slots = {};
    for (const k of alivePs) {
      if (c.target === 'partner' && k === pid) continue;   // 援护：只能盖给搭档
      if (k === pid && !trapSelfOk(s, p)) continue;        // 双生星位：只能盖给搭档
      const t = s.players[k].traps;
      for (let i = 0; i < n; i++) if (!t[i]) { refs.push(k); slots[k] = i; break; }
    }
    return { kind: 'trapOwner', refs, slots };
  }
  const kind = targetKind(c);
  if (kind === 'enemy' || kind === 'allEnemies') return { kind, refs: s.enemies.filter((e) => e.alive).map((e) => e.id) };
  if (kind === 'player') return { kind, refs: alivePs };
  if (kind === 'self') return { kind, refs: [pid] };
  return { kind, refs: [] };
}

function check(s, cmd) {
  const r = validate(s, cmd);
  return r ? { ok: false, reason: r } : { ok: true };
}

/**
 * 预览 = 结算：clone + apply，按事件汇总每个单位的结果（真状态与真随机流都不动）。指令不合法时返回 {}。
 * 每个 ref：dmg / blocked / hpLoss（伤害，格挡前 / 被挡 / 掉血）、lethal（击败 / 倒下）、blockGain（获得格挡）、
 *           det（引爆了几层搭档星痕；没引爆为 0：搭档色 0 层、本回合已满 detPerTurn 次、不配合组都不算）、
 *           markGain（这张牌刻下的星痕层数，cause = card；已到上限时为 0）。
 * 界面的"引爆 N 层 / 星痕 +N"只读这两个字段，不另算（UI设计/坑.md #44）。
 */
function preview(s, cmd) {
  if (validate(s, cmd)) return {};
  const c = clone(s);
  const r = apply(c, cmd, true);
  const out = {};
  const get = (ref) => out[ref] || (out[ref] = { dmg: 0, blocked: 0, hpLoss: 0, lethal: false, blockGain: 0, det: 0, markGain: 0 });
  for (const ev of r.events) {
    if (ev.type === 'damage') { const o = get(ev.target); o.dmg += ev.amount; o.blocked += ev.blocked; o.hpLoss += ev.hpLoss; }
    else if (ev.type === 'death') get(ev.target).lethal = true;
    else if (ev.type === 'down') get(ev.pid).lethal = true;
    else if (ev.type === 'block' && ev.delta > 0) get(ev.target).blockGain += ev.delta;
    else if (ev.type === 'detonate') get(ev.target).det += ev.layers;
    else if (ev.type === 'mark' && ev.cause === 'card' && ev.delta > 0) get(ev.target).markGain += ev.delta;
    else if (ev.type === 'status' && ev.key === 'lamps' && ev.delta < 0) { const o = get(ev.target); o.douse = (o.douse || 0) - ev.delta; }   // 千灯：这张牌熄灭几盏灯（只在发生时才有这个字段）
    else if (ev.type === 'status' && ev.key === 'drag' && ev.delta < 0 && (ev.target === 'p1' || ev.target === 'p2')) { const o = get(ev.target); o.pull = (o.pull || 0) - ev.delta; }   // 千须：这张牌把搭档拉回几层拖拽（只在发生时才有）
  }
  for (const ref of Object.keys(out)) Object.assign(out[ref], calcOf(r.bd || [], ref));
  return out;
}

/** 预览分解（v1.4.1）：把 apply(…, trace) 记下的逐段来源汇总成 parts 与一行算式。
 *  恒等式（tools/fuzz_preview.mjs 校验）：Σ parts.v = dmg；dmg − blocked − overkill = hpLoss；Σ blockParts.v = blockGain。 */
function calcOf(bd, ref) {
  const recs = bd.filter((x) => x.t === 'dmg' && x.target === ref);
  const blks = bd.filter((x) => x.t === 'block' && x.target === ref);
  const res = {};
  if (recs.length) {
    const hi = bd.find((x) => x.t === 'hits' && x.target === ref);
    const groups = [], idx = {};
    let overkill = 0;
    for (const rc of recs) {
      overkill += rc.overkill;
      for (const pt of rc.parts) {
        const key = pt.k + '|' + pt.label;
        let g = idx[key];
        if (!g) { g = idx[key] = { k: pt.k, label: pt.label, v: 0, n: 0, each: pt.v, same: true }; groups.push(g); }
        g.v += pt.v; g.n++; if (pt.v !== g.each) g.same = false;
      }
    }
    const amount = recs.reduce((a, x) => a + x.amount, 0), blocked = recs.reduce((a, x) => a + x.blocked, 0);
    const hpLoss = recs.reduce((a, x) => a + x.hpLoss, 0);
    const seg = (g) => (g.n > 1 && g.same ? `${g.each} × ${g.n}${g.k === 'base' || g.k === 'shell' ? ' 段' : ''}` : `${g.v}`);
    const terms = [];
    for (const g of groups) {
      if (g.k === 'base') {
        let t = seg(g);
        const why = hi && hi.why.length ? hi.why.slice() : [];
        if (hi && g.n < hi.n) why.push(`目标倒下，只打出 ${g.n} / ${hi.n} 段`);
        if (why.length) t += `（${why.join('，')}）`;
        terms.push(t);
      } else if (g.v) terms.push(`${g.v < 0 ? '−' : '+'} ${g.label}` + (g.label.includes('×') ? `（${g.n > 1 && g.same ? `${g.each} × ${g.n} = ` : ''}${Math.abs(g.v)}）` : ` ${g.k === 'weak' || g.k === 'vuln' ? Math.abs(g.v) : g.v < 0 ? -g.v : seg(g)}`));
    }
    const mul = [];
    if (idx['weak|虚弱']) mul.push('虚弱 ×0.75');
    if (idx['vuln|易伤']) mul.push('易伤 ×1.5');
    let text = terms.join(' ').replace(/^\+ /, '') + ` = ${amount}`;
    if (blocked) text += `；格挡挡掉 ${blocked}`;
    if (overkill) text += `；溢出 ${overkill}`;
    if (blocked || overkill) text += `；扣血 ${hpLoss}`;
    if (mul.length) text += `（${mul.join('、')}，每段向下取整）`;
    res.parts = groups.filter((g) => g.v).map((g) => ({ k: g.k, label: g.label, v: g.v, n: g.n }));
    res.overkill = overkill;
    // 只有基础一项、一段、没被格挡也没溢出时算式就是"5 = 5"，不显示（parts 照给）
    res.calc = groups.length === 1 && groups[0].k === 'base' && groups[0].n === 1 && !blocked && !overkill ? '' : text;
  }
  if (blks.length) {
    const groups = [], idx = {};
    for (const b of blks) for (const pt of b.parts) { const key = pt.label; if (!idx[key]) { idx[key] = { label: pt.label, v: 0 }; groups.push(idx[key]); } idx[key].v += pt.v; }
    res.blockParts = groups;
    res.blockCalc = groups.length > 1 ? groups.map((g) => `${g.label} ${g.v}`).join(' + ') + ` = ${groups.reduce((a, g) => a + g.v, 0)} 格挡` : '';
  }
  return res;
}

/* ---------- 卡面文案（从效果字段生成；数字按出牌者当前力量 / 虚弱现算，被修正的数加 class up / down）----------
 * v1.4.1（卡牌与数值岗 2026-11-21）按 design/卡面文案规范_v1.md 重写：
 *   ① 星痕归属一律写明：你的 / 搭档 / 任意（= 任何人的）；"刻印 N" 永远是"N 层你的星痕"（关键词浮窗定义），引爆永远写"搭档星痕"。
 *   ② 量词：每层（星痕或灼烧的层）/ 每段（一次攻击里的一击）/ 每发（焰弹）/ 各（每个对象分别）/ 总共 / 至多 N（同时写周期：每回合、每场、每个敌方回合）。
 *   ③ 条件在前、效果在后（"目标有任意星痕时，总共多 1 段"）；多段攻击的引爆加成写明"加在第一段"。
 *   ④ 紧凑版只去空格、换短词，不许省掉归属和量词。估宽上限 TEXT_MAX（说明区 4 行：86px / (15px × 1.22) = 4.7 行）。 */
const B = (base, v) => (v > base ? `<b class="up">${v}</b>` : v < base ? `<b class="down">${v}</b>` : `<b>${v}</b>`);
const N = (v) => `<b>${v}</b>`;
const TERM = (t) => `<span class="ts-card-term">${t}</span>`;
/** 卡面估宽上限（汉字 1、半角 0.55）：说明区 144px × 86px，15px 字、长文案行距 1.22 → 4 行 × 9.6 字宽；留 4 字余量给 <b> 边距和断行。 */
export const TEXT_MAX = 34;
const TRAP_WHEN = { attacked: '被攻击时', attackedSingle: '被单体攻击时', holderAttack: '身前角色出手后', turnStart: '回合开始时', enemyDeath: '有敌人倒下时', enemyTurn: '敌方回合开始时' };

function fallbackText(f, cmp) {
  if (typeof f === 'number') return f ? (cmp ? `身前+${N(f)}格挡` : `身前角色 +${N(f)} 格挡`) : '';
  if (!f || typeof f !== 'object') return '';
  if (f.block) return cmp ? `身前+${N(f.block)}格挡` : `身前角色 +${N(f.block)} 格挡`;
  if (f.blockBoth) return `两人各 +${N(f.blockBoth)} 格挡`;
  if (f.byBlock) return `你 +${N(f.byBlock)} 格挡`;
  if (f.markLowest) return cmp ? `生命最低的敌人刻印${N(f.markLowest)}` : `生命最低的敌人刻印 ${N(f.markLowest)}`;
  if (f.load) return `你装填 ${N(f.load)}`;
  if (f.burnLowest) return cmp ? `生命最低的敌人灼烧${N(f.burnLowest)}` : `生命最低的敌人灼烧 ${N(f.burnLowest)}`;
  return '';
}

const K2 = (cmp, s) => (cmp ? '' : s);
/** v1.9 伏星开局兑现的文案。 */
function dawnText(D, cmp) {
  if (!D) return '';
  const o = [];
  if (D.armor) o.push('霜铠 ' + N(D.armor));
  if (D.edge) o.push('凝锋 ' + N(D.edge));
  if (D.iceSlash) o.push('最高意图敌人受 ' + N(D.iceSlash) + ' 伤，重斩每层 +' + N(D.heavy));
  if (D.edgeCap) o.push('本场凝锋上限 +' + N(D.edgeCap));
  if (D.energy) o.push(`+${N(D.energy)} 能量`);
  if (D.draw) o.push(`抽 ${N(D.draw)}`);
  if (D.drawBoth) o.push(cmp ? `两人各抽${N(D.drawBoth)}` : `两人各抽 ${N(D.drawBoth)}`);
  if (D.block) o.push(cmp ? `格挡${N(D.block)}` : `格挡 ${N(D.block)}`);
  if (D.blockBoth) o.push(cmp ? `两人各格挡${N(D.blockBoth)}` : `两人各格挡 ${N(D.blockBoth)}`);
  if (D.thorns) o.push(cmp ? `反击${N(D.thorns)}` : `反击 ${N(D.thorns)}`);
  if (D.keepBlock) o.push(cmp ? '格挡只减半' : '这回合结束格挡只减半');
  if (D.load) o.push(cmp ? `装填${N(D.load)}` : `装填 ${N(D.load)}`);
  if (D.ammoCapUp) o.push(cmp ? `转轮上限+${N(D.ammoCapUp)}` : `本场转轮上限 +${N(D.ammoCapUp)}`);
  if (D.burnCapUp) o.push(cmp ? `灼烧上限+${N(D.burnCapUp)}` : `本场灼烧上限 +${N(D.burnCapUp)}`);
  if (D.markCapUp) o.push(cmp ? `星痕上限+${N(D.markCapUp)}` : `本场你的星痕上限 +${N(D.markCapUp)}`);
  if (D.detBoost) o.push(cmp ? `引爆每层+${N(D.detBoost)}` : `下一次引爆每层 +${N(D.detBoost)}`);
  if (D.burnLowest) o.push(cmp ? `最低生命敌人灼烧${N(D.burnLowest)}` : `生命最低的敌人灼烧 ${N(D.burnLowest)}`);
  return o.join('、');
}
/* 伏星：卡牌类型行已经写着"伏星"，正文从触发条件写起。"身前角色" = 伏星位所在的角色（盖给谁，就由谁触发 / 给谁效果）；"你" = 盖牌人。
 * "同一目标" = 出手后类伏星：身前角色刚打出的那张攻击牌的目标（全体攻击取第一个存活敌人，关键词浮窗写明）。 */
function trapText(card, cmp) {
  const T = card.trap;
  if (card.id === 'iai') {
    const guard = `被攻击时反斩来敌${N(T.dmg)}伤，身前霜铠${N(T.armor)}`;
    const next = TERM('下回合开局：') + dawnText(T.dawn, cmp);
    return T.both ? TERM('兼得') + '。' + guard + '。' + next : guard + '。未触发则' + next;
  }
  if (T.armorStep) {
    const A = T.armorStep;
    const guard = cmp
      ? `被攻击时反斩${N(T.dmg)}伤，每${N(A.step)}层霜铠+${N(A.per)}至多+${N(A.cap)}不消耗`
      : `被攻击时：反斩来敌 ${N(T.dmg)} 伤害，身前每有 ${N(A.step)} 层霜铠 +${N(A.per)}，至多 +${N(A.cap)}（不消耗）`;
    const next = TERM('下回合开局：') + dawnText(T.dawn, cmp);
    return T.both ? TERM('兼得') + '。' + guard + '。' + next : guard + '。' + (cmp ? '未触发' : '未触发则') + next;
  }
  const when = cmp && T.when === 'enemyTurn' ? '敌方开局' : TRAP_WHEN[T.when] || '条件满足时';
  const fx = [];
  if (T.armor) fx.push((cmp ? '霜铠 ' : '身前霜铠 ') + N(T.armor));
  if (T.edge) fx.push('你凝锋 ' + N(T.edge));
  if (T.redirect) fx.push(cmp ? '改打你' : '这次攻击改打你');
  if (T.block) fx.push(cmp ? `身前+${N(T.block)}格挡` : `身前角色 +${N(T.block)} 格挡`);
  if (T.blockBoth) fx.push(`两人各 +${N(T.blockBoth)} 格挡`);
  if (T.byBlock) fx.push(`你 +${N(T.byBlock)} 格挡`);
  if (T.dmg) fx.push(cmp ? `攻击者受${N(T.dmg)}伤害` : `对攻击者造成 ${N(T.dmg)} 伤害`);
  if (T.mark) fx.push(cmp ? `攻击者刻印${N(T.mark)}` : `对攻击者刻印 ${N(T.mark)}`);
  if (T.markBoth) fx.push(cmp ? `攻击者两人星痕各+${N(T.markBoth)}` : `攻击者身上你和搭档的星痕各 +${N(T.markBoth)}`);
  if (T.burn) fx.push(`攻击者灼烧 ${N(T.burn)}`);
  if (T.shot) fx.push((cmp ? `同一目标受${N(T.shot)}伤害` : `对同一目标造成 ${N(T.shot)} 伤害`) + (T.shotBurn ? (cmp ? `、灼烧${N(T.shotBurn)}` : `、灼烧 ${N(T.shotBurn)}`) : ''));
  else if (T.shotBurn) fx.push(`同一目标灼烧 ${N(T.shotBurn)}`);
  if (T.snipe) fx.push(cmp ? `意图伤害最高者受${N(T.snipe)}伤害` : `对意图伤害最高的敌人造成 ${N(T.snipe)} 伤害`);
  if (T.load) fx.push(`你装填 ${N(T.load)}` + (T.spill ? (cmp ? `，满溢每发对同一目标${N(T.spill)}伤害` : `（满溢的每发改为对同一目标造成 ${N(T.spill)} 伤害）`) : ''));
  if (T.thorns) fx.push(cmp ? `反击+${N(T.thorns)}` : `身前角色本回合反击 +${N(T.thorns)}`);
  if (T.markTarget) fx.push(cmp ? `同一目标刻印${N(T.markTarget)}` : `对同一目标刻印 ${N(T.markTarget)}`);
  if (T.energy || T.draw) {
    const e = [];
    if (T.energy) e.push(`+${N(T.energy)} 能量`);
    if (T.draw) e.push(`抽 ${N(T.draw)}`);
    fx.push((cmp ? '身前' : '身前角色 ') + e.join('、') + (T.over && T.over.block ? (cmp ? `（已收满改+${N(T.over.block)}格挡）` : `（能量已收满时改为 +${N(T.over.block)} 格挡）`) : ''));
  }
  const fb = fallbackText(T.fallback, cmp), dw = dawnText(T.dawn, cmp);
  const head = (T.when === 'never' || T.when === 'dawn') ? '' : (T.both && T.when !== 'enemyTurn' ? TERM('兼得') + '。' : '') + `${when}：${fx.join('，')}`;   // v1.9 兼得：触发了也照样开局兑现（敌方回合开始必定触发的不写）
  return head + (dw ? (head ? '。' : '') + `${TERM('下回合开局：')}${dw}` + (head && !T.both ? K2(cmp, '（没被触发时）') : '') : '') + (fb ? `。${TERM('兜底：')}${fb}` : '');
}

/* 卡面只写结果（短句）；规则解释（伏星保留几回合、引爆只认搭档色、回响、灼烧怎么烧、射出怎么算）交给关键词浮窗（KEYWORDS）。 */
function cardText(c, p, R, cmp, s) {
  const parts = [];
  const str = p ? p.str : 0, weak = p ? p.weak > 0 : false;
  const atk = (base) => { let d = base + str; if (weak) d *= 0.75; return Math.floor(d); };
  const K = (full, short) => (cmp && short != null ? short : full);
  const multi = (c.hits && c.hits !== 1) || !!c.linkHits || !!c.plusHitIfMarked;
  const each = c.aoe ? '各' : '';
  const st = c.type === 'status';   // 状态牌：先写打出效果，"回合结束在手"放最后
  if (c.unplayable) parts.push('不能打出');
  if (c.endInHandHp && !st) parts.push(K(`回合结束时在手：失去 ${N(c.endInHandHp)} 生命`, `回合结束在手：失去${N(c.endInHandHp)}生命`));
  if (c.endInHandClog) parts.push(K(`回合结束时在手：下回合少抽 ${N(c.endInHandClog)}`, `回合结束在手：下回合少抽${N(c.endInHandClog)}`));
  if (c.frost) parts.push(each + '冻伤 ' + N(c.frost));
  if (c.frostHit) parts.push('每段冻伤 ' + N(c.frostHit));
  if (c.detFrost) parts.push('引爆后冻伤 ' + N(c.detFrost));
  if (c.linkFrost) parts.push('连携：冻伤 ' + N(c.linkFrost));
  if (c.frostAll) parts.push('全体冻伤 ' + N(c.frostAll));
  if (c.growFrost) parts.push('每用一次冻伤 +' + N(c.growFrost) + '，至多 +4');
  if (c.freezeEase) parts.push('本回合目标冻结线 −' + N(c.freezeEase));
  if (c.shatter) parts.push('碎冰：每层 +' + N(c.shatter) + ' 伤' + (c.shatterBlock ? '、你得 ' + N(c.shatterBlock) + ' 格挡' : '') + (c.frozenShatter ? '，冻结时加伤翻倍' : ''));
  if (c.spreadFrost) parts.push('其余敌人各得与目标同层冻伤');
  if (c.edge) parts.push('凝锋 ' + N(c.edge));
  if (c.nextHeavyFree) parts.push('本回合下一张重斩不消耗凝锋');
  if (c.heavy) parts.push('重斩：每层 +' + N(c.heavy) + ' 伤' + (c.halfEdge ? '，保留半数凝锋' : ''));
  if (c.findHeavy || c.findFrost) parts.push('检索 ' + N(c.findHeavy || c.findFrost) + ' 张' + (c.findHeavy ? '重斩牌' : '冻伤牌'));
  if (c.armor) parts.push('霜铠 ' + N(c.armor));
  if (c.armorAlly) parts.push('搭档霜铠 ' + N(c.armorAlly));
  if (c.keepArmor) parts.push('下回合霜铠不减少');
  if (c.armorBurst) parts.push('耗尽霜铠：每层全体 +' + N(c.armorBurst) + ' 伤，各冻伤半数层');
  if (c.killEnergy) parts.push('首次击杀 +' + N(c.killEnergy) + ' 能量／回合');
  if (c.unseal) parts.push('解封：失去 ' + N(c.unseal) + ' 生命');
  if (c.allCaps || c.allLimits) {
    const n = c.allCaps || c.allLimits;
    const f0 = s && p ? iceCap(s, p, 'frost') : 8;
    const a0 = s && p ? iceCap(s, p, 'armor') : 6;
    const e0 = s && p ? iceCap(s, p, 'edge') : 6;
    parts.push(K(
      `冻伤(${f0}→${f0 + n})、霜铠(${a0}→${a0 + n})、凝锋(${e0}→${e0 + n})上限各 +${N(n)}`,
      `冻伤${f0}→${f0 + n}、霜铠${a0}→${a0 + n}、凝锋${e0}→${e0 + n}上限`,
    ));
  }
  if (c.frostCap || c.frostLimit) parts.push('冻伤上限 +' + N(c.frostCap || c.frostLimit));
  if (c.armorLimit) parts.push('霜铠上限 +' + N(c.armorLimit));
  if (c.edgeCap) parts.push('凝锋上限 +' + N(c.edgeCap));
  if (c.frostSpill) parts.push('冻伤满溢每层 ' + N(c.frostSpill) + ' 伤');
  if (c.freezeLine) parts.push('你造成的冻结线 −' + N(c.freezeLine));   // CORE_REV 25 雪国无声
  if (c.onFreeze) parts.push('每回合首次冻结：抽 1，+1 能量');
  if (c.quietEdge) parts.push('回合末未出攻击：凝锋 ' + N(c.quietEdge) + '。开局满锋：+1 能量');
  if (c.reflectFrost) parts.push('霜铠挡下每招：攻击者冻伤 ' + N(c.reflectFrost) + '，首次霜铠 +1／回合');
  if (c.armorDraw) parts.push('每回合霜铠首次挡下攻击：抽 ' + N(c.armorDraw));
  if (c.noIceDecay) parts.push(K('冰系层数不再自然减少', '冰系不减少'));
  if (c.iceBacklash) parts.push(K('回合开始失去 ' + N(c.iceBacklash) + ' 生命', '回合初失' + N(c.iceBacklash) + '生命'));
  if (c.trap) parts.push(trapText(c, cmp));
  // v1.7 破限：本场累计（先写，这张牌自己的刻印 / 灼烧 / 装填已按新上限算）与常驻（能力）
  if (c.markCapUp) parts.push(`${TERM('破限：')}` + K(`本场你的星痕上限 +${N(c.markCapUp)}`, `本场你的星痕上限+${N(c.markCapUp)}`));
  if (c.burnCapUp) parts.push(`${TERM('破限：')}` + K(`本场灼烧上限 +${N(c.burnCapUp)}`, `本场灼烧上限+${N(c.burnCapUp)}`));
  if (c.ammoCapUp) parts.push(`${TERM('破限：')}` + K(`本场你的转轮上限 +${N(c.ammoCapUp)}`, `本场你的转轮上限+${N(c.ammoCapUp)}`));
  if (c.markCapPlus || c.burnCapPlus || c.ammoCapPlus) {
    const cp = [];
    if (c.markCapPlus) cp.push(K(`你的星痕上限 +${N(c.markCapPlus)}`, `你的星痕上限+${N(c.markCapPlus)}`));
    if (c.burnCapPlus) cp.push(K(`灼烧上限 +${N(c.burnCapPlus)}`, `灼烧上限+${N(c.burnCapPlus)}`));
    if (c.ammoCapPlus) cp.push(K(`你的转轮上限 +${N(c.ammoCapPlus)}`, `你的转轮上限+${N(c.ammoCapPlus)}`));
    parts.push(`${TERM('破限：')}` + cp.join('、'));
  }
  if (c.detCapUp) parts.push(`${TERM('破限：')}` + K(`本场每个敌人每回合可被你引爆的次数 +${N(c.detCapUp)}（至多 +${N(R.detCapMax || 2)}）`, `本场引爆次数上限+${N(c.detCapUp)}`));
  if (c.keepBlock) parts.push(`${TERM('破限：')}` + K(`回合开始时格挡不清空，至多保留 ${N(c.keepBlock)}`, `格挡不清空，至多保留${N(c.keepBlock)}`));
  if (c.block) parts.push(`获得 ${N(c.block)} 格挡`);
  if (c.keepHalf) parts.push(K('这回合结束你的格挡只减半', '回合末格挡只减半'));
  if (c.drawIfBlock) parts.push(K(`格挡 ≥ ${N(c.drawIfBlock.at)} 时：抽 ${N(c.drawIfBlock.n)}`, `格挡≥${N(c.drawIfBlock.at)}：抽${N(c.drawIfBlock.n)}`));
  if (c.blockBurst) parts.push(K(`消耗你 ${N(c.blockBurst)}% 的格挡，对所有敌人造成等量伤害`, `消耗${N(c.blockBurst)}%格挡，全体等量伤害`));
  if (c.thornsDouble) parts.push(K(`反击翻倍（至多 +${N(c.thornsDouble)}）`, `反击翻倍（至多+${N(c.thornsDouble)}）`));
  if (c.tauntIfBlock) parts.push(K(`格挡 ≥ ${N(c.tauntIfBlock)} 时：嘲讽 1`, `格挡≥${N(c.tauntIfBlock)}：嘲讽1`));
  if (c.blockDouble) parts.push(K(`格挡翻倍（至多 +${N(c.blockDouble)}）`, `格挡翻倍（至多+${N(c.blockDouble)}）`));
  if (c.blockAny) parts.push(K(`任选一名角色获得 ${N(c.blockAny)} 格挡`, `任选一名角色+${N(c.blockAny)}格挡`)
    + (c.blockPerTrap ? K(`，该角色身前每张伏星再 +${N(c.blockPerTrap)}`, `，其身前每张伏星再+${N(c.blockPerTrap)}`) : ''));
  if (c.blockAlly) parts.push(c.blockAllyHi && c.blockAllyHi !== c.blockAlly
    ? `搭档获得 ${N(c.blockAlly)} 格挡（搭档本回合被点名时改为 ${N(c.blockAllyHi)}）` : `搭档获得 ${N(c.blockAlly)} 格挡`);
  if (c.blockBoth) parts.push(K(`你和搭档各获得 ${N(c.blockBoth)} 格挡`, `你和搭档各+${N(c.blockBoth)}格挡`));
  if (c.taunt) parts.push(`${TERM('挺身：')}` + (c.taunt > 1
    ? K(`本回合接下来 ${N(c.taunt)} 次打向搭档的单体攻击改打你`, `本回合接下来${N(c.taunt)}次打搭档的单体攻击改打你`)
    : K('本回合下一次打向搭档的单体攻击改打你', '本回合下一次打搭档的单体攻击改打你')));
  if (c.thornsIfThorns) parts.push(K(`若你已有反击：反击再 +${N(c.thornsIfThorns)}`, `已有反击：再+${N(c.thornsIfThorns)}`));
  if (c.thornsBlock) parts.push(K(`你每次回刺：获得 ${N(c.thornsBlock)} 格挡`, `回刺：+${N(c.thornsBlock)}格挡`));
  if (c.thorns) parts.push(`反击 ${N(c.thorns)}`);
  if (c.thornsMark) parts.push(K(`之后你的反击每次触发时，再对攻击者刻印 ${N(c.thornsMark)}`, `之后反击每次触发：攻击者刻印${N(c.thornsMark)}`));
  if (c.str) parts.push(`获得 ${N(c.str)} 力量`);
  if (c.energy) parts.push(`获得 ${N(c.energy)} 能量`);
  if (c.load) parts.push(`装填 ${N(c.load)}`);
  if (c.cleanse) parts.push(c.cleanseBoth ? '清除你和搭档的减益' : '清除一名角色的减益');
  if (c.multiply) parts.push('目标身上你的星痕翻倍');
  if (c.spreadBurn) parts.push(K('其余敌人各获得与目标相同层数的灼烧', '其余敌人各得与目标同层的灼烧'));
  if (c.markAll) parts.push(`所有敌人各刻印 ${N(c.markAll)}`);
  if (c.burnAll) parts.push(`所有敌人各灼烧 ${N(c.burnAll)}`);
  if (c.burnNoDecay) parts.push(K(`之后灼烧结算后不再减半（所有敌人；${TERM('不可叠加')}）`, `之后灼烧不再减半（${TERM('不可叠加')}）`));
  if (c.burnMarked && !c.power) parts.push(K(`有任意星痕的敌人各灼烧 ${N(c.burnMarked)}`, `有任意星痕的敌人各灼烧${N(c.burnMarked)}`));
  if (c.dmg) {
    const d = atk(c.dmg);
    const hits = c.hits === 'X' ? (c.xPlus ? `X+${c.xPlus}` : 'X') : c.hits || 1;
    const lead = c.aoe ? K('对所有敌人各造成', '全体各') : '造成';
    parts.push(`${lead} ${B(c.dmg, d)} 伤害` + (hits !== 1 ? ` × ${hits} 段` : '') + (c.dmgPlusBlock ? K('，再加你和搭档中较高的格挡值', '，再加你和搭档中较高的格挡') : ''));
  }
  if (c.armorPlus) parts.push(K(`每有 ${N(1)} 层霜铠 +${N(c.armorPlus.per)}，至多 +${N(c.armorPlus.cap)}（不消耗霜铠）`, `每${N(1)}层霜铠+${N(c.armorPlus.per)}（至多+${N(c.armorPlus.cap)}，不消耗）`));
  if (c.frostIfArmor) parts.push(K(`若有霜铠，目标冻伤 ${N(c.frostIfArmor)}`, `有霜铠时目标冻伤${N(c.frostIfArmor)}`));
  if (c.armorSpend) parts.push(K(`消耗至多 ${N(c.armorSpend.max)} 层霜铠，每层 +${N(c.armorSpend.per)}` + (c.halfArmorSpend ? '，但只失去一半层数（向上取整）' : ''),
    `消耗至多${N(c.armorSpend.max)}层霜铠每层+${N(c.armorSpend.per)}` + (c.halfArmorSpend ? '，只失一半（向上取整）' : '')));
  if (c.consumeBurn) parts.push(c.aoe ? K(`先消耗各目标的灼烧，每层 +${N(c.consumeBurn)} 伤害`, `先消耗各目标灼烧，每层+${N(c.consumeBurn)}伤害`)
    : K(`消耗目标的灼烧，每层 +${N(c.consumeBurn)} 伤害`, `消耗目标灼烧，每层+${N(c.consumeBurn)}伤害`));
  if (c.plusHitIfMarked) parts.push(K(`目标有任意星痕时，总共多 ${N(c.plusHitIfMarked)} 段`, `目标有任意星痕：总共多${N(c.plusHitIfMarked)}段`));
  if (c.plusIfPartnerMark) parts.push(K(`对有负面的敌人 +${N(c.plusIfPartnerMark)} 伤害`, `有负面的敌人+${N(c.plusIfPartnerMark)}伤害`));
  if (c.trapBonus) parts.push(K(`你身前每张搭档盖的伏星 +${N(c.trapBonus)} 伤害`, `你身前每张搭档伏星+${N(c.trapBonus)}伤害`));
  if (c.linkAtk) parts.push(`${TERM('连携：')}每段 +${N(c.linkAtk)} 伤害`);
  if (c.markHit) parts.push(`每段刻印 ${N(c.markHit)}`);
  if (c.burnHit) parts.push(`每段灼烧 ${N(c.burnHit)}`);
  const first = multi ? K('（加在第一段）', '（加第一段）') : '';
  if (c.det) parts.push(`${TERM('引爆：')}` + K(`每层搭档星痕 +${N(c.det)} 伤害`, `每层搭档星痕+${N(c.det)}伤害`) + first
    + (c.detKeepHalf ? K('，之后搭档星痕只减半', '，搭档星痕只减半') : ''));
  if (c.detBoth) parts.push(`${TERM('双色引爆：')}` + K(`你和搭档的星痕每层 +${N(c.detBoth)} 伤害`, `两人星痕每层+${N(c.detBoth)}伤害`) + first);
  if (c.detBurn) parts.push(`${TERM('引爆：')}` + (c.aoe ? K(`各目标每层搭档星痕灼烧 +${N(c.detBurn)}`, `各目标每层搭档星痕灼烧+${N(c.detBurn)}`) : K(`每层搭档星痕灼烧 +${N(c.detBurn)}`, `每层搭档星痕灼烧+${N(c.detBurn)}`)));
  if (c.detAoe) parts.push(`${TERM('引爆：')}` + K(`每层搭档星痕对所有敌人各 ${N(c.detAoe)} 伤害`, `每层搭档星痕全体各${N(c.detAoe)}伤害`)
    + (c.detAoeBurn ? K(`、各灼烧 ${N(c.detAoeBurn)}`, `、灼烧${N(c.detAoeBurn)}`) : ''));
  if (c.echoAll) parts.push(K('这次引爆的回响 = 被引爆的层数', '回响 = 被引爆的层数'));
  if (c.echoUp) parts.push(K(`这次引爆的回响 +${N(c.echoUp)} 层`, `回响+${N(c.echoUp)}层`));
  if (c.detEach) parts.push(`${TERM('连锁：')}` + K('其余每个有搭档星痕的敌人也各引爆一次（只算引爆加成）', '其余敌人也各引爆一次'));
  if (c.onDet) { const o = c.onDet, t = [];
    if (o.draw) t.push(`抽 ${N(o.draw)}`); if (o.energy) t.push(K(`+${N(o.energy)} 能量（每回合 1 次）`, `+${N(o.energy)}能量`)); if (o.burnCapUp) t.push(K(`本场灼烧上限 +${N(o.burnCapUp)}`, `灼烧上限+${N(o.burnCapUp)}`)); if (o.load) t.push(K(`装填 ${N(o.load)}`, `装填${N(o.load)}`));
    parts.push(K('引爆了：', '引爆了：') + t.join('、')); }
  if (c.hitsIfTaunt) parts.push(K(`你有嘲讽时改为 ${N(c.hitsIfTaunt)} 段`, `有嘲讽时${N(c.hitsIfTaunt)}段`));
  if (c.grow) parts.push(K(`每打出一次，本场这张牌 +${N(c.grow.n)} 伤害（至多 +${N(c.grow.cap)}）`, `每打出一次本场+${N(c.grow.n)}伤害（至多+${N(c.grow.cap)}）`));
  if (c.intercept) parts.push(`${TERM('迎击')} ${N(c.intercept)}`);
  if (c.plusPerIntercept) parts.push(K(`本场你每迎击一次，这张牌 +${N(c.plusPerIntercept.n)} 伤害（至多 +${N(c.plusPerIntercept.cap)}）`, `本场每迎击一次+${N(c.plusPerIntercept.n)}伤害（至多+${N(c.plusPerIntercept.cap)}）`));
  if (c.fullEnergy) parts.push(K(`转轮已满时 +${N(c.fullEnergy)} 能量（每回合 1 次）`, `转轮满时+${N(c.fullEnergy)}能量（每回合1次）`));
  if (c.killCarry) parts.push(`${TERM('转刻：')}` + K('引爆并击杀时，那些搭档星痕刻到生命最低的敌人身上', '击杀时转给生命最低者'));
  if (c.fuse) parts.push(`${TERM('引信：')}` + K('目标没有搭档星痕时，本回合搭档给它刻印后立刻引爆', '没球就等搭档刻印再爆'));
  if (c.detRefund) parts.push(K(`引爆 ≥ ${N(c.detRefund.min)} 层时你 +${N(c.detRefund.energy || 0)} 能量、抽 ${N(c.detRefund.draw || 0)}`,
    `引爆≥${N(c.detRefund.min)}层：+${N(c.detRefund.energy || 0)}能量、抽${N(c.detRefund.draw || 0)}`));
  if (c.detBlockAlly) parts.push(`${TERM('引爆：')}` + K(`每层搭档星痕使搭档 +${N(c.detBlockAlly)} 格挡`, `每层搭档星痕给搭档+${N(c.detBlockAlly)}格挡`));
  if (c.mark) parts.push(c.aoe ? `各刻印 ${N(c.mark)}` : c.dmg || c.blockAlly ? `刻印 ${N(c.mark)}` : `对目标刻印 ${N(c.mark)}`);
  if (c.markIfOwn) parts.push(K(`目标已有你的星痕时，再刻印 ${N(c.markIfOwn)}`, `目标已有你的星痕：再刻印${N(c.markIfOwn)}`));
  if (c.markIfBurn) parts.push(K(`目标在灼烧时，再刻印 ${N(c.markIfBurn)}`, `目标在灼烧：再刻印${N(c.markIfBurn)}`));
  if (c.burn) parts.push(`${each}灼烧 ${N(c.burn)}`);
  if (c.linkMark) parts.push(`${TERM('连携：')}${each}再刻印 ${N(c.linkMark)}`);
  if (c.spill) { const unit = (c.load || c.fire) && !(c.mark || c.markHit || c.burn || c.burnHit || c.burnAll || c.detBurn || c.detAoeBurn || c.burnMarked || c.spreadBurn) ? '发' : '层';
    parts.push(`${TERM('满溢：')}` + K(`溢出的每${unit}改为 ${N(c.spill)} 伤害`, `每${unit}改为${N(c.spill)}伤害`)); }
  if (c.linkLoad) parts.push(`${TERM('连携：')}装填 ${N(c.linkLoad)}`);
  if (c.linkHits) parts.push(`${TERM('连携：')}多 ${N(c.linkHits)} 段`);
  if (c.linkBlock) parts.push(`${TERM('连携：')}` + K(`两人各再 +${N(c.linkBlock)} 格挡`, `两人各再+${N(c.linkBlock)}格挡`));
  if (c.xBigLast) parts.push(K(`X ≥ ${N(c.xBigAt || 4)} 时最后一段 +${N(c.xBigLast)}`, `X≥${N(c.xBigAt || 4)}末段+${N(c.xBigLast)}`));
  if (c.fire) {
    if (c.fire.aoe) parts.push(`${TERM('射出：')}` + K(`每发对所有敌人各 ${N(c.fire.aoe)} 伤害、灼烧 ${N(c.fire.burn || 0)}；满膛时再全体 ${N(c.fire.full || 0)}`,
      `每发全体各${N(c.fire.aoe)}伤害、灼烧${N(c.fire.burn || 0)}；满膛再全体${N(c.fire.full || 0)}`));
    else parts.push(`${TERM('射出：')}` + K(`每发焰弹追加一段 ${N(c.fire.dmg)} 伤害`, `每发追加一段${N(c.fire.dmg)}伤害`));
  }
  if (c.vuln) parts.push(K(`给予 ${N(c.vuln)} 层易伤`, `易伤 ${N(c.vuln)}`));
  if (c.weak) parts.push(K(`给予 ${N(c.weak)} 层虚弱`, `虚弱 ${N(c.weak)}`));
  if (c.draw) parts.push(K(`抽 ${N(c.draw)} 张牌`, `抽 ${N(c.draw)}`));
  if (c.pickDiscard) parts.push(K(`然后弃 ${N(c.pickDiscard)} 张`, `再弃 ${N(c.pickDiscard)}`));
  if (c.replay) parts.push(K(`本回合你下一张实付 ≤ ${N(c.replay.cost)} 费的攻击牌再结算一次（重放不引爆）`, `下一张实付≤${N(c.replay.cost)}费的攻击再结算一次（不引爆）`));
  if (c.purge) parts.push(`${TERM('拂除：')}` + K(`你手牌中至多 ${N(c.purge)} 张状态牌或诅咒`, `手牌中至多${N(c.purge)}张状态牌或诅咒`)
    + (c.purgeDraw ? K(`，每拂除一张抽 ${N(c.purgeDraw)}`, `，每张抽${N(c.purgeDraw)}`) : ''));
  if (c.drawMark || c.drawDet || c.allyDrawDet) {   // v1.7 对轴 · 检索
    const sk = [];
    if (c.drawMark) sk.push(K(`你抽 ${N(c.drawMark)} 张刻印牌`, `你抽${N(c.drawMark)}张刻印牌`));
    if (c.drawDet) sk.push(K(`你抽 ${N(c.drawDet)} 张引爆牌`, `你抽${N(c.drawDet)}张引爆牌`));
    if (c.allyDrawDet) sk.push(K(`搭档抽 ${N(c.allyDrawDet)} 张引爆牌`, `搭档抽${N(c.allyDrawDet)}张引爆牌`));
    parts.push(`${TERM('检索：')}` + sk.join('，'));
  }
  if (c.drawTarget) parts.push(`该角色抽 ${N(c.drawTarget)}`);
  if (c.drawAlly && !c.energyAlly && !c.nextEnergyBoth) parts.push(`${TERM('输送：')}搭档抽 ${N(c.drawAlly)}`);
  const over = c.energyOver && c.energyOver.block ? K(`（搭档本回合已收满时改为 +${N(c.energyOver.block)} 格挡）`, `，收满改+${N(c.energyOver.block)}格挡`) : '';
  const plusDraw = c.drawAlly ? `、抽 ${N(c.drawAlly)}` : '';
  if (c.energyAlly) parts.push(`${TERM('输送：')}` + K('搭档 ', '搭档') + `+${N(c.energyAlly)} 能量${plusDraw}${over}`);
  if (c.spentBonus) parts.push(K(`搭档本回合实付满 ${N(c.spentBonus.spent)} 能量时，你 +${N(c.spentBonus.block)} 格挡`, `搭档付满${N(c.spentBonus.spent)}能量：你+${N(c.spentBonus.block)}格挡`));
  if (c.nextEnergyBoth) parts.push(`${TERM('输送：')}` + K(`下回合开始时你和搭档各 +${N(c.nextEnergyBoth)} 能量`, `下回合两人各+${N(c.nextEnergyBoth)}能量`)
    + (plusDraw ? K(`，搭档抽 ${N(c.drawAlly)}`, `，搭档抽${N(c.drawAlly)}`) : '') + over);
  if (c.nextAtkPlus) parts.push(K(`搭档本回合下一张攻击牌 +${N(c.nextAtkPlus)} 伤害`, `搭档下一张攻击+${N(c.nextAtkPlus)}伤害`));
  if (c.partnerDetBonus) parts.push(K(`本回合搭档引爆你的星痕时，你 +${N(c.partnerDetBonus.energy || 0)} 能量、抽 ${N(c.partnerDetBonus.draw || 0)}`,
    `搭档引爆你的星痕：你+${N(c.partnerDetBonus.energy || 0)}能量、抽${N(c.partnerDetBonus.draw || 0)}`));
  if (c.detBoost && c.allyDetBoost === c.detBoost) parts.push(K(`你和搭档本回合下一次引爆每层各再 +${N(c.detBoost)}`, `你和搭档本回合下次引爆每层各+${N(c.detBoost)}`));
  else {
    if (c.detBoost) parts.push(K(`你本回合下一次引爆每层再 +${N(c.detBoost)}`, `本回合下次引爆每层+${N(c.detBoost)}`));
    if (c.allyDetBoost) parts.push(K(`搭档本回合下一次引爆每层再 +${N(c.allyDetBoost)}`, `搭档本回合下次引爆每层+${N(c.allyDetBoost)}`));
  }
  // —— 能力的常驻效果 ——
  if (c.onEcho) parts.push(`${TERM('呼应：')}` + (c.onEcho.draw ? `抽 ${N(c.onEcho.draw)}（每回合至多 ${N(c.onEcho.cap)} 张）` : `装填 ${N(c.onEcho.load)}（每回合至多 ${N(c.onEcho.cap)} 发）`));
  if (c.onBigDet) parts.push(K(`你一次引爆 ≥ ${N(c.onBigDet.min)} 层时 +${N(c.onBigDet.str)} 力量（每场至多 +${N(c.onBigDet.cap)}）`,
    `一次引爆≥${N(c.onBigDet.min)}层：+${N(c.onBigDet.str)}力量（每场至多+${N(c.onBigDet.cap)}）`));
  if (c.onRedirect) parts.push(K(`你替搭档挨打时 +${N(c.onRedirect.block)} 格挡，并对攻击者刻印 ${N(c.onRedirect.mark)}`, `替搭档挨打：+${N(c.onRedirect.block)}格挡，攻击者刻印${N(c.onRedirect.mark)}`));
  if (c.turnThorns) parts.push(K(`每回合开始时反击 ${N(c.turnThorns)}`, `每回合反击${N(c.turnThorns)}`) + (c.tauntDouble ? K(`；挺身时反击翻倍（${TERM('不可叠加')}）`, `；挺身时翻倍（${TERM('不可叠加')}）`) : ''));
  if (c.firstMarkPlus) parts.push(K(`每回合你第一次刻印时多刻 ${N(c.firstMarkPlus)} 层`, `每回合首次刻印多刻${N(c.firstMarkPlus)}层`));
  if (c.oath) parts.push(K(`每个敌方回合，第一次打向搭档的单体攻击改打你，并对攻击者刻印 ${N(c.oath.mark)}`,
    `每个敌方回合首次打搭档的单体攻击改打你，攻击者刻印${N(c.oath.mark)}`));
  if (c.ember) parts.push(K(`敌人出手前：灼烧最高、且没有你的星痕的敌人被刻印 ${N(c.ember)}`, `敌人出手前：灼烧最高且没有你的星痕的敌人刻印${N(c.ember)}`));
  if (c.turnLoad) parts.push(`每回合开始时装填 ${N(c.turnLoad)}`);
  if (c.atkMark) parts.push(K(`你的攻击牌命中后：目标刻印 ${N(c.atkMark)}（每张牌一次；可叠加）`, `你的攻击命中后刻印${N(c.atkMark)}（可叠加）`));
  if (c.capEnergy) parts.push(K(`每回合你第一次把一个敌人身上你的星痕刻到上限：+${N(c.capEnergy)} 能量`, `每回合首次刻满星痕+${N(c.capEnergy)}能量`));
  if (c.detDraw) parts.push(K(`每回合你第一次引爆后，抽 ${N(c.detDraw)}`, `每回合首次引爆后抽${N(c.detDraw)}`));
  if (c.interceptTurn) parts.push(K(`打出时及每回合开始获得 ${N(c.interceptTurn)} 层迎击`, `打出及每回合开始获得${N(c.interceptTurn)}层迎击`));
  if (c.markSpill) parts.push(`${TERM('满溢：')}` + K(`你的星痕超出上限的每层改为 ${N(c.markSpill)} 伤害`, `你的星痕超出上限每层改为${N(c.markSpill)}伤害`));
  if (c.burnSpill) parts.push(`${TERM('满溢：')}` + K(`你施加的灼烧超出上限的每层改为 ${N(c.burnSpill)} 伤害`, `你的灼烧超出上限每层改为${N(c.burnSpill)}伤害`));
  if (c.loadSpill) parts.push(`${TERM('满溢：')}` + K(`你装填超出上限的每发改为对生命最低的敌人 ${N(c.loadSpill)} 伤害`, `装填超出上限每发改为对生命最低的敌人${N(c.loadSpill)}伤害`));
  if (c.refill) parts.push(K(`每回合你第一次射出后，装填 ${N(c.refill)}`, `每回合首次射出后装填${N(c.refill)}`));
  if (c.markKeep) parts.push(K(`搭档引爆你的星痕后，你的星痕留下 ${N(c.markKeep)} 层（不足 ${N(c.markKeep)} 层则不消耗）`,
    `搭档引爆你的星痕后，你的星痕留${N(c.markKeep)}层（不足则不消耗）`));
  if (c.hitBurnMarked) parts.push(K(`有任意星痕的敌人各灼烧 ${N(c.burnMarked || 0)}；之后你每段攻击命中有任意星痕的敌人时再灼烧 ${N(c.hitBurnMarked)}`,
    `有任意星痕的敌人各灼烧${N(c.burnMarked || 0)}；之后每段命中它们再灼烧${N(c.hitBurnMarked)}`));
  if (c.shellBonus) parts.push(K(`你的焰弹打有负面的敌人时每发 +${N(c.shellBonus)} 伤害`, `焰弹打有负面的敌人每发+${N(c.shellBonus)}`));
  if (c.bothDetDraw) parts.push(K(`本回合两人都引爆过时，下回合两人各多抽 ${N(c.bothDetDraw)} 张`, `两人本回合都引爆过：下回合各多抽${N(c.bothDetDraw)}`));
  if (c.power && !parts.length) parts.push('能力：本场持续生效');
  if (c.retain) parts.push('保留');
  if (st && !c.unplayable && !parts.length) parts.push('无效果');
  if (c.exhaust) parts.push('消耗');
  if (c.endInHandHp && st) parts.push(K(`回合结束时仍在手：失去 ${N(c.endInHandHp)} 生命`, `回合结束在手：失去${N(c.endInHandHp)}生命`));
  if (c.endInHandExhaust) parts.push(K('回合结束时在手：消耗', '回合结束在手：消耗'));
  return parts.length ? parts.join('。') + '。' : '';
}

/** 卡面（cards 模块唯一的文案来源）。pid 给出时数字按该玩家当前力量 / 虚弱现算；uid 指向的实例带 up 时按升级版。
 *  也可以直接给 {id, up} 实例（奖励页、牌组页用）。 */
function cardView(s, pid, uidOrId) {
  let c = null, id = uidOrId, inSheath = false;
  if (uidOrId && typeof uidOrId === 'object') { c = cardOf(s || {}, uidOrId); id = uidOrId.id; }
  else {
    const inst = s && s.players ? findAnyInst(s, pid, uidOrId) : null;
    inSheath = !!(inst && pid && s.players[pid] && s.players[pid].sheath && s.players[pid].sheath.uid === inst.uid);
    c = inst ? cardOf(s, inst) : defByUidOrId(s, pid, uidOrId);
    if (inst) id = inst.id;
  }
  if (!c) return null;
  const p = s && s.players ? s.players[pid] : null;
  const type = cardType(c);
  const finalCost = c.x ? 'X' : inSheath ? sheathCostOf(s, p) : p && s.relics ? costOf(s, p, c) : c.cost;
  const baseDef = defOf(s || {}, c.id || id);
  const costDown = typeof finalCost === 'number' && baseDef && typeof baseDef.cost === 'number' && finalCost < baseDef.cost;
  return {
    id: c.id || id, name: c.name + (c.upgraded ? '+' : ''), type, rarity: c.rarity || 'common', starter: !!c.starter, duo: !!c.duo,
    cost: finalCost, costDown,
    text: textOf(c, p, s && s.rules, s), kw: c.kw ? c.kw.slice() : [], art: c.art || c.id || id, fx: cardFx(c),
    linked: !!c.linked, signature: !!c.signature, upgraded: !!c.upgraded, char: c.char || null,
  };
}
/** 估宽（汉字 1、半角 0.55）：超过 TEXT_MAX 改用紧凑措辞（去空格、换短词；归属和量词不许省，design/卡面文案规范_v1.md）。 */
export function textUnits(html) {
  const t = String(html || '').replace(/<[^>]+>/g, '');
  let u = 0; for (const ch of t) u += ch.charCodeAt(0) > 255 ? 1 : 0.55;
  return u;
}
function textOf(c, p, R, s) {
  const t = cardText(c, p, R, false, s);
  if (textUnits(t) <= TEXT_MAX) return t;
  // 紧凑：短措辞 + 数字两侧不留空格（中文排版里数字紧贴汉字是常规写法）
  return cardText(c, p, R, true, s).replace(/ ?(\+?<b[^>]*>[^<]*<\/b>) ?/g, '$1');
}
/** uid → 实例（两人的牌堆与伏星位）；不是 uid 时返回 null。 */
function findAnyInst(s, pid, uid) {
  if (typeof uid !== 'string' || !/^c\d+$/.test(uid)) return null;
  const order = pid === 'p2' ? ['p2', 'p1'] : ['p1', 'p2'];
  for (const k of order) { const c = findInst(s.players[k], uid); if (c) return c; }
  return null;
}

const intentOf = (s, eid) => { const e = enemyOf(s, eid); return e ? e.intent : null; };

/** 这只敌人按当前在场的人算出的冻伤上限与冻结线：图标展示当前冻伤 / 冻伤上限，悬停详板展示冻结线（取活着的人里最低的那条）。 */
function freezeInfo(s, eid) {
  const e = enemyOf(s, eid);
  if (!e) return null;
  const base = 8;
  const boss = isBossEnemy(e);
  const living = ['p1', 'p2'].map((id) => s.players[id]).filter((p) => p && !p.down);
  let line = Math.max(1, base - (e.freezeEase || 0));
  if (living.length) {
    let best = line;
    for (const p of living) {
      const t = Math.max(1, base - (e.freezeEase || 0) - relicNum(s, p, 'freezeEase') - powerSum(s, p, 'freezeLine'));
      if (t < best) best = t;
    }
    line = best;
  }
  const cap = living.length ? Math.max(...living.map((p) => iceCap(s, p, 'frost'))) : 8;
  const frost = e.frost || 0;
  const left = Math.max(0, line - frost);
  const lines = [];
  if (e.frozen) {
    lines.push({
      name: '冻结',
      text: boss
        ? `当前冻伤 ${frost} / 上限 ${cap}，冻结线 ${line}。首领被冻结仍会攻击，但本回合伤害降低 40%，出手后解冻并进入冰裂。`
        : `当前冻伤 ${frost} / 上限 ${cap}，冻结线 ${line}。这一招已经顺延，冻伤已减半。刚解冻的那一回合无法再次冻结。`,
    });
  } else if (e.iceCrack) {
    lines.push({ name: '冰裂', text: `当前冻伤 ${frost} / 上限 ${cap}，冻结线 ${line}。刚解冻，还剩 ${e.iceCrack} 个敌方回合免疫普通冻结。` });
  } else {
    lines.push({
      name: '冻伤',
      text: boss
        ? `当前冻伤 ${frost} / 上限 ${cap}，冻结线 ${line}（再 ${left} 层冻住）。首领冻住后仍会攻击但伤害降低 40%，冻伤减半。`
        : `当前冻伤 ${frost} / 上限 ${cap}，冻结线 ${line}（再 ${left} 层冻住）。冻住后这一招顺延一回合，冻伤减半。`,
    });
  }
  for (const p of living) {
    const who = p.name || '你';
    if (powerSum(s, p, 'onFreeze')) lines.push({ name: who, text: `${who}的寒心：冻住的那一回合获得 1 能量、抽 1（每回合一次）。` });
    if (relicNum(s, p, 'firstFreeze') && !(p.bc && p.bc.firstFreeze)) lines.push({ name: '霜晶坠', text: `${who}的霜晶坠：本场第一次冻住时获得 1 能量、抽 ${relicNum(s, p, 'freezeDraw') || 0}。` });
    if (p.bc && p.bc.frostRemnant) lines.push({ name: '余寒', text: `${who}的余寒 ${p.bc.frostRemnant}：下一张冻伤牌加上。` });
  }
  return { cap, line, left, show: frost + '/' + cap, lines };
}

const BUFF_KEYS = { armor: 1, edge: 1, iceCrack: 1, str: 1, plating: 1, lock: 1, taunt: 1, thorns: 1, intercept: 1, detBoost: 1, nextPlus: 1, bell: 1, high: 1, day: 1, lamps: 1, mimic: 1, biteUp: 1, exam: 1 };
/** 终幕：值是字符串 / 题号的状态按值换成各自的显示键（各有图标与说明）：潮汐 tide → tideEbb / tideFlood，考题 exam → exam1–exam6。 */
const STATUS_SHOW = { tide: (v) => (v === 'flood' ? 'tideFlood' : 'tideEbb'), exam: (v) => 'exam' + v };
/** 状态行：只列非零 / 非空的状态键；label 来自 KEYWORDS。 */
function statusList(s, ref) {
  const u = unitOf(s, ref);
  if (!u) return [];
  const keys = ref === 'p1' || ref === 'p2' ? ['pickDiscard', 'str', 'weak', 'weakNext', 'vuln', 'clog', 'taunt', 'thorns', 'intercept', 'detBoost', 'drag', 'frost', 'armor', 'edge'] : ['frost', 'frozen', 'iceCrack', 'burn', 'str', 'weak', 'vuln', 'plating', 'lock', 'nextPlus', 'bell', 'suppressed', 'ward', 'dazed', 'rage', 'high', 'grounded', 'lamps', 'day', 'dayOff', 'nightDet', 'mimic', 'biteUp',
    'tide', 'tideDet', 'exam', 'examOk', 'turnMarks', 'dualHalf', 'segs'];   // 终幕：星潮潮汐 / 吞没进度、梭长考题 / 合格、经的双色刻印 / 断经被压、归途星图段数   // 第二幕：加持（下一招 +N）/ 钟数；首领轮换：千灯灯数、环暮昼面（value = 'p1'|'p2'）/ 昼鳞失效 / 日落被压
  const out = [];
  const fi = ref !== 'p1' && ref !== 'p2' && (u.frost || u.frozen || u.iceCrack) ? freezeInfo(s, ref) : null;
  for (const key of keys) {
    const v = u[key];
    if (!v) continue;
    const kind = key === 'str' ? (v > 0 ? 'buff' : 'debuff') : BUFF_KEYS[key] ? 'buff' : 'debuff';
    const sk = key === 'frost' && ref !== 'p1' && ref !== 'p2' ? 'frostWound' : STATUS_SHOW[key] ? STATUS_SHOW[key](v) : key;
    const item = { key: sk, value: v, label: keyword(sk).name, kind };
    if (fi && (sk === 'frostWound' || sk === 'frozen' || sk === 'iceCrack')) {
      if (sk === 'frostWound') item.show = fi.show;
      item.lines = fi.lines;
    }
    if (ref !== 'p1' && ref !== 'p2' && sk === 'burn') {
      const cap = burnCapOf(s);
      item.show = `${v}/${cap}`;
      item.lines = [{ name: '灼烧', text: `当前灼烧 ${v} / 上限 ${cap} 层。回合末受到等量无视格挡伤害；身上有任意星痕时保层，否则减半。` }];
    }
    if ((ref === 'p1' || ref === 'p2') && sk === 'detBoost') {
      item.show = '+' + v;
      item.lines = [{ name: '引爆强化', text: `本回合下一次引爆，每层星痕伤害 +${v}（本回合结束自动清零）。` }];
    }
    if ((ref === 'p1' || ref === 'p2') && sk === 'armor' && relicNum(s, u, 'armorRemnant')) item.lines = [{ name: '余铠', text: `余铠 ${u.bc && u.bc.armorRemnant || 0}：下一次你自己获得霜铠时加上。` }];
    if ((ref === 'p1' || ref === 'p2') && sk === 'edge') {
      const cap = iceCap(s, u, 'edge');
      item.show = `${v}/${cap}`;
      const lines = [{ name: '凝锋', text: `当前 ${v} / 上限 ${cap} 层。跨回合保留，重斩按层加伤。` }];
      if (relicNum(s, u, 'edgeKeep')) lines.push({ name: '凝锋加护', text: `重斩后留下 ${relicNum(s, u, 'edgeKeep')} 层凝锋。` });
      if (u.tc && u.tc.nextHeavyFree > 0) lines.push({ name: '映月', text: `本回合接下来 ${u.tc.nextHeavyFree} 张重斩不消耗凝锋。` });
      item.lines = lines;
    }
    out.push(item);
  }
  // 11.29 #5：凛封星环解封副作用在 buff 栏常驻展示（明确三项上限与每场开战掉血反噬）
  if ((ref === 'p1' || ref === 'p2') && s.rules && s.rules.rinPid === ref && (s.rules.rinRings || 0) > 0) {
    const rings = s.rules.rinRings || 0, per = s.rules.rinBacklashPerRing ?? 2, loss = rings * per;
    const fCap = iceCap(s, u, 'frost'), aCap = iceCap(s, u, 'armor'), eCap = iceCap(s, u, 'edge');
    out.push({
      key: 'rinUnseal', value: rings, show: `${rings}环`, label: keyword('rinUnseal').name, kind: loss > 0 ? 'debuff' : 'buff',
      lines: [{
        name: `封星环解封（${rings} 环）`,
        text: `冻伤上限 ${fCap}（基础 8+${rings}）、霜铠上限 ${aCap}（基础 6+${rings}）、凝锋上限 ${eCap}（基础 6+${rings}）。`
          + (loss > 0 ? `副作用：每场战斗开始失去 ${loss} 生命（最低留 1 点）。` : '当前已免除开战反噬。'),
      }],
    });
  }
  return out;
}

/** 本回合预计受到的攻击合计：按 IntentView 现算（已扣冻伤，未扣格挡和霜铠；含自身易伤；'?' 两边都算；横扫只算存活者）。 */
function incoming(s, pid, includeUnknown = true) {
  const p = s.players[pid];
  if (!p || p.down) return 0;
  let sum = 0;
  for (const e of s.enemies) {
    const v = e.alive ? e.intent : null;
    if (!v || !v.dmg) continue;
    const hit = v.target === pid || v.target === 'both' || (includeUnknown && v.target === '?' && (v.cands || []).includes(pid));
    if (hit) sum += Math.floor(v.dmg * (p.vuln > 0 ? 1.5 : 1)) * (v.hits || 1);
  }
  return sum;
}

/** 某伏星实例的卡定义里的 trap 字段（升级版按实例 up）。 */
const trapDefOf = (s, t) => { const d = t ? cardOf(s, t) : null; return d && d.trap ? d.trap : null; };
/**
 * 伏星在即将到来的这个敌方回合里会给 pid 多少格挡：{sure, maybe}（己方回合以外、或已倒下 → 都是 0）。
 *   sure  = 按当前意图一定会翻开的：点名 / 横扫打到持有者的"被攻击时"伏星（每次攻击行动翻一张，盖得久的先、同龄位置小的先，
 *           与 engine.triggerAttacked 同序）、意图上已经显示援护改向（redir = 'cover'）的援护伏星；
 *   maybe = 只有"凝视：？"点到持有者时才会翻开的那几张。
 * 格挡给谁与 engine.flipTrap 一致：block → 伏星位所在的角色，blockBoth → 两人，byBlock → 盖牌人。
 * 冻结时刻（trapStay）：翻开后留在原位的那张会被下一次攻击再翻一次。兜底（己方回合开始）不算。
 * 只读显示字段（意图、伏星位、遗物、本场计数），对呈现状态也能调；HUD 的"将受 N"把 sure 算进格挡，maybe 单独标出。
 */
function trapGuard(s, pid) {
  const out = { sure: 0, maybe: 0 };
  const me = s && s.players ? s.players[pid] : null;
  if (!me || me.down || s.phase !== 'player') return out;
  const blockOf = (t, ownerId) => {
    const T = trapDefOf(s, t);
    let n = 0;
    if (T.block && ownerId === pid) n += T.block;
    if (T.blockBoth) n += T.blockBoth;
    if (T.byBlock && t.by === pid) n += T.byBlock;
    return n;
  };
  // 冻结时刻：盖牌人本场还剩几次"留在原位"；第一次翻开就扣掉（不管后面还有没有攻击来再翻它）
  const budget = {}, canStay = (t) => { const by = s.players[t.by]; return !!by && !by.down && !trapDefOf(s, t)?.both && budget[t.by] > 0 && !(by.bc && by.bc.stay && by.bc.stay[t.uid] != null); };   // 盖牌人有冻结时刻、这张还没留过
  for (const k of PIDS) {
    const p = s.players[k];
    if (!p) { budget[k] = 0; continue; }
    const bRel = p.bc && p.bc.rel;
    budget[k] = bRel
      ? relicsOf(s, p).reduce((sum, rl) => sum + (rl.trapStay ? Math.max(0, rl.trapStay - (bRel[rl.id] || 0)) : 0), 0)
      : Math.max(0, relicNum(s, p, 'trapStay') - ((p.bc && p.bc.trapStay) || 0));
  }
  const order = (o) => (a, b) => (o.traps[b].age - o.traps[a].age) || (a - b);
  const owners = [];
  for (const ok of PIDS) {
    const o = s.players[ok];
    if (!o || o.down) continue;
    const cover = [], hit = [];
    o.traps.forEach((t, i) => {
      const T = trapDefOf(s, t);
      if (!T || s.players[t.by]?.bc?.fired?.[t.uid]) return;
      if (T.when === 'attackedSingle' && T.redirect && t.by !== ok) cover.push(i);
      else if (T.when === 'attacked') hit.push(i);
    });
    cover.sort(order(o)); hit.sort(order(o));
    const w = { ok, hit: hit.map((i) => o.traps[i]), coverUsed: [], nSure: 0, nMaybe: 0 };
    for (const e of s.enemies) {
      const v = e.alive ? e.intent : null;
      if (!v || !v.dmg) continue;
      if (v.redir === 'cover' && v.from === ok) {   // 援护：意图上已显示改向（target = 改向后的盖牌人），翻开那张援护伏星
        const k = cover.findIndex((i) => o.traps[i].by === v.target);
        if (k >= 0) w.coverUsed.push(o.traps[cover.splice(k, 1)[0]]);
      }
      if (v.target === ok || v.target === 'both') w.nSure++;
      else if (v.target === '?' && (v.cands || []).includes(ok)) w.nMaybe++;
    }
    owners.push(w);
  }
  // 翻开序列（每次攻击行动翻一张；能留在原位的那张紧接着再被下一次攻击翻一次）。bud = 这名持有者能用的"留下"次数（按盖牌人记，边翻边扣）。
  const seqOf = (w, bud) => { const b = Object.assign({}, bud), q = []; for (const t of w.hit) { q.push(t); if (b[t.by] > 0 && canStay(t)) { b[t.by]--; q.push(t); } } return q; };
  const zero = { p1: 0, p2: 0 };
  // 预算会不会被抢：最多可能翻开的那些（含援护）里，同一盖牌人的"第一次翻开"比预算多 → 谁留得住要看出手顺序：
  // 这名持有者的必定值取"留得住 / 留不住"两种里小的那个，上限取大的（留下来的那张可能比下一张挡得少）
  const demand = { p1: 0, p2: 0 };
  for (const w of owners) {
    for (const t of w.coverUsed) if (canStay(t)) demand[t.by]++;
    const q = seqOf(w, budget).slice(0, w.nSure + w.nMaybe);
    for (const t of new Set(q)) if (canStay(t)) demand[t.by]++;
  }
  const contested = owners.some((w) => w.hit.some((t) => canStay(t) && demand[t.by] > budget[t.by]));
  const sum = (q, w) => q.reduce((a, t) => a + blockOf(t, w.ok), 0);
  let hi = 0;
  for (const w of owners) {
    for (const t of w.coverUsed) { const b = blockOf(t, w.ok); out.sure += b; hi += b; }
    const n1 = w.nSure, n2 = w.nSure + w.nMaybe;
    const qa = seqOf(w, budget), qb = contested ? seqOf(w, zero) : qa;
    out.sure += Math.min(sum(qa.slice(0, n1), w), sum(qb.slice(0, n1), w));
    hi += Math.max(sum(qa.slice(0, n2), w), sum(qb.slice(0, n2), w));
  }
  out.maybe = Math.max(0, hi - out.sure);
  return out;
}

/** 敌人的被动（界面常驻显示：状态行末尾的小标，悬停出说明）。玩家 / 未知 ref → []。说明来自 KEYWORDS。 */
function passives(s, ref) {
  const e = enemyOf(s, ref);
  const d = e ? ENEMIES[e.key] : null;
  const list = d && d.passivesOf ? d.passivesOf(e) : d && d.passives;   // passivesOf：按本场实例给（织机守卫按回响的首领加被动）
  if (!list || !list.length) return [];
  return list.map((key) => { const k = keyword(key); return { key, name: k.name, text: k.text }; });
}

/**
 * 伏星位的显示信息（ref = 'p1#t0'）：{id, by, age, left, when[, dawn, dawnShort, both, fired]} 或 null（空位）。
 * left = 还能被触发的敌方回合数（含即将到来的这一个）；之后在己方回合开始时兜底翻开（带开局兑现的：下个己方回合开局兑现）。由 age 与 rules.trapKeep 算，界面不另算。
 */
function trapView(s, ref) {
  if (typeof ref !== 'string') return null;
  const i = ref.indexOf('#t');
  const p = i > 0 ? s.players[ref.slice(0, i)] : null;
  const t = p && p.traps ? p.traps[+ref.slice(i + 2)] : null;
  if (!t) return null;
  const d = t.up ? CARDS_UP[t.id] || defOf(s, t.id) : defOf(s, t.id), T = d && d.trap;   // when：界面按触发条件换说明（敌方回合开始时 = 这个敌方回合必定翻开，没有兜底）
  const v = { id: t.id, by: t.by, age: t.age, left: Math.max(0, s.rules.trapKeep + 1 - t.age), when: T ? T.when : null };
  if (T && T.dawn) {   // v1.9 开局兑现预告（"下回合开局将获得…"）；fired = 兼得的已经触发过、只等开局
    const b = s.players[t.by];
    v.dawn = dawnText(T.dawn, false); v.dawnShort = dawnText(T.dawn, true); v.both = !!T.both; v.fired = !!(b && b.bc && b.bc.fired && b.bc.fired[t.uid]);
    // CORE_REV 25：带开局兑现的伏星在盖下后的第一个己方回合开局就翻开（不走兜底），只等得了 1 个敌方回合；已触发的兼得不会再被触发
    v.left = v.fired ? 0 : Math.max(0, 1 - t.age);
  }
  return v;
}

/** 星魂之助三选一（只有星魂本人有）。 */
function soulOptions(s, pid) {
  const p = s.players[pid];
  if (!p || !p.down) return [];
  const R = s.rules;
  return [
    { kind: 'guard', label: '护佑', amount: R.soulBlock, needTarget: false },
    { kind: 'draw', label: '星引', amount: R.soulDraw, needTarget: false },
    { kind: 'mark', label: '星印', amount: R.soulMark, needTarget: true },
  ];
}

function canRevive(s, pid) {
  const r = checkRevive(s, pid);
  const cost = reviveCostOf(s);
  return r ? { ok: false, reason: r, cost } : { ok: true, cost };
}

/** 牌堆查看用的实例摘要 {id, up, uid}。只给 id 时卡面查不到升级版，弃牌堆 / 消耗堆会显示成没强化。抽牌堆按 id 排序（不暴露抽牌顺序）。 */
function pileEntry(c) {
  return { id: c.id, up: !!c.up, uid: c.uid || '' };
}
function pile(s, pid, which) {
  const p = s.players[pid];
  if (!p) return [];
  const arr = which === 'draw' ? p.draw : which === 'discard' ? p.discard : which === 'exhaust' ? p.exhaust : which === 'power' ? p.powers : [];
  const out = [];
  for (let i = 0; i < arr.length; i++) out.push(pileEntry(arr[i]));
  if (which === 'draw') out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/** 转轮（装填 / 射出）：{n 当前焰弹, cap 上限, uses 这名玩家的牌里有没有装填 / 射出（没有就不显示转轮）}；界面只在 n 变化时改 opacity，不做常驻动画。 */
function ammoView(s, pid) {
  const p = s && s.players ? s.players[pid] : null;
  const out = { n: p ? p.ammo || 0 : 0, cap: p && s.rules ? ammoCapOf(s, p) : s && s.rules ? s.rules.ammoCap : 5, uses: false };
  if (!p) return out;
  const usesAmmo = (c) => !!(c && (c.load || c.fire || c.linkLoad || c.turnLoad || c.shellBonus || c.ammoCapUp || c.ammoCapPlus || c.loadSpill || (c.onEcho && c.onEcho.load) || (c.trap && c.trap.load)));
  for (const k of ['hand', 'draw', 'discard', 'exhaust', 'powers']) for (const c of p[k]) if (usesAmmo(cardOf(s, c))) { out.uses = true; return out; }
  if (p.sheath && usesAmmo(cardOf(s, p.sheath))) { out.uses = true; return out; }
  for (const q of Object.values(s.players)) for (const t of q.traps) if (t && t.by === pid && usesAmmo(cardOf(s, t))) { out.uses = true; return out; }
  return out;
}

/** 凛 · 霜剑鞘（只读查询）：入鞘 / 拔鞘校验、目标列表与槽位视图。 */
function canSheath(s, pid, uid) {
  const r = checkSheath(s, pid, uid);
  return r ? { ok: false, reason: r } : { ok: true };
}
function canUnsheath(s, pid) {
  const r = checkUnsheathBase(s, pid);
  return r ? { ok: false, reason: r } : { ok: true };
}
function sheathTargets(s, pid) {
  const p = s && s.players ? s.players[pid] : null;
  const c = p && p.sheath ? cardOf(s, p.sheath) : null;
  if (!c) return { kind: 'none', refs: [] };
  const kind = targetKind(c);
  if (kind === 'enemy' || kind === 'allEnemies') return { kind, refs: s.enemies.filter((e) => e.alive).map((e) => e.id) };
  return { kind, refs: [] };
}
function sheathView(s, pid) {
  if (!s || !s.players || !s.rules || s.rules.rinPid !== pid) return null;
  const p = s.players[pid];
  if (!p) return null;
  const sh = p.sheath, R = s.rules.sheath || RULES.sheath;
  if (!sh) {
    return {
      pid, has: false, used: !!p.sheathUsed, cooldown: !!p.sheathUsed, down: !!p.down,
      charge: 0, maxCharge: R.maxCharge, extraFrost: 0,
      card: null, baseCost: 0, cost: 0, canUnsheath: false,
    };
  }
  const c = cardOf(s, sh), charge = sh.charge || 0;
  const baseCost = c ? (c.x ? p.energy : costOf(s, p, c)) : 0;
  const cost = sheathCostOf(s, p);
  const rawFrost = Math.min(R.maxCharge, charge) * R.unsheathFrost;
  const extraFrost = charge > 0 && isFrostRouteCard(c) ? (c && c.aoe ? Math.min(1, rawFrost) : rawFrost) : 0;
  return {
    pid, has: true, used: !!p.sheathUsed, cooldown: false, down: !!p.down,
    charge, maxCharge: R.maxCharge, extraFrost,
    card: cardView(s, pid, sh.uid), baseCost, cost, canUnsheath: !checkUnsheathBase(s, pid),
  };
}

/** 输送提示（P3）：这名玩家本回合还能从搭档那里收多少能量 / 额外抽牌。给搭档能量的牌在出牌前读搭档的这一项，
 *  energyLeft = 0 时提示"搭档本回合已收满 1 能量，超额改为替代效果"。 */
function transferView(s, pid) {
  const p = s && s.players ? s.players[pid] : null;
  const R = s.rules;
  if (!p) return { energyLeft: 0, drawLeft: 0, energyCap: R.recvEnergyCap, drawCap: R.recvDrawCap };
  return { energyLeft: Math.max(0, R.recvEnergyCap - (p.recvE || 0)), drawLeft: Math.max(0, R.recvDrawCap - (p.recvD || 0)),
    energyCap: R.recvEnergyCap, drawCap: R.recvDrawCap };
}

/** 这张牌打出时会不会碰到输送上限（界面在手牌上挂提示用）：{transfer: 是否输送牌, over: 搭档能量额度已满（会改给替代效果）, text}。 */
function transferHint(s, pid, uidOrId) {
  const p = s && s.players ? s.players[pid] : null;
  if (!p) return null;
  const inst = findAnyInst(s, pid, uidOrId);
  const c = inst ? cardOf(s, inst) : defOf(s, uidOrId);
  if (!c || !(c.energyAlly || c.drawAlly || c.allyDrawDet || c.nextEnergyBoth || (c.trap && (c.trap.energy || c.trap.draw)))) return null;
  const q = s.players[pid === 'p1' ? 'p2' : 'p1'];
  const tv = transferView(s, q.id);
  const over = !!(c.energyAlly && tv.energyLeft < c.energyAlly);
  const drawOver = !!((c.drawAlly && tv.drawLeft < c.drawAlly) || (c.allyDrawDet && tv.drawLeft < c.allyDrawDet));
  let text = `搭档本回合还能收 ${tv.energyLeft} 能量、${tv.drawLeft} 张牌`;
  if (over) text = c.energyOver && c.energyOver.block ? `搭档本回合已收满能量：改给 ${c.energyOver.block} 格挡` : '搭档本回合已收满能量';
  else if (drawOver) text = '搭档本回合额外抽牌已达上限';
  const energyCard = !!(c.energyAlly || c.nextEnergyBoth || (c.trap && c.trap.energy));
  let short = energyCard ? `搭档可收 ${tv.energyLeft} 能量` : `搭档可多抽 ${tv.drawLeft}`;
  if (over) short = c.energyOver && c.energyOver.block ? `已收满→${c.energyOver.block} 格挡` : '搭档已收满';
  else if (drawOver && !energyCard) short = '搭档抽牌已满';
  return { transfer: true, over, drawOver, energyLeft: tv.energyLeft, drawLeft: tv.drawLeft, text, short };
}

/** 遗物显示（文案从效果字段生成）。 */
function relicView(id) {
  const r = RELICS[id];
  if (!r) return null;
  const t = [];
  if (r.iceText) t.push(r.iceText.replace(/。$/, ''));
  if (r.startMarkAll) t.push(`每场战斗开始时，对所有敌人刻印 ${r.startMarkAll}`);
  if (r.firstAttack) t.push(`每场你打出的第一张攻击牌：第一段伤害 +${r.firstAttack.dmg}，结算后对目标刻印 ${r.firstAttack.mark}`
    + (r.firstAttack.capDmg != null || r.firstAttack.capMark != null ? `（首击加成上限 +${r.firstAttack.capDmg ?? r.firstAttack.dmg} 伤 / +${r.firstAttack.capMark ?? r.firstAttack.mark} 刻）` : ''));
  if (r.firstDetEnergy || r.firstDetDmg) {
    if (r.firstDetEnergy && r.firstDetDmg) {
      t.push(`每场你第一次引爆时获得 ${r.firstDetEnergy} 能量，第一次造成引爆伤害时 +${r.firstDetDmg} 伤害`);
    } else if (r.firstDetEnergy) {
      t.push(`每场你第一次引爆时，获得 ${r.firstDetEnergy} 能量`);
    } else {
      t.push(`每场你第一次造成引爆伤害时，这一击 +${r.firstDetDmg} 伤害`);
    }
  }
  if (r.startArmor) t.push(`每场战斗第一回合获得 ${r.startArmor} 层霜铠`);
  if (r.startFrostAll) t.push(`每场战斗开始时，对所有敌人施加 ${r.startFrostAll} 层冻伤`);
  if (r.startLoad) t.push(`每场战斗开始时装填 ${r.startLoad}`);
  if (r.firstFireMark) t.push(`每场你第一次射出时，对主目标（全体射出则生命最高的敌人）刻印 ${r.firstFireMark}`);
  if (r.firstEchoLoad) t.push(`搭档第一次引爆你的星痕时，再装填 ${r.firstEchoLoad}`);
  if (r.burnPlusIfPartnerMark) t.push(`你施加灼烧时，若目标有负面，灼烧 +${r.burnPlusIfPartnerMark.n}（每回合至多 ${r.burnPlusIfPartnerMark.cap} 次）`);
  if (r.linkFirstBurn) t.push(`两人各自：每回合在搭档结算过攻击牌之后，你打出的第一张攻击牌额外灼烧 ${r.linkFirstBurn}`);
  if (r.endNoBlockAlly) t.push(`你的回合结束时，若你没有格挡，搭档获得 ${r.endNoBlockAlly} 格挡`);
  if (r.freeTraps) t.push(`每场战斗你盖下的前 ${r.freeTraps} 张伏星不耗能量（盖给搭档也算）`);
  if (r.firstTurnDrawBoth) t.push(`每场战斗第一回合，你和搭档各多抽 ${r.firstTurnDrawBoth} 张`);
  if (r.sporeWeak) t.push(`每场战斗开始时，生命最高的敌人虚弱 ${r.sporeWeak.start}；搭档第一次引爆你的星痕时，那名敌人再虚弱 ${r.sporeWeak.echo}`);
  if (r.echoPlus) t.push(`每场战斗你打出的前 ${r.echoPlus.cap} 张引爆牌，回响 +${r.echoPlus.n} 层`);
  if (r.echoBonus) t.push(`引爆搭档星痕时，回响再 +${r.echoBonus} 层`);
  if (r.detOwnerBlock) t.push(`每场战斗的前 ${r.detOwnerBlock.cap} 次引爆，被引爆星痕的主人获得 ${r.detOwnerBlock.block} 格挡（谁爆谁的都算）`);
  if (r.startBlockBoth) t.push(`每场战斗第一回合，两人各获得 ${r.startBlockBoth} 格挡` + (r.downBlock ? `。一人倒下时，另一人立即获得 ${r.downBlock} 格挡；唤醒费用 −${r.reviveDiscount}` : ''));
  if (r.balanceBlock) t.push(`两人生命比例相差 ≥ ${Math.round(r.balanceBlock.gap * 100)}% 时，每回合开始生命比例较低的一方获得 ${r.balanceBlock.block} 格挡`);
  if (r.coverDraw) t.push(`每场战斗第一次有人把伏星盖在搭档身前时，被保护的一方抽 ${r.coverDraw} 张`);
  if (r.evenTurnDraw || r.evenTurnEcho) {   // 星尘沙漏（v1.6：单打兜底抽牌 + 配合时再得）
    const ee = r.evenTurnEcho, gain = ee ? [ee.energy ? `获得 ${ee.energy} 能量` : '', ee.draw ? `抽 ${ee.draw} 张` : ''].filter(Boolean).join('并') : '';
    t.push(`第 2、4、6……个己方回合开始时，${r.evenTurnDraw ? `你抽 ${r.evenTurnDraw} 张` : ''}${r.evenTurnDraw && gain ? '；' : ''}${gain ? `若上个己方回合搭档引爆过你的星痕，${r.evenTurnDraw ? '再' : '你'}${gain}` : ''}`);
  }
  if (r.firstBlockPlus) t.push(`每回合你第一次获得格挡时（含搭档给的），额外获得 ${r.firstBlockPlus} 格挡`);
  if (r.bigMarkDraw) t.push(`每回合你第一次单次刻印 ≥ ${r.bigMarkDraw.min} 层时，抽 ${r.bigMarkDraw.draw}`);
  if (r.thirdAttackMarkAll) t.push(`每回合你打出第 ${r.nthAttack || 3} 张攻击牌时，所有敌人各刻印 ${r.thirdAttackMarkAll}`);
  if (r.coverBlock) t.push(`每回合，一名角色第一次把伏星盖在搭档身前时，被盖的一方立即获得 ${r.coverBlock} 格挡（两人各自计次）`);
  if (r.aoeDetEach) t.push(`规则改写：你的全体引爆对每个敌人分别算作一次"引爆"（呼应、回响加成等按敌人计，每张牌最多 ${r.aoeDetEach} 次）`);
  if (r.lastHitDet) t.push(`规则改写：你的多段攻击，最后一段改为引爆：目标身上有搭档的星痕时，消耗它们，每层 +${r.lastHitDet}（算一次引爆，留回响）`);
  if (r.bothDetBlock) t.push(`每个己方回合结束时，若本回合你和搭档都打出过引爆，两人各获得 ${r.bothDetBlock} 格挡`);
  if (r.startCharm) { const T = (CARDS[r.startCharm] || {}).trap || {}; t.push(`每场战斗开始时，你和搭档身前各出现一枚"星辉护符"（伏星：被攻击时身前角色 +${T.block} 格挡、抽 ${T.draw}；不是卡牌，翻开后消失）`); }
  if (r.energyPlus && r.noRest) t.push(`每回合 +${r.energyPlus} 能量。你不能在营地休憩（搭档为你守夜时可以）；穿越虫洞时你只回复 ${Math.round((r.wormholeHeal || 0) * 100)}% 已损失生命`);
  else if (r.energyPlus) t.push(`每回合 +${r.energyPlus} 能量`);
  if (r.trapStay) t.push(`每场战斗${r.trapStay > 1 ? `前 ${r.trapStay} 次` : '一次'}：你盖的伏星被触发后留在原位，再保留一个敌方回合（可以再触发一次）`);
  if (r.firstDetPartnerDraw) t.push(`每场战斗你的前 ${r.firstDetPartnerDraw.cap} 次引爆，搭档抽 ${r.firstDetPartnerDraw.draw} 张牌（不计输送上限）`);
  if (r.burnTransfer) t.push('带灼烧的敌人死亡时，将其剩余灼烧转移给生命最低的存活敌人');
  if (r.linkFirstBonus) t.push(`两人各自：每回合第一次触发连携的攻击牌，第一段伤害 +${r.linkFirstBonus}`);
  if (r.constKeep) t.push(`首领战：星位盘上点亮的星多保留 ${r.constKeep} 个敌方回合`);
  if (r.constFormBlock) t.push(`首领战：每次连星成立时，两人各获得 ${r.constFormBlock} 格挡`);
  if (r.noDecay) t.push(r.ownMarkCap ? `规则改写：你的星痕不再减半，但在每个敌人身上最多只叠 ${r.ownMarkCap} 层（「破限」照常往上加）` : '你的星痕不再减半');   // v1.9 星座大成·流星连斩不带上限   // 原"每色上限 N"读不懂（制作人 #17）；平时上限见关键词「星痕」；v1.7 破限加在这个基础上
  if (r.partnerOnly) t.push(`规则改写：你只能把伏星盖在搭档身前；你盖的伏星被触发后回到你的手牌（每回合 ${r.trapReturn} 张，兜底翻开的不回）` + (r.trapReturnFree ? '，且下回合你的下一张伏星免费' : ''));
  if (r.halfDet) t.push('规则改写：你的引爆只消耗目标身上一半的搭档星痕（向上取整），按消耗的层数兑现');
  if (r.keepHand) t.push(`规则改写：回合结束时，自动保留你手里费用最高的至多 ${r.keepHand} 张牌` + (r.drawMinus ? `；你每回合少抽 ${r.drawMinus} 张（不低于 ${RULES.drawFloor} 张）` : ''));
  if (r.firstTurnBlock) t.push(`每场战斗第一回合获得 ${r.firstTurnBlock} 格挡`);
  if (r.firstTurnEnergy) t.push(`每场战斗第一回合 +${r.firstTurnEnergy} 能量`);
  if (r.noTrapT1) t.push('首回合你不能盖伏星');
  if (r.firstDetDrawBoth || r.firstDetSelfBlock) {
    const pts = [];
    if (r.firstDetDrawBoth) pts.push(`两人各抽 ${r.firstDetDrawBoth} 张`);
    if (r.firstDetSelfBlock) pts.push(`引爆者自己获得 ${r.firstDetSelfBlock} 格挡`);
    t.push(`每场战斗第一次有人引爆时，${pts.join('，')}`);
  }
  if (r.firstSingleBlock) t.push(`每场战斗第一次有人被点名攻击时，另一人获得 ${r.firstSingleBlock} 格挡`);
  if (r.bigDetPlus) t.push(`每回合你第一次单次引爆 ≥ ${r.bigDetPlus.min} 层搭档星痕时，这次引爆每层再 +${r.bigDetPlus.per} 伤害`);
  if (r.bigFireAlly) t.push(`你一次射出 ≥ ${r.bigFireAlly.min} 发时，搭档获得 发数 × ${r.bigFireAlly.block} 格挡；单体射出时目标再刻印 ${r.bigFireAlly.mark}`);
  if (r.bigDetBoth) t.push(`每个己方回合第一次有人引爆 ≥ ${r.bigDetBoth.min} 层搭档的星痕时，两人各获得 ${r.bigDetBoth.block} 格挡${r.bigDetBoth.draw ? `、各抽 ${r.bigDetBoth.draw} 张` : ''}`);
  if (r.mirrorEcho) t.push('规则改写：每个己方回合第一次有人引爆搭档的星痕时，回响的层数等于被引爆的层数');
  if (r.flipAllyDraw) t.push(`你盖的伏星翻开时，搭档下次抽牌多抽 ${r.flipAllyDraw.draw} 张（每回合 1 次，每场至多 ${r.flipAllyDraw.cap} 次）`);
  if (r.turnBoth) t.push(`每场战斗第 ${r.turnBoth.turn} 个己方回合开始时，两人各获得 ${r.turnBoth.energy} 能量、各抽 ${r.turnBoth.draw} 张`);
  if (r.turnEnergyBoth) t.push(`每场战斗第 ${r.turnEnergyBoth.turn} 个己方回合开始时，两人各获得 ${r.turnEnergyBoth.energy} 能量`);
  if (r.turnDraw) t.push(`每场战斗第 ${r.turnDraw.turn} 个己方回合开始时，多抽 ${r.turnDraw.draw} 张`);
  if (r.atlasTop) t.push(`每场战斗开始时，把你抽牌堆里费用最高的一张联动牌放到顶上；第一回合多抽 ${r.atlasTop.draw} 张`);
  if (r.shopDiscount) t.push(`商店里的卡牌、遗物和删卡价格 −${Math.round(r.shopDiscount * 100)}%`);
  // —— 第三幕 ——
  if (r.statusWarm) t.push(`每场战斗你第一次被塞状态牌时，抽 ${r.statusWarm.draw} 张并获得 ${r.statusWarm.block} 格挡`);
  if (r.dualKeep) t.push(`两人的星痕减半时，若某个敌人身上同时有你和搭档的星痕，两种颜色各至少留 ${r.dualKeep} 层`);
  if (r.blockedPlus) t.push(`你的攻击牌打有格挡的敌人时，第一段多造成 ${r.blockedPlus} 伤害（每张牌一次）`);
  if (r.blockShare) t.push('规则改写：每个敌方回合一次，一人被攻击且格挡不足时，用搭档剩余格挡的一半补上缺口');
  if (r.starDust) t.push('首领战：每场你在星位盘上点亮的第一颗星，额外点亮一颗相邻的星位');
  if (r.revealAid) t.push(`"凝视：？"揭晓时，没被打的那一位获得 ${r.revealAid.block} 格挡并抽 ${r.revealAid.draw} 张`);
  if (r.firstTurnBlockBoth) t.push(`每场战斗第一回合，你和搭档各获得 ${r.firstTurnBlockBoth} 格挡`);
  if (r.removeFixed) t.push(`你在商店删卡的价格固定 ${r.removeFixed}，不随次数上涨`);
  // —— 终幕 ——
  if (r.downAid) t.push(`每场一次：一人倒下时，另一人立即获得自己最大生命 ${Math.round(r.downAid.pct * 100)}% 的格挡并抽 ${r.downAid.draw} 张`);
  if (r.fallbackX2) t.push('你盖在搭档身前的伏星，兜底效果翻倍');
  if (r.centerLit) t.push('首领战：星位盘开盘时，中心星位已点亮为两人中生命较低者的颜色');
  if (r.battleCard) { const c = CARDS[r.battleCard]; if (c) t.push(`每场战斗开始时，把一张「${c.name}」（${c.cost} 费，抽 ${c.draw || 0} 张，消耗）放进你的手牌`); }
  if (r.phaseBlockBoth) t.push(`首领战每个阶段开始时，两人各获得 ${r.phaseBlockBoth} 格挡`);
  if (r.constPrelit) t.push(`首领战：星位盘开盘时，你的颜色预先点亮 ${r.constPrelit} 颗外圈星位`);
  if (r.noLoner) t.push('首领战：维迦的「独行者」对你们两人都不生效');
  // —— v1.7 构筑成长：破限 / 满溢 ——
  if (r.markCapPlus) t.push(`破限：你的星痕上限 +${r.markCapPlus}`);
  if (r.burnCapPlus) t.push(`破限：灼烧上限 +${r.burnCapPlus}（所有敌人）`);
  if (r.ammoCapPlus) t.push(`破限：你的转轮上限 +${r.ammoCapPlus}`);
  if (r.markSpill) t.push(`满溢：你的星痕超出上限的每层改为 ${r.markSpill} 伤害`);
  if (r.burnSpill) t.push(`满溢：你施加的灼烧超出上限的每层改为 ${r.burnSpill} 伤害`);
  if (r.detEachAll) t.push('规则改写：你的引爆会连锁——其余每个有搭档星痕的敌人也各被引爆一次（只算这张牌的引爆加成）');
  if (r.detPer) t.push(`你的引爆每层再 +${r.detPer} 伤害`);
  if (r.once) {   // v1.7 一次性补给：拿到时立刻结算，然后碎裂（不进战斗）
    const o = r.once, fx = [];
    if (o.heal) fx.push(r.shared ? `两人各回复 ${o.heal} 生命` : `回复 ${o.heal} 生命`);
    if (o.maxHp) fx.push(r.shared ? `两人最大生命各 +${o.maxHp}` : `最大生命 +${o.maxHp}`);
    if (o.upRand) fx.push(r.shared ? `两人各随机升级 ${o.upRand} 张牌` : `随机升级 ${o.upRand} 张牌`);
    if (o.gold) fx.push(`获得 ${o.gold} 金币`);
    t.push(`一次性：拿到时${fx.join('、')}，然后碎裂`);
  }
  if (r.detBurnPer) t.push(`你的引爆每层再让目标灼烧 ${r.detBurnPer}`);
  if (r.keepBlockPct || r.keepThornsPct) t.push([r.keepBlockPct ? `回合开始你的格挡${r.keepBlockPct >= 100 ? '不消失' : `只减到 ${r.keepBlockPct}%`}` : '', r.keepThornsPct ? `反击${r.keepThornsPct >= 100 ? '不消失' : `只减到 ${r.keepThornsPct}%`}` : ''].filter(Boolean).join('，'));
  if (r.burnNoDecay) t.push('灼烧不再减半');
  if (r.thinEnergy) t.push(`牌组不超过 ${r.thinEnergy.max} 张时，每场战斗第一回合 +${r.thinEnergy.n} 能量`);
  if (r.markTutor) t.push(`每回合你第一次刻印后，若搭档手里没有引爆牌，搭档从抽牌堆检索 ${r.markTutor} 张引爆牌（算输送抽牌）`);
  if (r.decayOne) t.push(`你的星痕在敌人出手前只减 ${r.decayOne} 层，不再减半`);
  if (r.autoMark) t.push(`每回合搭档第一次对没有你的星痕的敌人打出引爆牌时，你先给它刻印 ${r.autoMark}`);
  if (r.loadSpill) t.push(`满溢：你装填超出上限的每发改为对生命最低的敌人 ${r.loadSpill} 伤害`);
  if (r.shotReload) t.push(`每回合第一次射出后，再装填 ${r.shotReload}`);
  return { id, name: r.name, rarity: r.rarity, starter: r.starter, shared: r.shared, char: r.char, source: r.source, boss: r.source === 'boss', text: t.join('。') + '。' };
}

/* ---------- 首领星座盘 + 合体技（src/core/constellation.js）---------- */
/** 星座盘视图（显示类：对呈现状态也能调）：没有星座盘时 null。
 *  {id, name, eid, slots: [{i, id, label, x, y, match, lit: 'p1'|'p2'|null}], shapes: [{id, name, slots: [下标], text, formedThisTurn}],
 *   formed, comboAt, unlocked, used, ready: {p1, p2}, combo: {id, name, cost, text}, perTurn, turnFormed} */
function constellationView(s) { return boardView(ENEMIES, s); }

/** 不看目标的星位提示（手牌悬停用；显示类）：这张牌按费用 / 类型会点亮哪颗（slot，-1 = 没有可点的），
 *  引爆牌另给 detSlot（打出时真的引爆了才点亮）。没有星座盘时 null。 */
function starHint(s, pid, uid) {
  const st = s.const, cfg = boardCfg(ENEMIES, st);
  if (!st || !cfg || st.used) return null;
  const p = s.players[pid];
  const inst = p && (p.hand.find((c) => c.uid === uid) || null);
  const c = inst ? cardOf(s, inst) : defOf(s, uid);
  if (!c) return null;
  const paid = c.x ? p.energy : costOf(s, p, c);
  const dust = !!(st.dust && !st.dust[pid] && relicNum(s, p, 'starDust'));   // 维迦的星屑：第一颗星带出一颗相邻星
  const pl = planLights(cfg, st, pid, { paid, type: cardType(c), det: false, mark: false, dust });
  const slot = pl.length ? pl[0].slot : -1;
  let detSlot = -1;
  if (isDetCard(c)) detSlot = chooseSlot(cfg, { lit: st.lit.map((l, i) => (i === slot ? { by: pid, age: 0 } : l)), turn: st.turn, blocked: st.blocked, rot: st.rot, closed: st.closed, only: st.only, segs: st.segs }, pid, (m) => !!m.det);
  // 暗星盘：落点还没显形就不提示位置（只说会不会连成）
  return { slot: slot >= 0 && isHidden(cfg, st, slot) ? -1 : slot, detSlot: detSlot >= 0 && isHidden(cfg, st, detSlot) ? -1 : detSlot, forms: pl.length && pl[0].forms ? pl[0].forms : [] };
}

/** 精确的星位预览（结算类，只在空闲时调）：clone + apply，读 constLight / constForm 事件。
 *  {lights: [{slot, by, cause}], forms: [{shape, name}], unlocked}；指令不合法或没有星座盘时 null。 */
function starPreview(s, cmd) {
  if (!s.const || s.const.used || validate(s, cmd)) return null;
  const c = clone(s);
  const r = apply(c, cmd);
  const out = { lights: [], forms: [], unlocked: false };
  for (const ev of r.events) {
    if (ev.type === 'constLight') out.lights.push({ slot: ev.slot, by: ev.by, cause: ev.cause });
    else if (ev.type === 'constForm') { out.forms.push({ shape: ev.shape, name: ev.name }); if (ev.unlocked && !s.const.unlocked) out.unlocked = true; }
  }
  return out;
}

/** 合体按钮（显示类）：{show, unlocked, used, on: 本人已按下, partnerOn, ok, reason, cost, name, formed, need}。没有星座盘时 null。
 *  ok / reason 与 apply 同一校验（reason 是 REJECT 键；文案用 REJECT_TEXT）。 */
function comboView(s, pid) {
  const v = boardView(ENEMIES, s);
  if (!v || !v.combo) return null;
  const q = pid === 'p1' ? 'p2' : 'p1';
  const on = !!v.ready[pid];
  const r = validate(s, { type: 'combo', pid, on: !on });
  const out = { show: true, unlocked: v.unlocked, used: v.used, on, partnerOn: !!v.ready[q] || s.players[q].down, ok: !r, reason: r || null,
    cost: v.combo.cost, name: v.combo.name, text: v.combo.text, formed: v.formed, need: v.comboAt, dmg: v.combo.dmgNow };   // dmg：现在按下的伤害（按钮下的一句话用）
  // 两档合体技（归途星径）：现在放 dmg、等全部图形都成立放 dmgFull；note 是按钮下的一句话
  // v1.8：本场连星配色 → 招式；"再由谁多点 1 颗就换招"；攒着时剩余回合；首领星障
  if (v.combo.kind) {
    const K = s.rules.comboKinds, kn = { lock: 'comboLock', burst: 'comboBurst', duo: 'comboDuo', rimeSeal: 'comboRimeSeal', iceFire: 'comboIceFire' };
    const t = v.tally || { p1: 0, p2: 0 }, kOf = (a, b) => comboKindOf(s, { tally: { p1: a, p2: b } });
    const alt = [];
    for (const q2 of ['p1', 'p2']) { const k2 = kOf(t.p1 + (q2 === 'p1' ? 1 : 0), t.p2 + (q2 === 'p2' ? 1 : 0)); if (k2 !== v.combo.kind) alt.push({ pid: q2, kind: k2, name: K[k2].name }); }
    const owner = s.enemies.find((e) => e.id === v.eid);
    Object.assign(out, { kind: v.combo.kind, kindName: K[v.combo.kind].name, kindText: keyword(kn[v.combo.kind]).text, tally: { p1: t.p1, p2: t.p2 }, alt,
      holdLeft: v.unlocked && !v.used ? Math.max(0, (v.holdMax || 0) - (v.hold || 0)) : null, holdMax: v.holdMax || 0, ward: owner ? owner.ward || 0 : 0 });
  }
  if (v.combo.pctFull != null) {
    Object.assign(out, { dmg: v.combo.dmgNow, dmgFull: v.combo.dmgFull, full: v.combo.full });
    out.note = v.combo.full ? `四段全亮：现在放 ${v.combo.dmgNow}` : `现在放 ${v.combo.dmgNow}，等第 ${v.segMax} 段放 ${v.combo.dmgFull}`;
  }
  return out;
}

/* ---------- v1.9 合体技配方（局内 UI 岗：星位盘旁的"还差什么"清单）---------- */
const RECIPE_TYPE = { attack: '攻击', skill: '技能', power: '能力', trap: '伏星' };
/** 星位条件 → 玩家读得懂的一句（"1 费牌" / "攻击牌" / "引爆" / "刻印"）；暗星盘没显形 = '?'。 */
function recipeLabel(m) {
  if (!m) return '?';
  if (m.det) return '引爆';
  if (m.mark) return '刻印';
  if (m.any) return '任意牌';
  if (m.cost != null) return `${m.cost} 费牌`;
  if (m.costMin != null || m.costMax != null) return m.costMax == null ? `${m.costMin} 费以上` : !m.costMin ? `${m.costMax} 费以下` : `${m.costMin}–${m.costMax} 费`;
  if (m.type) return `${RECIPE_TYPE[m.type] || m.type}牌`;
  if (m.notType) return `非${RECIPE_TYPE[m.notType] || m.notType}牌`;
  return '?';
}
/** 手里有几张能点这颗星（粗算：费用按现价 / X 费按当前能量；引爆星 = 引爆牌；刻印星 = 带刻印关键词的牌）。没显形 = null。 */
function recipeHave(s, p, m) {
  if (!m || !p) return null;
  let n = 0;
  for (const inst of p.hand) {
    const c = cardOf(s, inst);
    if (!c) continue;
    if (m.det) { if (isDetCard(c)) n++; continue; }
    if (m.mark) { if (c.kw && c.kw.includes('mark')) n++; continue; }
    if (matchCard(m, { paid: c.x ? p.energy : costOf(s, p, c), type: cardType(c) })) n++;
  }
  return n;
}
/** v1.9 合体技配方（显示类，只读；对呈现状态也能调）。不是首领星位盘 / 盘没配合体技 → null。
 *  返回 {formed, comboAt, more: 解锁还差几个连星, unlocked, used, tally: {p1, p2}|null, holdLeft, now: 现在按下是哪种,
 *        kinds: [{kind: 'duo'|'lock'|'burst'|null(旧口径), name, by: 要多点的一方 'p1'|'p2'|'both'|null(duo),
 *                 now: 现在的配色就是它, ready: 现在就能按出它, reachable, shapes: 还要连几个连星才能按出它（含解锁）|null,
 *                 shape: {id, name}|null 建议先连的图形, progress: {lit, need} 这个图形亮了几颗 / 共几颗,
 *                 perPlayer: {p1: [{label, n, have}], p2: [...]} 这个图形里每人还要点的星（label 条件、n 颗、have 手里能点的张数）,
 *                 order: 顺序要求（一句）, hint: 一句话总结}]}
 *  简化口径（写给玩家看的，和结算的差别）：
 *   ① 每种招式只规划"下一个连星"：在还能连的图形里挑离目标配色最近、空位最少的一个（并列取靠前的）；还要连几个按"每个都照这个配色"估（shapes）。
 *   ② 招式按"连成后的配色记账"判定（结算按按下那一刻的记账；之后再连星还会改）。
 *   ③ 不模拟每回合连星上限（perTurn / twins）、轮转盘下回合的转动、经纬盘"本回合指定图形"；本回合已连满时 hint 提示下回合再连。
 *   ④ 星位落点由点亮规则自动挑（chooseSlot），配方只按条件分人；have 只按费用 / 类型 / 引爆牌 / 刻印关键词粗算，不看能力让攻击附带刻印、星屑带出的相邻星。
 *   ⑤ 被占位的星位要先引爆清掉：label 后缀"（先引爆清占位）"；暗星盘没显形的星位 label '?'、have null。 */
function comboRecipes(s) {
  const v = boardView(ENEMIES, s);
  if (!v || !v.combo) return null;
  const R = s.rules || RULES, KD = R.comboKinds || {}, lean = (R.ward && R.ward.lean) || 2, LN = R.comboLean || {};
  const t = v.tally ? { p1: v.tally.p1, p2: v.tally.p2 } : null;
  const d0 = t ? t.p1 - t.p2 : 0;
  const nm = (pid) => (s.players[pid] && s.players[pid].name) || (pid === 'p1' ? '1P' : '2P');
  const oth = (pid) => (pid === 'p1' ? 'p2' : 'p1');
  const now = t ? comboKindOf(s, { tally: t }) : null;
  const more = Math.max(0, v.comboAt - v.formed);
  const holdLeft = v.unlocked && !v.used ? Math.max(0, (v.holdMax || 0) - (v.hold || 0)) : null;
  const list = [];
  if (t) {
    list.push({ kind: comboKindOf(s, { tally: { p1: 0, p2: 0 } }), by: null });
    for (const pid of PIDS) {
      const k = LN[pid];
      if (!k || !KD[k] || k === 'duo') continue;
      const ex = list.find((x) => x.kind === k);
      if (ex) ex.by = 'both'; else list.push({ kind: k, by: pid });
    }
  } else list.push({ kind: null, by: null });
  // 配色离目标还差多少：≥ 0 = 已达标（越大越稳）
  const score = (k, d) => (k.kind === null ? 0 : k.by === null ? (lean - 1) - Math.abs(d) : k.by === 'both' ? Math.abs(d) - lean : (k.by === 'p1' ? d : -d) - lean);
  // 候选：还能连的图形 × 空位的每种分人（按图形模式判能不能成立）
  const cands = [];
  v.shapes.forEach((sh, j) => {
    if (sh.done) return;
    const idx = sh.slots;
    if (idx.some((i) => v.slots[i].closed)) return;
    const free = idx.filter((i) => !v.slots[i].lit);
    if (free.length > 10) return;
    const mode = v.modes ? v.modes[j] : undefined;
    const base = idx.map((i) => v.slots[i].lit);
    const asg = [];
    for (let mask = 0; mask < 1 << free.length; mask++) {
      const cols = base.slice();
      free.forEach((i, b) => { cols[idx.indexOf(i)] = mask & (1 << b) ? 'p2' : 'p1'; });
      if (!shapeOk({ mode }, cols, true)) continue;
      asg.push({ cols, g: cols.filter((c) => c === 'p1').length - cols.filter((c) => c === 'p2').length });
    }
    if (asg.length) cands.push({ j, sh, idx, free, mode, base, asg });
  });
  const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  const kinds = list.map((k) => {
    const name = k.kind ? KD[k.kind].name : v.combo.name;
    const sc0 = score(k, d0);
    let best = null;
    for (const c of cands) for (const a of c.asg) {
      const sc = score(k, d0 + a.g);
      const key = [-Math.min(sc, 0), c.free.length, -sc, c.j];
      if (!best || cmp(key, best.key) < 0) best = { key, c, a, sc };
    }
    const out = { kind: k.kind, name, by: k.by, now: k.kind === now, ready: !!(v.unlocked && !v.used && k.kind === now), reachable: false, shapes: null,
      shape: null, progress: { lit: 0, need: 0 }, perPlayer: { p1: [], p2: [] }, order: '', hint: '' };
    // 还要连几个：配色已达标 → 只看解锁；一个图形就达标 → 1；否则按每个图形同样的推进量估
    let need = null;
    if (sc0 >= 0) need = 0;
    else if (best && best.sc >= 0) need = 1;
    else if (best && best.sc > sc0) need = 1 + Math.ceil(-best.sc / (best.sc - sc0));
    if (need != null && !v.used) { out.reachable = true; out.shapes = Math.max(more, need); }
    if (best) {
      const { c, a } = best;
      out.shape = { id: c.sh.id, name: c.sh.name };
      out.progress = { lit: c.idx.length - c.free.length, need: c.idx.length };
      for (const pid of PIDS) {
        const g = new Map();
        for (const i of c.free) {
          if (a.cols[c.idx.indexOf(i)] !== pid) continue;
          const sl = v.slots[i], label = (sl.hidden ? '?' : recipeLabel(sl.match)) + (sl.blocked ? '（先引爆清占位）' : '');
          const it = g.get(label) || { label, n: 0, have: sl.hidden ? null : recipeHave(s, s.players[pid], sl.match) };
          it.n++;
          g.set(label, it);
        }
        out.perPlayer[pid] = [...g.values()];
      }
      // 顺序（缺省模式）：最后一颗不能让整个图形只有一种颜色 → 已亮的只有 C 色时，另一位要先点，C 才能补最后一颗
      const lit = new Set(c.base.filter(Boolean));
      const mine = (pid) => c.free.filter((i) => a.cols[c.idx.indexOf(i)] === pid).length;
      const C = lit.size === 1 ? [...lit][0] : null;
      out.order = c.mode === 'each2' ? '两人各至少点 2 颗'
        : c.mode === 'alt' ? '三颗一线：两端同一人点，中间换另一人'
        : lit.size >= 2 ? '顺序随意'
        : C ? (mine(C) ? `${nm(oth(C))}要先点，${nm(C)}才能补最后一颗` : `剩下的都由${nm(oth(C))}点`)
        : '两人都要点：先点的那位补不上最后一颗';
    }
    const hs = [];
    if (v.used) hs.push('本场合体技已用过');
    else {
      if (k.by === null && k.kind) hs.push(Math.abs(d0) < lean ? `两人点得差不多（相差小于 ${lean} 颗）就是${name}` : `${nm(d0 > 0 ? 'p2' : 'p1')}要多点 ${Math.abs(d0) - lean + 1} 颗追平`);
      else if (k.by === 'both') hs.push(sc0 >= 0 ? `配色已偏向一方：保持住` : `任一人比搭档多点 ${-sc0} 颗`);
      else if (k.by) hs.push(sc0 >= 0 ? `配色已偏向${nm(k.by)}：保持住` : `${nm(k.by)}要比${nm(oth(k.by))}多点 ${-sc0} 颗`);
      if (more > 0) hs.push(`还差 ${more} 个连星解锁`);
      if (v.turnFormed >= (v.perTurn || 1)) hs.push('本回合的连星次数已用完，下回合再连');
      if (!out.reachable && k.kind) hs.push('剩下的图形配不出这种配色');
    }
    out.hint = hs.join('；');
    // —— 界面草图要的字段（局内 UI 岗 合体技引导_v2 第 6 页）——
    const kn = { lock: 'comboLock', burst: 'comboBurst', duo: 'comboDuo', rimeSeal: 'comboRimeSeal', iceFire: 'comboIceFire' };
    out.dmg = k.kind && KD[k.kind] && v.combo.dmgNow != null && now && KD[now] ? Math.floor(v.combo.dmgNow / (KD[now].mul || 1) * (KD[k.kind].mul || 1)) : v.combo.dmgNow;   // 现在按下这种的伤害（含幕比例 × 招式倍率）
    out.fx = k.kind && kn[k.kind] ? [keyword(kn[k.kind]).text] : [v.combo.text || ''];
    out.cond = hs[0] || '';
    out.when = v.turnFormed >= (v.perTurn || 1) ? 'next' : 'now';
    out.slots = {};
    if (best) for (const i of best.c.free) out.slots[v.slots[i].id] = best.a.cols[best.c.idx.indexOf(i)];
    out.orderCode = !best ? 'free' : best.c.mode === 'each2' ? 'each2' : best.c.mode === 'alt' ? 'alt' : /顺序随意|剩下的都由/.test(out.order) ? 'free' : 'lastBy';
    out.plan = best ? [{ shape: out.shape.id, name: out.shape.name, when: out.when, by: out.perPlayer, slots: out.slots }] : [];
    out.alt = null;
    if (t && k.kind && !out.now && v.unlocked && !v.used) for (const q of PIDS) { const k2 = comboKindOf(s, { tally: { p1: t.p1 + (q === 'p1' ? 1 : 0), p2: t.p2 + (q === 'p2' ? 1 : 0) } }); if (k2 === k.kind) { out.alt = { to: k.kind, who: q, n: 1 }; break; } }
    return out;
  });
  const owner = s.enemies.find((e) => e.id === v.eid);
  const byKind = {};
  for (const k of kinds) if (k.kind) byKind[k.kind] = k;
  return { formed: v.formed, comboAt: v.comboAt, more, unlocked: v.unlocked, used: v.used, tally: t, holdLeft, now, cur: now, ready: !!(v.unlocked && !v.used), ward: owner ? owner.ward || 0 : 0, kinds, byKind };
}

/** 战斗里遗物的触发计数（显示类，只读；局内 UI 岗 2026-11-21：顶栏遗物排的浮签写"本场还剩几次"）。
 *  返回 {遗物 id: {used, cap}}：cap = 本场上限（一次性的 = 1）。计数字段与 engine 同源：个人记 player.bc，共鸣记 state.rc；没有计数的遗物不出现。 */
function relicCounters(s, pid) {
  const p = s && s.players && s.players[pid];
  if (!p) return {};
  const bc = p.bc || {}, rc = s.rc || {}, bRel = bc.rel || {}, rRel = rc.rel || {}, R = s.relics || {}, out = {};
  for (const id of [...(R[pid] || []), ...(R.shared || [])]) {
    const r = RELICS[id];
    if (!r) continue;
    const put = (used, cap) => { if (cap > 0) out[id] = { used: Math.min(used || 0, cap), cap }; };
    if (r.freeTraps) put(id in bRel ? bRel[id] : bc.freeTraps, r.freeTraps);
    else if (r.echoPlus) put(id in bRel ? bRel[id] : bc.fork, r.echoPlus.cap);
    else if (r.flipAllyDraw) put(id in bRel ? bRel[id] : bc.flute, r.flipAllyDraw.cap);
    else if (r.trapStay) put(id in bRel ? bRel[id] : bc.trapStay, r.trapStay);
    else if (r.detOwnerBlock) put(id in rRel ? rRel[id] : rc.moon, r.detOwnerBlock.cap);
    else if (r.firstDetEnergy || r.firstDetDmg) {
      const eDone = !r.firstDetEnergy || (id in bRel ? bRel[id] > 0 : !!bc.firstDet);
      const dDone = !r.firstDetDmg || (bRel[id + ':dmg'] > 0);
      put(eDone && dDone ? 1 : 0, 1);
    }
    else if (r.turnDraw) put(bRel[id] || 0, 1);
    else if (r.firstEchoLoad) put(id in bRel ? bRel[id] : (bc.firstEcho ? 1 : 0), 1);
    else if (r.firstFreeze) put(id in bRel ? bRel[id] : (bc.firstFreeze ? 1 : 0), 1);
    else if (r.firstAttack) put(id in bRel ? bRel[id] : (bc.firstAttack ? 1 : 0), 1);
    else if (r.firstFireMark) put(bRel[id] || 0, 1);
    else if (r.statusWarm) put(id in bRel ? bRel[id] : (bc.warm ? 1 : 0), 1);
    else if (r.sporeWeak) put(id in bRel ? bRel[id] : (bc.sporeEcho ? 1 : 0), 1);
    else if (r.firstDetDrawBoth || r.firstDetSelfBlock) put(id in rRel ? rRel[id] : (rc.beacon ? 1 : 0), 1);
    else if (r.firstSingleBlock) put(id in rRel ? rRel[id] : (rc.fawn ? 1 : 0), 1);
    else if (r.coverDraw) put(id in rRel ? rRel[id] : (rc.beaconCover ? 1 : 0), 1);
    else if (r.turnBoth || r.turnEnergyBoth) put(rRel[id] || 0, 1);
    else if (r.downAid) put(id in rRel ? rRel[id] : (rc.thread ? 1 : 0), 1);
  }
  return out;
}

/** v1.9 锻星：升级前后对照（锻星 / 奖励"已升级"界面用）。null = 没有升级版。
 *  {id, name, before: {cost}, after: {cost}, tags: [{k, label}]（质变，去重）, nums: [{k, from, to}]（数值变化）, big（有质变）, basic（起始打击 / 防御：只有 +3）, aoe（升级后是全体）} */
function upgradeDiff(id) {
  const a = CARDS[id], b = CARDS_UP[id];
  if (!a || !a.up || !b) return null;
  const tags = [], add = (k, label) => { if (!tags.some((x) => x.k === k)) tags.push({ k, label }); };
  const hits = (c) => (typeof c.hits === 'number' ? c.hits : 1);
  if (b.cost < a.cost) add('cost', `费用 ${a.cost}→${b.cost}`);
  if (typeof b.hits === 'number' && hits(b) > hits(a)) add('hits', `多段 ${hits(a)}→${hits(b)}`);
  if ((b.hitsIfTaunt || 0) > (a.hitsIfTaunt || 0)) add('hits', `嘲讽时 ${a.hitsIfTaunt || 1}→${b.hitsIfTaunt} 段`);
  if (b.target === 'allEnemies' && a.target !== 'allEnemies') add('aoe', '变全体');
  if (b.retain && !a.retain) add('retain', '保留');
  if (a.exhaust && !b.exhaust) add('exhaust', '不再消耗');
  const cap = ['markCapUp', 'burnCapUp', 'ammoCapUp', 'detCapUp', 'markCapPlus', 'burnCapPlus', 'ammoCapPlus'].reduce((n, k) => n + Math.max(0, (b[k] || 0) - (a[k] || 0)), 0);
  if (cap) add('cap', `破限 +${cap}`);
  if (b.spill && !a.spill) add('spill', '满溢');
  if (b.onDet && !a.onDet) add('det', '引爆加成');
  if (b.fuse && !a.fuse) add('fuse', '引信');
  if (b.trap && b.trap.both && !(a.trap && a.trap.both)) add('both', '兼得');
  if (b.keepHalf && !a.keepHalf) add('keep', '留存');
  if (b.thorns && !a.thorns) add('thorns', '加反击');
  if ((b.blockBoth && !a.blockBoth) || (b.allyDetBoost && !a.allyDetBoost) || (b.drawAlly && !a.drawAlly) || (b.cleanseBoth && !a.cleanseBoth)) add('duo', '惠及搭档');
  if (b.detRefund && a.detRefund && b.detRefund.energy > a.detRefund.energy) add('free', '引爆满即免费');
  if (b.echoUp && !a.echoUp) add('echo', '回响');
  if (b.xPlus && !a.xPlus) add('x', 'X +1');
  if (b.draw && !a.draw) add('draw', '加抽牌');
  if (b.vuln && !a.vuln) add('vuln', '加易伤');
  if (a.char === 'rin') {
    if (b.keepArmor && !a.keepArmor) add('keepArmor', '保留霜铠');
    if (b.halfEdge && !a.halfEdge) add('halfEdge', '保留半数凝锋');
    if (b.frostIfArmor && !a.frostIfArmor) add('frostIfArmor', '有霜铠冻伤 +' + b.frostIfArmor);
    if (b.halfArmorSpend && !a.halfArmorSpend) add('halfArmorSpend', '霜铠只失一半');
    const fields = { frost: '冻伤', detFrost: '引爆冻伤', frostCap: '冻伤上限', edgeCap: '凝锋上限', armorAlly: '搭档霜铠', allCaps: '冰系上限', linkFrost: '连携冻伤', findFrost: '检索冻伤牌', edge: '凝锋' };
    for (const [key, label] of Object.entries(fields)) {
      const diff = (b[key] || 0) - (a[key] || 0);
      if (diff > 0) add(key, label + ' +' + diff);
    }
    if (b.trap?.dawn?.edgeCap && !a.trap?.dawn?.edgeCap) add('edgeCap', '凝锋上限 +' + b.trap.dawn.edgeCap);
    if (b.iceBacklash < a.iceBacklash) add('iceBacklash', '反噬减轻');
    if (b.draw > a.draw) add('draw', '多抽 ' + (b.draw - a.draw) + ' 张');
    if (b.markHit && !a.markHit) add('markHit', '每段刻印');
  }
  const nums = [];
  for (const k of ['dmg', 'block', 'blockAny', 'blockBoth', 'blockAlly', 'blockDouble', 'blockPerTrap', 'thorns', 'det', 'mark', 'markHit', 'burn', 'burnHit', 'burnAll', 'load', 'draw', 'drawAlly', 'vuln', 'str', 'keepBlock', 'blockBurst', 'thornsDouble', 'intercept', 'trapBonus', 'linkBlock', 'linkMark', 'detBoost', 'allyDetBoost', 'purge', 'pickDiscard', 'spill', 'armor', 'frostHit', 'frostAll', 'edge', 'plusIfPartnerMark'])
    if (typeof a[k] === 'number' && typeof b[k] === 'number' && a[k] !== b[k]) nums.push({ k, from: a[k], to: b[k] });
  return { id, name: a.name, before: { cost: a.cost }, after: { cost: b.cost }, tags, nums, big: tags.length > 0, basic: id === 'strike' || id === 'defend', aoe: b.target === 'allEnemies' };
}
/** v1.9 格挡 / 反击的保留比例（守势破限的界面标识）：{block, thorns}（0 / 50 / 100）。 */
function keepInfo(s, pid) {
  const p = s.players[pid];
  if (!p) return { block: 0, thorns: 0 };
  return { block: Math.min(100, relicNum(s, p, 'keepBlockPct')), thorns: Math.min(100, relicNum(s, p, 'keepThornsPct')) };
}
/** v1.9 检定失败后果的显示：{kind, n, text}（数字按当前阶段生命现算）。 */
function failInfo(f, e, s) {
  if (f.rage) {
    const add = Math.ceil((e.maxHp || 0) / actHpOf(s, e.key) * (s.rules.rageStep || 0) * f.rage);
    const strPart = f.str ? `力量 +${f.str}，` : '';
    return { kind: 'rage', n: f.rage, text: `狂暴：${strPart}之后的打断值 +${add}` };
  }
  if (f.block) { const n = Math.ceil(e.maxHp * f.block); return { kind: 'block', n, text: `护盾：获得 ${n} 格挡` }; }
  if (f.heal) { const n = Math.ceil(e.maxHp * f.heal); return { kind: 'heal', n, text: `回复 ${n} 生命` }; }
  return null;
}
/** v1.8 打断口径（统一，只读）：这名敌人这回合的招式能不能被打断、怎么打断、进度。界面显示蓄力 / 打断进度用。
 *  ways：damage（蓄力招：本玩家回合累计受到 ≥ need 伤害，含被格挡的，换成 broken 招）| shield（星盾招：先把它的格挡打光，这一招减半）| lock（合体技「星锁」：整招作废）。
 *  虚弱只削弱、不打断。返回 null = 没有意图。 */
function interruptInfo(s, eid) {
  const e = enemyOf(s, eid);
  if (!e || !e.alive || !e.intentId) return null;
  if (e.frozen && !isBossEnemy(e)) return { canInterrupt: false, frozen: true, charged: false, window: 'none', ways: [], need: 0, progress: 0, next: null };
  if (e.dazed) return { canInterrupt: false, dazed: true, charged: false, window: 'none', ways: [], need: 0, progress: 0, next: null };
  const def = ENEMIES[e.key], m = def && def.moves ? def.moves[e.intentId] : null;
  if (!m) return null;
  const ways = [], bk = breakAtOf(s, e, m);
  if (bk) ways.push({ kind: 'damage', need: bk, progress: Math.min(bk, e.chargeDmg || 0), to: 'daze' });
  if (m.halveIfShieldBroken) ways.push({ kind: 'shield', need: e.block || 0, progress: 0, broken: !!e.shieldBroken });
  { const c0 = isCheckMove(e, e.intentId) ? checkOf(e.key) : null;   // v1.9 清场检定：还剩几个部件（清光 = 打断）
    if (c0 && c0.adds) { const n = s.enemies.filter((x) => x.alive && x.owner === e.id && x.key === c0.adds).length; if (n) ways.push({ kind: 'clear', need: n, progress: 0, adds: c0.adds, name: ENEMIES[c0.adds] ? ENEMIES[c0.adds].name : '', to: 'daze' }); } }
  const st = s.const;
  if (st && st.eid === e.id && st.unlocked && !st.used && comboKindOf(s, st) === 'lock') ways.push({ kind: 'lock', need: 1, progress: 1 });
  // 读条预告：下一招（循环里的下一步；有条件换招 pickMove 的敌人推不出 → null）
  const loop = e.phase === 2 && def.phase2 && def.phase2.loop ? def.phase2.loop : def.loop || [];
  const nid = !def.pickMove && loop.length && !e.transition ? loop[((e.step || 0) + 1) % loop.length] : null, nm = nid ? def.moves[nid] : null;
  const ck = isCheckMove(e, e.intentId) ? checkOf(e.key) : null;   // v1.9 压力检定：打不断的失败后果
  const fail = ck ? failInfo(ck.fail, e, s) : null;
  return { canInterrupt: ways.length > 0, dazed: false, charged: isCharged(m) || !!ck, fail, forgeDetPer: ck?.forgeDetPer || 0, window: s.phase === 'player' ? 'player' : 'none', ways, need: ways[0] ? ways[0].need : 0, progress: ways[0] ? ways[0].progress : 0,
    next: nm ? { move: nid, label: nm.label, charged: isCharged(nm), in: 2 } : null };
}

const warned = new Set();
/** 关键词说明。缺词时返回通用词并 console.warn（每个键只警告一次），绝不把键名给玩家。 */
function keyword(id) {
  const k = KEYWORDS[id];
  if (k) return { name: k.name, text: k.text };
  if (!warned.has(id)) { warned.add(id); console.warn('[core] 缺少关键词说明：' + id); }
  return { name: '效果', text: '（说明待补）' };
}

/* ---------- v1.8 星露（src/core/data/items.js）：文案与合法目标（界面只读这里，不自己拼数字） ---------- */
/** 一瓶星露的效果短句（fx = itemFx 的结果）；who = 'both' 时每项前加"各"。 */
function itemFxText(fx, who) {
  const each = who === 'both' ? '各' : '', t = [];
  if (fx.heal) t.push(`${each}回复 ${fx.heal} 生命`);
  if (fx.block) t.push(`${each}获得 ${fx.block} 格挡`);
  if (fx.str) t.push(`本场${each}获得 ${fx.str} 力量`);
  if (fx.endBlock) t.push(`本场每回合结束时${each}获得 ${fx.endBlock} 格挡`);
  if (fx.recover) t.push(`${each}从弃牌堆取回 ${fx.recover} 张最高费牌`);
  if (fx.dupCard) t.push(`本回合${each}下一张攻击或技能牌额外结算 ${fx.dupCard} 次`);
  if (fx.halfDmg) t.push(`本回合${each}受到的攻击伤害减半`);
  if (fx.draw) t.push(`${each}抽 ${fx.draw} 张`);
  if (fx.energy) t.push(`本回合${each} +${fx.energy} 能量`);
  if (fx.load) t.push(`装填 ${fx.load}`);
  if (fx.ammoCapUp) t.push(`本场转轮上限 +${fx.ammoCapUp}`);
  if (fx.dmg) t.push(`造成 ${fx.dmg} 伤害`);
  if (fx.aoeDmg) t.push(`对所有敌人各造成 ${fx.aoeDmg} 伤害`);
  if (fx.mark) t.push(`目标刻上你颜色的星痕 ${fx.mark} 层`);
  if (fx.burn) t.push(`目标灼烧 ${fx.burn}`);
  if (fx.burnCapUp) t.push(`本场灼烧上限 +${fx.burnCapUp}`);
  if (fx.frost) t.push(`目标冻伤 ${fx.frost}`);
  if (fx.selfEdge) t.push(`你获得 ${fx.selfEdge} 层凝锋`);
  if (fx.selfArmor) t.push(`你获得 ${fx.selfArmor} 层霜铠`);
  if (fx.vuln) t.push(`目标易伤 ${fx.vuln}`);
  if (fx.weak) t.push(`目标虚弱 ${fx.weak}`);
  if (fx.wardCut) t.push(`有星障时星障 −${fx.wardCut}%`);
  if (fx.form) t.push(`首领星位盘的连星进度 +${fx.form}（够了就解锁合体技，星障按连星削一档）`);
  return t.join('，');
}
const ITEM_WHO = { ally: '自己或搭档：', enemy: '一名敌人：', allEnemies: '全体敌人：', board: '首领战：', both: '你和搭档' };
/** 星露的显示信息：{id, name, rarity, target, text, allyText, outOfBattle}。text = 完整效果（含目标说明）；allyText = 投给搭档 +50% 后的文案（不是"自己或搭档"类为 null）。 */
function itemView(id) {
  const it = ITEMS[id];
  if (!it) return null;
  let text = ITEM_WHO[it.target] + itemFxText(itemFx(id, false), it.target === 'both' ? 'both' : '');
  if (it.target === 'ally') text += '。投给搭档效果 +50%';
  if (it.outOfBattle) text += '。战斗外也能喝';
  return { id, name: it.name, rarity: it.rarity, target: it.target, text,
    allyText: it.target === 'ally' ? '投给搭档：' + itemFxText(itemFx(id, true), '') : null, outOfBattle: !!it.outOfBattle };
}
/** 用 pid 第 slot 瓶星露时的候选目标：[{ref, ok, reason, ally}]。ally 类：两名角色（选搭档 = 投给他，ally: true）；enemy 类：存活的敌人；
 *  board / both 类：一项 ref = null（指令 target 给 null）。reason = 拒绝原因键（REJECT_TEXT 有中文），与 apply 的校验同一处。空瓶位 → []。 */
function itemTargets(s, pid, slot) {
  const p = s && s.players ? s.players[pid] : null, id = p && Array.isArray(p.items) ? p.items[slot] : null, it = id ? ITEMS[id] : null;
  if (!it) return [];
  const refs = it.target === 'ally' ? PIDS.slice() : it.target === 'enemy' ? s.enemies.filter((e) => e.alive).map((e) => e.id) : [null];
  return refs.map((ref) => {
    const r = validate(s, { type: 'useItem', pid, slot, target: ref });
    return { ref, ok: !r, reason: r || null, ally: it.target === 'ally' && ref !== pid };
  });
}

/* ---------- 能力 buff（CORE_REV 20，制作人 2026-11-22：能力牌打出后在角色脚下显示对应的能力小标，悬停看效果和层数） ----------
 * 常驻效果的字段 = engine 里 powerSum / powerObjs 读的那些（打出时的一次性效果不算）。同名能力合成一项，数值按张数相加
 * （叠加口径见 engine：数值相加、"每回合 / 每场至多"上限相加、晨星誓约每张改向 1 次；tauntDouble / burnNoDecay 是开关，不叠加）。
 * 文案措辞跟卡面（cardText）同源同义，但写成"现在生效"的口气（不写"之后"）；改卡面措辞时这里一起改。 */
const POWER_NUM = ['markCapPlus', 'burnCapPlus', 'ammoCapPlus', 'markSpill', 'burnSpill', 'loadSpill', 'keepBlock', 'thornsMark', 'turnThorns', 'firstMarkPlus',
  'ember', 'turnLoad', 'capEnergy', 'detDraw', 'interceptTurn', 'refill', 'markKeep', 'hitBurnMarked', 'shellBonus', 'bothDetDraw',
  'frostLimit', 'armorLimit', 'edgeLimit', 'allLimits', 'frostSpill', 'freezeLine', 'onFreeze', 'quietEdge', 'reflectFrost', 'armorDraw', 'iceBacklash'];
const POWER_FLAG = ['tauntDouble', 'burnNoDecay', 'noIceDecay'];
const POWER_OBJ = ['onEcho', 'onBigDet', 'onRedirect', 'oath'];
const NO_STACK = `（${TERM('不可叠加')}）`;
function powerSumOf(defs) {
  const v = {};
  for (const d of defs) {
    for (const k of POWER_NUM) if (typeof d[k] === 'number') v[k] = (v[k] || 0) + d[k];
    for (const k of POWER_FLAG) if (d[k]) v[k] = true;
    for (const k of POWER_OBJ) if (d[k] && typeof d[k] === 'object') {
      const o = v[k] || (v[k] = {});
      for (const f in d[k]) if (typeof d[k][f] === 'number') o[f] = f === 'min' ? Math.min(o[f] == null ? d[k][f] : o[f], d[k][f]) : (o[f] || 0) + d[k][f];
    }
  }
  if (v.oath) v.oath = { n: defs.filter((d) => d.oath).length, mark: Math.max(...defs.filter((d) => d.oath).map((d) => d.oath.mark || 0)) };   // 每张改向 1 次、那一次刻它自己的层数
  return v;
}
function powerText(v, p) {
  const t = [];
  if (v.markCapPlus || v.burnCapPlus || v.ammoCapPlus) {
    const cp = [];
    if (v.markCapPlus) cp.push(`你的星痕上限 +${N(v.markCapPlus)}`);
    if (v.burnCapPlus) cp.push(`灼烧上限 +${N(v.burnCapPlus)}（所有敌人）`);
    if (v.ammoCapPlus) cp.push(`你的转轮上限 +${N(v.ammoCapPlus)}`);
    t.push(`${TERM('破限：')}${cp.join('，')}`);
  }
  if (v.markSpill) t.push(`${TERM('满溢：')}你的星痕超出上限的每层改为 ${N(v.markSpill)} 伤害`);
  if (v.burnSpill) t.push(`${TERM('满溢：')}你施加的灼烧超出上限的每层改为 ${N(v.burnSpill)} 伤害`);
  if (v.loadSpill) t.push(`${TERM('满溢：')}你装填超出上限的每发改为对生命最低的敌人 ${N(v.loadSpill)} 伤害`);
  if (v.keepBlock) t.push(`回合开始时格挡不清空，至多保留 ${N(v.keepBlock)}`);
  if (v.turnThorns) t.push(`每回合开始时反击 ${N(v.turnThorns)}`);
  if (v.tauntDouble) t.push(`挺身时反击翻倍${NO_STACK}`);
  if (v.thornsMark) t.push(`你的反击每次触发时，再对攻击者刻印 ${N(v.thornsMark)}`);
  if (v.burnNoDecay) t.push(`灼烧结算后不再减半（所有敌人；${TERM('不可叠加')}）`);
  if (v.onEcho) t.push(`${TERM('呼应：')}` + (v.onEcho.draw ? `抽 ${N(v.onEcho.draw)}（每回合至多 ${N(v.onEcho.cap)} 张）` : `装填 ${N(v.onEcho.load)}（每回合至多 ${N(v.onEcho.cap)} 发）`));
  if (v.onBigDet) t.push(`你一次引爆 ≥ ${N(v.onBigDet.min)} 层时 +${N(v.onBigDet.str)} 力量（每场至多 +${N(v.onBigDet.cap)}${p && p.bc && p.bc.bigDetStr ? `，已得 +${N(p.bc.bigDetStr)}` : ''}）`);
  if (v.onRedirect) t.push(`你替搭档挨打时 +${N(v.onRedirect.block || 0)} 格挡，并对攻击者刻印 ${N(v.onRedirect.mark || 0)}`);
  if (v.oath) t.push(v.oath.n > 1 ? `每个敌方回合，前 ${N(v.oath.n)} 次打向搭档的单体攻击改打你，每次对攻击者刻印 ${N(v.oath.mark)}` : `每个敌方回合，第一次打向搭档的单体攻击改打你，并对攻击者刻印 ${N(v.oath.mark)}`);
  if (v.firstMarkPlus) t.push(`每回合你第一次刻印时多刻 ${N(v.firstMarkPlus)} 层`);
  if (v.ember) t.push(`敌人出手前：灼烧最高、且没有你的星痕的敌人被刻印 ${N(v.ember)}`);
  if (v.turnLoad) t.push(`每回合开始时装填 ${N(v.turnLoad)}`);
  if (v.capEnergy) t.push(`每回合你第一次把一个敌人身上你的星痕刻到上限：+${N(v.capEnergy)} 能量`);
  if (v.detDraw) t.push(`每回合你第一次引爆后，抽 ${N(v.detDraw)}`);
  if (v.interceptTurn) t.push(`每回合开始获得 ${N(v.interceptTurn)} 层迎击`);
  if (v.refill) t.push(`每回合你第一次射出后，装填 ${N(v.refill)}`);
  if (v.markKeep) t.push(`搭档引爆你的星痕后，你的星痕留下 ${N(v.markKeep)} 层（不足 ${N(v.markKeep)} 层则不消耗）`);
  if (v.hitBurnMarked) t.push(`你每段攻击命中有任意星痕的敌人时，灼烧 ${N(v.hitBurnMarked)}`);
  if (v.shellBonus) t.push(`你的焰弹打有负面的敌人时每发 +${N(v.shellBonus)} 伤害`);
  if (v.bothDetDraw) t.push(`本回合两人都引爆过时，下回合两人各多抽 ${N(v.bothDetDraw)} 张`);
  if (v.allLimits) t.push(`冻伤、霜铠、凝锋三项上限各 +${N(v.allLimits)}`);
  if (v.frostLimit) t.push(`冻伤上限 +${N(v.frostLimit)}`);
  if (v.armorLimit) t.push(`霜铠上限 +${N(v.armorLimit)}`);
  if (v.edgeLimit) t.push(`凝锋上限 +${N(v.edgeLimit)}`);
  if (v.frostSpill) t.push(`冻伤超出上限的每层改为 ${N(v.frostSpill)} 伤害`);
  if (v.freezeLine) t.push(`你造成的冻结线 −${N(v.freezeLine)}`);
  if (v.onFreeze) t.push(`每回合首次冻结敌人：抽 1，+1 能量`);
  if (v.quietEdge) t.push(`回合末未出攻击：凝锋 ${N(v.quietEdge)}；开局满锋：+1 能量`);
  if (v.reflectFrost) t.push(`霜铠挡下每招：攻击者冻伤 ${N(v.reflectFrost)}，每回合首次霜铠 +1`);
  if (v.armorDraw) t.push(`每回合霜铠首次挡下攻击：抽 ${N(v.armorDraw)}`);
  if (v.noIceDecay) t.push(`冰系层数不再自然减少${NO_STACK}`);
  if (v.iceBacklash) t.push(`副作用：每回合开始失去 ${N(v.iceBacklash)} 生命（最低留 1 点）`);
  return t.length ? t.join('。') + '。' : '整场持续生效。';
}
/**
 * pid 已生效的能力（脚下状态小标 + 悬停说明用；局内 UI 岗按这个画，不自己从卡表拼）。同名合成一项，顺序 = 第一次打出的先后。
 * @returns {Array<{id: string, name: string, n: number, up: number, stack: boolean, vals: Object, text: string, src: Array<{uid: number, up?: *}>}>}
 *   id 卡 id（图标 / 卡图用）；name 卡名；n 已生效几张（= 层数，小标角上写 ×n，n = 1 不写）；up 其中几张是升级版；
 *   stack false = 含"不可叠加"的开关项（再打一张该项不变）；vals 现在合计的常驻数值（{turnThorns: 4, onEcho: {draw, cap}, oath: {n, mark}…}）；
 *   text 现在合计生效的效果（富文本，同卡面写法，数值已按张数相加）；src 来源卡实例（悬停可列"来自 2 张星棘光纹，1 张已升级"）。
 */
function powerList(s, pid) {
  const p = s && s.players ? s.players[pid] : null;
  if (!p || !p.powers || !p.powers.length) return [];
  const by = new Map();
  for (const inst of p.powers) {
    const d = cardOf(s, inst);
    if (!d) continue;
    let g = by.get(inst.id);
    if (!g) by.set(inst.id, (g = { id: inst.id, name: (CARDS[inst.id] || d).name, n: 0, up: 0, defs: [], src: [] }));
    g.n++; if (d.upgraded) g.up++;
    g.defs.push(d); g.src.push(inst.up != null ? { uid: inst.uid, up: inst.up } : { uid: inst.uid });
  }
  return [...by.values()].map((g) => {
    const vals = powerSumOf(g.defs);
    return { id: g.id, name: g.name, n: g.n, up: g.up, stack: !POWER_FLAG.some((k) => vals[k]), vals, text: powerText(vals, p), src: g.src };
  });
}

export const selectors = Object.freeze({
  itemView, itemTargets, powerList,
  canSheath, canUnsheath, sheathTargets, sheathView,
  canPlay, cardTargets, check, preview, cardView, intentOf, statusList, freezeInfo, incoming, trapGuard, soulOptions, canRevive, pile, keyword,
  passives, trapView, ammoView, transferView, transferHint, relicView,
  constellationView, starHint, starPreview, comboView, comboRecipes, interruptInfo, keepInfo, upgradeDiff, relicCounters,
});

