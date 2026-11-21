/* 首领星位盘的"指令规划"（node 侧，用同一份 core）：从给定配置开打，按一个确定的小策略出牌，直到合体技发动（或分出胜负 / 步数上限）。
 * 给 tools/test_battle.mjs 的星位盘一节和浏览器场景 tools/scenarios/boss_constellation.mjs 用：node 侧算好指令序列，界面侧逐条回放，
 * 两边校验和应当一致（玩法系统/范例.md #14 的做法）。
 * 策略：①合体技解锁且两人都付得起 → 两人依次按下；②否则在两人的可打出的牌里挑"会点亮星位 / 连成连星"的那张（starPreview），
 *       没有就打第一张能打的；③都打不出就两人结束回合。 */
import { createBattle, apply, selectors } from '../../src/core/index.js';

/** 一条可打出的指令（目标取第一个合法目标；伏星优先盖自己身前）。 */
function cmdsOf(S, pid) {
  const p = S.players[pid], out = [];
  for (const c of p.hand) {
    if (!selectors.canPlay(S, pid, c.uid).ok) continue;
    const t = selectors.cardTargets(S, pid, c.uid);
    if (t.kind === 'trapOwner') { if (t.refs.length) out.push({ type: 'setTrap', pid, uid: c.uid, owner: t.refs.includes(pid) ? pid : t.refs[0] }); }
    else if (t.kind === 'enemy' || t.kind === 'player') {
      // 敌人目标：优先打身上有搭档星痕的（让引爆真的引爆），否则第一个
      let ref = t.refs[0];
      if (t.kind === 'enemy') { const q = pid === 'p1' ? 'p2' : 'p1'; const m = t.refs.find((r) => { const e = S.enemies.find((x) => x.id === r); return e && e.marks[q] > 0; }); if (m) ref = m; }
      if (ref) out.push({ type: 'playCard', pid, uid: c.uid, target: ref });
    } else out.push({ type: 'playCard', pid, uid: c.uid, target: null });
  }
  return out;
}

/**
 * @param {Object} config  createBattle 的配置（控制器 testApi().config() 给的那份）
 * @param {{until?: 'unlock'|'combo'|'end', max?: number}} [o]
 * @returns {{cmds: Object[], S: Object, at: {open: number, unlock: number, fire: number}}}  at = 第几条指令之后发生（-1 = 没发生）
 */
export function planBoss(config, o = {}) {
  const until = o.until || 'combo', max = o.max || 600;
  const { state: S } = createBattle(JSON.parse(JSON.stringify(config)));
  const cmds = [], at = { open: S.const ? 0 : -1, unlock: -1, fire: -1 };
  const run = (cmd) => {
    const r = apply(S, cmd);
    if (!r.ok) return false;
    cmds.push(cmd);
    for (const ev of r.events) {
      if (ev.type === 'constOpen' && at.open < 0) at.open = cmds.length;
      if (ev.type === 'constForm' && ev.unlocked && at.unlock < 0) at.unlock = cmds.length;
      if (ev.type === 'comboFire' && at.fire < 0) at.fire = cmds.length;
    }
    return true;
  };
  const done = () => S.phase !== 'player' || (until === 'unlock' && at.unlock >= 0) || (until === 'combo' && at.fire >= 0) || cmds.length >= max;
  while (!done()) {
    // ① 合体技
    const st = S.const;
    if (until !== 'unlock' && st && st.unlocked && !st.used) {
      const ps = ['p1', 'p2'].filter((pid) => !S.players[pid].down && !st.ready[pid]);
      if (ps.length && ps.every((pid) => { const v = selectors.comboView(S, pid); return v && v.ok; })) { for (const pid of ps) run({ type: 'combo', pid, on: true }); continue; }
    }
    // ② 出牌：先找能点亮星位的
    let best = null, bs = -1;
    for (const pid of ['p1', 'p2']) {
      const p = S.players[pid];
      if (p.down || p.ready) continue;
      for (const cmd of cmdsOf(S, pid)) {
        const sp = S.const ? selectors.starPreview(S, cmd) : null;
        const s = sp ? sp.forms.length * 10 + sp.lights.length : 0;
        if (s > bs) { bs = s; best = cmd; }
      }
    }
    if (best && run(best)) continue;
    // ③ 结束回合
    for (const pid of ['p1', 'p2']) if (S.phase === 'player' && !S.players[pid].ready) run({ type: 'endTurn', pid });
  }
  return { cmds, S, at };
}
