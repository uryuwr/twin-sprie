/* 新手教学 · 战斗视图（新手教学岗 2026-11-21；设计 doc/twin-spire/design/新手教学_v1.md，落地 dev/新手教学_落地_v1.md）。
 * 控制器的一个视图模块（契约 §8：mount / play / update / clear / destroy / stats），排在 cutin 之后：只读呈现状态，不发指令、不改规则。
 * - 首次出现提示：事件 → factsOf、空闲 → stateFacts，排队，一次只显示一条（啾比气泡 + 指向高亮，src/tutorial/bubble.js）；
 *   每条只弹一次（局外存档，src/tutorial/store.js）；气泡不吃指针（只有关闭钮吃），不暂停任何东西。
 * - 第一局第一场（配置带 firstHand = 每局第一战）：前两回合高亮"先刻印、再让搭档引爆"那张牌 / 切换页签（guideStep）；只做高亮，不改规则数值。
 *   第一次引爆或第 3 回合开始即结束；点气泡的关闭 = 跳过引导。
 * - 星魂：第一次有人倒下（且搭档还站着）时，热座经 services.hold 暂停事件泵，用剧情对话框逐页讲（src/tutorial/dialog.js）；
 *   局域网改成不暂停的气泡（指着倒下的人），两边各自本机显示。之后星魂之助 / 唤醒按钮第一次出现时各指一下。
 * - 出牌顺序提示（只在教学关卡 = 开局时还要引导的那一场，整场有效）：手牌上方"起手 / 收尾"小标签，能吃到搭档星痕加成的牌外缘柔光 +"现在出最划算"
 *   （src/tutorial/order_hints.js；判定读规则核心的预览分解）；这一场结束即撤，之后的战斗不再出现。
 * - 定位：src/battle/inspect.js 的 locate（世界层 GPU 元素由画它的模块登记定位器）；这里登记兜底 '*'（按 data-ts 查 DOM）与 'actor'（services.anchor）。
 * - 首领演出（services.guard.perfOn()：登场 / 转阶段 / 开盘 / ✦ 蓄力 / 打断 / 合体技 / 星障破碎）开始时，正在显示的提示收进左上
 *   "啾比有话 N"小签（data-ts="tutorBadge"，搭档面板下方），玩家点开再看（合体技引导 v2 · Q3，制作人定 B）；气泡摆位不进保护区。
 * 性能：没有 rAF、没有常驻计时器（气泡自动收起是一次性 setTimeout）；空闲时才算候选，DOM 只在值变化时写（bubble 的写入缓存）。 */
import { EV } from '../battle/contracts.js';
import { registerLocator, hasLocator, locate } from '../battle/inspect.js';
import { createBubble, CHUBI_S } from './bubble.js';
import { openDialog } from './dialog.js';
import { factsOf, stateFacts, guideStep, guideDone } from './battle_rules.js';
import { tipText, soulPages } from './tips.js';
import * as store from './store.js';
import { classifyHand, createOrderHints } from './order_hints.js';
import { MO } from '../battle/shared.js';
import { HUD } from '../battle/layout.js';

const TIP_MS = 7000;          // 普通提示自动收起
const GAP_MS = 700;           // 两条提示之间至少停一下（不连珠炮）
const PER_TURN = 3;           // 每个己方回合最多弹几条（引导、星痕、星魂、首领星位盘不算：它们出现时就是该讲的时候）
const CAP_FREE = new Set(['b.mark', 'b.order', 'b.const', 'b.link', 'b.combo', 'b.soul', 'b.soulAid', 'b.revive']);
const ATTR = { card: 'uid', prep: 'pid', switch: 'pid', revealStrip: 'pid' };
const BADGE_Y = HUD.partnerL.y + HUD.partnerL.h + 12;   // "啾比有话 N"：搭档面板下方

export function createTutorView(opts) {
  const o = opts || {};
  let ctx = null, bub = null, mounted = false, unloc = [];
  const stats = { writes: 0, shown: [] };
  let pending = [];             // 候选 [{id, at, who}]
  let guideOn = false, guideCur = null, perTurn = 0, turn = 0, gapUntil = 0, soulBusy = false, dlg = null, lastVm = null;
  let tutorBattle = false, order = null, orderKey = '', orderList = [], hoverT = 0;   // 教学关卡：出牌顺序提示
  let parked = [], badge = null, badgeN = null, badgeK = -1, shownSpec = null;   // 首领演出时收起的提示（"啾比有话 N"）

  const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
  const vmLan = (vm) => !!vm && vm.mode === 'lan';
  function nameOf(pid, vm) {
    if (!pid) return '';
    if (vmLan(vm) && pid === vm.local) return '你';
    const c = ctx && ctx.config ? ctx.config() : null;
    return (c && c.names && c.names[pid]) || (pid === 'p1' ? '1P' : '2P');
  }
  /** 模板上下文：{me}{mate} 跟着本机视角；{who} = 事件涉及的人（星痕 / 点名 / 倒下），这时 {mate} = 他的搭档。 */
  function words(vm, who) {
    const me = vm.local, mate = vm.partner;
    if (who) return { who: nameOf(who, vm), me: nameOf(me, vm), mate: nameOf(who === 'p1' ? 'p2' : 'p1', vm) };
    return { me: nameOf(me, vm), mate: nameOf(mate, vm) };
  }

  /* ---------- 定位 ---------- */
  function domRect(t) {
    if (!ctx || !t || !t.kind) return null;
    const a = ATTR[t.kind] || 'ref';
    const sel = t.sel || (`[data-ts="${t.kind}"]` + (t.ref != null ? `[data-${a}="${t.ref}"]` : ''));
    let el = null;
    try { el = ctx.dom.stage.querySelector(sel); } catch (e) { return null; }
    if (!el || el.hidden) return null;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return null;   // 不看 opacity：世界层迁 GPU 后 DOM 留作 opacity 0 的几何代理
    const r = el.getBoundingClientRect();
    if (!r || (!r.width && !r.height)) return null;
    const td = ctx.services.toDesign, p = td(r.left, r.top), q = td(r.right, r.bottom);
    return { x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y };
  }
  function actorRect(t) {
    const an = ctx && ctx.services && ctx.services.anchor;
    if (!an || !t || !t.ref) return null;
    const hd = an(t.ref, 'head'), ft = an(t.ref, 'foot');
    if (!hd || !ft) return null;
    const top = Math.min(hd.y, ft.y) - 20, bot = Math.max(hd.y, ft.y);
    return { x: ft.x - 60, y: top, w: 120, h: Math.max(60, bot - top) };
  }
  function where(at) {
    if (!at) return null;
    const r = locate(at);
    if (r) return r;
    if (at.kind === 'marks' || at.kind === 'intent') return locate({ kind: 'actor', ref: at.ref });   // 层数小标 0 层时藏起：退回指单位
    return null;
  }
  const inStage = (r) => !!r && r.x + r.w > 0 && r.y + r.h > 0 && r.x < 1600 && r.y < 900;

  /* ---------- 队列 ---------- */
  function push(list) {
    for (const f of list) {
      if (!store.want(f.id)) continue;
      if (pending.some((p) => p.id === f.id)) continue;
      pending.push(f);
    }
  }
  /** 战场上的单位 / 星痕 / 意图牌：气泡先放左边（上方是意图牌与凝视线，下方是血条与手牌）。 */
  const SIDE_FIELD = ['left', 'right', 'bottom', 'top'];
  const orderOf = (at) => (at && (at.kind === 'marks' || at.kind === 'actor' || at.kind === 'intent') ? SIDE_FIELD : null);
  function show(id, rect, text, ms, at) {
    shownSpec = { id, text, at };
    bub.show({ id, rect, text, ms, order: orderOf(at) });
    if (!stats.shown.includes(id)) stats.shown.push(id);
    stats.writes = bub.stats.writes;
  }
  /** 空闲时：引导优先（"星痕"那条先讲一句），其次按到达顺序的事件提示，再其次局面提示。 */
  function flush(vm) {
    if (!mounted || !vm || !vm.state || soulBusy) return;
    const S = vm.state;
    if (!store.tipsOn()) { if (bub.current()) bub.hide(); pending = []; return; }
    paintOrder(vm);
    if (S.phase === 'won' || S.phase === 'lost') { bub.hide(); return; }
    if (vm.busy) return;   // 演出中不读布局、不换气泡（播完那次 update 再算）
    const cur = bub.current();
    // 当前在显示的：引导步骤跟着局面换；普通提示跟着目标挪
    if (cur && cur.startsWith('b.guide.')) {
      const st = guideOn ? guideStep(S, vm) : null;
      if (st && st.id === cur && sameAt(st.at, guideCur && guideCur.at)) { const r = where(st.at); if (inStage(r)) bub.move(r); return; }
      bub.hide(); guideCur = null;
    } else if (cur) {
      const p = curSpec && where(curSpec.at);
      if (inStage(p)) { bub.move(p); return; }
      bub.hide();
    }
    if (S.phase !== 'player') return;
    if (now() < gapUntil) { later(vm); return; }
    // ① 星痕先讲一句（第一场开局的星痕来自遗物，引导要用到它）
    const mk = pending.find((p) => p.id === 'b.mark');
    if (mk && tryShow(mk, vm)) return;
    // ② 首场引导
    if (guideOn) {
      const st = guideStep(S, vm);
      if (st) {
        const r = where(st.at);
        if (inStage(r)) { guideCur = st; show(st.id, r, tipText(st.id, words(vm)), 0, st.at); return; }
      }
    }
    // ③ 教学关卡：出牌顺序标签第一次出现时讲一句
    if (tutorBattle && order && order.count() && store.want('b.order') && !pending.some((p) => p.id === 'b.order')) pending.unshift({ id: 'b.order', at: { kind: 'orderTag' } });
    // ④ 事件提示 → 局面提示（每回合最多 PER_TURN 条）
    push(stateFacts(S, vm));
    for (const f of pending.slice()) {
      if (perTurn >= PER_TURN && !CAP_FREE.has(f.id)) continue;
      if (tryShow(f, vm)) return;
      pending = pending.filter((p) => p !== f);   // 目标已经不在了（敌人死了、牌打出去了）：这次作罢，下次再出现时重新触发
    }
  }
  let curSpec = null;
  function tryShow(f, vm) {
    if (!store.want(f.id)) { pending = pending.filter((p) => p !== f); return false; }
    const r = where(f.at);
    if (!inStage(r)) return false;
    pending = pending.filter((p) => p !== f);
    store.markSeen(f.id);
    curSpec = f;
    if (!CAP_FREE.has(f.id)) perTurn++;
    show(f.id, r, tipText(f.id, words(vm, f.who)), TIP_MS, f.at);
    return true;
  }
  const sameAt = (a, b) => !!a && !!b && a.kind === b.kind && a.ref === b.ref;
  let laterT = 0;
  function later(vm) {
    if (laterT) return;
    laterT = setTimeout(() => { laterT = 0; if (mounted && ctx) flush(ctx.vm ? ctx.vm() : vm); }, Math.max(60, gapUntil - now() + 20));
  }
  function onHidden() { curSpec = null; gapUntil = now() + GAP_MS; if (ctx) later(ctx.vm ? ctx.vm() : lastVm); }

  /* ---------- 首领演出：提示收成"啾比有话 N"小签，点开再看 ---------- */
  const perfOn = () => !!(ctx && ctx.services && ctx.services.guard && ctx.services.guard.perfOn());
  function paintBadge() {
    if (!badge) return;
    const n = store.tipsOn() ? parked.length : 0;
    if (n === badgeK) return;
    badgeK = n;
    badge.hidden = !n;
    badgeN.textContent = String(n);
    stats.writes++;
  }
  function parkCurrent() {
    const cur = bub.current();
    if (!cur) return;
    if (String(cur).startsWith('b.guide.')) { bub.hide(); guideCur = null; return; }   // 引导步骤跟着局面重算，不用收
    if (shownSpec && shownSpec.id === cur && !parked.some((p) => p.id === cur)) parked.push(shownSpec);
    bub.hide(); curSpec = null;
    paintBadge();
  }
  function openParked() {
    if (!parked.length || perfOn() || !bub) return;
    const f = parked.shift();
    let r = where(f.at);
    if (!inStage(r)) r = { x: HUD.partnerL.x, y: BADGE_Y, w: 160, h: 40 };   // 目标已经不在了：指着小签自己
    curSpec = f.at ? f : null;
    show(f.id, r, f.text, TIP_MS, f.at);
    paintBadge();
  }
  function dropParked() { parked = []; paintBadge(); }

  /* ---------- 出牌顺序提示（教学关卡） ---------- */
  function hotCard(uid) {
    if (!ctx) return false;
    let el = null;
    try { el = ctx.dom.stage.querySelector(`[data-ts="card"][data-uid="${uid}"]`); } catch (e) { return false; }
    return !!el && (el.hasAttribute('data-hover') || el.hasAttribute('data-sel'));
  }
  function paintOrder(vm) {
    if (!order) return;
    const S = vm && vm.state;
    const on = tutorBattle && store.tipsOn() && !vm.busy && !soulBusy && !!S && S.phase === 'player' && !!S.players && !!S.players[vm.local];
    order.show(on);
    if (!on) return;
    const P = S.players[vm.local];
    const key = [S.turn, vm.local, P.energy, P.ready, P.down, (P.hand || []).map((c) => c.uid).join(','), (S.enemies || []).map((e) => `${e.id}:${e.alive ? 1 : 0}:${e.marks ? e.marks.p1 + '/' + e.marks.p2 : ''}`).join(';')].join('|');
    if (key !== orderKey) { orderKey = key; try { orderList = P.ready ? [] : classifyHand(S, vm.local, ctx.rules); } catch (e) { orderList = []; if (ctx.report) ctx.report('tutor.order', e); } }
    order.paint(orderList, (uid) => locate({ kind: 'card', ref: uid }), hotCard);
  }
  /** 悬停 / 选中让手牌放大、重排：过渡播完再摆一次标签（一次性计时器，只在教学关卡）。 */
  function onPointer() {
    if (!tutorBattle || !order) return;
    clearTimeout(hoverT);
    hoverT = setTimeout(() => { hoverT = 0; const vm = ctx && ctx.vm ? ctx.vm() : null; if (vm && !vm.busy) paintOrder(vm); }, MO.t3 + 30);
  }

  function endGuide() { if (!guideOn) return; guideOn = false; store.markSeen('b.guide'); if (bub && String(bub.current() || '').startsWith('b.guide.')) bub.hide(); guideCur = null; }

  /* ---------- 星魂：第一次有人倒下 ---------- */
  function onDown(ev, vm) {
    const S = vm.state;
    if (!S || !S.players || !store.want('b.soul')) return;
    const mate = S.players[ev.pid === 'p1' ? 'p2' : 'p1'];
    if (!mate || mate.down) return;   // 两人都倒下 = 输了，不讲
    store.markSeen('b.soul');
    if (!stats.shown.includes('b.soul')) stats.shown.push('b.soul');
    const c = words(vm, ev.pid);
    if (vmLan(vm)) {   // 局域网：不暂停，本机气泡指着倒下的人（不阻塞对方）
      const r = where({ kind: 'actor', ref: ev.pid });
      if (inStage(r)) { curSpec = { id: 'b.soul', at: { kind: 'actor', ref: ev.pid } }; shownSpec = { id: 'b.soul', text: tipText('b.soul', c), at: curSpec.at }; bub.show({ id: 'b.soul', rect: r, text: tipText('b.soul', c), ms: TIP_MS + 3000, order: ['right', 'top', 'bottom', 'left'] }); }
      return;
    }
    // 热座：暂停事件泵，剧情对话框逐页讲；Esc（弹层栈）= 跳过
    bub.hide();
    soulBusy = true;
    const host = ctx.dom.ui, layers = ctx.services.layers;
    const p = openDialog({ host, pages: soulPages(c).map((text) => ({ text, hl: `[data-ts="actor"][data-ref="${ev.pid}"]` })), who: 'chubi', speaker: '啾比', modal: true, keys: 'advance', pos: 'top' })
      .then((h) => {
        dlg = h;
        if (layers && h.el) layers.push(h.el, () => h.skip());
        return h.done.then(() => { if (layers && h.el) layers.pop(h.el); });
      })
      .catch((e) => { if (ctx && ctx.report) ctx.report('tutor.soul', e); })
      .then(() => { dlg = null; soulBusy = false; gapUntil = now() + GAP_MS; });
    if (ctx.services.hold) ctx.services.hold(p);
  }

  /* ---------- 视图接口 ---------- */
  return {
    stats,
    mount(c) {
      ctx = c;
      bub = createBubble({ host: c.dom.ui, cls: 'is-battle', avoid: () => (ctx && ctx.services && ctx.services.guard ? ctx.services.guard.list() : null), onClose: (id) => { if (String(id).startsWith('b.guide.')) endGuide(); onHidden(); }, onTimeout: () => onHidden() });
      order = createOrderHints(bub.el, c.dom.ui.ownerDocument);
      {
        const d = c.dom.ui.ownerDocument;
        badge = d.createElement('button');
        badge.type = 'button'; badge.className = 'tu-badge'; badge.hidden = true;
        badge.setAttribute('data-ts', 'tutorBadge'); badge.setAttribute('title', '首领演出时收起的提示，点开看');
        badge.style.left = HUD.partnerL.x + 'px'; badge.style.top = BADGE_Y + 'px';
        const av = d.createElement('img'); av.className = 'tu-badge-av'; av.setAttribute('src', CHUBI_S); av.setAttribute('alt', ''); av.setAttribute('draggable', 'false'); badge.appendChild(av);
        const t = d.createElement('span'); t.textContent = '啾比有话'; badge.appendChild(t);
        badgeN = d.createElement('b'); badge.appendChild(badgeN);
        badge.addEventListener('click', (e) => { e.stopPropagation(); openParked(); });
        bub.el.appendChild(badge);
        badgeK = -1;
      }
      order.show(false);
      if (c.dom.stage && c.dom.stage.addEventListener) { c.dom.stage.addEventListener('pointerover', onPointer); c.dom.stage.addEventListener('pointerout', onPointer); unloc.push(() => { c.dom.stage.removeEventListener('pointerover', onPointer); c.dom.stage.removeEventListener('pointerout', onPointer); }); }
      unloc.push(registerLocator('*', domRect));
      if (!hasLocator('actor')) unloc.push(registerLocator('actor', (t) => actorRect(t) || domRect(t)));
      mounted = true;
    },
    play(ev, vm) {
      if (!mounted || !ev) return;
      lastVm = vm;
      if (ev.type === EV.BATTLE_START) {
        store.refresh();
        pending = []; perTurn = 0; turn = 0; guideCur = null; bub.hide(); dropParked();
        const c = ctx.config ? ctx.config() : null;
        guideOn = !!(c && c.firstHand) && store.want('b.guide');
        tutorBattle = guideOn;   // 教学关卡 = 开局时还要引导的这一场（整场显示出牌顺序提示，打完就不再出现）
        orderKey = ''; orderList = []; if (order) { order.clear(); order.show(false); }
        return;
      }
      if (!store.tipsOn()) return;
      if (ev.type === EV.TURN_START) { turn = ev.turn | 0; perTurn = 0; if (turn > 2) endGuide(); }
      if (guideDone(ev)) endGuide();
      if (perfOn()) parkCurrent();
      if (ev.type === EV.VICTORY || ev.type === EV.DEFEAT) { endGuide(); pending = []; bub.hide(); dropParked(); tutorBattle = false; if (order) { order.clear(); order.show(false); } return; }
      if (ev.type === EV.DOWN) { onDown(ev, vm); return; }
      // 引导指着的那张牌打出去了：气泡先收起（播完再算下一步）
      if (ev.type === EV.CARD_PLAY && guideCur && guideCur.at.ref === ev.uid) { bub.hide(); guideCur = null; }
      push(factsOf(ev, vm.state));
    },
    update(vm) {
      if (!mounted) return;
      lastVm = vm;
      flush(vm);
    },
    clear() { pending = []; guideCur = null; curSpec = null; orderKey = ''; dropParked(); if (order) { order.clear(); order.show(false); } if (bub) bub.hide(); if (dlg) { try { dlg.close(); } catch (e) { /* 忽略 */ } } },
    destroy() {
      mounted = false;
      clearTimeout(laterT); laterT = 0; clearTimeout(hoverT); hoverT = 0;
      for (const f of unloc.splice(0)) f();
      if (dlg) { try { dlg.close(); } catch (e) { /* 忽略 */ } }
      if (bub) bub.destroy();
      bub = null; ctx = null;
    },
    /** 测试钩子（main.js 挂到 window.__tutor.battle）。 */
    test: () => ({ parked: parked.map((p) => p.id), tutorBattle, order: order ? order.count() : 0, current: bub ? bub.current() : null, pending: pending.map((p) => p.id), guide: guideOn, step: guideCur ? guideCur.id : null, at: guideCur ? Object.assign({ target: guideCur.target || null }, guideCur.at) : null, shown: stats.shown.slice(), soul: soulBusy }),
  };
}
