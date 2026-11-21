/* 敌人 / 首领出招的"音效配方"：由敌人特效配方（src/battle/fx/vfx_enemy.js）推出来，挂在特效 / 导演的关键帧上（同 card_sfx.js 的做法）。
 * 特效美术 2026-11-21（音效接口见 doc/twin-spire/dev/音效接入_v2.md；新音色在 sfx_bank.js 的 en.*，atk 包）。
 *
 * 关键帧：
 *   tell  = enemyAct 那一刻（预兆：蓄力 / 锁定 / 刻环 / 拉弓 / 声纹）
 *   self  = enemyAct（施放：苏醒 / 召唤 / 复生 / 孢雾；护甲由 block 事件的 bt.block 出声，不重复）
 *   shot  = damage（出手：弹 / 光束在出手帧起音；鞭 / 坠落的音色自带 hit，排在落点 = damage + 飞行时长）
 *   hit   = damage + 飞行时长（冲击：爪 / 咬 / 砸 / 冰刺 / 斩弧 / 内爆 / 水花 / 冥火）
 *   aoe   = 第一段 damage（地面波 / 风暴）
 *   ult   = 第一段落点（大招加层 en.ult，压环境 / 音乐）
 * 飞行时长用 fx 视图发的 'fx:hit' { lead }（vfx_play.enemyHit 按挂点到目标的距离算），没有就 0。
 * 纯函数，不碰 Web Audio / DOM，node 可测。 */
import { foeRecipe } from '../battle/fx/vfx_enemy.js';

/* 敌人母题 → [音效, 相对关键帧的秒数, 音量]；null = 只是视觉（冲击星、飘散物），或由别的事件出声（护甲 → bt.block、增益 → bt.buff、霜痕 → a3.frost） */
export const FOE_MOTIF = Object.freeze({
  // —— tell / self ——
  charge: ['en.charge', 0, 1], glare: ['en.charge', 0, 0.85], lock: ['en.lock', 0, 1], sigil: ['en.sigil', 0, 1], awakenSun: ['en.sigil', 0, 1], summon: ['en.sigil', 0, 0.9],
  gust: ['en.windup', 0, 1], coil: ['en.windup', 0, 0.85], rings: ['en.ring', 0, 1], awaken: ['en.awaken', 0, 1], regrow: ['en.implode', 0, 0.8], spores: ['en.splash', 0, 0.7],
  rise: null, guard: null, empower: null, veil: null,
  // —— shot（弹 / 光束在出手帧；鞭 / 坠落 / 落雨在落点） ——
  bolt: ['en.bolt', 0, 1], beam: ['en.beam', 0, 1], thrust: ['en.slash', 0, 0.9], whip: ['en.whip', 'land', 1], dive: ['en.dive', 'land', 1], rain: ['en.bolt', 0, 0.8], frostMark: null,
  // —— hit ——
  claw: ['en.claw', 0, 1], bite: ['en.bite', 0, 1], crush: ['en.crush', 0, 1], spike: ['en.crush', 0, 0.75], arc: ['en.slash', 0, 1], cross: ['en.slash', 0, 1], mirror: ['en.slash', 0, 0.8],
  implode: ['en.implode', 0, 1], bind: ['en.whip', 0, 0.7], splash: ['en.splash', 0, 1], blaze: ['en.blaze', 0, 1], burst: null,
  // —— aoe / after ——
  wave: ['en.wave', 0, 1], storm: ['en.wave', 0, 0.85], drift: null, dust: null,
});
/** 和已有机制音效重复的，不再出敌人母题声（鸣钟的钟本身就是声纹；绞盘的钩子声就是蓄势）。 */
const SKIP = Object.freeze({ 'bellTower.ring': ['en.ring'], 'bellTower.tune': ['en.ring'], 'haulGolem.tighten': ['en.windup'], 'haulGolem.haul': ['en.windup'] });

const CACHE = new Map();
/**
 * 某只敌人某个招式的音效配方（没有专属特效配方的普通敌人 → null，走通用 bt.enemyAttack + 受击）。
 * @returns {{ key, move, ult, tell, self, shot, land, hit, aoe }}  每项 = [[音效, at 秒, 音量], …]；land = 排在落点的出手声（鞭 / 坠落）
 */
export function enemySfx(key, move, enemies) {
  const ck = key + '|' + move;
  if (CACHE.has(ck)) return CACHE.get(ck);
  const rec = foeRecipe(key, move, enemies);
  if (!rec) { CACHE.set(ck, null); return null; }
  const skip = SKIP[rec.key + '.' + move] || [];
  const pick = (list, landOnly) => {
    const out = [];
    for (const it of list || []) {
      const m = FOE_MOTIF[it.m];
      if (!m || skip.indexOf(m[0]) >= 0) continue;
      const isLand = m[1] === 'land';
      if (landOnly != null && isLand !== landOnly) continue;
      if (!out.some((x) => x[0] === m[0])) out.push([m[0], isLand ? 0 : m[1], m[2]]);
    }
    return out;
  };
  const out = Object.freeze({
    key: rec.key, move, ult: !!rec.p.ult,
    tell: pick(rec.tell).slice(0, 2), self: pick(rec.self).slice(0, 2),
    shot: pick(rec.shot, false), land: pick(rec.shot, true), hit: pick(rec.hit).slice(0, 2), aoe: pick(rec.aoe),
  });
  CACHE.set(ck, out);
  return out;
}
