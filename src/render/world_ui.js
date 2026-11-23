/* 世界层 UI（世界层迁 GPU，图形程序 + 技术美术 2026-11-21；规范 doc/twin-spire/ui/UI动效统一_v1/规范.md §3、§5、§9）
 * 把战斗里"长在世界里"的读数与图形从 DOM 搬进全局舞台：血条（含格挡徽、预计扣血 / 格挡）、状态小标与被动、意图牌、星痕层数、
 * 伏星位、选中 / 合法目标 / 出手者刻环、伤害 / 格挡 / 状态浮字。三批（§5.1）：
 *   under 地面（舞台之后、演员之前，吃环境色 35%、点光、星潮、泛光、LUT、暗角）：刻环、伏星空位刻痕；
 *   over  空中（演员之后、后期之前，环境色 30%、点光、星潮）：意图牌暗晕、星痕胶囊、伏星立牌牌面；
 *   read  读数（后期之后，只吃 12% 环境色 + 30% 点光；不吃 LUT / 暗角 / 颗粒；暗场时按 1 − dim×0.6 淡）：其余全部文字与图标、血条、跳字。
 * 锚点（§5.2）：读数锚槽位（调用方给的静止站位，前冲不跟）；图形锚身体（spec.follow：每帧按演员脚底锚点相对静止站位的位移平移，
 *   含前冲、星魂上浮不算）；整层吃震屏（pass.toDev）与推镜（read 批自己按 vfx.screenFx 缩放，场景批由后期缩放）。
 *
 * 结构：保留式元素表（set(id, type, spec)：值没变不重建）→ 有变化 / 有动画时整批重建实例（CPU 拼 24 float / 实例），
 *   没变化时每帧只画（3 次 drawArraysInstanced）。一个程序，kind 分支（字形 / 圆角矩形 / 血条 / 地面刻环 / 柔光团），不切变体。
 * 命中测试（§5.5、§9）：hitTest(x, y) 按最后一次重建的命中矩形答（意图牌、状态小标、被动、伏星位…），悬停 / 点按由调用方路由到 inspect。
 * 测试钩子：debugList() → 每个元素的类型、位置（设计坐标矩形）、文本、可见性、状态。
 * 帧率：自己没有循环。有动画（跳字、血条滑动、弹一下）时 busy() = true（舞台升动作帧率），播完回待机；省电下舞台只在 busy 时画。
 * 本文件不 import 游戏模块（颜色、图标路径、字体族都由调用方注入），node 里可以带假图集空跑（render.test.mjs）。
 */
import { createGlyphAtlas } from './glyph_atlas.js';

export const WUI_KIND = Object.freeze({ GLYPH: 0, RECT: 1, BAR: 2, RING: 3, BLOB: 4 });
const K = WUI_KIND;
const FL = 24;                                  // 每实例 6 × vec4
const CAP = Object.freeze({ under: 128, over: 384, read: 1600 });
const BATCH = Object.freeze({ under: 0, over: 1, read: 2 });
/** 元素类型的叠放顺序（同批内小的先画）。 */
const Z = Object.freeze({ ring: 0, trap: 1, intent: 2, ename: 2.5, marks: 3, hp: 4, chips: 5, num: 9 });
const NONE4 = Object.freeze([0, 0, 0, 0]);

/* ───────── 缓动（cubic-bezier 二分求值；显示动画用） ───────── */
export function bezier(p) {
  const cx = 3 * p[0], bx = 3 * (p[2] - p[0]) - cx, ax = 1 - cx - bx, cy = 3 * p[1], by = 3 * (p[3] - p[1]) - cy, ay = 1 - cy - by;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 18; i++) { const v = ((ax * t + bx) * t + cx) * t; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return ((ay * t + by) * t + cy) * t;
  };
}
const EASE = {
  enter: bezier([0.16, 0.84, 0.3, 1]), exit: bezier([0.5, 0, 0.84, 0.3]), impact: bezier([0.2, 1.65, 0.42, 1]), linear: (x) => (x < 0 ? 0 : x > 1 ? 1 : x),
};
/** 关键帧插值：kf = [[offset, v0, v1, …], …]（offset 0..1 升序），p = 已缓动的进度。写进 out。 */
function kfAt(kf, p, out) {
  let i = 0;
  while (i < kf.length - 2 && p > kf[i + 1][0]) i++;
  const a = kf[i], b = kf[Math.min(i + 1, kf.length - 1)];
  const u = b[0] > a[0] ? Math.min(1, Math.max(0, (p - a[0]) / (b[0] - a[0]))) : 1;
  for (let j = 1; j < a.length; j++) out[j - 1] = a[j] + (b[j] - a[j]) * u;
  return out;
}
/* 跳字 / 浮签的关键帧（与 fx/dom.js 的 KF.num / numBig / label 同形：[offset, 上移 px, 缩放, 不透明度]）。 */
const KF_NUM = [[0, 0, 0.5, 0], [0.14, -16, 1.12, 1], [0.4, -26, 1, 1], [1, -70, 0.96, 0]];
const KF_BIG = [[0, 0, 0.5, 0], [0.12, -20, 1.3, 1], [0.42, -30, 1.04, 1], [1, -78, 1, 0]];
const KF_LBL = [[0, 6, 0.9, 0], [0.15, 0, 1, 1], [0.7, -10, 1, 1], [1, -22, 1, 0]];
const TMP3 = [0, 0, 0];

/**
 * @param {object} o
 *   doc      document（图集栅格化用；没有就不画字，只算布局）
 *   color    (tokenName) → [r, g, b, a]（调用方读令牌；缺省白）
 *   fonts    { num, ui }（CSS font-family 串）
 *   atlas    注入图集（单测）
 *   report   (e) → void
 */
export function createWorldUI(o) {
  o = o || {};
  const report = o.report || ((e) => { if (typeof console !== 'undefined') console.error(e); });
  const atlas = o.atlas || createGlyphAtlas({ doc: o.doc, fonts: o.fonts });
  let colorOf = o.color || (() => null);
  const colCache = new Map();
  function C(name) {
    if (!name) return NONE4;
    if (Array.isArray(name)) return name;
    let c = colCache.get(name);
    if (!c) { c = colorOf(name) || [1, 1, 1, 1]; colCache.set(name, c); }
    return c;
  }
  const els = new Map();          // id → { id, type, ref, key, spec, anims: Map, seq }
  let order = [];                 // 按 Z 排好的元素（集合变了才重排）
  let orderDirty = true;
  let dirty = true;               // 需要重建实例
  let clock = 0;                  // 世界层时钟（ms，由舞台帧推进 × 速率）
  let rate = 1;
  let enabled = false;            // 在画（舞台在、画质不是 low、上下文正常）
  let anchorFn = null;            // (ref, part, out) → bool：图形锚身体
  const nums = [];                // 跳字（池化：对象复用，最多 48）
  const NUM_MAX = 48;
  let seq = 0;

  // 实例缓冲：三批各一段 → 打包时拼进 inst（under | over | read）
  const B = {
    under: { a: new Float32Array(CAP.under * FL), n: 0, cap: CAP.under },
    over: { a: new Float32Array(CAP.over * FL), n: 0, cap: CAP.over },
    read: { a: new Float32Array(CAP.read * FL), n: 0, cap: CAP.read },
  };
  const inst = { byteLength: (CAP.under + CAP.over + CAP.read) * FL * 4 };   // GPU 缓冲大小（三批固定偏移）
  const packed = { under: 0, over: 0, read: 0, version: 0 };
  let hits = [];                  // 命中矩形（最后一次重建）
  let dbg = [];                   // 调试清单（最后一次重建）
  const follow = new Map();       // ref → { dx, dy }（这一帧的身体位移）
  const FOLLOW_OUT = { x: 0, y: 0 };
  const listeners = new Set();
  let overflow = 0;
  let atlasVer = atlas.version;
  atlas.onReset(() => { dirty = true; });

  /* ───────── 写实例 ───────── */
  function put(bn, kind, x, y, w, h, alpha, p0, p1, c1, c2, e0, e1, e2, e3, c3) {
    const b = B[bn];
    if (b.n >= b.cap) { overflow++; return; }
    const a = b.a, i = b.n * FL;
    a[i] = x; a[i + 1] = y; a[i + 2] = w; a[i + 3] = h;
    a[i + 4] = kind; a[i + 5] = alpha; a[i + 6] = p0; a[i + 7] = p1;
    a[i + 8] = c1[0]; a[i + 9] = c1[1]; a[i + 10] = c1[2]; a[i + 11] = c1[3];
    a[i + 12] = c2[0]; a[i + 13] = c2[1]; a[i + 14] = c2[2]; a[i + 15] = c2[3];
    a[i + 16] = e0; a[i + 17] = e1; a[i + 18] = e2; a[i + 19] = e3;
    a[i + 20] = c3[0]; a[i + 21] = c3[1]; a[i + 22] = c3[2]; a[i + 23] = c3[3];
    b.n++;
  }
  /** 圆角矩形：fill；border 宽 bw（向内）颜色 bc；外圈 ow（向外，box-shadow spread）颜色 oc；上沿内高光 hi px（颜色 bc，bw = 0 时）。 */
  function rect(bn, x, y, w, h, r, fill, bw, bc, ow, oc, hi, alpha) {
    put(bn, K.RECT, x, y, w, h, alpha == null ? 1 : alpha, r, bw || 0, fill, bc || NONE4, ow || 0, hi || 0, 0, 0, oc || NONE4);
  }
  /** 字形 / 图标格：cell（图集格）放在 (x, y)（= 格的左上角，设计 px），s = 缩放（绕 px, py）。 */
  function cellAt(bn, cell, x, y, s, px, py, body, outC, halo, alpha, snap) {
    if (!cell) return;
    let X = x, Y = y, Wd = cell.w, Ht = cell.h;
    if (s !== 1) { X = px + (x - px) * s; Y = py + (y - py) * s; Wd *= s; Ht *= s; }
    put(bn, K.GLYPH, X, Y, Wd, Ht, alpha, snap && s === 1 ? 1 : 0, 0, body, outC || NONE4, cell.u0, cell.v0, cell.u1, cell.v1, halo || NONE4);
  }
  /* 文字基线：数字字体（TS Num）大写高约 0.7 em → 基线在中心下 0.35 em；中文（TS Sans，字身 0.88 / 0.12 em）→ 0.38 em。 */
  const BASE = { n6: 0.35, u5: 0.38, u4: 0.38 };
  /** 一段文字，左端 x、竖直中心 cy；返回宽（设计 px）。t = { f, size, style, body, out, halo, alpha, ls, s, px, py, snap }。 */
  function textRun(bn, str, x, cy, t) {
    const f = t.f, sz = t.size, ls = t.ls || 0;
    const by = cy + sz * (BASE[f] || 0.36);
    let pen = x;
    const s = t.s == null ? 1 : t.s;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const a = atlas.advance(f, ch, sz);
      if (ch !== ' ') {
        const g = atlas.glyph(f, ch, sz, t.style || 'none');
        if (g) cellAt(bn, g, pen + g.ox, by + g.oy, s, t.px == null ? x : t.px, t.py == null ? cy : t.py, t.body, t.out, t.halo, t.alpha == null ? 1 : t.alpha, t.snap !== false);
      }
      pen += a + ls * sz;
    }
    return str.length ? pen - x - ls * sz : 0;
  }
  function textW(f, str, sz, ls) { return atlas.measure(f, str, sz, ls || 0); }
  /** 图标（方形 sz），左上角 (x, y)。ol = 深色硬描边的颜色（给了就走 ico 风格：硬描边 + 细晕，凛的冰系状态用；UI 图标 2026-11-23）。 */
  function iconAt(bn, key, x, y, sz, col, style, s, px, py, alpha, lw, ol) {
    const st = ol ? 'ico' : style || 'ic';
    const c = atlas.icon(key, sz, st, lw || 0);
    if (!c) return false;
    cellAt(bn, c, x + c.ox, y + c.oy, s == null ? 1 : s, px == null ? x + sz / 2 : px, py == null ? y + sz / 2 : py, col, ol || NONE4, st === 'ich' || st === 'ico' ? HALO_ICON : NONE4, alpha == null ? 1 : alpha, true);
    return true;
  }
  let HALO_ICON = NONE4;

  /* ───────── 动画 ───────── */
  function anim(el, name, a) {
    if (!el.anims) el.anims = new Map();
    a.t0 = clock + (a.delay || 0); a.dur = Math.max(1, a.dur || 1);
    el.anims.set(name, a);
    dirty = true;
    return a;
  }
  /** 动画进度 0..1（没开始 = 0，没有 = -1）。 */
  function prog(el, name) {
    const a = el.anims && el.anims.get(name);
    if (!a) return -1;
    return Math.min(1, Math.max(0, (clock - a.t0) / a.dur));
  }
  function liveAnims(el) {
    if (!el.anims || !el.anims.size) return false;
    let live = false;
    for (const [n, a] of el.anims) { if (clock - a.t0 >= a.dur) { if (a.keep !== true) el.anims.delete(n); } else live = true; }
    return live;
  }

  /* ───────── 血条（read）：瓷口沿 + 靛槽 + 填充 + 白色滞后段 + 预计扣血段；格挡徽 + 数字；"+N 格挡"预览 ───────── */
  function hpState(el, sp) {
    // 显示值：填充 dur 短（t2）、滞后条等 t3 再追（t4），都 × k（= 1 / 演出速度）；重定向时从当前显示值出发（CSS transition 的等价）
    const st = el.st || (el.st = { f: -1, lag: -1, fa: null, la: null });
    const f = sp.max > 0 ? Math.max(0, Math.min(1, sp.hp / sp.max)) : 0;
    if (st.f < 0) { st.f = f; st.lag = f; st.target = f; return st; }
    if (st.target !== f) {
      const cf = curVal(el, 'hpF', st.f), cl = curVal(el, 'hpL', st.lag);
      st.f = f; st.lag = f; st.target = f;
      const k = sp.k > 0 ? sp.k : 0;
      if (k > 0) {
        anim(el, 'hpF', { from: cf, to: f, dur: (sp.durF || 160) * k, ease: 'enter' });
        anim(el, 'hpL', { from: cl, to: f, dur: (sp.durL || 400) * k, delay: (sp.durD || 240) * k, ease: 'enter', hold: cl });
      } else { if (el.anims) { el.anims.delete('hpF'); el.anims.delete('hpL'); } }
    }
    return st;
  }
  function curVal(el, name, rest) {
    const a = el.anims && el.anims.get(name);
    if (!a) return rest;
    if (clock < a.t0) return a.hold != null ? a.hold : a.from;
    const p = Math.min(1, (clock - a.t0) / a.dur);
    return a.from + (a.to - a.from) * (EASE[a.ease] || EASE.enter)(p);
  }
  function buildHp(el, sp) {
    const st = hpState(el, sp);
    if (!sp.show) return null;
    const x = sp.x, y = sp.y, w = sp.w, h = sp.h, al = sp.alpha == null ? 1 : sp.alpha;
    const out = { texts: [] };
    if (!sp.down) {
      const f = curVal(el, 'hpF', st.f), lag = Math.max(f, curVal(el, 'hpL', st.lag));
      const flags = (sp.local ? 1 : 0) + (sp.lethal ? 2 : 0);
      put('read', K.BAR, x, y, w, h, al, flags, h / 2, C(sp.player ? '--hp-player' : '--hp-enemy'), C('--hp-lag'),
        f, lag, sp.pv ? sp.pv[0] : 0, sp.pv ? sp.pv[1] : 0, C(sp.lethal ? '--danger' : '--hp-preview'));
      const txt = sp.hp + '/' + sp.max, tw = textW('n6', txt, 15);
      textRun('read', txt, x + (w - tw) / 2, y + h / 2, { f: 'n6', size: 15, style: 'halo', body: C('--text-on-indigo'), halo: C('--text-halo-dark'), alpha: al });
      out.texts.push({ t: txt, size: 15 });
      out.text = txt; out.textW = tw;
      // 格挡徽（血条左侧，靛底上的实心盾 + 墨字）；弹一下：1.4 → 1（t3 · impact）
      if (sp.block > 0 && sp.blk) {
        const b = sp.blk, pp = prog(el, 'blkPop'), sc = pp >= 0 && pp < 1 ? 1.4 + (1 - 1.4) * EASE.impact(pp) : 1;
        const cx = b.x + b.s / 2, cy = b.y + b.s / 2;
        iconAt('read', 'h:block', b.x, b.y, b.s, C('--block'), 'ic', sc, cx, cy, al, 1.7);
        const bt = String(sp.block), bw = textW('n6', bt, 15);
        textRun('read', bt, cx - bw / 2, cy, { f: 'n6', size: 15, style: 'none', body: C('--block-ink'), alpha: al, s: sc, px: cx, py: cy });
        out.texts.push({ t: bt, size: 15 });
        out.block = sp.block;
      }
      if (sp.bpv > 0 && sp.bpvAt) {
        const t = '+' + sp.bpv, tw2 = textW('n6', t, 15);
        textRun('read', t, sp.bpvAt.right - tw2, sp.bpvAt.cy, { f: 'n6', size: 15, style: 'halo', body: C('--block'), halo: C('--text-halo-dark'), alpha: al });
        out.texts.push({ t, size: 15 });
        out.bpv = sp.bpv;
      }
    }
    return out;
  }

  /* ───────── 状态行（read）：图标 + 层数 + 识别色圆点；被动 = 一行眉题字 ───────── */
  function buildChips(el, sp) {
    if (!sp.show || !sp.items || !sp.items.length) return { list: [] };
    let x = sp.x;
    const cy = sp.y + sp.h / 2, al = sp.alpha == null ? 1 : sp.alpha, list = [];
    for (const it of sp.items) {
      const x0 = x;
      if (it.more) {   // 能力小标折叠"+N"（局内 UI 岗 2026-11-22，合体技引导 v2 · Q4）
        const t = it.more, tw = textW('n6', t, 15);
        textRun('read', t, x, cy, { f: 'n6', size: 15, style: 'halo', body: C('--gold-bright'), halo: C('--text-halo-dark'), alpha: al });
        x += tw;
        list.push({ type: 'chip', key: it.key, x: x0, y: sp.y, w: tw, h: sp.h, text: t, texts: [{ t, size: 15 }] });
      } else if (it.passive) {
        const t = it.passive, tw = textW('u4', t, 17, 0.12);
        textRun('read', t, x, cy, { f: 'u4', size: 17, style: 'halo', body: C('--text-on-indigo-dim'), halo: C('--text-halo-dark'), alpha: al, ls: 0.12 });
        x += tw;
        list.push({ type: 'passive', key: it.key, x: x0, y: sp.y, w: tw, h: sp.h, text: t, texts: [{ t, size: 17 }] });
      } else {
        const big = it.big, isz = big ? 20 : it.pw ? 14 : 16, vsz = big ? 20 : 15;
        if (it.pw) { rect('read', x - 2, cy - isz / 2 - 2, isz + 4, isz + 4, isz / 2 + 2, C('--indigo'), 0, null, 1.5, C('--gold-bright'), 0, al * 0.92); }   // 能力：图标外一圈金线
        iconAt('read', it.icon || it.key, x, cy - isz / 2, isz, C(it.iconCol), 'ich', 1, null, null, al, it.lw || 0, it.ol ? C(it.ol) : null);
        x += isz + (it.pw ? 4 : 2);
        const t = it.value == null ? '' : String(it.value);
        if (t) {
          const tw = textW('n6', t, vsz);
          textRun('read', t, x, cy, { f: 'n6', size: vsz, style: 'halo', body: C(it.col || '--text-on-indigo'), halo: C('--text-halo-dark'), alpha: al });
          x += tw;
        }
        if (it.dot) { rect('read', x + 1, cy - 4.5, 9, 9, 4.5, C(it.dot), 0, null, 0, null, 0, al); x += 10; }
        list.push({ type: 'chip', key: it.key, x: x0, y: sp.y, w: x - x0, h: sp.h, text: t, dot: it.dot || null, texts: t ? [{ t, size: vsz }] : [] });
      }
      x += 8;
    }
    return { list };
  }

  /* ───────── 意图牌：暗晕（over）+ 图标 / 蓄力 / 数字 / 目标色点 / 附带（read）───────── */
  const IT = [0, 0, 0];
  function buildIntent(el, sp) {
    if (!sp.show) return null;
    // 出现：淡入 + 上移 8（t3 · enter）；数字变了：弹 1 → 1.3 → 1（t3）；揭晓：目标点 1.8 → 1（t3 · impact）
    let al = sp.alpha == null ? 1 : sp.alpha, dy = 0;
    const pi = prog(el, 'intro');
    if (pi >= 0 && pi < 1) { const e = EASE.enter(pi); al *= e; dy = 8 * (1 - e); }
    // 打断（蓄力被打断 / 星锁失衡）：左右震 + 亮金描边一闪（t3，战斗视觉岗 2026-11-22）
    const pk = prog(el, 'crack'), cracking = pk >= 0 && pk < 1;
    const x = sp.x + (cracking ? Math.sin(pk * 36) * 5 * (1 - pk) : 0), y = sp.y + dy, w = sp.w, h = sp.h, cy = y + h / 2;
    put('over', K.BLOB, x, y, w, h, al, sp.lit ? 0.6 : 0.55, 0, C(sp.lit ? '--indigo-2' : '--text-halo-dark'), C('--hp-track'), 0, 0, 0, 0, NONE4);
    // 蓄力（战斗视觉岗 2026-11-22）：chgN = 几轮敌方回合后放（1 = 这一轮；0 = 不在蓄力）。描边：这一轮 = 警示红、下一轮 = 亮金；
    // 左端倒计时圆章；牌下 4 px 条 = 打断进度（chgFill 0..1，有打断条件时）或蓄力进度（两格）。全静态，不起循环。
    const cn = sp.chgN | 0, cCol = C(cn === 1 ? '--danger' : '--gold-bright');
    if (cn) {
      rect('over', x - 1, y - 1, w + 2, h + 2, 12, NONE4, 2, cCol, 0, null, 0, al * 0.95);
      const by = y + h + 2;
      rect('over', x + 6, by, w - 12, 4, 2, C('--hp-track'), 0, null, 0, null, 0, al);
      if (sp.chgFill >= 0) rect('read', x + 6, by, (w - 12) * Math.min(1, sp.chgFill), 4, 2, C(sp.chgOk ? '--gold-bright' : '--c-p1'), 0, null, 0, null, 0, al);
      else { const sw = (w - 12 - 3) / 2; for (let i = 0; i < 3 - cn; i++) rect('read', x + 6 + i * (sw + 3), by, sw, 4, 2, cCol, 0, null, 0, null, 0, al); }
    }
    if (cracking) rect('over', x - 2, y - 2, w + 4, h + 4, 13, NONE4, 2, C('--gold-bright'), 0, null, 0, al * (1 - pk));
    // 先量总宽，再居中排（flex center，gap 4，左右 padding 6）
    const parts = [];
    parts.push({ k: 'icon', w: 22 });
    if (sp.charged && !cn) parts.push({ k: 'chg', w: textW('n6', '✦', 15) });   // 蓄力圆章在时它就代替 ✦
    if (sp.num) parts.push({ k: 'num', w: textW('n6', sp.num, 20) });
    if (sp.target === 'p1' || sp.target === 'p2') parts.push({ k: 'dot', w: 12 });
    else if (sp.target === '?') parts.push({ k: 'q', w: textW('u5', '？', 15) });
    else if (sp.target === 'both') parts.push({ k: 'both', w: 23 });
    const ex = sp.extra || [];
    if (ex.length) parts.push({ k: 'ext', w: ex.length * 14 + (ex.length - 1) });
    let tw = 0;
    for (const p of parts) tw += p.w;
    tw += (parts.length - 1) * 4;
    let px = cn ? Math.max(x + 24, x + (w - tw) / 2 + 4) : x + (w - tw) / 2;   // 蓄力：内容让到圆章右边（够宽时仍大致居中）
    const texts = [];
    if (cn) {   // 倒计时圆章（数字 = 还有几轮敌方回合）
      rect('read', x + 3, cy - 9, 18, 18, 9, cn === 1 ? C('--danger') : C('--indigo'), 0, null, 1.5, cCol, 0, al);
      textRun('read', String(cn), x + 12 - textW('n6', String(cn), 13) / 2, cy, { f: 'n6', size: 13, style: 'none', body: C('--text-on-indigo'), alpha: al });
      texts.push({ t: String(cn), size: 13 });
    }
    const pn = prog(el, 'numPulse'), ns = pn >= 0 && pn < 1 ? kfAt([[0, 1], [0.4, 1.3], [1, 1]], pn, IT)[0] : 1;
    const pt = prog(el, 'tgtPop'), ts = pt >= 0 && pt < 1 ? 1.8 + (1 - 1.8) * EASE.impact(pt) : 1;
    for (const p of parts) {
      if (p.k === 'icon') iconAt('read', sp.icon, px, cy - 11, 22, C(sp.iconCol), 'ic', 1, null, null, al, sp.iconLw || 0, sp.iconOl ? C(sp.iconOl) : null);
      else if (p.k === 'chg') textRun('read', '✦', px, cy, { f: 'n6', size: 15, style: 'halo', body: C('--gold-bright'), halo: C('--text-halo-dark'), alpha: al });
      else if (p.k === 'num') { textRun('read', sp.num, px, cy, { f: 'n6', size: 20, style: 'halo', body: C(sp.lit ? '--gold-bright' : '--text-on-indigo'), halo: C('--text-halo-dark'), alpha: al, s: ns, px: px + p.w / 2, py: cy }); texts.push({ t: sp.num, size: 20 }); }
      else if (p.k === 'dot') rect('read', px + 6 - 6 * ts, cy - 6 * ts, 12 * ts, 12 * ts, 6 * ts, C(sp.target === 'p1' ? '--c-p1' : '--c-p2'), 0, null, 2, C('--indigo-3'), 0, al);
      else if (p.k === 'q') { textRun('read', '？', px, cy, { f: 'u5', size: 15, style: 'halo', body: C('--c-unknown'), halo: C('--text-halo-dark'), alpha: al }); texts.push({ t: '？', size: 15 }); }
      else if (p.k === 'both') { rect('read', px, cy - 5, 10, 10, 5, C('--c-p1'), 0, null, 2, C('--indigo-3'), 0, al); rect('read', px + 13, cy - 5, 10, 10, 5, C('--c-p2'), 0, null, 2, C('--indigo-3'), 0, al); }
      else if (p.k === 'ext') { let ex0 = px; for (let i = 0; i < ex.length; i++) { iconAt('read', ex[i].icon, ex0, cy - 7, 14, C(ex[i].col), 'ic', 1, null, null, al, ex[i].lw || 0); ex0 += 15; } }
      px += p.w + 4;
    }
    return { textW: tw, texts, text: sp.num || '', y };
  }

  /* ───────── 敌人名字（头顶；战斗视觉岗 2026-11-22，制作人"名字显示在敌人头顶"）：意图牌同款无边暗晕（over）+ 瓷白字带暗描边（read）；
   * 首领阶段 sub 用亮金接在后面。亮底（白瓷台面）靠暗晕 + 暗描边托住，暗底靠瓷白字本身；静止零动画。cx = 中心、y = 顶边。 ───────── */
  function buildName(el, sp) {
    if (!sp.show || !sp.text) return null;
    const al = sp.alpha == null ? 1 : sp.alpha, fs = sp.size || 17, sub = sp.sub || '';
    const w1 = textW('u5', sp.text, fs), w2 = sub ? textW('u5', sub, fs) : 0, tw = w1 + w2;
    const w = tw + 16, h = fs + 8, x = sp.cx - w / 2, y = sp.y, cy = y + h / 2;
    put('over', K.BLOB, x, y, w, h, al, 0.55, 0, C('--text-halo-dark'), C('--hp-track'), 0, 0, 0, 0, NONE4);
    const tx = sp.cx - tw / 2;
    textRun('read', sp.text, tx, cy, { f: 'u5', size: fs, style: 'halo', body: C('--text-on-indigo'), halo: C('--text-halo-dark'), alpha: al });
    if (sub) textRun('read', sub, tx + w1, cy, { f: 'u5', size: fs, style: 'halo', body: C('--gold-bright'), halo: C('--text-halo-dark'), alpha: al });
    return { x, y, w, h, textW: tw + 16, texts: [{ t: sp.text + sub, size: fs }], text: sp.text + sub };
  }

  /* ───────── 星痕层数牌：靛胶囊（over）+ "✦a ✦b"（read）；跟身体 ───────── */
  function buildMarks(el, sp, off) {
    if (!sp.show) return null;
    const pp = prog(el, 'pulse'), big = el.anims && el.anims.get('pulse') && el.anims.get('pulse').big;
    const s = pp >= 0 && pp < 1 ? kfAt([[0, 1], [0.35, big ? 1.35 : 1.18], [1, 1]], EASE.enter(pp), IT)[0] : 1;
    const cx = sp.cx + off.dx, cy = sp.cy + off.dy, w = sp.w * s, h = sp.h * s, al = sp.alpha == null ? 1 : sp.alpha;
    rect('over', cx - w / 2, cy - h / 2, w, h, h / 2, C('--indigo'), 0, C('--indigo-3'), 0, null, 1, al);
    const ta = '✦' + (sp.p1 | 0), tb = '✦' + (sp.p2 | 0);
    const wa = textW('n6', ta, 15), wb = textW('n6', tb, 15), tw = wa + 8 + wb;
    const x0 = cx - tw / 2;
    textRun('read', ta, x0, cy, { f: 'n6', size: 15, style: 'none', body: C('--c-p1'), alpha: al * (sp.p1 ? 1 : sp.zeroA), s, px: cx, py: cy });
    textRun('read', tb, x0 + wa + 8, cy, { f: 'n6', size: 15, style: 'none', body: C('--c-p2'), alpha: al * (sp.p2 ? 1 : sp.zeroA), s, px: cx, py: cy });
    return { x: cx - sp.w / 2, y: cy - sp.h / 2, textW: tw, texts: [{ t: ta, size: 15 }, { t: tb, size: 15 }], text: ta + ' ' + tb };
  }

  /* ───────── 伏星位：空 = 地面刻痕（under）；盖着 = 靛釉立牌 + 盖牌人色口沿（over）+ 纹章 / 牌名 / 剩余回合点（read）───────── */
  function buildTrap(el, sp) {
    if (!sp.show) return null;
    const x = sp.x, y = sp.y, w = sp.w, h = sp.h, cx = x + w / 2;
    let al = sp.alpha == null ? 1 : sp.alpha;
    const pf = prog(el, 'fade');
    if (pf >= 0 && pf < 1) al *= pf;
    if (sp.state !== 'down') {
      // 空位：椭圆刻线（50% × 13%，在 92% 高处）+ 中心点（18% × 5%）
      put('under', K.RING, cx - w * 0.5, y + h * 0.92 - h * 0.13, w, h * 0.26, al, 0.16, 3, C('--trap-empty'), NONE4, 0, 0, 0, 0, C('--trap-empty'));
    }
    // 翻开：背面 scaleX 1 → 0（0–22%），亮面 0 → 1（22–44%）停到 80% 再淡出（t5）
    const pfl = prog(el, 'flip');
    const flipping = pfl >= 0 && pfl < 1;
    if (sp.style === 'aim' && sp.aimAt) return buildAim(el, sp, al, pfl, flipping);
    if (sp.state === 'down' || flipping) {
      let sx = 1, up = 0, upA = 1;
      if (flipping) {
        sx = pfl < 0.22 ? 1 - pfl / 0.22 : 0;
        up = pfl < 0.22 ? 0 : pfl < 0.44 ? (pfl - 0.22) / 0.22 : 1;
        upA = pfl < 0.8 ? 1 : 1 - (pfl - 0.8) / 0.2;
      }
      const pp = prog(el, 'pop'), ps = pp >= 0 && pp < 1 ? 0.6 + 0.4 * EASE.impact(pp) : 1, pa = pp >= 0 && pp < 1 ? Math.min(1, pp * 1.6) : 1;
      const by = el.lastBy || sp.by;
      if (sp.by) el.lastBy = sp.by;
      const pc = by === 'p2' ? '--c-p2' : '--c-p1';
      const face = (s, bg, ink, glyphCol, a) => {
        if (s <= 0.01 || a <= 0) return;
        const ww = w * s * ps, hh = h * ps;
        rect('over', cx - ww / 2, y + h / 2 - hh / 2, ww, hh, 6, C(bg), 2, C(pc), 0, null, 0, al * a * pa);
        // 内容（竖排：纹章 9 + 两个字 15）；只在没压扁时画（压扁中的牌面只剩底）
        if (s > 0.5) {
          const ga = al * a * pa * Math.min(1, (s - 0.5) * 4);
          const gy = y + h / 2 - 20 * ps;
          iconAt('read', 'g:trap', cx - 4.5, gy, 9, C(glyphCol), 'ic', ps, cx, y + h / 2, ga);
          const name = sp.name || '';
          for (let i = 0; i < name.length; i++) {
            const ch = name[i], cw = textW('u5', ch, 15);
            textRun('read', ch, cx - cw / 2, gy + 9 + 1.2 + 7.5 + i * 15, { f: 'u5', size: 15, style: 'none', body: C(ink), alpha: ga, s: ps, px: cx, py: y + h / 2 });
          }
        }
      };
      if (sp.state === 'down' || pfl < 0.22) face(sx, '--trap-down-bg', '--text-on-indigo-dim', '--t-trap', 1);
      if (flipping && up > 0) face(up, '--trap-up-bg', '--text-on-gold', pc, upA);
      // 剩余回合点（右上角，竖排 4 px 圆点）
      if (!flipping && sp.state === 'down' && sp.left > 0) {
        for (let i = 0; i < Math.min(2, sp.left); i++) rect('read', x + w - 6, y + 2 + i * 6, 4, 4, 2, C(pc), 0, null, 0, null, 0, al * pa);
      }
    }
    // 悬停 / 合法 / 正指着：口沿外 2 px 一圈细线（金暗 1 px / 亮金 2 px）
    if (sp.ring) {
      const tgt = sp.ring === 'target', lw = tgt ? 2 : 1, g = 2;
      rect('over', x - g - lw, y - g - lw, w + 2 * (g + lw), h + 2 * (g + lw), 6 + g + lw, NONE4, lw, C(tgt ? '--gold-bright' : '--gold-dim'), 0, null, 0, al);
    }
    return { texts: sp.state === 'down' && sp.name ? [{ t: sp.name, size: 15 }] : [], text: sp.state === 'down' ? sp.name || '' : '', textW: 15 };
  }

  /** 准星（进攻类伏星：trap.when 不是"被攻击时"）：持有者侧前方偏高的一枚准星环 + 细十字，盖牌人识别色。
   *  直径 D = aimAt.w：暗晕底（同血条数字的靛外晕）→ 2 px 环 → 四段细十字（中心留空、两端出环）→ 中心 3 px 点；朝敌一侧的横段长一截（指向）。
   *  盖下 = pop（0.6 → 1）；翻开 = 先收紧到 0.82（0–20%）再放大到 1.6 淡出（瞄准线由特效配方从 anchor(trap) 拉，这里不画）。静止零动画。 */
  function buildAim(el, sp, al, pfl, flipping) {
    const A = sp.aimAt;
    const down = sp.state === 'down';
    if (!down && !flipping) return { x: sp.x, y: sp.y, w: sp.w, h: sp.h, texts: [], text: '', textW: 0 };   // 空位：只有槽位刻线（上面已画）
    const by = el.lastBy || sp.by;
    if (sp.by) el.lastBy = sp.by;
    const pcol = C(by === 'p2' ? '--c-p2' : '--c-p1');
    const pp = prog(el, 'pop');
    let s = pp >= 0 && pp < 1 ? 0.6 + 0.4 * EASE.impact(pp) : 1, a = al * (pp >= 0 && pp < 1 ? Math.min(1, pp * 1.6) : 1);
    if (flipping) {
      s = pfl < 0.2 ? 1 - 0.18 * (pfl / 0.2) : 0.82 + 0.78 * EASE.enter((pfl - 0.2) / 0.8);
      a *= pfl < 0.35 ? 1 : 1 - (pfl - 0.35) / 0.65;
    }
    if (a <= 0.003) return { x: A.x, y: A.y, w: A.w, h: A.h, texts: [], text: '', textW: 0 };
    const cx = A.x + A.w / 2, cy = A.y + A.h / 2, R = A.w / 2 * s, dir = sp.dir < 0 ? -1 : 1;
    const halo = C('--text-halo-dark');
    // 暗晕底：与准星同大的圆，半透明（压住背景，准星在亮背景上也读得出；DOM 回退是同大的径向渐变）
    rect('over', cx - R, cy - R, 2 * R, 2 * R, R, halo, 0, null, 0, null, 0, a * 0.7);
    // 环
    const rr = R - 3;
    rect('over', cx - rr, cy - rr, 2 * rr, 2 * rr, rr, NONE4, 2, pcol, 0, null, 0, a);
    // 细十字：中心留空 0.34 R，外端出环到 1.22 R；朝敌一侧横段出到 1.55 R
    const t = 1.5, g = R * 0.34, o = R * 1.22, oF = R * 1.55;
    const seg = (x0, y0, x1, y1) => rect('over', Math.min(x0, x1) - (x0 === x1 ? t / 2 : 0), Math.min(y0, y1) - (y0 === y1 ? t / 2 : 0),
      x0 === x1 ? t : Math.abs(x1 - x0), y0 === y1 ? t : Math.abs(y1 - y0), t / 2, pcol, 0, null, 1, halo, 0, a);
    seg(cx, cy - o, cx, cy - g); seg(cx, cy + g, cx, cy + o);
    seg(cx - dir * o, cy, cx - dir * g, cy); seg(cx + dir * g, cy, cx + dir * oF, cy);
    rect('over', cx - 1.5, cy - 1.5, 3, 3, 1.5, pcol, 0, null, 1, halo, 0, a);
    // 剩余回合点：环右上外侧（与立牌同位置语义：右上角）
    if (!flipping && down && sp.left > 0) {
      for (let i = 0; i < Math.min(2, sp.left); i++) rect('read', cx + R * 0.78 + i * 6, cy - R - 2, 4, 4, 2, pcol, 1, halo, 0, null, 0, a);
    }
    // 悬停 / 正被指着：环外 3 px 一圈（金暗 1 px / 亮金 2 px）
    if (sp.ring && down) {
      const tgt = sp.ring === 'target', lw = tgt ? 2 : 1, ro = R + 3 + lw;
      rect('over', cx - ro, cy - ro, 2 * ro, 2 * ro, ro, NONE4, lw, C(tgt ? '--gold-bright' : '--gold-dim'), 0, null, 0, al);
    }
    return { x: A.x, y: A.y, w: A.w, h: A.h, texts: [], text: down ? sp.name || '' : '', textW: 0 };
  }

  /* ───────── 地面刻环（under）：合法目标 / 正被瞄准 / 出手者 / 本机瞄准聚焦 ───────── */
  const RING_STYLE = { legal: 0, targeted: 1, focus: 1, acting: 2, aim: 1 };
  function buildRing(el, sp, off) {
    if (!sp.show) return null;
    const tight = sp.mode === 'targeted' || sp.mode === 'aim' ? 0.86 : 1;
    const rx = sp.rx * tight, ry = sp.ry * tight, cx = sp.cx + off.dx, cy = sp.cy + off.dy;
    put('under', K.RING, cx - rx, cy - ry, rx * 2, ry * 2, sp.alpha == null ? 1 : sp.alpha, sp.lw || 2, RING_STYLE[sp.mode] || 0,
      C(sp.col), NONE4, sp.mode === 'targeted' || sp.mode === 'aim' ? 1 : 0, sp.ticks ? 1 : 0, sp.glow || 0.5, 0, NONE4);
    return { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 };
  }

  /* ───────── 跳字（read，瞬时）───────── */
  const NK = [0, 0, 0];
  function buildNums() {
    let live = 0;
    for (let i = 0; i < nums.length; i++) {
      const n = nums[i];
      if (!n.on) continue;
      const t = clock - n.t0;
      if (t >= n.dur) { n.on = false; continue; }
      live++;
      if (t < 0) continue;
      const kf = n.label ? KF_LBL : n.big ? KF_BIG : KF_NUM;
      kfAt(kf, n.ease(t / n.dur), NK);
      const dy = NK[0], s = NK[1], a = NK[2];
      n.alpha = a; n.cy = n.y + dy;
      if (a <= 0.003) continue;
      // 关键字（"格挡"小字）+ 数值，整体以 (x, y) 为中心
      const cx = n.x, cy = n.y + dy;
      const tot = n.w;
      let x = cx - tot / 2;
      if (n.key) {
        textRun('read', n.key, x, cy - n.size * 0.18, { f: 'u5', size: n.kSize, style: n.style, body: n.body, out: n.out, halo: n.halo, alpha: a, ls: 0.08, s, px: cx, py: cy, snap: false });
        x += n.kW + n.size * 0.25;
      }
      textRun('read', n.text, x, cy, { f: n.f, size: n.size, style: n.style, body: n.body, out: n.out, halo: n.halo, alpha: a, ls: n.ls, s, px: cx, py: cy, snap: false });
    }
    return live;
  }

  /* ───────── 重建 ───────── */
  function sortOrder() {
    order = [...els.values()].sort((a, b) => (Z[a.type] - Z[b.type]) || (a.seq - b.seq));
    orderDirty = false;
  }
  let numLive = 0, animLive = false, builds = 0;
  function build() {
    if (atlas.version !== atlasVer) atlasVer = atlas.version;
    if (orderDirty) sortOrder();
    B.under.n = B.over.n = B.read.n = 0;
    overflow = 0;
    const H = [], D = [];
    animLive = false;
    for (const el of order) {
      const sp = el.spec;
      const off = offsetOf(sp.follow);
      let r = null;
      try {
        switch (el.type) {
          case 'hp': r = buildHp(el, sp); break;
          case 'chips': r = buildChips(el, sp); break;
          case 'intent': r = buildIntent(el, sp); break;
          case 'ename': r = buildName(el, sp); break;
          case 'marks': r = buildMarks(el, sp, off); break;
          case 'trap': r = buildTrap(el, sp); break;
          case 'ring': r = buildRing(el, sp, off); break;
          default: break;
        }
      } catch (e) { report(e); r = null; }
      if (liveAnims(el)) animLive = true;   // 建完再判（这一帧刚起的动画也算）
      const vis = !!(sp.show && r);
      if (el.type === 'chips') {
        if (r) for (const c of r.list) {
          D.push({ id: el.id + ':' + c.key, type: c.type, ref: el.ref, key: c.key, x: c.x, y: c.y, w: c.w, h: c.h, text: c.text, dot: c.dot ? (c.dot.indexOf('p2') >= 0 ? 'p2' : 'p1') : null, texts: c.texts, visible: true, alpha: sp.alpha == null ? 1 : sp.alpha, textW: c.w, batch: 'read' });
          H.push({ type: c.type, ref: el.ref, key: c.key, x: c.x - 2, y: c.y - 2, w: c.w + 4, h: c.h + 4 });
        }
        continue;
      }
      const rx = r && r.x != null ? r.x : sp.x != null ? sp.x : (sp.cx || 0) - (sp.w || 0) / 2;
      const ry = r && r.y != null ? r.y : sp.y != null ? sp.y : (sp.cy || 0) - (sp.h || 0) / 2;
      const rw = r && r.w != null ? r.w : sp.w || (sp.rx || 0) * 2, rh = r && r.h != null ? r.h : sp.h || (sp.ry || 0) * 2;
      const item = { id: el.id, type: el.type, ref: el.ref, key: el.key, x: round1(rx), y: round1(ry), w: round1(rw), h: round1(rh), visible: vis, alpha: sp.alpha == null ? 1 : sp.alpha,
        text: r && r.text != null ? r.text : '', textW: r && r.textW != null ? r.textW : 0, texts: r && r.texts ? r.texts : [], batch: el.batch || 'read', boxed: !!sp.boxed };
      if (el.type === 'hp') { item.hp = sp.hp; item.max = sp.max; item.block = sp.block | 0; item.preview = sp.pv ? round1(sp.pv[1] * 100) / 100 : 0; item.lethal = !!sp.lethal; item.local = !!sp.local; item.down = !!sp.down; item.bpv = sp.bpv | 0; }
      if (el.type === 'intent') { item.lit = !!sp.lit; item.target = sp.target || ''; item.icon = sp.icon; item.charged = !!sp.charged; item.chgN = sp.chgN | 0; item.chgFill = sp.chgFill == null ? -1 : sp.chgFill; if (item.chgN) item.h = round1(rh + 6); }
      if (el.type === 'marks') { item.p1 = sp.p1 | 0; item.p2 = sp.p2 | 0; }
      if (el.type === 'trap') { item.state = sp.state; item.by = sp.by || null; item.left = sp.left; item.ring = sp.ring || null; item.card = sp.card || null; item.style = sp.style || 'guard'; }
      if (el.type === 'ring') { item.state = sp.mode; }
      D.push(item);
      if (vis && sp.hit) H.push({ type: el.type, ref: el.ref, key: el.key, x: rx - (sp.hitPad || 0), y: ry - (sp.hitPad || 0), w: rw + 2 * (sp.hitPad || 0), h: rh + 2 * (sp.hitPad || 0) });
    }
    numLive = buildNums();
    for (const n of nums) if (n.on) D.push({ id: 'num:' + n.id, type: 'num', ref: n.ref, key: n.cls, x: round1(n.x - n.w / 2), y: round1(n.cy - n.size / 2), w: round1(n.w), h: n.size, text: n.text, label: n.label, visible: n.alpha > 0.003, alpha: round3(n.alpha), texts: [{ t: n.text, size: n.size }], batch: 'read' });
    if (atlas.full) { atlas.grow(); return build(); }   // 一帧里新字太多：换大一号重来（只会发生一次）
    // 三批各自一段（GPU 缓冲里也是固定偏移：under 0 / over CAP.under / read CAP.under + CAP.over，每批一个 VAO，画时不再改属性指针）
    packed.under = B.under.n; packed.over = B.over.n; packed.read = B.read.n;
    packed.version++; builds++;
    hits = H; dbg = D;
    dirty = false;
  }
  const round1 = (v) => Math.round(v * 10) / 10, round3 = (v) => Math.round(v * 1000) / 1000;

  /** 图形锚身体：相对静止站位的位移（死区 3 px + 四舍五入到 0.5 px，免得呼吸抖动让每帧都重建）。 */
  function offsetOf(fl) {
    if (!fl || !anchorFn) return ZERO_OFF;
    let e = follow.get(fl.ref);
    if (!e) { e = { dx: 0, dy: 0 }; follow.set(fl.ref, e); }
    return e;
  }
  const ZERO_OFF = Object.freeze({ dx: 0, dy: 0 });
  /** 每帧：查一遍跟身体的元素的位移，变了就标脏。 */
  function sampleFollow() {
    if (!anchorFn) return false;
    let ch = false;
    for (const el of els.values()) {
      const fl = el.spec.follow;
      if (!fl || !el.spec.show) continue;
      let e = follow.get(fl.ref);
      if (!e) { e = { dx: 0, dy: 0 }; follow.set(fl.ref, e); }
      let dx = 0, dy = 0;
      try { if (anchorFn(fl.ref, 'foot', FOLLOW_OUT)) { dx = FOLLOW_OUT.x - fl.x; dy = FOLLOW_OUT.y - fl.y; } } catch (err) { report(err); }
      // 死区 3 px：待机呼吸 / 重心摆动不算位移（否则每帧都重建）；前冲、击退是几十到上百 px
      dx = Math.abs(dx) < 3 ? 0 : Math.round(dx * 2) / 2; dy = Math.abs(dy) < 3 ? 0 : Math.round(dy * 2) / 2;
      if (Math.abs(dx) > 400 || Math.abs(dy) > 400 || dx !== dx || dy !== dy) { dx = 0; dy = 0; }
      if (dx !== e.dx || dy !== e.dy) { e.dx = dx; e.dy = dy; ch = true; }
    }
    return ch;
  }

  /* ───────── 对外 ───────── */
  function shallowSame(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    for (const k in b) {
      const x = a[k], y = b[k];
      if (x === y) continue;
      if (Array.isArray(x) && Array.isArray(y)) { if (x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'object' ? !shallowSame(x[i], y[i]) : x[i] !== y[i]) return false; continue; }
      if (x && y && typeof x === 'object' && typeof y === 'object') { if (!shallowSame(x, y)) return false; continue; }
      return false;
    }
    for (const k in a) if (!(k in b)) return false;
    return true;
  }

  const api = {
    atlas,
    /** 建 / 改一个元素；spec 浅比较没变就什么都不做（返回 false）。 */
    set(id, type, ref, spec) {
      let el = els.get(id);
      if (!el) { el = { id, type, ref, key: spec && spec.key, spec: spec || {}, anims: null, seq: ++seq, batch: type === 'ring' ? 'under' : 'read' }; els.set(id, el); orderDirty = true; dirty = true; return true; }
      if (shallowSame(el.spec, spec)) return false;
      el.spec = spec; el.ref = ref; el.key = spec && spec.key;
      dirty = true;
      return true;
    },
    get(id) { const el = els.get(id); return el ? el.spec : null; },
    del(id) { if (els.delete(id)) { orderDirty = true; dirty = true; } },
    /** 删掉 id 以 prefix 开头、且不在 keep 里的元素（名单变了时清旧的）。 */
    prune(prefix, keep) { for (const id of [...els.keys()]) if (id.indexOf(prefix) === 0 && !keep.has(id)) { els.delete(id); orderDirty = true; dirty = true; } },
    /** 元素上的一次性动画：name = intro / numPulse / tgtPop / pulse / pop / flip / fade / blkPop；o = { dur（ms，已 × 演出倍率）, delay, big }。 */
    play(id, name, o) { const el = els.get(id); if (!el) return false; anim(el, name, Object.assign({}, o || {})); return true; },
    /**
     * 跳字 / 浮签（瞬时，池化）。o = { x, y（中心，设计坐标）, text, key（前面的小字，可空）, kind: 'dmg'|'hurt'|'block'|'label', big, small, scale（伤害数字字号倍率，引爆两套用）,
     *   col（浮签颜色令牌）, dur（ms，已 × 演出倍率）, delay（ms，已 × 倍率）, ease: (p) → p, ref }。
     */
    num(o) {
      let n = null;
      for (const x of nums) if (!x.on) { n = x; break; }
      if (!n) { if (nums.length < NUM_MAX) { n = {}; nums.push(n); } else { n = nums[0]; for (const x of nums) if (x.t0 < n.t0) n = x; } }
      const label = o.kind === 'label', block = o.kind === 'block';
      n.on = true; n.id = ++seq; n.ref = o.ref || null; n.cls = o.kind || 'dmg';
      n.x = +o.x || 0; n.y = +o.y || 0; n.cy = n.y; n.alpha = 0;
      n.text = String(o.text == null ? '' : o.text); n.key = o.key || '';
      n.label = label; n.big = !!o.big && !label;
      n.size = label ? (o.small ? 15 : 20) : block ? 27 : Math.round((n.big ? 54 : 40) * (o.scale > 0 ? o.scale : 1));
      n.f = label ? 'u5' : 'n6'; n.ls = label ? 0.08 : 0;
      n.style = label ? 'label' : 'stroke';
      n.kSize = Math.round(n.size * 0.56 * 2) / 2;
      n.kW = n.key ? textW('u5', n.key, n.kSize, 0.08) : 0;
      n.w = textW(n.f, n.text, n.size, n.ls) + (n.key ? n.kW + n.size * 0.25 : 0);
      if (label) { n.body = C(o.col || '--text'); n.out = NONE4; n.halo = C('--text-halo'); }
      else if (block) { n.body = C('--fx-num-block'); n.out = C('--block-ink'); n.halo = C('--block-ink'); }
      else { n.body = C(o.kind === 'hurt' ? '--fx-num-hurt' : '--fx-num-dmg'); n.out = C('--fx-num-stroke'); n.halo = C('--fx-num-stroke'); }
      n.dur = Math.max(1, +o.dur || 700); n.t0 = clock + Math.max(0, +o.delay || 0);
      n.ease = o.ease || EASE.enter;
      dirty = true;
      return n.id;
    },
    clearNums() { for (const n of nums) n.on = false; dirty = true; },
    /** 舞台帧：推进时钟（ms × 速率），查身体位移；返回这一帧要不要重建。 */
    step(dtMs) {
      if (dtMs > 0) clock += Math.min(dtMs, 100) * rate;
      if (sampleFollow()) dirty = true;
      if (numLive > 0 || animLive) dirty = true;
      return dirty;
    },
    /** 有没有在演的（舞台据此升动作帧率）。 */
    busy() { return enabled && (numLive > 0 || animLive || nums.some((n) => n.on)); },
    rebuild() { if (dirty) build(); return packed; },
    markDirty() { dirty = true; },
    get dirty() { return dirty; },
    packed, inst,
    /** 某一批的实例数组（GL 上传用；前 packed[批] 个有效）。 */
    batchArray(bn) { return B[bn].a; },
    get clock() { return clock; },
    setRate(r) { rate = r > 0 ? r : 1; },
    setAnchor(fn) { anchorFn = fn || null; dirty = true; },
    setColors(fn) { colorOf = fn || (() => null); colCache.clear(); HALO_ICON = C('--text-halo-dark'); dirty = true; },
    setIcons(fn) { atlas.setIcons(fn); dirty = true; },
    setFonts(f) { atlas.setFonts(f); dirty = true; },
    /** 画不画（舞台在、画质不是 low、上下文正常）。变了通知订阅者（stage 据此切 DOM 版 / GPU 版）。 */
    setEnabled(on) { on = !!on; if (on === enabled) return; enabled = on; dirty = true; for (const fn of listeners) { try { fn(on); } catch (e) { report(e); } } },
    active() { return enabled; },
    onActive(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** 渲染器命中测试（设计坐标）：最上面的可交互世界层元素 { type, ref, key } 或 null。 */
    hitTest(x, y) {
      if (!enabled) return null;
      if (dirty) build();
      for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return { type: h.type, ref: h.ref, key: h.key }; }
      return null;
    },
    /** 测试钩子：每个元素的类型、位置（设计坐标）、文本、可见性、状态。世界层不在画时返回 []（DOM 版在显示）。 */
    debugList() {
      if (!enabled) return [];
      if (dirty) build();
      return dbg.map((d) => Object.assign({}, d));
    },
    /** 某个元素的设计坐标矩形（教学定位等用）。 */
    rectOf(type, ref, key) {
      if (!enabled) return null;
      if (dirty) build();
      const d = dbg.find((x) => x.type === type && x.ref === ref && (key == null || x.key === key) && x.visible);
      return d ? { x: d.x, y: d.y, w: d.w, h: d.h } : null;
    },
    stats() { return { builds, els: els.size, nums: nums.filter((n) => n.on).length, under: packed.under, over: packed.over, read: packed.read, overflow, glyphs: atlas.stats.glyphs, atlas: atlas.size, resets: atlas.stats.resets }; },
    clear() { els.clear(); order = []; for (const n of nums) n.on = false; follow.clear(); dirty = true; orderDirty = true; },
  };
  return api;
}

/* ───────── GL ───────── */
export const WUI_VS = `#version 300 es
layout(location=0) in vec4 iA;   // x, y, w, h（设计 px）
layout(location=1) in vec4 iB;   // kind, alpha, p0, p1
layout(location=2) in vec4 iC;   // 颜色 1
layout(location=3) in vec4 iD;   // 颜色 2
layout(location=4) in vec4 iE;   // uv 矩形 / 参数
layout(location=5) in vec4 iF;   // 颜色 3
uniform vec3 uXf;                // 设计 → 设备像素：ox, oy, kpx（含震屏）
uniform vec2 uRes;
uniform vec3 uZoom;              // 读数批跟推镜：中心 (x, y)、倍率（场景批由后期缩放，这里给 1）
out vec2 vL; out vec2 vP; flat out vec4 vB; flat out vec4 vC; flat out vec4 vD; flat out vec4 vE; flat out vec4 vF; flat out vec2 vS; out vec2 vUV;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float kind = iB.x;
  float grow = kind > 2.5 && kind < 3.5 ? 8.0 : kind > 1.5 && kind < 2.5 ? 3.5 : 0.0;   // 刻环外扩 8 px（刻度伸出环外）、血条 3.5 px（2 px 暗晕 + 本机 1 px 亮金）
  if (kind > 0.5 && kind < 1.5) grow = max(iE.x, 0.0) + 1.5;   // 圆角矩形：外圈宽 + 抗锯齿
  vec2 tl = iA.xy - grow, sz = iA.zw + 2.0 * grow;
  vec2 p = tl + c * sz;
  p = uZoom.xy + (p - uZoom.xy) * uZoom.z;
  vec2 dev = uXf.xy + p * uXf.z;
  if (kind < 0.5 && iB.z > 0.5 && uZoom.z == 1.0) {            // 字形贴像素：左上角对齐设备像素（图集按 kpx 栅格化，1 texel = 1 设备像素）
    vec2 d0 = uXf.xy + iA.xy * uXf.z;
    dev = floor(d0 + 0.5) + c * iA.zw * uXf.z;
  }
  vL = (c * sz) - grow;           // 局部坐标（设计 px，元素左上为 0）
  vP = p;
  vS = iA.zw;
  vUV = mix(iE.xy, iE.zw, c);
  vB = iB; vC = iC; vD = iD; vE = iE; vF = iF;
  gl_Position = vec4(dev.x / uRes.x * 2.0 - 1.0, 1.0 - dev.y / uRes.y * 2.0, 0.0, 1.0);
}`;

export const WUI_FS = `#version 300 es
precision highp float;
in vec2 vL; in vec2 vP; flat in vec4 vB; flat in vec4 vC; flat in vec4 vD; flat in vec4 vE; flat in vec4 vF; flat in vec2 vS; in vec2 vUV;
uniform sampler2D uAtlas;
uniform float uPx;               // 1 设备像素 = 多少设计 px（抗锯齿宽度）
uniform float uBatch;            // 0 地面 / 1 空中 / 2 读数
uniform vec3 uAmb; uniform float uAmbK;
uniform vec4 uPL[4]; uniform vec4 uPLC[4]; uniform float uPLK;
uniform vec4 uTide;              // 隙口 x, y, 纵向压扁, 环半径（-9999 = 不在星潮）
uniform float uTideK;
uniform float uDimK;             // 读数批的暗场淡出（1 − dim × 0.6）
uniform vec3 uTrack, uHalo, uGold;
out vec4 o;
float aa(float d){ return clamp(0.5 - d / uPx, 0.0, 1.0); }
float sdBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec4 over(vec4 dst, vec3 c, float a){ return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a)); }
void main(){
  float kind = vB.x, al = vB.y;
  vec4 col = vec4(0.0);           // 预乘
  if (kind < 0.5) {               // 字形 / 图标：R 字身、G 描边、B 柔晕
    vec3 t = texture(uAtlas, vUV).rgb;
    col = over(col, vF.rgb, clamp(t.b * 2.0, 0.0, 1.0) * vF.a);
    col = over(col, vD.rgb, t.g * vD.a);
    col = over(col, vC.rgb, t.r * vC.a);
  } else if (kind < 1.5) {        // 圆角矩形：填充 + 内描边（宽 p1，颜色 D）+ 外圈（宽 E.x，颜色 F）+ 上沿高光（E.y px，颜色 D）
    vec2 h = vS * 0.5; float r = min(vB.z, min(h.x, h.y));
    float d = sdBox(vL - h, h, r);
    float inA = aa(d);
    if (vC.a > 0.0) col = over(col, vC.rgb, inA * vC.a);
    if (vB.w > 0.0) col = over(col, vD.rgb, inA * (1.0 - aa(d + vB.w)) * vD.a);
    if (vE.y > 0.0) { float hb = inA * smoothstep(vE.y + uPx, vE.y, vL.y); col = over(col, vD.rgb, hb * vD.a); }
    if (vE.x > 0.0) { float ring = (1.0 - inA) * aa(d - vE.x); col = vec4(col.rgb + vF.rgb * ring * vF.a * (1.0 - col.a), col.a + ring * vF.a * (1.0 - col.a)); }
  } else if (kind < 2.5) {        // 血条：外圈 2 px 暗晕（本机再加 1 px 亮金）+ 靛槽 + 滞后段 + 填充 + 预计扣血段
    vec2 h = vS * 0.5; float r = min(vB.w, h.y);
    float d = sdBox(vL - h, h, r);
    float inA = aa(d);
    float flags = vB.z; bool local = mod(flags, 2.0) > 0.5; bool lethal = flags > 1.5;
    float u = clamp(vL.x / vS.x, 0.0, 1.0);
    float fill = vE.x, lag = vE.y, p0 = vE.z, pw = vE.w;
    float ex = 0.5 * uPx / vS.x;
    vec3 c = uTrack;
    c = mix(c, vD.rgb, vD.a * (1.0 - smoothstep(lag - ex, lag + ex, u)));
    c = mix(c, vC.rgb, 1.0 - smoothstep(fill - ex, fill + ex, u));
    if (pw > 0.0) c = mix(c, vF.rgb, vF.a * smoothstep(p0 - ex, p0 + ex, u) * (1.0 - smoothstep(p0 + pw - ex, p0 + pw + ex, u)));
    col = vec4(c * inA, inA);
    float halo = (1.0 - inA) * aa(d - 2.0);
    col = vec4(col.rgb + uHalo * 0.85 * halo, col.a + 0.85 * halo);
    if (local) { float g = (1.0 - aa(d - 2.0)) * aa(d - 3.0); col = vec4(col.rgb * (1.0 - g) + uGold * g, max(col.a, g)); }
  } else if (kind < 3.5) {        // 地面刻环（椭圆）：0 细双环（合法）/ 1 实环 + 四刻度（瞄准；E.x = 1 时刻度转 45°）/ 2 白实环（出手）/ 3 伏星空位刻痕
    vec2 h = vS * 0.5; vec2 p = vL - h; vec2 q = p / h;
    float f = length(q);
    float gr = max(length(p / (h * h)) / max(f, 1e-4), 1e-5);   // |∇f|（设计 px⁻¹）→ (f − 1) / gr ≈ 到椭圆的欧氏距离
    float d = (f - 1.0) / gr;
    float lw = vB.z, st = vB.w;
    float a = 0.0;
    if (st < 0.5) a = max(aa(abs(d) - lw * 0.5), 0.55 * aa(abs((f - 0.86) / gr) - lw * 0.35));
    else if (st < 2.5) {
      a = aa(abs(d) - lw * 0.5);
      if (st < 1.5) {
        float ang = atan(q.y, q.x) + (vE.x > 0.5 ? 0.7853982 : 0.0);
        float tk = step(abs(fract(ang / 1.5707963 + 0.5) - 0.5), 0.03) * aa(abs((f - 1.0) / gr) - 6.0);
        a = max(a, tk);
      }
      a = max(a, vE.z * exp(-abs(d) / max(lw * 2.5, 1.0)) * 0.35);
    } else {                       // 伏星空位：外刻环 66–82%（峰 72%）、中心点 18% × 5%（相对 50% × 13% 的外环 ≈ 0.36 × 0.38）
      float band = smoothstep(0.62, 0.72, f) * (1.0 - smoothstep(0.72, 0.84, f));
      float dot0 = 1.0 - smoothstep(0.6, 1.0, length(q / vec2(0.36, 0.385)));
      a = max(band, dot0);
    }
    a = clamp(a, 0.0, 1.0);
    col = vec4(vC.rgb * a * vC.a, a * vC.a);
  } else {                         // 柔光团（意图牌暗晕）：radial-gradient(farthest-side, C 0%, D p0, transparent 100%)，线性插值（同 CSS）
    vec2 h = vS * 0.5; float rr = length((vL - h) / h);
    float m = max(vB.z, 0.01);
    vec4 c1 = vec4(vC.rgb * vC.a, vC.a), c2 = vec4(vD.rgb * vD.a, vD.a);
    col = rr < m ? mix(c1, c2, rr / m) : c2 * clamp(1.0 - (rr - m) / (1.0 - m), 0.0, 1.0);
  }
  col *= al;
  if (col.a <= 0.002) discard;
  // 光照：环境色（只染色相）、点光、星潮（地面 / 空中批）
  vec3 rgb = col.rgb;
  rgb *= mix(vec3(1.0), uAmb, uAmbK);
  vec3 L = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec4 P = uPL[i]; if (P.w <= 0.0) continue; vec2 d = (vP - P.xy) / P.z; L += uPLC[i].rgb * P.w * exp(-dot(d, d) * 2.2); }
  rgb += L * uPLK * col.a;
  if (uTideK > 0.0 && uTide.w > -9000.0) {
    vec2 g = vP - uTide.xy; g.y /= uTide.z;
    float u = (length(g) - uTide.w) / 75.0;
    rgb += col.rgb * exp(-u * u) * 0.22 * uTideK;
  }
  o = vec4(rgb, col.a) * uDimK;
}`;

/** GL 部分：一个程序 + 一个实例缓冲 + 一个 VAO + 图集纹理。帧里只在重建过时 bufferSubData、新字时 texSubImage2D。
 *  prog0 = 舞台已经并行编译好的程序（stage.js 把它和别的程序一起提交，KHR_parallel_shader_compile 时不阻塞）；没给就这里同步编。 */
export function createWorldGL(gl, wui, prog0) {
  let prog = prog0 || null;
  if (!prog) {
    prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, WUI_VS], [gl.FRAGMENT_SHADER, WUI_FS]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { const m = gl.getShaderInfoLog(sh); gl.deleteShader(sh); gl.deleteProgram(prog); throw new Error('世界层 UI 着色器编译失败：' + m); }
      gl.attachShader(prog, sh); gl.deleteShader(sh);
    }
    gl.linkProgram(prog);
  }
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('世界层 UI 着色器链接失败：' + gl.getProgramInfoLog(prog));
  const U = {};
  for (const n of ['uXf', 'uRes', 'uZoom', 'uAtlas', 'uPx', 'uBatch', 'uAmb', 'uAmbK', 'uPL', 'uPLC', 'uPLK', 'uTide', 'uTideK', 'uDimK', 'uTrack', 'uHalo', 'uGold']) U[n] = gl.getUniformLocation(prog, n);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, wui.inst.byteLength, gl.DYNAMIC_DRAW);
  const OFF = { under: 0, over: CAP.under, read: CAP.under + CAP.over };   // 每批在缓冲里的固定起点（实例）
  const VAO = {};
  for (const bn of ['under', 'over', 'read']) {
    const v = gl.createVertexArray();
    gl.bindVertexArray(v);
    for (let i = 0; i < 6; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FL * 4, OFF[bn] * FL * 4 + i * 16); gl.vertexAttribDivisor(i, 1); }
    VAO[bn] = v;
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const vao = VAO.read;
  let uniFrame = -1;
  let tex = gl.createTexture(), texSize = 0;
  function ensureTex() {
    const at = wui.atlas;
    if (texSize !== at.size) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, at.size, at.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      texSize = at.size; at.lost();
    }
  }
  let upVer = -1;
  return {
    /** 每帧一次：有重建就传缓冲，有新字就传图集。 */
    upload() {
      const P = wui.packed;
      ensureTex();
      if (wui.atlas.pending) wui.atlas.upload(gl, tex);
      if (P.version !== upVer) {
        upVer = P.version;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        for (const bn of ['under', 'over', 'read']) if (P[bn] > 0) gl.bufferSubData(gl.ARRAY_BUFFER, OFF[bn] * FL * 4, wui.batchArray(bn), 0, P[bn] * FL);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    },
    /** 画一批。u = { xf: [ox, oy, kpx], res: [w, h], zoom: [x, y, k], amb, ambK, lights: {pos, col}, plK, tide: [x, y, squash, r], tideK, dimK, pal: {track, halo, gold} }。 */
    draw(batch, u) {
      const P = wui.packed;
      const n = batch === 'under' ? P.under : batch === 'over' ? P.over : P.read;
      if (!n) return 0;
      gl.useProgram(prog);
      // 一帧里三批共用的量只在这一帧第一次画时设（u.frame = 舞台帧号）；每批不同的只设那几个
      if (u.frame !== uniFrame) {
        uniFrame = u.frame;
        gl.uniform3f(U.uXf, u.xf[0], u.xf[1], u.xf[2]); gl.uniform2f(U.uRes, u.res[0], u.res[1]); gl.uniform1f(U.uPx, 1 / u.xf[2]);
        gl.uniform4fv(U.uPL, u.lights.pos); gl.uniform4fv(U.uPLC, u.lights.col);
        gl.uniform3f(U.uAmb, u.amb[0], u.amb[1], u.amb[2]);
        gl.uniform4f(U.uTide, u.tide[0], u.tide[1], u.tide[2], u.tide[3]);
        gl.uniform3fv(U.uTrack, u.pal.track); gl.uniform3fv(U.uHalo, u.pal.halo); gl.uniform3fv(U.uGold, u.pal.gold);
        gl.uniform1i(U.uAtlas, 0);
      }
      gl.uniform3f(U.uZoom, u.zoom[0], u.zoom[1], u.zoom[2]); gl.uniform1f(U.uBatch, BATCH[batch]);
      gl.uniform1f(U.uAmbK, u.ambK); gl.uniform1f(U.uPLK, u.plK); gl.uniform1f(U.uTideK, u.tideK); gl.uniform1f(U.uDimK, u.dimK);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindVertexArray(VAO[batch]);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（场景 alpha 只记演员覆盖）
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindVertexArray(null);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
      return n;
    },
    /** 加载期预热：真画一个透明实例（ANGLE 只有真画才生成 D3D 程序，性能工程/方法论 §6）；视口由调用方设成 1×1。 */
    warm() {
      ensureTex();
      gl.useProgram(prog); gl.bindVertexArray(vao); uniFrame = -1;
      gl.uniform3f(U.uXf, 0, 0, 1); gl.uniform2f(U.uRes, 1, 1); gl.uniform3f(U.uZoom, 0, 0, 1); gl.uniform1f(U.uDimK, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uAtlas, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
      gl.bindVertexArray(null);
    },
    dispose() { try { gl.deleteProgram(prog); gl.deleteBuffer(buf); for (const k in VAO) gl.deleteVertexArray(VAO[k]); gl.deleteTexture(tex); } catch (e) { /* 上下文已丢 */ } },
  };
}
