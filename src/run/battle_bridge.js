/* 局内 ↔ 战斗的桥（主流程 · 第一幕闭环）。
 * 进战斗：亮出战斗舞台 #ts-stage（挂 .ts-runmode）、controller.setActive(true)、controller.start(局内配置)。
 * 出战斗：controller.onIdle 里看到 phase = won / lost（演出播完）→ 约 0.7 秒后在战斗界面层弹"胜利 · 继续 / 结算"小面板 → 点了回调局内。
 * 局内模式下藏起 hud 自带的结算面板与"重开 / 下一场"（只用本模块的 CSS，不改 hud）。
 * 不读规则内部数据：只读呈现状态的 phase / players[pid].hp / down（契约显示字段）。
 * 跃迁转场（统一渲染 v1）：从地图进战斗时，地图交给全局舞台的画布——同一张地图绕被点的节点旋入虫洞、中心移到隙口、展开成战斗的折隙；
 *   战斗的 DOM（HUD、意图牌、血条）在后段淡入（一次性 opacity）。没有全局舞台（?render=legacy / 没有 WebGL2）就直接切。
 *   起始画面一律是全局舞台的当前画面快照（地图 A 的程序星球地表）；不再用 assets/maps/act1.webp 生图地表兜底（制作人 2026-11-21"入场背景像 AI 图"，战斗视觉岗）。 */
import { encName } from './core_adapter.js';
import { actOf } from './acts.js';
import { ECON } from './data/run_data.js';
const REVIVE_PCT = ECON.reviveHpPct;   // 没给局内复活比例时（调试直进战斗）按基础口径
const ACT_LABEL = ['第一幕', '第二幕', '第三幕', '终幕'];
import { esc } from './ui/widgets.js';
import { PORTRAIT } from './ui/portraits.js';
import { svg as isvg } from '../ui/icons.js';
import { getGlobalStage } from '../render/stage.js';
import { MO } from '../battle/shared.js';

const WARP_S = 1.8;

export function createBattleBridge(ctrl) {
  const dom = ctrl.ctx.dom;
  const doc = dom.stage.ownerDocument;
  let cur = null;                 // {cfg, step, onEnd, shown}
  let panelT = 0;

  const panel = doc.createElement('div');
  panel.className = 'rn-bend';
  panel.setAttribute('data-ts', 'runBattleEnd');
  panel.hidden = true;
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="bendGo"]');
    if (!b || !cur || !cur.result) return;
    const fn = cur.onEnd, res = cur.result;
    cur = null;
    panel.hidden = true;
    fn(res);
  });
  panel.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

  /* 局内信息条（顶栏空位 HUD.relics 处）：第几层 · 什么战斗 */
  const info = doc.createElement('div');
  info.className = 'rn-binfo';
  info.hidden = true;

  /* 战斗里的"设置"（右上角 HUD.sysbtn 处，原型的重开 / 下一场在局内模式本来就藏起；星位盘 / 搭档面板从 y 58 起，不重叠）：
   * 点了交给局内外壳打开设置浮层（本局 → 回到主页 等；防 SL v1 · 回到主页 2026-11-21） */
  const menu = doc.createElement('button');
  menu.type = 'button';
  menu.className = 'ui-b2 ui-on-dark rn-bmenu';
  menu.setAttribute('data-ts', 'runBattleMenu');
  menu.title = '设置（本局：回到主页 / 重打本局 …）';
  menu.innerHTML = '<span>设置</span>';
  menu.hidden = true;
  let onMenu = null;
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('click', (e) => { e.stopPropagation(); if (cur && onMenu) onMenu(); });

  /* 战斗里的"行囊"（局内查看岗 2026-11-21，制作人 #3"战斗里也要能看自己的牌组 / 遗物 / 物资"）：设置左边，同一套 B2；
   * 点了交给局内外壳打开行囊浮层（先看当前操作的角色，热座 = 前排那位、局域网 = 本机） */
  const bag = doc.createElement('button');
  bag.type = 'button';
  bag.className = 'ui-b2 ui-on-dark rn-bbag';
  bag.setAttribute('data-ts', 'runBattleBag');
  bag.title = '行囊：两人的牌组、遗物、物资（这一场的抽牌堆 / 弃牌堆 / 消耗堆在右下和左下）';
  bag.innerHTML = `${isvg('deck', { size: 22 })}<span>行囊</span>`;
  bag.hidden = true;
  let onBag = null;
  bag.addEventListener('mousedown', (e) => e.preventDefault());
  bag.addEventListener('click', (e) => { e.stopPropagation(); if (!cur || !onBag) return; let pid = 'p1'; try { const vm = ctrl.vm(); pid = (vm && vm.local) || 'p1'; } catch (er) { pid = 'p1'; } onBag(pid); });

  /* 顶栏遗物排（局内 UI 岗 2026-11-21）：左上 = 幕 · 层小签 + 两人的遗物章（原来这里是"第一幕 · 遭遇名"标签和"普通战"签，制作人：不需要、还压搭档面板）。
   * 内容由局内外壳给（setBar({html(state), tip(pid, key, state)})）：进战斗写一次，之后每次空闲（onIdle）按呈现状态重算、字符串没变不写；
   * 悬停章 = hud 的关键词浮签（名字 · 品级 · 效果全文 · 本场计数）；点章 / "+N" = 打开行囊对应页。没有常驻动画。 */
  const bar = doc.createElement('div');
  bar.className = 'rn-bbar';
  bar.setAttribute('data-ts', 'runBattleBar');
  bar.hidden = true;
  let barFn = null, barHTML = '', barTipOn = false;
  function renderBar() {
    if (!cur || !barFn || !barFn.html) return;
    let h = '';
    try { h = barFn.html(ctrl.vm().state); } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[bridge] bar: ' + ((e && e.message) || e)); }
    if (h !== barHTML) { barHTML = h; bar.innerHTML = h; }
  }
  const tipSvc = () => (ctrl.ctx && ctrl.ctx.services && ctrl.ctx.services.tip) || null;
  bar.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-tipr],[data-tipi]'), t = tipSvc();
    if (!el || !t || !barFn || !barFn.tip || el.contains(e.relatedTarget)) return;
    const info = el.dataset.tipi ? barFn.tip(el.dataset.for, el.dataset.tipi, ctrl.vm().state, '', 'item') : barFn.tip(el.dataset.for, el.dataset.tipr, ctrl.vm().state, el.dataset.tipn || '');
    if (!info) return;
    const r = el.getBoundingClientRect(), a = ctrl.ctx.services.toDesign(r.left, r.top), z = ctrl.ctx.services.toDesign(r.right, r.bottom);
    t.show({ x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y }, null, info);
    barTipOn = true;
  });
  bar.addEventListener('pointerout', (e) => { const el = e.target.closest('[data-tipr],[data-tipi]'); if (!el || el.contains(e.relatedTarget) || !barTipOn) return; barTipOn = false; const t = tipSvc(); if (t) t.hide(); });
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  bar.addEventListener('click', (e) => {
    // 星露瓶位（v1.8）：点一瓶 = 交给战斗里的星露视图选目标（src/battle/items；UI 消息 itemPick）；空瓶位 / 搭档的瓶（局域网）由视图说原因
    const it = e.target.closest('[data-act="itemSlot"]');
    if (it) {
      e.stopPropagation();
      if (barTipOn) { barTipOn = false; const t = tipSvc(); if (t) t.hide(); }
      if (cur) ctrl.emit('itemPick', { pid: it.dataset.pid, slot: +it.dataset.slot, id: it.dataset.id || null, rect: (() => { const r = it.getBoundingClientRect(), a = ctrl.ctx.services.toDesign(r.left, r.top), z = ctrl.ctx.services.toDesign(r.right, r.bottom); return { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y }; })() });
      return;
    }
    const el = e.target.closest('[data-act="deck"]');
    e.stopPropagation();
    if (!el || !cur || !onBag) return;
    if (barTipOn) { barTipOn = false; const t = tipSvc(); if (t) t.hide(); }
    const [pid, tab] = String(el.dataset.arg || 'p1').split(':');
    onBag(pid, tab);
  });

  // 每接受一条战斗指令：交给局内（单人存档 / 局域网主机存档追加指令日志，防 SL v1）
  if (ctrl.onCommand) ctrl.onCommand((cmd) => { if (cur && cur.onCmd) { try { cur.onCmd(cmd); } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[bridge] onCmd: ' + ((e && e.message) || e)); } } });

  ctrl.onIdle(() => {
    renderBar();
    if (!cur || cur.result) return;
    const s = ctrl.vm().state;
    if (!s || (s.phase !== 'won' && s.phase !== 'lost')) return;
    const won = s.phase === 'won';
    const hp = {}, maxHp = {}, down = {};
    for (const pid of ['p1', 'p2']) {
      const p = s.players[pid];
      hp[pid] = p ? Math.max(0, p.hp) : 0;
      maxHp[pid] = (p && p.maxHp > 0) ? p.maxHp : ((cur.cfg.maxHp && cur.cfg.maxHp[pid]) || 75);
      down[pid] = !!(p && (p.down || p.hp <= 0));
    }
    cur.result = { won, hp, maxHp, down, passed: Object.assign({}, cur.cfg.hp || {}), turns: s.turn };
    if (s.players.p1 && Array.isArray(s.players.p1.items)) cur.result.items = { p1: s.players.p1.items.slice(), p2: (s.players.p2.items || []).slice() };   // v1.8 星露：战斗里用掉的随战果写回 run
    // 防 SL v1：胜负一出来就交给局内结算并存档（面板还没点也算数；刷新不能重打已经分出胜负的一场）
    if (cur.onResult) { try { cur.onResult(cur.result); } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[bridge] onResult: ' + ((e && e.message) || e)); } }
    clearTimeout(panelT);
    panelT = setTimeout(() => showPanel(), MO.t5);   // 等战斗的胜负演出（消散 t5）播完再展开（UI 动效统一 §6.2 ③）
  });

  function showPanel() {
    if (!cur || !cur.result) return;
    const r = cur.result, names = cur.cfg.names || {}, chars = cur.cfg.chars || {};
    const act = actOf(cur.cfg.act || 1);
    const actTag = ACT_LABEL[(act.n || 1) - 1] || act.roman;
    const revPct = Math.round((cur.revivePct == null ? REVIVE_PCT : cur.revivePct) * 100);
    const card = (pid) => {
      const name = names[pid] || pid, seat = pid === 'p1' ? '1P' : '2P';
      const ch = chars[pid] || (pid === 'p1' ? 'lutia' : 'gunner');
      const P = PORTRAIT[ch], img = P && (P.card || P.bust);
      const hp = r.hp[pid] | 0, max = (r.maxHp && r.maxHp[pid]) || 75, isDown = !!r.down[pid];
      const pct = Math.max(0, Math.min(100, Math.round((hp / Math.max(1, max)) * 100)));
      const note = isDown
        ? (r.won ? `倒下过 → 战后以 ${revPct}% 生命复活` : '化作了星魂')
        : (hp >= max ? `生命 ${hp} · 满血` : `生命 ${hp} · 剩余 ${pct}%`);
      const artInner = img
        ? `<img src="${esc(img)}" alt="${esc(name)}" draggable="false">`
        : `<span class="rn-bend-init">${esc(name.slice(0, 1))}</span>`;
      return `<div class="rn-bend-p ts-${pid}${isDown ? ' is-down' : ''}">`
        + `<div class="rn-bend-art${isDown ? ' is-soul' : ''}">${artInner}<div class="rn-bend-art-edge"></div>`
        + `<span class="rn-bend-tag"><i class="rn-dot"></i>${seat} · ${esc(name)}</span></div>`
        + `<div class="rn-bend-foot">`
        + `<div class="rn-bend-frow"><span class="rn-bend-name">${esc(name)}</span><span class="rn-bend-hp">${hp} <small>/ ${max}</small></span></div>`
        + `<div class="rn-bend-bar${isDown ? ' is-soul' : ''}"><i style="width:${pct}%"></i></div>`
        + `<div class="rn-bend-note${isDown ? ' is-warn' : ''}">${note}</div>`
        + `</div></div>`;
    };
    const pill = r.won
      ? `<span>${esc(actTag)} · <b>${esc(act.name)}</b></span><span class="rn-bend-sep">·</span><span>第 ${r.turns} 回合</span><span class="rn-bend-sep">·</span><span>${esc(encName(cur.cfg.enc))}</span>`
      : `<span>${esc(actTag)} · <b>${esc(act.name)}</b></span><span class="rn-bend-sep">·</span><span>旅程在这里中断</span>`;
    panel.classList.toggle('is-lost', !r.won);
    panel.innerHTML = `<div class="rn-bend-veil" aria-hidden="true"></div>`
      + `<svg class="rn-bend-orbit" viewBox="0 0 1080 740" aria-hidden="true">`
      + `<ellipse class="rn-bend-orbit-a" cx="540" cy="365" rx="500" ry="265"/>`
      + `<ellipse class="rn-bend-orbit-b" cx="540" cy="365" rx="462" ry="236"/>`
      + `</svg>`
      + `<div class="rn-bend-wrap">`
      + `<div class="rn-bend-head"><b class="rn-bend-t${r.won ? '' : ' is-lost'}">${r.won ? '胜利' : '两人都化作了星魂'}</b>`
      + `<p class="rn-bend-pill">${pill}</p></div>`
      + `<div class="rn-bend-ps">${card('p1')}`
      + `<svg class="rn-bend-link" viewBox="0 0 66 66" aria-hidden="true">`
      + `<line class="rn-bend-link-line" x1="0" y1="33" x2="66" y2="33"/>`
      + `<circle class="rn-bend-link-ring" cx="33" cy="33" r="18"/>`
      + `<polygon class="rn-bend-link-v" points="33,21 38,33 33,45 28,33"/>`
      + `<polygon class="rn-bend-link-h" points="21,33 33,28 45,33 33,38"/>`
      + `</svg>${card('p2')}</div>`
      + `<button type="button" class="rn-btn is-pri rn-bend-cta" data-act="bendGo"><span>${r.won ? '领取奖励 →' : '查看结算 →'}</span></button>`
      + `</div>`;
    panel.hidden = false;
  }

  function warpIn(cfg, from) {
    const gs = getGlobalStage();
    if (!gs || !gs.ok || !from || !Number.isFinite(from.mapX) || !from.node) return;
    try {
      // 页面落地 v1：地图 A 的背景本身就在全局舞台上 → 用当前画面快照起跃迁，从被点的节点处撕开虫洞口（没有节点坐标就从隙口撕开，比如局域网客户端没点过节点）
      const gate = from.gate && Number.isFinite(from.gate.x) ? from.gate : null;
      gs.setScene('battle', { act: cfg.act || 1 }, { transition: 'warp', dur: WARP_S, from: { snapshot: true, gate } });
      if (dom.stage.animate) dom.stage.animate([{ opacity: 0 }, { opacity: 0, offset: 0.72 }, { opacity: 1 }], { duration: WARP_S * 1000 });
    } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[warp] ' + ((e && e.message) || e)); }
  }

  return {
    /** 开一场局内战斗。cfg = core_adapter.battleConfig；step = 局内战斗步骤（kind / enc / tag）；onEnd(result)。
     *  from = { mapX（地图卷动量，显示 px）, node（被点的节点键）}：从地图进来时给，放跃迁转场。
     *  o（防 SL v1）：log = 存档里这一场已接受的指令（有就读档接着打：controller.resume 重放到刷新前那一刻）；
     *  onResult(result) = 分出胜负那一刻（面板弹出之前）；onCmd(cmd) = 每接受一条指令。 */
    enter(cfg, step, onEnd, from, o) {
      o = o || {};
      if (!panel.parentNode) dom.ui.appendChild(panel);
      if (!info.parentNode) dom.ui.appendChild(info);
      if (!menu.parentNode) dom.ui.appendChild(menu);
      if (!bag.parentNode) dom.ui.appendChild(bag);
      if (!bar.parentNode) dom.ui.appendChild(bar);
      cur = { cfg, step, onEnd, result: null, onResult: o.onResult || null, onCmd: o.onCmd || null, revivePct: typeof o.revivePct === 'number' ? o.revivePct : null };
      panel.hidden = true;
      const kind = { fight: '普通战', elite: '精英', boss: '首领', anomaly: '异变战', guard: '守关首领' }[step.kind] || '战斗';   // anomaly：星蚀之夜 / 蚀光裂隙（亚种分布岗 2026-11-21）
      info.textContent = kind + (step.tag ? ' · ' + step.tag : '');
      info.hidden = true;   // 遭遇 / 战斗类型标签去掉（制作人 2026-11-21：不需要看、压搭档面板）；幕 · 层并进左上遗物排的小签
      menu.hidden = false;
      bag.hidden = false;
      bar.hidden = false;
      barHTML = '';
      dom.stage.classList.add('ts-runmode');
      { const gs = getGlobalStage(); if (gs && gs.setStageTag) gs.setStageTag({ boss: step.kind === 'boss' || step.kind === 'guard' }); }   // 战场精修 v2：首领战画虫洞门（缺省 v1 不读）
      warpIn(cfg, from);
      dom.stage.style.visibility = '';
      ctrl.setActive(true);
      if (o.log && o.log.length && ctrl.resume) ctrl.resume(cfg, o.log);
      else ctrl.start(cfg);
      renderBar();
    },
    hide() {
      clearTimeout(panelT);
      panel.hidden = true;
      info.hidden = true;
      menu.hidden = true;
      bag.hidden = true;
      bar.hidden = true;
      if (barTipOn) { barTipOn = false; const t = tipSvc(); if (t) t.hide(); }
      ctrl.setActive(false);
      dom.stage.style.visibility = 'hidden';
    },
    /** 中途离开这一场（回到主页）：收起画面并丢掉回调（结束面板 / 结算 / 指令日志都不再回调；读档时按指令日志重放回来）。 */
    abort() {
      cur = null;
      this.hide();
    },
    /** 战斗里点"设置"时回调 fn()。 */
    onMenu(fn) { onMenu = fn; },
    /** 战斗里点"行囊"时回调 fn(当前操作的角色 pid)。 */
    onBag(fn) { onBag = fn; },
    /** 顶栏遗物排的内容：{html(state) → HTML 串, tip(pid, 遗物键, state, 计数小字) → {title, lines}}（局内外壳给，app.js）。 */
    setBar(fn) { barFn = fn; renderBar(); },
    /** 局内数据在战斗外改了（读档 / 测试塞星露）：按当前呈现状态重画一次遗物排（串没变不写）。 */
    refreshBar() { renderBar(); },
    /** 局内浮层盖在战斗上时：false = 战斗不收键盘 / 右键（Esc 交给浮层）。 */
    setInput(on) { if (cur) ctrl.setActive(!!on); },
    /** 启动时：战斗舞台先藏起来（局内从主菜单开始）。 */
    park() {
      dom.stage.classList.add('ts-runmode');
      ctrl.setActive(false);
      dom.stage.style.visibility = 'hidden';
    },
    active: () => !!cur,
  };
}
