/* 菜单界面（局外）：主菜单、模式选择、局域网建房 / 加入（只做界面与占位，不联网）、选角色、归途星图。
 * 主流程 v1 界面清单 #1–#5、#22；视觉 = 织星白瓷。选角：两人各选、不能选同一个；能不能选由 src/run/data/run_data.js 的 CHARS.open 决定。 */
import * as core from '../core/index.js';
import { CHARS, CHAR_ORDER } from '../run/data/run_data.js';
import { startConfig, cardName, relicDef, charOpen, charName } from '../run/core_adapter.js';
import { esc, btn, ic, nameChip } from '../run/ui/widgets.js';
import * as flow from '../run/flow.js';
import { gunnerRin } from '../run/rin_events.js';
import { initStory } from '../story/gate.js';
import { title } from './title_dial.js';
import { relicIcon, svg as isvg } from '../ui/icons.js';
import { PORTRAIT, WIND_SIL, bustHTML } from '../run/ui/portraits.js';
import { MO, EASE4 } from '../battle/shared.js';
import { testRunSeed } from '../run/test_seed.js';
import { meta, ascPickerHTML, ascActs, pickedAsc } from './meta_screen.js';   // 归途星图（局外成长）与进阶选择（局外成长岗 2026-11-21）

const pn = (p) => (p === 'p1' ? '1P' : '2P');
const bg = () => '<div class="rn-pagebg"></div>';   // 背景 = 全局舞台 page 场景（app.js 切）；没有 WebGL 时 .rn-pagebg 兜底渐变
const back = (to) => `<div class="rn-back">${btn('返回', 'go', to, { icon: 'arrowL', sm: true })}</div>`;

/* ---------- 主菜单：主页② 星盘仪（页面落地 v1，见 ./title_dial.js）---------- */

/* ---------- 模式选择 ---------- */
const mode = {
  render() {
    // 三张模式卡（UI 美术 2026-11-21，设计系统 v2）：一层框瓷卡，整卡可点；卡头 = 胸像 / 联机图标 + 眉题，宋体标题；要点是发丝线分隔的短句（不用圆点列表），底部只读标签
    const card = (k, h, ph, lis, o) => `<div class="rn-mcard pv-mcard ui-p1${o && o.lan ? ' is-lan' : ''}" role="button" data-act="mode" data-arg="${k}"><span class="pg-mc-ic">${o && o.lan ? isvg('lan', { size: 48 }) : bustHTML('lutia', '露', 64, 'pg-mc-av ts-p1') + bustHTML('gunner', '菲', 64, 'pg-mc-av ts-p2')}</span><span class="pg-mc-sub ui-t-eyebrow">${ph}</span><h3 class="pv-mc-h">${h}</h3><ul class="pv-mc-list">${lis.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><span class="ui-tag pv-mc-tag">${o && o.lan ? isvg('lan', { size: 16 }) + '同一 Wi-Fi / 路由器 · 房间码加入' : isvg('hand', { size: 16 }) + '不用联网'}</span></div>`;
    return `${bg()}${back('title')}<div class="rn-hdr is-light"><h2>新的旅程</h2><p>两个人一起爬塔。一个人也能玩：一人操控两名角色。</p></div>
<div class="rn-modes">${card('single', '单人双控', '一台电脑 · 一个人', ['一人操控两名角色（战斗里 Tab 切换）', '地图点节点直接出发', '奖励两栏并排，把一张送给搭档 = 赠予', '星匣直接分配，没有撞车'])}
${card('host', '局域网 · 建房', '两台电脑 · 同一局域网', ['你是主机（1P），负责定序与存档', '把地址告诉搭档，打开就入座', '版本不一致不能开局'], { lan: true })}
${card('join', '局域网 · 加入', '两台电脑 · 同一局域网', ['输入主机地址加入，你是 2P', '只能连同一个 Wi-Fi / 路由器下的主机', '版本不一致时写清两端版本号'], { lan: true })}</div>`;
  },
  act: {
    go(A, to) { A.go(to); },
    mode(A, k) {
      if (k === 'single') A.go('select', { chars: { p1: null, p2: null }, seat: 'p1' });
      else if (k === 'host') A.go('lobbyHost');
      else A.go('lobbyJoin', { addr: '' });
    },
  },
};

/* ---------- 局域网：建房 / 加入 / 局域网选角在 src/net/lobby_screens.js（run/ui/screens/index.js 注册），联机岗 2026-11-21 ---------- */

/* ---------- 选角色 ---------- */
function deckSummary(ch) {
  const cfg = startConfig(ch), cnt = new Map();
  for (const id of cfg.deck) { const n = cardName(id); cnt.set(n, (cnt.get(n) || 0) + 1); }
  const r = cfg.relics[0] ? relicDef(cfg.relics[0]) : null;
  return { deck: [...cnt].map(([n, c]) => n + (c > 1 ? '×' + c : '')).join('、'), relic: r ? r.name : '—', relicText: r ? r.text : '', n: cfg.deck.length };
}
/* 选角（选角与局内页背景，美术策划 2026-11-21；设计系统 v2 + 全局舞台 page 场景）：
 *   上方两块席位（1P 青左 / 2P 琥珀右）：胸像 + 名字 + 定位一句；"起始遗物 · 牌组"点开才展开（信息层级 v2：常驻只留名字 + 定位）。
 *   中间四张角色卡：整卡就是立绘（无框中框），底部名牌；锁定 = 压暗剪影 + 锁（原因点了贴提示）。
 *   选中：卡挂识别色环 + 1P / 2P 嵌片；立绘一次性上浮入场 + 一道高光扫过（WAAPI，播完即停，不常驻）。 */
const select = {
  render(A) {
    const M = A.menu, chars = M.chars, seat = M.seat;
    const seatHTML = (p, x) => {
      const ch = chars[p], act = seat === p;
      const head = `<span class="sl-pin ui-p3 is-pc">${pn(p)}</span>${act ? `<span class="sl-now">正在为 ${pn(p)} 选择</span>` : ''}`;
      if (!ch) return `<div class="sl-seat ui-p1 ts-${p}${act ? ' is-act' : ''} is-empty" data-act="seat" data-arg="${p}" data-ts="runSeat" data-pid="${p}" style="left:${x}px">
<span class="rn-bust sl-bust is-empty" style="width:104px;height:104px"><b>?</b></span>${head}<div class="sl-id"><b>未选择</b><i>${act ? '点下方一张角色卡' : '点这里改为这一位选择'}</i></div></div>`;
      const c = CHARS[ch], name = charName(ch);
      return `<div class="sl-seat ui-p1 ts-${p}${act ? ' is-act' : ''}" data-act="seat" data-arg="${p}" data-ts="runSeat" data-pid="${p}" style="left:${x}px">
${bustHTML(ch, name, 104, 'sl-bust')}${head}<div class="sl-id"><b>${esc(name)}</b><i>${esc(c.tag)}</i></div>
<button type="button" class="ui-b2 sl-more${M.info === p ? ' is-on' : ''}" data-act="seatInfo" data-arg="${p}"><span>起始遗物 · 牌组</span>${isvg('forward', { size: 18, cls: 'sl-chev' + (M.info === p ? ' is-up' : '') })}</button></div>`;
    };
    const info = (() => {
      const p = M.info, ch = p && chars[p];
      if (!ch) return '';
      const c = CHARS[ch], d = deckSummary(ch), cfg = startConfig(ch), rid = cfg.relics[0];
      return `<div class="sl-info ui-p1 ts-${p}" data-ts="runSeatInfo" style="${p === 'p1' ? 'left:80px' : 'right:80px'}">
<p class="sl-tend">${esc(c.tend)}</p>${c.flows.length ? `<p class="sl-flows">${c.flows.map((f) => `<span class="ui-tag">${esc(f)}</span>`).join('')}</p>` : ''}
<div class="sl-row"><span class="sl-k">起始遗物</span><span class="sl-relic">${rid ? relicIcon(rid, { size: 32, rarity: 'common' }) : ''}<b>${esc(d.relic)}</b><i>${esc(d.relicText)}</i></span></div>
<div class="sl-row"><span class="sl-k">起始牌组 ${d.n} 张</span><span class="sl-deck">${esc(d.deck)}</span></div></div>`;
    })();
    const tile = (k, i) => {
      const c = CHARS[k], name = charName(k) || c.name, P = PORTRAIT[k] || {}, by = ['p1', 'p2'].find((p) => chars[p] === k), x = 64 + i * 300;
      const art = P.card ? `<img class="sl-art" src="${P.card}" alt="" draggable="false">` : WIND_SIL;
      if (!charOpen(k, flow.loadMeta())) return `<div class="sl-card is-lock" data-off="${esc(name + '：' + c.lockWhy)}" data-ts="runChar" data-ch="${k}" style="left:${x}px">
<span class="sl-glow"></span>${art}<span class="sl-lock"><span class="sl-lockc">${ic('lock', 32)}</span><i>未解锁</i></span><div class="sl-plate"><b>${esc(name)}</b><i>${esc(c.tag)}</i></div></div>`;
      const off = by && by !== seat ? `${name}已被${pn(by)}选择：两人不能选同一个角色` : '';
      return `<div class="sl-card${by ? ' is-by ts-' + by : ''}" data-act="pickChar" data-arg="${k}"${off ? ` data-off="${esc(off)}"` : ''} data-ts="runChar" data-ch="${k}" style="left:${x}px">
<span class="sl-glow"></span>${art}<span class="sl-flash"></span>${by ? `<span class="sl-by ui-p3 is-pc">${pn(by)}</span>` : ''}<div class="sl-plate"><b>${esc(name)}</b><i>${esc(c.tag)}</i><p>${esc(c.tend)}</p></div></div>`;
    };
    const ready = chars.p1 && chars.p2;
    const canMend = gunnerRin(chars) && flow.loadMeta().ach?.bingShi && !(A.net?.active() && A.net.role !== 'host');
    const past = canMend ? `<button type="button" class="ui-b2" style="pointer-events:auto" data-act="rinPast" aria-pressed="${!!M.rinMended}"><span>旧事已了 · ${M.rinMended ? '开' : '关'}</span></button>` : '';
    return `<div class="rn-pagebg"></div>${back('mode')}<div class="sl-head"><h2 class="ui-t-page">选择角色</h2></div>
${seatHTML('p1', 80)}${seatHTML('p2', 860)}<div class="sl-cards">${CHAR_ORDER.map(tile).join('')}</div>${info}
<div class="sl-foot">${past}${ascPickerHTML(A, A.net && A.net.active && A.net.active() && A.net.role !== 'host' ? '进阶由主机选' : '')}<button type="button" class="ui-b1 sl-go${ready ? '' : ' is-off'}" data-act="startRun"${ready ? '' : ' data-off="两个人都要选好角色"'}><span>出发</span>${ic('arrowR', 22)}</button></div>`;
  },
  after(A, el) {
    const f = A.menu.flash; A.menu.flash = null;
    if (!f) return;
    try { if (el.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { /* 照常 */ }
    const card = el.querySelector(`.sl-card[data-ch="${f.k}"]`), seatEl = el.querySelector(`.sl-seat[data-pid="${f.p}"] .sl-bust`);
    const an = (e, kf, o) => { if (e && typeof e.animate === 'function') e.animate(kf, o); };
    if (card) {
      an(card.querySelector('.sl-art'), [{ transform: 'translateY(18px)', opacity: 0.35 }, { transform: 'none', opacity: 1 }], { duration: MO.t4, easing: EASE4.enter });
      an(card.querySelector('.sl-flash'), [{ opacity: 0, transform: 'translateX(-60%)' }, { opacity: 0.9, offset: 0.4 }, { opacity: 0, transform: 'translateX(60%)' }], { duration: MO.t5, easing: EASE4.enter });
    }
    an(seatEl, [{ transform: 'scale(.82)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t3, easing: EASE4.impact });
  },
  act: {
    go(A, to) { A.go(to); },
    seat(A, p) { A.menu.seat = p; A.render(); },
    seatInfo(A, p) { A.menu.info = A.menu.info === p ? null : p; A.render(); },
    pickChar(A, k) {
      const M = A.menu, s = M.seat;
      if (!charOpen(k, flow.loadMeta())) return;
      const o = s === 'p1' ? 'p2' : 'p1';
      if (M.chars[o] === k) return;
      if (M.chars[s] !== k) M.flash = { k, p: s };
      M.chars[s] = k;
      if (M.info === s) M.info = null;
      if (!M.chars[o]) M.seat = o;
      A.render();
    },
    ...ascActs,
    rinPast(A) { A.menu.rinMended = !A.menu.rinMended; A.render(); },
    startRun(A) {
      const M = A.menu;
      if (!M.chars.p1 || !M.chars.p2) return;
      const seed = testRunSeed() || 1 + Math.floor(Math.random() * 999999);   // ?runseed=N：测试固定种子（src/run/test_seed.js）
      A.startRun(initStory(flow.newRun(seed, M.chars, 'single', { asc: pickedAsc(A), rinMended: !!M.rinMended })));   // 进阶：选角页选的级（没开放时 0）   // 真入口开局：带剧情（src/story；测试钩子 __run.newRun 不带）
    },
  },
};

/* ---------- 归途星图（局外）：见 ./meta_screen.js（解锁 / 归途 / 进阶 / 外观四页签）---------- */
export const MENU_SCREENS = { title, mode, select, meta };
