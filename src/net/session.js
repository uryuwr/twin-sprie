/* 局域网联机 · 会话（主机 / 客户端；不碰 DOM、不碰 WebSocket：只认一个 link {send(m), on(fn)}，node 单测用内存 link 驱动）。
 * 设计文档 doc/twin-spire/design/局域网联机_v1.md §3–§6。
 *
 * 主机（1P）：持有权威的 run 与战斗状态。
 *   大厅：两人选角（不能重复）→ 主机点出发 → newRun(mode 'net') → 整份快照 rsnap。
 *   局内：自己的意图直接 applyRunCmd（by = 'p1'）；客户端的意图 rcmd → applyRunCmd（by = 'p2'，冒名 / 越权拒绝 rrej）；
 *         接受后 seq + 1，广播 {rcmd, seq, cmd, sum}；分歧（地图 / 事件投票不一致）5 秒后主机自己发 mapWheel / evWheel。
 *   战斗：startBattle(cfg) → bstart 广播 → 返回主机战斗通道（battle_channel.js）。
 *   断线重连：搭档回来就补发 lobby 或 rsnap（+ 进行中的战斗 bstart + bsync）。每条指令之后存档（主机存整份，客户端存副本；防 SL v1：读档回到同一步）。
 *   重打本局：一方 rstAsk → 另一方 rstAns 同意才执行；主机 RST_MS 内没等到回应就发 rstCancel{why: 'timeout'}。
 * 客户端（2P）：只发意图；收到编号指令按 seq 同序 applyRunCmd，比对稳定校验和；缺号 / 对不上就 rsyncReq，主机回整份 rsnap。 */
import * as flow from '../run/flow.js';
import { applyRunCmd, pendingSplit, unlane, pendingRestart, RST_MS } from '../run/commands.js';
import { initStory } from '../story/gate.js';
import { charOpen } from '../run/core_adapter.js';
import { cloneRun, runSum } from './protocol.js';
import { createHostBattle, createClientBattle } from './battle_channel.js';
import { testRunSeed } from '../run/test_seed.js';

/** 分歧窗口：两人投票不一致后多久由星盘裁决（局内流程 §1.6：5 秒改票）。 */
export const SPLIT_MS = 5000;
const PRES_MS = 100;
const NOFX = { toast() {}, gain() {} };
const defaultTimers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t), now: () => Date.now() };

function emitter() {
  const ls = new Map();
  return {
    on(type, fn) { if (!ls.has(type)) ls.set(type, []); ls.get(type).push(fn); return () => { const a = ls.get(type); const i = a ? a.indexOf(fn) : -1; if (i >= 0) a.splice(i, 1); }; },
    emit(type, data) { const a = ls.get(type); if (a) for (const f of a.slice()) { try { f(data); } catch (e) { if (globalThis.console) console.error('[net] ' + type, e); } } },
  };
}
function throttler(fn, ms, T) {
  let t = 0, last = null, at = -1e9;
  return (v) => {
    last = v;
    const now = T.now();
    if (!t && now - at >= ms) { at = now; fn(last); return; }
    if (!t) t = T.set(() => { t = 0; at = T.now(); fn(last); }, Math.max(0, ms - (now - at)));
  };
}

/** 战果（主机按自己的战斗真状态算，客户端点"领取奖励"时也用它）：与 battle_bridge 的口径一致。 */
export function battleResult(S, cfg) {
  if (!S || (S.phase !== 'won' && S.phase !== 'lost')) return null;
  const hp = {}, down = {};
  for (const pid of ['p1', 'p2']) { const p = S.players[pid]; hp[pid] = p ? Math.max(0, p.hp) : 0; down[pid] = !!(p && (p.down || p.hp <= 0)); }
  const out = { won: S.phase === 'won', hp, down, passed: Object.assign({}, (cfg && cfg.hp) || {}), turns: S.turn };
  if (S.players.p1 && Array.isArray(S.players.p1.items)) out.items = { p1: S.players.p1.items.slice(), p2: (S.players.p2.items || []).slice() };   // v1.8 星露：用掉的写回 run
  return out;
}

/* ======================================================================
 * 主机
 * ====================================================================== */
/**
 * @param {Object} o
 * @param {Object} o.link      {send(m), on(fn)}：已接到中继（room / peer / err 由中继发，其余是客户端转来的）
 * @param {Object} o.core      规则核心
 * @param {Object} [o.fx]      执行局内指令时的界面反馈 {toast, gain}
 * @param {Object} [o.timers]  {set, clear, now}
 * @param {() => number} [o.seed]   新局种子（缺省随机；单测注入）
 * @param {(run: Object, role: string) => void} [o.save]   回到地图时存档
 */
export function createHostSession(o) {
  const E = emitter(), T = o.timers || defaultTimers, core = o.core;
  const S = {
    role: 'host', pid: 'p1', partner: 'p2', code: '', token: '', peer: false, everPeer: false,
    lobby: { chars: { p1: null, p2: null } }, run: null, seq: 0, bid: 0, battle: null, splitT: 0, splitAt: 0, rstT: 0, partnerPres: null, desyncs: 0,
  };
  let fx = o.fx || NOFX;
  const send = (m) => o.link.send(m);
  const pres = throttler((p) => send({ k: 'pres', pid: 'p1', p }), PRES_MS, T);

  function sendWorld() {
    if (!S.run) { send({ k: 'lobby', lobby: S.lobby }); return; }
    send({ k: 'rsnap', seq: S.seq, run: S.run });
    if (S.battle && S.battle.state() && S.run.step && S.run.step.t === 'battle') {   // 只补发进行中的那一场（打完的旧战斗不补：客户端会把它当成下一场开）
      send({ k: 'bstart', bid: S.bid, config: S.battle.config(), re: true });
      send(S.battle.snapshot());
    }
  }

  function lobbyPick(pid, ch) {
    const L = S.lobby, o2 = pid === 'p1' ? 'p2' : 'p1';
    if (S.run) return '已经出发了';
    if (ch != null && !charOpen(ch)) return '这个角色还没解锁';
    if (ch != null && L.chars[o2] === ch) return '两人不能选同一个角色';
    L.chars[pid] = L.chars[pid] === ch ? null : ch;
    send({ k: 'lobby', lobby: L });
    E.emit('lobby', L);
    return '';
  }

  function afterCmd() {
    const k = pendingSplit(S.run);
    if (k && !S.splitT) {
      S.splitAt = T.now() + SPLIT_MS;
      S.splitT = T.set(() => {
        S.splitT = 0; S.splitAt = 0;
        const k2 = pendingSplit(S.run);
        if (k2) apply({ t: k2 === 'map' ? 'mapWheel' : k2 === 'story' ? 'storyWheel' : 'evWheel', pid: 'host' }, 'host');   // 剧情选择支分歧 → storyWheel（剧情演出岗 2026-11-21）
      }, SPLIT_MS);
    } else if (!k && S.splitT) { T.clear(S.splitT); S.splitT = 0; S.splitAt = 0; }
    // 重打本局的请求：RST_MS 内搭档没回应 → 主机发 rstCancel 取消
    const rr = pendingRestart(S.run);
    if (rr && !S.rstT) S.rstT = T.set(() => { S.rstT = 0; if (pendingRestart(S.run)) apply({ t: 'rstCancel', pid: 'host', why: 'timeout' }, 'host'); }, RST_MS);
    else if (!rr && S.rstT) { T.clear(S.rstT); S.rstT = 0; }
    if (S.run && o.save) o.save(S.run, 'host');   // 防 SL v1：每条指令之后都存（读档回到同一步；旧口径只在两人都回到地图时存）
  }

  /** 执行一条局内指令（by = 来源座位 'p1' | 'p2' | 'host'）。 */
  function apply(cmd, by) {
    if (!S.run) return { ok: false, reason: '还没开局' };
    let c = cmd;
    if (c && c.t === 'battleEnd' && by !== 'host') {
      const res = S.battle ? battleResult(S.battle.state(), S.battle.config()) : null;
      if (!res) return reject({ ok: false, reason: '战斗还没结束' }, by, c);
      c = { t: 'battleEnd', pid: 'host', res };
      by = 'host';
    }
    const r = applyRunCmd(S.run, c, fx, { by });
    if (!r.ok) return reject(r, by, c);
    S.seq++;
    send({ k: 'rcmd', seq: S.seq, cmd: c, sum: runSum(S.run) });
    afterCmd();
    E.emit('run', { why: 'cmd', cmd: c, by });
    return r;
  }
  function reject(r, by, c) {
    if (by === S.partner) send({ k: 'rrej', reason: r.reason, cid: c && c.cid, t: c && c.t });
    else E.emit('reject', { reason: r.reason, cmd: c });
    return r;
  }

  o.link.on((m) => {
    switch (m.k) {
      case 'room': S.code = m.code; S.token = m.token; E.emit('room', { code: m.code, token: m.token }); break;
      case 'peer':
        if (m.who !== 'guest') break;
        S.peer = m.on;
        if (m.on) { S.everPeer = true; sendWorld(); }
        else if (!S.run && S.lobby.chars.p2) { S.lobby.chars.p2 = null; E.emit('lobby', S.lobby); }   // 大厅里搭档走了：座位清空
        E.emit('peer', { on: m.on, bye: !!m.bye });
        break;
      case 'err': E.emit('error', m); break;
      case 'lcmd': {
        if (m.cmd.t === 'pickChar') { const why = lobbyPick('p2', m.cmd.ch == null ? null : String(m.cmd.ch)); if (why) send({ k: 'rrej', reason: why }); }
        break;
      }
      case 'rcmd': { const c = Object.assign({}, m.cmd); apply(c, S.partner); break; }
      case 'rsyncReq': S.desyncs++; if (S.run) send({ k: 'rsnap', seq: S.seq, run: S.run }); E.emit('desync', { n: S.desyncs }); break;
      case 'pres': if (m.pid === S.partner) { S.partnerPres = m.p; E.emit('pres', m.p); } break;
      case 'bcmd': case 'bsyncReq': case 'bpres': if (S.battle) S.battle.receive(m); break;
      default: break;
    }
  });

  // role / pid / run 用 defineProperty 现取（Object.assign 会把 getter 求值成死值，性能工程/坑.md #61）
  Object.defineProperties(E, { role: { value: 'host', enumerable: true }, pid: { value: 'p1', enumerable: true }, run: { get: () => S.run, enumerable: true } });
  return Object.assign(E, {
    S,
    setFx(f) { fx = f || NOFX; },
    lobbyPick: (ch) => lobbyPick('p1', ch),
    /** 出发：两人都选好角色 → 开局并下发快照。 */
    startRun(opts) {   // opts.asc：主机在局域网选角页选的进阶（局外成长岗 2026-11-21）
      const L = S.lobby;
      if (!L.chars.p1 || !L.chars.p2) return '两个人都要选好角色';
      if (!S.peer) return '搭档还没连上';
      const seed = o.seed ? o.seed() : testRunSeed() || 1 + Math.floor(Math.random() * 999999);   // ?runseed=N：测试固定种子（src/run/test_seed.js）
      S.run = cloneRun(initStory(flow.newRun(seed, { p1: L.chars.p1, p2: L.chars.p2 }, 'net', opts)));   // 真入口开局：带剧情（src/story/gate.js initStory）
      S.seq = 0;
      if (o.save) o.save(S.run, 'host');
      send({ k: 'rsnap', seq: 0, run: S.run });
      E.emit('run', { why: 'start' });
      return '';
    },
    /** 读局域网存档继续（主机）：回到存档时的同一步（防 SL v1）；没定下来的东西作废——屏障（两人重新点"继续"）、地图 / 事件投票、商店报价、重打请求。 */
    resumeRun(run) {
      Object.assign(run, { mode: 'net', mv: null, rst: null });
      const st = run.step;
      if (st && typeof st === 'object') {
        if (st.bar) st.bar = null;
        if (st.offers) st.offers = [];
        if (st.t === 'event' && st.phase === 'choose') { st.votes = null; st.split = false; st.secret = null; }
      }
      S.run = cloneRun(run);
      if (o.save) o.save(S.run, 'host');
      S.lobby.chars = { p1: run.P.p1.ch, p2: run.P.p2.ch };
      S.seq = 0;
      if (S.peer) send({ k: 'rsnap', seq: 0, run: S.run });
      E.emit('run', { why: 'start' });
    },
    cmd: (c) => apply(Object.assign({}, c, { pid: c.pid === 'host' ? 'host' : 'p1' }), c.pid === 'host' ? 'host' : 'p1'),
    /** 主动下发整份局内快照（测试 / 调试：主机直接改了 run 之后让客户端追上；不计对账失败）。 */
    resync() { if (S.run && S.peer) send({ k: 'rsnap', seq: S.seq, run: S.run }); },
    /** 开一场战斗（主机的 app 进战斗步骤时调）：返回主机战斗通道（交给控制器的可切换通道），并广播开战配置。 */
    startBattle(cfg, speed) {
      S.bid++;
      S.battle = createHostBattle({ core, bid: S.bid, pid: 'p1', send, timers: T });
      send({ k: 'bstart', bid: S.bid, config: cfg, speed: speed == null ? 1 : speed });
      return S.battle;
    },
    battleResult: () => (S.battle ? battleResult(S.battle.state(), S.battle.config()) : null),
    presence: (p) => pres(p),
    nudge: () => send({ k: 'pres', pid: 'p1', p: { nudge: true } }),
    /** 主机点了"回到主页"（app_net.goHome 随后断开连接、不发 bye）：告诉搭档，停掉主机的裁决 / 超时计时器。 */
    homeNotice() { if (S.splitT) { T.clear(S.splitT); S.splitT = 0; } if (S.rstT) { T.clear(S.rstT); S.rstT = 0; } send({ k: 'pres', pid: 'p1', p: { home: true } }); },
    splitLeft: () => (S.splitAt ? Math.max(0, S.splitAt - T.now()) : 0),
    /** 搭档回不来：这一局转为单人双控继续（单人本来就是一人操控两名角色，规则不变）。 */
    toSingle() {
      if (!S.run) return null;
      if (S.splitT) { T.clear(S.splitT); S.splitT = 0; }
      if (S.rstT) { T.clear(S.rstT); S.rstT = 0; }
      S.run.rst = null;   // 没人能确认了：重打请求作废（转为单人后要重打就在设置里再点一次）
      unlane(S.run);   // 两人各自车道里的选牌排回共享队列（单人双控依次走）
      S.run.mode = 'single'; S.run.mv = null;
      if (S.run.step && S.run.step.bar) S.run.step.bar = null;
      send({ k: 'bye' });
      return S.run;
    },
    leave() { if (S.splitT) T.clear(S.splitT); if (S.rstT) T.clear(S.rstT); send({ k: 'bye' }); },
  });
}

/* ======================================================================
 * 客户端
 * ====================================================================== */
export function createClientSession(o) {
  const E = emitter(), T = o.timers || defaultTimers, core = o.core;
  const S = {
    role: 'client', pid: 'p2', partner: 'p1', code: '', token: '', host: false,
    lobby: { chars: { p1: null, p2: null } }, run: null, seq: 0, battle: null, bid: 0, pendingCfg: null, pendingSync: null,
    partnerPres: null, waitSnap: false, desyncs: 0, cid: 0, splitSeen: 0,
  };
  let fx = o.fx || NOFX;
  const send = (m) => o.link.send(m);
  const pres = throttler((p) => send({ k: 'pres', pid: 'p2', p }), PRES_MS, T);
  const askSnap = (why) => { if (S.waitSnap) return; S.waitSnap = true; S.desyncs++; send({ k: 'rsyncReq' }); E.emit('desync', { why, n: S.desyncs }); };

  o.link.on((m) => {
    switch (m.k) {
      case 'joined': S.code = m.code; S.token = m.token; S.host = !!m.host; E.emit('joined', { code: m.code, token: m.token, host: S.host }); break;
      case 'peer': if (m.who === 'host') { S.host = m.on; E.emit('peer', { on: m.on }); } break;
      case 'err': E.emit('error', m); break;
      case 'lobby': S.lobby = m.lobby; E.emit('lobby', m.lobby); break;
      case 'rsnap': {
        const fresh = !S.run;
        S.run = m.run; S.seq = m.seq; S.waitSnap = false;
        // 客机离线时可能错过线索、坦白或首领胜利指令，从主机快照补记已取得的局外进度。
        const flags = S.run.flags;
        if (flags && (flags.rinClues || flags.rinTruth || flags.rinBossWin)) flow.rememberRin(S.run);
        if (o.save) o.save(S.run, 'client');
        E.emit('run', { why: fresh ? 'start' : 'snap' });
        break;
      }
      case 'rcmd': {
        if (m.seq == null || !S.run || S.waitSnap) break;
        if (m.seq <= S.seq) break;
        if (m.seq !== S.seq + 1) { askSnap('gap'); break; }
        const r = applyRunCmd(S.run, m.cmd, fx);
        S.seq = m.seq;
        if (!r.ok || runSum(S.run) !== m.sum) { askSnap(r.ok ? 'sum' : 'reject:' + r.reason); break; }
        if (pendingSplit(S.run)) { if (!S.splitSeen) S.splitSeen = T.now(); } else S.splitSeen = 0;
        if (o.save) o.save(S.run, 'client');
        E.emit('run', { why: 'cmd', cmd: m.cmd });
        break;
      }
      case 'rrej': E.emit('reject', { reason: m.reason, cid: m.cid, t: m.t }); break;
      case 'pres': if (m.pid === S.partner) { S.partnerPres = m.p; E.emit('pres', m.p); } break;
      case 'bstart': {
        S.bid = m.bid;
        S.battle = createClientBattle({ core, bid: m.bid, pid: 'p2', send, timers: T, onDesync: (why) => { S.desyncs++; E.emit('desync', { why: 'battle:' + why, n: S.desyncs }); } });
        S.pendingCfg = { bid: m.bid, config: m.config, speed: m.speed, re: !!m.re };
        S.pendingSync = null;
        E.emit('bstart', S.pendingCfg);
        break;
      }
      case 'bsync':
        if (S.battle && m.bid === S.bid) { if (S.battle.state()) S.battle.receive(m); else S.pendingSync = m; }
        break;
      case 'bcmd': case 'brej': case 'bpres': if (S.battle && m.bid === S.bid) S.battle.receive(m); break;
      default: break;
    }
  });

  // role / pid / run 用 defineProperty 现取（Object.assign 会把 getter 求值成死值，性能工程/坑.md #61）
  Object.defineProperties(E, { role: { value: 'client', enumerable: true }, pid: { value: 'p2', enumerable: true }, run: { get: () => S.run, enumerable: true } });
  return Object.assign(E, {
    S,
    setFx(f) { fx = f || NOFX; },
    lobbyPick: (ch) => { send({ k: 'lcmd', cmd: { t: 'pickChar', ch } }); return ''; },
    startRun: () => '只有主机能点出发',
    cmd(c) {
      if (!S.run) return { ok: false, reason: '还没开局' };
      send({ k: 'rcmd', cmd: Object.assign({}, c, { pid: 'p2', cid: ++S.cid }) });
      return { ok: null, reason: '' };
    },
    /** 客户端进战斗步骤：拿主机发来的开战配置（还没到就返回 null，等 bstart 事件）。 */
    takeBattle() {
      const p = S.pendingCfg;
      if (!p || !S.battle) return null;
      S.pendingCfg = null;   // 一份开战配置只用一次：下一场要等主机新的 bstart（否则第二场会开成上一场：主机先广播出发的 rcmd、后发 bstart，测试开发岗 autoplay 报）
      return { bid: p.bid, config: p.config, speed: p.speed, channel: S.battle };
    },
    /** 控制器已用 takeBattle 的配置开局：补上进行中战斗的整份状态（重连时）。 */
    battleStarted() { if (S.pendingSync && S.battle) { const m = S.pendingSync; S.pendingSync = null; S.battle.receive(m); } },
    presence: (p) => pres(p),
    nudge: () => send({ k: 'pres', pid: 'p2', p: { nudge: true } }),
    splitLeft: () => (S.splitSeen ? Math.max(0, S.splitSeen + 5000 - T.now()) : 0),
    leave() { send({ k: 'bye' }); },
  });
}
