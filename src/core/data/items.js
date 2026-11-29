/* 星露（一次性主动道具，v1.8 构筑改版；卡牌与数值岗 2026-11-22，设计 doc/twin-spire/design/构筑改版_v1.8.html「星露」页）。
 * 织星者遗迹里凝结的星辉露滴。世界观"异源共鸣"：投给搭档时效果 × ITEM_ALLY_MUL（自己的星辉对自己只起一半共鸣）。
 * 用星露不耗能量、不算出牌；只能在自己的己方回合用（星魂 / 倒下不能用）。敌人目标、首领星位盘、两人同享的不吃 +50%。
 *
 * 字段：
 *   id, name, rarity（common / uncommon / rare，复用卡牌品级）
 *   target   'ally'   自己或搭档（选搭档 = 投给搭档 +50%）
 *            'enemy'  一名存活敌人
 *            'board'  首领星位盘（target 给 null；没有星位盘 / 合体技已用过不能用）
 *            'both'   两人同享（target 给 null）
 *   fx       效果：heal / block / draw / energy（本回合，不计输送上限）/ mark（使用者颜色的星痕）/ burn / vuln / weak /
 *            load（装填）+ ammoCapUp（本场转轮上限，走 p.bc.ammoCapUp）/ wardCut（目标星障 −N%，不低于 0）/ form（星位盘连星进度 +N）
 *   outOfBattle  战斗外也能喝（只有回复类）
 * 规则在 engine（useItem 指令）；局内持有在 run.P[pid].items（瓶位数组，空位 null）。 */
export const ITEM_SLOTS = 2;
export const ITEM_ALLY_MUL = 1.5;
/** 局内掉落 / 商店：普通战胜利基础掉率 25%，每次没掉 +10%、掉了 −10%（夹在 0–100%）；精英 / 星蚀之夜掉率再 +elite；掉落品级权重；商店每人货架 2 瓶。
 *  v1.8 平衡（卡牌与数值岗 2026-11-22）：40% 起 + 精英必掉时，第一幕每局两人用掉约 5 瓶、中点 +17 个点，太猛 → 20% 起、精英 +25%，商店 60 / 85 / 110。 */
export const ITEM_DROP = Object.freeze({ base: 0.3, step: 0.1, elite: 0.45, rarityW: Object.freeze([['common', 58], ['uncommon', 30], ['rare', 12]]), shelf: 2,
  price: Object.freeze({ common: 50, uncommon: 75, rare: 100 }) });

const I = (o) => Object.freeze({ outOfBattle: false, char: null, ...o, fx: Object.freeze(o.fx) });
export const ITEMS = Object.freeze({
  // —— 普通：即时救命、爆发与清场对策 ——
  lightDew:    I({ id: 'lightDew',    name: '回光星露', rarity: 'common',   target: 'ally',       fx: { heal: 12 }, outOfBattle: true }),
  stoneDew:    I({ id: 'stoneDew',    name: '磐星露',   rarity: 'common',   target: 'ally',       fx: { block: 14 } }),
  swiftDew:    I({ id: 'swiftDew',    name: '迅星露',   rarity: 'common',   target: 'ally',       fx: { draw: 3 } }),
  strikeDew:   I({ id: 'strikeDew',   name: '裂星露',   rarity: 'common',   target: 'enemy',      fx: { dmg: 20 } }),
  novaDew:     I({ id: 'novaDew',     name: '星爆露',   rarity: 'common',   target: 'allEnemies', fx: { aoeDmg: 12 } }),
  markDew:     I({ id: 'markDew',     name: '刻星露',   rarity: 'common',   target: 'enemy',      fx: { mark: 4 } }),
  burnDew:     I({ id: 'burnDew',     name: '焚星露',   rarity: 'common',   target: 'enemy',      char: 'gunner', fx: { burn: 8, burnCapUp: 2 } }),
  bindDew:     I({ id: 'bindDew',     name: '缚星露',   rarity: 'common',   target: 'enemy',      fx: { weak: 3 } }),
  // —— 罕见：整场质变、关键节奏与角色破局 ——
  blazeDew:    I({ id: 'blazeDew',    name: '炽星露',   rarity: 'uncommon', target: 'ally',       fx: { energy: 2 } }),
  mightDew:    I({ id: 'mightDew',    name: '战星露',   rarity: 'uncommon', target: 'ally',       fx: { str: 2 } }),
  aegisDew:    I({ id: 'aegisDew',    name: '星盾凝露', rarity: 'uncommon', target: 'ally',       fx: { endBlock: 4 } }),
  recallDew:   I({ id: 'recallDew',   name: '溯光露',   rarity: 'uncommon', target: 'ally',       fx: { recover: 1, energy: 1 } }),
  shatterDew:  I({ id: 'shatterDew',  name: '碎障星露', rarity: 'uncommon', target: 'enemy',      fx: { vuln: 3, wardCut: 15 } }),
  chamberDew:  I({ id: 'chamberDew',  name: '满膛星露', rarity: 'uncommon', target: 'ally',       char: 'gunner', fx: { load: 3, ammoCapUp: 1 } }),
  frostDew:    I({ id: 'frostDew',    name: '极寒星露', rarity: 'uncommon', target: 'enemy',      char: 'rin', fx: { frost: 4, selfEdge: 2, selfArmor: 2 } }),
  // —— 稀有：逆转战局级破格星露 ——
  mirrorDew:   I({ id: 'mirrorDew',   name: '镜星露',   rarity: 'rare',     target: 'ally',       fx: { dupCard: 1, draw: 1 } }),
  voidDew:     I({ id: 'voidDew',     name: '虚空星露', rarity: 'rare',     target: 'ally',       fx: { halfDmg: 1, block: 12 } }),
  coreShard:   I({ id: 'coreShard',   name: '星核碎片', rarity: 'rare',     target: 'board',      fx: { form: 1 } }),
  resonDew:    I({ id: 'resonDew',    name: '共鸣星露', rarity: 'rare',     target: 'both',       fx: { draw: 2, energy: 2 } }),
});
export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));

/** 投给搭档时 +50% 的数值（向下取整）；ally = false 时原值。只对 target 'ally' 的星露有意义。 */
export const allyNum = (n, ally) => (ally ? Math.floor(n * ITEM_ALLY_MUL) : n);
const NO_ALLY_SCALE = new Set(['ammoCapUp', 'burnCapUp', 'form', 'wardCut', 'dupCard', 'halfDmg']);
/** 这瓶星露按 ally 结算后的效果数值（不改 ITEMS）。 */
export function itemFx(id, ally) {
  const it = ITEMS[id];
  if (!it) return null;
  const k = ally && it.target === 'ally';
  const out = {};
  for (const key in it.fx) {
    if (key === 'recover') out[key] = k ? it.fx[key] + 1 : it.fx[key];
    else if (key === 'draw' && it.fx.dupCard) out[key] = k ? it.fx[key] + 1 : it.fx[key];
    else out[key] = NO_ALLY_SCALE.has(key) ? it.fx[key] : allyNum(it.fx[key], k);
  }
  return out;
}
