/* 局域网联机 · 战斗指令通道（实现 src/battle/contracts.js §8 Channel；控制器、视图、core 都不用改）。
 * 主机权威：主机这端持有真状态，收到指令（本机的或客户端的）→ core.apply → 编号广播 {k:'bcmd', bid, seq, cmd, sum}；
 * 客户端不预执行：只发意图，收到编号指令后按 seq 同序 core.apply 重算，比对 checksum，对不上（或缺号、重连）就请求整份状态 bsync。
 * "预备中"（选中 / 瞄准的牌与目标）走 bpres，10 Hz 限频，不进规则、不进日志。
 * bid = 第几场战斗（主机递增），旧战斗迟到的报文直接丢弃。 */

const PRES_MS = 100;   // presence 限频（10 Hz）

function hub() {
  const fns = { commit: [], reject: [], sync: [], presence: [] };
  const call = (k, args) => { for (const f of fns[k].slice()) f(...args); };
  return {
    fns, call,
    onCommit(fn) { fns.commit.push(fn); },
    onReject(fn) { fns.reject.push(fn); },
    onSync(fn) { fns.sync.push(fn); },
    onPresence(fn) { fns.presence.push(fn); },
  };
}

/** presence 限频：最后一次的值在 100ms 后发出（尾沿），期间的变化合并。 */
function throttle(fn, ms, timers) {
  let t = 0, last = null, at = 0;
  return (v) => {
    last = v;
    const now = timers.now();
    if (!t && now - at >= ms) { at = now; fn(last); return; }
    if (!t) t = timers.set(() => { t = 0; at = timers.now(); fn(last); }, Math.max(0, ms - (now - at)));
  };
}
const defaultTimers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t), now: () => (globalThis.performance ? globalThis.performance.now() : Date.now()) };

/**
 * 主机端通道。
 * @param {Object} o
 * @param {Object} o.core     规则核心
 * @param {number} o.bid      第几场
 * @param {string} o.pid      主机座位（'p1'）
 * @param {(m: Object) => void} o.send   发给客户端
 * @param {Object} [o.timers]
 */
export function createHostBattle(o) {
  const core = o.core, bid = o.bid, me = o.pid || 'p1', guest = me === 'p1' ? 'p2' : 'p1';
  const H = hub();
  let S = null, seq = 0, cfg = null;
  const T = o.timers || defaultTimers;
  const pres = throttle((p) => o.send({ k: 'bpres', bid, pid: p.pid, prep: p.prep }), PRES_MS, T);

  function commit(cmd, r) {
    seq++;
    o.send({ k: 'bcmd', bid, seq, cmd, sum: core.checksum(S) });
    H.call('commit', [seq, cmd, r.events]);
  }

  const api = Object.assign(H, {
    kind: 'lan-host', bid, solo: false,
    start(config) { cfg = JSON.parse(JSON.stringify(config)); const r = core.createBattle(cfg); S = r.state; seq = 0; return r.events; },
    state() { return S; },
    seq() { return seq; },
    config() { return cfg; },
    /** 本机（主机玩家）的指令：只能替自己的座位下。 */
    send(cmd) {
      if (!S) { H.call('reject', [cmd, 'phase', cmd && cmd.cid]); return { ok: false, reason: 'phase' }; }
      // 只能替自己的座位下；转为单人继续后（solo）一人操控两名角色
      if (!cmd || (cmd.pid !== me && !api.solo)) { H.call('reject', [cmd, 'badCmd', cmd && cmd.cid]); return { ok: false, reason: 'badCmd' }; }
      const r = core.apply(S, cmd);
      if (r.ok) commit(cmd, r); else H.call('reject', [cmd, r.reason, cmd.cid]);
      return { ok: r.ok, reason: r.reason };
    },
    /** 客户端发来的报文。 */
    receive(m) {
      if (!m || m.bid !== bid) return;
      if (m.k === 'bcmd') {
        const cmd = m.cmd;
        if (!S) { o.send({ k: 'brej', bid, reason: 'phase', cid: cmd.cid, cmd }); return; }
        if (cmd.pid !== guest) { o.send({ k: 'brej', bid, reason: 'badCmd', cid: cmd.cid, cmd }); return; }   // 冒名：pid 必须是这条连接绑定的座位
        const r = core.apply(S, cmd);
        if (r.ok) commit(cmd, r); else o.send({ k: 'brej', bid, reason: r.reason, cid: cmd.cid, cmd });
      } else if (m.k === 'bsyncReq') o.send(api.snapshot());
      else if (m.k === 'bpres') { if (m.pid === guest) H.call('presence', [{ pid: m.pid, prep: m.prep }]); }
    },
    snapshot() { return { k: 'bsync', bid, seq, state: S ? core.load(core.serialize(S)) : {} }; },
    sendPresence(p) { if (p && p.pid === me) pres(p); },
  });
  return api;
}

/**
 * 客户端通道：不预执行；收到主机编号指令后同序重算并对账。
 * @param {Object} o  同上；o.pid = 客户端座位（'p2'）；o.onDesync(why)：要整份同步时回调（计数 / 日志）
 */
export function createClientBattle(o) {
  const core = o.core, bid = o.bid, me = o.pid || 'p2';
  const H = hub();
  let S = null, seq = 0, waitSync = false;
  const T = o.timers || defaultTimers;
  const pres = throttle((p) => o.send({ k: 'bpres', bid, pid: p.pid, prep: p.prep }), PRES_MS, T);
  const resync = (why) => { if (waitSync) return; waitSync = true; if (o.onDesync) o.onDesync(why); o.send({ k: 'bsyncReq', bid }); };

  return Object.assign(H, {
    kind: 'lan-client', bid,
    start(config) { const r = core.createBattle(JSON.parse(JSON.stringify(config))); S = r.state; seq = 0; return r.events; },
    state() { return S; },
    seq() { return seq; },
    /** 只发意图（结果等主机回包）；返回 undefined = 控制器按"等回包"处理。 */
    send(cmd) {
      if (!cmd || cmd.pid !== me) { H.call('reject', [cmd, 'badCmd', cmd && cmd.cid]); return { ok: false, reason: 'badCmd' }; }
      o.send({ k: 'bcmd', bid, cmd });
      return undefined;
    },
    receive(m) {
      if (!m || m.bid !== bid) return;
      if (m.k === 'bcmd' && m.seq != null) {
        if (!S || waitSync) return;
        if (m.seq <= seq) return;                         // 重复
        if (m.seq !== seq + 1) { resync('gap'); return; } // 缺号
        const r = core.apply(S, m.cmd);
        if (!r.ok) { resync('reject:' + r.reason); return; }
        seq = m.seq;
        H.call('commit', [seq, m.cmd, r.events]);
        if (core.checksum(S) !== m.sum) resync('sum');
      } else if (m.k === 'brej') H.call('reject', [m.cmd || null, m.reason, m.cid]);
      else if (m.k === 'bsync') {
        S = core.load(core.serialize(m.state)); seq = m.seq; waitSync = false;
        H.call('sync', [seq, S]);
      } else if (m.k === 'bpres') { if (m.pid !== me) H.call('presence', [{ pid: m.pid, prep: m.prep }]); }
    },
    requestSync() { resync('manual'); },
    sendPresence(p) { if (p && p.pid === me) pres(p); },
  });
}

/**
 * 可切换的通道（控制器只认一个 channel：单人用 LocalChannel，局域网每场换成主机 / 客户端通道）。
 * 控制器在构造时注册的回调挂在这里；use(inner) 后只转发当前 inner 的回调（旧通道迟到的回调丢弃）。
 */
export function createMuxChannel(initial) {
  const H = hub();
  let cur = null;
  const seen = new WeakSet();
  function use(inner) {
    cur = inner;
    if (!seen.has(inner)) {
      seen.add(inner);
      inner.onCommit((...a) => { if (cur === inner) H.call('commit', a); });
      inner.onReject((...a) => { if (cur === inner) H.call('reject', a); });
      inner.onSync((...a) => { if (cur === inner) H.call('sync', a); });
      inner.onPresence((...a) => { if (cur === inner) H.call('presence', a); });
    }
    return inner;
  }
  use(initial);
  // kind 要现取：不能用 Object.assign 抄 getter（会被求值成死值，性能工程/坑.md #61）
  Object.defineProperty(H, 'kind', { get: () => cur.kind, enumerable: true });
  return Object.assign(H, {
    use,
    inner: () => cur,
    start: (c) => cur.start(c),
    state: () => cur.state(),
    seq: () => cur.seq(),
    send: (cmd) => cur.send(cmd),
    sendPresence: (p) => cur.sendPresence(p),
  });
}
