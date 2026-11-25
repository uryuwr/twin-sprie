/* 特效母题库 v2（特效 v2 · A 风格化二次元；doc/twin-spire/art/特效规范_v2.md）：每个母题 = 一个函数 (C, a)，用 GPU 特效层（src/render/vfx.js v2）的
 * 距离场形状 / 拖尾条带 / 扭曲拼出来。母题名与 v1 完全相同（配方表、音效母题表按名字对得上），只换实现。
 * 母题不知道卡牌、不知道事件，只认上下文 C（vfx_play.js 建）：
 *   C.vfx 引擎；C.rnd 随机（按卡 id 播种，截图可复现）；C.T 本档预算；C.ord 档序号 0 / 1 / 2；C.tk = 档系数 × 画质系数；C.n(基数) → 本档本画质下的数量（受单张牌粒子峰值封顶）；
 *   C.rw 主题行 { main 主体, light 亮, accent 点缀, smoke 烟, ember 余烬 }（渐变条行号，src/render/fx2/palette.js 的 R）；C.th 主题色（点光用）；
 *   C.s 目标站位缩放；C.at 目标命中点；C.atFoot；C.src 出手者胸口；C.srcFoot；C.mz / C.mz2 枪口；C.face 出手者朝向；C.hit / C.hits；C.lead 弹道飞行秒；
 *   C.markRow / C.markRow2 星痕识别色行；C.light(x, y, c, k, r, durMs)。
 * A 风格口径（制作人 2026-11-21 选定）：
 *   - 硬边距离场剪影 + 渐变映射分 3 阶 + 同色系深色描边 + 只在"热"处出现的亮芯；消失靠硬边侵蚀（被吃掉），不靠整体变淡；
 *   - 主形（冲击星、满月、爆团、速度线）用有限动画：缩放按 1/24 秒跳一档（hold），读起来像二次元作画的"一张一张"；
 *   - 形状"先弧再尖"：曲率连续，只有真尖点锐利；不用直线折角、不出矩形边；
 *   - 时间三段：预兆（card 节拍）→ 爆发（命中帧当帧到峰值）→ 余韵（顿帧后侵蚀，低明度次要元素，短）；
 *   - 亮底上：普通混合为主（add ≤ 0.3），靠彩色描边和三阶明暗读出来，不靠加法发光。
 * 尺寸是设计像素（1600×900），速度 px/s，寿命秒。形状在四边形里占半径约 0.74，所以"看起来半径 r" ≈ s × 0.74。
 */
import { F, R } from '../../render/vfx.js';

const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const BIG = new Set(['crescent', 'slashFan', 'burstDir', 'burst8', 'glint', 'moon', 'blast', 'flame0', 'flame1', 'speedFan', 'rose']);
const HOLD = 1 / 24;

/** 关键帧常数（音效补完岗按这些对齐声音；改了要通知音效岗）。 */
export const KEYS = Object.freeze({ detGather: 0.12, markFly: 0.16, markFall: 0.15, shieldMate: 0.18, meteorLand: 0.14 });

/* ───────── 拼装小件 ───────── */
/** 生成一个元素（计入本张牌的预算组：活着的超过本档峰值就不生成）。 */
function sp(C, p) {
  const b = C.budget;
  if (b) { if (C.vfx.groupLive(b.g) >= b.cap) return -1; p.g = b.g; }
  return C.vfx.spawn(p);
}
/** A 风格的形状：缺省三阶 + 彩色描边 + 硬边侵蚀；大形状自动有限动画。s = 半宽（已乘站位缩放的由调用方决定，这里不再乘）。 */
function shp(C, cell, x, y, s, o) {
  o = o || {};
  const p = Object.assign({
    cell, x, y, s, flags: F.CEL3, outline: 2.4, core: 0, e1: 1.05, es: 0.5, row: C.rw.main, fo: 0.82, fi: 0.02,
    hold: BIG.has(cell) ? HOLD : 0, seed: C.rnd(), noiseK: 0.18, tag: 'core',
  }, o);
  return sp(C, p);
}
/** 方向性火花（cone = [角, 半张角]）：泪滴形、头亮尾尖、带描边，沿速度拉长。 */
function sparks(C, x, y, n, ang, half, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = ang + (C.rnd() * 2 - 1) * half, v = lerp(o.sp0 || 420, o.sp1 || 820, C.rnd()) * C.s;
    sp(C, { cell: 'tear', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: o.k || 6, gy: o.gy != null ? o.gy : 260, life: (o.life || 0.22) * lerp(0.75, 1.25, C.rnd()), delay: (o.delay || 0) + (o.stagger ? C.rnd() * o.stagger : 0),
      align: true, s: (o.s || 11) * C.s * lerp(0.85, 1.35, C.rnd()), sy: 0.8, stretch: 0.01, row: o.row != null ? o.row : C.rw.main, flags: F.CEL3, outline: 1.6, core: 1.3, heatOff: 0.15,
      e1: 1.05, es: 0.55, fo: 0.55, tag: 'spark', seed: C.rnd() });
  }
}
/** 碎片：弯刃碎片沿方向飞、自转、受重力。 */
function shards(C, x, y, n, ang, half, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = ang + (C.rnd() * 2 - 1) * half, v = lerp(o.sp0 || 240, o.sp1 || 520, C.rnd()) * C.s;
    sp(C, { cell: 'shard' + (i % 3), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: 3, gy: o.gy != null ? o.gy : 500, life: (o.life || 0.42) * lerp(0.8, 1.2, C.rnd()), delay: o.delay || 0,
      s: (o.s || 12) * C.s * lerp(0.8, 1.3, C.rnd()), rot: a, vrot: (C.rnd() - 0.5) * 18, row: o.row != null ? o.row : C.rw.main, flags: F.CEL3, outline: 1.4, core: 0, e1: 1.05, es: 0.55, fo: 0.7, tag: 'spark', seed: C.rnd() });
  }
}
/** 冰屑（凛）：冰棱碎片沿方向崩出、尖朝飞行方向、受重力落下（不用弯刃碎片、不用余烬）。 */
function iceShards(C, x, y, n, ang, half, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = ang + (C.rnd() * 2 - 1) * half, v = lerp(o.sp0 || 240, o.sp1 || 520, C.rnd()) * C.s;
    sp(C, { cell: 'icicle', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: 2.5, gy: o.gy != null ? o.gy : 700, life: (o.life || 0.45) * lerp(0.8, 1.2, C.rnd()), delay: o.delay || 0,
      s: (o.s || 11) * C.s * lerp(0.7, 1.25, C.rnd()), align: true, row: o.row != null ? o.row : R.ice, flags: F.CEL3, outline: 1.3, core: 0.6, e1: 1.05, es: 0.55, fo: 0.72, tag: 'spark', seed: C.rnd() });
  }
}
/** 余韵屑：小星芒 / 圆点 / 余烬片慢慢上飘、闪着散。 */
function motes(C, x, y, n, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = C.rnd() * TAU, v = lerp(o.sp0 || 30, o.sp1 || 140, C.rnd()) * C.s, r = (o.r || 18) * C.rnd() * C.s;
    sp(C, { cell: o.cell || 'glint', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.7, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - (o.up || 40), k: o.k || 2, gy: o.gy != null ? o.gy : -40,
      s: (o.s || 6) * C.s * lerp(0.7, 1.3, C.rnd()), rot: o.cell === 'ember' || o.cell === 'frost' ? C.rnd() * TAU : 0, vrot: o.vrot ? (C.rnd() - 0.5) * o.vrot : 0, life: (o.life || 0.7) * lerp(0.75, 1.25, C.rnd()),
      delay: (o.delay || 0) + C.rnd() * (o.stagger || 0.08), row: o.row != null ? o.row : C.rw.light, flags: o.flags != null ? o.flags : F.CEL3, outline: o.outline != null ? o.outline : 1, core: o.core != null ? o.core : 0.8,
      e1: 1.05, es: 0.5, fi: 0.1, fo: 0.5, add: o.add || 0, tag: o.tag || 'spark', seed: C.rnd() });
  }
}
/** 卡通烟团（三阶 + 描边，硬边一块块被吃掉）。 */
function smoke(C, x, y, n, o) {
  o = o || {};
  const N = C.n(n);
  for (let i = 0; i < N; i++) {
    const a = (o.ang != null ? o.ang : -Math.PI / 2) + (C.rnd() * 2 - 1) * (o.half != null ? o.half : Math.PI), v = lerp(o.sp0 || 50, o.sp1 || 140, C.rnd()) * C.s;
    const s = (o.s || 22) * C.s * lerp(0.75, 1.25, C.rnd());
    sp(C, { cell: 'puff' + (i % 2), x: x + Math.cos(a) * (o.r || 12) * C.s, y: y + Math.sin(a) * (o.r || 12) * C.s, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: 3, gy: o.gy != null ? o.gy : -40,
      s: s * 0.5, s1: s, sp: 3, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 1.2, life: (o.life || 0.6) * lerp(0.85, 1.2, C.rnd()), delay: (o.delay || 0) + C.rnd() * 0.05,
      row: o.row != null ? o.row : C.rw.smoke, flags: F.CEL3, outline: 2, e1: 1.05, es: 0.35, hold: HOLD, fo: 0.95, layer: 'low', tag: 'smoke', seed: C.rnd() });
  }
}
/** 冲击环：一笔环（粗细不均、留缺口）快速扩开，硬边侵蚀。o.ground = 地面层压扁。o.dist = 加一圈扭曲（稀有大爆用）。 */
function shock(C, x, y, r0, r1, o) {
  o = o || {};
  if (r1 * C.s > 240) { ringStrip(C, x, y, r0, r1, o); return; }   // 大环（热浪、星潮）：只画环带的条带，不铺满屏四边形（制作人："烈阳焚风有点卡"）
  sp(C, { cell: 'brushRing', x, y, s: r0 * C.s / 0.72, s1: r1 * C.s / 0.72, sp: o.sp || 4, sy: o.ground ? 0.3 : o.sy || 1, rot: C.rnd() * TAU, life: o.life || 0.3, delay: o.delay || 0,
    row: o.row != null ? o.row : C.rw.main, flags: F.CEL3, outline: 1.8, core: 0, e1: 1.05, es: 0.25, hold: 1 / 30, fo: 0.9, layer: o.ground ? 'under' : 'high', tag: 'shock', seed: C.rnd() });
  if (o.dist) C.vfx.distort({ x, y, r0: r0 * C.s * 1.1, r1: r1 * C.s * 1.15, w: 0.1, strength: o.dist, life: (o.life || 0.3) * 1.2, delay: o.delay || 0, sy: o.ground ? 0.3 : 1 });
}
/** 大环条带：一圈（留 8% 缺口）从 r0 扩到 r1，宽度两端收尖；ground = 压扁、画在演员之下。overdraw 只有环带本身。 */
function ringStrip(C, x, y, r0, r1, o) {
  o = o || {};
  const sy = o.ground ? 0.3 : o.sy || 1, a0 = C.rnd() * TAU, W = (o.W || 7) * C.s, life = o.life || 0.5, sp0 = o.sp || 2.4;
  C.vfx.strip({ segs: 72, life, delay: o.delay || 0, row: o.row != null ? o.row : C.rw.main, flags: F.CEL3, heatOff: 0.1, es: 0.3, e1: 1.05, fo: 0.75, tag: 'shock', seed: C.rnd(), fam: 'RING',
    layer: o.ground ? 'under' : undefined,
    path: (t, age, u, out) => { const r = (r0 + (r1 - r0) * (1 - Math.pow(1 - u, sp0))) * C.s, a = a0 + t * TAU * 0.92; out.x = x + Math.cos(a) * r; out.y = y + Math.sin(a) * r * sy; return true; },
    width: (t) => W * Math.pow(Math.sin(Math.PI * t), 0.6) });
}
/** 地面贴花（演员之下，压扁成透视）：慢慢侵蚀掉。 */
function decal(C, cell, x, y, s, o) {
  o = o || {};
  return sp(C, Object.assign({ cell, x, y, s: s * C.s * 0.7, s1: s * C.s, sp: 5, sy: 0.3, life: 1.0, layer: 'under', tag: 'decal', fi: 0.04, fo: 0.7,
    flags: F.CEL3, outline: 1.2, core: 0, e1: 1.05, es: 0.45, row: C.rw.main, seed: C.rnd() }, o));
}
/** 命中闪：小一号的冲击星（三阶、带描边），朝 ang；替代 v1 的柔光闪光盘。 */
function flash(C, x, y, r, o) {
  o = o || {};
  return shp(C, o.cell || 'burst8', x, y, r * C.s * 0.55, Object.assign({ s1: r * C.s * 1.05, sp: 7, rot: o.rot != null ? o.rot : C.rnd() * TAU, life: o.life || 0.16, delay: o.delay || 0, row: o.row != null ? o.row : C.rw.main, core: 2.5, heatOff: 0.08, es: 0.4, tag: 'core' }, o.p || {}));
}
/** 星芒。 */
function star(C, x, y, r, o) {
  o = o || {};
  return shp(C, o.cell || 'glint', x, y, r * C.s * 0.5, Object.assign({ s1: r * C.s, sp: 5, life: o.life || 0.24, delay: o.delay || 0, rot: o.rot || 0, vrot: o.vrot || 0, row: o.row != null ? o.row : C.rw.light, core: 1.6, outline: 2, es: 0.55, fo: 0.6, tag: 'shape' }, o.p || {}));
}

/* —— 条带 —— */
/** 解析弧路径：中心 (cx, cy)、半径 r、起角 a0、扫角 sw；压扁 sy、旋转 rot；头在 [0, reveal] 寿命里扫过去，尾长 tail（扫角比例）。 */
function arcPath(cx, cy, r, a0, sw, o) {
  o = o || {};
  const sy = o.sy || 1, rot = o.rot || 0, reveal = o.reveal || 0.32, tail = o.tail != null ? o.tail : 0.85, cs = Math.cos(rot), sn = Math.sin(rot), dr = o.dr || 0;
  return (s, age, u, out) => {
    const head = Math.min(1, u / reveal), h2 = 1 - Math.pow(1 - head, 3);
    if (h2 <= 0.001) return false;
    const t0 = Math.max(0, h2 - tail), f = t0 + (h2 - t0) * s;
    const a = a0 + sw * f, rr = r * (1 + dr * (f - 0.5));
    const lx = Math.cos(a) * rr, ly = Math.sin(a) * rr * sy;
    out.x = cx + lx * cs - ly * sn; out.y = cy + lx * sn + ly * cs;
    return true;
  };
}
/** 直线（或微弧）光痕路径：(x0,y0) → (x1,y1)，头在 reveal 寿命里画到底，尾在 tailAt 之后追上；arc = 中点外鼓。 */
function linePath(x0, y0, x1, y1, o) {
  o = o || {};
  const reveal = o.reveal || 0.35, tailAt = o.tailAt != null ? o.tailAt : 0.5, arcH = o.arc || 0;
  const at = (k, out) => { out.x = x0 + (x1 - x0) * k; out.y = y0 + (y1 - y0) * k - arcH * 4 * k * (1 - k); };
  return (s, age, u, out) => {
    const head = 1 - Math.pow(1 - Math.min(1, u / reveal), 2.5), tail = u > tailAt ? Math.pow((u - tailAt) / (1 - tailAt), 1.3) * head : 0;
    if (head - tail < 0.003) return false;
    at(tail + (head - tail) * s, out); return true;
  };
}
/** 二次贝塞尔路径（头尾都在走）：p0 → p2，控制点 p1。 */
function bezPath(x0, y0, x1, y1, x2, y2, o) {
  o = o || {};
  const reveal = o.reveal || 0.4, hide0 = o.hide0 != null ? o.hide0 : 0.6;
  return (s, age, u, out) => {
    const head = 1 - Math.pow(1 - Math.min(1, u / reveal), 2.5), tail = u > hide0 ? Math.pow((u - hide0) / (1 - hide0), 1.4) * head : 0;
    if (head - tail < 0.002) return false;
    const t = tail + (head - tail) * s, it = 1 - t;
    out.x = it * it * x0 + 2 * it * t * x1 + t * t * x2; out.y = it * it * y0 + 2 * it * t * y1 + t * t * y2;
    return true;
  };
}
/** 刃形宽度轮廓：两端收尖、偏头部饱满（"先弧再尖"）。 */
const bladeW = (W, headBias) => (s) => W * Math.pow(Math.sin(Math.PI * Math.min(1, s)), 0.7) * ((1 - (headBias || 0.6)) + (headBias || 0.6) * s);
/** 剑光弧：主刃 + 内侧一道细副刃（负空间在两刃之间）。g = { cx, cy, r, a0, sw, rot, sy, W, life, reveal, delay }。 */
function slashArc(C, g, o) {
  o = o || {};
  const row = o.row != null ? o.row : C.rw.main, W = (g.W || 13) * C.s, life = g.life || 0.3;
  const path = arcPath(g.cx, g.cy, g.r * C.s, g.a0, g.sw, { rot: g.rot || 0, sy: g.sy || 0.62, reveal: g.reveal || 0.2, tail: g.tail != null ? g.tail : 0.9 });   // 命中帧当帧起播：0.06 秒内扫完（峰值对上命中帧）
  C.vfx.strip({ segs: 40, life, delay: g.delay || 0, path, width: bladeW(W, 0.7), row, flags: F.CEL3, heatOff: 0.05, es: 0.42, e1: 1.05, fo: 0.92, tag: 'core', seed: C.rnd() });
  if (o.inner !== false) {
    const p2 = arcPath(g.cx, g.cy, g.r * C.s * 0.82, g.a0 + g.sw * 0.08, g.sw * 0.86, { rot: g.rot || 0, sy: g.sy || 0.62, reveal: (g.reveal || 0.2) * 1.15, tail: 0.7 });
    C.vfx.strip({ segs: 32, life: life * 0.9, delay: g.delay || 0, path: p2, width: bladeW(W * 0.32, 0.7), row, flags: F.CEL3, heatOff: 0.25, es: 0.42, e1: 1.05, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
}
/** 直线刃光（突刺、流星、光束）。 */
function beam(C, x0, y0, x1, y1, W, life, o) {
  o = o || {};
  C.vfx.strip({ segs: o.segs || 16, life, delay: o.delay || 0, path: linePath(x0, y0, x1, y1, o), width: o.width || bladeW(W * C.s, o.headBias != null ? o.headBias : 0.75), row: o.row != null ? o.row : C.rw.main,
    flags: F.CEL3, heatOff: o.heatOff || 0.08, es: o.es || 0.45, e1: 1.05, fo: o.fo || 0.9, tag: o.tag || 'core', seed: C.rnd(), fam: o.fam || 'BEAM' });
}
/** 沿二次贝塞尔飞的头（任意形状）+ 拖尾条带。dur 秒；o = { bulge, cx, head: { cell, s, row, vrot, spin }, trail: { W, row }, delay, end }。 */
function travel(C, x0, y0, x1, y1, dur, o) {
  o = o || {};
  const mx = (x0 + x1) / 2 + (o.cx || 0), my = (y0 + y1) / 2 - (o.bulge || 0), ease = o.ease || ((u) => u);
  const at = (u, out) => { const v = ease(u), w = 1 - v; out.x = w * w * x0 + 2 * w * v * mx + v * v * x1; out.y = w * w * y0 + 2 * w * v * my + v * v * y1; return out; };
  const h = o.head || {};
  sp(C, { cell: h.cell || 'glint', path: at, x: x0, y: y0, life: dur, delay: o.delay || 0, s: (h.s || 14) * C.s, rot: h.rot || 0, vrot: h.vrot || 0, align: !!h.align,
    row: h.row != null ? h.row : C.rw.main, flags: F.CEL3, outline: h.outline != null ? h.outline : 1.6, core: h.core != null ? h.core : 1.4, fi: 0, fo: 1, tag: h.tag || 'core', seed: C.rnd() });
  if (o.trail !== false) {
    const tr = o.trail || {}, tailU = tr.tail || 0.35;
    C.vfx.strip({ segs: 18, life: dur + (tr.linger || 0.08), delay: o.delay || 0, row: tr.row != null ? tr.row : C.rw.main, flags: F.CEL3, heatOff: 0.15, fo: 0.7, es: 0.3, e1: 1.05, tag: tr.tag || 'core', seed: C.rnd(), fam: 'BEAM',
      path: (s, age, u, out) => { const hu = Math.min(1, age / dur), tu = Math.max(0, hu - tailU); if (hu - tu < 0.004) return false; at(tu + (hu - tu) * s, out); return true; },
      width: (s) => (tr.W || 5) * C.s * Math.pow(s, 0.9) * Math.min(1, (1 - s) * 12 + 0.25) });
  }
  if (o.end) C.vfx.emit({ delay: (o.delay || 0) + dur, dur: 0.0001, tick() { try { o.end(); } catch (e) { /* */ } return false; } });
}
/** 子弹飞行时长（秒）：按距离 / 弹速（6000 设计 px/s），夹在 0.07–0.16 秒。vfx_play 用它当命中落点的 lead。 */
export const BULLET_SPEED = 6000;
export function flightOf(x0, y0, x1, y1) { return Math.min(0.16, Math.max(0.07, Math.hypot(x1 - x0, y1 - y0) / BULLET_SPEED)); }
/**
 * 子弹（制作人："像子弹，不像激光"）：硬边小弹头（尖拱头、三阶、描边）从 (x0,y0) 直线飞到 (x1,y1)，用时 dur（缺省 C.lead）；
 * 身后一道短而锐的焰尾条带（≤ 70 设计 px，头粗尾尖）；o.flame = 焰尾弹：弹头后飘几片小火舌。o.size、o.delay、o.row。
 */
function bullet(C, x0, y0, x1, y1, o) {
  o = o || {};
  const sz = (o.size || 1) * (1 + 0.12 * C.ord) * C.s;
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, an = Math.atan2(dy, dx);
  const dur = Math.max(0.05, o.dur || C.lead || flightOf(x0, y0, x1, y1)), delay = o.delay || 0;
  const tailMax = Math.min(70 * C.s, L * 0.6) * (o.tail || 1);
  const row = o.row != null ? o.row : C.rw.main;
  sp(C, { cell: 'bullet', path: (u, out) => { out.x = x0 + dx * u; out.y = y0 + dy * u; }, life: dur, delay, s: 11 * sz, sy: 0.62, rot: an, row: R.gold, flags: F.CEL3, outline: 1.4, core: 1.2, heatOff: 0.15, fi: 0, fo: 1, tag: 'core', seed: C.rnd() });
  C.vfx.strip({ segs: 10, life: dur + 0.03, delay, row, flags: F.CEL3, heatOff: 0.12, fo: 0.95, es: 0.6, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (s, age, u, out) => { const hu = Math.min(1, age / dur), hx = L * hu, tx = Math.max(0, hx - Math.min(tailMax, hx)); if (hx - tx < 1) return false; const d = tx + (hx - tx) * s - 7 * sz; out.x = x0 + ux * d; out.y = y0 + uy * d; return true; },
    width: (s) => 3.4 * sz * Math.pow(s, 0.85) * Math.min(1, (1 - s) * 10 + 0.4) });
  if (o.flame) {
    const n = 2 + C.ord;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.4) / n * dur;
      sp(C, { cell: 'flame' + (i % 2), x: x0 + dx * (t / dur) - ux * 8, y: y0 + dy * (t / dur) - uy * 8, vx: -ux * 60, vy: -uy * 60 - 50, k: 3, life: 0.16 + 0.04 * C.ord, delay: delay + t,
        s: (7 + 2 * C.ord) * sz, s1: 4 * sz, rot: Math.atan2(-ux, uy) * 0.5, row: C.rw.main, flags: F.CEL3, outline: 1, core: 0, e1: 1.05, es: 0.3, fo: 0.8, tag: 'spark', seed: C.rnd() });
    }
  }
}

/* ───────── 武器反应（能力 / 增益牌的施放演出，制作人 2026-11-21："不要那个光柱了：菲尔举起的那把枪冒火，露缇亚的剑发出星光"） ─────────
 * 效果挂在骨骼演员的武器挂点上（剑柄 hand → 剑尖 tip；菲尔主枪口 muzzle），每帧现取锚点，跟着待机 / 动作走；不压脸和身体。 */
/** 现取 ref 的锚点 part（取不到就用 fb）。 */
function live(C, ref, part, fb) {
  return (out) => { if (!ref || !C.vfx.anchor(ref, part, out)) { out.x = fb.x; out.y = fb.y; } return out; };
}
const _H = { x: 0, y: 0 }, _T = { x: 0, y: 0 };
/** 露缇亚：星光沿剑身从剑柄流到剑尖 → 剑尖迸出四角星芒；罕见剑身拖星屑；稀有剑尖星芒更大 + 星屑绕剑身一周后收进剑尖。
 *  凛（o.ice）：同一套节拍换成冰——寒光沿大剑流到剑尖 → 剑尖一枚六角霜晶；罕见剑身落霜晶屑；稀有霜晶绕剑身一周收进剑尖（色行只用 R.ice / R.iceLt）。 */
function swordGlow(C, pid, o) {
  o = o || {};
  const ord = o.ord != null ? o.ord : C.ord, s = C.s, ice = !!o.ice, rowB = ice ? R.ice : R.star, rowL = ice ? R.iceLt : R.star, cell = ice ? 'frost' : 'glint';
  const chest = { x: C.src.x, y: C.src.y };
  const H = live(C, pid, 'hand', chest), Tp = live(C, pid, 'tip', { x: chest.x + 60 * C.face, y: chest.y + 40 });
  const blade = (f, out) => { H(_H); Tp(_T); out.x = _H.x + (_T.x - _H.x) * f; out.y = _H.y + (_T.y - _H.y) * f; return out; };
  const k = 1 + 0.25 * ord;
  // ① 剑身流光：一道细光沿剑刃从柄流到尖（条带，跟着剑走）
  C.vfx.strip({ segs: 14, life: 0.46, row: rowB, flags: F.CEL3, heatOff: 0.2, es: 0.5, e1: 1.05, fo: 0.8, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: (t, age, u, out) => { const hd = Math.min(1, u / 0.5), tl = Math.max(0, hd - 0.45); if (hd - tl < 0.01) return false; blade(0.12 + 0.88 * (tl + (hd - tl) * t), out); return true; },
    width: (t) => (ice ? 4.2 : 3.4) * k * s * Math.pow(Math.sin(Math.PI * t), 0.6) });
  // ② 剑尖星芒（凛：霜晶）
  sp(C, { cell, path: (u, out) => Tp(out), life: 0.36, delay: 0.2, s: 10 * s, s1: (ice ? 20 + 7 * ord : 26 + 10 * ord) * s * (ord >= 2 ? 1.25 : 1), sp: 5, rot: ice ? 0.26 : 0, vrot: ice ? 1.2 : 0, row: rowL, flags: F.CEL3, outline: 1.8, core: 1.6, es: 0.55, fo: 0.6, tag: 'shape', seed: C.rnd() });
  if (ord >= 1) {   // ③ 剑身拖出星屑（凛：霜晶屑往下落，冷气下沉）
    for (let i = 0; i < C.n(4); i++) {
      const f = 0.3 + 0.65 * C.rnd(), p0 = blade(f, { x: 0, y: 0 });
      sp(C, { cell, x: p0.x, y: p0.y, vx: (C.rnd() - 0.5) * 60, vy: ice ? 10 + C.rnd() * 30 : -30 - C.rnd() * 50, k: 2, gy: ice ? 60 : 0, life: 0.5 + C.rnd() * 0.2, delay: 0.12 + f * 0.25, s: 6 * s, s1: 3 * s,
        rot: ice ? C.rnd() * TAU : 0, row: rowL, flags: F.CEL3, outline: 1, core: 0.8, fi: 0.1, fo: 0.5, tag: 'spark', seed: C.rnd() });
    }
  }
  if (ord >= 2) {   // ④ 星屑绕剑身一周后收进剑尖
    const n = C.n(6);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      sp(C, { cell, life: 0.62, delay: 0.1, s: 7 * s, row: rowL, flags: F.CEL3, outline: 1, core: 0.8, fi: 0.1, fo: 0.85, tag: 'spark', seed: C.rnd(),
        path: (u, out) => { const m = blade(0.55, { x: 0, y: 0 }), a = a0 + u * TAU, r = 30 * s * (u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3); if (u < 0.7) { out.x = m.x + Math.cos(a) * r; out.y = m.y + Math.sin(a) * r * 0.45; } else { Tp(_T); const w = (u - 0.7) / 0.3, cx = m.x + Math.cos(a) * r, cy = m.y + Math.sin(a) * r * 0.45; out.x = cx + (_T.x - cx) * w; out.y = cy + (_T.y - cy) * w; } } });
    }
  }

}
/** 菲尔：举起的主枪枪口窜出一小团火（橙黄 + 粉红边缘）→ 化成余烬火星；转轮甩一圈小火花；罕见多一圈火舌、稀有火更旺 + 火星飞散。只用主枪口。 */
function gunBlaze(C, pid, o) {
  o = o || {};
  const ord = o.ord != null ? o.ord : C.ord, s = C.s, chest = { x: C.src.x, y: C.src.y };
  const M0 = live(C, pid, 'muzzle', { x: chest.x + 50 * C.face, y: chest.y }), Gp = live(C, pid, 'hand', chest);
  const k = (1 + 0.2 * ord) * (o.size || 1);
  for (let i = 0; i < 2 + (ord >= 2 ? 1 : 0); i++) {
    const dx = (i - 0.5) * 6 * s, rise = 22 + 10 * ord;
    shp(C, 'flame' + (i % 2), 0, 0, 7 * s * k, { s1: (15 + 3 * i) * s * k, sp: 3, life: 0.42 + 0.06 * ord, delay: i * 0.04, outline: 1.6, es: 0.35, row: R.fire, tag: 'core',
      path: (u, out) => { M0(out); out.x += dx; out.y -= rise * s * u; } });
  }
  if (ord >= 1) {   // 一圈火舌
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI / 2 + (i - 1.5) * 0.7;
      shp(C, 'flame' + (i % 2), 0, 0, 5 * s * k, { s1: 10 * s * k, sp: 3, life: 0.34, delay: 0.06, rot: (a + Math.PI / 2), outline: 1.2, es: 0.35, row: R.fire, tag: 'shape',
        path: (u, out) => { M0(out); out.x += Math.cos(a) * 12 * s * (0.4 + u); out.y += Math.sin(a) * 12 * s * (0.4 + u); } });
    }
  }
  // 余烬火星：火落下去之后从枪口飘起（位置取出手那一刻的枪口）
  const m = M0({ x: 0, y: 0 });
  motes(C, m.x, m.y - 8 * s, ord >= 2 ? 7 : 3, { cell: 'ember', s: 4, r: 8, sp0: ord >= 2 ? 120 : 30, sp1: ord >= 2 ? 260 : 80, up: 60, gy: -80, life: 0.6, delay: 0.3, row: R.ember, vrot: 8, outline: 0.8, core: 0, stagger: 0.12 });
  // 转轮转一下：握把处几粒切向小火花
  const g = Gp({ x: 0, y: 0 });
  for (let i = 0; i < 4; i++) {
    const an = (i / 4) * TAU + C.rnd() * 0.4;
    sp(C, { cell: 'tear', x: g.x + Math.cos(an) * 8 * s, y: g.y + Math.sin(an) * 8 * s, vx: -Math.sin(an) * 220, vy: Math.cos(an) * 220, k: 6, align: true, life: 0.16, delay: 0.02,
      s: 7 * s, sy: 0.8, row: R.fire, flags: F.CEL3, outline: 1, core: 0.8, tag: 'spark', seed: C.rnd() });
  }
}
/** 按出牌人的角色做武器反应（双人 / 通用牌按出牌人走）。ord 可覆盖档。 */
function weaponReact(C, pid, ord, o) {
  if (!pid) return;
  const ch = pid === C.pid ? C.char : pid === C.mateId ? C.mateChar : null;
  const Cx = pid === C.pid ? C : Object.assign({}, C, { src: C.mate || C.src });
  if (ch === 'gunner') gunBlaze(Cx, pid, Object.assign({ ord }, o));
  else swordGlow(Cx, pid, Object.assign({ ord, ice: ch === 'rin' }, o));
}

/* ───────── 母题 ───────── */
export const MOTIFS = {};
const M = MOTIFS;

/* —— 露缇亚：星光剑弧、星芒、月牙（冷青星辉） —— */
/** 星光剑弧：目标身上一道月牙刃（主刃 + 内侧细副刃），按段数交替方向；罕见加一道淡金残光弧 + 星屑，稀有再加一道更宽的亮弧。 */
M.slash = (C, a) => {
  const s = (a && a.size) || 1, alt = (C.hit | 0) % 2 === 0 ? 1 : -1, x = C.at.x, y = C.at.y;
  const g = alt > 0 ? { cx: x - 10, cy: y - 8, r: 92 * s, a0: -2.7, sw: 2.55, rot: -0.3, sy: 0.62, W: 13 * s, life: 0.3 } : { cx: x + 8, cy: y - 6, r: 88 * s, a0: 2.65, sw: -2.5, rot: 0.35, sy: 0.6, W: 13 * s, life: 0.3 };
  slashArc(C, g);
  if (C.ord >= 1) slashArc(C, Object.assign({}, g, { r: g.r * 1.16, W: 4.5 * s, delay: 0.035, life: 0.34 }), { row: subRow(C), inner: false });   // 副弧：露缇亚淡金线 / 凛霜白（主题 sub 行）
  if (C.ord >= 2) slashArc(C, Object.assign({}, g, { r: g.r * 1.32, W: 6 * s, delay: 0.02, life: 0.36, sw: g.sw * 1.05 }), { row: C.rw.light, inner: false });
  if (C.ord >= 1) M.stardust(C, { n: 5, spread: 70 * s });
};
/** 副弧行：主题的 sub（凛 = 霜白 R.iceLt），老上下文没有就退回淡金线。 */
function subRow(C) { return C.rw && C.rw.sub != null ? C.rw.sub : R.thread; }
/** 主题形状：星芒 / 余韵屑（凛 = 六角霜晶）。 */
const cellOf = (C, k) => (C.cl && C.cl[k]) || 'glint';
/** 星屑：细小星芒飘散（余韵）。 */
M.stardust = (C, a) => {
  const sprd = (a && a.spread) || 60;
  motes(C, C.at.x, C.at.y, (a && a.n) || 8, { cell: cellOf(C, 'dust'), r: sprd, s: 7, sp0: 30, sp1: 110, life: 0.55, up: 60, row: C.rw.light, stagger: 0.06 });
};
/** 星芒：命中点一颗星芒 + 一个朝攻击方向的小冲击星。 */
M.glint = (C, a) => {
  const sz = (a && a.size) || 1, x = C.at.x + (C.rnd() - 0.5) * 12, y = C.at.y - 8 + (C.rnd() - 0.5) * 10;
  star(C, x, y, (34 + 8 * C.ord) * sz * (C.cl && C.cl.star === 'frost' ? 0.82 : 1), { rot: (C.rnd() - 0.5) * 0.3, cell: cellOf(C, 'star') });
  flash(C, C.at.x, C.at.y, (24 + 6 * C.ord) * sz, { cell: 'burstDir', rot: C.face > 0 ? 0 : Math.PI, life: 0.14 });
  if (C.ord >= 1) sparks(C, C.at.x, C.at.y, 3, C.face > 0 ? 0 : Math.PI, 0.6, { s: 10 });
};
/** 凛的反斩：横扫宽刃贴住受击点，余冰向剑锋方向散开。 */
M.frostBlade = (C, a) => {
  const size = a.size || 1, x = C.at.x, y = C.at.y;
  slashArc(C, { cx: x, cy: y, r: 98 * size, a0: 2.9, sw: -2.85, rot: -0.1, sy: 0.42, W: 21 * size, life: 0.35 });
  iceShards(C, x, y, 4, -0.16, 0.45, { s: 9, sp0: 210, sp1: 440, gy: 500 });
};
/** 月牙（满月斩每段）：更宽的月牙刃 + 月尘；罕见起外加一道淡金细弧。 */
M.crescent = (C, a) => {
  const alt = (C.hit | 0) % 2 ? -1 : 1, R0 = (100 + 10 * C.ord) * ((a && a.size) || 1), x = C.at.x, y = C.at.y - 6;
  const g = { cx: x, cy: y, r: R0, a0: alt > 0 ? 3.35 : -0.2, sw: alt > 0 ? 3.1 : -3.1, rot: alt * -0.5, sy: 0.8, W: 15, life: 0.34, reveal: 0.22 };
  slashArc(C, g);
  if (C.ord >= 1) slashArc(C, Object.assign({}, g, { r: R0 * 1.17, W: 4, delay: 0.04, life: 0.38 }), { row: subRow(C), inner: false });
  M.stardust(C, { n: 5, spread: R0 * 0.7 });
};
/** 满月（满月斩收尾，稀有母题）：一轮三阶满月（月相冷影、环形山）在目标身后升起 → 一刀横断 → 速度线 + 冲击星 + 碎刃 + 卡通烟 + 地裂。 */
M.fullMoon = (C) => {
  const x = C.at.x, y = C.at.y - 14 * C.s, f = C.atFoot, s = C.s;
  shp(C, 'moon', x + 10 * s, y - 34 * s, 70 * s, { s1: 150 * s, sp: 8, life: 0.82, row: R.moon, flags: F.CEL3 | F.DETDARK, outline: 3, delay: 0.034, layer: 'under', es: 0.55, tag: 'shape' });
  C.vfx.strip({ segs: 8, life: 0.24, delay: 0.05, row: C.rw.main, flags: F.CEL3, heatOff: 0.45, es: 0.45, e1: 1.05, tag: 'core', seed: C.rnd(),
    path: (t, age, u, out) => { const h = Math.min(1, u / 0.22); out.x = x - 175 * s + 350 * s * t * h; out.y = y + (t - 0.5) * 22 * s; return h > 0.01; },
    width: (t) => 8 * s * Math.pow(Math.sin(Math.PI * t), 0.6) });
  shp(C, 'speedFan', x, y, 150 * s, { s1: 205 * s, sp: 5, life: 0.2, row: C.rw.main, heatOff: 0.15, outline: 0, rot: C.rnd() * TAU, delay: 0.034, es: 0.2, a: 0.9, tag: 'shape' });
  flash(C, x, C.at.y, 80, { cell: 'burst8', life: 0.22, delay: 0.034 });
  sparks(C, x, C.at.y, 8, 0, Math.PI, { s: 15, sp0: 500, sp1: 1000, delay: 0.034 });
  shards(C, x, C.at.y, 5, -Math.PI / 2, 1.3, { s: 12, delay: 0.04 });
  smoke(C, x, C.at.y + 20 * s, 4, { s: 36, life: 0.75, sp1: 130, delay: 0.1, r: 40 });
  decal(C, 'crack', f.x, f.y, 150, { life: 1.15, row: C.rw.main, delay: 0.034 });
  C.light(x, y, C.th.glow, 1.3, 340, 520);
};
/** 突刺：一道细长刃光从身后穿过目标（锐尖在前）+ 尖端星芒；罕见起加前向火花。 */
M.pierce = (C, a) => {
  const dir = C.face, len = 210 * ((a && a.size) || 1) * C.s, y = C.at.y - 4;
  const x0 = C.at.x - dir * len * 0.62, x1 = C.at.x + dir * len * 0.45;
  beam(C, x0, y + 8, x1, y - 6, 9 + 1.5 * C.ord, 0.26, { reveal: 0.28, tailAt: 0.38, headBias: 0.85 });
  star(C, x1, y - 6, 26 + 6 * C.ord, { cell: cellOf(C, 'star') });
  if (C.ord >= 1) sparks(C, C.at.x, y, 5, dir > 0 ? 0 : Math.PI, 0.4, { s: 12 });
};
/** 坠星：一道刃光从上方斜落到目标（落地闪 0.14 秒）；罕见加星屑。 */
M.meteor = (C) => {
  const x1 = C.at.x, y1 = C.at.y - 10, x0 = x1 - 150 * C.face + 60, y0 = y1 - 300;
  beam(C, x0, y0, x1, y1, 10 + 2 * C.ord, 0.28, { reveal: 0.5, tailAt: 0.5, headBias: 0.8 });
  flash(C, x1, y1, 46, { cell: 'burst8', life: 0.18, delay: 0.14 });
  if (C.ord >= 1) M.stardust(C, { n: 5, spread: 40 });
};
/** 流星雨（全体）：每个敌人身上几道坠星。 */
M.meteorRain = (C) => {
  C.foes().forEach((f, j) => {
    const k = 2 + C.ord;
    for (let i = 0; i < k; i++) {
      const dl = 0.05 * i + 0.04 * j, ox = (C.rnd() - 0.5) * 70;
      beam(C, f.x + ox + 120, f.y - 320, f.x + ox * 0.4, f.y - 10, 9, 0.28, { reveal: 0.55, delay: dl, headBias: 0.8 });
      flash(C, f.x + ox * 0.4, f.y - 10, 40, { cell: 'burst8', life: 0.16, delay: dl + 0.15 });
    }
  });
};
/** 星环斩：每个敌人脚下一圈扩开的环（地面层）+ 一道横向刃弧。 */
M.ringSweep = (C) => {
  C.foes().forEach((f, j) => {
    shock(C, f.fx, f.fy, 20, 120, { ground: true, delay: j * 0.04, life: 0.36 });
    slashArc(C, { cx: f.x, cy: f.y, r: 92, a0: 3.2, sw: 3.0, rot: 0, sy: 0.4, W: 11, life: 0.3, delay: j * 0.04 }, { inner: false });
  });
};
/** 星辰烙印：目标胸口压下一枚星盘刻环（由大到小）+ 星芒。 */
M.brand = (C) => {
  const row = C.markRow != null ? C.markRow : C.rw.main;
  shp(C, 'sigil', C.at.x, C.at.y, 100 * C.s, { s1: 42 * C.s, sp: 3, life: 0.46, row, outline: 1, core: 0, fo: 0.7, vrot: 3, tag: 'shape' });
  star(C, C.at.x, C.at.y, 40, { delay: 0.26, row });
};
/** 回旋星刃：一枚旋转碎刃飞向目标再飞回（拖尾）。 */
M.boomerang = (C) => {
  const sx = C.src.x + 30 * C.face, sy0 = C.src.y;
  travel(C, sx, sy0, C.at.x, C.at.y, 0.16, { bulge: 60, head: { cell: 'shard0', s: 22, vrot: 30 }, trail: { W: 5 } });
  travel(C, C.at.x, C.at.y, sx, sy0, 0.22, { delay: 0.18, bulge: -50, head: { cell: 'shard0', s: 18, vrot: -30 }, trail: { W: 4 } });
  flash(C, C.at.x, C.at.y, 30, { cell: 'burstDir', rot: C.face > 0 ? 0 : Math.PI, delay: 0.16 });
};
/** 破晓：淡金宽刃弧 + 放射光刃。 */
M.dawn = (C) => {
  slashArc(C, { cx: C.at.x, cy: C.at.y - 6, r: 100, a0: 3.5, sw: 2.9, rot: -0.3, sy: 0.75, W: 16, life: 0.34 }, { row: R.thread });
  M.rays(C, { row: R.thread });
};
/** 放射光刃（破晓、星爆收尾）。 */
M.rays = (C, a) => {
  sparks(C, C.at.x, C.at.y - 6, 9, 0, Math.PI, { s: 20, sp0: 420, sp1: 800, life: 0.26, gy: 0, row: (a && a.row != null) ? a.row : C.rw.main });
};
/** 极光贯星：长光束穿过目标（深青主束 + 淡金细束）+ 沿束星芒 + 命中冲击星。 */
M.aurora = (C) => {
  const dir = C.face, x0 = C.at.x - dir * 420, x1 = C.at.x + dir * 160, y0 = C.at.y + 10, y1 = C.at.y - 16;
  beam(C, x0, y0, x1, y1, 18, 0.44, { reveal: 0.25, tailAt: 0.45, headBias: 0.5, segs: 24 });
  beam(C, x0, y0 - 10, x1, y1 - 10, 6, 0.48, { reveal: 0.3, tailAt: 0.5, delay: 0.03, row: R.thread, headBias: 0.5, tag: 'shape' });
  for (let i = 0; i < C.n(8); i++) { const u = C.rnd(); star(C, lerp(x0, x1, u), lerp(y0, y1, u) + (C.rnd() - 0.5) * 24, 14, { life: 0.36, delay: 0.05 + u * 0.08 }); }
  flash(C, C.at.x, C.at.y, 70, { cell: 'burst8', life: 0.24, delay: 0.08 });
  C.light(C.at.x, C.at.y, C.th.glow, 1.2, 320, 380);
};
/** 星爆：目标处一圈星芒向外炸开 + 一笔环。 */
M.starburst = (C) => {
  const N = C.n(12);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + C.rnd() * 0.3, v = lerp(190, 460, C.rnd()) * C.s;
    sp(C, { cell: 'glint', x: C.at.x, y: C.at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, k: 3, s: 12 * C.s, s1: 5 * C.s, life: lerp(0.3, 0.5, C.rnd()), row: C.rw.light, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  shock(C, C.at.x, C.at.y, 30, 130, { life: 0.32 });
};
/** 缺省 v3 把精修零件挂在 C.over 上。母题内部直调 M.xxx 读不到这层，从这里转一次。look 为 v2 时 over 为空，像素与原来一致。 */
function overOf(C, name) { const t = C && C.over; return t && t[name]; }
/** 光环盾击：目标身前一面六角盾冲撞 + 剑光弧。 */
M.bash = (C) => {
  shp(C, 'hex', C.at.x - C.face * 30, C.at.y, 32 * C.s, { s1: 60 * C.s, sy: 1.3, sp: 6, life: 0.3, row: R.block, outline: 1.6, es: 0.45, tag: 'shape' });
  (overOf(C, 'slash') || M.slash)(C, { size: 0.85 });
};
/** 星光汇聚（蓄势）：星屑从四周收向出手者胸口，收拢时一个小冲击星。 */
M.gather = (C) => {
  const n = C.n(10);
  for (let i = 0; i < n; i++) {
    const an = C.rnd() * TAU, d = 90 + C.rnd() * 40;
    sp(C, { cell: i % 3 ? 'dot' : cellOf(C, 'dust'), x: C.src.x + Math.cos(an) * d, y: C.src.y + Math.sin(an) * d * 0.7, vx: -Math.cos(an) * d / 0.3, vy: -Math.sin(an) * d * 0.7 / 0.3,
      life: 0.3, delay: C.rnd() * 0.1, s: (i % 3 ? 5 : 9) * C.s, s1: 3 * C.s, row: C.rw.light, flags: F.CEL3, outline: 1, core: 1, fo: 0.85, tag: 'spark', seed: C.rnd() });
  }
  if (C.vfx.rim && C.pid) C.vfx.rim(C.pid, 1);
};
/** 光环：目标胸口两道压扁的一笔环 + 星屑。 */
M.halo = (C) => {
  // 光环类格挡（制作人 2026-11-21：去掉人身上的环状光）：出牌人的武器起反应 + 目标身前一面小六角框
  weaponReact(C, C.pid, Math.min(1, C.ord));
  const t = C.at, fx = t.x + 40 * C.s;
  shp(C, 'hex', fx, t.y, 26 * C.s, { s1: 46 * C.s, sy: 1.3, sp: 6, life: 0.42, delay: 0.15, row: R.block, outline: 1.4, core: 0, es: 0.55, tag: 'shape' });
};
/** 星盘刻环（地面层）：出手者脚下一枚刻度星盘展开 + 一笔环。 */
M.dial = (C) => {
  // 星盘守护 / 挺身 / 守望之誓：武器反应（不再在脚下铺星盘光环）
  weaponReact(C, C.pid, C.ord);
};
/** 荆棘环：脚下一圈朝外的弯刺弹出 + 地面环。 */
M.thornRing = (C) => {
  const f = C.srcFoot, n = C.n(8);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU;
    sp(C, { cell: (C.cl && C.cl.shard) || 'thorn', x: f.x + Math.cos(an) * 30 * C.s, y: f.y - 30 + Math.sin(an) * 12 * C.s, vx: Math.cos(an) * 130, vy: Math.sin(an) * 50, k: 4, life: 0.44, s: 16 * C.s, rot: an,
      row: C.rw.main, flags: F.CEL3, outline: 1.4, core: 0, e1: 1.05, es: 0.5, tag: 'shape', seed: C.rnd() });
  }
};
/** 光点飞向搭档（星辉鼓舞、输送）。 */
M.mote = (C) => {
  if (!C.mate) return;
  travel(C, C.src.x, C.src.y, C.mate.x, C.mate.y, 0.22, { bulge: 50, head: { cell: cellOf(C, 'star'), s: 16 }, trail: { W: 4, row: C.rw.light } });
  flash(C, C.mate.x, C.mate.y, 30, { cell: 'burst8', life: 0.16, delay: 0.22, row: C.rw.light });
};

/* —— 菲尔：枪口焰、弹壳、真弹头 + 焰尾、火光命中、玫瑰火（橙黄 + 粉红边缘，定稿） —— */
/** 枪口焰：三叉刃形枪口焰（两帧）+ 一圈小冲击星 + 前向火花；罕见加一小团枪烟。 */
M.muzzle = (C) => {
  const m = C.mz, an = Math.atan2(C.at.y - m.y, C.at.x - m.x);
  shp(C, 'muzzle', m.x + Math.cos(an) * 16, m.y + Math.sin(an) * 16, (24 + 6 * C.ord) * C.s, { s1: (34 + 7 * C.ord) * C.s, sp: 7, rot: an, life: 0.08 + 0.02 * C.ord, core: 2.4, outline: 2, hold: 1 / 30, es: 0.5 });
  sparks(C, m.x, m.y, 3, an, 0.35, { s: 10, sp0: 360, sp1: 640, life: 0.14, gy: 0 });
  if (C.ord >= 1) smoke(C, m.x, m.y, 1, { s: 14, life: 0.36, sp0: 30, sp1: 90, ang: an, half: 0.6 });
};
/** 子弹：从枪口飞向目标（C.lead 秒 = vfx_play 按距离算的飞行时长）。 */
M.tracer = (C) => { bullet(C, C.mz.x, C.mz.y, C.at.x, C.at.y); };
/** 焰尾子弹：子弹 + 弹头后几片往后飘的小火舌（罕见起更多）。 */
M.flameTracer = (C) => { bullet(C, C.mz.x, C.mz.y, C.at.x, C.at.y, { flame: true }); };
/** 弹壳：黄铜弹壳从枪身往后上方弹出，受重力落下（受环境光）。 */
M.casing = (C) => {
  const g = C.grip || C.mz, n = C.ord >= 2 ? 2 : 1;
  for (let i = 0; i < n; i++) sp(C, { cell: 'bullet', x: g.x, y: g.y, vx: -C.face * (70 + C.rnd() * 70), vy: -(170 + C.rnd() * 90), gy: 980, life: 0.5 + C.rnd() * 0.15, delay: i * 0.05,
    s: 7 * C.s, sy: 0.55, rot: C.rnd() * 3, vrot: 22 * (C.rnd() < 0.5 ? -1 : 1), row: R.gold, flags: F.CEL3, outline: 1, core: 0, lit: 1, fo: 0.8, tag: 'spark', seed: C.rnd() });
};
/** 转轮火花：枪身一圈火花沿切向甩出 + 一笔小环。 */
M.cylinder = (C) => {
  const g = C.grip || C.mz, n = C.n(6);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU + C.rnd() * 0.3, r = 12 * C.s;
    sp(C, { cell: 'tear', x: g.x + Math.cos(an) * r, y: g.y + Math.sin(an) * r, vx: -Math.sin(an) * 300, vy: Math.cos(an) * 300, k: 5, align: true, life: 0.18 + C.rnd() * 0.08,
      s: 10 * C.s, sy: 0.8, row: C.rw.main, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  shock(C, g.x, g.y, 8, 30, { life: 0.2 });
};
/** 火焰命中：朝弹道方向的冲击星 + 两片往上窜的火舌 + 火花；罕见加余烬片。 */
M.flameHit = (C, a) => {
  const x = C.at.x, y = C.at.y, sz = ((a && a.size) || 1) * C.s, an = C.mz ? Math.atan2(y - C.mz.y, x - C.mz.x) : (C.face > 0 ? 0 : Math.PI);
  shp(C, 'burstDir', x, y, (26 + 4 * C.ord) * sz, { s1: (50 + 6 * C.ord) * sz, sp: 7, rot: an, life: 0.15, core: 2.5, es: 0.45 });
  for (let i = 0; i < 2; i++) shp(C, 'flame' + i, x + (i ? 14 : -12) * sz, y - 8 * sz, 14 * sz, { s1: 28 * sz, sp: 3, life: 0.34, vy: -60, k: 2, outline: 2, delay: 0.02 * i, es: 0.4, tag: 'shape' });
  sparks(C, x, y, 4, an, 0.7, { s: 11 });
  if (C.ord >= 1) motes(C, x, y, 4, { cell: 'ember', s: 5, row: C.rw.ember, sp1: 140, gy: -90, life: 0.6, vrot: 8, outline: 0.8, core: 0 });
};
/** 引燃（灼烧附着的那一下）：边缘火窜高（演员着色器的 ignite 脉冲）+ 身周一圈火舌。 */
M.ignite = (C) => {
  const x = C.at.x, y = C.at.y;
  if (C.ref) C.vfx.ignite(C.ref);
  const n = C.n(5);
  for (let i = 0; i < n; i++) {
    const an = -Math.PI / 2 + (i / Math.max(1, n - 1) - 0.5) * 2.4;
    shp(C, 'flame' + (i % 2), x + Math.cos(an) * 50 * C.s, y + Math.sin(an) * 56 * C.s + 20, 12 * C.s, { s1: 22 * C.s, sp: 3, vy: -80, k: 2, rot: (an + Math.PI / 2) * 0.35, life: 0.32 + C.rnd() * 0.1, delay: i * 0.02, outline: 1.8, es: 0.35, row: R.fire, tag: 'shape' });
  }
  if (C.ord >= 1) C.light(x, y, C.th.glow, 0.7, 200, 260);
};
/** 花瓣：命中点迸出几片火焰花瓣（罕见起）。 */
M.petals = (C, a) => {
  if (C.ord < 1 && !(a && a.always)) return;
  const N = C.n((a && a.n) || 3);
  for (let i = 0; i < N; i++) {
    const an = C.rnd() * TAU, v = lerp(100, 220, C.rnd()) * C.s;
    sp(C, { cell: 'petal', x: C.at.x, y: C.at.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v - 50, k: 2.5, gy: 70, s: 11 * C.s, s1: 14 * C.s, rot: an + Math.PI / 2, vrot: (C.rnd() - 0.5) * 10,
      life: lerp(0.45, 0.65, C.rnd()), row: R.rose, flags: F.CEL3, outline: 1.3, core: 0, e1: 1.05, es: 0.5, tag: 'shape', seed: C.rnd() });
  }
};
/** 玫瑰火：一朵三阶火焰玫瑰在目标身上旋开（有限动画）+ 外圈花瓣旋散 + 冲击星；罕见起加余烬。 */
M.rose = (C, a) => {
  const x = C.at.x, y = C.at.y - 6 * C.s, sz = ((a && a.size) || 1) * (0.9 + 0.15 * C.ord) * C.s;
  shp(C, 'rose', x, y, 18 * sz, { s1: 64 * sz, sp: 5, rot: -0.6, vrot: 2.0, life: 0.72, row: R.rose, outline: 2.6, es: 0.52, tag: 'shape' });
  const N = C.n(5 + 2 * C.ord);
  for (let i = 0; i < N; i++) {
    const an = (i / N) * TAU + C.rnd() * 0.4, v = (150 + C.rnd() * 120) * sz;
    sp(C, { cell: 'petal', x: x + Math.cos(an) * 22 * sz, y: y + Math.sin(an) * 16 * sz, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.7, k: 2.6, gy: 70, s: 10 * sz, s1: 15 * sz, rot: an + Math.PI / 2, vrot: 5,
      life: 0.72, delay: 0.12, row: R.rose, flags: F.CEL3, outline: 1.2, core: 0, e1: 1.05, es: 0.45, tag: 'shape', seed: C.rnd() });
  }
  flash(C, x, y, 44 * sz / C.s, { cell: 'burst8', life: 0.18, row: C.rw.main });
  if (C.ord >= 1) motes(C, x, y, 6, { cell: 'ember', s: 5, row: C.rw.ember, sp1: 200, gy: -70, life: 0.7, vrot: 8, outline: 0.8, core: 0 });
  C.light(x, y, C.pal.fire2, 0.9 + 0.2 * C.ord, 240 + 40 * C.ord, 360);
};
/** 焰心（焰心爆破的蓄力）：枪口前一颗焰心长大（三阶、带描边）+ 速度线往里收 + 余烬吸入。 */
M.heart = (C) => {
  const m = C.mz, an = Math.atan2(C.at.y - m.y, C.at.x - m.x), x = m.x + Math.cos(an) * 30, y = m.y + Math.sin(an) * 30;
  shp(C, 'heart', x, y, 4 * C.s, { s1: 22 * C.s, sp: 1.6, life: 0.42, core: 2, outline: 2, es: 0.85, hold: HOLD });
  shp(C, 'speedFan', x, y, 80 * C.s, { s1: 24 * C.s, sp: 1.4, life: 0.34, heatOff: 0.1, outline: 0, a: 0.85, fo: 0.85, tag: 'shape' });
  const n = C.n(8);
  for (let i = 0; i < n; i++) {
    const a2 = C.rnd() * TAU, d = 56 + C.rnd() * 30;
    sp(C, { cell: 'ember', x: x + Math.cos(a2) * d, y: y + Math.sin(a2) * d, vx: -Math.cos(a2) * d / 0.28, vy: -Math.sin(a2) * d / 0.28, life: 0.28, delay: C.rnd() * 0.08, s: 5 * C.s, s1: 2 * C.s, rot: a2,
      row: C.rw.ember, flags: F.CEL3, outline: 0.8, core: 0, fo: 0.8, tag: 'spark', seed: C.rnd() });
  }
};
/** 爆破（焰心爆破 / 爆燃弹）：冲击星 → 三阶爆团（有限动画、彩色描边）→ 速度线 + 一笔环 + 卡通烟 + 火花 + 余烬片 + 地面焦裂。 */
M.blast = (C, a) => {
  const x = C.at.x, y = C.at.y - 8 * C.s, sz = ((a && a.size) || 1) * C.s, f = C.atFoot;
  const an = C.mz ? Math.atan2(C.at.y - C.mz.y, C.at.x - C.mz.x) : 0;
  shp(C, 'burstDir', x, y, 40 * sz, { s1: 80 * sz, sp: 8, rot: an, life: 0.12, core: 3, es: 0.35 });
  shp(C, 'blast', x, y, 50 * sz, { s1: 118 * sz, sp: 8, life: 0.55, core: 4, heatOff: -0.12, heatK: 1.15, outline: 3, es: 0.42, rot: C.rnd() * 0.4 });
  if (C.ord >= 1) shp(C, 'speedFan', x, y, 150 * sz, { s1: 205 * sz, sp: 5, life: 0.2, heatOff: 0.15, outline: 0, rot: C.rnd() * TAU, tag: 'shape' });
  shock(C, x, y, 44 * sz / C.s, 160 * sz / C.s, { life: 0.3, dist: C.ord >= 2 ? 12 : 0 });
  smoke(C, x, y, 4 + C.ord, { s: 40 * sz / C.s, sp0: 90, sp1: 220, life: 0.8, delay: 0.12, r: 36 * sz / C.s });
  sparks(C, x, y, 8, 0, Math.PI, { s: 15, sp0: 500, sp1: 1000 });
  motes(C, x, y, 6, { cell: 'ember', s: 5, row: C.rw.ember, sp0: 200, sp1: 420, gy: 500, k: 1.5, life: 0.7, vrot: 8, outline: 1, core: 0, up: 0 });
  decal(C, 'crack', f.x, f.y, 140 * sz / C.s, { row: C.rw.ember, life: 1.1 });
  C.light(x, y, C.th.glow, 1.1 + 0.2 * C.ord, 300, 420);
};
/** 散射：枪口几颗小弹丸同时打向全部敌人。 */
M.spray = (C) => {
  const m = C.mz;
  C.foes().forEach((f) => {
    const an = Math.atan2(f.y - m.y, f.x - m.x), d = Math.hypot(f.x - m.x, f.y - m.y);
    for (let i = 0; i < C.n(3); i++) {
      const aa = an + (C.rnd() - 0.5) * 0.12;
      bullet(C, m.x, m.y, m.x + Math.cos(aa) * d, m.y + Math.sin(aa) * d, { size: 0.7, tail: 0.7, delay: C.rnd() * 0.03, dur: flightOf(m.x, m.y, f.x, f.y) });
    }
  });
};
/** 热浪：一笔环从出手者脚下扩到整个场地（地面层，两道）。 */
M.heatWave = (C) => {
  const f = C.srcFoot;
  shock(C, f.x, f.y, 40, 900, { ground: true, life: 0.62, sp: 2.4 });
  shock(C, f.x, f.y, 30, 600, { ground: true, life: 0.52, delay: 0.06, sp: 2.4, row: C.rw.ember });
};
/** 焚尽：目标身上的火舌往里收，再一下冲击星炸开。 */
M.consume = (C) => {
  const x = C.at.x, y = C.at.y;
  for (let i = 0; i < C.n(8); i++) {
    const an = C.rnd() * TAU, d = 74 + C.rnd() * 30;
    sp(C, { cell: 'flame' + (i % 2), x: x + Math.cos(an) * d, y: y + Math.sin(an) * d * 0.8, vx: -Math.cos(an) * d / 0.18, vy: -Math.sin(an) * d * 0.8 / 0.18, life: 0.18, s: 13 * C.s, s1: 6 * C.s,
      rot: an - Math.PI / 2, row: C.rw.main, flags: F.CEL3, outline: 1.4, core: 0, fo: 0.85, tag: 'shape', seed: C.rnd() });
  }
  flash(C, x, y, 64, { cell: 'burst8', life: 0.22, delay: 0.17 });
};
/** 燎原：火沿抛物线从目标跳到其余敌人（火舌头 + 焰尾）。 */
M.spread = (C) => {
  const src = C.at;
  C.foes().forEach((f) => {
    if (Math.abs(f.x - src.x) < 4 && Math.abs(f.y - src.y) < 4) return;
    travel(C, src.x, src.y, f.x, f.y, 0.24, { bulge: 110, head: { cell: 'flame0', s: 16, row: C.rw.main }, trail: { W: 6, row: C.rw.main } });
    flash(C, f.x, f.y, 40, { cell: 'burstDir', rot: -Math.PI / 2, life: 0.16, delay: 0.24 });
  });
};
/** 弹幕：每个敌人头上斜落几发焰尾弹。 */
M.barrage = (C) => {
  C.foes().forEach((f, j) => {
    for (let i = 0; i < 2 + C.ord; i++) {
      const dl = i * 0.06 + j * 0.03, ox = (C.rnd() - 0.5) * 80;
      bullet(C, f.x + ox - 160, f.y - 280, f.x + ox * 0.3, f.y - 6, { flame: true, size: 1.1, delay: dl, dur: 0.14 });
      flash(C, f.x + ox * 0.3, f.y - 6, 36, { cell: 'burstDir', rot: -1.1, life: 0.14, delay: dl + 0.14 });
    }
  });
};
/** 信号弹 / 标定弹：一发亮弹沿弧线飞去（拖一道亮尾）。 */
M.flareShell = (C) => {
  const m = C.mz;
  travel(C, m.x, m.y, C.at.x, C.at.y, C.lead + 0.04, { bulge: 70, head: { cell: 'burst8', s: 14, row: R.thread, vrot: 12 }, trail: { W: 5, row: R.thread } });
};
/** 落点闪（信号弹落点）：淡金冲击星。 */
M.flash = (C) => { flash(C, C.at.x, C.at.y, 56, { cell: 'burst8', row: R.thread, life: 0.2 }); };
/** 准星：目标身上一枚准星刻符收紧。 */
M.scope = (C) => { shp(C, 'scope', C.at.x, C.at.y, 84 * C.s, { s1: 44 * C.s, sp: 3, life: 0.34, outline: 1, core: 0, fo: 0.7, vrot: 1.5, tag: 'shape' }); };
M.scopeSelf = (C) => { const at = C.at; C.at = C.src; M.scope(C); C.at = at; };
/** 火圈（伏星焰幕翻开）：一圈火舌（不触发引燃脉冲）。 */
M.flameRing = (C) => { const r = C.ref; C.ref = null; M.ignite(C); C.ref = r; };
/** 开火（伏星翻开）：盖牌人枪口朝 C.foe 开火 + 子弹 + 落点火光。C.foe = 伏星的目标（TRAP_FLIP.src：被攻击类 = 攻击者；
 *  菲尔 v2 火力掩护 = 搭档那张攻击牌的目标；预判射击 = 意图伤害最高的敌人）。参数 flame=1 换焰尾弹道（焰弹追射）。 */
M.counterShot = (C, a) => {
  if (!C.foe) return;
  const lead = flightOf(C.mz.x, C.mz.y, C.foe.x, C.foe.y);
  const C2 = Object.assign({}, C, { at: C.foe, lead });
  const flame = !!(a && a.flame);
  (overOf(C2, 'muzzle') || M.muzzle)(C2);
  (overOf(C2, flame ? 'flameTracer' : 'tracer') || (flame ? M.flameTracer : M.tracer))(C2);
  C.vfx.emit({ delay: lead, dur: 0.0001, tick() { (overOf(C2, 'flameHit') || M.flameHit)(C2, { size: 0.8 }); return false; } });
};
/** 火墙（伏星焰幕翻开）：伏星位升起一排火舌，再有一股火扑向攻击者。 */
M.fireWall = (C) => {
  const t = C.slot || C.at;
  for (let i = 0; i < C.n(7); i++) shp(C, 'flame' + (i % 2), t.x + (i - 3) * 13 * C.s, t.y + 20, 14 * C.s, { s1: 24 * C.s, sp: 3, vy: -110 - C.rnd() * 60, k: 1.5, life: 0.42 + C.rnd() * 0.12, delay: i * 0.015, outline: 1.8, es: 0.35, tag: 'shape' });
  if (!C.foe) return;
  travel(C, t.x, t.y - 10, C.foe.x, C.foe.y, 0.22, { delay: 0.1, bulge: 60, head: { cell: 'flame0', s: 16 }, trail: { W: 6 } });
  flash(C, C.foe.x, C.foe.y, 44, { cell: 'burstDir', rot: C.face > 0 ? 0 : Math.PI, life: 0.18, delay: 0.32 });
};

/* —— 能力 / 技能的施放 —— */
/** 施放：脚下一枚主题色星盘刻环展开（地面层）+ 几颗星屑上升。 */
M.cast = (C) => {
  const f = C.srcFoot;
  decal(C, 'sigil', f.x, f.y, 92, { s: 40 * C.s, life: 0.42, vrot: 1.5, outline: 0.8 });
  motes(C, f.x, f.y - 10, 3, { cell: cellOf(C, 'dust'), r: 60, s: 5, sp0: 10, sp1: 30, up: 200, gy: -200, life: 0.5, row: C.rw.light });
};
/** 能力光环：施放 + 一道竖直光刃从脚下升起。 */
M.aura = (C) => {
  // 能力牌施放（制作人 2026-11-21：去掉光柱，改成武器起反应）：露缇亚剑发星光、菲尔主枪冒火；按品级加强
  weaponReact(C, C.pid, C.ord);
  if (C.vfx.rim && C.pid) C.vfx.rim(C.pid, 0.7);
};
/** 环绕星芒（星辉呼应）：几颗星芒绕出手者转一圈。 */
M.orbit = (C) => {
  // 环绕星芒（星辉呼应 / 星河不息）：几颗星芒绕剑身转一圈后收进剑尖（不再绕人身）
  if (C.char === 'gunner') { gunBlaze(C, C.pid, { ord: Math.max(1, C.ord) }); return; }
  swordGlow(C, C.pid, { ord: 2, ice: C.char === 'rin' });
};
/** 升起的剑影（星辉剑势）。 */
M.risingBlades = (C) => {
  // 星辉剑势：剑尖向上弹出几道小星剑（画在人物身后），剑身同时亮一下
  const s = C.s, tip = { x: 0, y: 0 };
  if (!C.vfx.anchor(C.pid, 'tip', tip)) { tip.x = C.src.x + 60 * C.face; tip.y = C.src.y + 40; }
  for (let i = 0; i < C.n(4); i++) sp(C, { cell: 'sword', x: tip.x + (i - 1.5) * 16 * s, y: tip.y, vy: -380 - i * 30, vx: (i - 1.5) * 30, k: 2.6, life: 0.44, delay: 0.12 + i * 0.04, s: 22 * s, rot: -Math.PI / 2,
    row: C.rw.main, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.55, tag: 'shape', seed: C.rnd(), layer: 'under' });
};
/** 银河剑阵（稀有母题）：八柄星剑环绕出手者转一圈后向外射出 + 地面星盘。 */
M.galaxy = (C) => {
  // 银河剑阵（稀有）：剑尖前方展开一扇八柄星剑（画在人物身后），停一拍后朝敌方射出；剑身星光
  const s = C.s, tip = { x: 0, y: 0 }, n = 8;
  if (!C.vfx.anchor(C.pid, 'tip', tip)) { tip.x = C.src.x + 60 * C.face; tip.y = C.src.y + 40; }
  const cx = tip.x + 40 * C.face * s, cy = tip.y - 70 * s;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.32, R0 = 86 * s, ex = cx + Math.cos(a) * R0, ey = cy + Math.sin(a) * R0 * 0.8;
    sp(C, { cell: 'sword', life: 0.7, delay: i * 0.03, s: 22 * s, row: C.rw.main, flags: F.CEL3, outline: 1.2, core: 1, fi: 0.1, fo: 0.85, align: true, tag: 'shape', seed: C.rnd(), layer: 'under',
      path: (u, out) => { if (u < 0.6) { const w = Math.min(1, u / 0.25); out.x = tip.x + (ex - tip.x) * w; out.y = tip.y + (ey - tip.y) * w; } else { const w = (u - 0.6) / 0.4; out.x = ex + 900 * C.face * w * w; out.y = ey + 60 * w; } } });
  }
};
/** 晨星（稀有能力）：一颗大星芒从出手者头顶升起（淡金）+ 放射光刃。 */
M.morningStar = (C) => {
  // 晨星（稀有能力）：剑尖升起一颗淡金大星芒 + 放射光刃（在剑尖上方，不压脸）
  const s = C.s, tip = { x: 0, y: 0 };
  if (!C.vfx.anchor(C.pid, 'tip', tip)) { tip.x = C.src.x + 60 * C.face; tip.y = C.src.y + 40; }
  shp(C, 'glint', tip.x, tip.y - 20 * s, 18 * s, { s1: 54 * s, vy: -110, k: 2.4, sp: 3, life: 0.74, delay: 0.15, row: R.thread, core: 2, outline: 2.2, es: 0.6, tag: 'shape' });
  sparks(C, tip.x, tip.y - 70 * s, 8, 0, Math.PI, { s: 16, sp0: 260, sp1: 500, life: 0.3, gy: 0, delay: 0.3, row: R.thread });
};
/** 余烬环身（余烬星火、共燃、灯烬）：余烬片绕身上飘。 */
M.embers = (C) => {
  // 余烬环身（余烬星火 / 共燃 / 灯烬）：主枪口飘出余烬火星（不绕人身）
  const m = { x: 0, y: 0 };
  if (!C.vfx.anchor(C.pid, 'muzzle', m)) { m.x = C.src.x + 50 * C.face; m.y = C.src.y; }
  motes(C, m.x, m.y - 6 * C.s, 8, { cell: 'ember', r: 14, s: 5, sp0: 30, sp1: 110, up: 80, gy: -120, life: 0.75, row: C.rw.ember, vrot: 6, outline: 0.8, core: 0, stagger: 0.25 });
};
/** 枪焰（烈焰弹头）：两支枪口各冒一束火舌。 */
M.gunFlame = (C) => {
  // 枪焰（烈焰弹头）：主枪口的火更旺一档
  gunBlaze(C, C.pid, { ord: 2, size: 1.25 });
};
/** 环绕火弹（星引焰弹）：几颗焰心绕出手者转。 */
M.orbitShells = (C) => {
  const c = C.src, n = C.n(5);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    const M0 = live(C, C.pid, 'muzzle', { x: c.x + 50 * C.face, y: c.y });
    sp(C, { cell: 'heart', path: (u, out) => { M0(out); const an = a0 + u * 6; out.x += Math.cos(an) * 26 * C.s; out.y += Math.sin(an) * 12 * C.s - 10 * C.s; }, life: 0.72, s: 11 * C.s,
      row: C.rw.main, flags: F.CEL3, outline: 1.4, core: 1.2, fi: 0.15, fo: 0.7, tag: 'shape', seed: C.rnd() });
  }
};
/** 星潮（诺瓦稀有）：一笔环从出手者扫过全场（地面层）+ 双方身上一颗星芒。 */
M.tide = (C) => {
  const f = C.srcFoot;
  shock(C, f.x, f.y, 30, 1000, { ground: true, life: 0.72, sp: 2.2 });
  for (const a of C.allies()) star(C, a.x, a.y, 32, { delay: 0.25 });
};
/** 净化：一笔环收拢 + 星芒。 */
M.purify = (C) => {
  shp(C, 'brushRing', C.at.x, C.at.y, 120 * C.s, { s1: 26 * C.s, sp: 2, life: 0.34, row: R.thread, outline: 1.4, es: 0.6, tag: 'shape' });
  star(C, C.at.x, C.at.y, 34, { delay: 0.3, row: R.thread });
};
/** 过载：胸口一颗冲击星 + 电火花。 */
M.overload = (C) => {
  const ox = C.src.x + 46 * C.face * C.s, oy = C.src.y + 10 * C.s;
  flash(C, ox, oy, 32, { cell: 'burst8', life: 0.22 });
  sparks(C, ox, oy, 7, C.face > 0 ? 0 : Math.PI, 1.2, { s: 12, sp0: 320, sp1: 620, life: 0.18, gy: 0 });
  if (C.vfx.rim && C.pid) C.vfx.rim(C.pid, 1);
};
/** 回溯：刻环倒转收拢 + 星屑螺旋收拢。 */
M.rewind = (C) => {
  shp(C, 'sigil', C.src.x, C.src.y, 110 * C.s, { s1: 42 * C.s, sp: 2, life: 0.52, vrot: -6, outline: 1, core: 0, fo: 0.7, tag: 'shape' });
  M.gather(C);
};

/* —— 机制（星痕识别色） —— */
/** 刻印飞入：识别色刻环从上方飞进目标胸口，收成一颗星芒。delta 层 → 最多 3 枚；罕见起带拖尾。 */
M.markFly = (C, a) => {
  const row = C.markRow, n = Math.min(3, Math.max(1, a.delta | 0));
  for (let i = 0; i < n; i++) {
    const x0 = C.at.x + (i - (n - 1) / 2) * 34 * C.s, y0 = C.at.y - 120 * C.s, dl = i * 0.045;
    travel(C, x0, y0, C.at.x, C.at.y, 0.16, { delay: dl, bulge: -20, head: { cell: 'sigil', s: 26, row, vrot: 6, outline: 0.8, core: 0 }, trail: C.ord >= 1 ? { W: 3.5, row } : false });
    star(C, C.at.x, C.at.y, 26, { delay: dl + KEYS.markFly, row });
  }
};
/** 星落（星落斩的刻印）：星芒从高处坠进胸口，带一道细刃光。 */
M.markFall = (C, a) => {
  const row = C.markRow, n = Math.min(3, Math.max(1, a.delta | 0));
  for (let i = 0; i < n; i++) {
    const x0 = C.at.x + (i - (n - 1) / 2) * 30 * C.s, dl = i * 0.045;
    beam(C, x0 + 34, C.at.y - 180 * C.s, C.at.x, C.at.y, 4.5, 0.22, { reveal: 0.7, tailAt: 0.55, delay: dl, row, headBias: 0.85 });
    star(C, C.at.x, C.at.y, 28, { delay: dl + KEYS.markFall, row });
  }
};
/** 星芒倍增：目标身上的星痕一颗分裂成几颗向外弹。 */
M.markMultiply = (C) => {
  const row = C.markRow, N = C.n(7);
  for (let i = 0; i < N; i++) {
    const an = (i / N) * TAU, v = lerp(130, 280, C.rnd()) * C.s;
    sp(C, { cell: 'glint', x: C.at.x, y: C.at.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, s: 13 * C.s, s1: 6 * C.s, life: lerp(0.32, 0.48, C.rnd()), row, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.5, tag: 'shape', seed: C.rnd() });
  }
  flash(C, C.at.x, C.at.y, 40, { cell: 'burst8', row, life: 0.18 });
};
/** 引爆（收束后炸开）：星痕先从一圈往胸口收（0.12 秒），再炸开（冲击星 + 一笔环 + 碎刃）。style：shatter（缺省）/ flame（火：加火舌）/ cross（双色交错刃光）。 */
/** 引爆两套（v1.8，director.DET）：a.side = 'coop' 配合引爆（引爆搭档的星痕）= 两色：星芒从两色交替汇聚、两层爆闪错开 30 ms、外圈引爆者色第二道环、两色碎刃；
 *  'self' 自爆（引爆自己的星痕）= 单色、整体 × 0.78、汇聚星芒最多 4 颗、只一道环、碎刃减半、不放交叉光刃。markRow = 被引爆的星痕色，markRow2 = 引爆者色（只配合引爆有）。 */
M.detonate = (C, a) => {
  const co = a.side !== 'self', row = C.markRow, row2 = co && C.markRow2 != null ? C.markRow2 : row;
  const x = C.at.x, y = C.at.y, L = Math.min(6, Math.max(1, a.layers | 0)), style = a.style || 'shatter', kz = co ? 1 : 0.78;
  const nG = co ? Math.max(L, 2) : Math.min(L, 4);
  for (let i = 0; i < nG; i++) {
    const an = (i / nG) * TAU + 0.3, d = 70 * C.s * kz;
    sp(C, { cell: 'glint', x: x + Math.cos(an) * d, y: y + Math.sin(an) * d * 0.5, vx: -Math.cos(an) * d / 0.12, vy: -Math.sin(an) * d * 0.5 / 0.12, life: 0.12, s: 16 * C.s * kz, s1: 9 * C.s * kz,
      row: co && i % 2 ? row2 : row, flags: F.CEL3, outline: 1.4, core: 1.2, fi: 0, fo: 0.9, tag: 'shape', seed: C.rnd() });
  }
  const dl = 0.12;
  flash(C, x, y, (66 + 6 * L) * kz, { cell: 'burst8', row, delay: dl, life: co ? 0.26 : 0.2 });
  shock(C, x, y, 24 * kz, (100 + 6 * L) * kz * (style === 'flame' ? 1.1 : 1), { delay: dl, life: 0.3, row });
  shards(C, x, y, co ? 3 + L : 2 + (L >> 1), 0, Math.PI, { delay: dl, s: 12 * kz, row, sp0: 240 * kz, sp1: 520 * kz, gy: 300 });
  if (co) {
    flash(C, x, y, 58 + 6 * L, { cell: 'burst8', row: row2, delay: dl + 0.03, life: 0.24, rot: Math.PI / 8 });   // 第二层爆闪（引爆者色）转半格，和第一层错开成十六芒
    shock(C, x, y, 30, 136 + 8 * L, { delay: dl + 0.05, life: 0.36, row: row2 });
    shards(C, x, y, 3 + L, 0, Math.PI, { delay: dl + 0.02, s: 12, row: row2, sp0: 260, sp1: 560, gy: 300 });
  }
  if (style === 'flame') {
    for (let i = 0; i < C.n(co ? 6 : 4); i++) {
      const an = (i / 6) * TAU + C.rnd() * 0.4, v = lerp(150, 290, C.rnd()) * C.s;
      sp(C, { cell: 'flame' + (i % 2), x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, s: 12 * C.s, s1: 20 * C.s, rot: an + Math.PI / 2, life: lerp(0.24, 0.36, C.rnd()), delay: dl,
        row: R.fire, flags: F.CEL3, outline: 1.6, core: 0, e1: 1.05, es: 0.35, tag: 'shape', seed: C.rnd() });
    }
  } else if (style === 'cross' && co && C.markRow2 != null) {
    beam(C, x - 96, y - 74, x + 96, y + 74, 7, 0.32, { reveal: 0.3, delay: dl, row, headBias: 0.5 });
    beam(C, x + 96, y - 74, x - 96, y + 74, 7, 0.32, { reveal: 0.3, delay: dl + 0.03, row: C.markRow2, headBias: 0.5 });
  }
};
/** 配合引爆之后那段伤害的落点加层：两色斜十字星芒（被引爆色 + 引爆者色）+ 一道两色环。自爆之后不加。 */
M.detHitCoop = (C) => {
  const x = C.at.x, y = C.at.y, row = C.markRow, row2 = C.markRow2 != null ? C.markRow2 : row;
  shp(C, 'glint', x - 10 * C.s, y, 22 * C.s, { s1: 74 * C.s, sp: 5, life: 0.3, row, core: 2.4, outline: 2.2, es: 0.55, rot: Math.PI / 4, tag: 'core' });
  shp(C, 'glint', x + 10 * C.s, y, 22 * C.s, { s1: 74 * C.s, sp: 5, life: 0.3, delay: 0.03, row: row2, core: 2.4, outline: 2.2, es: 0.55, rot: -Math.PI / 4, tag: 'core' });
  shock(C, x, y, 26, 150, { life: 0.34, row: row2 });
};
/** 回响：一颗星芒从目标拱起飞向搭档（拖尾）。 */
M.echo = (C, a) => {
  if (!a.to) return;
  travel(C, C.at.x, C.at.y, a.to.x, a.to.y, 0.5, { delay: 0.05, bulge: 140, head: { cell: 'glint', s: 18, row: C.markRow }, trail: { W: 3.5, row: C.markRow } });
};
/** 格挡护盾：目标身前一面六角框弹出；来自搭档时先飞一颗出牌者色星芒。 */
M.shield = (C, a) => {
  const t = C.at, dl = C.mate && a.fromMate ? 0.18 : 0;
  if (dl) travel(C, C.src.x, C.src.y, t.x, t.y, 0.18, { bulge: 40, head: { cell: cellOf(C, 'star'), s: 14 }, trail: { W: 3, row: C.rw.light } });
  const fx = t.x + (a.face || 1) * 42 * C.s;
  shp(C, 'hex', fx, t.y, 30 * C.s, { s1: (56 + 6 * C.ord) * C.s, sy: 1.3, sp: 6, life: 0.46, delay: dl, row: R.block, outline: 1.6, core: 0, es: 0.55, tag: 'shape' });
  if (C.ord >= 1) motes(C, fx, t.y, 4, { cell: cellOf(C, 'dust'), s: 8, row: R.block, sp0: 40, sp1: 120, life: 0.42, delay: dl + 0.05 });
  if (C.ord >= 2) shock(C, fx, t.y, 30, 72, { sy: 1.3, life: 0.36, delay: dl, row: R.block });
};
/** 伏星盖下：一枚小刻环落进伏星位。 */
M.trapSet = (C) => { if (!C.slot) return; shp(C, 'sigil', C.slot.x, C.slot.y - 64, 26 * C.s, { s1: 18 * C.s, vy: 280, k: 4, life: 0.28, vrot: 3, outline: 0.8, core: 0, tag: 'shape' }); };
/** 伏星翻开：封印刻环放大碎开（盖牌人色）+ 碎刃 + 一笔环。 */
M.trapFlip = (C) => {
  const t = C.slot || C.at, row = C.markRow != null ? C.markRow : C.rw.main;
  shp(C, 'sigil', t.x, t.y, 24 * C.s, { s1: 70 * C.s, sp: 4, life: 0.38, vrot: 4, row, outline: 1, core: 0, es: 0.45, tag: 'shape' });
  shards(C, t.x, t.y, 6, 0, Math.PI, { s: 11, row, sp0: 170, sp1: 330, gy: 200 });
  shock(C, t.x, t.y, 14, 60, { life: 0.3, row });
};
/** 双人对拍：两股（出牌者色 / 搭档色）从两人胸口沿相反弧线汇向目标，交汇处双色冲击星 + 两道一笔环 + 星芒。 */
M.duo = (C, a) => {
  const t = C.at, ra = C.pid === 'p2' ? R.p2 : R.p1, rb = ra === R.p1 ? R.p2 : R.p1, sz = (a && a.size) || 1;
  travel(C, C.src.x, C.src.y, t.x, t.y, 0.2, { bulge: 90, head: { cell: 'glint', s: 18, row: ra }, trail: { W: 5, row: ra } });
  travel(C, (C.mate || C.src).x, (C.mate || C.src).y, t.x, t.y, 0.2, { bulge: -90, head: { cell: 'glint', s: 18, row: rb }, trail: { W: 5, row: rb } });
  flash(C, t.x, t.y, 50 * sz, { cell: 'burst8', row: ra, delay: 0.2, life: 0.22 });
  shock(C, t.x, t.y, 20, 96 * sz, { delay: 0.2, life: 0.32, row: ra });
  shock(C, t.x, t.y, 20, 118 * sz, { delay: 0.23, life: 0.36, row: rb });
  if (C.ord >= 1) { motes(C, t.x, t.y, 5, { s: 8, row: ra, sp0: 170, sp1: 380, delay: 0.2, life: 0.42 }); motes(C, t.x, t.y, 5, { s: 8, row: rb, sp0: 170, sp1: 380, delay: 0.2, life: 0.42 }); }
};
/** 双人盾：两层六角框，内外各一色。 */
M.duoShield = (C) => {
  const t = C.at, ra = C.pid === 'p2' ? R.p2 : R.p1, rb = ra === R.p1 ? R.p2 : R.p1;
  shp(C, 'hex', t.x + 38, t.y, 26 * C.s, { s1: 52 * C.s, sy: 1.3, sp: 6, life: 0.48, row: ra, outline: 1.4, es: 0.55, tag: 'shape' });
  shp(C, 'hex', t.x + 38, t.y, 34 * C.s, { s1: 68 * C.s, sy: 1.3, sp: 6, life: 0.52, delay: 0.05, row: rb, outline: 1.4, es: 0.55, tag: 'shape' });
};
/** 双人星爆收尾：两色一笔环 + 两色星芒迸散。 */
M.duoBurst = (C) => {
  const t = C.at, ra = C.pid === 'p2' ? R.p2 : R.p1, rb = ra === R.p1 ? R.p2 : R.p1;
  shock(C, t.x, t.y, 30, 156, { life: 0.42, row: ra });
  shock(C, t.x, t.y, 30, 178, { life: 0.46, delay: 0.05, row: rb });
  motes(C, t.x, t.y, 10, { s: 9, row: ra, sp0: 210, sp1: 500, life: 0.5 });
  motes(C, t.x, t.y, 10, { s: 9, row: rb, sp0: 210, sp1: 500, life: 0.5 });
};
/** 双人光点互换（双星同步）。 */
M.duoMotes = (C) => {
  if (!C.mate) return;
  const ra = C.pid === 'p2' ? R.p2 : R.p1, rb = ra === R.p1 ? R.p2 : R.p1;
  travel(C, C.src.x, C.src.y + 40 * C.s, C.mate.x, C.mate.y + 40 * C.s, 0.26, { bulge: -50, head: { cell: 'glint', s: 15, row: ra }, trail: { W: 4, row: ra } });   // 两人之间走胸口以下，不从脸前过
  travel(C, C.mate.x, C.mate.y + 40 * C.s, C.src.x, C.src.y + 40 * C.s, 0.26, { bulge: -80, head: { cell: 'glint', s: 15, row: rb }, trail: { W: 4, row: rb } });
};
/** 双翼（比翼双星）：两人身后各一道刃弧。 */
M.duoWings = (C) => {
  // 比翼双星（双人能力）：两人各自的武器起反应（出牌人先、搭档晚 0.08 秒）
  weaponReact(C, C.pid, C.ord);
  if (C.mate && C.mateId) C.vfx.emit({ delay: 0.08, dur: 0.0001, tick() { weaponReact(C, C.mateId, C.ord); return false; } });
};
/** 星爆（全体）：每个敌人一颗星芒 + 星屑迸散。 */
M.starBurstAll = (C) => {
  for (const f of C.foes()) { star(C, f.x, f.y, 34, {}); const C2 = Object.assign({}, C, { at: f }); motes(C2, f.x, f.y, 4, { s: 8, sp0: 130, sp1: 280, life: 0.4 }); }
};
/** 星火相引：有星痕的敌人身上各迸一团火光。 */
M.starSpark = (C) => {
  for (const f of C.foes()) { flash(C, f.x, f.y, 40, { cell: 'burstDir', rot: -Math.PI / 2, row: R.fire, life: 0.18 }); sparks(C, f.x, f.y, 3, -Math.PI / 2, 1.2, { s: 11, row: R.fire }); }
};
/** 玫瑰绽放（稀有 · 全体）：场地中央一朵大火焰玫瑰，每个敌人身上各开一朵小的。 */
M.roseBloom = (C) => {
  const foes = C.foes(), at = C.at;
  if (!foes.length) return;
  let cx = 0, cy = 0; for (const f of foes) { cx += f.x; cy += f.y; } cx /= foes.length; cy /= foes.length;
  C.at = { x: cx, y: cy - 30 }; M.rose(C, { size: 1.6 });
  for (const f of foes) { C.at = f; M.rose(C, { size: 0.75 }); }
  C.at = at;
};
/* ───────── 合体技 / 首领破防（特效美术 2026-11-22；制作人："合体技放了好像没放"）─────────
 * 合体技是双人的最高光：预兆（切入之后，两人的武器同时起反应 + 脚下识别色刻环 + 两色星辉往首领汇）→ 冲击（两道识别色刃光从两人武器交叉
 * 劈进首领 → 双色冲击星 + 三圈环 + 身后速度线 + 碎刃，屏幕级比稀有收尾再高一档，见 vfx_play.js COMBO）→ 余韵（两色飘带在首领身后升起 + 星屑）。
 * 首领破防：护盾碎裂（身前六角框放大被吃掉 + 碎片四散 + 两道裂纹）→ 踉跄（stage 重受击）→ 破绽标记（易伤色小刻环收紧 + 星芒闪两下，落在命中点，不盖意图牌 / 星位盘）。
 * 不压脸：出手路径过 avoidHeads（穿过别人头部 ROI 就把控制点往上或往下推，取推得少的那边）。 */
/** 别人的头（ref 之外的两位玩家的头锚点 + 缩放）。 */
function headsBut(C, except) {
  const out = [], o = { x: 0, y: 0 };
  for (const r of ['p1', 'p2']) { if (r === except) continue; if (C.vfx.anchor(r, 'head', o)) out.push({ x: o.x, y: o.y, s: C.vfx.scaleOf ? C.vfx.scaleOf(r) || 1 : 1 }); }
  return out;
}
/** 二次贝塞尔 (x0,y0)→(cx,cy)→(x1,y1) 穿过 heads 的头部 ROI 时，返回挪过之后的 cy（上下两个方向取挪得少的）。 */
export function avoidHeads(heads, x0, y0, cx, cy, x1, y1, W) {
  if (!heads || !heads.length) return cy;
  const m = (W || 6) * 0.6 + 12;
  let down = 0, up = 0;
  for (let i = 1; i < 32; i++) {
    const t = i / 32, it = 1 - t, x = it * it * x0 + 2 * it * t * cx + t * t * x1, y = it * it * y0 + 2 * it * t * cy + t * t * y1, w = 2 * t * it;
    for (const h of heads) {
      if (x < h.x - 40 * h.s - m || x > h.x + 40 * h.s + m) continue;
      const top = h.y - 45 * h.s - m, bot = h.y + 35 * h.s + m;
      if (y < top || y > bot) continue;
      down = Math.max(down, (bot - y) / w); up = Math.max(up, (y - top) / w);
    }
  }
  if (!down && !up) return cy;
  return down <= up ? cy + Math.min(down * 1.08, 700) : cy - Math.min(up * 1.08, 700);
}
/** 某位玩家的武器尖（剑尖 / 枪口，没有就胸口前方）。 */
function weaponTip(C, pid, out) {
  const ch = pid === C.pid ? C.char : pid === C.mateId ? C.mateChar : null;
  if (C.vfx.anchor(pid, ch === 'gunner' ? 'muzzle' : 'tip', out)) return out;
  if (C.vfx.anchor(pid, 'chest', out)) { out.x += 50; return out; }
  out.x = C.src.x + 50; out.y = C.src.y; return out;
}
const PIDROW = (pid) => (pid === 'p2' ? R.p2 : R.p1);
/** 合体技的发射点 = 武器尖；落在任何人（含自己）的头部 ROI 里就挪到下巴以下：合体技时两人贴身出手，剑尖 / 枪口常举在脸前（小样 check_combo 量到 0.34）。 */
function comboTip(C, pid) {
  const t = weaponTip(C, pid, { x: 0, y: 0 }), m = 30;
  for (const h of headsBut(C, null)) if (t.x > h.x - 40 * h.s - m && t.x < h.x + 40 * h.s + m && t.y > h.y - 45 * h.s - m && t.y < h.y + 35 * h.s + m) t.y = h.y + 35 * h.s + m + 4;
  return t;
}
/** 合体技预兆：两人的武器同时起反应（搭档晚 0.06 s）+ 脚下识别色刻环 + 两色星辉从武器往首领汇（不过别人的脸）。 */
M.comboTell = (C) => {
  const pids = [C.pid || 'p1', C.mateId || 'p2'], o = { x: 0, y: 0 };
  pids.forEach((pid, i) => {
    const gun = (pid === C.pid ? C.char : C.mateChar) === 'gunner', ord = gun ? 1 : 2, opt = gun ? { size: 1.3 } : undefined;   // 枪：火更大但不放稀有档的四散火星（会飘到自己脸上）
    if (i === 0) weaponReact(C, pid, ord, opt); else C.vfx.emit({ delay: 0.06, dur: 0.0001, tick() { weaponReact(C, pid, ord, opt); return false; } });
    if (C.vfx.anchor(pid, 'foot', o)) decal(C, 'sigil', o.x, o.y, 110, { row: PIDROW(pid), life: 0.7, vrot: 2, outline: 0.8, delay: i * 0.06 });
    const t0 = comboTip(C, pid), heads = headsBut(C, null), n = C.n(5);
    for (let k = 0; k < n; k++) {
      const x0 = t0.x + (C.rnd() - 0.5) * 30, y0 = t0.y + (C.rnd() - 0.5) * 30, mx = (x0 + C.at.x) / 2, my0 = (y0 + C.at.y) / 2 - 60 - 80 * C.rnd();
      const my = avoidHeads(heads, x0, y0, mx, my0, C.at.x, C.at.y, 6);
      travel(C, x0, y0, C.at.x, C.at.y, 0.26, { delay: 0.12 + k * 0.03 + i * 0.05, bulge: (y0 + C.at.y) / 2 - my, head: { cell: 'glint', s: 12, row: PIDROW(pid) }, trail: { W: 3, row: PIDROW(pid) } });
    }
  });
  shp(C, 'glint', C.at.x, C.at.y, 10 * C.s, { s1: 40 * C.s, sp: 4, life: 0.32, delay: 0.36, row: R.star, core: 2, outline: 2, es: 0.6, tag: 'shape' });
};
/** 合体技出手：两道识别色刃光从两人武器劈进首领（到首领身后 120 px 收尖），在命中点交叉；dur = 飞行秒。 */
M.comboCross = (C, a) => {
  const dur = (a && a.dur) || 0.16, pids = [C.pid || 'p1', C.mateId || 'p2'];
  pids.forEach((pid, i) => {
    const t0 = comboTip(C, pid), dx = C.at.x - t0.x, dy = C.at.y - t0.y, L = Math.hypot(dx, dy) || 1;
    const x1 = C.at.x + (dx / L) * 120 * C.s, y1 = C.at.y + (dy / L) * 120 * C.s + (i ? -26 : 26) * C.s;   // 两道在命中点交叉成 X
    const my = (t0.y + y1) / 2, cy = avoidHeads(headsBut(C, null), t0.x, t0.y, (t0.x + x1) / 2, my, x1, y1, 16);
    beam(C, t0.x, t0.y, x1, y1, 15, dur + 0.22, { reveal: dur / (dur + 0.22), tailAt: 0.55, headBias: 0.55, row: PIDROW(pid), segs: 22, arc: (my - cy) / 2, delay: i * 0.02 });
    beam(C, t0.x, t0.y - 5, x1, y1 - 5, 4.5, dur + 0.26, { reveal: dur / (dur + 0.26), tailAt: 0.6, headBias: 0.55, row: R.star, segs: 22, arc: (my - cy) / 2, delay: 0.03 + i * 0.02, tag: 'shape' });
  });
};
/** 合体技冲击：暗托 + 双色冲击星（主 + 转 45° 副）+ 两色星芒放射 + 三圈环（两色 + 冷白）+ 首领身后速度线 + 碎刃 + 脚下裂纹。 */
M.comboBurst = (C) => {
  const x = C.at.x, y = C.at.y, f = C.atFoot, ra = PIDROW(C.pid || 'p1'), rb = ra === R.p1 ? R.p2 : R.p1;
  shp(C, 'blast', x, y, 40 * C.s, { s1: 110 * C.s, sp: 6, life: 0.4, row: R.ink, flags: F.CEL3, outline: 0, a: 0.32, layer: 'low', tag: 'glow' });   // 大爆点先垫暗托（亮底可读）
  flash(C, x, y, 96, { cell: 'burst8', row: ra, life: 0.26 });
  flash(C, x, y, 78, { cell: 'burst8', row: rb, life: 0.24, rot: Math.PI / 8, delay: 0.02 });
  shp(C, 'glint', x, y, 20 * C.s, { s1: 72 * C.s, sp: 5, life: 0.34, row: R.star, core: 2.5, outline: 2.4, es: 0.55, tag: 'core' });
  shp(C, 'speedFan', x, y, 170 * C.s, { s1: 240 * C.s, sp: 5, life: 0.24, row: ra, heatOff: 0.15, outline: 0, rot: C.rnd() * TAU, a: 0.85, layer: 'under', tag: 'shape' });
  for (const [row, n] of [[ra, 7], [rb, 7]]) {
    const N = C.n(n);
    for (let i = 0; i < N; i++) {
      const an = C.rnd() * TAU, v = lerp(260, 620, C.rnd()) * C.s;
      sp(C, { cell: 'glint', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, s: 13 * C.s, s1: 5 * C.s, life: lerp(0.32, 0.55, C.rnd()), row, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.5, tag: 'spark', seed: C.rnd() });
    }
  }
  shock(C, x, y, 30, 170, { life: 0.42, row: ra });
  shock(C, x, y, 30, 205, { life: 0.48, delay: 0.05, row: rb });
  shock(C, x, y, 20, 120, { life: 0.3, delay: 0.02, row: R.star, dist: 14 });
  shards(C, x, y, 7, 0, Math.PI, { s: 13, row: ra, sp0: 300, sp1: 640, gy: 300 });
  shards(C, x, y, 5, 0, Math.PI, { s: 12, row: rb, sp0: 260, sp1: 560, gy: 300, delay: 0.03 });
  decal(C, 'crack', f.x, f.y, 170, { life: 1.2, row: ra, delay: 0.02 });
};
/** 合体技余韵：两色飘带在首领身后螺旋升起（演员之下）+ 两色星屑慢慢飘。 */
M.comboAfter = (C) => {
  const x = C.at.x, y = C.at.y, ra = PIDROW(C.pid || 'p1'), rb = ra === R.p1 ? R.p2 : R.p1;
  [[ra, 1], [rb, -1]].forEach(([row, sg], i) => {
    C.vfx.strip({ segs: 30, life: 0.9, delay: 0.04 * i, row, flags: F.CEL3, heatOff: 0.15, es: 0.4, e1: 1.05, fo: 0.8, tag: 'shape', seed: C.rnd(), layer: 'under', fam: 'ARC',
      path: (t, age, u, out) => { const hd = Math.min(1, u / 0.55), tl = Math.max(0, hd - 0.5); if (hd - tl < 0.01) return false; const k = tl + (hd - tl) * t, an = sg * k * 5.2 + i * Math.PI; out.x = x + Math.cos(an) * 70 * C.s * (1 - 0.3 * k); out.y = y + 50 * C.s - k * 220 * C.s + Math.sin(an) * 18 * C.s; return true; },
      width: (t) => 5.5 * C.s * Math.pow(Math.sin(Math.PI * t), 0.7) });
  });
  motes(C, x, y, 6, { s: 8, row: ra, sp0: 40, sp1: 140, up: 80, gy: -60, life: 0.9, delay: 0.1 });
  motes(C, x, y, 6, { s: 8, row: rb, sp0: 40, sp1: 140, up: 80, gy: -60, life: 0.9, delay: 0.14 });
};
/** 首领护盾碎裂：身前一面格挡色六角框放大并被吃掉 + 碎片四散 + 两道裂纹 + 一圈环；a.small = 普通攻击打穿格挡时的小号。 */
M.shieldBreak = (C, a) => {
  const k = a && a.small ? 0.65 : 1, face = C.src.x < C.at.x ? -1 : 1, x = C.at.x + face * 46 * C.s, y = C.at.y;   // 身前 = 朝玩家那一侧
  shp(C, 'hex', x, y, 50 * C.s * k, { s1: 96 * C.s * k, sy: 1.3, sp: 4, life: 0.34, row: R.block, outline: 2, core: 0, e1: 1.05, es: 0.15, ep: 0.6, tag: 'shape' });
  shards(C, x, y, Math.round(10 * k), face > 0 ? 0 : Math.PI, 1.3, { s: 14 * k, row: R.block, sp0: 260, sp1: 620, gy: 700, life: 0.6 });
  for (const sg of [-1, 1]) shp(C, 'crack', x + sg * 10 * C.s, y + sg * 14 * C.s, 30 * C.s * k, { s1: 46 * C.s * k, rot: Math.PI / 2 + sg * 0.5, sp: 5, life: 0.38, row: R.block, outline: 1.2, es: 0.4, tag: 'shape' });
  flash(C, x, y, 56 * k, { cell: 'burstDir', rot: face > 0 ? 0 : Math.PI, row: R.block, life: 0.16 });
  shock(C, x, y, 20, 110 * k, { life: 0.32, row: R.block, sy: 1.2 });
};
/** 破绽标记：易伤色刻环在命中点收紧 + 星芒闪两下（落在首领命中点，小，不盖意图牌 / 星位盘）。 */
M.exposeMark = (C, a) => {
  const x = C.at.x, y = C.at.y, d = (a && a.delay) || 0;
  shp(C, 'sigil', x, y, 64 * C.s, { s1: 26 * C.s, sp: 3, life: 0.7, delay: d, vrot: 2.4, row: R.vuln, outline: 1.2, core: 0, fo: 0.8, tag: 'shape' });
  star(C, x, y, 30, { delay: d + 0.22, row: R.vuln, life: 0.26 });
  star(C, x, y, 36, { delay: d + 0.5, row: R.vuln, life: 0.3 });
};

/* —— 高光档（特效美术 2026-11-22；制作人："露缇亚的特效技太少，华丽的只有满月斩一张"）——
 *   罕见攻击 = 一个明显的高光节拍：专属母题（流星雨真的从天而降多道星陨、破晓一击一道破晓光刃、星辉乱舞一串交叉剑弧……）+ vfx_play 的 TIER.uncommon.hl 屏幕拍
 *     （闪光 0.22、推镜 1.025、暗场 0.06、顿帧 2 档、震 2 档；比稀有收尾低一档：无慢放、无冲击帧）；配方 p: hl=秒 = 高光拍相对最后一段落点的延迟（等主星落地）。
 *   稀有能力 = 打出那一刻 0.6–1 s 的誓约 / 展开：脚下刻环 + 地面环带 + 星屑汇进身前的"徽记点"（胸口高度、身前 130 px，离头部 ROI 远）→ 各张牌的专属徽记；不常驻。 —— */
/** 星陨：一颗从画面上方斜落的星（头 = 星芒、拖一道收尖长尾）→ 落点冲击星 + 地面环 + 上溅碎刃；big = 主星（再加裂纹 + 第二道环）。 */
function starMeteor(C, x1, y1, fy, o) {
  o = o || {};
  const s = C.s, big = !!o.big, dl = o.delay || 0, dur = o.dur || 0.2;
  const x0 = x1 + (big ? 300 : 220 + C.rnd() * 80) * s, y0 = y1 - (big ? 560 : 480) * s;
  travel(C, x0, y0, x1, y1, dur, { delay: dl, bulge: -20, head: { cell: 'glint', s: big ? 30 : 20, row: C.rw.light, core: 2, outline: 2 }, trail: { W: big ? 13 : 8, row: C.rw.main, tail: 0.55, linger: 0.06 } });
  const t = dl + dur;
  flash(C, x1, y1, big ? 84 : 52, { cell: 'burst8', life: big ? 0.24 : 0.18, delay: t, row: C.rw.light });
  shock(C, x1, fy, big ? 30 : 20, big ? 150 : 96, { ground: true, delay: t, life: big ? 0.42 : 0.32 });
  shards(C, x1, y1, big ? 6 : 3, -Math.PI / 2, 0.9, { delay: t, s: big ? 13 : 10, sp0: 240, sp1: 520, gy: 700 });
  if (big) { decal(C, 'crack', x1, fy, 130, { life: 1.0, delay: t }); shock(C, x1, y1, 30, 120, { delay: t + 0.04, life: 0.34, row: C.rw.light }); }
  return t;
}
/** 流星雨 / 星图满天（全体）：每个敌人身上 2 + 档 颗星陨从天而降（错开 0.07 s，一半落地一半落身），最后一颗主星砸在主目标身上。主星落地 ≈ 0.07 × (2 + 档) + 0.26 s（配方 hl 对这个）。 */
M.meteorShower = (C) => {
  const foes = C.foes(), k = 2 + C.ord;
  foes.forEach((f, j) => {
    for (let i = 0; i < k; i++) {
      const ox = (C.rnd() - 0.5) * 110 * C.s, ground = i % 2 === 0;
      starMeteor(C, f.x + ox, ground ? f.fy - 6 * C.s : f.y + (C.rnd() - 0.5) * 30 * C.s, f.fy, { delay: 0.04 * j + 0.07 * i });
    }
  });
  starMeteor(C, C.at.x, C.at.y, C.atFoot.y, { big: true, delay: 0.07 * k + 0.04, dur: 0.22 });
};
/** 破晓光刃（破晓一击 / 破晓连锋的高光）：目标腰下一道地平线细光向两边拉开 → 一道淡金大月牙从目标身后下方往前上方掠过（主刃 + 外侧亮细刃）→ 一扇往上放射的日出光刃 + 金白冲击星。 */
M.dawnBlade = (C, a) => {
  const sz = (a && a.size) || 1, s = C.s, x = C.at.x, y = C.at.y, dir = C.face;
  C.vfx.strip({ segs: 16, life: 0.42, row: R.thread, flags: F.CEL3, heatOff: 0.3, es: 0.4, e1: 1.05, fo: 0.85, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: (t, age, u, out) => { const h = 1 - Math.pow(1 - Math.min(1, u / 0.3), 3); if (h < 0.01) return false; out.x = x + (t - 0.5) * 460 * s * sz * h; out.y = y + 34 * s; return true; },
    width: (t) => 5 * s * sz * Math.pow(Math.sin(Math.PI * t), 0.8) });
  const g = { cx: x - dir * 10 * s, cy: y + 10 * s, r: 150 * sz, a0: dir > 0 ? 2.5 : Math.PI - 2.5, sw: dir > 0 ? 2.6 : -2.6, rot: dir * -0.2, sy: 0.7, W: 24 * sz, life: 0.4, reveal: 0.24, delay: 0.03 };
  slashArc(C, g, { row: R.thread });
  slashArc(C, Object.assign({}, g, { r: g.r * 1.18, W: 6 * sz, delay: 0.07, life: 0.4 }), { row: C.rw.light, inner: false });
  sparks(C, x, y + 20 * s, 9, -Math.PI / 2, 1.1, { s: 22 * sz, sp0: 480, sp1: 900, life: 0.28, gy: 0, row: R.thread, delay: 0.1 });
  flash(C, x, y, 90 * sz, { cell: 'burst8', row: R.thread, life: 0.24, delay: 0.08 });
  shp(C, 'glint', x, y - 4 * s, 22 * s * sz, { s1: 80 * s * sz, sp: 5, life: 0.36, delay: 0.08, row: R.thread, core: 2.4, outline: 2.4, es: 0.55, tag: 'core' });
  shock(C, x, y, 30, 150 * sz, { life: 0.36, delay: 0.1, row: R.thread });
  motes(C, x, y, 6, { r: 60, s: 7, sp0: 40, sp1: 140, up: 80, life: 0.6, row: R.thread, delay: 0.16 });
};
/** 星辉乱舞（高光）：五道细剑弧在目标身上连环交叉（每 0.04 s 一道、角度扇开、两色交替）+ 弧端星芒 → 收一颗冲击星 + 一笔环。 */
M.starWhirl = (C) => {
  const x = C.at.x, y = C.at.y - 6 * C.s, n = 5;
  for (let i = 0; i < n; i++) {
    const rot = -0.9 + i * (1.8 / (n - 1)) + (C.rnd() - 0.5) * 0.2, alt = i % 2 ? -1 : 1, r = 86 + 14 * (i % 3);
    slashArc(C, { cx: x, cy: y, r, a0: alt > 0 ? 3.4 : -0.25, sw: alt > 0 ? 2.7 : -2.7, rot, sy: 0.38, W: 9, life: 0.26, reveal: 0.18, delay: i * 0.04 }, { row: i % 2 ? C.rw.light : C.rw.main, inner: false });
    star(C, x + Math.cos(rot) * r * 0.9 * C.s * alt, y + Math.sin(rot) * r * 0.9 * C.s * alt, 22, { delay: i * 0.04 + 0.08 });
  }
  flash(C, x, y, 64, { cell: 'burst8', life: 0.2, delay: n * 0.04 });
  shock(C, x, y, 26, 130, { life: 0.3, delay: n * 0.04 });
};
/** 誓约 / 展开的底座：脚下刻环由小转大 + 地面环带扩开 + 一圈星屑从脚下沿身侧汇进身前的徽记点 E（身前 84 px、腰下 = 脚底上 78 px；路径控制点不高于胸口，不过头部；
 *  搭档站在身前时也只落在两人之间）。返回 { E, t（星屑到齐的秒）}。 */
function riteBase(C, row, o) {
  o = o || {};
  const s = C.s, f = C.srcFoot, E = { x: C.src.x + 84 * C.face * s, y: f.y - 78 * s };
  decal(C, 'sigil', f.x, f.y, 170, { s: 50 * s, sp: 3.5, life: 0.95, vrot: 1.4 * C.face, outline: 1, row });
  ringStrip(C, f.x, f.y, 40, 190, { ground: true, life: 0.6, delay: 0.06, W: 6, sp: 2, row });
  const n = C.n(o.n || 8);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU, x0 = f.x + Math.cos(an) * 120 * s, y0 = f.y + Math.sin(an) * 34 * s;
    const cx = (x0 + E.x) / 2 + Math.cos(an) * 50 * s, cy = Math.max(C.src.y - 4 * s, Math.min(y0, E.y) - 30 * s);
    sp(C, { cell: o.cell || 'glint', life: 0.42, delay: 0.14 + i * 0.03, s: 9 * s, s1: 5 * s, row: o.mote != null ? o.mote : C.rw.light, flags: F.CEL3, outline: 1.2, core: 1, fi: 0.1, fo: 0.7, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const t = 1 - Math.pow(1 - u, 2), it = 1 - t; out.x = it * it * x0 + 2 * it * t * cx + t * t * E.x; out.y = it * it * y0 + 2 * it * t * cy + t * t * E.y; } });
  }
  return { E, t: 0.14 + n * 0.03 + 0.42 };
}
/** 晨星誓约：底座（淡金）+ 徽记 = 一颗晨星在身前长大慢转 → 四道细长光芒十字展开（两端收尖）→ 金白冲击星收束。 */
M.oathRite = (C) => {
  const s = C.s, { E, t } = riteBase(C, R.thread, { mote: R.thread });
  shp(C, 'glint', E.x, E.y, 10 * s, { s1: 58 * s, sp: 2.2, vrot: 0.8, life: 0.82, delay: 0.1, row: R.thread, core: 2.2, outline: 2.2, es: 0.6, tag: 'shape' });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, L = (i % 2 ? 70 : 95) * s;
    beam(C, E.x, E.y, E.x + Math.cos(a) * L, E.y + Math.sin(a) * L * 0.8, 4, 0.36, { reveal: 0.4, tailAt: 0.6, headBias: 0.9, row: R.thread, delay: 0.32 + i * 0.03, tag: 'shape' });
  }
  ringStrip(C, E.x, E.y, 24, 84, { life: 0.4, delay: 0.3, W: 4, sp: 2.4, row: R.thread });
  flash(C, E.x, E.y, 60, { cell: 'burst8', row: R.thread, life: 0.2, delay: Math.min(0.78, t) });
};
/** 银河剑阵：底座（星辉）——八柄星剑的扇面由 galaxy 母题展开，这里补脚下星盘与汇聚的星屑。 */
M.arrayRite = (C) => { riteBase(C, C.rw.main, { n: 6 }); };
/** 星海无垠：底座 + 地面两道大环带往前铺开（星海）+ 身前地面一片星芒冒出来往上漂 → 徽记点一颗星芒。 */
M.starSeaRite = (C) => {
  const s = C.s, f = C.srcFoot, { E, t } = riteBase(C, C.rw.main, { n: 6 });
  ringStrip(C, f.x + 60 * C.face * s, f.y, 80, 300, { ground: true, life: 0.7, delay: 0.1, W: 8, sp: 2, row: C.rw.main });
  ringStrip(C, f.x + 60 * C.face * s, f.y, 60, 230, { ground: true, life: 0.6, delay: 0.25, W: 5, sp: 2, row: C.rw.light });
  for (let i = 0; i < C.n(10); i++) {
    const x0 = f.x + C.face * (60 + C.rnd() * 220) * s, y0 = f.y + (C.rnd() - 0.5) * 40 * s;
    sp(C, { cell: 'glint', x: x0, y: y0, vy: -(50 + C.rnd() * 70) * s, k: 1.5, gy: 0, life: 0.6, delay: 0.15 + C.rnd() * 0.3, s: (6 + C.rnd() * 6) * s, s1: 3 * s, row: i % 2 ? C.rw.light : C.rw.main, flags: F.CEL3, outline: 1.1, core: 1, fi: 0.15, fo: 0.6, tag: 'spark', seed: C.rnd() });
  }
  star(C, E.x, E.y, 50, { delay: t - 0.08, life: 0.3 });
};
/** 星河不息：底座 + 一条星河缎带从身后脚边沿腰后绕到身前徽记点（主 + 细亮副带，路径在胸口以下）+ 沿河星屑。 */
M.riverRite = (C) => {
  const s = C.s, f = C.srcFoot, { E } = riteBase(C, C.rw.main, { n: 5 });
  const x0 = f.x - C.face * 90 * s, y0 = f.y - 10 * s, cx = f.x - C.face * 40 * s, cy = C.src.y + 16 * s;
  C.vfx.strip({ segs: 28, life: 0.7, delay: 0.08, row: C.rw.main, flags: F.CEL3, heatOff: 0.1, es: 0.4, e1: 1.05, fo: 0.8, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: bezPath(x0, y0, cx, cy, E.x, E.y, { reveal: 0.45, hide0: 0.65 }), width: (t) => 9 * s * Math.pow(Math.sin(Math.PI * t), 0.6) });
  C.vfx.strip({ segs: 24, life: 0.66, delay: 0.14, row: C.rw.light, flags: F.CEL3, heatOff: 0.3, es: 0.4, e1: 1.05, fo: 0.8, tag: 'shape', seed: C.rnd(), fam: 'ARC',
    path: bezPath(x0, y0 - 8 * s, cx, cy - 10 * s, E.x, E.y - 6 * s, { reveal: 0.5, hide0: 0.7 }), width: (t) => 3.5 * s * Math.pow(Math.sin(Math.PI * t), 0.6) });
  for (let i = 0; i < C.n(6); i++) { const u = (i + 0.5) / 6, it = 1 - u; star(C, it * it * x0 + 2 * it * u * cx + u * u * E.x, it * it * y0 + 2 * it * u * cy + u * u * E.y, 14, { delay: 0.12 + u * 0.32, life: 0.3 }); }
};
/** 烈焰弹头（菲尔）：底座（焰色）+ 徽记 = 六发焰弹一发一发排成转轮（每发一下小闪）→ 转轮收紧 → 一团往上窜的火舌 + 冲击星。 */
M.loadRite = (C) => {
  const s = C.s, { E } = riteBase(C, R.fire, { mote: R.ember, cell: 'ember' });
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * TAU - Math.PI / 2;
    sp(C, { cell: 'bullet', life: 0.6, delay: 0.12 + i * 0.06, s: 10 * s, row: R.fire, flags: F.CEL3, outline: 1.3, core: 1.2, fi: 0.05, fo: 0.85, align: true, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = (34 - 26 * Math.max(0, (u - 0.6) / 0.4)) * s, a = a0 + u * 2.4; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r; } });
    flash(C, E.x + Math.cos(a0) * 34 * s, E.y + Math.sin(a0) * 34 * s, 18, { cell: 'burst8', row: R.fire, life: 0.1, delay: 0.12 + i * 0.06 });
  }
  for (let i = 0; i < 2; i++) shp(C, 'flame' + i, E.x + (i ? 10 : -10) * s, E.y, 14 * s, { s1: 30 * s, sp: 3, vy: -110, k: 2, life: 0.4, delay: 0.62 + i * 0.03, row: R.fire, outline: 2, es: 0.35, tag: 'shape' });
  flash(C, E.x, E.y, 56, { cell: 'burst8', row: R.fire, life: 0.2, delay: 0.62 });
};
/** 星引焰弹（菲尔）：底座 + 徽记 = 身前一枚竖立的星盘刻环慢转 + 五颗焰心绕它转一圈 → 收进中心一下闪。 */
M.shellRite = (C) => {
  const s = C.s, { E } = riteBase(C, R.fire, { mote: R.ember, cell: 'ember', n: 6 });
  shp(C, 'sigil', E.x, E.y, 20 * s, { s1: 46 * s, sp: 3, vrot: 1.6, life: 0.8, delay: 0.1, row: R.thread, outline: 1, core: 0, fo: 0.75, tag: 'shape' });
  for (let i = 0; i < C.n(5); i++) {
    const a0 = (i / 5) * TAU;
    sp(C, { cell: 'heart', life: 0.62, delay: 0.16, s: 10 * s, row: C.rw.main, flags: F.CEL3, outline: 1.4, core: 1.2, fi: 0.15, fo: 0.8, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const r = 40 * s * (1 - 0.8 * u * u), a = a0 + u * 5; out.x = E.x + Math.cos(a) * r; out.y = E.y + Math.sin(a) * r * 0.8; } });
  }
  flash(C, E.x, E.y, 50, { cell: 'burst8', row: R.fire, life: 0.18, delay: 0.76 });
};
/** 焚天炉心（菲尔）：底座 + 脚下一圈地面火舌依次窜起 + 身前一颗焰心长大 → 一笔环炸开。 */
M.furnaceRite = (C) => {
  const s = C.s, f = C.srcFoot, { E } = riteBase(C, R.fire, { mote: R.ember, cell: 'ember', n: 6 });
  const n = C.n(8);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU;
    shp(C, 'flame' + (i % 2), f.x + Math.cos(an) * 110 * s, f.y + Math.sin(an) * 30 * s - 10 * s, 12 * s, { s1: 26 * s, sp: 3, vy: -80, k: 2, life: 0.42, delay: 0.1 + i * 0.04, row: R.fire, outline: 1.8, es: 0.35, tag: 'shape', layer: Math.sin(an) < 0 ? 'under' : undefined });
  }
  shp(C, 'heart', E.x, E.y, 6 * s, { s1: 30 * s, sp: 1.6, life: 0.6, delay: 0.18, core: 2, outline: 2, es: 0.85, hold: HOLD, row: R.fire });
  shock(C, E.x, E.y, 20, 100, { life: 0.34, delay: 0.72, row: R.fire });
};
/** 永燃星核（菲尔）：底座 + 身前一颗星核（焰心 + 慢转星芒）长大 → 塌缩成一笔环 + 余烬四散。 */
M.coreRite = (C) => {
  const s = C.s, { E } = riteBase(C, R.fire, { mote: R.ember, cell: 'ember', n: 6 });
  shp(C, 'heart', E.x, E.y, 6 * s, { s1: 26 * s, sp: 1.8, life: 0.66, delay: 0.12, core: 2, outline: 2, es: 0.8, hold: HOLD, row: R.fire });
  shp(C, 'glint', E.x, E.y, 10 * s, { s1: 46 * s, sp: 2.4, vrot: 1.2, life: 0.66, delay: 0.16, row: R.thread, core: 1.8, outline: 2, es: 0.6, tag: 'shape' });
  shock(C, E.x, E.y, 50, 16, { life: 0.22, delay: 0.66, row: R.fire });
  motes(C, E.x, E.y, 7, { cell: 'ember', s: 5, row: C.rw.ember, sp0: 80, sp1: 200, gy: -60, life: 0.4, vrot: 8, outline: 0.8, core: 0, delay: 0.66, stagger: 0.04 });
};
/** 流火弹幕（高光）：一道火焰横扫从出手方一侧掠过全部敌人（收尖的火带）+ 掠过时每个敌人身上窜起两片火舌 + 朝扫向的冲击星。 */
M.flameSweep = (C) => {
  const foes = C.foes();
  if (!foes.length) return;
  let lo = Infinity, hi = -Infinity, yy = 0;
  for (const f of foes) { lo = Math.min(lo, f.x); hi = Math.max(hi, f.x); yy += f.y; }
  yy /= foes.length; lo -= 120 * C.s; hi += 120 * C.s;
  const d = C.face, xa = d > 0 ? lo : hi, xb = d > 0 ? hi : lo, life = 0.42;
  C.vfx.strip({ segs: 30, life, row: R.fire, flags: F.CEL3, heatOff: -0.05, es: 0.4, e1: 1.05, fo: 0.85, tag: 'core', seed: C.rnd(), fam: 'BEAM',
    path: linePath(xa, yy + 10 * C.s, xb, yy - 10 * C.s, { reveal: 0.4, tailAt: 0.45, arc: 18 * C.s }), width: bladeW(16 * C.s, 0.6) });
  foes.forEach((f) => {
    const t = clamp01(Math.abs(f.x - xa) / Math.max(1, Math.abs(xb - xa))) * 0.4 * life * 0.6;
    for (let i = 0; i < 2; i++) shp(C, 'flame' + i, f.x + (i ? 16 : -14) * C.s, f.y, 16 * C.s, { s1: 34 * C.s, sp: 3, vy: -90, k: 2, life: 0.4, delay: t + i * 0.03, row: R.fire, outline: 2, es: 0.35, tag: 'shape' });
    flash(C, f.x, f.y, 50, { cell: 'burstDir', rot: d > 0 ? 0 : Math.PI, row: R.fire, life: 0.16, delay: t });
  });
};
/** 全弹发射（高光）：枪口前一扇五道焰色弹线几乎同时打进目标（每道错开 0.025 s，落点各一下朝向冲击星）+ 枪口前一团朝前的冲击星（不朝后、不到脸）。 */
M.muzzleStorm = (C) => {
  const m = C.mz, an = Math.atan2(C.at.y - m.y, C.at.x - m.x), L = Math.hypot(C.at.x - m.x, C.at.y - m.y);
  const ox = Math.cos(an) * 26 * C.s, oy = Math.sin(an) * 26 * C.s;
  for (let i = 0; i < 5; i++) {
    const a2 = an + (i - 2) * 0.05, x1 = m.x + Math.cos(a2) * L, y1 = m.y + Math.sin(a2) * L;
    beam(C, m.x + ox, m.y + oy, x1, y1, 4.5, 0.2, { reveal: 0.35, tailAt: 0.4, headBias: 0.9, row: i % 2 ? C.rw.light : R.fire, delay: i * 0.025 });
    flash(C, x1, y1, 34, { cell: 'burstDir', rot: a2, row: R.fire, life: 0.14, delay: i * 0.025 + 0.06 });
  }
  shp(C, 'burstDir', m.x + ox * 1.6, m.y + oy * 1.6, 22 * C.s, { s1: 46 * C.s, sp: 7, rot: an, life: 0.16, core: 2.5, row: R.fire, es: 0.45 });
};
/** 连锁引信（高光）：主目标往其余敌人各甩出一道引信火线（火星头 + 余烬尾）→ 到了各炸一团小爆；只有一个敌人时，一圈引信火星绕目标收紧后炸开。 */
M.fuseChain = (C) => {
  const others = C.foes().filter((f) => Math.abs(f.x - C.at.x) > 8 || Math.abs(f.y - C.at.y) > 8);
  if (!others.length) {
    for (let i = 0; i < C.n(6); i++) {
      const a0 = (i / 6) * TAU;
      sp(C, { cell: 'ember', life: 0.34, s: 7 * C.s, row: R.ember, flags: F.CEL3, outline: 0.9, core: 0, fo: 0.8, tag: 'spark', seed: C.rnd(),
        path: (u, out) => { const r = (70 - 50 * u) * C.s, a = a0 + u * 5; out.x = C.at.x + Math.cos(a) * r; out.y = C.at.y + Math.sin(a) * r * 0.6; } });
    }
    flash(C, C.at.x, C.at.y, 60, { cell: 'burst8', row: R.fire, life: 0.2, delay: 0.32 });
    return;
  }
  others.forEach((f, j) => {
    const dl = j * 0.06, t = dl + 0.2;
    travel(C, C.at.x, C.at.y, f.x, f.y, 0.2, { delay: dl, bulge: 60, head: { cell: 'ember', s: 12, row: R.fire, vrot: 14 }, trail: { W: 4, row: R.ember, tail: 0.6 } });
    shp(C, 'blast', f.x, f.y, 26 * C.s, { s1: 64 * C.s, sp: 8, life: 0.4, delay: t, core: 3, heatOff: -0.1, outline: 2.4, es: 0.42, row: R.fire });
    sparks(C, f.x, f.y, 4, 0, Math.PI, { s: 11, delay: t, row: R.fire });
  });
};
/** 星火引信（高光）：照明弹在目标身上炸成一朵星形焰火（八道长短交替的星芒放射，焰色 / 淡金交替）+ 冲击星 + 一笔环 + 几片花瓣。 */
M.starFlare = (C) => {
  const x = C.at.x, y = C.at.y - 10 * C.s, n = 8;
  for (let i = 0; i < n; i++) {
    const a2 = (i / n) * TAU, v = (i % 2 ? 260 : 380) * C.s;
    sp(C, { cell: 'glint', x, y, vx: Math.cos(a2) * v, vy: Math.sin(a2) * v, k: 4, gy: 120, s: (i % 2 ? 10 : 14) * C.s, s1: 5 * C.s, life: 0.46, row: i % 2 ? R.fire : R.thread, flags: F.CEL3, outline: 1.3, core: 1.2, e1: 1.05, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  flash(C, x, y, 70, { cell: 'burst8', row: R.thread, life: 0.22 });
  shock(C, x, y, 24, 120, { life: 0.32, row: R.fire });
  M.petals(C, { always: true, n: 4 });
};
/** 旋焰双枪（高光）：八片火舌绕目标旋着收紧上升（火焰旋涡）→ 顶上一团冲击星 + 一笔环 + 余烬。 */
M.flameWhirl = (C) => {
  const x = C.at.x, y = C.at.y, n = C.n(8);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    shp(C, 'flame' + (i % 2), x, y, 12 * C.s, { s1: 24 * C.s, sp: 3, life: 0.5, delay: i * 0.02, row: R.fire, outline: 1.8, es: 0.35, tag: 'shape',
      path: (u, out) => { const r = (95 - 60 * u) * C.s, a3 = a0 + u * 4.4 * C.face; out.x = x + Math.cos(a3) * r; out.y = y + 20 * C.s + Math.sin(a3) * r * 0.35 - 70 * C.s * u; } });
  }
  flash(C, x, y - 30 * C.s, 70, { cell: 'burst8', row: R.fire, life: 0.2, delay: 0.38 });
  shock(C, x, y, 26, 130, { life: 0.32, delay: 0.38, row: R.fire });
  motes(C, x, y - 40 * C.s, 6, { cell: 'ember', s: 5, row: C.rw.ember, sp1: 160, gy: -80, life: 0.6, vrot: 8, outline: 0.8, core: 0, delay: 0.4 });
};

/* —— v1.8 高光 / 切入级新牌（主数值岗 2026-11-22 给 id；特效美术）：星盾裁决 shieldVerdict / 星陨连斩 meteorFall / 枪林 gunForest，外加 v1.8 迎击 intercept —— */
/** 盾刃（星盾裁决每段）：一道盾色宽剑弧 + 目标身前一面六角盾闪 + 往前崩的六角碎片（以盾为剑）。 */
M.shieldEdge = (C) => {
  const x = C.at.x, y = C.at.y - 4 * C.s, dir = C.face, alt = (C.hit | 0) % 2 ? -1 : 1;
  slashArc(C, { cx: x, cy: y, r: 104, a0: alt > 0 ? 3.5 : -0.3, sw: alt > 0 ? 2.8 : -2.8, rot: alt * -0.35, sy: 0.6, W: 18, life: 0.3 }, { row: R.block });
  shp(C, 'hex', x - dir * 30 * C.s, y, 26 * C.s, { s1: 56 * C.s, sy: 1.3, sp: 6, life: 0.26, row: R.block, outline: 1.8, core: 0, es: 0.5, tag: 'shape' });
  for (let i = 0; i < C.n(5); i++) {
    const an = (C.rnd() - 0.5) * 1.6 + (dir > 0 ? 0 : Math.PI), v = lerp(240, 480, C.rnd()) * C.s;
    sp(C, { cell: 'hex', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, gy: 400, s: 7 * C.s, sy: 1.25, life: 0.4, rot: an, vrot: 8, row: R.block, flags: F.CEL3, outline: 1.1, core: 0, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
};
/** 裁决（星盾裁决收尾，稀有专属）：目标前上方凝出一面大星盾 → 化作一道收尖的盾色宽刃斜劈穿过目标（曲线绕开两人的脸）→
 *  两道长光刃在目标身上交叉成 X（盾色 + 淡金）+ 大六角框被吃掉 + 十二片六角碎片四散 + 冲击星 + 速度线 + 一笔环（扭曲）+ 地裂。落点 ≈ 0.18 s（配方 hl 对这个）。 */
M.verdict = (C) => {
  const s = C.s, x = C.at.x, y = C.at.y - 6 * s, f = C.atFoot, dir = C.face;
  const E = { x: x - dir * 20 * s, y: y - 190 * s }, x1 = x + dir * 90 * s, y1 = y + 60 * s;   // 盾凝在目标头顶前上方 → 斜劈穿过目标（近战时出手者已贴到目标身前）
  shp(C, 'hex', E.x, E.y, 30 * s, { s1: 74 * s, sy: 1.3, sp: 7, life: 0.2, row: R.block, outline: 2.4, core: 0.6, es: 0.6, fo: 0.9, tag: 'shape' });
  const my = (E.y + y1) / 2, cy = avoidHeads(headsBut(C, null), E.x, E.y, (E.x + x1) / 2, my, x1, y1, 26), arc = (my - cy) / 2;
  beam(C, E.x, E.y, x1, y1, 26, 0.3, { reveal: 0.4, tailAt: 0.5, headBias: 0.85, row: R.block, delay: 0.1, arc });
  beam(C, E.x, E.y - 8 * s, x1 + dir * 10 * s, y1 - 8 * s, 6, 0.32, { reveal: 0.42, tailAt: 0.55, headBias: 0.85, row: R.thread, delay: 0.12, tag: 'shape', arc });
  const t = 0.18;
  beam(C, x - 150 * s, y - 120 * s, x + 150 * s, y + 110 * s, 16, 0.34, { reveal: 0.25, tailAt: 0.5, headBias: 0.6, row: R.block, delay: t });
  beam(C, x + 150 * s, y - 120 * s, x - 150 * s, y + 110 * s, 16, 0.34, { reveal: 0.25, tailAt: 0.5, headBias: 0.6, row: R.thread, delay: t + 0.04 });
  flash(C, x, y, 96, { cell: 'burst8', row: R.block, life: 0.26, delay: t });
  shp(C, 'hex', x, y, 40 * s, { s1: 120 * s, sy: 1.3, sp: 5, life: 0.4, row: R.block, outline: 2.2, core: 0, e1: 1.05, es: 0.15, ep: 0.6, delay: t, tag: 'shape' });
  for (let i = 0; i < C.n(12); i++) {
    const an = (i / 12) * TAU + C.rnd() * 0.3, v = lerp(260, 560, C.rnd()) * s;
    sp(C, { cell: 'hex', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.8, k: 2.5, gy: 600, s: 10 * s, sy: 1.25, rot: an, vrot: 10, life: 0.6, delay: t, row: R.block, flags: F.CEL3, outline: 1.2, core: 0, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  shp(C, 'speedFan', x, y, 160 * s, { s1: 220 * s, sp: 5, life: 0.22, row: R.block, heatOff: 0.15, outline: 0, rot: C.rnd() * TAU, a: 0.85, delay: t, layer: 'under', tag: 'shape' });
  shock(C, x, y, 34, 180, { life: 0.42, delay: t, row: R.block, dist: 12 });
  decal(C, 'crack', f.x, f.y, 150, { life: 1.1, delay: t, row: R.block });
  C.light(x, y, C.pal.block || C.th.glow, 1.4, 340, 520);
};
/** 星陨斩（星陨连斩每段）：一颗星陨斜落到目标胸口（0.14 s 落地）+ 落地那一刻一道顺着落势的剑弧。 */
M.meteorStrike = (C) => {
  const x = C.at.x, y = C.at.y - 8 * C.s, alt = (C.hit | 0) % 2 ? -1 : 1;
  starMeteor(C, x + alt * 10 * C.s, y, C.atFoot.y, { dur: 0.14 });
  slashArc(C, { cx: x, cy: y, r: 96, a0: alt > 0 ? 3.6 : -0.45, sw: alt > 0 ? 2.5 : -2.5, rot: alt * -0.5, sy: 0.62, W: 14, life: 0.3, delay: 0.14 });
};
/** 星陨终斩（星陨连斩收尾，稀有专属）：一颗巨大的星陨（星芒头 + 22 px 宽的收尖长尾 + 一道淡金副尾）从画面右上砸下 →
 *  两层爆闪（转半格）+ 大星芒 + 速度线 + 一笔环（扭曲）+ 地面大环带 + 大地裂 + 上溅碎刃 + 卡通烟 + 星屑。落地 0.18 s。 */
M.meteorFinale = (C) => {
  const s = C.s, x = C.at.x, y = C.at.y, f = C.atFoot, dur = 0.18, x0 = x + 360 * s, y0 = y - 640 * s;
  travel(C, x0, y0, x, y, dur, { bulge: -30, head: { cell: 'glint', s: 46, row: C.rw.light, core: 2.4, outline: 2.4 }, trail: { W: 22, row: C.rw.main, tail: 0.6, linger: 0.08 } });
  travel(C, x0 + 20 * s, y0 - 10 * s, x + 6 * s, y - 4 * s, dur, { bulge: -26, head: { cell: 'glint', s: 18, row: R.thread }, trail: { W: 6, row: R.thread, tail: 0.5 } });
  const t = dur;
  flash(C, x, y, 120, { cell: 'burst8', row: C.rw.light, life: 0.28, delay: t });
  flash(C, x, y, 96, { cell: 'burst8', row: R.thread, life: 0.26, delay: t + 0.02, rot: Math.PI / 8 });
  shp(C, 'glint', x, y, 26 * s, { s1: 96 * s, sp: 5, life: 0.4, delay: t, row: C.rw.light, core: 2.5, outline: 2.4, es: 0.55, tag: 'core' });
  shp(C, 'speedFan', x, y, 170 * s, { s1: 240 * s, sp: 5, life: 0.24, row: C.rw.main, heatOff: 0.15, outline: 0, rot: C.rnd() * TAU, a: 0.85, delay: t, layer: 'under', tag: 'shape' });
  shock(C, x, y, 36, 200, { life: 0.44, delay: t, dist: 12 });
  ringStrip(C, f.x, f.y, 40, 300, { ground: true, life: 0.6, delay: t, W: 9, sp: 2.2 });
  decal(C, 'crack', f.x, f.y, 180, { life: 1.2, delay: t });
  shards(C, x, y, 10, -Math.PI / 2, 1.2, { delay: t, s: 14, sp0: 300, sp1: 700, gy: 800 });
  smoke(C, x, f.y - 10 * s, 4, { s: 36, life: 0.75, sp1: 130, delay: t + 0.06, r: 40 });
  motes(C, x, y, 8, { r: 70, s: 7, sp0: 40, sp1: 160, up: 80, life: 0.7, delay: t + 0.1 });
  C.light(x, y, C.th.glow, 1.4, 360, 560);
};
/** 枪林（菲尔稀有能力，展开）：底座（焰色）+ 身前地面依次竖起七支"枪管"（收尖的光条，从近到远、弧形排开，最近的离身体中线 80 px）→ 每支顶端一下枪口焰（朝上前方）；
 *  搭档站在身前（同排 280 px 内）时七支枪管立在身后（画在演员之下），不铺到搭档身上。 */
M.forestRite = (C) => {
  const s = C.s, f = C.srcFoot;
  riteBase(C, R.fire, { mote: R.ember, cell: 'ember', n: 6 });
  const n = 7, heads = headsBut(C, null), mate = C.mate, back = !!(mate && (mate.x - C.src.x) * C.face > 0 && Math.abs(mate.x - C.src.x) < 280 * s);   // 搭档在身前：枪林立在身后
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), px = back ? C.src.x - C.face * (40 + u * 130) * s : C.src.x + C.face * (80 + u * 170) * s, py = f.y - 4 * s + Math.sin(u * Math.PI) * (back ? -14 : 18) * s, h = (back ? 110 + 30 * Math.sin(u * Math.PI) : 120 + 40 * Math.sin(u * Math.PI)) * s;
    const tx = px + C.face * 26 * s, dl = 0.12 + i * 0.05;
    let ty = py - h;
    for (const hd of heads) if (tx > hd.x - 62 * hd.s && tx < hd.x + 62 * hd.s && ty < hd.y + 57 * hd.s && py > hd.y - 45 * hd.s) ty = hd.y + 57 * hd.s;   // 站在前面的搭档：枪管矮到下巴以下
    if (py - ty < 40 * s) continue;
    const an = Math.atan2(ty - py, tx - px);
    C.vfx.strip({ segs: 10, life: 0.62, delay: dl, row: i % 2 ? C.rw.main : R.fire, flags: F.CEL3, heatOff: 0.1, es: 0.4, e1: 1.05, fo: 0.8, tag: 'core', seed: C.rnd(), fam: 'BEAM', layer: back ? 'under' : undefined,
      path: linePath(px, py, tx, ty, { reveal: 0.3, tailAt: 0.7 }), width: bladeW(7 * s, 0.35) });
    shp(C, 'muzzle', tx, ty, 10 * s, { s1: 22 * s, sp: 6, rot: an, life: 0.16, delay: dl + 0.2, row: R.fire, core: 2, outline: 1.6, es: 0.45 });
    flash(C, tx, ty, 22, { cell: 'burstDir', rot: an, row: R.fire, life: 0.12, delay: dl + 0.2 });
  }
};
/** 迎击（v1.8 intercept）：菲尔枪口一发焰弹 ↔ 敌人来袭的一道攻击光（敌方洋红绯），在两者连线 45% 处对撞 → 两朵相向的冲击星 + 上下两束火花 + 一笔环。返回对撞点（跳字落在这里）。 */
M.interceptClash = (C) => {
  const m = C.mz, ex = C.at.x, ey = C.at.y, P = { x: lerp(m.x, ex, 0.45), y: lerp(m.y, ey, 0.45) }, an = Math.atan2(ey - m.y, ex - m.x), dur = 0.1;
  bullet(C, m.x, m.y, P.x, P.y, { flame: true, size: 1.1, dur });
  beam(C, ex - Math.cos(an) * 40 * C.s, ey - Math.sin(an) * 40 * C.s, P.x, P.y, 8, dur + 0.08, { reveal: dur / (dur + 0.08), tailAt: 0.6, headBias: 0.85, row: R.foeWarn });
  shp(C, 'burstDir', P.x, P.y, 20 * C.s, { s1: 46 * C.s, sp: 7, rot: an, life: 0.16, delay: dur, row: R.fire, core: 2.5, es: 0.45 });
  shp(C, 'burstDir', P.x, P.y, 18 * C.s, { s1: 40 * C.s, sp: 7, rot: an + Math.PI, life: 0.16, delay: dur, row: R.foeWarn, core: 2, es: 0.45 });
  sparks(C, P.x, P.y, 5, an - Math.PI / 2, 0.6, { s: 11, delay: dur, row: R.fire });
  sparks(C, P.x, P.y, 5, an + Math.PI / 2, 0.6, { s: 11, delay: dur, row: R.fire });
  shock(C, P.x, P.y, 14, 70, { life: 0.26, delay: dur, row: R.fire });
  return P;
};

/** 蓄力被打断（intentBroken / 星锁 guardBreak.daze，特效美术 2026-11-22）：胸口聚着的洋红绯光被打散——一圈碎刃 + 星芒往外崩、一道裂纹闪、
 *  一笔破开的环（留缺口）+ 朝出手方的冲击星 + 暗托（亮底可读）。a.final = 出手轮被打断（更大一号）。 */
M.chargeBreak = (C, a) => {
  const x = C.at.x, y = C.at.y, big = !!(a && a.final), k = big ? 1.2 : 1, face = C.src.x < x ? -1 : 1;
  shp(C, 'blast', x, y, 30 * C.s * k, { s1: 80 * C.s * k, sp: 6, life: 0.34, row: R.ink, flags: F.CEL3, outline: 0, a: 0.28, layer: 'low', tag: 'glow' });
  flash(C, x, y, 70 * k, { cell: 'burst8', row: R.foeWarn, life: 0.2 });
  shp(C, 'burstDir', x + face * 20 * C.s, y, 26 * C.s * k, { s1: 60 * C.s * k, sp: 7, rot: face > 0 ? 0 : Math.PI, life: 0.16, row: C.rw.light, core: 2.4, es: 0.45 });
  shp(C, 'crack', x, y - 6 * C.s, 30 * C.s * k, { s1: 58 * C.s * k, rot: Math.PI / 2 + 0.3, sp: 6, life: 0.36, row: R.foeWarn, outline: 1.4, es: 0.4, tag: 'shape' });
  shards(C, x, y, big ? 10 : 7, 0, Math.PI, { s: 12, row: R.foeWarn, sp0: 300, sp1: 640, gy: 500 });
  for (let i = 0; i < C.n(big ? 8 : 6); i++) {
    const an = C.rnd() * TAU, v = lerp(220, 520, C.rnd()) * C.s;
    sp(C, { cell: 'glint', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.8, k: 3, s: 10 * C.s, s1: 4 * C.s, life: lerp(0.3, 0.5, C.rnd()), row: R.foeWarn, flags: F.CEL3, outline: 1.2, core: 1, e1: 1.05, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  shock(C, x, y, 30, 150 * k, { life: 0.36, row: R.foeWarn });
};

/* —— v1.8 星露（itemUse {pid, slot, id, target, ally}，特效美术 2026-11-22）：11 种按效果分 5 套——
 *   滋养 heal（回光：淡金星屑往上升 + 一笔环）/ 护佑 guard（磐星：盾色六角框弹出）/ 助势 boost（迅星 · 炽星 · 满膛：星芒绕胸口收进身体）/
 *   投敌 splash（刻星 · 焚星 · 碎障 · 缚星：瓶碎 + 露滴四溅 + 各自的效果色）/ 同享 share（共鸣：两人之间迸开、两色星芒各飞一个人；星核碎片：飞向首领的星位）。
 *   露滴：泪滴形（头圆尾尖）沿弧线飞（喝自己的 = 从手边升到胸口，不飞）；投给搭档（ally，效果 +50%）整体 × 1.3 + 多一道环 + 搭档剪影描边亮。 —— */
/** 露滴飞行：泪滴头（朝飞行方向）+ 收尖拖尾；dur 秒。 */
function dewFly(C, x0, y0, x1, y1, dur, row, big) {
  const heads = headsBut(C, null), m = 30;
  for (const h of heads) if (x0 > h.x - 40 * h.s - m && x0 < h.x + 40 * h.s + m && y0 > h.y - 45 * h.s - m && y0 < h.y + 35 * h.s + m) y0 = h.y + 35 * h.s + m + 4;   // 出手点在谁脸前就挪到下巴以下
  const b0 = Math.min(140, Math.abs(x1 - x0) * 0.35 + 40), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - b0, my2 = avoidHeads(heads, x0, y0, mx, my, x1, y1, 8);   // 弧线绕开两人的脸
  travel(C, x0, y0, x1, y1, dur, { bulge: (y0 + y1) / 2 - my2, head: { cell: 'tear', s: big ? 15 : 12, row, align: true, core: 1.6, outline: 1.6 }, trail: { W: big ? 4.5 : 3.5, row, tail: 0.5 } });
}
/** 落点通用：胸口偏下一下小爆闪 + 一道压扁的环（不往上盖到脸）；big（投给搭档 +50%）再加脚下一道地面环。 */
function dewLand(C, x, y, row, big, dl) {
  flash(C, x, y + 12 * C.s, big ? 46 : 38, { cell: 'burst8', row, life: 0.18, delay: dl });
  shock(C, x, y + 14 * C.s, 16, big ? 78 : 64, { life: 0.32, delay: dl, row, sy: 0.55 });
  if (big) { const f = { x: 0, y: 0 }; const ok = C.ref && C.vfx.anchor(C.ref, 'foot', f); shock(C, ok ? f.x : x, ok ? f.y : y + 100 * C.s, 30, 130, { ground: true, life: 0.45, delay: dl + 0.04, row: C.rw.light }); }
}
M.dewHeal = (C, a) => {
  const x = C.at.x, y = C.at.y, big = !!a.big, dl = a.delay || 0;
  dewLand(C, x, y, R.thread, big, dl);
  const f = { x: 0, y: 0 }, fy = C.ref && C.vfx.anchor(C.ref, 'foot', f) ? f.y : y + 100 * C.s;
  motes(C, x, fy - 10 * C.s, big ? 10 : 7, { r: 50, s: 7, sp0: 10, sp1: 40, up: 70, gy: 30, life: 0.6, row: R.thread, delay: dl, stagger: 0.2 });   // 从脚边往上升到腰（不过脸）
};
M.dewGuard = (C, a) => {
  const x = C.at.x, y = C.at.y, big = !!a.big, dl = a.delay || 0;
  dewLand(C, x, y, R.block, big, dl);
  shp(C, 'hex', x + C.face * 34 * C.s, y + 22 * C.s, 24 * C.s, { s1: (big ? 58 : 48) * C.s, sy: 1.15, sp: 6, life: 0.46, delay: dl, row: R.block, outline: 1.8, core: 0, es: 0.55, tag: 'shape' });
};
M.dewBoost = (C, a) => {
  const x = C.at.x, y = C.at.y, big = !!a.big, dl = a.delay || 0, row = a.row != null ? a.row : R.gold, n = big ? 7 : 5;
  dewLand(C, x, y, row, big, dl);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    sp(C, { cell: a.cell || 'glint', life: 0.5, delay: dl + 0.04, s: 9 * C.s, s1: 4 * C.s, row, flags: F.CEL3, outline: 1.2, core: 1, fi: 0.1, fo: 0.75, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { const r = 60 * C.s * (1 - u), an = a0 + u * 4; out.x = x + Math.cos(an) * r; out.y = y + Math.sin(an) * r * 0.6; } });
  }
};
M.dewSplash = (C, a) => {
  const x = C.at.x, y = C.at.y, dl = a.delay || 0, row = a.row != null ? a.row : C.rw.main;
  dewLand(C, x, y, row, false, dl);
  shards(C, x, y, 5, -Math.PI / 2, 1.4, { s: 9, row: R.thread, sp0: 200, sp1: 420, gy: 700, delay: dl });   // 瓶碎
  for (let i = 0; i < C.n(6); i++) {   // 露滴四溅
    const an = -Math.PI / 2 + (C.rnd() - 0.5) * 2.6, v = lerp(160, 360, C.rnd()) * C.s;
    sp(C, { cell: 'tear', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 2, gy: 900, s: 7 * C.s, sy: 0.8, align: true, life: 0.42, delay: dl, row, flags: F.CEL3, outline: 1.1, core: 0.8, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  const k = a.kind;
  if (k === 'mark') star(C, x, y, 46, { delay: dl + 0.04, row });
  else if (k === 'burn') { for (let i = 0; i < C.n(4); i++) shp(C, 'flame' + (i % 2), x + (i - 1.5) * 20 * C.s, y + 10 * C.s, 12 * C.s, { s1: 26 * C.s, sp: 3, vy: -90, k: 2, life: 0.4, delay: dl + i * 0.03, row: R.fire, outline: 1.8, es: 0.35, tag: 'shape' }); }
  else if (k === 'vuln') { shock(C, C.atFoot.x, C.atFoot.y, 20, 100, { ground: true, life: 0.5, delay: dl, row: R.vuln }); shp(C, 'crack', x, y, 24 * C.s, { s1: 44 * C.s, rot: Math.PI / 2, sp: 6, life: 0.32, delay: dl, row: R.vuln, outline: 1.2, es: 0.4, tag: 'shape' }); }
  else if (k === 'weak') smoke(C, x, y - 20 * C.s, 3, { s: 14, row: R.weak, ang: Math.PI / 2, half: 0.6, sp0: 20, sp1: 60, gy: 160, life: 0.6, delay: dl });
};
/** 共鸣星露（两人同享）：两人之间胸口高度迸开一颗星 → 两色星芒各飞向一个人（不从头顶落）；星核碎片：一枚碎晶飞向首领身前、迸开一枚星位刻环。 */
M.dewShare = (C, a) => {
  const dl = a.delay || 0;
  if (a.board) { dewLand(C, C.at.x, C.at.y, R.star, true, dl); star(C, C.at.x, C.at.y, 54, { delay: dl, row: R.star }); shp(C, 'sigil', C.at.x, C.at.y, 30 * C.s, { s1: 90 * C.s, sp: 3, vrot: 2, life: 0.6, delay: dl, row: R.star, outline: 1, core: 0, fo: 0.7, tag: 'shape' }); return; }
  const al = C.allies(), M0 = a.mid || (al.length > 1 ? { x: (al[0].x + al[1].x) / 2, y: (al[0].y + al[1].y) / 2 + 10 } : { x: C.src.x + 60 * C.face, y: C.src.y });
  flash(C, M0.x, M0.y, 56, { cell: 'burst8', row: R.thread, life: 0.2, delay: dl });
  al.forEach((p, i) => travel(C, M0.x, M0.y, p.x, p.y, 0.22, { delay: dl + 0.04, bulge: 30, head: { cell: 'glint', s: 14, row: i ? R.p2 : R.p1 }, trail: { W: 3, row: i ? R.p2 : R.p1 } }));   // allies() 顺序 = p1, p2
  al.forEach((p, i) => dewLand(C, p.x, p.y, i ? R.p2 : R.p1, false, dl + 0.26));
};

/* —— v1.8 三种合体技（comboFire.kind，特效美术 2026-11-22）：duo 双星合击 = 两色交汇大爆发（上面那组）；lock 星锁 = 青蓝星链锁缚（偏露缇亚：1P 青 + 星辉蓝）；
 *    burst 焚星 = 粉橙火力（偏菲尔：橙黄 + 粉红火，点缀 2P 琥珀）。三种的预兆 / 冲击 / 破防都换形，屏幕级同一档（vfx_play COMBO）。 —— */
/** 星锁预兆：两人武器起反应 + 三道星链从两人武器甩向首领（链节六角），首领脚下一枚星辉刻环。a = { rowA, rowB, link }：霜封（凛偏色）换成冰色链、冰棱链节。 */
M.comboTellLock = (C, a) => {
  a = a || {};
  const rA = a.rowA != null ? a.rowA : R.p1, rB = a.rowB != null ? a.rowB : R.star, link = a.link || 'hex';
  M.comboTell(C);
  const pids = [C.pid || 'p1', C.mateId || 'p2'];
  pids.forEach((pid, i) => {
    const t0 = comboTip(C, pid), heads = headsBut(C, null);
    for (let k = 0; k < 2; k++) {
      const x1 = C.at.x + (k ? 30 : -20) * C.s, y1 = C.at.y + (k ? -30 : 20) * C.s, mx = (t0.x + x1) / 2, my = avoidHeads(heads, t0.x, t0.y, mx, (t0.y + y1) / 2 + (k ? -70 : 50), x1, y1, 7);
      C.vfx.strip({ segs: 26, life: 0.4, delay: 0.1 + 0.05 * (k + i), row: k ? rB : rA, flags: F.CEL3, heatOff: 0.1, es: 0.45, e1: 1.05, fo: 0.85, tag: 'core', seed: C.rnd(), fam: 'ARC',
        path: bezPath(t0.x, t0.y, mx, my, x1, y1, { reveal: 0.45, hide0: 0.7 }), width: (t) => 5.5 * C.s * Math.pow(Math.sin(Math.PI * t), 0.6) });
      for (let j = 1; j <= 3; j++) { const u = j / 4, iu = 1 - u; shp(C, link, iu * iu * t0.x + 2 * iu * u * mx + u * u * x1, iu * iu * t0.y + 2 * iu * u * my + u * u * y1, 6 * C.s, { s1: 9 * C.s, sy: link === 'hex' ? 1.25 : 1, sp: 5, rot: link === 'hex' ? 0 : Math.atan2(y1 - t0.y, x1 - t0.x), life: 0.3, delay: 0.14 + u * 0.12 + 0.05 * (k + i), row: rB, outline: 1.2, es: 0.5, tag: 'shape' }); }
    }
  });
  decal(C, 'sigil', C.atFoot.x, C.atFoot.y, 150, { row: rB, life: 0.8, vrot: -1.6, outline: 0.9, delay: 0.1 });
};
/** 星锁冲击：三圈星链收紧锁住首领（压扁环带，青 / 星辉蓝交替）+ 链节迸开 + 交叉刃光 + 星芒放射。a 同 comboTellLock（霜封 = 冰色锁缚 + 冰棱崩散 + 霜晶）。 */
M.comboHitLock = (C, a) => {
  a = a || {};
  const x = C.at.x, y = C.at.y, rA = a.rowA != null ? a.rowA : R.p1, rB = a.rowB != null ? a.rowB : R.star, icy = a.link === 'icicle';
  M.comboCross(C, { dur: 0.16 });
  C.vfx.emit({ delay: 0.16, dur: 0.0001, tick() {
    shp(C, 'blast', x, y, 40 * C.s, { s1: 100 * C.s, sp: 6, life: 0.4, row: R.ink, flags: F.CEL3, outline: 0, a: 0.3, layer: 'low', tag: 'glow' });
    for (let i = 0; i < 3; i++) ringStrip(C, x, y + (i - 1) * 34 * C.s, 190 - i * 20, 64, { sy: 0.32, life: 0.5, delay: i * 0.05, W: 7, sp: 2.2, row: i % 2 ? rB : rA });
    flash(C, x, y, 90, { cell: 'burst8', row: rA, life: 0.24 });
    shp(C, icy ? 'frost' : 'glint', x, y, 20 * C.s, { s1: 70 * C.s, sp: 5, life: 0.34, row: rB, core: 2.5, outline: 2.4, es: 0.55, tag: 'core' });
    if (icy) iceShards(C, x, y, 10, 0, Math.PI, { s: 11, sp0: 240, sp1: 480, gy: 400, life: 0.5 });
    else for (let i = 0; i < C.n(10); i++) { const an = (i / 10) * TAU, v = lerp(240, 480, C.rnd()) * C.s; sp(C, { cell: 'hex', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.7, k: 3, gy: 300, s: 7 * C.s, s1: 5 * C.s, sy: 1.25, life: 0.5, rot: an, vrot: 6, row: rB, flags: F.CEL3, outline: 1.2, core: 0, es: 0.5, tag: 'spark', seed: C.rnd() }); }
    shock(C, x, y, 30, 190, { life: 0.44, row: rA, dist: 12 });
    return false;
  } });
};
/** 焚星预兆：两人武器起反应（枪火更旺）+ 首领身周一圈往上窜的粉橙火舌 + 余烬吸入。 */
M.comboTellBurst = (C) => {
  M.comboTell(C);
  const x = C.at.x, y = C.at.y, n = C.n(7);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU;
    shp(C, 'flame' + (i % 2), x + Math.cos(an) * 90 * C.s, y + 30 * C.s + Math.sin(an) * 26 * C.s, 10 * C.s, { s1: 26 * C.s, sp: 3, vy: -90, k: 2, life: 0.42, delay: 0.12 + i * 0.03, row: R.fire, outline: 1.8, es: 0.35, tag: 'shape' });
  }
  for (let i = 0; i < C.n(8); i++) { const an = C.rnd() * TAU, d = 120 + C.rnd() * 40; sp(C, { cell: 'ember', x: x + Math.cos(an) * d, y: y + Math.sin(an) * d * 0.7, vx: -Math.cos(an) * d / 0.3, vy: -Math.sin(an) * d * 0.7 / 0.3, life: 0.3, delay: 0.1 + C.rnd() * 0.1, s: 6 * C.s, s1: 3 * C.s, rot: an, row: R.ember, flags: F.CEL3, outline: 0.8, core: 0, fo: 0.8, tag: 'spark', seed: C.rnd() }); }
};
/** 焚星冲击：两人武器各打出一串焰尾弹落在首领身上 → 粉橙爆团 + 玫瑰色花瓣 + 火舌圈 + 热浪扭曲（交叉刃光换成焰尾弹）。 */
M.comboHitBurst = (C) => {
  const x = C.at.x, y = C.at.y, pids = [C.pid || 'p1', C.mateId || 'p2'];
  pids.forEach((pid, i) => {
    const t0 = comboTip(C, pid), heads = headsBut(C, null);
    for (let k = 0; k < 3; k++) {
      const x1 = x + (C.rnd() - 0.5) * 60 * C.s, y1 = y + (C.rnd() - 0.5) * 50 * C.s, my = avoidHeads(heads, t0.x, t0.y, (t0.x + x1) / 2, (t0.y + y1) / 2 - 40, x1, y1, 6);
      travel(C, t0.x, t0.y, x1, y1, 0.14, { delay: k * 0.03 + i * 0.02, bulge: (t0.y + y1) / 2 - my, head: { cell: 'flame0', s: 16, row: R.fire }, trail: { W: 5, row: k % 2 ? R.rose : R.fire } });
    }
  });
  C.vfx.emit({ delay: 0.16, dur: 0.0001, tick() {
    shp(C, 'blast', x, y, 40 * C.s, { s1: 100 * C.s, sp: 6, life: 0.4, row: R.ink, flags: F.CEL3, outline: 0, a: 0.3, layer: 'low', tag: 'glow' });
    shp(C, 'blast', x, y, 56 * C.s, { s1: 140 * C.s, sp: 8, life: 0.6, row: R.fire, core: 4, heatOff: -0.12, heatK: 1.15, outline: 3, es: 0.42, rot: C.rnd() * 0.4, tag: 'core' });
    flash(C, x, y, 96, { cell: 'burst8', row: R.rose, life: 0.24 });
    for (let i = 0; i < C.n(9); i++) { const an = (i / 9) * TAU + C.rnd() * 0.3, v = lerp(150, 300, C.rnd()) * C.s; sp(C, { cell: 'petal', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.7 - 40, k: 2.5, gy: 70, s: 11 * C.s, s1: 15 * C.s, rot: an + Math.PI / 2, vrot: 5, life: 0.7, row: R.rose, flags: F.CEL3, outline: 1.3, core: 0, es: 0.45, tag: 'shape', seed: C.rnd() }); }
    const n = C.n(8);
    for (let i = 0; i < n; i++) { const an = (i / n) * TAU; shp(C, 'flame' + (i % 2), x + Math.cos(an) * 70 * C.s, y + 20 * C.s + Math.sin(an) * 22 * C.s, 12 * C.s, { s1: 28 * C.s, sp: 3, vy: -120, k: 2, life: 0.5, delay: 0.04, row: R.fire, outline: 1.8, es: 0.35, tag: 'shape' }); }
    shock(C, x, y, 40, 200, { life: 0.42, row: R.fire, dist: 14 });
    C.vfx.distort({ kind: 'haze', x, y: y - 40 * C.s, r0: 60, r1: 160, strength: 6, life: 0.6 });
    return false;
  } });
};
/** 星障展开 / 重聚（ward open | hold）：一圈星门紫六角片从四周飞进腰间的星障环 + 一笔环；small = 被连星削弱时的小号（片往外崩掉几片）。 */
M.wardUp = (C, a) => {
  const x = C.at.x, y = C.at.y + 14 * C.s, n = C.n(a && a.small ? 4 : 8);
  for (let i = 0; i < n; i++) {
    const an = (i / n) * TAU, d = 170 * C.s, ex = x + Math.cos(an) * 98 * C.s, ey = y + Math.sin(an) * 30 * C.s;
    sp(C, { cell: 'hex', life: 0.42, delay: i * 0.03, s: 15 * C.s, s1: 13 * C.s, sy: 1.3, row: R.foeVoid, flags: F.CEL3, outline: 1.4, core: 0, fi: 0.1, fo: 0.85, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { const k = 1 - Math.pow(1 - u, 3); out.x = lerp(x + Math.cos(an) * d, ex, k); out.y = lerp(y + Math.sin(an) * d * 0.5 - 60 * C.s, ey, k); } });
  }
  ringStrip(C, x, y, 150, 100, { sy: 0.3, life: 0.5, delay: 0.25, W: 6, sp: 2, row: R.foeVoid });
};
M.wardChip = (C) => {
  const x = C.at.x, y = C.at.y + 14 * C.s;
  shards(C, x - 60 * C.s, y, 5, Math.PI, 1.0, { s: 11, row: R.foeVoid, sp0: 180, sp1: 380, gy: 600, life: 0.5 });
  flash(C, x - 60 * C.s, y, 40, { cell: 'burstDir', rot: Math.PI, row: R.foeVoid, life: 0.14 });
};
/** 破防（guardBreak）：星障外壳碎裂（腰间一圈六角片四散 + 大六角框被吃掉 + 裂纹）→ 按合体技种类加料（星锁 = 链节迸开 + 虚弱尘；焚星 = 火舌 + 易伤裂环；双星 = 两色碎刃）→ 破绽 / 失衡标记。 */
M.guardBreak = (C, a) => {
  a = a || {};
  const x = C.at.x, y = C.at.y + 14 * C.s, face = C.src.x < C.at.x ? -1 : 1;
  shp(C, 'hex', x + face * 40 * C.s, C.at.y, 56 * C.s, { s1: 112 * C.s, sy: 1.3, sp: 4, life: 0.36, row: R.foeVoid, outline: 2, core: 0, e1: 1.05, es: 0.15, ep: 0.6, tag: 'shape' });
  for (let i = 0; i < C.n(10); i++) {
    const an = (i / 10) * TAU, v = lerp(260, 560, C.rnd()) * C.s, tw = Math.cos(an) * face > 0 ? 0.3 : 1;   // 朝两人那一侧的碎片收着飞、不往上扬（两人贴身出手，别崩到脸上）
    sp(C, { cell: 'hex', x: x + Math.cos(an) * 98 * C.s, y: y + Math.sin(an) * 30 * C.s, vx: Math.cos(an) * v * tw, vy: Math.sin(an) * v * 0.5 - 120 * tw, k: 2, gy: 900, s: 13 * C.s, s1: 9 * C.s, sy: 1.3, rot: an, vrot: (C.rnd() - 0.5) * 14, life: 0.6, row: R.foeVoid, flags: F.CEL3, outline: 1.3, core: 0, es: 0.5, tag: 'spark', seed: C.rnd() });
  }
  for (const sg of [-1, 1]) shp(C, 'crack', x + face * 30 * C.s + sg * 12 * C.s, C.at.y + sg * 16 * C.s, 34 * C.s, { s1: 52 * C.s, rot: Math.PI / 2 + sg * 0.5, sp: 5, life: 0.4, row: R.foeVoid, outline: 1.2, es: 0.4, tag: 'shape' });
  shock(C, x, y, 30, 200, { life: 0.42, row: R.foeVoid, sy: 0.6 });
  const k = a.kind;
  if (k === 'lock') { for (let i = 0; i < C.n(8); i++) { const an = C.rnd() * TAU, v = lerp(200, 420, C.rnd()) * C.s; sp(C, { cell: 'hex', x, y: C.at.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, gy: 400, s: 7 * C.s, sy: 1.25, life: 0.45, rot: an, vrot: 8, row: R.star, flags: F.CEL3, outline: 1.1, core: 0, es: 0.5, tag: 'spark', seed: C.rnd() }); } }
  else if (k === 'burst') { for (let i = 0; i < C.n(6); i++) { const an = (i / 6) * TAU + C.rnd() * 0.4, v = lerp(150, 290, C.rnd()) * C.s; sp(C, { cell: 'flame' + (i % 2), x, y: C.at.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, k: 3, s: 12 * C.s, s1: 22 * C.s, rot: an + Math.PI / 2, life: 0.34, row: R.fire, flags: F.CEL3, outline: 1.6, core: 0, e1: 1.05, es: 0.35, tag: 'shape', seed: C.rnd() }); } }
  else { shards(C, x, C.at.y, 5, 0, Math.PI, { s: 12, row: R.p1, sp0: 260, sp1: 520, gy: 300 }); shards(C, x, C.at.y, 5, 0, Math.PI, { s: 12, row: R.p2, sp0: 260, sp1: 520, gy: 300, delay: 0.03 }); }
  if (a.vuln) { M.exposeMark(C, { delay: 0.3 }); shock(C, C.atFoot.x, C.atFoot.y, 20, 90, { ground: true, life: 0.5, delay: 0.35, row: R.vuln }); }
  if (a.weak) smoke(C, x, C.at.y - 60 * C.s, 3, { s: 14, row: R.weak, ang: Math.PI / 2, half: 0.5, sp0: 20, sp1: 50, gy: 160, life: 0.6, delay: 0.3 });
  if (a.daze) M.dazeBurst(C, { delay: 0.32 });
};
/** 失衡（dazed / guardBreak.daze）：头顶下方迸出一圈小星芒（之后由常驻附着的三颗绕头小星接上）。 */
M.dazeBurst = (C, a) => {
  const d = (a && a.delay) || 0, h = { x: 0, y: 0 };
  const hy = C.ref && C.vfx.anchor(C.ref, 'head', h) ? h.y + 26 * C.s : C.at.y - 90 * C.s, x = C.at.x;
  for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU; sp(C, { cell: 'glint', x, y: hy, vx: Math.cos(an) * 160 * C.s, vy: Math.sin(an) * 60 * C.s, k: 4, life: 0.42, delay: d, s: 10 * C.s, s1: 6 * C.s, row: R.moon, flags: F.CEL3, outline: 1.3, core: 1.2, es: 0.5, tag: 'spark', seed: C.rnd() }); }
  shock(C, x, hy, 12, 60, { life: 0.3, delay: d, row: R.moon, sy: 0.4 });
};

/* ───────── 凛：冰系专属母题（特效美术 2026-11-23；审核 doc/twin-spire/dev/审核_凛特效卡面演员_1123.md）─────────
 * 色行只用 R.ice（冰棱主体：暗部 → 冰蓝 → 剑身亮）/ R.iceLt（霜晶、副弧、寒雾拖尾）/ R.smoke（冷灰雾）；形状只用 icicle 冰棱 / frost 六角霜晶 / crack 冰裂 / puff 寒雾，
 * 不出 flame / ember / 暖烟 / 四角星芒 / 淡金线（vfx.test ⑧ 逐张牌三档核对）。 */
/** 霜蔓 / 凛冬将至 / 冰原坠雪 / 星落霜庭的扩散：冰棱弹头（尖朝飞行方向）沿弧线从目标飞向其余敌人，身后一道霜白拖尾 + 几团冷雾，落点一枚霜晶炸开 + 碎冰片。
 *  没有目标（能力牌）时从凛身上出发飞向全部敌人。 */
M.frostSpread = (C) => {
  const src = C.at, s = C.s, dur = 0.24, bulge = 90;
  C.foes().forEach((f, j) => {
    if (Math.abs(f.x - src.x) < 4 && Math.abs(f.y - src.y) < 4) return;
    const dl = j * 0.04, mx = (src.x + f.x) / 2, my = (src.y + f.y) / 2 - bulge;
    travel(C, src.x, src.y, f.x, f.y, dur, { delay: dl, bulge, head: { cell: 'icicle', s: 23, row: R.ice, align: true, core: 0.8, outline: 1.8 }, trail: { W: 6.5, row: R.iceLt, tail: 0.45, linger: 0.12 } });
    for (let i = 1; i <= 2; i++) {   // 寒雾拖尾：沿弧线留下的淡冷雾，被吃掉而不是淡出
      const u = i / 3, w = 1 - u, px = w * w * src.x + 2 * w * u * mx + u * u * f.x, py = w * w * src.y + 2 * w * u * my + u * u * f.y;
      sp(C, { cell: 'puff' + (i % 2), x: px, y: py, vy: -14, k: 1, life: 0.42, delay: dl + u * dur, s: 8 * s, s1: 15 * s, sp: 2, rot: C.rnd() * TAU, row: R.iceLt, flags: F.CEL3, outline: 0.8, core: 0, a: 0.5,
        e1: 1.05, es: 0.3, fo: 0.6, layer: 'low', tag: 'smoke', seed: C.rnd() });
    }
    shp(C, 'frost', f.x, f.y, 10 * s, { s1: 34 * s, sp: 6, rot: C.rnd(), life: 0.24, delay: dl + dur, row: R.iceLt, core: 1.4, outline: 1.8, es: 0.5, tag: 'core' });
    iceShards(C, f.x, f.y, 4, -Math.PI / 2, 1.2, { delay: dl + dur, s: 8, sp0: 160, sp1: 320, gy: 600 });
  });
};
/** 重剑蓄势（cast 阶段 = 演员起手到落刃前）：寒气沿大剑从剑柄凝到剑尖、四周霜晶收向剑身，剑尖一枚霜晶亮起停住——"蓄势停顿"，落刃前散掉。 */
M.frostCharge = (C) => {
  const pid = C.pid;
  if (!pid) return;
  const s = C.s, chest = { x: C.src.x, y: C.src.y };
  const H = live(C, pid, 'hand', chest), Tp = live(C, pid, 'tip', { x: chest.x + 60 * C.face, y: chest.y + 40 });
  const H0 = { x: 0, y: 0 }, T0 = { x: 0, y: 0 };
  const blade = (f, out) => { H(H0); Tp(T0); out.x = H0.x + (T0.x - H0.x) * f; out.y = H0.y + (T0.y - H0.y) * f; return out; };
  C.vfx.strip({ segs: 12, life: 0.3, row: R.iceLt, flags: F.CEL3, heatOff: 0.12, es: 0.72, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: (t, age, u, out) => { const hd = Math.min(1, u / 0.55); if (hd < 0.03) return false; blade(0.1 + 0.9 * hd * t, out); return true; },
    width: (t) => (4 + 1.5 * C.ord) * s * Math.pow(Math.sin(Math.PI * t), 0.6) });
  for (let i = 0, n = C.n(6); i < n; i++) {
    const f = 0.35 + 0.6 * C.rnd(), an = C.rnd() * TAU, d = (60 + C.rnd() * 30) * s;
    sp(C, { cell: 'frost', life: 0.22, delay: C.rnd() * 0.05, s: 7 * s, s1: 3 * s, rot: an, row: R.iceLt, flags: F.CEL3, outline: 1, core: 0.8, fi: 0.15, fo: 0.8, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { blade(f, out); const k = 1 - u; out.x += Math.cos(an) * d * k; out.y += Math.sin(an) * d * 0.7 * k; } });
  }
  sp(C, { cell: 'frost', path: (u, out) => Tp(out), life: 0.15, delay: 0.13, s: 8 * s, s1: (16 + 4 * C.ord) * s, sp: 5, rot: 0.3, vrot: 1, row: R.iceLt, flags: F.CEL3, outline: 1.6, core: 1.4, es: 0.6, fo: 0.75, tag: 'shape', seed: C.rnd() });
};
/** 重剑落刃（斩月 / 断岳 / 雪际一线 / 劈山 / 凛冬一断 / 破冰斩）：一道宽弧从目标身后上方猛劈到身前下方（宽 22、头重、0.05 秒扫完，配合导演顿帧）
 *  → 落刃处朝下的冲击星 + 霜晶迸开 → 冰屑往上崩、受重力四溅 → 地面冰裂 + 一圈贴地寒雾（重量落到地上）。罕见加一道霜白副弧，稀有加地面霜环。 */
M.frostCleave = (C, a) => {
  const sz = (a && a.size) || 1, s = C.s, x = C.at.x, y = C.at.y, f = C.atFoot, d = C.face >= 0 ? 1 : -1;
  const a0 = d > 0 ? -2.45 : Math.PI + 2.45, sw = d > 0 ? 2.95 : -2.95;
  const g = { cx: x - 6 * d, cy: y - 14, r: 110 * sz, a0, sw, rot: 0, sy: 0.82, W: 19 * sz, life: 0.38, reveal: 0.14, tail: 0.95 };
  slashArc(C, g, { inner: false });   // 重剑只要一道宽刃（不加内侧细副刃：宽刃本身就比普通剑弧多一倍填充）
  if (C.ord >= 1) slashArc(C, Object.assign({}, g, { r: g.r * 1.15, W: 4.5 * sz, delay: 0.03, life: 0.4 }), { row: subRow(C), inner: false });
  shp(C, 'burstDir', x + 8 * d * s, y + 16 * s, 12 * s * sz, { s1: 28 * s * sz, sp: 7, rot: d > 0 ? 1.15 : Math.PI - 1.15, life: 0.15, row: R.iceLt, core: 2.2, es: 0.45 });   // 朝下的落刃冲击
  shp(C, 'frost', x, y, 8 * s * sz, { s1: 20 * s * sz, sp: 6, rot: C.rnd(), life: 0.2, row: R.iceLt, core: 1.6, outline: 1.8, es: 0.5, tag: 'core' });   // 命中处一枚霜晶（重剑配方不再叠 glint）
  iceShards(C, x + 6 * d * s, y + 12 * s, 5 + 2 * C.ord, -Math.PI / 2 + 0.35 * d, 1.0, { s: 11 * sz, sp0: 260, sp1: 560, gy: 950, life: 0.5 });
  decal(C, 'crack', f.x + 10 * d * s, f.y, 56 * sz, { row: R.iceLt, life: 0.9 });
  smoke(C, f.x, f.y - 6 * s, 2 + (C.ord >> 1), { s: 15 * sz, row: R.iceLt, ang: -Math.PI / 2, half: 1.35, sp0: 40, sp1: 130, gy: -16, life: 0.5, r: 30 });
  C.light(x, y, C.th.glow, 0.9 + 0.2 * C.ord, 240, 300);
};
/** 雪际一线（稀有收尾）：一道横贯全部敌人的霜白长线（地平线高度的寒光）+ 每个敌人脚下一排冰棱破地而出 + 胸口霜晶。 */
M.frostLine = (C) => {
  const foes = C.foes();
  if (!foes.length) return;
  const s = C.s;
  let x0 = Infinity, x1 = -Infinity, yy = 0;
  for (const f of foes) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); yy += f.y; }
  yy /= foes.length;
  beam(C, x0 - 160 * s, yy + 6, x1 + 160 * s, yy - 6, 7, 0.42, { reveal: 0.22, tailAt: 0.55, headBias: 0.4, row: R.iceLt, segs: 24 });
  foes.forEach((f, j) => {
    for (let i = 0; i < 2; i++) {
      const u = i - 0.5;
      sp(C, { cell: 'icicle', x: f.fx + u * 40 * s, y: f.fy - 22 * s, s: 6 * s, s1: 24 * s, sp: 5, rot: -Math.PI / 2 + u * 0.3, life: 0.5, delay: 0.1 + j * 0.04 + Math.abs(u) * 0.03, hold: HOLD,
        row: R.ice, flags: F.CEL3, outline: 1.6, core: 0.8, e1: 1.05, es: 0.55, fo: 0.8, tag: 'shape', seed: C.rnd() });
    }
    shp(C, 'frost', f.x, yy, 10 * s, { s1: 30 * s, sp: 6, rot: C.rnd(), life: 0.24, delay: 0.08 + j * 0.04, row: R.iceLt, core: 1.4, outline: 1.6, tag: 'core' });
  });
};
/** 冰原坠雪（稀有收尾）：三根大冰棱从斜上方坠落砸在目标身上 → 霜晶炸开 + 碎冰四溅 + 地面冰裂。 */
M.iceFall = (C) => {
  const s = C.s, x = C.at.x, y = C.at.y;
  for (let i = 0; i < 3; i++) {
    const ox = (i - 1) * 40 * s, x1 = x + ox, y1 = y - 4 * s + Math.abs(i - 1) * 12 * s, x0 = x1 + 90 * s, y0 = y1 - 330 * s, dl = i * 0.05;
    travel(C, x0, y0, x1, y1, 0.16, { delay: dl, head: { cell: 'icicle', s: i === 1 ? 30 : 22, row: R.ice, align: true, core: 0.9, outline: 1.8 }, trail: { W: 5, row: R.iceLt, tail: 0.5 } });
    shp(C, 'frost', x1, y1, 8 * s, { s1: 26 * s, sp: 6, rot: C.rnd(), life: 0.22, delay: dl + 0.16, row: R.iceLt, core: 1.6, outline: 1.8, tag: 'core' });
    iceShards(C, x1, y1, 3, -Math.PI / 2, 1.1, { delay: dl + 0.16, s: 9, sp0: 200, sp1: 420, gy: 900 });
  }
  decal(C, 'crack', C.atFoot.x, C.atFoot.y, 80, { row: R.iceLt, life: 1.0, delay: 0.16 });
  C.light(x, y, C.th.glow, 1.1, 300, 380);
};
/** 碎冰（收割冻伤那一段，vfx_play 按规则的冻伤清零事件触发）：目标身上的霜一下胀开成霜晶 → 冰棱碎片四面崩散 + 霜屑 + 一道霜白环；层数越多碎得越多。 */
M.iceShatter = (C, a) => {
  const n = Math.max(1, (a && a.n) | 0), k = Math.min(1.5, 0.8 + 0.08 * n), x = C.at.x, y = C.at.y, s = C.s;
  shp(C, 'frost', x, y, 10 * s * k, { s1: 32 * s * k, sp: 7, rot: C.rnd(), life: 0.2, row: R.iceLt, core: 2, outline: 2, es: 0.35, tag: 'core' });
  iceShards(C, x, y, 4 + Math.min(5, n), 0, Math.PI, { s: 12 * k, sp0: 240, sp1: 560, gy: 700, life: 0.55 });
  motes(C, x, y, 2 + Math.min(3, n >> 1), { cell: 'frost', s: 7, row: R.iceLt, sp0: 120, sp1: 300, gy: 400, life: 0.5, up: 0 });
};

/* ───────── 冰火（凛 × 菲尔）：冷热冲击 / 融化 / 冰火交织合招。冰蓝（R.ice / R.iceLt）与橙红（R.fire）并置，中间是白汽 ───────── */
/** 冷热冲击（裂隙：冰火相消的直接伤害）/ 融化（和解 + 融雪之约：灼烧结算时冰火对消）：冰棱从左上、火泪从右上斜着对冲，交汇在目标胸口 →
 *  一朵往左崩的冰色冲击星 + 一朵往右崩的火色冲击星（冷热各占一边）+ 冰屑 / 火花分两侧 + 中间腾起白汽；融化更大，再加冰 / 火两道环。 */
M.iceFireClash = (C, a) => {
  const melt = !!(a && a.melt), k = melt ? 1.25 : 1, x = C.at.x, y = C.at.y, s = C.s, dur = 0.1, t = dur + 0.02;
  for (let i = 0; i < (melt ? 3 : 2); i++) {
    const dy = (i - (melt ? 1 : 0.5)) * 24 * s;
    travel(C, x - 120 * s * k, y - 70 * s + dy, x - 4 * s, y + dy * 0.3, dur, { delay: i * 0.025, bulge: 18, head: { cell: 'icicle', s: 15 * k, row: R.ice, align: true, core: 0.8 }, trail: { W: 4, row: R.iceLt, tail: 0.6 } });
    travel(C, x + 120 * s * k, y - 70 * s - dy, x + 4 * s, y - dy * 0.3, dur, { delay: i * 0.025, bulge: 18, head: { cell: 'tear', s: 16 * k, row: R.fire, align: true, core: 1.2 }, trail: { W: 4, row: R.fire, tail: 0.6 } });
  }
  shp(C, 'burstDir', x, y, 14 * s * k, { s1: 34 * s * k, sp: 7, rot: Math.PI, life: 0.17, delay: t, row: R.ice, core: 2.2, es: 0.45 });
  shp(C, 'burstDir', x, y, 14 * s * k, { s1: 34 * s * k, sp: 7, rot: 0, life: 0.17, delay: t, row: R.fire, core: 2.2, es: 0.45 });
  iceShards(C, x, y, 4, Math.PI - 0.2, 0.8, { delay: t, s: 10 * k, sp0: 200, sp1: 420, gy: 600 });
  sparks(C, x, y, 4, -0.2, 0.8, { delay: t, s: 11 * k, row: R.fire, sp0: 260, sp1: 520 });
  smoke(C, x, y - 10 * s, melt ? 4 : 2, { delay: t + 0.02, s: melt ? 20 : 15, row: R.smoke, ang: -Math.PI / 2, half: 0.8, sp0: 30, sp1: 90, gy: -70, life: melt ? 0.75 : 0.5, r: 16 });
  C.light(x - 20, y, C.pal.ice2 || C.th.glow, 0.8 * k, 200, 260);
};
const isIcePid = (C, pid) => (pid === C.pid ? C.char : pid === C.mateId ? C.mateChar : null) !== 'gunner';
/** 脸的避让点（比 headsBut 保守）：头挂点可能在头顶（凛的 Q 版大头），脸在头顶往下约半个"头到胸"的距离——每人给两个伪头点，
 *  avoidHeads 的固定框就从头顶一直盖到下巴（冰火交织的两股贯穿全场，两人都可能挡在路上）。 */
function facesBut(C, except) {
  const out = [], h = { x: 0, y: 0 }, c = { x: 0, y: 0 };
  for (const r of ['p1', 'p2']) {
    if (r === except || !C.vfx.anchor(r, 'head', h)) continue;
    const s = C.vfx.scaleOf ? C.vfx.scaleOf(r) || 1 : 1, cy = C.vfx.anchor(r, 'chest', c) ? c.y : h.y + 90 * s, d = Math.max(20 * s, cy - h.y);
    out.push({ x: h.x, y: h.y, s }, { x: h.x, y: h.y + d * 0.55, s });
  }
  return out;
}
/** 冰火交织预兆：两人武器起反应（凛的剑结霜、菲尔的枪冒火）+ 脚下冰 / 火两色刻环 + 霜晶与火泪从武器往首领汇（不过脸）。 */
M.comboTellIceFire = (C) => {
  const pids = [C.pid || 'p1', C.mateId || 'p2'], o = { x: 0, y: 0 };
  pids.forEach((pid, i) => {
    const ice = isIcePid(C, pid), ord = ice ? 2 : 1, opt = ice ? undefined : { size: 1.3 };
    if (i === 0) weaponReact(C, pid, ord, opt); else C.vfx.emit({ delay: 0.06, dur: 0.0001, tick() { weaponReact(C, pid, ord, opt); return false; } });
    if (C.vfx.anchor(pid, 'foot', o)) decal(C, 'sigil', o.x, o.y, 110, { row: ice ? R.ice : R.fire, life: 0.7, vrot: ice ? 2 : -2, outline: 0.8, delay: i * 0.06 });
    const t0 = comboTip(C, pid), heads = headsBut(C, null), n = C.n(5);
    for (let k = 0; k < n; k++) {
      const x0 = t0.x + (C.rnd() - 0.5) * 30, y0 = t0.y + (C.rnd() - 0.5) * 30, mx = (x0 + C.at.x) / 2, my0 = (y0 + C.at.y) / 2 - 60 - 80 * C.rnd();
      const my = avoidHeads(heads, x0, y0, mx, my0, C.at.x, C.at.y, 6);
      travel(C, x0, y0, C.at.x, C.at.y, 0.26, { delay: 0.12 + k * 0.03 + i * 0.05, bulge: (y0 + C.at.y) / 2 - my,
        head: ice ? { cell: 'frost', s: 12, row: R.iceLt, rot: C.rnd() } : { cell: 'tear', s: 13, row: R.fire, align: true }, trail: { W: 3, row: ice ? R.ice : R.fire } });
    }
  });
  shp(C, 'frost', C.at.x - 8 * C.s, C.at.y, 8 * C.s, { s1: 30 * C.s, sp: 4, life: 0.32, delay: 0.36, row: R.iceLt, core: 2, outline: 2, es: 0.6, tag: 'shape' });
  shp(C, 'burstDir', C.at.x + 8 * C.s, C.at.y, 8 * C.s, { s1: 30 * C.s, sp: 4, rot: 0, life: 0.3, delay: 0.38, row: R.fire, core: 2, outline: 2, es: 0.6, tag: 'shape' });
};
/** 冰火交织冲击：冰与火两股从两人武器出发，先汇到两人前方的同一点，再沿同一条中轴拧成双股螺旋（相位差半圈）钻向首领 → 在首领胸口对冲：
 *  暗托 + 冰 / 火两朵相错的八向冲击星 + 中心大霜晶 + 冰棱往冰的那一侧崩、火花往火的那一侧崩 + 冰 / 火两道环带 + 白汽 + 地面冰裂。 */
M.comboHitIceFire = (C, a) => {
  const dur = (a && a.dur) || 0.16, x = C.at.x, y = C.at.y, s = C.s, pids = [C.pid || 'p1', C.mateId || 'p2'], heads = facesBut(C, null);
  const tips = pids.map((pid) => comboTip(C, pid));
  // 汇合点：站在前面那人的武器再往首领方向走 30%（两股都在两人身前汇合，不往回绕），高度取两件武器的平均再低一点；落在谁的脸前就压到下巴以下
  const avgX = (tips[0].x + tips[1].x) / 2, dir = x >= avgX ? 1 : -1, front = dir > 0 ? Math.max(tips[0].x, tips[1].x) : Math.min(tips[0].x, tips[1].x);
  const Mx = front + (x - front) * 0.3;
  let My = (tips[0].y + tips[1].y) / 2 + 12;
  for (const hd of heads) if (Mx > hd.x - 70 * hd.s && Mx < hd.x + 70 * hd.s && My > hd.y - 60 * hd.s && My < hd.y + 50 * hd.s) My = hd.y + 50 * hd.s + 8;
  // 中轴 = 汇合点 → 首领的二次贝塞尔，控制点按螺旋外沿（半宽 26 + 余量）避开所有人的头（不从凛 / 菲尔脸前过）
  const qx = (Mx + x) / 2, qy = avoidHeads(heads, Mx, My, qx, (My + y) / 2, x, y, 70);
  // 每股 = 一条三次贝塞尔（武器尖 → 汇合点 → 中轴控制点 → 首领，切线连续，不在汇合点折角）+ 后半程沿法线的正弦摆动；冰 / 火相位差半圈 → 交缠。
  // 摆幅按中轴长度封顶（曲率半径 ≥ 条带半宽，条带不折成"蝴蝶结"，vfx_edges 查轮廓）
  const amp0 = Math.min(20 * s, Math.hypot(x - Mx, y - My) * 0.06);
  let iceSide = -1;
  pids.forEach((pid, i) => {
    const ice = isIcePid(C, pid), t0 = tips[i], ph = ice ? 0 : Math.PI;
    const p1y = avoidHeads(heads, t0.x, t0.y, Mx, My, qx, qy, 12);
    const at = (t, out) => {
      const it = 1 - t, a0 = it * it * it, a1 = 3 * it * it * t, a2 = 3 * it * t * t, a3 = t * t * t;
      const bx = a0 * t0.x + a1 * Mx + a2 * qx + a3 * x, by = a0 * t0.y + a1 * p1y + a2 * qy + a3 * y;
      const tx = 3 * it * it * (Mx - t0.x) + 6 * it * t * (qx - Mx) + 3 * t * t * (x - qx), ty = 3 * it * it * (p1y - t0.y) + 6 * it * t * (qy - p1y) + 3 * t * t * (y - qy), l = Math.hypot(tx, ty) || 1;
      const w = Math.min(1, Math.max(0, (t - 0.35) / 0.25)), amp = amp0 * w * w * (3 - 2 * w) * (1 - 0.7 * t), sw = Math.sin((t - 0.35) * Math.PI * 3 + ph);
      out.x = bx - (ty / l) * amp * sw; out.y = by + (tx / l) * amp * sw; return out;
    };
    for (const [row, W, dl] of ice ? [[R.ice, 11, 0], [R.iceLt, 4, 0.02]] : [[R.fire, 11, 0], [R.rose, 4, 0.02]]) {
      C.vfx.strip({ segs: 48, life: dur + 0.24, delay: dl + i * 0.02, row, flags: F.CEL3, heatOff: 0.1, es: 0.5, e1: 1.05, fo: 0.88, tag: W > 6 ? 'core' : 'shape', seed: C.rnd(), fam: 'ARC',
        path: (sv, age, u, out) => { const k = dur / (dur + 0.24), hd = 1 - Math.pow(1 - Math.min(1, u / k), 2), tl = u > 0.6 ? Math.pow((u - 0.6) / 0.4, 1.3) * hd : Math.max(0, hd - 0.75); if (hd - tl < 0.004) return false; at(tl + (hd - tl) * sv, out); return true; },
        width: (t) => W * s * Math.pow(Math.sin(Math.PI * Math.min(1, t)), 0.6) * (0.45 + 0.55 * t) });
    }
  });
  C.vfx.emit({ delay: dur, dur: 0.0001, tick() {
    shp(C, 'blast', x, y, 40 * s, { s1: 110 * s, sp: 6, life: 0.4, row: R.ink, flags: F.CEL3, outline: 0, a: 0.32, layer: 'low', tag: 'glow' });
    flash(C, x, y, 92, { cell: 'burst8', row: R.ice, life: 0.26 });
    flash(C, x, y, 78, { cell: 'burst8', row: R.fire, life: 0.24, rot: Math.PI / 8, delay: 0.02 });
    shp(C, 'frost', x, y, 18 * s, { s1: 66 * s, sp: 5, rot: C.rnd(), life: 0.34, row: R.iceLt, core: 2.2, outline: 2.4, es: 0.55, tag: 'core' });
    iceShards(C, x, y, 9, iceSide < 0 ? Math.PI : 0, 1.0, { s: 13, sp0: 300, sp1: 620, gy: 500, life: 0.55 });
    sparks(C, x, y, 9, iceSide < 0 ? 0 : Math.PI, 1.0, { s: 14, row: R.fire, sp0: 320, sp1: 700 });
    ringStrip(C, x, y, 40, 200, { life: 0.46, row: R.ice, W: 7 });
    ringStrip(C, x, y, 40, 236, { life: 0.5, delay: 0.05, row: R.fire, W: 6 });
    shock(C, x, y, 20, 120, { life: 0.3, delay: 0.02, row: R.iceLt, dist: 14 });
    smoke(C, x, y - 20 * s, 5, { s: 34, row: R.smoke, ang: -Math.PI / 2, half: 1.0, sp0: 40, sp1: 140, gy: -80, life: 0.85, delay: 0.05, r: 30 });
    decal(C, 'crack', C.atFoot.x, C.atFoot.y, 170, { life: 1.2, row: R.iceLt, delay: 0.02 });
    return false;
  } });
};
/** 冰火交织余韵：冰 / 火两条飘带在首领身后反向螺旋升起（演员之下）+ 白汽慢慢上升 + 霜屑与火泪各自飘散。 */
M.comboAfterIceFire = (C) => {
  const x = C.at.x, y = C.at.y;
  [[R.ice, 1], [R.fire, -1]].forEach(([row, sg], i) => {
    C.vfx.strip({ segs: 30, life: 0.9, delay: 0.04 * i, row, flags: F.CEL3, heatOff: 0.15, es: 0.4, e1: 1.05, fo: 0.8, tag: 'shape', seed: C.rnd(), layer: 'under', fam: 'ARC',
      path: (t, age, u, out) => { const hd = Math.min(1, u / 0.55), tl = Math.max(0, hd - 0.5); if (hd - tl < 0.01) return false; const k = tl + (hd - tl) * t, an = sg * k * 5.2 + i * Math.PI; out.x = x + Math.cos(an) * 70 * C.s * (1 - 0.3 * k); out.y = y + 50 * C.s - k * 220 * C.s + Math.sin(an) * 18 * C.s; return true; },
      width: (t) => 5.5 * C.s * Math.pow(Math.sin(Math.PI * t), 0.7) });
  });
  smoke(C, x, y - 30 * C.s, 3, { s: 24, row: R.smoke, ang: -Math.PI / 2, half: 0.7, sp0: 20, sp1: 60, gy: -40, life: 0.9, delay: 0.1, r: 30 });
  motes(C, x, y, 6, { cell: 'frost', s: 8, row: R.iceLt, sp0: 40, sp1: 140, up: 40, gy: 60, life: 0.9, delay: 0.1 });
  sparks(C, x, y, 5, -Math.PI / 2, 1.2, { s: 10, row: R.fire, sp0: 120, sp1: 260, gy: -120, life: 0.5, delay: 0.14 });
};

/** 敌人出手的样式表（按敌人种类键；第一幕全部 + 首领）：claw 爪痕三道 / crush 撞击 + 碎晶 / spore 孢团 / beam 光束 / zap 电刺 / gate 门环星光。没有登记的走 claw。 */
const ENEMY_STYLE = {
  stalker: 'claw', behemoth: 'crush', rock: 'crush', hunter: 'beam', hawk: 'claw', skywing: 'claw',
  crystal: 'crush', spore: 'spore', sporeQueen: 'spore', sporePod: 'spore', jelly: 'zap', drone: 'beam', sentinel: 'beam', ise: 'gate',
};
/** 敌人出手命中（不是卡牌）：按敌人种类换样式（a.key），朝来向（a.from = 敌人胸口）；重击（≥ 15）加一笔环。颜色 = 金白斩击（R.slash，"敌人打你"的统一读法），种类只换形。 */
M.enemyHit = (C, a) => {
  const x = C.at.x, y = C.at.y, heavy = a && a.heavy, st = ENEMY_STYLE[a && a.key] || 'claw';
  const from = a && a.from, dir = from ? Math.atan2(y - from.y, x - from.x) : Math.PI, back = dir;
  const k = heavy ? 1.3 : 1;
  if (st === 'claw') {                                            // 三道并排的爪痕（刃光），斜着划过
    for (let i = 0; i < 3; i++) {
      const o = (i - 1) * 16 * C.s * k, ca = Math.cos(dir + 1.2), sa = Math.sin(dir + 1.2);
      beam(C, x - 46 * k + o * ca * 0.4 - 20, y - 50 * k + o * sa, x + 40 * k + o * ca * 0.4 - 20, y + 44 * k + o * sa, 6 * k, 0.22, { reveal: 0.35, tailAt: 0.45, delay: i * 0.025, row: R.slash, headBias: 0.5 });
    }
    sparks(C, x, y, heavy ? 6 : 4, back, 0.9, { s: 10, row: R.slash });
  } else if (st === 'crush') {                                    // 撞击：冲击星 + 碎晶块
    flash(C, x, y, 50 * k, { cell: 'burstDir', rot: back, row: R.slash, life: 0.16 });
    shards(C, x, y, heavy ? 6 : 4, back, 0.9, { s: 12, row: R.block, sp0: 220, sp1: 460 });
  } else if (st === 'spore') {                                    // 孢团：一团紫粉卡通孢雾 + 孢点
    smoke(C, x, y, heavy ? 4 : 3, { s: 22 * k, row: R.vuln, sp0: 40, sp1: 120, gy: -20, life: 0.5 });
    motes(C, x, y, heavy ? 6 : 4, { cell: 'dot', s: 5, row: R.rose, sp0: 60, sp1: 180, gy: 40, life: 0.6, outline: 1 });
  } else if (st === 'beam') {                                     // 光束：从敌人身上射到目标的一道硬边光束 + 落点冲击星
    if (from) beam(C, from.x, from.y, x, y, 7 * k, 0.2, { reveal: 0.3, tailAt: 0.4, row: R.slash, headBias: 0.4, segs: 12 });
    flash(C, x, y, 44 * k, { cell: 'burst8', row: R.slash, life: 0.16, delay: 0.03 });
  } else if (st === 'zap') {                                      // 电刺：几道短折光（泪滴火花放射）+ 细环
    sparks(C, x, y, heavy ? 8 : 6, 0, Math.PI, { s: 12, row: R.star, sp0: 300, sp1: 560, life: 0.16, gy: 0 });
    shock(C, x, y, 14, 60 * k, { life: 0.22, row: R.star });
  } else {                                                        // 门环星光（伊瑟）：淡金刻环收紧 + 星芒
    shp(C, 'sigil', x, y, 70 * C.s * k, { s1: 30 * C.s, sp: 3, life: 0.3, row: R.thread, outline: 1, core: 0, vrot: 4, tag: 'shape' });
    star(C, x, y, 40 * k, { row: R.thread, delay: 0.04 });
  }
  if (st !== 'crush' && st !== 'beam') flash(C, x, y, (heavy ? 46 : 34), { cell: 'burstDir', rot: back, row: R.slash, life: 0.14 });
  if (heavy) shock(C, x, y, 20, 96, { life: 0.28, row: R.slash });
};
/** 被挡住的命中：一面小六角框闪一下。 */
M.blockedHit = (C) => { shp(C, 'hex', C.at.x + 30, C.at.y, 34 * C.s, { s1: 46 * C.s, sy: 1.3, sp: 6, life: 0.26, row: R.block, outline: 1.4, es: 0.5, tag: 'shape' }); };
/** 死亡消散：星屑上浮 + 一颗星芒。 */
M.death = (C) => {
  motes(C, C.at.x, C.at.y, 12, { r: 70, s: 6, sp0: 20, sp1: 60, up: 120, gy: -140, life: 0.9, row: R.slash });
  star(C, C.at.x, C.at.y, 40, { row: R.slash, life: 0.32 });
};
/** 倒下（星魂）：星魂色一笔环 + 星屑上浮。 */
M.down = (C) => {
  shock(C, C.at.x, C.at.y, 30, 80, { life: 0.42, row: R.weak });
  motes(C, C.at.x, C.at.y, 10, { r: 50, s: 6, sp0: 10, sp1: 40, up: 120, gy: -120, life: 0.85, row: R.weak });
};
/** 唤醒：识别色一笔环向内收 + 星芒上浮。 */
M.revive = (C) => {
  const row = C.markRow != null ? C.markRow : R.slash;
  shp(C, 'brushRing', C.at.x, C.at.y, 116 * C.s, { s1: 26 * C.s, sp: 2, life: 0.38, row, outline: 1.4, es: 0.6, tag: 'shape' });
  motes(C, C.at.x, C.at.y + 40, 10, { r: 50, s: 9, sp0: 10, sp1: 40, up: 160, gy: -160, life: 0.7, row });
};
/** 状态附上那一下（易伤 / 虚弱 / 力量）。 */
M.statusPop = (C, a) => {
  const key = a.key, x = C.at.x, y = C.at.y;
  if (key === 'vuln') { shards(C, x, y, 5, 0, Math.PI, { s: 11, row: R.vuln, sp0: 110, sp1: 230, gy: 120 }); shock(C, x, y, 20, 74, { life: 0.32, row: R.vuln }); }
  else if (key === 'weak' || key === 'weakNext') smoke(C, x, y - 40, 3, { s: 12, row: R.weak, ang: Math.PI / 2, half: 0.5, sp0: 20, sp1: 50, gy: 160, life: 0.6 });
  else if (key === 'str') sparks(C, x, y + 20, 5, -Math.PI / 2, 0.3, { s: 14, row: R.slash, sp0: 200, sp1: 380, gy: -300, life: 0.4 });
  else if (key === 'frost') {   // 冻伤：几粒霜晶落到身上、一下结霜（不往上飘：和灼烧的余烬相反）
    shp(C, 'frost', x, y + 6 * C.s, 8 * C.s, { s1: 26 * C.s, sp: 5, rot: C.rnd(), life: 0.24, row: R.iceLt, core: 1.2, outline: 1.6, es: 0.5, tag: 'shape' });
    motes(C, x, y, 2 + Math.min(4, a.n | 0), { cell: 'frost', r: 46, s: 8, sp0: 10, sp1: 40, up: 0, gy: 40, life: 0.45, row: R.iceLt, core: 0.6 });
  } else if (key === 'frozen') {   // 冻结：脚下一圈冰棱"咔"地立起（有限动画）+ 地面霜环，接上常驻的冰壳
    const f = C.atFoot, s = C.s;
    for (let i = 0; i < 6; i++) {
      const u = i / 5 - 0.5;
      sp(C, { cell: 'icicle', x: f.x + u * 120 * s, y: f.y - 24 * s, s: 6 * s, s1: (30 - 14 * Math.abs(u)) * s, sp: 6, rot: -Math.PI / 2 + u * 0.5, life: 0.4, delay: Math.abs(u) * 0.06, hold: HOLD,
        row: R.ice, flags: F.CEL3, outline: 1.6, core: 0.6, e1: 1.05, es: 0.6, fo: 0.8, tag: 'shape', seed: C.rnd() });
    }
    ringStrip(C, f.x, f.y, 20, 110, { ground: true, life: 0.42, row: R.iceLt, W: 5 });
    flash(C, x, y + 20 * s, 34, { cell: 'burst8', row: R.iceLt, life: 0.16 });
  } else if (key === 'armor') {   // 霜铠：三片冰棱从两侧收到身前，拼成冰片
    const fd = C.ref === 'p1' || C.ref === 'p2' ? 1 : -1, tx = x + fd * 70 * C.s, ty = y + 30 * C.s;
    for (let i = 0; i < 3; i++) {
      const an = -Math.PI / 2 + (i - 1) * 1.1, d = 64 * C.s, x0 = tx + Math.cos(an) * d, y0 = ty + Math.sin(an) * d * 0.7;
      sp(C, { cell: 'icicle', x: x0, y: y0, vx: (tx - x0) / 0.2, vy: (ty - y0) / 0.2, k: 3, life: 0.26, delay: i * 0.03, s: 13 * C.s, s1: 9 * C.s, rot: -Math.PI / 2 + fd * (i - 1) * 0.4,
        row: R.plate, flags: F.CEL3, outline: 1.3, core: 0.6, fi: 0.1, fo: 0.8, tag: 'shape', seed: C.rnd() });
    }
    shp(C, 'frost', tx, ty, 6 * C.s, { s1: 20 * C.s, sp: 5, life: 0.2, delay: 0.2, row: R.plate, core: 1.2, outline: 1.4, tag: 'shape' });
    motes(C, tx, ty, 2, { cell: 'frost', r: 28, s: 5, sp0: 40, sp1: 110, up: 0, gy: 280, life: 0.4, row: R.plate, core: 0.4, outline: 1 });
  }
};

/** 母题清单（规范表格、单测用）：名字 → 分组（与 v1 相同的名字集合）。 */
export const MOTIF_GROUP = Object.freeze({
  slash: '露缇亚', stardust: '露缇亚', glint: '露缇亚', crescent: '露缇亚', fullMoon: '露缇亚', pierce: '露缇亚', meteor: '露缇亚', meteorRain: '露缇亚', ringSweep: '露缇亚',
  brand: '露缇亚', boomerang: '露缇亚', dawn: '露缇亚', rays: '露缇亚', aurora: '露缇亚', starburst: '露缇亚', bash: '露缇亚', gather: '露缇亚', halo: '露缇亚', dial: '露缇亚',
  thornRing: '露缇亚', mote: '通用', galaxy: '露缇亚', morningStar: '露缇亚', orbit: '露缇亚', risingBlades: '露缇亚',
  muzzle: '菲尔', tracer: '菲尔', flameTracer: '菲尔', casing: '菲尔', cylinder: '菲尔', flameHit: '菲尔', ignite: '机制', petals: '菲尔', rose: '菲尔', heart: '菲尔', blast: '菲尔',
  spray: '菲尔', heatWave: '菲尔', consume: '菲尔', spread: '菲尔', barrage: '菲尔', flareShell: '菲尔', flash: '通用', scope: '通用', scopeSelf: '通用', flameRing: '菲尔',
  embers: '菲尔', gunFlame: '菲尔', orbitShells: '菲尔', roseBloom: '菲尔', starSpark: '菲尔',
  cast: '通用', aura: '通用', tide: '诺瓦', purify: '通用', overload: '通用', rewind: '通用', starBurstAll: '通用',
  markFly: '机制', markFall: '机制', markMultiply: '机制', detonate: '机制', echo: '机制', shield: '机制', trapSet: '机制', trapFlip: '机制',
  duo: '双人', duoShield: '双人', duoBurst: '双人', duoMotes: '双人', duoWings: '双人',
  comboTell: '合体技', comboCross: '合体技', comboBurst: '合体技', comboAfter: '合体技', shieldBreak: '首领破防', exposeMark: '首领破防',
  comboTellLock: '合体技', comboHitLock: '合体技', comboTellBurst: '合体技', comboHitBurst: '合体技', wardUp: '首领破防', wardChip: '首领破防', guardBreak: '首领破防', dazeBurst: '首领破防',
  counterShot: '菲尔', fireWall: '菲尔',
  meteorShower: '露缇亚', dawnBlade: '露缇亚', starWhirl: '露缇亚', oathRite: '露缇亚', arrayRite: '露缇亚', starSeaRite: '露缇亚', riverRite: '露缇亚',
  loadRite: '菲尔', shellRite: '菲尔', furnaceRite: '菲尔', coreRite: '菲尔', flameSweep: '菲尔', muzzleStorm: '菲尔', fuseChain: '菲尔', starFlare: '菲尔', flameWhirl: '菲尔',
  detHitCoop: '机制',
  dewHeal: '星露', dewGuard: '星露', dewBoost: '星露', dewSplash: '星露', dewShare: '星露',
  chargeBreak: '机制', shieldEdge: '露缇亚', verdict: '露缇亚', meteorStrike: '露缇亚', meteorFinale: '露缇亚', forestRite: '菲尔', interceptClash: '菲尔',
  enemyHit: '敌人', blockedHit: '机制', death: '机制', down: '机制', revive: '机制', statusPop: '机制',
  frostBlade: '凛', frostSpread: '凛', frostCharge: '凛', frostCleave: '凛', frostLine: '凛', iceFall: '凛', iceShatter: '凛',
  iceFireClash: '冰火', comboTellIceFire: '合体技', comboHitIceFire: '合体技', comboAfterIceFire: '合体技',
});
void clamp01;
/** 拼装小件（敌人 / 首领母题库 vfx_enemy.js 复用同一套 A 风格原语：形状 / 火花 / 碎片 / 余韵屑 / 卡通烟 / 冲击环 / 贴花 / 条带路径 / 弹道）。 */
export const KIT = Object.freeze({ sp, shp, sparks, shards, iceShards, motes, smoke, shock, ringStrip, decal, flash, star, arcPath, linePath, bezPath, bladeW, slashArc, beam, travel, bullet, live, dewFly, HOLD, BIG });
