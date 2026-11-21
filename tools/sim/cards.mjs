// 模拟用卡牌（占位数值，不是正式卡表；正式卡表在 src/core/data/cards.js）
// 游戏卡表里已有的 打击 strike / 防御 defend / 星落斩 starMark / 定位射击 pinShot / 护星 guardStar 直接用 src/core 的定义（规则单一来源）；
// 下面的占位卡经 config.cardDefs 传给规则核心，id 不得与游戏卡表重名（createBattle 会检查）。
// 字段：cost 费用；dmg 每段伤害；hits 段数；aoe 全体；block 自身格挡；blockAny 任选一名角色格挡；
// blockAlly / blockAllyHi 给队友格挡（队友是本回合敌方单体意图目标时用 Hi）；draw 抽牌；
// vuln 易伤层数（受到伤害 +50%）；weak 虚弱层数（造成伤害 -25%）；str 永久力量（能力牌）；
// linkAtk 联动：本回合队友已打出过攻击牌时，每段伤害额外 +linkAtk。
import { CARDS as GAME_CARDS, STARTER_DECK } from "../../src/core/index.js";

export const SIM_CARDS = {
  // 起始（通用联动版 D0/D1/D2 用）
  guard:   { name: "援护", cost: 1, blockAny: 7 },            // 起始联动牌：任选一名角色
  scar:    { name: "星痕斩", cost: 2, dmg: 8, vuln: 2 },       // 露缇亚起始特色（占位）
  scarP:   { name: "星痕斩+", cost: 2, dmg: 10, vuln: 3 },
  orbit:   { name: "星轨弹", cost: 1, dmg: 4, weak: 2 },       // 诺瓦起始特色（占位）
  // 普通
  pommel:  { name: "柄击", cost: 1, dmg: 9, draw: 1 },
  pommelP: { name: "柄击+", cost: 1, dmg: 10, draw: 2 },
  twin:    { name: "双斩", cost: 1, dmg: 5, hits: 2 },
  sweep:   { name: "横扫", cost: 1, dmg: 7, aoe: true },
  shrug:   { name: "护壁抽击", cost: 1, block: 8, draw: 1 },
  shrugP:  { name: "护壁抽击+", cost: 1, block: 11, draw: 1 },
  combo:   { name: "连携斩", cost: 1, dmg: 8, linkAtk: 5 },     // 联动：未触发 8（0.73B）/ 触发 13（1.18B）
  comboP:  { name: "连携斩+", cost: 1, dmg: 10, linkAtk: 6 },
  watch:   { name: "守望", cost: 1, blockAlly: 8, blockAllyHi: 11 }, // 联动：给队友
  quake:   { name: "裂地", cost: 2, dmg: 14, weak: 1 },
  // 星痕对拍（星落斩 starMark、定位射击 pinShot 在游戏卡表里）
  starMarkP: { name: "星落斩+", cost: 1, dmg: 7, mark: 3 },
  riftStab:  { name: "裂星突刺", cost: 1, dmg: 6, det: 5 },          // 普通引爆：1 费每层 ≤ 5
  starCoord: { name: "星辰坐标", cost: 1, dmg: 3, mark: 3, draw: 1 }, // 普通刻印
  // 伏星近似（契约 §5.4）：模拟里按"盖在被点名者身前"处理，意图公开时等价于给任一人 8 格挡。牌组里写 guardStar，fight() 换成这张
  // （--realtrap 画像不换：机器人真的发 setTrap，见 engine.mjs）
  guardStarSim: { name: "护星（模拟近似）", cost: 1, blockAny: 8 },
  // 罕见
  resonate:{ name: "星辉共鸣", cost: 1, str: 2, power: true },
};
for (const k in SIM_CARDS) if (GAME_CARDS[k]) throw new Error(`模拟占位卡 ${k} 与游戏卡表重名`);

/** 牌组里的游戏卡 id → 模拟要用的近似版（只有护星）。realTrap = true 时不换（真伏星）。 */
const SIM_ALIAS = { guardStar: "guardStarSim" };
export const simDeck = (ids, realTrap) => (realTrap ? ids.slice() : ids.map((k) => SIM_ALIAS[k] || k));

// 星痕版牌组（S0/S1/S2 与 D0/D1/D2 同进度）：两人都带 1 刻印 + 1 引爆 + 1 伏星起始牌（颜色跟玩家走）
// S0 = 游戏的起始牌组（src/core 的 STARTER_DECK，唯一一份；列表顺序与改造前的模拟 S0 相同，基线不变）
const S0 = STARTER_DECK.p1;
export const STAR_DECKS = {
  S0: { A: STARTER_DECK.p1, B: STARTER_DECK.p2 },
  S1: {
    A: [...S0.filter((k) => k !== "starMark"), "starMarkP", "riftStab", "pommel", "sweep"],
    B: [...S0, "starCoord", "twin", "watch"],
  },
  S2: {
    A: ["strike","strike","strike","defend","defend","defend","guardStar","starMarkP","pinShot","riftStab","pommelP","sweep","shrug","resonate","quake"],
    B: ["strike","strike","strike","defend","defend","defend","guardStar","starMark","pinShot","starCoord","twin","shrugP","riftStab","watch","sweep"],
  },
};

// 牌组：D0 起始；D1 第一幕中段（每人 3 张奖励 + 1 次升级）；D2 首领前（删 1 打击、6 张奖励、2 次升级）
export const DECKS = {
  D0: {
    A: ["strike","strike","strike","strike","defend","defend","defend","defend","scar","guard"],
    B: ["strike","strike","strike","strike","defend","defend","defend","defend","orbit","guard"],
  },
  D1: {
    A: ["strike","strike","strike","strike","defend","defend","defend","defend","scarP","guard","pommel","sweep","combo"],
    B: ["strike","strike","strike","strike","defend","defend","defend","defend","orbit","guard","twin","shrug","watch"],
  },
  D2: {
    A: ["strike","strike","strike","defend","defend","defend","defend","scarP","guard","pommelP","sweep","combo","shrug","resonate","quake"],
    B: ["strike","strike","strike","defend","defend","defend","defend","orbit","guard","twin","shrugP","watch","comboP","pommel","sweep"],
  },
};
