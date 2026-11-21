/* Actor：战场上一个单位的表现（玩家 / 敌人）。原型是 DOM + 静态 SVG 的灰盒；之后换 Q 版骨骼小人只换这个实现，接口不变。
 *
 * 接口（契约 §9 stage 定下、必须保留；createStage({ actorFactory }) 可以换成别的实现）：
 *   el                         根元素；允许为 null（以后骨骼小人统一画进一张画布时）——命中只走 stage 的 hitTest
 *   place(fig)                 摆到静止站位（layout.fig 结果）；会取消进行中的前冲保持
 *   setPose(pose)              'idle' | 'ready'（已准备）| 'down'（星魂：半透明上浮）| 'dead'（隐藏，槽位保留）——都是静止姿势，不启动任何循环
 *   act(name, opts) → Promise  'lunge'{dx,dy} 前冲并停住 | 'return' 回位 | 'cast' 施放 | 'hit'{heavy,blocked} 受击 | 'die' 消散 | 'revive' 复原
 *                              另加两个：'soul' 倒下上浮成星魂 | 'windup' 出手前蓄势（"凝视：？"揭晓前）
 *                              opts.dur = 本次时长（毫秒，stage 已按 vm.speed 换算）；Promise 在动作主体结束时完成
 *   setHighlight(h)            null | 'acting'（出手白框）| 'targetable'（合法目标）| 'targeted'（正被瞄准）
 *   anchors()                  { foot, chest, head }：当前锚点（含前冲位移；星魂时胸口 / 头顶随上浮，脚底留在地面），设计坐标
 *   anchorInto(part, out)      同上，只取一个部位写进 out（指针热路径零分配）；没站位时返回 false
 *   destroy()
 *   playAction(name, opts)     任务书口径的别名：'idle' 待机 | 'attack' 攻击（前冲→回位）| 'hit' 受击 | 'soul' 星魂
 *
 * 性能（契约 §8）：idle 是静止姿势；动画全用 WAAPI、只动 transform / opacity；反复播的不写 fill（UI设计/坑.md #28），
 * 前冲这种要停住的按坑 #66：保持动画 + 显式回程 + cancel；受击闪白是一层同形白色剪影只动 opacity（不做 filter 动画）。
 */
import { hEl, sEl, anim, fin } from './dom.js';
import { shapeMarkup } from './shapes.js';

const EASE_IN = 'cubic-bezier(0.5, 0, 0.8, 0.6)';
const EASE_OUT = 'cubic-bezier(0.2, 0.75, 0.3, 1)';

/**
 * 建一个灰盒 Actor。
 * o.doc       document
 * o.ref       'p1' | 'e1' …（写进 data-ref）
 * o.kind      'player' | 'enemy'
 * o.pid       玩家的 pid（加 .ts-p1 / .ts-p2，识别色竖条用）
 * o.shape     shapes.js 的形状键
 * o.dims      layout.CHIBI 或 ECLS[x]（标准框 w / h）
 * o.w         stage 的写入器（DOM 写入计数归 stage.stats）
 * o.soulLift  星魂上浮量（layout.UNIT.soulLift）
 * o.ease      { in, out }（令牌 --ease-in / --ease-out，stage 在 mount 时读一次）
 */
export function createGreyActor(o) {
  const doc = o.doc, w = o.w, dims = o.dims;
  const lift = o.soulLift || 24;
  const easeIn = (o.ease && o.ease.in) || EASE_IN, easeOut = (o.ease && o.ease.out) || EASE_OUT;
  const live = new Set();

  // 结构：根（站位）> 移动层（前冲）> [框、影子、上浮层（星魂）> 姿势层（受击 / 施放）> SVG]
  const root = hEl(doc, 'div', 'ts-stg-actor' + (o.pid ? ' ts-' + o.pid : ''));
  root.setAttribute('data-ts', 'actor');
  root.setAttribute('data-ref', o.ref);
  root.setAttribute('data-kind', o.kind);
  const move = hEl(doc, 'div', 'ts-stg-a-move', root);
  const shadow = hEl(doc, 'div', 'ts-stg-a-shadow', move);
  const frame = hEl(doc, 'div', 'ts-stg-a-frame', move);
  const float = hEl(doc, 'div', 'ts-stg-a-float', move);
  const pose = hEl(doc, 'div', 'ts-stg-a-pose', float);
  const svg = sEl(doc, 'svg', { class: 'ts-stg-a-svg', viewBox: '0 0 ' + dims.w + ' ' + dims.h, preserveAspectRatio: 'none' }, pose);
  const body = sEl(doc, 'g', { class: 'ts-stg-a-body' }, svg);
  const flash = sEl(doc, 'g', { class: 'ts-stg-a-fl' }, svg);
  const markup = shapeMarkup(o.shape, dims.w, dims.h);
  body.innerHTML = markup;
  flash.innerHTML = markup;

  let fig = null, face = 1, curPose = 'idle';
  let offX = 0, offY = 0, lunged = false, holds = [];

  const dur = (op, base) => (op && op.dur > 0 ? op.dur : base);
  const tr = (x, y) => 'translate(' + x + 'px, ' + y + 'px)';
  const dropHolds = () => { for (const a of holds) a.cancel(); holds = []; };

  function place(f) {
    dropHolds();
    offX = 0; offY = 0; lunged = false;
    fig = f;
    face = f.face || 1;
    const b = f.box;
    w.style(root, 'left', b.x + 'px');
    w.style(root, 'top', b.y + 'px');
    w.style(root, 'width', b.w + 'px');
    w.style(root, 'height', b.h + 'px');
    w.style(root, 'z-index', String(Math.round(f.y)));   // 脚底越靠下越在前（L3 自己是叠放上下文）
    w.style(shadow, 'height', 18 * f.s + 'px');
    w.style(shadow, 'bottom', -9 * f.s + 'px');
    // 生图 / 灰盒一律朝右画，朝左由代码水平翻转（骨架 §2.2）
    w.attr(body, 'transform', face < 0 ? 'translate(' + dims.w + ' 0) scale(-1 1)' : null);
    w.attr(flash, 'transform', face < 0 ? 'translate(' + dims.w + ' 0) scale(-1 1)' : null);
  }

  function setPose(p) {
    curPose = p;
    w.attr(root, 'data-pose', p);
    w.attr(root, 'data-down', p === 'down' ? '' : null);
    w.style(float, 'transform', p === 'down' ? 'translateY(' + -lift + 'px)' : null);
  }

  function setHighlight(h) { w.attr(root, 'data-hl', h || null); }

  function anchors() {
    if (!fig) return null;
    const up = curPose === 'down' ? lift : 0;
    return {
      foot: { x: fig.x + offX, y: fig.y + offY },
      chest: { x: fig.chest.x + offX, y: fig.chest.y + offY - up },
      head: { x: fig.head.x + offX, y: fig.head.y + offY - up },
    };
  }

  function anchorInto(k, out) {
    if (!fig) return false;
    const up = curPose === 'down' ? lift : 0;
    if (k === 'foot') { out.x = fig.x + offX; out.y = fig.y + offY; return true; }
    const p = k === 'head' ? fig.head : fig.chest;
    out.x = p.x + offX; out.y = p.y + offY - up;
    return true;
  }

  // —— 动作 ——
  function lunge(op) {
    const dx = +op.dx || 0, dy = +op.dy || 0, d = dur(op, 180);
    const x0 = offX, y0 = offY, lean = face * 6;
    dropHolds();
    const m = anim(move, [{ transform: tr(x0, y0) }, { transform: tr(dx, dy) }], { duration: d, easing: easeIn, fill: 'forwards' }, live);
    const p = anim(pose, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(' + lean + 'deg)' }], { duration: d, easing: easeIn, fill: 'forwards' }, live);
    holds = [m, p].filter(Boolean);
    offX = dx; offY = dy; lunged = true;
    return fin(m);
  }
  function ret(op) {
    if (!lunged) return Promise.resolve();
    const d = dur(op, 260), lean = face * 6;
    const m = anim(move, [{ transform: tr(offX, offY) }, { transform: tr(0, 0) }], { duration: d, easing: easeOut }, live);
    anim(pose, [{ transform: 'rotate(' + lean + 'deg)' }, { transform: 'rotate(0deg)' }], { duration: d, easing: easeOut }, live);
    dropHolds();   // 先起回程、再取消保持，避免跳一帧（坑 #66）
    offX = 0; offY = 0; lunged = false;
    return fin(m);
  }
  function cast(op) {
    const d = dur(op, 260);
    const a = anim(pose, [
      { transform: 'translateY(0px) scale(1)' },
      { transform: 'translateY(-10px) scale(1.04)', offset: 0.4 },
      { transform: 'translateY(0px) scale(1)' }], { duration: d, easing: easeOut, composite: 'add' }, live);
    return fin(a);
  }
  function windup(op) {
    const d = dur(op, 260), k = -face * 12;
    const a = anim(pose, [
      { transform: 'translateX(0px) rotate(0deg)' },
      { transform: 'translateX(' + k + 'px) rotate(' + -face * 4 + 'deg)', offset: 0.6 },
      { transform: 'translateX(0px) rotate(0deg)' }], { duration: d, easing: easeOut, composite: 'add' }, live);
    return fin(a);
  }
  function hit(op) {
    const d = dur(op, 300), dir = -face;   // 往背后退
    const amp = op.blocked ? 4 : op.heavy ? 16 : 10;
    const a = anim(pose, [
      { transform: 'translateX(0px)' },
      { transform: 'translateX(' + dir * amp + 'px)', offset: 0.2 },
      { transform: 'translateX(' + dir * amp * 0.4 + 'px)', offset: 0.45 },
      { transform: 'translateX(0px)' }], { duration: d, easing: 'ease-out', composite: 'add' }, live);
    if (!op.blocked) anim(flash, [{ opacity: 0 }, { opacity: op.heavy ? 0.95 : 0.8, offset: 0.15 }, { opacity: 0 }], { duration: d * 0.8 }, live);
    return fin(a);
  }
  function die(op) {
    const d = dur(op, 600);
    // 结束值与 setPose('dead') 的静止样子一致（opacity 0），不写 fill
    const a = anim(root, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-26px) scale(0.92)' }], { duration: d, easing: easeIn }, live);
    return fin(a);
  }
  function soul(op) {
    const d = dur(op, 420);
    // 只给起点关键帧：终点 = setPose('down') 写好的静止样子（上浮 + 半透明）
    const a = anim(float, [{ transform: 'translateY(0px)', opacity: 1, offset: 0 }], { duration: d, easing: easeOut }, live);
    return fin(a);
  }
  function revive(op) {
    const d = dur(op, 420);
    const a = anim(float, [{ transform: 'translateY(' + -lift + 'px)', opacity: 0.6, offset: 0 }], { duration: d, easing: easeOut }, live);
    anim(flash, [{ opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0 }], { duration: d }, live);
    return fin(a);
  }

  function act(name, op) {
    op = op || {};
    switch (name) {
      case 'lunge': return lunge(op);
      case 'return': return ret(op);
      case 'cast': return cast(op);
      case 'windup': return windup(op);
      case 'hit': return hit(op);
      case 'die': return die(op);
      case 'soul': return soul(op);
      case 'revive': return revive(op);
      default: return Promise.resolve();
    }
  }

  /** 任务书口径的别名（待机 / 攻击 / 受击 / 星魂）。攻击 = 前冲到 opts.dx/dy 再回位。 */
  function playAction(name, op) {
    op = op || {};
    if (name === 'idle') { setPose('idle'); return Promise.resolve(); }
    if (name === 'attack') return lunge(op).then(() => ret(op));
    if (name === 'hit') return hit(op);
    if (name === 'soul') { setPose('down'); return soul(op); }
    return act(name, op);
  }

  function destroy() {
    for (const a of live) a.cancel();
    live.clear();
    holds = [];
    root.remove();
  }

  return {
    el: root,
    ref: o.ref,
    get lunged() { return lunged; },
    place, setPose, setHighlight, anchors, anchorInto, act, playAction, destroy,
  };
}
