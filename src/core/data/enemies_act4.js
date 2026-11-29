/* 终幕 · 织星者核心：守关首领三选一（织机守卫·回响 / 星潮·无昼 / 梭长·考线者）+ 最终首领「经纬」（经 → 纬·维迦 → 织·经纬之心）。
 * 设计：doc/twin-spire/design/终幕_v1.md §3；数值框架 §8（上限 首领 28 / 蓄力 36 = RULES.actCaps[4] / actChargedCaps[4]）。终幕首领规则程序岗 2026-11-21。
 * 由 enemies.js 在 ENEMIES / ENCOUNTERS 末尾展开（同 enemies_act3.js）。字段与钩子说明见 enemies.js 文件头；本幕新加的通用字段 / 钩子（engine 只在配置了才走，
 * 没配置的敌人事件流与随机流逐位不变）：
 *   onTurnStart(e, H)     己方回合开始（抽完牌后）：梭长亮考题
 *   afterCmd(e, H)        每条指令结算完（settle，补发意图之前）：梭长判考题是否合格（合格当场改写意图，R1 只会变好）
 *   onMark(e, 颜色, 层数, cause, H)   敌人身上星痕增加时（刻印 / 回响 / 伏星…）：经的"本回合两色刻印"
 *   decayHold(e)          返回 true 时这个敌人身上的星痕这一回合不减半（星潮·退潮）
 *   detPct(e)             对它的引爆每层加成的百分比（星潮·涨潮 150；进预览分解）
 *   trackHelp: true       在场时 engine 记录"搭档帮助"（player.tc.helped / gave / selfg，位见 HELP）：维迦的独行者、梭长的考题读它
 *   passivesOf(e)         按本场实例给被动小标（织机守卫按回响的首领加对应被动）
 *   招式 lonerPlus N      单体攻击对"本回合没得到搭档任何帮助"的目标 +N（两人都在、队伍里没有 noLoner 遗物时；意图逐人显示、附带 'loner'）
 *   招式 halveIfAtLeast {key, n}   e[key] ≥ n 时减半（星潮·吞没：涨潮回合引爆层数合计）
 * 开战配置 echo（run_api.battleConfig 的 o.echo → createBattle 的 cfg.echo → S.echo，只在有值时才写）：织机守卫回响的是本局第一幕打败的首领 'B1' | 'B1b' | 'B1c'（缺省 'B1'）。
 * 生命写基础值（× RULES.hpMult 1.4）；守关三位同档：阶段一 252 / 阶段二 218，力量封顶 2，合体技 = 阶段二最大生命 22%（盘上写 pct），两人各付 1 能量。 */
import { ENEMIES, plantPod } from './enemies.js';   // 循环引用：只在钩子里用（运行时早已初始化）

const E = (o) => ({ part: false, elite: false, boss: false, growth: false, passives: [], loop: [], moves: {}, ...o });

/** 搭档帮助的种类（engine.noteHelp 记位；player.tc.helped = 我收到的、gave = 我给搭档的、selfg = 我给自己的）。 */
export const HELP = Object.freeze({ block: 1, trap: 2, feed: 4, det: 8, taunt: 16 });

/** 终幕的数字（钩子、关键词说明、单测都从这里取）。 */
export const ACT4 = Object.freeze({
  floodPct: 150,      // 星潮·涨潮：对它的引爆每层加成 ×1.5（向下取整）
  swallowAt: 6,       // 星潮·✦ 潮汐吞没：这一涨潮回合里它身上被引爆的层数合计 ≥ 6 → 减半
  nodBlock: 6,        // 梭长·颔首：考题合格时这一轮改成不攻击、获得 6 格挡（初稿 8；模拟链定稿 v1）
  examMarks: 2,       // 考题③：它身上两色星痕各 ≥ 2 层
  examCards: 2,       // 考题④：两人打出的牌数相同（各 ≥ 2）
  examSpent: 8,       // 考题⑥：两人打出的牌费用合计 ≥ 8
  examSpentSolo: 3,   // 考题⑥ 有人倒下时：存活者自己实付 ≥ 3（R8②：倒地不雪崩；设计没写，暂定）
  dualMin: 2,         // 经·双色刻印：断经出手前那个己方回合，它身上本回合新刻下的两种颜色各 ≥ 2 层 → 断经减半
  lonerPlus: 5,       // 维迦·独行者：单体攻击对没得到搭档帮助的人 +5
  segMinus: 4,        // 经纬之心·经纬收束：每点亮 1 段归途星图 −4
});

/** 梭长的六道考题（每个己方回合按顺序轮换）。pair(S, p)：两人都在时每人都要满足；solo(S, p)：有人倒下时存活者自己满足即可（R8②）；
 *  whole(S, e, 存活者)：整体判定。tc 是本回合计数（engine：dets 引爆过几张牌、gave / selfg 帮助位）。 */
const tcOf = (p) => (p && p.tc) || {};
export const EXAMS = Object.freeze([
  { n: 1, text: '两人都引爆过对方的星痕', pair: (S, p) => (tcOf(p).gave & HELP.det) > 0, solo: (S, p) => (tcOf(p).dets || 0) > 0 },
  { n: 2, text: '两人都给对方盖过伏星或给过格挡', pair: (S, p) => (tcOf(p).gave & (HELP.block | HELP.trap)) > 0,
    solo: (S, p) => ((tcOf(p).gave | tcOf(p).selfg) & (HELP.block | HELP.trap)) > 0 },
  { n: 3, text: `它身上两种颜色的星痕各 ≥ ${ACT4.examMarks} 层`, whole: (S, e, al) => al.every((p) => (e.marks[p.id] || 0) >= ACT4.examMarks) },
  { n: 4, text: `两人打出的牌数相同（各 ≥ ${ACT4.examCards}）`,
    whole: (S, e, al) => al.every((p) => p.played >= ACT4.examCards) && al.every((p) => p.played === al[0].played) },
  { n: 5, text: '两人都打出过攻击牌', pair: (S, p) => p.attacks > 0, solo: (S, p) => p.attacks > 0 },
  { n: 6, text: `两人打出的牌费用合计 ≥ ${ACT4.examSpent}`,
    whole: (S, e, al) => (al.length === 2 ? al[0].spent + al[1].spent >= ACT4.examSpent : (al[0].spent || 0) >= ACT4.examSpentSolo) },
]);
/** 第 n 题现在合不合格（有人倒下时按存活者口径）。 */
export function examPass(S, e, n) {
  const x = EXAMS[n - 1];
  const al = ['p1', 'p2'].map((k) => S.players[k]).filter((p) => !p.down);
  if (!x || !al.length) return false;
  if (x.whole) return x.whole(S, e, al);
  const f = al.length === 2 ? x.pair : x.solo;
  return al.every((p) => f(S, p));
}

/** 织机守卫的回响：本局第一幕的首领 → 阶段一回响招 / ✦ 断经换成那位的版本（招式 id 映射）与被动。 */
export const ECHOES = Object.freeze(['B1', 'B1b', 'B1c']);
const ECHO_MOVES = Object.freeze({
  B1: null,   // 基础循环就是伊瑟回响
  B1b: Object.freeze({ warpSweep: 'warpSweepWing', echoIse: 'echoWing', snapIse: 'snapWing' }),
  B1c: Object.freeze({ echoIse: 'echoSpore', snapIse: 'snapSpore' }),
});
const ECHO_PASSIVES = Object.freeze({ B1: ['echoShield'], B1b: ['echoWind', 'echoFeather'], B1c: ['echoSpore'] });
const podsOf = (S, e) => S.enemies.filter((x) => x.alive && x.key === 'sporePod' && x.owner === e.id);
function killPods(e, H) { for (const x of podsOf(H.S, e)) H.kill(x); }

/** 标准 7 星位（外圈 o1–o6 = 1 / 2 / 1 / 2 / 1 / 2 费，中心 = 引爆；坐标同伊瑟双月盘）。 */
const SLOTS = Object.freeze([
  { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
  { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
  { id: 'o3', label: '1', match: { cost: 1 }, x: 0.5, y: -0.72 },
  { id: 'o4', label: '2', match: { cost: 2 }, x: 1, y: 0 },
  { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
  { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
  { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
]);
const slots = () => SLOTS.map((s) => ({ ...s, match: { ...s.match } }));

export const ENEMIES_4 = {
  // ======================= 守关首领（第 3 层三选一，首领档：阶段二星位盘 + 合体技）=======================
  // —— 织机守卫·回响（G4a）：阶段一按本局第一幕的首领回响（伊瑟：星盾 / 苍翼：乘风 + 落羽 / 孢冠：孢囊），阶段二「回响盘」——
  loomGuard: E({
    key: 'loomGuard', name: '织机守卫·回响', hp: [415, 415], boss: true, strCap: 2, growth: true, passives: ['loomEcho'],
    passivesOf(e) { return ['loomEcho', ...(ECHO_PASSIVES[e.echo] || ECHO_PASSIVES.B1)]; },
    phase2: { hp: 365, loop: ['weaveTide', 'twinShuttle', 'reelWarp', 'weaveFate'] },   // 初稿 252 / 218（守关三位同档按条件通过率对齐，见 dev/终幕_落地_v1.md §6）
    init(e, H) { e.echo = ECHOES.includes(H.S.echo) ? H.S.echo : 'B1'; e.high = 0; e.grounded = 0; },
    // 阶段一按回响换招（循环位置不变：经线扫 → 梭击 → 回响招 → ✦ 断经）；阶段二走 phase2.loop
    pickMove(e) {
      if (e.phase !== 1) return null;
      const map = ECHO_MOVES[e.echo];
      const base = ENEMIES.loomGuard.loop[e.step % ENEMIES.loomGuard.loop.length];
      return (map && map[base]) || null;
    },
    onPhase(e, H) { if (e.high) H.setStatus(e, 'high', 0, null); killPods(e, H); },   // 回响散去：落回低空、孢囊枯萎
    onDeath(e, H) { killPods(e, H); },
    loop: ['warpSweep', 'shuttle', 'echoIse', 'snapIse'],
    moves: {
      // 阶段一「回响」（伊瑟回响是基础循环；苍翼 / 孢冠回响由 pickMove 换成下面的变体）
      warpSweep:     { label: '经线扫', dmg: 13, target: 'all' },   // 初稿 10
      shuttle:       { label: '梭击', dmg: 22, target: 'one' },   // 初稿 17
      echoIse:       { label: '回响·星盾', dmg: 13, target: 'one', block: 22, extra: ['echoShield'], custom(e) { e.shieldUp = true; e.shieldBroken = false; } },
      snapIse:       { label: '断经', dmg: 58, target: 'one', charged: true, halveIfShieldBroken: true, extra: ['echoShield'], custom(e) { e.shieldUp = false; } },   // 11.29 #9 ✦ 星盾被打穿减半
      warpSweepWing: { label: '经线扫', dmg: 13, target: 'all', setHigh: 1, extra: ['echoWind'] },     // 之后升空（乘风：单体攻击牌每段减半）
      echoWing:      { label: '回响·卷风', dmg: 13, target: 'one', block: 15, setHigh: 0, extra: ['echoWind'] },   // 之后落地
      snapWing:      { label: '断经', dmg: 58, target: 'one', charged: true, halveIfTrapped: true, extra: ['echoFeather'] },   // 11.29 #9 ✦ 落羽减半
      echoSpore:     { label: '回响·孢丝', kind: 'buff', block: 13, extra: ['echoSpore'], custom(e, H) { plantPod(e, H); } },   // 给生命比例高者种孢囊（同孢冠的生长）
      snapSpore:     { label: '断经', dmg: 42, per: 8, cap: 58, target: 'one', charged: true, extra: ['echoSpore'],
        dmgFn(e, S) { const m = ENEMIES.loomGuard.moves.snapSpore; return Math.min(m.cap, m.dmg + m.per * podsOf(S, e).length); } },   // 11.29 #9 ✦ 42 + 8/孢囊（满 58）
      awaken:        { label: '回响散去·织网', kind: 'special' },
      // 阶段二「织网」
      weaveTide:   { label: '织潮', dmg: 20, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      twinShuttle: { label: '双梭', dmg: 12, hits: 2, target: 'one' },
      reelWarp:    { label: '收经', dmg: 15, target: 'one', block: 18, str: 1 },
      weaveFate:   { label: '织命', dmg: 50, target: 'one', charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 回响盘：三幕首领连星图形的回响（都不过引爆位以外至少一条 ★），效果都是压制（下一次织潮减半）
    constellation: {
      id: 'echoBoard', name: '回响盘', phase: 2, slots: slots(),
      shapes: [
        { id: 'echoCuilan', name: '翠澜回响', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次织潮减半' },
        { id: 'echoMujie', name: '暮阶回响', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '下一次织潮减半' },
        { id: 'echoYuanbing', name: '渊冰回响', slots: ['o2', 'c', 'o5'], fx: { suppress: 1 }, text: '下一次织潮减半' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'echoFinale', name: '回响终章', cost: 1, pct: 0.22, text: '三段回响一齐落回织机：造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // —— 星潮·无昼（G4b）：潮汐（tide = 接下来这个己方回合是哪一潮；第 1 个己方回合退潮，每个敌方回合结束翻转）——
  //    退潮回合：它身上的星痕在敌人出手前不减半；涨潮回合：对它的引爆每层加成 ×1.5；✦ 潮汐吞没（涨潮回合之后出手）：那个涨潮回合里它身上被引爆的层数合计 ≥ 6 → 减半。
  starTide: E({
    key: 'starTide', name: '星潮·无昼', hp: [395, 395], boss: true, strCap: 2, growth: true, passives: ['tides'],
    phase2: { hp: 350, loop: ['greatTide', 'whirlpool', 'ebbGuard', 'tsunami'] },   // 初稿 252 / 218；退潮 / 涨潮对不配合更难，生命比另两位低
    init(e) { e.tide = 'ebb'; e.tideDet = 0; },
    decayHold(e) { return e.tide === 'ebb'; },
    detPct(e) { return e.tide === 'flood' ? ACT4.floodPct : 100; }, detPctLabel: '涨潮',
    // 涨潮回合里对它的引爆：只在这一轮是 ✦ 吞没时累计（状态 tideDet 常驻显示进度）
    onDet(e, pid, n, H) {
      if (H.S.phase !== 'player' || e.tide !== 'flood' || !(n > 0)) return;
      const m = e.intentId ? ENEMIES.starTide.moves[e.intentId] : null;
      if (m && m.halveIfAtLeast) H.setStatus(e, 'tideDet', (e.tideDet || 0) + n, pid);
    },
    endTurn(e, H) {
      H.setStatus(e, 'tide', e.tide === 'ebb' ? 'flood' : 'ebb', e.id);
      if (e.tideDet) H.setStatus(e, 'tideDet', 0, null);
    },
    loop: ['tideBlade', 'waveSlam', 'undertow', 'swallow'],
    moves: {
      // 阶段一「涨落」（敌方回合 1–4 与潮汐对齐：退潮之后潮刃、涨潮之后浪拍、退潮之后暗流、涨潮之后 ✦ 吞没）
      tideBlade: { label: '潮刃', dmg: 18, target: 'one', block: 15 },
      waveSlam:  { label: '浪拍', dmg: 13, target: 'all' },
      undertow:  { label: '暗流', dmg: 11, hits: 2, target: 'one' },
      swallow:   { label: '潮汐吞没', dmg: 58, target: 'one', charged: true, halveIfAtLeast: { key: 'tideDet', n: ACT4.swallowAt }, extra: ['tideSwallow'] },   // 11.29 #9 ✦ 涨潮引爆 ≥6 减半
      awaken:    { label: '大潮将至', kind: 'special' },
      // 阶段二「大潮」（潮汐继续）
      greatTide: { label: '大潮', dmg: 20, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      whirlpool: { label: '漩涡', dmg: 12, hits: 2, target: 'one' },
      ebbGuard:  { label: '潮退', dmg: 15, target: 'one', block: 18, str: 1 },
      tsunami:   { label: '海啸', dmg: 50, target: 'one', charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 潮位盘：退潮回合只有外圈能点亮，涨潮回合中心（引爆位）才开放（gate）。★浪弧 o1+o2+o3、满潮 o1+o2+中心、月潮 o4+o5+中心：下一次大潮减半
    constellation: {
      id: 'tideMark', name: '潮位盘', phase: 2, slots: slots(),
      gate: { key: 'tide', open: { c: 'flood' } },
      shapes: [
        { id: 'waveArc', name: '浪弧', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次大潮减半' },
        { id: 'highTide', name: '满潮', slots: ['o1', 'o2', 'c'], fx: { suppress: 1 }, text: '下一次大潮减半（中心只在涨潮开放）' },
        { id: 'moonTide', name: '月潮', slots: ['o4', 'o5', 'c'], fx: { suppress: 1 }, text: '下一次大潮减半（中心只在涨潮开放）' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'stillTide', name: '定潮', cost: 1, pct: 0.22, text: '两股星光压住潮头：造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // —— 梭长·考线者（G4c）：每个己方回合开始亮一道考题（6 题轮换），本回合内一旦满足即合格并锁定 ——
  //    阶段一：合格 → 这一轮出招换成「颔首」（不攻击，8 格挡；✦ 断线也取消）；阶段二：合格 → 这一轮出招减半；阶段二「经纬盘」每回合只许一个指定图形成立。
  shuttleLord: E({
    key: 'shuttleLord', name: '梭长·考线者', hp: [460, 460], boss: true, strCap: 2, growth: true, trackHelp: true, passives: ['examRule'],
    phase2: { hp: 400, loop: ['weaveNet', 'twinShuttle', 'setWeave', 'finalExam'] },   // 初稿 252 / 218；考题合格就不出手，生命比另两位高
    init(e) { e.exam = 0; e.examOk = 0; },
    onTurnStart(e, H) {
      H.setStatus(e, 'exam', (e.exam % EXAMS.length) + 1, e.id);
      if (e.examOk) H.setStatus(e, 'examOk', 0, null);
    },
    afterCmd(e, H) {
      if (e.examOk || !e.exam || !examPass(H.S, e, e.exam)) return;
      H.setStatus(e, 'examOk', 1, null);
      // 阶段一：这一轮的出招换成颔首（意图当场改写；转阶段的喘息不动）
      if (e.phase === 1 && e.intentId && e.intentId !== 'awaken' && !e.acted) { e.intentId = 'nod'; e.tgt = null; e.chargeDmg = 0; }
    },
    loop: ['warpLine', 'weftLine', 'shuttlePierce', 'breakLine'],
    moves: {
      // 阶段一「考线」
      warpLine:      { label: '经线', dmg: 26, target: 'one', extra: ['examNod'] },
      weftLine:      { label: '纬线', dmg: 15, target: 'all', extra: ['examNod'] },
      shuttlePierce: { label: '梭穿', dmg: 13, hits: 2, target: 'one', extra: ['examNod'] },
      breakLine:     { label: '断线', dmg: 58, target: 'one', charged: true, extra: ['examNod'] },   // 11.29 #9 ✦ 考题合格改颔首（0 伤）
      nod:           { label: '颔首', kind: 'defend', block: ACT4.nodBlock, extra: ['examNod'] },
      awaken:        { label: '终考开始', kind: 'special' },
      // 阶段二「终考」：合格只让这一轮出招减半
      weaveNet:    { label: '织网', dmg: 23, target: 'all', halveIfSuppressed: true, halveIfFlag: 'examOk', extra: ['constHalf', 'examHalf'] },
      twinShuttle: { label: '双梭', dmg: 12, hits: 2, target: 'one', halveIfFlag: 'examOk', extra: ['examHalf'] },
      setWeave:    { label: '定织', dmg: 15, target: 'one', block: 18, str: 1, halveIfFlag: 'examOk', extra: ['examHalf'] },
      finalExam:   { label: '终考', dmg: 50, target: 'one', charged: true, halveIfFlag: 'examOk', extra: ['examHalf'] },   // 11.29 #9 阶段二检定高伤（合格减半，可打断）
    },
    // 经纬盘：每个己方回合梭长指定一个图形（cycle：★经 → ★纬 → 结 轮换），这一回合只有它能成立；下一次织网减半
    constellation: {
      id: 'weaveBoard', name: '经纬盘', phase: 2, slots: slots(),
      cycle: ['warp', 'weft', 'knot'],
      shapes: [
        { id: 'warp', name: '经', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次织网减半' },
        { id: 'weft', name: '纬', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '下一次织网减半' },
        { id: 'knot', name: '结', slots: ['o2', 'c', 'o5'], fx: { suppress: 1 }, text: '下一次织网减半' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'twoStrands', name: '两股线', cost: 1, pct: 0.22, text: '两股线从两头穿过梭眼：造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // ======================= 最终首领「经纬」（固定，三段：经 → 纬·维迦 → 织·经纬之心；每段倒下生成下一段，喘息 + 溢出结转）=======================
  // —— 阶段一 经（warpLoom）：✦ 断经出手前那个己方回合，它身上本回合新刻下的两种颜色各 ≥ 2 层（一人倒下只看存活者那一色）→ 断经减半 ——
  warpLoom: E({
    key: 'warpLoom', name: '经', hp: [222, 222], boss: true, passives: ['dualMark'],
    init(e) { e.tmk = { p1: 0, p2: 0 }; e.turnMarks = 0; e.dualHalf = 0; },
    onMark(e, color, n, cause, H) {
      const S = H.S;
      if (S.phase !== 'player' || !(n > 0) || !e.tmk) return;
      const m = e.intentId ? ENEMIES.warpLoom.moves[e.intentId] : null;
      if (!m || m.halveIfFlag !== 'dualHalf') return;   // 只在这一轮是 ✦ 断经时数
      e.tmk[color] = (e.tmk[color] || 0) + n;
      const al = ['p1', 'p2'].filter((k) => !S.players[k].down);
      const done = al.filter((k) => e.tmk[k] >= ACT4.dualMin).length;
      if (done !== e.turnMarks) H.setStatus(e, 'turnMarks', done, null);
      if (al.length && done === al.length && !e.dualHalf) H.setStatus(e, 'dualHalf', 1, color);
    },
    endTurn(e, H) {
      e.tmk = { p1: 0, p2: 0 };
      if (e.turnMarks) H.setStatus(e, 'turnMarks', 0, null);
      if (e.dualHalf) H.setStatus(e, 'dualHalf', 0, null);
    },
    onDeath(e, H, over) { H.spawn('vegaWeft', { carry: over || 0, awaken: true }); },   // 经线收拢 → 纬·维迦（喘息、溢出结转）
    loop: ['warpSweep', 'shuttleRun', 'fixWarp', 'snapWarp'],
    moves: {
      warpSweep:  { label: '经线扫', dmg: 12, target: 'all' },
      shuttleRun: { label: '穿梭', dmg: 9, hits: 2, target: 'one' },
      fixWarp:    { label: '定经', dmg: 12, target: 'one', block: 18 },
      snapWarp:   { label: '断经', dmg: 58, target: 'one', charged: true, halveIfFlag: 'dualHalf', extra: ['dualMark'], dmgFn(e, S) { return 58 + ((S.rules.asc && S.rules.asc.act4Snap) || 0); } },   // 11.29 #9 ✦ 双色各刻 ≥ 2 层减半；进阶 9 起 +4 = 62 ≤ 66
    },
  }),
  // —— 阶段二 纬·维迦（vegaWeft）：独行者——她的单体攻击对本回合没得到搭档任何帮助的人 +5（意图逐人显示，搭档一帮立刻降回）——
  vegaWeft: E({
    key: 'vegaWeft', name: '纬·维迦', hp: [207, 207], boss: true, trackHelp: true, passives: ['lonerRule'],
    onDeath(e, H, over) { H.spawn('loomHeart', { carry: over || 0, awaken: true }); },   // 维迦认出你们 → 织·经纬之心（喘息、溢出结转）
    loop: ['starSword', 'orrery', 'memory', 'homeSlash'],
    moves: {
      awaken:    { label: '经线收拢', kind: 'special' },
      starSword: { label: '星剑', dmg: 16, target: 'one', lonerPlus: ACT4.lonerPlus },
      orrery:    { label: '星盘乱流', dmg: 8, target: 'all' },
      memory:    { label: '回忆', block: 16, target: 'all', statusTo: 'pastEcho' },   // 两人各塞 1 张「旧日回响」（状态牌）
      homeSlash: { label: '归途之斩', dmg: 21, target: 'one', lonerPlus: ACT4.lonerPlus },
    },
  }),
  // —— 阶段三 织·经纬之心（loomHeart）：生成即开「归途星图」（四段永久连星；第 3 段解锁合体技 20%，第 4 段后 25%）——
  loomHeart: E({
    key: 'loomHeart', name: '织·经纬之心', hp: [222, 222], boss: true, strCap: 3, growth: true, passives: ['homeMap'],
    init(e) { e.segs = 0; },
    onConstForm(e, sh, H) { const st = H.S.const, n = st && st.segs ? st.segs.length : 0; if (n !== e.segs) H.setStatus(e, 'segs', n, null); },
    loop: ['converge', 'weaveFate', 'unravel', 'starFlood'],
    moves: {
      awaken:    { label: '维迦认出你们', kind: 'special' },
      converge:  { label: '经纬收束', dmg: 16, per: ACT4.segMinus, target: 'all', extra: ['segMinus'],
        dmgFn(e) { const m = ENEMIES.loomHeart.moves.converge; return Math.max(0, m.dmg - m.per * (e.segs || 0)); } },   // 每点亮 1 段归途星图 −4（最低 0）
      weaveFate: { label: '织命', dmg: 54, target: 'one', charged: true },   // 11.29 #9 终幕最终段检定高伤（可打断）
      unravel:   { label: '拆解', kind: 'buff', block: 20, str: 1 },   // 力量封顶 3
      starFlood: { label: '星海倒灌', dmg: 10, hits: 2, target: 'one' },
    },
    // 归途星图（permanent）：成立的图形星位永久点亮（保留颜色、不熄灭、可被别的图形共用）；每段效果一生一次、不受每回合 1 个连星的限制
    constellation: {
      id: 'homeMap', name: '归途星图', slots: slots(), permanent: true, comboAt: 3,
      shapes: [
        { id: 'mujie', name: '暮阶', slots: ['o1', 'o2', 'o3'], fx: { clearBlock: true }, text: '经纬之心失去全部格挡' },
        { id: 'cuilan', name: '翠澜', slots: ['o3', 'o4', 'o5'], fx: { healBoth: 6 }, text: '两人各回 6 生命' },
        { id: 'yuanbing', name: '渊冰', slots: ['o5', 'o6', 'o1'], fx: { drawBoth: 2 }, text: '两人各抽 2 张' },
        { id: 'zhixing', name: '织星', slots: ['o2', 'c', 'o5'], fx: { energyBoth: 1 }, text: '两人本回合各 +1 能量' },   // 模拟链定稿 v1【暂定】：三段走外圈弧（不配合也连得满三段、放得出合体技），只有穿过中心（引爆位）的织星要两人对拍，第 4 段 25% 是配合的奖励（设计稿原为 翠澜 o4-o5-中心 / 渊冰 中心-o5-o6 / 织星 o3-中心-o6：不配合连不满三段，合体技发动 0%）
      ],
      perTurn: 1, keep: 1,
      combo: { id: 'homePath', name: '归途星径', cost: 1, pct: 0.2, pctFull: 0.25,
        text: '两人把四颗星连成回家的星径：造成阶段三最大生命 {pct} 的伤害（四段全亮时 {pctFull}）' },
    },
  }),
};

const D = ENEMIES_4;
/* 遭遇（终幕_v1 §2.1 / §3；act 4，pool guard4 = 守关三选一、boss4 = 经纬；不进第一至三幕整幕模拟的池子）。hint = 地图预告的考点一句话（数字从数据现取）。
 * echoes：织机守卫的三个回响变体（--check / 单测逐个扫）；phase2List / phase3List：经纬按"生成下一段"进阶段，静态检查直接从那一段开局。 */
export const ENCOUNTERS_4 = {
  G4a: { id: 'G4a', name: '织机守卫·回响', tier: 'boss', pool: 'guard4', act: 4, list: [['loomGuard', 0]], echoes: ECHOES.slice(),
    hint: `回顾考：它变成你们第一幕打败的守门者（星盾 / 乘风 / 孢囊），✦ 断经 ${D.loomGuard.moves.snapIse.dmg} 照那位的解法减半` },
  G4b: { id: 'G4b', name: '星潮·无昼', tier: 'boss', pool: 'guard4', act: 4, list: [['starTide', 0]],
    hint: `跨回合规划：退潮时星痕不减半，涨潮时引爆每层 ×${ACT4.floodPct / 100}；涨潮里引爆满 ${ACT4.swallowAt} 层，✦ 吞没减半` },
  G4c: { id: 'G4c', name: '梭长·考线者', tier: 'boss', pool: 'guard4', act: 4, list: [['shuttleLord', 0]],
    hint: `每回合一道配合题：答对这一轮它只颔首（${ACT4.nodBlock} 格挡）；阶段二答对出招减半` },
  B4: { id: 'B4', name: '经纬', tier: 'boss', pool: 'boss4', act: 4, list: [['warpLoom', 0]], phase2List: [['vegaWeft', 0]], phase3List: [['loomHeart', 0]],
    hint: `三段：两色各刻 ≥ ${ACT4.dualMin} 层压住 ✦ 断经 → 维迦打没得到搭档帮助的人 +${ACT4.lonerPlus} → 连起四段归途星图` },
};
