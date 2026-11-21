/* 手牌高光随星潮扫过（统一渲染 v1 · 共享时间场的 DOM 一侧）：星潮环从隙口外扩、扫到手牌带时，每张牌按自己离隙口的折隙距离先后亮一道高光。
 * 不改 cards 模块：在每张手牌的卡面根元素（[data-ts=card] > .ts-card）末尾挂一个 <i class="ts-tide-sheen"><b></b></i>（只挂一次）。
 * 每个星潮周期开头排一次：读一次牌的位置（批量 getBoundingClientRect，不在帧里读布局），按"环什么时候扫到这张牌"给每张牌起一段
 * 一次性 WAAPI（只动 transform / opacity，交给合成线程，不写 DOM 属性 / 样式，待机"DOM 零写入"仍成立）。星潮停（省电 / 隐藏 / 不在战斗）→ 全部取消。
 */
import { getTide, foldDist, TIDE } from './tide.js';

const BAND = 170;                     // 高光扫过一张牌用的环宽（折隙距离）
const TRAVEL = 300;                   // 高光条从牌左侧外到右侧外的位移（设计 px）
const KF_B = Object.freeze([Object.freeze({ transform: 'translateX(0px)' }), Object.freeze({ transform: 'translateX(' + TRAVEL + 'px)' })]);
const KF_I = Object.freeze([Object.freeze({ opacity: 0 }), Object.freeze({ opacity: 0.55, offset: 0.3 }), Object.freeze({ opacity: 0.55, offset: 0.7 }), Object.freeze({ opacity: 0 })]);

/** 环扫到折隙距离 d 时，在周期里的时刻（秒）。 */
function tAt(d) {
  const u = Math.max(0, Math.min(1, (d - TIDE.r0) / (TIDE.r1 - TIDE.r0)));
  return Math.pow(u, 1 / TIDE.pow) * TIDE.period;
}

export function attachHandSheen(o) {
  const root = o.root, stageEl = o.stageEl, doc = o.doc || (root && root.ownerDocument);
  const T = getTide();
  const seen = new WeakMap();
  const anims = [];
  let period = -1, scheduled = 0;

  function cancel() { for (const a of anims) a.cancel(); anims.length = 0; }
  function schedule(t) {
    cancel();
    if (!root.isConnected) return;
    const sr = stageEl.getBoundingClientRect(), k = sr.width / 1600;
    if (!(k > 0)) return;
    const now = ((t.t % TIDE.period) + TIDE.period) % TIDE.period;
    const els = root.querySelectorAll('[data-ts="card"]');
    for (let i = 0; i < els.length; i++) {
      const slot = els[i], card = slot.firstElementChild;
      if (!card || !card.animate) continue;
      let it = seen.get(card);
      if (!it) {
        const sh = doc.createElement('i'); sh.className = 'ts-tide-sheen'; sh.setAttribute('aria-hidden', 'true');
        const b = doc.createElement('b'); sh.appendChild(b); card.appendChild(sh);
        it = { sh, b };
        seen.set(card, it);
      }
      const r = slot.getBoundingClientRect();
      const d = foldDist((r.left + r.width / 2 - sr.left) / k, (r.top + r.height / 2 - sr.top) / k);
      const t0 = tAt(d - BAND), t1 = tAt(d + BAND);
      if (t1 <= now) continue;                           // 这一周期已经扫过去了
      const delay = Math.max(0, t0 - now) * 1000, dur = Math.max(120, (t1 - Math.max(t0, now)) * 1000);
      anims.push(it.b.animate(KF_B, { duration: dur, delay, easing: 'linear' }));
      anims.push(it.sh.animate(KF_I, { duration: dur, delay, easing: 'linear' }));
      scheduled++;
    }
  }
  function tick(t) {
    if (!t.active) { if (anims.length) cancel(); period = -1; return; }
    const p = Math.floor(t.t / TIDE.period);
    if (p !== period) { period = p; schedule(t); }
  }
  const off = T.subscribe(tick);
  return {
    get scheduled() { return scheduled; },
    detach() { off(); cancel(); },
  };
}
