/* 局域网联机 · 浏览器端连接（WebSocket + 心跳 + 断线自动重连）。实现会话层要的 link 接口 {send(m), on(fn)}。
 * 心跳：页面可见 5 秒一次、隐藏 20 秒一次（低频 setTimeout 链，不是常驻 rAF；会话结束即停）；
 *       超过 3 个间隔没收到任何报文 = 断线 → 关掉重连（退避 1 → 2 → 4 → 8 秒）。
 * 致命错误（版本不一致、房间不存在、满员、凭据不对、主机关房）不再重连，交给界面说明原因。 */
import { encode, decode } from './protocol.js';
import { WS_PATH, HB_VISIBLE, HB_HIDDEN, HB_MISS } from './consts.js';

const FATAL = new Set(['ver', 'noRoom', 'full', 'token', 'hostGone', 'bad']);

/**
 * @param {Object} o
 * @param {string} o.addr        主机地址 "host:port"（缺省当前页面的 location.host）
 * @param {Object} o.query       {role, ver, room?, token?}
 * @param {Window} [o.win]
 * @param {(st: string, info?: Object) => void} [o.onState]   'connecting' | 'open' | 'retry' | 'failed' | 'closed'
 */
export function createWsLink(o) {
  const win = o.win || globalThis;
  const doc = win.document;
  const q = Object.assign({}, o.query);
  const fns = [];
  let ws = null, user = false, fatal = null, hbT = 0, rcT = 0, lastRx = 0, tries = 0, state = 'idle';
  const iv = () => (doc && doc.hidden ? HB_HIDDEN : HB_VISIBLE);
  const setState = (s, info) => { state = s; if (o.onState) { try { o.onState(s, info); } catch (e) { /* */ } } };

  function url() {
    const addr = o.addr || (win.location && win.location.host) || 'localhost:5299';
    const proto = win.location && win.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const p = new URLSearchParams();
    for (const k of ['role', 'ver', 'room', 'token']) if (q[k]) p.set(k, q[k]);
    return `${proto}//${addr}${WS_PATH}?${p.toString()}`;
  }

  function connect() {
    clearTimeout(rcT); rcT = 0;
    if (user || fatal) return;
    setState(tries ? 'retry' : 'connecting', { tries });
    let s;
    try { s = new win.WebSocket(url()); } catch (e) { schedule(); return; }
    ws = s;
    s.onopen = () => { if (ws !== s) return; tries = 0; lastRx = Date.now(); setState('open'); beat(true); };
    s.onmessage = (e) => {
      if (ws !== s) return;
      lastRx = Date.now();
      const m = decode(typeof e.data === 'string' ? e.data : '');
      if (!m) return;
      if (m.k === 'hb') return;
      if (m.k === 'room' || m.k === 'joined') { q.room = m.code; q.token = m.token; }
      // 已经入过座的客户端（有凭据）遇到"房间不存在" = 中继重启过、主机还没回来：继续退避重连，不当致命错误
      if (m.k === 'err' && FATAL.has(m.code) && !(m.code === 'noRoom' && q.role === 'join' && q.token)) fatal = m.code;
      for (const f of fns.slice()) { try { f(m); } catch (err) { if (win.console) console.error('[net] link', err); } }
    };
    s.onclose = () => {
      if (ws !== s) return;
      ws = null; clearTimeout(hbT); hbT = 0;
      if (user) { setState('closed'); return; }
      if (fatal) { setState('failed', { code: fatal }); return; }
      schedule();
    };
    s.onerror = () => { /* onclose 会跟着来 */ };
  }
  function schedule() {
    tries++;
    const ms = Math.min(8000, 1000 * Math.pow(2, Math.min(3, tries - 1)));
    setState('retry', { tries, ms });
    rcT = setTimeout(connect, ms);
  }
  /** 心跳：发一次 + 检查对端是否还活着；下一次按当前可见性定间隔。 */
  function beat(now) {
    clearTimeout(hbT); hbT = 0;
    if (!ws || ws.readyState !== 1) return;
    const i = iv();
    if (!now && Date.now() - lastRx > HB_MISS * i + 1000) { try { ws.close(); } catch (e) { /* */ } return; }
    try { ws.send(encode({ k: 'hb', iv: i })); } catch (e) { /* */ }
    hbT = setTimeout(() => beat(false), i);
  }
  const onVis = () => beat(true);   // 可见性变了：立刻按新间隔报一次（中继据此放宽 / 收紧超时）
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);

  connect();
  return {
    send(m) { if (ws && ws.readyState === 1) { ws.send(encode(m)); return true; } return false; },
    on(fn) { fns.push(fn); },
    get state() { return state; },
    get query() { return Object.assign({}, q); },
    get fatal() { return fatal; },
    /** 手动重连（"重试"按钮）：清掉致命错误标记。 */
    retry() { fatal = null; tries = 0; if (ws) { try { ws.close(); } catch (e) { /* */ } } else connect(); },
    close(bye) {
      user = true;
      clearTimeout(hbT); clearTimeout(rcT); hbT = rcT = 0;
      if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
      if (ws) { try { if (bye && ws.readyState === 1) ws.send(encode({ k: 'bye' })); ws.close(1000, 'bye'); } catch (e) { /* */ } }
      ws = null;
    },
  };
}
