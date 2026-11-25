/* hud · 单位身上的条（#ts-world 里的 ts-unit 层，契约 §8 / §9）
 * 每个单位一组：血条（滞后条 + 瞄准时"预计扣掉"段）、格挡圆标、状态行（悬停出关键词浮窗）；
 * 玩家倒下时血条换成"星魂"标；本机存活、搭档是星魂时，搭档脚下出唤醒按钮（全场只有一个）。
 * 站位只从 services.figOf 取（stage 先 update）；坐标偏移只从 layout 的 UNIT / HUD.revive 取。
 * 死亡的敌人整组隐藏（槽位由 stage 保留）。屏幕上停留的样子全部由 update 按 vm 画；play 只给格挡标一个"弹一下"。
 */
import { bindInspect } from '../inspect.js';
import { UNIT, HUD } from '../layout.js';
import { CMD, UI, PIDS } from '../contracts.js';
import { h } from './dom.js';
import { frac, previewSeg, statusSig, statusValue, reviveText, incomingLeft, trapNote } from './logic.js';
import { statusIconKey, iconLw, ICON_COL, ICON_OL, registerWorldHandler } from '../world_view.js';
import { svg as uiIcon, ICONS as UI_ICONS } from '../../ui/icons.js';
import { powersOf, powerSig, powerChips, powerTip } from './powers.js';

const r1 = (v) => Math.round(v * 10) / 10;

export function createUnits(env) {
  const { doc, ctx, W, icon, layers } = env;
  const L = layers.unit;
  const units = new Map();          // ref → 单位条
  const seg = { x: 0, w: 0 };       // previewSeg 的复用输出
  let roster = null;                // 敌人名单签名（换遭遇时重建）
  let reviveFor = null;             // 唤醒按钮当前挂在谁脚下
  // 世界层（GPU）：血条 / 格挡徽 / 状态小标 / 被动画在全局舞台上（env.world() 在画时）；悬停走渲染器命中测试（world_view 路由）
  let wTip = null;
  const wOffs = [];
  const tipShow = (t) => {
    const w = env.world(); const r = w && w.rectOf(t.type, t.ref, t.key); if (!r) return;
    wTip = t.ref + ':' + t.key;
    if (String(t.key).indexOf('pw') === 0) { const u = units.get(t.ref), o = u ? powerTip(u.pl, t.key) : null; if (o) env.over.tip.show(r, null, o); return; }   // 能力小标：名字 ×层数 + 合计效果
    const u = units.get(t.ref), chip = u && u.chips.get(t.key);
    env.over.tip.show(r, [t.key], chip && chip.lines && chip.lines.length ? { lines: chip.lines } : undefined);
  };
  const tipHide = () => { if (wTip) { wTip = null; env.over.tip.hide(); } };
  wOffs.push(registerWorldHandler('chip', { enter: tipShow, leave: tipHide }), registerWorldHandler('passive', { enter: tipShow, leave: tipHide }));

  // —— 唤醒按钮：全场一个，挂到倒地搭档的脚下（槽位脚底，不含星魂上浮），代替其血条 ——
  const rv = h(doc, 'button', 'ts-hud-btn ts-hud-revive', L);
  rv.type = 'button';
  rv.setAttribute('data-ts', 'revive');
  rv.style.width = HUD.revive.w + 'px';
  rv.style.height = HUD.revive.h + 'px';
  rv.appendChild(icon('soul'));
  const rvT = h(doc, 'span', 'ts-hud-revive-t', rv);
  W.show(rv, false);
  rv.addEventListener('click', onRevive);

  function onRevive() {
    const vm = ctx.vm();
    if (!vm || !vm.state) return;
    const cmd = { type: CMD.REVIVE, pid: vm.local };
    const f = ctx.rules && ctx.rules.canRevive;
    const r = typeof f === 'function' ? f(vm.state, vm.local) : null;
    // 打不出的原因用 selectors 的（= core 真拒绝的原因），自己发 DENY，不 dispatch（与 cards 点灰牌同一做法）
    if (r && !r.ok) ctx.emit(UI.DENY, { cmd: cmd, pid: vm.local, reason: r.reason || 'badCmd' });
    else ctx.dispatch(cmd);
  }

  function build(ref, isPlayer) {
    const root = h(doc, 'div', 'ts-hud-unit ' + (isPlayer ? 'is-player' : 'is-enemy'), L);
    root.setAttribute('data-ref', ref);
    // 血条（data-ts="hp"，契约 TEST_ATTR）
    const bar = h(doc, 'div', 'ts-hud-hp', root);
    bar.setAttribute('data-ts', 'hp');
    bar.setAttribute('data-ref', ref);
    bar.style.height = UNIT.hpH + 'px';
    const lag = h(doc, 'i', 'ts-hud-hp-lag', bar);
    const fill = h(doc, 'i', 'ts-hud-hp-fill', bar);
    const pv = h(doc, 'i', 'ts-hud-hp-pv', bar);
    const tx = h(doc, 'span', 'ts-hud-hp-tx', bar);
    // 格挡圆标：血条左侧（UNIT.blkDx / blkDy 相对脚底，换算成相对血条顶）
    const blk = h(doc, 'div', 'ts-hud-blk', root);
    blk.style.left = UNIT.blkDx + 'px';
    blk.style.top = (UNIT.blkDy - UNIT.hpDy) + 'px';
    blk.style.width = blk.style.height = UNIT.blkSize + 'px';
    blk.appendChild(icon('block'));
    const bn = h(doc, 'span', 'ts-hud-blk-n', blk);
    // 瞄准时"会得到多少格挡"（护盾牌指向自己 / 搭档）
    const bpv = h(doc, 'span', 'ts-hud-blk-pv', root);
    bpv.style.right = 'calc(100% + ' + (2 - UNIT.blkDx) + 'px)';
    bpv.style.top = (UNIT.blkDy - UNIT.hpDy) + 'px';
    bpv.style.height = UNIT.blkSize + 'px';
    // 状态行
    const st = h(doc, 'div', 'ts-hud-st', root);
    st.style.top = (UNIT.stDy - UNIT.hpDy) + 'px';
    st.style.height = UNIT.stH + 'px';
    const soul = isPlayer ? h(doc, 'div', 'ts-hud-soultag', root) : null;
    if (soul) { soul.appendChild(icon('soul')); h(doc, 'span', null, soul, '星魂'); }
    // 玩家：血条右侧"将受 N"（本回合预计受伤，格挡后；数值只来自 selectors.incoming）
    const inc = isPlayer ? h(doc, 'div', 'ts-hud-inc', root) : null;
    const incV = inc ? h(doc, 'span', null, inc) : null;
    const incT = inc ? h(doc, 'span', 'ts-hud-inc-trap', inc) : null;   // 伏星：必定给的格挡（已算进 N）/ 可能给的（没算进去）分开写（selectors.trapGuard）
    // 敌人：名字在血条之上；意图牌的悬停浮窗里也有
    const nm = isPlayer ? null : h(doc, 'div', 'ts-hud-ename', root);
    const nmT = nm ? h(doc, 'span', null, nm) : null;
    // 玩家：转轮（闭环 v1.2 装填 / 射出）——6 个弹孔；只在牌组里有装填 / 射出牌或转轮非空时显示。
    // 后排：状态行下方；本机（站前排）：状态行右侧、"将受 N"下面——前排脚底 +48…+62 会压在手牌后面（测试岗 2026-11-20）。
    // 两个位置走 CSS 变量，hud.css 按 .is-local 选用
    let am = null;
    if (isPlayer) {
      const el = h(doc, 'div', 'ts-hud-ammo', root);
      el.setAttribute('data-ts', 'ammo');
      el.style.setProperty('--am-below', (UNIT.stDy + UNIT.stH + 2 - UNIT.hpDy) + 'px');
      el.style.setProperty('--am-side', (UNIT.stDy - UNIT.hpDy + 3) + 'px');
      el.appendChild(icon('ammo', { size: 14 }));
      const pips = [];
      for (let i = 0; i < 6; i++) pips.push(h(doc, 'i', 'ts-hud-ammo-pip', el));
      const n = h(doc, 'span', 'ts-hud-ammo-n', el);
      am = { el, pips, n };
      W.show(el, false);
    }
    const u = { ref, isPlayer, root, bar, lag, fill, pv, tx, blk, bn, bpv, st, soul, inc, incV, incT, nm, nmT, am, chips: new Map(), pchips: [], pwEls: [], pl: null, passives: null, sig: null, hp: NaN, max: NaN, tipOn: false };
    if (am) {
      bindInspect(am.el, () => { u.tipOn = true; env.over.tip.show(env.rectOf(am.el), ['ammo', 'load', 'fire']); }, () => { if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); } });
    }
    W.show(pv, false); W.show(blk, false); W.show(bpv, false);
    if (soul) W.show(soul, false);
    if (inc) W.show(inc, false);
    if (nm) W.show(nm, false);
    units.set(ref, u);
    return u;
  }

  function makeChip(u, key) {
    const el = h(doc, 'div', 'ts-hud-chip', null);
    el.setAttribute('data-key', key);
    el.appendChild(icon(key));
    const dot = h(doc, 'i', 'ts-hud-chip-dot', el);
    const v = h(doc, 'span', 'ts-hud-chip-v', el);
    W.show(dot, false);
    const c = { el, v, dot, key, on: false };
    // 悬停出关键词浮窗（矩形在悬停那一刻换算一次，不在 pointermove 里读布局）
    bindInspect(el, () => { u.tipOn = true; const cur = u.chips.get(key); env.over.tip.show(env.rectOf(el), [key], cur && cur.lines && cur.lines.length ? { lines: cur.lines } : undefined); }, () => { if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); } });   // 触屏：长按 = 悬停（规范 §9）
    u.chips.set(key, c);
    return c;
  }

  /** 敌人被动的小标（常驻显示，悬停出说明；selectors.passives）。和状态同名的（晶簇）状态行里已有就不重复。 */
  function passiveChip(u, p) {
    const el = h(doc, 'div', 'ts-hud-chip is-passive', null);
    el.setAttribute('data-passive', p.key);
    h(doc, 'span', 'ts-hud-chip-p', el, p.name);
    bindInspect(el, () => { u.tipOn = true; env.over.tip.show(env.rectOf(el), [p.key]); }, () => { if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); } });
    return { el, key: p.key, name: p.name };
  }

  /** 能力小标（DOM 回落；合体技引导 v2 · Q4）：图标 + 层数，金圈 = 能力；悬停 = 名字 ×层数 + 合计效果。签名变了才整组重建（打出能力牌时）。 */
  function powerChipEls(u) {
    for (const el of u.pwEls) el.remove();
    u.pwEls = [];
    for (const c of powerChips(u.pl)) {
      const el = h(doc, 'div', 'ts-hud-chip is-power' + (c.more ? ' is-more' : ''), null);
      el.setAttribute('data-power', c.id || 'more');
      if (c.more) h(doc, 'span', 'ts-hud-chip-v', el, c.more);
      else {
        if (UI_ICONS[c.icon]) { const ic = h(doc, 'span', 'ts-hud-chip-pi', el); ic.innerHTML = uiIcon(c.icon, { size: 14 }); }
        else el.appendChild(icon(c.icon, { size: 14 }));
        if (c.value != null) h(doc, 'span', 'ts-hud-chip-v', el, String(c.value));
      }
      const key = c.key;
      bindInspect(el, () => { const o = powerTip(u.pl, key); if (!o) return; u.tipOn = true; env.over.tip.show(env.rectOf(el), null, o); }, () => { if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); } });
      u.pwEls.push(el);
    }
  }

  /** 状态行：签名变了才重排（按 statusList 的顺序 appendChild，已有节点只移动、不新建；能力小标排在状态后面，被动小标排在最后）。 */
  function rebuildChips(u, list) {
    for (const c of u.chips.values()) c.on = false;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const c = u.chips.get(it.key) || makeChip(u, it.key);
        c.on = true;
        c.lines = it.lines || null;
        W.text(c.v, statusValue(it));
        W.cls(c.el, 'is-buff', it.kind === 'buff');
        W.cls(c.el, 'is-debuff', it.kind === 'debuff');
        W.attr(c.el, 'aria-label', it.label || null);
        // 锁定 / 环暮的昼面（第二幕首领）：value = 'p1' | 'p2'，画成该角色的识别色圆点
        const lp = (it.key === 'lock' || it.key === 'day') && (it.value === 'p1' || it.value === 'p2') ? it.value : null;
        W.show(c.dot, !!lp);
        W.cls(c.dot, 'ts-p1', lp === 'p1');
        W.cls(c.dot, 'ts-p2', lp === 'p2');
        u.st.appendChild(c.el);
        env.stats.writes++;
      }
    }
    for (const c of u.chips.values()) W.show(c.el, c.on);
    powerChipEls(u);
    for (const el of u.pwEls) { u.st.appendChild(el); env.stats.writes++; }
    for (let i = 0; i < u.pchips.length; i++) {
      const pc = u.pchips[i];
      const dup = u.chips.has(pc.key) && u.chips.get(pc.key).on;
      W.show(pc.el, !dup);
      u.st.appendChild(pc.el);
      env.stats.writes++;
    }
    if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); }
    if (wTip && wTip.indexOf(u.ref + ':') === 0) tipHide();
  }

  /** 敌人名单变了（换遭遇 / 重开）：删掉不在名单里的敌人条，缺的补上。 */
  function syncRoster(s) {
    const es = s.enemies || [];
    let sig = (s.echo || '') + '|';   // 带上织机守卫的回响（S.echo）：同一份名单换了回响也要重建被动小标
    for (const enemy of es) sig += enemy.id + ':' + enemy.key + ',';
    if (sig === roster) return;
    roster = sig;
    for (const [ref, u] of units) {
      if (u.isPlayer) continue;
      if (es.some(enemy => enemy.id === ref && enemy.key === u.key)) continue;
      if (u.tipOn) env.over.tip.hide();
      u.root.remove();
      units.delete(ref);
      const w = env.world();
      if (w) { w.del('hp:' + ref); w.del('st:' + ref); }
    }
    for (const enemy of es) if (!units.has(enemy.id)) build(enemy.id, false).key = enemy.key;
    // 被动是静态的：名单变了时按 selectors.passives 建一次
    const pf = ctx.rules && ctx.rules.passives;
    for (let i = 0; i < es.length; i++) {
      const u = units.get(es[i].id);
      const pk = es[i].key + '|' + (s.echo || '');   // 织机守卫的被动按回响的首领给（S.echo）：同一个 id 换了敌人 / 回响（重开、调试换 echo）要重建
      if (!u || (u.passives && u.pk === pk)) continue;
      if (u.pchips) for (const pc of u.pchips) pc.el.remove();
      u.pk = pk;
      u.passives = typeof pf === 'function' ? pf(s, es[i].id) || [] : [];
      u.pchips = u.passives.map((p) => passiveChip(u, p));
      u.sig = null;   // 下次 update 重排状态行（带上被动小标）
    }
  }

  function updUnit(u, vm, s, d, figOf, statusList, aimPv) {
    const fig = d && typeof figOf === 'function' ? figOf(u.ref) : null;
    const vis = !!fig && (u.isPlayer || !!d.alive);
    W.show(u.root, vis);
    const wv = env.world();
    if (!vis) { if (u.tipOn) { u.tipOn = false; env.over.tip.hide(); } if (wv) worldOff(wv, u); return; }
    W.xy(u.root, fig.x - fig.hpW / 2, fig.y + UNIT.hpDy);
    W.px(u.root, 'width', fig.hpW);
    const down = u.isPlayer && !!d.down;
    W.cls(u.root, 'is-down', down);
    W.cls(u.root, 'is-local', u.ref === vm.local);
    W.show(u.bar, !down);
    W.show(u.st, !down);
    if (u.soul) W.show(u.soul, down && reviveFor !== u.ref);
    // 将受 N（玩家，己方回合）：selectors.incoming 减当前格挡；≤ 0 灰显；没人打他不显示
    if (u.inc) {
      const left = incomingLeft(ctx.rules, s, u.ref);
      W.show(u.inc, left != null);
      if (left != null) { W.text(u.incV, '将受 ' + left); W.attr(u.inc, 'data-zero', left === 0 ? '' : null); }
      const tn = left != null ? trapNote(ctx.rules, s, u.ref) : '';
      W.show(u.incT, !!tn);
      if (tn) W.text(u.incT, tn);
    }
    // 敌人名字：改由 stage 常驻画在头顶（世界层 / DOM 两路，制作人 2026-11-22，战斗视觉岗）；这块血条上方的悬停小牌不再出现，免得同一个名字出两处
    if (u.nm) W.show(u.nm, false);
    if (u.am) updAmmo(u, s, down);
    if (down) { W.show(u.blk, false); W.show(u.bpv, false); if (wv) worldOff(wv, u); return; }

    // 血量：数值变了才拼字；填充与滞后条写同一个比例，滞后条靠 CSS 过渡的延迟追上（只动 transform）
    if (u.hp !== d.hp || u.max !== d.maxHp) {
      u.hp = d.hp; u.max = d.maxHp;
      W.text(u.tx, d.hp + '/' + d.maxHp);
      W.attr(u.bar, 'data-hp', d.hp);
    }
    const f = frac(d.hp, d.maxHp);
    W.sx(u.fill, f);
    W.sx(u.lag, f);

    // 瞄准预览（vm.aim.preview 是 selectors.preview 的结果 = 真结算；busy 时为 null）
    const p = aimPv ? aimPv[u.ref] : null;
    previewSeg(d.hp, d.maxHp, p ? p.hpLoss : 0, seg);
    W.show(u.pv, seg.w > 0);
    if (seg.w > 0) W.seg(u.pv, seg.x, seg.w);
    W.attr(u.bar, 'data-lethal', !!(p && p.lethal));
    const gain = p && p.blockGain > 0 ? p.blockGain : 0;
    W.show(u.bpv, gain > 0);
    if (gain > 0) W.text(u.bpv, '+' + gain);

    // 格挡
    W.show(u.blk, d.block > 0);
    if (d.block > 0) W.text(u.bn, d.block);

    // 状态行
    const list = statusList ? statusList(s, u.ref) : null;
    const pl = u.isPlayer ? powersOf(ctx.rules, s, u.ref) : null;   // 能力牌（selectors.powerList，CORE_REV 20）
    const sig = statusSig(list) + powerSig(pl);
    if (sig !== u.sig) { u.sig = sig; u.pl = pl; rebuildChips(u, list); }
    if (wv) worldUnit(wv, u, vm, d, fig, p, gain, list);
  }

  /* —— 世界层（GPU）：血条（读数锚槽位：静止站位，前冲不跟）、格挡徽、"+N 格挡"预览、状态行；world.set 浅比较，值没变不重建 —— */
  function worldOff(wv, u) { wv.set('hp:' + u.ref, 'hp', u.ref, { show: false }); wv.set('st:' + u.ref, 'chips', u.ref, { show: false }); if (wTip && wTip.indexOf(u.ref + ':') === 0) tipHide(); }
  function worldUnit(wv, u, vm, d, fig, p, gain, list) {
    const x = fig.x - fig.hpW / 2, y = fig.y + UNIT.hpDy, k = vm.speed > 0 ? 1 / vm.speed : 0;
    wv.set('hp:' + u.ref, 'hp', u.ref, {
      show: true, boxed: true, x: r1(x), y: r1(y), w: r1(fig.hpW), h: UNIT.hpH, hp: d.hp, max: d.maxHp, player: u.isPlayer, local: u.ref === vm.local,
      pv: seg.w > 0 ? [Math.round(seg.x * 1000) / 1000, Math.round(seg.w * 1000) / 1000] : null, lethal: !!(p && p.lethal),
      block: d.block > 0 ? d.block : 0, blk: { x: r1(x + UNIT.blkDx), y: r1(fig.y + UNIT.blkDy), s: UNIT.blkSize },
      bpv: gain, bpvAt: { right: r1(x + UNIT.blkDx - 2), cy: r1(fig.y + UNIT.blkDy + UNIT.blkSize / 2) },
      k, durF: env.dur.s, durL: env.dur.l, durD: env.dur.m,
    });
    const items = [];
    if (list) for (let i = 0; i < list.length; i++) {
      const it = list[i], key = it.key;
      const col = key === 'burn' ? '--danger' : key === 'ward' ? '--block' : it.kind === 'buff' ? '--buff' : it.kind === 'debuff' ? '--debuff' : '--text-on-indigo';
      const ik = statusIconKey(key);
      const lp = (key === 'lock' || key === 'day') && (it.value === 'p1' || it.value === 'p2') ? it.value : null;
      items.push({ key, icon: ik, lw: iconLw(ik), iconCol: ICON_COL[key] || col, ol: ICON_OL[key] || null, col, value: statusValue(it), big: key === 'burn' || key === 'ward', dot: lp ? (lp === 'p1' ? '--c-p1' : '--c-p2') : null });
    }
    for (const c of powerChips(u.pl)) {   // 能力小标：金圈图标 + 层数（世界层 buildChips 认 pw / more）
      if (c.more) items.push({ key: c.key, more: c.more, pw: true });
      else { const ik = statusIconKey(c.icon); items.push({ key: c.key, icon: ik, lw: iconLw(ik), iconCol: '--gold-bright', col: '--gold-bright', value: c.value, pw: true }); }
    }
    for (const pc of u.pchips) if (!(u.chips.has(pc.key) && u.chips.get(pc.key).on)) items.push({ key: pc.key, passive: pc.name });
    wv.set('st:' + u.ref, 'chips', u.ref, { show: true, x: r1(x), y: r1(fig.y + UNIT.stDy), h: UNIT.stH, items });
  }

  /** 转轮：数值只来自 selectors.ammoView；值没变不写（弹孔只切 data-on，CSS 只过渡 opacity）。 */
  function updAmmo(u, s, down) {
    const f = ctx.rules && ctx.rules.ammoView;
    const av = typeof f === 'function' ? f(s, u.ref) : null;
    const on = !down && !!av && (av.uses || av.n > 0);
    W.show(u.am.el, on);
    if (!on) return;
    for (let i = 0; i < u.am.pips.length; i++) W.attr(u.am.pips[i], 'data-on', i < av.n ? '' : null);
    W.text(u.am.n, av.n + '/' + av.cap);
    W.attr(u.am.el, 'data-n', String(av.n));
  }

  function updRevive(vm, s, figOf) {
    const me = s.players[vm.local], mate = s.players[vm.partner];
    const on = s.phase === 'player' && !!me && !me.down && !!mate && !!mate.down && typeof figOf === 'function';
    const fig = on ? figOf(vm.partner) : null;
    reviveFor = fig ? vm.partner : null;
    W.show(rv, !!fig);
    if (!fig) return;
    W.xy(rv, fig.x + HUD.revive.dx, fig.y + HUD.revive.dy);
    const f = ctx.rules && ctx.rules.canRevive;
    const r = typeof f === 'function' ? f(s, vm.local) : null;
    W.text(rvT, reviveText(r));
    W.attr(rv, 'data-off', r && !r.ok ? (r.reason || 'off') : null);
    W.attr(rv, 'data-pid', vm.partner);
    W.cls(rv, 'ts-p1', vm.local === 'p1');
    W.cls(rv, 'ts-p2', vm.local === 'p2');
  }

  for (let i = 0; i < PIDS.length; i++) build(PIDS[i], true);

  return {
    update(vm) {
      const s = vm.state;
      const svc = env.svc();
      const figOf = svc.figOf;
      const sl = ctx.rules && typeof ctx.rules.statusList === 'function' ? ctx.rules.statusList : null;
      const aimPv = vm.aim && vm.aim.preview ? vm.aim.preview : null;
      syncRoster(s);
      updRevive(vm, s, figOf);   // 先定唤醒按钮挂在谁脚下，再画单位条（那人的"星魂"标让位给按钮）
      for (let i = 0; i < PIDS.length; i++) updUnit(units.get(PIDS[i]), vm, s, s.players[PIDS[i]], figOf, sl, aimPv);
      const es = s.enemies || [];
      for (let i = 0; i < es.length; i++) updUnit(units.get(es[i].id), vm, s, es[i], figOf, sl, aimPv);
    },
    /** block 事件：格挡标弹一下（只动 transform，无 fill；元素此刻可能还隐藏着，紧随其后的 update 会显示它）。 */
    popBlock(ref, vm) {
      const u = units.get(ref);
      if (!u || !(vm.speed > 0)) return;
      u.blk.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: env.dur.m / vm.speed, easing: env.ease.pop });
      const w = env.world();
      if (w) w.play('hp:' + ref, 'blkPop', { dur: env.dur.m / vm.speed });
    },
    /** 唤醒按钮的设计坐标矩形（拒绝原因字贴在它上方）。 */
    reviveRect(vm) {
      const figOf = env.svc().figOf;
      const fig = typeof figOf === 'function' ? figOf(vm.partner) : null;
      if (!fig) return null;
      return { x: fig.x + HUD.revive.dx, y: fig.y + HUD.revive.dy, w: HUD.revive.w, h: HUD.revive.h };
    },
    destroy() {
      rv.removeEventListener('click', onRevive);
      for (const f of wOffs) f();
      wOffs.length = 0;
      const w = env.world();
      if (w) for (const ref of units.keys()) { w.del('hp:' + ref); w.del('st:' + ref); }
      units.clear();
    },
  };
}
