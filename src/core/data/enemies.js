/* 第一幕翠澜星 · 敌人与遭遇（数值框架 v1 §4；原 tools/sim/act1.mjs 搬到这里，模拟改为从这里导入）。
 * 敌人定义 = 招式表 + 意图循环 + 钩子。钩子是代码，只放在本表里；状态里只放数据（对象引用一律改成 id，契约 §5.3②）。
 *
 * 招式字段：dmg 每段伤害；hits 段数；target："one"（单体，公平点名）| "all"（横扫）| "reveal"（凝视：？出手时才揭晓）
 *           | "locked"（锁定的玩家）| "marked"（被猎印的玩家）| "unmarked" | "unlocked"（没被锁定的那位）；
 *           block 格挡（blockTo:"lowest" 给生命比例最低的友方）；str 力量（受 strCap 封顶）；weakT 给目标"下回合虚弱"；clogT 下回合少抽；
 *           breakAt 蓄力：本玩家回合累计受到 ≥ breakAt 伤害（含被格挡）即打断，换成 broken 招；halveIfShieldBroken 星盾被击破则减半；
 *           halveIfSuppressed 被星座压住则减半（每层压制再减半）；halveIfBothHit: N 本玩家回合自己和 pairWith 敌人各受 ≥ N 伤害则减半（衡·日夜交错）；
 *           target 另有 "other"：打 pairWith 敌人这回合点名的另一人（衡·影缚）；dmgFn(e, S) 动态伤害；custom(e, H) 特殊效果；fixed 直取（不受挺身 / 援护 / 晨星誓约改向）；
 *           extra 意图显示的附带效果关键词（weakT / clogT / str 自动加，custom 的效果在这里写明）；kind 覆盖意图主类。
 * 钩子：init(e, H) / onHit(e, 伤害, 未被格挡, H) / onDeath(e, H) / endTurn(e, H)。H 由引擎提供（改状态并发事件）：
 *   H.S 状态；H.players() 两名玩家；H.setStatus(单位, 键, 值, 来源)；H.addBlock(单位, 数, 来源, 原因)；H.hurt(e, n) 直接伤害；
 *   H.kill(e) 直接移除（不触发死亡钩子）；H.spawn(key, {owner}) 生成；H.pickFair(e) 公平点名（会记 lastTgt）。
 * growth: true = 会自我成长的敌人，静态检查时按力量封顶值计。passives = 被动关键词（界面常驻显示，说明在 KEYWORDS）。
 * 首领星座盘：constellation = 星座盘配置（规则与字段见 src/core/constellation.js 文件头；design/星座与合体技_v1.md）。
 * 钩子另有 enemyTurnStart(e, H)（敌方回合开始、清敌人格挡之后）；onDeath 第三参 = 溢出伤害；H.spawn(key, {carry, awaken}) 结转伤害 / 生成即转阶段。 */
import { ENEMIES_3, ENCOUNTERS_3 } from './enemies_act3.js';   // 第三幕普通 / 精英（玩法系统 2026-11-21）
import { deriveSubspecies, familyOf } from './subspecies.js';      // 亚种（敌人变体 v1，2026-11-21）：基础种 + 一个小机制差异，文件末尾并进 ENEMIES
import { deriveStrong } from './sub_dist.js';
import { ENEMIES_4, ENCOUNTERS_4 } from './enemies_act4.js';   // 终幕守关首领三选一 + 最终首领经纬（终幕首领规则程序岗 2026-11-21）                      // 星蚀强化亚种（亚种分布岗 2026-11-21）

const rocksOf = (S, body) => S.enemies.filter((x) => x.alive && x.key === 'rock' && x.owner === body.id);
const heraldLamps = (S, body) => S.enemies.filter((x) => x.alive && x.key === 'heraldLantern' && x.owner === body.id);   // 第二幕执灯使的灯笼

/** 孢冠·生长：在生命比例较高的那名玩家身前种 1 个孢囊；他已有则种给另一人；两人都有（或只剩一人且已有）则改为 +6 格挡。 */
export function plantPod(e, H) {   // 终幕·织机守卫的孢冠回响复用（enemies_act4.js）
  const pods = H.S.enemies.filter((x) => x.alive && x.key === 'sporePod' && x.owner === e.id);
  const ps = H.players().filter((p) => !p.down).sort((a, b) => (b.hp / b.maxHp - a.hp / a.maxHp) || (a.id < b.id ? -1 : 1));
  const host = ps.find((p) => !pods.some((x) => x.host === p.id));
  if (!host || pods.length >= 2) { H.addBlock(e, 6, e.id, 'enemy'); return; }
  H.spawn('sporePod', { owner: e.id, host: host.id });
}

/** 衡的一半倒下：另一半还在 → 孤秤 +3 力量（一次）；两半都倒下 → 生成合衡（溢出伤害结转、立即喘息回合）。 */
function hengHalfDown(e, H, over) {
  const sib = H.S.enemies.find((x) => x.key === ENEMIES[e.key].pairWith);
  if (sib && sib.alive) { H.setStatus(sib, 'str', Math.min(sib.str + 3, ENEMIES[sib.key].strCap), e.id); return; }
  H.spawn('hengUnion', { carry: over || 0, awaken: true });
}

const E = (o) => ({ part: false, elite: false, boss: false, growth: false, passives: [], loop: [], moves: {}, ...o });

/** 千灯：熄灯阈值（单次攻击伤害 ≥ 它熄 1 盏）与各阶段灯数上限（阶段一 8、阶段二 4）。关键词说明从这里现取。 */
export const LAMP_AT = 6;   // CORE_REV 28：一击打击（6）就能熄灯。满灯的灯火拳对准一人的满格挡，万灯齐明对准第二幕蓄力上限。
export const LAMP_CAP = Object.freeze({ 1: 8, 2: 4 });
/** 千灯的招式伤害 = 招式表里的 dmg + k × 灯数（k = 0.5 时向上取整：多段招式每段加一半）。读招式表的 dmg，调参只改 dmg。 */
const lampDmg = (id, k) => (e) => ENEMIES.qiandeng.moves[id].dmg + Math.ceil(k * (e.lamps || 0));

/* ---------- 第三幕首领轮换的小工具（第二幕首领岗 2026-11-21；数字写在 ACT3 里，钩子、关键词说明、单测都读它）---------- */
export const ACT3 = Object.freeze({
  armorBlock: 5,      // 缄：每片存活冰甲 → 本体敌方回合末 +5 格挡
  armorMax: 3,        // 缄：冰甲最多 3 片
  dragCap: 3,         // 千须：拖拽每人 0–3 层；到 3 层 → 下一轮换成 ✦ 吞噬
  pullCap: 2,         // 千须：搭档给格挡把被拖拽者拉回，每回合至多 −2
  frostCap: 3,        // 霜冠：霜痕每人 0–3 层
  frostBurstMin: 2,   // 霜冠：雪牙引爆至少要 2 层（不足改撕咬）
  frostPer: 4,        // 霜冠：引爆每层 4 伤害
  fangRegrow: 3,      // 霜冠：雪牙被打倒后 3 个敌方回合重新凝结
});
const armorsOf = (S, body) => S.enemies.filter((x) => x.alive && x.key === 'iceArmor' && x.owner === body.id);
const fangOf = (S, body) => S.enemies.find((x) => x.alive && x.key === 'snowfang' && x.owner === body.id) || null;
const hawkOf = (S, fang) => S.enemies.find((x) => x.alive && x.key === 'hawk3' && x.id === fang.owner) || null;
/** 千须：给某人加拖拽（封顶）。 */
function addDrag(H, p, n, src) { if (p && !p.down && n > 0 && p.drag < ACT3.dragCap) H.setStatus(p, 'drag', Math.min(ACT3.dragCap, (p.drag || 0) + n), src); }
/** 霜冠：给某人加霜痕（封顶）。 */
function addFrost(H, p, n, src) { if (p && !p.down && n > 0 && (p.frost || 0) < ACT3.frostCap) H.setStatus(p, 'frost', Math.min(ACT3.frostCap, (p.frost || 0) + n), src); }
/** 霜冠：雪牙引爆前的"预计霜痕"——霍克这一轮的霜刃还没出手、打的又是这个人，就先算上 +2（意图提前一整回合可见，R1：出手时只会更低不会更高）。 */
function frostProj(S, pid, fang, planning) {
  const p = S.players[pid];
  if (!p || p.down) return 0;
  const hk = fang ? hawkOf(S, fang) : null;
  // planning：定意图时（engine.planIntents 在所有 pickMove 之后才把 acted 清零，这时霍克的 acted 还是上一轮的 true）只看它新定的招
  const plus = hk && (planning || !hk.acted) && hk.intentId === 'frostBlade' && hk.tgt === pid ? ENEMIES.hawk3.moves.frostBlade.frost : 0;
  return Math.min(ACT3.frostCap, (p.frost || 0) + plus);
}

export const ENEMIES = {
  jelly: E({
    key: 'jelly', name: '浮游水母', hp: [38, 43],
    loop: ['zap', 'surge', 'zap', 'drift'],
    moves: {
      zap:   { label: '放电', dmg: 10, target: 'one' },
      surge: { label: '电涌', dmg: 5, target: 'all' },
      drift: { label: '漂浮', block: 6 },
    },
  }),
  spore: E({
    key: 'spore', name: '孢子菇', hp: [28, 31], passives: ['sporeBurst'],
    loop: ['bump', 'bump', 'spit'],
    moves: {
      bump: { label: '撞击', dmg: 6, target: 'one' },
      spit: { label: '孢子喷吐', dmg: 4, weakT: 1, target: 'one' },
    },
    // 孢爆：死亡时全体存活玩家获得 1 层虚弱（作用于下一个玩家回合）
    onDeath(e, H) { for (const p of H.players()) if (!p.down) H.setStatus(p, 'weakNext', Math.max(p.weakNext, 1), e.id); },
  }),
  crystal: E({
    key: 'crystal', name: '晶背甲兽', hp: [69, 73], passives: ['plating'],
    init(e) { e.plating = 6; },
    loop: ['ram', 'spikes', 'curl'],
    moves: {
      ram:    { label: '冲撞', dmg: 8, target: 'reveal', fixed: true },   // 凝视：？（R1′：按"同时打两人"过 R2，≤ 1.0×EB，非蓄力，困难池才出现）；直取（v1.2：不受挺身影响）
      spikes: { label: '晶刺', dmg: 5, target: 'all', extra: ['plating'], custom(e, H) { H.setStatus(e, 'plating', Math.min(e.plating + 2, 8), e.id); } },
      curl:   { label: '蜷缩', block: 12 },
    },
    // 晶簇：敌方回合结束时获得等于层数的格挡；每受到一段未被格挡的攻击伤害，层数 -1
    onHit(e, d, unb, H) { if (unb > 0 && e.plating > 0) H.setStatus(e, 'plating', e.plating - 1, null); },
    endTurn(e, H) { H.addBlock(e, e.plating, e.id, 'passive'); },
  }),
  stalker: E({
    key: 'stalker', name: '草原掠食者', hp: [42, 46], strCap: 2, passives: ['pairLock'],
    loop: ['bite', 'rend', 'stalk', 'pounce'],
    moves: {
      bite:   { label: '扑咬', dmg: 9, target: 'locked' },
      rend:   { label: '撕裂', dmg: 4, hits: 2, target: 'locked' },
      stalk:  { label: '潜伏', block: 5 },
      pounce: { label: '扑杀', dmg: 12, target: 'locked' },
    },
    // 成对锁定：两只各锁定一名玩家（开场显示）；同伴死亡时存活者获得 2 力量（仅一次，封顶 2）
    init(e, H) { const ps = H.players(); e.lock = ps[e.slot % ps.length].id; },
    onDeath(e, H) {
      for (const o of H.S.enemies) if (o !== e && o.alive && familyOf(ENEMIES, o.key) === 'stalker') H.setStatus(o, 'str', Math.min(o.str + 2, 2), e.id);   // 同族（含亚种）互认同伴
    },
  }),
  drone: E({
    key: 'drone', name: '织星者维护机', hp: [51, 55], passives: ['repair'],
    loop: ['calib', 'overbeam', 'repair', 'beam'],
    moves: {
      calib:    { label: '校准', block: 4 },
      overbeam: { label: '过载光束', dmg: 9, target: 'one' },
      repair:   { label: '维护', block: 7, blockTo: 'lowest' },
      beam:     { label: '光束', dmg: 7, target: 'one' },
    },
  }),

  // —— 精英（11.27 方案 B：降血量、提压迫、造考点）——
  sentinel: E({
    key: 'sentinel', name: '失控哨兵', hp: [166, 171], elite: true, strCap: 2, passives: ['charged'],
    loop: ['sweep', 'lock', 'cannon', 'pulse'],
    moves: {
      sweep:  { label: '扫射', dmg: 11, target: 'all' },
      lock:   { label: '锁定射击', dmg: 10, target: 'one', block: 8, extra: ['lock'], custom(e, H) { H.setStatus(e, 'lock', e.tgt, e.id); } },
      cannon: { label: '核心光炮', dmg: 36, target: 'locked', breakAt: 32, broken: 'overload', fixed: true },   // 11.29 #9 第一幕高额直取蓄力招（打断线 32，检定失败 +1 力量）
      pulse:  { label: '反击脉冲', dmg: 14, target: 'unlocked' },        // 打没被锁定的那位
      overload: { label: '过载（被打断）', custom(e, H) { H.hurt(e, 10); } },
    },
  }),
  behemoth: E({
    key: 'behemoth', name: '浮岩巨兽', hp: [193, 198], elite: true, strCap: 4, growth: true, passives: ['rockShade', 'fury'],
    init(e, H) { for (let i = 0; i < 3; i++) H.spawn('rock', { owner: e.id }); e.t = 0; },
    loop: ['stomp', 'throw', 'regrow', 'crush'],
    moves: {
      stomp:  { label: '践踏', dmg: 10, target: 'all' },
      throw:  { label: '投岩', dmg: 14, target: 'one',
        dmgFn(e, S) { return rocksOf(S, e).length > 0 ? 14 : 8; },
        custom(e, H) { const r = rocksOf(H.S, e)[0]; if (r) H.kill(r); } },
      regrow: { label: '积岩', block: 8, custom(e, H) { while (rocksOf(H.S, e).length < 3) H.spawn('rock', { owner: e.id }); } },
      crush:  { label: '碾压', dmg: 34, target: 'one', charged: true },   // 11.29 #9 第一幕高额蓄力（清光浮岩直接打断）
    },
    // 岩荫：回合结束时每块浮岩给本体 2 格挡；每块浮岩主动投岩 3 伤，击碎浮岩反震本体 8 伤。震怒：每 3 个敌方回合 +2 力量，封顶 +4
    endTurn(e, H) {
      H.addBlock(e, 2 * rocksOf(H.S, e).length, e.id, 'passive');
      e.t += 1; if (e.t % 3 === 0) H.setStatus(e, 'str', Math.min(e.str + 2, 4), e.id);
    },
    onDeath(e, H) { for (const r of rocksOf(H.S, e)) H.kill(r); },
  }),
  rock: E({
    key: 'rock', name: '浮岩', hp: [14, 14], part: true, botKill: 10, passives: ['rockBacklash'],
    loop: ['pelt'],
    moves: { pelt: { label: '碎岩投掷', dmg: 3, target: 'one' } },
    onDeath(e, H) { const o = H.S.enemies.find((x) => x.alive && x.id === e.owner); if (o) H.hurt(o, 8); },
  }),
  hunter: E({
    key: 'hunter', name: '牧风人猎手', hp: [183, 187], elite: true, strCap: 3, growth: true, passives: ['focus'],
    loop: ['mark', 'pierce', 'volley'],
    moves: {
      mark:   { label: '猎印', block: 8, str: 1, extra: ['hunt'], custom(e, H) { e.marked = H.pickFair(e); H.S.marked = e.marked; } },
      pierce: { label: '穿心箭', dmg: 34, target: 'marked', str: 1, charged: true },   // 11.29 #9 第一幕高额蓄力检定招（可打断）
      volley: { label: '风矢', dmg: 4, hits: 2, target: 'all' },
    },
  }),
  hawk: E({
    key: 'hawk', name: '猎鹰', hp: [26, 28], part: true, botKill: 9,   // 部件：击杀不是胜利条件
    loop: ['peck'],
    moves: { peck: { label: '啄击', dmg: 6, target: 'unmarked' } },
  }),

  // —— 首领（原型界面不开放）——
  // v1.3 重标（规则核心岗 2026-11-20，只动首领自身参数）：遗物进战斗后整幕变容易（中点 70% → 95%），首领又偏长（回合 p50 11–15）。
  // 改成"更短、更凶"：生命 210 / 185 → 155 / 135（× hpMult 1.4 = 217 / 189），每个意图都带伤害（星盾构筑、坍缩也出手），
  // 力量封顶 3 → 2（阶段二满力量时单回合单人仍 ≤ 20）。tools/sim --act --loop：首领回合 p50 9 / 11，整幕中点 ≈ 70%（design/数值框架_v1.md v1.3）。
  // v1.4 重标（卡牌与数值岗 2026-11-21）：难度从首领分回前半幕。普通怪生命 +12–18%、部分招式 +1（顶到上限 14 的撞击 / 电涌不动）；
  // 精英生命 +13%、横扫 / 次要招式 +1；首领 145 / 125、各招 −1~−2、星盾格挡 24 → 18（不配合也打得破）；哨兵光炮打断线 36 → 30。
  // 整幕激进配合 / 不配合 88–89% / 55%、中点 71–72%；理由与前后对比见 doc/twin-spire/design/本轮调整汇总_v1.4.md。
  // v1.4.1：菲尔起始伏星改为进攻向（警戒射击，不再替队友挡 8 格挡），队伍防守变薄 → 普通怪生命回调约 −5%、精英约 −5% 抵消（其余招式数值不变）。
  // 伏星 v2（卡牌与数值岗 2026-11-21）：菲尔的伏星改成"身前角色出手后"跟射（火力掩护），实测几乎每张都触发、队伍输出变强 → 第一幕普通 / 精英生命 ×1.04 收回约 4/5 的 v1.4.1 回调
  //   （模拟 N=300 × 种子 1、2 见 doc/twin-spire/design/卡池_火枪少女_v1.md §伏星 v2）；部件（猎鹰）不动。
  ise: E({
    key: 'ise', name: '守门者·伊瑟', hp: [145, 145], boss: true, strCap: 2, growth: true, passives: ['starShield'],
    phase2: { hp: 135, loop: ['stream', 'pull', 'gate', 'collapse'] },   // 星位盘真规则替换 60% 近似后重标 125 → 135（× 1.4 = 189；星位盘岗 2026-11-21，中点 71%）   // 星座 + 合体技（制作人 2026-11-20 定；近似在 tools/sim）
    // 星位盘「双月盘」（星座与合体技_v1 §3；主策划星位盘 v1.1）：阶段二开盘。外圈 o1–o6（顺时针，从左）= 1/1/2/1/1/2 费，中心 = 引爆。
    // 连星：★上弦 o1–o3、★下弦 o4–o6（不经过引爆位，不配合也能连）、满月 o1 + 中心 + o4；效果都是"压住过载：下一次门扉冲击减半"。
    // 第 2 个连星解锁合体技「双星启门」：第一幕不耗能量（两人都按下即发动），伤害 = 阶段二最大生命 22%。
    constellation: {
      id: 'iseMoons', name: '双月盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '1', match: { cost: 1 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '2', match: { cost: 2 }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '1', match: { cost: 1 }, x: 1, y: 0 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      shapes: [
        { id: 'waxing', name: '上弦', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '压住过载：下一次门扉冲击减半' },
        { id: 'waning', name: '下弦', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '压住过载：下一次门扉冲击减半' },
        { id: 'full', name: '满月', slots: ['o1', 'c', 'o4'], fx: { suppress: 1 }, text: '压住过载：下一次门扉冲击减半' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'iseOpen', name: '双星启门', cost: 0, text: '两人的星光一起推开虫洞门：对伊瑟造成阶段二最大生命 {pct} 的伤害' },
    },
    loop: ['prism', 'arms', 'shield', 'beam'],
    moves: {
      // 阶段一
      prism:  { label: '棱光扫荡', dmg: 17, target: 'all' },
      arms:   { label: '双臂合击', dmg: 18, target: 'one', weakT: 1 },
      shield: { label: '星盾构筑', dmg: 13, target: 'one', block: 18, custom(e) { e.shieldUp = true; e.shieldBroken = false; } },
      beam:   { label: '星核射线', dmg: 46, target: 'one', halveIfShieldBroken: true, custom(e) { e.shieldUp = false; } },   // 11.29 #9 高额机制大招（破星盾减半至 23，可打断）
      // 转阶段（喘息回合）
      awaken: { label: '核心过载·虫洞开启', kind: 'special' },
      // 阶段二
      stream:   { label: '星流乱射', dmg: 7, hits: 2, target: 'one', weakT: 1 },
      pull:     { label: '虫洞牵引', dmg: 32, target: 'one', clogT: 1, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
      collapse: { label: '坍缩', dmg: 13, target: 'one', block: 8, str: 1 },
      gate:     { label: '门扉冲击', dmg: 16, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },   // 连成星座则减半
    },
  }),

  // —— 第一幕首领轮换（design/第一幕_首领扩充_v1.md；三位同档：生命 = 伊瑟，阶段二星位盘 + 合体技）——
  // 天穹圣兽·苍翼（B1b）：乘风（高空时单体攻击牌每段减半，引爆加成 / 全体攻击不减）；落羽（✦ 俯冲打到身前有伏星的人减半）。
  skywing: E({
    key: 'skywing', name: '天穹圣兽·苍翼', hp: [145, 145], boss: true, strCap: 2, growth: true, passives: ['highWind', 'featherFall'],
    phase2: { hp: 135, loop: ['storm', 'tear', 'claw', 'circle'] },   // 同伊瑟（星位盘岗重标后 135）
    init(e) { e.high = 0; e.grounded = 0; },
    onPhase(e, H) { if (e.high) H.setStatus(e, 'high', 0, null); },   // 进入阶段二时在低空
    loop: ['gust', 'peck', 'whirl', 'dive'],
    moves: {
      // 阶段一
      gust:  { label: '翼风', dmg: 14, target: 'all', setHigh: 1, extra: ['highWind'] },         // 之后升到高空（初稿 9 → 14：同档校准，星位盘岗 2026-11-21）
      peck:  { label: '俯啄', dmg: 18, target: 'one' },          // 初稿 16 → 18
      whirl: { label: '卷风', dmg: 13, target: 'one', block: 12, setHigh: 0 },                  // 之后降到低空（初稿 9 → 13）
      dive:  { label: '俯冲', dmg: 46, target: 'one', charged: true, halveIfTrapped: true, extra: ['featherFall'] },   // 11.29 #9 高额机制大招（伏星落羽减半至 23，可打断）
      awaken: { label: '天眼开启', kind: 'special' },
      // 阶段二
      storm:  { label: '风暴旋', dmg: 16, target: 'all', halveIfSuppressed: true, setHigh: 1, extra: ['constHalf', 'highWind'] },
      tear:   { label: '撕羽', dmg: 7, hits: 2, target: 'one' },
      claw:   { label: '爪击', dmg: 32, target: 'one', clogT: 1, setHigh: 0, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
      circle: { label: '盘旋', dmg: 13, target: 'one', block: 8, str: 1 },
    },
    // 星位盘「双翼盘」：外圈 o1–o6 = 1 / 2 / 1 ‖ 2 / 1 / 2，中心 = 引爆；★左翼 o1–o3、★右翼 o4–o6（下一次风暴旋减半）、天眼 中心 + o2 + o5（立刻落到低空）
    constellation: {
      id: 'wingBoard', name: '双翼盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0.1 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.6, y: -0.62 },
        { id: 'o3', label: '1', match: { cost: 1 }, x: -0.28, y: 0.55 },
        { id: 'o4', label: '2', match: { cost: 2 }, x: 0.28, y: 0.55 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.6, y: -0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: 1, y: 0.1 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: -0.18 },
      ],
      shapes: [
        { id: 'lwing', name: '左翼', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次风暴旋减半' },
        { id: 'rwing', name: '右翼', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '下一次风暴旋减半' },
        { id: 'eye', name: '天眼', slots: ['o2', 'c', 'o5'], fx: { land: true }, text: '苍翼立刻落到低空（单体攻击不再减半）' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'wingAgainst', name: '逆风之翼', cost: 0, text: '两股逆风把苍翼压回地面：阶段二最大生命 {pct} 的伤害，下一轮不能起飞' },
    },
    onCombo(e, H) { if (e.high) H.setStatus(e, 'high', 0, null); H.setStatus(e, 'grounded', 1, null); },   // 逆风之翼：落地 + 下一次起飞作废
  }),
  // 菌林之母·孢冠（B1c）：生长在玩家身前种孢囊（部件 18，每人至多 1、共至多 2；每个敌方回合开始对宿主 3，可格挡、不是攻击）；
  // ✦ 孢冠绽放 15，场上每个孢囊 +4；阶段二星位盘「菌环盘」带孢子占位（引爆清 1 颗）。
  sporeQueen: E({
    key: 'sporeQueen', name: '菌林之母·孢冠', hp: [152, 152],   // R-B3 首领带宽：145 → 152（+5%），固定跑整幕中点 75% → 72%（伊瑟 71%）
    boss: true, strCap: 2, growth: true, passives: ['sporePod', 'sporeOcc'],
    phase2: { hp: 135, loop: ['tide', 'tangle', 'mat', 'devour'] },   // 同伊瑟（星位盘岗重标后 135）
    onPhase(e, H) { for (const x of H.S.enemies) if (x.alive && x.key === 'sporePod' && x.owner === e.id) H.kill(x); },   // 盛放：孢囊全部枯萎
    onDeath(e, H) { for (const x of H.S.enemies) if (x.alive && x.key === 'sporePod' && x.owner === e.id) H.kill(x); },
    loop: ['rain', 'whip', 'grow', 'bloom'],
    moves: {
      // 阶段一
      rain:  { label: '孢雨', dmg: 14, target: 'all' },          // 初稿 8 → 14（同档校准，星位盘岗 2026-11-21）
      whip:  { label: '根鞭', dmg: 17, target: 'one' },          // 初稿 15 → 17（+ 孢囊 3 = 20，正好首领上限）
      grow:  { label: '生长', block: 12, extra: ['sporePod'], custom(e, H) { plantPod(e, H); } },   // 初稿 10 → 12
      bloom: { label: '孢冠绽放', dmg: 30, target: 'one', charged: true, extra: ['sporePod'],
        dmgFn(e, S) { return 30 + 8 * S.enemies.filter((x) => x.alive && x.key === 'sporePod' && x.owner === e.id).length; } },   // 11.29 #9 ✦ 30 + 8/孢囊（满 2 孢囊 46；清孢囊压低，可打断）
      awaken: { label: '孢冠盛放', kind: 'special' },
      // 阶段二
      tide:   { label: '孢潮', dmg: 16, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      tangle: { label: '缠根', dmg: 8, hits: 2, target: 'one' },
      mat:    { label: '菌毯', dmg: 13, target: 'one', block: 8, str: 1 },
      devour: { label: '噬菌', dmg: 32, target: 'one', weakT: 1, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 星位盘「菌环盘」：外圈 o1–o6 = 1 / 2 / 1 / 2 / 1 / 2，中心 = 引爆；孢子占位（每个敌方回合开始按 o1 → o6 盖 1 颗，同时至多 2 颗；引爆先清 1 颗）；
    // ★菌环·上 o1–o3、★菌环·下 o4–o6（下一次孢潮减半）、星光 o1 + 中心 + o4（清全部孢子 + 两人各 4 格挡）
    constellation: {
      id: 'sporeRing', name: '菌环盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '1', match: { cost: 1 }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '2', match: { cost: 2 }, x: 1, y: 0 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      shapes: [
        { id: 'ringUp', name: '菌环·上', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次孢潮减半' },
        { id: 'ringDown', name: '菌环·下', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '下一次孢潮减半' },
        { id: 'starlight', name: '星光', slots: ['o1', 'c', 'o4'], fx: { clearBlocked: true, blockBoth: 4 }, text: '清掉全部孢子，两人各 4 格挡' },
      ],
      spores: { order: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'], max: 2, perTurn: 1 },
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'sporeDawn', name: '破晓菌林', cost: 0, clearStr: true, clearBlocked: true,
        text: '两道光穿过伞盖：清掉全部孢子与孢冠的力量，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),
  // 寄生孢囊（孢冠的部件，不乘 hpMult）：长在宿主身前，谁都能打；每个敌方回合开始对宿主 3（可格挡，不是攻击，不翻"被攻击时"伏星）
  sporePod: E({
    key: 'sporePod', name: '寄生孢囊', hp: [18, 18], part: true, passives: ['sporePod'], botKill: 10,   // botKill：模拟机器人的击杀价值（每回合 3 血 + ✦ −4）
    enemyTurnStart(e, H) {
      const p = e.host ? H.S.players[e.host] : null;
      if (p && !p.down) H.hurtPlayer(p, 3, { blockable: true, src: e.id, cause: 'spore', lethal: true });
    },
  }),

  // —— 第二幕首领：守门者·衡（第二幕_v1 §3.4；数值框架 §8.3 上限 27 / 蓄力 35、§8.4 生命 550）——
  // 阶段一 日衡 / 夜衡双体（基础 107 × 1.4 = 150 各）：同一轮两半各出一招；天平（别只打一边）；一半先倒 → 孤秤 +3 力量；
  // 两半都倒下 → 生成合衡（基础 179 × 1.4 = 250，溢出结转）并立即进入"秤合·门启"喘息回合（R7）；合衡带天秤星座盘。
  // 校准（第二幕首领岗 2026-11-21，模拟链 --act 2 --from，dev/第二幕首领_落地_v1.md）："不配合时太硬"来自日夜交错（不配合局 0.8 次 / 场、86% 没减半）
  //   和秤倾（3.0 次 / 场）→ 日夜交错 24 / 减半线 20 → 20 / 16、天平 多出 20 → 25；为保持同档把伤害挪到阶段一（日芒 / 曜盾 / 灼线 / 影缚 / 夜锋 各 +1~2），
  //   合衡和生命不变（加在合衡上会让不配合组掉得更快：差 45）。
  hengSun: E({
    key: 'hengSun', name: '日衡', hp: [107, 107], boss: true, strCap: 3, pairWith: 'hengMoon', passives: ['balance', 'lonely'],
    loop: ['glare', 'aegis', 'sear', 'cross'],
    moves: {
      glare: { label: '日芒', dmg: 16, target: 'one' },
      aegis: { label: '曜盾', dmg: 11, target: 'one', block: 14 },
      sear:  { label: '灼线', dmg: 8, target: 'all' },
      cross: { label: '日夜交错', dmg: 52, target: 'one', halveIfBothHit: 16, extra: ['bothHit'] },   // 11.29 #9 ✦ 高额两半合击（两半各受 ≥ 16 减半，可打断）
    },
    // 天平：本玩家回合一半受到的伤害 ≥ 另一半 ratio 倍且多出 ≥ gap → 受伤少的那一半 block 格挡 + 倾斜（下一次攻击每段 +plus，不叠）
    // 参数写在 balance（第二幕首领岗 2026-11-21 改成数据，校准读它；关键词说明从这里现取）
    balance: { ratio: 2, gap: 25, block: 10, plus: 3 },   // 校准（第二幕首领岗）：多出 20 → 25（不配合局秤倾 3.0 次 / 场，配合 2.2）
    enemyTurnStart(e, H) {
      const sib = H.S.enemies.find((x) => x.alive && x.key === 'hengMoon');
      if (!sib) return;
      const B = ENEMIES.hengSun.balance, a = e.tdmg || 0, b = sib.tdmg || 0;
      const lo = a >= B.ratio * b && a - b >= B.gap ? sib : b >= B.ratio * a && b - a >= B.gap ? e : null;
      if (!lo) return;
      H.addBlock(lo, B.block, lo.id, 'passive');
      if (!(lo.nextPlus > 0)) H.setStatus(lo, 'nextPlus', B.plus, lo.id);
    },
    onDeath(e, H, over) { hengHalfDown(e, H, over); },
  }),
  hengMoon: E({
    key: 'hengMoon', name: '夜衡', hp: [107, 107], boss: true, strCap: 3, pairWith: 'hengSun', passives: ['balance', 'lonely'],
    loop: ['bind', 'blade', 'veil', 'join'],
    moves: {
      bind:  { label: '影缚', dmg: 12, target: 'other', clogT: 1 },   // 打日衡这回合没点名的那一人
      blade: { label: '夜锋', dmg: 7, hits: 2, target: 'one' },
      veil:  { label: '夜幕', block: 14 },
      join:  { label: '随日合击', kind: 'special', extra: ['bothHit'] },   // 日夜交错由日衡出手，夜衡这一拍不单独攻击
    },
    onDeath(e, H, over) { hengHalfDown(e, H, over); },
  }),
  hengUnion: E({
    key: 'hengUnion', name: '守门者·衡', hp: [179, 179], boss: true, strCap: 2, growth: true, passives: ['constBoard'],
    loop: ['topple', 'judge', 'chain', 'settle'],
    moves: {
      awaken: { label: '秤合·门启', kind: 'special' },   // 生成即喘息回合（不攻击）
      topple: { label: '天平倾覆', dmg: 16, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      judge:  { label: '审判', dmg: 42, target: 'one', charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
      chain:  { label: '秤链', dmg: 8, hits: 2, target: 'one' },   // 非检定：(8 + 力量 2) × 2 = 20，贴首领上限
      settle: { label: '衡定', dmg: 12, target: 'one', block: 12, str: 1 },
    },
    // 天秤盘（第二幕_v1 §3.5 的变体【暂定·待制作人确认】：设计包按费用 0/1/2 · 1/2/3 分盘，但现卡池 3 费只有 1 张、0 费 3 张，右盘几乎点不满，
    // 改成按牌的类型分盘）：左盘「日」= 3 颗攻击牌星位；右盘「夜」= 3 颗非攻击牌星位（技能 / 伏星 / 能力）；秤心 = 左右内侧各一颗 + 引爆。
    // 左盘 / 右盘：下一次天平倾覆减半；秤心：两人各 6 格挡；同一回合左右两盘都成立 = 摆平：第二盘不受每回合 1 次限制，压制叠到 2 层（倾覆 ×0.25），
    // 算 2 个星座。第 2 个星座解锁「天平归零」。
    constellation: {
      id: 'hengScale', name: '天秤星盘',
      slots: [
        { id: 'l0', label: '攻', match: { type: 'attack' }, x: -0.98, y: 0.12 },
        { id: 'l1', label: '攻', match: { type: 'attack' }, x: -0.72, y: 0.36 },
        { id: 'l2', label: '攻', match: { type: 'attack' }, x: -0.46, y: 0.12 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: -0.62 },
        { id: 'r1', label: '技', match: { notType: 'attack' }, x: 0.46, y: 0.12 },
        { id: 'r2', label: '技', match: { notType: 'attack' }, x: 0.72, y: 0.36 },
        { id: 'r3', label: '技', match: { notType: 'attack' }, x: 0.98, y: 0.12 },
      ],
      shapes: [
        { id: 'left', name: '左盘 · 日', slots: ['l0', 'l1', 'l2'], fx: { suppress: 1 }, text: '下一次天平倾覆减半' },
        { id: 'right', name: '右盘 · 夜', slots: ['r1', 'r2', 'r3'], fx: { suppress: 1 }, text: '下一次天平倾覆减半' },
        { id: 'heart', name: '秤心', slots: ['l2', 'c', 'r1'], fx: { blockBoth: 6 }, text: '两人各获得 6 格挡' },
      ],
      perTurn: 1, twins: [['left', 'right']], suppressCap: 2, keep: 1,
      combo: { id: 'hengZero', name: '天平归零', cost: 1, clearBlock: true, clearStr: true,
        text: '两人的光落进两只秤盘：清掉合衡的全部格挡和力量，再造成合衡最大生命 {pct} 的伤害' },
    },
  }),

  // —— 第二幕首领轮换 · 守门者·环暮（晨昏蛇；第二幕_v1 §3.6.1；第二幕首领岗 2026-11-21）——
  // 昼夜两面：昼面朝向一名角色（e.day：开场按公平点名定），每个敌方回合结束时两人互换（status day，界面画成该角色的识别色圆点）。
  // 昼鳞（dayScale，engine.dealDamage）：朝昼面的那名角色对它的攻击伤害每段 −30%（dayScale 70，向下取整；设计包初稿 −50%，校准后改，见待确认清单），
  //   刻印 / 灼烧 / 合体技照常；连星「晨昏线」本回合解除（dayOff）。
  // 校准（第二幕首领岗 2026-11-21，模拟链 --act 2 --from，dev/第二幕首领_落地_v1.md）：生命 214 / 179 → 205 / 171（−4%），各招 +1~2；−50% 时不配合局首领 16–17 回合、差 43。
  // ✦ 日落之咬：出手前的那个玩家回合，朝夜面的人对它打出 ≥ 3 层的引爆 → 减半（nightDet，halveIfFlag；onDet 钩子记）。
  // 阶段二「衔尾环」开星位盘「晨昏环」：外圈标签每个敌方回合顺时针转一格（rotate）。
  huanmu: E({
    key: 'huanmu', name: '守门者·环暮', hp: [205, 205], boss: true, strCap: 2, growth: true, dayScale: 70, passives: ['dayNight', 'dayScale'],   // dayScale = 昼面的人攻击伤害保留的百分比
    phase2: { hp: 171, loop: ['erode', 'twinBite', 'shed', 'ouro'] },
    init(e, H) { e.day = H.pickFair(e); e.dayOff = 0; e.nightDet = 0; },
    // 夜面的人（不是 e.day 的那位）对它打出 ≥ 3 层的引爆：本回合记下（日落之咬减半，意图当场改成减半后的数）
    onDet(e, pid, n, H) { if (n >= 3 && pid !== e.day && H.S.phase === 'player' && !e.nightDet) H.setStatus(e, 'nightDet', 1, pid); },
    // 敌方回合结束：昼夜互换（下一轮意图按新朝向点名）；晨昏线 / 日落减半只管一个回合
    endTurn(e, H) {
      const q = H.players().find((p) => p.id !== e.day);
      if (q) H.setStatus(e, 'day', q.id, e.id);
      if (e.dayOff) H.setStatus(e, 'dayOff', 0, null);
      if (e.nightDet) H.setStatus(e, 'nightDet', 0, null);
    },
    onConstForm(e, sh, H) { if (sh.fx && sh.fx.dayOff && !e.dayOff) H.setStatus(e, 'dayOff', 1, null); },
    loop: ['dayBite', 'nightCoil', 'scales', 'sunset'],
    moves: {
      // 阶段一「盘踞」
      dayBite:   { label: '昼噬', dmg: 18, target: 'day', extra: ['dayFace'] },
      nightCoil: { label: '夜缠', dmg: 11, target: 'night', clogT: 1, extra: ['nightFace'] },
      scales:    { label: '盘鳞', dmg: 8, target: 'all', block: 14 },
      sunset:    { label: '日落之咬', dmg: 54, target: 'day', charged: true, halveIfFlag: 'nightDet', extra: ['dayFace', 'sunsetHalf'] },   // 11.29 #9 ✦ 高额机制大招（夜面 ≥3 引爆减半，可打断）
      awaken:    { label: '首尾相衔', kind: 'special' },   // 转阶段（喘息回合：不攻击）
      // 阶段二「衔尾环」
      erode:    { label: '环蚀', dmg: 17, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      twinBite: { label: '双首咬', dmg: 8, hits: 2, target: 'one' },   // 非检定：(8 + 力量 2) × 2 = 20
      shed:     { label: '蜕鳞', dmg: 13, target: 'one', block: 12, str: 1 },
      ouro:     { label: '衔尾', dmg: 42, target: 'one', clogT: 1, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 星位盘「晨昏环」：外圈 o1–o6（顺时针，从左）= 1 费 / 2 费 / 攻击 / 1 费 / 2 费 / 非攻击，中心 = 引爆；外圈每个敌方回合顺时针转一格。
    // ★昼弧 o1–o3、★夜弧 o4–o6（不过引爆位：下一次环蚀减半）；晨昏线 o1 + 中心 + o4（本回合昼鳞失效）。第 2 个连星解锁「晨昏归位」（两人各付 1 能量）。
    constellation: {
      id: 'duskRing', name: '晨昏环', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '攻', match: { type: 'attack' }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '1', match: { cost: 1 }, x: 1, y: 0 },
        { id: 'o5', label: '2', match: { cost: 2 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '技', match: { notType: 'attack' }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      rotate: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'],
      shapes: [
        { id: 'dayArc', name: '昼弧', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1 }, text: '下一次环蚀减半' },
        { id: 'nightArc', name: '夜弧', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1 }, text: '下一次环蚀减半' },
        { id: 'duskLine', name: '晨昏线', slots: ['o1', 'c', 'o4'], fx: { dayOff: true }, text: '本回合昼鳞失效（昼面也打满）' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'duskHome', name: '晨昏归位', cost: 1, clearBlock: true, clearStr: true,
        text: '一青一琥珀两道光沿蛇环相向而行、在门前合拢：清掉环暮的格挡和力量，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // —— 第二幕首领轮换 · 守门者·千灯（灯火巨像；第二幕_v1 §3.6.2；第二幕首领岗 2026-11-21）——
  // 灯数（status lamps）：开场 8 盏、上限 8；每个招式按灯数加伤（dmgFn，意图上的数已算好）；每个敌方回合结束自己点亮 1 盏。
  // 熄灯：任何一次对它造成 ≥ LAMP_AT 的攻击伤害（一段攻击；引爆加成并在第一段里，所以"一次引爆连同牌面伤害"天然算一次）熄 1 盏，每张牌至多熄 1 盏
  // （onHit 按"回合 + 出牌人 + 第几张牌"去重）。转阶段「灯落」：灯数改为 4、上限 4（onPhase）。阶段二星位盘「灯阵盘」：连星熄灯，经过引爆位的「灯芯」添油（熄 2 盏）。
  // 校准（第二幕首领岗 2026-11-21）：生命 214 / 179 → 235 / 197（+10%，总 605、合体技 60），各招基础 +1~2。熄灯让它越打越弱（模拟每场熄约 16 盏），
  //   同档要多一点生命；只加伤害不加生命时不配合组掉得最快（差 49），见 dev/第二幕首领_落地_v1.md。
  // 复标（第二幕首领岗 2026-11-21 晚，卡池扩充岗报：comboAt[2] = 3 + v1.5.1 卡后固定千灯 激进 76–82 / 33–35、差约 46）：
  //   首领门口快照（a1_s1 种子 11，work/act2_boss/bossgate.mjs，配合 / 不配合首领战胜率）衡 88 / 50、环暮 87 / 52、千灯 82 / 46 →
  //   熄灯阈值 12 → 10（不配合不靠引爆也常能熄灯）+ 生命 −2%（230 / 193）→ 88 / 52
  qiandeng: E({
    key: 'qiandeng', name: '守门者·千灯', hp: [230, 230], boss: true, strCap: 2, growth: true, passives: ['lamps', 'douse'], lampAt: LAMP_AT,
    phase2: { hp: 193, loop: ['tide', 'coreStab', 'pyre', 'blaze'] },
    init(e) { e.lamps = LAMP_CAP[1]; e.douseKey = ''; },
    onHit(e, d, u, H, src) {
      const p = src ? H.S.players[src] : null;
      if (!p || d < ENEMIES.qiandeng.lampAt || !(e.lamps > 0)) return;
      const k = H.S.turn + ':' + src + ':' + p.played;   // 同一张牌（含重放）只熄 1 盏
      if (e.douseKey === k) return;
      e.douseKey = k;
      H.setStatus(e, 'lamps', e.lamps - 1, src);
    },
    endTurn(e, H) { const cap = LAMP_CAP[e.phase === 2 ? 2 : 1]; if (e.lamps < cap) H.setStatus(e, 'lamps', e.lamps + 1, e.id); },
    onPhase(e, H) { H.setStatus(e, 'lamps', LAMP_CAP[2], null); },   // 灯落：外层的灯熄灭剥落，灯芯留 4 盏
    onConstForm(e, sh, H) { const n = sh.fx && sh.fx.douse; if (n && e.lamps > 0) H.setStatus(e, 'lamps', Math.max(0, e.lamps - n), null); },
    onCombo(e, H) { if (e.lamps > 0) H.setStatus(e, 'lamps', 0, null); },   // 万家灯火：熄灭全部灯
    loop: ['fist', 'rain', 'kindle', 'bright'],
    moves: {
      // 阶段一「万灯」
      fist:   { label: '灯火拳', dmg: 10, target: 'one', dmgFn: lampDmg('fist', 1), extra: ['lamps'] },
      rain:   { label: '灯雨', dmg: 5, target: 'all', dmgFn: lampDmg('rain', 1), extra: ['lamps'] },
      kindle: { label: '添灯', kind: 'buff', block: 12, extra: ['kindle'], custom(e, H) { const cap = LAMP_CAP[e.phase === 2 ? 2 : 1]; if (e.lamps < cap) H.setStatus(e, 'lamps', Math.min(cap, e.lamps + 2), e.id); } },
      bright: { label: '万灯齐明', dmg: 26, target: 'one', charged: true, dmgFn: lampDmg('bright', 4), extra: ['lamps'] },   // 11.29 #9 ✦ 26 + 4×灯数（满灯 58 + 力量 2 = 60；熄灯降伤，可打断）
      awaken: { label: '灯落', kind: 'special' },
      // 阶段二「灯芯」
      tide:     { label: '焰潮', dmg: 14, target: 'all', halveIfSuppressed: true, dmgFn: lampDmg('tide', 1), extra: ['constHalf', 'lamps'] },
      coreStab: { label: '灯芯刺', dmg: 6, hits: 2, target: 'one', dmgFn: lampDmg('coreStab', 0.5), extra: ['lamps'] },   // 多段：每段加灯数的一半。满 4 盏 + 力量 2 = 10 × 2 = 20
      pyre:     { label: '焚身', dmg: 12, target: 'one', block: 12, str: 1, dmgFn: lampDmg('pyre', 1), extra: ['lamps'] },
      blaze:    { label: '炽芯', dmg: 40, target: 'one', weakT: 1, charged: true, dmgFn: lampDmg('blaze', 2), extra: ['lamps'] },   // 11.29 #9 阶段二检定高伤（满 4 灯 48 + 力量 2 = 50，可打断）
    },
    // 星位盘「灯阵盘」：外圈 o1–o6 = 1 费 / 2 费 / 攻击 / 1 费 / 2 费 / 非攻击，中心 = 引爆。★灯笼 o1–o3、★灯架 o4–o6（熄 1 盏 + 下一次焰潮减半）；
    // 灯芯 o2 + 中心 + o5（经过引爆位 = 添油：熄 2 盏）。第 2 个连星解锁「万家灯火」（两人各付 1 能量）。
    constellation: {
      id: 'lampArray', name: '灯阵盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '攻', match: { type: 'attack' }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '1', match: { cost: 1 }, x: 1, y: 0 },
        { id: 'o5', label: '2', match: { cost: 2 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '技', match: { notType: 'attack' }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      shapes: [
        { id: 'lantern', name: '灯笼', slots: ['o1', 'o2', 'o3'], fx: { suppress: 1, douse: 1 }, text: '熄灭 1 盏灯，下一次焰潮减半' },
        { id: 'rack', name: '灯架', slots: ['o4', 'o5', 'o6'], fx: { suppress: 1, douse: 1 }, text: '熄灭 1 盏灯，下一次焰潮减半' },
        { id: 'wick', name: '灯芯', slots: ['o2', 'c', 'o5'], fx: { douse: 2 }, text: '添油：熄灭 2 盏灯' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'cityLights', name: '万家灯火', cost: 1,
        text: '巨像的灯一齐飞回城里：熄灭全部灯，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // ======================= 第三幕首领轮换（第三幕_v1 §3.4–§3.6；数值框架 §8；第二幕首领岗 2026-11-21）=======================
  // 三位同档：阶段一 271 / 阶段二 243（× hpMult 1.4 = 379 / 340），上限首领 28、蓄力 36；合体技比例 / 解锁数按幕取（RULES.comboPct[3] / comboAt[3]）。

  // —— 守门者·缄（B3）：阶段一 冰封之躯 + 3 片冰甲（部件 30，不乘）：每片存活 → 本体敌方回合末 +5 格挡；✦ 渊寒出手时冰甲全碎 → 减半。
  //    霜环：全体 + 给"被它点名次数较多的那人"塞 1 张冻伤（状态牌，进弃牌堆）。阶段二 渊心 + 暗星盘（看不见的星位要被照亮；亮星冻住到下下个敌方回合）。
  jian: E({
    key: 'jian', name: '守门者·缄', hp: [271, 271], boss: true, strCap: 2, growth: true, passives: ['iceArmor', 'darkBoard'],
    phase2: { hp: 243, loop: ['abyssTide', 'lureChain', 'silence', 'devourLight'] },
    init(e, H) { e.calls = { p1: 0, p2: 0 }; for (let i = 0; i < ACT3.armorMax; i++) H.spawn('iceArmor', { owner: e.id }); },
    endTurn(e, H) { if (e.phase !== 2) H.addBlock(e, ACT3.armorBlock * armorsOf(H.S, e).length, e.id, 'passive'); },
    onPhase(e, H) { for (const a of armorsOf(H.S, e)) H.kill(a); },   // 冰壳碎裂：冰甲一起碎掉
    onDeath(e, H) { for (const a of armorsOf(H.S, e)) H.kill(a); },
    loop: ['glacier', 'frostRing', 'reforge', 'abyssCold'],
    moves: {
      // 阶段一「冰封之躯」
      glacier:   { label: '冰川压', dmg: 22, target: 'one', custom(e) { if (e.tgt) e.calls[e.tgt]++; } },
      frostRing: { label: '霜环', dmg: 12, target: 'all', extra: ['frostbiteTo'], custom(e, H) {
        const al = H.players().filter((p) => !p.down);
        if (!al.length) return;
        const t = al.length === 1 ? al[0] : e.calls[al[0].id] !== e.calls[al[1].id] ? (e.calls[al[0].id] > e.calls[al[1].id] ? al[0] : al[1]) : (al[0].hp / al[0].maxHp <= al[1].hp / al[1].maxHp ? al[0] : al[1]);
        H.addStatusCard(t, 'frostbite', e.id);   // 状态牌接口（多幕框架岗）：进弃牌堆，每人每敌方回合 ≤ 1 张，超出改 3 伤
      } },
      reforge:   { label: '重铸', dmg: 10, target: 'one', block: 12, extra: ['reforge'], custom(e, H) { if (e.tgt) e.calls[e.tgt]++; if (armorsOf(H.S, e).length < ACT3.armorMax) H.spawn('iceArmor', { owner: e.id }); } },
      abyssCold: { label: '渊寒', dmg: 56, target: 'one', charged: true, extra: ['armorHalf'],
        dmgFn(e, S) { const d = ENEMIES.jian.moves.abyssCold.dmg; return armorsOf(S, e).length ? d : Math.floor(d / 2); },
        custom(e) { if (e.tgt) e.calls[e.tgt]++; } },   // 11.29 #9 ✦ 高额机制大招（冰甲全碎减半，可打断）
      awaken:    { label: '冰壳碎裂', kind: 'special' },
      // 阶段二「渊心」
      abyssTide:   { label: '深渊潮', dmg: 17, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      lureChain:   { label: '荧光锁链', dmg: 11, hits: 2, target: 'one' },
      silence:     { label: '沉默', dmg: 12, target: 'one', block: 14, str: 1 },
      devourLight: { label: '噬光', dmg: 46, target: 'one', clogT: 1, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 暗星盘：外圈 o1–o6（顺时针，从左）= 1 / 2 / 1 / 2 / 1 / 2 费，中心 = 引爆。黑暗：开局只看得见中心，某颗星亮起后它相邻的星位才显形（只影响显示，规则照常）；
    // 冻住的星：亮星保留到下下个敌方回合（keep 2）。连星：冰棱 中心 + o1 + o2（下一次深渊潮减半）；渊线 o3 + 中心 + o6（渊心受 12 直接伤害）；★双鱼 o1 + o2 + o4 + o5（两人各抽 1）。
    constellation: {
      id: 'darkBoard', name: '暗星盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '1', match: { cost: 1 }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '2', match: { cost: 2 }, x: 1, y: 0 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      dark: { start: ['c'], adj: { c: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'], o1: ['o2', 'o6', 'c'], o2: ['o1', 'o3', 'c'], o3: ['o2', 'o4', 'c'], o4: ['o3', 'o5', 'c'], o5: ['o4', 'o6', 'c'], o6: ['o5', 'o1', 'c'] } },
      shapes: [
        { id: 'icicle', name: '冰棱', slots: ['o1', 'c', 'o2'], fx: { suppress: 1 }, text: '下一次深渊潮减半' },
        { id: 'abyssLine', name: '渊线', slots: ['o3', 'c', 'o6'], fx: { dmg: 12 }, text: '渊心受 12 直接伤害' },
        { id: 'twinFish', name: '双鱼', slots: ['o1', 'o2', 'o4', 'o5'], fx: { drawBoth: 1 }, text: '两人各抽 1 张' },
      ],
      perTurn: 1, suppressCap: 1, keep: 2,
      combo: { id: 'breakIce', name: '破冰', cost: 1, clearStr: true, text: '两道光射进冰下的门：清除渊心的力量，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),
  // 冰甲 30 → 27（第三幕首领岗 2026-11-21 同档：首领门口快照 缄 90 / 41，不配合清不动 3 片甲 + 每回合 15 格挡 → 27 时 93 / 48，与千须 94 / 50、霜冠 90 / 54 同档）
  iceArmor: E({ key: 'iceArmor', name: '冰甲', hp: [27, 27], part: true, passives: ['iceArmor'] }),   // 缄的部件：不出手；每片存活 → 本体回合末 +5 格挡

  // —— 守门者·千须（B3b）：拖拽（每人 0–3 层，常驻显示）。到 3 层 → 下一轮意图换成 ✦ 吞噬 → 这个人（提前一整回合可见，吞噬后清零）。
  //    拉回来：搭档每给被拖拽者一次格挡（卡牌 / 伏星 / 遗物 / 星魂之助都算）→ 拖拽 −1（每回合至多 −2；钩子 onPlayerBlock）。阶段二 深喉 + 潮汐盘（各点两颗）。
  qianxu: E({
    // 同档校准（第三幕首领岗 2026-11-21，首领门口快照 work/act2_boss/bossgate.mjs）：设计包 271 / 243、缠须 12 / 潮涌 9 / 须鞭 7×2 时首领战胜率 配合 100 / 不配合 72（缄 88 / 45），
    // 阶段一单回合平均只有 11（缄、霜冠约 19：拖拽 / 吞噬被"给格挡"化解得很干净）→ 生命 +8%（292 / 262，最终 409 / 367）、缠须 15、潮涌 11、须鞭 9×2 → 94 / 49
    key: 'qianxu', name: '守门者·千须', hp: [292, 292], boss: true, strCap: 2, growth: true, passives: ['drag', 'pullBack'],
    phase2: { hp: 262, loop: ['tideBlast', 'suck', 'closeThroat', 'dragIn'] },
    init(e, H) { for (const p of H.players()) { p.drag = 0; p.dragPull = 0; } },
    // 有人拖拽满 3 → 这一轮换成吞噬，锁定那个人（多人满时取生命比例低的）
    pickMove(e, H) {
      const full = H.players().filter((p) => !p.down && p.drag >= ACT3.dragCap).sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
      if (full.length) { if (e.lock !== full[0].id) H.setStatus(e, 'lock', full[0].id, e.id); return 'devour'; }
      if (e.lock) H.setStatus(e, 'lock', null, null);
      return null;
    },
    onPlayerBlock(e, u, n, src, H) {
      if (!(src === 'p1' || src === 'p2') || src === u.id || !(u.drag > 0) || (u.dragPull || 0) >= ACT3.pullCap) return;
      u.dragPull = (u.dragPull || 0) + 1;
      H.setStatus(u, 'drag', u.drag - 1, src);
    },
    endTurn(e, H) { for (const p of H.players()) p.dragPull = 0; },   // "每回合至多 −2"：一个己方回合 + 随后的敌方回合算一轮
    onConstForm(e, sh, H) { if (sh.fx && sh.fx.clearDrag) for (const p of H.players()) if (p.drag) H.setStatus(p, 'drag', 0, null); },
    onCombo(e, H) { for (const p of H.players()) if (p.drag) H.setStatus(p, 'drag', 0, null); },
    loop: ['tangle', 'surge', 'reel', 'lash'],
    moves: {
      // 阶段一「须林」
      tangle: { label: '缠须', dmg: 15, target: 'one', extra: ['dragPlus'], custom(e, H) { addDrag(H, H.S.players[e.tgt], 1, e.id); } },
      surge:  { label: '潮涌', dmg: 11, target: 'all' },
      reel:   { label: '收须', kind: 'debuff', block: 16, extra: ['dragPlus'], custom(e, H) {
        const ps = H.players().filter((p) => !p.down).sort((a, b) => (b.drag - a.drag) || (a.hp / a.maxHp - b.hp / b.maxHp));
        if (ps[0]) addDrag(H, ps[0], 1, e.id);
      } },
      lash:   { label: '须鞭', dmg: 9, hits: 2, target: 'one' },
      devour: { label: '吞噬', dmg: 56, target: 'locked', charged: true, extra: ['devour'], custom(e, H) { const p = H.S.players[e.lock]; if (p && p.drag) H.setStatus(p, 'drag', 0, e.id); } },   // 11.29 #9 ✦ 高额拖拽机制惩罚（搭档给格挡可避免满层，可打断）
      awaken: { label: '深喉张开', kind: 'special' },
      // 阶段二「深喉」
      // 阶段二 17 / 11×2 / 22 → 16 / 12×2 / 25（第三幕最终普通 / 精英后的首领门口快照：配合 97 / 不配合 56，潮汐盘 keep 2 让配合组的潮起 / 潮落几乎回回压住
      // 潮汐冲击；伤害从"能被减半的全体"挪一点到单体 → 93 / 51）
      tideBlast:   { label: '潮汐冲击', dmg: 16, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      suck:        { label: '吸噬', dmg: 12, hits: 2, target: 'one' },   // 12 × 2 + 力量 2 = 28 = 上限
      closeThroat: { label: '闭喉', dmg: 12, target: 'one', block: 14, str: 1 },
      dragIn:      { label: '拖入', dmg: 46, target: 'one', charged: true, extra: ['dragPlus'], custom(e, H) { addDrag(H, H.S.players[e.tgt], 1, e.id); } },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 潮汐盘：外圈 1 / 2 / 1 / 2 / 1 / 2 费 + 中心引爆；各点两颗（mode each2：两种颜色各至少 2 颗才成立）。
    // 潮起 o1 o2 o3 + 中心、潮落 o4 o5 o6 + 中心（下一次潮汐冲击减半）；★漩涡 o1 o3 o4 o6（两人的拖拽清零）。
    constellation: {
      id: 'tideBoard', name: '潮汐盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '1', match: { cost: 1 }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '2', match: { cost: 2 }, x: 1, y: 0 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      shapes: [
        { id: 'tideRise', name: '潮起', slots: ['o1', 'o2', 'o3', 'c'], mode: 'each2', fx: { suppress: 1 }, text: '下一次潮汐冲击减半' },
        { id: 'tideFall', name: '潮落', slots: ['o4', 'o5', 'o6', 'c'], mode: 'each2', fx: { suppress: 1 }, text: '下一次潮汐冲击减半' },
        { id: 'whirl', name: '漩涡', slots: ['o1', 'o3', 'o4', 'o6'], mode: 'each2', fx: { clearDrag: true }, text: '两人的拖拽清零' },
      ],
      // keep 2（潮水两拍，设计包没写，第三幕首领岗 2026-11-21 定）：4 星各点两颗要 6 费（两人整回合的能量），keep 1 时 ★漩涡几乎连不出
      // （模拟：不配合 0.00 个 / 场 → keep 2 时 1.27），违反"每张盘至少一个不配合也连得出的 ★"；三位首领一局只遇一位，和缄的"冻住的星"不撞
      perTurn: 1, suppressCap: 1, keep: 2,
      combo: { id: 'severTendril', name: '断须', cost: 1, text: '两道光斩断缠在两人身上的触须：拖拽清零，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),

  // —— 守门者·霜冠（B3c）：前人副官霍克 + 冰狼雪牙（部件 55（设计包 45），不乘；被打倒后 3 个敌方回合重新凝结）。敌人自己"刻霜痕 + 引爆"：
  //    霜痕 = 玩家身上的状态（0–3），霍克的霜刃刻 +2；每个己方回合开始前减半；雪牙引爆霜痕最多的那人：层数 × 4 并清空（不足 2 层改撕咬）。
  //    雪牙的引爆在意图阶段就定好对象和"预计层数"（算上霍克这一轮还没出手的霜刃），出手时按实际层数结算（只会更低，R1）。
  //    霍克出 ✦ 极夜那一轮雪牙固定嚎叫；雪牙不在场时极夜减半。阶段二 冰冠解冻 + 誓约盘（交替）。
  hawk3: E({
    key: 'hawk3', name: '霜冠·霍克', hp: [271, 271], boss: true, strCap: 2, growth: true, passives: ['frostMark', 'fangPair'],
    phase2: { hp: 243, loop: ['coldWave', 'spearDance', 'iceCrown', 'forsake'] },
    init(e, H) { e.fangT = 0; for (const p of H.players()) p.frost = 0; H.spawn('snowfang', { owner: e.id }); },
    endTurn(e, H) {
      for (const p of H.players()) if (p.frost) H.setStatus(p, 'frost', Math.floor(p.frost / 2), null);   // 霜痕在己方回合开始前减半
      if (e.phase === 2) return;
      if (fangOf(H.S, e)) { e.fangT = 0; return; }
      e.fangT++;
      if (e.fangT >= ACT3.fangRegrow) { e.fangT = 0; H.spawn('snowfang', { owner: e.id }); }   // 雪牙重新凝结（这一轮就有意图）
    },
    onPhase(e, H) { const f = fangOf(H.S, e); if (f) H.kill(f); for (const p of H.players()) if (p.frost) H.setStatus(p, 'frost', 0, null); },   // 冰冠解冻：雪牙消散、霜痕清零
    onDeath(e, H) { const f = fangOf(H.S, e); if (f) H.kill(f); },
    onConstForm(e, sh, H) { if (sh.fx && sh.fx.stripBlock) H.clearBlock(e); },
    loop: ['frostBlade', 'iceShield', 'frostBlade', 'polarNight'],
    moves: {
      // 阶段一「冰封誓约」
      frostBlade: { label: '霜刃', dmg: 16, target: 'one', frost: 2, extra: ['frostPlus'], custom(e, H) { addFrost(H, H.S.players[e.tgt], ENEMIES.hawk3.moves.frostBlade.frost, e.id); } },
      iceShield:  { label: '冰盾', dmg: 6, target: 'all', block: 16 },
      polarNight: { label: '极夜', dmg: 56, target: 'one', charged: true, extra: ['fangHalf'],
        dmgFn(e, S) { const d = ENEMIES.hawk3.moves.polarNight.dmg; return fangOf(S, e) ? d : Math.floor(d / 2); } },   // 11.29 #9 ✦ 高额机制大招（雪牙不在场减半，可打断）
      awaken:     { label: '冰冠解冻', kind: 'special' },
      // 阶段二「冰冠解冻」
      coldWave:   { label: '寒潮', dmg: 17, target: 'all', halveIfSuppressed: true, extra: ['constHalf'] },
      spearDance: { label: '枪舞', dmg: 11, hits: 2, target: 'one' },
      iceCrown:   { label: '冰冠', dmg: 12, target: 'one', block: 14, str: 1 },
      forsake:    { label: '断念', dmg: 46, target: 'one', clogT: 1, charged: true },   // 11.29 #9 阶段二检定高伤（可打断）
    },
    // 誓约盘：外圈 1 / 2 / 1 / 2 / 1 / 2 费 + 中心引爆；交替（mode alt：3 颗一线，中间颜色和两端不同、两端同色）。
    // ★冰弧 o1 — o2 — o3、誓约之线 o1 — 中心 — o4（下一次寒潮减半）；枪线 o2 — 中心 — o5（霍克失去全部格挡）。
    constellation: {
      id: 'oathBoard', name: '誓约盘', phase: 2,
      slots: [
        { id: 'o1', label: '1', match: { cost: 1 }, x: -1, y: 0 },
        { id: 'o2', label: '2', match: { cost: 2 }, x: -0.5, y: -0.72 },
        { id: 'o3', label: '1', match: { cost: 1 }, x: 0.5, y: -0.72 },
        { id: 'o4', label: '2', match: { cost: 2 }, x: 1, y: 0 },
        { id: 'o5', label: '1', match: { cost: 1 }, x: 0.5, y: 0.62 },
        { id: 'o6', label: '2', match: { cost: 2 }, x: -0.5, y: 0.62 },
        { id: 'c', label: '爆', match: { det: true }, x: 0, y: 0 },
      ],
      shapes: [
        { id: 'iceArc', name: '冰弧', slots: ['o1', 'o2', 'o3'], mode: 'alt', fx: { suppress: 1 }, text: '下一次寒潮减半' },
        { id: 'oathLine', name: '誓约之线', slots: ['o1', 'c', 'o4'], mode: 'alt', fx: { suppress: 1 }, text: '下一次寒潮减半' },
        { id: 'spearLine', name: '枪线', slots: ['o2', 'c', 'o5'], mode: 'alt', fx: { stripBlock: true }, text: '霍克失去全部格挡' },
      ],
      perTurn: 1, suppressCap: 1, keep: 1,
      combo: { id: 'oldOath', name: '旧日誓约', cost: 1, clearStr: true, text: '两人交替的光沿三条线汇进门：清除霍克的力量，造成阶段二最大生命 {pct} 的伤害' },
    },
  }),
  // 冰狼雪牙（霜冠的部件，不乘 hpMult）：撕咬 → 引爆霜痕 → 嚎叫（霍克出 ✦ 的那一轮固定嚎叫）；引爆锁定"预计霜痕最多"的人，不足 2 层改撕咬
  snowfang: E({
    // 同档校准（第三幕首领岗 2026-11-21）：设计包雪牙 45、霜刃 14 时首领战胜率 配合 93 / 不配合 68（雪牙一场被打倒 2 次以上，极夜常年减半）→ 雪牙 55、霜刃 16（+ 引爆 12 = 28 = 上限）→ 88 / 52
    key: 'snowfang', name: '冰狼雪牙', hp: [55, 55], part: true, passives: ['fangPair'],
    loop: ['bite', 'burst', 'howl'],
    pickMove(e, H) {
      const S = H.S, hk = hawkOf(S, e), id = ENEMIES.snowfang.loop[e.step % 3];
      let pick = null;
      if (hk && hk.intentId === 'polarNight') pick = 'howl';
      else if (id === 'burst') {
        const al = H.players().filter((p) => !p.down).map((p) => ({ p, f: frostProj(S, p.id, e, true) })).sort((a, b) => (b.f - a.f) || (a.p.hp / a.p.maxHp - b.p.hp / b.p.maxHp));
        if (al.length && al[0].f >= ACT3.frostBurstMin) { if (e.lock !== al[0].p.id) H.setStatus(e, 'lock', al[0].p.id, e.id); return 'burst'; }
        pick = 'bite';
      }
      if (e.lock) H.setStatus(e, 'lock', null, null);
      return pick;
    },
    moves: {
      bite:  { label: '撕咬', dmg: 6, target: 'one' },
      burst: { label: '引爆霜痕', dmg: 4, target: 'locked', extra: ['frostBurst'],
        dmgFn(e, S) { return e.lock ? ACT3.frostPer * frostProj(S, e.lock, e) : 0; },
        custom(e, H) { const p = H.S.players[e.lock]; if (p && p.frost) H.setStatus(p, 'frost', 0, e.id); } },
      howl:  { label: '嚎叫', kind: 'buff', extra: ['howl'], custom(e, H) { const hk = hawkOf(H.S, e); if (hk) H.addBlock(hk, 8, e.id, 'enemy'); } },
    },
  }),

  // 【仅模拟】--dummy 测全队全力输出
  // ======================= 第二幕 · 暮阶星：普通 7 + 精英 3 + 部件 1（第二幕_v1 §3；数值框架 §8；玩法系统 2026-11-21） =======================
  // 生命写基础值 = 最终 ÷ hpMult 1.4（部件不乘）；上限按 RULES.actCaps[2]（普通 14 / 精英 18，蓄力 22；首领 20，蓄力 26）。检定招走蓄力上限。
  emberMoth: E({
    key: 'emberMoth', name: '灯烬蛾', hp: [44, 47], passives: ['swarm'],
    loop: ['pounce', 'dust', 'veil'],
    moves: {
      // 群舞：每只其他存活的灯烬蛾让扑击 +1（3 只时 9）
      pounce: { label: '扑击', dmg: 7, target: 'one', dmgFn(e, S) { return 7 + S.enemies.filter((x) => x.alive && x !== e && familyOf(ENEMIES, x.key) === 'emberMoth').length; } },   // 同族（含灰翅亚种）
      dust:   { label: '磷粉', dmg: 5, weakT: 1, target: 'one' },
      veil:   { label: '翅幕', block: 7 },
    },
  }),
  lanternSprite: E({
    key: 'lanternSprite', name: '灯笼精', hp: [42, 46], strCap: 4, growth: true, passives: ['burstLamp'],
    loop: ['flame', 'drift', 'blaze'],
    moves: {
      flame: { label: '灯焰', dmg: 6, target: 'one' },   // 晒背封顶力量 4、或点灯 +4：与枪阵 4 同回合 = 14
      drift: { label: '漂移', block: 7 },
      blaze: { label: '炽燃', str: 2 },
    },
    // 爆灯：死亡时两名存活角色各受 4（可格挡；不是攻击；不会因此倒下）
    onDeath(e, H) { for (const p of H.players()) if (!p.down) H.hurtPlayer(p, 4, { blockable: true, src: e.id, cause: 'burstLamp' }); },
  }),
  lampAcolyte: E({
    key: 'lampAcolyte', name: '持灯学徒', hp: [57, 61], passives: ['lampLit'],
    loop: ['light', 'stab', 'screen'],
    moves: {
      // 点灯：给本回合预计伤害最高（还没出手）的友方下一次出招 +4（显示在对方意图上），自身 6 格挡
      light: { label: '点灯', kind: 'buff', block: 6, extra: ['lampLit'], custom(e, H) {
        const S = H.S, al = S.enemies.filter((x) => x.alive && x !== e && !x.part);
        const score = (x) => (x.intent && !x.acted && x.intent.dmg ? x.intent.dmg * (x.intent.hits || 1) * (x.intent.target === 'both' ? 2 : 1) : 0);
        let best = null; for (const x of al) if (!best || score(x) > score(best)) best = x;
        if (best) H.setStatus(best, 'nextPlus', Math.max(best.nextPlus || 0, 4), e.id);
      } },
      stab:   { label: '灯刺', dmg: 6, target: 'one' },   // 与被点灯的枪阵（4 + 4）打同一人 = 14
      screen: { label: '灯幕', kind: 'defend', block: 6, custom(e, H) { for (const x of H.S.enemies) if (x.alive && x !== e) H.addBlock(x, 6, e.id, 'enemy'); } },
    },
  }),
  sandRay: E({
    key: 'sandRay', name: '沙脊鳐', hp: [65, 70],
    loop: ['skim', 'sandveil', 'burrow'],
    moves: {
      skim:     { label: '掠击', dmg: 9, target: 'one', fixed: true },   // 直取：挺身 / 援护拉不走。与沙幕 5 打同一人 = 14
      sandveil: { label: '沙幕', dmg: 5, weakT: 1, target: 'one' },   // 点名 + 虚弱（两只鳐同回合横扫会超比例，所以不是全体）
      burrow:   { label: '潜沙', block: 12 },
    },
  }),
  stepLizard: E({
    key: 'stepLizard', name: '砂阶蜥', hp: [67, 72], strCap: 4, growth: true, passives: ['basking'],
    init(e) { e.sunHit = 0; },
    // 晒背封顶 +4。撕咬 / 猛扑 6：两只各打一人时 10；与枪阵 4 打同一人时 6 + 4 + 4 = 14。
    loop: ['bite', 'coil', 'maul'],
    moves: {
      bite: { label: '撕咬', dmg: 6, target: 'one' },
      coil: { label: '蜷伏', block: 9 },
      maul: { label: '猛扑', dmg: 6, target: 'one' },
    },
    // 晒背：上一个玩家回合没受到未被格挡的攻击伤害 → 敌方回合末 +2 力量（封顶 4）
    onHit(e, d, u) { if (u > 0) e.sunHit = 1; },
    endTurn(e, H) { if (!e.sunHit) H.setStatus(e, 'str', Math.min(e.str + 2, 4), e.id); e.sunHit = 0; },
  }),
  ballista: E({
    key: 'ballista', name: '机关弩车', hp: [74, 79],
    loop: ['wind', 'volley', 'bolt'],
    moves: {
      wind:   { label: '上弦', block: 8 },
      volley: { label: '连弩', dmg: 2, hits: 3, target: 'reveal' },   // 凝视：？。3 段共 6，再加一只灯烬蛾扑击 8 = 14
      bolt:   { label: '重矢', dmg: 14, target: 'one' },
    },
  }),
  wardenPuppet: E({
    key: 'wardenPuppet', name: '巡卫偶', hp: [82, 87], guardAura: true, passives: ['guardAura'],
    loop: ['bash', 'formation', 'bash2', 'spears'],
    moves: {
      bash:      { label: '盾击', dmg: 10, target: 'one' },   // 点灯 +4 后 = 14
      formation: { label: '列阵', block: 10, extra: ['allyBlock'], custom(e, H) { for (const x of H.S.enemies) if (x.alive && x !== e) H.addBlock(x, 4, e.id, 'enemy'); } },
      bash2:     { label: '盾击', dmg: 10, target: 'one' },
      spears:    { label: '枪阵', dmg: 4, target: 'all' },   // 点灯后每人 8；再叠灯刺 6 = 14
    },
  }),

  // —— 第二幕精英（11.27 方案 B：AOE 考点 + 压迫力回归第二幕标准）——
  dawnHerald: E({
    key: 'dawnHerald', name: '拂晓会执灯使', hp: [186, 192], elite: true, passives: ['lampOath', 'lampOut'],
    init(e, H) { for (let i = 0; i < 2; i++) H.spawn('heraldLantern', { owner: e.id }); },
    loop: ['summon', 'chain', 'dawn', 'rain'],
    moves: {
      summon: { label: '召灯', kind: 'special', block: 10, extra: ['summon'], custom(e, H) { if (heraldLamps(H.S, e).length < 3) H.spawn('heraldLantern', { owner: e.id }); } },
      chain:  { label: '灯链', dmg: 14, target: 'one', weakT: 1 },
      // 11.29 #9 ✦ 拂晓：基础 24 + 每盏灯笼 +8（3 盏 = 48，清光灯笼直接清场打断！）
      dawn:   { label: '✦ 拂晓', dmg: 48, target: 'one', charged: true, dmgFn(e, S) { return 24 + 8 * heraldLamps(S, e).length; } },
      rain:   { label: '灯雨', dmg: 10, target: 'all' },
    },
    // 灯誓：敌方回合末每盏灯笼精给执灯使 4 格挡；执灯使倒下时灯笼一起熄灭
    endTurn(e, H) { H.addBlock(e, 4 * heraldLamps(H.S, e).length, e.id, 'passive'); },
    onDeath(e, H) { for (const x of heraldLamps(H.S, e)) H.kill(x); },
  }),
  heraldLantern: E({
    key: 'heraldLantern', name: '执灯使的灯笼', hp: [26, 26], part: true, botKill: 10,
    loop: ['flame'],
    moves: { flame: { label: '灯焰', dmg: 6, target: 'one' } },
  }),
  bellTower: E({
    key: 'bellTower', name: '鸣钟机楼', hp: [285, 297], elite: true, strCap: 3, passives: ['bellRule'],
    init(e) { e.bell = 3; e.hitP1 = 0; e.hitP2 = 0; },
    loop: ['pendulum', 'hammer', 'tune'],
    moves: {
      pendulum: { label: '钟摆', dmg: 18, target: 'one' },
      hammer:   { label: '齿槌', dmg: 7, hits: 2, target: 'one' },
      tune:     { label: '校音', dmg: 10, target: 'one', block: 14 },
      ring:     { label: '✦ 鸣钟', dmg: 44, target: 'all', clogT: 1, charged: true, extra: ['bellRule'], custom(e, H) { H.setStatus(e, 'bell', 3, e.id); } },
    },
    // 钟律：每个玩家回合结束时，每一名存活角色都对它造成过 ≥ 1 点攻击伤害 → 钟数不变；否则 −1。钟数到 0 → 下一轮换成鸣钟（提前一整回合可见）
    onHit(e, d, u, H, src) { if (d > 0 && src === 'p1') e.hitP1 = 1; if (d > 0 && src === 'p2') e.hitP2 = 1; },
    enemyTurnStart(e, H) {
      const al = H.players().filter((p) => !p.down);
      const ok = al.length && al.every((p) => (p.id === 'p1' ? e.hitP1 : e.hitP2));
      if (!ok && e.bell > 0) H.setStatus(e, 'bell', e.bell - 1, null);
      e.hitP1 = 0; e.hitP2 = 0;
    },
    pickMove(e) { return e.bell <= 0 ? 'ring' : null; },
  }),
  haulGolem: E({
    key: 'haulGolem', name: '拽阶巨偶', hp: [288, 302], elite: true, cable: true, passives: ['cableLink'],
    init(e) { e.haulPlus = 0; },
    loop: ['haul', 'cable', 'tighten', 'crash'],
    moves: {
      haul:    { label: '拽击', dmg: 18, target: 'one', dmgFn(e) { return 18 + (e.haulPlus || 0); }, custom(e) { e.haulPlus = 0; } },   // 绞紧后 +6 = 24 ≤ 第二幕精英上限 26
      cable:   { label: '横缆', dmg: 11, target: 'all' },
      tighten: { label: '绞紧', block: 16, extra: ['haulPlus'], custom(e) { e.haulPlus = 6; } },   // 下一次拽击 +6
      crash:   { label: '✦ 崩缆', dmg: 48, target: 'one', charged: true },
    },
  }),

  dummy: E({ key: 'dummy', name: '木桩', hp: [9999, 9999] }),
  ...ENEMIES_3,   // 第三幕普通 7 + 精英 3 + 光点（enemies_act3.js）
  ...ENEMIES_4,   // 终幕守关首领 + 经纬三段（enemies_act4.js）
};
/* 亚种（src/core/data/subspecies.js）：由基础种派生、并进 ENEMIES（键 = 基础 key + '_' + 外观名，带 base / look / sub 字段）。 */
Object.assign(ENEMIES, deriveSubspecies(ENEMIES));
/* 星蚀强化亚种（档 2，亚种分布岗 2026-11-21）：亚种 + 生命 ×STRONG.hp + 被动「星蚀」（键 = 亚种键 + '_ex'，vtier: 2）；第一幕试点只派生第一幕的 10 个。 */
Object.assign(ENEMIES, deriveStrong(ENEMIES));

/* 遭遇：list = [敌人 key, 意图循环起点偏移]。顺序就是模拟遍历与整幕随机选遭遇的顺序，不能调换。
 * 点名为主（制作人 2026-11-20 定）：按遭遇统计，横扫 ≤ 攻击行动的 1/3、≤ 一个完整循环全队受伤的 50%。
 * pool：easy 简单池（第 1–3 场）/ hard 困难池（第 4 场起）/ elite / boss。原型界面只开放 easy + hard（PROTO_ENCOUNTERS）。 */
export const ENCOUNTERS = {
  E1: { id: 'E1', name: '浮游水母×2',        tier: 'normal', pool: 'easy',  list: [['jelly', 0], ['jelly', 2]] },
  E2: { id: 'E2', name: '孢子菇群×3',        tier: 'normal', pool: 'easy',  list: [['spore', 0], ['spore', 1], ['spore', 2]] },
  E3: { id: 'E3', name: '草原掠食者×2',      tier: 'normal', pool: 'easy',  list: [['stalker', 0], ['stalker', 2]] },
  H1: { id: 'H1', name: '晶背甲兽+孢子菇×2', tier: 'normal', pool: 'hard',  list: [['crystal', 0], ['spore', 0], ['spore', 2]] },
  H2: { id: 'H2', name: '维护机+水母×2',     tier: 'normal', pool: 'hard',  list: [['drone', 0], ['jelly', 0], ['jelly', 2]] },
  H3: { id: 'H3', name: '掠食者×2+孢子菇',   tier: 'normal', pool: 'hard',  list: [['stalker', 0], ['stalker', 2], ['spore', 1]] },
  H4: { id: 'H4', name: '维护机×2+孢子菇',   tier: 'normal', pool: 'hard',  list: [['drone', 0], ['drone', 2], ['spore', 1]] },
  L1: { id: 'L1', name: '失控哨兵+维护机',   tier: 'elite',  pool: 'elite', list: [['sentinel', 0], ['drone', 2]] },   // 组合压力：维护机给哨兵加格挡
  L2: { id: 'L2', name: '浮岩巨兽',          tier: 'elite',  pool: 'elite', list: [['behemoth', 0]] },
  L3: { id: 'L3', name: '牧风人猎手+猎鹰',   tier: 'elite',  pool: 'elite', list: [['hunter', 0], ['hawk', 0]] },
  B1: { id: 'B1', name: '守门者·伊瑟',       tier: 'boss',   pool: 'boss',  list: [['ise', 0]] },
  // 第二幕（act: 2；pool 用 easy2 / hard2 / elite2，不进第一幕整幕模拟的池子；局内按幕取池在 src/run/acts.js）
  EA1: { id: 'EA1', name: '灯烬蛾×3',              tier: 'normal', pool: 'easy2',  act: 2, list: [['emberMoth', 0], ['emberMoth', 1], ['emberMoth', 2]] },
  EA2: { id: 'EA2', name: '砂阶蜥×2',              tier: 'normal', pool: 'easy2',  act: 2, list: [['stepLizard', 0], ['stepLizard', 2]] },
  EA3: { id: 'EA3', name: '巡卫偶+持灯学徒',        tier: 'normal', pool: 'easy2',  act: 2, list: [['wardenPuppet', 0], ['lampAcolyte', 1]] },
  HA1: { id: 'HA1', name: '机关弩车+灯烬蛾×2',      tier: 'normal', pool: 'hard2',  act: 2, list: [['ballista', 0], ['emberMoth', 1], ['emberMoth', 2]] },
  HA2: { id: 'HA2', name: '巡卫偶+砂阶蜥+灯笼精',   tier: 'normal', pool: 'hard2',  act: 2, list: [['wardenPuppet', 0], ['stepLizard', 2], ['lanternSprite', 1]] },
  HA3: { id: 'HA3', name: '持灯学徒+沙脊鳐×2',      tier: 'normal', pool: 'hard2',  act: 2, list: [['lampAcolyte', 0], ['sandRay', 0], ['sandRay', 2]] },
  HA4: { id: 'HA4', name: '机关弩车+持灯学徒+灯笼精', tier: 'normal', pool: 'hard2', act: 2, list: [['ballista', 0], ['lampAcolyte', 1], ['lanternSprite', 1]] },   // 灯笼精偏移 2 → 1：灯焰不和连弩同拍（初稿最坏 34）
  HA5: { id: 'HA5', name: '巡卫偶+灯笼精×2',        tier: 'normal', pool: 'hard2',  act: 2, list: [['wardenPuppet', 0], ['lanternSprite', 0], ['lanternSprite', 1]] },
  LA1: { id: 'LA1', name: '拂晓会执灯使',           tier: 'elite',  pool: 'elite2', act: 2, list: [['dawnHerald', 0]] },
  LA2: { id: 'LA2', name: '鸣钟机楼',               tier: 'elite',  pool: 'elite2', act: 2, list: [['bellTower', 0]] },
  LA3: { id: 'LA3', name: '拽阶巨偶',               tier: 'elite',  pool: 'elite2', act: 2, list: [['haulGolem', 0]] },
  B1b: { id: 'B1b', name: '天穹圣兽·苍翼',    tier: 'boss',   pool: 'boss',  list: [['skywing', 0]] },      // 第一幕首领轮换（第一幕_首领扩充_v1 §2）
  B1c: { id: 'B1c', name: '菌林之母·孢冠',    tier: 'boss',   pool: 'boss',  list: [['sporeQueen', 0]] },   // 第一幕首领轮换（同上 §3）
  // 第一幕异变遭遇（亚种分布岗 2026-11-21，design/亚种分布与强化_v1.md §5）：全是星蚀强化亚种。pool 'anomaly' = 地图「星蚀之夜」节点（3 选 1），
  // 'anomalyLite' = ？事件「蚀光裂隙」（1 只星蚀掠食者，独猎）。tier 仍是 normal（红线上限 14：强化只加生命不加伤害，峰值 = 对应困难遭遇）；奖励按 flow 的 kind 'anomaly' 给。
  V1: { id: 'V1', name: '星蚀之夜·兽群', tier: 'normal', pool: 'anomaly', list: [['stalker_night_ex', 0], ['stalker_moss_ex', 2], ['spore_violet_ex', 1]] },   // = H3 全换星蚀
  V2: { id: 'V2', name: '星蚀之夜·机巢', tier: 'normal', pool: 'anomaly', list: [['drone_over_ex', 0], ['drone_mend_ex', 2], ['spore_ring_ex', 1]] },     // = H4 全换星蚀
  V3: { id: 'V3', name: '星蚀之夜·晶菌', tier: 'normal', pool: 'anomaly', list: [['crystal_thorn_ex', 0], ['spore_violet_ex', 0], ['spore_ring_ex', 2]] },   // = H1 全换星蚀（甲兽 + 水母同场时冲撞 8 揭晓 + 放电 9 = 17 必超上限，不做）
  V4: { id: 'V4', name: '蚀光裂隙·苔背', tier: 'normal', pool: 'anomalyLite', list: [['stalker_moss_ex', 0]] },   // 一只星蚀掠食者（独猎）。标定见设计 §5.2：两只星蚀 / 星蚀 + 同族亚种 = 多打一整场困难战（必选中点 −11~−12）；一只星蚀水母 / 维护机太轻（掉血 p50 3–7）；单只甲兽成场超 §3.4③ / R1′ 比例
  V5: { id: 'V5', name: '蚀光裂隙·夜纹', tier: 'normal', pool: 'anomalyLite', list: [['stalker_night_ex', 0]] },
  B2: { id: 'B2', name: '守门者·衡',         tier: 'boss',   pool: 'boss2', act: 2, list: [['hengSun', 0], ['hengMoon', 0]], phase2List: [['hengUnion', 0]],   // 第二幕首领（星座与合体技岗 2026-11-21）
    hint: '别只打一边：两半受伤差太多会秤倾' },
  // 第二幕首领轮换（第二幕_v1 §3.6；第二幕首领岗 2026-11-21）。hint = 地图终点预告的"考点一句话"（局内流程 §4.2 R-B2，flow 读）
  B2b: { id: 'B2b', name: '守门者·环暮',     tier: 'boss',   pool: 'boss2', act: 2, list: [['huanmu', 0]], hint: '每回合换值班：朝昼面的人攻击打七折，刻印照常' },
  B2c: { id: 'B2c', name: '守门者·千灯',     tier: 'boss',   pool: 'boss2', act: 2, list: [['qiandeng', 0]], hint: `大单发熄灯：单下 ≥ ${LAMP_AT} 才熄一盏，灯越少它越弱` },
  // 第三幕首领轮换（第三幕_v1 §3.4–§3.6；第二幕首领岗 2026-11-21）
  B3: { id: 'B3', name: '守门者·缄',         tier: 'boss',   pool: 'boss3', act: 3, list: [['jian', 0]], hint: '清冰甲 + 黑暗里找星：冰甲每片给它格挡，全碎时 ✦ 渊寒减半' },
  B3b: { id: 'B3b', name: '守门者·千须',     tier: 'boss',   pool: 'boss3', act: 3, list: [['qianxu', 0]], hint: '给搭档格挡就是把他拉回来：拖拽满 3 层会被吞噬' },
  B3c: { id: 'B3c', name: '守门者·霜冠',     tier: 'boss',   pool: 'boss3', act: 3, list: [['hawk3', 0]], hint: '敌人也会刻印 + 引爆：先拆雪牙，护住被刻霜痕的人' },
  ...ENCOUNTERS_3,   // 第三幕 EB1–3 / HB1–5 / LB1–3（enemies_act3.js）
  ...ENCOUNTERS_4,   // 终幕 G4a / G4b / G4c（guard4）、B4（boss4）（enemies_act4.js）
};

/** 原型界面开放的遭遇（契约 §1：E1–E3、H1–H4，默认 E1）。 */
export const PROTO_ENCOUNTERS = Object.freeze(['E1', 'E2', 'E3', 'H1', 'H2', 'H3', 'H4']);
