import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, battleConfig, CARDS, CARDS_UP, createBattle, cstBonusOf, CORE_PIECES, KEYWORDS, selectors, serialize, load } from '../src/core/index.js';
import { afterIceDefense, incomingRule } from '../src/core/engine.js';
import { incomingLeft } from '../src/battle/hud/logic.js';
import { comboKindOf } from '../src/core/constellation.js';

function battle(rin = 'p1', options = {}) {
  const chars = rin === 'p1' ? { p1: 'rin', p2: 'gunner' } : { p1: 'gunner', p2: 'rin' };
  return createBattle(battleConfig({ enc: 'E1', seed: 702, chars, firstBattle: true, ...options })).state;
}
function play(state, pid, id, target = null, up = false) {
  const player = state.players[pid];
  const card = { id, uid: 'c' + state.nextUid++, up };
  player.hand.push(card);
  player.energy = 10;
  const type = CARDS[id].trap ? 'setTrap' : 'playCard';
  const r = apply(state, type === 'setTrap' ? { type, pid, uid: card.uid, owner: target } : { type, pid, uid: card.uid, target });
  assert.equal(r.ok, true, id + ' ' + r.reason);
  return r.events;
}
function end(state) {
  let events = [];
  for (const pid of ['p1', 'p2']) events.push(...apply(state, { type: 'endTurn', pid }).events);
  return events;
}
test('起手、封星环、卡池和主星座', () => {
  const cards = Object.values(CARDS).filter(c => c.char === 'rin' && c.pool);
  assert.equal(cards.length, 44);
  assert.deepEqual(['T0','T1a','T1b','T2','T3'].map(t => cards.filter(c => c.pool === t).length), [12,12,6,6,8]);
  assert.deepEqual(['common','uncommon','rare'].map(t => cards.filter(c => c.rarity === t).length), [17,16,11]);
  for (const [code, list] of Object.entries(CORE_PIECES.rin)) {
    assert.deepEqual(cstBonusOf(list, 'rin'), ['a','b','c'].map(s => 'cst' + code + s));
  }
  for (const pid of ['p1','p2']) {
    const s = battle(pid, { rinRings: 2 });
    assert(s.players[pid].hand.some(c => c.id === 'iceCleave'));
    assert.equal(s.players[pid].hp, s.players[pid].maxHp - 4);
    const e = s.enemies[0], hp = e.hp;
    play(s, pid, 'strike', e.id);
    assert.equal(e.marks[pid], 2);
    assert.equal(hp - e.hp, CARDS.strike.dmg + 2);
    assert.deepEqual(load(serialize(s)), s);
    assert.equal(battle(pid, { rinRings: 3, rinBacklashPerRing: 0 }).players[pid].hp, s.players[pid].maxHp);
  }
});
test('冻伤、冻结顺延原招、冰裂与存读档', () => {
  const s = battle(), e = s.enemies[0];
  const original = [e.intentId, e.tgt, e.step];
  e.frost = 2;
  play(s, 'p1', 'iceLock', e.id);
  assert.equal(e.frozen, 1);
  assert.equal(e.frost, 3);
  assert.equal(selectors.intentOf(s,e.id).frozen, true);
  assert(selectors.statusList(s, e.id).some(x => x.key === 'frostWound'));
  const reloaded = load(serialize(s));
  end(s); end(reloaded);
  assert.deepEqual(s, reloaded);
  assert.deepEqual([e.intentId, e.tgt, e.step], original);
  assert.equal(e.iceCrack, 2);
  assert.equal(e.frozen, 0);
  play(s, 'p1', 'iceLock', e.id);
  assert.equal(e.frozen, 0);
});
test('未和解时灼烧和冻伤共存，和解后靠稀有信物共享消耗', () => {
  for (const bond of ['rift', 'thaw', 'mended']) {
    const s = battle('p1', { rinBond: bond }), e = s.enemies[0];
    e.burn = 3; e.burnBy = { p1: 0, p2: 3 };
    const events = play(s, 'p1', 'coldWake', e.id);
    assert.deepEqual([e.frost, e.burn], [3, 3], bond);
    assert.equal(events.filter(v => v.cause === 'thermalShock').length, 0, bond);
  }
  const bare = battle('p2', { rinBond: 'mended' }), eb = bare.enemies[0];
  eb.frost = 3; eb.burn = 2;
  play(bare, 'p1', 'burnOut', eb.id);
  assert.equal(eb.frost, 3, '和解但没有共享信物：灭火不带走冻伤');
  assert.equal(eb.burn, 0);
  const s = battle('p2', { rinBond: 'mended', relics: { shared: ['sharedEmberFrost'] } }), e = s.enemies[0];
  e.frost = 3; e.burn = 2;
  play(s, 'p1', 'burnOut', e.id);
  assert.equal(e.frost + e.burn, 0);
});
test('余寒、余铠、凝锋留下，以及冻伤芯片上的冻结线', () => {
  {
    const s = battle('p1', { relics: { p1: ['sealRing', 'cstR1a'] } });
    const e = s.enemies[0], p = s.players.p1;
    e.frost = 8; e.iceCrack = 2;
    end(s);
    assert.equal(e.frost, 4);
    assert.equal(p.bc.frostRemnant, 4);
    assert.equal(s.players.p2.bc.frostRemnant || 0, 0);
    const ev = play(s, 'p1', 'rimeCut', e.id);
    assert.equal(e.frost, 8);
    assert.equal(p.bc.frostRemnant, 0);
    assert.equal(e.frozen || 0, 0, '冰裂期间补冻伤不冻结');
    assert.equal(ev.filter((v) => v.cause === 'spill').reduce((n, v) => n + v.amount, 0), 4);
    const ev2 = play(s, 'p1', 'rimeCut', e.id);
    assert.equal(e.frost, 8);
    assert.equal(p.bc.frostRemnant, 0);
    assert.equal(ev2.filter((v) => v.cause === 'spill').reduce((n, v) => n + v.amount, 0), 4, '同一回合第二张不再加余寒');
  }
  {
    const s = battle('p1', { relics: { p1: ['sealRing', 'cstR1a'] } });
    const e = s.enemies[0];
    e.frost = 2;
    play(s, 'p1', 'iceLock', e.id);
    assert.equal(e.frozen, 1);
    assert.equal(e.frost, 3);
    assert.equal(s.players.p1.bc.frostRemnant || 0, 0, '冻住当场减半不进余寒');
  }
  {
    const s = battle('p1', { relics: { p1: ['sealRing', 'cstR2a'] } });
    const p = s.players.p1, e = s.enemies[0];
    play(s, 'p1', 'stillBreath');
    play(s, 'p1', 'stillBreath');
    assert.equal(p.edge, 4);
    play(s, 'p1', 'sunderPeak', e.id);
    assert.equal(p.edge, 2);
    const chip = selectors.statusList(s, 'p1').find((x) => x.key === 'edge');
    assert.ok(chip && chip.lines.some((l) => l.text.includes('留下 2 层')));
  }
  {
    const s = battle('p1', { relics: { p1: ['sealRing', 'cstR3a'] } });
    const p = s.players.p1;
    p.armor = 6;
    end(s);
    assert.equal(p.armor, 3);
    assert.equal(p.bc.armorRemnant, 3);
    play(s, 'p2', 'guardPartner');
    assert.equal(p.bc.armorRemnant, 3, '搭档给的霜铠不吃余铠');
    assert.equal(p.armor, 6);
    play(s, 'p1', 'frostGuard');
    assert.equal(p.armor, 8);
    assert.equal(p.bc.armorRemnant, 0);
  }
  {
    const s = battle();
    const e = s.enemies[0];
    e.frost = 2;
    play(s, 'p1', 'frostHeart');
    const chip = selectors.statusList(s, e.id).find((x) => x.key === 'frostWound');
    const text = chip.lines.map((l) => l.text).join('\n');
    assert.equal(chip.show, '2/6');
    assert.match(text, /冻伤 2 \/ 冻结线 6。再 4 层冻住。冻住后这一招顺延一回合，冻伤减半。/);
    assert.match(text, /凛的寒心：冻住的那一回合获得 1 能量、抽 1（每回合一次）。/);
    e.frozen = 1;
    const frozen = selectors.statusList(s, e.id).find((x) => x.key === 'frozen');
    assert.match(frozen.lines[0].text, /这一招已经顺延/);
  }
});
test('霜铠、凝锋、解封与逐段减伤', () => {
  const s = battle(), p = s.players.p1, q = s.players.p2, e = s.enemies[0];
  play(s, 'p1','guardPartner'); play(s, 'p1','guardPartner');
  assert.equal(p.armor, 6); assert.equal(q.armor, 3);
  p.armor = 2; e.frost = 3;
  assert.equal(afterIceDefense(s,e,p,4,3), 9, '冻伤跨段扣完是 9，霜铠不写进攻击合计');
  play(s,'p1','stillBreath');
  assert.equal(p.edge, 2);
  play(s,'p1','sunderPeak',e.id,true);
  assert.equal(p.edge, 1);
  p.hp = 2;
  play(s,'p1','unsealOne');
  assert.equal(p.hp, 1);
  assert.equal(p.bc.frostCap, 1);
});
test('CORE_REV 29：霜铠和格挡一起扣这一轮的将受，劈山消耗凝锋', () => {
  assert.match(KEYWORDS.armor.text, /不减少敌人的攻击/);
  assert.match(KEYWORDS.edge.text, /每层按那张牌写的数字/);
  assert.equal(CARDS.cleaveMountain.heavy, 2);
  assert.equal(CARDS_UP.cleaveMountain.heavy, 2);
  assert.equal(CARDS_UP.cleaveMountain.dmg, 15);
  assert.equal(CARDS_UP.cleaveMountain.retain, true);
  const shown = battle();
  const view = selectors.cardView(shown, 'p1', 'cleaveMountain');
  assert.match(view.text, /重斩：每层 \+<b>2<\/b> 伤/);
  assert.match(view.text, /造成 <b>12<\/b> 伤害/);
  for (const en of shown.enemies) en.intent = { dmg: 10, hits: 3, target: 'p1' };
  shown.players.p1.armor = 4;
  shown.players.p1.block = 6;
  assert.equal(selectors.incoming(shown, 'p1'), 60);
  assert.equal(incomingLeft({ incoming: selectors.incoming }, shown, 'p1'), 50);
  const s = battle(), p = s.players.p1, e = s.enemies[0];
  for (const en of s.enemies) { en.intentId = 'zap'; en.tgt = 'p1'; }
  p.armor = 4; p.block = 6; s.players.p2.block = 0; s.players.p2.armor = 0;
  const hp = p.hp;
  end(s);
  assert.equal(hp - p.hp, 10, '两下 10，格挡 6、霜铠 4，只扣一次');
  const s2 = battle(), p2 = s2.players.p1, e2 = s2.enemies[0];
  p2.bc.firstAttack = 1;
  p2.edge = 3;
  const hp0 = e2.hp;
  play(s2, 'p1', 'cleaveMountain', e2.id);
  assert.equal(hp0 - e2.hp, 18, '12 + 每层 2 × 3 层');
  assert.equal(p2.edge, 0);
  // 劈山悬停同时带凝锋与重斩说明；0/6 层与断岳曲线对照
  assert(CARDS.cleaveMountain.kw.includes('edge') && CARDS.cleaveMountain.kw.includes('iceHeavy'), '劈山关键词同时含凝锋与重斩');
  for (const [edge, wantBase, wantUp] of [[0, 12, 15], [6, 24, 27]]) {
    for (const [up, want] of [[false, wantBase], [true, wantUp]]) {
      const sb = battle(), pb = sb.players.p1, eb = sb.enemies[0];
      pb.bc.firstAttack = 1; pb.edge = edge; eb.hp = eb.maxHp = 200;
      const h = eb.hp; play(sb, 'p1', 'cleaveMountain', eb.id, up);
      assert.equal(h - eb.hp, want, `劈山${up ? '+' : ''} ${edge} 层凝锋`);
    }
  }
  // 单敌多段（8×3、霜铠 4、格挡 0 → 掉 20）与双敌（10+10、霜铠 4、格挡 0 → 掉 16）
  {
    const sm = createBattle(battleConfig({ enc: 'H1', seed: 1, chars: { p1: 'rin', p2: 'gunner' } })).state;
    const pm = sm.players.p1;
    for (const en of sm.enemies) { en.alive = false; en.hp = 0; }
    const e0 = sm.enemies[0]; e0.alive = true; e0.hp = 50; e0.intentId = 'slam'; e0.tgt = 'p1';
    // 用自定义单敌 8×3 验证跨段只扣一次霜铠
    const sm3 = createBattle({
      seed: 1, chars: { p1: 'rin', p2: 'gunner' },
      decks: { p1: ['strike'], p2: ['strike'] },
      encDef: { tier: 'normal', act: 1, list: [['jelly', 0]] },
    }).state;
    sm3.players.p1.armor = 4; sm3.players.p1.block = 0;
    sm3.enemies[0].intentId = 'zap'; sm3.enemies[0].tgt = 'p1';
    assert.equal(incomingRule(sm3, sm3.players.p1), selectors.incoming(sm3, 'p1'), '有霜铠时 incomingRule 与 selectors.incoming 同口径');
    // 10×2 霜铠 4 格挡 0 → 掉 16（两只水母各打 10）
    const sd = battle();
    for (const en of sd.enemies) { en.intentId = 'zap'; en.tgt = 'p1'; }
    sd.players.p1.armor = 4; sd.players.p1.block = 0;
    const hpd = sd.players.p1.hp; end(sd);
    assert.equal(hpd - sd.players.p1.hp, 16, '两段各 10、霜铠 4、格挡 0 → 掉 16');
    // 8×3（连弩/多段场景）：用 ballista 改力量到每段 8（2 + 6 = 8，hits = 3）验证 8×3 霜铠 4 格挡 0 → 掉 20
    const s83 = createBattle({
      seed: 1, chars: { p1: 'rin', p2: 'gunner' },
      decks: { p1: ['strike'], p2: ['strike'] },
      encDef: { tier: 'normal', act: 2, list: [['ballista', 1]] },
    }).state;
    const bal = s83.enemies[0]; bal.str = 6; bal.intentId = 'volley'; bal.tgt = 'p1';
    s83.players.p1.armor = 4; s83.players.p1.block = 0; s83.players.p2.armor = 4; s83.players.p2.block = 0;
    const hp1 = s83.players.p1.hp, hp2 = s83.players.p2.hp;
    end(s83);
    assert.equal((hp1 - s83.players.p1.hp) + (hp2 - s83.players.p2.hp), 20, '8×3、霜铠 4、格挡 0 → 掉 20');
  }
  // 霜护同袍+ 搭档霜铠不超 3 层上限，实发 = 牌面
  {
    const sg = battle();
    play(sg, 'p1', 'guardPartner', null, true);
    assert.deepEqual([sg.players.p1.block, sg.players.p1.armor, sg.players.p2.armor], [5, 4, 3], '霜护同袍+ 实发与牌面一致且不超搭档上限');
  }
});
test('不同席位与信物的均衡招式，以及凛偏色的霜封', () => {
  for (const pid of ['p1','p2']) for (const bond of ['rift','mended']) for (const relic of ['sharedEmberFrost','rimePromise']) {
    const s = battle(pid, { enc:'B2', rinBond:bond, relics:{shared:[relic]} });
    const balanced = { tally:{p1:2,p2:2} };
    assert.equal(comboKindOf(s,balanced),bond === 'mended' ? 'iceFire' : 'duo');
    balanced.tally[pid] = 4;
    assert.equal(comboKindOf(s,balanced),'rimeSeal');
  }
});
test('合招配方与两席实际发动一致，逐目标融化', () => {
  for (const rin of ['p1','p2']) for (const kind of ['rimeSeal','iceFire']) for (const item of ['rimePromise','sharedEmberFrost']) {
    const chars = rin === 'p1' ? { p1:'rin', p2:'gunner' } : { p1:'gunner', p2:'rin' };
    const cfg = battleConfig({ chars, enc:'B1', seed:1, rinBond:'mended', relics:{shared:[item]} });
    const s = createBattle({ ...cfg, sim:{startPhase2:true} }).state;
    s.const.formed = 2;
    s.const.unlocked = true;
    s.const.tally = { p1:2,p2:2 };
    if (kind === 'rimeSeal') s.const.tally[rin] += 3;
    const owner = s.enemies.find(e => e.id === s.const.eid);
    const enemies = s.enemies.filter(e => e.alive);
    for (const [i,e] of enemies.entries()) { e.burn = 3 + i; e.frost = 2 + i; }
    assert.equal(selectors.comboRecipes(s).cur,kind);
    assert.equal(selectors.comboView(s,rin).kind,kind);
    for (const pid of ['p1','p2']) {
      s.players[pid].energy = 3;
      const result = apply(s,{type:'combo',pid,on:true});
      assert(result.ok, result.reason);
      if (pid === 'p2') assert(result.events.some(e => e.kind === kind));
    }
    if (kind === 'rimeSeal') {
      assert.equal(owner.frost,6); assert.equal(owner.frozen,1);
    } else {
      for (const e of enemies.filter(e => e.alive)) assert.deepEqual([e.burn,e.frost],[1,0]);
    }
  }
});
test('所有 49 张凛牌的基础和升级版都可从正式指令打出', () => {
  for (const card of Object.values(CARDS).filter(c => c.char === 'rin')) for (const up of [false,true]) {
    const s = battle(), d = up ? CARDS_UP[card.id] : card;
    const target = d.target === 'enemy' ? s.enemies[0].id : d.target === 'player' ? 'p2' : null;
    play(s,'p1',card.id,target,up);
    if (d.trap) end(s);
  }
});
// CORE_REV 25（审核 1123 §3）：补写牌的突出预算偏差、雪国无声的独立用途、锻星质变落到实发。
test('审核 1123：补写牌预算回到 0.85–1.15 带，雪际一线峰值不超稀有峰值', () => {
  // 口径同审核报告 §3：B = (4 + 7 × 费) × 品级倍率；冻伤 1.15 / 凝锋 3 / 霜铠 1.54 / 抽牌 3.5 / 格挡 1.2 / 双人格挡 1.92 / 全体 × 1.5 / 不减半的霜铠 × 1.25
  const B = (c) => (4 + 7 * c.cost) * { common: 1, uncommon: 1.15, rare: 1.3 }[c.rarity];
  const V = {
    coldWake: (c) => c.frost * 1.15 + c.block * 1.2 + c.draw * 3.5,
    glacierFall: (c) => (c.dmg + c.frost * 1.15) * 1.5,
    moonReservoir: (c) => c.block * 1.2 + c.edge * 3 + c.draw * 3.5,
    iceVest: (c) => c.armor * 1.54 * 1.25 + c.block * 1.2,
    silentNight: (c) => c.blockBoth * 1.92 + c.draw * 3.5,
    snowHorizon: (c) => 0.3 * c.dmg + 0.7 * (c.dmg + 3 * c.heavy),
  };
  for (const [id, f] of Object.entries(V)) {
    const vb = f(CARDS[id]) / B(CARDS[id]);
    assert(vb >= 0.85 && vb <= 1.15, `${CARDS[id].name} V/B ${vb.toFixed(3)}`);
  }
  // 雪际一线：6 层凝锋一次兑现，基础 / 升级 ≤ 原稀有峰值 38.5 / 42.4（原来 43 / 48）
  for (const up of [false, true]) {
    const s = battle(), p = s.players.p1, e = s.enemies[0];
    e.hp = e.maxHp = 300; e.block = 0; p.edge = 6; p.bc.firstAttack = 1;   // first attack relic used up: card-only peak
    const hp0 = e.hp;
    play(s, 'p1', 'snowHorizon', e.id, up);
    assert(hp0 - e.hp <= (up ? 42.4 : 38.5), `雪际一线${up ? '+' : ''} 6 层打了 ${hp0 - e.hp}`);
  }
});
test('审核 1123：雪国无声 = 冻结线 −2、不再给满溢；锻星质变实发', () => {
  // 首领冻结线 10 → 8；超出上限不再满溢伤害（原来与凛冬将至各给满溢 2，叠加护每层 6）
  const s = createBattle(battleConfig({ enc: 'B1', seed: 702, chars: { p1: 'rin', p2: 'gunner' } })).state;
  const boss = s.enemies.find((e) => e.alive && !e.part);
  play(s, 'p1', 'whiteSilence');
  boss.frost = 0; boss.frozen = 0; boss.iceCrack = 0;
  play(s, 'p1', 'iceLock', boss.id);   // 冻伤 4，本回合目标冻结线 −2 → 10 − 2 − 2 = 6，没到
  assert.equal(boss.frozen, 0);
  const hp0 = boss.hp;
  play(s, 'p1', 'coldWake', boss.id);   // 再 3 → 7 ≥ 6 冻结
  assert.equal(boss.frozen, 1);
  assert.equal(hp0, boss.hp, '雪国无声不再给满溢伤害');
  const t = battle(), p = t.players.p1, q = t.players.p2, e = t.enemies[0];
  play(t, 'p1', 'iceParry', e.id, true);
  assert.equal(q.armor, 2, '折霜+：搭档霜铠 2');
  const [a, b] = t.enemies.filter((x) => x.alive);
  a.hp = a.maxHp = 200; b.hp = b.maxHp = 200; a.frost = b.frost = 0;
  play(t, 'p1', 'starfallIce', null, true);
  assert.deepEqual([a.frost, b.frost], [2, 2], '星落霜庭+：全体冻伤 2');
  for (const id of ['swordRest', 'coldLight', 'coldWake', 'silentNight']) assert.equal(CARDS_UP[id].retain, true, id + '+ 保留');
  assert.equal(CARDS_UP.glacierFall.hits, 2);
  void p;
});

/* ======================================================================
 * CORE_REV 26：审核 1123「制作人保留的三项」（制作人确认是 bug，卡牌与数值岗 2026-11-23）
 *   ① 一环解封两张互抽（1 生命、0 能量同回合 100 次、三项上限 +100）→ 消耗；凝冰锁+ 同一类循环 → 0 费后不再抽牌
 *   ② CORE_REV 28 起未和解不再相消：浇霜 / 点火都不产生冷热冲击，两层并存
 *   ③ 霜封把冻伤补到上限，灼烧留在身上（三种关系一样）
 * 这几条在改前代码树（git archive HEAD）上全部 FAIL。
 * ====================================================================== */
import { applyEvent as applyEv26, clone as clone26, checksum as checksum26, RULES as RULES26 } from '../src/core/index.js';
const other26 = (pid) => (pid === 'p1' ? 'p2' : 'p1');
/** 把同一张牌的 n 份放进手里、牌堆清空、0 能量，一直打到打不出为止（上限 cap 次）。返回出牌次数。 */
function spam(s, pid, id, up, n, cap = 60) {
  const p = s.players[pid], d = up ? CARDS_UP[id] : CARDS[id];
  p.hand = Array.from({ length: n }, (_, i) => ({ id, uid: 'loop' + i, up }));
  p.draw = []; p.discard = []; p.energy = 0;
  let k = 0;
  for (; k < cap; k++) {
    const c = p.hand.find((h) => h.id === id);
    if (!c) break;
    const e = s.enemies.find((x) => x.alive);
    if (!e) break;
    const r = apply(s, { type: 'playCard', pid, uid: c.uid, target: d.target === 'enemy' ? e.id : d.target === 'player' ? pid : null });
    if (!r.ok) break;
  }
  return k;
}
/** 首领战（伊瑟阶段二：星位盘已开、星障 30%），凛在 rin 位、菲尔在另一位。 */
function wardBoss(rin, bond = 'rift', relics) {
  const chars = rin === 'p1' ? { p1: 'rin', p2: 'gunner' } : { p1: 'gunner', p2: 'rin' };
  const cfg = battleConfig({ chars, enc: 'B1', seed: 1, rinBond: bond, ...(relics ? { relics } : {}) });
  const s = createBattle({ ...cfg, sim: { startPhase2: true } }).state;
  return { s, owner: s.enemies.find((e) => e.id === s.const.eid) };
}
const shocksOf = (events) => events.filter((v) => v.type === 'damage' && v.cause === 'thermalShock');

test('CORE_REV 26 ①：一环解封消耗——两张互抽在 1 生命、0 能量下只能各打一次，上限累计 = 张数', () => {
  for (const pid of ['p1', 'p2']) for (const up of [false, true]) {
    const s = battle(pid), p = s.players[pid], per = up ? 2 : 1;
    p.hp = 1; p.exhaust = [];
    const n = spam(s, pid, 'unsealOne', up, 2, 100);
    assert.equal(n, 2, `${pid} 一环解封${up ? '+' : ''} 同回合打了 ${n} 次（原来 100 次）`);
    assert.deepEqual([p.bc.frostCap, p.bc.edgeCap, p.bc.armorCap], [2 * per, 2 * per, 2 * per]);
    assert.equal(p.hp, 1, '1 生命保底照旧');
    assert.deepEqual([p.exhaust.filter((c) => c.id === 'unsealOne').length, p.hand.length, p.draw.length, p.discard.length], [2, 0, 0, 0], '两张都进消耗堆');
    assert.deepEqual(load(serialize(s)), s);
  }
  // 玩法意图不变：付 3 生命换三项上限 +1 并抽 1；这一张用完就没了（下一回合不会再抽到）
  const s = battle(), p = s.players.p1;
  p.hp = 10; p.draw = [{ id: 'strike', uid: 'd1' }]; p.discard = []; p.hand = []; p.exhaust = [];
  const ev = play(s, 'p1', 'unsealOne');
  assert.deepEqual([p.hp, p.bc.frostCap, p.bc.edgeCap, p.bc.armorCap], [7, 1, 1, 1]);
  assert.deepEqual(p.hand.map((c) => c.uid), ['d1'], '照常抽 1');
  assert(ev.some((v) => v.type === 'cardMove' && v.id === 'unsealOne' && v.to === 'exhaust'), '事件流：进消耗堆');
  assert(CARDS.unsealOne.kw.includes('exhaust') && CARDS_UP.unsealOne.exhaust === true, '卡面带「消耗」关键词，升级版仍消耗');
});

test('CORE_REV 26 ①：凛的 0 费牌拿 2 / 3 张互抽，都打不到张数以上；凝冰锁+ 配凛冬将至不再 0 能量打穿首领', () => {
  const loops = [];
  for (const card of Object.values(CARDS).filter((c) => c.char === 'rin')) for (const up of [false, true]) {
    const d = up ? CARDS_UP[card.id] : card;
    if (!d || d.cost !== 0 || d.power || d.trap) continue;
    for (const n of [2, 3]) {
      const k = spam(battle(), 'p1', card.id, up, n);
      if (k > n) loops.push(`${d.name}${up ? '+' : ''} × ${n} 张打了 ${k} 次`);
    }
  }
  assert.deepEqual(loops, []);
  // 原来：凛冬将至+（冻伤超上限每层 2 伤害）+ 两张凝冰锁+，0 能量 87 次出牌打死伊瑟两个阶段
  const s = createBattle(battleConfig({ enc: 'B1', seed: 702, chars: { p1: 'rin', p2: 'lutia' } })).state;
  const boss = s.enemies.find((e) => e.alive && !e.part), hp0 = boss.hp;
  play(s, 'p1', 'winterComing', null, true);
  const k = spam(s, 'p1', 'iceLock', true, 2, 300);
  assert.equal(k, 2);
  assert(boss.alive && boss.phase === 1 && hp0 - boss.hp <= 8, `凝冰锁+ × 2 只打了 ${hp0 - boss.hp}`);
  assert.deepEqual([CARDS_UP.iceLock.cost, CARDS_UP.iceLock.draw || 0, CARDS.iceLock.draw], [0, 0, 1], '凝冰锁：基础 1 费抽 1，升级 0 费不抽');
});

test('CORE_REV 28：未和解时浇霜和点火都不相消，星障下也不再有冷热冲击', () => {
  const W = RULES26.ward.pct;
  for (const rin of ['p1', 'p2']) {
    const fire = other26(rin);
    for (const burn of [1, 3]) {
      const { s, owner } = wardBoss(rin);
      assert.equal(owner.ward, W);
      owner.burn = burn; owner.burnBy = { p1: 0, p2: 0, [fire]: burn };
      const hp0 = owner.hp, by0 = s.stats.dmgBy[rin], other0 = s.stats.dmgBy[fire];
      const shown0 = clone26(s);
      const card = { id: 'coldWake', uid: 'cw' + burn };
      s.players[rin].hand.push(card); s.players[rin].energy = 3;
      const pv = apply(structuredClone(s), { type: 'playCard', pid: rin, uid: card.uid, target: owner.id }, true);
      const r = apply(s, { type: 'playCard', pid: rin, uid: card.uid, target: owner.id });
      assert.equal(r.ok, true, r.reason);
      assert.equal(shocksOf(r.events).length, 0);
      assert.deepEqual([owner.burn, owner.frost || 0, owner.hp, s.stats.dmgBy[rin], s.stats.dmgBy[fire]], [burn, 3, hp0, by0, other0], `凛在 ${rin} 浇上 ${burn} 层火`);
      assert(!(pv.bd || []).some((x) => x.parts && x.parts.some((p) => /冷热冲击/.test(p.label || ''))), '预览里不再有冷热冲击');
      let shown = shown0; for (const ev of r.events) shown = applyEv26(shown, ev);
      const eo = shown.enemies.find((x) => x.id === owner.id);
      assert.deepEqual([eo.hp, eo.burn || 0, eo.frost || 0], [owner.hp, owner.burn || 0, owner.frost || 0]);
    }
    {
      const { s, owner } = wardBoss(rin);
      owner.frost = 1; owner.block = 0;
      const ev = play(s, fire, 'snapShot', owner.id);
      assert.equal(shocksOf(ev).length, 0);
      assert.deepEqual([owner.frost || 0, owner.burn || 0], [1, 1], `菲尔在 ${fire} 点火不吃掉冻伤`);
    }
    for (const burn of [1, 3]) {
      const s = battle(rin), e = s.enemies[0];
      e.burn = burn; e.burnBy = { p1: 0, p2: 0, [fire]: burn };
      const sh = shocksOf(play(s, rin, 'coldWake', e.id));
      assert.equal(sh.length, 0);
      assert.deepEqual([e.burn, e.frost], [burn, 3]);
    }
  }
  // 星障下的保底只给冷热冲击：别的直接伤害（满溢）照旧向下取整、没有来源
  const { s, owner } = wardBoss('p1');
  play(s, 'p1', 'winterComing');                       // 冻伤上限 +4、满溢每层 2
  owner.iceCrack = 9; owner.frost = 10;
  const hp0 = owner.hp, want = Math.floor(3 * 2 * (100 - W) / 100);
  const spill = play(s, 'p1', 'coldWake', owner.id).filter((v) => v.type === 'damage' && v.cause === 'spill');
  assert.deepEqual([spill.length, spill[0].amount, spill[0].src, hp0 - owner.hp], [1, want, null, want]);
});

test('CORE_REV 28：霜封把冻伤补到上限，灼烧留着，三种关系都没有冷热冲击；两种座次、重放一致', () => {
  for (const rin of ['p1', 'p2']) for (const bond of ['rift', 'thaw', 'mended']) {
    const fire = other26(rin);
    const fresh = () => {
      const { s, owner } = wardBoss(rin, bond, bond === 'mended' ? { shared: ['rimePromise'] } : null);
      s.const.formed = 2; s.const.unlocked = true; s.const.tally = { p1: 2, p2: 2 }; s.const.tally[rin] += 3;
      owner.burn = 3; owner.burnBy = { p1: 0, p2: 0, [fire]: 3 }; owner.frost = 0;
      for (const pid of ['p1', 'p2']) s.players[pid].energy = 3;
      return { s, owner };
    };
    const { s, owner } = fresh();
    assert.equal(selectors.comboView(s, rin).kind, 'rimeSeal');
    let shown = clone26(s);
    const events = [], by0 = s.stats.dmgBy[rin];
    for (const pid of ['p1', 'p2']) {
      const r = apply(s, { type: 'combo', pid, on: true });
      assert(r.ok, r.reason);
      events.push(...r.events);
    }
    for (const ev of events) shown = applyEv26(shown, ev);
    assert(events.some((v) => v.kind === 'rimeSeal'), '发动的是霜封');
    assert.deepEqual([owner.burn || 0, owner.frost || 0, owner.frozen, owner.ward], [3, 6, 1, 0], `凛在 ${rin}、${bond}：霜封后的灼烧 / 冻伤`);
    assert.equal(shocksOf(events).length, 0, `${bond} 没有冷热冲击`);
    assert.equal(s.stats.dmgBy[rin], by0);
    assert.equal(s.stats.riftCancel || 0, 0);
    const eo = shown.enemies.find((x) => x.id === owner.id);
    assert.deepEqual([eo.hp, eo.burn || 0, eo.frost || 0, eo.frozen, eo.ward], [owner.hp, owner.burn || 0, owner.frost || 0, owner.frozen, owner.ward], '呈现状态 = 真状态');
    // 存读档 / 重放：同样的指令在新开的同一场上得到同一个校验和
    assert.deepEqual(load(serialize(s)), s);
    const again = fresh();
    for (const pid of ['p1', 'p2']) apply(again.s, { type: 'combo', pid, on: true });
    assert.equal(checksum26(again.s), checksum26(s));
  }
});

// CORE_REV 26：两端一致性（局域网 = 主机排好序的同一串指令在两端各 apply 一遍）。凛 + 菲尔误会期，牌组塞满这次改到的牌，
// 随机合法出牌：两份独立状态逐条校验和一致、事件流逐条相同、中途存读档再接着打仍一致、事件推进的呈现状态 = 真状态。
test('CORE_REV 26：凛 + 菲尔（误会 / 解冻）随机对局——两端逐条校验和一致、存读档接续一致、呈现状态 = 真状态', () => {
  const rnd = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const rinDeck = ['unsealOne', 'unsealOne', 'iceLock', 'iceLock', 'coldWake', 'coldWake', 'rimeTide', 'frostFlurry', 'winterComing', 'coldEdge', 'iceCleave', 'rimeSight'].map((id, i) => ({ id, up: i % 2 === 1 }));
  const fireDeck = ['snapShot', 'snapShot', 'sparkSpray', 'sparkSpray', 'tracer', 'tracer', 'wildfire', 'burnOut', 'strike', 'defend'].map((id, i) => ({ id, up: i % 3 === 0 }));
  // 界面读的那部分状态（规则内部的 step / stats / tc 等不靠事件推进，控制器在队列播完后整份对齐）
  const seen = (S) => ({ phase: S.phase, turn: S.turn,
    players: ['p1', 'p2'].map((k) => { const p = S.players[k]; return [p.hp, p.block, p.energy, p.armor || 0, p.edge || 0, p.down, p.hand.map((x) => x.uid), p.draw.length, p.discard.map((x) => x.uid), p.exhaust.map((x) => x.uid)]; }),
    enemies: S.enemies.map((e) => [e.id, e.alive, e.hp, e.block, e.burn || 0, e.frost || 0, e.frozen || 0, e.iceCrack || 0, e.ward || 0, e.dazed || 0, e.marks]) });
  let shocks = 0, unseals = 0, cmds = 0;
  for (const rin of ['p1', 'p2']) for (const [enc, bond, seed] of [['E1', 'rift', 11], ['H2', 'rift', 12], ['B1', 'rift', 13], ['B1', 'thaw', 14]]) {
    const chars = rin === 'p1' ? { p1: 'rin', p2: 'gunner' } : { p1: 'gunner', p2: 'rin' };
    const cfg = battleConfig({ enc, seed, chars, rinBond: bond, decks: { [rin]: rinDeck, [other26(rin)]: fireDeck } });
    const mk = () => createBattle({ ...structuredClone(cfg), ...(enc === 'B1' ? { sim: { startPhase2: true } } : {}) });
    const a0 = mk(), b0 = mk();
    let A = a0.state, B = b0.state, shown = null;
    for (const ev of a0.events) shown = applyEv26(shown, ev);
    const R = rnd(seed * 7919 + (rin === 'p1' ? 1 : 2));
    for (let step = 0; step < 220 && A.phase === 'player'; step++) {
      const pid = R() < 0.5 ? 'p1' : 'p2', p = A.players[pid];
      let cmd = null;
      const playable = p.down || p.ready ? [] : p.hand.filter((c) => selectors.canPlay(A, pid, c.uid).ok);
      if (p.pickDiscard > 0 && p.hand.length) cmd = { type: 'discard', pid, uid: p.hand[0].uid };
      else if (playable.length && R() < 0.8) {
        const c = playable[Math.floor(R() * playable.length)], tg = selectors.cardTargets(A, pid, c.uid);
        const aimed = tg.kind === 'enemy' || tg.kind === 'player' || tg.kind === 'trapOwner';
        if (aimed && !tg.refs.length) continue;
        const target = aimed ? tg.refs[Math.floor(R() * tg.refs.length)] : null;
        cmd = tg.kind === 'trapOwner' ? { type: 'setTrap', pid, uid: c.uid, owner: target } : { type: 'playCard', pid, uid: c.uid, target };
      } else if (!p.ready) cmd = { type: 'endTurn', pid };
      if (!cmd) continue;
      const ra = apply(A, structuredClone(cmd)), rb = apply(B, structuredClone(cmd));
      assert.equal(ra.ok, rb.ok);
      if (!ra.ok) continue;
      cmds++;
      assert.equal(JSON.stringify(ra.events), JSON.stringify(rb.events), `两端事件流不同：${enc} ${bond} 第 ${step} 步 ${JSON.stringify(cmd)}`);
      assert.equal(checksum26(A), checksum26(B), `两端校验和不同：${enc} ${bond} 第 ${step} 步`);
      for (const ev of ra.events) shown = applyEv26(shown, ev);
      assert.equal(JSON.stringify(seen(shown)), JSON.stringify(seen(A)), `shown != state: ${enc} ${bond} step ${step} ${JSON.stringify(cmd)}`);
      shocks += ra.events.filter((v) => v.cause === 'thermalShock').length;
      if (cmd.type === 'playCard' && ra.events.some((v) => v.type === 'cardPlay' && v.id === 'unsealOne')) unseals++;
      if (step % 37 === 5) B = load(serialize(B));   // 客机中途重连 / 读档：从快照接着打
    }
    for (const pid of ['p1', 'p2']) {
      const n = A.players[pid].exhaust.filter((c) => c.id === 'unsealOne').length + [...A.players[pid].hand, ...A.players[pid].draw, ...A.players[pid].discard].filter((c) => c.id === 'unsealOne').length;
      assert.equal(n, pid === rin ? 2 : 0, '一环解封不会凭空多出或消失');
    }
    assert((A.players[rin].bc.frostCap || 0) <= 3, `unsealOne caps: ${JSON.stringify(A.players[rin].bc)}`);   // 1 + 2
  }
  if (process.env.SHOW) console.log({ cmds, shocks, unseals });
  assert(cmds > 400 && shocks === 0 && unseals >= 8, `样本：指令 ${cmds}、冷热冲击 ${shocks}、一环解封 ${unseals}`);
});
