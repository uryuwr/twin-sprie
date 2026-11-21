// 局域网联机 · 极简 WebSocket 服务端（RFC 6455，只收发文本帧；不引新依赖）+ 把连接接进中继（src/net/relay.js）。
// tools/lan_server.mjs（独立服务）与 tools/lan/vite_plugin.mjs（挂在开发服务器上）共用。
// 性能：没有常驻循环；只有在有连接时才挂一个 5 秒的心跳巡检定时器，最后一个连接断开即清掉。
import crypto from 'node:crypto';
import os from 'node:os';
import { createRelay } from '../../src/net/relay.js';
import { WS_PATH, INFO_PATH, LAN_PORT } from '../../src/net/consts.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 8 * 1024 * 1024;

/** 本机局域网 IPv4（排除回环、虚拟网卡里常见的 169.254 自动地址）。 */
export function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const a of nets[name] || []) {
      const v4 = a.family === 'IPv4' || a.family === 4;
      if (!v4 || a.internal || a.address.startsWith('169.254.')) continue;
      out.push({ ip: a.address, name });
    }
  }
  // 常见家用网段排前面（192.168 / 10 / 172.16–31），虚拟网卡（vEthernet / VMware / VirtualBox）排后面
  const virt = (n) => /vEthernet|VMware|VirtualBox|Hyper-V|WSL|docker|vbox|Loopback/i.test(n);
  const rank = (x) => (virt(x.name) ? 10 : 0) + (x.ip.startsWith('192.168.') ? 0 : x.ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** 把一个 http 升级请求变成 WebSocket 连接；返回 {send, close, onText, onClose}，握手失败返回 null。 */
function accept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  socket.setNoDelay(true);
  let buf = Buffer.alloc(0), frag = [], fragOp = 0, closed = false;
  const ls = { text: null, close: null };
  function frame(op, payload) {
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
    return Buffer.concat([head, payload]);
  }
  const api = {
    send(text) { if (!closed) socket.write(frame(1, Buffer.from(String(text), 'utf8'))); },
    ping() { if (!closed) socket.write(frame(9, Buffer.alloc(0))); },
    close(code, reason) {
      if (closed) return;
      closed = true;
      const r = Buffer.from(String(reason || '').slice(0, 100), 'utf8'), p = Buffer.alloc(2 + r.length);
      p.writeUInt16BE(code || 1000, 0); r.copy(p, 2);
      try { socket.write(frame(8, p)); socket.end(); } catch (e) { /* 已断 */ }
      if (ls.close) ls.close();
    },
    onText(fn) { ls.text = fn; },
    onClose(fn) { ls.close = fn; },
  };
  const gone = () => { if (closed) return; closed = true; if (ls.close) ls.close(); };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0, op = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; const big = buf.readBigUInt64BE(2); if (big > BigInt(MAX_FRAME)) { api.close(1009, 'too big'); socket.destroy(); return; } len = Number(big); off = 10; }
      if (len > MAX_FRAME) { api.close(1009, 'too big'); socket.destroy(); return; }
      if (!masked) { api.close(1002, 'unmasked'); socket.destroy(); return; }   // 客户端帧必须带掩码
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { api.close(1000, ''); return; }
      if (op === 9) { if (!closed) socket.write(frame(10, data)); continue; }
      if (op === 10) continue;
      if (op === 0 || op === 1 || op === 2) {
        if (op !== 0) { fragOp = op; frag = []; }
        frag.push(data);
        if (fin) { const all = Buffer.concat(frag); frag = []; if (fragOp === 1 && ls.text) ls.text(all.toString('utf8')); }
      }
    }
  });
  socket.on('close', gone);
  socket.on('end', gone);
  socket.on('error', gone);
  return api;
}

/**
 * 把联机挂到一个 http(s) 服务器上：WebSocket 升级（WS_PATH）+ 局域网地址查询（INFO_PATH，用 handleInfo 接进 http 请求处理）。
 * @returns {{relay, handleInfo(req, res): boolean, close()}}
 */
export function attachLan(server, o) {
  o = o || {};
  const log = o.log || ((m) => console.log(m));
  const relay = createRelay({ log });
  let sweepT = 0, live = 0;
  const arm = () => { if (!sweepT && live > 0) sweepT = setInterval(() => { relay.sweep(); if (live <= 0) { clearInterval(sweepT); sweepT = 0; } }, 5000); };
  server.on('upgrade', (req, socket) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname !== WS_PATH) return;                 // 别的升级（Vite HMR）不管
    const ws = accept(req, socket);
    if (!ws) return;
    live++; arm();
    const conn = { send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) };
    ws.onText((t) => relay.message(conn, t));
    ws.onClose(() => { live--; relay.close(conn); });
    relay.open(conn, { role: u.searchParams.get('role'), ver: u.searchParams.get('ver'), room: u.searchParams.get('room'), token: u.searchParams.get('token') });
  });
  function handleInfo(req, res) {
    const u = new URL(req.url, 'http://x');
    if (u.pathname !== INFO_PATH) return false;
    const addr = server.address(), port = (addr && addr.port) || o.port || LAN_PORT;
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ ips: lanAddresses().map((x) => x.ip), port, ws: WS_PATH, rooms: relay.stats().rooms }));
    return true;
  }
  return { relay, handleInfo, close() { if (sweepT) clearInterval(sweepT); sweepT = 0; } };
}
