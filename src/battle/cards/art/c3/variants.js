/* 卡面 C v3 · 逐张变体表（映射表的一部分，技术美术 2026-11-22）。
 * a = 攻击专属主体（themes3.js 的 ATTACK3 键）；key / sec = 技能 / 能力主体与副记号；trap / inner = 伏星框与框内主体；
 * bg = 背景母题（覆盖同名系列的缺省背景，"焰"系列按子主题分 heat / embers / sun / smoke / sparks）；noWeapon = 不画左下角武器。
 * 只写需要拉开差异的牌；其余走 compose.js 的缺省推导 + v2 的 THEME_MAP。 */
export const VARIANTS = {
  // —— 菲尔 · 攻击：射击组 / 贯穿组 / 环斩组 / 引爆组 / 其它，每张一个专属主体 ——
  twinShot: { a: 'twinLines' }, rapidFire: { a: 'rapid', noWeapon: true }, twinBurst: { a: 'zigzag', bg: 'heat' }, volley: { a: 'volleyWall' },
  crossFire: { a: 'crossX', bg: 'sparks', noWeapon: true }, fullBarrage: { a: 'fanOut', noWeapon: true },
  openingShot: { a: 'thread' }, snapShot: { a: 'pin' }, counterShot: { a: 'clash', noWeapon: true }, forgeShot: { a: 'grow', bg: 'embers' },
  sparkSpray: { a: 'spray', bg: 'sparks' }, whirlFlame: { a: 'vortex', bg: 'heat', noWeapon: true }, roseBloom: { a: 'bloom', noWeapon: true }, sunWind: { a: 'sunwind', bg: 'sun', noWeapon: true }, flowBarrage: { a: 'barrage', bg: 'embers', noWeapon: true },
  ignite: { a: 'fuseLit', bg: 'smoke' }, chainFuse: { a: 'chain3', noWeapon: true, bg: 'sparks' }, fuseShell: { a: 'markFuse', bg: 'smoke' }, heartBlast: { a: 'heart', bg: 'sun', noWeapon: true }, flareEcho: { a: 'echoBurst', noWeapon: true }, chainBlast: { a: 'doubleBurst', bg: 'embers' },
  burnOut: { a: 'consume', bg: 'smoke' }, tracer: { a: 'tracerArc', noWeapon: true }, beaconShell: { a: 'beacon' }, flare: { a: 'flareUp', noWeapon: true },
  // —— 露缇亚 · 劈落 / 贯穿 ——
  starMark: { a: 'starfall' }, fallingStar: { a: 'crater', noWeapon: true }, heavenFall: { a: 'shower' },
  riftPierce: { a: 'rift' }, starChase: { a: 'chase' }, auroraPierce: { a: 'aurora', noWeapon: true },
  // —— 露缇亚 · 格挡技能：星盾形态按卡指定（不再随机） ——
  astroGuard: { key: 'shieldAstro', sec: 'arrows' }, haloGuard: { key: 'shieldHalo' }, inspire: { key: 'shieldHeater', sec: 'arrows' },
  guardRing: { key: 'shieldOrbit' }, chainGuard: { key: 'shieldWall', sec: 'chain' }, oathCrown: { key: 'shieldWing', sec: 'crown' }, haloCounter: { key: 'shieldThorn' },
  // —— 菲尔 · 伏星：两张圆准星拆开 ——
  overwatch: { trap: 'escort' }, flameCurtain: { trap: 'curtain', bg: 'heat' }, fireLine: { bg: 'sparks' },
  // —— 菲尔"焰"系列技能 / 能力：背景按子主题 ——
  stoke: { bg: 'embers' }, wildfire: { bg: 'heat' }, starSpark: { bg: 'sparks' },
  ember: { bg: 'embers' }, coBurn: { bg: 'smoke' }, flameRounds: { bg: 'heat' }, starShells: { bg: 'sparks' }, furnaceHeart: { bg: 'sun' }, eternalFlame: { bg: 'smoke' },
};
// —— 第二轮：相似度自检第一轮最像的 10 对 ——
Object.assign(VARIANTS, {
  boomerang: { a: 'boomerangArc', noWeapon: true }, purgeSlash: { a: 'purge' }, starBrand: { a: 'brand', noWeapon: true },
  concert: { a: 'duet', noWeapon: true }, guardBlade: { a: 'guardBlade', noWeapon: true }, starCharm: { trap: 'turn', inner: 'core' },
  starDance: { a: 'flurry', noWeapon: true }, dustPoke: { a: 'stipple' }, meteorFall: { a: 'meteorChain' },
  thornSigil: { key: 'thornSigil' }, starRule: { key: 'scale' },
});
// —— 第三轮：第二轮最像的 10 对（多是同一个徽章 / 星环框架里主体太像） ——
Object.assign(VARIANTS, {
  starGrant: { key: 'core', sec: 'arrows' }, starSea: { key: 'core', sec: 'waves' }, shieldVerdict: { a: 'guardBlade', noWeapon: true },
  starSpark: { key: 'flameBullet', sec: 'converge', bg: 'sparks' }, haloGuard: { key: 'shieldHalo', sec: 'converge' }, haloCounter: { key: 'shieldThorn', sec: 'echo' },
  oathHalo: { trap: 'thorn', inner: 'shieldHalo' }, twinBarrier: { trap: 'mark', inner: 'twin' }, cover: { trap: 'turn', inner: 'link' },
  starSky: { a: 'skyMap', noWeapon: true }, dawnStrike: { a: 'echoBurst', noWeapon: true }, dawnCombo: { a: 'chain3', noWeapon: true }, inspire: { key: 'transfer', sec: 'arrows' }, chamber: { key: 'loadOne' },
});
/** "焰"系列没有逐张指定时，按卡种给子主题背景。 */
export const FLAME_BG = { attack: 'heat', skill: 'embers', power: 'smoke', trap: 'sparks' };
