/* 演员渲染器的限帧循环（A 运行时岗）：全页一个，性能工程/坑.md #45 的写法。
 * - setTimeout 等到下一个时间槽（提前 SLOT_LEAD_MS）再挂一次 rAF，两帧之间不按屏幕刷新率空转；按理想时间轴排帧
 *   （nextAt += 1000/fps，落后半帧以上重新对齐，不追帧）。
 * - syncToDisplay 用显示刷新信号挑选已到期的一帧，避免较粗的系统计时器把连续画面分到不均匀的刷新周期。
 * - 帧率由 wantFps() 每帧重新决定（30 / 15 / 0）；0 = 画完这一帧就停（既没有 rAF 也没有计时器）。
 * - kick()：开始动作 / 补画——清掉等待中的计时器，下一个 vsync 就画；循环没跑时也会画一帧（即使 wantFps 为 0）。
 * - stop()：页面隐藏 / setActive(false) / dispose。时间冻结：恢复时第一帧 dt = 0（不把隐藏期间的时间补上）。
 * 时钟、rAF、计时器都可注入（node 单测用假时钟）。onFrame 抛错时循环照样排下一帧，错误交给 onError（坑 #37）。
 */
import { LOOP } from './contracts.js';

/**
 * @param {object} o
 * @param {(dt:number, now:number)=>void} o.onFrame   dt = 秒（已夹到 MAX_DT_S，未乘速度）
 * @param {()=>number} o.wantFps                        本帧之后要的帧率（0 = 停）
 * @param {boolean|Function} [o.syncToDisplay]          可见的动画预览使用；也可传函数（每帧现问：全局舞台在有帧率上限的场景里返回 false，改用计时器排槽，确定性 ≤ 上限）
 * @param {(e:any)=>void} [o.onError]
 * @param {object} [o.env] { now, raf, caf, setTimeout, clearTimeout }
 */
export function createLoop(o) {
  const env = o.env || {};
  const g = globalThis;
  const now = env.now || (() => g.performance.now());
  const raf = env.raf || ((f) => g.requestAnimationFrame(f));
  const caf = env.caf || ((h) => g.cancelAnimationFrame(h));
  const st = env.setTimeout || ((f, ms) => g.setTimeout(f, ms));
  const ct = env.clearTimeout || ((h) => g.clearTimeout(h));
  const lead = LOOP.SLOT_LEAD_MS, maxDt = LOOP.MAX_DT_S;

  let rafH = 0, timer = 0, last = 0, nextAt = 0, fpsNow = 0;
  const sync = typeof o.syncToDisplay === 'function' ? o.syncToDisplay : () => !!o.syncToDisplay;
  const S = { frames: 0, rafs: 0, timers: 0 };

  function frame(t) {
    rafH = 0;
    const dt = Math.min(maxDt, Math.max(0, t - last) / 1000);
    last = t;
    S.frames++;
    try { o.onFrame(dt, t); } catch (e) { if (o.onError) o.onError(e); }
    let fps = 0;
    try { fps = o.wantFps(); } catch (e) { if (o.onError) o.onError(e); fps = 0; }
    fpsNow = fps;
    if (!fps || rafH || timer) return;          // 停；或回调里已经 kick 过
    const per = 1000 / fps;
    if (sync()) {
      // 31.25ms 刷新与 30fps 的 33.33ms 足够接近，应连续画，避免周期性空过一整次刷新。
      nextAt = t + per - Math.min(2.5, per * 0.08);
      rafH = raf(onRefresh); S.rafs++;
      return;
    }
    nextAt += per;
    if (nextAt < t + per * 0.5) nextAt = t + per;   // 掉帧后重新对齐
    // rAF 的参数是合成器帧时间戳，回调实际进入时可能已晚一个 vsync。
    // 在提交本帧后用墙钟算剩余等待，避免把已消耗的时间再等一次。
    const wait = nextAt - now() - lead;
    if (wait <= 1) { rafH = raf(frame); S.rafs++; } else { timer = st(onSlot, wait); S.timers++; }
  }
  function onSlot() { timer = 0; rafH = raf(frame); S.rafs++; }
  function onRefresh(t) {
    if (t >= nextAt) { frame(t); return; }
    rafH = raf(onRefresh); S.rafs++;
  }

  /** 循环没跑且 wantFps > 0 时开始。 */
  function run() {
    if (rafH || timer) return;
    if (!o.wantFps()) return;
    last = nextAt = now();
    rafH = raf(frame); S.rafs++;
  }
  /** 立刻在下一个 vsync 画一帧（动作开始 / 属性变了要补画）；之后按 wantFps 继续或停。 */
  function kick() {
    if (rafH) {
      if (sync()) nextAt = now();
      return;
    }
    if (timer) { ct(timer); timer = 0; nextAt = now(); rafH = raf(frame); S.rafs++; return; }
    last = nextAt = now();
    rafH = raf(frame); S.rafs++;
  }
  function stop() {
    if (timer) { ct(timer); timer = 0; }
    if (rafH) { caf(rafH); rafH = 0; }
  }
  return {
    run, kick, stop,
    get running() { return !!(rafH || timer); },
    get fps() { return fpsNow; },
    counts: S,
  };
}
