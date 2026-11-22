/* 战斗里的提示触发（纯函数，node 单测；新手教学岗 2026-11-21）。只读呈现状态的显示字段与事件载荷，不碰规则内部字段。
 * factsOf(ev, S, me)：一个事件 → 候选提示 [{ id, at: {kind, ref}, who? }]（"事实记录"：玩法系统 范例 #1）。
 * stateFacts(S, vm)：空闲时按当前局面 → 候选提示（伏星牌在手、同时出牌、亮牌、星魂之助、唤醒）。
 * guideStep(S, vm)：第一局第一场的引导下一步（先刻印、再让搭档引爆），不改规则数值，只决定高亮哪张牌。 */
import { EV } from '../battle/contracts.js';
import { EV_EXTRA, CARDS, RULES } from '../core/index.js';

const other = (p) => (p === 'p1' ? 'p2' : 'p1');
const cardOf = (c) => (c && CARDS[c.id]) || null;
const kw = (c, k) => { const d = cardOf(c); return !!(d && Array.isArray(d.kw) && d.kw.includes(k)); };
/** 刻印牌：带 mark 关键词、不是伏星（伏星翻开才刻印，不算"先刻印"这一步）。 */
export const isMarkCard = (c) => { const d = cardOf(c); return !!d && d.type !== 'trap' && kw(c, 'mark'); };
export const isDetCard = (c) => kw(c, 'det');
export const isTrapCard = (c) => { const d = cardOf(c); return !!d && d.type === 'trap'; };
const costOf = (c) => { const d = cardOf(c); return d && Number.isFinite(d.cost) ? d.cost : 0; };
const aliveEnemies = (S) => (S && Array.isArray(S.enemies) ? S.enemies.filter((e) => e && e.alive && !e.part) : []);

/** 一个事件 → 候选提示。S = 推进后的呈现状态。 */
export function factsOf(ev, S) {
  if (!ev || !ev.type) return [];
  switch (ev.type) {
    case EV.MARK:
      if (ev.delta > 0 && ev.value > RULES.markCap) return [{ id: 'b.capUp', at: { kind: 'marks', ref: ev.target }, who: ev.color }];   // v1.7 破限：第一次叠过 6 层
      if (ev.delta > 0 && ev.cause !== 'echo' && ev.cause !== 'consume' && ev.cause !== 'decay') return [{ id: 'b.mark', at: { kind: 'marks', ref: ev.target }, who: ev.color }];
      if (ev.cause === 'echo' && ev.delta > 0 && !ev.lethal) return [{ id: 'b.echo', at: { kind: 'marks', ref: ev.target }, who: ev.color }];
      return [];
    case EV.DETONATE: return ev.self ? [{ id: 'b.selfDet', at: { kind: 'actor', ref: ev.target }, who: ev.by }] : [{ id: 'b.det', at: { kind: 'actor', ref: ev.target }, who: ev.by }];   // v1.8 独奏引爆单独一条
    case EV.DAMAGE: return ev.cause === 'spill' ? [{ id: 'b.spill', at: { kind: 'actor', ref: ev.target } }] : [];   // v1.7 满溢：第一次溢出成伤害
    case EV.STATUS:
      if (ev.key === 'ward' && ev.value > 0 && ev.delta > 0) return [{ id: 'b.ward', at: { kind: 'actor', ref: ev.target } }];   // v1.8 星障展开
      return ev.key === 'burn' && ev.value > RULES.burnCap ? [{ id: 'b.capUp', at: { kind: 'actor', ref: ev.target } }] : [];   // v1.7 破限：灼烧第一次超过 6 层
    case EV.TRAP_SET: return [{ id: 'b.trap', at: { kind: 'trap', ref: `${ev.owner}#t${ev.slot}` }, who: ev.by }];
    case EV.INTENT: {
      const it = ev.intent;
      if (!it || !it.target || !(it.dmg > 0 || it.kind === 'attack')) return [];
      const e = S && S.enemies ? S.enemies.find((x) => x.id === ev.eid) : null;
      if (e && !e.alive) return [];
      const at = { kind: 'intent', ref: ev.eid };
      if (it.charged) return [{ id: 'b.charge', at }];   // 蓄力技先讲怎么打断（战斗视觉岗 2026-11-22）
      if (it.target === 'both') return [{ id: 'b.sweep', at }];
      if (it.target === '?') return [{ id: 'b.unknown', at }];
      if (it.target === 'p1' || it.target === 'p2') return [{ id: 'b.gaze', at, who: it.target }];
      return [];
    }
    case EV_EXTRA.CONST_OPEN: return [{ id: 'b.const', at: { kind: 'constPanel' } }];
    case EV_EXTRA.CONST_FORM: {
      const out = [{ id: 'b.link', at: { kind: 'constPanel' } }];
      if (ev.unlocked) out.push({ id: 'b.combo', at: { kind: 'comboBtn' } });
      if (ev.unlocked && ev.tally) out.push({ id: 'b.comboKind', at: { kind: 'constPanel' } });   // v1.8：解锁后讲招式与攒住（排在 b.combo 后面）
      return out;
    }
    default: return [];
  }
}

/** 空闲时按局面给的候选（只在己方回合）。vm = { local, partner, mode, prep }。 */
export function stateFacts(S, vm) {
  if (!S || S.phase !== 'player' || !S.players) return [];
  const me = S.players[vm.local], mate = S.players[vm.partner];
  const out = [];
  if (!me) return out;
  const lan = vm.mode === 'lan';
  if (me.down) {
    if (!me.soulAidUsed) out.push({ id: 'b.soulAid', at: { kind: 'soulOpt' }, who: vm.local });
    return out;
  }
  if (mate && mate.down) out.push({ id: 'b.revive', at: { kind: 'revive' }, who: vm.partner });
  if (Array.isArray(me.items) && me.items.some(Boolean)) out.push({ id: 'b.item', at: { kind: 'actor', ref: vm.local }, who: vm.local });   // v1.8 星露：手里有星露时讲一次怎么用 / 投给搭档
  const trap = (me.hand || []).find(isTrapCard);
  if (trap) out.push({ id: 'b.trap', at: { kind: 'card', ref: trap.uid }, who: vm.local });
  if (lan) {
    if (vm.prep && vm.prep[vm.partner]) out.push({ id: 'b.prepLan', at: { kind: 'prep', ref: vm.partner }, who: vm.partner });
  } else if (vm.prep && vm.prep[vm.partner]) out.push({ id: 'b.prep', at: { kind: 'prep', ref: vm.partner } });
  else if (S.turn >= 2 && mate && !mate.down) out.push({ id: 'b.prep', at: { kind: 'switch', ref: vm.partner } });
  if (S.turn >= 2 && mate && !mate.down) out.push({ id: 'b.reveal', at: { kind: 'reveal' } });
  return out;
}

/** 首场引导的下一步：{ id, at, target? } 或 null（这一刻没有要高亮的）。只看前两回合。 */
export function guideStep(S, vm) {
  if (!S || S.phase !== 'player' || !S.players || !(S.turn >= 1 && S.turn <= 2)) return null;
  const L = vm.local, P = vm.partner, me = S.players[L], mate = S.players[P];
  if (!me || me.down) return null;
  const foes = aliveEnemies(S);
  const markedBy = (pid) => foes.find((e) => e.marks && e.marks[pid] > 0) || null;
  const afford = (p, f) => (p.hand || []).find((c) => f(c) && costOf(c) <= (p.energy | 0)) || null;
  const lan = vm.mode === 'lan';
  const mateFree = !!mate && !mate.down && !mate.ready;
  // ① 搭档的星痕已经在了，我手里有引爆牌 → 用它引爆
  const pm = markedBy(P), myDet = !me.ready ? afford(me, isDetCard) : null;
  if (pm && myDet) return { id: 'b.guide.det', at: { kind: 'card', ref: myDet.uid }, target: pm.id };
  // ② 我的星痕在了、引爆牌在搭档手里 → 热座：换过去
  const mm = markedBy(L);
  if (!lan && mm && mateFree && afford(mate, isDetCard)) return { id: 'b.guide.switch', at: { kind: 'switch', ref: P } };
  // ③ 还没有我的星痕，我手里有刻印牌 → 先刻印
  const myMark = !me.ready ? afford(me, isMarkCard) : null;
  if (!mm && myMark) return { id: 'b.guide.mark', at: { kind: 'card', ref: myMark.uid } };
  // ④ 热座：刻印牌在搭档手里、还没有搭档的星痕 → 换过去
  if (!lan && !pm && mateFree && afford(mate, isMarkCard)) return { id: 'b.guide.switch', at: { kind: 'switch', ref: P } };
  return null;
}

/** 这个事件意味着引导完成了吗（第一次引爆搭档的星痕 = 学会了"先刻印、再让搭档引爆"）。 */
export const guideDone = (ev) => !!ev && ev.type === EV.DETONATE;
export { other };
