/* 局域网联机 · 接到游戏上（app 外壳、战斗控制器、战斗桥）。
 * 一个 net 对象挂在 A.net：建房 / 加入 / 离开、把局内指令交给会话（A.cmd 在局域网时走这里）、局域网进出战斗、
 * 给搭档的按钮挂 data-off、presence（搭档在做什么）、断线遮罩、存档（主机存整份，客户端存副本）。
 * 设计文档 doc/twin-spire/design/局域网联机_v1.md；落地说明 doc/twin-spire/dev/局域网联机_落地_v1.md。 */
import * as core from '../core/index.js';
import * as flow from '../run/flow.js';
import { actOwner } from '../run/commands.js';
import { battleConfig } from '../run/core_adapter.js';
import { NET_VERSION, isCode, normCode, ERR_TEXT, INFO_PATH, cloneRun, runSum } from './protocol.js';
import { createWsLink } from './ws_link.js';
import { createHostSession, createClientSession } from './session.js';
import { createNetUi } from './net_ui.js';

export const LAN_SAVE = 'ts_run_save_lan_v1';      // 主机：{run, code, token, at}
export const LAN_COPY = 'ts_run_save_lan_copy_v1'; // 客户端副本：{run, code, at}
const RECENT = 'ts_lan_recent_v1';                 // 最近连过的主机 [{addr, code, at}]
const JOIN_TK = 'ts_lan_join_tk';                  // sessionStorage：本标签页的入座凭据（刷新页面后带着它回到原座位）

const ls = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
const ss = () => { try { return globalThis.sessionStorage || null; } catch (e) { return null; } };
const readJ = (st, k) => { try { return JSON.parse((st && st.getItem(k)) || 'null'); } catch (e) { return null; } };
const writeJ = (st, k, v) => { try { if (st) st.setItem(k, JSON.stringify(v)); } catch (e) { /* 存储被禁用 */ } };

/** 读主机的局域网存档（迁移旧版本；认不出返回 null）。 */
export function loadLanSave() {
  const s = readJ(ls(), LAN_SAVE);
  if (!s || !s.run) return null;
  const run = flow.migrateRun ? flow.migrateRun(s.run) : s.run;
  return run ? Object.assign({}, s, { run }) : null;
}
/** 读局域网 2P 客户端副本（迁移并校验未结算；非法或已结算返回 null）。 */
export function loadLanCopy() {
  const s = readJ(ls(), LAN_COPY);
  if (!s || !s.run || s.run.result || !s.run.act) return null;
  try {
    const r = flow.migrateRun ? flow.migrateRun(s.run) : s.run;
    if (!r || r.result) return null;
    return { run: r, code: s.code || '', addr: s.addr || '', at: s.at || 0 };
  } catch (e) { return null; }
}
export function clearLanCopy() {
  try { ls() && ls().removeItem(LAN_COPY); } catch (e) { /* 存储被禁用 */ }
}
export function recentHosts() { const r = readJ(ls(), RECENT); return Array.isArray(r) ? r.slice(0, 4) : []; }

/**
 * @param {Object} o
 * @param {Object} o.A        app 外壳（createRunApp 的返回）
 * @param {Object} o.bridge   battle_bridge
 * @param {Object} o.ctrl     战斗控制器
 * @param {Object} o.mux      可切换通道（battle_channel.createMuxChannel）
 * @param {Object} o.local    热座 LocalChannel
 */
export function createNet(o) {
  const { A, bridge, ctrl, mux, local } = o;
  const doc = A.doc, win = doc.defaultView;
  const N = {
    role: null, pid: null, session: null, link: null, linkState: 'idle', peer: false, everPeer: false, partnerPres: null,
    info: { code: '', ips: [], port: 0, addr: '' }, err: '', errInfo: null, desyncs: 0,
    battle: null, waitEnd: false, pendingEnter: null, hostLost: false,
  };
  let ui = null, presKey = '';

  N.active = () => !!N.session;
  N.sum = () => (N.session && N.session.run ? runSum(N.session.run) : null);   // 局内稳定校验和（测试 / 调试用）
  N.battleOn = () => !!N.battle;
  N.giftSeen = '';   // 先到地图上的人已经回答过"不换"的那份迟到赠予（本机界面状态，不进对账）
  /** 主机：主动下发整份快照（测试 / 调试：直接改了主机的 run 之后让客户端追上）。 */
  N.resync = () => { if (N.session && N.session.resync) N.session.resync(); };

  function fx() { return { toast: (m, w) => A.toast(m, w), gain: (...a) => A.gain(...a) }; }
  function refresh() { if (ui) ui.update(); }

  /* ---------- 建房 / 加入 / 离开 ---------- */
  function open(role, addr, query) {
    leave(true);
    N.role = role; N.pid = role === 'host' ? 'p1' : 'p2'; N.err = ''; N.errInfo = null; N.peer = false; N.everPeer = false; N.partnerPres = null;
    N.info = { code: query.room || '', ips: [], port: 0, addr: addr || (win.location && win.location.host) || '' };
    const link = createWsLink({ addr, query: Object.assign({ role: role === 'host' ? 'host' : 'join', ver: NET_VERSION }, query), win, onState: (s, info) => {
      N.linkState = s;
      if (s === 'failed') { N.err = errText(info && info.code); }
      refresh();
      if (A.menu && /^(lobbyHost|lobbyJoin|lanSelect)$/.test(A.menu.screen || '') && !A.run) A.render();
    } });
    N.link = link;
    const opts = { link, core, fx: fx(), save: (run, r) => save(run, r) };
    const s = role === 'host' ? createHostSession(opts) : createClientSession(opts);
    N.session = s;
    wire(s);
    if (!ui) ui = createNetUi({ doc, N, A, mount: doc.getElementById('app') || doc.body });
    refresh();
    fetchInfo(addr);
    return s;
  }
  function errText(code) {
    if (code === 'ver' && N.errInfo) return `${ERR_TEXT.ver}（主机 ${N.errInfo.host}，你 ${N.errInfo.you}）`;
    return ERR_TEXT[code] || (code ? '连接失败：' + code : '');
  }
  function fetchInfo(addr) {
    if (typeof fetch !== 'function') return;
    const base = addr ? `${win.location.protocol}//${addr}` : '';
    fetch(base + INFO_PATH).then((r) => r.json()).then((j) => { N.info.ips = j.ips || []; N.info.port = j.port || 0; refresh(); if (A.menu && A.menu.screen === 'lobbyHost') A.render(); }).catch(() => { /* 不是联机服务器（file:// / 静态托管）：建房页会说明 */ });
  }

  N.host = (opt) => {
    opt = opt || {};
    const q = {};
    if (opt.resume) { q.room = opt.resume.code; q.token = opt.resume.token; }
    const s = open('host', null, q);
    if (opt.resume) s.resumeRun(opt.resume.run);
    return s;
  };
  const normAddr = (a) => (!a || a === ((win.location && win.location.host) || '') ? '' : a);
  N.join = (addr, code) => {
    const c = normCode(code);
    if (!isCode(c)) { N.err = '房间码是 4 位（字母和数字）'; return null; }
    const a = normAddr(addr);
    const prev = readJ(ss(), JOIN_TK);
    const q = { room: c };
    if (prev && prev.code === c && normAddr(prev.addr) === a) q.token = prev.token;
    const s = open('client', a || null, q);
    const rec = recentHosts().filter((x) => !(normAddr(x.addr) === a && x.code === c));
    writeJ(ls(), RECENT, [{ addr: a, code: c, at: Date.now() }].concat(rec).slice(0, 4));
    return s;
  };
  function leave(silent) {
    if (N.session) { try { N.session.leave(); } catch (e) { /* */ } }
    if (N.link) N.link.close(true);
    N.session = null; N.link = null; N.role = null; N.pid = null; N.linkState = 'idle'; N.peer = false; N.hostLost = false;
    endBattleMode();
    if (!silent) refresh();
    if (ui && !silent) { ui.destroy(); ui = null; }
  }
  N.leave = () => leave(false);
  /** 回到主页（设置 → 本局，防 SL v1 · 2026-11-21）：不发 bye（发了中继会关房 / 清座位），只断开连接——
   *  主机：先告诉搭档"回主页了"，房间按主机断线保留（ROOM_GRACE），之后"继续上一局局域网存档"用原房间码恢复，搭档自动回来；
   *  客户端：中继按断线处理（座位保留 GUEST_HOLD），主机那边出"搭档断线了"。返回本机是不是主机。存档在每条指令后已经写好。 */
  N.goHome = () => {
    if (!N.session) return false;
    const host = N.role === 'host';
    if (N.session.run && !N.session.run.result) save(N.session.run, N.role);
    if (host && N.session.homeNotice) N.session.homeNotice();
    parkBattle();
    if (N.link) N.link.close(false);
    N.session = null; N.link = null; N.role = null; N.pid = null; N.linkState = 'idle'; N.peer = false; N.hostLost = false; N.hostHome = false;
    endBattleMode();
    if (ui) { ui.destroy(); ui = null; }
    return host;
  };

  /* ---------- 会话事件 ---------- */
  function wire(s) {
    s.on('room', (r) => { N.info.code = r.code; writeJ(ls(), LAN_SAVE + ':host', { code: r.code, token: r.token }); refresh(); if (A.menu && A.menu.screen === 'lobbyHost') A.render(); });
    s.on('joined', (r) => { N.info.code = r.code; N.peer = !!r.host; if (r.host) N.everPeer = true; writeJ(ss(), JOIN_TK, { code: r.code, token: r.token, addr: N.info.addr === (win.location && win.location.host) ? '' : N.info.addr }); refresh(); if (A.menu && A.menu.screen === 'lobbyJoin') A.render(); });
    s.on('peer', (p) => {
      N.peer = p.on;
      if (A.cue) A.cue('net', { kind: p.on ? 'join' : 'drop' });   // 声音（音效补完岗 2026-11-21）：搭档加入 / 断线
      if (p.on) N.everPeer = true;
      if (N.role === 'client') {
        if (!p.on && A.run) { N.hostLost = true; parkBattle(); A.go('title'); A.toast(N.hostHome ? '主机回到了主页：房间保留，等主机「继续上一局局域网存档」后会自动回到这一局' : '主机断开了：回到主菜单等待主机恢复（主机重开房间后会自动回到这一局）', true); }
        if (p.on) { N.hostLost = false; N.hostHome = false; }
      } else if (!p.on && p.bye && !A.run) A.toast('搭档离开了房间', true);
      refresh();
      if (!A.run && A.menu && /^(lobbyHost|lobbyJoin|lanSelect)$/.test(A.menu.screen || '')) A.render();
    });
    s.on('error', (m) => { N.errInfo = m; N.err = errText(m.code); refresh(); if (!A.run) A.render(); else if (m.code === 'hostGone') { parkBattle(); A.go('title'); A.toast(ERR_TEXT.hostGone, true); } });
    s.on('lobby', () => {
      if (A.run) return;
      if (N.role === 'client' && A.menu.screen !== 'lanSelect') { A.go('lanSelect'); return; }
      if (A.menu.screen === 'lanSelect' || A.menu.screen === 'lobbyHost') A.render();
    });
    s.on('run', (e) => {
      const run = s.run;
      if (e.why === 'start' || A.run !== run) { N.hostLost = false; A.startRun(run); afterRun(); return; }
      afterRun();
      rstPrompt(run, e);
      A.render();
    });
    s.on('reject', (r) => { A.toast(r.reason, true); refresh(); });
    s.on('pres', (p) => {
      if (p && p.nudge) { A.toast(`${flow.nameOf(A.run, N.pid === 'p1' ? 'p2' : 'p1')}催了你一下`); return; }
      if (p && p.home) { N.hostHome = true; return; }   // 主机点了"回到主页"（紧接着断开连接、房间保留）
      N.partnerPres = p; refresh();
      // 一局结算后同一个房间再开（局内 UI 岗 2026-11-22）：主机进了选角，客户端还在主菜单 / 结算页 → 跟进选角（首次入座同口径）；
      // 旧口径只靠 lobby 报文带人，主机沿用上一局的角色时没有 lobby 报文，客户端一直停在主菜单、被"出发"直接拽进新局
      if (p && p.scr === 'lanSelect' && N.role === 'client' && (!A.run || A.run.result) && A.menu.screen !== 'lanSelect') A.go('lanSelect');
    });
    s.on('bstart', (b) => {
      if (N.pendingEnter) { const pe = N.pendingEnter; N.pendingEnter = null; enterClient(pe.st, pe.from); return; }
      // 连接断过、页面没刷新：主机补发了进行中这一场的开战配置（re）+ 整份状态 → 换到新通道、按整份状态接着打（旧通道已经收不到报文）
      if (b && b.re && N.battle && A.run && A.run.step && A.run.step.t === 'battle') enterClient(A.run.step, null);
    });
    s.on('desync', (d) => { N.desyncs = d.n; if (win.console) console.warn('[net] 对账不一致，已请求整份同步（' + d.why + '）'); });
  }
  /** 重打本局（防 SL v1）：搭档发起 → 本机弹确认（同意 / 继续这一局）；请求没了（执行 / 拒绝 / 撤回 / 超时）就收起；执行了就关掉所有覆盖层。 */
  function rstPrompt(run, e) {
    const c = e && e.cmd, done = !!(c && !run.rst && ((c.t === 'rstAns' && c.yes) || c.t === 'rstAsk'));
    if (done) { A.ov = null; return; }
    const rr = run.rst;
    if (rr && rr.by !== N.pid) {
      if (!(A.ov && A.ov.rst)) A.ov = { t: 'cf', rst: true, text: `${flow.nameOf(run, rr.by)}想重打本局：当前进度会丢失，从第一幕开头用同一张星图重新开始（这一局不结算星图点）。同意吗？`, yes: 'rstYes', yesLabel: '同意重打', no: 'rstNo', noLabel: '继续这一局', back: null };
    } else if (A.ov && A.ov.rst) A.ov = A.ov.back || null;
  }
  function afterRun() {
    const run = N.session && N.session.run;
    // 战斗那一步已经过去了（自己点过"领取奖励"在等 / 搭档先点了）：收起战斗
    if (N.battle && run && (!run.step || run.step.t !== 'battle') && N.waitEnd) finishBattleView();
    refresh();
  }

  /* ---------- 局内指令 ---------- */
  N.cmd = (c) => {
    if (!N.session) return { ok: false, reason: '联机已断开' };
    return N.session.cmd(c);   // 拒绝原因由会话的 reject 事件统一提示（主机本地 / 客户端回包同一处）
  };
  N.uiAction = (k, arg) => {
    const s = N.session;
    if (!s) return;
    if (k === 'follow') N.cmd({ t: 'mapFollow' });
    else if (k === 'evFollow') N.cmd({ t: 'evFollow' });
    else if (k === 'unbar') N.cmd({ t: 'unbar' });
    else if (k === 'rtake') N.cmd({ t: 'rtake' });                       // 先到地图上的人：换成迟到送来的那张
    else if (k === 'rkeep') { N.giftSeen = String(arg || ''); refresh(); }   // 不换（只是本机不再问；出发前不回应 = 不换）
    else if (k === 'nudge') { s.nudge(); A.toast('已经催过了'); }
    else if (k === 'offerY' || k === 'offerN') N.cmd({ t: 'offerAns', id: +arg, yes: k === 'offerY' });
    else if (k === 'single') toSingle();
    else if (k === 'giveup') { leave(false); A.go('title'); }
  };
  function toSingle() {
    const s = N.session;
    if (!s || N.role !== 'host') return;
    const run = s.toSingle();
    if (N.battle) { const ch = mux.inner(); if (ch) ch.solo = true; ctrl.setMode('hotseat'); }
    if (N.link) N.link.close(false);
    N.session = null; N.link = null; N.role = null;
    flow.saveRun(run);
    A.toast('这一局转为单人双控继续（Tab 切换角色）');
    if (ui) { ui.destroy(); ui = null; }
    if (!N.battle) A.render();
    else N.battle.solo = true;
  }

  /* ---------- 存档：每条局内指令之后 + 战斗每接受一条指令（主机存整份，客户端存副本；防 SL v1） ---------- */
  function save(run, role) {
    if (run.result) { try { ls() && ls().removeItem(role === 'host' ? LAN_SAVE : LAN_COPY); } catch (e) { /* */ } return; }
    const snap = cloneRun(run);   // 防 SL v1：整份存（当前步骤、队列、车道、战斗指令日志），读档回到同一步
    if (role === 'host') { const k = readJ(ls(), LAN_SAVE + ':host') || {}; writeJ(ls(), LAN_SAVE, { run: snap, code: k.code || N.info.code, token: k.token || '', at: Date.now() }); }
    else writeJ(ls(), LAN_COPY, { run: snap, code: N.info.code, addr: N.info.addr || '', at: Date.now() });
  }

  /* ---------- 渲染钩子：给搭档的按钮挂 data-off；presence ---------- */
  N.beforeRender = () => { if (N.session && A.run && A.run.mode === 'net') A.run.op = N.pid; };   // 商店"付钱的人"= 本机（只是界面选择，不进对账）
  N.gate = (scr, name) => {
    if (!N.session) return;
    if (A.run && A.run.mode === 'net') {
      const mate = N.pid === 'p1' ? 'p2' : 'p1', mateName = flow.nameOf(A.run, mate);
      for (const el of scr.querySelectorAll('[data-act]')) {
        if (el.hasAttribute('data-off')) continue;
        const own = actOwner(A.run, name, el.getAttribute('data-act'), el.getAttribute('data-arg'), N.pid);
        if (own && own !== N.pid) { el.setAttribute('data-off', `这是${mateName}的操作：在${mateName}自己的电脑上点`); el.classList.add('net-theirs'); }
      }
      if (name === 'result' && N.role !== 'host') for (const el of scr.querySelectorAll('[data-act="again"]')) el.setAttribute('data-off', '局域网：等主机点「再来一局」，你会自动进选角色');   // 主机的"再来一局" = 同一个房间进选角（steps.js result.again）
      // 星匣 / 开局物资：局域网是"各放意向、撞车看优先星"，搭档的意向不挡住你（单人双控的"这件已经给了 X"在这里放开）
      if (name === 'box') for (const el of scr.querySelectorAll('[data-act="boxGive"][data-off]')) if (String(el.getAttribute('data-arg')).startsWith(N.pid + ':') && /已经给了/.test(el.getAttribute('data-off'))) { el.removeAttribute('data-off'); el.classList.remove('is-off'); }
    }
    sendPres(A.run ? name : A.menu.screen);
    refresh();
  };
  N.overlayChanged = () => { if (!N.session) return; refresh();   // 覆盖层开合：等待条让开 / 回来
    sendPres(A.screenName()); };
  /** presence：本机在哪一屏 / 开着哪个覆盖层 / 这一屏刚弹过哪条啾比首次提示（主流程 §9：搭档的胶囊写"X：第一次逛商店"，不在搭档那边弹气泡）。值没变不发。 */
  let tipNow = null, tipScr = '';
  function sendPres(scr) {
    if (!N.session) return;
    if (tipScr !== scr) { tipNow = null; tipScr = scr; }
    const ov = A.ov ? A.ov.t : null, key = scr + '|' + (ov || '') + '|' + (tipNow || '');
    if (key !== presKey) { presKey = key; N.session.presence({ scr, ov, tip: tipNow }); }
  }
  N.tipShown = (id) => { if (!N.session) return; tipScr = A.screenName(); tipNow = id; sendPres(tipScr); };

  /* ---------- 战斗 ---------- */
  /** app 进战斗步骤时调（app 已藏起局内舞台）。主机：算开战配置、广播、换主机通道；客户端：用主机发来的配置。 */
  N.enterBattle = (st, from) => {
    if (N.role === 'host') {
      const run = A.run;
      run.battleSeq = (run.battleSeq || 0) + 1;   // 只给界面用；种子只看规则字段（读档重进同一场种子不变）
      const seed = flow.battleSeed(run);
      const cfg = battleConfig(run, st.enc, seed);
      const ch = N.session.startBattle(cfg, ctrl.vm().speed);
      startCtrl(ch, cfg, st, from, st.blog && st.blog.length ? st.blog : null);
      return;
    }
    enterClient(st, from);
  };
  function enterClient(st, from) {
    const tb = N.session.takeBattle();
    if (!tb) { N.pendingEnter = { st, from }; refresh(); return; }
    if (Number.isFinite(tb.speed)) ctrl.setSpeed(tb.speed);   // 演出倍率跟主机一致（逻辑不等演出，倍率只影响观感）
    startCtrl(tb.channel, tb.config, st, from);
    N.session.battleStarted();
  }
  /** log = 主机读档时这一场已接受的指令（重放到断开前那一刻，再给客户端发整份状态）。 */
  function startCtrl(ch, cfg, st, from, log) {
    mux.use(ch);
    ctrl.setMode('lan', N.pid);
    N.battle = { bid: ch.bid };
    N.waitEnd = false;
    const host = N.role === 'host';
    bridge.enter(cfg, st, (res) => battleOver(res), from, {
      log: host ? log : null,
      // 主机：胜负一出来就结算（battleEnd），面板还没点也算数；每接受一条战斗指令追加进 step.blog 并存档
      onResult: () => { if (host && N.session && A.run && A.run.step && A.run.step.t === 'battle') N.cmd({ t: 'battleEnd' }); },
      onCmd: (cmd) => { const run = N.session && N.session.run; if (!host || !run || !run.step || run.step.t !== 'battle') return; (run.step.blog || (run.step.blog = [])).push(cmd); save(run, 'host'); },
    });
    if (host && log && ch.receive) ch.receive({ k: 'bsyncReq', bid: ch.bid });   // 读档重放后客户端按整份状态对齐（沿用对账失败的快照通道）
    refresh();
  }
  /** 战斗结束面板上点了"领取奖励 / 查看结算"。 */
  function battleOver() {
    const run = N.session ? N.session.run : A.run;
    if (!N.session) { finishSolo(); return; }
    if (run && run.step && run.step.t === 'battle') {
      N.waitEnd = true;
      N.cmd({ t: 'battleEnd' });   // 主机当场结算：会话的 run 事件里 afterRun 已经收起战斗；客户端等主机回包
      refresh();
      return;
    }
    finishBattleView();
  }
  /** 转为单人后在战斗里结束：按主机通道的真状态走单人结算。 */
  function finishSolo() {
    const ch = mux.inner(), S = ch && ch.state ? ch.state() : null;
    const cfg = ch && ch.config ? ch.config() : null;
    endBattleMode();
    A.battleDone((run) => {
      const hp = {}, down = {};
      for (const p of ['p1', 'p2']) { const P = S.players[p]; hp[p] = Math.max(0, P.hp); down[p] = !!(P.down || P.hp <= 0); }
      if (S.phase === 'won') flow.battleWon(run, { won: true, hp, down, passed: Object.assign({}, cfg.hp), ...(Array.isArray(S.players.p1.items) ? { items: { p1: S.players.p1.items.slice(), p2: (S.players.p2.items || []).slice() } } : {}) }, A); else flow.finishRun(run, false, { won: false, hp, down, passed: Object.assign({}, cfg.hp) });
    });
  }
  function finishBattleView() {
    endBattleMode();
    A.battleDone();
  }
  function endBattleMode() {
    N.battle = null; N.waitEnd = false; N.pendingEnter = null;
    if (mux.inner() !== local) mux.use(local);
    ctrl.setMode('hotseat');
  }
  /** 客户端被送回主菜单（主机断了）：战斗画面收起，等主机回来重新下发。 */
  function parkBattle() { if (N.battle) { endBattleMode(); A.battleDone(null, true); } }

  return N;
}
