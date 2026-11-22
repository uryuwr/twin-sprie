/* 新手教学 · 局内（地图 / 奖励 / 商店）的首次提示（新手教学岗 2026-11-21）。
 * 挂在局内外壳上：app.js render() 之后调 afterRender()；另外在舞台上听一次点击 / 按键，转场播完后再查一遍
 * （地图"星图总览 ↔ 推进"不整屏重绘）。只读界面 DOM 与 run，不改任何规则；提示只在本机显示（局域网按本机座位）。
 * 每条只弹一次（store）；覆盖层打开时不弹；换界面时收起。气泡同战斗（src/tutorial/bubble.js），挂在 #rn-stage 最上层。 */
import { createBubble } from './bubble.js';
import { tipText } from './tips.js';
import * as store from './store.js';
import { cstRemindOn } from '../run/constellation.js';
import { pendingSplit } from '../run/commands.js';
import { MO } from '../battle/shared.js';

const TIP_MS = 8000;

/** 当前界面上该弹哪条：纯函数（node 单测用 DOM 桩）。返回 { id, sel, pid? } 或 null。
 *  q(sel) = 在界面里查元素（返回可见的第一个或 null）；ctx = { screen, plan（地图是否在总览）, mine: [本机座位…], lan, cst（星座提醒开着），
 *    me（局域网本机座位）, split（局域网地图分歧计时中）, comp（本机被补偿：上次分歧没按我的走）, mineBox（首局第 0 层：各挑各的） }。
 *  主流程 §9 的首次触发表：地图投票 / 分歧 / 补偿、共享桌面、撞车与优先星、赠予（收到 / 送出）、商店与共享柜台、营地守夜 / 共修；
 *  事件结构那一行由事件页的结构徽记 + 一句规则承担（不再弹气泡）。 */
export function pickRunTip(q, c) {
  const want = (id) => store.want(id);
  // 优先星第一次出现（第一次真撞车之后头像上常驻）：出现的那一刻就是该讲的时候
  if ((c.screen === 'box' || c.screen === 'shop' || c.screen === 'map') && want('r.clash') && q('[data-ts="prioStar"]')) return { id: 'r.clash', sel: '[data-ts="prioStar"]' };
  // 星露（v1.8）：第一次身上有星露时（地图 / 局内各页的顶栏瓶位），指一下瓶位
  const itSel = '[data-ts="itemSlots"] [data-ts="itemSlot"][data-id]';
  if (!c.plan && want('r.item') && q(itSel)) return { id: 'r.item', sel: itSel };
  if (c.screen === 'map') {
    if (c.plan) { if (want('r.plan') && q('.sm-chips .sm-chip')) return { id: 'r.plan', sel: '.sm-chips' }; return null; }
    if (c.lan && c.split) {
      const pin = c.me ? `.sm-pin.ts-${c.me}` : '.sm-pin';
      if (c.comp && want('r.comp') && q(pin)) return { id: 'r.comp', sel: pin };
      if (want('r.split') && q(pin)) return { id: 'r.split', sel: pin };
    }
    const id = c.solo ? 'r.voteSolo' : 'r.vote';
    if (want(id) && q('.sn.is-reach .hit')) return { id, sel: '.sn.is-reach .hit' };
    return null;
  }
  if (c.screen === 'box') {
    if (c.mineBox) return null;   // 首局第 0 层：每人挑自己面前的，"挑一件"是通用操作，不教（局内流程 §1.7）
    const id = c.solo ? 'r.boxSolo' : 'r.box';
    if (want(id) && q('[data-ts="runBox"]')) return { id, sel: '[data-ts="runBox"] .bx-card' };
    return null;
  }
  if (c.screen === 'camp') {
    if (!want('r.camp')) return null;
    for (const p of c.mine) { const sel = `[data-act="camp"][data-arg="${p}:watch"]`; if (q(sel)) return { id: 'r.camp', sel, pid: p }; }
    return null;
  }
  if (c.screen === 'reward' && want('r.skin') && q('[data-ts="skinDrop"]')) return { id: 'r.skin', sel: '[data-ts="skinDrop"] .sk-dcard' };   // 星绘卡面第一次掉落：比赠予 / 星座先讲（少见）
  if (c.screen === 'reward' || c.screen === 'shop') {
    for (const p of c.mine) {
      if (c.screen === 'reward') {
        const col = `[data-ts="rewardCol"][data-pid="${p}"]`;
        if (want('r.giftRecv') && q(`${col} .rn-slot.is-gift`)) return { id: 'r.giftRecv', sel: `${col} .rn-slot.is-gift`, pid: p };
        if (want('r.giftSent') && q(`${col} .rn-slot.is-given`)) return { id: 'r.giftSent', sel: `${col} .rn-slot.is-given`, pid: p };
        if (want('r.gift') && q(`${col} [data-act="rgift"]:not([data-off])`)) return { id: 'r.gift', sel: `${col} [data-ts="rewardSlot"]:not(.is-given)`, pid: p };
      } else if (want('r.shop') && q(`[data-ts="shopShelf"][data-pid="${p}"]`)) return { id: 'r.shop', sel: `[data-ts="shopShelf"][data-pid="${p}"] .rn-ware`, pid: p };
    }
    if (c.screen === 'shop' && c.lan && want('r.counter') && q('[data-ts="shopCounter"]')) return { id: 'r.counter', sel: '[data-ts="shopCounter"] .rn-ware' };
    if (c.cst && want('r.cst') && q('[data-ts="cstChip"]')) return { id: 'r.cst', sel: '[data-ts="cstChip"]' };
  }
  return null;
}

/** @param A 局内外壳（createRunApp 的返回值） */
export function attachRunTutor(A) {
  const doc = A.doc, win = doc.defaultView;
  const bub = createBubble({ host: A.stage, cls: 'is-run', onClose: () => { last = null; }, onTimeout: () => { last = null; } });
  let last = null, lastScreen = '', recheckT = 0;
  const shown = [];

  function visible(el) {
    if (!el) return false;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return !!r && (r.width > 0 || r.height > 0);
  }
  function q(sel) {
    let list;
    try { list = A.scr.querySelectorAll(sel); } catch (e) { return null; }
    for (const el of list) if (visible(el)) return el;
    return null;
  }
  function ctxOf(name) {
    const run = A.run;
    const lan = !!(run && run.mode !== 'single');
    const me = A.net && A.net.active && A.net.active() && A.net.pid ? A.net.pid : null;
    const st = run && (A.step ? A.step() : run.step);
    return {
      screen: name, plan: !!(A.mapUi && A.mapUi.planMode), solo: !lan, lan, mine: me ? [me] : ['p1', 'p2'], cst: cstRemindOn(),
      me, split: lan && pendingSplit(run) === 'map', comp: !!(lan && me && run.vb && run.vb[me] > 0), mineBox: !!(st && st.t === 'box' && st.mine),
    };
  }
  function partnerOf(p) { return p === 'p2' ? 'p1' : 'p2'; }
  function names(pid, lan) {
    const run = A.run, nm = (p) => (run && A.flow && A.flow.nameOf ? A.flow.nameOf(run, p) : p);
    const me = pid || (A.net && A.net.pid) || 'p1';
    return { me: lan && !pid ? '你' : nm(me), mate: nm(partnerOf(me)) };
  }

  function check() {
    if (!store.tipsOn() || !A.run || A.ov) { bub.hide(); last = null; return; }
    const name = A.screenName();
    if (name === 'battle') { bub.hide(); last = null; return; }
    const c = ctxOf(name);
    // 正在显示的：目标还在就跟着挪，不在就收
    if (last) {
      const el = q(last.sel);
      if (el && name === lastScreen) { bub.move(A.rectOf(el)); return; }
      bub.hide(); last = null;
    }
    const pick = pickRunTip(q, c);
    if (!pick) return;
    const el = q(pick.sel);
    if (!el) return;
    store.markSeen(pick.id);
    last = pick;
    if (!shown.includes(pick.id)) shown.push(pick.id);
    if (c.lan && A.net && typeof A.net.tipShown === 'function') A.net.tipShown(pick.id);   // 局域网：搭档的胶囊写"X：第一次逛商店"（主流程 §9）
    bub.show({ id: pick.id, rect: A.rectOf(el), text: tipText(pick.id, names(pick.pid, c.lan)), ms: TIP_MS });
  }
  function recheck(ms) {
    clearTimeout(recheckT);
    recheckT = setTimeout(() => { recheckT = 0; try { check(); } catch (e) { A.report && A.report('tutor.run', e); } }, ms);
  }

  // 地图的总览 ↔ 推进、悬停出现的按钮这类不整屏重绘的变化：用户操作后、转场播完再查一次（一次性计时器，没有循环）
  A.stage.addEventListener('click', () => recheck(MO.t5 + 120));
  win.addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M' || e.key === 'Escape') recheck(MO.t5 + 120); });

  return {
    /** app.js render() 末尾调。 */
    afterRender(name) {
      if (name !== lastScreen) { bub.hide(); last = null; lastScreen = name; store.refresh(); }
      recheck(MO.t4);   // 等换屏淡入（星丝帘 t4）后再量位置
    },
    hide() { bub.hide(); last = null; },
    test: () => ({ current: bub.current(), shown: shown.slice() }),
  };
}
