/* hud · #ts-ui 里的 ts-over 层（契约 §8：横幅 / 牌堆查看 / 浮窗）
 * - 回合横幅（data-ts="banner"）：play 里放，显示 --dur-banner 后自己消失；节拍 ≤ 500ms。
 * - 结算面板（data-ts="result"）：phase = won / lost 时由 update 显示（屏幕上停留的样子 = f(vm)）；出现后 600ms 内不响应
 *   "再来 / 下一场 / 切换遭遇"（玩法系统/坑.md #9）；play(victory / defeat) 只给它一个入场动画。
 * - 牌堆查看：renderCard 分页 6×2，不滚动；进弹层栈（Esc 只关栈顶）；点遮罩或 ✕ 关闭。
 * - 关键词浮窗 services.tip：show(rect, keys, opts) / hide()，rect 用设计坐标；先右再左再下再上（logic.placeTip）；不进 services.guard 的保护区，首领演出期间不弹（hud/guard.js）。
 * - 拒绝原因字：贴在被拒绝的按钮上方，1.6 秒淡出（文案只用 REJECT_TEXT）。
 * - 搭档亮牌条的悬停放大。
 */
import { HUD, W as DW, H as DH } from '../layout.js';
import { svg as uiIcon } from '../../ui/icons.js';
import { h, place } from './dom.js';
import { pageInfo, placeTip, resultView, encName, ENC_GROUPS, pileTitle, clamp } from './logic.js';

const PER = HUD.pileView.cols * HUD.pileView.rows;
/* 结算面板：从横幅位向下展开（layout.js 没有单列这个矩形；整合时如需统一，可补 HUD.result 并改这里）。 */
const RESULT = Object.freeze({ x: HUD.banner.x - 80, y: HUD.banner.y, w: HUD.banner.w + 160, h: 276 });
const RESULT_LOCK_MS = 600;
const HINT_MS = 1600;
const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

export function createOverlay(env) {
  const { doc, ctx, W, layers } = env;
  const L = layers.over;
  const anims = new Set();
  const play = (el, kf, opt) => {
    const a = el.animate(kf, opt);
    anims.add(a);
    a.finished.then(() => anims.delete(a), () => anims.delete(a));
    return a;
  };
  const mkBtn = (cls, parent, ts, text) => {
    const b = h(doc, 'button', 'ts-hud-btn ' + cls, parent, text);
    b.type = 'button';
    if (ts) b.setAttribute('data-ts', ts);
    return b;
  };

  /* ============ 回合横幅 ============ */
  const banner = h(doc, 'div', 'ts-hud-banner', L);
  banner.setAttribute('data-ts', 'banner');
  place(banner, HUD.banner);
  const bTh = h(doc, 'div', 'ts-hud-banner-th', banner);   // 星丝：先自中心展开，靛釉带再进（UI 动效统一 §7 横幅）
  const bIn = h(doc, 'div', 'ts-hud-banner-in', banner);   // 外层定位、内层做动画（UI设计/坑.md #24）
  const bT = h(doc, 'div', 'ts-hud-banner-t', bIn);
  const bS = h(doc, 'div', 'ts-hud-banner-s', bIn);
  banner.style.display = 'none';
  let bSeq = 0;

  function playBanner(b, vm) {
    const seq = ++bSeq;
    bT.textContent = b.text;
    bS.textContent = b.sub || '';
    banner.setAttribute('data-kind', b.kind);
    banner.style.display = '';
    env.stats.writes++;
    // 三段各三分之一（令牌 --dur-banner = t3 进 + t3 停 + t3 出）：星丝展开 → 靛釉带落位 → 带沿星丝收起、星丝收回。
    // 节拍 = 进 + 停（≤ 500）：第一只敌人的预兆在横幅收起时开始，不和横幅的停留段叠在一起（诊断 #9）。
    const dur = env.dur.banner / vm.speed, ee = env.ease || {};
    play(bTh, [
      { opacity: 1, transform: 'scaleX(0)', easing: ee.enter || 'ease-out' },
      { opacity: 1, transform: 'scaleX(1)', offset: 1 / 3 },
      { opacity: 1, transform: 'scaleX(1)', offset: 0.72, easing: ee.exit || 'ease-in' },
      { opacity: 0, transform: 'scaleX(0)' },
    ], { duration: dur });
    const a = play(bIn, [
      { opacity: 0, transform: 'translateY(8px) scaleY(1)' },
      { opacity: 0, transform: 'translateY(8px) scaleY(1)', offset: 1 / 6, easing: ee.enter || 'ease-out' },
      { opacity: 1, transform: 'none', offset: 1 / 3 },
      { opacity: 1, transform: 'none', offset: 2 / 3, easing: ee.exit || 'ease-in' },
      { opacity: 0, transform: 'scaleY(0)' },
    ], { duration: dur });
    a.finished.then(() => { if (seq === bSeq) banner.style.display = 'none'; }, () => {});
    return env.wait(Math.min(500, dur * 2 / 3));
  }

  /* ============ 结算面板 ============ */
  const res = h(doc, 'div', 'ts-hud-result', L);
  res.setAttribute('data-ts', 'result');
  place(res, RESULT);
  const resT = h(doc, 'div', 'ts-hud-result-t', res);
  const resS = h(doc, 'div', 'ts-hud-result-s', res);
  const resBtns = h(doc, 'div', 'ts-hud-result-btns', res);
  const bAgain = mkBtn('ts-hud-result-btn', resBtns, 'again', '换种子再来');   // 同遭遇、种子 +1（与顶栏"换种子重开"同口径）
  const bNext = mkBtn('ts-hud-result-btn', resBtns, 'next', '下一场');
  bAgain.addEventListener('click', () => env.restart(false));
  bNext.addEventListener('click', () => env.restart(true));
  h(doc, 'div', 'ts-hud-result-lb', res, '切换遭遇');
  const encGrid = h(doc, 'div', 'ts-hud-enc-grid', res);
  const encBtns = [];
  for (let g = 0; g < ENC_GROUPS.length; g++) {
    const G = ENC_GROUPS[g];
    h(doc, 'span', 'ts-hud-enc-g', encGrid, G.label);
    for (let i = 0; i < 4; i++) {
      const id = G.ids[i];
      if (!id) { h(doc, 'span', 'ts-hud-enc-pad', encGrid); continue; }
      const nm = encName(ctx.data, id);
      const b = mkBtn('ts-hud-enc', encGrid, 'enc');
      b.setAttribute('data-enc', id);
      if (nm) b.title = id + ' ' + nm;
      h(doc, 'span', 'ts-hud-enc-id', b, id);
      h(doc, 'span', 'ts-hud-enc-nm', b, nm);
      b.addEventListener('click', () => env.restart(false, id));
      encBtns.push({ b, id });
    }
  }
  W.show(res, false);
  let resVisible = false, resAt = -1e9;

  /* ============ 牌堆查看（分页，不滚动）============ */
  const viewer = h(doc, 'div', 'ts-hud-viewer', L);
  viewer.setAttribute('data-ts', 'pileView');
  const vp = h(doc, 'div', 'ts-hud-vpanel', viewer);
  place(vp, HUD.pileView);
  const vhd = h(doc, 'div', 'ts-hud-vhd', vp);
  const vTitle = h(doc, 'span', 'ts-hud-vtitle', vhd);
  const vNote = h(doc, 'span', 'ts-hud-vnote', vhd);
  const vClose = mkBtn('ts-hud-vclose', vhd, 'pileClose');
  vClose.innerHTML = uiIcon('close', { size: 22 });
  vClose.setAttribute('aria-label', '关闭牌堆');
  vClose.title = '关闭（Esc）';
  const vGrid = h(doc, 'div', 'ts-hud-vgrid', vp);
  const vPg = h(doc, 'div', 'ts-hud-vpg', vp);
  const vPrev = mkBtn('ts-hud-vpg-b', vPg, 'pilePrev');
  vPrev.innerHTML = uiIcon('back', { size: 18 }) + '<span>上一页</span>';
  const vN = h(doc, 'span', 'ts-hud-vpg-n', vPg);
  const vNext = mkBtn('ts-hud-vpg-b', vPg, 'pileNext');
  vNext.innerHTML = '<span>下一页</span>' + uiIcon('forward', { size: 18 });
  viewer.style.display = 'none';
  const vw = { open: false, pid: null, which: null, page: 0, sig: null, pushed: false, ids: null };
  viewer.addEventListener('click', (e) => { if (e.target === viewer) closeViewer(false); });
  vClose.addEventListener('click', () => closeViewer(false));
  vPrev.addEventListener('click', () => turnPage(-1));
  vNext.addEventListener('click', () => turnPage(1));

  function turnPage(d) {
    if (!vw.open || !vw.ids) return;
    const info = pageInfo(vw.ids.length, PER, vw.page + d);
    if (info.page === vw.page) return;
    vw.page = info.page;
    renderViewer(vw.ids);
  }

  function pileSig(ids) {
    let s = '';
    for (let i = 0; i < ids.length; i++) {
      const x = ids[i];
      s += (i ? ',' : '') + (x && typeof x === 'object' ? x.id + (x.up ? '+' : '') + '/' + (x.uid || '') : x);
    }
    return s;
  }
  function renderViewer(ids) {
    const info = pageInfo(ids.length, PER, vw.page);
    vw.page = info.page;
    vw.ids = ids;
    vw.sig = vw.which + ':' + pileSig(ids) + ':' + info.page;
    const vm = ctx.vm();
    const P = vm && vm.state && vm.state.players ? vm.state.players[vw.pid] : null;
    vTitle.textContent = pileTitle(P && P.name, vw.which, ids.length);   // 写明是谁的牌堆（热座里两人的牌堆长得一样）
    vNote.textContent = vw.which === 'draw' ? '按名称排列，不代表抽牌顺序' : '';
    vGrid.replaceChildren();
    if (!ids.length) h(doc, 'div', 'ts-hud-vempty', vGrid, '这里还没有牌');
    for (let i = info.start; i < info.end; i++) {
      const entry = ids[i];
      const id = entry && typeof entry === 'object' ? entry.id : entry;
      const cell = h(doc, 'div', 'ts-hud-vcell', vGrid);
      cell.appendChild(env.card(id, { size: 'hand', pid: vw.pid, inst: entry && typeof entry === 'object' ? entry : null }));
    }
    vPg.style.visibility = info.pages > 1 ? '' : 'hidden';
    vN.textContent = '第 ' + (info.page + 1) + ' / ' + info.pages + ' 页';
    if (info.page > 0) vPrev.removeAttribute('data-off'); else vPrev.setAttribute('data-off', '1');
    if (info.page < info.pages - 1) vNext.removeAttribute('data-off'); else vNext.setAttribute('data-off', '1');
    env.stats.writes++;
  }

  function openViewer(which) {
    const vm = ctx.vm();
    if (!vm || !vm.state) return;
    if (vw.open) closeViewer(false);
    vw.open = true; vw.pid = vm.local; vw.which = which; vw.page = 0;
    viewer.setAttribute('data-pile', which);
    renderViewer(env.pileIds(vm.state, vw.pid, which));
    viewer.style.display = '';
    tip.hide();
    const ls = env.svc().layers;
    if (ls && typeof ls.push === 'function') { ls.push(viewer, () => closeViewer(true)); vw.pushed = true; }
  }

  /** fromStack = 弹层栈替我们关的（控制器已出栈），这时不再 pop。 */
  function closeViewer(fromStack) {
    if (!vw.open) return;
    vw.open = false;
    viewer.style.display = 'none';
    vGrid.replaceChildren();
    vw.ids = null; vw.sig = null;
    const ls = env.svc().layers;
    if (!fromStack && vw.pushed && ls && typeof ls.pop === 'function') ls.pop(viewer);
    vw.pushed = false;
    env.stats.writes++;
  }

  /* ============ 关键词浮窗（services.tip）============ */
  const tipEl = h(doc, 'div', 'ts-hud-tip', L);
  tipEl.style.maxWidth = HUD.tip.maxW + 'px';
  tipEl.style.display = 'none';
  let tipOn = false;
  function tipRow(name, text) {
    const r = h(doc, 'div', 'ts-hud-tip-row', tipEl);
    h(doc, 'span', 'ts-hud-tip-nm', r, name);
    const t = h(doc, 'span', 'ts-hud-tip-tx', r);
    t.innerHTML = text || '';   // core 生成的富文本（带 <b>），只在悬停时写一次
  }
  const tip = {
    /** @param {{x,y,w,h}} rect 设计坐标  @param {string[]} keys 关键词 id  @param {{title?: string, lines?: Array<{name, text}>}} [opts] */
    show(rect, keys, opts) {
      if (!rect) return;
      if (env.guard && env.guard.perfOn()) { tip.hide(); return; }   // 首领演出期间不弹（合体技引导 v2 · Q3）
      tipEl.replaceChildren();
      const kwf = ctx.rules && ctx.rules.keyword;
      let n = 0;
      if (opts && opts.title) h(doc, 'div', 'ts-hud-tip-title', tipEl, opts.title);
      if (keys) {
        for (let i = 0; i < keys.length; i++) {
          // 缺词时 core 返回通用词并 warn；这里再兜一层，绝不把键名给玩家（UI设计/坑.md #43）
          const kw = typeof kwf === 'function' ? kwf(keys[i]) : null;
          tipRow(kw && kw.name ? kw.name : '说明', kw && kw.text ? kw.text : '');
          n++;
        }
      }
      if (opts && opts.lines) for (let i = 0; i < opts.lines.length; i++) { tipRow(opts.lines[i].name, opts.lines[i].text); n++; }
      if (!n && !(opts && opts.title)) { tip.hide(); return; }
      tipEl.style.visibility = 'hidden';
      tipEl.style.display = '';
      // 读一次尺寸（悬停那一刻，不在 pointermove 里）；offsetWidth 是未缩放的布局尺寸 = 设计坐标
      const w = tipEl.offsetWidth || HUD.tip.maxW, hh = tipEl.offsetHeight || 64;
      const p = placeTip(rect, w, hh, HUD.tip.gap, DW, DH, undefined, env.guard ? env.guard.list() : null);   // 不进保护区（星位盘 + 首领 + 意图牌）
      tipEl.style.left = Math.round(p.x) + 'px';
      tipEl.style.top = Math.round(p.y) + 'px';
      tipEl.setAttribute('data-side', p.side);
      tipEl.style.visibility = '';
      tipOn = true;
      env.stats.writes++;
    },
    hide() {
      if (!tipOn) return;
      tipOn = false;
      tipEl.style.display = 'none';
      tipEl.replaceChildren();
      env.stats.writes++;
    },
  };

  /* ============ 拒绝原因字（贴在按钮上方）============ */
  const hintW = h(doc, 'div', 'ts-hud-hint', L);
  const hintIn = h(doc, 'div', 'ts-hud-hint-in', hintW);
  hintW.style.display = 'none';
  let hSeq = 0, hTimer = 0;
  function hint(rect, text, vm) {
    const seq = ++hSeq;
    hintIn.textContent = text;
    hintW.style.left = Math.round(clamp(rect.x + rect.w / 2, 90, DW - 90)) + 'px';
    hintW.style.top = Math.round(Math.max(30, rect.y - 6)) + 'px';
    hintW.style.display = '';
    env.stats.writes++;
    if (vm && vm.speed > 0) {
      play(hintIn, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none', offset: 0.1 },
        { opacity: 1, transform: 'none', offset: 0.75 }, { opacity: 0, transform: 'none' }], { duration: HINT_MS });
    }
    clearTimeout(hTimer);
    // 原因字要读得完：时长不随演出倍率缩放
    hTimer = setTimeout(() => { if (seq === hSeq) { hintW.style.display = 'none'; env.stats.writes++; } }, HINT_MS);
  }

  /* ============ 顶部战斗提示条（如凛封星环解封开战反噬掉血说明，非阻塞）============ */
  const noticeW = h(doc, 'div', 'ts-hud-notice', L);
  noticeW.setAttribute('data-ts', 'notice');
  const noticeIn = h(doc, 'div', 'ts-hud-notice-in', noticeW);
  noticeW.style.display = 'none';
  let nSeq = 0, nTimer = 0;
  const NOTICE_MS = 3200;
  function notice(text, kind, vm) {
    const seq = ++nSeq;
    noticeIn.textContent = text;
    noticeW.setAttribute('data-kind', kind || 'info');
    noticeW.style.display = '';
    env.stats.writes++;
    if (vm && vm.speed > 0 && typeof noticeIn.animate === 'function') {
      play(noticeIn, [
        { opacity: 0, transform: 'translateY(-6px)' },
        { opacity: 1, transform: 'none', offset: 0.1 },
        { opacity: 1, transform: 'none', offset: 0.82 },
        { opacity: 0, transform: 'translateY(-4px)' },
      ], { duration: NOTICE_MS });
    }
    clearTimeout(nTimer);
    nTimer = setTimeout(() => { if (seq === nSeq) { noticeW.style.display = 'none'; env.stats.writes++; } }, NOTICE_MS);
  }
  function hideNotice() {
    clearTimeout(nTimer); nTimer = 0; nSeq++;
    if (noticeW.style.display !== 'none') { noticeW.style.display = 'none'; env.stats.writes++; }
  }

  /* ============ 亮牌条悬停放大 ============ */
  const pv = h(doc, 'div', 'ts-hud-rvpv', L);
  pv.style.width = HUD.card.w + 'px';
  pv.style.height = HUD.card.h + 'px';
  pv.style.display = 'none';
  let pvOn = false;
  function preview(id, opts, r) {
    pv.replaceChildren(env.card(id, opts));
    const CW = HUD.card.w, CH = HUD.card.h;
    const x = clamp(r.x + r.w / 2 - CW / 2, 6, DW - CW - 6);
    let y = r.y + r.h + 8;
    if (y + CH > DH - 6) y = Math.max(6, r.y - 8 - CH);
    pv.style.left = Math.round(x) + 'px';
    pv.style.top = Math.round(y) + 'px';
    pv.style.display = '';
    pvOn = true;
    env.stats.writes++;
  }
  function hidePreview() {
    if (!pvOn) return;
    pvOn = false;
    pv.style.display = 'none';
    pv.replaceChildren();
    env.stats.writes++;
  }

  /* ============ update ============ */
  function update(vm) {
    const s = vm.state;
    // 结算面板
    const rv = resultView(s);
    const vis = !!rv;
    if (vis !== resVisible) { resVisible = vis; if (vis) resAt = now(); }
    W.show(res, vis);
    if (rv) {
      W.attr(res, 'data-outcome', rv.outcome);
      W.text(resT, rv.title);
      const nm = encName(ctx.data, s.enc);
      W.text(resS, rv.sub + (nm ? ' · ' + nm : ''));
      for (let i = 0; i < encBtns.length; i++) W.cls(encBtns[i].b, 'is-cur', encBtns[i].id === s.enc);
    }
    // 牌堆查看：切走角色就关；牌堆内容变了就重画当前页
    if (vw.open) {
      if (vm.local !== vw.pid) closeViewer(false);
      else {
        const ids = env.pileIds(s, vw.pid, vw.which);
        const sig = vw.which + ':' + pileSig(ids) + ':' + vw.page;
        if (sig !== vw.sig) renderViewer(ids);
      }
    }
  }

  return {
    tip,
    update,
    playBanner,
    /** victory / defeat：结算面板入场（面板本身由紧随其后的 update 显示）。 */
    resultIn(vm) {
      // 展开（UI 动效统一 §7）：瓷面板沿中线上下展开 t4 · enter，标题在展开过半时盖印（t2 · impact）
      const dur = env.dur.l / vm.speed, ee = env.ease || {}, st = env.dur.s / vm.speed, p = 0.45;
      play(res, [{ opacity: 0.3, transform: 'scaleY(0.02)' }, { opacity: 1, transform: 'none' }], { duration: dur, easing: ee.enter || env.ease.out });
      play(resT, [{ opacity: 0, transform: 'scale(1.3)' }, { opacity: 0, transform: 'scale(1.3)', offset: (dur * p) / (dur * p + st), easing: ee.impact || 'ease-out' },
        { opacity: 1, transform: 'none' }], { duration: dur * p + st });
      return env.wait(Math.min(400, dur));
    },
    /** 结算面板出现后 600ms 内锁住重开类按钮。 */
    resultLocked() { return resVisible && now() - resAt < RESULT_LOCK_MS; },
    openViewer,
    closeViewer,
    isViewerOpen() { return vw.open; },
    hint,
    notice,
    preview,
    hidePreview,
    /** 新的一场（battleStart）：收起所有临时界面。 */
    reset() { closeViewer(false); tip.hide(); hidePreview(); hideNotice(); },
    destroy() {
      closeViewer(false);
      clearTimeout(hTimer);
      clearTimeout(nTimer);
      for (const a of anims) a.cancel();
      anims.clear();
    },
  };
}
