/* 切入闸门（特效美术 2026-11-22，修"稀有牌切入期间演员已经出完招"）：同一条事件里，切入视图排在 stage / fx 之后决定要不要切，
 * 决定切时同步发 ctx.emit('cutin', { phase: 'queued' })，播完发 { phase: 'end' }（src/render/cutin/view.js）。
 * stage（演员出招 / 施放）和 fx（出牌那一刻的特效）先问切入视图 services.cutinPeek(ev, vm)（同一个决策函数，不改状态）：
 * 会切 → 用 afterThisCutin 等这条事件的切入播完（带超时兜底）再放；不切 → 当场放（同步，和以前一样）。
 * 回退开关：globalThis.__tsCutinWaitOff = true（切入期间照旧开始出招 = 改前）。
 * 不起循环；超时只在真的排了切入时挂一个一次性计时器。 */
export function createCutinGate() {
  let qSeq = 0, eSeq = 0, off = null;
  const waiters = [];
  function done(w) { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); if (w.t) clearTimeout(w.t); w.res(); }
  function flush() { for (const w of waiters.slice()) if (eSeq >= w.want) done(w); }
  return {
    /** mount 时接上控制器的消息总线。 */
    attach(ctx) {
      if (off || !ctx || typeof ctx.on !== 'function') return;
      const o = ctx.on('cutin', (m) => {
        if (!m) return;
        if (m.phase === 'queued') qSeq++;
        else if (m.phase === 'end') { eSeq = qSeq; flush(); }
      });
      off = typeof o === 'function' ? o : () => {};
    },
    get attached() { return !!off; },
    /** 已知这条事件会切（services.cutinPeek 说会）：返回 Promise，在这条事件的切入（之后才 queued）播完后 resolve；maxMs = 兜底（切入没开播 / 被跳过没发 end 时）。 */
    afterThisCutin(maxMs) {
      const want = qSeq + 1;
      return new Promise((res) => { const w = { want, res, t: 0 }; w.t = setTimeout(() => done(w), Math.max(0, maxMs || 0)); waiters.push(w); });
    },
    /** 清场 / 卸载：放掉所有在等的。 */
    release() { for (const w of waiters.slice()) done(w); },
    detach() { if (off) off(); off = null; for (const w of waiters.slice()) done(w); },
  };
}
