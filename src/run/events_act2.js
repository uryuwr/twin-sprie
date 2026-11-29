/* ？事件（第二幕 · 暮阶星）：数据。设计 doc/twin-spire/design/第二幕_v1.md §4（11 个 + 伏击）；落地口径 doc/twin-spire/dev/多幕框架_落地_v1.md §4。
 * 结构与效果 op 同第一幕（src/run/events.js 文件头）；本表只放数据，结算由 events.js 的 resolveEvent 统一做。
 * id：第二幕 201–211，伏击 220（第一幕占 1–14、20）。台词按"当前这一对"现取：露缇亚沉稳认真、菲尔活泼傲娇（"本小姐"）、诺瓦清冷。
 * 层窗口（§4）：前段 2–5、后段 5–9、通用 2–9；本幕的地貌：1–3 外城阶地 / 干河床，4–5 灯市街区，7–9 上城阶台 / 改建遗迹。 */

import { RIN_EVENTS } from './rin_events.js';

/** 第二幕事件固定给的遗物（core 有同 key 就用 core 的文案和效果）。 */
export const EVENT_RELICS_2 = Object.freeze({
  sorenKey: { key: 'sorenKey', name: '索伦的发条钥匙', res: true, rarity: 'common', text: '每场战斗第 1 回合，两人各获得 4 格挡' },
  balanceBadge: { key: 'balanceBadge', name: '衡律徽章', res: true, rarity: 'common', text: '两人生命比例相差 ≥ 20% 时，每回合开始生命比例较低的一方获得 4 格挡' },
  twinBeacon: { key: 'twinBeacon', name: '双塔信灯', res: true, rarity: 'common', text: '每场战斗第一次有人把伏星盖在搭档身前时，被保护的一方抽 1 张' },
  masterRule: { key: 'masterRule', name: '师傅的星规', res: false, rarity: 'common', text: '每场战斗你第一次引爆时，获得 1 能量' },
});

export const EVENTS_2 = [
  RIN_EVENTS.lamp, RIN_EVENTS.lampClaim,   // 灯库失火：菲尔 + 凛 = 各选各的（212）；其他搭档 + 凛 = 一人出面（213）
  { id: 201, act: 2, name: '长暮祭的灯谜', loc: '灯市街区', st: 'secret', secret: 'same', cols: [2, 5], w: 10,
    text: '长暮祭前夜，灯谜摊主把三盏灯推到你们面前："各提一盏，不许商量。提到同一盏，谜底就归你们。"',
    talk: { lutia: '……我想，你会提那一盏。', gunner: '灯谜？本小姐一眼就看穿了！', nova: '谜面不难。难的是猜你。', rin: '你刚看反了灯面。不过我猜得到你提哪盏。' },
    opts: [
      { k: '暖白', label: '暖白纸灯', desc: '没提到同一盏时：+30 金币', fx: [{ op: 'gold', n: 30, to: 'self' }] },
      { k: '青', label: '青釉瓷灯', desc: '没提到同一盏时：回复 12 生命', fx: [{ op: 'heal', n: 12, to: 'self' }] },
      { k: '砂金', label: '砂金铜灯', desc: '没提到同一盏时：随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'self' }] }],
    same: { desc: '提了同一盏：两人各升级 1 张自选的牌', fx: [{ op: 'upPick', to: 'both' }] } },
  { id: 202, act: 2, name: '索伦的机关偶', loc: '灯市街区', st: 'claim', cols: [3, 5], w: 10,
    text: '年轻灯匠索伦的机关偶卡在了半空，齿轮咬死了。"得有人钻进去扳一下……会被夹到。"',
    talk: { lutia: '我来，你帮我看着齿轮。', gunner: '钻进去？……好啦好啦，本小姐身手最灵活！', nova: '第三组齿轮反了。我告诉你扳哪儿。', rin: '卡住了别喊救命。我帮你在外头卡住齿轮。' },
    opts: [
      { k: 'A', label: '钻进去扳', who: true, whoTxt: '钻进去', desc: '出面的人 −10 生命；搭档得到罕见卡三选一（搭档卡池）；索伦送两人共鸣遗物「索伦的发条钥匙」',
        fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'cardPick', rar: 'unc', own: true, to: 'partner' }, { op: 'relic', key: 'sorenKey', to: 'both' }, { op: 'meet', k: 'soren' }] },
      { k: 'B', label: '一起拆开', desc: '两人各 −6 生命；索伦送两人「索伦的发条钥匙」', fx: [{ op: 'hp', n: -6, to: 'both' }, { op: 'relic', key: 'sorenKey', to: 'both' }, { op: 'meet', k: 'soren' }] },
      { k: 'C', label: '帮他叫人', desc: '什么也不发生（之后还能在上城遇到他）', fx: [{ op: 'note', t: '索伦朝你们点了点头。' }, { op: 'meet', k: 'soren' }] }] },
  { id: 203, act: 2, name: '铜衣客的传说', loc: '外城茶棚', st: 'joint', cols: [2, 5], w: 10,
    text: '茶棚里的说书人讲到"穿铜衣的客人"就停了下来，敲了敲茶碗："想听结局，先付茶钱。"',
    talk: { lutia: '铜衣客……会是我们的前辈吗？', gunner: '吊胃口！付就付，本小姐倒要听听。', nova: '黄铜星盘。是我们的人。', rin: '茶凉得快，快付钱听完。' },
    opts: [
      { k: 'A', label: '付钱听完', desc: '两人各付 30 金币，各随机升级 1 张牌；听到前人在静日门失败的故事', need: 30,
        fx: [{ op: 'pay', n: 30, to: 'both' }, { op: 'upRand', n: 1, to: 'both' }, { op: 'note', t: '"他们把一段星图刻进了门里，门却没有为他们打开。"' }] },
      { k: 'B', label: '讲你们的故事', desc: '说书人很满意：「持灯人的信任」本幕商店价格 ×0.9', fx: [{ op: 'flag', k: 'trust', mult: 0.9, t: '持灯人记住了你们：本幕商店价格 −10%' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们把茶钱放下，没等结局。' }] }] },
  { id: 204, act: 2, name: '天秤法庭', loc: '上城阶台', st: 'each', cols: [7, 9], w: 8,
    text: '持灯人的仲裁庭只认天秤：两边各放一枚"砝码"。秤平了，法庭就承认你们是一体的。',
    talk: { lutia: '我放上去的，是我真正舍得的东西。', gunner: '砝码？哼，本小姐的牌可重了！', nova: '两边的分量要一样。你懂我的意思。', rin: '别把最没用的那张塞上去糊弄天秤。' },
    opts: [
      { k: 'give', label: '放一张牌当砝码', desc: '从自己的牌组删除 1 张；两人都放 → 秤平，两人得到共鸣遗物「衡律徽章」', fx: [{ op: 'removePick', to: 'self' }] },
      { k: 'no', label: '不放', desc: '只有一人放时，秤倾：只删那张', fx: [] }],
    combo: { 'give+give': { desc: '两枚砝码，秤平了：法庭承认你们是一体的', fx: [{ op: 'removePick', to: 'both' }, { op: 'relic', key: 'balanceBadge', to: 'both' }] } } },
  { id: 205, act: 2, name: '夜市以物易物', loc: '灯市街区', st: 'each', cols: [3, 5], w: 8, cond: 'swappable',
    text: '夜市尽头的摊子不收钱，只收"带着故事的东西"：拿一张牌来，换一张同样分量、磨亮过的。',
    talk: { lutia: '换一张更适合现在的我们的牌。', gunner: '换！本小姐就喜欢新东西！', nova: '同品级、已升级。赚的。', rin: '换完别又后悔想讨回去。' },
    opts: [
      { k: 'swap', label: '换一张', desc: '交出 1 张非起始牌 → 换一张同品级、已升级的本角色牌（随机）', fx: [{ op: 'swapPick', to: 'self' }] },
      { k: 'no', label: '不换', desc: '', fx: [] }] },
  { id: 206, act: 2, name: '拂晓会的招募', loc: '上城暗巷', st: 'claim', cols: [7, 9], w: 8,
    text: '暗巷里的人掀开兜帽，袖口绣着日轮："铜衣客的后人，拂晓会需要你们。只要一个人入会就够了。"',
    talk: { lutia: '我去探探他们的底，你在外面接应。', gunner: '入会？本小姐才不……好吧，就当卧底！', nova: '他们要的是星盘。我去。', rin: '你一说谎耳朵就红。还是我去。' },
    opts: [
      { k: 'A', label: '卧底入会', who: true, whoTxt: '卧底', desc: '卧底者得到诅咒「拂晓烙印」（回合结束在手：下回合少抽 1）和稀有卡三选一；搭档 +40 金币（会费退款）',
        fx: [{ op: 'curse', id: 'dawnBrand', to: 'who' }, { op: 'cardPick', rar: 'rare', to: 'who' }, { op: 'gold', n: 40, to: 'partner' }] },
      { k: 'B', label: '一起拒绝', desc: '巷子两头被堵住：打一场普通战（困难池，正常奖励）', fx: [{ op: 'note', t: '"那就别怪我们了。"' }, { op: 'fight', pool: 'hard', bonus: 0 }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们退回了灯火通明的大街。' }] }] },
  { id: 207, act: 2, name: '双塔滑索', loc: '外城阶地', st: 'secret', secret: 'comp', cols: [2, 5], w: 10,
    text: '两座灯塔之间拉着一根滑索，对岸挂着一只灯匠箱。一人滑过去、一人拉绳才拿得回来——不许商量。',
    talk: { lutia: '我相信你会选另一边。', gunner: '要是撞了……本小姐可不负责！', nova: '你滑，我拉。我猜你也这么想。', rin: '你肯定爱滑索。绳子我来拉。' },
    opts: [
      { k: 'A', label: '滑过去', desc: '两人都滑：撞在一起，两人各 −6 生命、+25 金币', fx: [] },
      { k: 'B', label: '拉绳', desc: '两人都拉：箱子只拉回一半，两人各 +15 金币', fx: [] }],
    combo: {
      'A+B': { best: true, desc: '一人滑、一人拉：灯匠箱里是共鸣遗物「双塔信灯」', fx: [{ op: 'relic', key: 'twinBeacon', to: 'both' }] },
      'A+A': { fx: [{ op: 'hp', n: -6, to: 'both' }, { op: 'gold', n: 25, to: 'both' }] },
      'B+B': { fx: [{ op: 'gold', n: 15, to: 'both' }] } } },
  { id: 208, act: 2, name: '干河床的机关残骸', loc: '干河床', st: 'joint', cols: [2, 5], w: 10,
    text: '干河床里半埋着一具旧机关偶，胸口的光纹还在一明一暗。',
    talk: { lutia: '小心，它好像还没完全停下。', gunner: '拆了它！零件归本小姐！', nova: '光纹在充能。挖之前想好。', rin: '它眼睛刚亮了一下。手慢点。' },
    opts: [
      { k: 'A', label: '挖出来', who: true, whoTxt: '拿零件', desc: '55%：拆出一件随机普通个人遗物（给选定的人）；45%：机关偶醒来，打一场普通战（胜利后两人各多 +20 金币）',
        fx: [{ op: 'roll', p: 0.55, win: [{ op: 'note', t: '拆出了一件还能用的东西！' }, { op: 'relicRand', w: [1, 0, 0], res: false, to: 'who' }], lose: [{ op: 'note', t: '机关偶站了起来！' }, { op: 'fight', bonus: 20 }] }] },
      { k: 'B', label: '只拆零件', desc: '两人各 +12 金币', fx: [{ op: 'gold', n: 12, to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们绕开了河床。' }] }] },
  { id: 209, act: 2, name: '祭司的祝福', loc: '守阶祭司营外', st: 'joint', cols: [7, 9], w: 10,
    text: '守阶祭司玛赫在营外点灯："衡只为两个人打开。我可以为你们其中一人祝福，或者分给两个人。"',
    talk: { lutia: '给更需要的人吧。', gunner: '给、给你就是了……下次轮到我！', nova: '平分看起来公平。未必合算。', rin: '嗯。记着账，下次先给你。' },
    opts: [
      { k: 'A', dyn: 'p1', label: '为{p1}祝福', desc: '{p1}最大生命 +10', fx: [{ op: 'maxHp', n: 10, to: 'dyn' }] },
      { k: 'B', dyn: 'p2', label: '为{p2}祝福', desc: '{p2}最大生命 +10', fx: [{ op: 'maxHp', n: 10, to: 'dyn' }] },
      { k: 'C', label: '两人分', desc: '两人最大生命各 +5', fx: [{ op: 'maxHp', n: 5, to: 'both' }] },
      { k: 'D', label: '请祭司净化', desc: '两人各从牌组删除 1 张牌（不涨商店删卡价）', fx: [{ op: 'removePick', to: 'both' }] }] },
  { id: 210, act: 2, name: '灯烬雨', loc: '上城阶台', st: 'joint', cols: [5, 9], w: 10,
    text: '长暮祭到了最高潮，满城的纸灯一起升空，灯烬像细雨一样落下来。',
    talk: { lutia: '……真美。我们许个愿吧。', gunner: '接住！一颗都别浪费！', nova: '灯烬里有星辉。能用。', rin: '别仰着头乱跑，灯灰落你头发上了。' },
    opts: [
      { k: 'A', label: '接住灯烬', desc: '两人牌组各加入 1 张「灯烬」（0 费：抽 1 张，消耗），5 场战斗后离开牌组', fx: [{ op: 'tempCard', id: 'emberSpark', n: 5, to: 'both' }] },
      { k: 'B', label: '许愿', desc: '两人各回复 15 生命', fx: [{ op: 'heal', n: 15, to: 'both' }] },
      { k: 'C', label: '拾遗', desc: '两人各 +35 金币（捡起落在地上的灯坠）', fx: [{ op: 'gold', n: 35, to: 'both' }] }] },
  { id: 211, act: 2, name: '失踪的灯匠师傅', loc: '改建遗迹', st: 'claim', cols: [6, 9], w: 12, cond: 'metSoren',
    text: '索伦的师傅被关在一座机关迷宫里。一个人进去，另一个在外面报方位，才走得出来。',
    talk: { lutia: '我进去。你的声音，我听得见。', gunner: '迷宫？本小姐方向感最好了……大概。', nova: '我在外面算路线。你只管走。', rin: '你所谓的"大概"，通常指反方向。' },
    opts: [
      { k: 'A', label: '我进去', who: true, whoTxt: '进去', desc: '出面的人 −8 生命；师傅送他个人遗物「师傅的星规」', fx: [{ op: 'hp', n: -8, to: 'who' }, { op: 'relic', key: 'masterRule', to: 'who' }] },
      { k: 'B', label: '一起进', desc: '两人各 −5 生命，各得到罕见卡三选一（自己的卡池）', fx: [{ op: 'hp', n: -5, to: 'both' }, { op: 'cardPick', rar: 'unc', own: true, to: 'both' }] },
      { k: 'C', label: '交给守卫', desc: '什么也不发生', fx: [{ op: 'note', t: '守卫答应天亮前把人带出来。' }] }] },
];

/** 第二幕伏击（？节点 20%）。 */
export const AMBUSH_2 = Object.freeze({ id: 220, act: 2, name: '拂晓会伏击', loc: '上城暗巷', st: 'claim', ambush: true,
  text: '巷子两头同时亮起灯杖，持灯学徒把路堵死了。',
  talk: { lutia: '背靠背，别分开。', gunner: '来呀！本小姐早就想活动活动了！', nova: '四个。不，五个。', rin: '左边交给我。留两个给你热身。' },
  opts: [
    { k: 'A', label: '迎战', desc: '打一场普通战（困难池遭遇，正常战斗奖励）', fx: [{ op: 'fight', pool: 'hard', bonus: 0 }] },
    { k: 'B', label: '引开他们', who: true, whoTxt: '引开', desc: '出面的人 −10 生命，不用打；搭档趁乱捡到会费袋：+20 金币', fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'gold', n: 20, to: 'partner' }] }] });
