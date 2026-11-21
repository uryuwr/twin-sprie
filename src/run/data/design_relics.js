/* 【临时适配数据 · TODO 规则岗】局内遗物的设计表（显示用）。
 * core 的 src/core/data/relics.js 目前只收了三人起始遗物 + 火枪少女的 3 件；精英 / 宝箱 / 商店 / 首领要抽的其余遗物还没进 core。
 * 这里原样搬运主流程灰盒 DATA 段的遗物表（work/flow_ui/extract.mjs 从《卡池与构筑_v1》§4 抽取），只给 src/run/core_adapter.js 补位：
 *   - 和 core 同名的遗物一律用 core（文案 relicView、战斗效果）；
 *   - 其余只在局内显示、进遗物栏，**不进战斗**（BattleConfig.relics 只带 core 的 id），浮窗注明战斗效果待接入。
 * 规则岗把遗物补进 core 后删掉本文件。卡牌已全部改读 core（CARDS / starterConfig / rollCardReward），本文件不再有卡表。 */
export const RELICS = [
  {"id":"r0","name":"星形发饰","rarity":"common","source":"start-lu","res":false,"text":"每场战斗开始时，对所有敌人刻印 2","flow":"刻印"},
  {"id":"r1","name":"黄铜星盘","rarity":"common","source":"start-no","res":false,"text":"每场战斗你第一次引爆时，获得 1 能量","flow":"引爆"},
  {"id":"r2","name":"浮岩护符","rarity":"common","source":"pool","res":false,"text":"你的回合结束时，若你没有格挡，搭档获得 4 格挡","flow":"通用 · D5"},
  {"id":"r3","name":"牧风人风铃","rarity":"common","source":"pool","res":false,"text":"每场战斗你盖下的前 2 张伏星不耗能量（盖给搭档也算）","flow":"N2 · D4"},
  {"id":"r4","name":"牧风人羽饰","rarity":"common","source":"pool","res":false,"text":"每场战斗第一回合，你和搭档各多抽 1 张","flow":"通用"},
  {"id":"r5","name":"荧光菌囊","rarity":"common","source":"pool","res":false,"text":"每场战斗开始时，生命最高的敌人虚弱 2；搭档第一次引爆你的星痕时，那名敌人再虚弱 2","flow":"通用 · D2"},
  {"id":"r6","name":"回响音叉","rarity":"common","source":"pool","res":false,"text":"每场战斗你的前 3 次引爆，回响 +1","flow":"N1 · D1"},
  {"id":"r7","name":"双月吊坠","rarity":"common","source":"pool","res":true,"text":"每场战斗的前 3 次引爆：被引爆星痕的主人获得 5 格挡（谁爆谁的都算）","flow":"D1"},
  {"id":"r8","name":"同心绳结","rarity":"common","source":"pool","res":true,"text":"每场战斗开始时，两人各获得 5 格挡。一人倒下时，另一人立即获得 12 格挡；唤醒费用 −1","flow":"星魂"},
  {"id":"r9","name":"星尘沙漏","rarity":"uncommon","source":"pool","res":false,"text":"第 2、4、6……个己方回合开始时，若上个己方回合搭档引爆过你的星痕，你获得 1 能量并抽 1","flow":"D1 · L1"},
  {"id":"ra","name":"晶簇护腕","rarity":"uncommon","source":"pool","res":false,"text":"每回合你第一次获得格挡时（含搭档给的），额外获得 3 格挡","flow":"L2 · D2 · D5"},
  {"id":"rb","name":"星芒戒指","rarity":"uncommon","source":"pool","res":false,"text":"每回合你第一次单次刻印 ≥ 2 层时，抽 1","flow":"L1"},
  {"id":"rc","name":"星辉碎片","rarity":"uncommon","source":"pool","res":false,"text":"每回合你打出第 3 张攻击牌时，所有敌人各刻印 1","flow":"L1 · D6"},
  {"id":"rd","name":"护星徽记","rarity":"uncommon","source":"pool","res":true,"text":"每回合，一名角色第一次把伏星盖在搭档身前时，被盖的一方立即获得 6 格挡（两人各自计次）","flow":"N2 · D2 · D4"},
  {"id":"re","name":"织星者棱镜","rarity":"rare","source":"pool","res":false,"text":"规则改写：你的全体引爆对每个敌人分别算 1 次\"引爆\"（回响加成、呼应等\"每次引爆\"类效果按敌人计，每张牌最多 3 次）","flow":"D6 · N3"},
  {"id":"rf","name":"坠星剑穗","rarity":"rare","source":"pool","res":false,"text":"规则改写：你的多段攻击，最后一段改为引爆：目标身上有搭档的星痕时，消耗它们，每层 +3（算一次引爆，留回响）","flow":"L1 · D1"},
  {"id":"rg","name":"共鸣星核","rarity":"rare","source":"pool","res":true,"text":"每个己方回合结束时，若本回合你和搭档都引爆过星痕，两人各获得 4 格挡","flow":"D1"},
  {"id":"rh","name":"虫洞罗盘","rarity":"rare","source":"pool","res":true,"text":"每场战斗开始时，你和搭档身前各出现一枚\"星辉护符\"（伏星：被攻击时获得 12 格挡，持有者抽 1；不是卡牌，翻开后消失）","flow":"D2 · N2"},
  {"id":"ri","name":"伊瑟之心","rarity":"rare","source":"boss","res":false,"text":"每回合 +1 能量。你不能在营地休憩（搭档为你守夜时可以）；穿越虫洞时你只回复 50% 已损失生命","flow":"通用"},
  {"id":"rj","name":"恒星余烬","rarity":"rare","source":"boss","res":false,"text":"规则改写：你的星痕不再减半，但在每个敌人身上最多只叠 4 层","flow":"刻印侧"},
  {"id":"rk","name":"双生星位","rarity":"rare","source":"boss","res":false,"text":"规则改写：你的伏星位 +1（3 个）；你只能把伏星盖在搭档身前","flow":"伏星侧 · D4"},
  {"id":"rl","name":"半月棱镜","rarity":"rare","source":"boss","res":false,"text":"规则改写：你的引爆只消耗目标身上一半的搭档星痕（向上取整），按消耗的层数兑现","flow":"引爆侧 · D1′"},
  {"id":"rm","name":"星盘守望","rarity":"rare","source":"boss","res":false,"text":"规则改写：回合结束时，你可以保留至多 2 张手牌（保留的牌自动亮给搭档）；你每回合少抽 1 张（不低于 4 张）","flow":"通用 · D1"},
  {"id":"rn","name":"曳光转轮","rarity":"common","source":"start-gun","requires":"gun","res":false,"text":"每场战斗你打出的第一张攻击牌：伤害 +2，结算后额外刻印 2","flow":"D1"},
  {"id":"ro","name":"备用弹匣","rarity":"common","source":"pool","requires":"gun","res":false,"text":"每场战斗开始时装填 2；搭档第一次引爆你的星痕时，再装填 1","flow":"G2"},
  {"id":"rp","name":"焰心发饰","rarity":"uncommon","source":"pool","requires":"gun","res":false,"text":"你施加灼烧时，若目标身上有搭档的星痕，灼烧 +1（每回合最多 3 次）","flow":"G1 · G3"},
  {"id":"rq","name":"双焰之誓","rarity":"uncommon","source":"pool","requires":"gun","res":true,"text":"两人各自：每回合在搭档结算过攻击牌之后，你打出的第一张攻击牌额外灼烧 3","flow":"连携"},
];
