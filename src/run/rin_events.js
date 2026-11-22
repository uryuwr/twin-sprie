/* 凛的同队事件。只有灯库进随机池，其余由营地、首领或开局步骤触发。 */
export const RIN_EVENTS = {
  lamp: {
    id: 212, act: 2, name: '灯库失火', loc: '灯市街区', st: 'each', cols: [2, 9], w: 10,
    cond: (run) => Object.values(run.chars || {}).includes('rin'),
    talk: { rin: '贴着冰墙走。', gunner: '孩子交给我！', lutia: '凛，我在你身后。' },
    text: '火从库门里卷出来，里面还有孩子。凛握住门闩，一圈冰从她脚下向屋里伸去。',
    opts: [{ k: 'in', label: '进去救人', desc: '', fx: [] }, { k: 'out', label: '在外面接应', desc: '', fx: [] }],
    combo: { 'in+in': { fx: [{ op: 'flag', k: 'rinLamp', t: '冰墙护住了孩子。同行的搭档亲眼看到了凛如何用冰救人。' }] } },
  },
  ring: {
    id: 511, name: '松开一环', loc: '虫洞门前', st: 'each',
    text: '凛托起颈间的封星环，等搭档回答。两人都同意才会松环。每松一环，三种资源的上限各加 1，每场开战多失去 2 生命，最低留 1 点。',
    opts: [{ k: 'open', label: '同意松环', desc: '', fx: [] }, { k: 'keep', label: '维持现状', desc: '', fx: [] }],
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
      'no+yes': { desc: '只有一个人开了口。冰开始解冻，之后每施加两层冰火才抵掉对面一层。', fx: [{ op: 'rinTalk', bond: 'thaw' }] },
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
