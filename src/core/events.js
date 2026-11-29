/* 呈现状态推进（契约 §4）：applyEvent(shown, ev) 只按事件载荷赋值，不跑规则、不碰 rng。
 * 控制器逐个事件推进 vm.state；队列播完后 shown = clone(真状态)。必须让契约 §4 列出的全部显示字段随事件正确推进
 * （tools/test_core.mjs 的回放一致性测试覆盖）。原地修改并返回 shown；battleStart 时 shown 可为 null，返回快照的副本。 */
import { PIDS, EV } from '../battle/contracts.js';
import { EV_EXTRA } from './engine.js';

const cloneJ = (o) => JSON.parse(JSON.stringify(o));
const unitOf = (S, ref) => (ref === 'p1' || ref === 'p2' ? S.players[ref] : S.enemies.find((e) => e.id === ref) || null);
const pull = (arr, uid) => { const i = arr.findIndex((c) => c.uid === uid); return i >= 0 ? arr.splice(i, 1)[0] : null; };
/** 载荷里的卡牌实例 {uid, id[, up]}（升级等实例信息随牌走，演出期间也不丢）。 */
const instOf = (c) => (c.up != null ? { uid: c.uid, id: c.id, up: c.up } : { uid: c.uid, id: c.id });

export function applyEvent(shown, ev) {
  if (ev.type === EV.BATTLE_START) return cloneJ(ev.snapshot);
  const S = shown;
  if (!S) return S;
  switch (ev.type) {
    // —— 流程 ——
    case EV.TURN_START:
      S.turn = ev.turn;
      for (const pid of PIDS) { const p = S.players[pid]; p.ready = false; p.soulAidUsed = false; p.revealed = false; if (p.sheathUsed != null) p.sheathUsed = false; }
      break;
    case EV.PHASE: S.phase = ev.phase; break;
    case EV.READY: S.players[ev.pid].ready = ev.ready; break;
    case EV.REVEAL: S.players[ev.pid].revealed = ev.on; break;
    case EV.VICTORY: S.phase = 'won'; S.acting = null; break;
    case EV.DEFEAT: S.phase = 'lost'; S.acting = null; break;
    // —— 牌 ——
    case EV.DRAW: {
      const p = S.players[ev.pid];
      for (const c of ev.cards) { const got = ev.from === 'discard' ? pull(p.discard, c.uid) : pull(p.draw, c.uid); p.hand.push(got || instOf(c)); }   // 抽牌堆 / 弃牌堆取回的实例原样进手牌
      break;
    }
    case EV.SHUFFLE: {
      const p = S.players[ev.pid];
      const byUid = {};
      for (const c of p.discard) byUid[c.uid] = c;
      p.draw = ev.order ? ev.order.map((u) => byUid[u]).filter(Boolean) : p.discard.slice();
      p.discard = [];
      break;
    }
    case EV.CARD_PLAY: pull(S.players[ev.pid].hand, ev.uid); break;
    case EV.CARD_MOVE: {
      const p = S.players[ev.pid], inst = instOf(ev);
      if (ev.fromHand) { const c = pull(p.hand, ev.uid); if (c && c.up != null) inst.up = c.up; }   // v1.5 拂除：直接从手牌进消耗堆
      if (ev.to === 'discard') p.discard.push(inst);
      else if (ev.to === 'exhaust') { p.exhaust.push(inst); if (ev.power) p.powers.push(instOf(ev)); }   // 能力牌（CORE_REV 20）：生效登记 + 一份进消耗堆
      else if (ev.to === 'power') p.powers.push(inst);   // 旧事件（CORE_REV < 20 的回放）
      // to === 'trap'：牌已由 trapSet 放进伏星位
      break;
    }
    case EV.DISCARD_HAND: {
      const p = S.players[ev.pid];
      for (const u of ev.uids) { const c = pull(p.hand, u); if (c) p.discard.push(c); }
      break;
    }
    case EV.ENERGY: { const p = S.players[ev.pid]; p.energy = ev.value; p.maxEnergy = ev.max; break; }
    // —— 数值 ——
    case EV.DAMAGE: { const u = unitOf(S, ev.target); if (u) { u.hp = ev.hp; u.block = ev.block; } break; }
    case EV.BLOCK: { const u = unitOf(S, ev.target); if (u) u.block = ev.value; break; }
    case EV.BLOCK_RESET: for (const t of ev.targets) { const u = unitOf(S, t); if (u) u.block = 0; } break;
    case EV.STATUS: { const u = unitOf(S, ev.target); if (u) u[ev.key] = ev.value; break; }
    case EV.DEATH: { const e = unitOf(S, ev.target); if (e) { e.alive = false; e.hp = 0; e.block = 0; e.intent = null; e.marks.p1 = 0; e.marks.p2 = 0; if (e.burn) e.burn = 0; } break; }   // 星痕与灼烧随死亡清零（engine.killEnemy 同步）
    // —— 星痕 ——
    case EV.MARK: { const e = unitOf(S, ev.target); if (e) e.marks[ev.color] = ev.value; break; }
    // —— 伏星 ——
    case EV.TRAP_SET: {
      const t = { uid: ev.uid, id: ev.id, by: ev.by, age: 0 };
      if (ev.up != null) t.up = ev.up;
      S.players[ev.owner].traps[ev.slot] = t;
      break;
    }
    case EV.TRAP_AGE: { const t = S.players[ev.owner].traps[ev.slot]; if (t) t.age = ev.age; break; }
    case EV.TRAP_CLEAR: S.players[ev.owner].traps[ev.slot] = null; break;
    // v1.9 兼得（CORE_REV 25）：被触发后留在原位、等开局兑现 → 盖牌人 bc.fired[uid]（与 engine.flipTrap 同步，trapView.fired 读它）；开局兑现时清掉
    case EV.TRAP_FLIP: {
      const b = S.players[ev.by];
      if (!b) break;
      if (ev.fired) (b.bc || (b.bc = {})).fired = Object.assign({}, b.bc.fired, { [ev.uid]: 1 });
      else if (ev.cause === 'dawn' && b.bc && b.bc.fired && b.bc.fired[ev.uid]) { const f = Object.assign({}, b.bc.fired); delete f[ev.uid]; b.bc.fired = f; }
      break;
    }
    // —— 敌人 ——
    case EV.INTENT: { const e = unitOf(S, ev.eid); if (e) e.intent = ev.intent ? cloneJ(ev.intent) : null; break; }
    case EV.ENEMY_ACT: S.acting = ev.eid; break;
    case EV.TARGET_REVEAL: { const e = unitOf(S, ev.eid); if (e && e.intent) e.intent.target = ev.target; break; }
    case EV.ENEMY_ACT_END: S.acting = null; break;
    // —— 倒下与星魂 ——
    case EV.DOWN: { const p = S.players[ev.pid]; p.down = true; p.hp = 0; p.block = 0; p.energy = 0; break; }   // 与 engine.goDown 同步清零
    case EV.SOUL_AID: S.players[ev.pid].soulAidUsed = true; break;
    case EV.REVIVE: { const p = S.players[ev.pid]; p.down = false; p.hp = ev.hp; p.block = 0; S.flags.revived = true; break; }
    // —— 精英 / 首领（contracts.js 之外的事件，见 engine.js EV_EXTRA）——
    case EV_EXTRA.SPAWN: S.enemies[ev.enemy.idx] = cloneJ(ev.enemy); break;
    case EV_EXTRA.ENEMY_PHASE: { const e = unitOf(S, ev.eid); if (e) { e.phase = ev.phase; e.hp = ev.hp; e.maxHp = ev.maxHp; e.block = ev.block; } break; }
    // —— 首领星座盘 + 合体技（src/core/constellation.js）——
    case EV_EXTRA.CONST_OPEN: S.const = cloneJ(ev.board); break;
    case EV_EXTRA.CONST_LIGHT: if (S.const) { S.const.lit[ev.slot] = { by: ev.by, age: 0 }; if (ev.dustUsed && S.const.dust) S.const.dust[ev.by] = 1; } break;   // dustUsed：维迦的星屑用掉了
    case EV_EXTRA.CONST_FORM: if (S.const) { const C = S.const; for (const i of ev.cleared) C.lit[i] = null; C.turn.push(ev.shape); C.formed = ev.formed; C.unlocked = ev.unlocked; if (ev.tally) { C.tally = { p1: ev.tally.p1, p2: ev.tally.p2 }; C.hold = ev.hold; } if (ev.perm) C.perm = ev.perm.slice(); if (ev.segs) C.segs = ev.segs.slice(); } break;   // perm / segs：永久连星（归途星图）
    case EV_EXTRA.CONST_RESET: if (S.const) { S.const.lit = cloneJ(ev.lit); S.const.turn = []; S.const.ready = { p1: ev.ready.p1, p2: ev.ready.p2 }; if (ev.rot != null) S.const.rot = ev.rot; } break;   // rot：轮转盘（环暮）
    case EV_EXTRA.ITEM_USE: { const p = S.players[ev.pid]; if (p && Array.isArray(p.items)) p.items[ev.slot] = null; break; }   // v1.8 星露：瓶位清空（效果走随后的事件）
    case EV_EXTRA.CONST_HOLD: if (S.const) { S.const.hold = ev.hold; S.const.unlocked = ev.unlocked; S.const.formed = ev.formed; } break;   // v1.8 攒着的合体技
    case EV_EXTRA.COMBO_READY: if (S.const) S.const.ready = { p1: ev.ready.p1, p2: ev.ready.p2 }; break;
    case EV_EXTRA.COMBO_FIRE: if (S.const) { S.const.used = true; S.const.ready = { p1: false, p2: false }; } break;
    case EV_EXTRA.CONST_BLOCK: if (S.const) S.const.blocked = ev.blocked.slice(); break;
    case EV_EXTRA.CONST_SEEN: if (S.const) S.const.seen = ev.seen.slice(); break;   // 暗星盘（缄）：显形的星位全量
    case EV_EXTRA.CONST_GATE: if (S.const) { if (ev.closed) S.const.closed = ev.closed.slice(); if (ev.only != null) S.const.only = ev.only; if (ev.cyc != null) S.const.cyc = ev.cyc; } break;   // 终幕：潮位盘关闭的星位 / 经纬盘本回合指定的图形
    // —— 凛 · 霜剑鞘 ——
    case EV_EXTRA.SHEATH: {
      const p = S.players[ev.pid];
      if (!p) break;
      const got = pull(p.hand, ev.uid);
      p.sheath = Object.assign(got ? instOf(got) : instOf(ev), { charge: ev.charge || 0 });
      p.sheathUsed = true;
      break;
    }
    case EV_EXTRA.SHEATH_CHARGE: {
      const p = S.players[ev.pid];
      if (p && p.sheath) p.sheath.charge = ev.charge;
      break;
    }
    case EV_EXTRA.UNSHEATH: {
      const p = S.players[ev.pid];
      if (p) { p.sheath = null; p.sheathUsed = true; }
      break;
    }
    case EV_EXTRA.SHEATH_CLEAR: {
      const p = S.players[ev.pid];
      if (p) p.sheath = null;
      break;
    }
    // detonate / intentBroken 只是演出提示，不改显示字段（数值由紧随其后的事件推进）；trapFlip 只同步兼得的 fired（见上）
  }
  return S;
}
