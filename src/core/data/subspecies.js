/* 敌人亚种（技术美术 · 敌人变体 v1 + 数值，2026-11-21）：同一种敌人的"视觉变体组合 + 一个小机制差异"。
 * 设计：doc/twin-spire/design/敌人变体与亚种_v1.md；落地：doc/twin-spire/dev/敌人变体_落地_v1.md。
 *
 * 数据：SUBSPECIES 每条 = { key, base, look, name, looks（外形一句）, mech（机制一句）, w（进池权重）, patch(def, ENEMIES) }。
 *   - key 形如 stalker_night；def 由基础种复制后打补丁（招式表逐条浅拷贝，钩子是函数照搬 / 包一层），多出 base / look / sub 字段。
 *   - look = 演员外观名：演员 id = cast.js ENEMY_ACTORS[base] + '~' + look（外观参数在 src/actors/variant/specs.js 的 LOOKS）。
 *   - 同族：亚种和基础种互认同伴（掠食者成对锁定、灯烬蛾群舞、按族分配的 slot），用 familyOf。
 * 进池（不改遭遇表）：开战时 rollSubs 决定把遭遇里的某一只换成亚种（config.subs = { 槽位下标: 亚种 key }），createBattle 认它；
 *   第一幕从第 4 场起、每场 30%；第二、三幕从第 2 场起、35%；每场至多换 1 只；精英 / 首领 / 部件不换。随机数独立于战斗随机流（只用传进来的哈希）。
 * 纯数据 + 纯函数：不 import enemies.js（enemies.js 在文件末尾调 deriveSubspecies 把亚种并进 ENEMIES）。
 */

/** 进池规则（数值岗按专业定，克制：见设计文档 §4 与模拟数据）。from = 本幕第几场起（含），p = 每场有一只换成亚种的概率。 */
export const SUB_RULES = Object.freeze({
  1: Object.freeze({ p: 0.3, from: 4 }),
  2: Object.freeze({ p: 0.35, from: 2 }),
  3: Object.freeze({ p: 0.35, from: 2 }),
});

const copyDef = (d) => {
  const moves = {};
  for (const k in d.moves || {}) moves[k] = Object.assign({}, d.moves[k]);
  return Object.assign({}, d, { moves, passives: (d.passives || []).slice(), loop: (d.loop || []).slice() });
};
/** 包一层钩子：先跑原钩子，再跑新的。 */
const chain = (a, b) => (a ? function (...x) { a.apply(this, x); return b.apply(this, x); } : b);
const alliesOf = (e, H) => H.S.enemies.filter((x) => x.alive && x !== e && !x.part);

export const SUBSPECIES = Object.freeze([
  // ======================= 第一幕（每种 2 个）=======================
  {
    key: 'stalker_night', base: 'stalker', look: 'night', name: '夜纹掠食者', w: 1,
    looks: '毛色压成深靛，身上一道道深色条纹，眼睛和尾尖亮起天青荧光；身形更瘦、动作更快。',
    mech: '夜袭：扑咬、扑杀是直取——挺身、援护拉不走，只能靠格挡和伏星硬接。',
    patch(d) { d.moves.bite.fixed = true; d.moves.pounce.fixed = true; d.passives.push('nightRaid'); },
  },
  {
    key: 'stalker_moss', base: 'stalker', look: 'moss', name: '苔背掠食者', w: 1,
    looks: '草绿灰的毛，背上、胯上、额前长着一溜苔藓和草叶；更壮更慢。',
    mech: '苔衣：每个敌方回合结束时获得 4 格挡（先打掉它的格挡再动手，或者攒一回合大爆）。',
    patch(d) { d.endTurn = chain(d.endTurn, (e, H) => { H.addBlock(e, 4, e.id, 'passive'); }); d.passives.push('mossCoat'); },
  },
  {
    key: 'crystal_thorn', base: 'crystal', look: 'thorn', name: '晶刺甲兽', w: 1,
    looks: '背上的晶簇更高更尖，头顶、尾巴、甲壳前沿也长出晶刺，晶面上有发光的裂纹。',
    mech: '棱刺：同一张牌从第 2 段起，每段打到它，出手的人受 1 点伤害（可格挡，每张牌至多 3 点）。多段牌打它吃亏，单段大伤害和引爆不吃亏。',
    patch(d, EN) { const spike = EN.spikeCrab && EN.spikeCrab.onHit; if (spike) d.onHit = chain(d.onHit, spike); d.passives.push('iceSpikes'); },
  },
  {
    key: 'crystal_moss', base: 'crystal', look: 'moss', name: '苔壳甲兽', w: 1,
    looks: '甲壳染成草绿，壳上铺着苔藓、侧面叠了几片甲片，晶簇缩小发暗；更壮更慢。',
    mech: '苔护：蜷缩时其他敌人各获得 4 格挡（护着同伴的那只先打）。',
    patch(d) { d.moves.curl.extra = ['allyBlock']; d.moves.curl.custom = (e, H) => { for (const x of alliesOf(e, H)) H.addBlock(x, 4, e.id, 'enemy'); }; },
  },
  {
    key: 'spore_violet', base: 'spore', look: 'violet', name: '紫荧孢子菇', w: 1,
    looks: '伞盖是深紫色，上面满是发光的天青斑点，荧光点也变成紫色。',
    mech: '紫孢爆：死亡时两名角色下回合各少抽 1 张（本种是虚弱）——别在回合末留它一口气。',
    patch(d) {
      d.onDeath = (e, H) => { for (const p of H.players()) if (!p.down) H.setStatus(p, 'clog', p.clog + 1, e.id); };
      d.passives = d.passives.map((k) => (k === 'sporeBurst' ? 'sporeClog' : k));
    },
  },
  {
    key: 'spore_ring', base: 'spore', look: 'ring', name: '伞盾孢子菇', w: 1,
    looks: '伞盖转成青绿、更大，有一圈圈白瓷色同心环纹，伞顶悬着一枚淡金的符文环。',
    mech: '伞护：死亡时其他敌人各获得 6 格挡（不再孢爆）。先清别的，最后再打它。',
    patch(d) {
      d.onDeath = (e, H) => { for (const x of alliesOf(e, H)) H.addBlock(x, 6, e.id, 'enemy'); };
      d.passives = d.passives.map((k) => (k === 'sporeBurst' ? 'sporeShield' : k));
    },
  },
  {
    key: 'jelly_deep', base: 'jelly', look: 'deep', name: '深潮水母', w: 1,
    looks: '伞盖是深靛色，带一圈圈发光环纹；个头更大、漂得更慢，触须更长。',
    mech: '厚伞：漂浮 12 格挡（本种 6），放电 9（本种 10）。更耐打、下手轻一点——拖长了才吃亏。',
    patch(d) { d.moves.drift.block = 12; d.moves.zap.dmg = 9; },
  },
  {
    key: 'jelly_spark', base: 'jelly', look: 'spark', name: '荧环水母', w: 1,
    looks: '伞上爬满天青荧光纹，伞心外套着一圈发光符文环；个头小一点、漂得更快。',
    mech: '麻痹：放电 9（本种 10），并让被打的人下回合少抽 1 张。',
    patch(d) { d.moves.zap.dmg = 9; d.moves.zap.clogT = 1; },
  },
  {
    key: 'drone_mend', base: 'drone', look: 'mend', name: '协防维护机', w: 1,
    looks: '白瓷机身泛着淡草绿，机身刻满发光符文，核心外多了一圈符文环。',
    mech: '协防：校准时其他敌人各获得 4 格挡（本种只给自己）。',
    patch(d) { d.moves.calib.extra = ['allyBlock']; d.moves.calib.custom = (e, H) => { for (const x of alliesOf(e, H)) H.addBlock(x, 4, e.id, 'enemy'); }; },
  },
  {
    key: 'drone_over', base: 'drone', look: 'over', name: '过载维护机', w: 1,
    looks: '机身满是发光的金色裂纹，核心顶上蹿着一簇小火苗；动作更急。',
    mech: '过热：两次光束都是过载光束 8（本种一次 9、一次 7），每次出手后自己受 3 伤害——不管它，它会把自己烧掉一截。',
    patch(d) {
      const ob = { label: '过载光束', dmg: 8, target: 'one', extra: ['overheat'], custom(e, H) { H.hurt(e, 3); } };
      d.moves.overbeam = ob; d.moves.beam = Object.assign({}, ob);
    },
  },
  // ======================= 第二幕（每种 1 个）=======================
  {
    key: 'emberMoth_ash', base: 'emberMoth', look: 'ash', name: '灰翅灯烬蛾', w: 1,
    looks: '翅膀压成灰紫，翅面上一对对深色眼斑。',
    mech: '翅幕改成护群：所有灯烬蛾（含自己）各获得 4 格挡（本种只给自己 7）。',
    patch(d, EN) { d.moves.veil = { label: '翅幕', block: 4, extra: ['mothVeil'], custom(e, H) { for (const x of H.S.enemies) if (x.alive && x !== e && familyOf(EN, x.key) === 'emberMoth') H.addBlock(x, 4, e.id, 'enemy'); } }; },
  },
  {
    key: 'lanternSprite_bell', base: 'lanternSprite', look: 'bell', name: '风铃灯笼精', w: 1,
    looks: '灯面转成暖砂色、有几圈环纹，灯底挂着一串小风铃。',
    mech: '铃引：漂移时把 8 格挡给生命比例最低的友方（本种给自己 7）。',
    patch(d) { d.moves.drift = { label: '铃引', block: 8, blockTo: 'lowest' }; },
  },
  {
    key: 'lampAcolyte_veil', base: 'lampAcolyte', look: 'veil', name: '纱灯学徒', w: 1,
    looks: '长袍转成灰紫，袍上一列发光的织星符文，身侧多挂一盏小灯笼。',
    mech: '灯刺 5（本种 6）并附带虚弱。',
    patch(d) { d.moves.stab.dmg = 5; d.moves.stab.weakT = 1; },
  },
  {
    key: 'sandRay_glass', base: 'sandRay', look: 'glass', name: '琉璃沙脊鳐', w: 1,
    looks: '翼膜变得像琉璃一样透亮，里面一道道发光的脉络；尾巴更长。',
    mech: '伏沙：掠击 7（本种 9），潜沙改为 14 格挡（本种 12）并让下一次攻击 +2——刚潜完那一下会打回 9。',
    patch(d) { d.moves.skim.dmg = 7; d.moves.burrow = { label: '潜沙', block: 14, extra: ['ambush'], custom(e, H) { H.setStatus(e, 'nextPlus', Math.max(e.nextPlus || 0, 2), e.id); } }; d.passives.push('ambush'); },
  },
  {
    key: 'stepLizard_scale', base: 'stepLizard', look: 'scale', name: '石鳞砂阶蜥', w: 1,
    looks: '鳞色转暗、背上加了一排石甲片，鳞面有裂纹；更壮更慢。',
    mech: '石鳞：蜷伏 14 格挡（本种 9），晒背每次只 +1 力量（本种 +2）。',
    patch(d) {
      d.moves.coil.block = 14;
      d.endTurn = (e, H) => { if (!e.sunHit) H.setStatus(e, 'str', Math.min(e.str + 1, 4), e.id); e.sunHit = 0; };
      d.passives = d.passives.map((k) => (k === 'basking' ? 'stoneScale' : k));
    },
  },
  {
    key: 'ballista_rune', base: 'ballista', look: 'rune', name: '符文弩车', w: 1,
    looks: '车身刻满发光的符文，弩床上嵌着一枚符文环。',
    mech: '符文矢：重矢 12（本种 14），并让被打的人下回合少抽 1 张。',
    patch(d) { d.moves.bolt.dmg = 12; d.moves.bolt.clogT = 1; },
  },
  {
    key: 'wardenPuppet_tower', base: 'wardenPuppet', look: 'tower', name: '塔盾巡卫偶', w: 1,
    looks: '罩衣转成暖砂色，胸前多了两片甲、塔盾上挂一只铃；更壮更慢。',
    mech: '列阵改成护众：其他友方各 6 格挡（本种 4），自己只 6（本种 10）。',
    patch(d) { d.moves.formation.block = 6; d.moves.formation.extra = ['allyBlock6']; d.moves.formation.custom = (e, H) => { for (const x of H.S.enemies) if (x.alive && x !== e) H.addBlock(x, 6, e.id, 'enemy'); }; },
  },
  // ======================= 第三幕（每种 1 个）=======================
  {
    key: 'iceWisp_deep', base: 'iceWisp', look: 'deep', name: '深寒冰魄', w: 1,
    looks: '雾团更浓、颜色压向深海冷蓝，雾心的光更亮，周身挂着几根小冰锥。',
    mech: '寒触塞的是炫目（不能打出、回合末消耗），不是冻僵——不花能量，但白占一个手牌位。',
    patch(d) { d.moves.touch.statusTo = 'dazzle'; },
  },
  {
    key: 'glintFish_dark', base: 'glintFish', look: 'dark', name: '暗鳞鱼群', w: 1,
    looks: '鳞色发暗，鳞缝里的光点更密，鱼身上有一道道环纹。',
    mech: '聚团每条鱼 4 格挡（本种 3）：越早打散越好。',
    patch(d) { const f = d.moves.school.blockFn; d.moves.school.blockFn = (e, S) => Math.round((f(e, S) * 4) / 3); },   // 本种 3 × 条数 → 4 × 条数
  },
  {
    key: 'frostHarpooner_white', base: 'frostHarpooner', look: 'white', name: '白鬃霜裔猎手', w: 1,
    looks: '兽皮斗篷换成白鬃，肩上结着一层霜壳，衣摆有冷蓝的环纹。',
    mech: '冰矛 3 × 2（本种 4 × 2），并附带虚弱。',
    patch(d) { d.moves.spear.dmg = 3; d.moves.spear.weakT = 1; },
  },
  {
    key: 'colonyBot_rust', base: 'colonyBot', look: 'rust', name: '锈蚀殖民机兵', w: 1,
    looks: '外壳上满是锈裂纹，冰凌少了一半，关节处冒着微光。',
    mech: '冰封只剩 12 格挡（本种 24），但重置 16 格挡（本种 12）：开场窗口更大，拖长了更硬。',
    patch(d) { const i0 = d.init; d.init = (e, H) => { if (i0) i0(e, H); e.block = 12; }; d.moves.reset.block = 16; d.passives = d.passives.map((k) => (k === 'frozenShell' ? 'frozenShellRust' : k)); },
  },
  {
    key: 'abyssEel_glow', base: 'abyssEel', look: 'glow', name: '荧纹渊鳗', w: 1,
    looks: '背上的发光孔连成一条条荧光纹，身侧多了几道冷蓝斑点。',
    mech: '尾鞭 4（本种 6），但让两人下回合各少抽 1 张。',
    patch(d) { d.moves.lash.dmg = 4; d.moves.lash.clogT = 1; },
  },
  {
    key: 'lampAngler_twin', base: 'lampAngler', look: 'twin', name: '双灯渊灯鮟鱇', w: 1,
    looks: '头顶两盏冷蓝诱光灯，身上一圈圈环纹。',
    mech: '诱光一击塞的是冻僵（1 费、打出消耗），不是炫目——要么花 1 能量清掉，要么让它占着手牌。',
    patch(d) { d.moves.lure.statusTo = 'frostbite'; },
  },
  {
    key: 'spikeCrab_frost', base: 'spikeCrab', look: 'frost', name: '霜壳冰棱蛛蟹', w: 1,
    looks: '整只蟹裹着一层厚霜壳，钳子下挂着冰锥。',
    mech: '冻甲 20 格挡（本种 14），横钳 5（本种 6）。',
    patch(d) { d.moves.shell.block = 20; d.moves.sweep.dmg = 5; },
  },
]);

/** 基础种 → 它的亚种条目。 */
export const SUB_BY_BASE = Object.freeze(SUBSPECIES.reduce((m, s) => { (m[s.base] = m[s.base] || []).push(s); return m; }, {}));
export const SUB_BY_KEY = Object.freeze(SUBSPECIES.reduce((m, s) => { m[s.key] = s; return m; }, {}));

/** 由基础种派生全部亚种定义（enemies.js 在 ENEMIES 末尾 Object.assign 进去）。基础种不存在的亚种跳过（多幕陆续进表）。 */
export function deriveSubspecies(EN) {
  const out = {};
  for (const s of SUBSPECIES) {
    const b = EN[s.base];
    if (!b) continue;
    const d = copyDef(b);
    d.key = s.key; d.name = s.name; d.base = s.base; d.look = s.look; d.sub = true;
    s.patch(d, EN);
    out[s.key] = d;
  }
  return out;
}

/** 族名：亚种 → 基础种；其余原样。EN = ENEMIES（含亚种）。 */
export function familyOf(EN, key) { const d = EN && EN[key]; return (d && d.base) || key; }

function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * 开战前决定换不换亚种（局内 core_adapter.battleConfig 与模拟 loop.runActLoop 共用）。
 * @param {object} enc   遭遇定义（ENCOUNTERS[id]）
 * @param {number} h     32 位哈希（局内 = 战斗种子派生；模拟 = 模拟随机流的状态派生；都不消耗战斗随机数）
 * @param {object} o     { battleNo（本幕第几场，从 1 起）, EN（ENEMIES，用来确认亚种已进表）}
 * @returns {object|null}  { 槽位下标: 亚种 key } 或 null
 */
export function rollSubs(enc, h, o = {}) {
  if (!enc || enc.tier !== 'normal') return null;
  const R = SUB_RULES[enc.act || 1];
  if (!R || (o.battleNo || 1) < R.from) return null;
  const rng = mulberry32((h ^ 0x51b5e5) >>> 0);
  if (rng() >= R.p) return null;
  const slots = [];
  enc.list.forEach(([k], i) => { const c = (SUB_BY_BASE[k] || []).filter((s) => !o.EN || o.EN[s.key]); if (c.length) slots.push([i, c]); });
  if (!slots.length) return null;
  const [i, c] = slots[Math.floor(rng() * slots.length)];
  let x = rng() * c.reduce((t, s) => t + (s.w || 1), 0), pick = c[c.length - 1];
  for (const s of c) { x -= s.w || 1; if (x <= 0) { pick = s; break; } }
  return { [i]: pick.key };
}
