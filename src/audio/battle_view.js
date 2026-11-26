/* 战斗音频视图（控制器的第 5 个视图：[stage, hud, cards, fx, const, cutin, audio]，制作人 / 主管 2026-11-21 批准）。
 * 只实现 mount / play / update / destroy：play 按事件查表播声音，不返回节拍（声音不拖慢演出）；update 不写 DOM；没有 idle()。
 *
 * v2（音效补完 2026-11-21）：
 *  - 武器声挂在演员出手帧：控制器在演员命中帧才放 damage（director.js 头注释），所以开火 / 挥剑一律在 damage 上播、每段一次；
 *    出牌（cardPlay）时攻击牌只响一声轻的"离手"（card.release）。制作人反馈"出牌先 biu 一下、命中再响一下"即由此修复。
 *  - 每张卡的音效配方由特效配方推出来（card_sfx.js）：launch（枪口焰 → 开火）、hit（弹道落点 = damage + LEAD）、final（满月 → 长剑鸣、
 *    玫瑰火 → 燃响…）、aoe、引爆样式；用 play 的 at 把声音的"命中那一下"对到特效关键帧（引爆 0.12 s 收束、刻印飞行 0.16 s…）。
 *  - 稀有度三档：罕见 = 收尾加一层 bt.tierU，稀有 = bt.tierR（亚低频 + 闪光和弦 + 压音乐），与特效的三档对应。
 *  - 受击轻重按导演的命中档（director.hitTier），不再自己定阈值。
 *  - 切入演出（cutin 视图发的 'cutin' 消息：queued / start / end）：按切入的实际时间轴放 色带切入 / 命中帧 / 收场，跳过即停；
 *    被切入接管的事件（首领登场、合体技）不再放战场里的那一声。
 *  - 星位盘（点亮、连星、合体技蓄力 / 发动）、第二幕（护阵、鸣钟、同缆、钩子、灯火 / 熄灯）、第三幕（状态牌、拂除、冰甲 / 冰裂、霜痕、拖拽）。
 *  - 战斗事件原样转发给配乐岗（audio.notify('battle', …)，带两人生命比例）。
 * 路由 createRouter 是纯逻辑（不碰 DOM / Web Audio），node 单测直接测（src/audio/test/audio.test.mjs）。 */
import { EV, UI } from '../battle/contracts.js';
import { EV_EXTRA, CHARACTERS, ENCOUNTERS, ENEMIES } from '../core/index.js';
import { hitTier, detSide } from '../battle/director.js';
import { ITEMS as ITEMS_V } from '../core/data/items.js';   // v1.8 星露（按 target 分音色）
import { cardSfx, isLastHit, DET_GATHER, MARK_LAND, SHIELD_MATE } from './card_sfx.js';
import { enemySfx } from './enemy_sfx.js';   // 精英 / 首领出招：由敌人特效配方推出的音效配方（特效美术 2026-11-21）

const NAME_TO_CHAR = new Map(Object.entries(CHARACTERS || {}).map(([k, c]) => [c.name, k]));
const BUFF = new Set(['str', 'plating', 'ammo', 'taunt', 'thorns']);
const DEBUFF = new Set(['weak', 'weakNext', 'vuln', 'clog', 'lock']);
const isPid = (r) => r === 'p1' || r === 'p2';
const panOf = (ref) => (isPid(ref) ? -0.25 : 0.35);
const PENTA = [0, 2, 4, 7, 9];
/** 开火 / 挥剑类（"武器声"）：断言"一次出牌内每段 damage 只一声、出牌时不响"用 */
export const WEAPON_SFX = Object.freeze(['bt.shot', 'bt.slashLight', 'bt.slashHeavy', 'bt.pierce', 'bt.crescent', 'bt.bash', 'bt.duoStrike']);
const WEAPON = new Set(WEAPON_SFX);
const STATUS_PITCH = { frostbite: 1, dazzle: 1.12, echoCard: 0.9 };
/** 切入的闪避深度（hold，切入实际开播到结束） */
export const CUTIN_DUCK = Object.freeze({ combo: { music: -12, amb: -8 }, boss: { music: -10, amb: -8 }, _: { music: -8, amb: -6 } });

/**
 * 事件 → 声音调用的路由。
 * @param {{cards, chars?, enc?, now?, enemies?, music?: () => boolean}} o   music() = 配乐在放（胜负短乐句交给配乐）
 * @returns {{event(ev, state): Array<[string, Object, string]>, cutin(msg): Array, state(): Object}}  每项 = [音效 id, 播放参数, 来源]
 */
export function createRouter(o) {
  const cardsOf = () => (typeof o.cards === 'function' ? o.cards() : o.cards) || {};
  const EN = o.enemies || ENEMIES || {};
  const now = o.now || (() => performance.now());
  let turnStart = false, lastDet = -1e9, lastPlayUid = null, litN = 0, unlocked = false;
  let cur = null;                  // 当前正在结算的牌 { uid, pid, id, cs, hitN, aoeDone, finalDone }
  let detSideNow = null;          // 最近一次引爆是哪一套（self | coop）
  let comboKind = null, guardSeen = false;   // v1.8 合体技种类；收到过 guardBreak 就不再用清格挡判护盾碎裂
  let comboOn = null;              // 合体技进行中的首领 id（comboFire → 合体伤害）：清格挡 = 护盾碎裂（特效美术 2026-11-22）
  let foe = null;                  // 正在出手的精英 / 首领 { eid, fs, aoeDone, ultDone, lastHit }（enemy_sfx.js）
  let queued = null;               // 切入视图对"这一条事件"说了要切（kind）
  let fxLead = null;               // fx 视图对"这一段伤害"报的弹道飞行秒数（'fx:hit' 消息；特效按枪口到目标的距离算，见 vfx_play flightOf）
  const charged = new Set(), guarded = new Set();
  function charOf(pid, S) {
    const c = o.chars && o.chars();
    if (c && c[pid]) return c[pid];
    const p = S && S.players && S.players[pid];
    return p ? NAME_TO_CHAR.get(p.name) || null : null;
  }
  function unitOf(S, ref) {
    if (!S) return null;
    return isPid(ref) ? S.players && S.players[ref] : (S.enemies || []).find((e) => e.id === ref) || null;
  }
  const keyOf = (S, ref) => { const u = unitOf(S, ref); return u && u.key; };
  const def = (S, ref) => EN[keyOf(S, ref)] || {};

  return {
    /** cutin 视图发来的消息（mount 里接 ctx.on('cutin')）：queued 在同一条事件里先于本视图到达 */
    cutin(msg) {
      if (msg && msg.phase === 'queued') queued = msg.kind || 'solo';
      return [];
    },
    /** fx 视图发来的 'fx:hit'（同一条 damage 里先于本视图到达）：{ lead: 秒 } */
    fxHit(msg) { if (msg && msg.lead >= 0) fxLead = +msg.lead; },
    state: () => ({ cur: cur ? { uid: cur.uid, id: cur.id, hitN: cur.hitN } : null, queued, litN }),
    event(ev, S) {
      const out = [];
      const P = (name, opts, tag) => out.push([name, opts || {}, ev.type + (tag ? ':' + tag : '')]);
      const q = queued; queued = null;   // 只对紧随其后的这一条事件有效
      if (ev.type !== EV.DAMAGE) fxLead = null;   // fx:hit 只对紧随其后的这一条 damage 有效
      switch (ev.type) {
        case EV.BATTLE_START: {
          turnStart = false; lastDet = -1e9; lastPlayUid = null; cur = null; litN = 0; unlocked = false; charged.clear(); guarded.clear();
          const enc = o.enc && o.enc();
          if (enc && ENCOUNTERS[enc] && ENCOUNTERS[enc].tier === 'boss' && !q) P('sh.bossIntro');   // 有首领切入时由切入接管
          break;
        }
        case EV.TURN_START: turnStart = true; guarded.clear(); P('card.turnStart'); break;
        case EV.PHASE: if (ev.phase === 'enemy') { turnStart = false; P('card.turnEnd'); } break;
        case EV.DRAW: (ev.cards || []).slice(0, 6).forEach((c, i) => P('card.draw', { when: i * 0.07, pan: -0.2 + i * 0.06 })); break;
        case EV.SHUFFLE: if (ev.n > 0) P('card.shuffle'); break;
        case EV.CARD_PLAY: {
          turnStart = false;
          lastPlayUid = ev.uid;
          const d = cardsOf()[ev.id] || {};
          if (d.type === 'trap') { cur = null; break; }                      // 盖伏星由 trapSet 出声
          const cs = cardSfx(Object.assign({ id: ev.id, type: 'skill', rarity: 'common' }, d), charOf(ev.pid, S));
          cur = { uid: ev.uid, pid: ev.pid, id: ev.id, cs, hitN: 0, aoeDone: false, finalDone: false };
          if (d.type === 'attack') { if (ev.from !== 'sheath') P('card.release', { pan: ev.pid === 'p2' ? -0.1 : -0.25 }, 'release'); break; }   // 攻击牌：只离手，武器声等出手帧（拔鞘牌已响 bt.unsheathOut）
          P('card.play', null, 'play');
          for (const [n, at, g] of cs.cast) P(n, { at, gain: 0.8 * g, pan: -0.15 }, 'cast');
          if (cs.aoe.length) { cur.aoeDone = true; for (const [n, at, g] of cs.aoe) P(n, { at, gain: g, pan: 0.2 }, 'aoe'); }
          if (!q) {   // 稀有 / 罕见的强调；有切入时切入本身就是强调
            if (cs.ord >= 2) { cur.finalDone = true; P('bt.tierR', { gain: 0.8 }, 'tier'); }
            else if (cs.ord === 1) { cur.finalDone = true; P('bt.tierU', { gain: 0.8 }, 'tier'); }
          }
          break;
        }
        case EV.CARD_MOVE: {
          if (cur && ev.uid === cur.uid) cur = null;
          if (ev.to === 'discard' && ev.cause === 'status' && ev.from) { P('a3.statusCard', { pan: -0.2, pitch: STATUS_PITCH[ev.id] || 1 }, 'status'); break; }   // 第三幕：状态牌塞进弃牌堆
          if (ev.to === 'exhaust' && ev.fromHand) {   // 拂除（打出的牌带 purge）/ 回合末状态牌消耗
            const pd = (cur && cardsOf()[cur.id]) || {};
            P('a3.purge', { gain: pd.purge ? 1 : 0.6, pan: -0.2 }, 'purge');
            break;
          }
          // 打出后进弃牌堆、伏星离场进弃牌堆都不响；只有"选弃牌"这类单独的弃牌响
          if (ev.to === 'discard' && !ev.from && ev.uid !== lastPlayUid) P('card.discard');
          break;
        }
        case EV.DISCARD_HAND: if (ev.uids && ev.uids.length) P('card.discard'); break;
        case EV.ENERGY: if (!turnStart && ev.value > 0 && S) {   // 回合中获得能量（输送等）；回合开始回满不响
          const prev = ev._prev; if (prev == null || ev.value > prev) P('card.energy');
        } break;
        case EV.REVEAL: if (ev.on) P('card.reveal'); break;
        case EV.DAMAGE: damage(ev, S, P); fxLead = null; break;
        case EV.BLOCK: if (ev.delta > 0 && ev.cause !== 'trap') {
          const mate = ev.cause === 'card' && isPid(ev.src) && ev.src !== ev.target;
          P('bt.block', { pan: panOf(ev.target), at: mate ? SHIELD_MATE : 0 });   // 盾弹出那一下（给搭档时等星芒飞到）
        } break;
        case EV.STATUS: status(ev, S, P); break;
        case EV.MARK: if (ev.delta > 0 && (ev.cause === 'card' || ev.cause === 'soul')) {
          const own = ev.cause === 'card' && cur && (cur.pid === ev.by || !ev.by) ? cur : null;
          const style = own ? own.cs.mark : 'fly';
          const at = (own ? (own.lead != null ? own.lead : own.cs.lead) : 0) + (MARK_LAND[style] != null ? MARK_LAND[style] : MARK_LAND.fly);
          P('bt.mark', { pan: 0.35, at });
        } else if (ev.cause === 'echo' && ev.delta > 0 && !ev.lethal) P('bt.mote', { pan: 0, gain: 0.8, at: 0.05 }, 'echo');
          break;
        case EV.DETONATE: {
          // 两套引爆（director.DET，特效美术 2026-11-22）：配合引爆 = 引爆声 + 两色合鸣层（bt.duoBurst），随后那段受击走重击；自爆 = 引爆声压低、无合鸣层
          lastDet = now(); detSideNow = detSide(ev);
          const co = detSideNow === 'coop';
          P('bt.detonate', co ? { pan: 0.3, at: DET_GATHER } : { pan: 0.3, at: DET_GATHER, gain: 0.7, pitch: 1.12 });
          const own = cur && cur.pid === ev.by ? cur : null;
          if (own && own.cs.det === 'flame') P('bt.flameHit', { pan: 0.3, at: DET_GATHER, gain: co ? 0.8 : 0.6 }, 'detStyle');
          else if (co) P('bt.duoBurst', { pan: 0.3, at: DET_GATHER, gain: own && own.cs.det === 'cross' ? 0.7 : 0.5 }, 'detStyle');
          break;
        }
        case EV.TRAP_SET: P('bt.trapSet'); break;
        case EV.TRAP_FLIP: {
          P('bt.trapTrigger', ev.cause === 'fallback' ? { gain: 0.7 } : {});
          const d = cardsOf()[ev.id];
          if (d) { const cs = cardSfx(d, charOf(ev.by, S)); for (const [n, at, g] of cs.flip) P(n, { at, gain: 0.8 * g, pan: -0.1 }, 'flip'); }
          break;
        }
        case EV.INTENT: {
          const on = !!(ev.intent && ev.intent.charged);
          if (on && !charged.has(ev.eid)) P('bt.enemyCharge', { pan: 0.35 });
          if (on) charged.add(ev.eid); else charged.delete(ev.eid);
          break;
        }
        case EV.ENEMY_ACT: {
          const k = keyOf(S, ev.eid);
          if (ev.kind === 'attack') P('bt.enemyAttack', { pan: 0.25 });   // 只有前摇（低吼 + 风声）；冲击在 damage（演员命中帧）
          if (k === 'bellTower' && ev.move === 'ring') P('a2.bellToll', { pan: 0.3 }, 'bell');
          else if (k === 'haulGolem' && (ev.move === 'tighten' || ev.move === 'haul')) P('a2.hook', { pan: 0.3, gain: ev.move === 'haul' ? 0.7 : 1 }, 'hook');
          // 精英 / 首领：预兆 + 施放按敌人特效配方出声（蓄力、锁定、刻环、拉弓、声纹、苏醒…）
          const fs = enemySfx(k, ev.move, EN);
          foe = fs ? { eid: ev.eid, fs, aoeDone: false, ultDone: false, lastHit: -1 } : null;
          if (fs) for (const [n, at, g] of fs.tell.concat(fs.self)) P(n, { at, gain: g, pan: 0.3 }, 'foe');
          break;
        }
        case EV.ENEMY_ACT_END: if (foe && foe.eid === ev.eid) foe = null; break;
        case EV.DEATH: if (!isPid(ev.target)) {
          if (keyOf(S, ev.target) === 'iceArmor') P('a3.iceCrack', { pan: 0.3 }, 'ice');
          else P('bt.enemyDeath', { pan: 0.35 });
        } break;
        case EV.DOWN: P('bt.down'); break;
        case EV.REVIVE: P('bt.revive'); break;
        case EV.VICTORY: if (!(o.music && o.music())) P('sh.victory'); break;   // 配乐在放时由配乐的短乐句接管
        case EV.DEFEAT: if (!(o.music && o.music())) P('sh.defeat'); break;
        case EV_EXTRA.ENEMY_PHASE: P('sh.bossIntro', { gain: 0.7 }); break;
        // —— 首领星位盘 + 合体技 ——
        case EV_EXTRA.CONST_OPEN: litN = 0; unlocked = !!(ev.board && ev.board.unlocked); P('cs.open', { pan: 0.2 }); break;
        case EV_EXTRA.CONST_LIGHT: {
          litN++;
          const i = (ev.slot | 0) % 8, st = PENTA[i % 5] + 12 * Math.floor(i / 5);
          P('cs.light', { pan: ev.by === 'p2' ? 0.25 : -0.25, pitch: Math.pow(2, st / 12), gain: ev.cause === 'card' ? 1 : 0.85 });
          break;
        }
        case EV_EXTRA.CONST_FORM: litN = Math.max(0, litN - ((ev.cleared && ev.cleared.length) | 0)); P(ev.unlocked && !unlocked ? 'cs.unlock' : 'cs.form', { pan: 0.2 }); unlocked = !!ev.unlocked; break;
        case EV_EXTRA.CONST_RESET: { const n = (ev.lit || []).filter(Boolean).length; if (n < litN) P('cs.fade', { pan: 0.2 }); litN = n; break; }
        case EV_EXTRA.COMBO_READY: P(ev.on ? 'cs.charge' : 'ui.cancel', { pan: ev.pid === 'p2' ? 0.2 : -0.2 }); break;
        case EV_EXTRA.COMBO_FIRE: comboOn = ev.eid || null; comboKind = ev.kind || 'duo'; if (ev.kind) guardSeen = true; if (!q) { P('cs.comboFire'); P('cs.comboTell', { pan: 0 }, 'combo'); } break;
        // v1.8：星障 / 破防 / 失衡 / 攒着的合体技（事件名：主数值岗 2026-11-22）
        case 'ward': P(ev.cause === 'form' ? 'cs.wardChip' : 'cs.wardUp', ev.cause === 'hold' ? { pan: 0.3, gain: 0.7 } : { pan: 0.3 }, 'ward'); break;
        case 'guardBreak': guardSeen = true; P('cs.shieldBreak', { pan: 0.3 }, 'break'); if (ev.vuln) P('cs.expose', { at: 0.3, pan: 0.3 }, 'break'); if (ev.daze) P('cs.daze', { at: 0.32, pan: 0.3 }, 'break'); break;
        case 'dazed': P('cs.daze', { pan: 0.3 }, 'daze'); break;
        case 'intercept': P('bt.intercept', { pan: -0.1 }, 'intercept'); break;
        case 'itemUse': {   // v1.8 星露：离手一声轻响 → 露滴到了：给人的 = 净化般的亮音（投给搭档更亮）、投敌 = 烙印声、同享 = 聚星
          const it = ITEMS_V[ev.id], at = ev.target === ev.pid ? 0.2 : 0.3;
          P('bt.mote', { pan: -0.2 }, 'item');
          if (!it) break;
          if (it.target === 'enemy') P('bt.brand', { at, pan: 0.3 }, 'item');
          else if (it.target === 'both' || it.target === 'board') P('bt.gather', { at: 0.24, pan: 0 }, 'item');
          else P('bt.purify', { at, pan: -0.2, gain: ev.ally ? 1 : 0.75 }, 'item');
          break;
        }
        case EV.INTENT_BROKEN: P('bt.blockBreak', { pan: 0.3, gain: 0.9 }, 'break'); P('bt.hitHeavy', { pan: 0.3, gain: 0.7, at: 0.02 }, 'break'); break;   // 蓄力被打断：蓄力光碎掉 + 敌人踉跄   // v1.8 迎击：开枪 + 半路对撞（0.1 s）
        case 'comboHold': P(ev.fade ? 'cs.fade' : 'cs.charge', { pan: 0, gain: ev.fade ? 1 : 0.5 }, 'hold'); break;   // 有合体技切入时由切入接管（预兆在切入收场时放，见 onCutin）
        case EV.BLOCK_RESET: if (!guardSeen && comboOn && ev.targets && ev.targets.indexOf(comboOn) >= 0) { P('cs.shieldBreak', { pan: 0.3 }, 'break'); P('cs.expose', { at: 0.3, pan: 0.3 }, 'break'); } break;
        case EV_EXTRA.CONST_BLOCK: if (ev.cause === 'spore') P('cs.block'); else P('cs.reveal', { gain: 0.7 }); break;
        case EV_EXTRA.CONST_SEEN: P('cs.reveal'); break;
        case EV_EXTRA.SHEATH: P('bt.sheathIn', { pan: -0.25 }, 'sheath'); break;
        case EV_EXTRA.SHEATH_CHARGE: P('bt.buff', { pan: -0.25, gain: 0.65, pitch: 1.2 }, 'sheath'); break;
        case EV_EXTRA.UNSHEATH: P('bt.unsheathOut', { pan: -0.25 }, 'unsheath'); break;
        default: break;
      }
      return out;
    },
  };


  /** 一段伤害：玩家出牌的攻击按卡的音效配方（武器在出手帧、落点在 +LEAD、收尾 + 品级加层）；其余按导演命中档放受击 */
  function damage(ev, S, P) {
    const tgt = ev.target, pan = panOf(tgt), mh = (unitOf(S, tgt) || {}).maxHp || 0;
    const tier = hitTier(ev, mh);
    if (ev.cause === 'burn') { P('bt.burn', { gain: 0.6, pan }); return; }
    if (ev.cause === 'combo') {
      const at = fxLead != null ? fxLead : 0.16, kd = ev.comboKind || comboKind;   // damage 的 kind 是 attack / direct，种类用 comboFire 记下的
      comboOn = null; comboKind = null;
      P('cs.comboHit', { at, pan: 0.2 }, 'combo');
      if (kd === 'lock') P('cs.lockBind', { at, pan: 0.2 }, 'combo'); else if (kd === 'burst') P('cs.burstFire', { at, pan: 0.2 }, 'combo');   // 三种合体技换一层音色
    }   // 合体技落点（fx 报的飞行 0.16 s）
    if (ev.cause === 'cable') { P('a2.cable', { pan: -0.2 }, 'cable'); if (ev.hpLoss > 0) P('bt.hitLight', { pan, gain: 0.7 }, 'body'); return; }
    if (ev.cause === 'burstLamp') { P('a2.lampBurst', { pan: 0.3 }, 'lamp'); }
    const trap = ev.trapCard && cardsOf()[ev.trapCard];
    const own = !trap && cur && ev.src === cur.pid && ev.kind === 'attack' ? cur : null;
    const fo = !own && foe && ev.src === foe.eid && ev.kind === 'attack' ? foe : null;
    let land = 0, hasHitSfx = false;
    if (trap) {
      for (const [n, at, gain] of cardSfx(trap, charOf(ev.src, S)).hit) {
        P(n, { at, gain, pan }, 'hit');
        hasHitSfx = true;
      }
    }
    if (fo) {
      // 精英 / 首领的一段：出手声在出手帧（鞭 / 坠落排在落点），冲击声在落点（damage + 特效飞行时长）；横扫同一段的第二个人只补冲击、音量减半
      const fs = fo.fs, L = fxLead != null ? fxLead : 0, again = (ev.hit | 0) === fo.lastHit;
      fo.lastHit = ev.hit | 0;
      if (!again) { for (const [n, at, g] of fs.shot) P(n, { at, gain: g, pan: 0.3 }, 'foe:shot'); for (const [n, at, g] of fs.land) P(n, { at: L + at, gain: g, pan: 0.1 }, 'foe:shot'); }
      if (!fo.aoeDone && fs.aoe.length) { fo.aoeDone = true; for (const [n, at, g] of fs.aoe) P(n, { at, gain: g, pan: 0 }, 'foe:aoe'); }
      for (const [n, at, g] of fs.hit) { P(n, { at: L + at, gain: g * (again ? 0.5 : 1) * (ev.hpLoss > 0 ? 1 : 0.6), pan }, 'foe:hit'); hasHitSfx = true; }
      if (fs.ult && !fo.ultDone && ev.hpLoss > 0) { fo.ultDone = true; P('en.ult', { at: L, pan: 0.1 }, 'foe:ult'); }
      land = L;
    }
    if (own) {
      const cs = own.cs, L = fxLead != null && cs.lead > 0 ? fxLead : cs.lead, multi = (ev.hits | 0) >= 3;
      own.lead = L;
      own.hitN++;
      const wg = multi ? 0.85 : 1;
      for (const [n, at, g] of cs.launch) P(n, { at, gain: wg * g, pan: -0.2 }, WEAPON.has(n) ? 'weapon' : 'launch');
      for (const [n, at, g] of cs.travel) P(n, { at, gain: 0.9 * g, pan: 0 }, 'travel');
      if (cs.weaponFallback) { const [n, , g] = cs.weaponFallback; P(n, { at: n === 'bt.shot' ? 0 : L, gain: wg * g, pan: -0.15 }, 'weapon'); }
      if (!own.aoeDone && cs.aoe.length) { own.aoeDone = true; for (const [n, at, g] of cs.aoe) P(n, { at, gain: g, pan: 0.2 }, 'aoe'); }
      for (const [n, at, g] of cs.hit) { P(n, { at: L + at, gain: wg * g, pan: n === 'bt.slashLight' || n === 'bt.slashHeavy' ? -0.1 : pan }, WEAPON.has(n) ? 'weapon' : 'hit'); hasHitSfx = true; }
      land = L;
      if (isLastHit(ev) && !own.finalDone) {
        own.finalDone = true;
        for (const [n, at, g] of cs.final) P(n, { at: L + at, gain: g, pan: 0.2 }, 'final');
        if (cs.ord >= 2) P('bt.tierR', { at: L, pan: 0.2 }, 'tier');
        else if (cs.ord === 1) P('bt.tierU', { at: L, pan: 0.2 }, 'tier');
      }
      // 护阵（第二幕巡卫偶）：本玩家回合里每个敌人受到的第一段攻击被吸掉一半
      if (!isPid(tgt) && !guarded.has(tgt) && S && S.phase !== 'enemy' && (S.enemies || []).some((e) => e.alive && e.id !== tgt && (EN[e.key] || {}).guardAura)) {
        guarded.add(tgt); P('a2.guard', { at: land, pan: 0.35 }, 'guard');
      }
    }
    if (keyOf(S, tgt) === 'iceArmor' && ev.hpLoss > 0) P('a3.iceChip', { at: land, pan }, 'ice');
    if (ev.blocked > 0 && ev.block === 0) P('bt.blockBreak', { pan, at: land });
    const bg = hasHitSfx ? 0.65 : 1;
    if (ev.hpLoss > 0) {
      if (now() - lastDet < 450 && detSideNow === 'coop' && isPid(ev.src)) { detSideNow = null; P('bt.hitHeavy', { pan, at: land, gain: 0.8 * bg }, 'body'); }   // 配合引爆之后那段：命中档至少 3 档
      else if (now() - lastDet < 450) P('bt.hitLight', { gain: 0.5, pan, at: land }, 'body');   // 引爆声里已经有冲击
      else if (tier >= 2) P('bt.hitHeavy', { pan, at: land, gain: (tier === 2 ? 0.8 : 1) * bg }, 'body');
      else P('bt.hitLight', { pan, at: land, gain: bg }, 'body');
    } else if (ev.blocked > 0 && ev.block > 0) P('bt.hitLight', { gain: 0.45, pan, pitch: 1.15, at: land }, 'body');   // 被格挡吃掉
  }

  function status(ev, S, P) {
    const pan = panOf(ev.target);
    const k = ev.key, up = ev.delta > 0, down = ev.delta < 0;
    if (k === 'bell') { if (down) P('a2.bellTick', { pan: 0.35 }, 'bell'); return; }
    if (k === 'lamps') { if (down) P('a2.lampOut', { pan: 0.3 }, 'lamp'); else if (up) P('a2.lampOn', { pan: 0.3, gain: 0.8 }, 'lamp'); return; }
    if (k === 'frost') { if (up) P('a3.frost', { pan }, 'frost'); return; }
    if (k === 'drag') { if (up) P('a3.drag', { pan }, 'drag'); else if (down) P('a3.pullBack', { pan }, 'drag'); return; }
    if (!up && !(k === 'lock' && ev.value)) return;
    if (k === 'burn') {
      const own = cur && (!ev.src || ev.src === cur.pid) ? cur : null;
      P('bt.burn', { pan, at: own ? own.cs.lead : 0 });   // 引燃跟着弹道落点（vfx_play.status 同样 later(lead)）
    } else if (BUFF.has(k)) P('bt.buff', { pan });
    else if (DEBUFF.has(k)) P('bt.debuff', { pan });
    void S;
  }
}

/** 切入开播 → 一串声音（相对开播时刻的秒数；rate = 演出倍率）。纯函数，单测核对"命中帧落在切入的 hitT / 震屏时刻上"。 */
export function cutinCues(info) {
  const out = [];
  if (!info) return out;
  const r = info.rate > 0 ? info.rate : 1, s = (ms) => ms / 1000 / r;
  out.push(['sh.cutIn', { when: 0 }, 'in']);
  if (info.quality === 'still') { out.push(['sh.cutHit', { at: s(150), gain: 0.6 }, 'hit']); return out; }
  const shakes = Array.isArray(info.shakes) && info.shakes.length ? info.shakes : (info.hitT ? [[info.hitT, 6]] : []);
  for (const [t, amp] of shakes) {
    if (amp >= 8 || (info.kind === 'boss' && t === info.hitT)) out.push(['sh.cutHitBig', { at: s(t) }, 'hit']);
    else out.push(['sh.cutHit', { at: s(t), gain: Math.min(1, 0.55 + amp / 12) }, 'hit']);
  }
  for (const c of info.cues || []) {
    if (c.k === 'muzzle') out.push(['bt.shot', { at: s(c.t), gain: 0.5, pan: -0.2 }, 'cue']);
    else if (c.k === 'blade') out.push(['bt.slashLight', { at: s(c.t), gain: 0.5, pan: -0.1 }, 'cue']);
    else if (c.k === 'orb') out.push(['bt.mote', { at: s(c.t), gain: 0.7 }, 'cue']);
  }
  if (info.dur > 400) out.push(['sh.cutOut', { at: s(info.dur - 200) }, 'out']);
  return out;
}

/**
 * @param {{audio: {play: Function}, config?: () => Object|null}} o   audio = src/audio/index.js；config = 控制器的 ctrl.config（读 chars / enc）
 */
export function createAudioView(o) {
  const audio = o.audio;
  let cfgCache = null;                                    // 开战时读一次（ctrl.config() 会深拷贝，不放进每个事件）
  const readCfg = () => { try { return o.config ? o.config() : null; } catch (e) { return null; } };
  const cfg = () => cfgCache;
  let ctx = null, energyPrev = { p1: null, p2: null };
  const offs = [];
  const sel = { p1: null, p2: null };
  const router = createRouter({
    cards: () => o.cards || (ctx && ctx.data && ctx.data.CARDS) || {}, chars: () => (cfg() || {}).chars || null, enc: () => (cfg() || {}).enc || null,
    music: () => !!(audio.musicActive && audio.musicActive()),
  });
  const play = (name, opts, why) => audio.play(name, opts, why);
  /** 导演时钟（全局舞台特效引擎的顿帧 + 慢放）：路由给的 at 是"特效时间"里的秒数，顿帧 / 慢放期间换成墙钟秒，声音落在特效真正放出来的那一帧（演员也跟这条时间走，见 stage/cast.js）。 */
  const directorClock = () => { const g = globalThis.__tsStage, v = g && !g.disposed ? g.vfx : null; return v && typeof v.wallOf === 'function' ? v : null; };
  let cutVoices = [];
  const hp = { p1: 1, p2: 1 }, down = { p1: false, p2: false };

  function onOver(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const card = t.closest('[data-ts="card"]');
    if (card) { if (!card.contains(e.relatedTarget)) play('card.hover', null, 'hover card'); return; }
    const b = t.closest('button');
    if (b && !b.contains(e.relatedTarget) && !b.disabled) play('ui.hover', null, 'hover button');
  }
  function onClick(e) {
    const t = e.target, b = t && t.closest ? t.closest('button,[data-ts="pile"]') : null;
    if (!b) return;
    const ts = b.getAttribute('data-ts');
    if (ts === 'endTurn') play('ui.confirm', null, 'click endTurn');
    else if (ts === 'pile') play('ui.panelOpen', null, 'click pile');
    else play('ui.click', null, 'click ' + (ts || 'button'));
  }
  function onCutin(msg) {
    if (!msg) return;
    router.cutin(msg);
    if (msg.phase === 'start') {
      for (const v of cutVoices) audio.stop(v, 0.05);
      cutVoices = [];
      for (const [n, opts, why] of cutinCues(msg)) { const v = play(n, opts, 'cutin:' + why); if (v) cutVoices.push(v); }
      const d = CUTIN_DUCK[msg.kind] || CUTIN_DUCK._;
      audio.duckHold('cutin', d);
      audio.notify('cutin', { phase: 'start', kind: msg.kind, dur: msg.dur });
    } else if (msg.phase === 'end') {
      if (msg.why === 'skip' || msg.why === 'cut') { for (const v of cutVoices) audio.stop(v, 0.12); }
      cutVoices = [];
      audio.duckRelease('cutin');
      if (msg.kind === 'combo') play('cs.comboTell', { pan: 0 }, 'cutin:comboTell');   // 合体技切入收场 = 两人起势（特效的预兆在这一刻放）
      audio.notify('cutin', { phase: 'end', kind: msg.kind, why: msg.why });
    }
  }
  /** 转给配乐岗：两人生命比例只在会变的事件后重算 */
  function forward(ev, vm) {
    const t = ev.type, st = vm && vm.state;
    if (st && st.players && (t === EV.BATTLE_START || t === EV.DAMAGE || t === EV.REVIVE || t === EV.DOWN || t === EV_EXTRA.ENEMY_PHASE || t === EV.BLOCK)) {
      for (const pid of ['p1', 'p2']) { const p = st.players[pid]; if (p) { down[pid] = !!p.down; hp[pid] = p.down ? 0 : Math.max(0, Math.min(1, (p.hp || 0) / Math.max(1, p.maxHp || 1))); } }
    }
    const msg = { type: t, hp: { p1: hp.p1, p2: hp.p2 }, down: { p1: down.p1, p2: down.p2 } };
    for (const k of ['eid', 'pid', 'phase', 'target', 'kind', 'cause', 'by', 'on', 'turn', 'formed', 'unlocked', 'name', 'id']) if (ev[k] !== undefined) msg[k] = ev[k];
    if (t === EV.BATTLE_START) { const c = cfg() || {}, E = c.enc && ENCOUNTERS[c.enc]; msg.enc = c.enc || null; msg.tier = E ? E.tier : null; msg.act = c.act || null; }
    audio.notify('battle', msg);
  }

  return {
    mount(c) {
      ctx = c;
      offs.push(c.on(UI.SELECT, (p) => {
        if (!p || !isPid(p.pid)) return;
        if (p.uid) { if (sel[p.pid] !== p.uid) play('card.select', null, 'UI.SELECT'); }
        else if (sel[p.pid]) play('ui.cancel', null, 'UI.SELECT null');
        sel[p.pid] = p.uid || null;
      }));
      offs.push(c.on(UI.DENY, () => play('ui.error', null, 'UI.DENY')));
      offs.push(c.on(UI.SWITCH, () => play('ui.page', null, 'UI.SWITCH')));
      offs.push(c.on('cutin', onCutin));
      offs.push(c.on('fx:hit', (m) => router.fxHit(m)));   // 特效按距离算的弹道飞行时间（没有这条消息时用 card_sfx 的 LEAD）   // 切入视图（src/render/cutin/view.js）发：queued / start / end
      const ui = c.dom && c.dom.ui;
      if (ui && ui.addEventListener) {
        ui.addEventListener('pointerover', onOver);
        ui.addEventListener('click', onClick);
        offs.push(() => { ui.removeEventListener('pointerover', onOver); ui.removeEventListener('click', onClick); });
      }
    },
    update() { /* 不写 DOM */ },
    play(ev, vm) {
      if (!vm || vm.speed === 0) return;                    // 契约：speed 0 不放演出
      try {
        if (ev.type === EV.BATTLE_START) {
          cfgCache = readCfg(); energyPrev = { p1: null, p2: null }; sel.p1 = sel.p2 = null;
          const c = cfgCache || {}, E = c.enc && ENCOUNTERS[c.enc];
          if (audio.need) { audio.need('act' + (c.act || (E && E.act) || 1)); if (E && E.tier === 'boss') audio.need('const'); }
        }
        if (ev.type === EV.CARD_PLAY && isPid(ev.pid)) sel[ev.pid] = null;   // 打出后选中自然消失，不算"取消"
        if (ev.type === EV.ENERGY) { ev = Object.assign({}, ev, { _prev: energyPrev[ev.pid] }); energyPrev[ev.pid] = ev.value; }
        if (audio.trace && (ev.type === EV.CARD_PLAY || ev.type === EV.DAMAGE || ev.type === EV.DETONATE || ev.type === EV.CARD_MOVE)) audio.trace(ev);
        const W = directorClock();
        for (const [name, opts, why] of router.event(ev, vm.state)) play(name, W && opts && opts.at > 0 ? Object.assign({}, opts, { at: W.wallOf(opts.at) }) : opts, why);
        if (audio.notify) forward(ev, vm);
      } catch (e) { if (ctx) ctx.report('audio ' + ev.type, e); }
    },
    destroy() {
      for (const f of offs.splice(0)) { try { f(); } catch (e) { /* 已撤 */ } }
      if (audio.duckRelease) audio.duckRelease('cutin');
    },
    stats: { writes: 0 },
    router,
  };
}
