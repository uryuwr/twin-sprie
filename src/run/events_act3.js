/* ？事件（第三幕 · 渊冰星）：数据。设计 doc/twin-spire/design/第三幕_v1.md §4（11 个 + 伏击）；落地口径 doc/twin-spire/dev/第三幕_落地_v1.md §4。
 * 结构与效果 op 同第一幕（src/run/events.js 文件头）；本表只放数据，结算由 events.js 的 resolveEvent 统一做。
 * id：第三幕 301–311，伏击 320（第一幕 1–14、20，第二幕 201–211、220）。台词按"当前这一对"现取：露缇亚沉稳认真、菲尔活泼傲娇（"本小姐"）、诺瓦清冷。
 * 层窗口（§4，本幕 9 层，？节点在 2–4、6–8 列）：前段 2–4、后段 6–8、通用 2–8。地貌：1–2 近岸浮冰 / 3–4 冰棱山脊 + 暗海裂隙 / 5 霜港殖民塔 / 6–8 冰封殖民地 + 深海冰窟。
 * 插画：第三幕事件插画还没生图，界面按 eventArt(id) 为空回落"？"纹章（camp_event.js），接图时在 ui/event_art.js 的 EVENT_ART_KEY 里补 id。 */

/** 第三幕事件固定给的遗物（core 有同 key 就用 core 的文案和效果；这里的文案只在 core 缺失时显示）。 */
export const EVENT_RELICS_3 = Object.freeze({
  vegaDust: { key: 'vegaDust', name: '维迦的星屑', res: false, rarity: 'common', text: '首领战：每场你在星位盘上点亮的第一颗星，额外点亮一颗相邻的星位' },
  lanLamp: { key: 'lanLamp', name: '澜的贝灯', res: true, rarity: 'common', text: '"凝视：？"揭晓时，没被打的那一位获得 4 格挡并抽 1 张' },
  twinPicture: { key: 'twinPicture', name: '双星画片', res: true, rarity: 'common', text: '每场战斗第一回合，两人各获得 5 格挡' },
});

export const EVENTS_3 = [
  { id: 301, act: 3, name: '冰下的光', loc: '近岸浮冰', st: 'secret', secret: 'same', cols: [2, 4], w: 10,
    text: '冰面上凿着两个洞，各自趴下去看，冰下有光。不许商量——猜猜对方看到的是哪一种。',
    talk: { lutia: '……我看到的，你应该也看到了。', gunner: '金色的！肯定是金色的！……你那边呢？', nova: '冰的折射率不变。光不一样，是看的人不一样。', rin: '声音小点，冰下的鱼都被你喊醒了。' },
    opts: [
      { k: '金', label: '金色的光', desc: '没猜中时：+30 金币', fx: [{ op: 'gold', n: 30, to: 'self' }] },
      { k: '白', label: '白色的光', desc: '没猜中时：回复 14 生命', fx: [{ op: 'heal', n: 14, to: 'self' }] },
      { k: '蓝', label: '冷蓝的光', desc: '没猜中时：随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'self' }] }],
    same: { desc: '看到的是同一种光：两人各回复 10 生命、各升级 1 张自选的牌', fx: [{ op: 'heal', n: 10, to: 'both' }, { op: 'upPick', to: 'both' }] } },
  { id: 302, act: 3, name: '冰封的星舟舱', loc: '霜港外围', st: 'claim', cols: [3, 6], w: 10,
    text: '一具前人的逃生舱半埋在冰里，舱门只撬得开一条缝，够一个人钻进去。舱壁上刻着一个名字：维迦。',
    talk: { lutia: '我进去。你在外面，帮我看着冰。', gunner: '这么窄……好啦，本小姐个子小，我去！', nova: '舱里还有星辉读数。进去的人别碰红色的线。', rin: '别碰结霜的铁皮，当心粘手。' },
    opts: [
      { k: 'A', label: '钻进去', who: true, whoTxt: '钻进去', desc: '出面的人 −10 生命，得到个人遗物「维迦的星屑」，并找到一段航行日志',
        fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'relic', key: 'vegaDust', to: 'who' }, { op: 'meet', k: 'vegaLog' }, { op: 'note', t: '日志最后一页："如果有人找到这里——两个人，一定要是两个人。"' }] },
      { k: 'B', label: '一起撬开舱门', desc: '两人各 −6 生命、各 +30 金币（舱里的前人物资）', fx: [{ op: 'hp', n: -6, to: 'both' }, { op: 'gold', n: 30, to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们在舱门上敲了三下，像是打招呼，然后离开了。' }] }] },
  { id: 303, act: 3, name: '拾冰人的交换', loc: '冰棱山脊', st: 'each', cols: [3, 8], w: 10,
    text: '霜裔的拾冰人只收"上面的东西"：金币、一点体温，或者一张带着故事的牌。各换各的。',
    talk: { lutia: '我用我的方式换。你也一样。', gunner: '金币？体温？……本小姐两样都舍不得！', nova: '他收的东西，都比他给的便宜。除了体温。', rin: '你那点体温留着别哆嗦，换别的。' },
    opts: [
      { k: 'gold', label: '付 60 金币', need: 60, desc: '换一件随机罕见个人遗物', fx: [{ op: 'pay', n: 60, to: 'self' }, { op: 'relicRand', w: [0, 1, 0], res: false, to: 'self' }] },
      { k: 'warm', label: '付 8 生命', desc: '随机升级 2 张牌', fx: [{ op: 'hp', n: -8, to: 'self' }, { op: 'upRand', n: 2, to: 'self' }] },
      { k: 'card', label: '交出 1 张牌', desc: '换回一张同品级、已升级的本角色牌（随机）· 起始牌不收', fx: [{ op: 'swapPick', to: 'self' }] },
      { k: 'no', label: '不换', desc: '', fx: [] }] },
  { id: 304, act: 3, name: '灯窟的晚餐', loc: '灯窟外', st: 'joint', cols: [6, 8], w: 10,
    text: '霜裔请你们喝了一碗冰鱼汤。长老放下勺子："外面来的客人，想要什么回礼？"',
    talk: { lutia: '谢谢您。这碗汤……很暖。', gunner: '再来一碗！……咳，我是说，谢谢款待！', nova: '他们省下了自己的口粮。回礼别要太多。', rin: '慢点喝。嘴角还沾着葱花。' },
    opts: [
      { k: 'A', label: '好好休息', desc: '两人各回复 18 生命', fx: [{ op: 'heal', n: 18, to: 'both' }, { op: 'meet', k: 'lan' }] },
      { k: 'B', label: '长老的净化', desc: '两人各从牌组删除 1 张牌（不涨商店删卡价）', fx: [{ op: 'removePick', to: 'both' }, { op: 'meet', k: 'lan' }] },
      { k: 'C', label: '带走一罐荧光藻', desc: '两人最大生命各 +4', fx: [{ op: 'maxHp', n: 4, to: 'both' }, { op: 'meet', k: 'lan' }] }] },
  { id: 305, act: 3, name: '暗海垂钓', loc: '暗海裂隙', st: 'secret', secret: 'comp', cols: [3, 4], w: 10,
    text: '霜裔少女澜递来一根钓线和一盏诱灯："一个钓、一个诱，鱼才会上来。别商量，鱼听得见。"',
    talk: { lutia: '我相信你会拿另一样。', gunner: '本小姐当然拿……等等，你拿哪个？不许说！', nova: '诱灯在左。我不看你。', rin: '你最爱亮晶晶的，我就拿钓线吧。' },
    opts: [
      { k: 'A', label: '拿钓线', desc: '两人都拿钓线：没有诱灯，只钓上些小鱼，两人各 +20 金币', fx: [] },
      { k: 'B', label: '拿诱灯', desc: '两人都拿诱灯：光太亮，引来一条渊鳗，打一场普通战（胜后两人各多 +25 金币）', fx: [] }],
    combo: {
      'A+B': { best: true, desc: '一人钓、一人诱：澜把自己的贝灯送给了你们（共鸣遗物「澜的贝灯」）', fx: [{ op: 'relic', key: 'lanLamp', to: 'both' }, { op: 'meet', k: 'lan' }] },
      'A+A': { fx: [{ op: 'gold', n: 20, to: 'both' }, { op: 'meet', k: 'lan' }] },
      'B+B': { fx: [{ op: 'note', t: '冰下的光被搅乱了——有什么东西游了过来！' }, { op: 'meet', k: 'lan' }, { op: 'fight', bonus: 25 }] } } },
  { id: 306, act: 3, name: '冰裂', loc: '冰棱山脊', st: 'joint', cols: [2, 4], w: 10,
    text: '脚下的冰面"咔"地裂开一道缝。对岸隐约有一只前人的货箱。冲过去，还是绕远路？',
    talk: { lutia: '抓紧我的手，一起跳。', gunner: '冲！……要是掉下去你得拉我！', nova: '裂缝在扩大。要么现在，要么绕。', rin: '抓稳。我拎得动你。' },
    opts: [
      { k: 'A', label: '冲过去', desc: '60%：平安过去，两人各 +30 金币（前人货箱）；40%：掉进冰缝，两人各 −9 生命',
        fx: [{ op: 'roll', p: 0.6, win: [{ op: 'note', t: '冰面在身后塌了下去——你们已经在对岸了。' }, { op: 'gold', n: 30, to: 'both' }], lose: [{ op: 'note', t: '冰面塌了，你们一起滑进了冰缝。' }, { op: 'hp', n: -9, to: 'both' }] }] },
      { k: 'B', label: '绕远路', desc: '两人各付 20 金币（雪橇租费）', fx: [{ op: 'pay', n: 20, to: 'both' }] },
      { k: 'C', label: '让啾比探路', desc: '什么也不发生（啾比带你们找到了一条稳当的路）', fx: [{ op: 'note', t: '啾比在冰上蹦了三下，找到了最厚的那条路。' }] }] },
  { id: 307, act: 3, name: '维迦的录音', loc: '霜港殖民塔下', st: 'joint', cols: [6, 8], w: 10,
    text: '殖民塔的终端里存着一段七十年前的录音，最后一句被冰冻坏了。星盘可以修复它——要耗掉一些星辉。',
    talk: { lutia: '她想告诉后来的人一些事。我想听完。', gunner: '星辉……要用我们的？好吧，本小姐也想知道结局。', nova: '她的声音……和星盘里的签名一样。', rin: '把霜刮干净就能放。修吧。' },
    opts: [
      { k: 'A', label: '修复录音', desc: '两人最大生命各 −4；听到维迦最后的话，两人各得到稀有卡三选一',
        fx: [{ op: 'maxHp', n: -4, to: 'both' }, { op: 'note', t: '"……这里不是终点，是起点。"' }, { op: 'meet', k: 'vegaVoice' }, { op: 'cardPick', rar: 'rare', to: 'both' }] },
      { k: 'B', label: '只听能听的', desc: '听到一段航行记录，两人各 +20 金币（终端吐出的旧币）', fx: [{ op: 'note', t: '"……星图分成了四段……"' }, { op: 'gold', n: 20, to: 'both' }] },
      { k: 'C', label: '交给霜裔', desc: '霜裔记住了你们：本幕商店价格 ×0.85', fx: [{ op: 'flag', k: 'trust', mult: 0.85, t: '霜裔记住了你们：本幕商店价格 −15%' }] }] },
  { id: 308, act: 3, name: '冰魄的低语', loc: '深海冰窟', st: 'claim', cols: [6, 8], w: 8,
    text: '一团冰魄贴在耳边，反复念着前人的名字。想听清，就得让它跟着你——它很冷。',
    talk: { lutia: '我来听。它在说的，也许是她的名字。', gunner: '冷死了！……算了，本小姐来，你离远点。', nova: '它在模仿星盘的频率。让我听。', rin: '比冷的话，我比它更冷。我来。' },
    opts: [
      { k: 'A', label: '听下去', who: true, whoTxt: '听', desc: '听的人得到诅咒「寒噤」（不能打出；回合结束在手：下回合少抽 1，最少 4 张）和稀有卡三选一；搭档随机升级 1 张牌',
        fx: [{ op: 'curse', id: 'chill', to: 'who' }, { op: 'cardPick', rar: 'rare', to: 'who' }, { op: 'upRand', n: 1, to: 'partner' }] },
      { k: 'B', label: '驱散它', desc: '什么也不发生', fx: [{ op: 'note', t: '冰魄散成一片细雪，落在你们肩上。' }] }] },
  { id: 309, act: 3, name: '澜的潜冰', loc: '暗海裂隙', st: 'claim', cols: [4, 8], w: 12, cond: 'metLan',
    text: '澜要潜到冰下取回一枚贝灯。"上面得有人拉绳。或者……你们谁陪我下去？"',
    talk: { lutia: '我陪你下去。绳子交给搭档。', gunner: '下、下去？……本小姐水性可好了！大概。', nova: '冰下四度。我拉绳，你们别逞强。', rin: '你下水三秒就能游成冰棍。我下，你拉绳。' },
    opts: [
      { k: 'A', label: '我下去', who: true, whoTxt: '下去', desc: '出面的人 −10 生命；两人各得到罕见卡三选一（自己的卡池）',
        fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'cardPick', rar: 'unc', own: true, to: 'both' }] },
      { k: 'B', label: '一起下去', desc: '两人各 −7 生命，各得到罕见遗物三选一', fx: [{ op: 'hp', n: -7, to: 'both' }, { op: 'relicPick', w: [0, 1, 0], n: 3, to: 'both' }] },
      { k: 'C', label: '让澜一个人去', desc: '澜送两人各 25 金币', fx: [{ op: 'note', t: '"放心，这片冰我从小游到大。"' }, { op: 'gold', n: 25, to: 'both' }] }] },
  { id: 310, act: 3, name: '孩子们的画', loc: '冰封殖民地', st: 'each', cols: [6, 8], w: 10,
    text: '殖民地学校的墙上冻着孩子们画的画。冰化开一点，就能揭下一幅带走。各挑一幅。',
    talk: { lutia: '这幅画里有两个人……我想要这一幅。', gunner: '本小姐要最好看的那幅！……你挑哪幅？', nova: '画的是两颗星。他们七十年前就知道了。', rin: '挑你喜欢的。大不了我陪你挑同一幅。' },
    opts: [
      { k: 'stars', label: '画"两颗星"', desc: '接下来 2 场战斗第一回合，你和搭档各获得 4 格挡；两人都挑这幅 → 改为共鸣遗物「双星画片」',
        fx: [{ op: 'temp', id: 'starDrawing', n: 2, name: '两颗星的画', to: 'self' }] },
      { k: 'sea', label: '画"冰海"', desc: '回复 12 生命', fx: [{ op: 'heal', n: 12, to: 'self' }] },
      { k: 'home', label: '画"家"', desc: '随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'self' }] }],
    combo: { 'stars+stars': { desc: '两人挑了同一幅"两颗星"：把它们拼在一起，成了一张画片（共鸣遗物「双星画片」）', fx: [{ op: 'relic', key: 'twinPicture', to: 'both' }] } } },
  { id: 311, act: 3, name: '锚-7 的维修口', loc: '冰封殖民地', st: 'each', cols: [6, 8], w: 8, cond: 'gold60',
    text: '殖民地的终端还亮着，投币口上写着"维修备件 · 60"。投进去，就能调出旧仓库的东西。',
    talk: { lutia: '前人的东西，应该交到用得上的人手里。', gunner: '投币抽奖？本小姐运气最好了！', nova: '两个人一起投，权限更高。我看过终端的协议。', rin: '抽到不喜欢的，不许踹机器。' },
    opts: [
      { k: 'pay', label: '投 60 金币', need: 60, desc: '得到一件随机普通个人遗物；两人都投 → 改成一件随机罕见共鸣遗物', fx: [{ op: 'pay', n: 60, to: 'self' }, { op: 'relicRand', w: [1, 0, 0], res: false, to: 'self' }] },
      { k: 'no', label: '不投', desc: '', fx: [] }],
    combo: { 'pay+pay': { desc: '两人一起投币：终端打开了高级仓库', fx: [{ op: 'pay', n: 60, to: 'both' }, { op: 'relicRand', w: [0, 1, 0], res: true, to: 'both' }] } } },
];

/** 第三幕伏击（？节点 20%）。 */
export const AMBUSH_3 = Object.freeze({ id: 320, act: 3, name: '冰下伏击', loc: '暗海裂隙', st: 'claim', ambush: true,
  text: '冰缝里一阵翻涌，渊鳗从脚下窜了出来。',
  talk: { lutia: '站稳，背靠背。', gunner: '从下面来？！本小姐最讨厌这种了！', nova: '冰下还有。不止一条。', rin: '冻住冰口了。只剩这两条，开火。' },
  opts: [
    { k: 'A', label: '迎战', desc: '打一场普通战（困难池遭遇，正常战斗奖励）', fx: [{ op: 'fight', pool: 'hard', bonus: 0 }] },
    { k: 'B', label: '引开它们', who: true, whoTxt: '引开', desc: '出面的人 −11 生命，不用打；搭档趁机捞起冰缝里的前人钱袋：+20 金币', fx: [{ op: 'hp', n: -11, to: 'who' }, { op: 'gold', n: 20, to: 'partner' }] }] });
