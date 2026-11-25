/* hud · #ts-ui 里的 ts-hud 层（契约 §9 hud）
 * 顶栏（遭遇名 / 回合 / 重开·下一场）、能量星盘、热座切换页签、牌堆计数（点开查看）、亮牌按钮、搭档准备行、结束回合三态、
 * 搭档面板（识别色名字、生命 / 格挡 / 能量、手牌张数、预备中的牌、已准备、已亮牌；热座下点它切换）、搭档亮牌条、星魂之助三选一。
 * 能量、牌堆、亮牌、结束回合都是"当前操作角色"（vm.local）的；搭档面板与亮牌条是 vm.partner 的。
 * 全部坐标来自 layout.HUD；全部颜色来自令牌（--pc 由 .ts-p1 / .ts-p2 映射）。值只在 update 里按 vm 写，play 只放会自己消失的小动画。
 */
import { HUD } from '../layout.js';
import { svg as uiIcon } from '../../ui/icons.js';
import { CMD, UI, PIDS } from '../contracts.js';
import { h, sv, place } from './dom.js';
import {
  endTurnView, readyView, pipAngles, star4, stripStep, encName, phaseLabel, refName, soulDesc, findEnemy, frac, PILE_NAME, incomingLeft, trapNote,
} from './logic.js';

const RESTART_ARM_MS = 2500;   // "换种子重开"点第一下后，这么久内再点一次才真的重开

const MAX_PIPS = 8;                    // 星盘上最多画几颗能量星（超过只写数字）
const SOUL_ICON = { guard: 'guard', draw: 'draw', mark: 'mark' };
const EMPTY = Object.freeze([]);
const f1 = (v) => Math.round(v * 10) / 10;

export function createPanels(env) {
  const { doc, ctx, W, icon, layers } = env;
  const L = layers.hud;
  const anims = new Set();
  const btn = (cls, parent, ts) => {
    const b = h(doc, 'button', 'ts-hud-btn ' + cls, parent);
    b.type = 'button';
    if (ts) b.setAttribute('data-ts', ts);
    return b;
  };
  const play = (el, kf, opt) => {
    const a = el.animate(kf, opt);
    anims.add(a);
    a.finished.then(() => anims.delete(a), () => anims.delete(a));
    return a;
  };

  /* ============ 顶栏 ============ */
  place(h(doc, 'div', 'ts-hud-top', L), HUD.topbar);
  const floor = h(doc, 'div', 'ts-hud-floor', L);
  place(floor, HUD.floor);
  const floorT = h(doc, 'span', 'ts-hud-floor-t', floor);
  const round = h(doc, 'div', 'ts-hud-round', L);
  place(round, HUD.round);
  const roundTier = h(doc, 'b', 'ts-hud-tier', round);
  roundTier.setAttribute('data-ts', 'battleTier');
  const roundN = h(doc, 'span', 'ts-hud-round-n', round);
  const roundS = h(doc, 'span', 'ts-hud-round-s', round);
  const sys = h(doc, 'div', 'ts-hud-sys', L);
  place(sys, HUD.sysbtn);
  // 顶栏重开：实际是"同遭遇、换下一个种子"（与结算面板的"换种子再来"同口径），所以叫"换种子重开"；
  // 战斗中误点代价大：第一下变成"确认重开？"，2.5 秒内再点一次才执行
  const sysAgain = btn('ts-hud-sysbtn', sys, 'sysRestart');
  sysAgain.textContent = '换种子重开';
  sysAgain.title = '同一遭遇、换一个种子重新开一场（要点两下确认）';
  const sysNext = btn('ts-hud-sysbtn', sys, 'sysNext');
  sysNext.textContent = '下一场';
  let armT = 0, armed = null;
  const disarm = () => {
    if (!armed) return;
    clearTimeout(armT);
    armed.textContent = armed === sysNext ? '下一场' : '换种子重开';
    armed.removeAttribute('data-armed');
    armed = null;
    armT = 0;
    env.stats.writes++;
  };
  function requestRestart(button) {
    const phase = ctx.vm()?.state?.phase;
    const finished = phase === 'won' || phase === 'lost';
    const confirmed = armed === button;
    disarm();
    if (finished || confirmed) return env.restart(button === sysNext);
    armed = button;
    armed.textContent = button === sysNext ? '确认放弃？' : '确认重开？';
    armed.setAttribute('data-armed', '');
    env.stats.writes++;
    armT = setTimeout(disarm, RESTART_ARM_MS);
  }
  sysAgain.addEventListener('click', () => requestRestart(sysAgain));
  sysNext.addEventListener('click', () => requestRestart(sysNext));

  /* ============ 能量星盘（战斗小样 v1 的造型：深色宝石 + 金刻度 + 上半圈能量星；外圈一道当前角色识别色）============ */
  const E = HUD.energy, er = E.r;
  const RT = Math.round(er * 0.84);   // 刻度环 / 能量星所在半径
  const en = h(doc, 'div', 'ts-hud-energy', L);
  en.setAttribute('data-ts', 'energy');
  place(en, { x: E.cx - er, y: E.cy - er, w: er * 2, h: er * 2 });
  const esvg = sv(doc, 'svg', { viewBox: -er + ' ' + -er + ' ' + 2 * er + ' ' + 2 * er, class: 'ts-hud-en-svg', 'aria-hidden': 'true' }, en);
  const grad = sv(doc, 'radialGradient', { id: 'ts-hud-gem', cx: '50%', cy: '38%', r: '65%' }, sv(doc, 'defs', null, esvg));
  sv(doc, 'stop', { offset: 0, class: 'ts-hud-gem0' }, grad);
  sv(doc, 'stop', { offset: 1, class: 'ts-hud-gem1' }, grad);
  sv(doc, 'circle', { r: er - 2, class: 'ts-hud-en-bg' }, esvg);
  let tick = '';
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2, r0 = i % 10 ? RT - 4 : RT - 7;
    tick += 'M' + f1(Math.cos(a) * r0) + ' ' + f1(Math.sin(a) * r0) + ' L' + f1(Math.cos(a) * RT) + ' ' + f1(Math.sin(a) * RT) + ' ';
  }
  sv(doc, 'path', { d: tick, class: 'ts-hud-en-tick' }, esvg);
  sv(doc, 'circle', { r: RT, class: 'ts-hud-en-ring' }, esvg);
  sv(doc, 'circle', { r: Math.round(er * 0.93), class: 'ts-hud-en-pc' }, esvg);
  sv(doc, 'circle', { r: Math.round(er * 0.6), class: 'ts-hud-en-gem' }, esvg);
  sv(doc, 'circle', { r: Math.round(er * 0.6), class: 'ts-hud-en-gemline' }, esvg);
  sv(doc, 'path', { d: star4(0, 0, er * 0.54, er * 0.09), class: 'ts-hud-en-cross' }, esvg);
  const pipG = sv(doc, 'g', null, esvg);
  const pips = [];
  for (let i = 0; i < MAX_PIPS; i++) {
    const g = sv(doc, 'g', { class: 'ts-hud-pip' }, pipG);
    sv(doc, 'circle', { r: 8, class: 'ts-hud-pip-glow' }, g);
    sv(doc, 'path', { d: star4(0, 0, 7, 1.7), class: 'ts-hud-pip-star' }, g);
    W.show(g, false);
    pips.push(g);
  }
  const denyRing = sv(doc, 'circle', { r: Math.round(er * 0.93), class: 'ts-hud-en-deny' }, esvg);
  const enN = h(doc, 'div', 'ts-hud-en-n', en);
  const enW = h(doc, 'span', 'ts-hud-en-w', enN);   // flex 居中的内容外包一层（UI设计/坑.md #64）
  const enV = h(doc, 'span', 'ts-hud-en-v', enW);
  const enM = h(doc, 'span', 'ts-hud-en-m', enW);
  let pipN = -1;

  function layoutPips(m) {
    const ang = pipAngles(Math.min(m, MAX_PIPS));
    for (let i = 0; i < MAX_PIPS; i++) {
      const on = i < ang.length;
      W.show(pips[i], on);
      if (on) {
        const a = (ang[i] * Math.PI) / 180;
        W.attr(pips[i], 'transform', 'translate(' + f1(Math.cos(a) * RT) + ' ' + f1(Math.sin(a) * RT) + ')');
      }
    }
  }

  /* ============ 热座切换页签（Tab 键由控制器处理；联机隐藏）============ */
  const sw = h(doc, 'div', 'ts-hud-switch', L);
  place(sw, HUD.switch);
  sw.title = '切换当前操作的角色（Tab）';
  h(doc, 'span', 'ts-hud-kbd ts-hud-sw-kbd', sw, 'Tab');   // 一人操控两名角色的核心快捷键：键帽直接画在页签上（UI设计/范例 #4）
  const tabs = Object.create(null);
  for (let i = 0; i < PIDS.length; i++) {
    const pid = PIDS[i];
    const b = btn('ts-hud-tab ts-' + pid, sw, 'switch');
    b.setAttribute('data-pid', pid);
    const nm = h(doc, 'span', 'ts-hud-tab-nm', b);
    const st = h(doc, 'span', 'ts-hud-tab-st', b);
    b.addEventListener('click', () => ctx.emit(UI.SWITCH, { pid: pid }));
    tabs[pid] = { b, nm, st };
  }

  /* ============ 牌堆（当前角色的；点开分页查看）============ */
  const piles = Object.create(null);
  for (const which of ['draw', 'discard', 'exhaust']) {
    const b = btn('ts-hud-pile', L, 'pile');
    b.setAttribute('data-pile', which);
    place(b, HUD[which]);
    b.innerHTML = uiIcon(which, { size: 40 });
    const n = h(doc, 'b', 'ts-hud-pile-n', b);
    h(doc, 'span', 'ts-hud-pile-lb', b, PILE_NAME[which]);
    b.title = PILE_NAME[which] + '（点开查看）';
    b.addEventListener('click', () => env.over.openViewer(which));
    piles[which] = { b, n };
  }

  /* ============ 亮牌按钮（本机把手牌亮给搭档；每个己方回合开始自动收起）============ */
  const rvb = btn('ts-hud-reveal', L, 'reveal');
  place(rvb, HUD.reveal);
  rvb.title = '把手牌亮给搭档看（每回合开始自动收起）';
  rvb.appendChild(icon('reveal'));
  const rvbT = h(doc, 'span', 'ts-hud-reveal-t', rvb);
  rvb.addEventListener('click', () => {
    const vm = ctx.vm();
    const p = vm && vm.state && vm.state.players[vm.local];
    if (p) ctx.dispatch({ type: CMD.REVEAL_HAND, pid: vm.local, on: !p.revealed });
  });

  /* ============ 搭档准备行 + 结束回合 ============ */
  const rdy = h(doc, 'div', 'ts-hud-ready', L);
  place(rdy, HUD.ready);
  const rdyW = h(doc, 'span', 'ts-hud-ready-w', rdy);
  const rdyNm = h(doc, 'span', 'ts-hud-ready-nm', rdyW);
  const rdySt = h(doc, 'span', 'ts-hud-ready-st', rdyW);
  const end = btn('ts-hud-end', L, 'endTurn');
  place(end, HUD.endTurn);
  const endMain = h(doc, 'span', 'ts-hud-end-main', end);
  const endSub = h(doc, 'span', 'ts-hud-end-sub', end);
  h(doc, 'span', 'ts-hud-kbd ts-hud-end-kbd', end, 'E');
  // 结束回合 / 取消准备只有一份实现：控制器的 services.endTurn（E 键也走它：准备后搭档没准备就自动切过去、胜负后 600ms 不响应）
  end.addEventListener('click', () => {
    const vm = ctx.vm();
    if (!vm || !vm.state) return;
    const v = endTurnView(vm.state, vm.local);
    if (v.mode !== 'end' && v.mode !== 'cancel') return;
    const f = env.svc().endTurn;
    if (typeof f === 'function') f();
  });

  /* ============ 热座切换提示：0.6 秒"操作：XX"（战场与手牌之间的空带）============ */
  const toast = h(doc, 'div', 'ts-hud-swtoast', layers.over);
  place(toast, HUD.switchToast);
  const toastIn = h(doc, 'div', 'ts-hud-swtoast-in', toast);
  const toastT = h(doc, 'span', null, toastIn);
  toast.style.display = 'none';
  let toastSeq = 0;

  /* ============ 搭档面板（贴在搭档所在一侧的顶部）============ */
  const pt = h(doc, 'div', 'ts-hud-partner', L);
  pt.setAttribute('data-ts', 'partner');
  pt.style.width = HUD.partnerL.w + 'px';
  pt.style.height = HUD.partnerL.h + 'px';
  const ptR1 = h(doc, 'div', 'ts-hud-pt-r1', pt);
  const ptNm = h(doc, 'span', 'ts-hud-pt-nm', ptR1);
  const ptSt = h(doc, 'span', 'ts-hud-pt-tag', ptR1);
  const ptRv = h(doc, 'span', 'ts-hud-pt-tag is-rv', ptR1, '已亮牌');
  const ptSw = h(doc, 'span', 'ts-hud-pt-sw', ptR1, '点此切换');
  const ptR2 = h(doc, 'div', 'ts-hud-pt-r2', pt);
  const ptBar = h(doc, 'span', 'ts-hud-pt-bar', ptR2);
  const ptFill = h(doc, 'i', null, ptBar);
  const ptHp = h(doc, 'span', 'ts-hud-pt-hp', ptR2);
  const kv = (key, title) => {
    const w = h(doc, 'span', 'ts-hud-pt-kv ts-hud-pt-' + key, ptR2);
    w.title = title;
    w.appendChild(icon(key));
    return { w, v: h(doc, 'span', null, w) };
  };
  const ptBlk = kv('block', '格挡');
  const ptEn = kv('energy', '能量');
  const ptHand = kv('hand', '手牌张数');
  const ptInc = kv('attack', '按当前格挡（含伏星必定给的格挡）预计的伤害范围。目标揭晓后会更新。');
  const ptIncT = h(doc, 'span', 'ts-hud-pt-trap', ptInc.w);
  const ptR3 = h(doc, 'div', 'ts-hud-pt-r3', pt);
  const ptR3w = h(doc, 'span', null, ptR3);
  const ptPrepL = h(doc, 'span', null, ptR3w);
  const ptPrepC = h(doc, 'b', null, ptR3w);
  const ptPrepT = h(doc, 'span', null, ptR3w);
  pt.addEventListener('click', () => {
    const vm = ctx.vm();
    if (vm && vm.mode !== 'lan') ctx.emit(UI.SWITCH, { pid: vm.partner });
  });

  /* ============ 搭档亮牌条（迷你卡叠放；悬停放大）============ */
  const strip = h(doc, 'div', 'ts-hud-strip', L);
  strip.setAttribute('data-ts', 'revealStrip');
  strip.style.width = HUD.revealL.w + 'px';
  strip.style.height = HUD.revealL.h + 'px';
  const stripHd = h(doc, 'div', 'ts-hud-strip-hd', strip);
  const stripHdW = h(doc, 'span', null, stripHd);
  const stripNm = h(doc, 'b', null, stripHdW);
  const stripTx = h(doc, 'span', null, stripHdW);
  const stripCards = h(doc, 'div', 'ts-hud-strip-cards', strip);
  W.show(strip, false);
  let stripSig = null;

  function buildStrip(pid, hand, rect) {
    stripCards.replaceChildren();
    env.over.hidePreview();
    const MC = HUD.miniCard;
    const step = stripStep(hand.length, rect.w - 20, MC.w, MC.step);
    for (let i = 0; i < hand.length; i++) {
      const inst = hand[i];
      const w = h(doc, 'div', 'ts-hud-mini', stripCards);
      w.style.left = f1(i * step) + 'px';
      w.style.width = MC.w + 'px';
      w.style.height = MC.h + 'px';
      w.appendChild(env.card(inst.id, { size: 'mini', pid: pid, inst: inst }));
      w.addEventListener('pointerenter', () => env.over.preview(inst.id, { size: 'hand', pid: pid, inst: inst }, env.rectOf(w)));
      w.addEventListener('pointerleave', () => env.over.hidePreview());
    }
    env.stats.writes++;
  }

  /* ============ 星魂之助（本机是星魂时，手牌区上方三选一；星印要再点一个敌人）============ */
  const soulT = h(doc, 'div', 'ts-hud-soul-title', L);
  place(soulT, HUD.soulTitle);
  const soulTW = h(doc, 'span', null, soulT);
  W.show(soulT, false);
  const soulBtns = [];
  for (let i = 0; i < 3; i++) {
    const S = HUD.soulOpt;
    const b = btn('ts-hud-soulopt', L, 'soulOpt');
    place(b, { x: S.x + i * S.step, y: S.y, w: S.w, h: S.h });
    const row = h(doc, 'span', 'ts-hud-soulopt-r', b);
    const ic = h(doc, 'span', 'ts-hud-soulopt-ic', row);
    const nm = h(doc, 'span', 'ts-hud-soulopt-nm', row);
    const ds = h(doc, 'span', 'ts-hud-soulopt-ds', b);
    const o = { b, ic, nm, ds, kind: null, need: false, idx: i };
    b.addEventListener('click', () => onSoul(o));
    W.show(b, false);
    soulBtns.push(o);
  }
  /* 星印选敌的状态在 vm.aim（kind 'soulMark'，控制器经 UI.SOUL_AIM 写入）：stage 照常画可选框与聚焦圈，hud 不私存。 */
  function isPicking(vm) { return !!(vm && vm.aim && vm.aim.kind === 'soulMark' && vm.aim.pid === vm.local); }
  /** 能不能用星魂之助：问 core（selectors.check，与 apply 同序），界面不自己排 phase / ready / used 的先后。
   *  星印的 target 给 null：其余条件都满足时 core 回 'target'（= 还差选一个敌人）。 */
  function soulReason(s, pid, kind) {
    const f = ctx.rules && ctx.rules.check;
    if (typeof f !== 'function') return null;
    const r = f(s, { type: CMD.SOUL_AID, pid, kind, target: null });
    return r && !r.ok ? r.reason : null;
  }

  function onSoul(o) {
    const vm = ctx.vm();
    if (!vm || !vm.state || !o.kind) return;
    // 要选目标、且只差目标：进入 / 退出"点一个敌人"。其余情况直接发指令，由 core 校验（原因字由 DENY 回来贴上）
    if (o.need && soulReason(vm.state, vm.local, o.kind) === 'target') {
      ctx.emit(UI.SOUL_AIM, { pid: vm.local, on: !isPicking(vm) });
      return;
    }
    ctx.dispatch({ type: CMD.SOUL_AID, pid: vm.local, kind: o.kind, target: null });
  }

  function updSoul(vm, s) {
    const me = s.players[vm.local], mate = s.players[vm.partner];
    const on = !!me && !!me.down && s.phase === 'player';
    const picking = isPicking(vm);
    W.show(soulT, on);
    const f = ctx.rules && ctx.rules.soulOptions;
    const opts = on && typeof f === 'function' ? f(s, vm.local) || EMPTY : EMPTY;
    // 灰掉的原因来自 core：护佑（不用选目标）的校验结果代表三个按钮共同的前提（已准备 / 本回合已用 …）
    const why = on ? soulReason(s, vm.local, 'guard') : null;
    const off = on && !!why;
    for (let i = 0; i < soulBtns.length; i++) {
      const o = soulBtns[i], it = opts[i];
      W.show(o.b, !!it);
      if (!it) continue;
      if (o.kind !== it.kind) {
        o.kind = it.kind;
        W.attr(o.b, 'data-kind', it.kind);
        o.ic.replaceChildren(icon(SOUL_ICON[it.kind] || it.kind));
        env.stats.writes++;
      }
      o.need = !!it.needTarget;
      W.text(o.nm, it.label);
      W.text(o.ds, soulDesc(it, mate && mate.name));
      W.attr(o.b, 'data-off', off ? why : null);
      W.cls(o.b, 'is-picking', picking && it.needTarget);
      W.cls(o.b, 'ts-p1', vm.local === 'p1');
      W.cls(o.b, 'ts-p2', vm.local === 'p2');
    }
    if (on) {
      W.text(soulTW, picking ? '点一个敌人刻下星痕（右键或 Esc 取消）'
        : me.ready ? '星魂之助 · 已准备结束回合'
        : me.soulAidUsed ? '星魂之助 · 本回合已用'
        : '星魂之助 · 每回合一次，帮搭档一把');
    }
  }

  /* ============ update ============ */
  function update(vm) {
    const s = vm.state;
    const me = s.players[vm.local], mate = s.players[vm.partner];
    const lan = vm.mode === 'lan';
    const over = s.phase === 'won' || s.phase === 'lost';

    // 顶栏
    const nm = encName(ctx.data, s.enc);
    W.text(floorT, '第' + (['', '一', '二', '三', '四'][s.act || 1] || s.act) + '幕 · ' + (nm || '遭遇 ' + (s.enc || '')));   // 多幕：按遭遇所属幕（state.act）
    W.text(roundN, '第 ' + s.turn + ' 回合');
    W.text(roundS, phaseLabel(s));
    W.attr(round, 'data-phase', s.phase);
    const tierName = s.tier === 'elite' ? '精英' : s.tier === 'boss' ? '首领' : '普通';
    W.text(roundTier, tierName);
    W.attr(round, 'data-tier', s.tier === 'elite' || s.tier === 'boss' ? s.tier : 'normal');

    // 能量（当前角色）
    W.cls(en, 'ts-p1', vm.local === 'p1');
    W.cls(en, 'ts-p2', vm.local === 'p2');
    W.attr(en, 'data-pid', vm.local);
    W.cls(en, 'is-soul', !!me.down);
    const ne = me.energy | 0, me2 = me.maxEnergy | 0;
    W.attr(en, 'data-value', ne);
    // 星魂不行动：能量写"—"（不再显示倒下前剩的数）
    W.text(enV, me.down ? '—' : ne);
    W.text(enM, me.down ? '' : '/' + me2);
    if (me2 !== pipN) { pipN = me2; layoutPips(me2); }
    for (let i = 0; i < MAX_PIPS; i++) W.cls(pips[i], 'is-on', i < ne);

    // 切换页签
    W.show(sw, !lan);
    for (let i = 0; i < PIDS.length; i++) {
      const pid = PIDS[i], t = tabs[pid], p = s.players[pid], act = vm.local === pid;
      W.cls(t.b, 'is-active', act);
      W.attr(t.b, 'aria-pressed', act ? 'true' : 'false');
      W.text(t.nm, p.name || '');
      W.text(t.st, act ? (p.ready ? '已准备' : '操作中') : readyView(p, lan).short);
    }

    // 牌堆（当前角色）
    W.text(piles.draw.n, me.draw.length);
    W.text(piles.discard.n, me.discard.length);
    W.text(piles.exhaust.n, me.exhaust.length);
    W.cls(piles.exhaust.b, 'is-empty', me.exhaust.length === 0);

    // 亮牌按钮（星魂没有手牌，不显示）
    W.show(rvb, !me.down && !over);
    W.cls(rvb, 'ts-p1', vm.local === 'p1');
    W.cls(rvb, 'ts-p2', vm.local === 'p2');
    W.cls(rvb, 'is-on', !!me.revealed);
    W.text(rvbT, me.revealed ? '收起亮牌' : '亮牌');
    W.attr(rvb, 'data-off', s.phase !== 'player' ? 'phase' : null);

    // 搭档准备行
    W.show(rdy, !over);
    W.cls(rdy, 'ts-p1', vm.partner === 'p1');
    W.cls(rdy, 'ts-p2', vm.partner === 'p2');
    const mr = readyView(mate, lan);
    W.attr(rdy, 'data-kind', mr.kind);
    W.text(rdyNm, mate.name || '');
    W.text(rdySt, mr.text);

    // 结束回合三态（+ 战斗结束）
    const ev = endTurnView(s, vm.local);
    W.attr(end, 'data-mode', ev.mode);
    W.attr(end, 'data-off', ev.enabled ? null : ev.mode);
    W.attr(end, 'aria-disabled', ev.enabled ? null : 'true');
    W.cls(end, 'ts-p1', vm.local === 'p1');
    W.cls(end, 'ts-p2', vm.local === 'p2');
    W.text(endMain, ev.label);
    W.text(endSub, (me.name || '') + (me.ready ? ' · 已准备' : me.down ? ' · 星魂' : ''));

    // 搭档面板
    const side = vm.scene && vm.scene.pside === 'R' ? 'R' : 'L';
    const pr = side === 'R' ? HUD.partnerR : HUD.partnerL;
    W.px(pt, 'left', pr.x);
    W.px(pt, 'top', pr.y);
    W.cls(pt, 'ts-p1', vm.partner === 'p1');
    W.cls(pt, 'ts-p2', vm.partner === 'p2');
    W.attr(pt, 'data-pid', vm.partner);
    W.cls(pt, 'is-lan', lan);
    W.cls(pt, 'is-down', !!mate.down);
    W.text(ptNm, mate.name || '');
    W.attr(ptSt, 'data-kind', mr.kind);
    W.text(ptSt, mr.short);
    W.show(ptRv, !!mate.revealed && !mate.down);
    W.show(ptSw, !lan);
    W.sx(ptFill, mate.down ? 0 : frac(mate.hp, mate.maxHp));
    W.text(ptHp, mate.down ? '—' : mate.hp + '/' + mate.maxHp);   // 星魂：第一行的状态标已写"星魂"，这一行全是数字
    W.show(ptBlk.w, mate.block > 0);
    W.text(ptBlk.v, mate.block);
    W.text(ptEn.v, mate.down ? '—' : mate.energy + '/' + mate.maxEnergy);
    W.text(ptHand.v, mate.hand.length);
    // 预计受伤（格挡后）：selectors.incoming 减当前格挡；≤ 0 灰显；没人打他不显示
    const inc = incomingLeft(ctx.rules, s, vm.partner);
    W.show(ptInc.w, inc != null);
    if (inc != null) { W.text(ptInc.v, inc); W.attr(ptInc.w, 'data-zero', inc === 0 ? '' : null); }
    { const tn = inc != null ? trapNote(ctx.rules, s, vm.partner, true) : ''; W.show(ptIncT, !!tn); if (tn) W.text(ptIncT, tn); }   // 伏星格挡：必定（已计）/ 可能 分开写
    const prep = vm.prep ? vm.prep[vm.partner] : null;
    const showPrep = !!prep && !mate.ready && !mate.down;
    W.cls(ptR3, 'is-empty', !showPrep);
    if (showPrep) {
      W.text(ptPrepL, '预备：');
      W.text(ptPrepC, env.cardName(s, vm.partner, prep.id));
      const tn = prep.target ? refName(s, prep.target) : '';
      W.text(ptPrepT, tn ? ' → ' + tn : '');
    } else {
      W.text(ptPrepL, mate.down ? '星魂没有手牌' : mate.ready ? '已准备结束回合' : '还没选牌');
      W.text(ptPrepC, '');
      W.text(ptPrepT, '');
    }

    // 搭档亮牌条
    const sOn = !!mate.revealed && !mate.down;
    W.show(strip, sOn);
    if (!sOn) {
      if (stripSig !== null) { stripSig = null; stripCards.replaceChildren(); env.over.hidePreview(); env.stats.writes++; }
    } else {
      const rr = side === 'R' ? HUD.revealR : HUD.revealL;
      W.px(strip, 'left', rr.x);
      W.px(strip, 'top', rr.y);
      W.attr(strip, 'data-pid', vm.partner);
      W.cls(strip, 'ts-p1', vm.partner === 'p1');
      W.cls(strip, 'ts-p2', vm.partner === 'p2');
      W.text(stripNm, mate.name || '');
      W.text(stripTx, ' 亮出的手牌 · ' + mate.hand.length + ' 张');
      let sig = vm.partner + side;
      for (let i = 0; i < mate.hand.length; i++) sig += ',' + mate.hand[i].uid;
      if (sig !== stripSig) { stripSig = sig; buildStrip(vm.partner, mate.hand, rr); }
    }

    // 星魂之助
    updSoul(vm, s);
  }

  return {
    update,
    /** 热座切换：被激活的页签与结束回合按钮的副标题弹一下 + 0.6 秒"操作：XX"。 */
    switchPop(vm) {
      if (!vm || !(vm.speed > 0)) return;
      const k = 1 / vm.speed;
      const t = tabs[vm.local];
      if (t) play(t.b, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: env.dur.m * k, easing: env.ease.out });
      play(endSub, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: env.dur.m * k, easing: env.ease.out });
      const p = vm.state && vm.state.players[vm.local];
      const seq = ++toastSeq;
      toastT.textContent = '操作：' + ((p && p.name) || '');
      toast.className = 'ts-hud-swtoast ts-' + vm.local;
      toast.style.display = '';
      env.stats.writes += 3;
      const a = play(toastIn, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none', offset: 0.2 },
        { opacity: 1, transform: 'none', offset: 0.75 }, { opacity: 0, transform: 'none' }], { duration: (env.dur.m + env.dur.l) * k });   // 640 = t3 + t4（UI 动效统一：只用五档，原字面 600）
      const off = () => { if (seq === toastSeq) { toast.style.display = 'none'; env.stats.writes++; } };
      a.finished.then(off, off);
    },
    /** UI.DENY 原因 = 能量：星盘抖一下 + 红圈闪一下（一次性 WAAPI，无 fill）。 */
    flashEnergy(vm) {
      if (!vm || !(vm.speed > 0)) return;
      const k = 1 / vm.speed;
      play(en, [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)', offset: 0.2 }, { transform: 'translateX(5px)', offset: 0.4 },
        { transform: 'translateX(-3px)', offset: 0.6 }, { transform: 'translateX(3px)', offset: 0.8 }, { transform: 'translateX(0)' }],
      { duration: env.dur.m * k });
      play(denyRing, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: env.dur.l * k });
    },
    /** energy 事件（本机）：数字弹一下。 */
    pulseEnergy(vm) {
      if (!(vm.speed > 0)) return;
      play(enW, [{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: env.dur.m / vm.speed, easing: env.ease.impact || env.ease.out });
    },
    /** 牌堆计数跳一下（list 来自 logic.pileBumps，常量数组）。 */
    bumpPiles(list, vm) {
      if (!list.length || !(vm.speed > 0)) return;
      for (let i = 0; i < list.length; i++) {
        play(piles[list[i]].n, [{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: env.dur.m / vm.speed, easing: env.ease.impact || env.ease.out });
      }
    },
    /** 被拒绝时原因字贴在哪（设计坐标）。 */
    anchorRect(a) {
      if (a === 'endTurn') return HUD.endTurn;
      if (a === 'reveal') return HUD.reveal;
      if (a && a.indexOf('soul:') === 0) {
        const k = a.slice(5), S = HUD.soulOpt;
        for (let i = 0; i < soulBtns.length; i++) if (soulBtns[i].kind === k) return { x: S.x + i * S.step, y: S.y, w: S.w, h: S.h };
        return HUD.soulTitle;
      }
      return null;
    },
    /** UI.PICK：只在"星印选敌"时处理；返回是否吃掉了这次点击。 */
    onPick(p) {
      const vm = ctx.vm();
      if (!isPicking(vm) || !p) return false;
      if (p.button === 2) { ctx.emit(UI.SOUL_AIM, { pid: vm.local, on: false }); return true; }
      const e = findEnemy(vm.state, p.ref);
      if (!e || !e.alive) return true;
      ctx.emit(UI.SOUL_AIM, { pid: vm.local, on: false });
      ctx.dispatch({ type: CMD.SOUL_AID, pid: vm.local, kind: 'mark', target: p.ref });
      return true;
    },
    /** 取消选敌（Esc / 右键空白 / 重开）。返回是否真的取消了什么。 */
    cancelPick() {
      const vm = ctx.vm();
      if (!isPicking(vm)) return false;
      ctx.emit(UI.SOUL_AIM, { pid: vm.local, on: false });
      return true;
    },
    isPicking() { return isPicking(ctx.vm()); },
    destroy() {
      for (const a of anims) a.cancel();
      anims.clear();
      if (armT) { clearTimeout(armT); armT = 0; }
    },
  };
}
