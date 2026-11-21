/* 局域网联机 · 常量（无依赖：浏览器、node 单测、tools/lan_server.mjs、vite 插件共用）。 */

/** 协议修订号：报文形状变了就 +1（进 NET_VERSION）。 */
export const PROTO_V = 1;
/** 独立联机服务的缺省端口（tools/lan_server.mjs）；开发服务器把联机挂在自己的端口（5299）上。 */
export const LAN_PORT = 5301;
/** WebSocket 路径（开发服务器与独立服务器相同）。 */
export const WS_PATH = '/lan-ws';
/** 局域网地址查询（中继给出本机的 IPv4 列表，浏览器自己拿不到）。 */
export const INFO_PATH = '/lan-info';

/** 房间码：4 位，去掉易混字符（0/O、1/I/L）。 */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const isCode = (s) => typeof s === 'string' && s.length === 4 && [...s].every((ch) => CODE_CHARS.includes(ch));
export const normCode = (s) => String(s || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 4);

/** FNV-1a 32 位（按 UTF-16 码元），8 位十六进制；只用 Math.imul，各端结果一致（与 core.serial.fnv1a 同算法）。 */
export function hashText(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 心跳：页面可见 5 秒一次，隐藏 20 秒一次；对端超过 3 个间隔没有任何报文 = 断线。 */
export const HB_VISIBLE = 5000;
export const HB_HIDDEN = 20000;
export const HB_MISS = 3;
/** 主机断线后房间保留多久（主机刷新页面 / 读档重开时用原房间码，客户端自动回来）。 */
export const ROOM_GRACE = 10 * 60 * 1000;

/** 拒绝原因（中继 / 会话层；规则层的原因是中文句子，直接显示）。 */
export const NET_ERR = Object.freeze({
  VER: 'ver',          // 版本不一致（带 host / you 两端版本串）
  NO_ROOM: 'noRoom',   // 房间码不存在
  FULL: 'full',        // 房间已满
  BAD: 'bad',          // 报文格式错误
  HOST_GONE: 'hostGone',
  TOKEN: 'token',      // 重连凭据不对
});
export const ERR_TEXT = Object.freeze({
  ver: '两边的游戏版本不一样：请两台电脑用同一份游戏（同一次构建 / 同一个开发服务器）',
  noRoom: '找不到这个房间：检查房间码，或请主机重新建房',
  full: '房间里已经有两个人了',
  bad: '收到了看不懂的消息',
  hostGone: '主机已经关闭了房间',
  token: '重连凭据不对：请重新加入',
});
