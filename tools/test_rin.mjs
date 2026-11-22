import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, battleConfig, CARDS, CARDS_UP, createBattle, cstBonusOf, CORE_PIECES, selectors, serialize, load } from '../src/core/index.js';
import { afterIceDefense } from '../src/core/engine.js';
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
test('冰火相消三态按新施加层数计算，和解信物共享消耗', () => {
  for (const [bond, frost, burn, shock] of [['rift',0,0,3],['thaw',1,2,1],['mended',3,3,0]]) {
    const s = battle('p1', { rinBond: bond }), e = s.enemies[0];
    e.burn = 3; e.burnBy = { p1: 0, p2: 3 };
    const events = play(s, 'p1', 'coldWake', e.id);
    assert.deepEqual([e.frost, e.burn], [frost, burn], bond);
    assert.equal(events.filter(v => v.cause === 'thermalShock').reduce((n,v) => n + v.amount,0), shock);
  }
  const s = battle('p2', { rinBond: 'mended', relics: { shared: ['sharedEmberFrost'] } }), e = s.enemies[0];
  e.frost = 3; e.burn = 2;
  play(s, 'p1', 'burnOut', e.id);
  assert.equal(e.frost + e.burn, 0);
});
test('霜铠、凝锋、解封与逐段减伤', () => {
  const s = battle(), p = s.players.p1, q = s.players.p2, e = s.enemies[0];
  play(s, 'p1','guardPartner'); play(s, 'p1','guardPartner');
  assert.equal(p.armor, 6); assert.equal(q.armor, 3);
  p.armor = 2; e.frost = 3;
  assert.equal(afterIceDefense(s,e,p,4,3), 4);
  play(s,'p1','stillBreath');
  assert.equal(p.edge, 2);
  play(s,'p1','sunderPeak',e.id,true);
  assert.equal(p.edge, 1);
  p.hp = 2;
  play(s,'p1','unsealOne');
  assert.equal(p.hp, 1);
  assert.equal(p.bc.frostCap, 1);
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
