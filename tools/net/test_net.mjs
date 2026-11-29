// 局域网联机纯 Node 自测（不开浏览器、不占槽位，几秒）：node tools/net/test_net.mjs [局数=3]
// 覆盖：协议编解码与校验、中继大厅（建房 / 入座 / 版本不一致 / 房间不存在 / 满员 / 心跳超时 / 主机回来）、
//       主机与客户端两个内存会话互相驱动"第一幕压缩版"（选角 → 物资撞车 → 地图投票含分歧星盘 → 真打每一场战斗（两端同时出牌）
//       → 奖励赠予 → 商店代付 / 合购报价 → 营地 / 事件 / 分头行动 / 宝箱 / 碎片 / 虫洞），每条报文之后两端局内校验和、战斗校验和一致；
//       断线重连（局内、战斗中）、快照重同步（故意改坏客户端状态）、冒名 / 越权拒绝、同指令序列重放确定。
//       每人自己的当前步骤（零碎交互岗 2026-11-21）：奖励 / 离开商队先完成的人先到地图投票、迟到赠予"换成这张"、营地两人同时挑牌（车道）、
//       商店删卡时搭档继续逛、车道里有人挑牌时战斗不开、车道中途断线重连、转为单人时车道排回队列。
// 输出逐条 FAIL，最后一行 PASS|FAIL；有失败退出码 1。
import * as core from '../../src/core/index.js';
import * as flow from '../../src/run/flow.js';
import { applyRunCmd, cmdOwner, actOwner, viewOf, aheadOf, laneOf, onMap, unlane, pendingSplit, RST_MS, pickPair, offersFor } from '../../src/run/commands.js';
import { dialReachSet } from '../../src/run/dial.js';
import { removePrice } from '../../src/run/rules_local.js';
import { rngOf } from '../../src/run/rng.js';
import { battleConfig } from '../../src/run/core_adapter.js';
import { eventById } from '../../src/run/events.js';
import { createRelay } from '../../src/net/relay.js';
import { createHostSession, createClientSession, battleResult } from '../../src/net/session.js';
import { encode, decode, validate, runSum, NET_VERSION, stableStringify, cloneRun } from '../../src/net/protocol.js';
import { HB_VISIBLE, HB_MISS, ROOM_GRACE } from '../../src/net/consts.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
// 局外进度"玩过 1 局"：第 0 层走共享桌面（意向 + 撞车 + 优先星）；首局第 0 层（每人挑自己面前的 2 件）在第 4d 段单独测
globalThis.localStorage.setItem('ts_run_meta_v1', JSON.stringify({ runs: 1 }));
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 400)); } return !!ok; };
if (process.env.SELFCHECK === '1') check('自检：故意失败一条', false);

/* ---------- 假时钟 + 内存网络（中继真逻辑；每个方向先进先出，flush 时按顺序投递） ---------- */
function makeWorld(seed) {
  let t = 1000, s = seed || 7;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const timers = [];
  const T = { now: () => t, set: (f, ms) => { const h = { at: t + ms, f, dead: false }; timers.push(h); return h; }, clear: (h) => { if (h) h.dead = true; } };
  const relay = createRelay({ now: () => t, rand });
  const q = [];
  let bad = 0;
  function link(query) {
    const fns = [];
    const L = { query: Object.assign({}, query), conn: null, up: false, fns, sent: 0 };
    L.open = () => {
      // 服务器关连接：之前已经发出的报文照常送达（err 先到、再断），之后的不再收发
      const conn = { send: (text) => { if (!conn.closed) q.push({ to: L, text, conn }); }, close: () => { conn.closed = true; conn.dead = true; if (L.conn === conn) L.up = false; } };
      L.conn = conn; L.up = true;
      q.push({ server: true, open: true, conn, query: Object.assign({}, L.query) });
    };
    L.drop = () => { const c = L.conn; if (!c) return; c.dead = true; c.closed = true; L.up = false; L.conn = null; q.push({ server: true, close: true, conn: c }); };
    L.send = (m) => { if (!L.up || !L.conn) return; L.sent++; q.push({ server: true, conn: L.conn, text: encode(m) }); };
    L.on = (fn) => fns.push(fn);
    return L;
  }
  function flush(max) {
    let n = 0;
    while (q.length && n++ < (max || 100000)) {
      const e = q.shift();
      if (e.server) {
        if (e.open) relay.open(e.conn, e.query);
        else if (e.close) relay.close(e.conn);
        else if (!e.conn.closed) relay.message(e.conn, e.text);
      } else {
        if (e.to.conn !== e.conn) continue;
        const m = decode(e.text);
        if (!m) { bad++; continue; }
        if (m.k === 'room' || m.k === 'joined') { e.to.query.room = m.code; e.to.query.token = m.token; }
        for (const f of e.to.fns.slice()) f(m);
      }
      afterEach && afterEach();
    }
  }
  let afterEach = null;
  function advance(ms) {
    t += ms;
    for (;;) {
      const due = timers.filter((h) => !h.dead && h.at <= t).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.dead = true; due.f(); flush();
    }
  }
  return { T, relay, link, flush, advance, rand, setAfter: (f) => { afterEach = f; }, bad: () => bad, now: () => t };
}

/* ====================== 1. 协议 ====================== */
{
  const m = { k: 'rcmd', seq: 3, cmd: { t: 'vote', pid: 'p1', node: '1,2' }, sum: 'abcd1234' };
  check('编解码往返', JSON.stringify(decode(encode(m))) === JSON.stringify(m));
  check('坏 JSON 丢弃', decode('{oops') === null);
  check('未知种类丢弃', decode(encode({ k: 'nope' })) === null);
  check('rcmd 缺 t 丢弃', validate({ k: 'rcmd', cmd: {} }) !== '');
  check('bcmd 缺 type 丢弃', validate({ k: 'bcmd', bid: 1, cmd: { pid: 'p1' } }) !== '');
  check('bpres 合法', validate({ k: 'bpres', bid: 1, pid: 'p2', prep: null }) === '');
  check('pres 座位非法丢弃', validate({ k: 'pres', pid: 'p3', p: {} }) !== '');
  check('超长报文丢弃', decode('x'.repeat(5 * 1024 * 1024)) === null);
  check('版本串含规则核心版本', NET_VERSION.startsWith(core.VERSION));
  const a = { b: 1, a: { y: [1, { d: 2, c: 3 }], x: undefined }, plans: { p1: ['x'] } }, b = { a: { y: [1, { c: 3, d: 2 }] }, b: 1, plans: {} };
  check('稳定序列化：键顺序 / undefined 键 / 界面字段不影响', stableStringify(a) === stableStringify(b), [stableStringify(a), stableStringify(b)]);
}

/* ====================== 2. 中继大厅 ====================== */
{
  const W = makeWorld(3);
  const H = W.link({ role: 'host', ver: 'V1' }); const got = { h: [], c: [] };
  H.on((m) => got.h.push(m)); H.open(); W.flush();
  const room = got.h.find((m) => m.k === 'room');
  check('建房得到 4 位房间码', room && /^[2-9A-HJ-NP-Z]{4}$/.test(room.code), room);
  const C = W.link({ role: 'join', ver: 'V2', room: room.code }); C.on((m) => got.c.push(m)); C.open(); W.flush();
  const e1 = got.c.find((m) => m.k === 'err');
  check('版本不一致被拒（带两端版本串）', e1 && e1.code === 'ver' && e1.host === 'V1' && e1.you === 'V2', e1);
  got.c.length = 0;
  const C0 = W.link({ role: 'join', ver: 'V1', room: 'ZZZZ' }); const g0 = []; C0.on((m) => g0.push(m)); C0.open(); W.flush();
  check('房间码不存在被拒', g0.some((m) => m.k === 'err' && m.code === 'noRoom'));
  const C1 = W.link({ role: 'join', ver: 'V1', room: room.code.toLowerCase() }); const g1 = []; C1.on((m) => g1.push(m)); C1.open(); W.flush();
  check('入座成功（房间码不分大小写）', g1.some((m) => m.k === 'joined' && m.seat === 'p2'), g1);
  check('主机收到搭档上线', got.h.some((m) => m.k === 'peer' && m.who === 'guest' && m.on));
  const C2 = W.link({ role: 'join', ver: 'V1', room: room.code }); const g2 = []; C2.on((m) => g2.push(m)); C2.open(); W.flush();
  check('满员被拒', g2.some((m) => m.k === 'err' && m.code === 'full'));
  // 转发
  H.send({ k: 'lobby', lobby: { chars: { p1: 'lutia', p2: null } } }); W.flush();
  check('主机 → 客户端转发', g1.some((m) => m.k === 'lobby'));
  // 心跳超时：客户端 3 个间隔不说话
  H.send({ k: 'hb', iv: HB_VISIBLE }); W.flush();
  W.advance(HB_MISS * HB_VISIBLE + 2500); H.send({ k: 'hb', iv: HB_VISIBLE }); W.flush(); W.relay.sweep(); W.flush();
  check('心跳超时判断线并通知主机', got.h.some((m) => m.k === 'peer' && m.who === 'guest' && m.on === false));
  // 断线后座位保留：别人带不同凭据进不来，本人带凭据可以回来
  const C3 = W.link({ role: 'join', ver: 'V1', room: room.code }); const g3 = []; C3.on((m) => g3.push(m)); C3.open(); W.flush();
  check('搭档刚断线时座位保留', g3.some((m) => m.k === 'err' && m.code === 'full'));
  const back = W.link({ role: 'join', ver: 'V1', room: room.code, token: C1.query.token }); const g4 = []; back.on((m) => g4.push(m)); back.open(); W.flush();
  check('带凭据重连回到原座位', g4.some((m) => m.k === 'joined'), g4);
  // 主机断线 → 客户端收到；主机带凭据回来 → 原房间码
  H.drop(); W.flush();
  check('主机断线通知客户端', g4.some((m) => m.k === 'peer' && m.who === 'host' && m.on === false));
  const H2 = W.link({ role: 'host', ver: 'V1', room: room.code, token: room.token }); const gh2 = []; H2.on((m) => gh2.push(m)); H2.open(); W.flush();
  check('主机带凭据回到原房间码', gh2.some((m) => m.k === 'room' && m.code === room.code), gh2);
  check('客户端收到主机恢复', g4.some((m) => m.k === 'peer' && m.who === 'host' && m.on === true));
  const Hx = W.link({ role: 'host', ver: 'V1', room: room.code, token: 'wrong' }); const ghx = []; Hx.on((m) => ghx.push(m)); Hx.open(); W.flush();
  check('凭据不对不能抢主机', ghx.some((m) => m.k === 'err' && m.code === 'token'));
  H2.drop(); W.flush(); W.advance(ROOM_GRACE + 6000); back.send({ k: 'hb', iv: HB_VISIBLE }); W.flush(); W.relay.sweep(); W.flush();
  check('主机离开超过保留时间关房', !W.relay.room(room.code) && g4.some((m) => m.k === 'err' && m.code === 'hostGone'));
}

/* ====================== 3. 两个会话驱动一局 ====================== */
function battleBot(S, pid) {
  // 贪心：能打就打（先伏星 / 攻击牌指第一个合法目标），打不了就准备；星魂用星魂之助；待弃先弃
  const P = S.players[pid];
  if (S.phase !== 'player' || P.ready) return null;
  const sel = core.selectors;
  if (P.pickDiscard > 0 && P.hand.length) return { type: 'discard', pid, uid: P.hand[0].uid };
  if (P.down) {
    if (!P.soulAidUsed) { const c = { type: 'soulAid', pid, kind: 'guard' }; if (sel.check(S, c).ok) return c; }
    return { type: 'endTurn', pid };
  }
  const mate = S.players[pid === 'p1' ? 'p2' : 'p1'];
  if (mate.down) { const c = { type: 'revive', pid }; if (sel.check(S, c).ok) return c; }
  for (const inst of P.hand) {
    const tg = sel.cardTargets(S, pid, inst.uid);
    let c;
    if (tg.kind === 'trapOwner') { if (!tg.refs.length) continue; c = { type: 'setTrap', pid, uid: inst.uid, owner: tg.refs[tg.refs.length - 1] }; }
    else if (tg.kind === 'enemy' || tg.kind === 'player') { if (!tg.refs.length) continue; c = { type: 'playCard', pid, uid: inst.uid, target: tg.refs[0] }; }
    else c = { type: 'playCard', pid, uid: inst.uid, target: null };
    if (sel.check(S, c).ok) return c;
  }
  return { type: 'endTurn', pid };
}

function playGame(seed, opt) {
  opt = opt || {};
  const W = makeWorld(seed);
  const T = W.T;
  const saves = { host: null, client: null };
  const HL = W.link({ role: 'host', ver: NET_VERSION }), CL = W.link({ role: 'join', ver: NET_VERSION });
  const toasts = { h: [], c: [] };
  const host = createHostSession({ link: HL, core, timers: T, seed: () => seed, fx: { toast: (m) => toasts.h.push(m), gain() {} }, save: (run) => { saves.host = JSON.stringify(run); } });
  const client = createClientSession({ link: CL, core, timers: T, fx: { toast: (m) => toasts.c.push(m), gain() {} }, save: (run) => { saves.client = JSON.stringify(run); } });
  const rejects = { h: [], c: [] };
  host.on('reject', (r) => rejects.h.push(r.reason));
  client.on('reject', (r) => rejects.c.push(r.reason));
  let sumChecks = 0, sumBad = 0, bSumChecks = 0, bSumBad = 0;
  // 每投递一条报文后：两端都没在等快照 / 队列空闲时比对校验和（只在报文队列清空后比对，见 settle）
  const settle = () => {
    W.flush();
    if (host.run && client.run && !client.S.waitSnap) {
      sumChecks++;
      if (host.S.seq === client.S.seq && runSum(host.run) !== runSum(client.run)) { sumBad++; if (sumBad < 3) check('两端局内校验和一致', false, { seq: host.S.seq, t: host.run.step && host.run.step.t }); }
    }
    if (host.S.battle && client.S.battle && client.S.battle.state() && host.S.battle.state() && host.S.battle.seq() === client.S.battle.seq()) {
      bSumChecks++;
      if (core.checksum(host.S.battle.state()) !== core.checksum(client.S.battle.state())) { bSumBad++; if (bSumBad < 3) check('两端战斗校验和一致', false, { seq: host.S.battle.seq() }); }
    }
  };
  HL.open(); W.flush();
  CL.query.room = host.S.code; CL.open(); settle();
  check(`[${seed}] 客户端入座`, !!client.S.code && host.S.peer);

  /* 大厅：同角色被拒 */
  host.lobbyPick('lutia'); settle();
  client.lobbyPick('lutia'); settle();
  check(`[${seed}] 两人不能选同一个角色`, client.S.lobby.chars.p2 === null && rejects.c.includes('两人不能选同一个角色'), client.S.lobby);
  client.lobbyPick('gunner'); settle();
  check(`[${seed}] 客户端看到双方选角`, client.S.lobby.chars.p1 === 'lutia' && client.S.lobby.chars.p2 === 'gunner');
  check(`[${seed}] 客户端不能点出发`, client.startRun() !== '');
  check(`[${seed}] 主机出发`, host.startRun() === '' && (settle(), !!client.run));
  check(`[${seed}] 开局两端一致`, client.run && runSum(client.run) === runSum(host.run));

  // 冒名 / 越权：客户端伪造 p1 的指令（原始报文）→ 主机强制按 p2 处理 → 越权拒绝
  CL.send({ k: 'rcmd', cmd: { t: 'boxGive', pid: 'p1', who: 'p1', i: 0 } }); settle();
  check(`[${seed}] 客户端不能替主机的座位下指令`, host.run.step.own.p1 === null && rejects.c.length > 1, rejects.c);
  CL.send({ k: 'bcmd', bid: 99, cmd: { type: 'endTurn', pid: 'p1' } }); settle();

  const cmdAs = (pid, c) => { const x = Object.assign({}, c, { pid }); return pid === 'p1' ? host.cmd(x) : client.cmd(x); };
  let bKey = '';
  let guard = 0, battles = 0, clashes = 0, splits = 0, offers = 0, giftsSent = 0, dropped = false, droppedBattle = false, corrupt = false, corruptB = false;
  // 每人自己的当前步骤：先到地图投票（奖励 / 商店）、迟到赠予换牌、车道并行、车道中途断线
  const par = { aheadVote: 0, lateGift: 0, parallel: 0, laneVote: 0, laneDrop: 0, shopLane: 0, rewards: 0, camps: 0, counter: 0 };
  const sameView = () => JSON.stringify(viewOf(host.run, 'p1')) === JSON.stringify(viewOf(client.run, 'p1')) && JSON.stringify(viewOf(host.run, 'p2')) === JSON.stringify(viewOf(client.run, 'p2'));
  /** 车道里的选牌：操作者挑一张（升级挑能升的；没有就跳过）。 */
  const doLane = (p) => {
    const L = laneOf(host.run, p)[0];
    if (!L) return;
    const it = host.run.P[L.pid].deck.find((x) => L.mode !== 'upgrade' || flow.upgradable(host.run, x));
    if (it) { cmdAs(p, { t: 'pkSel', u: it.u }); settle(); cmdAs(p, { t: 'pkGo' }); } else cmdAs(p, { t: 'pkSkip' });
    settle();
  };
  /** 地图上要投的节点（与 map 分支同一套偏好，兼容星环拨转可达集）。 */
  const reachKids = (run) => { const r = run.dial && !run.map.line ? dialReachSet(run) : null; return r && r.length ? r : (run.map.kids[run.pos] || []); };
  const wantNode = (run) => { const kids = reachKids(run); const pref = ['D', 'S', 'C', 'Q', 'E', 'F', 'T']; const want = pref[(run.path.length + seed) % pref.length]; return kids.find((k) => run.map.type[k] === 'D') || kids.find((k) => run.map.type[k] === want) || kids[0]; };
  const stepsSeen = {};
  const act0 = host.run.act || 1;
  while (guard++ < 3000) {
    // —— 车道（局域网的个人步骤：选牌）：两人可以同时挑；先挑完的人回到共享步骤 / 地图 ——
    if (laneOf(host.run, 'p1').length || laneOf(host.run, 'p2').length) {
      const both = laneOf(host.run, 'p1').length > 0 && laneOf(host.run, 'p2').length > 0;
      if (both) {
        par.parallel++;
        check(`[${seed}] 车道：两人同时在挑牌（各看各的选牌页）`, viewOf(host.run, 'p1').t === 'pick' && viewOf(host.run, 'p2').t === 'pick' && (viewOf(host.run, 'p1').by || viewOf(host.run, 'p1').pid) === 'p1' && (viewOf(host.run, 'p2').by || viewOf(host.run, 'p2').pid) === 'p2' && sameView());
        // 车道中途断线一次：主机这边先挑完，重连后客户端从快照里接着挑自己的
        if (!par.laneDrop) {
          par.laneDrop++;
          CL.drop(); settle();
          const L1 = laneOf(host.run, 'p1')[0], it1 = host.run.P[L1.pid].deck.find((x) => L1.mode !== 'upgrade' || flow.upgradable(host.run, x));
          if (it1) { cmdAs('p1', { t: 'pkSel', u: it1.u }); settle(); }   // 断线期间主机这边在车道里点了一张（还没确认）
          CL.open(); settle();
          check(`[${seed}] 车道里断线重连：快照带上两条车道，客户端接着挑自己的`, runSum(client.run) === runSum(host.run) && laneOf(client.run, 'p2').length > 0 && viewOf(client.run, 'p2').t === 'pick' && (!it1 || laneOf(client.run, 'p1')[0].sel === it1.u) && sameView());
        }
        // 2P 先挑完：主机这边 1P 还在挑；共享步骤走完了的话 2P 就在地图上，可以先投票（不出发）
        const saved = saves.host;
        doLane('p2');
        if (!host.run.step && laneOf(host.run, 'p1').length && !laneOf(host.run, 'p2').length) {
          check(`[${seed}] 先挑完的人回到地图（搭档还在挑）`, viewOf(host.run, 'p2') === null && viewOf(host.run, 'p1').t === 'pick' && !onMap(host.run));
          check(`[${seed}] 搭档还在挑牌时也存档（防 SL v1：每条指令后都存，车道一起进档）`, saves.host !== saved && runSum(JSON.parse(saves.host)) === runSum(host.run) && laneOf(JSON.parse(saves.host), 'p1').length > 0);
          const pos = host.run.pos, k = wantNode(host.run);
          cmdAs('p2', { t: 'vote', node: k }); settle();
          check(`[${seed}] 先回地图的人先投票：记下、不出发`, host.run.pos === pos && host.run.mv && host.run.mv.p2 === k && sameView());
          const rb = rejects.h.length; cmdAs('p1', { t: 'vote', node: k }); settle();
          check(`[${seed}] 还在挑牌的人不能投票`, rejects.h.length === rb + 1 && host.run.pos === pos);
          par.laneVote++;
        }
        continue;
      }
      const p = laneOf(host.run, 'p1').length ? 'p1' : 'p2';
      if (host.run.step && host.run.step.t === 'battle') check(`[${seed}] 车道里有人挑牌：战斗先不开，另一人看他挑`, viewOf(host.run, p === 'p1' ? 'p2' : 'p1') === laneOf(host.run, p)[0]);
      doLane(p);
      continue;
    }
    const run = host.run, st = run.step, t = st ? st.t : 'map';
    if ((run.act || 1) > act0) break;                  // 压缩版：第一幕走完就停（第二幕着陆）
    stepsSeen[t] = (stepsSeen[t] || 0) + 1;
    if (t === 'result') break;
    // —— 中途断线一次（地图上）：断线期间主机走了一步，重连后靠快照追上 ——
    if (t === 'map' && !dropped && run.path.length >= 3) {
      dropped = true;
      CL.drop(); settle();
      check(`[${seed}] 主机看到搭档断线`, host.S.peer === false);
      host.cmd({ t: 'plan', who: 'p1', plan: [] }); settle();
      CL.open(); settle();
      check(`[${seed}] 重连后补齐快照`, host.S.peer && client.S.seq === host.S.seq && runSum(client.run) === runSum(host.run), { h: host.S.seq, c: client.S.seq });
      continue;
    }
    // —— 故意改坏客户端局内状态一次 → 下一条指令对不上 → 快照重同步 ——
    if (t === 'map' && dropped && !corrupt && run.path.length >= 5) {
      corrupt = true;
      client.run.P.p2.gold += 7;
      const before = client.S.desyncs;
      host.cmd({ t: 'plan', who: 'p1', plan: [] }); settle();
      check(`[${seed}] 校验和不一致触发快照重同步`, client.S.desyncs === before + 1 && runSum(client.run) === runSum(host.run));
      continue;
    }
    if (t === 'map') {
      const kids = reachKids(run);
      // 选路偏好轮换（覆盖分头行动 / 商店 / 营地 / 事件）：每局从不同的类型开始
      const pref = ['D', 'S', 'C', 'Q', 'E', 'F', 'T'];
      const want = pref[(run.path.length + seed) % pref.length];
      const a = kids.find((k) => run.map.type[k] === 'D') || kids.find((k) => run.map.type[k] === want) || kids[0];
      const b = kids.find((k) => k !== a) || a;
      const diff = kids.length > 1 && (run.path.length % 3 === 1);
      if (run.mv && run.mv.at === run.pos && (run.mv.p1 || run.mv.p2) && !(run.mv.p1 && run.mv.p2)) {
        // 有人先到地图已经投了：另一人跟着投同一个 → 一起出发
        const early = run.mv.p1 ? 'p1' : 'p2', late = early === 'p1' ? 'p2' : 'p1', node = run.mv[early], pos = run.pos;
        cmdAs(late, { t: 'vote', node }); settle();
        check(`[${seed}] 先投的票留着：后到的人投同一个就出发`, host.run.pos === node && host.run.pos !== pos && sameView());
        continue;
      }
      cmdAs('p1', { t: 'vote', node: a }); settle();
      cmdAs('p2', { t: 'vote', node: diff ? b : a }); settle();
      if (host.run.mv && host.run.mv.split) {
        splits++;
        check(`[${seed}] 分歧时两端都还在地图`, !host.run.step && !client.run.step);
        if (splits % 2) { W.advance(5000); settle(); check(`[${seed}] 5 秒后星盘裁决`, !!host.run.step || host.run.pos !== run.pos); }
        else { cmdAs('p1', { t: 'mapFollow' }); settle(); }
      }
      continue;
    }
    if (t === 'battle') {
      const key = host.run.battlesDone + ':' + host.run.pos + ':' + st.enc;
      if (bKey !== key) {
        bKey = key;
        check(`[${seed}] 新一场开战前客户端拿不到旧的开战配置（一份配置只用一次）`, client.takeBattle() === null);
        const cfg = battleConfig(run, st.enc, (seed * 1009 + (++battles) * 7919) >>> 0);
        let hb;
        try { hb = host.startBattle(cfg); hb.start(cfg); } catch (e) { check(`[${seed}] 开战（core.createBattle ${st.enc}）不抛错`, false, String(e && e.stack).slice(0, 300)); break; }
        settle();
        const tb = client.takeBattle();
        check(`[${seed}] 客户端拿到开战配置`, tb && tb.bid === host.S.bid && JSON.stringify(tb.config) === JSON.stringify(cfg));
        try { tb.channel.start(tb.config); } catch (e) { check(`[${seed}] 客户端开战不抛错`, false, String(e)); break; }
        client.battleStarted(); settle();
        check(`[${seed}] 开战两端战斗校验和一致`, core.checksum(hb.state()) === core.checksum(tb.channel.state()));
      }
      const hb = host.S.battle, cb = client.S.battle;
      let n = 0;
      const real = battles <= 3;   // 压缩版：前 3 场真打到分出胜负，之后每场只打几轮（照样逐条对账），再由主机给战果
      while (n++ < (real ? 900 : 5)) {
        const S = hb.state();
        if (S.phase === 'won' || S.phase === 'lost') break;
        // 两人"同时"出牌：各算一条意图，客户端的先发出去，主机的随后，两条都进主机定序
        const c2 = battleBot(cb.state(), 'p2'), c1 = battleBot(S, 'p1');
        if (c2) cb.send(Object.assign({ cid: n }, c2));
        if (c1) hb.send(c1);
        settle();
        // 战斗中断线一次：主机这期间出一张牌，重连后 bstart(re) + bsync 追上
        if (!droppedBattle && battles >= 2 && n === 6) {
          droppedBattle = true;
          CL.drop(); settle();
          const c = battleBot(hb.state(), 'p1'); if (c) hb.send(c);
          CL.open(); settle();
          const tb = client.takeBattle();
          if (tb && tb.channel !== cb) { tb.channel.start(tb.config); client.battleStarted(); settle(); }
          check(`[${seed}] 战斗中重连后状态追上`, client.S.battle.seq() === hb.seq() && core.checksum(client.S.battle.state()) === core.checksum(hb.state()), { h: hb.seq(), c: client.S.battle.seq() });
          break;
        }
        // 故意改坏客户端战斗状态一次 → 对账失败 → 整份同步
        // 客户端只在收到主机"提交"的编号指令时对账：探针那条指令必须会被主机接受。1P 已准备时它的 endTurn 会被拒（badCmd）、
        // 主机不广播，坏状态要等下一条才被发现（种子 45 在 v1.8 actHp 后正好踩到）→ 1P 能动就 1P 出，否则 2P 经客户端通道发意图；两人都动不了就顺延到下一轮
        if (!corruptB && n >= 12) {
          const hs = hb.state(), c1 = battleBot(hs, 'p1'), c2 = c1 ? null : battleBot(hs, 'p2');
          if (c1 || c2) {
            corruptB = true;
            cb.state().players.p2.hp -= 1;
            const seq0 = hb.seq();
            if (c1) hb.send(c1); else cb.send(Object.assign({ cid: 9000 + n }, c2));   // cid 必须是数字（engine.validate）
            settle();
            check(`[${seed}] 探针指令被主机提交（客户端靠它对账）`, hb.seq() === seq0 + 1, { by: c1 ? 'p1' : 'p2', cmd: c1 || c2 });
            check(`[${seed}] 战斗校验和不一致后整份同步`, core.checksum(cb.state()) === core.checksum(hb.state()));
          }
        }
      }
      if (client.S.battle !== cb) continue;   // 重连换了通道：回到循环开头接着打
      const S = hb.state();
      const over = S.phase === 'won' || S.phase === 'lost';
      if (real && !over) { check(`[${seed}] 战斗应在 900 步内结束`, false, { enc: st.enc, turn: S.turn }); break; }
      const res = over ? battleResult(S, hb.config()) : null;
      if (over) check(`[${seed}] 两端看到同一个胜负`, cb.state().phase === S.phase);
      if (res && res.won) {
        // 客户端先点"领取奖励"：主机按自己的战斗状态填战果
        cmdAs('p2', { t: 'battleEnd' }); settle();
      } else {
        // 没打完（压缩）或输了：客户端的"领取奖励"被拒，主机直接给一个胜利战果，让流程走完整幕
        const rb = rejects.c.length;
        if (!over) { cmdAs('p2', { t: 'battleEnd' }); settle(); check(`[${seed}] 战斗没结束时不能领奖`, rejects.c.length === rb + 1); }
        host.cmd({ t: 'battleEnd', pid: 'host', res: { won: true, hp: { p1: 50, p2: 50 }, down: { p1: false, p2: !!(res && res.down.p2) }, passed: hb.config().hp } }); settle();
      }
      check(`[${seed}] 战斗结束后两端同一步`, (host.run.step && host.run.step.t) === (client.run.step && client.run.step.t) && runSum(host.run) === runSum(client.run), [host.run.step && host.run.step.t, client.run.step && client.run.step.t]);
      continue;
    }
    if (t === 'box') {
      // 第一次：两人放同一件（挑双方都可用的）→ 撞车，持优先星的先拿，另一人改选
      const canUse = (pid, i) => {
        const it = st.items[i]; if (!it) return false;
        if (it.supply) return true;
        const r = core.RELICS[it.id];
        return !r || !r.char || r.shared || r.char === run.P[pid].ch;
      };
      const sharedI = st.items.findIndex((_, i) => canUse('p1', i) && canUse('p2', i));
      const same = clashes === 0 && sharedI >= 0;
      const prio = run.prio;
      const p1I = same ? sharedI : st.items.findIndex((_, i) => canUse('p1', i));
      const p2I = same ? sharedI : st.items.findIndex((_, i) => i !== p1I && canUse('p2', i));
      cmdAs('p1', { t: 'boxGive', who: 'p1', i: p1I }); cmdAs('p2', { t: 'boxGive', who: 'p2', i: p2I }); settle();
      cmdAs('p1', { t: 'boxTake' }); settle();
      check(`[${seed}] 只有一人确认时不揭晓`, host.run.step === st);
      cmdAs('p2', { t: 'boxTake' }); settle();
      if (same) {
        clashes++;
        const lose = prio === 'p1' ? 'p2' : 'p1';
        check(`[${seed}] 撞车：输家意向清空、优先星交接`, host.run.step === st && st.own[lose] === null && host.run.prio === lose, { own: st.own, prio: host.run.prio });
        const alt = st.items.findIndex((_, i) => i !== sharedI && canUse(lose, i));
        cmdAs(lose, { t: 'boxGive', who: lose, i: alt }); settle();
        cmdAs(lose, { t: 'boxTake' }); settle();
        check(`[${seed}] 撞车后改选再确认就揭晓`, host.run.step !== st);
      }
      continue;
    }
    if (t === 'reward' && run.steps.length === 0 && !st.cols.p1.none && !st.cols.p2.none && st.cols.p1.opts.length > 1 && (par.rewards++ % 2 === 1)) {
      // 2P 先选完点继续 → 先到地图；1P 这时才把一个选项送给 2P → 2P 在地图上收到"换成这张？"→ 换（不取消准备）→ 1P 继续 → 入组的是送来的那张
      cmdAs('p2', { t: 'rpick', who: 'p2', ref: 0 }); settle();
      cmdAs('p2', { t: 'rnext' }); settle();
      check(`[${seed}] 2P 先点继续：先到地图（1P 还在奖励页）`, aheadOf(host.run, 'p2') && viewOf(host.run, 'p2') === null && viewOf(host.run, 'p1') === host.run.step && host.run.step === st && sameView());
      const rb = rejects.c.length; cmdAs('p2', { t: 'rpick', who: 'p2', ref: 1 }); settle();
      check(`[${seed}] 先到地图的人不能直接改奖励（要先点"回去改选"）`, rejects.c.length === rb + 1 && st.cols.p2.pick === st.cols.p2.opts[0].id);
      cmdAs('p1', { t: 'rgift', who: 'p1', i: 1 }); settle();
      const recv = host.run.step.cols.p2.recv;
      if (recv) {
        giftsSent++;
        cmdAs('p2', { t: 'rtake' }); settle();
        check(`[${seed}] 迟到赠予：先到地图的人"换成这张"（不取消准备）`, st.cols.p2.pick === recv.id && st.bar.p2 === true && aheadOf(host.run, 'p2'));
        par.lateGift++;
      }
      cmdAs('p1', { t: 'rpick', who: 'p1', ref: 0 }); settle();
      const deck2 = host.run.P.p2.deck.length;
      cmdAs('p1', { t: 'rnext' }); settle();
      check(`[${seed}] 两人都点继续才入组（2P 拿到送来的那张）`, host.run.step !== st && host.run.P.p2.deck.length === deck2 + 1 && (!recv || host.run.P.p2.deck[host.run.P.p2.deck.length - 1].id === recv.id) && runSum(client.run) === runSum(host.run));
      continue;
    }
    if (t === 'reward') {
      // 1P 把第 2 个选项送给 2P；2P 选送来的；越权：1P 替 2P 选 → 拒绝
      const before = rejects.h.length;
      host.cmd({ t: 'rpick', who: 'p2', ref: 0 }); settle();
      check(`[${seed}] 主机不能替搭档选奖励`, rejects.h.length === before + 1);
      const c1 = st.cols.p1, c2 = st.cols.p2;
      let gave = false;
      if (!c1.none && !c2.none && c1.opts.length > 1) { const r = cmdAs('p1', { t: 'rgift', who: 'p1', i: 1 }); settle(); gave = host.run.step.cols.p2.recv != null; if (gave) giftsSent++; }
      if (!c1.none) { cmdAs('p1', { t: 'rpick', who: 'p1', ref: 0 }); settle(); }
      cmdAs('p1', { t: 'rnext' }); settle();
      check(`[${seed}] 奖励：一人点继续不入组`, host.run.step === st);
      if (run.steps.length === 0 && !c1.none) {
        // 1P 先点了继续、后面没有别的步骤：1P 先到地图，可以先投票（不出发）；"回去改选"回到奖励页
        check(`[${seed}] 1P 先点继续：先到地图（奖励还等 2P）`, aheadOf(host.run, 'p1') && viewOf(host.run, 'p1') === null && viewOf(host.run, 'p2') === st && sameView());
        const pos = host.run.pos, k = wantNode(host.run);
        cmdAs('p1', { t: 'vote', node: k }); settle();
        check(`[${seed}] 先到地图的人先投票：记下、不出发、奖励还没入组`, host.run.pos === pos && host.run.step === st && host.run.mv && host.run.mv.p1 === k && !st.cols.p1.locked);
        cmdAs('p1', { t: 'unbar' }); settle();
        check(`[${seed}] "回去改选"：1P 回到奖励页（票留着）`, viewOf(host.run, 'p1') === st && !st.bar.p1 && host.run.mv.p1 === k);
        cmdAs('p1', { t: 'rnext' }); settle();
        par.aheadVote++;
      } else check(`[${seed}] 后面还有步骤（精英 / 首领）时先点继续的人不先走`, !aheadOf(host.run, 'p1'));
      if (!c2.none) { cmdAs('p2', { t: 'rpick', who: 'p2', ref: gave ? 'r' : 0 }); settle(); }
      const deck2 = host.run.P.p2.deck.length;
      cmdAs('p2', { t: 'rnext' }); settle();
      if (gave) check(`[${seed}] 赠予：2P 收下送来的选项入组`, host.run.P.p2.deck.length === deck2 + 1 && host.run.st.giftTaken.p2 >= 1);
      continue;
    }
    if (t === 'chest') { cmdAs('p1', { t: 'unlock', who: 'p1' }); cmdAs('p2', { t: 'unlock', who: 'p2' }); settle(); cmdAs('p2', { t: 'chestGo' }); settle(); continue; }
    if (t === 'pick') { const owner = st.by || st.pid; const it = host.run.P[st.pid].deck.find((x) => st.mode !== 'upgrade' || flow.upgradable(host.run, x)); if (it) { cmdAs(owner, { t: 'pkSel', u: it.u }); settle(); cmdAs(owner, { t: 'pkGo' }); } else cmdAs(owner, { t: 'pkSkip' }); settle(); continue; }
    if (t === 'frag' || t === 'worm') { cmdAs('p1', { t: t + 'Go' }); settle(); check(`[${seed}] ${t}：等两人都点`, host.run.step === st); cmdAs('p2', { t: t + 'Go' }); settle(); continue; }
    if (t === 'shop') {
      // 2P 想替 1P 买一张（报价）→ 1P 收下；合购（有钱时）→ 对方确认；然后都离开
      const w = st.shelf.p1.findIndex((x) => !x.sold);
      if (w >= 0 && !st.gave.p2) {
        cmdAs('p2', { t: 'buy', where: 'shp1', i: w, to: 'p1' }); settle();
        const of = (host.run.step.offers || [])[0];
        if (of) { offers++; const g = host.run.P.p2.gold; cmdAs('p1', { t: 'offerAns', id: of.id, yes: true }); settle(); check(`[${seed}] 代付：收下才扣钱`, host.run.P.p2.gold < g); }
      }
      // 共享柜台"意向 + 优先星"（玩法系统兼联机岗 2026-11-21）：两人都挂"想买"同一件 → 没有优先星的一方买被拒 → 持优先星的一方买下、优先星交出；两端校验和一致
      const cw = st.cc.findIndex((x) => !x.sold);
      if (cw >= 0) {
        cmdAs('p1', { t: 'want', where: 'cc', i: cw }); cmdAs('p2', { t: 'want', where: 'cc', i: cw }); settle();
        check(`[${seed}] 柜台意向：两人都挂了"想买"，两端看到的一样`, st.want && st.want.p1.includes('cc:' + cw) && st.want.p2.includes('cc:' + cw) && runSum(client.run) === runSum(host.run), st.want);
        const hold = host.run.prio || 'p1', lose = hold === 'p1' ? 'p2' : 'p1', price = st.cc[cw].price;
        if (host.run.P.p1.gold >= price + 5 && host.run.P.p2.gold >= price + 5) {
          const rl = rejects[lose === 'p1' ? 'h' : 'c'].length;
          cmdAs(lose, { t: 'buy', where: 'cc', i: cw, to: lose }); settle();
          check(`[${seed}] 柜台撞车：没有优先星的一方买被拒（说清等谁）`, rejects[lose === 'p1' ? 'h' : 'c'].length === rl + 1 && /优先星/.test(rejects[lose === 'p1' ? 'h' : 'c'][rl] || '') && !st.cc[cw].sold, rejects[lose === 'p1' ? 'h' : 'c'][rl]);
          cmdAs(hold, { t: 'buy', where: 'cc', i: cw, to: hold }); settle();
          check(`[${seed}] 柜台撞车：持优先星的一方买下，优先星交给对方、头像常驻`, st.cc[cw].sold && st.cc[cw].to === hold && host.run.prio === lose && host.run.prioOn === true && !st.want.p1.includes('cc:' + cw) && !st.want.p2.includes('cc:' + cw) && runSum(client.run) === runSum(host.run), { prio: host.run.prio, want: st.want });
          par.counter++;
        } else { cmdAs('p1', { t: 'want', where: 'cc', i: cw }); cmdAs('p2', { t: 'want', where: 'cc', i: cw }); settle(); check(`[${seed}] 柜台意向：再点一次撤掉`, !st.want.p1.length && !st.want.p2.length); }
      }
      const cr2 = st.cr.findIndex((x) => !x.sold && !(core.RELICS[x.id] && core.RELICS[x.id].res));
      if (cr2 >= 0) { cmdAs('p1', { t: 'want', where: 'cr', i: cr2 }); settle(); }
      cmdAs('p1', { t: 'leaveShop' }); settle();
      check(`[${seed}] 离开商队：自己的"想买"作废`, !(st.want && st.want.p1 && st.want.p1.length));
      if (run.steps.length === 0) check(`[${seed}] 1P 离开商队：先到地图，2P 还在逛`, aheadOf(host.run, 'p1') && viewOf(host.run, 'p1') === null && viewOf(host.run, 'p2') === st && sameView());
      if (host.run.P.p2.gold >= removePrice(host.run, 'p2', 'p2') && !st.rm.p2) {
        cmdAs('p2', { t: 'rm', who: 'self' }); settle();
        check(`[${seed}] 商店删卡：选牌进 2P 自己的车道，商店还是当前共享步骤`, laneOf(host.run, 'p2').length === 1 && host.run.step === st && viewOf(host.run, 'p2').t === 'pick' && sameView());
        doLane('p2');
        check(`[${seed}] 删完回到商店（记下删过一次）`, viewOf(host.run, 'p2') === st && st.rm.p2 === true && runSum(client.run) === runSum(host.run));
        par.shopLane++;
      }
      const rb = rejects.h.length; host.cmd({ t: 'buy', where: 'shp1', i: 0, to: 'p1' }); settle();
      check(`[${seed}] 离店后不能再买`, rejects.h.length === rb + 1);
      cmdAs('p2', { t: 'leaveShop' }); settle();
      continue;
    }
    if (t === 'camp') {
      const o = st.fire ? 'watch' : (par.camps++ % 2 === 0 ? 'both' : 'rest');
      cmdAs('p1', { t: 'camp', who: 'p1', k: o === 'watch' ? 'watch' : 'smith' }); settle();
      if (o === 'watch') { cmdAs('p2', { t: 'two', who: 'p2', j: 0, k: 'rest' }); cmdAs('p2', { t: 'two', who: 'p2', j: 1, k: 'smith' }); }
      else cmdAs('p2', { t: 'camp', who: 'p2', k: o === 'both' ? 'smith' : 'rest' });
      settle();
      cmdAs('p1', { t: 'campGo' }); cmdAs('p2', { t: 'campGo' }); settle();
      continue;
    }
    if (t === 'split') {
      if (!st.shopPid) { cmdAs('p2', { t: 'splitAssign', who: 'p2' }); settle(); continue; }
      // 逛店的人删一张、扎营的人锻星：汇合后两张选牌各进各的车道，两人同时挑
      if (st.shopPid === 'p2' && host.run.P.p2.gold >= removePrice(host.run, 'p2')) { cmdAs('p2', { t: 'splitRemove' }); settle(); }
      cmdAs('p2', { t: 'splitLeave' }); cmdAs('p1', { t: 'splitCamp', k: 'smith' }); settle(); cmdAs('p1', { t: 'splitJoin' }); settle();
      continue;
    }
    if (t === 'event') {
      const ev = eventById(st.ev);
      if (st.phase === 'done') { cmdAs('p1', { t: 'evNext' }); cmdAs('p2', { t: 'evNext' }); settle(); continue; }
      if (ev.st === 'joint' || ev.st === 'claim') {
        const opts = ev.opts.filter((x) => !x.need || (host.run.P.p1.gold >= x.need && host.run.P.p2.gold >= x.need));
        const a = opts[0], b = opts[opts.length - 1];
        cmdAs('p1', { t: 'evPick', k: a.k, who: a.who ? 'p1' : undefined }); settle();
        cmdAs('p2', { t: 'evPick', k: b.k, who: b.who ? 'p2' : undefined }); settle();
        if (host.run.step === st && st.phase === 'choose') { splits++; W.advance(5000); settle(); }
        check(`[${seed}] 共同决定 / 认领 结算了`, st.phase === 'done' || host.run.step !== st, { ev: ev.id, votes: st.votes });
      } else if (ev.st === 'secret') {
        cmdAs('p1', { t: 'evSecret', k: ev.opts[0].k }); settle();
        check(`[${seed}] 暗选：一人选了不揭晓`, st.phase === 'choose');
        cmdAs('p2', { t: 'evSecret', k: ev.opts[1].k }); settle();
      } else if (ev.st === 'each') {
        const pick = (p) => (ev.opts.find((x) => !x.need || host.run.P[p].gold >= x.need) || ev.opts[ev.opts.length - 1]).k;
        cmdAs('p1', { t: 'evEach', who: 'p1', k: pick('p1') }); cmdAs('p2', { t: 'evEach', who: 'p2', k: pick('p2') }); settle();
        cmdAs('p1', { t: 'evEachGo' }); cmdAs('p2', { t: 'evEachGo' }); settle();
      }
      continue;
    }
    check(`[${seed}] 未处理的步骤 ${t}`, false); break;
  }
  check(`[${seed}] 走到第一幕结束（虫洞 / 结算 / 团灭）`, (host.run.act || 1) > act0 || (host.run.step && host.run.step.t === 'result'), { t: host.run.step && host.run.step.t, guard });
  check(`[${seed}] 全程局内校验和一致（${sumChecks} 次比对）`, sumBad === 0 && sumChecks > 50, { sumBad, sumChecks });
  check(`[${seed}] 全程战斗校验和一致（${bSumChecks} 次比对）`, bSumBad === 0 && bSumChecks > 20, { bSumBad, bSumChecks });
  check(`[${seed}] 打了战斗、撞车、分歧、赠予`, battles >= 3 && clashes >= 1 && splits >= 1 && giftsSent >= 1, { battles, clashes, splits, giftsSent, offers });
  check(`[${seed}] 断线重连、快照重同步都走到`, dropped && corrupt && droppedBattle && corruptB, { dropped, corrupt, droppedBattle, corruptB });
  check(`[${seed}] 先完成的人先去地图投票（奖励）`, par.aheadVote >= 1, par);
  check(`[${seed}] 没有坏报文`, W.bad() === 0, W.bad());
  check(`[${seed}] 主机存档 = 最新的 run、客户端副本 = 同一份（防 SL v1：每条指令后都存）`, !!saves.host && !!saves.client && runSum(JSON.parse(saves.host)) === runSum(host.run) && runSum(JSON.parse(saves.client)) === runSum(client.run));
  console.log(`  局 ${seed}：先到地图 ${par.aheadVote} · 迟到赠予换牌 ${par.lateGift} · 同时挑牌 ${par.parallel} · 挑牌时先投 ${par.laneVote} · 车道断线 ${par.laneDrop} · 商店删卡车道 ${par.shopLane} · 柜台撞车 ${par.counter}`);
  console.log(`  局 ${seed}：战斗 ${battles} 场 · 分歧 ${splits} · 撞车 ${clashes} · 赠予 ${giftsSent} · 代付报价 ${offers} · 局内对账 ${sumChecks} 次 · 战斗对账 ${bSumChecks} 次 · 局内报文 seq ${host.S.seq} · 结束于 ${host.run.step ? host.run.step.t : 'map'}（第 ${host.run.act || 1} 幕）· 步骤 ${JSON.stringify(stepsSeen)}`);
  return { host, client, stepsSeen, battles, splits, offers, par };
}

const N = Number(process.argv[2] || 4);
const seen = {};
for (let g = 0; g < N; g++) {
  const r = playGame(11 + g * 17);
  for (const k of Object.keys(r.stepsSeen)) seen[k] = (seen[k] || 0) + r.stepsSeen[k];
  for (const k of Object.keys(r.par)) seen['par.' + k] = (seen['par.' + k] || 0) + r.par[k];
}
if (N >= 4) for (const s of ['box', 'map', 'battle', 'reward', 'shop', 'camp', 'event', 'split', 'chest', 'frag', 'worm']) check('走到过步骤 ' + s, !!seen[s], seen);   // 覆盖统计要默认的 4 局（每局选路偏好不同）；选牌在局域网里走车道（下面 par.*）
if (N >= 4) for (const s of ['par.aheadVote', 'par.lateGift', 'par.parallel', 'par.laneVote', 'par.laneDrop', 'par.counter']) check('走到过 ' + s, !!seen[s], seen);

/* ====================== 4. 单人双控同一套指令 + 确定性 ====================== */
{
  const fx = { toast() {}, gain() {} };
  const a = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single'), b = cloneRun(a);
  const log = [];
  const go = (run, c) => applyRunCmd(run, c, fx);
  const play = (run, rec) => {
    const L = [];
    const c1 = { t: 'boxGive', pid: 'p1', who: 'p1', i: 0 }, c2 = { t: 'boxGive', pid: 'p2', who: 'p2', i: 0 };
    L.push([c1, go(run, c1)]); L.push([c2, go(run, c2)]);
    const c3 = { t: 'boxGive', pid: 'p2', who: 'p2', i: 1 }; L.push([c3, go(run, c3)]);
    const c4 = { t: 'boxTake', pid: 'p1' }; L.push([c4, go(run, c4)]);
    const rk = run.dial && !run.map.line ? dialReachSet(run) : run.map.kids[run.pos];
    const k = rk[0]; const c5 = { t: 'vote', pid: 'p1', node: k }; L.push([c5, go(run, c5)]);
    if (rec) log.push(...L);
    return L;
  };
  const L = play(a, true);
  check('单人：两人不能拿同一件（直接拒绝）', L[1][1].ok === false && /已经给了/.test(L[1][1].reason), L[1][1]);
  check('单人：一次"收下"就走', L[3][1].ok && a.step && a.step.t !== 'box' || !a.step);
  check('单人：点节点直接出发', a.path.length === 2);
  play(b, false);
  check('同种子同指令序列 → 同结果', runSum(a) === runSum(b));
  // owner 表
  const r2 = flow.newRun(6, { p1: 'lutia', p2: 'gunner' }, 'net');
  check('cmdOwner：星匣意向归 who', cmdOwner(r2, { t: 'boxGive', pid: 'p2', who: 'p2', i: 0 }) === 'p2');
  check('cmdOwner：不在这一步返回 null', cmdOwner(r2, { t: 'rpick', pid: 'p1', who: 'p1', ref: 0 }) === null);
  check('actOwner：奖励栏按钮归栏主', actOwner(r2, 'reward', 'rgift', 'p2:1') === 'p2' && actOwner(r2, 'shop', 'buy', 'shp1:0:p2:p1') === 'p2');
  const rr = applyRunCmd(r2, { t: 'mapWheel', pid: 'p1' }, fx, { by: 'p1' });
  check('只有主机能发星盘裁决', !rr.ok);
}

/* ====================== 4d. 首局第 0 层 + 共享柜台"意向 + 优先星" + 单人共修两栏（玩法系统兼联机岗 2026-11-21） ====================== */
{
  const fx = { toast() {}, gain() {} };
  const go = (run, c, by) => applyRunCmd(run, c, fx, by ? { by } : undefined);
  const LS = globalThis.localStorage, keep = LS.getItem('ts_run_meta_v1');
  LS.removeItem('ts_run_meta_v1');   // 首局（局外 0 局）
  const r1 = flow.newRun(41, { p1: 'lutia', p2: 'gunner' }, 'net'), s1 = flow.newRun(41, { p1: 'lutia', p2: 'gunner' }, 'single');
  if (keep != null) LS.setItem('ts_run_meta_v1', keep);
  const b1 = r1.step;
  check('首局第 0 层：4 件、每人面前 2 件（交错下标）、没有共鸣物资', b1.t === 'box' && b1.items.length === 4 && JSON.stringify(b1.mine) === '{"p1":[0,2],"p2":[1,3]}' && b1.items.every((it) => !flow.supplyDef(it.supply).res), b1);
  check('首局第 0 层：同种子单人 / 局域网同一桌', JSON.stringify(s1.step.items) === JSON.stringify(b1.items));
  check('首局第 0 层：不能挑搭档面前的', !go(r1, { t: 'boxGive', pid: 'p2', who: 'p2', i: 0 }, 'p2').ok && !go(r1, { t: 'boxGive', pid: 'p1', who: 'p1', i: 1 }, 'p1').ok);
  check('首局第 0 层：各挑自己面前的', go(r1, { t: 'boxGive', pid: 'p1', who: 'p1', i: 2 }, 'p1').ok && go(r1, { t: 'boxGive', pid: 'p2', who: 'p2', i: 1 }, 'p2').ok);
  const cr1 = cloneRun(r1);
  go(r1, { t: 'boxTake', pid: 'p1' }, 'p1'); go(r1, { t: 'boxTake', pid: 'p2' }, 'p2');
  check('首局第 0 层：两人都收下就走，不会撞车、优先星不出现', r1.step !== b1 && !r1.prioOn && !b1.clash);
  check('首局第 0 层：快照（存档 / 重连）后已挑的保持已挑', cr1.step.own.p1 === 2 && cr1.step.own.p2 === 1 && JSON.stringify(cr1.step.mine) === JSON.stringify(b1.mine));
  const sOk = go(s1, { t: 'boxGive', pid: 'p1', who: 'p1', i: 0 }).ok && go(s1, { t: 'boxGive', pid: 'p2', who: 'p2', i: 3 }).ok && go(s1, { t: 'boxTake', pid: 'p1' }).ok;
  check('首局第 0 层：单人双控照样一次收下', sOk && (!s1.step || s1.step.t !== 'box'));
  const r2 = flow.newRun(41, { p1: 'lutia', p2: 'gunner' }, 'net');
  check('第二局起第 0 层回到共享桌面（没有 mine）', r2.step.t === 'box' && !r2.step.mine);

  // 共享柜台：意向 + 优先星（规则 shop.js wantWhy / clashWhy / buy）
  const mkShopRun = (mode) => { const r = flow.newRun(43, { p1: 'lutia', p2: 'gunner' }, mode); r.steps = []; r.step = flow.mkShop(r, rngOf(r)); r.P.p1.gold = r.P.p2.gold = 900; r.prio = 'p1'; return r; };
  const n = mkShopRun('net'), st = n.step;
  check('柜台意向：货架上的不用挂意向', !go(n, { t: 'want', pid: 'p1', where: 'shp1', i: 0 }, 'p1').ok);
  const resI = st.cr.findIndex((w) => core.RELICS[w.id] && core.RELICS[w.id].res);
  if (resI >= 0) check('柜台意向：共鸣遗物走合购，不挂意向', !go(n, { t: 'want', pid: 'p1', where: 'cr', i: resI }, 'p1').ok);
  check('柜台意向：不能替搭档挂', !go(n, { t: 'want', pid: 'p1', where: 'cc', i: 0 }, 'p2').ok);
  go(n, { t: 'want', pid: 'p1', where: 'cc', i: 0 }, 'p1'); go(n, { t: 'want', pid: 'p2', where: 'cc', i: 0 }, 'p2');
  const no2 = go(n, { t: 'buy', pid: 'p2', where: 'cc', i: 0, to: 'p2' }, 'p2');
  check('柜台撞车：优先星不在手上 → 被拒，原因写清等谁', !no2.ok && /优先星在露缇亚手上/.test(no2.reason) && !st.cc[0].sold, no2);
  const g1 = n.P.p1.gold, y1 = go(n, { t: 'buy', pid: 'p1', where: 'cc', i: 0, to: 'p1' }, 'p1');
  check('柜台撞车：持优先星的买下 → 优先星交给对方、常驻、意向清掉', y1.ok && st.cc[0].sold && n.P.p1.gold < g1 && n.prio === 'p2' && n.prioOn === true && !st.want.p1.length && !st.want.p2.length && st.clash === 1, { prio: n.prio, want: st.want });
  go(n, { t: 'want', pid: 'p2', where: 'cc', i: 1 }, 'p2');
  const y2 = go(n, { t: 'buy', pid: 'p1', where: 'cc', i: 1, to: 'p2' }, 'p1');
  check('柜台：买给想要它的搭档不算撞车（报价）', y2.ok && n.prio === 'p2' && (st.offers || []).length === 1, y2);
  const off = (st.offers || [])[0];
  if (off) go(n, { t: 'offerAns', pid: 'p2', id: off.id, yes: true }, 'p2');
  check('柜台：收下后成交，优先星不动', st.cc[1].sold && st.cc[1].to === 'p2' && n.prio === 'p2');
  const pi = st.cr.findIndex((w) => !(core.RELICS[w.id] && core.RELICS[w.id].res));
  go(n, { t: 'want', pid: 'p2', where: 'cr', i: pi }, 'p2');
  check('柜台：只有自己想要时直接买下，优先星不动', go(n, { t: 'buy', pid: 'p2', where: 'cr', i: pi, to: 'p2' }, 'p2').ok && n.prio === 'p2' && st.clash === 1);
  const pj = st.cr.findIndex((w, j) => j !== pi && !w.sold && !(core.RELICS[w.id] && core.RELICS[w.id].res));
  if (pj >= 0) {
    go(n, { t: 'want', pid: 'p1', where: 'cr', i: pj }, 'p1'); go(n, { t: 'want', pid: 'p1', where: 'cr', i: pj }, 'p1');
    check('柜台意向：再点一次撤掉', !st.want.p1.includes('cr:' + pj));
    go(n, { t: 'want', pid: 'p1', where: 'cr', i: pj }, 'p1'); go(n, { t: 'leaveShop', pid: 'p1' }, 'p1');
    check('离开商队：自己的意向作废、不能再挂', !st.want.p1.length && !go(n, { t: 'want', pid: 'p1', where: 'cr', i: pj }, 'p1').ok);
  }
  const cn = cloneRun(n);
  check('柜台意向进校验和、随快照走', runSum(cn) === runSum(n) && JSON.stringify(cn.step.want) === JSON.stringify(st.want));
  const sg = mkShopRun('single');
  check('单人双控：柜台点了直接买（不挂意向也不撞车）', go(sg, { t: 'buy', pid: 'p2', where: 'cc', i: 0, to: 'p2' }).ok && sg.prio === 'p1' && !sg.prioOn);
  // 局域网：替搭档付删卡 = 报价（对方收下才成交、由牌组主人自己挑删哪张；两人都离店前不回应 = 婉拒，不扣钱）
  const rmR = mkShopRun('net'), rst = rmR.step, rg0 = rmR.P.p1.gold, rd0 = rmR.P.p2.deck.length;
  const ro = go(rmR, { t: 'rm', pid: 'p1', who: 'pt' }, 'p1');
  check('替搭档付删卡：局域网先挂报价，不扣钱、不进选牌', ro.ok && (rst.offers || []).length === 1 && rst.offers[0].kind === 'rm' && rmR.P.p1.gold === rg0 && !laneOf(rmR, 'p1').length && !laneOf(rmR, 'p2').length, rst.offers);
  check('替搭档付删卡：只有牌组主人能回应', !go(rmR, { t: 'offerAns', pid: 'p1', id: rst.offers[0].id, yes: true }, 'p1').ok);
  go(rmR, { t: 'offerAns', pid: 'p2', id: rst.offers[0].id, yes: true }, 'p2');
  const rl = laneOf(rmR, 'p2')[0];
  check('收下：选牌进牌组主人自己的车道（必须挑）、名额占掉', !!rl && rl.by === 'p2' && rl.payer === 'p1' && !rl.optional && rst.rm.p2 && rst.gave.p1 === 1 && !go(rmR, { t: 'rm', pid: 'p1', who: 'pt' }, 'p1').ok);
  go(rmR, { t: 'pkSel', pid: 'p2', u: rmR.P.p2.deck[0].u }, 'p2'); go(rmR, { t: 'pkGo', pid: 'p2' }, 'p2');
  check('挑完：删掉那张、付钱的人扣钱、回到商店', rmR.P.p2.deck.length === rd0 - 1 && rmR.P.p1.gold < rg0 && !laneOf(rmR, 'p2').length && viewOf(rmR, 'p2') === rst);
  check('报价 / 收下 / 挑牌全程快照一致', runSum(cloneRun(rmR)) === runSum(rmR));
  const rn = mkShopRun('net'), rs2 = rn.step, rg1 = rn.P.p1.gold, rd1 = rn.P.p2.deck.length;
  go(rn, { t: 'rm', pid: 'p1', who: 'pt' }, 'p1'); go(rn, { t: 'leaveShop', pid: 'p2' }, 'p2');
  check('对方已离店：报价照样挂着（在他当前的界面回应）', offersFor(rn, 'p2').length === 1 && viewOf(rn, 'p2') === null);
  go(rn, { t: 'leaveShop', pid: 'p1' }, 'p1');
  check('两人都离店前不回应 = 婉拒，不扣钱、不删牌', rn.step !== rs2 && rn.P.p1.gold === rg1 && rn.P.p2.deck.length === rd1 && !laneOf(rn, 'p2').length);
  const rsg = mkShopRun('single');
  check('单人双控：替搭档删照旧直接进选牌（付钱的人挑）', go(rsg, { t: 'rm', pid: 'p1', who: 'pt' }).ok && rsg.step.t === 'pick' && rsg.step.by === 'p1' && rsg.step.pid === 'p2');
  // 删卡"先付钱、后挑牌"（RUN_REV 8，玩法系统 2026-11-22）：收下替搭档付的删卡时就扣钱，付钱的人接着逛店花不掉这笔
  const rmA = mkShopRun('net'), rsa = rmA.step; rmA.P.p1.gold = 100;
  go(rmA, { t: 'rm', pid: 'p1', who: 'pt' }, 'p1'); go(rmA, { t: 'offerAns', pid: 'p2', id: rsa.offers[0].id, yes: true }, 'p2');
  const paidA = 100 - rmA.P.p1.gold, ia = rsa.shelf.p1.findIndex((w) => !w.sold && w.price <= rmA.P.p1.gold);
  check('替搭档付删卡：收下时就扣付钱人的钱、记删卡次数', paidA > 0 && rmA.P.p2.removes === 1, { paidA, removes: rmA.P.p2.removes });
  if (ia >= 0) go(rmA, { t: 'buy', pid: 'p1', where: 'shp1', i: ia, to: 'p1' }, 'p1');
  const ga1 = rmA.P.p1.gold, da1 = rmA.P.p2.deck.length;
  go(rmA, { t: 'pkSel', pid: 'p2', u: rmA.P.p2.deck[0].u }, 'p2'); go(rmA, { t: 'pkGo', pid: 'p2' }, 'p2');
  check('替搭档付删卡：付钱的人收下后再买东西，挑完照样删掉、不再扣钱', rmA.P.p2.deck.length === da1 - 1 && rmA.P.p1.gold === ga1 && rmA.P.p2.removes === 1);
  const rmB = mkShopRun('net');
  go(rmB, { t: 'rm', pid: 'p2', who: 'self' }, 'p2');
  check('自己的删卡还在车道里挑：搭档不能再替这副牌组付删卡', laneOf(rmB, 'p2').length === 1 && !go(rmB, { t: 'rm', pid: 'p1', who: 'pt' }, 'p1').ok && !(rmB.step.offers || []).length);
  // 分头行动的删卡：点下就付钱（之前汇合挑牌时才扣，逛店把钱花掉 → "金币不够，删卡取消"、本店删卡白占）
  for (const mode of ['single', 'net']) for (const sp of ['p1', 'p2']) {
    const sr = flow.newRun(45, { p1: 'lutia', p2: 'gunner' }, mode), cp = flow.other(sp), tag = `分头删卡（${mode} · ${sp} 逛店）`;
    sr.steps = []; sr.step = flow.mkSplit(); sr.P.p1.gold = sr.P.p2.gold = 120;
    const by = (p) => (mode === 'net' ? p : undefined), sst = sr.step;
    go(sr, { t: 'splitAssign', pid: sp, who: sp }, by(sp));
    const price = removePrice(sr, sp), dk = sr.P[sp].deck.length, dc = sr.P[cp].deck.length;
    check(`${tag}：扎营的人不能替逛店的人点删卡`, mode !== 'net' || !go(sr, { t: 'splitRemove', pid: cp }, cp).ok);
    check(`${tag}：点下就扣钱、记次数`, go(sr, { t: 'splitRemove', pid: sp }, by(sp)).ok && sr.P[sp].gold === 120 - price && sr.P[sp].removes === 1 && sst.rm === price);
    check(`${tag}：同一次分头只能删一次`, !go(sr, { t: 'splitRemove', pid: sp }, by(sp)).ok && sr.P[sp].gold === 120 - price);
    const wi = sst.shop.shelf[sp].findIndex((w) => !w.sold);
    const bought = go(sr, { t: 'splitBuy', pid: sp, i: wi, to: sp }, by(sp)).ok;
    check(`${tag}：删卡的钱已经扣了，再买只能用剩下的（不会透支）`, sr.P[sp].gold >= 0 && (bought || sr.P[sp].gold === 120 - price), { bought, gold: sr.P[sp].gold });
    const g = sr.P[sp].gold, dk2 = sr.P[sp].deck.length;
    const saved = cloneRun(sr);
    check(`${tag}：存读档后状态一致（钱已扣、待挑一张）`, runSum(saved) === runSum(sr) && saved.P[sp].gold === g && saved.step.after.length === 1);
    go(sr, { t: 'splitLeave', pid: sp }, by(sp)); go(sr, { t: 'splitCamp', pid: cp, k: 'smith' }, by(cp)); go(sr, { t: 'splitJoin', pid: 'p1' }, by('p1'));
    const pk = viewOf(sr, sp);
    check(`${tag}：汇合后逛店的人挑自己的牌、必须挑`, !!pk && pk.t === 'pick' && pk.mode === 'remove' && pk.pid === sp && pk.by === sp && !pk.optional && !go(sr, { t: 'pkSkip', pid: sp }, by(sp)).ok);
    if (mode === 'single' && sr.step && sr.step.mode === 'upgrade') { go(sr, { t: 'pkSkip', pid: cp }); }
    go(sr, { t: 'pkSel', pid: sp, u: sr.P[sp].deck[0].u }, by(sp)); go(sr, { t: 'pkGo', pid: sp }, by(sp));
    check(`${tag}：删掉的是逛店的人的牌、不再扣钱、搭档牌组不动`, sr.P[sp].deck.length === dk2 - 1 && sr.P[sp].gold === g && sr.P[cp].deck.length === dc && sr.P[sp].removes === 1 && dk2 >= dk);
  }
  { const sr = flow.newRun(45, { p1: 'lutia', p2: 'gunner' }, 'single'); sr.steps = []; sr.step = flow.mkSplit(); sr.P.p1.gold = 50;
    go(sr, { t: 'splitAssign', pid: 'p1', who: 'p1' });
    const r = go(sr, { t: 'splitRemove', pid: 'p1' });
    check('分头删卡：钱不够 → 拒绝、原因说清、不扣钱不占名额', !r.ok && /金币不够/.test(r.reason) && sr.P.p1.gold === 50 && !sr.step.rm && !sr.step.after.length, r); }

  // 单人双控的共修：两栏同屏（commands.pickPair），一次确认两栏；局域网不走这里（各进各的车道）
  const sc = flow.newRun(44, { p1: 'lutia', p2: 'gunner' }, 'single');
  sc.steps = []; sc.step = flow.mkCamp(false);
  go(sc, { t: 'camp', pid: 'p1', who: 'p1', k: 'cotrain' }); go(sc, { t: 'camp', pid: 'p2', who: 'p2', k: 'cotrain' }); go(sc, { t: 'campGo', pid: 'p1' });
  const a1 = sc.step, a2 = pickPair(sc, a1);
  check('单人共修：两张选牌连成一对（1P 替 2P、2P 替 1P）', !!(a1 && a1.t === 'pick' && a2 && a1.by === 'p1' && a1.pid === 'p2' && a2.by === 'p2' && a2.pid === 'p1'), a1);
  const up = (P) => P.deck.find((x) => !x.up && core.CARDS[x.id] && core.CARDS[x.id].linked);
  const u1 = up(sc.P.p2), u2 = up(sc.P.p1);
  if (a2 && u1 && u2) {
    const sel1 = go(sc, { t: 'pkSel', pid: 'p1', u: u1.u }).ok, half = go(sc, { t: 'pkGo', pid: 'p1', both: true });
    check('单人共修：只选一栏不能确认（说清谁还没选）', sel1 && !half.ok && /还没选/.test(half.reason) && sc.step === a1, half);
    check('单人共修：第二栏用 k = 1 选', go(sc, { t: 'pkSel', pid: 'p1', k: 1, u: u2.u }).ok && a2.sel === u2.u);
    check('单人共修：一次确认两栏都升级、两步都走完', go(sc, { t: 'pkGo', pid: 'p1', both: true }).ok && u1.up && u2.up && sc.step !== a1 && sc.step !== a2);
  } else check('单人共修：起始牌组里有联动牌可升', false, { a2: !!a2, u1: !!u1, u2: !!u2 });
  const nc = flow.newRun(44, { p1: 'lutia', p2: 'gunner' }, 'net');
  nc.steps = []; nc.step = flow.mkCamp(false);
  for (const p of ['p1', 'p2']) go(nc, { t: 'camp', pid: p, who: p, k: 'cotrain' }, p);
  go(nc, { t: 'campGo', pid: 'p1' }, 'p1'); go(nc, { t: 'campGo', pid: 'p2' }, 'p2');
  check('局域网共修：不成对（两张选牌各进各的车道）', laneOf(nc, 'p1').length === 1 && laneOf(nc, 'p2').length === 1 && !pickPair(nc, laneOf(nc, 'p1')[0]));
}

/* ====================== 4b. 每人自己的当前步骤：车道 / 先到地图的边界（零碎交互岗 2026-11-21） ====================== */
{
  const fx = { toast() {}, gain() {} };
  const go = (run, c, by) => applyRunCmd(run, c, fx, by ? { by } : undefined);
  const mkNet = (seed) => { const r = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'net'); r.step = null; r.steps = []; return r; };
  const pick = (by, pid) => flow.mkPickStep({ mode: 'upgrade', pid: pid || by, by, title: '锻星' });
  // ① 车道里有人挑牌时战斗不开：另一人看他挑；挑完两人一起看到战斗
  {
    const r = mkNet(21), pk = pick('p1');
    r.lanes = { p1: [pk], p2: [] };
    r.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '', bonus: 0 };
    check('车道：战斗等挑牌的人（1P 看自己的选牌、2P 旁观 1P 的选牌）', viewOf(r, 'p1') === pk && viewOf(r, 'p2') === pk);
    check('车道：旁观者不能替他挑', !go(r, { t: 'pkSkip', pid: 'p2' }, 'p2').ok);
    check('车道：actOwner 按本机看到的步骤给选牌按钮归属', actOwner(r, 'pick', 'pkGo', '', 'p2') === 'p1' && actOwner(r, 'pick', 'pkGo', '', 'p1') === 'p1');
    check('车道：挑完（跳过）出车道', go(r, { t: 'pkSkip', pid: 'p1' }, 'p1').ok && !laneOf(r, 'p1').length);
    check('车道：两人车道都空 → 一起看到战斗', viewOf(r, 'p1') === r.step && viewOf(r, 'p2') === r.step && r.step.t === 'battle');
  }
  // ② 共享步骤走完、一人还在车道：另一人在地图上可以先投票；mapFollow / 出发要等两人都回到地图；分歧只在两人都在地图时计时
  {
    const r = mkNet(22), pk = pick('p2');
    r.lanes = { p1: [], p2: [pk] };
    const rk = r.dial && !r.map.line ? dialReachSet(r) : r.map.kids[r.pos];
    const k = rk[0], k2 = rk[1] || k;
    check('车道：先回地图的人看到地图', viewOf(r, 'p1') === null && viewOf(r, 'p2') === pk && !onMap(r));
    check('车道：先回地图的人投票只记下', go(r, { t: 'vote', pid: 'p1', node: k }, 'p1').ok && r.pos === 'S' && r.mv.p1 === k);
    check('车道：还在挑牌的人不能投、不能"跟着走"', !go(r, { t: 'vote', pid: 'p2', node: k }, 'p2').ok && !go(r, { t: 'mapFollow', pid: 'p2' }, 'p2').ok);
    check('车道：没回地图时没有分歧计时', pendingSplit(r) === null);
    go(r, { t: 'pkSkip', pid: 'p2' }, 'p2');
    check('车道：挑完 → 两人都在地图', onMap(r) && viewOf(r, 'p2') === null);
    check('车道：后到的人投不同节点 → 分歧（从这时起计时）', go(r, { t: 'vote', pid: 'p2', node: k2 }, 'p2').ok && (k2 === k ? r.pos === k : pendingSplit(r) === 'map'));
  }
  // ③ 转为单人：车道里的选牌按 1P → 2P 排回共享队列最前面，之后单人依次走
  {
    const r = mkNet(23), a = pick('p1'), b = pick('p2');
    r.lanes = { p1: [a], p2: [b] }; r.step = { t: 'camp', ch: { p1: null, p2: null }, two: { p1: [], p2: [] } }; r.steps = [];
    unlane(r);
    check('转为单人：车道排回队列（1P → 2P → 原来的共享步骤）', !r.lanes && r.step === a && r.steps[0] === b && r.steps[1].t === 'camp', [r.step && r.step.t, r.steps.map((x) => x.t)]);
  }
  // ④ 先到地图：只在后面没有别的步骤时（精英 = 星匣 → 奖励；首领 = 奖励 → 首领遗物 → 碎片 → 虫洞）；营地、碎片、虫洞不先走
  {
    const r = mkNet(24);
    r.step = flow.mkReward('战斗胜利', 'card', 0, { p1: ['strike'], p2: ['strike'] });
    go(r, { t: 'rpick', pid: 'p1', who: 'p1', ref: 0 }, 'p1');
    r.steps = [{ t: 'frag' }];
    go(r, { t: 'rnext', pid: 'p1' }, 'p1');
    check('先到地图：后面还有步骤时不先走', !aheadOf(r, 'p1') && viewOf(r, 'p1') === r.step);
    r.steps = [];
    check('先到地图：后面没步骤了就先走', aheadOf(r, 'p1') && viewOf(r, 'p1') === null && viewOf(r, 'p2') === r.step);
    check('先到地图：取消准备（"回去改选"）回到奖励页', go(r, { t: 'unbar', pid: 'p1' }, 'p1').ok && viewOf(r, 'p1') === r.step);
    const c = mkNet(25);
    c.step = flow.mkCamp(false);
    go(c, { t: 'camp', pid: 'p1', who: 'p1', k: 'rest' }, 'p1'); go(c, { t: 'campGo', pid: 'p1' }, 'p1');
    check('营地点了结算不先走（结算可能还要挑牌）', c.step.bar.p1 && !aheadOf(c, 'p1') && viewOf(c, 'p1') === c.step);
    // 单人双控：viewOf = 共享步骤，没有车道 / 先走
    const s = flow.newRun(26, { p1: 'lutia', p2: 'gunner' }, 'single');
    check('单人双控：两人看到同一个共享步骤', viewOf(s, 'p1') === s.step && viewOf(s, 'p2') === s.step && !aheadOf(s, 'p1'));
  }
  // ⑤ 营地两人都锻星（局域网）：结算后两张选牌各进各的车道，共享队列走完 → 两人同时挑
  {
    const r = mkNet(27);
    r.step = flow.mkCamp(false);
    for (const p of ['p1', 'p2']) { go(r, { t: 'camp', pid: p, who: p, k: 'smith' }, p); }
    go(r, { t: 'campGo', pid: 'p1' }, 'p1'); go(r, { t: 'campGo', pid: 'p2' }, 'p2');
    check('营地两人都锻星：两张选牌并行（各在自己的车道）', laneOf(r, 'p1').length === 1 && laneOf(r, 'p2').length === 1 && r.step === null && viewOf(r, 'p1').by === 'p1' && viewOf(r, 'p2').by === 'p2');
    const u2 = r.P.p2.deck.find((x) => flow.upgradable(r, x)).u;
    go(r, { t: 'pkSel', pid: 'p2', u: u2 }, 'p2');
    check('车道：两人各点各的，互不影响', laneOf(r, 'p2')[0].sel === u2 && laneOf(r, 'p1')[0].sel == null);
    go(r, { t: 'pkGo', pid: 'p2' }, 'p2');
    check('车道：2P 先升级完回地图，1P 还在挑', r.P.p2.deck.find((x) => x.u === u2).up === true && viewOf(r, 'p2') === null && viewOf(r, 'p1').t === 'pick');
  }
  // ⑥ 先离开商队的人在地图上照样能回应搭档的"买给你"报价（shared 指令看共享步骤）
  {
    const r = mkNet(28);
    r.step = flow.mkShop(r, rngOf(r));
    r.P.p2.gold = 999;
    go(r, { t: 'leaveShop', pid: 'p1' }, 'p1');
    check('商店：1P 离开后先到地图', aheadOf(r, 'p1') && viewOf(r, 'p1') === null);
    const w = r.step.shelf.p2.findIndex((x) => !x.sold);
    const off = go(r, { t: 'buy', pid: 'p2', where: 'shp2', i: w, to: 'p1' }, 'p2');
    const of = (r.step.offers || [])[0];
    check('商店：2P 给已离开的 1P 报价', off.ok && !!of && of.to === 'p1', off);
    if (of) check('商店：1P 在地图上"收下"（offerAns 看共享步骤）', go(r, { t: 'offerAns', pid: 'p1', id: of.id, yes: true }, 'p1').ok && !(r.step.offers || []).length);
    check('商店："回商店"（取消准备）= 回来接着逛', go(r, { t: 'unbar', pid: 'p1' }, 'p1').ok && viewOf(r, 'p1') === r.step && !r.step.left.p1);
  }
}

/* ====================== 4c. 重打本局 + 主机读档回到同一步（防 SL v1，玩法系统 2026-11-21） ======================
 * 一方发起 → 另一方确认才执行（主机权威）；拒绝 / 撤回 / 超时（主机 RST_MS 后发 rstCancel）取消；执行后两端校验和一致、等于原局开局。
 * 主机"继续上一局"：存档里的当前步骤原样回来，没定下来的屏障 / 投票作废。 */
{
  const W = makeWorld(5);
  const saves = { host: null, client: null };
  const toasts = { h: [], c: [] };
  const HL = W.link({ role: 'host', ver: NET_VERSION }), CL = W.link({ role: 'join', ver: NET_VERSION });
  const host = createHostSession({ link: HL, core, timers: W.T, seed: () => 321, fx: { toast: (m) => toasts.h.push(m), gain() {} }, save: (run) => { saves.host = JSON.stringify(run); } });
  const client = createClientSession({ link: CL, core, timers: W.T, fx: { toast: (m) => toasts.c.push(m), gain() {} }, save: (run) => { saves.client = JSON.stringify(run); } });
  const rej = { h: [], c: [] };
  host.on('reject', (r) => rej.h.push(r.reason)); client.on('reject', (r) => rej.c.push(r.reason));
  HL.open(); W.flush(); CL.query.room = host.S.code; CL.open(); W.flush();
  host.lobbyPick('lutia'); W.flush(); client.lobbyPick('gunner'); W.flush();
  check('重打：主机出发', host.startRun() === '' && (W.flush(), !!client.run));
  check('重打：开局即存档（主机）', !!saves.host && runSum(JSON.parse(saves.host)) === runSum(host.run));
  const start = stableStringify(host.run), startSum = runSum(host.run);
  const same = () => runSum(host.run) === runSum(client.run);
  // 造一点进度（主机直接改 + 主动下发快照）
  host.run.P.p1.gold += 50; host.run.floor = 2; host.resync(); W.flush();
  check('重打：有进度、两端一致', runSum(host.run) !== startSum && same());
  // ① 主机发起 → 客户端看到请求 → 客户端拒绝：取消，进度不变
  host.cmd({ t: 'rstAsk' }); W.flush();
  check('重打：主机发起后两端都看到待确认的请求', host.run.rst && host.run.rst.by === 'p1' && client.run.rst && client.run.rst.by === 'p1' && same());
  const rb = rej.h.length; host.cmd({ t: 'rstAns', yes: true }); W.flush();
  check('重打：发起人不能替搭档确认', rej.h.length === rb + 1 && !!host.run.rst);
  client.cmd({ t: 'rstAns', yes: false }); W.flush();
  check('重打：搭档拒绝 → 取消、进度不变', !host.run.rst && host.run.P.p1.gold === JSON.parse(start).P.p1.gold + 50 && same() && toasts.c.some((t) => /没有同意重打/.test(t)));
  // ② 主机发起 → 撤回
  host.cmd({ t: 'rstAsk' }); W.flush(); host.cmd({ t: 'rstCancel' }); W.flush();
  check('重打：发起人撤回 → 取消', !host.run.rst && !client.run.rst && same());
  // ③ 客户端发起 → 主机 RST_MS 内不回应 → 超时取消（主机发 rstCancel why: timeout）
  client.cmd({ t: 'rstAsk' }); W.flush();
  check('重打：客户端发起，主机看到请求', host.run.rst && host.run.rst.by === 'p2');
  W.advance(RST_MS - 10); W.flush();
  check('重打：超时之前请求还在', !!host.run.rst);
  W.advance(20); W.flush();
  check('重打：超时 → 主机取消、两端一致', !host.run.rst && !client.run.rst && same() && toasts.h.some((t) => /没有回应/.test(t)));
  // ④ 客户端发起 → 主机同意：执行；两端都等于原局开局（逐位），存档跟着换
  client.cmd({ t: 'rstAsk' }); W.flush();
  host.cmd({ t: 'rstAns', yes: true }); W.flush();
  check('重打：同意 → 两端都回到原局开局（逐位一致）', stableStringify(host.run) === start && runSum(client.run) === startSum && same(), [runSum(host.run), startSum]);
  check('重打：主机存档 / 客户端副本都换成新开局', runSum(JSON.parse(saves.host)) === startSum && runSum(JSON.parse(saves.client)) === startSum);
  check('重打：超时计时器已清（不会在新局里误发取消）', !host.S.rstT);
  // ⑤ 两人先后都点"重打" = 同意
  host.run.P.p2.gold += 7; host.resync(); W.flush();
  host.cmd({ t: 'rstAsk' }); W.flush(); client.cmd({ t: 'rstAsk' }); W.flush();
  check('重打：两人都发起 = 同意，执行', runSum(host.run) === startSum && same());
  // ⑥ 战斗中不能发起
  const bt = cloneRun(host.run); bt.step = { t: 'battle', kind: 'fight', enc: 'E1', tag: '' };
  const rbt = applyRunCmd(bt, { t: 'rstAsk', pid: 'p2' }, null, { by: 'p2' });
  check('重打：战斗中拒绝', !rbt.ok && /战斗中/.test(rbt.reason), rbt);
  check('重打：owner 表（回应归对方、撤回归发起人）', (() => { const r = cloneRun(host.run); r.rst = { by: 'p1' }; return cmdOwner(r, { t: 'rstAns', pid: 'p2' }) === 'p2' && cmdOwner(r, { t: 'rstCancel', pid: 'p1' }) === 'p1'; })());
  // ⑧ 主机"回到主页"（防 SL v1 · 2026-11-21）：先告诉搭档 → 断开连接、不发 bye（房间保留）→ 新的主机会话带原房间码 / 凭据读档 → 客户端自动回到同一步
  {
    const pres = []; client.on('pres', (p) => pres.push(p));
    host.cmd({ t: 'rstAsk' }); W.flush();
    host.homeNotice(); W.flush();
    check('回到主页：客户端收到"主机回主页了"', pres.some((p) => p && p.home));
    check('回到主页：主机的重打超时计时器停掉', !host.S.rstT);
    const snapH = JSON.stringify(host.run), q = Object.assign({}, HL.query);
    HL.drop(); W.flush();
    check('回到主页：客户端看到主机断开（不是关房）', client.S.host === false && !rej.c.some((r) => /hostGone/.test(String(r))));
    const HL3 = W.link(q);
    const host3 = createHostSession({ link: HL3, core, timers: W.T, save: () => {} });
    HL3.open(); host3.resumeRun(flow.migrateRun(JSON.parse(snapH))); W.flush();
    check('回到主页后"继续上一局"：原房间码、客户端自动回来、两端同一步', host3.S.code === q.room && host3.S.peer && runSum(client.run) === runSum(host3.run) && client.run.step && client.run.step.t === JSON.parse(snapH).step.t, { code: [host3.S.code, q.room], peer: host3.S.peer });
    check('回到主页后"继续上一局"：没回应的重打请求作废', host3.run.rst === null && client.run.rst === null);
  }
  // ⑦ 主机读档（"继续上一局"）：回到存档时的同一步；屏障 / 投票作废
  const hr = host.run;
  hr.step = { t: 'reward', title: 't', kind: 'card', gold: 0, cols: { p1: { opts: [{ id: 'strike', gave: false, up: false }], recv: null, pick: 'strike', done: true, none: false, locked: false }, p2: { opts: [{ id: 'strike', gave: false, up: false }], recv: null, pick: null, done: false, none: false, locked: false } }, withdrawn: { p1: false, p2: false }, bar: { p1: true, p2: false } };
  hr.mv = { at: hr.pos, p1: 'x', p2: null, split: false };
  const snapJ = JSON.stringify(hr);
  const W2 = makeWorld(6);
  const H2L = W2.link({ role: 'host', ver: NET_VERSION });
  const host2 = createHostSession({ link: H2L, core, timers: W2.T, save: () => {} });
  H2L.open(); W2.flush();
  host2.resumeRun(flow.migrateRun(JSON.parse(snapJ)));
  check('主机读档：回到存档时的同一步（奖励页、选择还在）', host2.run.step && host2.run.step.t === 'reward' && host2.run.step.cols.p1.pick === 'strike');
  check('主机读档：屏障 / 地图投票 / 重打请求作废（两人重新确认）', !host2.run.step.bar && host2.run.mv === null && host2.run.rst === null && host2.run.mode === 'net');
}

/* ====================== 5. 真 WebSocket（tools/lan/ws.mjs）冒烟：本机随机端口，node 自带的 WebSocket 客户端 ====================== */
if (typeof WebSocket === 'function') {
  const http = await import('node:http');
  const { attachLan } = await import('../lan/ws.mjs');
  const srv = http.createServer((req, res) => { if (!lan.handleInfo(req, res)) { res.writeHead(404); res.end(); } });
  const lan = attachLan(srv, { log: () => {} });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port, base = `ws://127.0.0.1:${port}/lan-ws`;
  const open = (q) => new Promise((res) => {
    const ws = new WebSocket(base + '?' + new URLSearchParams(q)), got = [];
    ws.onmessage = (e) => got.push(JSON.parse(e.data));
    ws.onopen = () => res({ ws, got });
    ws.onerror = () => res({ ws, got, err: true });
  });
  const until = async (f, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
  const h = await open({ role: 'host', ver: 'VX' });
  await until(() => h.got.some((m) => m.k === 'room'));
  const code = (h.got.find((m) => m.k === 'room') || {}).code;
  check('真 WebSocket：建房', !!code, h.got);
  const c = await open({ role: 'join', ver: 'VX', room: code });
  await until(() => c.got.some((m) => m.k === 'joined'));
  check('真 WebSocket：入座', c.got.some((m) => m.k === 'joined'));
  const big = { k: 'rsnap', seq: 0, run: { pad: 'x'.repeat(200000) } };   // 大于 64KB：走 64 位长度帧
  h.ws.send(JSON.stringify(big));
  await until(() => c.got.some((m) => m.k === 'rsnap'));
  check('真 WebSocket：大报文转发（> 64KB）', c.got.some((m) => m.k === 'rsnap' && m.run.pad.length === 200000));
  c.ws.send(JSON.stringify({ k: 'hb', iv: 5000 }));
  await until(() => c.got.some((m) => m.k === 'hb'));
  check('真 WebSocket：心跳回应', c.got.some((m) => m.k === 'hb'));
  const info = await (await fetch(`http://127.0.0.1:${port}/lan-info`)).json();
  check('局域网地址查询', Array.isArray(info.ips) && info.port === port, info);
  c.ws.close();
  await until(() => h.got.some((m) => m.k === 'peer' && m.on === false));
  check('真 WebSocket：断开通知主机', h.got.some((m) => m.k === 'peer' && m.on === false));
  h.ws.close(); lan.close(); srv.close();
}

console.log(`${fails ? 'FAIL' : 'PASS'} 局域网联机单测：通过 ${passes}，失败 ${fails}`);
process.exit(fails ? 1 : 0);
