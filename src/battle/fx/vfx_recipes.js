/* 特效配方（特效规范 v1 §2 分级、§4 逐卡映射）：配方 = 母题组合 + 参数，按卡 id 索引；品级从卡表 rarity 现读（品级只有一套：src/core/rarity.js）。
 *
 * 写法：'阶段: 母题+母题@档 | 阶段: … | p: 键=值,…'
 *   阶段：cast 出牌时在出手者身上 · launch 命中帧在武器上（枪口）· travel 武器 → 目标（弹道，命中落点推迟 lead）· hit 每段命中 · final 最后一段命中
 *         aoe 全体（第一段命中 / 施放时一次）· det 本卡的引爆样式（shatter / flame / cross）· mark 本卡刻印的样式（fly / fall / multiply）
 *         block 本卡给的格挡（shield / halo / duoShield）· flip 伏星翻开时追加 · status 本卡附上的状态（ignite …）
 *   母题@n：只在档序号 ≥ n 时放（0 普通 / 1 罕见 / 2 稀有），所以同一张卡可以按任意档演（小样三档对比）。
 *   母题(k=v)：母题参数（size、n …）。
 *   p：配方参数（theme 主题色：star 露缇亚冷青星辉 / fire 菲尔橙黄火焰 / astro 诺瓦 / neutral 无色 / duo 双人；guns 2 = 双枪交替；
 *      hl 秒 = 罕见攻击的高光拍（TIER.uncommon.hl）/ 稀有收尾拍相对最后一段落点的延迟，等主星落地之类的高潮）。
 * 缺配方的卡（新卡）退回 defaultRecipe（按类型 + 角色），不报错；单测核对卡表里每张卡都有配方。
 */
import { RARITY } from '../../core/rarity.js';

/** 分档预算（规范 §2.2 数值表）。键 = RARITY 的键（单测核对一一对应）。
 *  parts 单张牌粒子峰值（× 画质系数）；k 数量系数；dur 出手到最后一粒消失的上限（ms）；lights 本卡自己追加的点光（不含舞台的受击光）；
 *  lightK / lightR 点光强度 / 半径上限；shake 本卡特效自己能追加的震屏档上限（规则伤害的震屏仍按导演）；
 *  stop 收尾段顿帧下限档（导演 HIT 表的档号；0 = 不加）；post 屏幕级瞬时效果。 */
export const TIER = Object.freeze({
  common: Object.freeze({ key: 'common', ord: 0, parts: 48, k: 1, dur: 400, lights: 0, lightK: 0.9, lightR: 220, shake: 1, stop: 0, post: null }),
  uncommon: Object.freeze({ key: 'uncommon', ord: 1, parts: 140, k: 1.5, dur: 700, lights: 1, lightK: 1.2, lightR: 280, shake: 2, stop: 0,
    post: Object.freeze({ bloom: 0.18, bloomMs: 160 }),
    // 高光拍（配方带 p: hl=秒 的罕见攻击，2026-11-22）：比稀有收尾低一档——闪光 0.22、推镜 1.025（300 ms）、暗场 0.06、顿帧 2 档、震 2 档；无慢放、无冲击帧
    hl: Object.freeze({ flash: 0.22, zoom: 1.025, zoomMs: 300, dim: 0.06, ms: 360, stop: 2, shake: 2 }) }),
  rare: Object.freeze({ key: 'rare', ord: 2, parts: 300, k: 2.2, dur: 1100, lights: 2, lightK: 1.6, lightR: 360, shake: 3, stop: 3,
    post: Object.freeze({ flash: 0.45, streak: 0.4, zoom: 1.045, zoomMs: 420, slow: 0.35, slowMs: 180, dim: 0.16, ms: 520, impact: 1 }) }),
});
export const TIER_KEYS = Object.freeze(Object.keys(TIER));
for (const k of TIER_KEYS) if (!RARITY[k]) throw new Error('vfx TIER 键不在 RARITY 里：' + k);

/** 角色 → 缺省主题。 */
export const THEME_OF = Object.freeze({ lutia: 'star', gunner: 'fire', nova: 'astro', rin: 'ice', colorless: 'neutral', duo: 'duo', token: 'neutral', curse: 'none', status: 'neutral', any: 'auto' });

/* ───────── 配方表 ───────── */
const SPEC = {
  /* —— 三人共有的起始牌（按出牌人的角色换主题与弹道） —— */
  strike: { lutia: 'hit: slash+glint | final: stardust@1', gunner: 'launch: muzzle+casing@1 | travel: tracer | hit: flameHit', nova: 'launch: muzzle | travel: tracer | hit: glint', _: 'hit: slash+glint' },
  defend: 'cast: cast | block: shield',
  guardStar: 'cast: trapSet | flip: trapFlip',

  /* —— 露缇亚（冷青星辉：剑弧 / 星屑 / 四角星芒 / 月牙） —— */
  starMark: 'hit: slash+glint | mark: fall | final: stardust@1+meteor@2',
  breakStar: 'hit: slash+glint | det: shatter | final: stardust@1',
  astroGuard: 'cast: dial | block: shield',
  vowShield: 'cast: trapSet | flip: trapFlip+halo',
  meteorSlash: 'hit: slash+glint | mark: fly | final: stardust@1',
  starRing: 'aoe: ringSweep | hit: glint | mark: fly',
  starBrand: 'hit: slash(size=1.25)+glint | final: brand | mark: fly',
  boomerang: 'cast: boomerang | hit: glint+stardust@1 | mark: fly',
  riftPierce: 'hit: pierce+glint | det: shatter',
  fallingStar: 'hit: meteor+slash(size=1.3)+glint | det: shatter | final: stardust@1',
  haloGuard: 'cast: cast | block: halo',
  stepUp: 'cast: dial | block: shield',
  haloCounter: 'cast: thornRing | block: shield',
  shieldBash: 'hit: bash+glint',
  starOath: 'cast: trapSet | flip: trapFlip+halo | block: shield',
  shieldBurst: 'cast: halo | aoe: ringSweep | hit: bash',
  toothForTooth: 'cast: thornRing+dial',
  rockHeart: 'cast: cast | block: shield',
  starEdge: 'cast: aura+risingBlades | mark: fly',
  markChamber: 'cast: cylinder+scopeSelf | mark: fly',
  dawnPact: 'cast: trapSet | flip: trapFlip+mote',
  starThorn: 'cast: trapSet | flip: trapFlip+thornRing',
  inspire: 'cast: cast+mote | block: shield',
  gatherStar: 'cast: gather | block: shield',
  guardRing: 'cast: cast | block: halo',
  starChase: 'hit: pierce+glint | mark: fly',
  starDance: 'hit: slash+glint+stardust | mark: fly | final: starWhirl@1+starburst@1 | p: hl=0.2',   // 高光（2026-11-22）：收尾五道交叉剑弧
  multiply: 'cast: cast | mark: multiply',
  echoCall: 'cast: orbit',
  swordMomentum: 'cast: aura+risingBlades',
  dawnStrike: 'hit: dawn+glint | det: shatter | final: dawnBlade@1 | p: hl=0.08',   // 高光：破晓光刃
  oathHalo: 'cast: trapSet | flip: trapFlip+halo',
  watchOath: 'cast: aura',
  thornAura: 'cast: aura+thornRing',
  meteorRain: 'aoe: meteorShower | hit: glint | det: shatter | p: hl=0.47',   // 高光：多道星陨从天而降，主星落地那一拍
  galaxyArray: 'cast: aura+galaxy@2+arrayRite@2',   // 展开：脚下星盘 + 汇聚星屑（八柄星剑扇面由 galaxy 演）
  morningOath: 'cast: aura+oathRite@2',   // 誓约：身前晨星 + 十字光芒
  auroraPierce: 'hit: aurora+glint | det: shatter | final: starburst@2',
  fullMoon: 'hit: crescent+glint | mark: fly | final: fullMoon@2',
  starSea: 'cast: aura+starSeaRite@2',   // v1.7 星海无垠（能力）：星痕上限 +4；展开：地面星海铺开
  // v1.5（卡牌与数值岗 2026-11-21 新增）
  dustPoke: 'hit: pierce(size=0.7)+glint | final: stardust@1',
  purgeSlash: 'hit: slash+glint | mark: fly | final: purify@1',
  chainGuard: 'cast: dial | block: shield',
  starGrant: 'cast: cast+mote | mark: fly | block: shield',
  thornSigil: 'cast: aura+thornRing',
  dawnCombo: 'hit: dawn+glint | det: shatter | final: dawnBlade(size=0.85)@1 | p: hl=0.08',
  starKeep: 'cast: orbit+riverRite@2',   // 展开：星河缎带绕到身前
  oathCrown: 'cast: dial+thornRing+morningStar@2 | block: shield',
  heavenFall: 'hit: meteor+slash(size=1.35)+glint | det: shatter | final: rays@1+starburst@2',
  // v1.8（主数值岗 2026-11-22）：高光 / 切入级 = 专属收尾；其余按档
  starRule: 'cast: aura+orbit',
  starBastion: 'cast: aura+dial',
  shieldVerdict: 'hit: shieldEdge+glint | final: verdict@2 | p: hl=0.18',   // 星盾裁决：以盾为剑（稀有专属：盾化宽刃掷出 + X 字裁决）
  meteorFall: 'hit: meteorStrike+glint | det: shatter | final: meteorFinale@2 | p: hl=0.18',   // 星陨连斩：三段星陨 + 终段巨陨
  starSky: 'aoe: meteorShower | hit: glint | mark: fly | final: starburst@2 | p: hl=0.54',   // 稀有收尾拍等主星落地

  /* —— 菲尔（橙黄火焰：枪口焰 / 焰尾弹道 / 转轮火花 / 弹壳 / 玫瑰火）；guns=2 = 双枪交替开火 —— */
  twinShot: 'launch: muzzle+casing@1 | travel: tracer | hit: flameHit | det: shatter | p: guns=2',
  flare: 'travel: flareShell | hit: flash | mark: fly',
  chamber: 'cast: cylinder+casing@1 | block: shield',
  rapidFire: 'launch: muzzle+cylinder@1 | travel: tracer | hit: flameHit',
  overwatch: 'cast: trapSet | flip: trapFlip+counterShot',   // 火力掩护（v2）：搭档出手后翻开 = 菲尔朝同一目标开一枪（TRAP_FLIP.src = 那张牌的目标；不是护盾）
  twinBurst: 'launch: muzzle+casing@1 | travel: flameTracer | hit: flameHit | status: ignite | p: guns=2',
  sparkSpray: 'launch: muzzle | aoe: spray | hit: flameHit | status: ignite',
  heatWave: 'cast: heatWave | block: shield | status: ignite',
  burnOut: 'launch: muzzle | travel: tracer | hit: consume+flameHit',
  tracer: 'launch: muzzle | travel: flameTracer | hit: flameHit | mark: fly | status: ignite',
  ignite: 'launch: muzzle | travel: flameTracer | hit: flameHit | det: flame | status: ignite',
  blastShell: 'launch: muzzle | travel: tracer | hit: blast(size=0.7) | det: flame',
  flameCurtain: 'cast: trapSet | flip: trapFlip+counterShot(flame=1) | status: ignite',   // 焰弹追射（v2）：翻开 = 朝同一目标补一发焰弹（原火墙在身前升起，读起来像挡刀，去掉）
  volley: 'launch: muzzle+cylinder@1 | travel: tracer | hit: flameHit | p: guns=2',
  reloadCover: 'cast: cylinder+casing | block: shield',
  fireLine: 'cast: trapSet | flip: trapFlip+counterShot+cylinder',   // 火线换弹（v2）：搭档出手后翻开 = 朝同一目标补一枪 + 装填
  openingShot: 'launch: muzzle | travel: tracer | hit: flameHit+glint',
  beaconShell: 'travel: flareShell | hit: flash | mark: fly',
  stoke: 'cast: heatWave | block: shield | status: ignite',   // v1.7 添薪：全体点火 + 灼烧上限 +2
  roseRapid: 'launch: muzzle+casing@1 | travel: flameTracer | hit: flameHit+petals | final: rose@1 | status: ignite | p: guns=2,hl=0.1',
  wildfire: 'cast: cast | aoe: spread | status: ignite',
  ember: 'cast: aura+embers',
  starSpark: 'cast: cast | aoe: starSpark | block: shield | status: ignite',
  flowBarrage: 'aoe: barrage | hit: flameHit | det: flame | final: flameSweep@1 | status: ignite | p: hl=0.1',   // 高光：火焰横扫
  fullBarrage: 'launch: muzzle+cylinder@1+casing@1 | travel: flameTracer | hit: flameHit | final: muzzleStorm@1+blast(size=0.7)@1 | p: hl=0.08',   // 高光：五道弹线齐射
  ammoBelt: 'cast: aura+cylinder',
  coBurn: 'cast: aura+embers',
  steadyAim: 'cast: scopeSelf | block: shield',
  chainFuse: 'launch: muzzle | travel: tracer | hit: blast(size=0.6) | det: flame | final: fuseChain@1 | p: hl=0.2',   // v1.7 连锁引信：主目标引爆 + 其余有星痕的敌人连锁
  roseBloom: 'launch: muzzle | aoe: roseBloom@2 | hit: flameHit+petals | status: ignite',
  flameRounds: 'cast: gunFlame+loadRite@2',   // 展开：六发焰弹排成转轮
  starShells: 'cast: aura+orbitShells+shellRite@2',
  heartBlast: 'cast: heart@1 | launch: muzzle | travel: flameTracer | hit: blast | det: flame | final: rose@2 | status: ignite',
  // v1.5（卡牌与数值岗 2026-11-21 新增）
  clearChamber: 'cast: cylinder+casing+purify@1 | block: shield',
  snapShot: 'launch: muzzle | travel: tracer | hit: flameHit | status: ignite',
  ammoNest: 'cast: aura+cylinder',
  fuseShell: 'travel: flareShell | hit: flameHit | mark: fly | final: starFlare@1 | p: hl=0',   // 高光：星形焰火
  whirlFlame: 'launch: muzzle+cylinder | aoe: spray | hit: flameHit | final: flameWhirl@1 | status: ignite | p: guns=2,hl=0.38',   // 高光：火焰旋涡
  sideFire: 'cast: trapSet | flip: trapFlip+counterShot+cylinder',   // 预判射击（v2）：敌方回合开始时翻开 = 朝意图伤害最高的敌人开枪 + 装填（原两人护盾 duoShield 去掉）
  eternalFlame: 'cast: gunFlame+embers+coreRite@2 | status: ignite',
  furnaceHeart: 'cast: gunFlame+embers@1+furnaceRite@2',   // v1.7 焚天炉心（能力）：灼烧上限 +4、溢出成伤害；展开：脚下火圈 + 焰心
  crossFire: 'launch: muzzle+casing@1 | travel: flameTracer | hit: flameHit+glint | final: blast(size=0.6)@2 | p: guns=2',
  flareEcho: 'launch: muzzle | travel: flareShell | hit: blast(size=0.8) | det: flame | final: rose(size=0.8)@2',
  // v1.8（主数值岗 2026-11-22）
  forgeShot: 'launch: muzzle | travel: flameTracer | hit: flameHit',
  quickLoad: 'cast: cylinder+casing@1',
  fireControl: 'cast: aura+scopeSelf',
  chainBlast: 'launch: muzzle | travel: tracer | hit: blast(size=0.6) | det: flame | final: fuseChain@1 | p: hl=0.2',
  counterShot: 'launch: muzzle+casing@1 | travel: tracer | hit: flameHit+glint',   // 交锋射击（卡；与伏星翻开的 counterShot 母题同名不同物）
  standGround: 'cast: cylinder+scopeSelf',
  gunForest: 'cast: gunFlame+forestRite@2',   // 枪林（稀有专属展开：身前竖起七支枪管依次开火）
  sunWind: 'cast: heatWave@1 | aoe: barrage | hit: consume+flameHit | status: ignite',

  /* 凛（冰：主题行 R.ice / R.iceLt，星芒 → 六角霜晶、碎片 → 冰棱，见 vfx_play themeRows / themeCells）：碎冰用细斩与霜晶，
   * 重剑 = 出牌时 frostCharge 蓄势（寒气凝到剑上、剑尖霜晶停住）→ 命中 frostCleave 宽弧猛落、冰屑四溅；扩散用 frostSpread 冰棱弹头 + 寒雾拖尾。
   * 不用 spread（燎原的火苗弹头）、crescent（露缇亚月牙 + 月尘）、meteor（星陨）——特效美术 2026-11-23，审核_凛特效卡面演员_1123。 */
  coldEdge: 'hit: slash+glint | mark: fall',
  iceCleave: 'hit: slash+glint | det: shatter',
  cleaveMountain: 'cast: frostCharge | hit: frostCleave(size=1.2)',
  frostGuard: 'cast: gather | block: shield',
  iai: 'cast: trapSet | flip: trapFlip | hit: frostBlade(size=1.1)',
  frostFlurry: 'hit: pierce+glint | final: stardust@1',
  rimeTide: 'cast: ringSweep | block: halo',
  rimeCut: 'hit: slash+stardust',
  coldWake: 'cast: glint+mote',
  shatter: 'hit: pierce+glint | final: stardust',
  glacierBlade: 'hit: slash+glint | final: frostCleave(size=0.85)@1',
  frostVine: 'cast: frostSpread+mote | block: halo',
  rimeSight: 'cast: gather+glint',
  iceLock: 'cast: gather+thornRing',
  frostHeart: 'cast: aura+glint',
  winterComing: 'cast: aura+frostSpread+stardust',
  thousandFrost: 'aoe: ringSweep | hit: slash+glint | final: stardust',
  glacierFall: 'aoe: frostSpread | hit: pierce+glint | final: iceFall@2',
  whiteSilence: 'cast: aura+halo+stardust',
  swordRest: 'cast: gather | block: shield',
  fullArc: 'cast: frostCharge | hit: frostCleave',
  stillBreath: 'cast: gather+glint | block: shield',
  sunderPeak: 'cast: frostCharge | hit: frostCleave(size=1.35)',
  crescent: 'cast: trapSet | flip: trapFlip | hit: frostBlade',
  whetEdge: 'cast: glint | hit: slash',
  drawBlade: 'cast: risingBlades+glint',
  chargeSlash: 'cast: trapSet | flip: trapFlip | hit: frostBlade(size=1.4)',
  stillWater: 'cast: aura+gather',
  winterSever: 'cast: frostCharge | hit: frostCleave(size=1.5) | final: pierce',
  snowHorizon: 'cast: frostCharge | hit: frostCleave(size=1.2) | final: frostLine@2',
  moonReservoir: 'cast: gather+halo | block: shield',
  frostPlate: 'cast: gather | block: halo',
  guardPartner: 'cast: mote+halo | block: shield',
  iceParry: 'hit: slash+glint | final: halo',
  rimeShell: 'cast: aura+thornRing',
  iceVest: 'cast: halo+gather',
  frostSpike: 'hit: pierce+glint | final: stardust@1',
  shedShard: 'cast: frostCharge | hit: frostCleave(size=1.15) | final: stardust@1',
  frostCounter: 'cast: trapSet | flip: trapFlip | hit: frostBlade(size=1.05)',
  iceRampart: 'cast: aura+shield',
  armorBloom: 'aoe: ringSweep | hit: pierce+glint | final: stardust',
  mirrorWall: 'cast: aura+halo+thornRing',
  whiteFortress: 'cast: ringSweep | block: shield',
  frostMark: 'hit: slash+glint | mark: fly',
  iceSpur: 'hit: pierce+glint | mark: fall',
  coldLight: 'hit: slash+glint | final: stardust@1',
  breakIce: 'cast: frostCharge | hit: frostCleave | det: shatter',
  unsealOne: 'cast: gather+halo',
  coldOpening: 'hit: pierce+slash',
  silentNight: 'cast: gather+mote | block: halo',
  threeRings: 'cast: aura+thornRing+gather',
  starfallIce: 'aoe: frostSpread | hit: slash+glint | mark: fall | final: stardust@2',

  /* —— 诺瓦（暂用无色主题；本次闭环不出场） —— */
  stargaze: 'cast: cast | mark: fall',
  pinShot: 'launch: muzzle | travel: tracer | hit: scope+glint | det: shatter',
  starGuide: 'cast: trapSet | flip: trapFlip+scope',
  starGift: 'cast: cast+mote',
  dawnOmen: 'cast: trapSet | flip: trapFlip+mote',
  starTide: 'cast: aura+tide',

  /* —— 通用（无色） —— */
  starWall: 'cast: cast | block: shield',
  starBurst: 'aoe: starBurstAll | hit: glint',
  purify: 'cast: purify',
  weakSpot: 'cast: scope',
  coreOverload: 'cast: overload',
  starPath: 'cast: cast',
  rewind: 'cast: rewind',
  tideResonance: 'cast: aura+orbit',   // v1.7 星潮共鸣（通用能力）：三种上限各 +2
  emberSpark: 'cast: cast+embers',
  dustOff: 'cast: purify',

  /* —— 双人卡（青琥珀两股交汇：左股 = 出牌人色，右股 = 搭档色） —— */
  concert: 'hit: duo+glint',
  guideHome: 'cast: duo(size=0.7) | mark: fly | block: shield',
  heartShield: 'cast: duoMotes | block: duoShield',
  cover: 'cast: trapSet | flip: trapFlip+duoShield',
  syncDraw: 'cast: duoMotes',
  syncStar: 'cast: duoMotes | block: shield',   // v1.7 星引双轨：你检索刻印牌、搭档检索引爆牌
  guardBlade: 'hit: duo+glint',
  twinWings: 'cast: duoWings',
  crossDet: 'hit: duo+glint | det: cross | final: duoBurst@2',
  twinBarrier: 'cast: trapSet | flip: trapFlip+duoShield+duoBurst@1',
  cableStrike: 'hit: duo(size=0.8)+glint | block: duoShield',
  twinCrown: 'cast: duoMotes+duoWings | block: duoShield',

  /* —— 小样的机制演示（不是卡；id 以 _ 开头，卡表里没有）—— */
  _mark: 'mark: fly', _det: 'det: shatter', _burn: 'status: ignite', _block: 'block: shield', _trap: 'cast: trapSet | flip: trapFlip+halo@1+starburst@2',

  /* —— 衍生 / 诅咒 —— */
  starCharm: 'flip: trapFlip',
  curse1: '',
  dawnBrand: '',
  chill: '',
  /* —— 第三幕状态牌（敌人塞进弃牌堆）：冻伤打出 = 一口霜气散掉；回声打出 = 给搭档的盾；炫目不能打出 —— */
  frostbite: 'cast: cast',
  echoCard: 'cast: cast | block: shield',
  dazzle: '',
  /* —— 终幕（第四幕）新牌（特效美术 2026-11-21 补：卡表新增即补配方）：旧日回响 = 状态牌打出抽 1（施放刻环）；啾比的助攻 = 衍生牌抽 1（施放 + 一颗星屑飞向搭档） —— */
  pastEcho: 'cast: cast',
  chubiAssist: 'cast: cast+mote',
};

const PHASES = Object.freeze(['cast', 'launch', 'travel', 'hit', 'final', 'aoe', 'det', 'mark', 'block', 'flip', 'status']);
export { PHASES };

/** '母题(k=v)@n' → { m, min, a }。 */
export function parseMotif(tok) {
  const t = tok.trim();
  const mm = /^([A-Za-z]+)(?:\(([^)]*)\))?(?:@(\d))?$/.exec(t);
  if (!mm) throw new Error('配方母题写错：' + tok);
  const a = {};
  if (mm[2]) for (const kv of mm[2].split(',')) { const [k, v] = kv.split('='); a[k.trim()] = isNaN(+v) ? v.trim() : +v; }
  return Object.freeze({ m: mm[1], min: mm[3] ? +mm[3] : 0, a: Object.freeze(a) });
}
/** 配方字符串 → { phases: {阶段: [母题…]}, p: {…} }。 */
export function parseRecipe(str) {
  const out = { p: {} };
  for (const k of PHASES) out[k] = [];
  if (!str) return out;
  for (const seg of String(str).split('|')) {
    const i = seg.indexOf(':');
    if (i < 0) continue;
    const key = seg.slice(0, i).trim(), val = seg.slice(i + 1).trim();
    if (!val) continue;
    if (key === 'p') { for (const kv of val.split(',')) { const [k, v] = kv.split('='); out.p[k.trim()] = isNaN(+v) ? v.trim() : +v; } continue; }
    if (PHASES.indexOf(key) < 0) throw new Error('配方阶段写错：' + key + '（' + str + '）');
    if (key === 'det' || key === 'mark' || key === 'block') { out[key] = [Object.freeze({ m: val, min: 0, a: Object.freeze({}) })]; continue; }   // 样式名
    out[key] = val.split('+').map(parseMotif);
  }
  return out;
}

/** 按类型 + 角色的缺省配方（新卡还没写配方时）。 */
export function defaultSpec(card, theme) {
  if (!card) return '';
  if (card.type === 'trap') return 'cast: trapSet | flip: trapFlip';
  if (card.type === 'power') return 'cast: aura';
  if (card.type === 'curse') return '';
  if (card.type === 'attack') {
    if (card.fx === 'shot' || theme === 'fire') return 'launch: muzzle | travel: tracer | hit: ' + (theme === 'fire' ? 'flameHit' : 'glint');
    if (card.aoe) return 'aoe: ringSweep | hit: glint';
    return theme === 'duo' ? 'hit: duo' : 'hit: slash+glint';
  }
  return card.block || card.blockAny || card.blockAlly || card.blockBoth ? 'cast: cast | block: shield' : 'cast: cast';
}

const CACHE = new Map();
/**
 * 一张卡在某位角色手里的配方。
 * @param {object} card   卡表定义（cards.js）
 * @param {string} charId 出牌人的角色键（lutia / gunner / nova）；起始牌按它换主题
 * @returns {{ id, phases…, p, theme, tier, rarity, has }} has = 配方表里有专属配方
 */
export function recipeFor(card, charId) {
  if (!card) return null;
  const key = card.id + '|' + (charId || '');
  if (CACHE.has(key)) return CACHE.get(key);
  let spec = SPEC[card.id], has = spec !== undefined;
  let theme = THEME_OF[card.char] || 'neutral';
  if (theme === 'auto') theme = THEME_OF[charId] || 'neutral';
  if (spec && typeof spec === 'object') spec = spec[charId] || spec._;
  if (spec === undefined) spec = defaultSpec(card, theme);
  const r = parseRecipe(spec);
  if (r.p.theme) theme = r.p.theme;
  const rarity = TIER[card.rarity] ? card.rarity : 'common';
  const out = Object.freeze(Object.assign(r, { id: card.id, theme, rarity, tier: TIER[rarity], has, spec }));
  CACHE.set(key, out);
  return out;
}
/** 配方表原文（规范表格生成、单测用）。 */
export function specOf(id) { return SPEC[id]; }
export const RECIPE_IDS = Object.freeze(Object.keys(SPEC));
