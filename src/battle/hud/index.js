/* hud（界面）模块入口 · 战斗原型 v1
 * 契约：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md（§3 独占 src/battle/hud/**，§8 视图层约定，§9 hud 要点）。
 * createHud() → ViewModule { mount, update, play, destroy, stats }。状态全在工厂闭包里（每次 create 一份，UI设计/坑.md #37）。
 *
 * 自建三层：#ts-world 里的 ts-unit（单位条、唤醒按钮），#ts-ui 里的 ts-hud（顶栏、能量、牌堆、结束回合、搭档面板、亮牌条、切换页签、
 * 星魂之助）与 ts-over（横幅、结算面板、牌堆查看、关键词浮窗、原因字）。z-index 只用令牌；层容器 pointer-events: none，只有可点的元素打开。
 * 提供服务：services.icon（状态键 / 意图主类图标，唯一一套）、services.tip（关键词浮窗）。
 * 发出：ctx.dispatch（endTurn / unready / revealHand / soulAid / revive，pid 一律用 vm.local）；
 *       ctx.emit（SWITCH 切换角色、RESTART 重开 / 下一场 / 切换遭遇、DENY 唤醒打不出时按 canRevive 的原因自己发）。
 * 收听：UI.DENY（原因 = 能量时闪星盘；hud 自己的按钮被拒时把原因字贴在按钮上方）、UI.PICK（只在星魂之助·星印选敌时处理）、
 *       UI.HOTKEY {key:'cancel'}（取消选敌；没有弹层栈服务时也关牌堆查看）。
 * 规则一律走 ctx.rules（selectors）；值只在 update(vm) 里按呈现状态写；play 只放会自己消失的东西（横幅、计数跳动、星盘闪、格挡标弹）。
 * 样式在 hud.css，由整合入口统一 import（本文件不 import CSS，纯 node 桩能直接 import）。
 */
import { UI, EV, REJECT_TEXT } from '../contracts.js';
import { readTokens as readShared } from '../shared.js';
import { h, makeWriter, noFocus, rectToDesign } from './dom.js';
import { createIcons } from './icons.js';
import { createUnits } from './units.js';
import { createPanels } from './panels.js';
import { createOverlay } from './overlay.js';
import { bannerOf, pileBumps, denyAnchor, fallbackPile } from './logic.js';
import { worldOf } from '../world_view.js';
import { createGuard, isPerfEv } from './guard.js';

/* 动效令牌：控制器 mount 前读一次放进 ctx.tokens（src/battle/shared.js readTokens，时长统一换算成毫秒）；
 * 单测桩没有控制器时用同一个函数自己读。实际时长 = 基准 / vm.speed。 */
function readTokens(doc, c) {
  const tk = (c && c.tokens) || readShared(doc);
  return { dur: Object.assign({}, tk.dur), ease: Object.assign({}, tk.ease) };
}

export function createHud() {
  const stats = { writes: 0 };
  let ctx = null, env = null, units = null, panels = null, over = null;
  let layerEls = null;
  let speedK = null;
  const offs = [];
  const pend = new Set();   // 未到点的节拍（destroy 时直接放行，不让控制器干等）
  let ownIcon = null, ownTip = null, guard = null;

  function wait(ms) {
    return new Promise((res) => {
      const rec = { t: 0, res: res };
      rec.t = setTimeout(() => { pend.delete(rec); res(); }, ms);
      pend.add(rec);
    });
  }

  function onDeny(p) {
    if (!p || !env) return;
    const vm = ctx.vm();
    if (!vm) return;
    if (p.reason === 'energy' && (!p.pid || p.pid === vm.local)) panels.flashEnergy(vm);
    const a = denyAnchor(p.cmd);
    if (!a) return;   // 出牌类：cards 自己把原因字贴在牌上
    const r = a === 'revive' ? units.reviveRect(vm) : panels.anchorRect(a);
    if (r) over.hint(r, REJECT_TEXT[p.reason] || REJECT_TEXT.badCmd, vm);
  }

  function onPick(p) { if (panels) panels.onPick(p); }
  let lastLocal = null;

  function onHotkey(p) {
    if (!p || p.key !== 'cancel' || !panels) return;
    if (panels.cancelPick()) return;
    // 有弹层栈服务时 Esc 由控制器出栈调我们的 onClose；没有时这里兜底关牌堆查看
    const ls = env.svc().layers;
    if (over.isViewerOpen() && !(ls && typeof ls.push === 'function')) over.closeViewer(false);
  }

  return {
    stats,

    mount(c) {
      ctx = c;
      const doc = (c.dom.ui && c.dom.ui.ownerDocument) || document;
      const W = makeWriter(stats);
      const icon = createIcons(doc);
      const mk = (cls, parent) => {
        const el = h(doc, 'div', cls + ' ts-hud-layer', parent);
        el.setAttribute('data-owner', 'hud');
        el.addEventListener('mousedown', noFocus);
        return el;
      };
      layerEls = { unit: mk('ts-unit', c.dom.world), hud: mk('ts-hud', c.dom.ui), over: mk('ts-over', c.dom.ui) };
      const tk = readTokens(doc, c);
      guard = createGuard();
      env = {
        doc, ctx: c, W, stats, icon, layers: layerEls, dur: tk.dur, ease: tk.ease, wait, guard,
        svc: () => c.services || {},
        /** 世界层 UI（GPU）在画时给它，否则 null（DOM 版）：血条 / 格挡徽 / 状态小标推给它（世界层迁 GPU 2026-11-21）。 */
        world: () => { const w = worldOf(); return w && w.active() ? w : null; },
        rectOf: (el) => rectToDesign(el, (c.services || {}).toDesign),
        /** 卡面：cards 的 renderCard 服务；cards 没挂上时用一个只写牌名的占位（不冒充 data-ts="cardView"）。 */
        card(id, opts) {
          const rc = (c.services || {}).renderCard;
          if (typeof rc === 'function') return rc(id, opts);
          const el = h(doc, 'div', 'ts-hud-fbcard' + (opts && opts.size === 'mini' ? ' is-mini' : ''));
          h(doc, 'span', null, el, env.cardName(c.vm().state, opts && opts.pid, id));
          return el;
        },
        /** 牌名直接查卡表（不为一个名字走 cardView 拼整段说明，修复第 1 轮 #32）。 */
        cardName(s, pid, id) {
          const C = c.data && c.data.CARDS;
          const d = C && C[id];
          return (d && d.name) || '卡牌';
        },
        pileIds(s, pid, which) {
          const f = c.rules && c.rules.pile;
          return typeof f === 'function' ? f(s, pid, which) || [] : fallbackPile(s, pid, which);
        },
        /** 重开 / 下一场 / 切换遭遇（enc 是额外字段：控制器不认识时按 next 处理）；结算面板出现 600ms 内不响应。 */
        restart(next, enc) {
          if (over && over.resultLocked()) return;
          const p = { next: !!next };
          if (enc) p.enc = enc;
          c.emit(UI.RESTART, p);
        },
      };
      over = createOverlay(env);
      env.over = over;
      panels = createPanels(env);
      env.panels = panels;
      units = createUnits(env);
      env.units = units;
      // 服务：stage 的意图牌也用 icon；调用方判空
      if (c.services) {
        ownIcon = icon; ownTip = over.tip;
        c.services.icon = icon;
        c.services.tip = over.tip;
        c.services.guard = guard;   // 保护区 + 首领演出开关（合体技引导 v2 · Q3）
      }
      offs.push(c.on(UI.DENY, onDeny), c.on(UI.PICK, onPick), c.on(UI.HOTKEY, onHotkey));
      // 世界层开 / 关时（画质切换、上下文丢失 / 恢复）按最后一次 vm 重推一遍单位条（DOM 版的写入照旧）
      const wd = worldOf();
      if (wd) offs.push(wd.onActive(() => { const v = c.vm(); if (v && v.state && units) units.update(v); }));
    },

    update(vm) {
      if (!env || !vm || !vm.state || !vm.state.players) return;
      // 演出倍率 → CSS 过渡时长系数（时长 = 基准 × k，k = 1 / speed；speed 0 时 0 = 瞬时）
      const k = vm.speed > 0 ? 1 / vm.speed : 0;
      if (k !== speedK) {
        speedK = k;
        const ks = String(Math.round(k * 1000) / 1000);
        env.W.style(layerEls.unit, '--ts-hud-k', ks);
        env.W.style(layerEls.hud, '--ts-hud-k', ks);
        env.W.style(layerEls.over, '--ts-hud-k', ks);
      }
      if (!vm.busy && guard.perfOn()) guard.end();   // 首领演出：事件队列播完才算结束
      panels.update(vm);
      units.update(vm);
      over.update(vm);
      // 热座切换（vm.local 变了）：页签与结束回合按钮弹一下 + 0.6 秒"操作：XX"（一次性动画，不违反待机零动画）
      if (lastLocal !== null && lastLocal !== vm.local && vm.mode !== 'lan') panels.switchPop(vm);
      lastLocal = vm.local;
    },

    play(ev, vm) {
      if (!env || !ev) return;
      if (ev.type === EV.BATTLE_START) guard.clear();
      if (vm && isPerfEv(ev, vm.state)) { guard.start(); over.tip.hide(); }
      if (ev.type === EV.BATTLE_START) { panels.cancelPick(true); over.reset(); return; }
      if (!vm || !(vm.speed > 0)) return;
      switch (ev.type) {
        case EV.TURN_START:
        case EV.PHASE: {
          const b = bannerOf(ev);
          return b ? over.playBanner(b, vm) : undefined;
        }
        case EV.VICTORY:
        case EV.DEFEAT:
          return over.resultIn(vm);
        case EV.ENERGY:
          if (ev.pid === vm.local) panels.pulseEnergy(vm);
          return;
        case EV.DRAW:
        case EV.SHUFFLE:
        case EV.DISCARD_HAND:
        case EV.CARD_MOVE:
          panels.bumpPiles(pileBumps(ev, vm.local), vm);
          return;
        case EV.BLOCK:
          units.popBlock(ev.target, vm);
          return;
        case EV.DAMAGE:
          if (ev.hpLoss > 0 && ev.cause === 'rinUnseal') {
            const rings = ev.rings || (vm.state && vm.state.rules && vm.state.rules.rinRings) || 1;
            over.notice(`封星环解封（${rings} 环）：本场开战反噬失去 ${ev.hpLoss} 生命`, 'debuff', vm);
          } else if (ev.hpLoss > 0 && ev.cause === 'threeRingsBacklash') {
            over.notice(`三环尽解反噬：回合开始失去 ${ev.hpLoss} 生命`, 'debuff', vm);
          }
          return;
        default:
          return;
      }
    },

    destroy() {
      for (let i = 0; i < offs.length; i++) if (typeof offs[i] === 'function') offs[i]();
      offs.length = 0;
      for (const rec of pend) { clearTimeout(rec.t); rec.res(); }
      pend.clear();
      if (over) over.destroy();
      if (panels) panels.destroy();
      if (units) units.destroy();
      if (ctx && ctx.services) {
        if (ctx.services.icon === ownIcon) delete ctx.services.icon;
        if (ctx.services.tip === ownTip) delete ctx.services.tip;
        if (ctx.services.guard === guard) delete ctx.services.guard;
      }
      if (layerEls) { layerEls.unit.remove(); layerEls.hud.remove(); layerEls.over.remove(); }
      layerEls = null; env = null; units = null; panels = null; over = null; ctx = null; speedK = null; lastLocal = null; guard = null;
    },
  };
}
