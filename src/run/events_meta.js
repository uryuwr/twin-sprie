/* 局外解锁的？事件（归途星图「前人的足迹」档，src/run/meta.js UNLOCKS events1；局外成长岗 2026-11-21）。
 * 只在 run.unl.events 里有它的 id 时进本幕的？池（events.pickEvent），其余写法与 events.js / events_act2.js 完全相同（op 表 + 一处解释器）。
 * 数值按 design/地图事件_第一幕_v1.md §2 的金币当量：一个事件期望 ≈ 一次普通战奖励（每人约 50），同一事件里选项价值差 ≤ 30%。
 *   第一幕 #31 前人的营火（各选各的）：A 读日志 = 随机升级 1（30）+ 回复 6（9）≈ 39；B 收拾补给 = 35 金；两人都读 = 各自选升级（45）+ 回复 6 ≈ 54。
 *   第二幕 #231 铜衣客的星图残页（共同决定）：A 一起拼读 = 各 −4 生命（−6）+ 本角色罕见卡三选一（55）≈ 49；B 卖给古董商 = 各 +45；C 离开。 */

export const EVENTS_META = [
  { id: 31, act: 1, meta: true, name: '前人的营火', loc: '浮岩峡谷', st: 'each', cols: [3, 9], w: 10,
    text: '一圈熄了很久的营火，石头上刻着艾瑟拉的星标。火堆旁压着一本被烟熏黄的日志，旁边是没吃完的补给。',
    talk: { lutia: '他们也在找回家的路……', gunner: '前人的东西？先看看能不能用！', nova: '星标的写法很老，比我们早几十年。', rin: '翻东西前先吹吹灰，别呛着。' },
    opts: [
      { k: 'A', label: '读日志', desc: '随机升级 1 张牌，回复 6 生命；两人都读时改为各自选 1 张升级', fx: [{ op: 'upRand', n: 1, to: 'self' }, { op: 'heal', n: 6, to: 'self' }] },
      { k: 'B', label: '收拾补给', desc: '+35 金币', fx: [{ op: 'gold', n: 35, to: 'self' }] }],
    combo: { 'A+A': { best: true, desc: '两人一起读完日志：各自选 1 张牌升级，各回复 6 生命', fx: [{ op: 'upPick', to: 'both' }, { op: 'heal', n: 6, to: 'both' }] } } },
  { id: 231, act: 2, meta: true, name: '铜衣客的星图残页', loc: '外城阶地', st: 'joint', cols: [2, 9], w: 10,
    text: '古董摊上压着半张铜箔星图，边角是铜衣客的签名。摊主说："一起看得懂，就便宜卖你们；看不懂，我收回去换钱。"',
    talk: { lutia: '这是归途星图的笔法……我们一起看。', gunner: '铜衣客的东西？值钱！……不过先看看。', nova: '缺的那一角，在你那份记忆里。', rin: '先看图，别先算能卖多少钱。' },
    opts: [
      { k: 'A', label: '一起拼读', desc: '两人各 −4 生命，各得到本角色罕见卡三选一', fx: [{ op: 'hp', n: -4, to: 'both' }, { op: 'cardPick', rar: 'unc', own: true, to: 'both' }] },
      { k: 'B', label: '卖给古董商', desc: '两人各 +45 金币', fx: [{ op: 'gold', n: 45, to: 'both' }] },
      { k: 'C', label: '离开', desc: '什么也不发生', fx: [{ op: 'note', t: '你们把残页还给了摊主。' }] }] },
];

const META_BY_ID = new Map(EVENTS_META.map((e) => [e.id, e]));
export const metaEventById = (id) => META_BY_ID.get(id) || null;
/** 这一局本幕可用的解锁事件（run.unl.events 在开局时从局外进度读一次；旧存档没有 → 没有）。 */
export function metaEventsFor(run, act) {
  const ids = run && run.unl && run.unl.events;
  if (!ids || !ids.length) return [];
  return EVENTS_META.filter((e) => e.act === (act | 0 || 1) && ids.includes(e.id));
}
