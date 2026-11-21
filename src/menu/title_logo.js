/* 主菜单 Logo「星途」（UI 美术 2026-11-21；游戏名由制作人 2026-11-21 定为「星途」，代号 / 目录 / 存档键仍为 twin-spire）。
 * 草图与方案说明：doc/twin-spire/ui/星途Logo_v1/（index.html 三个方案在主菜单实拍上对比；方案说明.md）。
 * 字形 = 思源宋体 Bold（Noto Serif SC，OFL 1.1）"星""途"两字的轮廓（字体单位，em 1000，y 轴朝上），由 work/logo/glyphs.py 用 fontTools 取出；
 *   做成 SVG 路径而不是文字，才能把"途"的三个点画换成星（方案 B），也不依赖字体子集是否加载完。
 * 三个方案（localStorage ts.home.logo = a / b / c 切换；缺省 LOGO_DEFAULT）：
 *   a 双星间：星 ✦✦ 途，原 twin 的青 / 琥珀双星放在两字之间，下面一条双股星丝；
 *   b 途中双星：途的走之点换成金星，"余"底下两点换成青 / 琥珀两颗星（两位旅人走在路上），下面一条双股星丝；
 *   c 星轨：两字被两道交叉的椭圆星轨环绕（后半圈在字后、前半圈在字前），两端各一颗识别色星，不再画星丝。
 * 颜色只走 CSS 类（starmap.css 的 .lg-*），SVG 属性里不写 var()（UI设计/坑 #62）；全部静态，入场动画在 title_dial.js 的 intro()。
 * 独立模块，不 import 任何文件：草图页用 tools/esm_to_global.mjs 转成经典脚本直接读。 */
const XING = ["M702 613V498H315V613Z", "M702 642H315V753H702Z", "M453 445V304H307C323 326 339 350 353 375C376 372 389 379 394 392L290 434C305 441 315 448 315 453V470H702V428H724C763 428 826 449 827 457V733C847 737 860 746 867 754L748 843L692 781H322L191 833V415H209C218 415 227 416 237 417C197 298 132 191 66 123L77 114C154 150 225 203 285 276H453V151H182L190 122H453V-25H37L46 -53H939C953 -53 964 -48 967 -37C925 2 854 61 854 61L790 -25H577V122H865C879 122 890 127 893 138C853 177 783 232 783 232L723 151H577V276H873C888 276 899 281 902 292C860 331 790 387 790 387L728 304H577V403C604 407 612 417 613 432Z"];
const TU_KEEP = ["M645 781C701 662 796 564 913 507C920 551 937 603 979 619V633C848 656 728 714 657 791C687 795 696 801 700 812L547 855C508 738 403 585 284 501L289 491C334 508 378 531 418 557L426 530H571V424H327L335 395H571V192C571 181 567 175 552 175C534 175 456 180 456 180V167C499 161 517 148 528 135C541 120 544 96 545 66C668 75 685 118 685 189V395H936C951 395 961 400 964 411C922 448 854 498 854 498L794 424H685V530H805C819 530 829 535 832 546C795 578 734 621 734 621L682 558H420C520 623 602 707 645 781Z", "M155 111C116 87 68 56 31 37L107 -77C116 -72 120 -64 117 -54C147 -2 194 65 214 96C225 112 236 114 250 96C333 -15 422 -60 624 -60C716 -60 825 -60 899 -60C904 -15 929 24 973 34V46C862 40 769 39 660 39C456 39 344 57 264 130V442C292 447 307 455 315 464L196 560L140 486H34L39 458H155Z"];
const TU_DOTS = {"walk": "M77 828 67 823C108 766 154 684 168 613C278 531 373 750 77 828Z", "left": "M549 307 423 372C402 303 353 203 295 140L304 129C390 169 466 236 512 295C535 292 544 297 549 307Z", "right": "M733 351 724 344C772 295 822 218 834 151C939 75 1027 290 733 351Z"};

const BASE = 880;            // 基线在 SVG 里的 y（字面墨迹约 -77…855 → SVG 25…957）
const VB_Y = 10, VB_H = 960;
const LOGO_VARIANTS = ['a', 'b', 'c'];
const LOGO_DEFAULT = 'b';
// 字号（每个方案的 1em 对应多少设计像素）：标题区高度预算 ≤ 160（.hv-title 顶 48，菜单首项顶 228）
const LOGO_PX = { a: 92, b: 108, c: 96 };

const n1 = (v) => Math.round(v * 10) / 10;
const fy = (y) => BASE - y;   // 字体 y（朝上）→ SVG y
/** 四角星（与星盘仪 sparkD 同一母题，腰更细）。 */
function star(cx, cy, r, waist) {
  const w = (waist == null ? 0.17 : waist) * r;
  const p = [[cx, cy - r], [cx + w, cy - w], [cx + r, cy], [cx + w, cy + w], [cx, cy + r], [cx - w, cy + w], [cx - r, cy], [cx - w, cy - w]];
  return 'M' + p.map((q) => n1(q[0]) + ',' + n1(q[1])).join('L') + 'Z';
}
function ink(d, x) { return '<path class="lg-ink" fill="url(#' + '@ID@-ink)" transform="translate(' + x + ',' + BASE + ') scale(1,-1)" d="' + d + '"/>'; }
/** 识别色星：底下一团柔光（径向渐变）+ 星形；包一层 <g> 供入场动画缩放。 */
function twin(cls, cx, cy, r, glowR) {
  return '<g class="lg-tw ' + cls + '">' + (glowR ? '<circle class="lg-glow" cx="' + n1(cx) + '" cy="' + n1(cy) + '" r="' + glowR + '" fill="url(#@ID@-' + cls + ')"/>' : '') +
    '<path class="lg-star ' + cls + '" d="' + star(cx, cy, r) + '"/></g>';
}
function ellipsePt(cx, cy, rx, ry, rotDeg, t) {
  const a = rotDeg * Math.PI / 180, x = rx * Math.cos(t), y = ry * Math.sin(t);
  return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
}
/** 椭圆星轨拆成后半圈（上，画在字后）与前半圈（下，画在字前）。 */
function orbit(cls, cx, cy, rx, ry, rot) {
  const L = ellipsePt(cx, cy, rx, ry, rot, Math.PI), R = ellipsePt(cx, cy, rx, ry, rot, 0);
  const arc = (p, q) => 'M' + n1(p[0]) + ',' + n1(p[1]) + 'A' + rx + ',' + ry + ' ' + rot + ' 0 1 ' + n1(q[0]) + ',' + n1(q[1]);
  return { back: '<path class="lg-orb lg-back ' + cls + '" d="' + arc(L, R) + '"/>', front: '<path class="lg-orb ' + cls + '" d="' + arc(R, L) + '"/>', L, R };
}

const BUILD = {
  a() {   // 双星间
    const x2 = 1560, cx = 1280, cy = fy(388);
    return { x0: -10, w: 2580, strand: true,
      body: ink(XING.join(' '), 0) + ink(TU_KEEP.concat(TU_DOTS.walk, TU_DOTS.left, TU_DOTS.right).join(' '), x2) +
        twin('lg-p1', cx - 78, cy, 176, 300) + twin('lg-p2', cx + 78, cy, 176, 300) };
  },
  b() {   // 途中双星：走之点 → 金星；"余"底两点 → 青 / 琥珀星
    const x2 = 1030;
    return { x0: -10, w: 2070, strand: true,
      body: ink(XING.join(' '), 0) + ink(TU_KEEP.join(' '), x2) +
        twin('lg-au', x2 + 171, fy(712), 128, 0) +
        twin('lg-p1', x2 + 418, fy(252), 138, 230) + twin('lg-p2', x2 + 830, fy(244), 128, 220) };
  },
  c() {   // 星轨
    const x2 = 1080, cx = 1027, cy = fy(390);
    const o1 = orbit('lg-o1', cx, cy, 1180, 228, -9), o2 = orbit('lg-o2', cx, cy, 1180, 228, -2);
    return { x0: -320, w: 2700, strand: false,
      body: o1.back + o2.back + ink(XING.join(' '), 0) + ink(TU_KEEP.concat(TU_DOTS.walk, TU_DOTS.left, TU_DOTS.right).join(' '), x2) + o1.front + o2.front +
        twin('lg-p1', o1.L[0], o1.L[1], 150, 260) + twin('lg-p2', o2.R[0], o2.R[1], 150, 260) };
  },
};

function defs(id) {
  const rg = (k) => '<radialGradient id="' + id + '-' + k + '"><stop offset="0" class="lg-gs ' + k + '" stop-opacity=".5"/><stop offset=".45" class="lg-gs ' + k + '" stop-opacity=".16"/><stop offset="1" class="lg-gs ' + k + '" stop-opacity="0"/></radialGradient>';
  // 字是 scale(1,-1) 翻过来的路径：objectBoundingBox 的 y 也跟着翻，所以渐变写成 y1=1 → y2=0（视觉上从上到下）
  return '<defs><linearGradient id="' + id + '-ink" x1="0" y1="1" x2="0" y2="0"><stop offset="0" class="lg-i0"/><stop offset=".55" class="lg-i1"/><stop offset="1" class="lg-i2"/></linearGradient>' +
    rg('lg-p1') + rg('lg-p2') + '</defs>';
}
/** Logo 的 SVG 串。v = a / b / c；o.px = 1em 的设计像素（缺省 LOGO_PX[v]）；o.id = 渐变 id 前缀（同页多份时要不同）。返回 { svg, w, h, strand }。 */
function logoSVG(v, o) {
  o = o || {};
  if (!BUILD[v]) v = LOGO_DEFAULT;
  const id = o.id || 'lg', px = o.px || LOGO_PX[v], L = BUILD[v](), k = px / 1000;
  const w = Math.round(L.w * k), h = Math.round(VB_H * k), ind = Math.round((-L.x0 - 10) * k);   // ind：字左边到 SVG 左边的距离（c 的星轨伸到字左边外），用负边距让字和副标题左对齐
  const svg = '<svg class="lg lg-v-' + v + '" viewBox="' + L.x0 + ' ' + VB_Y + ' ' + L.w + ' ' + VB_H + '" width="' + w + '" height="' + h + '"' + (ind ? ' style="margin-left:-' + ind + 'px"' : '') + ' role="img" aria-label="星途">' +
    defs(id) + L.body.split('@ID@').join(id) + '</svg>';
  return { svg, w, h, strand: L.strand };
}
/** 双股星丝：青 / 琥珀两股正弦交织，两端各一颗金点（宽 w 设计像素，高 14）。 */
function strandSVG(w) {
  w = Math.max(120, Math.round(w || 360));
  const n = Math.round((w - 12) / 4.8);
  let a = '', b = '';
  for (let i = 0; i <= n; i++) {
    const x = 6 + i * (w - 12) / n, t = i / n, s = 4.5 * Math.sin(t * Math.PI * Math.max(3, Math.round(w / 60))) * Math.sin(t * Math.PI);
    a += (i ? 'L' : 'M') + n1(x) + ',' + n1(7 + s); b += (i ? 'L' : 'M') + n1(x) + ',' + n1(7 - s);
  }
  return '<svg class="hv-strand" viewBox="0 0 ' + w + ' 14" width="' + w + '" height="14" aria-hidden="true"><path class="a" d="' + a + '"/><path class="b" d="' + b + '"/><circle class="d" cx="4" cy="7" r="2.4"/><circle class="d" cx="' + (w - 4) + '" cy="7" r="2.4"/></svg>';
}
/** 标题区内容（.hv-title 里面）：Logo + 星丝（方案 c 没有）+ 副标题。 */
function logoTitleHTML(v, o) {
  if (!BUILD[v]) v = LOGO_DEFAULT;
  const L = logoSVG(v, o);
  return '<div class="hv-logo lg-at-' + v + '">' + L.svg + '</div>' + (L.strand ? strandSVG(Math.max(L.w + 8, 240)) : '') + '<div class="hv-sub">双人合作 · 爬塔卡牌</div>';
}
/** 当前方案：localStorage ts.home.logo（a / b / c），否则 LOGO_DEFAULT。 */
function logoVariant() {
  try { const v = globalThis.localStorage && globalThis.localStorage.getItem('ts.home.logo'); return BUILD[v] ? v : LOGO_DEFAULT; } catch (e) { return LOGO_DEFAULT; }
}

export { LOGO_VARIANTS, LOGO_DEFAULT, LOGO_PX, logoSVG, strandSVG, logoTitleHTML, logoVariant };
