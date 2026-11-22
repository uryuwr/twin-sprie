/* 新手提示表（新手教学岗 2026-11-21；设计 doc/twin-spire/design/新手教学_v1.md §2）。
 * 每条：id（存档里的键，改了旧存档会重弹）、group（设计文档里的概念）、where（battle / run）、text（模板，{名} 现填）。
 * 模板占位：{me} 本机角色名、{mate} 搭档名、{who} 事件涉及的角色名、{cost}/{pct}/{aid}… 从 core.RULES 现算（规则单一来源，不手写数字）。
 * 文案口径：啾比的口吻、一句话、≤ 2 行（气泡宽 420，17px 约 24 字一行）；不写性别（{mate} 现填名字，玩法系统/坑.md #52）。 */
import * as core from '../core/index.js';
import { TERM } from '../battle/constellation/index.js';   // 星位盘 / 连星 / 合体技的界面用词只在那里定义
import { SPLIT_MS } from '../net/session.js';                // 局域网分歧改票窗口（地图 / 事件投票，联机岗）

const R = core.RULES;
const pct = (x) => Math.round(x * 100);

/** 现算的数字（规则单一来源）。 */
export function nums() {
  return {
    cost: R.reviveCost, pct: pct(R.reviveHpPct), block: R.soulBlock, draw: R.soulDraw, mark: R.soulMark,
    down: R.downMult, formed: core.REWARD.formedAt, board: TERM.board, form: TERM.form, combo: TERM.combo, sec: Math.round(SPLIT_MS / 1000),
  };
}

export const TIPS = Object.freeze({
  // —— 战斗：第一场引导（只做高亮，不改规则；整段算一条 b.guide）——
  'b.guide.mark':   { group: '首场引导', where: 'battle', text: '先刻印：用这张打敌人，留下{me}的星痕' },
  'b.guide.det':    { group: '首场引导', where: 'battle', text: '{mate}的星痕已经在了：用这张去引爆它！' },
  'b.guide.switch': { group: '首场引导', where: 'battle', text: '下一步在{mate}手里：按 Tab（或点这里）换过去' },
  'b.order':        { group: '出牌顺序', where: 'battle', text: '"起手"的先出（刻印、盖伏星、挺身），"收尾"的后出；发亮的现在出最划算' },
  // —— 战斗：核心概念第一次出现 ——
  'b.mark':    { group: '星痕', where: 'battle', text: '这是{who}的星痕。自己的星星点不着，只有{mate}能引爆它哦' },
  'b.det':     { group: '星痕', where: 'battle', text: '引爆！搭档的星痕每层都加伤害，引爆后星痕就用掉了' },
  'b.echo':    { group: '回响', where: 'battle', text: '回响：引爆后敌人身上留下一层引爆者的星痕——轮到对方来接' },
  'b.trap':    { group: '伏星', where: 'battle', text: '伏星：盖在自己或{mate}身前，按卡上写的时机自动翻开（挨打时、出手后……）；对{mate}是明牌' },   // v2：菲尔的伏星是"出手后"，不再只有"敌人行动时"
  'b.prep':    { group: '同时出牌', where: 'battle', text: '两人同一回合出牌，顺序随你们；选中的牌换人后会"预备中"留在头顶' },
  'b.prepLan': { group: '同时出牌', where: 'battle', text: '{mate}正在预备这张牌，虚线指着要打谁——你们是同时出牌的' },
  'b.gaze':    { group: '点名', where: 'battle', text: '点名：它这回合要打{who}，线的颜色就是被打的人' },
  'b.sweep':   { group: '横扫', where: 'battle', text: '横扫：所有人都挨打，两个人都要防' },
  'b.unknown': { group: '凝视：？', where: 'battle', text: '凝视：？——出手时才决定打谁，两个人都可能挨打' },
  'b.charge':  { group: '蓄力', where: 'battle', text: '✦ 蓄力重击！圆章是还剩几轮出手。悬停它的意图牌，看怎么打断或减半' },   // 战斗视觉岗 2026-11-22：第一次遇到蓄力技
  'b.reveal':  { group: '亮牌', where: 'battle', text: '亮牌：把手牌亮给{mate}看（不亮只显示张数），方便商量谁先出' },
  'b.const':   { group: '首领星位盘', where: 'battle', text: '看{board}上的标签出牌，两人按图形配色点满一组就能{form}' },
  'b.link':    { group: '连星', where: 'battle', text: '连成{form}了！看右上角的进度，攒够就能放{combo}' },
  // —— v1.7 构筑成长（卡牌与数值岗 2026-11-21）：上限能抬、溢出成伤害，第一次发生时讲 ——
  'b.capUp':   { group: '破限', where: 'battle', text: '破限！这一场的上限被抬高了，星痕、灼烧能叠得比平时更高' },
  'b.ward':    { group: '星障', where: 'battle', text: '首领展开了星障，受到的伤害变少。先连星削弱它，再用合体技击碎' },
  'b.comboKind': { group: '合体技招式', where: 'battle', text: '合体技能攒着！谁点的星多招式就不同：星锁打断大招，焚星让首领易伤，均衡是一记重击' },
  'b.item':    { group: '星露', where: 'battle', text: '星露：点顶栏的瓶子就能用，不耗能量。选搭档 = 投给他，效果 +50%' },   // v1.8 星露（一次性道具）
  'b.selfDet': { group: '独奏引爆', where: 'battle', text: '独奏引爆：只有你自己的星痕也能引爆，按一半算、不消耗；引爆搭档的星痕收益更高' },
  'b.spill':   { group: '满溢', where: 'battle', text: '满溢：叠满以后多出来的层数不再作废，直接变成伤害' },
  'b.combo':   { group: '合体技', where: 'battle', text: '点右上角的{combo}攻击首领。单人双控点一次，联机各点一次' },
  // —— 战斗：星魂（第一次有人倒下：热座暂停讲解，联机改成不暂停的气泡）——
  'b.soul':    { group: '星魂', where: 'battle', text: '{who}变成了星魂：每回合能帮{mate}一次；{mate}花 {cost} 能量能唤醒，赢了也会复活' },
  'b.soulAid': { group: '星魂', where: 'battle', text: '星魂之助：每回合一次，护佑 +{block} 格挡 / 星引抽 {draw} / 星印刻 {mark} 层' },
  'b.revive':  { group: '星魂', where: 'battle', text: '唤醒：花 {cost} 能量把{mate}拉回来，回 {pct}% 生命，每场一次' },
  // —— 局内 ——
  'r.plan':     { group: '推荐路线', where: 'run', text: '路线推荐：点一个看看会经过什么；"采用推荐"就写进你们的计划' },
  'r.vote':     { group: '地图投票', where: 'run', text: '点你想去的地方，{mate}也会点。一样就出发！' },
  'r.voteSolo': { group: '地图投票', where: 'run', text: '点你们想去的地方：单人双控时一点就是两个人一起投' },
  'r.cst':      { group: '流派星座', where: 'run', text: '星座徽章：这张卡属于哪个流派、已点亮几颗；集齐 {formed} 颗就成型' },
  'r.gift':     { group: '赠予', where: 'run', text: '适合{mate}的牌？指着它点"送给{mate}"，会变成{mate}的第 4 个选项' },
  'r.giftRecv': { group: '赠予', where: 'run', text: '{mate}送了你一张，选不选都行哦' },
  'r.shop':     { group: '商店代付', where: 'run', text: '点卡 = 货架主人自己买；指着卡会出现"代付"：让{mate}替你付钱' },
  // —— 局内：主流程 §9 啾比首次触发表补齐（玩法系统兼联机岗 2026-11-21；局内流程 §1.7 的流程层概念，第一次发生时才讲）——
  'r.box':      { group: '共享桌面', where: 'run', text: '东西摆在两人中间：各挑一件，{mate}看得见你挑了哪件；两人都点"收下"才拿走' },
  'r.boxSolo':  { group: '共享桌面', where: 'run', text: '东西摆在两人中间：给谁就点"给"谁，两人各拿一件，剩下的带不走' },
  'r.split':    { group: '投票分歧', where: 'run', text: '想去的地方不一样？{sec} 秒内可以跟{mate}走，不然星盘来定～' },
  'r.comp':     { group: '补偿比例', where: 'run', text: '上次没按你的走，这次星盘偏向你一点～' },
  'r.giftSent': { group: '赠予', where: 'run', text: '送过去啦，{mate}自己决定要不要' },
  'r.clash':    { group: '优先星', where: 'run', text: '撞车啦！优先星在谁手上谁先拿，拿完交给对方' },
  'r.camp':     { group: '守夜 / 共修', where: 'run', text: '守夜：把这次行动让给{mate}。共修：两个人都选才成立' },
  'r.item':     { group: '星露', where: 'run', text: '星露：胸像旁的小瓶。战斗里点它再选目标；投给{mate}效果 +50%' },   // v1.8 一次性道具（局内 UI 岗 2026-11-22）
  'r.counter':  { group: '共享柜台', where: 'run', text: '柜台的东西两人都能买：先点一下挂"想买"，再点买下；想要同一件时看优先星' },
  'r.skin':     { group: '星绘卡面', where: 'run', text: '掉了一张星绘卡面！收进星录「卡面收藏」，可以给这张牌换上' },   // 星绘卡面（2026-11-22）：第一次掉落时
});

/** 局域网里搭档第一次遇到这些概念时，本机的状态胶囊写一行小字（主流程 §9：搭档那边不弹啾比）。 */
export const PARTNER_FIRST = Object.freeze({
  'r.vote': '第一次投票', 'r.box': '第一次分东西', 'r.split': '第一次意见不一致', 'r.giftRecv': '第一次收到赠予', 'r.gift': '第一次选奖励',
  'r.shop': '第一次逛商店', 'r.counter': '第一次逛商店', 'r.camp': '第一次到营地', 'r.clash': '第一次撞车',
});

/** 星魂现场教学的几页（热座暂停时用剧情对话框逐页讲）。 */
export function soulPages(c) {
  const n = nums();
  return [
    `{who}倒下了，变成了星魂……别慌！星魂没有手牌，但还在战斗里。`,
    `星魂每回合能给{mate}一次"星魂之助"：护佑 +${n.block} 格挡、星引抽 ${n.draw} 张、星印给敌人刻 ${n.mark} 层星痕，三选一。`,
    `{mate}可以花 ${n.cost} 能量"唤醒"{who}，回 ${n.pct}% 生命，每场一次。有人倒下时，敌人的攻击也会变弱。`,
    `就算没人唤醒，赢下这一场后也会以 ${n.pct}% 生命复活。两个人都倒下才算输——加油！`,
  ].map((t) => fill(t, c));
}

/** 填模板：{me} {mate} {who} + nums()。缺的占位原样去掉花括号（不把键名漏给玩家）。 */
export function fill(t, c) {
  const n = nums();
  return String(t).replace(/\{(\w+)\}/g, (m, k) => {
    if (c && c[k] != null) return String(c[k]);
    if (n[k] != null) return String(n[k]);
    return k === 'mate' ? '搭档' : k === 'who' || k === 'me' ? '你' : '';
  });
}

/** 一条提示的显示文案。 */
export function tipText(id, c) {
  const t = TIPS[id];
  return t ? fill(t.text, c) : '';
}

/** 设计文档 / 单测用：全部 id（不含首场引导的四步）。 */
export const CORE_TIP_IDS = Object.keys(TIPS).filter((k) => !k.startsWith('b.guide.'));
