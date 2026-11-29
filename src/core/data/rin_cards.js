// 角色_凛_v1 的定稿牌与各层过渡牌。统一交给 cards.js 的 def 冻结、派生关键词。
export function rinCards(def) {
  const cards = {};
  const add = (id, name, type, cost, rarity, pool, route, effects, up) => {
    const target = effects.aoe ? 'allEnemies' : type === 'attack' ? 'enemy' : type === 'trap' ? 'player' : 'self';
    const art = type === 'attack' ? 'starMark' : type === 'trap' ? 'guardStar' : 'defend';
    cards[id] = def({ id, name, char: 'rin', type, cost, rarity, pool, route, starter: !pool,
      target, art, fx: type === 'attack' ? 'slash' : 'cast', ...effects, ...effects.power, up: { ...up, ...up.power } });
  };
  const A = 'attack', S = 'skill', T = 'trap', P = 'power';
  const C = 'common', U = 'uncommon', R = 'rare';
  add('coldEdge', '寒锋', A, 1, C, null, null, { dmg: 5, mark: 2, edge: 1 }, { dmg: 7, frost: 2, edge: 2 });
  add('iceCleave', '断冰', A, 1, C, null, null, { dmg: 6, det: 3 }, { dmg: 8, detFrost: 2 });
  add('cleaveMountain', '劈山', A, 2, C, null, null, { dmg: 12, heavy: 2 }, { dmg: 15, retain: true });   // CORE_REV 29：起始重斩，每层 +2。没有凝锋时仍是 12。断岳每层 4，攒到 2 层之后更赚。
  add('frostGuard', '凝霜护体', S, 1, C, null, null, { block: 5, armor: 1, signature: true }, { block: 7, armor: 2, keepArmor: true });
  add('iai', '横剑反击', T, 1, C, null, null, { trap: { when: 'attacked', dmg: 6, armor: 2, dawn: { armor: 2, block: 3 } } },
    { trap: { when: 'attacked', dmg: 8, armor: 2, both: true, dawn: { armor: 2, block: 3 } } });

  add('frostFlurry', '霜屑连斩', A, 1, C, 'T0', 'R1', { dmg: 4, hits: 2, frostHit: 1 }, { hits: 3 });
  add('rimeTide', '寒潮', S, 1, C, 'T0', 'R1', { block: 6, frostAll: 2 }, { frostAll: 3, frostCap: 1 });
  add('rimeCut', '雪切', A, 1, C, 'T0', 'R1', { dmg: 7, frost: 2 }, { dmg: 10, frost: 3 });
  add('coldWake', '寒流', S, 1, U, 'T0', 'R1', { target: 'enemy', frost: 3, block: 4, draw: 1 }, { frost: 4, retain: true });   // CORE_REV 25：升级的格挡前移进基础（V/B 0.55 → 0.93），升级改保留
  add('shatter', '碎冰', A, 1, C, 'T1a', 'R1', { dmg: 5, shatter: 2, shatterBlock: 1 }, { dmg: 8, retain: true });
  add('glacierBlade', '积霜之刃', A, 1, C, 'T1a', 'R1', { dmg: 7, frost: 2, growFrost: 1 }, { dmg: 4, hits: 2, frost: 0, frostHit: 2 });
  add('frostVine', '霜蔓', S, 1, U, 'T1a', 'R1', { target: 'enemy', spreadFrost: true, block: 4, draw: 1 }, { draw: 2 });
  add('rimeSight', '寒眸', S, 0, U, 'T1a', 'R1', { findFrost: 1, retain: true }, { findFrost: 2 });
  add('iceLock', '凝冰锁', S, 1, U, 'T1b', 'R1', { target: 'enemy', frost: 4, freezeEase: 2, draw: 1, signature: true }, { cost: 0, draw: 0 });   // CORE_REV 26：升级减到 0 费后不再抽牌（0 费 + 抽 1 + 不消耗，两张互抽无限出；配凛冬将至的满溢 0 能量打穿首领）
  add('frostHeart', '寒心', P, 1, U, 'T1b', 'R1', { power: { onFreeze: 1 } }, { cost: 0 });
  add('winterComing', '凛冬将至', P, 1, R, 'T2', 'R1', { power: { frostLimit: 4, frostSpill: 1 } }, { cost: 0 });
  add('thousandFrost', '千霜葬', A, 2, R, 'T2', 'R1', { dmg: 9, aoe: true, shatter: 3, frozenShatter: true }, { frost: 3 });
  add('glacierFall', '冰原坠雪', A, 2, R, 'T3', 'R1', { dmg: 10, aoe: true, frost: 4, ceiling: true }, { dmg: 7, hits: 2 });   // CORE_REV 25：基础群伤 8 → 10（V/B 0.81 → 0.94），升级改多段 1→2
  add('whiteSilence', '雪国无声', P, 2, R, 'T3', 'R1', { power: { frostLimit: 3, freezeLine: 2 }, ceiling: true }, { cost: 1 });   // CORE_REV 25：独立用途 = 你造成的冻结线 −2（原满溢 2 与凛冬将至重叠，两张 + 加护满溢每层 6 伤）

  add('swordRest', '纳剑', S, 1, U, 'T0', 'R2', { block: 8, draw: 1 }, { block: 10, retain: true });   // CORE_REV 25：锻星质变 = 保留（原只 +3 格挡）
  add('fullArc', '斩月', A, 2, C, 'T0', 'R2', { dmg: 15 }, { dmg: 19, retain: true });
  add('stillBreath', '屏息', S, 1, C, 'T0', 'R2', { block: 5, edge: 2 }, { edge: 3, retain: true });   // 11.27 #4：下放 T0，确保第 1–3 场就能拿到凝锋起步件
  add('sunderPeak', '断岳', A, 2, C, 'T1a', 'R2', { dmg: 10, heavy: 4 }, { dmg: 13, halfEdge: true });
  add('crescent', '残月架势', T, 1, C, 'T1a', 'R2', { trap: { when: 'attacked', dmg: 7, edge: 1, dawn: { edge: 2, block: 4 } } },
    { trap: { when: 'attacked', dmg: 9, edge: 1, both: true, dawn: { edge: 2, block: 4 } } });
  add('whetEdge', '磨锋', A, 1, C, 'T1a', 'R2', { dmg: 8, grow: { n: 3, cap: 12 } }, { dmg: 5, hits: 2 });
  add('drawBlade', '拔刀', S, 0, U, 'T1a', 'R2', { findHeavy: 1, retain: true }, { edge: 1 });
  add('chargeSlash', '蓄力斩·霜月', T, 2, U, 'T1b', 'R2', { signature: true, trap: { when: 'dawn', dawn: { iceSlash: 16, heavy: 3 } } },
    { trap: { when: 'dawn', dawn: { iceSlash: 20, heavy: 3, edgeCap: 2 } } });
  add('stillWater', '止水', P, 1, U, 'T1b', 'R2', { power: { quietEdge: 2 } }, { cost: 0 });
  add('winterSever', '凛冬一断', A, 3, R, 'T2', 'R2', { dmg: 14, heavy: 4, killEnergy: 2 }, { dmg: 18, edgeCap: 2 });
  add('snowHorizon', '雪际一线', A, 2, R, 'T3', 'R2', { dmg: 14, heavy: 4 }, { dmg: 18, retain: true });   // CORE_REV 25：重斩每层 5 → 4，6 层峰值 43/48 → 38/42（稀有峰值 38.5/42.4）
  add('moonReservoir', '映月', S, 1, R, 'T3', 'R2', { edge: 2, nextHeavyFree: 1 }, { edge: 3, retain: true });   // 11.27 #6 方案 B 重做：凝锋 2 + 本回合下一张重斩不消耗凝锋，与屏息彻底拉开定位

  add('frostPlate', '凝甲', S, 1, C, 'T0', 'R3', { block: 4, armor: 4 }, { armorAlly: 2 });
  add('guardPartner', '霜护同袍', S, 1, C, 'T0', 'R3', { block: 3, armor: 3, armorAlly: 3 }, { block: 5, armor: 4, retain: true });   // CORE_REV 29：搭档每回合从你获得霜铠上限为 3，升级不再写超限的 armorAlly: 4，改为格挡 +2 与自身霜铠 +1、保留
  add('iceParry', '折霜', A, 1, C, 'T0', 'R3', { dmg: 7, armor: 2 }, { dmg: 8, armorAlly: 2 });   // CORE_REV 25：锻星质变 = 惠及搭档（搭档霜铠 2）
  add('rimeShell', '冰壳反照', P, 1, U, 'T1a', 'R3', { power: { reflectFrost: 3 }, signature: true }, { cost: 0 });
  add('iceVest', '冰衣', S, 1, U, 'T1a', 'R3', { armor: 4, keepArmor: true, block: 4 }, { armor: 5, draw: 1 });   // CORE_REV 25：基础加 4 格挡（V/B 0.61 → 0.99）
  add('frostSpike', '霜刺', A, 1, C, 'T1a', 'R3', { dmg: 6, armorPlus: { per: 2, cap: 6 } }, { dmg: 7, frostIfArmor: 2 });
  add('shedShard', '卸片', A, 2, C, 'T1a', 'R3', { dmg: 10, armorSpend: { max: 2, per: 4 } }, { dmg: 12, halfArmorSpend: true, frost: 2 });
  add('frostCounter', '霜反', T, 1, U, 'T1a', 'R3', { trap: { when: 'attacked', dmg: 5, armorStep: { step: 2, per: 3, cap: 6 }, dawn: { block: 4 } } },
    { trap: { when: 'attacked', dmg: 7, armorStep: { step: 2, per: 3, cap: 6 }, both: true, dawn: { block: 4 } } });
  add('iceRampart', '冰垣', P, 1, U, 'T1b', 'R3', { armor: 3, power: { armorLimit: 3, armorDraw: 1 } }, { cost: 0 });
  add('armorBloom', '碎铠·冰華', A, 2, R, 'T2', 'R3', { dmg: 6, aoe: true, armorBurst: 4 }, { retain: true });
  add('mirrorWall', '霜镜之壁', P, 2, R, 'T3', 'R3', { armor: 5, power: { armorLimit: 3, reflectFrost: 3 } }, { cost: 1 });   // CORE_REV 25：霜铠 3 → 5、反冻 2 → 3（V/B 0.71 → 0.99）
  add('whiteFortress', '白雪孤城', S, 2, U, 'T3', 'R3', { blockBoth: 8, armor: 3, armorAlly: 3 }, { blockBoth: 11, retain: true });

  add('frostMark', '霜纹标记', A, 1, C, 'T0', null, { dmg: 6, mark: 2, frost: 1 }, { dmg: 8, frost: 2 });
  add('iceSpur', '冰棱刺', A, 1, C, 'T0', null, { dmg: 5, hits: 2, mark: 1 }, { markHit: 1, mark: 1 });
  add('coldLight', '寒光', A, 1, C, 'T0', null, { dmg: 7, plusIfPartnerMark: 3 }, { dmg: 9, plusIfPartnerMark: 4, retain: true });   // CORE_REV 25：锻星质变 = 保留（握着等负面）
  add('breakIce', '破冰斩', A, 2, U, 'T1a', null, { dmg: 9, det: 5 }, { dmg: 13, retain: true });
  // CORE_REV 26：消耗。原来 0 费 + 抽 1 + 不消耗，牌堆只剩两张时互相抽到，1 生命时解封不扣血 → 同回合打 100 次、三项上限 +100。
  // 一环只能松一次：每张每场生效一次，上限累计 = 张数（设计页「本场上限各 +1」「以伤换伤」口径不变，1 生命保底照旧）。
  add('unsealOne', '一环解封', S, 0, C, 'T1b', null, { unseal: 3, allCaps: 1, draw: 1, exhaust: true }, { allCaps: 2 });
  add('coldOpening', '趁寒', A, 1, U, 'T2', null, { dmg: 9, linkFrost: 2, draw: 1 }, { dmg: 12, linkFrost: 3 });
  add('silentNight', '长夜', S, 1, U, 'T2', null, { blockBoth: 5, draw: 1 }, { blockBoth: 6, retain: true });   // CORE_REV 25：V/B 1.34 → 1.04，升级改保留
  add('threeRings', '三环尽解', P, 1, R, 'T3', null, { power: { allLimits: 3, noIceDecay: 1, iceBacklash: 2 }, ceiling: true },
    { power: { allLimits: 3, noIceDecay: 1, iceBacklash: 1 } });
  add('starfallIce', '星落霜庭', A, 2, R, 'T3', null, { dmg: 9, aoe: true, mark: 2, ceiling: true }, { dmg: 11, frost: 2 });   // CORE_REV 25：锻星质变 = 冰系交互（全体冻伤 2，敌人同时带星痕与冻伤）
  return cards;
}
