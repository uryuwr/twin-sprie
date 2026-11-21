/* DOM 特效（WAAPI，不开帧循环）：跳字、斩光、命中闪白、环、盾闪、刻印星芒、弹道光束、伏星翻开、震屏。
 * 规则（契约 §8 性能、UI设计/坑.md #24 #28 #65）：
 * - 元素全部池化；位置用元素自身的 translate / rotate / scale 属性写一次，关键帧只动 transform / opacity → 关键帧全是常量，不每次新建。
 * - 不写 fill：播完自动脱离元素，元素回到 CSS 的 opacity: 0；display 在取 / 还时各写一次。
 * - 不做 filter / mask / box-shadow 动画，SVG 里不用 filter。
 * - 正在播的动画都登记在册：页面隐藏时一起 pause、显示时 play；慢放时改 playbackRate；清场时 cancel。
 */
import { createPool } from './pool.js';
import { T } from './timing.js';
import { TRAP } from '../layout.js';

/* ---------- 常量关键帧 ---------- */
const fr = Object.freeze;
const NUM_T = 'translate(-50%, -50%) translateY(';
export const KF = fr({
  num: fr([
    fr({ transform: NUM_T + '0px) scale(0.5)', opacity: 0 }),
    fr({ transform: NUM_T + '-16px) scale(1.12)', opacity: 1, offset: 0.14 }),
    fr({ transform: NUM_T + '-26px) scale(1)', opacity: 1, offset: 0.4 }),
    fr({ transform: NUM_T + '-70px) scale(0.96)', opacity: 0 }),
  ]),
  numBig: fr([
    fr({ transform: NUM_T + '0px) scale(0.5)', opacity: 0 }),
    fr({ transform: NUM_T + '-20px) scale(1.3)', opacity: 1, offset: 0.12 }),
    fr({ transform: NUM_T + '-30px) scale(1.04)', opacity: 1, offset: 0.42 }),
    fr({ transform: NUM_T + '-78px) scale(1)', opacity: 0 }),
  ]),
  label: fr([
    fr({ transform: NUM_T + '6px) scale(0.9)', opacity: 0 }),
    fr({ transform: NUM_T + '0px) scale(1)', opacity: 1, offset: 0.15 }),
    fr({ transform: NUM_T + '-10px) scale(1)', opacity: 1, offset: 0.7 }),
    fr({ transform: NUM_T + '-22px) scale(1)', opacity: 0 }),
  ]),
  slash: fr([
    fr({ transform: 'rotate(-48deg) scale(0.82)', opacity: 0 }),
    fr({ transform: 'rotate(-20deg) scale(0.95)', opacity: 1, offset: 0.22 }),
    fr({ transform: 'rotate(8deg) scale(1.03)', opacity: 0.9, offset: 0.6 }),
    fr({ transform: 'rotate(18deg) scale(1.06)', opacity: 0 }),
  ]),
  impact: fr([
    fr({ transform: 'scale(0.35) rotate(0deg)', opacity: 1 }),
    fr({ transform: 'scale(1.15) rotate(12deg)', opacity: 0 }),
  ]),
  ringOut: fr([
    fr({ transform: 'scale(0.3)', opacity: 0.95 }),
    fr({ transform: 'scale(1)', opacity: 0 }),
  ]),
  ringIn: fr([
    fr({ transform: 'scale(1.5)', opacity: 0 }),
    fr({ transform: 'scale(1)', opacity: 0.9, offset: 0.55 }),
    fr({ transform: 'scale(0.7)', opacity: 0 }),
  ]),
  shield: fr([
    fr({ transform: 'scale(0.6)', opacity: 0 }),
    fr({ transform: 'scale(1)', opacity: 1, offset: 0.3 }),
    fr({ transform: 'scale(1.06)', opacity: 0.8, offset: 0.6 }),
    fr({ transform: 'scale(1.12)', opacity: 0 }),
  ]),
  glint: fr([
    fr({ transform: 'scale(0) rotate(-30deg)', opacity: 1 }),
    fr({ transform: 'scale(1.25) rotate(0deg)', opacity: 1, offset: 0.35 }),
    fr({ transform: 'scale(0.9) rotate(15deg)', opacity: 0 }),
  ]),
  beam: fr([
    fr({ transform: 'scale(0, 1)', opacity: 1 }),
    fr({ transform: 'scale(1, 1)', opacity: 1, offset: 0.45 }),
    fr({ transform: 'scale(1, 0.3)', opacity: 0 }),
  ]),
  flip: fr([
    fr({ transform: 'perspective(240px) rotateY(90deg) scale(1)', opacity: 1 }),
    fr({ transform: 'perspective(240px) rotateY(0deg) scale(1.06)', opacity: 1, offset: 0.4 }),
    fr({ transform: 'perspective(240px) rotateY(0deg) scale(1.3)', opacity: 0 }),
  ]),
});

/** 震屏关键帧（振幅来自令牌，mount 时建一次）。 */
export function shakeFrames(a) {
  const r = (v) => Math.round(v * 10) / 10;
  return fr([
    fr({ transform: 'translate(0px, 0px)' }),
    fr({ transform: 'translate(' + r(a) + 'px, ' + r(-a * 0.5) + 'px)', offset: 0.18 }),
    fr({ transform: 'translate(' + r(-a * 0.8) + 'px, ' + r(a * 0.4) + 'px)', offset: 0.42 }),
    fr({ transform: 'translate(' + r(a * 0.4) + 'px, 0px)', offset: 0.7 }),
    fr({ transform: 'translate(0px, 0px)' }),
  ]);
}

/* 缓动：令牌 --fx-ease-num / --fx-ease-slash / --fx-ease-pop（控制器 mount 前读一次放进 ctx.tokens.fx.ease，index 经 setEase 传进来）。
 * 下面只是令牌缺席（node 桩）时的兜底，与 tokens.css 一致。 */
const EASE = { num: 'cubic-bezier(0.16, 0.84, 0.3, 1)', slash: 'cubic-bezier(0.55, -0.3, 0.8, 0.1)', pop: 'cubic-bezier(0.16, 0.84, 0.3, 1)',
  enter: 'cubic-bezier(0.16, 0.84, 0.3, 1)', exit: 'cubic-bezier(0.5, 0, 0.84, 0.3)' };   // UI 动效统一：只用四条命名缓动

/* ---------- 池化元素的静态内容（建元素时用一次，冷路径） ---------- */
const SLASH_D = 'M-95.3 -55 A110 110 0 0 1 95.3 -55 A153.2 153.2 0 0 0 -95.3 -55Z';
const SVG_SLASH = '<svg viewBox="-150 -150 300 300" width="300" height="300" aria-hidden="true">' +
  '<path class="ts-fx-sl-glow" d="' + SLASH_D + '"/>' +
  '<path class="ts-fx-sl-body" d="' + SLASH_D + '"/>' +
  '<path class="ts-fx-sl-edge" d="M-95.3 -55 A110 110 0 0 1 95.3 -55"/></svg>';
function raysPath() {
  let d = '';
  for (let i = 0; i < 8; i++) {
    const L = i % 2 ? 46 : 78, a = (i * 45 + 10) * Math.PI / 180;
    const c = Math.cos(a), s = Math.sin(a);
    // 菱形射线：(0,-14) (-2.2,-L) (0,-L-8) (2.2,-L)，绕原点旋转 a
    const pt = (x, y) => (x * c - y * s).toFixed(1) + ' ' + (x * s + y * c).toFixed(1);
    d += 'M' + pt(0, -14) + 'L' + pt(-2.2, -L) + 'L' + pt(0, -L - 8) + 'L' + pt(2.2, -L) + 'Z';
  }
  return d;
}
const SVG_RAYS = '<svg viewBox="-100 -100 200 200" width="200" height="200" aria-hidden="true"><path class="ts-fx-ray" d="' + raysPath() + '"/></svg>';
function star4(r, ri) {
  return 'M0 ' + (-r) + ' Q' + ri + ' ' + (-ri) + ' ' + r + ' 0 Q' + ri + ' ' + ri + ' 0 ' + r +
    ' Q' + (-ri) + ' ' + ri + ' ' + (-r) + ' 0 Q' + (-ri) + ' ' + (-ri) + ' 0 ' + (-r) + 'Z';
}
const SVG_GLINT = '<svg viewBox="-50 -50 100 100" width="100" height="100" aria-hidden="true">' +
  '<circle class="ha" r="15"/><path class="st" d="' + star4(34, 7) + '"/><circle class="co" r="4.5"/></svg>';

/**
 * @param {HTMLElement} layer   ts-fx 层（设计坐标 1600×900）
 * @param {Object} env          { doc }
 * @param {{writes: number}} stats
 * @param {() => void} onEnd    任一动画结束（播完或被取消）后调用（index 用来判空闲）
 */
export function createDomFx(layer, env, stats, onEnd) {
  const doc = env.doc;
  const anims = [];         // 正在播的动画
  let active = 0;
  let rate = 1, paused = false;
  let kd = 1;               // 时长倍数 = 1 / speed（index 每次 play 前设）
  const ease = Object.assign({}, EASE);
  const OPT = { duration: 0, delay: 0, easing: 'linear' };   // 复用（animate 会拷贝参数，不留引用）

  function mk(cls, html) {
    const el = doc.createElement('div');
    el.className = 'ts-fx-e ' + cls;
    if (html) el.innerHTML = html;
    layer.appendChild(el);
    return el;
  }
  function evict(s) { if (s.anim) s.anim.cancel(); }

  const pools = {
    num: createPool(() => {
      const el = mk('ts-fx-num');
      const k = doc.createElement('span'); k.className = 'k';
      const v = doc.createElement('span'); v.className = 'v';
      el.appendChild(k); el.appendChild(v);
      return { el: el, k: k, v: v, cls: '' };
    }, 32, evict),
    slash: createPool(() => ({ el: mk('ts-fx-slash', SVG_SLASH), cls: '' }), 8, evict),
    impact: createPool(() => ({ el: mk('ts-fx-impact', SVG_RAYS), cls: '' }), 12, evict),
    ring: createPool(() => ({ el: mk('ts-fx-ring'), cls: '' }), 10, evict),
    shield: createPool(() => ({ el: mk('ts-fx-shield'), cls: '' }), 6, evict),
    glint: createPool(() => ({ el: mk('ts-fx-glint', SVG_GLINT), cls: '' }), 12, evict),
    beam: createPool(() => ({ el: mk('ts-fx-beam'), cls: '' }), 6, evict),
    flip: createPool(() => {
      const el = mk('ts-fx-flip');
      // 尺寸取 layout 的伏星立牌（坐标唯一来源），居中靠负外边距
      el.style.width = TRAP.w + 'px'; el.style.height = TRAP.h + 'px';
      el.style.marginLeft = (-TRAP.w / 2) + 'px'; el.style.marginTop = (-TRAP.h / 2) + 'px';
      return { el: el, cls: '' };
    }, 4, evict),
  };

  /* —— 公共小工具 —— */
  const r1 = (v) => Math.round(v * 10) / 10;
  function setCls(it, base, cls) {
    if (it.cls === cls) return;   // 类名没变不写
    it.cls = cls;
    it.el.className = 'ts-fx-e ' + base + (cls ? ' ' + cls : '');
    stats.writes++;
  }
  function place(el, x, y) { el.style.translate = r1(x) + 'px ' + r1(y) + 'px'; stats.writes++; }
  function show(el) { el.style.display = 'block'; stats.writes++; }

  function track(a, pool, slot) {
    const sq = slot ? slot.seq : 0;
    if (slot) slot.anim = a;
    if (rate !== 1) a.playbackRate = rate;
    if (paused) a.pause();
    anims.push(a);
    active++;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      active--;
      const i = anims.indexOf(a);
      if (i >= 0) { anims[i] = anims[anims.length - 1]; anims.pop(); }
      if (slot && pool.give(slot, sq)) { slot.item.el.style.display = 'none'; stats.writes++; }
      onEnd();
    };
    a.onfinish = end;
    a.oncancel = end;
    return a;
  }
  function run(pool, slot, kf, dur, ease, delay) {
    OPT.duration = dur * kd;
    OPT.delay = delay > 0 ? delay * kd : 0;
    OPT.easing = ease;
    return track(slot.item.el.animate(kf, OPT), pool, slot);
  }

  /* —— 各种特效（坐标都是设计坐标；delay 是基准毫秒，内部按 speed 换算） —— */

  /** 跳字 / 浮字。val = 主文字；key = 前面的小字（"格挡"），可为空；cls = 修饰类（is-hurt / is-block / is-label / ts-p1 …）。 */
  function num(x, y, val, key, cls, big, delay) {
    const p = pools.num, s = p.take(), it = s.item;
    setCls(it, 'ts-fx-num', cls);
    if (it.k.textContent !== key) { it.k.textContent = key; stats.writes++; }
    it.v.textContent = val; stats.writes++;
    place(it.el, x, y); show(it.el);
    const label = cls.indexOf('is-label') >= 0;
    run(p, s, label ? KF.label : big ? KF.numBig : KF.num, label ? T.label : big ? T.numBig : T.num, ease.num, delay);
  }

  /** 斩击光弧：rot 度、flip 镜像、sc 缩放（光弧半径 110 × sc）。cls = 出手者识别色类（刃口细线）。 */
  function slash(x, y, rot, flip, sc, cls, heavy) {
    const p = pools.slash, s = p.take(), it = s.item, el = it.el;
    setCls(it, 'ts-fx-slash', cls);
    place(el, x, y);
    el.style.rotate = rot + 'deg';
    el.style.scale = r1(flip ? -sc * 100 : sc * 100) / 100 + ' ' + r1(sc * 100) / 100;
    stats.writes += 2;
    show(el);
    run(p, s, KF.slash, heavy ? T.slashHeavy : T.slash, ease.slash, 0);
  }

  /** 命中闪白：胸口白色冲击光 + 八道射线（半径约 100 × sc）。 */
  function impact(x, y, sc, delay) {
    const p = pools.impact, s = p.take(), el = s.item.el;
    place(el, x, y);
    el.style.scale = String(r1(sc * 100) / 100); stats.writes++;
    show(el);
    run(p, s, KF.impact, T.impact, ease.pop, delay);
  }

  /** 环：r = 最终半径（px）；inward = 从外向内收（揭晓 / 复苏）；cls = ts-p1 / ts-p2 / is-unknown / is-soul。 */
  function ring(x, y, r, cls, inward, delay) {
    const p = pools.ring, s = p.take(), it = s.item, el = it.el;
    setCls(it, 'ts-fx-ring', cls);
    place(el, x, y);
    el.style.scale = String(r1(r / 92 * 100) / 100); stats.writes++;   // 元素本身直径 184（半径 92 = 引爆）
    show(el);
    run(p, s, inward ? KF.ringIn : KF.ringOut, inward ? T.ringIn : T.ring, inward ? ease.exit : ease.pop, delay);
  }

  /** 格挡盾闪：胸口前方的竖椭圆。 */
  function shield(x, y, sc, delay) {
    const p = pools.shield, s = p.take(), el = s.item.el;
    place(el, x, y);
    el.style.scale = String(r1(sc * 100) / 100); stats.writes++;
    show(el);
    run(p, s, KF.shield, T.shield, ease.enter, delay);
  }

  /** 刻印星芒落点（四芒星，识别色）。 */
  function glint(x, y, sc, cls, delay) {
    const p = pools.glint, s = p.take(), it = s.item, el = it.el;
    setCls(it, 'ts-fx-glint', cls);
    place(el, x, y);
    el.style.scale = String(r1(sc * 100) / 100); stats.writes++;
    show(el);
    run(p, s, KF.glint, T.glint, ease.pop, delay);
  }

  /** 弹道光束：(x0, y0) → (x1, y1)。 */
  function beam(x0, y0, x1, y1, cls) {
    const p = pools.beam, s = p.take(), it = s.item, el = it.el;
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    setCls(it, 'ts-fx-beam', cls);
    place(el, x0, y0);
    el.style.rotate = r1(Math.atan2(dy, dx) * 180 / Math.PI) + 'deg';
    el.style.scale = r1(len) / 100 + ' 1';   // 元素本身长 100
    stats.writes += 2;
    show(el);
    run(p, s, KF.beam, T.beam, ease.enter, 0);
  }

  /** 伏星翻开：立牌大小的亮面翻过来、放大淡出；边框 = 盖牌人色。 */
  function flip(x, y, sc, cls) {
    const p = pools.flip, s = p.take(), it = s.item, el = it.el;
    setCls(it, 'ts-fx-flip', cls);
    place(el, x, y);
    el.style.scale = String(r1(sc * 100) / 100); stats.writes++;
    show(el);
    run(p, s, KF.flip, T.flip, ease.enter, 0);
  }

  /* —— 震屏：对 #ts-world 播一次 composite:'add' 的位移（契约 §9）；同时只留一个，弱的不打断强的 —— */
  let shakeA = null, shakeLv = 0;
  const SHAKE_OPT = { duration: 0, easing: 'linear', composite: 'add' };
  function shake(world, kf, dur, lv) {
    if (!world || !kf) return;
    if (shakeA && shakeA.playState !== 'finished' && shakeA.playState !== 'idle') {
      if (shakeLv > lv) return;
      shakeA.cancel();
    }
    SHAKE_OPT.duration = dur * kd;
    const a = world.animate(kf, SHAKE_OPT);
    shakeA = a; shakeLv = lv;
    track(a, null, null);
  }

  /* —— 登记册操作 —— */
  function pauseAll() { paused = true; for (let i = 0; i < anims.length; i++) anims[i].pause(); }
  function resumeAll() { paused = false; for (let i = 0; i < anims.length; i++) anims[i].play(); }
  function setRate(r) {
    rate = r;
    for (let i = 0; i < anims.length; i++) {
      const a = anims[i];
      if (a.updatePlaybackRate) a.updatePlaybackRate(r); else a.playbackRate = r;
    }
  }
  /** 取消全部动画并把元素还回池（cancel 事件是异步的，这里先同步收回，迟到的回调按 seq 作废）。 */
  function cancelAll() {
    const list = anims.slice();
    for (let i = 0; i < list.length; i++) list[i].cancel();
    for (const k in pools) {
      const p = pools[k];
      p.eachLive((s) => { if (p.give(s, s.seq)) { s.item.el.style.display = 'none'; stats.writes++; } });
    }
    shakeA = null; shakeLv = 0;
  }
  function shaking() { return !!shakeA && shakeA.playState === 'running'; }

  return {
    num, slash, impact, ring, shield, glint, beam, flip, shake,
    pauseAll, resumeAll, setRate, cancelAll, shaking,
    setKd(v) { kd = v; },
    /** 缓动令牌（{num, slash, pop}，缺的保留兜底）。 */
    setEase(e) { if (e) for (const k in ease) if (e[k]) ease[k] = e[k]; },
    active() { return active; },
    pools,
  };
}
