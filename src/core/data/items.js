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
export const ITEM_DROP = Object.freeze({ base: 0.2, step: 0.1, elite: 0.25, rarityW: Object.freeze([['common', 65], ['uncommon', 25], ['rare', 10]]), shelf: 2,
  price: Object.freeze({ common: 60, uncommon: 85, rare: 110 }) });

const I = (o) => Object.freeze({ outOfBattle: false, ...o, fx: Object.freeze(o.fx) });
export const ITEMS = Object.freeze({
  lightDew:    I({ id: 'lightDew',    name: '回光星露', rarity: 'common',   target: 'ally',  fx: { heal: 12 }, outOfBattle: true }),
  stoneDew:    I({ id: 'stoneDew',    name: '磐星露',   rarity: 'common',   target: 'ally',  fx: { block: 12 } }),
  swiftDew:    I({ id: 'swiftDew',    name: '迅星露',   rarity: 'common',   target: 'ally',  fx: { draw: 3 } }),
  blazeDew:    I({ id: 'blazeDew',    name: '炽星露',   rarity: 'uncommon', target: 'ally',  fx: { energy: 2 } }),
  markDew:     I({ id: 'markDew',     name: '刻星露',   rarity: 'common',   target: 'enemy', fx: { mark: 3 } }),
  burnDew:     I({ id: 'burnDew',     name: '焚星露',   rarity: 'common',   target: 'enemy', fx: { burn: 6 } }),
  shatterDew:  I({ id: 'shatterDew',  name: '碎障星露', rarity: 'uncommon', target: 'enemy', fx: { vuln: 2, wardCut: 10 } }),
  bindDew:     I({ id: 'bindDew',     name: '缚星露',   rarity: 'common',   target: 'enemy', fx: { weak: 2 } }),
  chamberDew:  I({ id: 'chamberDew',  name: '满膛星露', rarity: 'uncommon', target: 'ally',  fx: { load: 3, ammoCapUp: 2 } }),
  coreShard:   I({ id: 'coreShard',   name: '星核碎片', rarity: 'rare',     target: 'board', fx: { form: 1 } }),
  resonDew:    I({ id: 'resonDew',    name: '共鸣星露', rarity: 'rare',     target: 'both',  fx: { draw: 1, energy: 1 } }),
});
export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));

/** 投给搭档时 +50% 的数值（向下取整）；ally = false 时原值。只对 target 'ally' 的星露有意义。 */
export const allyNum = (n, ally) => (ally ? Math.floor(n * ITEM_ALLY_MUL) : n);
/** 这瓶星露按 ally 结算后的效果数值（不改 ITEMS）。 */
export function itemFx(id, ally) {
  const it = ITEMS[id];
  if (!it) return null;
  const k = ally && it.target === 'ally';
  const out = {};
  for (const key in it.fx) out[key] = key === 'ammoCapUp' || key === 'form' || key === 'wardCut' ? it.fx[key] : allyNum(it.fx[key], k);
  return out;
}
