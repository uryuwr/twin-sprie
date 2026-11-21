/* 第三幕 · 渊冰星：普通 7 + 精英 3 + 部件 1 与遭遇（第三幕_v1 §3；数值框架 §8；玩法系统 2026-11-21）。
 * 由 enemies.js 在 ENEMIES / ENCOUNTERS 末尾展开（首领 B3 / B3b / B3c 在 enemies.js，归第三幕首领岗）。字段与钩子说明见 enemies.js 文件头。
 * 生命写基础值 = 设计包最终生命 × 锚点比例（work/act_curve_v1/curve.mjs：简单 / 困难约 0.95、精英约 0.953）÷ hpMult 1.4；部件不乘。
 * 上限按 RULES.actCaps[3]（普通 17 / 精英 24，蓄力精英 28）；进表前 `node tools/sim/run.mjs --check`（work/act3_tune/check.mjs 逐遭遇看最坏回合）。
 * 本幕新机制（engine 通用字段，没用到的遭遇不发事件、不耗随机数）：
 *   statusTo         招式给实际打到的人塞状态牌（冻伤 / 炫目 / 回声；每人每个敌方回合 ≤ 1 张，超出 3 伤，engine.addStatusCard）
 *   hitsFn / blockFn 动态段数 / 格挡（鱼群：段数 = 剩余条数；渊幕光雨 1 + 光点数）
 *   plusIfNoTrap     目标身前没有伏星 +N（渊鳗·缠绕）；huntPlus（敌人定义）= 围猎：其他敌人对本猎手锁定者的单体攻击每段 +N
 *   onHit 第 6 参    这张牌的第几段（冰棱蛛蟹·棱刺） */

const E = (o) => ({ part: false, elite: false, boss: false, growth: false, passives: [], loop: [], moves: {}, ...o });

/** 鱼群：剩余条数 = ⌈5 × 生命 / 最大生命⌉（每少 1/5 少一条，至少 1）。 */
export const FISH_N = 5;
export const fishLeft = (e) => Math.max(1, Math.min(FISH_N, Math.ceil(FISH_N * Math.max(e.hp, 0) / e.maxHp - 1e-9)));
const motesOf = (S, body) => S.enemies.filter((x) => x.alive && x.key === 'veilMote' && x.owner === body.id);
/** 第三幕的数字（关键词说明、单测都从这里取）。 */
export const ACT3_MOBS = Object.freeze({
  huntPlus: 2,        // 围猎
  coilPlus: 3,        // 缠绕（初稿 +4）
  spikeCap: 3,        // 棱刺：每张牌至多 3 点
  frozenBlock: 24,    // 冰封：殖民机兵开场格挡
  mimicPct: 0.6, mimicMin: 10, mimicMax: 20,   // 镜像协议（初稿 50% / 至少 6 / 至多 18：模拟里锚-7 最软；上限 20 ≤ 精英 24）
  biteUp: 2,          // 沉光：下一次吞咬 +2（初稿 +3：HB4 在不配合组里是普通战的头号死因）
  moteMax: 4, moteRegen: 3,                   // 群光：光点至多 4 个，每 3 个敌方回合重生 1 个
});
const M = ACT3_MOBS;
/** 棱刺（被动 iceSpikes）：同一张牌的第 2 段起，每段打到它，出手者受 1 点伤害（可格挡、不致死；每张牌至多 spikeCap 点）。第 1 段时清零计数。
 *  导出给别的敌人复用（敌人变体岗的晶刺甲兽亚种）：onHit: spikeOnHit，被动键写 'iceSpikes'。 */
export function spikeOnHit(e, d, u, H, src, hit) {
  if (src !== 'p1' && src !== 'p2') return;
  if (hit <= 1) { e.spikeN = 0; return; }
  if ((e.spikeN || 0) >= M.spikeCap) return;
  e.spikeN = (e.spikeN || 0) + 1;
  H.hurtPlayer(H.S.players[src], 1, { blockable: true, src: e.id, cause: 'iceSpikes' });
}

export const ENEMIES_3 = {
  // —— 普通 ——
  iceWisp: E({
    key: 'iceWisp', name: '冰魄', hp: [50, 54],   /* v1.6 配合差收敛：56–60 × 0.9 */
    // 设计包初稿 寒触 8 / 冰雾 / 凝霜 三拍：EB2 两只冰魄 + 渊鳗时横扫占比 11 / 25、同回合两次寒触落同一人时 8 + 8 + 3（超额塞牌）= 19。
    // 改四拍 寒触 7 / 凝霜 / 寒触 / 冰雾（横扫 1 / 3），EB2 两只同相位、冰雾对齐渊鳗下潜（work/act3_tune/check.mjs：最坏 17）
    loop: ['touch', 'rime', 'touch', 'mist'],
    moves: {
      touch: { label: '寒触', dmg: 6, target: 'one', statusTo: 'frostbite' },
      mist:  { label: '冰雾', dmg: 5, target: 'all' },
      rime:  { label: '凝霜', block: 10 },
    },
  }),
  glintFish: E({
    key: 'glintFish', name: '荧鳞鱼群', hp: [92, 92], passives: ['fishSwarm'],   /* v1.6 配合差收敛：102–102 × 0.9 */
    loop: ['peck', 'school', 'peck2', 'swirl'],
    moves: {
      peck:   { label: '群啄', dmg: 2, target: 'one', hitsFn: (e) => fishLeft(e) },
      school: { label: '聚团', blockFn: (e) => 3 * fishLeft(e) },
      peck2:  { label: '群啄', dmg: 2, target: 'one', hitsFn: (e) => fishLeft(e) },
      swirl:  { label: '回旋', dmg: 1, target: 'all', hitsFn: (e) => fishLeft(e) },
    },
  }),
  frostHarpooner: E({
    key: 'frostHarpooner', name: '霜裔猎手', hp: [68, 74],   // 模拟链校准 −5%（第三幕_落地 §5）   /* v1.6 配合差收敛：76–82 × 0.9 */
    huntPlus: M.huntPlus, passives: ['hunt3'],
    // 标记猎物：开场锁定一名玩家（按生成位置轮换：两只猎手各盯一人），整场不换；被锁定者倒下时改打存活者
    init(e, H) { const ps = H.players(); e.lock = ps[e.slot % ps.length].id; },
    loop: ['mark', 'harpoon', 'spear', 'mark'],   // 四拍（初稿三拍 标记 / 鱼叉 / 冰矛：HB3 两只猎手 + 渊鳗时鱼叉 12 + 绞杀 16 必然同拍）
    moves: {
      mark:    { label: '标记猎物', block: 6, extra: ['hunt3'] },
      harpoon: { label: '鱼叉', dmg: 10, target: 'locked' },
      spear:   { label: '冰矛', dmg: 4, hits: 2, target: 'one' },
    },
  }),
  colonyBot: E({
    key: 'colonyBot', name: '冰封殖民机兵', hp: [78, 83], passives: ['frozenShell', 'protoLock'],   /* v1.6 配合差收敛：87–92 × 0.9 */
    // 冰封：开场 24 格挡（只撑第一个玩家回合）；第一轮"解冻"不攻击，锁定一名玩家（之后校准光束直取他）
    init(e) { e.block = M.frozenBlock; e.thawed = 0; },
    pickMove(e) { return e.thawed ? null : 'thaw'; },
    loop: ['beam', 'pulse', 'reset', 'beam'],   // 四拍（本幕普通敌人统一四拍，遭遇偏移才能把重击错开；初稿三拍）
    moves: {
      thaw:  { label: '解冻', kind: 'special', extra: ['lock'], custom(e, H) { e.thawed = 1; H.setStatus(e, 'lock', H.pickFair(e), e.id); e.step--; } },   // 解冻不占循环：出手后 step 不前进，偏移照旧
      beam:  { label: '校准光束', dmg: 9, target: 'locked', fixed: true },
      pulse: { label: '过载脉冲', dmg: 5, target: 'all' },
      reset: { label: '重置', block: 12 },
    },
  }),
  abyssEel: E({
    key: 'abyssEel', name: '渊鳗', hp: [77, 81],   // −5%   /* v1.6 配合差收敛：86–90 × 0.9 */
    passives: ['coil'],
    loop: ['strangle', 'dive', 'lash', 'strangle2'],
    moves: {
      strangle:  { label: '绞杀', dmg: 9, target: 'one', plusIfNoTrap: M.coilPlus, extra: ['coil'] },
      dive:      { label: '下潜', block: 14 },
      lash:      { label: '尾鞭', dmg: 6, target: 'all' },
      strangle2: { label: '绞杀', dmg: 9, target: 'one', plusIfNoTrap: M.coilPlus, extra: ['coil'] },
    },
  }),
  lampAngler: E({
    key: 'lampAngler', name: '渊灯鮟鱇', hp: [85, 89],   // −5%   /* v1.6 配合差收敛：94–99 × 0.9 */
    init(e) { e.biteUp = 0; },
    loop: ['lure', 'bite', 'glow', 'bite'],   // 四拍：沉光之后那一口带 +2（初稿三拍）
    moves: {
      lure: { label: '诱光一击', dmg: 9, target: 'reveal', statusTo: 'dazzle' },   // 凝视：？ + 给被揭晓者塞炫目
      bite: { label: '吞咬', dmg: 10, target: 'one', dmgFn(e) { return 10 + (e.biteUp || 0); }, custom(e, H) { if (e.biteUp) H.setStatus(e, 'biteUp', 0, null); } },
      glow: { label: '沉光', block: 12, extra: ['biteUp'], custom(e, H) { H.setStatus(e, 'biteUp', M.biteUp, e.id); } },
    },
  }),
  spikeCrab: E({
    key: 'spikeCrab', name: '冰棱蛛蟹', hp: [87, 94],   // −5%   /* v1.6 配合差收敛：97–104 × 0.9 */
    passives: ['iceSpikes'],
    loop: ['pinch', 'shell', 'sweep', 'pinch2'],
    moves: {
      pinch:  { label: '钳击', dmg: 9, target: 'one' },   // 初稿 12：HB4 和鮟鱇吞咬 13 + 冰魄寒触 7 同回合时 12 + 7 = 19（work/act3_tune/search.mjs）
      shell:  { label: '冻甲', block: 14 },   // 初稿 16
      sweep:  { label: '横钳', dmg: 6, target: 'all' },   // 初稿 7
      pinch2: { label: '钳击', dmg: 9, target: 'one' },
    },
    onHit: spikeOnHit,   // 棱刺
  }),

  // —— 精英 ——
  songWhale: E({
    key: 'songWhale', name: '沉歌巨鲸', hp: [384, 398],   // 模拟链校准 +6%（精英死因偏低）   /* v1.6 配合差收敛：404–419 × 0.95 */
    elite: true, passives: ['breakIce'],
    loop: ['song', 'dive', 'fall', 'tail'],
    moves: {
      // 鲸歌：全体 + 给受伤较少（生命比例较高）的一人塞 1 张回声
      song: { label: '鲸歌', dmg: 10, target: 'all', extra: ['echoCard'], custom(e, H) {
        const al = H.players().filter((p) => !p.down).sort((a, b) => (b.hp / b.maxHp - a.hp / a.maxHp) || (a.id < b.id ? -1 : 1));
        if (al[0]) H.addStatusCard(al[0], 'echoCard', e.id);
      } },
      dive: { label: '下潜', block: 22, extra: ['breakIce'], custom(e) { e.shieldUp = true; e.shieldBroken = false; } },
      fall: { label: '✦ 鲸落', dmg: 26, target: 'one', charged: true, halveIfShieldBroken: true, custom(e) { e.shieldUp = false; } },
      tail: { label: '摆尾', dmg: 16, target: 'one' },
    },
  }),
  anchor7: E({
    key: 'anchor7', name: '前人守望者「锚-7」', hp: [398, 412],   // +6%   /* v1.6 配合差收敛：419–434 × 0.95 */
    elite: true, passives: ['mirrorProto'],
    // 镜像协议：每个玩家回合记下两人各自打它的最高单次伤害；敌方回合末取较高者 × 60%（至少 10、封顶 20）定下一轮仿击的数值与目标（直取）
    init(e) { e.rec = { p1: 0, p2: 0 }; e.mimic = M.mimicMin; e.lock = null; },
    onHit(e, d, u, H, src) { if ((src === 'p1' || src === 'p2') && d > (e.rec[src] || 0)) e.rec[src] = d; },
    endTurn(e, H) {
      const r = e.rec, al = H.players().filter((p) => !p.down);
      let best = null;
      for (const p of al) if (!best || r[p.id] > r[best.id]) best = p;
      const top = best ? r[best.id] : 0;
      const v = Math.min(M.mimicMax, Math.max(M.mimicMin, Math.floor(top * M.mimicPct)));
      if (e.mimic !== v) H.setStatus(e, 'mimic', v, e.id);
      const who = top > 0 && best ? best.id : H.pickFair(e);
      if (e.lock !== who) H.setStatus(e, 'lock', who, e.id);
      e.rec = { p1: 0, p2: 0 };
    },
    loop: ['suppress', 'mimicA', 'array', 'mimicB'],
    moves: {
      suppress: { label: '镇压射线', dmg: 16, target: 'one' },   // 初稿 11：机器人很少打出大单段，锚-7 在模拟里最软
      mimicA:   { label: '仿击', dmg: M.mimicMin, target: 'locked', fixed: true, dmgFn(e) { return e.mimic || M.mimicMin; }, extra: ['mirrorProto'] },
      array:    { label: '护盾阵列', dmg: 9, target: 'all', block: 18 },
      mimicB:   { label: '仿击', dmg: M.mimicMin, target: 'locked', fixed: true, dmgFn(e) { return e.mimic || M.mimicMin; }, extra: ['mirrorProto'] },
    },
  }),
  abyssVeil: E({
    key: 'abyssVeil', name: '渊幕', hp: [288, 302],   // +6%   /* v1.6 配合差收敛：303–318 × 0.95 */
    elite: true, passives: ['motes'],
    init(e, H) { e.regen = 0; for (let i = 0; i < M.moteMax; i++) H.spawn('veilMote', { owner: e.id }); },
    loop: ['spear', 'rain', 'snare', 'gather', 'thorn'],
    moves: {
      spear:  { label: '光矛', dmg: 13, target: 'reveal' },
      rain:   { label: '光雨', dmg: 3, target: 'all', hitsFn: (e, S) => 1 + motesOf(S, e).length, extra: ['motes'] },
      snare:  { label: '缠丝', dmg: 14, target: 'one' },
      gather: { label: '收拢', dmg: 10, target: 'one', block: 16 },
      thorn:  { label: '刺丝', dmg: 14, target: 'one' },
    },
    // 群光：光点被打掉后，每 3 个敌方回合重生 1 个（至多 4）；本体倒下时光点一起熄灭
    endTurn(e, H) {
      if (motesOf(H.S, e).length >= M.moteMax) { e.regen = 0; return; }
      e.regen = (e.regen || 0) + 1;
      if (e.regen >= M.moteRegen) { e.regen = 0; H.spawn('veilMote', { owner: e.id }); }
    },
    onDeath(e, H) { for (const x of motesOf(H.S, e)) H.kill(x); },
  }),
  veilMote: E({
    key: 'veilMote', name: '光点', hp: [30, 30], part: true,
    loop: [],
    moves: {},
  }),
};

/* 遭遇（第三幕_v1 §3.2；act 3，池 easy3 / hard3 / elite3，不进第一、二幕整幕模拟的池子；局内按幕取池在 src/run/acts.js）。 */
export const ENCOUNTERS_3 = {
  EB1: { id: 'EB1', name: '荧鳞鱼群×2',              tier: 'normal', pool: 'easy3',  act: 3, list: [['glintFish', 0], ['glintFish', 2]] },
  EB2: { id: 'EB2', name: '渊鳗+冰魄×2',             tier: 'normal', pool: 'easy3',  act: 3, list: [['abyssEel', 0], ['iceWisp', 2], ['iceWisp', 2]] },
  EB3: { id: 'EB3', name: '冰棱蛛蟹+霜裔猎手',        tier: 'normal', pool: 'easy3',  act: 3, list: [['frostHarpooner', 0], ['spikeCrab', 2]] },
  HB1: { id: 'HB1', name: '渊灯鮟鱇+荧鳞鱼群+冰魄',   tier: 'normal', pool: 'hard3',  act: 3, list: [['lampAngler', 0], ['glintFish', 1], ['iceWisp', 1]] },
  HB2: { id: 'HB2', name: '冰封殖民机兵×2+冰魄',      tier: 'normal', pool: 'hard3',  act: 3, list: [['colonyBot', 0], ['colonyBot', 2], ['iceWisp', 0]] },   // 两台差两拍：就算锁定同一人，校准光束也不会同回合
  HB3: { id: 'HB3', name: '霜裔猎手×2+渊鳗',         tier: 'normal', pool: 'hard3',  act: 3, list: [['frostHarpooner', 0], ['frostHarpooner', 1], ['abyssEel', 0]] },
  HB4: { id: 'HB4', name: '冰棱蛛蟹+渊灯鮟鱇+冰魄',   tier: 'normal', pool: 'hard3',  act: 3, list: [['spikeCrab', 0], ['lampAngler', 2], ['iceWisp', 3]] },
  HB5: { id: 'HB5', name: '霜裔猎手+冰封殖民机兵+荧鳞鱼群', tier: 'normal', pool: 'hard3', act: 3, list: [['frostHarpooner', 0], ['colonyBot', 0], ['glintFish', 0]] },
  LB1: { id: 'LB1', name: '沉歌巨鲸',                tier: 'elite',  pool: 'elite3', act: 3, list: [['songWhale', 0]] },
  LB2: { id: 'LB2', name: '前人守望者「锚-7」',       tier: 'elite',  pool: 'elite3', act: 3, list: [['anchor7', 0]] },
  LB3: { id: 'LB3', name: '渊幕',                    tier: 'elite',  pool: 'elite3', act: 3, list: [['abyssVeil', 0]] },
};
