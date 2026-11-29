/* 压力检定（v1.9，卡牌与数值岗 2026-11-22；design/构筑改版_v1.9.html「压力检定」）。
 * 每个首领 / 精英的检定招（招式 id，同一个敌人可以有几招：阶段一、阶段二各一招）：
 *   ① 输出检定：它是当前意图的那个玩家回合里，累计受到 ≥ 打断值的攻击 / 引爆 / 反击 / 伏星伤害 → 打断（这一招作废、失衡；engine.breakAtOf）；
 *   ② 防御检定：打不断时这一招照常出手（伤害按招式表，单回合上限照旧）；
 *   ③ 失败后果（fail）：出手后再结算一项永久后果——rage 狂暴 +n（它之后的检定招打断值 + 当前阶段生命 × RULES.rageStep / 层：越拖越难打断；不加伤害，单回合上限红线不受影响）/
 *      block 获得当前阶段最大生命 × 比例的格挡 / heal 回复当前阶段最大生命 × 比例。
 * 星蚀强化亚种（ENEMIES[key].strong）没有登记时：最重的一招自动成为检定招，失败 狂暴 +1（engine.checkOf）。
 * forgeDetPer：它准备指定检定招时，升级引爆牌实际消耗的搭档星痕每层再加多少首段伤害。
 * 只改这张表就能调整检定；招式本身的伤害 / 目标仍在 enemies*.js。 */
const C = (moves, fail, x) => Object.freeze({ moves: Object.freeze(moves), fail: Object.freeze(fail), ...(x || {}) });   // x.adds = 清场检定：这一招那回合清光这种部件也算打断
export const CHECKS = Object.freeze({
  // —— 第一幕 ——
  ise: C(['beam', 'pull'], { block: 0.15 }),            // 伊瑟：核心闭合
  skywing: C(['dive', 'claw'], { rage: 1 }),             // 苍翼：狂暴
  sporeQueen: C(['bloom', 'devour'], { rage: 1 }),       // 孢冠：孢林疯长
  sentinel: C(['cannon'], { rage: 1, str: 1 }),
  behemoth: C(['crush'], { block: 0.15 }, { adds: 'rock' }),   // 清场检定：碾压那回合清光浮岩 = 打断；打不断获 15% 格挡
  drone: C(['overbeam'], { heal: 0.1 }),
  hunter: C(['pierce'], { rage: 1, str: 1 }),
  // —— 第二幕 ——
  hengSun: C(['cross'], { heal: 0.1 }, { forgeDetPer: 6 }), hengMoon: C(['blade'], { heal: 0.1 }, { forgeDetPer: 6 }), hengUnion: C(['judge'], { heal: 0.1 }, { forgeDetPer: 6 }),
  huanmu: C(['sunset', 'ouro'], { rage: 1 }, { forgeDetPer: 6 }),
  qiandeng: C(['bright', 'blaze'], { heal: 0.1 }, { forgeDetPer: 6 }),
  bellTower: C(['ring'], { rage: 1, str: 1 }, { forgeDetPer: 6 }), dawnHerald: C(['dawn'], { heal: 0.12 }, { adds: 'heraldLantern', forgeDetPer: 6 }), haulGolem: C(['crash'], { block: 0.15 }, { forgeDetPer: 6 }),
  // —— 第三幕 ——
  hawk3: C(['polarNight', 'forsake'], { rage: 1 }, { forgeDetPer: 7 }),
  jian: C(['abyssCold', 'devourLight'], { block: 0.15 }, { forgeDetPer: 7 }),
  qianxu: C(['tangle', 'devour', 'dragIn'], { rage: 1 }, { forgeDetPer: 7 }),
  songWhale: C(['fall'], { block: 0.15 }, { forgeDetPer: 7 }), abyssVeil: C(['thorn'], { rage: 1, str: 1 }, { adds: 'veilMote', forgeDetPer: 7 }), anchor7: C(['suppress'], { heal: 0.12 }, { forgeDetPer: 7 }),
  // —— 终幕 ——
  loomGuard: C(['snapIse', 'snapWing', 'snapSpore', 'weaveFate'], { rage: 1 }, { forgeDetPer: 20 }),
  starTide: C(['swallow', 'tsunami'], { block: 0.15 }, { forgeDetPer: 20 }),
  shuttleLord: C(['breakLine', 'finalExam'], { heal: 0.1 }, { forgeDetPer: 20 }),
  warpLoom: C(['snapWarp'], { rage: 1 }, { forgeDetPer: 20 }),
  loomHeart: C(['weaveFate'], { block: 0.15 }, { forgeDetPer: 20 }),
});
