/* 卡牌的"音效配方"：由特效配方（src/battle/fx/vfx_recipes.js，品级只读卡表 rarity）推出来，挂在特效 / 导演的关键帧上。
 * 音效补完 2026-11-21（制作人：出牌瞬间只许一声轻的"离手"，武器开火 / 挥剑只在演员出手帧响一次）。
 *
 * 关键帧（都相对"这一拍的事件"——控制器在演员命中帧才放 damage，所以 damage 的时刻 = 演员出手帧，见 director.js 头注释）：
 *   cast    = cardPlay 那一刻（只给非攻击牌；攻击牌出牌只响 card.release）
 *   launch  = damage（枪口焰、弹壳、转轮；特效 vfx_play.hit 同步跑 launch）
 *   travel  = damage（焰尾 / 照明弹的飞行）
 *   hit     = damage + LEAD（有弹道的牌；特效 later(lead) 再跑 hit）；近战 = damage
 *   final   = 最后一段的 hit 时刻（满月、玫瑰火、流星……）+ 稀有度加层
 *   aoe     = 第一段 damage（攻击牌）/ cardPlay（非攻击牌）
 *   det     = detonate + DET_GATHER（引爆母题先收束 0.12 s 再炸开）
 * 母题内部的延迟（流星 0.14 s 才落地、刻印飞行 0.16 s……）直接用 vfx_motifs.js 导出的 KEYS；单测再按源码核对 KEYS 与母题里的字面量一致。
 * 纯函数，不碰 Web Audio / DOM，node 可测。 */
import { recipeFor, TIER } from '../battle/fx/vfx_recipes.js';
import { T as FXT } from '../battle/fx/timing.js';
import { KEYS } from '../battle/fx/vfx_motifs.js';   // 特效母题的关键帧常数（特效美术总监岗导出，2026-11-21）

/** 弹道飞行时间（秒）：与 fx 的 host.lead = T.shotLead / 1000 同一个来源 */
export const LEAD = FXT.shotLead / 1000;
/** 引爆母题（vfx_motifs.js M.detonate 的 const dl）：星痕先往胸口收 0.12 s 再炸开 */
export const DET_GATHER = KEYS.detGather;
/** 刻印星芒落点（M.markFly：travel 0.16 s 后 star；M.markFall：star 在 dl + 0.15） */
export const MARK_LAND = Object.freeze({ fly: KEYS.markFly, fall: KEYS.markFall, multiply: 0 });
/** 给搭档加盾：星芒先飞 0.18 s（M.shield 的 dl），盾才弹出 */
export const SHIELD_MATE = KEYS.shieldMate;

/* 母题 → [音效, 相对关键帧的秒数, 音量]；null = 这个母题只是视觉（星光、闪），不单独出声 */
export const MOTIF = {
  // —— launch / travel ——
  muzzle: ['bt.shot', 0, 1], casing: ['bt.casing', 0, 1], cylinder: ['bt.cylinder', 0, 0.9],
  flameTracer: ['bt.flameWhoosh', 0, 0.8], flareShell: ['bt.flare', 0, 1], tracer: null,
  // —— hit ——
  slash: ['bt.slashLight', 0, 1], pierce: ['bt.pierce', 0, 1], bash: ['bt.bash', 0, 1], crescent: ['bt.crescent', 0, 1],
  frostBlade: ['bt.slashHeavy', 0, 1],
  // 凛冰系母题（特效岗 2026-11-23 去火苗重做后新增）：蓄势收束 / 重剑宽弧 / 横贯寒光 / 冰棱扩散 / 冰棱坠落
  frostCharge: ['bt.gather', 0, 0.8], frostCleave: ['bt.slashHeavy', 0, 1], frostLine: ['bt.pierce', 0, 1], frostSpread: ['bt.spray', 0, 0.8], iceFall: ['bt.meteor', 0, 0.9],
  meteor: ['bt.meteor', KEYS.meteorLand, 1], dawn: ['bt.radiant', 0, 0.9], aurora: ['bt.radiant', 0, 1], flameHit: ['bt.flameHit', 0, 1],
  blast: ['bt.blast', 0, 1], consume: ['bt.burn', 0, 0.7], duo: ['bt.duoStrike', 0, 1],
  glint: null, flash: null, stardust: ['bt.stardust', 0, 0.7], scope: null, petals: null, ignite: null, shield: null, // 格挡到账时播放 bt.block
  // —— final ——
  fullMoon: ['bt.fullMoon', 0, 1], rose: ['bt.rose', 0, 1], rays: ['bt.radiant', 0, 0.8], starburst: ['bt.starburst', 0, 1],
  brand: ['bt.brand', 0, 1], purify: ['bt.purify', 0, 0.9], duoBurst: ['bt.duoBurst', 0, 1],
  // —— aoe ——
  ringSweep: ['bt.ringSweep', 0, 1], meteorRain: ['bt.meteorRain', 0.16, 1], spray: ['bt.spray', 0, 1], barrage: ['bt.barrage', 0, 1],
  spread: ['bt.heatWave', 0, 0.9], starSpark: ['bt.starburst', 0, 0.8], roseBloom: ['bt.rose', 0, 1], starBurstAll: ['bt.starburst', 0, 1],
  // —— cast（非攻击牌）——
  aura: ['bt.aura', 0, 1], dial: ['bt.dial', 0, 1], gather: ['bt.gather', 0, 1], scopeSelf: ['bt.scope', 0, 1], mote: ['bt.mote', 0, 1],
  duoMotes: ['bt.mote', 0, 1], heatWave: ['bt.heatWave', 0, 1], galaxy: ['bt.aura', 0, 1], morningStar: ['bt.aura', 0, 1],
  risingBlades: ['bt.aura', 0, 1], orbit: ['bt.aura', 0, 0.9], orbitShells: ['bt.cylinder', 0, 0.8], tide: ['bt.aura', 0, 0.9],
  embers: ['bt.flameWhoosh', 0, 0.8], gunFlame: ['bt.flameWhoosh', 0, 0.9], duoWings: ['bt.aura', 0, 1], thornRing: ['bt.bash', 0, 0.6],
  heart: ['bt.rose', 0, 0.7], overload: ['bt.starburst', 0, 1], rewind: ['bt.purify', 0, 1], boomerang: null, cast: null, trapSet: null,
  // —— flip（伏星翻开时追加）——
  counterShot: ['bt.shot', 0, 0.9], fireWall: ['bt.heatWave', 0, 1], duoShield: null, halo: null, trapFlip: null,
  // —— 高光档 / 誓约展开（特效美术 2026-11-22）——
  meteorShower: ['bt.meteorRain', 0.16, 1], dawnBlade: ['bt.radiant', 0.03, 1], starWhirl: ['bt.starburst', 0.16, 0.9],
  oathRite: ['bt.gather', 0, 1], arrayRite: ['bt.gather', 0, 0.8], starSeaRite: ['bt.gather', 0, 1], riverRite: ['bt.gather', 0, 0.9],
  loadRite: ['bt.cylinder', 0.12, 1], shellRite: ['bt.cylinder', 0.1, 0.8], furnaceRite: ['bt.heatWave', 0.1, 0.9], coreRite: ['bt.rose', 0.12, 0.8],
  shieldEdge: ['bt.bash', 0, 0.8], verdict: ['bt.blockBreak', 0.18, 1], meteorStrike: ['bt.meteor', KEYS.meteorLand, 0.9], meteorFinale: ['bt.meteorRain', 0.18, 1], forestRite: ['bt.cylinder', 0.12, 1],
  flameSweep: ['bt.heatWave', 0, 0.9], muzzleStorm: ['bt.barrage', 0, 0.9], fuseChain: ['bt.blast', 0.2, 0.7], starFlare: ['bt.starburst', 0, 0.9], flameWhirl: ['bt.heatWave', 0.1, 0.8],
};
/** 武器类母题（开火 / 挥剑本身）：配方里一个都没有时，按出牌人补一个缺省武器声（菲尔开火 / 其他人挥剑），保证"每段命中都有且只有一声武器声" */
const WEAPON = new Set(['muzzle', 'slash', 'pierce', 'bash', 'crescent', 'duo', 'shieldEdge', 'frostCleave', 'frostLine']);   // shieldEdge：星盾裁决以盾为剑，盾击声就是这一下的武器声   // 只有这些母题本身就是"开火 / 挥剑"；晨光、火焰命中、爆破这类是落点上的加层
/** 打出声：攻击牌只离手；稀有挥剑用重挥 */
const HEAVY_SIZE = 1.25;

const CACHE = new Map();
/**
 * 一张卡的音效配方。
 * @param {object} card    卡表定义（cards.js）
 * @param {string} charId  出牌人角色键
 * @returns {{ id, rarity, ord, attack, shot, lead, cast, launch, travel, hit, final, aoe, det, flip, weaponFallback }}
 *   每个阶段是 [[音效, at 秒, 音量], …]（已按品级档过滤：母题@n 只在 ord ≥ n 时出声，和特效一致）
 */
export function cardSfx(card, charId) {
  if (!card) return null;
  const key = card.id + '|' + (charId || '');
  if (CACHE.has(key)) return CACHE.get(key);
  const rec = recipeFor(card, charId);
  const ord = TIER[rec.rarity] ? TIER[rec.rarity].ord : 0;
  const attack = card.type === 'attack';
  // 一段动作可以既有斩线又有月牙。出手或命中阶段选一个武器音；收尾的武器图形只作视觉点缀。
  const weapon = attack && [...rec.launch, ...rec.hit].find(it => WEAPON.has(it.m) && it.min <= ord);
  const pick = (list) => {
    const out = [];
    for (const it of list || []) {
      if (ord < it.min) continue;
      if (attack && WEAPON.has(it.m) && it !== weapon) continue;
      let m = MOTIF[it.m];
      if (!m) continue;
      if (it.m === 'slash' && ((it.a && it.a.size >= HEAVY_SIZE) || ord >= 2 || (+card.cost || 0) >= 2 || (card.dmg || 0) >= 12)) m = ['bt.slashHeavy', 0, 1];
      if (!out.some((x) => x[0] === m[0])) out.push(m.slice());
    }
    return out;
  };
  const shot = rec.travel.length > 0 || rec.launch.length > 0;
  const out = {
    id: card.id, rarity: rec.rarity, ord, attack, shot, lead: shot ? LEAD : 0,
    cast: attack ? [] : pick(rec.cast).slice(0, 2),
    launch: pick(rec.launch), travel: pick(rec.travel), hit: pick(rec.hit), final: pick(rec.final), aoe: pick(rec.aoe),
    det: rec.det.length ? rec.det[0].m : 'shatter',
    mark: rec.mark.length ? rec.mark[0].m : 'fly',
    flip: pick(rec.flip),
    weaponFallback: null,
  };
  if (attack && !weapon) {
    const gun = charId === 'gunner' || (charId !== 'lutia' && card.fx === 'shot');
    out.weaponFallback = gun ? ['bt.shot', 0, 1] : [ord >= 2 ? 'bt.slashHeavy' : 'bt.slashLight', 0, 1];
  }
  CACHE.set(key, Object.freeze(out));
  return out;
}

/** 某段伤害要不要算"最后一段"（与 vfx_play.hit 的 last 同一判法） */
export const isLastHit = (ev) => (ev.hit | 0) >= (ev.hits | 0) || !(ev.hits > 1);
