/* 星球地图 = 地图 A 星盘投影星图（页面落地 v1，美术策划 2026-11-21；草图 doc/twin-spire/ui/页面重设计_v2「地图 A · 路线规划」，制作人选 A）。
 * 两种视图，一套节点（位置插值）：
 *   推进视图（plan = 0）：当前位置往前 2–3 层清晰明亮，更远的层是无图标的淡星，首领是远处的虫洞门；拖动 / 滚轮 / ← → 卷动。
 *   星图总览（plan = 1）：整幕摊开成等距的全幕路线图（每层一列、每道一行），全部节点显示图标；推荐芯片 + 计划面板只在这里。
 *   开局（坠落点，还没走过）自动进总览；之后 M 键 / 右上"星图总览" / 点远层淡星都能进；"开始推进"回到推进视图。转场 t5 · enter，按列错开 40ms。
 * 路线规划：推荐 = src/run/plan.js 的 DP（六类，平局按两人当前血量模拟挑）；手动计划两人各一条（1P 青 / 2P 琥珀），存进 run.plans（随存档），共有的段双色交织。
 *   推进视图里计划星丝贯穿各层，下一步要走的节点挂识别色环；走偏了自动改道接回（接不回就清空并提示）。
 * 功能对齐旧地图（不能丢）：两枚投票针（单人双控一起插、0.45 秒后出发；局域网由脚本扮演搭档，优先投她计划的下一步）、悬停 / 点选（鼠标：悬停看浮签、点了就投 / 钉；触屏：点一下钉住浮签，再点 = 投票 / 钉进计划）、
 *   卷动、分头行动（节点类型 D，图标 n-split）、存档（计划随 run 存）、牌组 / 遗物查看（头像徽章展开的小卡里）、设置（右上）。
 * 当前位置（地图位置 v1，UI 2026-11-21，方案 A「双人立牌 + 足迹星丝」）：两人的胸像立牌直接站在当前节点上（1P 青环 / 2P 琥珀环，局域网本机在上层），
 *   分头行动之后各站一边、各挂商店 / 营地小章（run.splitBy 记谁逛店）；走过的路 = 两色交织的实线星丝（和两人共有计划段同一语言），走过的节点盖瓷白印。
 *   都是静态图形，没有环、没有循环动画（制作人：不要一圈一圈的涟漪感）；到站时立牌落下一次（t3 · impact）。
 * 线的层级（地图上唯一的线 = 路线；背景里不画任何线，制作人 2026-11-21）：两人计划（实线 + 光晕）＞ 推荐（瓷白虚线 = 未定）＞ 悬停 / 下一步（点线）＞ 将来可走（.30）＞ 走不到（.10）。
 * 背景：全局舞台 astro 场景（按幕的程序星球地表；静帧，只在参数变了 / 补间时画）；进战斗走跃迁（当前画面快照绕被点的节点旋入虫洞）。没有全局舞台时 CSS 兜底深靛渐变。
 * 性能：只在事件与补间里写 DOM（值没变不写）；补间期间才有 rAF，播完即停；待机零 rAF、零计时器。只动 transform / opacity（SVG 节点用 transform 属性）。 */
import { NODE_INFO } from '../../data/run_data.js';
import { colOf, laneOf, darkView } from '../../map.js';
import * as PL from '../../plan.js';
import * as flow from '../../flow.js';
import { guardName, guardHint } from '../../finale.js';
import { actInfo, actOf as actRow } from '../../acts.js';
import { esc, charName, mixOf, KINDS, teamCstRow, bagBtn, relicBarHTML } from '../widgets.js';
import { bustHTML, PORTRAIT } from '../portraits.js';
import { svg as isvg, inner as iinner } from '../../../ui/icons.js';
import { getGlobalStage } from '../../../render/stage.js';
import { MO, EASE4 } from '../../../battle/shared.js';

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const easeEnter = (t) => 1 - Math.pow(1 - t, 3);
const ICON = { S0: 'n-start', F: 'n-fight', Q: 'n-unknown', E: 'n-elite', S: 'n-shop', C: 'n-camp', T: 'n-chest', D: 'n-split', B: 'n-boss', V: 'n-eclipse', G: 'n-boss', X: null };   // G = 终幕守关首领（src/run/finale.js）   // V = 异变节点「星蚀之夜」（src/run/anomaly.js）   // X = 暗域里看不清的节点（第三幕，map.darkView）：只画灰点
// 已落地的幕从 src/run/acts.js 取（幕名、分区、首领名的唯一来源）；第三幕 / 终幕先留地图预览（?act=3 / 4）用的占位分区，落地时同样改读 acts.js
const ACT_INFO = {
  1: actInfo(1),
  2: actInfo(2),
  3: actInfo(3),
  4: actInfo(4),   // 终幕已落地（终幕关卡岗 2026-11-21）
};
/** 幕：run.act（以后多幕）→ 调试 ?act= → 第一幕。 */
function actOf(run) {
  if (run && run.act >= 1 && run.act <= 4) return run.act | 0;
  try { const m = /(?:^|[?&])act=([1-4])(?:&|$)/.exec(String(globalThis.location && globalThis.location.search).slice(1)); if (m) return +m[1]; } catch (e) { /* */ }
  return 1;
}
const isLan = (A) => A.run.mode === 'lan' || /(?:^|[?&])lansim=1(?:&|$)/.test(String(globalThis.location && globalThis.location.search).slice(1));
const team = (run) => ({ p1: run.P.p1, p2: run.P.p2 });
/** 真局域网（src/net，run.mode = 'net'）：投票 / 计划都发指令给主机（A.cmd），结果回来后整屏重绘；本机只能规划自己的路线。 */
const netOn = (A) => !!(A.net && A.net.active() && A.run && A.run.mode === 'net');

/* ---------- 投影：推进视图（星盘投影的远近分级）与星图总览（等距摊开），按 v.plan 插值 ---------- */
const XF = 640;
function xOf(d) {
  if (d >= -1.6 && d <= 1.6) return 235 * d;
  if (d > 1.6) return 376 + 430 * (1 - Math.exp(-(d - 1.6) / 3.0));
  return -376 - 260 * (1 - Math.exp((d + 1.6) / 1.4));
}
function posAdv(m, k, v) {
  const c = colOf(m, k), d = c - v.f, l = laneOf(k);
  const x = XF + xOf(d), ly = l < 0 ? 450 : 205 + 98 * l;
  const sc = d > 1.6 ? 1 - 0.3 * (1 - Math.exp(-(d - 1.6) / 2.5)) : d < -1.6 ? 0.85 : 1;
  let y = 450 + (ly - 450) * sc, s = d > 1.6 ? Math.max(0.5, 1 - 0.17 * (d - 1.6)) : d < -1.6 ? 0.78 : 1;
  let far = d > 2.75, a = d < -1.25 ? 0.42 : far ? 0.62 : 1;
  if (k === 'B') { s = 1.25; far = false; a = 1; y = 450; }
  return { x, y, s, a, far };
}
function posOv(m, k) {
  const c = colOf(m, k), l = laneOf(k), step = 1340 / (m.cols + 1);
  return { x: 130 + c * step, y: l < 0 ? 434 : 214 + 88 * l, s: k === 'B' ? 1.0 : 0.84, a: 1, far: false };
}
function project(m, k, v) {
  const A = posAdv(m, k, v), e = v.plan;
  if (e <= 0.0001) return { x: A.x, y: A.y, s: A.s, a: A.a, ico: A.far ? 0 : 1, vis: A.x > -80 && A.x < 1680 };
  const O = posOv(m, k), cc = colOf(m, k) / (m.cols + 1);
  let ek = clamp(e * 1.35 - 0.35 * cc, 0, 1); ek = ek * ek * (3 - 2 * ek);
  const x = lerp(A.x, O.x, ek), y = lerp(A.y, O.y, ek);
  return { x, y, s: lerp(A.s, O.s, ek), a: lerp(A.a, O.a, ek), ico: A.far ? clamp((ek - 0.3) / 0.5, 0, 1) : 1, vis: x > -80 && x < 1680 };
}
function spark(r) {   // 四角星芒（凹边，长臂 : 腰 ≈ 1 : 0.28，与图标母题一致）
  const w = r * 0.28;
  return `M0,${-r}Q${r1(w * 0.35)},${r1(-w * 0.35)} ${r},0Q${r1(w * 0.35)},${r1(w * 0.35)} 0,${r}Q${r1(-w * 0.35)},${r1(w * 0.35)} ${-r},0Q${r1(-w * 0.35)},${r1(-w * 0.35)} 0,${-r}Z`;
}
/** 一段路线：直线；两人共有的段 = 两股相位相反的正弦星丝（±3.2px × 缩放，每 90px 一绞）。 */
function segD(pa, pb, phase) {
  if (phase == null) return `M${r1(pa.x)},${r1(pa.y)}L${r1(pb.x)},${r1(pb.y)}`;
  const dx = pb.x - pa.x, dy = pb.y - pa.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, tw = Math.max(1, Math.round(L / 90)), A = 3.2 * (pa.s + pb.s) / 2;
  let d = '';
  for (let i = 0; i <= 16; i++) { const t = i / 16, o = A * Math.sin(t * Math.PI * 2 * tw + phase) * Math.sin(t * Math.PI); d += (i ? 'L' : 'M') + r1(pa.x + dx * t + nx * o) + ',' + r1(pa.y + dy * t + ny * o); }
  return d;
}

/* ---------- 界面状态（跨重绘保留在 A.mapUi；计划在 run.plans）---------- */
function ui(A) {
  const run = A.run, key = run.seed + ':' + (run.battleSeq || 0) + ':' + run.path.length;
  if (!A.mapUi || A.mapUi.seed !== run.seed) {
    A.mapUi = { seed: run.seed, planMode: run.pos === 'S' && run.path.length <= 1, f: colOf(run.map, run.pos) + 1.3, chip: null, active: netOn(A) ? A.net.pid : 'p1', sel: null, open: null, key: '' };
  }
  const U = A.mapUi;
  if (!run.plans) run.plans = { p1: [], p2: [] };
  // 回到地图时位置变了：两人的计划跟着走（走过的去掉、走偏的改道接回 / 清空）
  if (run.plansAt !== run.pos) {
    U.moved = [];
    for (const p of ['p1', 'p2']) {
      const r = PL.afterMove(run.map, run.pos, run.plans[p] || []);
      run.plans[p] = r.plan;
      if (r.how === 'lost') U.moved.push(flow.nameOf(run, p) + '的计划走不通了，已清空');
      if (r.how === 'rejoin') U.moved.push(flow.nameOf(run, p) + '的计划改道接回');
    }
    run.plansAt = run.pos;
  }
  if (U.key !== key) { U.key = key; U.sel = null; U.chip = U.planMode ? U.chip : null; }
  return U;
}

export const mapScreen = {
  stage: true,
  render(A) {
    const run = A.run, U = ui(A), act = actOf(run), I = ACT_INFO[act];
    const dk = actRow(run.act || 1).dark;   // 暗域（第三幕）：顶栏写明规则
    const top = `<div class="sm-top ui-p2" data-lit="b"><span class="act ui-p3">${I.r}</span><span class="nm">${esc(I.n)}</span><span class="fl">第 <b>${run.floor}</b> / ${run.map.cols + 1} 层${run.asc ? ` · 进阶 ${run.asc}` : ''}</span>${dk ? `<span class="dk" title="更远的节点只看得见位置；宝箱、营地、首领始终可见">暗域 · 只看得见前方 ${dk} 层</span>` : ''}</div>`;
    return `<div class="sm-map${U.planMode ? ' is-plan' : ''}" data-ts="runMap">
<svg class="sm-svg" viewBox="0 0 1600 900" aria-label="星图">${DEFS}<g class="sm-cols"></g><g class="sm-edges"></g><g class="sm-rec"></g><g class="sm-plans"></g><g class="sm-hov"><path class="sr case"/><path class="sr hov"/></g><g class="sm-nodes" id="rn-nodes"></g><g class="sm-here" data-ts="mapHere"></g><g class="sm-pins"></g></svg>
<div class="sm-topl pg-top-l">${top}${relicBarHTML(run)}</div><button type="button" class="ui-b2 ui-on-dark sm-ovbtn" data-act="mapOv">${isvg('overview', { size: 24 })}<span>星图总览</span><kbd>M</kbd></button>${bagBtn('me', 'sm-bag')}
<button type="button" class="ui-b4 ui-on-dark sm-set" data-act="settings" title="设置（Esc 关闭）">${isvg('settings', { size: 24 })}</button>
<div class="sm-chips" role="toolbar" aria-label="路线推荐"></div><div class="sm-panel ui-p1"></div>
<div class="sm-tip" id="sm-tip"></div><div class="sm-badges"></div></div>`;
  },
  after(A, el) {
    const root = el.querySelector('.sm-map'); if (!root) return;
    A.mapX = 0;   // 旧地图的卷动量：app.js 用"有限数"判断是不是从地图进战斗
    const C = new MapCtl(A, root);
    A.mapCtl = C;
    C.mount();
  },
  act: {
    mapOv(A) { if (A.mapCtl) A.mapCtl.openPlan(!A.mapUi.planMode); },
    mapChip(A, k) { if (A.mapCtl) A.mapCtl.setChip(k); },
    mapAdopt(A) { if (A.mapCtl) A.mapCtl.adopt(); },
    mapClear(A) { if (A.mapCtl) A.mapCtl.clearPlan(A.mapUi.active); },
    mapGo(A) { if (A.mapCtl) A.mapCtl.openPlan(false); },
    mapWho(A, p) { if (A.mapCtl) A.mapCtl.setActive(p); },
    mapPin(A, k) { if (A.mapCtl) A.mapCtl.pin(k); },
    mapVote(A, k) { if (A.mapCtl) A.mapCtl.vote(k); },
    mapTeam(A, p) { if (A.mapCtl) A.mapCtl.toggleTeam(p); },
  },
  key(A, e) {
    const C = A.mapCtl; if (!C) return;
    if (e.key === 'm' || e.key === 'M') { e.preventDefault(); C.openPlan(!A.mapUi.planMode); }
    else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); C.scrollBy(-0.5); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); C.scrollBy(0.5); }
    else if (e.key === 'Tab') e.preventDefault();
  },
};

/* ---------- 控制器（每次重绘新建；状态在 A.mapUi / run.plans）---------- */
class MapCtl {
  constructor(A, root) {
    const ar = actRow(A.run.act || 1);
    this.A = A; this.run = A.run; this.m = darkView(A.run.map, A.run.pos, ar.dark, ar.fixed); this.root = root; this.U = A.mapUi;   // 暗域（第三幕）：界面和推荐只看得见亮区
    this.v = { f: this.U.f, plan: this.U.planMode ? 1 : 0 };
    this.sweep = { r: 0, k: 0 };
    this.gen = A.gen;
    const q = (s) => root.querySelector(s);
    this.svg = q('.sm-svg'); this.gCols = q('.sm-cols'); this.gEdges = q('.sm-edges'); this.gRec = q('.sm-rec'); this.gPlans = q('.sm-plans'); this.gNodes = q('.sm-nodes'); this.gHere = q('.sm-here'); this.gPins = q('.sm-pins');
    this.hovEls = q('.sm-hov').querySelectorAll('path'); this.tip = q('.sm-tip'); this.chipEl = q('.sm-chips'); this.panelEl = q('.sm-panel'); this.badgeEl = q('.sm-badges');
  }
  get alive() { return this.A.gen === this.gen && this.root.isConnected; }
  mount() {
    const self = this, run = this.run, U = this.U;
    this.recs = PL.recommendAll(this.m, run.pos, team(run));
    this.buildMap(); this.paintState(); this.renderChips(); this.renderPanel(); this.rebuildRoutes(false); this.renderBadges(); this.buildHere();
    this.update();
    // 指针：节点悬停 / 点选；空白处拖动卷动（只用 Pointer Events；拖动结束挂 window 捕获阶段，UI 坑 #34）
    this.svg.addEventListener('pointerover', (e) => { const n = e.target.closest && e.target.closest('[data-node]'); if (n && e.pointerType === 'mouse') self.onHover(n.getAttribute('data-node')); });
    this.svg.addEventListener('pointerout', (e) => { const n = e.target.closest && e.target.closest('[data-node]'); if (n && e.pointerType === 'mouse' && !(e.relatedTarget && n.contains(e.relatedTarget))) self.onHover(null); });
    this.svg.addEventListener('pointerdown', (e) => self.onDown(e));
    this.svg.addEventListener('wheel', (e) => { e.preventDefault(); if (U.planMode) return; self.scrollBy((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / 600); }, { passive: false });
    // 舞台：astro 场景（按幕的星球地表）
    const gs = getGlobalStage();
    if (gs && gs.ok) { const P = Object.assign({ act: actOf(run) }, this.sceneParams()); if (gs.scene !== 'astro') gs.setScene('astro', P); else gs.setParams(P); }
    // 走了一步回来：镜头从上一个位置推进到这里（t5 · enter）+ 落点"咔哒"；第一次进地图：星盘投影"出现"
    const toF = colOf(this.m, run.pos) + 1.3;
    if (U.lastPos !== run.pos && U.lastPos != null && !U.planMode) {
      const fromF = this.v.f;
      this.tween(MO.t5, (e) => { self.v.f = fromF + (toF - fromF) * e; self.sweep.r = e * 900; self.sweep.k = 0.6 * Math.sin(Math.PI * e); }, () => {
        self.sweep.k = 0; const el = self.nodeEls[run.pos]; if (el) anim(el.inn, [{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: MO.t2, easing: EASE4.impact });
        self.hereEls.forEach((t, i) => anim(t, [{ transform: 'translateY(-26px)', opacity: 0.2, offset: 0 }], { duration: MO.t3, delay: i * MO.stagger, easing: EASE4.impact }));   // 立牌落下（终点 = 静止样式）
      }, easeEnter, true);
    } else { if (!U.planMode) this.v.f = toF; if (U.lastPos == null) this.appear(); }
    if (U.moved && U.moved.length) { this.toast(U.moved[0], 800, 772); U.moved = []; }
    U.lastPos = run.pos;
    if (U.planMode && isLan(this.A) && !run.plans.p2.length) setTimeout(() => { if (self.alive && U.planMode && !run.plans.p2.length) self.partnerPlan(); }, 1400);
  }
  /** 星盘投影"出现"：节点按列错开点亮（t3，stagger 40；只淡入不缩放：可点元素位置要稳定，app.js 同一口径），边随后淡入（t4），一道面波从当前位置推开。 */
  appear() {
    const self = this, m = this.m;
    Object.keys(this.nodeEls).forEach((k) => anim(self.nodeEls[k].inn, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, delay: 160 + colOf(m, k) * MO.stagger, easing: EASE4.enter, fill: 'backwards' }));
    anim(this.gEdges, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t4, delay: 260, easing: EASE4.enter, fill: 'backwards' });
    this.tween(MO.t5, (e) => { self.sweep.r = e * 1500; self.sweep.k = Math.sin(Math.PI * e) * 0.8; }, () => { self.sweep.k = 0; }, (k) => k);
  }
  /** 一次性补间：只在补间期间挂 rAF，播完即停（待机零 rAF）。每帧重投影 + 给舞台写参数。 */
  tween(ms, fn, done, ease, block) {
    const self = this, win = this.root.ownerDocument.defaultView, t0 = win.performance.now(), k0 = parseFloat(win.getComputedStyle(win.document.documentElement).getPropertyValue('--mo-k')) || 1;
    const dur = Math.max(1, ms * k0);
    if (block) this.busy = (this.busy || 0) + 1;   // 只有"推进 / 总览切换"和"走一步"挡输入；出现动画不挡
    const step = (now) => {
      if (!self.alive) { if (block) self.busy--; return; }
      const k = Math.min(1, (now - t0) / dur);
      fn(ease ? ease(k) : k);
      self.update();
      if (k < 1) win.requestAnimationFrame(step);
      else { if (block) self.busy--; if (done) done(); self.update(); }
    };
    win.requestAnimationFrame(step);
  }
  sceneParams() {
    const m = this.m, v = this.v, e = easeEnter(clamp(v.plan, 0, 1)), cur = this.P && this.P[this.run.pos], gate = this.P && this.P.B;
    return {
      pan: lerp(v.f * 235, (m.cols + 1) * 0.5 * 235, e), zoom: lerp(1, 0.74, e), plan: e, focusX: lerp(XF + 60, 800, e),
      curP: cur ? [cur.x, cur.y] : [560, 450], gateP: gate ? [gate.x, gate.y] : [2400, 450], sweepR: this.sweep.r, sweepK: this.sweep.k,
    };
  }
  scrollBy(df) { if (this.U.planMode) return; this.v.f = clamp(this.v.f + df, 0.6, this.m.cols + 0.6); this.U.f = this.v.f; this.update(); }

  /* —— 建 SVG —— */
  buildMap() {
    const m = this.m, keys = ['S', ...m.nodes, 'B'];
    let html = '';
    for (const k of keys) {
      const t = m.type[k], big = k === 'B';
      const glow = big ? 'sm-g-gate' : t === 'E' ? 'sm-g-glowE' : 'sm-g-glow';
      html += `<g class="sn is-${t}" data-node="${k}"><g class="sn-in"><circle class="glow" r="${big ? 62 : 40}" style="fill:url(#${glow})"/>`
        + (big ? '<circle class="gate" r="52"/><circle class="gate2" r="60"/>' : '')
        + `<path class="spk" d="${spark(big ? 74 : 38)}"/><circle class="ring" r="${big ? 46 : 27}"/><circle class="goal goal1" r="${big ? 50 : 29}"/><circle class="goal goal2" r="${big ? 56 : 34}"/>`
        + `<circle class="stamp" r="${big ? 30 : 17}"/><circle class="core" r="3.6"/>`
        + `<g class="ico"><g class="si" data-s="${big ? 48 : 32}" transform="translate(${big ? -28 : -16},${big ? -28 : -16}) scale(${big ? 2.333 : 1.333})">${ICON[t] ? iinner(ICON[t]) : ''}</g></g>`
        + `<circle class="hit" r="${big ? 56 : 32}"/></g></g>`;
    }
    this.gNodes.innerHTML = html;
    this.nodeEls = {};
    this.gNodes.querySelectorAll('[data-node]').forEach((g) => {
      const k = g.getAttribute('data-node');
      this.nodeEls[k] = { g, inn: g.querySelector('.sn-in'), ico: g.querySelector('.ico'), core: g.querySelector('.core'), hit: g.querySelector('.hit'), hr: k === 'B' ? 56 : 32, last: '', lastI: '' };
    });
    const edges = this.edges = [];
    for (const a of Object.keys(m.kids)) for (const b of m.kids[a]) edges.push([a, b]);
    this.gEdges.innerHTML = edges.map((e, i) => `<path class="se case" data-e="${i}"/><path class="se" data-e="${i}"/><path class="se walk2" data-e="${i}" style="display:none"/>`).join('');
    const ps = this.gEdges.querySelectorAll('path');
    this.edgeEls = edges.map((_, i) => ({ c: ps[i * 3], a: ps[i * 3 + 1], b: ps[i * 3 + 2], d: '' }));
    let ch = '';
    for (let c = 0; c <= m.cols + 1; c++) ch += `<text class="sm-tlab">${c === 0 ? '起' : c === m.cols + 1 ? '门' : c}</text>`;
    this.gCols.innerHTML = ch; this.colEls = this.gCols.querySelectorAll('text');
  }
  /** 状态类（可达 / 当前 / 走过 / 过去 / 计划 / 推荐）：换状态时写一次。 */
  paintState() {
    const m = this.m, run = this.run, pos = run.pos, reach = reachSet(m, pos), next = new Set(m.kids[pos] || []), visited = new Set(run.path), posC = colOf(m, pos);
    const p1 = run.plans.p1, p2 = run.plans.p2, rec = this.U.chip && this.recs[this.U.chip] ? this.recs[this.U.chip].path : [];
    for (const k of Object.keys(this.nodeEls)) {
      const st = k === pos ? 'is-cur' : visited.has(k) ? 'is-visited' : next.has(k) ? 'is-reach' : colOf(m, k) <= posC ? 'is-past' : reach.has(k) ? 'is-fut' : 'is-past';
      const cls = `sn is-${m.type[k]} ${st}${this.U.sel === k ? ' is-sel' : ''}${p1.includes(k) ? ' is-plan1' : ''}${p2.includes(k) ? ' is-plan2' : ''}${p1[0] === k ? ' is-goal1' : ''}${p2[0] === k ? ' is-goal2' : ''}${rec.includes(k) ? ' is-rec' : ''}`;
      const el = this.nodeEls[k];
      if (el.cls !== cls) { el.g.setAttribute('class', cls); el.cls = cls; }
    }
    const walked = new Set();
    for (let i = 1; i < run.path.length; i++) walked.add(run.path[i - 1] + '>' + run.path[i]);
    this.walked = walked;
    this.edges.forEach((e, i) => {
      const [a, b] = e, el = this.edgeEls[i];
      if (walked.has(a + '>' + b)) { el.c.setAttribute('class', 'se case is-walk'); el.a.setAttribute('class', 'se walk1'); el.b.style.display = ''; el.b.setAttribute('class', 'se walk2'); return; }
      const cls = a === pos && next.has(b) ? 'next' : colOf(m, a) < posC || (a !== pos && !reach.has(a)) ? 'dead' : reach.has(b) ? 'fut' : 'dead';
      el.a.setAttribute('class', 'se ' + cls); el.b.style.display = 'none';
      el.c.setAttribute('class', 'se case' + (cls === 'dead' ? ' is-dead' : ''));
    });
  }
  /** 视图 / 位置变了：重投影节点、边、路线、浮签，给舞台写参数；值没变不写。 */
  update() {
    const m = this.m, v = this.v, P = {};
    for (const k of Object.keys(this.nodeEls)) P[k] = project(m, k, v);
    this.P = P;
    for (const k of Object.keys(this.nodeEls)) {
      const p = P[k], el = this.nodeEls[k];
      const s = p.vis ? `translate(${r1(p.x)},${r1(p.y)}) scale(${Math.round(p.s * 100) / 100})` : 'hide';
      if (s !== el.last) {
        el.last = s;
        if (!p.vis) el.g.style.display = 'none';
        else {
          el.g.style.display = ''; el.g.setAttribute('transform', s);
          const hr = r1(el.hr / Math.max(p.s, 0.5)); if (hr !== el.lastHr) { el.hit.setAttribute('r', hr); el.lastHr = hr; }   // 命中区按屏幕 ≥ 64 算
        }
      }
      const ic = Math.round(p.ico * 20) / 20, a = Math.round(p.a * 100) / 100, o = a + '|' + ic;
      if (o !== el.lastI) { el.lastI = o; el.g.style.opacity = a; el.ico.style.opacity = ic; el.core.style.opacity = 1 - ic; }
    }
    this.edges.forEach((e, i) => {
      const el = this.edgeEls[i], pa = P[e[0]], pb = P[e[1]];
      const d = pa.vis || pb.vis ? `M${r1(pa.x)},${r1(pa.y)}L${r1(pb.x)},${r1(pb.y)}` : 'M0,0', walk = this.walked && this.walked.has(e[0] + '>' + e[1]);
      const op = Math.round(Math.min(pa.vis ? pa.a : 0.4, pb.vis ? pb.a : 0.4) * (pa.ico < 0.5 && pb.ico < 0.5 ? 0.5 : 1) * 100) / 100;
      if (op !== el.op) { el.op = op; el.c.style.strokeOpacity = el.a.style.strokeOpacity = el.b.style.strokeOpacity = op; }
      if (d !== el.d) { el.d = d; el.c.setAttribute('d', d); el.a.setAttribute('d', walk && d !== 'M0,0' ? segD(pa, pb, 0) : d); el.b.setAttribute('d', walk && d !== 'M0,0' ? segD(pa, pb, Math.PI) : d); }
    });
    const e = v.plan;
    this.colEls.forEach((t, c) => {
      const o = posOv(m, c === 0 ? 'S' : c === m.cols + 1 ? 'B' : c + ',0'), s = r1(o.x) + '|' + Math.round(e * 20);
      if (t._s === s) return; t._s = s;
      t.setAttribute('x', r1(o.x)); t.setAttribute('y', 720); t.style.opacity = Math.round(clamp((e - 0.6) / 0.4, 0, 1) * 75) / 100;
    });
    this.drawRoutes(); this.drawHover(); this.drawPins(); this.placeHere();
    if (this.U.tipKey) this.placeTip(this.U.tipKey);
    const gs = getGlobalStage();
    if (gs && gs.ok && gs.scene === 'astro') gs.setParams(this.sceneParams());
    this.U.f = this.v.f;
  }

  /* —— 路线：推荐 / 两人计划 / 悬停 —— */
  rebuildRoutes(light, which) {
    const run = this.run, pos = run.pos;
    const segs = (plan) => { const o = []; let prev = pos; for (const k of plan) { o.push([prev, k]); prev = k; } return o; };
    const rec = this.U.chip && this.recs[this.U.chip] ? this.recs[this.U.chip].path : [];
    this.recSegs = segs(rec);
    this.gRec.innerHTML = this.recSegs.map(() => '<g class="rseg"><path class="sr case"/><path class="sr glow rec"/><path class="sr rec"/></g>').join('');
    const shared = PL.sharedEdges(pos, run.plans.p1, run.plans.p2), list = [];
    for (const p of ['p2', 'p1']) segs(run.plans[p]).forEach((s, i) => list.push({ a: s[0], b: s[1], who: p, both: !!shared[s[0] + '>' + s[1]], i }));
    this.planSegs = list;
    this.gPlans.innerHTML = list.map((s) => `<g class="pseg ts-${s.who}${s.both ? ' is-both' : ''}" data-who="${s.who}"><path class="sr case"/><path class="sr glow"/><path class="sr core"/></g>`).join('');
    this.drawRoutes(true);
    if (light) this.lightUp(which);
  }
  drawRoutes(force) {
    const P = this.P; if (!P) return;
    [...this.gRec.children].forEach((g, i) => { const s = this.recSegs[i], d = segD(P[s[0]], P[s[1]]); if (!force && g._d === d) return; g._d = d; [...g.children].forEach((p) => p.setAttribute('d', d)); });
    [...this.gPlans.children].forEach((g, i) => {
      const s = this.planSegs[i], d = s.both ? segD(P[s.a], P[s.b], s.who === 'p1' ? 0 : Math.PI) : segD(P[s.a], P[s.b]);
      if (!force && g._d === d) return; g._d = d; [...g.children].forEach((p) => p.setAttribute('d', d));
    });
  }
  /** 星丝点亮：逐段（stagger 40）淡入 t3，经过的节点同时"咔哒"（t2 · impact）。只动 opacity / transform。 */
  lightUp(which) {
    const groups = which === 'rec' ? [...this.gRec.children] : [...this.gPlans.querySelectorAll(`[data-who="${which}"]`)];
    const nodes = which === 'rec' ? this.recSegs.map((s) => s[1]) : this.run.plans[which] || [];
    groups.forEach((g, i) => anim(g, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, delay: i * MO.stagger, easing: EASE4.enter, fill: 'backwards' }));
    nodes.forEach((k, i) => { const el = this.nodeEls[k]; if (el) anim(el.inn, [{ transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: MO.t2, delay: i * MO.stagger + MO.t3 * 0.5, easing: EASE4.impact }); });
  }
  drawHover() {
    const r = this.hoverRoute; let d = '';
    if (r && this.P) for (let i = 1; i < r.length; i++) d += segD(this.P[r[i - 1]], this.P[r[i]]);
    d = d || 'M0,0';
    if (d === this._hovD) return; this._hovD = d;
    this.hovEls[0].setAttribute('d', d); this.hovEls[1].setAttribute('d', d);
  }

  /* —— 推荐芯片 / 计划面板 —— */
  renderChips() {
    const sug = PL.suggest(team(this.run)).k, U = this.U;
    this.sug = sug;
    if (this.m && this.m.line) { this.chipEl.innerHTML = ''; return; }   // 终幕单线地图：只有一条路，路线推荐没有意义（不画）
    this.chipEl.innerHTML = PL.CATS.map((c) => {
      const r = this.recs[c.k], warn = r.sim.warn ? '<em class="warn">血线紧</em>' : '';
      return `<button type="button" class="sm-chip${U.chip === c.k ? ' is-on' : ''}${sug === c.k ? ' is-sug' : ''}" data-act="mapChip" data-arg="${c.k}" data-ts="mapChip" title="${esc(c.why)}${sug === c.k ? '｜适合现在' : ''}">`
        + `${isvg(c.ic, { size: 24 })}<span class="cn"><b>${c.n}${sug === c.k ? '<i class="sug" aria-label="适合现在"></i>' : ''}</b><small>${esc(r.chip)}${warn}</small></span></button>`;
    }).join('');
  }
  renderPanel() {
    const run = this.run, U = this.U, a = U.active, plan = run.plans[a], lan = isLan(this.A), T = team(run);
    const who = ['p1', 'p2'].map((p) => {
      const off = lan && p === 'p2';
      return `<button type="button" class="ui-b2 sm-who ts-${p}${a === p ? ' is-on' : ''}${off ? ' is-off' : ''}" data-act="mapWho" data-arg="${p}"${off ? ' data-off="局域网：菲尔自己规划，你能看到她的琥珀星丝"' : ''}><i></i><span>${esc(flow.nameOf(run, p))}</span><small>${lan && p === 'p2' ? '搭档' : p === 'p1' ? '1P' : '2P'}</small></button>`;
    }).join('');
    let head, sub;
    if (plan.length) {
      const sim = PL.simulate(this.m, plan, T), nx = this.m.type[plan[0]];
      head = `<b>${esc(flow.nameOf(run, a))}的计划</b>${esc(PL.summary(this.m, plan, 4))}`;
      sub = `下一步：${(NODE_INFO[nx] || [''])[0]} · 途中最低血量约 ${Math.round(sim.minPct * 100)}%${sim.warn ? '（血线紧）' : ''}${plan[plan.length - 1] !== 'B' ? ' · 还没连到首领' : ''}`;
    } else if (U.chip) {
      const r = this.recs[U.chip];
      head = `<b>推荐 · ${r.cat.n}</b>${esc(r.sum)}`;
      sub = `途中最低血量约 ${Math.round(r.sim.minPct * 100)}% · 并列最优 ${r.ties} 条，按两人血量挑了最稳的一条`;
    } else {
      const sg = PL.suggest(T);
      head = '<b>先规划，再出发</b>点星点钉计划，或点上方推荐';
      sub = `按两人现状建议：${PL.CATS.find((c) => c.k === sg.k).n}（${sg.why}）`;
    }
    this.panelEl.innerHTML = `<div class="sm-whos">${who}</div><div class="sm-sum"><div class="h">${head}</div><div class="s">${sub}</div></div>`
      + `<div class="sm-acts"><button type="button" class="ui-b2 sm-adopt${U.chip ? '' : ' is-off'}" data-act="mapAdopt"${U.chip ? '' : ' data-off="先点上方一个推荐"'}>${isvg('plan', { size: 24 })}<span>采用推荐</span></button>`
      + `<button type="button" class="ui-b2${plan.length ? '' : ' is-off'}" data-act="mapClear"${plan.length ? '' : ' data-off="还没有计划"'}><span>清除</span></button>`
      + `<button type="button" class="ui-b1" data-act="mapGo" data-ts="mapGo">${isvg('forward', { size: 24 })}<span>开始推进</span></button></div>`;
  }
  setChip(k) {
    this.U.chip = this.U.chip === k ? null : k;
    this.renderChips(); this.renderPanel(); this.paintState(); this.rebuildRoutes(!!this.U.chip, 'rec');
  }
  adopt() {
    const U = this.U, a = U.active;
    if (!U.chip) return;
    if (isLan(this.A) && a === 'p2') return;
    if (netOn(this.A)) { const plan = this.recs[U.chip].path.slice(); U.chip = null; this.A.cmd({ t: 'plan', who: a, plan }); return; }
    this.run.plans[a] = this.recs[U.chip].path.slice();
    const cn = this.recs[U.chip].cat.n;
    U.chip = null;
    flow.toMap(this.run);   // 计划变了就存档（随 run 存）
    this.renderChips(); this.renderPanel(); this.paintState(); this.rebuildRoutes(true, a); this.renderBadges();
    this.toast(flow.nameOf(this.run, a) + '钉了一条：' + cn, 800, 772);
  }
  clearPlan(who) {
    if (!this.run.plans[who].length) return;
    if (netOn(this.A)) { this.A.cmd({ t: 'plan', who, plan: [] }); return; }
    this.run.plans[who] = []; flow.toMap(this.run);
    this.renderPanel(); this.paintState(); this.rebuildRoutes(false); this.renderBadges();
  }
  setActive(who) {
    if (isLan(this.A) && who === 'p2') return;
    if (netOn(this.A) && who !== this.A.net.pid) return;
    this.U.active = who; this.renderPanel(); if (this.U.tipKey) this.showTip(this.U.tipKey, !!this.U.sel);
  }
  pin(k) {
    const a = this.U.active, r = PL.pinToggle(this.m, this.run.pos, this.run.plans[a], k), name = flow.nameOf(this.run, a);
    if (r.how === 'none') { this.toastAt('从这里走不到', k); return; }
    if (netOn(this.A)) { this.U.sel = null; this.A.cmd({ t: 'plan', who: a, plan: r.plan }); return; }
    this.run.plans[a] = r.plan; this.U.sel = null; flow.toMap(this.run);
    this.renderPanel(); this.paintState(); this.rebuildRoutes(r.how !== 'remove' && r.how !== 'trim', a); this.renderBadges(); this.hideTip();
    this.toastAt({ extend: '接上' + name + '的计划', reroute: '改走经过这里的航线', trim: '计划截到这里', remove: '从计划里移除' }[r.how], k);
  }
  /** 局域网（脚本扮演搭档）：看一会儿，钉一条和你不同的推荐。 */
  partnerPlan(k) {
    let pk = k || (this.sug !== 'loot' ? 'loot' : 'camp');
    if (pk === this.U.chip) pk = 'safe';
    this.run.plans.p2 = this.recs[pk].path.slice(); flow.toMap(this.run);
    this.paintState(); this.rebuildRoutes(true, 'p2'); this.renderBadges();
    this.toast('菲尔钉了一条：' + this.recs[pk].cat.n, 1380, 772);
  }

  /* —— 推进 ↔ 总览 —— */
  openPlan(on) {
    const U = this.U, self = this;
    if (on === U.planMode || this.busy) return;
    const from = this.v.plan, to = on ? 1 : 0;
    U.planMode = on; U.sel = null; this.hideTip();
    if (!on) U.chip = null;
    this.recs = PL.recommendAll(this.m, this.run.pos, team(this.run));
    this.renderChips(); this.renderPanel(); this.paintState(); this.rebuildRoutes(false);
    this.root.classList.toggle('is-plan', on);
    if (on) {
      [...this.chipEl.children].forEach((b, i) => anim(b, [{ opacity: 0, transform: 'translateY(-16px)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 260 + i * MO.stagger, easing: EASE4.enter, fill: 'backwards' }));
      anim(this.panelEl, [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 300, easing: EASE4.enter, fill: 'backwards' });
    }
    this.tween(MO.t5, (e) => { self.v.plan = from + (to - from) * e; self.sweep.r = e * 1500; self.sweep.k = Math.sin(Math.PI * e); }, () => {
      self.v.plan = to; self.sweep.k = 0;
      if (on && isLan(self.A) && !self.run.plans.p2.length) setTimeout(() => { if (self.alive && U.planMode && !self.run.plans.p2.length) self.partnerPlan(); }, 1400);
    }, (k) => k, true);
  }

  /* —— 悬停 / 选中 / 浮签 —— */
  label(k) {
    const m = this.m, t = m.type[k];
    if (k === 'S') return '坠落点';
    if (k === 'B') return `首领 · ${flow.bossName(this.run) || ACT_INFO[actOf(this.run)].boss} · 第 ${m.cols + 1} 层${flow.bossHint(this.run) ? ' · ' + flow.bossHint(this.run) : ''}`;   // 多幕：按本局抽到的首领（flow.pickActBoss）
    if (t === 'G') return `守关首领 · ${guardName(this.run)} · 第 ${colOf(m, k)} 层${guardHint(this.run) ? ' · ' + guardHint(this.run) : ''}`;   // 终幕：开幕抽好的守关首领，地图提前显示
    return `${(NODE_INFO[t] || [''])[0]} · 第 ${colOf(m, k)} 层 · 上数第 ${laneOf(k) + 1} 道`;
  }
  onHover(k) {
    if (this.busy) return;
    if (k === this.hover) return;
    this.hover = k;
    if (this.U.sel) return;
    if (!k || k === this.run.pos) { this.hideTip(); return; }
    this.showTip(k, false);
  }
  onDown(e) {
    if (e.button !== 0) return;
    const self = this, n = e.target.closest && e.target.closest('[data-node]'), win = this.root.ownerDocument.defaultView;
    let x0 = e.clientX, moved = false;
    const k = this.A.fit.k || 1;
    const move = (ev) => {
      if (!(ev.buttons & 1)) { end(ev); return; }
      const dx = (ev.clientX - x0) / k;
      if (!moved && Math.abs(dx) > 6) moved = true;
      if (moved && !self.U.planMode) { self.scrollBy(-dx / 235); x0 = ev.clientX; }
    };
    const end = (ev) => {
      win.removeEventListener('pointermove', move, true); win.removeEventListener('pointerup', end, true); win.removeEventListener('blur', end, true);
      if (moved || !ev || ev.type !== 'pointerup') return;
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-node]') : null;
      if (n && t === n) self.onTap(n.getAttribute('data-node'), ev.pointerType);
      else if (!n && !t) { self.U.sel = null; self.paintState(); self.hideTip(); self.closeTeam(); }
    };
    win.addEventListener('pointermove', move, true); win.addEventListener('pointerup', end, true); win.addEventListener('blur', end, true);
  }
  /** 点节点。鼠标：点了就做（推进视图 = 投票、总览 = 钉进计划；悬停已经给了浮签，和旧地图"点了就走"一致）；
   *  触屏 / 笔：第一下选中并钉住浮签，第二下才投票 / 钉（触屏规则：悬停信息要有点按入口）。 */
  onTap(k, pt) {
    if (this.busy || this.A.mapGo) return;
    const U = this.U, run = this.run, mouse = pt === 'mouse';
    if (k === run.pos) { this.toastAt('两人在这里', k); return; }
    if (!U.planMode && this.P[k] && this.P[k].ico < 0.5) {   // 远层淡星：点一下 = 打开星图总览并选中它
      const self = this; this.openPlan(true);
      setTimeout(() => { if (!self.alive || !U.planMode) return; U.sel = k; self.paintState(); self.showTip(k, true); }, MO.t5 + 40);
      return;
    }
    if (mouse && U.planMode && PL.bfs(this.m, run.pos, k)) { this.pin(k); return; }
    if (mouse && !U.planMode && (this.m.kids[run.pos] || []).includes(k)) { this.vote(k); return; }
    if (U.sel === k) {
      if (U.planMode) { this.pin(k); return; }
      if ((this.m.kids[run.pos] || []).includes(k)) { this.vote(k); return; }
    }
    U.sel = k; this.paintState(); this.showTip(k, true);
  }
  showTip(k, pin) {
    const m = this.m, run = this.run, U = this.U, t = m.type[k], info = NODE_INFO[t] || ['', ''], reachable = (m.kids[run.pos] || []).includes(k), a = U.active;
    const r = PL.bfs(m, run.pos, k);
    const tail = reachable ? '下一步就能到' : r ? `还要再走 ${r.length - 1} 层才能到` : colOf(m, k) <= colOf(m, run.pos) ? '已经过去了' : '从这里走不到';
    const reg = ACT_INFO[actOf(run)].region, region = reg[Math.min(reg.length - 1, colOf(m, k))] || '';
    let tags = '';
    for (const p of ['p1', 'p2']) if (run.plans[p].includes(k)) tags += `<span class="tg ts-${p}"><i></i>${esc(flow.nameOf(run, p))}的计划</span>`;
    if (U.chip && this.recs[U.chip].path.includes(k)) tags += `<span class="tg rec"><i></i>推荐 · ${this.recs[U.chip].cat.n}</span>`;
    let btn = '';
    if (U.planMode && r) {
      const plan = run.plans[a], inPlan = plan.includes(k), isLast = inPlan && plan[plan.length - 1] === k;
      const lab = !inPlan ? '钉进' + flow.nameOf(run, a) + '的计划' : isLast ? '从计划里移除' : '计划截到这里';
      btn = pin ? `<div class="t-row"><button type="button" class="ui-b1" data-act="mapPin" data-arg="${k}">${isvg('plan', { size: 24 })}${esc(lab)}</button><span class="t-sub">或再点一次星点</span></div>` : '<div class="t-row t-sub">点它钉进计划（触屏：点两下）</div>';
    } else if (!U.planMode) {
      btn = pin && reachable ? `<div class="t-row"><button type="button" class="ui-b1" data-act="mapVote" data-arg="${k}">${isvg('vote', { size: 24 })}投这里</button><span class="t-sub">或再点一次星点</span></div>`
        : !pin && reachable ? '<div class="t-row t-sub">点它就出发（触屏：点两下）</div>' : '';
    }
    this.tip.innerHTML = `<div class="t-h">${ICON[t] ? isvg(ICON[t], { size: 24 }) : ''}<b id="rn-mapcap">${esc(this.label(k))}</b></div><div class="t-sub">${esc(region)} · ${esc(tail)}</div><div>${esc(info[1])}</div>${tags ? `<div class="t-tags">${tags}</div>` : ''}${btn}`;
    this.tip.classList.toggle('is-pin', !!pin);
    U.tipKey = k; this.placeTip(k);
    this.tip.classList.add('is-on');
    this.hoverRoute = r ? [run.pos, ...r] : null; this.drawHover();
    this.dangerBadges(t === 'E' && !!r);
  }
  placeTip(k) {
    const p = this.P && this.P[k]; if (!p) return;
    const w = this.tip.offsetWidth || 300, h = this.tip.offsetHeight || 120, top0 = this.U.planMode ? 160 : 80;
    const up = p.y - 40 * p.s - h - 12 > top0, top = up ? p.y - 40 * p.s - h - 10 : p.y + 40 * p.s + 10, left = clamp(p.x - w / 2, 16, 1600 - w - 16);
    this.tip.style.left = Math.round(left) + 'px'; this.tip.style.top = Math.round(top) + 'px';
    this.tip.style.setProperty('--tx', Math.round(p.x - left) + 'px');
    this.tip.classList.toggle('is-up', up); this.tip.classList.toggle('is-dn', !up);
  }
  hideTip() { this.tip.classList.remove('is-on', 'is-pin'); this.U.tipKey = null; this.hoverRoute = null; this.drawHover(); this.dangerBadges(false); }

  /* —— 投票与出发（单人双控：两枚针一起插；局域网：搭档由脚本扮演，优先投她计划的下一步）—— */
  vote(k) {
    const A = this.A, run = this.run, self = this;
    if (this.busy || A.mapGo || !(this.m.kids[run.pos] || []).includes(k)) return;
    this.U.sel = null; this.hideTip();
    const pk = this.P && this.P[k]; A.mapGate = pk ? { x: r1(pk.x), y: r1(pk.y) } : null;   // 跃迁起点：被点的节点（屏幕 / 设计坐标）
    if (netOn(A)) { A.cmd({ t: 'vote', node: k }); return; }   // 局域网：插自己的投票针；一致即出发，不一致 5 秒后星盘（commands.js）
    if (!isLan(A)) {
      A.mapGo = k; A.mapVotes = { p1: k, p2: k }; this.drawPins();
      const g = A.gen;
      setTimeout(() => { if (A.gen !== g || A.mapGo !== k) return; A.mapGo = null; A.mapVotes = null; A.cmd({ t: 'vote', pid: 'p1', node: k }); }, 450);   // 单人：同一条局内指令（commands.js vote），直接出发
      return;
    }
    A.mapGo = k; A.mapVotes = { p1: k }; this.drawPins();
    const kids = this.m.kids[run.pos], p2n = run.plans.p2[0], other = p2n && kids.includes(p2n) ? p2n : Math.random() < 0.6 ? k : kids[Math.floor(Math.random() * kids.length)];
    const g = A.gen;
    setTimeout(() => { if (A.gen !== g) return; self.hoverRoute = [run.pos, other]; self.drawHover(); self.toastAt('菲尔在看这里', other); }, 600);
    setTimeout(() => {
      if (A.gen !== g) return;
      A.mapVotes.p2 = other; self.drawPins(); self.hoverRoute = null; self.drawHover();
      const go = (w) => { if (A.gen !== g) return; const pw = self.P && self.P[w]; if (pw) A.mapGate = { x: r1(pw.x), y: r1(pw.y) }; A.mapGo = null; A.mapVotes = null; flow.enterNode(A.run, w, A); A.render(); };
      if (other === k) { self.toastAt('一致 · 出发', k); setTimeout(() => go(k), 500); }
      else { self.toastAt('意见不一致 · 星盘裁决中', k); setTimeout(() => { const w = Math.random() < 0.5 ? k : other; self.toastAt('星盘选了这里', w); setTimeout(() => go(w), 600); }, 1300); }
    }, 1500);
  }
  /** 当前位置立牌：两枚胸像（50px，识别色环）站在当前节点上；分头行动之后各站一边、各挂商店 / 营地小章。只在 mount 时建一次，update 只改 transform。 */
  buildHere() {
    const run = this.run, pos = run.pos, net = netOn(this.A), me = net ? this.A.net.pid : 'p1';
    const shop = this.m.type[pos] === 'D' && run.splitBy && run.splitBy[pos];   // 分头行动：谁逛店（commands.js splitAssign 记下）
    const off = (p) => (shop ? (p === shop ? [-34, -7] : [34, 7]) : p === 'p1' ? [-18, 0] : [18, 0]);
    const tok = (p) => {
      const P = run.P[p], img = PORTRAIT[P.ch] && PORTRAIT[P.ch].bust, [x, y] = off(p), name = flow.nameOf(run, p);
      const face = img ? `<image href="${img}" x="-25" y="-25" width="50" height="50" clip-path="url(#sm-clip-bust)" preserveAspectRatio="xMidYMid slice"/>` : `<text class="tk-t" y="6">${esc(name.slice(0, 1))}</text>`;
      const chip = shop ? `<g class="tk-c" transform="translate(21,20)"><circle r="11"/><g class="si" data-s="16" transform="translate(-8,-8) scale(.667)">${iinner(p === shop ? 'n-shop' : 'n-camp')}</g></g>` : '';
      return `<g class="sm-tok ts-${p}" data-pid="${p}" transform="translate(${x},${y})"><g class="tk-in"><circle class="tk-b" r="29"/>${face}<circle class="tk-r" r="26"/>${chip}<title>${esc(name)}${shop ? (p === shop ? ' · 在商店' : ' · 在营地') : ' · 在这里'}</title></g></g>`;
    };
    const order = me === 'p1' ? ['p2', 'p1'] : ['p1', 'p2'];   // 本机在上层
    this.gHere.innerHTML = `<g class="sm-here-g${shop ? ' is-split' : ''}">${order.map(tok).join('')}</g>`;
    this.gHere.setAttribute('data-pos', pos); this.gHere.setAttribute('data-split', shop ? 1 : 0);
    this.hereG = this.gHere.firstChild; this.hereEls = [...this.gHere.querySelectorAll('.tk-in')]; this.hereLast = '';
  }
  placeHere() {
    const p = this.P && this.P[this.run.pos]; if (!this.hereG || !p) return;
    const s = p.vis ? `translate(${r1(p.x)},${r1(p.y)}) scale(${Math.round(p.s * 100) / 100})` : 'hide';
    if (s === this.hereLast) return;
    this.hereLast = s;
    if (!p.vis) this.hereG.style.display = 'none'; else { this.hereG.style.display = ''; this.hereG.setAttribute('transform', s); }
  }
  drawPins() {
    const mv = this.run.mv, P = this.P || {}, V = this.A.mapVotes || (netOn(this.A) && mv && mv.at === this.run.pos ? mv : {});
    let html = '';
    ['p1', 'p2'].forEach((p, i) => {
      const k = V[p]; if (!k || !P[k] || !P[k].vis) return;
      const x = P[k].x + (i ? 14 : -14), y = P[k].y - 40 * P[k].s - 6, ch = flow.nameOf(this.run, p).slice(0, 1);
      html += `<g class="sm-pin ts-${p}" transform="translate(${r1(x)},${r1(y)})"><path class="pt" d="M-4,9L0,22L4,9Z"/><circle class="pb" r="13"/><text y="5">${esc(ch)}</text></g>`;
    });
    if (html !== this.lastPins) { this.gPins.innerHTML = html; this.lastPins = html; }
  }
  toastAt(text, k) { const p = this.P && this.P[k]; if (p) this.toast(text, p.x, p.y + 44 * p.s + 8); }
  toast(text) { this.A.toast(text); }

  /* —— 头像徽章（队伍条收成两枚；点开 = 小卡：血、金币、牌组 / 遗物查看、构筑概览）—— */
  renderBadges() {
    const run = this.run;
    let html = '';
    ['p1', 'p2'].forEach((p, i) => {
      const P = run.P[p], C = 2 * Math.PI * 38, f = Math.max(0, Math.min(1, P.hp / P.maxHp)), x = i ? 1492 : 24, has = run.plans[p].length, name = charName(P.ch), mx = mixOf(P);
      html += `<button type="button" class="sm-badge ts-${p}${f < 0.4 ? ' is-low' : ''}${this.U.open === p ? ' is-open' : ''}" data-act="mapTeam" data-arg="${p}" data-team="${p}" style="left:${x}px;top:792px" title="${esc(name)}（点开看详情）">`
        + bustHTML(P.ch, name, 68, 'bd-av')
        + `<svg class="bd-ring" viewBox="0 0 84 84"><circle class="tr" cx="42" cy="42" r="38"/><circle class="hp" cx="42" cy="42" r="38" stroke-dasharray="${r1(C * f)} ${r1(C)}" transform="rotate(-90 42 42)"/><circle class="id" cx="42" cy="42" r="41.5"/></svg>`
        + `<span class="bd-pin ui-p3"><em>${p === 'p1' ? '1P' : '2P'}</em></span>${has ? `<span class="bd-plan ui-p3">${isvg('plan', { size: 16 })}</span>` : ''}<span class="bd-hp">${P.hp} / ${P.maxHp}</span>${run.prioOn && run.prio === p ? `<span class="bd-prio" data-ts="prioStar" data-pid="${p}" title="优先星：下次撞车时${esc(name)}先选，选完交给搭档">${isvg('prio', { size: 20 })}</span>` : ''}</button>`;   // 优先星：第一次真撞车后常驻（同 widgets.teamBadges，局内流程 §2.3）
      const mix = KINDS.map(([k, t]) => `<span class="sm-stat" title="构筑：${t}"><i>${t}</i>${mx[k]}</span>`).join('');
      html += `<div class="sm-team ui-p1 ts-${p}${this.U.open === p ? ' is-on' : ''}" data-for="${p}" style="${i ? 'right:120px' : 'left:120px'};bottom:24px">`
        + `<div class="tm-h"><span class="ui-p3 is-pc">${esc(name)} <small>${p === 'p1' ? '1P' : '2P'}</small></span><span class="tm-hpbar"><i style="width:${Math.round(f * 100)}%"></i></span><span class="ui-num">${P.hp}<span class="of">/${P.maxHp}</span></span></div>`
        + `<div class="tm-rows"><span class="sm-stat" title="金币">${isvg('coin', { size: 24 })}${P.gold}</span>${mix}</div>`
        + teamCstRow(run, p)
        + `<div class="tm-acts"><button type="button" class="ui-b2" data-act="deck" data-arg="${p}">${isvg('deck', { size: 24 })}<span>牌组 ${P.deck.length}</span></button><button type="button" class="ui-b2" data-act="deck" data-arg="${p}:relic">${isvg('relic', { size: 24 })}<span>遗物 ${P.relics.length}</span></button><button type="button" class="ui-b2 cx-open" data-act="codex" data-arg="${p}" data-ts="codexOpen" title="${esc(name)}的角色信息与卡牌图鉴">${isvg('codex', { size: 24 })}<span>星录</span></button></div></div>`;
    });
    this.badgeEl.innerHTML = html;
  }
  toggleTeam(p) { this.U.open = this.U.open === p ? null : p; this.renderBadges(); }
  closeTeam() { if (this.U.open) { this.U.open = null; this.renderBadges(); } }
  dangerBadges(on) { this.badgeEl.querySelectorAll('.sm-badge').forEach((b) => { if (b.classList.contains('is-danger') !== on) b.classList.toggle('is-danger', on); }); }
}

function reachSet(m, from) { const out = new Set(), q = [from]; while (q.length) { const k = q.shift(); for (const n of m.kids[k] || []) if (!out.has(n)) { out.add(n); q.push(n); } } return out; }
function anim(el, kf, o) { try { if (el && typeof el.animate === 'function') return el.animate(kf, o); } catch (e) { /* */ } return null; }

/* 节点渐变：星辉暗晕（中心压靛，保证白图标在亮地表上读得出）、精英带一点减益红、首领虫洞门（门内深靛）。颜色走令牌（stop 写在 style 里，坑 #62）。 */
const DEFS = `<defs>
<radialGradient id="sm-g-glow"><stop offset="0" style="stop-color:var(--indigo);stop-opacity:.62"/><stop offset=".5" style="stop-color:var(--indigo);stop-opacity:.38"/><stop offset="1" style="stop-color:var(--indigo);stop-opacity:0"/></radialGradient>
<radialGradient id="sm-g-glowE"><stop offset="0" style="stop-color:var(--indigo);stop-opacity:.66"/><stop offset=".45" style="stop-color:var(--indigo);stop-opacity:.4"/><stop offset=".7" style="stop-color:var(--debuff);stop-opacity:.20"/><stop offset="1" style="stop-color:var(--debuff);stop-opacity:0"/></radialGradient>
<radialGradient id="sm-g-gate"><stop offset="0" style="stop-color:#404561;stop-opacity:.95"/><stop offset=".78" style="stop-color:#404561;stop-opacity:.85"/><stop offset="1" style="stop-color:#404561;stop-opacity:0"/></radialGradient>
<clipPath id="sm-clip-bust" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>
<linearGradient id="sm-g-ind"><stop offset="0" style="stop-color:var(--indigo-2)"/><stop offset="1" style="stop-color:var(--indigo)"/></linearGradient>
</defs>`;
