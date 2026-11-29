import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, applyEvent, battleConfig, CARDS, CARDS_UP, checksum, createBattle, cstBonusOf, CORE_PIECES, KEYWORDS, selectors, serialize, load } from '../src/core/index.js';
import { CMD, REJECT } from '../src/battle/contracts.js';
import { afterIceDefense, incomingRule, intentView } from '../src/core/engine.js';
import { TEXT_MAX, textUnits } from '../src/core/selectors.js';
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
  assert.equal(cards.length, 47);
  assert.deepEqual(['T0','T1a','T1b','T2','T3'].map(t => cards.filter(c => c.pool === t).length), [13,14,6,6,8]);
  assert.deepEqual(['common','uncommon','rare'].map(t => cards.filter(c => c.rarity === t).length), [19,17,11]);
  for (const [code, list] of Object.entries(CORE_PIECES.rin)) {
    assert.deepEqual(cstBonusOf(list, 'rin'), ['a','b','c'].map(s => 'cst' + code + s));
  }
  for (const pid of ['p1','p2']) {
    const s = battle(pid, { rinRings: 2 });
    assert(s.players[pid].hand.some(c => c.id === 'iceCleave'));
    assert.equal(s.players[pid].hp, s.players[pid].maxHp - 4);
    assert.equal(s.players[pid].armor, 2, '封星环：第 1 回合获得 2 层霜铠');
    assert.ok(s.enemies.every(en => (en.frost || 0) === 0), '封星环（11.29 #9）：初始遗物不再自动施加开局全敌冻伤');
    const e = s.enemies[0], hp = e.hp;
    play(s, pid, 'strike', e.id);
    assert.equal(e.marks[pid] || 0, 0);
    assert.equal(hp - e.hp, CARDS.strike.dmg);
    assert.deepEqual(load(serialize(s)), s);
    assert.equal(battle(pid, { rinRings: 3, rinBacklashPerRing: 0 }).players[pid].hp, s.players[pid].maxHp);
  }
});
test('冻伤、冻结顺延原招、冰裂与存读档', () => {
  const s = battle(), e = s.enemies[0];
  const original = [e.intentId, e.tgt, e.step];
  e.frost = 2;
  play(s, 'p1', 'iceLock', e.id); // 冻伤 +4 -> 6，冻结线 8 - 2 = 6 -> 触发冻结
  assert.equal(e.frozen, 1);
  assert.equal(e.frost, 3);
  assert.equal(selectors.intentOf(s,e.id).frozen, true);
  assert(selectors.statusList(s, e.id).some(x => x.key === 'frostWound'));
  const reloaded = load(serialize(s));
  end(s); end(reloaded);
  assert.deepEqual(s, reloaded);
  assert.deepEqual([e.intentId, e.tgt, e.step], original);
  assert.equal(e.iceCrack, 1, '解冻后仅在刚解冻的那一回合（iceCrack = 1）免疫冻结');
  assert.equal(e.frozen, 0);
  play(s, 'p1', 'iceLock', e.id);
  assert.equal(e.frozen, 0, '刚解冻的本回合不能马上再冻住');
  end(s);
  assert.equal(e.iceCrack, 0, '再过一轮敌方出手后冰裂解除');
  e.frost = 6 - 4;
  play(s, 'p1', 'iceLock', e.id);
  assert.equal(e.frozen, 1, '隔一回合后可再次冻结');
});
test('未和解时灼烧和冻伤共存，和解后靠稀有信物共享消耗', () => {
  for (const bond of ['rift', 'thaw', 'mended']) {
    const s = battle('p1', { rinBond: bond }), e = s.enemies[0];
    const f0 = e.frost || 0;
    e.burn = 3; e.burnBy = { p1: 0, p2: 3 };
    const events = play(s, 'p1', 'coldWake', e.id);
    assert.deepEqual([e.frost, e.burn], [f0 + 3, 3], bond);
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
    e.frost = 10; e.iceCrack = 2;   // 基础冻伤上限 8 + cstR1a 2 = 10
    end(s);
    assert.equal(e.frost, 5);
    assert.equal(p.bc.frostRemnant, 4);
    assert.equal(s.players.p2.bc.frostRemnant || 0, 0);
    const ev = play(s, 'p1', 'rimeCut', e.id);   // 5 + (2 + 4) = 11 > 10 -> 溢出 1 层 * 1 = 1
    assert.equal(e.frost, 10);
    assert.equal(p.bc.frostRemnant, 0);
    assert.equal(e.frozen || 0, 0, '冰裂期间补冻伤不冻结');
    assert.equal(ev.filter((v) => v.cause === 'spill').reduce((n, v) => n + v.amount, 0), 1);
    const ev2 = play(s, 'p1', 'rimeCut', e.id);   // 10 + 2 = 12 > 10 -> 溢出 2 层
    assert.equal(e.frost, 10);
    assert.equal(p.bc.frostRemnant, 0);
    assert.equal(ev2.filter((v) => v.cause === 'spill').reduce((n, v) => n + v.amount, 0), 2, '同一回合第二张不再加余寒');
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
    assert.equal(p.armor, 5, '霜铠每回合只掉 1 层（6 → 5）');
    assert.equal(p.bc.armorRemnant, 1);
    play(s, 'p2', 'guardPartner');
    assert.equal(p.bc.armorRemnant, 1, '搭档给的霜铠不吃余铠');
    assert.equal(p.armor, 8);
    p.armor = 5;
    play(s, 'p1', 'frostGuard');
    assert.equal(p.armor, 7, '自己获得霜铠 1 + 余铠 1 = +2（5 → 7）');
    assert.equal(p.bc.armorRemnant, 0);
  }
  {
    const s = battle();
    const e = s.enemies[0];
    e.frost = 2;
    play(s, 'p1', 'frostHeart');
    const chip = selectors.statusList(s, e.id).find((x) => x.key === 'frostWound');
    const text = chip.lines.map((l) => l.text).join('\n');
    assert.equal(chip.show, '2/8');
    assert.match(text, /当前冻伤 2 \/ 上限 8，冻结线 8（再 6 层冻住）。冻住后这一招顺延一回合，冻伤减半。/);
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
  assert.equal(afterIceDefense(s,e,p,4,3), 3, '冻伤按每段基础伤害扣减：(4 - 3) × 3 = 3');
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
  for (const en of s.enemies) { en.intentId = 'zap'; en.tgt = 'p1'; en.frost = 0; }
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
    for (const en of sd.enemies) { en.intentId = 'zap'; en.tgt = 'p1'; en.frost = 0; }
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
    const sg = battle(), a0 = sg.players.p1.armor;
    play(sg, 'p1', 'guardPartner', null, true);
    assert.deepEqual([sg.players.p1.block, sg.players.p1.armor, sg.players.p2.armor], [5, a0 + 4, 3], '霜护同袍+ 实发与牌面一致且不超搭档上限');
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
      assert.equal(owner.frost,8); assert.equal(owner.frozen,1);
    } else {
      for (const e of enemies.filter(e => e.alive)) assert.deepEqual([e.burn,e.frost],[1,0]);
    }
  }
});
test('所有 52 张凛牌的基础和升级版都可从正式指令打出', () => {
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
    moonReservoir: (c) => (c.block || 0) * 1.2 + c.edge * 3 + (c.draw || 0) * 3.5 + (c.nextHeavyFree || 0) * 8,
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
  // 首领基础冻结线统一为 6，雪国无声 −2 → 4；超出上限不再满溢伤害
  const s = createBattle(battleConfig({ enc: 'B1', seed: 702, chars: { p1: 'rin', p2: 'gunner' } })).state;
  const boss = s.enemies.find((e) => e.alive && !e.part);
  play(s, 'p1', 'whiteSilence');
  boss.frost = 0; boss.frozen = 0; boss.iceCrack = 0;
  play(s, 'p1', 'coldWake', boss.id);   // 冻伤 3 < 4，未冻结
  assert.equal(boss.frozen, 0);
  const hp0 = boss.hp;
  play(s, 'p1', 'coldWake', boss.id);   // 再 3 → 6 ≥ 4 冻结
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
      const f0 = owner.frost || 0;
      const card = { id: 'coldWake', uid: 'cw' + burn };
      s.players[rin].hand.push(card); s.players[rin].energy = 3;
      const pv = apply(structuredClone(s), { type: 'playCard', pid: rin, uid: card.uid, target: owner.id }, true);
      const r = apply(s, { type: 'playCard', pid: rin, uid: card.uid, target: owner.id });
      assert.equal(r.ok, true, r.reason);
      assert.equal(shocksOf(r.events).length, 0);
      assert.deepEqual([owner.burn, owner.frost || 0, owner.hp, s.stats.dmgBy[rin], s.stats.dmgBy[fire]], [burn, f0 + 3, hp0, by0, other0], `凛在 ${rin} 浇上 ${burn} 层火`);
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
      const f0 = e.frost || 0;
      e.burn = burn; e.burnBy = { p1: 0, p2: 0, [fire]: burn };
      const sh = shocksOf(play(s, rin, 'coldWake', e.id));
      assert.equal(sh.length, 0);
      assert.deepEqual([e.burn, e.frost], [burn, f0 + 3]);
    }
  }
  // 星障下的保底只给冷热冲击：别的直接伤害（满溢）照旧向下取整、没有来源
  const { s, owner } = wardBoss('p1');
  play(s, 'p1', 'winterComing');                       // 冻伤上限 8 + 4 = 12、满溢每层 1
  owner.iceCrack = 9; owner.frost = 12;
  const hp0 = owner.hp, want = Math.floor(3 * 1 * (100 - W) / 100);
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
    assert.deepEqual([owner.burn || 0, owner.frost || 0, owner.frozen, owner.ward], [3, 8, 1, 0], `凛在 ${rin}、${bond}：霜封后的灼烧 / 冻伤`);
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

test('新牌霜刺 / 卸片 / 霜反：数值边界、消耗口径、伏星触发/兜底/兼得、预览与文案', () => {
  // 1. 卡表基础字段校验
  assert.deepEqual([CARDS.frostSpike.name, CARDS.frostSpike.char, CARDS.frostSpike.rarity, CARDS.frostSpike.pool, CARDS.frostSpike.route, CARDS.frostSpike.cost, CARDS.frostSpike.type],
    ['霜刺', 'rin', 'common', 'T1a', 'R3', 1, 'attack']);
  assert.deepEqual([CARDS.shedShard.name, CARDS.shedShard.char, CARDS.shedShard.rarity, CARDS.shedShard.pool, CARDS.shedShard.route, CARDS.shedShard.cost, CARDS.shedShard.type],
    ['卸片', 'rin', 'common', 'T1a', 'R3', 2, 'attack']);
  assert.deepEqual([CARDS.frostCounter.name, CARDS.frostCounter.char, CARDS.frostCounter.rarity, CARDS.frostCounter.pool, CARDS.frostCounter.route, CARDS.frostCounter.cost, CARDS.frostCounter.type],
    ['霜反', 'rin', 'uncommon', 'T1a', 'R3', 1, 'trap']);

  // 2. 霜刺：0/1/2/3/4/6 层霜铠，不消耗霜铠，加伤至多 +6；升级 7 伤，有霜铠才冻伤 2
  for (const [armor, wantBase, wantUp, wantFrostUp] of [
    [0, 6, 7, 0],
    [1, 8, 9, 2],
    [2, 10, 11, 2],
    [3, 12, 13, 2],
    [4, 12, 13, 2],
    [6, 12, 13, 2],
  ]) {
    for (const [up, wantDmg, wantFrost] of [[false, wantBase, 0], [true, wantUp, wantFrostUp]]) {
      const s = battle(), p = s.players.p1, e = s.enemies[0];
      p.bc.firstAttack = 1; p.armor = armor; e.hp = e.maxHp = 200; e.block = 0; e.frost = 0;
      const card = { id: 'frostSpike', uid: 'fs' + armor + (up ? 'u' : ''), up };
      p.hand.push(card); p.energy = 10;
      const pv = selectors.preview(s, { type: 'playCard', pid: 'p1', uid: card.uid, target: e.id });
      assert.equal(pv[e.id].dmg, wantDmg, `霜刺${up ? '+' : ''} ${armor} 层霜铠预览伤害`);
      if (armor > 0) assert.match(pv[e.id].calc, /霜铠加成/);
      const hp0 = e.hp;
      const r = apply(s, { type: 'playCard', pid: 'p1', uid: card.uid, target: e.id });
      assert.equal(r.ok, true, r.reason);
      assert.equal(hp0 - e.hp, wantDmg, `霜刺${up ? '+' : ''} ${armor} 层霜铠实发伤害`);
      assert.equal(p.armor, armor, `霜刺${up ? '+' : ''} 不消耗霜铠`);
      assert.equal(e.frost || 0, wantFrost, `霜刺${up ? '+' : ''} ${armor} 层霜铠冻伤`);
    }
  }

  // 3. 卸片：0/1/2/3/4/6 层霜铠，至多消耗 2 层每层 +4；未升级全扣(used)，升级半扣 ceil(used/2) + 无条件冻伤 2
  for (const [armor, wantBaseDmg, wantBaseLeft, wantUpDmg, wantUpLeft] of [
    [0, 10, 0, 12, 0],
    [1, 14, 0, 16, 0],
    [2, 18, 0, 20, 1],
    [3, 18, 1, 20, 2],
    [4, 18, 2, 20, 3],
    [6, 18, 4, 20, 5],
  ]) {
    for (const [up, wantDmg, wantLeft, wantFrost] of [[false, wantBaseDmg, wantBaseLeft, 0], [true, wantUpDmg, wantUpLeft, 2]]) {
      const s = battle(), p = s.players.p1, e = s.enemies[0];
      p.bc.firstAttack = 1; p.armor = armor; e.hp = e.maxHp = 200; e.block = 0; e.frost = 0;
      const card = { id: 'shedShard', uid: 'ss' + armor + (up ? 'u' : ''), up };
      p.hand.push(card); p.energy = 10;
      const pv = selectors.preview(s, { type: 'playCard', pid: 'p1', uid: card.uid, target: e.id });
      assert.equal(pv[e.id].dmg, wantDmg, `卸片${up ? '+' : ''} ${armor} 层霜铠预览伤害`);
      if (armor > 0) assert.match(pv[e.id].calc, /消耗霜铠/);
      const hp0 = e.hp;
      const r = apply(s, { type: 'playCard', pid: 'p1', uid: card.uid, target: e.id });
      assert.equal(r.ok, true, r.reason);
      assert.equal(hp0 - e.hp, wantDmg, `卸片${up ? '+' : ''} ${armor} 层霜铠实发伤害`);
      assert.equal(p.armor || 0, wantLeft, `卸片${up ? '+' : ''} ${armor} 层剩余霜铠`);
      assert.equal(e.frost || 0, wantFrost, `卸片${up ? '+' : ''} ${armor} 层霜铠冻伤`);
    }
  }

  // 4. 霜反：被攻击时 5/7 伤 + floor(armor/2)*3 至多 +6（不消耗）；未触发下回合开局 4 格挡；升级兼得
  for (const [armor, wantBase, wantUp] of [
    [0, 5, 7],
    [1, 5, 7],
    [2, 8, 10],
    [3, 8, 10],
    [4, 11, 13],
    [6, 11, 13],
  ]) {
    for (const [up, wantDmg] of [[false, wantBase], [true, wantUp]]) {
      const s = battle(), p = s.players.p1, e0 = s.enemies[0], e1 = s.enemies[1];
      e0.hp = e0.maxHp = 200; e0.block = 0; e0.intentId = 'zap'; e0.tgt = 'p1';
      e1.hp = e1.maxHp = 200; e1.block = 0; e1.intentId = 'drift';
      p.armor = armor; p.block = 20;
      play(s, 'p1', 'frostCounter', 'p1', up);
      const tvBefore = selectors.trapView(s, 'p1#t0');
      assert.equal(tvBefore.id, 'frostCounter');
      assert.equal(tvBefore.both, up);
      assert.match(tvBefore.dawn, /格挡.*4/);
      const hp0 = e0.hp;
      const evs = end(s);
      const trapDmg = evs.filter(v => v.type === 'damage' && v.trapCard === 'frostCounter');
      assert.equal(trapDmg.length, 1, `霜反${up ? '+' : ''} 触发一次反击伤害`);
      assert.equal(trapDmg[0].amount, wantDmg, `霜反${up ? '+' : ''} ${armor} 层霜铠反斩伤害`);
      assert.equal(hp0 - e0.hp, wantDmg, `霜反${up ? '+' : ''} ${armor} 层霜铠实发扣血`);
      // 不消耗霜铠（回合开始时按新规则只掉 1 层）
      assert.equal(p.armor || 0, Math.max(0, armor - 1), `霜反${up ? '+' : ''} 不额外消耗霜铠`);
      // 未升级触发后不再获得下回合开局 4 格挡；升级兼得照常获得 4 格挡
      assert.equal(p.block, up ? 4 : 0, `霜反${up ? '+' : ''} 触发后下回合开局格挡`);
      assert.deepEqual(load(serialize(s)), s);
    }
  }
  // 霜反未触发：下回合开局获得 4 格挡（未升级 & 升级均获得）
  for (const up of [false, true]) {
    const s = battle(), p = s.players.p1;
    for (const en of s.enemies) en.intentId = 'drift';
    p.block = 0; p.armor = 4;
    play(s, 'p1', 'frostCounter', 'p1', up);
    const evs = end(s);
    assert.equal(evs.filter(v => v.type === 'damage' && v.trapCard === 'frostCounter').length, 0);
    assert.equal(p.block, 4, `霜反${up ? '+' : ''} 未触发下回合开局 +4 格挡`);
  }
  // 霜反+ 兼得：同一敌方回合遭到两次攻击时，只触发一次反斩、不重复翻开
  {
    const s = battle(), p = s.players.p1;
    for (const en of s.enemies) { en.hp = en.maxHp = 200; en.intentId = 'zap'; en.tgt = 'p1'; }
    p.armor = 4; p.block = 30;
    play(s, 'p1', 'frostCounter', 'p1', true);
    const evs = end(s);
    assert.equal(evs.filter(v => v.type === 'trapFlip' && v.id === 'frostCounter' && v.cause === 'trigger').length, 1, '兼得不重复触发');
    assert.equal(evs.filter(v => v.type === 'trapFlip' && v.id === 'frostCounter' && v.cause === 'dawn').length, 1, '兼得下回合开局照常兑现');
    assert.equal(p.block, 4);
  }
  // 霜反盖在搭档身前：读取搭档（身前角色）的霜铠，与横剑反击同口径
  {
    const s = battle(), p1 = s.players.p1, p2 = s.players.p2, e0 = s.enemies[0], e1 = s.enemies[1];
    e0.hp = e0.maxHp = 200; e0.intentId = 'zap'; e0.tgt = 'p2';
    e1.intentId = 'drift';
    p1.armor = 0; p2.armor = 4; p2.block = 20;
    play(s, 'p1', 'frostCounter', 'p2', false);
    const hp0 = e0.hp;
    end(s);
    assert.equal(hp0 - e0.hp, 11, '盖在搭档身前按身前角色 4 层霜铠结算 5 + 6 = 11');
  }

  // 5. 文案、估宽、关键词与升级对照校验
  for (const id of ['frostSpike', 'shedShard', 'frostCounter']) {
    for (const up of [false, true]) {
      const v = selectors.cardView(null, null, { id, up });
      assert(v && v.text.length > 0, `${id}${up ? '+' : ''} 有卡面文案`);
      const u = textUnits(v.text);
      assert(u <= (TEXT_MAX || 34), `${id}${up ? '+' : ''} 估宽 ${u.toFixed(1)} ≤ 34：${v.text}`);
    }
    const diff = selectors.upgradeDiff(id);
    assert(diff && diff.big, `${id} 升级对照有质变`);
  }
  assert(CARDS.frostSpike.kw.includes('armor') && !CARDS.frostSpike.kw.includes('frostWound'));
  assert(CARDS_UP.frostSpike.kw.includes('armor') && CARDS_UP.frostSpike.kw.includes('frostWound'));
  assert(CARDS.shedShard.kw.includes('armor') && !CARDS.shedShard.kw.includes('frostWound'));
  assert(CARDS_UP.shedShard.kw.includes('armor') && CARDS_UP.shedShard.kw.includes('frostWound'));
  assert(CARDS.frostCounter.kw.includes('armor') && CARDS.frostCounter.kw.includes('trap') && CARDS.frostCounter.kw.includes('dawn') && CARDS.frostCounter.kw.includes('block'));
  assert(CARDS_UP.frostCounter.kw.includes('armor') && CARDS_UP.frostCounter.kw.includes('trap') && CARDS_UP.frostCounter.kw.includes('both') && CARDS_UP.frostCounter.kw.includes('dawn'));
});

test('霜剑鞘：归属与入鞘校验、止水/剑穗联动、敛息护铠、三渠道充能、拔鞘减费冻伤、倒下退牌与回放一致', () => {
  // 1. 归属校验：仅凛有霜剑鞘，非凛无鞘且不污染状态字段
  {
    const nonRin = createBattle(battleConfig({ enc: 'E1', seed: 1, chars: { p1: 'lutia', p2: 'gunner' }, firstBattle: true })).state;
    assert.equal(selectors.sheathView(nonRin, 'p1'), null);
    assert.equal(selectors.sheathView(nonRin, 'p2'), null);
    assert.equal('sheath' in nonRin.players.p1, false);
    const atk = nonRin.players.p1.hand.find(c => CARDS[c.id].type === 'attack');
    assert.equal(selectors.canSheath(nonRin, 'p1', atk.uid).reason, REJECT.NO_SHEATH);
    assert.equal(apply(nonRin, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).reason, REJECT.NO_SHEATH);
  }

  // 2. 入鞘校验：非攻击牌拒绝、0 费入鞘、同回合二次入鞘与鞘满拒绝、兼容止水与静水剑穗，且呈现状态 = 真状态
  {
    const deck = ['frostGuard', 'cleaveMountain', 'frostSpike', 'stillWater', 'coldEdge', 'frostGuard'];
    const cfg = battleConfig({ enc: 'E1', seed: 702, chars: { p1: 'rin', p2: 'gunner' }, relics: { p1: ['sealRing', 'stillTassel'] }, decks: { p1: deck }, firstBattle: true });
    const res = createBattle(cfg);
    const resB = createBattle(structuredClone(cfg));
    const s = res.state, sB = resB.state;
    let shown = res.events.reduce((st, ev) => applyEvent(st, ev), null);
    const seenSheath = (S) => ({
      phase: S.phase, turn: S.turn,
      players: ['p1', 'p2'].map(k => {
        const p = S.players[k];
        return [p.hp, p.block, p.energy, p.armor || 0, p.sheath || null, p.sheathUsed ?? null, p.hand.map(c => c.uid), p.draw.length, p.discard.map(c => c.uid), p.exhaust.map(c => c.uid)];
      }),
      enemies: S.enemies.map(e => [e.id, e.alive, e.hp, e.block, e.frost || 0, e.frozen || 0]),
    });
    const p1 = s.players.p1;
    const skillCard = p1.hand.find(c => c.id === 'frostGuard');
    const atk1 = p1.hand.find(c => c.id === 'cleaveMountain');
    const atk2 = p1.hand.find(c => c.id === 'frostSpike');
    const sw = p1.hand.find(c => c.id === 'stillWater');
    assert(skillCard && atk1 && atk2 && sw, '起手抽到测试用牌');

    // 能力「止水」+ 非攻击牌被拒
    assert.equal(selectors.canSheath(s, 'p1', skillCard.uid).reason, REJECT.WRONG_KIND);
    const step = (cmd) => {
      const ra = apply(s, structuredClone(cmd)), rb = apply(sB, structuredClone(cmd));
      assert.equal(ra.ok, rb.ok);
      assert.equal(JSON.stringify(ra.events), JSON.stringify(rb.events));
      assert.equal(checksum(s), checksum(sB));
      for (const ev of ra.events) shown = applyEvent(shown, ev);
      assert.deepEqual(seenSheath(shown), seenSheath(s));
      return ra;
    };
    let r = step({ type: CMD.PLAY_CARD, pid: 'p1', uid: sw.uid, target: null });
    assert.equal(r.ok, true);

    // 0 费入鞘劈山（不耗剩余 2 能量、不增加 attacks）
    const enBefore = p1.energy;
    assert.equal(selectors.canSheath(s, 'p1', atk1.uid).ok, true);
    r = step({ type: CMD.SHEATH, pid: 'p1', uid: atk1.uid });
    assert.equal(r.ok, true);
    assert.equal(p1.energy, enBefore, '入鞘不耗能量');
    assert.equal(p1.attacks, 0, '入鞘不计入 attacks');
    assert.equal(p1.sheath.id, 'cleaveMountain');
    assert.equal(p1.sheath.charge, 0);
    assert.equal(selectors.canSheath(s, 'p1', atk2.uid).reason, REJECT.SHEATH_FULL);

    // 未充能拔鞘后再试二次入鞘 -> USED
    const e0 = s.enemies[0];
    const f0 = e0.frost || 0;
    const sv0 = selectors.sheathView(s, 'p1');
    assert.equal(sv0.has, true);
    assert.equal(sv0.cost, 2);
    assert.equal(sv0.extraFrost, 0);
    r = step({ type: CMD.UNSHEATH, pid: 'p1', target: e0.id });
    assert.equal(r.ok, true);
    assert.equal(e0.frost || 0, f0, '0 层鞘霜拔鞘不额外附冻伤');
    assert.equal(selectors.canSheath(s, 'p1', atk2.uid).reason, REJECT.USED);
    assert.equal(selectors.canUnsheath(s, 'p1').reason, REJECT.SHEATH_EMPTY);
    assert.deepEqual(load(serialize(s)), s);
  }

  // 3. 敛息护铠 + 霜铠受击养鞘 + 搭档引爆充能 + 满层 −1 费与冻伤冻结 + 凝锋/卸片联动 + 轻装星囊计数含剑鞘
  {
    const s = createBattle(battleConfig({ enc: 'E1', seed: 702, chars: { p1: 'rin', p2: 'gunner' }, firstBattle: true })).state;
    const p1 = s.players.p1, e0 = s.enemies[0], e1 = s.enemies[1];
    e0.hp = e0.maxHp = 200; e0.block = 0; e0.intentId = 'zap'; e0.tgt = 'p1';
    e1.hp = e1.maxHp = 200; e1.block = 0; e1.intentId = 'drift';
    const atk = { id: 'shedShard', uid: 'c' + s.nextUid++ };
    p1.hand.push(atk);
    p1.armor = 2; p1.block = 20;

    // 入鞘卸片（2费）
    assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).ok, true);
    // 结束回合 -> 敛息护铠(+1, 2->3) -> e0攻击p1抵消(+1充能) -> 下回合开始霜铠掉 1 层(3-1=2)，无自动跨回合 +1
    const evs = end(s);
    assert(evs.some(v => v.type === 'sheathCharge' && v.cause === 'armor' && v.charge === 1), '霜铠抵消触发受击养鞘');
    assert.equal(evs.some(v => v.type === 'sheathCharge' && v.cause === 'turn'), false, '不再每回合白给跨回合 +1 鞘霜');
    assert.equal(p1.armor, 2, '回合末+1霜铠至3后开局只掉1层为2');
    assert.equal(p1.sheath.charge, 1, '首轮后最多 1/2 层鞘霜，不会一回合直接攒满');

    // 第2回合：未满层（1/2）不减费（保持 2 费）；卸片非冻伤路线牌，拔鞘不额外附带冻伤
    const svMid = selectors.sheathView(s, 'p1');
    assert.equal(svMid.cost, 2, '1/2 层鞘霜时不减费，仍为 2 费');
    assert.equal(svMid.baseCost, 2);
    assert.equal(svMid.extraFrost, 0, '非冻伤路线牌（卸片）拔鞘不附带额外冻伤');

    // 再过一回合敌方击打霜铠充至 2/2 满层：−1 费（2->1 费），预览与实发一致；非冻伤牌不加额外冻伤
    p1.armor = 1;
    end(s);
    assert.equal(p1.sheath.charge, 2, '封顶 2 层鞘霜');
    const sv = selectors.sheathView(s, 'p1');
    assert.equal(sv.cost, 1);
    assert.equal(sv.baseCost, 2);
    assert.equal(sv.extraFrost, 0);
    assert.equal(sv.card.cost, 1);
    const pv = selectors.preview(s, { type: 'unsheath', pid: 'p1', target: e0.id });
    assert.equal(pv[e0.id].dmg, 14, '卸片10 + 1层霜铠4 = 14');
    e0.frost = 4;
    const hp0 = e0.hp;
    // 第3回合满层拔鞘
    const r = apply(s, { type: CMD.UNSHEATH, pid: 'p1', target: e0.id });
    assert.equal(r.ok, true);
    assert.equal(hp0 - e0.hp, 14, '拔鞘实发伤害与预览 14 一致');
    assert.equal(e0.frost, 4, '非冻伤牌拔鞘不追加冻伤');
    assert.equal(p1.armor || 0, 0, '卸片正常消耗霜铠');
    // 刚出鞘的本回合剑鞘进入冷却，不可立即再次入鞘；下个己方回合开始解锁
    const cdAtk = { id: 'coldEdge', uid: 'c' + s.nextUid++ };
    p1.hand.push(cdAtk);
    assert.equal(p1.sheathUsed, true, '第3回合拔鞘后本回合剑鞘进入冷却');
    assert.equal(selectors.sheathView(s, 'p1').cooldown, true, 'sheathView.cooldown === true');
    assert.equal(selectors.canSheath(s, 'p1', cdAtk.uid).reason, REJECT.USED, '拔鞘当回合不可再次入鞘');
    let shown3 = r.events.reduce((st, ev) => applyEvent(st, ev), JSON.parse(JSON.stringify({ ...s, players: { ...s.players, p1: { ...s.players.p1, sheath: { uid: atk.uid, id: atk.id, charge: 2 }, sheathUsed: false } } })));
    assert.equal(shown3.players.p1.sheath, null);
    assert.equal(shown3.players.p1.sheathUsed, true, 'applyEvent 同步拔鞘冷却');
    end(s);
    assert.equal(p1.sheathUsed, false, '下个己方回合开始冷却解除');
    assert.equal(selectors.sheathView(s, 'p1').cooldown, false);
    const nextAtk = { id: 'coldEdge', uid: 'c' + s.nextUid++ };
    p1.hand.push(nextAtk);
    assert.equal(selectors.canSheath(s, 'p1', nextAtk.uid).ok, true, '下个己方回合可再次入鞘');
    assert.deepEqual(load(serialize(s)), s);

    // 同一轮内同时有搭档引爆与受击抵消，主动充能仍每轮封顶 +1
    const sCap = createBattle(battleConfig({ enc: 'E1', seed: 702, chars: { p1: 'rin', p2: 'gunner' }, firstBattle: true })).state;
    const sp1 = sCap.players.p1, sp2 = sCap.players.p2, se0 = sCap.enemies[0], se1 = sCap.enemies[1];
    se0.hp = se0.maxHp = 200; se0.intentId = 'zap'; se0.tgt = 'p1'; se0.marks.p1 = 2;
    se1.hp = se1.maxHp = 200; se1.intentId = 'zap'; se1.tgt = 'p1';
    const satk = { id: 'shedShard', uid: 'c' + sCap.nextUid++ };
    const sdet = { id: 'twinShot', uid: 'c' + sCap.nextUid++ };
    sp1.hand.push(satk); sp2.hand.push(sdet); sp2.energy = 5;
    assert.equal(apply(sCap, { type: CMD.SHEATH, pid: 'p1', uid: satk.uid }).ok, true);
    assert.equal(apply(sCap, { type: CMD.PLAY_CARD, pid: 'p2', uid: sdet.uid, target: se0.id }).ok, true);
    assert.equal(sp1.sheath.charge, 1, '搭档引爆先 +1');
    sp1.armor = 2; sp1.block = 20;
    end(sCap);
    assert.equal(sp1.sheath.charge, 1, '同一轮受击不再叠加充能，且无跨回合白给 +1，仍为 1/2');
    assert.equal(selectors.sheathView(sCap, 'p1').cost, 2, '2费牌未满层时保持 2 费');

    // 轻装星囊计数含鞘内牌：draw+hand+discard = 14 且鞘内 1 张 = 15 (>14 不给第 1 回合+1能量)
    const lpDeck = ['coldEdge', 'coldEdge', 'frostGuard', 'frostGuard', 'frostGuard', 'coldEdge', 'coldEdge', 'frostGuard', 'frostGuard', 'frostGuard', 'coldEdge', 'coldEdge', 'frostGuard', 'frostGuard'];
    const sLp = createBattle(battleConfig({ enc: 'E1', seed: 702, chars: { p1: 'rin', p2: 'gunner' }, relics: { p1: ['lightPack'] }, decks: { p1: lpDeck }, firstBattle: true })).state;
    const lpP = sLp.players.p1;
    assert.equal(lpP.energy, sLp.rules.energy + 1, '14张牌且空鞘时轻装星囊生效');
    lpP.hand.push({ id: 'coldEdge', uid: 'c' + sLp.nextUid++ });
    assert.equal(lpP.hand.length + lpP.draw.length + lpP.discard.length, 15);
    assert.equal(apply(sLp, { type: CMD.SHEATH, pid: 'p1', uid: lpP.hand[lpP.hand.length - 1].uid }).ok, true);
    assert.equal(lpP.hand.length + lpP.draw.length + lpP.discard.length, 14, '抽手弃 14 张 + 鞘内 1 张 = 总计 15 张');
  }

  // 4. 搭档引爆充能 + 多段攻击只充1次 + AOE 拔鞘全体固定+1冻伤 + 倒下退牌回弃牌堆
  {
    const s = createBattle(battleConfig({ enc: 'E1', seed: 702, chars: { p1: 'rin', p2: 'gunner' }, firstBattle: true })).state;
    const p1 = s.players.p1, p2 = s.players.p2, e0 = s.enemies[0], e1 = s.enemies[1];
    e0.hp = e0.maxHp = 200; e1.hp = e1.maxHp = 200;
    e0.marks.p1 = 2; // 给搭档引爆
    e0.frost = 1; e1.frost = 1;
    const aoeAtk = { id: 'glacierFall', uid: 'c' + s.nextUid++ };
    p1.hand.push(aoeAtk);
    assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: aoeAtk.uid }).ok, true);
    // 搭档引爆凛的星痕 -> 鞘霜 +1
    const detCard = { id: 'twinShot', uid: 'c' + s.nextUid++ };
    p2.hand.push(detCard); p2.energy = 5;
    assert.equal(apply(s, { type: CMD.PLAY_CARD, pid: 'p2', uid: detCard.uid, target: e0.id }).ok, true);
    assert.equal(p1.sheath.charge, 1, '搭档引爆凛星痕使霜剑鞘充能 +1');
    end(s);
    e0.frost = 3; e1.frost = 3;
    e0.marks.p1 = 2;
    const detCard2 = { id: 'twinShot', uid: 'c' + s.nextUid++ };
    p2.hand.push(detCard2); p2.energy = 5;
    assert.equal(apply(s, { type: CMD.PLAY_CARD, pid: 'p2', uid: detCard2.uid, target: e0.id }).ok, true);
    assert.equal(p1.sheath.charge, 2, '第2轮搭档引爆充至满层 2/2');

    // AOE 拔鞘即使 2/2 满层，每个存活敌人也只额外加 1 层冻伤（glacierFall 本身 4 + 鞘霜固定 1 + 已有 3 = 8 冻结）
    p1.energy = 5;
    assert.equal(selectors.sheathView(s, 'p1').extraFrost, 1, '全体牌即使满层2/2也只显示额外冻伤 +1');
    assert.equal(selectors.sheathTargets(s, 'p1').kind, 'allEnemies');
    assert.equal(apply(s, { type: CMD.UNSHEATH, pid: 'p1', target: null }).ok, true);
    assert.equal(e0.frozen, 1);
    assert.equal(e1.frozen, 1);

    // 下一回合再次入鞘并在敌方回合被击倒 -> 鞘内牌退回弃牌堆不丢失
    end(s);
    const atk3 = { id: 'coldEdge', uid: 'c' + s.nextUid++ };
    p1.hand.push(atk3);
    assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk3.uid }).ok, true);
    p1.hp = 1; p1.block = 0; p1.armor = 0;
    e0.frozen = 0; e0.intentId = 'zap'; e0.tgt = 'p1';
    end(s);
    assert.equal(p1.down, true);
    assert.equal(p1.sheath, null, '倒下清空霜剑鞘');
    assert(p1.discard.some(c => c.uid === atk3.uid), '倒下时鞘内牌退回弃牌堆');
    assert.deepEqual(load(serialize(s)), s);
  }

  // 5. 首领战拔鞘也正常点亮星位盘、触发出手后伏星
  {
    const s = createBattle({ ...battleConfig({ enc: 'B1', seed: 702, chars: { p1: 'rin', p2: 'gunner' } }), sim: { startPhase2: true } }).state;
    const p1 = s.players.p1, boss = s.enemies[0];
    const trap = { id: 'overwatch', uid: 'c' + s.nextUid++ };
    const atk = { id: 'coldEdge', uid: 'c' + s.nextUid++ };
    p1.hand.push(trap, atk); p1.energy = 10;
    assert.equal(apply(s, { type: CMD.SET_TRAP, pid: 'p1', uid: trap.uid, owner: 'p1' }).ok, true);
    assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).ok, true);
    const evs = apply(s, { type: CMD.UNSHEATH, pid: 'p1', target: boss.id }).events;
    assert(evs.some(v => v.type === 'constLight' && v.by === 'p1'), '拔鞘点亮首领星位盘');
    assert(evs.some(v => v.type === 'trapFlip' && v.id === 'overwatch'), '拔鞘触发出手后伏星');
  }

  // 6. 反馈 #6：冻伤作用于基础伤害（10×2 冻伤 2 -> 8×2=16；带易伤 24；冻伤 >= 基础伤 -> 0×2 零伤）
  {
    const mkMulti = (frost) => {
      const s = createBattle({
        seed: 702, chars: { p1: 'rin', p2: 'gunner' },
        decks: { p1: ['strike'], p2: ['strike'] },
        encDef: { tier: 'normal', act: 1, list: [['stalker', 0]] },
      }).state;
      const e = s.enemies[0];
      e.str = 6; e.frost = frost; e.intentId = 'rend'; e.lock = 'p1';
      s.players.p1.block = 0; s.players.p1.armor = 0;
      e.intent = intentView(s, e);
      return { s, e };
    };
    const { s: s1, e: e1 } = mkMulti(2);
    assert.deepEqual([e1.intent.dmg, e1.intent.hits], [8, 2], '10×2 冻伤 2 → 意图 8×2');
    assert.equal(selectors.incoming(s1, 'p1'), 16, '预计受伤 8×2 = 16');
    const hp0 = s1.players.p1.hp;
    end(s1);
    assert.equal(hp0 - s1.players.p1.hp, 16, '实际受伤 8+8 = 16');

    const { s: s2, e: e2 } = mkMulti(2);
    s2.players.p1.vuln = 1;
    assert.equal(selectors.incoming(s2, 'p1'), 24, '10×2 冻伤 2 + 易伤 → 12×2 = 24');
    const hpV = s2.players.p1.hp;
    end(s2);
    assert.equal(hpV - s2.players.p1.hp, 24, '易伤实际受伤 12+12 = 24');

    const { s: s3, e: e3 } = mkMulti(10);
    assert.deepEqual([e3.intent.dmg, e3.intent.hits], [0, 2], '冻伤 >= 基础伤害 → 意图 0×2');
    assert.equal(selectors.incoming(s3, 'p1'), 0, '预计受伤 0');
    const hpZ = s3.players.p1.hp;
    end(s3);
    assert.equal(hpZ - s3.players.p1.hp, 0, '实际受伤 0');
    e1.frost = 3;
    assert.equal(afterIceDefense(s1, e1, s1.players.p1, 4, 3), 3, 'afterIceDefense(4,3) 冻伤 3 -> 3');
  }

  // 7. 反馈 #5：队友的霜铠抵消攻击也触发凛的霜剑鞘充能（每轮全队至多 +1，星魂/空鞘不充）
  {
    const mkArmorCase = (seed) => {
      const s = createBattle(battleConfig({ enc: 'E1', seed, chars: { p1: 'rin', p2: 'gunner' }, firstBattle: true })).state;
      const p1 = s.players.p1, p2 = s.players.p2, e0 = s.enemies[0], e1 = s.enemies[1];
      e0.intentId = 'zap'; e0.tgt = 'p2';
      e1.intentId = 'zap'; e1.tgt = 'p2';
      return { s, p1, p2, e0, e1 };
    };
    // ① 仅队友 p2 有霜铠且受击（p1.armor = 0 且不挨打）→ 凛独立触发鞘霜 +1
    {
      const { s, p1, p2 } = mkArmorCase(702);
      const atk = { id: 'shedShard', uid: 'c' + s.nextUid++ };
      p1.hand.push(atk);
      assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).ok, true);
      p1.armor = 0; p1.block = 20;
      p2.armor = 2; p2.block = 20;
      const evs = end(s);
      assert(evs.some(v => v.type === 'sheathCharge' && v.pid === 'p1' && v.cause === 'armor' && v.charge === 1), '① 仅队友 p2 霜铠抵消且凛未受击时触发凛鞘霜 +1');
      assert.equal(p1.sheath.charge, 1);
    }
    // ② p1 与 p2 均有霜铠同轮受击 → 凛鞘霜仍封顶 +1
    {
      const { s, p1, p2, e1 } = mkArmorCase(703);
      e1.intentId = 'zap'; e1.tgt = 'p1';
      const atk = { id: 'shedShard', uid: 'c' + s.nextUid++ };
      p1.hand.push(atk);
      assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).ok, true);
      p1.armor = 2; p1.block = 20;
      p2.armor = 2; p2.block = 20;
      const evs = end(s);
      const chEvs = evs.filter(v => v.type === 'sheathCharge' && v.pid === 'p1' && v.cause === 'armor');
      assert.equal(chEvs.length, 1, '② 两人霜铠同轮均抵消攻击时仅发一次充能事件');
      assert.equal(p1.sheath.charge, 1, '② 两人霜铠同轮均抵消攻击时凛鞘霜仍封顶 +1');
    }
    // ③ 凛倒下（p1.down = true）或空鞘（p1.sheath = null）时队友霜铠抵消 → 不触发鞘霜充能
    {
      const { s, p1, p2 } = mkArmorCase(704);
      const atk = { id: 'shedShard', uid: 'c' + s.nextUid++ };
      p1.hand.push(atk);
      assert.equal(apply(s, { type: CMD.SHEATH, pid: 'p1', uid: atk.uid }).ok, true);
      p1.down = true;
      p1.armor = 0; p2.armor = 2; p2.block = 20;
      const evsDown = end(s);
      assert.equal(evsDown.some(v => v.type === 'sheathCharge' && v.cause === 'armor'), false, '③ 凛倒下（星魂状态）时队友霜铠抵消不触发充能');

      const { s: sEmpty, p1: rEmpty, p2: gEmpty } = mkArmorCase(705);
      rEmpty.sheath = null; rEmpty.armor = 0; gEmpty.armor = 2; gEmpty.block = 20;
      const evsEmpty = end(sEmpty);
      assert.equal(evsEmpty.some(v => v.type === 'sheathCharge' && v.cause === 'armor'), false, '③ 凛空鞘时队友霜铠抵消不触发充能');
    }
  }
});

test('凛冻伤与冻结统一 8 层（不随上限提高）、首领冻结仍可攻击但降伤 40%、刚解冻当回合不可连冻、霜铠每回合只掉 1 层', () => {
  // 1. 普通 / 精英 / 首领：初始冻伤上限均为 8，基础冻结线均为 8
  for (const enc of ['E1', 'L1', 'B1']) {
    const s = createBattle(battleConfig({ enc, seed: 702, chars: { p1: 'rin', p2: 'gunner' } })).state;
    const e = s.enemies.find((x) => x.alive && !x.part);
    e.frost = 0; e.frozen = 0; e.iceCrack = 0;
    play(s, 'p1', 'coldWake', e.id); // +3 -> 3/8
    assert.equal(e.frost, 3);
    assert.equal(e.frozen, 0);
    assert.equal(selectors.statusList(s, e.id).find((x) => x.key === 'frostWound').show, '3/8', `${enc} 基础冻伤上限为 8`);
    play(s, 'p1', 'coldWake', e.id); // +3 -> 6/8，尚未冻结
    assert.equal(e.frost, 6);
    assert.equal(e.frozen, 0, `${enc} 6 层不再触发冻结（冻结线为 8）`);
    play(s, 'p1', 'rimeCut', e.id); // +2 -> 8/8 -> 冻结并减半至 4
    assert.equal(e.frozen, 1, `${enc} 8 层触发冻结`);
    assert.equal(e.frost, 4);
  }

  // 2. 冻伤上限提高（凛冬将至 +4 → 上限 12）后，冻结线仍然保持 8 层（不随上限提高），且首领被冻结仍会出手但伤害 −40%
  {
    const s = createBattle(battleConfig({ enc: 'B1', seed: 702, chars: { p1: 'rin', p2: 'gunner' } })).state;
    const boss = s.enemies.find((x) => x.alive && !x.part);
    play(s, 'p1', 'winterComing'); // frostCap = 8 + 4 = 12
    boss.frost = 0; boss.frozen = 0; boss.iceCrack = 0;
    boss.intentId = 'prism'; boss.tgt = 'p1';
    const rawDmg = intentView(s, boss).dmg;
    play(s, 'p1', 'coldWake', boss.id); // 3
    assert.equal(boss.frozen, 0);
    const bossChip = selectors.statusList(s, boss.id).find((x) => x.key === 'frostWound');
    assert.equal(bossChip.show, '3/12', '冻伤图标展示当前层数与上限 3/12，不直接展示冻结线');
    assert.match(bossChip.lines[0].text, /当前冻伤 3 \/ 上限 12，冻结线 8/, '悬停冻伤详情展示冻结线 8');
    play(s, 'p1', 'coldWake', boss.id); // 6
    play(s, 'p1', 'rimeCut', boss.id); // 8 -> 冻结并减半至 4
    assert.equal(boss.frozen, 1, '冻伤上限提高到 12 后，8 层照常冻结');
    const frozenIv = selectors.intentOf(s, boss.id);
    assert.equal(frozenIv.frozen, undefined, '首领被冻结后意图不再变为跳过');
    assert.equal(frozenIv.frozenBoss, true, '首领被冻结后带 frozenBoss 标记');
    assert.equal(frozenIv.dmg, Math.max(1, Math.floor((rawDmg - 4) * 0.6)), '首领被冻结后本回合攻击伤害为 (原伤 − 冻伤) × 0.6');
    // 解冻当回合首领照常出手打掉血，随后解冻并进入冰裂
    s.players.p1.block = 0; s.players.p1.armor = 0;
    const hp0 = s.players.p1.hp;
    end(s);
    assert.equal(hp0 - s.players.p1.hp, frozenIv.dmg, '首领被冻结时敌方回合照常攻击并造成 −40% 后的伤害');
    assert.equal(boss.frozen, 0);
    assert.equal(boss.iceCrack, 1, '刚解冻当回合 iceCrack = 1');
    boss.frost = 7;
    play(s, 'p1', 'coldWake', boss.id); // 7 + 3 = 10 > 8（上限 12）
    assert.equal(boss.frost, 10, '上限提高后冻伤可叠至 10（≤ 12）');
    assert.equal(boss.frozen, 0, '刚解冻当回合即使叠到 10 层也不触发冻结');
    // 过一轮敌方出手后解禁
    end(s);
    assert.equal(boss.iceCrack, 0);
    boss.frost = 5;
    play(s, 'p1', 'coldWake', boss.id); // 5 + 3 = 8 -> 再次冻结
    assert.equal(boss.frozen, 1, '隔一回合后 8 层可再次冻结');
  }

  // 3. 霜铠每回合只掉 1 层（6->5->4，1->0），不掉一半；keepArmor / noIceDecay / cstR3c 仍保持 0 损失
  {
    const s = battle();
    const p = s.players.p1;
    p.armor = 6;
    end(s);
    assert.equal(p.armor, 5, '6 层霜铠回合开始掉 1 层 -> 5');
    end(s);
    assert.equal(p.armor, 4, '5 层霜铠回合开始掉 1 层 -> 4');
    p.armor = 1;
    end(s);
    assert.equal(p.armor, 0, '1 层霜铠回合开始掉 1 层 -> 0');
    p.armor = 4;
    play(s, 'p1', 'iceVest'); // armor +4 (cap 6 -> 6) + keepArmor
    end(s);
    assert.equal(p.armor, 6, '冰衣 keepArmor 下回合不掉层');
  }
});
