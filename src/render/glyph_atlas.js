/* 世界层文字 / 图标图集（世界层迁 GPU，图形程序 2026-11-21）。
 * 一张 RGBA 图集，按需生成（第一次用到某个字 / 图标时才栅格化），三通道分别存：
 *   R = 字身覆盖率，G = 硬描边覆盖率（含字身），B = 柔光晕（含字身）；A 恒为 1（不预乘，着色器按三层叠色，颜色由实例给）。
 * 高 DPI：按"设备像素 / 设计像素"（舞台 kpx）栅格化 —— 字号 15 的字在 1280×720 下按 12 px、DPR 2 下按 30 px 画，贴图 1 texel = 1 设备像素；
 *   kpx 变化超过 2% 时整张重来（resize 防抖之后才变，不在帧里）。数字用 TS Num（tabular：数字统一取最宽的那个前进量），中文用 TS Sans；
 *   缺字由 Canvas2D 的字体栈自然回退（TS Sans → 思源 → 雅黑…）；字体文件晚到（document.fonts loadingdone）时整张重来。
 * 图标：同一张图集；路径来自 src/ui/icons.js（v2 线描），没有的回退 hud/icons.js 的旧路径，再没有画通用圆点（不把键名给玩家）。
 * CPU 侧用 willReadFrequently 的 2D 画布（栅格化在 CPU，getImageData 只取新字那一块），GPU 侧 texSubImage2D 只传脏矩形。
 * 本文件不 import 游戏模块（图标路径由调用方传进来），node 里没有画布时 measure 走近似宽度、不栅格化。
 */

/** 字体 / 风格表。字体族由调用方按令牌给（--font-num / --font-ui），这里只定字重与描边量（设计 px）。 */
export const FONTS = Object.freeze({ n6: { fam: 'num', w: 600 }, u5: { fam: 'ui', w: 500 }, u4: { fam: 'ui', w: 400 } });
/** 风格：outline = 硬描边半宽，halo = 柔光晕模糊半径（都按设计 px，栅格化时 × kpx）。 */
export const STYLES = Object.freeze({
  none: { outline: 0, halo: 0 },
  halo: { outline: 0, halo: 3 },       // 深底瓷白字的靛外晕（血量、意图数字、状态层数）
  stroke: { outline: 1.1, halo: 2.2 }, // 跳字：1px 描边 + 2px 晕（DOM 版 text-shadow 的等价）
  label: { outline: 0, halo: 4.5 },    // 浮签：瓷白 / 识别色字 + 宽柔晕
  ic: { outline: 0, halo: 0 },
  ich: { outline: 0, halo: 2 },        // 图标带一圈细晕（亮底上也读得出）
  ico: { outline: 0.9, halo: 2 },      // 图标带深色硬描边 + 细晕（凛的冰系状态：亮线 + 冰晶暗部描边，浅色地面上也读得出；部件表里 under 的底衬只在这个风格下画）
});

const DIGITS = '0123456789';

/**
 * @param {object} o
 *   doc      document（没有就不栅格化，只给近似宽度）
 *   fonts    { num: 'css font-family 串', ui: '…' }
 *   icons    (key) → [{ d, fill, half, circle: [cx, cy, r], dash, under }] | null   图标路径（24 网格；under = 底衬，只进描边 / 柔晕通道，不进字身）
 *   size     图集边长（缺省 1024；kpx 大于 1.3 时 2048）
 */
export function createGlyphAtlas(o) {
  o = o || {};
  const doc = o.doc || null;
  const fam = Object.assign({ num: 'sans-serif', ui: 'sans-serif' }, o.fonts || {});
  let iconsOf = o.icons || (() => null);
  let size = o.size || 1024, scale = 1, version = 1;
  let cv = null, g = null;
  if (doc && typeof doc.createElement === 'function') {
    try {
      cv = doc.createElement('canvas');
      g = cv.getContext ? cv.getContext('2d', { willReadFrequently: true }) : null;
    } catch (e) { g = null; }
    if (!g) cv = null;
  }
  const cells = new Map();       // 键 → 格
  const adv = new Map();         // 字宽缓存（设计 px）
  let shelves = [];              // [{ y, h, x }]
  let full = false;
  const dirty = { x0: 1e9, y0: 1e9, x1: -1, y1: -1 };
  let wantFull = true;           // 整张重传（新建 / 重来）
  const stats = { glyphs: 0, resets: 0, uploads: 0, upPx: 0 };
  const listeners = new Set();

  function setupCanvas() {
    if (!cv) return;
    if (cv.width !== size) cv.width = size;
    if (cv.height !== size) cv.height = size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
  }
  setupCanvas();

  function reset(why) {
    cells.clear(); adv.clear(); shelves = []; full = false;
    version++; stats.resets++;
    dirty.x0 = dirty.y0 = 1e9; dirty.x1 = dirty.y1 = -1; wantFull = true;
    setupCanvas();
    for (const fn of listeners) { try { fn(why); } catch (e) { /* 订阅者自己的错 */ } }
  }

  /** 架子装箱：同一行放高度接近的格（4 px 一档）。放不下返回 null。 */
  function alloc(w, h) {
    const hh = Math.ceil(h / 4) * 4;
    for (const s of shelves) {
      if (s.h >= hh && s.h <= hh + 8 && s.x + w + 1 <= size) { const x = s.x; s.x += w + 1; return { x, y: s.y }; }
    }
    const top = shelves.length ? shelves[shelves.length - 1].y + shelves[shelves.length - 1].h + 1 : 0;
    if (top + hh > size || w > size) return null;
    shelves.push({ y: top, h: hh, x: w + 1 });
    return { x: 0, y: top };
  }
  function markDirty(x, y, w, h) {
    if (x < dirty.x0) dirty.x0 = x; if (y < dirty.y0) dirty.y0 = y;
    if (x + w > dirty.x1) dirty.x1 = x + w; if (y + h > dirty.y1) dirty.y1 = y + h;
  }

  function fontCss(f, px) { const F = FONTS[f] || FONTS.u4; return F.w + ' ' + px + 'px ' + fam[F.fam]; }

  /** 前进量（设计 px）。数字取等宽（最宽数字）；没有画布时按近似（中文 1 em、其余 0.56 em）。 */
  function advance(f, ch, sz) {
    const k = f + '|' + sz + '|' + ch;
    let a = adv.get(k);
    if (a != null) return a;
    if (!g) a = /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? sz : sz * 0.56;   // 全角 / 中文 1 em（转义写，字面区间端点会被字体字表收进去）
    else {
      const px = sz * scale;
      g.font = fontCss(f, px);
      if (FONTS[f] && FONTS[f].fam === 'num' && DIGITS.indexOf(ch) >= 0) {
        let m = 0; for (let i = 0; i < 10; i++) m = Math.max(m, g.measureText(DIGITS[i]).width);
        a = m / scale;
      } else a = g.measureText(ch).width / scale;
    }
    adv.set(k, a);
    return a;
  }

  /** 一段文字的宽（设计 px）：逐字前进量之和 + 字距 ls（em）。 */
  function measure(f, text, sz, ls) {
    let w = 0;
    const s = String(text);
    for (let i = 0; i < s.length; i++) w += advance(f, s[i], sz) + (ls ? ls * sz : 0);
    return s.length && ls ? w - ls * sz : w;
  }

  /** 字格：{ u0, v0, u1, v1, w, h（设计 px）, ox, oy（相对笔位 / 基线的左上偏移，设计 px）, adv }。没有画布时返回 null（不画字）。 */
  function glyph(f, ch, sz, style) {
    const st = STYLES[style] ? style : 'none';
    const key = 'g|' + f + '|' + sz + '|' + st + '|' + ch;
    let c = cells.get(key);
    if (c) return c;
    if (!g || full) return null;
    const S = STYLES[st], px = sz * scale;
    g.font = fontCss(f, px);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const m = g.measureText(ch);
    const L = Math.ceil(Math.max(0, m.actualBoundingBoxLeft || 0)), R = Math.ceil(Math.max(m.actualBoundingBoxRight || m.width, 1));
    const A = Math.ceil(Math.max(m.actualBoundingBoxAscent || px * 0.8, 1)), D = Math.ceil(Math.max(m.actualBoundingBoxDescent || 0, 0));
    const pad = Math.ceil((S.outline + S.halo * 1.6) * scale) + 2;
    const w = L + R + pad * 2, h = A + D + pad * 2;
    const at = alloc(w, h);
    if (!at) { full = true; return null; }
    const bx = at.x + pad + L, by = at.y + pad + A;
    draw(at.x, at.y, w, h, (ctx) => {
      if (S.halo > 0) {
        ctx.shadowColor = 'rgb(0,0,255)'; ctx.shadowBlur = S.halo * scale; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
        ctx.fillStyle = 'rgb(0,0,255)';
        ctx.fillText(ch, bx, by);
        if (S.outline > 0) { ctx.strokeStyle = 'rgb(0,0,255)'; ctx.lineWidth = S.outline * 2 * scale; ctx.lineJoin = 'round'; ctx.strokeText(ch, bx, by); }
        ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0;
      }
      if (S.outline > 0) {
        ctx.strokeStyle = 'rgb(0,255,0)'; ctx.lineWidth = S.outline * 2 * scale; ctx.lineJoin = 'round'; ctx.strokeText(ch, bx, by);
        ctx.fillStyle = 'rgb(0,255,0)'; ctx.fillText(ch, bx, by);
      }
      ctx.fillStyle = 'rgb(255,0,0)'; ctx.fillText(ch, bx, by);
    });
    c = { u0: at.x / size, v0: at.y / size, u1: (at.x + w) / size, v1: (at.y + h) / size, w: w / scale, h: h / scale, ox: -(pad + L) / scale, oy: -(pad + A) / scale, adv: advance(f, ch, sz), asc: A / scale, desc: D / scale };
    cells.set(key, c);
    stats.glyphs++;
    return c;
  }

  /** 图标格：sz = 显示尺寸（设计 px，方形）；返回同 glyph（ox / oy = 相对图标左上角）。 */
  function icon(key, sz, style, lw) {
    const st = STYLES[style] ? style : 'ic';
    const ck = 'i|' + key + '|' + sz + '|' + st + '|' + (lw || 0);
    let c = cells.get(ck);
    if (c) return c;
    if (!g || full) return null;
    const parts = iconsOf(key);
    if (!parts) return null;
    const S = STYLES[st], px = sz * scale;
    const pad = Math.ceil((S.outline + S.halo * 1.6) * scale) + 2;
    const w = Math.ceil(px) + pad * 2, h = w;
    const at = alloc(w, h);
    if (!at) { full = true; return null; }
    const k = px / (parts.vb || 24);
    // 光学线宽（ui/icons.js：16 → 2.05、24 → 1.6、32 → 1.45、48 → 1.25 网格单位）
    const lwG = lw || (sz <= 17 ? 2.05 : sz <= 26 ? 1.6 : sz <= 36 ? 1.45 : 1.25);
    const paint = (ctx, col, extra, body) => {
      for (const p of parts) {
        if (p.under && (body || !(S.outline > 0))) continue;   // 底衬：只在带硬描边的风格下画，且不进字身通道
        ctx.save();
        ctx.translate(at.x + pad, at.y + pad); ctx.scale(k, k);
        ctx.globalAlpha = p.half ? 0.5 : 1;
        let path = null;
        try { path = p.circle ? null : new Path2D(p.d); } catch (e) { path = null; }
        if (p.circle) { path = new Path2D(); path.arc(p.circle[0], p.circle[1], p.circle[2], 0, Math.PI * 2); }
        if (!path) { ctx.restore(); continue; }
        if (p.fill || p.under) { ctx.fillStyle = col; ctx.fill(path); if (extra) { ctx.strokeStyle = col; ctx.lineWidth = extra; ctx.lineJoin = 'round'; ctx.stroke(path); } }
        else {
          ctx.strokeStyle = col; ctx.lineWidth = lwG + (extra || 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          if (p.dash && ctx.setLineDash) ctx.setLineDash(p.dash);
          ctx.stroke(path);
        }
        ctx.restore();
      }
    };
    draw(at.x, at.y, w, h, (ctx) => {
      if (S.halo > 0) {
        ctx.shadowColor = 'rgb(0,0,255)'; ctx.shadowBlur = S.halo * scale;
        paint(ctx, 'rgb(0,0,255)', 0);
        ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0;
      }
      if (S.outline > 0) paint(ctx, 'rgb(0,255,0)', S.outline * 2 * scale / k);
      paint(ctx, 'rgb(255,0,0)', 0, true);
    });
    c = { u0: at.x / size, v0: at.y / size, u1: (at.x + w) / size, v1: (at.y + h) / size, w: w / scale, h: h / scale, ox: -pad / scale, oy: -pad / scale, adv: sz };
    cells.set(ck, c);
    stats.glyphs++;
    return c;
  }

  function draw(x, y, w, h, fn) {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = '#000'; g.fillRect(x, y, w, h);
    g.globalCompositeOperation = 'lighter';
    try { fn(g); } finally { g.restore(); }
    markDirty(x, y, w, h);
  }

  /** 把新栅格化的那块传上 GPU（tex 已按 size 建好）。返回传了多少像素。 */
  function upload(gl, tex) {
    if (!cv) return 0;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    if (wantFull) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      wantFull = false; dirty.x0 = dirty.y0 = 1e9; dirty.x1 = dirty.y1 = -1;
      stats.uploads++; stats.upPx += size * size;
      return size * size;
    }
    if (dirty.x1 < 0) return 0;
    const x = Math.max(0, dirty.x0), y = Math.max(0, dirty.y0), w = Math.min(size, dirty.x1) - x, h = Math.min(size, dirty.y1) - y;
    dirty.x0 = dirty.y0 = 1e9; dirty.x1 = dirty.y1 = -1;
    if (w <= 0 || h <= 0) return 0;
    const img = g.getImageData(x, y, w, h);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer));
    stats.uploads++; stats.upPx += w * h;
    return w * h;
  }

  return {
    get size() { return size; },
    get scale() { return scale; },
    get version() { return version; },
    get canRaster() { return !!g; },
    get full() { return full; },
    get pending() { return wantFull || dirty.x1 >= 0; },
    stats,
    /** 设备像素 / 设计像素变了（> 2%）就整张重来；kpx 大时换 2048 的图集。返回是否重来了。 */
    setScale(k) {
      if (!(k > 0)) return false;
      const want = k > 1.3 ? 2048 : 1024;
      if (Math.abs(k - scale) / scale <= 0.02 && want === size) return false;
      scale = k; size = Math.max(size, want);
      reset('scale');
      return true;
    },
    setFonts(f) { Object.assign(fam, f || {}); reset('fonts'); },
    setIcons(fn) { iconsOf = fn || (() => null); reset('icons'); },
    /** 图集满了（一帧里新字太多）：换大一号或清空重来；调用方随后整批重建。 */
    grow() { if (size < 2048) size = 2048; reset('full'); },
    reset, glyph, icon, measure, advance, upload,
    onReset(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** 上下文恢复后整张重传。 */
    lost() { wantFull = true; },
  };
}

/* ───────── 图标路径：src/ui/icons.js 的 SVG 片段 → Path2D 用的部件表 ───────── */
const RX_EL = /<(path|circle)\b([^>]*?)\/?>/g;
const attr = (s, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"').exec(s); return m ? m[1] : null; };
/** inner = TS_ICONS.inner(key) 的标记串 → [{ d, fill, half, circle, dash }]。class：f / a = 实心，h = 半透明，rr / rd（品级托弧）跳过。 */
export function partsFromSvg(inner) {
  const out = [];
  if (!inner) return out;
  RX_EL.lastIndex = 0;
  let m;
  while ((m = RX_EL.exec(inner))) {
    const tag = m[1], a = m[2], cls = (attr(a, 'class') || '').split(/\s+/);
    if (cls.indexOf('rr') >= 0 || cls.indexOf('rd') >= 0) continue;
    const fill = cls.indexOf('f') >= 0 || cls.indexOf('a') >= 0;
    const half = cls.indexOf('h') >= 0;
    const da = attr(a, 'stroke-dasharray');
    const dash = da ? da.split(/[\s,]+/).map(Number).filter((x) => x > 0) : null;
    if (tag === 'circle') out.push({ circle: [+attr(a, 'cx') || 0, +attr(a, 'cy') || 0, +attr(a, 'r') || 0], fill, half, dash });
    else { const d = attr(a, 'd'); if (d) out.push({ d, fill, half, dash }); }
  }
  return out;
}
/** hud/icons.js 的旧表（[[d, 画法], …]；画法 1 = 实心，2 = 底衬）→ 部件表。 */
export function partsFromHud(list) {
  if (!list) return null;
  return list.map((p) => ({ d: p[0], fill: p[1] === 1 || p[1] === true, under: p[1] === 2, half: false, dash: null }));
}
