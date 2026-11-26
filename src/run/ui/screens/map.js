/* 星球地图 = 星环拨转 v2（1–3 幕推进视图：同心天球星盘）+ 地图 A（星图总览 M / 终幕单线）。
 * 两种视图，一套数据（run.map + run.dial）：
 *   推进视图（planMode = false）：
 *     - 第 1–3 幕：居中同心天球星盘（底部站位 R0 + 前方 3 层星环 R1/R2/R3 + 中央虫洞首领 B），
 *       纯拖动未走星环实时预览星丝与天象扇区（星辉盛区/星蚀暗区），松手 240ms 平滑磁吸进入待确认态，
 *       下缘滑出「确定拨转 / 复原」白瓷胶囊；点击可达节点投票/出发；第 3 幕支持「声呐探测 (−20金)」。
 *     - 第 4 幕单线图：沿用简洁单线推进视图。
 *   星图总览（planMode = true，右上 "星图总览 (M)" 切换）：整幕摊开成全幕路线图，推荐芯片 + 手动计划面板。
 * 性能与令牌硬规则：待机零 rAF、零 CSS infinite、零 backdrop-filter、零字面色值（全部走 tokens.css）。 */
import { NODE_INFO } from '../../data/run_data.js';
import { colOf, laneOf, darkView } from '../../map.js';
import {
  mod, physOf, zoneOf, zoneByDeg, angleOfSlot, angleOfNode,
  netStepDiff, dialCost, recomputeKids, canSonar, DIAL_SONAR_COST,
  dialFacingNodes, dialReachSet, dialCapReason, actNodeCount,
  dialRoutePlan, dialRecommendAll,
  DIAL_ELITE_CAP, DIAL_CAMP_CAP, DIAL_HOP_DEG,
} from '../../dial.js';
import * as PL from '../../plan.js';
import * as flow from '../../flow.js';
import { guardName, guardHint } from '../../finale.js';
import { actInfo, actOf as actRow, regionAt } from '../../acts.js';
import { esc, charName, mixOf, KINDS, teamCstRow, bagBtn, relicBarHTML } from '../widgets.js';
import { bustHTML, PORTRAIT } from '../portraits.js';
import { svg as isvg, inner as iinner } from '../../../ui/icons.js';
import { getGlobalStage } from '../../../render/stage.js';
import { MO, EASE4 } from '../../../battle/shared.js';

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const easeEnter = (t) => 1 - Math.pow(1 - t, 3);
const ICON = { S0: 'n-start', F: 'n-fight', Q: 'n-unknown', E: 'n-elite', S: 'n-shop', C: 'n-camp', T: 'n-chest', D: 'n-split', B: 'n-boss', V: 'n-eclipse', G: 'n-boss', X: null };
const ACT_INFO = { 1: actInfo(1), 2: actInfo(2), 3: actInfo(3), 4: actInfo(4) };

const DIAL_RINGS = 4;
const REC_NAME = { elite: '精英多', fight: '战斗多', camp: '补给多', shop: '行商多', loot: '宝箱·事件多', safe: '稳健' };
const REC_NODE_NAME = { E: '精英', F: '战斗', C: '补给', S: '行商', T: '宝箱', Q: '事件', D: '分头', V: '异变' };
function recSummary(counts, lead, compact) {
  const order = ['E', 'F', 'C', 'S', 'T', 'Q', 'D'];
  const seen = {}, out = [];
  (lead || []).forEach((t) => { seen[t] = 1; out.push([t, counts[t] || 0]); });
  order.forEach((t) => { if (!seen[t] && counts[t]) out.push([t, counts[t]]); });
  return out.slice(0, compact ? 2 : 5).map((x) => `${REC_NODE_NAME[x[0]]}${compact ? '' : ' '}${x[1]}`).join(compact ? '·' : ' · ') || '—';
}
const DIAL_ACT_META = {
  1: {
    eyebrow: 'ACT I · 潮汐星盘',
    rule: '盘面无固定连线：拖动未走星环，将远方星位旋入你前方的金色跃迁弧即可前往，同时调整天象归属。',
    radiantName: '星辉盛区 · 涨潮',
    radiantDesc: '战斗金币 +30% · 星际行商 85 折 · 宝箱金币 +30% · 空间补给站多回 +10 HP',
    eclipseName: '星蚀暗区 · 退潮',
    eclipseDesc: '战斗金币 +15% · 普通与精英战敌人生命 ×1.6 · 战后保底 1 张稀有卡',
  },
  2: {
    eyebrow: 'ACT II · 昼夜沿星盘',
    rule: '盘面无固定连线：拖动未走星环把目标星位旋进前方跃迁弧；踏入「夜蚀深阶」敌人生命 ×1.6，但金币 +15% 且保底 1 张稀有卡。',
    radiantName: '昼辉高阶 · 阳面',
    radiantDesc: '战斗金币 +30% · 星际行商 85 折 · 宝箱金币 +30% · 空间补给站多回 +10 HP',
    eclipseName: '夜蚀深阶 · 阴面',
    eclipseDesc: '战斗金币 +15% · 普通与精英战敌人生命 ×1.6 · 战后保底 1 张稀有卡',
  },
  3: {
    eyebrow: 'ACT III · 暗域声呐星盘',
    rule: '盘面无固定连线：拖动前方星环接入跃迁弧；渊冰内环被暗域迷雾遮蔽，点盘缘「◎ 声呐探测 (−20金)」可永久照亮。',
    radiantName: '极光暖流 · 星辉',
    radiantDesc: '战斗金币 +30% · 星际行商 85 折 · 宝箱金币 +30% · 空间补给站多回 +10 HP',
    eclipseName: '深渊寒蚀 · 星蚀',
    eclipseDesc: '战斗金币 +15% · 普通与精英战敌人生命 ×1.6 · 战后保底 1 张稀有卡',
  },
};

const A_CX = 800, A_CY = 442;
const A_R = { 0: 344, 1: 288, 2: 226, 3: 164, 4: 102, 5: 0 };

function actOf(run) {
  if (run && run.act >= 1 && run.act <= 4) return run.act | 0;
  try { const m = /(?:^|[?&])act=([1-4])(?:&|$)/.exec(String(globalThis.location && globalThis.location.search).slice(1)); if (m) return +m[1]; } catch (e) { /* */ }
  return 1;
}
const isLan = (A) => A.run.mode === 'lan' || /(?:^|[?&])lansim=1(?:&|$)/.test(String(globalThis.location && globalThis.location.search).slice(1));
const team = (run) => ({ p1: run.P.p1, p2: run.P.p2 });
const netOn = (A) => !!(A.net && A.net.active && A.net.active() && A.run && A.run.mode === 'net');
const mePid = (A) => (netOn(A) && A.net.pid) || 'p1';

function polarToXY(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: +(cx + Math.sin(rad) * r).toFixed(2), y: +(cy - Math.cos(rad) * r).toFixed(2) };
}
function arcWedgePath(cx, cy, rIn, rOut, degStart, degEnd) {
  const p1 = polarToXY(cx, cy, rOut, degStart), p2 = polarToXY(cx, cy, rOut, degEnd);
  const p3 = polarToXY(cx, cy, rIn, degEnd), p4 = polarToXY(cx, cy, rIn, degStart);
  const large = degEnd - degStart > 180 ? 1 : 0;
  return `M${p1.x} ${p1.y} A${rOut} ${rOut} 0 ${large} 1 ${p2.x} ${p2.y} L${p3.x} ${p3.y} A${rIn} ${rIn} 0 ${large} 0 ${p4.x} ${p4.y} Z`;
}
function arcLinePath(cx, cy, r, degStart, degEnd, sweep = 1) {
  const p1 = polarToXY(cx, cy, r, degStart), p2 = polarToXY(cx, cy, r, degEnd);
  const large = Math.abs(degEnd - degStart) > 180 ? 1 : 0;
  return `M${p1.x} ${p1.y} A${r} ${r} 0 ${large} ${sweep} ${p2.x} ${p2.y}`;
}
function braidedPaths(p1, p2, amp = 4.2, waves = 2.5) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len, steps = Math.max(12, Math.round(len / 9));
  let d1 = '', d2 = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, w = Math.sin(t * Math.PI * 2 * waves) * amp * Math.sin(t * Math.PI);
    const bx = p1.x + dx * t, by = p1.y + dy * t, cmd = i === 0 ? 'M' : 'L';
    d1 += `${cmd}${(bx + nx * w).toFixed(1)} ${(by + ny * w).toFixed(1)}`;
    d2 += `${cmd}${(bx - nx * w).toFixed(1)} ${(by - ny * w).toFixed(1)}`;
  }
  return { d1, d2 };
}

function dialZoneMod(act, type, zone, ring) {
  const dm = DIAL_ACT_META[act] || DIAL_ACT_META[1];
  if (zone === 'radiant') {
    let text = '处于星辉盛区：该星位受星辉加持。';
    if (type === 'F' || type === 'E' || type === 'V') text = '战斗金币 +30%！';
    else if (type === 'S') text = '行商沐浴星辉：全场货架、删卡与刷新享 85 折！';
    else if (type === 'T') text = '星匣镀辉：宝箱金币 +30%！';
    else if (type === 'C') text = '星辉温养：空间补给站休憩回复额外受星辉加持！';
    else if (type === 'D') text = '分头收益提升：星际行商侧享 85 折！';
    return { cls: 'is-radiant', title: `✦ ${dm.radiantName}`, text };
  }
  if (zone === 'eclipse') {
    let text = '处于星蚀暗区。';
    if (type === 'F' || type === 'E') text = '星蚀强化：敌人生命 ×1.6（不加攻击），战后金币 +15%，且三选一保底含 1 张稀有卡！';
    else if (type === 'V') text = '星蚀异变：战斗金币 +15%（不与星蚀之夜额外叠生命）。';
    return { cls: 'is-eclipse', title: `☾ ${dm.eclipseName}`, text };
  }
  return {
    cls: 'is-neutral',
    title: '位于平衡星域',
    text: ring >= 1 && ring <= DIAL_RINGS ? '拖动所在星环将其旋入右上金弧（星辉）或左下紫弧（星蚀），可激发天象加成。' : '由此汇聚全幕星轨，准备决战。',
  };
}

/* ---------- 线性/总览投影：推进视图（第 4 幕单线）与星图总览（等距摊开），按 v.plan 插值 ---------- */
const XF = 640;
function xOf(d) {
  if (d >= -1.6 && d <= 1.6) return 235 * d;
  if (d > 1.6) return 376 + 430 * (1 - Math.exp(-(d - 1.6) / 3.0));
  return -376 - 260 * (1 - Math.exp((d + 1.6) / 1.4));
}
function posAdv(m, k, v, run) {
  const c = colOf(m, k), d = c - v.f, l = run && run.dial ? physOf(m, run.dial, k) : laneOf(k);
  const x = XF + xOf(d), ly = l < 0 ? 450 : 205 + 98 * l;
  const sc = d > 1.6 ? 1 - 0.3 * (1 - Math.exp(-(d - 1.6) / 2.5)) : d < -1.6 ? 0.85 : 1;
  let y = 450 + (ly - 450) * sc, s = d > 1.6 ? Math.max(0.5, 1 - 0.17 * (d - 1.6)) : d < -1.6 ? 0.78 : 1;
  const far = d > 2.75, a = d < -1.25 ? 0.42 : far ? 0.62 : 1;
  if (k === 'B') { s = 1.25; y = 450; return { x, y, s, a: 1, far: false }; }
  return { x, y, s, a, far };
}
function posOv(m, k, run) {
  const c = colOf(m, k), l = run && run.dial ? physOf(m, run.dial, k) : laneOf(k), step = 1340 / (m.cols + 1);
  return { x: 130 + c * step, y: l < 0 ? 434 : 214 + 88 * l, s: k === 'B' ? 1.0 : 0.84, a: 1, far: false };
}
function project(m, k, v, run) {
  const A = posAdv(m, k, v, run), e = v.plan;
  if (e <= 0.0001) return { x: A.x, y: A.y, s: A.s, a: A.a, ico: A.far ? 0 : 1, vis: A.x > -80 && A.x < 1680 };
  const O = posOv(m, k, run), cc = colOf(m, k) / (m.cols + 1);
  let ek = clamp(e * 1.35 - 0.35 * cc, 0, 1); ek = ek * ek * (3 - 2 * ek);
  const x = lerp(A.x, O.x, ek), y = lerp(A.y, O.y, ek);
  return { x, y, s: lerp(A.s, O.s, ek), a: lerp(A.a, O.a, ek), ico: A.far ? clamp((ek - 0.3) / 0.5, 0, 1) : 1, vis: x > -80 && x < 1680 };
}
function spark(r) {
  const w = r * 0.28;
  return `M0,${-r}Q${r1(w * 0.35)},${r1(-w * 0.35)} ${r},0Q${r1(w * 0.35)},${r1(w * 0.35)} 0,${r}Q${r1(-w * 0.35)},${r1(w * 0.35)} ${-r},0Q${r1(-w * 0.35)},${r1(-w * 0.35)} 0,${-r}Z`;
}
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
  if (!A.mapUi || A.mapUi.seed !== run.seed || A.mapUi.act !== (run.act || 1)) {
    A.mapUi = {
      seed: run.seed, act: run.act || 1, planMode: false,
      f: colOf(run.map, run.pos) + 1.3, chip: null,
      active: netOn(A) ? A.net.pid : 'p1', sel: null, open: null, key: '',
      lastSonar: !!(run.dial && run.dial.sonar),
    };
  }
  const U = A.mapUi;
  if (!run.plans) run.plans = { p1: [], p2: [] };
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
    U.planMode = false;
    const isDialAct = !!(run.dial && !run.map.line);
    const dialMode = isDialAct;
    const dk = actRow(run.act || 1).dark;
    const sonarOn = !!(run.dial && run.dial.sonar);
    const top = `<div class="sm-top ui-p2" data-lit="b"><span class="act ui-p3">${I.r}</span><span class="nm">${esc(I.n)}</span><span class="fl">第 <b>${run.floor}</b> / ${run.map.cols + 1} 层${run.asc ? ` · 进阶 ${run.asc}` : ''}</span>${dk ? `<span class="dk" title="${sonarOn ? '暗域已全部探明' : '更远的节点只看得见位置；宝箱、空间补给站、首领始终可见'}">${sonarOn ? '暗域 · 已探明' : `暗域 · 只看得见前方 ${dk} 层`}</span>` : ''}</div>`;
    const dm = DIAL_ACT_META[act] || DIAL_ACT_META[1];
    const charges = run.dial ? run.dial.charges : 0, maxC = run.dial ? run.dial.maxCharges : 3;
    const pipsHtml = Array.from({ length: maxC }, (_, i) => `<span class="dial-pip${i >= charges ? ' is-off' : ''}"></span>`).join('');
    const dialHtml = isDialAct ? `<div class="dial-stage" aria-label="同心天球星盘">
  <div class="dial-sky-tl"><div class="dial-eyebrow">${esc(dm.eyebrow)}</div><div class="dial-title">第 ${I.r} 幕 · ${esc(I.n)}</div><p class="dial-rule">${esc(dm.rule)}</p></div>
  <div class="dial-rec-panel" id="dial-rec-panel" aria-label="全幕推荐航线"></div>
  <div class="dial-sky-tr">
    <div class="dial-charge-pill" id="dial-charge-pill" title="星盘校准充能：拖动未走星环并点「确定拨转」时按净变格数消耗">
      <span class="lbl">校准充能</span><span class="dial-pips" id="dial-pips">${pipsHtml}</span><span class="val-gold" id="dial-charge-num">${charges}/${maxC}</span>
    </div>
    <div class="dial-charge-guide" id="dial-charge-guide">
      <div class="dcg-h">拨环次数获取</div>
      <div class="dcg-row"><span>每幕初始</span><b>3 次</b></div>
      <div class="dcg-row"><span>击败精英战</span><b>+1 次</b></div>
      <div class="dcg-tip">拖动前方未走星环旋转 · 点亮右下图例可筛选</div>
    </div>
  </div>
  <div class="dial-legend" id="dial-legend" role="toolbar" aria-label="星点图例"></div>
  <div class="dial-sky-bl"><div class="dial-steps" id="dial-steps"></div><div class="dial-log" id="dial-log"></div></div>
  <svg class="dial-svg" id="dial-svg" viewBox="0 0 1600 900" aria-label="星环拨转天球星盘"></svg>
  <div class="dial-sector-tip" id="dial-sector-tip"></div>
  <div class="dial-confirm-dock" id="dial-confirm-dock" aria-live="polite">
    <div class="dial-cd-sum"><span class="dial-cd-dot"></span><span id="dial-cd-text">未拨转</span><span class="dial-cd-cost" id="dial-cd-cost">−0 校准</span></div>
    <button type="button" class="dial-cd-cancel" data-act="dialCancel">复原</button>
    <button type="button" class="dial-cd-ok" id="dial-cd-ok" data-act="dialOk">确定拨转</button>
  </div>
</div>` : '';

    return `<div class="sm-map${dialMode ? ' is-dial' : ''}" data-ts="runMap">
<svg class="sm-svg" viewBox="0 0 1600 900" aria-label="星图">${DEFS}<g class="sm-cols"></g><g class="sm-edges"></g><g class="sm-rec"></g><g class="sm-plans"></g><g class="sm-hov"><path class="sr case"/><path class="sr hov"/></g><g class="sm-nodes" id="rn-nodes"></g><g class="sm-here" data-ts="mapHere"></g><g class="sm-pins"></g></svg>${dialHtml}
<div class="sm-topl pg-top-l">${top}${relicBarHTML(run)}</div>${bagBtn('me', 'sm-bag')}
<button type="button" class="ui-b4 ui-on-dark sm-set" data-act="settings" title="设置（Esc 关闭）">${isvg('settings', { size: 24 })}</button>
<div class="sm-tip" id="sm-tip"></div><div class="sm-badges"></div></div>`;
  },
  after(A, el) {
    const root = el.querySelector('.sm-map'); if (!root) return;
    A.mapX = 0;
    const C = new MapCtl(A, root);
    A.mapCtl = C;
    C.mount();
  },
  leave(A) { if (A.mapCtl) A.mapCtl.destroy(); },
  act: {
    mapVote(A, k) { if (A.mapCtl) A.mapCtl.vote(k); },
    mapTeam(A, p) { if (A.mapCtl) A.mapCtl.toggleTeam(p); },
    dialOk(A) { if (A.mapCtl) A.mapCtl.confirmDial(); },
    dialCancel(A) { if (A.mapCtl) A.mapCtl.cancelDial(); },
    dialSonar(A) { if (A.mapCtl) A.mapCtl.fireSonar(); },
    dialLegend(A, t) { if (A.mapCtl) A.mapCtl.toggleLegend(t); },
    dialRec(A, k) { if (A.mapCtl) A.mapCtl.toggleDialRec(k); },
    dialApplyRec(A) { if (A.mapCtl) A.mapCtl.applyRecRotations(); },
  },
  key(A, e) {
    const C = A.mapCtl; if (!C) return;
    if (C.dialMode && e.key === 'Enter' && C.hasPendingDial()) { e.preventDefault(); C.confirmDial(); }
    else if (C.dialMode && e.key === 'Escape' && C.hasPendingDial()) { e.preventDefault(); C.cancelDial(); }
    else if (!C.dialMode && (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A')) { e.preventDefault(); C.scrollBy(-0.5); }
    else if (!C.dialMode && (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D')) { e.preventDefault(); C.scrollBy(0.5); }
    else if (e.key === 'Tab') e.preventDefault();
  },
};

/* ---------- 控制器（每次重绘新建；状态在 A.mapUi / run.plans / run.dial）---------- */
class MapCtl {
  constructor(A, root) {
    const ar = actRow(A.run.act || 1);
    this.A = A; this.run = A.run; this.ar = ar;
    this.m = darkView(A.run.map, A.run.pos, !(A.run.dial && A.run.dial.sonar) ? ar.dark : 0, ar.fixed);
    this.root = root; this.U = A.mapUi;
    this.isDialAct = !!(A.run.dial && !A.run.map.line);
    this.dialMode = this.isDialAct && !this.U.planMode;
    this.v = { f: this.U.f, plan: this.U.planMode ? 1 : 0 };
    this.sweep = { r: 0, k: 0 };
    this.gen = A.gen;
    const q = (s) => root.querySelector(s);
    this.svg = q('.sm-svg'); this.gCols = q('.sm-cols'); this.gEdges = q('.sm-edges'); this.gRec = q('.sm-rec'); this.gPlans = q('.sm-plans'); this.gNodes = q('.sm-nodes'); this.gHere = q('.sm-here'); this.gPins = q('.sm-pins');
    this.hovEls = q('.sm-hov').querySelectorAll('path'); this.tip = q('.sm-tip'); this.chipEl = q('.sm-chips'); this.panelEl = q('.sm-panel'); this.badgeEl = q('.sm-badges');
    this.dialSvg = q('#dial-svg');
    this.dial = null;
    this._previewCache = { key: '', kids: null };
  }
  get alive() { return this.A.gen === this.gen && this.root.isConnected; }
  destroy() {
    this.stopDialAnim();
    if (this._dragCleanup) { this._dragCleanup(); this._dragCleanup = null; }
  }
  mount() {
    const self = this, run = this.run, U = this.U;
    this.recs = PL.recommendAll(this.m, run.pos, team(run));
    this.buildMap(); this.paintState(); this.renderChips(); this.renderPanel(); this.rebuildRoutes(false); this.renderBadges(); this.buildHere();
    this.update();

    this.svg.addEventListener('pointerover', (e) => { const n = e.target.closest && e.target.closest('[data-node]'); if (n && e.pointerType === 'mouse') self.onHover(n.getAttribute('data-node')); });
    this.svg.addEventListener('pointerout', (e) => { const n = e.target.closest && e.target.closest('[data-node]'); if (n && e.pointerType === 'mouse' && !(e.relatedTarget && n.contains(e.relatedTarget))) self.onHover(null); });
    this.svg.addEventListener('pointerdown', (e) => self.onDown(e));
    this.svg.addEventListener('wheel', (e) => { e.preventDefault(); if (U.planMode) return; self.scrollBy((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / 600); }, { passive: false });

    const gs = getGlobalStage();
    if (gs && gs.ok) { const P = Object.assign({ act: actOf(run) }, this.sceneParams()); if (gs.scene !== 'astro') gs.setScene('astro', P); else gs.setParams(P); }

    if (this.isDialAct) this.initDialState();
    if (this.dialMode) {
      this.mountDial(U.lastPos !== run.pos && U.lastPos != null);
    } else {
      const toF = colOf(this.m, run.pos) + 1.3;
      if (U.lastPos !== run.pos && U.lastPos != null && !U.planMode) {
        const fromF = this.v.f;
        this.tween(MO.t5, (e) => { self.v.f = fromF + (toF - fromF) * e; self.sweep.r = e * 900; self.sweep.k = 0.6 * Math.sin(Math.PI * e); }, () => {
          self.sweep.k = 0; const el = self.nodeEls[run.pos]; if (el) anim(el.inn, [{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: MO.t2, easing: EASE4.impact });
          self.hereEls.forEach((t, i) => anim(t, [{ transform: 'translateY(-26px)', opacity: 0.2, offset: 0 }], { duration: MO.t3, delay: i * MO.stagger, easing: EASE4.impact }));
        }, easeEnter, true);
      } else { if (!U.planMode) this.v.f = toF; if (U.lastPos == null) this.appear(); }
    }
    if (U.moved && U.moved.length) { this.toast(U.moved[0]); U.moved = []; }
    U.lastPos = run.pos;
    U.lastSonar = !!(run.dial && run.dial.sonar);
    if (U.planMode && isLan(this.A) && !run.plans.p2.length) setTimeout(() => { if (self.alive && U.planMode && !run.plans.p2.length) self.partnerPlan(); }, 1400);
  }

  /* ============================================================================
   * 星环拨转 v2 · 同心天球星盘（1–3 幕推进视图）
   * ============================================================================ */
  initDialState() {
    const run = this.run, posCol = colOf(this.m, run.pos);
    const cols = Array.from({ length: DIAL_RINGS }, (_, r) => (posCol + r + 1 <= this.m.cols ? posCol + r + 1 : null));
    const committedSteps = cols.map((c) => (c ? ((run.dial.rot && run.dial.rot[c]) || 0) : 0));
    this.dial = {
      posCol, cols, committedSteps,
      pendingSteps: committedSteps.slice(),
      visualAngles: committedSteps.map((s) => s * 60),
      isDragging: false, animRafId: null, hoverId: null, legendType: null,
    };
    this.dialRecs = dialRecommendAll(run, team(run), this.m);
    if (this.U.chip && !this.dialRecs[this.U.chip]) this.U.chip = null;
    this._previewCache = { key: '', kids: null };
  }
  stopDialAnim() {
    if (this.dial && this.dial.animRafId !== null) {
      const win = this.root.ownerDocument.defaultView;
      win.cancelAnimationFrame(this.dial.animRafId);
      this.dial.animRafId = null;
    }
  }
  hasPendingDial() {
    if (!this.dial) return false;
    return this.dial.cols.some((c, i) => c && netStepDiff(this.dial.committedSteps[i], this.dial.pendingSteps[i]) > 0);
  }
  pendingDeltasFrom(steps) {
    const out = {};
    if (!this.dial) return out;
    for (let i = 0; i < DIAL_RINGS; i++) {
      const c = this.dial.cols[i];
      if (!c) continue;
      const d = steps[i] - this.dial.committedSteps[i];
      if (netStepDiff(0, d) > 0) out[c] = d;
    }
    return out;
  }
  pendingCost() {
    if (!this.dial) return 0;
    return dialCost(this.run.dial, this.pendingDeltasFrom(this.dial.pendingSteps));
  }
  liveSteps() {
    return Array.from({ length: DIAL_RINGS }, (_, i) => Math.round(this.dial.visualAngles[i] / 60));
  }
  dialForSteps(steps) {
    const rot = Object.assign({}, (this.run.dial && this.run.dial.rot) || {});
    for (let i = 0; i < DIAL_RINGS; i++) {
      const c = this.dial.cols[i];
      if (!c) continue;
      const v = mod(steps[i], 6);
      if (v === 0) delete rot[c]; else rot[c] = v;
    }
    return { charges: this.run.dial.charges, maxCharges: this.run.dial.maxCharges, rot, sonar: this.run.dial.sonar };
  }
  previewKidsFor(steps) {
    const key = steps.map((s) => mod(s, 6)).join(',');
    if (this._previewCache.key === key && this._previewCache.kids) return this._previewCache.kids;
    const changed = [];
    for (let i = 0; i < DIAL_RINGS; i++) {
      const c = this.dial.cols[i];
      if (c && mod(steps[i], 6) !== mod(this.dial.committedSteps[i], 6)) changed.push(c);
    }
    const kids = changed.length
      ? recomputeKids(this.m, this.dialForSteps(steps), this.run.pos, changed)
      : this.m.kids;
    this._previewCache = { key, kids };
    return kids;
  }
  dialNodeRing(k) {
    if (k === this.run.pos) return 0;
    if (k === 'B') return DIAL_RINGS + 1;
    const c = colOf(this.m, k);
    const idx = this.dial.cols.indexOf(c);
    return idx >= 0 ? idx + 1 : -1;
  }
  isDialNodeFogged(k) {
    if (!this.ar.dark || (this.run.dial && this.run.dial.sonar)) return false;
    const ring = this.dialNodeRing(k);
    if (ring !== DIAL_RINGS) return false;
    const c = colOf(this.m, k);
    if (this.ar.fixed && (this.ar.fixed[c] === 'T' || this.ar.fixed[c] === 'C')) return false;
    return true;
  }
  dialNodeVisualXY(k) {
    if (k === 'B') return { x: A_CX, y: A_CY };
    if (k === this.run.pos) {
      const deg = this.dial.posCol === 0 ? 180 : angleOfNode(this.m, this.run.dial, k);
      return polarToXY(A_CX, A_CY, A_R[0], deg);
    }
    const ring = this.dialNodeRing(k);
    if (ring < 1 || ring > DIAL_RINGS) return { x: A_CX, y: A_CY };
    const c = colOf(this.m, k), baseDeg = angleOfSlot(c, laneOf(k)) + this.dial.visualAngles[ring - 1];
    return polarToXY(A_CX, A_CY, A_R[ring], baseDeg);
  }
  dialNodeCommittedXY(k) {
    if (k === 'B') return { x: A_CX, y: A_CY };
    if (k === this.run.pos) {
      const deg = this.dial.posCol === 0 ? 180 : angleOfNode(this.m, this.run.dial, k);
      return polarToXY(A_CX, A_CY, A_R[0], deg);
    }
    const ring = this.dialNodeRing(k);
    if (ring < 1 || ring > DIAL_RINGS) return { x: A_CX, y: A_CY };
    return polarToXY(A_CX, A_CY, A_R[ring], angleOfNode(this.m, this.run.dial, k));
  }

  mountDial(playLandPop) {
    if (!this.dialSvg || !this.dial) return;
    this.buildAstrolabe();
    this.bindDialEvents();
    this.applyDialTransforms();
    this.renderDialEdges();
    this.updateDialNodes(false);
    this.updateDialStandee(playLandPop);
    this.updateDialChrome();
    this.renderDialLegend();
    this.renderDialRecs();
    this.drawPins();
    if (this.run.dial && this.run.dial.sonar && this.U.lastSonar === false) {
      const w = this.dialSvg.querySelector('#dial-sonar-wave');
      if (w) { w.classList.remove('sonar-wave-play'); void w.offsetWidth; w.classList.add('sonar-wave-play'); }
    }
  }

  buildAstrolabe() {
    const act = actOf(this.run), dm = DIAL_ACT_META[act] || DIAL_ACT_META[1];
    const m = this.m, pos = this.run.pos;
    const radTextArc = arcLinePath(A_CX, A_CY, 372, 22, 128, 1);
    const eclTextArc = arcLinePath(A_CX, A_CY, 380, 304, 200, 0);

    let outerTicks = '';
    for (let i = 0; i < 72; i++) {
      const deg = i * 5, major = i % 6 === 0;
      const p1 = polarToXY(A_CX, A_CY, major ? 332 : 337, deg), p2 = polarToXY(A_CX, A_CY, 344, deg);
      outerTicks += `<line class="${major ? 'dial-tick-maj' : 'dial-tick-min'}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`;
    }
    const radWedge = arcWedgePath(A_CX, A_CY, 58, 342, 15, 135);
    const eclWedge = arcWedgePath(A_CX, A_CY, 58, 342, 195, 315);
    const radRim = arcLinePath(A_CX, A_CY, 342, 16, 134, 1);
    const eclRim = arcLinePath(A_CX, A_CY, 342, 196, 314, 1);

    const nodeSvg = (k, rad, showLbl) => {
      const t = m.type[k], icKey = ICON[t] || 'n-unknown';
      const spkR = rad + 8, spkW = +(spkR * 0.24).toFixed(1);
      const starPath = `M0 ${-spkR}L${spkW} ${-spkW}L${spkR} 0L${spkW} ${spkW}L0 ${spkR}L${-spkW} ${spkW}L${-spkR} 0L${-spkW} ${-spkW}Z`;
      const icoSize = Math.round(rad * 1.15), half = icoSize / 2, sc = (icoSize / 24).toFixed(3);
      const lbl = showLbl ? `<text class="node-lbl" x="0" y="${rad + 14}" text-anchor="middle">${esc((NODE_INFO[t] || [''])[0])}</text>` : '';
      return `<circle class="hit" r="${rad + 11}"/><g class="node-body"><path class="reach-spk" d="${starPath}"/><circle class="goal goal1" r="${rad + 7}"/><circle class="goal goal2" r="${rad + 10}"/><circle class="sel-ring" r="${rad + 5}"/><circle class="node-disc" r="${rad}"/><circle class="stamp" r="${rad}"/><circle class="zone-rim" r="${rad + 1.5}"/><circle class="fog-dot" r="5" opacity="0"/><g class="ico" transform="translate(${-half},${-half})"><g class="si" data-s="${icoSize}" transform="scale(${sc})">${iinner(icKey)}</g></g></g><g class="dial-rec-step" transform="translate(${Math.round(rad * 0.72)},${Math.round(-rad * 0.72)})"><circle r="8.5"/><text y="3.5" text-anchor="middle"></text></g>${lbl}`;
    };

    const ringNames = ['外环', '次环', '中环', '内环'];
    let ringsMarkup = '';
    [1, 2, 3, 4].forEach((r) => {
      const rad = A_R[r], col = this.dial.cols[r - 1];
      let ringTicks = '';
      for (let i = 0; i < 24; i++) {
        const deg = i * 15, p1 = polarToXY(A_CX, A_CY, rad - 4, deg), p2 = polarToXY(A_CX, A_CY, rad + 4, deg);
        ringTicks += `<line class="${i % 4 === 0 ? 'dial-ring-tick-maj' : 'dial-ring-tick-min'}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`;
      }
      let tagHtml = '', nodesHtml = '';
      if (col) {
        const tagDeg = col % 2 === 0 ? 30 : 0, tagP = polarToXY(A_CX, A_CY, rad, tagDeg);
        tagHtml = `<g class="dial-ring-tag" transform="translate(${tagP.x},${tagP.y})" pointer-events="none"><g data-dial-counter="${r}"><rect x="-24" y="-9" width="48" height="18" rx="9"/><text y="4" text-anchor="middle">${ringNames[r - 1]} ${col}</text></g></g>`;
        const colNodes = m.nodes.filter((k) => colOf(m, k) === col);
        const nodeRad = r === 4 ? 17 : r === 3 ? 18 : 20;
        nodesHtml = colNodes.map((k) => {
          const baseDeg = angleOfSlot(col, laneOf(k)), p = polarToXY(A_CX, A_CY, rad, baseDeg);
          return `<g class="dial-sn is-${m.type[k]}" data-dial-node="${k}" data-ring="${r}" transform="translate(${p.x},${p.y})"><g data-dial-counter="${r}">${nodeSvg(k, nodeRad, true)}</g></g>`;
        }).join('');
      }
      ringsMarkup += `<g class="dial-ring-layer" data-ring="${r}"><circle class="dial-drag-hit${col ? '' : ' is-locked'}" data-drag-ring="${r}" cx="${A_CX}" cy="${A_CY}" r="${rad}"/><circle class="dial-track-hi" id="dial-track-hi-${r}" cx="${A_CX}" cy="${A_CY}" r="${rad}"/><g class="dial-rotor" id="dial-rotor-${r}"><circle class="dial-ring-track" cx="${A_CX}" cy="${A_CY}" r="${rad}"/><g pointer-events="none">${ringTicks}</g>${tagHtml}${nodesHtml}</g></g>`;
    });

    const startDeg = this.dial.posCol === 0 ? 180 : angleOfNode(m, this.run.dial, pos);
    const startPos = polarToXY(A_CX, A_CY, A_R[0], startDeg);
    const startLbl = pos === 'S' ? '着陆点' : `${(NODE_INFO[m.type[pos]] || ['当前'])[0]} · ${this.dial.posCol}层`;
    const sonarBadgePos = polarToXY(A_CX, A_CY, 386, 326), sonarEndPos = polarToXY(A_CX, A_CY, 148, 326);
    const bName = flow.bossName(this.run) || ACT_INFO[act].boss;

    const tokMarkup = (p, i) => {
      const P = this.run.P[p], img = PORTRAIT[P.ch] && PORTRAIT[P.ch].bust, name = flow.nameOf(this.run, p);
      const tx = i ? 14 : -14, ty = -24;
      const face = img ? `<image href="${img}" x="-15" y="-15" width="30" height="30" clip-path="url(#dial-clip-bust)" preserveAspectRatio="xMidYMid slice"/>` : `<text y="4.5" text-anchor="middle" style="font:var(--fw-title) 13px var(--font-title);fill:var(--pc);">${esc(name.slice(0, 1))}</text>`;
      return `<g id="dial-tok-${p}" class="ts-${p}" transform="translate(${tx},${ty})"><circle r="16" style="fill:var(--indigo);stroke:var(--space-0);stroke-width:2.2"/>${face}<circle r="14.5" style="fill:none;stroke:var(--pc);stroke-width:2.6"/></g>`;
    };

    this.dialSvg.innerHTML = `<defs>
      <linearGradient id="dial-g-brass" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" style="stop-color:var(--gold-bright)"/><stop offset="50%" style="stop-color:var(--gold)"/><stop offset="100%" style="stop-color:var(--gold-deep)"/></linearGradient>
      <radialGradient id="dial-g-rad" cx="50%" cy="50%" r="55%"><stop offset="0%" style="stop-color:var(--gold-bright);stop-opacity:0.03"/><stop offset="45%" style="stop-color:var(--gold-bright);stop-opacity:0.16"/><stop offset="100%" style="stop-color:var(--gold-bright);stop-opacity:0.07"/></radialGradient>
      <radialGradient id="dial-g-ecl" cx="50%" cy="50%" r="55%"><stop offset="0%" style="stop-color:var(--eclipse);stop-opacity:0.03"/><stop offset="45%" style="stop-color:var(--eclipse);stop-opacity:0.17"/><stop offset="100%" style="stop-color:var(--eclipse);stop-opacity:0.07"/></radialGradient>
      <radialGradient id="dial-g-worm" cx="50%" cy="50%" r="50%"><stop offset="0%" style="stop-color:var(--letterbox)"/><stop offset="58%" style="stop-color:var(--indigo)"/><stop offset="88%" style="stop-color:var(--indigo-2)"/><stop offset="100%" style="stop-color:var(--gold-bright);stop-opacity:0.32"/></radialGradient>
      <radialGradient id="dial-g-node" cx="35%" cy="30%" r="70%"><stop offset="0%" style="stop-color:var(--indigo-3)"/><stop offset="100%" style="stop-color:var(--indigo)"/></radialGradient>
      <clipPath id="dial-clip-bust" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>
      <path id="dial-arc-rad" d="${radTextArc}"/><path id="dial-arc-ecl" d="${eclTextArc}"/>
    </defs>
    <g class="dial-baseplate">
      <circle class="dial-base-disc" cx="${A_CX}" cy="${A_CY}" r="352"/>
      <circle class="dial-base-ring" cx="${A_CX}" cy="${A_CY}" r="344"/>
      <circle class="dial-base-div" cx="${A_CX}" cy="${A_CY}" r="257"/>
      <circle class="dial-base-div" cx="${A_CX}" cy="${A_CY}" r="195"/>
      <circle class="dial-base-div" cx="${A_CX}" cy="${A_CY}" r="133"/>
      ${outerTicks}
      <path d="${radWedge}" fill="url(#dial-g-rad)"/><path class="dial-sector-rim dial-rad-rim" d="${radRim}"/>
      <path d="${eclWedge}" fill="url(#dial-g-ecl)"/><path class="dial-sector-rim dial-ecl-rim" d="${eclRim}"/>
    </g>
    <g id="dial-edges-layer"></g>
    <circle id="dial-sonar-wave" class="dial-sonar-wave" cx="${A_CX}" cy="${A_CY}" r="150"/>
    <g id="dial-rings-root">${ringsMarkup}</g>
    <g id="dial-sector-labels">
      <path class="dial-sector-hit" data-sector="radiant" d="${arcLinePath(A_CX, A_CY, 366, 22, 128, 1)}" fill="none" stroke="transparent" stroke-width="34"/>
      <text class="dial-sector-hit dial-sector-lbl-rad" data-sector="radiant"><textPath href="#dial-arc-rad" startOffset="50%" text-anchor="middle">✦ ${esc(dm.radiantName)} ✦</textPath></text>
      <path class="dial-sector-hit" data-sector="eclipse" d="${arcLinePath(A_CX, A_CY, 370, 200, 304, 1)}" fill="none" stroke="transparent" stroke-width="34"/>
      <text class="dial-sector-hit dial-sector-lbl-ecl" data-sector="eclipse"><textPath href="#dial-arc-ecl" startOffset="50%" text-anchor="middle">☾ ${esc(dm.eclipseName)} ☾</textPath></text>
    </g>
    <g class="dial-sn is-${m.type[pos]}" data-dial-node="${pos}" data-ring="0" transform="translate(${startPos.x},${startPos.y})">
      ${nodeSvg(pos, 18, false)}
      <text class="node-lbl" y="31" text-anchor="middle">${esc(startLbl)}</text>
    </g>
    <g class="dial-sn is-B" data-dial-node="B" data-ring="5" transform="translate(${A_CX},${A_CY})">
      <circle class="hit" r="52"/>
      <g class="node-body">
        <circle r="46" fill="url(#dial-g-worm)" stroke="url(#dial-g-brass)" stroke-width="2.4"/>
        <circle r="39" fill="none" stroke="var(--porcelain)" stroke-opacity="0.34" stroke-width="1" stroke-dasharray="3 5"/>
        <circle class="reach-spk" r="50" fill="none" stroke="var(--gold-bright)" stroke-width="2.4" stroke-dasharray="8 6"/>
        <circle class="sel-ring" r="52"/>
        <g transform="translate(-16,-21)"><g class="si" data-s="32" style="color:var(--gold-bright)" transform="scale(1.333)">${iinner('n-boss')}</g></g>
        <text y="20" text-anchor="middle" style="font:var(--fw-title) 12px var(--font-title);fill:var(--porcelain-hi);letter-spacing:0.04em;">${esc((bName.split('·')[1] || bName).trim())}</text>
        <text y="33" text-anchor="middle" style="font:var(--fw-em) 10px var(--font-ui);fill:var(--gold-bright);">第 ${m.cols + 1} 层首领</text>
      </g>
    </g>
    ${act === 3 ? `<g id="dial-sonar-wrap">
      <line class="dial-sonar-line" x1="${sonarBadgePos.x}" y1="${sonarBadgePos.y}" x2="${sonarEndPos.x}" y2="${sonarEndPos.y}"/>
      <circle class="dial-sonar-dot" cx="${sonarEndPos.x}" cy="${sonarEndPos.y}" r="3.5"/>
      <g class="dial-badge-btn" id="dial-sonar-btn" data-act="dialSonar" transform="translate(${sonarBadgePos.x},${sonarBadgePos.y})">
        <rect class="db-bg" x="-74" y="-15" width="148" height="30" rx="15"/><text id="dial-sonar-lbl" y="4.5" text-anchor="middle">◎ 声呐探测 (−${DIAL_SONAR_COST}金)</text>
      </g>
    </g>` : ''}
    <g id="dial-leader-layer" pointer-events="none"></g>
    <g id="dial-standee-mover" class="dial-standee-mover"><g id="dial-standee-pop">${tokMarkup('p1', 0)}${tokMarkup('p2', 1)}<polygon points="0,-4 -5,-11 5,-11" style="fill:var(--porcelain-hi);stroke:var(--indigo);stroke-width:1.2"/></g></g>
    <g id="dial-pins"></g>`;
  }

  bindDialEvents() {
    const svg = this.dialSvg, self = this;
    svg.querySelectorAll('.dial-sn').forEach((el) => {
      const id = el.getAttribute('data-dial-node'), ring = Number(el.getAttribute('data-ring'));
      el.addEventListener('pointerover', (e) => {
        if (e.pointerType !== 'mouse' || (self.dial && self.dial.isDragging)) return;
        self.dial.hoverId = id;
        self.updateDialSelection();
        if (!self.U.sel) self.showDialTip(id, false);
      });
      el.addEventListener('pointerout', (e) => {
        if (e.pointerType !== 'mouse' || (e.relatedTarget && el.contains(e.relatedTarget))) return;
        if (self.dial.hoverId === id) self.dial.hoverId = null;
        self.updateDialSelection();
        if (!self.U.sel) self.hideDialTip();
      });
      el.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        if (ring >= 1 && ring <= DIAL_RINGS && self.dial.cols[ring - 1]) {
          self.startDialDrag(ring, ev, id);
        }
      });
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (ring >= 1 && ring <= DIAL_RINGS && self.dial.cols[ring - 1]) return;
        self.onDialTap(id, ev.pointerType || 'mouse');
      });
    });

    svg.querySelectorAll('.dial-drag-hit').forEach((hit) => {
      const r = Number(hit.getAttribute('data-drag-ring'));
      hit.addEventListener('pointerenter', () => self.highlightDialTrack(r, true));
      hit.addEventListener('pointerleave', () => self.highlightDialTrack(r, false));
      hit.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !self.dial.cols[r - 1]) return;
        ev.preventDefault(); ev.stopPropagation();
        self.startDialDrag(r, ev, null);
      });
    });

    svg.querySelectorAll('.dial-sector-hit').forEach((el) => {
      const sector = el.getAttribute('data-sector');
      el.addEventListener('pointerenter', () => self.showSectorTip(sector));
      el.addEventListener('pointerleave', () => self.hideSectorTip());
      el.addEventListener('click', (ev) => { ev.stopPropagation(); self.showSectorTip(sector); });
    });

    svg.addEventListener('click', () => {
      self.U.sel = null;
      if (self.dial && self.dial.legendType) {
        self.dial.legendType = null;
        self.renderDialLegend();
        self.updateDialNodes(false);
      }
      self.updateDialSelection();
      self.hideDialTip();
      self.hideSectorTip();
      self.closeTeam();
    });
  }

  startDialDrag(ring, ev, fromNodeId) {
    if (!this.dial || !this.dial.cols[ring - 1] || this.busy || this.A.mapGo) return false;
    this.stopDialAnim();
    const win = this.root.ownerDocument.defaultView;
    const svg = this.dialSvg, vb = svg.viewBox.baseVal, rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
    const cxPx = rect.left + (rect.width - vb.width * scale) / 2 + A_CX * scale;
    const cyPx = rect.top + (rect.height - vb.height * scale) / 2 + A_CY * scale;

    const startX = ev.clientX, startY = ev.clientY;
    let lastAng = Math.atan2(startY - cyPx, startX - cxPx), accumDeg = 0, didDrag = false;
    const baseVisual = this.dial.visualAngles[ring - 1];
    const noCharge = (this.run.dial ? this.run.dial.charges : 0) <= 0 && !this.hasPendingDial();
    const self = this;

    const onMove = (mv) => {
      if (!self.alive) { cleanup(); return; }
      if (!(mv.buttons & 1)) { finish(mv); return; }
      const distPx = Math.hypot(mv.clientX - startX, mv.clientY - startY);
      if (!didDrag && distPx > 6) {
        didDrag = true;
        self.dial.isDragging = true;
        self.root.classList.add('is-dial-dragging');
        self.highlightDialTrack(ring, true);
        self.dial.hoverId = null;
        if (!self.U.sel) self.hideDialTip();
      }
      if (!didDrag) return;
      const curAng = Math.atan2(mv.clientY - cyPx, mv.clientX - cxPx);
      let step = (curAng - lastAng) * (180 / Math.PI);
      if (step > 180) step -= 360;
      if (step < -180) step += 360;
      lastAng = curAng; accumDeg += step;

      if (noCharge) {
        self.dial.visualAngles[ring - 1] = baseVisual + Math.max(-9, Math.min(9, accumDeg * 0.25));
        self.applyDialTransforms();
        self.renderDialEdges();
        return;
      }
      self.dial.visualAngles[ring - 1] = baseVisual + accumDeg;
      self.applyDialTransforms();
      self.renderDialEdges();
      self.updateDialNodes(false);
    };

    const cleanup = () => {
      win.removeEventListener('pointermove', onMove, true);
      win.removeEventListener('pointerup', finish, true);
      win.removeEventListener('pointercancel', finish, true);
      win.removeEventListener('blur', finish, true);
      self._dragCleanup = null;
    };

    const finish = (upEv) => {
      cleanup();
      if (!self.alive) return;
      if (!didDrag) {
        if (fromNodeId && upEv && upEv.type === 'pointerup') {
          self.onDialTap(fromNodeId, upEv.pointerType || 'mouse');
        }
        return;
      }
      self.dial.isDragging = false;
      self.root.classList.remove('is-dial-dragging');
      self.highlightDialTrack(ring, false);

      if (noCharge) {
        self.shakeDialEl('#dial-charge-pill');
        self.toast('校准充能已耗尽（击败精英战可补充）');
        self.animateDialTo(self.dial.committedSteps.map((s) => s * 60), 220);
        return;
      }
      self.dial.pendingSteps[ring - 1] = Math.round(self.dial.visualAngles[ring - 1] / 60);
      const snappedAngles = self.dial.pendingSteps.map((s) => s * 60);
      self.updateDialChrome();
      self.animateDialTo(snappedAngles, 240, () => {
        self.updateDialNodes(false);
        const activeId = self.U.sel || self.dial.hoverId;
        if (activeId) self.showDialTip(activeId, !!self.U.sel);
      });
    };

    this._dragCleanup = cleanup;
    win.addEventListener('pointermove', onMove, true);
    win.addEventListener('pointerup', finish, true);
    win.addEventListener('pointercancel', finish, true);
    win.addEventListener('blur', finish, true);
    return true;
  }

  applyDialTransforms() {
    if (!this.dial || !this.dialSvg) return;
    for (let r = 1; r <= DIAL_RINGS; r++) {
      const deg = this.dial.visualAngles[r - 1];
      const rotor = this.dialSvg.querySelector(`#dial-rotor-${r}`);
      if (rotor) rotor.setAttribute('transform', `rotate(${deg.toFixed(3)} ${A_CX} ${A_CY})`);
      this.dialSvg.querySelectorAll(`[data-dial-counter="${r}"]`).forEach((el) => {
        el.setAttribute('transform', `rotate(${(-deg).toFixed(3)})`);
      });
    }
  }

  animateDialTo(targetAngles, durationMs, onDone) {
    this.stopDialAnim();
    const startAngles = this.dial.visualAngles.slice();
    const deltas = targetAngles.map((t, i) => t - startAngles[i]);
    if (deltas.every((d) => Math.abs(d) < 0.05)) {
      this.dial.visualAngles = targetAngles.slice();
      this.applyDialTransforms(); this.renderDialEdges(); this.updateDialNodes(false);
      if (this.U.tipKey) this.placeDialTip(this.U.tipKey);
      if (onDone) onDone();
      return;
    }
    const win = this.root.ownerDocument.defaultView, t0 = win.performance.now(), self = this;
    const step = (now) => {
      if (!self.alive || !self.dial) { if (self.dial) self.dial.animRafId = null; return; }
      const raw = Math.min(1, (now - t0) / durationMs), k = easeEnter(raw);
      for (let i = 0; i < DIAL_RINGS; i++) self.dial.visualAngles[i] = startAngles[i] + deltas[i] * k;
      self.applyDialTransforms();
      self.renderDialEdges();
      self.updateDialNodes(true);
      if (self.U.tipKey) self.placeDialTip(self.U.tipKey);
      if (raw < 1) {
        self.dial.animRafId = win.requestAnimationFrame(step);
      } else {
        self.dial.animRafId = null;
        self.dial.visualAngles = targetAngles.slice();
        self.applyDialTransforms();
        self.renderDialEdges();
        self.updateDialNodes(false);
        if (self.U.tipKey) self.placeDialTip(self.U.tipKey);
        if (onDone) onDone();
      }
    };
    this.dial.animRafId = win.requestAnimationFrame(step);
  }

  renderDialEdges() {
    const layer = this.dialSvg && this.dialSvg.querySelector('#dial-edges-layer');
    if (!layer || !this.dial) return;
    const m = this.m, pos = this.run.pos, live = this.liveSteps(), tmpDial = this.dialForSteps(live);
    const posCol = colOf(m, pos);
    const curDeg = posCol === 0 ? 180 : angleOfNode(m, tmpDial, pos);
    let html = '';

    // 1. 纯角度邻近跃迁扇区弧（去蜘蛛网连线，只在前方下一环标注 ±65° 跃迁区间）
    if (this.dial.cols[0]) {
      const rNext = A_R[1];
      const wedge = arcWedgePath(A_CX, A_CY, Math.max(58, rNext - 30), Math.min(342, rNext + 30), curDeg - DIAL_HOP_DEG, curDeg + DIAL_HOP_DEG);
      html += `<path class="dial-hop-arc" d="${wedge}"/>`;
    }

    // 2. 选中推荐航线时，在盘面绘制一条贯穿当前可见环的简洁导航虚线（无蜘蛛网连线）
    const activeRec = this.U.chip && this.dialRecs ? this.dialRecs[this.U.chip] : null;
    if (activeRec && activeRec.path && activeRec.path.length) {
      const pts = [this.dialNodeVisualXY(pos)];
      for (const k of activeRec.path) {
        const rg = this.dialNodeRing(k);
        if (rg >= 1 && rg <= DIAL_RINGS + 1) pts.push(this.dialNodeVisualXY(k));
        if (rg >= DIAL_RINGS) break;
      }
      if (pts.length >= 2) {
        const dStr = pts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
        html += `<path class="dial-rec-path-case" d="${dStr}"/><path class="dial-rec-path" d="${dStr}"/>`;
      }
    }

    // 3. 悬停某个当前可跃迁星点时，仅画一条轻盈短引弧指示跳转目标
    const hov = this.dial.hoverId || this.U.sel;
    if (hov && hov !== pos) {
      const reach = dialReachSet(this.run, tmpDial);
      if (reach.includes(hov)) {
        const p1 = this.dialNodeVisualXY(pos), p2 = this.dialNodeVisualXY(hov);
        html += `<line class="dial-hover-hop" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`;
      }
    }
    layer.innerHTML = html;
  }

  updateDialNodes(isAnimating) {
    if (!this.dialSvg || !this.dial) return;
    const m = this.m, pos = this.run.pos, live = this.liveSteps();
    const pendingOrDrag = this.hasPendingDial() || this.dial.isDragging || isAnimating;
    const tmpDial = this.dialForSteps(live);
    const facingSet = new Set(dialFacingNodes(m, tmpDial, pos));
    const reachSet = new Set(dialReachSet(this.run, tmpDial));
    const lt = this.dial.legendType;
    const activeRec = this.U.chip && this.dialRecs ? this.dialRecs[this.U.chip] : null;
    const recStepMap = new Map();
    if (activeRec && activeRec.path) {
      activeRec.path.forEach((k, idx) => { recStepMap.set(k, idx + 1); });
    }
    const stage = this.root.querySelector('.dial-stage');
    if (stage) {
      stage.classList.toggle('has-legend-filter', !!lt);
      stage.classList.toggle('has-rec-filter', !!activeRec);
    }

    this.dialSvg.querySelectorAll('.dial-sn').forEach((el) => {
      const id = el.getAttribute('data-dial-node'), ring = Number(el.getAttribute('data-ring'));
      const isCur = id === pos;
      const inArc = reachSet.has(id);
      const isPrevReach = pendingOrDrag && inArc;
      const isReach = !pendingOrDrag && inArc;
      const isCapped = !isCur && facingSet.has(id) && !inArc;
      const fog = this.isDialNodeFogged(id);
      const effType = fog ? 'X' : m.type[id];
      const recStep = recStepMap.get(id) || 0;

      let zone = 'neutral';
      if (!fog && ring >= 1 && ring <= DIAL_RINGS) {
        const c = colOf(m, id);
        if (isAnimating || this.dial.isDragging) {
          zone = zoneByDeg(angleOfSlot(c, laneOf(id)) + this.dial.visualAngles[ring - 1]);
        } else {
          zone = zoneOf(m, tmpDial, id);
        }
      }
      el.classList.toggle('is-reach', isReach || isPrevReach);
      el.classList.toggle('is-preview-reach', isPrevReach);
      el.classList.toggle('is-capped', isCapped);
      el.classList.toggle('is-fog', fog);
      el.classList.toggle('in-radiant', zone === 'radiant' && !isCur);
      el.classList.toggle('in-eclipse', zone === 'eclipse' && !isCur);
      el.classList.toggle('is-ring-draggable', ring >= 1 && ring <= DIAL_RINGS && !!this.dial.cols[ring - 1]);
      el.classList.toggle('is-legend-hit', !!(lt && !fog && effType === lt));
      el.classList.toggle('is-rec-hit', recStep > 0 && ring >= 1);

      const stepBadge = el.querySelector('.dial-rec-step');
      if (stepBadge) {
        const txt = stepBadge.querySelector('text');
        if (txt) txt.textContent = recStep > 0 && ring >= 1 && ring <= DIAL_RINGS ? String(recStep) : '';
        stepBadge.style.display = recStep > 0 && ring >= 1 && ring <= DIAL_RINGS ? '' : 'none';
      }
      const fogDot = el.querySelector('.fog-dot');
      if (fogDot) fogDot.setAttribute('opacity', fog ? '0.88' : '0');
      const lbl = el.querySelector('.node-lbl');
      if (lbl && ring >= 1 && ring <= DIAL_RINGS) lbl.textContent = fog ? '暗域' : (NODE_INFO[m.type[id]] || [''])[0];
    });

    const sonarBtn = this.dialSvg.querySelector('#dial-sonar-btn');
    if (sonarBtn) {
      const used = !!(this.run.dial && this.run.dial.sonar), ok = canSonar(this.run);
      sonarBtn.classList.toggle('is-off', used || !ok);
      const lbl = this.dialSvg.querySelector('#dial-sonar-lbl');
      if (lbl) lbl.textContent = used ? '◎ 暗域已探明' : `◎ 声呐探测 (−${DIAL_SONAR_COST}金)`;
    }
    this.updateDialSelection();
  }

  toggleDialRec(k) {
    if (!this.dial || !this.dialRecs) return;
    this.U.chip = this.U.chip === k ? null : k;
    this.renderDialRecs();
    this.renderDialEdges();
    this.updateDialNodes(false);
  }
  applyRecRotations() {
    if (!this.dial || !this.dialRecs || !this.U.chip) return;
    const r = this.dialRecs[this.U.chip];
    if (!r || !r.plan) return;
    const charges = this.run.dial ? this.run.dial.charges : 0;
    if (r.plan.visCost <= 0) {
      this.toast('当前航线在前 4 个可见环内无需拨转，直接沿着标数字的星点前进即可');
      return;
    }
    if (r.plan.visCost > charges) {
      this.shakeDialEl('#dial-charge-pill');
      this.toast(`校准充能不足（需 ${r.plan.visCost} 次，当前仅余 ${charges} 次）`);
      return;
    }
    this.dial.pendingSteps = this.dial.cols.map((col, idx) => (
      col ? this.dial.committedSteps[idx] + (r.plan.visDeltas[col] || 0) : 0
    ));
    this.updateDialChrome();
    const self = this;
    this.animateDialTo(this.dial.pendingSteps.map((s) => s * 60), 260, () => {
      self.updateDialNodes(false);
      self.toast('已按推荐航线预拨可见星环，点下方「确定拨转」即可锁定');
    });
  }
  renderDialRecs() {
    const el = this.root.querySelector('#dial-rec-panel');
    if (!el || !this.dial || !this.dialRecs) return;
    const T = team(this.run), sug = PL.suggest(T), charges = this.run.dial ? this.run.dial.charges : 0;
    const act = actOf(this.run), cur = this.U.chip;
    const sugLabel = REC_NAME[sug.k] || sug.k;

    const btnsHtml = PL.CATS.map((c) => {
      const r = this.dialRecs[c.k];
      if (!r) return '';
      const nm = REC_NAME[c.k] || c.n;
      const vc = r.plan.visCost;
      const short = vc > charges;
      const badge = vc === 0 ? '0 拨' : `拨 ${vc} 次`;
      const stat = recSummary(r.counts, c.lead, true);
      const warn = r.sim.warn ? '<em class="warn">危</em>' : '';
      return `<button type="button" class="dial-rec-btn${cur === c.k ? ' is-on' : ''}${sug.k === c.k ? ' is-sug' : ''}${short ? ' is-short' : ''}" data-act="dialRec" data-arg="${c.k}" title="${esc(c.why)}">`
        + `<div class="drb-top"><span class="drb-ic">${isvg(c.ic, { size: 16 })}</span><b>${esc(nm)}${sug.k === c.k ? '<i class="sug-dot" title="适合现在"></i>' : ''}</b><span class="dial-rec-cost${vc === 0 ? ' is-free' : ''}${short ? ' is-short' : ''}">${badge}</span></div>`
        + `<div class="drb-sub"><span>${esc(stat)}</span>${warn}</div></button>`;
    }).join('');

    let detailHtml = '';
    if (cur && this.dialRecs[cur]) {
      const r = this.dialRecs[cur], p = r.plan, rem = this.m.cols - this.dial.posCol;
      const sumAll = recSummary(r.counts, r.cat.lead, false);
      const hpPct = Math.round(r.sim.minPct * 100);
      const visText = p.visCost === 0
        ? '可见 4 环无需拨转'
        : `可见 4 环需拨 <b>${p.visCost}</b> 次（${esc(p.visDesc.join(' · '))}）`;
      const totText = rem > DIAL_RINGS ? ` · 余下 ${rem} 层全幕共需 <b>${p.totalCost}</b> 次` : '';
      const chgNote = p.visCost === 0
        ? `当前校准 ${charges} 次，可沿标号 1→4 直接前行`
        : p.visCost <= charges
          ? `当前余 ${charges} 次校准足够，可点击下方按钮预拨`
          : `还差 <b>${p.visCost - charges}</b> 次校准（击败精英 +1）`;
      const canApply = p.visCost > 0 && p.visCost <= charges;
      detailHtml = `<div class="dial-rec-detail">`
        + `<div class="drd-sum"><span>全幕航线：<b>${esc(sumAll)}</b></span><em>最低血量约 ${hpPct}%${r.sim.warn ? '（紧）' : ''}</em></div>`
        + `<div class="drd-cost">${visText}${totText}</div>`
        + `<div class="drd-chg">${chgNote}</div>`
        + `<div class="drd-acts">${p.visCost > 0 ? `<button type="button" class="dial-rec-apply${canApply ? '' : ' is-off'}" data-act="dialApplyRec">一键预拨可见环（−${p.visCost}）</button>` : ''}<button type="button" class="dial-rec-clear" data-act="dialRec" data-arg="${cur}">取消高亮</button></div>`
        + `</div>`;
    } else {
      detailHtml = `<div class="dial-rec-detail is-idle">点选上方任一航线，在星盘标出前 4 环推荐节点并显示所需拨环次数（按现状建议「<b>${esc(sugLabel)}</b>」，${esc(sug.why)}）。</div>`;
    }

    el.innerHTML = `<div class="dial-rec-h"><span>全幕推荐航线</span><small>建议：${esc(sugLabel)}</small></div>`
      + `<div class="dial-rec-grid">${btnsHtml}</div>${detailHtml}`;
  }

  toggleLegend(t) {
    if (!this.dial) return;
    this.dial.legendType = this.dial.legendType === t ? null : t;
    this.renderDialLegend();
    this.updateDialNodes(false);
  }
  renderDialLegend() {
    const el = this.root.querySelector('#dial-legend');
    if (!el || !this.dial) return;
    const m = this.m, counts = {};
    const visNodes = new Set(['B']);
    for (let i = 0; i < DIAL_RINGS; i++) {
      const c = this.dial.cols[i];
      if (c) m.nodes.filter((k) => colOf(m, k) === c).forEach((k) => visNodes.add(k));
    }
    for (const k of visNodes) {
      if (this.isDialNodeFogged(k)) continue;
      const t = m.type[k];
      counts[t] = (counts[t] || 0) + 1;
    }
    const order = ['F', 'E', 'S', 'Q', 'C', 'D', 'T', 'B'];
    if (counts.V) order.splice(2, 0, 'V');
    const cur = this.dial.legendType;
    const eCnt = actNodeCount(this.run, 'E'), cCnt = actNodeCount(this.run, 'C');
    el.innerHTML = `<div class="dial-leg-h"><span>星点图例</span><small>${cur ? '再点取消' : '点击高亮'}</small></div>`
      + `<div class="dial-act-caps" title="每幕数量上限（含门前必经补给站）"><span>精英 <b>${eCnt}/${DIAL_ELITE_CAP}</b></span><span>·</span><span>补给 <b>${cCnt}/${DIAL_CAMP_CAP}</b></span></div>`
      + order.map((t) => {
        const cnt = counts[t] || 0, nm = (NODE_INFO[t] || [''])[0];
        return `<button type="button" class="dial-leg-btn is-${t}${cur === t ? ' is-on' : ''}${cnt === 0 ? ' is-empty' : ''}" data-act="dialLegend" data-arg="${t}" title="${esc((NODE_INFO[t] || ['', ''])[1])}">`
          + `<span class="dial-leg-ic">${ICON[t] ? isvg(ICON[t], { size: 20 }) : ''}</span>`
          + `<span class="dial-leg-nm">${esc(nm)}</span>`
          + `<span class="dial-leg-cnt">${cnt}</span></button>`;
      }).join('');
  }

  updateDialSelection() {
    if (!this.dialSvg || !this.dial) return;
    const activeId = this.dial.hoverId || this.U.sel;
    this.dialSvg.querySelectorAll('.dial-sn').forEach((el) => {
      el.classList.toggle('is-sel', el.getAttribute('data-dial-node') === activeId);
    });
    if (!this.dial.isDragging) this.renderDialEdges();
  }

  updateDialStandee(playPop) {
    const mover = this.dialSvg && this.dialSvg.querySelector('#dial-standee-mover');
    if (!mover) return;
    const p = this.dialNodeVisualXY(this.run.pos);
    mover.setAttribute('transform', `translate(${p.x},${p.y})`);
    if (playPop) {
      const pop = this.dialSvg.querySelector('#dial-standee-pop');
      if (pop) { pop.classList.remove('dial-standee-land'); void pop.offsetWidth; pop.classList.add('dial-standee-land'); }
    }
  }

  highlightDialTrack(ring, on) {
    if (!this.dialSvg || !this.dial || !this.dial.cols[ring - 1]) return;
    const hi = this.dialSvg.querySelector(`#dial-track-hi-${ring}`);
    if (hi) hi.classList.toggle('is-lit', on);
  }

  updateDialChrome() {
    if (!this.dial) return;
    const cost = this.pendingCost(), charges = this.run.dial.charges, maxC = this.run.dial.maxCharges;
    const pipsEl = this.root.querySelector('#dial-pips'), numEl = this.root.querySelector('#dial-charge-num');
    if (pipsEl) {
      let html = '';
      for (let i = 0; i < maxC; i++) {
        const spent = i >= charges, pend = !spent && i >= Math.max(0, charges - cost);
        html += `<span class="dial-pip${spent ? ' is-off' : ''}${pend ? ' is-pend' : ''}"></span>`;
      }
      pipsEl.innerHTML = html;
    }
    if (numEl) numEl.textContent = cost > 0 ? `${charges} (−${cost})` : `${charges}/${maxC}`;

    for (let r = 1; r <= DIAL_RINGS; r++) {
      const pend = !!this.dial.cols[r - 1] && netStepDiff(this.dial.committedSteps[r - 1], this.dial.pendingSteps[r - 1]) > 0;
      const hi = this.dialSvg && this.dialSvg.querySelector(`#dial-track-hi-${r}`);
      if (hi) hi.classList.toggle('is-pending', pend);
    }

    const dock = this.root.querySelector('#dial-confirm-dock');
    if (dock) {
      const hasPend = this.hasPendingDial();
      dock.classList.toggle('is-on', hasPend);
      if (hasPend) {
        const names = ['外环', '次环', '中环', '内环'], parts = [];
        for (let i = 0; i < DIAL_RINGS; i++) {
          if (!this.dial.cols[i]) continue;
          const dMod = mod(this.dial.pendingSteps[i] - this.dial.committedSteps[i], 6);
          if (dMod === 0) continue;
          parts.push(dMod <= 3 ? `${names[i]} 顺转 ${dMod} 格` : `${names[i]} 逆转 ${6 - dMod} 格`);
        }
        const canPay = cost <= charges;
        const txtEl = this.root.querySelector('#dial-cd-text'), costEl = this.root.querySelector('#dial-cd-cost'), okBtn = this.root.querySelector('#dial-cd-ok');
        if (txtEl) txtEl.textContent = parts.join(' · ') || '已回原位';
        if (costEl) { costEl.textContent = canPay ? `−${cost} 校准` : `需 ${cost} / 余 ${charges}`; costEl.classList.toggle('is-short', !canPay); }
        if (okBtn) { okBtn.classList.toggle('is-off', !canPay || cost === 0); okBtn.textContent = canPay ? '确定拨转' : '校准不足'; }
      }
    }

    const stepsEl = this.root.querySelector('#dial-steps'), logEl = this.root.querySelector('#dial-log');
    if (stepsEl) {
      const items = [
        { lbl: this.dial.posCol === 0 ? '着陆' : `${this.dial.posCol}层`, st: 'is-now' },
        ...this.dial.cols.map((c) => ({ lbl: c ? `${c}层` : '首领', st: '' })),
        { lbl: '虫洞门', st: '' },
      ];
      stepsEl.innerHTML = items.map((x, idx) => `<span class="dial-step ${x.st}"><i></i>${x.lbl}</span>${idx < items.length - 1 ? '<span class="dial-step-sep"></span>' : ''}`).join('');
    }
    if (logEl) {
      logEl.textContent = this.hasPendingDial()
        ? '预览星环落位生效中——点击下方「确定拨转」锁定，或点「复原」取消。'
        : `当前位于第 ${this.run.floor} 层（${regionAt(actOf(this.run), this.run.floor)}），可拨转前方星环或点击金色跃迁弧内的星点出发。`;
    }
  }

  onDialTap(k, pt) {
    if (this.busy || this.A.mapGo) return;
    if (k === this.run.pos) { this.toast('两人在这里'); return; }
    if (this.hasPendingDial()) {
      this.U.sel = k; this.updateDialSelection(); this.showDialTip(k, true);
      this.shakeDialEl('#dial-confirm-dock');
      this.toast('星盘尚有未确认拨转——请先点击下方「确定拨转」或「复原」再前进');
      return;
    }
    const facing = dialFacingNodes(this.m, this.run.dial, this.run.pos);
    const reach = dialReachSet(this.run);
    const reachable = reach.includes(k);
    if (pt === 'mouse' && reachable) { this.vote(k); return; }
    if (this.U.sel === k && reachable) { this.vote(k); return; }
    this.U.sel = k;
    this.updateDialSelection();
    this.showDialTip(k, true);
    if (facing.includes(k) && !reachable) {
      this.toast(dialCapReason(this.run, k) || '当前无法进入该星位');
    } else if (!reachable && this.dialNodeRing(k) === 1) {
      this.highlightDialTrack(1, true);
      setTimeout(() => { if (this.alive) this.highlightDialTrack(1, false); }, 600);
      this.toast('该星位不在前方跃迁弧——请按住「外环」拖动将其旋到你面前');
    }
  }

  showDialTip(k, pin) {
    const m = this.m, run = this.run, U = this.U, live = this.liveSteps(), tmpDial = this.dialForSteps(live);
    const pending = this.hasPendingDial() || (this.dial && this.dial.isDragging);
    const ring = this.dialNodeRing(k), fog = this.isDialNodeFogged(k), t = fog ? 'X' : m.type[k];
    const info = NODE_INFO[t] || ['', ''], col = colOf(m, k), phys = physOf(m, tmpDial, k);
    const zone = fog || ring < 1 || ring > DIAL_RINGS ? 'neutral' : zoneOf(m, tmpDial, k);
    const facingLive = dialFacingNodes(m, tmpDial, run.pos);
    const reachLive = dialReachSet(run, tmpDial);
    const inArc = reachLive.includes(k);
    const capWhy = !inArc && facingLive.includes(k) ? dialCapReason(run, k) : '';
    const isReach = !pending && inArc;
    const isPrevReach = pending && inArc;
    const reg = regionAt(actOf(run), col);
    const sub = fog ? `第 ${DIAL_RINGS} 环暗域 · 使用声呐探测或推进至附近揭晓`
      : k === 'B' ? `${reg} · ${flow.bossHint(run) || '本幕终点虫洞门'}`
      : `${reg} · 第 ${col} 层 · 第 ${phys + 1} 星位`;

    const dm = DIAL_ACT_META[actOf(run)] || DIAL_ACT_META[1];
    let tags = '';
    if (!fog && ring >= 1 && ring <= DIAL_RINGS) {
      if (zone === 'radiant') tags += `<span class="tg is-radiant">✦ ${esc(dm.radiantName.split('·')[0].trim())}</span>`;
      else if (zone === 'eclipse') tags += `<span class="tg is-eclipse">☾ ${esc(dm.eclipseName.split('·')[0].trim())}</span>`;
    }
    if (isReach) tags += `<span class="tg is-reach">● 可跃迁</span>`;
    else if (isPrevReach) tags += `<span class="tg is-preview">◈ 预拨后可达</span>`;
    else if (capWhy) tags += `<span class="tg is-cap">⊘ ${esc(capWhy)}</span>`;

    const mod = dialZoneMod(actOf(run), t, zone, ring);
    const modHtml = fog
      ? `<div class="dial-mod is-neutral"><b>暗域提示</b><span>发射声呐（−${DIAL_SONAR_COST} 金）后即可提前看清全部内环收益。</span></div>`
      : `<div class="dial-mod ${mod.cls}"><b>${esc(mod.title)}</b><span>${esc(mod.text)}</span></div>`;

    let btns = '';
    if (pin) {
      const rows = [];
      if (isReach) rows.push(`<button type="button" class="ui-b1" data-act="mapVote" data-arg="${k}">${isvg('vote', { size: 24 })}前往</button>`);
      else if (isPrevReach) rows.push(`<button type="button" class="ui-b1" data-act="dialOk">${isvg('check', { size: 24 })}先确定拨转</button>`);
      if (rows.length) btns = `<div class="t-row">${rows.join('')}</div>`;
    } else if (isReach) {
      btns = '<div class="t-row t-sub">点它就前往（触屏：点两下）</div>';
    }

    this.tip.innerHTML = `<div class="t-h">${ICON[t] ? isvg(ICON[t], { size: 24 }) : ''}<b id="rn-mapcap">${esc(k === 'B' ? `首领 · ${flow.bossName(run)}` : info[0])}</b></div>`
      + `<div class="t-sub">${esc(sub)}</div><div>${esc(info[1])}</div>${tags ? `<div class="t-tags">${tags}</div>` : ''}${modHtml}${btns}`;
    this.tip.className = `sm-tip is-dial-tip is-on${pin ? ' is-pin' : ''}${pending ? ' is-preview-tone' : ''}`;
    U.tipKey = k;
    this.placeDialTip(k);
    this.dangerBadges(t === 'E' && isReach);
  }
  placeDialTip(k) {
    const p = this.dialNodeVisualXY(k), leader = this.dialSvg && this.dialSvg.querySelector('#dial-leader-layer');
    const pw = this.tip.offsetWidth || 320, ph = this.tip.offsetHeight || 240;
    const putRight = p.x >= A_CX - 10;
    const stage = this.root.querySelector('.dial-stage');
    if (stage) {
      stage.classList.toggle('is-tip-right', putRight);
      stage.classList.toggle('is-tip-left', !putRight);
    }
    const left = clamp(putRight ? Math.max(p.x + 48, A_CX + 382) : Math.min(p.x - 48 - pw, A_CX - 382 - pw), 24, 1600 - pw - 24);
    const top = clamp(p.y - ph * 0.45, 86, 900 - ph - 96);
    this.tip.style.left = Math.round(left) + 'px';
    this.tip.style.top = Math.round(top) + 'px';
    if (leader) {
      const ax = putRight ? left : left + pw, ay = clamp(p.y, top + 24, top + ph - 24);
      const elbowX = putRight ? ax - 26 : ax + 26, dx = p.x - elbowX, dy = p.y - ay, L = Math.hypot(dx, dy) || 1;
      const rad = k === 'B' ? 50 : 22, nx = p.x - (dx / L) * rad, ny = p.y - (dy / L) * rad;
      const pts = `${ax.toFixed(1)},${ay.toFixed(1)} ${elbowX.toFixed(1)},${ay.toFixed(1)} ${nx.toFixed(1)},${ny.toFixed(1)}`;
      leader.innerHTML = `<polyline class="dial-leader-case" points="${pts}"/><polyline class="dial-leader-line" points="${pts}"/><polygon class="dial-leader-tip" points="${nx.toFixed(1)},${(ny - 4.5).toFixed(1)} ${(nx + 4.5).toFixed(1)},${ny.toFixed(1)} ${nx.toFixed(1)},${(ny + 4.5).toFixed(1)} ${(nx - 4.5).toFixed(1)},${ny.toFixed(1)}"/>`;
    }
  }
  hideDialTip() {
    this.tip.classList.remove('is-on', 'is-pin', 'is-dial-tip', 'is-preview-tone');
    const stage = this.root.querySelector('.dial-stage');
    if (stage) stage.classList.remove('is-tip-right', 'is-tip-left');
    this.U.tipKey = null;
    this.dangerBadges(false);
    const leader = this.dialSvg && this.dialSvg.querySelector('#dial-leader-layer');
    if (leader) leader.innerHTML = '';
  }

  showSectorTip(sector) {
    const tip = this.root.querySelector('#dial-sector-tip'); if (!tip) return;
    const dm = DIAL_ACT_META[actOf(this.run)] || DIAL_ACT_META[1], isRad = sector === 'radiant';
    tip.className = `dial-sector-tip is-on ${isRad ? 'is-radiant' : 'is-eclipse'}`;
    tip.innerHTML = `<b>${isRad ? '✦ ' + esc(dm.radiantName) : '☾ ' + esc(dm.eclipseName)}</b><span>${esc(isRad ? dm.radiantDesc : dm.eclipseDesc)}</span>`;
    const pt = polarToXY(A_CX, A_CY, 370, isRad ? 64 : 244);
    tip.style.left = Math.round(clamp(isRad ? pt.x + 14 : pt.x - 284, 20, 1600 - 290)) + 'px';
    tip.style.top = Math.round(clamp(pt.y - 24, 80, 780)) + 'px';
  }
  hideSectorTip() {
    const tip = this.root.querySelector('#dial-sector-tip');
    if (tip) tip.classList.remove('is-on');
  }

  shakeDialEl(sel) {
    const el = this.root.querySelector(sel);
    if (!el) return;
    el.classList.remove('is-dial-shake'); void el.offsetWidth; el.classList.add('is-dial-shake');
  }

  confirmDial() {
    if (!this.dial || !this.hasPendingDial()) return;
    const deltas = this.pendingDeltasFrom(this.dial.pendingSteps), cost = dialCost(this.run.dial, deltas);
    if (cost <= 0) return;
    if (cost > this.run.dial.charges) {
      this.shakeDialEl('#dial-charge-pill');
      this.toast(`校准充能不足（需要 ${cost} 点，仅余 ${this.run.dial.charges} 点）`);
      return;
    }
    this.A.cmd({ t: 'dial', pid: mePid(this.A), deltas });
  }
  cancelDial() {
    if (!this.dial || !this.hasPendingDial()) return;
    this.dial.pendingSteps = this.dial.committedSteps.slice();
    this.updateDialChrome();
    const self = this;
    this.animateDialTo(this.dial.committedSteps.map((s) => s * 60), 280, () => {
      if (self.U.tipKey) self.showDialTip(self.U.tipKey, !!self.U.sel);
      self.toast('已复原至上一次生效位置');
    });
  }
  fireSonar() {
    if (!this.run.dial || this.run.act !== 3) return;
    if (this.run.dial.sonar) { this.toast('暗域星点已全部探明'); return; }
    this.A.cmd({ t: 'dialSonar', pid: mePid(this.A) });
  }

  /* ============================================================================
   * 线性/总览视图（第 4 幕 & 星图总览 M）
   * ============================================================================ */
  appear() {
    const self = this, m = this.m;
    Object.keys(this.nodeEls).forEach((k) => anim(self.nodeEls[k].inn, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, delay: 160 + colOf(m, k) * MO.stagger, easing: EASE4.enter, fill: 'backwards' }));
    anim(this.gEdges, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t4, delay: 260, easing: EASE4.enter, fill: 'backwards' });
    this.tween(MO.t5, (e) => { self.sweep.r = e * 1500; self.sweep.k = Math.sin(Math.PI * e) * 0.8; }, () => { self.sweep.k = 0; }, (k) => k);
  }
  tween(ms, fn, done, ease, block) {
    const self = this, win = this.root.ownerDocument.defaultView, t0 = win.performance.now(), k0 = parseFloat(win.getComputedStyle(win.document.documentElement).getPropertyValue('--mo-k')) || 1;
    const dur = Math.max(1, ms * k0);
    if (block) this.busy = (this.busy || 0) + 1;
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
  scrollBy(df) { if (this.U.planMode || this.dialMode) return; this.v.f = clamp(this.v.f + df, 0.6, this.m.cols + 0.6); this.U.f = this.v.f; this.update(); }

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
  update() {
    const m = this.m, v = this.v, P = {};
    for (const k of Object.keys(this.nodeEls)) P[k] = project(m, k, v, this.run);
    this.P = P;
    for (const k of Object.keys(this.nodeEls)) {
      const p = P[k], el = this.nodeEls[k];
      const s = p.vis ? `translate(${r1(p.x)},${r1(p.y)}) scale(${Math.round(p.s * 100) / 100})` : 'hide';
      if (s !== el.last) {
        el.last = s;
        if (!p.vis) el.g.style.display = 'none';
        else {
          el.g.style.display = ''; el.g.setAttribute('transform', s);
          const hr = r1(el.hr / Math.max(p.s, 0.5)); if (hr !== el.lastHr) { el.hit.setAttribute('r', hr); el.lastHr = hr; }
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
      const o = posOv(m, c === 0 ? 'S' : c === m.cols + 1 ? 'B' : c + ',0', this.run), s = r1(o.x) + '|' + Math.round(e * 20);
      if (t._s === s) return; t._s = s;
      t.setAttribute('x', r1(o.x)); t.setAttribute('y', 720); t.style.opacity = Math.round(clamp((e - 0.6) / 0.4, 0, 1) * 75) / 100;
    });
    this.drawRoutes(); this.drawHover(); this.drawPins(); this.placeHere();
    if (this.U.tipKey && !this.dialMode) this.placeTip(this.U.tipKey);
    const gs = getGlobalStage();
    if (gs && gs.ok && gs.scene === 'astro') gs.setParams(this.sceneParams());
    this.U.f = this.v.f;
  }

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

  renderChips() {
    if (!this.chipEl) return;
    const sug = PL.suggest(team(this.run)).k, U = this.U;
    this.sug = sug;
    if (this.m && this.m.line) { this.chipEl.innerHTML = ''; return; }
    this.chipEl.innerHTML = PL.CATS.map((c) => {
      const r = this.recs[c.k], warn = r.sim.warn ? '<em class="warn">血线紧</em>' : '';
      return `<button type="button" class="sm-chip${U.chip === c.k ? ' is-on' : ''}${sug === c.k ? ' is-sug' : ''}" data-act="mapChip" data-arg="${c.k}" data-ts="mapChip" title="${esc(c.why)}${sug === c.k ? '｜适合现在' : ''}">`
        + `${isvg(c.ic, { size: 24 })}<span class="cn"><b>${c.n}${sug === c.k ? '<i class="sug" aria-label="适合现在"></i>' : ''}</b><small>${esc(r.chip)}${warn}</small></span></button>`;
    }).join('');
  }
  renderPanel() {
    if (!this.panelEl) return;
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
    flow.toMap(this.run);
    this.renderChips(); this.renderPanel(); this.paintState(); this.rebuildRoutes(true, a); this.renderBadges();
    this.toast(flow.nameOf(this.run, a) + '钉了一条：' + cn);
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
    this.U.active = who; this.renderPanel();
    if (this.U.tipKey) {
      if (this.dialMode) this.showDialTip(this.U.tipKey, !!this.U.sel);
      else this.showTip(this.U.tipKey, !!this.U.sel);
    }
  }
  pin(k) {
    const a = this.U.active, r = PL.pinToggle(this.m, this.run.pos, this.run.plans[a], k), name = flow.nameOf(this.run, a);
    if (r.how === 'none') { this.toastAt('从这里走不到', k); return; }
    if (netOn(this.A)) { this.U.sel = null; this.A.cmd({ t: 'plan', who: a, plan: r.plan }); return; }
    this.run.plans[a] = r.plan; this.U.sel = null; flow.toMap(this.run);
    this.renderPanel(); this.paintState(); this.rebuildRoutes(r.how !== 'remove' && r.how !== 'trim', a); this.renderBadges();
    if (this.dialMode) {
      this.hideDialTip(); this.renderDialEdges(); this.updateDialNodes(false);
    } else {
      this.hideTip();
    }
    this.toastAt({ extend: '接上' + name + '的计划', reroute: '改走经过这里的航线', trim: '计划截到这里', remove: '从计划里移除' }[r.how], k);
  }
  partnerPlan(k) {
    let pk = k || (this.sug !== 'loot' ? 'loot' : 'camp');
    if (pk === this.U.chip) pk = 'safe';
    this.run.plans.p2 = this.recs[pk].path.slice(); flow.toMap(this.run);
    this.paintState(); this.rebuildRoutes(true, 'p2'); this.renderBadges();
    this.toast('菲尔钉了一条：' + this.recs[pk].cat.n);
  }

  openPlan(on) {
    const U = this.U, self = this;
    if (on === U.planMode || this.busy) return;
    if (this.isDialAct) {
      this.stopDialAnim();
      if (this._dragCleanup) { this._dragCleanup(); this._dragCleanup = null; }
      if (this.dial) {
        this.dial.isDragging = false;
        this.dial.pendingSteps = this.dial.committedSteps.slice();
        this.dial.visualAngles = this.dial.committedSteps.map((s) => s * 60);
      }
      this.root.classList.remove('is-dial-dragging');
      this.hideDialTip(); this.hideSectorTip();
    }
    const from = this.v.plan, to = on ? 1 : 0;
    U.planMode = on; U.sel = null; this.hideTip();
    this.dialMode = this.isDialAct && !on;
    if (!on) U.chip = null;
    this.recs = PL.recommendAll(this.m, this.run.pos, team(this.run));
    this.renderChips(); this.renderPanel(); this.paintState(); this.rebuildRoutes(false);
    this.root.classList.toggle('is-plan', on);
    this.root.classList.toggle('is-dial', this.dialMode);
    if (this.dialMode) {
      this.v.plan = 0;
      this.mountDial(false);
      return;
    }
    if (on) {
      [...this.chipEl.children].forEach((b, i) => anim(b, [{ opacity: 0, transform: 'translateY(-16px)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 260 + i * MO.stagger, easing: EASE4.enter, fill: 'backwards' }));
      anim(this.panelEl, [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 300, easing: EASE4.enter, fill: 'backwards' });
    }
    this.tween(MO.t5, (e) => { self.v.plan = from + (to - from) * e; self.sweep.r = e * 1500; self.sweep.k = Math.sin(Math.PI * e); }, () => {
      self.v.plan = to; self.sweep.k = 0;
      if (on && isLan(self.A) && !self.run.plans.p2.length) setTimeout(() => { if (self.alive && U.planMode && !self.run.plans.p2.length) self.partnerPlan(); }, 1400);
    }, (k) => k, true);
  }

  label(k) {
    const m = this.m, t = m.type[k];
    if (k === 'S') return '坠落点';
    if (k === 'B') return `首领 · ${flow.bossName(this.run) || ACT_INFO[actOf(this.run)].boss} · 第 ${m.cols + 1} 层${flow.bossHint(this.run) ? ' · ' + flow.bossHint(this.run) : ''}`;
    if (t === 'G') return `守关首领 · ${guardName(this.run)} · 第 ${colOf(m, k)} 层${guardHint(this.run) ? ' · ' + guardHint(this.run) : ''}`;
    const phys = this.run.dial ? physOf(m, this.run.dial, k) : laneOf(k);
    return `${(NODE_INFO[t] || [''])[0]} · 第 ${colOf(m, k)} 层 · 上数第 ${phys + 1} 道`;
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
  onTap(k, pt) {
    if (this.busy || this.A.mapGo) return;
    const U = this.U, run = this.run, mouse = pt === 'mouse';
    if (k === run.pos) { this.toastAt('两人在这里', k); return; }
    if (!U.planMode && this.P[k] && this.P[k].ico < 0.5) {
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
    const zone = this.isDialAct ? zoneOf(m, run.dial, k) : 'neutral';
    let tags = '';
    if (zone === 'radiant') tags += '<span class="tg is-radiant">✦ 星辉盛区</span>';
    else if (zone === 'eclipse') tags += '<span class="tg is-eclipse">☾ 星蚀暗区</span>';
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
  hideTip() { this.tip.classList.remove('is-on', 'is-pin', 'is-dial-tip', 'is-preview-tone'); this.U.tipKey = null; this.hoverRoute = null; this.drawHover(); this.dangerBadges(false); }

  vote(k) {
    const A = this.A, run = this.run, self = this;
    const reachList = this.dialMode ? dialReachSet(run) : (this.m.kids[run.pos] || []);
    if (this.busy || A.mapGo || !reachList.includes(k)) return;
    if (this.dialMode && this.hasPendingDial()) {
      this.shakeDialEl('#dial-confirm-dock');
      this.toast('星盘尚有未确认拨转——请先确定拨转或复原');
      return;
    }
    this.U.sel = null;
    if (this.dialMode) this.hideDialTip(); else this.hideTip();
    const pk = this.dialMode ? this.dialNodeVisualXY(k) : (this.P && this.P[k]);
    A.mapGate = pk ? { x: r1(pk.x), y: r1(pk.y) } : null;
    if (netOn(A)) { A.cmd({ t: 'vote', node: k }); return; }
    if (!isLan(A)) {
      A.mapGo = k; A.mapVotes = { p1: k, p2: k }; this.drawPins();
      const g = A.gen;
      setTimeout(() => { if (A.gen !== g || A.mapGo !== k) return; A.mapGo = null; A.mapVotes = null; A.cmd({ t: 'vote', pid: 'p1', node: k }); }, 450);
      return;
    }
    A.mapGo = k; A.mapVotes = { p1: k }; this.drawPins();
    const kids = reachList, p2n = run.plans.p2[0], other = p2n && kids.includes(p2n) ? p2n : Math.random() < 0.6 ? k : kids[Math.floor(Math.random() * kids.length)];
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
  buildHere() {
    const run = this.run, pos = run.pos, net = netOn(this.A), me = net ? this.A.net.pid : 'p1';
    const shop = this.m.type[pos] === 'D' && run.splitBy && run.splitBy[pos];
    const off = (p) => (shop ? (p === shop ? [-34, -7] : [34, 7]) : p === 'p1' ? [-18, 0] : [18, 0]);
    const tok = (p) => {
      const P = run.P[p], img = PORTRAIT[P.ch] && PORTRAIT[P.ch].bust, [x, y] = off(p), name = flow.nameOf(run, p);
      const face = img ? `<image href="${img}" x="-25" y="-25" width="50" height="50" clip-path="url(#sm-clip-bust)" preserveAspectRatio="xMidYMid slice"/>` : `<text class="tk-t" y="6">${esc(name.slice(0, 1))}</text>`;
      const chip = shop ? `<g class="tk-c" transform="translate(21,20)"><circle r="11"/><g class="si" data-s="16" transform="translate(-8,-8) scale(.667)">${iinner(p === shop ? 'n-shop' : 'n-camp')}</g></g>` : '';
      return `<g class="sm-tok ts-${p}" data-pid="${p}" transform="translate(${x},${y})"><g class="tk-in"><circle class="tk-b" r="29"/>${face}<circle class="tk-r" r="26"/>${chip}<title>${esc(name)}${shop ? (p === shop ? ' · 在商店' : ' · 在营地') : ' · 在这里'}</title></g></g>`;
    };
    const order = me === 'p1' ? ['p2', 'p1'] : ['p1', 'p2'];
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

    if (this.dialMode && this.dialSvg) {
      const dp = this.dialSvg.querySelector('#dial-pins');
      if (dp) {
        let dHtml = '';
        ['p1', 'p2'].forEach((p, i) => {
          const k = V[p]; if (!k) return;
          const pt = this.dialNodeVisualXY(k), ch = flow.nameOf(this.run, p).slice(0, 1);
          dHtml += `<g class="sm-pin ts-${p}" transform="translate(${r1(pt.x + (i ? 14 : -14))},${r1(pt.y - 38)})"><path class="pt" d="M-4,9L0,22L4,9Z"/><circle class="pb" r="13"/><text y="5">${esc(ch)}</text></g>`;
        });
        dp.innerHTML = dHtml;
      }
    }
  }
  toastAt(text, k) { const p = this.P && this.P[k]; if (p) this.toast(text, p.x, p.y + 44 * p.s + 8); else this.toast(text); }
  toast(text) { this.A.toast(text); }

  renderBadges() {
    const run = this.run;
    let html = '';
    ['p1', 'p2'].forEach((p, i) => {
      const P = run.P[p], C = 2 * Math.PI * 38, f = Math.max(0, Math.min(1, P.hp / P.maxHp)), x = i ? 1492 : 24, has = run.plans[p].length, name = charName(P.ch), mx = mixOf(P);
      html += `<button type="button" class="sm-badge ts-${p}${f < 0.4 ? ' is-low' : ''}${this.U.open === p ? ' is-open' : ''}" data-act="mapTeam" data-arg="${p}" data-team="${p}" style="left:${x}px;top:792px" title="${esc(name)}（点开看详情）">`
        + bustHTML(P.ch, name, 68, 'bd-av')
        + `<svg class="bd-ring" viewBox="0 0 84 84"><circle class="tr" cx="42" cy="42" r="38"/><circle class="hp" cx="42" cy="42" r="38" stroke-dasharray="${r1(C * f)} ${r1(C)}" transform="rotate(-90 42 42)"/><circle class="id" cx="42" cy="42" r="41.5"/></svg>`
        + `<span class="bd-pin ui-p3"><em>${p === 'p1' ? '1P' : '2P'}</em></span><span class="bd-hp">${P.hp} / ${P.maxHp}</span>${run.prioOn && run.prio === p ? `<span class="bd-prio" data-ts="prioStar" data-pid="${p}" title="优先星：下次撞车时${esc(name)}先选，选完交给搭档">${isvg('prio', { size: 20 })}</span>` : ''}</button>`;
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

const DEFS = `<defs>
<radialGradient id="sm-g-glow"><stop offset="0" style="stop-color:var(--indigo);stop-opacity:.62"/><stop offset=".5" style="stop-color:var(--indigo);stop-opacity:.38"/><stop offset="1" style="stop-color:var(--indigo);stop-opacity:0"/></radialGradient>
<radialGradient id="sm-g-glowE"><stop offset="0" style="stop-color:var(--indigo);stop-opacity:.66"/><stop offset=".45" style="stop-color:var(--indigo);stop-opacity:.4"/><stop offset=".7" style="stop-color:var(--debuff);stop-opacity:.20"/><stop offset="1" style="stop-color:var(--debuff);stop-opacity:0"/></radialGradient>
<radialGradient id="sm-g-gate"><stop offset="0" style="stop-color:var(--space-2);stop-opacity:.95"/><stop offset=".78" style="stop-color:var(--space-2);stop-opacity:.85"/><stop offset="1" style="stop-color:var(--space-2);stop-opacity:0"/></radialGradient>
<clipPath id="sm-clip-bust" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>
<linearGradient id="sm-g-ind"><stop offset="0" style="stop-color:var(--indigo-2)"/><stop offset="1" style="stop-color:var(--indigo)"/></linearGradient>
</defs>`;
