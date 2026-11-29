/* 终幕 · 织星者核心：回响事件（数据）。设计 doc/twin-spire/design/终幕_v1.md §4；落地口径 doc/twin-spire/dev/终幕_落地_v1.md §4。
 * 终幕没有？节点：营地 ①、商店 ②、营地 ④ 进节点前各抽 1 个回响事件（src/run/finale.js echoBefore；按"条件满足 + 本局没用过"，
 * 带 echo: true 的（读本局经历的回响）条件命中时权重 ×2）。第 0 层"星径终点"是着陆物资（acts.js ACTS[4].landing）+ 剧情（维迦的第一封信）。
 * 结构与效果 op 同前三幕（src/run/events.js 文件头）；本表只放数据，结算由 events.js 统一做。价值比前几幕低（终幕重情绪）：每个约每人 30–50 金币当量，
 * 扣血一次 ≤ 13、不致死。id：终幕 401–411（第一幕 1–15 / 20，第二幕 201–211 / 220，第三幕 301–311 / 320）。
 * 首领战相关的效果借临时增益（op temp，core 遗物 source 'temp'）：星图碎屑 vegaShard（星位盘开盘预先点亮 1 颗）、霍克的口信 hawkWord（独行者不生效）、
 * 应急护盾核 shieldCore（第 1 回合 8 格挡）；n = 2 = 守关首领 + 经纬两场（终幕只剩这两场战斗）。 */

export const EVENTS_4 = [
  { id: 401, act: 4, name: '维迦的信', loc: '星界宽台', st: 'joint', cols: [1, 4], w: 10,
    text: '星界的风里飘来第二封信，署名还是"维迦"。信封里夹着三样东西，你们只能带走一样——另外两样会被风吹散。',
    talk: { lutia: '她把能留的都留给后来的人了。', gunner: '三样都想要……好吧，选一样！', nova: '星图碎屑上有坐标。她在给我们指路。', rin: '别贪心。挑最顺手的。' },
    opts: [
      { k: 'A', label: '星图碎屑', desc: '接下来 2 场首领战：两人各自在星位盘开盘时预先点亮 1 颗星位', fx: [{ op: 'temp', id: 'vegaShard', n: 2, name: '星图碎屑', to: 'both' }] },
      { k: 'B', label: '一包旧口粮', desc: '两人各回复 15 生命', fx: [{ op: 'heal', n: 15, to: 'both' }] },
      { k: 'C', label: '观星庭徽章', desc: '两人各 +40 金币（遗赠库认得这枚徽章）', fx: [{ op: 'gold', n: 40, to: 'both' }] }] },
  { id: 402, act: 4, name: '你们最喜欢哪颗星', loc: '星界宽台', st: 'secret', secret: 'same', cols: [1, 4], w: 10,
    text: '织机的低语从脚下传来："这一路，你们最喜欢哪颗星？"不许商量，各自在心里回答。',
    talk: { lutia: '……我想，你会和我选一样的。', gunner: '这还用问？本小姐当然选——不告诉你！', nova: '答案只有三个。我们的答案大概只有一个。', rin: '别装神秘，你心里想哪颗都写在脸上了。' },
    opts: [
      { k: '翠澜', label: '翠澜星', desc: '没选一样时：回复 10 生命', fx: [{ op: 'heal', n: 10, to: 'self' }] },
      { k: '暮阶', label: '暮阶星', desc: '没选一样时：+25 金币', fx: [{ op: 'gold', n: 25, to: 'self' }] },
      { k: '渊冰', label: '渊冰星', desc: '没选一样时：随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'self' }] }],
    same: { desc: '选了同一颗星：两人各升级 1 张自选的牌；接下来 2 场首领战，两人各自在星位盘开盘时预先点亮 1 颗星位', fx: [{ op: 'upPick', to: 'both' }, { op: 'temp', id: 'vegaShard', n: 2, name: '那颗星的光', to: 'both' }] } },
  { id: 403, act: 4, name: '线的另一头', loc: '织机外环', st: 'claim', cols: [1, 4], w: 10,
    text: '一根断开的经线在星界里飘。得有人用手捏住这一头，另一个人才接得上那一头——线很烫。',
    talk: { lutia: '我捏着。你去接，别回头。', gunner: '烫？本小姐才不怕烫！……你去接，快点！', nova: '我捏。你的手要留着开枪。', rin: '我手凉，刚好替你降降温。我来捏。' },
    opts: [
      { k: 'A', label: '捏住线', who: true, whoTxt: '捏住线', desc: '捏线的人 −10 生命；搭档升级 1 张自选的牌，并得到稀有卡三选一',
        fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'upPick', to: 'partner' }, { op: 'cardPick', rar: 'rare', to: 'partner' }] },
      { k: 'B', label: '一起接', desc: '两人各 −5 生命，各随机升级 1 张牌', fx: [{ op: 'hp', n: -5, to: 'both' }, { op: 'upRand', n: 1, to: 'both' }] },
      { k: 'C', label: '让它飘走', desc: '什么也不发生', fx: [{ op: 'note', t: '断线飘回了星界深处。' }] }] },
  { id: 404, act: 4, name: '织星者的镜子', loc: '遗赠库外廊', st: 'each', cols: [1, 4], w: 10,
    text: '一面白瓷框的镜子，照出来的不是人，是你的牌组。镜框上刻着："可重织一次。"',
    talk: { lutia: '这一路的每一张牌，都在里面。', gunner: '让本小姐看看……这张换掉！', nova: '重织会换成同品级的牌。赌一把，或者只是看看。', rin: '镜子里连你刚才皱眉的样子都照出来了。' },
    opts: [
      { k: 'weave', label: '重织 1 张', desc: '交出 1 张牌，换回一张同品级、已升级的本角色牌（随机）· 起始牌不收', fx: [{ op: 'swapPick', to: 'self' }] },
      { k: 'look', label: '照一照', desc: '回复 8 生命', fx: [{ op: 'heal', n: 8, to: 'self' }] }] },
  { id: 405, act: 4, name: '回响·风铃', loc: '星界宽台', st: 'joint', cols: [1, 4], w: 10, echo: true, cond: 'eventRelic',
    text: '星界里忽然响起一串风铃声——是翠澜星的风铃。你们带着的那件小东西，跟着轻轻响了一下。',
    talk: { lutia: '牧风人的风铃……跟着我们到了这里。', gunner: '是那只小风铃兽！它在给我们打气！', nova: '同一个频率。翠澜星的风，吹到星系中心了。', rin: '嗯。连它都在催你快点走。' },
    opts: [
      { k: 'A', label: '听风铃', desc: '两人各回复 12 生命', fx: [{ op: 'heal', n: 12, to: 'both' }] },
      { k: 'B', label: '把风铃声带进战斗', desc: '接下来 2 场首领战第 1 回合，两人各获得 8 格挡', fx: [{ op: 'temp', id: 'shieldCore', n: 2, name: '风铃的回响', to: 'both' }] }] },
  { id: 406, act: 4, name: '回响·灯火', loc: '遗赠库', st: 'joint', cols: [1, 4], w: 10, echo: true, cond: 'metSoren',
    text: '星径那头漂来一盏机关灯，灯座上刻着环阶城的纹样。是索伦——他说过，灯会找到你们。',
    talk: { lutia: '索伦的灯。他还记得我们。', gunner: '那个机关匠！……这灯做得还挺好看的嘛。', nova: '灯芯里有东西。他总是把礼物藏在机关里。', rin: '比你修的钟表靠谱多了。' },
    opts: [
      { k: 'A', label: '点亮灯芯', desc: '两人各得到罕见卡三选一（自己的卡池）', fx: [{ op: 'cardPick', rar: 'unc', own: true, to: 'both' }] },
      { k: 'B', label: '拆开灯座', desc: '灯里藏着 60 金币：两人各 +30', fx: [{ op: 'gold', n: 30, to: 'both' }] }] },
  { id: 407, act: 4, name: '回响·贝灯', loc: '星界宽台', st: 'joint', cols: [1, 4], w: 10, echo: true, cond: 'metLan',
    text: '一圈冷蓝的光从星界深处亮起，像暗海里的贝灯。澜说过，贝灯会照着回家的人。',
    talk: { lutia: '澜……她在冰下看着我们。', gunner: '是澜的贝灯！本小姐就知道她会来送行！', nova: '光的颜色和渊冰星一样。它跟了我们一路。', rin: '冷蓝的光，和你那身红倒是很搭。' },
    opts: [
      { k: 'A', label: '把光收进身体', desc: '两人最大生命各 +4', fx: [{ op: 'maxHp', n: 4, to: 'both' }] },
      { k: 'B', label: '借光照一照牌组', desc: '两人各从牌组删除 1 张牌（不涨商店删卡价）', fx: [{ op: 'removePick', to: 'both' }] }] },
  { id: 408, act: 4, name: '星魂的记忆', loc: '织机外环', st: 'joint', cols: [1, 4], w: 10, echo: true, cond: 'downed',
    text: '星界里浮起一缕星魂的微光——那是你们倒下时化成的样子。被救回来的那位，一直想说一声谢谢。',
    talk: { lutia: '那时候，是你把我拉回来的。', gunner: '……那次多亏你了。本小姐只说一次！', nova: '我记得那一刻的星光。是你的颜色。', rin: '听见了。放心，我会一直记得。' },
    opts: [
      { k: 'A', label: '说出口', desc: '倒下次数多的那位（同数看优先星）送搭档一次自选升级，并回复 10 生命', fx: [{ op: 'upPick', to: 'savior' }, { op: 'heal', n: 10, to: 'downed' }] },
      { k: 'B', label: '不说出口', desc: '什么也不发生', fx: [{ op: 'note', t: '有些话不用说出口。星魂的微光慢慢淡去了。' }] }] },
  { id: 409, act: 4, name: '没送出的礼物', loc: '遗赠库', st: 'each', cols: [1, 4], w: 10, echo: true, cond: 'gifted',
    text: '遗赠库的角落里，堆着一路上你们想送给对方、却没送出去的东西。织机把它们都记下来了。',
    talk: { lutia: '原来你也想过送我这个。', gunner: '这、这些才不是给你准备的！……拿去吧。', nova: '库存记录很清楚。每一件都标着你的名字。', rin: '挑的还挺合我手。嘴硬什么。' },
    opts: [
      { k: 'take', label: '收下一件', desc: '从搭档的卡池里罕见卡三选一（标志牌除外），加入自己的牌组', fx: [{ op: 'cardPick', rar: 'unc', from: 'partner', to: 'self' }] },
      { k: 'no', label: '不要了', desc: '', fx: [] }] },
  { id: 410, act: 4, name: '最后的星辉', loc: '最后一夜', st: 'joint', cols: [4, 4], w: 10, cond: 'gold50',
    text: '织机的一角留着一道投星辉的缝。老啾说，投进去的星辉会被织进星径里——明天就用不上钱了。',
    talk: { lutia: '明天之后，钱也带不回去了。', gunner: '全投？……好吧，本小姐向来大方！', nova: '投一半也行。我算过，差不了太多。', rin: '别忘了留两枚回去买冰沙。' },
    opts: [
      { k: 'A', label: '全部投进去', need: 50, desc: '两人各付全部金币（至少 50）：各得到一件随机罕见个人遗物', fx: [{ op: 'payPct', pct: 1, to: 'both' }, { op: 'relicRand', w: [0, 1, 0], res: false, to: 'p1' }, { op: 'relicRand', w: [0, 1, 0], res: false, to: 'p2' }] },
      { k: 'B', label: '投一半', desc: '两人各付一半金币：最大生命各 +5', fx: [{ op: 'payPct', pct: 0.5, to: 'both' }, { op: 'maxHp', n: 5, to: 'both' }] },
      { k: 'C', label: '不投', desc: '什么也不发生', fx: [{ op: 'note', t: '星辉缝慢慢合上了。' }] }] },
  { id: 411, act: 4, name: '回响·誓约', loc: '最后一夜', st: 'claim', cols: [1, 4], w: 10, echo: true, cond: 'hawkSpoke',
    text: '星界边缘亮着一座前人的信标，频率是观星庭的。霍克托你们带的那句话，还没有送到。',
    talk: { lutia: '"告诉她，我守住了。"——我来转达。', gunner: '霍克那个笨蛋……这句话，本小姐替他说！', nova: '信标还开着。说吧，她听得见。', rin: '嗯。别漏字。' },
    opts: [
      { k: 'A', label: '转达霍克的话', who: true, whoTxt: '来转达', desc: '维迦的信标回了一句话：最终首领战里，维迦的"独行者"对两人都不生效',
        fx: [{ op: 'note', t: '信标闪了三下："……收到。我认得守住约定的人。"' }, { op: 'temp', id: 'hawkWord', n: 2, name: '霍克的口信', to: 'who' }] },
      { k: 'B', label: '记在心里', desc: '两人各回复 10 生命', fx: [{ op: 'heal', n: 10, to: 'both' }] }] },
];
