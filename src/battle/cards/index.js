/* cards 模块（卡牌与手牌）· 战斗原型 v1
 * 契约：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md（§2 交互、§8 视图约定、§9 cards 要点）与 src/battle/contracts.js。
 *
 * 负责：卡牌组件（renderCard 服务）、代码纹章、扇形手牌（卡与卡不遮说明文字）、悬停放大 1.3×、点选 / 拖拽选目标、
 *       费用不足等拒绝反馈、搭档"预备中"迷你牌与虚线、瞄准箭头与效果预估、伏星选给谁、伏星位悬停卡面、卡牌详情（关键词说明）。
 * 不负责：规则（只读 selectors，绝不调 apply）；能量球闪烁（hud 听 UI.DENY）；聚焦圈与合法目标高亮（stage 读 vm.aim）。
 *
 * 数据流：
 *   - 选中状态只认 vm.prep[local]（模块里不另存）：点牌 → emit SELECT / AIM → 控制器写 vm.prep / vm.aim → update 画出来。
 *   - 出牌只经 ctx.dispatch(指令)；指令带 pid = vm.local（热座一人操控两名角色也走这条通道）。
 *   - update(vm)：只在值变化时写 DOM（writer 缓存），静止时 stats.writes 不增长；play(ev)：只放会自己消失的演出。
 * 性能：没有常驻循环；动画全用 WAAPI、只动 transform / opacity；指针跟踪只在"有选中牌 / 正在拖"时挂监听；
 *       手牌元素按 uid 复用（同一张牌下回合再抽到不重建）。 */

import { UI, EV, CMD, REJECT, REJECT_TEXT, PIDS } from '../contracts.js';
import { HUD, TRAP, W, H } from '../layout.js';
import { readTokens, trapSlotOf } from '../shared.js';
import { createWriter } from './writer.js';
import { FAN, fanLayout, slotTf, slotRect, arrowGeom, prepLineD, inRect } from './fan.js';
import { buildCard, refreshCard, viewFromDef, defsSVG, labelOf, NS } from './card.js';
import { charOfState } from './art/index.js';
import { registerInspector, inspect, bindLongPress } from '../inspect.js';
import {
  TEXT, fmt, isTargeted, partnerOf, refOwner, isTrapRef, legalRef,
  decideClick, decidePick, buildCmd, hintText, previewTag, aoeTags, trapNoteText,
} from './targeting.js';

const CW = HUD.card.w, CH = HUD.card.h;
const BIG_SCALE = HUD.hover.w / CW;                 // 悬停 / 选中放大 1.3×
const BIG_BOTTOM = HUD.hover.y + HUD.hover.h;       // 放大牌底边；顶边 = HUD.hover.y（y 540）
const REST_BOTTOM = H - FAN.bottomPad - FAN.arcMax; // 静止牌底边（最外侧再下沉 arcMax，仍不出屏）
const FIELD_Y = HUD.hover.y + 40;                   // 指针高于这条线 = 进入战场（选目标时牌缩回、只留箭头）
const DRAG_START = 10;                              // 按下后移动超过这么多（设计像素）才算拖拽
const STAGGER = 40;                                 // 抽牌逐张飞入的间隔（ms，基准）= --mo-stagger（UI 动效统一 §1.1）
const PREP = HUD.prepCard;

const r1 = (n) => Math.round(n * 10) / 10;

/** 工厂：每次 create 一份独立状态（UI设计/坑.md #37）。 */
export function createCards() {
  let ctx = null, R = null, D = {}, doc = null, win = null;
  const stats = { writes: 0 };
  const w = createWriter(stats);
  const offs = [];
  const flights = new Set();        // 进行中的 WAAPI（destroy 时取消）
  const L = [];                     // 扇形布局输出（复用，热路径不 new）

  // —— DOM ——
  let layer = null, detailLayer = null, flyLayer = null;
  let linesSvg = null, arrowG = null, arrowPath = null, arrowHead = null, prepPath = null;
  let prepWrap = null, prepLabel = null, prepCardEl = null, prepKey = null, prepAim = null;
  let hintEl = null, hintSpan = null, denyEl = null, denySpan = null, denyAnim = null, denyTimer = 0;
  let discardEl = null, discardSpan = null;   // 11.29 #7：选弃牌时手牌区上方醒目提示「请选择一张牌丢弃」
  let tagEl = null, tagMain = null, tagSub = null, tagCalc = null, lastCalc = '';
  const aoeEls = [];                // 群攻牌：每个敌人一枚预估标签（按需建、复用；结构同 tagEl）
  let chooserEl = null;
  let cancelEl = null;              // 屏幕上的"取消"按钮（= Esc；触屏规则：快捷键都有屏幕按钮）
  let unInspect = null;             // inspect({kind:'card'}) 的登记（右键 / 长按看详情）
  const chooseBtns = [];
  let trapWrap = null, trapBox = null, trapNote = null, trapKey = null;
  const trapFaces = new Map();
  const ghosts = new Map();         // 搭档出牌 / 伏星回弃牌堆用的临时飞牌（按 id|pid 复用）
  let dtRoot = null;
  const hands = {};                 // pid → { el, slots: Map<uid, Slot>, list: Slot[], dirty }

  // —— 本机界面状态（不进 vm 的部分：悬停、拖拽、指针）——
  let local = null;
  let hoverUid = null;
  let hoverSent = '';
  let hoverRef = null;              // stage 的 UI.HOVER（单位或伏星位）
  let drag = null;
  const ptr = { x: 0, y: 0, inField: false, on: false, seen: false };
  let lastAim = { uid: null, target: null };
  let tipOn = false;
  const entering = new Map();       // 本次抽到、等 update 建好后从抽牌堆飞入的 uid → 序号
  const tgCache = { rev: -1, uid: null, st: null, res: null };
  const dur = { xs: 90, s: 160, m: 260, l: 420 };
  const ease = { out: 'cubic-bezier(0.2, 0.75, 0.3, 1)', in: 'cubic-bezier(0.5, 0, 0.8, 0.6)', enter: 'cubic-bezier(0.2, 0.75, 0.3, 1)' };
  let gen = 0;                      // 清场序号（clear 时 +1）：迟到的"飞完交还"不再把旧元素放回新一场的手牌
  let slideIn = false;              // 刚切换了本机角色：这次布局后新手牌从下方滑入（热座切换的过渡）
  // renderSel 的上次结果（指针热路径：吸附目标、牌位、预览都没变时直接跳过，不重算箭头与标签）
  // rev = vm.rev：呈现状态是原地推进的（同一个对象），只能靠每次 update 前 +1 的 rev 判断"状态变过"
  const memo = { on: false, uid: null, tf: null, aimT: null, shrunk: false, drag: false, inField: false, x: NaN, y: NaN, pv: null, rev: -1, local: null };
  const A1 = { x: 0, y: 0 }, A2 = { x: 0, y: 0 };   // 锚点复用对象（stage.anchor 写进 out，零分配）

  /* ================= 小工具 ================= */
  function svc() { return (ctx && ctx.services) || {}; }
  function mk(tag, cls, parent) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }
  function mkSvg(tag, cls, parent) {
    const e = doc.createElementNS(NS, tag);
    if (cls) e.setAttribute('class', cls);
    if (parent) parent.appendChild(e);
    return e;
  }
  function show(el, on) { w.style(el, 'display', on ? '' : 'none'); }
  /** 目标上的效果预估标签（单体一枚 tagEl；群攻每个敌人一枚，data-aoe）。 */
  function mkTag(aoe) {
    const el = mk('div', 'ts-card-lab ts-card-tag', layer);
    if (aoe) el.setAttribute('data-aoe', '');
    const tc = mk('div', 'ts-card-lab-c', el);
    const g = { el, main: mk('b', null, tc), sub: mk('span', null, tc), calc: mk('span', 'ts-card-calc', tc) };
    show(el, false);
    return g;
  }
  /** 运行错误：走控制器的 ctx.report（进 window.__errors，测试能看到）；没有控制器（单测桩）时打到控制台。 */
  function report(where, e) {
    if (ctx && typeof ctx.report === 'function') ctx.report('cards.' + where, e);
    else if (typeof console !== 'undefined') console.error('[cards] ' + where, e);
  }
  function anchorOf(ref, part, out) {
    const a = svc().anchor;
    if (!a || ref == null) return null;
    try { return a(ref, part, out) || null; } catch (e) { report('anchor', e); return null; }
  }
  function toD(e) {
    const t = svc().toDesign;
    if (t) return t(e.clientX, e.clientY);
    return { x: e.clientX, y: e.clientY };
  }
  function curVm() { return ctx && ctx.vm ? ctx.vm() : null; }
  function speedOf(vm) { return vm && vm.speed > 0 ? vm.speed : 0; }
  function wait(ms) { return new Promise((res) => setTimeout(res, ms)); }
  function track(a) {
    flights.add(a);
    const done = () => { flights.delete(a); };
    return a.finished ? a.finished.then(done, done) : Promise.resolve();
  }
  function canPlaySafe(st, pid, uid) {
    try { return R.canPlay(st, pid, uid) || { ok: false, reason: REJECT.BAD_CMD }; } catch (e) { report('canPlay', e); return { ok: false, reason: REJECT.BAD_CMD }; }
  }
  /** 拒绝原因 = core 的真原因：把"点了什么"拼成指令交给 selectors.check（界面不另排优先级，UI设计/坑.md #45）。 */
  function denyFor(uid, kind) {
    return (target) => {
      const vm = curVm();
      if (!vm || !vm.state || typeof R.check !== 'function') return REJECT.TARGET;
      try {
        const r = R.check(vm.state, buildCmd(local, uid, kind, target == null ? null : target));
        return r && !r.ok ? r.reason : REJECT.TARGET;
      } catch (e) { report('check', e); return REJECT.TARGET; }
    };
  }
  /** cardTargets 的缓存：同一次 update（vm.rev）同一张牌只算一次。 */
  function targetsOf(vm, uid) {
    if (tgCache.uid === uid && tgCache.st === vm.state && vm.rev != null && tgCache.rev === vm.rev) return tgCache.res;
    let res = null;
    try { res = R.cardTargets(vm.state, local, uid); } catch (e) { report('cardTargets', e); res = null; }
    if (!res) res = { kind: 'none', refs: [] };
    if (!res.refs) res.refs = [];
    tgCache.uid = uid; tgCache.st = vm.state; tgCache.rev = vm.rev != null ? vm.rev : -1; tgCache.res = res;
    return res;
  }
  /** 文案只用 selectors.cardView；查不到（实例不在该玩家名下、还没开局）时退回卡定义。 */
  function viewOf(st, pid, key, id) {
    if (st && R && R.cardView) {
      let v = null;
      try { v = R.cardView(st, pid, key); } catch (e) { report('cardView', e); v = null; }
      if (!v && id && id !== key) { try { v = R.cardView(st, pid, id); } catch (e) { report('cardView', e); v = null; } }
      if (v) return v;
    }
    return viewFromDef(id || key, D.CARDS ? D.CARDS[id || key] : null);
  }
  /** 已发出等结果（vm.pending），或演出期间排队还没发（vm.queued）：都压暗、不能再点。 */
  function isPending(vm, uid) {
    if (!vm) return false;
    if (vm.pending && vm.pending.pid === local && vm.pending.uid === uid) return true;
    const q = vm.queued;
    if (q) for (let i = 0; i < q.length; i++) if (q[i].pid === local && q[i].uid === uid) return true;
    return false;
  }
  function handHas(hand, uid) {
    if (!hand) return false;
    for (let i = 0; i < hand.length; i++) if (hand[i].uid === uid) return true;
    return false;
  }
  /** 动效令牌：控制器 mount 前读好放在 ctx.tokens（时长统一为毫秒）；单测桩没有时用共用的 readTokens。 */
  function useTokens() {
    const tk = (ctx && ctx.tokens) || readTokens(doc);
    dur.xs = tk.dur.xs; dur.s = tk.dur.s; dur.m = tk.dur.m; dur.l = tk.dur.l;
    ease.out = tk.ease.out; ease.in = tk.ease.in; ease.charge = tk.ease.charge; ease.enter = tk.ease.enter || tk.ease.out;
  }
  function flyMs() { return dur.s; }   // 契约节拍：飞行 = t2（160，原 180 是档外数字；UI 动效统一 §1.1）；缓动 = 蓄力-爆发

  /* ================= mount ================= */
  function mount(c) {
    ctx = c;
    R = c.rules || {};
    D = c.data || {};
    doc = (c.dom.ui && c.dom.ui.ownerDocument) || globalThis.document;
    win = doc.defaultView || globalThis;
    useTokens();

    layer = mk('div', 'ts-cards', c.dom.ui);
    detailLayer = mk('div', 'ts-detail', c.dom.ui);

    // 共享渐变（品级描边、费用宝石）：全文档只放这一份，hud 用 renderCard 画的牌也引用它
    const defsBox = mk('div', 'ts-card-defsbox', layer);
    defsBox.innerHTML = defsSVG(D.RARITY);

    // 连线层：瞄准箭头 + 搭档预备虚线（在手牌下面：箭头像是从牌顶长出来）
    linesSvg = mkSvg('svg', 'ts-card-lines', layer);
    linesSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    prepPath = mkSvg('path', 'ts-card-prepline', linesSvg);
    // 搭档"预备中"的目标：搭档色准星（和凝视线区分方向：准星 = 搭档要打它；凝视线的箭头在搭档胸口 = 它要打搭档）
    prepAim = mkSvg('g', 'ts-card-prepaim', linesSvg);
    const pc = mkSvg('circle', null, prepAim); pc.setAttribute('r', '17');
    const pt = mkSvg('path', null, prepAim); pt.setAttribute('d', 'M0 -25 V-11 M0 11 V25 M-25 0 H-11 M11 0 H25');
    show(prepAim, false);
    arrowG = mkSvg('g', 'ts-card-arrow', linesSvg);
    arrowPath = mkSvg('path', 'ts-card-arrow-l', arrowG);
    arrowHead = mkSvg('polygon', 'ts-card-arrow-h', arrowG);
    show(prepPath, false); show(arrowG, false);

    // 搭档"预备中"迷你牌（浮在搭档头顶）
    prepWrap = mk('div', 'ts-card-prep', layer);
    prepLabel = mk('span', 'ts-card-prep-l', prepWrap);
    prepLabel.textContent = TEXT.prep;
    show(prepWrap, false);

    // 伏星位悬停卡面（明牌）+ 上方一行剩余回合说明
    trapWrap = mk('div', 'ts-card-trapface', layer);
    trapNote = mk('div', 'ts-card-trapnote', trapWrap);
    trapNote.__span = mk('span', null, trapNote);
    trapBox = mk('div', 'ts-card-trapbox', trapWrap);
    show(trapWrap, false);

    // 两人各一个手牌容器，切换只换显示
    for (let i = 0; i < PIDS.length; i++) {
      const pid = PIDS[i];
      const el = mk('div', 'ts-card-hand', layer);
      el.setAttribute('data-pid', pid);
      hands[pid] = { el: el, slots: new Map(), list: [], dirty: false };
      show(el, false);
    }

    // 牌上方的提示 / 拒绝原因 / 选弃牌提示 / 伏星二选一；目标上的效果预估
    hintEl = label('ts-card-hint'); hintSpan = hintEl.__span;
    denyEl = label('ts-card-deny'); denySpan = denyEl.__span;
    discardEl = label('ts-card-discard-prompt'); discardSpan = discardEl.__span;
    discardEl.setAttribute('data-ts', 'discardPrompt');
    w.style(discardEl, 'transform', 'translate(' + r1(HUD.hand.x + HUD.hand.w / 2) + 'px,' + r1(HUD.hand.y - 26) + 'px)');
    show(discardEl, false);
    { const g = mkTag(false); tagEl = g.el; tagMain = g.main; tagSub = g.sub; tagCalc = g.calc; }   // v1.4.1：calc = 伤害 / 格挡的来源算式（core 的 preview.calc），瞄准时常显，不靠悬停
    chooserEl = mk('div', 'ts-card-lab ts-card-chooser', layer);
    const cc = mk('div', 'ts-card-lab-c', chooserEl);
    for (let i = 0; i < 2; i++) {
      const b = mk('button', 'ts-card-cb', cc);
      b.type = 'button';
      b.__label = mk('span', null, b);
      b.__pid = null;
      b.addEventListener('mousedown', (e) => e.preventDefault());   // 不拿焦点（UI设计/坑.md #35）
      b.addEventListener('click', (e) => onChoose(e, b));
      chooseBtns.push(b);
    }
    show(chooserEl, false);

    // "取消"屏幕按钮（UI 动效统一 §9.2：每个快捷键都有屏幕按钮）：左列能量球右侧（HUD.cancel），选中牌 / 瞄准 / 选伏星位 / 星魂之助选敌时出现
    cancelEl = mk('button', 'ts-card-cancel', layer);
    cancelEl.type = 'button';
    cancelEl.setAttribute('data-ts', 'cardCancel');
    mk('span', 'ts-card-cancel-t', cancelEl).textContent = TEXT.cancel;
    mk('span', 'ts-card-kbd', cancelEl).textContent = 'Esc';
    w.style(cancelEl, 'transform', 'translate(' + HUD.cancel.x + 'px,' + HUD.cancel.y + 'px)');
    w.style(cancelEl, 'width', HUD.cancel.w + 'px');
    w.style(cancelEl, 'height', HUD.cancel.h + 'px');
    cancelEl.addEventListener('mousedown', (e) => e.preventDefault());   // 不拿焦点（UI设计/坑.md #35）
    cancelEl.addEventListener('click', onCancelBtn);
    show(cancelEl, false);

    flyLayer = mk('div', 'ts-card-fly', layer);

    if (c.services) c.services.renderCard = renderCardService;
    if (c.on) {
      offs.push(c.on(UI.HOVER, onHover));
      offs.push(c.on(UI.PICK, onPick));
      offs.push(c.on(UI.DENY, onDeny));
      offs.push(c.on(UI.HOTKEY, onHotkey));
    }
    // 统一查看入口（src/battle/inspect.js）：右键 / 触屏长按手牌 = 卡牌详情；别的模块也可以 inspect({kind:'card', ref: uid, pid, id})
    unInspect = registerInspector('card', (t) => { openDetail(t.pid || local, t.ref, t.id); return () => closeDetail(); });
  }

  function label(cls) {
    const o = mk('div', 'ts-card-lab ' + cls, layer);
    const c = mk('div', 'ts-card-lab-c', o);
    o.__span = mk('span', null, c);
    show(o, false);
    return o;
  }

  /* ================= renderCard 服务（牌堆查看、亮牌条、详情、伏星悬停、预备中共用） ================= */
  function renderCardService(id, opts) {
    opts = opts || {};
    const vm = curVm();
    const st = vm ? vm.state : null;
    const pid = opts.pid || (vm && vm.local) || PIDS[0];
    const inst = opts.inst || (id && typeof id === 'object' ? id : null);
    const cid = inst && inst.id ? inst.id : id;
    // uid 能在牌堆里找到实例；弃牌堆以前只传 id，cardView 退回未强化定义。没有 uid 时把 {id, up} 直接交给 cardView。
    const key = inst && inst.uid ? inst.uid : (inst && inst.up ? { id: cid, up: true } : cid);
    return buildCard(doc, viewOf(st, pid, key, cid), Object.assign({ char: charOfState(st, pid) }, opts), D).root;
  }

  /* ================= 手牌元素 ================= */
  function makeSlot(pid, ci, st) {
    const el = doc.createElement('div');
    el.className = 'ts-card-slot ts-' + pid;
    el.setAttribute('data-ts', 'card');
    el.setAttribute('data-uid', ci.uid);
    el.setAttribute('data-pid', pid);
    el.__twa = { 'data-ts': 'card' };
    const parts = buildCard(doc, viewOf(st, pid, ci.uid, ci.id), { size: 'hand', pid, char: charOfState(st, pid) }, D);
    el.appendChild(parts.root);
    const spip = doc.createElement('span');
    spip.className = 'ts-card-spip';
    spip.setAttribute('aria-hidden', 'true');
    el.appendChild(spip);
    const s = {
      uid: ci.uid, id: ci.id, pid: pid, el: el, card: parts.root, parts: parts, spip: spip,
      attached: false, flying: false, anim: null, has: false,
      x: 0, by: 0, rot: 0, sc: 1, tf: '',
    };
    el.addEventListener('pointerdown', (e) => onSlotDown(e, s));
    el.addEventListener('pointerenter', () => onSlotEnter(s));
    el.addEventListener('pointerleave', () => onSlotLeave(s));
    bindLongPress(el, () => onSlotInspect(s));   // 鼠标右键 / 触屏长按 t4 = 卡牌详情（同一个入口）
    return s;
  }

  /** 手牌容器与 state.players[pid].hand 对齐（顺序 = 抽到的顺序，扇形从左到右）。返回是否有变化。
   *  同一个 uid 对应的牌变了（换牌组重开、以后的整份同步 / 删牌）：丢掉旧元素重建，卡图 / 品级框 / data-id 都按新牌来。 */
  function reconcile(pid, P, st) {
    const Hd = hands[pid];
    const hand = P && P.hand ? P.hand : null;
    const n = hand ? hand.length : 0;
    let same = n === Hd.list.length;
    if (same) for (let i = 0; i < n; i++) if (Hd.list[i].uid !== hand[i].uid || Hd.list[i].id !== hand[i].id) { same = false; break; }
    if (same) return false;
    const next = [];
    for (let i = 0; i < n; i++) {
      const ci = hand[i];
      let s = Hd.slots.get(ci.uid);
      if (s && s.id !== ci.id) { if (!s.flying) detachSlot(s); Hd.slots.delete(ci.uid); s = null; }
      if (!s) { s = makeSlot(pid, ci, st); Hd.slots.set(ci.uid, s); }
      next.push(s);
    }
    for (let i = 0; i < Hd.list.length; i++) {
      const s = Hd.list[i];
      if (!s.flying && next.indexOf(s) < 0) detachSlot(s);
    }
    for (let i = 0; i < next.length; i++) {
      const s = next[i];
      if (!s.attached) { w.place(s.el, Hd.el); s.attached = true; s.has = false; }
    }
    Hd.list = next;
    Hd.dirty = true;
    return true;
  }

  function detachSlot(s) {
    if (s.anim) { s.anim.cancel(); s.anim = null; }
    w.place(s.el, null);
    s.attached = false;
    s.has = false;
    if (hoverUid === s.uid) { hoverUid = null; emitHover(null, null); hideTip(); }
  }

  /** 出牌 / 弃牌时把手里的元素接管过来飞走（play 的同步部分，先于本事件的 update）。 */
  function takeover(s) {
    const Hd = hands[s.pid];
    if (Hd.slots.get(s.uid) === s) Hd.slots.delete(s.uid);
    s.flying = true;
    if (s.anim) { s.anim.cancel(); s.anim = null; }
    w.attr(s.el, 'data-ts', 'cardFly');            // 飞行中不再算手牌（测试选择器只认 data-ts="card"）
    w.style(s.el, 'pointerEvents', 'none');
    if (hoverUid === s.uid) { hoverUid = null; emitHover(null, null); hideTip(); }
    if (drag && drag.uid === s.uid) endDrag();
  }

  /** 飞完：交还元素，下次抽到同一张牌直接复用。g = 起飞时的清场序号：清过场（开了新的一场）就只撤元素、不放回。 */
  function recycleSlot(s, a, g) {
    if (a) a.cancel();
    if (!ctx) return;
    if (g !== undefined && g !== gen) { s.flying = false; w.place(s.el, null); return; }
    s.flying = false;
    w.place(s.el, null);
    s.attached = false;
    s.has = false;
    w.attr(s.el, 'data-ts', 'card');
    w.style(s.el, 'pointerEvents', '');
    const Hd = hands[s.pid];
    if (!Hd.slots.has(s.uid)) Hd.slots.set(s.uid, s);
    const i = Hd.list.indexOf(s);
    if (i >= 0) { Hd.list.splice(i, 1); Hd.dirty = true; }
  }

  /* ================= update ================= */
  function update(vm) {
    if (!ctx || !vm || !vm.state || !hands[vm.local]) return;
    const st = vm.state;
    if (vm.local !== local) switchLocal(vm.local);
    for (let i = 0; i < PIDS.length; i++) reconcile(PIDS[i], st.players ? st.players[PIDS[i]] : null, st);
    // 拖着的牌没了 / 不在己方回合 → 结束拖拽
    if (drag) {
      const s = hands[local].slots.get(drag.uid);
      if (!s || !s.attached || s.flying || st.phase !== 'player') endDrag();
    }
    refreshLocal(vm);
    const Hd = hands[local];
    const animate = Hd.dirty && speedOf(vm) > 0;
    Hd.dirty = false;
    layoutLocal(vm, animate);
    if (slideIn) { slideIn = false; slideHand(vm); }
    renderSel(vm);
    renderPrep(vm);
    renderTrapFace(vm);
    renderCancel(vm);
  }

  /** "取消"屏幕按钮：本机有选中的牌（含瞄准、伏星二选一）或星魂之助正在选敌时出现；点了 = Esc（弹层栈空时的取消）。 */
  function renderCancel(vm) {
    const soulPick = !!(vm.aim && vm.aim.kind === 'soulMark' && vm.aim.pid === local);
    show(cancelEl, !!selSlot(vm) || soulPick);
  }
  function onCancelBtn(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!ctx) return;
    const esc = svc().escape;
    if (typeof esc === 'function') esc();                 // 控制器给了统一的 Esc（先关弹层栈顶，栈空才取消）就用它
    else ctx.emit(UI.HOTKEY, { key: 'cancel' });         // 否则发同一条"取消"：cards 取消选中、hud 取消星魂之助选敌
  }

  function emitHover(pid, uid) {
    const key = pid && uid ? pid + ':' + uid : '';
    if (key === hoverSent) return;
    hoverSent = key;
    if (ctx && ctx.emit) ctx.emit('card:hover', pid && uid ? { pid, uid } : { pid: null, uid: null });
  }
  function switchLocal(pid) {
    const first = local === null;
    local = pid;
    for (let i = 0; i < PIDS.length; i++) show(hands[PIDS[i]].el, PIDS[i] === pid);
    hoverUid = null;
    emitHover(null, null);
    hideTip();
    if (drag) endDrag();
    stopPtr();
    lastAim = { uid: null, target: null };
    memo.on = false;
    entering.clear();
    const Hd = hands[pid];
    if (Hd) { for (let i = 0; i < Hd.list.length; i++) Hd.list[i].has = false; Hd.dirty = false; }
    slideIn = !first;
  }

  /** 热座切换后新手牌从下方滑入（160ms，一次性 WAAPI，不写 fill；写法同 startMove）。 */
  function slideHand(vm) {
    const sp = speedOf(vm);
    if (!(sp > 0)) return;
    const list = hands[local].list;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.has || !s.tf) continue;
      if (s.anim) s.anim.cancel();
      const a = s.el.animate([{ transform: slotTf(s.x, s.by + 70, s.rot, s.sc, CW, CH), opacity: 0 }, { transform: s.tf, opacity: 1 }],
        { duration: dur.s / sp, delay: i * 12 / sp, easing: ease.out });
      s.anim = a;
      track(a).then(() => { if (s.anim === a) s.anim = null; });
    }
  }

  /** 本机手牌：能否打出（data-off = 原因）、等回包 / 排队（data-pending）、说明里现算的数字。
   *  说明只随出牌者的力量 / 虚弱变、费用只随"本场已用掉的免费伏星次数"变（牧风人风铃：前 N 张伏星 0 费，用完回到原价）：
   *  键没变就不重算 cardView（每次 update 都拼整段富文本是白分配）。 */
  function refreshLocal(vm) {
    const Hd = hands[local], st = vm.state;
    const P = st.players ? st.players[local] : null;
    const str = P ? P.str | 0 : 0, weak = P && P.weak > 0 ? 1 : 0, ft = P && P.bc ? P.bc.freeTraps | 0 : 0;
    const pickN = st.phase === 'player' && P && !P.down ? (P.pickDiscard | 0) : 0;
    w.attr(Hd.el, 'data-discard-pick', pickN > 0 ? '' : null);
    if (pickN > 0) {
      w.text(discardSpan, pickN === 1 ? '请选择一张牌丢弃' : '请选择 ' + pickN + ' 张牌丢弃');
      show(discardEl, true);
    } else show(discardEl, false);
    const bv = st.const && !st.const.used && st.phase === 'player' && R && R.constellationView ? R.constellationView(st) : null;
    for (let i = 0; i < Hd.list.length; i++) {
      const s = Hd.list[i];
      const cp = canPlaySafe(st, local, s.uid);
      w.attr(s.el, 'data-off', cp.ok ? null : (cp.reason || REJECT.BAD_CMD));
      w.attr(s.el, 'data-pending', isPending(vm, s.uid) ? '' : null);
      // 首领连星徽章（方案 A）：这张牌可点亮或直接连成的星位（合体技释放后关闭星座盘并清除手牌提示）
      let starKind = null, starTx = '';
      if (bv && !bv.used && cp.ok && R.starHint) {
        try {
          const h = R.starHint(st, local, s.uid);
          const si = h ? (h.slot >= 0 ? h.slot : h.detSlot >= 0 ? h.detSlot : -1) : -1;
          if (si >= 0) {
            const lbl = (bv.slots[si] && bv.slots[si].label) || '';
            const isForm = !!(h.forms && h.forms.length);
            starKind = isForm ? 'form' : 'lit';
            starTx = (isForm ? '✦ 连星「' : '✦ 点亮「') + lbl + '」';
          }
        } catch (e) { report('starHint', e); }
      }
      w.attr(s.el, 'data-star', starKind);
      w.text(s.spip, starTx);
      // 输送提示（P3：搭档每回合最多收 1 能量、2 张牌；超额改替代效果）：只读 selectors.transferHint，值不变不写
      let th = null;
      if (R && R.transferHint) { try { th = R.transferHint(st, local, s.uid); } catch (e) { report('transferHint', e); th = null; } }
      w.attr(s.el, 'data-xfer', th ? (th.over || th.drawOver ? 'over' : 'ok') : null);
      w.attr(s.el, 'data-xfer-t', th ? th.short : null);
      if (s.vStr !== str || s.vWeak !== weak || s.vFt !== ft) {
        s.vStr = str; s.vWeak = weak; s.vFt = ft;
        refreshCard(w, s.parts, viewOf(st, local, s.uid, s.id));
      }
    }
  }

  /** 本机选中的牌（唯一来源 vm.prep[local]）；不在手里 / 正在飞的不算。 */
  function selSlot(vm) {
    const pp = vm && vm.prep ? vm.prep[local] : null;
    if (!pp || !pp.uid) return null;
    const s = hands[local] ? hands[local].slots.get(pp.uid) : null;
    return s && s.attached && !s.flying ? s : null;
  }

  /** soft = 悬停 / 选中 / 进出战场这类小变化：变了位置的牌从当前样子补一段 t2 · enter 的一次性过渡（被拖的那张除外，它跟着指针走）。 */
  function layoutLocal(vm, animate, soft) {
    const Hd = hands[local], list = Hd.list, n = list.length;
    const sel = selSlot(vm);
    const selIdx = sel ? list.indexOf(sel) : -1;
    const dragging = !!(drag && drag.active);
    let selMode = null;
    if (selIdx >= 0) {
      if (dragging && drag.uid === sel.uid) selMode = 'raised';
      else selMode = isTargeted(targetsOf(vm, sel.uid).kind) && ptr.inField ? 'raised' : 'big';
    }
    let hoverIdx = -1;
    if (!dragging && hoverUid) {
      for (let i = 0; i < n; i++) if (list[i].uid === hoverUid) hoverIdx = i;
      if (hoverIdx === selIdx && selMode === 'raised') hoverIdx = -1;
    }
    const m = fanLayout(n, {
      ax: HUD.hand.x, aw: HUD.hand.w, cw: CW, ch: CH, bottom: REST_BOTTOM,
      bigScale: BIG_SCALE, bigBottom: BIG_BOTTOM, hoverIdx: hoverIdx, selIdx: selIdx, selMode: selMode,
    }, L);
    // 拖拽：无目标牌、或还在手牌区里的有目标牌，跟着指针走；有目标牌进了战场就缩回原位（只留箭头）
    let dragIdx = -1, armed = false;
    if (dragging) {
      for (let i = 0; i < n; i++) if (list[i].uid === drag.uid) dragIdx = i;
      if (dragIdx >= 0 && (drag.overSheath || !(isTargeted(drag.kind) && drag.inField))) {
        const it = L[dragIdx];
        const sc = drag.overSheath ? m.s * 0.62 : m.s;
        it.x = drag.x; it.by = drag.y + CH * sc / 2; it.rot = 0; it.sc = sc; it.z = 200; it.big = false; it.raised = false;
        armed = !drag.overSheath && drag.canPlay !== false && !isTargeted(drag.kind) && drag.inField;
      }
    }
    const sp = speedOf(vm);
    for (let i = 0; i < n; i++) {
      const s = list[i], it = L[i];
      const tf = slotTf(it.x, it.by, it.rot, it.sc, CW, CH);
      const prevTf = s.tf, had = s.has;
      s.x = it.x; s.by = it.by; s.rot = it.rot; s.sc = it.sc; s.tf = tf; s.has = true;
      const changed = w.style(s.el, 'transform', tf);
      w.style(s.el, 'zIndex', String(it.z));
      w.attr(s.el, 'data-sel', s === sel ? (it.big ? 'big' : 'aim') : null);
      w.attr(s.el, 'data-hover', i === hoverIdx ? '' : null);
      w.attr(s.el, 'data-armed', i === dragIdx && armed ? '' : null);
      if (entering.has(s.uid)) {
        const order = entering.get(s.uid);
        entering.delete(s.uid);
        if (sp > 0 && !had) { startEnter(s, order, tf, sp); continue; }
      }
      if (changed && had) {
        const from = soft && !animate && prevTf && sp > 0 && i !== dragIdx ? liveTf(s, prevTf) : null;   // 先读当前样子（还在补间里就接着补，不跳）
        if (s.anim) { s.anim.cancel(); s.anim = null; }
        if (animate && prevTf) startMove(s, prevTf, tf, sp);
        else if (from) startHover(s, from, tf, sp);
      }
    }
  }

  /** 抽牌：从抽牌堆缩小态飞入扇形位（延迟期间停在起点：fill backwards 只管延迟段，结束后回到 update 写的位置）。 */
  function startEnter(s, order, tf, sp) {
    if (s.anim) s.anim.cancel();
    const p = HUD.draw;
    const from = slotTf(p.x + p.w / 2, p.y + p.h / 2 + CH * 0.2 / 2, -14, 0.2, CW, CH);
    const a = s.el.animate([
      { transform: from, opacity: 0 },
      { transform: from, opacity: 1, offset: 0.12 },
      { transform: tf, opacity: 1 },
    ], { duration: dur.m / sp, delay: order * STAGGER / sp, easing: ease.out, fill: 'backwards' });
    s.anim = a;
    track(a).then(() => { if (s.anim === a) s.anim = null; });
  }

  /** 手牌增减后其余牌滑到新位置（FLIP：直接写终点，动画从旧位置补过去，不写 fill）。 */
  function startMove(s, from, to, sp) {
    const a = s.el.animate([{ transform: from }, { transform: to }], { duration: dur.s / sp, easing: ease.out });
    s.anim = a;
    track(a).then(() => { if (s.anim === a) s.anim = null; });
  }

  /** 悬停放大 / 让位 / 选中缩回：t2 · enter 一次性 WAAPI，不写 fill（静止样式就是终点），播完自动脱离（UI 动效统一 §1.1"悬停抬起"）。 */
  function startHover(s, from, to, sp) {
    const a = s.el.animate([{ transform: from }, { transform: to }], { duration: dur.s / sp, easing: ease.enter });
    s.anim = a;
    track(a).then(() => { if (s.anim === a) s.anim = null; });
  }
  /** 这张牌现在的样子：还在补间里就读计算样式（只在悬停 / 选中这一下读一次，不在指针热路径上），否则就是上次写的位置。 */
  function liveTf(s, prevTf) {
    if (!s.anim || !win || typeof win.getComputedStyle !== 'function') return prevTf;
    try { const t = win.getComputedStyle(s.el).transform; return t && t !== 'none' ? t : prevTf; } catch (e) { return prevTf; }
  }

  /** 布局之外的 UI 变化（悬停、拖拽、指针进出战场）只重排本机手牌与选中提示（位置变化补一段 t2 过渡）。 */
  function relayout() {
    const vm = curVm();
    if (!vm || !vm.state || !local || !hands[local]) return;
    layoutLocal(vm, false, true);
    renderSel(vm);
  }

  /* ================= 选中：提示、伏星二选一、箭头、效果预估 ================= */
  function renderSel(vm) {
    const sel = selSlot(vm);
    const dragging = !!(drag && drag.active);
    if (!sel || (dragging && drag.uid !== sel.uid)) {
      memo.on = false;
      show(hintEl, false); show(chooserEl, false); show(arrowG, false); show(tagEl, false); hideAoe(0);
      if (!sel && !dragging) stopPtr();
      return;
    }
    if (!dragging) startPtr();
    const st = vm.state;
    const tg = targetsOf(vm, sel.uid);
    const targeted = isTargeted(tg.kind);
    const shrunk = dragging || (targeted && ptr.inField);
    // 指针热路径：吸附的目标、牌位、预览、状态都没变（且吸附着目标，箭头不跟指针）→ 上次画的就是对的，直接返回
    let aimT0 = null;
    if (dragging) aimT0 = drag.ref;
    else if (vm.aim && vm.aim.pid === local && vm.aim.uid === sel.uid) aimT0 = vm.aim.target || null;
    else if (lastAim.uid === sel.uid) aimT0 = lastAim.target || null;
    if (!ptr.inField && !dragging) aimT0 = null;
    const px = dragging ? drag.x : ptr.x, py = dragging ? drag.y : ptr.y;
    const pv0 = vm.aim ? vm.aim.preview : null;
    if (memo.on && memo.uid === sel.uid && memo.tf === sel.tf && memo.aimT === aimT0 && memo.shrunk === shrunk && memo.drag === dragging
      && memo.inField === (dragging ? drag.inField : ptr.inField) && memo.pv === pv0 && memo.rev === vm.rev && memo.local === local
      && (aimT0 != null || (memo.x === px && memo.y === py))) return;
    memo.on = true; memo.uid = sel.uid; memo.tf = sel.tf; memo.aimT = aimT0; memo.shrunk = shrunk; memo.drag = dragging;
    memo.inField = dragging ? drag.inField : ptr.inField; memo.pv = pv0; memo.rev = vm.rev; memo.local = local; memo.x = px; memo.y = py;
    const r = slotRect(sel, CW, CH);
    // 提示 / 伏星二选一（贴在放大牌上方；进战场后收起）
    if (!shrunk) {
      const ax = r1(r.x + r.w / 2), ay = r1(r.y - 8);
      if (tg.kind === 'trapOwner') {
        renderChooser(st, tg);
        w.style(chooserEl, 'transform', 'translate(' + ax + 'px,' + ay + 'px)');
        show(chooserEl, true);
        show(hintEl, false);
      } else {
        w.text(hintSpan, hintText(tg.kind, st, local, tg.refs));
        w.style(hintEl, 'transform', 'translate(' + ax + 'px,' + ay + 'px)');
        show(hintEl, true);
        show(chooserEl, false);
      }
    } else { show(hintEl, false); show(chooserEl, false); }
    // 瞄准目标：拖拽时以 hitTest 为准；点选时以 vm.aim 为准（控制器回写前先用自己刚发的）
    let aimT = null;
    if (dragging) aimT = drag.ref;
    else if (vm.aim && vm.aim.pid === local && vm.aim.uid === sel.uid) aimT = vm.aim.target || null;
    else if (lastAim.uid === sel.uid) aimT = lastAim.target || null;
    if (!ptr.inField && !dragging) aimT = null;
    // 箭头：从缩回的牌顶到目标（吸附）或指针
    let end = null;
    if (targeted && shrunk) {
      if (aimT) end = anchorOf(aimT, 'chest', A1);
      if (!end && (dragging ? drag.inField : ptr.inField)) { A1.x = dragging ? drag.x : ptr.x; A1.y = dragging ? drag.y : ptr.y; end = A1; }
    }
    if (end) {
      const g = arrowGeom(r.x + r.w / 2, r.y + 6, end.x, end.y, 70);
      w.attr(arrowPath, 'd', g.d);
      w.attr(arrowHead, 'points', g.head);
      w.attr(arrowG, 'class', 'ts-card-arrow ts-' + local + (aimT ? ' ts-card-arrow-on' : ''));
      show(arrowG, true);
    } else show(arrowG, false);
    // 效果预估：贴在目标胸口（预计扣血 / 格挡 + 星痕层数）
    let shown = false;
    if (aimT && shrunk) {
      const t = previewTag({
        kind: tg.kind, target: aimT, state: st,
        pv: vm.aim && vm.aim.uid === sel.uid && vm.aim.target === aimT ? vm.aim.preview : null,
      });
      const a = anchorOf(aimT, 'chest', A2);
      if (a && (t.main || t.sub)) {
        w.text(tagMain, t.main);
        w.text(tagSub, t.sub);
        w.text(tagCalc, t.calc);
        lastCalc = t.calc;
        w.attr(tagEl, 'data-main', t.main ? '' : null);
        w.style(tagEl, 'transform', 'translate(' + r1(a.x) + 'px,' + r1(a.y - 6) + 'px)');
        shown = true;
      }
    }
    show(tagEl, shown);
    renderAoe(vm, sel, tg);
  }

  /** 群攻牌（cardTargets.kind = allEnemies）：选中 / 拖着时给每个敌人贴一枚预估（数值全部来自 vm.aim.preview = core 的 clone + apply，格式同单体）。 */
  function renderAoe(vm, sel, tg) {
    const pv = tg.kind === 'allEnemies' && vm.aim && vm.aim.pid === local && vm.aim.uid === sel.uid ? vm.aim.preview : null;
    const list = pv ? aoeTags({ pv, state: vm.state }) : [];
    let n = 0;
    for (const t of list) {
      const a = anchorOf(t.ref, 'chest', A2);
      if (!a) continue;
      const g = aoeEls[n] || (aoeEls[n] = mkTag(true));
      w.text(g.main, t.main); w.text(g.sub, t.sub); w.text(g.calc, t.calc);
      w.attr(g.el, 'data-main', t.main ? '' : null);
      w.attr(g.el, 'data-ref', t.ref);
      w.style(g.el, 'transform', 'translate(' + r1(a.x) + 'px,' + r1(a.y - 6) + 'px)');
      show(g.el, true);
      n++;
    }
    hideAoe(n);
  }
  function hideAoe(from) { for (let i = from; i < aoeEls.length; i++) show(aoeEls[i].el, false); }

  function renderChooser(st, tg) {
    const ids = [local, partnerOf(local)];
    for (let i = 0; i < 2; i++) {
      const b = chooseBtns[i], pid = ids[i];
      b.__pid = pid;
      const P = st.players ? st.players[pid] : null;
      w.text(b.__label, i === 0 ? TEXT.trapSelf : fmt(TEXT.trapMate, { name: P ? P.name || '' : '' }));
      w.attr(b, 'class', 'ts-card-cb ts-' + pid);
      w.attr(b, 'data-owner', pid);
      w.attr(b, 'data-off', tg.refs.indexOf(pid) >= 0 ? null : denyFor(selUid(), 'trapOwner')(pid));
    }
  }
  function selUid() { const vm = curVm(); const s = vm ? selSlot(vm) : null; return s ? s.uid : null; }

  /* ================= 搭档"预备中"：头顶迷你牌 + 虚线指向目标 ================= */
  function renderPrep(vm) {
    const st = vm.state;
    const partner = vm.partner || partnerOf(local);
    const P = st.players ? st.players[partner] : null;
    const pp = vm.prep ? vm.prep[partner] : null;
    const figOf = svc().figOf;
    let fig = null;
    if (pp && pp.uid && P && !P.ready && !P.down && handHas(P.hand, pp.uid) && figOf) {
      try { fig = figOf(partner); } catch (e) { report('figOf', e); fig = null; }
    }
    if (!fig || !fig.head) {
      w.attr(prepWrap, 'data-ts', null);
      show(prepWrap, false);
      show(prepPath, false);
      show(prepAim, false);
      return;
    }
    const key = pp.id + '|' + partner;
    if (prepKey !== key) {
      if (prepCardEl) prepWrap.removeChild(prepCardEl);
      prepCardEl = buildCard(doc, viewOf(st, partner, pp.uid, pp.id), { size: 'prep', pid: partner, char: charOfState(st, partner) }, D).root;
      prepWrap.appendChild(prepCardEl);
      prepKey = key;
      stats.writes++;
    }
    w.attr(prepWrap, 'class', 'ts-card-prep ts-' + partner);
    w.attr(prepWrap, 'data-pid', partner);
    w.attr(prepWrap, 'data-ts', 'prep');
    w.attr(prepWrap, 'data-uid', pp.uid);
    const x = fig.head.x - PREP.w / 2, y = fig.head.y - PREP.gap - PREP.h;
    w.style(prepWrap, 'transform', 'translate(' + r1(x) + 'px,' + r1(y) + 'px)');
    show(prepWrap, true);
    const a = pp.target ? anchorOf(pp.target, 'chest', A1) : null;
    if (a) {
      w.attr(prepPath, 'd', prepLineD(x + PREP.w, y + PREP.h / 2, a.x, a.y));
      w.attr(prepPath, 'class', 'ts-card-prepline ts-' + partner);
      w.attr(prepAim, 'transform', 'translate(' + r1(a.x) + ' ' + r1(a.y) + ')');
      w.attr(prepAim, 'class', 'ts-card-prepaim ts-' + partner);
      show(prepPath, true);
      show(prepAim, true);
    } else { show(prepPath, false); show(prepAim, false); }
  }

  /* ================= 伏星位悬停：在立牌上方显示完整卡面（对两人都是明牌） ================= */
  function renderTrapFace(vm) {
    let trap = null, ref = hoverRef;
    if (ref && isTrapRef(ref)) {
      const owner = refOwner(ref);
      const slot = parseInt(ref.slice(ref.indexOf('#t') + 2), 10);
      const P = owner && vm.state.players ? vm.state.players[owner] : null;
      trap = P && P.traps ? P.traps[slot] || null : null;
    }
    const a = trap ? anchorOf(ref, 'foot', A2) : null;
    if (!trap || !a) { show(trapWrap, false); return; }
    const key = trap.id + '|' + trap.by;
    if (trapKey !== key) {
      let face = trapFaces.get(key);
      if (!face) {
        face = buildCard(doc, viewOf(vm.state, trap.by, trap.id, trap.id), { size: 'hand', pid: trap.by, char: charOfState(vm.state, trap.by) }, D).root;
        trapFaces.set(key, face);
      }
      while (trapBox.firstChild) trapBox.removeChild(trapBox.firstChild);
      trapBox.appendChild(face);
      trapKey = key;
      stats.writes++;
    }
    // 剩余回合（selectors.trapView：由 age 与 trapKeep 算，界面不另算）
    let tv = null;
    try { tv = R.trapView ? R.trapView(vm.state, ref) : null; } catch (e) { report('trapView', e); }
    w.text(trapNote.__span, tv ? trapNoteText(tv) : '');   // 预判射击（v2）：敌方回合开始时必定翻开；v1.9 开局兑现 / 兼得 / 已触发（CORE_REV 25）
    show(trapNote, !!tv);
    let y = a.y - TRAP.h / 2 - 10 - CH;
    if (y < HUD.topbar.h + 8) y = HUD.topbar.h + 8;
    w.style(trapWrap, 'transform', 'translate(' + r1(a.x - CW / 2) + 'px,' + r1(y) + 'px)');
    show(trapWrap, true);
  }

  /* ================= 指针：悬停、点选、拖拽 ================= */
  function onSlotEnter(s) {
    if (!ctx || (drag && drag.active) || s.flying) return;
    hoverUid = s.uid;
    emitHover(s.pid, s.uid);
    relayout();
    showTip(s);
  }
  function onSlotLeave(s) {
    if (hoverUid !== s.uid) return;
    hoverUid = null;
    emitHover(null, null);
    relayout();
    hideTip();
  }
  function showTip(s) {
    const t = svc().tip;
    const vm = curVm();
    if (!t || !vm || !vm.state) return;
    const v = viewOf(vm.state, local, s.uid, s.id);
    if (!v.kw || !v.kw.length) return;
    t.show(slotRect(s, CW, CH), v.kw, { src: 'card' });
    tipOn = true;
  }
  function hideTip() {
    if (!tipOn) return;
    tipOn = false;
    const t = svc().tip;
    if (t) t.hide();
  }
  /** 右键 / 触屏长按手牌 = 卡牌详情（bindLongPress 已 preventDefault + stopPropagation：不当作"右键空白取消"）。走统一查看入口 inspect。 */
  function onSlotInspect(s) {
    if (!ctx || s.flying) return;
    if (drag) { endDrag(); relayout(); }   // 触屏：按下时已经开始记拖拽；长按看详情就不再算点 / 拖
    hideTip();
    inspect({ kind: 'card', ref: s.uid, pid: s.pid, id: s.id });
  }

  function emitSheathDrag(active, can, over, uid) {
    if (ctx && ctx.emit) ctx.emit('sheath:drag', { active: !!active, can: !!can, over: !!over, uid: uid || null });
  }
  function onSlotDown(e, s) {
    if (!ctx || e.button !== 0 || drag || s.flying) return;
    if (e.preventDefault) e.preventDefault();
    const p = toD(e);
    drag = { uid: s.uid, x0: p.x, y0: p.y, x: p.x, y: p.y, active: false, inField: false, kind: null, refs: null, ref: null, canPlay: true, denyReason: null, canSheath: false, overSheath: false };
    win.addEventListener('pointermove', onDragMove, true);
    win.addEventListener('pointerup', onDragUp, true);          // 拖拽结束在 window 捕获阶段监听（UI设计/坑.md #34）
    win.addEventListener('pointercancel', onDragCancel, true);
    win.addEventListener('blur', onDragCancel);
  }
  function endDrag() {
    if (drag && drag.active) emitSheathDrag(false, false, false, null);
    if (win) {
      win.removeEventListener('pointermove', onDragMove, true);
      win.removeEventListener('pointerup', onDragUp, true);
      win.removeEventListener('pointercancel', onDragCancel, true);
      win.removeEventListener('blur', onDragCancel);
    }
    drag = null;
  }
  function onDragMove(e) {
    if (!drag || !ctx) return;
    if (e.buttons === 0) { onDragUp(e); return; }   // 松开事件被吞时兜底
    const p = toD(e);
    drag.x = p.x; drag.y = p.y;
    const vm = curVm();
    if (!vm || !vm.state) return;
    if (!drag.active) {
      const dx = p.x - drag.x0, dy = p.y - drag.y0;
      if (dx * dx + dy * dy < DRAG_START * DRAG_START) return;
      const s = hands[local].slots.get(drag.uid);
      if (!s || s.flying || isPending(vm, drag.uid)) { endDrag(); return; }
      const cp = canPlaySafe(vm.state, local, drag.uid);
      const canSh = !!(R && typeof R.canSheath === 'function' && R.canSheath(vm.state, local, drag.uid).ok);
      if (!cp.ok && !canSh) { const uid = drag.uid; endDrag(); denyLocal(uid, cp.reason); return; }
      const tg = cp.ok ? targetsOf(vm, drag.uid) : { kind: 'none', refs: [] };
      drag.active = true; drag.kind = tg.kind; drag.refs = tg.refs;
      drag.canPlay = cp.ok; drag.denyReason = cp.reason || null; drag.canSheath = canSh; drag.overSheath = false;
      hoverUid = null;
      emitHover(null, null);
      hideTip();
      emitSheathDrag(true, canSh, false, drag.uid);
      if (cp.ok) {
        const sel = selSlot(vm);
        if (!sel || sel.uid !== drag.uid) select(drag.uid);
      }
    }
    const wasIn = drag.inField, wasRef = drag.ref, wasOverSh = drag.overSheath, first = !drag.moved;
    drag.moved = true;
    const overSh = !!(drag.canSheath && inRect(p.x, p.y, HUD.sheath, 14));
    if (overSh !== drag.overSheath) {
      drag.overSheath = overSh;
      emitSheathDrag(true, drag.canSheath, overSh, drag.uid);
    }
    drag.inField = !overSh && drag.canPlay && p.y < FIELD_Y;
    let ref = null;
    if (drag.canPlay && isTargeted(drag.kind) && drag.inField) {
      const ht = svc().hitTest;
      let hit = null;
      if (ht) { try { hit = ht(p.x, p.y); } catch (err) { report('hitTest', err); hit = null; } }
      ref = legalRef(drag.kind, hit, drag.refs);
    }
    if (ref !== drag.ref) { drag.ref = ref; emitAim(drag.uid, ref); }
    // 整手扇形只在"进出战场 / 吸附目标变了 / 进出剑鞘 / 刚开始拖"时重排；平时只挪被拖的那一张（指针热路径）
    if (first || wasIn !== drag.inField || wasRef !== drag.ref || wasOverSh !== drag.overSheath) relayout();
    else moveDragged(vm);
  }
  /** 只更新被拖那张牌的位置（有目标牌进了战场且未拖入剑鞘时牌缩回原位不动，只让箭头跟着走）。 */
  function moveDragged(vm) {
    const s = hands[local] ? hands[local].slots.get(drag.uid) : null;
    if (!s || !s.has) { relayout(); return; }
    if (drag.overSheath || !(isTargeted(drag.kind) && drag.inField)) {
      s.x = drag.x; s.by = drag.y + CH * s.sc / 2; s.rot = 0;
      s.tf = slotTf(s.x, s.by, 0, s.sc, CW, CH);
      if (s.anim) { s.anim.cancel(); s.anim = null; }
      w.style(s.el, 'transform', s.tf);
    }
    renderSel(vm);
  }
  function onDragUp(e) {
    if (!drag) return;
    const d = drag;
    endDrag();
    if (!ctx) return;
    if (!d.active || pickPending(curVm())) { clickCard(d.uid); relayout(); return; }
    if (d.overSheath && d.canSheath) {
      if (selSlot(curVm())) deselect();
      ctx.dispatch({ type: CMD.SHEATH, pid: local, uid: d.uid });
      relayout();
      return;
    }
    if (!d.canSheath && e && R && typeof R.canSheath === 'function') {
      const dropP = toD(e);
      if (inRect(dropP.x, dropP.y, HUD.sheath, 14)) {
        const vmNow = curVm();
        const sr = vmNow && vmNow.state ? R.canSheath(vmNow.state, local, d.uid) : null;
        if (sr && !sr.ok && sr.reason && sr.reason !== REJECT.NO_SHEATH) {
          if (selSlot(vmNow)) deselect();
          ctx.emit(UI.DENY, { cmd: { type: CMD.SHEATH, pid: local, uid: d.uid }, pid: local, uid: d.uid, reason: sr.reason });
          relayout();
          return;
        }
      }
    }
    if (!d.canPlay) {
      if (e && toD(e).y < FIELD_Y) denyLocal(d.uid, d.denyReason);
      relayout();
      return;
    }
    if (isTargeted(d.kind)) { if (d.inField && d.ref != null) fire(d.uid, d.kind, d.ref); }
    else if (d.inField) fire(d.uid, d.kind, null);
    relayout();
  }
  function onDragCancel() {
    if (!drag) return;
    endDrag();
    relayout();
  }

  /* 有选中牌时跟踪指针是否进入战场（决定"放大"还是"缩回 + 箭头"）；没有选中牌时不挂监听。 */
  function startPtr() {
    if (ptr.on || !win) return;
    ptr.on = true;
    win.addEventListener('pointermove', onPtrMove, true);
  }
  function stopPtr() {
    if (!ptr.on) return;
    ptr.on = false;
    ptr.inField = false;
    ptr.seen = false;
    if (win) win.removeEventListener('pointermove', onPtrMove, true);
  }
  function onPtrMove(e) {
    if (!ctx || (drag && drag.active)) return;
    const vm = curVm();
    const sel = vm ? selSlot(vm) : null;
    if (!sel) { stopPtr(); return; }
    const p = toD(e);
    ptr.x = p.x; ptr.y = p.y; ptr.seen = true;
    refreshField(vm, sel);
  }
  /** 指针是否"进了战场"：指着合法目标一定算；否则要高于 FIELD_Y，且不在放大牌（含上方提示 / 二选一按钮）范围里，
   *  免得指针去点按钮时牌先缩回去。变化时重排，没变但在战场里时只让箭头跟着走。 */
  function refreshField(vm, sel) {
    let inField = false;
    const tg = targetsOf(vm, sel.uid);
    if (isTargeted(tg.kind) && hoverRef != null && legalRef(tg.kind, hoverRef, tg.refs) != null) inField = true;
    else if (ptr.seen && ptr.y < FIELD_Y) {
      const r = slotRect(sel, CW, CH);
      inField = !inRect(ptr.x, ptr.y, { x: r.x - 8, y: r.y - 44, w: r.w + 16, h: r.h + 52 }, 0);
    }
    if (inField !== ptr.inField) { ptr.inField = inField; relayout(); }
    else if (inField) renderSel(vm);
  }

  /* ================= 出牌意图 ================= */
  /** 选弃牌（v1.3，星径跃迁）：本机角色还有待弃的牌时，点手牌 = 弃掉它（走统一指令通道）。 */
  function pickPending(vm) {
    const me = vm && vm.state && vm.state.players ? vm.state.players[local] : null;
    return !!(me && me.pickDiscard > 0);
  }
  function clickCard(uid) {
    const vm = curVm();
    if (!vm || !vm.state) return;
    const s = hands[local].slots.get(uid);
    if (!s || s.flying) return;
    if (pickPending(vm)) { if (!isPending(vm, uid)) ctx.dispatch({ type: CMD.DISCARD, pid: local, uid: uid }); return; }
    const sel = selSlot(vm);
    const tg = targetsOf(vm, uid);
    const d = decideClick({
      selected: !!sel && sel.uid === uid, pending: isPending(vm, uid), can: canPlaySafe(vm.state, local, uid),
      kind: tg.kind, refs: tg.refs, state: vm.state, pid: local, deny: denyFor(uid, tg.kind),
    });
    if (d.act === 'deny') denyLocal(uid, d.reason);
    else if (d.act === 'select') select(uid);
    else if (d.act === 'play') fire(uid, tg.kind, d.target);
  }

  function select(uid) {
    lastAim = { uid: uid, target: null };
    ctx.emit(UI.SELECT, { pid: local, uid: uid });
    ctx.emit(UI.AIM, { pid: local, uid: uid, target: null });   // 让控制器写 vm.aim（含合法目标），stage 据此高亮
  }
  function deselect() {
    lastAim = { uid: null, target: null };
    stopPtr();
    ctx.emit(UI.SELECT, { pid: local, uid: null });
  }
  function emitAim(uid, target) {
    if (lastAim.uid === uid && lastAim.target === target) return;
    lastAim = { uid: uid, target: target };
    ctx.emit(UI.AIM, { pid: local, uid: uid, target: target });
  }
  function fire(uid, kind, target) {
    const vm = curVm();
    if (isPending(vm, uid)) return;
    const can = canPlaySafe(vm.state, local, uid);
    if (!can.ok) { denyLocal(uid, can.reason); return; }
    lastAim = { uid: null, target: null };
    ctx.dispatch(buildCmd(local, uid, kind, target));
  }
  function denyLocal(uid, reason) {
    ctx.emit(UI.DENY, { cmd: null, pid: local, uid: uid, reason: reason });   // cmd = null：cards 自己发的（hud 据 reason 闪能量球）
    showDeny(uid, reason);
  }

  function onChoose(e, b) {
    const vm = curVm();
    const sel = vm ? selSlot(vm) : null;
    if (!sel || !b.__pid) return;
    const tg = targetsOf(vm, sel.uid);
    if (tg.refs.indexOf(b.__pid) >= 0) fire(sel.uid, 'trapOwner', b.__pid);
    else denyLocal(sel.uid, denyFor(sel.uid, 'trapOwner')(b.__pid));
  }

  /* ================= UI 消息 ================= */
  function onHover(p) {
    hoverRef = p && p.ref != null ? p.ref : null;
    const vm = curVm();
    if (!vm || !vm.state || !local) return;
    if (!(drag && drag.active)) {
      const sel = selSlot(vm);
      if (sel) {
        const tg = targetsOf(vm, sel.uid);
        if (isTargeted(tg.kind)) emitAim(sel.uid, legalRef(tg.kind, hoverRef, tg.refs));
        if (ptr.on) refreshField(curVm() || vm, sel);
      }
    }
    renderTrapFace(curVm() || vm);
  }

  function onPick(p) {
    const vm = curVm();
    if (!p || !vm || !vm.state || (drag && drag.active)) return;
    const sel = selSlot(vm);
    if (!sel) return;                                // 没选牌：交给 hud（星魂之助·刻印）
    const tg = targetsOf(vm, sel.uid);
    const d = decidePick({ kind: tg.kind, refs: tg.refs, ref: p.ref, button: p.button, state: vm.state, deny: denyFor(sel.uid, tg.kind) });
    if (d.act === 'cancel') deselect();
    else if (d.act === 'play') fire(sel.uid, tg.kind, d.target);
    else if (d.act === 'deny') denyLocal(sel.uid, d.reason);
  }

  function onDeny(p) {
    if (!p || p.cmd == null) return;                 // cmd 为 null 的是自己发的，已经显示过
    if (p.pid !== local) return;
    showDeny(p.uid || p.cmd.uid || null, p.reason);
  }

  function onHotkey(p) {
    if (!p || p.key !== 'cancel') return;
    if (drag) { endDrag(); relayout(); }
    const vm = curVm();
    if (vm && selSlot(vm)) deselect();
  }

  /* ================= 拒绝反馈：牌抖一下 + 牌上方原因字 ================= */
  function showDeny(uid, reason) {
    if (!ctx) return;
    const vm = curVm();
    const sp = speedOf(vm) || 1;
    const text = REJECT_TEXT[reason] || REJECT_TEXT.badCmd;
    const s = uid && hands[local] ? hands[local].slots.get(uid) : null;
    let x = HUD.hand.x + HUD.hand.w / 2, y = HUD.hand.y - 24;
    if (s && s.attached && !s.flying) {
      x = s.x; y = s.by - CH * s.sc - 10;
      const a = s.card.animate([
        { transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' },
        { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' },
      ], { duration: 240 / sp, composite: 'add' });
      track(a);
    }
    w.attr(denyEl, 'data-reason', reason || null);
    w.text(denySpan, text);
    w.style(denyEl, 'transform', 'translate(' + r1(x) + 'px,' + r1(y) + 'px)');
    show(denyEl, true);
    if (denyAnim) denyAnim.cancel();
    denyAnim = denySpan.animate([
      { opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)', offset: 0.15 },
      { opacity: 1, offset: 0.75 }, { opacity: 0 },
    ], { duration: 1000, fill: 'forwards' });         // 单个元素、每次先 cancel 上一次，不会累积（UI设计/坑.md #28）
    track(denyAnim);
    if (denyTimer) clearTimeout(denyTimer);
    denyTimer = setTimeout(() => {
      denyTimer = 0;
      if (denyAnim) { denyAnim.cancel(); denyAnim = null; }
      if (ctx) show(denyEl, false);
    }, 1000);
  }

  /* ================= 卡牌详情（右键）：1.8× 卡面 + 关键词说明 ================= */
  function openDetail(pid, key, id) {
    closeDetail();
    const vm = curVm();
    const st = vm ? vm.state : null;
    const v = viewOf(st, pid, key, id);
    const root = mk('div', 'ts-card-dt', null);
    root.setAttribute('data-ts', 'cardDetail');
    root.setAttribute('data-id', String(v.id));
    const box = mk('div', 'ts-card-dt-card', root);
    box.style.transform = 'translate(' + HUD.detail.x + 'px,' + HUD.detail.y + 'px)';
    box.appendChild(buildCard(doc, v, { size: 'detail', char: charOfState(st, pid) }, D).root);
    const meta = [labelOf(D.RARITY, v.rarity), labelOf(D.CARD_TYPES, v.type)];
    if (v.starter) meta.push(TEXT.starter);
    if (v.duo) meta.push(TEXT.duo);
    const mt = mk('div', 'ts-card-dt-meta', box);
    mt.style.width = HUD.detail.w + 'px';
    mt.textContent = meta.filter(Boolean).join(' · ');
    const col = mk('div', 'ts-card-dt-kw', root);
    col.style.transform = 'translate(' + HUD.detail.tipX + 'px,' + HUD.detail.y + 'px)';
    col.style.width = HUD.detail.tipW + 'px';
    const kws = v.kw || [];
    for (let i = 0; i < kws.length; i++) {
      let k = null;
      try { k = R.keyword ? R.keyword(kws[i]) : null; } catch (e) { report('keyword', e); k = null; }
      if (!k) continue;
      const it = mk('div', 'ts-card-dt-k', col);
      const nm = mk('b', null, it);
      nm.textContent = k.name || '';
      const tx = mk('span', null, it);
      tx.innerHTML = k.text || '';
    }
    root.addEventListener('pointerdown', (e) => { if (e.button === 0) closeDetail(); });
    root.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); closeDetail(); });
    detailLayer.appendChild(root);
    dtRoot = root;
    stats.writes++;
    const ly = svc().layers;
    if (ly) ly.push(root, onDetailClosedByStack);
  }
  function closeDetail() {
    if (!dtRoot) return;
    const r = dtRoot;
    dtRoot = null;
    if (r.parentNode) r.parentNode.removeChild(r);
    stats.writes++;
    const ly = svc().layers;
    if (ly) ly.pop(r);
  }
  function onDetailClosedByStack() {            // 控制器的弹层栈按 Esc 关掉（它已出栈）
    if (!dtRoot) return;
    const r = dtRoot;
    dtRoot = null;
    if (r.parentNode) r.parentNode.removeChild(r);
    stats.writes++;
  }

  /* ================= play：只放演出 ================= */
  function play(ev, vm) {
    if (!ctx || !ev) return;
    if (ev.type === EV.BATTLE_START) { clear(); return; }   // 新的一场：先清掉上一场的手牌元素（放在 speed 判断之前）
    if (!vm || !(vm.speed > 0)) return;
    switch (ev.type) {
      case EV.DRAW: return playDraw(ev, vm);
      case EV.CARD_PLAY: return playFly(ev, vm);
      case EV.DISCARD_HAND: return playDiscard(ev, vm);
      case EV.CARD_MOVE: return playMove(ev, vm);
      case EV.VICTORY: case EV.DEFEAT: case EV.PHASE:
        if (drag) endDrag();
        return;
      default: return;
    }
  }

  function playDraw(ev, vm) {
    if (ev.pid !== vm.local || !ev.cards || !ev.cards.length) return;
    for (let i = 0; i < ev.cards.length; i++) entering.set(ev.cards[i].uid, i);
    return wait(((ev.cards.length - 1) * STAGGER + dur.m) / vm.speed);
  }

  /** 出牌飞行终点：伏星飞向将占的伏星位；有目标飞向目标胸口；全体敌人飞向敌群中心；其余飞向出牌者自己。 */
  function flyDest(ev, vm) {
    if (ev.slot != null && ev.target) {
      const a = anchorOf(ev.target + '#t' + ev.slot, 'foot');
      if (a) return { x: a.x, y: a.y, sc: TRAP.w / CW };
    }
    let ref = ev.target;
    if (!ref) {
      const def = D.CARDS ? D.CARDS[ev.id] : null;
      if (def && def.target === 'allEnemies' && vm.state.enemies) {
        let sx = 0, sy = 0, k = 0;
        const es = vm.state.enemies;
        for (let i = 0; i < es.length; i++) {
          if (!es[i].alive) continue;
          const a = anchorOf(es[i].id, 'chest');
          if (a) { sx += a.x; sy += a.y; k++; }
        }
        if (k) return { x: sx / k, y: sy / k, sc: 0.22 };
      }
      ref = ev.pid;
    }
    const a = anchorOf(ref, 'chest');
    if (a) return { x: a.x, y: a.y, sc: 0.22 };
    return { x: W / 2, y: H / 2 - 30, sc: 0.22 };
  }

  function playFly(ev, vm) {
    const sp = vm.speed;
    const d = flyDest(ev, vm);
    const Hd = hands[ev.pid];
    const s = Hd ? Hd.slots.get(ev.uid) : null;
    if (s && s.attached && !s.flying && ev.pid === vm.local) {
      const g = gen;
      takeover(s);
      const cy = s.by - CH * s.sc / 2;
      const mx = s.x + (d.x - s.x) * 0.45, my = cy + (d.y - cy) * 0.45 - 50, ms = s.sc * 0.7;
      const a = s.el.animate([
        { transform: s.tf, opacity: 1 },
        { transform: slotTf(mx, my + CH * ms / 2, 6, ms, CW, CH), opacity: 1, offset: 0.5 },
        { transform: slotTf(d.x, d.y + CH * d.sc / 2, 14, d.sc, CW, CH), opacity: 0 },
      ], { duration: flyMs() / sp, easing: ease.charge || ease.in, fill: 'forwards' });   // 元素飞完即交还（cancel），不会累积；蓄力-爆发（UI 动效统一 §1.2）
      return track(a).then(() => recycleSlot(s, a, g));
    }
    // 搭档出的牌（局域网）或手里找不到：从出牌者头顶的预备位飞出
    let fig = null;
    const figOf = svc().figOf;
    if (figOf) { try { fig = figOf(ev.pid); } catch (e) { report('figOf', e); fig = null; } }
    const ox = fig && fig.head ? fig.head.x : W / 4, oy = fig && fig.head ? fig.head.y - PREP.gap - PREP.h / 2 : H / 3;
    return flyGhost(ev.id, ev.pid, ox, oy, d.x, d.y, d.sc * CW / PREP.w, flyMs() / sp);
  }

  function playDiscard(ev, vm) {
    if (ev.pid !== vm.local || !ev.uids || !ev.uids.length) return;
    const Hd = hands[ev.pid], sp = vm.speed;
    const n = ev.uids.length, stg = n > 1 ? Math.min(30, 150 / (n - 1)) : 0;
    const px = HUD.discard.x + HUD.discard.w / 2, py = HUD.discard.y + HUD.discard.h / 2;
    const to = slotTf(px, py + CH * 0.2 / 2, 16, 0.2, CW, CH);
    const ps = [], g = gen;
    for (let i = 0; i < n; i++) {
      const s = Hd.slots.get(ev.uids[i]);
      if (!s || !s.attached || s.flying) continue;
      takeover(s);
      const a = s.el.animate([{ transform: s.tf, opacity: 1 }, { transform: to, opacity: 0.2 }],
        { duration: dur.m / sp, delay: i * stg / sp, easing: ease.in, fill: 'forwards' });
      ps.push(track(a).then(() => recycleSlot(s, a, g)));
    }
    return ps.length ? Promise.all(ps) : undefined;
  }

  /** 伏星翻开后从立牌飞回盖牌人的弃牌堆（本机的飞向弃牌堆，搭档的飞向搭档身上淡出）；只是尾巴，不占节拍。 */
  function playMove(ev, vm) {
    if (!ev.from) return;
    const a = anchorOf(ev.from, 'foot');
    if (!a) return;
    let x1, y1;
    if (ev.pid === vm.local) { x1 = HUD.discard.x + HUD.discard.w / 2; y1 = HUD.discard.y + HUD.discard.h / 2; }
    else {
      const b = anchorOf(ev.pid, 'chest', A1);
      if (!b) return;
      x1 = b.x; y1 = b.y;
    }
    flyGhost(ev.id, ev.pid, a.x, a.y, x1, y1, 0.45, dur.m / vm.speed);
  }

  /** 临时飞牌（精简版卡面，按 id|pid 复用）。k1 = 终点相对预备尺寸的缩放。 */
  function flyGhost(id, pid, x0, y0, x1, y1, k1, ms) {
    const key = id + '|' + pid;
    let pool = ghosts.get(key);
    if (!pool) { pool = []; ghosts.set(key, pool); }
    let g = pool.pop();
    if (!g) {
      g = mk('div', 'ts-card-ghost', null);
      g.appendChild(renderCardService(id, { size: 'prep', pid: pid }));
    }
    flyLayer.appendChild(g);
    const t0 = 'translate(' + r1(x0 - PREP.w / 2) + 'px,' + r1(y0 - PREP.h / 2) + 'px) scale(1)';
    const t1 = 'translate(' + r1(x1 - PREP.w / 2) + 'px,' + r1(y1 - PREP.h / 2) + 'px) scale(' + (Math.round(k1 * 1000) / 1000) + ')';
    const a = g.animate([{ transform: t0, opacity: 1 }, { transform: t1, opacity: 0 }], { duration: ms, easing: ease.in, fill: 'forwards' });
    return track(a).then(() => {
      a.cancel();
      if (g.parentNode) g.parentNode.removeChild(g);
      pool.push(g);
    });
  }

  /* ================= clear：开新的一场 / 整份同步时由控制器调用（play(battleStart) 也调） ================= */
  function clear() {
    if (!ctx) return;
    gen++;
    endDrag();
    stopPtr();
    hideTip();
    closeDetail();
    for (const a of flights) a.cancel();
    flights.clear();
    for (let i = 0; i < PIDS.length; i++) {
      const Hd = hands[PIDS[i]];
      if (!Hd) continue;
      for (const s of Hd.slots.values()) { if (s.anim) s.anim.cancel(); s.flying = false; w.place(s.el, null); }
      for (let j = 0; j < Hd.list.length; j++) { const s = Hd.list[j]; if (s.anim) s.anim.cancel(); s.flying = false; w.place(s.el, null); }
      Hd.slots.clear();
      Hd.list = [];
      Hd.dirty = false;
      w.attr(Hd.el, 'data-discard-pick', null);
    }
    while (flyLayer.firstChild) flyLayer.removeChild(flyLayer.firstChild);
    entering.clear();
    hoverUid = null; hoverRef = null; emitHover(null, null); lastAim = { uid: null, target: null };
    memo.on = false; slideIn = false;
    tgCache.uid = null; tgCache.st = null; tgCache.res = null;
    if (prepCardEl) { prepWrap.removeChild(prepCardEl); prepCardEl = null; }
    prepKey = null; trapKey = null;
    while (trapBox.firstChild) trapBox.removeChild(trapBox.firstChild);
    if (denyTimer) { clearTimeout(denyTimer); denyTimer = 0; }
    if (denyAnim) { denyAnim.cancel(); denyAnim = null; }
    show(hintEl, false); show(denyEl, false); show(discardEl, false); show(tagEl, false); show(chooserEl, false); show(arrowG, false); hideAoe(0);
    show(prepWrap, false); show(prepPath, false); show(prepAim, false); show(trapWrap, false);
    stats.writes++;
  }

  /* ================= destroy ================= */
  function destroy() {
    if (!ctx) return;
    endDrag();
    stopPtr();
    hideTip();
    closeDetail();
    for (const a of flights) a.cancel();
    flights.clear();
    for (let i = 0; i < offs.length; i++) if (typeof offs[i] === 'function') offs[i]();
    offs.length = 0;
    if (denyTimer) { clearTimeout(denyTimer); denyTimer = 0; }
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    if (detailLayer && detailLayer.parentNode) detailLayer.parentNode.removeChild(detailLayer);
    if (ctx.services && ctx.services.renderCard === renderCardService) ctx.services.renderCard = null;
    if (unInspect) { unInspect(); unInspect = null; }
    ctx = null;
  }

  return { mount: mount, update: update, play: play, clear: clear, destroy: destroy, stats: stats };
}
