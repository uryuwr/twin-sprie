/* 主菜单 = 主页② 星盘仪（页面落地 v1，美术策划 2026-11-21；草图 doc/twin-spire/ui/页面重设计_v2「主页② 星盘仪」，制作人选 ②；角色露出"盘前 Q 版"为【暂定·待制作人确认】）。
 * 构图：星盘仪居左（盘心 660,470，外缘 r 360），标题与菜单在右栏，两位旅人（露缇亚 1P、菲尔 2P）站在左下角的织星台残片上仰望星盘。
 * 结构（由外到内）：盘冠 → 盘缘（白瓷厚边 + 两道描金 + 刻度 + 靛釉嵌片）→ 铭文带 → 内刻度环 → 底板（全局舞台 home 场景画的靛釉透镜）
 *   → 网环（偏心黄道环 + 七枚指星尖；两位主角的识别色星）→ 照准规（两片照准板，指向菜单刻度）→ 盘心。底板上画"归途"：四颗星球沿星径收向盘心，当前幕点亮。
 * 菜单（功能与旧主菜单一致）：继续旅程（无存档 = data-off，点了说原因）/ 新的旅程（→ 模式选择）/ 归途星图（→ 局外星图）/ 设置（覆盖层）。
 *   悬停 / 聚焦 / 键盘 ↑↓ = 照准规转过去（t4 · enter）+ 宝石点亮（t2 · impact）；回车 = 点当前项。
 * 背景：全局舞台 home 场景（深空 + 透镜 + 光晕 / 环境遮蔽 + 盘前浮台 + 星潮）；没有全局舞台（?render=legacy / 无 WebGL2）时 CSS 兜底一张深靛渐变。
 * 性能：SVG 全部静态，动的只有 <g> 的 transform（悬停时）；入场一次性 WAAPI；待机时 DOM 零写入（星潮只在舞台里画）。 */
import * as core from '../core/index.js';
import * as flow from '../run/flow.js';
import { loadLanSave, loadLanCopy } from '../net/app_net.js';
import { esc } from '../run/ui/widgets.js';
import { charName } from '../run/core_adapter.js';
import { getGlobalStage } from '../render/stage.js';
import { MO, EASE4 } from '../battle/shared.js';
import { codexSummary } from '../run/codex.js';
import { toggleFs, fsSupported } from '../ui/session_guard.js';   // 主菜单"全屏游玩"入口（进度保护批 2026-11-21）
import { homeSky } from './meta_screen.js';
import { enterHomeCast, leaveHomeCast, homeHover, homeLayout, spotOf, standOf, feetOf } from './home_actors.js';   // 局外外观：主页星空
import { logoTitleHTML, logoVariant } from './title_logo.js';   // 游戏名「星途」Logo（制作人 2026-11-21 定名；方案 a / b / c，localStorage ts.home.logo）

const r1 = (v) => Math.round(v * 10) / 10;
// 主页人物只用骨骼演员（home_actors.js）；旧的 Q 版静图占位已去掉（制作人：先闪出 4.4 头身静图再变成 3.3 头身演员）
const MENU0 = [
  { k: 'cont', t: '继续旅程', act: 'continue' },
  { k: 'new', t: '新的旅程', s: '单人双控 · 局域网建房 · 加入', act: 'go', arg: 'mode' },
  { k: 'frag', t: '归途星图', act: 'go', arg: 'meta' },
  { k: 'codex', t: '星录', act: 'go', arg: 'codex' },   // 角色信息与卡牌图鉴（src/menu/codex.js；星录岗 2026-11-21）
  { k: 'set', t: '设置', s: '显示 · 声音 · 操作', act: 'settings' },
];
let CX = 660, CY = 470, RO = 360, ANG = [-30, -15, 0, 15, 30];   // 五项：相邻 15°（r 404 处竖向约 97–105，菜单项高 88）；首项顶边 228 不碰标题（星途 Logo B 底约 212）
// 织星台碎片与两位的站位：home_actors.js 的 HOME_BASE（按演员实际包围盒排版，离星盘仪外圈 ≥ 24px；台面跟着人走）
function pol(r, a) { let t = a * Math.PI / 180; return [r1(CX + r * Math.cos(t)), r1(CY + r * Math.sin(t))]; }
function P(pt) { return pt[0] + ',' + pt[1]; }
function arcD(r, a0, a1, sweep) { let p = pol(r, a0), q = pol(r, a1), large = Math.abs(a1 - a0) > 180 ? 1 : 0; return 'M' + P(p) + 'A' + r + ',' + r + ' 0 ' + large + ' ' + (sweep == null ? 1 : sweep) + ' ' + P(q); }
function ring(r0, r1_) { return 'M' + (CX - r0) + ',' + CY + 'a' + r0 + ',' + r0 + ' 0 1 0 ' + (2 * r0) + ',0a' + r0 + ',' + r0 + ' 0 1 0 ' + (-2 * r0) + ',0Z' + 'M' + (CX - r1_) + ',' + CY + 'a' + r1_ + ',' + r1_ + ' 0 1 1 ' + (2 * r1_) + ',0a' + r1_ + ',' + r1_ + ' 0 1 1 ' + (-2 * r1_) + ',0Z'; }
function nearMenu(a) { for (let i = 0; i < ANG.length; i++) if (Math.abs(((a - ANG[i]) + 540) % 360 - 180) < 5.5) return true; return Math.abs(((a + 90) + 540) % 360 - 180) < 13; }
function sparkD(cx, cy, r) { let w = r * 0.28 * Math.SQRT1_2; return 'M' + r1(cx) + ',' + r1(cy - r) + 'L' + r1(cx + w) + ',' + r1(cy - w) + 'L' + r1(cx + r) + ',' + r1(cy) + 'L' + r1(cx + w) + ',' + r1(cy + w) + 'L' + r1(cx) + ',' + r1(cy + r) + 'L' + r1(cx - w) + ',' + r1(cy + w) + 'L' + r1(cx - r) + ',' + r1(cy) + 'L' + r1(cx - w) + ',' + r1(cy - w) + 'Z'; }
// Catmull-Rom → 三次贝塞尔（星径）
function smooth(pts) {
  let d = 'M' + P(pts[0]);
  for (let i = 0; i < pts.length - 1; i++) {
    let p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += 'C' + r1(p1[0] + (p2[0] - p0[0]) / 6) + ',' + r1(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + r1(p2[0] - (p3[0] - p1[0]) / 6) + ',' + r1(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + P(p2);
  }
  return d;
}


/** 星盘仪本体 SVG（静态）。act = 当前幕（底板星径点亮哪一颗）。 */
function dialSVG(act, MENU) {
let s = '', i, a, p, q;
// ---------- defs ----------
s += '<defs>' +
  '<linearGradient id="hv-g-porc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--porcelain-hi)"/><stop offset=".42" style="stop-color:var(--porcelain)"/><stop offset=".78" style="stop-color:var(--porcelain-2)"/><stop offset="1" style="stop-color:#cbc2b0"/></linearGradient>' +
  '<linearGradient id="hv-g-porcR" gradientUnits="userSpaceOnUse" x1="' + (CX - RO) + '" y1="' + (CY - RO) + '" x2="' + (CX + RO) + '" y2="' + (CY + RO) + '"><stop offset="0" style="stop-color:var(--porcelain-hi)"/><stop offset=".38" style="stop-color:var(--porcelain)"/><stop offset=".72" style="stop-color:var(--porcelain-2)"/><stop offset="1" style="stop-color:#c4baa6"/></linearGradient>' +
  '<linearGradient id="hv-g-porcA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--porcelain-hi)"/><stop offset=".55" style="stop-color:var(--porcelain)"/><stop offset="1" style="stop-color:#cfc6b4"/></linearGradient>' +
  '<linearGradient id="hv-g-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--gold-bright)"/><stop offset=".35" style="stop-color:var(--gold)"/><stop offset=".6" style="stop-color:var(--gold-bright)"/><stop offset="1" style="stop-color:var(--gold-deep)"/></linearGradient>' +
  '<linearGradient id="hv-g-ind" gradientUnits="userSpaceOnUse" x1="' + (CX - 318) + '" y1="' + (CY - 318) + '" x2="' + (CX + 318) + '" y2="' + (CY + 318) + '"><stop offset="0" style="stop-color:var(--indigo-3)"/><stop offset=".45" style="stop-color:var(--indigo-2)"/><stop offset="1" style="stop-color:var(--indigo)"/></linearGradient>' +
  '<radialGradient id="hv-g-cab" cx=".36" cy=".3" r=".75"><stop offset="0" style="stop-color:var(--indigo-3)"/><stop offset=".55" style="stop-color:var(--indigo-2)"/><stop offset="1" style="stop-color:var(--indigo)"/></radialGradient>' +
  '<radialGradient id="hv-g-hub" cx=".36" cy=".3"><stop offset="0" style="stop-color:var(--porcelain-hi)"/><stop offset=".7" style="stop-color:var(--porcelain)"/><stop offset="1" style="stop-color:var(--porcelain-2)"/></radialGradient>' +
  '<radialGradient id="hv-g-halo"><stop offset="0" style="stop-color:var(--gold-bright);stop-opacity:.55"/><stop offset="1" style="stop-color:var(--gold-bright);stop-opacity:0"/></radialGradient>' +
  '<radialGradient id="hv-g-p1"><stop offset="0" style="stop-color:var(--c-p1);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--c-p1);stop-opacity:0"/></radialGradient>' +
  '<radialGradient id="hv-g-p2"><stop offset="0" style="stop-color:var(--c-p2);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--c-p2);stop-opacity:0"/></radialGradient>' +
  '<path id="hv-ins-top" d="' + arcD(301, 198, 342, 1) + '"/><path id="hv-ins-bot" d="' + arcD(309, 160, 20, 0) + '"/>' +
  '</defs>';

// ---------- 底板：归途星径（四颗星球向盘心收拢；当前幕点亮）----------
let PL = [[205, 160, '翠澜星', '#7cb9d6'], [160, 228, '城邦星', '#b1958a'], [112, 300, '冰洋星', '#536672'], [56, 18, '织星者核心', '#d6ccaa']];
let pts = PL.map(function (x) { return pol(x[0], x[1]); }).concat([[CX, CY]]);
s += '<g class="hv-plate">';
s += '<path class="path0" d="' + smooth(pts) + '"/>';
PL.forEach(function (x, j) {
  let pp = pts[j], on = j + 1 === act;
  s += '<circle class="pl" cx="' + pp[0] + '" cy="' + pp[1] + '" r="' + (on ? 7.5 : 5.5) + '" style="fill:' + x[3] + '"/>' + (on ? '<circle class="plOn" cx="' + pp[0] + '" cy="' + pp[1] + '" r="12"/>' : '');
  if (on) s += '<text class="plab on" x="' + r1(pp[0]) + '" y="' + r1(pp[1] + 30) + '" text-anchor="middle">' + x[2] + '</text>';   // 只标当前幕（其余三颗在铭文带里有名字）
});
s += '</g>';

// ---------- 盘缘 + 铭文带（入场时整体旋入）----------
s += '<g class="rot ring-o">';
s += '<path class="porcR" fill-rule="evenodd" d="' + ring(RO, 318) + '"/>';
s += '<path class="spec" style="stroke-width:14;opacity:.22" d="' + arcD(346, 196, 252) + '"/>';      // 左上釉光（宽）
s += '<path class="spec" style="stroke-width:3.5;opacity:.9" d="' + arcD(352, 204, 244) + '"/>';      // 左上釉光（窄）
s += '<circle class="edge" cx="' + CX + '" cy="' + CY + '" r="' + RO + '"/><circle class="gilt" cx="' + CX + '" cy="' + CY + '" r="355"/><circle class="gilt1" cx="' + CX + '" cy="' + CY + '" r="322.5"/><circle class="edgeS" cx="' + CX + '" cy="' + CY + '" r="318"/>';
for (i = 0; i < 144; i++) {
  a = i * 2.5; if (nearMenu(a)) continue;
  let maj = i % 6 === 0, mid = i % 2 === 0;
  p = pol(maj ? 330 : mid ? 338 : 342, a); q = pol(maj ? 352 : 350, a);
  s += '<line class="tkd" style="stroke-width:' + (maj ? 1.5 : 1) + '" x1="' + p[0] + '" y1="' + p[1] + '" x2="' + q[0] + '" y2="' + q[1] + '"/>';
}
[90, 150, 210, 135, 225].forEach(function (ag) { let c = pol(339, ag); s += '<circle class="inl" cx="' + c[0] + '" cy="' + c[1] + '" r="6.5"/><path class="spk" d="' + sparkD(c[0], c[1], 4) + '"/>'; });
// 铭文带（靛釉嵌带 + 描金铭文）
s += '<path class="band" fill-rule="evenodd" d="' + ring(317, 290) + '"/><circle class="gilt1" cx="' + CX + '" cy="' + CY + '" r="290.5"/>';
s += '<text class="ins"><textPath href="#hv-ins-top" startOffset="50%" text-anchor="middle">观 星 庭 · 归 途 星 盘</textPath></text>';
s += '<text class="ins"><textPath href="#hv-ins-bot" startOffset="50%" text-anchor="middle">翠澜 ✦ 城邦 ✦ 冰洋 ✦ 织星者核心</textPath></text>';
[0, 180].forEach(function (ag) { let c = pol(303.5, ag); s += '<path class="spk" d="' + sparkD(c[0], c[1], 6) + '"/>'; });
s += '</g>';
// ---------- 内刻度环（反向旋入）----------
s += '<g class="rot ring-i"><circle class="tkb" style="fill:none" cx="' + CX + '" cy="' + CY + '" r="286"/>';
for (i = 0; i < 120; i++) { a = i * 3; p = pol(274, a); q = pol(i % 5 ? 280 : 285, a); s += '<line class="tkb" x1="' + p[0] + '" y1="' + p[1] + '" x2="' + q[0] + '" y2="' + q[1] + '"/>'; }
s += '</g>';

// ---------- 网环（偏心黄道环 + 指星尖 + 支撑 + 两位主角的星）：影子一份、本体一份，一起转 ----------
let RC = [CX + 28, CY - 20], RR = 194, LEAF = [8, 64, 116, 168, 214, 262, 318];
function reteBody(sh) {
  let o = '', cls = sh ? 'sh' : '';
  o += '<circle class="' + (cls || 'rete') + '" style="fill:none;stroke-width:' + (sh ? 3.2 : 2.2) + '" cx="' + RC[0] + '" cy="' + RC[1] + '" r="' + RR + '"/>';
  if (!sh) o += '<circle class="reteG" cx="' + RC[0] + '" cy="' + RC[1] + '" r="' + RR + '"/>';
  [90, 210, 330].forEach(function (ag) { let t = ag * Math.PI / 180, e = [r1(RC[0] + RR * Math.cos(t)), r1(RC[1] + RR * Math.sin(t))]; o += '<line class="' + (cls || 'strut') + '" style="stroke-width:' + (sh ? 2.4 : 1.4) + '" x1="' + CX + '" y1="' + CY + '" x2="' + e[0] + '" y2="' + e[1] + '"/>'; });
  LEAF.forEach(function (ag, j) {
    let t = ag * Math.PI / 180, ux = Math.cos(t), uy = Math.sin(t), nx = -uy, ny = ux, L = 30 + (j % 3) * 8;
    let b = [RC[0] + RR * ux, RC[1] + RR * uy], tip = [b[0] + ux * L, b[1] + uy * L];
    let bl = [b[0] + nx * 5, b[1] + ny * 5], br = [b[0] - nx * 5, b[1] - ny * 5];
    let c1 = [b[0] + ux * L * 0.5 + nx * 4, b[1] + uy * L * 0.5 + ny * 4], c2 = [b[0] + ux * L * 0.5 - nx * 4, b[1] + uy * L * 0.5 - ny * 4];
    o += '<path class="' + (cls || 'leaf') + '" d="M' + r1(bl[0]) + ',' + r1(bl[1]) + 'Q' + r1(c1[0]) + ',' + r1(c1[1]) + ' ' + r1(tip[0]) + ',' + r1(tip[1]) + 'Q' + r1(c2[0]) + ',' + r1(c2[1]) + ' ' + r1(br[0]) + ',' + r1(br[1]) + 'Z"/>';
    if (!sh) o += '<line class="leafL" x1="' + r1(b[0]) + '" y1="' + r1(b[1]) + '" x2="' + r1(b[0] + ux * L * 0.75) + '" y2="' + r1(b[1] + uy * L * 0.75) + '"/><circle class="spk" cx="' + r1(tip[0]) + '" cy="' + r1(tip[1]) + '" r="2.6"/>';
  });
  if (!sh) {
    o += '<circle class="orb" cx="' + CX + '" cy="' + CY + '" r="132"/>';
    let h1 = pol(132, 205), h2 = pol(132, 335);
    o += '<circle class="glo1" cx="' + h1[0] + '" cy="' + h1[1] + '" r="26"/><circle class="glo2" cx="' + h2[0] + '" cy="' + h2[1] + '" r="26"/>';
    o += '<path class="p1" d="' + sparkD(h1[0], h1[1], 12) + '"/><path class="p2" d="' + sparkD(h2[0], h2[1], 12) + '"/>';
  }
  return o;
}
s += '<g class="rot rete-in"><g transform="translate(4,5)"><g class="rot rete-r">' + reteBody(true) + '</g></g><g class="rot rete-r">' + reteBody(false) + '</g></g>';

// ---------- 菜单刻度：宝石（金托 + 靛釉）+ 引线 ----------
ANG.forEach(function (ag, j) {
  let c = pol(339, ag), l0 = pol(356, ag), l1 = pol(392, ag), m = MENU[j];
  s += '<g class="hv-jw" data-j="' + j + '"><line class="lead" x1="' + l0[0] + '" y1="' + l0[1] + '" x2="' + l1[0] + '" y2="' + l1[1] + '"/>' +
    '<circle class="jwHalo" cx="' + c[0] + '" cy="' + c[1] + '" r="26"/><circle class="jwB" cx="' + c[0] + '" cy="' + c[1] + '" r="13.5"/><circle class="jw" cx="' + c[0] + '" cy="' + c[1] + '" r="10.5"/>' +
    '<circle class="jwOn" cx="' + c[0] + '" cy="' + c[1] + '" r="5.5"/>' +
    (m.off ? '<path class="offArc" d="M' + r1(c[0] - 8) + ',' + r1(c[1] + 8) + 'Q' + r1(c[0] + 2) + ',' + r1(c[1] + 2) + ' ' + r1(c[0] + 8) + ',' + r1(c[1] - 8) + '"/>' : '') + '</g>';
});

// ---------- 照准规（两片照准板；影子一份）----------
function ali(sh) {
  let c = sh ? 'sh' : 'aliBar', o = '';
  o += '<path class="' + c + '" d="M' + (CX - 150) + ',' + (CY - 7) + 'L' + (CX - 40) + ',' + (CY - 9) + 'L' + (CX + 300) + ',' + (CY - 5) + 'L' + (CX + 326) + ',' + CY + 'L' + (CX + 300) + ',' + (CY + 5) + 'L' + (CX - 40) + ',' + (CY + 9) + 'L' + (CX - 150) + ',' + (CY + 7) + 'Z"/>';
  o += '<circle class="' + (sh ? 'sh' : 'vane') + '" cx="' + (CX - 150) + '" cy="' + CY + '" r="13"/>';
  [118, 262].forEach(function (x) { o += '<rect class="' + (sh ? 'sh' : 'vane') + '" x="' + (CX + x - 5) + '" y="' + (CY - 17) + '" width="10" height="34" rx="2"/>' + (sh ? '' : '<rect class="slot" x="' + (CX + x - 1.5) + '" y="' + (CY - 8) + '" width="3" height="16" rx="1"/>'); });
  if (!sh) o += '<line class="aliIn" x1="' + (CX + 40) + '" y1="' + CY + '" x2="' + (CX + 296) + '" y2="' + CY + '"/><circle class="slot" cx="' + (CX - 150) + '" cy="' + CY + '" r="4"/>';
  return o;
}
s += '<g class="rot ali-in"><g transform="translate(5,6)"><g class="rot ali-r">' + ali(true) + '</g></g><g class="rot ali-r">' + ali(false) + '</g></g>';
// ---------- 盘心 ----------
s += '<circle class="hub" cx="' + CX + '" cy="' + CY + '" r="30"/><circle class="gilt" cx="' + CX + '" cy="' + CY + '" r="22.5"/><circle class="hubI" cx="' + CX + '" cy="' + CY + '" r="14"/><path class="spk" d="' + sparkD(CX, CY, 10) + '"/><circle class="spec" style="stroke-width:3;opacity:.8" cx="' + (CX - 11) + '" cy="' + (CY - 12) + '" r="2"/>';
// ---------- 盘冠（拱座 + 吊环）----------
let ty = CY - RO + 6;
s += '<g class="hv-crown"><path class="porc" d="M' + (CX - 54) + ',' + ty + 'C' + (CX - 50) + ',' + (ty - 40) + ' ' + (CX - 22) + ',' + (ty - 58) + ' ' + CX + ',' + (ty - 60) + 'C' + (CX + 22) + ',' + (ty - 58) + ' ' + (CX + 50) + ',' + (ty - 40) + ' ' + (CX + 54) + ',' + ty + 'Z"/>' +
  '<path class="edge" d="M' + (CX - 54) + ',' + ty + 'C' + (CX - 50) + ',' + (ty - 40) + ' ' + (CX - 22) + ',' + (ty - 58) + ' ' + CX + ',' + (ty - 60) + 'C' + (CX + 22) + ',' + (ty - 58) + ' ' + (CX + 50) + ',' + (ty - 40) + ' ' + (CX + 54) + ',' + ty + '"/>' +
  '<path class="band" d="M' + (CX - 30) + ',' + (ty - 2) + 'C' + (CX - 28) + ',' + (ty - 26) + ' ' + (CX - 12) + ',' + (ty - 38) + ' ' + CX + ',' + (ty - 39) + 'C' + (CX + 12) + ',' + (ty - 38) + ' ' + (CX + 28) + ',' + (ty - 26) + ' ' + (CX + 30) + ',' + (ty - 2) + 'Z"/>' +
  '<path class="spk" d="' + sparkD(CX, ty - 18, 9) + '"/>' +
  '<circle class="edge" style="stroke:var(--porcelain);stroke-width:6" cx="' + CX + '" cy="' + (ty - 76) + '" r="13"/><circle class="gilt1" cx="' + CX + '" cy="' + (ty - 76) + '" r="13"/></g>';
// ---------- 星潮扫过盘缘时的一道亮（opacity 只在潮环经过时写）----------
s += '<circle class="tideRim" cx="' + CX + '" cy="' + CY + '" r="339"/>';

  return s;
}

function menuOf() {
  const sv = flow.loadSave(), rawLan = loadLanSave(), lanCopy = loadLanCopy(), mt = flow.loadMeta();
  const singleSv = sv && !sv.result ? sv : null;
  const lanSv = rawLan && rawLan.run && !rawLan.run.result ? rawLan : null;
  const saves = [singleSv && { k: 'single', r: singleSv }, lanSv && { k: 'lanHost', s: lanSv }, lanCopy && { k: 'lanCopy', s: lanCopy }].filter(Boolean);
  const names = (r) => `${charName(r.chars.p1)} + ${charName(r.chars.p2)}`;
  let contSub = '还没有存档', contOff = '还没有存档：开局后每一步都会自动存档';
  if (saves.length === 1) {
    contOff = null;
    if (singleSv) contSub = `第 ${singleSv.act || 1} 幕 第 ${singleSv.floor} 层 · ${names(singleSv)}`;
    else if (lanSv) contSub = `局域网 · 第 ${lanSv.run.act || 1} 幕 第 ${lanSv.run.floor} 层 · ${names(lanSv.run)}`;
    else contSub = `局域网(2P) · 房间 ${lanCopy.code || '----'} · 第 ${lanCopy.run.act || 1} 幕 第 ${lanCopy.run.floor} 层`;
  } else if (saves.length > 1) {
    contOff = null;
    contSub = `共 ${saves.length} 份存档（单人 / 局域网）· 点击选择`;
  }
  return MENU0.map((m) => {
    const o = Object.assign({}, m);
    if (m.k === 'cont') { o.s = contSub; if (contOff) o.off = contOff; }
    if (m.k === 'frag') o.s = `局外成长 · 星图点 ${mt.pts} · 已点亮 ${mt.segs} / 4 段`;
    if (m.k === 'codex') { const cs = codexSummary(); o.s = `角色信息 · 卡牌图鉴 · 已录入 ${cs.got} / ${cs.total}`; }
    return o;
  });
}
/** 角色露出：缺省"盘前 Q 版"；localStorage ts.home.chars = 'stars' 时只露星位（暂定·待制作人确认，留开关）。 */
function charsOn() { try { return (globalThis.localStorage && globalThis.localStorage.getItem('ts.home.chars')) !== 'stars'; } catch (e) { return true; } }


export const title = {
  stage: true,
  render(A) {
    const MENU = menuOf();
    if (A.homeSel == null) A.homeSel = MENU[0].off ? 1 : 0;
    const items = MENU.map((m, j) => {
      const at = pol(404, ANG[j]);
      return `<button type="button" class="hv-item" data-ts="runMenu" data-k="${m.k}" data-j="${j}" data-act="${m.act}"${m.arg ? ` data-arg="${m.arg}"` : ''}${m.off ? ` data-off="${esc(m.off)}"` : ''} style="left:${at[0]}px;top:${r1(at[1] - 40)}px"><span class="mk"></span><b>${m.t}</b><i>${esc(m.s || '')}</i><span class="ul"></span></button>`;
    }).join('');
    const ttl = `<div class="hv-title">${logoTitleHTML(logoVariant(), { id: 'hv-lg' })}</div>`;
    // 人物：全局舞台的骨骼演员（home_actors.js），资源就绪后才上台（入场 = 一次性落下 + 淡入）；加载期间只有台面。.hv-hot = 悬停热区（无 data-act，点了没有副作用）
    const HL = homeLayout(), S1 = spotOf('p1', HL), S2 = spotOf('p2', HL);
    const sd = charsOn() ? `<span class="hv-hot" data-who="p1" style="left:${S1.x - 62}px;top:${S1.y - 222}px"></span><span class="hv-hot" data-who="p2" style="left:${S2.x - 62}px;top:${S2.y - 232}px;height:232px"></span>` : '';
    return `<div class="hv-page" data-ts="runTitle"><svg class="hv-dial" viewBox="0 0 1600 900" aria-hidden="true">${dialSVG(1, MENU)}</svg>${ttl}${sd}${items}${fsSupported(A.doc) ? '<button type="button" class="ui-b2 ui-on-dark hv-fs" data-act="fullscreen" data-ts="fsEnter" title="已经全屏时再点一次退出"><span>全屏游玩</span></button>' : ''}<p class="hv-ver">版本 ${esc(core.VERSION || '')}</p></div>`;
  },
  after(A, el) {
    const page = el.querySelector('.hv-page'); if (!page) return;
    const aliR = page.querySelectorAll('.ali-r'), reteR = page.querySelectorAll('.rete-r');
    let cur = -1;
    function pick(j, first) {
      if (j === cur) return;
      cur = j; A.homeSel = j;
      aliR.forEach((g) => { g.style.transition = first ? 'none' : `transform calc(${MO.t4}ms * var(--mo-k, 1)) ${EASE4.enter}`; g.style.transform = `rotate(${ANG[j]}deg)`; });
      reteR.forEach((g) => { g.style.transition = first ? 'none' : `transform calc(${MO.t5}ms * var(--mo-k, 1)) ${EASE4.enter}`; g.style.transform = `rotate(${ANG[j] * 0.35}deg)`; });
      page.querySelectorAll('.hv-item').forEach((b) => b.classList.toggle('is-on', +b.dataset.j === j));
      page.querySelectorAll('.hv-jw').forEach((b) => b.classList.toggle('is-on', +b.dataset.j === j));
    }
    A.homePick = pick;
    pick(A.homeSel, true);
    page.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('.hv-item'); if (b) pick(+b.dataset.j); });
    page.addEventListener('focusin', (e) => { const b = e.target.closest && e.target.closest('.hv-item'); if (b) pick(+b.dataset.j); });
    // 全局舞台：home 场景（深空 + 底板透镜 + 盘前浮台）
    const gs = getGlobalStage();
    if (gs && gs.ok) {
      const P = { act: homeSky(), V: [CX, CY], L: [-60, -100], dial: [CX, CY, RO], plate: 270, lens: 1, halo: 1, stand: charsOn() ? standOf(homeLayout()) : [0, 0, 0, 0], feet: charsOn() ? feetOf(homeLayout()) : [0, 0, 0, 0] };   // act：主页星空（归途星图 → 外观，按幕色板）
      if (gs.scene !== 'home') gs.setScene('home', P); else gs.setParams(P);
      // （草图里的"星潮扫过盘缘亮一下"没有搬：给 SVG 里的一个圆写 opacity 会让整张星盘 SVG 跟着重绘，主线程实测 20%；星潮只留在舞台里）
    }
    if (charsOn()) {
      // 排好版（按实际包围盒）后：台面 / 脚下遮蔽 / 悬停热区跟着人走
      const onLayout = (L) => {
        if (gs && gs.ok && gs.scene === 'home') gs.setParams({ stand: standOf(L), feet: feetOf(L) });
        page.querySelectorAll('.hv-hot').forEach((h) => { const s = spotOf(h.dataset.who, L), hh = (h.dataset.who === 'p2' ? 232 : 222) * L.k; h.style.left = (s.x - 62 * L.k) + 'px'; h.style.top = (s.y - hh) + 'px'; h.style.width = (124 * L.k) + 'px'; h.style.height = hh + 'px'; });
      };
      enterHomeCast({ intro: A.homeIntroDone ? 'fade' : 'full', win: el.ownerDocument.defaultView, dial: { x: CX, y: CY, r: RO + 2 }, onLayout });
      page.querySelectorAll('.hv-hot').forEach((h) => {
        h.addEventListener('pointerenter', () => homeHover(h.dataset.who, true));
        h.addEventListener('pointerleave', () => homeHover(h.dataset.who, false));
      });
    }
    if (A.homeIntroDone) return;   // 入场只在第一次进主菜单时播（之后回主菜单只有星丝帘）
    A.homeIntroDone = true;
    intro(page);
  },
  /** 离开主页（app.js 换界面时调）：骨骼演员销毁、渲染器还原。 */
  leave() { leaveHomeCast(); },
  key(A, e) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); if (A.homePick) A.homePick(((A.homeSel || 0) + (e.key === 'ArrowUp' ? ANG.length - 1 : 1)) % ANG.length); }
    else if (e.key === 'Enter') { const b = A.scr.querySelector(`.hv-item[data-j="${A.homeSel || 0}"]`); if (b) b.click(); }
    else if (e.key === 'Tab') e.preventDefault();
  },
  act: {
    go(A, to) { A.go(to); },
    continue(A) {
      const sv = flow.loadSave(), rawLan = loadLanSave(), lanCopy = loadLanCopy();
      const singleSv = sv && !sv.result ? sv : null;
      const lanSv = rawLan && rawLan.run && !rawLan.run.result ? rawLan : null;
      const saves = [singleSv && { k: 'single', r: singleSv }, lanSv && { k: 'lanHost', s: lanSv }, lanCopy && { k: 'lanCopy', s: lanCopy }].filter(Boolean);
      if (!saves.length) { A.toast('还没有存档', true); return; }
      if (saves.length === 1) {
        if (singleSv) A.startRun(singleSv);
        else if (lanSv) { A.net.host({ resume: lanSv }); A.render(); }
        else { A.ov = { t: 'contPick' }; A.renderOv(); }
        return;
      }
      A.ov = { t: 'contPick' };
      A.renderOv();
    },
    // 全屏游玩：不在全屏 → 进入并记偏好（下次打开不会自动全屏）；已经全屏 → 退出并关掉偏好
    fullscreen(A) { toggleFs(A.doc); },
  },
};

/** 入场节拍（令牌；总长约 1.1 s）：盘缘 / 内环反向旋入 → 网环 → 底板星径 → 标题双星合拢 → 照准规落位（impact）→ 宝石亮 → 菜单逐项 → 旅人显形。 */
function intro(page) {
  const q = (s) => page.querySelector(s);
  const an = (el, kf, o) => { if (el && typeof el.animate === 'function') el.animate(kf, Object.assign({ fill: 'backwards' }, o)); };
  try { if (page.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { /* 照常 */ }
  const en = EASE4.enter, im = EASE4.impact;
  an(q('.ring-o'), [{ transform: 'rotate(-30deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t5, easing: en });
  an(q('.ring-i'), [{ transform: 'rotate(40deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t5, delay: 80, easing: en });
  an(q('.rete-in'), [{ transform: 'rotate(60deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t5, delay: 160, easing: en });
  an(q('.hv-plate'), [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t4, delay: 300, easing: en });
  an(q('.hv-crown'), [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 120, easing: en });
  an(q('.ali-in'), [{ transform: 'rotate(-70deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t4, delay: 520, easing: im });
  an(q('.hv-jw.is-on .jwOn'), [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'none' }], { duration: MO.t2, delay: 520 + MO.t4, easing: im });
  an(q('.hv-title'), [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t4, delay: 160, easing: en });
  page.querySelectorAll('.hv-logo .lg-tw').forEach((g, i) => an(g, [{ opacity: 0, transform: 'scale(.3) rotate(-45deg)' }, { opacity: 1, transform: 'none' }], { duration: MO.t4, delay: 360 + i * MO.stagger, easing: im }));   // Logo 里的星一颗颗亮起
  an(q('.hv-strand'), [{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: MO.t4, delay: 420, easing: en });
  // 菜单逐项只淡入（不平移）：转场期间可点元素的位置必须稳定（app.js 同一口径：按坐标点击不落空）
  page.querySelectorAll('.hv-item').forEach((b, i) => an(b, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, delay: 600 + i * MO.stagger, easing: en }));
}
