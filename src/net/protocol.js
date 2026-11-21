/* 局域网联机 · 协议（报文 schema、版本号、编解码、稳定校验和）。
 * 设计文档：D:\workspace\html\doc\twin-spire\design\局域网联机_v1.md（§3 报文表）。
 * 只做局域网、主机权威：客户端只发"意图"（指令），主机校验并执行后编号广播；两端用同一份规则同序重放，校验和对账，
 * 对不上就由主机下发整份快照。本文件不碰 DOM、不碰网络，node 单测与浏览器共用。
 *
 * 报文都是 JSON 对象，k = 种类。方向：C 客户端 → 主机，H 主机 → 客户端，S 中继（tools/lan_server.mjs / vite 插件）。
 *   中继 / 大厅：room（S→H 建房成功）、joined（S→C 入座成功）、peer（S→H/C 搭档上线 / 断线）、err（S→任一 拒绝原因）、hb（双向心跳）
 *   大厅选角：lobby（H 选角状态）、lcmd（C 选角意图）
 *   局内：rsnap（H 整份 run 快照）、rcmd（C 意图 / H 已执行，带 seq + sum）、rrej（H 拒绝）、rsyncReq（C 请求快照）、pres（双向 presence，不进规则）
 *   战斗：bstart（H 开战配置）、bcmd（C 意图 / H 已执行，带 seq + sum）、brej、bsync（H 整份战斗状态）、bsyncReq、bpres（"预备中"，10 Hz 限频）
 *   结束：bye（主动离开）
 */
import * as core from '../core/index.js';
import { RUN_REV } from '../run/commands.js';
import { PROTO_V, isCode, hashText } from './consts.js';

export * from './consts.js';
/** 联机版本串 = 规则核心版本（修订号 + 数据哈希）+ 局内指令修订号 + 协议修订号。两端不一致时中继拒绝入座。 */
export const NET_VERSION = `${core.VERSION}/r${RUN_REV}/p${PROTO_V}`;

export const PIDS = Object.freeze(['p1', 'p2']);
const isPid = (p) => p === 'p1' || p === 'p2';
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isInt = (n) => Number.isInteger(n) && n >= 0;
const isStr = (s, max) => typeof s === 'string' && s.length <= (max || 200);

/** 每种报文的字段校验（只查形状，不查规则；规则由主机的 core / commands 校验）。返回 '' 或原因。 */
const SCHEMA = {
  room: (m) => (isCode(m.code) && isStr(m.token, 64) ? '' : 'room'),
  joined: (m) => (isPid(m.seat) && isCode(m.code) && isStr(m.token, 64) ? '' : 'joined'),
  peer: (m) => (typeof m.on === 'boolean' && (m.who === 'host' || m.who === 'guest') ? '' : 'peer'),
  err: (m) => (isStr(m.code, 32) ? '' : 'err'),
  hb: (m) => (m.iv == null || (isInt(m.iv) && m.iv <= 120000) ? '' : 'hb'),
  lobby: (m) => (isObj(m.lobby) && isObj(m.lobby.chars) ? '' : 'lobby'),
  lcmd: (m) => (isObj(m.cmd) && isStr(m.cmd.t, 32) ? '' : 'lcmd'),
  rsnap: (m) => (isInt(m.seq) && isObj(m.run) ? '' : 'rsnap'),
  rcmd: (m) => (isObj(m.cmd) && isStr(m.cmd.t, 32) && (m.seq == null || (isInt(m.seq) && isStr(m.sum, 16))) ? '' : 'rcmd'),
  rrej: (m) => (isStr(m.reason, 300) ? '' : 'rrej'),
  rsyncReq: () => '',
  pres: (m) => (isPid(m.pid) && isObj(m.p) ? '' : 'pres'),
  bstart: (m) => (isInt(m.bid) && isObj(m.config) ? '' : 'bstart'),
  bcmd: (m) => (isInt(m.bid) && isObj(m.cmd) && typeof m.cmd.type === 'string' && (m.seq == null || (isInt(m.seq) && isStr(m.sum, 16))) ? '' : 'bcmd'),
  brej: (m) => (isInt(m.bid) && isStr(m.reason, 64) ? '' : 'brej'),
  bsync: (m) => (isInt(m.bid) && isInt(m.seq) && isObj(m.state) ? '' : 'bsync'),
  bsyncReq: (m) => (isInt(m.bid) ? '' : 'bsyncReq'),
  bpres: (m) => (isInt(m.bid) && isPid(m.pid) && (m.prep === null || isObj(m.prep)) ? '' : 'bpres'),
  bye: () => '',
};
export const KINDS = Object.freeze(Object.keys(SCHEMA));

/** 校验一条报文：返回 '' = 合法，否则原因（种类名或 'kind'）。 */
export function validate(m) {
  if (!isObj(m) || typeof m.k !== 'string') return 'shape';
  const f = SCHEMA[m.k];
  if (!f) return 'kind';
  return f(m);
}

/** 编码（JSON 文本）。 */
export function encode(m) { return JSON.stringify(m); }
/** 解码并校验：返回报文对象，坏报文返回 null（调用方丢弃并计数，不抛错）。 */
export function decode(text) {
  if (typeof text !== 'string' || text.length > 4 * 1024 * 1024) return null;
  let m;
  try { m = JSON.parse(text); } catch (e) { return null; }
  return validate(m) ? null : m;
}

/* ---------- 稳定校验和（局内 run 用；战斗用 core.checksum） ----------
 * run 里有几样东西是"界面状态顺手放进 run"或渲染时才改的（地图计划、商店付钱的人、选牌页码、战斗步骤的 started、battleSeq、结算页的局外点数、
 * 战斗步骤的指令日志 blog——只有主机记，用来存档 / 读档重放，防 SL v1 2026-11-21），两端不一定同时改，不参与对账（RUN_VIEW_KEYS）。其余按键名排序后序列化，免得"undefined 键在不同时机补上"导致键顺序不同（规则核心坑 #45 同类）。 */
export const RUN_VIEW_KEYS = Object.freeze(['plans', 'plansAt', 'op', 'page', 'started', 'battleSeq', 'result', 'blog']);
const SKIP = new Set(RUN_VIEW_KEYS);

export function stableStringify(v, skip) {
  const sk = skip || SKIP;
  const walk = (x) => {
    if (x === null || typeof x !== 'object') return x === undefined ? 'null' : JSON.stringify(x);
    if (Array.isArray(x)) return '[' + x.map((y) => (y === undefined || typeof y === 'function' ? 'null' : walk(y))).join(',') + ']';
    const keys = Object.keys(x).filter((key) => !sk.has(key) && x[key] !== undefined && typeof x[key] !== 'function').sort();
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + walk(x[key])).join(',') + '}';
  };
  return walk(v);
}
export const runSum = (run) => hashText(stableStringify(run));

/** run 的深拷贝（JSON 往返；两端都从同一份 JSON 起步，避免对象引用共享）。 */
export const cloneRun = (run) => JSON.parse(JSON.stringify(run));

