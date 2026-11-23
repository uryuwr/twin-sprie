/* 战斗控制器 · 战斗原型 v1（整合岗）
 * 契约：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md §2（交互流程）、§4（控制器循环）、§5.3（局域网预留）、§8（视图约定）、§11（测试约定）。
 *
 * 一句话：视图 → ctx.dispatch(指令) → channel.send → core.apply（唯一改规则状态的地方）→ 事件流入队 →
 *         逐个事件：applyEvent(呈现状态) → 各视图 play（同步部分先跑）→ 各视图 update → 等节拍 → 下一个事件。
 *         队列播完：呈现状态 = 真状态的副本 → 再 update 一次 → busy = false → 执行播放期间缓冲的输入。
 *
 * 负责：
 *   - LocalChannel（热座：直接调 core.apply；局域网版 LanChannel 以后按同一接口实现，视图与 core 都不用改）。
 *   - vm 的 ui 部分：local / partner / scene / prep（"预备中"的唯一来源）/ aim / hover / pending / busy / speed / rev。
 *   - 一人操控两名角色：切换（Tab、页签、点搭档面板；busy 时延后到播完）、E 结束回合后搭档没准备就自动切过去。
 *   - 胜负与重开（再来 / 下一场 / 切换遭遇；busy 时延后到播完，并用进入序号作废旧的演出链，UI设计/坑.md #40、#67）。
 *   - 舞台：#ts-stage（1600×900）等比缩放、留黑居中；services.toDesign（屏幕坐标 → 设计坐标）。
 *   - 键盘（window 捕获阶段只装一次，UI设计/坑.md #35）：Esc（弹层栈只关栈顶；栈空发 UI.HOTKEY cancel）、Tab、E；右键空白 = 取消。
 *   - 弹层栈 services.layers（Esc 只关栈顶；只删 DOM 不出栈的死层在每次按键前清掉，玩法系统/坑.md #5）。
 *   - 测试接口 testApi()（main.js 挂到 window.__ts）。
 * 不负责：规则（core）、画面（四个视图模块）。控制器从不读"规则内部数据"，只读显示字段与 selectors。
 *
 * 确定性约束（联机预留，契约 §5.3）：控制器不碰随机数；所有规则操作都是带 pid 的 JSON 指令，按到达顺序交给 core；
 * 同一初始配置 + 同一指令序列（log()）→ 同样的事件流与 checksum（testApi().replayCheck() 可现场核对）。
 * 性能（硬规则）：控制器没有 rAF、没有 setInterval；只在"等节拍"时挂一个兜底计时器，节拍到了立刻清掉。
 * 页面隐藏时暂停（四个模块同一语义，?fx=0 时也成立）：pump 每推进一个事件之前若 document.hidden 就等"变为可见"；
 *   节拍兜底计时器在隐藏时清掉、可见后重新起算（不在隐藏期间周期性重挂）。
 * 演出期间的规则指令：先进先出排队（vm.queued，对应的牌照样压暗），播完逐条发；每条仍由 core 校验，被拒的照常 DENY。
 */
import { PIDS, CMD, EV, UI } from './contracts.js';
import { W, H, PLAN, TRAP, scene as sceneOf } from './layout.js';
import { other, isPid, readTokens } from './shared.js';
import { writeMoK, safeInsets } from './director.js';

const cloneJ = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
/** 演出期间排队的规则指令最多留几条（防止连点把队列塞满；多出来的按最旧的丢）。 */
const QUEUE_MAX = 8;

/** 节拍兜底：某个模块的节拍 Promise 一直不 resolve 时，最多等这么久（基准毫秒，实际 ÷ speed）就继续，避免整场演出卡死。 */
const BEAT_GUARD = 4000;
/** 胜负出现后这段时间内不响应 E（玩法系统/坑.md #9：连按结束回合不能直接触发别的东西）。 */
const RESULT_LOCK = 600;

/* ======================================================================
 * LocalChannel：热座的指令通道（契约 contracts.js §8 Channel）
 * 直接持有真状态、同步调 core.apply；回调与局域网版同形（onCommit / onReject / onSync / onPresence）。
 * start(config) 是本地扩展：局域网版由主机广播 hello{v, ver, config} 后两端各自 createBattle。
 * ====================================================================== */
export function createLocalChannel(core) {
  let S = null, seq = 0;
  const fns = { commit: [], reject: [], sync: [], presence: [] };
  const call = (list, args) => { for (const f of list.slice()) f(...args); };
  return {
    kind: 'local',
    /** 开新的一场：返回 createBattle 的事件（以 battleStart{snapshot} 开头）。 */
    start(config) {
      const r = core.createBattle(config);
      S = r.state; seq = 0;
      return r.events;
    },
    /** 真状态（只给控制器与测试接口读；视图只读呈现状态）。 */
    state() { return S; },
    seq() { return seq; },
    /** 热座：同步 apply 并回调；返回 {ok, reason}（局域网版返回 undefined，结果等主机回包）。 */
    send(cmd) {
      if (!S) { call(fns.reject, [cmd, 'phase', cmd && cmd.cid]); return { ok: false, reason: 'phase' }; }
      const r = core.apply(S, cmd);
      if (r.ok) { seq++; call(fns.commit, [seq, cmd, r.events]); }
      else call(fns.reject, [cmd, r.reason, cmd && cmd.cid]);
      return { ok: r.ok, reason: r.reason };
    },
    onCommit(fn) { fns.commit.push(fn); },
    onReject(fn) { fns.reject.push(fn); },
    onSync(fn) { fns.sync.push(fn); },
    /** "预备中"（局域网 10 Hz 限频、不进规则）。热座里两名角色都在本机，控制器直接写 vm.prep，这里什么都不做。 */
    sendPresence() {},
    onPresence(fn) { fns.presence.push(fn); },
  };
}

/* ======================================================================
 * 控制器
 * ====================================================================== */

/**
 * @param {Object} opts
 * @param {Object} opts.core        src/core/index.js 的命名空间（createBattle / applyEvent / clone / checksum / selectors / 只读数据）
 * @param {Array}  opts.views       视图模块，按契约 §8 的调用顺序：[stage, hud, cards, fx]
 * @param {HTMLElement} opts.root   挂载点（#app）
 * @param {'hotseat'|'lan'} [opts.mode]
 * @param {number} [opts.speed]     演出速度倍率（0 = 跳过演出）
 * @param {Object} [opts.channel]   指令通道（缺省 LocalChannel）
 * @param {Document} [opts.doc]  @param {Window} [opts.win]   测试桩注入
 * @param {Function} [opts.report]  错误上报 (where, err)；缺省写 console + window.__errors
 */
export function createController(opts) {
  const core = opts.core;
  const rules = core.selectors;
  const views = opts.views.slice();
  const root = opts.root;
  const doc = opts.doc || (root && root.ownerDocument) || globalThis.document;
  const win = opts.win || (doc && doc.defaultView) || globalThis;
  let mode = opts.mode === 'lan' ? 'lan' : 'hotseat';   // 局域网每场开战前由 setMode 切换（联机岗 2026-11-21）
  let lanLocal = 'p1';                                    // 局域网：本机座位（主机 p1 / 客户端 p2）
  const channel = opts.channel || createLocalChannel(core);
  const report = opts.report || defaultReport;
  const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
  const PROTO = core.PROTO_ENCOUNTERS || ['E1'];

  /* ---------- 状态 ---------- */
  const scenes = { p1: sceneOf(PLAN, '1P'), p2: sceneOf(PLAN, '2P') };
  /** @type {import('./contracts.js').VM} */
  const vm = {
    state: null, local: 'p1', partner: 'p2', mode, scene: scenes.p1,
    prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, queued: [],
    busy: false, speed: speedOf(opts.speed), rev: 0,
  };
  let gen = 0;                 // 进入序号：开新一场 / 整份同步时 +1，旧的演出链回来一看不对就退出
  let cfg = null;              // 当前一场的配置（seed / enc / decks）
  let shown = null;            // 呈现状态（= vm.state）
  const queue = [];            // 待播放的事件
  const holds = [];            // 视图请求的"讲完再播"（services.hold(Promise)；新手教学的星魂现场讲解）：不受节拍兜底计时，开新一场时作废
  let pumping = false;
  const deferred = [];         // busy 期间延后的输入（按到达顺序）：{k:'cmd', cmd} | {k:'switch', pid} | {k:'restart', cfg, done}
  let cidSeq = 0;
  let log = [], evlog = [];    // 本场已接受的指令 / 全部事件（测试与复现用）
  let resultAt = 0;            // 胜负出现的时刻（E 键锁 600ms）
  const idleWaiters = [];
  const startHooks = [], idleHooks = [], cmdHooks = [];   // cmdHooks：每接受一条指令（局内存档追加战斗指令日志，防 SL v1）
  const stack = [];            // 弹层栈 [{el, onClose}]
  const bus = new Map();
  const offs = [];
  let mounted = false;
  let active = true;           // 局内界面（地图、奖励…）盖在前面时置 false：战斗的键盘 / 右键不响应（setActive）

  /* ---------- DOM：#ts-stage（等比缩放）> #ts-world（战场，可震屏）+ #ts-ui（界面，不震） ---------- */
  const stageEl = doc.createElement('div');
  stageEl.id = 'ts-stage';
  const world = doc.createElement('div');
  world.id = 'ts-world';
  const ui = doc.createElement('div');
  ui.id = 'ts-ui';
  stageEl.appendChild(world);
  stageEl.appendChild(ui);
  const fit = { k: 1, x: 0, y: 0, key: '' };

  /** 屏幕坐标 → 设计坐标（舞台缩放、留黑都算进去）。只用 fit() 缓存的数，不读布局。 */
  function toDesign(clientX, clientY) {
    return { x: (clientX - fit.x) / fit.k, y: (clientY - fit.y) / fit.k };
  }

  /** 等比缩放 + 居中（只在启动和 resize 时算一次）。 */
  function refit() {
    let left = 0, top = 0, vw = win.innerWidth || W, vh = win.innerHeight || H;
    if (root && root.getBoundingClientRect) {
      const r = root.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) { left = r.left; top = r.top; vw = r.width; vh = r.height; }
    }
    const sa = safeInsets(win, root);   // 触屏预留：安全区内缩（桌面 0）
    vw -= sa.l + sa.r; vh -= sa.t + sa.b;
    const k = Math.min(vw / W, vh / H);
    const ox = Math.round((vw - W * k) / 2 + sa.l), oy = Math.round((vh - H * k) / 2 + sa.t);
    fit.k = k; fit.x = left + ox; fit.y = top + oy;
    const key = ox + ',' + oy + ',' + k;
    if (key !== fit.key) { fit.key = key; stageEl.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + k + ')'; }
  }

  /* ---------- 弹层栈（Esc 只关栈顶） ---------- */
  const layers = {
    push(el, onClose) { if (el) { pop(el); stack.push({ el, onClose: onClose || null }); } },
    pop(el) { pop(el); },
  };
  function pop(el) {
    if (!el) { stack.pop(); return; }
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].el === el) { stack.splice(i, 1); return; }
  }
  /** 只删 DOM 不出栈的死层会吞掉所有 Esc：每次按键前清掉已离开 DOM 的层。 */
  function purgeStack() {
    for (let i = stack.length - 1; i >= 0; i--) {
      const el = stack[i].el;
      if (el && el.isConnected === false) stack.splice(i, 1);
    }
  }

  /* ---------- UI 消息总线 ---------- */
  function on(type, fn) {
    let set = bus.get(type);
    if (!set) { set = []; bus.set(type, set); }
    set.push(fn);
    return () => { const a = bus.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } };
  }
  function emit(type, payload) {
    const a = bus.get(type);
    if (!a || !a.length) return;
    for (const fn of a.slice()) {
      try { fn(payload); } catch (e) { report('ui:' + type, e); }
    }
  }

  /* ---------- 上下文（mount 时交给各模块） ---------- */
  const ctx = {
    dom: { stage: stageEl, world, ui },
    dispatch: (cmd) => { dispatch(cmd); },
    emit, on,
    report,                      // 模块 catch 之后先 report 再降级（进 window.__errors，测试能看到），不静默吞
    tokens: null,                // mount 前读一次（shared.readTokens；时长统一为毫秒）
    rules,
    data: {
      CARDS: core.CARDS, KEYWORDS: core.KEYWORDS, RARITY: core.RARITY, RARITY_ORDER: core.RARITY_ORDER, CARD_TYPES: core.CARD_TYPES,
      ENCOUNTERS: core.ENCOUNTERS, PROTO_ENCOUNTERS: PROTO, ENEMIES: core.ENEMIES, RULES: core.RULES, PLAYER_NAMES: core.PLAYER_NAMES,
    },
    services: { toDesign, layers, endTurn: () => endTurnKey(), hold: (p) => { if (p && typeof p.then === 'function') holds.push(p); } },
    vm: () => vm,
    config: () => cloneJ(cfg),   // 当前一场的配置（stage readChars 读 chars 认演员；诊断 #11）
  };

  /* ---------- update：四个模块按 stage → hud → cards → fx 的顺序；重入时合并成再跑一遍 ---------- */
  let updating = false, again = false;
  function updateAll() {
    if (!mounted) return;
    if (updating) { again = true; return; }
    updating = true;
    try {
      let n = 0;
      do {
        again = false;
        vm.rev++;
        for (const v of views) {
          try { v.update(vm); } catch (e) { report('update', e); }
        }
      } while (again && ++n < 4);
    } finally { updating = false; }
  }

  /* ======================================================================
   * 指令：视图 → 通道 → core
   * ====================================================================== */

  /** 发规则指令。busy 时按到达顺序排队（契约 §4，先进先出），播完逐条发；完全相同的指令（同类型、同人、同牌、同目标）不重复排。
   *  返回 {ok, reason}（热座同步出结果；排队 / 局域网时 ok = null）。 */
  function dispatch(cmd) {
    if (!cmd || typeof cmd !== 'object' || !shown) return { ok: false, reason: 'badCmd' };
    const c = Object.assign({}, cmd);
    if (typeof c.cid !== 'number') c.cid = ++cidSeq;
    // 局域网：演出期间不排队，直接发给主机定序（搭档出牌时本机也在 busy，排队会让本机的操作等搭档的演出播完，玩法系统/坑.md #68）
    if (vm.busy && mode !== 'lan') {
      for (const d of deferred) if (d.k === 'cmd' && sameCmd(d.cmd, c)) return { ok: null, reason: null, buffered: true };
      let n = 0;
      for (const d of deferred) if (d.k === 'cmd') n++;
      if (n >= QUEUE_MAX) { const i = deferred.findIndex((d) => d.k === 'cmd'); if (i >= 0) deferred.splice(i, 1); }
      deferred.push({ k: 'cmd', cmd: c });
      syncQueued();
      updateAll();
      return { ok: null, reason: null, buffered: true };
    }
    return send(c);
  }

  function sameCmd(a, b) {
    return a.type === b.type && a.pid === b.pid && a.uid === b.uid && a.target === b.target && a.owner === b.owner && a.kind === b.kind && a.on === b.on;
  }
  /** vm.queued = 排队中的指令（cards 据此把这些牌压暗、不能再点）。 */
  function syncQueued() {
    const q = [];
    for (const d of deferred) if (d.k === 'cmd') q.push({ pid: d.cmd.pid, uid: typeof d.cmd.uid === 'string' ? d.cmd.uid : null, cid: d.cmd.cid });
    vm.queued = q;
  }

  function send(c) {
    vm.pending = { pid: c.pid, uid: typeof c.uid === 'string' ? c.uid : null, cid: c.cid };
    let r;
    try { r = channel.send(c); } catch (e) { report('channel.send', e); vm.pending = null; updateAll(); return { ok: false, reason: 'badCmd' }; }
    return r ? { ok: r.ok, reason: r.reason || null } : { ok: null, reason: null };
  }

  function samePending(cmd) {
    const p = vm.pending;
    return !!(p && cmd && p.cid === cmd.cid && p.pid === cmd.pid);
  }

  channel.onCommit((seq, cmd, events) => {
    log.push(cloneJ(cmd));
    for (const ev of events) evlog.push(ev);
    for (const fn of cmdHooks) { try { fn(cloneJ(cmd)); } catch (e) { report('onCommand', e); } }
    if (samePending(cmd)) vm.pending = null;
    enqueue(events);
  });

  channel.onReject((cmd, reason, cid) => {
    if (samePending(cmd) || (vm.pending && cid != null && vm.pending.cid === cid)) vm.pending = null;
    emit(UI.DENY, { cmd: cmd || null, pid: cmd && isPid(cmd.pid) ? cmd.pid : vm.local, uid: cmd && typeof cmd.uid === 'string' ? cmd.uid : undefined, reason: reason || 'badCmd' });
    updateAll();
  });

  /** 局域网：checksum 不一致或重连时主机下发整份状态（契约 §8 onSync）。热座不会触发。 */
  channel.onSync((seq, state) => {
    gen++;
    queue.length = 0; deferred.length = 0; pumping = false; vm.queued = [];
    clearViews();
    shown = core.clone(state); vm.state = shown;
    vm.busy = false; vm.pending = null; vm.aim = null;
    upkeepPrep();
    updateAll();
    flushIdle();
  });

  /** 局域网：搭档的"预备中"（本机角色的不收）。 */
  channel.onPresence((p) => {
    if (!p || !isPid(p.pid) || (mode === 'lan' && p.pid === vm.local)) return;
    vm.prep[p.pid] = p.prep ? { uid: p.prep.uid, id: p.prep.id, target: p.prep.target == null ? null : p.prep.target } : null;
    updateAll();
  });

  function presence(pid) {
    try { channel.sendPresence({ pid, prep: vm.prep[pid] ? cloneJ(vm.prep[pid]) : null }); } catch (e) { report('presence', e); }
  }

  /* ======================================================================
   * 事件队列：逐个事件 applyEvent → play → update → 等节拍
   * ====================================================================== */

  function enqueue(events) {
    for (const ev of events) queue.push(ev);
    if (!pumping) pump(gen);
  }

  async function pump(g) {
    pumping = true;
    vm.busy = true;
    if (vm.aim) vm.aim = Object.assign({}, vm.aim, { preview: null });   // busy 时不算预览（结算类 selector 只在空闲时调）
    while (queue.length && g === gen) {
      // 页面隐藏：不推进下一个事件（不写 DOM、不起 WAAPI），可见后接着播；?fx=0 时 fx 不冻结节拍，这里兜住
      const vis = whenVisible();
      if (vis) { await vis; if (g !== gen) return; continue; }
      const beats = step(queue.shift());
      if (beats.length) await settle(beats);
      if (g !== gen) return;               // 播放途中开了新的一场 / 整份同步：旧链作废
      // 视图要求"讲完再播"（新手教学：热座第一次有人倒下时现场讲星魂）：等它结束（不计节拍兜底；读完 / 跳过才继续）
      if (holds.length) { const hs = holds.splice(0); await Promise.all(hs.map((p) => p.catch((e) => report('hold', e)))); if (g !== gen) return; }
    }
    if (g !== gen) return;
    pumping = false;
    finishQueue();
  }

  /** 一个事件：同一轮同步里完成"呈现状态推进 → 所有模块 play → 所有模块 update"（中间不能 await，stage / cards 依赖这个时序）。 */
  function step(ev) {
    try { shown = core.applyEvent(shown, ev); } catch (e) { report('applyEvent ' + (ev && ev.type), e); }
    vm.state = shown;
    if (ev.type === EV.VICTORY || ev.type === EV.DEFEAT) resultAt = now();
    upkeepPrep();
    const beats = [];
    for (const v of views) {
      try {
        const b = v.play(ev, vm);
        if (b && typeof b.then === 'function') beats.push(b);
      } catch (e) { report('play ' + ev.type, e); }
    }
    updateAll();
    return beats;
  }

  /* ---------- 页面可见性：隐藏时控制器整体暂停（契约 §8"页面隐藏时暂停"，四个模块同一语义） ---------- */
  let visP = null, visRes = null, guard = null;   // guard：当前节拍的兜底计时器 {t, arm}
  /** 页面隐藏时返回"变为可见"时 resolve 的 Promise（只建一个），可见时返回 null。 */
  function whenVisible() {
    if (!doc || !doc.hidden) return null;
    if (!visP) visP = new Promise((r) => { visRes = r; });
    return visP;
  }
  function onVisibility() {
    if (!doc) return;
    if (doc.hidden) {
      // 隐藏：清掉节拍兜底计时器，等可见后重新起算（不在隐藏期间每 4 秒重挂一次）
      if (guard && guard.t) { clearTimeout(guard.t); guard.t = 0; const g = guard; whenVisible().then(() => { if (guard === g) g.arm(); }); }
      return;
    }
    if (visRes) { const r = visRes; visP = null; visRes = null; r(); }
  }

  /** 等本事件的节拍；兜底计时器防止某个模块的节拍永远不 resolve（页面隐藏期间不计时：fx 会冻结节拍，控制器也不推进）。 */
  function settle(beats) {
    return new Promise((res) => {
      let done = false;
      const me = { t: 0, arm: null };
      const fin = () => { if (done) return; done = true; if (me.t) clearTimeout(me.t); me.t = 0; if (guard === me) guard = null; res(); };
      Promise.all(beats).then(fin, (e) => { report('beat', e); fin(); });
      if (done) return;
      const ms = BEAT_GUARD / Math.max(vm.speed || 1, 0.25);
      me.arm = () => {
        if (done || me.t) return;
        if (doc && doc.hidden) { whenVisible().then(me.arm); return; }
        me.t = setTimeout(() => {
          me.t = 0;
          if (done) return;
          console.warn('[controller] 节拍超过 ' + Math.round(ms) + 'ms 未结束，继续播放下一个事件');
          fin();
        }, ms);
      };
      guard = me;
      me.arm();
    });
  }

  /** 队列播完：呈现状态对齐真状态 → update → busy = false → 执行缓冲的输入（契约 §4）。 */
  function finishQueue() {
    const S = channel.state();
    if (S) { shown = core.clone(S); vm.state = shown; }
    vm.busy = false;
    if (shown && (shown.phase === 'won' || shown.phase === 'lost') && !resultAt) resultAt = now();
    upkeepPrep();
    refreshAim();
    updateAll();
    drainDeferred();
    if (!vm.busy) flushIdle();
  }

  function drainDeferred() {
    while (deferred.length && !vm.busy) {
      const d = deferred.shift();
      if (d.k === 'restart') { syncQueued(); startBattle(d.cfg); if (d.done) waitIdle().then(d.done); return; }
      if (d.k === 'switch') doSwitch(d.pid);
      else if (d.k === 'cmd') { syncQueued(); send(d.cmd); }
    }
    syncQueued();
  }

  function waitIdle() {
    return vm.busy || deferred.length ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve();
  }
  function flushIdle() {
    if (vm.busy || deferred.length) return;
    const ws = idleWaiters.splice(0);
    for (const r of ws) r();
    for (const fn of idleHooks) { try { fn(); } catch (e) { report('onIdle', e); } }
  }

  /* ======================================================================
   * vm 的 ui 部分：prep（预备中）/ aim（瞄准）/ hover / 切换
   * ====================================================================== */

  function handInst(S, pid, uid) {
    const p = S && S.players ? S.players[pid] : null;
    if (!p || !p.hand) return null;
    for (const c of p.hand) if (c.uid === uid) return c;
    return null;
  }

  /** "预备中"的牌离开手牌、该角色准备或倒下、战斗结束时清掉（契约 VM.prep）；瞄准跟着它走。 */
  function upkeepPrep() {
    const S = shown;
    if (!S || !S.players) return;
    const over = S.phase === 'won' || S.phase === 'lost';
    for (const pid of PIDS) {
      const pp = vm.prep[pid];
      if (!pp) continue;
      const p = S.players[pid];
      if (over || !p || p.ready || p.down || !handInst(S, pid, pp.uid)) { vm.prep[pid] = null; presence(pid); }
    }
    const a = vm.aim;
    if (a && a.kind === 'soulMark') {
      // 星印选敌：本机不再是能用星魂之助的星魂（被唤醒 / 已用 / 已准备 / 不在己方回合）就退出
      const p = S.players[a.pid];
      if (a.pid !== vm.local || !p || !p.down || p.soulAidUsed || p.ready || S.phase !== 'player') vm.aim = null;
      else a.legal = aliveEnemies(S);
      return;
    }
    if (a && (a.pid !== vm.local || !vm.prep[a.pid] || vm.prep[a.pid].uid !== a.uid || S.phase !== 'player')) vm.aim = null;
  }
  function aliveEnemies(S) { const out = []; for (const e of S.enemies || []) if (e.alive) out.push(e.id); return out; }

  /** 空闲时重算瞄准：合法目标随状态变，预览只在空闲时算（此时呈现状态 = 真状态）。 */
  function refreshAim() {
    const a = vm.aim;
    if (!a || a.kind === 'soulMark') return;
    vm.aim = buildAim(a.pid, a.uid, a.id, a.target);
  }

  function buildAim(pid, uid, id, target) {
    let tg = null;
    try { tg = rules.cardTargets(shown, pid, uid); } catch (e) { report('cardTargets', e); tg = null; }
    const legal = tg && tg.refs ? tg.refs.slice() : [];
    const kind = tg ? tg.kind : 'none';
    const a = { pid, uid, id, target: target == null ? null : target, legal, preview: vm.busy ? null : previewOf(pid, uid, target, kind), kind };
    if (tg && tg.slots) a.slots = Object.assign({}, tg.slots);
    return a;
  }

  /** 预览 = 结算（selectors.preview 用 clone + apply）。指令按卡的目标类型拼；拼不出（还没指向目标）时为 null。 */
  function previewOf(pid, uid, target, kind) {
    if (!shown || shown.phase !== 'player') return null;
    let cmd;
    if (kind === 'trapOwner') {
      const owner = typeof target === 'string' ? target.slice(0, 2) : null;
      if (!isPid(owner)) return null;
      cmd = { type: CMD.SET_TRAP, pid, uid, owner };
    } else if (kind === 'enemy' || kind === 'player') {
      if (typeof target !== 'string' || target.indexOf('#') >= 0) return null;
      cmd = { type: CMD.PLAY_CARD, pid, uid, target };
    } else {
      cmd = { type: CMD.PLAY_CARD, pid, uid, target: null };
    }
    try {
      const r = rules.preview(shown, cmd);
      return r && Object.keys(r).length ? r : null;
    } catch (e) { report('preview', e); return null; }
  }

  on(UI.SELECT, (p) => {
    if (!p || !isPid(p.pid) || !shown) return;
    if (!p.uid) {
      vm.prep[p.pid] = null;
      if (vm.aim && vm.aim.pid === p.pid) vm.aim = null;
    } else {
      const inst = handInst(shown, p.pid, p.uid);
      if (!inst) return;
      vm.prep[p.pid] = { uid: p.uid, id: inst.id, target: null };
      if (vm.aim && vm.aim.uid !== p.uid) vm.aim = null;
    }
    presence(p.pid);
    updateAll();
  });

  on(UI.AIM, (p) => {
    if (!p || !isPid(p.pid) || !shown) return;
    if (!p.uid) {
      if (vm.aim && vm.aim.pid === p.pid) vm.aim = null;
      updateAll();
      return;
    }
    const inst = handInst(shown, p.pid, p.uid);
    if (!inst) return;
    const target = p.target == null ? null : p.target;
    vm.prep[p.pid] = { uid: p.uid, id: inst.id, target };   // 搭档那边的虚线、局域网的"预备中"都要看到目标
    vm.aim = p.pid === vm.local ? buildAim(p.pid, p.uid, inst.id, target) : vm.aim;
    presence(p.pid);
    updateAll();
  });

  on(UI.HOVER, (p) => {
    const ref = p && p.ref != null ? p.ref : null;
    if (ref === vm.hover) return;
    vm.hover = ref;
    // 星印选敌：指着合法敌人 = 瞄准它（stage 画聚焦圈与"正被瞄准"框）
    const a = vm.aim;
    if (a && a.kind === 'soulMark') a.target = ref && a.legal.indexOf(ref) >= 0 ? ref : null;
    updateAll();
  });

  /** 星魂之助·星印：进入 / 退出选敌（契约 UI.SOUL_AIM）。选敌状态放进 vm.aim，stage 照常画可选框（与出牌选敌一致）。 */
  on(UI.SOUL_AIM, (p) => {
    if (!p || !isPid(p.pid) || !shown) return;
    if (!p.on) {
      if (vm.aim && vm.aim.kind === 'soulMark') { vm.aim = null; updateAll(); }
      return;
    }
    const me = shown.players[p.pid];
    if (p.pid !== vm.local || !me || !me.down || shown.phase !== 'player') return;
    const legal = aliveEnemies(shown);
    const t = vm.hover && legal.indexOf(vm.hover) >= 0 ? vm.hover : null;
    vm.aim = { pid: p.pid, uid: null, id: null, kind: 'soulMark', target: t, legal, preview: null };
    updateAll();
  });

  on(UI.SWITCH, (p) => { if (p && isPid(p.pid)) requestSwitch(p.pid); });

  on(UI.RESTART, (p) => { requestRestart(nextConfig(p || {})); });

  function setLocal(pid) {
    vm.local = pid;
    vm.partner = other(pid);
    vm.scene = scenes[pid];
  }

  /** 热座切换（联机无效）。busy 时延后到播完（站位一变，正在飞的特效就会错位，契约 §2.2）；
   *  只留最后一次切换请求，但它排在之前已排队的指令后面（"打 B → Tab"先打 B 再切）。 */
  function requestSwitch(pid) {
    if (mode === 'lan' || !isPid(pid)) return;
    if (vm.busy) {
      for (let i = deferred.length - 1; i >= 0; i--) if (deferred[i].k === 'switch') deferred.splice(i, 1);
      deferred.push({ k: 'switch', pid });
      return;
    }
    doSwitch(pid);
  }

  function doSwitch(pid) {
    if (pid === vm.local || !isPid(pid)) return;
    setLocal(pid);
    // vm.hover 不清：它跟 stage 内部的悬停状态一致（stage 只在指针跨元素时发 HOVER），清掉反而两边对不上
    // 切回来时恢复这名角色自己的瞄准（选中状态各自保留，唯一来源 vm.prep）
    const pp = vm.prep[pid];
    vm.aim = pp && shown && shown.phase === 'player' ? buildAim(pid, pp.uid, pp.id, pp.target) : null;
    updateAll();
  }

  /** 开局后核对：伏星位数（stage 按 layout TRAP.dx 建立牌位）必须等于本场规则的 trapSlots（core 按它分配），否则盖进没有立牌的位、或立牌永远空着。 */
  function checkTrapSlots() {
    const S = channel.state();
    const n = S && S.rules ? S.rules.trapSlots : null;
    if (n != null && (n > TRAP.dx.length || n < 1)) report('trapSlots', new Error('伏星位数不一致：layout TRAP.dx 只有 ' + TRAP.dx.length + ' 个，规则 trapSlots = ' + n));   // 进阶 10 的 trapSlots = 1：只画前 n 个（stage 按 rules.trapSlots 藏后面的位，局外成长岗 2026-11-21）；超过坐标数才算错
  }

  /* ======================================================================
   * 开局 / 重开
   * ====================================================================== */

  /** 规范化一场的配置：遭遇只开放 E / H（契约 §1），牌组只有起始牌组 S0。
   *  局内进战斗（c.run = true，主流程 · 第一幕闭环）：遭遇可以是 core.ENCOUNTERS 里任一个（精英 / 首领），
   *  并原样带上 core.battleConfig 给出的 hp / names / relics / firstHand（chars：core 不读，先随配置带着；maxHp：每人最大生命，core 读，CORE_REV 13）。 */
  function normalize(c) {
    c = c || {};
    const runMode = !!c.run && !!(core.ENCOUNTERS && core.ENCOUNTERS[c.enc]);
    const enc = runMode || PROTO.indexOf(c.enc) >= 0 ? c.enc : PROTO[0];
    if (c.enc && enc !== c.enc) console.warn('[controller] 遭遇 ' + c.enc + ' 不在原型开放列表里，改用 ' + enc);
    const seed = Number.isFinite(c.seed) ? (c.seed >>> 0) : 1;
    const decks = c.decks && Array.isArray(c.decks.p1) && Array.isArray(c.decks.p2)
      ? { p1: c.decks.p1.slice(), p2: c.decks.p2.slice() }
      : { p1: core.STARTER_DECK.p1.slice(), p2: core.STARTER_DECK.p2.slice() };
    if (!runMode) {
      // 调试入口（?enc=）也带角色名 / 角色键：2P 显示正式名、演员按角色认人（UI 动效统一落地 v1，修诊断 #11 "诺瓦"占位名）
      const o = { seed, enc, decks };
      if (c.names) o.names = cloneJ(c.names);
      if (c.chars) o.chars = cloneJ(c.chars);
      if (c.subs) o.subs = cloneJ(c.subs);   // 敌人亚种（调试 ?sub=1:stalker_night；敌人变体 v1）
      return o;
    }
    const out = { seed, enc, decks, run: true };
    // act：本局第几幕（core 不读；stage 在 battleStart 读它切全局舞台色板与面板环境光）。原白名单漏了它：不经地图跃迁进第二幕到终幕
    //   （读档回到战斗、局域网客户端加入 / 重连、quickBattle）背景停在第一幕，面板环境光所有局内战斗都停在第一幕（战斗视觉岗 2026-11-23，坑 SV2 / AP1）。
    //   局域网主机的战斗通道存的就是这份配置，重连补发的 bstart 也靠它带上幕号。
    for (const k of ['hp', 'names', 'relics', 'firstHand', 'chars', 'maxHp', 'subs', 'rules', 'echo', 'items', 'act']) if (c[k] != null) out[k] = cloneJ(c[k]);   // items：v1.8 星露瓶位（core_adapter.battleConfig；局内 UI 岗 2026-11-22 补：原白名单漏了，星露进不了战斗）   // echo：终幕·织机守卫回响的首领（core.battleConfig 的 o.echo）   // subs：敌人亚种（core_adapter.battleConfig 掷出）；rules：进阶的规则覆盖（core_adapter.battleConfig ← src/run/ascension.js，局外成长岗 2026-11-21）
    return out;
  }

  /** 再来一场 = 同一遭遇换下一个种子；下一场 = 开放列表里的下一个遭遇；enc = 指定遭遇（hud 结算面板的"切换遭遇"）。 */
  function nextConfig(p) {
    const base = cfg || normalize({});
    let enc = base.enc;
    if (p.enc && PROTO.indexOf(p.enc) >= 0) enc = p.enc;
    else if (p.next) enc = PROTO[(PROTO.indexOf(base.enc) + 1) % PROTO.length];
    const o = { enc, seed: (base.seed + 1) >>> 0, decks: base.decks };
    if (base.names) o.names = base.names;
    if (base.chars) o.chars = base.chars;
    return o;
  }

  function clearViews() {
    for (const v of views) if (typeof v.clear === 'function') { try { v.clear(); } catch (e) { report('clear', e); } }
  }

  /** 开新的一场（立即）：作废旧的演出链 → 清特效 → createBattle → 事件入队（battleStart 打头，呈现状态由它初始化）。 */
  function startBattle(c) {
    gen++;
    queue.length = 0;
    holds.length = 0;
    deferred.length = 0;
    vm.queued = [];
    pumping = false;
    vm.busy = false;
    clearViews();
    cfg = normalize(c);
    const events = channel.start(cloneJ(cfg));
    checkTrapSlots();
    log = [];
    evlog = events.slice();
    resultAt = 0;
    shown = null; vm.state = null;
    vm.prep = { p1: null, p2: null };
    vm.aim = null; vm.hover = null; vm.pending = null;
    setLocal(mode === 'lan' ? lanLocal : 'p1');   // 当前操作角色默认 1P（契约 §2.1）；局域网 = 本机座位
    for (const fn of startHooks) { try { fn(cloneJ(cfg)); } catch (e) { report('onStart', e); } }
    enqueue(events);
  }

  /** 读档接着打（防 SL v1，玩法系统 2026-11-21）：同一配置开局，再把存档里已接受的指令逐条 apply 到真状态上（不演出），
   *  然后和局域网整份同步（onSync）一样直接按真状态画。返回重放成功的条数（遇到被拒的指令就停：规则版本变了时只接到能接的那一步）。
   *  局域网主机读档也走这里（主机通道的真状态是同一个对象），客户端随后按快照（bsync）对齐。 */
  function resumeBattle(c, cmds) {
    if (!mounted) mount();
    startBattle(c);
    const S = channel.state();
    let n = 0;
    if (S && Array.isArray(cmds)) {
      for (const cmd of cmds) {
        let r = null;
        try { r = core.apply(S, cloneJ(cmd)); } catch (e) { report('resume', e); break; }
        if (!r || !r.ok) break;
        log.push(cloneJ(cmd));
        for (const ev of r.events) evlog.push(ev);
        n++;
      }
    }
    if (!n) return 0;
    gen++;
    queue.length = 0; deferred.length = 0; pumping = false; vm.queued = [];
    clearViews();
    shown = core.clone(S); vm.state = shown;
    vm.busy = false; vm.pending = null; vm.aim = null;
    if ((shown.phase === 'won' || shown.phase === 'lost') && !resultAt) resultAt = now();
    upkeepPrep();
    updateAll();
    flushIdle();
    return n;
  }

  /** busy 时延后到播完（契约 §4）；返回在新一场开局演出播完后 resolve 的 Promise。 */
  function requestRestart(c) {
    return new Promise((done) => {
      if (vm.busy) {
        deferred.length = 0;
        deferred.push({ k: 'restart', cfg: c, done });
        return;
      }
      startBattle(c);
      waitIdle().then(done);
    });
  }

  /* ======================================================================
   * 输入：键盘（window 捕获阶段）与右键
   * ====================================================================== */

  function editable(t) {
    if (!t || !t.tagName) return false;
    const tag = String(t.tagName).toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!t.isContentEditable;
  }

  function escape() {
    purgeStack();
    const top = stack.pop();
    if (top) {
      try { if (top.onClose) top.onClose(); } catch (e) { report('layers.onClose', e); }
      return;
    }
    emit(UI.HOTKEY, { key: 'cancel' });
  }

  /** 结束回合 / 取消准备：E 键与 hud 的结束回合按钮共用这一份（services.endTurn）。
   *  准备 → 搭档没准备就自动切过去（热座）；已准备 → 取消准备；胜负出现后 600ms 内不响应（玩法系统/坑.md #9）。 */
  function endTurnKey() {
    const S = shown;
    if (!S || !S.players) return;
    if (S.phase === 'won' || S.phase === 'lost') return;
    if (resultAt && now() - resultAt < RESULT_LOCK) return;
    if (S.phase !== 'player') return;
    const me = S.players[vm.local], mate = S.players[vm.partner];
    if (!me) return;
    if (!me.ready) {
      dispatch({ type: CMD.END_TURN, pid: vm.local });
      if (mode !== 'lan' && mate && !mate.ready) requestSwitch(vm.partner);
    } else {
      dispatch({ type: CMD.UNREADY, pid: vm.local });
    }
  }

  function onKeyDown(e) {
    if (!mounted || !active || e.ctrlKey || e.metaKey || e.altKey) return;
    if (editable(e.target)) return;
    const k = e.key;
    if (k === 'Escape') {
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      if (!e.repeat) escape();
      return;
    }
    purgeStack();
    if (stack.length) {             // 弹层（牌堆查看、卡牌详情）打开时，游戏快捷键不响应（玩法系统/坑.md #7）
      if (k === 'Tab') e.preventDefault();
      return;
    }
    if (k === 'Tab') {
      e.preventDefault();
      if (!e.repeat) requestSwitch(vm.partner);
      return;
    }
    if (e.code === 'KeyE' || k === 'e' || k === 'E') {
      e.preventDefault();
      if (!e.repeat) endTurnKey();
    }
  }

  /** 右键空白 = 取消（冒泡阶段：右键牌 / 单位已被 cards / stage 处理并 preventDefault 或 stopPropagation）。 */
  function onContextMenu(e) {
    if (!mounted || !active || editable(e.target)) return;
    if (e.defaultPrevented) return;
    e.preventDefault();             // 战斗画面里不出浏览器菜单
    escape();
  }

  /** 按钮按下不拿焦点（之后的 Space / Enter 不会再"点"它，UI设计/坑.md #35）；视图模块各自也做了，这里兜底。 */
  function onMouseDown(e) {
    const t = e.target;
    if (t && t.closest && t.closest('button') && !editable(t)) e.preventDefault();
  }

  function listen(target, type, fn, capture) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, capture);
    offs.push(() => target.removeEventListener(type, fn, capture));
  }

  /* ======================================================================
   * 对外
   * ====================================================================== */

  function mount() {
    if (mounted) return;
    root.appendChild(stageEl);
    ctx.tokens = readTokens(doc);          // 动效令牌只在这里读一次（各模块只取值）
    writeMoK(doc && doc.documentElement, vm.speed);   // UI 动效统一：DOM 过渡统一乘 --mo-k（= 1 / 演出倍率）
    for (const v of views) v.mount(ctx);   // stage → hud → cards → fx
    mounted = true;
    refit();
    listen(win, 'resize', refit, false);
    listen(win, 'keydown', onKeyDown, true);
    listen(win, 'contextmenu', onContextMenu, false);
    listen(stageEl, 'mousedown', onMouseDown, true);
    listen(doc, 'visibilitychange', onVisibility, false);
  }

  /** 开第一场（之后的重开走 restart / UI.RESTART）。 */
  function start(c) {
    if (!mounted) mount();
    startBattle(c);
  }

  function setSpeed(x) {
    vm.speed = speedOf(x);
    writeMoK(doc && doc.documentElement, vm.speed);
    updateAll();
  }

  /** 队列播完、没有延后的输入，且特效尾巴、手牌入场这类不占节拍的 DOM 动画也播完（截图 / 断言 getAnimations 为空前用）。 */
  function idle() {
    return waitIdle().then(() => {
      const fx = views.find((v) => typeof v.idle === 'function');
      return fx ? fx.idle() : undefined;
    }).then(() => {
      // 只等还在跑的动画（fill 保持住的已结束动画 finished 已经 resolve，不会卡住）
      const list = doc && typeof doc.getAnimations === 'function' ? doc.getAnimations() : [];
      const running = list.filter((a) => a.playState === 'running');
      return running.length ? Promise.all(running.map((a) => a.finished.catch(() => {}))).then(() => undefined) : undefined;
    });
  }

  function writes() {
    let n = 0;
    for (const v of views) n += (v.stats && v.stats.writes) | 0;
    return n;
  }

  function destroy() {
    for (const off of offs.splice(0)) off();
    gen++;
    queue.length = 0; deferred.length = 0;
    if (visRes) { const r = visRes; visP = null; visRes = null; r(); }   // 等"可见"的旧链放行（gen 已作废，回来就退出）
    if (guard && guard.t) { clearTimeout(guard.t); guard.t = 0; }
    for (let i = views.length - 1; i >= 0; i--) { try { views[i].destroy(); } catch (e) { report('destroy', e); } }
    if (stageEl.parentNode) stageEl.parentNode.removeChild(stageEl);
    mounted = false;
  }

  /** 测试接口（契约 §11；main.js 挂到 window.__ts）。返回值都是副本，测试改了也不影响游戏。 */
  function testApi() {
    return {
      state: () => cloneJ(channel.state()),
      shown: () => cloneJ(shown),
      vm: () => cloneJ({
        local: vm.local, partner: vm.partner, mode: vm.mode, prep: vm.prep, aim: vm.aim, hover: vm.hover,
        pending: vm.pending, queued: vm.queued, busy: vm.busy, speed: vm.speed, rev: vm.rev, state: vm.state,
      }),
      log: () => cloneJ(log),
      events: () => cloneJ(evlog),
      config: () => cloneJ(cfg),
      checksum: () => (channel.state() ? core.checksum(channel.state()) : null),
      version: () => core.VERSION || null,
      dispatch: (cmd) => dispatch(cmd),
      emit: (type, payload) => emit(type, payload),
      switchTo: (pid) => requestSwitch(pid),
      speed: (x) => { if (x !== undefined) setSpeed(x); return vm.speed; },
      idle,
      writes,
      restart: (o) => requestRestart(Object.assign({}, cfg || {}, o || {})),
      /** 用本场的配置 + 已接受的指令序列在新的状态上重算一遍，比对 checksum（确定性自查）。 */
      replayCheck: () => {
        const r = core.createBattle(cloneJ(cfg));
        const replayEvents = r.events.slice();
        for (const c of log) replayEvents.push(...core.apply(r.state, cloneJ(c)).events);
        const a = core.checksum(r.state), b = core.checksum(channel.state());
        const eventsOk = JSON.stringify(replayEvents) === JSON.stringify(evlog);
        return { ok: a === b && eventsOk, stateOk: a === b, eventsOk, replay: a, live: b, cmds: log.length };
      },
    };
  }

  return {
    mount, start, destroy, idle, testApi, setSpeed, writes,
    /** 读档接着打：resume(配置, 已接受的指令) → 重放条数（见 resumeBattle）。 */
    resume: (c, cmds) => resumeBattle(c, cmds),
    /** 每接受一条规则指令时回调 fn(指令副本)（局内存档用；不要在里面 dispatch）。 */
    onCommand: (fn) => { cmdHooks.push(fn); },
    dispatch, emit, on,
    restart: (o) => requestRestart(Object.assign({}, cfg || {}, o || {})),
    switchTo: requestSwitch,
    onStart: (fn) => { startHooks.push(fn); },
    /** 队列播完、没有延后输入时回调（调试面板刷新信息用；不要在里面 dispatch 造成循环）。 */
    onIdle: (fn) => { idleHooks.push(fn); },
    /** 局内流程切走 / 切回战斗时调用：false 时 Tab / E / Esc / 右键都交给局内界面（主流程 · 第一幕闭环）。 */
    setActive: (on) => { active = !!on; },
    /** 局域网 / 热座切换（开战前调；联机岗 2026-11-21）：mode = 'lan' 时 local = 本机座位，不再响应 Tab 切人、E 不自动切搭档。 */
    setMode: (m, local) => { mode = m === 'lan' ? 'lan' : 'hotseat'; vm.mode = mode; if (mode === 'lan' && (local === 'p1' || local === 'p2')) lanLocal = local; if (shown) { setLocal(mode === 'lan' ? lanLocal : vm.local); updateAll(); } },
    config: () => cloneJ(cfg),
    vm: () => vm,
    views: views.slice(),
    ctx,
    toDesign,
  };
}

function speedOf(x) {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

const seenErr = new Set();
/** 运行错误：控制台 + window.__errors（同一条只记一次，最多 100 条）。 */
function defaultReport(where, e) {
  const msg = where + ': ' + (e && e.message ? e.message : String(e));
  console.error('[controller] ' + msg, e);
  const errs = globalThis.__errors;
  if (Array.isArray(errs) && !seenErr.has(msg) && errs.length < 100) { seenErr.add(msg); errs.push(msg); }
}
