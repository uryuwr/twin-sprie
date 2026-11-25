/* 多幕框架：每一幕的规则数据（唯一来源）。设计：doc/twin-spire/design/局内流程_v1.md §1.1、第二幕_v1.md；落地说明 doc/twin-spire/dev/多幕框架_落地_v1.md。
 * 局内流程（flow.js）、地图生成（map.js）、开战配置（core_adapter.battleConfig）、地图 / 顶栏界面（ui）都按 run.act 从这里取。
 *
 * 字段：
 *   n roman name boss            幕序号、罗马数字、星球名、首领名（界面眉题、结算）
 *   regions[列 0..cols+1]        每列的地名（地图浮签、事件地点；与地图 A 程序地表的分区对齐）
 *   cols fixed wt split          地图：层数、固定列（1 普通战 / 6 宝箱 / 10 营地）、自由节点权重、分头行动 {tries, p}
 *   pools                        遭遇池 {easy, hard, elite, boss}；easyCount = 前几场用简单池；firstEnc = 本幕第 1 场固定遭遇（null = 从简单池抽）
 *                                boss 有多个时开幕抽 1 个（flow.pickActBoss：run.rs.map，上一局见过的 ×0.5），存 run.bossId，地图终点预告用它
 *   firstEliteBan                本幕第一个精英不抽它（最难读的那只）
 *   caps / chargedCaps           单回合单人受伤上限（红线 R2；null = 用 core RULES 的第一幕值），开战经 battleConfig({rules}) 覆盖
 *   relicW                       星匣品级（精英 / 宝箱）；upReward = 战斗奖励卡是已升级版的概率（卡牌品级曲线本身在 core REWARD.byAct）
 *   chest camp                   宝箱 / 门前营地的名字（剧情点）
 *   landing                      着陆事件（第 0 层的物资分配）：{title, sub, supplies: [物资 key]}；第一幕是"坠毁的星舟"（flow.newRun）
 *   worm                         幕末虫洞过场的文案
 *   frag                         这一幕点亮的归途星图碎片序号（1–4）
 *   noRepeat                     本幕普通战遭遇不重复抽（抽完才重置；只换候选、随机消耗次数不变）；缺省 = 只避开上一场（第二、三幕现状）
 *   anomaly                      异变节点「星蚀之夜」{p, cols, pStrong}（src/run/anomaly.js placeAnomaly；缺省 = 本幕没有）
 *   dark                         暗域（第三幕_v1 §2.3）：地图只照亮"当前列 + 前方 N 列"的节点类型，更远的只给位置；固定节点（宝箱 / 营地 / 首领）始终可见；null = 全亮
 *   line / lane                  单线地图（终幕）：每层一个节点、类型按 line 排、都在第 lane 道；不耗随机数（map.genMap）
 *   echo {cols, max}             回响事件（终幕）：进这些层的节点前各抽 1 个（src/run/finale.js pickEcho）
 *   pools.guard                  守关首领池（终幕第 3 层 G 节点）：开幕抽 1（flow.nextAct → finale.pickGuard，run.guardId）
 * MAX_ACT = 现在已落地的最后一幕（之后的幕进来时把它 +1；最后一幕的虫洞之后是通关结算）。 */

export const ACTS = Object.freeze({
  1: Object.freeze({
    n: 1, roman: 'Ⅰ', name: '翠澜星', boss: '守门者·伊瑟',
    regions: Object.freeze(['坠落草原', '坠落草原', '坠落草原', '荧光菌林', '荧光菌林', '星舟残骸', '星舟残骸', '浮岩峡谷', '浮岩峡谷', '牧风人营地', '织星者外环', '虫洞门']),
    cols: 10, fixed: Object.freeze({ 1: 'F', 6: 'T', 10: 'C' }),
    wt: Object.freeze({ F: 32, Q: 18, E: 28, C: 14, S: 18 }), split: Object.freeze({ tries: 3, p: 0.8 }),
    upReward: 0.25,   // v1.9 锻星：第一幕战斗奖励卡也有 25% 是已升级版（原 0；人均幕末升级数落在 2–3）
    pools: Object.freeze({ easy: Object.freeze(['E1', 'E2', 'E3']), hard: Object.freeze(['H1', 'H2', 'H3', 'H4']), elite: Object.freeze(['L1', 'L2', 'L3']), boss: Object.freeze(['B1', 'B1b', 'B1c']) }),   // 首领轮换（伊瑟 / 苍翼 / 孢冠；局外 0 局时固定伊瑟，R-B6【暂定】）
    easyCount: 3, firstEnc: 'E1', firstEliteBan: 'L1',
    noRepeat: true,   // 本幕普通战遭遇不重复抽（简单池 E1 之后 E2 / E3 各见一次，困难池 4 个抽完才重置）：同局重复度（亚种分布岗 2026-11-21，design/亚种分布与强化_v1.md §2）
    anomaly: Object.freeze({ p: 0.35, cols: Object.freeze([5, 9]), pStrong: 1 }),   // 异变节点「星蚀之夜」：每张图至多 1 个，从第 5–9 列的普通战节点里挑；p = 出现率（进阶·星蚀档 pStrong）。src/run/anomaly.js
    caps: null, chargedCaps: null,
    relicW: Object.freeze({ elite: Object.freeze([55, 35, 10]), chest: Object.freeze([40, 45, 15]) }),
    chest: '艾瑟拉星舟残骸', camp: '虫洞门前的牧风人营地',
    worm: Object.freeze({ lines: Object.freeze(['合体技打穿过载核心 → 虫洞门打开 → 两人跃入']), to: '下一颗星球' }),
    frag: 1,
  }),
  2: Object.freeze({
    n: 2, roman: 'Ⅱ', name: '暮阶星', boss: '守门者',   // 首领名按本局抽到的遭遇现取（flow.bossName），这里只是没抽时的缺省
    // 第二幕_v1 §2.2：0 城外砂原 / 1–3 外城阶地 + 干河床 / 4–5 灯市街区 / 6 铜衣客的旧仓 / 7–9 上城阶台 + 改建遗迹 / 10 守阶祭司营 / 11 静日门
    regions: Object.freeze(['城外砂原', '外城阶地', '干河床', '外城阶地', '灯市街区', '灯市街区', '铜衣客的旧仓', '上城阶台', '改建遗迹', '上城阶台', '守阶祭司营', '静日门']),
    cols: 10, fixed: Object.freeze({ 1: 'F', 6: 'T', 10: 'C' }),
    wt: Object.freeze({ F: 32, Q: 18, E: 28, C: 14, S: 18 }), split: Object.freeze({ tries: 3, p: 0.8 }),   // 同第一幕 v1.3（§2.1：数值按随机路线 普通 4.3 + 精英 1.0 标定）
    pools: Object.freeze({ easy: Object.freeze(['EA1', 'EA2', 'EA3']), hard: Object.freeze(['HA1', 'HA2', 'HA3', 'HA4', 'HA5']), elite: Object.freeze(['LA1', 'LA2', 'LA3']), boss: Object.freeze(['B2', 'B2b', 'B2c']) }),   // 首领轮换（R-B1：开幕时用 run.rs.map 抽 1，上一局见过的 ×0.5；core 里还没有的 id 自动跳过）
    easyCount: 2, firstEnc: null, firstEliteBan: 'LA3',   // §2.1：简单池缩到 2 场；第一个精英不抽拽阶巨偶（同缆最难读）
    caps: Object.freeze({ normal: 14, elite: 18, boss: 20 }), chargedCaps: Object.freeze({ normal: 14, elite: 22, boss: 26 }),   // CORE_REV 28：收回第一幕的上限
    relicW: Object.freeze({ elite: Object.freeze([50, 37, 13]), chest: Object.freeze([35, 45, 20]) }),   // §5.2
    upReward: 0.2,   // v1.9 锻星：10% → 20%（人均幕末升级数落在 5–6）
    chest: '铜衣客的旧仓', camp: '守阶祭司营',
    landing: Object.freeze({
      title: '第 0 层 · 灯匠驿站',
      sub: '虫洞把你们丢在环阶城外的驿站旁。驿站的老灯匠翻出几件旧物，两人各拿 1 件',
      supplies: Object.freeze(['a2Purse', 'a2Armor', 'a2Ledger', 'a2Tune', 'shieldCore', 'energyJar']),
    }),
    worm: Object.freeze({ lines: Object.freeze(['守门者沉睡，静日门第一次亮起', '环阶城的灯一层层被门光点亮', '星盘解析归途星图第二段：下一段指向一颗冰封的星']), to: '冰封的星' }),   // 三位首领共用（R-B7）
    frag: 2,
  }),
  3: Object.freeze({
    n: 3, roman: 'Ⅲ', name: '渊冰星', boss: '守门者',
    // 第三幕_v1 §2.2：0 冰面着陆 / 1–2 近岸浮冰 / 3–4 冰棱山脊 + 暗海裂隙 / 5 霜港殖民塔 / 6–8 冰封殖民地 + 深海冰窟 / 9 霜裔的灯窟 / 10 冰下虫洞门
    regions: Object.freeze(['冰面着陆', '近岸浮冰', '近岸浮冰', '冰棱山脊', '暗海裂隙', '霜港殖民塔', '冰封殖民地', '深海冰窟', '冰封殖民地', '霜裔的灯窟', '冰下虫洞门']),
    cols: 9, fixed: Object.freeze({ 1: 'F', 5: 'T', 9: 'C' }),   // §2.1：9 层地表；第 8 列不放营地（map.allowedT 的 cols − 1 规则）
    wt: Object.freeze({ F: 32, Q: 18, E: 28, C: 14, S: 18 }), split: Object.freeze({ tries: 3, p: 0.8 }),   // 同第一幕 v1.3
    pools: Object.freeze({ easy: Object.freeze(['EB1', 'EB2', 'EB3']), hard: Object.freeze(['HB1', 'HB2', 'HB3', 'HB4', 'HB5']), elite: Object.freeze(['LB1', 'LB2', 'LB3']), boss: Object.freeze(['B3', 'B3b', 'B3c']) }),   // 首领：缄 / 千须 / 霜冠（第三幕首领岗）
    easyCount: 2, firstEnc: null, firstEliteBan: 'LB2',   // §2.1：第一个精英不抽锚-7（镜像协议要读懂两回合）
    caps: Object.freeze({ normal: 17, elite: 24, boss: 28 }), chargedCaps: Object.freeze({ normal: 17, elite: 28, boss: 36 }),   // §3.0 / 数值框架 §8.3
    relicW: Object.freeze({ elite: Object.freeze([45, 38, 17]), chest: Object.freeze([30, 45, 25]) }),   // §5.2
    upReward: 0.2,   // 战斗奖励卡每张 20% 是已升级版（§5.2）
    chest: '霜港殖民塔', camp: '霜裔的灯窟',
    dark: 4,   // 暗域【暂定·待制作人确认】：当前列 + 前方 4 列
    landing: Object.freeze({
      title: '第 0 层 · 冰面上的信标',
      sub: '星径把你们摔在冰盖上。远处一座艾瑟拉求救信标还在一下一下地响，信标舱里留着几件前人的东西，两人各拿 1 件',
      supplies: Object.freeze(['a3Cache', 'a3Coat', 'a3Chisel', 'a3Tune', 'shieldCore', 'energyJar']),
    }),
    worm: Object.freeze({ lines: Object.freeze(['合体技的光穿过冰壳，冰下的门亮起', '白矮星的冷光第一次照进暗海，海里的光点一起亮起来', '星盘拼出三段星图，连成一条线指向星系中心']), to: '星系中心' }),   // §1.6（三位首领共用）
    frag: 3,
  }),
  // 终幕 · 织星者核心（终幕_v1 §2；终幕关卡岗 2026-11-21）：4 层单线不分叉 ①营地「星界宽台」→ ②商店「遗赠库」→ ③守关首领（三选一，开幕抽、地图提前显示）
  // → ④营地「最后一夜」→ 最终首领「经纬」（固定）。没有？节点；进 ①②④ 前各抽 1 个回响事件（echo，≤ 3 个 / 局，src/run/finale.js）。
  4: Object.freeze({
    n: 4, roman: 'Ⅳ', name: '织星者核心', boss: '经纬',
    regions: Object.freeze(['星径终点', '星界宽台', '遗赠库', '织机前', '最后一夜', '织机之心']),
    cols: 4, line: Object.freeze(['C', 'S', 'G', 'C']), lane: 2,   // line = 单线地图每层的节点类型（map.genMap：不耗随机数）；G = 守关首领
    fixed: Object.freeze({ 1: 'C', 2: 'S', 3: 'G', 4: 'C' }),
    wt: Object.freeze({ F: 32, Q: 18, E: 28, C: 14, S: 18 }), split: Object.freeze({ tries: 0, p: 0 }),
    pools: Object.freeze({ easy: Object.freeze([]), hard: Object.freeze([]), elite: Object.freeze([]), guard: Object.freeze(['G4a', 'G4b', 'G4c']), boss: Object.freeze(['B4']) }),   // 守关三选一（开幕抽 1，run.guardId）；最终首领经纬固定
    easyCount: 0, firstEnc: null, firstEliteBan: null,
    caps: Object.freeze({ normal: 17, elite: 24, boss: 28 }), chargedCaps: Object.freeze({ normal: 17, elite: 28, boss: 36 }),   // 数值框架 §8.3（终幕只有首领档）
    relicW: Object.freeze({ elite: Object.freeze([40, 40, 20]), chest: Object.freeze([40, 40, 20]), guard: Object.freeze([40, 40, 20]) }),   // §5.2 守关星匣 40 / 40 / 20
    upReward: 0.25,   // 守关首领卡牌奖励已升级 25%（§5.2）
    chest: '遗赠库', camp: '最后一夜',
    echo: Object.freeze({ cols: Object.freeze([1, 2, 4]), max: 3 }),   // 回响事件：进第 1 / 2 / 4 层前各抽 1 个（§4）
    landing: Object.freeze({
      title: '第 0 层 · 星径终点',
      sub: '星径把你们送进一片寂静的星界。终点的平台上摆着几件前人留下的东西，两人各拿 1 件',
      supplies: Object.freeze(['pathBeacon', 'a4Purse', 'a4Coat', 'a4Tune', 'shieldCore', 'energyJar']),
    }),
    worm: Object.freeze({ lines: Object.freeze(['两人的合体技织出一条稳稳的星径', '四颗星球的门一扇接一扇亮起', '织机的这一头，总要有人看着']), to: '艾瑟拉' }),
    frag: 4,
  }),
});
export const MAX_ACT = 4;   // 终幕已接入（终幕关卡岗 2026-11-21）：第三幕虫洞后进终幕着陆，终幕最终首领后通关结算

/** 首领的"考点一句话"（地图终点预告；遭遇表有 hint 字段时以遭遇表为准）。文案：第一幕由星位盘岗、第二幕由第二幕首领岗给（2026-11-21）。 */
export const BOSS_HINTS = Object.freeze({
  B1: '一回合打穿星盾，射线减半',
  B1b: '高空时单体攻击减半，伏星能挡俯冲',
  B1c: '孢囊长在你身前，搭档帮你打掉',
  B2: '别只打一边：两半受伤差太多会秤倾',
  B2b: '每回合换值班：朝昼面的人攻击减半，刻印照常',
  B2c: '大单发熄灯：单下 ≥ 6 才熄一盏，灯越少它越弱',   // 阈值 = enemies.js LAMP_AT（遭遇表 hint 现取，以它为准）
});
/** 第一局（局外 0 局）第一幕固定的首领（R-B6【暂定·待制作人确认】：第一次见到的守门者固定是伊瑟，教学与故事最完整）。 */
export const FIRST_RUN_BOSS = Object.freeze({ 1: 'B1' });

/** 某一幕的数据（越界回落第一幕）。 */
export const actOf = (n) => ACTS[n] || ACTS[1];
/** 界面用的精简信息：{r, n, region[], boss}（ui/screens/map.js 的 ACT_INFO 形状）。 */
export function actInfo(n) {
  const a = actOf(n);
  return { r: a.roman, n: a.name, region: a.regions.slice(), boss: a.boss };
}
/** 列 c 的地名。 */
export const regionAt = (n, c) => { const r = actOf(n).regions; return r[Math.max(0, Math.min(r.length - 1, c | 0))] || ''; };
/** 地图生成参数（map.genMap 的 opts）。 */
export const mapOpts = (n) => { const a = actOf(n); const o = { act: a.n, cols: a.cols, fixed: a.fixed, wt: a.wt, splitTries: a.split.tries, splitP: a.split.p }; if (a.line) { o.line = a.line; o.lane = a.lane; } return o; };   // line：单线地图（终幕）
/** 开战时按幕覆盖的规则（只覆盖与第一幕不同的键；第一幕返回 null，配置逐位不变）。 */
export function actRules(n) {
  const a = actOf(n);
  if (!a.caps) return null;
  return { caps: Object.assign({}, a.caps), chargedCaps: Object.assign({}, a.chargedCaps) };
}

/** 第二幕起着陆物资（第一幕的在 data/run_data.js SUPPLIES）。kind 同 SUPPLIES：relic / gold / maxhp / strike，另有 upRand（随机升级 n 张）。 */
export const ACT_SUPPLIES = Object.freeze([
  { key: 'a2Purse', name: '驿站的钱袋', kind: 'gold', n: 80, rarity: 'common', text: '立即获得 80 金币' },
  { key: 'a2Armor', name: '灯匠的护身甲', kind: 'maxhp', n: 8, rarity: 'common', text: '最大生命 +8' },
  { key: 'a2Ledger', name: '驿站的旧账本', kind: 'strike', rarity: 'common', text: '从牌组删除 1 张打击' },
  { key: 'a2Tune', name: '灯匠的调校', kind: 'upRand', n: 2, rarity: 'common', text: '随机升级 2 张牌' },
  // 第三幕「冰面上的信标」【暂定·待制作人确认：名字与数值】：金币 / 最大生命按第三幕物价略高于第二幕
  { key: 'a3Cache', name: '信标舱的储备', kind: 'gold', n: 90, rarity: 'common', text: '立即获得 90 金币' },
  { key: 'a3Coat', name: '前人的防寒外套', kind: 'maxhp', n: 8, rarity: 'common', text: '最大生命 +8' },
  { key: 'a3Chisel', name: '凿冰工具', kind: 'strike', rarity: 'common', text: '从牌组删除 1 张打击' },
  { key: 'a3Tune', name: '信标的校准仪', kind: 'upRand', n: 2, rarity: 'common', text: '随机升级 2 张牌' },
  // 终幕「星径终点」【暂定·待制作人确认：名字与数值】（终幕_v1 §4 #0：偏向首领战；遗物「星径终点的信标」走 relic 类，key = core 遗物 id）
  { key: 'a4Purse', name: '前人的旅费', kind: 'gold', n: 100, rarity: 'common', text: '立即获得 100 金币' },
  { key: 'a4Coat', name: '观星庭的披风', kind: 'maxhp', n: 8, rarity: 'common', text: '最大生命 +8' },
  { key: 'a4Tune', name: '织机的余温', kind: 'upRand', n: 2, rarity: 'common', text: '随机升级 2 张牌' },
]);
