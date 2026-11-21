/* 局域网联机 · 中继与大厅（纯逻辑，不碰网络：tools/lan/ws.mjs 把真连接接进来，node 单测用内存连接）。
 * 设计文档 doc/twin-spire/design/局域网联机_v1.md §2。
 * 中继不懂规则：只管房间码、座位、版本校验、心跳与断线通知，然后把主机 ↔ 客户端的报文原样转发。
 * 连接对象 conn = { send(text), close(code?, reason?) }；查询参数 q = { role: 'host'|'join', ver, room?, token? }。 */
import { CODE_CHARS, isCode, normCode, NET_ERR, HB_VISIBLE, HB_MISS, ROOM_GRACE } from './consts.js';

/** 搭档断线后座位保留多久（期间别人不能占座；带凭据的本人随时可回）。 */
const GUEST_HOLD = 30 * 1000;

/**
 * @param {Object} [o]
 * @param {() => number} [o.now]     毫秒时钟（单测注入）
 * @param {() => number} [o.rand]    [0,1) 随机（房间码 / 凭据；单测注入）
 * @param {(msg: string) => void} [o.log]
 */
export function createRelay(o) {
  o = o || {};
  const now = o.now || (() => Date.now());
  const rand = o.rand || Math.random;
  const log = o.log || (() => {});
  const rooms = new Map();          // code → room
  const conns = new Map();          // conn → {room, seat: 'host'|'guest', seen, iv}

  const send = (conn, m) => { if (!conn) return; try { conn.send(JSON.stringify(m)); } catch (e) { /* 对端已断 */ } };
  const token = () => { let s = ''; for (let i = 0; i < 16; i++) s += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rand() * 32)]; return s; };
  function newCode() {
    for (let n = 0; n < 200; n++) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
    throw new Error('房间码用完了');
  }
  function reject(conn, code, extra) { send(conn, Object.assign({ k: 'err', code }, extra || {})); try { conn.close(4000, code); } catch (e) { /* */ } }
  function bind(conn, room, seat, ver) { conns.set(conn, { room, seat, seen: now(), iv: HB_VISIBLE, ver }); room[seat] = conn; }

  /** 新连接。返回 true = 已入座。 */
  function open(conn, q) {
    q = q || {};
    const ver = String(q.ver || '');
    if (!ver) { reject(conn, NET_ERR.BAD); return false; }
    if (q.role === 'host') {
      const want = normCode(q.room);
      let room = isCode(want) ? rooms.get(want) : null;
      if (room) {
        // 主机回来（刷新页面 / 读档重开）：凭据一致才接回原房间
        if (room.hostToken !== q.token) { reject(conn, NET_ERR.TOKEN); return false; }
        if (room.host) { const old = room.host; conns.delete(old); try { old.close(4001, 'replaced'); } catch (e) { /* */ } }
        room.ver = ver; room.hostGoneAt = 0;
      } else {
        // 新房间；带着旧房间码和凭据来（中继重启过）时沿用原码，客户端的自动重连能直接回来
        const code = isCode(want) && q.token ? want : newCode();
        room = { code, ver, host: null, guest: null, hostToken: q.token && isCode(want) ? String(q.token) : token(), guestToken: null, hostGoneAt: 0, guestGoneAt: 0 };
        rooms.set(code, room);
      }
      bind(conn, room, 'host', ver);
      send(conn, { k: 'room', code: room.code, token: room.hostToken });
      if (room.guest) { send(conn, { k: 'peer', who: 'guest', on: true }); send(room.guest, { k: 'peer', who: 'host', on: true }); }
      log(`[relay] 主机入座 ${room.code}`);
      return true;
    }
    if (q.role === 'join') {
      const room = rooms.get(normCode(q.room));
      if (!room) { reject(conn, NET_ERR.NO_ROOM); return false; }
      if (room.ver !== ver) { reject(conn, NET_ERR.VER, { host: room.ver, you: ver }); return false; }
      const tk = q.token ? String(q.token) : '';
      if (room.guest) {
        // 座位上有人：同一凭据 = 本人重连（替换旧连接）；否则满员
        if (!tk || tk !== room.guestToken) { reject(conn, NET_ERR.FULL); return false; }
        const old = room.guest; conns.delete(old); try { old.close(4001, 'replaced'); } catch (e) { /* */ }
      } else if (room.guestToken && tk !== room.guestToken && now() - room.guestGoneAt < GUEST_HOLD) {
        // 搭档刚断线：座位先给他留一会儿（刷新页面、换网络后带凭据回来）
        reject(conn, NET_ERR.FULL); return false;
      }
      if (tk !== room.guestToken || !room.guestToken) room.guestToken = tk || token();
      bind(conn, room, 'guest', ver);
      send(conn, { k: 'joined', seat: 'p2', code: room.code, token: room.guestToken, host: !!room.host });
      if (room.host) send(room.host, { k: 'peer', who: 'guest', on: true });
      log(`[relay] 客户端入座 ${room.code}`);
      return true;
    }
    reject(conn, NET_ERR.BAD);
    return false;
  }

  /** 收到一条文本报文：心跳当场回，其余原样转给对端（中继不解释内容，只要求是带 k 的 JSON 对象）。 */
  function message(conn, text) {
    const c = conns.get(conn);
    if (!c) return;
    c.seen = now();
    let m = null;
    try { m = JSON.parse(text); } catch (e) { m = null; }
    if (!m || typeof m !== 'object' || typeof m.k !== 'string') { send(conn, { k: 'err', code: NET_ERR.BAD }); return; }
    if (m.k === 'hb') { if (Number.isInteger(m.iv) && m.iv > 0 && m.iv <= 120000) c.iv = m.iv; send(conn, { k: 'hb' }); return; }
    const room = c.room;
    if (m.k === 'bye') {
      if (c.seat === 'host') { closeRoom(room, NET_ERR.HOST_GONE); return; }
      room.guestToken = null;
      conns.delete(conn); room.guest = null;
      if (room.host) send(room.host, { k: 'peer', who: 'guest', on: false, bye: true });
      try { conn.close(1000, 'bye'); } catch (e) { /* */ }
      return;
    }
    const to = c.seat === 'host' ? room.guest : room.host;
    if (to) { try { to.send(text); } catch (e) { /* 对端已断，等 close */ } }
  }

  /** 连接断了（或被心跳判死）。 */
  function close(conn) {
    const c = conns.get(conn);
    if (!c) return;
    conns.delete(conn);
    const room = c.room;
    if (room[c.seat] !== conn) return;          // 已被同凭据的新连接替换
    room[c.seat] = null;
    if (c.seat === 'host') { room.hostGoneAt = now(); if (room.guest) send(room.guest, { k: 'peer', who: 'host', on: false }); }
    else { room.guestGoneAt = now(); if (room.host) send(room.host, { k: 'peer', who: 'guest', on: false }); }
    log(`[relay] ${c.seat === 'host' ? '主机' : '客户端'}断开 ${room.code}`);
  }

  function closeRoom(room, why) {
    rooms.delete(room.code);
    for (const seat of ['host', 'guest']) {
      const k = room[seat];
      if (!k) continue;
      conns.delete(k);
      if (seat === 'guest') send(k, { k: 'err', code: why });
      try { k.close(1000, why); } catch (e) { /* */ }
    }
    log(`[relay] 关闭房间 ${room.code}（${why}）`);
  }

  /** 心跳巡检（服务器有连接时每 5 秒调一次）：超过 3 个心跳间隔没有任何报文 = 断线；主机离开超过保留时间的房间关掉。 */
  function sweep() {
    const t = now();
    for (const [conn, c] of [...conns]) {
      if (t - c.seen > HB_MISS * c.iv + 2000) { try { conn.close(4002, 'timeout'); } catch (e) { /* */ } close(conn); }
    }
    for (const room of [...rooms.values()]) if (!room.host && room.hostGoneAt && t - room.hostGoneAt > ROOM_GRACE) closeRoom(room, NET_ERR.HOST_GONE);
  }

  return {
    open, message, close, sweep,
    stats: () => ({ rooms: rooms.size, conns: conns.size }),
    room: (code) => { const r = rooms.get(code); return r ? { code: r.code, host: !!r.host, guest: !!r.guest, ver: r.ver } : null; },
  };
}
