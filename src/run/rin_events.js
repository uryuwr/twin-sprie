/* 凛的同队事件。只有灯库进随机池，其余由营地、首领或开局步骤触发。
 * 灯库失火（设计页「新增事件」，RUN_REV 11 按审核 1123 补齐）：第二幕第 3–7 列、权重同普通事件；菲尔 + 凛 = 各选各的（212），
 * 其他搭档 + 凛 = 一人出面（213，claim）。进去的人 −6 生命、得「灯匠的谢礼」（暂用随机普通遗物，具体哪件待定名）；两人都进去另记 rinLamp（提前说开）。 */
const hasRin = (run) => Object.values(run.chars || {}).includes('rin');
const LAMP_IN = [{ op: 'hp', n: -6, to: 'self' }, { op: 'relicRand', w: [1, 0, 0], to: 'self' }];
const LAMP_TEXT = '火从库门里卷出来，里面还有孩子。凛握住门闩，一圈冰从她脚下向屋里伸去。';
export const RIN_EVENTS = {
  lamp: {
    id: 212, act: 2, name: '灯库失火', loc: '灯市街区', st: 'each', cols: [3, 7], w: 10,
    cond: (run) => hasRin(run) && gunnerRin(run.chars),
    talk: { rin: '贴着冰墙走，别逞英雄。', gunner: '本小姐冲进去抱孩子，冰块你帮我开路！', lutia: '凛，我在你身后。' },
    text: LAMP_TEXT,
    opts: [
      { k: 'in', label: '进去救人', desc: '−6 生命，灯匠送上谢礼（随机普通遗物）', fx: LAMP_IN },
      { k: 'out', label: '在外面接应', desc: '守在门外，不受伤', fx: [{ op: 'note', t: '{self}守在门外接应。' }] }],
    combo: { 'in+in': { keepEach: true, fx: [{ op: 'flag', k: 'rinLamp', t: '冰墙护住了孩子。同行的搭档亲眼看到了凛如何用冰救人。' }] } },
  },
  lampClaim: {
    id: 213, act: 2, name: '灯库失火', loc: '灯市街区', st: 'claim', cols: [3, 7], w: 10,
    cond: (run) => hasRin(run) && !gunnerRin(run.chars),
    talk: { rin: '贴着冰墙走，别逞英雄。', gunner: '本小姐冲进去抱孩子，冰块你帮我开路！', lutia: '凛，我在你身后。' },
    text: LAMP_TEXT,
    opts: [
      { k: 'in', label: '进去救人', who: true, whoTxt: '进去', desc: '进去的人 −6 生命，灯匠送上谢礼（随机普通遗物）', fx: [{ op: 'hp', n: -6, to: 'who' }, { op: 'relicRand', w: [1, 0, 0], to: 'who' }] },
      { k: 'out', label: '守在门外', desc: '冰墙挡住了火，孩子自己跑了出来。什么也没发生', fx: [{ op: 'note', t: '冰墙挡住了火，孩子自己跑了出来。' }] }],
  },
  ring: {
    id: 511, name: '松开一环', loc: '虫洞门前', st: 'each',
    text: '凛托起颈间的封星环，等搭档回答。两人都同意才会松环。每松一环，冻伤、霜铠、凝锋三项上限各 +1（当前已松 {rinRings} 环；松环后：冻伤上限 {frost0}→{frost1}、霜铠上限 {armor0}→{armor1}、凝锋上限 {edge0}→{edge1}），每场开战额外失去 {backlashPer} 生命（合计 {backlash0}→{backlash1}，最低留 1 点）。',
    opts: [
      { k: 'open', label: '同意松环', desc: '冻伤上限 {frost0}→{frost1}、霜铠上限 {armor0}→{armor1}、凝锋上限 {edge0}→{edge1}；每场开战失去生命 {backlash0}→{backlash1}', fx: [] },
      { k: 'keep', label: '维持现状', desc: '保持当前上限（冻伤 {frost0} / 霜铠 {armor0} / 凝锋 {edge0}），不增加开战反噬', fx: [] },
    ],
    combo: {
      'open+open': { fx: [{ op: 'rinRing' }] },
      'keep+open': { desc: '两人的手离开了环扣。封星环维持原状。', fx: [] },
      'keep+keep': { desc: '封星环维持原状。', fx: [] },
    },
  },
  talk: {
    id: 512, name: '第七训练厅', loc: '篝火旁', st: 'each', hiddenVotes: true,
    text: '菲尔看着那条冰蓝的缎带。三年前训练厅的那一夜，两个人各自藏着一句话。',
    opts: [
      { k: 'yes', label: '先开口', labels: { gunner: '问出口', rin: '说出来' }, desc: '', fx: [] },
      { k: 'no', label: '保持沉默', labels: { gunner: '装作没看见', rin: '沉默' }, desc: '', fx: [] },
    ],
    combo: {
      'yes+yes': { desc: '「菲尔……那天，我怕火伤到你。」菲尔摸到冰蓝缎带的针脚。那是她送的粉色缎带，在冰里褪了色。', fx: [{ op: 'rinTalk', bond: 'mended' }] },
      'no+yes': { desc: '只有一个人开了口。冰开始解冻。灼烧和冻伤仍各算各的。', fx: [{ op: 'rinTalk', bond: 'thaw' }] },
      'no+no': { desc: '两个人都望向了火堆。', fx: [{ op: 'rinTalk' }] },
    },
  },
  token: {
    id: 513, name: '和解信物', loc: '并肩启程', st: 'joint',
    text: '菲尔和凛把信物放到一起。选一件，由两人共享。',
    opts: [
      { k: 'A', label: '同心炉霜', desc: '焚尽与碎冰可共用目标的灼烧和冻伤。', fx: [{ op: 'relic', key: 'sharedEmberFrost', to: 'both' }] },
      { k: 'B', label: '融雪之约', desc: '灼烧结算时消耗等量冰火，每对造成 4 点融化伤害。', fx: [{ op: 'relic', key: 'rimePromise', to: 'both' }] },
    ],
  },
  guardian: {
    id: 514, name: '监护登记表', loc: '霜裔的灯窟', st: 'joint',
    text: '凛合上环纹记录。「别再当我的看守。」露缇亚把星盘放在两人之间。',
    opts: [
      { k: 'A', label: '卸下监护', desc: '「那我当你的搭档。」', fx: [{ op: 'flag', k: 'rinPartners', t: '露缇亚把监护登记表交还给了凛。' }] },
      { k: 'B', label: '继续守望', desc: '「我还想再多看你一程。」', fx: [{ op: 'note', t: '凛点了点头，收好封星环。' }] },
    ],
  },
};

export function gunnerRin(chars) {
  return (chars?.p1 === 'rin' && chars.p2 === 'gunner') || (chars?.p2 === 'rin' && chars.p1 === 'gunner');
}

export function rinCampEvent(run, fire) {
  if (!Object.values(run.chars).includes('rin')) return null;
  if (!gunnerRin(run.chars)) return run.act === 3 && fire ? RIN_EVENTS.guardian : null;
  if (run.flags.rinBond === 'mended') return null;
  const eligible = run.act === 1 && run.rinStart?.truth || run.act === 2 && run.flags.rinLamp || run.act === 3;
  return (fire && eligible || run.act === 4 && run.floor === 1) ? RIN_EVENTS.talk : null;
}
