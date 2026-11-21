/* 特效调度器（纯逻辑，环境注入，node 里可测）。
 * - 虚拟时钟：只在页面可见时走；速率 = 1 / 慢放倍率。演出节拍、延时一律按虚拟时间算，页面隐藏时整体冻结。
 * - 计时器：只用一个 setTimeout 等最早到期的那一个，不为计时开 rAF。
 * - 帧循环：只有画布特效还活着时才跑 requestAnimationFrame，消费者报告"没有了"即停；页面隐藏时取消、显示时续上。
 *   待机（没有任何特效）时既没有 rAF 也没有计时器 → CPU ≈ 0（性能工程/方法论.md §9 第 1 条）。
 *
 * env: { now(), raf(fn) → id, caf(id), setTimeout(fn, ms) → h, clearTimeout(h) }
 */

const RESOLVED = Promise.resolve();
const MAX_DT = 50;   // 单帧最多推进 50ms 虚拟时间（卡顿、切回页面时不让粒子瞬移）

export function createScheduler(env) {
  const now = env.now, raf = env.raf, caf = env.caf, setT = env.setTimeout, clrT = env.clearTimeout;

  let rate = 1;            // 虚拟时钟速率（= 1 / 慢放倍率）
  let paused = false;
  let vBase = 0, rBase = now();

  const timers = [];       // [{ at, fn }]，按 at 升序
  let tHandle = null;

  let want = false;        // 有画布特效、需要帧
  let rafId = 0;
  let lastV = 0;
  let consumer = null;     // (dt) => boolean：画布系统推进一帧，返回"还有活着的"

  const hooks = { pause: null, resume: null, rate: null, stop: null, fired: null };
  const st = { frames: 0, loops: 0 };

  function vnow() { return paused ? vBase : vBase + (now() - rBase) * rate; }

  /* —— 计时器 —— */
  function arm() {
    if (tHandle !== null) { clrT(tHandle); tHandle = null; }
    if (paused || timers.length === 0) return;
    const d = (timers[0].at - vnow()) / rate;
    tHandle = setT(fire, d > 0 ? d : 0);
  }
  function fire() {
    tHandle = null;
    const v = vnow() + 0.5;   // 半毫秒容差：setTimeout 的取整不让计时器多等一轮
    let err = null;
    while (timers.length && timers[0].at <= v) {
      // 一个回调出错不能挡住后面的节拍（否则控制器永远等下去）：先跑完、重新挂好，再把错误抛出去
      try { timers.shift().fn(); } catch (e) { err = err || e; }
    }
    arm();
    if (hooks.fired) hooks.fired();
    if (err) throw err;
  }
  /** 虚拟时间 ms 之后调用 fn（ms 已按 speed 换算过）。 */
  function at(ms, fn) {
    const t = { at: vnow() + (ms > 0 ? ms : 0), fn: fn };
    let i = timers.length;
    while (i > 0 && timers[i - 1].at > t.at) i--;
    timers.splice(i, 0, t);
    if (i === 0) arm();
    return t;
  }
  /** 节拍：虚拟时间 ms 之后 resolve。ms ≤ 0 时返回同一个已完成的 Promise（不分配）。 */
  function wait(ms) {
    if (!(ms > 0)) return RESOLVED;
    return new Promise((res) => { at(ms, res); });
  }
  /** 立刻执行全部待办计时器（重开 / 销毁时用：让控制器等着的节拍马上结束，不挂死）。 */
  function flush() {
    while (timers.length) timers.shift().fn();
    arm();
  }

  /* —— 帧循环 —— */
  function frame() {
    rafId = 0;
    if (paused || !want) return;
    const v = vnow();
    let dt = v - lastV;
    lastV = v;
    if (dt > MAX_DT) dt = MAX_DT; else if (dt < 0) dt = 0;
    st.frames++;
    let alive = false;
    try { alive = consumer ? consumer(dt) : false; }
    catch (e) { want = false; if (hooks.stop) hooks.stop(); throw e; }   // 出错就停，下次 kick 还能重启
    if (alive) rafId = raf(frame);
    else { want = false; if (hooks.stop) hooks.stop(); }
  }
  /** 有新的画布特效：需要时启动循环（已在跑就什么都不做）。 */
  function kick() {
    if (want) return;
    want = true;
    st.loops++;
    lastV = vnow();
    if (!paused && !rafId) rafId = raf(frame);
  }
  /** 立刻停掉帧循环（清场用）；会调用 stop 钩子。 */
  function halt() {
    if (rafId) { caf(rafId); rafId = 0; }
    if (want) { want = false; if (hooks.stop) hooks.stop(); }
  }

  /* —— 页面可见性 / 慢放 —— */
  function pause() {
    if (paused) return;
    vBase = vnow();
    paused = true;
    if (rafId) { caf(rafId); rafId = 0; }
    if (tHandle !== null) { clrT(tHandle); tHandle = null; }
    if (hooks.pause) hooks.pause();
  }
  function resume() {
    if (!paused) return;
    rBase = now();
    paused = false;
    if (hooks.resume) hooks.resume();
    if (want && !rafId) { lastV = vnow(); rafId = raf(frame); }
    arm();
  }
  function setRate(r) {
    if (!(r > 0)) r = 1;
    if (r === rate) return;
    vBase = vnow();
    rBase = now();
    rate = r;
    if (hooks.rate) hooks.rate(r);
    arm();
  }

  function dispose() {
    if (rafId) { caf(rafId); rafId = 0; }
    want = false;
    if (tHandle !== null) { clrT(tHandle); tHandle = null; }
    while (timers.length) timers.shift().fn();
  }

  return {
    vnow, at, wait, flush, kick, halt, pause, resume, setRate, dispose,
    setConsumer(fn) { consumer = fn; },
    hooks, stats: st,
    rate() { return rate; },
    paused() { return paused; },
    running() { return want; },
    rafPending() { return rafId !== 0; },
    pending() { return timers.length; },
  };
}

export { RESOLVED };
