/* ？事件（多幕）：第一幕数据 + 全部幕共用的纯函数结算。设计文档 doc/twin-spire/design/地图事件_第一幕_v1.md；第二幕数据在 events_act2.js（第二幕_v1 §4）。
 *
 * 结构（局内流程 §3.3，四种双人结构）：
 *   joint  共同决定：一个选项，两人投票（不一致 → 5 秒改票 → 星盘，带补偿）；带 who 的选项要指定"谁来"
 *   claim  一人付出、一人受益：选项里的"谁来"= 出面者；两人都抢着来 → 当前生命比例高的出面（同比例看优先星）
 *   secret 默契暗选：两人各自暗选、同时翻开；same = 选一样算默契，comp = 选得互补算默契；单人双控只选一次，视为默契
 *   each   各选各的：两人各选一项，分别结算；combo 表里的组合另算（例如两人都选"凑钱"）。组合缺省顶替个人效果；写 keepEach: true 的组合先照常结算两人各自的选项、再加组合效果（RUN_REV 11，灯库失火）
 *
 * 效果写成数据（op 列表），由本文件一处解释、文案从同一份数据生成（玩法系统 范例 #4）：
 *   hp n · heal pct|n · maxHp n · gold n · pay n · relic key · relicRand {w, res} · relicPick {w, n} · cardPick {rar, own}
 *   upRand n · upPick · removePick · givePick · curse {id} · flag {k, mult, t} · temp {id, n, name} · tempCard {id, n} · swapPick · meet k
 *   fight {bonus, pool} · roll {p, win, lose} · note t
 *   to：both / who（出面者）/ partner（出面者的搭档）/ self（各选各的时 = 选的人）/ dyn（"给谁"选项的对象）/ p1 / p2
 *
 * 对外：EVENTS / AMBUSH / EV_ST / eventById / eventAllowed / pickEvent / resolveEvent / resolveVotes / resolveClaims / EVENT_RELICS。
 * 随机只走 run.rs.event（选事件、随机升级、掷骰）与 flow 已有的 reward / relic / enc 流；结果确定。 */
import * as flow from './flow.js';
import { seeRelics } from './codex.js';   // 星录：临时增益的获得记录（只写本机局外进度）
import { rollCards, rollRelics, ownedRelicIds } from './rules_local.js';
import { relicDef, transferWhy, isCurse, cardDef, CURSE_ID } from './core_adapter.js';
import * as core from '../core/index.js';
import { RIN_EVENTS } from './rin_events.js';
import { EVENTS_2, AMBUSH_2, EVENT_RELICS_2 } from './events_act2.js';
import { EVENTS_3, AMBUSH_3, EVENT_RELICS_3 } from './events_act3.js';
import { EVENTS_4 } from './events_act4.js';   // 终幕回响事件（进节点前抽，src/run/finale.js echoBefore；终幕关卡岗 2026-11-21）
import { metaEventsFor, metaEventById } from './events_meta.js';   // 局外解锁的事件（归途星图「前人的足迹」档）

export const EV_ST = Object.freeze({
  joint: ['共同决定', '两人一起定一个选项（意见不一时同地图投票：5 秒改票，再由星盘决定）'],
  claim: ['一人付出、一人受益', '选"谁来"：出面的人付代价，搭档受益'],
  secret: ['默契（暗选）', '不许商量，各自暗选，同时翻开；单人双控只选一次，视为默契'],
  each: ['各选各的', '两人各自选，结果分别结算（有的组合另有结果）'],
});

/** 事件固定给的遗物（source: 'event'）。core 里有同 key 的就用 core 的文案并进战斗；没有就只显示（浮窗注"战斗效果待接入"）。
 *  强度归卡牌与数值岗（2026-11-21 对齐：windFlute 每场 ≤ 5 次、tideStone ≈ 16 V/场两人合计；core 落地前这里的文案只作显示）。 */
export const EVENT_RELICS = Object.freeze({
  fawnBell: { key: 'fawnBell', name: '风铃兽的羽铃', res: true, rarity: 'common', text: '每场战斗第一次有人被单体攻击点名时，另一人获得 4 格挡' },
  windFlute: { key: 'windFlute', name: '牧风人的信笛', res: false, rarity: 'common', text: '你盖下的伏星翻开时（含兜底），搭档下个己方回合多抽 1 张（每回合 1 次、每场 5 次）' },
  tideStone: { key: 'tideStone', name: '潮汐月石', res: true, rarity: 'common', text: '每场战斗第 3 个己方回合开始时，两人各获得 1 能量并抽 1 张' },
});
/** 兼容旧引用。 */
export const FAWN_RELIC = EVENT_RELICS.fawnBell;
export function eventRelicItem(key) {
  const d = EVENT_RELICS[key] || EVENT_RELICS_2[key] || EVENT_RELICS_3[key];
  if (core.RELICS[key]) { const v = relicDef(key); return { key, id: key, name: v.name, text: v.text, res: v.res, rarity: v.rarity, event: true }; }
  return Object.assign({ event: true }, d);
}

const ALL = ['p1', 'p2'];
const tradeable = (run, p) => run.P[p].deck.some((c) => !isCurse(c.id) && cardDef(c.id) && !transferWhy(c.id, 'trade'));
const hurtAny = (run) => ALL.some((p) => run.P[p].hp <= run.P[p].maxHp - 10);

/* ================= 事件表（第一幕 ？池 13 个 + 伏击 1 个；第 0 层"坠毁的星舟"在 flow.newRun） =================
 * cols：能出现在第几层（？节点只在 2–5、7–9 层）；w：权重；cond(run)：额外条件。
 * talk：两人开口各一句（按当前这一对的角色现取，最多 2 句）。数值口径见设计文档 §2。 */
export const EVENTS = [
  { id: 1, name: '缠住的风铃兽幼崽', loc: '荧光菌林', st: 'joint', cols: [2, 5], w: 10,
    text: '一只风铃兽幼崽被带刺的星藤缠住，铃声越来越弱。藤刺闪着星辉，徒手去解会被扎伤。',
    talk: { lutia: '别怕，我们马上把你解开。', gunner: '哼，这点小刺，本小姐才不怕！', nova: '藤刺带电。慢点，别让它挣扎。', rin: '刚才被扎得跳起来的那位，先往后退半步。' },
    opts: [
      { k: 'A', label: '一起解救', desc: '两人各 −5 生命，得到共鸣遗物「风铃兽的羽铃」', fx: [{ op: 'hp', n: -5, to: 'both' }, { op: 'relic', key: 'fawnBell', to: 'both' }] },
      { k: 'B', label: '一个人来', who: true, whoTxt: '来', desc: '出面的人 −10 生命，同样得到「风铃兽的羽铃」', fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'relic', key: 'fawnBell', to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们绕开了藤丛。' }] }] },
  { id: 2, name: '孢光蘑菇圈', loc: '荧光菌林', st: 'secret', secret: 'same', cols: [2, 5], w: 10,
    text: '蘑菇精灵从光圈里探出头："不许商量哦！各自摘一朵，猜猜对方会摘哪朵～"',
    talk: { lutia: '……我好像知道你会选哪朵。', gunner: '猜？本小姐闭着眼都猜得中！', nova: '概率三分之一。不过，我大概猜得到。', rin: '你每次都挑最亮的那个，不用猜。' },
    opts: [
      { k: '青', label: '青色蘑菇', desc: '没猜中时：+30 金币', fx: [{ op: 'gold', n: 30, to: 'self' }] },
      { k: '琥珀', label: '琥珀蘑菇', desc: '没猜中时：回复 12 生命', fx: [{ op: 'heal', n: 12, to: 'self' }] },
      { k: '白', label: '白色蘑菇', desc: '没猜中时：随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'self' }] }],
    same: { desc: '摘了同一朵：两人各回复 8 生命，并各升级 1 张自选的牌', fx: [{ op: 'heal', n: 8, to: 'both' }, { op: 'upPick', to: 'both' }] } },
  { id: 3, name: '断裂的浮岩桥', loc: '浮岩峡谷', st: 'claim', cols: [5, 9], w: 10,
    text: '浮岩桥断成两截，对岸岩缝里卡着一只星辉匣。得有人留下来扶住摇晃的浮岩。',
    talk: { lutia: '我来稳住它，你过去，小心脚下。', gunner: '扶石头这种事……好吧，就这一次！', nova: '我算过了，岩块撑得住一个人。', rin: '冻住桥面很快。你别跑滑倒就行。' },
    opts: [
      { k: 'A', label: '守桥', who: true, whoTxt: '守桥', desc: '守桥的人 −10 生命；搭档过桥取宝：罕见卡三选一（搭档卡池）+ 30 金币',
        fx: [{ op: 'hp', n: -10, to: 'who' }, { op: 'gold', n: 30, to: 'partner' }, { op: 'cardPick', rar: 'unc', own: true, to: 'partner' }] },
      { k: 'B', label: '一起冒险', desc: '两人各 −6 生命，各 +30 金币', fx: [{ op: 'hp', n: -6, to: 'both' }, { op: 'gold', n: 30, to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们没有冒险。' }] }] },
  { id: 5, name: '天眼的低语', loc: '织星者外环', st: 'claim', cols: [7, 9], w: 8,
    text: '一座织星者"天眼"在低声重复一段信号。解析它能学到东西，但那些低语会留在脑子里。',
    talk: { lutia: '信号里有坐标……也许和回家的路有关。', gunner: '听着就头疼。要听你听，我……也不是不能听。', nova: '这段编码，我解得开。代价也算得出来。', rin: '不想听就直说，我替你记下来。' },
    opts: [
      { k: 'A', label: '解析', who: true, whoTxt: '来解析', desc: '解析的人得到诅咒「星蚀低语」；搭档得到稀有卡三选一',
        fx: [{ op: 'curse', to: 'who' }, { op: 'cardPick', rar: 'rare', to: 'partner' }] },
      { k: 'B', label: '一起解析', desc: '两人各得到一张诅咒、各一次稀有卡三选一', fx: [{ op: 'curse', to: 'both' }, { op: 'cardPick', rar: 'rare', to: 'both' }] },
      { k: 'C', label: '切断信号', desc: '什么也不发生', fx: [{ op: 'note', t: '天眼暗了下去。' }] }] },
  { id: 6, name: '巨兽遗落的晶核', loc: '浮岩峡谷', st: 'joint', cols: [5, 9], w: 10,
    text: '浮岩巨兽蜕下的晶核还在发烫。牧风人愿意出价收购，也能把它劈成两半。',
    talk: { lutia: '给更需要的人吧。你的构筑缺什么？', gunner: '这么亮的东西当然给我——咳，给你也行。', nova: '集中给一个人，收益更高。问题是给谁。', rin: '热乎乎的，给你揣着刚好当暖手炉。' },
    opts: [
      { k: 'A', dyn: 'p1', label: '给{p1}', desc: '{p1}得到罕见遗物三选一', fx: [{ op: 'relicPick', w: [0, 1, 0], n: 3, to: 'dyn' }] },
      { k: 'B', dyn: 'p2', label: '给{p2}', desc: '{p2}得到罕见遗物三选一', fx: [{ op: 'relicPick', w: [0, 1, 0], n: 3, to: 'dyn' }] },
      { k: 'C', label: '劈成两半', desc: '两人最大生命各 +6', fx: [{ op: 'maxHp', n: 6, to: 'both' }] },
      { k: 'D', label: '卖给牧风人', desc: '两人各 +45 金币', fx: [{ op: 'gold', n: 45, to: 'both' }] }] },
  { id: 7, name: '信物交换', loc: '牧风人营地', st: 'each', cols: [4, 9], w: 8, cond: (run) => tradeable(run, 'p1') && tradeable(run, 'p2'),
    text: '牧风人的交换仪式：各自拿出一张牌交给对方。交出去的牌会被篝火祝福，到对方牌组时自动升级。',
    talk: { lutia: '把你的那张给我吧，我会好好用它。', gunner: '给、给你就是了！升级了可别弄丢！', nova: '交换的不是牌，是打法。想清楚再给。', rin: '放心，冻得牢牢的，丢不了。' },
    opts: [
      { k: 'give', label: '交出一张牌', desc: '从自己的牌组选 1 张交给搭档，到对方牌组时自动升级（起始牌和标志牌不能交；对方可以婉拒）', fx: [{ op: 'givePick', to: 'self' }] },
      { k: 'no', label: '不交', desc: '只有一人交时，那张照样升级', fx: [] }] },
  { id: 8, name: '流浪维护机的杂货', loc: '织星者外环', st: 'each', cols: [3, 9], w: 8, cond: (run) => ALL.some((p) => run.P[p].gold >= 70),
    text: '一台没坏透的织星者维护机在卖零件，屏幕上闪着价签。',
    talk: { lutia: '织星者的零件……拆开看看也许有用。', gunner: '这破铁皮还会做生意？砍价！', nova: '型号很老。里面的东西不一定。', rin: '先别拿枪指着价签，它不吃这套。' },
    opts: [
      { k: 'A', label: '买随机个人遗物', desc: '75 金币：一件随机的普通个人遗物（不能挑）', need: 75, fx: [{ op: 'pay', n: 75, to: 'self' }, { op: 'relicRand', w: [1, 0, 0], res: false, to: 'self' }] },
      { k: 'B', label: '一起凑共鸣遗物', desc: '两人各付 70：一件随机的普通共鸣遗物（两人都选才成立）', need: 70, fx: [{ op: 'note', t: '{self}想凑共鸣遗物，但{other}没选：不扣钱' }] },
      { k: 'C', label: '不买', desc: '', fx: [] }],
    combo: { 'B+B': { fx: [{ op: 'pay', n: 70, to: 'both' }, { op: 'relicRand', w: [1, 0, 0], res: true, to: 'both' }] } } },
  { id: 9, name: '双月潮汐', loc: '潮汐草原', st: 'secret', secret: 'comp', cols: [2, 9], w: 10,
    text: '两轮月亮同时升到天顶，草原下的潮汐涌起，带上来一块块发光的月石。一人撑筏、一人潜水才捞得到，不许商量。',
    talk: { lutia: '我相信你会选对的。', gunner: '要是选撞了，可不是本小姐的错！', nova: '你会怎么选，我大概知道。', rin: '你怕冷，水里交给我。别抢。' },
    opts: [
      { k: 'A', label: '撑筏', desc: '两人都撑筏：筏子漂了一夜，两人各回复 10 生命', fx: [] },
      { k: 'B', label: '潜水', desc: '两人都潜水：只抓到碎月石，两人各 −4 生命、+25 金币', fx: [] }],
    combo: {
      'A+B': { best: true, desc: '一人撑筏、一人潜水：捞起共鸣遗物「潮汐月石」', fx: [{ op: 'relic', key: 'tideStone', to: 'both' }] },
      'A+A': { fx: [{ op: 'heal', n: 10, to: 'both' }] },
      'B+B': { fx: [{ op: 'hp', n: -4, to: 'both' }, { op: 'gold', n: 25, to: 'both' }] } } },
  { id: 10, name: '迷路的牧风人孩子', loc: '牧风人营地', st: 'claim', cols: [3, 9], w: 10,
    text: '一个牧风人孩子在雾里哭：她的小飞兽追着风铃声跑丢了。雾里传来掠食者的低吼。',
    talk: { lutia: '交给我们。你在这里等，别乱跑。', gunner: '真麻烦……喂，别哭了，本小姐帮你找就是了！', nova: '风从东边来。它应该顺风跑了。', rin: '嘴上嫌麻烦，鞋带倒是系得比谁都快。' },
    opts: [
      { k: 'A', label: '我去找', who: true, whoTxt: '去找', desc: '出面的人 −8 生命，孩子的母亲送他遗物「牧风人的信笛」', fx: [{ op: 'hp', n: -8, to: 'who' }, { op: 'relic', key: 'windFlute', to: 'who' }] },
      { k: 'B', label: '一起找', desc: '两人各 −4 生命，得到「牧风人的信任」：本幕商店所有价格 −20%', fx: [{ op: 'hp', n: -4, to: 'both' }, { op: 'flag', k: 'trust', to: 'both' }] },
      { k: 'C', label: '让啾比带路', desc: '啾比把孩子送回营地，什么也没发生', fx: [{ op: 'note', t: '啾比把孩子送回了营地。' }] }] },
  { id: 11, name: '坠星坑', loc: '潮汐草原', st: 'joint', cols: [2, 9], w: 10,
    text: '昨夜坠下的小流星还冒着烟，坑底躺着一团纯净的星辉结晶。',
    talk: { lutia: '好纯的星辉……能熔进剑里。', gunner: '熔了多浪费！卖了能换多少子弹你知道吗？', nova: '纯度很高。用在哪儿都不亏。', rin: '够你打空三个转轮。……虽然有一半会打偏。' },
    opts: [
      { k: 'A', label: '熔进武器', desc: '两人各随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'both' }] },
      { k: 'B', label: '做成护符', desc: '两人最大生命各 +5', fx: [{ op: 'maxHp', n: 5, to: 'both' }] },
      { k: 'C', label: '卖给商队', desc: '两人各 +35 金币', fx: [{ op: 'gold', n: 35, to: 'both' }] }] },
  { id: 12, name: '救生舱的最后一格电', loc: '坠落草原', st: 'joint', cols: [2, 5], w: 10, cond: hurtAny,
    text: '你们那艘坠毁星舟的救生舱还剩最后一格电，医疗槽亮着微光。',
    talk: { lutia: '你先用，我还撑得住。', gunner: '我、我才没受伤……你先躺进去啦！', nova: '电量只够一次完整治疗。分开用效率更低。', rin: '膝盖擦破了还在嘴硬。进去。' },
    opts: [
      { k: 'A', dyn: 'p1', label: '给{p1}', desc: '{p1}回复 50% 最大生命', fx: [{ op: 'heal', pct: 0.5, to: 'dyn' }] },
      { k: 'B', dyn: 'p2', label: '给{p2}', desc: '{p2}回复 50% 最大生命', fx: [{ op: 'heal', pct: 0.5, to: 'dyn' }] },
      { k: 'C', label: '两人分着用', desc: '两人各回复 20% 最大生命', fx: [{ op: 'heal', pct: 0.2, to: 'both' }] },
      { k: 'D', label: '拆出星辉电池', desc: '接下来 2 场战斗，两人第 1 回合各 +1 能量', fx: [{ op: 'temp', id: 'energyJar', n: 2, name: '星辉电池', to: 'both' }] }] },
  { id: 13, name: '回声菌窟', loc: '荧光菌林', st: 'joint', cols: [2, 5], w: 10,
    text: '洞口的菌丝随你们的脚步一明一暗。洞里传来奇怪的回声，像是什么东西在呼吸。',
    talk: { lutia: '里面有光……但也可能有东西醒着。', gunner: '怕什么，有东西就打一架！', nova: '回声的间隔在变短。它醒了一半。', rin: '声音小点。它刚被你吵醒了。' },
    opts: [
      { k: 'A', label: '深入', desc: '55%：找到孢光晶簇，两人各 +45 金币；45%：惊醒洞里的东西，打一场普通战（胜利后两人各多 +20 金币）',
        fx: [{ op: 'roll', p: 0.55, win: [{ op: 'note', t: '找到了孢光晶簇！' }, { op: 'gold', n: 45, to: 'both' }], lose: [{ op: 'note', t: '洞里的东西醒了！' }, { op: 'fight', bonus: 20 }] }] },
      { k: 'B', label: '在洞口拾取', desc: '两人各 +12 金币', fx: [{ op: 'gold', n: 12, to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们悄悄退开了。' }] }] },
  { id: 14, name: '啾比的故障', loc: '星径途中', st: 'each', cols: [3, 9], w: 8,
    text: '啾比吞了一颗星辉种子，开始嗡嗡乱转："星图……净化程序……启动？"它愿意替你们各处理一张牌，但会有点烫。',
    talk: { lutia: '啾比，慢点……会烫到的！', gunner: '喂喂，别冲着我的牌冒烟啊！', nova: '……我没写过这个程序。随它吧。', rin: '再冒烟我就给它结层薄霜。' },
    opts: [
      { k: 'A', label: '抹掉一张', desc: '−7 生命，从自己的牌组删除 1 张牌', fx: [{ op: 'hp', n: -7, to: 'self' }, { op: 'removePick', to: 'self' }] },
      { k: 'B', label: '刻进一张', desc: '−4 生命，升级自己的 1 张牌', fx: [{ op: 'hp', n: -4, to: 'self' }, { op: 'upPick', to: 'self' }] },
      { k: 'C', label: '不用了', desc: '', fx: [] }] },
  // 异变事件（亚种分布岗 2026-11-21，design/亚种分布与强化_v1.md §5.2）：共同决定（投票）要不要挑战两只星蚀强化亚种；胜利 = 普通战金币 + 两人各一次稀有卡三选一（flow.battleWon kind 'anomaly'）
  { id: 15, name: '蚀光裂隙', loc: '浮岩峡谷', st: 'joint', cols: [5, 9], w: 8, icon: 'n-eclipse',   // 没有事件插画：纹章位用星蚀图标（UI camp_event 读 ev.icon）
    text: '岩缝里裂开一道发暗的光缝。缝底趴着一只被星蚀浸透的掠食者——比草原上的同类大一圈，头顶悬着一圈暗色的环。它身下压着几块蚀晶。',
    talk: { lutia: '那圈暗环……它比外面的同类强得多。', gunner: '个头大才好打中！不过——你确定要下去？', nova: '星蚀会放大它。打赢了，蚀晶里的东西值这个险。', rin: '腿软了可以直说。我先下。' },
    opts: [
      { k: 'A', label: '下去挑战', desc: '和一只星蚀强化掠食者打一场（生命更高、头顶星蚀环）；胜利后普通战金币 + 两人各一次稀有卡三选一', fx: [{ op: 'fight', bonus: 0, pool: 'anomalyLite' }] },
      { k: 'B', label: '只撬一块蚀晶', desc: '趁它没醒撬一小块：两人各随机升级 1 张牌', fx: [{ op: 'upRand', n: 1, to: 'both' }] },   // 不扣血：挑战那一战两人合计只掉 6–9（模拟），扣血的话"撬蚀晶"反而比打一架还亏
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们没有惊动它们。' }] }] },
];

/** 伏击（？节点 20% 掷出，不进事件池、不受"本局不重复"限制；上一个？是伏击时这次必为事件）。 */
export const AMBUSH = Object.freeze({ id: 20, name: '草丛伏击', loc: '潮汐草原', st: 'claim', ambush: true,
  text: '长草忽然静了。几道修长的影子从两侧包抄过来，是草原掠食者。',
  talk: { lutia: '背靠背！', gunner: '来得正好，本小姐手正痒！', nova: '三只……不，四只。', rin: '左边的交给你。别抢我的。' },
  opts: [
    { k: 'A', label: '迎战', desc: '打一场普通战（正常战斗奖励）', fx: [{ op: 'fight', bonus: 0 }] },
    { k: 'B', label: '引开它们', who: true, whoTxt: '引开', desc: '出面的人 −9 生命，不用打；搭档趁机搜刮掠食者的巢：+20 金币', fx: [{ op: 'hp', n: -9, to: 'who' }, { op: 'gold', n: 20, to: 'partner' }] }] });

// 灯库失火在第二幕随机池内，其余凛的事件由剧情步骤触发。
export const ALL_EVENTS = Object.freeze(EVENTS.concat(EVENTS_2, EVENTS_3, EVENTS_4, [
  RIN_EVENTS.ring, RIN_EVENTS.talk, RIN_EVENTS.token, RIN_EVENTS.guardian,
]));
export const ALL_AMBUSH = Object.freeze([AMBUSH, AMBUSH_2, AMBUSH_3]);
const BY_ID = new Map(ALL_EVENTS.concat(ALL_AMBUSH).map((e) => [e.id, e]));
export const eventById = (id) => BY_ID.get(id) || metaEventById(id) || EVENTS[0];
/** 某一幕的？事件池 / 伏击（没有专属池的幕回落第一幕）。 */
const ACT_EVENTS = { 2: EVENTS_2, 3: EVENTS_3, 4: EVENTS_4 }, ACT_AMBUSH = { 2: AMBUSH_2, 3: AMBUSH_3 };   // 终幕没有？节点、没有伏击（回响事件走 pickEcho）
export const eventsOfAct = (act) => ACT_EVENTS[act | 0] || EVENTS;
export const ambushOf = (act) => ACT_AMBUSH[act | 0] || AMBUSH;

/** 有没有能拿去"以物易物"的牌（非起始、非诅咒、在卡表里）。 */
export const swapCands = (run, p) => run.P[p].deck.filter((c) => { const d = cardDef(c.id); return d && !d.starter && !isCurse(c.id) && d.char === run.P[p].ch && d.rarity; });
/** 数据里写成字符串的条件（第二幕起：条件要能被存档 / 联机的纯数据表达）。 */
const COND = {
  swappable: (run) => ALL.some((p) => swapCands(run, p).length > 0),
  metSoren: (run) => (run.met || []).includes('soren'),
  metLan: (run) => (run.met || []).includes('lan'),                 // 第三幕「澜的潜冰」：遇见过澜（暗海垂钓 / 灯窟的晚餐）
  gold60: (run) => ALL.some((p) => run.P[p].gold >= 60),            // 第三幕「锚-7 的维修口」：有人金币 ≥ 60
  // 终幕回响事件（终幕_v1 §4）：条件读本局经历
  eventRelic: (run) => ALL.some((p) => run.P[p].relics.some((r) => r.event || (core.RELICS[r.id || r.key] && core.RELICS[r.id || r.key].source === 'event'))),   // 「回响·风铃」：带着事件遗物
  downed: (run) => !!(run.st && run.st.downs && run.st.downs.p1 + run.st.downs.p2 > 0),                                // 「星魂的记忆」：本局有人倒下过
  gifted: (run) => !!(run.st && run.st.gifts && run.st.gifts.p1 + run.st.gifts.p2 > 0),                                // 「没送出的礼物」：本局赠予过
  gold50: (run) => ALL.some((p) => run.P[p].gold >= 50),                                                                // 「最后的星辉」
  hawkSpoke: (run) => (run.acts || []).some((a) => a.act === 3 && a.boss === 'B3c'),                                   // 「回响·誓约」：第三幕打的是霜冠·霍克
};
/** 倒下次数多的那位（同数看优先星）：终幕「星魂的记忆」的"被救的人"。 */
export const mostDowned = (run) => { const d = (run.st && run.st.downs) || { p1: 0, p2: 0 }; return d.p1 === d.p2 ? run.prio || 'p1' : d.p1 > d.p2 ? 'p1' : 'p2'; };
/** 终幕回响事件（终幕_v1 §4）：进第 col 层节点前抽 1 个。池 = 本幕回响事件里本局没用过、层数窗口与条件都满足的；带 echo 的（读本局经历）权重 ×2。
 *  没有满足的返回 null（跳过）。只在有候选时消耗 run.rs.event 一次。 */
export function pickEcho(run, R, col) {
  const pool = eventsOfAct(run.act).filter((e) => !(run.evUsed || []).includes(e.id) && eventAllowed(run, e, col));
  if (!pool.length) return null;
  return R.wpick('event', pool.map((e) => [e, (e.w || 10) * (e.echo ? 2 : 1)]));
}
/** 能不能在第 col 层出现（不看"本局用过"）。 */
export function eventAllowed(run, ev, col) {
  if (ev.cols && col != null && (col < ev.cols[0] || col > ev.cols[1])) return false;
  if (!ev.cond) return true;
  return typeof ev.cond === 'string' ? !!(COND[ev.cond] && COND[ev.cond](run)) : !!ev.cond(run);
}
/** 进？节点时抽事件：本局没用过 + 层数窗口 + 条件；最近两局见过的权重减半（run.evRecent）。都不满足就放宽层数窗口；还没有返回 null（flow 改成普通战）。
 *  只消耗 run.rs.event 一次。 */
export function pickEvent(run, R, col) {
  const unused = eventsOfAct(run.act).concat(metaEventsFor(run, run.act)).filter((e) => !(run.evUsed || []).includes(e.id));   // 局外解锁的事件只在 run.unl.events 有时进池（没有 = 逐位不变）
  let pool = unused.filter((e) => eventAllowed(run, e, col));
  if (!pool.length) pool = unused.filter((e) => eventAllowed(run, e, null));
  if (!pool.length) return null;
  const recent = run.evRecent || [];
  return R.wpick('event', pool.map((e) => [e, (e.w || 10) * (recent.includes(e.id) ? 0.5 : 1)]));
}

/* ================= 双人决定的裁决（局域网用；单人双控直接给 choice） ================= */
/** 共同决定的投票：votes = {p1: k, p2: k}。一致 → 该选项；不一致（改票窗口结束后）→ 星盘按补偿权重随机：
 *  被否决的一方下次 +15 个百分点，连续叠加、封顶 80%，赢一次清零（与地图投票共用 run.vb）。返回 {k, how: 'same'|'star', winner}。 */
export function resolveVotes(run, votes, R) {
  if (votes.p1 === votes.p2) return { k: votes.p1, how: 'same', winner: null };
  const vb = run.vb || (run.vb = { p1: 0, p2: 0 });
  const w1 = Math.min(80, Math.max(20, 50 + vb.p1 - vb.p2));
  const winner = R.rnd('misc') * 100 < w1 ? 'p1' : 'p2', loser = flow.other(winner);
  vb[winner] = 0; vb[loser] = Math.min(30, vb[loser] + 15);
  return { k: votes[winner], how: 'star', winner, w1 };
}
/** "谁来"的认领：claims = {p1: bool, p2: bool}（两人都在同一个带 who 的选项上点了"我来"）。
 *  只有一人 → 他；两人都抢 → 当前生命比例高的出面（同比例看优先星，优先星不交接）；都没认领 → null。 */
export function resolveClaims(run, claims) {
  if (claims.p1 && !claims.p2) return 'p1';
  if (claims.p2 && !claims.p1) return 'p2';
  if (!claims.p1 && !claims.p2) return null;
  const r = (p) => run.P[p].hp / run.P[p].maxHp;
  if (r('p1') !== r('p2')) return r('p1') > r('p2') ? 'p1' : 'p2';
  return run.prio || 'p1';
}

/* ================= 结算 ================= */
const comboKey = (a, b) => [a, b].sort().join('+');
const fill = (run, s, ctx) => {
  const rings = (run && run.flags && run.flags.rinRings) || 0;
  const next = Math.min(3, rings + 1);
  const per = run && run.flags && run.flags.rinBacklashPerRing != null ? run.flags.rinBacklashPerRing : 2;
  return String(s || '')
    .replace(/\{p1\}/g, flow.nameOf(run, 'p1')).replace(/\{p2\}/g, flow.nameOf(run, 'p2'))
    .replace(/\{self\}/g, ctx && ctx.self ? flow.nameOf(run, ctx.self) : '').replace(/\{other\}/g, ctx && ctx.self ? flow.nameOf(run, flow.other(ctx.self)) : '')
    .replace(/\{rinRings\}/g, String(rings))
    .replace(/\{frost0\}/g, String(8 + rings)).replace(/\{frost1\}/g, String(8 + next))
    .replace(/\{armor0\}/g, String(6 + rings)).replace(/\{armor1\}/g, String(6 + next))
    .replace(/\{edge0\}/g, String(6 + rings)).replace(/\{edge1\}/g, String(6 + next))
    .replace(/\{backlashPer\}/g, String(per)).replace(/\{backlash0\}/g, String(rings * per)).replace(/\{backlash1\}/g, String(next * per));
};
export const optLabel = (run, o) => fill(run, o.label);
export const optDesc = (run, o) => fill(run, o.desc);
export const eventText = (run, ev) => fill(run, ev && ev.text);
/** 两人开口的台词（按当前这一对的角色现取）。 */
export function talkLines(run, ev) {
  if (!ev.talk) return [];
  return ALL.map((p) => ({ p, name: flow.nameOf(run, p), line: ev.talk[run.P[p].ch] || '' })).filter((x) => x.line);
}
/** 选项要的金币够不够：each 结构按选的人；其余按两人都要够。返回 '' 或原因。 */
export function needWhy(run, o, p) {
  if (!o.need) return '';
  const who = p ? [p] : ALL;
  const poor = who.find((q) => run.P[q].gold < o.need);
  return poor ? `${flow.nameOf(run, poor)}的金币不够 ${o.need}` : '';
}

function targets(to, ctx) {
  if (to === 'both') return ALL.slice();
  if (to === 'who') return ctx.who ? [ctx.who] : [];
  if (to === 'partner') return ctx.who ? [flow.other(ctx.who)] : [];
  if (to === 'self') return ctx.self ? [ctx.self] : [];
  if (to === 'dyn') return ctx.dyn ? [ctx.dyn] : [];
  if (to === 'downed') return ctx.downed ? [ctx.downed] : [];                   // 终幕「星魂的记忆」：被救的人
  if (to === 'savior') return ctx.downed ? [flow.other(ctx.downed)] : [];       // 救人的搭档
  if (to === 'p1' || to === 'p2') return [to];
  return [];
}
const who2 = (run, ps) => (ps.length === 2 ? '两人各' : flow.nameOf(run, ps[0]));

/** 随机升级 n 张（可升级、非诅咒；随机走 event 流）。返回升级了的卡名。 */
export function upgradeRandom(run, R, p, n) {
  const names = [];
  for (let i = 0; i < n; i++) {
    const c = run.P[p].deck.filter((x) => flow.upgradable(run, x));
    if (!c.length) break;
    const it = R.pick('event', c); it.up = true; names.push(cardDef(it.id).name);
  }
  return names;
}

function applyOps(run, R, ops, ctx, out, fx) {
  for (const o of ops || []) {
    const ps = targets(o.to, ctx);
    switch (o.op) {
      case 'note': out.res.push(fill(run, o.t, ctx)); break;
      case 'hp': ps.forEach((p) => { run.P[p].hp = Math.max(1, run.P[p].hp + o.n); }); if (ps.length) out.res.push(`${who2(run, ps)} ${o.n} 生命`.replace(' -', ' −')); break;
      case 'heal': {
        const got = ps.map((p) => { const P = run.P[p], h = o.pct ? flow.healOf(P, o.pct) : Math.min(o.n, P.maxHp - P.hp); P.hp += h; return `${flow.nameOf(run, p)} +${h}`; });
        if (ps.length) out.res.push(`回复生命：${got.join('，')}`);
        break;
      }
      case 'maxHp': ps.forEach((p) => { const P = run.P[p]; P.maxHp = Math.max(1, P.maxHp + o.n); P.hp = Math.max(1, Math.min(P.maxHp, P.hp + o.n)); }); if (ps.length) out.res.push(`${who2(run, ps)}最大生命 ${o.n >= 0 ? '+' : '−'}${Math.abs(o.n)}`); break;   // 第三幕「维迦的录音」有 −4（不致死）
      case 'gold': ps.forEach((p) => { run.P[p].gold += o.n; }); if (ps.length) out.res.push(`${who2(run, ps)} +${o.n} 金币`); break;
      case 'pay': ps.forEach((p) => { run.P[p].gold = Math.max(0, run.P[p].gold - o.n); }); if (ps.length) out.res.push(`${who2(run, ps)}付 ${o.n} 金币`); break;
      case 'payPct': ps.forEach((p) => { const n = Math.floor(run.P[p].gold * o.pct); run.P[p].gold -= n; out.res.push(`${flow.nameOf(run, p)}付 ${n} 金币`); }); break;   // 终幕「最后的星辉」：付全部 / 一半
      case 'relic': {
        const r = eventRelicItem(o.key);
        if (r.res) flow.addRelic(run, ps[0] || 'p1', r, fx); else ps.forEach((p) => flow.addRelic(run, p, r, fx));
        out.res.push(`${r.res ? '两人' : who2(run, ps).replace('两人各', '两人各自')}得到${r.res ? '共鸣遗物' : '遗物'}「${r.name}」`);
        out.relics.push(o.key);
        break;
      }
      case 'item': {   // v1.8 星露：{op: 'item', key?: 星露 id（缺省随机一瓶，各掷各的）, to}；瓶位满进待处理（界面弹替换 / 放弃，itemTake）
        for (const p of ps) { const id = o.key && core.ITEMS[o.key] ? o.key : flow.rollItem(run); flow.gainItem(run, p, id, fx); out.items.push(id); out.res.push(`${flow.nameOf(run, p)}得到星露「${core.ITEMS[id].name}」`); }
        break;
      }
      case 'relicRand': {
        const excl = ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
        const id = rollRelics(run, R, 1, o.w, o.res ? 1 : 0, excl)[0];
        if (!id) { out.res.push('货架是空的'); break; }
        const it = flow.relicItem(id);
        if (it.res) { flow.addRelic(run, ps[0] || 'p1', it, fx); out.res.push(`两人得到共鸣遗物「${it.name}」`); } else { flow.addRelic(run, ps[0], it, fx); out.res.push(`${flow.nameOf(run, ps[0])}得到遗物「${it.name}」`); }
        out.relics.push(id);   // 结果框画专属图标（UI 图标 2026-11-21）
        break;
      }
      case 'relicPick': {
        const excl = ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
        const per = {}; ps.forEach((p) => { per[p] = rollRelics(run, R, o.n || 3, o.w, 0, excl); excl.push(...per[p]); });   // 两人各三选一：两人的选项互不重复（否则两人能各拿一件同名遗物）
        out.after.push(flow.mkReward(`${who2(run, ps).replace('两人各', '两人')} · 遗物三选一`, 'relic', 0, per));
        out.res.push(`${who2(run, ps).replace('两人各', '两人各')}得到遗物三选一`);
        break;
      }
      case 'cardPick': {
        const per = {}; ps.forEach((p) => { per[p] = rollCards(run, R, p, o.rar, !!o.own || o.from === 'partner', o.from === 'partner' ? run.P[flow.other(p)].ch : null); });   // from 'partner'：搭档的卡池（终幕「没送出的礼物」，标志牌除外）
        const rn = o.rar === 'rare' ? '稀有' : '罕见';
        out.after.push(flow.mkReward(`${ctx.title || '事件'} · ${rn}卡三选一`, 'card', 0, per));
        out.res.push(`${who2(run, ps).replace('两人各', '两人各')}得到${rn}卡三选一${o.from === 'partner' ? '（搭档的卡池）' : o.own ? '（自己的卡池）' : ''}`);
        break;
      }
      case 'upRand': ps.forEach((p) => { const n = upgradeRandom(run, R, p, o.n); out.res.push(n.length ? `${flow.nameOf(run, p)}的「${n.join('」「')}」升级了` : `${flow.nameOf(run, p)}没有能升级的牌`); }); break;
      case 'upPick': ps.forEach((p) => out.after.push(flow.mkPickStep({ mode: 'upgrade', pid: p, by: p, optional: false, title: `${ctx.title || '事件'}：${flow.nameOf(run, p)}升级 1 张自选的牌`, sub: '升级前 / 升级后并排比较' }))); if (ps.length) out.res.push(`${who2(run, ps).replace('两人各', '两人各')}升级 1 张自选的牌`); break;
      case 'removePick': ps.forEach((p) => out.after.push(flow.mkPickStep({ mode: 'remove', pid: p, by: p, payer: p, price: 0, title: `${ctx.title || '事件'}：从${flow.nameOf(run, p)}的牌组删除 1 张`, sub: '不花金币' }))); if (ps.length) out.res.push(`${who2(run, ps)}删除 1 张牌（接下来挑）`); break;
      case 'givePick': ps.forEach((p) => out.after.push(flow.mkPickStep({ mode: 'give', pid: p, by: p, toCh: run.P[flow.other(p)].ch, title: `信物交换：${flow.nameOf(run, p)}交给${flow.nameOf(run, flow.other(p))}一张牌`, sub: '到对方牌组时自动升级 · 起始牌和标志牌不能交' }))); if (ps.length) out.res.push(`${who2(run, ps).replace('两人各', '两人各自')}挑一张要交出的牌`); break;
      case 'curse': {
        const id = o.id || CURSE_ID, nm = cardDef(id) ? cardDef(id).name : '诅咒';
        ps.forEach((p) => flow.addCard(run, p, id)); if (ps.length) out.res.push(`${who2(run, ps).replace('两人各', '两人各')}得到诅咒「${nm}」（可以在商店删掉）`);
        break;
      }
      case 'rinRing': {
        const prev = run.flags.rinRings || 0;
        run.flags.rinRings = Math.min(3, prev + 1);
        const r = run.flags.rinRings, per = run.flags.rinBacklashPerRing ?? 2;
        out.res.push(`封星环已松开 ${r} 环：冻伤上限 ${8 + prev}→${8 + r}、霜铠上限 ${6 + prev}→${6 + r}、凝锋上限 ${6 + prev}→${6 + r}（每场开战失去 ${r * per} 生命，最低留 1 点）。`);
        break;
      }
      case 'rinTalk':
        run.flags.rinTalks = (run.flags.rinTalks || 0) + 1;
        if (o.bond) run.flags.rinBond = o.bond;
        if (o.bond === 'mended') {
          run.flags.rinTruth = true;
          out.after.push(flow.mkEvent(RIN_EVENTS.token));
          out.res.push('本局已和解。冻伤与灼烧可以共存。');
          flow.rememberRin(run);
        }
        break;
      case 'flag': {
        run.flags = run.flags || {}; run.flags[o.k] = run.act || (run.map && run.map.act) || 1;
        if (o.k === 'trust') run.flags.trustMult = o.mult || null;   // 本幕商店折扣（缺省用 ECON.trustMult）
        out.res.push(o.t || (o.k === 'trust' ? '牧风人记住了你们：本幕商店价格 −20%' : o.k));
        break;
      }
      case 'meet': run.met = run.met || []; if (!run.met.includes(o.k)) run.met.push(o.k); break;
      case 'tempCard': {
        const nm = cardDef(o.id) ? cardDef(o.id).name : o.id;
        ps.forEach((p) => { const it = flow.addCard(run, p, o.id); it.temp = o.n; });
        if (ps.length) out.res.push(`${who2(run, ps).replace('两人各', '两人牌组各')}加入「${nm}」（${o.n} 场战斗后离开）`);
        break;
      }
      case 'swapPick': ps.forEach((p) => {
        if (!swapCands(run, p).length) { out.res.push(`${flow.nameOf(run, p)}没有能换的牌（起始牌不收）`); return; }
        out.after.push(flow.mkPickStep({ mode: 'swap', pid: p, by: p, ch: run.P[p].ch, title: `${ctx.title || '事件'}：${flow.nameOf(run, p)}交出 1 张牌`, sub: '换回一张同品级、已升级的本角色牌（随机）· 起始牌不收' }));
        out.res.push(`${flow.nameOf(run, p)}挑一张要换的牌`);
      }); break;
      case 'temp': ps.forEach((p) => { const P = run.P[p]; (P.temp || (P.temp = [])).push({ id: o.id, n: o.n, name: o.name || o.id }); }); if (core.RELICS[o.id] && core.RELICS[o.id].source === 'temp') seeRelics([o.id]); out.res.push(`${who2(run, ps).replace('两人各', '两人')}获得「${o.name}」：接下来 ${o.n} 场战斗生效`); break;
      case 'fight': out.after.push(flow.mkFightStep(run, R, ctx.title || '伏击', o.bonus || 0, o.pool)); break;
      case 'roll': { const win = R.rnd('event') < o.p; applyOps(run, R, win ? o.win : o.lose, ctx, out, fx); break; }
      default: break;
    }
  }
}

/**
 * 结算一个事件。choice：
 *   joint / claim：{k, who?}（带 who 的选项必须给 who；"给谁"选项的对象由选项 dyn 决定）
 *   secret：{p1: k, p2: k}，或单人双控 {single: true, k}（视为默契：same 取两人同选 k；comp 取 best 组合）
 *   each：{p1: k, p2: k}
 * 返回 {res: [结果行], after: [要插入的步骤], relics: [固定遗物 key], items: [星露 id], combo: 组合键或 null}。fx（可选）= 界面的获得提示。
 */
export function resolveEvent(run, R, ev, choice, fx) {
  const out = { res: [], after: [], relics: [], items: [], combo: null };   // items：本次得到的星露 id（v1.8；结果框画图标）
  const title = ev.name;
  if (ev.st === 'joint' || ev.st === 'claim') {
    const o = ev.opts.find((x) => x.k === choice.k);
    if (!o) throw new Error(`事件 ${ev.id} 没有选项 ${choice.k}`);
    if (o.who && !choice.who) throw new Error(`事件 ${ev.id} 选项 ${o.k} 要指定谁来`);
    const ctx = { who: o.who ? choice.who : null, dyn: o.dyn || null, title, downed: ev.cond === 'downed' ? mostDowned(run) : null };
    if (ctx.who) out.res.push(`${flow.nameOf(run, ctx.who)}：“我${o.whoTxt || '来'}。”`);
    applyOps(run, R, o.fx, ctx, out, fx);
  } else {
    let k1, k2;
    if (choice.single) {
      if (ev.st === 'secret' && ev.secret === 'comp') { const best = Object.keys(ev.combo).find((key) => ev.combo[key].best); [k1, k2] = best.split('+'); }
      else k1 = k2 = choice.k;
    } else { k1 = choice.p1; k2 = choice.p2; }
    const key = comboKey(k1, k2);
    const eachOpt = () => {
      for (const [p, k] of [['p1', k1], ['p2', k2]]) {
        const o = ev.opts.find((x) => x.k === k);
        if (!o) continue;
        if (o.need && run.P[p].gold < o.need) { out.res.push(`${flow.nameOf(run, p)}的金币不够，没有买`); continue; }
        applyOps(run, R, o.fx, { self: p, title }, out, fx);
      }
    };
    if (ev.combo && ev.combo[key]) {
      out.combo = key;
      if (ev.combo[key].keepEach) eachOpt();   // 组合不顶替个人效果（灯库失火：两人都进去 = 各自 −6 生命、各得谢礼，再加"亲眼看见"）
      if (ev.combo[key].desc) out.res.push(ev.combo[key].desc);
      applyOps(run, R, ev.combo[key].fx, { title }, out, fx);
    } else if (ev.st === 'secret' && ev.secret === 'same' && k1 === k2) {
      out.combo = 'same';
      out.res.push(choice.single ? `单人双控：视为默契（都摘了${k1}色）` : `两人都摘了${k1}色：默契！`);
      applyOps(run, R, ev.same.fx, { title }, out, fx);
    } else {
      if (ev.st === 'secret') out.res.push(`没猜中：${flow.nameOf(run, 'p1')}摘了${k1}，${flow.nameOf(run, 'p2')}摘了${k2}`);
      eachOpt();
    }
  }
  if (!out.res.length) out.res.push('什么也没发生。');
  return out;
}
