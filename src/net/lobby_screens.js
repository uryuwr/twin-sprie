/* 局域网联机 · 菜单界面：建房、加入、局域网选角（主流程 v1 界面清单 #3 #4 #5 的局域网版）。
 * 在 src/run/ui/screens/index.js 里覆盖 MENU_SCREENS 的 lobbyHost / lobbyJoin 占位，并新增 lanSelect。
 * 版式沿用主菜单已有的 rn-lobby / rn-kv / rn-seat（页面落地岗的类名），不新起视觉；联机专属的小块样式在 net.css。
 * 选角直接复用单人选角界面的 render（A.menu = {chars: 大厅状态, seat: 本机座位}），只把点击换成发给主机的意图。 */
import { esc, btn, ic } from '../run/ui/widgets.js';   // ic = v2 图标（src/ui/icons.js），不用文字符号当图标
import { MENU_SCREENS } from '../menu/screens.js';
import { pickedAsc } from '../menu/meta_screen.js';
import { loadLanSave, recentHosts } from './app_net.js';
import { NET_VERSION, normCode } from './protocol.js';
import { charName } from '../run/core_adapter.js';
import { qrSVG } from './qr.js';

const bg = () => '<div class="rn-pagebg"></div>';
const back = (to) => `<div class="rn-back">${btn('返回', 'lanBack', to, { icon: 'arrowL', sm: true })}</div>`;
const pn = (p) => (p === 'p1' ? '1P' : '2P');
/** 建房页每次重绘（搭档加入、心跳）都会重算，地址不变就用上一次的 SVG（只缓存一份）。 */
let qrLast = { url: '', svg: '' };
function qrCache(url) {
  if (qrLast.url !== url) qrLast = { url, svg: qrSVG(url, { ecl: 'M', px: 196, cls: 'net-qr-svg', title: '加入地址二维码：' + url }) };
  return qrLast.svg;
}

function hostAddrs(N) {
  const port = N.info.port || (typeof location !== 'undefined' ? location.port : '') || '5299';
  const ips = N.info.ips && N.info.ips.length ? N.info.ips : [];
  return ips.map((ip) => `${ip}:${port}`);
}

/* ---------- 建房（主机 = 1P） ---------- */
const lobbyHost = {
  render(A) {
    const N = A.net, on = N && N.active() && N.role === 'host';
    const save = loadLanSave();
    if (!on) {
      // 还没开房：开新房 / 读局域网存档继续
      const sv = save ? `${esc(charName(save.run.P.p1.ch))} & ${esc(charName(save.run.P.p2.ch))} · 第 ${save.run.act || 1} 幕第 ${save.run.floor} 层 · 房间 ${esc(save.code || '')}` : '';
      return `${bg()}${back('mode')}<div class="rn-hdr is-light"><h2>局域网 · 建房</h2><p>只做本地局域网：同一个 Wi-Fi / 路由器下的两台电脑。你是主机（1P），负责定序与存档</p></div>
<div class="rn-lobby rn-panel" data-ts="runLobby"><div class="rn-row">${btn('开一个新房间', 'lanOpen', null, { kind: 'pri' })}${save ? btn('继续上一局局域网存档', 'lanResume', null) : ''}${btn('改用单人双控', 'single')}</div>
${save ? `<div class="rn-kv"><span>局域网存档</span><b>${sv}</b></div><p class="rn-note">继续存档会用原来的房间码重开房间：搭档的页面还开着的话会自动回到这一局</p>` : ''}
<div class="rn-kv"><span>版本</span><b class="net-ver">${esc(NET_VERSION)}</b><span class="rn-dim">（搭档必须一致：两台电脑打开同一个地址就一定一致）</span></div></div>`;
    }
    const addrs = hostAddrs(N), code = N.info.code;
    const url = addrs.length ? `http://${addrs[0]}/?join=${code}` : '';
    const peer = N.peer;
    const err = N.err ? `<p class="net-err">${esc(N.err)}</p>` : '';
    // 二维码（局内流程 §7.2 / 审查 #39）：纯程序生成（src/net/qr.js，不引依赖），编码的就是上面那行加入地址，扫码打开 = 自动入座；拿不到局域网地址时不画
    const qr = url ? `<figure class="net-qr" data-ts="lanQr" data-url="${esc(url)}">${qrCache(url)}<figcaption>扫码直达：打开即入座 2P</figcaption></figure>` : '';
    return `${bg()}${back('mode')}<div class="rn-hdr is-light"><h2>局域网 · 建房</h2><p>把房间码告诉搭档；搭档在另一台设备的浏览器打开下面的地址（或扫右边的二维码）就会自动入座</p></div>
<div class="rn-lobby rn-panel${qr ? ' has-qr' : ''}" data-ts="runLobby">${qr}
<div class="rn-kv"><span>房间码</span><b class="net-code" data-ts="lanCode">${esc(code || '……')}</b>${code ? btn('复制加入地址', 'lanCopy', url, { sm: true, off: url ? '' : '还没拿到本机的局域网地址' }) : ''}</div>
<div class="rn-kv"><span>搭档打开</span>${url ? `<b class="rn-addr" data-ts="lanUrl">${esc(url)}</b>` : '<span class="rn-dim">（正在查本机局域网地址…；拿不到时用"命令行里打印的地址 + 房间码"）</span>'}</div>
${addrs.length > 1 ? `<div class="rn-kv"><span>其它网卡</span><span class="rn-dim">${addrs.slice(1).map(esc).join(' · ')}</span></div>` : ''}
<div class="rn-kv"><span>版本</span><b class="net-ver">${esc(NET_VERSION)}</b></div>
<div class="rn-seat ts-p1"><i class="rn-dot"></i><b>1P</b><span>你（主机）· 已就绪</span>${ic('check', 18, 'net-ok-ic')}</div>
<div class="rn-seat ts-p2" data-ts="lanSeat2"><i class="rn-dot"></i><b>2P</b><span>${peer ? '已加入 · 版本一致' : N.everPeer ? '搭档断开了，等待重连…' : '等待加入…'}</span>${peer ? ic('check', 18, 'net-ok-ic') : ''}</div>
${err}<div class="rn-row">${btn('进入选角色', 'lanToSelect', null, { kind: 'pri', off: peer ? '' : '还没有人加入：把房间码告诉搭档' })}${btn('关闭房间', 'lanBack', 'mode')}</div></div>`;
  },
  act: {
    lanBack(A, to) { if (A.net) A.net.leave(); A.go(to || 'mode'); },
    single(A) { if (A.net) A.net.leave(); A.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }); },
    lanOpen(A) { A.net.host(); A.render(); },
    lanResume(A) { const s = loadLanSave(); if (!s) { A.toast('没有局域网存档', true); return; } A.net.host({ resume: s }); A.render(); },
    lanCopy(A, url) {
      const done = () => A.toast('已复制：' + url);
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, () => A.toast('浏览器不让复制：照着屏幕上的地址输入就行', true)); return; } } catch (e) { /* */ }
      A.toast('浏览器不让复制：照着屏幕上的地址输入就行', true);
    },
    lanToSelect(A) { A.go('lanSelect'); },
  },
};

/* ---------- 加入（客户端 = 2P） ---------- */
const lobbyJoin = {
  render(A) {
    const N = A.net, on = N && N.active() && N.role === 'client';
    const M = A.menu;
    const addr = M.addr != null ? M.addr : '';
    const code = M.code || '';
    const rec = recentHosts();
    let status = '';
    if (on) {
      if (N.err) status = `<p class="net-err" data-ts="lanErr">${esc(N.err)}</p>`;
      else if (N.info.code && N.session.S.code) status = `<p class="net-ok" data-ts="lanJoined">已入座房间 ${esc(N.info.code)}（2P）· ${N.peer ? '等待主机进入选角…' : '主机暂时不在线，等它回来…'}</p>`;
      else status = `<p class="rn-note">正在连接${N.linkState === 'retry' ? '（重试中）' : ''}…</p>`;
    } else if (N && N.err) status = `<p class="net-err" data-ts="lanErr">${esc(N.err)}</p>`;
    return `${bg()}${back('mode')}<div class="rn-hdr is-light"><h2>局域网 · 加入</h2><p>输入主机页面上的房间码。两台电脑在同一个 Wi-Fi / 路由器下；用主机给的地址打开本页时，主机地址留空即可</p></div>
<div class="rn-lobby rn-panel" data-ts="runLobby">
<div class="rn-kv"><span>房间码</span><input class="rn-addr-in net-code-in" id="net-code" data-ts="lanCodeIn" value="${esc(code)}" placeholder="例如 7K3Q" maxlength="4" spellcheck="false" autocomplete="off"></div>
<div class="rn-kv"><span>主机地址</span><input class="rn-addr-in" id="net-addr" data-ts="lanAddrIn" value="${esc(addr)}" placeholder="留空 = 当前地址（${esc(typeof location !== 'undefined' ? location.host : '')}）" spellcheck="false" autocomplete="off"><span class="rn-dim">例如 192.168.1.23:5301</span></div>
<div class="rn-row">${btn(on ? '重新连接' : '加入', 'lanJoin', null, { kind: 'pri' })}${btn('改用单人双控', 'single')}</div>
${status}
<div class="rn-kv"><span>最近连过</span>${rec.length ? rec.map((r, i) => btn(`${r.addr || '当前地址'} · ${r.code}`, 'lanRecent', String(i), { sm: true })).join('') : '<span class="rn-dim">（还没有）</span>'}</div>
<div class="rn-kv"><span>版本</span><b class="net-ver">${esc(NET_VERSION)}</b><span class="rn-dim">（和主机不一致时会写清两边的版本号）</span></div></div>`;
  },
  after(A, el) {
    // 输入框的值存回 A.menu（重绘不丢）；回车 = 加入
    for (const id of ['net-code', 'net-addr']) {
      const inp = el.querySelector('#' + id);
      if (!inp) continue;
      inp.addEventListener('input', () => { if (id === 'net-code') { inp.value = normCode(inp.value); A.menu.code = inp.value; } else A.menu.addr = inp.value.trim(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lobbyJoin.act.lanJoin(A); } });
    }
    if (A.menu.auto) { A.menu.auto = false; setTimeout(() => lobbyJoin.act.lanJoin(A), 0); }   // ?join= 打开即连（等这次渲染做完再连）
  },
  act: {
    lanBack(A, to) { if (A.net) A.net.leave(); A.go(to || 'mode'); },
    single(A) { if (A.net) A.net.leave(); A.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }); },
    lanJoin(A) {
      const code = normCode(A.menu.code), addr = String(A.menu.addr || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (code.length !== 4) { A.toast('房间码是 4 位（字母和数字）', true); return; }
      const s = A.net.join(addr, code);
      if (!s) { A.toast(A.net.err, true); return; }
      A.render();
    },
    lanRecent(A, i) { const r = recentHosts()[+i]; if (!r) return; A.menu.addr = r.addr; A.menu.code = r.code; lobbyJoin.act.lanJoin(A); },
  },
};

/* ---------- 局域网选角：复用单人选角的 render；本机只能给自己的座位选，搭档选的角色挂 data-off；只有主机能点出发 ---------- */
const sel = MENU_SCREENS.select;
const lanSelect = {
  render(A) {
    const N = A.net;
    if (!N || !N.active()) return `${bg()}${back('mode')}<div class="rn-hdr is-light"><h2>联机已断开</h2><p>回到上一页重新建房或加入</p></div>`;
    const L = N.session.S.lobby;
    A.menu.chars = { p1: L.chars.p1, p2: L.chars.p2 };
    A.menu.seat = N.pid;
    return sel.render(A);
  },
  after(A, el) {
    const N = A.net;
    if (!N || !N.active()) return;
    if (sel.after) sel.after(A, el);
    const mate = N.pid === 'p1' ? 'p2' : 'p1';
    const seatEl = el.querySelector(`.sl-seat[data-pid="${mate}"]`);
    if (seatEl) seatEl.setAttribute('data-off', `${pn(mate)} 是搭档的座位：搭档在自己的电脑上选`);
    const go = el.querySelector('.sl-go');
    if (go) {
      if (N.role !== 'host') { go.setAttribute('data-off', '等主机点出发'); go.classList.add('is-off'); }
      else if (!N.peer) { go.setAttribute('data-off', '搭档还没连上'); go.classList.add('is-off'); }
    }
    const backEl = el.querySelector('.rn-back [data-act="go"]');
    if (backEl) backEl.setAttribute('data-act', 'lanBack');
    const head = el.querySelector('.sl-head');
    if (head && !head.querySelector('.net-sub')) head.insertAdjacentHTML('beforeend', `<p class="net-sub">局域网 · 你是 ${pn(N.pid)}${N.role === 'host' ? '（主机）' : ''}：给自己的座位选一个角色；两人不能选同一个</p>`);
  },
  act: {
    lanBack(A) { if (A.net) A.net.leave(); A.go('mode'); },
    go(A) { if (A.net) A.net.leave(); A.go('mode'); },
    seat() { /* 局域网：座位固定 */ },
    seatInfo(A, p) { A.menu.info = A.menu.info === p ? null : p; A.render(); },
    pickChar(A, k) {
      const N = A.net;
      if (!N || !N.active()) return;
      const L = N.session.S.lobby;
      if (L.chars[N.pid] !== k) A.menu.flash = { k, p: N.pid };
      const why = N.session.lobbyPick(k);
      if (why) A.toast(why, true);
    },
    ascDown(A) { if (A.net && A.net.role === 'host') sel.act.ascDown(A); },   // 进阶只由主机选（局外成长岗 2026-11-21）
    ascUp(A) { if (A.net && A.net.role === 'host') sel.act.ascUp(A); },
    startRun(A) {
      const N = A.net;
      if (!N || N.role !== 'host') { A.toast('等主机点出发', true); return; }
      const why = N.session.startRun({ asc: pickedAsc(A) });
      if (why) A.toast(why, true);
    },
  },
};

export const LAN_SCREENS = { lobbyHost, lobbyJoin, lanSelect };

