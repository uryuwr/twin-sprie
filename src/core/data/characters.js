/* 可选角色（v1.2：起始牌组按角色背景差异化，卡池与构筑_v1 §3.0；标志牌表在同文顶部 v1.2 决定）。
 * 唯一一份：局内流程的选角页、起始配置、奖励池、流通校验都读这里。所有角色基础值相同（RULES：75 生命 / 3 能量 / 抽 5）。
 *   deck       起始牌组（10 张，列表顺序 = uid 分配顺序）
 *   relic      起始遗物（data/relics.js）
 *   firstDet   每局第一战第一手固定的起始引爆牌（P13；其余四张照常抽）
 *   signature  标志牌（禁赠予、代买、交换）；卡定义上也标了 signature: true，两处由 tools/test_core.mjs 对账
 *   word       带进第 1 场的角色词（教学用；每人最多 1 个）
 *   poolReady  奖励池是否已在 core 实现（诺瓦不进本次闭环：false 时 rollCardReward 改用通用 / 双人池补位并告警） */
export const CHARACTERS = Object.freeze({
  lutia: Object.freeze({
    key: 'lutia', name: '露缇亚',
    deck: Object.freeze(['strike', 'strike', 'strike', 'strike', 'defend', 'defend', 'vowShield', 'starMark', 'breakStar', 'astroGuard']),   // v1.4.1：护星 → 誓约星盾
    relic: 'starHairpin', firstDet: 'breakStar', word: 'taunt',
    signature: Object.freeze(['astroGuard', 'stepUp', 'watchOath', 'morningOath']),
    poolReady: true,
  }),
  rin: Object.freeze({
    key: 'rin', name: '凛',
    deck: Object.freeze(['strike', 'strike', 'strike', 'defend', 'defend', 'coldEdge', 'iceCleave', 'cleaveMountain', 'frostGuard', 'iai']),
    relic: 'sealRing', firstDet: 'iceCleave', word: 'armor',
    signature: Object.freeze(['frostGuard', 'iceLock', 'chargeSlash', 'rimeShell']), poolReady: true,
  }),
  nova: Object.freeze({
    key: 'nova', name: '诺瓦',
    deck: Object.freeze(['strike', 'strike', 'strike', 'defend', 'defend', 'defend', 'guardStar', 'stargaze', 'pinShot', 'starGuide']),
    relic: 'brassAstrolabe', firstDet: 'pinShot', word: 'holderAttack',
    signature: Object.freeze(['starGuide', 'recoilRing', 'trapCircuit', 'mirrorArray']),
    poolReady: false,
  }),
  gunner: Object.freeze({
    key: 'gunner', name: '菲尔',
    deck: Object.freeze(['strike', 'strike', 'defend', 'defend', 'defend', 'overwatch', 'twinShot', 'flare', 'chamber', 'rapidFire']),   // v1.4.1：护星 → 警戒射击（进攻向）；为守住"起始 4 张防御类"，1 张打击换成防御
    relic: 'tracerWheel', firstDet: 'twinShot', word: 'load',
    signature: Object.freeze(['twinShot', 'fullBarrage', 'coBurn', 'roseBloom']),
    poolReady: true,
  }),
});

export const CHARACTER_KEYS = Object.freeze(Object.keys(CHARACTERS));
