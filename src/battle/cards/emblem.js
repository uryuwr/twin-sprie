/* cards 模块 · 代码纹章（占位卡图）：按卡的类型与效果字段画简单的几何星图纹样。纯函数，返回 SVG 字符串并缓存。
 * - 不放人物（代码不画人脸，美术风格/坑.md #1）；以后生图卡图入库，按 CardDef.art 换成图片，纹章只做兜底。
 * - 颜色只用 CSS 类（cards.css 里 .ts-card-em-*，取令牌与卡根元素上的 --tc 类型色）；SVG 属性里不写颜色（var() 在属性里无效，UI设计/坑.md #62）。
 * - 纹章里不出现和品级同形的装饰（彩色光环、金边），品级只由卡框表达（美术风格/坑.md #18、#19）。
 * - 结果确定：星点位置由卡 id 的哈希播种（同一张卡永远同一幅图，截图可比）。
 * 视框 168×236（与卡面同尺寸）；主纹样中心在 (84, 70)，落在名字条（y 131）以上。 */

const VB_W = 168, VB_H = 236;
const CX = 84, CY = 70;

const cache = new Map();

const f1 = (n) => Math.round(n * 10) / 10;

/** FNV-1a 32 位（只用于纹样播种）。 */
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32（纹样用的独立随机流，与规则核心无关）。 */
function rng(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 四角星路径。 */
export function star4(cx, cy, r, ri) {
  ri = ri || r * 0.28;
  return 'M' + f1(cx) + ' ' + f1(cy - r) + ' Q' + f1(cx + ri) + ' ' + f1(cy - ri) + ' ' + f1(cx + r) + ' ' + f1(cy) +
    ' Q' + f1(cx + ri) + ' ' + f1(cy + ri) + ' ' + f1(cx) + ' ' + f1(cy + r) +
    ' Q' + f1(cx - ri) + ' ' + f1(cy + ri) + ' ' + f1(cx - r) + ' ' + f1(cy) +
    ' Q' + f1(cx - ri) + ' ' + f1(cy - ri) + ' ' + f1(cx) + ' ' + f1(cy - r) + 'Z';
}

function poly(cx, cy, r, k, rot) {
  let d = '';
  for (let i = 0; i < k; i++) {
    const a = rot + i * Math.PI * 2 / k;
    d += (i ? ' L' : 'M') + f1(cx + Math.cos(a) * r) + ' ' + f1(cy + Math.sin(a) * r);
  }
  return d + 'Z';
}

/**
 * 从卡定义推出纹样：主纹样一个 + 次纹样至多一个（克制，不堆花）。
 * 识别的字段与 tools/sim/cards.mjs / CardDef 同名：dmg hits aoe block blockAny blockAlly draw vuln weak str power mark det trap fx type。
 * @returns {{main: string, sub: string|null, n: number}}
 */
export function motifOf(def) {
  def = def || {};
  const t = def.type;
  const n = (k) => (typeof def[k] === 'number' ? def[k] : 0);
  let main = 'star', cnt = 0, sub = null;
  if (t === 'trap' || def.trap) {
    main = 'seal';
    cnt = def.trap && def.trap.block ? 1 : 0;   // 伏星里护佑类：中心放一枚小六角
  } else if (n('dmg') > 0) {
    if (n('det') > 0) main = 'reticle';
    else if (n('mark') > 0) { main = 'constellation'; cnt = Math.min(6, n('mark')); }
    else if (def.aoe) main = 'sweep';
    else if (n('hits') > 1) { main = 'multi'; cnt = Math.min(4, n('hits')); }
    else main = def.fx === 'shot' ? 'shot' : 'slash';
  } else if (n('block') > 0 || n('blockAny') > 0 || n('blockAlly') > 0) {
    main = n('blockAny') > 0 || n('blockAlly') > 0 ? 'twin' : 'shield';
  } else if (n('str') > 0 || def.power || t === 'power') {
    main = 'rise';
  } else if (n('mark') > 0) {
    main = 'constellation'; cnt = Math.min(6, n('mark'));
  } else if (n('draw') > 0) {
    main = 'fan';
  }
  if (main !== 'fan' && n('draw') > 0) sub = 'fan';
  else if (n('vuln') > 0 || n('weak') > 0) sub = 'crack';
  else if (main === 'reticle' || (main !== 'constellation' && n('mark') > 0)) sub = 'mark';
  return { main: main, sub: sub, n: cnt };
}

/**
 * 纹章 SVG（整张卡面大小，铺满卡图区；卡面的深色底与类型色晕由 CSS 画）。
 * @param {Object} def    CardDef（至少有 id / type；效果字段越全纹样越贴切）
 * @param {{bold?: boolean, id?: string}} [opts]   bold：迷你 / 预备尺寸用，线条加粗、星点减少（美术风格/坑.md #33）；
 *   id：卡 id（CARDS 表可能以 id 为键、定义里不带 id 字段，所以由调用方显式给，用作缓存键与星点种子）
 */
export function emblemSVG(def, opts) {
  def = def || {};
  const bold = !!(opts && opts.bold);
  const id = String((opts && opts.id) || def.id || def.art || def.type || 'card');
  const key = id + (bold ? '|b' : '');
  const hit = cache.get(key);
  if (hit) return hit;
  const m = motifOf(def);
  const R = rng(hash32(id));
  const k = bold ? 2.2 : 1;            // 线宽倍数
  let s = '';
  // —— 背景星点（细而多；迷你尺寸少而大）——
  const dots = bold ? 9 : 34;
  s += '<g class="ts-card-em-st">';
  for (let i = 0; i < dots; i++) {
    const x = R() * VB_W, y = R() * 150, r = (bold ? 1.6 : 0.35) + R() * R() * (bold ? 1.4 : 1.1);
    s += '<circle cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(r) + '" opacity="' + f1(0.3 + R() * 0.6) + '"/>';
  }
  s += '</g>';
  // —— 星图底环（少量几何装饰；迷你尺寸省掉细刻度）——
  s += '<g class="ts-card-em-ln" stroke-width="' + f1(0.6 * k) + '">';
  s += '<circle cx="' + CX + '" cy="' + CY + '" r="54"/>';
  if (!bold) {
    s += '<circle cx="' + CX + '" cy="' + CY + '" r="47" stroke-dasharray="1.5 3.5"/>';
    let ticks = '';
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, r0 = i % 6 ? 54 : 50;
      ticks += 'M' + f1(CX + Math.cos(a) * r0) + ' ' + f1(CY + Math.sin(a) * r0) + ' L' + f1(CX + Math.cos(a) * 57) + ' ' + f1(CY + Math.sin(a) * 57) + ' ';
    }
    s += '<path d="' + ticks + '"/>';
  }
  s += '</g>';
  // —— 主纹样 ——
  s += MAIN[m.main](m.n, k, R);
  // —— 次纹样（右下角小徽记）——
  if (m.sub && !bold) s += SUB[m.sub](140, 112, k);
  const out = '<svg viewBox="0 0 ' + VB_W + ' ' + VB_H + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + s + '</svg>';
  cache.set(key, out);
  return out;
}

/* ---------- 主纹样（都画在 (CX, CY) 附近；ac = 类型色线，ln = 淡线，fl = 类型色淡填，hi = 亮星） ---------- */
const MAIN = {
  // 斩：一道弧形剑光 + 刃尖亮星
  slash(n, k) {
    const arc = 'M26 128 Q46 44 148 20';
    return '<path class="ts-card-em-glow" d="' + arc + '" stroke-width="' + f1(9 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="' + arc + '" stroke-width="' + f1(2.2 * k) + '"/>' +
      '<path class="ts-card-em-ln" d="M40 132 Q60 58 152 34" stroke-width="' + f1(0.8 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(148, 20, 8) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(70, 74, 3.5) + '"/>';
  },
  // 射：一道直线弹道 + 箭头 + 速度线
  shot(n, k) {
    return '<path class="ts-card-em-glow" d="M22 118 L146 30" stroke-width="' + f1(8 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="M22 118 L146 30 M146 30 L132 32 M146 30 L142 43" stroke-width="' + f1(2 * k) + '"/>' +
      '<path class="ts-card-em-ln" d="M30 100 L70 72 M44 124 L84 96" stroke-width="' + f1(0.8 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(146, 30, 7) + '"/>';
  },
  // 连斩：段数道平行剑光
  multi(n, k) {
    let s = '';
    const c = Math.max(2, n);
    for (let i = 0; i < c; i++) {
      const o = (i - (c - 1) / 2) * 16;
      const d = 'M' + f1(36 + o) + ' ' + f1(122 + o * 0.4) + ' Q' + f1(58 + o) + ' ' + f1(60 + o * 0.4) + ' ' + f1(134 + o) + ' ' + f1(24 + o * 0.4);
      s += '<path class="ts-card-em-glow" d="' + d + '" stroke-width="' + f1(6 * k) + '"/>';
      s += '<path class="ts-card-em-ac" d="' + d + '" stroke-width="' + f1(1.8 * k) + '"/>';
    }
    return s + '<path class="ts-card-em-hi" d="' + star4(134, 24, 6) + '"/>';
  },
  // 横扫：一道宽弧覆盖左右
  sweep(n, k) {
    const d = 'M14 100 Q84 14 154 100';
    return '<path class="ts-card-em-glow" d="' + d + '" stroke-width="' + f1(9 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="' + d + '" stroke-width="' + f1(2.2 * k) + '"/>' +
      '<path class="ts-card-em-ln" d="M30 108 Q84 40 138 108" stroke-width="' + f1(0.8 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(84, 57, 6) + '"/>';
  },
  // 刻印：一道剑光 + n 颗由细线连起的星（星痕层数）
  constellation(n, k) {
    const c = Math.max(1, n);
    let line = '', stars = '';
    for (let i = 0; i < c; i++) {
      const t = c === 1 ? 0.5 : i / (c - 1);
      const x = 40 + t * 88, y = 98 - t * 52 + (i % 2 ? -12 : 10);
      line += (i ? ' L' : 'M') + f1(x) + ' ' + f1(y);
      stars += '<path class="ts-card-em-hi" d="' + star4(x, y, i === c - 1 ? 8 : 5.5) + '"/>';
    }
    const arc = 'M24 132 Q50 50 150 26';
    return '<path class="ts-card-em-glow" d="' + arc + '" stroke-width="' + f1(6 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="' + arc + '" stroke-width="' + f1(1.4 * k) + '" opacity=".75"/>' +
      (c > 1 ? '<path class="ts-card-em-ln" d="' + line + '" stroke-width="' + f1(0.9 * k) + '"/>' : '') + stars;
  },
  // 引爆：准星 + 中心爆点
  reticle(n, k) {
    return '<circle class="ts-card-em-ac" cx="' + CX + '" cy="' + CY + '" r="28" stroke-width="' + f1(1.8 * k) + '"/>' +
      '<circle class="ts-card-em-ln" cx="' + CX + '" cy="' + CY + '" r="16" stroke-width="' + f1(1 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="M' + CX + ' ' + (CY - 42) + ' V' + (CY - 20) + ' M' + CX + ' ' + (CY + 20) + ' V' + (CY + 42) +
      ' M' + (CX - 42) + ' ' + CY + ' H' + (CX - 20) + ' M' + (CX + 20) + ' ' + CY + ' H' + (CX + 42) + '" stroke-width="' + f1(1.6 * k) + '"/>' +
      '<circle class="ts-card-em-fl" cx="' + CX + '" cy="' + CY + '" r="12"/>' +
      '<path class="ts-card-em-hi" d="' + star4(CX, CY, 11, 2.4) + '"/>';
  },
  // 格挡：双层六角盾 + 中心星
  shield(n, k) {
    return '<path class="ts-card-em-fl" d="' + poly(CX, CY, 34, 6, -Math.PI / 2) + '"/>' +
      '<path class="ts-card-em-ac" d="' + poly(CX, CY, 34, 6, -Math.PI / 2) + '" stroke-width="' + f1(2 * k) + '"/>' +
      '<path class="ts-card-em-ln" d="' + poly(CX, CY, 24, 6, -Math.PI / 2) + '" stroke-width="' + f1(1 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(CX, CY, 10) + '"/>';
  },
  // 给任意一人 / 搭档格挡：两枚交叠的六角（两个人）
  twin(n, k) {
    return '<path class="ts-card-em-fl" d="' + poly(CX - 15, CY, 26, 6, -Math.PI / 2) + '"/>' +
      '<path class="ts-card-em-ac" d="' + poly(CX - 15, CY, 26, 6, -Math.PI / 2) + '" stroke-width="' + f1(1.8 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="' + poly(CX + 15, CY, 26, 6, -Math.PI / 2) + '" stroke-width="' + f1(1.8 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(CX - 15, CY, 6) + '"/><path class="ts-card-em-hi" d="' + star4(CX + 15, CY, 6) + '"/>';
  },
  // 伏星：星阵（双环 + 倒三角 + 符刻），中心按效果放一枚小六角
  seal(n, k) {
    let runes = '';
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2 + 0.13;
      runes += 'M' + f1(CX + Math.cos(a) * 36) + ' ' + f1(CY + Math.sin(a) * 36) + ' L' + f1(CX + Math.cos(a + 0.12) * 40) + ' ' + f1(CY + Math.sin(a + 0.12) * 40) + ' ';
    }
    return '<circle class="ts-card-em-ac" cx="' + CX + '" cy="' + CY + '" r="42" stroke-width="' + f1(1.6 * k) + '"/>' +
      '<circle class="ts-card-em-ln" cx="' + CX + '" cy="' + CY + '" r="33" stroke-width="' + f1(1 * k) + '" stroke-dasharray="3 3"/>' +
      '<path class="ts-card-em-ln" d="' + runes + '" stroke-width="' + f1(1 * k) + '"/>' +
      '<path class="ts-card-em-ac" d="' + poly(CX, CY, 30, 3, Math.PI / 2) + '" stroke-width="' + f1(1.4 * k) + '"/>' +
      (n ? '<path class="ts-card-em-fl" d="' + poly(CX, CY + 2, 11, 6, -Math.PI / 2) + '"/>' : '') +
      '<path class="ts-card-em-hi" d="' + star4(CX, CY + 2, 7) + '"/>';
  },
  // 力量 / 能力：三道上升折线 + 顶星
  rise(n, k) {
    let s = '';
    for (let i = 0; i < 3; i++) {
      const y = CY + 30 - i * 18;
      s += '<path class="ts-card-em-ac" d="M' + (CX - 26) + ' ' + (y + 14) + ' L' + CX + ' ' + y + ' L' + (CX + 26) + ' ' + (y + 14) + '" stroke-width="' + f1((2.2 - i * 0.4) * k) + '"/>';
    }
    return s + '<path class="ts-card-em-hi" d="' + star4(CX, CY - 30, 10) + '"/>';
  },
  // 抽牌：三张展开的小牌
  fan(n, k) {
    let s = '';
    for (let i = -1; i <= 1; i++) {
      s += '<rect class="ts-card-em-ac" x="' + (CX - 14) + '" y="' + (CY - 22) + '" width="28" height="40" rx="3" stroke-width="' + f1(1.6 * k) +
        '" transform="rotate(' + (i * 16) + ' ' + CX + ' ' + (CY + 30) + ')"/>';
    }
    return s + '<path class="ts-card-em-hi" d="' + star4(CX, CY - 2, 6) + '"/>';
  },
  // 兜底：一颗大四角星
  star(n, k) {
    return '<path class="ts-card-em-fl" d="' + star4(CX, CY, 34, 7) + '"/>' +
      '<path class="ts-card-em-ac" d="' + star4(CX, CY, 34, 7) + '" stroke-width="' + f1(1.6 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(CX, CY, 9) + '"/>';
  },
};

/* ---------- 次纹样：右下角小徽记 ---------- */
const SUB = {
  fan(x, y, k) {
    return '<g class="ts-card-em-ac" stroke-width="' + f1(1.1 * k) + '">' +
      '<rect x="' + (x - 7) + '" y="' + (y - 10) + '" width="12" height="17" rx="2" transform="rotate(-14 ' + x + ' ' + (y + 8) + ')"/>' +
      '<rect x="' + (x - 4) + '" y="' + (y - 10) + '" width="12" height="17" rx="2" transform="rotate(12 ' + x + ' ' + (y + 8) + ')"/></g>';
  },
  crack(x, y, k) {
    return '<path class="ts-card-em-ac" d="M' + (x - 9) + ' ' + (y - 6) + ' A11 11 0 1 0 ' + (x + 9) + ' ' + (y - 6) +
      ' M' + (x + 1) + ' ' + (y - 12) + ' L' + (x - 3) + ' ' + (y - 3) + ' L' + (x + 3) + ' ' + (y + 1) + ' L' + (x - 1) + ' ' + (y + 8) + '" stroke-width="' + f1(1.2 * k) + '"/>';
  },
  mark(x, y, k) {
    return '<path class="ts-card-em-ln" d="M' + (x - 10) + ' ' + (y + 6) + ' L' + x + ' ' + (y - 4) + ' L' + (x + 9) + ' ' + (y + 2) + '" stroke-width="' + f1(0.8 * k) + '"/>' +
      '<path class="ts-card-em-hi" d="' + star4(x - 10, y + 6, 3.5) + ' ' + star4(x, y - 4, 4.5) + ' ' + star4(x + 9, y + 2, 3.5) + '"/>';
  },
};
